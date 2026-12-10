import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..', '..');

const DEFAULT_POLL_INTERVAL_MS = 60_000;
const GIT_TIMEOUT_MS = 12_000;
const NPM_TIMEOUT_MS = 90_000;

let syncInFlight = false;
let pollerTimer = null;
let cachedBootSha = null;

/**
 * Derive the deterministic 64-hex sync token from configured env secrets.
 * Fails closed (returns empty array) when no secret material is configured.
 */
export function getValidSyncTokens(env = process.env) {
  const tokens = [];
  const add = (val) => {
    const s = String(val || '').trim();
    if (s) tokens.push(s);
  };
  add(env.ADMIN_SYNC_SECRET);
  add(env.BACKEND_API_KEY);
  if (env.SUPABASE_KEY) {
    tokens.push(
      crypto.createHash('sha256').update(`sumi-sync:${String(env.SUPABASE_KEY).trim()}`).digest('hex'),
    );
  }
  return tokens;
}

/**
 * Constant-time token verification for self-update triggers.
 */
export function verifySyncToken(providedToken, env = process.env) {
  const provided = String(providedToken || '').trim();
  const validTokens = getValidSyncTokens(env);
  if (!provided || validTokens.length === 0) return false;
  const providedBuf = Buffer.from(provided, 'utf8');
  return validTokens.some((candidate) => {
    const candBuf = Buffer.from(candidate, 'utf8');
    return providedBuf.length === candBuf.length && crypto.timingSafeEqual(providedBuf, candBuf);
  });
}

async function runGit(args, repoRoot = DEFAULT_REPO_ROOT, timeout = GIT_TIMEOUT_MS) {
  const { stdout, stderr } = await execFileAsync('git', ['-c', 'safe.directory=*', '-C', repoRoot, ...args], {
    timeout,
    windowsHide: true,
  });
  return { stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() };
}

/**
 * Read current short commit SHA synchronously once at boot and cache it.
 */
export function getBootGitSha(repoRoot = DEFAULT_REPO_ROOT) {
  if (cachedBootSha) return cachedBootSha;
  try {
    const headPath = path.join(repoRoot, '.git', 'HEAD');
    const head = fs.readFileSync(headPath, 'utf8').trim();
    if (head.startsWith('ref: ')) {
      const refPath = path.join(repoRoot, '.git', head.slice(5).trim());
      if (fs.existsSync(refPath)) {
        cachedBootSha = fs.readFileSync(refPath, 'utf8').trim().slice(0, 7);
        return cachedBootSha;
      }
      const packedRefsPath = path.join(repoRoot, '.git', 'packed-refs');
      if (fs.existsSync(packedRefsPath)) {
        const refName = head.slice(5).trim();
        const line = fs.readFileSync(packedRefsPath, 'utf8')
          .split(/\r?\n/)
          .find((l) => l && !l.startsWith('#') && l.endsWith(` ${refName}`));
        if (line) {
          cachedBootSha = line.split(/\s+/)[0].slice(0, 7);
          return cachedBootSha;
        }
      }
    } else if (/^[0-9a-f]{7,40}$/i.test(head)) {
      cachedBootSha = head.slice(0, 7);
      return cachedBootSha;
    }
  } catch {
    // Fallback below
  }
  cachedBootSha = process.env.RENDER_GIT_COMMIT?.slice(0, 7) || 'unknown';
  return cachedBootSha;
}

export function __resetBootGitShaCacheForTests() {
  cachedBootSha = null;
}

const TRACKED_TEXT_SRC_EXT_RE = /\.(?:js|mjs|cjs|json|sql|css|html)$/i;

function readGitBlobsBatch(repoRoot, blobShas, timeout = GIT_TIMEOUT_MS) {
  if (!Array.isArray(blobShas) || blobShas.length === 0) return Promise.resolve(new Map());
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['-c', 'safe.directory=*', '-C', repoRoot, 'cat-file', '--batch'], {
      windowsHide: true,
    });
    const chunks = [];
    const errChunks = [];
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch {}
      reject(new Error('GIT_CAT_FILE_TIMEOUT'));
    }, timeout);

    child.stdout.on('data', (c) => chunks.push(c));
    child.stderr.on('data', (c) => errChunks.push(c));
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        return reject(new Error(Buffer.concat(errChunks).toString('utf8').trim() || `git cat-file exited ${code}`));
      }
      const out = Buffer.concat(chunks);
      const map = new Map();
      let offset = 0;
      while (offset < out.length) {
        const nl = out.indexOf(0x0a, offset);
        if (nl === -1) break;
        const header = out.subarray(offset, nl).toString('utf8').trim();
        offset = nl + 1;
        if (!header) continue;
        const parts = header.split(' ');
        if (parts.length >= 3 && parts[1] === 'blob') {
          const sha = parts[0];
          const size = Number(parts[2]);
          if (Number.isFinite(size) && size >= 0 && offset + size <= out.length) {
            map.set(sha, out.subarray(offset, offset + size));
            offset += size + 1; // trailing LF after each object
          } else {
            break;
          }
        }
      }
      resolve(map);
    });

    child.stdin.write(`${blobShas.join('\n')}\n`);
    child.stdin.end();
  });
}

