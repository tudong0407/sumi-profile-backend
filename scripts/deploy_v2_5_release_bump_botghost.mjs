/**
 * scripts/deploy_v2_5_release_bump_botghost.mjs
 *
 * Official SuMi Ver 2.5 Release Bump Deployer (`2.4 -> 2.5`):
 *  1. Saves full live BotGhost backup BEFORE any edits to:
 *     `C:\Users\Fuyumi-ASUSF16\.gemini\antigravity\brain\6c4e030b-fb59-4575-8414-9779337f61d9\scratch\botghost_v2_5_pre_release_backup.json`
 *  2. Rebuilds `/updates` via `buildUpdatesV22Command()` (v2.5 changelog, `+2.000 LT`,
 *     19-version history menu `v2.5 .. v1.1`, preserves `upds_btn_wiki_0`).
 *  3. Sweeps all `50/50` Ack-Gate slash commands from `v2.4 -> v2.5` (`staleV24AckCount: 0`),
 *     updating ONLY Update Ack Gate labels/titles while keeping `/cauca` structure strictly untouched (`242/250`).
 *  4. Updates `/exchange` slash-command item choices (`opt_ma_qua` + `sel_ex_pack`) to include
 *     the 3 new fishing baits (`bait_ngu_sac` 8 LQ, `bait_dan_huong` 12 LQ, `bait_huyet_long` 25 LQ)
 *     and updates `tower_reset_card` display label (`180 LQ`).
 *  5. Saves via hardened `CommandBuilder.props` CDP flow, verifies `No problems` +
 *     `validateSave() === true` + `builderSaveRequired === false` + LZ roundtrip,
 *     and runs a full post-save inventory audit.
 *
 * Usage:
 *   node scripts/deploy_v2_5_release_bump_botghost.mjs --offline-dry-run
 *   node scripts/deploy_v2_5_release_bump_botghost.mjs --dry-run
 *   node scripts/deploy_v2_5_release_bump_botghost.mjs --apply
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
  buildQuayTranV25Command,
  buildPhapTuongV25Command,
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
const RELEASE_BACKUP_ABS =
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_5_pre_release_backup.json';
const FALLBACK_BACKUPS = [
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\botghost_v2_4_pre_release_bump_backup.json',
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\botghost_v2_4_pre_apply_backup.json',
  path.join(ROOT, 'tmp/botghost_v2_3_pre_release_bump_backup.json'),
];
const UNICODE_PICTO_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/u;

const CUSTOM_EMOJIS_RAW = JSON.parse(
  fs.readFileSync(new URL('../src/config/custom_emojis.json', import.meta.url), 'utf8'),
);

function emojiId(key, fallbackKey = 'su_sparkle') {
  return String(CUSTOM_EMOJIS_RAW[key]?.id || CUSTOM_EMOJIS_RAW[fallbackKey]?.id || '');
}

const STALE_ACK_PATTERNS = [
  /ĐÃ XÁC NHẬN CẬP NHẬT v2\.4/i,
  /Xác Nhận Đã Đọc & Nhận Quà v2\.4/i,
  /CẬP NHẬT MỚI v2\.4/i,
];

export const V25_EXCHANGE_BAIT_OPTIONS = Object.freeze([
  Object.freeze({
    label: 'Mồi Linh Quả Ngũ Sắc — 8 Linh Quả',
    description: 'Min: 1 • Max: 50/lần',
    emoji_id: emojiId('bait_ngu_sac'),
    value: 'bait_ngu_sac',
  }),
  Object.freeze({
    label: 'Mồi Đan Hương Tinh Hoa — 12 Linh Quả',
    description: 'Min: 1 • Max: 50/lần',
    emoji_id: emojiId('bait_dan_huong'),
    value: 'bait_dan_huong',
  }),
  Object.freeze({
    label: 'Mồi Huyết Long Nhử Quái — 25 Linh Quả',
    description: 'Chung trần 2/ngày • Max: 2/lần',
    emoji_id: emojiId('bait_huyet_long'),
    value: 'bait_huyet_long',
  }),
]);

function cloneJson(x) {
  return JSON.parse(JSON.stringify(x));
}

function replaceAckString(str) {
  if (typeof str !== 'string' || !str.includes('2.4')) return str;
  let next = str;
  next = next.replace(/ĐÃ XÁC NHẬN CẬP NHẬT v2\.4/g, 'ĐÃ XÁC NHẬN CẬP NHẬT v2.5');
  next = next.replace(/Xác Nhận Đã Đọc & Nhận Quà v2\.4/g, 'Xác Nhận Đã Đọc & Nhận Quà v2.5');
  next = next.replace(/CẬP NHẬT MỚI v2\.4/g, 'CẬP NHẬT MỚI v2.5');
  return next;
}

/**
 * Pure transformer upgrading Ver 2.4 Update Ack Gate strings inside a BotGhost element tree to Ver 2.5.
 * Preserves node IDs, edges, positions, shop prices, SVG paths, and query parameters (`?v=...`).
 */
