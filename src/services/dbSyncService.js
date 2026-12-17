import crypto from 'node:crypto';
import pg from 'pg';
import {
  normalizeBaseUrl,
  resolveNodeRole,
  getDbNodeUrlMap,
  getDbControlState,
  refreshDbControlState,
} from '../config/supabase.js';

const { Pool } = pg;

const DEFAULT_ROUTER_URL = 'https://api.thodong.com';
const DEFAULT_SWEEP_INTERVAL_MS = Number(process.env.DB_SYNC_SWEEP_INTERVAL_MS || 30_000);
const DEFAULT_MIRROR_DEBOUNCE_MS = Number(process.env.DB_SYNC_DEBOUNCE_MS || 50);
const DEFAULT_PRUNE_INTERVAL_MS = 15 * 60 * 1000;
const DEFAULT_MAX_LOG_AGE_DAYS = 7;
const DEFAULT_MAX_LOG_ROWS = 50_000;
const SYNC_ADVISORY_LOCK_KEY = 8842022;

export const EXCLUDED_SYNC_TABLE_SET = new Set([
  'sumi_sync_log',
  'sumi_sync_state',
  'ai_chat_messages',
  'battle_logs',
]);

export const V26_DONGPHU_USER_CHILD_TABLES = Object.freeze([
  'user_dong_phu_profiles',
  'user_dong_phu_rentals',
  'user_pet_minigames',
]);

export const V27_WISH_USER_CHILD_TABLES = Object.freeze([
  'user_wish_profiles',
]);

export const V30_ECONOMY_USER_CHILD_TABLES = Object.freeze([
  'user_truytinh_state',
  'user_batdiep_state',
  'user_thuongdoan_state',
  'user_tulong_state',
]);

// Tables with unconditional secondary UNIQUE constraints outside PK
export const SECONDARY_UNIQUE_COLS_BY_TABLE = {
  user_shop_staff: [['pet_id']],
  user_shops: [['user_id', 'shop_type'], ['user_id', 'slot_index']],
  party_members: [['user_id']],
  parties: [['leader_id']],
  clans: [['clan_name']],
  user_domains: [['user_id', 'entity_kind', 'entity_id']],
  user_inventory: [['user_id', 'item_id']],
  user_farm_plots: [['user_id', 'slot_index']],
  user_alchemy_furnaces: [['user_id', 'slot_index']],
  daily_shop_purchases: [['date_key', 'user_id', 'slot_index']],
  special_shop_purchases: [['user_id', 'item_id', 'week_key']],
  bet_wagers: [['round_id', 'user_id']],
  dungeon_runs: [['user_id', 'date_key', 'run_number']],
  spirit_vein_sessions: [['slot_key']],
  tea_sessions: [['session_key']],
  user_linh_nguyen_ledger: [['user_id', 'date_vn']],
};

const MYTHIC_OWNER_ITEM_IDS = new Set([
  'weapon_mythic_1',
  'weapon_mythic_2',
  'weapon_mythic_3',
  'gem_mythic_1',
  'gem_mythic_2',
  'gem_mythic_3',
  'soul_mythic_1',
  'soul_mythic_2',
  'soul_mythic_3',
]);

// Tables with predicate-scoped partial unique indexes outside PK
export const PARTIAL_UNIQUE_INDEXES_BY_TABLE = {
  explorer_expeditions: [{ cols: ['user_id'], matches: (r) => String(r?.status || '') === 'active' }],
  user_domains: [
    { cols: ['user_id', 'entity_kind'], matches: (r) => r?.is_equipped === true },
    { cols: ['entity_kind', 'entity_id'], matches: (r) => r?.is_unique === true },
    {
      cols: ['user_id', 'entity_id'],
      matches: (r) => r?.is_signature_domain === true || /^sig_/i.test(String(r?.entity_id || '')),
    },
  ],
  user_pets: [{ cols: ['pet_type'], matches: (r) => r?.is_unique === true }],
  user_pet_items: [
    {
      cols: ['item_id'],
      matches: (r) => r?.is_unique === true || MYTHIC_OWNER_ITEM_IDS.has(String(r?.item_id || '')),
    },
    {
      cols: ['user_id', 'item_id'],
      matches: (r) => /^sig_/i.test(String(r?.item_id || '')),
    },
  ],
  user_roles: [{ cols: ['user_id', 'equipped_slot'], matches: (r) => r?.equipped_slot !== null && r?.equipped_slot !== undefined }],
};

export function tableHasSecondaryOrPartialUnique(tableName) {
  return Boolean(SECONDARY_UNIQUE_COLS_BY_TABLE[tableName] || PARTIAL_UNIQUE_INDEXES_BY_TABLE[tableName]);
}

const poolByConnectionString = new Map();

let mirrorDebounceTimer = null;
let sweepIntervalTimer = null;
let mirrorInFlight = false;
let mirrorPendingRerun = false;
let catchupInFlight = false;
let lastPrunedAt = 0;

const syncTelemetry = {
  nodeRole: resolveNodeRole(),
  syncInFlight: false,
  catchupInFlight: false,
  lastMirrorAt: null,
  lastSweepAt: null,
  lastCatchupAt: null,
  lastPruneAt: null,
  lastError: null,
  lastResult: null,
};

function parseJsonField(val) {
  if (val && typeof val === 'object') return val;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val);
    } catch {
      return {};
    }
  }
  return {};
}

function canonicalObjectKey(obj) {
  const parsed = parseJsonField(obj);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return JSON.stringify(parsed ?? {});
  }
  const entries = Object.keys(parsed)
    .sort()
    .map((k) => [k, parsed[k]]);
  return JSON.stringify(entries);
}

export function canonicalChangePkKey(tableName, pkJson) {
  return `${String(tableName || '').trim()}::${canonicalObjectKey(pkJson)}`;
}

function cloneChangeRecord(item) {
  if (!item || typeof item !== 'object') return item;
  return {
    ...item,
    table_name: String(item.table_name || '').trim(),
    op: String(item.op || '').trim().toUpperCase(),
    pk_json: item.pk_json && typeof item.pk_json === 'object' ? { ...item.pk_json } : parseJsonField(item.pk_json),
    row_json: item.row_json === null || item.row_json === undefined
      ? null
      : (typeof item.row_json === 'object' ? { ...item.row_json } : parseJsonField(item.row_json)),
  };
}

export function isVacatingRow(_tableName, op, row) {
  if (String(op || '').trim().toUpperCase() === 'D') return true;
  if (!row || typeof row !== 'object') return false;
  if (row.status === 'claimed') return true;
  if (row.is_equipped === false) return true;
  if (row.is_active === false) return true;
  if (Object.prototype.hasOwnProperty.call(row, 'equipped_slot') && row.equipped_slot === null) return true;
  if (Object.prototype.hasOwnProperty.call(row, 'equipped_to_pet') && row.equipped_to_pet === null) return true;
  return false;
}

function isSlotClaimingRow(row) {
  if (!row || typeof row !== 'object') return false;
  if (row.is_equipped === true) return true;
  if (row.is_active === true) return true;
  if (row.status === 'active') return true;
  if (Object.prototype.hasOwnProperty.call(row, 'equipped_slot') && row.equipped_slot !== null && row.equipped_slot !== undefined) return true;
  if (Object.prototype.hasOwnProperty.call(row, 'equipped_to_pet') && row.equipped_to_pet !== null && row.equipped_to_pet !== undefined) return true;
  return false;
}

/**
 * Compacts repeated mutations on the same (table_name, pk_json) in chronological order,
 * preserving the final op ('I', 'U', or 'D') and sorting cleanly.
 * - On tables with secondary or partial unique indexes, keeps BOTH {op:'D'} and {op:'I'} when an earlier 'D' is followed by 'I'.
 * - Tracks firstVacateSeq so vacating rows followed by non-vacating updates stay ordered before later slot-claiming rows.
 */
export function deduplicateSyncChanges(changes = [], options = {}) {
  if (!Array.isArray(changes) || changes.length === 0) return [];

  const withOrder = changes.map((item, idx) => ({ item, idx }));
  const hasExplicitMergeOrder = withOrder.some((e) => Number.isFinite(Number(e.item?._mergeOrder)));

  if (!options.preserveInputOrder) {
    withOrder.sort((a, b) => {
      if (hasExplicitMergeOrder) {
        const ma = Number(a.item?._mergeOrder ?? 0);
        const mb = Number(b.item?._mergeOrder ?? 0);
        if (ma !== mb) return ma - mb;
      }
      const sa = Number(a.item?.seq ?? 0);
      const sb = Number(b.item?.seq ?? 0);
      if (sa !== sb) return sa - sb;
      return a.idx - b.idx;
    });
  }

  const stateByKey = new Map();
  for (const { item, idx } of withOrder) {
    if (!item || typeof item !== 'object') continue;
    const tableName = String(item.table_name || '').trim();
    const op = String(item.op || '').trim().toUpperCase();
    if (!tableName || EXCLUDED_SYNC_TABLE_SET.has(tableName) || !['I', 'U', 'D'].includes(op)) continue;
    const pkObj = parseJsonField(item.pk_json || item.pk || {});
    const key = canonicalChangePkKey(tableName, pkObj);
    const cloned = cloneChangeRecord(item);
    delete cloned._mergeOrder;

    const entryMerge = Number(item._mergeOrder ?? idx);
    const entrySeq = Number(item.seq ?? idx);
    const entryIdx = idx;
    const hasSecondaryUnique = tableHasSecondaryOrPartialUnique(tableName);
    const vacating = isVacatingRow(tableName, op, cloned.row_json);

    let bucket = stateByKey.get(key);
    if (!bucket) {
      bucket = { savedDelete: null, latest: null };
      stateByKey.set(key, bucket);
    }

    if (op === 'D') {
      // A final D supersedes any earlier savedDelete + prior upserts for this PK
      bucket.savedDelete = null;
      bucket.latest = {
        record: cloned,
        sortMerge: entryMerge,
        sortSeq: entrySeq,
        sortIdx: entryIdx,
        firstVacateSeq: entrySeq,
      };
      continue;
    }

    const prev = bucket.latest;
    if (hasSecondaryUnique && prev && prev.record.op === 'D' && op === 'I') {
      bucket.savedDelete = {
        record: prev.record,
        sortMerge: prev.sortMerge,
        sortSeq: prev.sortSeq,
        sortIdx: prev.sortIdx,
      };
      bucket.latest = {
        record: cloned,
        sortMerge: entryMerge,
        sortSeq: entrySeq,
        sortIdx: entryIdx,
        firstVacateSeq: vacating ? entrySeq : null,
      };
      continue;
    }

    const claiming = isSlotClaimingRow(cloned.row_json);
    let firstVacateSeq = prev?.firstVacateSeq ?? null;
    if (claiming) {
      firstVacateSeq = null;
    } else if (firstVacateSeq === null && vacating) {
      firstVacateSeq = entrySeq;
    }

    const preserveEarlySort = Boolean(prev && firstVacateSeq !== null);
    bucket.latest = {
      record: cloned,
      sortMerge: preserveEarlySort ? Math.min(prev.sortMerge, entryMerge) : entryMerge,
      sortSeq: preserveEarlySort ? Math.min(prev.sortSeq, entrySeq) : entrySeq,
      sortIdx: preserveEarlySort ? Math.min(prev.sortIdx, entryIdx) : entryIdx,
      firstVacateSeq,
    };
  }

  const finalDeletedUsers = new Set();
  for (const bucket of stateByKey.values()) {
    if (bucket.latest?.record?.table_name === 'users' && bucket.latest.record.op === 'D') {
      const uid = String(bucket.latest.record.pk_json?.user_id || '').trim();
      if (uid) finalDeletedUsers.add(uid);
    }
  }

  const emitted = [];
  for (const bucket of stateByKey.values()) {
    if (bucket.savedDelete) emitted.push(bucket.savedDelete);
    if (bucket.latest) {
      const rec = bucket.latest.record;
      const childUserId = String(rec.row_json?.user_id || rec.pk_json?.user_id || '').trim();
      if (
        finalDeletedUsers.size > 0 &&
        rec.table_name !== 'users' &&
        rec.op !== 'D' &&
        childUserId &&
        finalDeletedUsers.has(childUserId)
      ) {
        continue;
      }
      emitted.push(bucket.latest);
    }
  }

  const compacted = emitted.sort((a, b) => {
    if (hasExplicitMergeOrder && a.sortMerge !== b.sortMerge) return a.sortMerge - b.sortMerge;
    if (a.sortSeq !== b.sortSeq) return a.sortSeq - b.sortSeq;
    return a.sortIdx - b.sortIdx;
  });

  return compacted.map((entry) => entry.record);
}

