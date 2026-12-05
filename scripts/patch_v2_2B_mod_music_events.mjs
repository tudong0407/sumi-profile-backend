/**
 * scripts/patch_v2_2B_mod_music_events.mjs
 * Ver 2.2B Track 3B — Offline BotGhost Builder, Patcher & Strict Validator for:
 *   - All 24 Enabled Mod / Ticket / Shop / Giveaway / Sticky / Music Slash Commands
 *   - Disabled Slash Command `/update` (`enabled: false`, zero silent `err_wait` dead-ends)
 *   - Custom Events `[14] GA — Finalize & DM`, `[18] Music TrackStart Auto-Update`, `[19] Music AutoLeave (2 Phút)`
 *   - Variable Patches (`ticket_ma_don_hang`, `case_count`, `sticky_v2_reactions`)
 *
 * Usage:
 *   node scripts/patch_v2_2B_mod_music_events.mjs --verify
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';
import {
  validateGraph,
  validateRegexSafety,
  VALID_CONDITION_CHILD_TYPES,
} from './ga_builder_lib.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

export const DEFAULT_SLASH_DUMP_PATH =
  'C:/Users/Fuyumi-ASUSF16/.gemini/antigravity/brain/6c4e030b-fb59-4575-8414-9779337f61d9/scratch/botghost_v2_2B_live_dump.json';
export const DEFAULT_BACKUP_PATH = path.resolve(
  REPO_ROOT,
  'tmp/botghost_v2_2_latency_sweep_pre_backup.json',
);
export const DEFAULT_AUDIT_PATH =
  'C:/Users/Fuyumi-ASUSF16/.gemini/antigravity/brain/6c4e030b-fb59-4575-8414-9779337f61d9/scratch/botghost_full_audit.json';
export const DEFAULT_OUTPUT_PATH = path.resolve(
  REPO_ROOT,
  'tmp/v2_2B_patched_mod_events.json',
);

// ============================================================================
// SuMi Family (1026096141273661450) — Canonical Role & Identity Constants
// ============================================================================
export const SUMI_GUILD_ID = '1026096141273661450';
export const FUYUMI_ID = '757091869183311872';
export const OWNER_ID = '511187329889861651';
export const BOT_ID = '916469360401453067';

// Default Exemption & Senior Staff Boundary: >= « Huyền Thiên Hồ Sứ » (pos >= 137)
export const ROLE_DOT = '1487172968105640069';          // pos 142: .
export const ROLE_HUYEN_CHU = '1468649836856344689';    // pos 141: « Huyễn Chủ »
export const ROLE_TUYET_NGUYET = '1519354498412314785'; // pos 140: « Tuyết Nguyệt Yêu Hồ »
export const ROLE_SEU_DEP = '1521913861660344320';      // pos 139: Sêu sêu đẹp
export const ROLE_HUYEN_THIEN = '1027173664069795921';  // pos 137: « Huyền Thiên Hồ Sứ »

export const POS_137_ROLES = [
  ROLE_DOT,
  ROLE_HUYEN_CHU,
  ROLE_TUYET_NGUYET,
  ROLE_SEU_DEP,
  ROLE_HUYEN_THIEN,
];
export const POS_137_CSV = POS_137_ROLES.join(',');

// Sub-137 Staff / Mod / Punish / Shop Roles
export const ROLE_HUYET_NGUYET = '1468632899971584234';   // pos 133: « Huyết Nguyệt Yêu Hồ »
export const ROLE_CACH_LY = '1474776271883079681';        // pos 127: Cách Ly
export const ROLE_CHAP_PHAP = '1264915703438381099';      // pos 124: « Chấp Pháp Linh Hồ » (MOD_MEM, KICK, BAN)
export const ROLE_TIEU_BANG = '1467018309059870812';      // pos 123: « Tiểu Băng Hồ » (MOD_MEM, KICK — NO BAN!)
export const ROLE_SHOP = '1487300505603407942';           // pos 51:  « Shop »
export const ROLE_SUPPORTER = '1495111239125438526';      // pos 50:  « Supporter »
export const ROLE_TOS_SHOP = '1517780267996152029';       // pos 49:  « TOS - Shop »
export const ROLE_BLOCK_SHOPPING = '1511043534805930015'; // pos 8:   Block-Shopping

export const SUB_137_MOD_ROLES = [ROLE_HUYET_NGUYET, ROLE_CHAP_PHAP, ROLE_TIEU_BANG];
export const SUB_137_MOD_CSV = SUB_137_MOD_ROLES.join(',');

export const TICKET_CATEGORIES_REGEX =
  '^(1487302682480738314|1511038561363955863|1026338555120844860|1487301774867173536|1513548661165133914)$';

export const ROLE_META = {
  [ROLE_DOT]: { id: ROLE_DOT, name: '.', color: 0 },
  [ROLE_HUYEN_CHU]: { id: ROLE_HUYEN_CHU, name: '« Huyễn Chủ »', color: 54527 },
  [ROLE_TUYET_NGUYET]: { id: ROLE_TUYET_NGUYET, name: '« Tuyết Nguyệt Yêu Hồ »', color: 11134975 },
  [ROLE_SEU_DEP]: { id: ROLE_SEU_DEP, name: 'Sêu sêu đẹp', color: 0 },
  [ROLE_HUYEN_THIEN]: { id: ROLE_HUYEN_THIEN, name: '« Huyền Thiên Hồ Sứ »', color: 77190 },
  [ROLE_HUYET_NGUYET]: { id: ROLE_HUYET_NGUYET, name: '« Huyết Nguyệt Yêu Hồ »', color: 15598215 },
  [ROLE_CHAP_PHAP]: { id: ROLE_CHAP_PHAP, name: '« Chấp Pháp Linh Hồ »', color: 1211633 },
  [ROLE_TIEU_BANG]: { id: ROLE_TIEU_BANG, name: '« Tiểu Băng Hồ »', color: 1038038 },
  [ROLE_SHOP]: { id: ROLE_SHOP, name: '« Shop »', color: 0 },
  [ROLE_SUPPORTER]: { id: ROLE_SUPPORTER, name: '« Supporter »', color: 16735702 },
};

// ============================================================================
// Canonical Node Options (Verified against BotGhost CommandBuilder Live Bundle)
// ============================================================================
export const CANONICAL_ADV_MSG_NODE_OPTIONS = {
  title: 'Send or Edit a Message',
  description: 'Send or edit a message with optional buttons and select menus.',
  icon: {
    prefix: 'fas',
    iconName: 'reply',
    icon: [
      512,
      512,
      [],
      'f3e5',
      'M8.309 189.836L184.313 37.851C199.719 24.546 224 35.347 224 56.015v80.053c160.629 1.839 288 34.032 288 186.258 0 61.441-39.581 122.309-83.333 154.132-13.653 9.931-33.111-2.533-28.077-18.631 45.344-145.012-21.507-183.51-176.59-185.742V360c0 20.7-24.3 31.453-39.687 18.164l-176.004-152c-11.071-9.562-11.086-26.753 0-36.328z',
    ],
  },
  isActionBlock: false,
};

export const CANONICAL_WAIT_NODE_OPTIONS = {
  title: 'Wait before running another action',
  description: 'Pause for a moment, or carry on later (hours or days, even after a restart)',
  icon: {
    prefix: 'fas',
    iconName: 'hourglass',
    icon: [
      384,
      512,
      [],
      'f254',
      'M360 64c13.255 0 24-10.745 24-24V24c0-13.255-10.745-24-24-24H24C10.745 0 0 10.745 0 24v16c0 13.255 10.745 24 24 24 0 90.965 51.016 167.734 120.842 192C75.016 280.266 24 357.035 24 448c-13.255 0-24 10.745-24 24v16c0 13.255 10.745 24 24 24h336c13.255 0 24-10.745 24-24v-16c0-13.255-10.745-24-24-24 0-90.965-51.016-167.734-120.842-192C308.984 231.734 360 154.965 360 64z',
    ],
  },
  isActionBlock: false,
};

export const CANONICAL_SET_VAR_NODE_OPTIONS = {
  title: 'Set Variable',
  description: 'Set the value of a custom variable',
  icon: {
    prefix: 'fas',
    iconName: 'equals',
    icon: [
      448,
      512,
      [],
      'f52c',
      'M416 304H32c-17.67 0-32 14.33-32 32v32c0 17.67 14.33 32 32 32h384c17.67 0 32-14.33 32-32v-32c0-17.67-14.33-32-32-32zm0-192H32c-17.67 0-32 14.33-32 32v32c0 17.67 14.33 32 32 32h384c17.67 0 32-14.33 32-32v-32c0-17.67-14.33-32-32-32z',
    ],
  },
  isActionBlock: false,
};

export const CANONICAL_DELETE_VAR_NODE_OPTIONS = {
  title: 'Delete Variable',
  description: 'Delete the value of a custom variable',
  icon: {
    prefix: 'fas',
    iconName: 'times',
    icon: [
      352,
      512,
      [],
      'f00d',
      'M242.72 256l100.07-100.07c12.28-12.28 12.28-32.19 0-44.48l-22.24-22.24c-12.28-12.28-32.19-12.28-44.48 0L176 189.28 75.93 89.21c-12.28-12.28-32.19-12.28-44.48 0L9.21 111.45c-12.28 12.28-12.28 32.19 0 44.48L109.28 256 9.21 356.07c-12.28 12.28-12.28 32.19 0 44.48l22.24 22.24c12.28 12.28 32.2 12.28 44.48 0L176 322.72l100.07 100.07c12.28 12.28 32.2 12.28 44.48 0l22.24-22.24c12.28-12.28 12.28-32.19 0-44.48L242.72 256z',
    ],
  },
  isActionBlock: false,
};

export const CANONICAL_CMP_COND_OPTIONS = {
  title: 'Comparison Condition',
  description: 'Run actions based on the difference between two values.',
  isActionBlock: false,
};

export const CANONICAL_PERMS_COND_OPTIONS = {
  title: 'Permissions Condition',
  description: 'Run actions based on the server permissions of a user.',
  icon: {
    prefix: 'fas',
    iconName: 'lock',
    icon: [
      448,
      512,
      [],
      'f023',
      'M400 224h-24v-72C376 68.2 307.8 0 224 0S72 68.2 72 152v72H48c-26.5 0-48 21.5-48 48v192c0 26.5 21.5 48 48 48h352c26.5 0 48-21.5 48-48V272c0-26.5-21.5-48-48-48zm-104 0H152v-72c0-39.7 32.3-72 72-72s72 32.3 72 72v72z',
    ],
  },
  isActionBlock: false,
};

export const CANONICAL_ROLE_COND_OPTIONS = {
  title: 'Role Condition',
  description: 'Run actions based on the roles of the user.',
  icon: {
    prefix: 'fas',
    iconName: 'users',
    icon: [
      640,
      512,
      [],
      'f0c0',
      'M96 224c35.3 0 64-28.7 64-64s-28.7-64-64-64-64 28.7-64 64 28.7 64 64 64zm448 0c35.3 0 64-28.7 64-64s-28.7-64-64-64-64 28.7-64 64 28.7 64 64 64zm32 32h-64c-17.6 0-33.5 7.1-45.1 18.6 40.3 22.1 68.9 62 75.1 109.4h66c17.7 0 32-14.3 32-32v-32c0-35.3-28.7-64-64-64zm-256 0c61.9 0 112-50.1 112-112S381.9 32 208 82.1 208 144s50.1 112 112 112zm76.8 32h-8.3c-20.8 10-43.9 16-68.5 16s-47.6-6-68.5-16h-8.3C179.6 288 128 339.6 128 403.2V432c0 26.5 21.5 48 48 48h288c26.5 0 48-21.5 48-48v-28.8c0-63.6-51.6-115.2-115.2-115.2zm-223.7-13.4C161.5 263.1 145.6 256 128 256H64c-35.3 0-64 28.7-64 64v32c0 17.7 14.3 32 32 32h65.9c6.3-47.4 34.9-87.3 75.2-109.4z',
    ],
  },
  isActionBlock: false,
};

// ============================================================================
// Graph Manipulation Utilities
// ============================================================================
function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function rewriteStringsDeep(value, fn) {
  if (typeof value === 'string') return fn(value);
  if (Array.isArray(value)) return value.map((item) => rewriteStringsDeep(item, fn));
  if (isPlainObject(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = rewriteStringsDeep(v, fn);
    }
    return out;
  }
  return value;
}

function splitElements(elements) {
  const nodes = [];
  const edges = [];
  for (const el of elements) {
    if (el && el.source && el.target) edges.push(el);
    else if (el) nodes.push(el);
  }
  return { nodes, edges };
}

function makeCustomEdge(source, target, sourceHandle = 'action', targetHandle = 'action') {
  const sh = sourceHandle || '';
  const th = targetHandle || '';
  return {
    source,
    target,
    ...(sourceHandle ? { sourceHandle } : {}),
    ...(targetHandle ? { targetHandle } : {}),
    type: 'custom',
    animated: false,
    arrowHeadType: 'arrowclosed',
    id: `reactflow__edge-${source}${sh}-${target}${th}`,
  };
}

function makeStepEdge(source, target, sourceHandle = undefined, targetHandle = undefined) {
  const sh = sourceHandle || '';
  const th = targetHandle || '';
  return {
    source,
    target,
    ...(sourceHandle ? { sourceHandle } : {}),
    ...(targetHandle ? { targetHandle } : {}),
    type: 'step',
    animated: false,
    arrowHeadType: 'arrowclosed',
    id: `reactflow__edge-${source}${sh}-${target}${th}`,
  };
}

function addEdgeDedup(edges, edge) {
  const key = `${edge.source}|${edge.sourceHandle || ''}|${edge.target}|${edge.targetHandle || ''}`;
  if (edges.some((e) => `${e.source}|${e.sourceHandle || ''}|${e.target}|${e.targetHandle || ''}` === key)) {
    return;
  }
  const ids = new Set(edges.map((e) => e.id));
  let finalId = edge.id;
  let seq = 2;
  while (ids.has(finalId)) {
    finalId = `${edge.id}_${seq++}`;
  }
  edges.push({ ...edge, id: finalId });
}

function removeNodesAndEdges(elements, removeIds) {
  const rm = new Set(removeIds);
  return elements.filter((el) => {
    if (el.source && el.target) return !rm.has(el.source) && !rm.has(el.target);
    return !rm.has(el.id);
  });
}

function bypassAndRemoveNode(elements, removeId) {
  const hasNode = elements.some((el) => !el.source && el.id === removeId);
  if (!hasNode) return elements;
  const { nodes, edges } = splitElements(elements);
  const incoming = edges.filter((e) => e.target === removeId);
  const outgoing = edges.filter((e) => e.source === removeId && e.sourceHandle !== 'components_source');
  const keptNodes = nodes.filter((n) => n.id !== removeId);
  const keptEdges = edges.filter((e) => e.source !== removeId && e.target !== removeId);
  for (const inc of incoming) {
    for (const out of outgoing) {
      if (inc.source === out.target) continue;
      addEdgeDedup(
        keptEdges,
        makeCustomEdge(inc.source, out.target, inc.sourceHandle || 'action', out.targetHandle || 'action'),
      );
    }
  }
  return [...keptNodes, ...keptEdges];
}

function makeWaitNode(id, seconds = '1', pos = { x: 0, y: 0 }) {
  return {
    id,
    type: 'action',
    draggable: true,
    position: pos,
    width: 330,
    height: 100,
    data: {
      node_options: clone(CANONICAL_WAIT_NODE_OPTIONS),
      data: {
        type: 'wait_action',
        seconds: String(seconds),
        success_handles: false,
        validated: true,
        linked: true,
      },
      validated: true,
    },
  };
}

function fixWaitNodeInPlace(node, seconds = '1') {
  if (!node?.data?.data) return;
  const d = node.data.data;
  delete d.time;
  delete d.unit;
  d.type = 'wait_action';
  d.seconds = String(seconds);
  d.success_handles = false;
  d.validated = true;
  d.linked = true;
  if (!node.data.node_options?.icon) {
    node.data.node_options = clone(CANONICAL_WAIT_NODE_OPTIONS);
  }
  node.data.validated = true;
}

function makeEphemeralTextReply(id, content, pos = { x: 0, y: 0 }) {
  return {
    id,
    type: 'action',
    draggable: true,
    position: pos,
    width: 360,
    height: 100,
    data: {
      node_options: clone(CANONICAL_ADV_MSG_NODE_OPTIONS),
      data: {
        type: 'advanced_message',
        messageType: 'basic',
        useComponentsV2: false,
        target: { reply: true },
        ephemeral: true,
        message_hidden: true,
        stay_hidden: true,
        success_handles: false,
        message: {
          content,
          embeds: [],
        },
        components: [],
        componentsV2Data: null,
        reactions: '',
        validated: true,
        linked: true,
      },
      validated: true,
    },
  };
}

function makeEphemeralEmbedReply(
  id,
  {
    title = '<:ui_warn:1574471892511891537> Thông báo hệ thống',
    description = '',
    color = '#EF4444',
    footerText = 'Nhiễm Nhiễm • SuMi Family',
  },
  pos = { x: 0, y: 0 },
) {
  return {
    id,
    type: 'action',
    draggable: true,
    position: pos,
    width: 380,
    height: 105,
    data: {
      node_options: clone(CANONICAL_ADV_MSG_NODE_OPTIONS),
      data: {
        type: 'advanced_message',
        messageType: 'basic',
        useComponentsV2: false,
        target: { reply: true },
        ephemeral: true,
        message_hidden: true,
        stay_hidden: true,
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
              image: { url: '' },
              footer: { text: footerText, icon_url: '' },
            },
          ],
        },
        components: [],
        componentsV2Data: null,
        reactions: '',
        validated: true,
        linked: true,
      },
      validated: true,
    },
  };
}

function makeEphemeralV2Reply(id, content, accentColor = '#EF4444', pos = { x: 0, y: 0 }) {
  const cId = `${id}_c`;
  const tId = `${id}_t`;
  return {
    id,
    type: 'action',
    draggable: true,
    position: pos,
    width: 420,
    height: 105,
    data: {
      node_options: clone(CANONICAL_ADV_MSG_NODE_OPTIONS),
      data: {
        type: 'advanced_message',
        messageType: 'basic',
        useComponentsV2: true,
        target: { reply: true },
        ephemeral: true,
        message_hidden: true,
        stay_hidden: true,
        success_handles: false,
        message: { content: '', embeds: [] },
        components: [],
        componentsV2Data: {
          version: 2,
          components: [
            { id: cId, type: 'container', parent_id: null, data: { accent_color: accentColor, spoiler: false } },
            { id: tId, type: 'text', parent_id: cId, data: { content, allowed_mentions: [] } },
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
        validated: true,
        linked: true,
      },
      validated: true,
    },
  };
}

function makeCmpBlock(
  nodes,
  edges,
  condId,
  baseValue,
  branches,
  elseId,
  pos = { x: 0, y: 0 },
) {
  nodes.push({
    id: condId,
    type: 'condition',
    draggable: true,
    position: pos,
    width: 350,
    height: 100,
    data: {
      node_options: clone(CANONICAL_CMP_COND_OPTIONS),
      data: {
        type: 'condition',
        condition_type: 'comparison',
        base_value: baseValue,
        multiple: false,
        target: { self: true },
        validated: true,
        linked: true,
      },
      validated: true,
    },
  });

  branches.forEach((b, idx) => {
    nodes.push({
      id: b.id,
      type: 'conditionChild',
      draggable: true,
      position: { x: pos.x - 200 + idx * 180, y: pos.y + 150 },
      width: 260,
      height: 95,
      data: {
        node_options: { type: 'comparison' },
        data: {
          type: b.op || 'equal_to',
          comparison_value: b.value,
          ignoreCase: Boolean(b.ignoreCase),
          option: '',
          not: false,
          validated: true,
        },
        validated: true,
      },
    });
    addEdgeDedup(edges, makeStepEdge(condId, b.id));
  });

  if (elseId) {
    nodes.push({
      id: elseId,
      type: 'conditionChild',
      draggable: true,
      position: { x: pos.x + 220, y: pos.y + 150 },
      width: 240,
      height: 95,
      data: {
        node_options: { type: 'comparison' },
        data: {
          type: 'else',
          validated: true,
        },
        validated: true,
      },
    });
    addEdgeDedup(edges, makeStepEdge(condId, elseId));
  }
}

function makePermsBlock(
  nodes,
  edges,
  condId,
  targetSpec,
  permissionsList,
  hasId,
  elseId,
  pos = { x: 0, y: 0 },
) {
  nodes.push({
    id: condId,
    type: 'condition',
    draggable: true,
    position: pos,
    width: 350,
    height: 100,
    data: {
      node_options: clone(CANONICAL_PERMS_COND_OPTIONS),
      data: {
        type: 'condition',
        condition_type: 'permissions',
        multiple: false,
        target: targetSpec,
        validated: true,
        linked: true,
      },
      validated: true,
    },
  });
  nodes.push({
    id: hasId,
    type: 'conditionChild',
    draggable: true,
    position: { x: pos.x - 180, y: pos.y + 150 },
    width: 260,
    height: 95,
    data: {
      node_options: { type: 'permissions' },
      data: {
        type: 'has_one',
        permissions: permissionsList,
        validated: true,
      },
      validated: true,
    },
  });
  addEdgeDedup(edges, makeStepEdge(condId, hasId));

  nodes.push({
    id: elseId,
    type: 'conditionChild',
    draggable: true,
    position: { x: pos.x + 180, y: pos.y + 150 },
    width: 240,
    height: 95,
    data: {
      node_options: { type: 'permissions' },
      data: {
        type: 'else',
        validated: true,
      },
      validated: true,
    },
  });
  addEdgeDedup(edges, makeStepEdge(condId, elseId));
}

function makeRoleBlock(
  nodes,
  edges,
  condId,
  targetSpec,
  roleBranches,
  elseId,
  pos = { x: 0, y: 0 },
) {
  nodes.push({
    id: condId,
    type: 'condition',
    draggable: true,
    position: pos,
    width: 350,
    height: 100,
    data: {
      node_options: clone(CANONICAL_ROLE_COND_OPTIONS),
      data: {
        type: 'condition',
        condition_type: 'role',
        multiple: false,
        target: targetSpec,
        validated: true,
        linked: true,
      },
      validated: true,
    },
  });

  roleBranches.forEach((rb, idx) => {
    nodes.push({
      id: rb.id,
      type: 'conditionChild',
      draggable: true,
      position: { x: pos.x - 220 + idx * 180, y: pos.y + 150 },
      width: 260,
      height: 95,
      data: {
        node_options: { type: 'role' },
        data: {
          id: rb.roleCsv,
          name: rb.label || '',
          option: 'channel',
          any_of: true,
          all_of: false,
          not: false,
          validated: true,
        },
        validated: true,
      },
    });
    addEdgeDedup(edges, makeStepEdge(condId, rb.id));
  });

  nodes.push({
    id: elseId,
    type: 'conditionChild',
    draggable: true,
    position: { x: pos.x + 220, y: pos.y + 150 },
    width: 240,
    height: 95,
    data: {
      node_options: { type: 'role' },
      data: {
        type: 'else',
        validated: true,
      },
      validated: true,
    },
  });
  addEdgeDedup(edges, makeStepEdge(condId, elseId));
}

function ensureAllowedRoles(rootNode, roleIdsToAdd, roleIdsToRemove = []) {
  const perms = rootNode?.data?.data?.permissions;
  if (!perms) return;
  const rm = new Set(roleIdsToRemove.map(String));
  const kept = (perms.allowed_roles || []).filter((r) => !rm.has(String(r.id)));
  const existing = new Set(kept.map((r) => String(r.id)));
  for (const rid of roleIdsToAdd) {
    if (!existing.has(String(rid))) {
      kept.push(clone(ROLE_META[rid] || { id: String(rid), name: '', color: 0 }));
      existing.add(String(rid));
    }
  }
  perms.allowed_roles = kept;
}

function normalizeEphemeralTopLevel(node) {
  const d = node?.data?.data;
  if (!d || d.type !== 'advanced_message') return;
  if (d.target && d.target.ephemeral === true) {
    delete d.target.ephemeral;
    d.ephemeral = true;
    d.message_hidden = true;
    d.stay_hidden = true;
  } else if (d.message_hidden === true || d.stay_hidden === true || d.ephemeral === true) {
    d.ephemeral = true;
    d.message_hidden = true;
    d.stay_hidden = true;
  }
}

function normalizeEmbedSchema(emb) {
  if (!emb || typeof emb !== 'object') return;
  if (typeof emb.title !== 'string') emb.title = '';
  if (typeof emb.description !== 'string') emb.description = '';
  if (typeof emb.color === 'string') emb.color = emb.color.trim();
  else emb.color = '#5865F2';
  if (typeof emb.url !== 'string') emb.url = '';
  if (!emb.thumbnail || typeof emb.thumbnail !== 'object') {
    emb.thumbnail = { url: typeof emb.thumbnail === 'string' ? emb.thumbnail : '' };
  } else if (typeof emb.thumbnail.url !== 'string') {
    emb.thumbnail.url = '';
  }
  if (!emb.image || typeof emb.image !== 'object') {
    emb.image = { url: typeof emb.image === 'string' ? emb.image : '' };
  } else if (typeof emb.image.url !== 'string') {
    emb.image.url = '';
  }
  if (!emb.footer || typeof emb.footer !== 'object') {
    emb.footer = {
      text: typeof emb.footer === 'string' ? emb.footer : '',
      icon_url: typeof emb.footerIcon === 'string' ? emb.footerIcon : '',
    };
  } else {
    if (typeof emb.footer.text !== 'string') emb.footer.text = '';
    if (typeof emb.footer.icon_url !== 'string') emb.footer.icon_url = '';
    if (emb.footer.icon_url && !emb.footer.text) emb.footer.icon_url = '';
  }
}

function finalizeElementsValidation(elements) {
  for (const el of elements) {
    if (!el || el.source) continue;
    delete el.__selected;
    delete el.selected;
    delete el.dragging;
    if (el.data) {
      delete el.data.__selected;
      el.data.validated = true;
      if (el.data.data && typeof el.data.data === 'object') {
        el.data.data.validated = true;
        normalizeEphemeralTopLevel(el);
        if (el.type === 'action' && el.data.data.type === 'advanced_message') {
          if (!el.data.node_options?.icon) {
            el.data.node_options = clone(CANONICAL_ADV_MSG_NODE_OPTIONS);
          }
          if (!el.data.data.useComponentsV2 && Array.isArray(el.data.data.message?.embeds)) {
            for (const emb of el.data.data.message.embeds) {
              normalizeEmbedSchema(emb);
            }
          }
          if (el.data.data.useComponentsV2 && Array.isArray(el.data.data.componentsV2Data?.components)) {
            for (const comp of el.data.data.componentsV2Data.components) {
              if (comp?.type === 'container' && typeof comp.data?.accent_color === 'string') {
                comp.data.accent_color = comp.data.accent_color.trim();
              }
            }
          }
        }
      }
    }
  }
  return elements;
}

function computeCompressedAndHash(elements) {
  const compressed_tree = LZString.compressToBase64(JSON.stringify(elements));
  const actions_hash = crypto.createHash('sha256').update(compressed_tree).digest('base64');
  return { compressed_tree, actions_hash };
}

/**
 * Reusable Caller Senior-Authority Gate:
 *   Fuyumi (757091869183311872) OR Owner (511187329889861651)
 *   OR Permissions(ADMINISTRATOR)
 *   OR Role(allowedRoleCsv)
 * Connects `entrySource` -> gate -> `allowTargetId` (on match) or `denyTargetId` (on else).
 */
