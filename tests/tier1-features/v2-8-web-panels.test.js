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
        if (typeof n === 'string') {
          this._textContent += n;
        } else if (n) {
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
  assert.match(html, /<script\s+type="module"\s+src="\.\/src\/app\.js"><\/script>/);
  for (const slotId of [
    'panelSlotCitadel',
    'panelSlotMarch',
    'panelSlotTrade',
    'panelSlotLabyrinth',
    'panelSlotBridge',
    'modalSlotPermadeath',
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
