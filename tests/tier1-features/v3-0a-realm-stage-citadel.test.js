import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';

import {
  REALM_CONSTANTS,
  CITADEL_UPGRADE_REQUIREMENTS,
  REFINED_GOOD_BY_ID,
  BUILDING_BY_ID,
} from '../../src/data/v28RealmCatalog.js';
import {
  AGRICULTURE_BUILDING_BY_ID,
  getSeasonStageState,
  buildSeasonStageTimeline,
  evaluateCitadelUpgradeReadiness,
  placeCitadel,
  upgradeCitadel,
  buildCitadelTileFacility,
} from '../../src/services/realm/realmCitadelService.js';
import { mountRealmRoutes } from '../../src/services/realm/realmGatewayMiddleware.js';
import {
  mountCitadelPanel,
  evaluateClientCitadelUpgradeReadiness,
} from '../../sumi-realm/src/panels/citadelPanel.js';
import {
  bootRealmApp,
  createInitialDemoState,
  formatStageCountdownCompact,
} from '../../sumi-realm/src/app.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

function signEdgeHeaders(secret, userId, { username = 'fuyumi', globalName = 'Fuyumi', tsMs = Date.now() } = {}) {
  const ts = String(tsMs);
  const sig = crypto.createHmac('sha256', secret).update(`${userId}:${ts}`).digest('hex');
  return {
    'x-sumi-wiki-user-id': String(userId),
    'x-sumi-wiki-username': username,
    'x-sumi-wiki-global-name': globalName,
    'x-sumi-wiki-avatar': '',
    'x-sumi-wiki-auth-ts': ts,
    'x-sumi-wiki-auth-sig': sig,
  };
}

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
      return {
        setTransform() {},
        clearRect() {},
        fillRect() {},
        strokeRect() {},
        save() {},
        restore() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        quadraticCurveTo() {},
        arc() {},
        fill() {},
        stroke() {},
        setLineDash() {},
        measureText() { return { width: 10 }; },
        fillText() {},
        drawImage() {},
      };
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 1092, height: 836 };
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

// ---------------------------------------------------------------------------
// 1. Stage Interval = 3 days (72h/stage) & Newbie Shield = 5 days
// ---------------------------------------------------------------------------
test('Phase 3.0A Stage Interval: STAGE_INTERVAL_DAYS === 3 (0h->S1, 72h->S2, 144h->S3, 216h->S4) & NEWBIE_SHIELD_DAYS === 5', () => {
  assert.equal(REALM_CONSTANTS.STAGE_INTERVAL_DAYS, 3);
  assert.equal(REALM_CONSTANTS.NEWBIE_SHIELD_DAYS, 5);

  const start = Date.UTC(2026, 11, 1, 0, 0, 0);

  const at0h = getSeasonStageState(start, start);
  assert.equal(at0h.stage, 1);
  assert.equal(at0h.dayOfSeason, 1);
  assert.equal(at0h.nextStageInDays, 3);
  assert.equal(at0h.nextStageCountdownSec, 72 * 3600);
  assert.equal(at0h.nextStageUnlockAt, new Date(start + 72 * HOUR_MS).toISOString());

  const at71h = getSeasonStageState(start, start + 72 * HOUR_MS - 1000);
  assert.equal(at71h.stage, 1);
  assert.equal(at71h.nextStageCountdownSec, 1);

  const at72h = getSeasonStageState(start, start + 72 * HOUR_MS);
  assert.equal(at72h.stage, 2);
  assert.equal(at72h.dayOfSeason, 4);
  assert.equal(at72h.nextStageInDays, 3);
  assert.equal(at72h.nextStageCountdownSec, 72 * 3600);
  assert.equal(at72h.nextStageUnlockAt, new Date(start + 144 * HOUR_MS).toISOString());

  const at144h = getSeasonStageState(start, start + 144 * HOUR_MS);
  assert.equal(at144h.stage, 3);
  assert.equal(at144h.dayOfSeason, 7);
  assert.equal(at144h.nextStageCountdownSec, 72 * 3600);
  assert.equal(at144h.nextStageUnlockAt, new Date(start + 216 * HOUR_MS).toISOString());

  const at216h = getSeasonStageState(start, start + 216 * HOUR_MS);
  assert.equal(at216h.stage, 4);
  assert.equal(at216h.dayOfSeason, 10);
  assert.equal(at216h.nextStageInDays, 0);
  assert.equal(at216h.nextStageCountdownSec, 0);
  assert.equal(at216h.nextStageUnlockAt, null);

  const timeline = buildSeasonStageTimeline({ starts_at: new Date(start).toISOString(), current_stage: 1 }, start + 28 * HOUR_MS);
  assert.equal(timeline.intervalDays, 3);
  assert.equal(timeline.currentStage, 1);
  assert.equal(timeline.nextStage, 2);
  assert.equal(timeline.nextStageCountdownSec, 44 * 3600);
  assert.equal(timeline.stages.length, 4);
  assert.deepEqual(timeline.stages.map((s) => s.daysLabel), ['N1–N3', 'N4–N6', 'N7–N9', 'N10+']);
  assert.equal(formatStageCountdownCompact(44 * 3600), '1ng 20g');
});

