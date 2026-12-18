import test from 'node:test';
import assert from 'node:assert/strict';

import * as sigSvc from '../../src/services/signatureRelicService.js';
import {
  autoRollGacha,
  __setSupabaseMockForEconomy,
} from '../../src/services/economyService.js';
import { VE_CAU_TRAN_CONSUMABLE } from '../../src/data/v26PhapTuongCatalog.js';

function createPaB2MockSupabase(seed = {}, opts = {}) {
  const enableRpc = opts.enableRpc === true;
  let nextRowId = 1000;
  const tables = {
    users: (seed.users || []).map((r) => ({ ...r })),
    user_pets: (seed.user_pets || []).map((r) => ({ ...r })),
    user_pet_items: (seed.user_pet_items || []).map((r) => ({ ...r })),
    user_domains: (seed.user_domains || []).map((r) => ({ ...r })),
    user_inventory: (seed.user_inventory || []).map((r) => ({ ...r })),
    signature_lt_ticket_daily: (seed.signature_lt_ticket_daily || []).map((r) => ({ ...r })),
  };

  function makeQuery(tableName) {
    const filters = [];
    let op = 'select';
    let payload = null;
    let wantSingle = false;
    let wantMaybeSingle = false;

    const matches = (row) => filters.every((f) => {
      if (f.op === 'eq') return String(row[f.col]) === String(f.val);
      if (f.op === 'in') return f.val.map(String).includes(String(row[f.col]));
      if (f.op === 'is') return f.val === null ? (row[f.col] === null || row[f.col] === undefined) : row[f.col] === f.val;
      return true;
    });

    const exec = async () => {
      if (!tables[tableName]) tables[tableName] = [];
      const rows = tables[tableName];

      if (op === 'select') {
        const matched = rows.filter(matches).map((r) => ({ ...r }));
        if (wantMaybeSingle || wantSingle) return { data: matched[0] || null, error: null };
        return { data: matched, error: null };
      }

      if (op === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const added = [];
        for (const item of items) {
          if (tableName === 'signature_lt_ticket_daily') {
            const dup = rows.find((r) => String(r.user_id) === String(item.user_id) && String(r.vn_date) === String(item.vn_date));
            if (dup) {
              return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "signature_lt_ticket_daily_pkey"' } };
            }
          }
          const rec = { id: item.id ?? (++nextRowId), ...item };
          rows.push(rec);
          added.push({ ...rec });
        }
        if (wantMaybeSingle || wantSingle) return { data: added[0] || null, error: null };
        return { data: added, error: null };
      }

      if (op === 'update') {
        const updated = [];
        for (const row of rows) {
          if (matches(row)) {
            Object.assign(row, payload);
            updated.push({ ...row });
          }
        }
        if (wantMaybeSingle || wantSingle) return { data: updated[0] || null, error: null };
        return { data: updated, error: null };
      }

      return { data: [], error: null };
    };

    const q = {
      select() { return q; },
      insert(v) { op = 'insert'; payload = v; return q; },
      update(v) { op = 'update'; payload = v; return q; },
      eq(col, val) { filters.push({ op: 'eq', col, val }); return q; },
      in(col, val) { filters.push({ op: 'in', col, val }); return q; },
      is(col, val) { filters.push({ op: 'is', col, val }); return q; },
      limit() { return q; },
      order() { return q; },
      single() { wantSingle = true; return exec(); },
      maybeSingle() { wantMaybeSingle = true; return exec(); },
      then(resolve, reject) { return exec().then(resolve, reject); },
    };
    return q;
  }

  return {
    tables,
    from: (tableName) => makeQuery(tableName),
    async rpc(fnName, params = {}) {
      if (enableRpc && fnName === 'rpc_consume_signature_lt_ticket_daily') {
        const uid = String(params.p_user_id);
        const vnDate = String(params.p_vn_date);
        const qty = Number(params.p_qty);
        const cap = Number(params.p_cap ?? 15);
        if (!Number.isInteger(qty) || qty <= 0) {
          return { data: [{ ok: false, bought_today: 0, remaining: Math.max(0, cap), error: 'INVALID_QTY' }], error: null };
        }
        let row = tables.signature_lt_ticket_daily.find((r) => String(r.user_id) === uid && String(r.vn_date) === vnDate);
        if (!row) {
          row = { user_id: uid, vn_date: vnDate, bought_today: 0, updated_at: new Date().toISOString() };
          tables.signature_lt_ticket_daily.push(row);
        }
        if (row.bought_today + qty > cap) {
          return {
            data: [{ ok: false, bought_today: row.bought_today, remaining: Math.max(0, cap - row.bought_today), error: 'DAILY_LT_TICKET_CAP_EXCEEDED' }],
            error: null,
          };
        }
        row.bought_today += qty;
        row.updated_at = new Date().toISOString();
        return {
          data: [{ ok: true, bought_today: row.bought_today, remaining: Math.max(0, cap - row.bought_today), error: null }],
          error: null,
        };
      }
      return { data: null, error: { code: 'PGRST202', message: `Could not find the function ${fnName}` } };
    },
  };
}

