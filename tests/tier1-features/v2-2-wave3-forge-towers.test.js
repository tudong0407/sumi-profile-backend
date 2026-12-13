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
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';

import * as cat from '../../src/data/catalog.js';
import { createInitialCombatState, compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import { initDomainBattleState, processTurnDomainPhase } from '../../src/services/battleEngine/domainEngine.js';
import {
  simulateTeamBattle,
  getCachedTeamBattle,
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
    shop_weekly_claims: (initial.shop_weekly_claims || []).map((r) => ({ ...r })),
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
    shop_weekly_claims: ['user_id', 'item_id', 'week_key'],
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
            if (table === 'user_pets' && (inserted.pet_id === undefined || inserted.pet_id === null)) {
              inserted.pet_id = rows.reduce((m, r) => Math.max(m, Number(r.pet_id || 0)), 0) + 1;
            } else if ((table === 'user_pet_items' || table === 'user_domains') && (inserted.id === undefined || inserted.id === null)) {
              inserted.id = rows.reduce((m, r) => Math.max(m, Number(r.id || 0)), 0) + 1;
            }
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
        if (params.p_max_stack !== null && params.p_max_stack !== undefined && delta > 0 && next > Number(params.p_max_stack)) {
          return { data: [{ ok: false, new_qty: cur, error: 'EXCEEDS_MAX_STACK' }], error: null };
        }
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
  assert.ok(f1Res.reward_linh_thach >= 46);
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

  // Re-running at floor 300 MUST hard-stop with TEAM_TOWER_MAXED BEFORE deducting attempts or re-granting milestones!
  const attemptsBeforeMaxed = sb.state.user_team_tower[0].team_tower_attempts_today;
  const f300Maxed = await tt.challengeTeamTower(uid, { supabase: sb, now: fixedNow, preRender: false, rng: () => 0.99 });
  assert.equal(f300Maxed.success, false, 'Cleared F300 must hard-stop with TEAM_TOWER_MAXED');
  assert.equal(f300Maxed.error, 'TEAM_TOWER_MAXED');
  assert.equal(
    sb.state.user_team_tower[0].team_tower_attempts_today,
    attemptsBeforeMaxed,
    'TEAM_TOWER_MAXED hard-stop must NOT deduct daily attempts',
  );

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

  // Wave 3 Track C BotGhost graph parity assertions
  const thModalBtns = th.elements.filter(
    (e) => e.type === 'advMessageButton' && /_(pet_evo_b_pet|weapon_evo_b_wep|hon_nguyen_b_hn|craft_b_hm|craft_b_bt)$/.test(e.id),
  );
  assert.ok(thModalBtns.length >= 10, `Expected at least 10 /tienhoa modal trigger buttons (c0 + c1 tabs), got ${thModalBtns.length}`);
  for (const btn of thModalBtns) {
    assert.equal(btn.data.data.showReplies, 'show', `Modal button ${btn.id} must use showReplies='show'`);
  }
  const thNonModalEditBtns = th.elements.filter(
    (e) => e.type === 'advMessageButton' && (/_btn_|_back_|unique_forge_b_(pet|vault|ufr)(_ok)?$/.test(e.id)),
  );
  assert.ok(thNonModalEditBtns.length >= 10);
  for (const btn of thNonModalEditBtns) {
    assert.equal(btn.data.data.showReplies, 'hide', `In-place button ${btn.id} should keep showReplies='hide'`);
  }
  // Tab 5 unique-forge actions & ack branches
  for (const ackPfx of ['thp_c0_unique_forge_pet', 'the_c0_unique_forge_pet', 'thufr_c0_unique_forge']) {
    assert.ok(
      th.elements.some((e) => String(e.id || '').startsWith(ackPfx)),
      `/tienhoa Tab 5 missing attachUpdateAckBranch prefix ${ackPfx}`,
    );
  }

  // /nhiemvu: nv_msg_tw & nv_msg_tw_noimg have title === ''
  const nvMsgTw = nv.elements.find((e) => e.id === 'nv_msg_tw');
  const nvMsgTwNoImg = nv.elements.find((e) => e.id === 'nv_msg_tw_noimg');
  assert.equal(nvMsgTw?.data?.data?.message?.embeds?.[0]?.title, '', 'nv_msg_tw must have empty title');
  assert.equal(nvMsgTwNoImg?.data?.data?.message?.embeds?.[0]?.title, '', 'nv_msg_tw_noimg must have empty title');

  // /nhiemvu: weekly slash option + ?tab=weekly branch + explicit LINK emoji objects
  const nvOpt = nv.elements.find((e) => e.type === 'option');
  const nvChoices = (nvOpt?.data?.data?.choices || []).map((c) => (typeof c === 'string' ? c : (c?.value || c?.name)));
  assert.ok(nvChoices.includes('weekly'), 'nhiemvu slash option must include weekly');
  assert.ok(nvStr.includes('?tab=weekly'), 'nhiemvu must wire GET /api/quest/status/{user_id}?tab=weekly');
  const linkBtns = nv.elements.filter((e) => e.type === 'advMessageButton' && e.data?.data?.style === 'LINK');
  assert.ok(linkBtns.length >= 2);
  for (const lb of linkBtns) {
    assert.equal(typeof lb.data.data.emoji?.id, 'string', `LINK button ${lb.id} missing emoji.id`);
    assert.equal(lb.data.data.emoji?.name, 'su_realm_star');
    assert.equal(lb.data.data.emoji?.animated, false);
  }

  // /nhiemvu Tab 3 Thap 1000 Tang: Hồi Lượt Tháp + Ngày & Hợp Đồng Tuần up to depth <= 2
  const nvNodeById = new Map(nv.elements.filter((e) => e.id && !('source' in e)).map((e) => [e.id, e]));
  const nvButtonsByParent = new Map();
  const nvEdgesFrom = new Map();
  for (const e of nv.elements) {
    if (e.source && e.target) {
      if (!nvEdgesFrom.has(e.source)) nvEdgesFrom.set(e.source, []);
      nvEdgesFrom.get(e.source).push(e.target);
      const tgt = nvNodeById.get(e.target);
      if (tgt?.type === 'advMessageButton') {
        if (!nvButtonsByParent.has(e.source)) nvButtonsByParent.set(e.source, []);
        nvButtonsByParent.get(e.source).push(tgt);
      }
    }
  }
  const hasLabel = (msgId, lbl) => (nvButtonsByParent.get(msgId) || []).some((b) => b.data.data.label === lbl);
  assert.equal(hasLabel('nv_tv_msg', 'Hồi Lượt Tháp'), true);
  assert.equal(hasLabel('nv_tv_msg', 'Ngày & Hợp Đồng Tuần'), true);

  // Reach Claim Daily -> Claim Weekly -> Thap 1000 Tang (depth=2) & verify reset + back
  const bfsReach = (startId, maxSteps = 5) => {
    const visited = new Set([startId]);
    let frontier = [startId];
    for (let s = 0; s < maxSteps; s++) {
      const next = [];
      for (const cur of frontier) {
        for (const nb of (nvEdgesFrom.get(cur) || [])) {
          if (!visited.has(nb)) {
            visited.add(nb);
            next.push(nb);
          }
        }
      }
      frontier = next;
    }
    return visited;
  };

  // Every Tam Thu edit msg after auto-fill/copy-loadouts (including depth=3 reachable from Daily->Weekly->Tam Thu!) MUST still keep Khieu Chien Tang Tiep
  const ttAutoEditMsgs = nv.elements.filter((e) => e.type === 'action' && /^msg_ttauto_\d+$/.test(e.id));
  const ttCopyEditMsgs = nv.elements.filter((e) => e.type === 'action' && /^msg_ttcopy_\d+$/.test(e.id));
  assert.ok(ttAutoEditMsgs.length > 0 && ttCopyEditMsgs.length > 0);
  for (const m of [...ttAutoEditMsgs, ...ttCopyEditMsgs]) {
    assert.equal(hasLabel(m.id, 'Khiêu Chiến Tầng Tiếp'), true, `${m.id} must preserve Khiêu Chiến Tầng Tiếp even at depth=3`);
  }
  // Verify exact path boardMsg -> Daily -> Weekly -> Tam Thu Hub -> Auto-Fill has Khieu Chien Tang Tiep
  const boardClaimDailyBtn = (nvButtonsByParent.get('nv_board_msg') || []).find((b) => b.data.data.label === 'Nhận Thưởng Ngày');
  assert.ok(boardClaimDailyBtn);
  const dailyDoneMsg = [...bfsReach(boardClaimDailyBtn.id, 4)].find((id) => /^msg_nvcd_/.test(id));
  assert.ok(dailyDoneMsg);
  const weeklyBtnAtD1 = (nvButtonsByParent.get(dailyDoneMsg) || []).find((b) => b.data.data.label === 'Nhận Thưởng Tuần');
  assert.ok(weeklyBtnAtD1);
  const weeklyDoneMsg = [...bfsReach(weeklyBtnAtD1.id, 4)].find((id) => /^msg_nvcw_/.test(id));
  assert.ok(weeklyDoneMsg);
  assert.equal(hasLabel(weeklyDoneMsg, 'Tam Thú Thần Tháp'), true, 'Weekly claim at depth=2 must still show Tam Thú Thần Tháp');
  assert.equal(hasLabel(weeklyDoneMsg, 'Tháp 1000 Tầng'), true, 'Weekly claim at depth=2 must still show Tháp 1000 Tầng');
  const ttHubBtnAtD2 = (nvButtonsByParent.get(weeklyDoneMsg) || []).find((b) => b.data.data.label === 'Tam Thú Thần Tháp');
  const ttHubMsgAtD2 = [...bfsReach(ttHubBtnAtD2.id, 4)].find((id) => /^msg_nvteam_\d+_hub$/.test(id));
  assert.ok(ttHubMsgAtD2);
  const autoAtD2 = (nvButtonsByParent.get(ttHubMsgAtD2) || []).find((b) => b.data.data.label === '1-Click Tự Xếp Tối Ưu');
  assert.ok(autoAtD2);
  const ttAutoMsgAtD3 = [...bfsReach(autoAtD2.id, 6)].find((id) => /^msg_ttauto_\d+$/.test(id));
  assert.ok(ttAutoMsgAtD3, 'Expected auto-fill edit node at depth=3');
  assert.equal(hasLabel(ttAutoMsgAtD3, 'Khiêu Chiến Tầng Tiếp'), true, 'After Daily->Weekly->TamThu->1-Click, Khiêu Chiến Tầng Tiếp must remain clickable!');
  const towerTabBtnAtD2 = (nvButtonsByParent.get(weeklyDoneMsg) || []).find((b) => b.data.data.label === 'Tháp 1000 Tầng');
  const towerTabMsgAtD2 = [...bfsReach(towerTabBtnAtD2.id, 4)].find((id) => /^msg_nvtw_\d+$/.test(id));
  assert.ok(towerTabMsgAtD2);
  assert.equal(hasLabel(towerTabMsgAtD2, 'Hồi Lượt Tháp'), true, 'Tháp 1000 Tầng at depth=2 must show Hồi Lượt Tháp');
  assert.equal(hasLabel(towerTabMsgAtD2, 'Ngày & Hợp Đồng Tuần'), true, 'Tháp 1000 Tầng at depth=2 must show Ngày & Hợp Đồng Tuần');

  // Verify Tam Thu actions carry attachUpdateAckBranch & success=='true' condition on auto-fill/copy
  assert.ok(nv.elements.some((e) => String(e.id || '').startsWith('ttfight_')));
  assert.ok(nv.elements.some((e) => String(e.id || '').includes('_ack_')));
  assert.ok(nv.elements.some((e) => /^cmp_ttauto_\d+_ok$/.test(e.id) && e.data?.data?.base_value?.includes('.response.success')));
  assert.ok(nv.elements.some((e) => /^cmp_ttcopy_\d+_ok$/.test(e.id) && e.data?.data?.base_value?.includes('.response.success')));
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

    // Smoke test team-tower & plural quests alias routes respond cleanly (not 404!)
    const questSingularRes = await srv.fetch('/api/quest/status/not_a_discord_id');
    const questPluralRes = await srv.fetch('/api/quests/status/not_a_discord_id');
    assert.notEqual(questPluralRes.status, 404, 'GET /api/quests/status/:userId alias must be mounted');
    assert.equal(questPluralRes.status, questSingularRes.status, 'Plural /api/quests/status/:userId must match singular handler');
    const questBadPluralRes = await srv.fetch('/api/quests/status/%7Boption_user%7D');
    assert.equal(questBadPluralRes.status, 400);

    const hubInvalid = await srv.fetch('/api/team-tower/hub/not_a_discord_id');
    assert.equal(hubInvalid.status, 400, 'GET /api/team-tower/hub/:userId invalid ID must return 400');

    for (const ep of ['/api/team-tower/setup', '/api/team-tower/auto-fill', '/api/team-tower/copy-loadouts', '/api/team-tower/challenge']) {
      const r = await srv.fetch(ep, { method: 'POST', headers, body: JSON.stringify({ userId: 'invalid' }) });
      assert.equal(r.status, 400, `POST ${ep} with invalid userId must return 400`);
      const r2 = await srv.fetch(ep, { method: 'POST', headers, body: JSON.stringify({ user_id: 'invalid' }) });
      assert.equal(r2.status, 400, `POST ${ep} must also sanitize user_id alias`);
    }

    // Track 1 integration checks (isolated standalone subprocess so live local PG is never touched/polluted!)
    const ufExecInvalid = await srv.fetch('/api/tienhoa/unique-forge/execute', { method: 'POST', headers, body: JSON.stringify({ userId: '{user_id}' }) });
    assert.equal(ufExecInvalid.status, 400);
    const ufReset = await srv.fetch('/api/tienhoa/unique-forge/reset-card', { method: 'POST', headers, body: JSON.stringify({ userId: '{user_id}' }) });
    assert.equal(ufReset.status, 400);

    const standaloneCheckScript = `
      import assert from 'node:assert/strict';
      import { createTestServer } from './tests/helpers/testServer.js';
      import { markUserAckedInCache, clearUpdateGateCache } from './src/services/updateGateService.js';
      const uid = ${JSON.stringify(uid)};
      markUserAckedInCache(uid);
      const srv = await createTestServer();
      const headers = { 'Content-Type': 'application/json', 'x-api-key': process.env.BACKEND_API_KEY || '' };
      try {
        const ufHub = await srv.fetch('/api/tienhoa/unique-forge/hub/' + uid);
        assert.notEqual(ufHub.status, 404);
        assert.equal(ufHub.status, 503, 'Standalone server without Supabase must propagate 503 DB_UNAVAILABLE');
        const ufExecDoor = await srv.fetch('/api/tienhoa/unique-forge/execute', {
          method: 'POST',
          headers,
          body: JSON.stringify({ user_id: uid, door: 'pet', confirmedHighValue: true }),
        });
        assert.equal(ufExecDoor.status, 503);
        const ufExecDoorJson = await ufExecDoor.json();
        assert.notEqual(ufExecDoorJson.error, 'INVALID_FORGE_DOOR', 'server.js must clean user_id and pass door string as 2nd arg to executeUniqueForge');
      } finally {
        clearUpdateGateCache(uid);
        await srv.close();
      }
      process.exit(0);
    `;
    execFileSync(process.execPath, ['--input-type=module', '-e', standaloneCheckScript], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        SUPABASE_URL: '',
        SUPABASE_FALLBACK_URL: '',
        SUPABASE_KEY: '',
        SUPABASE_SERVICE_ROLE_KEY: '',
        DB_URL_LEGACY: '',
        DB_URL_LEGACY_FALLBACK: '',
        DB_URL_TUF: '',
        DB_URL_SUPA: '',
      },
      stdio: 'pipe',
      timeout: 15000,
    });

    // Server Wave 3 helper exports: IMAGE_URL_FIELD_KEYS, resolveWave3HttpStatus, sanitizeTeamTowerSelection
    const serverMod = await import('../../src/server.js');
    assert.equal(serverMod.IMAGE_URL_FIELD_KEYS.has('evolved_image_url'), true);
    assert.equal(serverMod.IMAGE_URL_FIELD_KEYS.has('battle_image_url'), true);
    const revPayload = serverMod.attachRenderRevisionToPayload({
      evolved_image_url: 'https://api.thodong.com/api/wiki/pet/hon_don_chi_to_long.webp',
      battle_image_url: 'https://api.thodong.com/api/vein/battle/tt_123.webp',
    }, 9);
    assert.equal(revPayload.evolved_image_url, 'https://api.thodong.com/api/wiki/pet/hon_don_chi_to_long.webp?rc=9');
    assert.equal(revPayload.battle_image_url, 'https://api.thodong.com/api/vein/battle/tt_123.webp?rc=9');

    assert.equal(serverMod.resolveWave3HttpStatus({ success: false, status: 400, error: 'INVALID_USER_ID' }), 400);
    assert.equal(serverMod.resolveWave3HttpStatus({ success: false, status: 503, error: 'DB_UNAVAILABLE' }), 503);
    assert.equal(serverMod.resolveWave3HttpStatus({ success: false, status: 500, error: 'CRASH' }), 500);
    assert.equal(serverMod.resolveWave3HttpStatus({ success: false, status: 400, error: 'INSUFFICIENT_FODDER' }), 200);
    assert.equal(serverMod.resolveWave3HttpStatus({ success: false, status: 409, error: 'UNIQUE_POOL_EXHAUSTED' }), 200);

    const sanitizedSlots = serverMod.sanitizeTeamTowerSelection({
      slot1_pet_id: '11',
      slot1_weapon_id: '{option_vukhi1}',
      slot2_pet_id: '12',
      slot2_domain_id: 'domain_mythic_1',
      domain_id: 'domain_mythic_2',
      sense_id: '{option_than_thuc}',
      realm_id: 'realm_mythic_1',
    });
    assert.equal(sanitizedSlots.slot1_pet_id, '11');
    assert.equal(sanitizedSlots.slot1_weapon_id, null);
    assert.equal(sanitizedSlots.slot2_pet_id, '12');
    assert.equal(sanitizedSlots.domain_id, 'domain_mythic_2');
    assert.equal(sanitizedSlots.sense_id, null);
    assert.equal(sanitizedSlots.realm_id, 'realm_mythic_1');
    const sanitizedArr = serverMod.sanitizeTeamTowerSelection({
      slots: [
        { pet_id: 1, weapon_id: '{option_vukhi1}', domain_id: 'domain_mythic_1' },
        { pet_id: 2, weapon_id: 'weapon_mythic_2', domain_id: 'domain_mythic_3' },
      ],
      domain_id: '{tt_modal.domain_id}',
    });
    assert.equal(sanitizedArr.slots[0].weapon_id, null);
    assert.equal(sanitizedArr.slots[1].domain_id, 'domain_mythic_3');
    assert.equal(sanitizedArr.domain_id, null);

    // Track 2 questService & buildTestService integration check
    const questMod = await import('../../src/services/questService.js');
    assert.equal(questMod.TOWER_MAX_FLOOR, 1000);
    const g501 = await questMod.buildFixedTowerGuardian(501);
    const g1000 = await questMod.buildFixedTowerGuardian(1000);
    assert.ok(g501 && g501.powerScore > 0);
    assert.ok(g1000 && g1000.isHonNguyen === true);

    const btMod = await import('../../src/services/buildTestService.js');
    assert.equal(typeof btMod.runBuildTest, 'function');
  } finally {
    clearUpdateGateCache(uid);
    await srv.close();
  }
});

