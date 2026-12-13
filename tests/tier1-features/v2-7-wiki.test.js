import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { createTestServer } from '../helpers/testServer.js';
import {
  __setSupabaseMockForWiki,
  invalidateMythicOwnerCache,
  clearMythicOwnerCache,
  getPublicUniqueOwnersMap,
} from '../../src/services/wikiService.js';
import { verifyWikiManifestParity } from '../../scripts/sync_discord_and_wiki.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const WIKI_DIR = path.join(ROOT, 'sumi-wiki');
const DATA_DIR = path.join(WIKI_DIR, 'data');

const RETIRED_COMMANDS = ['dothach', 'blackjack', 'slots', 'crash', 'thaplinhhuong', 'divorce'];
const UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;

function createUniqueOwnerSupabaseMock(state = { queryCount: 0 }) {
  const rows = state.rows || {
    user_pets: [],
    user_pet_items: [],
    user_domains: [],
    users: [],
  };

  return {
    from(table) {
      const filters = [];
      let inFilter = null;
      const qb = {
        select() {
          return qb;
        },
        eq(col, val) {
          filters.push({ col, val });
          return qb;
        },
        in(col, vals) {
          inFilter = { col, set: new Set((vals || []).map(String)) };
          return qb;
        },
        async then(resolve) {
          state.queryCount += 1;
          let list = [...(rows[table] || [])];
          for (const f of filters) {
            list = list.filter((r) => r?.[f.col] === f.val);
          }
          if (inFilter) {
            list = list.filter((r) => inFilter.set.has(String(r?.[inFilter.col] || '')));
          }
          return resolve({ data: list, error: null });
        },
      };
      return qb;
    },
  };
}

function loadIndexAppInVm({ fetchImpl }) {
  const byId = new Map();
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
    querySelectorAll() {
      return [];
    }
    querySelector(sel) {
      if (this._innerHTML && (sel === '[data-more]' || sel === '[data-all]' || sel === '[data-reset]' || sel.includes('data-'))) {
        return new FakeEl('button');
      }
      return null;
    }
    closest() {
      return null;
    }
    appendChild(ch) {
      this.children.push(ch);
      return ch;
    }
    remove() {}
    select() {}
    focus() {}
    scrollIntoView() {}
  }

  const domIds = [
    'brand-crest-slot',
    'pet-species-pills',
    'pet-q',
    'pet-el',
    'pet-rar',
    'pet-evo',
    'pet-species',
    'pet-sort',
    'pet-view-form',
    'pet-summary',
    'pet-grid',
    'pet-pager',
    'eq-q',
    'eq-slot',
    'eq-el',
    'eq-rar',
    'eq-evo',
    'eq-sort',
    'eq-summary',
    'eq-grid',
    'eq-pager',
    'dom-kind-pills',
    'dom-q',
    'dom-el',
    'dom-rar',
    'dom-feat',
    'dom-sort',
    'dom-summary',
    'dom-grid',
    'dom-pager',
    'info-modal',
    'modal-body',
    'modal-crumb',
    'modal-prev',
    'modal-next',
    'modal-share',
    'modal-close',
    'hd-zoom-modal',
    'zoom-title',
    'zoom-img',
    'zoom-close',
    'toast',
  ];
  for (const id of domIds) byId.set(id, new FakeEl('div', id));

  const body = new FakeEl('body');
  const locationObj = {
    pathname: '/',
    search: '',
    hash: '',
    href: 'https://wiki.thodong.com/',
  };
  const doc = {
    body,
    activeElement: null,
    getElementById: (id) => (byId.has(id) ? byId.get(id) : null),
    querySelector: (sel) => (sel === 'meta[name="sumi-wiki-v"]' ? { content: 'v27test' } : null),
    querySelectorAll: () => [],
    createElement: (tag) => new FakeEl(tag),
    addEventListener() {},
  };
  const win = {
    matchMedia: () => ({ matches: true }),
    addEventListener() {},
    innerWidth: 1280,
    innerHeight: 800,
    requestIdleCallback: (fn) => fn(),
  };

  const appCode = fs
    .readFileSync(path.join(WIKI_DIR, 'app.js'), 'utf8')
    .replace(/\bboot\(\);\s*bootPortalExtras\(\)\.catch\([\s\S]*?\);\s*$/, '');

  const ctx = {
    window: win,
    document: doc,
    location: locationObj,
    history: { replaceState() {} },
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
    performance: { now: () => 1 },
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
    `${appCode}\nthis.__exports = { STATE, ensureIcons, ensurePets, ensureEquipment, ensureDomains, ensureUniqueOwners, getUniqueOwner, renderUniqueOwnerBadgeHtml, renderPets, renderEquipment, renderDomains, renderPetModal, renderEquipModal, renderDomainModal };`,
    ctx,
  );
  return { exports: ctx.__exports, byId };
}

