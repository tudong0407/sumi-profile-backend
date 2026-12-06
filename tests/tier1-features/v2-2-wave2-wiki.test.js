import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { getCurrentQuanliSeason, getWeeklyHotTrend } from '../../src/data/v20ShopCatalog.js';
import { getQuanliLiveMeta } from '../../src/services/wikiMeService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const WIKI_DIR = path.join(ROOT, 'sumi-wiki');
const DATA_DIR = path.join(WIKI_DIR, 'data');
const TPL_DIR = path.join(ROOT, 'scripts', 'wiki_templates');

const ALL_HTML_FILES = [
  'index.html',
  'guides/index.html',
  'glossary/index.html',
  'commands/index.html',
  'quanli/index.html',
  'cauca/index.html',
  'me/index.html',
];

const ALL_TWELVE_DATA_FILES = [
  'meta_icons.json',
  'pets.json',
  'equipment.json',
  'domains.json',
  'quanli_shops.json',
  'pets_tastes.json',
  'fishing.json',
  'commands.json',
  'guides.json',
  'glossary.json',
  'roles_cosmetics.json',
  'changelogs.json',
];

function createMiniDom({
  pathname = '/',
  search = '',
  hash = '',
  portalPage = '',
  ids = [],
} = {}) {
  const byId = new Map();

  class FakeClassList {
    constructor(el) { this.el = el; this.set = new Set(); }
    add(...cls) { cls.forEach((c) => this.set.add(c)); }
    remove(...cls) { cls.forEach((c) => this.set.delete(c)); }
    toggle(c, force) {
      if (force === undefined) {
        if (this.set.has(c)) { this.set.delete(c); return false; }
        this.set.add(c); return true;
      }
      if (force) this.set.add(c); else this.set.delete(c);
      return Boolean(force);
    }
    contains(c) { return this.set.has(c); }
  }

  class FakeEl {
    constructor(tag = 'div', id = '') {
      this.tagName = String(tag).toUpperCase();
      this.id = id;
      this._innerHTML = '';
      this._textContent = '';
      this.value = '';
      this.dataset = {};
      this.style = {};
      this.attrs = {};
      this.options = [];
      this.selectedOptions = [];
      this.children = [];
      this.listeners = new Map();
      this.classList = new FakeClassList(this);
      this.scrollTop = 0;
      this.complete = true;
      this.naturalWidth = 100;
    }
    set innerHTML(v) { this._innerHTML = String(v ?? ''); }
    get innerHTML() { return this._innerHTML; }
    set textContent(v) { this._textContent = String(v ?? ''); this._innerHTML = this._textContent; }
    get textContent() { return this._textContent || this._innerHTML.replace(/<[^>]+>/g, ''); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    addEventListener(ev, fn) {
      if (!this.listeners.has(ev)) this.listeners.set(ev, []);
      this.listeners.get(ev).push(fn);
    }
    dispatch(ev, payload = {}) {
      const evt = { target: this, preventDefault() {}, stopPropagation() {}, ...payload };
      if (typeof this[`on${ev}`] === 'function') this[`on${ev}`](evt);
      for (const fn of (this.listeners.get(ev) || [])) fn(evt);
    }
    insertAdjacentHTML(_pos, html) {
      this._innerHTML += String(html || '');
      const optMatches = [...String(html || '').matchAll(/<option[^>]*value="([^"]*)"[^>]*>([^<]*)<\/option>/gi)];
      for (const m of optMatches) {
        this.options.push({ value: m[1], textContent: m[2] });
      }
    }
    querySelectorAll(sel) {
      if (sel === '[data-me-tab]') {
        const res = [];
        for (const m of this._innerHTML.matchAll(/data-me-tab="([^"]+)"/g)) {
          const b = new FakeEl('button');
          b.dataset.meTab = m[1];
          res.push(b);
        }
        return res;
      }
      if (sel === 'button' && this._innerHTML.includes('data-se="')) {
        const res = [];
        for (const m of this._innerHTML.matchAll(/data-se="([^"]+)"/g)) {
          const b = new FakeEl('button');
          b.dataset.se = m[1];
          res.push(b);
        }
        return res;
      }
      if (sel === '[data-se]') {
        return [];
      }
      return [];
    }
    querySelector(sel) {
      const m = String(sel || '').match(/^\[([a-z0-9_-]+)\]$/i);
      if (m && this._innerHTML.includes(m[1])) {
        return new FakeEl('button');
      }
      return null;
    }
    closest() { return null; }
    focus() {}
    select() {}
    click() { this.dispatch('click'); }
    remove() {}
    appendChild(ch) { this.children.push(ch); return ch; }
    scrollIntoView() {}
    getContext() {
      return {
        setTransform() {}, clearRect() {}, save() {}, restore() {},
        beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {},
      };
    }
  }

  const body = new FakeEl('body');
  body.dataset.portalPage = portalPage;
  for (const id of ids) {
    byId.set(id, new FakeEl('div', id));
  }

  const locationObj = {
    pathname,
    search,
    hash,
    href: `https://wiki.thodong.com${pathname}${search}${hash}`,
  };

  const doc = {
    body,
    activeElement: null,
    getElementById(id) {
      if (!byId.has(id)) return null;
      return byId.get(id);
    },
    ensureEl(id, tag = 'div') {
      if (!byId.has(id)) byId.set(id, new FakeEl(tag, id));
      return byId.get(id);
    },
    querySelector(sel) {
      if (sel === 'meta[name="sumi-wiki-v"]') return { content: 'test1234' };
      return null;
    },
    querySelectorAll() { return []; },
    createElement(tag) { return new FakeEl(tag); },
    addEventListener() {},
  };

  return { doc, body, byId, locationObj, FakeEl };
}