test('PA B2 constants, getEffectiveSignaturePricing(), and v26PhapTuongCatalog cleanup', () => {
  assert.equal(sigSvc.SIGNATURE_LT_PER_TICKET, 225);
  assert.equal(sigSvc.SIGNATURE_LT_10X_COST, 2000);
  assert.equal(sigSvc.SIGNATURE_LT_15_BUNDLE_COST, 3375);
  assert.equal(sigSvc.SIGNATURE_LT_TICKET_DAILY_CAP, 15);

  assert.equal(typeof sigSvc.getEffectiveSignaturePricing, 'function');
  const pricing = sigSvc.getEffectiveSignaturePricing();
  assert.equal(pricing.ltPerTicket, 225);
  assert.equal(pricing.lt10xCost, 2000);
  assert.equal(pricing.lt15BundleCost, 3375);
  assert.equal(pricing.dailyLtTicketCap, 15);

  assert.equal(VE_CAU_TRAN_CONSUMABLE.price, 225);
  assert.doesNotMatch(VE_CAU_TRAN_CONSUMABLE.description, /116|1\.044|2 TT/);
  assert.match(VE_CAU_TRAN_CONSUMABLE.description, /225 LT/);
  assert.match(VE_CAU_TRAN_CONSUMABLE.description, /2\.000 LT/);
  assert.match(VE_CAU_TRAN_CONSUMABLE.description, /3 TT = 15 Vé/);
});

