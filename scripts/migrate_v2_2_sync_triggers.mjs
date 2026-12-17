/**
 * scripts/migrate_v2_2_sync_triggers.mjs
 *
 * Ver 2.2 Trigger Delta Sync Schema & Topological RPC Migration Generator/Runner:
 *  - Tables: public.sumi_sync_state, public.sumi_sync_log
 *  - Trigger function: public.fn_sumi_capture_sync_change() across all 59 gameplay tables
 *  - RPCs:
 *      - public.rpc_sumi_sync_apply(p_changes jsonb, p_sequences jsonb, p_revert_deletes jsonb DEFAULT '[]'::jsonb, p_record_log boolean DEFAULT false, p_origin_node text DEFAULT NULL)
 *      - public.rpc_sumi_sync_pull(p_after_seq bigint DEFAULT 0, p_limit integer DEFAULT 500)
 *
 * Usage:
 *   node scripts/migrate_v2_2_sync_triggers.mjs --target legacy --dry-run
 *   node scripts/migrate_v2_2_sync_triggers.mjs --target tuf --apply
 *   node scripts/migrate_v2_2_sync_triggers.mjs --target supa --apply
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

export const EXCLUDED_SYNC_TABLES = new Set(['sumi_sync_log', 'sumi_sync_state', 'ai_chat_messages', 'battle_logs']);
export const EXCLUDED_SYNC_SEQUENCES = new Set(['sumi_sync_log_seq_seq', 'ai_chat_messages_id_seq']);

export const V27_MEGA_SYNC_TABLES = Object.freeze([
  'user_wish_profiles',
  'server_wish_tree_daily',
  'anti_clone_flags',
]);

export const V27_MEGA_SUPPLEMENTAL_SQL = `
CREATE TABLE IF NOT EXISTS public.user_wish_profiles (
  user_id TEXT PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  blessing_points INTEGER NOT NULL DEFAULT 0,
  lifetime_points INTEGER NOT NULL DEFAULT 0,
  owned_titles JSONB NOT NULL DEFAULT '[]'::jsonb,
  equipped_title TEXT,
  daily_date TEXT,
  silk_used INTEGER NOT NULL DEFAULT 0,
  silk_vouchers_used INTEGER NOT NULL DEFAULT 0,
  sky_used INTEGER NOT NULL DEFAULT 0,
  celestial_used INTEGER NOT NULL DEFAULT 0,
  tree_points_today INTEGER NOT NULL DEFAULT 0,
  bloom_claimed_date TEXT,
  buff_exp_until TIMESTAMPTZ,
  buff_explorer_until TIMESTAMPTZ,
  buff_fishing_until TIMESTAMPTZ,
  buff_dongphu_until TIMESTAMPTZ,
  weekly_shop_week TEXT,
  weekly_shop_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.server_wish_tree_daily (
  day_key TEXT PRIMARY KEY,
  total_points INTEGER NOT NULL DEFAULT 0,
  bloom_started_at TIMESTAMPTZ,
  bloom_expires_at TIMESTAMPTZ,
  top_donors JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.anti_clone_flags (
  cluster_key TEXT PRIMARY KEY,
  anchor_user_id TEXT NOT NULL,
  member_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  risk_score INTEGER NOT NULL DEFAULT 0,
  reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'flagged',
  is_frozen BOOLEAN NOT NULL DEFAULT TRUE,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  resolved_by TEXT
);
`;

export const SEPAY_QR_SYNC_TABLES = Object.freeze([
  'sepay_qr_orders',
  'sepay_webhook_events',
  'sepay_discord_outbox',
]);

export const SEPAY_QR_SUPPLEMENTAL_SQL = `
CREATE TABLE IF NOT EXISTS public.sepay_qr_orders (
  order_code TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  message_id TEXT,
  staff_id TEXT NOT NULL,
  staff_name TEXT,
  note TEXT,
  bank_code TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_name TEXT NOT NULL,
  expected_amount BIGINT NOT NULL CHECK (expected_amount > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','expired','paid_late','amount_mismatch')),
  qr_url TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  paid_at TIMESTAMPTZ,
  paid_amount BIGINT,
  sepay_tx_id TEXT,
  reference_code TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.sepay_webhook_events (
  sepay_tx_id TEXT PRIMARY KEY,
  order_code TEXT,
  gateway TEXT,
  account_last4 TEXT,
  transfer_type TEXT,
  transfer_amount BIGINT,
  reference_code TEXT,
  transaction_date_utc TIMESTAMPTZ,
  verdict_success BOOLEAN NOT NULL,
  outcome TEXT NOT NULL,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.sepay_discord_outbox (
  job_id TEXT PRIMARY KEY,
  order_code TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('paid','amount_mismatch','paid_late','expired','duplicate_payment')),
  channel_id TEXT NOT NULL,
  message_id TEXT,
  accounting_channel_id TEXT NOT NULL,
  edit_payload JSONB,
  channel_notice_payload JSONB,
  accounting_payload JSONB,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','claimed','done','failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

function escapeSqlLiteral(val) {
  return String(val).replace(/'/g, "''");
}

function unquoteIdent(raw) {
  const s = String(raw || '').trim();
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    return s.slice(1, -1).replace(/""/g, '"');
  }
  return s;
}

export function splitIdentList(rawList) {
  if (Array.isArray(rawList)) {
    return rawList.map((s) => unquoteIdent(s)).filter(Boolean);
  }
  let str = String(rawList || '').trim();
  if (!str) return [];
  if (str.startsWith('{') && str.endsWith('}')) {
    str = str.slice(1, -1).trim();
    if (!str) return [];
  }
  return str
    .split(',')
    .map((s) => unquoteIdent(s))
    .filter(Boolean);
}

/**
 * Splits a CREATE TABLE (...) body by top-level commas while respecting quotes, parens, and comments.
 */
function splitTopLevelSqlItems(body) {
  const items = [];
  let start = 0;
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    const next = body[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'" && next === "'") {
        i++;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '"' && next === '"') {
        i++;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === '(') {
      depth++;
      continue;
    }
    if (ch === ')') {
      if (depth > 0) depth--;
      continue;
    }
    if (ch === ',' && depth === 0) {
      const slice = body.slice(start, i).trim();
      if (slice) items.push(slice);
      start = i + 1;
    }
  }
  const tail = body.slice(start).trim();
  if (tail) items.push(tail);
  return items;
}

/**
 * Finds top-level keyword position (outside quotes/parens) case-insensitively.
 */
function findTopLevelKeyword(str, keyword) {
  const upper = str.toUpperCase();
  const kwUpper = keyword.toUpperCase();
  let depth = 0;
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const next = str[i + 1];
    if (inSingle) {
      if (ch === "'" && next === "'") i++;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '"' && next === '"') i++;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") { inSingle = true; continue; }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === '(') { depth++; continue; }
    if (ch === ')') { if (depth > 0) depth--; continue; }
    if (depth === 0 && upper.startsWith(kwUpper, i)) {
      const prevCh = i === 0 ? ' ' : str[i - 1];
      const afterCh = i + kwUpper.length >= str.length ? ' ' : str[i + kwUpper.length];
      if (/[\s,(]/.test(prevCh) && /[\s(]/.test(afterCh)) {
        return i;
      }
    }
  }
  return -1;
}

function parseColumnClause(itemSql) {
  const trimmed = itemSql.trim();
  if (/^(?:CONSTRAINT|PRIMARY\s+KEY|UNIQUE|FOREIGN\s+KEY|CHECK)\b/i.test(trimmed)) {
    return null;
  }

  let name = '';
  let rest = '';
  if (trimmed.startsWith('"')) {
    const m = trimmed.match(/^"((?:""|[^"])+)"\s+([\s\S]+)$/);
    if (!m) return null;
    name = m[1].replace(/""/g, '"');
    rest = m[2].trim();
  } else {
    const m = trimmed.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s+([\s\S]+)$/);
    if (!m) return null;
    name = m[1];
    rest = m[2].trim();
  }

  const inlinePk = /\bPRIMARY\s+KEY\b/i.test(rest);
  const inlineUnique = findTopLevelKeyword(rest, 'UNIQUE') >= 0;
  const notNull = inlinePk || /\bNOT\s+NULL\b/i.test(rest);

  const kwPositions = [
    findTopLevelKeyword(rest, 'DEFAULT'),
    findTopLevelKeyword(rest, 'NOT NULL'),
    findTopLevelKeyword(rest, 'NULL'),
    findTopLevelKeyword(rest, 'PRIMARY KEY'),
    findTopLevelKeyword(rest, 'REFERENCES'),
    findTopLevelKeyword(rest, 'CHECK'),
    findTopLevelKeyword(rest, 'UNIQUE'),
  ].filter((p) => p >= 0);

  const typeEnd = kwPositions.length > 0 ? Math.min(...kwPositions) : rest.length;
  const colType = rest.slice(0, typeEnd).trim().replace(/\s+/g, ' ');

  let defaultExpr = null;
  const defPos = findTopLevelKeyword(rest, 'DEFAULT');
  if (defPos >= 0) {
    const afterDef = rest.slice(defPos + 'DEFAULT'.length).trim();
    const afterPositions = [
      findTopLevelKeyword(afterDef, 'NOT NULL'),
      findTopLevelKeyword(afterDef, 'NULL'),
      findTopLevelKeyword(afterDef, 'PRIMARY KEY'),
      findTopLevelKeyword(afterDef, 'REFERENCES'),
      findTopLevelKeyword(afterDef, 'CHECK'),
      findTopLevelKeyword(afterDef, 'UNIQUE'),
    ].filter((p) => p >= 0);
    const defEnd = afterPositions.length > 0 ? Math.min(...afterPositions) : afterDef.length;
    defaultExpr = afterDef.slice(0, defEnd).trim() || null;
  }

  let inlineFk = null;
  const refMatch = rest.match(/\bREFERENCES\s+(?:public\.)?(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\s*\(([^)]+)\)/i);
  if (refMatch) {
    inlineFk = {
      constraintName: `${name}_inline_fkey`,
      columns: [name],
      refTable: refMatch[1] || refMatch[2],
      refColumns: splitIdentList(refMatch[3]),
    };
  }

  return {
    column: {
      name,
      type: colType,
      notNull,
      defaultExpr,
    },
    inlinePk,
    inlineUnique,
    inlineFk,
  };
}

/**
 * Extracts matching parenthesized body starting at openParenIdx.
 */
function extractParenBody(sql, openParenIdx) {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;

  for (let i = openParenIdx; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'" && next === "'") i++;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '"' && next === '"') i++;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === '-' && next === '-') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === "'") { inSingle = true; continue; }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth--;
      if (depth === 0) {
        return {
          body: sql.slice(openParenIdx + 1, i),
          endIdx: i,
        };
      }
    }
  }
  throw new Error('Unclosed parenthesis in CREATE TABLE statement');
}

/**
 * Parses PostgreSQL SQL dump (such as output/supabase_full_backup.sql) into schema metadata.
 */
