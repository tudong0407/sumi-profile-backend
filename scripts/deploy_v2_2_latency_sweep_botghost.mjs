/**
 * scripts/deploy_v2_2_latency_sweep_botghost.mjs
 * Ver 2.2 Latency Sweep BotGhost Deployer (5 slash commands: /roll, /info, /battle, /bet, /explorer):
 *   1. /roll:
 *      - Remove slow initial `rl_ack` message hop (`root -> rl_api -> rl_gate -> reply` directly)
 *      - Remove `rl_wait` (`1s` delay before `rl_has_roles`) while preserving `error_handler -> err_wait`
 *      - Convert `rl_edit` & `rl_gate_msg` to `target: { reply: true }`, re-anchor `roll_dark_hand_alert_msg` -> `roll_dark_hand_msg`
 *      - Refresh Update Gate button & done embed to Ver 2.2
 *   2. /info:
 *      - Remove `info_ack` (`root -> info_api -> attachUpdateAckV22 -> found/form branch -> reply`)
 *      - Build an instant 0-`api_action` multi-parent layered DAG (6 toggle levels!) for
 *        `has_hon_nguyen` (3 forms: `base`, `evo`, `hn`) and `has_evo` (2 forms: `base`, `evo`)
 *        reading precomputed `{info_res.response.forms.<form>.title|description|footer|image_url}`
 *   3. /battle:
 *      - Remove `battle_ack` (`b_set_mode_pvp` / `b_set_mode_pve` -> `battle_api` directly)
 *      - Convert `bat_gate_msg`, `battle_edit_final`, `battle_edit_err` to `target: { reply: true }`
 *      - Refresh Update Gate button & done embed to Ver 2.2
 *   4. /bet:
 *      - Remove `bet_ack_msg` (`root -> bet_cond_quick` directly)
 *      - Convert `bet_quick_msg` & `bet_hub_msg` to `target: { reply: true }` (all buttons already reply ephemerally)
 *      - Rewrite any legacy `onrender.com` URLs to `https://api.thodong.com` & refresh Update Gate to Ver 2.2
 *   5. /explorer:
 *      - Remove `ex_ack` (`root -> ex_hub_api -> ex_gate -> ... -> reply`)
 *      - Re-anchor `ex_hub_claim_msg`, `ex_hub_locked_msg`, and `ex_hub_msg` / `ex_hub_inj_msg` so all
 *        downstream wizard/loadout/claim/refresh edits keep editing the replied message cleanly
 *      - Replace `/api/explorer/map.webp...` 302 redirect URLs with direct R2 CDN URL (`cdn.thodong.com`)
 *      - Refresh Update Gate button & done embed to Ver 2.2
 *   (Strictly leaves /gieoque, /coinflip, /slots untouched!)
 *
 * Usage:
 *   node scripts/deploy_v2_2_latency_sweep_botghost.mjs --dry-run
 *   node scripts/deploy_v2_2_latency_sweep_botghost.mjs --only=roll,info,battle,bet,explorer --dry-run
 *   node scripts/deploy_v2_2_latency_sweep_botghost.mjs [--only=...] --apply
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
import { publicAssetUrl } from '../src/data/catalog.js';

const CDP_TIMEOUT_MS = 20000;
const CDP_SAVE_TIMEOUT_MS = 55000;
const CDP_LIST_URL = 'http://127.0.0.1:9222/json/list';
const PRE_APPLY_BACKUP_REL = 'tmp/botghost_v2_2_latency_sweep_pre_backup.json';

const BACKEND_BASE = 'https://api.thodong.com';
const PROFILE_GROUP_ID = '1782127263978';
export const AUTHOR_ONLY_MSG = `${em('ui_warn') || '[!]'} Chỉ người dùng lệnh mới được thao tác trên bảng này! Hãy tự gọi lệnh của bạn nhé.`;
export const INFO_AUTHOR_ONLY_MSG = `${em('ui_warn') || '[!]'} Chỉ người dùng lệnh \`/info\` mới có thể bấm nút chuyển dạng này.`;
export const ACK_BTN_V22_LABEL = 'Xác Nhận Đã Đọc & Nhận Quà v2.2';
export const EXPLORER_MAP_CDN_URL = publicAssetUrl('assets/maps/explorer_world_map_v14.webp');

const CUSTOM_EMOJIS_RAW = JSON.parse(
  fs.readFileSync(new URL('../src/config/custom_emojis.json', import.meta.url), 'utf8'),
);

function uidId(name, fallbackKey = 'su_sparkle') {
  return CUSTOM_EMOJIS_RAW[name]?.id || CUSTOM_EMOJIS_RAW[fallbackKey]?.id || emId(fallbackKey) || '';
}

function cloneJson(v) {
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

function rewriteLegacyUrls(elements) {
  return rewriteStringsDeep(elements, (s) =>
    s.replace(/https?:\/\/sumi-profile-backend\.onrender\.com/gi, BACKEND_BASE),
  );
}

function rewriteExplorerMapUrls(elements) {
  return rewriteStringsDeep(elements, (s) =>
    s.replace(
      /https?:\/\/(?:api\.thodong\.com|sumi-profile-backend\.onrender\.com)\/api\/explorer\/map\.webp(?:\?[^"'\s]*)?/gi,
      EXPLORER_MAP_CDN_URL,
    ),
  );
}

function makeReplyMsg(node, anchorEditId = null) {
  if (!node?.data?.data) return;
  const d = node.data.data;
  d.target = { reply: true };
  delete d.action_id;
  if (anchorEditId) {
    d.editId = anchorEditId;
  } else {
    delete d.editId;
  }
  d.validated = true;
}

function makeEditMsg(node, targetAnchorId) {
  if (!node?.data?.data) return;
  const d = node.data.data;
  d.target = { editId: targetAnchorId };
  d.action_id = targetAnchorId;
  delete d.editId;
  d.validated = true;
}

function upgradeUpdateGateNodesToV22(elements) {
  for (const el of elements) {
    if (!el || el.source || !el.data?.data) continue;
    if (el.type === 'advMessageButton' && /_gate_btn$/.test(String(el.id || ''))) {
      el.data.data.label = ACK_BTN_V22_LABEL;
      el.data.data.who_can_press = 'user';
      el.data.data.who_can_press_message = el.data.data.who_can_press_message || AUTHOR_ONLY_MSG;
      el.data.data.validated = true;
    }
    if (el.type === 'action' && /_gate_done_msg$/.test(String(el.id || '')) && el.data.data.message?.embeds?.[0]) {
      el.data.data.message.embeds[0].title = `${em('su_sparkle')} ĐÃ XÁC NHẬN CẬP NHẬT v2.2 (+1.500 LT)`;
      el.data.data.validated = true;
    }
  }
}

/**
 * Removes a single pass-through node (`removeId`) by rewiring all incoming edges
 * directly to all outgoing non-component targets, avoiding duplicate edges.
 */