test('1. getPublicUniqueOwnersMap covers 5 buckets, excludes Fuyumi exclusives, sanitizes emojis & invalidates cache', async () => {
  const petsJson = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'pets.json'), 'utf8'));
  const equipJson = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'equipment.json'), 'utf8'));
  const domainsJson = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'domains.json'), 'utf8'));

  const uPet = petsJson.find((p) => p.is_unique && !p.is_exclusive_fuyumi);
  const uEquip = equipJson.find((e) => e.is_unique && !e.is_exclusive_fuyumi);
  const uDomain = domainsJson.find((d) => d.is_unique && d.kind === 'domain');
  const uSense = domainsJson.find((d) => d.is_unique && d.kind === 'sense');
  const uRealm = domainsJson.find((d) => d.is_unique && d.kind === 'realm');
  assert.ok(uPet && uEquip && uDomain && uSense && uRealm, 'All 5 unique types must exist in built JSON');

  const state = {
    queryCount: 0,
    rows: {
      user_pets: [
        { pet_type: uPet.pet_type, user_id: '100000000000000001', is_unique: true, is_evolved: true, is_hon_nguyen: false },
        { pet_type: 'cuu_vi_hong_ho', user_id: '757091869183311872', is_unique: true, is_evolved: true, is_hon_nguyen: true },
      ],
      user_pet_items: [
        { item_id: uEquip.item_id, user_id: '100000000000000002', is_unique: true, is_evolved: false },
        { item_id: 'sig_weapon_cuu_vi_hong_ho', user_id: '757091869183311872', is_unique: true, is_evolved: true },
      ],
      user_domains: [
        { entity_kind: 'domain', entity_id: uDomain.id, user_id: '100000000000000001', is_unique: true },
        { entity_kind: 'sense', entity_id: uSense.id, user_id: '100000000000000003', is_unique: true },
        { entity_kind: 'realm', entity_id: uRealm.id, user_id: '100000000000000004', is_unique: true },
        { entity_kind: 'domain', entity_id: 'domain_fuyumi_cuu_vi_hong_mong', user_id: '757091869183311872', is_unique: true },
      ],
      users: [
        { user_id: '100000000000000001', username: 'BachThuong 🌸 <@100000000000000001>' },
        { user_id: '100000000000000002', username: '💎🔥' },
        { user_id: '100000000000000003', username: 'ThanhVan' },
        { user_id: '100000000000000004', username: 'KiemTon' },
        { user_id: '757091869183311872', username: 'Fuyumi' },
      ],
    },
  };

  __setSupabaseMockForWiki(createUniqueOwnerSupabaseMock(state));
  try {
    const map1 = await getPublicUniqueOwnersMap({ forceRefresh: true });
    assert.equal(map1.ok, true);
    assert.deepEqual(map1.counts, { pets: 1, equipment: 1, domains: 1, senses: 1, realms: 1 });
    assert.equal(map1.pets[uPet.pet_type]?.is_evolved, true);
    assert.equal(map1.pets[uPet.pet_type]?.is_hon_nguyen, false);
    assert.equal(UNICODE_EMOJI_RE.test(map1.pets[uPet.pet_type]?.username || ''), false, 'Must strip Unicode emojis from username');
    assert.equal(map1.pets[uPet.pet_type]?.username.includes('BachThuong'), true);
    assert.equal(map1.equipment[uEquip.item_id]?.username, 'Tu Sĩ #0002');
    assert.equal(map1.domains[uDomain.id]?.username.includes('BachThuong'), true);
    assert.equal(map1.senses[uSense.id]?.username, 'ThanhVan');
    assert.equal(map1.realms[uRealm.id]?.username, 'KiemTon');

    assert.equal(Boolean(map1.pets.cuu_vi_hong_ho), false, 'Must exclude Fuyumi exclusive pet');
    assert.equal(Boolean(map1.equipment.sig_weapon_cuu_vi_hong_ho), false, 'Must exclude Fuyumi exclusive equipment');
    assert.equal(Boolean(map1.domains.domain_fuyumi_cuu_vi_hong_mong), false, 'Must exclude Fuyumi exclusive domain');

    const countAfterFirst = state.queryCount;
    const map2 = await getPublicUniqueOwnersMap();
    assert.equal(state.queryCount, countAfterFirst, 'Second call within 60s must hit RAM cache');
    assert.equal(map2.updated_at, map1.updated_at);

    invalidateMythicOwnerCache('pet', uPet.pet_type);
    await getPublicUniqueOwnersMap();
    assert.ok(state.queryCount > countAfterFirst, 'invalidateMythicOwnerCache must invalidate uniqueOwnersMapCache');
  } finally {
    __setSupabaseMockForWiki(null);
    clearMythicOwnerCache();
  }
});

