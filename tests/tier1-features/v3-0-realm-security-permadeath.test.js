/**
 * tests/tier1-features/v3-0-realm-security-permadeath.test.js
 * Regression suite for Ver 3.0 Vạn Giới Chinh Đồ (Realm) critical/high/medium/low fixes:
 * 1. CRITICAL #3: All 15 Ver 3.0 Vampire Huyết Vực Cứu Cực preserved 100% on Pet Permadeath (catalog, service, rollback, gateway, UI).
 * 2. HIGH #7: Strip untrusted `body.buildingLevel` on Citadel facility builds & lock Lv.1 / +1 upgrades.
 * 3. HIGH #8: Enforce Citadel Stage 2/3 facility unlock gates on real PostgreSQL transactions (`realm.seasons`).
 * 4. HIGH #9: Refresh `loadout_snapshot`, `atk`, `def` on Pet Redeploy (`POST /api/realm/pets/deploy`).
 * 5. MEDIUM #17: Validate finite integer `targetQ`/`targetR` within `[0, gridSize)` on Pet Deploy.
 * 6. LOW #21 & #22: Clean stale Day 5+/Tempest/Slime Labyrinth strings & preserve Auto-Convoy items/vehicles/escorts.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';

import {
  V26_PUBLIC_SIGNATURE_RELICS,
  V30_VAMPIRE_SIGNATURE_DOMAINS,
  V30_VAMPIRE_SIG_DOMAIN_BY_ID,
  isSignatureRelicItem,
} from '../../src/data/catalog.js';
import {
  BIOMES_BY_ID,
  BUILDING_BY_ID,
  LABYRINTH_BOSS_PRESETS,
} from '../../src/data/v28RealmCatalog.js';
import { executeRealPetPermadeath } from '../../src/services/realm/realmSiegeAndPetService.js';
import { buildCitadelTileFacility } from '../../src/services/realm/realmCitadelService.js';
import { configureOutpostAutoConvoy } from '../../src/services/realm/realmOutpostService.js';
import { raidTempestLabyrinth } from '../../src/services/realm/realmLabyrinthService.js';
import { mountRealmRoutes } from '../../src/services/realm/realmGatewayMiddleware.js';
import { buildPermadeathChecklist, mountPetPermadeathModal } from '../../sumi-realm/src/panels/petPermadeathModal.js';
import { mountCitadelPanel } from '../../sumi-realm/src/panels/citadelPanel.js';

function createFakeSupabase(seed = {}) {
  const tables = {
    user_pets: (seed.user_pets || []).map((r) => ({ ...r })),
    user_pet_items: (seed.user_pet_items || []).map((r) => ({ ...r })),
    user_domains: (seed.user_domains || []).map((r) => ({ ...r })),
    user_loadouts: (seed.user_loadouts || []).map((r) => ({ ...r })),
    user_pet_phap_tuong: (seed.user_pet_phap_tuong || []).map((r) => ({ ...r })),
    user_team_tower: (seed.user_team_tower || []).map((r) => ({ ...r })),
    user_pet_minigames: (seed.user_pet_minigames || []).map((r) => ({ ...r })),
  };

  function makeBuilder(tableName) {
    let op = 'select';
    let payload = null;
    const filters = [];

    const execute = async () => {
      const rows = tables[tableName] || [];
      const matches = (r) => filters.every(([k, v]) => String(r[k]) === String(v));
      if (op === 'select') {
        return { data: rows.filter(matches).map((r) => ({ ...r })), error: null };
      }
      if (op === 'update') {
        for (const r of rows) {
          if (matches(r)) Object.assign(r, payload);
        }
        return { data: rows.filter(matches).map((r) => ({ ...r })), error: null };
      }
      if (op === 'delete') {
        tables[tableName] = rows.filter((r) => !matches(r));
        return { data: [], error: null };
      }
      if (op === 'insert') {
        const list = Array.isArray(payload) ? payload : [payload];
        for (const item of list) rows.push({ ...item });
        return { data: list, error: null };
      }
      return { data: [], error: null };
    };

    const builder = {
      select() { op = 'select'; return builder; },
      update(p) { op = 'update'; payload = p; return builder; },
      delete() { op = 'delete'; return builder; },
      insert(p) { op = 'insert'; payload = p; return builder; },
      eq(col, val) { filters.push([col, val]); return builder; },
      then(resolve, reject) { return execute().then(resolve, reject); },
    };
    return builder;
  }

  return {
    tables,
    from(tableName) { return makeBuilder(tableName); },
  };
}

function createMiniDom() {
  class MiniElement {
    constructor(tag) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.attributes = new Map();
      this.dataset = {};
      this.children = [];
      this.listeners = new Map();
      this.className = '';
      this.id = '';
      this.textContent = '';
      this.value = '';
      this.checked = false;
      this.disabled = false;
      this.hidden = false;
      this.style = {};
      this.parentNode = null;
    }
    setAttribute(k, v) {
      const key = String(k);
      this.attributes.set(key, String(v));
      if (key === 'id') this.id = String(v);
      if (key === 'class') this.className = String(v);
      if (key.startsWith('data-')) {
        const camel = key.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = String(v);
      }
    }
    getAttribute(k) { return this.attributes.get(String(k)) ?? null; }
    appendChild(child) {
      if (!child) return child;
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      this.children = [];
      for (const n of nodes) {
        if (n && typeof n === 'object') this.appendChild(n);
      }
    }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      this.listeners.set(type, list.filter((f) => f !== fn));
    }
    dispatchEvent(ev) {
      const list = this.listeners.get(ev.type) || [];
      for (const fn of list) fn(ev);
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: this, preventDefault() {}, stopPropagation() {} });
    }
    focus() {}
    closest() { return null; }
    get fullText() {
      return [this.textContent, ...this.children.map((c) => c.fullText || c.textContent || '')]
        .filter(Boolean)
        .join(' ');
    }
    querySelectorAll(selector) {
      const out = [];
      const match = (node) => {
        if (selector.startsWith('#')) return node.id === selector.slice(1);
        if (selector.startsWith('.')) return String(node.className || '').split(/\s+/).includes(selector.slice(1));
        const attrMatch = selector.match(/^\[([^=\]]+)="([^"]*)"\]$/);
        if (attrMatch) return node.getAttribute(attrMatch[1]) === attrMatch[2];
        return node.tagName.toLowerCase() === selector.toLowerCase();
      };
      const walk = (node) => {
        for (const c of node.children) {
          if (match(c)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  }

  const prevDoc = globalThis.document;
  const doc = {
    createElement: (tag) => new MiniElement(tag),
    createTextNode: (txt) => {
      const node = new MiniElement('#text');
      node.textContent = String(txt ?? '');
      return node;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.document = doc;
  return {
    MiniElement,
    restore() {
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
    },
  };
}

test('1. CRITICAL #3: All 15 Vampire Huyết Vực Cứu Cực recognized by isSignatureRelicItem & survive executeRealPetPermadeath (with rollback)', async () => {
  assert.equal(V30_VAMPIRE_SIGNATURE_DOMAINS.length, 15, 'Catalog must expose 15 Vampire signature domains');
  for (const dom of V30_VAMPIRE_SIGNATURE_DOMAINS) {
    const id = dom.domain_id || dom.sense_id || dom.realm_id || dom.id;
    assert.equal(isSignatureRelicItem(id), true, `String ID ${id} must be recognized as Signature Relic`);
    assert.equal(isSignatureRelicItem({ entity_id: id, is_signature: false }), true, `Row object { entity_id: ${id} } must be recognized`);
    assert.equal(Boolean(V30_VAMPIRE_SIG_DOMAIN_BY_ID[id]), true);
  }
  assert.equal(isSignatureRelicItem('dom_regular_fire_1'), false, 'Regular domain must NOT be flagged as signature');
  assert.equal(isSignatureRelicItem({ entity_id: 'dom_unique_1', is_unique: true }), false, 'Non-signature unique domain must NOT be flagged as signature');

  const uid = '757091869183311872';
  const vampSigIds = ['sig_domain_nu_so', 'sig_sense_nu_so', 'sig_realm_nu_so'];
  const regularDomId = 'dom_regular_fire_1';
  const realSigWeaponId = V26_PUBLIC_SIGNATURE_RELICS[0].item_id;

  const fakeSb = createFakeSupabase({
    user_pets: [
      { pet_id: 901, user_id: uid, pet_type: 'huyet_to_nu_so_vampire', is_active: true, is_hon_nguyen: true, quantity: 1, wallet_lt: 0 },
    ],
    user_pet_items: [
      { id: 101, user_id: uid, item_id: 'weapon_chan_than_9', equipped_to_pet: '901', slot: 'weapon', quantity: 1 },
      { id: 102, user_id: uid, item_id: realSigWeaponId, equipped_to_pet: '901', slot: 'gem', quantity: 1 },
    ],
    user_domains: [
      { id: 201, user_id: uid, entity_kind: 'domain', entity_id: vampSigIds[0], is_equipped: true, quantity: 1 },
      { id: 202, user_id: uid, entity_kind: 'sense', entity_id: vampSigIds[1], is_equipped: true, quantity: 1 },
      { id: 203, user_id: uid, entity_kind: 'realm', entity_id: vampSigIds[2], is_equipped: true, quantity: 1 },
      { id: 204, user_id: uid, entity_kind: 'domain', entity_id: regularDomId, is_equipped: true, quantity: 1 },
    ],
    user_loadouts: [
      {
        user_id: uid,
        slot_index: 0,
        pet_id: 901,
        pet_type: 'huyet_to_nu_so_vampire',
        weapon_id: 'weapon_chan_than_9',
        gem_id: realSigWeaponId,
        domain_id: vampSigIds[0],
        sense_id: vampSigIds[1],
        realm_id: vampSigIds[2],
      },
    ],
  });

  const deployRow = {
    season_id: 'season_1',
    pet_id: 901,
    pet_type: 'huyet_to_nu_so_vampire',
    is_active: true,
    pet_wallet_lt: 0,
    cur_q: 300,
    cur_r: 500,
  };

  // First test rollback on realmTx failure -> Vampire domains must roll back to is_equipped: true and regular domain restored!
  await assert.rejects(
    () => executeRealPetPermadeath(uid, deployRow, { killerId: 'enemy_1' }, {
      idempotencyKey: 'perm:vamp:rollback:901',
      withGlobalUserLock: async (_u, fn) => fn(),
      supabase: fakeSb,
      realmTx: {
        markHeroShrine: async () => { throw new Error('SIMULATED_REALM_TX_FAILURE'); },
      },
    }),
    /SIMULATED_REALM_TX_FAILURE/,
  );

  for (const sigId of vampSigIds) {
    const row = fakeSb.tables.user_domains.find((d) => d.entity_id === sigId);
    assert.ok(row, `${sigId} must still exist after rollback`);
    assert.equal(row.is_equipped, true, `${sigId} must roll back to is_equipped=true on failure`);
  }
  assert.ok(fakeSb.tables.user_domains.find((d) => d.entity_id === regularDomId), 'Regular domain must be restored on rollback');

  // Now run successful permadeath -> ALL 3 Vampire Huyết Vực Cứu Cực survive unequipped, while regular domain & weapon are destroyed!
  const res = await executeRealPetPermadeath(uid, deployRow, { killerId: 'enemy_1' }, {
    idempotencyKey: 'perm:vamp:ok:901',
    withGlobalUserLock: async (_u, fn) => fn(),
    supabase: fakeSb,
    realmTx: {
      markHeroShrine: async (payload) => ({ ok: true, ...payload }),
    },
    invalidateInventoryCache: async () => {},
  });

  assert.equal(res.alreadyProcessed, false);
  for (const sigId of vampSigIds) {
    assert.equal(res.preservedSignatureIds.includes(sigId), true, `${sigId} must be in preservedSignatureIds`);
    assert.equal(res.destroyedDomainIds.includes(sigId), false, `${sigId} must NEVER be in destroyedDomainIds`);
    const row = fakeSb.tables.user_domains.find((d) => d.entity_id === sigId);
    assert.ok(row, `${sigId} MUST survive in public.user_domains`);
    assert.equal(row.is_equipped, false, `${sigId} must be cleanly unequipped into inventory`);
    assert.equal(row.quantity, 1, `${sigId} quantity must remain untouched`);
  }
  assert.equal(res.preservedSignatureIds.includes(realSigWeaponId), true);
  assert.deepEqual(res.destroyedDomainIds, [regularDomId], 'Only regular domain must be destroyed');
  assert.deepEqual(res.destroyedItemIds, ['weapon_chan_than_9'], 'Only non-signature weapon must be destroyed');
  assert.equal(fakeSb.tables.user_domains.some((d) => d.entity_id === regularDomId), false, 'Regular domain row must be deleted');
  assert.equal(fakeSb.tables.user_pets.length, 0, 'Dying pet row must be deleted');

  // UI Permadeath checklist & modal must label Vampire Huyết Vực Cứu Cực as AN TOÀN 100% (`pet-gear-chip--safe`)
  const checklist = buildPermadeathChecklist([
    { item_id: 'sig_domain_nu_so', name: 'Huyết Hải Chân Tổ Vực', category: 'domain', is_signature: false },
    { item_id: 'sig_sense_nu_so', name: 'Chân Tổ Huyết Thức', category: 'sense', is_signature_domain: true },
    { item_id: 'dom_regular_fire_1', name: 'Liệt Hỏa Linh Vực', category: 'domain', is_signature: false },
  ]);
  assert.deepEqual(checklist.preservedSafe.map((x) => x.item_id), ['sig_domain_nu_so', 'sig_sense_nu_so']);
  assert.deepEqual(checklist.destroyedAtDeath.map((x) => x.item_id), ['dom_regular_fire_1']);
  assert.equal(checklist.preservedSafe.every((x) => x.is_signature === true && x.is_signature_domain === true && x.tag === 'CỨU CỰC — AN TOÀN'), true);

  const dom = createMiniDom();
  try {
    const backdrop = new dom.MiniElement('div');
    const modal = mountPetPermadeathModal(backdrop);
    modal.open({
      pet_id: 901,
      name: 'Huyết Tổ Nữ Sơ',
      tier: 'Hồn Nguyên',
      wallet_lt: 25000,
      equippedItems: [
        { item_id: 'sig_domain_nu_so', name: 'Huyết Hải Chân Tổ Vực', category: 'domain', is_signature: false },
        { item_id: 'dom_regular_fire_1', name: 'Liệt Hỏa Linh Vực', category: 'domain', is_signature: false },
      ],
    }, () => {});
    const safeChips = backdrop.querySelectorAll('.pet-gear-chip--safe');
    assert.equal(safeChips.length, 1, 'Vampire Huyết Vực must render with pet-gear-chip--safe class');
    assert.match(backdrop.fullText, /AN TOÀN 100%/i);
    assert.match(backdrop.fullText, /Huyết Vực Cứu Cực/i);
    modal.destroy();
  } finally {
    dom.restore();
  }
});

test('2 & 3. HIGH #7 & HIGH #8: Citadel facility strips untrusted buildingLevel (Lv.1 / +1 lock) and enforces Stage 2/3 gates on real PG transactions', async () => {
  const player = { player_id: 'p_sec_1', user_id: 'u_sec_1', season_id: 'season_1', tri_linh: 20_000, pvp_spoils_tl: 0, meta: {} };
  const citadel = {
    citadel_id: 'cit_sec_1',
    player_id: 'p_sec_1',
    user_id: 'u_sec_1',
    season_id: 'season_1',
    center_q: 296,
    center_r: 558,
    level: 3,
  };
  let seasonStageInPg = 1;
  const pgTiles = new Map();

  const pgTx = {
    async query(rawSql, params = []) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (/FROM realm\.citadels WHERE season_id = \$1 AND user_id = \$2/i.test(sql) || /FROM realm\.citadels WHERE user_id = \$1/i.test(sql)) {
        return { rows: [{ ...citadel }] };
      }
      if (/FROM realm\.seasons WHERE season_id = \$1/i.test(sql) || /FROM realm\.seasons WHERE status = 'active'/i.test(sql)) {
        return {
          rows: [{
            season_id: 'season_1',
            current_stage: seasonStageInPg,
            starts_at: new Date().toISOString(),
          }],
        };
      }
      if (/SELECT \* FROM realm\.citadel_tiles WHERE tile_key = \$1/i.test(sql)) {
        const hit = pgTiles.get(String(params[0]));
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/SELECT \* FROM realm\.players WHERE/i.test(sql)) {
        return { rows: [{ ...player }] };
      }
      if (/UPDATE realm\.players SET pvp_spoils_tl/i.test(sql)) {
        player.pvp_spoils_tl -= Number(params[0] || 0);
        player.tri_linh -= Number(params[1] || 0);
        return { rows: [{ tri_linh: player.tri_linh, pvp_spoils_tl: player.pvp_spoils_tl }] };
      }
      if (/INSERT INTO realm\.citadel_tiles/i.test(sql)) {
        const row = {
          tile_key: params[0],
          season_id: params[1],
          citadel_id: params[2],
          q: params[3],
          r: params[4],
          slot_index: params[5],
          facility_type: params[6],
          building_id: params[7],
          building_level: params[8],
          is_core: params[9],
          updated_at: params[10],
        };
        pgTiles.set(String(params[0]), row);
        return { rows: [row] };
      }
      return { rows: [] };
    },
  };

  // HIGH #8: Stage 1 PG season MUST block Stage 2 ('security' / an_ninh) and Stage 3 ('trai_luyen_binh') even when opts has no seasonStage!
  await assert.rejects(
    () => buildCitadelTileFacility(pgTx, 'u_sec_1', 296, 558, 'security', 0, { requireTriLinh: true }),
    (err) => err?.code === 'FACILITY_STAGE_LOCKED',
    'Stage 2 facility MUST be rejected on Stage 1 PG transaction',
  );
  await assert.rejects(
    () => buildCitadelTileFacility(pgTx, 'u_sec_1', 296, 558, 'trai_luyen_binh', 0, { requireTriLinh: true }),
    (err) => err?.code === 'FACILITY_STAGE_LOCKED',
    'Stage 3 facility MUST be rejected on Stage 1 PG transaction',
  );
  assert.equal(player.tri_linh, 20_000, 'Rejected stage-locked build must deduct 0 TL');

  // HIGH #7: Empty slot with untrusted buildingLevel=10 MUST build strictly Lv.1 (650 TL, NOT 6,500 TL Lv.10!)
  const lv1 = await buildCitadelTileFacility(pgTx, 'u_sec_1', 296, 558, 'tuong_thanh', 0, {
    buildingLevel: 10,
    requireTriLinh: true,
  });
  assert.equal(lv1.buildingLevel, 1, 'Empty slot must lock to Lv.1 despite buildingLevel=10');
  assert.equal(lv1.costTl, 650);
  assert.equal(player.tri_linh, 19_350);

  // HIGH #7: Upgrading same building with buildingLevel=10 MUST step strictly Lv.1 -> Lv.2 (1,300 TL)
  const lv2 = await buildCitadelTileFacility(pgTx, 'u_sec_1', 296, 558, 'tuong_thanh', 0, {
    buildingLevel: 10,
    requireTriLinh: true,
  });
  assert.equal(lv2.buildingLevel, 2, 'Upgrade must step strictly to Lv.2');
  assert.equal(lv2.costTl, 1300);

  // HIGH #7: Passing buildingLevel=1 on Lv.2 MUST step to Lv.3 (NEVER downgrade!)
  const lv3 = await buildCitadelTileFacility(pgTx, 'u_sec_1', 296, 558, 'tuong_thanh', 0, {
    buildingLevel: 1,
    requireTriLinh: true,
  });
  assert.equal(lv3.buildingLevel, 3, 'Upgrade must never downgrade to Lv.1');
  assert.equal(lv3.costTl, 1950);

  // HIGH #8: Advancing PG season to Stage 2 unlocks 'security' while still blocking Stage 3 'trai_luyen_binh'
  seasonStageInPg = 2;
  const s2Ok = await buildCitadelTileFacility(pgTx, 'u_sec_1', 296, 558, 'security', 1, { requireTriLinh: true });
  assert.equal(s2Ok.ok, true);
  assert.equal(s2Ok.buildingLevel, 1);
  await assert.rejects(
    () => buildCitadelTileFacility(pgTx, 'u_sec_1', 296, 558, 'trai_luyen_binh', 2, { requireTriLinh: true }),
    (err) => err?.code === 'FACILITY_STAGE_LOCKED',
  );

  // Stage 3 unlocks 'trai_luyen_binh'
  seasonStageInPg = 3;
  const s3Ok = await buildCitadelTileFacility(pgTx, 'u_sec_1', 296, 558, 'trai_luyen_binh', 2, { requireTriLinh: true });
  assert.equal(s3Ok.ok, true);
  assert.equal(s3Ok.buildingLevel, 1);
});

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

test('4 & 5. HIGH #9 & MEDIUM #17 (+ HTTP #7/#8/#22): Pet Redeploy refreshes loadout_snapshot/atk/def, rejects out-of-bounds targetQ/targetR, and HTTP routes enforce security', async () => {
  const secret = 'test_realm_v30_security_secret_key_999';
  const uid = '757091869183311872';

  let seasonStage = 1;
  const petDeployments = new Map();
  const marches = [];
  const citadelTiles = new Map();
  const playerRow = {
    player_id: 'p_http_1',
    season_id: 'season_1',
    user_id: uid,
    tri_linh: 25_000,
    pvp_spoils_tl: 0,
    pet_train_lv: 2,
    meta: {},
  };
  const citadelRow = {
    citadel_id: 'cit_http_1',
    player_id: 'p_http_1',
    season_id: 'season_1',
    user_id: uid,
    center_q: 300,
    center_r: 500,
    level: 3,
  };
  const outpostRow = {
    outpost_id: 'op_http_1',
    season_id: 'season_1',
    player_id: 'p_http_1',
    user_id: uid,
    name: 'Trạm Khoáng Test',
    specialty: 'mining_camp',
    center_q: 320,
    center_r: 500,
    level: 1,
    status: 'active',
    auto_convoy_json: {
      enabled: true,
      intervalHours: 12,
      safetyFloorPct: 30,
      direction: 'to_citadel',
      foodQty: 50,
      waterQty: 25,
      items: { raw_16_khoang_tho_linh_thach: 40 },
      workersCount: 8,
      escortUnits: { cavalry: 12 },
      wagonsCount: 2,
      useLinhChu: true,
    },
  };

  let currentSquad = [
    {
      pet_id: 777,
      pet_type: 'huyet_to_nu_so_vampire',
      name: 'Huyết Tổ Nữ Sơ',
      rarityKey: 'hon_nguyen',
      status: 'idle',
      atk: 410,
      def: 320,
      wallet_lt: 5000,
      equippedItems: [
        { item_id: 'weapon_chan_than_1', name: 'Kiếm Cũ', category: 'weapon', is_signature: false },
      ],
    },
  ];

  const mockClient = {
    release() {},
    async query(rawSql, params = []) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE SAVEPOINT)/i.test(sql)) return { rows: [] };
      if (/FROM realm\.seasons WHERE season_id = \$1/i.test(sql) || /FROM realm\.seasons WHERE status = 'active'/i.test(sql)) {
        return {
          rows: [{
            season_id: 'season_1',
            grid_size: 900,
            current_stage: seasonStage,
            starts_at: new Date().toISOString(),
          }],
        };
      }
      if (/FROM realm\.players WHERE/i.test(sql)) return { rows: [{ ...playerRow }] };
      if (/UPDATE realm\.players SET pvp_spoils_tl/i.test(sql)) {
        playerRow.pvp_spoils_tl -= Number(params[0] || 0);
        playerRow.tri_linh -= Number(params[1] || 0);
        return { rows: [{ tri_linh: playerRow.tri_linh, pvp_spoils_tl: playerRow.pvp_spoils_tl }] };
      }
      if (/FROM realm\.citadels WHERE/i.test(sql)) return { rows: [{ ...citadelRow }] };
      if (/SELECT \* FROM realm\.citadel_tiles WHERE tile_key = \$1/i.test(sql)) {
        const hit = citadelTiles.get(String(params[0]));
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/INSERT INTO realm\.citadel_tiles/i.test(sql)) {
        const row = {
          tile_key: params[0],
          season_id: params[1],
          citadel_id: params[2],
          q: params[3],
          r: params[4],
          slot_index: params[5],
          facility_type: params[6],
          building_id: params[7],
          building_level: params[8],
          is_core: params[9],
          updated_at: params[10],
        };
        citadelTiles.set(String(params[0]), row);
        return { rows: [row] };
      }
      if (/FROM realm\.outposts WHERE outpost_id = \$1/i.test(sql)) {
        return { rows: params[0] === outpostRow.outpost_id ? [outpostRow] : [] };
      }
      if (/UPDATE realm\.outposts SET auto_convoy_json = \$1::jsonb/i.test(sql)) {
        outpostRow.auto_convoy_json = JSON.parse(params[0]);
        return { rows: [outpostRow] };
      }
      if (/INSERT INTO realm\.pet_deployments/i.test(sql)) {
        // Verify ON CONFLICT DO UPDATE explicitly refreshes loadout_snapshot, atk, def!
        assert.match(sql, /atk\s*=\s*EXCLUDED\.atk/i);
        assert.match(sql, /def\s*=\s*EXCLUDED\.def/i);
        assert.match(sql, /loadout_snapshot\s*=\s*EXCLUDED\.loadout_snapshot/i);
        const key = `${params[1]}:${params[4]}`;
        const nextRow = {
          deployment_id: params[0],
          season_id: params[1],
          player_id: params[2],
          user_id: params[3],
          pet_id: params[4],
          pet_type: params[5],
          rarity_key: params[6],
          status: 'active',
          cur_q: params[7],
          cur_r: params[8],
          hp_pct: 100,
          atk: params[9],
          def: params[10],
          loadout_snapshot: JSON.parse(params[11]),
          updated_at: params[12],
        };
        petDeployments.set(key, nextRow);
        return { rows: [nextRow] };
      }
      if (/INSERT INTO realm\.marches/i.test(sql)) {
        marches.push({ march_id: params[0], to_q: params[6], to_r: params[7] });
        return { rows: [] };
      }
      return { rows: [] };
    },
  };
  const mockPool = {
    async connect() { return mockClient; },
    async query(sql, params) { return mockClient.query(sql, params); },
  };

  const app = express();
  app.use(express.json());
  mountRealmRoutes(app, {
    env: {
      NODE_ROLE: 'tuf',
      EDGE_AUTH_SECRET: secret,
    },
    pool: mockPool,
    fetchUserPetsForRealm: async () => currentSquad,
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const post = async (urlPath, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${urlPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...signEdgeHeaders(secret, uid),
      },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  };

  try {
    // HTTP HIGH #8: Stage 1 rejects Stage 2 facility 'an_ninh' on real PG tx
    const s1Locked = await post('/api/realm/citadel/facility', {
      q: 300,
      r: 500,
      slotIndex: 0,
      facilityType: 'an_ninh',
      buildingLevel: 10,
    });
    assert.notEqual(s1Locked.status, 200);
    assert.equal(s1Locked.json.error, 'FACILITY_STAGE_LOCKED');

    // HTTP HIGH #7: POST /api/realm/citadel/facility strips untrusted body.buildingLevel=10 -> Lv.1
    const buildWall = await post('/api/realm/citadel/facility', {
      q: 300,
      r: 500,
      slotIndex: 0,
      facilityType: 'tuong_thanh',
      buildingLevel: 10,
    });
    assert.equal(buildWall.status, 200);
    assert.equal(buildWall.json.buildingLevel, 1, 'HTTP /citadel/facility must strip body.buildingLevel=10 and build Lv.1');

    // Advance to Stage 3 for Pet Deploy & Auto-Convoy
    seasonStage = 3;

    // MEDIUM #17: Reject non-finite, float, negative, and >= gridSize coordinates
    for (const badTarget of [
      { q: -1, r: 500 },
      { q: 900, r: 500 },
      { q: 300, r: 901 },
      { q: 'not-a-num', r: 500 },
      { q: 300.5, r: 500 },
      { q: '', r: 500 },
    ]) {
      const badRes = await post('/api/realm/pets/deploy', {
        petId: 777,
        confirmedPhrase: 'XÁC NHẬN SINH TỬ',
        target: badTarget,
      });
      assert.equal(badRes.status, 400, `Bad target ${JSON.stringify(badTarget)} must return HTTP 400`);
      assert.equal(badRes.json.error, 'INVALID_COORDINATES');
    }
    assert.equal(marches.length, 0, 'Invalid coordinates must NOT insert marches');

    // HIGH #9: Deployment #1 with weapon_chan_than_1 (atk=410, def=320)
    const dep1 = await post('/api/realm/pets/deploy', {
      petId: 777,
      confirmedPhrase: 'XÁC NHẬN SINH TỬ',
      target: { q: 310, r: 500 },
    });
    assert.equal(dep1.status, 200);
    const snap1 = petDeployments.get('season_1:777');
    assert.equal(snap1.atk, 410);
    assert.equal(snap1.def, 320);
    assert.deepEqual(snap1.loadout_snapshot.items.map((i) => i.item_id), ['weapon_chan_than_1']);

    // Player recalls pet, unequips weapon_chan_than_1, equips Vampire sig_domain_nu_so, gains atk/def
    currentSquad = [
      {
        pet_id: 777,
        pet_type: 'huyet_to_nu_so_vampire',
        name: 'Huyết Tổ Nữ Sơ',
        rarityKey: 'hon_nguyen',
        status: 'idle',
        atk: 590,
        def: 470,
        wallet_lt: 7500,
        equippedItems: [
          { item_id: 'sig_domain_nu_so', name: 'Huyết Hải Chân Tổ Vực', category: 'domain', is_signature: true, is_signature_domain: true },
        ],
      },
    ];

    // HIGH #9: Deployment #2 MUST overwrite loadout_snapshot, atk, def with fresh values!
    const dep2 = await post('/api/realm/pets/deploy', {
      petId: 777,
      confirmedPhrase: 'XÁC NHẬN SINH TỬ',
      target: { q: 315, r: 505 },
    });
    assert.equal(dep2.status, 200);
    const snap2 = petDeployments.get('season_1:777');
    assert.equal(snap2.atk, 590, 'Redeploy must refresh atk');
    assert.equal(snap2.def, 470, 'Redeploy must refresh def');
    assert.deepEqual(snap2.loadout_snapshot.items.map((i) => i.item_id), ['sig_domain_nu_so'], 'Redeploy must purge stale Deployment #1 items');
    assert.deepEqual(snap2.loadout_snapshot.domains, ['sig_domain_nu_so'], 'Redeploy must record current domains');

    // LOW #22 HTTP: Saving Auto-Convoy without items/wagonsCount/useLinhChu/escortUnits MUST preserve existing server values!
    const acRes = await post('/api/realm/outpost/auto-convoy', {
      outpostId: 'op_http_1',
      enabled: true,
      intervalHours: 6,
      safetyFloorPct: 35,
      direction: 'to_citadel',
      foodQty: 90,
      waterQty: 45,
      workersCount: 6,
    });
    assert.equal(acRes.status, 200);
    assert.deepEqual(acRes.json.autoConvoy.items, { raw_16_khoang_tho_linh_thach: 40 });
    assert.deepEqual(acRes.json.autoConvoy.escortUnits, { cavalry: 12 });
    assert.equal(acRes.json.autoConvoy.wagonsCount, 2);
    assert.equal(acRes.json.autoConvoy.useLinhChu, true);
    assert.equal(acRes.json.autoConvoy.foodQty, 90);
    assert.equal(acRes.json.autoConvoy.intervalHours, 6);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('6. LOW #21 & #22: Clean Labyrinth Ngày 4+ / Cổ Tháp Mê Cung strings & UI/Service Auto-Convoy preservation', async () => {
  // LOW #21: Zero stale 'Day 5+', 'Tempest', 'Slime' in Labyrinth error & catalog labels
  await assert.rejects(
    () => raidTempestLabyrinth({ labyrinthUnlocked: false }, 'u1', { petIds: [1] }),
    (err) => err?.code === 'STAGE_LOCKED_FOR_LABYRINTH'
      && /Ngày 4\+/.test(err.message)
      && /Cổ Tháp Mê Cung/.test(err.message)
      && !/Day 5\+|Tempest|Slime/i.test(err.message),
  );
  await assert.rejects(
    () => raidTempestLabyrinth({ seasonStage: 1 }, 'u1', { petIds: [1] }),
    (err) => err?.code === 'STAGE_LOCKED_FOR_LABYRINTH'
      && /Ngày 4\+/.test(err.message)
      && !/Tempest|Slime/i.test(err.message),
  );
  assert.equal(/Tempest|Slime/i.test(BIOMES_BY_ID[19].buff), false, 'Biome 19 buff must not contain Slime/Tempest');
  assert.equal(/Tempest|Slime/i.test(BUILDING_BY_ID.bld_15_cong_me_cung.name + BUILDING_BY_ID.bld_15_cong_me_cung.sub), false);
  assert.equal(/Tempest|Slime/i.test(BUILDING_BY_ID.bld_16_vong_tay_hoi_sinh.sub), false);
  for (const preset of LABYRINTH_BOSS_PRESETS) {
    assert.equal(/Tempest|Slime/i.test(preset.name), false, `Preset name ${preset.name} must not contain Tempest/Slime`);
  }

  // LOW #22 Service: configureOutpostAutoConvoy preserves omitted items/wagonsCount/useLinhChu/escortUnits
  const mockOutpost = {
    outpost_id: 'op_save_1',
    user_id: 'u_ac_1',
    season_id: 'season_1',
    status: 'active',
    auto_convoy_json: {
      enabled: true,
      intervalHours: 12,
      safetyFloorPct: 25,
      direction: 'to_citadel',
      foodQty: 40,
      waterQty: 20,
      items: { raw_11_quang_sat_dong: 30 },
      workersCount: 5,
      escortUnits: { infantry: 20 },
      wagonsCount: 3,
      useLinhChu: true,
    },
  };
  const saved = await configureOutpostAutoConvoy(
    { outposts: [mockOutpost], season: { season_id: 'season_1', current_stage: 2 } },
    'u_ac_1',
    'op_save_1',
    { enabled: true, intervalHours: 24, safetyFloorPct: 30, direction: 'to_citadel', foodQty: 80, waterQty: 40, workersCount: 7 },
    { seasonStage: 2 },
  );
  assert.deepEqual(saved.autoConvoy.items, { raw_11_quang_sat_dong: 30 });
  assert.deepEqual(saved.autoConvoy.escortUnits, { infantry: 20 });
  assert.equal(saved.autoConvoy.wagonsCount, 3);
  assert.equal(saved.autoConvoy.useLinhChu, true);

  // LOW #22 UI: citadelPanel.js save forwards preserved items/escortUnits/wagonsCount/useLinhChu
  const dom = createMiniDom();
  try {
    const slot = new dom.MiniElement('div');
    const actions = [];
    const panel = mountCitadelPanel(slot, {
      onAction: async (type, payload) => {
        actions.push({ type, payload });
        return { ok: true, message: 'OK' };
      },
    });
    panel.update({
      authenticated: true,
      currentStage: 2,
      citadel: { citadel_id: 'cit_1', name: 'Thành Chính', center_q: 300, center_r: 500, level: 3, food_tons: 500, water_tons: 400 },
      maxOutposts: 2,
      outposts: [
        {
          outpost_id: 'op_ui_1',
          name: 'Trạm Khoáng UI',
          specialty: 'mining_camp',
          center_q: 320,
          center_r: 500,
          level: 1,
          status: 'active',
          food_stock: 200,
          water_stock: 150,
          autoConvoy: {
            enabled: true,
            intervalHours: 12,
            safetyFloorPct: 25,
            direction: 'to_citadel',
            foodQty: 60,
            waterQty: 30,
            workersCount: 5,
            items: { raw_16_khoang_tho_linh_thach: 18 },
            escortUnits: { cavalry: 10 },
            wagonsCount: 2,
            useLinhChu: true,
          },
        },
      ],
    });
    // Switch to Outposts sub-tab
    const outpostsTabBtn = slot.querySelector('[data-citadel-view="outposts"]');
    assert.ok(outpostsTabBtn, 'Outposts sub-tab button must exist');
    outpostsTabBtn.click();

    const saveBtn = slot.querySelector('[data-action="outpost-auto-convoy"]');
    assert.ok(saveBtn && !saveBtn.disabled, 'Save Auto-Convoy button must be clickable');
    saveBtn.click();
    await Promise.resolve();

    const acAction = actions.find((a) => a.type === 'outpost_auto_convoy');
    assert.ok(acAction, 'UI save must dispatch outpost_auto_convoy');
    assert.deepEqual(acAction.payload.items, { raw_16_khoang_tho_linh_thach: 18 }, 'UI must preserve items');
    assert.deepEqual(acAction.payload.escortUnits, { cavalry: 10 }, 'UI must preserve escortUnits');
    assert.equal(acAction.payload.wagonsCount, 2, 'UI must preserve wagonsCount');
    assert.equal(acAction.payload.useLinhChu, true, 'UI must preserve useLinhChu');
    panel.destroy();
  } finally {
    dom.restore();
  }
});

test('7. #148 CRITICAL #1: Deferred post-commit Pet Permadeath NEVER runs inside PG FOR UPDATE tx and causes 0 partial commit on PG rollback', async () => {
  const secret = 'test_realm_v30_deadlock_secret_key_777';
  const uid = '757091869183311872';
  const nowMs = Date.UTC(2026, 11, 17, 12, 0, 0);
  const pastIso = new Date(nowMs - 60_000).toISOString();

  let inPgTx = false;
  let forceCommitFailure = true;
  let publicDeleteCalls = 0;
  let sawPgTxDuringPermadeath = false;
  let deployStatus = 'active';
  let marchStatus = 'marching';
  let marchCargo = {
    petDeployment: {
      deploymentId: 'dep_s1_910',
      petId: 910,
      petName: 'Huyết Tổ Test',
      rarityKey: 'hon_nguyen',
      forceLethalTest: true,
    },
  };
  let playerMeta = {};

  const mockClient = {
    release() {},
    async query(rawSql, params = []) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (/^BEGIN\b/i.test(sql)) { inPgTx = true; return { rows: [] }; }
      if (/^COMMIT\b/i.test(sql)) {
        if (forceCommitFailure) {
          inPgTx = false;
          throw new Error('SIMULATED_PG_COMMIT_FAIL');
        }
        inPgTx = false;
        return { rows: [] };
      }
      if (/^ROLLBACK\b/i.test(sql)) {
        inPgTx = false;
        // Revert uncommitted Realm mutations on rollback
        if (forceCommitFailure) {
          deployStatus = 'active';
          marchStatus = 'marching';
        }
        return { rows: [] };
      }
      if (/^(SAVEPOINT|RELEASE SAVEPOINT)/i.test(sql)) return { rows: [] };
      if (/FROM realm\.seasons/i.test(sql)) {
        return {
          rows: [{
            season_id: 'season_1',
            name: 'Mùa 1',
            seed: 20261214,
            grid_size: 900,
            capital_q: 450,
            capital_r: 450,
            capital_radius: 10,
            no_base_half: 125,
            current_stage: 3,
            status: 'active',
            starts_at: new Date(nowMs - 8 * 86_400_000).toISOString(),
            config_json: {},
          }],
        };
      }
      if (/FROM realm\.players WHERE/i.test(sql)) {
        return {
          rows: [{
            player_id: 'p_dl_1',
            season_id: 'season_1',
            user_id: uid,
            tri_linh: 5000,
            pvp_spoils_tl: 0,
            pet_train_lv: 0,
            meta: playerMeta,
          }],
        };
      }
      if (/UPDATE realm\.players SET/i.test(sql)) {
        if (/SET meta = \$1::jsonb/i.test(sql)) {
          playerMeta = JSON.parse(params[0]);
        } else if (params[2]) {
          playerMeta = JSON.parse(params[2]);
        }
        return { rows: [] };
      }
      if (/FROM realm\.citadels WHERE/i.test(sql)) {
        return {
          rows: [{
            citadel_id: 'cit_dl_1',
            player_id: 'p_dl_1',
            season_id: 'season_1',
            user_id: uid,
            name: 'Thành Test',
            center_q: 300,
            center_r: 500,
            level: 3,
            food_stock: 500,
            water_stock: 500,
            buildings_json: {},
            inventory_json: {},
          }],
        };
      }
      if (/FROM realm\.marches/i.test(sql)) {
        if (marchStatus !== 'marching') return { rows: [] };
        return {
          rows: [{
            march_id: 'm_pet_910',
            season_id: 'season_1',
            player_id: 'p_dl_1',
            citadel_id: 'cit_dl_1',
            mission_type: 'pet_skirmish',
            status: marchStatus,
            from_q: 300,
            from_r: 500,
            to_q: 310,
            to_r: 500,
            cur_q: 300,
            cur_r: 500,
            units_json: { totalUnits: 1, units: {} },
            cargo_json: marchCargo,
            started_at: new Date(nowMs - 300_000).toISOString(),
            eta_at: pastIso,
          }],
        };
      }
      if (/UPDATE realm\.marches SET/i.test(sql)) {
        if (/SET status = 'arrived'/i.test(sql)) {
          marchStatus = 'arrived';
          marchCargo = JSON.parse(params[2]);
        } else if (/SET cargo_json = \$1::jsonb/i.test(sql)) {
          marchCargo = JSON.parse(params[0]);
        }
        return { rows: [] };
      }
      if (/SELECT \* FROM realm\.pet_deployments WHERE deployment_id = \$1/i.test(sql)) {
        return {
          rows: [{
            deployment_id: 'dep_s1_910',
            season_id: 'season_1',
            player_id: 'p_dl_1',
            user_id: uid,
            pet_id: 910,
            pet_type: 'huyet_to_nu_so_vampire',
            status: deployStatus,
            cur_q: 300,
            cur_r: 500,
            hp_pct: 100,
            atk: 200,
            def: 200,
          }],
        };
      }
      if (/UPDATE realm\.pet_deployments SET status = 'dead'/i.test(sql)) {
        if (deployStatus === 'dead') return { rows: [] };
        deployStatus = 'dead';
        return { rows: [{ pet_id: 910 }] };
      }
      return { rows: [] };
    },
  };
  const mockPool = {
    async connect() { return mockClient; },
    async query(sql, params) { return mockClient.query(sql, params); },
  };

  const publicDbAdapter = {
    async fetchPetContext() {
      if (inPgTx) sawPgTxDuringPermadeath = true;
      return {
        livePetRow: { pet_id: 910, pet_type: 'huyet_to_nu_so_vampire', is_active: true, quantity: 1, wallet_lt: 12000 },
        allPets: [{ pet_id: 910, pet_type: 'huyet_to_nu_so_vampire', is_active: true, quantity: 1, wallet_lt: 12000 }],
        hasSurvivingSameSpecies: false,
        hasSurvivingActivePet: false,
        survivingActivePetTypes: new Set(),
        userLoadouts: [],
        phapTuongRows: [],
      };
    },
    async fetchEquippedItems() {
      if (inPgTx) sawPgTxDuringPermadeath = true;
      return [{ id: 1, item_id: 'weapon_chan_than_9', is_signature: false, quantity: 1 }];
    },
    async fetchEquippedDomains() {
      if (inPgTx) sawPgTxDuringPermadeath = true;
      return [{ id: 2, entity_kind: 'domain', entity_id: 'sig_domain_nu_so', is_equipped: true, quantity: 1 }];
    },
    async returnSignatureDomainToInv() {
      if (inPgTx) sawPgTxDuringPermadeath = true;
    },
    async deleteOrReleaseItemRow() {
      if (inPgTx) sawPgTxDuringPermadeath = true;
    },
    async deletePetRow() {
      if (inPgTx) sawPgTxDuringPermadeath = true;
      publicDeleteCalls += 1;
    },
    async refundPetWalletLt() {
      if (inPgTx) sawPgTxDuringPermadeath = true;
    },
  };

  const app = express();
  app.use(express.json());
  mountRealmRoutes(app, {
    env: { NODE_ROLE: 'tuf', EDGE_AUTH_SECRET: secret },
    pool: mockPool,
    getNowMs: () => nowMs,
    publicDbAdapter,
    fetchUserPetsForRealm: async () => [],
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const getState = async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/realm/state`, {
      headers: signEdgeHeaders(secret, uid),
    });
    return { status: res.status, json: await res.json() };
  };

  try {
    // 1) When PG COMMIT fails/rolls back -> Discord publicDbAdapter MUST NOT execute (0 partial commit!)
    await getState();
    assert.equal(publicDeleteCalls, 0, 'Rolled-back PG tx must NEVER trigger Discord pet deletion');
    assert.equal(deployStatus, 'active', 'Realm deployment stayed active after rollback');

    // 2) When PG COMMIT succeeds -> deferred permadeath runs strictly OUTSIDE PG tx (inPgTx === false -> 0 AB-BA deadlock!)
    forceCommitFailure = false;
    const stOk = await getState();
    assert.equal(stOk.status, 200);
    assert.equal(publicDeleteCalls, 1, 'Committed PG permadeath must finalize Discord pet deletion exactly once');
    assert.equal(sawPgTxDuringPermadeath, false, 'executeRealPetPermadeath MUST NEVER run while holding PG FOR UPDATE locks');
    assert.equal(deployStatus, 'dead');
    assert.deepEqual(marchCargo.petPermadeath?.preservedSignatureIds, ['sig_domain_nu_so']);
    assert.deepEqual(marchCargo.petPermadeath?.destroyedItemIds, ['weapon_chan_than_9']);
    assert.equal(marchCargo.petPermadeath?.refundedWalletLt, 12000);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('8. #148 HIGH #6: fetchUserPetsForRealmDefault & POST /api/realm/pets/deploy enforce explorer_expeditions, pet.status (exploring/injured), and /thutrieu locks', async () => {
  const secret = 'test_realm_v30_busy_guards_secret_888';
  const uid = '757091869183311872';

  const mockClient = {
    release() {},
    async query(rawSql) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE SAVEPOINT)/i.test(sql)) return { rows: [] };
      if (/FROM realm\.seasons/i.test(sql)) {
        return { rows: [{ season_id: 'season_1', grid_size: 900, current_stage: 3, starts_at: new Date().toISOString() }] };
      }
      if (/FROM realm\.players WHERE/i.test(sql)) {
        return { rows: [{ player_id: 'p_bg_1', season_id: 'season_1', user_id: uid, tri_linh: 5000, pet_train_lv: 0, meta: {} }] };
      }
      if (/FROM realm\.citadels WHERE/i.test(sql)) {
        return { rows: [{ citadel_id: 'cit_bg_1', player_id: 'p_bg_1', season_id: 'season_1', user_id: uid, center_q: 300, center_r: 500, level: 3 }] };
      }
      if (/FROM public\.user_pets/i.test(sql)) {
        return {
          rows: [
            { pet_id: 101, pet_type: 'bach_trach_unique', pet_name: 'ExpActive', pet_rarity: 'Thần Thoại', is_unique: true, status: 'ready', level: 100 },
            { pet_id: 102, pet_type: 'bach_trach_unique', pet_name: 'StatusExp', pet_rarity: 'Thần Thoại', is_unique: true, status: 'exploring', level: 100 },
            { pet_id: 103, pet_type: 'bach_trach_unique', pet_name: 'StatusInj', pet_rarity: 'Thần Thoại', is_unique: true, status: 'injured', level: 100 },
            { pet_id: 104, pet_type: 'bach_trach_unique', pet_name: 'LockedTT', pet_rarity: 'Thần Thoại', is_unique: true, status: 'ready', level: 100 },
          ],
        };
      }
      if (/FROM public\.explorer_expeditions/i.test(sql)) {
        return { rows: [{ pet_id: 101 }] };
      }
      if (/FROM public\.user_pet_minigames/i.test(sql)) {
        return { rows: [{ active_mode: 'wave', locked_pet_id: 104, active_run_json: { locked_pet_id: 104 } }] };
      }
      return { rows: [] };
    },
  };
  const mockPool = {
    async connect() { return mockClient; },
    async query(sql, params) { return mockClient.query(sql, params); },
  };

  const app = express();
  app.use(express.json());
  mountRealmRoutes(app, {
    env: { NODE_ROLE: 'tuf', EDGE_AUTH_SECRET: secret },
    pool: mockPool,
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const postDeploy = async (petId) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/realm/pets/deploy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...signEdgeHeaders(secret, uid) },
      body: JSON.stringify({ petId, confirmedPhrase: 'XÁC NHẬN SINH TỬ', target: { q: 310, r: 500 } }),
    });
    return { status: res.status, json: await res.json() };
  };

  try {
    const r101 = await postDeploy(101);
    assert.equal(r101.status >= 400 && r101.status < 500, true);
    assert.equal(r101.json.error, 'PET_BUSY_IN_EXPLORER', 'Pet in explorer_expeditions must be blocked');

    const r102 = await postDeploy(102);
    assert.equal(r102.status >= 400 && r102.status < 500, true);
    assert.equal(r102.json.error, 'PET_BUSY_IN_EXPLORER', 'Pet with status=exploring must be blocked');

    const r103 = await postDeploy(103);
    assert.equal(r103.status >= 400 && r103.status < 500, true);
    assert.equal(r103.json.error, 'PET_INJURED', 'Pet with status=injured must be blocked');

    const r104 = await postDeploy(104);
    assert.equal(r104.status >= 400 && r104.status < 500, true);
    assert.equal(r104.json.error, 'PET_BUSY_IN_THUTRIEU', 'Pet locked in /thutrieu must be blocked');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('9. #148 MEDIUM #29: Permadeath cleans dangling user_team_tower & user_pet_minigames and promotes fallback active pet (with rollback)', async () => {
  const uid = '757091869183311872';
  const fakeSb = createFakeSupabase({
    user_pets: [
      { pet_id: 801, user_id: uid, pet_type: 'bach_trach_unique', is_active: true, is_unique: true, level: 100, star: 10, quantity: 1, wallet_lt: 0 },
      { pet_id: 802, user_id: uid, pet_type: 'hoa_thach_nham_nham', is_active: false, is_hon_nguyen: false, level: 50, star: 5, quantity: 1, wallet_lt: 0 },
      { pet_id: 803, user_id: uid, pet_type: 'huyet_to_nu_so_vampire', is_active: false, is_hon_nguyen: true, level: 100, star: 10, quantity: 1, wallet_lt: 0 },
    ],
    user_pet_items: [
      { id: 301, user_id: uid, item_id: 'weapon_chan_than_9', equipped_to_pet: '801', slot: 'weapon', quantity: 1 },
    ],
    user_domains: [
      { id: 401, user_id: uid, entity_kind: 'domain', entity_id: 'dom_regular_1', is_equipped: true, quantity: 1 },
    ],
    user_team_tower: [
      {
        user_id: uid,
        slot1_pet_id: 801,
        slot1_weapon_id: 'weapon_chan_than_9',
        slot2_pet_id: 803,
        domain_id: 'dom_regular_1',
        updated_at: '2026-12-17T00:00:00.000Z',
      },
    ],
    user_pet_minigames: [
      {
        user_id: uid,
        active_mode: 'wave',
        locked_pet_id: 801,
        active_run_json: { locked_pet_id: 801, wave: 4 },
        updated_at: '2026-12-17T00:00:00.000Z',
      },
    ],
  });

  const deployRow = { season_id: 'season_1', pet_id: 801, pet_type: 'bach_trach_unique', is_active: true, cur_q: 300, cur_r: 500 };

  // Rollback check: failing realmTx restores user_team_tower, user_pet_minigames, AND demotes fallback pet 803 back to is_active=false!
  await assert.rejects(
    () => executeRealPetPermadeath(uid, deployRow, {}, {
      idempotencyKey: 'perm:cleanup:rb:801',
      withGlobalUserLock: async (_u, fn) => fn(),
      supabase: fakeSb,
      realmTx: { markHeroShrine: async () => { throw new Error('ROLLBACK_CLEANUP_TEST'); } },
    }),
    /ROLLBACK_CLEANUP_TEST/,
  );
  assert.equal(fakeSb.tables.user_team_tower[0].slot1_pet_id, 801);
  assert.equal(fakeSb.tables.user_team_tower[0].slot1_weapon_id, 'weapon_chan_than_9');
  assert.equal(fakeSb.tables.user_team_tower[0].domain_id, 'dom_regular_1');
  assert.equal(fakeSb.tables.user_pet_minigames[0].locked_pet_id, 801);
  assert.equal(fakeSb.tables.user_pet_minigames[0].active_mode, 'wave');
  assert.equal(fakeSb.tables.user_pets.find((p) => p.pet_id === 803).is_active, false);

  // Success check: cleans dangling tower/minigames & promotes highest-tier surviving pet 803 to active!
  const res = await executeRealPetPermadeath(uid, deployRow, {}, {
    idempotencyKey: 'perm:cleanup:ok:801',
    withGlobalUserLock: async (_u, fn) => fn(),
    supabase: fakeSb,
    realmTx: { markHeroShrine: async () => ({ ok: true }) },
    invalidateInventoryCache: async () => {},
  });
  assert.equal(res.promotedFallbackPetId, 803, 'Highest-tier surviving pet 803 must become new active pet');
  assert.equal(fakeSb.tables.user_pets.find((p) => p.pet_id === 803).is_active, true);
  assert.equal(fakeSb.tables.user_pets.find((p) => p.pet_id === 802).is_active, false);
  assert.equal(fakeSb.tables.user_team_tower[0].slot1_pet_id, null);
  assert.equal(fakeSb.tables.user_team_tower[0].slot1_weapon_id, null);
  assert.equal(fakeSb.tables.user_team_tower[0].slot2_pet_id, 803, 'Unrelated surviving tower slot must remain intact');
  assert.equal(fakeSb.tables.user_team_tower[0].domain_id, null);
  assert.equal(fakeSb.tables.user_pet_minigames[0].active_mode, null);
  assert.equal(fakeSb.tables.user_pet_minigames[0].locked_pet_id, null);
  assert.equal(fakeSb.tables.user_pet_minigames[0].active_run_json, null);
});
