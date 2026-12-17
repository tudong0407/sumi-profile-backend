/**
 * tests/tier1-features/v3-0-lifeskills-vein-explorer-pet-fixes.test.js
 * Regression test suite covering all Group 3 Life-Skills, Linh Mach, Explorer & Pet Care fixes:
 * - CRITICAL #1: /linhmach double-fatigue on PvP defenders (respect 90% cap)
 * - HIGH #4: /explorer single explorerDelta (+1 on claim, NOT +2 via start+claim)
 * - HIGH #8 & LOW #37: Atomic farm_essence (adjustUserFarmEssenceAtomic) across /exchange, /farm, /luyendan, /pet + farm_slot error check & rollback
 * - HIGH #9: /luyendan auto-protect <5m lower bound (burnMs > nowMs & nextBurnMs > nowMs)
 * - HIGH #10: /farm auto-protect <5m bounds (wiltDeadlineMs < matureMs && remWiltMs > 0)
 * - HIGH #11: /pet chatting first never forfeits Tier 4+ 1st-daily companion gift
 * - HIGH #13: /explorer claim uses exp.pet_id bond buffs & credits combat bond points to exp.pet_id
 * - HIGH #14: /linhmach per-user outer lock + fresh fatigue re-read prevents concurrent multi-mine fatigue bypass
 * - HIGH #15: /linhmach reset-card drop gated on hourly settlement or >=15m hold (blocks 1-min flip & forfeit farming)
 * - MEDIUM #29: Block injured pets from /pet gift, AI chat save, bond buffs; block exploring/injured pets from /farm auto-harvest while keeping exploring bond buffs working for /explorer
 * - MEDIUM #30: useFarmGrowthMed double-use guard on empty farm
 * - MEDIUM #31: repairFurnace does not charge 300 LT for expired-lock (>4h) burned slots
 * - MEDIUM #32: harvestBatch atomic .eq('status','brewing') CAS blocks double-harvest
 * - MEDIUM #33: /linhmach blocks former party member attacking own held mine
 * - MEDIUM #34: /linhmach preserves phapTuong/phapTuongEffects in holder_snapshot + /explorer sole-unique pet revive restores is_active: true
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { applyFatigueToCombatant } from '../../src/services/battleEngine/teamBattleService.js';
import {
  buildHolderSnapshotUnit,
  buildDefenderUnitFromSnapshot,
  settleVeinIncomeSegment,
  settleExpiredSpiritVeins,
  challengeSpiritVein,
  forfeitUserSpiritVeinsForExplorer,
  __setSupabaseMockForSpiritVein,
  VEIN_RESET_DROP_MIN_HOLD_MINUTES,
} from '../../src/services/spiritVeinService.js';
import {
  claimExpedition,
  reviveInjuredUniquePet,
  __setSupabaseMockForExplorer,
} from '../../src/services/explorerService.js';
import {
  buyExchangeItem,
  harvestAllPlots,
  evaluateFarmAutoProtect,
  useFarmGrowthMed,
  runFarmAutoProtectAndAutomation,
  __setSupabaseMockForFarm,
} from '../../src/services/farmService.js';
import {
  startBrew,
  harvestBatch,
  repairFurnace,
  evaluateAlchemyAutoProtect,
  __setSupabaseMockForAlchemy,
  __resetAlchemyTestStore,
} from '../../src/services/alchemyService.js';
import {
  interactWithPet,
  giftToPet,
  getActivePetBondBuffs,
  __resetPetBondTestStore,
  __getPetBondTestState,
  __setSupabaseMockForPetBond,
} from '../../src/services/petBondService.js';
import {
  preparePetAiChat,
  savePetAiChatReply,
} from '../../src/services/petChatService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

function createMockDb(initialTables = {}, opts = {}) {
  const state = {
    users: [],
    user_pets: [],
    user_inventory: [],
    user_frames: [],
    user_farm_plots: [],
    user_fishing_profiles: [],
    user_alchemy_profiles: [],
    user_alchemy_furnaces: [],
    explorer_expeditions: [],
    explorer_map_drops: [],
    spirit_vein_sessions: [],
    spirit_vein_fatigue: [],
    user_parties: [],
    clans: [],
    ...structuredClone(initialTables),
  };

  const rpcCalls = [];
  const updateCalls = [];
  const hooks = opts.hooks || {};
  let autoId = 1000;

  const clone = (v) => structuredClone(v);

  function matchFilters(row, filters) {
    return filters.every((f) => {
      const val = row?.[f.col];
      if (f.kind === 'eq') return val === f.val || String(val ?? '') === String(f.val ?? '');
      if (f.kind === 'neq') return !(val === f.val || String(val ?? '') === String(f.val ?? ''));
      if (f.kind === 'in') return (f.vals || []).some((v) => val === v || String(val ?? '') === String(v ?? ''));
      if (f.kind === 'is') return f.val === null ? (val === null || val === undefined) : val === f.val;
      if (f.kind === 'gt') return val > f.val;
      if (f.kind === 'gte') return val >= f.val;
      if (f.kind === 'lt') return val < f.val;
      if (f.kind === 'lte') return val <= f.val;
      return true;
    });
  }

  function getRows(table) {
    if (!Array.isArray(state[table])) state[table] = [];
    return state[table];
  }

  async function execQuery(table, op, payload, filters, extra) {
    if (typeof hooks[table] === 'function') {
      const hookRes = await hooks[table]({ table, op, payload, filters, extra, state });
      if (hookRes) return hookRes;
    }

    const rows = getRows(table);

    if (op === 'insert') {
      const items = Array.isArray(payload) ? payload : [payload];
      const inserted = [];
      for (const raw of items) {
        const rec = clone(raw);
        if (rec.id === undefined && table === 'user_farm_plots') rec.id = ++autoId;
        if (rec.session_id === undefined && table === 'spirit_vein_sessions') rec.session_id = `sess_${++autoId}`;
        rows.push(rec);
        inserted.push(rec);
      }
      return { data: clone(inserted), error: null };
    }

    if (op === 'upsert') {
      const items = Array.isArray(payload) ? payload : [payload];
      const conflictCols = String(extra.onConflict || 'id')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const saved = [];
      for (const raw of items) {
        const rec = clone(raw);
        const idx = rows.findIndex((r) => conflictCols.every((c) => String(r?.[c] ?? '') === String(rec?.[c] ?? '')));
        if (idx >= 0) {
          rows[idx] = { ...rows[idx], ...rec };
          saved.push(rows[idx]);
        } else {
          if (rec.session_id === undefined && table === 'spirit_vein_sessions') rec.session_id = `sess_${++autoId}`;
          rows.push(rec);
          saved.push(rec);
        }
      }
      return { data: clone(saved), error: null };
    }

    if (op === 'update') {
      updateCalls.push({ table, payload: clone(payload), filters: clone(filters) });
      const matched = [];
      for (let i = 0; i < rows.length; i += 1) {
        if (matchFilters(rows[i], filters)) {
          rows[i] = { ...rows[i], ...clone(payload) };
          matched.push(rows[i]);
        }
      }
      return { data: clone(matched), error: null };
    }

    if (op === 'delete') {
      const kept = [];
      const deleted = [];
      for (const r of rows) {
        if (matchFilters(r, filters)) deleted.push(r);
        else kept.push(r);
      }
      state[table] = kept;
      return { data: clone(deleted), error: null };
    }

    let matched = rows.filter((r) => matchFilters(r, filters));
    if (Array.isArray(extra.orders) && extra.orders.length > 0) {
      matched = [...matched].sort((a, b) => {
        for (const { col, ascending } of extra.orders) {
          const av = a?.[col];
          const bv = b?.[col];
          if (av === bv) continue;
          const cmp = av < bv ? -1 : 1;
          return ascending ? cmp : -cmp;
        }
        return 0;
      });
    }
    if (Number.isFinite(extra.limitNum)) {
      matched = matched.slice(0, extra.limitNum);
    }
    return { data: clone(matched), error: null };
  }

  function makeQuery(table) {
    let op = 'select';
    let payload = null;
    const filters = [];
    const extra = { orders: [] };
    let singleMode = null;

    const q = {
      select() { return q; },
      insert(p) { op = 'insert'; payload = p; return q; },
      upsert(p, o = {}) { op = 'upsert'; payload = p; extra.onConflict = o.onConflict; return q; },
      update(p) { op = 'update'; payload = p; return q; },
      delete() { op = 'delete'; return q; },
      eq(col, val) { filters.push({ kind: 'eq', col, val }); return q; },
      neq(col, val) { filters.push({ kind: 'neq', col, val }); return q; },
      in(col, vals) { filters.push({ kind: 'in', col, vals }); return q; },
      is(col, val) { filters.push({ kind: 'is', col, val }); return q; },
      gt(col, val) { filters.push({ kind: 'gt', col, val }); return q; },
      gte(col, val) { filters.push({ kind: 'gte', col, val }); return q; },
      lt(col, val) { filters.push({ kind: 'lt', col, val }); return q; },
      lte(col, val) { filters.push({ kind: 'lte', col, val }); return q; },
      order(col, o = {}) { extra.orders.push({ col, ascending: o.ascending !== false }); return q; },
      limit(n) { extra.limitNum = n; return q; },
      single() { singleMode = 'single'; return q; },
      maybeSingle() { singleMode = 'maybeSingle'; return q; },
      async then(resolve, reject) {
        try {
          const res = await execQuery(table, op, payload, filters, extra);
          if (res.error) return resolve(res);
          const rows = Array.isArray(res.data) ? res.data : (res.data ? [res.data] : []);
          if (singleMode === 'single') {
            if (rows.length === 0) return resolve({ data: null, error: { code: 'PGRST116', message: '0 rows' } });
            return resolve({ data: rows[0], error: null });
          }
          if (singleMode === 'maybeSingle') {
            return resolve({ data: rows[0] ?? null, error: null });
          }
          return resolve({ data: rows, error: null });
        } catch (err) {
          if (reject) return reject(err);
          throw err;
        }
      },
    };
    return q;
  }

  return {
    state,
    rpcCalls,
    updateCalls,
    from(table) {
      return makeQuery(table);
    },
    async rpc(fnName, params = {}) {
      rpcCalls.push({ fnName, params: clone(params) });
      if (typeof hooks[`rpc:${fnName}`] === 'function') {
        const res = await hooks[`rpc:${fnName}`]({ fnName, params, state });
        if (res) return res;
      }

      if (fnName === 'rpc_adjust_user_farm_essence') {
        const u = getRows('users').find((x) => String(x.user_id) === String(params.p_user_id));
        if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
        const cur = Number(u.farm_essence || 0);
        const next = cur + Number(params.p_delta || 0);
        if (Number(params.p_delta) < 0 && next < 0) {
          return { data: [{ ok: false, new_balance: cur, error: 'INSUFFICIENT_FARM_ESSENCE' }], error: null };
        }
        u.farm_essence = next;
        return { data: [{ ok: true, new_balance: next, error: null }], error: null };
      }

      if (fnName === 'rpc_adjust_user_lt') {
        const u = getRows('users').find((x) => String(x.user_id) === String(params.p_user_id));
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
        const rows = getRows('user_inventory');
        const idx = rows.findIndex((x) => String(x.user_id) === String(params.p_user_id) && String(x.item_id) === String(params.p_item_id));
        const cur = idx >= 0 ? Number(rows[idx].quantity || 0) : 0;
        const delta = Number(params.p_delta || 0);
        const next = cur + delta;
        if (delta < 0 && next < 0) {
          return { data: [{ ok: false, new_qty: cur, error: 'INSUFFICIENT_QTY' }], error: null };
        }
        if (params.p_max_stack !== null && params.p_max_stack !== undefined && delta > 0 && next > Number(params.p_max_stack)) {
          return { data: [{ ok: false, new_qty: cur, error: 'EXCEEDS_MAX_STACK' }], error: null };
        }
        if (idx >= 0) {
          rows[idx].quantity = next;
        } else if (next > 0) {
          rows.push({
            user_id: String(params.p_user_id),
            item_id: String(params.p_item_id),
            item_category: params.p_category || 'consumable',
            quantity: next,
          });
        }
        return { data: [{ ok: true, new_qty: next, error: null }], error: null };
      }

      if (fnName === 'rpc_quanli_atomic_bond_add') {
        const p = getRows('user_pets').find((x) => Number(x.pet_id) === Number(params.p_pet_id));
        if (!p) return { data: null, error: { message: 'PET_NOT_FOUND' } };
        const nextPts = Math.min(Number(params.p_max_pts || 12000), Number(p.affection_points || 0) + Number(params.p_delta || 0));
        p.affection_points = nextPts;
        return { data: nextPts, error: null };
      }

      return { data: null, error: { code: 'PGRST202', message: `Unknown RPC ${fnName}` } };
    },
  };
}

test('1. [CRITICAL #1 & MEDIUM #34a] /linhmach zero double-fatigue (50% & 90% cap) + preserves phapTuong/phapTuongEffects', () => {
  const baseUnit = {
    id: '100000000000000001',
    name: 'ApexHolder',
    petType: 'hon_don_chi_to_long',
    isEvolved: true,
    petRarityKey: 'evolved_supreme',
    baseAtk: 10000,
    baseDef: 4000,
    baseSpd: 2000,
    atk: 10000,
    def: 4000,
    spd: 2000,
    maxHp: 100000,
    powerScore: 50000,
    critRate: 0.25,
    bonusCrit: 0.1,
    ptCritRatePreScaled: true,
    signatureSetBonus: { active: true, tier: 3 },
    phapTuong: { branch_key: 'b1', upgrade_level: 10, is_thai_so: true },
    phapTuongEffects: { active: true, mods: { atkPct: 25, dmgDealtPct: 18 } },
    pet: { pet_type: 'hon_don_chi_to_long', pet_name: 'Hỗn Độn Long', is_evolved: true, rarity_key: 'evolved_supreme' },
  };

  // 50% fatigue: scaled ONCE on capture -> saved -> restored for PvP defense must stay -50% (NOT -75%)
  const fatigued50 = applyFatigueToCombatant(baseUnit, { fatiguePct: 50 });
  assert.equal(fatigued50.atk, 5000);
  assert.equal(fatigued50.maxHp, 50000);
  const snap50 = buildHolderSnapshotUnit(fatigued50, true);
  assert.equal(snap50.fatigueApplied, true);
  assert.deepEqual(snap50.phapTuong, baseUnit.phapTuong);
  assert.deepEqual(snap50.phapTuongEffects, baseUnit.phapTuongEffects);
  assert.equal(snap50.ptCritRatePreScaled, true);
  assert.deepEqual(snap50.signatureSetBonus, baseUnit.signatureSetBonus);

  const def50 = buildDefenderUnitFromSnapshot(snap50);
  assert.equal(def50.atk, 5000, 'Defender at 50% fatigue must NOT suffer double-fatigue (2500)');
  assert.equal(def50.maxHp, 50000, 'Defender HP at 50% fatigue must NOT drop to 25000');
  assert.equal(def50.powerScore, 25000);
  assert.equal(def50.fatiguePct, 50, 'Defender fatigue badge must remain 50%');
  assert.deepEqual(def50.phapTuong, baseUnit.phapTuong);
  assert.deepEqual(def50.phapTuongEffects, baseUnit.phapTuongEffects);

  // 90% cap: must stay 10% stats (-90%), NOT 1% (-99%)
  const fatigued90 = applyFatigueToCombatant(baseUnit, { fatiguePct: 90 });
  const snap90 = buildHolderSnapshotUnit(fatigued90, true);
  const def90 = buildDefenderUnitFromSnapshot(snap90);
  assert.equal(def90.atk, 1000, '90% cap must yield 1000 ATK (NOT 100)');
  assert.equal(def90.maxHp, 10000, '90% cap must yield 10000 HP (NOT 1000)');
  assert.equal(def90.fatiguePct, 90);

  // Legacy DB snapshot (missing fatigueApplied flag, but atk already scaled vs baseAtk) must NOT double-scale
  const legacySnap = { ...snap50 };
  delete legacySnap.fatigueApplied;
  const defLegacy = buildDefenderUnitFromSnapshot(legacySnap);
  assert.equal(defLegacy.atk, 5000, 'Legacy pre-scaled snapshot must NOT double-fatigue');
  assert.equal(defLegacy.maxHp, 50000);

  // Un-fatigued snapshot (fatigueApplied: false) must scale ONCE
  const rawSnap = { ...baseUnit, fatiguePct: 50, fatigueApplied: false };
  const defRaw = buildDefenderUnitFromSnapshot(rawSnap);
  assert.equal(defRaw.atk, 5000);
  assert.equal(defRaw.maxHp, 50000);
});

test('2. [HIGH #14, HIGH #15, MEDIUM #33] /linhmach reset-card 1-min farm block, former party self-attack block & per-user fatigue lock', async () => {
  const u1 = '200000000000000001';
  const u2 = '200000000000000002';
  const tStart = new Date('2026-12-17T01:00:00.000Z'); // 08:00 VN Golden Hour
  const tEnd = new Date('2026-12-17T02:00:00.000Z');

  // HIGH #15: 1-minute & 14-minute mid-hour segments + /explorer forfeit must NOT roll reset card
  const db15 = createMockDb({
    users: [{ user_id: u1, linh_thach: 1000 }],
    spirit_vein_sessions: [{
      session_id: 'sp_farm_test',
      slot_key: '2026-12-17_08_slot_1',
      hour_key: '2026-12-17_08',
      tier_code: 'S+',
      status: 'active',
      lt_per_min: 56,
      holder_leader_id: u1,
      holder_member_ids: [u1],
      captured_at: tStart.toISOString(),
      last_settled_at: tStart.toISOString(),
      ends_at: tEnd.toISOString(),
      total_lt_paid: 0,
    }],
  });

  // 1 minute takeover -> pays LT, 0 reset card rolls
  const seg1m = await settleVeinIncomeSegment(
    db15.state.spirit_vein_sessions[0],
    new Date(tStart.getTime() + 1 * 60000),
    false,
    { supabase: db15, dropRng: () => 0.001 },
  );
  assert.equal(seg1m.minutes, 1);
  assert.equal(seg1m.paidTotal, 56);
  assert.equal(seg1m.resetCardDrops.length, 0, '1-min takeover must NOT drop reset cards');

  // 14 minutes (<15m) -> 0 reset card rolls
  const seg14m = await settleVeinIncomeSegment(
    db15.state.spirit_vein_sessions[0],
    new Date(tStart.getTime() + 15 * 60000),
    false,
    { supabase: db15, dropRng: () => 0.001 },
  );
  assert.equal(seg14m.minutes, 14);
  assert.equal(seg14m.resetCardDrops.length, 0, '14-min segment (<15m) must NOT drop reset cards');

  // 20 minutes with skipResetCardDrop (voluntary /explorer forfeit) -> 0 reset card rolls
  const segForfeit = await settleVeinIncomeSegment(
    db15.state.spirit_vein_sessions[0],
    new Date(tStart.getTime() + 35 * 60000),
    false,
    { supabase: db15, dropRng: () => 0.001, skipResetCardDrop: true },
  );
  assert.equal(segForfeit.minutes, 20);
  assert.equal(segForfeit.resetCardDrops.length, 0, 'Voluntary forfeit must NOT drop reset cards');

  // Genuine >=15m hold takeover -> 1 roll granted
  const seg15m = await settleVeinIncomeSegment(
    db15.state.spirit_vein_sessions[0],
    new Date(tStart.getTime() + (35 + VEIN_RESET_DROP_MIN_HOLD_MINUTES) * 60000),
    false,
    { supabase: db15, dropRng: () => 0.001 },
  );
  assert.equal(seg15m.minutes, VEIN_RESET_DROP_MIN_HOLD_MINUTES);
  assert.equal(seg15m.resetCardDrops.length, 1, 'Genuine >=15m hold on S+ mine grants reset card roll');

  // Final hourly settlement (markSettled=true) even for final 10m -> grants 1 roll
  const finalSettled = await settleExpiredSpiritVeins(new Date(tEnd.getTime() + 1000), {
    supabase: db15,
    dropRng: () => 0.001,
  });
  assert.equal(finalSettled.length, 1);
  assert.equal(finalSettled[0].resetCardDrops.length, 1, 'Final hourly settlement on S+ mine grants reset card roll');

  // MEDIUM #33: Former party member (u2) attacking mine where holder_leader_id=u1, holder_member_ids=[u1, u2] -> BLOCKED
  const db33 = createMockDb({
    users: [{ user_id: u2, username: 'FormerMate', level: 80 }],
    user_pets: [{ pet_id: 501, user_id: u2, pet_name: 'Linh Hồ', pet_type: 'hoa_thach_nham_nham', is_active: true, status: 'ready' }],
    spirit_vein_sessions: [{
      session_id: 'v_hold_33',
      slot_key: '2026-12-17_08_slot_1',
      hour_key: '2026-12-17_08',
      tier_group: 'low',
      tier_code: 'F',
      boss_id: 'vein_mine_f',
      boss_name: 'Boss F',
      boss_power: 25000,
      lt_per_min: 6,
      starts_at: tStart.toISOString(),
      ends_at: tEnd.toISOString(),
      holder_leader_id: u1,
      holder_member_ids: [u1, u2],
      holder_snapshot: [],
      status: 'active',
    }],
  });
  try {
    __setSupabaseMockForSpiritVein(db33);
    const selfAtk = await challengeSpiritVein(u2, 1, { now: new Date(tStart.getTime() + 5 * 60000), forceOpen: true });
    assert.equal(selfAtk.success, false);
    assert.equal(selfAtk.error, 'ALREADY_HOLDING_VEIN', 'Former party member must be blocked from attacking own held mine');
  } finally {
    __setSupabaseMockForSpiritVein(undefined);
  }

  // HIGH #14: Structural verification that challengeSpiritVein acquires outer per-user lock before vein slot lock & re-reads fresh fatigue
  const veinSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/spiritVeinService.js'), 'utf8');
  assert.match(veinSrc, /withGlobalUserLock\(lockedMemberIds,\s*async\s*\(\)\s*=>/, 'challengeSpiritVein must lock per-user around vein battle & fatigue update');
  assert.match(veinSrc, /const \{ data: freshFatRows \} = await supabase[\s\S]{0,200}spirit_vein_fatigue/, 'challengeSpiritVein must re-read fresh spirit_vein_fatigue before upserting');
  assert.match(veinSrc, /forfeitUserSpiritVeinsForExplorer[\s\S]{0,700}skipResetCardDrop:\s*true/, 'forfeitUserSpiritVeinsForExplorer must pass skipResetCardDrop: true');
});

test('3. [HIGH #4, HIGH #13, MEDIUM #34b] /explorer single explorerDelta, exp.pet_id bond target & sole unique pet revive is_active: true', async () => {
  // HIGH #4: startExpedition must NOT emit explorerDelta; claimExpedition emits it on survived & died
  const expSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/explorerService.js'), 'utf8');
  const startIdx = expSrc.indexOf('export async function startExpedition');
  const claimIdx = expSrc.indexOf('export async function claimExpedition');
  assert.ok(startIdx > 0 && claimIdx > startIdx);
  const startBody = expSrc.slice(startIdx, claimIdx);
  assert.doesNotMatch(startBody, /explorerDelta/, 'startExpedition must NOT increment explorerDelta');
  const claimBody = expSrc.slice(claimIdx);
  const claimMatches = claimBody.match(/explorerDelta:\s*1/g) || [];
  assert.equal(claimMatches.length, 2, 'claimExpedition must emit explorerDelta: 1 on both survived and died branches');

  // HIGH #13: Swapping active pet while exploring must NOT steal or alter exp.pet_id bond buffs or bond points
  const uid = '300000000000000001';
  const now = new Date('2026-12-17T12:00:00.000Z');
  const startedAt = new Date(now.getTime() - 4 * 3600000).toISOString();
  const endsAt = new Date(now.getTime() - 60000).toISOString();

  // Case A: exp.pet_id = 101 (Tier 1, +1.5% LT) while active pet swapped to 102 (Tier 10, +15% LT)
  const dbA = createMockDb({
    users: [{ user_id: uid, username: 'SwapTester', level: 80, linh_thach: 1000, avatar_frame: null, background_url: null }],
    user_pets: [
      { pet_id: 101, user_id: uid, pet_name: 'SubPet', pet_type: 'hoa_thach_nham_nham', is_active: false, status: 'exploring', affection_points: 0, affection_tier: 1 },
      { pet_id: 102, user_id: uid, pet_name: 'MaxActive', pet_type: 'hon_don_chi_to_long', is_active: true, is_evolved: true, status: 'ready', affection_points: 12000, affection_tier: 10 },
    ],
    explorer_expeditions: [{
      expedition_id: 901,
      user_id: uid,
      status: 'active',
      map_id: 'map_01_truc_lam',
      duration_hours: 3,
      pet_id: '101',
      pet_type: 'hoa_thach_nham_nham',
      pet_name: 'SubPet',
      pet_power: 50000,
      map_power: 10000,
      food_item_id: null,
      locked_equip_ids: [],
      locked_domain_ids: [],
      started_at: startedAt,
      ends_at: endsAt,
    }],
  });

  // Case B: exp.pet_id = 102 (Tier 10, +15% LT, status='exploring') while active pet swapped to 101 (Tier 1, +1.5% LT)
  const dbB = createMockDb({
    users: [{ user_id: uid, username: 'SwapTester', level: 80, linh_thach: 1000, avatar_frame: null, background_url: null }],
    user_pets: [
      { pet_id: 101, user_id: uid, pet_name: 'LowActive', pet_type: 'hoa_thach_nham_nham', is_active: true, status: 'ready', affection_points: 0, affection_tier: 1 },
      { pet_id: 102, user_id: uid, pet_name: 'MaxExploring', pet_type: 'hon_don_chi_to_long', is_active: false, is_evolved: true, status: 'exploring', affection_points: 12000, affection_tier: 10 },
    ],
    explorer_expeditions: [{
      expedition_id: 902,
      user_id: uid,
      status: 'active',
      map_id: 'map_01_truc_lam',
      duration_hours: 3,
      pet_id: '102',
      pet_type: 'hon_don_chi_to_long',
      pet_name: 'MaxExploring',
      pet_power: 50000,
      map_power: 10000,
      food_item_id: null,
      locked_equip_ids: [],
      locked_domain_ids: [],
      started_at: startedAt,
      ends_at: endsAt,
    }],
  });

  try {
    __setSupabaseMockForExplorer(dbA);
    __setSupabaseMockForPetBond(dbA);
    const resA = await claimExpedition(uid, { now, rng: () => 0.5, forceOutcome: 'survive' });
    assert.equal(resA.success, true);
    const pet101After = dbA.state.user_pets.find((p) => p.pet_id === 101);
    const pet102After = dbA.state.user_pets.find((p) => p.pet_id === 102);
    assert.equal(pet101After.affection_points, 14, 'Exploring pet (exp.pet_id=101) must receive +14 combat bond points');
    assert.equal(pet102After.affection_points, 12000, 'Swapped-in active pet (102) must NOT receive explorer bond points');

    __setSupabaseMockForExplorer(dbB);
    __setSupabaseMockForPetBond(dbB);
    const resB = await claimExpedition(uid, { now, rng: () => 0.5, forceOutcome: 'survive' });
    assert.equal(resB.success, true);
    assert.ok(
      resB.outcome.earnedLt > resA.outcome.earnedLt,
      `Exploring Tier 10 pet must earn more LT (${resB.outcome.earnedLt}) than exploring Tier 1 pet (${resA.outcome.earnedLt}) regardless of active pet swap`,
    );

    // MEDIUM #34b: Sole unique pet injured (is_active: false) -> revive sets is_active: true
    const dbSole = createMockDb({
      users: [{ user_id: uid, username: 'SoleUnique', level: 80 }],
      user_pets: [{ pet_id: 201, user_id: uid, pet_name: 'Hỗn Độn Long', pet_type: 'hon_don_chi_to_long', is_unique: true, is_active: false, status: 'injured' }],
      user_inventory: [{ user_id: uid, item_id: 'explorer_revive_elixir', item_category: 'consumable', quantity: 1 }],
    });
    __setSupabaseMockForExplorer(dbSole);
    const revSole = await reviveInjuredUniquePet(uid);
    assert.equal(revSole.success, true);
    assert.equal(revSole.activated, true);
    assert.equal(dbSole.state.user_pets[0].status, 'ready');
    assert.equal(dbSole.state.user_pets[0].is_active, true, 'Reviving sole injured unique pet must restore is_active: true');

    // When another pet is already active, reviving injured unique pet must NOT create duplicate is_active: true
    const dbTwo = createMockDb({
      users: [{ user_id: uid, username: 'TwoPets', level: 80 }],
      user_pets: [
        { pet_id: 201, user_id: uid, pet_name: 'Hỗn Độn Long', pet_type: 'hon_don_chi_to_long', is_unique: true, is_active: false, status: 'injured' },
        { pet_id: 202, user_id: uid, pet_name: 'Pet B', pet_type: 'hoa_thach_nham_nham', is_unique: false, is_active: true, status: 'ready' },
      ],
      user_inventory: [{ user_id: uid, item_id: 'explorer_revive_elixir', item_category: 'consumable', quantity: 1 }],
    });
    __setSupabaseMockForExplorer(dbTwo);
    const revTwo = await reviveInjuredUniquePet(uid);
    assert.equal(revTwo.success, true);
    assert.equal(revTwo.activated, false);
    assert.equal(dbTwo.state.user_pets.find((p) => p.pet_id === 201).status, 'ready');
    assert.equal(dbTwo.state.user_pets.find((p) => p.pet_id === 201).is_active, false);
  } finally {
    __setSupabaseMockForExplorer(undefined);
    __setSupabaseMockForPetBond(undefined);
  }
});

test('4. [HIGH #8, HIGH #10, MEDIUM #29 farm, MEDIUM #30, LOW #37] /farm & /exchange atomic essence, slot rollback, auto-protect bounds, growth med guard & pet busy auto-farm block', async () => {
  const uid = '400000000000000001';
  const t0 = new Date('2026-12-17T00:00:00.000Z');

  // HIGH #10: Safe-to-mature & already-wilted plots must NOT burn farm_protect_card
  // (a) seed_linh_thao: growth=6h, care_count=1 -> mature=5h30m, last_cared=1h03m -> wilt=5h33m (> matureMs!)
  const safePlot = {
    seed_id: 'seed_linh_thao',
    status: 'growing',
    planted_at: t0.toISOString(),
    last_cared_at: new Date(t0.getTime() + 63 * 60000).toISOString(),
    care_count: 1,
    protected_this_cycle: false,
  };
  const safeEv = evaluateFarmAutoProtect(safePlot, 1, new Date(t0.getTime() + (5 * 60 + 29) * 60000));
  assert.equal(safeEv.shouldProtect, false, 'Safe-to-mature plot (wiltDeadline >= matureMs) must NOT burn farm_protect_card');

  // (b) seed_than_moc: growth=24h, wilt=12h; checked at t=17h (already wilted by 5h!)
  const wiltedPlot = {
    seed_id: 'seed_than_moc',
    status: 'growing',
    planted_at: t0.toISOString(),
    last_cared_at: t0.toISOString(),
    care_count: 0,
    protected_this_cycle: false,
  };
  const wiltedEv = evaluateFarmAutoProtect(wiltedPlot, 1, new Date(t0.getTime() + 17 * 3600000));
  assert.equal(wiltedEv.shouldProtect, false, 'Already-wilted plot (remWiltMs <= 0) must NOT burn farm_protect_card');

  // (c) Valid near-wilt plot (3m before 4.5h wilt, < 6h mature) -> SHOULD protect
  const nearWiltPlot = {
    seed_id: 'seed_linh_thao',
    status: 'growing',
    planted_at: t0.toISOString(),
    last_cared_at: t0.toISOString(),
    care_count: 0,
    protected_this_cycle: false,
  };
  const validEv = evaluateFarmAutoProtect(nearWiltPlot, 1, new Date(t0.getTime() + 4.5 * 3600000 - 3 * 60000));
  assert.equal(validEv.shouldProtect, true, 'Legitimate near-wilt plot (<5m) must trigger farm_protect_card');

  // HIGH #8: /exchange uses rpc_adjust_user_farm_essence & checks/rolls back farm_slot DB error
  const dbEx = createMockDb(
    {
      users: [{ user_id: uid, linh_thach: 500, farm_essence: 500, farm_slots_unlocked: 4, level: 50 }],
      user_farm_plots: [],
    },
    {
      hooks: {
        users({ op, payload }) {
          if (op === 'update' && payload.farm_slots_unlocked !== undefined) {
            return { data: null, error: { message: 'SIMULATED_SLOT_UPDATE_FAIL' } };
          }
          return null;
        },
      },
    },
  );
  await assert.rejects(
    () => buyExchangeItem(uid, 'farm_slot_unlock', 1, { supabase: dbEx, now: t0 }),
    /SIMULATED_SLOT_UPDATE_FAIL/,
    'farm_slot update error must be checked and thrown',
  );
  assert.equal(dbEx.state.users[0].farm_essence, 500, 'farm_essence must be atomically refunded on farm_slot DB failure');
  const essenceRpcs = dbEx.rpcCalls.filter((c) => c.fnName === 'rpc_adjust_user_farm_essence');
  assert.equal(essenceRpcs.length, 2, 'farm_slot failure must perform atomic deduct + atomic refund RPC');

  // /exchange linh_thach uses atomic farm_essence RPC
  const dbExLt = createMockDb({
    users: [{ user_id: uid, linh_thach: 500, farm_essence: 200, farm_slots_unlocked: 4, level: 50 }],
  });
  const exLtRes = await buyExchangeItem(uid, 'exchange_lt_500', 1, { supabase: dbExLt, now: t0 });
  assert.equal(exLtRes.success, true);
  assert.equal(dbExLt.state.users[0].farm_essence, 80);
  assert.ok(
    dbExLt.rpcCalls.some((c) => c.fnName === 'rpc_adjust_user_farm_essence' && c.params.p_delta === -120),
    '/exchange linh_thach must use rpc_adjust_user_farm_essence',
  );

  // LOW #37: harvestAllPlots credits farm_essence via rpc_adjust_user_farm_essence
  const dbHarv = createMockDb({
    users: [{ user_id: uid, linh_thach: 500, farm_essence: 10, farm_slots_unlocked: 4, level: 50 }],
    user_farm_plots: [{
      id: 1,
      user_id: uid,
      slot_index: 1,
      plot_type: 'linh_dien',
      seed_id: 'seed_linh_thao',
      status: 'growing',
      planted_at: new Date(t0.getTime() - 7 * 3600000).toISOString(),
      last_cared_at: new Date(t0.getTime() - 3 * 3600000).toISOString(),
      care_count: 1,
    }],
  });
  const harvRes = await harvestAllPlots(uid, { supabase: dbHarv, now: t0 });
  assert.equal(harvRes.success, true);
  assert.ok(
    dbHarv.rpcCalls.some((c) => c.fnName === 'rpc_adjust_user_farm_essence' && c.params.p_delta > 0),
    'harvestAllPlots must credit farm_essence via rpc_adjust_user_farm_essence',
  );

  // MEDIUM #30: useFarmGrowthMed double-use on empty farm must NOT waste 2nd item
  const dbMed = createMockDb({
    users: [{ user_id: uid, linh_thach: 500, farm_slots_unlocked: 4, farm_growth_med_active: false }],
    user_farm_plots: [],
    user_inventory: [{ user_id: uid, item_id: 'farm_growth_med', item_category: 'consumable', quantity: 2 }],
  });
  const m1 = await useFarmGrowthMed(uid, { supabase: dbMed, now: t0 });
  assert.equal(m1.success, true);
  assert.equal(dbMed.state.users[0].farm_growth_med_active, true);
  assert.equal(dbMed.state.user_inventory[0].quantity, 1);

  const m2 = await useFarmGrowthMed(uid, { supabase: dbMed, now: t0 });
  assert.equal(m2.success, false);
  assert.equal(m2.error, 'ALREADY_ACTIVE', '2nd useFarmGrowthMed on empty farm must reject ALREADY_ACTIVE');
  assert.equal(dbMed.state.user_inventory[0].quantity, 1, '2nd useFarmGrowthMed must NOT consume item');

  // MEDIUM #29 (farm Step 4): exploring & injured Tier 10 pets must NOT auto-harvest /farm
  for (const busyStatus of ['exploring', 'injured']) {
    const dbAuto = createMockDb({
      users: [{ user_id: uid, linh_thach: 500, farm_essence: 0, farm_slots_unlocked: 4, farm_auto_until: null }],
      user_pets: [{
        pet_id: 701,
        user_id: uid,
        pet_name: 'BusyApex',
        pet_type: 'hon_don_chi_to_long',
        is_active: true,
        is_evolved: true,
        status: busyStatus,
        affection_points: 12000,
        affection_tier: 10,
      }],
      user_farm_plots: [{
        id: 10,
        user_id: uid,
        slot_index: 1,
        plot_type: 'linh_dien',
        seed_id: 'seed_linh_thao',
        status: 'growing',
        planted_at: new Date(t0.getTime() - 7 * 3600000).toISOString(),
        last_cared_at: new Date(t0.getTime() - 3 * 3600000).toISOString(),
        care_count: 1,
        protected_this_cycle: false,
      }],
    });
    const autoRes = await runFarmAutoProtectAndAutomation({ supabase: dbAuto, now: t0, userIds: [uid] });
    assert.equal(autoRes, null, `Pet with status=${busyStatus} must NOT auto-harvest /farm`);
    assert.equal(dbAuto.state.user_farm_plots[0].seed_id, 'seed_linh_thao', `Plot must remain unharvested when pet is ${busyStatus}`);
  }
});

test('5. [HIGH #9, MEDIUM #31, MEDIUM #32, LOW #37] /luyendan auto-protect lower bound, expired-lock free repair, harvestBatch CAS & atomic essence', async () => {
  const uid = '500000000000000001';
  const now = new Date('2026-12-17T12:00:00.000Z');

  // HIGH #9: evaluateAlchemyAutoProtect must reject already-burned furnaces (burnMs <= nowMs)
  const burned24h = evaluateAlchemyAutoProtect({
    status: 'brewing',
    recipe_id: 'pill_t1',
    burn_at: new Date(now.getTime() - 24 * 3600000).toISOString(),
    protected_this_cycle: false,
  }, 1, now);
  assert.equal(burned24h.shouldProtect, false, '24h overdue burned furnace must NOT consume alchemy_protect_card');

  const burned1m = evaluateAlchemyAutoProtect({
    status: 'brewing',
    recipe_id: 'pill_t1',
    burn_at: new Date(now.getTime() - 60000).toISOString(),
    protected_this_cycle: false,
  }, 1, now);
  assert.equal(burned1m.shouldProtect, false, '1m overdue burned furnace must NOT consume alchemy_protect_card');

  const exactBurn = evaluateAlchemyAutoProtect({
    status: 'brewing',
    recipe_id: 'pill_t1',
    burn_at: now.toISOString(),
    protected_this_cycle: false,
  }, 1, now);
  assert.equal(exactBurn.shouldProtect, false, 'Exact burn_at === now must NOT consume alchemy_protect_card');

  const validNearBurn = evaluateAlchemyAutoProtect({
    status: 'brewing',
    recipe_id: 'pill_t1',
    burn_at: new Date(now.getTime() + 2 * 60000).toISOString(),
    protected_this_cycle: false,
  }, 1, now);
  assert.equal(validNearBurn.shouldProtect, true, '2m before burn must trigger alchemy_protect_card');

  // MEDIUM #31: repairFurnace must NOT charge 300 LT for burned slots whose 4h lock already expired (>4h)
  const dbRep = createMockDb({
    users: [{ user_id: uid, username: 'AlchTester', level: 50, linh_thach: 1000, farm_essence: 100 }],
    user_alchemy_profiles: [{ user_id: uid, furnace_level: 1, slot2_unlocked: true, batches_today: 1, batches_date: '2026-12-17' }],
    user_alchemy_furnaces: [
      {
        user_id: uid,
        slot_index: 1,
        status: 'brewing',
        recipe_id: 'pill_t1',
        started_at: new Date(now.getTime() - 7 * 3600000).toISOString(),
        ready_at: new Date(now.getTime() - 6 * 3600000).toISOString(),
        burn_at: new Date(now.getTime() - 5 * 3600000).toISOString(), // >4h lock expired!
      },
      {
        user_id: uid,
        slot_index: 2,
        status: 'idle',
        recipe_id: null,
      },
    ],
  });
  try {
    __setSupabaseMockForAlchemy(dbRep);
    const repRes = await repairFurnace(uid, { now });
    assert.equal(repRes.success, true);
    assert.equal(dbRep.state.users[0].linh_thach, 1030, 'Expired-lock (>4h) burned slot must charge 0 LT and award +30 LT ash');
    assert.equal(dbRep.state.user_alchemy_furnaces[0].status, 'idle');

    // MEDIUM #32: harvestBatch atomic `.eq('status','brewing')` CAS blocks concurrent cross-node double-harvest
    let casIntercepted = false;
    const dbCas = createMockDb(
      {
        users: [{ user_id: uid, username: 'CasTester', level: 50, exp: 0, linh_thach: 1000, farm_essence: 100 }],
        user_alchemy_profiles: [{ user_id: uid, furnace_level: 1, slot2_unlocked: false, batches_today: 1, batches_date: '2026-12-17', total_batches_completed: 0 }],
        user_alchemy_furnaces: [
          {
            user_id: uid,
            slot_index: 1,
            status: 'brewing',
            recipe_id: 'pill_t1',
            started_at: new Date(now.getTime() - 70 * 60000).toISOString(),
            ready_at: new Date(now.getTime() - 10 * 60000).toISOString(),
            burn_at: new Date(now.getTime() + 10 * 60000).toISOString(),
          },
          { user_id: uid, slot_index: 2, status: 'idle', recipe_id: null },
        ],
      },
      {
        hooks: {
          user_alchemy_furnaces({ op, filters, state }) {
            // Simulate another node flipping status -> 'idle' right before our CAS update runs
            if (op === 'update' && !casIntercepted) {
              const hasBrewingCas = filters.some((f) => f.kind === 'eq' && f.col === 'status' && f.val === 'brewing');
              assert.equal(hasBrewingCas, true, 'harvestBatch MUST include .eq("status", "brewing") CAS filter');
              casIntercepted = true;
              state.user_alchemy_furnaces[0].status = 'idle';
              state.user_alchemy_furnaces[0].recipe_id = null;
            }
            return null;
          },
        },
      },
    );
    __setSupabaseMockForAlchemy(dbCas);
    const casRes = await harvestBatch(uid, { now, rng: () => 0.5 });
    assert.equal(casIntercepted, true);
    assert.equal(casRes.success, false, 'CAS conflict in harvestBatch must reject cleanly');
    assert.equal(dbCas.state.users[0].linh_thach, 1000, 'CAS conflict must credit 0 LT');
    assert.equal(dbCas.state.users[0].exp, 0, 'CAS conflict must credit 0 EXP');

    // LOW #37: startBrew with essence recipe uses rpc_adjust_user_farm_essence
    const dbEss = createMockDb({
      users: [{ user_id: uid, username: 'EssBrewer', level: 50, linh_thach: 5000, farm_essence: 100 }],
      user_alchemy_profiles: [{ user_id: uid, furnace_level: 1, slot2_unlocked: false, batches_today: 0, batches_date: '2026-12-17' }],
      user_alchemy_furnaces: [
        { user_id: uid, slot_index: 1, status: 'idle', recipe_id: null },
        { user_id: uid, slot_index: 2, status: 'idle', recipe_id: null },
      ],
    });
    __setSupabaseMockForAlchemy(dbEss);
    const brewRes = await startBrew(uid, 'pill_ess_1', { now });
    assert.equal(brewRes.success, true);
    assert.ok(
      dbEss.rpcCalls.some((c) => c.fnName === 'rpc_adjust_user_farm_essence' && c.params.p_delta < 0),
      'startBrew essence deduction must call rpc_adjust_user_farm_essence',
    );
  } finally {
    __setSupabaseMockForAlchemy(undefined);
    __resetAlchemyTestStore(null);
  }
});

test('6. [HIGH #11, MEDIUM #29 petBond/petChat, LOW #37] /pet chat-first preserves Tier 4+ 1st-daily gift, blocks injured pets & atomic essence gift', async () => {
  const uidSample = '600000000000000001';
  const uidAi = '600000000000000002';
  const uidInjured = '600000000000000003';
  const uidExploring = '600000000000000004';
  const t0 = new Date('2026-12-17T03:00:00.000Z');

  try {
    __resetPetBondTestStore({
      [uidSample]: {
        username: 'SampleChatter',
        linh_thach: 1000,
        pets: [{ pet_id: 1, pet_type: 'linh_mieu_hoa_tien', is_active: true, affection_points: 1200, status: 'ready' }],
      },
      [uidAi]: {
        username: 'AiChatter',
        linh_thach: 1000,
        pets: [{ pet_id: 2, pet_type: 'hon_don_chi_to_long', is_active: true, is_evolved: true, affection_points: 2000, status: 'ready' }],
      },
      '600000000000000005': {
        username: 'EightChatUser',
        linh_thach: 1000,
        pets: [{
          pet_id: 5,
          pet_type: 'linh_mieu_hoa_tien',
          is_active: true,
          affection_points: 1200,
          daily_interact_date: '2026-12-17',
          daily_interact_count: 8,
          daily_companion_reward_date: null,
          status: 'ready',
        }],
      },
      [uidInjured]: {
        username: 'InjuredOwner',
        linh_thach: 1000,
        farm_essence: 50,
        pets: [{ pet_id: 3, pet_type: 'hon_don_chi_to_long', is_active: true, is_evolved: true, affection_points: 2000, status: 'injured' }],
      },
      [uidExploring]: {
        username: 'ExploringOwner',
        linh_thach: 1000,
        pets: [{ pet_id: 4, pet_type: 'hon_don_chi_to_long', is_active: true, is_evolved: true, affection_points: 12000, status: 'exploring' }],
      },
    });

    // HIGH #11 (a): Epic Tier 4+ chats first (sample mode) -> Pat after 35s STILL receives 1st-daily Companion Gift
    const chatS = await preparePetAiChat(uidSample, 'Chào bé mèo!', { now: t0 });
    assert.equal(chatS.mode, 'sample');
    assert.equal(__getPetBondTestState(uidSample).pets[0].daily_interact_count, 1);
    const patS = await interactWithPet(uidSample, 'pat', { now: new Date(t0.getTime() + 35000), rng: () => 0.5 });
    assert.equal(patS.success, true);
    assert.ok(patS.companion_gift, 'Chatting first (sample) must NOT forfeit Tier 4+ 1st-daily Companion Gift');
    assert.ok(patS.companion_gift.ltGained >= 300);

    // 2nd Pat on same day must NOT double-grant gift
    const patS2 = await interactWithPet(uidSample, 'hug', { now: new Date(t0.getTime() + 75000), rng: () => 0.5 });
    assert.equal(patS2.companion_gift, null, 'Companion gift must remain strictly 1/day');

    // HIGH #11 (b): Unique Tier 4+ chats first (AI mode) -> Hug after 35s STILL receives 1st-daily Companion Gift
    const prepAi = await preparePetAiChat(uidAi, 'Chào rồng!', { now: t0 });
    assert.equal(prepAi.mode, 'ai');
    const saveAi = await savePetAiChatReply(uidAi, { userMessage: 'Chào rồng!', petReply: '*Khẽ gầm vang* "Ta đây."', usedAi: true }, { now: t0 });
    assert.equal(saveAi.success, true);
    assert.equal(__getPetBondTestState(uidAi).pets[0].daily_interact_count, 1);
    const hugAi = await interactWithPet(uidAi, 'hug', { now: new Date(t0.getTime() + 35000), rng: () => 0.5 });
    assert.ok(hugAi.companion_gift, 'Chatting first (AI) must NOT forfeit Tier 4+ 1st-daily Companion Gift');

    // HIGH #11 (c): Even after 8 chats (dailyCapReached=true), interactWithPet still grants 1st-daily gift ONCE
    const patAfter8 = await interactWithPet('600000000000000005', 'pat', { now: new Date(t0.getTime() + 35000), rng: () => 0.5 });
    assert.ok(patAfter8.companion_gift, 'Even after 8 chats (dailyCapReached), 1st-daily Companion Gift must not be forfeited');
    const patAfter8Dup = await interactWithPet('600000000000000005', 'hug', { now: new Date(t0.getTime() + 75000), rng: () => 0.5 });
    assert.equal(patAfter8Dup.companion_gift, null, '2nd interact after dailyCapReached gift must not double-grant');

    // MEDIUM #29: Injured pet blocked from /pet gift, savePetAiChatReply, and getActivePetBondBuffs
    const giftInj = await giftToPet(uidInjured, 'farm_essence', 5, { now: t0 });
    assert.equal(giftInj.success, false);
    assert.equal(giftInj.error, 'PET_INJURED', 'Injured pet must be blocked from /pet gift');
    assert.equal(__getPetBondTestState(uidInjured).user.farm_essence, 50, 'Blocked gift must consume 0 essence');

    const aiInj = await savePetAiChatReply(uidInjured, { userMessage: 'Xin chào', petReply: '*Gật đầu* "Ồ"', usedAi: true }, { now: t0 });
    assert.equal(aiInj.success, false);
    assert.equal(aiInj.error, 'PET_INJURED', 'Injured pet must be blocked from savePetAiChatReply');

    const buffInj = await getActivePetBondBuffs(uidInjured);
    assert.equal(buffInj.hasPet, false, 'Injured pet must return empty bond buffs');
    assert.equal(buffInj.buffs.allSourceLtPct, 0);

    // Exploring pet keeps bond buffs by default (for /explorer), excluded only when excludeExploring: true
    const buffExpDefault = await getActivePetBondBuffs(uidExploring);
    assert.equal(buffExpDefault.hasPet, true, 'Exploring pet must retain bond buffs by default');
    assert.ok(buffExpDefault.buffs.allSourceLtPct > 0);
    const buffExpExcluded = await getActivePetBondBuffs(uidExploring, { excludeExploring: true });
    assert.equal(buffExpExcluded.hasPet, false, 'excludeExploring: true must filter out exploring pet');

    // LOW #37: giftToPet with farm_essence in DB mode uses rpc_adjust_user_farm_essence
    const uidDb = '600000000000000009';
    const dbGift = createMockDb({
      users: [{ user_id: uidDb, username: 'GiftDbUser', linh_thach: 500, farm_essence: 20, red_gold_crystals: 0 }],
      user_pets: [{ pet_id: 909, user_id: uidDb, pet_name: 'Fox', pet_type: 'hoa_thach_nham_nham', is_active: true, status: 'ready', affection_points: 10 }],
    });
    __setSupabaseMockForPetBond(dbGift);
    const giftDbRes = await giftToPet(uidDb, 'farm_essence', 5, { now: t0 });
    assert.equal(giftDbRes.success, true);
    assert.equal(dbGift.state.users[0].farm_essence, 15);
    assert.ok(
      dbGift.rpcCalls.some((c) => c.fnName === 'rpc_adjust_user_farm_essence' && c.params.p_delta === -5),
      'giftToPet(farm_essence) must call rpc_adjust_user_farm_essence',
    );
  } finally {
    __resetPetBondTestStore(null);
    __setSupabaseMockForPetBond(undefined);
  }
});