function reindexSyncChangesSeq(changes = []) {
  return (Array.isArray(changes) ? changes : []).map((item, idx) => ({
    ...item,
    seq: idx + 1,
  }));
}

const ROOT_PARENT_SYNC_TABLES = new Set(['clans', 'pets', 'pet_items', 'users', 'parties']);

export function chunkSyncChangesByByteBudget(
  changes = [],
  { maxItems = 500, maxBytes = 6 * 1024 * 1024 } = {},
) {
  if (!Array.isArray(changes) || changes.length === 0) return [];
  const safeMaxItems = Math.max(1, Number(maxItems || 500));
  const safeMaxBytes = Math.max(4096, Number(maxBytes || 6 * 1024 * 1024));

  const packList = (list) => {
    const out = [];
    let current = [];
    let currentBytes = 2;
    for (const item of list) {
      let itemBytes = 256;
      try {
        itemBytes = Buffer.byteLength(JSON.stringify(item), 'utf8') + 1;
      } catch {
        itemBytes = 1024;
      }
      if (
        current.length > 0 &&
        (current.length >= safeMaxItems || currentBytes + itemBytes > safeMaxBytes)
      ) {
        out.push(current);
        current = [];
        currentBytes = 2;
      }
      current.push(item);
      currentBytes += itemBytes;
    }
    if (current.length > 0) out.push(current);
    return out;
  };

  const initial = packList(changes);
  if (initial.length <= 1) return initial;

  // Multi-chunk safety: place root parent table upserts ahead of child rows so parents exist before children
  const parentUpserts = [];
  const rest = [];
  for (const item of changes) {
    if (ROOT_PARENT_SYNC_TABLES.has(String(item?.table_name || '').trim()) && String(item?.op || '').trim().toUpperCase() !== 'D') {
      parentUpserts.push(item);
    } else {
      rest.push(item);
    }
  }
  return packList([...parentUpserts, ...rest]);
}

function buildSecondaryUniqueTupleKey(tableName, cols, rowObj, partialRuleIndex = null) {
  if (!rowObj || typeof rowObj !== 'object') return null;
  const vals = [];
  for (const c of cols) {
    if (rowObj[c] === undefined || rowObj[c] === null) return null;
    vals.push([c, rowObj[c]]);
  }
  const scope = partialRuleIndex === null ? 'sec' : `partial:${partialRuleIndex}:${cols.join(',')}`;
  return `${tableName}::${scope}::${JSON.stringify(vals)}`;
}

const STUCK_BACKLOG_MAX_AUTO_REVERT_INSERTS = 15;
const STUCK_BACKLOG_MAX_AUTO_REVERT_SPAN_MS = 120_000;

/**
 * Filters out stale remote log entries whose timestamp is strictly older than
 * Legacy's own recorded mutation for the same (table_name, pk_json).
 * Prevents historical TUF/SUPA log entries (e.g. from prior days when remote_cursors lagged)
 * from overwriting newer live Legacy rows during catch-up.
 */
export function filterStaleRemoteChanges(
  remoteChanges = [],
  localLatestByPk = new Map(),
  { lastCleanSyncedSeq = 0, syncedSkewMs = 5_000, tailSkewMs = 60_000 } = {},
) {
  if (!Array.isArray(remoteChanges) || remoteChanges.length === 0) {
    return { kept: [], droppedStaleCount: 0 };
  }
  if (!(localLatestByPk instanceof Map) || localLatestByPk.size === 0) {
    return { kept: [...remoteChanges], droppedStaleCount: 0 };
  }

  const kept = [];
  let droppedStaleCount = 0;
  for (const rem of remoteChanges) {
    if (!rem || typeof rem !== 'object') continue;
    const pkKey = canonicalChangePkKey(rem.table_name, rem.pk_json);
    const localInfo = localLatestByPk.get(pkKey);
    if (!localInfo) {
      kept.push(rem);
      continue;
    }
    const remTs = parseUtcMicrosKey(rem.created_at);
    const locTs = parseUtcMicrosKey(localInfo.maxCreatedAt);
    if (remTs && locTs) {
      const localSeq = Number(localInfo.maxSeq ?? 0);
      const skewGuardMs = Number.isFinite(localSeq) && localSeq <= lastCleanSyncedSeq
        ? syncedSkewMs
        : tailSkewMs;
      if (remTs.ms < locTs.ms - skewGuardMs) {
        droppedStaleCount += 1;
        continue;
      }
    }
    kept.push(rem);
  }
  return { kept, droppedStaleCount };
}

/**
 * Identifies un-synced Legacy crash-tail rows to delete via p_revert_deletes BEFORE
 * replaying authoritative remote deltas (Review Focus #1).
 *
 * Backlog safety: when legacyTailChanges spans > 2 minutes or > 15 distinct inserts
 * (indicating Legacy served live traffic while forward mirroring was stalled rather than
 * a sub-second crash tail), ONLY colliding rows (PK or UNIQUE clash with remote deltas)
 * are reverted; non-colliding Legacy inserts/updates are preserved and returned in
 * `preservedBacklogChanges` so catch-up replicates them forward instead of deleting them.
 */
