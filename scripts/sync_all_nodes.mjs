/**
 * scripts/sync_all_nodes.mjs
 * Autonomous dual-node deployer for SuMi physical nodes (TUF & Legacy).
 *
 * After `git push origin main`, triggers `POST /api/admin/self-update` on both
 * TUF and Legacy in parallel using the derived `x-sync-key` token, waits until
 * `/health` on both nodes reports the pushed `git_sha`, and purges runtime/render
 * caches across all nodes via `POST https://api.thodong.com/api/admin/invalidate-cache`.
 *
 * Usage:
 *   npm run sync:nodes
 *   node scripts/sync_all_nodes.mjs --no-purge --timeout-ms=45000
 */
import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv = process.argv.slice(2)) {
  let timeoutMs = 40_000;
  let purgeCache = true;
  let targetSha = '';
  for (const arg of argv) {
    if (arg === '--no-purge') purgeCache = false;
    else if (arg.startsWith('--timeout-ms=')) {
      const n = Number(arg.split('=')[1]);
      if (Number.isFinite(n) && n >= 5_000) timeoutMs = n;
    } else if (arg.startsWith('--sha=')) {
      targetSha = String(arg.split('=')[1] || '').trim().slice(0, 7);
    }
  }
  return { timeoutMs, purgeCache, targetSha };
}

function getLocalHeadSha() {
  return execFileSync('git', ['-c', 'safe.directory=*', '-C', REPO_ROOT, 'rev-parse', '--short=7', 'HEAD'], {
    encoding: 'utf8',
    windowsHide: true,
  }).trim();
}

function getSyncTokens(env = process.env) {
  const out = [];
  const add = (v) => {
    const s = String(v || '').trim();
    if (s && !out.includes(s)) out.push(s);
  };
  if (env.SUPABASE_KEY) {
    add(crypto.createHash('sha256').update(`sumi-sync:${String(env.SUPABASE_KEY).trim()}`).digest('hex'));
  }
  add(env.ADMIN_SYNC_SECRET);
  add(env.BACKEND_API_KEY);
  return out;
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 8_000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json, text };
  } catch (err) {
    return { ok: false, status: 0, json: null, text: '', error: err?.message || String(err) };
  } finally {
    clearTimeout(timer);
  }
}

const NODE_TARGETS = [
  {
    name: 'tuf',
    bases: ['http://127.0.0.1:3000', 'https://tuf.thodong.com'],
    healthUrl: 'https://tuf.thodong.com/health',
  },
  {
    name: 'legacy',
    bases: ['https://legacy.thodong.com', 'http://192.168.1.4:3000'],
    healthUrl: 'https://legacy.thodong.com/health',
  },
];

async function triggerNodeSelfUpdate(node, tokens) {
  let lastResult = null;
  for (const base of node.bases) {
    for (const token of tokens) {
      const r = await fetchJsonWithTimeout(
        `${base}/api/admin/self-update`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-sync-key': token,
          },
          body: JSON.stringify({ reason: 'agent-sync-nodes' }),
        },
        15_000,
      );
      lastResult = { base, status: r.status, ok: r.ok, body: r.json || r.text?.slice(0, 200), error: r.error || null };
      if (r.status === 200) {
        return lastResult;
      }
      if (r.status === 403 || r.status === 401) {
        continue; // try next sync token
      }
      if (r.status === 0 || r.status >= 520) {
        break; // node/base unreachable -> try next base URL
      }
      // 500 from git (e.g. locked binary or dubious ownership) -> return immediately with detail
      return lastResult;
    }
  }
  return lastResult || { base: node.bases[0], status: 0, ok: false, error: 'UNREACHABLE' };
}

async function pollNodeHealthUntilSha(node, targetSha, deadlineMs) {
  let last = null;
  while (Date.now() < deadlineMs) {
    for (const url of [node.healthUrl, `${node.bases[0]}/health`]) {
      const r = await fetchJsonWithTimeout(url, { method: 'GET' }, 4_000);
      if (r.ok && r.json) {
        last = {
          reachable: true,
          url,
          git_sha: r.json.git_sha || null,
          update_version: r.json.update_version || null,
          uptime: Math.round(Number(r.json.uptime || 0)),
        };
        if (last.git_sha === targetSha) {
          return { ...last, matched: true };
        }
        break;
      }
    }
    await new Promise((res) => setTimeout(res, 1_500));
  }
  return { ...(last || { reachable: false, git_sha: null }), matched: false };
}

async function purgeCaches() {
  const adminSecret = String(process.env.ROUTER_ADMIN_SECRET || process.env.BACKEND_API_KEY || '').trim();
  if (!adminSecret) return { skipped: true, reason: 'NO_ADMIN_SECRET' };
  const r = await fetchJsonWithTimeout(
    'https://api.thodong.com/api/admin/invalidate-cache',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminSecret}`,
        'x-sync-key': adminSecret,
      },
      body: JSON.stringify({ clearRuntimeConfig: true, clearRenderCaches: true }),
    },
    10_000,
  );
  return { status: r.status, body: r.json || r.text?.slice(0, 200), error: r.error || null };
}

async function main() {
  const opts = parseArgs();
  const targetSha = opts.targetSha || getLocalHeadSha();
  const tokens = getSyncTokens();
  if (tokens.length === 0) {
    console.error('[sync:nodes] Missing SUPABASE_KEY / ADMIN_SYNC_SECRET / BACKEND_API_KEY in .env');
    process.exit(1);
  }

  // 1. Trigger self-update in parallel across both physical nodes
  const triggerEntries = await Promise.all(
    NODE_TARGETS.map(async (node) => [node.name, await triggerNodeSelfUpdate(node, tokens)]),
  );
  const triggers = Object.fromEntries(triggerEntries);

  // Brief pause to let restarting processes exit cleanly before polling
  await new Promise((res) => setTimeout(res, 2_000));

  // 2. Poll /health on both nodes until they report targetSha
  const deadlineMs = Date.now() + opts.timeoutMs;
  const healthEntries = await Promise.all(
    NODE_TARGETS.map(async (node) => [node.name, await pollNodeHealthUntilSha(node, targetSha, deadlineMs)]),
  );
  const health = Object.fromEntries(healthEntries);

  // 3. Purge caches across active nodes
  const cachePurge = opts.purgeCache ? await purgeCaches() : { skipped: true };

  const allReachableMatched = NODE_TARGETS.every((n) => {
    const h = health[n.name];
    return !h.reachable || h.matched;
  });
  const anyMatched = NODE_TARGETS.some((n) => health[n.name]?.matched);

  const summary = {
    ok: allReachableMatched && anyMatched,
    targetSha,
    triggers,
    health,
    cachePurge,
  };
  console.log(JSON.stringify(summary, null, 2));
  process.exit(summary.ok ? 0 : 1);
}

main().catch((err) => {
  console.error('[sync:nodes] Fatal:', err?.message || err);
  process.exit(1);
});
