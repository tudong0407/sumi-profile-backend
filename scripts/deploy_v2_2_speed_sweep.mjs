/**
 * scripts/deploy_v2_2_speed_sweep.mjs
 * Ver 2.2 Wave 1 (Task 5) — BotGhost Speed Sweep & Render-to-api.thodong.com Migration:
 *   1. Rewrite all https://sumi-profile-backend.onrender.com URLs -> https://api.thodong.com
 *   2. Strip &t={time_now_unix} cache-busters from /profile & /rank HTTP image/API URLs ONLY
 *      (never touching Discord <t:{time_now_unix}:...> timestamps)
 *   3. Strip intermediate animation wait_action + mid-frame edit chains in /battle
 *      (preserving initial ack, error_handler err_wait, Final Result Card & Web Battle Log button)
 *   4. Ensure /dungeon sends an immediate ack before its first api_action & binds editId
 *
 * Usage:
 *   node scripts/deploy_v2_2_speed_sweep.mjs --dry-run
 *   node scripts/deploy_v2_2_speed_sweep.mjs --only=battle,dungeon,profile,rank --dry-run
 *   node scripts/deploy_v2_2_speed_sweep.mjs --apply
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import LZString from 'lz-string';
import { validateGraph, validateRegexSafety } from './ga_builder_lib.mjs';

if (!globalThis.WebSocket) {
  globalThis.WebSocket = WebSocket;
}

export const OLD_RENDER_ORIGIN = 'https://sumi-profile-backend.onrender.com';
export const NEW_API_ORIGIN = 'https://api.thodong.com';
export const CDP_LIST_URL = 'http://127.0.0.1:9222/json/list';
export const CDP_TIMEOUT_MS = 20000;
export const CDP_SAVE_TIMEOUT_MS = 45000;
export const BACKUP_REL_PATH = path.join('tmp', 'botghost_v2_2_pre_sweep_backup.json');

const ACK_MESSAGE_TYPES = new Set(['advanced_message', 'send_message', 'reply', 'send_typing', 'show_typing']);
const MSG_NODE_TYPES = new Set(['advanced_message', 'send_message', 'reply']);

function cloneJson(val) {
  return JSON.parse(JSON.stringify(val));
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Recursively walks strings/arrays/objects and replaces every
 * https://sumi-profile-backend.onrender.com with https://api.thodong.com.
 */
export function rewriteRenderUrlsDeep(value) {
  if (typeof value === 'string') {
    const rx = /https?:\/\/sumi-profile-backend\.onrender\.com/gi;
    const matches = value.match(rx);
    if (!matches || matches.length === 0) {
      return { value, replacedCount: 0 };
    }
    return { value: value.replace(rx, NEW_API_ORIGIN), replacedCount: matches.length };
  }

  if (Array.isArray(value)) {
    let total = 0;
    const next = value.map((item) => {
      const r = rewriteRenderUrlsDeep(item);
      total += r.replacedCount;
      return r.value;
    });
    return { value: next, replacedCount: total };
  }

  if (isPlainObject(value)) {
    let total = 0;
    const next = {};
    for (const [k, v] of Object.entries(value)) {
      const r = rewriteRenderUrlsDeep(v);
      total += r.replacedCount;
      next[k] = r.value;
    }
    return { value: next, replacedCount: total };
  }

  return { value, replacedCount: 0 };
}

function stripTimeNowQueryParamFromHttpUrl(urlStr) {
  if (typeof urlStr !== 'string') return { url: urlStr, stripped: 0 };
  if (!/^https?:\/\//i.test(urlStr.trim())) return { url: urlStr, stripped: 0 };

  const next = urlStr
    .replace(/\?t=\{[^}]*time_now[^}]*\}&/gi, '?')
    .replace(/\?t=\{[^}]*time_now[^}]*\}(?=#|$)/gi, '')
    .replace(/&t=\{[^}]*time_now[^}]*\}/gi, '');

  return { url: next, stripped: next !== urlStr ? 1 : 0 };
}

function walkComponentsV2MediaUrls(node, onUrlProp) {
  if (Array.isArray(node)) {
    for (const item of node) walkComponentsV2MediaUrls(item, onUrlProp);
    return;
  }
  if (!isPlainObject(node)) return;
  for (const [k, v] of Object.entries(node)) {
    if ((k === 'url' || k === 'icon_url' || k === 'iconURL') && typeof v === 'string') {
      node[k] = onUrlProp(v);
    } else if (v && typeof v === 'object') {
      walkComponentsV2MediaUrls(v, onUrlProp);
    }
  }
}

/**
 * For /profile and /rank ONLY: strips &t={time_now_unix} (or &t={...time_now...})
 * specifically inside HTTP URLs (embeds[].image.url, embeds[].thumbnail.url,
 * componentsV2Data media URLs, request_options.url) without touching message text
 * or Discord <t:{time_now_unix}:...> timestamps.
 */