// ---------------------------------------------------------------------------
// 2. All 7 Tiers (Lv.2..8) in CITADEL_UPGRADE_REQUIREMENTS & readiness + atomic deduction
// ---------------------------------------------------------------------------
test('CITADEL_UPGRADE_REQUIREMENTS defines all 7 tiers (Lv.2..8) with verbatim IDs, Stage, TL, Materials, Facilities, Nutrition & Stability', () => {
  assert.ok(CITADEL_UPGRADE_REQUIREMENTS && typeof CITADEL_UPGRADE_REQUIREMENTS === 'object');
  for (let lv = 2; lv <= 8; lv += 1) {
    const req = CITADEL_UPGRADE_REQUIREMENTS[lv];
    assert.ok(req, `Missing requirement tier for Lv.${lv}`);
    assert.equal(req.targetLevel, lv);
    for (const itemId of Object.keys(req.materials || {})) {
      assert.ok(REFINED_GOOD_BY_ID[itemId], `Unknown refined material '${itemId}' in Lv.${lv}`);
    }
    for (const bId of req.requiredFacilities || []) {
      assert.ok(BUILDING_BY_ID[bId] || AGRICULTURE_BUILDING_BY_ID[bId], `Unknown building '${bId}' in Lv.${lv}`);
    }
    for (const group of req.requiredAnyFacilities || []) {
      for (const bId of group.buildingIds || []) {
        assert.ok(BUILDING_BY_ID[bId] || AGRICULTURE_BUILDING_BY_ID[bId], `Unknown anyOf building '${bId}' in Lv.${lv}`);
      }
    }
  }

  // Verbatim checks per tier
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[2].minStage, 1);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[2].triLinh, 600);
  assert.deepEqual(CITADEL_UPGRADE_REQUIREMENTS[2].materials, { ref_19_vat_lieu_tuong: 6 });
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[2].minNutritionGroups, 0);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[2].minStability, 0);

  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[3].minStage, 1);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[3].triLinh, 1200);
  assert.deepEqual(CITADEL_UPGRADE_REQUIREMENTS[3].materials, { ref_19_vat_lieu_tuong: 12, ref_21_go_dong_xe: 8 });
  assert.deepEqual(CITADEL_UPGRADE_REQUIREMENTS[3].requiredFacilities, ['bld_09_tuong_thanh', 'bld_18_lo_tinh_luyen']);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[3].minNutritionGroups, 2);

  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[4].minStage, 2);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[4].triLinh, 2400);
  assert.deepEqual(CITADEL_UPGRADE_REQUIREMENTS[4].materials, { ref_19_vat_lieu_tuong: 20, ref_21_go_dong_xe: 12, ref_20_da_khac_an: 10 });
  assert.deepEqual(CITADEL_UPGRADE_REQUIREMENTS[4].requiredFacilities, ['bld_09_tuong_thanh', 'bld_12_kho_ham_bang', 'bld_10_thap_trinh_sat']);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[4].minNutritionGroups, 3);

  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[5].minStage, 2);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[5].triLinh, 4200);
  assert.deepEqual(CITADEL_UPGRADE_REQUIREMENTS[5].materials, { ref_19_vat_lieu_tuong: 30, ref_20_da_khac_an: 20, ref_17_thep_tinh_luyen: 15 });
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[5].requiredFacilities.includes('bld_05_an_ninh'), true);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[5].requiredFacilities.includes('bld_06_thuong_mai'), true);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[5].minNutritionGroups, 3);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[5].minStability, 75);

  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[6].minStage, 3);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[6].triLinh, 7000);
  assert.deepEqual(CITADEL_UPGRADE_REQUIREMENTS[6].materials, { ref_19_vat_lieu_tuong: 45, ref_20_da_khac_an: 32, ref_17_thep_tinh_luyen: 25 });
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[6].requiredFacilities.includes('bld_07_giai_tri'), true);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[6].requiredFacilities.includes('bld_08_san_xuat'), true);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[6].requiredFacilities.includes('bld_11_benh_vien'), true);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[6].minNutritionGroups, 3);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[6].requireFruit, true);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[6].minStability, 80);

  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[7].minStage, 3);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[7].triLinh, 11000);
  assert.deepEqual(CITADEL_UPGRADE_REQUIREMENTS[7].materials, {
    ref_19_vat_lieu_tuong: 65,
    ref_20_da_khac_an: 48,
    ref_17_thep_tinh_luyen: 40,
    ref_27_thach_tinh_luyen: 12,
  });
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[7].requiredFacilities.includes('bld_17_trai_luyen_binh'), true);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[7].requireFruit, true);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[7].minStability, 85);

  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[8].minStage, 4);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[8].triLinh, 16500);
  assert.deepEqual(CITADEL_UPGRADE_REQUIREMENTS[8].materials, {
    ref_19_vat_lieu_tuong: 90,
    ref_20_da_khac_an: 70,
    ref_17_thep_tinh_luyen: 60,
    ref_27_thach_tinh_luyen: 25,
    ref_43_hong_mong_linh_loi: 5,
  });
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[8].requiredFacilities.includes('bld_17_trai_luyen_binh'), true);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[8].requireFruit, true);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[8].minStability, 90);
  assert.equal(CITADEL_UPGRADE_REQUIREMENTS[8].maxUnrestLevel, 10);
});

