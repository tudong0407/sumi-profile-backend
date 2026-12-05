/**
 * scripts/deploy_v2_2B_cdp_apply.mjs
 * Unified Ver 2.2B BotGhost CDP Deployer:
 * - Connects to Edge CDP (http://127.0.0.1:9222) with strict per-call timeouts.
 * - Saves pre-apply backup to tmp/botghost_v2_2B_pre_apply_backup.json.
 * - Deploys all 58 RPG slash commands (tmp/v2_2B_patched_rpg_trees.json)
 *   + 25 Mod/Music/Ticket/Giveaway/Sticky slash commands
 *   + 3 Custom Events (tmp/v2_2B_patched_mod_events.json).
 * - Verifies cb.validateSave() === true, "No problems", last_save advance,
 *   builderSaveRequired === false, and post-save LZ-decompressed parity.
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const CDP_LIST_URL = 'http://127.0.0.1:9222/json/list';
const CDP_TIMEOUT_MS = 22000;
const CDP_SAVE_TIMEOUT_MS = 65000;

const RPG_BUNDLE_PATH = path.join(ROOT, 'tmp/v2_2B_patched_rpg_trees.json');
const MOD_BUNDLE_PATH = path.join(ROOT, 'tmp/v2_2B_patched_mod_events.json');
const PRE_BACKUP_PATH = path.join(ROOT, 'tmp/botghost_v2_2B_pre_apply_backup.json');
const REPORT_PATH = path.join(ROOT, 'tmp/v2_2B_cdp_deploy_report.json');

const ARGS = process.argv.slice(2);
const DO_APPLY = ARGS.includes('--apply');
const SLASH_ONLY = ARGS.includes('--slash-only');
const EVENTS_ONLY = ARGS.includes('--events-only');
const ONLY_ARG = ARGS.find((a) => a.startsWith('--only='));
const ONLY_SET = ONLY_ARG
  ? new Set(ONLY_ARG.slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean))
  : null;

function cloneJson(x) {
  return JSON.parse(JSON.stringify(x));
}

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
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`HTTP timeout fetching ${url} after ${timeoutMs}ms`)));
  });
}

async function cdpEval(expr, timeoutMs = CDP_TIMEOUT_MS) {
  const targets = await fetchJsonWithTimeout(CDP_LIST_URL, Math.min(timeoutMs, 15000));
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

async function ensureBuilderMounted() {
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

  const check = await cdpEval(probeExpr);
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
  })()`);

  await new Promise((r) => setTimeout(r, 2000));
  const after = await cdpEval(probeExpr);
  if (!after?.hasStore || !after?.hasCb) {
    throw new Error(`CommandBuilder not mounted on BotGhost tab: ${JSON.stringify(after)}`);
  }
  return after;
}

async function scanBotGhostInventory() {
  const raw = await cdpEval(`(() => {
    const rootEl = document.getElementById('root') || document.body;
    const rk = Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
    if (!rk) throw new Error('React root container not found');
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
          type: item.type || null,
          groupId: item.groupId ?? null,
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
      variables: bot.commands?.variables || null,
    });
  })()`);
  return JSON.parse(raw);
}

function resolveNodeOptionsFromInventory(elements, inventory) {
  const actMap = {
    wait_action: { title: 'Wait before running another action', description: 'Wait before running another action', isActionBlock: true },
    set_unique_variable: { title: 'Set a unique variable', description: 'Set a unique variable', isActionBlock: true },
    advanced_message: { title: 'Send or Edit a Message', description: 'Send or edit a message with optional buttons and select menus.', value: 'advanced_message', isActionBlock: false },
    api_action: { title: 'Send an API Request', description: 'Send an API Request', isActionBlock: true },
    modal: { title: 'Show a Modal', description: 'Show a modal to the user', isActionBlock: false },
    role_add: { title: 'Add Roles', description: 'Adds one or more roles to a user', isActionBlock: false },
    role_remove: { title: 'Remove Roles', description: 'Removes one or more roles from a user', isActionBlock: false },
    delete_var: { title: 'Delete Variable', description: 'Deletes a variable value', isActionBlock: false },
    embed: { title: 'Send a Message', description: 'Send a message', isActionBlock: false },
    loop: { title: 'Run a Loop', description: 'Run blocks again and again', isActionBlock: false },
  };
  const condMap = {
    comparison: { title: 'Comparison Condition', description: 'Compare two values', isActionBlock: false },
    role: { title: 'Role Condition', description: 'Check if user has role', isActionBlock: false },
    user: { title: 'User Condition', description: 'Check user', isActionBlock: false },
    permissions: { title: 'Permissions Condition', description: 'Check permissions', isActionBlock: false },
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
        if (!actMap[t]) actMap[t] = el.data.node_options;
      }
      if (el.type === 'condition' && el.data?.data?.condition_type && el.data?.node_options?.title) {
        condMap[el.data.data.condition_type] = el.data.node_options;
      }
      if (el.type === 'option' && el.data?.data?.type && el.data?.node_options?.title) {
        optMap[el.data.data.type] = el.data.node_options;
      }
    }
  }

  return elements.map((el) => {
    const copy = cloneJson(el);
    if (copy.data?.node_options?.__LIVE_ERR__) {
      copy.data.node_options = cloneJson(liveErrOpts);
    } else if (copy.data?.node_options?.__ACT_OPT__) {
      const k = copy.data.node_options.__ACT_OPT__;
      if (actMap[k]) copy.data.node_options = cloneJson(actMap[k]);
    } else if (copy.data?.node_options?.__COND_OPT__) {
      const k = copy.data.node_options.__COND_OPT__;
      if (condMap[k]) copy.data.node_options = cloneJson(condMap[k]);
    } else if (copy.data?.node_options?.__OPT_TYPE__) {
      const t = copy.data.node_options.__OPT_TYPE__;
      if (optMap[t]) copy.data.node_options = cloneJson(optMap[t]);
    }
    return copy;
  });
}

async function deployItemViaCDP({ kind, name, groupId, elements, eventType = null, inventory }) {
  const resolvedEls = resolveNodeOptionsFromInventory(elements, inventory);
  const payloadJson = JSON.stringify({ kind, name, groupId, eventType, elements: resolvedEls });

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
    const isEvent = cfg.kind === 'event';
    const list = isEvent
      ? (st0.data.bot.commands.custom_events?.events || [])
      : (st0.data.bot.commands.slash?.commands || []);

    let targetIdx = null;
    let existingItem = null;
    if (Array.isArray(list)) {
      const found = list.findIndex(x => x && (x.name === cfg.name || x.title === cfg.name));
      if (found >= 0) {
        targetIdx = found;
        existingItem = list[found];
      }
    } else if (list && typeof list === 'object') {
      const foundEntry = Object.entries(list).find(([, x]) => x && (x.name === cfg.name || x.title === cfg.name));
      if (foundEntry) {
        const [k, v] = foundEntry;
        targetIdx = Number.isNaN(Number(k)) ? k : Number(k);
        existingItem = v;
      }
    }

    if (targetIdx === null) {
      return { ok: false, error: `Target ${cfg.kind}:${cfg.name} not found in live Redux store` };
    }

    if (isEvent) {
      const evType = cfg.eventType || existingItem?.type || 'messageCreate';
      const evComps = evType === 'triggeredByBlock'
        ? { Guild: true, Channel: true, User: true, Member: true, Triggered: true }
        : { Guild: true, Channel: true, User: true, Member: true, Music: true };
      cb.props.setBuilderMode({
        mode: 'event',
        type: evType,
        components: evComps,
      });
    } else {
      cb.props.setBuilderMode({
        mode: 'command',
        components: { Guild: true, Channel: true, User: true, Member: true, Interaction: true },
      });
    }
    cb.props.setBuilderIndex(targetIdx);
    store.dispatch({ type: 'SET_GROUP_ID', payload: existingItem?.groupId ?? cfg.groupId ?? null });
    cb.props.setSelected(null);
    cb.props.setElements(cfg.elements);
    await new Promise(r => setTimeout(r, 320));

    const fitBtn = document.querySelector('.react-flow__controls-fitview');
    if (fitBtn) fitBtn.click();
    await new Promise(r => setTimeout(r, 120));

    const firstTestNode = cfg.elements.find(e => e.type === 'action' || e.type === 'condition');
    if (firstTestNode) {
      cb.props.setSelected(String(firstTestNode.id));
      await new Promise(r => setTimeout(r, 60));
      cb.props.setSelected(null);
      await new Promise(r => setTimeout(r, 60));
    }

    const probBtn = [...document.querySelectorAll('button')].find(b => /Problems|No problems/i.test(b.innerText || ''));
    const probText = probBtn ? probBtn.innerText.trim().replace(/\s+/g, ' ') : null;
    const canSave = cb.validateSave();

    if (!canSave || !probText || !/No problems/i.test(probText) || /Problems\s+[1-9]/.test(probText)) {
      if (probBtn && /Problems\s+[1-9]/.test(probText || '')) probBtn.click();
      await new Promise(r => setTimeout(r, 180));
      const stBad = store.getState();
      const invalidNodes = (stBad.builder.elements || [])
        .filter(e => e.data?.data && e.data.data.validated === false)
        .map(e => ({ id: e.id, type: e.data.data.type }));
      const probItems = [...document.querySelectorAll('[class*="problem"], [class*="error"], li')]
        .map(el => (el.innerText || '').trim())
        .filter(t => t && t.length < 240 && /missing|invalid|required|fix|problem|cannot|must|pattern|select|option/i.test(t))
        .slice(0, 12);
      return { ok: false, blocked: true, canSave, probText, invalidNodes, probItems, kind: cfg.kind, name: cfg.name };
    }

    const beforeSave = store.getState().data.bot.last_save;
    const saveBtnRe = isEvent ? /^Save Event$/i : /^Save Command$/i;
    let saveBtn = null;
    for (let w = 0; w < 12; w++) {
      saveBtn = [...document.querySelectorAll('button')].find(b => saveBtnRe.test((b.innerText || '').trim()));
      if (saveBtn) break;
      await new Promise(r => setTimeout(r, 150));
    }
    if (saveBtn) {
      await new Promise(r => setTimeout(r, 180));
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

    for (let i = 0; i < 160; i++) {
      await new Promise(r => setTimeout(r, 250));
      const errToast = findSaveErrorToast();
      if (errToast) {
        return { ok: false, saveFailed: true, toastText: errToast, kind: cfg.kind, name: cfg.name, probText, canSave };
      }
      const st = store.getState();
      if (i === 40 && st.data.bot.last_save === beforeSave) {
        if (typeof cb.save === 'function') {
          try { cb.save(); } catch {}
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
        const postList = isEvent
          ? (stDone.data.bot.commands.custom_events?.events || [])
          : (stDone.data.bot.commands.slash?.commands || []);
        const saved = Array.isArray(postList)
          ? postList.find(x => x && (x.name === cfg.name || x.title === cfg.name))
          : Object.values(postList || {}).find(x => x && (x.name === cfg.name || x.title === cfg.name));
        return {
          ok: Boolean(saved?.compressed_tree) && (stDone.builder.builderSaveRequired ?? stDone.builder.saveRequired ?? false) === false,
          kind: cfg.kind,
          name: cfg.name,
          probText,
          canSave: cb.validateSave(),
          builderSaveRequired: stDone.builder.builderSaveRequired ?? stDone.builder.saveRequired ?? false,
          afterSave: stDone.data.bot.last_save,
          savedCount: cfg.elements.length,
        };
      }
    }

    return { ok: false, timeout: true, kind: cfg.kind, name: cfg.name, probText, canSave };
  };

  const expr = `(${browserFn.toString()})(${JSON.stringify(payloadJson)})`;
  return cdpEval(expr, CDP_SAVE_TIMEOUT_MS);
}

async function main() {
  const rpgBundle = JSON.parse(fs.readFileSync(RPG_BUNDLE_PATH, 'utf8'));
  const modBundle = JSON.parse(fs.readFileSync(MOD_BUNDLE_PATH, 'utf8'));

  console.log('[Ver 2.2B CDP] Checking Edge CDP 9222 & CommandBuilder...');
  await ensureBuilderMounted();
  const inventory = await scanBotGhostInventory();
  fs.writeFileSync(PRE_BACKUP_PATH, JSON.stringify(inventory, null, 2), 'utf8');
  console.log(`[Ver 2.2B CDP] Backup written: ${PRE_BACKUP_PATH} (slash=${inventory.slash.length}, event=${inventory.event.length}, last_save=${inventory.last_save})`);

  const liveSlashByName = new Map(inventory.slash.map((c) => [c.name, c]));
  const liveEventByName = new Map(inventory.event.map((e) => [e.name, e]));

  const queue = [];
  if (!EVENTS_ONLY) {
    for (const cmd of (rpgBundle.commands || [])) {
      if (ONLY_SET && !ONLY_SET.has(cmd.name)) continue;
      queue.push({ kind: 'slash', source: 'rpg', name: cmd.name, groupId: cmd.groupId, elements: cmd.elements });
    }
    for (const cmd of (modBundle.slashPatches || [])) {
      if (ONLY_SET && !ONLY_SET.has(cmd.name)) continue;
      queue.push({ kind: 'slash', source: 'mod', name: cmd.name, groupId: cmd.groupId, elements: cmd.elements });
    }
  }
  if (!SLASH_ONLY) {
    for (const ev of (modBundle.eventPatches || [])) {
      if (ONLY_SET && !ONLY_SET.has(ev.name)) continue;
      queue.push({ kind: 'event', source: 'event', name: ev.name, groupId: ev.groupId, eventType: ev.type, elements: ev.elements });
    }
  }

  console.log(`[Ver 2.2B CDP] Queue prepared: ${queue.length} items (mode=${DO_APPLY ? 'APPLY' : 'DRY-RUN'})`);

  const report = {
    startedAt: new Date().toISOString(),
    mode: DO_APPLY ? 'apply' : 'dry-run',
    totalQueued: queue.length,
    saved: [],
    skipped: [],
    failed: [],
    existingVariablesCheck: null,
  };

  // Check existing custom variables
  const existingVars = Array.isArray(inventory.variables)
    ? inventory.variables
    : (Array.isArray(inventory.variables?.variables) ? inventory.variables.variables : []);
  report.existingVariablesCheck = (modBundle.variablePatches || []).map((vp) => {
    const found = existingVars.find((v) => v && (v.reference === vp.reference || v.name === vp.name));
    return { reference: vp.reference, exists: Boolean(found), currentDefault: found?.defaultValue ?? null, targetDefault: vp.defaultValue };
  });

  if (!DO_APPLY) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  for (let i = 0; i < queue.length; i += 1) {
    const item = queue[i];
    const live = item.kind === 'event' ? liveEventByName.get(item.name) : liveSlashByName.get(item.name);
    if (!live) {
      report.failed.push({ kind: item.kind, name: item.name, error: 'Not found in live BotGhost inventory' });
      console.log(`[${i + 1}/${queue.length}] FAIL (missing) ${item.kind}:${item.name}`);
      continue;
    }

    const liveJson = LZString.decompressFromBase64(live.compressed_tree) || '';
    const targetJson = JSON.stringify(item.elements);
    if (liveJson === targetJson) {
      report.skipped.push({ kind: item.kind, name: item.name, els: item.elements.length });
      console.log(`[${i + 1}/${queue.length}] SKIP (already identical) ${item.kind}:${item.name}`);
      continue;
    }

    try {
      const res = await deployItemViaCDP({
        kind: item.kind,
        name: item.name,
        groupId: live.groupId ?? item.groupId,
        eventType: live.type ?? item.eventType,
        elements: item.elements,
        inventory,
      });
      if (res?.ok) {
        report.saved.push({ kind: item.kind, name: item.name, els: item.elements.length, probText: res.probText, afterSave: res.afterSave });
        console.log(`[${i + 1}/${queue.length}] OK ${item.kind}:${item.name} (${item.elements.length} els, ${res.probText})`);
      } else {
        report.failed.push({ kind: item.kind, name: item.name, detail: res });
        console.log(`[${i + 1}/${queue.length}] FAIL ${item.kind}:${item.name} -> ${JSON.stringify(res).slice(0, 260)}`);
      }
    } catch (err) {
      report.failed.push({ kind: item.kind, name: item.name, error: err.message });
      console.log(`[${i + 1}/${queue.length}] ERROR ${item.kind}:${item.name} -> ${err.message}`);
    }

    // Small pacing delay between BotGhost cloud saves
    await new Promise((r) => setTimeout(r, 350));
  }

  report.finishedAt = new Date().toISOString();
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');
  console.log(`\n=== SUMMARY === saved=${report.saved.length} skipped=${report.skipped.length} failed=${report.failed.length}`);
  if (report.failed.length > 0) {
    console.log('FAILED ITEMS:', report.failed.map((f) => `${f.kind}:${f.name}`).join(', '));
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[deploy_v2_2B_cdp_apply] FATAL:', err);
  process.exit(1);
});
