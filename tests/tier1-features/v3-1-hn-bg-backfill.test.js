import test from 'node:test';
import assert from 'node:assert/strict';

import { BACKGROUND_BY_ID } from '../../src/data/catalog.js';
import {
  V31_MISSING_HN_BG_PET_TYPES,
  planHnBackgroundBackfill,
  runHnBackgroundBackfill,
  parseBackfillCliArgs,
} from '../../scripts/backfill_v3_1_hn_backgrounds.mjs';

function createBackfillMockDb(seed = {}) {
  const tables = {
    users: (seed.users || []).map((r) => ({ ...r })),
    user_pets: (seed.user_pets || []).map((r) => ({ ...r })),
    user_inventory: (seed.user_inventory || []).map((r) => ({ ...r })),
  };
  const writeOps = [];

  function makeQuery(tableName) {
    const filters = [];
    let op = 'select';
    let payload = null;
    let ignoreDuplicates = false;

    const matches = (row) => filters.every((f) => {
      if (f.op === 'eq') return row[f.col] === f.val;
      if (f.op === 'in') return f.val.includes(row[f.col]);
      return true;
    });

    const exec = async () => {
      const rows = tables[tableName] || (tables[tableName] = []);
      if (op === 'select') {
        return { data: rows.filter(matches).map((r) => ({ ...r })), error: null };
      }
      if (op === 'upsert' || op === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const added = [];
        for (const item of items) {
          const exists = rows.find((r) => String(r.user_id) === String(item.user_id) && String(r.item_id) === String(item.item_id));
          if (exists) {
            if (ignoreDuplicates) continue;
            Object.assign(exists, item);
            added.push({ ...exists });
          } else {
            const rec = { ...item };
            rows.push(rec);
            added.push({ ...rec });
          }
        }
        writeOps.push({ tableName, op, count: added.length });
        return { data: added, error: null };
      }
      return { data: [], error: null };
    };

    const q = {
      select() { return q; },
      eq(col, val) { filters.push({ op: 'eq', col, val }); return q; },
      in(col, val) { filters.push({ op: 'in', col, val }); return q; },
      insert(v) { op = 'insert'; payload = v; return q; },
      upsert(v, opts = {}) { op = 'upsert'; payload = v; ignoreDuplicates = Boolean(opts?.ignoreDuplicates); return q; },
      range() { return q; },
      order() { return q; },
      then(resolve, reject) { return exec().then(resolve, reject); },
    };
    return q;
  }

  return {
    tables,
    writeOps,
    from: (t) => makeQuery(t),
  };
}

test('V31_MISSING_HN_BG_PET_TYPES contains exact 33 valid HN background catalog entries', () => {
  assert.equal(V31_MISSING_HN_BG_PET_TYPES.length, 33);
  assert.equal(new Set(V31_MISSING_HN_BG_PET_TYPES).size, 33);
  for (const petType of V31_MISSING_HN_BG_PET_TYPES) {
    const bgId = `bg_hon_nguyen_${petType}.webp`;
    assert.ok(BACKGROUND_BY_ID[bgId], `Missing BACKGROUND_BY_ID entry for ${bgId}`);
    assert.equal(BACKGROUND_BY_ID[bgId].is_hon_nguyen_exclusive, true);
  }
});