export function patchCommandV24ToV25AckLabels(rawElements) {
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

/**
 * Pure transformer adding the 3 Ver 2.5 fishing baits to `/exchange` (`opt_ma_qua` + `sel_ex_pack`)
 * and syncing `tower_reset_card` display cost (`180 LQ`). Fully idempotent.
 */
export function patchExchangeBaitsV25(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : (rawElements?.elements || []));
  let patchedCount = 0;

  for (const el of els) {
    if (el?.id === 'opt_ma_qua' && el?.type === 'option' && Array.isArray(el.data?.data?.choices)) {
      const choices = el.data.data.choices;
      for (const bait of V25_EXCHANGE_BAIT_OPTIONS) {
        if (!choices.includes(bait.value)) {
          choices.push(bait.value);
          patchedCount += 1;
        }
      }
    }
    if (el?.id === 'sel_ex_pack' && el?.type === 'advMessageSelectMenu' && Array.isArray(el.data?.data?.basic_options)) {
      const opts = el.data.data.basic_options;
      for (const opt of opts) {
        if (opt?.value === 'tower_reset_card' && opt.label !== 'Thẻ Tẩy Tủy Tháp Thí Luyện (180 LQ)') {
          opt.label = 'Thẻ Tẩy Tủy Tháp Thí Luyện (180 LQ)';
          patchedCount += 1;
        }
      }
      for (const bait of V25_EXCHANGE_BAIT_OPTIONS) {
        const idx = opts.findIndex((o) => o?.value === bait.value);
        if (idx === -1) {
          opts.push({ ...bait });
          patchedCount += 1;
        } else {
          const cur = opts[idx];
          if (
            cur.label !== bait.label
            || cur.description !== bait.description
            || String(cur.emoji_id || '') !== String(bait.emoji_id || '')
          ) {
            opts[idx] = { ...bait };
            patchedCount += 1;
          }
        }
      }
    }
  }

  return {
    changed: patchedCount > 0,
    patchedCount,
    elements: els,
  };
}

export function findStaleV24AckRefsInInventory(inventory) {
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

function getCdpTabs(timeoutMs = 2500) {
  return new Promise((resolve) => {
    const req = http.get(CDP_LIST_URL, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try {
          const tabs = JSON.parse(data);
          resolve(Array.isArray(tabs) ? tabs : null);
        } catch {
          resolve(null);
        }
      });
    });
    req.on('error', () => resolve(null));
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(null);
    });
  });
}

async function isEdgeCdpOnline(timeoutMs = 2500) {
  const tabs = await getCdpTabs(timeoutMs);
  return Array.isArray(tabs) && tabs.length > 0;
}

async function ensureBotGhostTabOpen() {
  let tabs = await getCdpTabs(4000);
  if (!Array.isArray(tabs)) {
    throw new Error('Edge CDP 127.0.0.1:9222 is offline');
  }
  let bg = tabs.find((t) => t?.type === 'page' && String(t?.url || '').includes('botghost.com'));
  if (!bg) {
    const targetUrl = 'https://dashboard.botghost.com/dashboard/customcommands';
    await fetch(`http://127.0.0.1:9222/json/new?${encodeURIComponent(targetUrl)}`, {
      method: 'PUT',
      signal: AbortSignal.timeout(10000),
    });
    for (let i = 0; i < 20; i += 1) {
      await new Promise((r) => setTimeout(r, 1000));
      tabs = await getCdpTabs(4000);
      bg = (tabs || []).find((t) => t?.type === 'page' && String(t?.url || '').includes('botghost.com'));
      if (bg) break;
    }
  }
  if (!bg) {
    throw new Error('Could not find or open BotGhost tab on Edge CDP 127.0.0.1:9222');
  }
  return bg;
}

