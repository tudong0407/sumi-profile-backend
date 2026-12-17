/**
 * scripts/migrate_v3_0_outposts_schema.mjs
 *
 * Idempotent Phase 3.0B (`Tiền Đồn & Đồn Điền Viễn Chinh`) Schema & LAN Sync Migration
 * for isolated `realm.*` on LEGACY <-> TUF ONLY.
 *
 * Rules:
 * - SUPA_EXCLUDED = true (0 tables, 0 bytes, 0 triggers on Cloud SUPA).
 * - Rejects `--target supa`, `--target all`, and any supabase.co URL with `SUPA_FORBIDDEN_FOR_REALM`.
 * - Adds `realm.outposts`, `realm.outpost_tiles`, and nullable `from_outpost_id`, `to_outpost_id`,
 *   `relay_meta` on `realm.marches`.
 * - Refreshes `realm.rpc_realm_sync_apply` & `realm.rpc_realm_apply_snapshot` for all 15 tables
 *   and attaches `trg_realm_sync_capture` triggers to `realm.outposts` and `realm.outpost_tiles`.
 *
 * Usage:
 *   node scripts/migrate_v3_0_outposts_schema.mjs --dry-run
 *   node scripts/migrate_v3_0_outposts_schema.mjs --target both --dry-run
 *   node scripts/migrate_v3_0_outposts_schema.mjs --target legacy --apply
 *   node scripts/migrate_v3_0_outposts_schema.mjs --target tuf --apply
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';
import {
  assertNeverSupaTarget,
  resolveRealmPgUrl,
} from '../src/services/realm/realmDbService.js';
import { REALM_SYNC_TABLES as V28_REALM_SYNC_TABLES } from './migrate_v2_8_realm_schema.mjs';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);

export const SUPA_EXCLUDED = true;

export const OUTPOST_SYNC_TABLES = Object.freeze([
  Object.freeze({
    tableName: 'outposts',
    pkColumn: 'outpost_id',
    columns: Object.freeze([
      'outpost_id', 'season_id', 'player_id', 'user_id', 'name', 'specialty',
      'center_q', 'center_r', 'biome_id', 'level', 'hp', 'max_hp', 'def_power',
      'food_stock', 'water_stock', 'inventory_json', 'garrison_json',
      'auto_convoy_json', 'status', 'last_upkeep_at', 'ruined_at', 'meta',
      'created_at', 'updated_at',
    ]),
  }),
  Object.freeze({
    tableName: 'outpost_tiles',
    pkColumn: 'tile_key',
    columns: Object.freeze([
      'tile_key', 'season_id', 'outpost_id', 'q', 'r', 'slot_index',
      'building_id', 'building_level', 'updated_at',
    ]),
  }),
]);

/**
 * All 15 realm.* sync tables in strict topological parent-before-child order
 * (v2.8 base 13 tables + Phase 3.0B outposts & outpost_tiles + upgraded marches columns).
 */
export const V30_REALM_SYNC_TABLES = Object.freeze((() => {
  const out = [];
  for (const t of V28_REALM_SYNC_TABLES) {
    if (t.tableName === 'marches') {
      out.push(Object.freeze({
        ...t,
        columns: Object.freeze([
          ...t.columns,
          'from_outpost_id',
          'to_outpost_id',
          'relay_meta',
        ]),
      }));
    } else {
      out.push(t);
    }
    if (t.tableName === 'citadel_tiles') {
      out.push(...OUTPOST_SYNC_TABLES);
    }
  }
  return out;
})());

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
  const selectExprList = columns
    .map((c) => (tableName === 'marches' && c === 'relay_meta'
      ? `COALESCE(${quoteIdent(c)}, '{}'::jsonb)`
      : quoteIdent(c)))
    .join(', ');
  const nonPkCols = columns.filter((c) => c !== pkColumn);
  const updateAssignments = nonPkCols
    .map((c) => `${quoteIdent(c)} = EXCLUDED.${quoteIdent(c)}`)
    .join(', ');
  return [
    `INSERT INTO ${qTable} (${colList})`,
    `SELECT ${selectExprList} FROM jsonb_populate_record(NULL::${qTable}, ${rowVar})`,
    `ON CONFLICT (${quoteIdent(pkColumn)}) DO UPDATE SET ${updateAssignments};`,
  ].join('\n        ');
}

/**
 * Generates idempotent SQL DDL statements for Phase 3.0B Forward Outposts in isolated `realm.*`.
 */