export function planCrashTailRevertAndReplay({
  legacyTailChanges = [],
  remoteChanges = [],
  maxAutoRevertInserts = STUCK_BACKLOG_MAX_AUTO_REVERT_INSERTS,
  maxAutoRevertSpanMs = STUCK_BACKLOG_MAX_AUTO_REVERT_SPAN_MS,
} = {}) {
  const applyRemoteChanges = deduplicateSyncChanges(remoteChanges);

  const sortedTail = [...(Array.isArray(legacyTailChanges) ? legacyTailChanges : [])]
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      const sa = Number(a.item?.seq ?? 0);
      const sb = Number(b.item?.seq ?? 0);
      return sa !== sb ? sa - sb : a.idx - b.idx;
    });

  const tailStateByPk = new Map();
  let minTailMs = Infinity;
  let maxTailMs = -Infinity;
  for (const { item } of sortedTail) {
    if (!item || typeof item !== 'object') continue;
    const tableName = String(item.table_name || '').trim();
    const op = String(item.op || '').trim().toUpperCase();
    if (!tableName || EXCLUDED_SYNC_TABLE_SET.has(tableName) || !['I', 'U', 'D'].includes(op)) continue;
    const ts = parseUtcMicrosKey(item.created_at);
    if (ts) {
      if (ts.ms < minTailMs) minTailMs = ts.ms;
      if (ts.ms > maxTailMs) maxTailMs = ts.ms;
    }
    const pkObj = parseJsonField(item.pk_json || item.pk || {});
    const pkKey = canonicalChangePkKey(tableName, pkObj);

    const prev = tailStateByPk.get(pkKey) || {
      table_name: tableName,
      pk_json: pkObj,
      hadInsert: false,
      lastOp: op,
      lastRow: null,
      lastItem: null,
    };
    if (op === 'I') prev.hadInsert = true;
    prev.lastOp = op;
    prev.lastRow = item.row_json ? parseJsonField(item.row_json) : prev.lastRow;
    prev.lastItem = item;
    tailStateByPk.set(pkKey, prev);
  }

  let distinctTailInserts = 0;
  for (const entry of tailStateByPk.values()) {
    if (entry.hadInsert && entry.lastOp !== 'D') distinctTailInserts += 1;
  }
  const tailSpanMs = Number.isFinite(minTailMs) && Number.isFinite(maxTailMs)
    ? Math.max(0, maxTailMs - minTailMs)
    : 0;
  const isStuckPushBacklog =
    distinctTailInserts > maxAutoRevertInserts || tailSpanMs > maxAutoRevertSpanMs;

  // Track remote secondary unique tuples & remote PK operations so crash-tail UPDATE/INSERT collisions revert cleanly
  const remoteUpsertUniqueTuples = new Set();
  const remoteTouchedPks = new Set();
  for (const rem of applyRemoteChanges) {
    const pkKey = canonicalChangePkKey(rem.table_name, rem.pk_json);
    remoteTouchedPks.add(pkKey);
    if (rem.op === 'I' || rem.op === 'U') {
      const uniqueGroups = SECONDARY_UNIQUE_COLS_BY_TABLE[rem.table_name] || [];
      for (const cols of uniqueGroups) {
        const tupleKey = buildSecondaryUniqueTupleKey(rem.table_name, cols, rem.row_json);
        if (tupleKey) remoteUpsertUniqueTuples.add(tupleKey);
      }
      const partialRules = PARTIAL_UNIQUE_INDEXES_BY_TABLE[rem.table_name] || [];
      partialRules.forEach((rule, ruleIdx) => {
        if (rule.matches(rem.row_json)) {
          const tupleKey = buildSecondaryUniqueTupleKey(rem.table_name, rule.cols, rem.row_json, ruleIdx);
          if (tupleKey) remoteUpsertUniqueTuples.add(tupleKey);
        }
      });
    }
  }

  const entryCollidesUnique = (entry, includePartial = false) => {
    if (!entry.lastRow) return false;
    const uniqueGroups = SECONDARY_UNIQUE_COLS_BY_TABLE[entry.table_name] || [];
    if (
      uniqueGroups.some((cols) => {
        const tupleKey = buildSecondaryUniqueTupleKey(entry.table_name, cols, entry.lastRow);
        return tupleKey && remoteUpsertUniqueTuples.has(tupleKey);
      })
    ) {
      return true;
    }
    if (!includePartial) return false;
    const partialRules = PARTIAL_UNIQUE_INDEXES_BY_TABLE[entry.table_name] || [];
    return partialRules.some((rule, ruleIdx) => {
      if (!rule.matches(entry.lastRow)) return false;
      const tupleKey = buildSecondaryUniqueTupleKey(entry.table_name, rule.cols, entry.lastRow, ruleIdx);
      return tupleKey && remoteUpsertUniqueTuples.has(tupleKey);
    });
  };

  const revertLocalTailPks = [];
  const revertedPkSet = new Set();
  for (const [pkKey, entry] of tailStateByPk.entries()) {
    if (entry.lastOp === 'D') continue;
    if (entry.hadInsert) {
      const collidesWithRemote =
        remoteTouchedPks.has(pkKey) || entryCollidesUnique(entry, true);
      if (!isStuckPushBacklog || collidesWithRemote) {
        revertLocalTailPks.push({
          table_name: entry.table_name,
          pk_json: entry.pk_json,
          op: 'I',
        });
        revertedPkSet.add(pkKey);
      }
      continue;
    }

    if (entry.lastOp === 'U' && !remoteTouchedPks.has(pkKey) && entry.lastRow) {
      // Only emit destructive DELETE on !hadInsert for unconditional secondary UNIQUE collisions.
      // Partial-unique collisions on pre-crash updated rows are neutralized in Stage 3 without deleting the row.
      if (entryCollidesUnique(entry, false)) {
        revertLocalTailPks.push({
          table_name: entry.table_name,
          pk_json: entry.pk_json,
          op: 'U',
        });
        revertedPkSet.add(pkKey);
      }
    }
  }

  // When a stuck-push backlog was preserved (not destructively reverted), emit all non-colliding
  // Legacy tail changes so catch-up replicates them forward to TUF & SUPA before advancing cursors.
  const preservedBacklogChanges = [];
  if (isStuckPushBacklog) {
    const rawPreserved = [];
    for (const [pkKey, entry] of tailStateByPk.entries()) {
      if (revertedPkSet.has(pkKey) || remoteTouchedPks.has(pkKey)) continue;
      if (entry.lastOp !== 'D' && entryCollidesUnique(entry, true)) continue;
      if (entry.lastItem) rawPreserved.push(entry.lastItem);
    }
    preservedBacklogChanges.push(...deduplicateSyncChanges(rawPreserved));
  }

  return {
    revertLocalTailPks,
    applyRemoteChanges,
    isStuckPushBacklog,
    preservedBacklogChanges,
  };
}

function resolveSslOption(connStr) {
  if (/sslmode=disable/i.test(connStr)) return false;
  if (/127\.0\.0\.1|localhost|192\.168\.|10\.\d+\.|172\.(1[6-9]|2\d|3[01])\./i.test(connStr)) {
    return false;
  }
  if (/supabase\.(co|com)/i.test(connStr)) {
    return { rejectUnauthorized: false };
  }
  return false;
}

export function resolveLocalPgUrl({ nodeRole = resolveNodeRole(), env = process.env } = {}) {
  const clean = (v) => String(v || '').trim();
  if (nodeRole === 'render') return null;

  const dbUrl = clean(env.DATABASE_URL);
  const nonSupaDbUrl = dbUrl && !/supabase\.(co|com)/i.test(dbUrl) ? dbUrl : '';

  if (nodeRole === 'tuf') {
    return (
      clean(env.LOCAL_TUF_PG_URL) ||
      clean(env.LOCAL_PG_URL) ||
      nonSupaDbUrl ||
      'postgresql://postgres@127.0.0.1:5432/sumi'
    );
  }
  return (
    clean(env.LOCAL_LEGACY_PG_URL) ||
    clean(env.LOCAL_PG_URL) ||
    nonSupaDbUrl ||
    'postgresql://postgres@127.0.0.1:5432/sumi'
  );
}

function getOrCreatePgPool(connectionString) {
  if (poolByConnectionString.has(connectionString)) {
    return poolByConnectionString.get(connectionString);
  }
  const ssl = resolveSslOption(connectionString);
  const pool = new Pool({
    connectionString,
    ...(ssl ? { ssl } : {}),
    max: 3,
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 3000,
  });
  pool.on('error', () => {});
  poolByConnectionString.set(connectionString, pool);
  return pool;
}

export function createLocalPgStore({
  localPgUrl = resolveLocalPgUrl(),
  nodeName = resolveNodeRole(),
  pool: customPool = null,
} = {}) {
  if (!customPool && !localPgUrl) return null;
  const pool = customPool || getOrCreatePgPool(localPgUrl);
  let lockClient = null;

  return {
    async acquireAdvisoryLock() {
      if (lockClient) return true;
      const client = await pool.connect();
      try {
        const res = await client.query('SELECT pg_try_advisory_lock($1) AS locked;', [SYNC_ADVISORY_LOCK_KEY]);
        if (res.rows?.[0]?.locked) {
          lockClient = client;
          return true;
        }
        client.release();
        return false;
      } catch (err) {
        client.release(err);
        throw err;
      }
    },

    async releaseAdvisoryLock() {
      if (!lockClient) return;
      const client = lockClient;
      lockClient = null;
      let releaseErr = null;
      try {
        await client.query('SELECT pg_advisory_unlock($1);', [SYNC_ADVISORY_LOCK_KEY]);
      } catch (err) {
        releaseErr = err;
        throw err;
      } finally {
        client.release(releaseErr || undefined);
      }
    },

    async readSyncState() {
      const res = await pool.query(
        `SELECT id, node_name, writer_epoch, last_push_seq, last_synced_at, meta
         FROM public.sumi_sync_state
         WHERE id = 'default'
         LIMIT 1;`,
      );
      if (res.rows && res.rows[0]) {
        return res.rows[0];
      }
      const ins = await pool.query(
        `INSERT INTO public.sumi_sync_state (id, node_name, writer_epoch, last_push_seq, last_synced_at, meta)
         VALUES ('default', $1, 1, '{}'::jsonb, now(), '{}'::jsonb)
         ON CONFLICT (id) DO UPDATE SET node_name = EXCLUDED.node_name
         RETURNING id, node_name, writer_epoch, last_push_seq, last_synced_at, meta;`,
        [nodeName],
      );
      return ins.rows[0];
    },

    async updateSyncState({ last_push_seq = null, meta = null, writer_epoch = null } = {}) {
      await pool.query(
        `UPDATE public.sumi_sync_state
         SET
           last_push_seq = CASE WHEN $1::jsonb IS NULL THEN last_push_seq ELSE COALESCE(last_push_seq, '{}'::jsonb) || $1::jsonb END,
           meta = CASE WHEN $2::jsonb IS NULL THEN meta ELSE COALESCE(meta, '{}'::jsonb) || $2::jsonb END,
           writer_epoch = COALESCE($3::bigint, writer_epoch),
           last_synced_at = now()
         WHERE id = 'default';`,
        [
          last_push_seq ? JSON.stringify(last_push_seq) : null,
          meta ? JSON.stringify(meta) : null,
          writer_epoch ?? null,
        ],
      );
    },

    async pullLocalChanges(afterSeq = 0, limit = 500) {
      const res = await pool.query(
        'SELECT public.rpc_sumi_sync_pull($1::bigint, $2::integer) AS payload;',
        [Math.max(0, Number(afterSeq || 0)), Math.max(1, Number(limit || 500))],
      );
      const payload = res.rows?.[0]?.payload || {};
      return {
        rows: Array.isArray(payload.rows) ? payload.rows : [],
        maxSeq: Number(payload.maxSeq ?? afterSeq),
        headSeq: Number(payload.headSeq ?? 0),
        hasMore: Boolean(payload.hasMore),
        sequences: payload.sequences && typeof payload.sequences === 'object' ? payload.sequences : {},
        state: payload.state && typeof payload.state === 'object' ? payload.state : {},
      };
    },

    async getLatestLocalChangeTimes(keys = []) {
      const out = new Map();
      if (!Array.isArray(keys) || keys.length === 0) return out;
      const dedup = [];
      const seen = new Set();
      for (const item of keys) {
        const tableName = String(item?.table_name || '').trim();
        if (!tableName || EXCLUDED_SYNC_TABLE_SET.has(tableName)) continue;
        const pkObj = parseJsonField(item?.pk_json || item?.pk || {});
        const pkKey = canonicalChangePkKey(tableName, pkObj);
        if (seen.has(pkKey)) continue;
        seen.add(pkKey);
        dedup.push({ table_name: tableName, pk_json: pkObj });
      }
      if (dedup.length === 0) return out;
      const res = await pool.query(
        `WITH req AS (
           SELECT
             e ->> 'table_name' AS table_name,
             (e -> 'pk_json') AS pk_json
           FROM jsonb_array_elements($1::jsonb) AS e
         )
         SELECT
           l.table_name,
           l.pk_json,
           MAX(l.seq) AS max_seq,
           MAX(l.created_at) AS max_created_at
         FROM public.sumi_sync_log l
         JOIN req r
           ON l.table_name = r.table_name
          AND l.pk_json = r.pk_json
         GROUP BY l.table_name, l.pk_json;`,
        [JSON.stringify(dedup)],
      );
      for (const row of res.rows || []) {
        const pkKey = canonicalChangePkKey(row.table_name, row.pk_json);
        out.set(pkKey, {
          maxSeq: Number(row.max_seq || 0),
          maxCreatedAt: row.max_created_at instanceof Date
            ? row.max_created_at.toISOString()
            : String(row.max_created_at || ''),
        });
      }
      return out;
    },

    async applyLocalSync({ changes = [], sequences = {}, revertDeletes = [] } = {}) {
      const res = await pool.query(
        'SELECT public.rpc_sumi_sync_apply($1::jsonb, $2::jsonb, $3::jsonb) AS result;',
        [
          JSON.stringify(changes),
          JSON.stringify(sequences || {}),
          JSON.stringify(revertDeletes || []),
        ],
      );
      return res.rows?.[0]?.result || { ok: true };
    },

    async pruneSyncLog({ safeCutoffSeq = 0, maxAgeDays = DEFAULT_MAX_LOG_AGE_DAYS, maxRows = DEFAULT_MAX_LOG_ROWS } = {}) {
      const res = await pool.query(
        `WITH bounds AS (
           SELECT GREATEST(0, COALESCE(MAX(seq), 0) - $3::bigint) AS row_cutoff_seq
           FROM public.sumi_sync_log
         )
         DELETE FROM public.sumi_sync_log l
         USING bounds b
         WHERE l.seq <= $1::bigint
           AND (
             l.created_at < now() - ($2::int * interval '1 day')
             OR l.seq <= b.row_cutoff_seq
           );`,
        [
          Math.max(0, Number(safeCutoffSeq || 0)),
          Math.max(1, Number(maxAgeDays || DEFAULT_MAX_LOG_AGE_DAYS)),
          Math.max(100, Number(maxRows || DEFAULT_MAX_LOG_ROWS)),
        ],
      );
      return { deletedCount: Number(res.rowCount || 0) };
    },

    async close() {
      // Keep shared pool alive across sync ticks; stopped in stopDbSyncLoops()
    },
  };
}