async function ensureBuilderMounted20s() {
  await ensureBotGhostTabOpen();
  const probeExpr = `(() => {
    const rootEl = document.getElementById('root') || document.body;
    const rk = rootEl && Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
    if (!rk) return { hasStore: false, hasCb: false, hasBot: false, url: location.href };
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
    const hasBot = Boolean(store?.getState?.()?.data?.bot?.id);
    return { hasStore: !!store, hasCb: !!cb, hasBot, url: location.href };
  })()`;

  let check = null;
  for (let i = 0; i < 25; i += 1) {
    check = await cdpEval(probeExpr, CDP_TIMEOUT_MS).catch(() => null);
    if (check?.hasStore && check?.hasBot) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!check?.hasStore || !check?.hasBot) {
    throw new Error(`BotGhost Redux store failed to hydrate (may require login): ${JSON.stringify(check)}`);
  }
  if (check.hasCb) return check;

  await cdpEval(`(async () => {
    if (!location.pathname.includes('/dashboard/customcommands')) {
      window.history.pushState({}, '', '/dashboard/customcommands');
      window.dispatchEvent(new PopStateEvent('popstate'));
      await new Promise(r => setTimeout(r, 1500));
    }
    for (let i = 0; i < 20; i++) {
      const openBtn = [...document.querySelectorAll('button')].find(b => /Open builder|Start building|Build a new command|New Command/i.test(b.innerText || ''));
      if (openBtn) {
        openBtn.click();
        return true;
      }
      if (i === 2 || i === 6 || i === 10) {
        const card = [...document.querySelectorAll('h3, h4, [role="button"], .cursor-pointer')].find(el => new RegExp('^/?(updates|exchange|roles|shop|use|wiki|profile)$', 'i').test((el.innerText || '').trim()));
        if (card) card.click();
      }
      await new Promise(r => setTimeout(r, 400));
    }
    return false;
  })()`, CDP_TIMEOUT_MS);

  for (let i = 0; i < 12; i += 1) {
    await new Promise((r) => setTimeout(r, 500));
    const after = await cdpEval(probeExpr, CDP_TIMEOUT_MS);
    if (after?.hasStore && after?.hasCb) return after;
  }
  const finalCheck = await cdpEval(probeExpr, CDP_TIMEOUT_MS);
  throw new Error(`CommandBuilder not mounted on BotGhost tab: ${JSON.stringify(finalCheck)}`);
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

async function deployCommandViaHardenedCDP({ groupId = GA_GROUP_ID, name, elements, allowCreate = false }) {
  const payloadJson = JSON.stringify({ kind: 'slash', name, groupId, elements, allowCreate });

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
    if (targetIdx === null && !cfg.allowCreate) {
      return { ok: false, error: `Command /${cfg.name} not found in Redux` };
    }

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
  assertStrictSlashElements(decomp, `saved:/${name}`, { strictSymbols: name === 'updates' || name === 'quaytran' || name === 'phaptuong' });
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

  const qtCmd = buildQuayTranV25Command();
  const resolvedQtEls = resolveNodeOptionsFromInventory(qtCmd.elements, inventory);
  assertStrictSlashElements(resolvedQtEls, 'quaytran', { strictSymbols: true });

  const ptCmd = buildPhapTuongV25Command();
  const resolvedPtEls = resolveNodeOptionsFromInventory(ptCmd.elements, inventory);
  assertStrictSlashElements(resolvedPtEls, 'phaptuong', { strictSymbols: true });

  const existingUpd = (inventory?.slash || []).find((c) => c?.name === 'updates');
  const existingQt = (inventory?.slash || []).find((c) => c?.name === 'quaytran');
  const existingPt = (inventory?.slash || []).find((c) => c?.name === 'phaptuong');
  const queue = [
    {
      name: 'updates',
      groupId: existingUpd?.groupId || updCmd.groupId || GA_GROUP_ID,
      elements: resolvedUpdEls,
      reason: 'rebuild-updates-v2.5-3pages',
    },
    {
      name: 'quaytran',
      groupId: existingQt?.groupId || qtCmd.groupId || GA_GROUP_ID,
      elements: resolvedQtEls,
      allowCreate: true,
      reason: existingQt ? 'rebuild-quaytran-v2.5' : 'create-quaytran-v2.5',
    },
    {
      name: 'phaptuong',
      groupId: existingPt?.groupId || ptCmd.groupId || GA_GROUP_ID,
      elements: resolvedPtEls,
      allowCreate: true,
      reason: existingPt ? 'rebuild-phaptuong-v2.5' : 'create-phaptuong-v2.5',
    },
  ];

  const rebuiltSet = new Set(['updates', 'quaytran', 'phaptuong']);
  for (const item of (inventory?.slash || [])) {
    if (!item?.compressed_tree || rebuiltSet.has(item.name)) continue;
    const rawEls = JSON.parse(LZString.decompressFromBase64(item.compressed_tree) || '[]');
    const ackPatched = patchCommandV24ToV25AckLabels(rawEls);
    let currentEls = ackPatched.elements;
    let reasons = [];
    if (ackPatched.changed) reasons.push('ack-gate-v2.5');

    let baitPatchedCount = 0;
    if (item.name === 'exchange') {
      const exPatched = patchExchangeBaitsV25(currentEls);
      currentEls = exPatched.elements;
      baitPatchedCount = exPatched.patchedCount;
      if (exPatched.changed) reasons.push('exchange-3-baits-v2.5');
    }

    if (reasons.length === 0) continue;

    if (item.name === 'cauca' && currentEls.length !== rawEls.length) {
      throw new Error(`/cauca element count changed (${rawEls.length} -> ${currentEls.length}); must remain untouched`);
    }

    assertStrictSlashElements(currentEls, `bump:/${item.name}`);

    // Verify idempotency
    const idempAck = patchCommandV24ToV25AckLabels(currentEls);
    if (idempAck.changed) {
      throw new Error(`Ack idempotency check failed for /${item.name}`);
    }
    if (item.name === 'exchange') {
      const idempEx = patchExchangeBaitsV25(currentEls);
      if (idempEx.changed) {
        throw new Error(`Exchange baits idempotency check failed for /exchange`);
      }
    }

    queue.push({
      name: item.name,
      groupId: item.groupId || GA_GROUP_ID,
      elements: currentEls,
      patchedStrings: ackPatched.patchedStrings,
      baitPatchedCount,
      reason: reasons.join('+'),
    });
  }

  return queue;
}

function loadOfflineBackup() {
  for (const abs of FALLBACK_BACKUPS) {
    if (fs.existsSync(abs)) {
      const raw = JSON.parse(fs.readFileSync(abs, 'utf8'));
      const inv = raw.slash ? raw : { slash: Object.values(raw.commands || {}) };
      return { path: abs, inventory: inv };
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
    fs.mkdirSync(path.dirname(RELEASE_BACKUP_ABS), { recursive: true });
    fs.writeFileSync(RELEASE_BACKUP_ABS, JSON.stringify(inventory, null, 2), 'utf8');
    console.log(`[BACKUP SAVED] ${RELEASE_BACKUP_ABS} (slash=${inventory.slash?.length}, event=${inventory.event?.length})`);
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
  console.log('[v2.5 release-bump plan]', JSON.stringify({
    sourceMode,
    doApply,
    totalCommandsToSave: queue.length,
    commands: queue.map((q) => ({
      name: q.name,
      elements: q.elements.length,
      patchedStrings: q.patchedStrings || null,
      baitPatchedCount: q.baitPatchedCount || null,
      reason: q.reason,
    })),
  }));

  if (!doApply) return;

  const savedResults = [];
  for (let i = 0; i < queue.length; i += 1) {
    await ensureBuilderMounted20s();
    const item = queue[i];
    const res = await deployCommandViaHardenedCDP(item);
    savedResults.push(res);
    console.log(`[DEPLOY ${i + 1}/${queue.length} /${item.name}]`, JSON.stringify(res));
  }

  // Final full-inventory post-save LZ audit
  const postInv = await scanBotGhostInventory();
  const staleRefs = findStaleV24AckRefsInInventory(postInv);
  const wikiItem = (postInv.slash || []).find((c) => c?.name === 'wiki');
  const wikiDecomp = wikiItem?.compressed_tree ? JSON.parse(LZString.decompressFromBase64(wikiItem.compressed_tree) || '[]') : [];
  const wikiButtons = wikiDecomp.filter((e) => e.type === 'advMessageButton').map((e) => e.id);
  const updItem = (postInv.slash || []).find((c) => c?.name === 'updates');
  const updDecomp = updItem?.compressed_tree ? JSON.parse(LZString.decompressFromBase64(updItem.compressed_tree) || '[]') : [];
  const updatesHasWikiBtn = updDecomp.some((e) => e.id === 'upds_btn_wiki_0');
  const updatesHasPage3Btn = updDecomp.some((e) => e.id === 'btn_upds_p3');
  const updVerSel = updDecomp.find((e) => e.id === 'sel_upds_ver');
  const updatesVersionChoices = updVerSel?.data?.data?.basic_options?.length || 0;

  const qtItem = (postInv.slash || []).find((c) => c?.name === 'quaytran');
  const qtDecomp = qtItem?.compressed_tree ? JSON.parse(LZString.decompressFromBase64(qtItem.compressed_tree) || '[]') : [];
  const ptItem = (postInv.slash || []).find((c) => c?.name === 'phaptuong');
  const ptDecomp = ptItem?.compressed_tree ? JSON.parse(LZString.decompressFromBase64(ptItem.compressed_tree) || '[]') : [];

  const exItem = (postInv.slash || []).find((c) => c?.name === 'exchange');
  const exDecomp = exItem?.compressed_tree ? JSON.parse(LZString.decompressFromBase64(exItem.compressed_tree) || '[]') : [];
  const exOptChoices = exDecomp.find((e) => e.id === 'opt_ma_qua')?.data?.data?.choices || [];
  const exSelValues = (exDecomp.find((e) => e.id === 'sel_ex_pack')?.data?.data?.basic_options || []).map((o) => o.value);
  const exchangeHas3Baits = ['bait_ngu_sac', 'bait_dan_huong', 'bait_huyet_long'].every(
    (b) => exOptChoices.includes(b) && exSelValues.includes(b),
  );

  const ccItem = (postInv.slash || []).find((c) => c?.name === 'cauca');
  const ccDecomp = ccItem?.compressed_tree ? JSON.parse(LZString.decompressFromBase64(ccItem.compressed_tree) || '[]') : [];

  console.log('[POST-SAVE AUDIT]', JSON.stringify({
    savedCount: savedResults.length,
    staleV24AckCount: staleRefs.length,
    staleRefs,
    wikiButtonCount: wikiButtons.length,
    updatesHasWikiBtn,
    updatesHasPage3Btn,
    updatesVersionChoices,
    quaytranElementCount: qtDecomp.length,
    phaptuongElementCount: ptDecomp.length,
    exchangeHas3Baits,
    exchangeOptChoiceCount: exOptChoices.length,
    exchangeSelectCount: exSelValues.length,
    caucaElementCount: ccDecomp.length,
  }, null, 2));

  if (
    staleRefs.length > 0
    || wikiButtons.length !== 7
    || !updatesHasWikiBtn
    || !updatesHasPage3Btn
    || updatesVersionChoices !== 19
    || qtDecomp.length < 30
    || ptDecomp.length < 25
    || !exchangeHas3Baits
    || ccDecomp.length !== 242
  ) {
    throw new Error(
      `Post-save verification failed: stale=${staleRefs.length}, wikiBtns=${wikiButtons.length}, updWiki=${updatesHasWikiBtn}, updP3=${updatesHasPage3Btn}, verChoices=${updatesVersionChoices}, qtEls=${qtDecomp.length}, ptEls=${ptDecomp.length}, exBaits=${exchangeHas3Baits}, caucaEls=${ccDecomp.length}`,
    );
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
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[deploy_v2_5_release_bump_botghost ERROR]', err?.message || String(err));
      process.exit(1);
    });
}
