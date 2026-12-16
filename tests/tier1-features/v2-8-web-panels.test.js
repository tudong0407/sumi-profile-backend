import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  PERMADEATH_CONFIRM_PHRASE,
  buildPermadeathChecklist,
  validatePermadeathConfirmation,
  mountPetPermadeathModal,
} from '../../sumi-realm/src/panels/petPermadeathModal.js';
import {
  CITADEL_STAGE_CAP,
  CIVIC_FACILITIES,
  filterAndGroupFacilities,
  formatBasePlacementVerdict,
  validateTileFacilityBuild,
  mountCitadelPanel,
} from '../../sumi-realm/src/panels/citadelPanel.js';
import {
  UNITS_DATA,
  MAX_UNITS_PER_HEX,
  MAX_ELITE_TRAIN_LV,
  MAX_WAGONS,
  computeMarchPreview,
  mountMarchPanel,
} from '../../sumi-realm/src/panels/marchPanel.js';
import {
  REFINED_GOODS_CATALOG,
  computeTradeQuote,
  evaluateAutoTradeBand,
  mountTradeDiplomacyPanel,
} from '../../sumi-realm/src/panels/tradeDiplomacyPanel.js';
import {
  LABYRINTH_PRESETS,
  MAX_ENTRANCE_FEE_TL,
  LABYRINTH_UNLOCK_STAGE,
  evaluateLabyrinthAccess,
  computeGateTownProjection,
  mountLabyrinthPanel,
} from '../../sumi-realm/src/panels/labyrinthPanel.js';
import {
  ECONOMY_TIERS_DATA,
  BRIDGE_BRACKETS_DATA,
  OPERATING_FLOOR_RATIO,
  PVP_LOOT_BURN_RATIO,
  WEB_SHOP_CATALOG,
  computeProgressiveBridgePreview,
  filterWebShopItems,
  mountBridgeShopPanel,
} from '../../sumi-realm/src/panels/bridgeShopPanel.js';
import {
  createInitialDemoState,
  bootRealmApp,
} from '../../sumi-realm/src/app.js';
import { el as panelEl, makeSpriteThumb, resolveActiveCdnBase, resolveActiveManifestMap, setChildren } from '../../sumi-realm/src/panels/panelDom.js';
import { getTileData } from '../../sumi-realm/src/mapEngine.js';

import {
  REFINED_GOODS as BACKEND_REFINED_GOODS,
  UNITS_CATALOG as BACKEND_UNITS,
  LABYRINTH_BOSS_PRESETS as BACKEND_LAB_PRESETS,
  WEB_SHOP_ITEMS as BACKEND_WEB_SHOP,
} from '../../src/data/v28RealmCatalog.js';

// Verbatim Plan Test (v2_8_van_gioi_implementation_plan.md:696-704)
test('Pet permadeath modal clearly separates destroyed Chan Than/unique relics vs safe signature/Vi Be and blocks Lv.8 core spill', () => {
  const list = buildPermadeathChecklist([
    { item_id: 'weapon_chan_than_9', name: 'Kiếm Chân Thần', is_signature: false },
    { item_id: 'sig_hong_1', name: 'Hồng Liên Trấn', is_signature: true },
  ]);
  assert.deepEqual(list.destroyedAtDeath.map((x) => x.item_id), ['weapon_chan_than_9']);
  assert.deepEqual(list.preservedSafe.map((x) => x.item_id), ['sig_hong_1']);
  assert.equal(formatBasePlacementVerdict({ inNoBaseCore: true, isWater: false }).allowed, false);
});

test('petPermadeathModal checklist preserves Signature + Vi Be LT, flags Unique gacha return, and enforces 2-step gate', () => {
  const checklist = buildPermadeathChecklist(
    [
      { item_id: 'weapon_chan_than_9', name: 'Kiếm Chân Thần', category: 'weapon', is_signature: false, is_unique: false },
      { item_id: 'gem_unique_7', name: 'Ngọc Hỗn Nguyên 1/1', category: 'gem', is_signature: false, is_unique: true },
      { item_id: 'domain_than_thuc_2', name: 'Thần Thức Hư Không', category: 'domain', is_signature: false, is_unique: false },
      { item_id: 'sig_hong_1', name: 'Hồng Liên Trấn', category: 'signature', is_signature: true, is_unique: true },
    ],
    { petId: 88, petName: 'Hồng Liên Hồ Đế', tier: 'Hồn Nguyên', isUnique: true, walletLt: 45000 },
  );

  assert.equal(checklist.destroyedAtDeath.length, 3);
  assert.equal(checklist.destroyedAtDeath.every((i) => i.tag === 'MẤT KHI CHẾT'), true);
  assert.equal(checklist.destroyedAtDeath.find((i) => i.item_id === 'gem_unique_7').returnsToGachaPool, true);
  assert.equal(checklist.destroyedAtDeath.find((i) => i.item_id === 'weapon_chan_than_9').returnsToGachaPool, false);

  assert.equal(checklist.preservedSafe.length, 1);
  assert.equal(checklist.preservedSafe[0].tag, 'CỨU CỰC — AN TOÀN');
  assert.equal(checklist.walletLtPreserved, 45000);
  assert.equal(checklist.petSummary.returnsToGachaPool, true);
  assert.equal(checklist.petSummary.autoRetreatPaceMin, 2.05);
  assert.equal(checklist.petSummary.cavalryChaseHexes, 100);

  // Step 1 alone cannot submit permadeath even with phrase typed
  const step1Only = validatePermadeathConfirmation({
    step: 1,
    acknowledgedRisk: true,
    typedPhrase: PERMADEATH_CONFIRM_PHRASE,
  });
  assert.equal(step1Only.valid, false);
  assert.equal(step1Only.canAdvanceToStep2, true);

  // Step 2 requires checkbox + phrase
  assert.equal(
    validatePermadeathConfirmation({ step: 2, acknowledgedRisk: false, typedPhrase: PERMADEATH_CONFIRM_PHRASE }).valid,
    false,
  );
  assert.equal(
    validatePermadeathConfirmation({ step: 2, acknowledgedRisk: true, typedPhrase: 'SAI RỒI' }).valid,
    false,
  );
  assert.equal(
    validatePermadeathConfirmation({ step: 2, acknowledgedRisk: true, typedPhrase: '  xác   nhận   sinh   tử  ' }).valid,
    true,
  );
});

test('citadelPanel validates Lv.8 19-hex core spill at boundary, 12-hex spacing, stage caps, and 4-slot tile facilities', () => {
  assert.deepEqual(CITADEL_STAGE_CAP, { 1: 3, 2: 5, 3: 7, 4: 8 });

  // Boundary coordinate (324, 450): center outside 250x250 [325..575] at Lv.1, spills into 325+ at Lv.8!
  const lv1Boundary = formatBasePlacementVerdict({ q: 324, r: 450, level: 1 });
  assert.equal(lv1Boundary.footprintCount, 1);
  assert.equal(lv1Boundary.allowed, true);
  assert.equal(lv1Boundary.lv8Safe, false);

  const lv8BoundarySpill = formatBasePlacementVerdict({ q: 324, r: 450, level: 8 });
  assert.equal(lv8BoundarySpill.footprintCount, 19);
  assert.equal(lv8BoundarySpill.allowed, false);
  assert.equal(lv8BoundarySpill.tone, 'danger');

  // Capital and water rejections
  assert.equal(formatBasePlacementVerdict({ isCapital: true }).allowed, false);
  assert.equal(formatBasePlacementVerdict({ isWater: true }).allowed, false);

  // 12-hex spacing check
  const tooClose = formatBasePlacementVerdict({
    q: 296,
    r: 558,
    level: 1,
    existingCitadels: [{ center_q: 290, center_r: 559 }],
  });
  assert.equal(tooClose.allowed, false);
  assert.equal(tooClose.code, 'TOO_CLOSE_TO_CITADEL');

  const validSpot = formatBasePlacementVerdict({
    q: 296,
    r: 558,
    level: 3,
    existingCitadels: [{ center_q: 270, center_r: 558 }],
  });
  assert.equal(validSpot.allowed, true);
  assert.equal(validSpot.tone, 'jade');
  assert.equal(validSpot.footprintCount, 7);

  // 4-slot facility builder validation & stage gates
  assert.equal(CIVIC_FACILITIES.length >= 12, true);
  assert.equal(validateTileFacilityBuild({ slotIndex: 4, facilityId: 'tuong_thanh', currentStage: 1 }).valid, false);
  assert.equal(validateTileFacilityBuild({ slotIndex: -1, facilityId: 'tuong_thanh', currentStage: 1 }).valid, false);
  assert.equal(validateTileFacilityBuild({ slotIndex: 0, facilityId: 'an_ninh', currentStage: 1 }).valid, false);
  assert.equal(validateTileFacilityBuild({ slotIndex: 0, facilityId: 'an_ninh', currentStage: 2 }).valid, true);
  assert.equal(
    validateTileFacilityBuild({
      slotIndex: 1,
      facilityId: 'tuong_thanh',
      existingSlots: [{ slotIndex: 1, facilityId: 'gieng_nuoc' }],
      currentStage: 2,
    }).valid,
    false,
  );
});

test('marchPanel computes Lv.10 elite training cap (+-10% & Pet 2.05->1.845), 3-compartment cargo, wagons, Linh Chu & forest drift', () => {
  assert.equal(UNITS_DATA.length, BACKEND_UNITS.length);
  assert.equal(MAX_UNITS_PER_HEX, 100);
  assert.equal(MAX_ELITE_TRAIN_LV, 10);
  assert.equal(MAX_WAGONS, 3);

  const preview = computeMarchPreview({
    origin: { q: 296, r: 558 },
    target: { q: 306, r: 558 },
    units: { cavalry: 120, infantry: 100 },
    eliteTrainLv: 25, // Must clamp to 10
    petTrainLv: 15,   // Must clamp to 10 -> 2.05 * 0.9 = 1.845
    wagonsCount: 5,   // Must clamp to 3 -> -9% speed, +300t trade cap
    isRiverBoat: false,
    foodTons: 250,    // > 220 foodCap
    waterTons: 10,    // <= 22 waterCap
    tradeTons: 500,   // <= 220 + 300 = 520 tradeCap
    biomeId: 5,       // Rừng Elf without scout -> drift warning
    timeOfDay: 'night',
    currentStage: 1,
  });

  assert.equal(preview.totalUnits, 220);
  assert.equal(preview.requiredHexStacks, 3);
  assert.equal(preview.eliteTrainLv, 10);
  assert.equal(preview.petTrainLv, 10);
  assert.equal(preview.petAutoRetreatPaceMin, 1.845);
  assert.equal(preview.wagonsCount, 3);
  assert.equal(preview.wagonSpeedPenaltyPct, 9);
  assert.equal(preview.foodCap, 220);
  assert.equal(preview.waterCap, 22);
  assert.equal(preview.tradeCap, 520);
  assert.equal(preview.foodOver, true);
  assert.equal(preview.waterOver, false);
  assert.equal(preview.tradeOver, false);
  assert.equal(preview.hasForestDriftWarning, true);
  assert.equal(preview.hasNightFatigueWarning, true);
  assert.equal(preview.hasStageLockWarning, true);

  // Linh Chu river boat doubles speed & 5x cargo cap
  const boatPreview = computeMarchPreview({
    origin: { q: 296, r: 558 },
    target: { q: 306, r: 558 },
    units: { infantry: 100 },
    wagonsCount: 2,
    isRiverBoat: true,
    biomeId: 6, // Rừng Cáo with mage -> no drift warning
    currentStage: 3,
  });
  assert.equal(boatPreview.wagonsCount, 0);
  assert.equal(boatPreview.tradeCap, 500);
  assert.equal(boatPreview.speedMultiplier, 2.0);
  assert.equal(boatPreview.hasForestDriftWarning, true); // no scout & no mage

  const guidedFox = computeMarchPreview({
    origin: { q: 296, r: 558 },
    target: { q: 306, r: 558 },
    units: { mage: 40 },
    biomeId: 6,
    currentStage: 3,
  });
  assert.equal(guidedFox.hasForestDriftWarning, false);
});