function unwrapRpcJson(raw) {
  if (Array.isArray(raw)) return raw[0] ?? {};
  return raw && typeof raw === 'object' ? raw : {};
}

async function fetchJsonWithTimeout(fetchImpl, url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Sync RPC timeout (${timeoutMs}ms)`)), timeoutMs);
  timer.unref?.();
  try {
    const resp = await fetchImpl(url, { ...init, signal: controller.signal });
    const text = await resp.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    return { ok: resp.ok, status: resp.status, data };
  } finally {
    clearTimeout(timer);
  }
}

function normalizeTargetCandidates(targetValue) {
  if (!targetValue) return [];
  if (Array.isArray(targetValue)) return targetValue.map(normalizeBaseUrl).filter(Boolean);
  if (typeof targetValue === 'string') {
    const u = normalizeBaseUrl(targetValue);
    return u ? [u] : [];
  }
  if (typeof targetValue === 'object') {
    return [normalizeBaseUrl(targetValue.primary || targetValue.url), normalizeBaseUrl(targetValue.fallback)].filter(Boolean);
  }
  return [];
}

function resolveMirrorTargets({
  nodeRole,
  targetUrls = null,
  nodeUrlMap = getDbNodeUrlMap(),
  filterTarget = null,
} = {}) {
  const out = {};
  if (targetUrls && typeof targetUrls === 'object') {
    for (const [k, v] of Object.entries(targetUrls)) {
      const cleanKey = String(k).toLowerCase();
      if (cleanKey === nodeRole) continue;
      if (filterTarget && cleanKey !== filterTarget) continue;
      const list = normalizeTargetCandidates(v);
      if (list.length > 0) out[cleanKey] = list;
    }
    return out;
  }

  if (nodeRole === 'legacy') {
    const tufUrls = [...new Set([
      normalizeBaseUrl(nodeUrlMap.DB_URL_TUF),
      normalizeBaseUrl(nodeUrlMap.DB_URL_TUF_FALLBACK),
    ].filter(Boolean))];
    const supaUrls = [normalizeBaseUrl(nodeUrlMap.DB_URL_SUPA)].filter(Boolean);
    if ((!filterTarget || filterTarget === 'tuf') && tufUrls.length > 0) out.tuf = tufUrls;
    if ((!filterTarget || filterTarget === 'supa') && supaUrls.length > 0) out.supa = supaUrls;
  } else if (nodeRole === 'tuf') {
    const supaUrls = [normalizeBaseUrl(nodeUrlMap.DB_URL_SUPA)].filter(Boolean);
    if ((!filterTarget || filterTarget === 'supa') && supaUrls.length > 0) out.supa = supaUrls;
  }
  return out;
}

async function callRemoteRpc(candidateUrls, rpcName, payload, { supabaseKey, fetchImpl = globalThis.fetch } = {}) {
  const urls = [...new Set(normalizeTargetCandidates(candidateUrls))];
  if (urls.length === 0) {
    throw new Error(`NO_TARGET_URL_FOR_${rpcName}`);
  }
  let lastErr = null;
  for (const baseUrl of urls) {
    const isLan = /^https?:\/\/(127\.0\.0\.1|localhost|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(baseUrl);
    const timeoutMs = isLan ? 12_000 : 25_000;
    try {
      const res = await fetchJsonWithTimeout(
        fetchImpl,
        `${baseUrl}/rest/v1/rpc/${rpcName}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: supabaseKey,
            Authorization: `Bearer ${supabaseKey}`,
            'x-sumi-sync-internal': '1',
          },
          body: JSON.stringify(payload || {}),
        },
        timeoutMs,
      );
      if (!res.ok) {
        lastErr = new Error(`${rpcName} HTTP_${res.status}: ${JSON.stringify(res.data)}`);
        continue;
      }
      return { ok: true, url: baseUrl, data: unwrapRpcJson(res.data) };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error(`${rpcName}_FAILED`);
}

