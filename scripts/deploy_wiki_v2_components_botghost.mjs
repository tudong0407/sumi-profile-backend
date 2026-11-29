/**
 * scripts/deploy_wiki_v2_components_botghost.mjs
 * SuMi Family — Đại tu toàn bộ /wiki sang Discord Components V2 (Container, Text, Separator, Media Gallery, Action Row):
 *   - /wiki (không chọn option): Mở Hub Menu Công Khai giữ nguyên vĩnh viễn trong kênh.
 *   - Bấm chuyên mục từ Hub: Mở thẻ Components V2 Ẩn (Ephemeral) riêng cho từng người — không trôi kênh, không đè nhau.
 *   - /wiki chuyen_muc:<cat>: Mở thẳng chuyên mục Công Khai để chia sẻ.
 *   - Phân trang: Dropdown "Chọn Trang" nối tiếp 8 lượt liên hoàn (8-hop edit-in-place) cho cả 10 chuyên mục -> triệt để không mất nút/menu ở Trang 3+.
 *   - Thư viện tra cứu chi tiết (264 Pháp Bảo • 150 Linh Thú + Tiến Hóa • 161 Lãnh Địa): Nâng cấp sang Components V2 kèm Media Gallery ảnh lớn.
 *
 * Usage:
 *   node scripts/deploy_wiki_v2_components_botghost.mjs --dry-run
 *   node scripts/deploy_wiki_v2_components_botghost.mjs
 */

import WebSocket from 'ws';
globalThis.WebSocket = WebSocket;

import fs from 'node:fs';
import {
  GraphBuilder,
  deployViaCDP,
  validateGraph,
} from './ga_builder_lib.mjs';
import { em, emId } from '../src/config/emojiHelper.js';
import {
  EQUIPMENT_CATALOG,
  PET_CATALOG,
  DOMAIN_CATALOG,
  DIVINE_SENSE_CATALOG,
  DIVINE_REALM_CATALOG,
} from '../src/data/catalog.js';
import { WIKI_CATEGORIES } from '../src/services/wikiService.js';

const PROFILE_GROUP_ID = '1782127263978';
const BACKEND_BASE = 'https://sumi-profile-backend.onrender.com';
const AUTHOR_ONLY_MSG = 'Chỉ người mở bảng này mới có thể chuyển trang!';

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

function tierEmojiKey(rk) {
  if (rk === 'supreme') return 'su_tier_toithuong';
  if (rk === 'mythic') return 'su_tier_thanthoai';
  if (rk === 'epic') return 'su_tier_tien';
  if (rk === 'rare') return 'su_tier_linh';
  return 'su_tier_pham';
}

function chunkArray(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

class WikiV2GraphBuilder extends GraphBuilder {
  constructor() {
    super();
    this._v2Seq = 0;
  }

  _nextCompId(prefix) {
    this._v2Seq += 1;
    return `comp_wiki_v2_${prefix}_${this._v2Seq}`;
  }

  apiAction(id, variableName, method, url, rawBody = '', pos = { x: 0, y: 0 }) {
    return this.act(id, 'api_action', {
      name: variableName,
      ephemeral: false,
      request_options: {
        method,
        url,
        headers: [],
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
          failOnError: false,
        },
      },
      success_handles: false,
    }, pos);
  }

  /**
   * Tạo node advanced_message chuẩn Discord Components V2 của BotGhost V8:
   *  - 1 Container viền màu chứa: các text blocks xen kẽ separator + optional media_gallery
   *  - Các action_row đặt ngay dưới Container (parent_id: null) + sinh child nodes advMessageSelectMenu / advMessageButton tương ứng
   */
  v2Message(id, {
    accentColor = '#ec4899',
    blocks = [],
    imageUrl = '',
    actionRows = [],
    target = { reply: true },
    editId = null,
    action_id = null,
    ephemeral = false,
  }, { x = 0, y = 0 } = {}) {
    const cleanBlocks = blocks.filter((b) => String(b || '').trim().length > 0);
    if (cleanBlocks.length === 0) {
      throw new Error(`V2 message "${id}" must have at least 1 non-empty text block`);
    }

    const containerId = this._nextCompId('cnt');
    const v2Components = [
      {
        id: containerId,
        type: 'container',
        parent_id: null,
        data: {
          accent_color: accentColor || '',
          spoiler: false,
        },
      },
    ];

    cleanBlocks.forEach((content, idx) => {
      if (idx > 0) {
        v2Components.push({
          id: this._nextCompId('sep'),
          type: 'separator',
          parent_id: containerId,
          data: { spacing: 'SMALL', divider: 'true' },
        });
      }
      v2Components.push({
        id: this._nextCompId('txt'),
        type: 'text',
        parent_id: containerId,
        data: {
          content: String(content),
          allowed_mentions: [],
        },
      });
    });

    if (imageUrl && String(imageUrl).trim()) {
      const insertAt = cleanBlocks.length > 1 ? v2Components.length - 2 : v2Components.length;
      const galleryBlock = [
        {
          id: this._nextCompId('sep'),
          type: 'separator',
          parent_id: containerId,
          data: { spacing: 'SMALL', divider: 'true' },
        },
        {
          id: this._nextCompId('gal'),
          type: 'media_gallery',
          parent_id: containerId,
          data: {
            items: [{ url: String(imageUrl).trim(), description: '', spoiler: false }],
          },
        },
      ];
      v2Components.splice(insertAt, 0, ...galleryBlock);
    }

    const createdChildren = [];

    actionRows.forEach((rowItems, rowIdx) => {
      if (!Array.isArray(rowItems) || rowItems.length === 0) return;
      const rowId = this._nextCompId(`row${rowIdx}`);
      v2Components.push({
        id: rowId,
        type: 'action_row',
        parent_id: null,
        data: { components: [] },
      });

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
          const nodeOpts = {
            title: 'Select Menu',
            description: 'ComponentsV2 select_menu',
            v2ComponentId: compId,
            v2ParentId: rowId,
          };
          v2Components.push({
            id: compId,
            type: 'select_menu',
            parent_id: rowId,
            data: { node_options: nodeOpts, data: selData, __selected: false },
          });
          const childNodeId = item.nodeId || `v2_select_menu_${compId}`;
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
          const btnData = {
            type: 'button',
            label: String(item.label).slice(0, 80),
            style: item.style || 'SECONDARY',
            v2ComponentId: compId,
            validated: true,
            showReplies: item.showReplies || 'hide',
            ...(item.emoji_id ? { emoji_id: String(item.emoji_id) } : {}),
            ...(item.who_can_press ? {
              who_can_press: item.who_can_press,
              ...(item.who_can_press === 'user' ? { who_can_press_message: item.who_can_press_message || AUTHOR_ONLY_MSG } : {}),
            } : {}),
          };
          const nodeOpts = {
            title: 'Button',
            description: 'ComponentsV2 button',
            v2ComponentId: compId,
            v2ParentId: rowId,
          };
          v2Components.push({
            id: compId,
            type: 'button',
            parent_id: rowId,
            data: { node_options: nodeOpts, data: btnData, __selected: false },
          });
          const childNodeId = item.nodeId || `v2_button_${compId}`;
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
      });
    });

    if (v2Components.length > 40) {
      throw new Error(`V2 message "${id}" exceeds 40 components (${v2Components.length})`);
    }

    const msgData = {
      type: 'advanced_message',
      useComponentsV2: true,
      ephemeral: Boolean(ephemeral),
      target,
      messageType: 'basic',
      message: { content: '', embeds: [] },
      components: [],
      componentsV2Data: {
        version: 2,
        components: v2Components,
      },
      reactions: '',
    };
    if (editId) msgData.edit_id = editId;
    if (action_id) msgData.action_id = action_id;

    this.act(id, 'advanced_message', msgData, { x, y });
    return { msgId: id, children: createdChildren };
  }
}