export function transformProfileRankCacheUrl(elements = []) {
  const cloned = cloneJson(Array.isArray(elements) ? elements : []);
  let strippedCount = 0;

  const cleanUrl = (raw) => {
    const res = stripTimeNowQueryParamFromHttpUrl(raw);
    strippedCount += res.stripped;
    return res.url;
  };

  for (const el of cloned) {
    if (!el || el.source || el.target) continue;
    const d = el.data?.data;
    if (!d || typeof d !== 'object') continue;

    if (Array.isArray(d.message?.embeds)) {
      for (const emb of d.message.embeds) {
        if (!emb || typeof emb !== 'object') continue;
        if (emb.image && typeof emb.image.url === 'string') {
          emb.image.url = cleanUrl(emb.image.url);
        }
        if (emb.thumbnail && typeof emb.thumbnail.url === 'string') {
          emb.thumbnail.url = cleanUrl(emb.thumbnail.url);
        }
        if (emb.footer) {
          if (typeof emb.footer.icon_url === 'string') {
            emb.footer.icon_url = cleanUrl(emb.footer.icon_url);
          }
          if (typeof emb.footer.iconURL === 'string') {
            emb.footer.iconURL = cleanUrl(emb.footer.iconURL);
          }
        }
        if (emb.author) {
          if (typeof emb.author.icon_url === 'string') {
            emb.author.icon_url = cleanUrl(emb.author.icon_url);
          }
          if (typeof emb.author.iconURL === 'string') {
            emb.author.iconURL = cleanUrl(emb.author.iconURL);
          }
        }
      }
    }

    if (d.componentsV2Data && typeof d.componentsV2Data === 'object') {
      walkComponentsV2MediaUrls(d.componentsV2Data, cleanUrl);
    }

    if (d.request_options && typeof d.request_options === 'object') {
      if (typeof d.request_options.url === 'string') {
        d.request_options.url = cleanUrl(d.request_options.url);
      }
      if (Array.isArray(d.request_options.params)) {
        const prevLen = d.request_options.params.length;
        d.request_options.params = d.request_options.params.filter((p) => {
          const isTimeBuster = p && String(p.key || '').trim().toLowerCase() === 't' && /time_now/i.test(String(p.value || ''));
          return !isTimeBuster;
        });
        strippedCount += prevLen - d.request_options.params.length;
      }
    }
  }

  return {
    elements: cloned,
    changed: strippedCount > 0,
    strippedCount,
  };
}

function buildGraphMaps(elements) {
  const nodes = new Map();
  const edges = [];
  const outEdges = new Map();
  const inEdges = new Map();

  for (const el of elements) {
    if (!el) continue;
    if (el.source && el.target) {
      edges.push(el);
      if (!outEdges.has(el.source)) outEdges.set(el.source, []);
      outEdges.get(el.source).push(el);
      if (!inEdges.has(el.target)) inEdges.set(el.target, []);
      inEdges.get(el.target).push(el);
    } else if (el.id) {
      nodes.set(el.id, el);
    }
  }
  return { nodes, edges, outEdges, inEdges };
}

function computeReachable(startIds, outEdges, blockedIds = new Set()) {
  const visited = new Set();
  const queue = [];
  for (const id of startIds) {
    if (!blockedIds.has(id) && !visited.has(id)) {
      visited.add(id);
      queue.push(id);
    }
  }
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const e of outEdges.get(cur) || []) {
      if (!blockedIds.has(e.target) && !visited.has(e.target)) {
        visited.add(e.target);
        queue.push(e.target);
      }
    }
  }
  return visited;
}

function isWaitActionNode(n) {
  return Boolean(n && n.type === 'action' && n.data?.data?.type === 'wait_action');
}

function isMsgActionNode(n) {
  return Boolean(n && n.type === 'action' && MSG_NODE_TYPES.has(n.data?.data?.type));
}

function hasInteractiveComponents(nodeId, outEdges, nodes) {
  for (const e of outEdges.get(nodeId) || []) {
    if (e.sourceHandle === 'components_source') return true;
    const tgt = nodes.get(e.target);
    if (tgt && (tgt.type === 'advMessageButton' || tgt.type === 'advMessageSelectMenu')) return true;
  }
  return false;
}

/**
 * Safely strips intermediate animation wait_action + pre-final frame edit chains
 * from /battle while preserving initial ack, error_handler waits (err_wait),
 * error branches, and Final Result Card + Web Battle Log button/link.
 */