async function postRouterDbMode(actionPayload, {
  routerUrl = normalizeBaseUrl(process.env.ROUTER_URL || process.env.SUMI_ROUTER_URL || DEFAULT_ROUTER_URL),
  routerAdminSecret = String(process.env.ROUTER_ADMIN_SECRET || '').trim(),
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!routerAdminSecret) {
    return { ok: false, skipped: true, reason: 'MISSING_ROUTER_ADMIN_SECRET' };
  }
  const res = await fetchJsonWithTimeout(
    fetchImpl,
    `${normalizeBaseUrl(routerUrl)}/_router/db-mode`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${routerAdminSecret}`,
      },
      body: JSON.stringify(actionPayload),
    },
    3500,
  );
  return { ok: res.ok, status: res.status, ...res.data };
}

function mergeMaxSequences(seqList = []) {
  const merged = {};
  for (const seqMap of seqList) {
    if (!seqMap || typeof seqMap !== 'object') continue;
    for (const [k, rawVal] of Object.entries(seqMap)) {
      const val = typeof rawVal === 'object' && rawVal !== null
        ? Number(rawVal.last_value ?? 0)
        : Number(rawVal ?? 0);
      if (Number.isFinite(val) && val > 0) {
        merged[k] = Math.max(Number(merged[k] || 0), Math.floor(val));
      }
    }
  }
  return merged;
}

async function pushPendingToTargets({
  store,
  nodeRole,
  targets,
  supabaseKey,
  fetchImpl,
  routerUrl,
  routerAdminSecret,
  updateRouterWatermarks = true,
  batchSize = 500,
  maxBatches = 100,
}) {
  const stateRow = await store.readSyncState();
  const lastPushSeq = { ...(parseJsonField(stateRow?.last_push_seq) || {}) };
  let headSeq = 0;
  const targetResults = {};

  for (const [targetName, candidateUrls] of Object.entries(targets)) {
    const rawCursor = Number(lastPushSeq[targetName]);
    let cursor = Number.isFinite(rawCursor) && rawCursor >= 0 ? rawCursor : 0;
    let pushedCount = 0;
    let targetErr = null;

    for (let batchIdx = 0; batchIdx < maxBatches; batchIdx += 1) {
      const pulled = await store.pullLocalChanges(cursor, batchSize);
      headSeq = Math.max(headSeq, Number(pulled.headSeq || 0));
      const rawRows = Array.isArray(pulled.rows) ? pulled.rows : [];
      if (rawRows.length === 0) break;

      const compacted = deduplicateSyncChanges(rawRows);
      const batchMaxSeq = Math.max(cursor, ...rawRows.map((r) => Number(r.seq || 0)));

      try {
        const enrichedChanges = compacted.map((r) => ({
          ...r,
          ...(nodeRole === 'tuf' && targetName === 'supa' ? { origin_node: r.origin_node || 'tuf' } : {}),
          origin_seq: r.origin_seq ?? r.seq,
          ...(r.created_at ? { created_at: r.created_at } : {}),
        }));
        const changeChunks = chunkSyncChangesByByteBudget(enrichedChanges, {
          maxItems: batchSize,
          maxBytes: 6 * 1024 * 1024,
        });
        if (changeChunks.length === 0) {
          // Batch contained only excluded-table rows; advance cursor safely without RPC spam
          cursor = batchMaxSeq;
          lastPushSeq[targetName] = cursor;
          await store.updateSyncState({ last_push_seq: { [targetName]: cursor } });
          if (!pulled.hasMore) break;
          continue;
        }
        for (let ci = 0; ci < changeChunks.length; ci += 1) {
          const isLastChunk = ci === changeChunks.length - 1;
          const applyPayload = {
            p_changes: reindexSyncChangesSeq(changeChunks[ci]),
            p_sequences: isLastChunk ? (pulled.sequences || {}) : {},
            p_revert_deletes: [],
          };
          if (nodeRole === 'tuf' && targetName === 'supa') {
            applyPayload.p_record_log = true;
            applyPayload.p_origin_node = 'tuf';
          }
          await callRemoteRpc(
            candidateUrls,
            'rpc_sumi_sync_apply',
            applyPayload,
            { supabaseKey, fetchImpl },
          );
        }
        cursor = batchMaxSeq;
        lastPushSeq[targetName] = cursor;
        pushedCount += compacted.length;
        await store.updateSyncState({ last_push_seq: { [targetName]: cursor } });
        if (!pulled.hasMore) break;
      } catch (err) {
        targetErr = err?.message || 'PUSH_TARGET_FAILED';
        break;
      }
    }

    targetResults[targetName] = {
      ok: !targetErr,
      pushed: pushedCount,
      syncedSeq: cursor,
      ...(targetErr ? { error: targetErr } : {}),
    };
  }

  // Ensure headSeq is known even if all targets had 0 pending rows
  if (Object.keys(targets).length === 0 || headSeq === 0) {
    const check = await store.pullLocalChanges(0, 1);
    headSeq = Math.max(headSeq, Number(check.headSeq || 0));
  }

  const syncWatermarks = {};
  if (Number.isFinite(headSeq) && headSeq >= 0) {
    syncWatermarks[nodeRole] = headSeq;
  }
  for (const [targetName, info] of Object.entries(targetResults)) {
    if (info.ok && Number.isFinite(info.syncedSeq) && info.syncedSeq >= 0) {
      syncWatermarks[targetName] = info.syncedSeq;
    }
  }
  if (
    nodeRole === 'tuf' &&
    targetResults.supa?.ok &&
    Number.isFinite(targetResults.supa.syncedSeq) &&
    targetResults.supa.syncedSeq >= 0
  ) {
    syncWatermarks.tufMirroredToSupa = targetResults.supa.syncedSeq;
  }

  if (updateRouterWatermarks && routerAdminSecret && Object.keys(syncWatermarks).length > 0) {
    await postRouterDbMode(
      { action: 'updateWatermarks', syncWatermarks },
      { routerUrl, routerAdminSecret, fetchImpl },
    ).catch(() => null);
  }

  return { headSeq, lastPushSeq, targetResults, syncWatermarks };
}

/**
 * Forward delta sync (used by both instant-mirror debounce and 30s sweep).
 */
export async function runImmediateMirror(options = {}) {
  if (syncTelemetry.syncInFlight || mirrorInFlight) {
    return { ok: false, busy: true, skipped: true, reason: 'SYNC_IN_PROGRESS' };
  }

  const nodeRole = String(options.nodeRole || resolveNodeRole()).toLowerCase();
  if (nodeRole === 'render') {
    return { ok: true, skipped: true, reason: 'RENDER_HAS_NO_LOCAL_DB' };
  }

  const supabaseKey = String(options.supabaseKey ?? process.env.SUPABASE_KEY ?? '').trim();
  if (!supabaseKey) {
    return { ok: false, skipped: true, reason: 'MISSING_SUPABASE_KEY' };
  }

  const controlState = options.controlState || getDbControlState();
  const activeWriter = String(controlState?.activeWriter || '').toLowerCase();
  if (activeWriter && activeWriter !== nodeRole) {
    return { ok: true, skipped: true, reason: 'NOT_ACTIVE_WRITER', activeWriter, nodeRole };
  }

  const store = options.localStore || createLocalPgStore({ localPgUrl: options.localPgUrl, nodeName: nodeRole });
  if (!store) {
    return { ok: false, skipped: true, reason: 'NO_LOCAL_PG_STORE' };
  }

  const targets = resolveMirrorTargets({
    nodeRole,
    targetUrls: options.targetUrls,
    nodeUrlMap: options.nodeUrlMap || getDbNodeUrlMap(),
    filterTarget: options.target || null,
  });

  mirrorInFlight = true;
  syncTelemetry.syncInFlight = true;
  let advisoryHeld = false;

  try {
    if (typeof store.acquireAdvisoryLock === 'function') {
      advisoryHeld = await store.acquireAdvisoryLock();
      if (!advisoryHeld) {
        return { ok: false, busy: true, skipped: true, reason: 'PG_ADVISORY_LOCK_BUSY' };
      }
    }

    const pushSummary = await pushPendingToTargets({
      store,
      nodeRole,
      targets,
      supabaseKey,
      fetchImpl: options.fetchImpl || globalThis.fetch,
      routerUrl: options.routerUrl || process.env.ROUTER_URL || DEFAULT_ROUTER_URL,
      routerAdminSecret: String(options.routerAdminSecret ?? process.env.ROUTER_ADMIN_SECRET ?? '').trim(),
      updateRouterWatermarks: options.updateRouterWatermarks !== false,
    });

    const anyFailed = Object.values(pushSummary.targetResults).some((r) => !r.ok);
    const result = {
      ok: !anyFailed,
      nodeRole,
      ...pushSummary,
    };
    syncTelemetry.lastMirrorAt = new Date().toISOString();
    syncTelemetry.lastError = anyFailed ? 'PARTIAL_MIRROR_FAILURE' : null;
    syncTelemetry.lastResult = result;
    return result;
  } catch (err) {
    syncTelemetry.lastError = err?.message || 'MIRROR_FAILED';
    return { ok: false, error: syncTelemetry.lastError };
  } finally {
    if (advisoryHeld && typeof store.releaseAdvisoryLock === 'function') {
      await store.releaseAdvisoryLock().catch(() => null);
    }
    if (!options.localStore && typeof store.close === 'function') {
      await store.close().catch(() => null);
    }
    mirrorInFlight = false;
    syncTelemetry.syncInFlight = false;
  }
}

export async function runInstantOrPeriodicSync(options = {}) {
  const nodeRole = String(options.nodeRole || resolveNodeRole()).toLowerCase();
  if (nodeRole === 'render') {
    return { ok: true, skipped: true, reason: 'RENDER_HAS_NO_LOCAL_DB' };
  }

  let controlState = options.controlState;
  if (!controlState) {
    controlState = options.force
      ? await refreshDbControlState(true).catch(() => getDbControlState())
      : getDbControlState();
  }

  const res = await runImmediateMirror({ ...options, nodeRole, controlState });
  if (res.ok && !res.skipped) {
    syncTelemetry.lastSweepAt = new Date().toISOString();
  }

  if (options.pruneIfDue && Date.now() - lastPrunedAt >= DEFAULT_PRUNE_INTERVAL_MS) {
    await pruneOldSyncLogs({
      localStore: options.localStore,
      localPgUrl: options.localPgUrl,
      nodeRole,
    }).catch(() => null);
    lastPrunedAt = Date.now();
  }

  return res;
}

/**
 * Debounced non-blocking async mirror triggered after local activeWriter mutations.
 */
export function scheduleImmediateMirror(options = {}) {
  if (
    !options.runFn &&
    !options.force &&
    (process.env.VERCEL || process.env.DISABLE_BG_SYNC === '1')
  ) {
    return null;
  }

  if (mirrorDebounceTimer) {
    clearTimeout(mirrorDebounceTimer);
    mirrorDebounceTimer = null;
  }

  const debounceMs = Number(options.debounceMs ?? DEFAULT_MIRROR_DEBOUNCE_MS);
  const runner = options.runFn || (() => runImmediateMirror(options));

  mirrorDebounceTimer = setTimeout(async () => {
    mirrorDebounceTimer = null;
    if (mirrorInFlight) {
      mirrorPendingRerun = true;
      return;
    }
    try {
      await runner();
    } catch (err) {
      syncTelemetry.lastError = err?.message || 'DEBOUNCED_MIRROR_FAILED';
    }
    if (mirrorPendingRerun) {
      mirrorPendingRerun = false;
      scheduleImmediateMirror(options);
    }
  }, debounceMs);

  mirrorDebounceTimer.unref?.();
  return mirrorDebounceTimer;
}

async function pullAllRemoteChanges(candidateUrls, afterSeq, { supabaseKey, fetchImpl, maxPages = 500 }) {
  let cursor = Math.max(0, Number(afterSeq || 0));
  const collected = [];
  let latestSequences = {};
  let headSeq = cursor;
  let resetAttempted = false;

  for (let page = 0; page < maxPages; page += 1) {
    const res = await callRemoteRpc(
      candidateUrls,
      'rpc_sumi_sync_pull',
      { p_after_seq: cursor, p_limit: 500 },
      { supabaseKey, fetchImpl },
    );
    const payload = res.data || {};
    const remoteHead = Number(payload.headSeq ?? 0);

    // Important #6: Peer DB reinstalled / sequence reset -> reset afterSeq = 0 and re-pull
    const hasHeadSeq = payload.headSeq !== undefined && payload.headSeq !== null && Number.isFinite(Number(payload.headSeq));
    if (!resetAttempted && cursor > 0 && hasHeadSeq && remoteHead >= 0 && remoteHead < cursor) {
      cursor = 0;
      headSeq = 0;
      collected.length = 0;
      latestSequences = {};
      resetAttempted = true;
      continue;
    }

    const rawRows = Array.isArray(payload.rows) ? payload.rows : [];
    const rows = rawRows.filter((r) => {
      const seqNum = Number(r?.seq);
      return !Number.isFinite(seqNum) || seqNum > cursor;
    });
    latestSequences = payload.sequences && typeof payload.sequences === 'object'
      ? payload.sequences
      : latestSequences;
    headSeq = Math.max(headSeq, Number(payload.headSeq ?? payload.maxSeq ?? cursor));

    if (rows.length > 0) {
      collected.push(...rows);
      const nextCursor = Math.max(cursor, Number(payload.maxSeq ?? rows[rows.length - 1]?.seq ?? cursor));
      if (nextCursor <= cursor) break;
      cursor = nextCursor;
    }
    if (!payload.hasMore || rows.length === 0) break;
  }

  return { rows: collected, cursor, headSeq, sequences: latestSequences };
}

function parseUtcMicrosKey(rawTs) {
  const str = String(rawTs || '').trim();
  if (!str) return null;
  const ms = Date.parse(str);
  if (!Number.isFinite(ms)) return null;
  const fracMatch = str.match(/\.(\d+)/);
  const padded = fracMatch ? fracMatch[1].padEnd(6, '0').slice(0, 6) : '000000';
  const subMsMicros = Number(padded.slice(3, 6)) || 0;
  return { ms, subMsMicros };
}

function buildChangeVersionKey(row) {
  const pkKey = canonicalChangePkKey(row?.table_name, row?.pk_json);
  const op = String(row?.op || '').trim().toUpperCase();
  const originNode = String(row?.origin_node || '').trim().toLowerCase();
  const originSeq = row?.origin_seq ?? '';
  const rowKey = canonicalObjectKey(row?.row_json ?? null);
  return `${pkKey}::${op}::${originNode}::${originSeq}::${rowKey}`;
}

function sortAndTagRemoteRows(pulledByTarget) {
  const allRemoteRows = Object.values(pulledByTarget).flat();
  allRemoteRows.sort((a, b) => {
    const ka = parseUtcMicrosKey(a.created_at);
    const kb = parseUtcMicrosKey(b.created_at);
    if (ka && kb) {
      if (ka.ms !== kb.ms) return ka.ms - kb.ms;
      if (ka.subMsMicros !== kb.subMsMicros) return ka.subMsMicros - kb.subMsMicros;
    } else if (ka || kb) {
      return ka ? 1 : -1;
    } else {
      const ca = String(a.created_at || '');
      const cb = String(b.created_at || '');
      if (ca !== cb) return ca < cb ? -1 : 1;
    }
    const oa = String(a.origin_node || '').trim().toLowerCase();
    const ob = String(b.origin_node || '').trim().toLowerCase();
    if (oa !== ob) return oa < ob ? -1 : 1;
    const sa = Number(a.origin_seq ?? a.seq ?? 0);
    const sb = Number(b.origin_seq ?? b.seq ?? 0);
    if (sa !== sb) return sa - sb;
    return Number(a.seq ?? 0) - Number(b.seq ?? 0);
  });
  const winningTargetByPk = new Map();
  const holdingTargetsByVersion = new Map();
  allRemoteRows.forEach((row, idx) => {
    row._mergeOrder = idx;
    if (row._sourceTarget) {
      winningTargetByPk.set(canonicalChangePkKey(row.table_name, row.pk_json), row._sourceTarget);
      const vKey = buildChangeVersionKey(row);
      let set = holdingTargetsByVersion.get(vKey);
      if (!set) {
        set = new Set();
        holdingTargetsByVersion.set(vKey, set);
      }
      set.add(row._sourceTarget);
    }
    delete row._sourceTarget;
  });
  return { allRemoteRows, winningTargetByPk, holdingTargetsByVersion };
}

function resolveTufAdminUrl(explicitUrl) {
  if (explicitUrl === '') return '';
  return normalizeBaseUrl(
    explicitUrl ?? process.env.TUF_ADMIN_URL ?? process.env.TUF_BACKEND_URL ?? 'https://tuf.thodong.com',
  );
}

/**
 * Legacy startup / manual switch-back reconciliation:
 * 1) Enable local maintenanceSyncing + acquire SumiControlDO syncLock
 * 2) Pull deltas from both TUF and SUPA since last clean sync
 * 3) Sort chronologically, revert un-synced Legacy crash tail rows, replay atomically
 * 4) Release lock & restore activeWriter = 'legacy', notify TUF admin, pull final handoff tail, then unlock
 */
export async function runLegacyStartupCatchup({
  localPgUrl = resolveLocalPgUrl({ nodeRole: 'legacy' }),
  targets = null,
  tufAdminUrl = undefined,
  supabaseKey = String(process.env.SUPABASE_KEY || '').trim(),
  routerUrl = normalizeBaseUrl(process.env.ROUTER_URL || process.env.SUMI_ROUTER_URL || DEFAULT_ROUTER_URL),
  routerAdminSecret = String(process.env.ROUTER_ADMIN_SECRET || '').trim(),
  restoreWriter = true,
  allowIncompleteTufFallback = false,
  reason = 'startup-catchup',
  localStore = null,
  fetchImpl = globalThis.fetch,
  onMaintenanceMode = null,
} = {}) {
  if (catchupInFlight) {
    return { ok: false, busy: true, error: 'CATCHUP_IN_PROGRESS' };
  }
  if (!supabaseKey) {
    return { ok: false, skipped: true, error: 'MISSING_SUPABASE_KEY' };
  }

  const store = localStore || createLocalPgStore({ localPgUrl, nodeName: 'legacy' });
  if (!store) {
    return { ok: false, error: 'NO_LOCAL_PG_STORE' };
  }

  const resolvedTargets = resolveMirrorTargets({
    nodeRole: 'legacy',
    targetUrls: targets,
    nodeUrlMap: getDbNodeUrlMap(),
  });

  catchupInFlight = true;
  syncTelemetry.catchupInFlight = true;
  let advisoryHeld = false;
  let acquiredDoLock = false;
  let shouldUnlockMaintenanceOnExit = false;
  let remoteActiveWriter = 'legacy';
  let lockStageFailed = false;

  const releaseDoLockSafely = async (extraPayload = {}) => {
    if (!acquiredDoLock || !routerAdminSecret) return;
    acquiredDoLock = false;
    const rel = await postRouterDbMode(
      { action: 'releaseLock', owner: 'legacy', ...extraPayload },
      { routerUrl, routerAdminSecret, fetchImpl },
    ).catch(() => null);
    if (rel?.ok && rel.state) {
      await refreshDbControlState(true, { state: rel.state }).catch(() => null);
    }
  };

  try {
    if (typeof store.acquireAdvisoryLock === 'function') {
      advisoryHeld = await store.acquireAdvisoryLock();
      if (!advisoryHeld) {
        return {
          ok: false,
          busy: true,
          error: 'PG_ADVISORY_LOCK_BUSY',
          keepMaintenanceLocked: true,
        };
      }
    }

    if (typeof onMaintenanceMode === 'function') {
      await onMaintenanceMode(true);
    }

    // Fetch current DO state before modifying lock
    let controlState = getDbControlState();
    try {
      const stateRes = await fetchJsonWithTimeout(
        fetchImpl,
        `${normalizeBaseUrl(routerUrl)}/_router/db-state`,
        { method: 'GET', headers: { Accept: 'application/json' } },
        2500,
      );
      if (stateRes.ok && stateRes.data) {
        controlState = stateRes.data.state || stateRes.data;
      }
    } catch {
      // Proceed with cached controlState
    }
    remoteActiveWriter = String(controlState?.activeWriter || 'legacy').toLowerCase();

    if (routerAdminSecret) {
      const lockRes = await postRouterDbMode(
        { action: 'acquireLock', owner: 'legacy', reason: 'CATCHUP_IN_PROGRESS', ttlMs: 90_000 },
        { routerUrl, routerAdminSecret, fetchImpl },
      );
      if (lockRes?.status === 409) {
        return {
          ok: false,
          busy: true,
          error: lockRes.error || 'SYNC_LOCK_HELD',
          keepMaintenanceLocked: true,
        };
      }
      if (!lockRes?.ok) {
        lockStageFailed = true;
        throw new Error(lockRes?.error || `ACQUIRE_LOCK_FAILED_${lockRes?.status || 'UNKNOWN'}`);
      }
      acquiredDoLock = true;
      if (lockRes.state) controlState = lockRes.state;
    }

    const localStateRow = await store.readSyncState();
    const lastPushSeq = { ...(parseJsonField(localStateRow?.last_push_seq) || {}) };
    const localMeta = { ...(parseJsonField(localStateRow?.meta) || {}) };
    const prevRemoteCursors = { ...(localMeta.remote_cursors || {}) };
    const newRemoteCursors = { ...prevRemoteCursors };

    const targetErrors = {};
    const pulledByTarget = {};
    const remoteSequencesList = [];
    let reachableTargetCount = 0;

    for (const [targetName, candidateUrls] of Object.entries(resolvedTargets)) {
      const rawAfter = Number(prevRemoteCursors[targetName]);
      const afterSeq = Number.isFinite(rawAfter) && rawAfter >= 0 ? rawAfter : 0;
      try {
        const pulled = await pullAllRemoteChanges(candidateUrls, afterSeq, { supabaseKey, fetchImpl });
        reachableTargetCount += 1;
        pulledByTarget[targetName] = pulled.rows.map((r) => ({ ...r, _sourceTarget: targetName }));
        newRemoteCursors[targetName] = pulled.cursor;
        remoteSequencesList.push(pulled.sequences);
      } catch (err) {
        targetErrors[targetName] = err?.message || 'PULL_FAILED';
      }
    }

    // Critical 1 + Ledger Minor #18: Fail catch-up whenever remoteActiveWriter !== 'legacy'
    // and pulling from that authoritative writer failed or was not configured/pulled
    if (
      remoteActiveWriter !== 'legacy' &&
      (
        Object.prototype.hasOwnProperty.call(targetErrors, remoteActiveWriter) ||
        !Object.prototype.hasOwnProperty.call(pulledByTarget, remoteActiveWriter)
      )
    ) {
      throw new Error(
        `AUTHORITATIVE_WRITER_${remoteActiveWriter.toUpperCase()}_PULL_FAILED: ${targetErrors[remoteActiveWriter] || 'TARGET_NOT_CONFIGURED'}`,
      );
    }

    // Critical 1 defense-in-depth: if TUF is unreachable while SUPA was activeWriter,
    // verify SUPA already holds all TUF writes (tufMirroredToSupa >= tufWatermark)
    if (targetErrors.tuf && remoteActiveWriter === 'supa') {
      const tufWatermark = Number(controlState?.syncWatermarks?.tuf || 0);
      const tufMirrored = Number(controlState?.syncWatermarks?.tufMirroredToSupa || 0);
      const prevTufCursor = Number(prevRemoteCursors.tuf || 0);
      if (tufWatermark > prevTufCursor && tufMirrored < tufWatermark && !allowIncompleteTufFallback) {
        throw new Error('TUF_UNMIRRORED_TAIL_UNREACHABLE');
      }
    }

    // If no remote targets could be reached: safe to proceed ONLY if Legacy itself was already the activeWriter
    if (Object.keys(resolvedTargets).length > 0 && reachableTargetCount === 0) {
      if (remoteActiveWriter !== 'legacy') {
        throw new Error(`ALL_REMOTE_TARGETS_UNREACHABLE_DURING_${remoteActiveWriter.toUpperCase()}_TAKEOVER`);
      }
      const restoreAfterLockShift =
        String(controlState?.activeWriter || 'legacy').toLowerCase() !== 'legacy' &&
        String(controlState?.selectedMode || 'LEGACY').toUpperCase() === 'LEGACY';
      await releaseDoLockSafely(
        restoreAfterLockShift ? { nextActiveWriter: 'legacy', nextEffectiveSource: 'legacy' } : {},
      );
      shouldUnlockMaintenanceOnExit = true;
      return {
        ok: true,
        offlineFallback: true,
        reason,
        targetErrors,
      };
    }

    const { allRemoteRows, winningTargetByPk, holdingTargetsByVersion } = sortAndTagRemoteRows(pulledByTarget);

    const validPushSeqs = Object.values(lastPushSeq)
      .map((v) => Number(v))
      .filter((n) => Number.isFinite(n) && n >= 0);
    const lastCleanSyncedSeq = validPushSeqs.length > 0 ? Math.max(0, ...validPushSeqs) : 0;
    const legacyTailRows = [];
    let tailCursor = lastCleanSyncedSeq;
    let legacyHeadSeq = 0;
    for (let page = 0; page < 500; page += 1) {
      const pageRes = await store.pullLocalChanges(tailCursor, 500);
      legacyHeadSeq = Math.max(legacyHeadSeq, Number(pageRes?.headSeq || 0));
      const pageRows = Array.isArray(pageRes?.rows) ? pageRes.rows : [];
      if (pageRows.length === 0) break;
      legacyTailRows.push(...pageRows);
      const nextTailCursor = Math.max(
        tailCursor,
        Number(pageRes?.maxSeq ?? pageRows[pageRows.length - 1]?.seq ?? tailCursor),
      );
      if (!pageRes?.hasMore || nextTailCursor <= tailCursor) break;
      tailCursor = nextTailCursor;
    }
    const localHeadPull = await store.pullLocalChanges(0, 1);
    legacyHeadSeq = Math.max(legacyHeadSeq, Number(localHeadPull?.headSeq || 0));

    // Stale-replay guard: build latest local timestamp map for every PK touched by pulled remote rows
    // so historical TUF/SUPA log entries (e.g. from lagging remote_cursors) never overwrite newer Legacy data.
    const localLatestByPk = new Map();
    if (allRemoteRows.length > 0 && typeof store.getLatestLocalChangeTimes === 'function') {
      const dbLatest = await store.getLatestLocalChangeTimes(allRemoteRows).catch(() => new Map());
      if (dbLatest instanceof Map) {
        for (const [k, v] of dbLatest.entries()) localLatestByPk.set(k, v);
      }
    }
    for (const row of legacyTailRows) {
      if (!row || !row.created_at) continue;
      const pkKey = canonicalChangePkKey(row.table_name, row.pk_json);
      const prev = localLatestByPk.get(pkKey);
      const rowTs = parseUtcMicrosKey(row.created_at);
      const prevTs = parseUtcMicrosKey(prev?.maxCreatedAt);
      if (rowTs && (!prevTs || rowTs.ms >= prevTs.ms)) {
        localLatestByPk.set(pkKey, {
          maxSeq: Math.max(Number(prev?.maxSeq || 0), Number(row.seq || 0)),
          maxCreatedAt: row.created_at,
        });
      }
    }
    const { kept: freshRemoteRows, droppedStaleCount } = filterStaleRemoteChanges(
      allRemoteRows,
      localLatestByPk,
      { lastCleanSyncedSeq },
    );

    let applyResult = null;
    let revertedTailCount = 0;
    let appliedRemoteCount = 0;
    let preservedBacklogCount = 0;
    let appliedBulkSequences = {};

    const crossConvergePeers = async (changes, winningMap, holdingMap, sequences) => {
      if (reachableTargetCount <= 1 || changes.length === 0) return;
      for (const [targetName, candidateUrls] of Object.entries(resolvedTargets)) {
        if (targetErrors[targetName]) continue;
        const rawCross = changes.filter((c) => {
          const rowOrigin = String(c.origin_node || '').trim().toLowerCase();
          if (rowOrigin && rowOrigin === targetName) return false;
          if (winningMap.get(canonicalChangePkKey(c.table_name, c.pk_json)) === targetName) return false;
          const holders = holdingMap?.get(buildChangeVersionKey(c));
          if (holders && holders.has(targetName)) return false;
          return true;
        });
        if (rawCross.length > 0) {
          const crossChunks = chunkSyncChangesByByteBudget(rawCross, {
            maxItems: 25_000,
            maxBytes: 6 * 1024 * 1024,
          });
          for (let ci = 0; ci < crossChunks.length; ci += 1) {
            const isLast = ci === crossChunks.length - 1;
            await callRemoteRpc(
              candidateUrls,
              'rpc_sumi_sync_apply',
              {
                p_changes: reindexSyncChangesSeq(crossChunks[ci]),
                p_sequences: isLast ? sequences : {},
                p_revert_deletes: [],
              },
              { supabaseKey, fetchImpl },
            ).catch(() => null);
          }
        }
      }
    };

    const persistCatchupCursors = async (headSeqToBump) => {
      const latestStateRow = await store.readSyncState();
      const basePushSeq = { ...(parseJsonField(latestStateRow?.last_push_seq) || lastPushSeq) };
      const bumpedPushSeq = { ...basePushSeq };
      for (const targetName of new Set(['tuf', 'supa', ...Object.keys(resolvedTargets)])) {
        const prevVal = Number(bumpedPushSeq[targetName]);
        const safePrev = Number.isFinite(prevVal) && prevVal >= 0 ? prevVal : 0;
        bumpedPushSeq[targetName] = Math.max(safePrev, headSeqToBump);
      }
      await store.updateSyncState({
        last_push_seq: bumpedPushSeq,
        meta: {
          ...localMeta,
          remote_cursors: newRemoteCursors,
          last_catchup_at: new Date().toISOString(),
          last_catchup_reason: reason,
        },
      });
    };

    const remoteCursorsChanged = Object.keys(newRemoteCursors).some(
      (k) => newRemoteCursors[k] !== prevRemoteCursors[k],
    );

    if (freshRemoteRows.length === 0 && remoteActiveWriter === 'legacy') {
      if (remoteCursorsChanged) {
        await store.updateSyncState({
          meta: {
            ...localMeta,
            remote_cursors: newRemoteCursors,
            last_catchup_at: new Date().toISOString(),
            last_catchup_reason: reason,
          },
        });
      }
      // No failover occurred while Legacy was offline; push any pending unsent local tail forward!
      if (legacyTailRows.length > 0 && reachableTargetCount > 0) {
        const reachableOnlyTargets = Object.fromEntries(
          Object.entries(resolvedTargets).filter(([name]) => !targetErrors[name]),
        );
        await pushPendingToTargets({
          store,
          nodeRole: 'legacy',
          targets: reachableOnlyTargets,
          supabaseKey,
          fetchImpl,
          routerUrl,
          routerAdminSecret,
          updateRouterWatermarks: false,
        });
      }
    } else {
      const plan = planCrashTailRevertAndReplay({
        legacyTailChanges: legacyTailRows,
        remoteChanges: freshRemoteRows,
      });
      const mergedSequences = mergeMaxSequences([localHeadPull?.sequences, ...remoteSequencesList]);
      appliedBulkSequences = mergedSequences;
      revertedTailCount = plan.revertLocalTailPks.length;
      appliedRemoteCount = plan.applyRemoteChanges.length;
      preservedBacklogCount = plan.preservedBacklogChanges.length;

      if (revertedTailCount > 0 || appliedRemoteCount > 0 || Object.keys(mergedSequences).length > 0) {
        const localChunks = chunkSyncChangesByByteBudget(plan.applyRemoteChanges, {
          maxItems: 25_000,
          maxBytes: 6 * 1024 * 1024,
        });
        if (localChunks.length === 0) {
          applyResult = await store.applyLocalSync({
            changes: [],
            sequences: mergedSequences,
            revertDeletes: plan.revertLocalTailPks,
          });
        } else {
          for (let ci = 0; ci < localChunks.length; ci += 1) {
            const isFirst = ci === 0;
            const isLast = ci === localChunks.length - 1;
            applyResult = await store.applyLocalSync({
              changes: reindexSyncChangesSeq(localChunks[ci]),
              sequences: isLast ? mergedSequences : {},
              revertDeletes: isFirst ? plan.revertLocalTailPks : [],
            });
          }
        }
      }

      // Cross-converge reachable targets (e.g. SUPA-only rows -> TUF and TUF-only rows -> SUPA)
      await crossConvergePeers(plan.applyRemoteChanges, winningTargetByPk, holdingTargetsByVersion, mergedSequences);

      // Forward-replicate preserved non-colliding Legacy backlog changes to all reachable peers
      if (plan.preservedBacklogChanges.length > 0 && reachableTargetCount > 0) {
        const backlogChunks = chunkSyncChangesByByteBudget(plan.preservedBacklogChanges, {
          maxItems: 500,
          maxBytes: 6 * 1024 * 1024,
        });
        for (const [targetName, candidateUrls] of Object.entries(resolvedTargets)) {
          if (targetErrors[targetName]) continue;
          for (let bi = 0; bi < backlogChunks.length; bi += 1) {
            const isLast = bi === backlogChunks.length - 1;
            await callRemoteRpc(
              candidateUrls,
              'rpc_sumi_sync_apply',
              {
                p_changes: reindexSyncChangesSeq(backlogChunks[bi]),
                p_sequences: isLast ? mergedSequences : {},
                p_revert_deletes: [],
              },
              { supabaseKey, fetchImpl },
            ).catch(() => null);
          }
        }
      }

      // Critical 2: Mark superseded crash-tail local seqs across ALL targets (even errored ones)
      // so reverted crash-tail logs never replay forward when an offline peer recovers.
      await persistCatchupCursors(legacyHeadSeq);
    }

    const buildWatermarks = () => {
      const wm = { legacy: legacyHeadSeq };
      if (Number.isFinite(Number(newRemoteCursors.tuf))) wm.tuf = Number(newRemoteCursors.tuf);
      if (Number.isFinite(Number(newRemoteCursors.supa))) wm.supa = Number(newRemoteCursors.supa);
      return wm;
    };

    let syncWatermarks = buildWatermarks();
    const shouldRestore = Boolean(
      restoreWriter && String(controlState?.selectedMode || 'LEGACY').toUpperCase() === 'LEGACY',
    );

    // Important 3: Fail catch-up if releaseLock fails when routerAdminSecret is configured
    let releasedOk = !routerAdminSecret;
    let releasedState = controlState;
    if (acquiredDoLock && routerAdminSecret) {
      const releaseRes = await postRouterDbMode(
        {
          action: 'releaseLock',
          owner: 'legacy',
          ...(shouldRestore ? { nextActiveWriter: 'legacy', nextEffectiveSource: 'legacy' } : {}),
          syncWatermarks,
        },
        { routerUrl, routerAdminSecret, fetchImpl },
      );
      if (!releaseRes?.ok) {
        lockStageFailed = true;
        throw new Error(releaseRes?.error || `RELEASE_LOCK_FAILED_${releaseRes?.status || 'UNKNOWN'}`);
      }
      releasedOk = true;
      acquiredDoLock = false;
      if (releaseRes.state) {
        releasedState = releaseRes.state;
        await refreshDbControlState(true, { state: releaseRes.state });
      }
    }

    // Important #1: Close handoff tail window BEFORE unlocking maintenance on Legacy:
    // notify TUF admin synchronously (best-effort) so TUF fences immediately, then execute 1 quick tail pull.
    if (shouldRestore && releasedOk && reachableTargetCount > 0) {
      const resolvedTufAdminUrl = resolveTufAdminUrl(tufAdminUrl);
      if (resolvedTufAdminUrl && !targetErrors.tuf) {
        const notifyHeaders = { 'Content-Type': 'application/json' };
        if (routerAdminSecret) notifyHeaders.Authorization = `Bearer ${routerAdminSecret}`;
        if (process.env.BACKEND_API_KEY) notifyHeaders['x-api-key'] = process.env.BACKEND_API_KEY;
        const derivedSyncKey = process.env.SYNC_API_KEY
          || (supabaseKey ? crypto.createHash('sha256').update(`sumi-sync:${supabaseKey}`).digest('hex') : '');
        if (derivedSyncKey) notifyHeaders['x-sync-key'] = derivedSyncKey;

        await fetchJsonWithTimeout(
          fetchImpl,
          `${resolvedTufAdminUrl}/api/admin/db-state-refresh`,
          {
            method: 'POST',
            headers: notifyHeaders,
            body: JSON.stringify({ source: 'legacy-catchup-handoff', state: releasedState }),
          },
          1500,
        ).catch(() => null);
      }

      const tailPulledByTarget = {};
      const tailSequencesList = [];
      let tailCursorsChanged = false;
      for (const [targetName, candidateUrls] of Object.entries(resolvedTargets)) {
        if (targetErrors[targetName]) continue;
        const tailAfterSeq = Number(newRemoteCursors[targetName] || 0);
        try {
          const tailPulled = await pullAllRemoteChanges(candidateUrls, tailAfterSeq, {
            supabaseKey,
            fetchImpl,
            maxPages: 10,
          });
          tailPulledByTarget[targetName] = tailPulled.rows.map((r) => ({ ...r, _sourceTarget: targetName }));
          if (tailPulled.cursor !== tailAfterSeq) {
            newRemoteCursors[targetName] = tailPulled.cursor;
            tailCursorsChanged = true;
          }
          tailSequencesList.push(tailPulled.sequences);
        } catch (err) {
          targetErrors[targetName] = err?.message || 'TAIL_PULL_FAILED';
        }
      }

      const { allRemoteRows: tailRemoteRows, winningTargetByPk: tailWinningTargetByPk, holdingTargetsByVersion: tailHoldingMap } =
        sortAndTagRemoteRows(tailPulledByTarget);
      const tailApplyChanges = deduplicateSyncChanges(tailRemoteRows);
      const tailMergedSequences = mergeMaxSequences(tailSequencesList);
      const hasNewerTailSequences = Object.entries(tailMergedSequences).some(
        ([k, val]) => Number(val) > Number(appliedBulkSequences[k] || 0),
      );

      if (tailApplyChanges.length > 0 || hasNewerTailSequences) {
        const tailChunks = chunkSyncChangesByByteBudget(tailApplyChanges, {
          maxItems: 25_000,
          maxBytes: 6 * 1024 * 1024,
        });
        if (tailChunks.length === 0) {
          applyResult = await store.applyLocalSync({
            changes: [],
            sequences: tailMergedSequences,
            revertDeletes: [],
          });
        } else {
          for (let ci = 0; ci < tailChunks.length; ci += 1) {
            const isLast = ci === tailChunks.length - 1;
            applyResult = await store.applyLocalSync({
              changes: reindexSyncChangesSeq(tailChunks[ci]),
              sequences: isLast ? tailMergedSequences : {},
              revertDeletes: [],
            });
          }
        }
        appliedRemoteCount += tailApplyChanges.length;
        await crossConvergePeers(tailApplyChanges, tailWinningTargetByPk, tailHoldingMap, tailMergedSequences);

        if (typeof store.pullLocalChanges === 'function') {
          const postTailHead = await store.pullLocalChanges(0, 1);
          legacyHeadSeq = Math.max(legacyHeadSeq, Number(postTailHead.headSeq || 0));
        }
        await persistCatchupCursors(legacyHeadSeq);
        syncWatermarks = buildWatermarks();
        if (routerAdminSecret) {
          await postRouterDbMode(
            { action: 'updateWatermarks', syncWatermarks },
            { routerUrl, routerAdminSecret, fetchImpl },
          ).catch(() => null);
        }
      } else if (tailCursorsChanged) {
        await persistCatchupCursors(legacyHeadSeq);
        syncWatermarks = buildWatermarks();
      }
    }

    const finalPushSeq = { ...(parseJsonField((await store.readSyncState())?.last_push_seq) || {}) };

    shouldUnlockMaintenanceOnExit = true;
    const summary = {
      ok: true,
      reason,
      restoredWriter: Boolean(shouldRestore && releasedOk),
      revertedTailCount,
      appliedRemoteCount,
      droppedStaleCount,
      preservedBacklogCount,
      legacyHeadSeq,
      remoteCursors: newRemoteCursors,
      lastPushSeq: finalPushSeq,
      targetErrors,
      applyResult,
    };
    syncTelemetry.lastCatchupAt = new Date().toISOString();
    syncTelemetry.lastError = null;
    syncTelemetry.lastResult = summary;
    return summary;
  } catch (err) {
    syncTelemetry.lastError = err?.message || 'CATCHUP_FAILED';
    await releaseDoLockSafely();
    return {
      ok: false,
      reason,
      restoredWriter: false,
      error: syncTelemetry.lastError,
      keepMaintenanceLocked: lockStageFailed || remoteActiveWriter !== 'legacy',
    };
  } finally {
    await releaseDoLockSafely();
    if (advisoryHeld && typeof store.releaseAdvisoryLock === 'function') {
      await store.releaseAdvisoryLock().catch(() => null);
    }
    if (shouldUnlockMaintenanceOnExit && typeof onMaintenanceMode === 'function') {
      await onMaintenanceMode(false).catch(() => null);
    }
    if (!localStore && typeof store.close === 'function') {
      await store.close().catch(() => null);
    }
    catchupInFlight = false;
    syncTelemetry.catchupInFlight = false;
  }
}

/**
 * Prunes sumi_sync_log rows older than maxAgeDays (7d) or exceeding maxRows (50,000),
 * strictly capped below the lowest synced target seq across ALL expected targets.
 */
export async function pruneOldSyncLogs({
  localStore = null,
  localPgUrl = resolveLocalPgUrl(),
  nodeRole = resolveNodeRole(),
  maxAgeDays = DEFAULT_MAX_LOG_AGE_DAYS,
  maxRows = DEFAULT_MAX_LOG_ROWS,
} = {}) {
  if (nodeRole === 'render') {
    return { ok: true, skipped: true, reason: 'RENDER_HAS_NO_LOCAL_DB', deletedCount: 0 };
  }
  const store = localStore || createLocalPgStore({ localPgUrl, nodeName: nodeRole });
  if (!store || typeof store.pruneSyncLog !== 'function') {
    return { ok: false, skipped: true, reason: 'NO_LOCAL_PG_STORE', deletedCount: 0 };
  }

  try {
    const stateRow = await store.readSyncState();
    const lastPush = parseJsonField(stateRow?.last_push_seq) || {};
    const expectedTargets = nodeRole === 'legacy' ? ['tuf', 'supa'] : ['supa'];
    // Important 1: Treat missing / non-finite target watermarks as 0 so un-synced targets block pruning
    const syncedSeqs = expectedTargets.map((t) => {
      const n = Number(lastPush[t]);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    });

    const safeCutoffSeq = syncedSeqs.length > 0 ? Math.min(...syncedSeqs) : 0;
    if (safeCutoffSeq <= 0) {
      return { ok: true, deletedCount: 0, safeCutoffSeq: 0 };
    }

    const pruned = await store.pruneSyncLog({ safeCutoffSeq, maxAgeDays, maxRows });
    syncTelemetry.lastPruneAt = new Date().toISOString();
    return { ok: true, safeCutoffSeq, deletedCount: Number(pruned?.deletedCount || 0) };
  } catch (err) {
    return { ok: false, error: err?.message || 'PRUNE_FAILED', deletedCount: 0 };
  } finally {
    if (!localStore && typeof store.close === 'function') {
      await store.close().catch(() => null);
    }
  }
}

export function startDbSyncLoops({
  intervalMs = DEFAULT_SWEEP_INTERVAL_MS,
  nodeRole = resolveNodeRole(),
} = {}) {
  if (
    sweepIntervalTimer ||
    nodeRole === 'render' ||
    process.env.VERCEL ||
    process.env.DISABLE_BG_SYNC === '1' ||
    process.env.NODE_ENV === 'test'
  ) {
    return sweepIntervalTimer;
  }

  sweepIntervalTimer = setInterval(() => {
    runInstantOrPeriodicSync({ nodeRole, pruneIfDue: true }).catch(() => null);
  }, intervalMs);
  sweepIntervalTimer.unref?.();
  return sweepIntervalTimer;
}

export function stopDbSyncLoops() {
  if (mirrorDebounceTimer) {
    clearTimeout(mirrorDebounceTimer);
    mirrorDebounceTimer = null;
  }
  if (sweepIntervalTimer) {
    clearInterval(sweepIntervalTimer);
    sweepIntervalTimer = null;
  }
  mirrorPendingRerun = false;

  for (const [key, pool] of poolByConnectionString.entries()) {
    poolByConnectionString.delete(key);
    pool.end().catch(() => null);
  }
}

export function getDbSyncStatus() {
  return { ...syncTelemetry };
}