function buildPageOptionsForCategory(catId) {
  const cat = WIKI_CATEGORIES[catId];
  const pages = Array.isArray(cat?.pages) ? cat.pages : [];
  const iconByCat = {
    overview: 'su_wiki_scroll',
    realms: 'su_realm_7_hondondao',
    battle: 'su_arena',
    equipment: 'su_crossed_swords',
    pets: 'su_pet_paw',
    domains: 'su_realm_star',
    roles: 'su_medal_role',
    economy: 'su_linhthach',
    explorer: 'explorer_world_map_v14',
    glossary: 'su_wiki_scroll',
  };
  const emKey = iconByCat[catId] || 'su_wiki_scroll';
  return pages.map((p) => {
    const rawSub = String(p.subtitle || `Trang ${p.page}/${pages.length}`);
    const parts = rawSub.split('—');
    const shortLabel = parts.length > 1 ? parts.slice(1).join('—').trim() : rawSub;
    return {
      label: `Trang ${p.page}/${pages.length}: ${shortLabel}`.slice(0, 95),
      description: rawSub.slice(0, 95),
      emoji_id: uidId(emKey),
      value: String(p.page),
    };
  });
}

function buildEquipmentDropdownOptions(items) {
  return items.map((it) => ({
    label: `${it.item_name}`,
    description: `${it.rarity} • ${it.element} • ${it.hax_skill || 'Nội tại cơ bản'}`,
    emoji_id: uidId(it.item_id, tierEmojiKey(it.rarity_key)),
    value: it.item_id,
  }));
}

function buildPetDropdownOptions(pets) {
  return pets.map((p) => ({
    label: `${p.pet_name}`,
    description: `${p.rarity} • ${p.element} • ${p.hax_skill}`,
    emoji_id: uidId(p.pet_type, 'su_pet_paw'),
    value: p.pet_type,
  }));
}

function buildDomainDropdownOptions(items, kind) {
  return items.map((it) => {
    if (kind === 'domain') {
      return {
        label: `${it.name} (${it.element})`,
        description: `${it.rarity} • ${it.base_energy} Mạch${it.is_unique ? ' • Độc Nhất' : ''}`,
        emoji_id: uidId(it.domain_id, 'su_realm_star'),
        value: it.domain_id,
      };
    }
    if (kind === 'sense') {
      return {
        label: it.name,
        description: `${it.rarity} • +${it.bonus_energy} Mạch • +${Math.round((it.buff_boost_pct || 0) * 100)}% Buff Vực`,
        emoji_id: uidId(it.sense_id, 'su_realm_star'),
        value: it.sense_id,
      };
    }
    return {
      label: it.name,
      description: `${it.rarity} • +${Math.round((it.debuff_boost_pct || 0) * 100)}% Debuff Vực`,
      emoji_id: uidId(it.realm_id, 'dao_ap_crest'),
      value: it.realm_id,
    };
  });
}