function attachCallerAuthorityGate(
  nodes,
  edges,
  prefix,
  allowedRoleCsv,
  allowTargetId,
  denyTargetId,
  pos = { x: 0, y: 0 },
) {
  const uidCond = `${prefix}_uid_cond`;
  const uidFuyumi = `${prefix}_uid_fuyumi`;
  const uidOwner = `${prefix}_uid_owner`;
  const uidElse = `${prefix}_uid_else`;
  makeCmpBlock(
    nodes,
    edges,
    uidCond,
    '{user_id}',
    [
      { id: uidFuyumi, value: FUYUMI_ID },
      { id: uidOwner, value: OWNER_ID },
    ],
    uidElse,
    pos,
  );
  addEdgeDedup(edges, makeCustomEdge(uidFuyumi, allowTargetId));
  addEdgeDedup(edges, makeCustomEdge(uidOwner, allowTargetId));

  const permCond = `${prefix}_perm_cond`;
  const permHas = `${prefix}_perm_admin`;
  const permElse = `${prefix}_perm_else`;
  makePermsBlock(
    nodes,
    edges,
    permCond,
    { self: true },
    ['ADMINISTRATOR'],
    permHas,
    permElse,
    { x: pos.x, y: pos.y + 320 },
  );
  addEdgeDedup(edges, makeCustomEdge(uidElse, permCond));
  addEdgeDedup(edges, makeCustomEdge(permHas, allowTargetId));

  const roleCond = `${prefix}_role_cond`;
  const roleHas = `${prefix}_role_has`;
  const roleElse = `${prefix}_role_else`;
  makeRoleBlock(
    nodes,
    edges,
    roleCond,
    { self: true },
    [{ id: roleHas, roleCsv: allowedRoleCsv, label: 'Authorized Roles' }],
    roleElse,
    { x: pos.x, y: pos.y + 640 },
  );
  addEdgeDedup(edges, makeCustomEdge(permElse, roleCond));
  addEdgeDedup(edges, makeCustomEdge(roleHas, allowTargetId));
  addEdgeDedup(edges, makeCustomEdge(roleElse, denyTargetId));

  return uidCond;
}

/**
 * Reusable Moderation Target Immunity + Caller-vs-Target Mod Rank Hierarchy DAG:
 *   1. Blocks self-targeting (`{targetVar} == {user_id}`)
 *   2. Blocks supreme/protected User IDs: Fuyumi (`757091869183311872`), Owner (`511187329889861651`), Bot (`916469360401453067`)
 *   3. Blocks target with `ADMINISTRATOR` permission
 *   4. Blocks target holding ANY `pos >= 137` role (`POS_137_CSV`)
 *   5. Evaluates caller rank vs target mod rank (`133, 124, 123`):
 *      - Caller is Fuyumi / Owner / `ADMINISTRATOR` / `pos >= 137` -> allowed on any `< 137` target
 *      - Caller has `Huyết Nguyệt` (`pos=133`) -> blocked if target has `133`, else allowed
 *      - Caller has `Chấp Pháp` (`pos=124`) -> blocked if target has `133,124`, else allowed
 *      - Caller has `Tiểu Băng` (`pos=123`) -> blocked if target has `133,124,123`, else allowed
 *      - Else -> caller unauthorized deny
 */
function attachModerationHierarchyGuard(
  nodes,
  edges,
  prefix,
  targetVarExpr,
  execTargetId,
  pos = { x: 0, y: 200 },
) {
  const denySelfMsg = `${prefix}_deny_self_msg`;
  const denyImmuneMsg = `${prefix}_deny_immune_msg`;
  const denyRankMsg = `${prefix}_deny_rank_msg`;
  const denyCallerMsg = `${prefix}_deny_caller_msg`;

  nodes.push(
    makeEphemeralTextReply(
      denySelfMsg,
      '<:ui_warn:1574471892511891537> **Bạn không thể tự thực hiện lệnh quản trị này lên chính mình!**',
      { x: pos.x - 520, y: pos.y + 180 },
    ),
    makeEphemeralTextReply(
      denyImmuneMsg,
      '<:ui_warn:1574471892511891537> **Không thể thực thi lệnh này lên Tiểu thư Fuyumi, Chủ Server, Bot hoặc Quản Trị Viên Cấp Cao (`>= Huyền Thiên Hồ Sứ`)!**',
      { x: pos.x - 520, y: pos.y + 520 },
    ),
    makeEphemeralTextReply(
      denyRankMsg,
      '<:ui_warn:1574471892511891537> **Cấp bậc Mod của bạn không thể tác động lên đồng cấp hoặc cấp trên!**',
      { x: pos.x - 520, y: pos.y + 920 },
    ),
    makeEphemeralTextReply(
      denyCallerMsg,
      '<:ui_warn:1574471892511891537> **Bạn không có quyền sử dụng lệnh quản trị này!**',
      { x: pos.x + 520, y: pos.y + 920 },
    ),
  );

  // Step 1: Target User ID checks (self, Fuyumi, Owner, Bot)
  const tUidCond = `${prefix}_t_uid_cond`;
  const bSelf = `${prefix}_t_is_self`;
  const bFuyumi = `${prefix}_t_is_fuyumi`;
  const bOwner = `${prefix}_t_is_owner`;
  const bBot = `${prefix}_t_is_bot`;
  const bUidElse = `${prefix}_t_uid_else`;
  makeCmpBlock(
    nodes,
    edges,
    tUidCond,
    targetVarExpr,
    [
      { id: bSelf, value: '{user_id}' },
      { id: bFuyumi, value: FUYUMI_ID },
      { id: bOwner, value: OWNER_ID },
      { id: bBot, value: BOT_ID },
    ],
    bUidElse,
    pos,
  );
  addEdgeDedup(edges, makeCustomEdge(bSelf, denySelfMsg));
  addEdgeDedup(edges, makeCustomEdge(bFuyumi, denyImmuneMsg));
  addEdgeDedup(edges, makeCustomEdge(bOwner, denyImmuneMsg));
  addEdgeDedup(edges, makeCustomEdge(bBot, denyImmuneMsg));

  // Step 2: Target ADMINISTRATOR permission check
  const tPermCond = `${prefix}_t_perm_cond`;
  const tPermAdmin = `${prefix}_t_perm_admin`;
  const tPermElse = `${prefix}_t_perm_else`;
  makePermsBlock(
    nodes,
    edges,
    tPermCond,
    { variable: targetVarExpr },
    ['ADMINISTRATOR'],
    tPermAdmin,
    tPermElse,
    { x: pos.x, y: pos.y + 300 },
  );
  addEdgeDedup(edges, makeCustomEdge(bUidElse, tPermCond));
  addEdgeDedup(edges, makeCustomEdge(tPermAdmin, denyImmuneMsg));

  // Step 3: Target pos >= 137 role immunity check
  const tRole137Cond = `${prefix}_t_role137_cond`;
  const tRole137Has = `${prefix}_t_role137_has`;
  const tRole137Else = `${prefix}_t_role137_else`;
  makeRoleBlock(
    nodes,
    edges,
    tRole137Cond,
    { variable: targetVarExpr },
    [{ id: tRole137Has, roleCsv: POS_137_CSV, label: 'Target >= 137' }],
    tRole137Else,
    { x: pos.x, y: pos.y + 600 },
  );
  addEdgeDedup(edges, makeCustomEdge(tPermElse, tRole137Cond));
  addEdgeDedup(edges, makeCustomEdge(tRole137Has, denyImmuneMsg));

  // Step 4: Caller authority tier check
  const cUidCond = `${prefix}_c_uid_cond`;
  const cFuyumi = `${prefix}_c_is_fuyumi`;
  const cOwner = `${prefix}_c_is_owner`;
  const cUidElse = `${prefix}_c_uid_else`;
  makeCmpBlock(
    nodes,
    edges,
    cUidCond,
    '{user_id}',
    [
      { id: cFuyumi, value: FUYUMI_ID },
      { id: cOwner, value: OWNER_ID },
    ],
    cUidElse,
    { x: pos.x, y: pos.y + 900 },
  );
  addEdgeDedup(edges, makeCustomEdge(tRole137Else, cUidCond));
  addEdgeDedup(edges, makeCustomEdge(cFuyumi, execTargetId));
  addEdgeDedup(edges, makeCustomEdge(cOwner, execTargetId));

  const cPermCond = `${prefix}_c_perm_cond`;
  const cPermAdmin = `${prefix}_c_perm_admin`;
  const cPermElse = `${prefix}_c_perm_else`;
  makePermsBlock(
    nodes,
    edges,
    cPermCond,
    { self: true },
    ['ADMINISTRATOR'],
    cPermAdmin,
    cPermElse,
    { x: pos.x, y: pos.y + 1180 },
  );
  addEdgeDedup(edges, makeCustomEdge(cUidElse, cPermCond));
  addEdgeDedup(edges, makeCustomEdge(cPermAdmin, execTargetId));

  const cRoleCond = `${prefix}_c_role_cond`;
  const cRole137 = `${prefix}_c_role_137`;
  const cRole133 = `${prefix}_c_role_133`;
  const cRole124 = `${prefix}_c_role_124`;
  const cRole123 = `${prefix}_c_role_123`;
  const cRoleElse = `${prefix}_c_role_else`;
  makeRoleBlock(
    nodes,
    edges,
    cRoleCond,
    { self: true },
    [
      { id: cRole137, roleCsv: POS_137_CSV, label: 'Senior >= 137' },
      { id: cRole133, roleCsv: ROLE_HUYET_NGUYET, label: 'Huyết Nguyệt (133)' },
      { id: cRole124, roleCsv: ROLE_CHAP_PHAP, label: 'Chấp Pháp (124)' },
      { id: cRole123, roleCsv: ROLE_TIEU_BANG, label: 'Tiểu Băng (123)' },
    ],
    cRoleElse,
    { x: pos.x, y: pos.y + 1460 },
  );
  addEdgeDedup(edges, makeCustomEdge(cPermElse, cRoleCond));
  addEdgeDedup(edges, makeCustomEdge(cRole137, execTargetId));
  addEdgeDedup(edges, makeCustomEdge(cRoleElse, denyCallerMsg));

  // Sub-137 peer/higher target checks:
  // 133 cannot target 133
  const tPeer133 = `${prefix}_t_peer_133`;
  const tPeer133Has = `${prefix}_t_peer_133_has`;
  const tPeer133Else = `${prefix}_t_peer_133_else`;
  makeRoleBlock(
    nodes,
    edges,
    tPeer133,
    { variable: targetVarExpr },
    [{ id: tPeer133Has, roleCsv: ROLE_HUYET_NGUYET, label: 'Target >= 133' }],
    tPeer133Else,
    { x: pos.x - 360, y: pos.y + 1760 },
  );
  addEdgeDedup(edges, makeCustomEdge(cRole133, tPeer133));
  addEdgeDedup(edges, makeCustomEdge(tPeer133Has, denyRankMsg));
  addEdgeDedup(edges, makeCustomEdge(tPeer133Else, execTargetId));

  // 124 cannot target 133 or 124
  const tPeer124 = `${prefix}_t_peer_124`;
  const tPeer124Has = `${prefix}_t_peer_124_has`;
  const tPeer124Else = `${prefix}_t_peer_124_else`;
  makeRoleBlock(
    nodes,
    edges,
    tPeer124,
    { variable: targetVarExpr },
    [{ id: tPeer124Has, roleCsv: `${ROLE_HUYET_NGUYET},${ROLE_CHAP_PHAP}`, label: 'Target >= 124' }],
    tPeer124Else,
    { x: pos.x, y: pos.y + 1760 },
  );
  addEdgeDedup(edges, makeCustomEdge(cRole124, tPeer124));
  addEdgeDedup(edges, makeCustomEdge(tPeer124Has, denyRankMsg));
  addEdgeDedup(edges, makeCustomEdge(tPeer124Else, execTargetId));

  // 123 cannot target 133, 124, or 123
  const tPeer123 = `${prefix}_t_peer_123`;
  const tPeer123Has = `${prefix}_t_peer_123_has`;
  const tPeer123Else = `${prefix}_t_peer_123_else`;
  makeRoleBlock(
    nodes,
    edges,
    tPeer123,
    { variable: targetVarExpr },
    [{ id: tPeer123Has, roleCsv: SUB_137_MOD_CSV, label: 'Target >= 123' }],
    tPeer123Else,
    { x: pos.x + 360, y: pos.y + 1760 },
  );
  addEdgeDedup(edges, makeCustomEdge(cRole123, tPeer123));
  addEdgeDedup(edges, makeCustomEdge(tPeer123Has, denyRankMsg));
  addEdgeDedup(edges, makeCustomEdge(tPeer123Else, execTargetId));

  return tUidCond;
}

// ============================================================================
// 1. MUSIC PATCHERS (/play, /music, /sound, /queue + Events [18] & [19])
// ============================================================================

/**
 * Shared VC + Fuyumi Track Lock helper:
 *   1. `{is_in_vc} == "true"` -> else ephemeral deny
 *   2. If `includeFuyumiTrackLock`:
 *      `{MusicCurrentTrack.requester} == FUYUMI_ID`:
 *        - `{user_id} == FUYUMI_ID` -> `nextTargetId`
 *        - else -> ephemeral Fuyumi lock deny
 *      `else` -> `nextTargetId`
 */
function attachMusicVcAndFuyumiLock(
  nodes,
  edges,
  prefix,
  nextTargetId,
  vcDenyMsgId,
  fuyumiDenyMsgId,
  { includeFuyumiTrackLock = true, pos = { x: 0, y: 0 } } = {},
) {
  const vcCond = `${prefix}_vc_cond`;
  const vcYes = `${prefix}_vc_yes`;
  const vcNo = `${prefix}_vc_no`;
  makeCmpBlock(
    nodes,
    edges,
    vcCond,
    '{is_in_vc}',
    [{ id: vcYes, value: 'true' }],
    vcNo,
    pos,
  );
  addEdgeDedup(edges, makeCustomEdge(vcNo, vcDenyMsgId));

  if (!includeFuyumiTrackLock) {
    addEdgeDedup(edges, makeCustomEdge(vcYes, nextTargetId));
    return vcCond;
  }

  const reqCond = `${prefix}_fuyumi_req_cond`;
  const reqIsFuyumi = `${prefix}_fuyumi_req_yes`;
  const reqNotFuyumi = `${prefix}_fuyumi_req_else`;
  makeCmpBlock(
    nodes,
    edges,
    reqCond,
    '{MusicCurrentTrack.requester}',
    [{ id: reqIsFuyumi, value: FUYUMI_ID }],
    reqNotFuyumi,
    { x: pos.x, y: pos.y + 280 },
  );
  addEdgeDedup(edges, makeCustomEdge(vcYes, reqCond));
  addEdgeDedup(edges, makeCustomEdge(reqNotFuyumi, nextTargetId));

  const callerCond = `${prefix}_fuyumi_caller_cond`;
  const callerYes = `${prefix}_fuyumi_caller_yes`;
  const callerNo = `${prefix}_fuyumi_caller_else`;
  makeCmpBlock(
    nodes,
    edges,
    callerCond,
    '{user_id}',
    [{ id: callerYes, value: FUYUMI_ID }],
    callerNo,
    { x: pos.x - 220, y: pos.y + 560 },
  );
  addEdgeDedup(edges, makeCustomEdge(reqIsFuyumi, callerCond));
  addEdgeDedup(edges, makeCustomEdge(callerYes, nextTargetId));
  addEdgeDedup(edges, makeCustomEdge(callerNo, fuyumiDenyMsgId));

  return vcCond;
}

