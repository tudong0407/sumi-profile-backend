/**
 * scripts/purge_non_xianxia_emojis.mjs
 * SuMi Ver 2.5 (Task 1.1) — Non-Xianxia v1.0 Discord Application Emoji Purge
 *
 * Safely purges unused non-Xianxia v1.0 Discord Application emojis (`kawaii_*`, `fox_*`,
 * `ani_*`, `kitsune_*`, `sumi_*`) and unreferenced orphaned live Discord App emojis on
 * Application `916469360401453067` to free slots for SuMi Ver 2.5 expansion art.
 *
 * Transport (auto-detected):
 *   1. Direct Discord REST API if `DISCORD_TOKEN` or `BOT_TOKEN` is set in env / `.env`.
 *   2. BotGhost Dashboard proxy (`/api/dashboard/test_api_action` with `Bot {TOKEN_SECRET}`)
 *      over Edge CDP (`http://127.0.0.1:9222`), matching `apply_v2_4_discord_roles_and_icons.mjs`.
 *
 * Usage:
 *   node scripts/purge_non_xianxia_emojis.mjs                  (default: --dry-run live)
 *   node scripts/purge_non_xianxia_emojis.mjs --dry-run
 *   node scripts/purge_non_xianxia_emojis.mjs --dry-run --offline
 *   node scripts/purge_non_xianxia_emojis.mjs --apply
 *   node scripts/purge_non_xianxia_emojis.mjs --apply --min-free-slots 680
 *   node scripts/purge_non_xianxia_emojis.mjs --dry-run --all-botghost-backups
 */

import fs from 'node:fs';
import path from 'node:path';
import LZString from 'lz-string';
import WebSocket from 'ws';

globalThis.WebSocket = WebSocket;

export const APP_ID = '916469360401453067';
export const DISCORD_APP_EMOJI_LIMIT = 2000;
export const DEFAULT_MIN_FREE_SLOTS = 680; // protects all 28+ active refs while freeing >= 690 slots

export const TARGET_NON_XIANXIA_PREFIXES = [
  'kawaii_',
  'fox_',
  'ani_',
  'kitsune_',
  'sumi_',
];

export const PROTECTED_XIANXIA_PREFIXES = [
  'pet_',
  'item_',
  'weapon_',
  'gem_',
  'soul_',
  'domain_',
  'realm_',
  'sense_',
  'role_icon_',
  'ui_',
  'su_',
  'el_',
  'fish_',
  'bait_',
  'rod_',
  'quanli_',
  'ql_',
  'shop_',
  'frame_',
  'stone_',
  'pill_',
  'potion_',
  'food_',
  'dish_',
  'ring_',
  'egg_',
  'furnace_',
  'vein_',
  'tourn_',
  'dg_',
  'dungeon_',
  'card_',
  'coin_',
  'crash_',
  'slot_',
  'bond_',
  'seed_',
  'farm_',
  'gacha_',
  'explorer_',
  'upgrade_',
  'souvenir_',
  'v22_',
  'music_',
];

export const PROTECTED_XIANXIA_SUFFIXES = ['_hn', '_evo'];

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const CUSTOM_EMOJIS_PATH = path.join(REPO_ROOT, 'src', 'config', 'custom_emojis.json');
const ENV_PATH = path.join(REPO_ROOT, '.env');
const BRAIN_SCRATCH_DIR = 'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch';
const BACKUP_PATH = path.join(BRAIN_SCRATCH_DIR, 'discord_app_emojis_backup_before_v2_5.json');

const DELETE_PACE_MS = 480; // 350ms–500ms pacing
const FETCH_TIMEOUT_MS = 25000;
const EVAL_TIMEOUT_MS = 30000;
const MAX_RETRIES = 4;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function loadDotEnv() {
  if (!fs.existsSync(ENV_PATH)) return {};
  const out = {};
  const lines = fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const k = line.slice(0, eq).trim();
    let v = line.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (k) out[k] = v;
  }
  return out;
}

function getDirectBotToken() {
  const envFile = loadDotEnv();
  return (
    process.env.DISCORD_TOKEN ||
    process.env.BOT_TOKEN ||
    envFile.DISCORD_TOKEN ||
    envFile.BOT_TOKEN ||
    ''
  ).trim();
}

export function isTargetNonXianxiaName(name) {
  if (!name || typeof name !== 'string') return false;
  return TARGET_NON_XIANXIA_PREFIXES.some((p) => name.startsWith(p));
}

export function isExplicitlyProtectedXianxiaName(name) {
  if (!name || typeof name !== 'string') return false;
  if (PROTECTED_XIANXIA_PREFIXES.some((p) => name.startsWith(p))) return true;
  if (PROTECTED_XIANXIA_SUFFIXES.some((s) => name.endsWith(s))) return true;
  return false;
}

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walkFiles(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

function collectDecompressedTrees(obj, label, out = []) {
  if (!obj || typeof obj !== 'object') return out;
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      const item = obj[i];
      const itemLabel = (item && typeof item === 'object' && item.name) ? String(item.name) : `${label}[${i}]`;
      collectDecompressedTrees(item, itemLabel, out);
    }
    return out;
  }
  if (typeof obj.compressed_tree === 'string' && obj.compressed_tree.length > 0) {
    try {
      const decomp = LZString.decompressFromBase64(obj.compressed_tree);
      if (decomp) {
        out.push({
          label: `${label} (enabled=${obj.enabled !== false})`,
          enabled: obj.enabled !== false,
          text: decomp,
        });
      }
    } catch {
      // Ignore malformed compressed_tree
    }
  }
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === 'object') {
      collectDecompressedTrees(v, `${label}.${k}`, out);
    }
  }
  return out;
}