function bypassAndRemoveNode(elements, removeId) {
  const hasNode = elements.some((el) => !el.source && el.id === removeId);
  if (!hasNode) return elements;

  const edges = elements.filter((el) => el.source && el.target);
  const incoming = edges.filter((e) => e.target === removeId);
  const outgoing = edges.filter((e) => e.source === removeId && e.sourceHandle !== 'components_source');

  const kept = elements.filter((el) => {
    if (el.source && el.target) {
      return el.source !== removeId && el.target !== removeId;
    }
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
      while (seenIds.has(finalId)) {
        finalId = `${cand.id}_${seq++}`;
      }
      cand.id = finalId;
      seenKeys.add(k);
      seenIds.add(finalId);
      kept.push(cand);
    }
  }

  return kept;
}

// ============================================================================
// 1. /roll Latency Sweep Patcher
// ============================================================================
export function patchRollForLatencySweep(rawElements) {
  let els = rewriteLegacyUrls(cloneJson(rawElements));

  // Remove initial ack (`rl_ack`) -> `root -> rl_api` directly
  els = bypassAndRemoveNode(els, 'rl_ack');
  // Remove 1s wait (`rl_wait`) -> `rl_edit -> rl_has_roles` directly (preserves `error_handler -> err_wait`!)
  els = bypassAndRemoveNode(els, 'rl_wait');

  const byId = new Map(els.filter((e) => !e.source).map((e) => [e.id, e]));

  // Initial reply targets after `rl_api`
  if (byId.has('rl_gate_msg')) makeReplyMsg(byId.get('rl_gate_msg'), null);
  if (byId.has('rl_edit')) makeReplyMsg(byId.get('rl_edit'), null);

  // Dark Hand branch: `roll_dark_hand_alert_msg` replies directly and registers anchor for `roll_dark_hand_msg`
  if (byId.has('roll_dark_hand_alert_msg')) {
    makeReplyMsg(byId.get('roll_dark_hand_alert_msg'), 'roll_dark_hand_alert_msg');
  }
  if (byId.has('roll_dark_hand_msg')) {
    makeEditMsg(byId.get('roll_dark_hand_msg'), 'roll_dark_hand_alert_msg');
  }

  // Ensure no stale references to `rl_ack` remain on any advanced_message
  for (const n of byId.values()) {
    const d = n.data?.data;
    if (n.type === 'action' && d?.type === 'advanced_message') {
      if (d.target?.editId === 'rl_ack' || d.action_id === 'rl_ack' || d.editId === 'rl_ack') {
        makeReplyMsg(n, null);
      }
    }
  }

  upgradeUpdateGateNodesToV22(els);
  return els;
}

// ============================================================================
// 2. /battle Latency Sweep Patcher
// ============================================================================
export function patchBattleForLatencySweep(rawElements) {
  let els = rewriteLegacyUrls(cloneJson(rawElements));

  // Remove initial ack (`battle_ack`) -> `b_set_mode_pvp` & `b_set_mode_pve` connect directly to `battle_api`
  els = bypassAndRemoveNode(els, 'battle_ack');

  const byId = new Map(els.filter((e) => !e.source).map((e) => [e.id, e]));

  for (const id of ['bat_gate_msg', 'battle_edit_final', 'battle_edit_err']) {
    if (byId.has(id)) makeReplyMsg(byId.get(id), null);
  }

  // Clean any other stale `battle_ack` edit references
  for (const n of byId.values()) {
    const d = n.data?.data;
    if (n.type === 'action' && d?.type === 'advanced_message') {
      if (d.target?.editId === 'battle_ack' || d.action_id === 'battle_ack' || d.editId === 'battle_ack') {
        makeReplyMsg(n, null);
      }
    }
  }

  upgradeUpdateGateNodesToV22(els);
  return els;
}