function loadAppInVm({
  pathname = '/',
  search = '',
  hash = '',
  portalPage = '',
  ids = [],
  fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({}) }),
} = {}) {
  const { doc, body, byId, locationObj } = createMiniDom({ pathname, search, hash, portalPage, ids });
  const appCode = fs.readFileSync(path.join(WIKI_DIR, 'app.js'), 'utf8')
    .replace(/\bboot\(\);\s*bootPortalExtras\(\)\.catch\([\s\S]*?\);\s*$/, '');

  const ctx = {
    window: {
      matchMedia: () => ({ matches: true }),
      addEventListener() {},
      innerWidth: 1280,
      innerHeight: 800,
      requestIdleCallback: (fn) => fn(),
    },
    document: doc,
    location: locationObj,
    history: {
      replaceState(_s, _t, url) {
        if (typeof url === 'string' && url.startsWith('#')) {
          locationObj.hash = url;
          locationObj.href = `https://wiki.thodong.com${locationObj.pathname}${locationObj.search}${locationObj.hash}`;
        }
      },
    },
    localStorage: { getItem: () => '0', setItem() {} },
    navigator: { clipboard: { writeText: async () => {} } },
    fetch: fetchImpl,
    Image: class { set src(_v) {} },
    requestAnimationFrame: (fn) => fn(),
    setTimeout: (fn) => { if (typeof fn === 'function') return 0; return 0; },
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    performance: { now: () => 1000 },
    URLSearchParams,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    RegExp,
    JSON,
    Promise,
    Error,
    encodeURIComponent,
    decodeURIComponent,
  };
  ctx.globalThis = ctx;

  vm.runInNewContext(
    `${appCode}\nthis.__exports = { STATE, renderPets, renderEquipment, renderDomains, renderQuanli, renderCaucaPage, initWikiAuth, renderAuthSlot, renderMePage, renderInlineMd, stripDiscordTags, getRelativeReturnTo, getQuanliWeekKeyClient, getCurrentVnSeasonId, getCurrentWeeklyTrendClient, getNextMondayMsClient, fmtCountdownMs, esc };`,
    ctx,
  );
  return { ctx, exports: ctx.__exports, doc, body, byId, locationObj };
}

