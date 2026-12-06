/**
 * scripts/deploy_v2_3_release_bump_botghost.mjs
 *
 * Official SuMi Ver 2.3 Release Bump Deployer (`2.2 -> 2.3`):
 *  1. Rebuilds `/updates` via `buildUpdatesV22Command()` (v2.3 changelog, `+2.000 LT • +3× Cám Linh Thảo`,
 *     17-version history menu `v2.3 .. v1.1`, preserves `upds_btn_wiki_0`).
 *  2. Sweeps all remaining BotGhost slash commands (50 commands) with pure `patchCommandV22ToV23AckLabels(elements)`
 *     updating ONLY Update Ack Gate labels/titles (`v2.2 -> v2.3`), leaving node IDs, edges, positions,
 *     shop prices (`2.200 LT`), SVG icon paths, and URL query strings untouched.
 *  3. Saves via hardened `CommandBuilder.props` CDP flow, verifies `No problems` + `validateSave() === true`
 *     + `builderSaveRequired === false` + LZ roundtrip, and scans the full inventory post-save to confirm
 *     `0` stale `v2.2` update-ack strings remain anywhere.
 *
 * Usage:
 *   node scripts/deploy_v2_3_release_bump_botghost.mjs --offline-dry-run
 *   node scripts/deploy_v2_3_release_bump_botghost.mjs --dry-run
 *   node scripts/deploy_v2_3_release_bump_botghost.mjs --apply
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import LZString from 'lz-string';
import {
  GA_GROUP_ID,
  cdpEval,
  validateGraph,
  validateRegexSafety,
} from './ga_builder_lib.mjs';
import {
  buildUpdatesV22Command,
  assertStrictBotGhostGraph,
  resolveNodeOptionsFromInventory,
} from './deploy_v2_2_wave5_botghost.mjs';

if (!globalThis.WebSocket) {
  globalThis.WebSocket = WebSocket;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const CDP_LIST_URL = 'http://127.0.0.1:9222/json/list';
const CDP_TIMEOUT_MS = 22000;
const CDP_SAVE_TIMEOUT_MS = 65000;
const RELEASE_BACKUP_REL = 'tmp/botghost_v2_3_pre_release_bump_backup.json';
const FALLBACK_BACKUPS = [
  'tmp/botghost_v2_3_wave5b_pre_apply_backup.json',
  'tmp/botghost_v2_3_track4_pre_apply_backup.json',
  'tmp/botghost_v2_3_pre_cleanup_backup.json',
  'tmp/botghost_v2_2B_pre_apply_backup.json',
];
const UNICODE_PICTO_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/u;

const STALE_ACK_PATTERNS = [
  /ĐÃ XÁC NHẬN CẬP NHẬT v2\.2/i,
  /Xác Nhận Đã Đọc & Nhận Quà v2\.2/i,
  /CẬP NHẬT MỚI v2\.2/i,
];

function cloneJson(x) {
  return JSON.parse(JSON.stringify(x));
}

function replaceAckString(str) {
  if (typeof str !== 'string' || !str.includes('2.2')) return str;
  let next = str;
  next = next.replace(/ĐÃ XÁC NHẬN CẬP NHẬT v2\.2 \(\+1\.500 LT\)/g, 'ĐÃ XÁC NHẬN CẬP NHẬT v2.3 (+2.000 LT • +3× Cám)');
  next = next.replace(/ĐÃ XÁC NHẬN CẬP NHẬT v2\.2/g, 'ĐÃ XÁC NHẬN CẬP NHẬT v2.3');
  next = next.replace(/Xác Nhận Đã Đọc & Nhận Quà v2\.2/g, 'Xác Nhận Đã Đọc & Nhận Quà v2.3');
  next = next.replace(/CẬP NHẬT MỚI v2\.2/g, 'CẬP NHẬT MỚI v2.3');
  return next;
}

/**
 * Pure transformer upgrading Ver 2.2 Update Ack Gate strings inside a BotGhost element tree to Ver 2.3.
 * Preserves node IDs, edges, positions, shop prices (`2.200`), SVG paths, and query parameters (`?v=...`).
 */
export function patchCommandV22ToV23AckLabels(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : (rawElements?.elements || []));
  let patchedStrings = 0;

  const walk = (val) => {
    if (typeof val === 'string') {
      const updated = replaceAckString(val);
      if (updated !== val) {
        patchedStrings += 1;
      }
      return updated;
    }
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i += 1) {
        val[i] = walk(val[i]);
      }
      return val;
    }
    if (val && typeof val === 'object') {
      for (const k of Object.keys(val)) {
        val[k] = walk(val[k]);
      }
      return val;
    }
    return val;
  };

  for (let i = 0; i < els.length; i += 1) {
    els[i] = walk(els[i]);
  }

  return {
    changed: patchedStrings > 0,
    patchedStrings,
    elements: els,
  };
}

