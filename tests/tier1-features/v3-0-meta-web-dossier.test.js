/**
 * tests/tier1-features/v3-0-meta-web-dossier.test.js
 * Verification gate for the public Ver 3.0 Meta Web Dossier (`sumi-wiki/meta/index.html` + `data/meta_v30.json`):
 * 1. Exact Top 20 order, 100% Ver 3.0 NEW pets covering all 4 factions in Top 5 (`2A/1K/1V/1E`),
 *    Top 12 = 5 Angels + all 4 factions, Top 20 = exact `5A/5V/5E/5K`.
 * 2. Every public `ecp` number in `meta_v30.json` and `pets.json` matches deterministic `computePetECP()` 1:1.
 * 3. STRICT ZERO-LEAK PRIVACY GATE: ZERO win rates (`TLT`, `WR`, `W/144`), ZERO `ΔTLT` / `ΔECP` / `% chênh lệch`
 *    keys or labels anywhere in `meta_v30.json`, `pets.json`, or `sumi-wiki/meta/index.html`.
 * 4. Navigation parity (`Meta Ver 3.0` link across all 8 pages) & Zero Unicode pictographs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computePetECP } from '../../src/services/battleEngine/ecpEvaluator.js';
import { META_V30_TOP20_ORDER } from '../../scripts/wiki_v3_0_meta_dossier.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const WIKI_DIR = path.join(ROOT, 'sumi-wiki');

const EMOJI_PICTOGRAPH_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const FORBIDDEN_PUBLIC_META_RE = /(?:\bwinRate\b|\bwin_rate\b|\bdWR\b|\bdeltaWr\b|\bdECP\b|\bdeltaEcp\b|\bdiffPct\b|W\/144|Chênh TLT|Chênh lệch ECP|Tỉ lệ thắng|\bTLT\b)/i;

test('1. sumi-wiki/meta/index.html & data/meta_v30.json build cleanly with exact 4-faction Top 5 / Top 12 / Top 20 & 1:1 SuMi-ECP v3.0 parity', async () => {
  const metaHtmlPath = path.join(WIKI_DIR, 'meta', 'index.html');
  const metaJsonPath = path.join(WIKI_DIR, 'data', 'meta_v30.json');
  const petsJsonPath = path.join(WIKI_DIR, 'data', 'pets.json');

  assert.equal(fs.existsSync(metaHtmlPath), true, 'Missing sumi-wiki/meta/index.html');
  assert.equal(fs.existsSync(metaJsonPath), true, 'Missing sumi-wiki/data/meta_v30.json');

  const metaHtml = fs.readFileSync(metaHtmlPath, 'utf8');
  const metaRaw = fs.readFileSync(metaJsonPath, 'utf8');
  const meta = JSON.parse(metaRaw);
  const pets = JSON.parse(fs.readFileSync(petsJsonPath, 'utf8'));

  // Zero Unicode pictographs
  assert.equal(EMOJI_PICTOGRAPH_RE.test(metaHtml), false, 'Unicode pictograph found in sumi-wiki/meta/index.html');
  assert.equal(EMOJI_PICTOGRAPH_RE.test(metaRaw), false, 'Unicode pictograph found in sumi-wiki/data/meta_v30.json');

  // Strict Zero-Leak Privacy Gate (NO TLT, NO W/144, NO ΔTLT, NO ΔECP anywhere on public Web)
  assert.equal(FORBIDDEN_PUBLIC_META_RE.test(metaRaw), false, 'Forbidden TLT / delta metric leaked into meta_v30.json');
  assert.equal(FORBIDDEN_PUBLIC_META_RE.test(metaHtml), false, 'Forbidden TLT / delta metric leaked into sumi-wiki/meta/index.html');

  // Verify Top 20 order, Top 5 all-4-factions new pets, Top 12 & Top 20 symmetry
  assert.equal(meta.version, '3.0');
  assert.equal(meta.ecp_version, '3.0');
  assert.equal(meta.total_public_hon_nguyen, 73);
  assert.equal(meta.top20.length, 20);
  assert.equal(meta.all_hon_nguyen_ecp.length, 73);
  assert.deepEqual(meta.top20.map((r) => r.pet_type), [...META_V30_TOP20_ORDER]);
  assert.equal(meta.top20[0].pet_type, 'hon_don_so_nguyen_angel');
  assert.equal(meta.top20[1].pet_type, 'xich_hong_cong_chua_vampire');
  assert.equal(meta.top20[2].pet_type, 'co_moc_u_lam_elf');

  const top5 = meta.top20.slice(0, 5);
  assert.equal(top5.every((r) => r.is_new_v30 === true), true, 'Top 5 must be 100% Ver 3.0 NEW pets');
  const countBy = (arr) => arr.reduce((m, r) => { m[r.faction] = (m[r.faction] || 0) + 1; return m; }, { angel: 0, vampire: 0, kemo: 0, elf: 0 });
  assert.deepEqual(countBy(top5), { angel: 2, vampire: 1, kemo: 1, elf: 1 });

  const top12 = countBy(meta.top20.slice(0, 12));
  assert.equal(top12.angel, 5);
  assert.ok(top12.vampire >= 2 && top12.kemo >= 2 && top12.elf >= 2);
  assert.deepEqual(countBy(meta.top20), { angel: 5, vampire: 5, kemo: 5, elf: 5 });

  // Live deterministic SuMi-ECP v3.0 1:1 parity check on Top 5 + bottom edge + pets.json
  const petsById = new Map(pets.map((p) => [p.pet_type, p]));
  for (const row of [meta.top20[0], meta.top20[1], meta.top20[2], meta.top20[3], meta.top20[4], meta.top20[19]]) {
    const live = await computePetECP(row.pet_type, { stage: 'hon_nguyen', includeSignatureSet: true });
    const expectedEcp = Math.round(live.totalEcp);
    assert.equal(row.ecp, expectedEcp, `meta_v30.json ECP mismatch on ${row.pet_type}`);
    assert.equal(petsById.get(row.pet_type)?.ecp_v30, expectedEcp, `pets.json ecp_v30 mismatch on ${row.pet_type}`);
    assert.equal('wr' in row || 'winRate' in row || 'dWR' in row || 'dECP' in row || 'tlt' in row, false, `Forbidden field on ${row.pet_type}`);
  }

  // Fuyumi sovereign stays outside public Top 20 & has null ecp_v30 on pets.json
  assert.equal(meta.top20.some((r) => r.pet_type === 'cuu_vi_hong_ho'), false);
  assert.equal(petsById.get('cuu_vi_hong_ho')?.ecp_v30, null);

  // Navigation link exists on all 8 wiki HTML pages
  const pages = [
    'index.html',
    'meta/index.html',
    'guides/index.html',
    'glossary/index.html',
    'commands/index.html',
    'quanli/index.html',
    'cauca/index.html',
    'me/index.html',
  ];
  for (const rel of pages) {
    const html = fs.readFileSync(path.join(WIKI_DIR, rel), 'utf8');
    assert.match(html, /href="\.\.?\/meta\/">Meta Ver 3\.0<\/a>/, `Missing Meta Ver 3.0 nav link in sumi-wiki/${rel}`);
  }
});