export function optimizeBattleGraphWaitActions(elements = []) {
  const cloned = cloneJson(Array.isArray(elements) ? elements : []);
  const { nodes, edges, outEdges, inEdges } = buildGraphMaps(cloned);

  const errorRoots = [...nodes.values()]
    .filter((n) => n.id === 'error_handler' || n.type === 'error')
    .map((n) => n.id);
  const errorProtected = computeReachable(errorRoots, outEdges);

  const nonErrorWaits = [...nodes.values()].filter((n) => isWaitActionNode(n) && !errorProtected.has(n.id));
  if (nonErrorWaits.length === 0) {
    return { elements: cloned, changed: false, removedNodeIds: [], removedEdgeIds: [] };
  }

  const apiNodeIds = [...nodes.values()]
    .filter((n) => n.type === 'action' && n.data?.data?.type === 'api_action' && !errorProtected.has(n.id))
    .map((n) => n.id);
  const reachableFromApi = computeReachable(apiNodeIds, outEdges, errorProtected);

  const midFrames = new Set();
  const midWaits = new Set();
  const midConds = new Set();
  const midCondChildren = new Set();

  // Identify intermediate animation frames: messages strictly downstream of api_action,
  // with no attached interactive components, whose ONLY outgoing edges go to non-error wait_actions.
  for (const [id, n] of nodes.entries()) {
    if (errorProtected.has(id) || !reachableFromApi.has(id)) continue;
    if (!isMsgActionNode(n)) continue;
    if (hasInteractiveComponents(id, outEdges, nodes)) continue;
    const outs = outEdges.get(id) || [];
    if (outs.length === 0) continue;
    if (outs.every((e) => !errorProtected.has(e.target) && isWaitActionNode(nodes.get(e.target)))) {
      midFrames.add(id);
    }
  }

  // Expand removable intermediate waits and intermediate frame-gate conditions until fixed point
  let progressed = true;
  while (progressed) {
    progressed = false;

    for (const w of nonErrorWaits) {
      if (midWaits.has(w.id) || !reachableFromApi.has(w.id)) continue;
      const ins = inEdges.get(w.id) || [];
      if (ins.length === 0) continue;
      const allFromMid = ins.every((e) => midFrames.has(e.source) || midWaits.has(e.source) || midCondChildren.has(e.source));
      if (allFromMid) {
        midWaits.add(w.id);
        progressed = true;
      }
    }

    for (const [id, n] of nodes.entries()) {
      if (midConds.has(id) || errorProtected.has(id) || !reachableFromApi.has(id)) continue;
      if (n.type !== 'condition') continue;
      const ins = inEdges.get(id) || [];
      if (ins.length === 0) continue;
      const allFromMid = ins.every((e) => midWaits.has(e.source) || midFrames.has(e.source) || midCondChildren.has(e.source));
      if (!allFromMid) continue;

      const childEdges = outEdges.get(id) || [];
      if (childEdges.length === 0) continue;
      const kids = childEdges.map((e) => nodes.get(e.target)).filter(Boolean);
      if (kids.length !== childEdges.length) continue;
      if (!kids.every((k) => k.type === 'conditionChild' && (outEdges.get(k.id) || []).length > 0)) continue;

      midConds.add(id);
      for (const k of kids) midCondChildren.add(k.id);
      progressed = true;
    }
  }

  const candidateSet = new Set([...midFrames, ...midWaits, ...midConds, ...midCondChildren]);
  if (candidateSet.size === 0) {
    return { elements: cloned, changed: false, removedNodeIds: [], removedEdgeIds: [] };
  }

  // Partition candidateSet into weakly connected components and collapse each only if safe
  const compVisited = new Set();
  const components = [];
  for (const id of candidateSet) {
    if (compVisited.has(id)) continue;
    const comp = new Set();
    const q = [id];
    compVisited.add(id);
    while (q.length > 0) {
      const cur = q.shift();
      comp.add(cur);
      for (const e of [...(outEdges.get(cur) || []), ...(inEdges.get(cur) || [])]) {
        const other = e.source === cur ? e.target : e.source;
        if (candidateSet.has(other) && !compVisited.has(other)) {
          compVisited.add(other);
          q.push(other);
        }
      }
    }
    components.push(comp);
  }

  const removedNodes = new Set();
  const removedEdges = new Set();
  const edgePairKey = (src, tgt, sh = '', th = '') => `${src}|${sh}|${tgt}|${th}`;
  const existingEdgeKeys = new Set(edges.map((e) => edgePairKey(e.source, e.target, e.sourceHandle || '', e.targetHandle || '')));

  for (const comp of components) {
    const entryEdges = edges.filter((e) => !comp.has(e.source) && comp.has(e.target));
    const exitEdges = edges.filter((e) => comp.has(e.source) && !comp.has(e.target));
    const exitTargets = new Set(exitEdges.map((e) => e.target));

    if (entryEdges.length === 0 || exitTargets.size !== 1) continue;
    const [finalTargetId] = [...exitTargets];
    const finalNode = nodes.get(finalTargetId);
    if (!finalNode || errorProtected.has(finalTargetId)) continue;

    for (const entry of entryEdges) {
      const sh = entry.sourceHandle || '';
      const th = entry.targetHandle || '';
      const key = edgePairKey(entry.source, finalTargetId, sh, th);
      if (existingEdgeKeys.has(key)) {
        removedEdges.add(entry.id);
      } else {
        existingEdgeKeys.add(key);
        entry.target = finalTargetId;
        entry.id = `reactflow__edge-${entry.source}${sh}-${finalTargetId}${th}`;
      }
    }

    for (const id of comp) removedNodes.add(id);
    for (const e of edges) {
      if (comp.has(e.source) || comp.has(e.target)) {
        removedEdges.add(e.id);
      }
    }
  }

  if (removedNodes.size === 0) {
    return { elements: cloned, changed: false, removedNodeIds: [], removedEdgeIds: [] };
  }

  const nextElements = cloned.filter((el) => {
    if (el.source && el.target) return !removedEdges.has(el.id);
    return !removedNodes.has(el.id);
  });

  return {
    elements: nextElements,
    changed: true,
    removedNodeIds: [...removedNodes],
    removedEdgeIds: [...removedEdges],
  };
}

