import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { getCurrentQuanliSeason } from '../../src/data/v20ShopCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const WIKI_DIR = path.join(ROOT, 'sumi-wiki');
const DATA_DIR = path.join(WIKI_DIR, 'data');

const ALL_HTML_FILES = [
  'index.html',
  'guides/index.html',
  'glossary/index.html',
  'commands/index.html',
  'quanli/index.html',
  'me/index.html',
];

const ALL_NINE_DATA_FILES = [
  'pets.json',
  'equipment.json',
  'domains.json',
  'quanli_shops.json',
  'commands.json',
  'guides.json',
  'glossary.json',
  'roles_cosmetics.json',
  'changelogs.json',
];

test('1. commands.json has >= 55 commands, unique ids, valid related refs, and full 6-block modal schema', () => {
  const raw = fs.readFileSync(path.join(DATA_DIR, 'commands.json'), 'utf8');
  const parsed = JSON.parse(raw);
  const cmds = parsed.commands || [];

  assert.ok(cmds.length >= 55, `Expected >= 55 commands, got ${cmds.length}`);

  const ids = new Set();
  for (const c of cmds) {
    assert.ok(c.id && typeof c.id === 'string', `Command missing id: ${c.name}`);
    assert.equal(ids.has(c.id), false, `Duplicate command id: ${c.id}`);
    ids.add(c.id);

    assert.ok(c.name?.startsWith('/'), `Invalid command name: ${c.name}`);
    assert.ok(c.group, `Missing group on ${c.id}`);
    assert.ok(c.usage, `Missing usage on ${c.id}`);
    assert.ok(c.description, `Missing description on ${c.id}`);
    assert.ok(c.guide, `Missing guide link on ${c.id}`);

    assert.ok(c.kpi && typeof c.kpi === 'object', `Missing kpi on ${c.id}`);
    for (const k of ['cooldown', 'daily_limit', 'cost_tax', 'requirement']) {
      assert.ok(typeof c.kpi[k] === 'string' && c.kpi[k].trim().length > 0, `Missing kpi.${k} on ${c.id}`);
    }

    assert.ok(Array.isArray(c.params), `params must be array on ${c.id}`);
    for (const p of c.params) {
      assert.ok(p.name && p.type && typeof p.required === 'boolean' && p.desc, `Malformed param on ${c.id}`);
    }

    assert.ok(Array.isArray(c.components), `components must be array on ${c.id}`);
    for (const comp of c.components) {
      assert.ok(comp.label && comp.kind && comp.style && comp.permission && comp.desc, `Malformed component on ${c.id}`);
    }

    assert.ok(c.modals_storage && typeof c.modals_storage === 'object', `Missing modals_storage on ${c.id}`);
    assert.ok(Array.isArray(c.modals_storage.modal_inputs), `modal_inputs must be array on ${c.id}`);
    assert.ok(Array.isArray(c.modals_storage.db_tables) && c.modals_storage.db_tables.length > 0, `db_tables required on ${c.id}`);
    assert.ok(typeof c.modals_storage.ram_cache === 'string' && c.modals_storage.ram_cache.length > 0, `ram_cache required on ${c.id}`);

    assert.ok(Array.isArray(c.pitfalls) && c.pitfalls.length >= 1, `pitfalls required on ${c.id}`);
    assert.ok(Array.isArray(c.related), `related must be array on ${c.id}`);
  }

  for (const c of cmds) {
    for (const relId of c.related) {
      assert.ok(ids.has(relId), `Command ${c.id} has invalid related command id: ${relId}`);
    }
  }

  const byId = Object.fromEntries(cmds.map((c) => [c.id, c]));
  assert.equal(byId.dungeon?.usage, '/dungeon');
  assert.deepEqual(byId.dungeon?.params, []);
  assert.equal(byId.equip?.usage, '/equip <ma_id>');
  assert.equal(byId.equip?.params?.length, 1);
  assert.match(byId.enchant?.description || '', /Linh Thú/i);
  assert.match(byId.enchant?.description || '', /Pháp Bảo/i);
  assert.match(byId.enchant?.description || '', /D\s*(?:→|->)\s*S/);
  assert.equal(/SSS/i.test(JSON.stringify(byId.enchant)), false);
  assert.match(JSON.stringify(byId.battle), /6 giờ/);
});