test('6. Track 1 — uniqueForgeService: 20 mixed fodder, non_gacha_qty partial stack burn, locks, needs_confirm, 100% wallet_lt refund, cooldown/reset, pool exhausted & 23505 retry/rollback', async () => {
  const uf = await import('../../src/services/uniqueForgeService.js');
  assert.equal(uf.UNIQUE_FORGE_FODDER_REQUIRED, 20);
  assert.equal(uf.UNIQUE_FORGE_COST_LT, 85000);
  assert.equal(uf.computeUsableFodderQty({ quantity: 5, non_gacha_qty: 2 }), 3);
  assert.equal(uf.computeUsableFodderQty({ quantity: 2, non_gacha_qty: 2 }), 0);

  const uid = '900000000000004444';
  const t0 = new Date('2026-12-04T06:00:00.000Z');
  const mkMixedAssets = () => ({
    users: [{ user_id: uid, username: 'ForgeMaster', level: 80, linh_thach: 300000, unique_forge_next_at: null }],
    user_pets: [
      // Locks: active, exploring, injured, explorer_expeditions(busyPetId=904), staff(905), team_tower(906), loadouts(907)
      { pet_id: 901, user_id: uid, pet_type: 'chu_tuoc_au_dieu', pet_name: 'LockActive', is_active: true, status: 'ready', quantity: 1, non_gacha_qty: 0, level: 1, star: 1, enchant_grade: 'D', wallet_lt: 0 },
      { pet_id: 902, user_id: uid, pet_type: 'chu_tuoc_au_dieu', pet_name: 'LockExpStatus', is_active: false, status: 'exploring', quantity: 1, non_gacha_qty: 0, level: 1, star: 1, enchant_grade: 'D', wallet_lt: 0 },
      { pet_id: 903, user_id: uid, pet_type: 'chu_tuoc_au_dieu', pet_name: 'LockInjured', is_active: false, status: 'injured', quantity: 1, non_gacha_qty: 0, level: 1, star: 1, enchant_grade: 'D', wallet_lt: 0 },
      { pet_id: 904, user_id: uid, pet_type: 'chu_tuoc_au_dieu', pet_name: 'LockBusyExp', is_active: false, status: 'ready', quantity: 1, non_gacha_qty: 0, level: 1, star: 1, enchant_grade: 'D', wallet_lt: 0 },
      { pet_id: 905, user_id: uid, pet_type: 'chu_tuoc_au_dieu', pet_name: 'LockStaff', is_active: false, status: 'ready', quantity: 1, non_gacha_qty: 0, level: 1, star: 1, enchant_grade: 'D', wallet_lt: 0 },
      { pet_id: 906, user_id: uid, pet_type: 'chu_tuoc_au_dieu', pet_name: 'LockTeamTower', is_active: false, status: 'ready', quantity: 1, non_gacha_qty: 0, level: 1, star: 1, enchant_grade: 'D', wallet_lt: 0 },
      { pet_id: 907, user_id: uid, pet_type: 'chu_tuoc_au_dieu', pet_name: 'LockLoadout', is_active: false, status: 'ready', quantity: 1, non_gacha_qty: 0, level: 1, star: 1, enchant_grade: 'D', wallet_lt: 0 },
      // Pure non-gacha stack (all blocked)
      { pet_id: 908, user_id: uid, pet_type: 'han_bang_ky_lan', pet_name: 'PureNonGacha', is_active: false, status: 'ready', quantity: 4, non_gacha_qty: 4, level: 1, star: 1, enchant_grade: 'D', wallet_lt: 0 },
      // Partial stack: qty=5, non_gacha_qty=2 -> 3 usable (must decrement to qty=2, keep non_gacha_qty=2!)
      { pet_id: 909, user_id: uid, pet_type: 'loi_dinh_kim_ho', pet_name: 'PartialStack', is_active: false, status: 'ready', quantity: 5, non_gacha_qty: 2, level: 1, star: 1, enchant_grade: 'D', wallet_lt: 0 },
      // High-value fodder pet with wallet_lt=12345 (will be deleted & 100% refunded)
      { pet_id: 910, user_id: uid, pet_type: 'u_minh_lang_vuong', pet_name: 'WalletPet', is_active: false, status: 'ready', quantity: 1, non_gacha_qty: 0, level: 1, star: 1, enchant_grade: 'D', wallet_lt: 12345 },
    ],
    user_pet_items: [
      { id: 921, user_id: uid, item_id: 'weapon_mythic_4', item_type: 'weapon', quantity: 1, non_gacha_qty: 0, enchant_grade: 'D' }, // busyEquipIds
      { id: 922, user_id: uid, item_id: 'weapon_mythic_5', item_type: 'weapon', quantity: 1, non_gacha_qty: 0, enchant_grade: 'D' }, // team_tower
      { id: 923, user_id: uid, item_id: 'gem_mythic_4', item_type: 'gem', quantity: 1, non_gacha_qty: 0, enchant_grade: 'D' },       // loadout
      // 7 clean low-value items (D) + 1 enchanted high-value item (A) -> triggers needs_confirm without Lv./Sao
      { id: 924, user_id: uid, item_id: 'gem_mythic_5', item_type: 'gem', quantity: 6, non_gacha_qty: 0, enchant_grade: 'D' },
      { id: 925, user_id: uid, item_id: 'soul_mythic_4', item_type: 'soul', quantity: 1, non_gacha_qty: 0, enchant_grade: 'A' },
    ],
    user_domains: [
      { id: 931, user_id: uid, entity_kind: 'domain', entity_id: 'domain_mythic_1', quantity: 1, non_gacha_qty: 0, is_equipped: false }, // locked via canonical team_tower.domain_id
      { id: 932, user_id: uid, entity_kind: 'domain', entity_id: 'domain_mythic_2', quantity: 1, non_gacha_qty: 0, is_equipped: false }, // locked via legacy team_tower.slot1_domain_id or loadout
      { id: 933, user_id: uid, entity_kind: 'domain', entity_id: 'domain_mythic_3', quantity: 1, non_gacha_qty: 0, is_equipped: false }, // locked via explorer
      // 9 clean usable domains + senses + realms (total clean D-grade = 3 partial pet + 6 items + 9 domains = 18; plus high-value: 1 wallet pet + 1 A-grade item = 20 exact!)
      { id: 934, user_id: uid, entity_kind: 'domain', entity_id: 'domain_mythic_4', quantity: 4, non_gacha_qty: 0, is_equipped: false },
      { id: 935, user_id: uid, entity_kind: 'sense', entity_id: 'sense_mythic_1', quantity: 3, non_gacha_qty: 0, is_equipped: false },
      { id: 936, user_id: uid, entity_kind: 'realm', entity_id: 'realm_mythic_1', quantity: 2, non_gacha_qty: 0, is_equipped: false },
    ],
    user_inventory: [{ user_id: uid, item_id: 'unique_forge_reset_card', item_category: 'consumable', quantity: 2 }],
    explorer_expeditions: [{ user_id: uid, status: 'active', pet_id: 904, locked_equip_ids: ['weapon_mythic_4'], locked_domain_ids: ['domain_mythic_3'] }],
    user_shop_staff: [{ shop_id: 1, slot_pos: 1, pet_id: 905 }],
    user_team_tower: [{ user_id: uid, slot1_pet_id: 906, slot1_weapon_id: 'weapon_mythic_5', domain_id: 'domain_mythic_1' }],
    user_loadouts: [{ user_id: uid, slot_index: 1, is_initialized: true, pet_id: 907, gem_id: 'gem_mythic_4', domain_id: 'domain_mythic_2' }],
  });

  // 6a. Hub accounting & legacy slot1_domain_id lock support
  const sbLegacyLock = createMockSupabase({
    ...mkMixedAssets(),
    user_team_tower: [{ user_id: uid, slot1_domain_id: 'domain_mythic_1' }],
    user_loadouts: [],
  });
  const hubLegacy = await uf.getUniqueForgeHub(uid, { supabase: sbLegacyLock, now: t0 });
  assert.equal(hubLegacy.success, true);
  assert.equal(hubLegacy.locked_excluded >= 2, true, 'Legacy slot1_domain_id in user_team_tower must exclude domain_mythic_1');

  // 6b. Full mixed fodder + locks + needs_confirm + 100% wallet_lt refund + partial non_gacha_qty preservation
  const sb = createMockSupabase(mkMixedAssets());
  const hub = await uf.getUniqueForgeHub(uid, { supabase: sb, now: t0 });
  assert.equal(hub.usable_fodder_total, 20);
  assert.equal(hub.non_gacha_excluded, 6);
  assert.equal(hub.can_forge_pet, true);

  // Use reset card while NO cooldown -> NO_ACTIVE_COOLDOWN & 0 cards consumed
  const noCdReset = await uf.useUniqueForgeResetCard(uid, { supabase: sb, now: t0 });
  assert.equal(noCdReset.success, false);
  assert.equal(noCdReset.error, 'NO_ACTIVE_COOLDOWN');
  assert.equal(sb.state.user_inventory.find((r) => r.item_id === 'unique_forge_reset_card').quantity, 2);

  // Execute without confirmedHighValue -> needs_confirm
  const needConf = await uf.executeUniqueForge(uid, 'pet', { supabase: sb, now: t0, rng: () => 0 });
  assert.equal(needConf.success, false);
  assert.equal(needConf.needs_confirm, true);
  assert.equal(needConf.high_value_fodder.some((h) => h.kind === 'pet' && h.wallet_lt === 12345), true);
  assert.equal(needConf.high_value_fodder.some((h) => h.kind === 'item' && h.enchant_grade === 'A'), true);
  assert.equal(needConf.description.includes('★'), false, 'needs_confirm must not contain Unicode star');
  const itemWarnLine = needConf.description.split('\n').find((l) => l.includes('Ấn A') && !l.includes('Ví Bé'));
  assert.ok(itemWarnLine && !itemWarnLine.includes('Lv.') && !itemWarnLine.includes('Sao'), 'Item warning line must omit Lv./Sao');
  assert.equal(sb.state.users[0].linh_thach, 300000, 'needs_confirm must consume 0 LT');

  // Confirm execution
  const execOk = await uf.executeUniqueForge(uid, 'pet', { supabase: sb, now: t0, confirmedHighValue: true, rng: () => 0 });
  assert.equal(execOk.success, true);
  assert.equal(execOk.result_kind, 'pet');
  assert.equal(execOk.fodder_consumed, 20);
  assert.equal(execOk.wallet_refunded_lt, 12345);
  assert.equal(execOk.linh_thach, 300000 - 85000 + 12345);
  assert.equal(sb.state.users[0].linh_thach, 227345);
  // Partial stack preserved at quantity=2, non_gacha_qty=2
  const partialAfter = sb.state.user_pets.find((p) => p.pet_id === 909);
  assert.equal(partialAfter.quantity, 2);
  assert.equal(partialAfter.non_gacha_qty, 2);
  // Locked rows ALL preserved untouched
  for (const lockedPid of [901, 902, 903, 904, 905, 906, 907, 908]) {
    assert.ok(sb.state.user_pets.some((p) => p.pet_id === lockedPid), `Locked/non-gacha pet ${lockedPid} must NOT be consumed`);
  }
  for (const lockedItemId of [921, 922, 923]) {
    assert.ok(sb.state.user_pet_items.some((i) => i.id === lockedItemId), `Locked item ${lockedItemId} must NOT be consumed`);
  }
  for (const lockedDomId of [931, 932, 933]) {
    assert.ok(sb.state.user_domains.some((d) => d.id === lockedDomId), `Locked domain ${lockedDomId} must NOT be consumed`);
  }

  // 6c. 7d Cooldown enforcement + natural expiry + reset card
  const tDuringCd = new Date(t0.getTime() + 6 * 86400 * 1000);
  const blockedCd = await uf.executeUniqueForge(uid, 'vault', { supabase: sb, now: tDuringCd });
  assert.equal(blockedCd.success, false);
  assert.equal(blockedCd.error, 'FORGE_COOLDOWN_ACTIVE');

  const rstOk = await uf.useUniqueForgeResetCard(uid, { supabase: sb, now: tDuringCd });
  assert.equal(rstOk.success, true);
  assert.equal(rstOk.remaining_cards, 1);
  assert.equal(sb.state.users[0].unique_forge_next_at, null);

  // Add 20 clean fodder for vault forge and verify vault forge + natural >7d cooldown expiry
  sb.state.user_domains.push({ id: 940, user_id: uid, entity_kind: 'domain', entity_id: 'domain_mythic_5', quantity: 20, non_gacha_qty: 0, is_equipped: false });
  const vaultOk = await uf.executeUniqueForge(uid, 'vault', { supabase: sb, now: tDuringCd, confirmedHighValue: true, rng: () => 0 });
  assert.equal(vaultOk.success, true);
  assert.ok(['item', 'domain', 'sense', 'realm'].includes(vaultOk.result_kind));

  const tAfter7d = new Date(tDuringCd.getTime() + 7 * 86400 * 1000 + 1000);
  sb.state.user_domains.push({ id: 941, user_id: uid, entity_kind: 'domain', entity_id: 'domain_mythic_6', quantity: 20, non_gacha_qty: 0, is_equipped: false });
  const afterExpiryOk = await uf.executeUniqueForge(uid, 'pet', { supabase: sb, now: tAfter7d, confirmedHighValue: true, rng: () => 0 });
  assert.equal(afterExpiryOk.success, true);

  // 6d. UNIQUE_POOL_EXHAUSTED zero-consume
  const uniquePets = cat.PET_CATALOG.filter((p) => p.rarity_key === 'mythic' && p.is_unique && !p.is_exclusive_fuyumi && p.pet_type !== 'cuu_vi_hong_ho');
  const sbExh = createMockSupabase({
    users: [{ user_id: uid, username: 'Exh', level: 80, linh_thach: 120000 }],
    user_pets: uniquePets.map((p, idx) => ({ pet_id: idx + 1, user_id: uid, pet_type: p.pet_type, is_unique: true, quantity: 1 })),
    user_domains: [{ id: 500, user_id: uid, entity_kind: 'domain', entity_id: 'domain_mythic_1', quantity: 25, non_gacha_qty: 0 }],
  });
  const exhRes = await uf.executeUniqueForge(uid, 'pet', { supabase: sbExh, now: t0, confirmedHighValue: true });
  assert.equal(exhRes.success, false);
  assert.equal(exhRes.error, 'UNIQUE_POOL_EXHAUSTED');
  assert.equal(sbExh.state.users[0].linh_thach, 120000);
  assert.equal(sbExh.state.user_domains[0].quantity, 25);

  // 6e. Postgres 23505 race: 2 failures then succeed on 3rd attempt
  const makeRaceMock = (failInsertCount) => {
    const base = createMockSupabase({
      users: [{ user_id: uid, username: 'Race', level: 80, linh_thach: 120000 }],
      user_pets: [{ pet_id: 701, user_id: uid, pet_type: 'chu_tuoc_au_dieu', is_active: false, status: 'ready', quantity: 10, non_gacha_qty: 0, level: 1, star: 1, enchant_grade: 'D', wallet_lt: 0 }],
      user_domains: [{ id: 702, user_id: uid, entity_kind: 'domain', entity_id: 'domain_mythic_1', quantity: 10, non_gacha_qty: 0 }],
    });
    let uniqueInsertsSeen = 0;
    const origFrom = base.from.bind(base);
    base.from = (tbl) => {
      const b = origFrom(tbl);
      if (tbl === 'user_pets') {
        const origIns = b.insert.bind(b);
        b.insert = (row) => {
          if (row && row.source === 'unique_forge' && row.is_unique && uniqueInsertsSeen < failInsertCount) {
            uniqueInsertsSeen += 1;
            return { error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
          }
          return origIns(row);
        };
      }
      return b;
    };
    return base;
  };

  const sbRetryOk = makeRaceMock(2);
  const raceSuccess = await uf.executeUniqueForge(uid, 'pet', { supabase: sbRetryOk, now: t0, confirmedHighValue: true, rng: () => 0 });
  assert.equal(raceSuccess.success, true, '23505 on first 2 tries must succeed on 3rd retry');
  assert.equal(sbRetryOk.state.users[0].linh_thach, 35000);

  // 6f. Postgres 23505 on ALL 3 retries -> full rollback (deleted pet row + updated domain qty + 25k LT refund, no cooldown)
  const sbFullRb = makeRaceMock(5);
  const raceFail = await uf.executeUniqueForge(uid, 'pet', { supabase: sbFullRb, now: t0, confirmedHighValue: true, rng: () => 0 });
  assert.equal(raceFail.success, false);
  assert.equal(raceFail.status, 409);
  assert.equal(raceFail.error, 'UNIQUE_POOL_EXHAUSTED');
  assert.equal(raceFail.rolled_back, true);
  assert.equal(raceFail.lt_refunded, true);
  assert.equal(sbFullRb.state.users[0].linh_thach, 120000);
  assert.equal(sbFullRb.state.users[0].unique_forge_next_at ?? null, null);
  assert.equal(sbFullRb.state.user_pets.find((p) => p.pet_id === 701)?.quantity, 10, 'Deleted pet stack must be restored on full rollback');
  assert.equal(sbFullRb.state.user_domains.find((d) => d.id === 702)?.quantity, 10, 'Deleted/updated domain must be restored on full rollback');
});

test('7. Track 1 — shopService weekly_limit=2, evolutionService craftEvoCrystal non_gacha_qty clamp & domainService tower lock contract', async () => {
  const shop = await import('../../src/services/shopService.js');
  const evo = await import('../../src/services/evolutionService.js');
  const dom = await import('../../src/services/domainService.js');

  assert.equal(cat.SHOP_CONSUMABLE_BY_ID.unique_forge_reset_card.price, 60000);
  assert.equal(cat.SHOP_CONSUMABLE_BY_ID.unique_forge_reset_card.weekly_limit, 2);
  assert.equal(cat.SHOP_CONSUMABLE_BY_ID.unique_forge_reset_card.max_stack, 10);

  // 7a. shopService weekly_limit = 2 via __setSupabaseMockForShop
  const uid = '900000000000005555';
  const mondayNoon = new Date('2026-12-07T05:00:00.000Z');
  const sbShop = createMockSupabase({
    users: [{ user_id: uid, username: 'Shopper', level: 50, linh_thach: 200000 }],
    user_roles: [],
    user_inventory: [],
    shop_weekly_claims: [],
  });
  shop.__setSupabaseMockForShop(sbShop);
  try {
    const buy1 = await shop.buyShopItem(uid, { category: 'consumables', itemId: 'unique_forge_reset_card', quantity: 1, duration: '7d', now: mondayNoon });
    assert.equal(buy1.success, true);
    const buy2 = await shop.buyShopItem(uid, { category: 'consumables', itemId: 'unique_forge_reset_card', quantity: 1, duration: '7d', now: mondayNoon });
    assert.equal(buy2.success, true);
    assert.equal(sbShop.state.shop_weekly_claims[0].purchased_qty, 2);
    assert.equal(sbShop.state.user_inventory.find((r) => r.item_id === 'unique_forge_reset_card').quantity, 2);

    const balBeforeCap = sbShop.state.users[0].linh_thach;
    const buy3Blocked = await shop.buyShopItem(uid, { category: 'consumables', itemId: 'unique_forge_reset_card', quantity: 1, duration: '7d', now: mondayNoon });
    assert.equal(buy3Blocked.success, false);
    assert.equal(buy3Blocked.error, 'WEEKLY_BUY_LIMIT');
    assert.equal(sbShop.state.users[0].linh_thach, balBeforeCap, 'WEEKLY_BUY_LIMIT must not deduct LT');
  } finally {
    shop.__setSupabaseMockForShop();
  }

  // 7b. evolutionService.craftEvoCrystal clamps non_gacha_qty <= quantity - 1 across pet/item/domain stacks
  try {
    evo.__resetEvolutionTestStore({
      [uid]: {
        username: 'EvoCrafter',
        level: 60,
        linh_thach: 50000,
        inventory: { chaos_essence_shard: 20, evo_crystal: 0 },
        pets: [
          { pet_id: 1, pet_type: 'hoa_thach_nham_nham', is_active: true, status: 'ready', quantity: 1 },
          { pet_id: 2, pet_type: 'chu_tuoc_au_dieu', is_active: false, status: 'ready', quantity: 3, non_gacha_qty: 3 },
        ],
        items: [
          { id: 11, item_id: 'weapon_mythic_4', item_type: 'weapon', quantity: 3, non_gacha_qty: 3 },
        ],
        domains: [
          { id: 21, entity_kind: 'domain', entity_id: 'domain_mythic_1', quantity: 3, non_gacha_qty: 3, is_equipped: false },
        ],
      },
    });
    await evo.craftEvoCrystal(uid, { targetPetId: 'pet:2', confirmed: true });
    await evo.craftEvoCrystal(uid, { targetPetId: 'item:11', confirmed: true });
    await evo.craftEvoCrystal(uid, { targetPetId: 'domain:21', confirmed: true });
    const evoAfter = evo.__getEvolutionTestState(uid);
    assert.equal(evoAfter.pets.find((p) => p.pet_id === 2).quantity, 2);
    assert.equal(evoAfter.pets.find((p) => p.pet_id === 2).non_gacha_qty, 2, 'Pet non_gacha_qty must clamp to 2 when qty 3 -> 2');
    assert.equal(evoAfter.items.find((i) => i.id === 11).quantity, 2);
    assert.equal(evoAfter.items.find((i) => i.id === 11).non_gacha_qty, 2, 'Item non_gacha_qty must clamp to 2 when qty 3 -> 2');
    assert.equal(evoAfter.domains.find((d) => d.id === 21).quantity, 2);
    assert.equal(evoAfter.domains.find((d) => d.id === 21).non_gacha_qty, 2, 'Domain non_gacha_qty must clamp to 2 when qty 3 -> 2');
  } finally {
    evo.__resetEvolutionTestStore();
  }

  // 7c. domainService Team Tower dismantle lock & non_gacha_qty keepOne clamp contract
  assert.equal(typeof dom.dismantleDomainEntity, 'function');
  const invalidDom = await dom.dismantleDomainEntity('bad_id', 'domain_mythic_1');
  assert.equal(invalidDom.error, 'INVALID_USER_ID');
  const domSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/domainService.js'), 'utf8');
  assert.ok(domSrc.includes('DOMAIN_LOCKED_TEAM_TOWER'));
  assert.ok(domSrc.includes("from('user_team_tower')"));
  assert.ok(domSrc.includes('non_gacha_qty: 1'));
});

test('8. Track 2 — questService: F501-F1000 milestones (650/750/900/1000), v20_pity_claims 1-time & pre-mutation order, F1000 title + Fuyumi preserve, getQuestStatus preview zero duplicate', async () => {
  const qs = await import('../../src/services/questService.js');
  const uid = '900000000000006666';
  const FUYUMI_ID = '757091869183311872';
  const strongAttacker = (id, title = 'Tân Thủ') => ({
    user_id: id,
    username: id === FUYUMI_ID ? 'Fuyumi' : 'Climber',
    level: 100,
    custom_title: title,
    pet: {
      pet_type: 'hon_don_chi_to_long',
      pet_name: 'Hỗn Độn Tổ Long',
      element: 'Hỗn Độn',
      rarity_key: 'hon_nguyen',
      level: 100,
      star: 10,
      enchant_grade: 'S',
      is_evolved: true,
      is_hon_nguyen: true,
      evo_stats_applied: true,
      hn_stats_applied: true,
      base_atk: 9000000,
      base_def: 5000000,
      base_spd: 9000000,
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.weapon_mythic_1, enchant_grade: 'S' },
        gem: { ...cat.EQUIPMENT_BY_ID.gem_mythic_1, enchant_grade: 'S' },
        soul: { ...cat.EQUIPMENT_BY_ID.soul_mythic_1, enchant_grade: 'S' },
      },
    },
    domain_loadout: {
      domain: cat.DOMAIN_BY_ID.domain_mythic_1,
      sense: cat.DIVINE_SENSE_BY_ID.sense_mythic_1,
      realm: cat.DIVINE_REALM_BY_ID.realm_mythic_1,
    },
  });

  try {
    // 8a. getQuestStatus preview at floor=500 -> F501 preview must NOT duplicate *(Chân Thần)*
    qs.__resetQuestTestStore({
      users: { [uid]: { user_id: uid, username: 'Climber', linh_thach: 1000, custom_title: 'Tân Thủ Nhập Đạo' } },
      quests: { [uid]: { user_id: uid, tower_floor: 500, tower_attempts_today: 0 } },
      inventory: { [uid]: {} },
      pityClaims: { [uid]: { hon_nguyen_tower500_claimed: false } },
      profiles: { [uid]: strongAttacker(uid), [FUYUMI_ID]: strongAttacker(FUYUMI_ID, '« Hồng Mông Đế Nữ »') },
    });

    const status500 = await qs.getQuestStatus(uid, { tab: 'tower', now: new Date('2026-12-04T06:00:00.000Z') });
    assert.equal(status500.success, true);
    assert.equal(status500.tower_next_preview?.floor, 501);
    assert.equal(/\*\(Chân Thần\)\*[\s\S]{0,16}\*\(Chân Thần\)\*/.test(status500.tower_summary), false, 'Preview must have zero duplicate *(Chân Thần)*');

    // 8b. F650 -> unique_forge_reset_card + tower_650_forge_reset 1-time guard
    let mem = qs.__getQuestTestState(uid);
    qs.__resetQuestTestStore({
      users: { [uid]: { user_id: uid, username: 'Climber', linh_thach: 1000, custom_title: 'Tân Thủ Nhập Đạo' }, [FUYUMI_ID]: { user_id: FUYUMI_ID, username: 'Fuyumi', linh_thach: 1000, custom_title: '« Hồng Mông Đế Nữ »' } },
      quests: { [uid]: { user_id: uid, tower_floor: 649, tower_attempts_today: 0 }, [FUYUMI_ID]: { user_id: FUYUMI_ID, tower_floor: 999, tower_attempts_today: 0 } },
      inventory: { [uid]: {}, [FUYUMI_ID]: {} },
      pityClaims: { [uid]: {}, [FUYUMI_ID]: {} },
      profiles: { [uid]: strongAttacker(uid), [FUYUMI_ID]: strongAttacker(FUYUMI_ID, '« Hồng Mông Đế Nữ »') },
    });

    const f650 = await qs.challengeTower(uid, { enforceCooldown: false, disableFuyumiCameo: true, preRender: false, rng: () => 0.99 });
    assert.equal(f650.won, true);
    assert.equal(f650.floor, 650);
    assert.equal(f650.reward_unique_forge_reset_cards, 1);
    assert.equal(qs.__getQuestTestState(uid).pityClaims.tower_650_forge_reset, true);
    assert.equal(qs.__getQuestTestState(uid).inventory.unique_forge_reset_card, 1);

    // Re-running F650 with pity already marked grants 0 cards
    qs.__getQuestTestState(uid).quest.tower_floor = 649;
    const f650Again = await qs.challengeTower(uid, { enforceCooldown: false, disableFuyumiCameo: true, preRender: false, rng: () => 0.99 });
    assert.equal(f650Again.reward_unique_forge_reset_cards, 0);

    // 8c. F750 -> hon_nguyen_dao_tinh + tower_750_hn 1-time guard
    qs.__getQuestTestState(uid).quest.tower_floor = 749;
    const f750 = await qs.challengeTower(uid, { enforceCooldown: false, disableFuyumiCameo: true, preRender: false, rng: () => 0.99 });
    assert.equal(f750.floor, 750);
    assert.equal(f750.reward_hon_nguyen_dao_tinh, 1);
    assert.equal(qs.__getQuestTestState(uid).pityClaims.tower_750_hn, true);
    qs.__getQuestTestState(uid).quest.tower_floor = 749;
    const f750Again = await qs.challengeTower(uid, { enforceCooldown: false, disableFuyumiCameo: true, preRender: false, rng: () => 0.99 });
    assert.equal(f750Again.reward_hon_nguyen_dao_tinh, 0);

    // 8d. F900 -> unique_forge_reset_card + tower_900_forge_reset 1-time guard
    qs.__getQuestTestState(uid).quest.tower_attempts_today = 0;
    qs.__getQuestTestState(uid).quest.tower_floor = 899;
    const f900 = await qs.challengeTower(uid, { enforceCooldown: false, disableFuyumiCameo: true, preRender: false, rng: () => 0.99 });
    assert.equal(f900.floor, 900);
    assert.equal(f900.reward_unique_forge_reset_cards, 1);
    assert.equal(qs.__getQuestTestState(uid).pityClaims.tower_900_forge_reset, true);
    qs.__getQuestTestState(uid).quest.tower_attempts_today = 0;
    qs.__getQuestTestState(uid).quest.tower_floor = 899;
    const f900Again = await qs.challengeTower(uid, { enforceCooldown: false, disableFuyumiCameo: true, preRender: false, rng: () => 0.99 });
    assert.equal(f900Again.reward_unique_forge_reset_cards, 0);

    // 8e. F1000 -> hon_nguyen_dao_tinh + Thiên Đạo Vô Cực title + Fuyumi title preservation
    qs.__getQuestTestState(uid).quest.tower_attempts_today = 0;
    qs.__getQuestTestState(uid).quest.tower_floor = 999;
    const f1000 = await qs.challengeTower(uid, { enforceCooldown: false, disableFuyumiCameo: true, preRender: false, rng: () => 0.99 });
    assert.equal(f1000.floor, 1000);
    assert.equal(f1000.reward_hon_nguyen_dao_tinh, 1);
    assert.equal(f1000.awarded_title, '« Thiên Đạo Vô Cực »');
    mem = qs.__getQuestTestState(uid);
    assert.equal(mem.pityClaims.tower_1000_hn, true);
    assert.equal(mem.user.custom_title, 'Thiên Đạo Vô Cực');

    // Fuyumi at F1000 preserves her exclusive title
    const fuyumiF1000 = await qs.challengeTower(FUYUMI_ID, { enforceCooldown: false, disableFuyumiCameo: true, preRender: false, rng: () => 0.99 });
    assert.equal(fuyumiF1000.won, true);
    assert.equal(qs.__getQuestTestState(FUYUMI_ID).user.custom_title, '« Hồng Mông Đế Nữ »');

    // Verify pre-mutation ordering in questService.js challengeTower
    const qSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/questService.js'), 'utf8');
    const cTowerSrc = qSrc.slice(qSrc.indexOf('export async function challengeTower('));
    const idxMark = cTowerSrc.indexOf('markTowerPityClaimsBeforeGrant(');
    const idxQuestWrite = cTowerSrc.indexOf('upsertQuestRowSafe(') >= 0
      ? cTowerSrc.indexOf('upsertQuestRowSafe(')
      : cTowerSrc.indexOf("from('user_quests').upsert(");
    const idxTitleWrite = cTowerSrc.indexOf('custom_title: TOWER_F1000_TITLE');
    const idxItemGrant = cTowerSrc.indexOf('if (rewardHonNguyenDaoTinh > 0)');
    assert.ok(idxMark > 0 && idxMark < idxQuestWrite && idxMark < idxTitleWrite && idxMark < idxItemGrant, 'markTowerPityClaimsBeforeGrant must run before quest/title/item writes');
  } finally {
    qs.__resetQuestTestStore();
  }
});

