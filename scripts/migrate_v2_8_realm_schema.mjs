/**
 * scripts/migrate_v2_8_realm_schema.mjs
 *
 * Isolated `realm.*` Schema & 6h LAN Delta/Snapshot Sync Migration for SuMi Ver 2.8 (« Vạn Giới Chinh Đồ »).
 * - STRICTLY LEGACY <-> TUF ONLY (0 tables, 0 bytes, 0 triggers on SUPA).
 * - Rejects `--target supa` and `--target all` with `SUPA_FORBIDDEN_FOR_REALM`.
 * - Trigger `realm.fn_realm_capture_sync_change()` logs ONLY into `realm.realm_sync_log` (never `public.sumi_sync_log`).
 *
 * Usage:
 *   node scripts/migrate_v2_8_realm_schema.mjs --target both --dry-run
 *   node scripts/migrate_v2_8_realm_schema.mjs --target legacy --apply
 *   node scripts/migrate_v2_8_realm_schema.mjs --target tuf --apply
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';
import {
  assertNeverSupaTarget,
  resolveRealmPgUrl,
} from '../src/services/realm/realmDbService.js';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);

/**
 * 13 realm gameplay/state tables in strict topological parent-before-child order.
 */
export const REALM_SYNC_TABLES = Object.freeze([
  Object.freeze({
    tableName: 'seasons',
    pkColumn: 'season_id',
    columns: [
      'season_id', 'name', 'seed', 'grid_size', 'capital_q', 'capital_r',
      'capital_radius', 'no_base_half', 'current_stage', 'status',
      'starts_at', 'ends_at', 'config_json', 'updated_at',
    ],
  }),
  Object.freeze({
    tableName: 'players',
    pkColumn: 'player_id',
    columns: [
      'player_id', 'season_id', 'user_id', 'display_name', 'faction_id',
      'tri_linh', 'pvp_spoils_tl', 'weekly_lt_bridged', 'weekly_lt_week',
      'econ_tier', 'newbie_shield_until', 'vassal_lord_id', 'alliance_id',
      'army_train_lv', 'pet_train_lv', 'meta', 'created_at', 'updated_at',
    ],
  }),
  Object.freeze({
    tableName: 'citadels',
    pkColumn: 'citadel_id',
    columns: [
      'citadel_id', 'season_id', 'player_id', 'user_id', 'name',
      'center_q', 'center_r', 'biome_id', 'level', 'hp', 'max_hp',
      'def_power', 'stability', 'water_stock', 'food_stock', 'auto_defend',
      'buildings_json', 'inventory_json', 'placed_at', 'updated_at',
    ],
  }),
  Object.freeze({
    tableName: 'citadel_tiles',
    pkColumn: 'tile_key',
    columns: [
      'tile_key', 'season_id', 'citadel_id', 'q', 'r', 'slot_index', 'slot_role',
      'building_id', 'building_level', 'is_core', 'updated_at',
    ],
  }),
  Object.freeze({
    tableName: 'army_units',
    pkColumn: 'unit_stack_id',
    columns: [
      'unit_stack_id', 'season_id', 'player_id', 'citadel_id', 'unit_type',
      'count', 'wounded', 'train_level', 'updated_at',
    ],
  }),
  Object.freeze({
    tableName: 'marches',
    pkColumn: 'march_id',
    columns: [
      'march_id', 'season_id', 'player_id', 'citadel_id', 'mission_type',
      'status', 'from_q', 'from_r', 'to_q', 'to_r', 'cur_q', 'cur_r',
      'units_json', 'cargo_json', 'carts_count', 'has_scout', 'has_mage',
      'pace_min_per_hex', 'started_at', 'eta_at', 'early_warned_at', 'updated_at',
    ],
  }),
  Object.freeze({
    tableName: 'pet_deployments',
    pkColumn: 'deployment_id',
    columns: [
      'deployment_id', 'season_id', 'player_id', 'user_id', 'pet_id',
      'pet_type', 'rarity_key', 'deployment_mode', 'status', 'cur_q', 'cur_r',
      'hp_pct', 'atk', 'def', 'auto_retreat_pct', 'loadout_snapshot',
      'confirmed_permadeath', 'deployed_at', 'updated_at',
    ],
  }),
  Object.freeze({
    tableName: 'resource_nodes',
    pkColumn: 'node_id',
    columns: [
      'node_id', 'season_id', 'q', 'r', 'biome_id', 'node_kind', 'raw_id',
      'remaining_qty', 'owner_player_id', 'is_permanent', 'respawn_at', 'updated_at',
    ],
  }),
  Object.freeze({
    tableName: 'trade_listings',
    pkColumn: 'listing_id',
    columns: [
      'listing_id', 'season_id', 'seller_player_id', 'item_id', 'qty',
      'unit_price_tl', 'biome_id', 'status', 'expires_at', 'created_at', 'updated_at',
    ],
  }),
  Object.freeze({
    tableName: 'trade_contracts',
    pkColumn: 'contract_id',
    columns: [
      'contract_id', 'season_id', 'player_id', 'citadel_id', 'dest_biome_id',
      'goods_id', 'qty_per_run', 'price_mult', 'auto_enabled', 'next_run_at',
      'status', 'updated_at',
    ],
  }),
  Object.freeze({
    tableName: 'labyrinths',
    pkColumn: 'labyrinth_id',
    columns: [
      'labyrinth_id', 'season_id', 'player_id', 'citadel_id', 'preset_id',
      'boss_pet_id', 'revive_bracelet_active', 'entry_fee_tl', 'floor_depth',
      'total_visitors', 'revenue_tl', 'is_open', 'updated_at',
    ],
  }),
  Object.freeze({
    tableName: 'dm_outbox',
    pkColumn: 'outbox_id',
    columns: [
      'outbox_id', 'season_id', 'user_id', 'event_type', 'payload',
      'status', 'attempts', 'created_at', 'sent_at', 'updated_at',
    ],
  }),
  Object.freeze({
    tableName: 'economy_ledger',
    pkColumn: 'ledger_id',
    columns: [
      'ledger_id', 'season_id', 'player_id', 'tx_type', 'tl_delta',
      'lt_delta', 'is_pvp_spoils', 'meta', 'created_at',
    ],
  }),
]);

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