function recordRef(map, key, source) {
  if (!key) return;
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(source);
}

function scanTextForRefs(text, sourceLabel, knownKeys, idRefs, keyRefs) {
  if (!text || typeof text !== 'string') return;

  // 1. Snowflake IDs (15... 19-digit IDs and <a?:name:id> tags)
  for (const m of text.matchAll(/\b15[0-9]{17}\b/g)) {
    recordRef(idRefs, m[0], sourceLabel);
  }
  for (const m of text.matchAll(/<a?:([a-zA-Z0-9_]+):([0-9]+)>/g)) {
    recordRef(keyRefs, m[1], sourceLabel);
    recordRef(idRefs, m[2], sourceLabel);
  }

  // 2. Explicit helper calls: em('...'), emId('...'), emoji('...'), getEmojiEntry('...')
  for (const m of text.matchAll(/\b(?:em|emId|emoji|getEmojiEntry)\(\s*['"]([a-zA-Z0-9_]+)['"]/g)) {
    recordRef(keyRefs, m[1], sourceLabel);
  }

  // 3. Exact key mentions for any known target-prefix key (catches COLD_SLAY_EMOTES, arrays, objects)
  for (const key of knownKeys) {
    if (text.includes(key)) {
      recordRef(keyRefs, key, sourceLabel);
    }
  }
}

/**
 * Picks which BotGhost backup JSONs represent active live state vs older pre-v2.3 history.
 * Full snapshots contain `commands.slash` + `commands.custom_events` (~120+ trees);
 * partial snapshots (e.g. `botghost_v2_4_pre_apply_backup.json`) hold modified-command deltas.
 */
function classifyBotGhostBackupFiles() {
  const tmpDir = path.join(REPO_ROOT, 'tmp');
  const candidates = [];

  if (fs.existsSync(tmpDir)) {
    for (const f of fs.readdirSync(tmpDir)) {
      if (/^botghost_.*\.json$/i.test(f)) {
        const full = path.join(tmpDir, f);
        candidates.push({ file: full, name: f, mtimeMs: fs.statSync(full).mtimeMs });
      }
    }
  }
  if (fs.existsSync(BRAIN_SCRATCH_DIR)) {
    for (const f of fs.readdirSync(BRAIN_SCRATCH_DIR)) {
      if (/^botghost_.*\.json$/i.test(f)) {
        const full = path.join(BRAIN_SCRATCH_DIR, f);
        candidates.push({ file: full, name: f, mtimeMs: fs.statSync(full).mtimeMs });
      }
    }
  }

  const classified = candidates.map((c) => {
    let treeCount = 0;
    try {
      const parsed = JSON.parse(fs.readFileSync(c.file, 'utf8'));
      treeCount = collectDecompressedTrees(parsed, c.name).length;
    } catch {
      treeCount = 0;
    }
    return { ...c, treeCount, isFull: treeCount >= 50 };
  });

  classified.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const newestFull = classified.find((c) => c.isFull) || null;
  const activeFiles = [];
  const historicalFiles = [];

  for (const c of classified) {
    if (newestFull && c.file === newestFull.file) {
      activeFiles.push(c);
    } else if (!c.isFull && (!newestFull || c.mtimeMs >= newestFull.mtimeMs)) {
      activeFiles.push(c);
    } else {
      historicalFiles.push(c);
    }
  }

  return { all: classified, activeFiles, historicalFiles, newestFull };
}

export function buildActiveReferenceWhitelist(customEmojis, {
  liveBotGhostCommands = null,
  includeHistoricalBackups = false,
} = {}) {
  const idRefs = new Map();
  const keyRefs = new Map();
  const historicalIdRefs = new Map();
  const historicalKeyRefs = new Map();

  const targetKeys = Object.keys(customEmojis).filter((k) => isTargetNonXianxiaName(k));

  // 1. All files in src/** (except custom_emojis.json)
  const srcFiles = walkFiles(path.join(REPO_ROOT, 'src'))
    .filter((f) => path.resolve(f) !== path.resolve(CUSTOM_EMOJIS_PATH));

  // 2. scripts/deploy_v2_*.mjs
  const scriptsDir = path.join(REPO_ROOT, 'scripts');
  const deployV2Files = fs.existsSync(scriptsDir)
    ? fs.readdirSync(scriptsDir)
        .filter((f) => /^deploy_v2_.*\.mjs$/i.test(f))
        .map((f) => path.join(scriptsDir, f))
    : [];

  // 3. scripts/wiki_*/** + scripts/build_sumi_wiki.mjs
  const wikiFiles = [];
  if (fs.existsSync(scriptsDir)) {
    for (const ent of fs.readdirSync(scriptsDir, { withFileTypes: true })) {
      if (ent.isDirectory() && ent.name.startsWith('wiki_')) {
        wikiFiles.push(...walkFiles(path.join(scriptsDir, ent.name)));
      }
    }
    const buildWiki = path.join(scriptsDir, 'build_sumi_wiki.mjs');
    if (fs.existsSync(buildWiki)) wikiFiles.push(buildWiki);
  }

  const codeFiles = [...new Set([...srcFiles, ...deployV2Files, ...wikiFiles])];
  for (const f of codeFiles) {
    const rel = path.relative(REPO_ROOT, f);
    const txt = fs.readFileSync(f, 'utf8');
    scanTextForRefs(txt, rel, targetKeys, idRefs, keyRefs);
  }

  // 4. Live BotGhost commands from Redux (when CDP is connected)
  let liveTreeCount = 0;
  if (liveBotGhostCommands) {
    const trees = collectDecompressedTrees(liveBotGhostCommands, 'live_botghost_redux');
    liveTreeCount = trees.length;
    for (const t of trees) {
      if (!t.enabled) continue;
      scanTextForRefs(t.text, `liveBotGhost:${t.label}`, targetKeys, idRefs, keyRefs);
    }
  }

  // 5. BotGhost backup JSONs (raw + LZ-decompressed compressed_tree)
  const bgInfo = classifyBotGhostBackupFiles();
  const scanBackupInto = (entry, targetIdMap, targetKeyMap) => {
    const raw = fs.readFileSync(entry.file, 'utf8');
    scanTextForRefs(raw, `backup_raw:${entry.name}`, targetKeys, targetIdMap, targetKeyMap);
    try {
      const parsed = JSON.parse(raw);
      const trees = collectDecompressedTrees(parsed, entry.name);
      for (const t of trees) {
        if (!t.enabled) continue;
        scanTextForRefs(t.text, `backup_lz:${entry.name}::${t.label}`, targetKeys, targetIdMap, targetKeyMap);
      }
    } catch {
      // Ignore parse failure
    }
  };

  for (const entry of bgInfo.activeFiles) {
    scanBackupInto(entry, idRefs, keyRefs);
  }
  for (const entry of bgInfo.historicalFiles) {
    if (includeHistoricalBackups) {
      scanBackupInto(entry, idRefs, keyRefs);
    } else {
      scanBackupInto(entry, historicalIdRefs, historicalKeyRefs);
    }
  }

  return {
    idRefs,
    keyRefs,
    historicalIdRefs,
    historicalKeyRefs,
    scannedCodeFileCount: codeFiles.length,
    liveTreeCount,
    activeBackups: bgInfo.activeFiles.map((b) => `${b.name} (${b.treeCount} trees)`),
    historicalBackups: bgInfo.historicalFiles.map((b) => `${b.name} (${b.treeCount} trees)`),
  };
}

// =============================================================================
// Discord Transport Layer (Direct Token OR BotGhost Edge CDP Proxy)
// =============================================================================

async function createDirectDiscordTransport(token) {
  const request = async (method, apiPath, { allow404 = false } = {}) => {
    const url = `https://discord.com/api/v10${apiPath}`;
    let lastErr = null;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const res = await fetch(url, {
          method,
          headers: {
            Authorization: `Bot ${token}`,
            'Content-Type': 'application/json',
          },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });

        if (res.status === 429) {
          const data = await res.json().catch(() => ({}));
          const retryHeader = Number(res.headers.get('retry-after') || 0);
          const retryBody = Number(data?.retry_after || 0);
          const waitSec = Math.max(retryHeader, retryBody, 1.5);
          const waitMs = Math.ceil((waitSec + 0.5) * 1000);
          console.log(`  [429] Rate limited on ${method} ${apiPath}, waiting ${waitMs}ms (attempt ${attempt + 1}/${MAX_RETRIES + 1})...`);
          if (attempt < MAX_RETRIES) {
            await sleep(waitMs);
            continue;
          }
          throw new Error(`Discord 429 exhausted retries on ${method} ${apiPath}`);
        }

        if (res.status === 204) {
          return { status: 204, data: null };
        }
        if (allow404 && res.status === 404) {
          return { status: 404, data: null };
        }

        const data = await res.json().catch(() => null);
        if (res.status >= 500 && attempt < MAX_RETRIES) {
          lastErr = new Error(`Discord HTTP ${res.status} on ${method} ${apiPath}`);
          await sleep(1500);
          continue;
        }
        if (!res.ok) {
          throw new Error(`Discord API ${res.status} on ${method} ${apiPath}: ${JSON.stringify(data)}`);
        }
        return { status: res.status, data };
      } catch (err) {
        lastErr = err;
        const transient = /timeout|aborted|ECONNRESET|ETIMEDOUT|fetch failed|network/i.test(String(err?.message || err));
        if (transient && attempt < MAX_RETRIES) {
          console.log(`  [RETRY] Transient error on ${method} ${apiPath} (${err.message}), retrying...`);
          await sleep(1500);
          continue;
        }
        throw err;
      }
    }
    throw lastErr || new Error(`Exhausted retries for ${method} ${apiPath}`);
  };

  return {
    name: 'direct_token',
    async listAppEmojis() {
      const out = await request('GET', `/applications/${APP_ID}/emojis`);
      const items = out?.data?.items;
      if (!Array.isArray(items)) {
        throw new Error(`Unexpected GET /applications/${APP_ID}/emojis payload: ${JSON.stringify(out)}`);
      }
      return items;
    },
    async deleteAppEmoji(emojiId) {
      return request('DELETE', `/applications/${APP_ID}/emojis/${emojiId}`, { allow404: true });
    },
    async readLiveBotGhostCommands() {
      return null;
    },
    async close() {},
  };
}

async function createBotGhostCdpTransport() {
  const res = await fetch('http://127.0.0.1:9222/json/list', { signal: AbortSignal.timeout(5000) });
  const tabs = await res.json();
  let tab =
    tabs.find((t) => String(t.url || '').includes('botghost.com/dashboard')) ||
    tabs.find((t) => String(t.url || '').includes('botghost.com'));

  let openedNewTab = false;
  if (!tab?.webSocketDebuggerUrl) {
    const targetUrl = 'https://dashboard.botghost.com/dashboard/customcommands';
    const createRes = await fetch(
      `http://127.0.0.1:9222/json/new?${encodeURIComponent(targetUrl)}`,
      { method: 'PUT', signal: AbortSignal.timeout(10000) }
    );
    tab = await createRes.json();
    openedNewTab = true;
    console.log(`[CDP] Opened background BotGhost tab (${tab?.id || 'unknown'}) without stealing focus.`);
  }
  if (!tab?.webSocketDebuggerUrl) {
    throw new Error('Could not find or open BotGhost tab on Edge CDP 127.0.0.1:9222.');
  }

  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('CDP WS connect timeout (10s)')), 10000);
    ws.on('open', () => { clearTimeout(t); resolve(); });
    ws.on('error', (e) => { clearTimeout(t); reject(e); });
  });

  let seq = 1;
  const sendCdp = (method, params = {}, timeoutMs = EVAL_TIMEOUT_MS) => new Promise((resolve, reject) => {
    const id = seq++;
    const timer = setTimeout(() => {
      ws.off('message', handler);
      reject(new Error(`CDP ${method} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    const handler = (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.id === id) {
          clearTimeout(timer);
          ws.off('message', handler);
          if (msg.error) reject(new Error(JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch {
        // Ignore non-JSON frames
      }
    };
    ws.on('message', handler);
    ws.send(JSON.stringify({ id, method, params }));
  });

  await sendCdp('Emulation.setFocusEmulationEnabled', { enabled: true }, 10000);

  const evalJs = async (expression, timeoutMs = EVAL_TIMEOUT_MS) => {
    const result = await sendCdp(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      timeoutMs
    );
    if (result?.exceptionDetails) {
      throw new Error(`CDP Runtime.evaluate exception: ${JSON.stringify(result.exceptionDetails)}`);
    }
    return result?.result?.value;
  };

  if (openedNewTab) {
    let hydrated = false;
    for (let i = 0; i < 25; i++) {
      await sleep(1000);
      const state = await evalJs(`(() => {
        const rootEl = document.getElementById('root') || document.body;
        const rk = rootEl && Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
        if (!rk) return { ready: false };
        const q = [rootEl[rk]], seen = new Set();
        while (q.length) {
          const n = q.shift();
          if (!n || seen.has(n)) continue;
          seen.add(n);
          const st = n.memoizedProps?.store || (typeof n.stateNode?.getState === 'function' ? n.stateNode : null);
          if (st) {
            const botId = st.getState()?.data?.bot?.id || null;
            return { ready: Boolean(botId), botId };
          }
          if (n.child) q.push(n.child);
          if (n.sibling) q.push(n.sibling);
        }
        return { ready: false };
      })()`, 10000).catch(() => ({ ready: false }));
      if (state?.ready) {
        hydrated = true;
        break;
      }
    }
    if (!hydrated) {
      try { ws.close(); } catch {}
      throw new Error('Timed out waiting for newly opened BotGhost dashboard tab to hydrate.');
    }
  }

  const discordProxy = async (method, apiPath, { allow404 = false } = {}) => {
    const payload = JSON.stringify({
      bot_id: APP_ID,
      request_options: {
        method,
        url: `https://discord.com/api/v10${apiPath}`,
        headers: [{ key: 'Authorization', value: 'Bot {TOKEN_SECRET}' }],
        params: [],
        body: [],
        options: {
          excludeEmptyFields: true,
          replaceHeaders: true,
          failOnError: false,
        },
      },
    });

    let lastErr = null;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const expr = `(async () => {
          const r = await fetch('/api/dashboard/test_api_action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: ${JSON.stringify(payload)},
            signal: AbortSignal.timeout(${FETCH_TIMEOUT_MS})
          });
          const j = await r.json().catch(() => ({}));
          return {
            httpStatus: r.status,
            apiStatus: j?.api_data?.status ?? null,
            response: j?.api_data?.response ?? null,
            rawError: j?.error ?? null
          };
        })()`;
        const out = await evalJs(expr, EVAL_TIMEOUT_MS);

        if (out?.apiStatus === 429 || out?.httpStatus === 429) {
          const retryAfterSec = Number(out?.response?.retry_after || 2);
          const waitMs = Math.ceil((retryAfterSec + 0.5) * 1000);
          console.log(`  [429] Rate limited on ${method} ${apiPath}, waiting ${waitMs}ms (attempt ${attempt + 1}/${MAX_RETRIES + 1})...`);
          if (attempt < MAX_RETRIES) {
            await sleep(waitMs);
            continue;
          }
          throw new Error(`Discord 429 exhausted retries on ${method} ${apiPath}`);
        }

        if (allow404 && out?.apiStatus === 404) {
          return { status: 404, data: null };
        }

        if (method === 'GET' && (out?.response === null || out?.response === undefined)) {
          lastErr = new Error(
            `Transient empty proxy response on GET ${apiPath}: http=${out?.httpStatus} api=${out?.apiStatus} rawError=${JSON.stringify(out?.rawError)}`
          );
          if (attempt < MAX_RETRIES) {
            const waitMs = 1800 * (attempt + 1);
            console.log(`  [RETRY] Empty GET response on ${apiPath} (attempt ${attempt + 1}/${MAX_RETRIES + 1}), waiting ${waitMs}ms...`);
            await sleep(waitMs);
            continue;
          }
          throw lastErr;
        }

        if (out?.rawError && !out?.apiStatus && attempt < MAX_RETRIES) {
          lastErr = new Error(`Proxy rawError on ${method} ${apiPath}: ${JSON.stringify(out.rawError)}`);
          const waitMs = 1800 * (attempt + 1);
          console.log(`  [RETRY] Proxy rawError on ${method} ${apiPath} (${out.rawError}), waiting ${waitMs}ms...`);
          await sleep(waitMs);
          continue;
        }

        if (!out || (out.httpStatus >= 500 && attempt < MAX_RETRIES)) {
          lastErr = new Error(`Proxy HTTP ${out?.httpStatus} on ${method} ${apiPath}`);
          await sleep(1500);
          continue;
        }

        if (out.httpStatus >= 400 || (out.apiStatus && out.apiStatus >= 400)) {
          throw new Error(`Discord proxy error on ${method} ${apiPath}: http=${out.httpStatus} api=${out.apiStatus} resp=${JSON.stringify(out.response)}`);
        }
        return { status: out.apiStatus || out.httpStatus, data: out.response };
      } catch (err) {
        lastErr = err;
        const transient = /timeout|aborted|ECONNRESET|ETIMEDOUT|fetch failed/i.test(String(err?.message || err));
        if (transient && attempt < MAX_RETRIES) {
          console.log(`  [RETRY] Transient CDP error on ${method} ${apiPath} (${err.message}), retrying...`);
          await sleep(1500);
          continue;
        }
        throw err;
      }
    }
    throw lastErr || new Error(`Exhausted retries for ${method} ${apiPath}`);
  };

  return {
    name: 'botghost_cdp',
    async listAppEmojis() {
      const out = await discordProxy('GET', `/applications/${APP_ID}/emojis`);
      const items = out?.data?.items;
      if (!Array.isArray(items)) {
        throw new Error(`Unexpected GET /applications/${APP_ID}/emojis payload: ${JSON.stringify(out)}`);
      }
      return items;
    },
    async deleteAppEmoji(emojiId) {
      return discordProxy('DELETE', `/applications/${APP_ID}/emojis/${emojiId}`, { allow404: true });
    },
    async readLiveBotGhostCommands() {
      try {
        return await evalJs(`(() => {
          const rootEl = document.getElementById('root') || document.body;
          const rk = rootEl && Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
          if (!rk) return null;
          const q = [rootEl[rk]], seen = new Set();
          while (q.length) {
            const n = q.shift();
            if (!n || seen.has(n)) continue;
            seen.add(n);
            const st = n.memoizedProps?.store || (typeof n.stateNode?.getState === 'function' ? n.stateNode : null);
            if (st) {
              const cmds = st.getState()?.data?.bot?.commands || null;
              return cmds ? JSON.parse(JSON.stringify(cmds)) : null;
            }
            if (n.child) q.push(n.child);
            if (n.sibling) q.push(n.sibling);
          }
          return null;
        })()`, 15000);
      } catch {
        return null;
      }
    },
    async close() {
      try { ws.close(); } catch {}
    },
  };
}