test('2. Zero stale command refs (/alchemy, /clan, /quest), tai xiu/doan so, Web Log 48h, or 45%/55% minigame leaks', () => {
  const strictTextFiles = [
    ...ALL_HTML_FILES.map((rel) => path.join(WIKI_DIR, rel)),
    ...['commands.json', 'guides.json', 'glossary.json', 'changelogs.json'].map((f) => path.join(DATA_DIR, f)),
  ];

  const forbiddenStrictRe = /\/alchemy\b|\/clan\b|\/quest\b|tài xỉu|đoán số|Web\s*Logs?\s*\(?48h\)?|48\s*giờ|\b45\s*%|\b55\s*%/iu;
  for (const filePath of strictTextFiles) {
    assert.equal(fs.existsSync(filePath), true, `Missing file for audit: ${filePath}`);
    const content = fs.readFileSync(filePath, 'utf8');
    const hit = content.match(forbiddenStrictRe);
    assert.equal(hit, null, `Forbidden string ${hit?.[0]} found in ${path.relative(ROOT, filePath)}`);
  }

  for (const f of fs.readdirSync(DATA_DIR).filter((x) => x.endsWith('.json'))) {
    const content = fs.readFileSync(path.join(DATA_DIR, f), 'utf8');
    const hit = content.match(/\/alchemy\b|\/clan\b|\/quest\b|tài xỉu|đoán số|Web\s*Logs?\s*48h/iu);
    assert.equal(hit, null, `Stale string ${hit?.[0]} found in sumi-wiki/data/${f}`);
  }
});

test('3. Zero Unicode pictograph emojis across ALL generated HTML/CSS/JS and ALL sumi-wiki/data/*.json', () => {
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  const codeFiles = [
    'styles.css',
    'app.js',
    ...ALL_HTML_FILES,
  ];
  for (const rel of codeFiles) {
    const txt = fs.readFileSync(path.join(WIKI_DIR, rel), 'utf8');
    const m = txt.match(emojiRe);
    assert.equal(m, null, `Unicode emoji ${m?.[0]} found in sumi-wiki/${rel}`);
  }
  for (const f of fs.readdirSync(DATA_DIR).filter((x) => x.endsWith('.json'))) {
    const txt = fs.readFileSync(path.join(DATA_DIR, f), 'utf8');
    const m = txt.match(emojiRe);
    assert.equal(m, null, `Unicode emoji ${m?.[0]} found in sumi-wiki/data/${f}`);
  }
});

test('4. All 6 HTML pages exist with correct data-portal-page, auth slot, /me nav, and identical 9-dataset dataHash', () => {
  const expectedHash = crypto
    .createHash('sha256')
    .update(Buffer.concat(ALL_NINE_DATA_FILES.map((f) => fs.readFileSync(path.join(DATA_DIR, f)))))
    .digest('hex')
    .slice(0, 8);

  const expectedPortalAttr = {
    'index.html': null,
    'guides/index.html': 'guides',
    'glossary/index.html': 'glossary',
    'commands/index.html': 'commands',
    'quanli/index.html': 'quanli',
    'me/index.html': 'me',
  };

  for (const rel of ALL_HTML_FILES) {
    const html = fs.readFileSync(path.join(WIKI_DIR, rel), 'utf8');
    const metaMatch = html.match(/<meta\s+name="sumi-wiki-v"\s+content="([^"]+)"/i);
    assert.ok(metaMatch, `Missing meta sumi-wiki-v in ${rel}`);
    assert.equal(metaMatch[1], expectedHash, `dataHash mismatch in ${rel}`);
    assert.ok(html.includes('id="wiki-auth-slot"'), `Missing #wiki-auth-slot in ${rel}`);
    assert.ok(html.includes('/me/'), `Missing /me/ nav link in ${rel}`);

    const portalVal = expectedPortalAttr[rel];
    if (portalVal) {
      assert.ok(
        html.includes(`data-portal-page="${portalVal}"`),
        `Missing data-portal-page="${portalVal}" in ${rel}`,
      );
    }
  }
});