test('9. Track 2 & C3 — wikiMeService.buildTowerAdvisor (quantity=0 filter, 10 archetypes) & sumi-wiki /me/ VM rendering parity', () => {
  const meSvc = fs.existsSync(path.join(ROOT_DIR, 'src/services/wikiMeService.js'));
  assert.equal(meSvc, true);
  return import('../../src/services/wikiMeService.js').then(({ buildTowerAdvisor }) => {
    const advisor = buildTowerAdvisor({
      towerFloor: 500,
      petRows: [
        { pet_id: 1, pet_type: 'hon_don_chi_to_long', element: 'Hỗn Độn', level: 100, star: 10, enchant_grade: 'S', power_score: 999999, quantity: 0 },
        { pet_id: 2, pet_type: 'hoa_thach_nham_nham', element: 'Thổ', level: 20, star: 2, enchant_grade: 'C', power_score: 5000, quantity: 1 },
      ],
      itemRows: [
        { id: 10, item_id: 'weapon_mythic_1', slot: 'weapon', enchant_grade: 'S', quantity: 0 },
        { id: 11, item_id: 'weapon_mythic_4', slot: 'weapon', enchant_grade: 'A', quantity: 1 },
      ],
      domainRows: [
        { id: 20, entity_kind: 'domain', entity_id: 'domain_mythic_1', quantity: 0 },
        { id: 21, entity_kind: 'domain', entity_id: 'domain_mythic_5', quantity: 1 },
      ],
    });

    assert.equal(advisor.all_archetypes.length, 10);
    assert.equal(advisor.archetype_count, 10);
    assert.ok(advisor.next_floor_preview && advisor.next_floor_preview.floor === 501);
    for (const ar of advisor.all_archetypes) {
      assert.equal(ar.recommended.pet?.pet_type, 'hoa_thach_nham_nham', 'quantity=0 pet must be filtered out');
      assert.equal(ar.recommended.weapon?.item_id, 'weapon_mythic_4', 'quantity=0 weapon must be filtered out');
      assert.equal(ar.recommended.domain?.entity_id, 'domain_mythic_5', 'quantity=0 domain must be filtered out');
    }

    // Run /me/ Tower Advisor template rendering in Node VM with XSS payload
    const appCode = fs.readFileSync(path.join(ROOT_DIR, 'sumi-wiki/app.js'), 'utf8')
      .replace(/\bboot\(\);\s*bootPortalExtras\(\)\.catch\([\s\S]*?\);\s*$/, '');
    const byId = new Map();
    const mkEl = (tag = 'div', id = '') => ({
      tagName: tag,
      id,
      innerHTML: '',
      textContent: '',
      value: '',
      dataset: { portalPage: 'me' },
      style: {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute() {},
      addEventListener() {},
      querySelectorAll: () => [],
      querySelector: () => null,
      appendChild() {},
    });
    const doc = {
      body: mkEl('body'),
      getElementById: (id) => byId.get(id) || null,
      ensureEl: (id) => { if (!byId.has(id)) byId.set(id, mkEl('div', id)); return byId.get(id); },
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: (t) => mkEl(t),
      addEventListener() {},
    };
    for (const id of ['me-auth-notice', 'me-root', 'me-tab-panel']) byId.set(id, mkEl('div', id));
    const ctx = {
      window: { matchMedia: () => ({ matches: true }), addEventListener() {}, innerWidth: 1280, innerHeight: 800, requestIdleCallback: (f) => f() },
      document: doc,
      location: { pathname: '/me/', search: '', hash: '', href: 'https://wiki.thodong.com/me/' },
      history: { replaceState() {} },
      localStorage: { getItem: () => '0', setItem() {} },
      navigator: { clipboard: { writeText: async () => {} } },
      fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }),
      Image: class {},
      requestAnimationFrame: (f) => f(),
      setTimeout: () => 0,
      clearTimeout() {},
      setInterval: () => 1,
      clearInterval() {},
      performance: { now: () => 1000 },
      URLSearchParams, Date, Math, Number, String, Boolean, Array, Object, Map, Set, RegExp, JSON, Promise, Error, encodeURIComponent, decodeURIComponent,
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(`${appCode}\nthis.__meTest = { STATE, renderMePage, FRIENDLY_CONSUMABLE_NAMES };`, ctx);

    assert.equal(ctx.__meTest.FRIENDLY_CONSUMABLE_NAMES.unique_forge_reset_card, 'Thẻ Tẩy Trần Dung Luyện');
    const xss = '<script>alert(1)</script>';
    ctx.__meTest.STATE.auth = { ok: true, configured: true, authenticated: true, user: { id: '123456789012345678', global_name: 'Tester' } };
    ctx.__meTest.STATE.meTab = 'tower';
    ctx.__meTest.STATE.me = {
      ok: true,
      discord: { id: '123456789012345678', global_name: 'Tester' },
      profile: {
        exists: true, level: 80, exp: 1000, linh_thach: 5000, tower_floor: 500, power_score: 50000, active_loadout_slot: 1,
        inventory_summary: { unique_forge_reset_card: 2 },
      },
      alerts: [],
      tower_advisor: {
        ...advisor,
        next_floor_preview: { ...advisor.next_floor_preview, threat: `${advisor.next_floor_preview.threat} ${xss}` },
      },
    };
    ctx.__meTest.renderMePage();
    const towerHtml = byId.get('me-root').innerHTML;
    assert.match(towerHtml, /10 Hệ Boss \/ Archetype/);
    assert.match(towerHtml, /Soi Thủ Tháp Kế Tiếp: Tầng 501/);
    assert.equal(/<script>/i.test(towerHtml), false, 'XSS payload must be escaped in next_floor_preview');
    assert.equal(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/u.test(towerHtml), false, '/me advisor HTML must have zero Unicode emojis');
  });
});