export function findStaleV22AckRefsInInventory(inventory) {
  const findings = [];
  for (const kind of ['slash', 'custom', 'event']) {
    for (const item of (inventory?.[kind] || [])) {
      if (!item?.compressed_tree) continue;
      const decomp = JSON.parse(LZString.decompressFromBase64(item.compressed_tree) || '[]');
      for (const el of decomp) {
        const json = JSON.stringify(el);
        for (const re of STALE_ACK_PATTERNS) {
          if (re.test(json)) {
            findings.push({ kind, name: item.name, nodeId: el.id, pattern: re.source });
            break;
          }
        }
      }
    }
  }
  return findings;
}

function isEdgeCdpOnline(timeoutMs = 2500) {
  return new Promise((resolve) => {
    const req = http.get(CDP_LIST_URL, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try {
          const tabs = JSON.parse(data);
          resolve(Array.isArray(tabs) && tabs.some((t) => t?.type === 'page' && String(t?.url || '').includes('botghost.com')));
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
        return true;
      }
      await new Promise(r => setTimeout(r, 400));
    }
    return false;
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

function assertStrictSlashElements(els, label, { strictSymbols = false } = {}) {
  if (strictSymbols) {
    assertStrictBotGhostGraph(els, label);
  } else {
    const errs = validateGraph(els);
    if (errs.length) throw new Error(`[OFFLINE VALIDATION FAILED: ${label}] ${JSON.stringify(errs)}`);
    const raw = JSON.stringify(els);
    if (raw.includes('onrender.com')) throw new Error(`[${label}] Contains forbidden onrender.com URL`);
    if (UNICODE_PICTO_RE.test(raw)) throw new Error(`[${label}] Contains forbidden Unicode pictograph emoji`);
  }
  for (const el of els) {
    if (el.type === 'conditionChild') {
      const cd = el.data?.data;
      if (cd && (cd.type === 'matches_pattern' || cd.type === 'not_matches_pattern')) {
        const val = String(cd.comparison_value || '');
        if (val.length > 500) throw new Error(`[${label}] Regex > 500 chars on ${el.id}`);
        if (/\{[0-9,]+\}/.test(val)) throw new Error(`[${label}] Brace quantifier on ${el.id}`);
        const rErrs = validateRegexSafety(val);
        if (rErrs.length) throw new Error(`[${label}] Unsafe regex on ${el.id}: ${rErrs.join('; ')}`);
      }
    }
  }
  return els;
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
    await new Promise((r) => setTimeout(r, 320));

    const firstTestNode = cfg.elements.find((e) => e.type === 'action' || e.type === 'condition');
    if (firstTestNode) {
      cb.props.setSelected(String(firstTestNode.id));
      await new Promise((r) => setTimeout(r, 70));
      cb.props.setSelected(null);
      await new Promise((r) => setTimeout(r, 70));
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
    for (let w = 0; w < 15; w += 1) {
      saveBtn = [...document.querySelectorAll('button')].find((b) => /^Save Command$/i.test((b.innerText || '').trim()));
      if (saveBtn) break;
      await new Promise((r) => setTimeout(r, 150));
    }
    if (saveBtn) {
      await new Promise((r) => setTimeout(r, 180));
      saveBtn.click();
    } else if (typeof cb.save === 'function') {
      await cb.save();
    } else {
      return { ok: false, error: 'Save button not found', canSave, probText };
    }

    for (let i = 0; i < 160; i += 1) {
      await new Promise((r) => setTimeout(r, 250));
      const errToast = findSaveErrorToast();
      if (errToast) {
        return { ok: false, saveFailed: true, toastText: errToast, name: cfg.name, probText, canSave };
      }
      const st = store.getState();
      if (st.data.bot.last_save !== beforeSave) {
        let saveRequired = st.builder.builderSaveRequired ?? st.builder.saveRequired ?? false;
        for (let settle = 0; settle < 8 && saveRequired !== false; settle += 1) {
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
  const res = await cdpEval(expr, CDP_SAVE_TIMEOUT_MS);
  if (!res?.ok) {
    throw new Error(`CDP deploy failed for /${name}: ${JSON.stringify(res)}`);
  }
  if (res.canSave !== true || res.builderSaveRequired !== false || !/No problems/i.test(res.probText || '')) {
    throw new Error(`UI post-save assertion failed for /${name}: ${JSON.stringify(res)}`);
  }
  const decomp = JSON.parse(LZString.decompressFromBase64(res.compressed_tree) || 'null');
  assertStrictSlashElements(decomp, `saved:/${name}`, { strictSymbols: name === 'updates' });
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

export function buildReleaseBumpPlanFromInventory(inventory) {
  const updCmd = buildUpdatesV22Command();
  const resolvedUpdEls = resolveNodeOptionsFromInventory(updCmd.elements, inventory);
  assertStrictSlashElements(resolvedUpdEls, 'updates', { strictSymbols: true });

  const existingUpd = (inventory?.slash || []).find((c) => c?.name === 'updates');
  const queue = [
    {
      name: 'updates',
      groupId: existingUpd?.groupId || updCmd.groupId || GA_GROUP_ID,
      elements: resolvedUpdEls,
      reason: 'rebuild-updates-v2.3',
    },
  ];

  for (const item of (inventory?.slash || [])) {
    if (!item?.compressed_tree || item.name === 'updates') continue;
    const rawEls = JSON.parse(LZString.decompressFromBase64(item.compressed_tree) || '[]');
    const patched = patchCommandV22ToV23AckLabels(rawEls);
    if (!patched.changed) continue;
    assertStrictSlashElements(patched.elements, `bump:/${item.name}`);
    const idemp = patchCommandV22ToV23AckLabels(patched.elements);
    if (idemp.changed) {
      throw new Error(`Idempotency check failed for /${item.name}`);
    }
    queue.push({
      name: item.name,
      groupId: item.groupId || GA_GROUP_ID,
      elements: patched.elements,
      patchedStrings: patched.patchedStrings,
      reason: 'ack-gate-v2.3',
    });
  }

  return queue;
}

function loadOfflineBackup() {
  for (const rel of FALLBACK_BACKUPS) {
    const abs = path.join(ROOT, rel);
    if (fs.existsSync(abs)) {
      return { path: rel, inventory: JSON.parse(fs.readFileSync(abs, 'utf8')) };
    }
  }
  throw new Error('No BotGhost backup JSON found for offline dry-run');
}

async function main() {
  const args = process.argv.slice(2);
  const doApply = args.includes('--apply');
  const offlineDry = args.includes('--offline-dry-run');

  let inventory = null;
  let sourceMode = 'offline-dry-run';

  if (offlineDry) {
    const loaded = loadOfflineBackup();
    inventory = loaded.inventory;
    sourceMode = `offline-dry-run(${loaded.path})`;
  } else if (doApply) {
    await ensureBuilderMounted20s();
    inventory = await scanBotGhostInventory();
    const bakPath = path.join(ROOT, RELEASE_BACKUP_REL);
    fs.mkdirSync(path.dirname(bakPath), { recursive: true });
    fs.writeFileSync(bakPath, JSON.stringify(inventory, null, 2), 'utf8');
    sourceMode = 'live-cdp-apply';
  } else {
    const online = await isEdgeCdpOnline();
    if (online) {
      await ensureBuilderMounted20s();
      inventory = await scanBotGhostInventory();
      sourceMode = 'live-cdp-dry-run';
    } else {
      const loaded = loadOfflineBackup();
      inventory = loaded.inventory;
      sourceMode = `dry-run-offline-fallback(${loaded.path})`;
    }
  }

  const queue = buildReleaseBumpPlanFromInventory(inventory);
  console.log('[v2.3 release-bump plan]', JSON.stringify({
    sourceMode,
    doApply,
    totalCommandsToSave: queue.length,
    commands: queue.map((q) => ({ name: q.name, elements: q.elements.length, patchedStrings: q.patchedStrings || null, reason: q.reason })),
  }));

  if (!doApply) return;

  const savedResults = [];
  for (let i = 0; i < queue.length; i += 1) {
    const item = queue[i];
    const res = await deployCommandViaHardenedCDP(item);
    savedResults.push(res);
    console.log(`[DEPLOY ${i + 1}/${queue.length} /${item.name}]`, JSON.stringify(res));
  }

  // Final full-inventory post-save LZ audit
  const postInv = await scanBotGhostInventory();
  const staleRefs = findStaleV22AckRefsInInventory(postInv);
  const wikiItem = (postInv.slash || []).find((c) => c?.name === 'wiki');
  const wikiDecomp = wikiItem?.compressed_tree ? JSON.parse(LZString.decompressFromBase64(wikiItem.compressed_tree) || '[]') : [];
  const wikiButtons = wikiDecomp.filter((e) => e.type === 'advMessageButton').map((e) => e.id);
  const updItem = (postInv.slash || []).find((c) => c?.name === 'updates');
  const updDecomp = updItem?.compressed_tree ? JSON.parse(LZString.decompressFromBase64(updItem.compressed_tree) || '[]') : [];
  const updatesHasWikiBtn = updDecomp.some((e) => e.id === 'upds_btn_wiki_0');

  console.log('[POST-SAVE AUDIT]', JSON.stringify({
    savedCount: savedResults.length,
    staleV22AckCount: staleRefs.length,
    staleRefs,
    wikiButtonCount: wikiButtons.length,
    updatesHasWikiBtn,
  }, null, 2));

  if (staleRefs.length > 0 || wikiButtons.length !== 7 || !updatesHasWikiBtn) {
    throw new Error(`Post-save verification failed: stale=${staleRefs.length}, wikiBtns=${wikiButtons.length}, updWiki=${updatesHasWikiBtn}`);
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
    console.error('[deploy_v2_3_release_bump_botghost ERROR]', err?.message || String(err));
    process.exit(1);
  });
}
