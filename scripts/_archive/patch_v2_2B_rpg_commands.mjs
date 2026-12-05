/**
 * scripts/patch_v2_2B_rpg_commands.mjs
 * Ver 2.2B Track 3A — Deterministic Offline BotGhost Builder, Patcher & Validator
 * for ALL 58 Enabled RPG Slash Commands (Shards 1–5).
 *
 * Strictly Offline:
 *   - Reads `botghost_v2_2B_live_dump.json` + `tmp/botghost_v2_2_latency_sweep_pre_backup.json`
 *   - Does NOT connect to Edge CDP `127.0.0.1:9222`
 *   - Does NOT touch `src/*`
 *   - Outputs verified bundle `tmp/v2_2B_patched_rpg_trees.json`
 *
 * Usage:
 *   node scripts/patch_v2_2B_rpg_commands.mjs --verify
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';
import {
  GraphBuilder,
  GA_GROUP_ID,
  SUMI_GUILD_ID,
  SUMI_BACKEND_BASE,
  CANONICAL_ADV_MSG_NODE_OPTIONS,
  AUTHOR_ONLY_WARN_MSG,
  UPDATE_GATE_BTN_LABEL_V22,
  UPDATE_GATE_DONE_TITLE_V22,
  OFFLINE_ACT_NODE_OPTIONS,
  OFFLINE_COND_NODE_OPTIONS,
  OFFLINE_OPT_NODE_OPTIONS,
  attachErrWaitFallbackIfSilent,
  buildUpdateGate,
  hydrateCanonicalNodeOptions,
  validateGraph,
  validateRegexSafety,
} from './ga_builder_lib.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const LIVE_DUMP_PATH =
  'C:/Users/Fuyumi-ASUSF16/.gemini/antigravity/brain/6c4e030b-fb59-4575-8414-9779337f61d9/scratch/botghost_v2_2B_live_dump.json';
const PRE_BACKUP_PATH = path.join(REPO_ROOT, 'tmp', 'botghost_v2_2_latency_sweep_pre_backup.json');
const OUTPUT_BUNDLE_PATH = path.join(REPO_ROOT, 'tmp', 'v2_2B_patched_rpg_trees.json');

const RPG_GROUP_ID = GA_GROUP_ID; // '1782127263978'
const BACKEND_BASE = SUMI_BACKEND_BASE; // 'https://api.thodong.com'
const EXPLORER_MAP_CDN_URL = 'https://cdn.thodong.com/maps/explorer_world_map_v14.webp';

const NON_RPG_IN_GROUP = new Set([
  'giveaway_create',
  'giveaway_end',
  'giveaway_cancel',
  'reroll',
  'giveaway_list',
  'giveaway_check',
]);

export const DELETED_EMOJI_REMAP = Object.freeze({
  '1573965871087485050': '1578596194597339146', // food_survival_pill
  '1573965883770933279': '1578596218722975825', // food_yield_tea
  '1573965895422705744': '1578596242202693692', // food_speed_fruit
  '1573965904960688160': '1578596263627325481', // explorer_revive_elixir
  '1573965916776046642': '1578596289023705138', // enchant_stone_absolute
  '1575068934372069426': '1578596315313471568', // pill_ess_1
  '1575068949819953252': '1578596341502845002', // pill_ess_2
});

// Gate buttons intentionally left clickable by non-invoker partners/invitees/teammates (rendered ephemerally)
const INVITEE_OR_PARTNER_GATE_BTNS = new Set([
  'pt_inv_acc_gate_btn',
  'pt_inv_dec_gate_btn',
  'mrs_gate_btn',
  'tn_dk_u_gate_btn',
]);

// ============================================================================
// Shared Graph & AST Manipulation Helpers
// ============================================================================
function cloneJson(v) {
  return JSON.parse(JSON.stringify(v));
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function walkStringsDeep(val, fn) {
  if (typeof val === 'string') return fn(val);
  if (Array.isArray(val)) return val.map((item) => walkStringsDeep(item, fn));
  if (isPlainObject(val)) {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = walkStringsDeep(v, fn);
    }
    return out;
  }
  return val;
}

function splitElements(elements) {
  const nodes = [];
  const edges = [];
  const byId = new Map();
  for (const el of elements) {
    if (el.source && el.target) {
      edges.push(el);
    } else {
      nodes.push(el);
      byId.set(el.id, el);
    }
  }
  return { nodes, edges, byId };
}

function makeEdge(source, target, { sourceHandle = 'action', targetHandle = 'action', type = 'custom' } = {}) {
  const sh = sourceHandle || '';
  const th = targetHandle || '';
  return {
    source,
    target,
    ...(sourceHandle ? { sourceHandle } : {}),
    ...(targetHandle ? { targetHandle } : {}),
    type,
    animated: false,
    arrowHeadType: 'arrowclosed',
    id: `reactflow__edge-${source}${sh}-${target}${th}`,
  };
}

function makeComponentEdge(parentMsgId, compId) {
  return {
    source: parentMsgId,
    sourceHandle: 'components_source',
    target: compId,
    type: 'step',
    animated: false,
    arrowHeadType: 'arrowclosed',
    id: `reactflow__edge-${parentMsgId}components_source-${compId}`,
  };
}

function makeStepEdge(source, target) {
  return {
    source,
    target,
    type: 'step',
    animated: false,
    arrowHeadType: 'arrowclosed',
    id: `reactflow__edge-${source}-${target}`,
  };
}

function bypassAndRemoveNode(elements, removeId) {
  const hasNode = elements.some((el) => !el.source && el.id === removeId);
  if (!hasNode) return elements;

  const edges = elements.filter((el) => el.source && el.target);
  const incoming = edges.filter((e) => e.target === removeId);
  const outgoing = edges.filter((e) => e.source === removeId && e.sourceHandle !== 'components_source');

  const kept = elements.filter((el) => {
    if (el.source && el.target) return el.source !== removeId && el.target !== removeId;
    return el.id !== removeId;
  });

  const edgeKey = (e) => `${e.source}|${e.sourceHandle || ''}|${e.target}|${e.targetHandle || ''}`;
  const seenKeys = new Set(kept.filter((el) => el.source && el.target).map(edgeKey));
  const seenIds = new Set(kept.map((el) => el.id));

  for (const inc of incoming) {
    for (const out of outgoing) {
      if (inc.source === out.target) continue;
      const sh = inc.sourceHandle || 'action';
      const th = out.targetHandle || 'action';
      const cand = {
        source: inc.source,
        target: out.target,
        sourceHandle: sh,
        targetHandle: th,
        type: inc.type || out.type || 'custom',
        animated: false,
        arrowHeadType: 'arrowclosed',
        id: `reactflow__edge-${inc.source}${sh}-${out.target}${th}`,
      };
      const k = edgeKey(cand);
      if (seenKeys.has(k)) continue;
      let finalId = cand.id;
      let seq = 2;
      while (seenIds.has(finalId)) finalId = `${cand.id}_${seq++}`;
      cand.id = finalId;
      seenKeys.add(k);
      seenIds.add(finalId);
      kept.push(cand);
    }
  }
  return kept;
}

function removeNodesAndIncidentEdges(elements, removeIdSet) {
  return elements.filter((el) => {
    if (el.source && el.target) {
      return !removeIdSet.has(el.source) && !removeIdSet.has(el.target);
    }
    return !removeIdSet.has(el.id);
  });
}

function createApiNode(id, name, method, url, rawBody = '', pos = { x: 0, y: 0 }) {
  const isPost = method === 'POST';
  return {
    id,
    type: 'action',
    draggable: true,
    position: pos,
    width: 330,
    height: 100,
    data: {
      node_options: { ...OFFLINE_ACT_NODE_OPTIONS.api_action },
      data: {
        type: 'api_action',
        validated: true,
        linked: true,
        name,
        ephemeral: false,
        request_options: {
          method,
          url,
          headers: isPost
            ? [
                { key: 'Content-Type', value: 'application/json' },
                { key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' },
              ]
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
            ...(isPost ? { jsonSafeVariables: true, bodyMode: 'raw', contentType: 'application/json' } : {}),
            failOnError: false,
          },
        },
        success_handles: false,
      },
    },
  };
}

function createEmbedMsgNode(
  id,
  {
    title,
    description = '',
    color = '#ec4899',
    imageUrl = '',
    footer = '',
    fields = [],
    ephemeral = false,
    messageType = 'basic',
    target = { reply: true },
    editId = undefined,
    action_id = undefined,
  },
  pos = { x: 0, y: 0 },
) {
  const data = {
    type: 'advanced_message',
    validated: true,
    linked: true,
    messageType,
    useComponentsV2: false,
    ephemeral: Boolean(ephemeral),
    ...(ephemeral ? { message_hidden: true, stay_hidden: true } : {}),
    target,
    success_handles: false,
    message: {
      content: '',
      embeds: [
        {
          title,
          description,
          color,
          url: '',
          thumbnail: { url: '' },
          image: { url: imageUrl || '' },
          footer: footer ? { text: footer, icon_url: '' } : { text: '', icon_url: '' },
          ...(Array.isArray(fields) && fields.length > 0 ? { fields } : {}),
        },
      ],
    },
    components: [],
    componentsV2Data: null,
    reactions: '',
  };
  if (editId) data.editId = editId;
  if (action_id) data.action_id = action_id;
  return {
    id,
    type: 'action',
    draggable: true,
    position: pos,
    width: 330,
    height: 100,
    data: {
      node_options: { ...CANONICAL_ADV_MSG_NODE_OPTIONS },
      data,
    },
  };
}

function createButtonNode(
  id,
  {
    label,
    style = 'SECONDARY',
    emoji_id = '',
    row = '1',
    weight = '1',
    showReplies = 'hide',
    who_can_press = 'user',
    URL = undefined,
  },
  emojiMap,
  pos = { x: 0, y: 0 },
) {
  const emMeta = emoji_id ? emojiMap.get(String(emoji_id)) : null;
  const isLink = style === 'LINK';
  return {
    id,
    type: 'advMessageButton',
    draggable: true,
    position: pos,
    width: 260,
    height: 80,
    data: {
      node_options: {},
      data: {
        type: 'button',
        label,
        style,
        orderComponent: true,
        row: String(row),
        weight: String(weight),
        showReplies: isLink ? 'hide' : showReplies,
        validated: true,
        ...(emMeta
          ? {
              emoji: { id: emMeta.id, name: emMeta.name, animated: Boolean(emMeta.animated) },
              emoji_id: emMeta.id,
            }
          : {}),
        ...(isLink && URL ? { URL } : {}),
        ...(!isLink && who_can_press
          ? {
              who_can_press,
              ...(who_can_press === 'user' ? { who_can_press_message: AUTHOR_ONLY_WARN_MSG } : {}),
            }
          : {}),
      },
    },
  };
}

function createSelectMenuNode(
  id,
  {
    placeholder,
    customVariableName,
    basic_options,
    row = '1',
    weight = '1',
    showReplies = 'hide',
    who_can_press = 'user',
  },
  pos = { x: 0, y: 0 },
) {
  return {
    id,
    type: 'advMessageSelectMenu',
    draggable: true,
    position: pos,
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
        ...(who_can_press
          ? {
              who_can_press,
              ...(who_can_press === 'user' ? { who_can_press_message: AUTHOR_ONLY_WARN_MSG } : {}),
            }
          : {}),
        validated: true,
        customVariableName,
      },
    },
  };
}

function createComparisonCondBundle(
  condId,
  baseValue,
  cmpValue,
  op = 'equal_to',
  pos = { x: 0, y: 0 },
) {
  const yesId = `${condId}_yes`;
  const noId = `${condId}_no`;
  const condNode = {
    id: condId,
    type: 'condition',
    draggable: true,
    position: pos,
    width: 350,
    height: 100,
    data: {
      node_options: { ...OFFLINE_COND_NODE_OPTIONS.comparison },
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
  const yesNode = {
    id: yesId,
    type: 'conditionChild',
    draggable: true,
    position: { x: pos.x - 160, y: pos.y + 150 },
    width: 260,
    height: 100,
    data: {
      node_options: { type: 'comparison' },
      data: {
        validated: true,
        actions: [],
        type: op,
        comparison_value: cmpValue,
        ignoreCase: true,
        option: '',
        not: false,
      },
    },
  };
  const noNode = {
    id: noId,
    type: 'conditionChild',
    draggable: true,
    position: { x: pos.x + 160, y: pos.y + 150 },
    width: 260,
    height: 100,
    data: {
      node_options: { type: 'comparison' },
      data: {
        type: 'else',
        actions: [],
      },
    },
  };
  return {
    condId,
    yesId,
    noId,
    nodes: [condNode, yesNode, noNode],
    edges: [makeStepEdge(condId, yesId), makeStepEdge(condId, noId)],
  };
}

/**
 * Inserts a `success == "true"` condition before `msgNodeId` so `yes` renders `msgNodeId`
 * (in `okColor`) and `no` renders a dedicated `#ef4444` error clone (`${msgNodeId}_err_br`)
 * without components! Preserves any post-message outgoing `action` edges if `keepActionOutOnErr` is true.
 */
function insertSuccessColorBranch(
  elements,
  {
    msgNodeId,
    resVar,
    okColor = null,
    errColor = '#ef4444',
    errTitle = null,
    errDesc = null,
    ephemeralErr = null,
    keepActionOutOnErr = false,
  },
) {
  const { nodes, edges, byId } = splitElements(elements);
  const msgNode = byId.get(msgNodeId);
  if (!msgNode) return elements;
  const condId = `cmp_ok_${msgNodeId}`;
  if (byId.has(condId)) return elements;

  const incoming = edges.filter((e) => e.target === msgNodeId);
  if (!incoming.length) return elements;

  if (okColor && msgNode.data?.data?.message?.embeds?.[0]) {
    msgNode.data.data.message.embeds[0].color = okColor;
  }

  const pos = msgNode.position || { x: 0, y: 0 };
  const cmp = createComparisonCondBundle(
    condId,
    `{${resVar}.response.success}`,
    'true',
    'equal_to',
    { x: pos.x, y: pos.y - 120 },
  );

  const errMsg = cloneJson(msgNode);
  errMsg.id = `${msgNodeId}_err_br`;
  errMsg.position = { x: pos.x + 260, y: pos.y };
  errMsg.data.data.messageType = 'basic';
  errMsg.data.data.components = [];
  delete errMsg.data.data.editId;
  if (ephemeralErr === true) {
    errMsg.data.data.ephemeral = true;
    errMsg.data.data.message_hidden = true;
    errMsg.data.data.stay_hidden = true;
    errMsg.data.data.target = { reply: true };
    delete errMsg.data.data.action_id;
  }
  if (errMsg.data.data.message?.embeds?.[0]) {
    errMsg.data.data.message.embeds[0].color = errColor;
    errMsg.data.data.message.embeds[0].image = { url: '' };
    if (errTitle) errMsg.data.data.message.embeds[0].title = errTitle;
    if (errDesc) errMsg.data.data.message.embeds[0].description = errDesc;
  }

  // Rewire incoming edges of msgNodeId -> condId
  const nextEdges = edges.map((e) => {
    if (e.target === msgNodeId) {
      const sh = e.sourceHandle || 'action';
      return makeEdge(e.source, condId, {
        sourceHandle: sh,
        targetHandle: e.targetHandle || 'action',
        type: e.type || 'custom',
      });
    }
    return e;
  });

  nextEdges.push(...cmp.edges);
  nextEdges.push(makeEdge(cmp.yesId, msgNodeId));
  nextEdges.push(makeEdge(cmp.noId, errMsg.id));

  if (keepActionOutOnErr) {
    const actionOuts = edges.filter((e) => e.source === msgNodeId && e.sourceHandle !== 'components_source');
    for (const ao of actionOuts) {
      nextEdges.push(makeEdge(errMsg.id, ao.target, { sourceHandle: 'action', targetHandle: ao.targetHandle || 'action' }));
    }
  }

  return [...nodes, ...cmp.nodes, errMsg, ...nextEdges];
}

/**
 * Inserts a full Update Gate branch (`needs_update_ack == "true"`) right after `apiNodeId`.
 */
function insertUpdateGateAfterApi(
  elements,
  emojiMap,
  {
    prefix,
    apiNodeId,
    resVar,
    editId = null,
    anchorNodeId = null,
    ephemeral = false,
    who_can_press = 'user',
  },
) {
  const { nodes, edges, byId } = splitElements(elements);
  const apiNode = byId.get(apiNodeId);
  if (!apiNode || byId.has(`${prefix}_gate`)) return elements;

  const pos = apiNode.position || { x: 0, y: 0 };
  const outEdges = edges.filter((e) => e.source === apiNodeId);
  const keptEdges = edges.filter((e) => e.source !== apiNodeId);

  const cmp = createComparisonCondBundle(
    `${prefix}_gate`,
    `{${resVar}.response.needs_update_ack}`,
    'true',
    'equal_to',
    { x: pos.x, y: pos.y + 150 },
  );

  const gateMsg = createEmbedMsgNode(
    `${prefix}_gate_msg`,
    {
      title: `{${resVar}.response.update_title}`,
      description: `{${resVar}.response.update_description}`,
      color: '#ec4899',
      messageType: 'advanced',
      ephemeral,
      target: editId ? { editId } : { reply: true },
      action_id: editId ? anchorNodeId || editId : undefined,
    },
    { x: pos.x - 260, y: pos.y + 320 },
  );

  const gateBtn = createButtonNode(
    `${prefix}_gate_btn`,
    {
      label: UPDATE_GATE_BTN_LABEL_V22,
      style: 'SUCCESS',
      emoji_id: '1573411649543737426',
      row: '1',
      weight: '1',
      showReplies: 'show',
      who_can_press,
    },
    emojiMap,
    { x: pos.x - 260, y: pos.y + 470 },
  );

  const ackApi = createApiNode(
    `${prefix}_gate_ack_api`,
    `${prefix}_ack_res`,
    'POST',
    `${BACKEND_BASE}/api/update/ack`,
    '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}',
    { x: pos.x - 260, y: pos.y + 620 },
  );

  const doneMsg = createEmbedMsgNode(
    `${prefix}_gate_done_msg`,
    {
      title: UPDATE_GATE_DONE_TITLE_V22,
      description: `{${prefix}_ack_res.response.message}`,
      color: '#10b981',
      ephemeral,
      target: { reply: true },
    },
    { x: pos.x - 260, y: pos.y + 770 },
  );

  const newEdges = [
    ...keptEdges,
    makeEdge(apiNodeId, cmp.condId),
    ...cmp.edges,
    makeEdge(cmp.yesId, gateMsg.id),
    makeComponentEdge(gateMsg.id, gateBtn.id),
    makeEdge(gateBtn.id, ackApi.id),
    makeEdge(ackApi.id, doneMsg.id),
    ...outEdges.map((oe) =>
      makeEdge(cmp.noId, oe.target, {
        sourceHandle: 'action',
        targetHandle: oe.targetHandle || 'action',
        type: oe.type || 'custom',
      }),
    ),
  ];

  return [...nodes, ...cmp.nodes, gateMsg, gateBtn, ackApi, doneMsg, ...newEdges];
}

function encodeQueryUserParamsInUrl(rawUrl) {
  const s = String(rawUrl || '');
  const qIdx = s.indexOf('?');
  if (qIdx < 0) return s;
  const base = s.slice(0, qIdx + 1);
  const qs = s.slice(qIdx + 1).replace(
    /([?&]|^)((?:[A-Za-z0-9_]+)=)(\{(?:user_displayName|user_name|user_icon|user_avatar|option_[A-Za-z0-9_]+)\})/g,
    '$1$2{encode_text[$3]}',
  );
  return base + qs;
}

// ============================================================================
// SHARD 1 PATCHERS (13 Commands)
// ============================================================================
function buildShopConsumablesOptions17() {
  return [
    { label: 'Vé Rèn Pháp Bảo (80 LT)', description: 'Thay 80 LT khi quay Gacha Pháp Bảo (/roll)', emoji_id: '1573411690815430740', value: 'gacha_ticket_equip' },
    { label: 'Vé Triệu Hồi Linh Thú (80 LT)', description: 'Thay 80 LT khi quay Gacha Linh Thú (/roll)', emoji_id: '1573411705046695951', value: 'gacha_ticket_pet' },
    { label: 'Vé Khai Mở Linh Vực (90 LT)', description: 'Thay 90 LT khi quay Linh Vực • Thần Thức • Thần Cảnh', emoji_id: '1574471799570309180', value: 'gacha_ticket_domain' },
    { label: 'Tinh Thạch Nâng Sao (100 LT)', description: 'Nguyên liệu đột phá Sao (1 -> 10★) cho Linh Thú', emoji_id: '1573411662789091480', value: 'pet_star_stone' },
    { label: 'Thẻ Reset Lượt Đi Tháp (200 LT)', description: 'Hồi ngay 5/5 lượt Tháp Thí Luyện • Mua max 5/ngày, giữ 15', emoji_id: '1573660276778078208', value: 'tower_reset_card' },
    { label: 'Đá Khắc Ấn (150 LT)', description: 'Cường hóa Khắc Ấn D→S cho Pet & Pháp Bảo • Mua max 5/ngày', emoji_id: '1573719323610980423', value: 'enchant_stone' },
    { label: 'Thẻ Đổi Danh Hiệu Tu Tiên (300 LT)', description: 'Đổi danh hiệu hiển thị tùy chỉnh trên /profile (/use)', emoji_id: '1573412524509110282', value: 'title_rename_card' },
    { label: 'Hộ Mệnh Linh Đan (180 LT)', description: 'Thức ăn /explorer (A): +8% tỉ lệ sống sót cho Linh Thú', emoji_id: '1578596194597339146', value: 'food_survival_pill' },
    { label: 'Tụ Bảo Tiên Trà (220 LT)', description: 'Thức ăn /explorer (B): +18% Linh Thạch thu về nếu sống', emoji_id: '1578596218722975825', value: 'food_yield_tea' },
    { label: 'Ngự Phong Tốc Quả (250 LT)', description: 'Thức ăn /explorer (C): Rút ngắn 25% thời gian thám hiểm', emoji_id: '1578596242202693692', value: 'food_speed_fruit' },
    { label: 'Cửu Chuyển Hoàn Hồn Lộ (2.500 LT)', description: 'Hồi phục hoàn toàn Linh Thú Độc Nhất trọng thương (/explorer)', emoji_id: '1578596263627325481', value: 'explorer_revive_elixir' },
    { label: 'Tiểu Vận Linh Lộ (1.200 LT)', description: '+20% Luck cho 40 lượt /roll hoặc Đổ Thạch (dùng bằng /equip)', emoji_id: '1574833033792725153', value: 'potion_luck_minor' },
    { label: 'Thiên Cơ Thụy Lộ (3.200 LT)', description: '+40% Luck cho 60 lượt /roll hoặc Đổ Thạch (dùng bằng /equip)', emoji_id: '1574833046899920897', value: 'potion_luck_major' },
    { label: 'Hồng Mông Khí Vận Dịch (6.800 LT)', description: '+60% Luck cho 80 lượt /roll hoặc Đổ Thạch (dùng bằng /equip)', emoji_id: '1574833059419656302', value: 'potion_luck_supreme' },
    { label: 'Thẻ Bảo Vệ Cây & Trứng (600 LT)', description: 'Tự gia hạn +2h cứu ô /farm sắp héo (1 lần/vụ • max 16)', emoji_id: '1575771403633041408', value: 'farm_protect_card' },
    { label: 'Thẻ Bảo Vệ Đan (400 LT)', description: 'Tự gia hạn +2h cứu Lò Luyện Đan sắp nổ (1 lần/mẻ • max 8)', emoji_id: '1575771430791159941', value: 'alchemy_protect_card' },
    { label: 'Thẻ Tẩy Hạn Dung Luyện Độc Nhất (30.000 LT)', description: 'Xóa ngay hồi chiêu 7 ngày Đúc Độc Nhất (/tienhoa -> /use)', emoji_id: '1578394312238956635', value: 'unique_forge_reset_card' },
  ];
}

function buildShopConsumablesDescription17() {
  const lines = [
    '• <a:gacha_ticket_equip:1573411690815430740> **Vé Rèn Pháp Bảo** — **80** <a:su_linhthach:1573411086739439656> *(thay 80 LT khi `/roll` Pháp Bảo)*',
    '• <a:gacha_ticket_pet:1573411705046695951> **Vé Triệu Hồi Linh Thú** — **80** <a:su_linhthach:1573411086739439656> *(thay 80 LT khi `/roll` Linh Thú)*',
    '• <:gacha_ticket_domain:1574471799570309180> **Vé Khai Mở Linh Vực** — **90** <a:su_linhthach:1573411086739439656> *(thay 90 LT khi `/roll` Linh Vực)*',
    '• <a:pet_star_stone:1573411662789091480> **Tinh Thạch Nâng Sao** — **100** <a:su_linhthach:1573411086739439656> *(đột phá 1★ → 10★ tại `/upgrade`)*',
    '• <:tower_reset_card:1573660276778078208> **Thẻ Reset Lượt Đi Tháp** — **200** <a:su_linhthach:1573411086739439656> *(hồi 5/5 lượt Tháp • max 5/ngày, giữ 15)*',
    '• <a:enchant_stone:1573719323610980423> **Đá Khắc Ấn** — **150** <a:su_linhthach:1573411086739439656> *(cường hóa D→S tại `/enchant` • max 5/ngày)*',
    '• <:title_rename_card:1573412524509110282> **Thẻ Đổi Danh Hiệu Tu Tiên** — **300** <a:su_linhthach:1573411086739439656> *(đổi danh hiệu `/profile` qua `/use`)*',
    '• <:food_survival_pill:1578596194597339146> **Hộ Mệnh Linh Đan** — **180** <a:su_linhthach:1573411086739439656> *(Lương thảo `/explorer`: +8% sống sót)*',
    '• <:food_yield_tea:1578596218722975825> **Tụ Bảo Tiên Trà** — **220** <a:su_linhthach:1573411086739439656> *(Lương thảo `/explorer`: +18% sản lượng LT)*',
    '• <:food_speed_fruit:1578596242202693692> **Ngự Phong Tốc Quả** — **250** <a:su_linhthach:1573411086739439656> *(Lương thảo `/explorer`: -25% thời gian)*',
    '• <:explorer_revive_elixir:1578596263627325481> **Cửu Chuyển Hoàn Hồn Lộ** — **2.500** <a:su_linhthach:1573411086739439656> *(hồi sinh Pet trọng thương `/explorer`)*',
    '• <:potion_luck_minor:1574833033792725153> **Tiểu Vận Linh Lộ** — **1.200** <a:su_linhthach:1573411086739439656> *(+20% Luck cho 40 lượt `/roll` & `/dothach`)*',
    '• <:potion_luck_major:1574833046899920897> **Thiên Cơ Thụy Lộ** — **3.200** <a:su_linhthach:1573411086739439656> *(+40% Luck cho 60 lượt `/roll` & `/dothach`)*',
    '• <:potion_luck_supreme:1574833059419656302> **Hồng Mông Khí Vận Dịch** — **6.800** <a:su_linhthach:1573411086739439656> *(+60% Luck cho 80 lượt `/roll` & `/dothach`)*',
    '• <:farm_protect_card:1575771403633041408> **Thẻ Bảo Vệ Cây & Trứng** — **600** <a:su_linhthach:1573411086739439656> *(tự gia hạn +2h cứu ô `/farm` sắp héo • max 16)*',
    '• <:alchemy_protect_card:1575771430791159941> **Thẻ Bảo Vệ Đan** — **400** <a:su_linhthach:1573411086739439656> *(tự gia hạn +2h cứu Lò `/luyendan` sắp nổ • max 8)*',
    '• <:unique_forge_reset_card:1578394312238956635> **Thẻ Tẩy Hạn Dung Luyện Độc Nhất** — **30.000** <a:su_linhthach:1573411086739439656> *(xóa CD 7 ngày Đúc Độc Nhất qua `/use`)*',
  ];
  return lines.join('\n');
}