/**
 * Compare actual on-disk bytes of tracked text code files under `src/` against Git tree blobs
 * (bypassing stat-cache, --assume-unchanged, --skip-worktree, or partial Windows unlink failures)
 * and atomically restore any drifted file to match `targetRef`.
 */
export async function healTrackedSrcDrift(repoRoot = DEFAULT_REPO_ROOT, targetRef = 'HEAD') {
  const { stdout } = await execFileAsync(
    'git',
    ['-c', 'safe.directory=*', '-C', repoRoot, 'ls-tree', '-r', targetRef, '--', 'src'],
    { timeout: GIT_TIMEOUT_MS, windowsHide: true, maxBuffer: 10 * 1024 * 1024 },
  );
  const entries = [];
  for (const line of String(stdout || '').split(/\r?\n/)) {
    if (!line) continue;
    const tabIdx = line.indexOf('\t');
    if (tabIdx === -1) continue;
    const meta = line.slice(0, tabIdx).trim().split(/\s+/);
    const relPath = line.slice(tabIdx + 1).trim();
    if (meta.length >= 3 && meta[1] === 'blob' && TRACKED_TEXT_SRC_EXT_RE.test(relPath)) {
      entries.push({ sha: meta[2], relPath });
    }
  }
  if (entries.length === 0) return [];

  const uniqueShas = [...new Set(entries.map((e) => e.sha))];
  const blobMap = await readGitBlobsBatch(repoRoot, uniqueShas);
  const healedFiles = [];

  for (const { sha, relPath } of entries) {
    const blobBuf = blobMap.get(sha);
    if (!blobBuf) continue;
    const fullPath = path.join(repoRoot, relPath);
    const expectedLf = blobBuf.toString('utf8').replace(/\r\n/g, '\n');
    let diskLf = null;
    try {
      if (fs.existsSync(fullPath)) {
        diskLf = fs.readFileSync(fullPath, 'utf8').replace(/\r\n/g, '\n');
      }
    } catch {
      diskLf = null;
    }
    if (diskLf !== expectedLf) {
      await runGit(['update-index', '--no-skip-worktree', '--no-assume-unchanged', '--', relPath], repoRoot).catch(() => {});
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, blobBuf);
      healedFiles.push(relPath);
    }
  }
  return healedFiles;
}

/**
 * Pull latest fast-forward commits from origin/main cleanly and schedule process restart when updated.
 */
