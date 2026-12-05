/**
 * scripts/deploy_v2_3_botghost_cleanup.mjs
 * Ver 2.3 Track 3 (Task 10) — Remove unnecessary per-command Wiki Link buttons:
 *   - /quanli: strip `ql_btn_web` (`Web Wiki /quanli`) & incident edges
 *   - /cauca: strip `cc_btn_web` (`Web Wiki /cauca`) & incident edges
 *   - Preserve `/wiki` (all 7 buttons) and `/updates` (`upds_btn_wiki_0`),
 *     plus every other button, `who_can_press`, `updateAck`, and edge.
 *
 * Usage:
 *   node scripts/deploy_v2_3_botghost_cleanup.mjs --dry-run
 *   node scripts/deploy_v2_3_botghost_cleanup.mjs --offline-dry-run
 *   node scripts/deploy_v2_3_botghost_cleanup.mjs --apply
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import LZString from 'lz-string';
import { validateGraph, validateRegexSafety } from './ga_builder_lib.mjs';

if (!globalThis.WebSocket) {
  globalThis.WebSocket = WebSocket;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const CDP_LIST_URL = 'http://127.0.0.1:9222/json/list';
export const CDP_TIMEOUT_MS = 20000;
export const CDP_SAVE_TIMEOUT_MS = 60000;
export const DEFAULT_OFFLINE_BACKUP_PATH = path.join(ROOT, 'tmp/botghost_v2_2B_pre_apply_backup.json');
export const PRE_CLEANUP_BACKUP_PATH = path.join(ROOT, 'tmp/botghost_v2_3_pre_cleanup_backup.json');

export const TARGET_CLEANUP_COMMANDS = Object.freeze({
  quanli: ['ql_btn_web'],
  cauca: ['cc_btn_web'],
});

export const DEFAULT_WIKI_LINK_BUTTON_IDS = Object.freeze(['ql_btn_web', 'cc_btn_web']);

export const PRESERVED_WIKI_COMMANDS = Object.freeze({
  updates: ['upds_btn_wiki_0'],
  wiki: [
    'wk_b_codex',
    'wk_b_guides',
    'wk_b_glossary',
    'wk_b_commands',
    'wk_b_quanli',
    'wk_b_cauca',
    'wk_b_me',
  ],
});

const UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/u;

function cloneJson(val) {
  return JSON.parse(JSON.stringify(val));
}

function normalizeTargetIdSet(targetButtonIds) {
  if (!targetButtonIds) return new Set(DEFAULT_WIKI_LINK_BUTTON_IDS);
  if (typeof targetButtonIds === 'string') {
    return new Set([targetButtonIds.trim()].filter(Boolean));
  }
  return new Set(
    Array.from(targetButtonIds, (id) => String(id || '').trim()).filter(Boolean),
  );
}

/**
 * Pure helper: removes target button node(s) and all incident React Flow edges
 * without mutating the input array or unrelated nodes/edges.
 */
export function stripWikiLinkButtonsFromTree(elements = [], targetButtonIds = DEFAULT_WIKI_LINK_BUTTON_IDS) {
  const input = Array.isArray(elements) ? elements : [];
  const targetSet = normalizeTargetIdSet(targetButtonIds);
  const removedNodeIds = [];
  const removedEdgeIds = [];
  const cleaned = [];

  for (const el of input) {
    if (!el || typeof el !== 'object') continue;
    const isEdge = Boolean(el.source && el.target);
    if (!isEdge && targetSet.has(el.id)) {
      removedNodeIds.push(el.id);
      continue;
    }
    if (isEdge && (targetSet.has(el.source) || targetSet.has(el.target))) {
      removedEdgeIds.push(el.id || `${el.source}->${el.target}`);
      continue;
    }
    cleaned.push(cloneJson(el));
  }

  return {
    elements: cleaned,
    changed: removedNodeIds.length > 0 || removedEdgeIds.length > 0,
    removedNodeIds,
    removedEdgeIds,
    beforeCount: input.length,
    afterCount: cleaned.length,
  };
}

/**
 * Validates graph invariants, regex safety, zero Windows Unicode emojis,
 * and LZString Base64 roundtrip parity.
 */