export function parseSchemaMetaFromSql(sql) {
  const source = String(sql || '');
  const tableMap = new Map();
  const fks = [];
  const sequenceMap = new Map();

  // 1. Parse CREATE SEQUENCE statements
  const seqRegex = /CREATE\s+SEQUENCE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))([^;]*);/gi;
  for (const m of source.matchAll(seqRegex)) {
    const seqName = m[1] || m[2];
    if (!seqName || EXCLUDED_SYNC_SEQUENCES.has(seqName)) continue;
    const opts = m[3] || '';
    const incMatch = opts.match(/\bINCREMENT\s+BY\s+(\d+)/i);
    sequenceMap.set(seqName, {
      seqName,
      qualifiedName: `public.${seqName}`,
      tableName: null,
      columnName: null,
      incrementBy: incMatch ? Number(incMatch[1]) : 1,
    });
  }

  // 2. Parse CREATE TABLE statements (brace/quote aware)
  const createTableHeader = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\s*\(/gi;
  for (const m of source.matchAll(createTableHeader)) {
    const tableName = m[1] || m[2];
    if (!tableName || EXCLUDED_SYNC_TABLES.has(tableName)) continue;
    const openParenIdx = m.index + m[0].length - 1;
    const { body } = extractParenBody(source, openParenIdx);
    const items = splitTopLevelSqlItems(body);

    const columns = [];
    const pkColumns = [];
    const uniqueConstraints = [];
    const partialUniqueIndexes = [];
    const tableFks = [];

    for (const item of items) {
      const tablePkMatch = item.match(/^(?:CONSTRAINT\s+"?([^"\s]+)"?\s+)?PRIMARY\s+KEY\s*\(([^)]+)\)/i);
      if (tablePkMatch) {
        pkColumns.push(...splitIdentList(tablePkMatch[2]));
        continue;
      }

      const tableUqMatch = item.match(/^(?:CONSTRAINT\s+"?([^"\s]+)"?\s+)?UNIQUE\s*\(([^)]+)\)/i);
      if (tableUqMatch) {
        uniqueConstraints.push({
          constraintName: tableUqMatch[1] || `${tableName}_uq_${uniqueConstraints.length + 1}`,
          columns: splitIdentList(tableUqMatch[2]),
        });
        continue;
      }

      const tableFkMatch = item.match(/^(?:CONSTRAINT\s+"?([^"\s]+)"?\s+)?FOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES\s+(?:public\.)?(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\s*\(([^)]+)\)/i);
      if (tableFkMatch) {
        const refTable = tableFkMatch[3] || tableFkMatch[4];
        if (!EXCLUDED_SYNC_TABLES.has(refTable)) {
          const fk = {
            constraintName: tableFkMatch[1] || `${tableName}_fkey`,
            table: tableName,
            columns: splitIdentList(tableFkMatch[2]),
            refTable,
            refColumns: splitIdentList(tableFkMatch[5]),
          };
          tableFks.push(fk);
          fks.push(fk);
        }
        continue;
      }

      const parsedCol = parseColumnClause(item);
      if (!parsedCol) continue;
      columns.push(parsedCol.column);
      if (parsedCol.inlinePk && !pkColumns.includes(parsedCol.column.name)) {
        pkColumns.push(parsedCol.column.name);
      }
      if (parsedCol.inlineUnique) {
        uniqueConstraints.push({
          constraintName: `${tableName}_${parsedCol.column.name}_key`,
          columns: [parsedCol.column.name],
        });
      }
      if (parsedCol.inlineFk && !EXCLUDED_SYNC_TABLES.has(parsedCol.inlineFk.refTable)) {
        const fk = { table: tableName, ...parsedCol.inlineFk };
        tableFks.push(fk);
        fks.push(fk);
      }

      // Check column DEFAULT nextval('...'::regclass)
      if (parsedCol.column.defaultExpr) {
        const nvMatch = parsedCol.column.defaultExpr.match(/nextval\('(?:public\.)?(?:"([^"]+)"|([^':]+))/i);
        if (nvMatch) {
          const seqName = unquoteIdent(nvMatch[1] || nvMatch[2]);
          if (seqName && !EXCLUDED_SYNC_SEQUENCES.has(seqName)) {
            const prev = sequenceMap.get(seqName) || {
              seqName,
              qualifiedName: `public.${seqName}`,
              tableName: null,
              columnName: null,
              incrementBy: 1,
            };
            if (!prev.tableName) prev.tableName = tableName;
            if (!prev.columnName) prev.columnName = parsedCol.column.name;
            sequenceMap.set(seqName, prev);
          }
        }
      }
    }

    tableMap.set(tableName, {
      tableName,
      columns,
      pkColumns,
      uniqueConstraints,
      partialUniqueIndexes,
      fks: tableFks,
    });
  }

  // 3. Parse ALTER TABLE ... ADD CONSTRAINT ... PRIMARY KEY
  const pkRegex = /ALTER\s+TABLE\s+(?:ONLY\s+)?(?:public\.)?(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\s+ADD\s+CONSTRAINT\s+(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\s+PRIMARY\s+KEY\s*\(([^)]+)\)\s*;/gi;
  for (const m of source.matchAll(pkRegex)) {
    const tableName = m[1] || m[2];
    const detail = tableMap.get(tableName);
    if (!detail) continue;
    detail.pkColumns = splitIdentList(m[5]);
  }

  // 4. Parse ALTER TABLE ... ADD CONSTRAINT ... UNIQUE
  const uqRegex = /ALTER\s+TABLE\s+(?:ONLY\s+)?(?:public\.)?(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\s+ADD\s+CONSTRAINT\s+(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\s+UNIQUE\s*\(([^)]+)\)\s*;/gi;
  for (const m of source.matchAll(uqRegex)) {
    const tableName = m[1] || m[2];
    const constraintName = m[3] || m[4];
    const detail = tableMap.get(tableName);
    if (!detail) continue;
    detail.uniqueConstraints.push({
      constraintName,
      columns: splitIdentList(m[5]),
    });
  }

  // 4b. Parse CREATE UNIQUE INDEX ... ON ... (...) WHERE ...;
  const createUniqueIdxHeader = /CREATE\s+UNIQUE\s+INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\s+ON\s+(?:public\.)?(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))(?:\s+USING\s+[a-zA-Z0-9_]+)?\s*\(/gi;
  for (const m of source.matchAll(createUniqueIdxHeader)) {
    const indexName = m[1] || m[2];
    const tableName = m[3] || m[4];
    if (!indexName || !tableName || indexName === 'uq_explorer_active_user') continue;
    const detail = tableMap.get(tableName);
    if (!detail) continue;
    const openParenIdx = m.index + m[0].length - 1;
    const { body: colsBody, endIdx } = extractParenBody(source, openParenIdx);
    let semiIdx = -1;
    let inSingle = false;
    for (let i = endIdx + 1; i < source.length; i++) {
      const ch = source[i];
      if (inSingle) {
        if (ch === "'" && source[i + 1] === "'") i++;
        else if (ch === "'") inSingle = false;
        continue;
      }
      if (ch === "'") { inSingle = true; continue; }
      if (ch === ';') { semiIdx = i; break; }
    }
    const tail = (semiIdx >= 0 ? source.slice(endIdx + 1, semiIdx) : source.slice(endIdx + 1)).trim();
    const whereMatch = tail.match(/(?:^|\s)WHERE\s+([\s\S]+)$/i);
    const columns = splitIdentList(colsBody)
      .map((c) => unquoteIdent(c.replace(/\s+(?:ASC|DESC|NULLS\s+(?:FIRST|LAST))$/i, '').trim()))
      .filter(Boolean);
    if (columns.length === 0) continue;
    if (whereMatch) {
      const predicate = whereMatch[1].trim();
      if (predicate) {
        detail.partialUniqueIndexes.push({
          indexName,
          columns,
          predicate,
        });
      }
    } else if (!detail.uniqueConstraints.some((u) => u.constraintName === indexName)) {
      detail.uniqueConstraints.push({
        constraintName: indexName,
        columns,
      });
    }
  }

  // 5. Parse ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY
  const fkRegex = /ALTER\s+TABLE\s+(?:ONLY\s+)?(?:public\.)?(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\s+ADD\s+CONSTRAINT\s+(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\s+FOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES\s+(?:public\.)?(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\s*\(([^)]+)\)([^;]*);/gi;
  for (const m of source.matchAll(fkRegex)) {
    const tableName = m[1] || m[2];
    const constraintName = m[3] || m[4];
    const cols = splitIdentList(m[5]);
    const refTable = m[6] || m[7];
    const refCols = splitIdentList(m[8]);
    const tail = m[9] || '';
    if (EXCLUDED_SYNC_TABLES.has(tableName) || EXCLUDED_SYNC_TABLES.has(refTable)) continue;

    const onDeleteMatch = tail.match(/\bON\s+DELETE\s+(CASCADE|SET\s+NULL|SET\s+DEFAULT|RESTRICT|NO\s+ACTION)/i);
    const onUpdateMatch = tail.match(/\bON\s+UPDATE\s+(CASCADE|SET\s+NULL|SET\s+DEFAULT|RESTRICT|NO\s+ACTION)/i);

    const fk = {
      constraintName,
      table: tableName,
      columns: cols,
      refTable,
      refColumns: refCols,
      onDelete: onDeleteMatch ? onDeleteMatch[1].toUpperCase() : 'NO ACTION',
      onUpdate: onUpdateMatch ? onUpdateMatch[1].toUpperCase() : 'NO ACTION',
    };
    fks.push(fk);
    const detail = tableMap.get(tableName);
    if (detail) detail.fks.push(fk);
  }

  // 6. Parse ALTER SEQUENCE ... OWNED BY ...
  const ownedByRegex = /ALTER\s+SEQUENCE\s+(?:public\.)?(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\s+OWNED\s+BY\s+(?:public\.)?(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\.(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\s*;/gi;
  for (const m of source.matchAll(ownedByRegex)) {
    const seqName = m[1] || m[2];
    const tableName = m[3] || m[4];
    const columnName = m[5] || m[6];
    if (!seqName || EXCLUDED_SYNC_SEQUENCES.has(seqName)) continue;
    const prev = sequenceMap.get(seqName) || {
      seqName,
      qualifiedName: `public.${seqName}`,
      tableName: null,
      columnName: null,
      incrementBy: 1,
    };
    prev.tableName = tableName;
    prev.columnName = columnName;
    sequenceMap.set(seqName, prev);
  }

  const tables = [...tableMap.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const tableDetails = tables.map((t) => tableMap.get(t));
  const sequences = [...sequenceMap.values()].sort((a, b) => (a.seqName < b.seqName ? -1 : a.seqName > b.seqName ? 1 : 0));

  return {
    tables,
    tableDetails,
    fks,
    sequences,
  };
}

/**
 * Live PostgreSQL catalog introspector (`pg_constraint`, `pg_attribute`, `pg_class`, `pg_sequence`).
 */
export async function introspectSchemaMetaFromDb(client) {
  const tblRes = await client.query(`
    SELECT cls.relname AS table_name
    FROM pg_class cls
    JOIN pg_namespace n ON n.oid = cls.relnamespace
    WHERE n.nspname = 'public'
      AND cls.relkind = 'r'
      AND cls.relname NOT IN ('sumi_sync_log', 'sumi_sync_state', 'ai_chat_messages', 'battle_logs')
    ORDER BY cls.relname;
  `);

  const colRes = await client.query(`
    SELECT
      cls.relname AS table_name,
      a.attname AS column_name,
      pg_catalog.format_type(a.atttypid, a.atttypmod) AS formatted_type,
      t.typname AS udt_name,
      a.attnotnull AS not_null,
      pg_get_expr(ad.adbin, ad.adrelid) AS default_expr
    FROM pg_attribute a
    JOIN pg_class cls ON cls.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = cls.relnamespace
    JOIN pg_type t ON t.oid = a.atttypid
    LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
    WHERE n.nspname = 'public'
      AND cls.relkind = 'r'
      AND cls.relname NOT IN ('sumi_sync_log', 'sumi_sync_state', 'ai_chat_messages', 'battle_logs')
      AND a.attnum > 0
      AND NOT a.attisdropped
    ORDER BY cls.relname, a.attnum;
  `);

  const pkRes = await client.query(`
    SELECT
      cls.relname AS table_name,
      con.conname AS constraint_name,
      ARRAY_AGG(a.attname::text ORDER BY k.ord) AS pk_columns
    FROM pg_constraint con
    JOIN pg_class cls ON cls.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = cls.relnamespace
    JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord) ON true
    JOIN pg_attribute a ON a.attrelid = cls.oid AND a.attnum = k.attnum
    WHERE n.nspname = 'public'
      AND cls.relkind = 'r'
      AND cls.relname NOT IN ('sumi_sync_log', 'sumi_sync_state', 'ai_chat_messages', 'battle_logs')
      AND con.contype = 'p'
    GROUP BY cls.relname, con.conname
    ORDER BY cls.relname;
  `);

  const fkRes = await client.query(`
    SELECT
      cls.relname AS table_name,
      con.conname AS constraint_name,
      ref_cls.relname AS ref_table,
      ARRAY_AGG(a.attname::text ORDER BY k.ord) AS columns,
      ARRAY_AGG(ref_a.attname::text ORDER BY k.ord) AS ref_columns
    FROM pg_constraint con
    JOIN pg_class cls ON cls.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = cls.relnamespace
    JOIN pg_class ref_cls ON ref_cls.oid = con.confrelid
    JOIN pg_namespace ref_n ON ref_n.oid = ref_cls.relnamespace
    JOIN LATERAL unnest(con.conkey, con.confkey) WITH ORDINALITY AS k(attnum, ref_attnum, ord) ON true
    JOIN pg_attribute a ON a.attrelid = cls.oid AND a.attnum = k.attnum
    JOIN pg_attribute ref_a ON ref_a.attrelid = ref_cls.oid AND ref_a.attnum = k.ref_attnum
    WHERE n.nspname = 'public'
      AND ref_n.nspname = 'public'
      AND cls.relkind = 'r'
      AND cls.relname NOT IN ('sumi_sync_log', 'sumi_sync_state', 'ai_chat_messages', 'battle_logs')
      AND ref_cls.relname NOT IN ('sumi_sync_log', 'sumi_sync_state', 'ai_chat_messages', 'battle_logs')
      AND con.contype = 'f'
    GROUP BY cls.relname, con.conname, ref_cls.relname
    ORDER BY cls.relname, con.conname;
  `);

  const uqRes = await client.query(`
    SELECT
      cls.relname AS table_name,
      con.conname AS constraint_name,
      ARRAY_AGG(a.attname::text ORDER BY k.ord) AS columns
    FROM pg_constraint con
    JOIN pg_class cls ON cls.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = cls.relnamespace
    JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord) ON true
    JOIN pg_attribute a ON a.attrelid = cls.oid AND a.attnum = k.attnum
    WHERE n.nspname = 'public'
      AND cls.relkind = 'r'
      AND cls.relname NOT IN ('sumi_sync_log', 'sumi_sync_state', 'ai_chat_messages', 'battle_logs')
      AND con.contype = 'u'
    GROUP BY cls.relname, con.conname
    ORDER BY cls.relname, con.conname;
  `);

  const pIdxRes = await client.query(`
    SELECT
      cls.relname AS table_name,
      idx_cls.relname AS index_name,
      ARRAY_AGG(a.attname::text ORDER BY k.ord) AS columns,
      pg_get_expr(ix.indpred, ix.indrelid) AS predicate
    FROM pg_index ix
    JOIN pg_class cls ON cls.oid = ix.indrelid
    JOIN pg_class idx_cls ON idx_cls.oid = ix.indexrelid
    JOIN pg_namespace n ON n.oid = cls.relnamespace
    LEFT JOIN pg_constraint con ON con.conindid = ix.indexrelid
    JOIN LATERAL unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord) ON true
    JOIN pg_attribute a ON a.attrelid = cls.oid AND a.attnum = k.attnum
    WHERE n.nspname = 'public'
      AND cls.relkind = 'r'
      AND cls.relname NOT IN ('sumi_sync_log', 'sumi_sync_state', 'ai_chat_messages', 'battle_logs')
      AND ix.indisunique = true
      AND ix.indisprimary = false
      AND con.oid IS NULL
      AND k.ord <= ix.indnkeyatts
      AND idx_cls.relname <> 'uq_explorer_active_user'
    GROUP BY cls.relname, idx_cls.relname, ix.indpred, ix.indrelid
    ORDER BY cls.relname, idx_cls.relname;
  `);

  const seqRes = await client.query(`
    SELECT
      s.relname AS seq_name,
      seq.seqincrement AS increment_by,
      t.relname AS table_name,
      a.attname AS column_name
    FROM pg_class s
    JOIN pg_namespace n ON n.oid = s.relnamespace
    JOIN pg_sequence seq ON seq.seqrelid = s.oid
    LEFT JOIN pg_depend d ON d.objid = s.oid AND d.deptype = 'a'
    LEFT JOIN pg_class t ON t.oid = d.refobjid
    LEFT JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid
    WHERE n.nspname = 'public'
      AND s.relkind = 'S'
      AND s.relname NOT IN ('sumi_sync_log_seq_seq', 'ai_chat_messages_id_seq')
    ORDER BY s.relname;
  `);

  const tableMap = new Map();
  for (const r of tblRes.rows || []) {
    if (EXCLUDED_SYNC_TABLES.has(r.table_name)) continue;
    tableMap.set(r.table_name, {
      tableName: r.table_name,
      columns: [],
      pkColumns: [],
      uniqueConstraints: [],
      partialUniqueIndexes: [],
      fks: [],
    });
  }

  for (const c of colRes.rows || []) {
    const detail = tableMap.get(c.table_name);
    if (!detail) continue;
    detail.columns.push({
      name: c.column_name,
      type: c.formatted_type,
      udtName: c.udt_name,
      notNull: Boolean(c.not_null),
      defaultExpr: c.default_expr ?? null,
    });
  }

  for (const pk of pkRes.rows || []) {
    const detail = tableMap.get(pk.table_name);
    if (!detail) continue;
    detail.pkColumns = splitIdentList(pk.pk_columns);
  }

  for (const uq of uqRes.rows || []) {
    const detail = tableMap.get(uq.table_name);
    if (!detail) continue;
    const cols = splitIdentList(uq.columns);
    if (cols.length > 0) {
      detail.uniqueConstraints.push({
        constraintName: uq.constraint_name,
        columns: cols,
      });
    }
  }

  for (const pIdx of pIdxRes.rows || []) {
    const detail = tableMap.get(pIdx.table_name);
    if (!detail) continue;
    if (pIdx.index_name === 'uq_explorer_active_user') continue;
    const cols = splitIdentList(pIdx.columns);
    const predicate = String(pIdx.predicate || '').trim();
    if (cols.length === 0) continue;
    if (predicate) {
      detail.partialUniqueIndexes.push({
        indexName: pIdx.index_name,
        columns: cols,
        predicate,
      });
    } else if (!detail.uniqueConstraints.some((u) => u.constraintName === pIdx.index_name)) {
      detail.uniqueConstraints.push({
        constraintName: pIdx.index_name,
        columns: cols,
      });
    }
  }

  const fks = [];
  for (const fkRow of fkRes.rows || []) {
    const fk = {
      constraintName: fkRow.constraint_name,
      table: fkRow.table_name,
      columns: splitIdentList(fkRow.columns),
      refTable: fkRow.ref_table,
      refColumns: splitIdentList(fkRow.ref_columns),
    };
    fks.push(fk);
    const detail = tableMap.get(fk.table);
    if (detail) detail.fks.push(fk);
  }

  const tables = [...tableMap.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const tableDetails = tables.map((t) => tableMap.get(t));
  const sequences = (seqRes.rows || [])
    .filter((s) => s.seq_name && !EXCLUDED_SYNC_SEQUENCES.has(s.seq_name))
    .map((s) => ({
      seqName: s.seq_name,
      qualifiedName: `public.${s.seq_name}`,
      tableName: s.table_name || null,
      columnName: s.column_name || null,
      incrementBy: Number(s.increment_by || 1),
    }))
    .sort((a, b) => (a.seqName < b.seqName ? -1 : a.seqName > b.seqName ? 1 : 0));

  return {
    tables,
    tableDetails,
    fks,
    sequences,
  };
}

/**
 * Kahn's topological sort producing:
 *  - upsertOrder: parent tables strictly before child tables
 *  - deleteOrder: exact reverse (child tables strictly before parent tables)
 */
export function computeTopologicalTableOrder(tableNames = [], fkEdges = []) {
  const uniqueTables = [...new Set(tableNames.map((t) => String(t).trim()).filter(Boolean))]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const tableSet = new Set(uniqueTables);

  const inDegree = new Map();
  const childrenOf = new Map();
  const seenEdges = new Set();

  for (const t of uniqueTables) {
    inDegree.set(t, 0);
    childrenOf.set(t, []);
  }

  for (const edge of fkEdges || []) {
    const child = edge?.table || edge?.childTable || edge?.from;
    const parent = edge?.refTable || edge?.parentTable || edge?.to;
    if (!child || !parent) continue;
    if (child === parent) continue;
    if (!tableSet.has(child) || !tableSet.has(parent)) continue;
    const edgeKey = `${parent}=>${child}`;
    if (seenEdges.has(edgeKey)) continue;
    seenEdges.add(edgeKey);
    childrenOf.get(parent).push(child);
    inDegree.set(child, inDegree.get(child) + 1);
  }

  for (const children of childrenOf.values()) {
    children.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }

  const ready = uniqueTables.filter((t) => inDegree.get(t) === 0);
  const upsertOrder = [];

  while (ready.length > 0) {
    const curr = ready.shift();
    upsertOrder.push(curr);

    for (const child of childrenOf.get(curr)) {
      const nextDeg = inDegree.get(child) - 1;
      inDegree.set(child, nextDeg);
      if (nextDeg === 0) {
        // Insert sorted for deterministic output
        let pos = ready.length;
        for (let i = 0; i < ready.length; i++) {
          if (child < ready[i]) {
            pos = i;
            break;
          }
        }
        ready.splice(pos, 0, child);
      }
    }
  }

  if (upsertOrder.length !== uniqueTables.length) {
    const remaining = uniqueTables.filter((t) => !upsertOrder.includes(t));
    throw new Error(`FK cycle detected among tables: ${remaining.join(', ')}`);
  }

  return {
    upsertOrder,
    deleteOrder: [...upsertOrder].reverse(),
  };
}

function buildPkCheckSql(tableName, pkCols, pkVar = 'v_pk') {
  return pkCols
    .map((col) => `(${pkVar} ? '${escapeSqlLiteral(col)}' AND ${pkVar} ->> '${escapeSqlLiteral(col)}' IS NOT NULL)`)
    .join(' AND ');
}

function buildPkWhereSql(pkCols, colTypeMap, pkVar = 'v_pk') {
  return pkCols
    .map((col) => {
      const colType = colTypeMap.get(col) || 'text';
      return `${quoteIdent(col)} = (${pkVar} ->> '${escapeSqlLiteral(col)}')::${colType}`;
    })
    .join(' AND ');
}

function buildSingleTableUpsertBlock(tableMeta, indent = '      ', rowVar = 'v_row') {
  const { tableName, columns, pkColumns } = tableMeta;
  const qTable = `public.${quoteIdent(tableName)}`;
  const colNamesSql = columns.map((c) => quoteIdent(c.name)).join(', ');
  const selectColsSql = columns
    .map((c) => {
      const colIdent = quoteIdent(c.name);
      const isPk = pkColumns.includes(c.name);
      const hasStaticDefault =
        !isPk &&
        c.notNull &&
        c.defaultExpr &&
        !/\bnextval\s*\(/i.test(c.defaultExpr) &&
        !/^NULL(?:::|\s|$)/i.test(c.defaultExpr.trim());
      if (hasStaticDefault) {
        return `CASE WHEN ${rowVar} ? '${escapeSqlLiteral(c.name)}' THEN r.${colIdent} ELSE (${c.defaultExpr})::${c.type} END`;
      }
      return `r.${colIdent}`;
    })
    .join(', ');

  const pkConflictSql = pkColumns.map((c) => quoteIdent(c)).join(', ');
  const nonPkCols = columns.filter((c) => !pkColumns.includes(c.name));
  const conflictClause =
    nonPkCols.length === 0
      ? `ON CONFLICT (${pkConflictSql}) DO NOTHING`
      : `ON CONFLICT (${pkConflictSql}) DO UPDATE SET\n${nonPkCols
          .map(
            (c) =>
              `${indent}  ${quoteIdent(c.name)} = CASE WHEN ${rowVar} ? '${escapeSqlLiteral(c.name)}' THEN EXCLUDED.${quoteIdent(c.name)} ELSE t.${quoteIdent(c.name)} END`,
          )
          .join(',\n')}`;

  return [
    `${indent}INSERT INTO ${qTable} AS t (${colNamesSql})`,
    `${indent}SELECT ${selectColsSql}`,
    `${indent}FROM jsonb_populate_record(NULL::${qTable}, ${rowVar}) AS r`,
    `${indent}${conflictClause};`,
  ].join('\n');
}

function buildSafeBigintFieldExpr(itemExpr, fieldName) {
  return `NULLIF(btrim(COALESCE(${itemExpr} ->> '${escapeSqlLiteral(fieldName)}', '')), '')::bigint`;
}

function buildSafeBoolFieldExpr(itemExpr, fieldName) {
  return `NULLIF(btrim(COALESCE(${itemExpr} ->> '${escapeSqlLiteral(fieldName)}', '')), '')::boolean`;
}

function buildSafeTimestamptzFieldExpr(itemExpr, fieldName) {
  return `NULLIF(btrim(COALESCE(${itemExpr} ->> '${escapeSqlLiteral(fieldName)}', '')), '')::timestamptz`;
}

function buildCoalescedSeqExpr(itemExpr, fallback = '0') {
  return `COALESCE(${buildSafeBigintFieldExpr(itemExpr, 'seq')}, ${fallback})`;
}

function buildSyncLogInsertSql(tableName, opExpr, pkVar, rowExpr, itemVar, indent = '      ') {
  return [
    `${indent}IF COALESCE(p_record_log, false) THEN`,
    `${indent}  INSERT INTO public.sumi_sync_log (table_name, op, pk_json, row_json, origin_node, origin_seq, created_at)`,
    `${indent}  VALUES (`,
    `${indent}    '${escapeSqlLiteral(tableName)}',`,
    `${indent}    ${opExpr},`,
    `${indent}    ${pkVar},`,
    `${indent}    ${rowExpr},`,
    `${indent}    COALESCE(NULLIF(btrim(COALESCE(p_origin_node, '')), ''), NULLIF(btrim(COALESCE(${itemVar} ->> 'origin_node', '')), ''), 'remote'),`,
    `${indent}    COALESCE(${buildSafeBigintFieldExpr(itemVar, 'origin_seq')}, ${buildSafeBigintFieldExpr(itemVar, 'seq')}),`,
    `${indent}    COALESCE(${buildSafeTimestamptzFieldExpr(itemVar, 'created_at')}, now())`,
    `${indent}  );`,
    `${indent}END IF;`,
  ].join('\n');
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasPositiveBoolPredicate(predNoStrings, colName) {
  const escaped = escapeRegex(colName);
  if (new RegExp(`\\b${escaped}\\b\\s*(?:=\\s*true|IS\\s+TRUE)\\b`, 'i').test(predNoStrings)) {
    return true;
  }
  if (new RegExp(`\\bNOT\\s*(?:\\(\\s*)?${escaped}\\b`, 'i').test(predNoStrings)) {
    return false;
  }
  return new RegExp(
    `(?:^|\\(|\\b(?:AND|OR))\\s*${escaped}\\b(?=\\s*(?:$|\\)(?!\\s*(?:=|<>|!=|<|>|IS\\b))|AND\\b|OR\\b))`,
    'i',
  ).test(predNoStrings);
}

function buildConflictNeutralizationSql(tableMeta, indent = '              ') {
  const {
    tableName,
    columns,
    pkColumns,
    uniqueConstraints = [],
    partialUniqueIndexes = [],
  } = tableMeta;
  const colTypeMap = new Map(columns.map((c) => [c.name, c.type]));
  const colSet = new Set(columns.map((c) => c.name));
  const pkCheck = buildPkCheckSql(tableName, pkColumns, 'v_pk');
  const pkWhere = buildPkWhereSql(pkColumns, colTypeMap, 'v_pk');
  const qTable = `public.${quoteIdent(tableName)}`;
  const blocks = [];

  for (const uq of uniqueConstraints) {
    const cols = (uq?.columns || []).filter((c) => colSet.has(c));
    if (cols.length === 0) continue;
    const guard = [
      pkCheck,
      ...cols.map((c) => `(v_row ? '${escapeSqlLiteral(c)}' AND v_row ->> '${escapeSqlLiteral(c)}' IS NOT NULL)`),
    ].join(' AND ');
    const match = cols
      .map((c) => `${quoteIdent(c)} = (v_row ->> '${escapeSqlLiteral(c)}')::${colTypeMap.get(c) || 'text'}`)
      .join(' AND ');
    blocks.push(
      `${indent}IF ${guard} THEN`,
      `${indent}  DELETE FROM ${qTable} WHERE ${match} AND NOT (${pkWhere});`,
      `${indent}END IF;`,
    );
  }

  for (const idx of partialUniqueIndexes) {
    if (!idx || idx.indexName === 'uq_explorer_active_user') continue;
    const cols = (idx.columns || []).filter((c) => colSet.has(c));
    const pred = String(idx.predicate || '').trim();
    if (cols.length === 0 || !pred) continue;

    const colsGuards = cols.map(
      (c) => `(v_row ? '${escapeSqlLiteral(c)}' AND v_row ->> '${escapeSqlLiteral(c)}' IS NOT NULL)`,
    );
    const colsMatch = cols
      .map((c) => `${quoteIdent(c)} = (v_row ->> '${escapeSqlLiteral(c)}')::${colTypeMap.get(c) || 'text'}`)
      .join(' AND ');

    const setAssignments = [];
    const incomingGuards = [];
    const handledCols = new Set();

    const predNoStrings = pred.replace(/'(?:''|[^'])*'/g, "''");

    const statusMatch = pred.match(/\bstatus\b[^=]*=\s*'([^']+)'/i);
    if (statusMatch && statusMatch[1] === 'active' && colSet.has('status')) {
      setAssignments.push(`${quoteIdent('status')} = 'claimed'`);
      incomingGuards.push(`(v_row ->> 'status' = 'active')`);
      handledCols.add('status');
    }

    if (colSet.has('is_equipped') && hasPositiveBoolPredicate(predNoStrings, 'is_equipped')) {
      setAssignments.push(`${quoteIdent('is_equipped')} = false`);
      incomingGuards.push(`COALESCE(${buildSafeBoolFieldExpr('v_row', 'is_equipped')}, false)`);
      handledCols.add('is_equipped');
    }

    if (colSet.has('is_active') && hasPositiveBoolPredicate(predNoStrings, 'is_active')) {
      setAssignments.push(`${quoteIdent('is_active')} = false`);
      incomingGuards.push(`COALESCE(${buildSafeBoolFieldExpr('v_row', 'is_active')}, false)`);
      handledCols.add('is_active');
    }

    if (/\bequipped_slot\b\s+IS\s+NOT\s+NULL/i.test(predNoStrings) && colSet.has('equipped_slot')) {
      setAssignments.push(`${quoteIdent('equipped_slot')} = NULL`);
      if (colSet.has('is_equipped') && !handledCols.has('is_equipped')) {
        setAssignments.push(`${quoteIdent('is_equipped')} = false`);
        handledCols.add('is_equipped');
      }
      incomingGuards.push(`(v_row ? 'equipped_slot' AND v_row ->> 'equipped_slot' IS NOT NULL)`);
      handledCols.add('equipped_slot');
    }

    if (/\bequipped_to_pet\b\s+IS\s+NOT\s+NULL/i.test(predNoStrings) && colSet.has('equipped_to_pet')) {
      setAssignments.push(`${quoteIdent('equipped_to_pet')} = NULL`);
      if (colSet.has('slot') && !handledCols.has('slot')) {
        setAssignments.push(`${quoteIdent('slot')} = NULL`);
        handledCols.add('slot');
      }
      incomingGuards.push(`(v_row ? 'equipped_to_pet' AND v_row ->> 'equipped_to_pet' IS NOT NULL)`);
      handledCols.add('equipped_to_pet');
    }

    for (const col of colSet) {
      if (col === 'is_unique' || col === 'is_signature_domain' || handledCols.has(col)) continue;
      const isBoolCol = /^bool/i.test(colTypeMap.get(col) || '');
      const matched = isBoolCol
        ? hasPositiveBoolPredicate(predNoStrings, col)
        : new RegExp(`\\b${escapeRegex(col)}\\b\\s*(?:=\\s*true|IS\\s+TRUE)\\b`, 'i').test(predNoStrings);
      if (!matched) continue;
      setAssignments.push(`${quoteIdent(col)} = false`);
      incomingGuards.push(`COALESCE(${buildSafeBoolFieldExpr('v_row', col)}, false)`);
      handledCols.add(col);
    }

    for (const m of predNoStrings.matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]*)\b\s+IS\s+NOT\s+NULL/gi)) {
      const col = m[1];
      if (handledCols.has(col) || !colSet.has(col)) continue;
      setAssignments.push(`${quoteIdent(col)} = NULL`);
      incomingGuards.push(`(v_row ? '${escapeSqlLiteral(col)}' AND v_row ->> '${escapeSqlLiteral(col)}' IS NOT NULL)`);
      handledCols.add(col);
    }

    if (setAssignments.length > 0) {
      const guard = [...new Set([pkCheck, ...colsGuards, ...incomingGuards])].join(' AND ');
      blocks.push(
        `${indent}IF ${guard} THEN`,
        `${indent}  UPDATE ${qTable}`,
        `${indent}  SET ${setAssignments.join(', ')}`,
        `${indent}  WHERE (${pred}) AND ${colsMatch} AND NOT (${pkWhere});`,
        `${indent}END IF;`,
      );
    } else {
      if (colSet.has('is_unique') && hasPositiveBoolPredicate(predNoStrings, 'is_unique')) {
        incomingGuards.push(`COALESCE(${buildSafeBoolFieldExpr('v_row', 'is_unique')}, false)`);
      }
      const hasSigDomainPred =
        colSet.has('is_signature_domain') && hasPositiveBoolPredicate(predNoStrings, 'is_signature_domain');
      if (hasSigDomainPred || idx.indexName === 'uq_user_domains_signature_user_entity') {
        const sigParts = [];
        if (hasSigDomainPred) {
          sigParts.push(`COALESCE(${buildSafeBoolFieldExpr('v_row', 'is_signature_domain')}, false)`);
        }
        if (colSet.has('entity_id') && /\bentity_id\b[\s\S]*?(?:LIKE|~~)\s*'sig_%'/i.test(pred)) {
          sigParts.push(`COALESCE(v_row ->> 'entity_id', '') LIKE 'sig_%'`);
        }
        if (sigParts.length === 1) {
          incomingGuards.push(sigParts[0]);
        } else if (sigParts.length > 1) {
          incomingGuards.push(`(${sigParts.join(' OR ')})`);
        }
      }
      const guard = [...new Set([pkCheck, ...colsGuards, ...incomingGuards])].join(' AND ');
      blocks.push(
        `${indent}IF ${guard} THEN`,
        `${indent}  DELETE FROM ${qTable}`,
        `${indent}  WHERE (${pred}) AND ${colsMatch} AND NOT (${pkWhere});`,
        `${indent}END IF;`,
      );
    }
  }

  return blocks.join('\n');
}

function buildPreApplyUpdatesSql(tableMeta, indent = '              ') {
  const {
    tableName,
    columns = [],
    uniqueConstraints = [],
    partialUniqueIndexes = [],
  } = tableMeta;
  const colSet = new Set(columns.map((c) => c.name));
  const colTypeMap = new Map(columns.map((c) => [c.name, c.type]));
  const uRow = "(u.value -> 'row_json')";
  const vacatePredicates = [];

  if (colSet.has('status')) {
    vacatePredicates.push(`(${uRow} ->> 'status' = 'claimed')`);
    for (const idx of partialUniqueIndexes) {
      const pred = String(idx?.predicate || '');
      const statusMatch = pred.match(/\bstatus\b[^=]*=\s*'([^']+)'/i);
      if (statusMatch && statusMatch[1] && statusMatch[1] !== 'claimed') {
        const expectedLit = escapeSqlLiteral(statusMatch[1]);
        vacatePredicates.push(`(${uRow} ? 'status' AND (${uRow} ->> 'status') IS DISTINCT FROM '${expectedLit}')`);
      }
    }
  }
  if (colSet.has('is_equipped')) {
    vacatePredicates.push(`(${uRow} ? 'is_equipped' AND ${buildSafeBoolFieldExpr(uRow, 'is_equipped')} IS FALSE)`);
  }
  if (colSet.has('is_active')) {
    vacatePredicates.push(`(${uRow} ? 'is_active' AND ${buildSafeBoolFieldExpr(uRow, 'is_active')} IS FALSE)`);
  }
  if (colSet.has('equipped_slot')) {
    vacatePredicates.push(`(${uRow} ? 'equipped_slot' AND NULLIF(btrim(COALESCE(${uRow} ->> 'equipped_slot', '')), '') IS NULL)`);
  }
  if (colSet.has('equipped_to_pet')) {
    vacatePredicates.push(`(${uRow} ? 'equipped_to_pet' AND NULLIF(btrim(COALESCE(${uRow} ->> 'equipped_to_pet', '')), '') IS NULL)`);
  }

  for (const idx of partialUniqueIndexes) {
    if (!idx || idx.indexName === 'uq_explorer_active_user') continue;
    const pred = String(idx.predicate || '').trim();
    if (!pred) continue;
    const predNoStrings = pred.replace(/'(?:''|[^'])*'/g, "''");
    for (const col of colSet) {
      if (col === 'is_unique' || col === 'is_signature_domain') continue;
      const isBoolCol = /^bool/i.test(colTypeMap.get(col) || '');
      const matched = isBoolCol
        ? hasPositiveBoolPredicate(predNoStrings, col)
        : new RegExp(`\\b${escapeRegex(col)}\\b\\s*(?:=\\s*true|IS\\s+TRUE)\\b`, 'i').test(predNoStrings);
      if (!matched) continue;
      vacatePredicates.push(
        `(${uRow} ? '${escapeSqlLiteral(col)}' AND ${buildSafeBoolFieldExpr(uRow, col)} IS FALSE)`,
      );
    }
    for (const m of predNoStrings.matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]*)\b\s+IS\s+NOT\s+NULL/gi)) {
      const col = m[1];
      if (!colSet.has(col)) continue;
      vacatePredicates.push(
        `(${uRow} ? '${escapeSqlLiteral(col)}' AND NULLIF(btrim(COALESCE(${uRow} ->> '${escapeSqlLiteral(col)}', '')), '') IS NULL)`,
      );
    }
  }

  // Secondary unconditional unique constraints: allow updates that change unique columns away from v_row,
  // excluding rows that simultaneously claim a partial unique slot (e.g. is_equipped = true on user_domains).
  const hasEquippedPartial =
    colSet.has('is_equipped') &&
    partialUniqueIndexes.some((idx) =>
      hasPositiveBoolPredicate(String(idx?.predicate || '').replace(/'(?:''|[^'])*'/g, "''"), 'is_equipped'),
    );

  for (const uq of uniqueConstraints) {
    const uqCols = (uq?.columns || []).filter((c) => colSet.has(c));
    if (uqCols.length === 0) continue;
    let diffCond;
    if (uqCols.length === 1) {
      const colLit = escapeSqlLiteral(uqCols[0]);
      diffCond = `(${uRow} ? '${colLit}' AND (${uRow} ->> '${colLit}') IS DISTINCT FROM (v_row ->> '${colLit}'))`;
    } else if (uqCols.includes('user_id')) {
      const otherCols = uqCols.filter((c) => c !== 'user_id');
      const otherDiff = otherCols
        .map((c) => {
          const colLit = escapeSqlLiteral(c);
          return `(${uRow} ? '${colLit}' AND (${uRow} ->> '${colLit}') IS DISTINCT FROM (v_row ->> '${colLit}'))`;
        })
        .join(' OR ');
      diffCond = `((${uRow} ? 'user_id' AND (${uRow} ->> 'user_id') = (v_row ->> 'user_id')) AND (${otherDiff}))`;
    } else {
      const anyDiff = uqCols
        .map((c) => {
          const colLit = escapeSqlLiteral(c);
          return `(${uRow} ? '${colLit}' AND (${uRow} ->> '${colLit}') IS DISTINCT FROM (v_row ->> '${colLit}'))`;
        })
        .join(' OR ');
      diffCond = `(${anyDiff})`;
    }
    if (hasEquippedPartial) {
      diffCond = `(${diffCond} AND NOT (${uRow} ? 'is_equipped' AND COALESCE(${buildSafeBoolFieldExpr(uRow, 'is_equipped')}, false)))`;
    }
    vacatePredicates.push(diffCond);
  }

  const dedupedVacates = [...new Set(vacatePredicates)];
  if (dedupedVacates.length === 0) {
    return `${indent}v_pre_applied_any := false;`;
  }

  const upsertPreStmt = buildSingleTableUpsertBlock(tableMeta, `${indent}      `, 'v_pre_row');
  const logPreStmt = buildSyncLogInsertSql(
    tableName,
    `upper(btrim(COALESCE(v_pre_item ->> 'op', 'U')))`,
    'v_pre_pk',
    'v_pre_row',
    'v_pre_item',
    `${indent}      `,
  );

  return [
    `${indent}v_pre_applied_any := false;`,
    `${indent}FOR v_pre_item, v_pre_ord IN`,
    `${indent}  SELECT u.value, u.ord`,
    `${indent}  FROM jsonb_array_elements(v_changes) WITH ORDINALITY AS u(value, ord)`,
    `${indent}  WHERE u.value ->> 'table_name' = '${escapeSqlLiteral(tableName)}'`,
    `${indent}    AND upper(btrim(COALESCE(u.value ->> 'op', ''))) = 'U'`,
    `${indent}    AND COALESCE(u.value -> 'pk_json', u.value -> 'pk', '{}'::jsonb) IS DISTINCT FROM v_pk`,
    `${indent}    AND (${buildCoalescedSeqExpr('u.value')}, u.ord) > (${buildCoalescedSeqExpr('v_item')}, v_item_ord)`,
    `${indent}    AND NOT (u.ord::integer = ANY(v_applied_upsert_ords))`,
    `${indent}    AND jsonb_typeof(${uRow}) = 'object'`,
    `${indent}    AND (${dedupedVacates.join(' OR ')})`,
    `${indent}    AND NOT EXISTS (`,
    `${indent}      SELECT 1 FROM jsonb_array_elements(v_changes) WITH ORDINALITY AS mid(value, mid_ord)`,
    `${indent}      WHERE mid.value ->> 'table_name' = '${escapeSqlLiteral(tableName)}'`,
    `${indent}        AND upper(btrim(COALESCE(mid.value ->> 'op', ''))) IN ('I', 'U', 'D')`,
    `${indent}        AND COALESCE(mid.value -> 'pk_json', mid.value -> 'pk', '{}'::jsonb) = COALESCE(u.value -> 'pk_json', u.value -> 'pk', '{}'::jsonb)`,
    `${indent}        AND (${buildCoalescedSeqExpr('mid.value')}, mid.mid_ord) > (${buildCoalescedSeqExpr('v_item')}, v_item_ord)`,
    `${indent}        AND (${buildCoalescedSeqExpr('mid.value')}, mid.mid_ord) < (${buildCoalescedSeqExpr('u.value')}, u.ord)`,
    `${indent}        AND NOT (mid.mid_ord::integer = ANY(v_applied_upsert_ords))`,
    `${indent}        AND NOT ((${buildCoalescedSeqExpr('mid.value')} || ':' || mid.mid_ord) = ANY(v_flushed_delete_keys))`,
    `${indent}    )`,
    `${indent}  ORDER BY ${buildCoalescedSeqExpr('u.value')} ASC, u.ord ASC`,
    `${indent}LOOP`,
    `${indent}  v_pre_pk := COALESCE(v_pre_item -> 'pk_json', v_pre_item -> 'pk', '{}'::jsonb);`,
    `${indent}  v_pre_row := v_pre_item -> 'row_json';`,
    `${indent}  IF v_pre_row IS NOT NULL AND jsonb_typeof(v_pre_row) = 'object' THEN`,
    `${indent}    IF jsonb_typeof(v_pre_pk) = 'object' THEN`,
    `${indent}      v_pre_row := v_pre_row || v_pre_pk;`,
    `${indent}    END IF;`,
    `${indent}    BEGIN`,
    upsertPreStmt,
    `${indent}      GET DIAGNOSTICS v_rc = ROW_COUNT;`,
    `${indent}      v_upserted_count := v_upserted_count + v_rc;`,
    `${indent}      v_applied_upsert_ords := array_append(v_applied_upsert_ords, v_pre_ord::integer);`,
    `${indent}      v_pre_applied_any := true;`,
    logPreStmt,
    `${indent}    EXCEPTION WHEN unique_violation THEN`,
    `${indent}      NULL;`,
    `${indent}    WHEN foreign_key_violation THEN`,
    `${indent}      v_skipped_fk_count := v_skipped_fk_count + 1;`,
    `${indent}      v_applied_upsert_ords := array_append(v_applied_upsert_ords, v_pre_ord::integer);`,
    `${indent}    END;`,
    `${indent}  END IF;`,
    `${indent}END LOOP;`,
  ].join('\n');
}