test('tradeDiplomacyPanel aligns 44 refined goods, computes 1.4x-1.7x quotes, and validates Auto-Trade bands', () => {
  assert.equal(REFINED_GOODS_CATALOG.length, BACKEND_REFINED_GOODS.length);
  assert.equal(REFINED_GOODS_CATALOG.length, 44);

  const b16Food = computeTradeQuote({ biomeId: 16, refinedItemId: 'ref_01_luong_kho', qty: 10, commerceLevel: 0, isAllied: false });
  assert.equal(b16Food.isHighDemand, true);
  assert.equal(b16Food.multiplier, 1.7);
  assert.equal(b16Food.totalPureTl, Math.floor(34 * 1.7 * 10));

  const b1Demand = computeTradeQuote({ biomeId: 1, refinedItemId: 'ref_02_thit_muoi', qty: 5 });
  assert.equal(b1Demand.isHighDemand, true);
  assert.equal(b1Demand.multiplier >= 1.4 && b1Demand.multiplier <= 1.7, true);

  const b1Normal = computeTradeQuote({ biomeId: 1, refinedItemId: 'ref_01_luong_kho', qty: 5 });
  assert.equal(b1Normal.isHighDemand, false);
  assert.equal(b1Normal.multiplier >= 1.0 && b1Normal.multiplier <= 1.15, true);

  const withBonus = computeTradeQuote({ biomeId: 1, refinedItemId: 'ref_02_thit_muoi', qty: 5, commerceLevel: 10, isAllied: true });
  assert.equal(withBonus.multiplier > b1Demand.multiplier, true);

  assert.equal(evaluateAutoTradeBand({ minMult: 1.4, maxMult: 1.8, offerMult: 1.55 }).decision, 'AUTO_ACCEPT');
  assert.equal(evaluateAutoTradeBand({ minMult: 1.4, maxMult: 1.8, offerMult: 1.2 }).decision, 'AUTO_REJECT');
  assert.equal(evaluateAutoTradeBand({ minMult: 1.9, maxMult: 1.4, offerMult: 1.6 }).decision, 'INVALID_BAND');
  assert.equal(evaluateAutoTradeBand({ minMult: 0.8, maxMult: 1.5, offerMult: 1.2 }).decision, 'INVALID_BAND');
});

test('labyrinthPanel enforces Stage 2 unlock, 7d chest CD, Vong Tay Hoi Sinh, 5000 TL cap & /explorer busy block', () => {
  assert.equal(LABYRINTH_PRESETS.length, BACKEND_LAB_PRESETS.length);
  assert.equal(MAX_ENTRANCE_FEE_TL, 5000);
  assert.equal(LABYRINTH_UNLOCK_STAGE, 2);

  const locked = evaluateLabyrinthAccess({ currentStage: 1 });
  assert.equal(locked.unlocked, false);
  assert.equal(locked.reviveBraceletActive, true);
  assert.equal(locked.permanentDeathRisk, false);

  const now = Date.UTC(2026, 11, 15, 12, 0, 0);
  const onCd = evaluateLabyrinthAccess({ currentStage: 2, lastChestClaimedAt: now - 2 * 86_400_000, nowMs: now });
  assert.equal(onCd.unlocked, true);
  assert.equal(onCd.chestReady, false);
  assert.equal(onCd.cooldownRemainingMs, 5 * 86_400_000);

  const busyProj = computeGateTownProjection({ presetId: LABYRINTH_PRESETS[0].id, entranceFeeTl: 500, petBusyInExplorer: true });
  assert.equal(busyProj.allowed, false);
  assert.equal(busyProj.code, 'PET_BUSY_IN_EXPLORER');

  const injuredProj = computeGateTownProjection({ presetId: LABYRINTH_PRESETS[0].id, entranceFeeTl: 500, petInjured: true });
  assert.equal(injuredProj.allowed, false);

  const okProj = computeGateTownProjection({ presetId: LABYRINTH_PRESETS[1].id, entranceFeeTl: 9999 });
  assert.equal(okProj.allowed, true);
  assert.equal(okProj.entranceFeeTl, 5000);
  assert.equal(okProj.visitorsPerHour > 0, true);
  assert.equal(okProj.hourlyRevenueTl, okProj.visitorsPerHour * 5000);
  assert.equal(okProj.dailyRevenueTl, okProj.hourlyRevenueTl * 24);
});

test('bridgeShopPanel matches progressive brackets, Activity Seal -65%, 70% Operating Floor & zero banned shop items', () => {
  assert.equal(ECONOMY_TIERS_DATA.casual.weeklyCapLt, 60000);
  assert.equal(ECONOMY_TIERS_DATA.midgame.weeklyCapLt, 120000);
  assert.equal(ECONOMY_TIERS_DATA.hardcore.weeklyCapLt, 180000);
  assert.equal(ECONOMY_TIERS_DATA.endgame.weeklyCapLt, 225000);
  assert.deepEqual(BRIDGE_BRACKETS_DATA.map((b) => b.rate), [1.25, 1.65, 2.05, 2.5]);
  assert.equal(OPERATING_FLOOR_RATIO, 0.7);
  assert.equal(PVP_LOOT_BURN_RATIO, 0.6);
  assert.equal(WEB_SHOP_CATALOG.length, BACKEND_WEB_SHOP.length);
  assert.equal(WEB_SHOP_CATALOG.length, 11);

  const bannedPattern = /dao_tinh|hong_mong|than_thach|cuu_cuc|signature/i;
  for (const item of filterWebShopItems('all')) {
    assert.equal(bannedPattern.test(item.id), false, `Banned Web Shop item leaked: ${item.id}`);
  }

  // Activity seal failure cuts midgame 120k cap by 65% -> 42k
  const sealed = computeProgressiveBridgePreview({
    tlRequested: 200000,
    alreadyClaimedLt: 0,
    tierId: 'midgame',
    pureTl: 300000,
    pvpLootTl: 10000,
    weeklyGrossTl: 300000,
    weeklySpentTl: 250000,
    activitySealPassed: false,
  });
  assert.equal(sealed.effectiveCapLt, 42000);
  assert.equal(sealed.ltOut <= 42000, true);
  assert.equal(sealed.pvpRetainedAfterBurn, 4000);
  assert.equal(sealed.operatingFloorBreach, false);

  // Operating floor breach: gross 400k -> 70% = 280k; spent 40k + (pure 300k - req 100k = 200k) = 240k < 280k
  const breached = computeProgressiveBridgePreview({
    tlRequested: 100000,
    alreadyClaimedLt: 0,
    tierId: 'midgame',
    pureTl: 300000,
    weeklyGrossTl: 400000,
    weeklySpentTl: 40000,
    activitySealPassed: true,
  });
  assert.equal(breached.operatingFloorBreach, true);
  assert.equal(breached.ltOut, 10000); // 10 TL = 1 LT penalty rate
  assert.equal(breached.citadelLevelPenalty, -2);
  assert.equal(breached.bridgeLockDays, 7);
});

