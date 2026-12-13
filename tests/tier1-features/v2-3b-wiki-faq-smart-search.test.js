import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import {
  ALL_CONSUMABLES,
  MARRY_RINGS,
  getEnchantBonusPct,
  getEnchantUpgradeQuote,
} from '../../src/data/catalog.js';
import { FISH_CATALOG } from '../../src/data/v22FishingCatalog.js';
import { getQuanliVnDateKey, getQuanliWeekKey } from '../../src/data/v20ShopCatalog.js';
import {
  __resetQuanliTestStore,
  __setTrackQuestActivityForQuanli,
  claimShopRevenue,
  supplyShop,
  depositPetWallet,
  maintainShop,
  startQuanliActiveShift,
  resolveQuanliActiveShift,
} from '../../src/services/quanliService.js';
import { getWikiMeSnapshot } from '../../src/services/wikiMeService.js';
import {
  AI_KNOWLEDGE_SLICES,
  selectRelevantKnowledgeSlices,
} from '../../src/data/aiKnowledgeBase.js';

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
  'cauca/index.html',
  'me/index.html',
];

function createMiniDom({
  pathname = '/',
  search = '',
  hash = '',
  portalPage = '',
  ids = [],
} = {}) {
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();

  class FakeClassList {
    constructor() {
      this.set = new Set();
    }
    add(...cls) {
      for (const c of cls) this.set.add(c);
    }
    remove(...cls) {
      for (const c of cls) this.set.delete(c);
    }
    toggle(c, force) {
      if (force === undefined) {
        if (this.set.has(c)) {
          this.set.delete(c);
          return false;
        }
        this.set.add(c);
        return true;
      }
      if (force) this.set.add(c);
      else this.set.delete(c);
      return Boolean(force);
    }
    contains(c) {
      return this.set.has(c);
    }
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
      this.children = [];
      this.listeners = new Map();
      this.classList = new FakeClassList();
      this.scrollTop = 0;
      this.focused = false;
      this.selected = false;
      this.complete = true;
      this.naturalWidth = 100;
    }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
    }
    get innerHTML() {
      return this._innerHTML;
    }
    set textContent(v) {
      this._textContent = String(v ?? '');
      this._innerHTML = this._textContent;
    }
    get textContent() {
      return this._textContent || this._innerHTML.replace(/<[^>]+>/g, '');
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    }
    getAttribute(k) {
      return this.attrs[k] ?? null;
    }
    addEventListener(ev, fn) {
      if (!this.listeners.has(ev)) this.listeners.set(ev, []);
      this.listeners.get(ev).push(fn);
    }
    dispatch(ev, payload = {}) {
      const evt = { target: this, preventDefault() {}, stopPropagation() {}, ...payload };
      if (typeof this[`on${ev}`] === 'function') this[`on${ev}`](evt);
      for (const fn of this.listeners.get(ev) || []) fn(evt);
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
      if (sel === '[data-jump-cmd]') {
        const res = [];
        for (const m of this._innerHTML.matchAll(/data-jump-cmd="([^"]+)"/g)) {
          const b = new FakeEl('button');
          b.dataset.jumpCmd = m[1];
          res.push(b);
        }
        return res;
      }
      if (sel === '.cmd-card') {
        const res = [];
        for (const m of this._innerHTML.matchAll(/data-cmd-id="([^"]+)"/g)) {
          const card = new FakeEl('article');
          card.dataset.cmdId = m[1];
          res.push(card);
        }
        return res;
      }
      return [];
    }
    querySelector() {
      return null;
    }
    closest() {
      return null;
    }
    focus() {
      this.focused = true;
      doc.activeElement = this;
    }
    select() {
      this.selected = true;
    }
    click() {
      this.dispatch('click');
    }
    remove() {}
    appendChild(ch) {
      this.children.push(ch);
      return ch;
    }
    scrollIntoView() {}
    getContext() {
      return {
        setTransform() {},
        clearRect() {},
        save() {},
        restore() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        closePath() {},
        fill() {},
        stroke() {},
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
      return byId.has(id) ? byId.get(id) : null;
    },
    ensureEl(id, tag = 'div') {
      if (!byId.has(id)) byId.set(id, new FakeEl(tag, id));
      return byId.get(id);
    },
    querySelector(sel) {
      if (sel === 'meta[name="sumi-wiki-v"]') return { content: 'v23btest' };
      return null;
    },
    querySelectorAll() {
      return [];
    },
    createElement(tag) {
      return new FakeEl(tag);
    },
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, []);
      docListeners.get(ev).push(fn);
    },
    dispatchEvent(ev, payload = {}) {
      const evt = { preventDefault() {}, stopPropagation() {}, ...payload };
      for (const fn of docListeners.get(ev) || []) fn(evt);
      return evt;
    },
  };

  const win = {
    matchMedia: () => ({ matches: true }),
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, []);
      winListeners.get(ev).push(fn);
    },
    dispatchEvent(ev, payload = {}) {
      const evt = { preventDefault() {}, stopPropagation() {}, ...payload };
      for (const fn of winListeners.get(ev) || []) fn(evt);
      return evt;
    },
    innerWidth: 1280,
    innerHeight: 800,
    requestIdleCallback: (fn) => fn(),
  };

  return { doc, win, body, byId, locationObj, FakeEl };
}

function loadAppInVm({
  pathname = '/',
  search = '',
  hash = '',
  portalPage = '',
  ids = [],
  fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({}) }),
} = {}) {
  const { doc, win, body, byId, locationObj } = createMiniDom({
    pathname,
    search,
    hash,
    portalPage,
    ids,
  });
  const appCode = fs
    .readFileSync(path.join(WIKI_DIR, 'app.js'), 'utf8')
    .replace(/\bboot\(\);\s*bootPortalExtras\(\)\.catch\([\s\S]*?\);\s*$/, '');

  const ctx = {
    window: win,
    document: doc,
    location: locationObj,
    history: {
      replaceState(_s, _t, url) {
        if (typeof url === 'string') {
          if (url.startsWith('#')) {
            locationObj.hash = url;
          } else {
            locationObj.hash = '';
          }
          locationObj.href = `https://wiki.thodong.com${locationObj.pathname}${locationObj.search}${locationObj.hash}`;
        }
      },
    },
    localStorage: { getItem: () => '0', setItem() {} },
    navigator: { clipboard: { writeText: async () => {} } },
    fetch: fetchImpl,
    Image: class {
      set src(_v) {}
    },
    requestAnimationFrame: (fn) => fn(),
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    performance: { now: () => performance.now() },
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
    `${appCode}\nthis.__exports = { STATE, searchGuidesHub, highlightSearchTerms, renderMePage, bootPortalExtras, wireGlobalQuickSearch, focusActiveSearchInput };`,
    ctx,
  );
  return { ctx, exports: ctx.__exports, doc, win, body, byId, locationObj };
}

function createStrictReadOnlySupabase(tables = {}) {
  let writeAttempts = 0;
  const failWrite = (op, tName) => {
    writeAttempts += 1;
    throw new Error(`FORBIDDEN_DB_WRITE:${op}:${tName}`);
  };
  const client = {
    getWriteAttempts: () => writeAttempts,
    rpc(fnName) {
      failWrite('rpc', fnName);
    },
    from(tName) {
      const filters = [];
      const orders = [];
      const qb = {
        select() {
          return qb;
        },
        insert() {
          failWrite('insert', tName);
        },
        update() {
          failWrite('update', tName);
        },
        upsert() {
          failWrite('upsert', tName);
        },
        delete() {
          failWrite('delete', tName);
        },
        eq(col, val) {
          filters.push((r) => String(r?.[col] ?? '') === String(val ?? ''));
          return qb;
        },
        in(col, vals = []) {
          const set = new Set((vals || []).map(String));
          filters.push((r) => set.has(String(r?.[col] ?? '')));
          return qb;
        },
        gte(col, val) {
          filters.push((r) => Number(r?.[col] ?? 0) >= Number(val));
          return qb;
        },
        lte(col, val) {
          filters.push((r) => Number(r?.[col] ?? 0) <= Number(val));
          return qb;
        },
        order(col, { ascending = true } = {}) {
          orders.push({ col, ascending });
          return qb;
        },
        _exec() {
          const rows = (tables[tName] || [])
            .filter((r) => filters.every((fn) => fn(r)))
            .map((r) => structuredClone(r));
          for (let i = orders.length - 1; i >= 0; i -= 1) {
            const { col, ascending } = orders[i];
            rows.sort((a, b) => {
              const va = a?.[col];
              const vb = b?.[col];
              if (va === vb) return 0;
              if (typeof va === 'number' && typeof vb === 'number') {
                return ascending ? va - vb : vb - va;
              }
              return ascending
                ? String(va ?? '').localeCompare(String(vb ?? ''))
                : String(vb ?? '').localeCompare(String(va ?? ''));
            });
          }
          return rows;
        },
        maybeSingle() {
          const rows = qb._exec();
          return Promise.resolve({ data: rows[0] || null, error: null });
        },
        then(resolve, reject) {
          return Promise.resolve({ data: qb._exec(), error: null }).then(resolve, reject);
        },
      };
      return qb;
    },
  };
  return client;
}