test('evaluateCitadelUpgradeReadiness & upgradeCitadel validate all 7 tiers and atomically deduct Tri Linh + refined materials', async () => {
  const start = Date.UTC(2026, 11, 1, 0, 0, 0);

  // Lv.1 -> Lv.2: fails without any Farm/Well or ref_19, succeeds with Well + 6 ref_19 + 600 TL
  const mockState = { existingCitadels: [], players: [], facilities: [] };
  const cit = await placeCitadel(mockState, 'u_prog', 296, 558, { nowMs: start });
  mockState.citadel = cit;
  mockState.player = mockState.players[0];
  mockState.player.tri_linh = 60_000;
  mockState.citadel.inventory_json = { ref_19_vat_lieu_tuong: 4 }; // short 2!

  const rLv2Fail = evaluateCitadelUpgradeReadiness(
    { citadel: mockState.citadel, player: mockState.player, facilities: mockState.facilities },
    getSeasonStageState(start, start),
  );
  assert.equal(rLv2Fail.canUpgrade, false);
  assert.equal(rLv2Fail.currentLevel, 1);
  assert.equal(rLv2Fail.targetLevel, 2);
  const matCheck = rLv2Fail.checks.find((c) => c.category === 'material');
  assert.equal(matCheck.met, false);
  assert.equal(matCheck.missingItemId, 'ref_19_vat_lieu_tuong');
  const facCheck = rLv2Fail.checks.find((c) => c.category === 'facility');
  assert.equal(facCheck.met, false);
  assert.ok(facCheck.missingBuildingId);

  // Reject must NOT mutate TL or inventory
  await assert.rejects(
    () => upgradeCitadel(mockState, 'u_prog', { targetLevel: 2, seasonStartedAt: start, nowMs: start }),
    /INSUFFICIENT_UPGRADE_MATERIALS|MISSING_PREREQUISITE_FACILITY/,
  );
  assert.equal(mockState.player.tri_linh, 60_000);
  assert.equal(mockState.citadel.inventory_json.ref_19_vat_lieu_tuong, 4);
  assert.equal(mockState.citadel.level, 1);

  // Add Giếng Mạch Ngầm + 10 ref_19 -> Lv.1 -> Lv.2 succeeds and deducts 600 TL + 6 ref_19 (leaving 4)
  mockState.facilities.push({ building_id: 'bld_13_gieng_nuoc', building_level: 1 });
  mockState.citadel.inventory_json = { ref_19_vat_lieu_tuong: 10 };
  const up2 = await upgradeCitadel(mockState, 'u_prog', { targetLevel: 2, seasonStartedAt: start, nowMs: start });
  assert.equal(up2.level, 2);
  assert.equal(mockState.player.tri_linh, 59_400);
  assert.equal(mockState.citadel.inventory_json.ref_19_vat_lieu_tuong, 4);

  // Step through Lv.2 -> Lv.3 -> Lv.4 -> Lv.5 -> Lv.6 -> Lv.7 -> Lv.8 verifying every gate & exact deduction
  // Lv.2 -> Lv.3 (Stage 1)
  mockState.facilities.push(
    { building_id: 'bld_09_tuong_thanh', building_level: 1 },
    { building_id: 'bld_18_lo_tinh_luyen', building_level: 1 },
    { building_id: 'agr_01_ruong_lua', building_level: 1 },
    { building_id: 'agr_03_trai_gia_suc', building_level: 1 },
  );
  mockState.citadel.inventory_json = { ref_19_vat_lieu_tuong: 15, ref_21_go_dong_xe: 10 };
  const up3 = await upgradeCitadel(mockState, 'u_prog', { targetLevel: 3, seasonStartedAt: start, nowMs: start + 24 * HOUR_MS });
  assert.equal(up3.level, 3);
  assert.equal(mockState.player.tri_linh, 58_200);
  assert.equal(mockState.citadel.inventory_json.ref_19_vat_lieu_tuong, 3);
  assert.equal(mockState.citadel.inventory_json.ref_21_go_dong_xe, 2);

  // Lv.3 -> Lv.4 blocked at 71h (Stage 1), allowed at 72h (Stage 2)
  mockState.facilities.push(
    { building_id: 'bld_12_kho_ham_bang', building_level: 1 },
    { building_id: 'bld_10_thap_trinh_sat', building_level: 1 },
    { building_id: 'agr_02_vuon_linh_qua', building_level: 1 },
  );
  mockState.citadel.inventory_json = { ref_19_vat_lieu_tuong: 20, ref_21_go_dong_xe: 12, ref_20_da_khac_an: 10 };
  await assert.rejects(
    () => upgradeCitadel(mockState, 'u_prog', { targetLevel: 4, seasonStartedAt: start, nowMs: start + 71 * HOUR_MS }),
    /STAGE_LOCKED/,
  );
  const up4 = await upgradeCitadel(mockState, 'u_prog', { targetLevel: 4, seasonStartedAt: start, nowMs: start + 72 * HOUR_MS });
  assert.equal(up4.level, 4);
  assert.equal(mockState.player.tri_linh, 55_800);
  assert.equal(mockState.citadel.inventory_json.ref_19_vat_lieu_tuong, 0);
  assert.equal(mockState.citadel.inventory_json.ref_21_go_dong_xe, 0);
  assert.equal(mockState.citadel.inventory_json.ref_20_da_khac_an, 0);

  // Lv.4 -> Lv.5 (Stage 2, stability >= 75, Security + Market)
  mockState.facilities.push(
    { building_id: 'bld_05_an_ninh', building_level: 1 },
    { building_id: 'bld_06_thuong_mai', building_level: 1 },
  );
  mockState.citadel.inventory_json = { ref_19_vat_lieu_tuong: 30, ref_20_da_khac_an: 20, ref_17_thep_tinh_luyen: 15 };
  // Check stability rejection explicitly
  const rLv5LowStab = evaluateCitadelUpgradeReadiness(
    { citadel: mockState.citadel, player: mockState.player, facilities: mockState.facilities, stability: 70 },
    getSeasonStageState(start, start + 72 * HOUR_MS),
  );
  assert.equal(rLv5LowStab.canUpgrade, false);
  assert.equal(rLv5LowStab.checks.find((c) => c.category === 'stability').met, false);

  const up5 = await upgradeCitadel(mockState, 'u_prog', { targetLevel: 5, seasonStartedAt: start, nowMs: start + 90 * HOUR_MS });
  assert.equal(up5.level, 5);
  assert.equal(mockState.player.tri_linh, 51_600);
  assert.equal(mockState.citadel.inventory_json.ref_17_thep_tinh_luyen, 0);

  // Lv.5 -> Lv.6 (Stage 3 = 144h, Tavern + Workshop + Infirmary, Fruit, Stability >= 80)
  mockState.facilities.push(
    { building_id: 'bld_07_giai_tri', building_level: 1 },
    { building_id: 'bld_08_san_xuat', building_level: 1 },
    { building_id: 'bld_11_benh_vien', building_level: 1 },
  );
  mockState.citadel.inventory_json = { ref_19_vat_lieu_tuong: 45, ref_20_da_khac_an: 32, ref_17_thep_tinh_luyen: 25 };
  // Check Fruit requirement explicitly
  const rLv6NoFruit = evaluateCitadelUpgradeReadiness(
    { citadel: mockState.citadel, player: mockState.player, facilities: mockState.facilities, foodGroups: 3, hasSpiritFruit: false, stability: 85 },
    getSeasonStageState(start, start + 144 * HOUR_MS),
  );
  assert.equal(rLv6NoFruit.canUpgrade, false);
  assert.equal(rLv6NoFruit.checks.find((c) => c.key === 'nutrition_fruit').met, false);

  const up6 = await upgradeCitadel(mockState, 'u_prog', { targetLevel: 6, seasonStartedAt: start, nowMs: start + 144 * HOUR_MS });
  assert.equal(up6.level, 6);
  assert.equal(mockState.player.tri_linh, 44_600);

  // Lv.6 -> Lv.7 (Stage 3, Elite Academy, ref_27: 12, Stability >= 85)
  mockState.facilities.push({ building_id: 'bld_17_trai_luyen_binh', building_level: 1 });
  mockState.citadel.inventory_json = {
    ref_19_vat_lieu_tuong: 65,
    ref_20_da_khac_an: 48,
    ref_17_thep_tinh_luyen: 40,
    ref_27_thach_tinh_luyen: 12,
  };
  const up7 = await upgradeCitadel(mockState, 'u_prog', { targetLevel: 7, seasonStartedAt: start, nowMs: start + 150 * HOUR_MS });
  assert.equal(up7.level, 7);
  assert.equal(mockState.player.tri_linh, 33_600);
  assert.equal(mockState.citadel.inventory_json.ref_27_thach_tinh_luyen, 0);

  // Lv.7 -> Lv.8 (Stage 4 = 216h, ref_43: 5, Stability >= 90, maxUnrestLevel <= 10)
  mockState.citadel.inventory_json = {
    ref_19_vat_lieu_tuong: 90,
    ref_20_da_khac_an: 70,
    ref_17_thep_tinh_luyen: 60,
    ref_27_thach_tinh_luyen: 25,
    ref_43_hong_mong_linh_loi: 5,
  };
  // With only Security Lv.1 + Entertainment Lv.1 at Lv.7: levelPressure 40 + prod 2 - sec 6 - ent 5 - fruit 15 = 16 unrest (stability 84 < 90)
  const rLv8StabFail = evaluateCitadelUpgradeReadiness(
    { citadel: mockState.citadel, player: mockState.player, facilities: mockState.facilities },
    getSeasonStageState(start, start + 216 * HOUR_MS),
  );
  assert.equal(rLv8StabFail.canUpgrade, false);
  assert.equal(rLv8StabFail.checks.find((c) => c.category === 'stability').met, false);

  // Upgrade Security Hall to Lv.2 -> unrest drops to 10, stability = 90 -> Lv.8 READY!
  mockState.facilities.find((f) => f.building_id === 'bld_05_an_ninh').building_level = 2;
  const up8 = await upgradeCitadel(mockState, 'u_prog', { targetLevel: 8, seasonStartedAt: start, nowMs: start + 216 * HOUR_MS });
  assert.equal(up8.level, 8);
  assert.equal(up8.hexes.length, 19);
  assert.equal(mockState.player.tri_linh, 17_100);
  assert.equal(mockState.citadel.inventory_json.ref_43_hong_mong_linh_loi, 0);

  // At Lv.8 max: targetLevel is null and canUpgrade is false
  const rMax = evaluateCitadelUpgradeReadiness(
    { citadel: mockState.citadel, player: mockState.player, facilities: mockState.facilities },
    getSeasonStageState(start, start + 216 * HOUR_MS),
  );
  assert.equal(rMax.currentLevel, 8);
  assert.equal(rMax.targetLevel, null);
  assert.equal(rMax.canUpgrade, false);
  assert.deepEqual(rMax.checks, []);
});