export async function performSelfUpdate({
  repoRoot = DEFAULT_REPO_ROOT,
  branch = 'main',
  reason = 'manual',
  scheduleExit = true,
  exitDelayMs = 700,
  runner = runGit,
  npmInstaller = null,
  bootSha = getBootGitSha(repoRoot),
  healWorktree = (runner === runGit),
} = {}) {
  if (syncInFlight) {
    return {
      ok: false,
      busy: true,
      error: 'SYNC_IN_PROGRESS',
      message: 'Đang có tiến trình cập nhật khác chạy trên máy này.',
    };
  }
  syncInFlight = true;
  try {
    const { stdout: beforeFull } = await runner(['rev-parse', 'HEAD'], repoRoot);
    await runner(['fetch', 'origin', branch, '--quiet'], repoRoot);
    const { stdout: remoteFull } = await runner(['rev-parse', `origin/${branch}`], repoRoot);

    const staleProcess = Boolean(bootSha && bootSha !== 'unknown' && remoteFull.slice(0, 7) !== bootSha);
    if (beforeFull === remoteFull) {
      const healedFiles = healWorktree
        ? await healTrackedSrcDrift(repoRoot, `origin/${branch}`)
        : [];
      const needsRestart = staleProcess || healedFiles.length > 0;
      if (needsRestart && scheduleExit) {
        console.log(`[AutoSync] Restarting (${reason}) stale=${staleProcess} healed=${healedFiles.length}; exiting in ${exitDelayMs}ms...`);
        setTimeout(() => process.exit(0), exitDelayMs).unref();
      }
      return {
        ok: true,
        updated: needsRestart,
        reason,
        before_sha: staleProcess ? bootSha : beforeFull.slice(0, 7),
        after_sha: remoteFull.slice(0, 7),
        healed_files: healedFiles,
        restarting: Boolean(needsRestart && scheduleExit),
        message: healedFiles.length > 0
          ? `Đã tự vá ${healedFiles.length} file src/ lệch bản (${healedFiles.join(', ')}) tại ${remoteFull.slice(0, 7)}${scheduleExit ? ', đang tự khởi động lại...' : '.'}`
          : staleProcess
            ? `Code đã ở ${remoteFull.slice(0, 7)} (process cũ ${bootSha}), đang tự khởi động lại...`
            : 'Đã ở commit mới nhất trên main.',
      };
    }

    if (healWorktree) {
      await healTrackedSrcDrift(repoRoot, 'HEAD').catch(() => []);
    }
    await runner(['pull', '--ff-only', 'origin', branch], repoRoot);
    const { stdout: afterFull } = await runner(['rev-parse', 'HEAD'], repoRoot);
    const healedAfter = healWorktree
      ? await healTrackedSrcDrift(repoRoot, 'HEAD')
      : [];

    let depsInstalled = false;
    if (afterFull !== beforeFull) {
      const { stdout: changedFiles } = await runner(
        ['diff', '--name-only', beforeFull, afterFull],
        repoRoot,
      );
      const needsNpm = changedFiles
        .split(/\r?\n/)
        .some((f) => f === 'package.json' || f === 'package-lock.json');
      if (needsNpm) {
        if (npmInstaller) {
          await npmInstaller(repoRoot);
        } else {
          const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
          await execFileAsync(npmCmd, ['install', '--omit=dev'], {
            cwd: repoRoot,
            timeout: NPM_TIMEOUT_MS,
            windowsHide: true,
          });
        }
        depsInstalled = true;
      }
    }

    const updated = afterFull !== beforeFull || healedAfter.length > 0;
    if (updated && scheduleExit) {
      console.log(`[AutoSync] Updated (${reason}) ${beforeFull.slice(0, 7)} -> ${afterFull.slice(0, 7)} (healed=${healedAfter.length}); restarting process in ${exitDelayMs}ms...`);
      setTimeout(() => process.exit(0), exitDelayMs).unref();
    }

    return {
      ok: true,
      updated,
      reason,
      before_sha: beforeFull.slice(0, 7),
      after_sha: afterFull.slice(0, 7),
      deps_installed: depsInstalled,
      healed_files: healedAfter,
      restarting: Boolean(updated && scheduleExit),
      message: updated
        ? `Đã cập nhật ${beforeFull.slice(0, 7)} -> ${afterFull.slice(0, 7)}${scheduleExit ? ' và đang tự khởi động lại...' : ''}`
        : 'Không có thay đổi mới.',
    };
  } catch (err) {
    return {
      ok: false,
      updated: false,
      reason,
      error: 'SELF_UPDATE_FAILED',
      message: err?.stderr || err?.message || 'Lỗi git pull --ff-only',
    };
  } finally {
    syncInFlight = false;
  }
}

/**
 * Lightweight background poller for physical nodes (TUF / Legacy).
 * Disabled automatically on Render where GitHub deploys are managed by Render.
 */
export function startAutoSyncPoller({
  repoRoot = DEFAULT_REPO_ROOT,
  branch = 'main',
  intervalMs = DEFAULT_POLL_INTERVAL_MS,
} = {}) {
  if (pollerTimer) return pollerTimer;
  if (process.env.RENDER || String(process.env.AUTO_GIT_SYNC || 'true').toLowerCase() === 'false') {
    return null;
  }

  const tick = async () => {
    if (syncInFlight) return;
    try {
      const { stdout: localHead } = await runGit(['rev-parse', 'HEAD'], repoRoot);
      const { stdout: lsOut } = await runGit(['ls-remote', 'origin', `refs/heads/${branch}`], repoRoot);
      const remoteSha = (lsOut.split(/\s+/)[0] || '').trim();
      const bootSha = getBootGitSha(repoRoot);
      const isStaleBoot = Boolean(bootSha && bootSha !== 'unknown' && remoteSha && remoteSha.slice(0, 7) !== bootSha);
      if (remoteSha && ((localHead && remoteSha !== localHead) || isStaleBoot)) {
        const res = await performSelfUpdate({ repoRoot, branch, reason: 'auto-poll', scheduleExit: true });
        if (!res.ok) {
          console.warn('[AutoSync] Auto-poll update failed:', res.message);
        }
      }
    } catch (err) {
      console.warn('[AutoSync] Poll check skipped:', err.message);
    }
  };

  pollerTimer = setInterval(tick, intervalMs);
  pollerTimer.unref();
  console.log(`[AutoSync] Enabled on branch "${branch}" (poll every ${Math.round(intervalMs / 1000)}s).`);
  return pollerTimer;
}

export function stopAutoSyncPoller() {
  if (pollerTimer) {
    clearInterval(pollerTimer);
    pollerTimer = null;
  }
}