// ============================================================================
// TEST 1: 80 Concise FAQs, 61 Item & Currency Guides, Roadmap & V23_CHANGELOG
// ============================================================================
test('1. Ver 2.3B Guides Data: 80 concise FAQs, 61 item/currency guides with R2 parity, 4 roadmap stages, V23 >48h & 23+ glossary terms', () => {
  const guides = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'guides.json'), 'utf8'));
  const changelogs = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'changelogs.json'), 'utf8'));
  const glossary = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'glossary.json'), 'utf8'));
  const r2Manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'src', 'config', 'r2_manifest.json'), 'utf8'),
  );

  // 1a. FAQs: 90 unique, 10 categories, <= 55 words/answer, 8 featured (priority 1..8), 4 roadmap stages
  assert.equal(guides.faqs?.length, 90, `Expected 90 FAQs, got ${guides.faqs?.length}`);
  const faqIds = new Set(guides.faqs.map((f) => f.id));
  assert.equal(faqIds.size, 90, 'Duplicate FAQ IDs detected in guides.json');
  assert.equal(
    guides.faq_categories?.length,
    10,
    `Expected 10 faq_categories, got ${guides.faq_categories?.length}`,
  );
  for (const faq of guides.faqs) {
    assert.ok(faq.answer && typeof faq.answer === 'string', `Missing answer on FAQ ${faq.id}`);
    const words = faq.answer.trim().split(/\s+/).filter(Boolean).length;
    assert.ok(
      words <= 55,
      `FAQ ${faq.id} answer exceeds 55 words (${words} words): "${faq.answer}"`,
    );
  }
  const featured = guides.faqs.filter((f) => f.featured === true);
  assert.equal(featured.length, 8, `Expected exactly 8 featured FAQs, got ${featured.length}`);
  const featuredPriorities = featured.map((f) => f.priority).sort((a, b) => a - b);
  assert.deepEqual(
    featuredPriorities,
    [1, 2, 3, 4, 5, 6, 7, 8],
    `Featured FAQs must have exact priorities 1..8, got ${JSON.stringify(featuredPriorities)}`,
  );
  assert.equal(
    guides.roadmap_stages?.length,
    4,
    `Expected 4 roadmap_stages, got ${guides.roadmap_stages?.length}`,
  );

  // 1b. 77 Item & Currency guides covering ALL_CONSUMABLES + 4 MARRY_RINGS + bait_linh_thao + 9 currency_* + wish_silk_ribbon
  const items = guides.items_guide || [];
  assert.equal(items.length, 77, `Expected 77 items_guide entries, got ${items.length}`);
  const itemById = new Map();
  for (const it of items) {
    assert.ok(it.id && typeof it.id === 'string', 'Item guide missing id');
    assert.equal(itemById.has(it.id), false, `Duplicate items_guide id: ${it.id}`);
    itemById.set(it.id, it);
  }

  assert.equal(ALL_CONSUMABLES.length, 63, `Expected 63 ALL_CONSUMABLES, got ${ALL_CONSUMABLES.length}`);
  for (const c of ALL_CONSUMABLES) {
    assert.ok(itemById.has(c.item_id), `Missing ALL_CONSUMABLES item in items_guide: ${c.item_id}`);
  }
  assert.equal(MARRY_RINGS.length, 4, `Expected 4 MARRY_RINGS, got ${MARRY_RINGS.length}`);
  for (const r of MARRY_RINGS) {
    assert.ok(itemById.has(r.item_id), `Missing MARRY_RINGS item in items_guide: ${r.item_id}`);
  }
  assert.ok(itemById.has('bait_linh_thao'), 'Missing bait_linh_thao in items_guide');
  const currencyEntries = items.filter((it) => it.id.startsWith('currency_'));
  assert.equal(
    currencyEntries.length,
    9,
    `Expected 9 currency_* entries in items_guide, got ${currencyEntries.length}`,
  );

  const r2ValueSet = new Set(Object.values(r2Manifest));
  for (const it of items) {
    assert.ok(
      typeof it.image_url === 'string' && it.image_url.startsWith('https://cdn.thodong.com/'),
      `Item ${it.id} image_url must start with https://cdn.thodong.com/: ${it.image_url}`,
    );
    assert.equal(
      it.image_url.includes('cdn.discordapp.com'),
      false,
      `Item ${it.id} leaks cdn.discordapp.com: ${it.image_url}`,
    );
    const relPath = it.image_url.slice('https://cdn.thodong.com/'.length);
    assert.ok(
      r2ValueSet.has(relPath) || fs.existsSync(path.join(ROOT, 'assets', relPath)),
      `Item ${it.id} image_url (${relPath}) not found in src/config/r2_manifest.json or local assets/`,
    );
  }

  // 1c. Usage-trap warnings on 9 items that must NOT be triggered via /use
  const usageTrapIds = [
    'fish_feed_basic',
    'fish_feed_spirit',
    'fish_feed_mythic',
    'dish_hoang_kim_ca_nuong',
    'pill_ess_1',
    'pill_ess_2',
    'farm_protect_card',
    'alchemy_protect_card',
    'explorer_revive_elixir',
  ];
  for (const trapId of usageTrapIds) {
    const it = itemById.get(trapId);
    assert.ok(it, `Missing usage-trap item ${trapId}`);
    const howText = `${it.how_to_use || ''} ${it.effect || ''}`;
    assert.match(
      howText,
      /KHÔNG[^.\n]*\/use/i,
      `Usage-trap item ${trapId} must clearly warn KHÔNG ... /use, got: "${howText}"`,
    );
  }

  // 1d. Latest changelog is v2.7, V23_CHANGELOG preserves >48h (NOT >6 giờ), while v1.4.7 & v1.5 have Web Logs ... 6 giờ
  assert.equal(changelogs.items?.[0]?.version, '2.7', 'Latest changelog must be v2.7');
  const v23Entry = changelogs.items.find((x) => x.version === '2.3');
  assert.ok(v23Entry, 'Missing v2.3 changelog entry');
  const v23Raw = JSON.stringify(v23Entry);
  assert.equal(v23Raw.includes('>48h'), true, 'v2.3 changelog must preserve >48h pond starve threshold');
  assert.equal(v23Raw.includes('>6 giờ'), false, 'v2.3 changelog must NOT corrupt >48h into >6 giờ');

  const v147 = changelogs.items.find((x) => x.version === '1.4.7');
  const v15 = changelogs.items.find((x) => x.version === '1.5');
  assert.ok(v147, 'Missing v1.4.7 changelog entry');
  assert.ok(v15, 'Missing v1.5 changelog entry');
  assert.match(JSON.stringify(v147), /Web Logs[^"]*6 giờ/i, 'v1.4.7 must document Web Logs ... 6 giờ');
  assert.match(JSON.stringify(v15), /Web Logs[^"]*6 giờ/i, 'v1.5 must document Web Logs ... 6 giờ');

  const allChangelogsRaw = JSON.stringify(changelogs);
  assert.equal(/Web Logs6/i.test(allChangelogsRaw), false, 'Found Web Logs6 missing-space bug in changelogs.json');
  assert.equal(/\(48h\)/i.test(allChangelogsRaw), false, 'Found legacy (48h) in changelogs.json');

  // 1e. Glossary >= 23 terms including 5 Ver 2.3B core terms
  const terms = glossary.terms || [];
  assert.ok(terms.length >= 23, `Expected >= 23 glossary terms, got ${terms.length}`);
  const termIds = new Set(terms.map((t) => t.id));
  for (const reqId of [
    'linh_ngu_tri',
    'three_reset_cards',
    'tay_hac_am',
    'quanli_commercial_activity',
    'nhiem_nhiem_ai',
  ]) {
    assert.ok(termIds.has(reqId), `Missing Ver 2.3B glossary term: ${reqId}`);
  }
});

// ============================================================================
// TEST 2: 71 Commands Directory, @Nhiễm Nhiễm, quick_steps & Modal UI (VM)
// ============================================================================
test('2. 70 Commands Directory, @Nhiễm Nhiễm, quick_steps (70/70), key Ver 2.7 copy & clean modal rendering in VM', async () => {
  const cmdPayload = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'commands.json'), 'utf8'));
  const cmds = cmdPayload.commands || [];
  assert.equal(cmds.length, 70, `Expected 70 commands, got ${cmds.length}`);

  const byId = Object.fromEntries(cmds.map((c) => [c.id, c]));
  assert.ok(byId['nhiem-nhiem'], 'Missing nhiem-nhiem entry in commands.json');
  assert.equal(byId['nhiem-nhiem'].name, '@Nhiễm Nhiễm');
  assert.equal(byId['nhiem-nhiem'].guide, '/guides/#ai_mention');

  for (const c of cmds) {
    assert.ok(Array.isArray(c.quick_steps), `Command ${c.id} missing quick_steps array`);
    assert.ok(
      c.quick_steps.length >= 2 && c.quick_steps.length <= 4,
      `Command ${c.id} quick_steps length must be 2..4, got ${c.quick_steps.length}`,
    );
    for (const step of c.quick_steps) {
      assert.ok(typeof step === 'string' && step.trim().length > 0, `Empty quick_step on ${c.id}`);
      const wc = step.trim().split(/\s+/).filter(Boolean).length;
      assert.ok(wc <= 20, `Command ${c.id} quick_step exceeds 20 words (${wc}): "${step}"`);
    }
  }

  const useStr = JSON.stringify(byId.use);
  assert.match(useStr, /<\s*F300/, '/use must document < F300 guard');
  assert.match(useStr, /noi_dung/, '/use must document noi_dung param');

  assert.equal(byId.wiki?.components?.length, 7, `/wiki must have 7 link buttons, got ${byId.wiki?.components?.length}`);
  for (const comp of byId.wiki.components) {
    assert.equal(comp.kind, 'link', `/wiki component "${comp.label}" must be kind=link`);
  }
  assert.match(JSON.stringify(byId.bet), /1:1/, '/bet must document 1:1 ratio');
  const enchantStr = JSON.stringify(byId.enchant);
  assert.match(enchantStr, /\+50%/, '/enchant must document +50% Grade S');
  assert.match(enchantStr, /20%/, '/enchant must document 20% A->S rate');
  const exchangeStr = JSON.stringify(byId.exchange);
  assert.match(exchangeStr, /Ánh Kim/, '/exchange must document Ánh Kim fish');
  assert.match(exchangeStr, /1\.5x/, '/exchange must document 1.5x Ánh Kim multiplier');

  // Render real /commands/ modal in VM via bootPortalExtras for /nhiemvu, /use, /cauca, and @Nhiễm Nhiễm
  const { exports, win, byId: domById, locationObj } = loadAppInVm({
    pathname: '/commands/',
    portalPage: 'commands',
    ids: [
      'commands-group',
      'commands-search',
      'commands-root',
      'commands-summary',
      'cmd-modal',
      'cmd-modal-group',
      'cmd-modal-title',
      'cmd-modal-usage',
      'cmd-modal-body',
      'cmd-prev-btn',
      'cmd-next-btn',
      'cmd-close-btn',
      'cmd-copy-btn',
      'cmd-share-btn',
    ],
    fetchImpl: async (url) => {
      if (String(url).includes('commands.json')) {
        return { ok: true, status: 200, json: async () => cmdPayload };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    },
  });

  await exports.bootPortalExtras();

  for (const targetId of ['nhiemvu', 'use', 'cauca', 'nhiem-nhiem']) {
    locationObj.hash = `#cmd=${targetId}`;
    win.dispatchEvent('hashchange');
    const modalBodyHtml = domById.get('cmd-modal-body').innerHTML;
    const qsIdx = modalBodyHtml.indexOf('class="cmd-block cmd-quickstart"');
    const qsListIdx = modalBodyHtml.indexOf('class="cmd-quickstart-list"');
    const leadIdx = modalBodyHtml.indexOf('class="cmd-desc-lead"');
    assert.ok(qsIdx >= 0, `Command modal for ${targetId} missing .cmd-quickstart`);
    assert.ok(qsListIdx > qsIdx, `Command modal for ${targetId} missing .cmd-quickstart-list`);
    assert.ok(
      leadIdx > qsIdx,
      `Command modal for ${targetId} must render .cmd-quickstart at the top before .cmd-desc-lead`,
    );
    for (const forbidden of ['DB:', 'public.', 'Cache:', 'withGlobalUserLock']) {
      assert.equal(
        modalBodyHtml.includes(forbidden),
        false,
        `Command modal HTML for ${targetId} leaked internal token "${forbidden}"`,
      );
    }
  }
});