test('Review Focus #2: buySignatureTickets enforces 15 Vé/ngày LT cap (CAS fallback + RPC) while TT stays uncapped', async () => {
  for (const enableRpc of [false, true]) {
    const uid = `9000000000310500${enableRpc ? '1' : '0'}`;
    const day1Ms = Date.UTC(2026, 11, 18, 5, 0, 0); // 2026-12-18 12:00 VN
    const day2Ms = Date.UTC(2026, 11, 18, 17, 1, 0); // 2026-12-19 00:01 VN
    const db = createPaB2MockSupabase({
      users: [{
        user_id: uid,
        linh_thach: 50000,
        red_gold_crystals: 30,
        signature_tickets: 0,
        signature_pity: 0,
        signature_wishlist_pet: 'hong_mong_cuu_vy_tien',
      }],
    }, { enableRpc });

    sigSvc.__setSupabaseMockForSignatureRelics(db);
    try {
      // 1) Buy 10 Vé by LT -> 2,250 LT, 5 remaining today
      const r1 = await sigSvc.buySignatureTickets(uid, { currency: 'lt', amount: 10, nowMs: day1Ms });
      assert.equal(r1.success, true, r1.message);
      assert.equal(r1.spent_lt, 2250);
      assert.equal(r1.tickets_gained, 10);
      assert.equal(r1.bought_today, 10);
      assert.equal(r1.remaining_today, 5);
      assert.equal(r1.daily_cap, 15);
      assert.equal(db.tables.users[0].linh_thach, 50000 - 2250);
      assert.equal(db.tables.users[0].signature_tickets, 10);

      // 2) Sequential buy 10 Vé same VN day -> REJECT cleanly citing remaining 5 Vé
      const r2 = await sigSvc.buySignatureTickets(uid, { currency: 'lt', amount: 10, nowMs: day1Ms });
      assert.equal(r2.success, false);
      assert.equal(r2.error, 'DAILY_LT_TICKET_CAP_EXCEEDED');
      assert.equal(r2.spent_lt, 0);
      assert.equal(r2.remaining_today, 5);
      assert.match(r2.message, /5 Vé/);
      assert.equal(db.tables.users[0].linh_thach, 50000 - 2250);
      assert.equal(db.tables.users[0].signature_tickets, 10);

      // 3) Buy remaining 5 Vé -> succeeds (1,125 LT), 0 remaining today
      const r3 = await sigSvc.buySignatureTickets(uid, { currency: 'lt', amount: 5, nowMs: day1Ms });
      assert.equal(r3.success, true, r3.message);
      assert.equal(r3.spent_lt, 1125);
      assert.equal(r3.bought_today, 15);
      assert.equal(r3.remaining_today, 0);

      // 4) Buying 1 more LT ticket fails cleanly
      const r4 = await sigSvc.buySignatureTickets(uid, { currency: 'lt', amount: 1, nowMs: day1Ms });
      assert.equal(r4.success, false);
      assert.equal(r4.error, 'DAILY_LT_TICKET_CAP_EXCEEDED');
      assert.equal(r4.remaining_today, 0);

      // 5) TT->Ticket (3 TT = 15 Vé) remains COMPLETELY UNCAPPED even at 15/15 LT cap!
      const ttRes = await sigSvc.buySignatureTickets(uid, { currency: 'tt', bundles: 3 });
      assert.equal(ttRes.success, true, ttRes.message);
      assert.equal(ttRes.spent_tt, 9);
      assert.equal(ttRes.tickets_gained, 45);
      assert.equal(db.tables.users[0].signature_tickets, 15 + 45);

      // 6) Next VN day (00:01 UTC+7) resets cap -> 15-bundle costs 3,375 LT
      const nextDayRes = await sigSvc.buySignatureTickets(uid, { currency: 'lt', bundles: 1, nowMs: day2Ms });
      assert.equal(nextDayRes.success, true, nextDayRes.message);
      assert.equal(nextDayRes.spent_lt, 3375);
      assert.equal(nextDayRes.tickets_gained, 15);
      assert.equal(nextDayRes.bought_today, 15);
      assert.equal(nextDayRes.remaining_today, 0);
    } finally {
      sigSvc.__setSupabaseMockForSignatureRelics(undefined);
    }
  }
});

test('Insufficient LT does not burn daily 15-ticket quota & concurrent 10+10 buys only allow one', async () => {
  const uidLow = '90000000003105002';
  const uidConc = '90000000003105003';
  const nowMs = Date.UTC(2026, 11, 18, 6, 0, 0);
  const db = createPaB2MockSupabase({
    users: [
      { user_id: uidLow, linh_thach: 500, red_gold_crystals: 0, signature_tickets: 0 },
      { user_id: uidConc, linh_thach: 50000, red_gold_crystals: 0, signature_tickets: 0 },
    ],
  }, { enableRpc: true });

  sigSvc.__setSupabaseMockForSignatureRelics(db);
  try {
    // Low LT user fails without burning cap
    const lowFail = await sigSvc.buySignatureTickets(uidLow, { currency: 'lt', amount: 10, nowMs });
    assert.equal(lowFail.success, false);
    assert.equal(lowFail.error, 'INSUFFICIENT_LT');

    // Top up LT -> full 15 Vé quota still intact
    db.tables.users[0].linh_thach = 10000;
    const afterTopUp = await sigSvc.buySignatureTickets(uidLow, { currency: 'lt', amount: 15, nowMs });
    assert.equal(afterTopUp.success, true, afterTopUp.message);
    assert.equal(afterTopUp.spent_lt, 3375);

    // Concurrent 10 + 10 -> strictly 1 succeeds, 1 rejected
    const [c1, c2] = await Promise.all([
      sigSvc.buySignatureTickets(uidConc, { currency: 'lt', amount: 10, nowMs }),
      sigSvc.buySignatureTickets(uidConc, { currency: 'lt', amount: 10, nowMs }),
    ]);
    const wins = [c1, c2].filter((r) => r.success);
    const rejects = [c1, c2].filter((r) => !r.success);
    assert.equal(wins.length, 1);
    assert.equal(rejects.length, 1);
    assert.equal(rejects[0].error, 'DAILY_LT_TICKET_CAP_EXCEEDED');
    assert.equal(rejects[0].remaining_today, 5);
  } finally {
    sigSvc.__setSupabaseMockForSignatureRelics(undefined);
  }
});

