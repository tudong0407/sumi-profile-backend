/**
 * scripts/deploy_v2_3_track4_botghost.mjs
 *
 * Ver 2.3 Track 4 BotGhost Deployer & Offline Validator for /inv & /nhiemvu:
 *  - Fixes /inv `Bộ 1` / `Bộ 2` / `Bộ 3` button weights (`3`, `2`, `1` so left->right renders [Bộ 1] [Bộ 2] [Bộ 3]).
 *  - Adds `[Tháo Đội Hình]` (`SECONDARY`, POST https://api.thodong.com/api/team-tower/clear)
 *    buttons across /nhiemvu Team Tower hubs converging into 1 shared api_action & reply pipeline (/nhiemvu ack_gate sits at command entry).
 *
 * Usage:
 *   node scripts/deploy_v2_3_track4_botghost.mjs --offline-dry-run
 *   node scripts/deploy_v2_3_track4_botghost.mjs --dry-run
 *   node scripts/deploy_v2_3_track4_botghost.mjs --apply
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';
import {
  GA_GROUP_ID,
  AUTHOR_ONLY_WARN_MSG,
  cdpEval,
  validateGraph,
  validateRegexSafety,
} from './ga_builder_lib.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const CDP_TIMEOUT_MS = 22000;
const CDP_PROBE_TIMEOUT_MS = 2500;
const BACKUP_REL_PATH = 'tmp/botghost_v2_2B_pre_apply_backup.json';
const TRACK4_BACKUP_REL_PATH = 'tmp/botghost_v2_3_track4_pre_apply_backup.json';

const ARGS = process.argv.slice(2);
const DO_APPLY = ARGS.includes('--apply');
const OFFLINE_DRY_RUN = ARGS.includes('--offline-dry-run');
const DRY_RUN = !DO_APPLY;

const EMOJI_SHIELD_DEF = {
  id: '1573412323543224361',
  name: 'su_shield_def',
  animated: false,
};

function cloneJson(x) {
  return JSON.parse(JSON.stringify(x));
}

function isEdgeCdpOnline(timeoutMs = CDP_PROBE_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const req = http.get('http://127.0.0.1:9222/json/list', (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const tabs = JSON.parse(data);
          const hasBg = Array.isArray(tabs) && tabs.some((t) => t?.type === 'page' && String(t?.url || '').includes('botghost.com'));
          resolve(hasBg);
        } catch {
          resolve(false);
        }
      });
    });
    req.on('error', () => resolve(false));
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(false);
    });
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

  const check = await cdpEval(probeExpr, CDP_TIMEOUT_MS);
  if (check?.hasStore && check?.hasCb) return check;

  await cdpEval(`(async () => {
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
  const after = await cdpEval(probeExpr, CDP_TIMEOUT_MS);
  if (!after?.hasStore || !after?.hasCb) {
    throw new Error(`CommandBuilder not mounted on BotGhost tab: ${JSON.stringify(after)}`);
  }
  return after;
}

async function scanBotGhostInventory() {
  const raw = await cdpEval(`(() => {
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

export function assertStrictBotGhostGraph(elements, label) {
  const els = Array.isArray(elements) ? elements : (elements?.elements || []);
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
    const counts = new Map();
    for (const n of apiNames) counts.set(n, (counts.get(n) || 0) + 1);
    const dups = [...counts.entries()].filter(([, c]) => c > 1).map(([k]) => k);
    throw new Error(`[${label}] Duplicate api_action name(s): ${dups.join(', ')}`);
  }

  for (const el of els) {
    if (el.type === 'action' && el.data?.data?.type === 'advanced_message' && el.data.data.useComponentsV2 && el.data.data.componentsV2Data) {
      const cLen = (el.data.data.componentsV2Data.components || []).length;
      if (cLen > 40) throw new Error(`[${label}] Node ${el.id} exceeds 40 ComponentsV2 (${cLen})`);
    }
    if (el.type === 'conditionChild') {
      const cd = el.data?.data;
      if (cd && (cd.type === 'matches_pattern' || cd.type === 'not_matches_pattern')) {
        const val = String(cd.comparison_value || '');
        if (val.length > 500) {
          throw new Error(`[${label}] Regex exceeds 500 chars on ${el.id}`);
        }
        if (/\{[0-9,]+\}/.test(val)) {
          throw new Error(`[${label}] Forbidden {m,n} brace quantifier in regex on ${el.id}`);
        }
        const rErrs = validateRegexSafety(val);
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

/**
 * Fix `/inv` Bộ 1 / Bộ 2 / Bộ 3 button weights -> 3 / 2 / 1 so Discord renders [Bộ 1] [Bộ 2] [Bộ 3] left-to-right.
 */