// ============================================================================
// TEST 3: Smart Search Precision, Typo Tolerance, Negative Guards, Perf & HL
// ============================================================================
test('3. Smart Search 1-2 word precision, typo tolerance, negative disambiguation, <5ms latency & highlightSearchTerms safety (VM)', () => {
  const guides = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'guides.json'), 'utf8'));
  const commands = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'commands.json'), 'utf8'));
  const glossary = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'glossary.json'), 'utf8'));
  const datasets = { guides, commands, glossary };

  const { exports } = loadAppInVm({ pathname: '/guides/', portalPage: 'guides' });
  const { searchGuidesHub, highlightSearchTerms } = exports;

  const topIds = (list, n) => list.slice(0, n).map((x) => x.id);

  // Positive 1-2 word precision assertions
  for (const q of ['nâng cần', 'cần']) {
    const r = searchGuidesHub(q, datasets);
    assert.ok(
      topIds(r.groups.faqs, 3).includes('faq_rod_upgrade'),
      `Query "${q}" must rank faq_rod_upgrade in Top 3 FAQs, got ${JSON.stringify(topIds(r.groups.faqs, 3))}`,
    );
  }

  {
    const r = searchGuidesHub('hn', datasets);
    assert.ok(
      topIds(r.groups.faqs, 3).includes('faq_hon_nguyen_dao_tinh'),
      `Query "hn" must rank faq_hon_nguyen_dao_tinh in Top 3 FAQs, got ${JSON.stringify(topIds(r.groups.faqs, 3))}`,
    );
    assert.ok(
      topIds(r.groups.items, 3).includes('hon_nguyen_dao_tinh'),
      `Query "hn" must rank hon_nguyen_dao_tinh in Top 3 Items, got ${JSON.stringify(topIds(r.groups.items, 3))}`,
    );
  }

  for (const q of ['hm', 'hồng mông']) {
    const r = searchGuidesHub(q, datasets);
    assert.ok(
      topIds(r.groups.faqs, 3).includes('faq_hong_mong_tinh'),
      `Query "${q}" must rank faq_hong_mong_tinh in Top 3 FAQs, got ${JSON.stringify(topIds(r.groups.faqs, 3))}`,
    );
    assert.ok(
      topIds(r.groups.items, 3).includes('evo_crystal'),
      `Query "${q}" must rank evo_crystal in Top 3 Items, got ${JSON.stringify(topIds(r.groups.items, 3))}`,
    );
  }

  {
    const r = searchGuidesHub('thương mại', datasets);
    assert.ok(
      topIds(r.groups.faqs, 3).includes('faq_commercial_quest'),
      `Query "thương mại" must rank faq_commercial_quest in Top 3 FAQs, got ${JSON.stringify(topIds(r.groups.faqs, 3))}`,
    );
  }

  {
    const r = searchGuidesHub('cám', datasets);
    const top3Items = topIds(r.groups.items, 3);
    for (const feedId of ['fish_feed_basic', 'fish_feed_spirit', 'fish_feed_mythic']) {
      assert.ok(
        top3Items.includes(feedId),
        `Query "cám" must rank ${feedId} in Top 3 Items, got ${JSON.stringify(top3Items)}`,
      );
    }
  }

  {
    const r = searchGuidesHub('chết cá', datasets);
    assert.ok(
      topIds(r.groups.faqs, 3).includes('faq_pond_starve'),
      `Query "chết cá" must rank faq_pond_starve in Top 3 FAQs, got ${JSON.stringify(topIds(r.groups.faqs, 3))}`,
    );
  }

  {
    const r = searchGuidesHub('thẻ reset', datasets);
    assert.ok(
      topIds(r.groups.faqs, 3).includes('faq_reset_cards_3'),
      `Query "thẻ reset" must rank faq_reset_cards_3 in Top 3 FAQs, got ${JSON.stringify(topIds(r.groups.faqs, 3))}`,
    );
    const top5Items = topIds(r.groups.items, 5);
    for (const cardId of ['team_tower_reset_card', 'dungeon_reset_card', 'tournament_reset_card']) {
      assert.ok(
        top5Items.includes(cardId),
        `Query "thẻ reset" must surface ${cardId} in Top 5 Items, got ${JSON.stringify(top5Items)}`,
      );
    }
  }

  {
    const r = searchGuidesHub('nổ lò', datasets);
    assert.ok(
      topIds(r.groups.faqs, 3).includes('faq_alchemy_explode'),
      `Query "nổ lò" must rank faq_alchemy_explode in Top 3 FAQs, got ${JSON.stringify(topIds(r.groups.faqs, 3))}`,
    );
    assert.ok(
      topIds(r.groups.items, 3).includes('alchemy_protect_card'),
      `Query "nổ lò" must rank alchemy_protect_card in Top 3 Items, got ${JSON.stringify(topIds(r.groups.items, 3))}`,
    );
  }

  {
    const r = searchGuidesHub('bị thương', datasets);
    assert.ok(
      topIds(r.groups.items, 3).includes('explorer_revive_elixir'),
      `Query "bị thương" must rank explorer_revive_elixir in Top 3 Items, got ${JSON.stringify(topIds(r.groups.items, 3))}`,
    );
    const top3Faqs = topIds(r.groups.faqs, 3);
    assert.ok(
      top3Faqs.includes('faq_alchemy_explode') && top3Faqs.includes('faq_explorer_injured_loot'),
      `Query "bị thương" must rank faq_alchemy_explode & faq_explorer_injured_loot in Top 3 FAQs, got ${JSON.stringify(top3Faqs)}`,
    );
  }

  {
    const r = searchGuidesHub('bộ 2', datasets);
    assert.ok(
      topIds(r.groups.faqs, 3).includes('faq_loadout_switch'),
      `Query "bộ 2" must rank faq_loadout_switch in Top 3 FAQs, got ${JSON.stringify(topIds(r.groups.faqs, 3))}`,
    );
  }

  // Typo tolerance
  {
    const r1 = searchGuidesHub('tinehoa', datasets);
    assert.ok(
      topIds(r1.groups.commands, 3).includes('tienhoa') && topIds(r1.topAll, 3).includes('tienhoa'),
      `Typo query "tinehoa" must rank tienhoa in Top 3, got cmds=${JSON.stringify(topIds(r1.groups.commands, 3))}`,
    );
    const r2 = searchGuidesHub('luyendna', datasets);
    assert.ok(
      topIds(r2.groups.commands, 3).includes('luyendan') && topIds(r2.topAll, 3).includes('luyendan'),
      `Typo query "luyendna" must rank luyendan in Top 3, got cmds=${JSON.stringify(topIds(r2.groups.commands, 3))}`,
    );
  }

  // Negative disambiguation guards (CRITICAL)
  {
    const r = searchGuidesHub('thiện cảm', datasets);
    const top3Items = topIds(r.groups.items, 3);
    const fishFeedHits = top3Items.filter((id) => id.startsWith('fish_feed_'));
    assert.equal(
      fishFeedHits.length,
      0,
      `Query "thiện cảm" must have 0 fish_feed_* in Top 3 Items, got ${JSON.stringify(top3Items)}`,
    );
    assert.equal(top3Items[0], 'pet_bond_card', `Query "thiện cảm" must rank pet_bond_card #1 in Items, got ${top3Items[0]}`);
    assert.equal(
      r.groups.faqs[0]?.id,
      'faq_pet_bond_frame',
      `Query "thiện cảm" must rank faq_pet_bond_frame #1 in FAQs, got ${r.groups.faqs[0]?.id}`,
    );
  }

  {
    const r = searchGuidesHub('bí cảnh', datasets);
    const top3Faqs = topIds(r.groups.faqs, 3);
    assert.equal(
      top3Faqs.includes('faq_rod_upgrade'),
      false,
      `Query "bí cảnh" must NOT include faq_rod_upgrade in Top 3 FAQs, got ${JSON.stringify(top3Faqs)}`,
    );
    assert.equal(
      r.groups.items[0]?.id,
      'dungeon_reset_card',
      `Query "bí cảnh" must rank dungeon_reset_card #1 in Items, got ${r.groups.items[0]?.id}`,
    );
    assert.equal(
      r.groups.faqs[0]?.id,
      'faq_dungeon_rules',
      `Query "bí cảnh" must rank faq_dungeon_rules #1 in FAQs, got ${r.groups.faqs[0]?.id}`,
    );
  }

  // Performance: average latency over 50 runs < 5ms per query
  const benchQueries = [
    'nâng cần',
    'hn',
    'hồng mông',
    'thương mại',
    'cám',
    'chết cá',
    'thẻ reset',
    'nổ lò',
    'tinehoa',
    'thiện cảm',
  ];
  const t0 = performance.now();
  for (let i = 0; i < 50; i += 1) {
    searchGuidesHub(benchQueries[i % benchQueries.length], datasets);
  }
  const avgMs = (performance.now() - t0) / 50;
  assert.ok(avgMs < 5, `Smart search average latency must be < 5ms, got ${avgMs.toFixed(3)}ms`);

  // highlightSearchTerms: diacritics preservation, word boundaries (zero mid-word <mark>), XSS safety
  const hlHonNguyen = highlightSearchTerms('Hồn Nguyên Đạo Tinh rơi tại Tháp', 'hon nguyen');
  assert.ok(
    hlHonNguyen.includes('<mark class="search-hl">Hồn Nguyên</mark>'),
    `highlightSearchTerms must preserve Vietnamese diacritics, got: ${hlHonNguyen}`,
  );
  const hlCanCau = highlightSearchTerms('Nâng cấp Cần Câu tại Ngư Cụ Các', 'can cau');
  assert.ok(
    hlCanCau.includes('<mark class="search-hl">Cần Câu</mark>'),
    `highlightSearchTerms must preserve Vietnamese diacritics for Cần Câu, got: ${hlCanCau}`,
  );

  const midWordSplitRe = /[\p{L}\p{N}]<mark\b|<\/mark>[\p{L}\p{N}]/u;
  const boundaryCases = [
    ['KHÔNG mất đá! có thể chọn', 'hồn nguyên'],
    ['KHÔNG mất đá! có thể chọn', 'hồng mông'],
    ['KHÔNG mất đá! có thể chọn', 'cần'],
    ['KHÔNG mất đá! có thể chọn', 'thẻ reset'],
    ['Cảnh giác', 'hồn nguyên'],
    ['Cảnh giác', 'hồng mông'],
    ['Cảnh giác', 'cần'],
    ['Cảnh giác', 'thẻ reset'],
    ['thêm theo', 'hồn nguyên'],
    ['thêm theo', 'hồng mông'],
    ['thêm theo', 'cần'],
    ['thêm theo', 'thẻ reset'],
  ];
  for (const [sample, q] of boundaryCases) {
    const out = highlightSearchTerms(sample, q);
    assert.equal(
      midWordSplitRe.test(out),
      false,
      `Mid-word <mark> split detected for query "${q}" on "${sample}": ${out}`,
    );
  }
  assert.equal(highlightSearchTerms('KHÔNG mất đá!', 'hồn nguyên').includes('<mark'), false);
  assert.equal(highlightSearchTerms('Cảnh giác', 'cần').includes('<mark'), false);
  assert.equal(highlightSearchTerms('thêm theo', 'thẻ reset').includes('<mark'), false);

  const xssOut = highlightSearchTerms('<script>alert(1)</script> nâng cần', 'nâng cần');
  assert.equal(xssOut.includes('<script>'), false, `XSS leak in highlightSearchTerms: ${xssOut}`);
  assert.ok(
    xssOut.includes('&lt;script&gt;alert(1)&lt;/script&gt;'),
    `highlightSearchTerms must HTML-escape script tags: ${xssOut}`,
  );
});