export function validateCleanedTree(elements, label = 'command') {
  const errs = [];
  const graphErrs = validateGraph(elements);
  for (const gErr of graphErrs) errs.push(gErr);

  for (const el of elements) {
    const dt = el?.data?.data;
    if (el?.type === 'conditionChild' && (dt?.type === 'matches_pattern' || dt?.type === 'not_matches_pattern')) {
      for (const rErr of validateRegexSafety(dt.comparison_value)) {
        errs.push(`Node ${el.id}: ${rErr}`);
      }
    }
    if (el?.type === 'action' && dt?.type === 'string_manipulation' && dt.operation?.type === 'regexReplace') {
      try {
        new RegExp(String(dt.operation.search || '').trim(), dt.operation.flags || 'g');
      } catch (err) {
        errs.push(`Node ${el.id}: invalid regexReplace (${err.message})`);
      }
    }
  }

  const jsonStr = JSON.stringify(elements);
  if (UNICODE_EMOJI_RE.test(jsonStr)) {
    errs.push(`[${label}] Contains forbidden Windows Unicode emoji`);
  }

  const compressed = LZString.compressToBase64(jsonStr);
  const decompressedRaw = LZString.decompressFromBase64(compressed);
  if (!decompressedRaw) {
    errs.push(`[${label}] LZString Base64 roundtrip returned empty`);
  } else {
    try {
      const roundtrip = JSON.parse(decompressedRaw);
      if (!Array.isArray(roundtrip) || roundtrip.length !== elements.length) {
        errs.push(`[${label}] LZString roundtrip count mismatch (${roundtrip?.length} != ${elements.length})`);
      }
    } catch (err) {
      errs.push(`[${label}] LZString roundtrip JSON parse failed: ${err.message}`);
    }
  }

  return {
    ok: errs.length === 0,
    errors: errs,
    compressedSizeBytes: compressed.length,
  };
}

function getSlashList(inventory) {
  return Array.isArray(inventory?.slash) ? inventory.slash : [];
}

function verifyPreservedWikiCommands(inventory) {
  const slash = getSlashList(inventory);
  const updates = slash.find((c) => c.name === 'updates');
  const wiki = slash.find((c) => c.name === 'wiki');

  let updatesHasWikiBtn = false;
  if (updates?.compressed_tree) {
    const els = JSON.parse(LZString.decompressFromBase64(updates.compressed_tree) || '[]');
    updatesHasWikiBtn = els.some((e) => e.id === 'upds_btn_wiki_0');
  }

  let wikiButtonIds = [];
  if (wiki?.compressed_tree) {
    const els = JSON.parse(LZString.decompressFromBase64(wiki.compressed_tree) || '[]');
    wikiButtonIds = els
      .filter((e) => !e.source && (e.type === 'advMessageButton' || e.data?.data?.type === 'button'))
      .map((e) => e.id);
  }

  const missingWikiBtns = PRESERVED_WIKI_COMMANDS.wiki.filter((id) => !wikiButtonIds.includes(id));

  return {
    updatesPresent: Boolean(updates),
    updatesHasWikiBtn,
    wikiPresent: Boolean(wiki),
    wikiButtonCount: wikiButtonIds.length,
    wikiButtonIds,
    missingWikiBtns,
    ok: updatesHasWikiBtn && missingWikiBtns.length === 0,
  };
}

/**
 * Pure offline planner/validator over an exported BotGhost inventory object.
 * Processes ONLY /quanli and /cauca, and verifies /updates & /wiki are intact.
 */