test('10. Track 3 — F10 0.25 & F300 0.55 splash in simulateTeamBattle, petBond 15/day cap per petId, raw DB enchant_applied, hon_nguyen 5/5 Set Bonus & Fuyumi #2/#3 immune', async () => {
  const tt = await import('../../src/services/teamTowerService.js');
  const bond = await import('../../src/services/petBondService.js');
  const { evaluateSetBonus } = await import('../../src/services/battleEngine/setBonusEngine.js');
  const { isControlImmune } = await import('../../src/services/battleEngine/haxEngine.js');

  // 10a. F10 aoeSplashPct=0.25 & F300 aoeSplashPct=0.55 BOTH actually splash backline in simulateTeamBattle
  const g10 = await tt.buildTeamTowerGuardianUnits(10);
  const g300 = await tt.buildTeamTowerGuardianUnits(300);
  assert.equal(g10.bossAoeSplashPct, 0.25);
  assert.equal(g300.bossAoeSplashPct, 0.55);
  assert.equal(g10.units[0].aoeSplashPct, 0.25);
  assert.equal(g300.units[0].aoeSplashPct, 0.55);

  const mkTankTeam = (hp) => [1, 2, 3].map((i) => makeUnit({
    id: `900000000000007777#${i}`,
    ownerUserId: '900000000000007777',
    name: `Tank#${i}`,
    atk: 100,
    def: 10,
    spd: 1,
    maxHp: hp,
    currentHp: hp,
  }));
  const boss10Clone = { ...g10.units[0], atk: Math.max(g10.units[0].atk, 8000), spd: 999999 };
  const sim10 = simulateTeamBattle(mkTankTeam(500000), [boss10Clone], { mode: '3vBoss', maxTurns: 1, rng: () => 0.99 });
  assert.ok(sim10.teamA[1].currentHp < 500000 && sim10.teamA[2].currentHp < 500000, 'F10 Boss 0.25 aoeSplashPct must splash backline #2/#3');

  const boss300Clone = { ...g300.units[0], spd: 999999 };
  const sim300 = simulateTeamBattle(mkTankTeam(50000000), [boss300Clone], { mode: '3vBoss', maxTurns: 1, rng: () => 0.99 });
  assert.ok(sim300.teamA[1].currentHp < 50000000 && sim300.teamA[2].currentHp < 50000000, 'F300 Boss 0.55 aoeSplashPct must splash backline #2/#3');

  // 10b. petBondService grantCombatBondPoints per petId & 15/day cap
  const bondUid = '900000000000008888';
  const nowBond = new Date('2026-12-04T06:00:00.000Z');
  try {
    bond.__resetPetBondTestStore({
      [bondUid]: {
        username: 'BondTester',
        pets: [
          { pet_id: 101, pet_type: 'hoa_linh_tieu_ho', is_active: true, affection_points: 0, affection_tier: 0 },
          { pet_id: 102, pet_type: 'bang_tuyet_ho', is_active: false, affection_points: 0, affection_tier: 0 },
          { pet_id: 103, pet_type: 'cuu_tieu_kim_long', is_active: false, affection_points: 0, affection_tier: 0 },
        ],
      },
    });
    for (const pid of [101, 102, 103]) {
      const r = await bond.grantCombatBondPoints(bondUid, 'team_tower', 2, { petId: pid, now: nowBond });
      assert.equal(r.gainedPoints, 2);
    }
    let bState = bond.__getPetBondTestState(bondUid);
    assert.deepEqual(bState.pets.map((p) => p.affection_points), [2, 2, 2]);
    for (let i = 0; i < 8; i++) {
      await bond.grantCombatBondPoints(bondUid, 'team_tower', 2, { petId: 101, now: nowBond });
    }
    bState = bond.__getPetBondTestState(bondUid);
    assert.equal(bState.pets[0].affection_points, 15, 'team_tower combat bond must cap at 15/day per pet');
    const capped = await bond.grantCombatBondPoints(bondUid, 'team_tower', 2, { petId: 101, now: nowBond });
    assert.equal(capped.gainedPoints, 0);
  } finally {
    bond.__resetPetBondTestStore();
  }

  // 10c. Raw DB pet enchant_applied: false vs true multiplier in compileCombatant
  const rawUnscaled = await compileCombatant({
    user_id: '900000000000008899',
    username: 'RawEnchant',
    level: 50,
    pet: { pet_type: 'hoa_thach_nham_nham', element: 'Thổ', level: 50, star: 5, base_atk: 1000, base_def: 500, base_spd: 500, enchant_grade: 'S', enchant_applied: false },
  });
  const preApplied = await compileCombatant({
    user_id: '900000000000008899',
    username: 'PreEnchant',
    level: 50,
    pet: { pet_type: 'hoa_thach_nham_nham', element: 'Thổ', level: 50, star: 5, base_atk: 1000, base_def: 500, base_spd: 500, enchant_grade: 'S', enchant_applied: true },
  });
  assert.ok(rawUnscaled.atk > preApplied.atk, 'enchant_applied=false must apply enchant_grade multiplier while enchant_applied=true preserves pre-scaled ATK');

  // 10d. setBonusEngine with 'hon_nguyen' rarity reaching 5/5 Set Than Thoai (+25% + 10% DEF Pierce + 1 LM)
  const hnSet = evaluateSetBonus({
    pet: { pet_type: 'bach_de_kiem_ho_quan', element: 'Kim', rarity_key: 'hon_nguyen' },
    equipment: {
      weapon: cat.EQUIPMENT_BY_ID.weapon_mythic_6,
      gem: cat.EQUIPMENT_BY_ID.gem_mythic_6,
      soul: cat.EQUIPMENT_BY_ID.soul_mythic_4,
    },
    domainLoadout: { domain: cat.DOMAIN_BY_ID.domain_mythic_1 },
  });
  assert.equal(hnSet.count, 5);
  assert.equal(hnSet.statBonusPct, 25);
  assert.equal(hnSet.defPiercePct, 10);
  assert.equal(hnSet.bonusStartingLinhMach, 1);

  // 10e. haxEngine.isControlImmune treats Fuyumi's #2/#3 (ownerUserId: 757091869183311872) as immune
  const fuyumiSlot2 = makeUnit({ id: '757091869183311872#2', ownerUserId: '757091869183311872', petType: 'hoa_thach_nham_nham' });
  const fuyumiSlot3 = makeUnit({ id: '757091869183311872#3', ownerUserId: '757091869183311872', petType: 'thanh_lam_tieu_dieu' });
  const regularUnit = makeUnit({ id: '123456789012345678#2', ownerUserId: '123456789012345678', petType: 'hoa_thach_nham_nham' });
  assert.equal(isControlImmune(fuyumiSlot2, 'stun'), true);
  assert.equal(isControlImmune(fuyumiSlot3, 'dot'), true);
  assert.equal(isControlImmune(regularUnit, 'stun'), false);
});