function buildPendingTableDeleteLoop(
  tableMeta,
  { itemVar = 'v_item', pkVar = 'v_pk', indent = '      ', earlyFlush = false, raiseIfNone = true } = {},
) {
  const { tableName, columns, pkColumns } = tableMeta;
  const colTypeMap = new Map(columns.map((c) => [c.name, c.type]));
  const qTable = `public.${quoteIdent(tableName)}`;
  const pkCheck = buildPkCheckSql(tableName, pkColumns, pkVar);
  const pkWhere = buildPkWhereSql(pkColumns, colTypeMap, pkVar);

  const lines = [];
  if (earlyFlush) {
    lines.push(`${indent}v_flushed_any := false;`);
    lines.push(`${indent}FOR ${itemVar}, v_del_seq, v_del_ord IN`);
    lines.push(`${indent}  SELECT d.value, ${buildCoalescedSeqExpr('d.value')}, d.ord`);
  } else {
    lines.push(`${indent}FOR ${itemVar} IN`);
    lines.push(`${indent}  SELECT d.value`);
  }

  lines.push(
    `${indent}  FROM jsonb_array_elements(v_changes) WITH ORDINALITY AS d(value, ord)`,
    `${indent}  WHERE d.value ->> 'table_name' = '${escapeSqlLiteral(tableName)}'`,
    `${indent}    AND upper(btrim(COALESCE(d.value ->> 'op', ''))) = 'D'`,
  );

  if (earlyFlush) {
    lines.push(
      `${indent}    AND (${buildCoalescedSeqExpr('d.value')}, d.ord) < (${buildCoalescedSeqExpr('v_item')}, v_item_ord)`,
    );
  }

  lines.push(
    `${indent}    AND NOT ((${buildCoalescedSeqExpr('d.value')} || ':' || d.ord) = ANY(v_flushed_delete_keys))`,
    `${indent}    AND NOT EXISTS (`,
    `${indent}      SELECT 1 FROM jsonb_array_elements(v_changes) WITH ORDINALITY AS u(value, u_ord)`,
    `${indent}      WHERE u.value ->> 'table_name' = d.value ->> 'table_name'`,
    `${indent}        AND upper(btrim(COALESCE(u.value ->> 'op', ''))) IN ('I', 'U')`,
    `${indent}        AND COALESCE(u.value -> 'pk_json', u.value -> 'pk', '{}'::jsonb) = COALESCE(d.value -> 'pk_json', d.value -> 'pk', '{}'::jsonb)`,
    `${indent}        AND (${buildCoalescedSeqExpr('u.value')}, u.u_ord) > (${buildCoalescedSeqExpr('d.value')}, d.ord)`,
  );

  if (earlyFlush) {
    lines.push(
      `${indent}        AND (${buildCoalescedSeqExpr('u.value')}, u.u_ord) < (${buildCoalescedSeqExpr('v_item')}, v_item_ord)`,
    );
  }

  lines.push(
    `${indent}    )`,
    `${indent}  ORDER BY ${buildCoalescedSeqExpr('d.value')} ASC, d.ord ASC`,
    `${indent}LOOP`,
    `${indent}  ${pkVar} := COALESCE(${itemVar} -> 'pk_json', ${itemVar} -> 'pk', '{}'::jsonb);`,
    `${indent}  IF NOT (${pkCheck}) THEN`,
    `${indent}    RAISE EXCEPTION 'MISSING_PK_FIELDS for %: %', '${escapeSqlLiteral(tableName)}', ${pkVar};`,
    `${indent}  END IF;`,
    `${indent}  DELETE FROM ${qTable} WHERE ${pkWhere};`,
    `${indent}  GET DIAGNOSTICS v_rc = ROW_COUNT;`,
    `${indent}  v_deleted_count := v_deleted_count + v_rc;`,
    buildSyncLogInsertSql(tableName, `'D'`, pkVar, 'NULL', itemVar, `${indent}  `),
  );

  if (earlyFlush) {
    lines.push(`${indent}  v_flushed_delete_keys := array_append(v_flushed_delete_keys, (v_del_seq || ':' || v_del_ord));`);
    lines.push(`${indent}  v_flushed_any := true;`);
  }

  lines.push(`${indent}END LOOP;`);
  if (earlyFlush && raiseIfNone) {
    lines.push(`${indent}IF NOT v_flushed_any THEN`);
    lines.push(`${indent}  RAISE;`);
    lines.push(`${indent}END IF;`);
  }
  return lines.join('\n');
}