export function cleanupBotGhostInventory(inventory) {
  const slash = getSlashList(inventory);
  const planned = [];
  const errors = [];

  for (const [cmdName, targetButtonIds] of Object.entries(TARGET_CLEANUP_COMMANDS)) {
    const liveItem = slash.find((c) => c.name === cmdName);
    if (!liveItem) {
      errors.push(`Slash command /${cmdName} not found in inventory`);
      continue;
    }
    const rawTree = LZString.decompressFromBase64(liveItem.compressed_tree || '');
    if (!rawTree) {
      errors.push(`Failed to LZ-decompress /${cmdName}`);
      continue;
    }
    const origElements = JSON.parse(rawTree);
    const stripRes = stripWikiLinkButtonsFromTree(origElements, targetButtonIds);
    const valRes = validateCleanedTree(stripRes.elements, `/${cmdName}`);
    if (!valRes.ok) {
      errors.push(...valRes.errors.map((e) => `[/${cmdName}] ${e}`));
    }

    planned.push({
      kind: 'slash',
      index: liveItem.index,
      name: cmdName,
      groupId: liveItem.groupId ?? null,
      targetButtonIds,
      changed: stripRes.changed,
      removedNodeIds: stripRes.removedNodeIds,
      removedEdgeIds: stripRes.removedEdgeIds,
      beforeCount: stripRes.beforeCount,
      afterCount: stripRes.afterCount,
      validationErrors: valRes.errors,
      nextElements: stripRes.elements,
    });
  }

  const preservedCheck = verifyPreservedWikiCommands(inventory);
  if (!preservedCheck.ok) {
    errors.push(`Preserved Wiki check failed: updatesHasWikiBtn=${preservedCheck.updatesHasWikiBtn}, missingWikiBtns=${JSON.stringify(preservedCheck.missingWikiBtns)}`);
  }

  return {
    ok: errors.length === 0,
    errors,
    planned,
    preservedCheck,
  };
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
  const targets = await fetchJsonWithTimeout(CDP_LIST_URL, Math.min(timeoutMs, 10000));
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

async function scanBotGhostInventory(timeoutMs = CDP_TIMEOUT_MS) {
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
    });
  })()`, timeoutMs);

  return JSON.parse(raw);
}

async function saveSlashCommandViaBuilderUI({ index, name, groupId, elements }) {
  const payloadJson = JSON.stringify({ index, name, groupId, elements });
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

    cb.props.setBuilderMode({
      mode: 'command',
      components: { Guild: true, Channel: true, User: true, Member: true, Interaction: true },
    });
    cb.props.setBuilderIndex(targetIdx);
    store.dispatch({ type: 'SET_GROUP_ID', payload: cfg.groupId ?? null });
    cb.props.setSelected(null);
    cb.props.setElements(cfg.elements);
    await new Promise(r => setTimeout(r, 320));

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
    let saveBtn = null;
    for (let w = 0; w < 15; w++) {
      saveBtn = [...document.querySelectorAll('button')].find(b => /^Save Command$/i.test((b.innerText || '').trim()));
      if (saveBtn) break;
      await new Promise(r => setTimeout(r, 180));
    }
    if (saveBtn) {
      await new Promise(r => setTimeout(r, 220));
      saveBtn.click();
    } else if (typeof cb.save === 'function') {
      await cb.save();
    } else {
      return { ok: false, error: 'Save Command button not found', name: cfg.name, canSave, probText };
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
        return { ok: false, saveFailed: true, toastText: errToast, name: cfg.name, probText, canSave };
      }
      const st = store.getState();
      if (st.data.bot.last_save !== beforeSave) {
        let saveRequired = st.builder.builderSaveRequired ?? st.builder.saveRequired ?? false;
        for (let settle = 0; settle < 8 && saveRequired !== false; settle++) {
          await new Promise(r => setTimeout(r, 250));
          const stSettle = store.getState();
          saveRequired = stSettle.builder.builderSaveRequired ?? stSettle.builder.saveRequired ?? false;
        }
        const stDone = store.getState();
        return {
          ok: (stDone.builder.builderSaveRequired ?? stDone.builder.saveRequired ?? false) === false,
          name: cfg.name,
          probText,
          canSave: cb.validateSave(),
          builderSaveRequired: stDone.builder.builderSaveRequired ?? stDone.builder.saveRequired ?? false,
          beforeSave,
          afterSave: stDone.data.bot.last_save,
        };
      }
    }

    return { ok: false, timeout: true, name: cfg.name, probText, canSave };
  };

  const expr = `(${browserFn.toString()})(${JSON.stringify(payloadJson)})`;
  return cdpEval(expr, CDP_SAVE_TIMEOUT_MS);
}

async function reloadBuilderAndVerifyCloudState() {
  await cdpEval(`(async () => {
    window.history.pushState({}, '', '/dashboard/customcommands');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await new Promise(r => setTimeout(r, 1200));
    for (let i = 0; i < 15; i++) {
      const openBtn = [...document.querySelectorAll('button')].find(b => /Open builder|Start building/i.test(b.innerText || ''));
      if (openBtn) {
        openBtn.click();
        return true;
      }
      await new Promise(r => setTimeout(r, 350));
    }
    return false;
  })()`, CDP_TIMEOUT_MS);
  await new Promise((r) => setTimeout(r, 1800));
  return scanBotGhostInventory(CDP_TIMEOUT_MS);
}

async function loadInventoryForDryRun(offlineOnly, backupOverridePath) {
  const fallbackPath = backupOverridePath || DEFAULT_OFFLINE_BACKUP_PATH;
  if (offlineOnly) {
    if (!fs.existsSync(fallbackPath)) {
      throw new Error(`Offline backup file not found: ${fallbackPath}`);
    }
    return {
      source: 'offline_backup',
      backupSourcePath: fallbackPath,
      inventory: JSON.parse(fs.readFileSync(fallbackPath, 'utf8')),
    };
  }

  try {
    const inventory = await scanBotGhostInventory(6000);
    return {
      source: 'live_cdp_readonly',
      backupSourcePath: null,
      inventory,
    };
  } catch (err) {
    if (!fs.existsSync(fallbackPath)) {
      throw new Error(`Live CDP unavailable (${err.message}) and offline backup missing: ${fallbackPath}`);
    }
    return {
      source: 'offline_fallback',
      cdpReason: err.message,
      backupSourcePath: fallbackPath,
      inventory: JSON.parse(fs.readFileSync(fallbackPath, 'utf8')),
    };
  }
}

async function main() {
  const args = process.argv.slice(2);
  const doApply = args.includes('--apply');
  const offlineDryRun = args.includes('--offline-dry-run');
  const dryRun = args.includes('--dry-run') || offlineDryRun || !doApply;
  const backupArg = args.find((a) => a.startsWith('--backup='));
  const backupOverridePath = backupArg ? path.resolve(ROOT, backupArg.slice('--backup='.length)) : null;

  if (dryRun) {
    const loaded = await loadInventoryForDryRun(offlineDryRun, backupOverridePath);
    fs.mkdirSync(path.dirname(PRE_CLEANUP_BACKUP_PATH), { recursive: true });
    fs.writeFileSync(PRE_CLEANUP_BACKUP_PATH, JSON.stringify(loaded.inventory, null, 2), 'utf8');

    const plan = cleanupBotGhostInventory(loaded.inventory);
    const summary = {
      mode: 'dry-run',
      source: loaded.source,
      ...(loaded.cdpReason ? { cdpReason: loaded.cdpReason } : {}),
      backupSavedTo: PRE_CLEANUP_BACKUP_PATH,
      ok: plan.ok,
      errors: plan.errors,
      preservedCheck: plan.preservedCheck,
      commands: plan.planned.map(({ nextElements, ...rest }) => rest),
    };
    console.log(JSON.stringify(summary, null, 2));
    if (!plan.ok) process.exit(1);
    return;
  }

  await ensureBuilderMounted();
  const liveInventory = await scanBotGhostInventory();
  fs.mkdirSync(path.dirname(PRE_CLEANUP_BACKUP_PATH), { recursive: true });
  fs.writeFileSync(PRE_CLEANUP_BACKUP_PATH, JSON.stringify(liveInventory, null, 2), 'utf8');

  const plan = cleanupBotGhostInventory(liveInventory);
  if (!plan.ok) {
    console.error(JSON.stringify({ mode: 'apply', ok: false, errors: plan.errors }, null, 2));
    process.exit(1);
  }

  const savedResults = [];
  for (const item of plan.planned) {
    if (!item.changed) {
      savedResults.push({ name: item.name, skipped: true, reason: 'already_clean' });
      continue;
    }
    await ensureBuilderMounted();
    const res = await saveSlashCommandViaBuilderUI({
      index: item.index,
      name: item.name,
      groupId: item.groupId,
      elements: item.nextElements,
    });
    savedResults.push(res);
    if (!res?.ok) {
      console.error(JSON.stringify({ mode: 'apply', ok: false, error: 'CDP save failed', res }, null, 2));
      process.exit(1);
    }
    await new Promise((r) => setTimeout(r, 350));
  }

  const postInventory = await reloadBuilderAndVerifyCloudState();
  const postAudit = cleanupBotGhostInventory(postInventory);
  const stillHasTargets = postAudit.planned.filter((p) => p.changed);

  const summary = {
    mode: 'apply',
    backupSavedTo: PRE_CLEANUP_BACKUP_PATH,
    savedResults,
    postAudit: {
      ok: postAudit.ok && stillHasTargets.length === 0,
      errors: postAudit.errors,
      remainingTargetButtons: stillHasTargets.map((p) => ({ name: p.name, removedNodeIds: p.removedNodeIds })),
      preservedCheck: postAudit.preservedCheck,
    },
  };
  console.log(JSON.stringify(summary, null, 2));
  if (!summary.postAudit.ok) process.exit(1);
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  main().catch((err) => {
    console.error('[deploy_v2_3_botghost_cleanup ERROR]', err);
    process.exit(1);
  });
}