test('2. GET /api/wiki/unique-owners returns CORS, Cache-Control, 5 buckets & enforces read-only HTTP methods', async () => {
  const state = {
    queryCount: 0,
    rows: {
      user_pets: [{ pet_type: 'bach_ho_than_ton', user_id: '200000000000000099', is_unique: true, is_evolved: false, is_hon_nguyen: false }],
      user_pet_items: [],
      user_domains: [],
      users: [{ user_id: '200000000000000099', username: 'TieuDao' }],
    },
  };
  __setSupabaseMockForWiki(createUniqueOwnerSupabaseMock(state));
  const testServer = await createTestServer();
  try {
    const getRes = await testServer.fetch('/api/wiki/unique-owners', {
      headers: { Origin: 'https://wiki.thodong.com' },
    });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get('access-control-allow-origin'), 'https://wiki.thodong.com');
    assert.equal(getRes.headers.get('cache-control'), 'public, max-age=60');
    const json = await getRes.json();
    assert.equal(json.ok, true);
    assert.equal(json.counts.pets, 1);
    assert.equal(json.pets.bach_ho_than_ton?.username, 'TieuDao');

    const optRes = await testServer.fetch('/api/wiki/unique-owners', {
      method: 'OPTIONS',
      headers: { Origin: 'https://wiki.thodong.com' },
    });
    assert.equal(optRes.status, 204);

    const postRes = await testServer.fetch('/api/wiki/unique-owners', { method: 'POST' });
    assert.equal(postRes.status, 405);
    const postJson = await postRes.json();
    assert.equal(postJson.error, 'METHOD_NOT_ALLOWED_READ_ONLY');
  } finally {
    await testServer.close();
    __setSupabaseMockForWiki(null);
    clearMythicOwnerCache();
  }
});