test('Review Focus #4: planHnBackgroundBackfill strictly selects is_hon_nguyen === true, deduplicates, issues 0 LT/TT refund, and is idempotent', () => {
  const userPets = [
    // Eligible HN pets (missing BG)
    { user_id: 'u1', pet_type: 'xich_hong_cong_chua_vampire', is_evolved: true, is_hon_nguyen: true },
    { user_id: 'u1', pet_type: 'hon_don_so_nguyen_angel', is_evolved: true, is_hon_nguyen: true },
    // Duplicate same pet_type HN owned by u1 -> must only produce 1 insert!
    { user_id: 'u1', pet_type: 'xich_hong_cong_chua_vampire', is_evolved: true, is_hon_nguyen: true },
    // Eligible HN pet already owning BG -> skip!
    { user_id: 'u2', pet_type: 'ngoc_ho_tien_co', is_evolved: true, is_hon_nguyen: true },
    // Base pet -> MUST SKIP
    { user_id: 'u3', pet_type: 'thanh_linh_angel', is_evolved: false, is_hon_nguyen: false },
    // Chân Thần only (is_evolved = true, is_hon_nguyen = false) -> MUST SKIP
    { user_id: 'u4', pet_type: 'huyet_to_nu_so_vampire', is_evolved: true, is_hon_nguyen: false },
    // Null / undefined / string truthy edge cases -> MUST SKIP
    { user_id: 'u5', pet_type: 'han_suong_elf', is_evolved: true, is_hon_nguyen: null },
    { user_id: 'u6', pet_type: 'tram_nguyet_elf', is_evolved: true, is_hon_nguyen: 'true' },
  ];

  const existingInventory = [
    { user_id: 'u2', item_id: 'bg_hon_nguyen_ngoc_ho_tien_co.webp', item_category: 'background', quantity: 1 },
  ];

  const plan1 = planHnBackgroundBackfill(userPets, existingInventory);
  assert.equal(plan1.inserts.length, 2);
  assert.equal(plan1.ltRefundTotal, 0);
  assert.equal(plan1.ttRefundTotal, 0);
  assert.equal(plan1.skippedNonHn, 4);
  assert.equal(plan1.skippedAlreadyOwned, 1);
  assert.equal(plan1.skippedDuplicatePet, 1);

  assert.deepEqual(
    plan1.inserts.map((r) => ({ user_id: r.user_id, item_id: r.item_id, item_category: r.item_category, quantity: r.quantity })),
    [
      { user_id: 'u1', item_id: 'bg_hon_nguyen_xich_hong_cong_chua_vampire.webp', item_category: 'background', quantity: 1 },
      { user_id: 'u1', item_id: 'bg_hon_nguyen_hon_don_so_nguyen_angel.webp', item_category: 'background', quantity: 1 },
    ],
  );

  // Second run after applying inserts -> strictly 0 new inserts (idempotent!)
  const afterApplyInv = [...existingInventory, ...plan1.inserts];
  const plan2 = planHnBackgroundBackfill(userPets, afterApplyInv);
  assert.equal(plan2.inserts.length, 0);
  assert.equal(plan2.ltRefundTotal, 0);
  assert.equal(plan2.ttRefundTotal, 0);
});

test('Review Focus #4: runHnBackgroundBackfill --dry-run writes 0 rows, --apply is idempotent across 2 runs with 0 LT/TT refund', async () => {
  assert.deepEqual(parseBackfillCliArgs([]), { apply: false, dryRun: true, onlyV31Missing: false });
  assert.deepEqual(parseBackfillCliArgs(['--apply']), { apply: true, dryRun: false, onlyV31Missing: false });
  assert.deepEqual(parseBackfillCliArgs(['--dry-run', '--only-v31']), { apply: false, dryRun: true, onlyV31Missing: true });

  const db = createBackfillMockDb({
    users: [
      { user_id: 'u1', linh_thach: 12345, red_gold_crystals: 77 },
      { user_id: 'u2', linh_thach: 5000, red_gold_crystals: 10 },
    ],
    user_pets: [
      { user_id: 'u1', pet_type: 'xich_hong_cong_chua_vampire', is_evolved: true, is_hon_nguyen: true },
      { user_id: 'u1', pet_type: 'huyen_ung_nu_de', is_evolved: true, is_hon_nguyen: true },
      { user_id: 'u2', pet_type: 'xich_hong_cong_chua_vampire', is_evolved: true, is_hon_nguyen: false },
    ],
    user_inventory: [],
  });

  // Dry-run: 0 DB writes
  const dryRes = await runHnBackgroundBackfill({ apply: false, supabase: db });
  assert.equal(dryRes.mode, 'dry-run');
  assert.equal(dryRes.plannedCount, 2);
  assert.equal(dryRes.insertedCount, 0);
  assert.equal(dryRes.ltRefundTotal, 0);
  assert.equal(dryRes.ttRefundTotal, 0);
  assert.equal(db.tables.user_inventory.length, 0);
  assert.equal(db.writeOps.length, 0);

  // First apply: inserts exact 2 missing HN BGs, never touches LT/TT
  const apply1 = await runHnBackgroundBackfill({ apply: true, supabase: db });
  assert.equal(apply1.mode, 'apply');
  assert.equal(apply1.plannedCount, 2);
  assert.equal(apply1.insertedCount, 2);
  assert.equal(apply1.ltRefundTotal, 0);
  assert.equal(apply1.ttRefundTotal, 0);
  assert.equal(db.tables.user_inventory.length, 2);
  assert.ok(db.tables.user_inventory.every((r) => r.user_id === 'u1' && r.quantity === 1 && r.item_category === 'background'));
  assert.equal(db.tables.users[0].linh_thach, 12345);
  assert.equal(db.tables.users[0].red_gold_crystals, 77);
  assert.equal(db.tables.users[1].linh_thach, 5000);

  // Second apply: strictly 0 new inserts!
  const apply2 = await runHnBackgroundBackfill({ apply: true, supabase: db });
  assert.equal(apply2.mode, 'apply');
  assert.equal(apply2.plannedCount, 0);
  assert.equal(apply2.insertedCount, 0);
  assert.equal(db.tables.user_inventory.length, 2);
});