function buildRolePrivilegeBlockSql({
  publicAndPostgresStatements = [],
  roleStatements = {},
} = {}) {
  const lines = [...publicAndPostgresStatements];
  for (const [roleName, stmts] of Object.entries(roleStatements)) {
    if (!Array.isArray(stmts) || stmts.length === 0) continue;
    lines.push(`DO $$`);
    lines.push(`BEGIN`);
    lines.push(`  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${escapeSqlLiteral(roleName)}') THEN`);
    for (const stmt of stmts) {
      lines.push(`    EXECUTE '${escapeSqlLiteral(stmt.replace(/;\s*$/, ''))}';`);
    }
    lines.push(`  END IF;`);
    lines.push(`END $$;`);
  }
  return lines.join('\n');
}

/**
 * Generates DDL, Trigger/RPC PL/pgSQL functions, and 59-table Trigger SQL.
 */
export function buildSyncSchemaSql({
  nodeName = 'legacy',
  tableMetaList = [],
  sequences = null,
  fks = null,
} = {}) {
  const cleanNodeName = String(nodeName || 'legacy').trim() || 'legacy';
  const filteredTables = (tableMetaList || []).filter(
    (t) => t && t.tableName && !EXCLUDED_SYNC_TABLES.has(t.tableName),
  );
  if (filteredTables.length === 0) {
    throw new Error('buildSyncSchemaSql requires at least one table in tableMetaList');
  }

  const metaByName = new Map();
  for (const t of filteredTables) {
    if (!Array.isArray(t.pkColumns) || t.pkColumns.length === 0) {
      throw new Error(`Table "${t.tableName}" is missing primary key columns`);
    }
    metaByName.set(t.tableName, t);
  }

  const resolvedFks = Array.isArray(fks)
    ? fks
    : filteredTables.flatMap((t) => (Array.isArray(t.fks) ? t.fks : []));

  const { upsertOrder, deleteOrder } = computeTopologicalTableOrder(
    [...metaByName.keys()],
    resolvedFks,
  );

  // Derive sequences from tableMetaList column defaults if not explicitly provided
  let resolvedSequences = [];
  if (Array.isArray(sequences)) {
    resolvedSequences = sequences.filter((s) => s && s.seqName && !EXCLUDED_SYNC_SEQUENCES.has(s.seqName));
  } else {
    const seqSeen = new Map();
    for (const t of filteredTables) {
      for (const c of t.columns || []) {
        const m = c.defaultExpr && String(c.defaultExpr).match(/nextval\('(?:public\.)?(?:"([^"]+)"|([^':]+))/i);
        if (!m) continue;
        const seqName = unquoteIdent(m[1] || m[2]);
        if (!seqName || EXCLUDED_SYNC_SEQUENCES.has(seqName) || seqSeen.has(seqName)) continue;
        seqSeen.set(seqName, {
          seqName,
          qualifiedName: `public.${seqName}`,
          tableName: t.tableName,
          columnName: c.name,
          incrementBy: 1,
        });
      }
    }
    resolvedSequences = [...seqSeen.values()].sort((a, b) => (a.seqName < b.seqName ? -1 : a.seqName > b.seqName ? 1 : 0));
  }

  // 1. DDL SQL (sumi_sync_state + sumi_sync_log + indexes + grants)
  const ddlSql = [
    '-- ============================================================================',
    `-- SuMi Ver 2.2 Trigger Delta Sync Tables & Indexes (node=${cleanNodeName})`,
    '-- ============================================================================',
    `CREATE TABLE IF NOT EXISTS public.sumi_sync_state (`,
    `  id TEXT PRIMARY KEY,`,
    `  node_name TEXT NOT NULL,`,
    `  writer_epoch BIGINT NOT NULL DEFAULT 1,`,
    `  last_push_seq JSONB NOT NULL DEFAULT '{}'::jsonb,`,
    `  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),`,
    `  meta JSONB NOT NULL DEFAULT '{}'::jsonb`,
    `);`,
    '',
    `CREATE TABLE IF NOT EXISTS public.sumi_sync_log (`,
    `  seq BIGSERIAL PRIMARY KEY,`,
    `  table_name TEXT NOT NULL,`,
    `  op CHAR(1) NOT NULL CHECK (op IN ('I', 'U', 'D')),`,
    `  pk_json JSONB NOT NULL,`,
    `  row_json JSONB,`,
    `  origin_node TEXT NOT NULL,`,
    `  origin_seq BIGINT,`,
    `  created_at TIMESTAMPTZ NOT NULL DEFAULT now()`,
    `);`,
    '',
    `ALTER TABLE public.sumi_sync_log ADD COLUMN IF NOT EXISTS origin_seq BIGINT;`,
    '',
    `DROP INDEX IF EXISTS public.uq_explorer_active_user;`,
    '',
    `CREATE INDEX IF NOT EXISTS idx_sumi_sync_log_created_at ON public.sumi_sync_log (created_at);`,
    '',
    `CREATE INDEX IF NOT EXISTS idx_sumi_sync_log_table_seq ON public.sumi_sync_log (table_name, seq);`,
    '',
    `CREATE INDEX IF NOT EXISTS idx_sumi_sync_log_origin_seq ON public.sumi_sync_log (origin_node, origin_seq);`,
    '',
    `INSERT INTO public.sumi_sync_state (id, node_name, writer_epoch, last_push_seq, last_synced_at, meta)`,
    `VALUES ('default', '${escapeSqlLiteral(cleanNodeName)}', 1, '{}'::jsonb, now(), '{}'::jsonb)`,
    `ON CONFLICT (id) DO UPDATE SET`,
    `  node_name = EXCLUDED.node_name;`,
    '',
    `DO $sumi_excl_cleanup$`,
    `DECLARE`,
    `  v_excl TEXT;`,
    `BEGIN`,
    `  FOREACH v_excl IN ARRAY ARRAY['ai_chat_messages', 'battle_logs']::text[] LOOP`,
    `    IF to_regclass(format('public.%I', v_excl)) IS NOT NULL THEN`,
    `      EXECUTE format('DROP TRIGGER IF EXISTS "trg_sumi_sync_capture" ON public.%I;', v_excl);`,
    `    END IF;`,
    `  END LOOP;`,
    `END`,
    `$sumi_excl_cleanup$;`,
    '',
    `DELETE FROM public.sumi_sync_log`,
    `WHERE table_name = ANY(ARRAY[${[...EXCLUDED_SYNC_TABLES].map((t) => `'${escapeSqlLiteral(t)}'`).join(', ')}]::text[]);`,
    '',
    buildRolePrivilegeBlockSql({
      publicAndPostgresStatements: [
        `REVOKE ALL ON TABLE public.sumi_sync_state FROM PUBLIC;`,
        `REVOKE ALL ON TABLE public.sumi_sync_log FROM PUBLIC;`,
        `REVOKE ALL ON SEQUENCE public.sumi_sync_log_seq_seq FROM PUBLIC;`,
        `GRANT ALL PRIVILEGES ON TABLE public.sumi_sync_state TO postgres;`,
        `GRANT ALL PRIVILEGES ON TABLE public.sumi_sync_log TO postgres;`,
        `GRANT USAGE, SELECT, UPDATE ON SEQUENCE public.sumi_sync_log_seq_seq TO postgres;`,
      ],
      roleStatements: {
        anon: [
          `REVOKE ALL ON TABLE public.sumi_sync_state FROM anon`,
          `REVOKE ALL ON TABLE public.sumi_sync_log FROM anon`,
          `REVOKE ALL ON SEQUENCE public.sumi_sync_log_seq_seq FROM anon`,
        ],
        authenticated: [
          `REVOKE ALL ON TABLE public.sumi_sync_state FROM authenticated`,
          `REVOKE ALL ON TABLE public.sumi_sync_log FROM authenticated`,
          `REVOKE ALL ON SEQUENCE public.sumi_sync_log_seq_seq FROM authenticated`,
        ],
        service_role: [
          `GRANT ALL PRIVILEGES ON TABLE public.sumi_sync_state TO service_role`,
          `GRANT ALL PRIVILEGES ON TABLE public.sumi_sync_log TO service_role`,
          `GRANT USAGE, SELECT, UPDATE ON SEQUENCE public.sumi_sync_log_seq_seq TO service_role`,
        ],
      },
    }),
  ].join('\n');

  // 2. Functions & RPCs SQL
  const allowedTablesLiteral = upsertOrder.map((t) => `'${escapeSqlLiteral(t)}'`).join(', ');
  const excludedTablesLiteral = [...EXCLUDED_SYNC_TABLES].map((t) => `'${escapeSqlLiteral(t)}'`).join(', ');

  // Step 1: p_revert_deletes in deleteOrder (child tables before parent tables)
  const revertBlocks = deleteOrder.map((tableName) => {
    const t = metaByName.get(tableName);
    const colTypeMap = new Map(t.columns.map((c) => [c.name, c.type]));
    const qTable = `public.${quoteIdent(tableName)}`;
    const pkCheck = buildPkCheckSql(tableName, t.pkColumns, 'v_pk');
    const pkWhere = buildPkWhereSql(t.pkColumns, colTypeMap, 'v_pk');
    const hasPartialOnly =
      Array.isArray(t.partialUniqueIndexes) &&
      t.partialUniqueIndexes.length > 0 &&
      !(Array.isArray(t.uniqueConstraints) && t.uniqueConstraints.length > 0);
    const skipPartialUpdateGuard = hasPartialOnly
      ? `\n        AND upper(btrim(COALESCE(e.value ->> 'op', ''))) <> 'U'`
      : '';
    return [
      `    IF '${escapeSqlLiteral(tableName)}' = ANY(v_revert_tables) THEN`,
      `      FOR v_item IN`,
      `        SELECT e.value`,
      `        FROM jsonb_array_elements(v_revert_deletes) WITH ORDINALITY AS e(value, ord)`,
      `        WHERE e.value ->> 'table_name' = '${escapeSqlLiteral(tableName)}'${skipPartialUpdateGuard}`,
      `        ORDER BY e.ord ASC`,
      `      LOOP`,
      `        v_pk := COALESCE(v_item -> 'pk_json', v_item -> 'pk', '{}'::jsonb);`,
      `        IF NOT (${pkCheck}) THEN`,
      `          RAISE EXCEPTION 'MISSING_PK_FIELDS in p_revert_deletes for %: %', '${escapeSqlLiteral(tableName)}', v_pk;`,
      `        END IF;`,
      `        DELETE FROM ${qTable} WHERE ${pkWhere};`,
      `        GET DIAGNOSTICS v_rc = ROW_COUNT;`,
      `        v_reverted_count := v_reverted_count + v_rc;`,
      `      END LOOP;`,
      `    END IF;`,
    ].join('\n');
  });

  // Step 2A: UPSERT op IN ('I', 'U') in upsertOrder (parent tables before child tables)
  const upsertBlocks = upsertOrder.map((tableName) => {
    const t = metaByName.get(tableName);
    const hasUniqueGuards =
      (Array.isArray(t.uniqueConstraints) && t.uniqueConstraints.length > 0) ||
      (Array.isArray(t.partialUniqueIndexes) && t.partialUniqueIndexes.length > 0);

    let bodyLines;
    if (hasUniqueGuards) {
      const upsertStmtGuarded = buildSingleTableUpsertBlock(t, '          ', 'v_row');
      const logUpsertGuarded = buildSyncLogInsertSql(
        tableName,
        `upper(btrim(COALESCE(v_item ->> 'op', 'U')))`,
        'v_pk',
        'v_row',
        'v_item',
        '          ',
      );
      const flushDeletesStmt = buildPendingTableDeleteLoop(t, {
        itemVar: 'v_del_item',
        pkVar: 'v_del_pk',
        indent: '              ',
        earlyFlush: true,
        raiseIfNone: false,
      });
      const preApplyUpdatesStmt = buildPreApplyUpdatesSql(t, '              ');
      const conflictNeutralizeStmt = buildConflictNeutralizationSql(t, '              ');

      bodyLines = [
        `        v_retry_stage := 0;`,
        `        LOOP`,
        `          BEGIN`,
        upsertStmtGuarded,
        `            GET DIAGNOSTICS v_rc = ROW_COUNT;`,
        `            v_upserted_count := v_upserted_count + v_rc;`,
        logUpsertGuarded,
        `            EXIT;`,
        `          EXCEPTION WHEN unique_violation THEN`,
        `            IF v_retry_stage >= 2 THEN`,
        `              RAISE;`,
        `            ELSIF v_retry_stage = 0 THEN`,
        `              v_retry_stage := 1;`,
        flushDeletesStmt,
        preApplyUpdatesStmt,
        `              IF NOT v_flushed_any AND NOT v_pre_applied_any THEN`,
        `                v_retry_stage := 2;`,
        `              END IF;`,
        `            ELSE`,
        `              v_retry_stage := 2;`,
        `            END IF;`,
        ...(conflictNeutralizeStmt
          ? [`            IF v_retry_stage = 2 THEN`, conflictNeutralizeStmt, `            END IF;`]
          : []),
        `          WHEN foreign_key_violation THEN`,
        `            v_skipped_fk_count := v_skipped_fk_count + 1;`,
        `            EXIT;`,
        `          END;`,
        `        END LOOP;`,
      ];
    } else {
      const upsertStmtDirect = buildSingleTableUpsertBlock(t, '        ', 'v_row');
      const logUpsertDirect = buildSyncLogInsertSql(
        tableName,
        `upper(btrim(COALESCE(v_item ->> 'op', 'U')))`,
        'v_pk',
        'v_row',
        'v_item',
        '        ',
      );
      bodyLines = [
        `        BEGIN`,
        upsertStmtDirect,
        `          GET DIAGNOSTICS v_rc = ROW_COUNT;`,
        `          v_upserted_count := v_upserted_count + v_rc;`,
        logUpsertDirect,
        `        EXCEPTION WHEN foreign_key_violation THEN`,
        `          v_skipped_fk_count := v_skipped_fk_count + 1;`,
        `        END;`,
      ];
    }

    return [
      `    IF '${escapeSqlLiteral(tableName)}' = ANY(v_upsert_tables) THEN`,
      `      FOR v_item, v_item_ord IN`,
      `        SELECT e.value, e.ord`,
      `        FROM jsonb_array_elements(v_changes) WITH ORDINALITY AS e(value, ord)`,
      `        WHERE e.value ->> 'table_name' = '${escapeSqlLiteral(tableName)}'`,
      `          AND upper(btrim(COALESCE(e.value ->> 'op', ''))) IN ('I', 'U')`,
      `        ORDER BY ${buildCoalescedSeqExpr('e.value')} ASC, e.ord ASC`,
      `      LOOP`,
      `        IF v_item_ord::integer = ANY(v_applied_upsert_ords) THEN`,
      `          CONTINUE;`,
      `        END IF;`,
      `        v_pk := COALESCE(v_item -> 'pk_json', v_item -> 'pk', '{}'::jsonb);`,
      `        v_row := v_item -> 'row_json';`,
      `        IF v_row IS NULL OR jsonb_typeof(v_row) <> 'object' THEN`,
      `          RAISE EXCEPTION 'MISSING_ROW_JSON for table % pk %', '${escapeSqlLiteral(tableName)}', v_pk;`,
      `        END IF;`,
      `        IF jsonb_typeof(v_pk) = 'object' THEN`,
      `          v_row := v_row || v_pk;`,
      `        END IF;`,
      ...bodyLines,
      `      END LOOP;`,
      `    END IF;`,
    ].join('\n');
  });

  // Step 2B: DELETE op = 'D' in deleteOrder (child tables before parent tables)
  const deleteBlocks = deleteOrder.map((tableName) => {
    const t = metaByName.get(tableName);
    const deleteLoop = buildPendingTableDeleteLoop(t, {
      itemVar: 'v_item',
      pkVar: 'v_pk',
      indent: '      ',
      earlyFlush: false,
    });

    return [
      `    IF '${escapeSqlLiteral(tableName)}' = ANY(v_delete_tables) THEN`,
      deleteLoop,
      `    END IF;`,
    ].join('\n');
  });

  // Step 3: Sequences GREATEST + setval(..., true)
  const seqApplyBlocks = resolvedSequences.map((seq) => {
    const escapedSeq = escapeSqlLiteral(seq.seqName);
    const qSeq = `public.${quoteIdent(seq.seqName)}`;
    const qSeqLiteral = `'public.${escapedSeq}'`;
    return [
      `    v_seq_raw := COALESCE(v_sequences -> '${escapedSeq}', v_sequences -> 'public.${escapedSeq}');`,
      `    IF v_seq_raw IS NOT NULL AND jsonb_typeof(v_seq_raw) <> 'null' THEN`,
      `      IF jsonb_typeof(v_seq_raw) = 'object' THEN`,
      `        v_remote_val := NULLIF(btrim(COALESCE(v_seq_raw ->> 'last_value', '')), '')::bigint;`,
      `        v_remote_called := COALESCE(${buildSafeBoolFieldExpr('v_seq_raw', 'is_called')}, true);`,
      `      ELSE`,
      `        v_remote_val := NULLIF(btrim(v_seq_raw #>> '{}'), '')::bigint;`,
      `        v_remote_called := (v_remote_val > 0);`,
      `      END IF;`,
      `      IF v_remote_val IS NOT NULL AND v_remote_val > 0 AND v_remote_called THEN`,
      `        SELECT CASE WHEN is_called THEN last_value ELSE 0 END INTO v_curr_val FROM ${qSeq};`,
      `        IF v_remote_val > v_curr_val THEN`,
      `          PERFORM setval(${qSeqLiteral}, GREATEST(v_curr_val, v_remote_val), true);`,
      `          v_seq_updated_count := v_seq_updated_count + 1;`,
      `        END IF;`,
      `      END IF;`,
      `    END IF;`,
    ].join('\n');
  });

  // Pull sequences snapshot expression
  const seqPullExpr =
    resolvedSequences.length === 0
      ? `'{}'::jsonb`
      : `jsonb_build_object(\n${resolvedSequences
          .map(
            (seq) =>
              `      '${escapeSqlLiteral(seq.seqName)}', (SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM public.${quoteIdent(seq.seqName)})`,
          )
          .join(',\n')}\n    )`;

  const functionsSql = [
    '-- ============================================================================',
    '-- SuMi Ver 2.2 Trigger Function & Topological Sync RPCs',
    '-- ============================================================================',
    `CREATE OR REPLACE FUNCTION public.fn_sumi_capture_sync_change()`,
    `RETURNS trigger`,
    `LANGUAGE plpgsql`,
    `SECURITY DEFINER`,
    `SET search_path = public, pg_temp`,
    `AS $sumi_sync_fn$`,
    `DECLARE`,
    `  v_pk_raw TEXT := '';`,
    `  v_pk_cols TEXT[];`,
    `  v_col TEXT;`,
    `  v_origin TEXT;`,
    `  v_op CHAR(1);`,
    `  v_new_json JSONB;`,
    `  v_old_json JSONB;`,
    `  v_pk_new JSONB := '{}'::jsonb;`,
    `  v_pk_old JSONB := '{}'::jsonb;`,
    `BEGIN`,
    `  IF current_setting('sumi.sync_applying', true) = '1' THEN`,
    `    IF TG_OP = 'DELETE' THEN`,
    `      RETURN OLD;`,
    `    END IF;`,
    `    RETURN NEW;`,
    `  END IF;`,
    '',
    `  IF TG_NARGS >= 1 THEN`,
    `    v_pk_raw := COALESCE(TG_ARGV[0], '');`,
    `  END IF;`,
    `  v_origin := NULLIF(btrim(COALESCE(current_setting('sumi.sync_origin', true), '')), '');`,
    `  IF v_origin IS NULL THEN`,
    `    IF TG_NARGS >= 2 AND NULLIF(btrim(COALESCE(TG_ARGV[1], '')), '') IS NOT NULL THEN`,
    `      v_origin := btrim(TG_ARGV[1]);`,
    `    ELSE`,
    `      SELECT COALESCE((SELECT st.node_name FROM public.sumi_sync_state st WHERE st.id = 'default' LIMIT 1), 'unknown') INTO v_origin;`,
    `    END IF;`,
    `  END IF;`,
    '',
    `  IF btrim(v_pk_raw) LIKE '[%' THEN`,
    `    SELECT ARRAY(SELECT jsonb_array_elements_text(v_pk_raw::jsonb)) INTO v_pk_cols;`,
    `  ELSE`,
    `    v_pk_cols := string_to_array(v_pk_raw, ',');`,
    `  END IF;`,
    '',
    `  IF TG_OP = 'DELETE' THEN`,
    `    v_old_json := to_jsonb(OLD);`,
    `    FOREACH v_col IN ARRAY v_pk_cols LOOP`,
    `      v_col := btrim(v_col);`,
    `      IF v_col <> '' THEN`,
    `        v_pk_old := v_pk_old || jsonb_build_object(v_col, v_old_json -> v_col);`,
    `      END IF;`,
    `    END LOOP;`,
    `    INSERT INTO public.sumi_sync_log (table_name, op, pk_json, row_json, origin_node)`,
    `    VALUES (TG_TABLE_NAME, 'D', v_pk_old, NULL, v_origin);`,
    `    RETURN OLD;`,
    `  END IF;`,
    '',
    `  v_new_json := to_jsonb(NEW);`,
    `  FOREACH v_col IN ARRAY v_pk_cols LOOP`,
    `    v_col := btrim(v_col);`,
    `    IF v_col <> '' THEN`,
    `      v_pk_new := v_pk_new || jsonb_build_object(v_col, v_new_json -> v_col);`,
    `    END IF;`,
    `  END LOOP;`,
    '',
    `  IF TG_OP = 'UPDATE' THEN`,
    `    v_old_json := to_jsonb(OLD);`,
    `    FOREACH v_col IN ARRAY v_pk_cols LOOP`,
    `      v_col := btrim(v_col);`,
    `      IF v_col <> '' THEN`,
    `        v_pk_old := v_pk_old || jsonb_build_object(v_col, v_old_json -> v_col);`,
    `      END IF;`,
    `    END LOOP;`,
    `    IF v_pk_old IS DISTINCT FROM v_pk_new THEN`,
    `      INSERT INTO public.sumi_sync_log (table_name, op, pk_json, row_json, origin_node)`,
    `      VALUES (TG_TABLE_NAME, 'D', v_pk_old, NULL, v_origin);`,
    `      v_op := 'I';`,
    `    ELSE`,
    `      v_op := 'U';`,
    `    END IF;`,
    `  ELSE`,
    `    v_op := 'I';`,
    `  END IF;`,
    '',
    `  INSERT INTO public.sumi_sync_log (table_name, op, pk_json, row_json, origin_node)`,
    `  VALUES (TG_TABLE_NAME, v_op, v_pk_new, v_new_json, v_origin);`,
    `  RETURN NEW;`,
    `END;`,
    `$sumi_sync_fn$;`,
    '',
    `DROP FUNCTION IF EXISTS public.rpc_sumi_sync_apply(jsonb, jsonb);`,
    `DROP FUNCTION IF EXISTS public.rpc_sumi_sync_apply(jsonb, jsonb, jsonb);`,
    `CREATE OR REPLACE FUNCTION public.rpc_sumi_sync_apply(`,
    `  p_changes jsonb DEFAULT '[]'::jsonb,`,
    `  p_sequences jsonb DEFAULT '{}'::jsonb,`,
    `  p_revert_deletes jsonb DEFAULT '[]'::jsonb,`,
    `  p_record_log boolean DEFAULT false,`,
    `  p_origin_node text DEFAULT NULL`,
    `)`,
    `RETURNS jsonb`,
    `LANGUAGE plpgsql`,
    `SECURITY DEFINER`,
    `SET search_path = public, pg_temp`,
    `AS $sumi_sync_fn$`,
    `DECLARE`,
    `  v_allowed_tables TEXT[] := ARRAY[${allowedTablesLiteral}];`,
    `  v_excluded_tables TEXT[] := ARRAY[${excludedTablesLiteral}];`,
    `  v_changes JSONB := CASE WHEN p_changes IS NULL OR jsonb_typeof(p_changes) = 'null' THEN '[]'::jsonb ELSE p_changes END;`,
    `  v_sequences JSONB := CASE WHEN p_sequences IS NULL OR jsonb_typeof(p_sequences) = 'null' THEN '{}'::jsonb ELSE p_sequences END;`,
    `  v_revert_deletes JSONB := CASE WHEN p_revert_deletes IS NULL OR jsonb_typeof(p_revert_deletes) = 'null' THEN '[]'::jsonb ELSE p_revert_deletes END;`,
    `  v_revert_tables TEXT[] := ARRAY[]::TEXT[];`,
    `  v_upsert_tables TEXT[] := ARRAY[]::TEXT[];`,
    `  v_delete_tables TEXT[] := ARRAY[]::TEXT[];`,
    `  v_flushed_delete_keys TEXT[] := ARRAY[]::TEXT[];`,
    `  v_applied_upsert_ords integer[] := ARRAY[]::integer[];`,
    `  v_retry_stage INTEGER := 0;`,
    `  v_flushed_any BOOLEAN := false;`,
    `  v_pre_applied_any BOOLEAN := false;`,
    `  v_unknown_table TEXT;`,
    `  v_bad_op TEXT;`,
    `  v_item JSONB;`,
    `  v_item_ord BIGINT := 0;`,
    `  v_pre_item JSONB;`,
    `  v_pre_ord BIGINT := 0;`,
    `  v_pre_pk JSONB;`,
    `  v_pre_row JSONB;`,
    `  v_del_item JSONB;`,
    `  v_del_seq BIGINT := 0;`,
    `  v_del_ord BIGINT := 0;`,
    `  v_pk JSONB;`,
    `  v_del_pk JSONB;`,
    `  v_row JSONB;`,
    `  v_rc INTEGER := 0;`,
    `  v_reverted_count INTEGER := 0;`,
    `  v_upserted_count INTEGER := 0;`,
    `  v_deleted_count INTEGER := 0;`,
    `  v_skipped_fk_count INTEGER := 0;`,
    `  v_seq_updated_count INTEGER := 0;`,
    `  v_seq_raw JSONB;`,
    `  v_remote_val BIGINT;`,
    `  v_remote_called BOOLEAN;`,
    `  v_curr_val BIGINT;`,
    `BEGIN`,
    `  PERFORM set_config('sumi.sync_applying', '1', true);`,
    `  PERFORM set_config('sumi.sync_origin', '', true);`,
    '',
    `  IF jsonb_typeof(v_changes) <> 'array' THEN`,
    `    RAISE EXCEPTION 'INVALID_P_CHANGES_TYPE: expected array, got %', jsonb_typeof(v_changes);`,
    `  END IF;`,
    `  IF jsonb_typeof(v_sequences) <> 'object' THEN`,
    `    RAISE EXCEPTION 'INVALID_P_SEQUENCES_TYPE: expected object, got %', jsonb_typeof(v_sequences);`,
    `  END IF;`,
    `  IF jsonb_typeof(v_revert_deletes) <> 'array' THEN`,
    `    RAISE EXCEPTION 'INVALID_P_REVERT_DELETES_TYPE: expected array, got %', jsonb_typeof(v_revert_deletes);`,
    `  END IF;`,
    '',
    `  IF jsonb_array_length(v_revert_deletes) > 0 THEN`,
    `    SELECT COALESCE(jsonb_agg(e.value ORDER BY e.ord), '[]'::jsonb)`,
    `    INTO v_revert_deletes`,
    `    FROM jsonb_array_elements(v_revert_deletes) WITH ORDINALITY AS e(value, ord)`,
    `    WHERE COALESCE(e.value ->> 'table_name', '') <> ALL(v_excluded_tables);`,
    `  END IF;`,
    '',
    `  IF jsonb_array_length(v_changes) > 0 THEN`,
    `    SELECT COALESCE(jsonb_agg(e.value ORDER BY e.ord), '[]'::jsonb)`,
    `    INTO v_changes`,
    `    FROM jsonb_array_elements(v_changes) WITH ORDINALITY AS e(value, ord)`,
    `    WHERE COALESCE(e.value ->> 'table_name', '') <> ALL(v_excluded_tables);`,
    `  END IF;`,
    '',
    `  IF jsonb_array_length(v_revert_deletes) > 0 THEN`,
    `    SELECT COALESCE(e.value ->> 'table_name', '<null>')`,
    `    INTO v_unknown_table`,
    `    FROM jsonb_array_elements(v_revert_deletes) AS e(value)`,
    `    WHERE COALESCE(e.value ->> 'table_name', '') <> ALL(v_allowed_tables)`,
    `    LIMIT 1;`,
    `    IF v_unknown_table IS NOT NULL THEN`,
    `      RAISE EXCEPTION 'UNKNOWN_SYNC_TABLE_IN_REVERT: %', v_unknown_table;`,
    `    END IF;`,
    `    SELECT COALESCE(array_agg(DISTINCT e.value ->> 'table_name'), ARRAY[]::TEXT[])`,
    `    INTO v_revert_tables`,
    `    FROM jsonb_array_elements(v_revert_deletes) AS e(value);`,
    `  END IF;`,
    '',
    `  IF jsonb_array_length(v_changes) > 0 THEN`,
    `    SELECT COALESCE(e.value ->> 'table_name', '<null>')`,
    `    INTO v_unknown_table`,
    `    FROM jsonb_array_elements(v_changes) AS e(value)`,
    `    WHERE COALESCE(e.value ->> 'table_name', '') <> ALL(v_allowed_tables)`,
    `    LIMIT 1;`,
    `    IF v_unknown_table IS NOT NULL THEN`,
    `      RAISE EXCEPTION 'UNKNOWN_SYNC_TABLE: %', v_unknown_table;`,
    `    END IF;`,
    '',
    `    SELECT COALESCE(e.value ->> 'op', '<null>')`,
    `    INTO v_bad_op`,
    `    FROM jsonb_array_elements(v_changes) AS e(value)`,
    `    WHERE upper(btrim(COALESCE(e.value ->> 'op', ''))) NOT IN ('I', 'U', 'D')`,
    `    LIMIT 1;`,
    `    IF v_bad_op IS NOT NULL THEN`,
    `      RAISE EXCEPTION 'INVALID_SYNC_OP: %', v_bad_op;`,
    `    END IF;`,
    '',
    `    SELECT COALESCE(array_agg(DISTINCT e.value ->> 'table_name'), ARRAY[]::TEXT[])`,
    `    INTO v_upsert_tables`,
    `    FROM jsonb_array_elements(v_changes) AS e(value)`,
    `    WHERE upper(btrim(e.value ->> 'op')) IN ('I', 'U');`,
    '',
    `    SELECT COALESCE(array_agg(DISTINCT e.value ->> 'table_name'), ARRAY[]::TEXT[])`,
    `    INTO v_delete_tables`,
    `    FROM jsonb_array_elements(v_changes) AS e(value)`,
    `    WHERE upper(btrim(e.value ->> 'op')) = 'D';`,
    `  END IF;`,
    '',
    `  -- STEP 1: REVERT (p_revert_deletes in child-before-parent deleteOrder)`,
    `  IF array_length(v_revert_tables, 1) IS NOT NULL THEN`,
    ...revertBlocks,
    `  END IF;`,
    '',
    `  PERFORM set_config('sumi.sync_origin', COALESCE(NULLIF(btrim(COALESCE(p_origin_node, '')), ''), ''), true);`,
    `  PERFORM set_config('sumi.sync_applying', '1', true);`,
    '',
    `  -- STEP 2A: UPSERT (op IN ('I', 'U') in parent-before-child upsertOrder)`,
    `  IF array_length(v_upsert_tables, 1) IS NOT NULL THEN`,
    ...upsertBlocks,
    `  END IF;`,
    '',
    `  -- STEP 2B: DELETE (op = 'D' in child-before-parent deleteOrder)`,
    `  IF array_length(v_delete_tables, 1) IS NOT NULL THEN`,
    ...deleteBlocks,
    `  END IF;`,
    '',
    `  -- STEP 3: SEQUENCES (GREATEST + setval(..., true))`,
    `  IF v_sequences <> '{}'::jsonb THEN`,
    ...(seqApplyBlocks.length > 0 ? seqApplyBlocks : ['    NULL;']),
    `  END IF;`,
    '',
    `  PERFORM set_config('sumi.sync_applying', '0', true);`,
    `  PERFORM set_config('sumi.sync_origin', '', true);`,
    '',
    `  RETURN jsonb_build_object(`,
    `    'ok', true,`,
    `    'reverted', v_reverted_count,`,
    `    'upserted', v_upserted_count,`,
    `    'deleted', v_deleted_count,`,
    `    'skipped_fk', v_skipped_fk_count,`,
    `    'sequences_updated', v_seq_updated_count`,
    `  );`,
    `EXCEPTION WHEN OTHERS THEN`,
    `  PERFORM set_config('sumi.sync_applying', '0', true);`,
    `  PERFORM set_config('sumi.sync_origin', '', true);`,
    `  RAISE;`,
    `END;`,
    `$sumi_sync_fn$;`,
    '',
    `CREATE OR REPLACE FUNCTION public.rpc_sumi_sync_pull(`,
    `  p_after_seq bigint DEFAULT 0,`,
    `  p_limit integer DEFAULT 500`,
    `)`,
    `RETURNS jsonb`,
    `LANGUAGE plpgsql`,
    `SECURITY DEFINER`,
    `SET search_path = public, pg_temp`,
    `AS $sumi_sync_fn$`,
    `DECLARE`,
    `  v_after_seq BIGINT := GREATEST(0, COALESCE(p_after_seq, 0));`,
    `  v_limit INTEGER := LEAST(5000, GREATEST(1, COALESCE(p_limit, 500)));`,
    `  v_max_bytes CONSTANT BIGINT := 8388608;`,
    `  v_excluded_tables TEXT[] := ARRAY[${excludedTablesLiteral}];`,
    `  v_rows JSONB := '[]'::jsonb;`,
    `  v_max_seq BIGINT := v_after_seq;`,
    `  v_head_seq BIGINT := 0;`,
    `  v_has_more BOOLEAN := false;`,
    `  v_sequences JSONB := '{}'::jsonb;`,
    `  v_state JSONB := '{}'::jsonb;`,
    `BEGIN`,
    `  WITH cand AS (`,
    `    SELECT`,
    `      l.seq,`,
    `      l.table_name,`,
    `      l.op,`,
    `      l.pk_json,`,
    `      l.row_json,`,
    `      l.origin_node,`,
    `      l.origin_seq,`,
    `      l.created_at,`,
    `      ROW_NUMBER() OVER (ORDER BY l.seq ASC) AS rn,`,
    `      SUM(COALESCE(pg_column_size(l.row_json), 0) + COALESCE(pg_column_size(l.pk_json), 0) + 256)`,
    `        OVER (ORDER BY l.seq ASC ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS cum_bytes`,
    `    FROM (`,
    `      SELECT seq, table_name, op, pk_json, row_json, origin_node, origin_seq, created_at`,
    `      FROM public.sumi_sync_log`,
    `      WHERE seq > v_after_seq`,
    `        AND table_name <> ALL(v_excluded_tables)`,
    `      ORDER BY seq ASC`,
    `      LIMIT v_limit`,
    `    ) l`,
    `  )`,
    `  SELECT`,
    `    COALESCE(`,
    `      jsonb_agg(`,
    `        jsonb_build_object(`,
    `          'seq', s.seq,`,
    `          'table_name', s.table_name,`,
    `          'op', btrim(s.op::text),`,
    `          'pk_json', s.pk_json,`,
    `          'row_json', s.row_json,`,
    `          'origin_node', s.origin_node,`,
    `          'origin_seq', s.origin_seq,`,
    `          'created_at', s.created_at`,
    `        )`,
    `        ORDER BY s.seq ASC`,
    `      ),`,
    `      '[]'::jsonb`,
    `    ),`,
    `    COALESCE(MAX(s.seq), v_after_seq)`,
    `  INTO v_rows, v_max_seq`,
    `  FROM cand s`,
    `  WHERE s.rn = 1 OR s.cum_bytes <= v_max_bytes;`,
    '',
    `  SELECT COALESCE(MAX(seq), 0) INTO v_head_seq FROM public.sumi_sync_log;`,
    `  IF jsonb_array_length(v_rows) = 0 THEN`,
    `    IF v_head_seq > v_after_seq THEN`,
    `      v_max_seq := v_head_seq;`,
    `    END IF;`,
    `    v_has_more := false;`,
    `  ELSE`,
    `    SELECT EXISTS (`,
    `      SELECT 1 FROM public.sumi_sync_log`,
    `      WHERE seq > v_max_seq`,
    `        AND table_name <> ALL(v_excluded_tables)`,
    `    ) INTO v_has_more;`,
    `    IF NOT v_has_more AND v_head_seq > v_max_seq THEN`,
    `      v_max_seq := v_head_seq;`,
    `    END IF;`,
    `  END IF;`,
    '',
    `  SELECT ${seqPullExpr}`,
    `  INTO v_sequences;`,
    '',
    `  SELECT COALESCE(`,
    `    (SELECT to_jsonb(st) FROM public.sumi_sync_state st ORDER BY st.last_synced_at DESC NULLS LAST LIMIT 1),`,
    `    '{}'::jsonb`,
    `  ) INTO v_state;`,
    '',
    `  RETURN jsonb_build_object(`,
    `    'rows', v_rows,`,
    `    'maxSeq', v_max_seq,`,
    `    'headSeq', v_head_seq,`,
    `    'hasMore', v_has_more,`,
    `    'sequences', v_sequences,`,
    `    'state', v_state`,
    `  );`,
    `END;`,
    `$sumi_sync_fn$;`,
    '',
    buildRolePrivilegeBlockSql({
      publicAndPostgresStatements: [
        `REVOKE ALL ON FUNCTION public.fn_sumi_capture_sync_change() FROM PUBLIC;`,
        `REVOKE ALL ON FUNCTION public.rpc_sumi_sync_apply(jsonb, jsonb, jsonb, boolean, text) FROM PUBLIC;`,
        `REVOKE ALL ON FUNCTION public.rpc_sumi_sync_pull(bigint, integer) FROM PUBLIC;`,
        `GRANT EXECUTE ON FUNCTION public.fn_sumi_capture_sync_change() TO postgres;`,
        `GRANT EXECUTE ON FUNCTION public.rpc_sumi_sync_apply(jsonb, jsonb, jsonb, boolean, text) TO postgres;`,
        `GRANT EXECUTE ON FUNCTION public.rpc_sumi_sync_pull(bigint, integer) TO postgres;`,
      ],
      roleStatements: {
        anon: [
          `REVOKE ALL ON FUNCTION public.fn_sumi_capture_sync_change() FROM anon`,
          `REVOKE ALL ON FUNCTION public.rpc_sumi_sync_apply(jsonb, jsonb, jsonb, boolean, text) FROM anon`,
          `REVOKE ALL ON FUNCTION public.rpc_sumi_sync_pull(bigint, integer) FROM anon`,
        ],
        authenticated: [
          `REVOKE ALL ON FUNCTION public.fn_sumi_capture_sync_change() FROM authenticated`,
          `REVOKE ALL ON FUNCTION public.rpc_sumi_sync_apply(jsonb, jsonb, jsonb, boolean, text) FROM authenticated`,
          `REVOKE ALL ON FUNCTION public.rpc_sumi_sync_pull(bigint, integer) FROM authenticated`,
        ],
        service_role: [
          `GRANT EXECUTE ON FUNCTION public.fn_sumi_capture_sync_change() TO service_role`,
          `GRANT EXECUTE ON FUNCTION public.rpc_sumi_sync_apply(jsonb, jsonb, jsonb, boolean, text) TO service_role`,
          `GRANT EXECUTE ON FUNCTION public.rpc_sumi_sync_pull(bigint, integer) TO service_role`,
        ],
      },
    }),
  ].join('\n');

  // 3. Triggers on all gameplay tables (in deterministic upsertOrder)
  const triggers = upsertOrder.map((tableName) => {
    const t = metaByName.get(tableName);
    const triggerName = 'trg_sumi_sync_capture';
    const pkArg = escapeSqlLiteral(t.pkColumns.join(','));
    const nodeArg = escapeSqlLiteral(cleanNodeName);
    const qTable = `public.${quoteIdent(tableName)}`;
    const sql = [
      `DROP TRIGGER IF EXISTS ${quoteIdent(triggerName)} ON ${qTable};`,
      `CREATE TRIGGER ${quoteIdent(triggerName)}`,
      `  AFTER INSERT OR UPDATE OR DELETE ON ${qTable}`,
      `  FOR EACH ROW`,
      `  EXECUTE FUNCTION public.fn_sumi_capture_sync_change('${pkArg}', '${nodeArg}');`,
    ].join('\n');
    return {
      tableName,
      triggerName,
      pkColumns: [...t.pkColumns],
      sql,
    };
  });

  const triggersSql = [
    '-- ============================================================================',
    `-- SuMi Ver 2.2 Delta Sync Triggers (${triggers.length} tables, node=${cleanNodeName})`,
    '-- ============================================================================',
    ...triggers.map((tr) => tr.sql),
  ].join('\n\n');

  const fullSql = `${ddlSql}\n\n${functionsSql}\n\n${triggersSql}\n`;

  return {
    ddlSql,
    functionsSql,
    triggersSql,
    triggers,
    upsertOrder,
    deleteOrder,
    sequences: resolvedSequences,
    fullSql,
  };
}