// Tiny lightweight DOM harness for headless Node mount smoke checks
function createMiniDom() {
  class MiniElement {
    constructor(tagName, ownerDoc) {
      this.tagName = String(tagName).toUpperCase();
      this.ownerDocument = ownerDoc;
      this.children = [];
      this.parentElement = null;
      this.attributes = new Map();
      this.dataset = {};
      this.style = {};
      this.listeners = new Map();
      this._id = '';
      this._className = '';
      this._textContent = '';
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this.value = '';
      this.type = '';
      this.inert = false;
      const self = this;
      this.classList = {
        _set() {
          return new Set(self._className.split(/\s+/).filter(Boolean));
        },
        add(...names) {
          const s = this._set();
          for (const n of names) if (n) s.add(n);
          self._className = [...s].join(' ');
        },
        remove(...names) {
          const s = this._set();
          for (const n of names) s.delete(n);
          self._className = [...s].join(' ');
        },
        toggle(name, force) {
          const s = this._set();
          const has = s.has(name);
          const next = force === undefined ? !has : Boolean(force);
          if (next) s.add(name);
          else s.delete(name);
          self._className = [...s].join(' ');
          return next;
        },
        contains(name) {
          return this._set().has(name);
        },
      };
    }
    set id(val) {
      this._id = String(val || '');
      if (this._id) this.ownerDocument._byId.set(this._id, this);
    }
    get id() { return this._id; }
    set className(val) { this._className = String(val || ''); }
    get className() { return this._className; }
    set textContent(val) {
      this._textContent = String(val ?? '');
      this.children = [];
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }
    setAttribute(name, val) {
      const str = String(val);
      this.attributes.set(name, str);
      if (name === 'id') this.id = str;
      else if (name === 'class') this.className = str;
      else if (name === 'hidden') this.hidden = true;
      else if (name.startsWith('data-')) {
        const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = str;
      }
    }
    getAttribute(name) {
      if (name === 'id') return this._id || null;
      if (name === 'class') return this._className || null;
      return this.attributes.has(name) ? this.attributes.get(name) : null;
    }
    removeAttribute(name) {
      this.attributes.delete(name);
      if (name === 'hidden') this.hidden = false;
    }
    appendChild(child) {
      if (child) {
        child.parentElement = this;
        this.children.push(child);
      }
      return child;
    }
    replaceChildren(...nodes) {
      this.children = [];
      this._textContent = '';
      for (const n of nodes) {
        if (n === null || n === undefined || typeof n !== 'object') {
          this._textContent += String(n);
        } else {
          this.appendChild(n);
        }
      }
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(evt) {
      const ev = evt || { type: '' };
      ev.target = ev.target || this;
      ev.currentTarget = this;
      ev.preventDefault = ev.preventDefault || (() => {});
      for (const fn of this.listeners.get(ev.type) || []) fn(ev);
    }
    click() {
      this.dispatchEvent({ type: 'click' });
    }
    focus() {
      this.ownerDocument.activeElement = this;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchesSimpleSelector(ch, selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    getContext() {
      return {
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        setTransform() {},
        save() {},
        restore() {},
        translate() {},
        clip() {},
        clearRect() {},
        fillRect() {},
        strokeRect() {},
        createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
        putImageData() {},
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

test('sumi-realm bundle stays 100% self-contained, index.html loads ./src/app.js, and headless DOM smoke mounts cleanly', async () => {
  const panelFiles = [
    'sumi-realm/src/panels/petPermadeathModal.js',
    'sumi-realm/src/panels/dispatchModal.js',
    'sumi-realm/src/panels/citadelPanel.js',
    'sumi-realm/src/panels/marchPanel.js',
    'sumi-realm/src/panels/tradeDiplomacyPanel.js',
    'sumi-realm/src/panels/labyrinthPanel.js',
    'sumi-realm/src/panels/bridgeShopPanel.js',
    'sumi-realm/src/app.js',
  ];
  for (const rel of panelFiles) {
    assert.equal(fs.existsSync(rel), true, `Missing ${rel}`);
    const src = fs.readFileSync(rel, 'utf8');
    assert.equal(/\.\.\/\.\.\//.test(src), false, `Forbidden outside-root relative import in ${rel}`);
    assert.equal(/src\/services\/|src\/data\//.test(src), false, `Forbidden backend import in ${rel}`);
    assert.equal(/\.innerHTML\s*=/.test(src), false, `Avoid unsafe innerHTML assignment in ${rel}`);
  }

  const html = fs.readFileSync('sumi-realm/index.html', 'utf8');
  assert.match(html, /<script\s+type="module"\s+src="\.\/src\/app\.js(?:\?v=\w+)?"><\/script>/);
  for (const slotId of [
    'panelSlotCitadel',
    'panelSlotMarch',
    'panelSlotTrade',
    'panelSlotLabyrinth',
    'panelSlotBridge',
    'modalSlotPermadeath',
    'modalSlotDispatch',
    'seasonStageBadge',
    'realmToast',
  ]) {
    assert.equal(html.includes(slotId), true, `Missing #${slotId} in index.html`);
  }

  // Headless DOM smoke test across all 6 panel mounts + bootRealmApp
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const doc = createMiniDom();

  const idsNeeded = [
    'hexCanvas', 'minimapCanvas', 'teleCoords', 'teleFps', 'teleLod', 'wsStatusPill', 'wsStatusText',
    'seasonStageBadge', 'realmToast', 'tacticalDock', 'toggleDockBtn', 'closeDockBtn',
    'jumpCapital', 'jumpCitadel', 'jumpElf', 'zoomInBtn', 'zoomOutBtn', 'zoomOverviewBtn',
    'fogStateBadge', 'minimapOverlayLabel', 'legendWaterText', 'toggleRadarBtn', 'radarBadge',
    'toggleNoBaseBtn', 'noBaseBadge', 'authLoginBtn', 'authLogoutBtn', 'authUserPill', 'authUserLabel',
    'railViewInspector', 'inspBiome', 'inspCoords', 'inspDifficulty', 'inspFogState', 'inspFaction',
    'inspTradeCity', 'inspBaseRule', 'inspSoil', 'inspWater', 'inspBuff', 'inspDebuff',
    'inspRawList', 'inspDemandList', 'inspDistance', 'etaCav', 'etaPet', 'etaScout', 'etaInf', 'etaOther',
    'panelSlotCitadel', 'panelSlotMarch', 'panelSlotTrade', 'panelSlotLabyrinth', 'panelSlotBridge', 'modalSlotPermadeath',
  ];
  for (const id of idsNeeded) {
    const tag = id.includes('Canvas') ? 'canvas' : (id === 'authLoginBtn' ? 'a' : (id.includes('Btn') ? 'button' : 'div'));
    const el = doc.createElement(tag);
    el.id = id;
    doc.body.appendChild(el);
  }
  for (const [k, key] of [['fog', 'on'], ['overlay', 'terrain'], ['time', 'day'], ['season', 'spring']]) {
    const b = doc.createElement('button');
    b.setAttribute(`data-${k}`, key);
    doc.body.appendChild(b);
  }
  for (const tabKey of ['inspector', 'citadel', 'march', 'trade', 'labyrinth', 'bridge']) {
    const t = doc.createElement('button');
    t.setAttribute('data-rail-tab', tabKey);
    doc.body.appendChild(t);
    const l = doc.createElement('button');
    l.setAttribute('data-rail-target', tabKey);
    doc.body.appendChild(l);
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

  try {
    const fetchCalls = [];
    const guestFetch = async (url, init) => {
      fetchCalls.push({ url: String(url), method: init?.method || 'GET' });
      return new Response(JSON.stringify({ ok: true, configured: true, authenticated: false }), { status: 200 });
    };
    const app = await bootRealmApp({ fetchImpl: guestFetch, skipAutoNetwork: false });
    assert.equal(globalThis.window.__SUMI_REALM_APP_MOUNTED__, true);
    assert.equal(typeof globalThis.window.__SUMI_REALM_SHELL__.openPetPermadeathModal, 'function');
    assert.equal(typeof globalThis.window.__SUMI_REALM_SHELL__.activateRailTab, 'function');

    const demo = createInitialDemoState();
    assert.equal(demo.pets.length, 5);
    assert.equal(doc.getElementById('panelSlotCitadel').children.length > 0, true);
    assert.equal(doc.getElementById('panelSlotMarch').children.length > 0, true);
    assert.equal(doc.getElementById('panelSlotTrade').children.length > 0, true);
    assert.equal(doc.getElementById('panelSlotLabyrinth').children.length > 0, true);
    assert.equal(doc.getElementById('panelSlotBridge').children.length > 0, true);

    // Interactive Guest Preview smoke clicks across panels (must fire ZERO unauthenticated POST calls)
    const citUpgradeBtn = doc.getElementById('panelSlotCitadel').querySelector('[data-action="citadel-upgrade"]');
    assert.ok(citUpgradeBtn, 'Expected citadel-upgrade button');
    citUpgradeBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(app.appState.citadel.level, 4);

    const bridgeBtn = doc.getElementById('panelSlotBridge').querySelector('[data-action="bridge-convert"]');
    assert.ok(bridgeBtn, 'Expected bridge-convert button');
    const prevLt = app.appState.economy.claimedWeekLt;
    bridgeBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(app.appState.economy.claimedWeekLt > prevLt, true);

    // Guest mode must only call GET /api/auth/discord/session and NEVER POST /api/realm/*
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].method, 'GET');

    // Open and step through 2-step permadeath modal
    let confirmedPet = null;
    app.openPetPermadeathModal(demo.pets[0], (payload) => { confirmedPet = payload; });
    assert.equal(doc.getElementById('modalSlotPermadeath').hidden, false);
    const nextBtn = doc.getElementById('modalSlotPermadeath').querySelector('[data-action="permadeath-next"]');
    assert.ok(nextBtn, 'Expected Step 1 -> Step 2 button');
    nextBtn.click();

    const chk = doc.getElementById('modalSlotPermadeath').querySelector('[data-field="permadeath-ack"]');
    const inp = doc.getElementById('modalSlotPermadeath').querySelector('[data-field="permadeath-phrase"]');
    const sub = doc.getElementById('modalSlotPermadeath').querySelector('[data-action="permadeath-submit"]');
    assert.equal(sub.disabled, true);
    chk.checked = true;
    chk.dispatchEvent({ type: 'change' });
    inp.value = PERMADEATH_CONFIRM_PHRASE;
    inp.dispatchEvent({ type: 'input' });
    assert.equal(sub.disabled, false);
    sub.click();
    assert.ok(confirmedPet, 'Confirm callback must fire after Step 2 validation passes');
    assert.equal(doc.getElementById('modalSlotPermadeath').hidden, true);

    // Direct panel mount sanity
    const directCit = doc.createElement('div');
    const citCtrl = mountCitadelPanel(directCit, { state: demo, onAction: () => {} });
    citCtrl.destroy();
    const directMarch = doc.createElement('div');
    mountMarchPanel(directMarch, { state: demo, onAction: () => {}, openPetPermadeathModal: () => {} }).destroy();
    const directTrade = doc.createElement('div');
    mountTradeDiplomacyPanel(directTrade, { state: demo, onAction: () => {} }).destroy();
    const directLab = doc.createElement('div');
    mountLabyrinthPanel(directLab, { state: demo, onAction: () => {} }).destroy();
    const directBridge = doc.createElement('div');
    mountBridgeShopPanel(directBridge, { state: demo, onAction: () => {} }).destroy();
    const directModal = doc.createElement('div');
    mountPetPermadeathModal(directModal).destroy();

    app.destroy();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

test('Fix Round 1: ARIA kebab-case serialization, live slider max/badges, Pet busy/injured & Stage 3 guards, strict numeric coercion, Civic parity, and app reset', async () => {
  // 1. Strict numeric coercion (#4): null/empty/boolean coords & minDistanceToOther must NOT coerce to 0
  const nullVerdict = formatBasePlacementVerdict({ q: null, r: null, minDistanceToOther: null });
  assert.equal(nullVerdict.allowed, true);
  assert.equal(nullVerdict.code, 'VALID');
  assert.equal(formatBasePlacementVerdict({ q: 296, r: 558, minDistanceToOther: '' }).allowed, true);
  assert.equal(formatBasePlacementVerdict({ q: 296, r: 558, minDistanceToOther: 0 }).code, 'TOO_CLOSE_TO_CITADEL');

  const nullOriginMarch = computeMarchPreview({
    origin: { q: 296, r: null },
    target: { q: 310, r: 560 },
    distanceHexes: '',
    units: { infantry: 50 },
  });
  assert.equal(nullOriginMarch.distanceHexes, 0);

  // 2. Stage 3 elite lock applies to petTrainLv too (#3)
  const stage2PetTrain = computeMarchPreview({ petTrainLv: 6, currentStage: 2, units: { infantry: 50 } });
  assert.equal(stage2PetTrain.hasStageLockWarning, true);
  assert.equal(stage2PetTrain.warnings.some((w) => w.code === 'ELITE_TRAINING_STAGE_LOCKED'), true);

  // DOM tests for ARIA serialization, live sliders/badges, busy/injured pets, modal pace, civic parity, jumpCitadel & logout reset
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const doc = createMiniDom();

  const idsNeeded = [
    'hexCanvas', 'minimapCanvas', 'teleCoords', 'teleFps', 'teleLod', 'wsStatusPill', 'wsStatusText',
    'seasonStageBadge', 'realmToast', 'tacticalDock', 'toggleDockBtn', 'closeDockBtn',
    'jumpCapital', 'jumpCitadel', 'jumpElf', 'zoomInBtn', 'zoomOutBtn', 'zoomOverviewBtn',
    'fogStateBadge', 'minimapOverlayLabel', 'legendWaterText', 'toggleRadarBtn', 'radarBadge',
    'toggleNoBaseBtn', 'noBaseBadge', 'authLoginBtn', 'authLogoutBtn', 'authUserPill', 'authUserLabel',
    'railViewInspector', 'inspBiome', 'inspCoords', 'inspDifficulty', 'inspFogState', 'inspFaction',
    'inspTradeCity', 'inspBaseRule', 'inspSoil', 'inspWater', 'inspBuff', 'inspDebuff',
    'inspRawList', 'inspDemandList', 'inspDistance', 'etaCav', 'etaPet', 'etaScout', 'etaInf', 'etaOther',
    'panelSlotCitadel', 'panelSlotMarch', 'panelSlotTrade', 'panelSlotLabyrinth', 'panelSlotBridge', 'modalSlotPermadeath',
  ];
  for (const id of idsNeeded) {
    const tag = id.includes('Canvas') ? 'canvas' : (id === 'authLoginBtn' ? 'a' : (id.includes('Btn') ? 'button' : 'div'));
    const node = doc.createElement(tag);
    node.id = id;
    doc.body.appendChild(node);
  }
  for (const [k, key] of [['fog', 'on'], ['overlay', 'terrain'], ['time', 'day'], ['season', 'spring']]) {
    const b = doc.createElement('button');
    b.setAttribute(`data-${k}`, key);
    doc.body.appendChild(b);
  }
  for (const tabKey of ['inspector', 'citadel', 'march', 'trade', 'labyrinth', 'bridge']) {
    const t = doc.createElement('button');
    t.setAttribute('data-rail-tab', tabKey);
    doc.body.appendChild(t);
    const l = doc.createElement('button');
    l.setAttribute('data-rail-target', tabKey);
    doc.body.appendChild(l);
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

  try {
    // 3. panelDom ARIA camelCase -> kebab-case (#1)
    const ariaBtn = panelEl('button', { ariaLabel: 'Test Nút', ariaPressed: false, ariaExpanded: true });
    assert.equal(ariaBtn.getAttribute('aria-label'), 'Test Nút');
    assert.equal(ariaBtn.getAttribute('ariaLabel'), null);
    assert.equal(ariaBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(ariaBtn.getAttribute('aria-expanded'), 'true');

    // Boot authenticated then logout cleanly (#5)
    let sessionAuthed = true;
    let app = null;
    app = await bootRealmApp({
      fetchImpl: async (url) => {
        const u = String(url);
        if (u.includes('/api/auth/discord/session')) {
          return new Response(JSON.stringify({
            ok: true,
            configured: true,
            authenticated: sessionAuthed,
            user: sessionAuthed ? { id: 'u1', username: 'Fuyumi' } : null,
          }), { status: 200 });
        }
        if (u.includes('/api/realm/state')) {
          return new Response(JSON.stringify({
            ok: true,
            state: {
              currentStage: 3,
              citadel: { citadel_id: 'live_c', name: 'Thành Thật', center_q: 280, center_r: 560, level: 6, foodGroups: 3, hasSpiritFruit: true },
              pets: createInitialDemoState().pets,
              economy: { tierId: 'endgame', pureTl: 555000, pvpLootTl: 1000, claimedWeekLt: 99000, weeklyGrossTl: 600000, weeklySpentTl: 450000, activitySealPassed: true, weeklyShopPurchases: {} },
            },
          }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });

    assert.equal(app.appState.authenticated, true);
    assert.equal(app.appState.citadel.level, 6);
    assert.equal(app.appState.economy.pureTl, 555000);

    // Check CSS includes .status-tag--azure (#6)
    const appCss = fs.readFileSync('sumi-realm/styles/app.css', 'utf8');
    assert.match(appCss, /\.status-tag--azure\s*\{/);

    // Check ARIA attributes on modal close button & march Linh Chu toggle
    app.openPetPermadeathModal(app.appState.pets[0], () => {});
    const closeBtn = doc.getElementById('modalSlotPermadeath').querySelector('.modal-close-btn');
    assert.equal(closeBtn.getAttribute('aria-label'), 'Đóng hộp thoại sinh tử');
    assert.equal(closeBtn.getAttribute('ariaLabel'), null);
    closeBtn.click();

    const marchSlot = doc.getElementById('panelSlotMarch');
    const boatBtn = marchSlot.querySelector('.toggle-row-btn');
    assert.equal(boatBtn.getAttribute('aria-pressed'), 'false');

    // 4. Live tradeSlider max + logisticsCard header badge update on Xe Thồ drag (#2)
    const wagonSlider = marchSlot.querySelector('[aria-label="Số lượng Xe Thồ 0 đến 3"]');
    const tradeSlider = marchSlot.querySelector('[aria-label="Tải trọng Hàng Thương Mại"]');
    assert.ok(wagonSlider && tradeSlider);
    const maxWithOneWagon = Number(tradeSlider.getAttribute('max'));
    wagonSlider.value = '0';
    wagonSlider.dispatchEvent({ type: 'input' });
    const maxWithZeroWagons = Number(tradeSlider.getAttribute('max'));
    assert.equal(maxWithZeroWagons < maxWithOneWagon, true);
    // With 110 totalUnits & 0 wagons (tradeCap=110) and default tradeTons=120 -> overload badge must turn cinnabar
    const logisticsBadges = marchSlot.querySelectorAll('.status-tag');
    assert.equal(logisticsBadges.some((b) => b.classList.contains('status-tag--cinnabar') && b.textContent.includes('Quá Tải')), true);

    // 5. Pet speed training slider updates modal Auto-Retreat pace (2.05 -> 1.845p/ô) (#9)
    const petTrainSlider = marchSlot.querySelector('[aria-label="Huấn luyện tốc độ Linh Thú Lv.0 đến 10"]');
    petTrainSlider.value = '10';
    petTrainSlider.dispatchEvent({ type: 'input' });
    const deployBtns = marchSlot.querySelectorAll('[data-action="deploy-pet"]');
    const freePetBtn = deployBtns.find((b) => b.getAttribute('data-pet-id') === '101');
    assert.ok(freePetBtn);
    freePetBtn.click();
    assert.equal(doc.getElementById('modalSlotPermadeath').textContent.includes('1,845p/ô'), true);
    doc.getElementById('modalSlotPermadeath').querySelector('.modal-close-btn').click();

    // 6. Blocked /explorer-busy & injured Pets never open modal (#3)
    const busyPetBtn = deployBtns.find((b) => b.getAttribute('data-pet-id') === '103');
    assert.equal(busyPetBtn.disabled, true);
    busyPetBtn.click();
    assert.equal(doc.getElementById('modalSlotPermadeath').hidden, true);
    assert.equal(marchSlot.textContent.includes('Thám Hiểm'), true);

    const injuredMarch = doc.createElement('div');
    let modalOpenedForInjured = false;
    const injuredState = {
      ...createInitialDemoState(),
      pets: [{ pet_id: 999, name: 'Hồ Bị Thương', tier: 'Chân Thần', status: 'idle', busyInExplorer: false, injured: true, wallet_lt: 0, equippedItems: [] }],
    };
    const injCtrl = mountMarchPanel(injuredMarch, {
      state: injuredState,
      onAction: () => {},
      openPetPermadeathModal: () => { modalOpenedForInjured = true; },
    });
    const injBtn = injuredMarch.querySelector('[data-action="deploy-pet"]');
    assert.equal(injBtn.disabled, true);
    injBtn.click();
    assert.equal(modalOpenedForInjured, false);
    assert.equal(injuredMarch.textContent.includes('Đang Thương'), true);
    injCtrl.destroy();

    // 7. Bridge card header badge updates live on slider drag (#2)
    const breachBridgeEl = doc.createElement('div');
    const breachState = {
      ...createInitialDemoState(),
      economy: {
        tierId: 'midgame',
        pureTl: 300000,
        pvpLootTl: 0,
        claimedWeekLt: 0,
        weeklyGrossTl: 400000,
        weeklySpentTl: 40000,
        activitySealPassed: true,
        weeklyShopPurchases: {},
      },
    };
    const bridgeCtrl = mountBridgeShopPanel(breachBridgeEl, { state: breachState, onAction: () => {} });
    const bridgeSlider = breachBridgeEl.querySelector('[aria-label="Số Tri Linh sạch muốn quy đổi sang Linh Thạch"]');
    bridgeSlider.value = '100000';
    bridgeSlider.dispatchEvent({ type: 'input' });
    assert.equal(
      bridgeBreachHasBadge(breachBridgeEl),
      true,
      'Expected bridgeCard header badge to update live with cinnabar Phạt Sàn 70% tone',
    );
    bridgeCtrl.destroy();

    // 8. Logout clears authenticated state completely (#5)
    sessionAuthed = false;
    doc.getElementById('authLogoutBtn').click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(app.appState.authenticated, false);
    assert.equal(app.appState.citadel.level, 3);
    assert.equal(app.appState.economy.pureTl, 92000);

    // 9. Quick-jump buttons removed cleanly (#sfxToggleBtn toggles SFX cleanly)
    const htmlCheck = fs.readFileSync('sumi-realm/index.html', 'utf8');
    assert.equal(htmlCheck.includes('id="jumpCitadel"'), false);
    assert.equal(htmlCheck.includes('id="jumpCapital"'), false);
    assert.equal(htmlCheck.includes('id="jumpElf"'), false);

    // 10. citadel_place refreshes #inspDistance immediately (#8)
    let citPlaceTarget = null;
    for (let dq = -8; dq <= 8 && !citPlaceTarget; dq++) {
      for (let dr = -8; dr <= 8; dr++) {
        if (Math.abs(dq) + Math.abs(dr) < 3) continue;
        const cq = 296 + dq;
        const cr = 558 + dr;
        const verdict = formatBasePlacementVerdict({
          q: cq,
          r: cr,
          level: 1,
          existingCitadels: app.appState.otherCitadels,
          enforceLv8Reserve: true,
        });
        if (verdict.allowed) {
          citPlaceTarget = { q: cq, r: cr };
          break;
        }
      }
    }
    assert.ok(citPlaceTarget, 'Expected a valid nearby coordinate to move citadel');
    const placedTile = getTileData(citPlaceTarget.q, citPlaceTarget.r);
    // Clear citadel so founding card appears cleanly & distance from default (296, 558) > 0 ô
    app.appState.citadel = null;
    globalThis.window.__SUMI_REALM_SHELL__.renderInspector({ ...placedTile, inNoBaseCore: false });
    assert.notEqual(doc.getElementById('inspDistance').textContent, '0 ô');
    const placeBtn = doc.getElementById('panelSlotCitadel').querySelector('[data-action="citadel-place"]');
    assert.equal(placeBtn.disabled, false);
    placeBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(doc.getElementById('inspDistance').textContent, '0 ô');
    assert.equal(doc.getElementById('etaCav').textContent, 'Tại chỗ');
    // Once placed, placement card is hidden on Thành tab
    assert.equal(doc.getElementById('panelSlotCitadel').querySelector('[data-action="citadel-place"]'), null);

    // 11. Civic parity: bld_18_lo_tinh_luyen adds 0 unrest vs bld_08_san_xuat +2, oasis => 80/giờ (#7)
    let oasisCoord = null;
    for (let q = 100; q < 800 && !oasisCoord; q += 3) {
      for (let r = 100; r < 800; r += 3) {
        if (getTileData(q, r).water === 'oasis') {
          oasisCoord = { q, r };
          break;
        }
      }
    }
    assert.ok(oasisCoord, 'Expected deterministic oasis hex on 900x900 map');
    const citParityEl = doc.createElement('div');
    const parityCtrl = mountCitadelPanel(citParityEl, {
      state: {
        ...createInitialDemoState(),
        citadel: { center_q: oasisCoord.q, center_r: oasisCoord.r, level: 1, name: 'Ốc Đảo Thành', foodGroups: 1, hasSpiritFruit: false },
        facilities: [
          { q: 296, r: 558, slotIndex: 0, facilityId: 'lo_tinh_luyen', level: 5 },
        ],
        selectedHex: { q: 296, r: 558 }, // Different from oasis center -> must still read citadel center tile!
      },
      onAction: () => {},
    });
    // Level 1 base pressure = 10, lo_tinh_luyen adds 0 unrest => 10% / 90%
    assert.equal(citParityEl.textContent.includes('10% / 90%'), true);
    assert.equal(citParityEl.textContent.includes('80/giờ (Ốc Đảo)'), true);
    parityCtrl.destroy();

    app.destroy();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

test('Fix Round 2 (Stage 8 Polish): zero "null" nodes via setChildren, localized modal categories, tradeSlider sync, whitespace guards, responsive dock & header CSS', async () => {
  // 1. Whitespace-only & invalid slotIndex rejection (#7)
  assert.equal(validateTileFacilityBuild({ slotIndex: '   ', facilityId: 'tuong_thanh', currentStage: 1 }).valid, false);
  assert.equal(validateTileFacilityBuild({ slotIndex: false, facilityId: 'tuong_thanh', currentStage: 1 }).valid, false);
  assert.equal(validateTileFacilityBuild({ slotIndex: null, facilityId: 'tuong_thanh', currentStage: 1 }).valid, false);
  assert.equal(formatBasePlacementVerdict({ q: '  ', r: 450, minDistanceToOther: '   ' }).code, 'VALID');
  assert.equal(computeMarchPreview({ origin: { q: ' ', r: 450 }, target: { q: 300, r: 450 }, distanceHexes: '  ', units: { infantry: 50 } }).distanceHexes, 0);

  // 2. CSS polish & full-screen slide-over drawer checks
  const appCss = fs.readFileSync('sumi-realm/styles/app.css', 'utf8');
  assert.match(appCss, /\.status-tag--azure\s*\{[^}]*border:\s*1px solid var\(--azure-border\)/);
  assert.match(appCss, /\.map-tools-bar\s*\{/);
  assert.match(appCss, /\.quick-drawer-bar\s*\{/);
  assert.match(appCss, /\.inspector-panel\.is-open\s*\{/);
  assert.match(appCss, /\.entity-popover\.is-anchored\s*\{/);
  assert.match(appCss, /\.map-legend\s*\{[^}]*gap:\s*4px 12px;/);
  assert.match(appCss, /@media\s*\(max-width:\s*640px\)[\s\S]*\.brand-sub\s*\{\s*flex-wrap:\s*wrap;\s*row-gap:\s*2px;/);
  assert.match(appCss, /@media\s*\(max-width:\s*480px\)[\s\S]*\.brand-domain\s*\{\s*display:\s*none;/);

  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const doc = createMiniDom();
  const winListeners = new Map();

  const idsNeeded = [
    'hexCanvas', 'minimapCanvas', 'teleCoords', 'teleFps', 'teleLod', 'wsStatusPill', 'wsStatusText',
    'seasonStageBadge', 'realmToast', 'tacticalDock', 'toggleDockBtn', 'closeDockBtn',
    'jumpCapital', 'jumpCitadel', 'jumpElf', 'zoomInBtn', 'zoomOutBtn', 'zoomOverviewBtn',
    'fogStateBadge', 'minimapOverlayLabel', 'legendWaterText', 'toggleRadarBtn', 'radarBadge',
    'toggleNoBaseBtn', 'noBaseBadge', 'authLoginBtn', 'authLogoutBtn', 'authUserPill', 'authUserLabel',
    'railViewInspector', 'inspBiome', 'inspCoords', 'inspDifficulty', 'inspFogState', 'inspFaction',
    'inspTradeCity', 'inspBaseRule', 'inspSoil', 'inspWater', 'inspBuff', 'inspDebuff',
    'inspRawList', 'inspDemandList', 'inspDistance', 'etaCav', 'etaPet', 'etaScout', 'etaInf', 'etaOther',
    'panelSlotCitadel', 'panelSlotMarch', 'panelSlotTrade', 'panelSlotLabyrinth', 'panelSlotBridge', 'modalSlotPermadeath',
  ];
  for (const id of idsNeeded) {
    const tag = id.includes('Canvas') ? 'canvas' : (id === 'authLoginBtn' ? 'a' : (id.includes('Btn') ? 'button' : 'div'));
    const node = doc.createElement(tag);
    node.id = id;
    doc.body.appendChild(node);
  }
  for (const [k, key] of [['fog', 'on'], ['overlay', 'terrain'], ['time', 'day'], ['season', 'spring']]) {
    const b = doc.createElement('button');
    b.setAttribute(`data-${k}`, key);
    doc.body.appendChild(b);
  }
  for (const tabKey of ['inspector', 'citadel', 'march', 'trade', 'labyrinth', 'bridge']) {
    const t = doc.createElement('button');
    t.setAttribute('data-rail-tab', tabKey);
    doc.body.appendChild(t);
    const l = doc.createElement('button');
    l.setAttribute('data-rail-target', tabKey);
    doc.body.appendChild(l);
  }

  globalThis.document = doc;
  globalThis.window = {
    innerWidth: 1440,
    devicePixelRatio: 1,
    location: { origin: 'https://realm.thodong.com', pathname: '/', search: '' },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame() { return 1; },
    cancelAnimationFrame() {},
  };

  try {
    // 3. setChildren removes null/undefined/false vs native replaceChildren (#1)
    const testParent = doc.createElement('div');
    setChildren(testParent, null, undefined, false, [panelEl('span', { text: 'OK' }), null]);
    assert.equal(testParent.textContent, 'OK');
    assert.equal(testParent.children.length, 1);

    const app = await bootRealmApp({ skipAutoNetwork: true });

    // Verify ZERO "null" text anywhere in Bridge, March, and Labyrinth panels (#1)
    for (const slotId of ['panelSlotBridge', 'panelSlotMarch', 'panelSlotLabyrinth']) {
      const slotNode = doc.getElementById(slotId);
      assert.equal(slotNode.textContent.includes('null'), false, `Found literal "null" in #${slotId}`);
    }

    // 4. tradeSlider value stays synced when lowering and re-raising wagons (#7)
    const marchSlot = doc.getElementById('panelSlotMarch');
    const wagonSlider = marchSlot.querySelector('[aria-label="Số lượng Xe Thồ 0 đến 3"]');
    const tradeSlider = marchSlot.querySelector('[aria-label="Tải trọng Hàng Thương Mại"]');
    tradeSlider.value = '200';
    tradeSlider.dispatchEvent({ type: 'input' });
    wagonSlider.value = '0';
    wagonSlider.dispatchEvent({ type: 'input' });
    wagonSlider.value = '2';
    wagonSlider.dispatchEvent({ type: 'input' });
    assert.equal(String(tradeSlider.value), '200');

    // 5. Pet Permadeath Modal Step 1 localizes weapon / domain categories in Vietnamese (#5)
    app.openPetPermadeathModal(app.appState.pets[0], () => {});
    const modalText = doc.getElementById('modalSlotPermadeath').textContent;
    assert.equal(modalText.includes('Loại: Vũ Khí'), true);
    assert.equal(modalText.includes('Loại: Linh Vực / Thần Cảnh'), true);
    assert.equal(/Loại:\s*(weapon|domain)\b/.test(modalText), false);
    doc.getElementById('modalSlotPermadeath').querySelector('.modal-close-btn').click();

    app.destroy();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

function bridgeBreachHasBadge(rootEl) {
  return rootEl.querySelectorAll('.status-tag').some(
    (b) => b.classList.contains('status-tag--cinnabar') && b.textContent.includes('Phạt Sàn 70%'),
  );
}

test('Task 9 Part B: onerror-safe Codex WebP thumbnails across Inspector & all 6 panels, sample watchtowers/marches & hex-grid dock toggle', async () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const doc = createMiniDom();

  const idsNeeded = [
    'hexCanvas', 'minimapCanvas', 'teleCoords', 'teleFps', 'teleLod', 'wsStatusPill', 'wsStatusText',
    'seasonStageBadge', 'realmToast', 'cycleHexGridBtn', 'closeDrawerBtn', 'hexInspector',
    'jumpCapital', 'jumpCitadel', 'jumpElf', 'zoomInBtn', 'zoomOutBtn', 'zoomOverviewBtn',
    'minimapOverlayLabel', 'legendWaterText', 'hexGridBadge', 'toggleRadarBtn', 'radarBadge',
    'toggleNoBaseBtn', 'noBaseBadge', 'authLoginBtn', 'authLogoutBtn', 'authUserPill', 'authUserLabel',
    'railViewInspector', 'inspBiomeThumb', 'inspBiome', 'inspCoords', 'inspDifficulty', 'inspFogState', 'inspFaction',
    'inspTradeCity', 'inspBaseRule', 'inspSoil', 'inspWater', 'inspBuff', 'inspDebuff',
    'inspRawList', 'inspDemandList', 'inspDistance', 'etaCav', 'etaPet', 'etaScout', 'etaInf', 'etaOther',
    'panelSlotCitadel', 'panelSlotMarch', 'panelSlotTrade', 'panelSlotLabyrinth', 'panelSlotBridge', 'modalSlotPermadeath',
  ];
  for (const id of idsNeeded) {
    const tag = id.includes('Canvas') ? 'canvas' : (id === 'authLoginBtn' ? 'a' : (id.includes('Btn') ? 'button' : 'div'));
    const node = doc.createElement(tag);
    node.id = id;
    doc.body.appendChild(node);
  }
  for (const [k, key] of [['overlay', 'terrain']]) {
    const b = doc.createElement('button');
    b.setAttribute(`data-${k}`, key);
    doc.body.appendChild(b);
  }
  for (const tabKey of ['inspector', 'citadel', 'march', 'trade', 'labyrinth', 'bridge']) {
    const t = doc.createElement('button');
    t.setAttribute('data-rail-tab', tabKey);
    doc.body.appendChild(t);
    const l = doc.createElement('button');
    l.setAttribute('data-rail-target', tabKey);
    doc.body.appendChild(l);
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

  try {
    // 1. makeSpriteThumb onerror safety & CDN base resolution
    assert.equal(resolveActiveCdnBase(), 'https://cdn.thodong.com');
    const thumb = makeSpriteThumb('vg_unit_ky_binh', 'Kỵ Binh', { size: 26 });
    assert.ok(thumb);
    assert.equal(thumb.classList.contains('sprite-thumb'), true);
    const thumbImg = thumb.querySelector('img');
    assert.ok(thumbImg);
    assert.equal(thumbImg.getAttribute('src'), 'https://cdn.thodong.com/assets/realm/units/vg_unit_ky_binh.webp');
    assert.equal(thumbImg.getAttribute('alt'), 'Kỵ Binh');
    assert.equal(thumbImg.getAttribute('width'), '26');
    thumbImg.dispatchEvent({ type: 'error' });
    assert.equal(thumbImg.hidden, true);
    assert.equal(thumb.classList.contains('is-fallback'), true);
    assert.equal(makeSpriteThumb('unknown_id', 'x'), null);

    // 2. Demo state ships with 2 sample watchtowers & 2 sample active marches (cavalry + wagon)
    const demo = createInitialDemoState();
    assert.equal(demo.watchtowers.length, 2);
    assert.equal(demo.marches.length, 2);
    assert.deepEqual(demo.marches.map((m) => m.leadUnit).sort(), ['cavalry', 'wagon']);

    const app = await bootRealmApp({ skipAutoNetwork: true });

    // 3. Compact #cycleHexGridBtn cycles raised -> subtle -> off -> raised
    const cycleBtn = doc.getElementById('cycleHexGridBtn');
    cycleBtn.click();
    assert.equal(app.engine.getState().hexGridStyle, 'subtle');
    assert.equal(doc.getElementById('hexGridBadge').textContent, 'MẢNH');
    cycleBtn.click();
    assert.equal(app.engine.getState().hexGridStyle, 'off');
    assert.equal(doc.getElementById('hexGridBadge').textContent, 'TẮT');
    cycleBtn.click();
    assert.equal(app.engine.getState().hexGridStyle, 'raised');
    assert.equal(doc.getElementById('hexGridBadge').textContent, 'NỔI');

    // 4. Inspector Biome + Raw Resource thumbnails
    const inspBiomeImgs = doc.getElementById('inspBiomeThumb').querySelectorAll('img');
    assert.equal(inspBiomeImgs.length, 1);
    assert.match(inspBiomeImgs[0].getAttribute('src'), /\/assets\/realm\/biomes\/vg_biome_[a-z0-9_]+\.webp$/);
    const inspRawImgs = doc.getElementById('inspRawList').querySelectorAll('img');
    assert.equal(inspRawImgs.length >= 2, true);
    assert.equal(inspRawImgs.every((im) => /\/assets\/realm\/resources_raw\/vg_raw_[a-z0-9_]+\.webp$/.test(im.getAttribute('src'))), true);

    // 5. All 5 Gameplay Panels render authentic Codex WebP thumbnails
    const imgsIn = (slotId) => doc.getElementById(slotId).querySelectorAll('img').map((im) => im.getAttribute('src'));

    const citImgs = imgsIn('panelSlotCitadel');
    assert.equal(citImgs.some((s) => s.endsWith('/vg_bld_thanh_lv4.webp')), true, 'Citadel Lv.3 header thumbnail');
    assert.equal(citImgs.some((s) => s.endsWith('/vg_bld_tuong_thanh.webp')), true, 'Occupied facility thumbnail');

    const marchImgs = imgsIn('panelSlotMarch');
    assert.equal(marchImgs.some((s) => s.endsWith('/vg_unit_bo_binh.webp')), true, 'Infantry thumbnail');
    assert.equal(marchImgs.some((s) => s.endsWith('/vg_unit_ky_binh.webp')), true, 'Cavalry thumbnail');
    assert.equal(marchImgs.some((s) => s.endsWith('/vg_unit_xe_tho.webp')), true, 'Wagon thumbnail');
    assert.equal(marchImgs.some((s) => s.endsWith('/vg_unit_linh_chu.webp')), true, 'Linh Chu thumbnail');

    const tradeImgs = imgsIn('panelSlotTrade');
    assert.equal(tradeImgs.some((s) => s.endsWith('/vg_bld_thanh_thuong.webp')), true, 'Trade city thumbnail');
    assert.equal(tradeImgs.some((s) => s.endsWith('/vg_ref_01_luong_kho.webp')), true, 'Refined good thumbnail');

    const labImgs = imgsIn('panelSlotLabyrinth');
    assert.equal(labImgs.some((s) => s.endsWith('/vg_bld_me_cung_gate.webp')), true, 'Tempest Gate thumbnail');
    assert.equal(labImgs.some((s) => s.endsWith('/vg_bld_vong_hoi_sinh.webp')), true, 'Vòng Tay Hồi Sinh thumbnail');

    const bridgeImgs = imgsIn('panelSlotBridge');
    assert.equal(bridgeImgs.some((s) => s.endsWith('/vg_ref_44_tri_linh.webp')), true, 'Tri Linh coin crest thumbnail');

    // Every image in Inspector & Panels has non-empty src + alt & zero literal "null" text
    for (const slotId of ['inspBiomeThumb', 'inspRawList', 'panelSlotCitadel', 'panelSlotMarch', 'panelSlotTrade', 'panelSlotLabyrinth', 'panelSlotBridge']) {
      const slotNode = doc.getElementById(slotId);
      assert.equal(slotNode.textContent.includes('null'), false, `Zero literal "null" in #${slotId}`);
      for (const im of slotNode.querySelectorAll('img')) {
        assert.ok(im.getAttribute('src'), `Non-empty img src in #${slotId}`);
        assert.ok(im.getAttribute('alt'), `Non-empty img alt in #${slotId}`);
      }
    }

    app.destroy();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

test('Fix Round 1 (Task 9): Citadel short kicker, manifestMap override, onError-before-src & march_dispatch leadUnit', async () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevImg = globalThis.Image;
  const doc = createMiniDom();

  const canvasSpriteUrls = [];
  let appRafCb = null;
  class TrackingMockImage {
    constructor() {
      this.listeners = new Map();
      this.complete = false;
      this.naturalWidth = 0;
      this._src = '';
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    set src(val) {
      this._src = val;
      canvasSpriteUrls.push(val);
      this.complete = true;
      this.naturalWidth = 256;
      for (const fn of this.listeners.get('load') || []) fn({});
    }
    get src() { return this._src; }
  }
  globalThis.Image = TrackingMockImage;

  const imgAttrOrder = [];
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const node = origCreate(tag);
    if (String(tag).toLowerCase() === 'img') {
      const logOrder = [];
      imgAttrOrder.push(logOrder);
      const origAdd = node.addEventListener.bind(node);
      const origSetAttr = node.setAttribute.bind(node);
      node.addEventListener = (type, fn) => {
        if (type === 'error') logOrder.push('addError');
        return origAdd(type, fn);
      };
      node.setAttribute = (name, val) => {
        if (name === 'src') {
          logOrder.push('setSrc');
          if (String(val).includes('__force_err__')) {
            origSetAttr(name, val);
            node.dispatchEvent({ type: 'error' });
            return;
          }
        }
        return origSetAttr(name, val);
      };
    }
    return node;
  };

  const idsNeeded = [
    'hexCanvas', 'minimapCanvas', 'teleCoords', 'teleFps', 'teleLod', 'wsStatusPill', 'wsStatusText',
    'seasonStageBadge', 'realmToast', 'tacticalDock', 'toggleDockBtn', 'closeDockBtn',
    'jumpCapital', 'jumpCitadel', 'jumpElf', 'zoomInBtn', 'zoomOutBtn', 'zoomOverviewBtn',
    'fogStateBadge', 'minimapOverlayLabel', 'legendWaterText', 'hexGridBadge', 'toggleRadarBtn', 'radarBadge',
    'toggleNoBaseBtn', 'noBaseBadge', 'authLoginBtn', 'authLogoutBtn', 'authUserPill', 'authUserLabel',
    'railViewInspector', 'inspBiomeThumb', 'inspBiome', 'inspCoords', 'inspDifficulty', 'inspFogState', 'inspFaction',
    'inspTradeCity', 'inspBaseRule', 'inspSoil', 'inspWater', 'inspBuff', 'inspDebuff',
    'inspRawList', 'inspDemandList', 'inspDistance', 'etaCav', 'etaPet', 'etaScout', 'etaInf', 'etaOther',
    'panelSlotCitadel', 'panelSlotMarch', 'panelSlotTrade', 'panelSlotLabyrinth', 'panelSlotBridge', 'modalSlotPermadeath',
  ];
  for (const id of idsNeeded) {
    const tag = id.includes('Canvas') ? 'canvas' : (id === 'authLoginBtn' ? 'a' : (id.includes('Btn') ? 'button' : 'div'));
    const node = origCreate(tag);
    node.id = id;
    doc.body.appendChild(node);
  }

  globalThis.document = doc;
  globalThis.window = {
    innerWidth: 1440,
    devicePixelRatio: 1,
    __SUMI_REALM_MANIFEST_MAP__: {
      'assets/realm/units/vg_unit_ky_binh.webp': 'v2/cafef00d/assets/realm/units/vg_unit_ky_binh.webp',
      'assets/realm/units/vg_unit_bo_binh.webp': '__force_err__/assets/realm/units/vg_unit_bo_binh.webp',
      'assets/realm/buildings/vg_bld_thanh_lv4.webp': 'v2/dead1234/assets/realm/buildings/vg_bld_thanh_lv4.webp',
    },
    location: { origin: 'https://realm.thodong.com', pathname: '/', search: '' },
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame(fn) { appRafCb = fn; return 1; },
    cancelAnimationFrame() { appRafCb = null; },
  };

  try {
    // 1. manifestMap resolved automatically + onError wired BEFORE src catches synchronous error
    assert.ok(resolveActiveManifestMap());
    const manifestThumb = makeSpriteThumb('vg_unit_ky_binh', 'Kỵ Binh', { size: 26 });
    assert.equal(
      manifestThumb.querySelector('img').getAttribute('src'),
      'https://cdn.thodong.com/v2/cafef00d/assets/realm/units/vg_unit_ky_binh.webp',
    );
    const syncFailThumb = makeSpriteThumb('vg_unit_bo_binh', 'Bộ Binh', { size: 26 });
    assert.equal(syncFailThumb.querySelector('img').hidden, true);
    assert.equal(syncFailThumb.classList.contains('is-fallback'), true);
    assert.deepEqual(imgAttrOrder[0], ['addError', 'setSrc']);

    // 2. Citadel compact kicker + mapEngine manifestMap forwarding + Guest Preview march_dispatch leadUnit derivation
    const app = await bootRealmApp({ skipAutoNetwork: true });
    if (appRafCb) { const cb = appRafCb; appRafCb = null; cb(performance.now() + 16); }
    assert.equal(
      canvasSpriteUrls.includes('https://cdn.thodong.com/v2/dead1234/assets/realm/buildings/vg_bld_thanh_lv4.webp'),
      true,
      'app.js must forward window.__SUMI_REALM_MANIFEST_MAP__ to mapEngine',
    );
    const citText = doc.getElementById('panelSlotCitadel').textContent;
    assert.equal(citText.includes('STAGE 3/4 • TRẦN LV.7'), true);
    assert.equal(citText.includes('GIỚI HẠN THÀNH'), false);

    // 2a. Cavalry majority dispatch -> isRiverBoat: false, leadUnit: 'cavalry'
    const baseMarchLen = app.appState.marches.length;
    const marchSlot = doc.getElementById('panelSlotMarch');
    const cavInput = marchSlot.querySelector('[aria-label="Số lượng Kỵ Binh Xung Kích"]');
    const infInput = marchSlot.querySelector('[aria-label="Số lượng Bộ Binh Trường Thương"]');
    assert.ok(cavInput && infInput);
    infInput.value = '10';
    infInput.dispatchEvent({ type: 'change' });
    cavInput.value = '60';
    cavInput.dispatchEvent({ type: 'change' });
    marchSlot.querySelector('[data-action="march-dispatch"]').click();
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(app.appState.marches.length, baseMarchLen + 1);
    const latestCavMarch = app.appState.marches[app.appState.marches.length - 1];
    assert.equal(latestCavMarch.isRiverBoat, false);
    assert.equal(latestCavMarch.leadUnit, 'cavalry');

    // 2b. Wagon logistics dispatch (worker + wagons, 0 combat units -> leadUnit: 'wagon')
    marchSlot.querySelector('[aria-label="Số lượng Kỵ Binh Xung Kích"]').value = '0';
    marchSlot.querySelector('[aria-label="Số lượng Kỵ Binh Xung Kích"]').dispatchEvent({ type: 'change' });
    marchSlot.querySelector('[aria-label="Số lượng Bộ Binh Trường Thương"]').value = '0';
    marchSlot.querySelector('[aria-label="Số lượng Bộ Binh Trường Thương"]').dispatchEvent({ type: 'change' });
    marchSlot.querySelector('[aria-label="Số lượng Trinh Sát & Ám Sát"]').value = '0';
    marchSlot.querySelector('[aria-label="Số lượng Trinh Sát & Ám Sát"]').dispatchEvent({ type: 'change' });
    marchSlot.querySelector('[aria-label="Số lượng Dân Công Khai Khoáng"]').value = '100';
    marchSlot.querySelector('[aria-label="Số lượng Dân Công Khai Khoáng"]').dispatchEvent({ type: 'change' });
    const wagonSlider = marchSlot.querySelector('[aria-label="Số lượng Xe Thồ 0 đến 3"]');
    wagonSlider.value = '2';
    wagonSlider.dispatchEvent({ type: 'input' });
    const wagonBtn = marchSlot.querySelector('[data-action="march-dispatch"]');
    assert.equal(wagonBtn.disabled, false);
    wagonBtn.click();
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(app.appState.marches.length, baseMarchLen + 2);
    const latestWagonMarch = app.appState.marches[app.appState.marches.length - 1];
    assert.equal(latestWagonMarch.isRiverBoat, false);
    assert.equal(latestWagonMarch.leadUnit, 'wagon');

    // 2c. River Boat dispatch -> isRiverBoat: true, leadUnit: 'boat'
    const boatBtn = marchSlot.querySelectorAll('button').find((b) => b.textContent.includes('Linh Chu Đường Thủy'));
    assert.ok(boatBtn);
    boatBtn.click();
    marchSlot.querySelector('[data-action="march-dispatch"]').click();
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(app.appState.marches.length, baseMarchLen + 3);
    const latestBoatMarch = app.appState.marches[app.appState.marches.length - 1];
    assert.equal(latestBoatMarch.isRiverBoat, true);
    assert.equal(latestBoatMarch.leadUnit, 'boat');

    app.destroy();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.Image = prevImg;
  }
});

test('Live Hotfix: authenticated mode locks Fog/Day-Night/4-Seasons to real server clock and clears all Guest Demo placeholders', async () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const doc = createMiniDom();
  const ids = [
    'hexCanvas', 'minimapCanvas', 'teleCoords', 'teleFps', 'teleLod', 'wsStatusPill', 'wsStatusText',
    'seasonStageBadge', 'realmToast', 'tacticalDock', 'toggleDockBtn', 'closeDockBtn',
    'jumpCapital', 'jumpCitadel', 'jumpElf', 'zoomInBtn', 'zoomOutBtn', 'zoomOverviewBtn',
    'fogStateBadge', 'worldClockBadge', 'worldClockHint', 'minimapOverlayLabel', 'legendWaterText',
    'toggleRadarBtn', 'radarBadge', 'toggleNoBaseBtn', 'noBaseBadge',
    'authLoginBtn', 'authLogoutBtn', 'authUserPill', 'authUserLabel',
    'railViewInspector', 'inspBiome', 'inspCoords', 'inspDifficulty', 'inspFogState', 'inspFaction',
    'inspTradeCity', 'inspBaseRule', 'inspSoil', 'inspWater', 'inspBuff', 'inspDebuff',
    'inspRawList', 'inspDemandList', 'inspDistance', 'etaCav', 'etaPet', 'etaScout', 'etaInf', 'etaOther',
    'panelSlotCitadel', 'panelSlotMarch', 'panelSlotTrade', 'panelSlotLabyrinth', 'panelSlotBridge', 'modalSlotPermadeath',
  ];
  for (const id of ids) {
    const tag = id.includes('Canvas') ? 'canvas' : (id === 'authLoginBtn' ? 'a' : (id.includes('Btn') ? 'button' : 'div'));
    const n = doc.createElement(tag);
    n.id = id;
    doc.body.appendChild(n);
  }
  const fogOn = doc.createElement('button');
  fogOn.setAttribute('data-fog', 'on');
  const fogOff = doc.createElement('button');
  fogOff.setAttribute('data-fog', 'off');
  const timeDay = doc.createElement('button');
  timeDay.setAttribute('data-time', 'day');
  const timeNight = doc.createElement('button');
  timeNight.setAttribute('data-time', 'night');
  const sSpring = doc.createElement('button');
  sSpring.setAttribute('data-season', 'spring');
  const sWinter = doc.createElement('button');
  sWinter.setAttribute('data-season', 'winter');
  for (const b of [fogOn, fogOff, timeDay, timeNight, sSpring, sWinter]) doc.body.appendChild(b);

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

  let app = null;
  try {
    app = await bootRealmApp({
      fetchImpl: async (url) => {
        const u = String(url);
        if (u.includes('/api/auth/discord/session')) {
          return new Response(JSON.stringify({
            ok: true,
            configured: true,
            authenticated: true,
            user: { id: '757091869183311872', username: 'Fuyumi' },
          }), { status: 200 });
        }
        if (u.includes('/api/realm/state')) {
          return new Response(JSON.stringify({
            ok: true,
            authenticated: true,
            season: { season_id: 'season_1', seed: 202628, current_stage: 1, starts_at: new Date().toISOString() },
            currentStage: 1,
            worldClock: { timeOfDay: 'day', isNight: false, season: 'spring', hourUtc7: 17, dayInSeason: 1 },
            player: null,
            citadel: null,
            otherCitadels: [],
            facilities: [],
            marches: [],
            newbieShieldRemainingMs: 0,
            economy: { tierId: 'casual', pureTl: 0, nonBridgeableTl: 0, bridgeablePureTl: 0, pvpLootTl: 0, claimedWeekLt: 0, weeklyGrossTl: 0, weeklySpentTl: 0, activitySealPassed: false, weeklyShopPurchases: {} },
          }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });

    // Zero Guest Demo leaks
    assert.equal(app.appState.currentStage, 1);
    assert.equal(app.appState.citadel, null);
    assert.equal(app.appState.otherCitadels.length, 0);
    assert.equal(app.appState.pets.length, 0);
    assert.equal(app.appState.marches.length, 0);
    assert.equal(doc.getElementById('seasonStageBadge').textContent, 'VER 2.8 • STAGE 1/4 • ĐỒNG BỘ LIVE');
    assert.equal(doc.getElementById('panelSlotCitadel').textContent.includes('Chưa Đặt Thành Chính'), true);
    assert.equal(doc.getElementById('panelSlotCitadel').textContent.includes('Thành Chính Lv.3'), false);

    // Uneditable sandbox controls are removed from index.html; Live clock pill displays GMT+7 time & season
    const html = fs.readFileSync('sumi-realm/index.html', 'utf8');
    assert.equal(html.includes('data-fog='), false);
    assert.equal(html.includes('data-time='), false);
    assert.equal(html.includes('data-season='), false);
    assert.equal(html.includes('id="tacticalDock"'), false);
    assert.match(doc.getElementById('worldClockBadge').textContent, /(Ngày|Đêm)\s+\d{2}:\d{2}\s+•\s+(Xuân|Hạ|Thu|Đông)\s+•\s+N\d+/);
  } finally {
    try { app?.destroy?.(); } catch {}
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

test('UX Overhaul: sfxEngine headless safety, full-screen drawer toggle, right-click mini context menu, 1-click founding, and trade city auto-select', async () => {
  const { createSfxEngine } = await import('../../sumi-realm/src/sfxEngine.js');
  const sfx = createSfxEngine();
  assert.equal(sfx.isMuted(), false);
  assert.equal(sfx.toggleMute(), true);
  assert.equal(sfx.isMuted(), true);
  assert.equal(sfx.setMuted(false), false);
  assert.equal(sfx.play('citadel_place'), false); // Headless no-op without AudioContext
  sfx.destroy();

  // Suspended AudioContext.resume() schedules playCue once resumed
  const prevWinSfx = globalThis.window;
  let resumedPlayedFreqs = [];
  class MockAudioContext {
    constructor() {
      this.state = 'suspended';
      this.currentTime = 0;
      this.destination = {};
    }
    resume() {
      this.state = 'running';
      return Promise.resolve();
    }
    createOscillator() {
      return {
        type: 'sine',
        frequency: {
          setValueAtTime(f) { resumedPlayedFreqs.push(f); },
          exponentialRampToValueAtTime() {},
        },
        connect() {},
        start() {},
        stop() {},
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
      };
    }
  }
  globalThis.window = { AudioContext: MockAudioContext };
  try {
    const resumeSfx = createSfxEngine();
    assert.equal(resumeSfx.play('entity_open'), true);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(resumedPlayedFreqs.length >= 2, true, 'Expected resume().then to schedule entity_open tones');
    resumeSfx.destroy();
  } finally {
    globalThis.window = prevWinSfx;
  }

  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const doc = createMiniDom();
  const ids = [
    'hexCanvas', 'minimapCanvas', 'mapStage', 'hexInspector', 'closeDrawerBtn',
    'teleCoords', 'teleFps', 'teleLod', 'wsStatusPill', 'wsStatusText', 'worldClockBadge',
    'seasonStageBadge', 'realmToast', 'foundingBanner', 'sfxToggleBtn', 'sfxToggleLabel',
    'mapEntityPopover', 'entityPopoverThumb', 'entityPopoverEyebrow', 'entityPopoverTitle',
    'entityPopoverBadge', 'entityPopoverSub', 'entityPopoverStats', 'entityPopoverActions',
    'closeEntityPopoverBtn', 'inspEntitySlot', 'cycleHexGridBtn', 'hexGridBadge',
    'jumpCapital', 'jumpCitadel', 'jumpElf', 'zoomInBtn', 'zoomOutBtn', 'zoomOverviewBtn',
    'minimapOverlayLabel', 'legendWaterText', 'toggleRadarBtn', 'radarBadge', 'toggleNoBaseBtn', 'noBaseBadge',
    'authLoginBtn', 'authLogoutBtn', 'authUserPill', 'authUserLabel',
    'railViewInspector', 'inspBiome', 'inspCoords', 'inspDifficulty', 'inspFogState', 'inspFaction',
    'inspTradeCity', 'inspBaseRule', 'inspSoil', 'inspWater', 'inspBuff', 'inspDebuff',
    'inspRawList', 'inspDemandList', 'inspDistance', 'etaCav', 'etaPet', 'etaScout', 'etaInf', 'etaOther',
    'panelSlotCitadel', 'panelSlotMarch', 'panelSlotTrade', 'panelSlotLabyrinth', 'panelSlotBridge', 'modalSlotPermadeath',
  ];
  for (const id of ids) {
    const tag = id.includes('Canvas') ? 'canvas' : (id === 'authLoginBtn' ? 'a' : (id.includes('Btn') ? 'button' : 'div'));
    const n = doc.createElement(tag);
    n.id = id;
    if (id === 'mapStage') n.getBoundingClientRect = () => ({ width: 1200, height: 800, left: 0, top: 0 });
    doc.body.appendChild(n);
  }
  for (const tabKey of ['inspector', 'citadel', 'march', 'trade', 'labyrinth', 'bridge']) {
    const t = doc.createElement('button');
    t.setAttribute('data-rail-tab', tabKey);
    doc.body.appendChild(t);
  }
  for (const quickKey of ['citadel', 'trade', 'labyrinth', 'bridge']) {
    const q = doc.createElement('button');
    q.setAttribute('data-drawer-open', quickKey);
    doc.body.appendChild(q);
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

  let app = null;
  let placedOnServer = false;
  try {
    app = await bootRealmApp({
      fetchImpl: async (url, init) => {
        const u = String(url);
        if (u.includes('/api/auth/discord/session')) {
          return new Response(JSON.stringify({
            ok: true, configured: true, authenticated: true,
            user: { id: '757091869183311872', username: 'fuyumi', global_name: 'Fuyumi' },
          }), { status: 200 });
        }
        if (u.includes('/api/realm/citadel/place') && init?.method === 'POST') {
          placedOnServer = true;
          return new Response(JSON.stringify({ ok: true, citadel_id: 'cit_fuyumi', center_q: 203, center_r: 552, level: 1 }), { status: 200 });
        }
        if (u.includes('/api/realm/state')) {
          return new Response(JSON.stringify({
            ok: true,
            authenticated: true,
            discord: { id: '757091869183311872', username: 'fuyumi', global_name: 'Fuyumi' },
            season: { season_id: 'season_1', seed: 202628, current_stage: 1, starts_at: new Date().toISOString() },
            currentStage: 1,
            worldClock: { timeOfDay: 'night', isNight: true, season: 'spring', hourUtc7: 21, dayInSeason: 1 },
            player: placedOnServer ? { player_id: 'season_1:757091869183311872' } : null,
            citadel: placedOnServer
              ? { citadel_id: 'cit_fuyumi', name: 'Thành Fuyumi', ownerName: 'Fuyumi', center_q: 203, center_r: 552, level: 1, def_power: 300, hp: 1000, max_hp: 1000 }
              : null,
            otherCitadels: [],
            facilities: [],
            marches: [],
            newbieShieldRemainingMs: placedOnServer ? 432_000_000 : 0,
            economy: { tierId: 'casual', pureTl: placedOnServer ? 10000 : 0, nonBridgeableTl: placedOnServer ? 10000 : 0, bridgeablePureTl: 0, pvpLootTl: 0, claimedWeekLt: 0, weeklyGrossTl: 0, weeklySpentTl: 0, activitySealPassed: false, weeklyShopPurchases: {} },
          }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });

    // 1. Drawer defaults closed (100% full-screen map) and Founding Banner is visible when !citadel
    assert.equal(doc.getElementById('hexInspector').classList.contains('is-open'), false);
    assert.equal(doc.getElementById('foundingBanner').hidden, false);

    // 2. Clicking a valid hex pops up 1-click Đặt Thành Chính directly in #mapEntityPopover (zero tab switching!)
    const validTile = getTileData(203, 552);
    globalThis.window.__SUMI_REALM_SHELL__.renderInspector({ ...validTile, trigger: 'click', screenX: 400, screenY: 300 });
    assert.equal(doc.getElementById('mapEntityPopover').hidden, false);
    const quickPlaceBtn = doc.getElementById('entityPopoverActions').querySelector('[data-action="citadel-place-quick"]');
    assert.ok(quickPlaceBtn, 'Expected 1-click Đặt Thành button in map popover');
    quickPlaceBtn.click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(placedOnServer, true);
    assert.equal(doc.getElementById('foundingBanner').hidden, true);
    assert.equal(doc.getElementById('hexInspector').classList.contains('is-open'), true);
    assert.equal(doc.getElementById('panelSlotCitadel').querySelector('[data-action="citadel-place"]'), null);

    // 3. Close drawer cleanly with #closeDrawerBtn
    doc.getElementById('closeDrawerBtn').click();
    assert.equal(doc.getElementById('hexInspector').classList.contains('is-open'), false);

    // 4. Right-clicking ANY empty hex opens anchored mini context menu with EST Time + [Hành Quân] & [Soi Ô]
    const emptyTile = getTileData(180, 560);
    globalThis.window.__SUMI_REALM_SHELL__.renderInspector({ ...emptyTile, hasMine: false, trigger: 'contextmenu', screenX: 520, screenY: 360 });
    assert.equal(doc.getElementById('mapEntityPopover').hidden, false);
    assert.equal(doc.getElementById('mapEntityPopover').classList.contains('is-anchored'), true);
    assert.equal(doc.getElementById('entityPopoverStats').textContent.includes('EST Bộ / Kỵ'), true);
    assert.ok(doc.getElementById('entityPopoverActions').querySelector('[data-action="context-march-here"]'));
    assert.ok(doc.getElementById('entityPopoverActions').querySelector('[data-action="context-inspect-here"]'));

    // 4b. Clicking a Resource Mine hex pops up Mine card with resource title, EST & [Khai Thác]
    const mineTile = { ...getTileData(204, 550), hasMine: true, fog: 2, trigger: 'click', screenX: 430, screenY: 310 };
    globalThis.window.__SUMI_REALM_SHELL__.renderInspector(mineTile);
    assert.equal(doc.getElementById('entityPopoverEyebrow').textContent.includes('MỎ'), true);
    assert.ok(doc.getElementById('entityPopoverActions').querySelector('[data-action="mine-harvest-quick"]'));

    // 4c. Pure Xianxia Labyrinth copy (zero Slime / Tempest / Veldora / Rimuru in rendered panel)
    const labText = doc.getElementById('panelSlotLabyrinth').textContent;
    assert.equal(/Slime|Tempest|Veldora|Rimuru/i.test(labText), false);
    assert.equal(labText.includes('Linh Hoàn Hồi Sinh'), true);

    // 5. Clicking Regional Trade City (Lang Trại Thành, Biome 1) -> [Giao Thương] opens Trade drawer on Biome 1
    const cityTile = getTileData(318, 552);
    globalThis.window.__SUMI_REALM_SHELL__.renderInspector({ ...cityTile, trigger: 'click', screenX: 480, screenY: 320 });
    const tradeBtn = doc.getElementById('entityPopoverActions').querySelector('[data-action="popover-open-trade"]');
    assert.ok(tradeBtn);
    tradeBtn.click();
    assert.equal(doc.getElementById('hexInspector').classList.contains('is-open'), true);
    assert.equal(doc.getElementById('panelSlotTrade').hidden, false);
    assert.equal(doc.getElementById('tradeCitySelect').value, '1');
    assert.ok(doc.getElementById('panelSlotTrade').querySelector('[data-action="goods-refine"]'));
    assert.ok(doc.getElementById('panelSlotTrade').querySelector('[data-action="trade-dispatch"]'));
  } finally {
    try { app?.destroy?.(); } catch {}
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

test('v2.8 Centered Dispatch Modal opens for trade and harvest, validates cargo cap, and submits clean payload', async () => {
  const { mountDispatchModal } = await import('../../sumi-realm/src/panels/dispatchModal.js');
  const prevDoc = globalThis.document;
  const doc = createMiniDom();
  globalThis.document = doc;
  try {
    const backdrop = doc.createElement('div');
    backdrop.id = 'modalSlotDispatch';
    backdrop.hidden = true;
    doc.body.appendChild(backdrop);

    const state = {
      ...createInitialDemoState(),
      authenticated: true,
      hasServerInventory: true,
      armyUnits: { infantry: 20, cavalry: 10, archer: 0, shield: 0, mage: 0, beast_tamer: 0, scout: 5, siege: 0, worker: 20 },
      availableUnits: { infantry: 20, cavalry: 10, archer: 0, shield: 0, mage: 0, beast_tamer: 0, scout: 5, siege: 0, worker: 20 },
      warehouse: { items: { wagon: 1 }, raw: {}, refined: { ref_01_luong_kho: 20 }, wagons: 1, boats: 0 },
    };
    const modal = mountDispatchModal(backdrop, { getState: () => state });
    let submitted = null;

    modal.open({
      missionType: 'trade',
      target: { q: 318, r: 552, biomeId: 1, title: 'Lang Trại Thành' },
      tradeInfo: { biomeId: 1, cityName: 'Lang Trại Thành', refinedItemId: 'ref_01_luong_kho', itemName: 'Lương Khô Quân Nhu', qty: 20, unitPriceTl: 49, totalPureTl: 980, multiplier: 1.45 },
    }, async (payload) => {
      submitted = payload;
      return { ok: true };
    });

    assert.equal(backdrop.hidden, false);
    assert.equal(modal.isOpen(), true);
    const confirmBtn = backdrop.querySelector('[data-action="dispatch-confirm"]');
    assert.ok(confirmBtn);
    assert.equal(confirmBtn.disabled, false);
    confirmBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    assert.ok(submitted);
    assert.equal(submitted.missionType, 'trade');
    assert.equal(submitted.tradeInfo.qty, 20);
    assert.equal(backdrop.hidden, true);
    modal.destroy();
  } finally {
    globalThis.document = prevDoc;
  }
});

test('citadelPanel groups facilities strictly by Stage (1 -> 2 -> 3) with Stage, Category, Search & Sort filters', () => {
  // 1. Pure filterAndGroupFacilities invariants
  const allS1 = filterAndGroupFacilities({ currentStage: 1 });
  assert.deepEqual(allS1.groups.map((g) => g.stage), [1, 2, 3]);
  assert.equal(allS1.groups[0].items.length, 9);
  assert.equal(allS1.groups[0].unlocked, true);
  assert.equal(allS1.groups[1].items.length, 5);
  assert.equal(allS1.groups[1].unlocked, false);
  assert.equal(allS1.groups[2].items.length, 1);
  assert.equal(allS1.groups[2].unlocked, false);

  const unlockedOnly = filterAndGroupFacilities({ stageFilter: 'unlocked', currentStage: 1 });
  assert.deepEqual(unlockedOnly.groups.map((g) => g.stage), [1]);
  assert.equal(unlockedOnly.matchedCount, 9);

  const stage2Only = filterAndGroupFacilities({ stageFilter: '2', currentStage: 1 });
  assert.deepEqual(stage2Only.groups.map((g) => g.stage), [2]);
  assert.equal(stage2Only.matchedCount, 5);
  assert.equal(stage2Only.items.every((f) => f.unlockStage === 2), true);

  const agriOnly = filterAndGroupFacilities({ categoryFilter: 'agri', currentStage: 1 });
  assert.deepEqual(agriOnly.items.map((f) => f.id).sort(), ['ruong_lua', 'trai_gia_suc', 'vuon_linh_qua']);

  const searchDiacriticFree = filterAndGroupFacilities({ searchQuery: 'tinh nhue', currentStage: 1 });
  assert.deepEqual(searchDiacriticFree.items.map((f) => f.id), ['trai_luyen_binh']);

  const sortedDesc = filterAndGroupFacilities({ stageFilter: '1', sortBy: 'cost_desc', currentStage: 1 });
  assert.equal(sortedDesc.items[0].baseCostTl >= sortedDesc.items[sortedDesc.items.length - 1].baseCostTl, true);
  assert.equal(sortedDesc.items[0].id, 'lo_tinh_luyen');

  // 2. Mounted DOM: <optgroup> per Stage + Stage/Cat filter pills + empty reset
  const prevDoc = globalThis.document;
  const doc = createMiniDom();
  globalThis.document = doc;
  try {
    const slot = doc.createElement('div');
    const state = { ...createInitialDemoState(), currentStage: 1 };
    const ctrl = mountCitadelPanel(slot, { state, onAction: () => ({ ok: true }) });

    const selectEl = slot.querySelector('#citadelFacilitySelect');
    assert.ok(selectEl);
    const optgroups = selectEl.querySelectorAll('optgroup');
    assert.equal(optgroups.length, 3, 'Expected 3 distinct <optgroup> sections for Stage 1, 2, 3');
    assert.match(optgroups[0].getAttribute('label'), /Stage 1/);
    assert.match(optgroups[1].getAttribute('label'), /Stage 2/);
    assert.match(optgroups[2].getAttribute('label'), /Stage 3/);

    // Filter to Stage 2 via pill click
    const s2Btn = slot.querySelector('[data-stage-filter="2"]');
    assert.ok(s2Btn);
    s2Btn.click();
    const s2Groups = slot.querySelector('#citadelFacilitySelect').querySelectorAll('optgroup');
    assert.equal(s2Groups.length, 1);
    assert.match(s2Groups[0].getAttribute('label'), /Stage 2/);

    // Combining Stage 2 + Nông & Chăn yields 0 matches -> shows 1-click Đặt Lại Bộ Lọc
    const agriBtn = slot.querySelector('[data-cat-filter="agri"]');
    assert.ok(agriBtn);
    agriBtn.click();
    const resetBtn = slot.querySelector('[data-action="fac-filter-reset"]');
    assert.ok(resetBtn, 'Expected empty-state reset button when no facility matches');
    resetBtn.click();
    assert.equal(slot.querySelector('#citadelFacilitySelect').querySelectorAll('optgroup').length, 3);

    ctrl.destroy();
  } finally {
    globalThis.document = prevDoc;
  }
});