test('1. commands.json has 71 commands matching BotGhost parity, unique ids, valid related & guide refs, and full 6-block modal schema', () => {
  const raw = fs.readFileSync(path.join(DATA_DIR, 'commands.json'), 'utf8');
  const parsed = JSON.parse(raw);
  const cmds = parsed.commands || [];

  assert.equal(cmds.length, 71, `Expected 71 commands, got ${cmds.length}`);

  const guides = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'guides.json'), 'utf8'));
  const validGuideAnchors = new Set([
    '/quanli/',
    '/cauca/',
    '/guides/',
    '/guides/#changelogs',
    ...(guides.categories || []).map((c) => `/guides/#${c.id}`),
  ]);

  const ids = new Set();
  for (const c of cmds) {
    assert.ok(c.id && typeof c.id === 'string', `Command missing id: ${c.name}`);
    assert.equal(ids.has(c.id), false, `Duplicate command id: ${c.id}`);
    ids.add(c.id);

    assert.ok(c.name?.startsWith('/') || c.name?.startsWith('@'), `Invalid command name: ${c.name}`);
    assert.ok(c.group, `Missing group on ${c.id}`);
    assert.ok(c.usage, `Missing usage on ${c.id}`);
    assert.ok(c.description, `Missing description on ${c.id}`);
    assert.ok(validGuideAnchors.has(c.guide), `Command ${c.id} has unmatched guide anchor: ${c.guide}`);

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
  assert.ok(byId.exp, 'Missing active /exp command');
  assert.ok(byId.reroll, 'Missing active /reroll command');
  assert.equal(/gộp hoàn toàn vào \/buff/i.test(JSON.stringify(byId.buff)), false);

  assert.deepEqual(byId.pet_role?.params.map((p) => `${p.name}:${p.required}`), ['user:true', 'nickname:true', 'removerole:false']);
  assert.equal(byId.pet_role?.components.length, 0);
  assert.equal(byId.top?.params[0]?.required, true);
  assert.match(byId.top?.params[0]?.desc || '', /chat.*voice/i);
  assert.deepEqual(byId.autosell?.params.map((p) => p.name), ['pham_pham', 'linh_pham', 'tien_pham', 'giu_mon_moi']);
  assert.equal(byId.autosell?.components.length, 0);
  assert.deepEqual(byId['sticky-set']?.params, []);
  assert.equal(byId['sticky-set']?.modals_storage?.modal_inputs.length, 4);

  assert.equal(byId.giveaway_create?.params[0]?.name, 'prize');
  assert.equal(byId.giveaway_create?.params[1]?.name, 'duration');
  assert.equal(byId.giveaway_create?.params.length, 21);
  assert.deepEqual(byId.giveaway_end?.params.map((p) => `${p.name}:${p.required}`), ['channel:false']);
  assert.deepEqual(byId.giveaway_cancel?.params.map((p) => `${p.name}:${p.required}`), ['channel:false']);
  assert.deepEqual(byId.giveaway_check?.params.map((p) => `${p.name}:${p.required}`), ['channel:false']);
  assert.deepEqual(byId.reroll?.params.map((p) => `${p.name}:${p.required}`), ['channel:false', 'count:false']);

  assert.deepEqual(byId.play?.params.map((p) => `${p.name}:${p.required}`), ['query:true', 'priority:false', 'source:false']);
  assert.deepEqual(byId.music?.params, []);
  assert.deepEqual(byId.queue?.params.map((p) => p.name), ['action', 'position']);
  assert.deepEqual(byId.sound?.params.map((p) => p.name), ['volume', 'preset']);

  assert.equal(byId.info?.usage, '/info <ma_id>');
  assert.equal(byId.info?.params[0]?.name, 'ma_id');
  assert.equal(byId.linhthu?.params[0]?.required, true);
  assert.equal(byId.upgrade?.params[0]?.required, true);
  assert.equal(byId.upgrade?.modals_storage?.modal_inputs.length, 0);
  assert.equal(byId.upgrade?.components.length, 5);
  assert.deepEqual(byId.enchant?.params.map((p) => p.name), ['loai', 'muc_tieu', 'loai_da']);
  assert.deepEqual(byId.linhvuc?.params.map((p) => p.name), ['hanh_dong', 'tab', 'ma_id', 'trang']);
  assert.deepEqual(byId.updates?.params, []);
  assert.match(byId.dismantle?.params[1]?.desc || '', /domain/i);
  assert.deepEqual(byId.inv?.components.map((x) => x.label), ['Bộ 1', 'Bộ 2', 'Bộ 3']);
  assert.match(byId.phapbao?.params[0]?.desc || '', /equipped/);
  assert.match(byId.phapbao?.params[1]?.desc || '', /rarity_desc.*power_desc.*slot/);
  assert.equal(byId.roles?.components[0]?.kind, 'button');
  assert.match(byId.dothach?.description || '', /40 loài Nguyên Thạch/);
  assert.match(byId.dothach?.description || '', /300 manh mối/);
  assert.match(JSON.stringify(byId.dothach?.components), /Mở Hộp Thần Thoại Cực Phẩm/);
  assert.match(byId.nhiemvu?.description || '', /5 Hợp Đồng Tuần/i);
  assert.equal(/Leo Tháp Tiếp/i.test(JSON.stringify(byId.nhiemvu?.components)), false);
  assert.match(byId.shop_dacbiet?.description || '', /16 món/);
  assert.equal(byId.shop_dacbiet?.modals_storage?.modal_inputs.length, 3);
  assert.equal(byId.tienhoa?.modals_storage?.modal_inputs.length, 5);
  assert.match(byId.explorer?.description || '', /0\.5%.*5%.*25%/);
  assert.match(JSON.stringify(byId.thuongtra?.components), /%Luck x 5/);
  assert.match(byId.coinflip?.params[1]?.desc || '', /Ngửa \/ Sấp/);
  assert.equal(byId.wiki?.components.length, 7);
  assert.match(JSON.stringify(byId.battle), /6 giờ/);
});

