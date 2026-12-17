import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import * as mapEngineMod from '../../sumi-realm/src/mapEngine.js';
import * as citadelPanelMod from '../../sumi-realm/src/panels/citadelPanel.js';
import * as dispatchModalMod from '../../sumi-realm/src/panels/dispatchModal.js';
import * as marchPanelMod from '../../sumi-realm/src/panels/marchPanel.js';
import * as appMod from '../../sumi-realm/src/app.js';

import {
  computeOutpostHexes as backendComputeOutpostHexes,
  getMaxOutpostsForCitadelLevel as backendGetMaxOutposts,
} from '../../src/services/realm/realmOutpostService.js';

const EMOJI_RE = /[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1F5FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F7E0}-\u{1F7EB}\u{1F900}-\u{1F9FF}\u{1FA70}-\u{1FAFF}\u2600-\u2604\u260E\u2611\u2614-\u2615\u2618\u261D\u2620\u2622-\u2623\u262E-\u262F\u2639-\u263A\u267B\u267F\u2693-\u2696\u2699\u26A0-\u26A1\u26AA-\u26AB\u26BD-\u26BE\u26C4-\u26C5\u26D4\u26EA\u26F2-\u26F3\u26F5\u26FA\u26FD\u2705\u270A-\u270B\u2728\u274C\u274E\u2753-\u2755\u2757\u2763-\u2764\u2795-\u2797\u27B0\u27BF\u2B50\u2B55]/u;

function createMiniDom() {
  class MiniClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    _toString() {
      return [...this._set].join(' ');
    }
    add(...cls) {
      cls.forEach((c) => c && this._set.add(c));
      this._el._className = this._toString();
    }
    remove(...cls) {
      cls.forEach((c) => this._set.delete(c));
      this._el._className = this._toString();
    }
    toggle(c, force) {
      const next = force === undefined ? !this._set.has(c) : Boolean(force);
      if (next) this._set.add(c);
      else this._set.delete(c);
      this._el._className = this._toString();
      return next;
    }
    contains(c) {
      return this._set.has(c);
    }
  }

  class MiniElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.children = [];
      this.parentNode = null;
      this.attributes = new Map();
      this.dataset = {};
      this.style = {};
      this.listeners = new Map();
      this.classList = new MiniClassList(this);
      this._className = '';
      this._id = '';
      this._textContent = '';
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this.value = '';
      this.width = 1092;
      this.height = 836;
      this.clientWidth = 1092;
      this.clientHeight = 836;
      this._mockCtx = null;
    }
    get id() { return this._id; }
    set id(val) {
      if (this._id && this.ownerDocument._byId.get(this._id) === this) {
        this.ownerDocument._byId.delete(this._id);
      }
      this._id = String(val || '');
      if (this._id) this.ownerDocument._byId.set(this._id, this);
    }
    get className() { return this._className; }
    set className(val) {
      this._className = String(val || '');
      this.classList._syncFromString(this._className);
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }
    set textContent(val) {
      this.children = [];
      this._textContent = val === null || val === undefined ? '' : String(val);
    }
    appendChild(child) {
      if (!child) return child;
      child.parentNode = this;
      this.children.push(child);
      if (child.id) this.ownerDocument._byId.set(child.id, child);
      return child;
    }
    replaceChildren(...nodes) {
      this.children = [];
      this._textContent = '';
      for (const n of nodes) {
        if (n === null || n === undefined || n === false) continue;
        if (typeof n === 'string' || typeof n === 'number') {
          this._textContent += String(n);
        } else {
          this.appendChild(n);
        }
      }
    }
    setAttribute(name, val) {
      const s = String(val);
      this.attributes.set(name, s);
      if (name === 'id') this.id = s;
      if (name === 'class') this.className = s;
      if (name === 'value') this.value = s;
      if (name.startsWith('data-')) {
        const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = s;
      }
    }
    getAttribute(name) {
      if (this.attributes.has(name)) return this.attributes.get(name);
      if (name.startsWith('data-')) {
        const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        if (Object.hasOwn(this.dataset, camel)) return String(this.dataset[camel]);
      }
      return null;
    }
    removeAttribute(name) {
      this.attributes.delete(name);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const event = typeof ev === 'string' ? { type: ev, target: this } : { target: this, ...ev };
      event.preventDefault ||= () => {};
      event.stopPropagation ||= () => {};
      for (const fn of [...(this.listeners.get(event.type) || [])]) {
        fn.call(this, event);
      }
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: this });
    }
    focus() {
      this.ownerDocument.activeElement = this;
    }
    scrollIntoView() {}
    contains(node) {
      if (node === this) return true;
      return this.children.some((c) => typeof c.contains === 'function' && c.contains(node));
    }
    querySelectorAll(selector) {
      const results = [];
      const visit = (node) => {
        for (const child of node.children) {
          if (matchesSimpleSelector(child, selector)) results.push(child);
          visit(child);
        }
      };
      visit(this);
      return results;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    getContext() {
      if (this._mockCtx) return this._mockCtx;
      const calls = {
        strokes: 0,
        fills: 0,
        setLineDash: [],
        fillTexts: [],
        drawImages: 0,
      };
      this._mockCtx = {
        _calls: calls,
        globalAlpha: 1,
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        lineDashOffset: 0,
        font: '12px sans-serif',
        textAlign: 'left',
        textBaseline: 'alphabetic',
        imageSmoothingEnabled: true,
        setTransform() {},
        clearRect() {},
        fillRect() {},
        strokeRect() { calls.strokes += 1; },
        save() {},
        restore() {},
        translate() {},
        scale() {},
        clip() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        quadraticCurveTo() {},
        arc() {},
        fill() { calls.fills += 1; },
        stroke() { calls.strokes += 1; },
        setLineDash(arr) { calls.setLineDash.push(Array.isArray(arr) ? [...arr] : []); },
        measureText(t) { return { width: String(t || '').length * 6 }; },
        fillText(t, x, y) { calls.fillTexts.push({ text: String(t || ''), x, y }); },
        drawImage() { calls.drawImages += 1; },
        createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
        putImageData() {},
        createRadialGradient() { return { addColorStop() {} }; },
      };
      return this._mockCtx;
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: this.width || 1092, height: this.height || 836 };
    }
  }

  function matchesSimpleSelector(el, selector) {
    const s = String(selector).trim();
    if (s.startsWith('#')) return el.id === s.slice(1);
    if (s.startsWith('.')) return el.classList.contains(s.slice(1));
    if (s.startsWith('[') && s.endsWith(']')) {
      const inner = s.slice(1, -1);
      if (inner.includes('=')) {
        const [k, rawV] = inner.split('=');
        return el.getAttribute(k) === rawV.replace(/^["']|["']$/g, '');
      }
      return el.attributes.has(inner) || (inner.startsWith('data-') && el.getAttribute(inner) !== null);
    }
    return el.tagName.toLowerCase() === s.toLowerCase();
  }

  const doc = {
    _byId: new Map(),
    activeElement: null,
    listeners: new Map(),
    body: null,
    createElement(tag) {
      return new MiniElement(tag, doc);
    },
    createTextNode(txt) {
      const n = new MiniElement('#text', doc);
      n._textContent = String(txt ?? '');
      return n;
    },
    getElementById(id) {
      return doc._byId.get(id) || null;
    },
    querySelectorAll(selector) {
      return doc.body ? doc.body.querySelectorAll(selector) : [];
    },
    querySelector(selector) {
      return doc.querySelectorAll(selector)[0] || null;
    },
    addEventListener(type, fn) {
      if (!doc.listeners.has(type)) doc.listeners.set(type, new Set());
      doc.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      doc.listeners.get(type)?.delete(fn);
    },
  };
  doc.body = new MiniElement('body', doc);
  return doc;
}

function collectFilesRecursive(dir, exts) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...collectFilesRecursive(full, exts));
    else if (exts.includes(path.extname(ent.name).toLowerCase())) out.push(full);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. Static Guardrails: ZERO backdrop-filter, ZERO structural emoji, ?v=300 & Ver 3.0