async function openDiscordTransport() {
  const directToken = getDirectBotToken();
  if (directToken) {
    return createDirectDiscordTransport(directToken);
  }
  try {
    return await createBotGhostCdpTransport();
  } catch (err) {
    throw new Error(
      `No Discord transport available: neither DISCORD_TOKEN/BOT_TOKEN in .env/env nor Edge CDP on http://127.0.0.1:9222 is reachable (${err.message}). ` +
      `Launch Microsoft Edge with --remote-debugging-port=9222 logged into BotGhost Dashboard, or set DISCORD_TOKEN in .env.`
    );
  }
}

// =============================================================================
// Purge Planning & Execution
// =============================================================================

export function computePurgePlan({ liveEmojis, customEmojis, whitelist }) {
  const customById = new Map();
  const customByKey = new Map();
  for (const [key, val] of Object.entries(customEmojis)) {
    if (!val || !val.id) continue;
    customById.set(String(val.id), { key, ...val });
    customByKey.set(key, { key, ...val });
  }

  const isWhitelisted = (id, name, customKey = null) => {
    const reasons = [];
    if (id && whitelist.idRefs.has(String(id))) {
      reasons.push(...whitelist.idRefs.get(String(id)));
    }
    if (name && whitelist.keyRefs.has(name)) {
      reasons.push(...whitelist.keyRefs.get(name));
    }
    if (customKey && customKey !== name && whitelist.keyRefs.has(customKey)) {
      reasons.push(...whitelist.keyRefs.get(customKey));
    }
    return [...new Set(reasons)];
  };

  const toDelete = [];
  const protectedTargets = [];
  const keptNonTargets = [];
  const orphanedTargets = [];
  const orphanedProtected = [];
  const liveById = new Map();

  for (const emoji of liveEmojis) {
    const id = String(emoji.id);
    const name = String(emoji.name || '');
    liveById.set(id, emoji);

    const customEntry = customById.get(id) || null;
    const customKey = customEntry?.key || null;
    const refs = isWhitelisted(id, name, customKey);

    // Explicit Xianxia/RPG guard: NEVER delete
    if (isExplicitlyProtectedXianxiaName(name) || (customKey && isExplicitlyProtectedXianxiaName(customKey))) {
      keptNonTargets.push({ id, name, customKey, reason: 'xianxia_rpg_protected' });
      continue;
    }

    const matchesTargetPrefix = isTargetNonXianxiaName(name) || (customKey && isTargetNonXianxiaName(customKey));
    const isOrphan = !customEntry;

    if (matchesTargetPrefix) {
      if (refs.length > 0) {
        protectedTargets.push({ id, name, customKey, refs });
      } else {
        toDelete.push({ id, name, customKey, reason: 'non_xianxia_v1_prefix' });
      }
    } else if (isOrphan) {
      if (refs.length > 0) {
        orphanedProtected.push({ id, name, refs });
      } else {
        orphanedTargets.push({ id, name, customKey: null, reason: 'orphaned_live_not_in_custom_emojis' });
        toDelete.push({ id, name, customKey: null, reason: 'orphaned_live_not_in_custom_emojis' });
      }
    } else {
      keptNonTargets.push({ id, name, customKey, reason: 'xianxia_catalog' });
    }
  }

  // Also check any custom_emojis.json keys that are already absent from live Discord
  const absentFromLive = [];
  for (const [key, val] of Object.entries(customEmojis)) {
    if (!liveById.has(String(val.id))) {
      absentFromLive.push({ key, id: String(val.id), name: val.name });
    }
  }

  // Safety invariant check: zero whitelisted emojis in toDelete
  const whitelistedTouched = toDelete.filter((item) => isWhitelisted(item.id, item.name, item.customKey).length > 0);

  const liveCountBefore = liveEmojis.length;
  const projectedRemainingCount = liveCountBefore - toDelete.length;
  const projectedFreeSlots = DISCORD_APP_EMOJI_LIMIT - projectedRemainingCount;

  // Historical-only refs among toDelete (informational)
  const historicalOnlyAmongDeletes = toDelete.filter(
    (item) =>
      whitelist.historicalIdRefs.has(item.id) ||
      whitelist.historicalKeyRefs.has(item.name) ||
      (item.customKey && whitelist.historicalKeyRefs.has(item.customKey))
  );

  return {
    liveCountBefore,
    customCountBefore: Object.keys(customEmojis).length,
    toDelete,
    protectedTargets,
    keptNonTargets,
    orphanedTargets,
    orphanedProtected,
    absentFromLive,
    whitelistedTouched,
    historicalOnlyAmongDeletes,
    projectedRemainingCount,
    projectedFreeSlots,
  };
}