function resolveSslOption(connStr, target) {
  if (/sslmode=disable/i.test(connStr)) return false;
  if (/127\.0\.0\.1|localhost|192\.168\.|10\.\d+\.|172\.(1[6-9]|2\d|3[01])\./i.test(connStr)) {
    return false;
  }
  if (target === 'supa' || /supabase\.(co|com)/i.test(connStr)) {
    return { rejectUnauthorized: false };
  }
  return false;
}

/**
 * Resolves PostgreSQL connection candidates for --target legacy | tuf | supa.
 */
export function resolveTargetPgCandidates(target = 'legacy', {
  env = process.env,
  projectRoot = PROJECT_ROOT,
  pgUrl = null,
  apply = undefined,
  argv = process.argv.slice(2),
} = {}) {
  const normTarget = String(target || 'legacy').trim().toLowerCase();
  if (!['legacy', 'tuf', 'supa'].includes(normTarget)) {
    throw new Error(`Invalid --target "${target}". Expected legacy | tuf | supa`);
  }

  const cleanEnvStr = (v) => String(v || '').trim();

  if (pgUrl && cleanEnvStr(pgUrl)) {
    const cleanUrl = cleanEnvStr(pgUrl);
    return [{ connectionString: cleanUrl, ssl: resolveSslOption(cleanUrl, normTarget) }];
  }

  if (normTarget === 'tuf') {
    const isApplyActive = apply !== undefined
      ? Boolean(apply)
      : (Array.isArray(argv) && argv.includes('--apply') && !argv.includes('--dry-run'));
    const nodeRole = cleanEnvStr(env.NODE_ROLE).toLowerCase();
    const explicitTufUrl = cleanEnvStr(env.LOCAL_TUF_PG_URL);
    if (isApplyActive && nodeRole === 'legacy' && !explicitTufUrl) {
      throw new Error(
        'Refusing to apply --target tuf on NODE_ROLE=legacy without LOCAL_TUF_PG_URL or explicit --pg-url (would target Legacy localhost 127.0.0.1:5432 instead of TUF)!',
      );
    }
    const dbUrl = cleanEnvStr(env.DATABASE_URL);
    const raw =
      explicitTufUrl ||
      cleanEnvStr(env.LOCAL_PG_URL) ||
      (dbUrl && !/supabase\.(co|com)/i.test(dbUrl) ? dbUrl : '') ||
      'postgresql://postgres@127.0.0.1:5432/sumi';
    return [{ connectionString: raw, ssl: resolveSslOption(raw, 'tuf') }];
  }

  if (normTarget === 'legacy') {
    const isApplyActive = apply !== undefined
      ? Boolean(apply)
      : (Array.isArray(argv) && argv.includes('--apply') && !argv.includes('--dry-run'));
    const nodeRole = cleanEnvStr(env.NODE_ROLE).toLowerCase();
    const explicitLegacyUrl = cleanEnvStr(env.LOCAL_LEGACY_PG_URL);
    if (isApplyActive && nodeRole === 'tuf' && !explicitLegacyUrl) {
      throw new Error(
        'Refusing to apply --target legacy on NODE_ROLE=tuf without LOCAL_LEGACY_PG_URL or explicit --pg-url (would target TUF localhost 127.0.0.1:5432 instead of Legacy)!',
      );
    }
    const dbUrl = cleanEnvStr(env.DATABASE_URL);
    const raw =
      explicitLegacyUrl ||
      cleanEnvStr(env.LOCAL_PG_URL) ||
      (dbUrl && !/supabase\.(co|com)/i.test(dbUrl) ? dbUrl : '') ||
      'postgresql://postgres@127.0.0.1:5432/sumi';
    return [{ connectionString: raw, ssl: resolveSslOption(raw, 'legacy') }];
  }

  // normTarget === 'supa'
  const candidates = [];
  const directPgUrl = cleanEnvStr(env.SUPABASE_DIRECT_PG_URL);
  if (directPgUrl) {
    candidates.push({
      connectionString: directPgUrl,
      ssl: resolveSslOption(directPgUrl, 'supa'),
    });
  }
  const poolerPgUrl = cleanEnvStr(env.SUPABASE_POOLER_PG_URL);
  if (poolerPgUrl) {
    candidates.push({
      connectionString: poolerPgUrl,
      ssl: resolveSslOption(poolerPgUrl, 'supa'),
    });
  }
  const supaDbUrl = cleanEnvStr(env.DATABASE_URL);
  if (supaDbUrl && /supabase\.(co|com)/i.test(supaDbUrl)) {
    candidates.push({
      connectionString: supaDbUrl,
      ssl: resolveSslOption(supaDbUrl, 'supa'),
    });
  }
  const rawSupaPw = cleanEnvStr(env.SUPABASE_DB_PASSWORD);
  const supaRef = cleanEnvStr(env.SUPABASE_PROJECT_REF);
  if (rawSupaPw && supaRef) {
    const pw = encodeURIComponent(rawSupaPw);
    candidates.push(
      {
        connectionString: `postgresql://postgres.${supaRef}:${pw}@aws-1-ap-southeast-2.pooler.supabase.com:6543/postgres`,
        ssl: { rejectUnauthorized: false },
      },
      {
        connectionString: `postgresql://postgres:${pw}@db.${supaRef}.supabase.co:5432/postgres`,
        ssl: { rejectUnauthorized: false },
      },
    );
  }
  const credPath = path.join(projectRoot, 'supabase_credentials.json');
  if (candidates.length === 0 && fs.existsSync(credPath)) {
    const creds = JSON.parse(fs.readFileSync(credPath, 'utf8'));
    const credRef = cleanEnvStr(creds.projectId);
    const credPw = cleanEnvStr(creds.password);
    if (credRef && credPw) {
      const pw = encodeURIComponent(credPw);
      candidates.push(
        {
          connectionString: `postgresql://postgres.${credRef}:${pw}@aws-1-ap-southeast-2.pooler.supabase.com:6543/postgres`,
          ssl: { rejectUnauthorized: false },
        },
        {
          connectionString: `postgresql://postgres:${pw}@db.${credRef}.supabase.co:5432/postgres`,
          ssl: { rejectUnauthorized: false },
        },
      );
    }
  }
  if (candidates.length === 0) {
    throw new Error('Missing SUPABASE_DIRECT_PG_URL, SUPABASE_DB_PASSWORD/SUPABASE_PROJECT_REF, or supabase_credentials.json for --target supa');
  }
  return candidates;
}

