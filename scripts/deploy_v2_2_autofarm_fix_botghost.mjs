/**
 * scripts/deploy_v2_2_autofarm_fix_botghost.mjs
 * Standalone hardened Edge CDP (http://127.0.0.1:9222) deployer for `slash:autofarm` (Ver 2.2 Hotfix):
 *   - Eliminates broken `af_has_param_yes` (`type: "not_equal_to"`) condition branch that prevented
 *     `POST /api/farm/autofarm` from ever running on BotGhost.
 *   - Routes `root -> af_set_api` (`POST https://api.thodong.com/api/farm/autofarm`)
 *     -> `attachUpdateAckBranch` -> `af_set_msg` (`target: { reply: true }`), matching `/use`.
 *
 * Usage:
 *   node scripts/deploy_v2_2_autofarm_fix_botghost.mjs --dry-run
 *   node scripts/deploy_v2_2_autofarm_fix_botghost.mjs --apply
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
  SUMI_BACKEND_BASE,
  validateGraph,
  validateRegexSafety,
  attachUpdateAckBranch,
} from './ga_builder_lib.mjs';

export const CDP_TIMEOUT_MS = 20000;
export const CDP_SAVE_TIMEOUT_MS = 55000;
const CDP_LIST_URL = 'http://127.0.0.1:9222/json/list';
const BACKUP_REL_PATH = 'tmp/botghost_v2_2_autofarm_pre_backup.json';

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
  { title = '', description = '', color = '#10b981', imageUrl = '', footer = '', editId = null, actionId = null, ephemeral = false, target = null },
  pos = { x: 0, y: 0 },
) {
  const data = {
    messageType: 'basic',
    useComponentsV2: false,
    target: editId ? { editId } : (target || { reply: true }),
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

export function buildAutofarmV22Command() {
  const gb = new GraphBuilder();
  const root = gb.rootSlash('autofarm', 'Cấu hình tự động trồng lại hạt giống & trứng sau thu hoạch (/autofarm)', { ephemeral: false });
  gb.errorHandlerWait();
  gb.option('trang_thai', 'string', 'Bật hoặc Tắt tự động trồng lại', {
    required: false,
    choices: ['true', 'false'],
    x: 420,
    y: -40,
  });
  gb.option('hat_giong', 'string', 'Hạt giống Linh Điền mặc định (clear = Xóa lựa chọn / Không gieo ô này)', {
    required: false,
    choices: ['seed_linh_thao', 'seed_tien_thao', 'seed_than_moc', 'clear'],
    x: 420,
    y: 60,
  });
  gb.option('trung', 'string', 'Trứng Linh Các mặc định (clear = Xóa lựa chọn / Không gieo ô này)', {
    required: false,
    choices: ['egg_linh_thu', 'egg_tien_thu', 'egg_than_thu', 'clear'],
    x: 420,
    y: 160,
  });

  const setApi = apiAction(gb, 'af_set_api', 'af_res', 'POST', `${SUMI_BACKEND_BASE}/api/farm/autofarm`, JSON.stringify({
    userId: '{user_id}',
    enabled: '{option_trang_thai}',
    seedId: '{option_hat_giong}',
    eggId: '{option_trung}',
  }), { x: 0, y: 140 });
  const setMsg = embedMsg(gb, 'af_set_msg', {
    title: '{af_res.response.title}',
    description: '{af_res.response.description}',
    color: '#10b981',
    target: { reply: true },
  }, { x: 0, y: 400 });

  gb.link(root, setApi);
  const noAckAs = attachUpdateAckBranch(gb, 'af_s', setApi, 'af_res', { x: 0, y: 260 });
  gb.link(noAckAs, setMsg);

  return { name: 'autofarm', kind: 'slash', groupId: GA_GROUP_ID, enabled: true, elements: gb.elements() };
}

function fetchJsonWithTimeout(url, timeoutMs = CDP_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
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

export function resolveNodeOptionsFromInventory(elements, inventory = {}) {
  const actMap = {
    wait_action: { title: 'Wait before running another action', description: 'Wait before running another action', isActionBlock: true },
    set_unique_variable: { title: 'Set a unique variable', description: 'Set a unique variable', isActionBlock: true },
    advanced_message: { title: 'Send or Edit a Message', description: 'Send or edit a message', isActionBlock: false },
    api_action: { title: 'Send an API Request', description: 'Send an API Request', isActionBlock: true },
    modal: { title: 'Show a Modal', description: 'Show a modal to the user', isActionBlock: false },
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
  let resolvedLiveErr = false;

  for (const item of [...(inventory?.slash || []), ...(inventory?.event || []), ...(inventory?.custom || [])]) {
    const raw = LZString.decompressFromBase64(item.compressed_tree);
    if (!raw) continue;
    let els;
    try { els = JSON.parse(raw); } catch { continue; }
    for (const el of els) {
      if (el.type === 'error' && el.data?.node_options?.title && !resolvedLiveErr) {
        liveErrOpts = el.data.node_options;
        resolvedLiveErr = true;
      }
      if (el.type === 'action' && el.data?.data?.type && el.data?.node_options?.title) {
        const t = el.data.data.type;
        if (!actMap[`${t}:${el.data.node_options.title}`]) {
          actMap[`${t}:${el.data.node_options.title}`] = el.data.node_options;
        }
        if (!actMap[t]) actMap[t] = el.data.node_options;
      }
      if (el.type === 'condition' && el.data?.data?.condition_type && el.data?.node_options?.title) {
        if (!condMap[el.data.data.condition_type]) condMap[el.data.data.condition_type] = el.data.node_options;
      }
      if (el.type === 'option' && el.data?.data?.type && el.data?.node_options?.title) {
        if (!optMap[el.data.data.type]) optMap[el.data.data.type] = el.data.node_options;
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

async function deployAutofarmViaHardenedCDP({ groupId = GA_GROUP_ID, name, elements, inventory }) {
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

    for (let i = 0; i < 120; i++) {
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

async function main() {
  const apply = process.argv.includes('--apply');
  const dryRun = process.argv.includes('--dry-run') || !apply;

  const cmd = buildAutofarmV22Command();
  const { els, comp } = assertStrictBotGhostGraph(cmd, `/${cmd.name}`);
  console.log(`[v2.2 autofarm] Validated ${els.length} elements cleanly (compressed ${(comp.length / 1024).toFixed(1)} KB, dryRun=${dryRun}).`);

  if (!dryRun) {
    await ensureBuilderMounted20s();
    const preInventory = await scanBotGhostInventory();
    const backupPath = path.resolve(process.cwd(), BACKUP_REL_PATH);
    if (!fs.existsSync(backupPath) || process.argv.includes('--refresh-backup')) {
      fs.mkdirSync(path.dirname(backupPath), { recursive: true });
      fs.writeFileSync(backupPath, JSON.stringify(preInventory, null, 2), 'utf8');
      console.log(`[v2.2 autofarm backup] Saved pre-deploy compressed_tree backup to ${backupPath}`);
    }

    const res = await deployAutofarmViaHardenedCDP({
      groupId: cmd.groupId || GA_GROUP_ID,
      name: cmd.name,
      elements: els,
      inventory: preInventory,
    });
    console.log('[DEPLOY /autofarm RESULT]', res);
    if (!res?.ok) process.exit(1);
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  main().catch((err) => {
    console.error('[deploy_v2_2_autofarm_fix_botghost ERROR]', err);
    process.exit(1);
  });
}