test('2. Zero stale command refs (/alchemy, /clan, /quest), tai xiu/doan so, Web Log 48h, Phong, or 45%/55% minigame leaks', () => {
  const strictTextFiles = [
    ...ALL_HTML_FILES.map((rel) => path.join(WIKI_DIR, rel)),
    ...['commands.json', 'guides.json', 'glossary.json', 'changelogs.json'].map((f) => path.join(DATA_DIR, f)),
  ];

  const forbiddenStrictRe = /(?<!assets)\/(?:alchemy|clan|quest)\b(?![/])|tài xỉu|đoán số|Web\s*Logs?\s*\(?48h\)?|48\s*giờ|\b45\s*%|\b55\s*%/iu;
  for (const filePath of strictTextFiles) {
    assert.equal(fs.existsSync(filePath), true, `Missing file for audit: ${filePath}`);
    const content = fs.readFileSync(filePath, 'utf8');
    const hit = content.match(forbiddenStrictRe);
    assert.equal(hit, null, `Forbidden string ${hit?.[0]} found in ${path.relative(ROOT, filePath)}`);
  }

  for (const f of fs.readdirSync(DATA_DIR).filter((x) => x.endsWith('.json'))) {
    const content = fs.readFileSync(path.join(DATA_DIR, f), 'utf8');
    const hit = content.match(/(?<!assets)\/(?:alchemy|clan|quest)\b(?![/])|tài xỉu|đoán số|Web\s*Logs?\s*48h/iu);
    assert.equal(hit, null, `Stale string ${hit?.[0]} found in sumi-wiki/data/${f}`);
  }

  const glossaryHtml = fs.readFileSync(path.join(WIKI_DIR, 'glossary', 'index.html'), 'utf8');
  const glossaryJson = fs.readFileSync(path.join(DATA_DIR, 'glossary.json'), 'utf8');
  assert.equal(/>Phong</i.test(glossaryHtml), false, 'Stale Phong element found in glossary/index.html SVG');
  assert.equal(/"id":"phong"/i.test(glossaryJson), false, 'Stale phong id found in glossary.json');
  assert.match(glossaryHtml, /Hỗn Độn/);
  assert.match(glossaryJson, /Hỗn Độn \/ Hư Không/);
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

test('4. All 7 HTML pages, _headers, meta descriptions, defer scripts, CSS modal/mobile rules, template parity, and 12-dataset dataHash', () => {
  const expectedHash = crypto
    .createHash('sha256')
    .update(Buffer.concat(ALL_TWELVE_DATA_FILES.map((f) => fs.readFileSync(path.join(DATA_DIR, f)))))
    .digest('hex')
    .slice(0, 8);

  const expectedPortalAttr = {
    'index.html': null,
    'guides/index.html': 'guides',
    'glossary/index.html': 'glossary',
    'commands/index.html': 'commands',
    'quanli/index.html': 'quanli',
    'cauca/index.html': 'cauca',
    'me/index.html': 'me',
  };

  for (const rel of ALL_HTML_FILES) {
    const html = fs.readFileSync(path.join(WIKI_DIR, rel), 'utf8');
    const metaMatch = html.match(/<meta\s+name="sumi-wiki-v"\s+content="([^"]+)"/i);
    assert.ok(metaMatch, `Missing meta sumi-wiki-v in ${rel}`);
    assert.equal(metaMatch[1], expectedHash, `dataHash mismatch in ${rel}`);
    assert.ok(html.includes('id="wiki-auth-slot"'), `Missing #wiki-auth-slot in ${rel}`);
    assert.ok(html.includes('/me/'), `Missing /me/ nav link in ${rel}`);
    assert.ok(html.includes('/cauca/'), `Missing /cauca/ nav link in ${rel}`);
    assert.match(html, /<meta\s+name="description"\s+content="[^"]+"/i, `Missing meta description in ${rel}`);
    assert.match(html, /<script\s+src="[^"]*app\.js\?v=[^"]+"\s+defer>/i, `Missing defer on app.js script in ${rel}`);

    const portalVal = expectedPortalAttr[rel];
    if (portalVal) {
      assert.ok(
        html.includes(`data-portal-page="${portalVal}"`),
        `Missing data-portal-page="${portalVal}" in ${rel}`,
      );
    }
  }

  const headersPath = path.join(WIKI_DIR, '_headers');
  assert.equal(fs.existsSync(headersPath), true, 'Missing sumi-wiki/_headers');
  const headersTxt = fs.readFileSync(headersPath, 'utf8');
  assert.match(headersTxt, /\/\*\.html[\s\S]*Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/);
  assert.match(headersTxt, /\/styles\.css[\s\S]*Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/);
  assert.match(headersTxt, /\/app\.js[\s\S]*Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/);

  const indexHtml = fs.readFileSync(path.join(WIKI_DIR, 'index.html'), 'utf8');
  assert.match(indexHtml, /id="panel-roles"\s+class="tab-panel hidden"/);
  assert.match(indexHtml, /id="panel-frames"\s+class="tab-panel hidden"/);

  const quanliHtml = fs.readFileSync(path.join(WIKI_DIR, 'quanli', 'index.html'), 'utf8');
  assert.match(quanliHtml, /\+6\.25% tỉ lệ Khách Quý/);
  assert.match(quanliHtml, /\+8\.75% tỉ lệ Khách Quý/);
  assert.equal(/Ver 2\.0 Pro/i.test(quanliHtml), false);

  const guides = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'guides.json'), 'utf8'));
  const rawEnglishBadges = new Set(['realms', 'pets', 'equipment', 'domains', 'battle', 'economy', 'explorer', 'roles']);
  for (const cat of guides.categories || []) {
    assert.equal(rawEnglishBadges.has(cat.badge), false, `Untranslated guide badge: ${cat.badge}`);
  }
  assert.ok(guides.categories[0]?.image_url?.startsWith('https://cdn.thodong.com/'));

  const changelogs = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'changelogs.json'), 'utf8'));
  const v17 = (changelogs.items || []).find((i) => i.version === '1.7');
  assert.equal(v17?.sections?.length, 6, `Expected 6 deduplicated sections in v1.7, got ${v17?.sections?.length}`);

  const rc = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'roles_cosmetics.json'), 'utf8'));
  for (const fid of ['frame_merchant_bronze', 'frame_merchant_jade', 'frame_merchant_sovereign']) {
    const fr = (rc.frames || []).find((f) => f.frame_id === fid);
    assert.ok(fr?.image_url?.startsWith('https://cdn.thodong.com/'), `Merchant frame ${fid} missing CDN url`);
  }

  const cssOut = fs.readFileSync(path.join(WIKI_DIR, 'styles.css'), 'utf8');
  const cssTpl = fs.readFileSync(path.join(TPL_DIR, 'styles.css'), 'utf8');
  const jsOut = fs.readFileSync(path.join(WIKI_DIR, 'app.js'), 'utf8');
  const jsTpl = fs.readFileSync(path.join(TPL_DIR, 'app.js'), 'utf8');
  assert.equal(cssOut, cssTpl, 'sumi-wiki/styles.css diverges from template');
  assert.equal(jsOut, jsTpl, 'sumi-wiki/app.js diverges from template');

  assert.match(cssOut, /\.modal-head\s*\{/);
  assert.match(cssOut, /\.modal-head\s+\.tag\s*\{/);
  assert.match(cssOut, /scroll-margin-top:\s*84px/);
  assert.match(cssOut, /overscroll-behavior:\s*contain/);
  assert.match(cssOut, /prefers-reduced-motion:\s*reduce/);
});