test('3. Ver 2.7 Wiki Build: Angel species split, 274/526/214/70/90 counts, Pity 36, Awakening 80/160 TT, /uocnguyen, 0 retired cmds & 0 silent F850-F1000 leak', () => {
  const pets = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'pets.json'), 'utf8'));
  const equipment = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'equipment.json'), 'utf8'));
  const domains = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'domains.json'), 'utf8'));
  const commands = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'commands.json'), 'utf8'));
  const changelogs = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'changelogs.json'), 'utf8'));
  const guides = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'guides.json'), 'utf8'));
  const r2Manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/config/r2_manifest.json'), 'utf8'));
  const indexHtml = fs.readFileSync(path.join(WIKI_DIR, 'index.html'), 'utf8');

  // Counts
  assert.equal(pets.length, 274);
  assert.equal(equipment.length, 526);
  assert.equal(equipment.filter((e) => e.is_signature).length, 162);
  assert.equal(equipment.filter((e) => Boolean(e.evo)).length, 80);
  assert.equal(domains.length, 214);
  assert.equal(domains.filter((d) => d.kind === 'domain').length, 96);
  assert.equal(domains.filter((d) => d.kind === 'sense').length, 59);
  assert.equal(domains.filter((d) => d.kind === 'realm').length, 59);
  assert.equal(commands.version, '2.7');
  assert.equal(commands.commands.length, 70);
  assert.equal(changelogs.latest_version, '2.7');
  assert.equal(changelogs.items[0]?.version, '2.7');
  assert.equal(guides.faqs.length, 90);
  assert.equal(guides.items_guide.length, 77);

  // Angel / Elf / Kemonomimi / Beast clean split + Angel signatures
  const angels = pets.filter((p) => p.is_angel);
  const elves = pets.filter((p) => p.is_elf);
  const kemos = pets.filter((p) => p.is_kemonomimi);
  assert.equal(angels.length, 5);
  assert.equal(elves.length, 8);
  assert.equal(kemos.length, 41);
  for (const p of pets) {
    const flags = [Boolean(p.is_angel), Boolean(p.is_elf), Boolean(p.is_kemonomimi)].filter(Boolean).length;
    assert.ok(flags <= 1, `Pet ${p.pet_type} cannot carry multiple human-hybrid species flags`);
  }
  for (const a of angels) {
    assert.ok(a.base_spd >= 690 && a.base_spd <= 770, `Angel ${a.pet_type} SPD out of 690..770: ${a.base_spd}`);
    const ownedSigs = equipment.filter((e) => e.is_signature && e.owner_pet_id === a.pet_type);
    assert.equal(ownedSigs.length, 3, `Angel ${a.pet_type} must have 3 signature relics in equipment.json`);
  }

  // Angel Signature metadata & updated awakening fees (80 TT + 80.000 LT / 160 TT + 180.000 LT)
  const angelRelics = equipment.filter((e) => e.is_angel_universal_relic);
  assert.equal(angelRelics.length, 15);
  for (const rel of angelRelics) {
    assert.equal(rel.angel_off_owner_mult, 1.14);
    assert.match(rel.off_owner_rule || '', /1\.14×/);
    assert.match(rel.set_bonus_text || '', /\+8% SPD.*\+6% Toàn Chỉ Số/);
    assert.equal(rel.stage_configs?.['2']?.ttCost, 80);
    assert.equal(rel.stage_configs?.['2']?.ltCost, 80000);
    assert.equal(rel.stage_configs?.['3']?.ttCost, 160);
    assert.equal(rel.stage_configs?.['3']?.ltCost, 180000);
  }
  assert.match(indexHtml, /data-species="angel"[^>]*>Thiên Thần \/ Angel \(5\)/);
  assert.match(indexHtml, /<option value="angel">Thiên Thần \/ Angel \(5\)<\/option>/);

  // Commands & Ver 2.7 accuracy checks
  const cmdIds = new Set(commands.commands.map((c) => c.id));
  assert.ok(cmdIds.has('uocnguyen'), '/uocnguyen missing from commands.json');
  for (const retired of RETIRED_COMMANDS) {
    assert.equal(cmdIds.has(retired), false, `Retired command /${retired} must NOT exist in commands.json`);
  }
  const byCmd = Object.fromEntries(commands.commands.map((c) => [c.id, c]));
  assert.match(JSON.stringify(byCmd.gieoque), /Thắp Linh Hương/);
  assert.match(JSON.stringify(byCmd.marry), /Ly Hôn/);
  assert.match(JSON.stringify(byCmd.autoroll), /signature|Cứu Cực/);
  assert.match(JSON.stringify(byCmd.quaytran), /80 TT \+ 80\.000 LT/);
  assert.match(JSON.stringify(byCmd.quaytran), /160 TT \+ 180\.000 LT/);
  assert.match(JSON.stringify(byCmd.dungeon), /36/);
  assert.match(JSON.stringify(byCmd.cauca), /800 LT/);
  assert.match(JSON.stringify(byCmd.cauca), /11\.500 LT/);
  assert.match(JSON.stringify(byCmd.shop_dacbiet), /1\.200 LT = 1/);
  assert.match(JSON.stringify(byCmd.shop_dacbiet), /280 TT/);
  assert.match(JSON.stringify(byCmd.shop_dacbiet), /160 TT/);
  assert.match(JSON.stringify(byCmd.tienhoa), /35/);
  assert.match(JSON.stringify(byCmd.tienhoa), /120\.000 LT/);
  assert.match(JSON.stringify(byCmd.tienhoa), /95\.000 LT/);

  assert.ok(guides.items_guide.some((it) => it.id === 'wish_silk_ribbon'), 'items_guide missing wish_silk_ribbon');
  const guidesBlob = JSON.stringify(guides);
  assert.match(guidesBlob, /36/);
  assert.match(guidesBlob, /11\.500 LT/);
  assert.match(guidesBlob, /22\.000 LT/);

  // STRICT ZERO LEAK CHECK: no silent F850-F1000 Tower enemy buff disclosure anywhere in built Wiki
  const allBuildFiles = [
    'index.html',
    'app.js',
    'styles.css',
    'guides/index.html',
    'glossary/index.html',
    'commands/index.html',
    'quanli/index.html',
    'cauca/index.html',
    'me/index.html',
    'data/pets.json',
    'data/equipment.json',
    'data/domains.json',
    'data/commands.json',
    'data/guides.json',
    'data/glossary.json',
    'data/changelogs.json',
  ];
  for (const rel of allBuildFiles) {
    const content = fs.readFileSync(path.join(WIKI_DIR, rel), 'utf8');
    assert.equal(UNICODE_EMOJI_RE.test(content), false, `Found Unicode emoji in sumi-wiki/${rel}`);
    assert.equal(
      /F850|850[–\-→]1000|âm thầm|ẩn chỉ số|ngầm tăng|tăng ngầm/i.test(content),
      false,
      `Silent Solo Tower F850-F1000 buff leak detected in sumi-wiki/${rel}`,
    );
  }

  // Manifest parity
  const parity = verifyWikiManifestParity(r2Manifest, DATA_DIR);
  assert.equal(parity.ok, true, `R2 manifest parity failed: ${JSON.stringify(parity.mismatches)}`);
});