export function buildWikiV2Cmd() {
  const gb = new WikiV2GraphBuilder();
  gb.rootSlash('wiki', 'Cẩm nang Tu Tiên SuMi Family v1.8 (Components V2 • 10 mục & 3 thư viện tra cứu)', { ephemeral: false });
  gb.errorHandlerWait();

  gb.option('chuyen_muc', 'string', 'Chuyên mục cần mở công khai trong kênh (tùy chọn)', {
    required: false,
    choices: ['overview', 'realms', 'battle', 'equipment', 'pets', 'domains', 'roles', 'economy', 'explorer', 'glossary'],
    x: 420,
    y: 0,
  });

  const wikiHubOptions = [
    { label: 'Tổng Quan & Bộ Lệnh Tu Tiên', description: 'Khởi đầu tân thủ, nhịp hằng ngày & toàn bộ lệnh v1.8', emoji_id: uidId('su_wiki_scroll'), value: 'overview' },
    { label: 'Cảnh Giới & Thăng Cấp EXP', description: '7 Đại Cảnh Giới, công thức EXP & 8 mốc Level Role', emoji_id: uidId('su_realm_7_hondondao'), value: 'realms' },
    { label: 'Đấu Trường, Ngũ Hành & Linh Vực', description: 'Luật 1v1, Buff SET, Sát Thương Chuẩn & Tổ Đội Linh Mạch', emoji_id: uidId('su_arena'), value: 'battle' },
    { label: 'Kho Pháp Bảo Loadout (264 Món)', description: '90 Vũ Khí • 87 Bảo Ngọc • 87 Chiến Hồn • Khắc Ấn D→S', emoji_id: uidId('su_crossed_swords'), value: 'equipment' },
    { label: 'Linh Thú, Thiện Cảm & Chân Thần', description: '150 Pet • /upgrade • 40 Tiến Hóa • Tự Chăm Farm • Quà Đồng Hành', emoji_id: uidId('su_pet_paw'), value: 'pets' },
    { label: 'Linh Vực • Thần Thức • Thần Cảnh', description: '65 Linh Vực • 48 Thần Thức • 48 Thần Cảnh & Đạo Áp', emoji_id: uidId('su_realm_star'), value: 'domains' },
    { label: 'Role Quyền Năng & Quyền Discord', description: '40 Role Quyền Năng (3 trang) & giải thích chi tiết từng gói', emoji_id: uidId('su_medal_role'), value: 'roles' },
    { label: 'Kinh Tế, Trà Đạo & Tháp 500 Tầng', description: '/daily, /thuongtra, Tổng Luck 5 nguồn, Tháp 500 & Luyện Đan', emoji_id: uidId('su_linhthach'), value: 'economy' },
    { label: 'Khám Phá Đại Lục & Bản Đồ 4K', description: '12 Địa Danh, đồng bộ Bộ 1/2/3 & Thuận Hệ Địa Hình', emoji_id: uidId('explorer_world_map_v14'), value: 'explorer' },
    { label: 'Từ Điển Thuật Ngữ Chiến Đấu (4 Trang)', description: 'Giải thích chuẩn hóa Xuyên DEF, Khiên, Vực, Đạo Áp, CC', emoji_id: uidId('su_wiki_scroll'), value: 'glossary' },
  ];

  // Root Router: có chuyen_muc -> Công khai; trống -> Hub Công Khai (chọn mục mở Ephemeral)
  const cRoot = gb.cond('w2_root_cond', 'comparison', { base_value: '{option_chuyen_muc}', target: { self: true } }, { x: 0, y: 180 });
  gb.link('root', cRoot);

  const catMetaList = [
    { key: 'overview', accent: '#ec4899', hasPage1Img: false, x: -2400 },
    { key: 'realms', accent: '#a855f7', hasPage1Img: false, x: -1800 },
    { key: 'battle', accent: '#f43f5e', hasPage1Img: true, x: -1200 },
    { key: 'equipment', accent: '#f59e0b', hasPage1Img: false, subKind: 'equipment', x: -600 },
    { key: 'pets', accent: '#ec4899', hasPage1Img: false, subKind: 'pets', x: 0 },
    { key: 'domains', accent: '#a855f7', hasPage1Img: false, subKind: 'domains', x: 600 },
    { key: 'roles', accent: '#a855f7', hasPage1Img: false, x: 1200 },
    { key: 'economy', accent: '#10b981', hasPage1Img: false, x: 1800 },
    { key: 'explorer', accent: '#10b981', hasPage1Img: true, x: 2400 },
    { key: 'glossary', accent: '#38bdf8', hasPage1Img: false, x: 3000 },
  ];

  const pubBranches = {};
  for (const c of catMetaList) {
    pubBranches[c.key] = gb.branch(cRoot, `w2_br_pub_${c.key}`, 'comparison', { type: 'equal_to', comparison_value: c.key, ignoreCase: true }, { x: c.x, y: 340 });
  }
  const brHub = gb.elseBranch(cRoot, 'w2_br_hub', 'comparison', { x: 0, y: 340 });

  // =========================================================================
  // 1. Public Hub Menu (/wiki không đối số) -> giữ nguyên mãi mãi
  // =========================================================================
  const hubRes = gb.v2Message('msg_wiki_v2_hub', {
    accentColor: '#ec4899',
    ephemeral: false,
    target: { reply: true },
    blocks: [
      `## ${uidEm('su_wiki_scroll')} CẨM NANG TU TIÊN SUMI FAMILY (v1.8)\n-# Toàn bộ luật chơi, chỉ số, trang bị, linh thú & kinh tế được chia thành 10 chuyên mục chuẩn hóa`,
      [
        `### ${uidEm('su_pin_sigil')} Hướng Dẫn & Tra Cứu Nhanh`,
        `• **Đọc Riêng Tư (Không Trôi Kênh):** Chọn chuyên mục ở menu bên dưới — thẻ Components V2 sẽ mở **riêng cho bạn** *(nhiều người đọc cùng lúc không đè nhau)*.`,
        `• **Chia Sẻ Công Khai:** Gõ \`/wiki chuyen_muc:<tên_mục>\` để hiện bảng trực tiếp cho mọi người cùng xem.`,
        `• **Chuyển Trang Liên Tục:** Mỗi chuyên mục có menu **Chọn Trang** ngay bên dưới để nhảy thẳng từng trang không bị mất nút.`,
      ].join('\n'),
      [
        `### ${uidEm('su_sparkle')} 10 Chuyên Mục & 3 Thư Viện Tra Cứu`,
        `• **Cơ Bản & Lệnh:** \`Tổng Quan\` • \`Cảnh Giới & EXP\` • \`Role Quyền Năng (40)\` • \`Kinh Tế & Tháp 500\``,
        `• **Chiến Đấu & Thư Viện:** \`Đấu Trường & Linh Mạch\` • \`Pháp Bảo (264)\` • \`Linh Thú (150)\` • \`Lãnh Địa (161)\``,
        `• **Khám Phá & Giải Nghĩa:** \`Khám Phá Đại Lục (12 Map)\` • \`Từ Điển Thuật Ngữ (4 Trang)\``,
      ].join('\n'),
      `-# Chọn 1 chuyên mục ở menu bên dưới để mở Cẩm Nang Components V2`,
    ],
    actionRows: [
      [
        {
          kind: 'select',
          nodeId: 'sel_wiki_v2_hub',
          placeholder: 'Chọn chuyên mục Cẩm Nang Tu Tiên (10 mục)...',
          customVariableName: 'picked_wiki_v2_hub',
          basic_options: wikiHubOptions,
          showReplies: 'hide',
          who_can_press: 'everyone',
        },
      ],
    ],
  }, { x: 0, y: 520 });
  gb.link(brHub, hubRes.msgId);

  const hubCondId = 'w2_hub_cond';
  gb.cond(hubCondId, 'comparison', { base_value: '{picked_wiki_v2_hub}', target: { self: true } }, { x: 0, y: 760 });
  gb.link('sel_wiki_v2_hub', hubCondId);

  const ephBranches = {};
  for (let i = 0; i < catMetaList.length; i += 1) {
    const c = catMetaList[i];
    if (i === catMetaList.length - 1) {
      ephBranches[c.key] = gb.elseBranch(hubCondId, `w2_br_eph_${c.key}`, 'comparison', { x: c.x, y: 920 });
    } else {
      ephBranches[c.key] = gb.branch(hubCondId, `w2_br_eph_${c.key}`, 'comparison', { type: 'equal_to', comparison_value: c.key, ignoreCase: true }, { x: c.x, y: 920 });
    }
  }

  // =========================================================================
  // 2. Shared Ephemeral Sub-Hub Libraries (264 Pháp Bảo • 150 Pet • 161 Lãnh Địa)
  // =========================================================================
  const attachV2PagedDropdowns = ({
    listMsgId,
    title,
    subtitle,
    accentColor,
    labelPrefix,
    options,
    totalCount,
    keyPrefix,
    varRefName,
    detailAckId,
    baseX,
    baseY,
  }) => {
    const optChunks = chunkArray(options, 25);
    const totalPages = Math.max(1, Math.ceil(optChunks.length / 2));

    const makeListRows = (chunkOffset, chunkSlice, pageNum, hasNext, hasPrev) => {
      let itemOffset = chunkOffset * 25;
      const rows = [];
      chunkSlice.forEach((chunk, localIdx) => {
        const startNo = itemOffset + 1;
        const endNo = itemOffset + chunk.length;
        itemOffset += chunk.length;
        const selNodeId = `sel_v2_${keyPrefix}_p${pageNum}_${localIdx + 1}`;
        const varName = `picked_v2_${keyPrefix}_p${pageNum}_${localIdx + 1}`;
        rows.push([
          {
            kind: 'select',
            nodeId: selNodeId,
            placeholder: `${labelPrefix} (${startNo}–${endNo} / ${totalCount})...`,
            customVariableName: varName,
            basic_options: chunk,
            showReplies: 'hide',
            who_can_press: 'user',
            setVar: { selNodeId, varName },
          },
        ]);
      });
      if (hasNext) {
        rows.push([
          {
            kind: 'button',
            nodeId: `btn_v2_${keyPrefix}_next`,
            label: `Trang Sau (51–${totalCount})`,
            style: 'PRIMARY',
            emoji_id: uidId('su_arrow_right'),
            showReplies: 'hide',
            who_can_press: 'user',
          },
        ]);
      } else if (hasPrev) {
        rows.push([
          {
            kind: 'button',
            nodeId: `btn_v2_${keyPrefix}_prev`,
            label: 'Trang Trước (1–50)',
            style: 'SECONDARY',
            emoji_id: uidId('su_arrow_left'),
            showReplies: 'hide',
            who_can_press: 'user',
          },
        ]);
      }
      return rows;
    };

    const wireSelectTargets = (rows, px, py) => {
      rows.forEach((row, rIdx) => {
        row.forEach((item) => {
          if (item.kind !== 'select') return;
          const setId = `set_${item.nodeId}`;
          gb.act(setId, 'set_unique_variable', { reference: varRefName, value: `{${item.customVariableName}}`, success_handles: false }, { x: px + rIdx * 180, y: py + 240 });
          gb.link(item.nodeId, setId);
          gb.link(setId, detailAckId);
        });
      });
    };

    const page1Rows = makeListRows(0, optChunks.slice(0, 2), 1, totalPages > 1, false);
    gb.v2Message(listMsgId, {
      accentColor,
      ephemeral: true,
      target: { reply: true },
      editId: listMsgId,
      blocks: [
        `## ${title}\n-# ${subtitle} (${totalCount} mục • Trang 1/${totalPages})`,
        `### ${uidEm('su_pin_sigil')} Hướng Dẫn Tra Cứu\n• Chọn 1 mục trong menu bên dưới để xem thẻ **Components V2** kèm hình ảnh lớn sắc nét & thông số đầy đủ.`,
        `-# Trang 1/${totalPages} • Bấm chọn trong menu để mở thẻ chi tiết`,
      ],
      actionRows: page1Rows,
    }, { x: baseX, y: baseY });
    wireSelectTargets(page1Rows, baseX, baseY);

    if (totalPages > 1) {
      const p2MsgId = `${listMsgId}_p2`;
      const p1BackMsgId = `${listMsgId}_p1`;
      const page2Rows = makeListRows(2, optChunks.slice(2, 4), 2, false, true);
      gb.v2Message(p2MsgId, {
        accentColor,
        ephemeral: true,
        target: { editId: listMsgId },
        action_id: listMsgId,
        blocks: [
          `## ${title}\n-# ${subtitle} (Mục 51–${totalCount} / ${totalCount} • Trang 2/2)`,
          `### ${uidEm('su_pin_sigil')} Hướng Dẫn Tra Cứu\n• Đang xem mục **51–${totalCount}**. Chọn 1 mục bên dưới để mở thẻ chi tiết, hoặc bấm **Trang Trước** để quay lại \`1–50\`.`,
          `-# Trang 2/2 • Thư Viện Tra Cứu SuMi Family`,
        ],
        actionRows: page2Rows,
      }, { x: baseX + 260, y: baseY + 420 });
      gb.link(`btn_v2_${keyPrefix}_next`, p2MsgId);
      wireSelectTargets(page2Rows, baseX + 260, baseY + 420);

      const page1BackRows = makeListRows(0, optChunks.slice(0, 2), 3, false, false);
      gb.v2Message(p1BackMsgId, {
        accentColor,
        ephemeral: true,
        target: { editId: listMsgId },
        action_id: listMsgId,
        blocks: [
          `## ${title}\n-# ${subtitle} (Mục 1–50 / ${totalCount} • Trang 1/2)`,
          `### ${uidEm('su_pin_sigil')} Hướng Dẫn Tra Cứu\n• Đang xem mục **1–50**. Chọn 1 mục bên dưới để mở thẻ chi tiết.`,
          `-# Trang 1/2 • Thư Viện Tra Cứu SuMi Family`,
        ],
        actionRows: page1BackRows,
      }, { x: baseX + 260, y: baseY + 840 });
      gb.link(`btn_v2_${keyPrefix}_prev`, p1BackMsgId);
      wireSelectTargets(page1BackRows, baseX + 260, baseY + 840);
    }
  };

  // --- Detail Card Pipelines (Shared, Ephemeral V2 + Media Gallery) ---
  // A) Equipment Detail
  gb.v2Message('eq_v2_detail_ack', {
    accentColor: '#f59e0b',
    ephemeral: true,
    target: { reply: true },
    editId: 'eq_v2_detail_ack',
    blocks: [
      `## ${uidEm('su_crossed_swords')} Đang Tải Thẻ Pháp Bảo...\n-# Đang tra cứu chỉ số, HAX & chủ sở hữu Độc Nhất`,
      `-# Vui lòng chờ trong giây lát...`,
    ],
  }, { x: -600, y: 5200 });
  gb.apiAction('eq_v2_detail_api', 'item_v2_res', 'GET', `${BACKEND_BASE}/api/wiki/item/{wiki_item_id}`, '', { x: -600, y: 5380 });
  gb.link('eq_v2_detail_ack', 'eq_v2_detail_api');
  gb.v2Message('eq_v2_detail_edit', {
    accentColor: '#f59e0b',
    ephemeral: true,
    target: { editId: 'eq_v2_detail_ack' },
    action_id: 'eq_v2_detail_ack',
    blocks: [
      '{item_v2_res.response.v2.header}',
      '{item_v2_res.response.v2.body}',
      '{item_v2_res.response.v2.footer}',
    ],
    imageUrl: `${BACKEND_BASE}/api/wiki/item/{wiki_item_id}.webp?v=1.8`,
  }, { x: -600, y: 5560 });
  gb.link('eq_v2_detail_api', 'eq_v2_detail_edit');

  const slotSpecs = [
    { key: 'weapon', label: 'Vũ Khí', emoji: 'su_crossed_swords' },
    { key: 'gem', label: 'Bảo Ngọc', emoji: 'su_linhthach' },
    { key: 'soul', label: 'Chiến Hồn', emoji: 'su_thunder_hax' },
  ];
  slotSpecs.forEach((sp, idx) => {
    const items = EQUIPMENT_CATALOG.filter((e) => e.item_type === sp.key);
    attachV2PagedDropdowns({
      listMsgId: `msg_v2_eq_${sp.key}`,
      title: `${uidEm(sp.emoji)} KHO ${sp.label.toUpperCase()}`,
      subtitle: 'Thư viện Pháp Bảo Loadout',
      accentColor: '#f59e0b',
      labelPrefix: sp.label,
      options: buildEquipmentDropdownOptions(items),
      totalCount: items.length,
      keyPrefix: `eq_${sp.key}`,
      varRefName: 'wiki_item_id',
      detailAckId: 'eq_v2_detail_ack',
      baseX: -900 + idx * 320,
      baseY: 4200,
    });
  });

  // B) Pets Detail (+ 6-hop Base <-> Tiến Hóa Chân Thần Splash Toggle)
  gb.v2Message('pet_v2_detail_ack', {
    accentColor: '#ec4899',
    ephemeral: true,
    target: { reply: true },
    editId: 'pet_v2_detail_ack',
    blocks: [
      `## ${uidEm('su_pet_paw')} Đang Tải Thẻ Linh Thú...\n-# Đang tra cứu hệ nguyên tố, chỉ số, HAX & Ultimate Tiến Hóa`,
      `-# Vui lòng chờ trong giây lát...`,
    ],
  }, { x: 100, y: 5200 });
  gb.apiAction('pet_v2_detail_api', 'pet_v2_res', 'GET', `${BACKEND_BASE}/api/wiki/pet/{wiki_pet_id}`, '', { x: 100, y: 5380 });
  gb.link('pet_v2_detail_ack', 'pet_v2_detail_api');

  const petToggleGate = gb.cmp('pet_v2_can_toggle', '{pet_v2_res.response.can_toggle_form}', 'true', 'equal_to', { ignoreCase: true, option: '', not: false }, { x: 100, y: 5540 });
  gb.link('pet_v2_detail_api', petToggleGate.condId);

  gb.v2Message('pet_v2_detail_edit', {
    accentColor: '#ec4899',
    ephemeral: true,
    target: { editId: 'pet_v2_detail_ack' },
    action_id: 'pet_v2_detail_ack',
    blocks: [
      '{pet_v2_res.response.v2.header}',
      '{pet_v2_res.response.v2.body}',
      '{pet_v2_res.response.v2.footer}',
    ],
    imageUrl: `${BACKEND_BASE}/api/wiki/pet/{wiki_pet_id}.webp?v=1.8&form=base`,
  }, { x: -80, y: 5720 });
  gb.link(petToggleGate.no, 'pet_v2_detail_edit');

  const firstEvoDetail = gb.v2Message('pet_v2_detail_edit_evo', {
    accentColor: '#ec4899',
    ephemeral: true,
    target: { editId: 'pet_v2_detail_ack' },
    action_id: 'pet_v2_detail_ack',
    blocks: [
      '{pet_v2_res.response.v2.header}',
      '{pet_v2_res.response.v2.body}',
      '{pet_v2_res.response.v2.footer}',
    ],
    imageUrl: `${BACKEND_BASE}/api/wiki/pet/{wiki_pet_id}.webp?v=1.8&form=base`,
    actionRows: [
      [
        {
          kind: 'button',
          nodeId: 'btn_v2_wpet_tgl_0',
          label: 'Đổi Dạng (Thường ↔ Chân Thần)',
          style: 'PRIMARY',
          emoji_id: uidId('su_tier_toithuong'),
          showReplies: 'hide',
          who_can_press: 'user',
        },
      ],
    ],
  }, { x: 300, y: 5720 });
  gb.link(petToggleGate.yes, firstEvoDetail.msgId);

  let prevPetBtnIds = ['btn_v2_wpet_tgl_0'];
  let prevPetResVar = 'pet_v2_res';
  for (let hop = 1; hop <= 6; hop += 1) {
    const ty = 5900 + hop * 320;
    const apiId = `wpet_v2_tgl_${hop}_api`;
    const resVar = `wpet_v2_tgl_${hop}_res`;
    const btnEvoId = `btn_v2_wpet_tgl_${hop}_e`;
    const btnBaseId = `btn_v2_wpet_tgl_${hop}_b`;
    const condId = `wpet_v2_form_${hop}_cond`;
    const msgEvoId = `wpet_v2_tgl_${hop}_evo`;
    const msgBaseId = `wpet_v2_tgl_${hop}_base`;
    const isLast = hop === 6;

    gb.apiAction(apiId, resVar, 'GET', `${BACKEND_BASE}/api/wiki/pet/{pet_v2_res.response.entity_id}?form={${prevPetResVar}.response.toggle_target_form}`, '', { x: 300, y: ty - 160 });
    for (const pb of prevPetBtnIds) gb.link(pb, apiId);

    const formGate = gb.cmp(condId, `{${resVar}.response.current_form}`, 'evo', 'equal_to', { ignoreCase: true, option: '', not: false }, { x: 300, y: ty - 40 });
    gb.link(apiId, formGate.condId);

    const makeTglRow = (bId) => (isLast ? [] : [[{
      kind: 'button',
      nodeId: bId,
      label: 'Đổi Dạng (Thường ↔ Chân Thần)',
      style: 'PRIMARY',
      emoji_id: uidId('su_tier_toithuong'),
      showReplies: 'hide',
      who_can_press: 'user',
    }]]);

    gb.v2Message(msgEvoId, {
      accentColor: '#ec4899',
      ephemeral: true,
      target: { editId: 'pet_v2_detail_ack' },
      action_id: 'pet_v2_detail_ack',
      blocks: [`{${resVar}.response.v2.header}`, `{${resVar}.response.v2.body}`, `{${resVar}.response.v2.footer}`],
      imageUrl: `${BACKEND_BASE}/api/wiki/pet/{pet_v2_res.response.entity_id}.webp?v=1.8&form=evo`,
      actionRows: makeTglRow(btnEvoId),
    }, { x: 180, y: ty + 80 });
    gb.link(formGate.yes, msgEvoId);

    gb.v2Message(msgBaseId, {
      accentColor: '#ec4899',
      ephemeral: true,
      target: { editId: 'pet_v2_detail_ack' },
      action_id: 'pet_v2_detail_ack',
      blocks: [`{${resVar}.response.v2.header}`, `{${resVar}.response.v2.body}`, `{${resVar}.response.v2.footer}`],
      imageUrl: `${BACKEND_BASE}/api/wiki/pet/{pet_v2_res.response.entity_id}.webp?v=1.8&form=base`,
      actionRows: makeTglRow(btnBaseId),
    }, { x: 460, y: ty + 80 });
    gb.link(formGate.no, msgBaseId);

    prevPetBtnIds = [btnEvoId, btnBaseId];
    prevPetResVar = resVar;
  }

  const stdPets = PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi);
  const lowPets = stdPets.filter((p) => ['common', 'rare', 'epic'].includes(p.rarity_key));
  const normMythicPets = stdPets.filter((p) => p.rarity_key === 'mythic' && !p.is_unique);
  const uniqueAllPets = stdPets.filter((p) => p.is_unique);
  const petSubHubs = [
    { key: 'low', label: `Phàm/Linh/Tiên (${lowPets.length})`, style: 'SECONDARY', icon: 'su_tier_tien', items: lowPets },
    { key: 'mythic', label: `Thần Thoại (${normMythicPets.length})`, style: 'PRIMARY', icon: 'su_tier_thanthoai', items: normMythicPets },
    { key: 'unique', label: '40 Tối Thượng & Ult', style: 'DANGER', icon: 'evo_crystal', items: uniqueAllPets },
  ];
  petSubHubs.forEach((sh, idx) => {
    attachV2PagedDropdowns({
      listMsgId: `msg_v2_pet_${sh.key}`,
      title: `${uidEm(sh.icon, 'su_pet_paw')} KHO LINH THÚ — ${sh.label.toUpperCase()}`,
      subtitle: 'Thư viện Linh Thú Tiên Giới',
      accentColor: '#ec4899',
      labelPrefix: sh.label,
      options: buildPetDropdownOptions(sh.items),
      totalCount: sh.items.length,
      keyPrefix: `pet_${sh.key}`,
      varRefName: 'wiki_pet_id',
      detailAckId: 'pet_v2_detail_ack',
      baseX: 100 + idx * 320,
      baseY: 4200,
    });
  });

  // C) Domains Detail
  gb.v2Message('dom_v2_detail_ack', {
    accentColor: '#a855f7',
    ephemeral: true,
    target: { reply: true },
    editId: 'dom_v2_detail_ack',
    blocks: [
      `## ${uidEm('su_realm_star')} Đang Tải Thẻ Lãnh Địa...\n-# Đang tra cứu Linh Mạch, Đạo Áp, hiệu ứng & chủ Độc Nhất`,
      `-# Vui lòng chờ trong giây lát...`,
    ],
  }, { x: 1100, y: 5200 });
  gb.apiAction('dom_v2_detail_api', 'dom_v2_res', 'GET', `${BACKEND_BASE}/api/wiki/domain/{wiki_domain_id}`, '', { x: 1100, y: 5380 });
  gb.link('dom_v2_detail_ack', 'dom_v2_detail_api');
  gb.v2Message('dom_v2_detail_edit', {
    accentColor: '#a855f7',
    ephemeral: true,
    target: { editId: 'dom_v2_detail_ack' },
    action_id: 'dom_v2_detail_ack',
    blocks: [
      '{dom_v2_res.response.v2.header}',
      '{dom_v2_res.response.v2.body}',
      '{dom_v2_res.response.v2.footer}',
    ],
    imageUrl: `${BACKEND_BASE}/assets/domains/{wiki_domain_id}.webp?v=1.5`,
  }, { x: 1100, y: 5560 });
  gb.link('dom_v2_detail_api', 'dom_v2_detail_edit');

  const pubDomains = DOMAIN_CATALOG.filter((d) => !d.is_exclusive_fuyumi);
  const pubSenses = DIVINE_SENSE_CATALOG.filter((s) => !s.is_exclusive_fuyumi);
  const pubRealms = DIVINE_REALM_CATALOG.filter((r) => !r.is_exclusive_fuyumi);
  const domSubHubs = [
    { key: 'domain', kind: 'domain', label: `Linh Vực (${pubDomains.length})`, style: 'PRIMARY', icon: 'su_realm_star', items: pubDomains },
    { key: 'sense', kind: 'sense', label: `Thần Thức (${pubSenses.length})`, style: 'SECONDARY', icon: 'su_sparkle', items: pubSenses },
    { key: 'realm', kind: 'realm', label: `Thần Cảnh (${pubRealms.length})`, style: 'DANGER', icon: 'dao_ap_crest', items: pubRealms },
  ];
  domSubHubs.forEach((sh, idx) => {
    attachV2PagedDropdowns({
      listMsgId: `msg_v2_dom_${sh.key}`,
      title: `${uidEm(sh.icon, 'su_realm_star')} KHO LÃNH ĐỊA — ${sh.label.toUpperCase()}`,
      subtitle: 'Thư viện Linh Vực • Thần Thức • Thần Cảnh',
      accentColor: '#a855f7',
      labelPrefix: sh.label,
      options: buildDomainDropdownOptions(sh.items, sh.kind),
      totalCount: sh.items.length,
      keyPrefix: `dom_${sh.key}`,
      varRefName: 'wiki_domain_id',
      detailAckId: 'dom_v2_detail_ack',
      baseX: 1100 + idx * 320,
      baseY: 4200,
    });
  });

  // =========================================================================
  // 3. Helper: Render 1 Chuyên Mục Components V2 + Dropdown Chọn Trang 8 Lượt Liên Hoàn
  // =========================================================================
  const buildSubHubActionRow = (subKind, suffix) => {
    if (subKind === 'equipment') {
      return slotSpecs.map((sp) => ({
        kind: 'button',
        nodeId: `btn_sh_eq_${sp.key}_${suffix}`,
        targetListMsgId: `msg_v2_eq_${sp.key}`,
        label: `${sp.label} (${EQUIPMENT_CATALOG.filter((e) => e.item_type === sp.key).length})`,
        style: 'SECONDARY',
        emoji_id: uidId(sp.emoji),
        showReplies: 'hide',
        who_can_press: 'everyone',
      }));
    }
    if (subKind === 'pets') {
      return petSubHubs.map((sh) => ({
        kind: 'button',
        nodeId: `btn_sh_pet_${sh.key}_${suffix}`,
        targetListMsgId: `msg_v2_pet_${sh.key}`,
        label: sh.label,
        style: sh.style,
        emoji_id: uidId(sh.icon, 'su_pet_paw'),
        showReplies: 'hide',
        who_can_press: 'everyone',
      }));
    }
    if (subKind === 'domains') {
      return domSubHubs.map((sh) => ({
        kind: 'button',
        nodeId: `btn_sh_dom_${sh.key}_${suffix}`,
        targetListMsgId: `msg_v2_dom_${sh.key}`,
        label: sh.label,
        style: sh.style,
        emoji_id: uidId(sh.icon, 'su_realm_star'),
        showReplies: 'hide',
        who_can_press: 'everyone',
      }));
    }
    return null;
  };

  const wireSubHubRowLinks = (msgObj) => {
    for (const ch of msgObj.children) {
      if (ch.kind === 'button' && ch.item?.targetListMsgId) {
        gb.link(ch.nodeId, ch.item.targetListMsgId);
      }
    }
  };

  const attachCategoryFlow = ({ modePrefix, entryBranch, catMeta, isEphemeral }) => {
    const { key: catId, accent, hasPage1Img, subKind, x } = catMeta;
    const pageOptions = buildPageOptionsForCategory(catId);
    const maxHops = pageOptions.length >= 3 ? 6 : 4;
    const rootMsgId = `msg_${modePrefix}_${catId}_root`;
    const initApiId = `api_${modePrefix}_${catId}_init`;
    const initVar = `v2_${modePrefix}_${catId}_r0`;
    const page1StaticImage = catId === 'battle'
      ? `${BACKEND_BASE}/api/wiki/chart/elements.webp?v=1.8`
      : catId === 'explorer'
        ? `${BACKEND_BASE}/api/explorer/map.webp?v=1.4`
        : '';

    gb.apiAction(initApiId, initVar, 'GET', `${BACKEND_BASE}/api/wiki?category=${catId}&page=1`, '', { x, y: 1120 });
    gb.link(entryBranch, initApiId);

    const makeRowsForHop = (hopIdx) => {
      const rows = [];
      if (hopIdx < maxHops) {
        rows.push([
          {
            kind: 'select',
            nodeId: `sel_pg_${modePrefix}_${catId}_h${hopIdx}`,
            placeholder: `Chọn trang ${WIKI_CATEGORIES[catId]?.pages?.length ? `(1–${WIKI_CATEGORIES[catId].pages.length} trang)` : ''}...`,
            customVariableName: `picked_pg_${modePrefix}_${catId}_h${hopIdx}`,
            basic_options: pageOptions,
            showReplies: 'hide',
            who_can_press: 'user',
          },
        ]);
      }
      const subRow = buildSubHubActionRow(subKind, `${modePrefix}_h${hopIdx}`);
      if (subRow) rows.push(subRow);
      return rows;
    };

    const rootMsg = gb.v2Message(rootMsgId, {
      accentColor: accent,
      ephemeral: isEphemeral,
      target: { reply: true },
      editId: rootMsgId,
      blocks: [
        `{${initVar}.response.v2.header}`,
        `{${initVar}.response.v2.block_1}`,
        `{${initVar}.response.v2.block_2}`,
        `{${initVar}.response.v2.footer}`,
      ],
      imageUrl: hasPage1Img ? page1StaticImage : '',
      actionRows: makeRowsForHop(0),
    }, { x, y: 1300 });
    gb.link(initApiId, rootMsg.msgId);
    wireSubHubRowLinks(rootMsg);

    // Unrolled page switcher (4 hops cho 2 trang, 6 hops cho 3-4 trang) -> luôn đủ menu qua mọi trang!
    let prevSelectIds = [`sel_pg_${modePrefix}_${catId}_h0`];
    let prevPickedVar = `picked_pg_${modePrefix}_${catId}_h0`;

    for (let hop = 1; hop <= maxHops; hop += 1) {
      const hy = 1300 + hop * 320;
      const apiId = `api_pg_${modePrefix}_${catId}_h${hop}`;
      const resVar = `v2_pg_${modePrefix}_${catId}_h${hop}`;
      gb.apiAction(apiId, resVar, 'GET', `${BACKEND_BASE}/api/wiki?category=${catId}&page={${prevPickedVar}}`, '', { x, y: hy - 140 });
      for (const sId of prevSelectIds) gb.link(sId, apiId);

      const nextRows = makeRowsForHop(hop);

      if (hasPage1Img) {
        const condId = `cond_img_${modePrefix}_${catId}_h${hop}`;
        const gate = gb.cmp(condId, `{${prevPickedVar}}`, '1', 'equal_to', { ignoreCase: true, option: '', not: false }, { x, y: hy - 40 });
        gb.link(apiId, gate.condId);

        const nextRowsNoImg = makeRowsForHop(hop).map((r) => r.map((it) => ({
          ...it,
          nodeId: it.kind === 'select' ? `${it.nodeId}_noimg` : `${it.nodeId}_noimg`,
        })));

        const msgImg = gb.v2Message(`msg_pg_${modePrefix}_${catId}_h${hop}_img`, {
          accentColor: accent,
          ephemeral: isEphemeral,
          target: { editId: rootMsgId },
          action_id: rootMsgId,
          blocks: [`{${resVar}.response.v2.header}`, `{${resVar}.response.v2.block_1}`, `{${resVar}.response.v2.block_2}`, `{${resVar}.response.v2.footer}`],
          imageUrl: page1StaticImage,
          actionRows: nextRows,
        }, { x: x - 120, y: hy + 80 });
        gb.link(gate.yes, msgImg.msgId);
        wireSubHubRowLinks(msgImg);

        const msgPlain = gb.v2Message(`msg_pg_${modePrefix}_${catId}_h${hop}_plain`, {
          accentColor: accent,
          ephemeral: isEphemeral,
          target: { editId: rootMsgId },
          action_id: rootMsgId,
          blocks: [`{${resVar}.response.v2.header}`, `{${resVar}.response.v2.block_1}`, `{${resVar}.response.v2.block_2}`, `{${resVar}.response.v2.footer}`],
          imageUrl: '',
          actionRows: nextRowsNoImg,
        }, { x: x + 120, y: hy + 80 });
        gb.link(gate.no, msgPlain.msgId);
        wireSubHubRowLinks(msgPlain);

        if (hop < maxHops) {
          prevSelectIds = [`sel_pg_${modePrefix}_${catId}_h${hop}`, `sel_pg_${modePrefix}_${catId}_h${hop}_noimg`];
          prevPickedVar = `picked_pg_${modePrefix}_${catId}_h${hop}`;
        }
      } else {
        const msgNext = gb.v2Message(`msg_pg_${modePrefix}_${catId}_h${hop}`, {
          accentColor: accent,
          ephemeral: isEphemeral,
          target: { editId: rootMsgId },
          action_id: rootMsgId,
          blocks: [`{${resVar}.response.v2.header}`, `{${resVar}.response.v2.block_1}`, `{${resVar}.response.v2.block_2}`, `{${resVar}.response.v2.footer}`],
          imageUrl: '',
          actionRows: nextRows,
        }, { x, y: hy + 40 });
        gb.link(apiId, msgNext.msgId);
        wireSubHubRowLinks(msgNext);

        if (hop < maxHops) {
          prevSelectIds = [`sel_pg_${modePrefix}_${catId}_h${hop}`];
          prevPickedVar = `picked_pg_${modePrefix}_${catId}_h${hop}`;
        }
      }
    }
  };

  for (const c of catMetaList) {
    attachCategoryFlow({ modePrefix: 'eph', entryBranch: ephBranches[c.key], catMeta: c, isEphemeral: true });
    attachCategoryFlow({ modePrefix: 'pub', entryBranch: pubBranches[c.key], catMeta: { ...c, x: c.x + 120 }, isEphemeral: false });
  }

  return gb.elements();
}

