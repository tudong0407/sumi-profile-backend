import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  getBootGitSha,
  getValidSyncTokens,
  verifySyncToken,
  performSelfUpdate,
  healTrackedSrcDrift,
  __resetBootGitShaCacheForTests,
} from '../../src/services/autoSyncService.js';

test('verifySyncToken fails closed when no env secret is configured and validates sha256(SUPABASE_KEY)', () => {
  assert.deepEqual(getValidSyncTokens({}), []);
  assert.equal(verifySyncToken('anything', {}), false);
  assert.equal(verifySyncToken('', { SUPABASE_KEY: 'abc' }), false);

  const expected = crypto.createHash('sha256').update('sumi-sync:super_sb_secret').digest('hex');
  assert.equal(verifySyncToken(expected, { SUPABASE_KEY: 'super_sb_secret' }), true);
  assert.equal(verifySyncToken('super_sb_secret', { SUPABASE_KEY: 'super_sb_secret' }), false);
  assert.equal(verifySyncToken('custom_sync', { ADMIN_SYNC_SECRET: 'custom_sync' }), true);
});

test('getBootGitSha reads current HEAD commit short hash cleanly', () => {
  __resetBootGitShaCacheForTests();
  const sha = getBootGitSha();
  assert.match(sha, /^[0-9a-f]{7}$/i);
});

test('performSelfUpdate detects no-op when HEAD equals origin/main and skips exit', async () => {
  const calls = [];
  const fakeRunner = async (args) => {
    calls.push(args.join(' '));
    if (args[0] === 'rev-parse' && args[1] === 'HEAD') return { stdout: 'aaaaaaa1111111' };
    if (args[0] === 'fetch') return { stdout: '' };
    if (args[0] === 'rev-parse' && args[1] === 'origin/main') return { stdout: 'aaaaaaa1111111' };
    throw new Error(`Unexpected git call: ${args.join(' ')}`);
  };

  const res = await performSelfUpdate({ scheduleExit: false, runner: fakeRunner, bootSha: 'aaaaaaa' });
  assert.equal(res.ok, true);
  assert.equal(res.updated, false);
  assert.equal(res.restarting, false);
  assert.equal(res.after_sha, 'aaaaaaa');
  assert.equal(calls.some((c) => c.startsWith('pull')), false);

  const staleRes = await performSelfUpdate({ scheduleExit: false, runner: fakeRunner, bootSha: '0000000' });
  assert.equal(staleRes.ok, true);
  assert.equal(staleRes.updated, true);
  assert.equal(staleRes.before_sha, '0000000');
  assert.equal(staleRes.after_sha, 'aaaaaaa');
});

test('performSelfUpdate fast-forwards and triggers npm install only when package.json changed', async () => {
  let headCall = 0;
  let npmRan = 0;
  const fakeRunner = async (args) => {
    if (args[0] === 'rev-parse' && args[1] === 'HEAD') {
      headCall += 1;
      return { stdout: headCall === 1 ? '1111111aaaaaaa' : '2222222bbbbbbb' };
    }
    if (args[0] === 'fetch') return { stdout: '' };
    if (args[0] === 'rev-parse' && args[1] === 'origin/main') return { stdout: '2222222bbbbbbb' };
    if (args[0] === 'pull') return { stdout: 'Updating 1111111..2222222' };
    if (args[0] === 'diff') return { stdout: 'package.json\nsrc/server.js' };
    throw new Error(`Unexpected git call: ${args.join(' ')}`);
  };

  const res = await performSelfUpdate({
    scheduleExit: false,
    runner: fakeRunner,
    npmInstaller: async () => {
      npmRan += 1;
    },
  });
  assert.equal(res.ok, true);
  assert.equal(res.updated, true);
  assert.equal(res.before_sha, '1111111');
  assert.equal(res.after_sha, '2222222');
  assert.equal(res.deps_installed, true);
  assert.equal(npmRan, 1);
});

test('healTrackedSrcDrift & performSelfUpdate restore drifted src/ file even when marked assume-unchanged', async (t) => {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-autosync-'));
  const bareDir = path.join(baseDir, 'origin.git');
  const workDir = path.join(baseDir, 'work');
  t.after(() => {
    fs.rmSync(baseDir, { recursive: true, force: true });
  });

  const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
  fs.mkdirSync(bareDir, { recursive: true });
  fs.mkdirSync(workDir, { recursive: true });
  git(bareDir, ['init', '--bare', '-b', 'main']);
  git(workDir, ['init', '-b', 'main']);
  git(workDir, ['config', 'user.email', 'test@sumi.local']);
  git(workDir, ['config', 'user.name', 'SuMi Test']);
  git(workDir, ['remote', 'add', 'origin', bareDir]);

  const samplePath = path.join(workDir, 'src', 'sample.js');
  fs.mkdirSync(path.dirname(samplePath), { recursive: true });
  fs.writeFileSync(samplePath, "export const v = 'new';\n", 'utf8');
  git(workDir, ['add', 'src/sample.js']);
  git(workDir, ['commit', '-m', 'init']);
  git(workDir, ['push', '-u', 'origin', 'main']);

  const headSha = git(workDir, ['rev-parse', 'HEAD']).slice(0, 7);

  // Corrupt on-disk file to stale version AND hide it from git status via --assume-unchanged
  fs.writeFileSync(samplePath, "export const v = 'old';\n", 'utf8');
  git(workDir, ['update-index', '--assume-unchanged', 'src/sample.js']);

  // Direct heal check + full performSelfUpdate check
  const res = await performSelfUpdate({
    repoRoot: workDir,
    branch: 'main',
    reason: 'test-heal',
    scheduleExit: false,
    bootSha: headSha,
  });

  assert.equal(res.ok, true);
  assert.equal(res.updated, true);
  assert.deepEqual(res.healed_files, ['src/sample.js']);
  assert.equal(fs.readFileSync(samplePath, 'utf8').replace(/\r\n/g, '\n'), "export const v = 'new';\n");

  // Second run must be a clean no-op
  const second = await healTrackedSrcDrift(workDir, 'HEAD');
  assert.deepEqual(second, []);
});