function buildDungeonAckNode({ id, anchorId, usesV2, position, nodeOptions }) {
  const opts = nodeOptions || {
    title: 'Send or Edit a Message',
    description: 'Send or edit a message',
    isActionBlock: false,
  };

  if (usesV2) {
    const cntId = `comp_v22_${id}_cnt`;
    const txtId = `comp_v22_${id}_txt`;
    return {
      id,
      type: 'action',
      position,
      draggable: true,
      width: 330,
      height: 100,
      data: {
        node_options: cloneJson(opts),
        data: {
          type: 'advanced_message',
          useComponentsV2: true,
          ephemeral: false,
          target: { reply: true },
          editId: anchorId,
          messageType: 'basic',
          message: { content: '', embeds: [] },
          components: [],
          componentsV2Data: {
            version: 2,
            components: [
              { id: cntId, type: 'container', parent_id: null, data: { accent_color: '#6366f1', spoiler: false } },
              { id: txtId, type: 'text', parent_id: cntId, data: { content: '## Đang mở Bí Cảnh Cổ Mộ...\n• Đang tải trạng thái tầng & linh thú...', allowed_mentions: [] } },
            ],
          },
          reactions: '',
          success_handles: false,
          validated: true,
          linked: true,
        },
      },
    };
  }

  return {
    id,
    type: 'action',
    position,
    draggable: true,
    width: 330,
    height: 100,
    data: {
      node_options: cloneJson(opts),
      data: {
        type: 'advanced_message',
        useComponentsV2: false,
        ephemeral: false,
        target: { reply: true },
        editId: anchorId,
        messageType: 'basic',
        message: {
          content: '',
          embeds: [{
            title: 'Đang mở Bí Cảnh Cổ Mộ...',
            description: 'Đang tải trạng thái tầng & linh thú...',
            color: '#6366f1',
            url: '',
            thumbnail: { url: '' },
            image: { url: '' },
            footer: { text: '', icon_url: '' },
          }],
        },
        components: [],
        componentsV2Data: null,
        reactions: '',
        success_handles: false,
        validated: true,
        linked: true,
      },
    },
  };
}

/**
 * Ensures /dungeon emits an immediate ack before hitting its first api_action.
 * Returns { elements, changed: false } when an ack already precedes the first api_action.
 * Inserts a lightweight ack node + binds downstream non-ephemeral reply messages to editId when missing.
 */