// ============================================================================
// 3. /bet Latency Sweep Patcher
// ============================================================================
export function patchBetForLatencySweep(rawElements) {
  let els = rewriteLegacyUrls(cloneJson(rawElements));

  // Remove initial ack (`bet_ack_msg`) -> `root -> bet_cond_quick` directly
  els = bypassAndRemoveNode(els, 'bet_ack_msg');

  const byId = new Map(els.filter((e) => !e.source).map((e) => [e.id, e]));

  if (byId.has('bet_quick_msg')) makeReplyMsg(byId.get('bet_quick_msg'), null);
  if (byId.has('bet_hub_msg')) makeReplyMsg(byId.get('bet_hub_msg'), null);

  for (const n of byId.values()) {
    const d = n.data?.data;
    if (n.type === 'action' && d?.type === 'advanced_message') {
      if (d.target?.editId === 'bet_hub_msg_id' || d.action_id === 'bet_hub_msg_id' || d.editId === 'bet_hub_msg_id') {
        makeReplyMsg(n, null);
      }
    }
  }

  upgradeUpdateGateNodesToV22(els);
  return els;
}

// ============================================================================
// 4. /explorer Latency Sweep Patcher (+ Direct R2 CDN Map URL)
// ============================================================================
/**
 * Clones the shared wizard (`ex_step1_msg`..) and loadout slot (`ex_api_slot_1..3`)
 * subtrees onto dedicated `_inj` nodes anchored to `ex_hub_inj_msg` so that EVERY
 * reply node has a strictly unique 1:1 `node.id === editId === action_id` anchor
 * (zero duplicate `editId` across reply nodes in BotGhost UI / runtime).
 * Fully idempotent if already cloned.
 */
function cloneExplorerSubtreeForInjuredHub(els) {
  const nodes = new Map(els.filter((e) => !e.source).map((e) => [e.id, e]));
  const edges = els.filter((e) => e.source && e.target);

  // Idempotency check: if already split, skip cloning
  if (nodes.has('ex_step1_msg_inj') || !nodes.has('ex_hub_inj_msg')) {
    return els;
  }

  const outMap = new Map();
  for (const e of edges) {
    if (!outMap.has(e.source)) outMap.set(e.source, []);
    outMap.get(e.source).push(e);
  }

  const entryTriggers = [
    { btnId: 'ex_btn_go_inj', oldTarget: 'ex_step1_msg' },
    { btnId: 'ex_btn_slot_inj_1', oldTarget: 'ex_api_slot_1' },
    { btnId: 'ex_btn_slot_inj_2', oldTarget: 'ex_api_slot_2' },
    { btnId: 'ex_btn_slot_inj_3', oldTarget: 'ex_api_slot_3' },
  ].filter((t) => nodes.has(t.btnId) && nodes.has(t.oldTarget));

  if (!entryTriggers.length) return els;

  // Collect all nodes reachable from the shared entry targets
  const sharedNodeIds = new Set();
  const queue = entryTriggers.map((t) => t.oldTarget);
  while (queue.length) {
    const cur = queue.shift();
    if (sharedNodeIds.has(cur) || !nodes.has(cur)) continue;
    sharedNodeIds.add(cur);
    for (const edge of (outMap.get(cur) || [])) {
      queue.push(edge.target);
    }
  }

  // Build rename maps for node IDs, api_action names, and select customVariableNames
  const nodeIdMap = new Map();
  const varRenamePairs = [];
  for (const oldId of sharedNodeIds) {
    const newId = `${oldId}_inj`;
    nodeIdMap.set(oldId, newId);
    const n = nodes.get(oldId);
    if (n.type === 'action' && n.data?.data?.type === 'api_action' && n.data.data.name) {
      varRenamePairs.push({
        kind: 'api',
        from: n.data.data.name,
        to: `${n.data.data.name}_inj`,
      });
    }
    if (n.type === 'advMessageSelectMenu' && n.data?.data?.customVariableName) {
      varRenamePairs.push({
        kind: 'var',
        from: n.data.data.customVariableName,
        to: `${n.data.data.customVariableName}_inj`,
      });
    }
  }

  const rewriteClonedVars = (val) => rewriteStringsDeep(val, (s) => {
    let out = s;
    for (const r of varRenamePairs) {
      if (r.kind === 'api') {
        out = out.split(`{${r.from}.`).join(`{${r.to}.`);
        out = out.split(`{${r.from}}`).join(`{${r.to}}`);
      } else {
        out = out.split(`{${r.from}}`).join(`{${r.to}}`);
      }
    }
    return out;
  });

  // Clone nodes
  const clonedNodes = [];
  for (const oldId of sharedNodeIds) {
    const orig = nodes.get(oldId);
    const cloned = rewriteClonedVars(cloneJson(orig));
    cloned.id = nodeIdMap.get(oldId);
    if (cloned.position && typeof cloned.position.x === 'number') {
      cloned.position = { x: cloned.position.x + 2400, y: cloned.position.y };
    }
    if (cloned.type === 'action' && cloned.data?.data?.type === 'api_action' && cloned.data.data.name) {
      cloned.data.data.name = `${cloned.data.data.name}_inj`;
    }
    if (cloned.type === 'advMessageSelectMenu' && cloned.data?.data?.customVariableName) {
      cloned.data.data.customVariableName = `${cloned.data.data.customVariableName}_inj`;
    }
    if (cloned.type === 'action' && cloned.data?.data?.type === 'advanced_message') {
      const d = cloned.data.data;
      if (d.target?.editId === 'ex_ack' || d.target?.editId === 'ex_hub_msg' || d.action_id === 'ex_ack' || d.action_id === 'ex_hub_msg') {
        makeEditMsg(cloned, 'ex_hub_inj_msg');
      }
    }
    clonedNodes.push(cloned);
  }

  // Clone internal edges within the shared subtree
  const clonedEdges = [];
  for (const e of edges) {
    if (sharedNodeIds.has(e.source) && sharedNodeIds.has(e.target)) {
      const newSrc = nodeIdMap.get(e.source);
      const newTgt = nodeIdMap.get(e.target);
      const sh = e.sourceHandle || '';
      const th = e.targetHandle || '';
      clonedEdges.push({
        ...cloneJson(e),
        source: newSrc,
        target: newTgt,
        id: `reactflow__edge-${newSrc}${sh}-${newTgt}${th}`,
      });
    }
  }

  // Rewire injured hub trigger buttons from shared targets to cloned `_inj` targets
  const triggerByBtn = new Map(entryTriggers.map((t) => [t.btnId, t]));
  const updatedEls = els.map((el) => {
    if (el.source && el.target && triggerByBtn.has(el.source)) {
      const trig = triggerByBtn.get(el.source);
      if (el.target === trig.oldTarget) {
        const newTgt = nodeIdMap.get(trig.oldTarget);
        const sh = el.sourceHandle || '';
        const th = el.targetHandle || '';
        return {
          ...cloneJson(el),
          target: newTgt,
          id: `reactflow__edge-${el.source}${sh}-${newTgt}${th}`,
        };
      }
    }
    return el;
  });

  return [...updatedEls, ...clonedNodes, ...clonedEdges];
}