test('5. Client getCurrentVnSeasonId, getCurrentWeeklyTrendClient & getNextMondayMsClient match server across 2025-2027 timestamps', () => {
  const { exports: app } = loadAppInVm();
  const ql = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'quanli_shops.json'), 'utf8'));
  const trends = ql.weekly_trends || [];

  const testTimestamps = [
    '2025-01-05T16:59:00.000Z',
    '2025-01-05T17:01:00.000Z',
    '2025-06-15T16:59:30.000Z',
    '2025-06-15T17:00:30.000Z',
    '2025-12-28T16:59:00.000Z',
    '2025-12-28T17:01:00.000Z',
    '2026-01-04T16:59:00.000Z',
    '2026-01-04T17:01:00.000Z',
    '2026-07-19T16:59:00.000Z',
    '2026-07-19T17:01:00.000Z',
    '2026-12-06T16:59:00.000Z',
    '2026-12-06T17:01:00.000Z',
    '2026-12-13T16:59:00.000Z',
    '2026-12-13T17:01:00.000Z',
    '2027-03-07T16:59:00.000Z',
    '2027-03-07T17:01:00.000Z',
    '2027-11-21T16:59:00.000Z',
    '2027-11-21T17:01:00.000Z',
  ];

  for (const iso of testTimestamps) {
    const ms = Date.parse(iso);
    const actualSeason = app.getCurrentVnSeasonId(ms);
    const expectedSeason = getCurrentQuanliSeason(new Date(ms), 'auto').season_id;
    assert.equal(actualSeason, expectedSeason, `Season mismatch at ${iso}`);

    const actualTrend = app.getCurrentWeeklyTrendClient(trends, ms);
    const expectedTrend = getWeeklyHotTrend(new Date(ms));
    assert.equal(actualTrend?.id, expectedTrend?.id, `Trend mismatch at ${iso}`);

    const actualNextMonday = app.getNextMondayMsClient(ms);
    const expectedLive = getQuanliLiveMeta(new Date(ms));
    assert.equal(actualNextMonday, expectedLive.next_monday_ms, `next_monday_ms mismatch at ${iso}`);
    assert.ok(actualNextMonday > ms, `next_monday_ms must be strictly future at ${iso}`);
  }
});