export function ensureDungeonImmediateAck(elements = []) {
  const cloned = cloneJson(Array.isArray(elements) ? elements : []);
  const { nodes, edges, outEdges } = buildGraphMaps(cloned);

  const root = nodes.get('root') || [...nodes.values()].find((n) => n.type === 'root');
  if (!root) {
    return { elements: cloned, changed: false, needsManualReview: true, ackNodeId: null, reboundCount: 0 };
  }

  // BFS from root stopping at ack messages OR api_action nodes
  const visited = new Set([root.id]);
  const queue = [root.id];
  const acksBeforeApi = [];
  const firstApis = [];
  const preApiReachable = new Set([root.id]);

  while (queue.length > 0) {
    const cur = queue.shift();
    for (const e of outEdges.get(cur) || []) {
      const tgt = nodes.get(e.target);
      if (!tgt) continue;
      if (tgt.type === 'option') continue;

      if (tgt.type === 'action' && ACK_MESSAGE_TYPES.has(tgt.data?.data?.type)) {
        acksBeforeApi.push(tgt.id);
        continue;
      }
      if (tgt.type === 'action' && tgt.data?.data?.type === 'api_action') {
        if (!firstApis.includes(tgt.id)) firstApis.push(tgt.id);
        continue;
      }
      if (!visited.has(tgt.id)) {
        visited.add(tgt.id);
        preApiReachable.add(tgt.id);
        queue.push(tgt.id);
      }
    }
  }

  if (firstApis.length === 0) {
    return {
      elements: cloned,
      changed: false,
      needsManualReview: acksBeforeApi.length === 0 && (outEdges.get(root.id) || []).length === 0,
      ackNodeId: acksBeforeApi[0] || null,
      reboundCount: 0,
    };
  }

  if (firstApis.length > 1) {
    return { elements: cloned, changed: false, needsManualReview: true, ackNodeId: null, reboundCount: 0 };
  }

  const firstApiId = firstApis[0];
  const firstApiNode = nodes.get(firstApiId);
  const incomingPreApiEdges = edges.filter((e) => e.target === firstApiId && preApiReachable.has(e.source));
  if (incomingPreApiEdges.length === 0) {
    return { elements: cloned, changed: false, needsManualReview: true, ackNodeId: null, reboundCount: 0 };
  }

  // Collect downstream nodes reachable from firstApiId before interactive button/select nodes
  const downstreamInitialIds = new Set();
  const dq = [firstApiId];
  const dVisited = new Set([firstApiId]);
  while (dq.length > 0) {
    const cur = dq.shift();
    for (const e of outEdges.get(cur) || []) {
      const tgt = nodes.get(e.target);
      if (!tgt) continue;
      if (tgt.type === 'advMessageButton' || tgt.type === 'advMessageSelectMenu') continue;
      if (!dVisited.has(tgt.id)) {
        dVisited.add(tgt.id);
        downstreamInitialIds.add(tgt.id);
        dq.push(tgt.id);
      }
    }
  }

  const downstreamMsgs = [...downstreamInitialIds]
    .map((id) => nodes.get(id))
    .filter((n) => isMsgActionNode(n));

  const usesV2 = downstreamMsgs.some((m) => m.data?.data?.useComponentsV2 === true);

  let anchorId = null;
  for (const m of downstreamMsgs) {
    const d = m.data?.data;
    const candidate = d?.editId || d?.action_id || d?.target?.editId;
    if (candidate && typeof candidate === 'string') {
      anchorId = candidate;
      break;
    }
  }
  if (!anchorId) {
    for (const n of nodes.values()) {
      const d = n.data?.data;
      const candidate = d?.editId || d?.action_id || d?.target?.editId;
      if (candidate && typeof candidate === 'string') {
        anchorId = candidate;
        break;
      }
    }
  }
  if (!anchorId) anchorId = 'dg_main_msg_id';

  let ackNodeId = 'dg_ack_msg';
  let seq = 2;
  while (nodes.has(ackNodeId)) {
    ackNodeId = `dg_ack_msg_${seq++}`;
  }

  const sampleMsgNode = [...nodes.values()].find((n) => n.type === 'action' && n.data?.data?.type === 'advanced_message' && n.data?.node_options?.title);
  const srcNode = nodes.get(incomingPreApiEdges[0].source);
  const posY = Math.round(((srcNode?.position?.y ?? 0) + (firstApiNode.position?.y ?? 120)) / 2) || 90;
  const ackNode = buildDungeonAckNode({
    id: ackNodeId,
    anchorId,
    usesV2,
    position: { x: firstApiNode.position?.x ?? 0, y: posY },
    nodeOptions: sampleMsgNode?.data?.node_options,
  });

  // Rewire incoming edges of firstApiId -> ackNodeId, then ackNodeId -> firstApiId
  for (const e of incomingPreApiEdges) {
    const sh = e.sourceHandle || '';
    const th = e.targetHandle || '';
    e.target = ackNodeId;
    e.id = `reactflow__edge-${e.source}${sh}-${ackNodeId}${th}`;
  }

  const ackToApiEdge = {
    id: `reactflow__edge-${ackNodeId}action-${firstApiId}action`,
    source: ackNodeId,
    target: firstApiId,
    sourceHandle: 'action',
    targetHandle: 'action',
    type: 'custom',
    animated: false,
    arrowHeadType: 'arrowclosed',
  };

function convertV1ReplyMessageToV2(msgNode, anchorId, outEdges, nodes) {
  const d = msgNode.data.data;
  const firstEmbed = Array.isArray(d.message?.embeds) && d.message.embeds.length > 0 ? d.message.embeds[0] : null;
  const rawTitle = firstEmbed?.title ? String(firstEmbed.title).trim() : '';
  const rawDesc = firstEmbed?.description ? String(firstEmbed.description).trim() : '';
  const rawContent = d.message?.content ? String(d.message.content).trim() : '';
  const accentColor = firstEmbed?.color || '#ec4899';

  const cntId = `comp_v22_${msgNode.id}_cnt`;
  const v2Components = [
    { id: cntId, type: 'container', parent_id: null, data: { accent_color: accentColor, spoiler: false } },
  ];

  if (rawTitle) {
    v2Components.push({
      id: `comp_v22_${msgNode.id}_hdr`,
      type: 'text',
      parent_id: cntId,
      data: { content: rawTitle.startsWith('#') ? rawTitle : `## ${rawTitle}`, allowed_mentions: [] },
    });
  }

  const bodyText = [rawContent, rawDesc].filter(Boolean).join('\n');
  if (bodyText) {
    if (rawTitle) {
      v2Components.push({
        id: `comp_v22_${msgNode.id}_sep`,
        type: 'separator',
        parent_id: cntId,
        data: { spacing: 'SMALL', divider: 'true' },
      });
    }
    v2Components.push({
      id: `comp_v22_${msgNode.id}_txt`,
      type: 'text',
      parent_id: cntId,
      data: { content: bodyText, allowed_mentions: [] },
    });
  } else if (!rawTitle) {
    v2Components.push({
      id: `comp_v22_${msgNode.id}_txt`,
      type: 'text',
      parent_id: cntId,
      data: { content: 'Thông báo', allowed_mentions: [] },
    });
  }

  if (firstEmbed?.image?.url) {
    v2Components.push(
      { id: `comp_v22_${msgNode.id}_img_sep`, type: 'separator', parent_id: cntId, data: { spacing: 'SMALL', divider: 'true' } },
      {
        id: `comp_v22_${msgNode.id}_gal`,
        type: 'media_gallery',
        parent_id: cntId,
        data: { items: [{ url: String(firstEmbed.image.url), description: '', spoiler: false }] },
      },
    );
  }

  const attachedChildren = (outEdges.get(msgNode.id) || [])
    .filter((e) => e.sourceHandle === 'components_source' || ['advMessageButton', 'advMessageSelectMenu'].includes(nodes.get(e.target)?.type))
    .map((e) => nodes.get(e.target))
    .filter(Boolean);

  if (attachedChildren.length > 0) {
    const rowsMap = new Map();
    for (const child of attachedChildren) {
      const rowKey = String(child.data?.data?.row || '1');
      if (!rowsMap.has(rowKey)) rowsMap.set(rowKey, []);
      rowsMap.get(rowKey).push(child);
    }
    const sortedRowKeys = [...rowsMap.keys()].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
    sortedRowKeys.forEach((rowKey, rowIdx) => {
      const rowItems = rowsMap.get(rowKey).sort((a, b) => Number(a.data?.data?.weight || 0) - Number(b.data?.data?.weight || 0));
      const rowId = `comp_v22_${msgNode.id}_row${rowIdx}`;
      v2Components.push({ id: rowId, type: 'action_row', parent_id: null, data: { components: [] } });
      for (const child of rowItems) {
        if (child.type === 'advMessageButton') {
          const compId = child.data?.data?.v2ComponentId || `comp_v22_${child.id}_btn`;
          child.data.data = { ...(child.data.data || {}), type: 'button', v2ComponentId: compId, validated: true };
          child.data.node_options = {
            ...(child.data.node_options || {}),
            title: 'Button',
            description: 'ComponentsV2 button',
            v2ComponentId: compId,
            v2ParentId: rowId,
          };
          v2Components.push({
            id: compId,
            type: 'button',
            parent_id: rowId,
            data: {
              node_options: cloneJson(child.data.node_options),
              data: cloneJson(child.data.data),
              __selected: false,
            },
          });
        } else if (child.type === 'advMessageSelectMenu') {
          const compId = child.data?.data?.v2ComponentId || `comp_v22_${child.id}_sel`;
          child.data.data = { ...(child.data.data || {}), v2ComponentId: compId, validated: true };
          child.data.node_options = {
            ...(child.data.node_options || {}),
            title: 'Select Menu',
            description: 'ComponentsV2 select_menu',
            v2ComponentId: compId,
            v2ParentId: rowId,
          };
          v2Components.push({
            id: compId,
            type: 'select_menu',
            parent_id: rowId,
            data: {
              node_options: cloneJson(child.data.node_options),
              data: cloneJson(child.data.data),
              __selected: false,
            },
          });
        }
      }
    });
  }

  d.useComponentsV2 = true;
  d.message = { content: '', embeds: [] };
  d.components = [];
  d.componentsV2Data = { version: 2, components: v2Components };
  d.target = { editId: anchorId };
  d.action_id = anchorId;
  delete d.editId;
}

  // Rebind downstream initial non-ephemeral reply messages to edit ackNode (converting V1->V2 when /dungeon uses V2)
  let reboundCount = 0;
  for (const m of downstreamMsgs) {
    const d = m.data?.data;
    if (!d) continue;
    if (d.type === 'advanced_message' && d.target?.reply === true && !d.ephemeral) {
      if (usesV2 && !d.useComponentsV2) {
        convertV1ReplyMessageToV2(m, anchorId, outEdges, nodes);
        reboundCount += 1;
      } else if (Boolean(d.useComponentsV2) === Boolean(usesV2)) {
        d.target = { editId: anchorId };
        d.action_id = anchorId;
        delete d.editId;
        reboundCount += 1;
      }
    }
  }

  const firstEdgeIdx = cloned.findIndex((el) => Boolean(el?.source && el?.target));
  const insertAt = firstEdgeIdx === -1 ? cloned.length : firstEdgeIdx;
  cloned.splice(insertAt, 0, ackNode);
  cloned.push(ackToApiEdge);

  return {
    elements: cloned,
    changed: true,
    needsManualReview: false,
    ackNodeId,
    anchorId,
    reboundCount,
  };
}