function printPlanSummary(plan, whitelist, { mode, minFreeSlots, includeHistoricalBackups }) {
  console.log(`\n=== SuMi Ver 2.5 Non-Xianxia Discord Emoji Purge [${mode}] ===`);
  console.log(`Scanned code files         : ${whitelist.scannedCodeFileCount}`);
  console.log(`Live BotGhost Redux trees  : ${whitelist.liveTreeCount}`);
  console.log(`Active BotGhost backups    : ${whitelist.activeBackups.join(', ') || '(none)'}`);
  console.log(`Historical backups (${includeHistoricalBackups ? 'INCLUDED' : 'info-only'}): ${whitelist.historicalBackups.length} file(s)`);
  console.log('------------------------------------------------------------------');
  console.log(`Live Discord App emojis    : ${plan.liveCountBefore} / ${DISCORD_APP_EMOJI_LIMIT} (free now: ${DISCORD_APP_EMOJI_LIMIT - plan.liveCountBefore})`);
  console.log(`custom_emojis.json entries : ${plan.customCountBefore}`);
  console.log(`Absent from live Discord   : ${plan.absentFromLive.length}`);
  console.log(`Kept Xianxia/RPG emojis    : ${plan.keptNonTargets.length}`);
  console.log(`Protected target emojis    : ${plan.protectedTargets.length} (actively referenced — NEVER deleted)`);
  console.log(`Protected orphaned emojis  : ${plan.orphanedProtected.length}`);
  console.log(`Targets queued for DELETE  : ${plan.toDelete.length} (non-Xianxia: ${plan.toDelete.length - plan.orphanedTargets.length}, unreferenced orphans: ${plan.orphanedTargets.length})`);
  console.log(`  (of which only in pre-v2.3 historical BotGhost backups: ${plan.historicalOnlyAmongDeletes.length})`);
  console.log(`Whitelisted touched check  : ${plan.whitelistedTouched.length} (MUST be 0)`);
  console.log(`Projected remaining live   : ${plan.projectedRemainingCount} / ${DISCORD_APP_EMOJI_LIMIT}`);
  console.log(`Projected FREE slots       : ${plan.projectedFreeSlots} (required >= ${minFreeSlots})`);

  if (plan.protectedTargets.length > 0) {
    console.log('\n[PROTECTED TARGETS — ACTIVE WHITELIST]');
    for (const p of plan.protectedTargets.sort((a, b) => a.name.localeCompare(b.name))) {
      const sample = p.refs.slice(0, 3).join(' | ');
      const extra = p.refs.length > 3 ? ` (+${p.refs.length - 3} more)` : '';
      console.log(`  KEEP ${p.name.padEnd(32)} (${p.id}) <- ${sample}${extra}`);
    }
  }

  // Breakdown of targets by prefix
  const byPrefix = {};
  for (const d of plan.toDelete) {
    const p = TARGET_NON_XIANXIA_PREFIXES.find((px) => d.name.startsWith(px) || (d.customKey && d.customKey.startsWith(px))) || 'orphan_other';
    byPrefix[p] = (byPrefix[p] || 0) + 1;
  }
  console.log('\n[DELETE BREAKDOWN BY PREFIX]');
  for (const [p, cnt] of Object.entries(byPrefix).sort()) {
    console.log(`  ${p.padEnd(18)} : ${cnt}`);
  }
}