export function patchPlaySlash(rawElements) {
  const elements = clone(rawElements);
  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // 1. Fix all 5 wait_action nodes
  for (const wid of [
    'act_fuyumi_wait1',
    'act_fuyumi_prio_wait',
    'act_fuyumi_end_wait',
    'act_norm_wait1',
    'act_norm_wait2',
  ]) {
    fixWaitNodeInPlace(byId.get(wid), '1');
  }

  // 2. Fix not_equal_to -> not on conChild_source_custom
  const srcCustom = byId.get('conChild_source_custom');
  if (srcCustom?.data?.data) {
    srcCustom.data.data.type = 'not';
    srcCustom.data.data.comparison_value = '';
    srcCustom.data.data.ignoreCase = false;
    srcCustom.data.data.validated = true;
  }

  // 3. Guard {is_in_vc} == "true" + send immediate loading reply so /play NEVER exceeds Discord's 3s window
  const noVcMsg = makeEphemeralTextReply(
    'act_play_vc_denied_msg',
    '<:kitsune_denied:1571059206918905937> **Bạn cần tham gia một phòng thoại (Voice Channel) trước khi gọi lệnh `/play` nhé!**',
    { x: -420, y: 240 },
  );
  const loadingAckId = 'act_play_loading_ack';
  const loadingAckNode = {
    id: loadingAckId,
    type: 'action',
    draggable: true,
    position: { x: 0, y: 240 },
    width: 380,
    height: 105,
    data: {
      node_options: clone(CANONICAL_ADV_MSG_NODE_OPTIONS),
      data: {
        type: 'advanced_message',
        messageType: 'basic',
        useComponentsV2: false,
        target: { reply: true },
        editId: loadingAckId,
        success_handles: false,
        message: {
          content: '',
          embeds: [
            {
              title: '<a:QTMT_loading:1511157773922992330> Đang kết nối & tìm kiếm bài hát...',
              description:
                'Nhiễm Nhiễm đang kết nối phòng thoại và tìm kiếm `{option_query}` cho bạn...',
              color: '#5865F2',
              url: '',
              thumbnail: { url: '' },
              image: { url: '' },
              footer: { text: 'Nhiễm Nhiễm Music Engine • SuMi Family', icon_url: '' },
            },
          ],
        },
        components: [],
        componentsV2Data: null,
        reactions: '',
        validated: true,
        linked: true,
      },
      validated: true,
    },
  };

  const queueErrMsgId = 'act_play_queue_err_msg';
  const queueErrNode = {
    id: queueErrMsgId,
    type: 'action',
    draggable: true,
    position: { x: 520, y: 980 },
    width: 380,
    height: 105,
    data: {
      node_options: clone(CANONICAL_ADV_MSG_NODE_OPTIONS),
      data: {
        type: 'advanced_message',
        messageType: 'basic',
        useComponentsV2: false,
        target: { editId: loadingAckId },
        action_id: loadingAckId,
        success_handles: false,
        message: {
          content: '',
          embeds: [
            {
              title: '<:kitsune_warn:1571059198572109915> Không tìm thấy hoặc không thể tải bài hát!',
              description:
                'Không thể thêm `{option_query}` vào hàng đợi.\n\n• Hãy thử **rút ngắn từ khóa** (bỏ bớt ký tự đặc biệt/ngoặc).\n• Hoặc dán link trực tiếp từ **SoundCloud** / **Spotify** nhé!',
              color: '#EF4444',
              url: '',
              thumbnail: { url: '' },
              image: { url: '' },
              footer: { text: 'Nhiễm Nhiễm Music Engine • SuMi Family', icon_url: '' },
            },
          ],
        },
        components: [],
        componentsV2Data: null,
        reactions: '',
        validated: true,
        linked: true,
      },
      validated: true,
    },
  };

  nodes.push(noVcMsg, loadingAckNode, queueErrNode);

  // Re-wire root -> vc check -> loadingAck -> act_set_default_source
  const keptEdges = edges.filter(
    (e) => !(e.source === 'root' && e.target === 'act_set_default_source'),
  );
  const vcGate = attachMusicVcAndFuyumiLock(
    nodes,
    keptEdges,
    'play_root',
    loadingAckId,
    noVcMsg.id,
    noVcMsg.id,
    { includeFuyumiTrackLock: false, pos: { x: 0, y: 90 } },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('root', vcGate));
  addEdgeDedup(keptEdges, makeCustomEdge(loadingAckId, 'act_set_default_source'));

  // Convert the 3 final reply messages to edit `act_play_loading_ack` and wire `error_actions` on all 3 `act_*_queue_add`
  for (const msgId of ['act_fuyumi_prio_msg', 'act_fuyumi_end_msg', 'act_norm_msg']) {
    const m = byId.get(msgId);
    if (m?.data?.data) {
      m.data.data.target = { editId: loadingAckId };
      m.data.data.action_id = loadingAckId;
      delete m.data.data.editId;
    }
  }
  for (const qId of ['act_fuyumi_prio_queue_add', 'act_fuyumi_end_queue_add', 'act_norm_queue_add']) {
    const qn = byId.get(qId);
    if (qn?.data?.data) {
      qn.data.data.success_handles = true;
      addEdgeDedup(keptEdges, makeCustomEdge(qId, queueErrMsgId, 'error_actions', 'action'));
    }
  }

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

export function patchMusicSlash(rawElements) {
  const elements = clone(rawElements);
  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // 1. Fix conChild_track_ready: not_equal_to -> not
  const tr = byId.get('conChild_track_ready');
  if (tr?.data?.data) {
    tr.data.data.type = 'not';
    tr.data.data.comparison_value = '';
    tr.data.data.ignoreCase = false;
    tr.data.data.validated = true;
  }

  // 2. Fix btn_forward broken emoji
  const btnFwd = byId.get('btn_forward');
  if (btnFwd?.data?.data) {
    btnFwd.data.data.emoji = {
      id: '1574472019716866183',
      name: 'ui_nav_next',
      animated: false,
    };
    btnFwd.data.data.emoji_id = '1574472019716866183';
    btnFwd.data.data.validated = true;
  }

  // 3. Enforce {is_in_vc} == "true" + top-level Fuyumi lock on all 7 controller buttons (including BEFORE conChild_shuffle_owner!)
  const vcDeniedMsg = makeEphemeralTextReply(
    'act_music_vc_denied_msg',
    '<:kitsune_denied:1571059206918905937> **Bạn phải đang ở trong phòng thoại (Voice Channel) mới có thể điều khiển bảng phát nhạc!**',
    { x: -640, y: 1200 },
  );
  const fuyumiLockMsg = makeEphemeralTextReply(
    'act_music_fuyumi_lock_msg',
    '<:kitsune_denied:1571059206918905937> **Bài hát này do Tiểu thư Fuyumi yêu cầu!**\nĐặc quyền tối cao: Chỉ Fuyumi mới được phép điều khiển khi bài hát của người đang phát.',
    { x: -640, y: 1400 },
  );
  nodes.push(vcDeniedMsg, fuyumiLockMsg);

  const buttonSpecs = [
    { btnId: 'btn_pause_resume', origTarget: 'cond_check_paused', needFuyumiLock: true, x: -600 },
    { btnId: 'btn_skip', origTarget: 'cond_skip_curr_is_fuyumi', needFuyumiLock: false, x: -300 },
    { btnId: 'btn_replay', origTarget: 'act_replay', needFuyumiLock: true, x: 0 },
    { btnId: 'btn_forward', origTarget: 'act_seek_forward', needFuyumiLock: true, x: 300 },
    { btnId: 'btn_loop', origTarget: 'cond_loop_mode', needFuyumiLock: true, x: 600 },
    { btnId: 'btn_shuffle', origTarget: 'cond_shuffle_fuyumi', needFuyumiLock: true, x: 900 },
    { btnId: 'btn_stop_leave', origTarget: 'cond_stop_curr_is_fuyumi', needFuyumiLock: false, x: 1200 },
  ];

  const interceptBtnIds = new Set(buttonSpecs.map((b) => b.btnId));
  const keptEdges = edges.filter((e) => !interceptBtnIds.has(e.source));

  for (const spec of buttonSpecs) {
    const gateEntry = attachMusicVcAndFuyumiLock(
      nodes,
      keptEdges,
      `m_${spec.btnId}`,
      spec.origTarget,
      vcDeniedMsg.id,
      fuyumiLockMsg.id,
      { includeFuyumiTrackLock: spec.needFuyumiLock, pos: { x: spec.x, y: 950 } },
    );
    addEdgeDedup(keptEdges, makeCustomEdge(spec.btnId, gateEntry));
  }

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

export function patchSoundSlash(rawElements) {
  const elements = clone(rawElements);
  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // 1. Fix all 4 wait_action nodes
  for (const wid of ['act_vol_wait', 'act_asmr_wait1', 'act_asmr_wait2', 'act_reset_wait']) {
    fixWaitNodeInPlace(byId.get(wid), '1');
  }

  // 2. Strip literal <a?:...:id> markup from opt_preset.choices & match conChild_preset_* 1:1
  const cleanChoices = [
    'ASMR / Sleep Mode',
    'Bass Boost',
    'Nightcore',
    'Vaporwave',
    'Đặt lại mặc định (Reset)',
  ];
  const optPreset = byId.get('opt_preset');
  if (optPreset?.data?.data) {
    optPreset.data.data.choices = cleanChoices;
    optPreset.data.data.validated = true;
  }
  const presetMap = {
    conChild_preset_asmr: 'ASMR / Sleep Mode',
    conChild_preset_bb: 'Bass Boost',
    conChild_preset_nc: 'Nightcore',
    conChild_preset_vw: 'Vaporwave',
    conChild_preset_reset: 'Đặt lại mặc định (Reset)',
  };
  for (const [cid, val] of Object.entries(presetMap)) {
    const cn = byId.get(cid);
    if (cn?.data?.data) {
      cn.data.data.comparison_value = val;
      cn.data.data.validated = true;
    }
  }

  // 3. Read-only info path (no volume & no preset) replies immediately;
  //    Mutator path enforces {is_in_vc} == "true" + top-level Fuyumi lock AND sends immediate `act_sound_ack`
  //    before any 1s waits so `/sound` NEVER chains 3x1s pre-reply waits!
  const keptEdges = edges.filter((e) => !(e.source === 'root' && e.target === 'cond_check_vol'));

  // Check if both options are empty -> read-only info card immediately
  const hasVolCond = 'snd_has_vol_check';
  const hasVolYes = 'snd_has_vol_yes';
  const hasVolNo = 'snd_has_vol_no';
  makeCmpBlock(
    nodes,
    keptEdges,
    hasVolCond,
    '{option_volume}',
    [{ id: hasVolYes, op: 'not', value: '' }],
    hasVolNo,
    { x: 0, y: 120 },
  );

  const hasPresetCond = 'snd_has_preset_check';
  const hasPresetYes = 'snd_has_preset_yes';
  const hasPresetNo = 'snd_has_preset_no';
  makeCmpBlock(
    nodes,
    keptEdges,
    hasPresetCond,
    '{option_preset}',
    [{ id: hasPresetYes, op: 'not', value: '' }],
    hasPresetNo,
    { x: 260, y: 340 },
  );

  addEdgeDedup(keptEdges, makeCustomEdge('root', hasVolCond));
  addEdgeDedup(keptEdges, makeCustomEdge(hasVolNo, hasPresetCond));
  addEdgeDedup(keptEdges, makeCustomEdge(hasPresetNo, 'act_preset_info_msg'));

  const vcDenyMsg = makeEphemeralTextReply(
    'act_sound_vc_denied_msg',
    '<:kitsune_denied:1571059206918905937> **Bạn phải đang ở trong phòng thoại (Voice Channel) mới có thể chỉnh âm lượng hoặc bộ lọc DSP!**',
    { x: -520, y: 600 },
  );
  const fuyumiDenyMsg = makeEphemeralTextReply(
    'act_sound_fuyumi_lock_msg',
    '<:kitsune_denied:1571059206918905937> **Bài hát này do Tiểu thư Fuyumi yêu cầu!**\nChỉ Fuyumi mới được phép thay đổi âm lượng / bộ lọc DSP khi bài của người đang phát.',
    { x: -520, y: 800 },
  );
  const soundAckId = 'act_sound_ack';
  const soundAckNode = {
    id: soundAckId,
    type: 'action',
    draggable: true,
    position: { x: 0, y: 760 },
    width: 360,
    height: 100,
    data: {
      node_options: clone(CANONICAL_ADV_MSG_NODE_OPTIONS),
      data: {
        type: 'advanced_message',
        messageType: 'basic',
        useComponentsV2: false,
        target: { reply: true },
        editId: soundAckId,
        success_handles: false,
        message: {
          content: '<a:QTMT_loading:1511157773922992330> **Đang áp dụng cấu hình âm thanh DSP...**',
          embeds: [],
        },
        components: [],
        componentsV2Data: null,
        reactions: '',
        validated: true,
        linked: true,
      },
      validated: true,
    },
  };
  nodes.push(vcDenyMsg, fuyumiDenyMsg, soundAckNode);

  const mutGate = attachMusicVcAndFuyumiLock(
    nodes,
    keptEdges,
    'snd_mut',
    soundAckId,
    vcDenyMsg.id,
    fuyumiDenyMsg.id,
    { includeFuyumiTrackLock: true, pos: { x: -120, y: 420 } },
  );
  addEdgeDedup(keptEdges, makeCustomEdge(hasVolYes, mutGate));
  addEdgeDedup(keptEdges, makeCustomEdge(hasPresetYes, mutGate));
  addEdgeDedup(keptEdges, makeCustomEdge(soundAckId, 'cond_check_vol'));

  for (const outMsgId of [
    'act_asmr_msg',
    'act_bb_msg',
    'act_nc_msg',
    'act_vw_msg',
    'act_reset_msg',
    'act_preset_vol_msg',
  ]) {
    const mn = byId.get(outMsgId);
    if (mn?.data?.data) {
      mn.data.data.target = { editId: soundAckId };
      mn.data.data.action_id = soundAckId;
      delete mn.data.data.editId;
    }
  }

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

export function patchQueueSlash(rawElements) {
  const elements = clone(rawElements);
  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // 1. Move ephemeral/message_hidden/stay_hidden to top-level data.data on act_clear_denied_msg & act_remove_denied_msg
  for (const id of ['act_clear_denied_msg', 'act_remove_denied_msg']) {
    const n = byId.get(id);
    if (n?.data?.data) {
      n.data.data.target = { reply: true };
      n.data.data.ephemeral = true;
      n.data.data.message_hidden = true;
      n.data.data.stay_hidden = true;
    }
  }

  // 2. Enforce {is_in_vc} == "true" + top-level Fuyumi lock on /queue mutators (clear & remove_pos)
  const vcDeniedMsg = makeEphemeralTextReply(
    'act_queue_vc_denied_msg',
    '<:kitsune_denied:1571059206918905937> **Bạn phải đang ở trong phòng thoại (Voice Channel) mới có thể chỉnh sửa hàng đợi phát nhạc!**',
    { x: -560, y: 520 },
  );
  const fuyumiDenyMsg = makeEphemeralTextReply(
    'act_queue_fuyumi_lock_msg',
    '<:kitsune_denied:1571059206918905937> **Phiên phát nhạc hiện tại do Tiểu thư Fuyumi yêu cầu!**\nChỉ Fuyumi mới được phép xóa hoặc dọn hàng đợi lúc này.',
    { x: -560, y: 720 },
  );
  const badPosMsg = makeEphemeralTextReply(
    'act_queue_bad_pos_msg',
    '<:kitsune_warn:1571059198572109915> **Vui lòng nhập vị trí bài cần xóa hợp lệ (`position >= 1`)!**',
    { x: 560, y: 720 },
  );
  nodes.push(vcDeniedMsg, fuyumiDenyMsg, badPosMsg);

  const keptEdges = edges.filter(
    (e) =>
      !(e.source === 'conChild_clear' && e.target === 'cond_clear_is_fuyumi_or_owner') &&
      !(e.source === 'conChild_remove_pos' && e.target === 'cond_remove_is_fuyumi_or_owner'),
  );

  const clearGate = attachMusicVcAndFuyumiLock(
    nodes,
    keptEdges,
    'q_clear',
    'cond_clear_is_fuyumi_or_owner',
    vcDeniedMsg.id,
    fuyumiDenyMsg.id,
    { includeFuyumiTrackLock: true, pos: { x: -320, y: 340 } },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('conChild_clear', clearGate));

  const posCond = 'q_pos_valid_cond';
  const posValidYes = 'q_pos_valid_yes';
  const posValidNo = 'q_pos_valid_no';
  makeCmpBlock(
    nodes,
    keptEdges,
    posCond,
    '{option_position}',
    [{ id: posValidYes, op: 'matches_pattern', value: '^[1-9][0-9]*$' }],
    posValidNo,
    { x: 240, y: 900 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge(posValidYes, 'cond_remove_is_fuyumi_or_owner'));
  addEdgeDedup(keptEdges, makeCustomEdge(posValidNo, badPosMsg.id));

  const removeGate = attachMusicVcAndFuyumiLock(
    nodes,
    keptEdges,
    'q_rem',
    posCond,
    vcDeniedMsg.id,
    fuyumiDenyMsg.id,
    { includeFuyumiTrackLock: true, pos: { x: 240, y: 340 } },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('conChild_remove_pos', removeGate));

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

export function patchMusicTrackStartEvent18(rawElements) {
  const elements = clone(rawElements);
  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // 1. No error_handler node -> root.data.data.handleErrors = false
  const root = byId.get('root');
  if (root?.data?.data) {
    root.data.data.handleErrors = false;
  }

  // 2. Fix act_wait_slot1 & act_wait_slot2
  fixWaitNodeInPlace(byId.get('act_wait_slot1'), '1');
  fixWaitNodeInPlace(byId.get('act_wait_slot2'), '1');

  // 3. Fix act_status_playing CUSTOM status from literal <:ui_music_note:...> to clean text
  const st = byId.get('act_status_playing');
  if (st?.data?.data) {
    st.data.data.status = 'Đang phát: {MusicCurrentTrack.title}';
    st.data.data.validated = true;
  }

  return finalizeElementsValidation([...nodes, ...edges]);
}

export function patchMusicAutoLeaveEvent19(rawElements) {
  const elements = clone(rawElements);
  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  const root = byId.get('root');
  if (root?.data?.data) {
    root.data.data.handleErrors = false;
  }

  // 1. Fix act_wait_2min -> seconds: "120", success_handles: false
  fixWaitNodeInPlace(byId.get('act_wait_2min'), '120');

  // 2. Set validated: true on conChild_still_playing & conChild_queue_has_tracks
  for (const cid of ['conChild_still_playing', 'conChild_queue_has_tracks']) {
    const cn = byId.get(cid);
    if (cn?.data?.data) cn.data.data.validated = true;
  }

  // 3. Fix act_reset_status CUSTOM status to clean text
  const rst = byId.get('act_reset_status');
  if (rst?.data?.data) {
    rst.data.data.status = 'SuMi Family • /play';
    rst.data.data.validated = true;
  }

  return finalizeElementsValidation([...nodes, ...edges]);
}

// ============================================================================
// 2. SHOP / TICKET / ORDER / UTILITY PATCHERS (banggia, delticket, ticket, lendon, getorder, qr)
// ============================================================================

export function patchBanggiaSlash(rawElements) {
  // 1. Remove duplicate condition_11_40c9_59f8 & its orphaned child branches
  let elements = removeNodesAndEdges(clone(rawElements), [
    'condition_11_40c9_59f8',
    '$else_11_8589_0b1a',
    'conChild14_8377',
    'conChild41_ef27',
    'conChild46_aa02',
    'conChild45_b15e',
    'conChild53_af6c',
    'conChild53_3b75',
  ]);
  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // 2. Replace 3 deleted emoji_ids on basic_options[1, 3, 5] & sync action_5_1716_92ac.componentsV2Data.components[3]
  const selNode = byId.get('v2_select_menu_comp_1780298375057_o5bm7n5mk');
  if (selNode?.data?.data?.basic_options) {
    const opts = selNode.data.data.basic_options;
    if (opts[1]) opts[1].emoji_id = '1573410736758067240'; // su_arena (live App Emoji)
    if (opts[3]) opts[3].emoji_id = '1573410846204231820'; // su_crossed_swords (live App Emoji)
    if (opts[5]) opts[5].emoji_id = '1520713324118020179'; // Roblox (live SuMi Guild Emoji)
  }

  const panelNode = byId.get('action_5_1716_92ac');
  const comp3 = panelNode?.data?.data?.componentsV2Data?.components?.[3];
  if (comp3?.data?.data && selNode?.data?.data?.basic_options) {
    comp3.data.data.basic_options = clone(selNode.data.data.basic_options);
    comp3.data.data.validated = true;
  }

  // Wire $else_ob_1mhm14 to a safe ephemeral fallback instead of removed condition_11
  const elseFallback = makeEphemeralTextReply(
    'act_banggia_else_msg',
    '<:ui_warn:1574471892511891537> Lựa chọn không hợp lệ, vui lòng chọn lại mục trong menu bảng giá.',
    { x: 420, y: 980 },
  );
  nodes.push(elseFallback);
  addEdgeDedup(edges, makeCustomEdge('$else_ob_1mhm14', elseFallback.id));

  return finalizeElementsValidation([...nodes, ...edges]);
}

export function patchDelticketSlash(rawElements) {
  const elements = clone(rawElements);
  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // Allow Supporter + Shop + Huyết Nguyệt + pos >= 137 in root permissions
  ensureAllowedRoles(byId.get('root'), [
    ROLE_SUPPORTER,
    ROLE_SHOP,
    ROLE_HUYET_NGUYET,
    ...POS_137_ROLES,
  ]);

  // Ensure action_29_c613_3533 wait seconds is string "5" & success_handles: false
  fixWaitNodeInPlace(byId.get('action_29_c613_3533'), '5');
  fixWaitNodeInPlace(byId.get('action_44_b788_3815'), '600');
  fixWaitNodeInPlace(byId.get('action_51_1c20_8d97'), '3');

  // 1. Guard root by {channel_parent_id} matching the 5 ticket categories (NEVER by channel name prefix!)
  const catDenyMsg = makeEphemeralTextReply(
    'act_dt_cat_deny',
    '<:ui_warn:1574471892511891537> **Lệnh `/delticket` chỉ được phép sử dụng bên trong các kênh Ticket!**',
    { x: -460, y: 260 },
  );
  const badTypeMsg = makeEphemeralTextReply(
    'act_dt_type_deny',
    '<:ui_warn:1574471892511891537> **Vui lòng chọn đúng loại đơn (`Mua hàng` hoặc `Hỗ Trợ`).**',
    { x: -460, y: 520 },
  );
  const punishImmuneMsg = makeEphemeralTextReply(
    'act_dt_punish_immune',
    '<:ui_warn:1574471892511891537> **Không thể áp dụng hình phạt Timeout lên Fuyumi, Chủ Server, Bot, Admin hoặc Đội ngũ Quản trị / Mod!**',
    { x: 640, y: 1280 },
  );
  const silentPunishAck = makeEphemeralTextReply(
    'act_dt_silent_punish_ack',
    '<a:QTMT_loading:1511157773922992330> **Đã ghi nhận đóng ticket ngầm kèm xử phạt Timeout 48h (kênh sẽ tự động xóa sau 10 phút).**',
    { x: 1260, y: 1680 },
  );
  nodes.push(catDenyMsg, badTypeMsg, punishImmuneMsg, silentPunishAck);

  // Remove old root -> condition_14 and old punishment/delete ordering edges
  const keptEdges = edges.filter(
    (e) =>
      !(e.source === 'root' && e.target === 'condition_14_9c06_fa04') &&
      !(e.source === 'conChild37_05f5' && e.target === 'condition_63_bd8f_5bb9') &&
      !(e.source === '$else_63_790e_c6b9' && e.target === 'action_1780663113834_809') &&
      !(e.source === 'conChild66_11f4' && e.target === 'action_44_b788_3815') &&
      !(e.source === 'action_1780663423310_868' && e.target === 'action_53_a574_b859'),
  );

  // Root category guard
  const catCond = 'cond_dt_parent_cat';
  const catYes = 'conChild_dt_parent_yes';
  const catNo = 'conChild_dt_parent_else';
  makeCmpBlock(
    nodes,
    keptEdges,
    catCond,
    '{channel_parent_id}',
    [{ id: catYes, op: 'matches_pattern', value: TICKET_CATEGORIES_REGEX }],
    catNo,
    { x: 0, y: 120 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('root', catCond));
  addEdgeDedup(keptEdges, makeCustomEdge(catYes, 'condition_14_9c06_fa04'));
  addEdgeDedup(keptEdges, makeCustomEdge(catNo, catDenyMsg.id));

  // Wire $else_14_989b_a0ee
  addEdgeDedup(keptEdges, makeCustomEdge('$else_14_989b_a0ee', badTypeMsg.id));

  // Block punishment timeout on Fuyumi, Owner, Bot, self, ADMIN, pos >= 137, & Mods (133, 124, 123)
  const pUidCond = 'dt_p_uid_cond';
  const pSelf = 'dt_p_self';
  const pFuyumi = 'dt_p_fuyumi';
  const pOwner = 'dt_p_owner';
  const pBot = 'dt_p_bot';
  const pUidElse = 'dt_p_uid_else';
  makeCmpBlock(
    nodes,
    keptEdges,
    pUidCond,
    '{option_khách-hàng}',
    [
      { id: pSelf, value: '{user_id}' },
      { id: pFuyumi, value: FUYUMI_ID },
      { id: pOwner, value: OWNER_ID },
      { id: pBot, value: BOT_ID },
    ],
    pUidElse,
    { x: 780, y: 980 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('conChild37_05f5', pUidCond));
  addEdgeDedup(keptEdges, makeCustomEdge(pSelf, punishImmuneMsg.id));
  addEdgeDedup(keptEdges, makeCustomEdge(pFuyumi, punishImmuneMsg.id));
  addEdgeDedup(keptEdges, makeCustomEdge(pOwner, punishImmuneMsg.id));
  addEdgeDedup(keptEdges, makeCustomEdge(pBot, punishImmuneMsg.id));

  const pPermCond = 'dt_p_perm_cond';
  const pPermAdmin = 'dt_p_perm_admin';
  const pPermElse = 'dt_p_perm_else';
  makePermsBlock(
    nodes,
    keptEdges,
    pPermCond,
    { variable: '{option_khách-hàng}' },
    ['ADMINISTRATOR'],
    pPermAdmin,
    pPermElse,
    { x: 780, y: 1240 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge(pUidElse, pPermCond));
  addEdgeDedup(keptEdges, makeCustomEdge(pPermAdmin, punishImmuneMsg.id));

  const pRoleCond = 'dt_p_role_cond';
  const pRoleStaff = 'dt_p_role_staff';
  const pRoleElse = 'dt_p_role_else';
  makeRoleBlock(
    nodes,
    keptEdges,
    pRoleCond,
    { variable: '{option_khách-hàng}' },
    [{ id: pRoleStaff, roleCsv: `${POS_137_CSV},${SUB_137_MOD_CSV}`, label: 'Immune Staff & Mods' }],
    pRoleElse,
    { x: 780, y: 1500 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge(pPermElse, pRoleCond));
  addEdgeDedup(keptEdges, makeCustomEdge(pRoleStaff, punishImmuneMsg.id));

  // Run ACK reply FIRST (< 50ms), then timeout_action BEFORE 600s wait -> channel_delete on BOTH branches!
  const timeoutNode = byId.get('action_53_a574_b859');
  if (timeoutNode?.data?.data) {
    timeoutNode.data.data.success_handles = true;
  }
  const silentTimeoutNode = clone(timeoutNode);
  silentTimeoutNode.id = 'act_dt_silent_timeout';
  silentTimeoutNode.position = { x: 1260, y: 1860 };
  nodes.push(silentTimeoutNode);

  addEdgeDedup(keptEdges, makeCustomEdge(pRoleElse, 'condition_63_bd8f_5bb9'));

  // Non-silent: condition_63 else -> action_1780663113834_809 (reply) -> action_53_a574_b859 (timeout) -> 3s wait -> action_42 (channel msg) -> 600s wait -> channel_delete
  const msg42 = byId.get('action_42_c61a_d63b');
  if (msg42?.data?.data) {
    msg42.data.data.target = { trigger_channel: true };
  }
  const edgesWithoutOld51 = keptEdges.filter(
    (e) => !(e.source === 'action_1780663113834_809' && e.target === 'action_51_1c20_8d97'),
  );
  keptEdges.length = 0;
  keptEdges.push(...edgesWithoutOld51);

  addEdgeDedup(keptEdges, makeCustomEdge('$else_63_790e_c6b9', 'action_1780663113834_809'));
  addEdgeDedup(keptEdges, makeCustomEdge('action_1780663113834_809', 'action_53_a574_b859'));
  addEdgeDedup(keptEdges, makeCustomEdge('action_53_a574_b859', 'action_51_1c20_8d97', 'success_actions', 'action'));
  addEdgeDedup(keptEdges, makeCustomEdge('action_53_a574_b859', 'action_51_1c20_8d97', 'error_actions', 'action'));

  // Silent: conChild66_11f4 -> immediate ephemeral ACK -> silent timeout -> 600s wait -> channel_delete
  addEdgeDedup(keptEdges, makeCustomEdge('conChild66_11f4', silentPunishAck.id));
  addEdgeDedup(keptEdges, makeCustomEdge(silentPunishAck.id, silentTimeoutNode.id));
  addEdgeDedup(keptEdges, makeCustomEdge(silentTimeoutNode.id, 'action_44_b788_3815', 'success_actions', 'action'));
  addEdgeDedup(keptEdges, makeCustomEdge(silentTimeoutNode.id, 'action_44_b788_3815', 'error_actions', 'action'));

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

export function patchTicketSlash(rawElements) {
  // Fix "SuMi Familly" -> "SuMi Family" across all text components
  let elements = rewriteStringsDeep(clone(rawElements), (s) =>
    s.replace(/SuMi Familly/g, 'SuMi Family'),
  );
  // Remove 30s public channel wait + delete after converting TOS notice to clean ephemeral reply
  elements = removeNodesAndEdges(elements, ['action_117_0633_11ca', 'action_119_28e1_c7e5']);

  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // 1. Block Cách Ly (1474776271883079681) alongside Block-Shopping (1511043534805930015)
  const blockCsv = `${ROLE_BLOCK_SHOPPING},${ROLE_CACH_LY}`;
  for (const cid of ['conChild30_4sgdga0lu', 'conChild65_3mu6x8gkf']) {
    const cn = byId.get(cid);
    if (cn?.data?.data) {
      cn.data.data.id = blockCsv;
      cn.data.data.any_of = true;
      cn.data.data.all_of = false;
      cn.data.data.not = false;
      cn.data.data.option = 'channel';
      cn.data.data.validated = true;
    }
  }
  for (const mid of ['action_33_0766_a3a2', 'action_1780362724089_443']) {
    const mn = byId.get(mid);
    const txtComp = mn?.data?.data?.componentsV2Data?.components?.[1];
    if (txtComp?.data) {
      txtComp.data.content =
        `❌ Bạn đang trong diện hạn chế (<@&${ROLE_BLOCK_SHOPPING}> / <@&${ROLE_CACH_LY}>) nên không thể tạo ticket lúc này.`;
    }
  }

  // 2. Add "USE_APPLICATION_COMMANDS" to Supporter in action_11_0283_81a3
  const act11 = byId.get('action_11_0283_81a3');
  if (Array.isArray(act11?.data?.data?.permissions)) {
    for (const p of act11.data.data.permissions) {
      if (p?.id?.id === ROLE_SUPPORTER && Array.isArray(p.allow)) {
        if (!p.allow.includes('USE_APPLICATION_COMMANDS')) {
          p.allow.push('USE_APPLICATION_COMMANDS');
        }
      }
    }
  }

  // 3. Channel variable `ticket_ma_don_hang` set on newly created ticket channels & read in `Lấy mã đơn`
  const setOrderMuaHang = {
    id: 'act_set_chan_order_muahang',
    type: 'action',
    draggable: true,
    position: { x: 420, y: 1620 },
    width: 340,
    height: 95,
    data: {
      node_options: clone(CANONICAL_SET_VAR_NODE_OPTIONS),
      data: {
        type: 'set_var',
        reference: 'ticket_ma_don_hang',
        value: '{BGVAR_ma_don_hang}',
        key: '',
        target: { id: '{mua_hang_vua_tao}' },
        operation: 'unshift',
        text_operation: 'set',
        guild_id: '',
        success_handles: false,
        validated: true,
        linked: true,
      },
      validated: true,
    },
  };
  const setOrderHoTro = {
    id: 'act_set_chan_order_hotro',
    type: 'action',
    draggable: true,
    position: { x: 860, y: 1620 },
    width: 340,
    height: 95,
    data: {
      node_options: clone(CANONICAL_SET_VAR_NODE_OPTIONS),
      data: {
        type: 'set_var',
        reference: 'ticket_ma_don_hang',
        value: '{BGVAR_ma_don_hang}',
        key: '',
        target: { id: '{ho_tro_vua_tao}' },
        operation: 'unshift',
        text_operation: 'set',
        guild_id: '',
        success_handles: false,
        validated: true,
        linked: true,
      },
      validated: true,
    },
  };
  nodes.push(setOrderMuaHang, setOrderHoTro);

  // Update action_97_62e8_4d20 (`Lấy mã đơn` reply) to read `{BGVAR_ticket_ma_don_hang}` & reply ephemerally
  const act97 = byId.get('action_97_62e8_4d20');
  if (act97?.data?.data) {
    act97.data.data.ephemeral = true;
    act97.data.data.message_hidden = true;
    act97.data.data.stay_hidden = true;
    const tComp = act97.data.data.componentsV2Data?.components?.[1];
    if (tComp?.data?.content) {
      tComp.data.content = tComp.data.content.replace(
        /\{BGVAR_ma_don_hang\}/g,
        '{BGVAR_ticket_ma_don_hang}',
      );
    }
  }
  const actDeny93 = byId.get('action_1780463439789_400');
  if (actDeny93?.data?.data) {
    actDeny93.data.data.ephemeral = true;
    actDeny93.data.data.message_hidden = true;
    actDeny93.data.data.stay_hidden = true;
  }

  // 4. Ephemeral ACKs on action_8_9d94_342f (posting panel) & action_1781967323372_869 (TOS notice)
  const panelAck = makeEphemeralTextReply(
    'act_ticket_panel_ack',
    '<:ui_check:1574471868306558976> **Đã đăng bảng hệ thống Ticket vào kênh hiện tại!**',
    { x: -320, y: 360 },
  );
  nodes.push(panelAck);

  const tosNotice = byId.get('action_1781967323372_869');
  if (tosNotice?.data?.data) {
    tosNotice.data.data.target = { reply: true };
    tosNotice.data.data.ephemeral = true;
    tosNotice.data.data.message_hidden = true;
    tosNotice.data.data.stay_hidden = true;
    delete tosNotice.data.data.editId;
  }

  // Make ticket creation flow status messages ephemeral so clicking Mua Hàng / Hỗ Trợ never leaks into public channel
  for (const ephemId of ['action_23_7f06_1afe', 'action_1780359892102_127', 'action_1780361067060_155', 'action_1780361118963_297']) {
    const en = byId.get(ephemId);
    if (en?.data?.data) {
      en.data.data.ephemeral = true;
      en.data.data.message_hidden = true;
      en.data.data.stay_hidden = true;
    }
  }

  // 5. Allow Shop + Supporter + pos >= 137 + ADMIN + Owner + Fuyumi on `Lấy mã đơn` (`condition_93_928c_a195`)
  const c98 = byId.get('conChild98_ggdg0qrfn');
  if (c98?.data?.data) {
    c98.data.data.id = `${ROLE_SUPPORTER},${ROLE_SHOP},${POS_137_CSV}`;
    c98.data.data.any_of = true;
    c98.data.data.all_of = false;
    c98.data.data.not = false;
    c98.data.data.option = 'channel';
    c98.data.data.validated = true;
  }

  const keptEdges = edges.filter(
    (e) =>
      !(e.source === 'action_11_0283_81a3' && e.target === 'action_41_6edb_b91e') &&
      !(e.source === 'action_1780329960653_583' && e.target === 'action_1780361476659_964') &&
      !(e.source === 'v2_button_comp_1780463346913_e1jtz4q46' && e.target === 'condition_93_928c_a195') &&
      !(e.source === 'v2_button_comp_1780463482210_ju4i6vzeo' && e.target === 'condition_93_928c_a195'),
  );

  // Wire panel ACK after action_8_9d94_342f
  addEdgeDedup(keptEdges, makeCustomEdge('action_8_9d94_342f', panelAck.id));

  // Insert setOrderMuaHang & setOrderHoTro right after channel creation
  addEdgeDedup(keptEdges, makeCustomEdge('action_11_0283_81a3', setOrderMuaHang.id));
  addEdgeDedup(keptEdges, makeCustomEdge(setOrderMuaHang.id, 'action_41_6edb_b91e'));
  addEdgeDedup(keptEdges, makeCustomEdge('action_1780329960653_583', setOrderHoTro.id));
  addEdgeDedup(keptEdges, makeCustomEdge(setOrderHoTro.id, 'action_1780361476659_964'));

  // Wire $else_14 & $else_44 (first-time users with empty var!)
  addEdgeDedup(keptEdges, makeCustomEdge('$else_14_1c58_745c', 'action_23_7f06_1afe'));
  addEdgeDedup(keptEdges, makeCustomEdge('$else_44_6f47_ea33', 'action_1780361118963_297'));

  // Add Fuyumi + Owner + ADMIN check in front of condition_93_928c_a195 for `Lấy mã đơn`
  const orderUidCond = 'tkt_ord_uid_cond';
  const orderFuyumi = 'tkt_ord_fuyumi';
  const orderOwner = 'tkt_ord_owner';
  const orderUidElse = 'tkt_ord_uid_else';
  makeCmpBlock(
    nodes,
    keptEdges,
    orderUidCond,
    '{user_id}',
    [
      { id: orderFuyumi, value: FUYUMI_ID },
      { id: orderOwner, value: OWNER_ID },
    ],
    orderUidElse,
    { x: 1120, y: 1850 },
  );
  const orderPermCond = 'tkt_ord_perm_cond';
  const orderPermAdmin = 'tkt_ord_perm_admin';
  const orderPermElse = 'tkt_ord_perm_else';
  makePermsBlock(
    nodes,
    keptEdges,
    orderPermCond,
    { self: true },
    ['ADMINISTRATOR'],
    orderPermAdmin,
    orderPermElse,
    { x: 1120, y: 2120 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('v2_button_comp_1780463346913_e1jtz4q46', orderUidCond));
  addEdgeDedup(keptEdges, makeCustomEdge('v2_button_comp_1780463482210_ju4i6vzeo', orderUidCond));
  addEdgeDedup(keptEdges, makeCustomEdge(orderFuyumi, 'action_97_62e8_4d20'));
  addEdgeDedup(keptEdges, makeCustomEdge(orderOwner, 'action_97_62e8_4d20'));
  addEdgeDedup(keptEdges, makeCustomEdge(orderUidElse, orderPermCond));
  addEdgeDedup(keptEdges, makeCustomEdge(orderPermAdmin, 'action_97_62e8_4d20'));
  addEdgeDedup(keptEdges, makeCustomEdge(orderPermElse, 'condition_93_928c_a195'));

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

export function patchLendonSlash(rawElements) {
  // 1. Delete duplicate channel_delete `action_1786634851742`
  let elements = removeNodesAndEdges(clone(rawElements), ['action_1786634851742']);

  // 2. Merge double channel_edit (parent + name) into 1 post-reply channel_edit across all 3 order types:
  //    Bypass pre-reply parent-only channel_edit nodes (`action_1780312250691_476`, `action_26_4fec_03be`, `action_1780928454925_793`)
  elements = bypassAndRemoveNode(elements, 'action_1780312250691_476');
  elements = bypassAndRemoveNode(elements, 'action_26_4fec_03be');
  elements = bypassAndRemoveNode(elements, 'action_1780928454925_793');

  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // Add `.` (1487172968105640069) & `Tuyết Nguyệt` (1519354498412314785) (+ Sêu sêu đẹp & Shop) while keeping existing grinder roles
  ensureAllowedRoles(byId.get('root'), [
    ROLE_DOT,
    ROLE_TUYET_NGUYET,
    ROLE_SEU_DEP,
    ROLE_SHOP,
  ]);

  // 3. Shorten the 3 modal titles (55 > 45 chars -> Discord 400 crash!) to "Thông tin tài khoản Roblox" (26 chars)
  for (const mid of ['action_38_1d24_bfc2', 'action_1780419987215_43', 'action_1780928448851_216']) {
    const mn = byId.get(mid);
    if (mn?.data?.data?.modal_settings) {
      mn.data.data.modal_settings.title = 'Thông tin tài khoản Roblox';
    }
  }

  // 4. Set merged parent category IDs onto the 3 post-reply channel_edit nodes
  const editGamepass = byId.get('action_16_0606_ba75');
  if (editGamepass?.data?.data) editGamepass.data.data.parent = '1487301774867173536';

  const editRobux = byId.get('action_1780470099751_978');
  if (editRobux?.data?.data) editRobux.data.data.parent = '1026338555120844860';

  const editCayThue = byId.get('action_1780929429243_702');
  if (editCayThue?.data?.data) editCayThue.data.data.parent = '1513548661165133914';

  // 5. Fix `action_186_89c9_e494` `ticketorders` target to `{ variable: "{option_nhân_viên_phục_vụ}" }`
  const act186 = byId.get('action_186_89c9_e494');
  if (act186?.data?.data) {
    act186.data.data.target = { variable: '{option_nhân_viên_phục_vụ}' };
  }

  // 6. Trim "#ffae1a " -> "#ffae1a" (handled globally in finalizeElementsValidation + explicit check)
  // 7. Set "showReplies": "hide" on the 2 video guide buttons + sync inside parent componentsV2Data
  for (const vidBtnId of ['v2_button_comp_1782090222670_vpco9aqox', 'v2_button_comp_1782090257630_mejti8dpe']) {
    const bn = byId.get(vidBtnId);
    if (bn?.data?.data) {
      bn.data.data.showReplies = 'hide';
    }
  }
  for (const parentMsgId of ['action_1780462635987_676', 'action_1780461046944_1']) {
    const pm = byId.get(parentMsgId);
    const comps = pm?.data?.data?.componentsV2Data?.components || [];
    for (const c of comps) {
      if (
        c?.id === 'comp_1782090222670_vpco9aqox' ||
        c?.id === 'comp_1782090257630_mejti8dpe'
      ) {
        if (c.data?.data) c.data.data.showReplies = 'hide';
      }
    }
  }
  for (const callStaffId of ['action_13_aab3_cde4', 'action_1780470089393_454', 'action_1780929433525_48']) {
    const cn = byId.get(callStaffId);
    if (cn?.data?.data) {
      cn.data.data.target = { reply: true };
    }
  }
  // Make video guide replies & staff-denial reply ephemeral so they don't clutter the ticket
  for (const ephemReplyId of [
    'action_9_767c_9706',
    'action_1780470084554_129',
    'action_1780929439245_264',
    'action_1782090209183_591',
    'action_1782090236345_594',
    'action_1782090266662_281',
    'action_1782665987381_173',
    'action_95_02ea_e64c',
  ]) {
    const rn = byId.get(ephemReplyId);
    if (rn?.data?.data) {
      rn.data.data.ephemeral = true;
      rn.data.data.message_hidden = true;
      rn.data.data.stay_hidden = true;
    }
  }

  // 8. Set `success_handles: true` on `action_1784993206248_181` (DM customer) routing BOTH success & error to `action_73_f38b_c5ff`
  const dmNode = byId.get('action_1784993206248_181');
  if (dmNode?.data?.data) {
    dmNode.data.data.success_handles = true;
  }

  // 9. Allow Shop + Supporter + pos >= 137 + ADMIN + Owner + Fuyumi in condition_88 / 104 / 135
  const staffShopCsv = `${ROLE_SUPPORTER},${ROLE_SHOP},${POS_137_CSV}`;
  for (const childId of ['conChild92_65ot936sm', 'conChild108_3sozjbqof', 'conChild138_szc7jicxh']) {
    const cn = byId.get(childId);
    if (cn?.data?.data) {
      cn.data.data.id = staffShopCsv;
      cn.data.data.any_of = true;
      cn.data.data.all_of = false;
      cn.data.data.not = false;
      cn.data.data.option = 'channel';
      cn.data.data.validated = true;
    }
  }

  const keptEdges = edges.filter(
    (e) =>
      !(e.source === 'action_1784993206248_181' && e.target === 'action_73_f38b_c5ff') &&
      !(e.source === 'v2_button_comp_1780453222402_frj6yx1rp' && e.target === 'action_79_cfb2_ac95') &&
      !(e.source === 'v2_button_comp_1780461046944_jqhh53sysgc' && e.target === 'condition_88_a40d_ccf3') &&
      !(e.source === 'v2_button_comp_1780462635987_moue6q6501' && e.target === 'condition_104_e85b_4b17') &&
      !(e.source === 'v2_button_comp_1780928595819_m5dywe0dsf' && e.target === 'condition_135_a4d3_febd'),
  );

  addEdgeDedup(
    keptEdges,
    makeCustomEdge('action_1784993206248_181', 'action_73_f38b_c5ff', 'success_actions', 'action'),
  );
  addEdgeDedup(
    keptEdges,
    makeCustomEdge('action_1784993206248_181', 'action_73_f38b_c5ff', 'error_actions', 'action'),
  );

  // Add Fuyumi / Owner / ADMIN pre-checks for condition_88, condition_104, condition_135
  const staffConfirmSpecs = [
    {
      prefix: 'ld_cf_gp',
      btnId: 'v2_button_comp_1780461046944_jqhh53sysgc',
      condId: 'condition_88_a40d_ccf3',
      okTarget: 'action_45_0203_c735',
      x: 400,
    },
    {
      prefix: 'ld_cf_rb',
      btnId: 'v2_button_comp_1780462635987_moue6q6501',
      condId: 'condition_104_e85b_4b17',
      okTarget: 'action_1780420994587_61',
      x: 1100,
    },
    {
      prefix: 'ld_cf_ct',
      btnId: 'v2_button_comp_1780928595819_m5dywe0dsf',
      condId: 'condition_135_a4d3_febd',
      okTarget: 'action_1780928817828_674',
      x: 1800,
    },
  ];

  for (const sp of staffConfirmSpecs) {
    const uCond = `${sp.prefix}_uid`;
    const uFuy = `${sp.prefix}_fuy`;
    const uOwn = `${sp.prefix}_own`;
    const uElse = `${sp.prefix}_uelse`;
    makeCmpBlock(
      nodes,
      keptEdges,
      uCond,
      '{user_id}',
      [
        { id: uFuy, value: FUYUMI_ID },
        { id: uOwn, value: OWNER_ID },
      ],
      uElse,
      { x: sp.x, y: 1550 },
    );
    const pCond = `${sp.prefix}_perm`;
    const pAdm = `${sp.prefix}_adm`;
    const pElse = `${sp.prefix}_pelse`;
    makePermsBlock(
      nodes,
      keptEdges,
      pCond,
      { self: true },
      ['ADMINISTRATOR'],
      pAdm,
      pElse,
      { x: sp.x, y: 1820 },
    );
    addEdgeDedup(keptEdges, makeCustomEdge(sp.btnId, uCond));
    addEdgeDedup(keptEdges, makeCustomEdge(uFuy, sp.okTarget));
    addEdgeDedup(keptEdges, makeCustomEdge(uOwn, sp.okTarget));
    addEdgeDedup(keptEdges, makeCustomEdge(uElse, pCond));
    addEdgeDedup(keptEdges, makeCustomEdge(pAdm, sp.okTarget));
    addEdgeDedup(keptEdges, makeCustomEdge(pElse, sp.condId));
  }

  // 10. Category-guard `action_83_0c8c_e87d` (Close Ticket button `v2_button_comp_1780453222402_frj6yx1rp`)
  const closeCatDeny = makeEphemeralTextReply(
    'act_ld_close_cat_deny',
    '<:ui_warn:1574471892511891537> **Chỉ được phép xóa các kênh thuộc danh mục Ticket!**',
    { x: 2300, y: 3900 },
  );
  const badOrderType = makeEphemeralTextReply(
    'act_ld_bad_order_type',
    '<:ui_warn:1574471892511891537> **Loại đơn không hợp lệ!**',
    { x: 900, y: 980 },
  );
  nodes.push(closeCatDeny, badOrderType);

  const closeCatCond = 'ld_close_cat_cond';
  const closeCatYes = 'ld_close_cat_yes';
  const closeCatNo = 'ld_close_cat_else';
  makeCmpBlock(
    nodes,
    keptEdges,
    closeCatCond,
    '{channel_parent_id}',
    [{ id: closeCatYes, op: 'matches_pattern', value: TICKET_CATEGORIES_REGEX }],
    closeCatNo,
    { x: 2050, y: 3720 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('v2_button_comp_1780453222402_frj6yx1rp', closeCatCond));
  addEdgeDedup(keptEdges, makeCustomEdge(closeCatYes, 'action_79_cfb2_ac95'));
  addEdgeDedup(keptEdges, makeCustomEdge(closeCatNo, closeCatDeny.id));
  addEdgeDedup(keptEdges, makeCustomEdge('$else_20_3b67_c8dc', badOrderType.id));

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

export function patchGetorderSlash(rawElements) {
  // Remove broken conChild17_ql1v5tsl1 (User ID inside Role Condition!)
  let elements = removeNodesAndEdges(clone(rawElements), ['conChild17_ql1v5tsl1']);
  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // 1. Add `.`, `Huyễn Chủ`, `Tuyết Nguyệt`, `Sêu sêu đẹp`, `Huyền Thiên`, `Shop` to root allowed_roles
  ensureAllowedRoles(byId.get('root'), [ROLE_SHOP, ...POS_137_ROLES]);

  // 2. Add structured `emoji` object on `adv_button9_xm1azmg6h`
  const btn = byId.get('adv_button9_xm1azmg6h');
  if (btn?.data?.data) {
    btn.data.data.emoji = {
      id: '1520713958800228452',
      name: 'Quantum_Honkai_Star_Rail',
      animated: false,
    };
    btn.data.data.emoji_id = '1520713958800228452';
    btn.data.data.showReplies = 'hide';
  }

  // 3. Update `conChild15_7xgqk0sd9` to include all 5 `pos >= 137` roles (including `.` & `Huyễn Chủ`)
  const c15 = byId.get('conChild15_7xgqk0sd9');
  if (c15?.data?.data) {
    c15.data.data.id = POS_137_CSV;
    c15.data.data.any_of = true;
    c15.data.data.all_of = false;
    c15.data.data.not = false;
    c15.data.data.option = 'channel';
    c15.data.data.validated = true;
  }

  // 4. Check Owner (`511187329889861651`) & Fuyumi (`757091869183311872`) via Comparison Condition + ADMIN Permissions Condition,
  //    and wire `$else_11_dbf2_0a75` to ephemeral denial!
  const denyReset = makeEphemeralTextReply(
    'act_go_reset_deny',
    '<:ui_warn:1574471892511891537> **Chỉ Tiểu thư Fuyumi, Chủ Server hoặc Ban Quản Trị Cấp Cao (`>= Huyền Thiên Hồ Sứ`) mới có quyền Reset số đơn!**',
    { x: 520, y: 980 },
  );
  nodes.push(denyReset);

  const keptEdges = edges.filter(
    (e) => !(e.source === 'adv_button9_xm1azmg6h' && e.target === 'condition_11_4220_adb1'),
  );

  const goUidCond = 'go_uid_cond';
  const goFuy = 'go_uid_fuyumi';
  const goOwn = 'go_uid_owner';
  const goUidElse = 'go_uid_else';
  makeCmpBlock(
    nodes,
    keptEdges,
    goUidCond,
    '{user_id}',
    [
      { id: goFuy, value: FUYUMI_ID },
      { id: goOwn, value: OWNER_ID },
    ],
    goUidElse,
    { x: 180, y: 460 },
  );
  const goPermCond = 'go_perm_cond';
  const goPermAdmin = 'go_perm_admin';
  const goPermElse = 'go_perm_else';
  makePermsBlock(
    nodes,
    keptEdges,
    goPermCond,
    { self: true },
    ['ADMINISTRATOR'],
    goPermAdmin,
    goPermElse,
    { x: 180, y: 700 },
  );

  addEdgeDedup(keptEdges, makeCustomEdge('adv_button9_xm1azmg6h', goUidCond));
  addEdgeDedup(keptEdges, makeCustomEdge(goFuy, 'action_20_15d7_708d'));
  addEdgeDedup(keptEdges, makeCustomEdge(goOwn, 'action_20_15d7_708d'));
  addEdgeDedup(keptEdges, makeCustomEdge(goUidElse, goPermCond));
  addEdgeDedup(keptEdges, makeCustomEdge(goPermAdmin, 'action_20_15d7_708d'));
  addEdgeDedup(keptEdges, makeCustomEdge(goPermElse, 'condition_11_4220_adb1'));
  addEdgeDedup(keptEdges, makeCustomEdge('$else_11_dbf2_0a75', denyReset.id));

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

export function patchQrSlash(rawElements) {
  const elements = clone(rawElements);
  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // 1. Remove foreign `815415859286769684` (DJ) & add SuMi `pos >= 137` + `Shop` roles
  ensureAllowedRoles(
    byId.get('root'),
    [ROLE_SHOP, ...POS_137_ROLES],
    ['815415859286769684'],
  );

  // 2. Validate `so_tien` (`^[1-9][0-9]*$`)
  const badAmtMsg = makeEphemeralTextReply(
    'act_qr_bad_amount',
    '<:ui_warn:1574471892511891537> **Số tiền không hợp lệ!** Vui lòng chỉ nhập số nguyên dương VND (ví dụ: `10000`, `500000`, không kèm chữ hay ký tự đặc biệt).',
    { x: 420, y: 360 },
  );
  nodes.push(badAmtMsg);

  const keptEdges = edges.filter(
    (e) => !(e.source === 'root' && e.target === 'action_7_c991_23b9'),
  );
  const amtCond = 'cond_qr_so_tien';
  const amtOk = 'conChild_qr_so_tien_ok';
  const amtElse = 'conChild_qr_so_tien_else';
  makeCmpBlock(
    nodes,
    keptEdges,
    amtCond,
    '{option_so_tien}',
    [{ id: amtOk, op: 'matches_pattern', value: '^[1-9][0-9]*$' }],
    amtElse,
    { x: 0, y: 140 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('root', amtCond));
  addEdgeDedup(keptEdges, makeCustomEdge(amtOk, 'action_7_c991_23b9'));
  addEdgeDedup(keptEdges, makeCustomEdge(amtElse, badAmtMsg.id));

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

// ============================================================================
// 3. MODERATION, STICKY & GIVEAWAY PATCHERS
// ============================================================================

export function patchCheckwarnSlash(rawElements) {
  // 1. Delete broken `action_7_4aab_a589` and bypass 1s wait `action_10_4380_fcab`
  let elements = removeNodesAndEdges(clone(rawElements), ['action_7_4aab_a589']);
  elements = bypassAndRemoveNode(elements, 'action_10_4380_fcab');

  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  const mainV2 = byId.get('action_1783406003563');
  if (mainV2?.data?.data) {
    // Clean unused legacy embeds on V2 message
    mainV2.data.data.message = { content: '', embeds: [] };
  }

  // 2. Branch on empty `{BGVAR_warndata[option_user]}` -> "Chưa có cảnh cáo nào." (avoids Discord 400 on empty V2 TextDisplay)
  const emptyV2 = clone(mainV2);
  emptyV2.id = 'act_cw_no_warnings';
  emptyV2.position = { x: -240, y: 776 };
  const comps = emptyV2.data?.data?.componentsV2Data?.components || [];
  for (const c of comps) {
    if (c.id === 'comp_1783408558666_mre1vu3sg' && c.data) {
      c.data.content = 'Chưa có cảnh cáo nào.';
    }
    c.id = `${c.id}_empty`;
    if (c.parent_id) c.parent_id = `${c.parent_id}_empty`;
  }
  nodes.push(emptyV2);

  const keptEdges = edges.filter(
    (e) => !(e.source === 'root' && e.target === 'action_1783406003563'),
  );
  const cwCond = 'cond_cw_empty';
  const cwIsEmpty = 'conChild_cw_is_empty';
  const cwHasWarn = 'conChild_cw_has_warn';
  makeCmpBlock(
    nodes,
    keptEdges,
    cwCond,
    '{BGVAR_warndata[option_user]}',
    [{ id: cwIsEmpty, op: 'equal_to', value: '' }],
    cwHasWarn,
    { x: 160, y: 360 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('root', cwCond));
  addEdgeDedup(keptEdges, makeCustomEdge(cwIsEmpty, emptyV2.id));
  addEdgeDedup(keptEdges, makeCustomEdge(cwHasWarn, 'action_1783406003563'));

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

export function patchDelwarnSlash(rawElements) {
  // Migrate foreign OctopusShiro emojis first (`1524093891165425710` -> `ui_warn`, `1523751645366849586` -> `semiworking`, `1524094506704703700` -> `ui_check`)
  // Keep valid SuMi `<:cancel:1524095960559386745>`!
  let elements = rewriteStringsDeep(clone(rawElements), (s) =>
    s
      .replace(/<a:943832alertastaff2000:1524093891165425710>/g, '<:ui_warn:1574471892511891537>')
      .replace(/<:moderator:1523751645366849586>/g, '<:semiworking:1511426911157485698>')
      .replace(/<:whitelisted:1524094506704703700>/g, '<:ui_check:1574471868306558976>')
      .replace(/Xác nhân đồng ý\?/g, 'Xác nhận đồng ý?'),
  );

  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // 1. Add `.` & `Huyễn Chủ` (+ Sêu sêu đẹp & Huyết Nguyệt) to allowed_roles
  ensureAllowedRoles(byId.get('root'), [
    ROLE_DOT,
    ROLE_HUYEN_CHU,
    ROLE_SEU_DEP,
    ROLE_HUYET_NGUYET,
  ]);

  // 2. Replace `remove_all "z"` (`action_7_c13e_f579`, `action_11_59dd_fb45`, `action_1783441655935_411`, `action_1783441664792_13`) with `delete_var`
  const deleteVarSpecs = [
    ['action_7_c13e_f579', 'solanwarn'],
    ['action_11_59dd_fb45', 'reasonwarn'],
    ['action_1783441655935_411', 'timewarn'],
    ['action_1783441664792_13', 'modwarn'],
  ];
  for (const [nid, refName] of deleteVarSpecs) {
    const n = byId.get(nid);
    if (n?.data) {
      n.data.node_options = clone(CANONICAL_DELETE_VAR_NODE_OPTIONS);
      n.data.data = {
        type: 'delete_var',
        reference: refName,
        target: { variable: '{option_user}' },
        validated: true,
        guild_id: '',
        linked: true,
      };
    }
  }

  // 3. Set `"who_can_press": "user"` on `v2_button_comp_1783442792247_aieujpczn` + sync `action_14_eb25_5a53`
  const btn = byId.get('v2_button_comp_1783442792247_aieujpczn');
  if (btn?.data?.data) {
    btn.data.data.who_can_press = 'user';
    btn.data.data.who_can_press_message =
      '<:cancel:1524095960559386745> {user} bạn không phải người thực hiện lệnh này.';
    btn.data.data.emoji_id = '1574471868306558976';
  }
  const act14 = byId.get('action_14_eb25_5a53');
  const compBtn = act14?.data?.data?.componentsV2Data?.components?.find(
    (c) => c.id === 'comp_1783442792247_aieujpczn',
  );
  if (compBtn) {
    compBtn.data = {
      node_options: {
        title: 'Button',
        description: 'ComponentsV2 button',
        v2ComponentId: 'comp_1783442792247_aieujpczn',
        v2ParentId: 'comp_1783442791622_mr4bdo2mp',
      },
      data: {
        type: 'button',
        label: 'Xác nhận',
        style: 'DANGER',
        v2ComponentId: 'comp_1783442792247_aieujpczn',
        validated: true,
        who_can_press: 'user',
        who_can_press_message:
          '<:cancel:1524095960559386745> {user} bạn không phải người thực hiện lệnh này.',
        emoji_id: '1574471868306558976',
      },
      __selected: false,
    };
  }

  // 4. Fix `"FF0046"` -> `"#FF0046"` & ephemeral on `action_32_df50_80b8`
  const act32 = byId.get('action_32_df50_80b8');
  if (act32?.data?.data) {
    act32.data.data.ephemeral = true;
    act32.data.data.message_hidden = true;
    act32.data.data.stay_hidden = true;
    const c0 = act32.data.data.componentsV2Data?.components?.[0];
    if (c0?.data?.accent_color === 'FF0046') {
      c0.data.accent_color = '#FF0046';
    }
  }

  // 5. Block self-delwarn (`{option_user} == {user_id}`), immune targets, & peer/higher targets for `< 137` mods
  const keptEdges = edges.filter(
    (e) => !(e.source === 'root' && e.target === 'action_14_eb25_5a53'),
  );
  const guardEntry = attachModerationHierarchyGuard(
    nodes,
    keptEdges,
    'dw_guard',
    '{option_user}',
    'action_14_eb25_5a53',
    { x: -120, y: 120 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('root', guardEntry));

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

export function patchKickSlash(rawElements) {
  // 1. Delete dead `option_9_cf0a_5ade`
  let elements = removeNodesAndEdges(clone(rawElements), ['option_9_cf0a_5ade']);
  // 2. Fix `{option_lí_do}` -> `{option_reason}`
  elements = rewriteStringsDeep(elements, (s) =>
    s.replace(/\{option_lí_do\}/g, '{option_reason}'),
  );

  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // 3. Add `.` & `Huyễn Chủ` (+ Sêu sêu đẹp & Huyết Nguyệt) to allowed_roles
  ensureAllowedRoles(byId.get('root'), [
    ROLE_DOT,
    ROLE_HUYEN_CHU,
    ROLE_SEU_DEP,
    ROLE_HUYET_NGUYET,
  ]);

  // Wire success_handles on `action_11_6c62_9b55` so failed kicks reply cleanly instead of hanging
  const kickAct = byId.get('action_11_6c62_9b55');
  const kickErrReply = makeEphemeralTextReply(
    'act_kick_err_reply',
    '<:ui_warn:1574471892511891537> **Không thể Kick thành viên này!** Vui lòng kiểm tra thứ bậc Role của Bot và quyền hạn hiện tại.',
    { x: 480, y: 2300 },
  );
  nodes.push(kickErrReply);

  const keptEdges = edges.filter(
    (e) =>
      !(e.source === 'root' && e.target === 'action_11_6c62_9b55') &&
      !(e.source === 'action_11_6c62_9b55' && e.target === 'action_13_6304_9cae'),
  );
  if (kickAct?.data?.data) {
    kickAct.data.data.success_handles = true;
  }
  addEdgeDedup(
    keptEdges,
    makeCustomEdge('action_11_6c62_9b55', 'action_13_6304_9cae', 'success_actions', 'action'),
  );
  addEdgeDedup(
    keptEdges,
    makeCustomEdge('action_11_6c62_9b55', kickErrReply.id, 'error_actions', 'action'),
  );

  // 4. Enforce full target immunity + peer/higher mod rank checks
  const guardEntry = attachModerationHierarchyGuard(
    nodes,
    keptEdges,
    'kick_guard',
    '{option_user}',
    'action_11_6c62_9b55',
    { x: 0, y: 150 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('root', guardEntry));

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

export function patchWarnSlash(rawElements) {
  // 1. Migrate foreign OctopusShiro inline emojis (`1523751645366849586`, `1524093891165425710`)
  let elements = rewriteStringsDeep(clone(rawElements), (s) =>
    s
      .replace(/<:moderator:1523751645366849586>/g, '<:semiworking:1511426911157485698>')
      .replace(/<a:943832alertastaff2000:1524093891165425710>/g, '<:ui_warn:1574471892511891537>'),
  );
  // Bypass unnecessary 1s wait before reply so warn responds faster
  elements = bypassAndRemoveNode(elements, 'action_1783427106434_487');

  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // Add `.` & `Huyễn Chủ` (+ Sêu sêu đẹp & Huyết Nguyệt) to allowed_roles
  ensureAllowedRoles(byId.get('root'), [
    ROLE_DOT,
    ROLE_HUYEN_CHU,
    ROLE_SEU_DEP,
    ROLE_HUYET_NGUYET,
  ]);

  // 2. Keep `{BGVAR_warndata[option_user]}` without literal `\\n`
  const warnDataNode = byId.get('action_1783427102856_712');
  if (warnDataNode?.data?.data) {
    warnDataNode.data.data.value =
      '{BGVAR_warndata[option_user]}\n**Reason:** {option_reason} - <t:{time_now_unix}:R>\n<:semiworking:1511426911157485698> **Moderator:** <@{user_id}>\n';
    warnDataNode.data.data.operation = 'unshift';
    warnDataNode.data.data.text_operation = 'set';
    warnDataNode.data.data.position = '';
  }

  // Clean unused V2 array on non-V2 `action_44_9e1c_a7ae`
  const act44 = byId.get('action_44_9e1c_a7ae');
  if (act44?.data?.data) {
    act44.data.data.componentsV2Data = null;
  }

  // 3. Change `condition_51_e743_3d77` (`conChild54_473d`) to `less_than "6"`
  const c54 = byId.get('conChild54_473d');
  if (c54?.data?.data) {
    c54.data.data.type = 'less_than';
    c54.data.data.comparison_value = '6';
    c54.data.data.validated = true;
  }

  // 4. Cap `Tiểu Băng Hồ` (`pos=123`) at `168 hours` timeout instead of `ban_action` on BOTH 6/6 paths (`conChild39_baa0` & `$else_51_e7d3_cfb2`)
  const tieuBangCapNotice = makeEphemeralV2Reply(
    'act_warn_tb_cap_msg',
    '<:ui_warn:1574471892511891537> <@{option_user}> đã đạt mốc **6/6 warnings**! Do cấp bậc **« Tiểu Băng Hồ »** không có quyền Ban, hệ thống áp dụng mức phạt tối đa **Timeout 168 giờ (7 ngày)**.',
    '#F59E0B',
    { x: 1120, y: 2650 },
  );
  // On `$else_51_e7d3_cfb2` (>= 6 warnings already), interaction hasn't replied yet, so reply publicly/normally with V2 card then timeout 168h
  tieuBangCapNotice.data.data.ephemeral = false;
  delete tieuBangCapNotice.data.data.message_hidden;
  delete tieuBangCapNotice.data.data.stay_hidden;
  nodes.push(tieuBangCapNotice);

  const keptEdges = edges.filter(
    (e) =>
      !(e.source === 'root' && e.target === 'condition_51_e743_3d77') &&
      !(e.source === 'conChild39_baa0' && e.target === 'action_45_f3e6_15c6') &&
      !(e.source === '$else_51_e7d3_cfb2' && e.target === 'action_57_165e_72bd'),
  );

  // Ban-capable roles: pos >= 137 + Chấp Pháp (124) (plus Fuyumi, Owner, ADMIN)
  const banCapableCsv = `${POS_137_CSV},${ROLE_CHAP_PHAP}`;

  // Gate A: 6th warning (`conChild39_baa0` — `action_1783427109870_895` already replied!)
  const banGate6 = attachCallerAuthorityGate(
    nodes,
    keptEdges,
    'warn_ban6',
    banCapableCsv,
    'action_45_f3e6_15c6',
    'action_1783451597308_169', // 168 hours timeout!
    { x: 520, y: 2400 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('conChild39_baa0', banGate6));

  // Gate B: Already at 6/6 (`$else_51_e7d3_cfb2` — needs initial reply first!)
  const banGateElse = attachCallerAuthorityGate(
    nodes,
    keptEdges,
    'warn_ban_else',
    banCapableCsv,
    'action_57_165e_72bd',
    tieuBangCapNotice.id,
    { x: 1050, y: 2150 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('$else_51_e7d3_cfb2', banGateElse));
  addEdgeDedup(keptEdges, makeCustomEdge(tieuBangCapNotice.id, 'action_1783451597308_169'));

  // 5. Enforce full target immunity + peer/higher mod rank checks at root
  const guardEntry = attachModerationHierarchyGuard(
    nodes,
    keptEdges,
    'warn_guard',
    '{option_user}',
    'condition_51_e743_3d77',
    { x: 0, y: 120 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('root', guardEntry));

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

export function patchMuteSlash(rawElements) {
  // Remove backfire timeout (`action_1783318721747` & `action_1783318673038`) and redundant duplicate ad-hoc branches,
  // keeping canonical `action_9_bb52_ae5e` (`timeout_action`) & `action_1783318249884_976` (success embed) + `$else_26_1f9d_725b`
  let elements = removeNodesAndEdges(clone(rawElements), [
    'action_1783318673038',
    'action_1783318721747',
    'condition_16_89aa_6bdb',
    '$else_16_1635_92f3',
    'conChild69_3qs2g7v20',
    'condition_26_9ab0_7f6c',
    '$else_26_1f9d_725b',
    'conChild30_73jd10p4e',
    'conChild33_zfmlc1wx8',
    'condition_35_ae04_19af',
    '$else_35_d579_9d7b',
    'conChild38_q52idzm49',
    'action_41_7eb6_2fa5',
    'action_1783318995211',
    'action_1783319001918',
    'action_1783319006479',
    'conChild49_o4i6rpwsd',
    'condition_51_a0fe_2002',
    '$else_51_a320_9c40',
    'conChild55_159anf535',
    'conChild57_94c9q4zdk',
    'action_1783319175694_290',
    'action_1783319181017_605',
    'action_1783319194530_537',
    'action_1783319198342_253',
    'conChild68_nighou6kf',
    'action_1783350812736',
    'action_1783350835160',
    'action_15_2d0c_df37',
  ]);

  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // 1. Change "MUTE_MEMBERS" -> "MODERATE_MEMBERS" & add `.` + `Huyễn Chủ` (+ Sêu sêu đẹp & Huyết Nguyệt)
  const root = byId.get('root');
  if (root?.data?.data?.permissions) {
    root.data.data.permissions.required_permissions = ['MODERATE_MEMBERS'];
  }
  ensureAllowedRoles(root, [
    ROLE_DOT,
    ROLE_HUYEN_CHU,
    ROLE_SEU_DEP,
    ROLE_HUYET_NGUYET,
  ]);

  // Clean `action_1783318249884_976` (non-V2 embed reply)
  const okReply = byId.get('action_1783318249884_976');
  if (okReply?.data?.data) {
    okReply.data.data.componentsV2Data = null;
    okReply.data.data.target = { reply: true };
  }

  // 2. Wire `error_actions` on `action_9_bb52_ae5e` to an ephemeral `reply: true` message!
  const timeoutAct = byId.get('action_9_bb52_ae5e');
  if (timeoutAct?.data?.data) {
    timeoutAct.data.data.success_handles = true;
  }
  const muteErrReply = makeEphemeralTextReply(
    'act_mute_err_reply',
    '<:ui_warn:1574471892511891537> **Không thể Timeout thành viên!** Vui lòng kiểm tra định dạng thời gian (VD: `5min`, `1h`, `2d`, tối đa `28d`) và thứ bậc Role của Bot.',
    { x: 480, y: 2300 },
  );
  nodes.push(muteErrReply);
  addEdgeDedup(
    edges,
    makeCustomEdge('action_9_bb52_ae5e', 'action_1783318249884_976', 'success_actions', 'action'),
  );
  addEdgeDedup(
    edges,
    makeCustomEdge('action_9_bb52_ae5e', muteErrReply.id, 'error_actions', 'action'),
  );

  // 3. Enforce unified Target Immunity + Top-Authority (Fuyumi/Owner/ADMIN/pos>=137) + Mod Rank Checks (133, 124, 123) + Ephemeral Else Denial
  const guardEntry = attachModerationHierarchyGuard(
    nodes,
    edges,
    'mute_guard',
    '{option_user}',
    'action_9_bb52_ae5e',
    { x: 0, y: 150 },
  );
  addEdgeDedup(edges, makeCustomEdge('root', guardEntry));

  return finalizeElementsValidation([...nodes, ...edges]);
}

export function patchUnmuteSlash(rawElements) {
  const elements = clone(rawElements);
  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // 1. Add `.` & `Huyễn Chủ` (+ Sêu sêu đẹp & Huyết Nguyệt) to allowed_roles
  ensureAllowedRoles(byId.get('root'), [
    ROLE_DOT,
    ROLE_HUYEN_CHU,
    ROLE_SEU_DEP,
    ROLE_HUYET_NGUYET,
  ]);

  // 2. Set `"remove": true` (delete `"duration": "0"`) on `action_5_af52_1a55` + wire `error_actions`
  const unmuteAct = byId.get('action_5_af52_1a55');
  if (unmuteAct?.data?.data) {
    delete unmuteAct.data.data.duration;
    unmuteAct.data.data.remove = true;
    unmuteAct.data.data.success_handles = true;
  }

  const unmuteErrReply = makeEphemeralTextReply(
    'act_unmute_err_reply',
    '<:ui_warn:1574471892511891537> **Không thể gỡ Timeout cho thành viên này!** Vui lòng kiểm tra trạng thái Timeout và thứ bậc Role của Bot.',
    { x: 480, y: 2300 },
  );
  nodes.push(unmuteErrReply);

  const keptEdges = edges.filter(
    (e) =>
      !(e.source === 'root' && e.target === 'action_5_af52_1a55') &&
      !(e.source === 'action_5_af52_1a55' && e.target === 'action_11_cab6_dd88'),
  );
  addEdgeDedup(
    keptEdges,
    makeCustomEdge('action_5_af52_1a55', 'action_11_cab6_dd88', 'success_actions', 'action'),
  );
  addEdgeDedup(
    keptEdges,
    makeCustomEdge('action_5_af52_1a55', unmuteErrReply.id, 'error_actions', 'action'),
  );

  // 3. Block self-unmute, immune targets (Fuyumi, Owner, Bot, ADMIN, pos >= 137), & peer/higher mod rank checks (133, 124, 123)
  const guardEntry = attachModerationHierarchyGuard(
    nodes,
    keptEdges,
    'unmute_guard',
    '{option_user}',
    'action_5_af52_1a55',
    { x: 0, y: 150 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('root', guardEntry));

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

export function patchStickySetSlash(rawElements) {
  const elements = clone(rawElements);
  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // 1. Replace `s_err_reply` with valid `advanced_message` (CANONICAL_ADV_MSG_NODE_OPTIONS, full embed schema, ephemeral: true, message_hidden: true, stay_hidden: true)
  const sErr = byId.get('s_err_reply');
  if (sErr) {
    const replacement = makeEphemeralEmbedReply(
      's_err_reply',
      {
        title: '<:ui_warn:1574471892511891537> {error_message}',
        description: '{error_reason}\n{error_helper_text}',
        color: '#FF0000',
        footerText: '{error_block}',
      },
      sErr.position || { x: -450, y: 200 },
    );
    sErr.data = replacement.data;
  }

  // 2. Restrict `s_guard_perms_has` to `["ADMINISTRATOR"]` ONLY (closes `MANAGE_CHANNELS` pos=69 leak!)
  const permsHas = byId.get('s_guard_perms_has');
  if (permsHas?.data?.data) {
    permsHas.data.data.permissions = ['ADMINISTRATOR'];
    permsHas.data.data.validated = true;
  }

  // 3. Allow all 5 `pos >= 137` roles in `s_guard_role_match` + add Fuyumi & Owner pre-check
  const roleMatch = byId.get('s_guard_role_match');
  if (roleMatch?.data?.data) {
    roleMatch.data.data.id = POS_137_CSV;
    roleMatch.data.data.name = 'Senior Staff (>= 137)';
    roleMatch.data.data.any_of = true;
    roleMatch.data.data.all_of = false;
    roleMatch.data.data.not = false;
    roleMatch.data.data.option = 'channel';
    roleMatch.data.data.validated = true;
  }

  const sDeny = byId.get('s_deny_reply');
  if (sDeny?.data?.data) {
    sDeny.data.data.ephemeral = true;
    sDeny.data.data.message_hidden = true;
    sDeny.data.data.stay_hidden = true;
    sDeny.data.data.message.content =
      '<:ui_warn:1574471892511891537> Bạn cần quyền **Administrator** hoặc thuộc Ban Quản Trị Cấp Cao (**>= Huyền Thiên Hồ Sứ**) để dùng lệnh này.';
  }

  // 4. Migrate foreign OctopusShiro `1520500390699995199` in `s_modal` -> SuMi/App `su_sparkle` & default `"none"`
  const sModal = byId.get('s_modal');
  const reactComp = sModal?.data?.data?.modal_settings?.components?.[3];
  if (reactComp) {
    reactComp.description =
      'VD: <a:su_sparkle:1573411649543737426>, su_sparkle:1573411649543737426, hoặc none';
    reactComp.placeholder = 'none';
    reactComp.defaultValue = 'none';
  }

  const keptEdges = edges.filter(
    (e) => !(e.source === 'root' && e.target === 's_guard_role'),
  );
  const uidCond = 's_guard_uid';
  const uidFuy = 's_guard_uid_fuyumi';
  const uidOwn = 's_guard_uid_owner';
  const uidElse = 's_guard_uid_else';
  makeCmpBlock(
    nodes,
    keptEdges,
    uidCond,
    '{user_id}',
    [
      { id: uidFuy, value: FUYUMI_ID },
      { id: uidOwn, value: OWNER_ID },
    ],
    uidElse,
    { x: 0, y: 120 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('root', uidCond));
  addEdgeDedup(keptEdges, makeCustomEdge(uidFuy, 's_modal'));
  addEdgeDedup(keptEdges, makeCustomEdge(uidOwn, 's_modal'));
  addEdgeDedup(keptEdges, makeCustomEdge(uidElse, 's_guard_role'));

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

export function patchStickyOffSlash(rawElements) {
  const elements = clone(rawElements);
  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // 1. Replace `o_err_reply` with valid `advanced_message` (CANONICAL_ADV_MSG_NODE_OPTIONS, full embed schema, ephemeral: true, message_hidden: true, stay_hidden: true)
  const oErr = byId.get('o_err_reply');
  if (oErr) {
    const replacement = makeEphemeralEmbedReply(
      'o_err_reply',
      {
        title: '<:ui_warn:1574471892511891537> {error_message}',
        description: '{error_reason}\n{error_helper_text}',
        color: '#FF0000',
        footerText: '{error_block}',
      },
      oErr.position || { x: -450, y: 200 },
    );
    oErr.data = replacement.data;
  }

  // 2. Restrict `o_guard_perms_has` to `["ADMINISTRATOR"]` ONLY
  const permsHas = byId.get('o_guard_perms_has');
  if (permsHas?.data?.data) {
    permsHas.data.data.permissions = ['ADMINISTRATOR'];
    permsHas.data.data.validated = true;
  }

  // 3. Allow all 5 `pos >= 137` roles in `o_guard_role_match` + add Fuyumi & Owner pre-check
  const roleMatch = byId.get('o_guard_role_match');
  if (roleMatch?.data?.data) {
    roleMatch.data.data.id = POS_137_CSV;
    roleMatch.data.data.name = 'Senior Staff (>= 137)';
    roleMatch.data.data.any_of = true;
    roleMatch.data.data.all_of = false;
    roleMatch.data.data.not = false;
    roleMatch.data.data.option = 'channel';
    roleMatch.data.data.validated = true;
  }

  const oDeny = byId.get('o_deny_reply');
  if (oDeny?.data?.data) {
    oDeny.data.data.ephemeral = true;
    oDeny.data.data.message_hidden = true;
    oDeny.data.data.stay_hidden = true;
    oDeny.data.data.message.content =
      '<:ui_warn:1574471892511891537> Bạn cần quyền **Administrator** hoặc thuộc Ban Quản Trị Cấp Cao (**>= Huyền Thiên Hồ Sứ**) để dùng lệnh này.';
  }

  const keptEdges = edges.filter(
    (e) => !(e.source === 'root' && e.target === 'o_guard_role'),
  );
  const uidCond = 'o_guard_uid';
  const uidFuy = 'o_guard_uid_fuyumi';
  const uidOwn = 'o_guard_uid_owner';
  const uidElse = 'o_guard_uid_else';
  makeCmpBlock(
    nodes,
    keptEdges,
    uidCond,
    '{user_id}',
    [
      { id: uidFuy, value: FUYUMI_ID },
      { id: uidOwn, value: OWNER_ID },
    ],
    uidElse,
    { x: 0, y: 120 },
  );
  addEdgeDedup(keptEdges, makeCustomEdge('root', uidCond));
  addEdgeDedup(keptEdges, makeCustomEdge(uidFuy, 'o_ack_reply'));
  addEdgeDedup(keptEdges, makeCustomEdge(uidOwn, 'o_ack_reply'));
  addEdgeDedup(keptEdges, makeCustomEdge(uidElse, 'o_guard_role'));

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

export function patchGiveawayOrUpdateSlash(name, rawElements) {
  let elements = clone(rawElements);

  // On `giveaway_check`, migrate foreign OctopusShiro inline emojis in `gk_v2_octo` to live Bot Application Emojis
  // (Application Emojis belong to bot 916469360401453067 so they render in BOTH SuMi & OctopusShiro!)
  if (name === 'giveaway_check') {
    elements = rewriteStringsDeep(elements, (s) =>
      s
        .replace(/<:owowow:1520500390699995199>/g, '<:ui_gift_box:1574472289032999042>')
        .replace(/<a:SilvervaleMelts:1466024241089478750>/g, '<a:su_sparkle:1573411649543737426>')
        .replace(/<:moderator:1523751645366849586>/g, '<:su_shield_def:1573412323543224361>')
        .replace(/<:PinkDash:1518835685971464312>/g, '<a:kawaii_kawaiiPinkRibbon:1571060989338718288>')
        .replace(/<:light_pink_dash:1518835955145117748>/g, '<:su_pin_sigil:1573410516297064580>')
        .replace(/<:whitelisted:1524094506704703700>/g, '<:ui_check:1574471868306558976>'),
    );
  }

  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // 1. Add missing `source: optId, target: "root", type: "step"` edges on all `opt_*` nodes
  for (const n of nodes) {
    if (n.type === 'option') {
      addEdgeDedup(edges, makeStepEdge(n.id, 'root'));
    }
  }

  // 2. Attach `err_wait -> err_fallback_msg` (`useComponentsV2: true` on `giveaway_check`, Embed on the other 5 + `/update`)
  if (byId.has('err_wait') && !byId.has('err_fallback_msg')) {
    const errPos = byId.get('err_wait').position || { x: -450, y: 200 };
    const fallbackPos = { x: errPos.x, y: errPos.y + 180 };
    const fallbackNode =
      name === 'giveaway_check'
        ? makeEphemeralV2Reply(
            'err_fallback_msg',
            '<:ui_warn:1574471892511891537> **Đã xảy ra lỗi tạm thời khi kiểm tra Giveaway.** Vui lòng thử lại sau giây lát!',
            '#EF4444',
            fallbackPos,
          )
        : makeEphemeralEmbedReply(
            'err_fallback_msg',
            {
              title: '<:ui_warn:1574471892511891537> Không thể hoàn tất thao tác',
              description:
                'Hệ thống vừa gặp gián đoạn tạm thời khi xử lý lệnh. Vui lòng thử lại sau giây lát nhé!',
              color: '#EF4444',
              footerText: 'Nhiễm Nhiễm • SuMi Family',
            },
            fallbackPos,
          );
    nodes.push(fallbackNode);
    addEdgeDedup(edges, makeCustomEdge('err_wait', 'err_fallback_msg'));
  }

  // 3. Add structured `emoji` objects on `btn_join` & `btn_luck` in `giveaway_create`
  if (name === 'giveaway_create') {
    const btnJoin = byId.get('btn_join');
    if (btnJoin?.data?.data) {
      btnJoin.data.data.emoji = {
        id: '1511261145292472350',
        name: 'DoodleGift',
        animated: false,
      };
      btnJoin.data.data.emoji_id = '1511261145292472350';
    }
    const btnLuck = byId.get('btn_luck');
    if (btnLuck?.data?.data) {
      btnLuck.data.data.emoji = {
        id: '1511575728301543545',
        name: 'redticket',
        animated: false,
      };
      btnLuck.data.data.emoji_id = '1511575728301543545';
    }
  }

  return finalizeElementsValidation([...nodes, ...edges]);
}

export function patchGaFinalizeEvent14(rawElements) {
  const elements = clone(rawElements);
  const { nodes, edges } = splitElements(elements);

  // 1. Add 1s `wait_action` rest block (`seconds: "1"`, `success_handles: false`) inside `fin_lp` after `dm_win`
  //    (`dm_win` has `success_handles: true`, so wire BOTH `success_actions` & `error_actions` -> `fin_dm_wait`)
  const finDmWait = makeWaitNode('fin_dm_wait', '1', { x: 520, y: 3980 });

  // 2. Add 1s `wait_action` rest block between `end_edit_post -> end_ann`
  //    (`end_edit_post` has `success_handles: true`, so wire BOTH `success_actions` & `error_actions` -> `end_post_wait -> end_ann`)
  const endPostWait = makeWaitNode('end_post_wait', '1', { x: -340, y: 3770 });

  nodes.push(finDmWait, endPostWait);

  const keptEdges = edges.filter(
    (e) => !(e.source === 'end_edit_post' && e.target === 'end_ann'),
  );

  addEdgeDedup(keptEdges, makeCustomEdge('dm_win', finDmWait.id, 'success_actions', 'action'));
  addEdgeDedup(keptEdges, makeCustomEdge('dm_win', finDmWait.id, 'error_actions', 'action'));

  addEdgeDedup(keptEdges, makeCustomEdge('end_edit_post', endPostWait.id, 'success_actions', 'action'));
  addEdgeDedup(keptEdges, makeCustomEdge('end_edit_post', endPostWait.id, 'error_actions', 'action'));
  addEdgeDedup(keptEdges, makeCustomEdge(endPostWait.id, 'end_ann', 'action', 'action'));

  return finalizeElementsValidation([...nodes, ...keptEdges]);
}

// ============================================================================
// Bundle Builder & Comprehensive Offline Verification Suite
// ============================================================================

export const TARGET_ENABLED_SLASH_NAMES = [
  // Music (4)
  'play',
  'music',
  'queue',
  'sound',
  // Shop / Ticket / Order / Utility (6)
  'banggia',
  'delticket',
  'ticket',
  'lendon',
  'getorder',
  'qr',
  // Moderation (6)
  'kick',
  'warn',
  'delwarn',
  'checkwarn',
  'mute',
  'unmute',
  // Sticky (2)
  'sticky-set',
  'sticky-off',
  // Giveaway (6)
  'giveaway_create',
  'giveaway_end',
  'giveaway_cancel',
  'reroll',
  'giveaway_list',
  'giveaway_check',
];

export const ALL_TARGET_SLASH_NAMES = [...TARGET_ENABLED_SLASH_NAMES, 'update'];

const SLASH_PATCHER_DISPATCH = {
  play: patchPlaySlash,
  music: patchMusicSlash,
  sound: patchSoundSlash,
  queue: patchQueueSlash,
  banggia: patchBanggiaSlash,
  delticket: patchDelticketSlash,
  ticket: patchTicketSlash,
  lendon: patchLendonSlash,
  getorder: patchGetorderSlash,
  qr: patchQrSlash,
  checkwarn: patchCheckwarnSlash,
  delwarn: patchDelwarnSlash,
  kick: patchKickSlash,
  warn: patchWarnSlash,
  mute: patchMuteSlash,
  unmute: patchUnmuteSlash,
  'sticky-set': patchStickySetSlash,
  'sticky-off': patchStickyOffSlash,
  giveaway_create: (els) => patchGiveawayOrUpdateSlash('giveaway_create', els),
  giveaway_end: (els) => patchGiveawayOrUpdateSlash('giveaway_end', els),
  giveaway_cancel: (els) => patchGiveawayOrUpdateSlash('giveaway_cancel', els),
  reroll: (els) => patchGiveawayOrUpdateSlash('reroll', els),
  giveaway_list: (els) => patchGiveawayOrUpdateSlash('giveaway_list', els),
  giveaway_check: (els) => patchGiveawayOrUpdateSlash('giveaway_check', els),
  update: (els) => patchGiveawayOrUpdateSlash('update', els),
};

export function buildModMusicEventsBundle({
  slashDumpPath = DEFAULT_SLASH_DUMP_PATH,
  backupPath = DEFAULT_BACKUP_PATH,
} = {}) {
  const slashDump = JSON.parse(fs.readFileSync(slashDumpPath, 'utf8'));
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));

  const slashPatches = [];
  for (const name of ALL_TARGET_SLASH_NAMES) {
    const dumpIdx = slashDump.slash.findIndex((s) => s.name === name);
    if (dumpIdx < 0) throw new Error(`Slash command "${name}" not found in live dump`);
    const dumpCmd = slashDump.slash[dumpIdx];
    const backupCmd =
      backup.slash.find((s) => s.name === name && s.index === dumpIdx) ||
      backup.slash.find((s) => s.name === name);

    const patcher = SLASH_PATCHER_DISPATCH[name];
    const patchedElements = patcher(dumpCmd.elements);
    const { compressed_tree, actions_hash } = computeCompressedAndHash(patchedElements);

    const enabled = name === 'update' ? false : Boolean(backupCmd?.enabled ?? true);
    slashPatches.push({
      kind: 'slash',
      index: backupCmd?.index ?? dumpIdx,
      id: dumpCmd.id || backupCmd?.id || '',
      int_id: backupCmd?.int_id ?? null,
      name,
      groupId: dumpCmd.groupId || backupCmd?.groupId || null,
      enabled,
      elementsCount: patchedElements.length,
      actions_hash,
      elements: patchedElements,
      compressed_tree,
    });
  }

  const eventSpecs = [
    { index: 14, expectedName: 'GA — Finalize & DM', patchFn: patchGaFinalizeEvent14, handleErrors: true },
    { index: 18, expectedName: 'Music TrackStart Auto-Update', patchFn: patchMusicTrackStartEvent18, handleErrors: false },
    { index: 19, expectedName: 'Music AutoLeave (2 Phút)', patchFn: patchMusicAutoLeaveEvent19, handleErrors: false },
  ];

  const eventPatches = [];
  for (const spec of eventSpecs) {
    const ev = backup.event[spec.index];
    if (!ev || ev.name !== spec.expectedName) {
      throw new Error(`Event [${spec.index}] mismatch: expected "${spec.expectedName}", got "${ev?.name}"`);
    }
    const rawEls = JSON.parse(LZString.decompressFromBase64(ev.compressed_tree));
    const patchedElements = spec.patchFn(rawEls);
    const { compressed_tree, actions_hash } = computeCompressedAndHash(patchedElements);
    const rootNode = patchedElements.find((e) => !e.source && e.id === 'root');

    eventPatches.push({
      kind: 'event',
      index: spec.index,
      id: ev.id ?? null,
      int_id: ev.int_id,
      name: ev.name,
      type: rootNode?.data?.data?.type || ev.type || null,
      groupId: ev.groupId || null,
      enabled: Boolean(ev.enabled),
      handleErrors: spec.handleErrors,
      elementsCount: patchedElements.length,
      actions_hash,
      elements: patchedElements,
      compressed_tree,
    });
  }

  const variablePatches = [
    {
      action: 'upsert',
      name: 'ticket_ma_don_hang',
      reference: 'ticket_ma_don_hang',
      type: 'channel',
      dataType: 'text',
      defaultValue: '',
      global: false,
      groupId: '1780484036329',
    },
    {
      action: 'upsert',
      name: 'case_count',
      reference: 'case_count',
      type: 'server',
      dataType: 'number',
      defaultValue: '0',
      global: false,
      groupId: '1780484078903',
    },
    {
      action: 'upsert',
      name: 'sticky v2 reactions',
      reference: 'sticky_v2_reactions',
      type: 'channel',
      dataType: 'text',
      defaultValue: 'none',
      global: false,
      groupId: '1788203746228',
    },
  ];

  return {
    schemaVersion: 'v2.2B-track3B',
    generatedAt: new Date().toISOString(),
    counts: {
      enabledSlashPatched: TARGET_ENABLED_SLASH_NAMES.length,
      disabledSlashPatched: 1,
      totalSlashPatches: slashPatches.length,
      eventPatches: eventPatches.length,
      variablePatches: variablePatches.length,
    },
    slashPatches,
    eventPatches,
    variablePatches,
  };
}

function isPureUnicodePictograph(str) {
  // Non-ASCII Unicode emoji such as "📘", "📞", "✨" (must NOT contain digits or <: markup)
  return Boolean(str) && !/[<>:\dA-Za-z_]/.test(str) && /[^\x00-\x7F]/.test(str);
}

export function verifyModMusicEventsBundle(
  bundle,
  { slashDumpPath = DEFAULT_SLASH_DUMP_PATH } = {},
) {
  const slashDump = JSON.parse(fs.readFileSync(slashDumpPath, 'utf8'));
  const validEmojiIds = new Set([
    ...slashDump.appEmojis.map((e) => String(e.id)),
    ...slashDump.guildEmojis.map((e) => String(e.id)),
  ]);

  const errors = [];

  // 0. Exact patch inventory counts
  if (bundle.slashPatches.length !== 25) {
    errors.push(`Expected 25 slashPatches (24 enabled + /update), got ${bundle.slashPatches.length}`);
  }
  if (bundle.eventPatches.length !== 3) {
    errors.push(`Expected 3 eventPatches ([14], [18], [19]), got ${bundle.eventPatches.length}`);
  }
  if (bundle.variablePatches.length !== 3) {
    errors.push(`Expected 3 variablePatches, got ${bundle.variablePatches.length}`);
  }

  const allItems = [
    ...bundle.slashPatches.map((s) => ({ label: `slash:${s.name}`, isGa: /^(giveaway_|reroll$)/.test(s.name), item: s })),
    ...bundle.eventPatches.map((e) => ({ label: `event[${e.index}]:${e.name}`, isGa: false, item: e })),
  ];

  for (const { label, isGa, item } of allItems) {
    // Verify LZ round-trip parity
    const roundTripRaw = LZString.decompressFromBase64(item.compressed_tree);
    if (!roundTripRaw) {
      errors.push(`${label}: LZString.decompressFromBase64 returned empty`);
      continue;
    }
    const elements = JSON.parse(roundTripRaw);

    // 1. validateGraph & validateRegexSafety (including forbidAdminOnSuMiCheck for giveaway_*)
    const gErrs = validateGraph(elements, { forbidAdminOnSuMiCheck: isGa });
    for (const ge of gErrs) errors.push(`${label} [validateGraph]: ${ge}`);

    const { nodes, edges } = splitElements(elements);
    const outEdges = new Map();
    for (const ed of edges) {
      if (!outEdges.has(ed.source)) outEdges.set(ed.source, []);
      outEdges.get(ed.source).push(ed);
    }

    // 2. Root & Option & Modal & Validated & Wait & Regex & Hierarchy checks
    const root = nodes.find((n) => n.id === 'root');
    if (!root) {
      errors.push(`${label}: missing root node`);
    } else if (item.kind === 'slash') {
      const desc = root.data?.description || '';
      if (desc.length > 100) {
        errors.push(`${label}: root.data.description length ${desc.length} > 100`);
      }
    } else if (item.kind === 'event') {
      const hasErrorNode = nodes.some((n) => n.type === 'error');
      if (root.data?.data?.handleErrors === true && !hasErrorNode) {
        errors.push(`${label}: root.handleErrors=true without error_handler node`);
      }
    }

    for (const n of nodes) {
      const d = n.data?.data;
      // 100% validated: true on all data-bearing nodes
      if (d && typeof d === 'object' && n.type !== 'error') {
        if (d.validated !== true) {
          errors.push(`${label}: node ${n.id} (${n.type}) has data.validated !== true`);
        }
      }

      // Option checks: description <= 100 + connected to root via step edge
      if (n.type === 'option') {
        const odesc = d?.description || '';
        if (odesc.length > 100) {
          errors.push(`${label}.${n.id}: option description length ${odesc.length} > 100`);
        }
        const linkedToRoot = (outEdges.get(n.id) || []).some(
          (e) => e.target === 'root' && e.type === 'step',
        );
        if (!linkedToRoot) {
          errors.push(`${label}.${n.id}: option missing step edge to root`);
        }
      }

      // Action checks
      if (n.type === 'action' && d) {
        if (d.type === 'wait_action' && d.wait_mode !== 'later') {
          if (typeof d.seconds !== 'string' || !/^[1-9][0-9]*$/.test(d.seconds)) {
            errors.push(`${label}.${n.id}: wait_action.seconds must be positive integer string, got ${JSON.stringify(d.seconds)}`);
          }
          if ('time' in d || 'unit' in d) {
            errors.push(`${label}.${n.id}: wait_action still has legacy time/unit properties`);
          }
        }
        if (d.type === 'modal') {
          const ms = d.modal_settings || {};
          const title = ms.title || '';
          if (title.length > 45 || /\{user_displayName\}|\{user_name\}/.test(title)) {
            errors.push(`${label}.${n.id}: unsafe or >45 modal title (${title.length}): "${title}"`);
          }
          for (const comp of ms.components || []) {
            const lbl = comp.label || '';
            if (lbl.length > 45) {
              errors.push(`${label}.${n.id}: modal label > 45 (${lbl.length}): "${lbl}"`);
            }
          }
        }
        if (d.type === 'advanced_message') {
          if (d.target && 'ephemeral' in d.target) {
            errors.push(`${label}.${n.id}: forbidden d.target.ephemeral (must be top-level data.data.ephemeral)`);
          }
          if (!d.useComponentsV2 && Array.isArray(d.message?.embeds)) {
            for (const emb of d.message.embeds) {
              if (!emb.thumbnail || typeof emb.thumbnail !== 'object' || typeof emb.thumbnail.url !== 'string') {
                errors.push(`${label}.${n.id}: embed missing object thumbnail.url`);
              }
              if (!emb.image || typeof emb.image !== 'object' || typeof emb.image.url !== 'string') {
                errors.push(`${label}.${n.id}: embed missing object image.url`);
              }
              if (!emb.footer || typeof emb.footer !== 'object' || typeof emb.footer.text !== 'string' || typeof emb.footer.icon_url !== 'string') {
                errors.push(`${label}.${n.id}: embed missing object footer.{text,icon_url}`);
              }
            }
          }
        }
        if (d.type === 'string_manipulation' && d.operation?.type === 'regexReplace') {
          for (const reErr of validateRegexSafety(d.operation.search)) {
            errors.push(`${label}.${n.id} [regexReplace]: ${reErr}`);
          }
        }
        if (d.type === 'status_change' && d.activity === 'CUSTOM' && /<a?:/.test(d.status || '')) {
          errors.push(`${label}.${n.id}: CUSTOM status contains raw Discord emoji markup "${d.status}"`);
        }
      }

      // ConditionChild checks: zero not_equal_to, regex <= 500 & zero {m,n}, sumi-discord-roles compliance
      if (n.type === 'conditionChild' && d) {
        if (d.type === 'not_equal_to') {
          errors.push(`${label}.${n.id}: forbidden operator not_equal_to`);
        }
        if (n.data?.node_options?.type === 'comparison' && !VALID_CONDITION_CHILD_TYPES.has(d.type)) {
          errors.push(`${label}.${n.id}: invalid comparison operator "${d.type}"`);
        }
        if (d.type === 'matches_pattern' || d.type === 'not_matches_pattern') {
          for (const reErr of validateRegexSafety(d.comparison_value)) {
            errors.push(`${label}.${n.id}: ${reErr}`);
          }
        }
        if (n.data?.node_options?.type === 'permissions' && Array.isArray(d.permissions)) {
          if (d.permissions.includes('MODERATE_MEMBERS') || d.permissions.includes('MANAGE_CHANNELS')) {
            errors.push(`${label}.${n.id}: forbidden ${d.permissions.join(',')} in Permissions Condition (sumi-discord-roles violation!)`);
          }
        }
      }
    }

    // Zero silent `err_wait` dead-ends & <= 1s pre-ACK wait on all slash commands & interactive components
    if (item.kind === 'slash') {
      const ew = nodes.find((n) => n.id === 'err_wait');
      if (ew && (outEdges.get('err_wait') || []).length === 0) {
        errors.push(`${label}: silent err_wait dead-end (missing err_fallback_msg)`);
      }

      const byNodeId = new Map(nodes.map((n) => [n.id, n]));
      const isInteractionAck = (n) => {
        if (!n || n.type !== 'action') return false;
        const dd = n.data?.data || {};
        if (dd.type === 'modal') return true;
        if (dd.type === 'embed' && dd.target?.reply) return true;
        if (dd.type === 'advanced_message' && (dd.target?.reply || dd.target?.editId)) return true;
        return false;
      };

      const entrypoints = [
        'root',
        ...nodes
          .filter(
            (n) =>
              (n.type === 'advMessageButton' && n.data?.data?.style !== 'LINK') ||
              n.type === 'advMessageSelectMenu',
          )
          .map((n) => n.id),
      ];

      for (const ep of entrypoints) {
        const stack = [{ cur: ep, waitSec: 0, seen: new Set([ep]) }];
        while (stack.length) {
          const { cur, waitSec, seen } = stack.pop();
          const curNode = byNodeId.get(cur);
          if (!curNode) continue;

          let nextWait = waitSec;
          if (cur !== ep) {
            if (isInteractionAck(curNode)) {
              if (nextWait > 1) {
                errors.push(`${label}.${ep}: pre-ACK wait ${nextWait}s > 1s before ${cur}`);
              }
              continue;
            }
            if (
              curNode.type === 'action' &&
              curNode.data?.data?.type === 'wait_action' &&
              curNode.data?.data?.wait_mode !== 'later'
            ) {
              nextWait += Number(curNode.data.data.seconds || 0);
            }
          }

          const outs = (outEdges.get(cur) || []).filter(
            (e) => e.sourceHandle !== 'components_source' && e.sourceHandle !== 'loop_actions',
          );
          if (outs.length === 0) {
            errors.push(`${label}.${ep}: unacknowledged terminal leaf ${cur}`);
            continue;
          }
          for (const e of outs) {
            if (seen.has(e.target)) continue;
            const ns = new Set(seen);
            ns.add(e.target);
            stack.push({ cur: e.target, waitSec: nextWait, seen: ns });
          }
        }
      }
    }

    // 3. 100% Emoji Verification (inline <a?:name:id>, emoji_id, emoji.id) against 1,424 appEmojis ∪ 232 guildEmojis
    const jsonStr = JSON.stringify(elements);
    const inlineRe = /<a?:([A-Za-z0-9_~]+):(\d+)>/g;
    let m;
    while ((m = inlineRe.exec(jsonStr)) !== null) {
      if (!validEmojiIds.has(m[2])) {
        errors.push(`${label}: foreign/deleted inline emoji <:${m[1]}:${m[2]}>`);
      }
    }
    const snowflakeColonRe = /[A-Za-z0-9_~]+:(\d{17,20})/g;
    while ((m = snowflakeColonRe.exec(jsonStr)) !== null) {
      if (!validEmojiIds.has(m[1])) {
        errors.push(`${label}: foreign/deleted reaction/shortcode emoji ID ${m[0]}`);
      }
    }

    function walkEmojiProps(obj, p) {
      if (!obj || typeof obj !== 'object') return;
      if (Array.isArray(obj)) {
        obj.forEach((x, idx) => walkEmojiProps(x, `${p}[${idx}]`));
        return;
      }
      if ('emoji_id' in obj && obj.emoji_id !== undefined && obj.emoji_id !== null && String(obj.emoji_id).trim() !== '') {
        const raw = String(obj.emoji_id).trim();
        if (/^\d+$/.test(raw)) {
          if (!validEmojiIds.has(raw)) {
            errors.push(`${label}${p}.emoji_id: deleted/foreign ID ${raw}`);
          }
        } else {
          const markupMatch = /^<a?:([A-Za-z0-9_~]+):(\d+)>$/.exec(raw);
          if (markupMatch) {
            if (!validEmojiIds.has(markupMatch[2])) {
              errors.push(`${label}${p}.emoji_id: deleted/foreign markup ID ${raw}`);
            }
          } else if (!isPureUnicodePictograph(raw)) {
            errors.push(`${label}${p}.emoji_id: malformed emoji_id "${raw}"`);
          }
        }
      }
      if (obj.emoji && typeof obj.emoji === 'object' && ('id' in obj.emoji || 'name' in obj.emoji)) {
        const eid = obj.emoji.id;
        if (eid !== null && eid !== undefined && String(eid).trim() !== '') {
          if (!validEmojiIds.has(String(eid))) {
            errors.push(`${label}${p}.emoji.id: deleted/foreign ID ${eid}`);
          }
        } else if (obj.emoji.name && /<:|^<a:/.test(String(obj.emoji.name))) {
          errors.push(`${label}${p}.emoji: broken null-id markup object ${JSON.stringify(obj.emoji)}`);
        }
      }
      for (const [k, v] of Object.entries(obj)) {
        walkEmojiProps(v, `${p}.${k}`);
      }
    }
    walkEmojiProps(elements, '');
  }

  // Verify variablePatches emojis as well
  for (const vp of bundle.variablePatches) {
    const vStr = JSON.stringify(vp);
    const re = /(\d{17,20})/g;
    let m;
    while ((m = re.exec(vStr)) !== null) {
      if (m[1] !== vp.groupId && !validEmojiIds.has(m[1])) {
        errors.push(`variablePatch:${vp.reference}: foreign/deleted ID ${m[1]}`);
      }
    }
  }

  // 4. Targeted Behavioral & Structural Assertions for Every Deliverable
  runBehavioralAssertions(bundle, errors);

  return {
    ok: errors.length === 0,
    validEmojiPoolSize: validEmojiIds.size,
    errors,
  };
}

/**
 * Lightweight BotGhost Condition Graph Simulator for Edge-Case Verification
 */
function simulateFirstTerminalAction(elements, startNodeId, ctx) {
  const { nodes, edges } = splitElements(elements);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const outMap = new Map();
  for (const e of edges) {
    if (!outMap.has(e.source)) outMap.set(e.source, []);
    outMap.get(e.source).push(e);
  }

  const resolveText = (str) => {
    const raw = String(str ?? '');
    if (raw in ctx) return String(ctx[raw]);
    const stripped = raw.startsWith('{') && raw.endsWith('}') ? raw.slice(1, -1) : null;
    if (stripped && stripped in ctx) return String(ctx[stripped]);
    return raw.replace(/\{([^{}]+)\}/g, (_, k) =>
      k in ctx ? String(ctx[k]) : `{${k}}`,
    );
  };

  const getUserRoles = (targetSpec) => {
    if (!targetSpec || targetSpec.self) return new Set(ctx.callerRoles || []);
    const v = resolveText(targetSpec.variable || '');
    if (v === ctx.targetId) return new Set(ctx.targetRoles || []);
    return new Set();
  };

  const getUserPerms = (targetSpec) => {
    if (!targetSpec || targetSpec.self) return new Set(ctx.callerPerms || []);
    const v = resolveText(targetSpec.variable || '');
    if (v === ctx.targetId) return new Set(ctx.targetPerms || []);
    return new Set();
  };

  let cur = startNodeId;
  const visited = [];
  for (let steps = 0; steps < 60 && cur; steps++) {
    visited.push(cur);
    const node = byId.get(cur);
    if (!node) break;

    if (node.type === 'action' && cur !== startNodeId) {
      return { terminalId: cur, terminalType: node.data?.data?.type, node, visited };
    }

    const outs = outMap.get(cur) || [];
    if (node.type === 'condition') {
      const condData = node.data?.data || {};
      const cType = condData.condition_type;
      const children = outs
        .filter((e) => e.type === 'step')
        .map((e) => byId.get(e.target))
        .filter(Boolean);
      const elseChild = children.find((c) => c.data?.data?.type === 'else');
      let matchedChild = null;

      if (cType === 'comparison') {
        const base = resolveText(condData.base_value);
        for (const ch of children) {
          const cd = ch.data?.data || {};
          if (cd.type === 'else') continue;
          const cmpVal = resolveText(cd.comparison_value);
          const a = cd.ignoreCase ? base.toLowerCase() : base;
          const b = cd.ignoreCase ? cmpVal.toLowerCase() : cmpVal;
          let hit = false;
          if (cd.type === 'equal_to') hit = a === b;
          else if (cd.type === 'not') hit = a !== b;
          else if (cd.type === 'less_than') hit = Number(base) < Number(cmpVal);
          else if (cd.type === 'greater_than') hit = Number(base) > Number(cmpVal);
          else if (cd.type === 'matches_pattern') hit = new RegExp(cmpVal.trim(), 'i').test(base);
          if (hit) {
            matchedChild = ch;
            break;
          }
        }
      } else if (cType === 'permissions') {
        const perms = getUserPerms(condData.target);
        for (const ch of children) {
          const cd = ch.data?.data || {};
          if (cd.type === 'else') continue;
          if ((cd.permissions || []).some((p) => perms.has(p))) {
            matchedChild = ch;
            break;
          }
        }
      } else if (cType === 'role') {
        const roles = getUserRoles(condData.target);
        for (const ch of children) {
          const cd = ch.data?.data || {};
          if (cd.type === 'else') continue;
          const ids = String(cd.id || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          let hit = ids.some((id) => roles.has(id));
          if (cd.not) hit = !hit;
          if (hit) {
            matchedChild = ch;
            break;
          }
        }
      }

      const chosen = matchedChild || elseChild;
      if (!chosen) break;
      const nextEdge = (outMap.get(chosen.id) || [])[0];
      cur = nextEdge?.target || null;
      continue;
    }

    const nextActionEdge = outs.find((e) => e.sourceHandle !== 'components_source');
    cur = nextActionEdge?.target || null;
  }

  return { terminalId: null, terminalType: null, node: null, visited };
}

function runBehavioralAssertions(bundle, errors) {
  const getSlash = (n) => bundle.slashPatches.find((s) => s.name === n)?.elements;
  const getEv = (idx) => bundle.eventPatches.find((e) => e.index === idx)?.elements;

  try {
    // A. Music Behavioral Checks
    const musicEls = getSlash('music');
    // Non-VC user clicking shuffle -> denied
    const resMusicNoVc = simulateFirstTerminalAction(musicEls, 'btn_shuffle', {
      is_in_vc: 'false',
      user_id: OWNER_ID,
      'MusicCurrentTrack.requester': '123456',
    });
    assert.equal(resMusicNoVc.terminalId, 'act_music_vc_denied_msg');

    // Owner clicking shuffle while Fuyumi's track is playing -> denied BEFORE conChild_shuffle_owner!
    const resOwnerShuffleFuyumi = simulateFirstTerminalAction(musicEls, 'btn_shuffle', {
      is_in_vc: 'true',
      user_id: OWNER_ID,
      'MusicCurrentTrack.requester': FUYUMI_ID,
    });
    assert.equal(resOwnerShuffleFuyumi.terminalId, 'act_music_fuyumi_lock_msg');

    // Fuyumi clicking shuffle on her own track -> executes act_shuffle!
    const resFuyumiShuffle = simulateFirstTerminalAction(musicEls, 'btn_shuffle', {
      is_in_vc: 'true',
      user_id: FUYUMI_ID,
      'MusicCurrentTrack.requester': FUYUMI_ID,
    });
    assert.equal(resFuyumiShuffle.terminalId, 'act_shuffle');

    // Sound read-only empty options -> immediate info message without needing VC
    const soundEls = getSlash('sound');
    const resSoundInfo = simulateFirstTerminalAction(soundEls, 'root', {
      option_volume: '',
      option_preset: '',
      is_in_vc: 'false',
    });
    assert.equal(resSoundInfo.terminalId, 'act_preset_info_msg');

    // Sound mutator when Fuyumi track active and caller != Fuyumi -> denied
    const resSoundLocked = simulateFirstTerminalAction(soundEls, 'root', {
      option_volume: '50',
      option_preset: '',
      is_in_vc: 'true',
      user_id: OWNER_ID,
      'MusicCurrentTrack.requester': FUYUMI_ID,
    });
    assert.equal(resSoundLocked.terminalId, 'act_sound_fuyumi_lock_msg');

    // Queue mutator when Fuyumi track active and caller != Fuyumi -> denied
    const queueEls = getSlash('queue');
    const resQueueLocked = simulateFirstTerminalAction(queueEls, 'root', {
      option_action: 'Dọn sạch hàng đợi',
      is_in_vc: 'true',
      user_id: OWNER_ID,
      'MusicCurrentTrack.requester': FUYUMI_ID,
    });
    assert.equal(resQueueLocked.terminalId, 'act_queue_fuyumi_lock_msg');

    // B. Delticket / QR / Checkwarn Behavioral Checks
    const dtEls = getSlash('delticket');
    const resDtWrongCat = simulateFirstTerminalAction(dtEls, 'root', {
      channel_parent_id: '999999999999999999',
      'option_loại-đơn': 'Mua hàng',
    });
    assert.equal(resDtWrongCat.terminalId, 'act_dt_cat_deny');

    const resDtValidCat = simulateFirstTerminalAction(dtEls, 'root', {
      channel_parent_id: '1487302682480738314',
      'option_loại-đơn': 'Mua hàng',
    });
    assert.equal(resDtValidCat.terminalId, 'action_5_2d53_8b06');

    const qrEls = getSlash('qr');
    assert.equal(
      simulateFirstTerminalAction(qrEls, 'root', { option_so_tien: '50k' }).terminalId,
      'act_qr_bad_amount',
    );
    assert.equal(
      simulateFirstTerminalAction(qrEls, 'root', { option_so_tien: '0' }).terminalId,
      'act_qr_bad_amount',
    );
    assert.equal(
      simulateFirstTerminalAction(qrEls, 'root', { option_so_tien: '150000' }).terminalId,
      'action_7_c991_23b9',
    );

    const cwEls = getSlash('checkwarn');
    assert.equal(
      simulateFirstTerminalAction(cwEls, 'root', { 'BGVAR_warndata[option_user]': '' }).terminalId,
      'act_cw_no_warnings',
    );
    assert.equal(
      simulateFirstTerminalAction(cwEls, 'root', { 'BGVAR_warndata[option_user]': '**Reason:** spam' }).terminalId,
      'action_1783406003563',
    );

    // C. Moderation Rank Matrix across /kick, /warn, /mute, /unmute, /delwarn
    const modExecTargets = {
      kick: 'action_11_6c62_9b55',
      warn: 'action_1783426970437_754',
      mute: 'action_9_bb52_ae5e',
      unmute: 'action_5_af52_1a55',
      delwarn: 'action_14_eb25_5a53',
    };

    for (const [cmdName, expectedExec] of Object.entries(modExecTargets)) {
      const els = getSlash(cmdName);
      const baseCtx = {
        'lengthOfCollection({BGVAR_solanwarn[option_user]})': '2',
      };

      // 1) Self-action -> blocked
      const rSelf = simulateFirstTerminalAction(els, 'root', {
        ...baseCtx,
        user_id: '2001',
        option_user: '2001',
        targetId: '2001',
        callerRoles: [ROLE_TUYET_NGUYET],
      });
      assert.match(rSelf.terminalId, /_deny_self_msg$/);

      // 2) Targeting Fuyumi / Owner / Bot / pos>=137 -> blocked even by a top Dot/ADMIN caller
      for (const immuneTarget of [
        { id: FUYUMI_ID, roles: [] },
        { id: OWNER_ID, roles: [] },
        { id: BOT_ID, roles: [] },
        { id: '3001', roles: [ROLE_SEU_DEP] }, // pos=139 (no ADMIN bit, protected via Role Condition!)
        { id: '3002', roles: [ROLE_HUYEN_THIEN] }, // pos=137
      ]) {
        const rImm = simulateFirstTerminalAction(els, 'root', {
          ...baseCtx,
          user_id: '9999',
          option_user: immuneTarget.id,
          targetId: immuneTarget.id,
          targetRoles: immuneTarget.roles,
          callerRoles: [ROLE_DOT],
          callerPerms: ['ADMINISTRATOR'],
        });
        assert.match(rImm.terminalId, /_deny_immune_msg$/);
      }

      // 3) Tiểu Băng (123) targeting Chấp Pháp (124) or peer Tiểu Băng (123) -> blocked!
      for (const higherOrPeerRole of [ROLE_HUYET_NGUYET, ROLE_CHAP_PHAP, ROLE_TIEU_BANG]) {
        const rPeer = simulateFirstTerminalAction(els, 'root', {
          ...baseCtx,
          user_id: '4001',
          option_user: '4002',
          targetId: '4002',
          callerRoles: [ROLE_TIEU_BANG],
          callerPerms: ['MODERATE_MEMBERS'],
          targetRoles: [higherOrPeerRole],
        });
        assert.match(rPeer.terminalId, /_deny_rank_msg$/);
      }

      // 4) Chấp Pháp (124) targeting Tiểu Băng (123) -> ALLOWED!
      const r124On123 = simulateFirstTerminalAction(els, 'root', {
        ...baseCtx,
        user_id: '4010',
        option_user: '4011',
        targetId: '4011',
        callerRoles: [ROLE_CHAP_PHAP],
        targetRoles: [ROLE_TIEU_BANG],
      });
      assert.equal(r124On123.terminalId, expectedExec);

      // 5) Huyền Thiên (137) targeting Huyết Nguyệt (133) -> ALLOWED!
      const r137On133 = simulateFirstTerminalAction(els, 'root', {
        ...baseCtx,
        user_id: '4020',
        option_user: '4021',
        targetId: '4021',
        callerRoles: [ROLE_HUYEN_THIEN],
        targetRoles: [ROLE_HUYET_NGUYET],
      });
      assert.equal(r137On133.terminalId, expectedExec);
    }

    // D. Warn 6/6 Tiểu Băng Cap vs Chấp Pháp Ban
    const warnEls = getSlash('warn');
    const rTbAt6 = simulateFirstTerminalAction(warnEls, 'root', {
      user_id: '5001',
      option_user: '5002',
      targetId: '5002',
      callerRoles: [ROLE_TIEU_BANG],
      targetRoles: [],
      'lengthOfCollection({BGVAR_solanwarn[option_user]})': '6',
    });
    assert.equal(rTbAt6.terminalId, 'act_warn_tb_cap_msg');

    const rCpAt6 = simulateFirstTerminalAction(warnEls, 'root', {
      user_id: '5001',
      option_user: '5002',
      targetId: '5002',
      callerRoles: [ROLE_CHAP_PHAP],
      targetRoles: [],
      'lengthOfCollection({BGVAR_solanwarn[option_user]})': '6',
    });
    assert.equal(rCpAt6.terminalId, 'action_57_165e_72bd');

    // E. Sticky MANAGE_CHANNELS pos=69 leak closed!
    for (const [sName, allowNode, denyNode] of [
      ['sticky-set', 's_modal', 's_deny_reply'],
      ['sticky-off', 'o_ack_reply', 'o_deny_reply'],
    ]) {
      const sEls = getSlash(sName);
      // Role pos=69 with MANAGE_CHANNELS + MODERATE_MEMBERS (no ADMIN, < 137) -> MUST DENY!
      const rLeak = simulateFirstTerminalAction(sEls, 'root', {
        user_id: '6001',
        callerPerms: ['MANAGE_CHANNELS', 'MODERATE_MEMBERS'],
        callerRoles: ['1249850686666182679'],
      });
      assert.equal(rLeak.terminalId, denyNode);

      // Huyền Thiên (pos=137, no ADMIN) -> MUST ALLOW!
      const rHt = simulateFirstTerminalAction(sEls, 'root', {
        user_id: '6002',
        callerPerms: ['MANAGE_CHANNELS'],
        callerRoles: [ROLE_HUYEN_THIEN],
      });
      assert.equal(rHt.terminalId, allowNode);
    }

    // F. Comprehensive Item-by-Item Edge-Case & Contract Assertions
    // 1) All 12 broken wait_action nodes fixed across /play (5), /sound (4), Event [18] (2), Event [19] (1)
    const playEls = getSlash('play');
    const playById = new Map(splitElements(playEls).nodes.map((n) => [n.id, n]));
    for (const wid of ['act_fuyumi_wait1', 'act_fuyumi_prio_wait', 'act_fuyumi_end_wait', 'act_norm_wait1', 'act_norm_wait2']) {
      assert.deepEqual(playById.get(wid)?.data?.data, {
        type: 'wait_action',
        seconds: '1',
        success_handles: false,
        validated: true,
        linked: true,
      });
    }
    assert.equal(playById.get('conChild_source_custom')?.data?.data?.type, 'not');
    // /play non-VC blocked & VC replies immediately via act_play_loading_ack
    assert.equal(
      simulateFirstTerminalAction(playEls, 'root', { is_in_vc: 'false' }).terminalId,
      'act_play_vc_denied_msg',
    );
    assert.equal(
      simulateFirstTerminalAction(playEls, 'root', { is_in_vc: 'true' }).terminalId,
      'act_play_loading_ack',
    );
    const playEdges = splitElements(playEls).edges;
    for (const qid of ['act_fuyumi_prio_queue_add', 'act_fuyumi_end_queue_add', 'act_norm_queue_add']) {
      assert.ok(playEdges.some((e) => e.source === qid && e.sourceHandle === 'error_actions' && e.target === 'act_play_queue_err_msg'));
    }

    // /sound 4 waits + 5 stripped presets matching 1:1
    const soundById = new Map(splitElements(soundEls).nodes.map((n) => [n.id, n]));
    for (const wid of ['act_vol_wait', 'act_asmr_wait1', 'act_asmr_wait2', 'act_reset_wait']) {
      assert.deepEqual(soundById.get(wid)?.data?.data, {
        type: 'wait_action',
        seconds: '1',
        success_handles: false,
        validated: true,
        linked: true,
      });
    }
    const expectedSoundPresets = [
      ['conChild_preset_asmr', 'ASMR / Sleep Mode'],
      ['conChild_preset_bb', 'Bass Boost'],
      ['conChild_preset_nc', 'Nightcore'],
      ['conChild_preset_vw', 'Vaporwave'],
      ['conChild_preset_reset', 'Đặt lại mặc định (Reset)'],
    ];
    assert.deepEqual(
      soundById.get('opt_preset')?.data?.data?.choices,
      expectedSoundPresets.map((p) => p[1]),
    );
    for (const [cid, val] of expectedSoundPresets) {
      assert.equal(soundById.get(cid)?.data?.data?.comparison_value, val);
    }

    // /music btn_forward emoji & conChild_track_ready
    const musicById = new Map(splitElements(musicEls).nodes.map((n) => [n.id, n]));
    assert.equal(musicById.get('conChild_track_ready')?.data?.data?.type, 'not');
    assert.deepEqual(musicById.get('btn_forward')?.data?.data?.emoji, {
      id: '1574472019716866183',
      name: 'ui_nav_next',
      animated: false,
    });
    assert.equal(musicById.get('btn_forward')?.data?.data?.emoji_id, '1574472019716866183');

    // /queue top-level ephemeral & invalid position boundary ("0", "")
    const queueById = new Map(splitElements(queueEls).nodes.map((n) => [n.id, n]));
    for (const qDenyId of ['act_clear_denied_msg', 'act_remove_denied_msg']) {
      const qd = queueById.get(qDenyId)?.data?.data;
      assert.equal(qd?.ephemeral, true);
      assert.equal(qd?.message_hidden, true);
      assert.equal(qd?.stay_hidden, true);
      assert.equal('ephemeral' in (qd?.target || {}), false);
    }
    for (const badPos of ['', '0', '-3']) {
      assert.equal(
        simulateFirstTerminalAction(queueEls, 'root', {
          option_action: 'Xóa bài theo số thứ tự',
          option_position: badPos,
          is_in_vc: 'true',
          user_id: FUYUMI_ID,
          'MusicCurrentTrack.requester': FUYUMI_ID,
        }).terminalId,
        'act_queue_bad_pos_msg',
      );
    }

    // Event [18] & Event [19]
    const ev18Patch = bundle.eventPatches.find((e) => e.index === 18);
    const ev18ById = new Map(splitElements(ev18Patch.elements).nodes.map((n) => [n.id, n]));
    assert.equal(ev18Patch.handleErrors, false);
    assert.equal(ev18ById.get('root')?.data?.data?.handleErrors, false);
    assert.equal(ev18ById.get('act_status_playing')?.data?.data?.status, 'Đang phát: {MusicCurrentTrack.title}');
    assert.equal(ev18ById.get('act_wait_slot1')?.data?.data?.seconds, '1');
    assert.equal(ev18ById.get('act_wait_slot2')?.data?.data?.seconds, '1');

    const ev19Patch = bundle.eventPatches.find((e) => e.index === 19);
    const ev19ById = new Map(splitElements(ev19Patch.elements).nodes.map((n) => [n.id, n]));
    assert.equal(ev19ById.get('act_wait_2min')?.data?.data?.seconds, '120');
    assert.equal(ev19ById.get('conChild_still_playing')?.data?.data?.validated, true);
    assert.equal(ev19ById.get('conChild_queue_has_tracks')?.data?.data?.validated, true);
    assert.equal(ev19ById.get('act_reset_status')?.data?.data?.status, 'SuMi Family • /play');

    // 2) Shop / Ticket / Order / Utility Edge Cases
    // banggia: synced basic_options & duplicate condition_11 removed
    const bgEls = getSlash('banggia');
    const bgById = new Map(splitElements(bgEls).nodes.map((n) => [n.id, n]));
    assert.equal(bgById.has('condition_11_40c9_59f8'), false);
    assert.deepEqual(
      bgById.get('action_5_1716_92ac')?.data?.data?.componentsV2Data?.components?.[3]?.data?.data?.basic_options,
      bgById.get('v2_select_menu_comp_1780298375057_o5bm7n5mk')?.data?.data?.basic_options,
    );

    // delticket: invalid loại-đơn -> $else_14_989b_a0ee -> act_dt_type_deny; punishment on Mod (123) -> immune; silent punishment -> immediate ACK
    assert.equal(
      simulateFirstTerminalAction(dtEls, 'root', {
        channel_parent_id: '1487302682480738314',
        'option_loại-đơn': 'Invalid',
      }).terminalId,
      'act_dt_type_deny',
    );
    assert.equal(
      simulateFirstTerminalAction(dtEls, 'conChild37_05f5', {
        user_id: '9001',
        'option_khách-hàng': '9002',
        targetId: '9002',
        targetRoles: [ROLE_TIEU_BANG],
      }).terminalId,
      'act_dt_punish_immune',
    );
    assert.equal(
      simulateFirstTerminalAction(dtEls, 'conChild37_05f5', {
        user_id: '9001',
        'option_khách-hàng': '9003',
        targetId: '9003',
        targetRoles: [],
        option_silentclose: 'true',
      }).terminalId,
      'act_dt_silent_punish_ack',
    );

    // ticket: Cách Ly blocked, SuMi Familly gone, USE_APPLICATION_COMMANDS added, ticket_ma_don_hang read, $else_14/$else_44 wired
    const tktEls = getSlash('ticket');
    assert.equal(JSON.stringify(tktEls).includes('SuMi Familly'), false);
    const tktById = new Map(splitElements(tktEls).nodes.map((n) => [n.id, n]));
    const supPerm11 = tktById.get('action_11_0283_81a3')?.data?.data?.permissions?.find((p) => p?.id?.id === ROLE_SUPPORTER);
    assert.ok(supPerm11?.allow?.includes('USE_APPLICATION_COMMANDS'));
    assert.ok(JSON.stringify(tktById.get('action_97_62e8_4d20')).includes('{BGVAR_ticket_ma_don_hang}'));
    assert.equal(
      simulateFirstTerminalAction(tktEls, 'v2_button_comp_1780329846702_99pfclnrp', {
        callerRoles: [ROLE_TOS_SHOP],
        BGVAR_has_ticket_muahang: '', // brand new user hitting $else_14!
      }).terminalId,
      'action_23_7f06_1afe',
    );
    assert.equal(
      simulateFirstTerminalAction(tktEls, 'condition_26_4dea_f241', {
        callerRoles: [ROLE_CACH_LY],
      }).terminalId,
      'action_1780362714050_81',
    );

    // lendon: 3 modal titles <= 45, 3 merged post-reply channel_edits, DM success+error handles, category-guarded close
    const ldEls = getSlash('lendon');
    const ldNodes = splitElements(ldEls).nodes;
    const ldEdges = splitElements(ldEls).edges;
    const ldById = new Map(ldNodes.map((n) => [n.id, n]));
    assert.equal(ldById.has('action_1786634851742'), false);
    const channelEdits = ldNodes.filter((n) => n.type === 'action' && n.data?.data?.type === 'channel_edit');
    assert.equal(channelEdits.length, 3);
    for (const ce of channelEdits) {
      assert.ok(ce.data.data.name && ce.data.data.parent, `lendon ${ce.id} must merge name + parent`);
    }
    assert.deepEqual(ldById.get('action_186_89c9_e494')?.data?.data?.target, {
      variable: '{option_nhân_viên_phục_vụ}',
    });
    assert.ok(ldEdges.some((e) => e.source === 'action_1784993206248_181' && e.sourceHandle === 'success_actions' && e.target === 'action_73_f38b_c5ff'));
    assert.ok(ldEdges.some((e) => e.source === 'action_1784993206248_181' && e.sourceHandle === 'error_actions' && e.target === 'action_73_f38b_c5ff'));
    assert.equal(JSON.stringify(ldEls).includes('#ffae1a '), false);
    assert.equal(
      simulateFirstTerminalAction(ldEls, 'v2_button_comp_1780453222402_frj6yx1rp', {
        channel_parent_id: '111111111111111111',
      }).terminalId,
      'act_ld_close_cat_deny',
    );

    // getorder: Owner allowed via Comparison Condition, non-staff denied via $else_11
    const goEls = getSlash('getorder');
    assert.equal(
      simulateFirstTerminalAction(goEls, 'adv_button9_xm1azmg6h', {
        user_id: OWNER_ID,
        callerRoles: [],
      }).terminalId,
      'action_20_15d7_708d',
    );
    assert.equal(
      simulateFirstTerminalAction(goEls, 'adv_button9_xm1azmg6h', {
        user_id: '7777',
        callerRoles: [ROLE_SUPPORTER],
      }).terminalId,
      'act_go_reset_deny',
    );

    // delwarn: 5 delete_var actions, who_can_press="user", #FF0046, <:cancel:1524095960559386745> preserved
    const dwEls = getSlash('delwarn');
    const dwNodes = splitElements(dwEls).nodes;
    const dwDeleteVars = dwNodes
      .filter((n) => n.type === 'action' && n.data?.data?.type === 'delete_var')
      .map((n) => n.data.data.reference)
      .sort();
    assert.deepEqual(dwDeleteVars, ['modwarn', 'reasonwarn', 'solanwarn', 'timewarn', 'warndata']);
    assert.ok(JSON.stringify(dwEls).includes('<:cancel:1524095960559386745>'));
    assert.equal(JSON.stringify(dwEls).includes('"FF0046"'), false);

    // kick: dead option removed & {option_lí_do} gone
    const kickEls = getSlash('kick');
    assert.equal(JSON.stringify(kickEls).includes('option_lí_do'), false);
    assert.equal(splitElements(kickEls).nodes.some((n) => n.id === 'option_9_cf0a_5ade'), false);

    // warn: no literal \\n in warndata, condition_51 is less_than "6"
    assert.equal(JSON.stringify(warnEls).includes('\\\\n'), false);

    // mute & unmute
    const muteById = new Map(splitElements(getSlash('mute')).nodes.map((n) => [n.id, n]));
    assert.deepEqual(muteById.get('root')?.data?.data?.permissions?.required_permissions, ['MODERATE_MEMBERS']);
    assert.equal(muteById.has('action_1783318721747'), false);

    const unmuteAct = splitElements(getSlash('unmute')).nodes.find((n) => n.id === 'action_5_af52_1a55')?.data?.data;
    assert.equal(unmuteAct?.remove, true);
    assert.equal('duration' in (unmuteAct || {}), false);

    // Giveaway 26 opt_* -> root edges & 7 err_fallback_msg nodes (6 giveaway + /update)
    let gaOptEdgeTotal = 0;
    for (const gaName of ['giveaway_create', 'giveaway_end', 'giveaway_cancel', 'reroll', 'giveaway_list', 'giveaway_check']) {
      const gEls = getSlash(gaName);
      const { nodes: gNodes, edges: gEdges } = splitElements(gEls);
      const opts = gNodes.filter((n) => n.type === 'option');
      for (const o of opts) {
        assert.ok(gEdges.some((e) => e.source === o.id && e.target === 'root' && e.type === 'step'));
        gaOptEdgeTotal++;
      }
      const fb = gNodes.find((n) => n.id === 'err_fallback_msg');
      assert.ok(fb, `${gaName} missing err_fallback_msg`);
      assert.equal(Boolean(fb.data.data.useComponentsV2), gaName === 'giveaway_check');
    }
    assert.equal(gaOptEdgeTotal, 26);
    const updPatch = bundle.slashPatches.find((s) => s.name === 'update');
    assert.equal(updPatch?.enabled, false);
    assert.ok(splitElements(updPatch.elements).nodes.some((n) => n.id === 'err_fallback_msg'));

    // Event [14] Pacing Rest Blocks
    const ev14Els = getEv(14);
    const { edges: ev14Edges } = splitElements(ev14Els);
    assert.ok(ev14Edges.some((e) => e.source === 'dm_win' && e.sourceHandle === 'success_actions' && e.target === 'fin_dm_wait'));
    assert.ok(ev14Edges.some((e) => e.source === 'dm_win' && e.sourceHandle === 'error_actions' && e.target === 'fin_dm_wait'));
    assert.ok(ev14Edges.some((e) => e.source === 'end_edit_post' && e.sourceHandle === 'success_actions' && e.target === 'end_post_wait'));
    assert.ok(ev14Edges.some((e) => e.source === 'end_edit_post' && e.sourceHandle === 'error_actions' && e.target === 'end_post_wait'));
    assert.ok(ev14Edges.some((e) => e.source === 'end_post_wait' && e.target === 'end_ann'));

    // Variable patches
    const varMap = new Map(bundle.variablePatches.map((v) => [v.reference, v]));
    assert.equal(varMap.get('ticket_ma_don_hang')?.type, 'channel');
    assert.equal(varMap.get('case_count')?.type, 'server');
    assert.equal(varMap.get('case_count')?.dataType, 'number');
    assert.equal(varMap.get('sticky_v2_reactions')?.defaultValue, 'none');
  } catch (err) {
    errors.push(`Behavioral assertion failed: ${err.message}`);
  }
}

// ============================================================================
// CLI Entrypoint (`--verify`)
// ============================================================================
const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  const bundle = buildModMusicEventsBundle();
  fs.mkdirSync(path.dirname(DEFAULT_OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(DEFAULT_OUTPUT_PATH, JSON.stringify(bundle, null, 2), 'utf8');

  const report = verifyModMusicEventsBundle(bundle);
  console.log(
    JSON.stringify(
      {
        outputPath: DEFAULT_OUTPUT_PATH,
        counts: bundle.counts,
        validEmojiPoolSize: report.validEmojiPoolSize,
        ok: report.ok,
        errorCount: report.errors.length,
        errors: report.errors,
      },
      null,
      2,
    ),
  );

  if (!report.ok) {
    process.exit(1);
  }
}