// ---------------------------------------------------------------------------
test('Phase 3.0B Static Guardrails: zero backdrop-filter blur, zero raw Unicode emoji, Ver 3.0 meta & consistent ?v=300 cache-bust', () => {
  const tokensCss = fs.readFileSync('sumi-realm/styles/tokens.css', 'utf8');
  const appCss = fs.readFileSync('sumi-realm/styles/app.css', 'utf8');
  assert.equal(/backdrop-filter\s*:/i.test(tokensCss), false, 'tokens.css must have ZERO backdrop-filter');
  assert.equal(/backdrop-filter\s*:/i.test(appCss), false, 'app.css must have ZERO backdrop-filter');

  const indexHtml = fs.readFileSync('sumi-realm/index.html', 'utf8');
  const appJs = fs.readFileSync('sumi-realm/src/app.js', 'utf8');
  assert.match(indexHtml, /<title>[^<]*SuMi Ver 3\.0[^<]*<\/title>/, 'index.html title must reflect SuMi Ver 3.0');
  assert.match(indexHtml, /<meta name="description" content="[^"]*SuMi Ver 3\.0[^"]*">/, 'index.html description must reflect SuMi Ver 3.0');
  assert.match(indexHtml, /\?v=3\d\d/, 'index.html must bump cache-bust to ?v=3xx');
  assert.match(appJs, /\?v=3\d\d/, 'app.js must bump module imports to ?v=3xx');
  assert.equal(/\?v=29[56]/.test(indexHtml), false, 'index.html must not contain stale ?v=295/?v=296');
  assert.equal(/\?v=29[56]/.test(appJs), false, 'app.js must not contain stale ?v=295/?v=296');

  const allRealmFiles = collectFilesRecursive('sumi-realm', ['.html', '.css', '.js']);
  for (const file of allRealmFiles) {
    const src = fs.readFileSync(file, 'utf8');
    assert.equal(EMOJI_RE.test(src), false, `Raw structural Unicode emoji found in ${file}`);
    if ((file.endsWith('.js') && !file.endsWith('manifest.js')) || file.endsWith('.html')) {
      assert.equal(/\?v=29[56]/.test(src), false, `Stale ?v=295/?v=296 import found in ${file}`);
    }
  }
});