test('6. Unified /quanli/ Season Hero Card removes duplicate banner, guards season_override="auto", renders Ca Truc Vang, and computes exact ROI outputs in VM', async () => {
  const ql = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'quanli_shops.json'), 'utf8'));
  const tastes = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'pets_tastes.json'), 'utf8'));
  const ids = [
    'ql-live-countdown', 'ql-maintenance-table', 'ql-wallet-rules', 'ql-active-shifts',
    'ql-costs-grid', 'ql-season-tabs', 'ql-season-banner', 'ql-shops', 'ql-ranks',
    'ql-titles-frames', 'ql-souvenirs', 'ql-taste-q', 'ql-taste-shop', 'ql-taste-species',
    'ql-taste-summary', 'ql-taste-out', 'ql-taste-pager',
    'roi-e', 'roi-r', 'roi-c', 'roi-e-val', 'roi-r-val', 'roi-c-val',
    'roi-slots', 'roi-mult', 'roi-rank', 'roi-season', 'roi-out', 'roi-rank-note',
  ];

  const fetchImpl = async (url) => {
    if (String(url).includes('/api/quanli/live-meta')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          week_key: '2026-12-07',
          season_override: 'auto',
          season: ql.seasons[0],
          weekly_hot_trend: ql.weekly_trends[0],
          countdown_ms: 86400000,
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  const { exports: app, byId } = loadAppInVm({ pathname: '/quanli/', portalPage: 'quanli', ids, fetchImpl });
  app.STATE.quanli = ql;
  app.STATE.tastes = tastes.map((t) => ({ ...t, _blob: `${t.pet_type} ${t.pet_name}`.toLowerCase() }));

  byId.get('roi-e').value = '5';
  byId.get('roi-r').value = '5';
  byId.get('roi-c').value = '5';
  byId.get('roi-slots').value = '4';
  byId.get('roi-season').value = '1.25';
  app.renderQuanli();

  await new Promise((r) => setTimeout(r, 20));

  const heroHtml = byId.get('ql-season-banner').innerHTML;
  assert.match(heroHtml, /is-unified-hero/);
  assert.equal(/Đang kích hoạt Season Override \(Admin\)/.test(heroHtml), false, 'season_override="auto" leaked override banner');
  assert.match(heroHtml, /Chu kỳ Tuần ISO 2026-12-07/);
  assert.match(heroHtml, /Xu Hướng Tuần Hiện Tại/);
  assert.match(byId.get('ql-active-shifts').innerHTML, /Ca Trực Vàng/);

  const roiDayRank1 = byId.get('roi-out').innerHTML;
  byId.get('roi-rank').value = '5';
  byId.get('roi-rank').dispatch('change');
  const roiDayRank5 = byId.get('roi-out').innerHTML;
  assert.equal(roiDayRank1, roiDayRank5, 'Changing rank must not alter LT/day via fake rankMult');
  assert.match(byId.get('roi-rank-note').innerHTML, /Hạng V/);
  assert.match(byId.get('ql-maintenance-table').innerHTML, /&lt;\s*70%/);
  assert.match(byId.get('ql-maintenance-table').innerHTML, /Lv\.1 - Lv\.14/);
});