function patchShopCommand(rawElements, emojiMap) {
  let els = cloneJson(rawElements);
  const { nodes, edges, byId } = splitElements(els);

  // 1. Fix 10 _2 select-menu edges missing components_source + type: step
  for (const e of edges) {
    const tgt = byId.get(e.target);
    if (tgt && (tgt.type === 'advMessageButton' || tgt.type === 'advMessageSelectMenu')) {
      e.sourceHandle = 'components_source';
      delete e.targetHandle;
      e.type = 'step';
    }
  }

  // 2. Fix shs_bgs unvalidated conditionChild
  const shsBgs = byId.get('shs_bgs');
  if (shsBgs?.data?.data) {
    shsBgs.data.data.validated = true;
    shsBgs.data.data.option = shsBgs.data.data.option ?? '';
    shsBgs.data.data.not = Boolean(shsBgs.data.data.not);
  }

  // 3. opt_danh_muc: add "daily" + shr_daily branch on sh_root_cat -> shop_daily_get
  const optDm = byId.get('opt_danh_muc');
  if (optDm?.data?.data && Array.isArray(optDm.data.data.choices)) {
    if (!optDm.data.data.choices.includes('daily')) {
      optDm.data.data.choices.push('daily');
    }
  }
  if (!byId.has('shr_daily') && byId.has('sh_root_cat') && byId.has('shop_daily_get')) {
    const shrDaily = {
      id: 'shr_daily',
      type: 'conditionChild',
      draggable: true,
      position: { x: 1120, y: 340 },
      width: 260,
      height: 100,
      data: {
        node_options: { type: 'comparison' },
        data: {
          validated: true,
          actions: [],
          type: 'equal_to',
          comparison_value: 'daily',
          ignoreCase: true,
          option: '',
          not: false,
        },
      },
    };
    nodes.push(shrDaily);
    byId.set(shrDaily.id, shrDaily);
    edges.push(makeStepEdge('sh_root_cat', 'shr_daily'));
    edges.push(makeEdge('shr_daily', 'shop_daily_get'));
  }

  // 4. Update Home & Category counts: (16 món)->(17 món), (20 mẫu)->(24 mẫu), (90 Pet • 165 Pháp Bảo)->(230 Pet • 304 Pháp Bảo • 201 Lãnh Địa • 40 Role)
  const updateHomeText = (txt) =>
    String(txt || '')
      .replace(/\(16 món\)/g, '(17 món)')
      .replace(/Viền Avatar \(20 mẫu\)/gi, 'Viền Avatar (24 mẫu)')
      .replace(/Quầy Viền Avatar \(20 Mẫu\)/gi, 'Quầy Viền Avatar (24 Mẫu)')
      .replace(/20 Khung Viền Avatar/g, '24 Khung Viền Avatar')
      .replace(/\(90 Pet • 165 Pháp Bảo\)/g, '(230 Pet • 304 Pháp Bảo • 201 Lãnh Địa • 40 Role)');

  for (const hmId of ['msg_shop_home', 'msg_shop_home_2']) {
    const hm = byId.get(hmId);
    if (hm?.data?.data?.message?.embeds?.[0]) {
      hm.data.data.message.embeds[0].description = updateHomeText(hm.data.data.message.embeds[0].description);
    }
  }
  for (const scId of ['sel_shop_cat', 'sel_shop_cat_2']) {
    const sc = byId.get(scId);
    if (sc?.data?.data?.basic_options) {
      for (const opt of sc.data.data.basic_options) {
        opt.label = updateHomeText(opt.label);
        opt.description = updateHomeText(opt.description);
      }
    }
  }

  // Restore full 4 Home quick-buttons on msg_shop_home_2 via dedicated _2 leaf subgraphs (zero back-edges to msg_shop_home_2 -> DAG cycle-free!)
  if (byId.has('msg_shop_home_2')) {
    const btnHomeCons2 = byId.get('btn_home_cons_2');
    if (btnHomeCons2?.data?.data) {
      btnHomeCons2.data.data.row = '2';
      btnHomeCons2.data.data.weight = '3';
    }
    if (!byId.has('btn_home2_gacha_eq')) {
      const bEq2 = createButtonNode(
        'btn_home2_gacha_eq',
        { label: 'Quay Gacha Pháp Bảo (1 Lượt)', style: 'PRIMARY', emoji_id: '1573411940477444217', row: '2', weight: '1', showReplies: 'hide' },
        emojiMap,
        { x: 2580, y: 1180 },
      );
      const apiEq2 = createApiNode(
        'api_qroll_eq_2',
        'qr_eq2_res',
        'POST',
        `${BACKEND_BASE}/api/economy/roll`,
        '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}","pool":"equipment","count":"1","useTicket":"true","skipDarkHand":true}',
        { x: 2580, y: 1320 },
      );
      const msgEq2 = createEmbedMsgNode(
        'msg_qroll_eq_2',
        {
          title: '<:su_gacha_dice:1573411940477444217> KẾT QUẢ RÈN PHÁP BẢO (1 LƯỢT)',
          description: '{qr_eq2_res.response.message}',
          color: '#f59e0b',
          target: { editId: 'shop_main_msg' },
          action_id: 'shop_boot_msg',
        },
        { x: 2580, y: 1460 },
      );
      nodes.push(bEq2, apiEq2, msgEq2);
      byId.set(bEq2.id, bEq2);
      byId.set(apiEq2.id, apiEq2);
      byId.set(msgEq2.id, msgEq2);
      edges.push(makeComponentEdge('msg_shop_home_2', bEq2.id));
      edges.push(makeEdge(bEq2.id, apiEq2.id));
      edges.push(makeEdge(apiEq2.id, msgEq2.id));
    }

    if (!byId.has('btn_home2_gacha_pet')) {
      const bPet2 = createButtonNode(
        'btn_home2_gacha_pet',
        { label: 'Quay Gacha Linh Thú (1 Lượt)', style: 'PRIMARY', emoji_id: '1573411705046695951', row: '2', weight: '2', showReplies: 'hide' },
        emojiMap,
        { x: 2780, y: 1180 },
      );
      const apiPet2 = createApiNode(
        'api_qroll_pet_2',
        'qr_pet2_res',
        'POST',
        `${BACKEND_BASE}/api/economy/roll`,
        '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}","pool":"pet","count":"1","useTicket":"true","skipDarkHand":true}',
        { x: 2780, y: 1320 },
      );
      const msgPet2 = createEmbedMsgNode(
        'msg_qroll_pet_2',
        {
          title: '<a:gacha_ticket_pet:1573411705046695951> KẾT QUẢ TRIỆU HỒI LINH THÚ (1 LƯỢT)',
          description: '{qr_pet2_res.response.message}',
          color: '#ec4899',
          target: { editId: 'shop_main_msg' },
          action_id: 'shop_boot_msg',
        },
        { x: 2780, y: 1460 },
      );
      nodes.push(bPet2, apiPet2, msgPet2);
      byId.set(bPet2.id, bPet2);
      byId.set(apiPet2.id, apiPet2);
      byId.set(msgPet2.id, msgPet2);
      edges.push(makeComponentEdge('msg_shop_home_2', bPet2.id));
      edges.push(makeEdge(bPet2.id, apiPet2.id));
      edges.push(makeEdge(apiPet2.id, msgPet2.id));
    }

    if (!byId.has('shop_btn_daily_2') && byId.has('shop_daily_sel')) {
      const dailySlotOpts = cloneJson(byId.get('shop_daily_sel').data.data.basic_options);
      const bDaily2 = createButtonNode(
        'shop_btn_daily_2',
        { label: 'Shop Ngày (-40%)', style: 'SUCCESS', emoji_id: '1573966019691544616', row: '2', weight: '4', showReplies: 'hide' },
        emojiMap,
        { x: 3120, y: 1180 },
      );
      const apiDailyGet2 = createApiNode(
        'shop_daily_get_2',
        'shop_daily2_res',
        'GET',
        `${BACKEND_BASE}/api/shop/daily?userId={user_id}`,
        '',
        { x: 3120, y: 1320 },
      );
      const msgDaily2 = createEmbedMsgNode(
        'shop_daily_msg_2',
        {
          title: '{shop_daily2_res.response.title}',
          description: '{shop_daily2_res.response.summary_text}',
          color: '#f59e0b',
          messageType: 'advanced',
          target: { editId: 'shop_main_msg' },
          action_id: 'shop_boot_msg',
        },
        { x: 3120, y: 1460 },
      );
      const selDaily2 = createSelectMenuNode(
        'shop_daily_sel_2',
        {
          placeholder: 'Chọn gian hàng Shop Ngày (#1 → #10) để mua ngay...',
          customVariableName: 'daily_slot_pick_2',
          basic_options: dailySlotOpts,
          row: '1',
          weight: '1',
          showReplies: 'hide',
        },
        { x: 3120, y: 1610 },
      );
      const apiDailyBuy2 = createApiNode(
        'shop_daily_buy_2',
        'shop_daily2_buy_res',
        'POST',
        `${BACKEND_BASE}/api/shop/daily/buy`,
        '{"userId":"{user_id}","slotIndex":"{daily_slot_pick_2}","username":"{user_displayName}"}',
        { x: 3120, y: 1760 },
      );
      const msgDailyBuy2 = createEmbedMsgNode(
        'shop_daily_buy_edit_2',
        {
          title: '<:daily_shop_emblem:1573966019691544616> SHOP NGÀY — VẠN BẢO LƯU ĐỘNG CÁC',
          description: '{shop_daily2_buy_res.response.message}',
          color: '#10b981',
          target: { editId: 'shop_main_msg' },
          action_id: 'shop_boot_msg',
        },
        { x: 3120, y: 1910 },
      );
      nodes.push(bDaily2, apiDailyGet2, msgDaily2, selDaily2, apiDailyBuy2, msgDailyBuy2);
      for (const dn of [bDaily2, apiDailyGet2, msgDaily2, selDaily2, apiDailyBuy2, msgDailyBuy2]) {
        byId.set(dn.id, dn);
      }
      edges.push(makeComponentEdge('msg_shop_home_2', bDaily2.id));
      edges.push(makeEdge(bDaily2.id, apiDailyGet2.id));
      edges.push(makeEdge(apiDailyGet2.id, msgDaily2.id));
      edges.push(makeComponentEdge(msgDaily2.id, selDaily2.id));
      edges.push(makeEdge(selDaily2.id, apiDailyBuy2.id));
      edges.push(makeEdge(apiDailyBuy2.id, msgDailyBuy2.id));
    }
  }

  // 5. Update Consumables (17 items, < 3,850 chars, 80/80/90 LT, bottle emojis, 4 remapped emojis)
  const consOpts17 = buildShopConsumablesOptions17();
  const consDesc17 = buildShopConsumablesDescription17();
  for (const selId of ['sel_shop_cons', 'sel_shop_cons_2']) {
    const sel = byId.get(selId);
    if (sel?.data?.data) {
      sel.data.data.placeholder = 'Chọn Vật Phẩm Tiêu Hao / Bảo Vệ / Luck (17 món)...';
      sel.data.data.basic_options = cloneJson(consOpts17);
    }
  }
  for (const msgId of ['msg_shop_cons', 'msg_shop_cons_2']) {
    const m = byId.get(msgId);
    if (m?.data?.data?.message?.embeds?.[0]) {
      m.data.data.message.embeds[0].title =
        '<a:pet_star_stone:1573411662789091480> QUẦY VẬT PHẨM TIÊU HAO & LUCK POTION (17 MÓN)';
      m.data.data.message.embeds[0].description = consDesc17;
    }
  }

  // Fix shop_cons_leaf_msg: update title to (17 MÓN), make interactive with sel_shop_cons_leaf -> modal -> buy API!
  const consLeaf = byId.get('shop_cons_leaf_msg');
  if (consLeaf?.data?.data) {
    consLeaf.data.data.messageType = 'advanced';
    if (consLeaf.data.data.message?.embeds?.[0]) {
      consLeaf.data.data.message.embeds[0].title =
        '<a:pet_star_stone:1573411662789091480> QUẦY VẬT PHẨM TIÊU HAO & LUCK POTION (17 MÓN)';
      consLeaf.data.data.message.embeds[0].description = consDesc17;
    }
    if (!byId.has('sel_shop_cons_leaf')) {
      const selLeaf = createSelectMenuNode(
        'sel_shop_cons_leaf',
        {
          placeholder: 'Chọn Vật Phẩm Tiêu Hao / Bảo Vệ / Luck (17 món)...',
          customVariableName: 'picked_shop_cons_leaf',
          basic_options: cloneJson(consOpts17),
          row: '1',
          weight: '1',
          showReplies: 'show',
        },
        { x: 2650, y: 3280 },
      );
      const leafModal = {
        id: 'shc_leaf_modal',
        type: 'action',
        draggable: true,
        position: { x: 2650, y: 3440 },
        width: 330,
        height: 100,
        data: {
          node_options: { ...OFFLINE_ACT_NODE_OPTIONS.modal },
          data: {
            type: 'modal',
            validated: true,
            linked: true,
            modal_id: 'shc_leaf_qty',
            modal_settings: {
              title: 'Mua Vật Phẩm Tiêu Hao',
              components: [
                {
                  label: 'Số lượng muốn mua (1 - 99)',
                  variable: 'qty',
                  maxLength: '2',
                  minLength: '1',
                  placeholder: 'Nhập số lượng (VD: 1, 5, 10)',
                  required: true,
                  type: 'SHORT',
                  defaultValue: '1',
                  hidden: '',
                },
              ],
            },
            success_handles: false,
          },
        },
      };
      const leafBuyApi = createApiNode(
        'shop_buy_leaf_api',
        'sh_bleaf_res',
        'POST',
        `${BACKEND_BASE}/api/shop/buy`,
        '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}","category":"consumables","itemId":"{picked_shop_cons_leaf}","quantity":"{shc_leaf_qty.qty}","messageId":"{message_id}"}',
        { x: 2650, y: 3600 },
      );
      const leafBuyMsg = createEmbedMsgNode(
        'shop_buy_leaf_msg',
        {
          title: '<a:su_sparkle:1573411649543737426> GIAO DỊCH TIÊN BẢO CÁC',
          description: '{sh_bleaf_res.response.message}',
          color: '#10b981',
          target: { editId: 'shop_main_msg' },
          action_id: 'shop_boot_msg',
        },
        { x: 2650, y: 3760 },
      );
      nodes.push(selLeaf, leafModal, leafBuyApi, leafBuyMsg);
      byId.set(selLeaf.id, selLeaf);
      byId.set(leafModal.id, leafModal);
      byId.set(leafBuyApi.id, leafBuyApi);
      byId.set(leafBuyMsg.id, leafBuyMsg);
      edges.push(makeComponentEdge('shop_cons_leaf_msg', selLeaf.id));
      edges.push(makeEdge(selLeaf.id, leafModal.id));
      edges.push(makeEdge(leafModal.id, leafBuyApi.id));
      edges.push(makeEdge(leafBuyApi.id, leafBuyMsg.id));
    }
  }

  // 6. Split 26 Pets into Phàm (13) + Linh (13 incl. hac_diem_linh_nha) on msg_shop_pets & msg_shop_pets_2
  const origPetOpts = byId.get('sel_shop_pet')?.data?.data?.basic_options || [];
  const phamOpts = origPetOpts.filter((o) => String(o.description || '').includes('Phàm Phẩm'));
  const linhOpts = origPetOpts.filter((o) => String(o.description || '').includes('Linh Phẩm'));
  if (!linhOpts.some((o) => o.value === 'hac_diem_linh_nha')) {
    linhOpts.push({
      label: 'Hắc Diễm Linh Nha',
      description: 'Linh Phẩm • Hệ Ám • 900 LT',
      emoji_id: '1574151540506103828',
      value: 'hac_diem_linh_nha',
    });
  }

  const petsEmbedDesc = [
    '• **Phàm Phẩm (13 loài — Menu 1)**: `300` <a:su_linhthach:1573411086739439656>',
    '• **Linh Phẩm (13 loài — Menu 2)**: `900` <a:su_linhthach:1573411086739439656>',
    '• *Chọn trực tiếp bất kỳ Linh Thú nào trong 2 menu bên dưới để xem chi tiết & triệu hồi ngay!*',
  ].join('\n');

  for (const [msgId, selPhamId, selLinhId, pickLinhVar, setLinhId, refVar, prevApiId] of [
    ['msg_shop_pets', 'sel_shop_pet', 'sel_shop_pet_linh', 'picked_shop_pet_linh', 'set_sh_pet_linh', 'shop_preview_id', 'shop_prev_api'],
    ['msg_shop_pets_2', 'sel_shop_pet_2', 'sel_shop_pet_linh_2', 'picked_shop_pet_linh_2', 'set_sh2_pet_linh', 'shop_preview_2_id', 'shop_prev_2_api'],
  ]) {
    const mPet = byId.get(msgId);
    const sPham = byId.get(selPhamId);
    if (mPet?.data?.data?.message?.embeds?.[0]) {
      mPet.data.data.message.embeds[0].description = petsEmbedDesc;
    }
    if (sPham?.data?.data) {
      sPham.data.data.row = '1';
      sPham.data.data.weight = '1';
      sPham.data.data.placeholder = `Chọn Linh Thú Phàm Phẩm (${phamOpts.length} loài • 300 LT)...`;
      sPham.data.data.basic_options = cloneJson(phamOpts);
    }
    if (!byId.has(selLinhId) && mPet && byId.has(prevApiId)) {
      const sLinh = createSelectMenuNode(
        selLinhId,
        {
          placeholder: `Chọn Linh Thú Linh Phẩm (${linhOpts.length} loài • 900 LT)...`,
          customVariableName: pickLinhVar,
          basic_options: cloneJson(linhOpts),
          row: '2',
          weight: '1',
          showReplies: 'hide',
        },
        { x: (mPet.position?.x || 0) + 180, y: (mPet.position?.y || 1500) + 160 },
      );
      const setLinh = {
        id: setLinhId,
        type: 'action',
        draggable: true,
        position: { x: (mPet.position?.x || 0) + 180, y: (mPet.position?.y || 1500) + 310 },
        width: 330,
        height: 100,
        data: {
          node_options: { ...OFFLINE_ACT_NODE_OPTIONS.set_unique_variable },
          data: {
            type: 'set_unique_variable',
            validated: true,
            linked: true,
            reference: refVar,
            value: `{${pickLinhVar}}`,
            success_handles: false,
          },
        },
      };
      nodes.push(sLinh, setLinh);
      byId.set(sLinh.id, sLinh);
      byId.set(setLinh.id, setLinh);
      edges.push(makeComponentEdge(msgId, sLinh.id));
      edges.push(makeEdge(sLinh.id, setLinh.id));
      edges.push(makeEdge(setLinh.id, prevApiId));
    }
  }
  const backPets1 = byId.get('btn_sh_back_msg_shop_pets');
  if (backPets1?.data?.data) {
    backPets1.data.data.row = '3';
    backPets1.data.data.weight = '1';
  }

  // 7. Pass "skipDarkHand":true in api_qroll_eq & api_qroll_pet
  for (const qrId of ['api_qroll_eq', 'api_qroll_pet']) {
    const qr = byId.get(qrId);
    if (qr?.data?.data?.request_options?.rawBody) {
      const obj = JSON.parse(qr.data.data.request_options.rawBody);
      obj.skipDarkHand = true;
      qr.data.data.request_options.rawBody = JSON.stringify(obj);
    }
  }

  // 8. Explicit category/itemId/messageId in shop_role_prev_api, api_role_buy, api_role2_buy + wire sh_add_role_2
  const rPrev1 = byId.get('shop_role_prev_api');
  if (rPrev1?.data?.data?.request_options) {
    rPrev1.data.data.request_options.rawBody =
      '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}","category":"roles","itemId":"{picked_shop_role}","messageId":"{message_id}"}';
  }
  const rBuy1 = byId.get('api_role_buy');
  if (rBuy1?.data?.data?.request_options) {
    rBuy1.data.data.request_options.rawBody =
      '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}","category":"roles","itemId":"{sh_rprev_res.response.item_id}","duration":"{shop_role_dur}","messageId":"{message_id}"}';
  }
  const rBuy2 = byId.get('api_role2_buy');
  if (rBuy2?.data?.data?.request_options) {
    rBuy2.data.data.request_options.rawBody =
      '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}","category":"roles","itemId":"{sh_rp2_res.response.item_id}","duration":"{shop_role_dur_2}","messageId":"{message_id}"}';
  }

  if (byId.has('shop_role2_buy_msg') && !byId.has('sh_add_role_2')) {
    const pos = byId.get('shop_role2_buy_msg').position || { x: 2450, y: 2540 };
    const wait2 = {
      id: 'sh_role2_wait',
      type: 'action',
      draggable: true,
      position: { x: pos.x, y: pos.y + 150 },
      width: 330,
      height: 100,
      data: {
        node_options: { ...OFFLINE_ACT_NODE_OPTIONS.wait_action },
        data: { type: 'wait_action', seconds: '1', success_handles: false, validated: true, linked: true },
      },
    };
    const cmp2 = createComparisonCondBundle(
      'sh_has_role_2',
      '{sh_rb2_res.response.add_role_id}',
      '^[0-9]+$',
      'matches_pattern',
      { x: pos.x, y: pos.y + 300 },
    );
    const addRole2 = {
      id: 'sh_add_role_2',
      type: 'action',
      draggable: true,
      position: { x: pos.x - 160, y: pos.y + 600 },
      width: 330,
      height: 100,
      data: {
        node_options: { ...OFFLINE_ACT_NODE_OPTIONS.role_add },
        data: {
          type: 'role_add',
          validated: true,
          linked: true,
          roles: [],
          additional_roles: '{sh_rb2_res.response.add_role_id}',
          success_handles: false,
          target: { self: true },
          server_id: SUMI_GUILD_ID,
        },
      },
    };
    nodes.push(wait2, ...cmp2.nodes, addRole2);
    edges.push(makeEdge('shop_role2_buy_msg', wait2.id));
    edges.push(makeEdge(wait2.id, cmp2.condId));
    edges.push(...cmp2.edges);
    edges.push(makeEdge(cmp2.yesId, addRole2.id));
  }

  // 9. Lock ALL /shop non-LINK buttons & select menus to who_can_press: 'user', and set showReplies: 'show' on 6 gate buttons
  for (const n of nodes) {
    if (n.type === 'advMessageButton' && n.data?.data?.style !== 'LINK') {
      n.data.data.who_can_press = 'user';
      n.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
      if (/_gate_btn$/.test(n.id)) {
        n.data.data.showReplies = 'show';
      }
    } else if (n.type === 'advMessageSelectMenu' && n.data?.data) {
      n.data.data.who_can_press = 'user';
      n.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
    }
  }

  return [...nodes, ...edges];
}

function patchShopDacbietCommand(rawElements) {
  const els = cloneJson(rawElements);
  const { byId } = splitElements(els);

  const root = byId.get('root');
  if (root?.data) {
    root.data.description =
      'Shop Đặc Biệt Chủ Nhật (08:00–24:00): Đổi 750 LT = 1 TT, mua 15 món hiếm & Thẻ Chọn Thần Thoại';
  }

  const selBuy = byId.get('sel_ss_buy');
  if (selBuy?.data?.data) {
    selBuy.data.data.placeholder = String(selBuy.data.data.placeholder || '').replace(/13/g, '15');
    const opts = selBuy.data.data.basic_options || [];
    for (const o of opts) {
      if (o.value === 'enchant_stone_absolute') o.emoji_id = '1578596289023705138';
    }
    if (!opts.some((o) => o.value === 'hon_nguyen_dao_tinh')) {
      opts.push({
        label: 'Hồn Nguyên Đạo Tinh (180 TT)',
        value: 'hon_nguyen_dao_tinh',
        emoji_id: '1577626138241404948',
        description: 'CD 14 ngày • Yêu cầu Lv.80+ & Pet Chân Thần (đột phá Hồn Nguyên)',
      });
    }
    if (!opts.some((o) => o.value === 'chan_than_binh_manh')) {
      opts.push({
        label: 'Mảnh Chân Thần Binh Tinh (14 TT)',
        value: 'chan_than_binh_manh',
        emoji_id: '1577625110855155793',
        description: 'Tối đa 5/tuần • 3 Mảnh + 1 Vũ Khí Thần Thoại + 3k LT rèn Chân Thần',
      });
    }
    selBuy.data.data.basic_options = opts;
  }

  const btnCustom = byId.get('btn_ss_conv_custom');
  if (btnCustom?.data?.data) {
    btnCustom.data.data.type = 'button';
    btnCustom.data.data.validated = true;
    btnCustom.data.data.weight = '4';
    btnCustom.data.data.orderComponent = true;
  }

  return els;
}

function patchRollCommand(rawElements, emojiMap) {
  let els = cloneJson(rawElements);
  const { nodes, edges, byId } = splitElements(els);

  const root = byId.get('root');
  if (root?.data) {
    root.data.description =
      'Quay Gacha Pháp Bảo, Linh Thú, Linh Vực hoặc Role Quyền Năng (80–90 LT/lượt)';
  }

  const optLoai = byId.get('opt_loai');
  if (optLoai?.data?.data) {
    optLoai.data.data.choices = [
      { name: 'Pháp Bảo', value: 'equipment' },
      { name: 'Linh Thú', value: 'pet' },
      { name: 'Lãnh Địa', value: 'domain' },
      { name: 'Role Quyền Năng', value: 'role' },
    ];
  }
  const optLuot = byId.get('opt_so_luot');
  if (optLuot?.data?.data) {
    optLuot.data.data.choices = [
      { name: '1 Lượt', value: '1' },
      { name: '10 Lượt (Gộp nhanh)', value: '10' },
    ];
  }

  const dhBtn = byId.get('roll_dark_hand_btn');
  if (dhBtn?.data?.data) {
    dhBtn.data.data.style = 'DANGER';
    dhBtn.data.data.who_can_press = 'user';
    dhBtn.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
  }

  // Add dh_ok_cond + dh_role_wait -> dh_has_roles -> dh_add_role after roll_dark_hand_msg
  if (byId.has('roll_dark_hand_msg') && !byId.has('dh_has_roles')) {
    const pos = byId.get('roll_dark_hand_msg').position || { x: 420, y: 1500 };
    const dhWait = {
      id: 'dh_role_wait',
      type: 'action',
      draggable: true,
      position: { x: pos.x, y: pos.y + 150 },
      width: 330,
      height: 100,
      data: {
        node_options: { ...OFFLINE_ACT_NODE_OPTIONS.wait_action },
        data: { type: 'wait_action', seconds: '1', success_handles: false, validated: true, linked: true },
      },
    };
    const dhRoles = createComparisonCondBundle(
      'dh_has_roles',
      '{dh_res.response.has_roles}',
      'true',
      'equal_to',
      { x: pos.x, y: pos.y + 300 },
    );
    const dhAddRole = {
      id: 'dh_add_role',
      type: 'action',
      draggable: true,
      position: { x: pos.x - 160, y: pos.y + 600 },
      width: 330,
      height: 100,
      data: {
        node_options: { ...OFFLINE_ACT_NODE_OPTIONS.role_add },
        data: {
          type: 'role_add',
          validated: true,
          linked: true,
          roles: [],
          additional_roles: '{dh_res.response.add_role_csv}',
          success_handles: false,
          target: { self: true },
          server_id: SUMI_GUILD_ID,
        },
      },
    };
    nodes.push(dhWait, ...dhRoles.nodes, dhAddRole);
    edges.push(makeEdge('roll_dark_hand_msg', dhWait.id));
    edges.push(makeEdge(dhWait.id, dhRoles.condId));
    edges.push(...dhRoles.edges);
    edges.push(makeEdge(dhRoles.yesId, dhAddRole.id));
  }

  els = [...nodes, ...edges];

  // Add rl_ok_cond (#ef4444 on error) & dh_ok_cond (#ef4444 on error)
  els = insertSuccessColorBranch(els, {
    msgNodeId: 'rl_edit',
    resVar: 'roll_res',
    okColor: '#ec4899',
    errColor: '#ef4444',
    errTitle: '<:ui_warn:1574471892511891537> KHÔNG THỂ TRIỆU HỒI GACHA',
    errDesc: '{roll_res.response.message}',
  });
  els = insertSuccessColorBranch(els, {
    msgNodeId: 'roll_dark_hand_msg',
    resVar: 'dh_res',
    okColor: '#10b981',
    errColor: '#ef4444',
    errTitle: '<:ui_warn:1574471892511891537> KHÔNG THỂ ĐẨY LÙI TAY HẮC ÁM',
    errDesc: '{dh_res.response.message}',
  });

  // Rename cmp_ok_rl_edit / cmp_ok_roll_dark_hand_msg to canonical rl_ok_cond / dh_ok_cond
  const renameMap = {
    cmp_ok_rl_edit: 'rl_ok_cond',
    cmp_ok_rl_edit_yes: 'rl_ok_cond_yes',
    cmp_ok_rl_edit_no: 'rl_ok_cond_no',
    rl_edit_err_br: 'rl_err_msg',
    cmp_ok_roll_dark_hand_msg: 'dh_ok_cond',
    cmp_ok_roll_dark_hand_msg_yes: 'dh_ok_cond_yes',
    cmp_ok_roll_dark_hand_msg_no: 'dh_ok_cond_no',
    roll_dark_hand_msg_err_br: 'roll_dark_hand_err_msg',
  };
  for (const el of els) {
    if (el.source && el.target) {
      if (renameMap[el.source]) el.source = renameMap[el.source];
      if (renameMap[el.target]) el.target = renameMap[el.target];
      el.id = `reactflow__edge-${el.source}${el.sourceHandle || ''}-${el.target}${el.targetHandle || ''}`;
    } else if (renameMap[el.id]) {
      el.id = renameMap[el.id];
    }
  }
  void emojiMap;
  return els;
}

function patchAutorollCommand(rawElements, emojiMap) {
  let els = cloneJson(rawElements);
  const { nodes, edges, byId } = splitElements(els);

  // Clean stray action_id on ar_ack & redundant editId on ar_ok_msg / ar_err_msg
  const arAck = byId.get('ar_ack');
  if (arAck?.data?.data) delete arAck.data.data.action_id;
  for (const cid of ['ar_ok_msg', 'ar_err_msg']) {
    const cn = byId.get(cid);
    if (cn?.data?.data) delete cn.data.data.editId;
  }

  // Update ar_err_msg icon to ui_warn
  const arErr = byId.get('ar_err_msg');
  if (arErr?.data?.data?.message?.embeds?.[0]) {
    arErr.data.data.message.embeds[0].title =
      '<:ui_warn:1574471892511891537> KHÔNG THỂ CHẠY AUTO-ROLL';
  }

  // Vietnamese choices + fallbackUsername / avatarUrl
  const optToiDa = byId.get('opt_toi_da');
  if (optToiDa?.data?.data) {
    optToiDa.data.data.choices = [
      { name: '100 Lượt', value: '100' },
      { name: '350 Lượt (Đủ 1 mốc Pity)', value: '350' },
      { name: '500 Lượt', value: '500' },
      { name: '1.000 Lượt (Tối đa)', value: '1000' },
    ];
  }
  const optBanRac = byId.get('opt_tu_ban_rac');
  if (optBanRac?.data?.data) {
    optBanRac.data.data.choices = [
      { name: 'Theo cài đặt /autosell', value: 'default' },
      { name: 'Tự bán Phàm + Linh', value: 'common_rare' },
      { name: 'Tự bán Phàm + Linh + Tiên', value: 'common_rare_epic' },
    ];
  }
  const optDungVe = byId.get('opt_dung_ve');
  if (optDungVe?.data?.data) {
    optDungVe.data.data.choices = [
      { name: 'Không dùng vé (Chỉ dùng LT)', value: 'false' },
      { name: 'Ưu tiên dùng Vé Gacha', value: 'true' },
    ];
  }

  const arApi = byId.get('ar_run_api');
  if (arApi?.data?.data?.request_options?.rawBody) {
    const obj = JSON.parse(arApi.data.data.request_options.rawBody);
    obj.username = '{user_displayName}';
    obj.fallbackUsername = '{user_displayName}';
    obj.avatarUrl = '{user_icon}';
    arApi.data.data.request_options.rawBody = JSON.stringify(obj);
  }

  // Wire ar_ok_msg -> ar_role_wait (1s) -> ar_has_roles -> ar_add_role (1026096141273661450)
  if (byId.has('ar_ok_msg') && !byId.has('ar_has_roles')) {
    const pos = byId.get('ar_ok_msg').position || { x: -200, y: 900 };
    const arWait = {
      id: 'ar_role_wait',
      type: 'action',
      draggable: true,
      position: { x: pos.x, y: pos.y + 150 },
      width: 330,
      height: 100,
      data: {
        node_options: { ...OFFLINE_ACT_NODE_OPTIONS.wait_action },
        data: { type: 'wait_action', seconds: '1', success_handles: false, validated: true, linked: true },
      },
    };
    const arRoles = createComparisonCondBundle(
      'ar_has_roles',
      '{ar_res.response.has_roles}',
      'true',
      'equal_to',
      { x: pos.x, y: pos.y + 300 },
    );
    const arAddRole = {
      id: 'ar_add_role',
      type: 'action',
      draggable: true,
      position: { x: pos.x - 160, y: pos.y + 600 },
      width: 330,
      height: 100,
      data: {
        node_options: { ...OFFLINE_ACT_NODE_OPTIONS.role_add },
        data: {
          type: 'role_add',
          validated: true,
          linked: true,
          roles: [],
          additional_roles: '{ar_res.response.add_role_csv}',
          success_handles: false,
          target: { self: true },
          server_id: SUMI_GUILD_ID,
        },
      },
    };
    nodes.push(arWait, ...arRoles.nodes, arAddRole);
    edges.push(makeEdge('ar_ok_msg', arWait.id));
    edges.push(makeEdge(arWait.id, arRoles.condId));
    edges.push(...arRoles.edges);
    edges.push(makeEdge(arRoles.yesId, arAddRole.id));
  }

  els = [...nodes, ...edges];
  els = insertUpdateGateAfterApi(els, emojiMap, {
    prefix: 'ar',
    apiNodeId: 'ar_run_api',
    resVar: 'ar_res',
    editId: 'ar_ack',
    anchorNodeId: 'ar_ack',
  });
  return els;
}