export function patchExplorerForLatencySweep(rawElements) {
  let els = rewriteLegacyUrls(cloneJson(rawElements));
  els = rewriteExplorerMapUrls(els);

  // Remove initial ack (`ex_ack`) -> `root -> ex_hub_api` directly
  els = bypassAndRemoveNode(els, 'ex_ack');

  // Split injured-hub wizard & loadout slot subtrees so `ex_hub_msg` and `ex_hub_inj_msg`
  // each own a strictly unique 1:1 `node.id === editId === action_id` anchor!
  els = cloneExplorerSubtreeForInjuredHub(els);

  const byId = new Map(els.filter((e) => !e.source).map((e) => [e.id, e]));

  // Update Gate replies directly
  if (byId.has('ex_gate_msg')) makeReplyMsg(byId.get('ex_gate_msg'), null);

  // Claimable variant: `ex_hub_claim_msg` replies & registers anchor `ex_hub_claim_msg` -> `ex_claim_edit` edits it
  if (byId.has('ex_hub_claim_msg')) makeReplyMsg(byId.get('ex_hub_claim_msg'), 'ex_hub_claim_msg');
  if (byId.has('ex_claim_edit')) makeEditMsg(byId.get('ex_claim_edit'), 'ex_hub_claim_msg');

  // Locked/exploring variant: `ex_hub_locked_msg` replies & registers anchor `ex_hub_locked_msg` -> `ex_ref_edit` edits it
  if (byId.has('ex_hub_locked_msg')) makeReplyMsg(byId.get('ex_hub_locked_msg'), 'ex_hub_locked_msg');
  if (byId.has('ex_ref_edit')) makeEditMsg(byId.get('ex_ref_edit'), 'ex_hub_locked_msg');

  // Idle normal variant (`ex_hub_msg`) & idle injured variant (`ex_hub_inj_msg`) each register their own unique 1:1 anchor
  if (byId.has('ex_hub_msg')) makeReplyMsg(byId.get('ex_hub_msg'), 'ex_hub_msg');
  if (byId.has('ex_hub_inj_msg')) makeReplyMsg(byId.get('ex_hub_inj_msg'), 'ex_hub_inj_msg');

  for (const n of byId.values()) {
    const d = n.data?.data;
    if (n.type === 'action' && d?.type === 'advanced_message') {
      if (d.target?.editId === 'ex_ack' || d.action_id === 'ex_ack' || d.editId === 'ex_ack') {
        const targetAnchor = String(n.id || '').endsWith('_inj') ? 'ex_hub_inj_msg' : 'ex_hub_msg';
        makeEditMsg(n, targetAnchor);
      }
    }
  }

  upgradeUpdateGateNodesToV22(els);
  return els;
}