async function connectPgWithFallback(candidates) {
  let lastErr;
  for (const cand of candidates) {
    const client = new Client(
      cand.ssl ? { connectionString: cand.connectionString, ssl: cand.ssl } : { connectionString: cand.connectionString },
    );
    try {
      await client.connect();
      return client;
    } catch (err) {
      lastErr = err;
      await client.end().catch(() => {});
    }
  }
  throw lastErr;
}

function parseCliArgs(argv = []) {
  let target = 'legacy';
  let apply = false;
  let printSql = false;
  let includeV27 = false;
  let includeSepayQr = false;
  let sqlFile = path.join(PROJECT_ROOT, 'output', 'supabase_full_backup.sql');
  let pgUrl = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--apply') apply = true;
    else if (arg === '--dry-run') apply = false;
    else if (arg === '--print-sql') printSql = true;
    else if (arg === '--include-v27') includeV27 = true;
    else if (arg === '--include-sepay-qr') includeSepayQr = true;
    else if (arg === '--target' && argv[i + 1]) target = argv[++i];
    else if (arg.startsWith('--target=')) target = arg.slice('--target='.length);
    else if (arg === '--sql-file' && argv[i + 1]) sqlFile = path.resolve(argv[++i]);
    else if (arg.startsWith('--sql-file=')) sqlFile = path.resolve(arg.slice('--sql-file='.length));
    else if (arg === '--pg-url' && argv[i + 1]) pgUrl = argv[++i];
    else if (arg.startsWith('--pg-url=')) pgUrl = arg.slice('--pg-url='.length);
  }

  return { target: target.toLowerCase(), apply, printSql, includeV27, includeSepayQr, sqlFile, pgUrl };
}

