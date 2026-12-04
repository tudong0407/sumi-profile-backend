import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyWikiManifestParity } from '../../scripts/sync_discord_and_wiki.mjs';
import { buildWikiPortalV21Command } from '../../scripts/deploy_v2_1_botghost.mjs';
import { validateGraph } from '../../scripts/ga_builder_lib.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const WIKI_DIR = path.join(ROOT, 'sumi-wiki');
const DATA_DIR = path.join(WIKI_DIR, 'data');

test('Full 5-section Web Wiki Portal HTML pages and JSON datasets exist', () => {
  const htmlRoutes = [
    path.join(WIKI_DIR, 'index.html'),
    path.join(WIKI_DIR, 'guides', 'index.html'),
    path.join(WIKI_DIR, 'glossary', 'index.html'),
    path.join(WIKI_DIR, 'commands', 'index.html'),
    path.join(WIKI_DIR, 'quanli', 'index.html'),
  ];
  for (const p of htmlRoutes) {
    assert.equal(fs.existsSync(p), true, `Missing HTML page: ${p}`);
  }

  const jsonDatasets = [
    'pets.json',
    'equipment.json',
    'domains.json',
    'quanli_shops.json',
    'guides.json',
    'glossary.json',
    'commands.json',
    'roles_cosmetics.json',
    'changelogs.json',
  ];
  for (const f of jsonDatasets) {
    const p = path.join(DATA_DIR, f);
    assert.equal(fs.existsSync(p), true, `Missing JSON dataset: ${p}`);
  }
});

test('Web Wiki covers all 10 Discord /wiki topics + V2.0/V2.1 features without secret leaks or typos', () => {
  const guidesRaw = fs.readFileSync(path.join(DATA_DIR, 'guides.json'), 'utf8');
  const glossaryRaw = fs.readFileSync(path.join(DATA_DIR, 'glossary.json'), 'utf8');
  const commandsRaw = fs.readFileSync(path.join(DATA_DIR, 'commands.json'), 'utf8');
  const rolesRaw = fs.readFileSync(path.join(DATA_DIR, 'roles_cosmetics.json'), 'utf8');
  const changelogsRaw = fs.readFileSync(path.join(DATA_DIR, 'changelogs.json'), 'utf8');
  const quanliRaw = fs.readFileSync(path.join(DATA_DIR, 'quanli_shops.json'), 'utf8');

  const combined = `${guidesRaw}\n${glossaryRaw}\n${commandsRaw}\n${rolesRaw}\n${changelogsRaw}\n${quanliRaw}`;
  const lower = combined.toLowerCase();

  // All 10 Discord /wiki topics + V2.0/V2.1 systems
  for (const kw of [
    'cảnh giới',
    '/tienhoa',
    '/quanli',
    'bảo dưỡng',
    '/testbuild',
    '/autoroll',
    'hồn nguyên',
    '/explorer',
    '/farm',
    '/luyendan',
    '/dungeon',
    '/linhmach',
    '/giatoc',
    '/marry',
    'ngũ hành',
    'hồng mông tiến hóa tinh',
  ]) {
    assert.ok(lower.includes(kw), `Web Wiki missing topic keyword: ${kw}`);
  }

  // Zero minigame 45%/55% secret leak & zero "Bình Tinh" typo
  assert.equal(/45\s*%\s*\/\s*55\s*%|tỷ lệ.*45%|tỷ lệ.*55%/i.test(combined), false, 'Minigame secret leaked');
  assert.equal(/Bình Tinh/i.test(combined), false, 'Found typo "Bình Tinh"');
});

test('Web Wiki JSON datasets match R2 manifest 100%', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'config', 'r2_manifest.json'), 'utf8'));
  const res = verifyWikiManifestParity(manifest, DATA_DIR);
  assert.equal(res.ok, true, JSON.stringify(res.mismatches.slice(0, 5)));
});

test('buildWikiPortalV21Command builds lightweight <20-element 5-LINK-button portal with 0 Unicode emojis', () => {
  const cmd = buildWikiPortalV21Command();
  const els = cmd.elements || cmd;
  assert.deepEqual(validateGraph(els), []);
  assert.ok(els.length < 20, `Expected < 20 elements, got ${els.length}`);
  const serialized = JSON.stringify(els);
  assert.equal(/[\u{1F300}-\u{1FAFF}]/u.test(serialized), false);
  for (const url of [
    'https://wiki.thodong.com/',
    'https://wiki.thodong.com/guides/',
    'https://wiki.thodong.com/glossary/',
    'https://wiki.thodong.com/commands/',
    'https://wiki.thodong.com/quanli/',
  ]) {
    assert.ok(serialized.includes(url), `Missing LINK url ${url}`);
  }
  const linkBtns = els.filter((e) => e.type === 'advMessageButton');
  assert.equal(linkBtns.length, 5);
  for (const b of linkBtns) {
    assert.equal(b.data?.data?.style, 'LINK');
    assert.match(String(b.data?.data?.URL || ''), /^https:\/\/wiki\.thodong\.com\//);
  }
});