export function buildV30OutpostsSchemaStatements(nodeName = 'legacy') {
  assertNeverSupaTarget(nodeName);
  const safeNode =
    String(nodeName || 'legacy')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '') || 'legacy';
  assertNeverSupaTarget(safeNode);
  if (safeNode === 'render') {
    throw new Error("RENDER_FORBIDDEN_FOR_REALM: 'render' cannot run realm.* outposts migration");
  }

  const allowedLiteral = V30_REALM_SYNC_TABLES.map((t) => `'${escapeSqlLiteral(t.tableName)}'`).join(', ');

  const upsertBlocks = V30_REALM_SYNC_TABLES.map((t) => {
    const tName = escapeSqlLiteral(t.tableName);
    return `
      IF v_table = '${tName}' THEN
        ${buildUpsertSqlForTable(t, 'v_row')}
      END IF;`;
  }).join('\n');

  const deleteBlocks = [...V30_REALM_SYNC_TABLES].reverse().map((t) => {
    const tName = escapeSqlLiteral(t.tableName);
    const pkCol = escapeSqlLiteral(t.pkColumn);
    return `
      IF v_table = '${tName}' THEN
        DELETE FROM realm.${quoteIdent(t.tableName)}
        WHERE ${quoteIdent(t.pkColumn)} = (v_pk ->> '${pkCol}');
      END IF;`;
  }).join('\n');

  const snapshotDeleteBlocks = [...V30_REALM_SYNC_TABLES].reverse().map((t) => {
    const tName = escapeSqlLiteral(t.tableName);
    return `
    IF p_snapshot ? '${tName}' OR p_snapshot ? 'realm.${tName}' THEN
      DELETE FROM realm.${quoteIdent(t.tableName)};
    END IF;`;
  }).join('\n');

  const snapshotInsertBlocks = V30_REALM_SYNC_TABLES.map((t) => {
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
      SELECT ${t.columns.map((c) => (t.tableName === 'marches' && c === 'relay_meta' ? `COALESCE(r.${quoteIdent(c)}, '{}'::jsonb)` : `r.${quoteIdent(c)}`)).join(', ')}
      FROM jsonb_array_elements(v_rows) AS e(val)
      CROSS JOIN LATERAL jsonb_populate_record(NULL::${qTable}, e.val) AS r
      ON CONFLICT (${quoteIdent(t.pkColumn)}) DO UPDATE SET ${updateAssignments};
      GET DIAGNOSTICS v_rc = ROW_COUNT;
      v_applied_rows := v_applied_rows + v_rc;
    END IF;`;
  }).join('\n');

  const triggerStatements = OUTPOST_SYNC_TABLES.map(
    ({ tableName, pkColumn }) => `DROP TRIGGER IF EXISTS "trg_realm_sync_capture" ON realm.${quoteIdent(tableName)};
CREATE TRIGGER "trg_realm_sync_capture"
  AFTER INSERT OR UPDATE OR DELETE ON realm.${quoteIdent(tableName)}
  FOR EACH ROW
  EXECUTE FUNCTION realm.fn_realm_capture_sync_change('${escapeSqlLiteral(pkColumn)}', '${escapeSqlLiteral(safeNode)}');`,
  );

  return [
    `CREATE SCHEMA IF NOT EXISTS realm;`,

    `CREATE TABLE IF NOT EXISTS realm.outposts (
  outpost_id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES realm.seasons(season_id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES realm.players(player_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT 'Tiền Đồn Viễn Chinh',
  specialty TEXT NOT NULL DEFAULT 'farm_estate' CHECK (specialty IN ('farm_estate', 'supply_fort', 'mining_camp')),
  center_q INTEGER NOT NULL,
  center_r INTEGER NOT NULL,
  biome_id INTEGER NOT NULL DEFAULT 1,
  level INTEGER NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 3),
  hp INTEGER NOT NULL DEFAULT 600 CHECK (hp >= 0),
  max_hp INTEGER NOT NULL DEFAULT 600 CHECK (max_hp > 0),
  def_power INTEGER NOT NULL DEFAULT 120 CHECK (def_power >= 0),
  food_stock INTEGER NOT NULL DEFAULT 0 CHECK (food_stock >= 0),
  water_stock INTEGER NOT NULL DEFAULT 0 CHECK (water_stock >= 0),
  inventory_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  garrison_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  auto_convoy_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'decaying', 'ruined')),
  last_upkeep_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ruined_at TIMESTAMPTZ,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (season_id, center_q, center_r)
);`,

    `ALTER TABLE realm.outposts ADD COLUMN IF NOT EXISTS ruined_at TIMESTAMPTZ;`,
    `ALTER TABLE realm.outposts ADD COLUMN IF NOT EXISTS meta JSONB NOT NULL DEFAULT '{}'::jsonb;`,

    `CREATE TABLE IF NOT EXISTS realm.outpost_tiles (
  tile_key TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES realm.seasons(season_id) ON DELETE CASCADE,
  outpost_id TEXT NOT NULL REFERENCES realm.outposts(outpost_id) ON DELETE CASCADE,
  q INTEGER NOT NULL,
  r INTEGER NOT NULL,
  slot_index INTEGER NOT NULL DEFAULT 0 CHECK (slot_index BETWEEN 0 AND 3),
  building_id TEXT,
  building_level INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (season_id, outpost_id, q, r, slot_index)
);`,

    `ALTER TABLE realm.marches ADD COLUMN IF NOT EXISTS from_outpost_id TEXT;`,
    `ALTER TABLE realm.marches ADD COLUMN IF NOT EXISTS to_outpost_id TEXT;`,
    `ALTER TABLE realm.marches ADD COLUMN IF NOT EXISTS relay_meta JSONB DEFAULT '{}'::jsonb;`,

    `CREATE INDEX IF NOT EXISTS idx_realm_outposts_owner ON realm.outposts (season_id, user_id, status);`,
    `CREATE INDEX IF NOT EXISTS idx_realm_outposts_coords ON realm.outposts (season_id, center_q, center_r);`,
    `CREATE INDEX IF NOT EXISTS idx_realm_outpost_tiles_outpost ON realm.outpost_tiles (outpost_id);`,
    `CREATE INDEX IF NOT EXISTS idx_realm_marches_outposts ON realm.marches (season_id, from_outpost_id, to_outpost_id);`,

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

    `REVOKE ALL ON FUNCTION realm.rpc_realm_sync_apply(jsonb, boolean, text) FROM PUBLIC;`,
    `REVOKE ALL ON FUNCTION realm.rpc_realm_apply_snapshot(jsonb, bigint) FROM PUBLIC;`,
    `GRANT EXECUTE ON FUNCTION realm.rpc_realm_sync_apply(jsonb, boolean, text) TO postgres;`,
    `GRANT EXECUTE ON FUNCTION realm.rpc_realm_apply_snapshot(jsonb, bigint) TO postgres;`,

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
      'PG_URL_FORBIDDEN_WITH_TARGET_BOTH: cannot combine --pg-url with --target both; configure PG_URL_LEGACY and PG_URL_TUF instead.',
    );
  }

  const targets = target === 'both' ? ['legacy', 'tuf'] : [target];
  const previewStatements = buildV30OutpostsSchemaStatements(targets[0]);

  if (dryRun || !apply) {
    return {
      mode: 'dry-run',
      applied: false,
      supaExcluded: SUPA_EXCLUDED,
      target,
      targets,
      newTableCount: OUTPOST_SYNC_TABLES.length,
      tableCount: V30_REALM_SYNC_TABLES.length,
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
      statements: buildV30OutpostsSchemaStatements(t),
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
    supaExcluded: SUPA_EXCLUDED,
    target,
    targets,
    newTableCount: OUTPOST_SYNC_TABLES.length,
    tableCount: V30_REALM_SYNC_TABLES.length,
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
        `[migrate_v3_0_outposts_schema] Mode: ${res.mode.toUpperCase()} | Target: ${res.target} (${res.targets.join(',')}) | Tables: ${res.tableCount} (+${res.newTableCount}) | Statements: ${res.statementCount} | SUPA_EXCLUDED=${res.supaExcluded}`,
      );
      if (res.mode === 'dry-run') {
        if (res.statements) {
          res.statements.forEach((sql, idx) => {
            console.log(`\n-- [${idx + 1}/${res.statementCount}]\n${sql}`);
          });
        }
        console.log('[migrate_v3_0_outposts_schema] DRY-RUN complete. No database writes executed. Pass --apply to execute.');
      } else {
        console.log('[migrate_v3_0_outposts_schema] APPLY complete:', JSON.stringify(res.appliedResults));
      }
    })
    .catch((err) => {
      console.error('[migrate_v3_0_outposts_schema] FATAL:', err?.message || String(err));
      process.exit(1);
    });
}