test('5. Client getCurrentVnSeasonId matches v20ShopCatalog.getCurrentQuanliSeason 100% across 2025-2027 boundary timestamps', () => {
  const appJs = fs.readFileSync(path.join(WIKI_DIR, 'app.js'), 'utf8');
  const wkMatch = appJs.match(/function getQuanliWeekKeyClient\([\s\S]*?\n\}/);
  const seMatch = appJs.match(/function getCurrentVnSeasonId\([\s\S]*?\n\}/);
  assert.ok(wkMatch && seMatch, 'Missing getQuanliWeekKeyClient or getCurrentVnSeasonId in sumi-wiki/app.js');

  const ctx = {};
  vm.runInNewContext(`${wkMatch[0]}\n${seMatch[0]}\nthis.getSeason = getCurrentVnSeasonId;`, ctx);

  const testTimestamps = [
    '2025-01-05T16:59:00.000Z', // Sun 23:59 VN
    '2025-01-05T17:01:00.000Z', // Mon 00:01 VN
    '2025-06-15T16:59:30.000Z', // Sun 23:59:30 VN
    '2025-06-15T17:00:30.000Z', // Mon 00:00:30 VN
    '2025-12-28T16:59:00.000Z', // Sun 23:59 VN
    '2025-12-28T17:01:00.000Z', // Mon 00:01 VN
    '2026-01-04T16:59:00.000Z', // Sun 23:59 VN
    '2026-01-04T17:01:00.000Z', // Mon 00:01 VN
    '2026-07-19T16:59:00.000Z', // Sun 23:59 VN
    '2026-07-19T17:01:00.000Z', // Mon 00:01 VN
    '2026-12-06T16:59:00.000Z', // Sun 23:59 VN
    '2026-12-06T17:01:00.000Z', // Mon 00:01 VN
    '2026-12-13T16:59:00.000Z', // Sun 23:59 VN
    '2026-12-13T17:01:00.000Z', // Mon 00:01 VN
    '2027-03-07T16:59:00.000Z', // Sun 23:59 VN
    '2027-03-07T17:01:00.000Z', // Mon 00:01 VN
    '2027-11-21T16:59:00.000Z', // Sun 23:59 VN
    '2027-11-21T17:01:00.000Z', // Mon 00:01 VN
  ];

  for (const iso of testTimestamps) {
    const ms = Date.parse(iso);
    const actual = ctx.getSeason(ms);
    const expected = getCurrentQuanliSeason(new Date(ms), 'auto').season_id;
    assert.equal(actual, expected, `Season mismatch at ${iso}: client=${actual} vs server=${expected}`);
  }
});

test('6. ROI calculator removes fake rankMult and app.js fixes dataBase & dataVersionQuery', () => {
  const appJs = fs.readFileSync(path.join(WIKI_DIR, 'app.js'), 'utf8');
  assert.equal(/\*\s*rankMult\b/.test(appJs), false, 'Fake rankMult still present in ROI formula');
  assert.equal(/value="\$\{1 \+ i \* 0\.05\}"/.test(appJs), false, 'Fake 1 + i * 0.05 rank option still present');
  assert.match(appJs, /visitors\s*\*\s*avgTicket\s*\*\s*lvBonus\s*\*\s*petMult\s*\*\s*seasonMult/);
  assert.match(appJs, /document\.body\?\.dataset\?\.portalPage/);
  assert.match(appJs, /dataVersionQuery\(\)/);
});

test('7. quanli_shops.json includes merchant_titles, 3 frames, 5 souvenirs, weekly_trends, maintenance_tiers, and 54000 shop max upgrade costs', () => {
  const ql = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'quanli_shops.json'), 'utf8'));
  assert.ok(Array.isArray(ql.merchant_titles) && ql.merchant_titles.length === 4);
  assert.ok(Array.isArray(ql.frames) && ql.frames.length === 3);
  for (const fr of ql.frames) {
    assert.ok(fr.url && fr.url.startsWith('https://cdn.thodong.com/'), `Frame missing CDN url: ${fr.name}`);
  }
  assert.ok(Array.isArray(ql.souvenirs) && ql.souvenirs.length === 5);
  for (const sv of ql.souvenirs) {
    assert.ok(sv.icon_url && sv.icon_url.startsWith('https://cdn.thodong.com/'), `Souvenir missing CDN icon_url: ${sv.id}`);
  }
  assert.ok(Array.isArray(ql.weekly_trends) && ql.weekly_trends.length === 4);
  assert.ok(Array.isArray(ql.maintenance_tiers) && ql.maintenance_tiers.length === 5);

  const steps = ql.economy?.upgrade_step_costs || [];
  assert.equal(steps.length, 9);
  const axisSum = steps.reduce((a, b) => a + b, 0);
  assert.equal(axisSum, 18000);
  assert.equal(axisSum * 3, 54000);
  assert.equal(ql.economy?.per_shop_max_upgrade_lt, 54000);
  assert.ok(ql.economy?.pet_wallet_rules?.grace_free_lt_note?.includes('grace_free_lt'));
});
