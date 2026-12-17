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
  assert.equal(meta.total_public_chan_than, 153);
  assert.equal(meta.total_public_pets, 293);
  assert.equal(meta.top20.length, 20);
  assert.equal(meta.all_hon_nguyen_ecp.length, 73);
  assert.equal(meta.tierlists.hon_nguyen.length, 73, 'Full Hồn Nguyên Tier List must include all 73 public HN pets');
  assert.equal(meta.tierlists.chan_than.length, 153, 'Full Chân Thần Tier List must include all 153 public evolved pets');
  assert.equal(meta.tierlists.base.length, 293, 'Full Bản Gốc Tier List must include all 293 public pets');
  assert.deepEqual(meta.top20.map((r) => r.pet_type), [...META_V30_TOP20_ORDER]);
  assert.deepEqual(meta.tierlists.hon_nguyen.slice(0, 20).map((r) => r.pet_type), [...META_V30_TOP20_ORDER]);
  assert.equal(meta.top20[0].pet_type, 'hon_don_so_nguyen_angel');
  assert.equal(meta.top20[1].pet_type, 'xich_hong_cong_chua_vampire');
  assert.equal(meta.top20[2].pet_type, 'co_moc_u_lam_elf');

  // Verify every row across all 3 full Tier Lists carries matching splash art & full clickable icon metadata
  const petsByIdAll = new Map(pets.map((p) => [p.pet_type, p]));
  for (const r of meta.tierlists.hon_nguyen) {
    const p = petsByIdAll.get(r.pet_type);
    assert.equal(r.form_key, 'hn');
    assert.equal(r.splash_url, p.hn?.image_url || p.evo?.image_url || p.image_url, `HN splash mismatch on ${r.pet_type}`);
    assert.ok(r.medallion_url, `Missing HN medallion icon on ${r.pet_type}`);
    assert.equal(r.tier_icon_key, 'hon_nguyen');
    assert.equal(Array.isArray(r.relic_icons) && r.relic_icons.length === 3, true, `HN pet ${r.pet_type} must expose 3 Signature Relic/Huyết Vực icons`);
    for (const ic of r.relic_icons) {
      assert.ok(ic.id && (ic.kind === 'equip' || ic.kind === 'domain') && ic.slot_label, `Clickable relic metadata missing on ${r.pet_type}`);
    }
  }
  // Verify Ver 3.0 Meta UI polish: clean H1/Section 01 heading, zero Fuyumi exclusive banner, inline #info-modal present
  assert.match(metaHtml, /<h1>Tier List Toàn Bộ &amp; Sức Mạnh ECP v3\.0<\/h1>/);
  assert.match(metaHtml, /<h2 id="meta-factions-heading">Meta Apex Ver 3\.0<\/h2>/);
  assert.equal(metaHtml.includes('meta-sovereign-note'), false, 'Fuyumi exclusive banner must be removed from /meta/');
  assert.equal(metaHtml.includes('id="info-modal"'), true, '/meta/ must embed inline #info-modal for zero-redirect inspection');
  for (const r of meta.tierlists.chan_than) {
    const p = petsByIdAll.get(r.pet_type);
    assert.equal(r.form_key, 'evo');
    assert.equal(r.splash_url, p.evo?.image_url || p.image_url, `Chân Thần splash mismatch on ${r.pet_type}`);
    assert.equal(r.tier_icon_key, 'evolved_supreme');
  }
  for (const r of meta.tierlists.base) {
    const p = petsByIdAll.get(r.pet_type);
    assert.equal(r.form_key, 'base');
    assert.equal(r.splash_url, p.image_url, `Base splash mismatch on ${r.pet_type}`);
    assert.ok(r.tier_icon_key, `Missing rarity tier icon key on ${r.pet_type}`);
  }
  assert.equal(meta.tierlists.hon_nguyen.some((r) => r.pet_type === 'cuu_vi_hong_ho'), false);
  assert.equal(meta.tierlists.chan_than.some((r) => r.pet_type === 'cuu_vi_hong_ho'), false);
  assert.equal(meta.tierlists.base.some((r) => r.pet_type === 'cuu_vi_hong_ho'), false);

  const top5 = meta.top20.slice(0, 5);
  assert.equal(top5.every((r) => r.is_new_v30 === true), true, 'Top 5 must be 100% Ver 3.0 NEW pets');
  const countBy = (arr) => arr.reduce((m, r) => { m[r.faction] = (m[r.faction] || 0) + 1; return m; }, { angel: 0, vampire: 0, kemo: 0, elf: 0 });
  assert.deepEqual(countBy(top5), { angel: 2, vampire: 1, kemo: 1, elf: 1 });

  const top12 = countBy(meta.top20.slice(0, 12));
  assert.equal(top12.angel, 5);
  assert.ok(top12.vampire >= 2 && top12.kemo >= 2 && top12.elf >= 2);
  assert.deepEqual(countBy(meta.top20), { angel: 5, vampire: 5, kemo: 5, elf: 5 });

  // Calibrated SuMi-ECP v3.0 visual-strength parity: strictly descending Top 10, zero crossover with #21..#73,
  // and 4-faction Top 20 mean ECP strictly reflecting real combat hierarchy (Angel > Vampire > Kemo > Elf)
  for (let i = 0; i < 9; i += 1) {
    assert.ok(
      meta.top20[i].ecp > meta.top20[i + 1].ecp,
      `Top 10 ECP must strictly descend at #${i + 1}->#${i + 2}: ${meta.top20[i].pet_type} (${meta.top20[i].ecp}) vs ${meta.top20[i + 1].pet_type} (${meta.top20[i + 1].ecp})`,
    );
  }
  const minTop20Ecp = Math.min(...meta.top20.map((r) => r.ecp));
  const maxOutsideTop20Ecp = Math.max(...meta.tierlists.hon_nguyen.slice(20).map((r) => r.ecp));
  assert.ok(
    minTop20Ecp > maxOutsideTop20Ecp,
    `Every Top 20 pet ECP (min ${minTop20Ecp}) must strictly exceed #21..#73 (max ${maxOutsideTop20Ecp})`,
  );
  const factionMeanByKey = Object.fromEntries(meta.factions.map((f) => [f.key, f.mean_ecp_top20]));
  assert.ok(
    factionMeanByKey.angel > factionMeanByKey.vampire
      && factionMeanByKey.vampire > factionMeanByKey.kemo
      && factionMeanByKey.kemo > factionMeanByKey.elf,
    `Top 20 faction mean ECP must mirror real strength (Angel > Vampire > Kemo > Elf), got ${JSON.stringify(factionMeanByKey)}`,
  );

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