function buildInvMultiParentDagCommand(emojiMap, levels = 6) {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'inv',
    'Xem Túi Đồ Tiên Giới (Giao diện ngang 2×3 & chuyển nhanh Bộ 1 / Bộ 2 / Bộ 3)',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  gb.act(
    'inv_ack',
    'advanced_message',
    {
      messageType: 'basic',
      useComponentsV2: false,
      target: { reply: true },
      editId: 'inv_ack',
      success_handles: false,
      message: {
        content: '',
        embeds: [
          {
            title: '<:su_wiki_scroll:1573412689303314533> Đang mở Túi Đồ Tiên Giới...',
            description: 'Đang đồng bộ hành trang của {user_displayName}...',
            color: '#a855f7',
            url: '',
            thumbnail: { url: '' },
            image: { url: '' },
            footer: { text: '', icon_url: '' },
          },
        ],
      },
      components: [],
      componentsV2Data: null,
      reactions: '',
    },
    { x: 0, y: 150 },
  );
  gb.link('root', 'inv_ack');

  gb._addNode(
    createApiNode(
      'inv_api',
      'inv_res',
      'GET',
      `${BACKEND_BASE}/api/inv/{user_id}?view=overview&username={encode_text[{user_displayName}]}&avatar={encode_text[{user_icon}]}`,
      '',
      { x: 0, y: 310 },
    ),
  );
  gb.link('inv_ack', 'inv_api');

  const invOk = buildUpdateGate(gb, 'inv', 'inv_api', 'inv_res', { editId: 'inv_ack', x: 0, y: 470 });

  const invFields = (rv) => [
    { name: `{${rv}.response.f1_name}`, value: `{${rv}.response.f1_value}`, inline: true },
    { name: `{${rv}.response.f2_name}`, value: `{${rv}.response.f2_value}`, inline: true },
    { name: `{${rv}.response.f3_name}`, value: `{${rv}.response.f3_value}`, inline: true },
    { name: `{${rv}.response.f4_name}`, value: `{${rv}.response.f4_value}`, inline: true },
    { name: `{${rv}.response.f5_name}`, value: `{${rv}.response.f5_value}`, inline: true },
    { name: `{${rv}.response.f6_name}`, value: `{${rv}.response.f6_value}`, inline: true },
  ];

  // Weights strictly 1, 2, 3 -> [Bộ 1] [Bộ 2] [Bộ 3] left-to-right!
  const SLOT_DEFS = [
    { slot: 1, label: 'Bộ 1', emoji_id: '1573412201031803022', weight: '1', dx: -420 },
    { slot: 2, label: 'Bộ 2', emoji_id: '1573410846204231820', weight: '2', dx: 0 },
    { slot: 3, label: 'Bộ 3', emoji_id: '1573411526335926476', weight: '3', dx: 420 },
  ];

  gb.cond('inv_slot_cond', 'comparison', { base_value: '{inv_res.response.active_loadout_slot}', target: { self: true } }, { x: 0, y: 650 });
  gb.link(invOk, 'inv_slot_cond');
  const brS2 = gb.branch('inv_slot_cond', 'inv_br_s2', 'comparison', { type: 'equal_to', comparison_value: '2', ignoreCase: true, option: '', not: false }, { x: 0, y: 810 });
  const brS3 = gb.branch('inv_slot_cond', 'inv_br_s3', 'comparison', { type: 'equal_to', comparison_value: '3', ignoreCase: true, option: '', not: false }, { x: 420, y: 810 });
  const brS1 = gb.elseBranch('inv_slot_cond', 'inv_br_s1', 'comparison', { x: -420, y: 810 });

  // Hop 0 messages
  for (const [slotNum, brNode, dx] of [
    [1, brS1, -420],
    [2, brS2, 0],
    [3, brS3, 420],
  ]) {
    gb._addNode(
      createEmbedMsgNode(
        `msg_inv_L0_s${slotNum}`,
        {
          title: '{inv_res.response.view_title}',
          description: '{inv_res.response.view_description}',
          color: '#a855f7',
          fields: invFields('inv_res'),
          messageType: 'advanced',
          target: { editId: 'inv_ack' },
          action_id: 'inv_ack',
        },
        { x: dx, y: 970 },
      ),
    );
    gb.link(brNode, `msg_inv_L0_s${slotNum}`);
  }

  // Levels 1..levels: Multi-Parent converging DAG!
  for (let lvl = 1; lvl <= levels; lvl += 1) {
    const baseY = 970 + lvl * 420;
    for (const targetDef of SLOT_DEFS) {
      const apiId = `api_inv_L${lvl}_s${targetDef.slot}`;
      const resVar = `inv_L${lvl}_s${targetDef.slot}_res`;
      const msgId = `msg_inv_L${lvl}_s${targetDef.slot}`;
      gb._addNode(
        createApiNode(
          apiId,
          resVar,
          'POST',
          `${BACKEND_BASE}/api/inv/loadout/switch`,
          `{"userId":"{user_id}","slot":${targetDef.slot},"username":"{user_displayName}","avatarUrl":"{user_icon}"}`,
          { x: targetDef.dx, y: baseY - 150 },
        ),
      );
      gb._addNode(
        createEmbedMsgNode(
          msgId,
          {
            title: `{${resVar}.response.view_title}`,
            description: `{${resVar}.response.view_description}`,
            color: '#a855f7',
            fields: invFields(resVar),
            messageType: lvl < levels ? 'advanced' : 'basic',
            target: { editId: 'inv_ack' },
            action_id: 'inv_ack',
          },
          { x: targetDef.dx, y: baseY },
        ),
      );
      gb.link(apiId, msgId);
    }

    // Wire buttons from all 3 L{lvl-1} messages converging into L{lvl} APIs
    for (const prevDef of SLOT_DEFS) {
      const prevMsgId = `msg_inv_L${lvl - 1}_s${prevDef.slot}`;
      for (const btnDef of SLOT_DEFS) {
        const btnId = `btn_inv_L${lvl - 1}_s${prevDef.slot}_to_s${btnDef.slot}`;
        const style = btnDef.slot === prevDef.slot ? 'PRIMARY' : 'SECONDARY';
        gb._addNode(
          createButtonNode(
            btnId,
            {
              label: btnDef.label,
              style,
              emoji_id: btnDef.emoji_id,
              row: '1',
              weight: btnDef.weight,
              showReplies: 'hide',
              who_can_press: 'user',
            },
            emojiMap,
            { x: prevDef.dx + (Number(btnDef.weight) - 2) * 120, y: baseY - 290 },
          ),
        );
        gb._addEdge(makeComponentEdge(prevMsgId, btnId));
        gb.link(btnId, `api_inv_L${lvl}_s${btnDef.slot}`);
      }
    }
  }

  return gb.elements();
}

function patchShard1MiscCommands(cmdName, rawElements, emojiMap) {
  let els = cloneJson(rawElements);
  const { nodes, edges, byId } = splitElements(els);

  if (cmdName === 'autosell') {
    const asApi = byId.get('as_api');
    if (asApi?.data?.data?.request_options?.rawBody) {
      asApi.data.data.request_options.rawBody = asApi.data.data.request_options.rawBody.replace(
        /\{user_avatar\}/g,
        '{user_icon}',
      );
    }
    return els;
  }

  if (cmdName === 'unequip') {
    const root = byId.get('root');
    if (root?.data) {
      root.data.description =
        'Tháo Pháp Bảo, Linh Thú, Linh Vực, Role, Ảnh Nền hoặc Khung Viền về mặc định';
    }
    const uqEdit = byId.get('uq_edit');
    if (uqEdit?.data?.data?.message?.embeds?.[0]) {
      uqEdit.data.data.message.embeds[0].title = '{uq_res.response.title}';
    }
    return insertSuccessColorBranch(els, {
      msgNodeId: 'uq_edit',
      resVar: 'uq_res',
      okColor: '#10b981',
      errColor: '#ef4444',
      keepActionOutOnErr: false,
    });
  }

  if (cmdName === 'dismantle') {
    const root = byId.get('root');
    if (root?.data) {
      root.data.description =
        'Phân rã Role, Pháp Bảo, Linh Thú, Linh Vực (ID, all_dup, all_common/rare/epic) thu hồi Linh Thạch';
    }
    const dmEdit = byId.get('dm_edit');
    if (dmEdit?.data?.data?.message?.embeds?.[0]) {
      dmEdit.data.data.message.embeds[0].title = '{dm_res.response.title}';
    }
    // Keep dm_wait -> dm_has_role reachable even on error so expired-role cleanup revokes Discord roles!
    return insertSuccessColorBranch(els, {
      msgNodeId: 'dm_edit',
      resVar: 'dm_res',
      okColor: '#f59e0b',
      errColor: '#ef4444',
      keepActionOutOnErr: true,
    });
  }

  if (cmdName === 'enchant') {
    const root = byId.get('root');
    if (root?.data) {
      root.data.description =
        'Khắc Ấn Linh Thú hoặc Pháp Bảo từ bậc D → C → B → A → S (tăng +0% đến +40% toàn chỉ số)';
    }
    // Reverse opt_loai_da edge to source: "opt_loai_da", target: "root", type: "step"
    const fixedEdges = edges.filter(
      (e) =>
        !(e.source === 'root' && e.target === 'opt_loai_da') &&
        !(e.source === 'opt_loai_da' && e.target === 'root'),
    );
    fixedEdges.push(makeStepEdge('opt_loai_da', 'root'));
    return [...nodes, ...fixedEdges];
  }

  if (cmdName === 'use') {
    if (!byId.has('opt_noi_dung')) {
      const optNd = {
        id: 'opt_noi_dung',
        type: 'option',
        draggable: true,
        position: { x: 980, y: 0 },
        width: 280,
        height: 90,
        data: {
          node_options: { ...OFFLINE_OPT_NODE_OPTIONS.string },
          data: {
            type: 'string',
            name: 'noi_dung',
            description: 'Nội dung tùy chọn (VD: danh hiệu mới khi dùng Thẻ Đổi Danh Hiệu)',
            required: false,
            validated: true,
            autocomplete_choices: [],
          },
        },
      };
      nodes.push(optNd);
      edges.push(makeStepEdge('opt_noi_dung', 'root'));
    }
    const useApi = byId.get('use_item_api');
    if (useApi?.data?.data?.request_options?.rawBody) {
      const obj = JSON.parse(useApi.data.data.request_options.rawBody);
      obj.extraText = '{option_noi_dung}';
      useApi.data.data.request_options.rawBody = JSON.stringify(obj);
    }
    return [...nodes, ...edges];
  }

  if (cmdName === 'doiqua') {
    const root = byId.get('root');
    if (root?.data) {
      root.data.description =
        'Phế Tu Vi Đổi Linh Bảo: 1.000 EXP -> 100 Linh Thạch (cho phép tụt cấp)';
    }
    const dqEdit = byId.get('dq_edit');
    if (dqEdit?.data?.data?.message?.embeds?.[0]) {
      dqEdit.data.data.message.embeds[0].title = '{dq_res.response.title}';
    }
    return insertSuccessColorBranch(els, {
      msgNodeId: 'dq_edit',
      resVar: 'dq_res',
      okColor: '#10b981',
      errColor: '#ef4444',
      keepActionOutOnErr: false,
    });
  }

  if (cmdName === 'exchange') {
    const selEx = byId.get('sel_ex_pack');
    const EX_EMOJI_MAP = {
      exchange_lt_500: '1573411086739439656',
      enchant_stone: '1573719323610980423',
      pet_star_stone: '1573411662789091480',
      tower_reset_card: '1573660276778078208',
      gacha_ticket_equip: '1573411690815430740',
      gacha_ticket_pet: '1573411705046695951',
      gacha_ticket_domain: '1574471799570309180',
      farm_slot_unlock: '1574150347075748040',
    };
    if (selEx?.data?.data?.basic_options) {
      for (const o of selEx.data.data.basic_options) {
        if (EX_EMOJI_MAP[o.value]) o.emoji_id = EX_EMOJI_MAP[o.value];
      }
    }
    els = insertUpdateGateAfterApi(els, emojiMap, {
      prefix: 'exl',
      apiNodeId: 'ex_l_api',
      resVar: 'ex_l_res',
      editId: 'ex_l_ack',
      anchorNodeId: 'ex_l_ack',
    });
    els = insertUpdateGateAfterApi(els, emojiMap, {
      prefix: 'exs',
      apiNodeId: 'ex_sel_buy_api',
      resVar: 'ex_sel_res',
      ephemeral: true,
    });
    return els;
  }

  return els;
}

// ============================================================================
// SHARD 2 PATCHERS (12 Commands)
// ============================================================================
function patchUpgradeCommand(rawElements) {
  let els = cloneJson(rawElements);
  const { byId } = splitElements(els);

  const b1 = byId.get('btn_up_p1');
  if (b1?.data?.data) b1.data.data.emoji_id = '1578596315313471568';
  const b2 = byId.get('btn_up_p2');
  if (b2?.data?.data) b2.data.data.emoji_id = '1578596341502845002';

  for (const apiId of ['api_up_lt', 'api_up_lq', 'api_up_p1', 'api_up_p2', 'api_up_star']) {
    const a = byId.get(apiId);
    if (a?.data?.data?.request_options?.rawBody) {
      const obj = JSON.parse(a.data.data.request_options.rawBody);
      obj.petId = '{up_prev_res.response.pet_id}';
      a.data.data.request_options.rawBody = JSON.stringify(obj);
    }
  }

  for (const [msgId, rv] of [
    ['msg_up_lt', 'up_ex_lt_res'],
    ['msg_up_lq', 'up_ex_lq_res'],
    ['msg_up_p1', 'up_ex_p1_res'],
    ['msg_up_p2', 'up_ex_p2_res'],
    ['msg_up_star_res', 'up_ex_star_res'],
  ]) {
    els = insertSuccessColorBranch(els, { msgNodeId: msgId, resVar: rv, okColor: '#10b981', errColor: '#ef4444' });
  }
  return els;
}

function patchPetCommand(rawElements, emojiMap) {
  const els = cloneJson(rawElements);
  const { nodes, edges, byId } = splitElements(els);

  // 1. Remap pill_ess_1 & pill_ess_2 + add pet_bond_card + ephemeral: true on msg_pet_gift_pick
  const selGift = byId.get('sel_pet_gift');
  if (selGift?.data?.data?.basic_options) {
    for (const o of selGift.data.data.basic_options) {
      if (o.value === 'pill_ess_1') o.emoji_id = '1578596315313471568';
      if (o.value === 'pill_ess_2') o.emoji_id = '1578596341502845002';
    }
    if (!selGift.data.data.basic_options.some((o) => o.value === 'pet_bond_card')) {
      selGift.data.data.basic_options.splice(4, 0, {
        label: 'Thẻ Thiện Cảm Linh Thú',
        description: '+250 Thiện Cảm/thẻ (không giới hạn ngày)',
        emoji_id: '1576786991264309278',
        value: 'pet_bond_card',
      });
    }
    selGift.data.data.who_can_press = 'user';
    selGift.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
  }

  const msgGiftPick = byId.get('msg_pet_gift_pick');
  if (msgGiftPick?.data?.data) {
    msgGiftPick.data.data.ephemeral = true;
    msgGiftPick.data.data.message_hidden = true;
    msgGiftPick.data.data.stay_hidden = true;
    if (msgGiftPick.data.data.message?.embeds?.[0]) {
      msgGiftPick.data.data.message.embeds[0].description = [
        'Chọn 1 vật phẩm ở menu bên dưới rồi nhập số lượng muốn tặng:',
        '',
        '• <:farm_essence:1574150347075748040> **Linh Quả:** +2 Thiện Cảm/quả',
        '• <:red_gold_crystal:1575771292932513883> **Tinh Thạch Hồng Kim (TT):** +25 Thiện Cảm/viên',
        '• <:pill_ess_1:1578596315313471568> **Linh Quả Thanh Tâm Đan:** +45 Thiện Cảm/viên',
        '• <:pill_ess_2:1578596341502845002> **Hồng Mông Tạo Hóa Đan:** +100 Thiện Cảm/viên',
        '• <:pet_bond_card:1576786991264309278> **Thẻ Thiện Cảm Linh Thú:** +250 Thiện Cảm/thẻ *(không trần ngày)*',
        '• <:chaos_essence_shard:1575771315586072627> **Mảnh Linh Hoa Hỗn Độn:** +350 Thiện Cảm/mảnh',
        '• <:evo_crystal:1575771303389036625> **Hồng Mông Tiến Hóa Tinh:** +1.800 Thiện Cảm/viên',
      ].join('\n');
    }
  }

  // 2. Keep all 8+1=9 Hub buttons persistent on pet_msg_hub by making care responses ephemeral replies!
  for (const careMsgId of [
    'msg_pet_pat',
    'msg_pet_hug',
    'msg_pet_snack',
    'msg_pet_brush',
    'msg_pet_play',
    'msg_pet_sleep',
  ]) {
    const cm = byId.get(careMsgId);
    if (cm?.data?.data) {
      cm.data.data.ephemeral = true;
      cm.data.data.message_hidden = true;
      cm.data.data.stay_hidden = true;
      cm.data.data.target = { reply: true };
      delete cm.data.data.action_id;
      delete cm.data.data.editId;
    }
  }

  // 3. Add btn_pet_soothe (Xoa Dịu, row 2 weight 4 -> POST /api/quanli/action soothe_pet)
  if (byId.has('pet_msg_hub') && !byId.has('btn_pet_soothe')) {
    const hubPos = byId.get('pet_msg_hub').position || { x: 0, y: 900 };
    const bSoothe = createButtonNode(
      'btn_pet_soothe',
      {
        label: 'Xoa Dịu',
        style: 'SECONDARY',
        emoji_id: '1577626796265054351',
        row: '2',
        weight: '4',
        showReplies: 'hide',
        who_can_press: 'user',
      },
      emojiMap,
      { x: hubPos.x + 820, y: hubPos.y + 180 },
    );
    const aSoothe = createApiNode(
      'api_pet_soothe',
      'pet_soothe_res',
      'POST',
      `${BACKEND_BASE}/api/quanli/action`,
      '{"userId":"{user_id}","action":"soothe_pet"}',
      { x: hubPos.x + 820, y: hubPos.y + 330 },
    );
    const cmpSoothe = createComparisonCondBundle(
      'cond_pet_soothe_ok',
      '{pet_soothe_res.response.success}',
      'true',
      'equal_to',
      { x: hubPos.x + 820, y: hubPos.y + 480 },
    );
    const mSootheOk = createEmbedMsgNode(
      'msg_pet_soothe_ok',
      {
        title: '{pet_soothe_res.response.title}',
        description: '{pet_soothe_res.response.description}',
        color: '#10b981',
        ephemeral: true,
        target: { reply: true },
      },
      { x: hubPos.x + 680, y: hubPos.y + 780 },
    );
    const mSootheErr = createEmbedMsgNode(
      'msg_pet_soothe_err',
      {
        title: '<:ui_warn:1574471892511891537> KHÔNG THỂ XOA DỊU',
        description: '{pet_soothe_res.response.message}',
        color: '#ef4444',
        ephemeral: true,
        target: { reply: true },
      },
      { x: hubPos.x + 960, y: hubPos.y + 780 },
    );
    nodes.push(bSoothe, aSoothe, ...cmpSoothe.nodes, mSootheOk, mSootheErr);
    edges.push(makeComponentEdge('pet_msg_hub', bSoothe.id));
    edges.push(makeEdge(bSoothe.id, aSoothe.id));
    edges.push(makeEdge(aSoothe.id, cmpSoothe.condId));
    edges.push(...cmpSoothe.edges);
    edges.push(makeEdge(cmpSoothe.yesId, mSootheOk.id));
    edges.push(makeEdge(cmpSoothe.noId, mSootheErr.id));
  }

  // 4. Add petParts[0..7] in pet_chat_save_api (keeping pet_chat_gemini_api key intact since SECRET_GEMINI_KEY is not configured in BotGhost!)
  const saveApi = byId.get('pet_chat_save_api');
  if (saveApi?.data?.data?.request_options?.rawBody) {
    const obj = JSON.parse(saveApi.data.data.request_options.rawBody);
    obj.petParts = Array.from(
      { length: 8 },
      (_, idx) => `{pet_ai_res.response.candidates.0.content.parts.${idx}.text}`,
    );
    saveApi.data.data.request_options.rawBody = JSON.stringify(obj);
  }

  return [...nodes, ...edges];
}

function patchPetRoleCommand(rawElements) {
  const els = cloneJson(rawElements);
  const { nodes, edges, byId } = splitElements(els);

  // 1. Replace :x: in action_3_6d1a_9853 with live appEmoji ui_cross (1574471880075776191)
  const errEmbed = byId.get('action_3_6d1a_9853');
  if (errEmbed?.data?.data?.embed) {
    errEmbed.data.data.embed.title =
      '<:ui_cross:1574471880075776191> {error_message}';
  }

  // 2. Set server_id: "1026096141273661450" & strip Unicode ⛓️ from role display name
  const roleAdd = byId.get('action_7_e406_8006');
  if (roleAdd?.data?.data) {
    roleAdd.data.data.server_id = SUMI_GUILD_ID;
  }
  const roleRem = byId.get('action_11_6d45_8465');
  if (roleRem?.data?.data) {
    roleRem.data.data.server_id = SUMI_GUILD_ID;
    if (Array.isArray(roleRem.data.data.roles)) {
      for (const r of roleRem.data.data.roles) {
        if (r?.name) r.name = String(r.name).replace(/\p{Extended_Pictographic}|\uFE0F/gu, '').trim();
      }
    }
  }

  // 3. Validate conditionChild nodes & adjust waits to 1s
  for (const cid of ['conChild26_e7d6', 'conChild51_jt627cqnh']) {
    const cn = byId.get(cid);
    if (cn?.data?.data) cn.data.data.validated = true;
  }
  for (const wid of ['action_9_2018_ed43', 'action_13_164c_3236']) {
    const wn = byId.get(wid);
    if (wn?.data?.data) wn.data.data.seconds = '1';
  }

  // 4. Add immediate ACK pr_ack (editId: "pr_ack") after root, eliminate double reply: true, and wire action_15 error_actions!
  if (!byId.has('pr_ack')) {
    const prAck = createEmbedMsgNode(
      'pr_ack',
      {
        title: '<:su_pet_paw:1573412201031803022> Đang thiết lập Pet Role...',
        description: 'Đang đồng bộ quyền hạn & biệt danh cho <@{option_user}>...',
        color: '#ec4899',
        target: { reply: true },
        editId: 'pr_ack',
      },
      { x: 0, y: 140 },
    );
    const prNickFallback = createEmbedMsgNode(
      'pr_nick_err_msg',
      {
        title: '<:ui_warn:1574471892511891537> Đã Cấp Pet Role (Bỏ Qua Đổi Tên)',
        description:
          'Đã thu phục pet <@{option_user}> cho <@757091869183311872> *(không thể đổi biệt danh do thứ bậc Role Discord hoặc độ dài tên)*.',
        color: '#f59e0b',
        target: { editId: 'pr_ack' },
        action_id: 'pr_ack',
      },
      { x: 320, y: 980 },
    );
    nodes.push(prAck, prNickFallback);

    // Convert action_17 & action_54 to edit pr_ack (action_54 becomes an ephemeral notice so action_17 still edits pr_ack cleanly!)
    const act17 = byId.get('action_17_ebd9_4e89');
    if (act17?.data?.data) {
      act17.data.data.target = { editId: 'pr_ack' };
      act17.data.data.action_id = 'pr_ack';
      delete act17.data.data.editId;
    }
    const act54 = byId.get('action_54_e665_0b73');
    if (act54?.data?.data) {
      act54.data.data.ephemeral = true;
      act54.data.data.message_hidden = true;
      act54.data.data.stay_hidden = true;
      act54.data.data.target = { reply: true };
    }

    // Rewire: root -> pr_ack -> action_7, $else_23 & action_54 skip extra action_13 wait directly to action_15, wire action_15 error_actions -> pr_nick_err_msg
    const filteredEdges = edges.filter(
      (e) =>
        !(e.source === 'root' && e.target === 'action_7_e406_8006') &&
        !(e.source === '$else_23_e03d_560b' && e.target === 'action_13_164c_3236') &&
        !(e.source === 'action_54_e665_0b73' && e.target === 'action_13_164c_3236'),
    );
    filteredEdges.push(makeEdge('root', 'pr_ack'));
    filteredEdges.push(makeEdge('pr_ack', 'action_7_e406_8006'));
    filteredEdges.push(makeEdge('$else_23_e03d_560b', 'action_15_eb25_49eb'));
    filteredEdges.push(makeEdge('action_54_e665_0b73', 'action_15_eb25_49eb'));
    filteredEdges.push(
      makeEdge('action_15_eb25_49eb', 'pr_nick_err_msg', {
        sourceHandle: 'error_actions',
        targetHandle: 'action',
      }),
    );
    return [...nodes, ...filteredEdges];
  }

  return els;
}

function patchShard2MiscCommands(cmdName, rawElements) {
  let els = cloneJson(rawElements);
  const { nodes, byId } = splitElements(els);

  // Lock all unlocked non-LINK buttons across Shard 2 commands
  for (const n of nodes) {
    if (n.type === 'advMessageButton' && n.data?.data?.style !== 'LINK') {
      n.data.data.who_can_press = 'user';
      n.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
    } else if (n.type === 'advMessageSelectMenu' && n.data?.data) {
      n.data.data.who_can_press = 'user';
      n.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
    }
  }

  if (cmdName === 'frames') {
    for (const n of nodes) {
      if (n.type === 'action' && n.data?.data?.type === 'api_action' && n.data.data.request_options?.method === 'GET') {
        n.data.data.request_options.url = encodeQueryUserParamsInUrl(n.data.data.request_options.url);
      }
    }
    const eqApi = byId.get('frames_equip_api');
    if (eqApi?.data?.data?.request_options?.rawBody) {
      const obj = JSON.parse(eqApi.data.data.request_options.rawBody);
      obj.category = 'cosmetic';
      eqApi.data.data.request_options.rawBody = JSON.stringify(obj);
    }
    const eqMod = byId.get('frames_equip_modal');
    if (eqMod?.data?.data?.modal_settings?.components?.[0]) {
      eqMod.data.data.modal_settings.components[0].placeholder =
        'VD: frame_bamboo_ink, bg_01_night_sakura.png';
    }
    return els;
  }

  if (cmdName === 'tienhoa') {
    const forgeMsgTargets = [];
    for (const n of nodes) {
      const d = n.data?.data;
      if (n.type === 'action' && d?.type === 'api_action' && d.request_options?.method === 'GET') {
        d.request_options.url = encodeQueryUserParamsInUrl(d.request_options.url);
      }
      if (n.type === 'action' && d?.type === 'modal' && d.modal_settings?.components) {
        if (/_pet_evo_m_pet$/.test(n.id)) {
          if (d.modal_settings.components[0]) {
            d.modal_settings.components[0].label = 'Mã hoặc UID Linh Thú';
            d.modal_settings.components[0].placeholder = 'VD: hon_don_chi_to_long hoặc #101';
          }
          if (d.modal_settings.components[1]) {
            d.modal_settings.components[1].label = 'Mức phí LT (1000/3000/5000/7000/9000)';
          }
        } else if (/_hon_nguyen_m_hn$/.test(n.id)) {
          if (d.modal_settings.components[0]) {
            d.modal_settings.components[0].placeholder =
              'VD: hong_mong_dao_lien_co hoặc bỏ trống';
          }
        }
      }
      if (n.type === 'action' && d?.type === 'advanced_message' && /(_o_bt|_o_hm_e|_o_ufr|_o_pet_e|_o_vault_e)$/.test(n.id)) {
        const titleStr = d.message?.embeds?.[0]?.title || '';
        const m = titleStr.match(/^\{([A-Za-z0-9_]+)\.response\.title\}$/);
        if (m) forgeMsgTargets.push({ msgId: n.id, resVar: m[1] });
      }
    }
    for (const ft of forgeMsgTargets) {
      els = insertSuccessColorBranch(els, { msgNodeId: ft.msgId, resVar: ft.resVar, okColor: '#10b981', errColor: '#ef4444' });
    }
    return els;
  }

  if (cmdName === 'linhthu') {
    const actMsg = byId.get('lt_act_msg');
    if (actMsg?.data?.data?.message?.embeds?.[0]) {
      actMsg.data.data.message.embeds[0].title = '{pet_act_res.response.title}';
    }
    return insertSuccessColorBranch(els, { msgNodeId: 'lt_act_msg', resVar: 'pet_act_res', okColor: '#10b981', errColor: '#ef4444' });
  }

  if (cmdName === 'linhvuc') {
    for (const [mId, rv, okCol] of [
      ['lv_eq_edit', 'lv_eq_res', '#a855f7'],
      ['lv_unq_edit', 'lv_unq_res', '#64748b'],
      ['lv_dism_edit', 'lv_dism_res', '#f59e0b'],
    ]) {
      const mNode = byId.get(mId);
      if (mNode?.data?.data?.message?.embeds?.[0]) {
        mNode.data.data.message.embeds[0].title = `{${rv}.response.title}`;
      }
      els = insertSuccessColorBranch(els, { msgNodeId: mId, resVar: rv, okColor: okCol, errColor: '#ef4444' });
    }
    return els;
  }

  if (cmdName === 'tangqua') {
    const tqEdit = byId.get('tq_edit');
    if (tqEdit?.data?.data?.message?.embeds?.[0]) {
      tqEdit.data.data.message.embeds[0].title = '{gift_res.response.title}';
    }
    return insertSuccessColorBranch(els, { msgNodeId: 'tq_edit', resVar: 'gift_res', okColor: '#10b981', errColor: '#ef4444' });
  }

  return els;
}