/**
 * Orchestrates all 4 transformations safely on a deep-cloned React Flow graph array.
 */
export function transformCommandTreeForSpeedSweep(name, elements = [], kind = 'slash') {
  let current = cloneJson(Array.isArray(elements) ? elements : []);
  const changes = [];
  const normName = String(name || '').trim().toLowerCase().replace(/^\//, '');
  const isCommand = kind === 'slash' || kind === 'custom';

  const renderRes = rewriteRenderUrlsDeep(current);
  current = renderRes.value;
  if (renderRes.replacedCount > 0) {
    changes.push({ type: 'rewrite_render_urls', count: renderRes.replacedCount });
  }

  if (isCommand && (normName === 'profile' || normName === 'rank')) {
    const cacheRes = transformProfileRankCacheUrl(current);
    if (cacheRes.changed) {
      current = cacheRes.elements;
      changes.push({ type: 'strip_profile_rank_cache_buster', count: cacheRes.strippedCount });
    }
  }

  if (isCommand && normName === 'battle') {
    const battleRes = optimizeBattleGraphWaitActions(current);
    if (battleRes.changed) {
      current = battleRes.elements;
      changes.push({
        type: 'optimize_battle_waits',
        removedNodes: battleRes.removedNodeIds.length,
        removedEdges: battleRes.removedEdgeIds.length,
        removedNodeIds: battleRes.removedNodeIds,
      });
    }
  }

  if (isCommand && normName === 'dungeon') {
    const dgRes = ensureDungeonImmediateAck(current);
    if (dgRes.changed) {
      current = dgRes.elements;
      changes.push({
        type: 'ensure_dungeon_ack',
        ackNodeId: dgRes.ackNodeId,
        anchorId: dgRes.anchorId,
        reboundCount: dgRes.reboundCount,
        needsManualReview: Boolean(dgRes.needsManualReview),
      });
    } else if (dgRes.needsManualReview) {
      changes.push({ type: 'dungeon_ack_needs_manual_review', needsManualReview: true });
    }
  }

  const changed = changes.some((c) => c.type !== 'dungeon_ack_needs_manual_review');
  return { elements: current, changed, changes };
}

// ============================================================================
// Edge CDP Helpers (Strict 20s timeout on every HTTP & WebSocket operation)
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

export async function cdpEval20s(expr, timeoutMs = CDP_TIMEOUT_MS) {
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

async function saveItemViaBuilderUI({ kind, index, name, groupId, elements }) {
  const payloadJson = JSON.stringify({ kind, index, name, groupId, elements });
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
    const list = cfg.kind === 'event'
      ? (st0.data.bot.commands.custom_events?.events || [])
      : cfg.kind === 'custom'
        ? (st0.data.bot.commands.custom_commands?.commands || [])
        : (st0.data.bot.commands.slash?.commands || []);

    let targetIdx = cfg.index;
    if (Array.isArray(list)) {
      const found = list.findIndex(x => x && (x.name === cfg.name || x.title === cfg.name));
      if (found >= 0) targetIdx = found;
    } else if (list && typeof list === 'object') {
      const foundEntry = Object.entries(list).find(([, x]) => x && (x.name === cfg.name || x.title === cfg.name));
      if (foundEntry) {
        const [k] = foundEntry;
        targetIdx = Number.isNaN(Number(k)) ? k : Number(k);
      }
    }

    const modeCfg = cfg.kind === 'event'
      ? { mode: 'event', components: { Guild: true, Channel: true, User: true, Member: true, Message: true } }
      : cfg.kind === 'custom'
        ? { mode: 'custom', components: { Guild: true, Channel: true, User: true, Member: true, Message: true } }
        : { mode: 'command', components: { Guild: true, Channel: true, User: true, Member: true, Interaction: true } };

    cb.props.setBuilderMode(modeCfg);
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

    if (!canSave || (probText && /Problems\s+[1-9]/.test(probText))) {
      if (probBtn && /Problems\s+[1-9]/.test(probText)) probBtn.click();
      await new Promise(r => setTimeout(r, 200));
      const stBad = store.getState();
      const invalidNodes = (stBad.builder.elements || [])
        .filter(e => e.data?.data && e.data.data.validated === false)
        .map(e => ({ id: e.id, type: e.data.data.type }));
      return { ok: false, blocked: true, canSave, probText, invalidNodes, name: cfg.name, kind: cfg.kind };
    }

    const beforeSave = store.getState().data.bot.last_save;
    const saveBtnRe = cfg.kind === 'event' ? /^Save Event$/i : /^Save (Command|Custom Command)$/i;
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
      return { ok: false, error: 'Save button not found', kind: cfg.kind, name: cfg.name, canSave, probText };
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

    for (let i = 0; i < 120; i++) {
      await new Promise(r => setTimeout(r, 250));
      const errToast = findSaveErrorToast();
      if (errToast) {
        return {
          ok: false,
          saveFailed: true,
          toastText: errToast,
          kind: cfg.kind,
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
        return {
          ok: true,
          kind: cfg.kind,
          name: cfg.name,
          probText,
          canSave,
          builderSaveRequired: stDone.builder.builderSaveRequired ?? stDone.builder.saveRequired ?? false,
          beforeSave,
          afterSave: stDone.data.bot.last_save,
        };
      }
    }

    const stEnd = store.getState();
    return {
      ok: false,
      timeout: true,
      kind: cfg.kind,
      name: cfg.name,
      probText,
      canSave,
      beforeSave,
      afterSave: stEnd.data.bot.last_save,
      builderSaveRequired: stEnd.builder.builderSaveRequired ?? stEnd.builder.saveRequired ?? null,
    };
  };

  const expr = `(${browserFn.toString()})(${JSON.stringify(payloadJson)})`;
  return cdpEval20s(expr, CDP_SAVE_TIMEOUT_MS);
}

function auditDecompressedTrees(inventory) {
  const allItems = [...inventory.slash, ...inventory.custom, ...inventory.event];
  const remainingRenderUrls = [];
  const invalidPatterns = [];

  for (const item of allItems) {
    const rawJson = LZString.decompressFromBase64(item.compressed_tree);
    if (!rawJson) {
      invalidPatterns.push({ kind: item.kind, name: item.name, error: 'Failed to decompress compressed_tree' });
      continue;
    }
    if (/https?:\/\/[^"'\s]*onrender\.com|sumi-profile-backend\.onrender\.com/i.test(rawJson)) {
      remainingRenderUrls.push({ kind: item.kind, name: item.name });
    }
    let els;
    try {
      els = JSON.parse(rawJson);
    } catch (err) {
      invalidPatterns.push({ kind: item.kind, name: item.name, error: `Invalid JSON: ${err.message}` });
      continue;
    }
    for (const el of els) {
      const dt = el?.data?.data;
      if (el?.type === 'conditionChild' && (dt?.type === 'matches_pattern' || dt?.type === 'not_matches_pattern')) {
        const errs = validateRegexSafety(dt.comparison_value);
        if (errs.length) {
          invalidPatterns.push({ kind: item.kind, name: item.name, nodeId: el.id, errs });
        }
      }
      if (el?.type === 'action' && dt?.type === 'string_manipulation' && dt.operation?.type === 'regexReplace') {
        try {
          new RegExp(String(dt.operation.search || '').trim(), dt.operation.flags || 'g');
        } catch (err) {
          invalidPatterns.push({ kind: item.kind, name: item.name, nodeId: el.id, errs: [err.message] });
        }
      }
    }
  }

  return {
    totalAudited: allItems.length,
    remainingRenderUrlCount: remainingRenderUrls.length,
    remainingRenderUrls,
    invalidPatternCount: invalidPatterns.length,
    invalidPatterns,
    ok: remainingRenderUrls.length === 0 && invalidPatterns.length === 0,
  };
}

function parseOnlyFilter(argv) {
  const onlyArg = argv.find((a) => a.startsWith('--only='));
  if (!onlyArg) return null;
  const parts = onlyArg
    .slice('--only='.length)
    .split(',')
    .map((s) => s.trim().toLowerCase().replace(/^\//, ''))
    .filter(Boolean);
  return parts.length > 0 ? new Set(parts) : null;
}

function matchesOnlyFilter(item, onlySet) {
  if (!onlySet) return true;
  const nm = String(item.name || '').trim().toLowerCase().replace(/^\//, '');
  const prefixed = `${item.kind}:${nm}`;
  return (
    onlySet.has(nm) ||
    onlySet.has(prefixed) ||
    (item.int_id && onlySet.has(String(item.int_id).toLowerCase())) ||
    (item.id && onlySet.has(String(item.id).toLowerCase()))
  );
}

async function main() {
  const apply = process.argv.includes('--apply');
  const dryRun = process.argv.includes('--dry-run') || !apply;
  const onlySet = parseOnlyFilter(process.argv);

  const inventory = await scanBotGhostInventory();
  const backupPath = path.resolve(process.cwd(), BACKUP_REL_PATH);
  if (!fs.existsSync(backupPath) || process.argv.includes('--refresh-backup')) {
    fs.mkdirSync(path.dirname(backupPath), { recursive: true });
    fs.writeFileSync(backupPath, JSON.stringify(inventory, null, 2), 'utf8');
  }

  const allItems = [...inventory.slash, ...inventory.custom, ...inventory.event];
  const matchedItems = allItems.filter((item) => matchesOnlyFilter(item, onlySet));

  const planned = [];
  for (const item of matchedItems) {
    const rawJson = LZString.decompressFromBase64(item.compressed_tree);
    if (!rawJson) {
      throw new Error(`Failed to LZ-decompress ${item.kind}:${item.name}`);
    }
    const origElements = JSON.parse(rawJson);
    const res = transformCommandTreeForSpeedSweep(item.name, origElements, item.kind);

    if (res.changed) {
      const serialized = JSON.stringify(res.elements);
      if (/https?:\/\/[^"'\s]*onrender\.com|sumi-profile-backend\.onrender\.com/i.test(serialized)) {
        throw new Error(`Post-transform ${item.kind}:${item.name} still contains onrender.com URL`);
      }
      const graphErrs = validateGraph(res.elements);
      if (graphErrs.length > 0) {
        throw new Error(`Offline validateGraph failed for ${item.kind}:${item.name}: ${graphErrs.join('; ')}`);
      }
    }

    planned.push({
      kind: item.kind,
      index: item.index,
      name: item.name,
      groupId: item.groupId,
      changed: res.changed,
      changes: res.changes,
      beforeCount: origElements.length,
      afterCount: res.elements.length,
      nextElements: res.elements,
    });
  }

  const changedItems = planned.filter((p) => p.changed);

  if (dryRun) {
    const summary = {
      mode: 'dry-run',
      backupPath,
      totalScanned: allItems.length,
      totalMatched: matchedItems.length,
      changedCount: changedItems.length,
      items: planned.map(({ nextElements, ...rest }) => rest),
    };
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  await ensureBuilderMounted20s();
  const savedResults = [];
  for (const item of changedItems) {
    await ensureBuilderMounted20s();
    const saveRes = await saveItemViaBuilderUI({
      kind: item.kind,
      index: item.index,
      name: item.name,
      groupId: item.groupId,
      elements: item.nextElements,
    });
    savedResults.push(saveRes);
    if (!saveRes?.ok) {
      console.error(JSON.stringify({ mode: 'apply', error: 'Save failed', saveRes }, null, 2));
      process.exit(1);
    }
  }

  const postInventory = await scanBotGhostInventory();
  const audit = auditDecompressedTrees(postInventory);
  const summary = {
    mode: 'apply',
    backupPath,
    totalScanned: allItems.length,
    totalMatched: matchedItems.length,
    changedCount: changedItems.length,
    savedResults,
    audit,
  };
  console.log(JSON.stringify(summary, null, 2));
  if (!audit.ok) {
    process.exit(1);
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  main().catch((err) => {
    console.error('[deploy_v2_2_speed_sweep ERROR]', err);
    process.exit(1);
  });
}
