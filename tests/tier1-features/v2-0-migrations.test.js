import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildV20DdlStatements,
  runMigration as runV20Migration,
} from '../../scripts/migrate_v2_0.mjs';

import {
  buildV20QuanliDdlStatements,
  runMigration as runV20QuanliMigration,
} from '../../scripts/migrate_v2_0_quanli.mjs';

const LOCK_ORDER_RANK = {
  users: 1,
  user_quanli_profiles: 2,
  user_pets: 3,
  user_shops: 4,
  shop_market_hourly_pool: 5,
};

function extractForUpdateLocks(fnSql) {
  const regex = /SELECT\b[^;]*?\bFROM\s+public\.([a-z_]+)([^;]*?)FOR\s+UPDATE\s*;/gi;
  const locks = [];
  let m;
  while ((m = regex.exec(fnSql)) !== null) {
    locks.push({
      table: m[1],
      clause: m[2],
    });
  }
  return locks;
}

test('migrate_v2_0 exports DDL builder and dry-run runner covering user_pets, user_pet_items, and v20_pity_claims', async () => {
  const stmts = buildV20DdlStatements();
  assert.ok(Array.isArray(stmts) && stmts.length >= 5);
  const joined = stmts.join('\n');

  // 1. user_pets Hồn Nguyên columns
  assert.match(joined, /ALTER TABLE public\.user_pets/i);
  assert.match(joined, /ADD COLUMN IF NOT EXISTS is_hon_nguyen BOOLEAN NOT NULL DEFAULT FALSE/i);
  assert.match(joined, /ADD COLUMN IF NOT EXISTS hon_nguyen_at TIMESTAMPTZ/i);
  assert.match(joined, /ADD COLUMN IF NOT EXISTS hon_nguyen_tier SMALLINT NOT NULL DEFAULT 0/i);

  // 2. user_pet_items normalize + idempotent CHECK + evolution columns
  assert.match(joined, /UPDATE public\.user_pet_items[\s\S]*SET quantity = 1[\s\S]*WHERE is_unique = TRUE AND quantity <> 1/i);
  assert.match(joined, /DO \$\$[\s\S]*pg_constraint[\s\S]*conname = 'chk_unique_item_qty_one'[\s\S]*ADD CONSTRAINT chk_unique_item_qty_one CHECK \(is_unique = FALSE OR quantity = 1\)/i);
  assert.match(joined, /ADD COLUMN IF NOT EXISTS is_evolved BOOLEAN NOT NULL DEFAULT FALSE/i);
  assert.match(joined, /ADD COLUMN IF NOT EXISTS evolved_at TIMESTAMPTZ/i);

  // 3. v20_pity_claims
  assert.match(joined, /CREATE TABLE IF NOT EXISTS public\.v20_pity_claims/i);
  assert.match(joined, /user_id VARCHAR\(32\) PRIMARY KEY REFERENCES public\.users\(user_id\) ON DELETE CASCADE/i);
  assert.match(joined, /hon_nguyen_dungeon_pity INT NOT NULL DEFAULT 0/i);
  assert.match(joined, /hon_nguyen_weekly_drop_key TEXT/i);
  assert.match(joined, /hon_nguyen_tower500_claimed BOOLEAN NOT NULL DEFAULT FALSE/i);
  assert.match(joined, /hon_nguyen_shop_last_buy TIMESTAMPTZ/i);
  assert.match(joined, /updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW\(\)/i);

  // Dry-run executes cleanly without DB connection or credential output
  const dryRun = await runV20Migration([]);
  assert.equal(dryRun.mode, 'dry-run');
  assert.equal(dryRun.ddl_count, stmts.length);
  assert.deepEqual(dryRun.ddl_preview, stmts);
});

