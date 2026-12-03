import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  getBootGitSha,
  getValidSyncTokens,
  verifySyncToken,
  performSelfUpdate,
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