// ============================================================================
// TEST 4: Global Ctrl+K, 7-Link Header Parity, 5-Tab /guides/ & /me/ Pond UI
// ============================================================================
test('4. Global Ctrl+K, 7-link header parity across all 7 HTML files, 5-tab /guides/ markup & /me/ Pond + Reset UI (VM)', () => {
  // 4a. All 7 HTML pages have exact 7 .nav-link items and #quick-search-btn
  for (const rel of ALL_HTML_FILES) {
    const html = fs.readFileSync(path.join(WIKI_DIR, rel), 'utf8');
    const navCount = (html.match(/class="nav-link\b/g) || []).length;
    assert.equal(navCount, 7, `sumi-wiki/${rel} must have 7 .nav-link links, got ${navCount}`);
    assert.equal(
      html.includes('id="quick-search-btn"'),
      true,
      `sumi-wiki/${rel} missing #quick-search-btn`,
    );
  }

  // 4b. guides/index.html has #guides-smart-search, 10 .starter-chip buttons, and 5 .guides-tab tabs
  const guidesHtml = fs.readFileSync(path.join(WIKI_DIR, 'guides', 'index.html'), 'utf8');
  assert.equal(guidesHtml.includes('id="guides-smart-search"'), true, 'guides/index.html missing #guides-smart-search');
  const starterChipCount = (guidesHtml.match(/class="starter-chip"/g) || []).length;
  assert.equal(starterChipCount, 10, `guides/index.html must have 10 .starter-chip buttons, got ${starterChipCount}`);
  const guideTabs = [...guidesHtml.matchAll(/class="guides-tab[^"]*"[^>]*data-gtab="([^"]+)"/g)].map(
    (m) => m[1],
  );
  assert.deepEqual(
    guideTabs,
    ['all', 'faq', 'items', 'roadmap', 'updates'],
    `guides/index.html must have 5 .guides-tab tabs, got ${JSON.stringify(guideTabs)}`,
  );

  // 4c. Global Ctrl+K focuses #guides-smart-search on /guides/ and redirects from /me/
  {
    const { exports, doc, byId } = loadAppInVm({
      pathname: '/guides/',
      portalPage: 'guides',
      ids: ['quick-search-btn', 'guides-smart-search'],
    });
    exports.wireGlobalQuickSearch();
    doc.dispatchEvent('keydown', { ctrlKey: true, key: 'k' });
    assert.equal(byId.get('guides-smart-search').focused, true, 'Ctrl+K on /guides/ must focus #guides-smart-search');
  }

  // 4d. renderMePage in VM with 8-slot Pond + team_tower (185/300) + dungeon + tournament
  const { exports, byId } = loadAppInVm({
    pathname: '/me/',
    portalPage: 'me',
    ids: ['me-auth-notice', 'me-root'],
  });

  exports.STATE.auth = {
    configured: true,
    authenticated: true,
    user: { id: '757091869183311872', username: 'Fuyumi', global_name: 'Fuyumi' },
  };
  exports.STATE.me = {
    ok: true,
    read_only: true,
    generated_at: '2026-12-06T05:00:00.000Z',
    discord: { id: '757091869183311872', username: 'Fuyumi', global_name: 'Fuyumi' },
    profile: {
      exists: true,
      user_id: '757091869183311872',
      username: 'Fuyumi',
      level: 80,
      linh_thach: 90000,
      power_score: 500000,
      tower_floor: 520,
      team_tower_floor: 185,
      active_loadout_slot: 1,
      active_pet: null,
      loadouts: [],
      inventory_summary: {},
    },
    alerts: [],
    farm: { plots: [], summary: {} },
    alchemy: { furnaces: [] },
    explorer: { active_expeditions: [] },
    quanli: { shops: [] },
    fishing: {
      rod_tier: 4,
      rod_name: 'Tử Kim Long Cốt Điếu',
      selected_ground_name: 'Nguyệt Ảnh Linh Trì',
      casts_used: 5,
      max_casts: 15,
      traps_used: 1,
      max_traps: 2,
      market_lt_today: 800,
      market_lt_cap: 1200,
      aquarium: { active_slots: 0, max_slots: 6, slots: [], buffs: {} },
      pond: {
        unlocked_slots: 6,
        max_slots: 8,
        active_slots: 4,
        total_broodstock: 8,
        total_offspring: 13,
        total_shimmer: 3,
        max_offspring_per_slot: 6,
        daily_lt_earned: 4200,
        daily_lt_cap: 17800,
        daily_np_earned: 30,
        daily_np_cap: 120,
        harvest_bag_qty: 5,
        harvest_bag_shimmer_qty: 2,
        season_name: 'Xuân Hoa Thịnh Vượng',
        slots: [
          {
            slot_index: 1,
            unlocked: true,
            status: 'breeding',
            fish_id: 'fish_p1_nguyet_ly',
            fish_name: 'Nguyệt Lý',
            rarity_label: 'Phàm Ngư',
            broodstock_qty: 2,
            offspring_qty: 4,
            shimmer_offspring_qty: 1,
            feed_name: 'Cám Linh Thảo',
            feed_hours_remaining: 10,
            starved_hours: 0,
            acclimation_pct: 70,
            seasonal_match: true,
          },
          {
            slot_index: 2,
            unlocked: true,
            status: 'full',
            fish_id: 'fish_p1_bang_ha',
            fish_name: 'Tôm Băng Ngọc',
            broodstock_qty: 2,
            offspring_qty: 6,
            shimmer_offspring_qty: 2,
            feed_name: 'Cám Linh Thảo',
            feed_hours_remaining: 8,
            starved_hours: 0,
            acclimation_pct: 100,
          },
          {
            slot_index: 3,
            unlocked: true,
            status: 'starving',
            fish_id: 'fish_p1_ngan_lien_ngu',
            fish_name: 'Ngân Liên Linh Ngư',
            broodstock_qty: 2,
            offspring_qty: 1,
            shimmer_offspring_qty: 0,
            feed_hours_remaining: 0,
            starved_hours: 12,
            acclimation_pct: 80,
          },
          {
            slot_index: 4,
            unlocked: true,
            status: 'starving_critical',
            fish_id: 'fish_p1_nguyet_anh_cam_ly',
            fish_name: 'Nguyệt Ảnh Cẩm Lý',
            broodstock_qty: 2,
            offspring_qty: 2,
            shimmer_offspring_qty: 0,
            feed_hours_remaining: 0,
            starved_hours: 54,
            acclimation_pct: 60,
          },
          {
            slot_index: 5,
            unlocked: true,
            status: 'died',
            fish_id: null,
            broodstock_qty: 0,
            offspring_qty: 0,
            shimmer_offspring_qty: 0,
            just_died: true,
            last_death: { fish_name: 'Thanh Giác Khê Ngư' },
          },
          {
            slot_index: 6,
            unlocked: true,
            status: 'empty',
            fish_id: null,
            broodstock_qty: 0,
            offspring_qty: 0,
            shimmer_offspring_qty: 0,
          },
          { slot_index: 7, unlocked: false, status: 'locked', fish_id: null },
          { slot_index: 8, unlocked: false, status: 'locked', fish_id: null },
        ],
      },
    },
    team_tower: {
      floor: 185,
      max_floor: 300,
      total_clears: 2,
      attempts_used: 3,
      attempts_max: 10,
      attempts_remaining: 7,
      resets_used_today: 1,
      resets_max_daily: 1,
      lineup_pet_count: 3,
    },
    dungeon: {
      runs_used: 1,
      runs_max: 3,
      runs_remaining: 2,
      bonus_runs_today: 1,
      resets_used_today: 1,
      resets_max_daily: 1,
    },
    tournament: {
      runs_used: 2,
      runs_max: 3,
      runs_remaining: 1,
      resets_used_today: 1,
      resets_max_daily: 1,
      weekly_resets_used: 1,
      weekly_resets_max: 2,
      best_stage: 24,
      max_stage: 30,
      lt_cap_per_run: 15000,
    },
    codex: { index_stats: {} },
    tower_advisor: { all_archetypes: [] },
  };

  // Fishing tab -> .pond-slots-grid with all 8 slots & 4/6 (NOT 5/6 double-counted)
  exports.STATE.meTab = 'fishing';
  exports.renderMePage();
  const fishingHtml = byId.get('me-root').innerHTML;
  assert.ok(fishingHtml.includes('class="pond-slots-grid"'), '/me/ fishing tab missing .pond-slots-grid');
  for (let i = 1; i <= 8; i += 1) {
    assert.ok(
      fishingHtml.includes(`data-pond-slot="${i}"`),
      `/me/ pond grid missing slot #${i}`,
    );
  }
  for (const st of ['breeding', 'full', 'starving', 'starving_critical', 'died', 'empty', 'locked']) {
    assert.ok(
      fishingHtml.includes(`data-pond-status="${st}"`),
      `/me/ pond grid missing status "${st}"`,
    );
  }
  assert.ok(
    fishingHtml.includes('<strong>4/6</strong> (<strong class="pond-shimmer-text">1 Ánh Kim</strong>)'),
    'Pond slot #1 must show 4/6 (1 Ánh Kim) without double-counting shimmer into 5/6',
  );
  assert.equal(fishingHtml.includes('<strong>5/6</strong>'), false, 'Detected double-counted 5/6 offspring in Pond UI');

  // Tower tab -> .me-reset-progress-card with 185/300, dungeon & tournament reset counters
  exports.STATE.meTab = 'tower';
  exports.renderMePage();
  const towerHtml = byId.get('me-root').innerHTML;
  assert.ok(
    towerHtml.includes('class="portal-card me-reset-progress-card"'),
    '/me/ tower tab missing .me-reset-progress-card',
  );
  assert.ok(towerHtml.includes('Tầng 185/300'), '/me/ reset progress card must display Tầng 185/300');
  assert.ok(towerHtml.includes('1/3 lượt'), '/me/ reset progress card must display dungeon runs 1/3');
  assert.ok(towerHtml.includes('Ải 24/30'), '/me/ reset progress card must display tournament best stage Ải 24/30');
});

// ============================================================================
// TEST 5: Backend 5 Manual /quanli Actions (quanliDelta: 1 + Sync Spy)
// ============================================================================
test('5. Backend 5 manual /quanli actions fire quanliDelta: 1 with sync & throwing spies, and 0 LT claim is a no-op', async () => {
  const uid = '222222222222222222';
  const now = new Date('2026-12-06T05:00:00.000Z');
  const earlier = new Date(now.getTime() - 4 * 3600 * 1000).toISOString();

  const seedStore = (pendingLt = 600) => {
    __resetQuanliTestStore({
      [uid]: {
        level: 50,
        linh_thach: 60000,
        farm_essence: 500,
        pets: [{ pet_id: 2001, pet_type: 'hoa_linh_tieu_ho', is_active: true, wallet_lt: 100 }],
        shops: [
          {
            shop_id: 1,
            slot_index: 1,
            shop_type: 'milk_tea',
            eff_level: 3,
            rep_level: 3,
            cap_level: 3,
            pending_lt: pendingLt,
            last_settled_at: pendingLt > 0 ? earlier : now.toISOString(),
            condition_pct: 55,
            last_maintained_at: earlier,
          },
        ],
      },
    });
  };

  try {
    // 5a. Synchronous spy (returns undefined, NOT a Promise) across all 5 manual actions + 0 LT no-op
    seedStore(600);
    const syncCalls = [];
    __setTrackQuestActivityForQuanli((callUid, payload) => {
      syncCalls.push({ uid: callUid, payload });
      // Explicitly return undefined (synchronous void spy)
    });

    const rClaim = await claimShopRevenue(uid, 1, { now });
    assert.equal(rClaim.ok ?? rClaim.success, true, `claimShopRevenue failed: ${JSON.stringify(rClaim)}`);
    assert.equal(syncCalls.length, 1, 'claimShopRevenue must fire trackQuestActivity once');
    assert.equal(syncCalls[0].uid, uid);
    assert.equal(syncCalls[0].payload?.quanliDelta, 1);

    // Immediate second claim at same `now` yields 0 LT -> MUST NOT fire quanliDelta
    const rZero = await claimShopRevenue(uid, 1, { now });
    assert.equal(rZero.ok ?? rZero.success, true);
    assert.equal(
      syncCalls.length,
      1,
      `No-op 0 LT claimShopRevenue must NOT fire quanliDelta (calls=${syncCalls.length})`,
    );

    const rSupply = await supplyShop(uid, 1, 1, 'essence', { now });
    assert.equal(rSupply.ok ?? rSupply.success, true, `supplyShop failed: ${JSON.stringify(rSupply)}`);
    assert.equal(syncCalls.length, 2, 'supplyShop must fire trackQuestActivity');
    assert.equal(syncCalls[1].payload?.quanliDelta, 1);

    const rDeposit = await depositPetWallet(uid, 500, null, { now });
    assert.equal(rDeposit.ok ?? rDeposit.success, true, `depositPetWallet failed: ${JSON.stringify(rDeposit)}`);
    assert.equal(syncCalls.length, 3, 'depositPetWallet must fire trackQuestActivity');
    assert.equal(syncCalls[2].payload?.quanliDelta, 1);

    const rMaintain = await maintainShop(uid, 1, { now });
    assert.equal(rMaintain.ok ?? rMaintain.success, true, `maintainShop failed: ${JSON.stringify(rMaintain)}`);
    assert.equal(syncCalls.length, 4, 'maintainShop must fire trackQuestActivity');
    assert.equal(syncCalls[3].payload?.quanliDelta, 1);

    const rShiftStart = await startQuanliActiveShift(uid, 'chef', { now });
    assert.equal(rShiftStart.ok ?? rShiftStart.success, true, `startQuanliActiveShift failed: ${JSON.stringify(rShiftStart)}`);
    const rShiftResolve = await resolveQuanliActiveShift(uid, 0, { now });
    assert.equal(
      rShiftResolve.ok ?? rShiftResolve.success,
      true,
      `resolveQuanliActiveShift failed: ${JSON.stringify(rShiftResolve)}`,
    );
    assert.equal(syncCalls.length, 5, 'resolveQuanliActiveShift must fire trackQuestActivity');
    assert.equal(syncCalls[4].payload?.quanliDelta, 1);

    // 5b. Throwing spy MUST NOT fail any of the 5 committed manual actions
    seedStore(600);
    let throwCount = 0;
    __setTrackQuestActivityForQuanli(() => {
      throwCount += 1;
      throw new Error('SIMULATED_QUEST_TRACKER_FAILURE');
    });

    const isOk = (res) => Boolean(res?.ok ?? res?.success);
    assert.equal(isOk(await claimShopRevenue(uid, 1, { now })), true, 'claimShopRevenue must survive throwing tracker');
    assert.equal(isOk(await supplyShop(uid, 1, 1, 'essence', { now })), true, 'supplyShop must survive throwing tracker');
    assert.equal(isOk(await depositPetWallet(uid, 500, null, { now })), true, 'depositPetWallet must survive throwing tracker');
    assert.equal(isOk(await maintainShop(uid, 1, { now })), true, 'maintainShop must survive throwing tracker');
    assert.equal(isOk(await startQuanliActiveShift(uid, 'chef', { now })), true);
    assert.equal(
      isOk(await resolveQuanliActiveShift(uid, 0, { now })),
      true,
      'resolveQuanliActiveShift must survive throwing tracker',
    );
    assert.equal(throwCount, 5, `Throwing spy must have been invoked 5 times across all 5 actions, got ${throwCount}`);
  } finally {
    __setTrackQuestActivityForQuanli(null);
    __resetQuanliTestStore(null);
  }
});

// ============================================================================
// TEST 6: Read-Only getWikiMeSnapshot (0 Writes) + inventoryService +50% + RAG
// ============================================================================
test('6. Read-only getWikiMeSnapshot (0 DB writes, 8-slot Pond + Reset counters) + inventoryService +50% + AI Mini-RAG', async () => {
  const uid = '757091869183311872';
  const now = new Date('2026-12-06T05:00:00.000Z');
  const nowMs = now.getTime();
  const todayKey = getQuanliVnDateKey(now);
  const weekKey = getQuanliWeekKey(now);
  const fishIds = FISH_CATALOG.slice(0, 5).map((f) => f.fish_id);

  const strictSb = createStrictReadOnlySupabase({
    users: [
      {
        user_id: uid,
        username: 'Fuyumi',
        level: 80,
        exp: 120000,
        linh_thach: 90000,
        farm_essence: 500,
        red_gold_crystals: 20,
      },
    ],
    user_quests: [
      {
        user_id: uid,
        tower_floor: 520,
        dungeon_bonus_date: todayKey,
        dungeon_bonus_runs: 1,
        dungeon_resets_today: 1,
      },
    ],
    user_team_tower: [
      {
        user_id: uid,
        team_tower_floor: 185,
        total_clears: 2,
        team_tower_attempts_date: todayKey,
        team_tower_attempts_today: 3,
        resets_date: todayKey,
        resets_used_today: 1,
        slot1_pet_id: 1,
        slot2_pet_id: 2,
        slot3_pet_id: 3,
      },
    ],
    dungeon_runs: [{ id: 1, user_id: uid, date_key: todayKey, run_number: 1, status: 'completed' }],
    user_tournament_daily: [
      {
        user_id: uid,
        date_key: todayKey,
        runs_used: 2,
        resets_used: 1,
        best_stage: 24,
        weekly_reset_key: weekKey,
        weekly_resets_used: 1,
      },
    ],
    user_fishing_profiles: [
      {
        user_id: uid,
        rod_tier: 4,
        total_catches: 50,
        pond_slots_unlocked: 6,
        pond_exchange_date: todayKey,
        pond_exchange_lt_today: 4200,
        pond_exchange_np_today: 30,
        pond_harvest_json: { [fishIds[0]]: { qty: 5, shimmer_qty: 2 } },
        pond_slots_json: [
          {
            slot_index: 1,
            fish_id: fishIds[0],
            broodstock_qty: 2,
            offspring_qty: 3,
            shimmer_offspring_qty: 1,
            feed_id: 'fish_feed_basic',
            feed_hours_remaining: 10,
            starved_hours: 0,
            acclimation_pct: 70,
            last_settled_at_ms: nowMs,
          },
          {
            slot_index: 2,
            fish_id: fishIds[1],
            broodstock_qty: 2,
            offspring_qty: 6,
            shimmer_offspring_qty: 2,
            feed_id: 'fish_feed_basic',
            feed_hours_remaining: 8,
            starved_hours: 0,
            acclimation_pct: 100,
            last_settled_at_ms: nowMs,
          },
          {
            slot_index: 3,
            fish_id: fishIds[2],
            broodstock_qty: 2,
            offspring_qty: 1,
            shimmer_offspring_qty: 0,
            feed_id: null,
            feed_hours_remaining: 0,
            starved_hours: 12,
            acclimation_pct: 80,
            last_settled_at_ms: nowMs,
          },
          {
            slot_index: 4,
            fish_id: fishIds[3],
            broodstock_qty: 2,
            offspring_qty: 2,
            shimmer_offspring_qty: 0,
            feed_id: null,
            feed_hours_remaining: 0,
            starved_hours: 54,
            acclimation_pct: 60,
            last_settled_at_ms: nowMs,
          },
          {
            slot_index: 5,
            fish_id: fishIds[4],
            broodstock_qty: 2,
            offspring_qty: 0,
            shimmer_offspring_qty: 0,
            feed_id: null,
            feed_hours_remaining: 0,
            starved_hours: 48,
            acclimation_pct: 10,
            last_settled_at_ms: nowMs - 24 * 3600000,
          },
        ],
      },
    ],
  });

  const snap = await getWikiMeSnapshot(uid, { username: 'Fuyumi' }, { supabase: strictSb, now });
  assert.equal(strictSb.getWriteAttempts(), 0, 'getWikiMeSnapshot MUST perform 0 DB writes');
  assert.equal(snap.ok, true);
  assert.equal(snap.read_only, true);

  // Pond 8 slots, caps & alerts
  const pond = snap.fishing?.pond;
  assert.ok(pond, 'Missing snapshot.fishing.pond');
  assert.equal(pond.slots.length, 8, `Expected 8 pond slots, got ${pond.slots.length}`);
  assert.deepEqual(
    pond.slots.map((s) => s.status),
    ['breeding', 'full', 'starving', 'starving_critical', 'died', 'empty', 'locked', 'locked'],
  );
  assert.equal(pond.daily_lt_cap, 11500);
  assert.equal(pond.daily_np_cap, 120);
  assert.equal(pond.daily_lt_earned, 4200);
  assert.equal(pond.daily_np_earned, 30);

  const fishingAlerts = (snap.alerts || []).filter((a) => a.system === 'fishing');
  assert.ok(
    fishingAlerts.some((a) => a.title.includes('đầy cá con')),
    `Expected full pond alert, got ${JSON.stringify(fishingAlerts)}`,
  );
  assert.ok(
    fishingAlerts.some((a) => a.title.includes('hết thức ăn') || a.title.includes('đang chết dần')),
    `Expected starving pond alert, got ${JSON.stringify(fishingAlerts)}`,
  );
  assert.ok(
    fishingAlerts.some((a) => a.title.includes('đã chết đói')),
    `Expected died pond alert, got ${JSON.stringify(fishingAlerts)}`,
  );

  // team_tower / dungeon / tournament reset counters schema
  assert.deepEqual(snap.team_tower, {
    floor: 185,
    max_floor: 300,
    total_clears: 2,
    date_key: todayKey,
    attempts_used: 3,
    attempts_max: 10,
    attempts_remaining: 7,
    resets_used_today: 1,
    resets_max_daily: 1,
    can_reset_today: false,
    lineup_pet_count: 3,
  });
  assert.deepEqual(snap.dungeon, {
    date_key: todayKey,
    runs_used: 1,
    runs_max: 3,
    runs_remaining: 2,
    bonus_runs_today: 1,
    resets_used_today: 1,
    resets_max_daily: 1,
  });
  assert.equal(snap.tournament.runs_used, 2);
  assert.equal(snap.tournament.runs_max, 3);
  assert.equal(snap.tournament.runs_remaining, 1);
  assert.equal(snap.tournament.resets_used_today, 1);
  assert.equal(snap.tournament.resets_max_daily, 1);
  assert.equal(snap.tournament.weekly_resets_used, 1);
  assert.equal(snap.tournament.weekly_resets_max, 2);
  assert.equal(snap.tournament.best_stage, 24);
  assert.equal(snap.tournament.max_stage, 30);
  assert.equal(snap.tournament.lt_cap_per_run, 15000);

  // inventoryService +50% Grade S & 20% A->S parity (zero stale +40%)
  assert.equal(getEnchantBonusPct('S'), 50);
  assert.equal(getEnchantUpgradeQuote('A', 0)?.effectiveRate, 20);
  const invSvcSource = fs.readFileSync(
    path.join(ROOT, 'src', 'services', 'inventoryService.js'),
    'utf8',
  );
  assert.ok(
    invSvcSource.includes('Hạng S (+50% chỉ số)'),
    'inventoryService.js must report Hạng S (+50% chỉ số)',
  );
  assert.ok(
    invSvcSource.includes('ĐÃ ĐẠT ĐỈNH CAO HẠNG S (+50%)'),
    'inventoryService.js must report ĐÃ ĐẠT ĐỈNH CAO HẠNG S (+50%)',
  );
  assert.equal(
    /Hạng S \(\+40%/i.test(invSvcSource),
    false,
    'inventoryService.js must have zero stale Hạng S (+40%) strings',
  );

  // AI Mini-RAG Ver 2.3B retrieval & <= 1800-char pair budget
  const ragRod = selectRelevantKnowledgeSlices('nâng cần');
  assert.ok(
    ragRod.keys.includes('cauca_pond') && /Ngư Cụ Các|120 NP/i.test(ragRod.text),
    `AI Mini-RAG must retrieve Ver 2.3B rod upgrade answer for "nâng cần", got keys=${JSON.stringify(ragRod.keys)}`,
  );

  const ragCommercial = selectRelevantKnowledgeSlices('hoạt động thương mại');
  assert.ok(
    ragCommercial.keys.includes('quanli') && /5 thao tác thủ công/i.test(ragCommercial.text),
    `AI Mini-RAG must retrieve Ver 2.3B commercial quest answer for "hoạt động thương mại", got keys=${JSON.stringify(ragCommercial.keys)}`,
  );

  const ragHn = selectRelevantKnowledgeSlices('hồn nguyên');
  assert.ok(
    ragHn.keys.includes('combat') && /Hồn Nguyên[\s\S]*Đạo Tinh/i.test(ragHn.text),
    `AI Mini-RAG must retrieve Ver 2.3B+ Hồn Nguyên answer for "hồn nguyên", got keys=${JSON.stringify(ragHn.keys)}`,
  );

  const ragPond = selectRelevantKnowledgeSlices('hồ nuôi cá');
  assert.ok(
    ragPond.keys.includes('cauca_pond') && /Linh Ngư Trì|11\.500 LT/i.test(ragPond.text),
    `AI Mini-RAG must retrieve Ver 2.3B+ fish pond answer for "hồ nuôi cá", got keys=${JSON.stringify(ragPond.keys)}`,
  );

  const sliceKeys = Object.keys(AI_KNOWLEDGE_SLICES);
  assert.ok(sliceKeys.length >= 8, `Expected >= 8 AI knowledge slices, got ${sliceKeys.length}`);
  for (let i = 0; i < sliceKeys.length; i += 1) {
    for (let j = i + 1; j < sliceKeys.length; j += 1) {
      const k1 = sliceKeys[i];
      const k2 = sliceKeys[j];
      const pairLen = AI_KNOWLEDGE_SLICES[k1].length + 2 + AI_KNOWLEDGE_SLICES[k2].length;
      assert.ok(
        pairLen <= 1800,
        `AI Mini-RAG pair (${k1} + ${k2}) exceeds 1800 chars: ${pairLen}`,
      );
    }
  }
});

test('7. Tower Advisor v2.3B.1 optimizes 5/5 Set Synergy, counters exact nextFloor boss element, skips busy /explorer pets, and renders aligned /me/ UI', async () => {
  const { buildTowerAdvisor } = await import('../../src/services/wikiMeService.js');
  const { PET_CATALOG, EQUIPMENT_CATALOG, DOMAIN_CATALOG } = await import('../../src/data/catalog.js');
  const { doesDomainMatchElement } = await import('../../src/services/battleEngine/setBonusEngine.js');

  const findPet = (el) => PET_CATALOG.find((p) => p.rarity_key === 'mythic' && !p.is_unique && !p.is_exclusive_fuyumi && p.element === el);
  const findItem = (type, el) => EQUIPMENT_CATALOG.find((e) => e.rarity_key === 'mythic' && !e.is_unique && !e.is_exclusive_fuyumi && e.item_type === type && e.element === el);
  const findDomain = (el) => DOMAIN_CATALOG.find((d) => d.rarity_key === 'mythic' && !d.is_unique && !d.is_exclusive_fuyumi && doesDomainMatchElement(d, el));

  const petHoa = findPet('Hỏa');
  const petKim = findPet('Kim');
  const wHoa = findItem('weapon', 'Hỏa');
  const gHoa = findItem('gem', 'Hỏa');
  const sHoa = findItem('soul', 'Hỏa');
  const dHoa = findDomain('Hỏa');
  const wKim = findItem('weapon', 'Kim');
  const gKim = findItem('gem', 'Kim');
  assert.ok(petHoa && petKim && wHoa && gHoa && sHoa && dHoa && wKim && gKim, 'Required mythic fixtures must exist');

  // 7a. Set 5/5 (+25% all stats + 10% DEF Pierce) beats off-element slightly higher grade single item,
  //     and busy /explorer pet is skipped when a ready pet exists.
  const advisor = buildTowerAdvisor({
    towerFloor: 506,
    userPowerScore: 300_000,
    petRows: [
      { pet_id: 1, pet_type: petKim.pet_type, element: 'Kim', level: 100, star: 10, enchant_grade: 'S', power_score: 280_000, status: 'exploring', quantity: 1 },
      { pet_id: 2, pet_type: petHoa.pet_type, element: 'Hỏa', level: 95, star: 9, enchant_grade: 'A', power_score: 210_000, status: 'ready', quantity: 1 },
    ],
    itemRows: [
      { id: 1, item_id: wHoa.item_id, slot: 'weapon', enchant_grade: 'A', quantity: 1 },
      { id: 2, item_id: gHoa.item_id, slot: 'gem', enchant_grade: 'A', quantity: 1 },
      { id: 3, item_id: sHoa.item_id, slot: 'soul', enchant_grade: 'A', quantity: 1 },
      { id: 4, item_id: wKim.item_id, slot: 'weapon', enchant_grade: 'S', quantity: 1 },
      { id: 5, item_id: gKim.item_id, slot: 'gem', enchant_grade: 'S', quantity: 1 },
    ],
    domainRows: [
      { id: 10, entity_kind: 'domain', entity_id: dHoa.domain_id, quantity: 1 },
    ],
  });

  const nfr = advisor.next_floor_recommended;
  assert.equal(advisor.next_floor_preview.floor, 507);
  assert.equal(nfr.pet.pet_type, petHoa.pet_type, 'Busy exploring pet must be skipped in favor of ready pet');
  assert.equal(nfr.weapon.item_id, wHoa.item_id, '5/5 Fire Set Synergy must beat isolated S-grade Kim weapon');
  assert.equal(nfr.gem.item_id, gHoa.item_id, '5/5 Fire Set Synergy must keep Fire gem');
  assert.equal(nfr.set_bonus_pct, 25, 'Expected 5/5 Mythic Set (+25%)');
  assert.match(nfr.readiness_label || '', /Áp đảo/);
  assert.equal(nfr.has_busy_fallback, false);

  // 7b. Verify /me/ Tower tab renders .me-next-floor-card, .me-archetypes-grid, synergy pills, and non-breaking guillemets
  const { exports: app, byId } = loadAppInVm({
    pathname: '/me/',
    portalPage: 'me',
    ids: ['me-auth-notice', 'me-root'],
  });
  app.STATE.auth = { ok: true, configured: true, authenticated: true, user: { id: '757091869183311872', global_name: 'Fuyumi' } };
  app.STATE.meTab = 'tower';
  app.STATE.me = {
    ok: true,
    discord: { id: '757091869183311872', global_name: 'Fuyumi' },
    profile: { exists: true, level: 100, exp: 999999, linh_thach: 50000, tower_floor: 506, power_score: 300000, active_loadout_slot: 1, inventory_summary: {} },
    alerts: [],
    tower_advisor: advisor,
  };
  app.renderMePage();
  const html = byId.get('me-root').innerHTML;
  assert.match(html, /me-next-floor-card/);
  assert.match(html, /me-archetypes-grid/);
  assert.match(html, /me-synergy-pill/);
  assert.match(html, /me-rec-grid--hero/);
  assert.equal(/« | »/.test(html), false, 'Guillemets inside /me/ Tower Advisor must use non-breaking spaces (not ASCII space) to prevent orphan closing »');
  assert.ok(html.includes('\u00A0»'), 'Expected non-breaking space before closing guillemet »');
});