// ---------------------------------------------------------------------------
// 3. Pinned Review Focus #5: Existing Lv.3 Citadel Protection
// ---------------------------------------------------------------------------
test('test_existing_lv3_citadel_retains_level_and_checks_v30a_requirements_only_for_lv4', async () => {
  const start = Date.UTC(2026, 11, 1, 0, 0, 0);
  const legacyLv3Citadel = {
    citadel_id: 'cit_legacy_lv3',
    season_id: 'season_1',
    player_id: 'season_1:legacy_u',
    user_id: 'legacy_u',
    name: 'Thành Cũ Ver 2.8',
    center_q: 296,
    center_r: 558,
    level: 3,
    hp: 1500,
    max_hp: 1500,
    def_power: 465,
    stability: 100,
    inventory_json: {},
    buildings_json: {},
  };
  const legacyPlayer = {
    player_id: 'season_1:legacy_u',
    season_id: 'season_1',
    user_id: 'legacy_u',
    tri_linh: 10_000,
    pvp_spoils_tl: 0,
    meta: {},
  };
  const tx = { citadel: legacyLv3Citadel, player: legacyPlayer, facilities: [], seasonStage: 1 };

  // 1. Existing Lv.3 citadel retains level 3 and can build on any of its 7 Lv.3 hexes without downgrade
  const builtOnOuterLv3Hex = await buildCitadelTileFacility(tx, 'legacy_u', 297, 558, 'tuong_thanh', 0, { seasonStage: 1 });
  assert.equal(builtOnOuterLv3Hex.ok, true);
  assert.equal(legacyLv3Citadel.level, 3);

  // 2. Readiness checks ONLY Lv.4 requirements (NOT Lv.2/Lv.3-only requirements like Lò Tinh Luyện or any_farm_or_well)
  const readiness = evaluateCitadelUpgradeReadiness(
    { citadel: legacyLv3Citadel, player: legacyPlayer, facilities: tx.facilities },
    getSeasonStageState(start, start + 30 * HOUR_MS),
  );
  assert.equal(readiness.currentLevel, 3);
  assert.equal(readiness.targetLevel, 4);
  assert.equal(readiness.canUpgrade, false);
  const stageCheck = readiness.checks.find((c) => c.key === 'stage');
  assert.equal(stageCheck.current, 1);
  assert.equal(stageCheck.required, 2);
  assert.equal(stageCheck.met, false);
  assert.equal(readiness.nextStageCountdownSec, 42 * 3600);
  assert.equal(readiness.checks.some((c) => c.key === 'facility:bld_18_lo_tinh_luyen'), false, 'Must NOT retroactively require Lv.3 Refinery');
  assert.equal(readiness.checks.some((c) => c.key === 'facility:any_farm_or_well'), false, 'Must NOT retroactively require Lv.2 Farm/Well');
  assert.equal(readiness.checks.some((c) => c.key === 'facility:bld_09_tuong_thanh' && c.met === true), true);
  assert.equal(readiness.checks.some((c) => c.key === 'facility:bld_12_kho_ham_bang' && c.met === false), true);
  assert.equal(readiness.checks.some((c) => c.key === 'facility:bld_10_thap_trinh_sat' && c.met === false), true);

  // 3. Once Lv.4 requirements are satisfied at Stage 2 (without ever building Refinery), Lv.3 -> Lv.4 succeeds!
  tx.facilities.push(
    { building_id: 'bld_12_kho_ham_bang', building_level: 1 },
    { building_id: 'bld_10_thap_trinh_sat', building_level: 1 },
  );
  legacyLv3Citadel.inventory_json = {
    raw_01_lua_gao: 5,
    raw_05_rau_xanh: 5,
    raw_03_gia_suc: 5,
    ref_19_vat_lieu_tuong: 20,
    ref_21_go_dong_xe: 12,
    ref_20_da_khac_an: 10,
  };
  const up4 = await upgradeCitadel(tx, 'legacy_u', {
    targetLevel: 4,
    seasonStartedAt: start,
    nowMs: start + 72 * HOUR_MS,
  });
  assert.equal(up4.level, 4);
  assert.equal(up4.costTl, 2400);
  // Started 10,000 TL - 650 TL (Trường Thành build) - 2,400 TL (Lv.4 upgrade) = 6,950 TL
  assert.equal(legacyPlayer.tri_linh, 6950);
  assert.equal(legacyLv3Citadel.inventory_json.ref_19_vat_lieu_tuong, 0);
  assert.equal(legacyLv3Citadel.inventory_json.ref_21_go_dong_xe, 0);
  assert.equal(legacyLv3Citadel.inventory_json.ref_20_da_khac_an, 0);
});