function escapeSqlLiteral(val) {
  return String(val).replace(/'/g, "''");
}

function buildUpsertSqlForTable(tableMeta, rowVar = 'v_row') {
  const { tableName, pkColumn, columns } = tableMeta;
  const qTable = `realm.${quoteIdent(tableName)}`;
  const colList = columns.map(quoteIdent).join(', ');
  const nonPkCols = columns.filter((c) => c !== pkColumn);
  const updateAssignments = nonPkCols
    .map((c) => `${quoteIdent(c)} = EXCLUDED.${quoteIdent(c)}`)
    .join(', ');
  return [
    `INSERT INTO ${qTable} (${colList})`,
    `SELECT ${colList} FROM jsonb_populate_record(NULL::${qTable}, ${rowVar})`,
    `ON CONFLICT (${quoteIdent(pkColumn)}) DO UPDATE SET ${updateAssignments};`,
  ].join('\n        ');
}

/**
 * Generates idempotent SQL DDL, 6h LAN sync state/log tables, isolated trigger function,
 * atomic delta/snapshot RPCs, and 13-table `trg_realm_sync_capture` triggers in `realm.*`.
 */
export function buildV28RealmSchemaStatements(nodeName = 'legacy') {
  assertNeverSupaTarget(nodeName);
  const safeNode =
    String(nodeName || 'legacy')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '') || 'legacy';
  assertNeverSupaTarget(safeNode);

  const allowedLiteral = REALM_SYNC_TABLES.map((t) => `'${escapeSqlLiteral(t.tableName)}'`).join(', ');

  const upsertBlocks = REALM_SYNC_TABLES.map((t) => {
    const tName = escapeSqlLiteral(t.tableName);
    return `
      IF v_table = '${tName}' THEN
        ${buildUpsertSqlForTable(t, 'v_row')}
      END IF;`;
  }).join('\n');

  const deleteBlocks = [...REALM_SYNC_TABLES].reverse().map((t) => {
    const tName = escapeSqlLiteral(t.tableName);
    const pkCol = escapeSqlLiteral(t.pkColumn);
    return `
      IF v_table = '${tName}' THEN
        DELETE FROM realm.${quoteIdent(t.tableName)}
        WHERE ${quoteIdent(t.pkColumn)} = (v_pk ->> '${pkCol}');
      END IF;`;
  }).join('\n');

  const snapshotDeleteBlocks = [...REALM_SYNC_TABLES].reverse().map((t) => {
    const tName = escapeSqlLiteral(t.tableName);
    return `
    IF p_snapshot ? '${tName}' OR p_snapshot ? 'realm.${tName}' THEN
      DELETE FROM realm.${quoteIdent(t.tableName)};
    END IF;`;
  }).join('\n');

  const snapshotInsertBlocks = REALM_SYNC_TABLES.map((t) => {
    const tName = escapeSqlLiteral(t.tableName);
    const qTable = `realm.${quoteIdent(t.tableName)}`;
    const colList = t.columns.map(quoteIdent).join(', ');
    const nonPkCols = t.columns.filter((c) => c !== t.pkColumn);
    const updateAssignments = nonPkCols
      .map((c) => `${quoteIdent(c)} = EXCLUDED.${quoteIdent(c)}`)
      .join(', ');
    return `
    v_rows := COALESCE(p_snapshot -> '${tName}', p_snapshot -> 'realm.${tName}', '[]'::jsonb);
    IF jsonb_typeof(v_rows) = 'array' AND jsonb_array_length(v_rows) > 0 THEN
      INSERT INTO ${qTable} (${colList})
      SELECT ${t.columns.map((c) => `r.${quoteIdent(c)}`).join(', ')}
      FROM jsonb_array_elements(v_rows) AS e(val)
      CROSS JOIN LATERAL jsonb_populate_record(NULL::${qTable}, e.val) AS r
      ON CONFLICT (${quoteIdent(t.pkColumn)}) DO UPDATE SET ${updateAssignments};
      GET DIAGNOSTICS v_rc = ROW_COUNT;
      v_applied_rows := v_applied_rows + v_rc;
    END IF;`;
  }).join('\n');

  const triggerStatements = REALM_SYNC_TABLES.map(
    ({ tableName, pkColumn }) => `DROP TRIGGER IF EXISTS "trg_realm_sync_capture" ON realm.${quoteIdent(tableName)};
CREATE TRIGGER "trg_realm_sync_capture"
  AFTER INSERT OR UPDATE OR DELETE ON realm.${quoteIdent(tableName)}
  FOR EACH ROW
  EXECUTE FUNCTION realm.fn_realm_capture_sync_change('${escapeSqlLiteral(pkColumn)}', '${escapeSqlLiteral(safeNode)}');`,
  );

  return [
    `CREATE SCHEMA IF NOT EXISTS realm;`,

    `CREATE TABLE IF NOT EXISTS realm.seasons (
  season_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  seed INTEGER NOT NULL DEFAULT 20261214,
  grid_size INTEGER NOT NULL DEFAULT 900 CHECK (grid_size >= 900),
  capital_q INTEGER NOT NULL DEFAULT 450,
  capital_r INTEGER NOT NULL DEFAULT 450,
  capital_radius INTEGER NOT NULL DEFAULT 7 CHECK (capital_radius >= 1),
  no_base_half INTEGER NOT NULL DEFAULT 125 CHECK (no_base_half >= 1),
  current_stage INTEGER NOT NULL DEFAULT 1 CHECK (current_stage BETWEEN 1 AND 4),
  status TEXT NOT NULL DEFAULT 'active',
  starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ends_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '60 days'),
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    `INSERT INTO realm.seasons (
  season_id, name, seed, grid_size, capital_q, capital_r, capital_radius,
  no_base_half, current_stage, status, starts_at, ends_at, config_json, updated_at
)
VALUES (
  'season_1', 'Mùa 1: Vạn Giới Tranh Hùng', 202628, 900, 450, 450, 7,
  125, 1, 'active', NOW(), NOW() + INTERVAL '60 days', '{}'::jsonb, NOW()
)
ON CONFLICT (season_id) DO NOTHING;`,

    `CREATE TABLE IF NOT EXISTS realm.players (
  player_id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES realm.seasons(season_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  display_name TEXT,
  faction_id TEXT,
  tri_linh BIGINT NOT NULL DEFAULT 0 CHECK (tri_linh >= 0),
  pvp_spoils_tl BIGINT NOT NULL DEFAULT 0 CHECK (pvp_spoils_tl >= 0),
  weekly_lt_bridged INTEGER NOT NULL DEFAULT 0 CHECK (weekly_lt_bridged >= 0),
  weekly_lt_week TEXT,
  econ_tier TEXT NOT NULL DEFAULT 'casual',
  newbie_shield_until TIMESTAMPTZ,
  vassal_lord_id TEXT,
  alliance_id TEXT,
  army_train_lv INTEGER NOT NULL DEFAULT 0 CHECK (army_train_lv BETWEEN 0 AND 10),
  pet_train_lv INTEGER NOT NULL DEFAULT 0 CHECK (pet_train_lv BETWEEN 0 AND 10),
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (season_id, user_id)
);`,

    `CREATE TABLE IF NOT EXISTS realm.citadels (
  citadel_id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES realm.seasons(season_id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES realm.players(player_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT 'Thành Chính',
  center_q INTEGER NOT NULL,
  center_r INTEGER NOT NULL,
  biome_id INTEGER NOT NULL DEFAULT 1,
  level INTEGER NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 8),
  hp INTEGER NOT NULL DEFAULT 1000 CHECK (hp >= 0),
  max_hp INTEGER NOT NULL DEFAULT 1000 CHECK (max_hp > 0),
  def_power INTEGER NOT NULL DEFAULT 300 CHECK (def_power >= 0),
  stability INTEGER NOT NULL DEFAULT 100 CHECK (stability BETWEEN 0 AND 100),
  water_stock INTEGER NOT NULL DEFAULT 200 CHECK (water_stock >= 0),
  food_stock INTEGER NOT NULL DEFAULT 200 CHECK (food_stock >= 0),
  auto_defend BOOLEAN NOT NULL DEFAULT TRUE,
  buildings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  inventory_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  placed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (season_id, center_q, center_r)
);`,

    `CREATE TABLE IF NOT EXISTS realm.citadel_tiles (
  tile_key TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES realm.seasons(season_id) ON DELETE CASCADE,
  citadel_id TEXT NOT NULL REFERENCES realm.citadels(citadel_id) ON DELETE CASCADE,
  q INTEGER NOT NULL,
  r INTEGER NOT NULL,
  slot_index INTEGER NOT NULL DEFAULT 0 CHECK (slot_index BETWEEN 0 AND 3),
  slot_role TEXT NOT NULL DEFAULT 'keep',
  building_id TEXT,
  building_level INTEGER NOT NULL DEFAULT 1,
  is_core BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (season_id, citadel_id, q, r, slot_index)
);`,

    `CREATE TABLE IF NOT EXISTS realm.army_units (
  unit_stack_id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES realm.seasons(season_id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES realm.players(player_id) ON DELETE CASCADE,
  citadel_id TEXT NOT NULL REFERENCES realm.citadels(citadel_id) ON DELETE CASCADE,
  unit_type TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  wounded INTEGER NOT NULL DEFAULT 0 CHECK (wounded >= 0),
  train_level INTEGER NOT NULL DEFAULT 0 CHECK (train_level BETWEEN 0 AND 10),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (citadel_id, unit_type)
);`,

    `CREATE TABLE IF NOT EXISTS realm.marches (
  march_id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES realm.seasons(season_id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES realm.players(player_id) ON DELETE CASCADE,
  citadel_id TEXT NOT NULL REFERENCES realm.citadels(citadel_id) ON DELETE CASCADE,
  mission_type TEXT NOT NULL DEFAULT 'march',
  status TEXT NOT NULL DEFAULT 'marching',
  from_q INTEGER NOT NULL,
  from_r INTEGER NOT NULL,
  to_q INTEGER NOT NULL,
  to_r INTEGER NOT NULL,
  cur_q INTEGER NOT NULL,
  cur_r INTEGER NOT NULL,
  units_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  cargo_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  carts_count INTEGER NOT NULL DEFAULT 0 CHECK (carts_count >= 0),
  has_scout BOOLEAN NOT NULL DEFAULT FALSE,
  has_mage BOOLEAN NOT NULL DEFAULT FALSE,
  pace_min_per_hex NUMERIC(8, 4) NOT NULL DEFAULT 3.0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  eta_at TIMESTAMPTZ NOT NULL,
  early_warned_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    `CREATE TABLE IF NOT EXISTS realm.pet_deployments (
  deployment_id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES realm.seasons(season_id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES realm.players(player_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  pet_id BIGINT NOT NULL,
  pet_type TEXT NOT NULL,
  rarity_key TEXT NOT NULL,
  deployment_mode TEXT NOT NULL DEFAULT 'field',
  status TEXT NOT NULL DEFAULT 'active',
  cur_q INTEGER NOT NULL,
  cur_r INTEGER NOT NULL,
  hp_pct INTEGER NOT NULL DEFAULT 100 CHECK (hp_pct BETWEEN 0 AND 100),
  atk INTEGER NOT NULL DEFAULT 160,
  def INTEGER NOT NULL DEFAULT 170,
  auto_retreat_pct INTEGER NOT NULL DEFAULT 25 CHECK (auto_retreat_pct BETWEEN 0 AND 95),
  loadout_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  confirmed_permadeath BOOLEAN NOT NULL DEFAULT FALSE,
  deployed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (season_id, pet_id)
);`,

    `CREATE TABLE IF NOT EXISTS realm.resource_nodes (
  node_id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES realm.seasons(season_id) ON DELETE CASCADE,
  q INTEGER NOT NULL,
  r INTEGER NOT NULL,
  biome_id INTEGER NOT NULL,
  node_kind TEXT NOT NULL,
  raw_id TEXT,
  remaining_qty INTEGER NOT NULL DEFAULT 1000 CHECK (remaining_qty >= 0),
  owner_player_id TEXT REFERENCES realm.players(player_id) ON DELETE SET NULL,
  is_permanent BOOLEAN NOT NULL DEFAULT FALSE,
  respawn_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (season_id, q, r)
);`,

    `CREATE TABLE IF NOT EXISTS realm.trade_listings (
  listing_id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES realm.seasons(season_id) ON DELETE CASCADE,
  seller_player_id TEXT NOT NULL REFERENCES realm.players(player_id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_price_tl INTEGER NOT NULL CHECK (unit_price_tl > 0),
  biome_id INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open',
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    `CREATE TABLE IF NOT EXISTS realm.trade_contracts (
  contract_id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES realm.seasons(season_id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES realm.players(player_id) ON DELETE CASCADE,
  citadel_id TEXT NOT NULL REFERENCES realm.citadels(citadel_id) ON DELETE CASCADE,
  dest_biome_id INTEGER NOT NULL,
  goods_id TEXT NOT NULL,
  qty_per_run INTEGER NOT NULL DEFAULT 10 CHECK (qty_per_run > 0),
  price_mult NUMERIC(6, 3) NOT NULL DEFAULT 1.500,
  auto_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  next_run_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    `CREATE TABLE IF NOT EXISTS realm.labyrinths (
  labyrinth_id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES realm.seasons(season_id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES realm.players(player_id) ON DELETE CASCADE,
  citadel_id TEXT NOT NULL UNIQUE REFERENCES realm.citadels(citadel_id) ON DELETE CASCADE,
  preset_id TEXT NOT NULL,
  boss_pet_id BIGINT,
  revive_bracelet_active BOOLEAN NOT NULL DEFAULT TRUE,
  entry_fee_tl INTEGER NOT NULL DEFAULT 500 CHECK (entry_fee_tl >= 0),
  floor_depth INTEGER NOT NULL DEFAULT 1 CHECK (floor_depth BETWEEN 1 AND 10),
  total_visitors INTEGER NOT NULL DEFAULT 0 CHECK (total_visitors >= 0),
  revenue_tl BIGINT NOT NULL DEFAULT 0 CHECK (revenue_tl >= 0),
  is_open BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    `CREATE TABLE IF NOT EXISTS realm.dm_outbox (
  outbox_id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES realm.seasons(season_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    `CREATE TABLE IF NOT EXISTS realm.economy_ledger (
  ledger_id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES realm.seasons(season_id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES realm.players(player_id) ON DELETE CASCADE,
  tx_type TEXT NOT NULL,
  tl_delta BIGINT NOT NULL DEFAULT 0,
  lt_delta INTEGER NOT NULL DEFAULT 0,
  is_pvp_spoils BOOLEAN NOT NULL DEFAULT FALSE,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    `CREATE TABLE IF NOT EXISTS realm.realm_sync_state (
  id TEXT PRIMARY KEY,
  node_name TEXT NOT NULL,
  writer_epoch BIGINT NOT NULL DEFAULT 1,
  last_applied_seq BIGINT NOT NULL DEFAULT 0,
  last_peer_push_seq BIGINT NOT NULL DEFAULT 0,
  last_push_seq JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  meta JSONB NOT NULL DEFAULT '{}'::jsonb
);`,

    `CREATE TABLE IF NOT EXISTS realm.realm_sync_log (
  seq BIGSERIAL PRIMARY KEY,
  table_name TEXT NOT NULL,
  op CHAR(1) NOT NULL CHECK (op IN ('I', 'U', 'D')),
  pk_json JSONB NOT NULL,
  row_json JSONB,
  origin_node TEXT NOT NULL,
  origin_seq BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    `CREATE INDEX IF NOT EXISTS idx_realm_sync_log_created_at ON realm.realm_sync_log (created_at);`,
    `CREATE INDEX IF NOT EXISTS idx_realm_sync_log_table_seq ON realm.realm_sync_log (table_name, seq);`,
    `CREATE INDEX IF NOT EXISTS idx_realm_players_user ON realm.players (season_id, user_id);`,
    `CREATE INDEX IF NOT EXISTS idx_realm_citadels_coords ON realm.citadels (season_id, center_q, center_r);`,
    `CREATE INDEX IF NOT EXISTS idx_realm_marches_eta ON realm.marches (season_id, status, eta_at);`,
    `CREATE INDEX IF NOT EXISTS idx_realm_dm_outbox_pending ON realm.dm_outbox (status, created_at);`,

    `INSERT INTO realm.realm_sync_state (id, node_name, writer_epoch, last_applied_seq, last_peer_push_seq, last_push_seq, last_synced_at, meta)
VALUES ('default', '${escapeSqlLiteral(safeNode)}', 1, 0, 0, '{}'::jsonb, NOW(), '{}'::jsonb)
ON CONFLICT (id) DO UPDATE SET node_name = EXCLUDED.node_name;`,

    `CREATE OR REPLACE FUNCTION realm.fn_realm_capture_sync_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = realm, pg_temp
AS $realm_sync_fn$
DECLARE
  v_pk_col TEXT := '';
  v_origin TEXT;
  v_op CHAR(1);
  v_new_json JSONB;
  v_old_json JSONB;
  v_pk_new JSONB := '{}'::jsonb;
  v_pk_old JSONB := '{}'::jsonb;
BEGIN
  IF current_setting('realm.sync_applying', true) = '1' THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_NARGS >= 1 THEN
    v_pk_col := btrim(COALESCE(TG_ARGV[0], ''));
  END IF;
  v_origin := NULLIF(btrim(COALESCE(current_setting('realm.sync_origin', true), '')), '');
  IF v_origin IS NULL THEN
    IF TG_NARGS >= 2 AND NULLIF(btrim(COALESCE(TG_ARGV[1], '')), '') IS NOT NULL THEN
      v_origin := btrim(TG_ARGV[1]);
    ELSE
      SELECT COALESCE((SELECT st.node_name FROM realm.realm_sync_state st WHERE st.id = 'default' LIMIT 1), 'unknown') INTO v_origin;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_old_json := to_jsonb(OLD);
    IF v_pk_col <> '' THEN
      v_pk_old := jsonb_build_object(v_pk_col, v_old_json -> v_pk_col);
    END IF;
    INSERT INTO realm.realm_sync_log (table_name, op, pk_json, row_json, origin_node)
    VALUES (TG_TABLE_NAME, 'D', v_pk_old, NULL, v_origin);
    RETURN OLD;
  END IF;

  v_new_json := to_jsonb(NEW);
  IF v_pk_col <> '' THEN
    v_pk_new := jsonb_build_object(v_pk_col, v_new_json -> v_pk_col);
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_old_json := to_jsonb(OLD);
    IF v_pk_col <> '' THEN
      v_pk_old := jsonb_build_object(v_pk_col, v_old_json -> v_pk_col);
    END IF;
    IF v_pk_old IS DISTINCT FROM v_pk_new THEN
      INSERT INTO realm.realm_sync_log (table_name, op, pk_json, row_json, origin_node)
      VALUES (TG_TABLE_NAME, 'D', v_pk_old, NULL, v_origin);
      v_op := 'I';
    ELSE
      v_op := 'U';
    END IF;
  ELSE
    v_op := 'I';
  END IF;

  INSERT INTO realm.realm_sync_log (table_name, op, pk_json, row_json, origin_node)
  VALUES (TG_TABLE_NAME, v_op, v_pk_new, v_new_json, v_origin);
  RETURN NEW;
END;
$realm_sync_fn$;`,

    `CREATE OR REPLACE FUNCTION realm.rpc_realm_sync_apply(
  p_changes jsonb DEFAULT '[]'::jsonb,
  p_record_log boolean DEFAULT false,
  p_origin_node text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = realm, pg_temp
AS $realm_sync_fn$
DECLARE
  v_allowed_tables TEXT[] := ARRAY[${allowedLiteral}];
  v_item JSONB;
  v_table TEXT;
  v_op TEXT;
  v_pk JSONB;
  v_row JSONB;
  v_applied INTEGER := 0;
BEGIN
  IF p_changes IS NULL OR jsonb_typeof(p_changes) <> 'array' THEN
    RETURN jsonb_build_object('ok', true, 'applied', 0);
  END IF;

  IF NOT COALESCE(p_record_log, false) THEN
    PERFORM set_config('realm.sync_applying', '1', true);
  END IF;
  PERFORM set_config('realm.sync_origin', COALESCE(NULLIF(btrim(COALESCE(p_origin_node, '')), ''), ''), true);

  FOR v_item IN SELECT e.value FROM jsonb_array_elements(p_changes) AS e(value) LOOP
    v_table := replace(COALESCE(v_item ->> 'table_name', ''), 'realm.', '');
    v_op := upper(btrim(COALESCE(v_item ->> 'op', 'U')));
    v_pk := COALESCE(v_item -> 'pk_json', v_item -> 'pk', '{}'::jsonb);
    v_row := v_item -> 'row_json';
    IF v_table <> ALL(v_allowed_tables) THEN
      RAISE EXCEPTION 'UNKNOWN_REALM_SYNC_TABLE: %', v_table;
    END IF;
    IF v_op = 'D' THEN
      ${deleteBlocks}
      v_applied := v_applied + 1;
    ELSIF v_op IN ('I', 'U') THEN
      IF v_row IS NULL OR jsonb_typeof(v_row) <> 'object' THEN
        RAISE EXCEPTION 'MISSING_ROW_JSON for realm.%', v_table;
      END IF;
      IF jsonb_typeof(v_pk) = 'object' THEN
        v_row := v_row || v_pk;
      END IF;
      ${upsertBlocks}
      v_applied := v_applied + 1;
    END IF;
  END LOOP;

  PERFORM set_config('realm.sync_applying', '0', true);
  PERFORM set_config('realm.sync_origin', '', true);
  RETURN jsonb_build_object('ok', true, 'applied', v_applied);
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('realm.sync_applying', '0', true);
  PERFORM set_config('realm.sync_origin', '', true);
  RAISE;
END;
$realm_sync_fn$;`,

    `CREATE OR REPLACE FUNCTION realm.rpc_realm_apply_snapshot(
  p_snapshot jsonb DEFAULT '{}'::jsonb,
  p_snapshot_cutoff bigint DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = realm, pg_temp
AS $realm_sync_fn$
DECLARE
  v_rows JSONB;
  v_rc INTEGER := 0;
  v_applied_rows INTEGER := 0;
BEGIN
  PERFORM set_config('realm.sync_applying', '1', true);

  IF p_snapshot IS NOT NULL AND jsonb_typeof(p_snapshot) = 'object' THEN
    ${snapshotDeleteBlocks}
    ${snapshotInsertBlocks}
  END IF;

  UPDATE realm.realm_sync_state
  SET last_applied_seq = COALESCE(p_snapshot_cutoff, 0),
      last_synced_at = NOW(),
      meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object('snapshot_cutoff', COALESCE(p_snapshot_cutoff, 0))
  WHERE id = 'default';

  PERFORM set_config('realm.sync_applying', '0', true);
  RETURN jsonb_build_object('ok', true, 'appliedRows', v_applied_rows, 'snapshot_cutoff', COALESCE(p_snapshot_cutoff, 0));
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('realm.sync_applying', '0', true);
  RAISE;
END;
$realm_sync_fn$;`,

    `CREATE OR REPLACE FUNCTION realm.rpc_realm_sync_pull(
  p_after_seq bigint DEFAULT 0,
  p_limit integer DEFAULT 500
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = realm, pg_temp
AS $realm_sync_fn$
DECLARE
  v_after BIGINT := GREATEST(0, COALESCE(p_after_seq, 0));
  v_lim INTEGER := LEAST(5000, GREATEST(1, COALESCE(p_limit, 500)));
  v_min_seq BIGINT := NULL;
  v_latest_seq BIGINT := 0;
  v_rows JSONB := '[]'::jsonb;
  v_max_seq BIGINT := v_after;
  v_has_more BOOLEAN := false;
  v_mode TEXT := 'deltas';
BEGIN
  SELECT MIN(seq), MAX(seq)
  INTO v_min_seq, v_latest_seq
  FROM realm.realm_sync_log;

  IF v_min_seq IS NULL THEN
    SELECT CASE WHEN is_called THEN last_value ELSE 0 END
    INTO v_latest_seq
    FROM realm.realm_sync_log_seq_seq;
    v_latest_seq := COALESCE(v_latest_seq, 0);
    v_mode := CASE WHEN v_after = v_latest_seq THEN 'deltas' ELSE 'snapshot' END;
    RETURN jsonb_build_object(
      'mode', v_mode,
      'minAvailableSeq', v_latest_seq + 1,
      'latestSeq', v_latest_seq,
      'maxSeq', v_after,
      'hasMore', false,
      'deltas', '[]'::jsonb
    );
  END IF;

  v_latest_seq := COALESCE(v_latest_seq, 0);

  IF v_after > v_latest_seq OR v_min_seq > v_after + 1 THEN
    RETURN jsonb_build_object(
      'mode', 'snapshot',
      'minAvailableSeq', v_min_seq,
      'latestSeq', v_latest_seq,
      'maxSeq', v_after,
      'hasMore', false,
      'deltas', '[]'::jsonb
    );
  END IF;

  SELECT
    COALESCE(jsonb_agg(to_jsonb(l) ORDER BY l.seq ASC), '[]'::jsonb),
    COALESCE(MAX(l.seq), v_after)
  INTO v_rows, v_max_seq
  FROM (
    SELECT seq, table_name, op, pk_json, row_json, origin_node, origin_seq, created_at
    FROM realm.realm_sync_log
    WHERE seq > v_after
    ORDER BY seq ASC
    LIMIT v_lim
  ) l;

  v_latest_seq := GREATEST(COALESCE(v_latest_seq, 0), COALESCE(v_max_seq, 0));

  SELECT EXISTS(
    SELECT 1 FROM realm.realm_sync_log WHERE seq > v_max_seq
  ) INTO v_has_more;

  RETURN jsonb_build_object(
    'mode', 'deltas',
    'minAvailableSeq', v_min_seq,
    'latestSeq', v_latest_seq,
    'maxSeq', v_max_seq,
    'hasMore', v_has_more,
    'deltas', v_rows
  );
END;
$realm_sync_fn$;`,

    `REVOKE ALL ON FUNCTION realm.fn_realm_capture_sync_change() FROM PUBLIC;`,
    `REVOKE ALL ON FUNCTION realm.rpc_realm_sync_apply(jsonb, boolean, text) FROM PUBLIC;`,
    `REVOKE ALL ON FUNCTION realm.rpc_realm_apply_snapshot(jsonb, bigint) FROM PUBLIC;`,
    `REVOKE ALL ON FUNCTION realm.rpc_realm_sync_pull(bigint, integer) FROM PUBLIC;`,
    `GRANT EXECUTE ON FUNCTION realm.fn_realm_capture_sync_change() TO postgres;`,
    `GRANT EXECUTE ON FUNCTION realm.rpc_realm_sync_apply(jsonb, boolean, text) TO postgres;`,
    `GRANT EXECUTE ON FUNCTION realm.rpc_realm_apply_snapshot(jsonb, bigint) TO postgres;`,
    `GRANT EXECUTE ON FUNCTION realm.rpc_realm_sync_pull(bigint, integer) TO postgres;`,

    ...triggerStatements,
  ];
}

export function parseCliArgs(argv = []) {
  let target = 'legacy';
  let apply = false;
  let dryRun = true;
  let pgUrl = null;
  let printSql = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') {
      apply = true;
      dryRun = false;
    } else if (arg === '--dry-run') {
      dryRun = true;
      apply = false;
    } else if (arg === '--print-sql') {
      printSql = true;
    } else if (arg === '--target' && argv[i + 1]) {
      target = String(argv[i + 1]).trim().toLowerCase();
      i += 1;
    } else if (arg.startsWith('--target=')) {
      target = String(arg.slice('--target='.length)).trim().toLowerCase();
    } else if (arg === '--pg-url' && argv[i + 1]) {
      pgUrl = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--pg-url=')) {
      pgUrl = arg.slice('--pg-url='.length);
    }
  }
  return { target, apply, dryRun, pgUrl, printSql };
}

async function applyToSingleTarget(targetName, statements, { connectionString = null, pgUrl = null, env = process.env } = {}) {
  assertNeverSupaTarget(targetName);
  const resolvedUrl = connectionString || resolveRealmPgUrl(targetName, { env, pgUrl }).connectionString;
  assertNeverSupaTarget(resolvedUrl);

  const client = new Client({ connectionString: resolvedUrl });
  try {
    await client.connect();
  } catch (err) {
    await client.end().catch(() => {});
    throw new Error(`Failed to connect to PostgreSQL target '${targetName}': ${err?.message || 'unknown error'}`);
  }

  try {
    await client.query('BEGIN');
    for (const sql of statements) {
      await client.query(sql);
    }
    await client.query('COMMIT');
    return { target: targetName, appliedStatements: statements.length };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end().catch(() => {});
  }
}

function redactPgUrl(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    const authPart = parsed.username || parsed.password
      ? `${parsed.username || ''}:***@`
      : '';
    return `${parsed.protocol}//${authPart}${parsed.host || ''}${parsed.pathname || ''}`;
  } catch {
    return raw.replace(/\/\/([^:/@\s]*):([^@\s]+)@/g, '//$1:***@');
  }
}

export async function runMigration(argv = process.argv.slice(2), opts = {}) {
  const { target, apply, dryRun, pgUrl, printSql } = parseCliArgs(argv);
  assertNeverSupaTarget(target);
  if (!['legacy', 'tuf', 'both'].includes(target)) {
    throw new Error(`Invalid --target '${target}'. Expected legacy | tuf | both.`);
  }
  if (target === 'both' && pgUrl) {
    throw new Error(
      "PG_URL_FORBIDDEN_WITH_TARGET_BOTH: cannot combine --pg-url with --target both; configure PG_URL_LEGACY and PG_URL_TUF instead.",
    );
  }

  const targets = target === 'both' ? ['legacy', 'tuf'] : [target];
  const previewStatements = buildV28RealmSchemaStatements(targets[0]);

  if (dryRun || !apply) {
    return {
      mode: 'dry-run',
      applied: false,
      supaExcluded: true,
      target,
      targets,
      tableCount: REALM_SYNC_TABLES.length,
      statementCount: previewStatements.length,
      statements: printSql ? previewStatements : undefined,
      previewStatements,
    };
  }

  const env = opts?.env || process.env;
  const resolvedTargets = targets.map((t) => {
    const resolved = resolveRealmPgUrl(t, {
      env,
      pgUrl: targets.length === 1 ? pgUrl : null,
    });
    assertNeverSupaTarget(resolved.connectionString);
    return {
      targetName: t,
      connectionString: resolved.connectionString,
      statements: buildV28RealmSchemaStatements(t),
    };
  });

  if (resolvedTargets.length > 1) {
    const seenUrls = new Set();
    for (const item of resolvedTargets) {
      const normalizedUrl = String(item.connectionString).trim();
      if (seenUrls.has(normalizedUrl)) {
        throw new Error(
          `COLLIDING_PG_TARGETS_FOR_BOTH: legacy and tuf resolved to identical PostgreSQL URL '${redactPgUrl(normalizedUrl)}'`,
        );
      }
      seenUrls.add(normalizedUrl);
    }
  }

  const applyFn = typeof opts?.applyTargetFn === 'function' ? opts.applyTargetFn : applyToSingleTarget;
  const appliedResults = [];
  for (const item of resolvedTargets) {
    const res = await applyFn(item.targetName, item.statements, {
      connectionString: item.connectionString,
      pgUrl: targets.length === 1 ? pgUrl : null,
      env,
    });
    appliedResults.push(res);
  }
  return {
    mode: 'apply',
    applied: true,
    supaExcluded: true,
    target,
    targets,
    tableCount: REALM_SYNC_TABLES.length,
    statementCount: previewStatements.length,
    appliedResults,
  };
}

const isMainModule = (() => {
  if (!process.argv[1]) return false;
  const argPath = path.resolve(process.argv[1]);
  return process.platform === 'win32'
    ? argPath.toLowerCase() === __filename.toLowerCase()
    : argPath === __filename;
})();

if (isMainModule) {
  runMigration(process.argv.slice(2))
    .then((res) => {
      console.log(
        `[migrate_v2_8_realm_schema] Mode: ${res.mode.toUpperCase()} | Target: ${res.target} (${res.targets.join(',')}) | Statements: ${res.statementCount} | SUPA_EXCLUDED=${res.supaExcluded}`,
      );
      if (res.mode === 'dry-run') {
        if (res.statements) {
          res.statements.forEach((sql, idx) => {
            console.log(`\n-- [${idx + 1}/${res.statementCount}]\n${sql}`);
          });
        }
        console.log('[migrate_v2_8_realm_schema] DRY-RUN complete. No database writes executed. Pass --apply to execute.');
      } else {
        console.log('[migrate_v2_8_realm_schema] APPLY complete:', JSON.stringify(res.appliedResults));
      }
    })
    .catch((err) => {
      console.error('[migrate_v2_8_realm_schema] FATAL:', err?.message || String(err));
      process.exit(1);
    });
}