// ---------------------------------------------------------------------------
// 2. Map Engine: Outpost cache, 1-3 hex clusters, O(1) vision, Logistics lines & LOD batching
// ---------------------------------------------------------------------------
test('mapEngine.js: caches cachedOutpostRenderList, stamps O(1) revealedBitmap vision, renders 1-3 hex clusters & Logistics supply lines with batched LOD 0/1', () => {
  assert.equal(typeof mapEngineMod.computeOutpostHexes, 'function', 'computeOutpostHexes must be exported');
  assert.equal(typeof mapEngineMod.getMaxOutpostsForCitadelLevel, 'function', 'getMaxOutpostsForCitadelLevel must be exported');
  assert.equal(typeof mapEngineMod.getOutpostVisionRadius, 'function', 'getOutpostVisionRadius must be exported');
  assert.ok(mapEngineMod.OUTPOST_SPECIALTIES, 'OUTPOST_SPECIALTIES must be exported');
  assert.ok(mapEngineMod.OUTPOST_LEVELS, 'OUTPOST_LEVELS must be exported');

  // 1:1 backend parity for Lv.1..3 footprints and Lv.1..8 outpost caps
  for (let lv = 1; lv <= 3; lv += 1) {
    assert.deepEqual(mapEngineMod.computeOutpostHexes(312, 546, lv), backendComputeOutpostHexes(312, 546, lv));
    assert.equal(mapEngineMod.computeOutpostHexes(312, 546, lv).length, lv);
  }
  for (let citLv = 1; citLv <= 8; citLv += 1) {
    assert.equal(mapEngineMod.getMaxOutpostsForCitadelLevel(citLv), backendGetMaxOutposts(citLv));
  }

  // Automatic fallback to existing R2 sprites for all 4 outpost codex IDs
  for (const key of ['vg_bld_don_dien', 'vg_bld_tien_don_quan', 'vg_bld_tram_khoang', 'vg_bld_phe_tich']) {
    const fb = mapEngineMod.CODEX_FALLBACK_MAP?.[key];
    assert.ok(
      fb === 'vg_bld_thanh_lv1' || fb === 'vg_bld_thap_trinh_sat',
      `Expected R2 fallback sprite for ${key}, got ${fb}`,
    );
  }

  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevPerf = globalThis.performance;
  const doc = createMiniDom();
  const canvas = doc.createElement('canvas');
  canvas.width = 1092;
  canvas.height = 836;
  const minimap = doc.createElement('canvas');
  minimap.width = 160;
  minimap.height = 160;
  let rafQueue = [];

  globalThis.document = doc;
  globalThis.performance = { now: () => Date.now() };
  globalThis.window = {
    devicePixelRatio: 1,
    innerWidth: 1440,
    matchMedia: () => ({ matches: true }),
    requestAnimationFrame(fn) { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame() {},
    addEventListener() {},
    removeEventListener() {},
  };

  try {
    const engine = mapEngineMod.createHexMapEngine(canvas, minimap, {
      initialCenter: { q: 296, r: 558 },
      initialHexSize: 22,
      reducedMotion: true,
      useTileSprites: false,
    });

    // Far outpost at (660, 660) — initially in deep fog === 0
    assert.equal(engine.getFogLevel(660, 660), 0, 'Far hex (660, 660) starts shrouded in fog === 0');
    assert.equal(engine.getFogLevel(674, 660), 0, 'Hex 14 away from (660, 660) starts shrouded');

    const sampleOutposts = [
      {
        outpost_id: 'op_farm_1',
        name: 'Đồn Điền Giang Châu',
        specialty: 'farm_estate',
        center_q: 304,
        center_r: 554,
        level: 1,
        status: 'active',
        food_stock: 220,
        water_stock: 180,
        facilities: [{ q: 298, r: 552, slot_index: 0, building_id: 'agr_01_ruong_lua', level: 1 }],
        autoConvoy: { enabled: true, intervalHours: 6, safetyFloorPct: 25, direction: 'to_citadel' },
      },
      {
        outpost_id: 'op_fort_2',
        name: 'Quân Trại Bắc Cương',
        specialty: 'supply_fort',
        center_q: 660,
        center_r: 660,
        level: 3,
        status: 'active',
        food_stock: 500,
        water_stock: 300,
        facilities: [{ q: 660, r: 660, slotIndex: 0, buildingId: 'bld_10_thap_trinh_sat', level: 1 }],
        autoConvoy: { enabled: false },
      },
      {
        outpost_id: 'op_mine_3',
        name: 'Trạm Khoáng Tây',
        specialty: 'mining_camp',
        center_q: 308,
        center_r: 562,
        level: 2,
        status: 'active',
        food_stock: 150,
        water_stock: 120,
        facilities: [],
        autoConvoy: { enabled: false },
      },
      {
        outpost_id: 'op_ruin_4',
        name: 'Phế Tích Cũ',
        specialty: 'farm_estate',
        center_q: 720,
        center_r: 720,
        level: 1,
        status: 'ruined',
        facilities: [],
      },
    ];

    engine.setWorldState({
      myCitadel: { citadel_id: 'cit_1', center_q: 296, center_r: 558, level: 3, ownerName: 'Fuyumi' },
      outposts: sampleOutposts,
      visibleOutposts: [
        {
          outpost_id: 'op_ally_1',
          name: 'Tiền Đồn Đồng Minh',
          specialty: 'supply_fort',
          center_q: 290,
          center_r: 552,
          level: 2,
          status: 'active',
          canResupply: true,
        },
      ],
    });

    // Cached render list exists and stays referentially stable until state changes
    const cachedA = engine.getCachedOutpostRenderList();
    assert.equal(cachedA.length, 5, 'cachedOutpostRenderList must index own + visible outposts');
    assert.equal(cachedA.find((o) => o.outpostId === 'op_farm_1')?.footprint.length, 1);
    assert.equal(cachedA.find((o) => o.outpostId === 'op_mine_3')?.footprint.length, 2);
    assert.equal(cachedA.find((o) => o.outpostId === 'op_fort_2')?.footprint.length, 3);
    assert.equal(cachedA.find((o) => o.outpostId === 'op_ruin_4')?.codexId, 'vg_bld_phe_tich');
    assert.equal(engine.getCachedOutpostRenderList(), cachedA, 'cachedOutpostRenderList must remain cached across reads');

    // O(1) revealedBitmap vision stamp: supply_fort + watchtower => 16 hex vision!
    assert.equal(engine.getFogLevel(660, 660), 2, 'Active outpost center must be revealed (fog === 2)');
    assert.equal(engine.getFogLevel(674, 660), 2, 'Supply Fort + Watchtower must stamp 16-hex vision into revealedBitmap');
    // Ruined outpost stamps ZERO vision
    assert.equal(engine.getFogLevel(720, 720), 0, 'Ruined outpost must NOT reveal fog');

    // Render LOD 0 in Logistics overlay: dashed supply lines + Auto-Convoy arrow/label + bounded strokes (no per-hex regression)
    engine.setOverlay('logistics');
    engine.start();
    const ctxMock = canvas.getContext('2d');
    ctxMock._calls.strokes = 0;
    ctxMock._calls.setLineDash = [];
    ctxMock._calls.fillTexts = [];
    while (rafQueue.length > 0) {
      const fn = rafQueue.shift();
      fn(Date.now());
    }

    const hasDashedSupplyLine = ctxMock._calls.setLineDash.some((d) => Array.isArray(d) && d.length >= 2 && d[0] > 0);
    assert.equal(hasDashedSupplyLine, true, 'Logistics overlay must draw crisp dashed supply lines');
    const renderedLabels = ctxMock._calls.fillTexts.map((t) => t.text).join(' | ');
    assert.match(renderedLabels, /Đồn Điền Giang Châu/, 'Outpost nameplate must render on canvas');
    assert.match(renderedLabels, /Tự Động 6g|6g/, 'Active Auto-Convoy route must render interval indicator on Logistics overlay');
    // LOD 0 batched strokes check: even with ~500 visible hexes + citadels + outposts, stroke() count must remain well below 250!
    assert.equal(ctxMock._calls.strokes < 250, true, `Expected batched strokes (< 250), got ${ctxMock._calls.strokes}`);

    engine.destroy();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.performance = prevPerf;
  }
});

// ---------------------------------------------------------------------------
// 3. Citadel Panel: Thành Chính | Tiền Đồn (N/Max) Switcher & Full Outpost Management
// ---------------------------------------------------------------------------
test('citadelPanel.js: switches Main Citadel <-> Outposts #1..#4, filters specialty allowlist, shows Lv.1->3 checklist, Auto-Convoy 6/12/24h & 25% floor, and dispatches outpost actions', async () => {
  assert.equal(typeof citadelPanelMod.getAllowedFacilitiesForOutpost, 'function');
  assert.equal(typeof citadelPanelMod.evaluateOutpostUpgradeReadiness, 'function');

  // Allowlist must exclude forbidden Citadel-only buildings (refinery, elite academy, civic life)
  const farmAllowed = citadelPanelMod.getAllowedFacilitiesForOutpost('farm_estate').map((f) => f.buildingId);
  assert.equal(farmAllowed.includes('agr_01_ruong_lua'), true);
  assert.equal(farmAllowed.includes('bld_13_gieng_nuoc'), true);
  assert.equal(farmAllowed.includes('bld_18_lo_tinh_luyen'), false, 'Refinery must be blocked in Outposts');
  assert.equal(farmAllowed.includes('bld_17_trai_luyen_binh'), false, 'Elite Academy must be blocked in Outposts');
  assert.equal(farmAllowed.includes('bld_05_an_ninh'), false, 'Civic Security must be blocked in Outposts');

  const fortAllowed = citadelPanelMod.getAllowedFacilitiesForOutpost('supply_fort').map((f) => f.buildingId);
  assert.equal(fortAllowed.includes('bld_11_benh_vien'), true, 'Supply Fort must allow Hospital');
  assert.equal(fortAllowed.includes('agr_02_vuon_linh_qua'), false, 'Supply Fort must NOT allow Fruit Garden');

  const prevDoc = globalThis.document;
  const doc = createMiniDom();
  globalThis.document = doc;

  try {
    const slot = doc.createElement('div');
    doc.body.appendChild(slot);
    const actions = [];
    const openConvoyReqs = [];

    const state = {
      authenticated: true,
      currentStage: 2,
      citadel: {
        citadel_id: 'cit_1',
        name: 'Thanh Thảo Thành',
        center_q: 296,
        center_r: 558,
        level: 7,
        inventory_json: {
          ref_19_vat_lieu_tuong: 40,
          ref_20_da_khac_an: 25,
          ref_17_thep_tinh_luyen: 15,
        },
      },
      economy: { pureTl: 12000, pvpLootTl: 0 },
      warehouse: {
        items: { ref_19_vat_lieu_tuong: 40, ref_20_da_khac_an: 25, ref_17_thep_tinh_luyen: 15 },
        refined: { ref_19_vat_lieu_tuong: 40, ref_20_da_khac_an: 25, ref_17_thep_tinh_luyen: 15 },
      },
      selectedHex: { q: 400, r: 450 },
      maxOutposts: 4,
      outposts: [
        {
          outpost_id: 'op_1',
          name: 'Đồn Điền Lõi',
          specialty: 'farm_estate',
          center_q: 400,
          center_r: 450,
          level: 1,
          status: 'active',
          food_stock: 260,
          water_stock: 190,
          hp: 600,
          max_hp: 600,
          def_power: 120,
          isInCore: true,
          upkeepTlPerDay: 156,
          garrison_json: { worker: 15, infantry: 20 },
          inventory_json: { raw_01_lua_gao: 45 },
          hexes: [{ q: 400, r: 450 }],
          facilities: [],
          autoConvoy: { enabled: false, intervalHours: 6, safetyFloorPct: 25, direction: 'to_citadel', foodQty: 80, waterQty: 40, workersCount: 5 },
        },
        {
          outpost_id: 'op_2',
          name: 'Trạm Khoáng Bắc',
          specialty: 'mining_camp',
          center_q: 312,
          center_r: 540,
          level: 2,
          status: 'active',
          food_stock: 300,
          water_stock: 210,
          hp: 1100,
          max_hp: 1100,
          def_power: 220,
          isInCore: false,
          upkeepTlPerDay: 180,
          garrison_json: { worker: 30 },
          inventory_json: { raw_16_khoang_tho_linh_thach: 95 },
          hexes: [{ q: 312, r: 540 }, { q: 313, r: 540 }],
          facilities: [],
          autoConvoy: { enabled: true, intervalHours: 12, safetyFloorPct: 25, direction: 'to_citadel', foodQty: 0, waterQty: 0, workersCount: 5 },
        },
      ],
    };

    let failNextAutoConvoy = false;
    const panel = citadelPanelMod.mountCitadelPanel(slot, {
      state,
      onAction: async (type, payload) => {
        actions.push({ type, payload });
        if (type === 'outpost_auto_convoy' && failNextAutoConvoy) {
          failNextAutoConvoy = false;
          return { ok: false, message: 'Từ chối lưu Auto-Convoy' };
        }
        return { ok: true, message: 'OK' };
      },
      openDispatchModal: (req) => {
        openConvoyReqs.push(req);
      },
    });

    // Top switcher must show Thành Chính | Tiền Đồn (2/4)
    const outpostsTabBtn = slot.querySelector('[data-citadel-view="outposts"]');
    const mainTabBtn = slot.querySelector('[data-citadel-view="main"]');
    assert.ok(mainTabBtn, 'Main Citadel switcher button must exist');
    assert.ok(outpostsTabBtn, 'Outposts switcher button must exist');
    assert.match(outpostsTabBtn.textContent, /Tiền Đồn \(2\/4\)/);

    // Switch to Outposts tab
    outpostsTabBtn.click();
    assert.match(slot.textContent, /Đồn Điền Lõi/);
    assert.match(slot.textContent, /260/); // Local food stock
    assert.match(slot.textContent, /190/); // Local water stock
    assert.match(slot.textContent, /45/);  // Local raw stock
    assert.match(slot.textContent, /\+30%.*250×250|Bảo trì Lõi 250×250/);

    // Outpost build select must ONLY include farm_estate allowlist
    const opBuildSelect = slot.querySelector('#outpostFacilitySelect');
    assert.ok(opBuildSelect, 'Outpost facility select must exist');
    const optionValues = opBuildSelect.querySelectorAll('option').map((o) => o.value);
    assert.equal(optionValues.includes('agr_01_ruong_lua') || optionValues.includes('ruong_lua'), true);
    assert.equal(optionValues.includes('bld_18_lo_tinh_luyen') || optionValues.includes('lo_tinh_luyen'), false);

    // Click build facility in slot 0
    const buildBtn = slot.querySelector('[data-action="outpost-build"]');
    assert.ok(buildBtn && !buildBtn.disabled, 'Outpost build button should be enabled');
    buildBtn.click();
    assert.equal(actions.some((a) => a.type === 'outpost_build' && a.payload.outpostId === 'op_1'), true);

    // Click upgrade Lv.1 -> Lv.2 (Stage 2 + sufficient TL/materials)
    const upgradeBtn = slot.querySelector('[data-action="outpost-upgrade"]');
    assert.ok(upgradeBtn && !upgradeBtn.disabled, 'Outpost Lv.1->2 upgrade should be enabled at Stage 2 with enough mats');
    upgradeBtn.click();
    assert.equal(actions.some((a) => a.type === 'outpost_upgrade' && a.payload.outpostId === 'op_1'), true);

    // Click Cử Đoàn Tiếp Tế
    const convoyBtn = slot.querySelector('[data-action="outpost-convoy-to"]');
    assert.ok(convoyBtn, 'Cử Đoàn Tiếp Tế button must exist');
    convoyBtn.click();
    assert.equal(openConvoyReqs.length, 1);
    assert.equal(openConvoyReqs[0].missionType, 'supply_convoy');
    assert.equal(openConvoyReqs[0].toOutpostId, 'op_1');

    // Stage 2+ Auto-Convoy config: toggling checkbox unsaved MUST NOT flip persisted header badge!
    const acCheck = slot.querySelector('#outpostAutoConvoyEnabled');
    assert.ok(acCheck, 'Auto-Convoy checkbox must exist');
    assert.equal(acCheck.checked, false);
    assert.match(slot.textContent, /Thủ Công/, 'Persisted status badge must start as Thủ Công');
    assert.equal(/Tự Động 6g|Tự Động 12g|Tự Động 24g/.test(slot.textContent), false, 'Unsaved disabled outpost must not show active Auto-Convoy badge');

    acCheck.checked = true;
    acCheck.dispatchEvent({ type: 'change', target: acCheck });
    // After unsaved toggle, header badge must STILL reflect persisted server state ('Thủ Công')!
    assert.equal(/Tự Động 6g|Tự Động 12g|Tự Động 24g/.test(slot.textContent), false, 'Unsaved checkbox toggle must NOT flip persisted header badge');

    // Pick 12h, enforce >= 25% safety floor, submit
    const int12Btn = slot.querySelector('[data-auto-convoy-interval="12"]');
    assert.ok(int12Btn, 'Auto-Convoy 12h interval button must exist');
    int12Btn.click();
    const saveAutoBtn = slot.querySelector('[data-action="outpost-auto-convoy"]');
    assert.ok(saveAutoBtn && !saveAutoBtn.disabled, 'Save Auto-Convoy button must be enabled at Stage 2+');
    saveAutoBtn.click();
    const acAction = actions.find((a) => a.type === 'outpost_auto_convoy');
    assert.ok(acAction, 'Saving Auto-Convoy must dispatch outpost_auto_convoy');
    assert.equal(acAction.payload.outpostId, 'op_1');
    assert.equal(acAction.payload.intervalHours, 12);
    assert.equal(acAction.payload.safetyFloorPct >= 25, true);

    // Server refresh updates persisted autoConvoy -> draft and header badge MUST reconcile cleanly!
    const nextStateFromServer = {
      ...state,
      outposts: state.outposts.map((o) => (
        o.outpost_id === 'op_1'
          ? {
              ...o,
              autoConvoy: {
                enabled: true,
                intervalHours: 24,
                safetyFloorPct: 30,
                direction: 'to_outpost',
                foodQty: 120,
                waterQty: 50,
                workersCount: 5,
              },
            }
          : o
      )),
    };
    panel.update(nextStateFromServer);
    assert.match(slot.textContent, /Tự Động 24g/, 'Persisted header badge must update after server autoConvoy refresh');
    const syncedCheck = slot.querySelector('#outpostAutoConvoyEnabled');
    assert.equal(syncedCheck.checked, true, 'Draft checkbox must resync with fresh server autoConvoy');
    const syncedDir = slot.querySelector('#outpostAutoConvoyDir');
    assert.equal(syncedDir.value, 'to_outpost', 'Draft direction must resync with fresh server autoConvoy');
    const syncedFloor = slot.querySelector('#outpostAutoConvoyFloor');
    assert.equal(syncedFloor.value, '30', 'Draft safetyFloorPct must resync with fresh server autoConvoy');

    // Failed Save must revert dirty draft back to persisted server snapshot
    syncedCheck.checked = false;
    syncedCheck.dispatchEvent({ type: 'change', target: syncedCheck });
    failNextAutoConvoy = true;
    slot.querySelector('[data-action="outpost-auto-convoy"]').click();
    await Promise.resolve();
    const revertedCheck = slot.querySelector('#outpostAutoConvoyEnabled');
    assert.equal(revertedCheck.checked, true, 'Failed Auto-Convoy save must reset draft back to persisted server state');

    // Dismantle / Abandon (40% refund)
    const abandonBtn = slot.querySelector('[data-action="outpost-abandon"]');
    assert.ok(abandonBtn, 'Phá Dỡ & Thu Hồi 40% button must exist');
    abandonBtn.click(); // Arm confirmation
    const confirmAbandonBtn = slot.querySelector('[data-action="outpost-abandon-confirm"]') || slot.querySelector('[data-action="outpost-abandon"]');
    confirmAbandonBtn.click();
    assert.equal(actions.some((a) => a.type === 'outpost_abandon' && a.payload.outpostId === 'op_1'), true);

    // Switch to Outpost #2
    const op2Btn = slot.querySelector('[data-select-outpost="op_2"]');
    assert.ok(op2Btn, 'Outpost #2 selector pill must exist');
    op2Btn.click();
    assert.match(slot.textContent, /Trạm Khoáng Bắc/);
    assert.match(slot.textContent, /95/); // Local raw ore stock

    panel.destroy();
  } finally {
    globalThis.document = prevDoc;
  }
});

// ---------------------------------------------------------------------------
// 4. Dispatch Modal & March Panel: Origin Base Dropdown, Relay Marches, Convoy & Found Outpost
// ---------------------------------------------------------------------------
test('dispatchModal.js & marchPanel.js: support Origin Base dropdown (fromOutpostId), supply_convoy, garrison_transfer & found_outpost', async () => {
  const prevDoc = globalThis.document;
  const doc = createMiniDom();
  globalThis.document = doc;

  try {
    const state = {
      authenticated: true,
      hasServerInventory: true,
      currentStage: 3,
      season: 'spring',
      timeOfDay: 'day',
      citadel: { citadel_id: 'cit_1', name: 'Thanh Thảo Thành', center_q: 296, center_r: 558, level: 4, food_stock: 600, water_stock: 500 },
      armyUnits: { infantry: 80, cavalry: 40, archer: 20, shield: 10, mage: 0, beast_tamer: 0, scout: 20, siege: 0, worker: 35 },
      availableUnits: { infantry: 80, cavalry: 40, archer: 20, shield: 10, mage: 0, beast_tamer: 0, scout: 20, siege: 0, worker: 35 },
      foodStock: 600,
      waterStock: 500,
      warehouse: { items: { ref_19_vat_lieu_tuong: 20, ref_21_go_dong_xe: 20, wagon: 2, boat: 1 }, wagons: 2, boats: 1, refinedTotal: 40 },
      economy: { pureTl: 5000, pvpLootTl: 0 },
      selectedHex: { q: 355, r: 540 },
      selectedTile: { q: 355, r: 540, biomeId: 1 },
      outposts: [
        {
          outpost_id: 'op_fort_1',
          name: 'Quân Trại Tiền Tuyến #1',
          specialty: 'supply_fort',
          center_q: 345,
          center_r: 540,
          level: 2,
          status: 'active',
          food_stock: 300,
          water_stock: 200,
          garrison_json: { infantry: 50, cavalry: 30, scout: 10, worker: 15 },
          inventory_json: { raw_16_khoang_tho_linh_thach: 60 },
        },
      ],
      marches: [
        {
          march_id: 'm_convoy_1',
          missionType: 'supply_convoy',
          status: 'marching',
          from: { q: 296, r: 558 },
          to: { q: 345, r: 540 },
          fromOutpostId: null,
          toOutpostId: 'op_fort_1',
          totalUnits: 10,
          startedAt: new Date(Date.now() - 10_000).toISOString(),
          etaAt: new Date(Date.now() + 60_000).toISOString(),
        },
      ],
      pets: [],
    };

    // 4a. Dispatch Modal: Relay march from Outpost #1 passes fromOutpostId
    const backdrop = doc.createElement('div');
    doc.body.appendChild(backdrop);
    const modal = dispatchModalMod.mountDispatchModal(backdrop, { getState: () => state });
    let submitted = null;

    modal.open(
      {
        missionType: 'march',
        target: { q: 355, r: 540, biomeId: 1, title: 'Mục tiêu (355, 540)' },
      },
      async (payload) => {
        submitted = payload;
        return { ok: true };
      },
    );

    const originSelect = backdrop.querySelector('#dispatchOriginSelect');
    assert.ok(originSelect, 'Dispatch modal must render Origin Base dropdown (#dispatchOriginSelect)');
    const originOpts = originSelect.querySelectorAll('option');
    assert.equal(originOpts.length, 2, 'Origin Base dropdown should list Main Citadel + 1 active Outpost');
    assert.equal(originOpts[1].value, 'op_fort_1');

    // Switch origin to Tiền Đồn #1
    originSelect.value = 'op_fort_1';
    originSelect.dispatchEvent({ type: 'change', target: originSelect });

    const confirmBtn = backdrop.querySelector('[data-action="dispatch-confirm"]');
    assert.ok(confirmBtn && !confirmBtn.disabled, 'Confirm button should be enabled using Outpost garrison');
    confirmBtn.click();
    await Promise.resolve();

    assert.ok(submitted, 'Dispatch modal must invoke submit callback');
    assert.equal(submitted.fromOutpostId, 'op_fort_1', 'Relay march must pass fromOutpostId');
    assert.deepEqual(submitted.origin, { q: 345, r: 540 }, 'Relay march origin must match Outpost center');

    // 4b. Dispatch Modal: supply_convoy hides unused march-ration sliders, live-refreshes cargo inputs, blocks 0 cargo, and labels kho Tiền Đồn on shortage
    submitted = null;
    modal.open(
      {
        missionType: 'supply_convoy',
        fromOutpostId: 'op_fort_1',
        toOutpostId: null,
        target: { q: 296, r: 558, biomeId: 1, title: 'Rút hàng về Thành Chính' },
      },
      async (payload) => {
        submitted = payload;
        return { ok: true };
      },
    );
    assert.equal(
      backdrop.querySelector('.dispatch-supply-sliders'),
      null,
      'supply_convoy must hide unused march-ration sliders',
    );
    const convoyFoodEl = backdrop.querySelector('#convoyFoodInput');
    const convoyWaterEl = backdrop.querySelector('#convoyWaterInput');
    const convoyRawCheck = backdrop.querySelector('#convoyTransferRawCheck');
    const convoyConfirm = backdrop.querySelector('[data-action="dispatch-confirm"]');
    assert.ok(convoyFoodEl && convoyWaterEl && convoyRawCheck && convoyConfirm);

    // Zero cargo (0 food, 0 water, unchecked raw) must disable submit live!
    convoyFoodEl.value = '0';
    convoyFoodEl.dispatchEvent({ type: 'input', target: convoyFoodEl });
    convoyWaterEl.value = '0';
    convoyWaterEl.dispatchEvent({ type: 'input', target: convoyWaterEl });
    convoyRawCheck.checked = false;
    convoyRawCheck.dispatchEvent({ type: 'change', target: convoyRawCheck });
    assert.equal(convoyConfirm.disabled, true, 'supply_convoy with 0 cargo must disable submit');
    assert.match(backdrop.textContent, /ít nhất 1 tấn Lương/);

    // Exceeding Outpost food stock (9999 > 300) must disable submit & show "kho Tiền Đồn" (not "kho Thành")
    convoyFoodEl.value = '9999';
    convoyFoodEl.dispatchEvent({ type: 'input', target: convoyFoodEl });
    assert.equal(convoyConfirm.disabled, true, 'supply_convoy exceeding local stock must disable submit');
    assert.match(backdrop.textContent, /kho Tiền Đồn/, 'Outpost shortage banner must say kho Tiền Đồn');
    assert.equal(/vượt kho Thành/.test(backdrop.textContent), false, 'Outpost shortage banner must NOT say vượt kho Thành');

    // Valid cargo restores submit button live
    convoyFoodEl.value = '50';
    convoyFoodEl.dispatchEvent({ type: 'input', target: convoyFoodEl });
    assert.equal(convoyConfirm.disabled, false, 'Valid cargo input must re-enable submit live');
    convoyConfirm.click();
    await Promise.resolve();
    assert.equal(submitted.missionType, 'supply_convoy');
    assert.equal(submitted.fromOutpostId, 'op_fort_1');
    assert.equal(submitted.food, 50);

    // 4b-2. Dispatch Modal: supply_convoy Citadel -> Outpost submits toOutpostId
    submitted = null;
    modal.open(
      {
        missionType: 'supply_convoy',
        fromOutpostId: null,
        toOutpostId: 'op_fort_1',
        target: { q: 345, r: 540, biomeId: 1, title: 'Tiếp tế Quân Trại Tiền Tuyến #1' },
      },
      async (payload) => {
        submitted = payload;
        return { ok: true };
      },
    );
    const convoyToConfirm = backdrop.querySelector('[data-action="dispatch-confirm"]');
    assert.ok(convoyToConfirm && !convoyToConfirm.disabled);
    convoyToConfirm.click();
    await Promise.resolve();
    assert.equal(submitted.missionType, 'supply_convoy');
    assert.equal(submitted.toOutpostId, 'op_fort_1');

    // 4c. Dispatch Modal: found_outpost inside 250x250 core shows +30% badge & submits specialty + >=10 workers
    submitted = null;
    modal.open(
      {
        missionType: 'found_outpost',
        specialty: 'supply_fort',
        target: { q: 400, r: 450, biomeId: 1, title: 'Lập Tiền Đồn (400, 450)' },
      },
      async (payload) => {
        submitted = payload;
        return { ok: true };
      },
    );
    assert.match(backdrop.textContent, /\+30% Bảo trì Lõi 250×250/, 'Founding inside 250x250 core must show +30% upkeep badge');
    const mineSpecBtn = backdrop.querySelector('[data-found-specialty="mining_camp"]');
    assert.ok(mineSpecBtn, 'Specialty picker in found_outpost modal must exist');
    mineSpecBtn.click();
    const foundConfirm = backdrop.querySelector('[data-action="dispatch-confirm"]');
    assert.ok(foundConfirm && !foundConfirm.disabled);
    foundConfirm.click();
    await Promise.resolve();
    assert.equal(submitted.missionType, 'found_outpost');
    assert.equal(submitted.specialty, 'mining_camp');
    assert.equal((submitted.units?.worker || 0) >= 10, true, 'Founding march must include >= 10 workers');

    // 4d. March Panel: Origin Base dropdown passes fromOutpostId on march_dispatch
    const marchSlot = doc.createElement('div');
    doc.body.appendChild(marchSlot);
    const marchActions = [];
    const mPanel = marchPanelMod.mountMarchPanel(marchSlot, {
      state,
      onAction: async (type, payload) => {
        marchActions.push({ type, payload });
        return { ok: true };
      },
    });
    const marchOriginSelect = marchSlot.querySelector('#marchOriginSelect');
    assert.ok(marchOriginSelect, 'marchPanel must render Origin Base dropdown (#marchOriginSelect)');
    marchOriginSelect.value = 'op_fort_1';
    marchOriginSelect.dispatchEvent({ type: 'change', target: marchOriginSelect });
    const marchBtn = marchSlot.querySelector('[data-action="march-dispatch"]');
    assert.ok(marchBtn && !marchBtn.disabled);
    marchBtn.click();
    await Promise.resolve();
    const dispatched = marchActions.find((a) => a.type === 'march_dispatch');
    assert.ok(dispatched, 'marchPanel dispatch must fire march_dispatch');
    assert.equal(dispatched.payload.fromOutpostId, 'op_fort_1', 'marchPanel must pass fromOutpostId when Outpost origin selected');
    assert.match(marchSlot.textContent, /Tiếp Tế/, 'marchPanel active marches list must label supply_convoy clearly');

    // Also verify selectOriginOutpost() API and Outpost shortage label ('kho Tiền Đồn')
    assert.equal(typeof mPanel.selectOriginOutpost, 'function', 'marchPanel must expose selectOriginOutpost()');
    const lowFoodState = {
      ...state,
      outposts: state.outposts.map((o) => ({ ...o, food_stock: 1, water_stock: 0 })),
    };
    mPanel.update(lowFoodState);
    const foodRangeEl = marchSlot.querySelectorAll('input').find((el) => el.getAttribute('aria-label')?.includes('Lương Thực'));
    assert.ok(foodRangeEl, 'marchPanel food range slider must exist');
    foodRangeEl.value = '20';
    foodRangeEl.dispatchEvent({ type: 'input', target: foodRangeEl });
    assert.match(marchSlot.textContent, /kho Tiền Đồn/, 'marchPanel Outpost food shortage must say kho Tiền Đồn');
    assert.equal(/vượt kho Thành/.test(marchSlot.textContent), false, 'marchPanel Outpost food shortage must NOT say vượt kho Thành');

    mPanel.destroy();
    modal.destroy();
  } finally {
    globalThis.document = prevDoc;
  }
});

// ---------------------------------------------------------------------------
// 5. App Integration: Right-Click Lập Tiền Đồn Popover + Live /api/realm/outpost/* Hydration & Calls
// ---------------------------------------------------------------------------
test('app.js: right-click on revealed empty core hex shows Lập Tiền Đồn + specialty picker + +30% core badge and hydrates outposts from /api/realm/state', async () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevPerf = globalThis.performance;
  const doc = createMiniDom();
  const ids = [
    'hexCanvas', 'minimapCanvas', 'mapStage', 'hexInspector', 'closeDrawerBtn',
    'teleCoords', 'teleFps', 'teleLod', 'wsStatusPill', 'wsStatusText', 'worldClockBadge',
    'seasonStageBadge', 'stageRoadmapPopover', 'realmToast', 'foundingBanner', 'sfxToggleBtn', 'sfxToggleLabel',
    'mapEntityPopover', 'entityPopoverThumb', 'entityPopoverEyebrow', 'entityPopoverTitle',
    'entityPopoverBadge', 'entityPopoverSub', 'entityPopoverStats', 'entityPopoverActions',
    'closeEntityPopoverBtn', 'inspEntitySlot', 'cycleHexGridBtn', 'hexGridBadge',
    'zoomInBtn', 'zoomOutBtn', 'zoomOverviewBtn', 'btnReturnHome',
    'minimapOverlayLabel', 'legendWaterText', 'toggleRadarBtn', 'radarBadge', 'toggleNoBaseBtn', 'noBaseBadge',
    'authLoginBtn', 'authLogoutBtn', 'authUserPill', 'authUserLabel',
    'railViewInspector', 'inspBiome', 'inspCoords', 'inspDifficulty', 'inspFogState', 'inspFaction',
    'inspTradeCity', 'inspBaseRule', 'inspSoil', 'inspWater', 'inspBuff', 'inspDebuff',
    'inspRawList', 'inspDemandList', 'inspDistance', 'etaCav', 'etaPet', 'etaScout', 'etaInf', 'etaOther',
    'panelSlotCitadel', 'panelSlotMarch', 'panelSlotTrade', 'panelSlotLabyrinth', 'panelSlotBridge',
    'modalSlotPermadeath', 'modalSlotDispatch',
    'hudTriLinh', 'hudArmyTotal', 'hudFoodStock', 'hudWaterStock', 'hudWarehouseTotal',
  ];
  const popoverChildIds = new Set([
    'entityPopoverThumb', 'entityPopoverEyebrow', 'entityPopoverTitle',
    'entityPopoverBadge', 'entityPopoverSub', 'entityPopoverStats', 'entityPopoverActions',
    'closeEntityPopoverBtn',
  ]);
  for (const id of ids) {
    const tag = id.includes('Canvas')
      ? 'canvas'
      : id === 'authLoginBtn'
        ? 'a'
        : (id.includes('Btn') || id === 'seasonStageBadge' ? 'button' : 'div');
    const n = doc.createElement(tag);
    n.id = id;
    if (id === 'stageRoadmapPopover' || id === 'mapEntityPopover' || id === 'modalSlotDispatch') n.hidden = true;
    const parent = popoverChildIds.has(id) ? (doc.getElementById('mapEntityPopover') || doc.body) : doc.body;
    parent.appendChild(n);
  }
  for (const tabKey of ['inspector', 'citadel', 'march', 'trade', 'labyrinth', 'bridge']) {
    const t = doc.createElement('button');
    t.setAttribute('data-rail-tab', tabKey);
    doc.body.appendChild(t);
  }

  globalThis.document = doc;
  globalThis.performance = { now: () => Date.now() };
  globalThis.window = {
    innerWidth: 1440,
    devicePixelRatio: 1,
    location: { origin: 'https://realm.thodong.com', href: 'https://realm.thodong.com/', search: '' },
    matchMedia: () => ({ matches: true }),
    requestAnimationFrame() { return 1; },
    cancelAnimationFrame() {},
    addEventListener() {},
    removeEventListener() {},
  };

  const apiCalls = [];
  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    apiCalls.push({ url: u, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    if (u.endsWith('/api/auth/discord/session')) {
      return new Response(JSON.stringify({
        ok: true,
        configured: true,
        authenticated: true,
        user: { id: '757091869183311872', username: 'fuyumi', global_name: 'Fuyumi' },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u.endsWith('/api/realm/state')) {
      return new Response(JSON.stringify({
        ok: true,
        authenticated: true,
        currentStage: 2,
        citadel: { citadel_id: 'cit_1', name: 'Thành Fuyumi', center_q: 296, center_r: 558, level: 3, food_stock: 500, water_stock: 500 },
        otherCitadels: [],
        maxOutposts: 2,
        outposts: [
          {
            outpost_id: 'op_live_1',
            name: 'Đồn Điền Sông',
            specialty: 'farm_estate',
            center_q: 308,
            center_r: 550,
            level: 1,
            status: 'active',
            food_stock: 180,
            water_stock: 140,
            garrison_json: { worker: 12, infantry: 10 },
            inventory_json: {},
            hexes: [{ q: 308, r: 550 }],
            facilities: [],
            autoConvoy: { enabled: false },
          },
        ],
        visibleOutposts: [],
        facilities: [],
        marches: [],
        armyUnits: { infantry: 50, cavalry: 20, worker: 25 },
        availableUnits: { infantry: 50, cavalry: 20, worker: 25 },
        warehouse: { items: { ref_19_vat_lieu_tuong: 20, ref_21_go_dong_xe: 20 }, raw: {}, refined: { ref_19_vat_lieu_tuong: 20, ref_21_go_dong_xe: 20 }, wagons: 1, boats: 0 },
        economy: { pureTl: 8000, pvpLootTl: 0 },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u.includes('/api/realm/outpost/found')) {
      return new Response(JSON.stringify({ ok: true, message: 'Đã cử Đoàn Khai Hoang lập Tiền Đồn!' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const app = await appMod.bootRealmApp({ fetchImpl: mockFetch });
    assert.equal(app.appState.outposts.length, 1, 'appState.outposts must hydrate from /api/realm/state');
    assert.equal(app.appState.maxOutposts, 2, 'appState.maxOutposts must hydrate from /api/realm/state');

    // Pick a revealed empty land hex inside 250x250 core (e.g. near (400, 450), r > 10 from capital (450, 450))
    let coreQ = 400;
    let coreR = 450;
    for (let dq = 0; dq < 20; dq += 1) {
      const t = mapEngineMod.getTileData(400 + dq, 450);
      if (!t.water && !t.hasMine && !mapEngineMod.isImperialCapitalHex(t.q, t.r) && mapEngineMod.isInsideNoBaseCore(t.q, t.r)) {
        coreQ = t.q;
        coreR = t.r;
        break;
      }
    }
    const coreTile = mapEngineMod.getTileData(coreQ, coreR);
    app.renderInspector({
      ...coreTile,
      biome: mapEngineMod.BIOMES_DATA[coreTile.biomeId],
      fog: 2,
      inNoBaseCore: true,
      isCapital: false,
      trigger: 'contextmenu',
      screenX: 300,
      screenY: 300,
    });

    const pop = doc.getElementById('mapEntityPopover');
    assert.equal(pop.hidden, false, 'Right-click popover must open on empty revealed land hex');
    assert.match(pop.textContent, /Lập Tiền Đồn/, 'Right-click popover must expose Lập Tiền Đồn action');
    assert.match(pop.textContent, /\+30% Bảo trì Lõi 250×250/, 'Core empty land hex must display +30% Bảo trì Lõi 250×250 badge');
    // Minor #1: inspEntitySlot must also receive extraNodes (outpost specialty bar + core badge)
    const inspSlot = doc.getElementById('inspEntitySlot');
    assert.match(inspSlot.textContent, /\+30% Bảo trì Lõi 250×250/, 'inspEntitySlot must also render extraNodes');

    const foundBtn = pop.querySelector('[data-action="context-found-outpost"]');
    assert.ok(foundBtn && !foundBtn.disabled, 'Lập Tiền Đồn button must be enabled');
    foundBtn.click();

    const modalSlot = doc.getElementById('modalSlotDispatch');
    assert.equal(modalSlot.hidden, false, 'Clicking Lập Tiền Đồn must open dispatch modal in found_outpost mode');
    const confirmFound = modalSlot.querySelector('[data-action="dispatch-confirm"]');
    assert.ok(confirmFound && !confirmFound.disabled);
    confirmFound.click();

    await new Promise((r) => setTimeout(r, 20));
    const foundCall = apiCalls.find((c) => c.url.endsWith('/api/realm/outpost/found'));
    assert.ok(foundCall, 'Submitting found_outpost modal must call POST /api/realm/outpost/found');
    assert.equal(foundCall.body.q, coreQ);
    assert.equal(foundCall.body.r, coreR);
    assert.ok(['farm_estate', 'supply_fort', 'mining_camp'].includes(foundCall.body.specialty));

    // Also verify relay harvest & relay march from Outpost #1 pass fromOutpostId to live API routes
    app.openDispatchModal({
      missionType: 'harvest',
      fromOutpostId: 'op_live_1',
      target: { q: 312, r: 550, biomeId: 1, title: 'Mỏ Sắt (312, 550)' },
      harvestInfo: { rawId: 'raw_11_quang_sat_dong', rawName: 'Quặng Sắt & Đồng Thô' },
    });
    const confirmHarvest = modalSlot.querySelector('[data-action="dispatch-confirm"]');
    assert.ok(confirmHarvest && !confirmHarvest.disabled);
    confirmHarvest.click();
    await new Promise((r) => setTimeout(r, 20));
    const harvestCall = apiCalls.find((c) => c.url.endsWith('/api/realm/mine/harvest'));
    assert.ok(harvestCall, 'Harvest dispatch must call POST /api/realm/mine/harvest');
    assert.equal(harvestCall.body.fromOutpostId, 'op_live_1', 'Relay mine harvest must send fromOutpostId');

    app.openDispatchModal({
      missionType: 'march',
      fromOutpostId: 'op_live_1',
      target: { q: 316, r: 550, biomeId: 1, title: 'Hành quân (316, 550)' },
    });
    const confirmRelay = modalSlot.querySelector('[data-action="dispatch-confirm"]');
    assert.ok(confirmRelay && !confirmRelay.disabled);
    confirmRelay.click();
    await new Promise((r) => setTimeout(r, 20));
    const relayCall = apiCalls.find((c) => c.url.endsWith('/api/realm/marches/dispatch'));
    assert.ok(relayCall, 'Relay march dispatch must call POST /api/realm/marches/dispatch');
    assert.equal(relayCall.body.fromOutpostId, 'op_live_1', 'Relay march must send fromOutpostId');

    // Important #1 Regression: Clicking owned active Outpost -> "Xuất Quân Từ Đây" must NOT open a dead-end dist===0 Dispatch Modal;
    // instead it selects op_live_1 in marchPanel + appState.preferredOriginOutpostId and defaults subsequent right-click marches to it!
    const opTile = mapEngineMod.getTileData(308, 550);
    app.renderInspector({
      ...opTile,
      biome: mapEngineMod.BIOMES_DATA[opTile.biomeId],
      fog: 2,
      trigger: 'click',
      screenX: 240,
      screenY: 260,
    });
    const relayOriginBtn = pop.querySelector('[data-action="popover-relay-outpost"]');
    assert.ok(relayOriginBtn, 'Owned active Outpost popover must render Xuất Quân Từ Đây button');
    relayOriginBtn.click();
    assert.equal(modalSlot.hidden, true, 'Xuất Quân Từ Đây must NOT open a dead-end dist===0 Dispatch Modal');
    assert.equal(app.appState.preferredOriginOutpostId, 'op_live_1', 'preferredOriginOutpostId must be set to op_live_1');
    const marchOriginSel = doc.getElementById('panelSlotMarch').querySelector('#marchOriginSelect');
    assert.equal(marchOriginSel?.value, 'op_live_1', 'marchPanel origin dropdown must be preselected to op_live_1');
    assert.match(doc.getElementById('realmToast').textContent, /Đã chọn Tiền Đồn làm điểm xuất phát/);

    // Subsequent right-click on a different target hex -> Hành Quân must default Dispatch Modal origin to op_live_1 with non-zero dist!
    app.renderInspector({
      ...coreTile,
      biome: mapEngineMod.BIOMES_DATA[coreTile.biomeId],
      fog: 2,
      trigger: 'contextmenu',
      screenX: 320,
      screenY: 320,
    });
    const ctxMarchBtn = pop.querySelector('[data-action="context-march-here"]');
    assert.ok(ctxMarchBtn, 'Context popover must render Hành Quân button');
    ctxMarchBtn.click();
    assert.equal(modalSlot.hidden, false, 'Right-click Hành Quân must open Dispatch Modal');
    const modalOriginSel = modalSlot.querySelector('#dispatchOriginSelect');
    assert.equal(modalOriginSel?.value, 'op_live_1', 'Dispatch Modal must inherit preferredOriginOutpostId on subsequent right-click march');
    const modalConfirmBtn = modalSlot.querySelector('[data-action="dispatch-confirm"]');
    assert.equal(modalConfirmBtn?.disabled, false, 'Subsequent relay march to distinct target hex must have enabled submit (dist > 0)');

    app.destroy();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.performance = prevPerf;
  }
});