test('11. Track 3 — domainEngine dead-owner T2/DoT/shieldDecay guards, F300 team_tower_300_hn abort guard & migrate_v2_2_wave3 DDL parity', async () => {
  // 11a. Dead owner (currentHp=0) at Turn 2 must NOT open domain, drain shieldDecayPct, apply dotMaxHpPct, or cut maxHp
  const deadCaster = makeUnit({
    id: 'dead_caster',
    currentHp: 0,
    domainLoadout: {
      domain: cat.DOMAIN_BY_ID.domain_mythic_1,
      sense: cat.DIVINE_SENSE_BY_ID.sense_mythic_1,
      realm: {
        realm_id: 'test_dead_guard',
        name: 'Test Dead Realm',
        rarity_key: 'mythic',
        debuff_boost_pct: 0,
        extra_debuffs: { dotMaxHpPct: 0.12, shieldDecayPct: 0.50, maxHpCutPct: 0.25 },
      },
    },
  });
  const healthyTarget = makeUnit({
    id: 'healthy_target',
    maxHp: 20000,
    currentHp: 20000,
    shield: 5000,
  });
  const dSt = initDomainBattleState(deadCaster, healthyTarget);
  const evT2 = processTurnDomainPhase(2, deadCaster, healthyTarget, dSt, () => 0.99);
  assert.equal(evT2.some((e) => e.actor === 'dead_caster' && e.action === 'domain_open'), false, 'Dead owner must NOT open domain on Turn 2');
  assert.equal(healthyTarget.shield, 5000, 'Dead owner must NOT trigger shieldDecayPct');
  assert.equal(healthyTarget.currentHp, 20000, 'Dead owner must NOT deal dotMaxHpPct');
  assert.equal(healthyTarget.maxHp, 20000, 'Dead owner must NOT cut enemy maxHp');

  // 11b. teamTowerService F300 team_tower_300_hn error abort guard
  const tt = await import('../../src/services/teamTowerService.js');
  const uid = '900000000000009999';
  const sbPityErr = createMockSupabase({
    users: [{ user_id: uid, username: 'AbortTest', level: 100, linh_thach: 10000, farm_essence: 10, avatar_frame: 'default' }],
    user_pets: [
      { pet_id: 1, user_id: uid, pet_type: 'hon_don_chi_to_long', element: 'Hỗn Độn', level: 100, star: 10, atk: 500000, def: 300000, spd: 300000, is_evolved: true, is_hon_nguyen: true, enchant_grade: 'S', status: 'ready', quantity: 1 },
      { pet_id: 2, user_id: uid, pet_type: 'thai_so_cuu_phuong_hoang', element: 'Hỏa', level: 100, star: 10, atk: 500000, def: 300000, spd: 300000, is_evolved: true, is_hon_nguyen: true, enchant_grade: 'S', status: 'ready', quantity: 1 },
      { pet_id: 3, user_id: uid, pet_type: 'van_kiem_de_ton_ho', element: 'Kim', level: 100, star: 10, atk: 500000, def: 300000, spd: 300000, is_evolved: true, is_hon_nguyen: true, enchant_grade: 'S', status: 'ready', quantity: 1 },
    ],
    user_team_tower: [{ user_id: uid, team_tower_floor: 299, team_tower_attempts_today: 0, slot1_pet_id: 1, slot2_pet_id: 2, slot3_pet_id: 3 }],
  });
  const origFromTT = sbPityErr.from.bind(sbPityErr);
  sbPityErr.from = (tbl) => {
    const b = origFromTT(tbl);
    if (tbl === 'v20_pity_claims') {
      b.upsert = async () => ({ data: null, error: { code: '42501', message: 'simulated v20_pity_claims write error' } });
    }
    return b;
  };
  await assert.rejects(
    () => tt.challengeTeamTower(uid, { supabase: sbPityErr, now: new Date('2026-12-04T05:00:00.000Z'), preRender: false, rng: () => 0.99 }),
    /f300UpsertPity|simulated v20_pity_claims write error/,
  );
  assert.equal(
    sbPityErr.state.user_inventory.some((r) => r.item_id === 'hon_nguyen_dao_tinh'),
    false,
    'Aborted F300 pity upsert MUST NOT grant hon_nguyen_dao_tinh',
  );

  // 11c. DDL column parity check against scripts/migrate_v2_2_wave3.mjs
  const { buildWave3Sql } = await import('../../scripts/migrate_v2_2_wave3.mjs');
  const sql = buildWave3Sql();
  for (const snippet of [
    'ALTER TABLE public.user_pets ADD COLUMN IF NOT EXISTS non_gacha_qty',
    'ALTER TABLE public.user_pet_items ADD COLUMN IF NOT EXISTS non_gacha_qty',
    'ALTER TABLE public.user_domains ADD COLUMN IF NOT EXISTS non_gacha_qty',
    'ALTER TABLE public.users ADD COLUMN IF NOT EXISTS unique_forge_next_at',
    'CREATE TABLE IF NOT EXISTS public.shop_weekly_claims',
    'PRIMARY KEY (user_id, item_id, week_key)',
    'CREATE TABLE IF NOT EXISTS public.user_team_tower',
    'team_tower_attempts_date TEXT',
    'domain_id TEXT',
    'sense_id TEXT',
    'realm_id TEXT',
    'team_tower_300_hn BOOLEAN NOT NULL DEFAULT FALSE',
    'tower_750_hn BOOLEAN NOT NULL DEFAULT FALSE',
    'tower_1000_hn BOOLEAN NOT NULL DEFAULT FALSE',
    'tower_650_forge_reset BOOLEAN NOT NULL DEFAULT FALSE',
    'tower_900_forge_reset BOOLEAN NOT NULL DEFAULT FALSE',
  ]) {
    assert.ok(sql.includes(snippet), `migrate_v2_2_wave3 DDL missing expected snippet: ${snippet}`);
  }
});