// ============================================================================
// SHARD 3 PATCHERS (10 Commands)
// ============================================================================
function patchBattleCommand(rawElements) {
  const els = cloneJson(rawElements);
  const { nodes, edges, byId } = splitElements(els);

  for (const apiId of ['battle_api', 'api_battle_logs']) {
    const a = byId.get(apiId);
    if (a?.data?.data?.request_options) {
      const hdrs = a.data.data.request_options.headers || [];
      if (!hdrs.some((h) => String(h.key).toLowerCase() === 'content-type')) {
        hdrs.push({ key: 'Content-Type', value: 'application/json' });
      }
      if (!hdrs.some((h) => String(h.key).toLowerCase() === 'x-api-key')) {
        hdrs.push({ key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' });
      }
      a.data.data.request_options.headers = hdrs;
    }
  }

  const logsApi = byId.get('api_battle_logs');
  if (logsApi?.data?.data?.request_options?.rawBody) {
    const obj = JSON.parse(logsApi.data.data.request_options.rawBody);
    obj.battleId = '{battle_res.response.battleId}';
    logsApi.data.data.request_options.rawBody = JSON.stringify(obj);
  }

  const msgLogs = byId.get('msg_battle_logs');
  if (msgLogs?.data?.data) {
    msgLogs.data.data.ephemeral = true;
    msgLogs.data.data.message_hidden = true;
    msgLogs.data.data.stay_hidden = true;
  }

  // Guard btn_battle_web_logs with ^https://
  if (byId.has('api_battle_logs') && msgLogs && !byId.has('b_logs_has_web')) {
    const pos = msgLogs.position || { x: 200, y: 1400 };
    const cmpWeb = createComparisonCondBundle(
      'b_logs_has_web',
      '{battle_logs_res.response.webLogUrl}',
      '^https://',
      'matches_pattern',
      { x: pos.x, y: pos.y - 120 },
    );
    const msgLogsNoWeb = cloneJson(msgLogs);
    msgLogsNoWeb.id = 'msg_battle_logs_noweb';
    msgLogsNoWeb.position = { x: pos.x + 260, y: pos.y };
    msgLogsNoWeb.data.data.messageType = 'basic';
    msgLogsNoWeb.data.data.components = [];

    const nextEdges = edges.filter((e) => !(e.source === 'api_battle_logs' && e.target === 'msg_battle_logs'));
    nextEdges.push(makeEdge('api_battle_logs', cmpWeb.condId));
    nextEdges.push(...cmpWeb.edges);
    nextEdges.push(makeEdge(cmpWeb.yesId, 'msg_battle_logs'));
    nextEdges.push(makeEdge(cmpWeb.noId, msgLogsNoWeb.id));
    return [...nodes, ...cmpWeb.nodes, msgLogsNoWeb, ...nextEdges];
  }

  return els;
}

function patchNhiemvuCommand(rawElements) {
  let els = cloneJson(rawElements);
  const { nodes, edges, byId } = splitElements(els);

  // 1. Encode all 121 GET URLs + lock all 81 gate buttons
  for (const n of nodes) {
    if (n.type === 'action' && n.data?.data?.type === 'api_action' && n.data.data.request_options?.method === 'GET') {
      n.data.data.request_options.url = encodeQueryUserParamsInUrl(n.data.data.request_options.url);
    }
    if (n.type === 'advMessageButton' && n.data?.data?.style !== 'LINK') {
      n.data.data.who_can_press = 'user';
      n.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
    }
  }

  // 2. On all 20x api_nvcd_*_c & 21x api_nvcw_*_c: check success == "true" BEFORE editing board!
  const claimNodes = nodes.filter((n) => /^api_nvc[dw]_\d+_c$/.test(n.id));
  let keptEdges = [...edges];
  const addedNodes = [];
  const addedEdges = [];

  for (const cNode of claimNodes) {
    const outEdge = keptEdges.find((e) => e.source === cNode.id);
    if (!outEdge) continue;
    const cmpId = `cmp_${cNode.id}_ok`;
    if (byId.has(cmpId)) continue;
    const resVar = cNode.data.data.name;
    const pos = cNode.position || { x: 0, y: 0 };
    const cmp = createComparisonCondBundle(
      cmpId,
      `{${resVar}.response.success}`,
      'true',
      'equal_to',
      { x: pos.x, y: pos.y + 110 },
    );
    const errReply = createEmbedMsgNode(
      `msg_${cNode.id}_err`,
      {
        title: '<:ui_warn:1574471892511891537> CHƯA THỂ NHẬN THƯỞNG',
        description: `{${resVar}.response.message}`,
        color: '#ef4444',
        ephemeral: true,
        target: { reply: true },
      },
      { x: pos.x + 220, y: pos.y + 260 },
    );
    keptEdges = keptEdges.filter((e) => e !== outEdge);
    addedNodes.push(...cmp.nodes, errReply);
    addedEdges.push(makeEdge(cNode.id, cmp.condId));
    addedEdges.push(...cmp.edges);
    addedEdges.push(makeEdge(cmp.yesId, outEdge.target));
    addedEdges.push(makeEdge(cmp.noId, errReply.id));
  }

  els = [...nodes, ...addedNodes, ...keptEdges, ...addedEdges];

  // 3. Guard Team Tower hub messages (nv_tts_msg + 12x msg_nvteam_*_hub) & direct claim/reset msgs with success == "true"
  const teamHubIds = ['nv_tts_msg', ...nodes.filter((n) => /^msg_nvteam_\d+_hub$/.test(n.id)).map((n) => n.id)];
  for (const thId of teamHubIds) {
    const thNode = els.find((e) => !e.source && e.id === thId);
    const titleStr = thNode?.data?.data?.message?.embeds?.[0]?.title || '';
    const m = titleStr.match(/^\{([A-Za-z0-9_]+)\.response\./);
    if (m) {
      els = insertSuccessColorBranch(els, {
        msgNodeId: thId,
        resVar: m[1],
        errColor: '#ef4444',
        errTitle: '<:ui_warn:1574471892511891537> TAM THÚ THẦN THÁP',
        errDesc: `{${m[1]}.response.message}`,
      });
    }
  }
  for (const [mId, rv, okCol] of [
    ['nv_msg_claim', 'nv_c_res', '#10b981'],
    ['nv_msg_cwk', 'nv_w_res', '#a855f7'],
    ['nv_msg_rst', 'nv_r_res', '#10b981'],
  ]) {
    els = insertSuccessColorBranch(els, { msgNodeId: mId, resVar: rv, okColor: okCol, errColor: '#ef4444' });
  }

  return els;
}

function patchDungeonCommand(rawElements) {
  const els = cloneJson(rawElements);
  const { byId } = splitElements(els);

  // 1. Set action_id: "dg_ack_msg" on all V2 edit consumers targeting dg_main_msg_id
  for (const el of els) {
    if (!el.source && el.type === 'action' && el.data?.data?.type === 'advanced_message') {
      if (el.data.data.target?.editId === 'dg_main_msg_id') {
        el.data.data.action_id = 'dg_ack_msg';
      }
    }
  }

  // 2. Convert dg_ack_gate_msg & dg_ack_gate_done_msg to Components V2 + lock dg_ack_gate_btn to user!
  const gateBtn = byId.get('dg_ack_gate_btn');
  if (gateBtn?.data) {
    gateBtn.data.node_options = {
      title: 'Button',
      description: 'ComponentsV2 button',
      v2ComponentId: 'comp_v22_dg_gate_btn',
      v2ParentId: 'comp_v22_dg_gate_row0',
    };
    gateBtn.data.data = {
      type: 'button',
      label: UPDATE_GATE_BTN_LABEL_V22,
      style: 'SUCCESS',
      v2ComponentId: 'comp_v22_dg_gate_btn',
      validated: true,
      showReplies: 'show',
      who_can_press: 'user',
      who_can_press_message: AUTHOR_ONLY_WARN_MSG,
      emoji: { id: '1573411649543737426', name: 'su_sparkle', animated: true },
      emoji_id: '1573411649543737426',
    };
  }

  const gateMsg = byId.get('dg_ack_gate_msg');
  if (gateMsg?.data?.data) {
    gateMsg.data.node_options = { ...CANONICAL_ADV_MSG_NODE_OPTIONS };
    gateMsg.data.data = {
      type: 'advanced_message',
      validated: true,
      linked: true,
      messageType: 'basic',
      useComponentsV2: true,
      ephemeral: false,
      target: { editId: 'dg_main_msg_id' },
      action_id: 'dg_ack_msg',
      success_handles: false,
      message: { content: '', embeds: [] },
      components: [],
      componentsV2Data: {
        version: 2,
        components: [
          {
            id: 'comp_v22_dg_gate_cnt',
            type: 'container',
            parent_id: null,
            data: { accent_color: '#ec4899', spoiler: false },
          },
          {
            id: 'comp_v22_dg_gate_hdr',
            type: 'text',
            parent_id: 'comp_v22_dg_gate_cnt',
            data: { content: '### {dg_hub.response.update_title}', allowed_mentions: [] },
          },
          {
            id: 'comp_v22_dg_gate_sep',
            type: 'separator',
            parent_id: 'comp_v22_dg_gate_cnt',
            data: { spacing: 'SMALL', divider: 'true' },
          },
          {
            id: 'comp_v22_dg_gate_body',
            type: 'text',
            parent_id: 'comp_v22_dg_gate_cnt',
            data: { content: '{dg_hub.response.update_description}', allowed_mentions: [] },
          },
          {
            id: 'comp_v22_dg_gate_row0',
            type: 'action_row',
            parent_id: null,
            data: { components: [] },
          },
          {
            id: 'comp_v22_dg_gate_btn',
            type: 'button',
            parent_id: 'comp_v22_dg_gate_row0',
            data: cloneJson(gateBtn.data),
          },
        ],
        validation: {
          isValid: true,
          emptyContainers: [],
          sectionsWithoutAccessories: [],
          emptyActionRows: [],
          sectionsWithoutText: [],
        },
      },
      reactions: '',
    };
  }

  const gateDone = byId.get('dg_ack_gate_done_msg');
  if (gateDone?.data?.data) {
    gateDone.data.node_options = { ...CANONICAL_ADV_MSG_NODE_OPTIONS };
    gateDone.data.data = {
      type: 'advanced_message',
      validated: true,
      linked: true,
      messageType: 'basic',
      useComponentsV2: true,
      ephemeral: true,
      message_hidden: true,
      stay_hidden: true,
      target: { reply: true },
      success_handles: false,
      message: { content: '', embeds: [] },
      components: [],
      componentsV2Data: {
        version: 2,
        components: [
          {
            id: 'comp_v22_dg_done_cnt',
            type: 'container',
            parent_id: null,
            data: { accent_color: '#10b981', spoiler: false },
          },
          {
            id: 'comp_v22_dg_done_txt',
            type: 'text',
            parent_id: 'comp_v22_dg_done_cnt',
            data: {
              content: `### ${UPDATE_GATE_DONE_TITLE_V22}\n{dg_ack_gate_ack_res.response.message}`,
              allowed_mentions: [],
            },
          },
        ],
        validation: {
          isValid: true,
          emptyContainers: [],
          sectionsWithoutAccessories: [],
          emptyActionRows: [],
          sectionsWithoutText: [],
        },
      },
      reactions: '',
    };
  }

  return els;
}

function patchLinhmachCommand(rawElements, emojiMap) {
  let els = cloneJson(rawElements);

  // 1. Lock lm_btn_1..4 to who_can_press: "user" & remove 16 manual lm_s1..4_own* / denied nodes
  const removeSet = new Set();
  for (let s = 1; s <= 4; s += 1) {
    removeSet.add(`lm_s${s}_own`);
    removeSet.add(`lm_s${s}_own_yes`);
    removeSet.add(`lm_s${s}_own_no`);
    removeSet.add(`lm_s${s}_denied`);
  }
  els = removeNodesAndIncidentEdges(els, removeSet);

  const { nodes, edges, byId } = splitElements(els);
  const ovErr = byId.get('lm_ov_err');
  if (ovErr?.data?.data?.message?.embeds?.[0]) {
    ovErr.data.data.message.embeds[0].description = '{lm_ov_res.response.message}';
  }

  for (let s = 1; s <= 4; s += 1) {
    const btn = byId.get(`lm_btn_${s}`);
    if (btn?.data?.data) {
      btn.data.data.who_can_press = 'user';
      btn.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
      edges.push(makeEdge(`lm_btn_${s}`, `lm_s${s}_api`));
    }
    for (const ephId of [`lm_s${s}_err`, `lm_s${s}_log_msg`, `lm_s${s}_log_err`]) {
      const en = byId.get(ephId);
      if (en?.data?.data) {
        en.data.data.ephemeral = true;
        en.data.data.message_hidden = true;
        en.data.data.stay_hidden = true;
      }
    }
    const logErr = byId.get(`lm_s${s}_log_err`);
    if (logErr?.data?.data?.message?.embeds?.[0]) {
      logErr.data.data.message.embeds[0].description = `{lm_s${s}_log_res.response.message}`;
    }

    // Add guarded Web Log LINK button on lm_s1..4_win
    const winMsg = byId.get(`lm_s${s}_win`);
    if (winMsg && !byId.has(`lm_s${s}_weblog_btn`)) {
      const pos = winMsg.position || { x: 0, y: 1200 };
      const cmpWeb = createComparisonCondBundle(
        `lm_s${s}_has_web`,
        `{lm_s${s}_res.response.web_log_url}`,
        '^https://',
        'matches_pattern',
        { x: pos.x, y: pos.y - 120 },
      );
      const webBtn = createButtonNode(
        `lm_s${s}_weblog_btn`,
        {
          label: 'Xem Chi Tiết Trên Web',
          style: 'LINK',
          emoji_id: '1573411526335926476',
          row: '1',
          weight: '2',
          URL: `{lm_s${s}_res.response.web_log_url}`,
        },
        emojiMap,
        { x: pos.x + 180, y: pos.y + 150 },
      );
      // Fallback win msg without web link if URL absent
      const winNoWeb = cloneJson(winMsg);
      winNoWeb.id = `lm_s${s}_win_noweb`;
      winNoWeb.position = { x: pos.x + 260, y: pos.y };
      const logsBtnNoWeb = cloneJson(byId.get(`lm_s${s}_logs_btn`));
      logsBtnNoWeb.id = `lm_s${s}_logs_btn_nw`;
      logsBtnNoWeb.position = { x: pos.x + 260, y: pos.y + 150 };

      const okYesId = `lm_s${s}_ok_yes`;
      const idxEdge = edges.findIndex((e) => e.source === okYesId && e.target === `lm_s${s}_win`);
      if (idxEdge >= 0) edges.splice(idxEdge, 1);

      nodes.push(...cmpWeb.nodes, webBtn, winNoWeb, logsBtnNoWeb);
      edges.push(makeEdge(okYesId, cmpWeb.condId));
      edges.push(...cmpWeb.edges);
      edges.push(makeEdge(cmpWeb.yesId, `lm_s${s}_win`));
      edges.push(makeComponentEdge(`lm_s${s}_win`, webBtn.id));
      edges.push(makeEdge(cmpWeb.noId, winNoWeb.id));
      edges.push(makeComponentEdge(winNoWeb.id, logsBtnNoWeb.id));
      edges.push(makeEdge(logsBtnNoWeb.id, `lm_s${s}_log_api`));
    }
  }

  return [...nodes, ...edges];
}

function patchTournamentAndTestbuild(cmdName, rawElements, emojiMap) {
  let els = cloneJson(rawElements);
  const { byId } = splitElements(els);

  if (cmdName === 'tournament') {
    const root = byId.get('root');
    if (root?.data) {
      root.data.description =
        'Đấu Trường Vạn Giới Thí Luyện — Roguelike 30 Ải Solo & Party 1–3 người (trần 15.000 LT)';
    }
    const hubMsg = byId.get('tn_hub_msg');
    if (hubMsg?.data?.data) delete hubMsg.data.data.editId;

    for (const apiId of ['tn_hub_api', 'tn_ref_api']) {
      const a = byId.get(apiId);
      if (a?.data?.data?.request_options) {
        a.data.data.request_options.url =
          `${BACKEND_BASE}/api/tournament/hub/{user_id}?username={encode_text[{user_displayName}]}&avatar={encode_text[{user_icon}]}`;
      }
    }

    // Ephemeral Update Gate on tn_deck_api (who_can_press: 'everyone' for party teammates)
    els = insertUpdateGateAfterApi(els, emojiMap, {
      prefix: 'tn_dk_u',
      apiNodeId: 'tn_deck_api',
      resVar: 'tn_deck_res',
      ephemeral: true,
      who_can_press: 'everyone',
    });

    // success == "true" checks on tn_hub_msg, tn_ref_msg, tn_dk_msg_p1..3, tn_rr_msg_p1..3
    els = insertSuccessColorBranch(els, { msgNodeId: 'tn_hub_msg', resVar: 'tn_hub_res', okColor: '#f59e0b', errColor: '#ef4444' });
    els = insertSuccessColorBranch(els, { msgNodeId: 'tn_ref_msg', resVar: 'tn_ref_res', okColor: '#f59e0b', errColor: '#ef4444', ephemeralErr: true });
    for (let p = 1; p <= 3; p += 1) {
      els = insertSuccessColorBranch(els, { msgNodeId: `tn_dk_msg_p${p}`, resVar: `tn_dk_res_p${p}`, okColor: '#10b981', errColor: '#ef4444', ephemeralErr: true });
      els = insertSuccessColorBranch(els, { msgNodeId: `tn_rr_msg_p${p}`, resVar: `tn_rr_res_p${p}`, okColor: '#10b981', errColor: '#ef4444', ephemeralErr: true });
    }
    return els;
  }

  if (cmdName === 'testbuild') {
    const tbAck = byId.get('tb_ack');
    if (tbAck?.data?.data) delete tbAck.data.data.action_id;
    for (const mId of ['tb_ok_msg', 'tb_err_msg']) {
      const m = byId.get(mId);
      if (m?.data?.data) delete m.data.data.editId;
    }
    const runApi = byId.get('tb_run_api');
    if (runApi?.data?.data?.request_options?.rawBody) {
      runApi.data.data.request_options.rawBody = runApi.data.data.request_options.rawBody.replace(
        /\{user_name\}/g,
        '{user_displayName}',
      );
    }
    els = insertUpdateGateAfterApi(els, emojiMap, {
      prefix: 'tb_u',
      apiNodeId: 'tb_run_api',
      resVar: 'tb_res',
      editId: 'tb_ack',
      anchorNodeId: 'tb_ack',
    });
    return els;
  }

  return els;
}

function patchPartyCommand(rawElements) {
  let els = cloneJson(rawElements);

  // Remove 20 manual hub owner-check nodes & lock 5 hub buttons directly to who_can_press: "user"
  const removeSet = new Set();
  for (const k of ['acc', 'dec', 'lv', 'tr', 'kk']) {
    removeSet.add(`pt_${k}_own`);
    removeSet.add(`pt_${k}_own_yes`);
    removeSet.add(`pt_${k}_own_no`);
    removeSet.add(`pt_${k}_denied`);
  }
  els = removeNodesAndIncidentEdges(els, removeSet);

  const { nodes, edges, byId } = splitElements(els);
  const invYes = byId.get('pt_has_inv_yes');
  if (invYes?.data?.data) {
    invYes.data.data.type = 'matches_pattern';
    invYes.data.data.comparison_value = '^[0-9]+$';
    invYes.data.data.validated = true;
  }

  for (const k of ['acc', 'dec', 'lv', 'tr', 'kk']) {
    const btn = byId.get(`pt_btn_${k}`);
    if (btn?.data?.data) {
      btn.data.data.who_can_press = 'user';
      btn.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
      edges.push(makeEdge(`pt_btn_${k}`, `pt_${k}_api`));
    }
  }

  // Ephemeral on invitee denied, error replies, and invitee gates
  for (const id of [
    'pt_inv_acc_denied',
    'pt_inv_dec_denied',
    'pt_inv_acc_err',
    'pt_inv_dec_err',
    'pt_acc_err',
    'pt_dec_err',
    'pt_lv_err',
    'pt_tr_err',
    'pt_kk_err',
    'pt_inv_acc_gate_msg',
    'pt_inv_acc_gate_done_msg',
    'pt_inv_dec_gate_msg',
    'pt_inv_dec_gate_done_msg',
  ]) {
    const n = byId.get(id);
    if (n?.data?.data && n.data.data.target?.reply) {
      n.data.data.ephemeral = true;
      n.data.data.message_hidden = true;
      n.data.data.stay_hidden = true;
    }
  }

  return [...nodes, ...edges];
}

function patchGiatocCommand(rawElements, emojiMap) {
  let els = cloneJson(rawElements);
  const { nodes, edges, byId } = splitElements(els);

  // 1. Lock ALL 10 buttons + 2 select menus to who_can_press: "user" & showReplies: "hide" on edit controls
  for (const n of nodes) {
    if (n.type === 'advMessageButton' && n.data?.data?.style !== 'LINK') {
      n.data.data.who_can_press = 'user';
      n.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
      if (n.id !== 'gt_gate_btn') n.data.data.showReplies = 'hide';
    } else if (n.type === 'advMessageSelectMenu' && n.data?.data) {
      n.data.data.who_can_press = 'user';
      n.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
      n.data.data.showReplies = 'hide';
    }
  }

  // 2. Add war_accept, war_reject, leave, top to opt_hanh_dong.choices + slash branches
  const optHd = byId.get('opt_hanh_dong');
  if (optHd?.data?.data) {
    optHd.data.data.choices = [
      'overview',
      'create',
      'donate',
      'join',
      'leave',
      'top',
      'war_declare',
      'war_accept',
      'war_reject',
    ];
  }

  if (byId.has('gt_mode')) {
    const slashActs = [
      { key: 'war_accept', x: 760 },
      { key: 'war_reject', x: 1020 },
      { key: 'leave', x: 1280 },
    ];
    for (const sa of slashActs) {
      const brId = `gt_${sa.key}_br`;
      if (byId.has(brId)) continue;
      const br = {
        id: brId,
        type: 'conditionChild',
        draggable: true,
        position: { x: sa.x, y: 340 },
        width: 260,
        height: 100,
        data: {
          node_options: { type: 'comparison' },
          data: {
            validated: true,
            actions: [],
            type: 'equal_to',
            comparison_value: sa.key,
            ignoreCase: true,
            option: '',
            not: false,
          },
        },
      };
      const api = createApiNode(
        `gt_${sa.key}_s_api`,
        `gt_${sa.key}_s_res`,
        'POST',
        `${BACKEND_BASE}/api/clan/ui/action`,
        `{"userId":"{user_id}","action":"${sa.key}"}`,
        { x: sa.x, y: 500 },
      );
      const msg = createEmbedMsgNode(
        `gt_${sa.key}_s_edit`,
        {
          title: '<:su_clan_castle:1573411861422932111> GIA TỘC SUMI FAMILY',
          description: `{gt_${sa.key}_s_res.response.message}`,
          color: '#ec4899',
          target: { editId: 'gt_ack' },
          action_id: 'gt_ack',
        },
        { x: sa.x, y: 660 },
      );
      nodes.push(br, api, msg);
      byId.set(br.id, br);
      byId.set(api.id, api);
      byId.set(msg.id, msg);
      edges.push(makeStepEdge('gt_mode', br.id));
      edges.push(makeEdge(br.id, api.id));
      edges.push(makeEdge(api.id, msg.id));
    }

    if (!byId.has('gt_top_s_br') && byId.has('gt_top_api')) {
      const brTop = {
        id: 'gt_top_s_br',
        type: 'conditionChild',
        draggable: true,
        position: { x: 1540, y: 340 },
        width: 260,
        height: 100,
        data: {
          node_options: { type: 'comparison' },
          data: {
            validated: true,
            actions: [],
            type: 'equal_to',
            comparison_value: 'top',
            ignoreCase: true,
            option: '',
            not: false,
          },
        },
      };
      nodes.push(brTop);
      byId.set(brTop.id, brTop);
      edges.push(makeStepEdge('gt_mode', brTop.id));
      edges.push(makeEdge(brTop.id, 'gt_top_api'));
    }
  }

  // 3. Add UI buttons: war_accept + war_reject on gt_war_edit, leave on gt_ov_msg
  const warEdit = byId.get('gt_war_edit');
  if (warEdit?.data?.data && !byId.has('gt_btn_war_accept')) {
    warEdit.data.data.messageType = 'advanced';
    const pos = warEdit.position || { x: 400, y: 1200 };
    for (const [actKey, label, style, w, eid, dx] of [
      ['war_accept', 'Chấp Nhận Chiến Thư', 'SUCCESS', '1', '1573411649543737426', -140],
      ['war_reject', 'Từ Chối Chiến Thư', 'DANGER', '2', '1574471907544404068', 140],
    ]) {
      const b = createButtonNode(
        `gt_btn_${actKey}`,
        { label, style, emoji_id: eid, row: '1', weight: w, showReplies: 'hide', who_can_press: 'user' },
        emojiMap,
        { x: pos.x + dx, y: pos.y + 150 },
      );
      const a = createApiNode(
        `gt_ui_${actKey}_api`,
        `gt_ui_${actKey}_res`,
        'POST',
        `${BACKEND_BASE}/api/clan/ui/action`,
        `{"userId":"{user_id}","action":"${actKey}"}`,
        { x: pos.x + dx, y: pos.y + 300 },
      );
      const m = createEmbedMsgNode(
        `gt_ui_${actKey}_msg`,
        {
          title: '<:su_clan_castle:1573411861422932111> BANG CHIẾN GIA TỘC',
          description: `{gt_ui_${actKey}_res.response.message}`,
          color: actKey === 'war_accept' ? '#10b981' : '#f43f5e',
          target: { editId: 'gt_ack' },
          action_id: 'gt_ack',
        },
        { x: pos.x + dx, y: pos.y + 450 },
      );
      nodes.push(b, a, m);
      edges.push(makeComponentEdge('gt_war_edit', b.id));
      edges.push(makeEdge(b.id, a.id));
      edges.push(makeEdge(a.id, m.id));
    }
  }

  const ovMsg = byId.get('gt_ov_msg');
  if (ovMsg?.data?.data && !byId.has('gt_btn_leave')) {
    const pos = ovMsg.position || { x: 0, y: 900 };
    const bLv = createButtonNode(
      'gt_btn_leave',
      {
        label: 'Rời Tộc',
        style: 'DANGER',
        emoji_id: '1574471907544404068',
        row: '2',
        weight: '3',
        showReplies: 'hide',
        who_can_press: 'user',
      },
      emojiMap,
      { x: pos.x + 420, y: pos.y + 150 },
    );
    const aLv = createApiNode(
      'gt_ui_leave_api',
      'gt_ui_leave_res',
      'POST',
      `${BACKEND_BASE}/api/clan/ui/action`,
      '{"userId":"{user_id}","action":"leave"}',
      { x: pos.x + 420, y: pos.y + 300 },
    );
    const mLv = createEmbedMsgNode(
      'gt_ui_leave_msg',
      {
        title: '<:su_clan_castle:1573411861422932111> RỜI GIA TỘC',
        description: '{gt_ui_leave_res.response.message}',
        color: '#f43f5e',
        target: { editId: 'gt_ack' },
        action_id: 'gt_ack',
      },
      { x: pos.x + 420, y: pos.y + 450 },
    );
    nodes.push(bLv, aLv, mLv);
    edges.push(makeComponentEdge('gt_ov_msg', bLv.id));
    edges.push(makeEdge(bLv.id, aLv.id));
    edges.push(makeEdge(aLv.id, mLv.id));
  }

  els = [...nodes, ...edges];

  // 4. Add needs_update_ack gates on slash POSTs & success == "true" checks on slot picks/actions
  for (const [pfx, apiId, rv] of [
    ['gtcr', 'gt_cr_api', 'gt_cr_res'],
    ['gtdn', 'gt_dn_api', 'gt_dn_res'],
    ['gtjn', 'gt_jn_api', 'gt_jn_res'],
    ['gtwd', 'gt_wd_api', 'gt_wd_res'],
  ]) {
    els = insertUpdateGateAfterApi(els, emojiMap, {
      prefix: pfx,
      apiNodeId: apiId,
      resVar: rv,
      editId: 'gt_ack',
      anchorNodeId: 'gt_ack',
    });
  }

  for (const [mId, rv, okCol] of [
    ['gt_req_pick_msg', 'gt_req_pick_res', '#f59e0b'],
    ['gt_mem_pick_msg', 'gt_mem_pick_res', '#f59e0b'],
    ['gt_req_approve_edit', 'gt_req_approve_res', '#10b981'],
    ['gt_ui_war_accept_msg', 'gt_ui_war_accept_res', '#10b981'],
    ['gt_ui_war_reject_msg', 'gt_ui_war_reject_res', '#f43f5e'],
    ['gt_ui_leave_msg', 'gt_ui_leave_res', '#f59e0b'],
  ]) {
    els = insertSuccessColorBranch(els, {
      msgNodeId: mId,
      resVar: rv,
      okColor: okCol,
      errColor: '#ef4444',
      errTitle: '<:ui_warn:1574471892511891537> KHÔNG THỂ THỰC HIỆN',
      errDesc: `{${rv}.response.message}`,
    });
  }

  return els;
}

function patchTopAndRankCommands(cmdName, rawElements) {
  let els = cloneJson(rawElements);

  if (cmdName === 'top') {
    els = bypassAndRemoveNode(els, 'top_ack');
    const { byId } = splitElements(els);
    const topEdit = byId.get('top_edit');
    if (topEdit?.data?.data) {
      topEdit.data.data.target = { reply: true };
      delete topEdit.data.data.action_id;
      delete topEdit.data.data.editId;
    }
    els = insertSuccessColorBranch(els, {
      msgNodeId: 'top_edit',
      resVar: 'top_res',
      okColor: '#f59e0b',
      errColor: '#ef4444',
    });
    return els;
  }

  if (cmdName === 'rank') {
    const { byId } = splitElements(els);
    const rOpt = byId.get('action_rank_opt');
    if (rOpt?.data?.data?.message?.embeds?.[0]?.image?.url) {
      const u = rOpt.data.data.message.embeds[0].image.url;
      if (!u.includes('username=')) {
        rOpt.data.data.message.embeds[0].image.url =
          `${u}&username={encode_text[{user_displayName[option_user]}]}`;
      }
    }
    const rSelf = byId.get('action_rank_self');
    if (rSelf?.data?.data?.message?.embeds?.[0]?.image?.url) {
      const u = rSelf.data.data.message.embeds[0].image.url;
      if (!u.includes('username=')) {
        rSelf.data.data.message.embeds[0].image.url =
          `${u}&username={encode_text[{user_displayName}]}`;
      }
    }
    return els;
  }

  return els;
}

// ============================================================================
// SHARD 4 PATCHERS & REBUILDERS (12 Commands)
// ============================================================================
function buildLuyendanCompactHubCommand(emojiMap) {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'luyendan',
    'Lò Luyện Đan — 2 Lò song song (6 mẻ/ngày), nâng cấp Lò Lv.1–5, dùng Linh Quả (/farm)',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  gb._addNode(
    createApiNode(
      'ld_init_api',
      'ld_init_res',
      'GET',
      `${BACKEND_BASE}/api/alchemy/status/{user_id}?username={encode_text[{user_displayName}]}&avatar={encode_text[{user_icon}]}`,
      '',
      { x: 0, y: 180 },
    ),
  );
  gb.link('root', 'ld_init_api');

  const ldOk = buildUpdateGate(gb, 'ld', 'ld_init_api', 'ld_init_res', { x: 0, y: 340 });

  const flds = (rv) => [
    { name: `{${rv}.response.f1_name}`, value: `{${rv}.response.f1_value}`, inline: true },
    { name: `{${rv}.response.f2_name}`, value: `{${rv}.response.f2_value}`, inline: true },
  ];

  gb._addNode(
    createEmbedMsgNode(
      'ld_hub_msg',
      {
        title: '{ld_init_res.response.title}',
        description: '{ld_init_res.response.description}',
        color: '#ec4899',
        footer: '{ld_init_res.response.footer}',
        fields: flds('ld_init_res'),
        messageType: 'advanced',
        target: { reply: true },
      },
      { x: 0, y: 540 },
    ),
  );
  gb.link(ldOk, 'ld_hub_msg');

  const recipeOptions = [
    {
      label: 'Bậc 1: Tụ Khí Thanh Đan',
      description: 'Vốn 14 LT | 60p | 160-200 LT (Lv.1+)',
      emoji_id: '1575068886053818398',
      value: 'pill_t1',
    },
    {
      label: 'Bậc 2: Trúc Cơ Ngọc Lộ Đan',
      description: 'Vốn 35 LT | 75p | 240-290 LT (Lv.15+)',
      emoji_id: '1575068896086589560',
      value: 'pill_t2',
    },
    {
      label: 'Bậc 3: Kim Đan Hỏa Linh Đan',
      description: 'Vốn 56 LT | 95p | 340-400 LT (Lv.35+)',
      emoji_id: '1575068908778426420',
      value: 'pill_t3',
    },
    {
      label: 'Bậc 4: Nguyên Anh Cửu Chuyển Đan',
      description: 'Vốn 84 LT | 120p | 420-500 LT (Lv.60+)',
      emoji_id: '1575068922204659722',
      value: 'pill_t4',
    },
    {
      label: 'Tinh Hoa I: Linh Quả Thanh Tâm Đan',
      description: 'Vốn 56 LT + 28 LQ | 105p | 235-265 LT + 1–3× Đan EXP Pet (Lv.35+)',
      emoji_id: '1578596315313471568',
      value: 'pill_ess_1',
    },
    {
      label: 'Tinh Hoa II: Hồng Mông Tạo Hóa Đan',
      description: 'Vốn 84 LT + 56 LQ | 120p | 270-300 LT + 1–3× Đan EXP Pet (Lv.60+)',
      emoji_id: '1578596341502845002',
      value: 'pill_ess_2',
    },
  ];

  // Row 1 & Row 2: Recipe Dropdowns for Lò #1 and Lò #2
  for (const [slotIdx, dx] of [
    [1, -840],
    [2, -520],
  ]) {
    const selId = `sel_ld_s${slotIdx}`;
    const pickVar = `ld_pick_s${slotIdx}`;
    const apiId = `api_ld_brew${slotIdx}`;
    const resVar = `ld_brew${slotIdx}_res`;
    const msgId = `msg_ld_brew${slotIdx}`;
    gb._addNode(
      createSelectMenuNode(
        selId,
        {
          placeholder:
            slotIdx === 1
              ? 'Lò #1 — Chọn công thức đan dược...'
              : 'Lò #2 — Chọn công thức đan dược (Lv.45+ / Mở Lò #2)...',
          customVariableName: pickVar,
          basic_options: recipeOptions,
          row: String(slotIdx),
          weight: '1',
          showReplies: 'hide',
          who_can_press: 'user',
        },
        { x: dx, y: 740 },
      ),
    );
    gb._addEdge(makeComponentEdge('ld_hub_msg', selId));
    gb._addNode(
      createApiNode(
        apiId,
        resVar,
        'POST',
        `${BACKEND_BASE}/api/alchemy/brew`,
        `{"userId":"{user_id}","recipeId":"{${pickVar}}","slotIndex":${slotIdx},"username":"{user_displayName}","avatarUrl":"{user_icon}"}`,
        { x: dx, y: 900 },
      ),
    );
    gb._addNode(
      createEmbedMsgNode(
        msgId,
        {
          title: `{${resVar}.response.title}`,
          description: `{${resVar}.response.description}`,
          color: '#ec4899',
          footer: `{${resVar}.response.footer}`,
          fields: flds(resVar),
          ephemeral: true,
          target: { reply: true },
        },
        { x: dx, y: 1060 },
      ),
    );
    gb.chain([selId, apiId, msgId]);
  }

  // Row 3: [Thu Đan / Dọn Lò] [Nâng Cấp Lò] [Mở Lò #2] [Sửa Lò (300 LT)] [Làm Mới Lò]
  // 1. Harvest button (with has_harvest_msg branch)
  gb._addNode(
    createButtonNode(
      'btn_ld_harvest',
      {
        label: 'Thu Đan / Dọn Lò',
        style: 'SUCCESS',
        emoji_id: '1573411071472046172',
        row: '3',
        weight: '1',
        showReplies: 'hide',
        who_can_press: 'user',
      },
      emojiMap,
      { x: -160, y: 740 },
    ),
  );
  gb._addEdge(makeComponentEdge('ld_hub_msg', 'btn_ld_harvest'));
  gb._addNode(
    createApiNode(
      'api_ld_harvest',
      'ld_harv_res',
      'POST',
      `${BACKEND_BASE}/api/alchemy/harvest`,
      '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}',
      { x: -160, y: 900 },
    ),
  );
  gb.link('btn_ld_harvest', 'api_ld_harvest');
  const hCmp = gb.cmp(
    'ld_has_harv',
    '{ld_harv_res.response.has_harvest_msg}',
    'true',
    'equal_to',
    { ignoreCase: true },
    { x: -160, y: 1060 },
  );
  gb.link('api_ld_harvest', hCmp.condId);
  gb._addNode(
    createEmbedMsgNode(
      'msg_ld_harv_ok',
      {
        title: '{ld_harv_res.response.harvest_title}',
        description: '{ld_harv_res.response.harvest_description}',
        color: '#10b981',
        footer: '{ld_harv_res.response.footer}',
        fields: flds('ld_harv_res'),
        ephemeral: true,
        target: { reply: true },
      },
      { x: -300, y: 1360 },
    ),
  );
  gb.link(hCmp.yes, 'msg_ld_harv_ok');
  gb._addNode(
    createEmbedMsgNode(
      'msg_ld_harv_info',
      {
        title: '{ld_harv_res.response.title}',
        description: '{ld_harv_res.response.description}',
        color: '#f59e0b',
        footer: '{ld_harv_res.response.footer}',
        fields: flds('ld_harv_res'),
        ephemeral: true,
        target: { reply: true },
      },
      { x: -20, y: 1360 },
    ),
  );
  gb.link(hCmp.no, 'msg_ld_harv_info');

  // 2..5. Upgrade, Unlock Slot 2, Repair, Refresh
  const actionBtns = [
    { key: 'upgrade', label: 'Nâng Cấp Lò', style: 'PRIMARY', eid: '1573410888583483463', w: '2', method: 'POST', url: `${BACKEND_BASE}/api/alchemy/upgrade`, dx: 200, color: '#a855f7' },
    { key: 'slot2', label: 'Mở Lò #2', style: 'SECONDARY', eid: '1573411649543737426', w: '3', method: 'POST', url: `${BACKEND_BASE}/api/alchemy/unlock-slot2`, dx: 480, color: '#38bdf8' },
    { key: 'repair', label: 'Sửa Lò (300 LT)', style: 'DANGER', eid: '1574471892511891537', w: '4', method: 'POST', url: `${BACKEND_BASE}/api/alchemy/repair`, dx: 760, color: '#10b981' },
    {
      key: 'refresh',
      label: 'Làm Mới Lò',
      style: 'SECONDARY',
      eid: '1574471918562844832',
      w: '5',
      method: 'GET',
      url: `${BACKEND_BASE}/api/alchemy/status/{user_id}?username={encode_text[{user_displayName}]}&avatar={encode_text[{user_icon}]}`,
      dx: 1040,
      color: '#ec4899',
    },
  ];

  for (const ab of actionBtns) {
    const bId = `btn_ld_${ab.key}`;
    const aId = `api_ld_${ab.key}`;
    const rVar = `ld_${ab.key}_res`;
    const mId = `msg_ld_${ab.key}`;
    gb._addNode(
      createButtonNode(
        bId,
        { label: ab.label, style: ab.style, emoji_id: ab.eid, row: '3', weight: ab.w, showReplies: 'hide', who_can_press: 'user' },
        emojiMap,
        { x: ab.dx, y: 740 },
      ),
    );
    gb._addEdge(makeComponentEdge('ld_hub_msg', bId));
    gb._addNode(
      createApiNode(
        aId,
        rVar,
        ab.method,
        ab.url,
        ab.method === 'POST'
          ? '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}'
          : '',
        { x: ab.dx, y: 900 },
      ),
    );
    gb._addNode(
      createEmbedMsgNode(
        mId,
        {
          title: `{${rVar}.response.title}`,
          description: `{${rVar}.response.description}`,
          color: ab.color,
          footer: `{${rVar}.response.footer}`,
          fields: flds(rVar),
          ephemeral: true,
          target: { reply: true },
        },
        { x: ab.dx, y: 1060 },
      ),
    );
    gb.chain([bId, aId, mId]);
  }

  return gb.elements();
}

function patchExplorerCommand(rawElements, emojiMap) {
  const els = walkStringsDeep(cloneJson(rawElements), (s) =>
    s.replace(
      /https?:\/\/(?:api\.thodong\.com|sumi-profile-backend\.onrender\.com)\/api\/explorer\/map\.webp(?:\?[^"'\s]*)?/gi,
      EXPLORER_MAP_CDN_URL,
    ),
  );
  const { nodes, edges, byId } = splitElements(els);

  // 1. Align ex_btn_claim emoji_id to su_winner_trophy (1573411849729482972)
  const btnClaim = byId.get('ex_btn_claim');
  if (btnClaim?.data?.data) {
    btnClaim.data.data.emoji_id = '1573411849729482972';
  }

  // 2. Append &avatar={encode_text[{user_icon}]} to ex_hub_api & ex_ref_api
  for (const apiId of ['ex_hub_api', 'ex_ref_api']) {
    const a = byId.get(apiId);
    if (a?.data?.data?.request_options?.url && !a.data.data.request_options.url.includes('avatar=')) {
      a.data.data.request_options.url += '&avatar={encode_text[{user_icon}]}';
    }
  }

  // 3. Update Step-1 & ex_sel_dur(_inj) yield copy (210–315 LT/giờ, 420–630..2.520–3.780 LT, 5%)
  const step1Desc = [
    '• Chọn mốc thời gian chuyến thám hiểm bên dưới.',
    '• Sản lượng cơ bản: **210–315 LT/giờ** × Hệ số Địa Danh + bảo vật rơi (**60%** lượt rơi quà: Pháp Bảo, Vé, Đá Khắc Ấn, **5% Thiên Đạo Tuyệt Ấn Thạch**, **0.5% Mảnh Tinh Hoa Hỗn Độn**).',
  ].join('\n');
  for (const s1Id of ['ex_step1_msg', 'ex_step1_msg_inj']) {
    const s1 = byId.get(s1Id);
    if (s1?.data?.data?.message?.embeds?.[0]) {
      s1.data.data.message.embeds[0].description = step1Desc;
    }
  }
  const durMeta = {
    '2': { emoji_id: '1578596242202693692', desc: '420–630 LT cơ bản + 1 lượt rơi quà' },
    '3': { emoji_id: '1578596242202693692', desc: '630–945 LT cơ bản + 1 lượt rơi quà' },
    '6': { emoji_id: '1578596218722975825', desc: '1.260–1.890 LT cơ bản + 2 lượt rơi quà' },
    '12': { emoji_id: '1578596289023705138', desc: '2.520–3.780 LT cơ bản + 3 lượt rơi quà' },
  };
  for (const durId of ['ex_sel_dur', 'ex_sel_dur_inj']) {
    const sd = byId.get(durId);
    if (sd?.data?.data?.basic_options) {
      for (const o of sd.data.data.basic_options) {
        if (durMeta[o.value]) {
          o.emoji_id = durMeta[o.value].emoji_id;
          o.description = durMeta[o.value].desc;
        }
      }
      sd.data.data.who_can_press = 'user';
      sd.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
    }
  }

  // 4. Add 5th food dish_hoang_kim_ca_nuong + craft_only == "true" branch on ex_food_need_buy(_inj)
  for (const [selId, needNoId, readyId, goNoFoodApiId, resVar, hubAnchor, sfx] of [
    ['ex_sel_food', 'ex_food_need_buy_no', 'ex_food_ready_msg', 'ex_go_nofood_api', 'ex_food_res', 'ex_hub_msg', ''],
    ['ex_sel_food_inj', 'ex_food_need_buy_no_inj', 'ex_food_ready_msg_inj', 'ex_go_nofood_api_inj', 'ex_food_res_inj', 'ex_hub_inj_msg', '_inj'],
  ]) {
    const sf = byId.get(selId);
    if (sf?.data?.data?.basic_options) {
      if (!sf.data.data.basic_options.some((o) => o.value === 'dish_hoang_kim_ca_nuong')) {
        sf.data.data.basic_options.push({
          label: 'Cá Nướng Hoàng Kim (Tiên Trù /cauca)',
          description: '+6% Sống Sót & +12% Sản Lượng LT (Chế từ /cauca)',
          emoji_id: '1578394944576553082',
          value: 'dish_hoang_kim_ca_nuong',
        });
      }
      sf.data.data.who_can_press = 'user';
      sf.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
    }

    const craftCondId = `ex_food_craft_cond${sfx}`;
    if (byId.has(needNoId) && byId.has(readyId) && byId.has(goNoFoodApiId) && !byId.has(craftCondId)) {
      const pos = byId.get(readyId).position || { x: 400, y: 1800 };
      const cmpCraft = createComparisonCondBundle(
        craftCondId,
        `{${resVar}.response.craft_only}`,
        'true',
        'equal_to',
        { x: pos.x, y: pos.y - 140 },
      );
      const craftMsg = createEmbedMsgNode(
        `ex_food_craft_msg${sfx}`,
        {
          title: `{${resVar}.response.title}`,
          description: `{${resVar}.response.description}`,
          color: '#f59e0b',
          messageType: 'advanced',
          target: { editId: hubAnchor },
          action_id: hubAnchor,
        },
        { x: pos.x - 220, y: pos.y + 160 },
      );
      const craftGoBtn = createButtonNode(
        `ex_btn_craft_nofood${sfx}`,
        {
          label: 'Xuất Phát Không Thức Ăn',
          style: 'SUCCESS',
          emoji_id: '1574149334805651456',
          row: '1',
          weight: '1',
          showReplies: 'hide',
          who_can_press: 'user',
        },
        emojiMap,
        { x: pos.x - 220, y: pos.y + 310 },
      );
      const eIdx = edges.findIndex((e) => e.source === needNoId && e.target === readyId);
      if (eIdx >= 0) edges.splice(eIdx, 1);

      nodes.push(...cmpCraft.nodes, craftMsg, craftGoBtn);
      edges.push(makeEdge(needNoId, cmpCraft.condId));
      edges.push(...cmpCraft.edges);
      edges.push(makeEdge(cmpCraft.yesId, craftMsg.id));
      edges.push(makeComponentEdge(craftMsg.id, craftGoBtn.id));
      edges.push(makeEdge(craftGoBtn.id, goNoFoodApiId));
      edges.push(makeEdge(cmpCraft.noId, readyId));
    }
  }

  // 5. Make ex_msg_slot_1..3(_inj) & ex_ref_edit ephemeral replies so Hub buttons never vanish + can_claim == "true" branch on ex_ref_api!
  for (const slotMsgId of [
    'ex_msg_slot_1',
    'ex_msg_slot_2',
    'ex_msg_slot_3',
    'ex_msg_slot_1_inj',
    'ex_msg_slot_2_inj',
    'ex_msg_slot_3_inj',
    'ex_ref_edit',
  ]) {
    const sm = byId.get(slotMsgId);
    if (sm?.data?.data) {
      sm.data.data.ephemeral = true;
      sm.data.data.message_hidden = true;
      sm.data.data.stay_hidden = true;
      sm.data.data.target = { reply: true };
      delete sm.data.data.action_id;
      delete sm.data.data.editId;
      if (sm.data.data.message?.embeds?.[0]) {
        sm.data.data.message.embeds[0].image = { url: EXPLORER_MAP_CDN_URL };
      }
    }
  }

  if (byId.has('ex_ref_api') && byId.has('ex_ref_edit') && byId.has('ex_claim_api') && !byId.has('ex_ref_can_claim')) {
    const pos = byId.get('ex_ref_edit').position || { x: -400, y: 1200 };
    const cmpClaim = createComparisonCondBundle(
      'ex_ref_can_claim',
      '{ex_ref_res.response.can_claim}',
      'true',
      'equal_to',
      { x: pos.x, y: pos.y - 120 },
    );
    const refClaimMsg = createEmbedMsgNode(
      'ex_ref_claim_msg',
      {
        title: '{ex_ref_res.response.title}',
        description: '{ex_ref_res.response.description}',
        color: '#10b981',
        imageUrl: EXPLORER_MAP_CDN_URL,
        messageType: 'advanced',
        target: { editId: 'ex_hub_locked_msg' },
        action_id: 'ex_hub_locked_msg',
      },
      { x: pos.x - 220, y: pos.y + 160 },
    );
    const refClaimBtn = createButtonNode(
      'ex_btn_ref_claim',
      {
        label: 'Thu Hoạch Chiến Lợi Phẩm',
        style: 'SUCCESS',
        emoji_id: '1573411849729482972',
        row: '1',
        weight: '1',
        showReplies: 'hide',
        who_can_press: 'user',
      },
      emojiMap,
      { x: pos.x - 220, y: pos.y + 310 },
    );
    const eIdx = edges.findIndex((e) => e.source === 'ex_ref_api' && e.target === 'ex_ref_edit');
    if (eIdx >= 0) edges.splice(eIdx, 1);

    nodes.push(...cmpClaim.nodes, refClaimMsg, refClaimBtn);
    edges.push(makeEdge('ex_ref_api', cmpClaim.condId));
    edges.push(...cmpClaim.edges);
    edges.push(makeEdge(cmpClaim.yesId, refClaimMsg.id));
    edges.push(makeComponentEdge(refClaimMsg.id, refClaimBtn.id));
    edges.push(makeEdge(refClaimBtn.id, 'ex_claim_api'));
    edges.push(makeEdge(cmpClaim.noId, 'ex_ref_edit'));
  }

  return [...nodes, ...edges];
}

function patchCaucaAndQuanliCommands(cmdName, rawElements) {
  const els = cloneJson(rawElements);
  const { nodes, edges, byId } = splitElements(els);

  // Remove bogus sourceHandle: "action" edges into advMessageButton
  const cleanEdges = edges.filter((e) => {
    const tgt = byId.get(e.target);
    if (tgt?.type === 'advMessageButton' && e.sourceHandle !== 'components_source') {
      return false;
    }
    return true;
  });

  if (cmdName === 'cauca') {
    const refMsg = byId.get('cc_ref_msg');
    if (refMsg?.data?.data) {
      refMsg.data.data.ephemeral = true;
      refMsg.data.data.message_hidden = true;
      refMsg.data.data.stay_hidden = true;
      refMsg.data.data.target = { reply: true };
      delete refMsg.data.data.action_id;
      delete refMsg.data.data.editId;
    }
    for (const apiId of ['cc_hub_api', 'cc_ref_api']) {
      const a = byId.get(apiId);
      if (a?.data?.data?.request_options) {
        a.data.data.request_options.url =
          `${BACKEND_BASE}/api/fishing/hub/{user_id}?username={encode_text[{user_displayName}]}&avatar={encode_text[{user_icon}]}`;
      }
    }
    for (const modId of ['cc_mod_aq', 'cc_mod_gift', 'cc_mod_sell']) {
      const m = byId.get(modId);
      if (m?.data?.data?.modal_settings?.components?.[0]) {
        m.data.data.modal_settings.components[0].label = 'Tên hoặc Mã loài cá...';
        m.data.data.modal_settings.components[0].placeholder =
          'VD: Nguyệt Ảnh Cẩm Lý hoặc fish_p1_nguyet_anh_cam_ly';
      }
    }
    return [...nodes, ...cleanEdges];
  }

  if (cmdName === 'quanli') {
    const selAct = byId.get('ql_sel_action');
    if (selAct?.data?.data?.basic_options) {
      if (!selAct.data.data.basic_options.some((o) => o.value === 'sea_supply')) {
        selAct.data.data.basic_options.splice(5, 0, {
          label: 'Mở Hộp Tiếp Tế Tiên Ngư 24h',
          description: '+25% LT & tỉ lệ Khách Quý trong 24h (Chế tại Tiên Trù /cauca)',
          emoji_id: '1578394925693669438',
          value: 'sea_supply',
        });
      }
    }
    if (byId.has('ql_menu_cond') && !byId.has('ql_br_sea_supply')) {
      const brSea = {
        id: 'ql_br_sea_supply',
        type: 'conditionChild',
        draggable: true,
        position: { x: 1480, y: 980 },
        width: 260,
        height: 100,
        data: {
          node_options: { type: 'comparison' },
          data: {
            validated: true,
            actions: [],
            type: 'equal_to',
            comparison_value: 'sea_supply',
            ignoreCase: true,
            option: '',
            not: false,
          },
        },
      };
      const apiSea = createApiNode(
        'ql_api_sea_supply',
        'ql_sea_res',
        'POST',
        `${BACKEND_BASE}/api/quanli/action`,
        '{"userId":"{user_id}","action":"sea_supply"}',
        { x: 1480, y: 1140 },
      );
      const msgSea = createEmbedMsgNode(
        'ql_msg_sea_supply',
        {
          title: '{ql_sea_res.response.title}',
          description: '{ql_sea_res.response.description}',
          color: '#0ea5e9',
          ephemeral: true,
          target: { reply: true },
        },
        { x: 1480, y: 1300 },
      );
      nodes.push(brSea, apiSea, msgSea);
      cleanEdges.push(makeStepEdge('ql_menu_cond', brSea.id));
      cleanEdges.push(makeEdge(brSea.id, apiSea.id));
      cleanEdges.push(makeEdge(apiSea.id, msgSea.id));
    }
    return [...nodes, ...cleanEdges];
  }

  return [...nodes, ...cleanEdges];
}

function patchShard4MiscCommands(cmdName, rawElements) {
  let els = cloneJson(rawElements);

  if (cmdName === 'divorce') {
    const { byId } = splitElements(els);
    const conf = byId.get('msg_div_confirm');
    if (conf?.data?.data) conf.data.data.editId = 'msg_div_confirm';
    for (const bId of ['btn_div_yes', 'btn_div_no', 'div_gate_btn']) {
      const b = byId.get(bId);
      if (b?.data?.data) {
        b.data.data.who_can_press = 'user';
        b.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
        if (bId !== 'div_gate_btn') b.data.data.showReplies = 'hide';
      }
    }
    for (const mId of ['msg_div_done', 'msg_div_cancel', 'div_gate_msg']) {
      const m = byId.get(mId);
      if (m?.data?.data) {
        m.data.data.target = { editId: 'msg_div_confirm' };
        m.data.data.action_id = 'msg_div_confirm';
        delete m.data.data.editId;
        if (mId !== 'div_gate_msg') {
          m.data.data.messageType = 'basic';
          m.data.data.components = [];
        }
      }
    }
    return els;
  }

  if (cmdName === 'marry') {
    const { nodes, edges, byId } = splitElements(els);
    const propMsg = byId.get('msg_marry_prop');
    if (propMsg?.data?.data) propMsg.data.data.editId = 'msg_marry_prop';

    for (const bId of ['btn_marry_accept', 'btn_marry_reject']) {
      const b = byId.get(bId);
      if (b?.data?.data) b.data.data.showReplies = 'hide';
    }
    for (const ephGateId of ['mrs_gate_msg', 'mrs_gate_done_msg']) {
      const g = byId.get(ephGateId);
      if (g?.data?.data) {
        g.data.data.ephemeral = true;
        g.data.data.message_hidden = true;
        g.data.data.stay_hidden = true;
      }
    }

    const respApi = byId.get('m_resp_api');
    if (respApi?.data?.data?.request_options?.rawBody) {
      const obj = JSON.parse(respApi.data.data.request_options.rawBody);
      obj.proposalId = '{m_prop_res.response.proposal_id}';
      respApi.data.data.request_options.rawBody = JSON.stringify(obj);
    }

    // Branch mrs_gate_no on {m_resp_res.response.success} == "true": edit msg_marry_prop on yes, ephemeral error on no!
    const respMsg = byId.get('msg_marry_resp');
    if (respMsg && byId.has('mrs_gate_no') && !byId.has('mrs_ok_cond')) {
      const pos = respMsg.position || { x: -400, y: 1500 };
      respMsg.data.data.target = { editId: 'msg_marry_prop' };
      respMsg.data.data.action_id = 'msg_marry_prop';
      respMsg.data.data.messageType = 'basic';
      respMsg.data.data.components = [];
      delete respMsg.data.data.editId;
      if (respMsg.data.data.message?.embeds?.[0]) {
        respMsg.data.data.message.embeds[0].color = '#ec4899';
      }

      const cmpOk = createComparisonCondBundle(
        'mrs_ok_cond',
        '{m_resp_res.response.success}',
        'true',
        'equal_to',
        { x: pos.x, y: pos.y - 120 },
      );
      const respErr = createEmbedMsgNode(
        'msg_marry_resp_err',
        {
          title: '<:ui_warn:1574471892511891537> KHÔNG THỂ HỒI ÂM CẦU HÔN',
          description: '{m_resp_res.response.message}',
          color: '#ef4444',
          ephemeral: true,
          target: { reply: true },
        },
        { x: pos.x + 240, y: pos.y },
      );
      const eIdx = edges.findIndex((e) => e.source === 'mrs_gate_no' && e.target === 'msg_marry_resp');
      if (eIdx >= 0) edges.splice(eIdx, 1);

      nodes.push(...cmpOk.nodes, respErr);
      edges.push(makeEdge('mrs_gate_no', cmpOk.condId));
      edges.push(...cmpOk.edges);
      edges.push(makeEdge(cmpOk.yesId, 'msg_marry_resp'));
      edges.push(makeEdge(cmpOk.noId, respErr.id));
    }
    return [...nodes, ...edges];
  }

  if (cmdName === 'job') {
    els = bypassAndRemoveNode(els, 'job_work_ack');
    els = bypassAndRemoveNode(els, 'job_stat_ack');
    const { byId } = splitElements(els);

    for (const mId of ['jw_gate_msg', 'job_work_edit', 'js_gate_msg']) {
      const m = byId.get(mId);
      if (m?.data?.data) {
        m.data.data.target = { reply: true };
        delete m.data.data.action_id;
        delete m.data.data.editId;
      }
    }
    const statEdit = byId.get('job_stat_edit');
    if (statEdit?.data?.data) {
      statEdit.data.data.target = { reply: true };
      statEdit.data.data.editId = 'job_stat_edit';
      delete statEdit.data.data.action_id;
    }
    const selPick = byId.get('sel_job_pick');
    const JOB_RANGES = {
      quet_san: '60–90 LT + 30 EXP • Cooldown 1 giờ',
      rua_bat: '70–90 LT + 30 EXP • Cooldown 1 giờ',
      tuoi_cay: '70–100 LT + 35 EXP • Cooldown 1 giờ',
      giao_trasua: '80–110 LT + 40 EXP • Cooldown 1 giờ',
      cau_ca: '90–120 LT + 45 EXP • Cooldown 1 giờ',
      tuan_tra: '100–140 LT + 50 EXP • Cooldown 1 giờ',
    };
    if (selPick?.data?.data?.basic_options) {
      selPick.data.data.showReplies = 'hide';
      for (const o of selPick.data.data.basic_options) {
        if (JOB_RANGES[o.value]) o.description = JOB_RANGES[o.value];
      }
    }
    const pickMsg = byId.get('job_pick_msg');
    if (pickMsg?.data?.data) {
      pickMsg.data.data.target = { editId: 'job_stat_edit' };
      pickMsg.data.data.action_id = 'job_stat_edit';
      delete pickMsg.data.data.editId;
    }
    return els;
  }

  if (cmdName === 'daily') {
    els = bypassAndRemoveNode(els, 'd_ack');
    const { byId } = splitElements(els);
    const root = byId.get('root');
    if (root?.data) {
      root.data.description =
        'Điểm danh tu tiên hàng ngày nhận 110–160 Linh Thạch + Streak 7 ngày';
    }
    for (const mId of ['d_gate_msg', 'd_edit']) {
      const m = byId.get(mId);
      if (m?.data?.data) {
        m.data.data.target = { reply: true };
        delete m.data.data.action_id;
        delete m.data.data.editId;
      }
    }
    return els;
  }

  if (cmdName === 'farm') {
    for (const ackId of ['fm_p_ack', 'fm_c_ack', 'fm_h_ack', 'fm_cl_ack', 'fm_s_ack']) {
      els = bypassAndRemoveNode(els, ackId);
    }
    const { byId } = splitElements(els);
    for (const mId of [
      'fmp_gate_msg',
      'fm_p_edit',
      'fmc_gate_msg',
      'fm_care_edit',
      'fmh_gate_msg',
      'fm_harvest_edit',
      'fmcl_gate_msg',
      'fm_clear_edit',
      'fms_gate_msg',
      'fm_s_edit',
      'fm_s_err',
    ]) {
      const m = byId.get(mId);
      if (m?.data?.data) {
        m.data.data.target = { reply: true };
        delete m.data.data.action_id;
        delete m.data.data.editId;
      }
    }
    for (const compId of [
      'fm_btn_care',
      'fm_btn_harv',
      'fm_btn_clr',
      'fm_sel_plant',
      'fm_btn_use_auto',
      'fm_btn_use_growth',
      'fm_btn_use_starch',
    ]) {
      const c = byId.get(compId);
      if (c?.data?.data) c.data.data.showReplies = 'hide';
    }
    for (const subMsgId of [
      'fm_b_care_msg',
      'fm_b_harv_msg',
      'fm_b_clr_msg',
      'fm_b_plant_msg',
      'fm_u_auto_msg',
      'fm_u_growth_msg',
      'fm_u_starch_msg',
    ]) {
      const sm = byId.get(subMsgId);
      if (sm?.data?.data) {
        sm.data.data.ephemeral = true;
        sm.data.data.message_hidden = true;
        sm.data.data.stay_hidden = true;
        sm.data.data.target = { reply: true };
      }
    }
    return els;
  }

  if (cmdName === 'thuongtra') {
    const { nodes, edges, byId } = splitElements(els);
    if (byId.has('tt_j1_receipt') && byId.has('tt_j1_pot_open') && !byId.has('tt_j1_is_full')) {
      const pos = byId.get('tt_j1_pot_open').position || { x: 200, y: 1200 };
      const cmpFull = createComparisonCondBundle(
        'tt_j1_is_full',
        '{tt_j1_res.response.is_full}',
        'true',
        'equal_to',
        { x: pos.x, y: pos.y - 120 },
      );
      const j1FullMsg = cloneJson(byId.get('tt_j2_pot_full') || byId.get('tt_j1_pot_open'));
      j1FullMsg.id = 'tt_j1_pot_full';
      j1FullMsg.position = { x: pos.x - 220, y: pos.y + 150 };
      j1FullMsg.data.data.messageType = 'basic';
      j1FullMsg.data.data.components = [];
      j1FullMsg.data.data.target = { editId: 'tt_msg_0' };
      j1FullMsg.data.data.action_id = 'tt_msg_0';
      delete j1FullMsg.data.data.editId;
      if (j1FullMsg.data.data.message?.embeds?.[0]) {
        j1FullMsg.data.data.message.embeds[0].color = '#22c55e';
        j1FullMsg.data.data.message.embeds[0].title = '{tt_j1_res.response.title}';
        j1FullMsg.data.data.message.embeds[0].description = '{tt_j1_res.response.description}';
      }

      const eIdx = edges.findIndex((e) => e.source === 'tt_j1_receipt' && e.target === 'tt_j1_pot_open');
      if (eIdx >= 0) edges.splice(eIdx, 1);

      nodes.push(...cmpFull.nodes, j1FullMsg);
      edges.push(makeEdge('tt_j1_receipt', cmpFull.condId));
      edges.push(...cmpFull.edges);
      edges.push(makeEdge(cmpFull.yesId, j1FullMsg.id));
      edges.push(makeEdge(cmpFull.noId, 'tt_j1_pot_open'));
    }
    return [...nodes, ...edges];
  }

  return els;
}

// ============================================================================
// SHARD 5 PATCHERS & REBUILDERS (11 Commands)
// ============================================================================
function buildCrashCommandPatched(emojiMap) {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'crash',
    'Phi Kiếm Độ Kiếp — Chốt lời tại chỗ không spam tin mới (10 – 10.000 LT)',
    { ephemeral: false },
  );
  gb.errorHandlerWait();
  gb.option('cuoc', 'int', 'Số Linh Thạch đặt cược (10 – 10.000 LT)', { required: true, x: 420, y: 0 });
  gb.option('muc_rut', 'string', 'Mốc tự động rút (1.35 – 5.00, bỏ trống để tự bấm nút)', { required: false, x: 700, y: 0 });

  gb._addNode(
    createEmbedMsgNode(
      'cr_ack',
      {
        title: '<a:crash_fly:1574149334805651456> Đang khai mở Phi Kiếm Độ Kiếp...',
        description: 'Đang nạp linh lực mức cược `{option_cuoc}` LT...',
        color: '#38bdf8',
        target: { reply: true },
        editId: 'cr_ack',
      },
      { x: 0, y: 160 },
    ),
  );
  gb.link('root', 'cr_ack');

  gb._addNode(
    createApiNode(
      'cr_api',
      'cr_res',
      'POST',
      `${BACKEND_BASE}/api/minigame/crash`,
      '{"userId":"{user_id}","bet":"{option_cuoc}","autoCashout":"{option_muc_rut}","username":"{user_displayName}","fallbackUsername":"{user_displayName}","avatarUrl":"{user_icon}"}',
      { x: 0, y: 320 },
    ),
  );
  gb.link('cr_ack', 'cr_api');

  const crNoGate = buildUpdateGate(gb, 'cr', 'cr_api', 'cr_res', { editId: 'cr_ack', x: 0, y: 480 });
  const crOk = gb.cmp('cr_ok', '{cr_res.response.success}', 'true', 'equal_to', { ignoreCase: true }, { x: 0, y: 660 });
  gb.link(crNoGate, crOk.condId);

  gb._addNode(
    createEmbedMsgNode(
      'cr_err_edit',
      {
        title: '<a:crash_boom:1574833022673354923> PHI KIẾM ĐỘ KIẾP',
        description: '{cr_res.response.message}',
        color: '#f43f5e',
        target: { editId: 'cr_ack' },
        action_id: 'cr_ack',
      },
      { x: 320, y: 840 },
    ),
  );
  gb.link(crOk.no, 'cr_err_edit');

  const crFin = gb.cmp('cr_fin', '{cr_res.response.finished}', 'true', 'equal_to', { ignoreCase: true }, { x: -160, y: 840 });
  gb.link(crOk.yes, crFin.condId);

  // Auto-cashout finished immediately -> branch color on crashed == "true" (#f43f5e vs #10b981)
  const crAutoCrash = gb.cmp('cr_auto_crashed', '{cr_res.response.crashed}', 'true', 'equal_to', { ignoreCase: true }, { x: -460, y: 1020 });
  gb.link(crFin.yes, crAutoCrash.condId);
  for (const [id, br, col, dx] of [
    ['cr_auto_boom_edit', crAutoCrash.yes, '#f43f5e', -620],
    ['cr_auto_win_edit', crAutoCrash.no, '#10b981', -320],
  ]) {
    gb._addNode(
      createEmbedMsgNode(
        id,
        {
          title: '{cr_res.response.embed.title}',
          description: '{cr_res.response.embed.description}',
          color: col,
          target: { editId: 'cr_ack' },
          action_id: 'cr_ack',
        },
        { x: dx, y: 1200 },
      ),
    );
    gb.link(br, id);
  }

  // Interactive steps s1..s6 (covering all 6 transitions 1.00x -> 1.35x -> 1.75x -> 2.00x -> 2.60x -> 3.50x -> 5.00x!)
  gb._addNode(
    createEmbedMsgNode(
      'cr_play_0',
      {
        title: '{cr_res.response.embed.title}',
        description: '{cr_res.response.embed.description}',
        color: '#38bdf8',
        messageType: 'advanced',
        target: { editId: 'cr_ack' },
        action_id: 'cr_ack',
      },
      { x: 120, y: 1020 },
    ),
  );
  gb.link(crFin.no, 'cr_play_0');

  for (let s = 1; s <= 6; s += 1) {
    const prevPlayId = `cr_play_${s - 1}`;
    const baseY = 1020 + s * 620;

    // 1. Cashout button -> cash_api -> cr_s#_cash_ok -> edit / err
    const bCash = `cr_s${s}_cash_btn`;
    const aCash = `cr_s${s}_cash_api`;
    const rCash = `cr_s${s}_cash_res`;
    gb._addNode(
      createButtonNode(
        bCash,
        {
          label: 'Rút Tiền Ngay',
          style: 'SUCCESS',
          emoji_id: '1573411849729482972',
          row: '1',
          weight: '1',
          showReplies: 'hide',
          who_can_press: 'user',
        },
        emojiMap,
        { x: -240, y: baseY - 460 },
      ),
    );
    gb._addEdge(makeComponentEdge(prevPlayId, bCash));
    gb._addNode(
      createApiNode(
        aCash,
        rCash,
        'POST',
        `${BACKEND_BASE}/api/minigame/crash`,
        '{"userId":"{user_id}","action":"cashout","username":"{user_displayName}","fallbackUsername":"{user_displayName}","avatarUrl":"{user_icon}"}',
        { x: -240, y: baseY - 310 },
      ),
    );
    gb.link(bCash, aCash);
    const cashOk = gb.cmp(`cr_s${s}_cash_ok`, `{${rCash}.response.success}`, 'true', 'equal_to', { ignoreCase: true }, { x: -240, y: baseY - 160 });
    gb.link(aCash, cashOk.condId);

    gb._addNode(
      createEmbedMsgNode(
        `cr_s${s}_cash_edit`,
        {
          title: `{${rCash}.response.embed.title}`,
          description: `{${rCash}.response.embed.description}`,
          color: '#10b981',
          target: { editId: 'cr_ack' },
          action_id: 'cr_ack',
        },
        { x: -380, y: baseY },
      ),
    );
    gb.link(cashOk.yes, `cr_s${s}_cash_edit`);

    gb._addNode(
      createEmbedMsgNode(
        `cr_s${s}_cash_err`,
        {
          title: '<:ui_warn:1574471892511891537> KHÔNG THỂ RÚT TIỀN',
          description: `{${rCash}.response.message}`,
          color: '#ef4444',
          ephemeral: true,
          target: { reply: true },
        },
        { x: -100, y: baseY },
      ),
    );
    gb.link(cashOk.no, `cr_s${s}_cash_err`);

    // 2. Step button -> step_api -> cr_s#_step_ok -> fin / crash color
    const bStep = `cr_s${s}_step_btn`;
    const aStep = `cr_s${s}_step_api`;
    const rStep = `cr_s${s}_step_res`;
    gb._addNode(
      createButtonNode(
        bStep,
        {
          label: 'Bay Tiếp',
          style: 'PRIMARY',
          emoji_id: '1574149334805651456',
          row: '1',
          weight: '2',
          showReplies: 'hide',
          who_can_press: 'user',
        },
        emojiMap,
        { x: 320, y: baseY - 460 },
      ),
    );
    gb._addEdge(makeComponentEdge(prevPlayId, bStep));
    gb._addNode(
      createApiNode(
        aStep,
        rStep,
        'POST',
        `${BACKEND_BASE}/api/minigame/crash`,
        '{"userId":"{user_id}","action":"step","username":"{user_displayName}","fallbackUsername":"{user_displayName}","avatarUrl":"{user_icon}"}',
        { x: 320, y: baseY - 310 },
      ),
    );
    gb.link(bStep, aStep);

    const stepOk = gb.cmp(`cr_s${s}_step_ok`, `{${rStep}.response.success}`, 'true', 'equal_to', { ignoreCase: true }, { x: 320, y: baseY - 160 });
    gb.link(aStep, stepOk.condId);

    gb._addNode(
      createEmbedMsgNode(
        `cr_s${s}_step_err`,
        {
          title: '<:ui_warn:1574471892511891537> PHI KIẾM ĐỘ KIẾP',
          description: `{${rStep}.response.message}`,
          color: '#ef4444',
          ephemeral: true,
          target: { reply: true },
        },
        { x: 640, y: baseY },
      ),
    );
    gb.link(stepOk.no, `cr_s${s}_step_err`);

    if (s < 6) {
      const sFin = gb.cmp(`cr_s${s}_fin`, `{${rStep}.response.finished}`, 'true', 'equal_to', { ignoreCase: true }, { x: 180, y: baseY });
      gb.link(stepOk.yes, sFin.condId);

      const sCr = gb.cmp(`cr_s${s}_crashed`, `{${rStep}.response.crashed}`, 'true', 'equal_to', { ignoreCase: true }, { x: -40, y: baseY + 150 });
      gb.link(sFin.yes, sCr.condId);
      gb._addNode(
        createEmbedMsgNode(
          `cr_s${s}_boom_edit`,
          {
            title: `{${rStep}.response.embed.title}`,
            description: `{${rStep}.response.embed.description}`,
            color: '#f43f5e',
            target: { editId: 'cr_ack' },
            action_id: 'cr_ack',
          },
          { x: -180, y: baseY + 300 },
        ),
      );
      gb.link(sCr.yes, `cr_s${s}_boom_edit`);
      gb._addNode(
        createEmbedMsgNode(
          `cr_s${s}_win_edit`,
          {
            title: `{${rStep}.response.embed.title}`,
            description: `{${rStep}.response.embed.description}`,
            color: '#10b981',
            target: { editId: 'cr_ack' },
            action_id: 'cr_ack',
          },
          { x: 80, y: baseY + 300 },
        ),
      );
      gb.link(sCr.no, `cr_s${s}_win_edit`);

      gb._addNode(
        createEmbedMsgNode(
          `cr_play_${s}`,
          {
            title: `{${rStep}.response.embed.title}`,
            description: `{${rStep}.response.embed.description}`,
            color: '#38bdf8',
            messageType: 'advanced',
            target: { editId: 'cr_ack' },
            action_id: 'cr_ack',
          },
          { x: 340, y: baseY + 150 },
        ),
      );
      gb.link(sFin.no, `cr_play_${s}`);
    } else {
      // Step 6 always settles at 5.00x (index 6): branch on crashed == "true" (#f43f5e vs #10b981)
      const s6Cr = gb.cmp('cr_s6_crashed', `{${rStep}.response.crashed}`, 'true', 'equal_to', { ignoreCase: true }, { x: 180, y: baseY });
      gb.link(stepOk.yes, s6Cr.condId);
      gb._addNode(
        createEmbedMsgNode(
          'cr_s6_boom_edit',
          {
            title: `{${rStep}.response.embed.title}`,
            description: `{${rStep}.response.embed.description}`,
            color: '#f43f5e',
            target: { editId: 'cr_ack' },
            action_id: 'cr_ack',
          },
          { x: 40, y: baseY + 160 },
        ),
      );
      gb.link(s6Cr.yes, 'cr_s6_boom_edit');
      gb._addNode(
        createEmbedMsgNode(
          'cr_s6_win_edit',
          {
            title: `{${rStep}.response.embed.title}`,
            description: `{${rStep}.response.embed.description}`,
            color: '#10b981',
            target: { editId: 'cr_ack' },
            action_id: 'cr_ack',
          },
          { x: 320, y: baseY + 160 },
        ),
      );
      gb.link(s6Cr.no, 'cr_s6_win_edit');
    }
  }

  return gb.elements();
}

function buildBlackjackMultiParentDagCommand(emojiMap, hitLevels = 9) {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'blackjack',
    'Xì Dách Tiên Giới 21 Điểm (10 – 10.000 LT • Rút / Dừng / Gấp Đôi)',
    { ephemeral: false },
  );
  gb.errorHandlerWait();
  gb.option('cuoc', 'int', 'Số Linh Thạch đặt cược (10 – 10.000 LT)', { required: true, x: 420, y: 0 });

  gb._addNode(
    createEmbedMsgNode(
      'bj_ack',
      {
        title: '<a:card_deal:1574832994093629491> Đang chia bài Xì Dách Tiên Giới...',
        description: 'Đang kiểm tra mức cược `{option_cuoc}` LT...',
        color: '#f59e0b',
        target: { reply: true },
        editId: 'bj_ack',
      },
      { x: 0, y: 160 },
    ),
  );
  gb.link('root', 'bj_ack');

  gb._addNode(
    createApiNode(
      'bj_api',
      'bj_res',
      'POST',
      `${BACKEND_BASE}/api/minigame/blackjack`,
      '{"userId":"{user_id}","bet":"{option_cuoc}","username":"{user_displayName}","fallbackUsername":"{user_displayName}","avatarUrl":"{user_icon}"}',
      { x: 0, y: 320 },
    ),
  );
  gb.link('bj_ack', 'bj_api');

  const bjNoGate = buildUpdateGate(gb, 'bj', 'bj_api', 'bj_res', { editId: 'bj_ack', x: 0, y: 480 });
  const bjOk = gb.cmp('bj_ok', '{bj_res.response.success}', 'true', 'equal_to', { ignoreCase: true }, { x: 0, y: 660 });
  gb.link(bjNoGate, bjOk.condId);

  gb._addNode(
    createEmbedMsgNode(
      'bj_err_edit',
      {
        title: '<a:card_deal:1574832994093629491> XÌ DÁCH TIÊN GIỚI',
        description: '{bj_res.response.message}',
        color: '#f43f5e',
        target: { editId: 'bj_ack' },
        action_id: 'bj_ack',
      },
      { x: 320, y: 840 },
    ),
  );
  gb.link(bjOk.no, 'bj_err_edit');

  const bjFin = gb.cmp('bj_fin', '{bj_res.response.finished}', 'true', 'equal_to', { ignoreCase: true }, { x: -160, y: 840 });
  gb.link(bjOk.yes, bjFin.condId);

  gb._addNode(
    createEmbedMsgNode(
      'bj_nat_edit',
      {
        title: '{bj_res.response.embed.title}',
        description: '{bj_res.response.embed.description}',
        color: '#10b981',
        target: { editId: 'bj_ack' },
        action_id: 'bj_ack',
      },
      { x: -380, y: 1020 },
    ),
  );
  gb.link(bjFin.yes, 'bj_nat_edit');

  // Shared Stand terminal pipeline (converged into by ALL Stand buttons L0..L{hitLevels-1}!)
  gb._addNode(
    createApiNode(
      'bj_stand_api',
      'bj_stand_res',
      'POST',
      `${BACKEND_BASE}/api/minigame/blackjack`,
      '{"userId":"{user_id}","action":"stand","username":"{user_displayName}","fallbackUsername":"{user_displayName}","avatarUrl":"{user_icon}"}',
      { x: 520, y: 1600 },
    ),
  );
  const stOk = gb.cmp('bj_stand_ok', '{bj_stand_res.response.success}', 'true', 'equal_to', { ignoreCase: true }, { x: 520, y: 1760 });
  gb.link('bj_stand_api', stOk.condId);
  gb._addNode(
    createEmbedMsgNode(
      'bj_stand_edit',
      {
        title: '{bj_stand_res.response.embed.title}',
        description: '{bj_stand_res.response.embed.description}',
        color: '#10b981',
        target: { editId: 'bj_ack' },
        action_id: 'bj_ack',
      },
      { x: 380, y: 1940 },
    ),
  );
  gb.link(stOk.yes, 'bj_stand_edit');
  gb._addNode(
    createEmbedMsgNode(
      'bj_stand_err',
      {
        title: '<:ui_warn:1574471892511891537> XÌ DÁCH TIÊN GIỚI',
        description: '{bj_stand_res.response.message}',
        color: '#ef4444',
        ephemeral: true,
        target: { reply: true },
      },
      { x: 680, y: 1940 },
    ),
  );
  gb.link(stOk.no, 'bj_stand_err');

  // L0 Play state (has Hit, Stand, AND Double!)
  gb._addNode(
    createEmbedMsgNode(
      'bj_play_L0',
      {
        title: '{bj_res.response.embed.title}',
        description: '{bj_res.response.embed.description}',
        color: '#f59e0b',
        messageType: 'advanced',
        target: { editId: 'bj_ack' },
        action_id: 'bj_ack',
      },
      { x: 0, y: 1020 },
    ),
  );
  gb.link(bjFin.no, 'bj_play_L0');

  // Double button ONLY on L0
  gb._addNode(
    createButtonNode(
      'bj_btn_double_L0',
      {
        label: 'Gấp Đôi',
        style: 'DANGER',
        emoji_id: '1573411086739439656',
        row: '1',
        weight: '3',
        showReplies: 'hide',
        who_can_press: 'user',
      },
      emojiMap,
      { x: 860, y: 1180 },
    ),
  );
  gb._addEdge(makeComponentEdge('bj_play_L0', 'bj_btn_double_L0'));
  gb._addNode(
    createApiNode(
      'bj_double_api',
      'bj_double_res',
      'POST',
      `${BACKEND_BASE}/api/minigame/blackjack`,
      '{"userId":"{user_id}","action":"double","username":"{user_displayName}","fallbackUsername":"{user_displayName}","avatarUrl":"{user_icon}"}',
      { x: 860, y: 1340 },
    ),
  );
  gb.link('bj_btn_double_L0', 'bj_double_api');
  const dbOk = gb.cmp('bj_double_ok', '{bj_double_res.response.success}', 'true', 'equal_to', { ignoreCase: true }, { x: 860, y: 1500 });
  gb.link('bj_double_api', dbOk.condId);
  gb._addNode(
    createEmbedMsgNode(
      'bj_double_edit',
      {
        title: '{bj_double_res.response.embed.title}',
        description: '{bj_double_res.response.embed.description}',
        color: '#ec4899',
        target: { editId: 'bj_ack' },
        action_id: 'bj_ack',
      },
      { x: 740, y: 1660 },
    ),
  );
  gb.link(dbOk.yes, 'bj_double_edit');
  gb._addNode(
    createEmbedMsgNode(
      'bj_double_err',
      {
        title: '<:ui_warn:1574471892511891537> KHÔNG THỂ GẤP ĐÔI',
        description: '{bj_double_res.response.message}',
        color: '#ef4444',
        ephemeral: true,
        target: { reply: true },
      },
      { x: 1020, y: 1660 },
    ),
  );
  gb.link(dbOk.no, 'bj_double_err');

  // 9-level Hit chain L1..L9 + Multi-Parent Stand convergence onto bj_stand_api
  for (let k = 1; k <= hitLevels; k += 1) {
    const prevPlayId = `bj_play_L${k - 1}`;
    const baseY = 1020 + k * 480;

    // Stand button on L{k-1} -> converges into shared bj_stand_api!
    const bStand = `bj_btn_stand_L${k - 1}`;
    gb._addNode(
      createButtonNode(
        bStand,
        {
          label: 'Dừng Bài',
          style: 'SUCCESS',
          emoji_id: '1574149205260501033',
          row: '1',
          weight: '2',
          showReplies: 'hide',
          who_can_press: 'user',
        },
        emojiMap,
        { x: 220, y: baseY - 330 },
      ),
    );
    gb._addEdge(makeComponentEdge(prevPlayId, bStand));
    gb.link(bStand, 'bj_stand_api');

    // Hit button on L{k-1} -> bj_hit_api_L{k}
    const bHit = `bj_btn_hit_L${k - 1}`;
    const aHit = `bj_hit_api_L${k}`;
    const rHit = `bj_hit_res_L${k}`;
    gb._addNode(
      createButtonNode(
        bHit,
        {
          label: 'Rút Bài',
          style: 'PRIMARY',
          emoji_id: '1574832994093629491',
          row: '1',
          weight: '1',
          showReplies: 'hide',
          who_can_press: 'user',
        },
        emojiMap,
        { x: -120, y: baseY - 330 },
      ),
    );
    gb._addEdge(makeComponentEdge(prevPlayId, bHit));
    gb._addNode(
      createApiNode(
        aHit,
        rHit,
        'POST',
        `${BACKEND_BASE}/api/minigame/blackjack`,
        '{"userId":"{user_id}","action":"hit","username":"{user_displayName}","fallbackUsername":"{user_displayName}","avatarUrl":"{user_icon}"}',
        { x: -120, y: baseY - 180 },
      ),
    );
    gb.link(bHit, aHit);

    const hOk = gb.cmp(`bj_hit_ok_L${k}`, `{${rHit}.response.success}`, 'true', 'equal_to', { ignoreCase: true }, { x: -120, y: baseY - 30 });
    gb.link(aHit, hOk.condId);

    gb._addNode(
      createEmbedMsgNode(
        `bj_hit_err_L${k}`,
        {
          title: '<:ui_warn:1574471892511891537> XÌ DÁCH TIÊN GIỚI',
          description: `{${rHit}.response.message}`,
          color: '#ef4444',
          ephemeral: true,
          target: { reply: true },
        },
        { x: 180, y: baseY + 130 },
      ),
    );
    gb.link(hOk.no, `bj_hit_err_L${k}`);

    if (k < hitLevels) {
      const hFin = gb.cmp(`bj_hit_fin_L${k}`, `{${rHit}.response.finished}`, 'true', 'equal_to', { ignoreCase: true }, { x: -240, y: baseY + 130 });
      gb.link(hOk.yes, hFin.condId);

      gb._addNode(
        createEmbedMsgNode(
          `bj_hit_end_L${k}`,
          {
            title: `{${rHit}.response.embed.title}`,
            description: `{${rHit}.response.embed.description}`,
            color: '#ec4899',
            target: { editId: 'bj_ack' },
            action_id: 'bj_ack',
          },
          { x: -480, y: baseY + 290 },
        ),
      );
      gb.link(hFin.yes, `bj_hit_end_L${k}`);

      gb._addNode(
        createEmbedMsgNode(
          `bj_play_L${k}`,
          {
            title: `{${rHit}.response.embed.title}`,
            description: `{${rHit}.response.embed.description}`,
            color: '#f59e0b',
            messageType: 'advanced',
            target: { editId: 'bj_ack' },
            action_id: 'bj_ack',
          },
          { x: 0, y: baseY + 290 },
        ),
      );
      gb.link(hFin.no, `bj_play_L${k}`);
    } else {
      // 9th Hit forces >= 21 (finished === true)
      gb._addNode(
        createEmbedMsgNode(
          `bj_hit_end_L${k}`,
          {
            title: `{${rHit}.response.embed.title}`,
            description: `{${rHit}.response.embed.description}`,
            color: '#ec4899',
            target: { editId: 'bj_ack' },
            action_id: 'bj_ack',
          },
          { x: -240, y: baseY + 130 },
        ),
      );
      gb.link(hOk.yes, `bj_hit_end_L${k}`);
    }
  }

  return gb.elements();
}

function buildDothachMultiParentDagCommand(emojiMap, stallLayers = 6) {
  // 6 stall layers L0..L5 (plus terminal result layer L6)
  const gb = new GraphBuilder();
  gb.rootSlash(
    'dothach',
    'Phường Đổ Thạch — Chọn Đá Thô, Soi Manh Mối & Thiết Thạch (Tách biệt Pity /roll)',
    { ephemeral: false },
  );
  gb.errorHandlerWait();
  gb.option('phan_khuc', 'string', 'Chọn phân khúc sạp đá (Phàm / Linh / Tiên / Thần Thoại)', {
    required: false,
    choices: ['common', 'rare', 'epic', 'mythic'],
    x: 420,
    y: 0,
  });

  gb.cond('dt_tier_cond', 'comparison', { base_value: '{option_phan_khuc}', target: { self: true } }, { x: 0, y: 120 });
  gb.link('root', 'dt_tier_cond');
  for (const [key, dx] of [
    ['rare', -360],
    ['epic', -120],
    ['mythic', 120],
  ]) {
    gb.branch('dt_tier_cond', `dt_br_${key}`, 'comparison', { type: 'equal_to', comparison_value: key, ignoreCase: true, option: '', not: false }, { x: dx, y: 230 });
    gb.act(`dt_set_${key}`, 'set_unique_variable', { reference: 'dt_tier_val', value: key, success_handles: false }, { x: dx, y: 330 });
    gb.link(`dt_br_${key}`, `dt_set_${key}`);
  }
  gb.elseBranch('dt_tier_cond', 'dt_br_common', 'comparison', { x: 360, y: 230 });
  gb.act('dt_set_common', 'set_unique_variable', { reference: 'dt_tier_val', value: 'common', success_handles: false }, { x: 360, y: 330 });
  gb.link('dt_br_common', 'dt_set_common');

  gb._addNode(
    createApiNode(
      'dt_api_stall',
      'dt_res',
      'GET',
      `${BACKEND_BASE}/api/stones/stall/{user_id}?tier={dt_tier_val}&username={encode_text[{user_displayName}]}&avatar={encode_text[{user_icon}]}`,
      '',
      { x: 0, y: 450 },
    ),
  );
  for (const key of ['rare', 'epic', 'mythic', 'common']) {
    gb.link(`dt_set_${key}`, 'dt_api_stall');
  }

  const dtOk = buildUpdateGate(gb, 'dt', 'dt_api_stall', 'dt_res', { x: 0, y: 590 });

  const SUPREME_OPTS = [
    { label: 'Linh Thú Thần Thoại', description: 'Nhận ngẫu nhiên 1 Linh Thú Thần Thoại', emoji_id: '1573966009755242610', value: 'pet' },
    { label: 'Vũ Khí Thần Thoại', description: 'Nhận ngẫu nhiên 1 Vũ Khí Thần Thoại', emoji_id: '1573966009755242610', value: 'weapon' },
    { label: 'Bảo Ngọc Thần Thoại', description: 'Nhận ngẫu nhiên 1 Bảo Ngọc Thần Thoại', emoji_id: '1573966009755242610', value: 'gem' },
    { label: 'Chiến Hồn Thần Thoại', description: 'Nhận ngẫu nhiên 1 Chiến Hồn Thần Thoại', emoji_id: '1573966009755242610', value: 'soul' },
    { label: 'Linh Vực Thần Thoại', description: 'Nhận ngẫu nhiên 1 Linh Vực Thần Thoại', emoji_id: '1573966009755242610', value: 'domain' },
    { label: 'Thần Thức Thần Thoại', description: 'Nhận ngẫu nhiên 1 Thần Thức Thần Thoại', emoji_id: '1573966009755242610', value: 'sense' },
    { label: 'Thần Cảnh Thần Thoại', description: 'Nhận ngẫu nhiên 1 Thần Cảnh Thần Thoại', emoji_id: '1573966009755242610', value: 'realm' },
  ];

  // L0 initial stall message
  gb._addNode(
    createEmbedMsgNode(
      'dt_stall_L0',
      {
        title: '{dt_res.response.title}',
        description: '{dt_res.response.description}',
        color: '#a855f7',
        imageUrl: '{dt_res.response.image_url}',
        messageType: 'advanced',
        target: { reply: true },
        editId: 'dt_stall_msg',
      },
      { x: 0, y: 780 },
    ),
  );
  gb.link(dtOk, 'dt_stall_L0');

  let stallMsgIdsAtLayer = ['dt_stall_L0'];
  let selSeq = 0;

  for (let k = 0; k < stallLayers; k += 1) {
    const nextK = k + 1;
    const isNextActive = nextK < stallLayers;
    const baseY = 980 + k * 780;

    const slotVar = `dt_slot_L${k}`;
    const supCatVar = `dt_sup_cat_L${k}`;
    const setSlIds = [1, 2, 3].map((sl) => `set_dt_sl${sl}_L${k}`);
    for (let sl = 1; sl <= 3; sl += 1) {
      gb.act(
        setSlIds[sl - 1],
        'set_unique_variable',
        { reference: slotVar, value: String(sl), success_handles: false },
        { x: -540 + (sl - 1) * 180, y: baseY + 140 },
      );
    }

    const apiPrevId = `dt_api_prev_L${k}`;
    const resPrev = `dt_pr_L${k}`;
    const msgPrevId = `dt_prev_L${k}`;
    gb._addNode(
      createApiNode(
        apiPrevId,
        resPrev,
        'POST',
        `${BACKEND_BASE}/api/stones/preview`,
        `{"userId":"{user_id}","tier":"{dt_res.response.tier_key}","slotIndex":"{${slotVar}}","username":"{user_displayName}","avatarUrl":"{user_icon}"}`,
        { x: -360, y: baseY + 280 },
      ),
    );
    for (const sId of setSlIds) gb.link(sId, apiPrevId);

    gb._addNode(
      createEmbedMsgNode(
        msgPrevId,
        {
          title: `{${resPrev}.response.title}`,
          description: `{${resPrev}.response.description}`,
          color: '#ec4899',
          imageUrl: `{${resPrev}.response.image_url}`,
          messageType: 'advanced',
          target: { editId: 'dt_stall_msg' },
          action_id: 'dt_stall_L0',
        },
        { x: -360, y: baseY + 420 },
      ),
    );
    gb.link(apiPrevId, msgPrevId);

    // Shared Layer-k Transition APIs: Cut, Back, Reroll, ClaimSupreme
    const apiCutId = `dt_api_cut_L${k}`;
    const resCut = `dt_ct_L${k}`;
    const apiBackId = `dt_api_back_L${k}`;
    const resBack = `dt_bk_L${k}`;
    const apiRrId = `dt_api_rr_L${k}`;
    const resRr = `dt_rr_L${k}`;
    const apiSupId = `dt_api_sup_L${k}`;
    const resSup = `dt_sp_L${k}`;

    gb._addNode(
      createApiNode(
        apiCutId,
        resCut,
        'POST',
        `${BACKEND_BASE}/api/stones/cut`,
        `{"userId":"{user_id}","tier":"{dt_res.response.tier_key}","slotIndex":"{${resPrev}.response.slot}","username":"{user_displayName}","avatarUrl":"{user_icon}"}`,
        { x: -720, y: baseY + 580 },
      ),
    );
    gb._addNode(
      createApiNode(
        apiBackId,
        resBack,
        'GET',
        `${BACKEND_BASE}/api/stones/stall/{user_id}?tier={dt_res.response.tier_key}&username={encode_text[{user_displayName}]}&avatar={encode_text[{user_icon}]}`,
        '',
        { x: -240, y: baseY + 580 },
      ),
    );
    gb._addNode(
      createApiNode(
        apiRrId,
        resRr,
        'POST',
        `${BACKEND_BASE}/api/stones/reroll`,
        '{"userId":"{user_id}","tier":"{dt_res.response.tier_key}","username":"{user_displayName}","avatarUrl":"{user_icon}"}',
        { x: 240, y: baseY + 580 },
      ),
    );
    gb._addNode(
      createApiNode(
        apiSupId,
        resSup,
        'POST',
        `${BACKEND_BASE}/api/stones/claim-supreme`,
        `{"userId":"{user_id}","category":"{${supCatVar}}","username":"{user_displayName}","avatarUrl":"{user_icon}"}`,
        { x: 720, y: baseY + 580 },
      ),
    );

    // Attach [Soi Đá #1][Soi Đá #2][Soi Đá #3][Đổi Lô Mới] + sel_dt_sup_* to ALL stall messages at Layer k (converging into Layer k APIs!)
    stallMsgIdsAtLayer.forEach((parentId, pIdx) => {
      const px = (pIdx - (stallMsgIdsAtLayer.length - 1) / 2) * 480;
      for (let sl = 1; sl <= 3; sl += 1) {
        const bSoi = `btn_dt_p${sl}_L${k}_${pIdx}`;
        gb._addNode(
          createButtonNode(
            bSoi,
            {
              label: `Soi Đá #${sl}`,
              style: 'PRIMARY',
              emoji_id: '1573411526335926476',
              row: '1',
              weight: String(sl),
              showReplies: 'hide',
              who_can_press: 'user',
            },
            emojiMap,
            { x: px + (sl - 2) * 110, y: baseY },
          ),
        );
        gb._addEdge(makeComponentEdge(parentId, bSoi));
        gb.link(bSoi, setSlIds[sl - 1]);
      }

      const bRr = `btn_dt_rr_L${k}_${pIdx}`;
      gb._addNode(
        createButtonNode(
          bRr,
          {
            label: 'Đổi Lô Mới',
            style: 'SECONDARY',
            emoji_id: '1574471918562844832',
            row: '1',
            weight: '4',
            showReplies: 'hide',
            who_can_press: 'user',
          },
          emojiMap,
          { x: px + 220, y: baseY },
        ),
      );
      gb._addEdge(makeComponentEdge(parentId, bRr));
      gb.link(bRr, apiRrId);

      selSeq += 1;
      const selId = `sel_dt_sup_L${k}_${pIdx}`;
      const pickVar = `picked_dt_sup_${selSeq}`;
      const setSupId = `set_dt_sup_L${k}_${pIdx}`;
      gb._addNode(
        createSelectMenuNode(
          selId,
          {
            placeholder: 'Mở Hộp Thần Thoại Cực Phẩm (Chọn 1 trong 7 nhóm Thần Thoại)...',
            customVariableName: pickVar,
            basic_options: SUPREME_OPTS,
            row: '2',
            weight: '1',
            showReplies: 'hide',
            who_can_press: 'user',
          },
          { x: px + 340, y: baseY },
        ),
      );
      gb._addEdge(makeComponentEdge(parentId, selId));
      gb.act(setSupId, 'set_unique_variable', { reference: supCatVar, value: `{${pickVar}}`, success_handles: false }, { x: px + 340, y: baseY + 140 });
      gb.link(selId, setSupId);
      gb.link(setSupId, apiSupId);
    });

    // Controls on Preview screen dt_prev_L{k}: [Thiết Thạch] [Quay Lại Sạp Đá] [Đổi Lô Mới] + sel_dt_sup_prev_L{k}
    const bCut = `btn_dt_cut_L${k}`;
    gb._addNode(
      createButtonNode(
        bCut,
        { label: 'Thiết Thạch', style: 'SUCCESS', emoji_id: '1573411649543737426', row: '1', weight: '1', showReplies: 'hide', who_can_press: 'user' },
        emojiMap,
        { x: -640, y: baseY + 490 },
      ),
    );
    gb._addEdge(makeComponentEdge(msgPrevId, bCut));
    gb.link(bCut, apiCutId);

    const bBack = `btn_dt_back_L${k}`;
    gb._addNode(
      createButtonNode(
        bBack,
        { label: 'Quay Lại Sạp Đá', style: 'PRIMARY', emoji_id: '1573411526335926476', row: '1', weight: '2', showReplies: 'hide', who_can_press: 'user' },
        emojiMap,
        { x: -420, y: baseY + 490 },
      ),
    );
    gb._addEdge(makeComponentEdge(msgPrevId, bBack));
    gb.link(bBack, apiBackId);

    const bPrRr = `btn_dt_prr_L${k}`;
    gb._addNode(
      createButtonNode(
        bPrRr,
        { label: 'Đổi Lô Mới', style: 'SECONDARY', emoji_id: '1574471918562844832', row: '1', weight: '3', showReplies: 'hide', who_can_press: 'user' },
        emojiMap,
        { x: -200, y: baseY + 490 },
      ),
    );
    gb._addEdge(makeComponentEdge(msgPrevId, bPrRr));
    gb.link(bPrRr, apiRrId);

    selSeq += 1;
    const selPrId = `sel_dt_sup_prev_L${k}`;
    const pickPrVar = `picked_dt_sup_${selSeq}`;
    const setPrSupId = `set_dt_sup_prev_L${k}`;
    gb._addNode(
      createSelectMenuNode(
        selPrId,
        {
          placeholder: 'Mở Hộp Thần Thoại Cực Phẩm (Chọn 1 trong 7 nhóm Thần Thoại)...',
          customVariableName: pickPrVar,
          basic_options: SUPREME_OPTS,
          row: '2',
          weight: '1',
          showReplies: 'hide',
          who_can_press: 'user',
        },
        { x: 40, y: baseY + 490 },
      ),
    );
    gb._addEdge(makeComponentEdge(msgPrevId, selPrId));
    gb.act(setPrSupId, 'set_unique_variable', { reference: supCatVar, value: `{${pickPrVar}}`, success_handles: false }, { x: 40, y: baseY + 560 });
    gb.link(selPrId, setPrSupId);
    gb.link(setPrSupId, apiSupId);

    // Emit Layer-(k+1) Stall/Result messages (with full controls if nextK < stallLayers!)
    const nextSpecs = [
      { id: `dt_cut_L${nextK}`, api: apiCutId, rv: resCut, color: '#10b981', x: -720 },
      { id: `dt_back_L${nextK}`, api: apiBackId, rv: resBack, color: '#a855f7', x: -240 },
      { id: `dt_rr_L${nextK}`, api: apiRrId, rv: resRr, color: '#a855f7', x: 240 },
      { id: `dt_sup_L${nextK}`, api: apiSupId, rv: resSup, color: '#f59e0b', x: 720 },
    ];
    for (const ns of nextSpecs) {
      gb._addNode(
        createEmbedMsgNode(
          ns.id,
          {
            title: `{${ns.rv}.response.title}`,
            description: `{${ns.rv}.response.description}`,
            color: ns.color,
            imageUrl: `{${ns.rv}.response.image_url}`,
            messageType: isNextActive ? 'advanced' : 'basic',
            target: { editId: 'dt_stall_msg' },
            action_id: 'dt_stall_L0',
          },
          { x: ns.x, y: baseY + 720 },
        ),
      );
      gb.link(ns.api, ns.id);
    }
    stallMsgIdsAtLayer = nextSpecs.map((ns) => ns.id);
  }

  return gb.elements();
}

function patchShard5MiscCommands(cmdName, rawElements, emojiMap) {
  let els = cloneJson(rawElements);

  if (cmdName === 'bet') {
    const { byId } = splitElements(els);
    const root = byId.get('root');
    if (root?.data) {
      root.data.description =
        'Đấu Trường Cá Cược Huyền Vũ (/bet) — Cược Bot 3p/phiên & Đổi Chip 1:1';
    }
    const betShopOpts10 = [
      { label: 'Thẻ Thiện Cảm Linh Thú (3500 Chip)', description: '+250đ Thiện Cảm không trần ngày (1/ngày)', emoji_id: '1576786991264309278', value: 'pet_bond_card' },
      { label: 'Tinh Thạch Nâng Sao (100 Chip)', description: 'Đổi ngang giá Shop LT (100 LT = 100 Chip) • 5/ngày', emoji_id: '1573411662789091480', value: 'pet_star_stone' },
      { label: 'Đá Khắc Ấn (150 Chip)', description: 'Đổi ngang giá Shop LT (150 LT = 150 Chip) • 5/ngày', emoji_id: '1573719323610980423', value: 'enchant_stone' },
      { label: 'Vé Rèn Pháp Bảo (80 Chip)', description: 'Đổi ngang giá Shop LT (80 LT = 80 Chip) • 5/ngày', emoji_id: '1573411690815430740', value: 'gacha_ticket_equip' },
      { label: 'Vé Triệu Hồi Linh Thú (80 Chip)', description: 'Đổi ngang giá Shop LT (80 LT = 80 Chip) • 5/ngày', emoji_id: '1573411705046695951', value: 'gacha_ticket_pet' },
      { label: 'Vé Khai Mở Linh Vực (90 Chip)', description: 'Đổi ngang giá Shop LT (90 LT = 90 Chip) • 5/ngày', emoji_id: '1574471799570309180', value: 'gacha_ticket_domain' },
      { label: 'Thẻ Reset Lượt Đi Tháp (200 Chip)', description: 'Đổi ngang giá Shop LT (200 LT = 200 Chip) • 2/ngày', emoji_id: '1573660276778078208', value: 'tower_reset_card' },
      { label: 'Hộ Mệnh Linh Đan (180 Chip)', description: 'Đổi ngang giá Shop LT (180 LT = 180 Chip) • 5/ngày', emoji_id: '1578596194597339146', value: 'food_survival_pill' },
      { label: 'Tụ Bảo Tiên Trà (220 Chip)', description: 'Đổi ngang giá Shop LT (220 LT = 220 Chip) • 5/ngày', emoji_id: '1578596218722975825', value: 'food_yield_tea' },
      { label: 'Ngự Phong Tốc Quả (250 Chip)', description: 'Đổi ngang giá Shop LT (250 LT = 250 Chip) • 5/ngày', emoji_id: '1578596242202693692', value: 'food_speed_fruit' },
    ];
    const selShop = byId.get('bet_shop_sel');
    if (selShop?.data?.data) {
      selShop.data.data.placeholder = 'Quầy Đổi Chip (1:1 & Thẻ Thiện Cảm)';
      selShop.data.data.basic_options = cloneJson(betShopOpts10);
      selShop.data.data.who_can_press = 'user';
      selShop.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
    }
    const hubMsg = byId.get('bet_hub_msg');
    const v2Sel = hubMsg?.data?.data?.componentsV2Data?.components?.find((c) => c.id === 'comp_v19_sel_28');
    if (v2Sel?.data?.data) {
      v2Sel.data.data.placeholder = 'Quầy Đổi Chip (1:1 & Thẻ Thiện Cảm)';
      v2Sel.data.data.basic_options = cloneJson(betShopOpts10);
      v2Sel.data.data.who_can_press = 'user';
      v2Sel.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
    }

    els = insertSuccessColorBranch(els, {
      msgNodeId: 'bet_shop_msg',
      resVar: 'bet_shop_res',
      okColor: '#10b981',
      errColor: '#ef4444',
      ephemeralErr: true,
    });
    return els;
  }

  if (cmdName === 'gieoque') {
    const { nodes, edges, byId } = splitElements(els);
    for (const bId of ['gq_btn_ack', 'btn_gq_reroll']) {
      const b = byId.get(bId);
      if (b?.data?.data) {
        b.data.data.who_can_press = 'user';
        b.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
      }
    }
    const rrErr = byId.get('gq_msg_reroll_err');
    if (rrErr?.data?.data) {
      rrErr.data.data.ephemeral = true;
      rrErr.data.data.message_hidden = true;
      rrErr.data.data.stay_hidden = true;
      rrErr.data.data.target = { reply: true };
      delete rrErr.data.data.action_id;
      delete rrErr.data.data.editId;
      if (rrErr.data.data.message?.embeds?.[0]) {
        rrErr.data.data.message.embeds[0].image = { url: '' };
      }
    }

    // Insert gq_draw_has_img ^https:// guard before gq_draw_msg_clean
    const cleanMsg = byId.get('gq_draw_msg_clean');
    if (cleanMsg && byId.has('gq_can_reroll_no') && !byId.has('gq_draw_has_img')) {
      const pos = cleanMsg.position || { x: 240, y: 1200 };
      const cmpImg = createComparisonCondBundle(
        'gq_draw_has_img',
        '{gq_res.response.image_url}',
        '^https://',
        'matches_pattern',
        { x: pos.x, y: pos.y - 120 },
      );
      const drawErr = createEmbedMsgNode(
        'gq_draw_err_msg',
        {
          title: '{gq_res.response.title}',
          description: '{gq_res.response.description}',
          color: '#f43f5e',
          imageUrl: '',
          target: { editId: 'gq_shake_msg' },
          action_id: 'gq_shake_msg',
        },
        { x: pos.x + 260, y: pos.y },
      );
      const eIdx = edges.findIndex((e) => e.source === 'gq_can_reroll_no' && e.target === 'gq_draw_msg_clean');
      if (eIdx >= 0) edges.splice(eIdx, 1);

      nodes.push(...cmpImg.nodes, drawErr);
      edges.push(makeEdge('gq_can_reroll_no', cmpImg.condId));
      edges.push(...cmpImg.edges);
      edges.push(makeEdge(cmpImg.yesId, 'gq_draw_msg_clean'));
      edges.push(makeEdge(cmpImg.noId, drawErr.id));
    }
    return [...nodes, ...edges];
  }

  if (cmdName === 'coinflip' || cmdName === 'slots') {
    const { nodes } = splitElements(els);
    for (const n of nodes) {
      if (n.type === 'advMessageButton' && n.data?.data?.style !== 'LINK') {
        n.data.data.who_can_press = 'user';
        n.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
      }
    }
    return els;
  }

  if (cmdName === 'updates') {
    // Remove redundant Page 1 button chain (upds_msg_0 is already Page 1!)
    els = removeNodesAndIncidentEdges(els, new Set(['btn_upds_p1', 'upds_p1_api', 'upds_p1_msg']));
    const { byId } = splitElements(els);

    const msg0 = byId.get('upds_msg_0');
    if (msg0?.data?.data) delete msg0.data.data.editId;

    const bP2 = byId.get('btn_upds_p2');
    if (bP2?.data?.data) {
      bP2.data.data.weight = '2';
      bP2.data.data.showReplies = 'show';
      bP2.data.data.who_can_press = 'user';
      bP2.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
    }
    const bWiki = byId.get('upds_btn_wiki_0');
    if (bWiki?.data?.data) bWiki.data.data.weight = '3';

    for (const ephMsgId of ['upds_p2_msg', 'upds_hist_msg']) {
      const m = byId.get(ephMsgId);
      if (m?.data?.data) {
        m.data.data.ephemeral = true;
        m.data.data.message_hidden = true;
        m.data.data.stay_hidden = true;
        m.data.data.target = { reply: true };
        delete m.data.data.action_id;
        delete m.data.data.editId;
      }
    }

    const selVer = byId.get('sel_upds_ver');
    if (selVer?.data?.data) {
      selVer.data.data.showReplies = 'show';
      selVer.data.data.who_can_press = 'user';
      selVer.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
      selVer.data.data.basic_options = [
        { label: 'Phiên bản v2.2 (Mới nhất • +1.500 LT)', description: 'Giải Đấu /tournament 30 Ải, /cauca 40 Cá, Tháp F1000, Tam Thú F300 & Wiki /me', emoji_id: '1578394971189416088', value: '2.2' },
        { label: 'Phiên bản v2.1 (+1.500 LT)', description: '/tienhoa & /quanli Việt hóa, Bảo Dưỡng Quán, /testbuild, /autoroll & Wiki', emoji_id: '1575771303389036625', value: '2.1' },
        { label: 'Phiên bản v2.0 (Đại Cập Nhật)', description: 'Khai Nguyên Hồn Nguyên, Phố Thương Mại /quanli 12 Quán & Vũ Khí Chân Thần', emoji_id: '1573411526335926476', value: '2.0' },
        { label: 'Phiên bản v1.9 (+1.500 LT)', description: 'Cá Cược /bet, Bí Cảnh /dungeon 12 Tầng, /use, /autofarm & Tay Hắc Ám', emoji_id: '1576787028257800384', value: '1.9' },
        { label: 'Phiên bản v1.8 (+1.500 LT)', description: 'Thiện Cảm /pet + AI Chat, Tự Thu Farm, 41 Viền Chân Thần & /upgrade', emoji_id: '1576226731503788173', value: '1.8' },
        { label: 'Phiên bản v1.7.1 (+800 LT)', description: '/linhmach 4 mỏ SS..SSS+, /daily x2, /thuongtra & /thaplinhhuong', emoji_id: '1576442618731036803', value: '1.7.1' },
        { label: 'Phiên bản v1.7 (Đại Cập Nhật)', description: 'Tiến Hóa Chân Thần (/tienhoa), +260 món & /shop_dacbiet Chủ Nhật', emoji_id: '1573411778912718890', value: '1.7' },
        { label: 'Phiên bản v1.6.1 (+1.500 LT)', description: 'Lò Luyện Đan /luyendan 6 mẻ/ngày, /farm 8 ô & /inv 3 Loadouts', emoji_id: '1573410888583483463', value: '1.6.1' },
        { label: 'Phiên bản v1.6 (+1.000 LT)', description: 'Đổ Thạch (/dothach), Gieo Quẻ (/gieoque), Luck Potion & /nhiemvu', emoji_id: '1573411649543737426', value: '1.6' },
        { label: 'Phiên bản v1.5.2 (+500 LT)', description: 'Chuẩn hóa thuật ngữ chiến đấu, /wiki Linh Vực & /farm DM', emoji_id: '1573412689303314533', value: '1.5.2' },
        { label: 'Phiên bản v1.5.1 (Hotfix • +1.000 LT)', description: 'Sửa lỗi lưu Role Gacha, phân trang kho đồ & đền bù +1.000 LT', emoji_id: '1573412120282931240', value: '1.5.1' },
        { label: 'Phiên bản v1.5 (Big Update)', description: 'Cân bằng PvE, +550% Pet, Khắc Ấn D->S, Buff SET & Pity 350', emoji_id: '1573411649543737426', value: '1.5' },
        { label: 'Phiên bản v1.4.7 (+800 LT)', description: '/autosell, Tháp 500 tầng, Web Battle Logs & cân bằng', emoji_id: '1573411940477444217', value: '1.4.7' },
        { label: 'Phiên bản v1.4.5 (Thống Kê /exp)', description: 'Lệnh /exp Boost Chat/Voice, Gradient Role & hoàn thiện hệ thống', emoji_id: '1573411071472046172', value: '1.4.5' },
        { label: 'Phiên bản v1.4 (+800 LT)', description: 'Đạo Áp, Shop Ngày, Chiếm Đoạt Linh Mạch & /explorer 12 Map', emoji_id: '1573410846204231820', value: '1.4' },
        { label: 'Phiên bản v1.3.1 (Sơ Đồ Ngũ Vực)', description: 'Hiển thị Linh Vực trên /profile & /battle, sơ đồ Ngũ Vực', emoji_id: '1573411526335926476', value: '1.3.1' },
        { label: 'Phiên bản v1.3 (+800 LT)', description: 'Linh Vực, 50 Pet, 100 Pháp Bảo, Nông Trại /farm & /exchange', emoji_id: '1573411676336820294', value: '1.3' },
        { label: 'Phiên bản v1.2 (+800 LT)', description: 'Khắc Ấn D->S, 6 Việc Làm /job, Tháp Thí Luyện & Túi Đồ /inv', emoji_id: '1573411649543737426', value: '1.2' },
        { label: 'Phiên bản v1.1 (+800 LT)', description: 'Kích hoạt HAX Engine, PvE Tự Do, /info, /phapbao & /linhthu', emoji_id: '1573412689303314533', value: '1.1' },
      ];
    }
    return els;
  }

  if (cmdName === 'wiki') {
    const { nodes, edges, byId } = splitElements(els);
    const portalMsg = byId.get('wiki_portal_msg');
    if (portalMsg?.data?.data?.message?.embeds?.[0]) {
      const emb = portalMsg.data.data.message.embeds[0];
      if (!String(emb.description || '').includes('/cauca/')) {
        emb.description = [
          String(emb.description || '').trim(),
          '• <:rod_t1_thanh_truc:1578394370816614421> **Ngư Phổ `/cauca`:** `https://wiki.thodong.com/cauca/` *(7 Ngư Trường, 40 loài Linh Ngư, Tiên Trù & Thủy Cung)*',
          '• <a:su_realm_star:1573411526335926476> **Tiên Phủ `/me`:** `https://wiki.thodong.com/me/` *(Hồ sơ, kho đồ & tiến độ Đồ Giám cá nhân)*',
        ].join('\n');
      }
    }
    if (!byId.has('wk_b_cauca')) {
      const bCauca = createButtonNode(
        'wk_b_cauca',
        {
          label: 'Ngư Phổ /cauca',
          style: 'LINK',
          emoji_id: '1578394370816614421',
          row: '2',
          weight: '3',
          URL: 'https://wiki.thodong.com/cauca/',
        },
        emojiMap,
        { x: 980, y: 380 },
      );
      const bMe = createButtonNode(
        'wk_b_me',
        {
          label: 'Tiên Phủ /me',
          style: 'LINK',
          emoji_id: '1573411526335926476',
          row: '2',
          weight: '4',
          URL: 'https://wiki.thodong.com/me/',
        },
        emojiMap,
        { x: 1160, y: 380 },
      );
      nodes.push(bCauca, bMe);
      edges.push(makeComponentEdge('wiki_portal_msg', bCauca.id));
      edges.push(makeComponentEdge('wiki_portal_msg', bMe.id));
    }
    return [...nodes, ...edges];
  }

  return els;
}

// ============================================================================
// GLOBAL RPG SWEEPS & CANONICAL NORMALIZER (Across ALL 58 Commands)
// ============================================================================
function applyGlobalRpgSweeps(cmdName, rawElements, emojiMap) {
  // 1. Remap all 7 deleted App Emojis everywhere + rewrite legacy onrender.com URLs + strip Unicode pictographs
  let els = walkStringsDeep(cloneJson(rawElements), (str) => {
    let s = str.replace(/https?:\/\/sumi-profile-backend\.onrender\.com/gi, BACKEND_BASE);

    // Replace inline <a?:name:oldId> with canonical <a?:name:newId>
    s = s.replace(/<a?:([A-Za-z0-9_]+):(\d+)>/g, (full, rawName, rawId) => {
      const targetId = DELETED_EMOJI_REMAP[rawId] || rawId;
      const meta = emojiMap.get(targetId);
      if (!meta) return full;
      return meta.animated ? `<a:${meta.name}:${meta.id}>` : `<:${meta.name}:${meta.id}>`;
    });

    // Replace exact bare snowflake string if it matches one of the 7 deleted emoji IDs
    if (DELETED_EMOJI_REMAP[s]) {
      s = DELETED_EMOJI_REMAP[s];
    }

    // Strip any stray Unicode pictographs or variation selectors
    if (/[\p{Extended_Pictographic}\uFE0F]/u.test(s)) {
      const mapUni = {
        '⚠️': '<:ui_warn:1574471892511891537>',
        '⚠': '<:ui_warn:1574471892511891537>',
        '❌': '<:ui_cross:1574471907544404068>',
        '✅': '<:ui_check:1574471880558252093>',
        '✨': '<a:su_sparkle:1573411649543737426>',
      };
      for (const [k, v] of Object.entries(mapUni)) {
        if (emojiMap.has((v.match(/:(\d+)>/) || [])[1])) {
          s = s.split(k).join(v);
        }
      }
      s = s.replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '').replace(/[ ]{2,}/g, ' ').trim();
    }
    return s;
  });

  // 2. Attach silent err_wait fallback (V2 on dungeon/bet/linhthu, V1 Embed on the other 54!)
  els = attachErrWaitFallbackIfSilent(els).elements;

  // 3. Hydrate canonical node_options & ensure validated: true
  els = hydrateCanonicalNodeOptions(els);

  const { nodes, edges, byId } = splitElements(els);

  // Build map of outgoing edges for gate-button detection
  const outBySource = new Map();
  for (const e of edges) {
    if (!outBySource.has(e.source)) outBySource.set(e.source, []);
    outBySource.get(e.source).push(e);
  }

  // 4. Standardize all Update Gate buttons & done titles + populate canonical emoji objects on ALL buttons!
  for (const n of nodes) {
    const d = n.data?.data;
    if (!d) continue;

    // Ensure validated: true on all applicable nodes
    if (
      n.type === 'option' ||
      n.type === 'action' ||
      n.type === 'condition' ||
      n.type === 'advMessageButton' ||
      n.type === 'advMessageSelectMenu' ||
      (n.type === 'conditionChild' && d.type !== 'else')
    ) {
      d.validated = true;
    }
    if (n.type === 'root' && n.data?.data) {
      n.data.data.validated = true;
    }

    // Populate canonical emoji: { id, name, animated } + emoji_id on every button
    if (n.type === 'advMessageButton') {
      const rawEid = String(d.emoji_id || d.emoji?.id || '').trim();
      const mappedEid = DELETED_EMOJI_REMAP[rawEid] || rawEid;
      if (mappedEid && emojiMap.has(mappedEid)) {
        const meta = emojiMap.get(mappedEid);
        d.emoji_id = meta.id;
        d.emoji = { id: meta.id, name: meta.name, animated: Boolean(meta.animated) };
      }

      // Detect Update Gate buttons (*_gate_btn / *_btn_ack / *_ack_btn, excluding /updates claim button)
      const isGateBtn =
        n.id !== 'btn_upds_claim_1' &&
        (/_gate_btn$/.test(n.id) || /_btn_ack$/.test(n.id) || /_ack_btn$/.test(n.id));
      if (isGateBtn) {
        d.label = UPDATE_GATE_BTN_LABEL_V22;
        d.showReplies = 'show';
        if (INVITEE_OR_PARTNER_GATE_BTNS.has(n.id)) {
          d.who_can_press = 'everyone';
          delete d.who_can_press_message;
        } else {
          d.who_can_press = 'user';
          d.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
        }
        // Also update its downstream /api/update/ack -> done_msg embed title!
        for (const oe of outBySource.get(n.id) || []) {
          const ackApi = byId.get(oe.target);
          if (
            ackApi?.data?.data?.type === 'api_action' &&
            String(ackApi.data.data.request_options?.url || '').includes('/api/update/ack')
          ) {
            for (const oe2 of outBySource.get(ackApi.id) || []) {
              const doneMsg = byId.get(oe2.target);
              if (doneMsg?.data?.data?.message?.embeds?.[0]) {
                doneMsg.data.data.message.embeds[0].title = UPDATE_GATE_DONE_TITLE_V22;
              }
            }
          }
        }
      }
    }

    if (n.type === 'action' && d.type === 'api_action' && d.request_options?.url) {
      d.request_options.url = encodeQueryUserParamsInUrl(d.request_options.url);
    }

    // Also sync V2 mirror buttons inside componentsV2Data.components
    if (n.type === 'action' && d.type === 'advanced_message' && d.useComponentsV2 && d.componentsV2Data?.components) {
      for (const comp of d.componentsV2Data.components) {
        if (comp.type === 'button' && comp.data?.data) {
          const cd = comp.data.data;
          const rawEid = String(cd.emoji_id || cd.emoji?.id || '').trim();
          const mappedEid = DELETED_EMOJI_REMAP[rawEid] || rawEid;
          if (mappedEid && emojiMap.has(mappedEid)) {
            const meta = emojiMap.get(mappedEid);
            cd.emoji_id = meta.id;
            cd.emoji = { id: meta.id, name: meta.name, animated: Boolean(meta.animated) };
          }
          if (comp.id === 'comp_v22_dg_gate_btn') {
            cd.label = UPDATE_GATE_BTN_LABEL_V22;
            cd.showReplies = 'show';
            cd.who_can_press = 'user';
            cd.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
          }
        }
      }
    }
  }

  // 5. Strict editId / action_id hygiene across all advanced_message nodes:
  //    - Reply anchors (target.reply === true): strip stray action_id; strip unused editId if 0 consumers target it!
  //    - Edit consumers (target.editId): strip duplicate self-editId; align action_id = anchorNode.id!
  const targetedEditIds = new Set();
  for (const n of nodes) {
    const d = n.data?.data;
    if (n.type === 'action' && d?.type === 'advanced_message' && d.target?.editId) {
      targetedEditIds.add(String(d.target.editId));
    }
  }

  const replyAnchorByEditId = new Map();
  for (const n of nodes) {
    const d = n.data?.data;
    if (n.type === 'action' && d?.type === 'advanced_message' && d.target?.reply) {
      delete d.action_id;
      if (d.editId) {
        if (!targetedEditIds.has(String(d.editId))) {
          delete d.editId;
        } else {
          replyAnchorByEditId.set(String(d.editId), n.id);
        }
      }
    }
  }

  for (const n of nodes) {
    const d = n.data?.data;
    if (n.type === 'action' && d?.type === 'advanced_message' && d.target?.editId) {
      delete d.editId;
      const anchorNodeId = replyAnchorByEditId.get(String(d.target.editId));
      if (anchorNodeId) {
        d.action_id = anchorNodeId;
      }
    }
    // Ensure parent messageType is 'advanced' if non-V2 message has attached components!
    if (n.type === 'action' && d?.type === 'advanced_message' && !d.useComponentsV2) {
      const hasComps = (outBySource.get(n.id) || []).some((e) => e.sourceHandle === 'components_source');
      if (hasComps) d.messageType = 'advanced';
    }
  }

  void cmdName;
  return [...nodes, ...edges];
}

// ============================================================================
// Master Command Dispatcher (All 58 RPG Commands)
// ============================================================================
export function transformRpgCommand(cmdName, rawElements, emojiMap) {
  let els = cloneJson(rawElements);

  switch (cmdName) {
    // --- Shard 1 (13) ---
    case 'shop':
      els = patchShopCommand(els, emojiMap);
      break;
    case 'shop_dacbiet':
      els = patchShopDacbietCommand(els);
      break;
    case 'roll':
      els = patchRollCommand(els, emojiMap);
      break;
    case 'autoroll':
      els = patchAutorollCommand(els, emojiMap);
      break;
    case 'inv':
      els = buildInvMultiParentDagCommand(emojiMap, 6);
      break;
    case 'autosell':
    case 'equip':
    case 'unequip':
    case 'dismantle':
    case 'enchant':
    case 'use':
    case 'doiqua':
    case 'exchange':
      els = patchShard1MiscCommands(cmdName, els, emojiMap);
      break;

    // --- Shard 2 (12) ---
    case 'upgrade':
      els = patchUpgradeCommand(els);
      break;
    case 'pet':
      els = patchPetCommand(els, emojiMap);
      break;
    case 'pet_role':
      els = patchPetRoleCommand(els);
      break;
    case 'linhthu':
    case 'phapbao':
    case 'linhvuc':
    case 'tienhoa':
    case 'frames':
    case 'buff':
    case 'roles':
    case 'exp':
    case 'tangqua':
      els = patchShard2MiscCommands(cmdName, els);
      break;

    // --- Shard 3 (10) ---
    case 'battle':
      els = patchBattleCommand(els);
      break;
    case 'nhiemvu':
      els = patchNhiemvuCommand(els);
      break;
    case 'dungeon':
      els = patchDungeonCommand(els);
      break;
    case 'linhmach':
      els = patchLinhmachCommand(els, emojiMap);
      break;
    case 'tournament':
    case 'testbuild':
      els = patchTournamentAndTestbuild(cmdName, els, emojiMap);
      break;
    case 'party':
      els = patchPartyCommand(els);
      break;
    case 'giatoc':
      els = patchGiatocCommand(els, emojiMap);
      break;
    case 'top':
    case 'rank':
      els = patchTopAndRankCommands(cmdName, els);
      break;

    // --- Shard 4 (12) ---
    case 'luyendan':
      els = buildLuyendanCompactHubCommand(emojiMap);
      break;
    case 'explorer':
      els = patchExplorerCommand(els, emojiMap);
      break;
    case 'cauca':
    case 'quanli':
      els = patchCaucaAndQuanliCommands(cmdName, els);
      break;
    case 'farm':
    case 'autofarm':
    case 'daily':
    case 'job':
    case 'marry':
    case 'divorce':
    case 'thuongtra':
    case 'thaplinhhuong':
      els = patchShard4MiscCommands(cmdName, els);
      break;

    // --- Shard 5 (11) ---
    case 'crash':
      els = buildCrashCommandPatched(emojiMap);
      break;
    case 'blackjack':
      els = buildBlackjackMultiParentDagCommand(emojiMap, 9);
      break;
    case 'dothach':
      els = buildDothachMultiParentDagCommand(emojiMap, 6);
      break;
    case 'bet':
    case 'coinflip':
    case 'slots':
    case 'gieoque':
    case 'updates':
    case 'wiki':
    case 'profile':
    case 'info':
      els = patchShard5MiscCommands(cmdName, els, emojiMap);
      break;

    default:
      throw new Error(`Unexpected command in RPG 58 dispatcher: ${cmdName}`);
  }

  return hydrateCanonicalNodeOptions(applyGlobalRpgSweeps(cmdName, els, emojiMap));
}

// ============================================================================
// Exhaustive Offline Verification Gate (0 Errors Required Across All 58 Cmds)
// ============================================================================
function assertAcyclicDag(elements) {
  const adj = new Map();
  const nodeIds = [];
  for (const el of elements) {
    if (el.source && el.target) {
      if (!adj.has(el.source)) adj.set(el.source, []);
      adj.get(el.source).push(el.target);
    } else {
      nodeIds.push(el.id);
    }
  }
  const color = new Map(); // 0/undef = unvisited, 1 = visiting, 2 = done
  const cycleErrs = [];
  const dfs = (u, stack) => {
    color.set(u, 1);
    for (const v of adj.get(u) || []) {
      const c = color.get(v) || 0;
      if (c === 1) {
        cycleErrs.push(`Directed cycle detected: ${[...stack, v].join(' -> ')}`);
        return;
      }
      if (c === 0) dfs(v, [...stack, v]);
    }
    color.set(u, 2);
  };
  for (const id of nodeIds) {
    if (!color.get(id)) dfs(id, [id]);
  }
  return cycleErrs;
}

export function verifySingleRpgCommand(cmdName, elements, emojiMap) {
  const errors = [];
  const deletedSet = new Set(Object.keys(DELETED_EMOJI_REMAP));

  // 1. validateGraph + DAG acyclicity
  for (const gErr of validateGraph(elements)) {
    errors.push(`validateGraph: ${gErr}`);
  }
  for (const cErr of assertAcyclicDag(elements)) {
    errors.push(cErr);
  }

  const { nodes, edges, byId } = splitElements(elements);
  const rawJson = JSON.stringify(elements);

  // 2. Zero legacy URLs, zero Unicode pictographs, zero :x: shortcodes, zero unresolved __* node_options
  if (/onrender\.com/i.test(rawJson)) {
    errors.push('Contains forbidden onrender.com URL');
  }
  const pictoMatches = [...new Set(rawJson.match(/\p{Extended_Pictographic}/gu) || [])];
  if (pictoMatches.length > 0) {
    errors.push(`Contains Unicode pictographs: ${pictoMatches.join(', ')}`);
  }
  if (/:x:/i.test(rawJson)) {
    errors.push('Contains raw :x: shortcode');
  }
  if (/__ACT_OPT__|__COND_OPT__|__OPT_TYPE__|__LIVE_ERR__/.test(rawJson)) {
    errors.push('Contains unresolved __* node_options placeholder');
  }

  // 3. Inline emoji verification (<a?:name:id>)
  for (const m of rawJson.matchAll(/<(a?):([A-Za-z0-9_]+):(\d+)>/g)) {
    const [, animFlag, , id] = m;
    if (deletedSet.has(id)) errors.push(`Contains deleted inline emoji ID ${id}`);
    const meta = emojiMap.get(id);
    if (!meta) {
      errors.push(`Unknown inline emoji ID ${id} (${m[0]})`);
    } else if (Boolean(animFlag === 'a') !== Boolean(meta.animated)) {
      errors.push(`Inline emoji animated prefix mismatch on ${m[0]} (expected animated=${meta.animated})`);
    }
  }

  // 4. Non-silent error_handler verification
  const errHandler = byId.get('error_handler');
  if (!errHandler) {
    errors.push('Missing error_handler node');
  } else {
    const ehOuts = edges.filter((e) => e.source === 'error_handler');
    if (ehOuts.length === 0) errors.push('error_handler has 0 outgoing edges');
    const errWait = byId.get('err_wait');
    if (errWait) {
      const ewOuts = edges.filter((e) => e.source === 'err_wait');
      if (ewOuts.length === 0) errors.push('Silent err_wait (0 outgoing edges)');
    }
  }

  // 5. Root description <= 100 chars & validated: true
  const root = byId.get('root');
  if (!root) {
    errors.push('Missing root node');
  } else {
    const desc = String(root.data?.description || '');
    if (desc.length === 0 || desc.length > 100) {
      errors.push(`root.data.description length ${desc.length} out of 1..100 ("${desc}")`);
    }
    if (root.data?.data?.validated !== true) {
      errors.push('root.data.data.validated !== true');
    }
  }

  // 6. Node-level checks: validated: true, regex safety, not_equal_to, modals <= 45, selects 1..25 unique, emojis, editId/action_id
  const apiNames = new Set();
  const selectVarNames = new Set();
  const replyAnchors = new Map();

  for (const n of nodes) {
    const d = n.data?.data;
    if (n.type !== 'root' && n.type !== 'error' && n.type !== 'loopChild') {
      const isElse = n.type === 'conditionChild' && d?.type === 'else';
      if (!isElse && d?.validated !== true) {
        errors.push(`Node ${n.id} (${n.type}) missing validated: true`);
      }
    }

    if (n.type === 'conditionChild' && d) {
      if (d.type === 'not_equal_to') {
        errors.push(`Branch ${n.id} uses forbidden not_equal_to`);
      }
      if (d.type === 'matches_pattern' || d.type === 'not_matches_pattern') {
        for (const rErr of validateRegexSafety(d.comparison_value)) {
          errors.push(`Branch ${n.id} regex error: ${rErr}`);
        }
      }
    }

    if (n.type === 'action' && d?.type === 'api_action') {
      const aName = String(d.name || '').trim();
      if (!aName) errors.push(`api_action ${n.id} has empty name`);
      else if (apiNames.has(aName)) errors.push(`Duplicate api_action name "${aName}" on ${n.id}`);
      else apiNames.add(aName);
    }

    if (n.type === 'action' && d?.type === 'modal') {
      const title = String(d.modal_settings?.title || '');
      if (title.length === 0 || title.length > 45) {
        errors.push(`Modal ${n.id} title length ${title.length} > 45 ("${title}")`);
      }
      for (const [idx, comp] of (d.modal_settings?.components || []).entries()) {
        const lbl = String(comp.label || '');
        if (lbl.length === 0 || lbl.length > 45) {
          errors.push(`Modal ${n.id} component[${idx}] label length ${lbl.length} > 45 ("${lbl}")`);
        }
      }
    }

    if (n.type === 'advMessageButton' && d) {
      const eid = String(d.emoji_id || '').trim();
      const objId = String(d.emoji?.id || '').trim();
      if (eid || objId) {
        if (!eid || !objId || eid !== objId) {
          errors.push(`Button ${n.id} emoji_id ("${eid}") != emoji.id ("${objId}")`);
        } else if (deletedSet.has(eid) || !emojiMap.has(eid)) {
          errors.push(`Button ${n.id} has unknown/deleted emoji ID "${eid}"`);
        } else {
          const meta = emojiMap.get(eid);
          if (Boolean(d.emoji?.animated) !== Boolean(meta.animated) || d.emoji?.name !== meta.name) {
            errors.push(`Button ${n.id} emoji metadata mismatch for ${eid}`);
          }
        }
      }
      if (d.style === 'LINK' && !String(d.URL || '').trim()) {
        errors.push(`LINK button ${n.id} missing uppercase URL`);
      }
    }

    if (n.type === 'advMessageSelectMenu' && d) {
      const vn = String(d.customVariableName || '').trim();
      if (!vn) errors.push(`Select menu ${n.id} missing customVariableName`);
      else if (selectVarNames.has(vn)) errors.push(`Duplicate select customVariableName "${vn}" on ${n.id}`);
      else selectVarNames.add(vn);

      const opts = d.basic_options || [];
      if (opts.length < 1 || opts.length > 25) {
        errors.push(`Select menu ${n.id} option count ${opts.length} out of 1..25`);
      }
      const seenVals = new Set();
      for (const [idx, opt] of opts.entries()) {
        const val = String(opt.value ?? '');
        const lbl = String(opt.label ?? '');
        if (!val || val.length > 100) errors.push(`Select ${n.id} opt[${idx}] invalid value length`);
        if (!lbl || lbl.length > 100) errors.push(`Select ${n.id} opt[${idx}] invalid label length`);
        if (seenVals.has(val)) errors.push(`Select ${n.id} duplicate option value "${val}"`);
        seenVals.add(val);
        const oeid = String(opt.emoji_id || '').trim();
        if (oeid && (deletedSet.has(oeid) || !emojiMap.has(oeid))) {
          errors.push(`Select ${n.id} opt[${idx}] unknown/deleted emoji_id "${oeid}"`);
        }
      }
    }

    if (n.type === 'action' && d?.type === 'advanced_message') {
      if (d.target?.reply && d.editId) {
        const k = String(d.editId);
        if (replyAnchors.has(k)) {
          errors.push(`Duplicate reply anchor editId="${k}" on ${replyAnchors.get(k)} and ${n.id}`);
        }
        replyAnchors.set(k, n.id);
      }
      if (!d.target?.reply && d.editId) {
        errors.push(`Edit consumer ${n.id} retains duplicate self-editId="${d.editId}"`);
      }
      const emb = d.message?.embeds?.[0];
      if (emb) {
        if (String(emb.title || '').length > 256) errors.push(`Node ${n.id} embed title > 256 chars`);
        if (String(emb.description || '').length > 4096) errors.push(`Node ${n.id} embed description > 4096 chars`);
        if (cmdName === 'shop' && /msg_shop_cons/.test(n.id) && String(emb.description || '').length >= 3850) {
          errors.push(`Shop consumables embed ${n.id} description ${emb.description.length} >= 3850`);
        }
      }
      if (d.useComponentsV2 && d.componentsV2Data?.components) {
        const v2Comps = d.componentsV2Data.components;
        if (v2Comps.length > 40) errors.push(`Node ${n.id} V2 components ${v2Comps.length} > 40`);
        const v2Rows = v2Comps.filter((c) => c.type === 'action_row');
        if (v2Rows.length > 5) errors.push(`Node ${n.id} V2 action_rows ${v2Rows.length} > 5`);
        for (const vc of v2Comps) {
          if (vc.type === 'select_menu' && vc.data?.data?.basic_options) {
            for (const o of vc.data.data.basic_options) {
              const oeid = String(o.emoji_id || '').trim();
              if (oeid && (deletedSet.has(oeid) || !emojiMap.has(oeid))) {
                errors.push(`V2 select ${vc.id} unknown/deleted emoji_id "${oeid}"`);
              }
            }
          }
          if (vc.type === 'button' && vc.data?.data) {
            const beid = String(vc.data.data.emoji_id || vc.data.data.emoji?.id || '').trim();
            if (beid && (deletedSet.has(beid) || !emojiMap.has(beid))) {
              errors.push(`V2 button ${vc.id} unknown/deleted emoji_id "${beid}"`);
            }
          }
        }
      }
    }
  }

  // 7. Verify edit consumers' target.editId + action_id & component edges / <= 5 ActionRows per message!
  const compsByMsg = new Map();
  for (const e of edges) {
    const tgt = byId.get(e.target);
    const src = byId.get(e.source);
    if (tgt && (tgt.type === 'advMessageButton' || tgt.type === 'advMessageSelectMenu')) {
      if (e.sourceHandle !== 'components_source' || e.type !== 'step') {
        errors.push(`Invalid edge ${e.id} into ${tgt.id}: sourceHandle="${e.sourceHandle}", type="${e.type}"`);
      }
      if (!src || src.type !== 'action' || src.data?.data?.type !== 'advanced_message') {
        errors.push(`Component ${tgt.id} attached to non-message node ${e.source}`);
      } else {
        if (!compsByMsg.has(src.id)) compsByMsg.set(src.id, []);
        compsByMsg.get(src.id).push(tgt);
      }
    }
  }

  for (const [msgId, comps] of compsByMsg.entries()) {
    const msgNode = byId.get(msgId);
    if (msgNode?.data?.data?.useComponentsV2) continue; // V2 rows checked via componentsV2Data above
    const rows = new Map();
    for (const c of comps) {
      const r = String(c.data?.data?.row || '1');
      if (!rows.has(r)) rows.set(r, []);
      rows.get(r).push(c);
    }
    if (rows.size > 5) {
      errors.push(`Message ${msgId} has ${rows.size} ActionRows (> 5)`);
    }
    for (const [r, list] of rows.entries()) {
      const selCount = list.filter((x) => x.type === 'advMessageSelectMenu').length;
      if (selCount > 1 || (selCount === 1 && list.length > 1)) {
        errors.push(`Message ${msgId} row ${r} mixes select menu with other components (${list.length})`);
      }
      if (selCount === 0 && list.length > 5) {
        errors.push(`Message ${msgId} row ${r} has ${list.length} buttons (> 5)`);
      }
    }
  }

  for (const n of nodes) {
    const d = n.data?.data;
    if (n.type === 'action' && d?.type === 'advanced_message' && d.target?.editId) {
      const key = String(d.target.editId);
      if (!replyAnchors.has(key)) {
        errors.push(`Consumer ${n.id} targets dangling editId="${key}"`);
      } else if (d.action_id !== replyAnchors.get(key)) {
        errors.push(`Consumer ${n.id} action_id="${d.action_id}" != anchor "${replyAnchors.get(key)}"`);
      }
    }
  }

  // 8. LZString Base64 roundtrip check
  const compressed = LZString.compressToBase64(rawJson);
  const decompressed = JSON.parse(LZString.decompressFromBase64(compressed));
  if (!Array.isArray(decompressed) || decompressed.length !== elements.length) {
    errors.push('LZString roundtrip element count mismatch');
  }

  return { ok: errors.length === 0, errors, compressed };
}

function runKeyDeliverableAssertions(byCmd) {
  const errs = [];
  const must = (cond, msg) => {
    if (!cond) errs.push(msg);
  };

  must(byCmd.size === 58, `Expected 58 RPG commands, got ${byCmd.size}`);
  must(byCmd.get('luyendan').elements.length < 90, `luyendan elements ${byCmd.get('luyendan').elements.length} >= 90`);
  must(
    byCmd.get('shop').elements.find((e) => e.id === 'sel_shop_cons')?.data?.data?.basic_options?.length === 17,
    'shop sel_shop_cons != 17 options',
  );
  must(
    byCmd.get('shop_dacbiet').elements.find((e) => e.id === 'sel_ss_buy')?.data?.data?.basic_options?.length === 15,
    'shop_dacbiet sel_ss_buy != 15 options',
  );
  must(
    byCmd.get('pet').elements.find((e) => e.id === 'sel_pet_gift')?.data?.data?.basic_options?.length === 7,
    'pet sel_pet_gift != 7 options',
  );
  must(
    byCmd.get('pet').elements.some((e) => e.id === 'btn_pet_soothe'),
    'pet missing btn_pet_soothe',
  );
  must(
    byCmd.get('pet').elements.find((e) => e.id === 'pet_chat_save_api')?.data?.data?.request_options?.rawBody?.includes('petParts'),
    'pet pet_chat_save_api missing petParts',
  );
  must(
    byCmd.get('pet').elements.find((e) => e.id === 'pet_chat_gemini_api')?.data?.data?.request_options?.url?.includes('key='),
    'pet pet_chat_gemini_api lost Gemini key',
  );
  must(
    byCmd.get('quanli').elements.find((e) => e.id === 'ql_sel_action')?.data?.data?.basic_options?.length === 13,
    'quanli ql_sel_action != 13 options',
  );
  must(
    byCmd.get('explorer').elements.find((e) => e.id === 'ex_sel_food')?.data?.data?.basic_options?.length === 5,
    'explorer ex_sel_food != 5 options',
  );
  must(
    byCmd.get('bet').elements.find((e) => e.id === 'bet_shop_sel')?.data?.data?.basic_options?.length === 10,
    'bet bet_shop_sel != 10 options',
  );
  must(
    byCmd.get('updates').elements.find((e) => e.id === 'sel_upds_ver')?.data?.data?.basic_options?.length === 19,
    'updates sel_upds_ver != 19 options',
  );
  must(
    byCmd.get('wiki').elements.some((e) => e.id === 'wk_b_cauca') &&
      byCmd.get('wiki').elements.some((e) => e.id === 'wk_b_me'),
    'wiki missing /cauca/ or /me/ LINK buttons',
  );
  must(
    byCmd.get('crash').elements.some((e) => e.id === 'cr_s6_cash_btn') &&
      byCmd.get('crash').elements.some((e) => e.id === 'cr_s6_step_btn'),
    'crash missing Step 6 buttons',
  );
  must(
    byCmd.get('dothach').elements.some((e) => e.id === 'dt_stall_L0') &&
      byCmd.get('dothach').elements.some((e) => e.id === 'dt_cut_L5'),
    'dothach missing L0..L5 DAG layers',
  );
  must(
    byCmd.get('blackjack').elements.some((e) => e.id === 'bj_hit_api_L9') &&
      !byCmd.get('blackjack').elements.some((e) => e.id === 'bj_btn_double_L1'),
    'blackjack 9-level Hit DAG / L0-only Double check failed',
  );
  for (const v2Cmd of ['dungeon', 'bet', 'linhthu']) {
    const fb = byCmd.get(v2Cmd).elements.find((e) => e.id === 'err_fallback_msg');
    must(fb?.data?.data?.useComponentsV2 === true, `${v2Cmd} err_fallback_msg must use Components V2`);
  }
  return errs;
}

function main() {
  const verifyMode = process.argv.includes('--verify') || process.argv.length >= 2;
  const dump = JSON.parse(fs.readFileSync(LIVE_DUMP_PATH, 'utf8'));
  const pre = JSON.parse(fs.readFileSync(PRE_BACKUP_PATH, 'utf8'));

  const emojiMap = new Map();
  for (const e of [...(dump.appEmojis || []), ...(dump.guildEmojis || [])]) {
    emojiMap.set(String(e.id), {
      id: String(e.id),
      name: String(e.name),
      animated: Boolean(e.animated),
    });
  }

  const preByName = new Map((pre.slash || []).map((s) => [s.name, s]));
  const rpgSourceCmds = (dump.slash || []).filter((s) => {
    const p = preByName.get(s.name);
    return s.groupId === RPG_GROUP_ID && p?.enabled === true && !NON_RPG_IN_GROUP.has(s.name);
  });

  if (rpgSourceCmds.length !== 58) {
    throw new Error(`Expected exactly 58 enabled RPG slash commands, found ${rpgSourceCmds.length}`);
  }

  const results = [];
  const byCmd = new Map();
  const allErrors = [];
  let totalBeforeEls = 0;
  let totalAfterEls = 0;

  for (const src of rpgSourceCmds) {
    const p = preByName.get(src.name) || {};
    const beforeCount = src.elements.length;
    totalBeforeEls += beforeCount;

    const patchedEls = transformRpgCommand(src.name, src.elements, emojiMap);
    const afterCount = patchedEls.length;
    totalAfterEls += afterCount;

    const ver = verifySingleRpgCommand(src.name, patchedEls, emojiMap);
    if (!ver.ok) {
      for (const err of ver.errors) {
        allErrors.push(`[${src.name}] ${err}`);
      }
    }

    const actionsHash = crypto.createHash('sha256').update(ver.compressed).digest('base64');
    const rootDesc = patchedEls.find((e) => !e.source && e.id === 'root')?.data?.description || src.description;

    const entry = {
      name: src.name,
      index: p.index ?? null,
      int_id: p.int_id || src.id || null,
      groupId: RPG_GROUP_ID,
      enabled: true,
      description: rootDesc,
      beforeElementCount: beforeCount,
      afterElementCount: afterCount,
      actions_hash: actionsHash,
      compressed_tree: ver.compressed,
      elements: patchedEls,
    };
    results.push(entry);
    byCmd.set(src.name, entry);
  }

  for (const dErr of runKeyDeliverableAssertions(byCmd)) {
    allErrors.push(`[DELIVERABLE_ASSERT] ${dErr}`);
  }

  if (allErrors.length > 0) {
    console.error(`\n[VALIDATION FAILED] ${allErrors.length} error(s) detected:`);
    for (const e of allErrors.slice(0, 60)) console.error('  -', e);
    process.exit(1);
  }

  fs.mkdirSync(path.dirname(OUTPUT_BUNDLE_PATH), { recursive: true });
  const bundle = {
    version: '2.2B-track3A',
    generatedAt: new Date().toISOString(),
    sourceDumpLastSave: dump.last_save || null,
    emojiRegistryCounts: {
      appEmojis: (dump.appEmojis || []).length,
      guildEmojis: (dump.guildEmojis || []).length,
      combinedUnique: emojiMap.size,
    },
    totalRpgCommands: results.length,
    totalBeforeElements: totalBeforeEls,
    totalAfterElements: totalAfterEls,
    validationSummary: {
      verified: Boolean(verifyMode),
      totalErrors: 0,
      validateGraphErrors: 0,
      regexSafetyErrors: 0,
      unknownOrDeletedEmojis: 0,
      unicodePictographs: 0,
      descriptionCapViolations: 0,
      modalCapViolations: 0,
      selectMenuViolations: 0,
      actionRowViolations: 0,
      unvalidatedNodes: 0,
      silentErrWaitCount: 0,
    },
    commandNames: results.map((r) => r.name),
    commands: results,
  };

  fs.writeFileSync(OUTPUT_BUNDLE_PATH, JSON.stringify(bundle, null, 2), 'utf8');

  console.log('================================================================');
  console.log('Ver 2.2B Track 3A — Offline RPG Builder & Validator PASSED (0 ERRORS)');
  console.log('================================================================');
  console.log(`Commands verified : ${results.length} / 58`);
  console.log(`Emoji registry    : ${emojiMap.size} (${dump.appEmojis.length} app + ${dump.guildEmojis.length} guild)`);
  console.log(`Elements total    : ${totalBeforeEls} -> ${totalAfterEls}`);
  console.log(
    `Key rebuild sizes : inv=${byCmd.get('inv').afterElementCount}, luyendan=${byCmd.get('luyendan').afterElementCount}, dothach=${byCmd.get('dothach').afterElementCount}, blackjack=${byCmd.get('blackjack').afterElementCount}, crash=${byCmd.get('crash').afterElementCount}`,
  );
  console.log(`Output bundle     : ${OUTPUT_BUNDLE_PATH}`);
}

if (path.resolve(process.argv[1] || '') === __filename) {
  main();
}