test('Review Focus #2: /autoroll loai:signature charges 2,000 + 200 = 2,200 LT on 10x LT and 0 surcharge on pre-owned tickets', async () => {
  const uidLt = '90000000003105004';
  const uidTkt = '90000000003105005';
  const db = createPaB2MockSupabase({
    users: [
      {
        user_id: uidLt,
        linh_thach: 10000,
        red_gold_crystals: 0,
        signature_tickets: 0,
        signature_pity: 9575,
        signature_fate_points: 0,
        signature_wishlist_pet: 'hong_mong_cuu_vy_tien',
      },
      {
        user_id: uidTkt,
        linh_thach: 10000,
        red_gold_crystals: 0,
        signature_tickets: 15,
        signature_pity: 9575,
        signature_fate_points: 0,
        signature_wishlist_pet: 'hong_mong_cuu_vy_tien',
      },
    ],
  });

  sigSvc.__setSupabaseMockForSignatureRelics(db);
  __setSupabaseMockForEconomy(db);
  try {
    // 10x via LT -> 2,000 base + 200 surcharge = 2,200 LT
    const ltAuto = await autoRollGacha(uidLt, {
      pool: 'signature',
      target: 'cuu_cuc',
      maxRolls: 10,
      useTicket: false,
      skipCooldown: true,
      rng: () => 0.5,
    });
    assert.equal(ltAuto.success, true, ltAuto.message);
    assert.equal(ltAuto.base_lt_spent, 2000);
    assert.equal(ltAuto.surcharge_lt, 200);
    assert.equal(ltAuto.total_lt_spent, 2200);
    assert.equal(ltAuto.linh_thach, 10000 - 2200);

    // 10x via pre-owned tickets -> 0 LT base, 0 surcharge, 9 tickets spent
    const tktAuto = await autoRollGacha(uidTkt, {
      pool: 'signature',
      target: 'cuu_cuc',
      maxRolls: 10,
      useTicket: true,
      skipCooldown: true,
      rng: () => 0.5,
    });
    assert.equal(tktAuto.success, true, tktAuto.message);
    assert.equal(tktAuto.base_lt_spent, 0);
    assert.equal(tktAuto.surcharge_lt, 0);
    assert.equal(tktAuto.total_lt_spent, 0);
    assert.equal(tktAuto.tickets_spent, 9);
    assert.equal(tktAuto.linh_thach, 10000);
    assert.equal(db.tables.users[1].signature_tickets, 6);

    // Hub reflects PA B2 pricing & daily cap
    const hub = await sigSvc.getSignatureGachaHub(uidLt);
    assert.equal(hub.success, true);
    assert.equal(hub.pricing.lt_per_ticket, 225);
    assert.equal(hub.pricing.lt_10x_cost, 2000);
    assert.equal(hub.pricing.lt_15_bundle_cost, 3375);
    assert.equal(hub.pricing.daily_lt_ticket_cap, 15);
    assert.match(hub.message, /225 LT/);
    assert.match(hub.message, /2\.000 LT/);
    assert.match(hub.message, /3\.375 LT/);
    assert.match(hub.message, /15 Vé\/ngày/);
  } finally {
    __setSupabaseMockForEconomy(undefined);
    sigSvc.__setSupabaseMockForSignatureRelics(undefined);
  }
});