test('4. Web Wiki VM: Angel filter, Live Unique Owner badges across Pets/Equipment/Domains (domain+sense+realm) + Modals + Owner search & offline fallback', async () => {
  const petsData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'pets.json'), 'utf8'));
  const equipData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'equipment.json'), 'utf8'));
  const domData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'domains.json'), 'utf8'));
  const iconsData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'meta_icons.json'), 'utf8'));

  const angelPet = petsData.find((p) => p.is_angel);
  const angelRelic = equipData.find((e) => e.is_angel_universal_relic);
  const uniqueEquip = equipData.find((e) => e.is_unique && !e.is_exclusive_fuyumi);
  const claimedUniqueDom = domData.find((d) => d.is_unique && d.kind === 'domain');
  const claimedUniqueSense = domData.find((d) => d.is_unique && d.kind === 'sense');
  const claimedUniqueRealm = domData.find((d) => d.is_unique && d.kind === 'realm');
  const unclaimedUniquePet = petsData.find((p) => p.is_unique && p.pet_type !== angelPet.pet_type);
  assert.ok(angelPet && angelRelic && uniqueEquip && claimedUniqueDom && claimedUniqueSense && claimedUniqueRealm && unclaimedUniquePet);

  const mockOwners = {
    ok: true,
    updated_at: '2026-12-13T12:00:00.000Z',
    counts: { pets: 1, equipment: 1, domains: 1, senses: 1, realms: 1 },
    pets: { [angelPet.pet_type]: { username: 'SeraphOwner', is_evolved: false, is_hon_nguyen: false } },
    equipment: { [uniqueEquip.item_id]: { username: 'RelicHolder', is_evolved: false } },
    domains: { [claimedUniqueDom.id]: { username: 'DomainLord' } },
    senses: { [claimedUniqueSense.id]: { username: 'SenseMaster' } },
    realms: { [claimedUniqueRealm.id]: { username: 'RealmKing' } },
  };

  const { exports, byId } = loadIndexAppInVm({
    fetchImpl: async (url) => {
      const s = String(url);
      if (s.includes('meta_icons.json')) return { ok: true, status: 200, json: async () => iconsData };
      if (s.includes('pets.json')) return { ok: true, status: 200, json: async () => petsData };
      if (s.includes('equipment.json')) return { ok: true, status: 200, json: async () => equipData };
      if (s.includes('domains.json')) return { ok: true, status: 200, json: async () => domData };
      if (s.includes('/api/wiki/unique-owners')) return { ok: true, status: 200, json: async () => mockOwners };
      return { ok: false, status: 404, json: async () => ({}) };
    },
  });

  await exports.ensureIcons();
  await exports.ensurePets();
  await exports.ensureEquipment();
  await exports.ensureDomains();
  await exports.ensureUniqueOwners();

  // Angel filter + Pet card owner badges + Search by owner name
  exports.STATE.petSpeciesPill = 'angel';
  byId.get('pet-q').value = '';
  exports.renderPets();
  const angelSummary = byId.get('pet-summary').innerHTML;
  assert.match(angelSummary, />\s*5\s*</, `Angel filter pill summary must show 5 pets, got: ${angelSummary}`);
  const angelGridHtml = byId.get('pet-grid').innerHTML;
  assert.match(angelGridHtml, /Chủ: <strong>SeraphOwner<\/strong>/);
  assert.match(angelGridHtml, /class="unique-owner-pill is-free">Chưa có chủ/);

  exports.STATE.petSpeciesPill = '';
  byId.get('pet-q').value = 'SeraphOwner';
  exports.renderPets();
  assert.match(byId.get('pet-grid').innerHTML, new RegExp(angelPet.pet_type), 'Searching owner username must find their Unique Pet');
  byId.get('pet-q').value = '';

  // Equipment card owner badges + Search by owner name
  byId.get('eq-q').value = 'RelicHolder';
  exports.renderEquipment();
  assert.match(byId.get('eq-grid').innerHTML, new RegExp(uniqueEquip.item_id), 'Searching owner username must find their Unique Equipment');
  assert.match(byId.get('eq-grid').innerHTML, /Chủ: <strong>RelicHolder<\/strong>/);
  byId.get('eq-q').value = '';

  // Domains covering domain, sense, realm + Search by owner name
  for (const [kindLabel, kindVal, ownerName, domObj] of [
    ['domain', 'domain', 'DomainLord', claimedUniqueDom],
    ['sense', 'sense', 'SenseMaster', claimedUniqueSense],
    ['realm', 'realm', 'RealmKing', claimedUniqueRealm],
  ]) {
    exports.STATE.domKind = kindVal;
    byId.get('dom-q').value = ownerName;
    exports.renderDomains();
    assert.match(
      byId.get('dom-grid').innerHTML,
      new RegExp(domObj.id),
      `Searching ${ownerName} must find Unique ${kindLabel} ${domObj.id}`,
    );
    assert.match(byId.get('dom-grid').innerHTML, new RegExp(`Chủ: <strong>${ownerName}</strong>`));
  }

  // Modals: Angel Pet (3 Chuyên Vũ + 1.14x + Set 2/3 + Owner Box), Unclaimed Pet Modal, Angel Relic Modal (80 TT + 80.000 LT / 160 TT + 180.000 LT), Domain Modal
  exports.renderPetModal(angelPet, 'base');
  const angelPetModalHtml = byId.get('modal-body').innerHTML;
  assert.match(angelPetModalHtml, /modal-unique-owner-box is-claimed/);
  assert.match(angelPetModalHtml, /<strong>SeraphOwner<\/strong>/);
  assert.match(angelPetModalHtml, /1\.14(?:×|&times;)/);
  assert.match(angelPetModalHtml, /80 TT \+ 80\.000 LT/);
  assert.match(angelPetModalHtml, /160 TT \+ 180\.000 LT/);

  exports.renderPetModal(unclaimedUniquePet, 'base');
  assert.match(byId.get('modal-body').innerHTML, /modal-unique-owner-box is-free/);

  exports.renderEquipModal(uniqueEquip, 'base');
  assert.match(byId.get('modal-body').innerHTML, /modal-unique-owner-box is-claimed/);
  assert.match(byId.get('modal-body').innerHTML, /<strong>RelicHolder<\/strong>/);

  exports.renderEquipModal(angelRelic, 's1');
  const angelRelicModalHtml = byId.get('modal-body').innerHTML;
  assert.match(angelRelicModalHtml, /1\.14(?:×|&times;)/);
  assert.match(angelRelicModalHtml, /80 TT \+ 80\.000 LT/);
  assert.match(angelRelicModalHtml, /160 TT \+ 180\.000 LT/);

  exports.renderDomainModal(claimedUniqueSense);
  assert.match(byId.get('modal-body').innerHTML, /<strong>SenseMaster<\/strong>/);

  // Offline / failed /api/wiki/unique-owners fallback must not crash
  const offlineVm = loadIndexAppInVm({
    fetchImpl: async (url) => {
      const s = String(url);
      if (s.includes('pets.json')) return { ok: true, status: 200, json: async () => petsData };
      if (s.includes('/api/wiki/unique-owners')) throw new Error('NETWORK_OFFLINE');
      return { ok: true, status: 200, json: async () => ({}) };
    },
  });
  await offlineVm.exports.ensurePets();
  await offlineVm.exports.ensureUniqueOwners();
  assert.doesNotThrow(() => offlineVm.exports.renderPets());
});