test('12. Track 1 Final-WaveS Regressions: F80..F300 Boss Tiering + WebLog Boss Gear + Married Bonus + Synergy Power + Dead-Leader DoT + saveBattleLog:false + Fuyumi /testbuild + Evolution TeamTower Locks', async (t) => {
  const tt = await import('../../src/services/teamTowerService.js');
  const { buildSyntheticProfile } = await import('../../src/services/buildTestService.js');
  const { isControlImmune } = await import('../../src/services/battleEngine/haxEngine.js');
  const evo = await import('../../src/services/evolutionService.js');
  t.after(() => evo.__resetEvolutionTestStore(null));

  // 12a. Team Tower F80 / F150 / F200 / F300 Boss/Guardian Catalog Tiering
  const g80 = await tt.buildTeamTowerGuardianUnits(80);
  assert.equal(g80.isBoss, true);
  assert.equal(g80.units[0].isEvolved, true, 'F80 Boss must be Chân Thần evolved');
  assert.ok(cat.ALL_PET_EVOLUTIONS[g80.units[0].petType], 'F80 Boss petType must be in ALL_PET_EVOLUTIONS');
  assert.notEqual(g80.units[0].petType, 'cuu_vi_hong_ho');

  const g150 = await tt.buildTeamTowerGuardianUnits(150);
  assert.equal(g150.units[0].isEvolved, true);
  assert.equal(g150.units[0].equipment?.weapon?.is_evolved, true, 'F150 Boss must carry Evolved Chân Thần Weapon');
  assert.ok(cat.V20_WEAPON_EVOLUTIONS[g150.units[0].equipment?.weapon?.item_id], 'F150 Boss weapon must be in V20_WEAPON_EVOLUTIONS');

  for (const floor of [200, 250, 300]) {
    const g = await tt.buildTeamTowerGuardianUnits(floor);
    assert.equal(g.isBoss, true);
    const boss = g.units[0];
    assert.equal(boss.teamTowerBoss, true, `F${floor} Boss must carry teamTowerBoss=true`);
    assert.equal(boss.isEvolved, true, `F${floor} Boss must be evolved`);
    assert.equal(boss.isHonNguyen, true, `F${floor} Boss must be Hồn Nguyên`);
    assert.ok(cat.ALL_V20_HON_NGUYEN_BY_PET[boss.petType], `F${floor} Boss petType must come from NON_FUYUMI_HN_PET_TYPES`);
    assert.notEqual(boss.petType, 'cuu_vi_hong_ho', `F${floor} Boss must never spawn Fuyumi pet`);
    assert.equal(boss.equipment?.weapon?.is_evolved, true, `F${floor} Boss weapon must be evolved`);
    assert.ok(cat.V20_WEAPON_EVOLUTIONS[boss.equipment?.weapon?.item_id], `F${floor} Boss weapon must be in V20_WEAPON_EVOLUTIONS`);
  }

  // 12b. Team Tower Boss equipment displays in Web Log HTML (NOT stripped to []) + saveBattleLog:false skips DB/cache
  const uidSingle = '900000000000009101';
  const uidMarried = '900000000000009102';
  const fixedNow = new Date('2026-12-04T05:00:00.000Z');
  const mkMarriedDb = (uid, married) => createMockSupabase({
    users: [{
      user_id: uid,
      username: married ? 'MarriedTri' : 'SingleTri',
      level: 80,
      linh_thach: 5000,
      farm_essence: 0,
      marry_user_id: married ? '900000000000009999' : null,
      marry_ring_id: married ? 'ring_mythic' : null,
      marry_date: married ? '2025-01-01T00:00:00.000Z' : null,
    }],
    user_pets: [
      { pet_id: 1, user_id: uid, pet_type: 'hoa_thach_nham_nham', pet_name: 'Pet1', element: 'Thổ', level: 50, star: 5, atk: 2000, def: 1500, spd: 1200, is_active: true, status: 'ready', quantity: 1 },
      { pet_id: 2, user_id: uid, pet_type: 'tieu_ho_ly', pet_name: 'Pet2', element: 'Hỏa', level: 50, star: 5, atk: 2000, def: 1500, spd: 1200, is_active: false, status: 'ready', quantity: 1 },
      { pet_id: 3, user_id: uid, pet_type: 'thuy_long_be_con', pet_name: 'Pet3', element: 'Thủy', level: 50, star: 5, atk: 2000, def: 1500, spd: 1200, is_active: false, status: 'ready', quantity: 1 },
    ],
    user_team_tower: [{ user_id: uid, team_tower_floor: 9, team_tower_attempts_today: 0, slot1_pet_id: 1, slot2_pet_id: 2, slot3_pet_id: 3 }],
  });

  const singleRes = await tt.challengeTeamTower(uidSingle, { supabase: mkMarriedDb(uidSingle, false), now: fixedNow, preRender: false, rng: () => 0.5 });
  const marriedRes = await tt.challengeTeamTower(uidMarried, { supabase: mkMarriedDb(uidMarried, true), now: fixedNow, preRender: false, rng: () => 0.5 });
  assert.equal(singleRes.success, true);
  assert.equal(marriedRes.success, true);

  const singleLog = await getTeamBattleLogPayload({ battleId: singleRes.battle_id });
  const marriedLog = await getTeamBattleLogPayload({ battleId: marriedRes.battle_id });
  assert.equal(singleLog.found, true);
  assert.equal(marriedLog.found, true);

  const htmlRes = await renderTeamBattleLogHtml(marriedRes.battle_id);
  assert.equal(htmlRes.found, true);
  assert.ok(htmlRes.html.includes('Vũ Khí'), 'Team Tower Boss Web Log HTML must display Boss equipment instead of []');

  // Verify married user received higher compiled ATK & powerScore (using total_power_bonus_pct) + synergy powerScore recomputed
  const g10 = await tt.buildTeamTowerGuardianUnits(10);
  const f10MarriedBattle = simulateTeamBattle(
    [
      await compileCombatant({
        user_id: uidMarried,
        ownerUserId: uidMarried,
        username: 'M1',
        level: 80,
        married: { power_bonus_pct: 30 },
        pet: { pet_type: 'hoa_thach_nham_nham', pet_name: 'Pet1', element: 'Thổ', level: 50, star: 5, base_atk: 2000, base_def: 1500, base_spd: 1200 },
      }, 'attacker', { ignoreDiscontent: true, skipExplorerCheck: true }),
    ],
    g10.units,
    { mode: '3vBoss', maxTurns: 5, saveBattleLog: false, rng: () => 0.5 },
  );
  const unsavedLookup = await getTeamBattleLogPayload({ battleId: f10MarriedBattle.battleId });
  assert.equal(unsavedLookup.found, false, 'simulateTeamBattle({ saveBattleLog: false }) must NOT cache or persist battle log');

  // Directly verify Team Tower challengeTeamTower married vs single unit stats & synergy powerScore from cached battle reports
  const singleReport = getCachedTeamBattle(singleRes.battle_id);
  const marriedReport = getCachedTeamBattle(marriedRes.battle_id);
  assert.ok(singleReport && marriedReport);
  assert.ok(
    marriedReport.teamA[0].atk > singleReport.teamA[0].atk,
    `Married user Team Tower ATK (${marriedReport.teamA[0].atk}) must exceed unmarried user ATK (${singleReport.teamA[0].atk}) via total_power_bonus_pct`,
  );
  assert.ok(
    marriedReport.teamA[0].powerScore > singleReport.teamA[0].powerScore,
    `Married user Team Tower powerScore (${marriedReport.teamA[0].powerScore}) must exceed unmarried user powerScore (${singleReport.teamA[0].powerScore})`,
  );
  // Synergy powerScore recompute check + initialMaxHp parity (no double-multiplication on hpPct > 0!)
  const preSynergyUnit = await compileCombatant({
    user_id: uidSingle,
    ownerUserId: uidSingle,
    username: 'SingleTri',
    level: 80,
    pet: { pet_type: 'hoa_thach_nham_nham', pet_name: 'Pet1', element: 'Thổ', level: 50, star: 5, base_atk: 2000, base_def: 1500, base_spd: 1200 },
  }, 'attacker', { ignoreDiscontent: true, skipExplorerCheck: true });
  assert.ok(
    singleReport.teamA[0].powerScore > preSynergyUnit.powerScore,
    `Team Tower synergy-scaled powerScore (${singleReport.teamA[0].powerScore}) must exceed pre-synergy powerScore (${preSynergyUnit.powerScore})`,
  );
  const triCompiledUnits = await tt.compileUserTeamUnits(
    uidSingle,
    {
      user: { user_id: uidSingle, username: 'SingleTri', level: 80 },
      roles: [],
      quanliProfile: null,
      busyExp: null,
    },
    {
      pets: [
        { pet_id: 1, pet_type: 'hoa_thach_nham_nham', pet_name: 'Pet1', element: 'Thổ', level: 50, star: 5, atk: 2000, def: 1500, spd: 1200, discontent: 0 },
        { pet_id: 2, pet_type: 'thuong_hai_long_nu', pet_name: 'Pet2', element: 'Thủy', level: 50, star: 5, atk: 2000, def: 1500, spd: 1200, discontent: 0 },
        { pet_id: 3, pet_type: 'chu_tuoc_au_dieu', pet_name: 'Pet3', element: 'Hỏa', level: 50, star: 5, atk: 2000, def: 1500, spd: 1200, discontent: 0 },
      ],
      equipmentBySlot: [
        { weapon: null, gem: null, soul: null },
        { weapon: null, gem: null, soul: null },
        { weapon: null, gem: null, soul: null },
      ],
      domainLoadout: { domain: null, sense: null, realm: null },
      synergies: tt.computeTeamTowerSynergies([
        { pet_type: 'hoa_thach_nham_nham', element: 'Thổ' },
        { pet_type: 'thuong_hai_long_nu', element: 'Thủy' },
        { pet_type: 'chu_tuoc_au_dieu', element: 'Hỏa' },
      ]),
    },
    fixedNow,
  );
  assert.equal(
    triCompiledUnits[0].initialMaxHp,
    triCompiledUnits[0].maxHp,
    'Tri-Element hpPct synergy must NOT double-multiply unit.initialMaxHp',
  );
  assert.equal(triCompiledUnits[0].currentHp, triCompiledUnits[0].maxHp);

  // 12c. Dead-leader Domain DoT guard in teamBattleService
  const deadLeaderB = await compileCombatant({
    user_id: '900000000000009201',
    username: 'DeadBossLeader',
    level: 80,
    domain_loadout: { domain: cat.DOMAIN_BY_ID.domain_mythic_1 },
    pet: { pet_type: 'hoa_thach_nham_nham', pet_name: 'DeadLead', element: 'Hỏa', level: 1, star: 1, base_atk: 10, base_def: 10, base_spd: 10 },
  }, 'defender', { ignoreDiscontent: true, skipExplorerCheck: true });
  const tankAllyB = await compileCombatant({
    user_id: '900000000000009202',
    username: 'TankBackline',
    level: 80,
    pet: { pet_type: 'hoa_thach_nham_nham', pet_name: 'TankB', element: 'Thổ', level: 80, star: 10, base_atk: 100, base_def: 50000, base_spd: 10 },
  }, 'defender', { ignoreDiscontent: true, skipExplorerCheck: true });
  const fastKillerA = await compileCombatant({
    user_id: '900000000000009203',
    username: 'FastLeadA',
    level: 80,
    pet: { pet_type: 'hoa_thach_nham_nham', pet_name: 'LeadA', element: 'Kim', level: 80, star: 10, base_atk: 100000, base_def: 5000, base_spd: 99999 },
  }, 'attacker', { ignoreDiscontent: true, skipExplorerCheck: true });
  const allyBackA = await compileCombatant({
    user_id: '900000000000009204',
    username: 'BackA',
    level: 80,
    pet: { pet_type: 'hoa_thach_nham_nham', pet_name: 'BackA', element: 'Thổ', level: 80, star: 10, base_atk: 100, base_def: 5000, base_spd: 10 },
  }, 'attacker', { ignoreDiscontent: true, skipExplorerCheck: true });
  const deadDomRes = simulateTeamBattle([fastKillerA, allyBackA], [deadLeaderB, tankAllyB], {
    mode: '3v3',
    maxTurns: 4,
    saveBattleLog: false,
    rng: () => 0.5,
  });
  assert.equal(
    (deadDomRes.fullBattleLog || '').includes('[Thiêu Đốt Vực] **BackA**'),
    false,
    'Dead enemy leader (currentHp=0) must NOT inflict [Thiêu Đốt Vực] Domain DoT onto opposing backline',
  );

  // 12d. Fuyumi CC/Debuff Immunity in /testbuild (buildSyntheticProfile + compileCombatant ownerUserId)
  const fuyumiSynth = buildSyntheticProfile(
    cat.FUYUMI_USER_ID,
    'Tiểu Thư Fuyumi',
    { user_id: cat.FUYUMI_USER_ID, level: 100 },
    1,
    { slot_index: 1, pet_id: 777, pet_type: 'cuu_vi_hong_ho' },
    [{ pet_id: 777, pet_type: 'cuu_vi_hong_ho', pet_name: 'Cửu Vĩ', level: 100, star: 10, quantity: 1 }],
    [],
    [],
    false,
  );
  assert.equal(fuyumiSynth.ownerUserId, cat.FUYUMI_USER_ID);
  const fuyumiCompiled = await compileCombatant(fuyumiSynth, 'attacker', { ignoreDiscontent: true, skipExplorerCheck: true });
  assert.equal(fuyumiCompiled.ownerUserId, cat.FUYUMI_USER_ID, 'compileCombatant must preserve ownerUserId for synthetic /testbuild profiles');
  assert.equal(isControlImmune(fuyumiCompiled, 'cc'), true, 'Fuyumi synthetic /testbuild combatant must retain CC immunity');
  assert.equal(isControlImmune(fuyumiCompiled, 'debuff'), true, 'Fuyumi synthetic /testbuild combatant must retain debuff immunity');

  // 12e. evolutionService user_team_tower lock check blocks burning locked mythic pet/item/domain
  const evoUid = '900000000000009301';
  evo.__resetEvolutionTestStore({
    [evoUid]: {
      username: 'EvoLockUser',
      level: 80,
      linh_thach: 100000,
      pets: [
        { pet_id: 1, pet_type: 'hoa_thach_nham_nham', pet_name: 'MainPet', is_active: true, status: 'ready', quantity: 1 },
        { pet_id: 2, pet_type: 'chu_tuoc_au_dieu', pet_name: 'TowerMythicPet', is_active: false, status: 'ready', quantity: 1 },
      ],
      items: [
        { id: 10, item_id: 'weapon_mythic_4', item_type: 'weapon', quantity: 1, enchant_grade: 'D' },
      ],
      domains: [
        { id: 20, entity_kind: 'domain', entity_id: 'domain_mythic_1', quantity: 1, is_equipped: false },
      ],
      inventory: { chaos_essence_shard: 10, chan_than_binh_manh: 10 },
      teamTower: {
        slot1_pet_id: 1,
        slot2_pet_id: 2,
        slot2_weapon_id: 'weapon_mythic_4',
        domain_id: 'domain_mythic_1',
      },
    },
  });
  const blockedPet = await evo.craftEvoCrystal(evoUid, { targetPetId: 'pet:2', confirmed: true });
  assert.equal(blockedPet.success, false);
  assert.equal(blockedPet.error, 'PET_IN_TEAM_TOWER');

  const blockedItem = await evo.craftEvoCrystal(evoUid, { targetPetId: 'item:10', confirmed: true });
  assert.equal(blockedItem.success, false);
  assert.equal(blockedItem.error, 'ITEM_IN_TEAM_TOWER');

  const blockedDom = await evo.craftEvoCrystal(evoUid, { targetPetId: 'domain:20', confirmed: true });
  assert.equal(blockedDom.success, false);
  assert.equal(blockedDom.error, 'DOMAIN_IN_TEAM_TOWER');

  const blockedBinhTinh = await evo.craftChanThanBinhTinh(evoUid, {});
  assert.equal(blockedBinhTinh.success, false);
  assert.equal(blockedBinhTinh.error, 'MISSING_SACRIFICE_WEAPON', 'Weapon locked in user_team_tower (qty=1) must not be sacrificed for Binh Tinh');

  // If user has 2 copies of the same mythic pet (copy #1 locked in user_team_tower, copy #2 free),
  // querying by pet_type must pick the free copy #2 and leave locked copy #1 intact!
  const evoTwoUid = '900000000000009302';
  evo.__resetEvolutionTestStore({
    [evoTwoUid]: {
      username: 'TwoCopiesUser',
      level: 80,
      linh_thach: 100000,
      pets: [
        { pet_id: 1, pet_type: 'hoa_thach_nham_nham', pet_name: 'MainPet', is_active: true, status: 'ready', quantity: 1 },
        { pet_id: 2, pet_type: 'chu_tuoc_au_dieu', pet_name: 'TowerLockedCopy', is_active: false, status: 'ready', quantity: 1 },
        { pet_id: 3, pet_type: 'chu_tuoc_au_dieu', pet_name: 'FreeIdleCopy', is_active: false, status: 'ready', quantity: 1 },
      ],
      inventory: { chaos_essence_shard: 10 },
      teamTower: { slot1_pet_id: 1, slot2_pet_id: 2 },
    },
  });
  const craftedFreeCopy = await evo.craftEvoCrystal(evoTwoUid, { targetPetType: 'chu_tuoc_au_dieu', confirmed: true });
  assert.equal(craftedFreeCopy.success, true, 'craftEvoCrystal by pet_type must choose unlocked copy #2 instead of failing on locked copy #1');
  const afterState = evo.__getEvolutionTestState(evoTwoUid);
  assert.equal(afterState.pets.some((p) => Number(p.pet_id) === 2), true, 'Locked Team Tower copy #1 must remain intact');
  assert.equal(afterState.pets.some((p) => Number(p.pet_id) === 3), false, 'Unlocked idle copy #2 should have been consumed');
});
