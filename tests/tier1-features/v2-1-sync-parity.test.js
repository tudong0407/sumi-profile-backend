import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { diffManifestKeys, verifyWikiManifestParity } from '../../scripts/sync_discord_and_wiki.mjs';

test('diffManifestKeys detects added, changed, and removed manifest entries', () => {
  const prev = {
    'assets/pets/a.webp': 'v2/11111111/assets/pets/a.webp',
    'assets/pets/b.webp': 'v2/22222222/assets/pets/b.webp',
    'assets/pets/old.webp': 'v2/33333333/assets/pets/old.webp',
  };
  const next = {
    'assets/pets/a.webp': 'v2/11111111/assets/pets/a.webp',
    'assets/pets/b.webp': 'v2/99999999/assets/pets/b.webp',
    'assets/pets/new.webp': 'v2/44444444/assets/pets/new.webp',
  };
  const diff = diffManifestKeys(prev, next);
  assert.deepEqual(diff.added, ['assets/pets/new.webp']);
  assert.deepEqual(diff.changed, ['assets/pets/b.webp']);
  assert.deepEqual(diff.removed, ['assets/pets/old.webp']);
});

test('verifyWikiManifestParity passes on matching URLs and catches stale CDN hashes', () => {
  const r2Manifest = JSON.parse(fs.readFileSync(path.resolve('src/config/r2_manifest.json'), 'utf8'));
  const liveParity = verifyWikiManifestParity(r2Manifest, path.resolve('sumi-wiki/data'));
  assert.equal(liveParity.ok, true, `Live wiki parity mismatches: ${JSON.stringify(liveParity.mismatches.slice(0, 5))}`);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-parity-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, 'pets.json'),
      JSON.stringify([{ pet_type: 'cuu_vi_hong_ho', icon_url: 'https://cdn.thodong.com/v2/deadbeef/assets/pets/cuu_vi_hong_ho_hon_nguyen_icon.webp' }]),
    );
    const bad = verifyWikiManifestParity(r2Manifest, tmpDir);
    assert.equal(bad.ok, false);
    assert.ok(bad.mismatches.length >= 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('GEMINI.md enforces Discord <-> Wiki Asset Parity Guardrail', () => {
  const geminiMdPath = 'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\GEMINI.md';
  const txt = fs.readFileSync(geminiMdPath, 'utf8');
  assert.match(txt, /Discord ↔ Wiki Asset Parity Guardrail/);
  assert.match(txt, /sync_discord_and_wiki\.mjs|npm run sync:assets/);
});
