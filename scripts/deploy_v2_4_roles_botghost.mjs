/**
 * scripts/deploy_v2_4_roles_botghost.mjs
 *
 * SuMi Ver 2.4 Step 6B BotGhost Deployer & Post-Save Auditor:
 *  1. /roles: Keeps v2.3 Ack Gate + pagination, adds Quick Equip/Unequip Role Select Menu (Row 1) ->
 *     POST /api/roles/toggle-equip + Discord role_add/role_remove, AND [Chiết Hạn Đổi Cùng Cấp 2:1]
 *     4-step wizard (Source Role -> GET /api/roles/convert-targets -> 5-tier same-tier Target Select
 *     Menu converging via set_unique_variable -> POST /api/roles/convert-preview -> 5 preset buttons
 *     + Custom Days Modal -> POST /api/roles/convert-days + role_remove/1s wait/role_add sync).
 *  2. /shop: Updates sel_shop_role, sel_shop_role_2, msg_shop_roles, msg_shop_roles_2, sel_shop_cat*,
 *     and msg_shop_home* from 21 old roles to the exact 24 Ver 2.4 Phàm Phẩm roles (SHOP_ROLE_PACKAGES).
 *  3. /shop_dacbiet: Adds supreme_role_box_30d (120 TT • 1/tuần • emoji 1579212374508830780) into
 *     sel_ss_buy (15 -> 16 options) and updates counts/placeholder/description.
 *  4. /use: Updates opt_vat_pham description to highlight supreme_role_box_30d (free-text option).
 *  5. /wiki: Updates wiki_portal_msg "40 Roles" -> "65 Roles".
 *
 * Usage:
 *   node scripts/deploy_v2_4_roles_botghost.mjs --offline-dry-run
 *   node scripts/deploy_v2_4_roles_botghost.mjs --dry-run
 *   node scripts/deploy_v2_4_roles_botghost.mjs --apply
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import LZString from 'lz-string';
import {
  GA_GROUP_ID,
  SUMI_GUILD_ID,
  AUTHOR_ONLY_WARN_MSG,
  validateGraph,
  validateRegexSafety,
} from './ga_builder_lib.mjs';
import {
  CHITON_ROLES,
  SUPREME_ROLES,
  MULTI_PERK_ROLES,
  SHOP_ROLE_PACKAGES,
} from '../src/data/v24RoleCatalog.js';
import { roleIconEmoji, roleIconEmojiKey } from '../src/config/emojiHelper.js';

if (!globalThis.WebSocket) {
  globalThis.WebSocket = WebSocket;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const BACKEND_BASE = 'https://api.thodong.com';
export const DEFAULT_PRE_BACKUP_PATH =
  'C:/Users/Fuyumi-ASUSF16/.gemini/antigravity/brain/6c4e030b-fb59-4575-8414-9779337f61d9/scratch/botghost_v2_4_pre_apply_backup.json';

const CDP_TIMEOUT_MS = 20000;
const CDP_SAVE_TIMEOUT_MS = 65000;
const UNICODE_EMOJI_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/u;

const CUSTOM_EMOJIS_RAW = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'src/config/custom_emojis.json'), 'utf8'),
);

function getEmojiObj(key, fallbackKey = 'su_sparkle') {
  const entry = CUSTOM_EMOJIS_RAW[key] || CUSTOM_EMOJIS_RAW[fallbackKey];
  if (!entry?.id) return undefined;
  return {
    id: String(entry.id),
    name: String(entry.name || key),
    animated: Boolean(entry.animated),
  };
}

function getEmojiId(key, fallbackKey = 'su_medal_role') {
  const entry = CUSTOM_EMOJIS_RAW[key] || CUSTOM_EMOJIS_RAW[fallbackKey];
  return entry?.id ? String(entry.id) : '';
}

function getRoleEmojiId(roleId, rarityKey = 'common') {
  const key = roleIconEmojiKey({ role_id: roleId, rarity_key: rarityKey });
  return getEmojiId(key, 'su_medal_role');
}

function stripCustomTags(str) {
  return String(str || '')
    .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function fmtViNum(n) {
  return Number(n || 0).toLocaleString('vi-VN');
}

function cloneJson(val) {
  return JSON.parse(JSON.stringify(val));
}

function makeStepEdge(source, target, sourceHandle = 'components_source') {
  return {
    source,
    ...(sourceHandle ? { sourceHandle } : {}),
    target,
    type: 'step',
    animated: false,
    arrowHeadType: 'arrowclosed',
    id: `reactflow__edge-${source}${sourceHandle || ''}-${target}`,
  };
}

function makeCustomEdge(source, target) {
  return {
    source,
    target,
    sourceHandle: 'action',
    targetHandle: 'action',
    type: 'custom',
    animated: false,
    arrowHeadType: 'arrowclosed',
    id: `reactflow__edge-${source}action-${target}action`,
  };
}

function makeConditionEdge(source, target) {
  return {
    source,
    target,
    type: 'step',
    animated: false,
    arrowHeadType: 'arrowclosed',
    id: `reactflow__edge-${source}-${target}`,
  };
}

function extractNodeTemplates(els) {
  const sampleApi = els.find((e) => e.type === 'action' && e.data?.data?.type === 'api_action');
  const sampleMsg = els.find((e) => e.type === 'action' && e.data?.data?.type === 'advanced_message' && !e.data.data.useComponentsV2);
  const sampleCmp = els.find((e) => e.type === 'condition' && e.data?.data?.condition_type === 'comparison');
  const sampleCmpChild = els.find((e) => e.type === 'conditionChild');
  const sampleBtn = els.find((e) => e.type === 'advMessageButton');
  return {
    apiOpts: cloneJson(sampleApi?.data?.node_options || {
      title: 'Send an API Request',
      description: 'Send an API Request',
      isActionBlock: true,
    }),
    msgOpts: cloneJson(sampleMsg?.data?.node_options || {
      title: 'Send or Edit a Message',
      description: 'Send or edit a message with optional buttons and select menus.',
      value: 'advanced_message',
      isActionBlock: false,
    }),
    modalOpts: {
      title: 'Send a Form',
      description: 'Send a form or modal and wait for a response',
      isActionBlock: false,
    },
    setVarOpts: {
      title: 'Set a unique variable',
      description: 'Set a unique variable for every execution of this command or event.',
      isActionBlock: false,
    },
    waitOpts: {
      title: 'Wait',
      description: 'Waits a set amount of time before continuing.',
      isActionBlock: false,
    },
    roleAddOpts: {
      title: 'Add Roles',
      description: 'Adds one or more roles to a user',
      isActionBlock: false,
    },
    roleRemoveOpts: {
      title: 'Remove Roles',
      description: 'Removes one or more roles from a user',
      isActionBlock: false,
    },
    cmpOpts: cloneJson(sampleCmp?.data?.node_options || {
      title: 'Compare values',
      description: 'Compare two values',
      isActionBlock: false,
    }),
    cmpChildOpts: cloneJson(sampleCmpChild?.data?.node_options || { type: 'comparison' }),
    btnOpts: cloneJson(sampleBtn?.data?.node_options || {}),
    selOpts: {},
  };
}

function makeApiNode(tpl, { id, name, method, url, rawBody = '', pos }) {
  return {
    id,
    type: 'action',
    draggable: true,
    position: pos,
    width: 480,
    height: 111,
    data: {
      node_options: cloneJson(tpl.apiOpts),
      data: {
        type: 'api_action',
        validated: true,
        linked: true,
        name,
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
      },
    },
  };
}

function makeMsgNode(tpl, { id, title, description, color = '#a855f7', ephemeral = true, messageType = 'basic', pos }) {
  return {
    id,
    type: 'action',
    draggable: true,
    position: pos,
    width: 430,
    height: 111,
    data: {
      node_options: cloneJson(tpl.msgOpts),
      data: {
        type: 'advanced_message',
        validated: true,
        linked: true,
        messageType,
        useComponentsV2: false,
        target: { reply: true },
        success_handles: false,
        ephemeral,
        ...(ephemeral ? { message_hidden: true, stay_hidden: true } : {}),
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
            timestamp: false,
            author: { name: '', iconURL: '', url: '' },
            fields: [],
          }],
        },
        components: [],
        componentsV2Data: null,
        reactions: '',
      },
    },
  };
}

function makeBtnNode(tpl, { id, label, style = 'PRIMARY', row = '1', weight = '1', emojiKey = 'su_sparkle', showReplies = 'show', pos }) {
  const emoji = getEmojiObj(emojiKey);
  return {
    id,
    type: 'advMessageButton',
    draggable: true,
    position: pos,
    width: 260,
    height: 85,
    data: {
      node_options: cloneJson(tpl.btnOpts),
      data: {
        type: 'button',
        label: String(label).slice(0, 80),
        style,
        ...(emoji ? { emoji, emoji_id: emoji.id } : {}),
        row: String(row),
        weight: String(weight),
        orderComponent: true,
        showReplies,
        who_can_press: 'user',
        who_can_press_message: AUTHOR_ONLY_WARN_MSG,
        validated: true,
      },
    },
  };
}

function makeSelectNode(tpl, {
  id,
  menuType = 'basic',
  placeholder,
  customVariableName,
  basicOptions = [],
  row = '1',
  weight = '1',
  showReplies = 'show',
  pos,
}) {
  return {
    id,
    type: 'advMessageSelectMenu',
    draggable: true,
    position: pos,
    width: 290,
    height: 110,
    data: {
      node_options: cloneJson(tpl.selOpts),
      data: {
        type: 'adv_select_menu',
        menu_type: menuType,
        placeholder: String(placeholder || 'Chọn mục...').slice(0, 140),
        multiselect: false,
        minOptions: '1',
        maxOptions: '1',
        basic_options: menuType === 'basic'
          ? basicOptions.map((opt) => ({
              label: String(opt.label).slice(0, 95),
              description: String(opt.description || '').slice(0, 95),
              emoji_id: opt.emoji_id ? String(opt.emoji_id) : '',
              value: String(opt.value).slice(0, 95),
            }))
          : [],
        type_options: {},
        orderComponent: true,
        row: String(row),
        weight: String(weight),
        showReplies,
        who_can_press: 'user',
        who_can_press_message: AUTHOR_ONLY_WARN_MSG,
        validated: true,
        customVariableName,
      },
    },
  };
}

function makeModalNode(tpl, { id, modalId, title, fields, pos }) {
  return {
    id,
    type: 'action',
    draggable: true,
    position: pos,
    width: 508,
    height: 111,
    data: {
      node_options: cloneJson(tpl.modalOpts),
      data: {
        type: 'modal',
        modal_id: modalId,
        modal_settings: {
          title: String(title).slice(0, 45),
          components: fields.map((f) => ({
            label: String(f.label).slice(0, 45),
            variable: f.variable,
            maxLength: String(f.maxLength || '10'),
            minLength: String(f.minLength || '1'),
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
      },
    },
  };
}

function makeSetUniqueVarNode(tpl, { id, reference, value, pos }) {
  return {
    id,
    type: 'action',
    draggable: true,
    position: pos,
    width: 440,
    height: 111,
    data: {
      node_options: cloneJson(tpl.setVarOpts),
      data: {
        type: 'set_unique_variable',
        validated: true,
        linked: true,
        reference,
        value,
        success_handles: false,
      },
    },
  };
}

function makeWaitNode(tpl, { id, seconds = '1', pos }) {
  return {
    id,
    type: 'action',
    draggable: true,
    position: pos,
    width: 300,
    height: 111,
    data: {
      node_options: cloneJson(tpl.waitOpts),
      data: {
        type: 'wait_action',
        seconds: String(seconds),
        success_handles: false,
        validated: true,
        linked: true,
      },
    },
  };
}

function makeRoleMutNode(tpl, { id, actionType, additionalRoles, pos }) {
  return {
    id,
    type: 'action',
    draggable: true,
    position: pos,
    width: 320,
    height: 111,
    data: {
      node_options: cloneJson(actionType === 'role_add' ? tpl.roleAddOpts : tpl.roleRemoveOpts),
      data: {
        type: actionType,
        validated: true,
        linked: true,
        roles: [],
        additional_roles: additionalRoles,
        success_handles: false,
        target: { self: true },
        server_id: SUMI_GUILD_ID,
      },
    },
  };
}

function makeCmpNode(tpl, { id, baseValue, pos }) {
  return {
    id,
    type: 'condition',
    draggable: true,
    position: pos,
    width: 370,
    height: 111,
    data: {
      node_options: cloneJson(tpl.cmpOpts),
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
}

function makeCmpChildNode(tpl, { id, type = 'equal_to', comparisonValue = '', ignoreCase = true, pos }) {
  const data = type === 'else'
    ? { type: 'else', validated: true }
    : {
        type,
        comparison_value: comparisonValue,
        ignoreCase,
        option: '',
        not: false,
        validated: true,
      };
  return {
    id,
    type: 'conditionChild',
    draggable: true,
    position: pos,
    width: 320,
    height: 93,
    data: {
      node_options: cloneJson(tpl.cmpChildOpts),
      data,
    },
  };
}

// ────────────────────────────────────────────────────────────────────────────
// 1. PATCH /roles — Quick Equip/Unequip + 2:1 Same-Tier Conversion Hub
// ────────────────────────────────────────────────────────────────────────────

const V24_ROLES_NODE_PREFIX = 'v24_ro_';

function buildTierSelectOptions(roles) {
  return roles.map((r) => ({
    label: r.name,
    description: stripCustomTags(r.perk).slice(0, 95),
    emoji_id: getRoleEmojiId(r.role_id, r.rarity_key),
    value: String(r.role_id),
  }));
}

export function patchRolesElements(origElements) {
  const tpl = extractNodeTemplates(origElements);
  // Strip any previous v24_ro_* nodes and edges referencing them (idempotent rebuild)
  const kept = cloneJson(origElements).filter((el) => {
    if (el.source || el.target) {
      return !String(el.source || '').startsWith(V24_ROLES_NODE_PREFIX)
        && !String(el.target || '').startsWith(V24_ROLES_NODE_PREFIX);
    }
    return !String(el.id || '').startsWith(V24_ROLES_NODE_PREFIX);
  });

  // Enforce who_can_press = 'user' on all existing buttons/selects, and arrange ro_edit_0 pagination buttons on Row 2
  for (const el of kept) {
    if (el.type === 'advMessageButton' || el.type === 'advMessageSelectMenu') {
      if (el.data?.data && el.data.data.style !== 'LINK') {
        el.data.data.who_can_press = 'user';
        el.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
        el.data.data.validated = true;
      }
    }
    if (el.id === 'btn_ro_prev_1' && el.data?.data) {
      el.data.data.orderComponent = true;
      el.data.data.row = '2';
      el.data.data.weight = '1';
    }
    if (el.id === 'btn_ro_next_8' && el.data?.data) {
      el.data.data.orderComponent = true;
      el.data.data.row = '2';
      el.data.data.weight = '2';
    }
  }

  const addNodes = [];
  const addEdges = [];
  const pushNode = (n) => addNodes.push(n);
  const pushEdge = (e) => addEdges.push(e);

  // ── A. Row 1 on ro_edit_0: Quick Equip / Unequip Role Select Menu ──
  const idSelEquip = `${V24_ROLES_NODE_PREFIX}sel_equip`;
  const idApiToggle = `${V24_ROLES_NODE_PREFIX}api_toggle`;
  const idCmpGrant = `${V24_ROLES_NODE_PREFIX}cmp_tog_grant`;
  const idCmpGrantYes = `${V24_ROLES_NODE_PREFIX}cmp_tog_grant_yes`;
  const idCmpGrantNo = `${V24_ROLES_NODE_PREFIX}cmp_tog_grant_no`;
  const idActTogAdd = `${V24_ROLES_NODE_PREFIX}act_tog_add`;
  const idCmpRev = `${V24_ROLES_NODE_PREFIX}cmp_tog_rev`;
  const idCmpRevYes = `${V24_ROLES_NODE_PREFIX}cmp_tog_rev_yes`;
  const idCmpRevNo = `${V24_ROLES_NODE_PREFIX}cmp_tog_rev_no`;
  const idActTogRem = `${V24_ROLES_NODE_PREFIX}act_tog_rem`;
  const idMsgTogRes = `${V24_ROLES_NODE_PREFIX}msg_tog_res`;

  pushNode(makeSelectNode(tpl, {
    id: idSelEquip,
    menuType: 'role',
    placeholder: 'Đeo / Tháo nhanh Role bạn sở hữu (gõ tên để tìm)...',
    customVariableName: 'picked_equip_role',
    row: '1',
    weight: '1',
    showReplies: 'show',
    pos: { x: 960, y: 820 },
  }));
  pushNode(makeApiNode(tpl, {
    id: idApiToggle,
    name: 'ro_tog_res',
    method: 'POST',
    url: `${BACKEND_BASE}/api/roles/toggle-equip`,
    rawBody: '{"userId":"{user_id}","roleId":"{picked_equip_role}"}',
    pos: { x: 960, y: 980 },
  }));
  pushNode(makeCmpNode(tpl, {
    id: idCmpGrant,
    baseValue: '{ro_tog_res.response.has_grant_role}',
    pos: { x: 960, y: 1140 },
  }));
  pushNode(makeCmpChildNode(tpl, {
    id: idCmpGrantYes,
    type: 'equal_to',
    comparisonValue: 'true',
    pos: { x: 800, y: 1300 },
  }));
  pushNode(makeCmpChildNode(tpl, {
    id: idCmpGrantNo,
    type: 'else',
    pos: { x: 1160, y: 1300 },
  }));
  pushNode(makeRoleMutNode(tpl, {
    id: idActTogAdd,
    actionType: 'role_add',
    additionalRoles: '{ro_tog_res.response.grant_discord_role_id}',
    pos: { x: 800, y: 1450 },
  }));
  pushNode(makeCmpNode(tpl, {
    id: idCmpRev,
    baseValue: '{ro_tog_res.response.has_revoke_role}',
    pos: { x: 1160, y: 1450 },
  }));
  pushNode(makeCmpChildNode(tpl, {
    id: idCmpRevYes,
    type: 'equal_to',
    comparisonValue: 'true',
    pos: { x: 1020, y: 1610 },
  }));
  pushNode(makeCmpChildNode(tpl, {
    id: idCmpRevNo,
    type: 'else',
    pos: { x: 1360, y: 1610 },
  }));
  pushNode(makeRoleMutNode(tpl, {
    id: idActTogRem,
    actionType: 'role_remove',
    additionalRoles: '{ro_tog_res.response.revoke_discord_role_id}',
    pos: { x: 1020, y: 1760 },
  }));
  pushNode(makeMsgNode(tpl, {
    id: idMsgTogRes,
    title: '{ro_tog_res.response.title}',
    description: '{ro_tog_res.response.description}',
    color: '#a855f7',
    ephemeral: true,
    pos: { x: 1020, y: 1940 },
  }));

  pushEdge(makeStepEdge('ro_edit_0', idSelEquip));
  pushEdge(makeCustomEdge(idSelEquip, idApiToggle));
  pushEdge(makeCustomEdge(idApiToggle, idCmpGrant));
  pushEdge(makeConditionEdge(idCmpGrant, idCmpGrantYes));
  pushEdge(makeConditionEdge(idCmpGrant, idCmpGrantNo));
  pushEdge(makeCustomEdge(idCmpGrantYes, idActTogAdd));
  pushEdge(makeCustomEdge(idActTogAdd, idMsgTogRes));
  pushEdge(makeCustomEdge(idCmpGrantNo, idCmpRev));
  pushEdge(makeConditionEdge(idCmpRev, idCmpRevYes));
  pushEdge(makeConditionEdge(idCmpRev, idCmpRevNo));
  pushEdge(makeCustomEdge(idCmpRevYes, idActTogRem));
  pushEdge(makeCustomEdge(idActTogRem, idMsgTogRes));
  pushEdge(makeCustomEdge(idCmpRevNo, idMsgTogRes));

  // ── B. Row 2 weight 3 on ro_edit_0: [Chiết Hạn Đổi Cùng Cấp 2:1] Wizard ──
  const idBtnConv = `${V24_ROLES_NODE_PREFIX}btn_conv`;
  const idCmpHasConv = `${V24_ROLES_NODE_PREFIX}cmp_has_conv`;
  const idCmpHasConvYes = `${V24_ROLES_NODE_PREFIX}cmp_has_conv_yes`;
  const idCmpHasConvNo = `${V24_ROLES_NODE_PREFIX}cmp_has_conv_no`;
  const idMsgConvNone = `${V24_ROLES_NODE_PREFIX}msg_conv_none`;
  const idMsgPickSrc = `${V24_ROLES_NODE_PREFIX}msg_pick_src`;
  const idSelSrc = `${V24_ROLES_NODE_PREFIX}sel_src`;
  const idApiTargets = `${V24_ROLES_NODE_PREFIX}api_targets`;
  const idCmpTgtOk = `${V24_ROLES_NODE_PREFIX}cmp_tgt_ok`;
  const idCmpTgtOkYes = `${V24_ROLES_NODE_PREFIX}cmp_tgt_ok_yes`;
  const idCmpTgtOkNo = `${V24_ROLES_NODE_PREFIX}cmp_tgt_ok_no`;
  const idMsgTgtErr = `${V24_ROLES_NODE_PREFIX}msg_tgt_err`;
  const idCmpTier = `${V24_ROLES_NODE_PREFIX}cmp_tier`;

  const medalEm = `<:su_medal_role:${getEmojiId('su_medal_role')}>`;
  const warnEm = `<:ui_warn:${getEmojiId('ui_warn')}>`;

  pushNode(makeBtnNode(tpl, {
    id: idBtnConv,
    label: 'Chiết Hạn Đổi Cùng Cấp 2:1',
    style: 'PRIMARY',
    row: '2',
    weight: '3',
    emojiKey: 'su_sparkle',
    showReplies: 'show',
    pos: { x: 1700, y: 820 },
  }));
  pushNode(makeCmpNode(tpl, {
    id: idCmpHasConv,
    baseValue: '{ro_res.response.has_convertible}',
    pos: { x: 1700, y: 980 },
  }));
  pushNode(makeCmpChildNode(tpl, {
    id: idCmpHasConvYes,
    type: 'equal_to',
    comparisonValue: 'true',
    pos: { x: 1900, y: 1140 },
  }));
  pushNode(makeCmpChildNode(tpl, {
    id: idCmpHasConvNo,
    type: 'else',
    pos: { x: 1520, y: 1140 },
  }));
  pushNode(makeMsgNode(tpl, {
    id: idMsgConvNone,
    title: `${warnEm} CHƯA CÓ ROLE ĐỦ ĐIỀU KIỆN CHIẾT HẠN 2:1`,
    description: [
      '• Hiện bạn chưa sở hữu Role có thời hạn **>= 14 ngày** đủ điều kiện chiết hạn.',
      '\u00A0\u00A0↳ Chiết hạn **2 : 1** chỉ áp dụng cho Role có thời hạn (không áp dụng Role Vĩnh Viễn hoặc Role Cảnh Giới).',
      '• Hãy mua thêm Role tại `/shop` hoặc quay `/roll loai:role` để tích lũy thời hạn nhé!',
    ].join('\n'),
    color: '#f59e0b',
    ephemeral: true,
    pos: { x: 1520, y: 1300 },
  }));
  pushNode(makeMsgNode(tpl, {
    id: idMsgPickSrc,
    messageType: 'advanced',
    title: `${medalEm} CHIẾT HẠN ĐỔI ROLE CÙNG CẤP (2 : 1) — BƯỚC 1/3`,
    description: [
      '• **Số Role đủ điều kiện (>= 14 ngày):** **{ro_res.response.convertible_count}** Role.',
      '• **Quy tắc chiết hạn:** Tỷ lệ **2 : 1** chính xác tới từng giờ, chỉ chuyển đổi giữa các Role **cùng phẩm cấp** (không áp dụng Role Vĩnh Viễn).',
      '\u00A0\u00A0↳ Cắt một phần giữ tối thiểu **1 ngày** ở Role nguồn; chọn **Chuyển Hẳn 100%** sẽ gỡ Role nguồn & tự động chuyển giao Slot nếu đang đeo.',
      '• Chọn **Role Nguồn** ở menu bên dưới *(gõ 2–3 chữ tên Role để tìm nhanh)*:',
    ].join('\n'),
    color: '#a855f7',
    ephemeral: true,
    pos: { x: 1900, y: 1300 },
  }));
  pushNode(makeSelectNode(tpl, {
    id: idSelSrc,
    menuType: 'role',
    placeholder: 'Chọn Role Nguồn (>= 14 ngày) để chiết hạn 2:1...',
    customVariableName: 'conv_src_role',
    row: '1',
    weight: '1',
    showReplies: 'show',
    pos: { x: 1900, y: 1460 },
  }));
  pushNode(makeApiNode(tpl, {
    id: idApiTargets,
    name: 'conv_tgt_res',
    method: 'GET',
    url: `${BACKEND_BASE}/api/roles/convert-targets/{user_id}?sourceRoleId={conv_src_role}`,
    pos: { x: 1900, y: 1620 },
  }));
  pushNode(makeCmpNode(tpl, {
    id: idCmpTgtOk,
    baseValue: '{conv_tgt_res.response.has_targets}',
    pos: { x: 1900, y: 1780 },
  }));
  pushNode(makeCmpChildNode(tpl, {
    id: idCmpTgtOkYes,
    type: 'equal_to',
    comparisonValue: 'true',
    pos: { x: 2140, y: 1940 },
  }));
  pushNode(makeCmpChildNode(tpl, {
    id: idCmpTgtOkNo,
    type: 'else',
    pos: { x: 1660, y: 1940 },
  }));
  pushNode(makeMsgNode(tpl, {
    id: idMsgTgtErr,
    title: '{conv_tgt_res.response.title}',
    description: '{conv_tgt_res.response.description}',
    color: '#ef4444',
    ephemeral: true,
    pos: { x: 1660, y: 2100 },
  }));
  pushNode(makeCmpNode(tpl, {
    id: idCmpTier,
    baseValue: '{conv_tgt_res.response.source_rarity_key}',
    pos: { x: 2140, y: 2100 },
  }));

  pushEdge(makeStepEdge('ro_edit_0', idBtnConv));
  pushEdge(makeCustomEdge(idBtnConv, idCmpHasConv));
  pushEdge(makeConditionEdge(idCmpHasConv, idCmpHasConvYes));
  pushEdge(makeConditionEdge(idCmpHasConv, idCmpHasConvNo));
  pushEdge(makeCustomEdge(idCmpHasConvNo, idMsgConvNone));
  pushEdge(makeCustomEdge(idCmpHasConvYes, idMsgPickSrc));
  pushEdge(makeStepEdge(idMsgPickSrc, idSelSrc));
  pushEdge(makeCustomEdge(idSelSrc, idApiTargets));
  pushEdge(makeCustomEdge(idApiTargets, idCmpTgtOk));
  pushEdge(makeConditionEdge(idCmpTgtOk, idCmpTgtOkYes));
  pushEdge(makeConditionEdge(idCmpTgtOk, idCmpTgtOkNo));
  pushEdge(makeCustomEdge(idCmpTgtOkNo, idMsgTgtErr));
  pushEdge(makeCustomEdge(idCmpTgtOkYes, idCmpTier));

  // ── Step B: 5 Same-Tier Target Select Menus converging via set_unique_variable ──
  const idApiPreview = `${V24_ROLES_NODE_PREFIX}api_preview`;
  const rareRoles = MULTI_PERK_ROLES.filter((r) => r.rarity_key === 'rare');
  const epicRoles = MULTI_PERK_ROLES.filter((r) => r.rarity_key === 'epic');

  const tierDefs = [
    { key: 'supreme', cmpType: 'equal_to', label: 'Chí Tôn (5 Role)', roles: CHITON_ROLES, x: 1400 },
    { key: 'mythic', cmpType: 'equal_to', label: 'Thần Thoại (8 Role)', roles: SUPREME_ROLES, x: 1780 },
    { key: 'epic', cmpType: 'equal_to', label: 'Tiên Phẩm (12 Role)', roles: epicRoles, x: 2160 },
    { key: 'rare', cmpType: 'equal_to', label: 'Linh Phẩm (16 Role)', roles: rareRoles, x: 2540 },
    { key: 'common', cmpType: 'else', label: 'Phàm Phẩm (24 Role)', roles: SHOP_ROLE_PACKAGES, x: 2920 },
  ];

  for (const td of tierDefs) {
    const idChild = `${V24_ROLES_NODE_PREFIX}tier_${td.key}`;
    const idMsg = `${V24_ROLES_NODE_PREFIX}msg_tgt_${td.key}`;
    const idSel = `${V24_ROLES_NODE_PREFIX}sel_tgt_${td.key}`;
    const idSet = `${V24_ROLES_NODE_PREFIX}set_tgt_${td.key}`;
    const varName = `conv_tgt_${td.key}`;

    pushNode(makeCmpChildNode(tpl, {
      id: idChild,
      type: td.cmpType,
      comparisonValue: td.cmpType === 'else' ? '' : td.key,
      pos: { x: td.x, y: 2260 },
    }));
    pushNode(makeMsgNode(tpl, {
      id: idMsg,
      messageType: 'advanced',
      title: '{conv_tgt_res.response.title}',
      description: '{conv_tgt_res.response.description}',
      color: '#a855f7',
      ephemeral: true,
      pos: { x: td.x, y: 2420 },
    }));
    pushNode(makeSelectNode(tpl, {
      id: idSel,
      menuType: 'basic',
      placeholder: `Chọn Role Đích cùng bậc ${td.label}...`,
      customVariableName: varName,
      basicOptions: buildTierSelectOptions(td.roles),
      row: '1',
      weight: '1',
      showReplies: 'show',
      pos: { x: td.x, y: 2580 },
    }));
    pushNode(makeSetUniqueVarNode(tpl, {
      id: idSet,
      reference: 'conv_tgt_id',
      value: `{${varName}}`,
      pos: { x: td.x, y: 2740 },
    }));

    pushEdge(makeConditionEdge(idCmpTier, idChild));
    pushEdge(makeCustomEdge(idChild, idMsg));
    pushEdge(makeStepEdge(idMsg, idSel));
    pushEdge(makeCustomEdge(idSel, idSet));
    pushEdge(makeCustomEdge(idSet, idApiPreview));
  }

  // ── Step C: Preview Conversion + 6 Mode Buttons / Modal ──
  const idCmpPrevOk = `${V24_ROLES_NODE_PREFIX}cmp_prev_ok`;
  const idCmpPrevOkYes = `${V24_ROLES_NODE_PREFIX}cmp_prev_ok_yes`;
  const idCmpPrevOkNo = `${V24_ROLES_NODE_PREFIX}cmp_prev_ok_no`;
  const idMsgPrevErr = `${V24_ROLES_NODE_PREFIX}msg_prev_err`;
  const idMsgPreview = `${V24_ROLES_NODE_PREFIX}msg_preview`;

  pushNode(makeApiNode(tpl, {
    id: idApiPreview,
    name: 'conv_prev_res',
    method: 'POST',
    url: `${BACKEND_BASE}/api/roles/convert-preview`,
    rawBody: '{"userId":"{user_id}","sourceRoleId":"{conv_tgt_res.response.source_role_id}","targetRoleId":"{conv_tgt_id}"}',
    pos: { x: 2160, y: 2940 },
  }));
  pushNode(makeCmpNode(tpl, {
    id: idCmpPrevOk,
    baseValue: '{conv_prev_res.response.success}',
    pos: { x: 2160, y: 3100 },
  }));
  pushNode(makeCmpChildNode(tpl, {
    id: idCmpPrevOkYes,
    type: 'equal_to',
    comparisonValue: 'true',
    pos: { x: 2380, y: 3260 },
  }));
  pushNode(makeCmpChildNode(tpl, {
    id: idCmpPrevOkNo,
    type: 'else',
    pos: { x: 1860, y: 3260 },
  }));
  pushNode(makeMsgNode(tpl, {
    id: idMsgPrevErr,
    title: '{conv_prev_res.response.title}',
    description: '{conv_prev_res.response.description}',
    color: '#ef4444',
    ephemeral: true,
    pos: { x: 1860, y: 3420 },
  }));
  pushNode(makeMsgNode(tpl, {
    id: idMsgPreview,
    messageType: 'advanced',
    title: '{conv_prev_res.response.title}',
    description: '{conv_prev_res.response.description}',
    color: '#a855f7',
    ephemeral: true,
    pos: { x: 2380, y: 3420 },
  }));

  pushEdge(makeCustomEdge(idApiPreview, idCmpPrevOk));
  pushEdge(makeConditionEdge(idCmpPrevOk, idCmpPrevOkYes));
  pushEdge(makeConditionEdge(idCmpPrevOk, idCmpPrevOkNo));
  pushEdge(makeCustomEdge(idCmpPrevOkNo, idMsgPrevErr));
  pushEdge(makeCustomEdge(idCmpPrevOkYes, idMsgPreview));

  // ── Step D: 5 Preset Mode Buttons -> set_unique_variable -> Shared api_conv_exec + role_remove/1s/role_add ──
  const idApiExec = `${V24_ROLES_NODE_PREFIX}api_exec`;
  const idCmpExecRev = `${V24_ROLES_NODE_PREFIX}cmp_exec_rev`;
  const idCmpExecRevYes = `${V24_ROLES_NODE_PREFIX}cmp_exec_rev_yes`;
  const idCmpExecRevNo = `${V24_ROLES_NODE_PREFIX}cmp_exec_rev_no`;
  const idActExecRem = `${V24_ROLES_NODE_PREFIX}act_exec_rem`;
  const idWaitExecSync = `${V24_ROLES_NODE_PREFIX}wait_exec_sync`;
  const idCmpExecGrant = `${V24_ROLES_NODE_PREFIX}cmp_exec_grant`;
  const idCmpExecGrantYes = `${V24_ROLES_NODE_PREFIX}cmp_exec_grant_yes`;
  const idCmpExecGrantNo = `${V24_ROLES_NODE_PREFIX}cmp_exec_grant_no`;
  const idActExecAdd = `${V24_ROLES_NODE_PREFIX}act_exec_add`;
  const idMsgExecRes = `${V24_ROLES_NODE_PREFIX}msg_exec_res`;

  const presetModes = [
    { key: '30d', label: 'Cắt 30d -> +15d', style: 'SECONDARY', row: '1', weight: '1', emojiKey: 'su_sparkle', x: 1660 },
    { key: '60d', label: 'Cắt 60d -> +30d', style: 'SECONDARY', row: '1', weight: '2', emojiKey: 'su_sparkle', x: 1960 },
    { key: '90d', label: 'Cắt 90d -> +45d', style: 'SECONDARY', row: '1', weight: '3', emojiKey: 'su_sparkle', x: 2260 },
    { key: 'half', label: 'Cắt 50% Hạn', style: 'PRIMARY', row: '2', weight: '1', emojiKey: 'su_medal_role', x: 2560 },
    { key: 'all', label: 'Chuyển Hẳn 100% -> +50%', style: 'DANGER', row: '2', weight: '2', emojiKey: 'su_realm_star', x: 2860 },
  ];

  for (const pm of presetModes) {
    const idBtn = `${V24_ROLES_NODE_PREFIX}btn_${pm.key}`;
    const idSet = `${V24_ROLES_NODE_PREFIX}set_mode_${pm.key}`;
    pushNode(makeBtnNode(tpl, {
      id: idBtn,
      label: pm.label,
      style: pm.style,
      row: pm.row,
      weight: pm.weight,
      emojiKey: pm.emojiKey,
      showReplies: 'show',
      pos: { x: pm.x, y: 3600 },
    }));
    pushNode(makeSetUniqueVarNode(tpl, {
      id: idSet,
      reference: 'conv_mode',
      value: pm.key,
      pos: { x: pm.x, y: 3760 },
    }));
    pushEdge(makeStepEdge(idMsgPreview, idBtn));
    pushEdge(makeCustomEdge(idBtn, idSet));
    pushEdge(makeCustomEdge(idSet, idApiExec));
  }

  pushNode(makeApiNode(tpl, {
    id: idApiExec,
    name: 'conv_exec_res',
    method: 'POST',
    url: `${BACKEND_BASE}/api/roles/convert-days`,
    rawBody: '{"userId":"{user_id}","sourceRoleId":"{conv_prev_res.response.source_role_id}","targetRoleId":"{conv_prev_res.response.target_role_id}","mode":"{conv_mode}"}',
    pos: { x: 2260, y: 3960 },
  }));
  pushNode(makeCmpNode(tpl, {
    id: idCmpExecRev,
    baseValue: '{conv_exec_res.response.has_revoke_role}',
    pos: { x: 2260, y: 4120 },
  }));
  pushNode(makeCmpChildNode(tpl, {
    id: idCmpExecRevYes,
    type: 'equal_to',
    comparisonValue: 'true',
    pos: { x: 2040, y: 4280 },
  }));
  pushNode(makeCmpChildNode(tpl, {
    id: idCmpExecRevNo,
    type: 'else',
    pos: { x: 2480, y: 4280 },
  }));
  pushNode(makeRoleMutNode(tpl, {
    id: idActExecRem,
    actionType: 'role_remove',
    additionalRoles: '{conv_exec_res.response.revoke_discord_role_id}',
    pos: { x: 2040, y: 4430 },
  }));
  // Mandatory 1s rest block between back-to-back Discord role mutations (role_remove -> role_add)
  pushNode(makeWaitNode(tpl, {
    id: idWaitExecSync,
    seconds: '1',
    pos: { x: 2040, y: 4580 },
  }));
  pushNode(makeCmpNode(tpl, {
    id: idCmpExecGrant,
    baseValue: '{conv_exec_res.response.has_grant_role}',
    pos: { x: 2260, y: 4740 },
  }));
  pushNode(makeCmpChildNode(tpl, {
    id: idCmpExecGrantYes,
    type: 'equal_to',
    comparisonValue: 'true',
    pos: { x: 2040, y: 4900 },
  }));
  pushNode(makeCmpChildNode(tpl, {
    id: idCmpExecGrantNo,
    type: 'else',
    pos: { x: 2480, y: 4900 },
  }));
  pushNode(makeRoleMutNode(tpl, {
    id: idActExecAdd,
    actionType: 'role_add',
    additionalRoles: '{conv_exec_res.response.grant_discord_role_id}',
    pos: { x: 2040, y: 5050 },
  }));
  pushNode(makeMsgNode(tpl, {
    id: idMsgExecRes,
    title: '{conv_exec_res.response.title}',
    description: '{conv_exec_res.response.description}',
    color: '#22c55e',
    ephemeral: true,
    pos: { x: 2260, y: 5220 },
  }));

  pushEdge(makeCustomEdge(idApiExec, idCmpExecRev));
  pushEdge(makeConditionEdge(idCmpExecRev, idCmpExecRevYes));
  pushEdge(makeConditionEdge(idCmpExecRev, idCmpExecRevNo));
  pushEdge(makeCustomEdge(idCmpExecRevYes, idActExecRem));
  pushEdge(makeCustomEdge(idActExecRem, idWaitExecSync));
  pushEdge(makeCustomEdge(idWaitExecSync, idCmpExecGrant));
  pushEdge(makeCustomEdge(idCmpExecRevNo, idCmpExecGrant));
  pushEdge(makeConditionEdge(idCmpExecGrant, idCmpExecGrantYes));
  pushEdge(makeConditionEdge(idCmpExecGrant, idCmpExecGrantNo));
  pushEdge(makeCustomEdge(idCmpExecGrantYes, idActExecAdd));
  pushEdge(makeCustomEdge(idActExecAdd, idMsgExecRes));
  pushEdge(makeCustomEdge(idCmpExecGrantNo, idMsgExecRes));

  // ── Custom Days Modal branch (row 2, weight 3) ──
  const idBtnCustom = `${V24_ROLES_NODE_PREFIX}btn_custom`;
  const idModCustom = `${V24_ROLES_NODE_PREFIX}mod_custom`;
  const idApiCustom = `${V24_ROLES_NODE_PREFIX}api_custom`;
  const idMsgCustomRes = `${V24_ROLES_NODE_PREFIX}msg_custom_res`;

  pushNode(makeBtnNode(tpl, {
    id: idBtnCustom,
    label: 'Nhập Số Ngày',
    style: 'SECONDARY',
    row: '2',
    weight: '3',
    emojiKey: 'su_wiki_scroll',
    showReplies: 'show',
    pos: { x: 3200, y: 3600 },
  }));
  pushNode(makeModalNode(tpl, {
    id: idModCustom,
    modalId: 'conv_custom_mod',
    title: 'Chiết Hạn Tùy Ý (2 : 1)',
    fields: [{
      label: 'Số ngày muốn cắt (Min 14, giữ >= 1 ngày)',
      variable: 'custom_days',
      minLength: '2',
      maxLength: '4',
      placeholder: 'VD: 14, 20, 45... (nhận 50% sang Role đích)',
      required: true,
      defaultValue: '14',
    }],
    pos: { x: 3200, y: 3760 },
  }));
  pushNode(makeApiNode(tpl, {
    id: idApiCustom,
    name: 'conv_custom_res',
    method: 'POST',
    url: `${BACKEND_BASE}/api/roles/convert-days`,
    rawBody: '{"userId":"{user_id}","sourceRoleId":"{conv_prev_res.response.source_role_id}","targetRoleId":"{conv_prev_res.response.target_role_id}","mode":"custom","customDays":"{conv_custom_mod.custom_days}"}',
    pos: { x: 3200, y: 3960 },
  }));
  pushNode(makeMsgNode(tpl, {
    id: idMsgCustomRes,
    title: '{conv_custom_res.response.title}',
    description: '{conv_custom_res.response.description}',
    color: '#22c55e',
    ephemeral: true,
    pos: { x: 3200, y: 4140 },
  }));

  pushEdge(makeStepEdge(idMsgPreview, idBtnCustom));
  pushEdge(makeCustomEdge(idBtnCustom, idModCustom));
  pushEdge(makeCustomEdge(idModCustom, idApiCustom));
  pushEdge(makeCustomEdge(idApiCustom, idMsgCustomRes));

  return [...kept, ...addNodes, ...addEdges];
}

// ────────────────────────────────────────────────────────────────────────────
// 2. PATCH /shop — 24 Ver 2.4 Phàm Phẩm Roles
// ────────────────────────────────────────────────────────────────────────────

function buildShopRolesEmbedDesc() {
  return SHOP_ROLE_PACKAGES.map((r) => {
    const icon = roleIconEmoji(r.role_id);
    const p7 = fmtViNum(r.prices['7d']);
    const p30 = fmtViNum(r.prices['30d']);
    const pPerm = fmtViNum(r.prices.permanent);
    const cleanPerk = stripCustomTags(r.perk);
    return `• ${icon} **${r.name}** — ${cleanPerk} (\`${p7}\`/\`${p30}\`/\`${pPerm}\`)`;
  }).join('\n');
}

function buildShopRolesSelectOptions() {
  return SHOP_ROLE_PACKAGES.map((r) => ({
    label: r.name,
    description: `7d: ${fmtViNum(r.prices['7d'])} | 30d: ${fmtViNum(r.prices['30d'])} | Vĩnh Viễn: ${fmtViNum(r.prices.permanent)} LT`,
    emoji_id: getRoleEmojiId(r.role_id, 'common'),
    value: String(r.role_id),
  }));
}

export function patchShopElements(origElements) {
  const els = cloneJson(origElements);
  const roleOptions = buildShopRolesSelectOptions();
  const roleDesc = buildShopRolesEmbedDesc();
  const medalEm = `<:su_medal_role:${getEmojiId('su_medal_role')}>`;

  for (const el of els) {
    if (el.id === 'sel_shop_role' || el.id === 'sel_shop_role_2') {
      el.data.data.placeholder = 'Chọn Role Quyền Năng (24 gói • 7d/30d/Vĩnh Viễn)';
      el.data.data.basic_options = cloneJson(roleOptions);
      el.data.data.who_can_press = 'user';
      el.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
      el.data.data.validated = true;
    } else if (el.id === 'msg_shop_roles' || el.id === 'msg_shop_roles_2') {
      const emb = el.data?.data?.message?.embeds?.[0];
      if (emb) {
        emb.title = `${medalEm} QUẦY ROLE QUYỀN NĂNG TIỆN ÍCH (24 GÓI)`;
        emb.description = roleDesc;
      }
    } else if (el.id === 'sel_shop_cat' || el.id === 'sel_shop_cat_2') {
      for (const opt of el.data?.data?.basic_options || []) {
        if (opt.value === 'roles') {
          opt.label = 'Role Quyền Năng (24 gói)';
        }
      }
    } else if (el.id === 'msg_shop_home' || el.id === 'msg_shop_home_2') {
      const emb = el.data?.data?.message?.embeds?.[0];
      if (emb && typeof emb.description === 'string') {
        emb.description = emb.description
          .replace(/Role Quyền Năng \(21 gói\)/g, 'Role Quyền Năng (24 gói)')
          .replace(/• 40 Role\)\./g, '• 65 Role).');
      }
    }
  }
  return els;
}

// ────────────────────────────────────────────────────────────────────────────
// 3. PATCH /shop_dacbiet — +supreme_role_box_30d (120 TT • 1/tuần)
// ────────────────────────────────────────────────────────────────────────────

const SUPREME_BOX_OPT = Object.freeze({
  label: 'Hộp Role Chí Tôn (30 Ngày) (120 TT)',
  description: 'Tối đa 1/tuần • Mở qua /use nhận +30 Ngày ngẫu nhiên 1/5 Role Chí Tôn',
  emoji_id: String(CUSTOM_EMOJIS_RAW.supreme_role_box_30d?.id || '1579212374508830780'),
  value: 'supreme_role_box_30d',
});

export function patchShopDacBietElements(origElements) {
  const els = cloneJson(origElements);
  for (const el of els) {
    if (el.id === 'root' && el.data?.description) {
      el.data.description = String(el.data.description).replace(/mua 15 món hiếm/g, 'mua 16 món hiếm');
    }
    if (el.id === 'sel_ss_buy' && el.data?.data) {
      const opts = Array.isArray(el.data.data.basic_options) ? el.data.data.basic_options : [];
      const existingIdx = opts.findIndex((o) => o.value === 'supreme_role_box_30d');
      if (existingIdx >= 0) {
        opts[existingIdx] = { ...SUPREME_BOX_OPT };
      } else {
        opts.push({ ...SUPREME_BOX_OPT });
      }
      el.data.data.basic_options = opts;
      el.data.data.placeholder = `Chọn 1 trong ${opts.length} vật phẩm Shop Đặc Biệt để mua bằng TT...`;
      el.data.data.who_can_press = 'user';
      el.data.data.who_can_press_message = AUTHOR_ONLY_WARN_MSG;
      el.data.data.validated = true;
    }
  }
  return els;
}

// ────────────────────────────────────────────────────────────────────────────
// 4. PATCH /use — Update opt_vat_pham hint with supreme_role_box_30d
// ────────────────────────────────────────────────────────────────────────────

export function patchUseElements(origElements) {
  const els = cloneJson(origElements);
  for (const el of els) {
    if (el.id === 'opt_vat_pham' && el.data?.data) {
      el.data.data.description = 'Mã hoặc tên vật phẩm (vd: supreme_role_box_30d, unique_selector_card)';
    }
  }
  return els;
}

// ────────────────────────────────────────────────────────────────────────────
// 5. PATCH /wiki — Update "40 Roles" -> "65 Roles"
// ────────────────────────────────────────────────────────────────────────────

export function patchWikiElements(origElements) {
  const els = cloneJson(origElements);
  for (const el of els) {
    if (el.id === 'wiki_portal_msg') {
      const emb = el.data?.data?.message?.embeds?.[0];
      if (emb && typeof emb.description === 'string') {
        emb.description = emb.description.replace(/\b40 Roles\b/g, '65 Roles');
      }
    }
  }
  return els;
}

// ────────────────────────────────────────────────────────────────────────────
// Strict Graph & Policy Validator
// ────────────────────────────────────────────────────────────────────────────

export function assertStrictV24Graph(elements, label) {
  const errors = [];
  if (!Array.isArray(elements) || elements.length === 0) {
    return { ok: false, errors: [`[${label}] empty elements`] };
  }

  const gvErrs = validateGraph(elements);
  if (Array.isArray(gvErrs) && gvErrs.length) {
    errors.push(...gvErrs.map((e) => `[${label}] graph: ${e}`));
  }
  for (const n of elements) {
    if (n.type === 'conditionChild' && n.data?.data?.type === 'matches_pattern') {
      const rErrs = validateRegexSafety(n.data.data.comparison_value);
      if (rErrs.length) errors.push(...rErrs.map((e) => `[${label}] regex(${n.id}): ${e}`));
    }
  }

  const nodes = elements.filter((e) => !e.source && !e.target);
  const apiNames = new Map();
  for (const n of nodes) {
    const d = n.data?.data || {};
    if (n.type === 'action' && d.type === 'api_action') {
      const nm = String(d.name || '').trim();
      if (!nm) errors.push(`[${label}] api_action ${n.id} missing name`);
      else if (apiNames.has(nm)) errors.push(`[${label}] duplicate api_action name "${nm}" (${apiNames.get(nm)} & ${n.id})`);
      else apiNames.set(nm, n.id);
    }
    if ((n.type === 'advMessageButton' && d.style !== 'LINK') || n.type === 'advMessageSelectMenu') {
      if (d.who_can_press !== 'user') {
        errors.push(`[${label}] interactive ${n.id} missing who_can_press='user' (got ${d.who_can_press})`);
      }
    }
    if (n.type === 'advMessageSelectMenu' && d.menu_type === 'basic') {
      const bo = Array.isArray(d.basic_options) ? d.basic_options : [];
      if (bo.length < 1 || bo.length > 25) {
        errors.push(`[${label}] select ${n.id} basic_options length ${bo.length} out of [1..25]`);
      }
      const vals = new Set();
      for (const opt of bo) {
        if (!opt.label || opt.label.length > 100) errors.push(`[${label}] select ${n.id} bad label "${opt.label}"`);
        if (opt.description && opt.description.length > 100) errors.push(`[${label}] select ${n.id} description > 100 chars`);
        if (vals.has(opt.value)) errors.push(`[${label}] select ${n.id} duplicate option value "${opt.value}"`);
        vals.add(opt.value);
      }
    }
    if (n.type === 'action' && d.type === 'advanced_message') {
      for (const emb of d.message?.embeds || []) {
        if (emb.description && emb.description.length > 4096) {
          errors.push(`[${label}] embed ${n.id} description length ${emb.description.length} > 4096`);
        }
        if (emb.title && UNICODE_EMOJI_RE.test(emb.title)) {
          errors.push(`[${label}] embed ${n.id} title contains Unicode emoji`);
        }
        if (emb.description && UNICODE_EMOJI_RE.test(emb.description)) {
          errors.push(`[${label}] embed ${n.id} description contains Unicode emoji`);
        }
      }
    }
  }

  return { ok: errors.length === 0, errors, nodeCount: nodes.length, totalElements: elements.length };
}

// ────────────────────────────────────────────────────────────────────────────
// CDP Client (20s timeouts, Emulation focus only, ZERO Page.bringToFront)
// ────────────────────────────────────────────────────────────────────────────

function httpReqJson(url, method = 'GET', timeoutMs = 8000) {
  return new Promise((res, rej) => {
    const u = new URL(url);
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method }, (r) => {
      let data = '';
      r.on('data', (c) => (data += c));
      r.on('end', () => {
        try { res(JSON.parse(data)); } catch (e) { rej(new Error(`Invalid JSON from ${url}: ${e.message}`)); }
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`HTTP timeout: ${url}`)));
    req.on('error', rej);
    req.end();
  });
}

async function openCdpSession() {
  let tabs = await httpReqJson('http://127.0.0.1:9222/json/list');
  let bg = tabs.find((t) => t.type === 'page' && t.url && t.url.includes('dashboard.botghost.com'));
  if (!bg) {
    await httpReqJson('http://127.0.0.1:9222/json/new?https://dashboard.botghost.com/dashboard/customcommands', 'PUT');
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      tabs = await httpReqJson('http://127.0.0.1:9222/json/list');
      bg = tabs.find((t) => t.type === 'page' && t.url && t.url.includes('dashboard.botghost.com'));
      if (bg) break;
    }
  }
  if (!bg) throw new Error('BotGhost tab not found in Edge CDP (http://127.0.0.1:9222)');

  const ws = new WebSocket(bg.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error('CDP WS open timeout')), 15000);
    ws.once('open', () => { clearTimeout(timer); res(); });
    ws.once('error', (err) => { clearTimeout(timer); rej(err); });
  });

  let cid = 1;
  const send = (method, params = {}, timeoutMs = CDP_TIMEOUT_MS) => new Promise((res, rej) => {
    const id = cid++;
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      rej(new Error(`CDP timeout (${timeoutMs}ms) on ${method}`));
    }, timeoutMs);
    function onMsg(buf) {
      const m = JSON.parse(buf.toString());
      if (m.id === id) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        if (m.error) rej(new Error(m.error.message || JSON.stringify(m.error)));
        else res(m.result);
      }
    }
    ws.on('message', onMsg);
    ws.send(JSON.stringify({ id, method, params }));
  });

  await send('Emulation.setFocusEmulationEnabled', { enabled: true });

  const evalJs = async (expression, timeoutMs = CDP_TIMEOUT_MS) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
    if (r.exceptionDetails) {
      throw new Error(`CDP eval error: ${r.exceptionDetails.text} ${JSON.stringify(r.exceptionDetails.exception || {})}`);
    }
    return r.result?.value;
  };

  return { ws, send, evalJs };
}

async function ensureBuilderMounted(cdp) {
  const probe = () => cdp.evalJs(`(() => {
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
  })()`);

  const cur = await probe();
  if (cur?.hasStore && cur?.hasCb) return cur;

  await cdp.evalJs(`(async () => {
    if (!location.pathname.includes('/dashboard/customcommands')) {
      window.history.pushState({}, '', '/dashboard/customcommands');
      window.dispatchEvent(new PopStateEvent('popstate'));
      await new Promise(r => setTimeout(r, 1500));
    }
    for (let i = 0; i < 15; i++) {
      const btn = [...document.querySelectorAll('button')].find(b => /Open builder|Start building/i.test(b.innerText || ''));
      if (btn) { btn.click(); return true; }
      if (i === 2 || i === 6) {
        const card = [...document.querySelectorAll('h3, h4, [role="button"], .cursor-pointer')].find(el => new RegExp('^/?(roles|shop|use|wiki|profile)$', 'i').test((el.innerText || '').trim()));
        if (card) card.click();
      }
      await new Promise(r => setTimeout(r, 400));
    }
    return false;
  })()`);

  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const after = await probe();
    if (after?.hasStore && after?.hasCb) return after;
  }
  throw new Error('CommandBuilder failed to mount on BotGhost tab');
}

async function fetchLiveSlashCommands(cdp, names) {
  const raw = await cdp.evalJs(`(() => {
    const rootEl = document.getElementById('root') || document.body;
    const rk = Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
    const q = [rootEl[rk]], seen = new Set();
    let store = null;
    while (q.length) {
      const n = q.shift();
      if (!n || seen.has(n)) continue;
      seen.add(n);
      if (n.memoizedProps?.store?.getState || n.stateNode?.getState) { store = n.memoizedProps?.store || n.stateNode; break; }
      if (n.child) q.push(n.child);
      if (n.sibling) q.push(n.sibling);
    }
    const bot = store.getState().data.bot;
    const slash = bot.commands?.slash?.commands || [];
    const entries = Array.isArray(slash) ? slash.map((c, idx) => [idx, c]) : Object.entries(slash);
    const wanted = new Set(${JSON.stringify(names)});
    const out = {};
    for (const [idx, c] of entries) {
      if (c && wanted.has(String(c.name || '').toLowerCase())) {
        out[String(c.name).toLowerCase()] = {
          index: Number.isNaN(Number(idx)) ? idx : Number(idx),
          id: c.id || null,
          name: c.name,
          groupId: c.groupId ?? null,
          enabled: c.enabled !== false,
          compressed_tree: c.compressed_tree,
        };
      }
    }
    return JSON.stringify({ last_save: bot.last_save, commands: out });
  })()`);
  const parsed = JSON.parse(raw);
  for (const [k, c] of Object.entries(parsed.commands)) {
    c.elements = JSON.parse(LZString.decompressFromBase64(c.compressed_tree) || 'null');
  }
  return parsed;
}

async function deployCommandViaCDP(cdp, { name, groupId, elements }) {
  const payloadJson = JSON.stringify({ name, groupId: groupId || GA_GROUP_ID, elements });
  const browserFn = async (jsonStr) => {
    const cfg = JSON.parse(jsonStr);
    const rootEl = document.getElementById('root') || document.body;
    const rk = Object.keys(rootEl).find((k) => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
    if (!rk) return { ok: false, error: 'No react root' };
    const q = [rootEl[rk]];
    const seen = new Set();
    let store = null;
    let cb = null;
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
    if (!store || !cb) return { ok: false, error: 'Missing store or CommandBuilder' };

    const listInit = store.getState().data.bot.commands.slash?.commands || [];
    let targetIdx = null;
    if (Array.isArray(listInit)) {
      const idx = listInit.findIndex((x) => x && x.name === cfg.name);
      targetIdx = idx >= 0 ? idx : null;
    } else {
      const entry = Object.entries(listInit).find(([, x]) => x && x.name === cfg.name);
      if (entry) targetIdx = Number.isNaN(Number(entry[0])) ? entry[0] : Number(entry[0]);
    }
    if (targetIdx === null) return { ok: false, error: `Command /${cfg.name} not found` };

    cb.props.setBuilderMode({
      mode: 'command',
      components: { Guild: true, Channel: true, User: true, Member: true, Interaction: true },
    });
    cb.props.setBuilderIndex(targetIdx);
    store.dispatch({ type: 'SET_GROUP_ID', payload: cfg.groupId ?? null });
    cb.props.setSelected(null);
    cb.props.setElements(cfg.elements);
    await new Promise((r) => setTimeout(r, 400));

    const fitBtn = document.querySelector('.react-flow__controls-fitview');
    if (fitBtn) fitBtn.click();
    await new Promise((r) => setTimeout(r, 200));

    const probeNode = cfg.elements.find((e) => e.type === 'action' || e.type === 'advMessageSelectMenu');
    if (probeNode) {
      cb.props.setSelected(String(probeNode.id));
      await new Promise((r) => setTimeout(r, 100));
      cb.props.setSelected(null);
      await new Promise((r) => setTimeout(r, 100));
    }

    const probBtn = [...document.querySelectorAll('button')].find((b) => /Problems|No problems/i.test(b.innerText || ''));
    const probText = probBtn ? probBtn.innerText.trim().replace(/\s+/g, ' ') : null;
    const canSave = cb.validateSave();

    if (!canSave || (probText && /Problems\s+[1-9]/.test(probText))) {
      let problemDetails = null;
      if (probBtn && /Problems\s+[1-9]/.test(probText || '')) {
        probBtn.click();
        await new Promise((r) => setTimeout(r, 250));
        problemDetails = document.body.innerText.slice(0, 2000);
      }
      return { ok: false, blocked: true, canSave, probText, problemDetails };
    }

    const beforeSave = store.getState().data.bot.last_save;
    let saveBtn = null;
    for (let w = 0; w < 15; w++) {
      saveBtn = [...document.querySelectorAll('button')].find((b) => /^Save Command$/i.test((b.innerText || '').trim()));
      if (saveBtn) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    if (saveBtn) {
      await new Promise((r) => setTimeout(r, 250));
      saveBtn.click();
    } else if (typeof cb.save === 'function') {
      await cb.save();
    } else {
      return { ok: false, error: 'Save button not found', canSave, probText };
    }

    for (let i = 0; i < 160; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const st = store.getState();
      if (st.data.bot.last_save !== beforeSave) {
        let saveRequired = st.builder.builderSaveRequired ?? st.builder.saveRequired ?? false;
        for (let settle = 0; settle < 8 && saveRequired !== false; settle++) {
          await new Promise((r) => setTimeout(r, 250));
          const stS = store.getState();
          saveRequired = stS.builder.builderSaveRequired ?? stS.builder.saveRequired ?? false;
        }
        const stDone = store.getState();
        const postList = stDone.data.bot.commands.slash?.commands || [];
        const saved = Array.isArray(postList)
          ? postList.find((x) => x && x.name === cfg.name)
          : Object.values(postList).find((x) => x && x.name === cfg.name);
        if (!saved?.compressed_tree) return { ok: false, error: 'Saved item missing compressed_tree' };
        return {
          ok: (stDone.builder.builderSaveRequired ?? stDone.builder.saveRequired ?? false) === false,
          name: cfg.name,
          probText,
          canSave: cb.validateSave(),
          builderSaveRequired: stDone.builder.builderSaveRequired ?? stDone.builder.saveRequired ?? false,
          beforeSave,
          afterSave: stDone.data.bot.last_save,
          compressed_tree: saved.compressed_tree,
        };
      }
    }
    return { ok: false, timeout: true, probText, canSave };
  };

  const expr = `(${browserFn.toString()})(${JSON.stringify(payloadJson)})`;
  const res = await cdp.evalJs(expr, CDP_SAVE_TIMEOUT_MS);
  if (!res?.ok) {
    throw new Error(`CDP deploy failed for /${name}: ${JSON.stringify(res)}`);
  }
  if (res.canSave !== true || res.builderSaveRequired !== false || !/No problems/i.test(res.probText || '')) {
    throw new Error(`Post-save UI assertion failed for /${name}: ${JSON.stringify(res)}`);
  }
  const decomp = JSON.parse(LZString.decompressFromBase64(res.compressed_tree) || 'null');
  const audit = assertStrictV24Graph(decomp, `saved:/${name}`);
  if (!audit.ok) {
    throw new Error(`Post-save LZ audit failed for /${name}: ${audit.errors.join('; ')}`);
  }
  return {
    ok: true,
    name: res.name,
    probText: res.probText,
    canSave: res.canSave,
    builderSaveRequired: res.builderSaveRequired,
    beforeSave: res.beforeSave,
    afterSave: res.afterSave,
    decompressedCount: decomp.length,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Orchestrator
// ────────────────────────────────────────────────────────────────────────────

const PATCHERS = {
  roles: patchRolesElements,
  shop: patchShopElements,
  shop_dacbiet: patchShopDacBietElements,
  use: patchUseElements,
  wiki: patchWikiElements,
};

const TARGET_NAMES = ['roles', 'shop', 'shop_dacbiet', 'use', 'wiki'];

function stripLayoutForCompare(els) {
  return els.map((e) => {
    const c = cloneJson(e);
    delete c.draggable;
    delete c.width;
    delete c.height;
    delete c.selected;
    delete c.dragging;
    delete c.positionAbsolute;
    return c;
  });
}

export function buildPatchPlan(commandsMap) {
  const results = {};
  let allOk = true;
  for (const name of TARGET_NAMES) {
    const entry = commandsMap[name];
    if (!entry?.elements) {
      results[name] = { ok: false, error: `Missing command /${name}` };
      allOk = false;
      continue;
    }
    const patched = PATCHERS[name](entry.elements);
    const secondPass = PATCHERS[name](patched);
    const beforeCmp = JSON.stringify(stripLayoutForCompare(entry.elements));
    const afterCmp = JSON.stringify(stripLayoutForCompare(patched));
    const afterStr = JSON.stringify(patched);
    const idempotent = afterCmp === JSON.stringify(stripLayoutForCompare(secondPass));
    const check = assertStrictV24Graph(patched, `plan:/${name}`);
    const ok = check.ok && idempotent;
    if (!ok) allOk = false;
    results[name] = {
      ok,
      groupId: entry.groupId || GA_GROUP_ID,
      beforeCount: entry.elements.length,
      afterCount: patched.length,
      changed: beforeCmp !== afterCmp,
      idempotent,
      compressedBytes: LZString.compressToBase64(afterStr).length,
      validationErrors: check.errors,
      elements: patched,
    };
  }
  return { ok: allOk, commands: results };
}

async function main() {
  const args = process.argv.slice(2);
  const doApply = args.includes('--apply');
  const offlineDryRun = args.includes('--offline-dry-run');

  let cdp = null;
  try {
    let sourceMode = 'offline-dry-run';
    let commandsMap = null;

    if (offlineDryRun) {
      const raw = JSON.parse(fs.readFileSync(DEFAULT_PRE_BACKUP_PATH, 'utf8'));
      commandsMap = raw.commands;
    } else {
      cdp = await openCdpSession();
      await ensureBuilderMounted(cdp);
      const live = await fetchLiveSlashCommands(cdp, TARGET_NAMES);
      commandsMap = live.commands;
      sourceMode = doApply ? 'live-cdp-apply' : 'live-cdp-dry-run';

      if (doApply) {
        fs.mkdirSync(path.dirname(DEFAULT_PRE_BACKUP_PATH), { recursive: true });
        fs.writeFileSync(
          DEFAULT_PRE_BACKUP_PATH,
          JSON.stringify({ captured_at: new Date().toISOString(), last_save: live.last_save, commands: live.commands }, null, 2),
          'utf8',
        );
      }
    }

    const plan = buildPatchPlan(commandsMap);
    const summary = {
      mode: doApply ? 'apply' : 'dry-run',
      sourceMode,
      ok: plan.ok,
      commands: Object.fromEntries(
        Object.entries(plan.commands).map(([k, v]) => [k, {
          ok: v.ok,
          beforeCount: v.beforeCount,
          afterCount: v.afterCount,
          changed: v.changed,
          idempotent: v.idempotent,
          compressedBytes: v.compressedBytes,
          validationErrors: v.validationErrors,
        }]),
      ),
    };

    if (!plan.ok) {
      console.error(JSON.stringify(summary, null, 2));
      process.exitCode = 1;
      return;
    }

    if (doApply) {
      const saved = {};
      for (const name of TARGET_NAMES) {
        const entry = plan.commands[name];
        if (!entry.changed) {
          saved[name] = { skipped: true, reason: 'already up to date' };
          continue;
        }
        await ensureBuilderMounted(cdp);
        saved[name] = await deployCommandViaCDP(cdp, {
          name,
          groupId: entry.groupId,
          elements: entry.elements,
        });
      }

      // Mandatory post-save reload audit from BotGhost server (navigate -> customcommands -> re-read Redux -> LZ-decompress)
      await cdp.evalJs(`(async () => {
        window.history.pushState({}, '', '/dashboard/customcommands');
        window.dispatchEvent(new PopStateEvent('popstate'));
        await new Promise(r => setTimeout(r, 1200));
        return true;
      })()`);
      const postLive = await fetchLiveSlashCommands(cdp, TARGET_NAMES);
      const postPlan = buildPatchPlan(postLive.commands);
      const postAudits = {};
      let postAuditOk = true;
      for (const name of TARGET_NAMES) {
        const a = assertStrictV24Graph(postLive.commands[name].elements, `post-reload:/${name}`);
        postAudits[name] = {
          ok: a.ok,
          elements: postLive.commands[name].elements.length,
          pendingChanges: postPlan.commands[name].changed,
          errors: a.errors,
        };
        if (!a.ok || postPlan.commands[name].changed) postAuditOk = false;
      }

      summary.saved = saved;
      summary.postReloadAudit = postAudits;
      summary.postReloadAuditOk = postAuditOk;
      if (!postAuditOk) {
        console.error(JSON.stringify(summary, null, 2));
        process.exitCode = 1;
        return;
      }
    }

    console.log(JSON.stringify(summary, null, 2));
  } finally {
    try { cdp?.ws?.close(); } catch {}
  }
  process.exit(process.exitCode || 0);
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  main().catch((err) => {
    console.error('[deploy_v2_4_roles_botghost ERROR]', err);
    process.exit(1);
  });
}