// ============================================================================
// 5. /info Instant 0-api_action Multi-Parent Layered DAG (6 Toggle Levels!)
// ============================================================================
function addInfoApiGet(gb, id, resVar, url, pos) {
  return gb.act(id, 'api_action', {
    name: resVar,
    ephemeral: false,
    request_options: {
      method: 'GET',
      url,
      headers: [],
      params: [],
      body: [],
      rawBody: '',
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

function addInfoEmbed(gb, id, { title, description, imageUrl = '', footer = '', editId = null, actionId = null, color = '#ec4899' }, pos) {
  const data = {
    messageType: 'basic',
    useComponentsV2: false,
    target: editId ? { editId } : { reply: true },
    success_handles: false,
    ephemeral: false,
    message: {
      content: '',
      embeds: [{
        title,
        description,
        color,
        timestamp: false,
        author: { name: '', iconURL: '', url: '' },
        footer: footer ? { text: footer, iconURL: '' } : { text: '', iconURL: '' },
        image: { url: imageUrl || '' },
        thumbnail: { url: '' },
        fields: [],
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

function attachUpdateAckV22(gb, prefix, sourceNodeId, resVarName, opts = {}) {
  const noBranchId = attachUpdateAckBranch(gb, prefix, sourceNodeId, resVarName, opts);
  for (const n of gb.nodes) {
    if (n.id === `${prefix}_gate_btn` && n.data?.data) {
      n.data.data.label = ACK_BTN_V22_LABEL;
      n.data.data.who_can_press = 'user';
      n.data.data.who_can_press_message = AUTHOR_ONLY_MSG;
    }
    if (n.id === `${prefix}_gate_done_msg` && n.data?.data?.message?.embeds?.[0]) {
      n.data.data.message.embeds[0].title = `${em('su_sparkle')} ĐÃ XÁC NHẬN CẬP NHẬT v2.2 (+1.500 LT)`;
    }
  }
  return noBranchId;
}

export function buildInfoV22InstantCommand(toggleLevels = 6) {
  const levels = Math.max(2, Number(toggleLevels) || 6);
  const gb = new GraphBuilder();
  gb.rootSlash('info', 'Tra cứu trực tiếp Linh Thú, Pháp Bảo, Lãnh Địa, Role, Hạt Giống hoặc Mã UID', { ephemeral: false });
  gb.errorHandlerWait('err_wait');
  gb.option('ma_id', 'string', 'Nhập Mã UID hoặc tên vật phẩm / linh thú / role / lãnh địa', { required: true, x: 420, y: 0 });

  // Direct root -> info_api (zero info_ack REST PATCH!)
  addInfoApiGet(
    gb,
    'info_api',
    'info_res',
    `${BACKEND_BASE}/api/info/{encode_text[{option_ma_id}]}?requesterId={user_id}`,
    { x: 0, y: 180 },
  );
  gb.link('root', 'info_api');

  const infoOk = attachUpdateAckV22(gb, 'info_u', 'info_api', 'info_res', { x: 0, y: 340 });

  const hasImg = gb.cmp('info_has_img', '{info_res.response.image_url}', '^https://', 'matches_pattern', { ignoreCase: true }, { x: 0, y: 540 });
  gb.link(infoOk, hasImg.condId);

  // Branch NO image (or not found)
  addInfoEmbed(gb, 'info_edit_noimg', {
    title: '{info_res.response.title}',
    description: '{info_res.response.description}',
    imageUrl: '',
    footer: '{info_res.response.footer}',
  }, { x: 520, y: 740 });
  gb.link(hasImg.no, 'info_edit_noimg');

  // Branch HAS image -> Lane 1: has_hon_nguyen (3-form 6-level DAG) -> Lane 2: has_evo (2-form 6-level DAG) -> Lane 3: plain image
  const hasHn = gb.cmp('info_has_hn', '{info_res.response.has_hon_nguyen}', 'true', 'equal_to', { ignoreCase: true }, { x: -240, y: 740 });
  gb.link(hasImg.yes, hasHn.condId);

  const hasEvo = gb.cmp('info_has_evo', '{info_res.response.has_evo}', 'true', 'equal_to', { ignoreCase: true }, { x: 140, y: 920 });
  gb.link(hasHn.no, hasEvo.condId);

  addInfoEmbed(gb, 'info_edit_img', {
    title: '{info_res.response.title}',
    description: '{info_res.response.description}',
    imageUrl: '{info_res.response.image_url}',
    footer: '{info_res.response.footer}',
  }, { x: 460, y: 1120 });
  gb.link(hasEvo.no, 'info_edit_img');

  const FORM_META = {
    base: {
      key: 'base',
      label: 'Bản Gốc',
      style: 'SECONDARY',
      emojiKey: 'su_pet_paw',
      emojiId: uidId('su_pet_paw', 'su_sparkle'),
      color: '#ec4899',
    },
    evo: {
      key: 'evo',
      label: 'Chân Thần',
      style: 'PRIMARY',
      emojiKey: 'su_tier_toithuong',
      emojiId: uidId('su_tier_toithuong', 'su_sparkle'),
      color: '#f43f5e',
    },
    hn: {
      key: 'hn',
      label: 'Hồn Nguyên',
      style: 'DANGER',
      emojiKey: 'su_tier_honnguyen',
      emojiId: uidId('su_tier_honnguyen', 'su_tier_toithuong'),
      color: '#a855f7',
    },
  };

  const makeFormBtnData = (formKey, weightIdx) => {
    const fd = FORM_META[formKey];
    return {
      label: fd.label,
      style: fd.style,
      ...(fd.emojiId
        ? {
            emoji: { id: fd.emojiId, name: fd.emojiKey, animated: Boolean(CUSTOM_EMOJIS_RAW[fd.emojiKey]?.animated) },
            emoji_id: fd.emojiId,
          }
        : {}),
      orderComponent: true,
      row: '1',
      weight: String(weightIdx),
      showReplies: 'hide',
      who_can_press: 'user',
      who_can_press_message: INFO_AUTHOR_ONLY_MSG,
    };
  };

  /**
   * Builds a layered multi-parent DAG with `levels` toggle hops and ZERO api_actions on button clicks.
   * Each level L (1..levels) creates exactly `formKeys.length` advanced_message nodes reading
   * `{info_res.response.forms.<form>.title|description|image_url|footer}`, editing `initialReplyId` in-place.
   */
  const buildLayeredFormDag = (laneTag, initialReplyId, formKeys, baseX, baseY) => {
    const colGap = 360;
    const levelGap = 280;
    const msgAt = (lvl, fk) => `msg_info_${laneTag}_L${lvl}_${fk}`;

    // 1. Pre-create all layered advanced_message nodes for Levels 1..levels
    for (let lvl = 1; lvl <= levels; lvl += 1) {
      formKeys.forEach((fk, idx) => {
        const x = baseX + (idx - (formKeys.length - 1) / 2) * colGap;
        const y = baseY + lvl * levelGap;
        addInfoEmbed(gb, msgAt(lvl, fk), {
          title: `{info_res.response.forms.${fk}.title}`,
          description: `{info_res.response.forms.${fk}.description}`,
          imageUrl: `{info_res.response.forms.${fk}.image_url}`,
          footer: `{info_res.response.forms.${fk}.footer}`,
          color: FORM_META[fk].color,
          editId: initialReplyId,
        }, { x, y });
      });
    }

    // 2. Level 0 buttons on `initialReplyId` -> Level 1 targets (all forms offered on Hop 0)
    formKeys.forEach((fk, idx) => {
      const x = baseX + (idx - (formKeys.length - 1) / 2) * colGap;
      const btnId = `btn_info_${laneTag}_L0_${fk}`;
      gb.advBtn(btnId, initialReplyId, makeFormBtnData(fk, idx + 1), { x, y: baseY + 130 });
      gb.link(btnId, msgAt(1, fk));
    });

    // 3. Levels 1..(levels - 1) buttons -> converge onto Level (lvl + 1) nodes (multi-parent DAG!)
    for (let lvl = 1; lvl < levels; lvl += 1) {
      formKeys.forEach((curFk, curIdx) => {
        const curMsgId = msgAt(lvl, curFk);
        const curX = baseX + (curIdx - (formKeys.length - 1) / 2) * colGap;
        const curY = baseY + lvl * levelGap;
        const altForms = formKeys.filter((f) => f !== curFk);
        altForms.forEach((nextFk, aIdx) => {
          const btnX = curX + (altForms.length > 1 ? (aIdx === 0 ? -90 : 90) : 0);
          const btnId = `btn_info_${laneTag}_L${lvl}_${curFk}_to_${nextFk}`;
          gb.advBtn(btnId, curMsgId, makeFormBtnData(nextFk, aIdx + 1), { x: btnX, y: curY + 130 });
          gb.link(btnId, msgAt(lvl + 1, nextFk));
        });
      });
    }
  };

  // Lane 1: Hồn Nguyên Pets (3 forms: base, evo, hn; 6 instant toggle levels, 0 api_actions on clicks)
  addInfoEmbed(gb, 'info_hn_0', {
    title: '{info_res.response.title}',
    description: '{info_res.response.description}',
    imageUrl: '{info_res.response.image_url}',
    footer: '{info_res.response.footer}',
    actionId: 'info_hn_0',
  }, { x: -1100, y: 1120 });
  gb.link(hasHn.yes, 'info_hn_0');
  buildLayeredFormDag('hn', 'info_hn_0', ['base', 'evo', 'hn'], -1100, 1120);

  // Lane 2: Chân Thần-only Pets & 30 Evo Weapons (2 forms: base, evo; 6 instant toggle levels, 0 api_actions on clicks)
  addInfoEmbed(gb, 'info_evo_0', {
    title: '{info_res.response.title}',
    description: '{info_res.response.description}',
    imageUrl: '{info_res.response.image_url}',
    footer: '{info_res.response.footer}',
    actionId: 'info_evo_0',
  }, { x: -80, y: 1120 });
  gb.link(hasEvo.yes, 'info_evo_0');
  buildLayeredFormDag('evo', 'info_evo_0', ['base', 'evo'], -80, 1120);

  return {
    name: 'info',
    kind: 'slash',
    groupId: PROFILE_GROUP_ID,
    enabled: true,
    elements: gb.elements(),
  };
}

// ============================================================================
// Strict Offline & Post-Save Audit
// ============================================================================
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

  // Verify every target.editId references a unique reply anchor (1:1 editId -> anchor node)
  const replyAnchors = new Map();
  const selectVarNames = new Set();
  for (const el of els) {
    if (!el.source && el.type === 'advMessageSelectMenu' && el.data?.data?.customVariableName) {
      const vn = String(el.data.data.customVariableName);
      if (selectVarNames.has(vn)) {
        throw new Error(`[${label}] Duplicate select menu customVariableName="${vn}" on ${el.id}`);
      }
      selectVarNames.add(vn);
    }
    if (!el.source && el.type === 'action' && el.data?.data?.type === 'advanced_message') {
      const d = el.data.data;
      if (d.target?.reply && d.editId) {
        const key = String(d.editId);
        if (replyAnchors.has(key)) {
          throw new Error(`[${label}] Duplicate reply anchor editId="${key}" on nodes ${replyAnchors.get(key)} and ${el.id}`);
        }
        replyAnchors.set(key, el.id);
      }
    }
  }
  for (const el of els) {
    if (!el.source && el.type === 'action' && el.data?.data?.type === 'advanced_message') {
      const d = el.data.data;
      if (d.target?.editId) {
        const key = String(d.target.editId);
        if (!replyAnchors.has(key)) {
          throw new Error(`[${label}] Node ${el.id} targets dangling editId="${key}" (no reply anchor)`);
        }
        const anchorNodeId = replyAnchors.get(key);
        if (d.action_id && String(d.action_id) !== String(anchorNodeId)) {
          throw new Error(`[${label}] Node ${el.id} action_id="${d.action_id}" mismatches anchor node id="${anchorNodeId}" for editId="${key}"`);
        }
      }
    }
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

// ============================================================================
// Hardened Edge CDP Helpers (20s timeout, 55s save poll, pre-backup, LZString verify)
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

  for (const item of [...(inventory?.slash || []), ...(inventory?.event || []), ...(inventory?.custom || [])]) {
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
    const copy = cloneJson(el);
    if (copy.data?.node_options?.__LIVE_ERR__) {
      copy.data.node_options = cloneJson(liveErrOpts);
    } else if (copy.data?.node_options?.__ACT_OPT__) {
      const k = copy.data.node_options.__ACT_OPT__;
      if (!actMap[k]) missingOpts.push(`act:${k}`);
      else copy.data.node_options = cloneJson(actMap[k]);
    } else if (copy.data?.node_options?.__COND_OPT__) {
      const k = copy.data.node_options.__COND_OPT__;
      if (!condMap[k]) missingOpts.push(`cond:${k}`);
      else copy.data.node_options = cloneJson(condMap[k]);
    } else if (copy.data?.node_options?.__OPT_TYPE__) {
      const t = copy.data.node_options.__OPT_TYPE__;
      if (!optMap[t]) missingOpts.push(`opt:${t}`);
      else copy.data.node_options = cloneJson(optMap[t]);
    }
    return copy;
  });
  if (missingOpts.length) {
    throw new Error(`Missing node_options during live resolution: ${missingOpts.join(', ')}`);
  }
  return resolvedEls;
}

async function deployCommandViaHardenedCDP({ groupId = PROFILE_GROUP_ID, name, elements, inventory, skipOptionResolution = false }) {
  const resolvedEls = skipOptionResolution ? elements : resolveNodeOptionsFromInventory(elements, inventory);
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

function loadLocalBackupInventory() {
  const candidates = [
    path.resolve(process.cwd(), 'tmp/botghost_v2_2_wave5_pre_backup.json'),
    path.resolve(process.cwd(), 'tmp/botghost_v2_2_pre_sweep_backup.json'),
    path.resolve(process.cwd(), '../../tmp/botghost_v2_2_wave5_pre_backup.json'),
    path.resolve(process.cwd(), '../../tmp/botghost_v2_2_pre_sweep_backup.json'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return { path: p, inventory: JSON.parse(fs.readFileSync(p, 'utf8')) };
    }
  }
  return { path: null, inventory: null };
}

function getSlashElementsFromInventory(inventory, cmdName) {
  const entry = (inventory?.slash || []).find((x) => x && x.name === cmdName && x.compressed_tree);
  if (!entry) {
    throw new Error(`Missing /${cmdName} in BotGhost inventory`);
  }
  const raw = LZString.decompressFromBase64(entry.compressed_tree);
  if (!raw) {
    throw new Error(`Failed to decompress /${cmdName} compressed_tree`);
  }
  return {
    entry,
    elements: JSON.parse(raw),
  };
}

export function preserveLiveRootMetadata(builtElements, existingElements) {
  if (!Array.isArray(existingElements)) return builtElements;
  const liveRoot = existingElements.find((e) => !e.source && e.id === 'root');
  const builtRoot = builtElements.find((e) => !e.source && e.id === 'root');
  if (!liveRoot?.data || !builtRoot?.data) return builtElements;
  if (liveRoot.data.description) builtRoot.data.description = liveRoot.data.description;
  if (liveRoot.data.data?.permissions) builtRoot.data.data.permissions = cloneJson(liveRoot.data.data.permissions);
  if (liveRoot.data.data?.cooldown) builtRoot.data.data.cooldown = cloneJson(liveRoot.data.data.cooldown);
  if (typeof liveRoot.data.data?.allow_dms === 'boolean') builtRoot.data.data.allow_dms = liveRoot.data.data.allow_dms;
  if (typeof liveRoot.data.data?.hide_without_permissions === 'boolean') {
    builtRoot.data.data.hide_without_permissions = liveRoot.data.data.hide_without_permissions;
  }
  builtRoot.data.data.validated = true;
  return builtElements;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const dryRun = process.argv.includes('--dry-run') || !apply;
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.slice('--only='.length).trim().toLowerCase() : 'all';

  const ALL_TARGETS = ['roll', 'info', 'battle', 'bet', 'explorer'];
  const targets = only === 'all'
    ? ALL_TARGETS
    : only.split(',').map((s) => s.trim()).filter(Boolean);

  for (const t of targets) {
    if (!ALL_TARGETS.includes(t)) {
      throw new Error(`Unknown --only target "${t}". Allowed: ${ALL_TARGETS.join(', ')}`);
    }
  }

  let inventory = null;
  if (!dryRun) {
    await ensureBuilderMounted20s();
    inventory = await scanBotGhostInventory();
    const backupPath = path.resolve(process.cwd(), PRE_APPLY_BACKUP_REL);
    if (!fs.existsSync(backupPath) || process.argv.includes('--refresh-backup')) {
      fs.mkdirSync(path.dirname(backupPath), { recursive: true });
      fs.writeFileSync(backupPath, JSON.stringify(inventory, null, 2), 'utf8');
      console.log(`[v2.2 latency_sweep] Saved pre-apply backup to ${backupPath}`);
    }
  } else {
    const local = loadLocalBackupInventory();
    if (!local.inventory) {
      throw new Error('No local BotGhost backup found in tmp/ (expected botghost_v2_2_wave5_pre_backup.json or botghost_v2_2_pre_sweep_backup.json)');
    }
    inventory = local.inventory;
    console.log(`[v2.2 latency_sweep] Loaded offline backup: ${path.relative(process.cwd(), local.path)}`);
  }

  const patchers = {
    roll: patchRollForLatencySweep,
    battle: patchBattleForLatencySweep,
    bet: patchBetForLatencySweep,
    explorer: patchExplorerForLatencySweep,
  };

  for (const key of targets) {
    if (key === 'info') {
      const existing = (inventory?.slash || []).find((x) => x && x.name === 'info');
      const cmd = buildInfoV22InstantCommand(6);
      if (existing?.compressed_tree) {
        const rawLive = LZString.decompressFromBase64(existing.compressed_tree);
        if (rawLive) {
          preserveLiveRootMetadata(cmd.elements, JSON.parse(rawLive));
        }
      }
      const { els, comp } = assertStrictBotGhostGraph(cmd, '/info');
      const apiCount = els.filter((e) => !e.source && e.data?.data?.type === 'api_action').length;
      const btnCount = els.filter((e) => !e.source && e.type === 'advMessageButton').length;
      console.log(
        `[v2.2 latency_sweep /info] Validated ${els.length} elements cleanly (apis=${apiCount}, btns=${btnCount}, compressed ${(comp.length / 1024).toFixed(1)} KB, dryRun=${dryRun}).`,
      );
      if (!dryRun) {
        await ensureBuilderMounted20s();
        const res = await deployCommandViaHardenedCDP({
          groupId: existing?.groupId || cmd.groupId || GA_GROUP_ID,
          name: 'info',
          elements: els,
          inventory,
          skipOptionResolution: false,
        });
        console.log('[DEPLOY /info RESULT]', res);
        if (!res?.ok) process.exit(1);
      }
      continue;
    }

    const { entry, elements: beforeEls } = getSlashElementsFromInventory(inventory, key);
    const patchedEls = patchers[key](beforeEls);
    const { els, comp } = assertStrictBotGhostGraph(patchedEls, `/${key}`);
    const apiCount = els.filter((e) => !e.source && e.data?.data?.type === 'api_action').length;
    console.log(
      `[v2.2 latency_sweep /${key}] Patched ${beforeEls.length} -> ${els.length} elements cleanly (apis=${apiCount}, compressed ${(comp.length / 1024).toFixed(1)} KB, dryRun=${dryRun}).`,
    );

    if (!dryRun) {
      await ensureBuilderMounted20s();
      const res = await deployCommandViaHardenedCDP({
        groupId: entry.groupId || GA_GROUP_ID,
        name: key,
        elements: els,
        inventory,
        skipOptionResolution: true,
      });
      console.log(`[DEPLOY /${key} RESULT]`, res);
      if (!res?.ok) process.exit(1);
    }
  }
}

const isCli = (() => {
  if (!process.argv[1]) return false;
  const argPath = path.resolve(process.argv[1]);
  const selfPath = fileURLToPath(import.meta.url);
  return process.platform === 'win32'
    ? argPath.toLowerCase() === selfPath.toLowerCase()
    : argPath === selfPath;
})();

if (isCli) {
  main().catch((err) => {
    console.error('[deploy_v2_2_latency_sweep_botghost ERROR]', err);
    process.exit(1);
  });
}