// ---------------------------------------------------------------------------
// 4. GET /api/realm/state hydrates stageTimeline + upgradeReadiness
// ---------------------------------------------------------------------------
test('GET /api/realm/state hydrates stageTimeline (3d/stage) and upgradeReadiness cleanly', async () => {
  const EDGE_SECRET = 'v30a-edge-secret';
  const startMs = Date.UTC(2026, 11, 1, 0, 0, 0);
  const nowMs = startMs + 28 * HOUR_MS; // 44h left -> 1ng 20g until Stage 2

  const mockPool = {
    async query(rawSql) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (/FROM realm\.seasons/i.test(sql)) {
        return {
          rows: [{
            season_id: 'season_1',
            name: 'Vạn Giới Ver 3.0',
            seed: 202628,
            current_stage: 1,
            status: 'active',
            starts_at: new Date(startMs).toISOString(),
          }],
        };
      }
      if (/FROM realm\.players WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        return {
          rows: [{
            player_id: 'season_1:757091869183311872',
            season_id: 'season_1',
            user_id: '757091869183311872',
            tri_linh: 5000,
            pvp_spoils_tl: 0,
            meta: {},
          }],
        };
      }
      if (/FROM realm\.citadels WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        return {
          rows: [{
            citadel_id: 'cit_s1_fuyumi',
            season_id: 'season_1',
            player_id: 'season_1:757091869183311872',
            user_id: '757091869183311872',
            name: 'Thành Fuyumi',
            center_q: 296,
            center_r: 558,
            biome_id: 1,
            level: 3,
            hp: 1400,
            max_hp: 1400,
            def_power: 465,
            stability: 100,
            food_stock: 200,
            water_stock: 200,
            buildings_json: { last_farm_accrual_at: new Date(nowMs).toISOString() },
            inventory_json: { ref_19_vat_lieu_tuong: 11 },
            placed_at: new Date(startMs).toISOString(),
          }],
        };
      }
      if (/FROM realm\.citadel_tiles WHERE citadel_id = \$1/i.test(sql)) {
        return {
          rows: [
            { q: 296, r: 558, slot_index: 0, building_id: 'bld_09_tuong_thanh', building_level: 1 },
          ],
        };
      }
      return { rows: [] };
    },
  };

  const app = express();
  app.use(express.json());
  mountRealmRoutes(app, {
    env: { NODE_ROLE: 'tuf', EDGE_AUTH_SECRET: EDGE_SECRET },
    pool: mockPool,
    getNowMs: () => nowMs,
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const res = await fetch(`${baseUrl}/api/realm/state`, {
      headers: signEdgeHeaders(EDGE_SECRET, '757091869183311872', { tsMs: Date.now() }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.stageTimeline.intervalDays, 3);
    assert.equal(data.stageTimeline.currentStage, 1);
    assert.equal(data.stageTimeline.nextStage, 2);
    assert.equal(data.stageTimeline.nextStageCountdownSec, 44 * 3600);
    assert.equal(data.stageTimeline.stages.length, 4);

    assert.ok(data.upgradeReadiness, 'Expected upgradeReadiness hydrated in /api/realm/state');
    assert.equal(data.upgradeReadiness.currentLevel, 3);
    assert.equal(data.upgradeReadiness.targetLevel, 4);
    assert.equal(data.upgradeReadiness.canUpgrade, false);
    assert.equal(data.upgradeReadiness.nextStageCountdownSec, 44 * 3600);
    const mat19 = data.upgradeReadiness.checks.find((c) => c.key === 'material:ref_19_vat_lieu_tuong');
    assert.equal(mat19.current, 11);
    assert.equal(mat19.required, 20);
    assert.equal(mat19.met, false);
    assert.equal(mat19.missingItemId, 'ref_19_vat_lieu_tuong');
    const iceFac = data.upgradeReadiness.checks.find((c) => c.key === 'facility:bld_12_kho_ham_bang');
    assert.equal(iceFac.met, false);
    assert.equal(iceFac.missingBuildingId, 'bld_12_kho_ham_bang');
  } finally {
    server.close();
  }
});

// ---------------------------------------------------------------------------
// 5. Frontend UI: Header Stage Countdown Popover, Checklist ✓/✕, Jump Buttons, Zero Blur & ?v=295
// ---------------------------------------------------------------------------
test('Frontend Phase 3.0A: zero backdrop-filter blur, ?v=295 cache-bust, header Stage popover, checklist ✓/✕ & jump shortcuts', async () => {
  // Static guards: zero backdrop-filter in sumi-realm/styles/* and ?v=295 cache bust
  const tokensCss = fs.readFileSync('sumi-realm/styles/tokens.css', 'utf8');
  const appCss = fs.readFileSync('sumi-realm/styles/app.css', 'utf8');
  assert.equal(/backdrop-filter\s*:/i.test(tokensCss), false, 'tokens.css must have ZERO backdrop-filter');
  assert.equal(/backdrop-filter\s*:/i.test(appCss), false, 'app.css must have ZERO backdrop-filter');

  const indexHtml = fs.readFileSync('sumi-realm/index.html', 'utf8');
  const appJs = fs.readFileSync('sumi-realm/src/app.js', 'utf8');
  assert.match(indexHtml, /\?v=(29[5-9]|3\d\d)/);
  assert.match(appJs, /\?v=(29[5-9]|3\d\d)/);
  assert.equal(/\?v=294/.test(indexHtml), false, 'index.html must not have stale ?v=294');
  assert.equal(/\?v=294/.test(appJs), false, 'app.js must not have stale ?v=294');
  assert.equal(indexHtml.includes('stageRoadmapPopover'), true, 'index.html must expose #stageRoadmapPopover');

  // Headless DOM verification of header badge countdown + popover + checklist + jump buttons
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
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
  for (const id of ids) {
    const tag = id.includes('Canvas')
      ? 'canvas'
      : id === 'authLoginBtn'
        ? 'a'
        : (id.includes('Btn') || id === 'seasonStageBadge' ? 'button' : 'div');
    const n = doc.createElement(tag);
    n.id = id;
    if (id === 'stageRoadmapPopover') n.hidden = true;
    doc.body.appendChild(n);
  }
  for (const tabKey of ['inspector', 'citadel', 'march', 'trade', 'labyrinth', 'bridge']) {
    const t = doc.createElement('button');
    t.setAttribute('data-rail-tab', tabKey);
    doc.body.appendChild(t);
  }

  globalThis.document = doc;
  globalThis.window = {
    innerWidth: 1440,
    devicePixelRatio: 1,
    location: { origin: 'https://realm.thodong.com', pathname: '/', search: '' },
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame() { return 1; },
    cancelAnimationFrame() {},
  };

  const nowMs = Date.now();
  const startMs = nowMs - 28 * HOUR_MS; // 44h left -> 1ng 20g until Stage 2
  const liveTimeline = buildSeasonStageTimeline({ starts_at: new Date(startMs).toISOString(), current_stage: 1 }, nowMs);
  const liveReadiness = evaluateCitadelUpgradeReadiness(
    {
      citadel: { level: 3, inventory_json: { ref_19_vat_lieu_tuong: 5 } },
      player: { tri_linh: 5000, pvp_spoils_tl: 0 },
      facilities: [{ building_id: 'bld_09_tuong_thanh', building_level: 1 }],
      foodGroups: 2,
      hasSpiritFruit: false,
    },
    liveTimeline,
  );

  let app = null;
  try {
    app = await bootRealmApp({
      fetchImpl: async (url) => {
        const u = String(url);
        if (u.includes('/api/auth/discord/session')) {
          return new Response(JSON.stringify({
            ok: true, configured: true, authenticated: true,
            user: { id: '757091869183311872', username: 'fuyumi', global_name: 'Fuyumi' },
          }), { status: 200 });
        }
        if (u.includes('/api/realm/state')) {
          return new Response(JSON.stringify({
            ok: true,
            authenticated: true,
            season: { season_id: 'season_1', seed: 202628, current_stage: 1, starts_at: new Date(startMs).toISOString() },
            currentStage: 1,
            stageTimeline: liveTimeline,
            upgradeReadiness: liveReadiness,
            worldClock: { timeOfDay: 'day', isNight: false, season: 'spring', hourUtc7: 14, dayInSeason: 2, serverNowMs: nowMs },
            player: { player_id: 'season_1:757091869183311872', tri_linh: 5000, pvp_spoils_tl: 0 },
            citadel: {
              citadel_id: 'cit_1',
              name: 'Thành Fuyumi',
              ownerName: 'Fuyumi',
              center_q: 296,
              center_r: 558,
              level: 3,
              foodGroups: 2,
              hasSpiritFruit: false,
              upgradeReadiness: liveReadiness,
            },
            facilities: [{ q: 296, r: 558, slotIndex: 0, facilityId: 'tuong_thanh', buildingId: 'bld_09_tuong_thanh', level: 1 }],
            warehouse: { items: { ref_19_vat_lieu_tuong: 5 }, raw: {}, refined: { ref_19_vat_lieu_tuong: 5 }, rawTotal: 0, refinedTotal: 5, wagons: 0, boats: 0 },
            economy: { tierId: 'casual', pureTl: 5000, nonBridgeableTl: 5000, bridgeablePureTl: 0, pvpLootTl: 0, claimedWeekLt: 0, weeklyGrossTl: 0, weeklySpentTl: 0, activitySealPassed: false, weeklyShopPurchases: {} },
          }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });

    // 1. Header Stage badge shows live compact countdown "STAGE 1/4 • S2: 1ng 20g" and toggles roadmap popover
    const badge = doc.getElementById('seasonStageBadge');
    assert.match(badge.textContent, /STAGE 1\/4 • S2:\s*1ng 20g/);
    const popover = doc.getElementById('stageRoadmapPopover');
    assert.equal(popover.hidden, true);
    badge.click();
    assert.equal(popover.hidden, false);
    assert.equal(popover.textContent.includes('N1–N3'), true);
    assert.equal(popover.textContent.includes('N4–N6'), true);
    assert.equal(popover.textContent.includes('N7–N9'), true);
    assert.equal(popover.textContent.includes('N10+'), true);

    // Fix Round 1 (#2): 1s live ticks update countdown text in-place WITHOUT tearing down popover children!
    const headNodeBefore = popover.children[0];
    const listNodeBefore = popover.children[1];
    const subNodeBefore = popover.querySelector('.stage-roadmap-sub');
    const s2CountdownBefore = popover.querySelector('[data-stage-countdown-until]');
    assert.ok(headNodeBefore && listNodeBefore && subNodeBefore && s2CountdownBefore);
    assert.match(subNodeBefore.textContent, /1ng 20g/);
    app.appState.worldClock.serverNowMs = nowMs + HOUR_MS; // advance 1 hour -> 1ng 19g
    app.tickLiveCountdowns();
    assert.equal(popover.children[0], headNodeBefore, '1s tick must NOT replace popover header DOM node');
    assert.equal(popover.children[1], listNodeBefore, '1s tick must NOT replace popover list DOM node');
    assert.equal(popover.querySelector('.stage-roadmap-sub'), subNodeBefore, '1s tick must preserve .stage-roadmap-sub node');
    assert.match(subNodeBefore.textContent, /1ng 19g/);
    assert.match(s2CountdownBefore.textContent, /1ng 19g/);
    assert.match(badge.textContent, /STAGE 1\/4 • S2:\s*1ng 19g/);

    badge.click();
    assert.equal(popover.hidden, true);

    // 2. Citadel checklist renders ✓ / ✕ rows with (Có X / Cần Y) + both jump buttons
    const citSlot = doc.getElementById('panelSlotCitadel');
    assert.equal(citSlot.textContent.includes('✓'), true, 'Checklist must show ✓ for met requirements');
    assert.equal(citSlot.textContent.includes('✕'), true, 'Checklist must show ✕ for unmet requirements');
    assert.equal(citSlot.textContent.includes('Có 5 / Cần 20'), true, 'Checklist must display (Có X / Cần Y)');

    const jumpBuildingBtn = citSlot.querySelector('[data-action="jump-missing-building"]');
    assert.ok(jumpBuildingBtn, 'Expected Xem Công Trình Thiếu button');
    assert.equal(jumpBuildingBtn.textContent.includes('Xem Công Trình Thiếu'), true);
    jumpBuildingBtn.click();
    const facSelectEl = doc.getElementById('citadelFacilitySelect');
    assert.equal(facSelectEl.value, 'kho_ham_bang');
    assert.ok(citSlot.querySelector('.is-highlighted-missing'), 'Missing building should be highlighted after jump');
    facSelectEl.value = 'tuong_thanh';
    facSelectEl.dispatchEvent({ type: 'change' });
    assert.equal(citSlot.querySelector('.is-highlighted-missing'), null, 'Manual select change should clear highlight');

    const jumpRefineBtn = citSlot.querySelector('[data-action="jump-refine-material"]');
    assert.ok(jumpRefineBtn, 'Expected Đi Tinh Luyện Vật Liệu button');
    assert.equal(jumpRefineBtn.textContent.includes('Đi Tinh Luyện Vật Liệu'), true);
    jumpRefineBtn.click();
    assert.equal(doc.getElementById('panelSlotTrade').hidden, false, 'Clicking Đi Tinh Luyện Vật Liệu must open Thương tab');
    assert.equal(doc.getElementById('refineItemSelect').value, 'ref_19_vat_lieu_tuong', 'Refinery must pre-select first missing ref_* item');

    // 3. Pure client fallback readiness mirrors backend rules
    const demoReady = evaluateClientCitadelUpgradeReadiness(createInitialDemoState());
    assert.equal(demoReady.currentLevel, 3);
    assert.equal(demoReady.targetLevel, 4);
    assert.equal(demoReady.canUpgrade, true);
  } finally {
    try { app?.destroy?.(); } catch {}
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

// ---------------------------------------------------------------------------
// 6. PostgreSQL TX Atomic Deduction + Zero-Mutation-on-Failure Guard
// ---------------------------------------------------------------------------
test('PG upgradeCitadel atomically deducts Tri Linh & inventory_json in SQL and leaves 0 mutations when materials short', async () => {
  const start = Date.UTC(2026, 11, 1, 0, 0, 0);
  const makePgTx = (inv) => {
    const calls = [];
    const tx = {
      calls,
      async query(rawSql, params) {
        const sql = rawSql.replace(/\s+/g, ' ').trim();
        calls.push({ sql, params });
        if (/FROM realm\.citadels WHERE/i.test(sql)) {
          return {
            rows: [{
              citadel_id: 'cit_pg_atomic',
              season_id: 'season_1',
              player_id: 'season_1:u_pg_atomic',
              user_id: 'u_pg_atomic',
              center_q: 296,
              center_r: 558,
              level: 3,
              hp: 1400,
              max_hp: 1400,
              def_power: 465,
              inventory_json: { ...inv },
            }],
          };
        }
        if (/FROM realm\.seasons WHERE/i.test(sql)) {
          return { rows: [{ season_id: 'season_1', current_stage: 2, starts_at: new Date(start).toISOString(), grid_size: 900, seed: 20261214 }] };
        }
        if (/FROM realm\.players WHERE/i.test(sql)) {
          return { rows: [{ player_id: 'season_1:u_pg_atomic', user_id: 'u_pg_atomic', tri_linh: 8000, pvp_spoils_tl: 0, meta: {} }] };
        }
        if (/FROM realm\.citadel_tiles WHERE/i.test(sql)) {
          return {
            rows: [
              { q: 296, r: 558, slot_index: 0, building_id: 'bld_09_tuong_thanh', building_level: 1 },
              { q: 296, r: 558, slot_index: 1, building_id: 'bld_12_kho_ham_bang', building_level: 1 },
              { q: 296, r: 558, slot_index: 2, building_id: 'bld_10_thap_trinh_sat', building_level: 1 },
              { q: 296, r: 558, slot_index: 3, building_id: 'agr_01_ruong_lua', building_level: 1 },
              { q: 297, r: 558, slot_index: 0, building_id: 'agr_02_vuon_linh_qua', building_level: 1 },
              { q: 297, r: 558, slot_index: 1, building_id: 'agr_03_trai_gia_suc', building_level: 1 },
            ],
          };
        }
        if (/UPDATE realm\.players/i.test(sql)) {
          return { rows: [{ tri_linh: 8000 - params[1], pvp_spoils_tl: 0 }] };
        }
        if (/UPDATE realm\.citadels/i.test(sql)) {
          return {
            rows: [{
              citadel_id: 'cit_pg_atomic',
              season_id: 'season_1',
              user_id: 'u_pg_atomic',
              center_q: 296,
              center_r: 558,
              level: params[0],
              def_power: params[1],
              max_hp: params[2],
              hp: params[3],
              inventory_json: JSON.parse(params[4]),
            }],
          };
        }
        return { rows: [] };
      },
    };
    return tx;
  };

  // Short on ref_20 -> MUST reject BEFORE any UPDATE/INSERT runs
  const failTx = makePgTx({ ref_19_vat_lieu_tuong: 20, ref_21_go_dong_xe: 12, ref_20_da_khac_an: 9 });
  await assert.rejects(
    () => upgradeCitadel(failTx, 'u_pg_atomic', { targetLevel: 4, nowMs: start + 72 * HOUR_MS }),
    /INSUFFICIENT_UPGRADE_MATERIALS/,
  );
  assert.equal(failTx.calls.some((c) => /^(UPDATE|INSERT)/i.test(c.sql)), false, 'Failed upgrade must execute ZERO SQL mutations');

  // Exact + surplus materials -> atomically deducts 2400 TL + exact ref_19/21/20 quantities
  const okTx = makePgTx({ ref_19_vat_lieu_tuong: 25, ref_21_go_dong_xe: 15, ref_20_da_khac_an: 10, ref_01_luong_kho: 7 });
  const res = await upgradeCitadel(okTx, 'u_pg_atomic', { targetLevel: 4, nowMs: start + 72 * HOUR_MS });
  assert.equal(res.level, 4);
  assert.equal(res.newTriLinh, 5600);
  const citUpd = okTx.calls.find((c) => /UPDATE realm\.citadels/i.test(c.sql));
  assert.ok(citUpd, 'Expected UPDATE realm.citadels with inventory_json');
  const savedInv = JSON.parse(citUpd.params[4]);
  assert.deepEqual(savedInv, {
    ref_19_vat_lieu_tuong: 5,
    ref_21_go_dong_xe: 3,
    ref_20_da_khac_an: 0,
    ref_01_luong_kho: 7,
  });
});

// ---------------------------------------------------------------------------
// 7. Fix Round 1 Regressions: Past-Season 2-Arg Stage Guard & /state <-> /upgrade Nutrition Parity
// ---------------------------------------------------------------------------
test('Fix Round 1 (#1): 2-arg evaluateCitadelUpgradeReadiness honors pre-evaluated past-season stageState independent of Date.now()', () => {
  // Season started years ago (2024-01-01); evaluated at +30h (still Stage 1, 42h left until Stage 2)
  const pastStart = Date.UTC(2024, 0, 1, 0, 0, 0);
  const evalAt = pastStart + 30 * HOUR_MS;
  const fullLv4PlayerState = {
    citadel: {
      level: 3,
      inventory_json: {
        raw_01_lua_gao: 5,
        raw_05_rau_xanh: 5,
        raw_03_gia_suc: 5,
        ref_19_vat_lieu_tuong: 20,
        ref_21_go_dong_xe: 12,
        ref_20_da_khac_an: 10,
      },
    },
    player: { tri_linh: 20_000, pvp_spoils_tl: 0 },
    facilities: [
      { building_id: 'bld_09_tuong_thanh', building_level: 1 },
      { building_id: 'bld_12_kho_ham_bang', building_level: 1 },
      { building_id: 'bld_10_thap_trinh_sat', building_level: 1 },
    ],
  };

  // 2-arg call with getSeasonStageState(pastStart, pastStart + 30h) — must NEVER leak wall-clock Date.now()
  const rFromStage = evaluateCitadelUpgradeReadiness(
    fullLv4PlayerState,
    getSeasonStageState(pastStart, evalAt),
  );
  assert.equal(rFromStage.canUpgrade, false, 'Lv.3->Lv.4 must stay Stage-locked at +30h even for 2024 start');
  const stageCheck = rFromStage.checks.find((c) => c.key === 'stage');
  assert.equal(stageCheck.current, 1);
  assert.equal(stageCheck.required, 2);
  assert.equal(stageCheck.met, false);
  assert.equal(rFromStage.nextStageCountdownSec, 42 * 3600);
  assert.equal(rFromStage.nextStageUnlockAt, new Date(pastStart + 72 * HOUR_MS).toISOString());

  // 2-arg call with buildSeasonStageTimeline(pastSeasonRow, pastStart + 30h)
  const rFromTimeline = evaluateCitadelUpgradeReadiness(
    fullLv4PlayerState,
    buildSeasonStageTimeline({ starts_at: new Date(pastStart).toISOString(), current_stage: 1 }, evalAt),
  );
  assert.equal(rFromTimeline.canUpgrade, false);
  assert.equal(rFromTimeline.checks.find((c) => c.key === 'stage').current, 1);
  assert.equal(rFromTimeline.checks.find((c) => c.key === 'stage').met, false);
  assert.equal(rFromTimeline.nextStageCountdownSec, 42 * 3600);
});

test('Fix Round 1 (#3): GET /api/realm/state and upgradeCitadel share exact nutrition parity for ref_06_bot_mi_tinh & ref_07_ca_muoi', async () => {
  const EDGE_SECRET = 'v30a-nutrition-parity-secret';
  const startMs = Date.UTC(2026, 11, 1, 0, 0, 0);
  const nowMs = startMs + 72 * HOUR_MS; // Stage 2

  const sharedInv = {
    ref_06_bot_mi_tinh: 4, // Grain
    raw_05_rau_xanh: 4,    // Veg
    ref_07_ca_muoi: 4,     // Protein
    ref_19_vat_lieu_tuong: 20,
    ref_21_go_dong_xe: 12,
    ref_20_da_khac_an: 10,
  };
  const sharedFacs = [
    { q: 296, r: 558, slot_index: 0, building_id: 'bld_09_tuong_thanh', building_level: 1 },
    { q: 296, r: 558, slot_index: 1, building_id: 'bld_12_kho_ham_bang', building_level: 1 },
    { q: 296, r: 558, slot_index: 2, building_id: 'bld_10_thap_trinh_sat', building_level: 1 },
  ];

  const mockPool = {
    async query(rawSql) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (/FROM realm\.seasons/i.test(sql)) {
        return { rows: [{ season_id: 'season_1', seed: 202628, current_stage: 2, status: 'active', starts_at: new Date(startMs).toISOString() }] };
      }
      if (/FROM realm\.players WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        return { rows: [{ player_id: 'season_1:757091869183311872', season_id: 'season_1', user_id: '757091869183311872', tri_linh: 10_000, pvp_spoils_tl: 0, meta: {} }] };
      }
      if (/FROM realm\.citadels WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        return {
          rows: [{
            citadel_id: 'cit_nutr_parity',
            season_id: 'season_1',
            player_id: 'season_1:757091869183311872',
            user_id: '757091869183311872',
            name: 'Thành Dinh Dưỡng',
            center_q: 296,
            center_r: 558,
            biome_id: 1,
            level: 3,
            hp: 1400,
            max_hp: 1400,
            def_power: 465,
            stability: 100,
            food_stock: 200,
            water_stock: 200,
            buildings_json: { last_farm_accrual_at: new Date(nowMs).toISOString() },
            inventory_json: { ...sharedInv },
            placed_at: new Date(startMs).toISOString(),
          }],
        };
      }
      if (/FROM realm\.citadel_tiles WHERE citadel_id = \$1/i.test(sql)) {
        return { rows: sharedFacs };
      }
      return { rows: [] };
    },
  };

  const app = express();
  app.use(express.json());
  mountRealmRoutes(app, {
    env: { NODE_ROLE: 'tuf', EDGE_AUTH_SECRET: EDGE_SECRET },
    pool: mockPool,
    getNowMs: () => nowMs,
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const res = await fetch(`${baseUrl}/api/realm/state`, {
      headers: signEdgeHeaders(EDGE_SECRET, '757091869183311872', { tsMs: Date.now() }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.citadel.foodGroups, 3, '/api/realm/state must recognize ref_06_bot_mi_tinh (Grain) + ref_07_ca_muoi (Protein)');
    const nutCheck = data.upgradeReadiness.checks.find((c) => c.key === 'nutrition_groups');
    assert.equal(nutCheck.current, 3);
    assert.equal(nutCheck.met, true);
    assert.equal(data.upgradeReadiness.canUpgrade, true);
  } finally {
    server.close();
  }

  // upgradeCitadel with identical state also succeeds cleanly!
  const mockTx = {
    citadel: {
      citadel_id: 'cit_nutr_parity',
      season_id: 'season_1',
      player_id: 'season_1:757091869183311872',
      user_id: '757091869183311872',
      center_q: 296,
      center_r: 558,
      level: 3,
      hp: 1400,
      max_hp: 1400,
      inventory_json: { ...sharedInv },
    },
    player: { player_id: 'season_1:757091869183311872', user_id: '757091869183311872', tri_linh: 10_000, pvp_spoils_tl: 0, meta: {} },
    facilities: sharedFacs,
  };
  const up = await upgradeCitadel(mockTx, '757091869183311872', {
    targetLevel: 4,
    seasonStartedAt: startMs,
    nowMs,
  });
  assert.equal(up.level, 4);
});
