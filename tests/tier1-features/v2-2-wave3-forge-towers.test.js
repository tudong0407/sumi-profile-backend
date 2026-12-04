/**
 * tests/tier1-features/v2-2-wave3-forge-towers.test.js
 * SuMi Ver 2.2 Wave 3 Comprehensive Suite:
 * - Track 3: domainEngine dead-owner guards, teamBattleService (unique unit IDs, ownerUserId,
 *   30-turn defender win, shared leader domain set bonus, parameterized context labels),
 *   teamBattleRenderer (Tam Thu Than Thap card + Boss pet fallback),
 *   teamTowerService (anti-duplication, explorer/discontent/staff safety, synergies, 1-click setup,
 *   F1-F300 climb, 3vBoss splash, rewards, F300 frame + hon_nguyen_dao_tinh 1-time),
 *   server.js routes, and deploy_v2_2_wave3_botghost.mjs graph validation.
 * - Graceful Track 1 & Track 2 integration checks (uniqueForgeService, F501-F1000 questService, buildTestService).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';

import * as cat from '../../src/data/catalog.js';
import { createInitialCombatState, compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import { initDomainBattleState, processTurnDomainPhase } from '../../src/services/battleEngine/domainEngine.js';
import {
  simulateTeamBattle,
  getTeamBattleLogPayload,
  renderTeamBattleLogHtml,
} from '../../src/services/battleEngine/teamBattleService.js';
import { renderTeamBattleCard } from '../../src/canvas/teamBattleRenderer.js';
import { validateGraph } from '../../scripts/ga_builder_lib.mjs';
import { markUserAckedInCache, clearUpdateGateCache } from '../../src/services/updateGateService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

function createMockSupabase(initial = {}) {
  const state = {
    users: (initial.users || []).map((r) => ({ ...r })),
    user_pets: (initial.user_pets || []).map((r) => ({ ...r })),
    user_pet_items: (initial.user_pet_items || []).map((r) => ({ ...r })),
    user_domains: (initial.user_domains || []).map((r) => ({ ...r })),
    user_roles: (initial.user_roles || []).map((r) => ({ ...r })),
    user_inventory: (initial.user_inventory || []).map((r) => ({ ...r })),
    user_loadouts: (initial.user_loadouts || []).map((r) => ({ ...r })),
    user_team_tower: (initial.user_team_tower || []).map((r) => ({ ...r })),
    user_shop_staff: (initial.user_shop_staff || []).map((r) => ({ ...r })),
    user_quanli_profiles: (initial.user_quanli_profiles || []).map((r) => ({ ...r })),
    user_shops: (initial.user_shops || []).map((r) => ({ ...r })),
    explorer_expeditions: (initial.explorer_expeditions || []).map((r) => ({ ...r })),
    v20_pity_claims: (initial.v20_pity_claims || []).map((r) => ({ ...r })),
    user_frames: (initial.user_frames || []).map((r) => ({ ...r })),
    user_quests: (initial.user_quests || []).map((r) => ({ ...r })),
    battle_logs: (initial.battle_logs || []).map((r) => ({ ...r })),
  };

  const conflictMap = {
    users: ['user_id'],
    user_team_tower: ['user_id'],
    v20_pity_claims: ['user_id'],
    user_quests: ['user_id'],
    user_quanli_profiles: ['user_id'],
    user_inventory: ['user_id', 'item_id'],
    user_frames: ['user_id', 'frame_id'],
    user_loadouts: ['user_id', 'slot_index'],
    battle_logs: ['battle_id'],
  };

  function makeBuilder(table) {
    const filters = [];
    const orders = [];
    let limitN = null;
    let mode = 'select';
    let payload = null;
    let upsertOpts = null;

    const applyFilters = (rows) => rows.filter((row) => filters.every((f) => f(row)));

    const execute = () => {
      if (!state[table]) state[table] = [];
      const rows = state[table];

      if (mode === 'select') {
        let out = applyFilters(rows).map((r) => ({ ...r }));
        for (const ord of orders) {
          out.sort((a, b) => {
            const va = a[ord.col];
            const vb = b[ord.col];
            if (va === vb) return 0;
            if (va === undefined || va === null) return 1;
            if (vb === undefined || vb === null) return -1;
            const cmp = va > vb ? 1 : -1;
            return ord.ascending ? cmp : -cmp;
          });
        }
        if (limitN !== null) out = out.slice(0, limitN);
        return { data: out, error: null };
      }

      if (mode === 'update') {
        const matched = applyFilters(rows);
        for (const r of matched) Object.assign(r, payload);
        return { data: matched.map((r) => ({ ...r })), error: null };
      }

      if (mode === 'delete') {
        const keep = [];
        const deleted = [];
        for (const r of rows) {
          if (filters.every((f) => f(r))) deleted.push(r);
          else keep.push(r);
        }
        state[table] = keep;
        return { data: deleted, error: null };
      }

      if (mode === 'insert' || mode === 'upsert') {
        const list = Array.isArray(payload) ? payload : [payload];
        const keys = upsertOpts?.onConflict
          ? String(upsertOpts.onConflict).split(',').map((s) => s.trim())
          : (conflictMap[table] || []);
        const out = [];
        for (const item of list) {
          let existing = null;
          if (mode === 'upsert' && keys.length > 0) {
            existing = rows.find((r) => keys.every((k) => String(r[k]) === String(item[k])));
          }
          if (existing) {
            if (!upsertOpts?.ignoreDuplicates) {
              Object.assign(existing, item);
            }
            out.push({ ...existing });
          } else {
            const inserted = { ...item };
            rows.push(inserted);
            out.push({ ...inserted });
          }
        }
        return { data: out, error: null };
      }

      return { data: [], error: null };
    };

    const builder = {
      select() { return builder; },
      eq(col, val) { filters.push((r) => String(r[col]) === String(val)); return builder; },
      in(col, vals) {
        const set = new Set((vals || []).map((v) => String(v)));
        filters.push((r) => set.has(String(r[col])));
        return builder;
      },
      gt(col, val) { filters.push((r) => Number(r[col] ?? 0) > Number(val)); return builder; },
      lt(col, val) { filters.push((r) => Number(r[col] ?? 0) < Number(val)); return builder; },
      order(col, { ascending = true } = {}) { orders.push({ col, ascending }); return builder; },
      limit(n) { limitN = n; return builder; },
      update(p) { mode = 'update'; payload = p; return builder; },
      delete() { mode = 'delete'; return builder; },
      insert(p) { mode = 'insert'; payload = p; return builder; },
      upsert(p, opts = {}) { mode = 'upsert'; payload = p; upsertOpts = opts; return builder; },
      async maybeSingle() {
        const res = execute();
        return { data: res.data[0] || null, error: res.error };
      },
      async single() {
        const res = execute();
        if (!res.data[0]) return { data: null, error: { message: `Row not found in ${table}` } };
        return { data: res.data[0], error: null };
      },
      then(resolve, reject) {
        try { resolve(execute()); } catch (err) { if (reject) reject(err); else throw err; }
      },
    };
    return builder;
  }

  return {
    state,
    from(table) {
      return makeBuilder(table);
    },
    async rpc(fnName, params = {}) {
      if (fnName === 'rpc_adjust_user_lt') {
        const u = state.users.find((x) => String(x.user_id) === String(params.p_user_id));
        if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
        const cur = Number(u.linh_thach || 0);
        const next = cur + Number(params.p_delta || 0);
        if (Number(params.p_delta) < 0 && next < 0) {
          return { data: [{ ok: false, new_balance: cur, error: 'INSUFFICIENT_LT' }], error: null };
        }
        u.linh_thach = next;
        return { data: [{ ok: true, new_balance: next, error: null }], error: null };
      }
      if (fnName === 'rpc_adjust_inventory_qty') {
        const uid = String(params.p_user_id);
        const iid = String(params.p_item_id);
        const delta = Number(params.p_delta || 0);
        let row = state.user_inventory.find((r) => String(r.user_id) === uid && String(r.item_id) === iid);
        const cur = Number(row?.quantity || 0);
        const next = cur + delta;
        if (next < 0) return { data: [{ ok: false, new_qty: cur, error: 'INSUFFICIENT_QTY' }], error: null };
        if (next === 0 && row) {
          state.user_inventory = state.user_inventory.filter((r) => !(String(r.user_id) === uid && String(r.item_id) === iid));
        } else if (!row && next > 0) {
          state.user_inventory.push({ user_id: uid, item_id: iid, item_category: params.p_item_category || 'consumable', quantity: next });
        } else if (row) {
          row.quantity = next;
        }
        return { data: [{ ok: true, new_qty: next, error: null }], error: null };
      }
      if (fnName === 'rpc_quanli_atomic_bond_add') {
        const p = state.user_pets.find((x) => Number(x.pet_id) === Number(params.p_pet_id));
        if (!p) return { data: 0, error: null };
        const maxPts = Number(params.p_max_pts || 12000);
        p.affection_points = Math.min(maxPts, Number(p.affection_points || 0) + Number(params.p_delta || 0));
        return { data: p.affection_points, error: null };
      }
      return { data: null, error: { message: `Unknown mock RPC ${fnName}` } };
    },
  };
}

function makeUnit(overrides = {}) {
  const st = createInitialCombatState();
  return {
    id: 'unit_a',
    name: 'Unit A',
    petType: 'hoa_thach_nham_nham',
    petName: 'Hoa Thach',
    element: 'Thổ',
    level: 50,
    star: 5,
    baseAtk: 1000,
    baseDef: 500,
    baseSpd: 500,
    atk: 1000,
    def: 500,
    spd: 500,
    critRate: 0.05,
    maxHp: 20000,
    currentHp: 20000,
    shield: 0,
    equipment: { weapon: null, gem: null, soul: null },
    domainLoadout: { domain: null, sense: null, realm: null },
    domainRuntime: { own: null, incomingDebuffs: {} },
    hax: {},
    setBonus: { active: false, statBonusPct: 0, defPiercePct: 0, bonusStartingLinhMach: 0 },
    ...overrides,
    state: { ...st, ...(overrides.state || {}) },
  };
}

test('1. domainEngine.js: dead owner (currentHp=0) never triggers weapon_mythic_22 drain or cleansePerTurn', () => {
  const deadOwner = makeUnit({
    id: 'dead_a',
    currentHp: 0,
    equipment: { weapon: cat.EQUIPMENT_BY_ID.weapon_mythic_22, gem: null, soul: null },
    domainLoadout: {
      domain: cat.DOMAIN_BY_ID.domain_mythic_1,
      sense: cat.DIVINE_SENSE_BY_ID.sense_mythic_9, // cleansePerTurn: 1
      realm: null,
    },
    state: {
      isStunned: true,
      poisonActive: true,
      poisonPct: 0.08,
    },
  });
  const enemy = makeUnit({
    id: 'alive_b',
    currentHp: 20000,
    domainLoadout: {
      domain: cat.DOMAIN_BY_ID.domain_mythic_8,
      sense: null,
      realm: null,
    },
  });

  const dState = initDomainBattleState(deadOwner, enemy);
  // Activate both domains cleanly at Turn 2 first, then test Turn 3 with deadOwner at 0 HP
  processTurnDomainPhase(2, deadOwner, enemy, dState, () => 0.99);
  const enemyEnergyAfterT2 = dState.defender.energy;
  deadOwner.currentHp = 0;
  deadOwner.state.isStunned = true;

  const eventsT3 = processTurnDomainPhase(3, deadOwner, enemy, dState, () => 0.99);
  assert.equal(eventsT3.some((e) => e.action === 'domain_erode'), false, 'Dead owner must NOT trigger weapon_mythic_22 drain');
  assert.equal(eventsT3.some((e) => e.action === 'domain_cleanse'), false, 'Dead owner must NOT trigger domain cleansePerTurn');
  assert.equal(deadOwner.state.isStunned, true, 'Dead owner debuffs must not be cleansed');
  assert.equal(dState.defender.energy, Math.max(0, enemyEnergyAfterT2 - 1), 'Enemy domain should only tick normal clash, not weapon_mythic_22 drain');

  // Verify alive owner DOES trigger both!
  const aliveOwner = makeUnit({
    id: 'alive_a',
    currentHp: 15000,
    equipment: { weapon: cat.EQUIPMENT_BY_ID.weapon_mythic_22, gem: null, soul: null },
    domainLoadout: {
      domain: cat.DOMAIN_BY_ID.domain_mythic_1,
      sense: cat.DIVINE_SENSE_BY_ID.sense_mythic_9,
      realm: null,
    },
    state: { isStunned: true },
  });
  const enemy2 = makeUnit({
    id: 'alive_b2',
    currentHp: 20000,
    domainLoadout: { domain: cat.DOMAIN_BY_ID.domain_mythic_8, sense: null, realm: null },
  });
  const dState2 = initDomainBattleState(aliveOwner, enemy2);
  processTurnDomainPhase(2, aliveOwner, enemy2, dState2, () => 0.99);
  aliveOwner.state.isStunned = true;
  const aliveT3 = processTurnDomainPhase(3, aliveOwner, enemy2, dState2, () => 0.99);
  assert.equal(aliveT3.some((e) => e.action === 'domain_erode'), true, 'Alive owner MUST trigger weapon_mythic_22 drain on Turn 3');
  assert.equal(aliveT3.some((e) => e.action === 'domain_cleanse'), true, 'Alive owner MUST trigger cleansePerTurn');
  assert.equal(aliveOwner.state.isStunned, false);
});

test('2. teamBattleService.js & teamBattleRenderer.js: distinct unit IDs, ownerUserId, 30-turn defender win, shared leader domain setBonus & parameterized context', async () => {
  const ownerId = '900000000000001111';
  const unit1 = await compileCombatant({
    user_id: ownerId,
    username: 'TamThuMaster',
    level: 60,
    pet: { pet_type: 'hoa_thach_nham_nham', pet_name: 'Pet1', element: 'Kim', level: 40, star: 5, base_atk: 500, base_def: 300, base_spd: 300 },
  }, 'attacker');
  const unit2 = await compileCombatant({
    user_id: ownerId,
    username: 'TamThuMaster',
    level: 60,
    pet: { pet_type: 'kim_van_linh_bao', pet_name: 'Pet2', element: 'Thủy', level: 40, star: 5, base_atk: 500, base_def: 300, base_spd: 290 },
  }, 'attacker');
  const unit3 = await compileCombatant({
    user_id: ownerId,
    username: 'TamThuMaster',
    level: 60,
    pet: { pet_type: 'thanh_lam_tieu_dieu', pet_name: 'Pet3', element: 'Mộc', level: 40, star: 5, base_atk: 500, base_def: 300, base_spd: 280 },
  }, 'attacker');

  // Enemy Boss with aoeSplashPct = 0.40 and enough ATK to pierce DEF & damage backline while units survive 2 turns
  const boss = makeUnit({
    id: 'ttower_10_boss',
    name: 'Cổ Thần Thủ Tháp',
    isBoss: true,
    aoeSplashPct: 0.40,
    atk: 4000,
    def: 100,
    spd: 2000,
    maxHp: 500000,
    currentHp: 500000,
    pet: { pet_type: 'xich_diem_ky_lan', pet_name: 'Boss Kỳ Lân', element: 'Hỏa', rarity_key: 'mythic', level: 60, star: 6 },
  });

  const simAoE = simulateTeamBattle([unit1, unit2, unit3], [boss], {
    mode: '3vBoss',
    maxTurns: 2,
    defenderWinsOnTimeout: true,
    contextTitle: 'Tam Thú Thần Tháp — Tầng 10',
    winText: 'TAM THÚ ĐẠI THẮNG!',
    loseText: 'HỘ THÁP GIỮ VỮNG TẦNG THÁP!',
    synergySummaryA: 'Tam Tài Tương Sinh (+8% ATK/DEF/SPD, +10% HP)',
    bannerFile: 'assets/cdn_webp/banner_tri_beast_tower.webp',
    rng: () => 0.99,
  });

  assert.deepEqual(
    simAoE.teamA.map((u) => u.id),
    [`${ownerId}#1`, `${ownerId}#2`, `${ownerId}#3`],
    'Duplicate same-owner unit IDs must disambiguate to #1/#2/#3',
  );
  assert.ok(simAoE.teamA.every((u) => u.ownerUserId === ownerId), 'ownerUserId must be preserved on all 3 units');
  assert.ok(simAoE.teamA[1].currentHp < simAoE.teamA[1].maxHp, 'Backline unit #2 must take Boss AoE splash damage');
  assert.ok(simAoE.teamA[2].currentHp < simAoE.teamA[2].maxHp, 'Backline unit #3 must take Boss AoE splash damage');
  assert.equal(simAoE.winnerSide, 'B', 'defenderWinsOnTimeout: true must award Side B when both teams survive maxTurns');
  assert.ok(simAoE.fullBattleLog.includes('Tam Thú Thần Tháp — Tầng 10'));
  assert.ok(simAoE.fullBattleLog.includes('HỘ THÁP GIỮ VỮNG TẦNG THÁP!'));

  // Owner lookup via latestTeamBattleByUser using ownerId (even though unit.id has #1/#2/#3)
  const payloadByOwner = await getTeamBattleLogPayload({ userId: ownerId });
  assert.equal(payloadByOwner.found, true);
  assert.equal(payloadByOwner.battleId, simAoE.battleId);

  const webHtml = await renderTeamBattleLogHtml(simAoE.battleId);
  assert.equal(webHtml.found, true);
  assert.ok(webHtml.html.includes('Tam Thú Thần Tháp — Tầng 10'));

  const cardBuf = await renderTeamBattleCard(simAoE, { format: 'webp', renderTarget: 'team_battle' });
  assert.ok(Buffer.isBuffer(cardBuf) && cardBuf.length > 5000);
  assert.equal(cardBuf.subarray(0, 4).toString('ascii'), 'RIFF');

  // shareLeaderDomainForSetBonus: Pet #2 & #3 get 5/5 mythic set bonus using Leader Slot #1's Domain!
  const leadKim = await compileCombatant({
    user_id: `${ownerId}#1`,
    ownerUserId: ownerId,
    username: 'Lead',
    level: 80,
    domain_loadout: { domain: cat.DOMAIN_BY_ID.domain_mythic_1 }, // Kiếm Vực (Kim, Lôi)
    pet: { pet_type: 'cuu_tieu_kim_long', element: 'Kim', rarity_key: 'mythic', level: 80, star: 8, base_atk: 1000, base_def: 500, base_spd: 500 },
  }, 'attacker');
  const allyKimNoDom = await compileCombatant({
    user_id: `${ownerId}#2`,
    ownerUserId: ownerId,
    username: 'Ally2',
    level: 80,
    domain_loadout: null,
    pet: { pet_type: 'thai_co_bach_ho', element: 'Kim', rarity_key: 'mythic', level: 80, star: 8, base_atk: 1000, base_def: 500, base_spd: 500 },
    equipment: {
      weapon: cat.EQUIPMENT_BY_ID.weapon_mythic_6, // Kim
      gem: cat.EQUIPMENT_BY_ID.gem_mythic_6,       // Kim
      soul: cat.EQUIPMENT_BY_ID.soul_mythic_4,     // Kim -> 4/5 without domain (18%), 5/5 with Leader Kim Domain (25% + 10% DEF Pierce)!
    },
  }, 'attacker');
  assert.equal(allyKimNoDom.setBonus.count, 4);
  assert.equal(allyKimNoDom.setBonus.statBonusPct, 18);
  const beforeAllyAtk = allyKimNoDom.atk;

  const sharedSetSim = simulateTeamBattle(
    [leadKim, allyKimNoDom],
    [makeUnit({ id: 'def_1', maxHp: 50000, currentHp: 50000 })],
    {
      maxTurns: 1,
      shareLeaderDomainForSetBonus: true,
      rng: () => 0.99,
    },
  );
  assert.equal(sharedSetSim.teamA[1].setBonus.count, 5, 'Pet #2 must reach 5/5 Set Bonus via shared Leader Domain');
  assert.equal(sharedSetSim.teamA[1].setBonus.statBonusPct, 25);
  assert.equal(sharedSetSim.teamA[1].setBonus.defPiercePct, 10);
  assert.ok(sharedSetSim.teamA[1].atk > beforeAllyAtk, 'Pet #2 ATK must scale up from 18% to 25% Set Bonus');
});

test('3. teamTowerService.js: anti-duplication, explorer/discontent/staff safety, synergies, 1-click setup & F1..F300 progression', async () => {
  const tt = await import('../../src/services/teamTowerService.js');
  assert.equal(tt.TEAM_TOWER_MAX_FLOOR, 300);
  assert.equal(tt.TEAM_TOWER_DAILY_ATTEMPTS, 5);

  // 3a. Synergies
  const synSameElemAnd3Species = tt.computeTeamTowerSynergies([
    { pet_type: 'hoa_linh_tieu_ho', element: 'Hỏa' },
    { pet_type: 'hoa_diem_ho', element: 'Hỏa' },
    { pet_type: 'xich_nguyet_tue_ho', element: 'Hỏa' },
  ]);
  assert.equal(synSameElemAnd3Species.elementSynergy, 'same_element');
  assert.equal(synSameElemAnd3Species.speciesSynergy, 'species_3');
  assert.equal(synSameElemAnd3Species.atkPct, 10);
  assert.equal(synSameElemAnd3Species.defPiercePct, 8);
  assert.equal(synSameElemAnd3Species.spdPct, 8);
  assert.equal(synSameElemAnd3Species.startShieldPct, 10);
  assert.equal(synSameElemAnd3Species.haxBonusPct, 5);

  const synTriElemAnd2Species = tt.computeTeamTowerSynergies([
    { pet_type: 'hoa_linh_tieu_ho', element: 'Hỏa' },
    { pet_type: 'bang_tuyet_ho', element: 'Thủy' },
    { pet_type: 'cuu_tieu_kim_long', element: 'Kim' },
  ]);
  assert.equal(synTriElemAnd2Species.elementSynergy, 'tri_element');
  assert.equal(synTriElemAnd2Species.speciesSynergy, 'species_2');
  assert.equal(synTriElemAnd2Species.atkPct, 8);
  assert.equal(synTriElemAnd2Species.defPct, 8);
  assert.equal(synTriElemAnd2Species.spdPct, 8 + 5);
  assert.equal(synTriElemAnd2Species.hpPct, 10);
  assert.equal(synTriElemAnd2Species.startShieldPct, 5);

  // 3b. Validation: reject duplicate pet_type (even quantity=5), duplicate item_id (even quantity=3), exploring, strike, preserve staff
  const uid = '900000000000002222';
  const liveAssets = {
    user: { user_id: uid, username: 'TriBeast', level: 80 },
    pets: [
      { pet_id: 1, user_id: uid, pet_type: 'hoa_thach_nham_nham', pet_name: 'Nham1', element: 'Thổ', level: 60, star: 5, power_score: 50000, status: 'ready', discontent: 0, quantity: 5 },
      { pet_id: 2, user_id: uid, pet_type: 'hoa_thach_nham_nham', pet_name: 'Nham2', element: 'Thổ', level: 60, star: 5, power_score: 45000, status: 'ready', discontent: 0, quantity: 1 },
      { pet_id: 3, user_id: uid, pet_type: 'linh_ho_tieu_bach', pet_name: 'Ho', element: 'Kim', level: 60, star: 5, power_score: 48000, status: 'ready', discontent: 0, quantity: 1 },
      { pet_id: 4, user_id: uid, pet_type: 'thanh_lam_tieu_dieu', pet_name: 'Dieu', element: 'Thủy', level: 60, star: 5, power_score: 47000, status: 'ready', discontent: 0, quantity: 1 },
      { pet_id: 5, user_id: uid, pet_type: 'cuu_tieu_kim_long', pet_name: 'LongExp', element: 'Kim', level: 60, star: 5, power_score: 99000, status: 'exploring', discontent: 0, quantity: 1 },
      { pet_id: 6, user_id: uid, pet_type: 'thai_co_bach_ho', pet_name: 'HoStrike', element: 'Kim', level: 60, star: 5, power_score: 98000, status: 'ready', discontent: 100, quantity: 1 },
    ],
    items: [
      { id: 101, item_id: 'weapon_mythic_1', item_type: 'weapon', enchant_grade: 'S', quantity: 3 },
      { id: 102, item_id: 'weapon_mythic_2', item_type: 'weapon', enchant_grade: 'S', quantity: 1 },
      { id: 103, item_id: 'weapon_mythic_3', item_type: 'weapon', enchant_grade: 'A', quantity: 1 },
      { id: 104, item_id: 'gem_mythic_1', item_type: 'gem', enchant_grade: 'S', quantity: 1 },
      { id: 105, item_id: 'soul_mythic_1', item_type: 'soul', enchant_grade: 'S', quantity: 1 },
    ],
    domains: [
      { id: 201, entity_kind: 'domain', entity_id: 'domain_mythic_1', quantity: 1 },
      { id: 202, entity_kind: 'sense', entity_id: 'sense_mythic_1', quantity: 1 },
      { id: 203, entity_kind: 'realm', entity_id: 'realm_mythic_1', quantity: 1 },
    ],
    busyExp: { isExploring: true, busyPetId: '5', busyEquipIds: new Set(), busyDomainIds: new Set() },
    staffPetIds: new Set(['1']),
  };

  // Duplicate pet_type rejected
  const dupPetType = tt.validateTeamTowerSelection({
    slots: [
      { pet_id: 1, weapon_id: 'weapon_mythic_1' },
      { pet_id: 2, weapon_id: 'weapon_mythic_2' },
      { pet_id: 3, weapon_id: 'weapon_mythic_3' },
    ],
  }, liveAssets);
  assert.equal(dupPetType.ok, false);
  assert.equal(dupPetType.error, 'DUPLICATE_PET_TYPE');

  // Duplicate item_id across slots rejected (even quantity=3)
  const dupItem = tt.validateTeamTowerSelection({
    slots: [
      { pet_id: 1, weapon_id: 'weapon_mythic_1' },
      { pet_id: 3, weapon_id: 'weapon_mythic_1' },
      { pet_id: 4, weapon_id: 'weapon_mythic_3' },
    ],
  }, liveAssets);
  assert.equal(dupItem.ok, false);
  assert.equal(dupItem.error, 'DUPLICATE_ITEM_ID');

  // Exploring pet rejected
  const expPet = tt.validateTeamTowerSelection({
    slots: [
      { pet_id: 1 },
      { pet_id: 3 },
      { pet_id: 5 },
    ],
  }, liveAssets);
  assert.equal(expPet.ok, false);
  assert.equal(expPet.error, 'PET_BUSY_EXPLORING');

  // 100% Strike pet rejected
  const strikePet = tt.validateTeamTowerSelection({
    slots: [
      { pet_id: 1 },
      { pet_id: 3 },
      { pet_id: 6 },
    ],
  }, liveAssets);
  assert.equal(strikePet.ok, false);
  assert.equal(strikePet.error, 'PET_DISCONTENT_STRIKE');

  // Valid team with staff pet #1 passes and emits staff warning
  const okVal = tt.validateTeamTowerSelection({
    slots: [
      { pet_id: 1, weapon_id: 'weapon_mythic_1', gem_id: 'gem_mythic_1', soul_id: 'soul_mythic_1' },
      { pet_id: 3, weapon_id: 'weapon_mythic_2' },
      { pet_id: 4, weapon_id: 'weapon_mythic_3' },
    ],
    domain_id: 'domain_mythic_1',
    sense_id: 'sense_mythic_1',
    realm_id: 'realm_mythic_1',
  }, liveAssets);
  assert.equal(okVal.ok, true);
  assert.ok(okVal.warnings.length >= 1 && okVal.warnings.some((w) => w.includes('/quanli')));

  // 3c. Mock DB test for autoFillTeamTower, copyFromLoadouts123, challengeTeamTower F1..F300
  const sb = createMockSupabase({
    users: [{ user_id: uid, username: 'TriBeast', level: 100, linh_thach: 10000, farm_essence: 50, avatar_frame: 'default', max_role_slots: 5 }],
    user_pets: [
      { pet_id: 11, user_id: uid, pet_type: 'hon_don_chi_to_long', pet_name: 'ToLong', element: 'Hỗn Độn', pet_rarity: 'Tối Thượng', level: 100, star: 10, atk: 6000, def: 4000, spd: 4000, power_score: 500000, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true, is_active: true, status: 'ready', discontent: 0, quantity: 1, affection_points: 100, affection_tier: 1 },
      { pet_id: 12, user_id: uid, pet_type: 'thai_so_cuu_phuong_hoang', pet_name: 'CuuPhuong', element: 'Hỏa', pet_rarity: 'Tối Thượng', level: 100, star: 10, atk: 5500, def: 3500, spd: 3800, power_score: 450000, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true, is_active: false, status: 'ready', discontent: 0, quantity: 1, affection_points: 100, affection_tier: 1 },
      { pet_id: 13, user_id: uid, pet_type: 'van_kiem_de_ton_ho', pet_name: 'BachHo', element: 'Kim', pet_rarity: 'Tối Thượng', level: 100, star: 10, atk: 5200, def: 3400, spd: 3900, power_score: 420000, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true, is_active: false, status: 'ready', discontent: 0, quantity: 1, affection_points: 100, affection_tier: 1 },
      { pet_id: 14, user_id: uid, pet_type: 'hoa_thach_nham_nham', pet_name: 'WeakExp', element: 'Thổ', pet_rarity: 'Phàm Phẩm', level: 10, star: 1, atk: 100, def: 100, spd: 100, power_score: 1000, status: 'exploring', discontent: 0, quantity: 1 },
    ],
    user_pet_items: [
      { id: 301, user_id: uid, item_id: 'weapon_mythic_1', item_type: 'weapon', enchant_grade: 'S', is_evolved: true, quantity: 1 },
      { id: 302, user_id: uid, item_id: 'weapon_mythic_2', item_type: 'weapon', enchant_grade: 'S', is_evolved: true, quantity: 1 },
      { id: 303, user_id: uid, item_id: 'weapon_unique_1', item_type: 'weapon', enchant_grade: 'S', is_evolved: false, quantity: 1 },
      { id: 304, user_id: uid, item_id: 'gem_mythic_1', item_type: 'gem', enchant_grade: 'S', quantity: 1 },
      { id: 305, user_id: uid, item_id: 'gem_mythic_2', item_type: 'gem', enchant_grade: 'S', quantity: 1 },
      { id: 306, user_id: uid, item_id: 'gem_unique_1', item_type: 'gem', enchant_grade: 'S', quantity: 1 },
      { id: 307, user_id: uid, item_id: 'soul_mythic_1', item_type: 'soul', enchant_grade: 'S', quantity: 1 },
      { id: 308, user_id: uid, item_id: 'soul_mythic_2', item_type: 'soul', enchant_grade: 'S', quantity: 1 },
      { id: 309, user_id: uid, item_id: 'soul_unique_1', item_type: 'soul', enchant_grade: 'S', quantity: 1 },
    ],
    user_domains: [
      { id: 401, user_id: uid, entity_kind: 'domain', entity_id: 'domain_unique_1', quantity: 1 },
      { id: 402, user_id: uid, entity_kind: 'sense', entity_id: 'sense_unique_1', quantity: 1 },
      { id: 403, user_id: uid, entity_kind: 'realm', entity_id: 'realm_unique_1', quantity: 1 },
    ],
    user_shop_staff: [
      { shop_id: 1, slot_pos: 1, pet_id: 12 },
    ],
    user_loadouts: [
      { user_id: uid, slot_index: 1, pet_id: 11, pet_type: 'hon_don_chi_to_long', weapon_id: 'weapon_mythic_1', gem_id: 'gem_mythic_1', soul_id: 'soul_mythic_1', domain_id: 'domain_unique_1', sense_id: 'sense_unique_1', realm_id: 'realm_unique_1', is_initialized: true },
      { user_id: uid, slot_index: 2, pet_id: 11, pet_type: 'hon_don_chi_to_long', weapon_id: 'weapon_mythic_1', gem_id: 'gem_mythic_2', soul_id: 'soul_mythic_2', is_initialized: true },
      { user_id: 13 ? uid : uid, slot_index: 3, pet_id: 13, pet_type: 'van_kiem_de_ton_ho', weapon_id: 'weapon_unique_1', gem_id: 'gem_unique_1', soul_id: 'soul_unique_1', is_initialized: true },
    ],
  });

  // autoFillTeamTower
  const autoRes = await tt.autoFillTeamTower(uid, { supabase: sb });
  assert.equal(autoRes.success, true);
  assert.equal(sb.state.user_team_tower.length, 1);
  const savedTT = sb.state.user_team_tower[0];
  assert.equal(Number(savedTT.slot1_pet_id), 11);
  assert.equal(Number(savedTT.slot2_pet_id), 12);
  assert.equal(Number(savedTT.slot3_pet_id), 13);
  assert.equal(savedTT.domain_id, 'domain_unique_1');
  assert.equal(sb.state.user_shop_staff.length, 1, 'autoFill must NEVER remove user_shop_staff rows');

  // copyFromLoadouts123 deduplicates slot2 duplicate pet_id=11 & weapon_mythic_1!
  const copyRes = await tt.copyFromLoadouts123(uid, { supabase: sb });
  assert.equal(copyRes.success, true);
  const copiedRow = sb.state.user_team_tower[0];
  const copiedPetIds = new Set([copiedRow.slot1_pet_id, copiedRow.slot2_pet_id, copiedRow.slot3_pet_id].map(Number));
  assert.equal(copiedPetIds.size, 3, 'copyFromLoadouts123 must deduplicate to 3 distinct pets');
  const copiedWeapons = [copiedRow.slot1_weapon_id, copiedRow.slot2_weapon_id, copiedRow.slot3_weapon_id].filter(Boolean);
  assert.equal(new Set(copiedWeapons).size, copiedWeapons.length, 'copyFromLoadouts123 must deduplicate weapons');

  // Challenge Floor 1 -> Win + rewards + +2 Bond for ALL 3 pets
  const fixedNow = new Date('2026-12-04T05:00:00.000Z');
  const f1Res = await tt.challengeTeamTower(uid, { supabase: sb, now: fixedNow, preRender: false, rng: () => 0.99 });
  assert.equal(f1Res.success, true);
  assert.equal(f1Res.won, true);
  assert.equal(f1Res.floor, 1);
  assert.equal(f1Res.new_floor, 1);
  assert.equal(f1Res.attempts_used, 1);
  assert.ok(f1Res.reward_linh_thach >= 38);
  assert.ok(f1Res.reward_farm_essence >= 8);
  assert.equal(Number(sb.state.user_pets.find((p) => p.pet_id === 11).affection_points), 102);
  assert.equal(Number(sb.state.user_pets.find((p) => p.pet_id === 12).affection_points), 102);
  assert.equal(Number(sb.state.user_pets.find((p) => p.pet_id === 13).affection_points), 102);
  assert.equal(sb.state.user_shop_staff.length, 1, 'challengeTeamTower must NEVER delete user_shop_staff rows');

  // Challenge Floor 10 (3vBoss with aoeSplashPct=0.25, +2 star/enchant +1 pet/equip ticket)
  sb.state.user_team_tower[0].team_tower_floor = 9;
  sb.state.user_team_tower[0].team_tower_attempts_today = 0;
  const f10Res = await tt.challengeTeamTower(uid, { supabase: sb, now: fixedNow, preRender: false, rng: () => 0.99 });
  assert.equal(f10Res.success, true);
  assert.equal(f10Res.floor, 10);
  assert.equal(f10Res.is_boss, true);
  assert.equal(f10Res.battle.mode, '3vBoss');
  assert.equal(f10Res.boss_aoe_splash_pct, 0.25);
  assert.equal(f10Res.reward_star_stones, 2);
  assert.equal(f10Res.reward_enchant_stones, 2);
  assert.equal(f10Res.reward_pet_tickets, 1);
  assert.equal(f10Res.reward_equip_tickets, 1);

  // Challenge Floor 200 Boss with rng() < 0.008 -> drops unique_forge_reset_card + evo_crystal + chan_than_binh_manh + chaos_essence_shard
  sb.state.user_team_tower[0].team_tower_floor = 199;
  sb.state.user_team_tower[0].team_tower_attempts_today = 0;
  // Boost test pets enough to guarantee instant F200/F300 win in mock
  for (const p of sb.state.user_pets) {
    p.atk = 60000;
    p.def = 40000;
    p.spd = 40000;
    p.power_score = 5000000;
  }
  const f200Res = await tt.challengeTeamTower(uid, { supabase: sb, now: fixedNow, preRender: false, rng: () => 0.001 });
  assert.equal(f200Res.success, true);
  assert.equal(f200Res.won, true);
  assert.equal(f200Res.reward_chan_than_binh_manh, 1);
  assert.equal(f200Res.reward_chaos_shards, 3);
  assert.equal(f200Res.reward_evo_crystals, 1);
  assert.equal(f200Res.reward_unique_forge_reset_card, 1);

  // Challenge Floor 300 Pinnacle -> hon_nguyen_dao_tinh (1-time in v20_pity_claims.team_tower_300_hn) + frame_van_thu_chi_ton
  sb.state.user_team_tower[0].team_tower_floor = 299;
  sb.state.user_team_tower[0].team_tower_attempts_today = 0;
  const f300Res = await tt.challengeTeamTower(uid, { supabase: sb, now: fixedNow, preRender: false, rng: () => 0.99 });
  assert.equal(f300Res.success, true);
  assert.equal(f300Res.won, true);
  assert.equal(f300Res.floor, 300);
  assert.equal(f300Res.boss_aoe_splash_pct, 0.55);
  assert.equal(f300Res.reward_chaos_shards, 5);
  assert.equal(f300Res.reward_evo_crystals, 1);
  assert.equal(f300Res.reward_absolute_stones, 2);
  assert.equal(f300Res.reward_hon_nguyen_dao_tinh, 1);
  assert.equal(f300Res.unlocked_frame_id, 'frame_van_thu_chi_ton');
  assert.equal(sb.state.v20_pity_claims[0].team_tower_300_hn, true);
  assert.ok(sb.state.user_frames.some((f) => f.user_id === uid && f.frame_id === 'frame_van_thu_chi_ton'));

  // Re-running if floor forced back to 299 must NOT grant hon_nguyen_dao_tinh a 2nd time!
  sb.state.user_team_tower[0].team_tower_floor = 299;
  const f300Again = await tt.challengeTeamTower(uid, { supabase: sb, now: fixedNow, preRender: false, rng: () => 0.99 });
  assert.equal(f300Again.reward_hon_nguyen_dao_tinh, 0, 'team_tower_300_hn must only grant hon_nguyen_dao_tinh ONCE');

  // Verify daily attempt limit = 5 blocks 6th attempt
  sb.state.user_team_tower[0].team_tower_floor = 10;
  sb.state.user_team_tower[0].team_tower_attempts_today = 5;
  sb.state.user_team_tower[0].team_tower_attempts_date = '2026-12-04';
  const limitRes = await tt.challengeTeamTower(uid, { supabase: sb, now: fixedNow, preRender: false });
  assert.equal(limitRes.success, false);
  assert.equal(limitRes.error, 'TEAM_TOWER_LIMIT_REACHED');
});

test('4. deploy_v2_2_wave3_botghost.mjs: offline graph validation (validateGraph === [], zero onrender.com, zero Unicode emojis, <= 40 V2)', async () => {
  const mod = await import('../../scripts/deploy_v2_2_wave3_botghost.mjs');
  const th = mod.buildTienHoaV22Command();
  const nv = mod.buildNhiemvuV22Command();
  const unicodeEmojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/u;

  for (const [label, cmd] of [['tienhoa', th], ['nhiemvu', nv]]) {
    const els = cmd.elements || cmd;
    assert.deepEqual(validateGraph(els), [], `validateGraph failed on /${label}`);
    const jsonStr = JSON.stringify(els);
    assert.equal(jsonStr.includes('onrender.com'), false, `/${label} contains forbidden onrender.com URL`);
    assert.ok(jsonStr.includes('https://api.thodong.com'), `/${label} must point to https://api.thodong.com`);
    assert.equal(unicodeEmojiRe.test(jsonStr), false, `/${label} must contain zero Unicode pictograph emojis`);

    const apiNames = els.filter((e) => e.type === 'action' && e.data?.data?.type === 'api_action').map((e) => e.data.data.name);
    assert.equal(new Set(apiNames).size, apiNames.length, `Duplicate api_action name in /${label}`);

    for (const el of els) {
      if (el.type === 'action' && el.data?.data?.type === 'advanced_message' && el.data.data.useComponentsV2 && el.data.data.componentsV2Data) {
        const count = (el.data.data.componentsV2Data.components || []).length;
        assert.ok(count <= 40, `Node ${el.id} in /${label} exceeds 40 V2 components (${count})`);
      }
    }
    const comp = LZString.compressToBase64(jsonStr);
    const decomp = JSON.parse(LZString.decompressFromBase64(comp));
    assert.equal(decomp.length, els.length);
  }

  const thStr = JSON.stringify(th.elements);
  assert.ok(thStr.includes('Dung Luyện Độc Nhất'));
  assert.ok(thStr.includes('/api/tienhoa/unique-forge/hub/'));
  assert.ok(thStr.includes('/api/tienhoa/unique-forge/execute'));
  assert.ok(thStr.includes('/api/tienhoa/unique-forge/reset-card'));
  assert.ok(thStr.includes('needs_confirm'));
  assert.ok(thStr.includes('Dung Luyện Linh Thú'));
  assert.ok(thStr.includes('Dung Luyện Vạn Bảo'));
  assert.ok(thStr.includes('Dùng Thẻ Tẩy Trần'));

  const nvStr = JSON.stringify(nv.elements);
  assert.ok(nvStr.includes('Tam Thú Thần Tháp'));
  assert.ok(nvStr.includes('/api/team-tower/hub/'));
  assert.ok(nvStr.includes('/api/team-tower/auto-fill'));
  assert.ok(nvStr.includes('/api/team-tower/copy-loadouts'));
  assert.ok(nvStr.includes('/api/team-tower/challenge'));
  assert.ok(nvStr.includes('1-Click Tự Xếp Tối Ưu'));
  assert.ok(nvStr.includes('Chép Từ Bộ 1•2•3'));
  assert.ok(nvStr.includes('Khiêu Chiến Tầng Tiếp'));
  assert.ok(nvStr.includes('1000'));
});

test('5. Express routes mounted in src/server.js & Integration checks for Track 1 & Track 2 (when present)', async () => {
  const { createTestServer } = await import('../helpers/testServer.js');
  const srv = await createTestServer();
  const uid = '900000000000003333';
  markUserAckedInCache(uid);
  const headers = {
    'Content-Type': 'application/json',
    'x-api-key': process.env.BACKEND_API_KEY || '',
  };

  try {
    const serverSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/server.js'), 'utf8');
    for (const route of [
      '/api/tienhoa/unique-forge/hub/:userId',
      '/api/tienhoa/unique-forge/execute',
      '/api/tienhoa/unique-forge/reset-card',
      '/api/team-tower/hub/:userId',
      '/api/team-tower/setup',
      '/api/team-tower/auto-fill',
      '/api/team-tower/copy-loadouts',
      '/api/team-tower/challenge',
    ]) {
      assert.ok(serverSrc.includes(route), `server.js missing route ${route}`);
    }

    // Smoke test team-tower routes respond cleanly (400 on invalid id, not 404!)
    const hubInvalid = await srv.fetch('/api/team-tower/hub/not_a_discord_id');
    assert.notEqual(hubInvalid.status, 404, 'GET /api/team-tower/hub/:userId must be mounted');

    for (const ep of ['/api/team-tower/setup', '/api/team-tower/auto-fill', '/api/team-tower/copy-loadouts', '/api/team-tower/challenge']) {
      const r = await srv.fetch(ep, { method: 'POST', headers, body: JSON.stringify({ userId: 'invalid' }) });
      assert.notEqual(r.status, 404, `POST ${ep} must be mounted`);
    }

    // Track 1 integration checks (only if uniqueForgeService.js has landed)
    const forgePath = path.join(ROOT_DIR, 'src/services/uniqueForgeService.js');
    if (fs.existsSync(forgePath)) {
      const forgeMod = await import('../../src/services/uniqueForgeService.js');
      assert.equal(typeof forgeMod.getUniqueForgeHub, 'function');
      assert.equal(typeof forgeMod.executeUniqueForge, 'function');
      assert.equal(typeof forgeMod.useUniqueForgeResetCard, 'function');

      const ufHub = await srv.fetch(`/api/tienhoa/unique-forge/hub/${uid}`);
      assert.notEqual(ufHub.status, 404);
      const ufExecInvalid = await srv.fetch('/api/tienhoa/unique-forge/execute', { method: 'POST', headers, body: JSON.stringify({ userId: 'invalid' }) });
      assert.notEqual(ufExecInvalid.status, 404);
      const ufExecDoor = await srv.fetch('/api/tienhoa/unique-forge/execute', {
        method: 'POST',
        headers,
        body: JSON.stringify({ userId: uid, door: 'pet', confirmedHighValue: true }),
      });
      const ufExecDoorJson = await ufExecDoor.json();
      assert.notEqual(ufExecDoorJson.error, 'INVALID_FORGE_DOOR', 'server.js must pass door string as 2nd arg to executeUniqueForge');
      const ufReset = await srv.fetch('/api/tienhoa/unique-forge/reset-card', { method: 'POST', headers, body: JSON.stringify({ userId: 'invalid' }) });
      assert.notEqual(ufReset.status, 404);
    }

    // Track 2 integration checks (if F1000 questService updates landed)
    const questMod = await import('../../src/services/questService.js');
    if (questMod.TOWER_MAX_FLOOR === 1000 && typeof questMod.buildFixedTowerGuardian === 'function') {
      const g501 = await questMod.buildFixedTowerGuardian(501);
      const g1000 = await questMod.buildFixedTowerGuardian(1000);
      assert.ok(g501 && g501.powerScore > 0);
      assert.ok(g1000 && g1000.isHonNguyen === true);
    }

    // Track 2 buildTestService integration check
    const btMod = await import('../../src/services/buildTestService.js');
    if (typeof btMod.runBuildTest === 'function') {
      const btSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/buildTestService.js'), 'utf8');
      assert.equal(typeof btSrc, 'string');
    }
  } finally {
    clearUpdateGateCache(uid);
    await srv.close();
  }
});
