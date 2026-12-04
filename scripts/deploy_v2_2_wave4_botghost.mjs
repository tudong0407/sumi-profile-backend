/**
 * scripts/deploy_v2_2_wave4_botghost.mjs
 * Trien khai SuMi Ver 2.2 Dot 4 len BotGhost Dashboard qua Edge CDP (http://127.0.0.1:9222):
 *   - /cauca: He Sinh Thai Cau Ca « Tien Ho Thuy Dieu » (< 250 elements, 2-step Quăng Cần -> Giật Mạnh / Thả Dây / Thu Đều,
 *             Thủy Quái Hải Vương [Quyết Đấu Thuần Phục], Ngư Lung 6h, Chợ Cá 1.200 LT, Tiên Trù 5 món, Thủy Cung 6 ô)
 *   - /quanli: Bao toan 100% menu & nut V2.1 + bo sung Row 3 « Ca Trực Vàng Chủ Quán »
 *             (ql_shift_chef, ql_shift_vip_tea, ql_shift_festival_drum)
 *   - /top: Bo sung 'merchant' va 'fishing' (Ngư Bảng Tiên Hồ) vao bang_xep_hang choices
 *
 * Usage:
 *   node scripts/deploy_v2_2_wave4_botghost.mjs --dry-run
 *   node scripts/deploy_v2_2_wave4_botghost.mjs [--only=cauca|quanli|top] --apply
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
const BACKUP_REL_PATH = 'tmp/botghost_v2_2_wave4_pre_backup.json';

const BACKEND_BASE = 'https://api.thodong.com';
const PROFILE_GROUP_ID = '1782127263978';
const AUTHOR_ONLY_MSG = `${em('ui_warn') || '[!]'} Chỉ người dùng lệnh mới được thao tác trên bảng này! Hãy tự gọi lệnh của bạn nhé.`;

const CUSTOM_EMOJIS_RAW = JSON.parse(
  fs.readFileSync(new URL('../src/config/custom_emojis.json', import.meta.url), 'utf8'),
);

function uidId(name, fallbackKey = 'su_sparkle') {
  return CUSTOM_EMOJIS_RAW[name]?.id || CUSTOM_EMOJIS_RAW[fallbackKey]?.id || emId(fallbackKey) || '';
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
  { title = '', description = '', color = '#8b5cf6', imageUrl = '', thumbnailUrl = '', footer = '', editId = null, actionId = null, ephemeral = false },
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
        thumbnail: { url: thumbnailUrl || '' },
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
    emoji: eid ? { id: eid, name: emojiKey, animated: Boolean(CUSTOM_EMOJIS_RAW[emojiKey]?.animated) } : undefined,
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
// 1. /cauca — Tiên Hồ Thùy Điếu (< 250 elements, <= 40 V2 components/msg)
// ============================================================================
export function buildCaucaV22Command() {
  const gb = new GraphBuilder();
  const root = gb.rootSlash(
    'cauca',
    'Tiên Hồ Thùy Điếu (/cauca) — Câu cá 7 Ngư Trường, Hải Vương, Ngư Lung 6h, Tiên Trù & Thủy Cung',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  const ack = embedMsg(gb, 'cc_ack', {
    title: `${em('rod_t6_hon_don', em('su_sparkle'))} Đang mở Tiên Hồ Thùy Điếu /cauca...`,
    description: 'Đang tải Ngư Trường, Cần Câu, Giỏ Cá, Ngư Lung 6h và Bể Thủy Cung của bạn...',
    color: '#0ea5e9',
    actionId: 'cc_main',
  }, { x: 0, y: 140 });
  gb.link(root, ack);

  const hubApi = apiAction(
    gb,
    'cc_hub_api',
    'cc_hub_res',
    'GET',
    `${BACKEND_BASE}/api/fishing/hub/{user_id}`,
    '',
    { x: 0, y: 280 },
  );
  gb.link(ack, hubApi);

  const hubOk = attachUpdateAckBranch(gb, 'cc_u', hubApi, 'cc_hub_res', { editId: 'cc_main', x: 0, y: 420 });

  const hubMsg = embedMsg(gb, 'cc_hub_msg', {
    title: '{cc_hub_res.response.title}',
    description: '{cc_hub_res.response.description}',
    color: '#0ea5e9',
    imageUrl: '{cc_hub_res.response.image_url}',
    editId: 'cc_main',
  }, { x: 0, y: 600 });
  gb.link(hubOk, hubMsg);

  // Row 1: Select Ngư Trường (7) hoặc Mồi Câu (4)
  const gearSel = addSelectMenu(gb, 'cc_sel_gear', hubMsg, {
    placeholder: 'Chọn Ngư Trường (Hồ I -> VII) hoặc đổi Mồi Câu...',
    customVariableName: 'cc_gear_pick',
    row: '1',
    weight: '1',
    showReplies: 'hide',
    basic_options: [
      { value: 'ground_1', label: 'Hồ I: Nguyệt Ảnh Linh Trì (Lv.1+ • Cần B1+)', description: 'Hồ trăng thanh tịnh dành cho tân thủ', emoji_id: uidId('fish_p1_nguyet_anh_cam_ly', 'su_sparkle') },
      { value: 'ground_2', label: 'Hồ II: Thanh Trúc Hàn Đàm (Lv.20+ • Cần B1+)', description: 'Đầm trúc ngọc bích — Bích Thủy Giao Cơ', emoji_id: uidId('fish_p2_ngoc_dam_thien_quy', 'su_sparkle') },
      { value: 'ground_3', label: 'Hồ III: Xích Diễm Dung Giang (Lv.40+ • Cần B3+)', description: 'Sông dung nham — Xích Viêm Hải Vương', emoji_id: uidId('fish_p3_phuong_vi_hoa_ly', 'su_sparkle') },
      { value: 'ground_4', label: 'Hồ IV: Bắc Hải Huyền Băng Uyên (Lv.60+ • Cần B3+)', description: 'Vực băng vạn năm — Huyền Băng Tuyết Nữ', emoji_id: uidId('fish_p4_uc_nien_hai_sam', 'su_sparkle') },
      { value: 'ground_5', label: 'Hồ V: Tử Tiêu Lôi Trạch (Lv.80+ • Cần B4+)', description: 'Đầm lôi điện — Tử Lôi Cự Côn', emoji_id: uidId('fish_p5_cuu_thien_loi_long_ngu', 'su_sparkle') },
      { value: 'ground_6', label: 'Hồ VI: Ngân Hà Tinh Hải (Lv.90+ • Cần B5+)', description: 'Biển sao hư không — Tinh Hà Nguyệt Yêu', emoji_id: uidId('fish_p6_tinh_hai_huyen_con', 'su_sparkle') },
      { value: 'ground_7', label: 'Hồ VII: Hồng Mông Quy Khư (Lv.100 • Cần B5+)', description: 'Vực Hỗn Độn chung cực — Quy Khư Long Đế Nữ', emoji_id: uidId('fish_p7_thai_co_con_bang_au', 'su_sparkle') },
      { value: 'bait_linh_thao', label: 'Mồi: Trùn Linh Thảo (Miễn Phí 15 lượt/ngày)', description: 'Mồi cơ bản cấp sẵn mỗi ngày', emoji_id: uidId('bait_linh_thao', 'su_sparkle') },
      { value: 'bait_ngu_sac', label: 'Mồi: Linh Quả Ngũ Sắc (+25% Cá Hiếm • +12% Kg)', description: 'Tăng tỉ lệ cá Tiên Phẩm / Thần Thoại', emoji_id: uidId('bait_ngu_sac', 'su_sparkle') },
      { value: 'bait_dan_huong', label: 'Mồi: Đan Hương Tinh Hoa (+35% Nội Đan • +15% Kg)', description: 'Thu hút cá quý chế Ngư Linh Châu', emoji_id: uidId('bait_dan_huong', 'su_sparkle') },
      { value: 'bait_huyet_long', label: 'Mồi: Huyết Long Nhử Quái (25–35% Hải Vương)', description: 'Dụ Đại Thủy Quái Hải Vương xuất hiện', emoji_id: uidId('bait_huyet_long', 'su_sparkle') },
    ],
  }, { x: -1200, y: 820 });

  const gearCond = gb.cmp('cc_gear_cond', '{cc_gear_pick}', '^ground_[1-7]$', 'matches_pattern', { ignoreCase: true }, { x: -1200, y: 980 });
  gb.link(gearSel, gearCond.condId);

  const gearGroundApi = apiAction(gb, 'cc_gear_g_api', 'cc_gear_g_res', 'POST', `${BACKEND_BASE}/api/fishing/gear`, JSON.stringify({
    userId: '{user_id}',
    groundId: '{cc_gear_pick}',
  }), { x: -1380, y: 1160 });
  const gearGroundMsg = embedMsg(gb, 'cc_gear_g_msg', {
    title: '{cc_gear_g_res.response.title}',
    description: '{cc_gear_g_res.response.description}',
    color: '#0ea5e9',
    ephemeral: true,
  }, { x: -1380, y: 1320 });
  gb.chain([gearCond.yes, gearGroundApi, gearGroundMsg]);

  const gearBaitApi = apiAction(gb, 'cc_gear_b_api', 'cc_gear_b_res', 'POST', `${BACKEND_BASE}/api/fishing/gear`, JSON.stringify({
    userId: '{user_id}',
    baitId: '{cc_gear_pick}',
  }), { x: -1020, y: 1160 });
  const gearBaitMsg = embedMsg(gb, 'cc_gear_b_msg', {
    title: '{cc_gear_b_res.response.title}',
    description: '{cc_gear_b_res.response.description}',
    color: '#0ea5e9',
    ephemeral: true,
  }, { x: -1020, y: 1320 });
  gb.chain([gearCond.no, gearBaitApi, gearBaitMsg]);

  // Row 2: Select Ngư Cụ Các • Tiên Trù 5 Món • Bể Thủy Cung • Đút Cá • Kỷ Lục
  const craftSel = addSelectMenu(gb, 'cc_sel_craft', hubMsg, {
    placeholder: 'Ngư Cụ Các • Chế Tiên Trù 5 Món • Thủy Cung 6 Ô • Đút Cá...',
    customVariableName: 'cc_craft_pick',
    row: '2',
    weight: '1',
    showReplies: 'hide',
    basic_options: [
      { value: 'upgrade_rod', label: 'Ngư Cụ Các: Rèn Nâng Cấp Cần Câu (Bậc kế tiếp)', description: 'Dùng Ngư Phù (+ Vảy Hải Vương cho Bậc 6)', emoji_id: uidId('rod_t6_hon_don', 'su_sparkle') },
      { value: 'bait_ngu_sac', label: 'Ngư Cụ Các: Đổi 1x Mồi Ngũ Sắc (15 Ngư Phù)', description: 'Tự dùng Linh Quả nếu thiếu Ngư Phù', emoji_id: uidId('bait_ngu_sac', 'su_sparkle') },
      { value: 'buy_ngu_sac_ess', label: 'Ngư Cụ Các: Đổi 1x Mồi Ngũ Sắc (8 Linh Quả /farm)', description: 'Ưu tiên thanh toán bằng Linh Quả Nông Trại', emoji_id: uidId('bait_ngu_sac', 'su_sparkle') },
      { value: 'bait_dan_huong', label: 'Ngư Cụ Các: Đổi 1x Mồi Đan Hương (20 Ngư Phù)', description: 'Tăng tỉ lệ cá hiếm chế Ngư Linh Châu', emoji_id: uidId('bait_dan_huong', 'su_sparkle') },
      { value: 'bait_huyet_long', label: 'Ngư Cụ Các: Đổi 1x Mồi Huyết Long (45 Ngư Phù)', description: 'Tối đa 2 viên/ngày — gọi Hải Vương 25–35%', emoji_id: uidId('bait_huyet_long', 'su_sparkle') },
      { value: 'dish_tien_ngu_supply_box', label: 'Tiên Trù: Hộp Tiếp Tế Tiên Ngư 24h (/quanli)', description: '5 Cá bất kỳ + 10 Ngư Phù -> +25% LT & VIP 24h', emoji_id: uidId('dish_tien_ngu_supply_box', 'su_sparkle') },
      { value: 'dish_linh_ngu_sashimi', label: 'Tiên Trù: Đĩa Sashimi Linh Ngư (/pet)', description: '3 Cá Linh Phẩm+ + 8 Ngư Phù -> -20% Khó Chịu Pet', emoji_id: uidId('dish_linh_ngu_sashimi', 'su_sparkle') },
      { value: 'dish_hoang_kim_ca_nuong', label: 'Tiên Trù: Cá Nướng Hoàng Kim (/explorer)', description: '2 Cá Tiên Phẩm+ + 12 Ngư Phù -> +6% Sống & +12% LT', emoji_id: uidId('dish_hoang_kim_ca_nuong', 'su_sparkle') },
      { value: 'dish_tuyet_lien_hai_sam', label: 'Tiên Trù: Canh Hải Sâm Tuyết Liên (/linhmach)', description: '1 Hải Sâm Hồ IV + 1 Cá Linh+ + 15 Ngư Phù -> -20% Mệt', emoji_id: uidId('dish_tuyet_lien_hai_sam', 'su_sparkle') },
      { value: 'item_ngu_linh_chau', label: 'Tiên Trù: Ngư Linh Châu (/luyendan)', description: '1 Cá Thần Thoại+ + 20 Ngư Phù -> +15% Đan Vân', emoji_id: uidId('item_ngu_linh_chau', 'su_sparkle') },
      { value: 'aquarium_manage', label: 'Bể Thủy Cung 6 Ô (Thả / Gỡ Cá Trưng Bày)', description: '+1% EXP, +1% Luck, +1% Quán Hải Sản mỗi ô (0% PvP)', emoji_id: uidId('fish_p1_nguyet_anh_cam_ly', 'su_sparkle') },
      { value: 'gift_pet', label: 'Đút Cá Tâm Giao Cho Linh Thú Chính', description: 'Tăng +10 đến +35 điểm Thiện Cảm hợp khẩu vị', emoji_id: uidId('su_pet_paw', 'su_sparkle') },
      { value: 'records', label: 'Bảng Vàng Kỷ Lục Đại Ngư Toàn Server', description: 'Xem kỷ lục cân nặng 40 loài Linh Ngư', emoji_id: uidId('su_winner_trophy', 'su_sparkle') },
    ],
  }, { x: -450, y: 820 });

  const cCraft = gb.cond('cc_craft_cond', 'comparison', { base_value: '{cc_craft_pick}', target: { self: true } }, { x: -450, y: 980 });
  gb.link(craftSel, cCraft);

  // Branch C1: Upgrade Rod
  const brUpgRod = gb.branch(cCraft, 'cc_br_upg_rod', 'comparison', { type: 'equal_to', comparison_value: 'upgrade_rod', ignoreCase: true }, { x: -900, y: 1140 });
  const upgRodApi = apiAction(gb, 'cc_upg_rod_api', 'cc_upg_rod_res', 'POST', `${BACKEND_BASE}/api/fishing/shop`, JSON.stringify({
    userId: '{user_id}',
    action: 'upgrade_rod',
  }), { x: -900, y: 1290 });
  const upgRodMsg = embedMsg(gb, 'cc_upg_rod_msg', {
    title: '{cc_upg_rod_res.response.title}',
    description: '{cc_upg_rod_res.response.description}',
    imageUrl: '{cc_upg_rod_res.response.image_url}',
    color: '#f59e0b',
    ephemeral: true,
  }, { x: -900, y: 1440 });
  gb.chain([brUpgRod, upgRodApi, upgRodMsg]);

  // Branch C2: Buy Ngũ Sắc via farm_essence
  const brBuyEss = gb.branch(cCraft, 'cc_br_buy_ess', 'comparison', { type: 'equal_to', comparison_value: 'buy_ngu_sac_ess', ignoreCase: true }, { x: -650, y: 1140 });
  const buyEssApi = apiAction(gb, 'cc_buy_ess_api', 'cc_buy_ess_res', 'POST', `${BACKEND_BASE}/api/fishing/shop`, JSON.stringify({
    userId: '{user_id}',
    action: 'buy_bait',
    targetId: 'bait_ngu_sac',
    qty: 1,
    paymentMethod: 'farm_essence',
  }), { x: -650, y: 1290 });
  const buyEssMsg = embedMsg(gb, 'cc_buy_ess_msg', {
    title: '{cc_buy_ess_res.response.title}',
    description: '{cc_buy_ess_res.response.description}',
    imageUrl: '{cc_buy_ess_res.response.image_url}',
    color: '#10b981',
    ephemeral: true,
  }, { x: -650, y: 1440 });
  gb.chain([brBuyEss, buyEssApi, buyEssMsg]);

  // Branch C3: Buy Baits (auto-fallback to farm_essence if short on Ngư Phù for bait_ngu_sac | bait_huyet_long)
  const brBuyBait = gb.branch(cCraft, 'cc_br_buy_bait', 'comparison', { type: 'matches_pattern', comparison_value: '^bait_(ngu_sac|dan_huong|huyet_long)$', ignoreCase: true }, { x: -400, y: 1140 });
  const buyBaitApi = apiAction(gb, 'cc_buy_bait_api', 'cc_buy_bait_res', 'POST', `${BACKEND_BASE}/api/fishing/shop`, JSON.stringify({
    userId: '{user_id}',
    action: 'buy_bait',
    targetId: '{cc_craft_pick}',
    qty: 1,
  }), { x: -400, y: 1290 });
  const buyBaitMsg = embedMsg(gb, 'cc_buy_bait_msg', {
    title: '{cc_buy_bait_res.response.title}',
    description: '{cc_buy_bait_res.response.description}',
    imageUrl: '{cc_buy_bait_res.response.image_url}',
    color: '#10b981',
    ephemeral: true,
  }, { x: -400, y: 1440 });
  gb.chain([brBuyBait, buyBaitApi, buyBaitMsg]);

  // Branch C4: Cook 5 Tiên Trù Dishes
  const brCook = gb.branch(cCraft, 'cc_br_cook', 'comparison', { type: 'matches_pattern', comparison_value: '^(dish_|item_ngu_linh_chau)', ignoreCase: true }, { x: -150, y: 1140 });
  const cookApi = apiAction(gb, 'cc_cook_api', 'cc_cook_res', 'POST', `${BACKEND_BASE}/api/fishing/cook`, JSON.stringify({
    userId: '{user_id}',
    dishId: '{cc_craft_pick}',
  }), { x: -150, y: 1290 });
  const cookMsg = embedMsg(gb, 'cc_cook_msg', {
    title: '{cc_cook_res.response.title}',
    description: '{cc_cook_res.response.description}',
    imageUrl: '{cc_cook_res.response.image_url}',
    color: '#ec4899',
    ephemeral: true,
  }, { x: -150, y: 1440 });
  gb.chain([brCook, cookApi, cookMsg]);

  // Branch C5: Aquarium 6 Slots (2-step Modal)
  const brAq = gb.branch(cCraft, 'cc_br_aq', 'comparison', { type: 'equal_to', comparison_value: 'aquarium_manage', ignoreCase: true }, { x: 100, y: 1140 });
  const prepAq = embedMsg(gb, 'cc_prep_aq', {
    title: `${em('fish_p1_nguyet_anh_cam_ly', em('su_sparkle'))} BỂ THỦY CUNG TIÊN PHỦ (6 Ô)`,
    description: 'Nhấn **Mở Form Thủy Cung** để thả cá (`place`), gỡ cá (`remove`) hoặc thu toàn bộ (`clear_all`):',
    color: '#0ea5e9',
    ephemeral: true,
  }, { x: 100, y: 1290 });
  const openAqBtn = gb.advBtn('cc_open_aq', prepAq, btnCfg('Mở Form Thủy Cung', 'PRIMARY', '', '1', '1', 'show', 'user', 'su_sparkle'), { x: 100, y: 1420 });
  const modAq = multiModalAct(gb, 'cc_mod_aq', 'cc_m_aq', 'Quản Lý Bể Thủy Cung (6 Ô)', [
    { label: 'Thao tác (place / remove / clear_all)', variable: 'aq_act', placeholder: 'place | remove | clear_all', required: true, defaultValue: 'place' },
    { label: 'Mã loài cá (vd: fish_p1_nguyet_anh_cam_ly)', variable: 'fish_id', placeholder: 'Nhập mã loài cá (vd: fish_p1_nguyet_anh_cam_ly)...', required: false, defaultValue: '' },
    { label: 'Số ô Thủy Cung (1–6, tùy chọn)', variable: 'slot_idx', placeholder: 'Bỏ trống để tự chọn ô trống', required: false, defaultValue: '' },
  ], { x: 100, y: 1550 });
  const aqApi = apiAction(gb, 'cc_aq_api', 'cc_aq_res', 'POST', `${BACKEND_BASE}/api/fishing/aquarium`, JSON.stringify({
    userId: '{user_id}',
    action: '{cc_m_aq.aq_act}',
    fishId: '{cc_m_aq.fish_id}',
    slotIndex: '{cc_m_aq.slot_idx}',
  }), { x: 100, y: 1690 });
  const aqMsg = embedMsg(gb, 'cc_aq_msg', {
    title: '{cc_aq_res.response.title}',
    description: '{cc_aq_res.response.description}',
    color: '#0ea5e9',
    ephemeral: true,
  }, { x: 100, y: 1830 });
  gb.chain([brAq, prepAq, openAqBtn, modAq, aqApi, aqMsg]);

  // Branch C6: Gift Fish to Active Pet (2-step Modal)
  const brGift = gb.branch(cCraft, 'cc_br_gift', 'comparison', { type: 'equal_to', comparison_value: 'gift_pet', ignoreCase: true }, { x: 350, y: 1140 });
  const prepGift = embedMsg(gb, 'cc_prep_gift', {
    title: `${em('su_pet_paw', em('su_sparkle'))} ĐÚT CÁ TÂM GIAO CHO LINH THÚ`,
    description: 'Nhấn **Chọn Cá Đút Bé** để nhập mã loài cá muốn thưởng cho Linh Thú Chính (+10..+35 Thiện Cảm):',
    color: '#f472b6',
    ephemeral: true,
  }, { x: 350, y: 1290 });
  const openGiftBtn = gb.advBtn('cc_open_gift', prepGift, btnCfg('Chọn Cá Đút Bé', 'PRIMARY', '', '1', '1', 'show', 'user', 'su_pet_paw'), { x: 350, y: 1420 });
  const modGift = multiModalAct(gb, 'cc_mod_gift', 'cc_m_gift', 'Đút Cá Cho Linh Thú Chính', [
    { label: 'Mã loài cá (vd: fish_p1_nguyet_anh_cam_ly)', variable: 'fish_id', placeholder: 'fish_p1_nguyet_anh_cam_ly', required: true, defaultValue: '' },
  ], { x: 350, y: 1550 });
  const giftApi = apiAction(gb, 'cc_gift_api', 'cc_gift_res', 'POST', `${BACKEND_BASE}/api/fishing/gift-pet`, JSON.stringify({
    userId: '{user_id}',
    fishId: '{cc_m_gift.fish_id}',
  }), { x: 350, y: 1690 });
  const giftMsg = embedMsg(gb, 'cc_gift_msg', {
    title: '{cc_gift_res.response.title}',
    description: '{cc_gift_res.response.description}',
    imageUrl: '{cc_gift_res.response.image_url}',
    color: '#ec4899',
    ephemeral: true,
  }, { x: 350, y: 1830 });
  gb.chain([brGift, prepGift, openGiftBtn, modGift, giftApi, giftMsg]);

  // Else Branch: Server Fishing Records
  const brRec = gb.elseBranch(cCraft, 'cc_br_records', 'comparison', { x: 600, y: 1140 });
  const recApi = apiAction(gb, 'cc_rec_api', 'cc_rec_res', 'GET', `${BACKEND_BASE}/api/fishing/records?limit=15`, '', { x: 600, y: 1290 });
  const recMsg = embedMsg(gb, 'cc_rec_msg', {
    title: '{cc_rec_res.response.title}',
    description: '{cc_rec_res.response.description}',
    imageUrl: '{cc_rec_res.response.image_url}',
    color: '#f59e0b',
    ephemeral: true,
  }, { x: 600, y: 1440 });
  gb.chain([brRec, recApi, recMsg]);

  // Row 3: [Quăng Cần] -> [Giật Mạnh] / [Thả Dây] / [Thu Đều] + [Quyết Đấu Thuần Phục] + Ngư Lung 6h
  const bCast = gb.advBtn('cc_btn_cast', hubMsg, btnCfg('Quăng Cần', 'PRIMARY', '', '3', '1', 'hide', 'user', 'rod_t6_hon_don'), { x: 950, y: 820 });
  const castApi = apiAction(gb, 'cc_cast_api', 'cc_cast_res', 'POST', `${BACKEND_BASE}/api/fishing/cast`, JSON.stringify({
    userId: '{user_id}',
  }), { x: 950, y: 970 });
  gb.link(bCast, castApi);

  const cBoss = gb.cmp('cc_cast_boss_cond', '{cc_cast_res.response.boss_encounter}', 'true', 'equal_to', { ignoreCase: true }, { x: 950, y: 1130 });
  gb.link(castApi, cBoss.condId);

  // Boss Encounter Alert + [Quyết Đấu Thuần Phục]
  const bossAlertMsg = embedMsg(gb, 'cc_boss_alert_msg', {
    title: '{cc_cast_res.response.title}',
    description: '{cc_cast_res.response.description}',
    imageUrl: '{cc_cast_res.response.image_url}',
    color: '#ef4444',
    ephemeral: true,
  }, { x: 780, y: 1300 });
  gb.link(cBoss.yes, bossAlertMsg);
  const bAlertFight = gb.advBtn('cc_btn_alert_boss_fight', bossAlertMsg, btnCfg('Quyết Đấu Thuần Phục', 'DANGER', '', '1', '1', 'hide', 'user', 'su_crossed_swords'), { x: 780, y: 1450 });
  const bf1Api = apiAction(gb, 'cc_bf1_api', 'cc_bf1_res', 'POST', `${BACKEND_BASE}/api/fishing/boss-fight`, JSON.stringify({ userId: '{user_id}' }), { x: 780, y: 1600 });
  const bf1Msg = embedMsg(gb, 'cc_bf1_msg', {
    title: '{cc_bf1_res.response.title}',
    description: '{cc_bf1_res.response.description}',
    imageUrl: '{cc_bf1_res.response.image_url}',
    color: '#eab308',
    ephemeral: true,
  }, { x: 780, y: 1750 });
  gb.chain([bAlertFight, bf1Api, bf1Msg]);

  // Normal Cast -> check cast_nonce (zero curly braces in regex!)
  const cHasNonce = gb.cmp('cc_cast_nonce_cond', '{cc_cast_res.response.cast_nonce}', '^[0-9a-f][0-9a-f]+$', 'matches_pattern', { ignoreCase: true }, { x: 1150, y: 1300 });
  gb.link(cBoss.no, cHasNonce.condId);

  const cueMsg = embedMsg(gb, 'cc_cast_cue_msg', {
    title: '{cc_cast_res.response.title}',
    description: '{cc_cast_res.response.description}',
    imageUrl: '{cc_cast_res.response.image_url}',
    color: '#0ea5e9',
    ephemeral: true,
  }, { x: 1050, y: 1470 });
  gb.link(cHasNonce.yes, cueMsg);

  const REEL_BTNS = [
    { key: 'hard', label: 'Giật Mạnh', style: 'DANGER', action: 'pull_hard', emoji: 'su_crit_boom', dx: -220 },
    { key: 'slack', label: 'Thả Dây', style: 'PRIMARY', action: 'slack_line', emoji: 'su_shield_def', dx: 0 },
    { key: 'steady', label: 'Thu Đều', style: 'SUCCESS', action: 'steady_reel', emoji: 'su_sparkle', dx: 220 },
  ];
  REEL_BTNS.forEach((rb, idx) => {
    const bReel = gb.advBtn(`cc_btn_reel_${rb.key}`, cueMsg, btnCfg(rb.label, rb.style, '', '1', String(idx + 1), 'hide', 'user', rb.emoji), { x: 1050 + rb.dx, y: 1630 });
    const aReel = apiAction(gb, `cc_reel_${rb.key}_api`, `cc_reel_${rb.key}_res`, 'POST', `${BACKEND_BASE}/api/fishing/reel`, JSON.stringify({
      userId: '{user_id}',
      action: rb.action,
      castNonce: '{cc_cast_res.response.cast_nonce}',
    }), { x: 1050 + rb.dx, y: 1780 });
    const mReel = embedMsg(gb, `cc_reel_${rb.key}_msg`, {
      title: `{cc_reel_${rb.key}_res.response.title}`,
      description: `{cc_reel_${rb.key}_res.response.description}`,
      imageUrl: `{cc_reel_${rb.key}_res.response.image_url}`,
      color: '#10b981',
      ephemeral: true,
    }, { x: 1050 + rb.dx, y: 1930 });
    gb.chain([bReel, aReel, mReel]);
  });

  const castErrMsg = embedMsg(gb, 'cc_cast_err_msg', {
    title: '{cc_cast_res.response.title}',
    description: '{cc_cast_res.response.description}',
    color: '#f59e0b',
    ephemeral: true,
  }, { x: 1380, y: 1470 });
  gb.link(cHasNonce.no, castErrMsg);

  // Direct Hub [Quyết Đấu Thuần Phục] + [Đặt Ngư Lung 6h] + [Thu Ngư Lung]
  const bHubBoss = gb.advBtn('cc_btn_hub_boss', hubMsg, btnCfg('Quyết Đấu Thuần Phục', 'DANGER', '', '3', '2', 'hide', 'user', 'su_crossed_swords'), { x: 1550, y: 820 });
  const bf2Api = apiAction(gb, 'cc_bf2_api', 'cc_bf2_res', 'POST', `${BACKEND_BASE}/api/fishing/boss-fight`, JSON.stringify({ userId: '{user_id}' }), { x: 1550, y: 970 });
  const bf2Msg = embedMsg(gb, 'cc_bf2_msg', {
    title: '{cc_bf2_res.response.title}',
    description: '{cc_bf2_res.response.description}',
    imageUrl: '{cc_bf2_res.response.image_url}',
    color: '#eab308',
    ephemeral: true,
  }, { x: 1550, y: 1120 });
  gb.chain([bHubBoss, bf2Api, bf2Msg]);

  const bTrapPlace = gb.advBtn('cc_btn_trap_place', hubMsg, btnCfg('Đặt Ngư Lung 6h', 'SECONDARY', '', '3', '3', 'hide', 'user', 'fish_trap_ngu_lung'), { x: 1820, y: 820 });
  const tpApi = apiAction(gb, 'cc_tp_api', 'cc_tp_res', 'POST', `${BACKEND_BASE}/api/fishing/traps`, JSON.stringify({ userId: '{user_id}', mode: 'place' }), { x: 1820, y: 970 });
  const tpMsg = embedMsg(gb, 'cc_tp_msg', {
    title: '{cc_tp_res.response.title}',
    description: '{cc_tp_res.response.description}',
    color: '#0ea5e9',
    ephemeral: true,
  }, { x: 1820, y: 1120 });
  gb.chain([bTrapPlace, tpApi, tpMsg]);

  const bTrapClaim = gb.advBtn('cc_btn_trap_claim', hubMsg, btnCfg('Thu Ngư Lung', 'SUCCESS', '', '3', '4', 'hide', 'user', 'fish_trap_ngu_lung'), { x: 2090, y: 820 });
  const tcApi = apiAction(gb, 'cc_tc_api', 'cc_tc_res', 'POST', `${BACKEND_BASE}/api/fishing/traps`, JSON.stringify({ userId: '{user_id}', mode: 'claim' }), { x: 2090, y: 970 });
  const tcMsg = embedMsg(gb, 'cc_tc_msg', {
    title: '{cc_tc_res.response.title}',
    description: '{cc_tc_res.response.description}',
    color: '#10b981',
    ephemeral: true,
  }, { x: 2090, y: 1120 });
  gb.chain([bTrapClaim, tcApi, tcMsg]);

  // Row 4: [Bán Hết Cá Dư] + [Bán Lẻ Cá] + [Làm Mới Sảnh] + [Web Wiki /cauca]
  const bSellAll = gb.advBtn('cc_btn_sell_all', hubMsg, btnCfg('Bán Hết Cá Dư (1.200 LT)', 'SUCCESS', '', '4', '1', 'hide', 'user', 'fish_token_ngu_phu'), { x: 2360, y: 820 });
  const saApi = apiAction(gb, 'cc_sa_api', 'cc_sa_res', 'POST', `${BACKEND_BASE}/api/fishing/sell`, JSON.stringify({ userId: '{user_id}', sellAll: true }), { x: 2360, y: 970 });
  const saMsg = embedMsg(gb, 'cc_sa_msg', {
    title: '{cc_sa_res.response.title}',
    description: '{cc_sa_res.response.description}',
    color: '#10b981',
    ephemeral: true,
  }, { x: 2360, y: 1120 });
  gb.chain([bSellAll, saApi, saMsg]);

  const bSellOne = gb.advBtn('cc_btn_sell_one', hubMsg, btnCfg('Bán Theo Mã Cá', 'SECONDARY', '', '4', '2', 'show', 'user', 'su_linhthach'), { x: 2630, y: 820 });
  const modSell = multiModalAct(gb, 'cc_mod_sell', 'cc_m_sell', 'Bán Cá Lẻ Tại Chợ Tiên Hồ', [
    { label: 'Mã cá bán (vd: fish_p1_nguyet_anh_cam_ly)', variable: 'fish_id', placeholder: 'fish_p1_nguyet_anh_cam_ly', required: true, defaultValue: '' },
    { label: 'Số lượng cần bán (mặc định 1)', variable: 'qty', placeholder: '1', required: false, defaultValue: '1' },
  ], { x: 2630, y: 970 });
  const soApi = apiAction(gb, 'cc_so_api', 'cc_so_res', 'POST', `${BACKEND_BASE}/api/fishing/sell`, JSON.stringify({
    userId: '{user_id}',
    fishId: '{cc_m_sell.fish_id}',
    qty: '{cc_m_sell.qty}',
    sellAll: false,
  }), { x: 2630, y: 1120 });
  const soMsg = embedMsg(gb, 'cc_so_msg', {
    title: '{cc_so_res.response.title}',
    description: '{cc_so_res.response.description}',
    color: '#10b981',
    ephemeral: true,
  }, { x: 2630, y: 1270 });
  gb.chain([bSellOne, modSell, soApi, soMsg]);

  const bRefresh = gb.advBtn('cc_btn_refresh', hubMsg, btnCfg('Làm Mới Sảnh', 'SECONDARY', '', '4', '3', 'hide', 'user', 'su_sparkle'), { x: 2900, y: 820 });
  const refApi = apiAction(gb, 'cc_ref_api', 'cc_ref_res', 'GET', `${BACKEND_BASE}/api/fishing/hub/{user_id}`, '', { x: 2900, y: 970 });
  const refMsg = embedMsg(gb, 'cc_ref_msg', {
    title: '{cc_ref_res.response.title}',
    description: '{cc_ref_res.response.description}',
    imageUrl: '{cc_ref_res.response.image_url}',
    color: '#0ea5e9',
    editId: 'cc_main',
  }, { x: 2900, y: 1120 });
  gb.chain([bRefresh, refApi, refMsg]);

  const wikiEmoji = uidId('su_wiki_scroll');
  gb.advBtn('cc_btn_web', hubMsg, {
    label: 'Web Wiki /cauca',
    style: 'LINK',
    URL: 'https://wiki.thodong.com/cauca/',
    ...(wikiEmoji ? { emoji: { id: wikiEmoji, name: 'su_wiki_scroll', animated: Boolean(CUSTOM_EMOJIS_RAW.su_wiki_scroll?.animated) }, emoji_id: wikiEmoji } : {}),
    row: '4',
    weight: '4',
    orderComponent: true,
  }, { x: 3170, y: 820 });

  return { name: 'cauca', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: gb.elements() };
}

// ============================================================================
// 2. /quanli — 100% V2.1 Menu & Buttons Preserved + Row 3 « Ca Trực Vàng Chủ Quán »
// ============================================================================
export function buildQuanliV22Command() {
  const gb = new GraphBuilder();
  const root = gb.rootSlash('quanli', 'Phố Thương Nghiệp Tiên Giới (/quanli) — Mở quán, Ca Trực Vàng, Bảo dưỡng & thu Linh Thạch', { ephemeral: false });
  gb.errorHandlerWait();

  const ack = embedMsg(gb, 'ql_ack', {
    title: `${em('su_sparkle')} Đang mở Phố Thương Nghiệp /quanli...`,
    description: 'Đang tải danh sách quán, Ca Trực Vàng, độ bền bảo dưỡng, mùa hiện tại và doanh thu của bạn...',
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

  // Row 1: 100% Vietnamese Select Menu (12 options preserved verbatim)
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
          { label: 'Tên hoặc Mã Linh Thú cần xếp', variable: 'pet_id', placeholder: 'VD: xich_diem_chuc_long_vuong hoặc #4531', required: true, defaultValue: '' },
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
          { label: 'Tên hoặc Mã Linh Thú cần rút', variable: 'pet_id', placeholder: 'VD: xich_diem_chuc_long_vuong hoặc #4531', required: true, defaultValue: '' },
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
          { label: 'Tên / Mã Pet (bỏ trống = Pet Chính)', variable: 'pet_id', placeholder: 'Bỏ trống nếu dùng Pet Chính', required: false, defaultValue: '' },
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
          { label: 'Tên / Mã Pet (bỏ trống = Pet Chính)', variable: 'pet_id', placeholder: 'Bỏ trống nếu dùng Pet Chính', required: false, defaultValue: '' },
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
          { label: 'Tên / Mã Pet (bỏ trống = Pet Chính)', variable: 'pet_id', placeholder: 'Bỏ trống nếu dùng Pet Chính', required: false, defaultValue: '' },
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

  // Row 2: Quick 1-click buttons + LINK button (preserved verbatim)
  const bClaim = gb.advBtn('ql_btn_claim', hubMsg, btnCfg('Thu Doanh Thu', 'SUCCESS', '', '2', '1', 'hide', 'user', 'su_linhthach'), { x: 150, y: 740 });
  const bUnlock = gb.advBtn('ql_btn_unlock', hubMsg, btnCfg('Mở Khóa Ô Quán', 'PRIMARY', '', '2', '2', 'hide', 'user', 'su_sparkle'), { x: 420, y: 740 });
  const bVac = gb.advBtn('ql_btn_vac', hubMsg, btnCfg('Nghỉ Phép Quán', 'SECONDARY', '', '2', '3', 'hide', 'user', 'su_pet_paw'), { x: 690, y: 740 });
  const bLogs = gb.advBtn('ql_btn_logs', hubMsg, btnCfg('Sổ Khách Quý', 'SECONDARY', '', '2', '4', 'hide', 'user', 'shop_guestbook'), { x: 960, y: 740 });
  const wikiEmoji = uidId('su_wiki_scroll');
  gb.advBtn('ql_btn_web', hubMsg, {
    label: 'Web Wiki /quanli',
    style: 'LINK',
    URL: 'https://wiki.thodong.com/quanli/',
    ...(wikiEmoji ? { emoji: { id: wikiEmoji, name: 'su_wiki_scroll', animated: Boolean(CUSTOM_EMOJIS_RAW.su_wiki_scroll?.animated) }, emoji_id: wikiEmoji } : {}),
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

  // Row 3: « Ca Trực Vàng Chủ Quán » (6 Ca/Ngày • 30p CD)
  // 3A. ql_shift_chef — Đứng Bếp Điều Vị (+ tùy chọn Cá Tươi /cauca 1.5x)
  const bShiftChef = gb.advBtn('ql_shift_chef', hubMsg, btnCfg('Đứng Bếp', 'PRIMARY', 'ql_shift_chef', '3', '1', 'hide', 'user', 'ql_shift_chef'), { x: 2350, y: 740 });
  const shChefStart = apiAction(gb, 'ql_sh_chef_start', 'ql_sh_chef_res', 'POST', `${BACKEND_BASE}/api/quanli/shift/start`, JSON.stringify({
    userId: '{user_id}',
    shiftType: 'chef',
  }), { x: 2350, y: 900 });
  gb.link(bShiftChef, shChefStart);

  const cChefChoose = gb.cmp('ql_sh_chef_cond', '{ql_sh_chef_res.response.step}', 'choose', 'equal_to', { ignoreCase: true }, { x: 2350, y: 1060 });
  gb.link(shChefStart, cChefChoose.condId);

  const chefChoiceMsg = embedMsg(gb, 'ql_sh_chef_card', {
    title: '{ql_sh_chef_res.response.title}',
    description: '{ql_sh_chef_res.response.message}',
    thumbnailUrl: '{ql_sh_chef_res.response.thumbnail_url}',
    color: '#f59e0b',
    ephemeral: true,
  }, { x: 2200, y: 1230 });
  gb.link(cChefChoose.yes, chefChoiceMsg);

  [0, 1, 2].forEach((choiceIdx) => {
    // Row 1: Standard choices 1 / 2 / 3
    const bStd = gb.advBtn(`ql_chef_c${choiceIdx}`, chefChoiceMsg, btnCfg(`Phương Án ${choiceIdx + 1}`, 'PRIMARY', '', '1', String(choiceIdx + 1), 'hide', 'user', 'ql_shift_chef'), { x: 1950 + choiceIdx * 200, y: 1400 });
    const aStd = apiAction(gb, `ql_chef_c${choiceIdx}_api`, `ql_chef_c${choiceIdx}_res`, 'POST', `${BACKEND_BASE}/api/quanli/shift/resolve`, JSON.stringify({
      userId: '{user_id}',
      shiftType: 'chef',
      choiceIndex: choiceIdx,
      shiftNonce: '{ql_sh_chef_res.response.nonce}',
      useFreshFish: false,
    }), { x: 1950 + choiceIdx * 200, y: 1550 });
    const mStd = embedMsg(gb, `ql_chef_c${choiceIdx}_msg`, {
      title: `{ql_chef_c${choiceIdx}_res.response.title}`,
      description: `{ql_chef_c${choiceIdx}_res.response.message}`,
      color: '#10b981',
      ephemeral: true,
    }, { x: 1950 + choiceIdx * 200, y: 1700 });
    gb.chain([bStd, aStd, mStd]);

    // Row 2: Fresh Fish 1.5x choices 1 / 2 / 3
    const bFish = gb.advBtn(`ql_chef_f${choiceIdx}`, chefChoiceMsg, btnCfg(`PA ${choiceIdx + 1} + Cá Tươi (1.5x)`, 'SUCCESS', '', '2', String(choiceIdx + 1), 'hide', 'user', 'fish_p1_nguyet_anh_cam_ly'), { x: 1950 + choiceIdx * 200, y: 1860 });
    const aFish = apiAction(gb, `ql_chef_f${choiceIdx}_api`, `ql_chef_f${choiceIdx}_res`, 'POST', `${BACKEND_BASE}/api/quanli/shift/resolve`, JSON.stringify({
      userId: '{user_id}',
      shiftType: 'chef',
      choiceIndex: choiceIdx,
      shiftNonce: '{ql_sh_chef_res.response.nonce}',
      useFreshFish: true,
    }), { x: 1950 + choiceIdx * 200, y: 2010 });
    const mFish = embedMsg(gb, `ql_chef_f${choiceIdx}_msg`, {
      title: `{ql_chef_f${choiceIdx}_res.response.title}`,
      description: `{ql_chef_f${choiceIdx}_res.response.message}`,
      color: '#10b981',
      ephemeral: true,
    }, { x: 1950 + choiceIdx * 200, y: 2160 });
    gb.chain([bFish, aFish, mFish]);
  });

  const chefErrMsg = embedMsg(gb, 'ql_sh_chef_err', {
    title: '{ql_sh_chef_res.response.title}',
    description: '{ql_sh_chef_res.response.message}',
    color: '#ef4444',
    ephemeral: true,
  }, { x: 2550, y: 1230 });
  gb.link(cChefChoose.no, chefErrMsg);

  // 3B. ql_shift_vip_tea — Tiếp Đón Khách Quý
  const bShiftVip = gb.advBtn('ql_shift_vip_tea', hubMsg, btnCfg('Tiếp Đón VIP', 'SUCCESS', 'ql_shift_vip_tea', '3', '2', 'hide', 'user', 'ql_shift_vip_tea'), { x: 3000, y: 740 });
  const shVipStart = apiAction(gb, 'ql_sh_vip_start', 'ql_sh_vip_res', 'POST', `${BACKEND_BASE}/api/quanli/shift/start`, JSON.stringify({
    userId: '{user_id}',
    shiftType: 'vip',
  }), { x: 3000, y: 900 });
  gb.link(bShiftVip, shVipStart);

  const cVipChoose = gb.cmp('ql_sh_vip_cond', '{ql_sh_vip_res.response.step}', 'choose', 'equal_to', { ignoreCase: true }, { x: 3000, y: 1060 });
  gb.link(shVipStart, cVipChoose.condId);

  const vipChoiceMsg = embedMsg(gb, 'ql_sh_vip_card', {
    title: '{ql_sh_vip_res.response.title}',
    description: '{ql_sh_vip_res.response.message}',
    thumbnailUrl: '{ql_sh_vip_res.response.thumbnail_url}',
    color: '#8b5cf6',
    ephemeral: true,
  }, { x: 2880, y: 1230 });
  gb.link(cVipChoose.yes, vipChoiceMsg);

  [0, 1, 2].forEach((choiceIdx) => {
    const bVip = gb.advBtn(`ql_vip_c${choiceIdx}`, vipChoiceMsg, btnCfg(`Phương Án ${choiceIdx + 1}`, 'SUCCESS', '', '1', String(choiceIdx + 1), 'hide', 'user', 'ql_shift_vip_tea'), { x: 2720 + choiceIdx * 200, y: 1400 });
    const aVip = apiAction(gb, `ql_vip_c${choiceIdx}_api`, `ql_vip_c${choiceIdx}_res`, 'POST', `${BACKEND_BASE}/api/quanli/shift/resolve`, JSON.stringify({
      userId: '{user_id}',
      shiftType: 'vip',
      choiceIndex: choiceIdx,
      shiftNonce: '{ql_sh_vip_res.response.nonce}',
    }), { x: 2720 + choiceIdx * 200, y: 1550 });
    const mVip = embedMsg(gb, `ql_vip_c${choiceIdx}_msg`, {
      title: `{ql_vip_c${choiceIdx}_res.response.title}`,
      description: `{ql_vip_c${choiceIdx}_res.response.message}`,
      color: '#10b981',
      ephemeral: true,
    }, { x: 2720 + choiceIdx * 200, y: 1700 });
    gb.chain([bVip, aVip, mVip]);
  });

  const vipErrMsg = embedMsg(gb, 'ql_sh_vip_err', {
    title: '{ql_sh_vip_res.response.title}',
    description: '{ql_sh_vip_res.response.message}',
    color: '#ef4444',
    ephemeral: true,
  }, { x: 3250, y: 1230 });
  gb.link(cVipChoose.no, vipErrMsg);

  // 3C. ql_shift_festival_drum — Quảng Bá Lễ Hội (instant 1-step)
  const bShiftFest = gb.advBtn('ql_shift_festival_drum', hubMsg, btnCfg('Quảng Bá Lễ Hội', 'SECONDARY', 'ql_shift_festival_drum', '3', '3', 'hide', 'user', 'ql_shift_festival_drum'), { x: 3550, y: 740 });
  const shFestApi = apiAction(gb, 'ql_sh_fest_api', 'ql_sh_fest_res', 'POST', `${BACKEND_BASE}/api/quanli/shift/start`, JSON.stringify({
    userId: '{user_id}',
    shiftType: 'festival',
  }), { x: 3550, y: 900 });
  const shFestMsg = embedMsg(gb, 'ql_sh_fest_msg', {
    title: '{ql_sh_fest_res.response.title}',
    description: '{ql_sh_fest_res.response.message}',
    thumbnailUrl: '{ql_sh_fest_res.response.thumbnail_url}',
    color: '#ec4899',
    ephemeral: true,
  }, { x: 3550, y: 1060 });
  gb.chain([bShiftFest, shFestApi, shFestMsg]);

  return { name: 'quanli', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: gb.elements() };
}

// ============================================================================
// 3. /top — Thiên Bảng (+ merchant & fishing Ngư Bảng Tiên Hồ)
// ============================================================================
export function buildTopV22Command() {
  const gb = new GraphBuilder();
  const root = gb.rootSlash(
    'top',
    'Bảng Xếp Hạng Server: Tu Vi, Lực Chiến, Phú Hộ, Tiên Lữ, Chat, Voice, Thương Hội & Ngư Bảng',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  gb.option('bang_xep_hang', 'string', 'Chọn bảng xếp hạng muốn xem (fishing = Ngư Bảng Tiên Hồ)', {
    required: true,
    choices: ['level', 'power', 'wealth', 'marry', 'chat', 'voice', 'merchant', 'fishing'],
    x: 420,
    y: 0,
  });

  const ack = embedMsg(gb, 'top_ack', {
    title: `${em('su_winner_trophy', em('su_sparkle'))} Đang tổng hợp Thiên Bảng...`,
    description: 'Đang truy vấn Bảng Xếp Hạng `{option_bang_xep_hang}` toàn server...',
    color: '#38bdf8',
    actionId: 'top_ack',
  }, { x: 0, y: 200 });
  gb.link(root, ack);

  const topApi = apiAction(
    gb,
    'top_api',
    'top_res',
    'GET',
    `${BACKEND_BASE}/api/leaderboard?type={option_bang_xep_hang}&limit=10`,
    '',
    { x: 0, y: 360 },
  );
  gb.link(ack, topApi);

  const topEdit = embedMsg(gb, 'top_edit', {
    title: '{top_res.response.title}',
    description: '{top_res.response.summary_leaderboard}',
    color: '#f59e0b',
    editId: 'top_ack',
  }, { x: 0, y: 520 });
  gb.link(topApi, topEdit);

  return { name: 'top', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: gb.elements() };
}

// ============================================================================
// HARDENED CDP DEPLOYMENT + OFFLINE / POST-SAVE VALIDATION
// ============================================================================
function fetchJsonWithTimeout(url, timeoutMs = CDP_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`HTTP timeout after ${timeoutMs}ms: ${url}`));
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

async function deployCommandViaHardenedCDP({ groupId = PROFILE_GROUP_ID, name, elements, inventory }) {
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

    for (let i = 0; i < 180; i++) {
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

export function assertStrictBotGhostGraph(cmd, label) {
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

  if ((cmd.name === 'cauca' || label.includes('/cauca')) && els.length >= 250) {
    throw new Error(`[${label}] Exceeds 250-element budget (${els.length} >= 250)`);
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
    cauca: buildCaucaV22Command,
    quanli: buildQuanliV22Command,
    top: buildTopV22Command,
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
      console.log(`[v2.2 wave4 backup] Saved pre-deploy compressed_tree backup to ${backupPath}`);
    }
  }

  for (const key of targets) {
    const fn = builders[key];
    if (!fn) throw new Error(`Unknown --only target: ${key}`);
    const cmd = fn();
    const { els, comp } = assertStrictBotGhostGraph(cmd, `/${cmd.name}`);
    console.log(`[v2.2 wave4 ${key}] Validated ${els.length} elements cleanly (compressed ${(comp.length / 1024).toFixed(1)} KB, dryRun=${dryRun}).`);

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
    console.error('[deploy_v2_2_wave4_botghost ERROR]', err);
    process.exit(1);
  });
}