export function validateWikiV2TreeStrict(els) {
  const errs = validateGraph(els);
  if (errs.length > 0) {
    throw new Error(`validateGraph failed: ${errs.join('; ')}`);
  }
  const nodes = els.filter((e) => !e.source);
  const v2Msgs = nodes.filter((n) => n.data?.data?.type === 'advanced_message');
  for (const m of v2Msgs) {
    const d = m.data.data;
    if (!d.useComponentsV2 || !d.componentsV2Data) {
      throw new Error(`Message ${m.id} missing useComponentsV2`);
    }
    const comps = d.componentsV2Data.components || [];
    if (comps.length > 40) {
      throw new Error(`Message ${m.id} has ${comps.length} > 40 V2 components`);
    }
    for (const c of comps) {
      if (c.type === 'text' && !String(c.data?.content || '').trim()) {
        throw new Error(`Message ${m.id} has empty text block`);
      }
      if (c.type === 'media_gallery' && !String(c.data?.items?.[0]?.url || '').trim()) {
        throw new Error(`Message ${m.id} has empty media_gallery url`);
      }
    }
  }
  return { totalElements: els.length, totalNodes: nodes.length, totalV2Messages: v2Msgs.length };
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const els = buildWikiV2Cmd();
  const stats = validateWikiV2TreeStrict(els);

  if (dryRun) {
    console.log('[DRY-RUN OK] /wiki Components V2 verified:', stats);
    return;
  }

  console.log(`Deploying /wiki Components V2 (${stats.totalElements} els, ${stats.totalV2Messages} V2 msgs) via Edge CDP...`);
  const res = await deployViaCDP({
    groupId: PROFILE_GROUP_ID,
    mode: 'slash',
    name: 'wiki',
    elements: els,
    enabled: true,
  });
  if (!res?.ok) {
    throw new Error(`Deploy /wiki V2 failed: ${JSON.stringify(res)}`);
  }
  console.log(`[OK] slash:wiki | prob=${res.probText} | canSave=${res.canSave} | builderSaveRequired=${res.builderSaveRequired} | nodes=${res.savedSummary?.decompressedCount}`);
}

const isCli = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isCli) {
  main().catch((err) => {
    console.error('[DEPLOY FAILED]', err);
    process.exit(1);
  });
}