export function patchInvLoadoutButtonWeights(rawElements) {
  const els = cloneJson(rawElements);
  let patchedCount = 0;
  for (const el of els) {
    if (el?.type !== 'advMessageButton' || el?.data?.data?.type !== 'button') continue;
    const idStr = String(el.id || '');
    const labelStr = String(el.data.data.label || '').trim();
    const idMatch = idStr.match(/_to_s([123])$/i);
    const labelMatch = labelStr.match(/^Bộ\s*([123])$/i);
    const slotNum = Number(idMatch?.[1] || labelMatch?.[1] || 0);
    if (![1, 2, 3].includes(slotNum)) continue;

    const targetWeight = slotNum === 1 ? '3' : (slotNum === 2 ? '2' : '1');
    el.data.data.weight = targetWeight;
    patchedCount += 1;
  }
  return { elements: els, patchedCount };
}

function makeStepEdge(source, target, sourceHandle = 'components_source') {
  return {
    source,
    sourceHandle,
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

/**
 * Add `[Tháo Đội Hình]` (`POST https://api.thodong.com/api/team-tower/clear`) on all /nhiemvu Team Tower hubs,
 * converging all buttons into 1 shared `tt_clear_api` -> `cmp_ttclear_ok` -> `tt_clear_msg` / `msg_ttclear_err` pipeline.
 * Idempotent: skips hubs that already contain a clear button (`btn_ttclear_*` or label `Tháo Đội Hình`).
 */
export function patchNhiemvuTeamTowerClearButtons(rawElements) {
  const els = cloneJson(rawElements);
  const byId = new Map(els.map((e) => [e.id, e]));
  const existingEdgeIds = new Set(
    els.filter((e) => e.source && e.target && e.id).map((e) => e.id),
  );

  const SHARED_API_ID = 'tt_clear_api';
  const SHARED_API_VAR = 'tt_clear_res';
  const SHARED_CMP_ID = 'cmp_ttclear_ok';
  const SHARED_CMP_YES_ID = 'cmp_ttclear_ok_yes';
  const SHARED_CMP_NO_ID = 'cmp_ttclear_ok_no';
  const SHARED_OK_MSG_ID = 'tt_clear_msg';
  const SHARED_ERR_MSG_ID = 'msg_ttclear_err';

  const sampleApi = els.find((e) => e.id === 'api_ttauto_1')
    || els.find((e) => e.type === 'action' && e.data?.data?.type === 'api_action');
  const sampleMsg = els.find((e) => e.id === 'msg_ttauto_1')
    || els.find((e) => e.type === 'action' && e.data?.data?.type === 'advanced_message' && !e.data.data.useComponentsV2);
  const sampleErrMsg = els.find((e) => e.id === 'msg_ttauto_1_err');
  const sampleCmp = els.find((e) => e.id === 'cmp_ttauto_1_ok')
    || els.find((e) => e.type === 'condition' && e.data?.data?.condition_type === 'comparison');
  const sampleCmpYes = els.find((e) => e.id === 'cmp_ttauto_1_ok_yes');
  const sampleCmpNo = els.find((e) => e.id === 'cmp_ttauto_1_ok_no');
  const sampleBtn = els.find((e) => e.id === 'btn_ttauto_1')
    || els.find((e) => e.type === 'advMessageButton');

  const apiNodeOpts = cloneJson(sampleApi?.data?.node_options || {
    title: 'Send an API Request',
    description: 'Send an API Request',
    isActionBlock: false,
  });
  const msgNodeOpts = cloneJson(sampleMsg?.data?.node_options || {
    title: 'Send or Edit a Message',
    description: 'Send or edit a message',
    isActionBlock: false,
  });
  const cmpNodeOpts = cloneJson(sampleCmp?.data?.node_options || {
    title: 'Comparison Condition',
    description: 'Compare two values',
    isActionBlock: false,
  });
  const btnNodeOpts = cloneJson(sampleBtn?.data?.node_options || {
    title: 'Add a Button',
    description: 'Add a button to the message',
    isActionBlock: false,
  });

  // Target all Team Tower hub messages rendering `{*.response.banner_image_url}` (excluding clear reply nodes)
  const hubMessages = els.filter(
    (e) =>
      e.type === 'action'
      && e.data?.data?.type === 'advanced_message'
      && e.id !== SHARED_OK_MSG_ID
      && e.id !== SHARED_ERR_MSG_ID
      && !String(e.id || '').startsWith('msg_ttclear_')
      && JSON.stringify(e.data.data).includes('banner_image_url'),
  );

  const pushNodeIfMissing = (node) => {
    if (!byId.has(node.id)) {
      els.push(node);
      byId.set(node.id, node);
    }
  };
  const pushEdgeIfMissing = (edge) => {
    if (!existingEdgeIds.has(edge.id)) {
      els.push(edge);
      existingEdgeIds.add(edge.id);
    }
  };

  let addedHubsCount = 0;
  let clearIdx = 0;
  let sharedPipelineReady = byId.has(SHARED_API_ID);

  const ensureSharedPipeline = (anchorHub) => {
    if (sharedPipelineReady) return;
    const baseX = Number(anchorHub?.position?.x || 0) + 640;
    const baseY = Number(anchorHub?.position?.y || 0) + 220;

    const existingApiNames = new Set(
      els
        .filter((e) => e.type === 'action' && e.data?.data?.type === 'api_action')
        .map((e) => e.data.data.name)
        .filter(Boolean),
    );
    if (existingApiNames.has(SHARED_API_VAR) && !byId.has(SHARED_API_ID)) {
      throw new Error(`Shared api_action variable name "${SHARED_API_VAR}" already in use on another node`);
    }

    const apiNode = {
      id: SHARED_API_ID,
      type: 'action',
      position: { x: baseX, y: baseY },
      width: sampleApi?.width || 567,
      height: sampleApi?.height || 109,
      data: {
        node_options: cloneJson(apiNodeOpts),
        data: {
          type: 'api_action',
          validated: true,
          linked: true,
          name: SHARED_API_VAR,
          ephemeral: false,
          request_options: {
            method: 'POST',
            url: 'https://api.thodong.com/api/team-tower/clear',
            headers: [
              { key: 'Content-Type', value: 'application/json' },
              { key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' },
            ],
            params: [],
            body: [],
            rawBody: '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}',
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

    const cmpNode = {
      id: SHARED_CMP_ID,
      type: 'condition',
      position: { x: baseX, y: baseY + 150 },
      width: sampleCmp?.width || 347,
      height: sampleCmp?.height || 109,
      data: {
        node_options: cloneJson(cmpNodeOpts),
        data: {
          type: 'condition',
          condition_type: 'comparison',
          multiple: false,
          validated: true,
          linked: true,
          base_value: `{${SHARED_API_VAR}.response.success}`,
          target: { self: true },
        },
      },
    };

    const cmpYesNode = {
      id: SHARED_CMP_YES_ID,
      type: 'conditionChild',
      position: { x: baseX - 180, y: baseY + 300 },
      width: sampleCmpYes?.width || 370,
      height: sampleCmpYes?.height || 91,
      data: {
        node_options: cloneJson(sampleCmpYes?.data?.node_options || { type: 'comparison' }),
        data: {
          validated: true,
          type: 'equal_to',
          comparison_value: 'true',
          ignoreCase: true,
          option: '',
          not: false,
        },
      },
    };

    const cmpNoNode = {
      id: SHARED_CMP_NO_ID,
      type: 'conditionChild',
      position: { x: baseX + 180, y: baseY + 300 },
      width: sampleCmpNo?.width || 260,
      height: sampleCmpNo?.height || 91,
      data: {
        node_options: cloneJson(sampleCmpNo?.data?.node_options || { type: 'comparison' }),
        data: {
          validated: true,
          type: 'else',
        },
      },
    };

    const okMsgNode = {
      id: SHARED_OK_MSG_ID,
      type: 'action',
      position: { x: baseX - 200, y: baseY + 440 },
      width: sampleMsg?.width || 430,
      height: sampleMsg?.height || 109,
      data: {
        node_options: cloneJson(msgNodeOpts),
        data: {
          type: 'advanced_message',
          validated: true,
          linked: true,
          messageType: 'advanced',
          useComponentsV2: false,
          target: { reply: true },
          success_handles: false,
          ephemeral: false,
          message: {
            content: '',
            embeds: [
              {
                title: `{${SHARED_API_VAR}.response.title}`,
                description: `{${SHARED_API_VAR}.response.description}`,
                color: '#10b981',
                url: '',
                thumbnail: { url: '' },
                image: { url: `{${SHARED_API_VAR}.response.banner_image_url}` },
                footer: { text: '', icon_url: '' },
              },
            ],
          },
          components: [],
          componentsV2Data: null,
          reactions: '',
        },
      },
    };

    const errMsgNode = {
      id: SHARED_ERR_MSG_ID,
      type: 'action',
      position: { x: baseX + 200, y: baseY + 440 },
      width: sampleErrMsg?.width || 430,
      height: sampleErrMsg?.height || 109,
      data: {
        node_options: cloneJson(sampleErrMsg?.data?.node_options || msgNodeOpts),
        data: {
          type: 'advanced_message',
          validated: true,
          linked: true,
          messageType: 'basic',
          useComponentsV2: false,
          target: { reply: true },
          success_handles: false,
          ephemeral: true,
          message: {
            content: '',
            embeds: [
              {
                title: `{${SHARED_API_VAR}.response.title}`,
                description: `{${SHARED_API_VAR}.response.description}`,
                color: '#ef4444',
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
      },
    };

    for (const node of [apiNode, cmpNode, cmpYesNode, cmpNoNode, okMsgNode, errMsgNode]) {
      pushNodeIfMissing(node);
    }
    for (const edge of [
      makeCustomEdge(SHARED_API_ID, SHARED_CMP_ID),
      makeStepEdge(SHARED_CMP_ID, SHARED_CMP_YES_ID, null),
      makeStepEdge(SHARED_CMP_ID, SHARED_CMP_NO_ID, null),
      makeCustomEdge(SHARED_CMP_YES_ID, SHARED_OK_MSG_ID),
      makeCustomEdge(SHARED_CMP_NO_ID, SHARED_ERR_MSG_ID),
    ]) {
      pushEdgeIfMissing(edge);
    }
    sharedPipelineReady = true;
  };

  for (const hub of hubMessages) {
    const childBtnIds = els
      .filter((e) => e.source === hub.id && e.sourceHandle === 'components_source')
      .map((e) => e.target);
    const childBtns = childBtnIds.map((id) => byId.get(id)).filter(Boolean);

    const alreadyHasClear = childBtns.some(
      (b) => String(b.id || '').startsWith('btn_ttclear_') || /Tháo Đội Hình/i.test(String(b.data?.data?.label || '')),
    );
    if (alreadyHasClear) continue;

    ensureSharedPipeline(hub);

    clearIdx += 1;
    let suffix = String(clearIdx);
    while (byId.has(`btn_ttclear_${suffix}`)) {
      clearIdx += 1;
      suffix = String(clearIdx);
    }

    const row1Btns = childBtns.filter((b) => String(b.data?.data?.row || '1') === '1');
    const row2Btns = childBtns.filter((b) => String(b.data?.data?.row || '1') === '2');
    const placeOnRow2 = row1Btns.length >= 4;
    const btnRow = placeOnRow2 ? '2' : '1';
    const btnWeight = String((placeOnRow2 ? row2Btns.length : row1Btns.length) + 1);

    const baseX = Number(hub.position?.x || 0) + 280;
    const baseY = Number(hub.position?.y || 0) + 180;
    const btnId = `btn_ttclear_${suffix}`;

    const btnNode = {
      id: btnId,
      type: 'advMessageButton',
      position: { x: baseX, y: baseY },
      width: sampleBtn?.width || 240,
      height: sampleBtn?.height || 90,
      data: {
        node_options: cloneJson(btnNodeOpts),
        data: {
          type: 'button',
          style: 'SECONDARY',
          orderComponent: true,
          weight: btnWeight,
          row: btnRow,
          showReplies: 'hide',
          validated: true,
          label: 'Tháo Đội Hình',
          emoji: { ...EMOJI_SHIELD_DEF },
          emoji_id: EMOJI_SHIELD_DEF.id,
          who_can_press: 'user',
          who_can_press_message: AUTHOR_ONLY_WARN_MSG,
        },
      },
    };

    pushNodeIfMissing(btnNode);
    pushEdgeIfMissing(makeStepEdge(hub.id, btnId, 'components_source'));
    pushEdgeIfMissing(makeCustomEdge(btnId, SHARED_API_ID));
    addedHubsCount += 1;
  }

  return {
    elements: els,
    hubMessagesFound: hubMessages.length,
    addedHubsCount,
  };
}

export function buildPatchedTrack4FromInventory(inventory) {
  const invEntry = (inventory?.slash || []).find((c) => c?.name === 'inv');
  const nvEntry = (inventory?.slash || []).find((c) => c?.name === 'nhiemvu');
  if (!invEntry?.compressed_tree) throw new Error('Missing /inv command in BotGhost inventory');
  if (!nvEntry?.compressed_tree) throw new Error('Missing /nhiemvu command in BotGhost inventory');

  const rawInvEls = JSON.parse(LZString.decompressFromBase64(invEntry.compressed_tree));
  const rawNvEls = JSON.parse(LZString.decompressFromBase64(nvEntry.compressed_tree));

  const invRes = patchInvLoadoutButtonWeights(rawInvEls);
  const nvRes = patchNhiemvuTeamTowerClearButtons(rawNvEls);

  const invCheck = assertStrictBotGhostGraph(invRes.elements, '/inv');
  const nvCheck = assertStrictBotGhostGraph(nvRes.elements, '/nhiemvu');

  return {
    inv: {
      meta: invEntry,
      elements: invCheck.els,
      compressed: invCheck.comp,
      patchedWeightsCount: invRes.patchedCount,
    },
    nhiemvu: {
      meta: nvEntry,
      elements: nvCheck.els,
      compressed: nvCheck.comp,
      hubMessagesFound: nvRes.hubMessagesFound,
      addedHubsCount: nvRes.addedHubsCount,
    },
  };
}

async function deployCommandViaHardenedCDP({ groupId = GA_GROUP_ID, name, elements }) {
  const payloadJson = JSON.stringify({ kind: 'slash', name, groupId, elements });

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
      const found = listInit.findIndex((x) => x && x.name === cfg.name);
      targetIdx = found >= 0 ? found : null;
    } else if (listInit && typeof listInit === 'object') {
      const foundEntry = Object.entries(listInit).find(([, x]) => x && x.name === cfg.name);
      if (foundEntry) {
        const [k] = foundEntry;
        targetIdx = Number.isNaN(Number(k)) ? k : Number(k);
      }
    }
    if (targetIdx === null) return { ok: false, error: `Command /${cfg.name} not found in Redux` };

    cb.props.setBuilderMode({
      mode: 'command',
      components: { Guild: true, Channel: true, User: true, Member: true, Interaction: true },
    });
    cb.props.setBuilderIndex(targetIdx);
    store.dispatch({ type: 'SET_GROUP_ID', payload: cfg.groupId ?? null });
    cb.props.setSelected(null);
    cb.props.setElements(cfg.elements);
    await new Promise((r) => setTimeout(r, 350));

    const fitBtn = document.querySelector('.react-flow__controls-fitview');
    if (fitBtn) fitBtn.click();
    await new Promise((r) => setTimeout(r, 150));

    const firstTestNode = cfg.elements.find((e) => e.type === 'action' || e.type === 'condition');
    if (firstTestNode) {
      cb.props.setSelected(String(firstTestNode.id));
      await new Promise((r) => setTimeout(r, 100));
      cb.props.setSelected(null);
      await new Promise((r) => setTimeout(r, 100));
    }

    const probBtn = [...document.querySelectorAll('button')].find((b) => /Problems|No problems/i.test(b.innerText || ''));
    const probText = probBtn ? probBtn.innerText.trim().replace(/\s+/g, ' ') : null;
    const canSave = cb.validateSave();

    if (!canSave || !probText || !/No problems/i.test(probText) || /Problems\s+[1-9]/.test(probText)) {
      return { ok: false, blocked: true, canSave, probText };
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
      const errToast = findSaveErrorToast();
      if (errToast) {
        return { ok: false, saveFailed: true, toastText: errToast, name: cfg.name, probText, canSave };
      }
      const st = store.getState();
      if (st.data.bot.last_save !== beforeSave) {
        let saveRequired = st.builder.builderSaveRequired ?? st.builder.saveRequired ?? false;
        for (let settle = 0; settle < 8 && saveRequired !== false; settle++) {
          await new Promise((r) => setTimeout(r, 250));
          const stSettle = store.getState();
          saveRequired = stSettle.builder.builderSaveRequired ?? stSettle.builder.saveRequired ?? false;
        }
        const stDone = store.getState();
        const postList = stDone.data.bot.commands.slash?.commands || [];
        const saved = Array.isArray(postList)
          ? postList.find((x) => x && x.name === cfg.name)
          : Object.values(postList || {}).find((x) => x && x.name === cfg.name);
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
  const res = await cdpEval(expr, 65000);
  if (!res?.ok) {
    throw new Error(`CDP deploy failed for /${name}: ${JSON.stringify(res)}`);
  }
  if (res.canSave !== true || res.builderSaveRequired !== false || !/No problems/i.test(res.probText || '')) {
    throw new Error(`UI post-save assertion failed for /${name}: ${JSON.stringify(res)}`);
  }
  const decomp = JSON.parse(LZString.decompressFromBase64(res.compressed_tree) || 'null');
  assertStrictBotGhostGraph(decomp, `saved:/${name}`);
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

async function main() {
  let inventory = null;
  let sourceMode = 'offline-backup';

  if (OFFLINE_DRY_RUN) {
    const backupPath = path.join(ROOT, BACKUP_REL_PATH);
    inventory = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    sourceMode = 'offline-dry-run';
  } else if (DO_APPLY) {
    await ensureBuilderMounted20s();
    inventory = await scanBotGhostInventory();
    const bakPath = path.join(ROOT, TRACK4_BACKUP_REL_PATH);
    fs.mkdirSync(path.dirname(bakPath), { recursive: true });
    fs.writeFileSync(bakPath, JSON.stringify(inventory, null, 2), 'utf8');
    sourceMode = 'live-cdp-apply';
  } else {
    // --dry-run: prefer live BotGhost CDP if open, otherwise gracefully validate backup
    const cdpLive = await isEdgeCdpOnline();
    if (cdpLive) {
      await ensureBuilderMounted20s();
      inventory = await scanBotGhostInventory();
      sourceMode = 'live-cdp-dry-run';
    } else {
      const backupPath = path.join(ROOT, BACKUP_REL_PATH);
      inventory = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
      sourceMode = 'dry-run-offline-fallback';
    }
  }

  const patched = buildPatchedTrack4FromInventory(inventory);
  console.log('[v2.3 Track4 BotGhost]', JSON.stringify({
    sourceMode,
    dryRun: DRY_RUN,
    inv: {
      elements: patched.inv.elements.length,
      patchedWeightsCount: patched.inv.patchedWeightsCount,
      compressedKB: Number((patched.inv.compressed.length / 1024).toFixed(1)),
    },
    nhiemvu: {
      elements: patched.nhiemvu.elements.length,
      hubMessagesFound: patched.nhiemvu.hubMessagesFound,
      addedHubsCount: patched.nhiemvu.addedHubsCount,
      compressedKB: Number((patched.nhiemvu.compressed.length / 1024).toFixed(1)),
    },
  }));

  if (DO_APPLY) {
    const invDeploy = await deployCommandViaHardenedCDP({
      groupId: patched.inv.meta.groupId || GA_GROUP_ID,
      name: 'inv',
      elements: patched.inv.elements,
    });
    console.log('[DEPLOY /inv RESULT]', JSON.stringify(invDeploy));

    const nvDeploy = await deployCommandViaHardenedCDP({
      groupId: patched.nhiemvu.meta.groupId || GA_GROUP_ID,
      name: 'nhiemvu',
      elements: patched.nhiemvu.elements,
    });
    console.log('[DEPLOY /nhiemvu RESULT]', JSON.stringify(nvDeploy));
  }
}

const isCli = (() => {
  if (!process.argv[1]) return false;
  const argPath = path.resolve(process.argv[1]);
  return process.platform === 'win32'
    ? argPath.toLowerCase() === __filename.toLowerCase()
    : argPath === __filename;
})();

if (isCli) {
  main().catch((err) => {
    console.error('[deploy_v2_3_track4_botghost ERROR]', err?.message || String(err));
    process.exit(1);
  });
}