export async function runMigration(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);

  if (!opts.apply) {
    if (!fs.existsSync(opts.sqlFile)) {
      throw new Error(`Dry-run schema SQL file not found: ${opts.sqlFile}`);
    }
    const rawSql = fs.readFileSync(opts.sqlFile, 'utf8');
    const sqlParts = [rawSql];
    if (opts.includeV27) sqlParts.push(V27_MEGA_SUPPLEMENTAL_SQL);
    if (opts.includeSepayQr) sqlParts.push(SEPAY_QR_SUPPLEMENTAL_SQL);
    const combinedSql = sqlParts.join('\n');
    const meta = parseSchemaMetaFromSql(combinedSql);
    const built = buildSyncSchemaSql({
      nodeName: opts.target,
      tableMetaList: meta.tableDetails,
      sequences: meta.sequences,
      fks: meta.fks,
    });
    const result = {
      mode: 'dry-run',
      target: opts.target,
      tableCount: meta.tables.length,
      fkCount: meta.fks.length,
      sequenceCount: built.sequences.length,
      triggerCount: built.triggers.length,
      upsertOrderSample: {
        first5: built.upsertOrder.slice(0, 5),
        last5: built.upsertOrder.slice(-5),
      },
      ddlBytes: Buffer.byteLength(built.ddlSql, 'utf8'),
      functionsBytes: Buffer.byteLength(built.functionsSql, 'utf8'),
      triggersBytes: Buffer.byteLength(built.triggersSql, 'utf8'),
    };
    if (opts.printSql) {
      result.fullSql = built.fullSql;
    }
    return result;
  }

  const candidates = resolveTargetPgCandidates(opts.target, { pgUrl: opts.pgUrl, apply: opts.apply, argv });
  const client = await connectPgWithFallback(candidates);
  try {
    const meta = await introspectSchemaMetaFromDb(client);
    const built = buildSyncSchemaSql({
      nodeName: opts.target,
      tableMetaList: meta.tableDetails,
      sequences: meta.sequences,
      fks: meta.fks,
    });

    await client.query('BEGIN');
    await client.query(built.ddlSql);
    await client.query(built.functionsSql);
    await client.query(built.triggersSql);
    await client.query('COMMIT');

    await client.query("NOTIFY pgrst, 'reload schema';").catch(() => {});

    const verifyTables = await client.query(`
      SELECT
        to_regclass('public.sumi_sync_state') IS NOT NULL AS has_state_table,
        to_regclass('public.sumi_sync_log') IS NOT NULL AS has_log_table;
    `);
    const verifyTrg = await client.query(`
      SELECT COUNT(*)::int AS trigger_count
      FROM pg_trigger t
      JOIN pg_class cls ON cls.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = cls.relnamespace
      WHERE n.nspname = 'public'
        AND NOT t.tgisinternal
        AND t.tgname = 'trg_sumi_sync_capture';
    `);
    const verifyFns = await client.query(`
      SELECT p.proname
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname IN ('fn_sumi_capture_sync_change', 'rpc_sumi_sync_apply', 'rpc_sumi_sync_pull')
      ORDER BY p.proname;
    `);

    return {
      mode: 'apply',
      target: opts.target,
      tableCount: meta.tables.length,
      fkCount: meta.fks.length,
      sequenceCount: built.sequences.length,
      triggerCount: verifyTrg.rows[0]?.trigger_count ?? 0,
      tablesVerified: verifyTables.rows[0],
      functionsVerified: verifyFns.rows.map((r) => r.proname),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end().catch(() => {});
  }
}

const isCli = (() => {
  if (!process.argv[1]) return false;
  const argPath = path.resolve(process.argv[1]);
  return process.platform === 'win32'
    ? argPath.toLowerCase() === __filename.toLowerCase()
    : argPath === __filename;
})();

if (isCli) {
  runMigration(process.argv.slice(2))
    .then((res) => {
      console.log('[migrate_v2_2_sync_triggers] OK:', JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error('[migrate_v2_2_sync_triggers] FAILED:', err?.message || String(err));
      process.exit(1);
    });
}