function savePrePurgeBackup({ transportName, liveEmojis, customEmojis }) {
  fs.mkdirSync(path.dirname(BACKUP_PATH), { recursive: true });
  if (fs.existsSync(BACKUP_PATH)) {
    console.log(`[BACKUP] Preserving existing pre-purge backup at ${BACKUP_PATH}`);
    return;
  }
  const doc = {
    created_at: new Date().toISOString(),
    application_id: APP_ID,
    transport: transportName,
    live_count: liveEmojis.length,
    custom_emojis_count: Object.keys(customEmojis).length,
    live_emojis: liveEmojis,
    custom_emojis: customEmojis,
  };
  fs.writeFileSync(BACKUP_PATH, JSON.stringify(doc, null, 2) + '\n', 'utf8');
  console.log(`[BACKUP] Saved pre-purge backup (${liveEmojis.length} live emojis + ${Object.keys(customEmojis).length} custom_emojis) -> ${BACKUP_PATH}`);
}

function parseCliArgs(argv) {
  const apply = argv.includes('--apply');
  const offline = argv.includes('--offline');
  const includeHistoricalBackups = argv.includes('--all-botghost-backups');
  let minFreeSlots = DEFAULT_MIN_FREE_SLOTS;
  const minIdx = argv.indexOf('--min-free-slots');
  if (minIdx !== -1 && argv[minIdx + 1]) {
    const parsed = Number(argv[minIdx + 1]);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new Error(`Invalid --min-free-slots value: ${argv[minIdx + 1]}`);
    }
    minFreeSlots = Math.floor(parsed);
  }
  if (apply && offline) {
    throw new Error('--apply cannot be combined with --offline.');
  }
  return { apply, offline, includeHistoricalBackups, minFreeSlots };
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const customEmojis = JSON.parse(fs.readFileSync(CUSTOM_EMOJIS_PATH, 'utf8'));

  if (opts.offline) {
    const simulatedLive = Object.entries(customEmojis).map(([key, val]) => ({
      id: String(val.id),
      name: String(val.name || key),
      animated: Boolean(val.animated),
    }));
    const whitelist = buildActiveReferenceWhitelist(customEmojis, {
      liveBotGhostCommands: null,
      includeHistoricalBackups: opts.includeHistoricalBackups,
    });
    const plan = computePurgePlan({ liveEmojis: simulatedLive, customEmojis, whitelist });
    printPlanSummary(plan, whitelist, {
      mode: 'OFFLINE DRY-RUN (custom_emojis.json projection only)',
      minFreeSlots: opts.minFreeSlots,
      includeHistoricalBackups: opts.includeHistoricalBackups,
    });

    if (plan.whitelistedTouched.length > 0) {
      console.error(`\n[GATE FAILED] ${plan.whitelistedTouched.length} whitelisted emoji(s) appeared in delete list!`);
      process.exit(2);
    }
    if (plan.projectedFreeSlots < opts.minFreeSlots) {
      console.error(
        `\n[GATE FAILED] Projected free slots (${plan.projectedFreeSlots}) < required minimum (${opts.minFreeSlots}). ` +
        `Zero mutations performed.`
      );
      process.exit(3);
    }
    console.log('\n[OFFLINE DRY-RUN PASS] Gate satisfied. Run without --offline to verify against live Discord.');
    return;
  }

  const transport = await openDiscordTransport();
  try {
    console.log(`[TRANSPORT] Connected to Discord Application ${APP_ID} via ${transport.name}.`);
    const liveEmojis = await transport.listAppEmojis();
    const liveBotGhostCommands = await transport.readLiveBotGhostCommands();

    savePrePurgeBackup({ transportName: transport.name, liveEmojis, customEmojis });

    const whitelist = buildActiveReferenceWhitelist(customEmojis, {
      liveBotGhostCommands,
      includeHistoricalBackups: opts.includeHistoricalBackups,
    });
    const plan = computePurgePlan({ liveEmojis, customEmojis, whitelist });
    printPlanSummary(plan, whitelist, {
      mode: opts.apply ? 'LIVE APPLY' : 'LIVE DRY-RUN',
      minFreeSlots: opts.minFreeSlots,
      includeHistoricalBackups: opts.includeHistoricalBackups,
    });

    if (plan.whitelistedTouched.length > 0) {
      throw new Error(`SAFETY ABORT: ${plan.whitelistedTouched.length} whitelisted emoji(s) in delete queue!`);
    }

    if (plan.projectedFreeSlots < opts.minFreeSlots) {
      const msg =
        `SAFETY GATE NOT MET: projectedFreeSlots=${plan.projectedFreeSlots} < required ${opts.minFreeSlots} ` +
        `(liveBefore=${plan.liveCountBefore}, deletable=${plan.toDelete.length}, protectedTargets=${plan.protectedTargets.length}).`;
      if (opts.apply) {
        throw new Error(`${msg} Aborting --apply with 0 deletions.`);
      } else {
        console.error(`\n[DRY-RUN GATE FAILED] ${msg}`);
        process.exit(3);
      }
    }

    if (!opts.apply) {
      console.log('\n[LIVE DRY-RUN PASS] Safety gates passed (0 whitelisted touched, free slots sufficient). Pass --apply to execute.');
      return;
    }

    // LIVE --apply
    console.log(`\n[APPLY] Deleting ${plan.toDelete.length} unused non-Xianxia/orphaned emoji(s) with ${DELETE_PACE_MS}ms pacing...`);
    const deletedIds = new Set();
    const failedDeletes = [];

    for (let i = 0; i < plan.toDelete.length; i++) {
      const item = plan.toDelete[i];
      try {
        const res = await transport.deleteAppEmoji(item.id);
        deletedIds.add(item.id);
        const statusTag = res.status === 404 ? '404_ALREADY_GONE' : 'DELETED';
        if ((i + 1) % 20 === 0 || i === 0 || i === plan.toDelete.length - 1) {
          console.log(`  [${String(i + 1).padStart(3, '0')}/${plan.toDelete.length}] ${statusTag} ${item.name} (${item.id})`);
        }
      } catch (err) {
        failedDeletes.push({ ...item, error: err.message });
        console.error(`  [FAIL ${i + 1}/${plan.toDelete.length}] ${item.name} (${item.id}): ${err.message}`);
      }
      if (i < plan.toDelete.length - 1) {
        await sleep(DELETE_PACE_MS);
      }
    }

    // Re-fetch live Discord App emojis to verify exact remaining state
    const liveAfter = await transport.listAppEmojis();
    const liveAfterIdSet = new Set(liveAfter.map((e) => String(e.id)));

    // Remove ONLY keys that were actually deleted or are confirmed absent from live Discord
    const nextCustomEmojis = {};
    let removedKeysCount = 0;
    for (const [key, val] of Object.entries(customEmojis)) {
      const id = String(val?.id || '');
      if (deletedIds.has(id) || !liveAfterIdSet.has(id)) {
        removedKeysCount++;
        continue;
      }
      nextCustomEmojis[key] = val;
    }

    fs.writeFileSync(CUSTOM_EMOJIS_PATH, JSON.stringify(nextCustomEmojis, null, 2) + '\n', 'utf8');

    const liveFreeAfter = DISCORD_APP_EMOJI_LIMIT - liveAfter.length;
    const customCountAfter = Object.keys(nextCustomEmojis).length;
    console.log('\n=== LIVE APPLY VERIFICATION ===');
    console.log(`Deleted on Discord         : ${deletedIds.size} (failed: ${failedDeletes.length})`);
    console.log(`Removed from custom_emojis : ${removedKeysCount}`);
    console.log(`Live Discord App emojis    : ${liveAfter.length} / ${DISCORD_APP_EMOJI_LIMIT} (FREE SLOTS: ${liveFreeAfter})`);
    console.log(`custom_emojis.json count   : ${customCountAfter}`);
    console.log(`Live <-> JSON parity       : ${liveAfter.length === customCountAfter ? 'EXACT MATCH' : `DIFF (${liveAfter.length - customCountAfter})`}`);

    if (failedDeletes.length > 0) {
      throw new Error(`${failedDeletes.length} emoji deletion(s) failed.`);
    }
    if (liveFreeAfter < opts.minFreeSlots) {
      throw new Error(`Post-purge free slots (${liveFreeAfter}) < required minimum (${opts.minFreeSlots}).`);
    }
  } finally {
    await transport.close();
  }
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase().endsWith('purge_non_xianxia_emojis.mjs');

if (isDirectRun) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[purge_non_xianxia_emojis] ERROR:', err?.message || err);
      process.exit(1);
    });
}