test('migrate_v2_0_quanli exports DDL builder and dry-run runner covering all 5 tables/column groups and 4 RPCs', async () => {
  const stmts = buildV20QuanliDdlStatements();
  assert.ok(Array.isArray(stmts) && stmts.length >= 10);
  const joined = stmts.join('\n');

  // 1. user_shops
  assert.match(joined, /CREATE TABLE IF NOT EXISTS public\.user_shops/i);
  for (const col of [
    'shop_id BIGSERIAL PRIMARY KEY',
    'slot_index SMALLINT NOT NULL CHECK \\(slot_index BETWEEN 1 AND 4\\)',
    'shop_type VARCHAR\\(32\\) NOT NULL',
    'eff_level SMALLINT NOT NULL DEFAULT 1 CHECK \\(eff_level BETWEEN 1 AND 10\\)',
    'rep_level SMALLINT NOT NULL DEFAULT 1 CHECK \\(rep_level BETWEEN 1 AND 10\\)',
    'cap_level SMALLINT NOT NULL DEFAULT 1 CHECK \\(cap_level BETWEEN 1 AND 10\\)',
    'pending_lt BIGINT NOT NULL DEFAULT 0 CHECK \\(pending_lt >= 0\\)',
    'pending_visits_count INT NOT NULL DEFAULT 0',
    'total_earned_lt BIGINT NOT NULL DEFAULT 0',
    'total_visits BIGINT NOT NULL DEFAULT 0',
    'supply_tier SMALLINT NOT NULL DEFAULT 0 CHECK \\(supply_tier BETWEEN 0 AND 3\\)',
    'supply_expires_at TIMESTAMPTZ',
    "recent_visits JSONB NOT NULL DEFAULT '\\[\\]'::jsonb",
    'last_switched_at TIMESTAMPTZ',
    'last_settled_at TIMESTAMPTZ NOT NULL DEFAULT NOW\\(\\)',
    'last_claimed_at TIMESTAMPTZ',
    'UNIQUE \\(user_id, slot_index\\)',
    'UNIQUE \\(user_id, shop_type\\)',
  ]) {
    assert.match(joined, new RegExp(col, 'i'), `Missing user_shops spec: ${col}`);
  }

  // 2. user_shop_staff
  assert.match(joined, /CREATE TABLE IF NOT EXISTS public\.user_shop_staff/i);
  assert.match(joined, /slot_pos SMALLINT NOT NULL CHECK \(slot_pos IN \(1, 2\)\)/i);
  assert.match(joined, /pet_id BIGINT NOT NULL UNIQUE REFERENCES public\.user_pets\(pet_id\) ON DELETE CASCADE/i);
  assert.match(joined, /PRIMARY KEY \(shop_id, slot_pos\)/i);

  // 3. user_quanli_profiles
  assert.match(joined, /CREATE TABLE IF NOT EXISTS public\.user_quanli_profiles/i);
  assert.match(joined, /locked_pet_wallet_lt BIGINT NOT NULL DEFAULT 0 CHECK \(locked_pet_wallet_lt >= 0\)/i);
  assert.match(joined, /vacation_mode BOOLEAN NOT NULL DEFAULT FALSE/i);
  assert.match(joined, /peak_active_pet_id BIGINT/i);
  assert.match(joined, /peak_active_rarity_key VARCHAR\(32\)/i);
  assert.match(joined, /peak_active_date TEXT/i);
  assert.match(joined, /last_quanli_bond_date TEXT/i);
  assert.match(joined, /guestbook_json JSONB NOT NULL DEFAULT '\{\}'::jsonb/i);
  assert.match(joined, /unlocked_merchant_titles JSONB NOT NULL DEFAULT '\[\]'::jsonb/i);
  assert.match(joined, /merchant_score BIGINT NOT NULL DEFAULT 0/i);
  assert.match(joined, /free_switch_used BOOLEAN NOT NULL DEFAULT FALSE/i);
  assert.match(joined, /selected_slot_index SMALLINT/i);

  // 4. user_pets 13 new columns
  for (const col of [
    'ADD COLUMN IF NOT EXISTS discontent SMALLINT NOT NULL DEFAULT 0 CHECK \\(discontent BETWEEN 0 AND 100\\)',
    'ADD COLUMN IF NOT EXISTS wallet_lt BIGINT NOT NULL DEFAULT 0 CHECK \\(wallet_lt >= 0\\)',
    "ADD COLUMN IF NOT EXISTS auto_allowance_mode VARCHAR\\(16\\) NOT NULL DEFAULT 'off'",
    'ADD COLUMN IF NOT EXISTS auto_allowance_daily BIGINT NOT NULL DEFAULT 0',
    'ADD COLUMN IF NOT EXISTS auto_allowance_last_date TEXT',
    'ADD COLUMN IF NOT EXISTS last_deposit_at TIMESTAMPTZ',
    'ADD COLUMN IF NOT EXISTS last_withdraw_at TIMESTAMPTZ',
    'ADD COLUMN IF NOT EXISTS total_spent_lt BIGINT NOT NULL DEFAULT 0',
    'ADD COLUMN IF NOT EXISTS last_shopping_settled_at TIMESTAMPTZ',
    "ADD COLUMN IF NOT EXISTS last_shop_summary JSONB NOT NULL DEFAULT '\\{\\}'::jsonb",
    'ADD COLUMN IF NOT EXISTS daily_shop_bond_date TEXT',
    'ADD COLUMN IF NOT EXISTS daily_shop_bond_pts SMALLINT NOT NULL DEFAULT 0',
    "ADD COLUMN IF NOT EXISTS active_souvenir_buffs JSONB NOT NULL DEFAULT '\\[\\]'::jsonb",
  ]) {
    assert.match(joined, new RegExp(col, 'i'), `Missing user_pets column: ${col}`);
  }

  // 5. shop_market_hourly_pool
  assert.match(joined, /CREATE TABLE IF NOT EXISTS public\.shop_market_hourly_pool/i);
  assert.match(joined, /active_shop_count INT NOT NULL DEFAULT 1 CHECK \(active_shop_count >= 1\)/i);
  assert.match(joined, /PRIMARY KEY \(hour_epoch, shop_type\)/i);

  // 6. All 4 RPCs exist
  assert.match(joined, /CREATE OR REPLACE FUNCTION public\.rpc_quanli_claim_shop\(/i);
  assert.match(joined, /CREATE OR REPLACE FUNCTION public\.rpc_quanli_deposit_pet_wallet\(/i);
  assert.match(joined, /CREATE OR REPLACE FUNCTION public\.rpc_quanli_settle_pet_shopping\(/i);
  assert.match(joined, /CREATE OR REPLACE FUNCTION public\.rpc_quanli_atomic_bond_add\(/i);

  // Dry-run executes cleanly without DB connection or credential output
  const dryRun = await runV20QuanliMigration([]);
  assert.equal(dryRun.mode, 'dry-run');
  assert.equal(dryRun.ddl_count, stmts.length);
  assert.deepEqual(dryRun.ddl_preview, stmts);
});

test('All 4 PL/pgSQL RPCs enforce strict lock order, ORDER BY guards, CAS/wallet invariants, and non-touching locked wallet on withdraw', () => {
  const stmts = buildV20QuanliDdlStatements();
  const rpcStmts = stmts.filter((s) => /CREATE OR REPLACE FUNCTION public\.rpc_quanli_/i.test(s));
  assert.equal(rpcStmts.length, 4);

  const byName = {};
  for (const sql of rpcStmts) {
    const match = sql.match(/CREATE OR REPLACE FUNCTION public\.(rpc_quanli_[a-z0-9_]+)\(/i);
    assert.ok(match, 'RPC name match');
    byName[match[1]] = sql;

    // Verify strict lock ordering across all FOR UPDATE blocks inside each RPC
    const locks = extractForUpdateLocks(sql);
    assert.ok(locks.length >= 1, `${match[1]} must acquire at least one FOR UPDATE lock`);

    let prevRank = 0;
    for (const lock of locks) {
      const rank = LOCK_ORDER_RANK[lock.table];
      assert.ok(rank, `${match[1]} locks unexpected table ${lock.table}`);
      assert.ok(rank > prevRank, `${match[1]} violated lock order: ${lock.table} (rank ${rank}) after rank ${prevRank}`);
      prevRank = rank;

      if (lock.table === 'user_pets') {
        assert.match(lock.clause, /ORDER BY pet_id ASC/i, `${match[1]} must lock user_pets with ORDER BY pet_id ASC`);
      }
      if (lock.table === 'user_shops') {
        assert.match(lock.clause, /ORDER BY shop_id ASC/i, `${match[1]} must lock user_shops with ORDER BY shop_id ASC`);
      }
    }
  }

  // Specific invariants per RPC
  assert.match(byName.rpc_quanli_claim_shop, /date_trunc\('milliseconds',\s*v_shop\.last_settled_at\)\s+IS DISTINCT FROM\s+date_trunc\('milliseconds',\s*p_expected_settled_at\)/i);
  assert.match(byName.rpc_quanli_claim_shop, /pending_lt = 0[\s\S]*pending_visits_count = 0/i);
  assert.match(byName.rpc_quanli_claim_shop, /merchant_score = v_new_merchant_score/i);
  assert.match(byName.rpc_quanli_claim_shop, /guestbook_json = v_next_guestbook/i);

  // rpc_quanli_deposit_pet_wallet must NEVER reference locked_pet_wallet_lt
  assert.equal(/locked_pet_wallet_lt/i.test(byName.rpc_quanli_deposit_pet_wallet), false);
  assert.match(byName.rpc_quanli_deposit_pet_wallet, /'deposit', 'withdraw_free', 'withdraw_emergency'/);

  // rpc_quanli_settle_pet_shopping caps affection_points at 12000 and updates pool
  assert.match(byName.rpc_quanli_settle_pet_shopping, /LEAST\(12000,\s*COALESCE\(v_pet\.affection_points,\s*0\)\s*\+\s*v_bond_delta\)/i);
  assert.match(byName.rpc_quanli_settle_pet_shopping, /UPDATE public\.shop_market_hourly_pool/i);

  // rpc_quanli_atomic_bond_add returns INT and uses LEAST
  assert.match(byName.rpc_quanli_atomic_bond_add, /RETURNS INT/i);
  assert.match(byName.rpc_quanli_atomic_bond_add, /LEAST\(v_max,\s*COALESCE\(v_cur,\s*0\)\s*\+\s*v_delta\)/i);
});