test('7. initWikiAuth + Codex ownership filter filters owned vs missing items cleanly', async () => {
  const pets = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'pets.json'), 'utf8'));
  const ids = [
    'wiki-auth-slot', 'codex-index-bar', 'codex-own-filter',
    'pet-q', 'pet-el', 'pet-rar', 'pet-evo', 'pet-species', 'pet-sort', 'pet-view-form',
    'pet-summary', 'pet-grid', 'pet-pager', 'cnt-tab-pets',
  ];
  const ownedPetType = pets[0].pet_type;

  const fetchImpl = async (url) => {
    const s = String(url);
    if (s.includes('/api/auth/discord/session')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, configured: true, authenticated: true, user: { id: '123456789012345678', username: 'TestUser' } }) };
    }
    if (s.includes('/api/wiki/me')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          profile: { level: 50 },
          codex: {
            owned: {
              pets: { [ownedPetType]: { owned: true, is_evolved: false, is_hon_nguyen: false } },
              equipment: {},
              domains: {},
              frames: [],
              roles: [],
            },
            index_stats: {
              overall: { owned: 1, total: 900, pct: 0.11 },
              pets: { owned: 1, total: pets.length, pct: 0.43 },
              equipment: { owned: 0, total: 304, pct: 0 },
              domains: { owned: 0, total: 204, pct: 0 },
              frames: { owned: 0, total: 157, pct: 0 },
              roles: { owned: 0, total: 40, pct: 0 },
            },
          },
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  const { exports: app, byId } = loadAppInVm({ pathname: '/', portalPage: '', ids, fetchImpl });
  app.STATE.pets = pets.map((p) => ({ ...p, _blob: p.pet_name.toLowerCase() }));

  await app.initWikiAuth();
  assert.match(byId.get('wiki-auth-slot').innerHTML, /TestUser/);
  assert.match(byId.get('wiki-auth-slot').innerHTML, /Lv\.50/);

  app.STATE.ownFilter = 'owned';
  app.renderPets();
  assert.equal(app.STATE.filtered.pets.length, 1);
  assert.equal(app.STATE.filtered.pets[0].pet_type, ownedPetType);
  assert.match(byId.get('pet-summary').innerHTML, /Sở hữu: Đã sở hữu/);

  app.STATE.ownFilter = 'missing';
  app.renderPets();
  assert.equal(app.STATE.filtered.pets.length, pets.length - 1);
});

test('8. renderMePage handles unauth, auth_error, configured=false, API error retry, brand-new profile, 7 tabs, and XSS safety', () => {
  const ids = ['me-auth-notice', 'me-root', 'me-tab-panel', 'me-retry-btn'];

  // A. Unauthenticated with auth_error=user_fetch_failed -> relative return_to strips auth_error
  {
    const { exports: app, byId } = loadAppInVm({
      pathname: '/me/',
      search: '?auth_error=user_fetch_failed',
      portalPage: 'me',
      ids,
    });
    app.STATE.auth = { ok: true, configured: true, authenticated: false, user: null };
    app.renderMePage();
    assert.match(byId.get('me-auth-notice').innerHTML, /user_fetch_failed/);
    assert.match(byId.get('me-root').innerHTML, /return_to=%2Fme%2F/);
    assert.equal(/auth_error/.test(byId.get('me-root').innerHTML), false);
  }

  // B. configured === false -> clean maintenance notice without login CTA
  {
    const { exports: app, byId } = loadAppInVm({ pathname: '/me/', portalPage: 'me', ids });
    app.STATE.auth = { ok: true, configured: false, authenticated: false, user: null };
    app.renderMePage();
    assert.match(byId.get('me-root').innerHTML, /Đang Bảo Trì|Chờ Cấu Hình/);
    assert.equal(/\/api\/auth\/discord\/login/.test(byId.get('me-root').innerHTML), false);
  }

  // C. Authenticated but /api/wiki/me failed -> retry card
  {
    const { exports: app, byId } = loadAppInVm({ pathname: '/me/', portalPage: 'me', ids });
    app.STATE.auth = { ok: true, configured: true, authenticated: true, user: { id: '123456789012345678' } };
    app.STATE.me = null;
    app.STATE.meError = 'HTTP_503';
    app.renderMePage();
    assert.match(byId.get('me-root').innerHTML, /me-retry-btn/);
    assert.match(byId.get('me-root').innerHTML, /HTTP_503/);
  }

  // D. Brand-new + full 7 tabs + XSS escape verification
  const xssPayload = '<script>alert("xss")</script><img src=x onerror=alert(1)>';
  const { exports: app, byId } = loadAppInVm({ pathname: '/me/', portalPage: 'me', ids });
  app.STATE.auth = { ok: true, configured: true, authenticated: true, user: { id: '123456789012345678', global_name: xssPayload } };
  app.STATE.me = {
    ok: true,
    discord: { id: '123456789012345678', global_name: xssPayload },
    profile: {
      exists: false,
      level: 1,
      exp: 0,
      linh_thach: 500,
      farm_essence: 40,
      red_gold_crystals: 12,
      tower_floor: 0,
      power_score: 1200,
      active_loadout_slot: 1,
      active_pet: { pet_type: 'hoa_thach_nham_nham', pet_name: 'Hóa Thạch Nham Nham Thú', level: 1, star: 1, affection_tier: 2 },
      loadouts: [{ slot_index: 1, weapon_id: 'kiem_go', gem_id: null, soul_id: null }],
      inventory_summary: { evo_crystal: 2, hon_nguyen_dao_tinh: 1 },
    },
    alerts: [{ level: 'warn', title: xssPayload, detail: 'Alert test' }],
    farm: {
      auto_farm_active: false,
      summary: { total_plots: 1, ready: 0, needs_care: 1, wilted: 0, empty: 0 },
      plots: [{ slot_index: 1, plot_label: 'Linh Điền', computed_status: 'growing', needs_care: true, seed_name: 'Linh Thảo', summary: `<a:su_sparkle:123> **Cần tưới** ${xssPayload}` }],
    },
    explorer: {
      active_expeditions: [{ map_name: 'Đông Hải', pet_type: 'cuu_vi_hong_ho', pet_name: 'Cửu Vĩ Hồng Hồ', pet_power: 50000, map_power: 45000, duration_hours: 6, progress_pct: 50, remaining_ms: 10800000 }],
    },
    alchemy: {
      furnace_level: 2,
      slot2_unlocked: true,
      batches_today: 1,
      total_batches_completed: 9,
      furnaces: [
        { slot_index: 1, computed_status: 'brewing', recipe_name: 'Thanh Tâm Đan', ms_to_ready: 900000, protected_this_cycle: true },
        { slot_index: 2, computed_status: 'exploded', recipe_name: null, repair_until: new Date(Date.now() + 3600000).toISOString() },
      ],
    },
    quanli: {
      vacation_mode: false,
      merchant_score: 250,
      pet_wallet_lt: 4000,
      grace_free_lt: 1000,
      locked_pet_wallet_lt: 30000,
      guestbook_summary: { unique_count: 4, total_guestbook_slots: 32 },
      shops: [{
        slot_index: 1, shop_name: 'Tiệm Trà Sữa', rank_name: 'Hạng I', eff_level: 2, rep_level: 2, cap_level: 2,
        condition_pct: 95, projected_stored_lt: 320, cap_fill_pct: 40, cap_hours: 8, supply_active: false, supply_expired: true,
        recent_visits: [{ pet_name: 'Cửu Vĩ', tip_lt: 45 }],
      }],
    },
    codex: {
      index_stats: { overall: { owned: 10, total: 900, pct: 1.11 } },
    },
    tower_advisor: {
      floor_range: 'F501-F1000',
      archetypes: [{
        name: 'Boss Hỏa Viêm',
        threat: 'Đốt cháy DoT cao',
        counter_elements: ['Thủy'],
        avoid_elements: ['Kim'],
        tactic_note: 'Dùng khiên giải đốt',
        recommended: { pet: { pet_name: 'Băng Giao' }, weapon: { item_name: 'Hàn Băng Kiếm', enchant_grade: 'S' } },
      }],
    },
  };

  app.renderMePage();
  const rootHtml = byId.get('me-root').innerHTML;
  assert.equal(/<script>/i.test(rootHtml), false, 'Unescaped <script> tag in /me/ profile/alerts');
  assert.match(rootHtml, /&lt;script&gt;/);
  assert.match(rootHtml, /Tài khoản Discord của bạn chưa khởi tạo hồ sơ/);
  assert.match(rootHtml, /role="tab"/);
  assert.match(rootHtml, /Cần chăm sóc/);
  assert.equal(/\*\*Cần tưới\*\*/.test(rootHtml), false);

  for (const [tabKey, expectedRegex] of [
    ['explorer', /50\.000 \/ 45\.000/],
    ['alchemy', /Đang luyện[\s\S]*Đã bật Hộ Lò/],
    ['quanli', /Quỹ Ví Pet Khóa[\s\S]*30\.000 LT[\s\S]*Hết hạn Tiếp Tế[\s\S]*Cửu Vĩ \(\+45 LT\)/],
    ['inventory', /Xích Kim Tinh Thạch \(TT\)[\s\S]*Hồng Mông Tiến Hóa Tinh/],
    ['codex', /% Index Codex Cá Nhân/],
    ['tower', /class="me-threat-line">Đốt cháy DoT cao<\/p>/],
  ]) {
    app.STATE.meTab = tabKey;
    app.renderMePage();
    const html = byId.get('me-root').innerHTML;
    assert.match(html, expectedRegex, `Tab ${tabKey} missing expected content`);
  }

  // Verify renderInlineMd escapes XSS while converting markdown
  const mdOut = app.renderInlineMd(`**Hỗn Độn** \`/tienhoa\` *x1.2* ${xssPayload}`);
  assert.match(mdOut, /<strong>Hỗn Độn<\/strong>/);
  assert.match(mdOut, /<code>\/tienhoa<\/code>/);
  assert.match(mdOut, /<em>x1\.2<\/em>/);
  assert.equal(/<script>/i.test(mdOut), false);
});
