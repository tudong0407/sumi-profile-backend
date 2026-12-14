/**
 * src/services/realm/realmSyncService.js
 * Strict LAN-only (LEGACY <-> TUF) replication service for isolated schema `realm.*`.
 * - Zero writes or deltas ever sent to Cloud SUPA.
 * - Retains `realm.realm_sync_log` for 6 hours (`REALM_CONSTANTS.SYNC_RETENTION_HOURS`).
 * - Falls back to atomic full-schema snapshot catch-up whenever peer gap > 6h.
 */

import { REALM_CONSTANTS } from '../../data/v28RealmCatalog.js';
import { normalizeBaseUrl, resolveNodeRole } from '../../config/supabase.js';
import {
  assertNeverSupaTarget,
  getRealmPgPool,
  withRealmTransaction,
} from './realmDbService.js';

export const REALM_SYNC_TABLE_NAMES = Object.freeze([
  'seasons',
  'players',
  'citadels',
  'citadel_tiles',
  'army_units',
  'marches',
  'pet_deployments',
  'resource_nodes',
  'trade_listings',
  'trade_contracts',
  'labyrinths',
  'dm_outbox',
  'economy_ledger',
]);

const REALM_SYNC_TABLE_NAME_SET = new Set(REALM_SYNC_TABLE_NAMES);

function assertRealmSyncNodeRole(role) {
  const normalized = String(role || '').trim().toLowerCase();
  assertNeverSupaTarget(normalized);
  if (normalized !== 'legacy' && normalized !== 'tuf') {
    throw new Error(
      `REALM_SYNC_UNSUPPORTED_ROLE: '${normalized || 'empty'}' is not permitted (expected legacy or tuf)`,
    );
  }
  return normalized;
}

export function resolveLanPeerUrl({ peerUrl = null, peerClient = null, roleOverride = null, env = process.env } = {}) {
  const localRole = assertRealmSyncNodeRole(roleOverride || resolveNodeRole(env) || 'legacy');
  const explicit = String(peerUrl || peerClient?.baseUrl || peerClient?.url || '').trim();
  if (explicit) {
    assertNeverSupaTarget(explicit);
    return normalizeBaseUrl(explicit);
  }
  const envPeer = localRole === 'legacy'
    ? (env.REALM_PEER_URL || env.TUF_LAN_URL || env.TUF_ADMIN_URL || '')
    : (env.REALM_PEER_URL || env.LEGACY_LAN_URL || env.LEGACY_ADMIN_URL || '');
  const clean = normalizeBaseUrl(envPeer);
  if (clean) assertNeverSupaTarget(clean);
  return clean;
}

function normalizeSnapshotTables(rawSnapshot) {
  if (!rawSnapshot || typeof rawSnapshot !== 'object' || Array.isArray(rawSnapshot)) {
    throw new Error('MISSING_REALM_SNAPSHOT_PAYLOAD: peer returned missing or non-object snapshot');
  }
  const entries = Object.entries(rawSnapshot);
  if (entries.length === 0) {
    throw new Error('MISSING_REALM_SNAPSHOT_PAYLOAD: peer returned empty snapshot');
  }
  const out = {};
  for (const [k, v] of entries) {
    const trimmed = String(k || '').trim();
    const cleanName = trimmed.replace(/^realm\./i, '');
    if (!cleanName || !REALM_SYNC_TABLE_NAME_SET.has(cleanName)) {
      throw new Error(
        `INVALID_REALM_SNAPSHOT_PAYLOAD: unknown non-realm table '${trimmed || '<empty>'}'`,
      );
    }
    if (!Array.isArray(v)) {
      throw new Error(
        `INVALID_REALM_SNAPSHOT_PAYLOAD: table '${cleanName}' must map to an array of rows`,
      );
    }
    out[cleanName] = v;
  }
  return out;
}

/**
 * Deletes rows older than 6 hours from `realm.realm_sync_log`.
 */
export async function pruneRealmSyncLog6h(
  pool,
  nowMs = Date.now(),
  { safeCutoffSeq = null, roleOverride = null, env = process.env } = {},
) {
  if (pool === null || (pool !== undefined && typeof pool?.query !== 'function')) {
    throw new Error('INVALID_REALM_POOL: pruneRealmSyncLog6h requires a valid PostgreSQL pool');
  }
  if (pool === undefined) {
    assertRealmSyncNodeRole(roleOverride || resolveNodeRole(env) || 'legacy');
  }
  const targetPool = pool || getRealmPgPool(roleOverride, { env });
  const retentionHours = REALM_CONSTANTS.SYNC_RETENTION_HOURS;
  const effectiveNowMs = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const cutoffIso = new Date(effectiveNowMs - retentionHours * 3600 * 1000).toISOString();

  let res;
  if (safeCutoffSeq !== null && safeCutoffSeq !== undefined && Number.isFinite(Number(safeCutoffSeq))) {
    res = await targetPool.query(
      `DELETE FROM realm.realm_sync_log
       WHERE created_at < $1::timestamptz
         AND seq <= $2::bigint;`,
      [cutoffIso, Math.max(0, Math.floor(Number(safeCutoffSeq)))],
    );
  } else {
    res = await targetPool.query(
      `DELETE FROM realm.realm_sync_log
       WHERE created_at < $1::timestamptz;`,
      [cutoffIso],
    );
  }

  return {
    ok: true,
    deletedCount: Number(res?.rowCount || 0),
    retentionHours,
    cutoffIso,
  };
}

function parseFiniteSeq(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

async function resolveLocalPeerCursor(pool) {
  const localRes = await pool.query(
    `SELECT
       COALESCE(MAX(seq), 0)::bigint AS max_seq,
       (SELECT last_applied_seq FROM realm.realm_sync_state WHERE id = 'default' LIMIT 1)::bigint AS state_seq
     FROM realm.realm_sync_log;`,
  );
  const row = localRes?.rows?.[0] || {};
  const stateSeq = parseFiniteSeq(row.state_seq);
  const maxSeq = parseFiniteSeq(row.max_seq);
  // Use peer-tracked last_applied_seq whenever available; fall back to max_seq only for minimal mocks
  return Math.max(0, stateSeq !== null ? stateSeq : (maxSeq ?? 0));
}

function shouldTriggerSnapshot(peerResp, cursor) {
  if (!peerResp || typeof peerResp !== 'object') return false;
  const minAvailable = parseFiniteSeq(peerResp.minAvailableSeq);
  const latestSeq = parseFiniteSeq(peerResp.latestSeq ?? peerResp.headSeq);
  const deltas = Array.isArray(peerResp.deltas) ? peerResp.deltas : [];
  const noDeltasAvailable = deltas.length === 0 && !peerResp.hasMore;
  const prunedEmptyWhileBehind =
    latestSeq !== null &&
    cursor < latestSeq &&
    noDeltasAvailable &&
    (minAvailable === null || minAvailable >= cursor + 1);
  return (
    peerResp.mode === 'snapshot' ||
    (minAvailable !== null && minAvailable > cursor + 1) ||
    (latestSeq !== null && latestSeq < cursor) ||
    prunedEmptyWhileBehind
  );
}

async function applyRealmSnapshotCatchup(pool, peerResp, localSeq, nodeName, opts = {}) {
  let rawSource = peerResp.snapshot;
  const isEmptyObj =
    !rawSource ||
    typeof rawSource !== 'object' ||
    Array.isArray(rawSource) ||
    Object.keys(rawSource).length === 0;
  if (isEmptyObj && typeof opts.snapshotFetcher === 'function') {
    rawSource = await opts.snapshotFetcher();
  }

  let fetcherLatestSeq = null;
  let rawTableMap = rawSource;
  if (
    rawSource &&
    typeof rawSource === 'object' &&
    !Array.isArray(rawSource) &&
    Object.prototype.hasOwnProperty.call(rawSource, 'snapshot')
  ) {
    if (rawSource.ok === false || rawSource.error) {
      throw new Error(
        `INVALID_REALM_SNAPSHOT_PAYLOAD: ${String(rawSource.error || 'snapshot envelope failed')}`,
      );
    }
    fetcherLatestSeq = parseFiniteSeq(
      rawSource.latestSeq ?? rawSource.snapshotCutoff ?? rawSource.headSeq,
    );
    rawTableMap = rawSource.snapshot;
  }

  const normalizedSnapshot = normalizeSnapshotTables(rawTableMap);
  const appliedTables = Object.keys(normalizedSnapshot);

  const peerLatestSeq = parseFiniteSeq(
    peerResp.latestSeq ?? peerResp.headSeq ?? peerResp.snapshotCutoff,
  );
  const effectiveLatestSeq = fetcherLatestSeq !== null ? fetcherLatestSeq : peerLatestSeq;
  const targetSeq = effectiveLatestSeq !== null ? Math.max(0, effectiveLatestSeq) : localSeq;
  const snapshotAt = new Date().toISOString();

  await withRealmTransaction(
    async (tx) => {
      await tx.query("SELECT set_config('realm.sync_applying', '1', true);");
      await tx.query(
        'SELECT realm.rpc_realm_apply_snapshot($1::jsonb, $2::bigint) AS result;',
        [JSON.stringify(normalizedSnapshot), targetSeq],
      );
      await tx.query(
        `INSERT INTO realm.realm_sync_state (id, node_name, last_applied_seq, last_synced_at, meta)
         VALUES ('default', $1, $2::bigint, now(), jsonb_build_object('snapshot_cutoff', $2::bigint, 'last_snapshot_at', $3::text))
         ON CONFLICT (id) DO UPDATE SET
           last_applied_seq = EXCLUDED.last_applied_seq,
           last_synced_at = now(),
           meta = COALESCE(realm.realm_sync_state.meta, '{}'::jsonb) || jsonb_build_object('snapshot_cutoff', $2::bigint, 'last_snapshot_at', $3::text);`,
        [nodeName, targetSeq, snapshotAt],
      );
    },
    { pool },
  );

  return {
    ok: true,
    usedSnapshot: true,
    appliedSeq: targetSeq,
    appliedTables,
  };
}

/**
 * Reconciles `realm.*` against the LAN peer:
 * - Applies atomic full-schema snapshot when `peerResp.mode === 'snapshot'`,
 *   `peerResp.minAvailableSeq > localSeq + 1` (e.g. >6h offline), or `latestSeq < localSeq` (peer DB reset).
 * - Otherwise paginates and replays incremental deltas atomically inside a transaction.
 */
export async function catchupRealmPeerOrSnapshot(pool, peerFetcher, opts = {}) {
  if (typeof peerFetcher !== 'function') {
    throw new Error('catchupRealmPeerOrSnapshot requires a peerFetcher(localSeq) function');
  }
  if (opts.peerUrl) {
    assertNeverSupaTarget(opts.peerUrl);
  }
  const env = opts.env || process.env;
  const enforcedRole = assertRealmSyncNodeRole(opts.roleOverride || resolveNodeRole(env) || 'legacy');

  const targetPool = pool || getRealmPgPool(opts.roleOverride, opts);
  const nodeName = String(opts.nodeName || enforcedRole)
    .trim()
    .toLowerCase();
  assertNeverSupaTarget(nodeName);
  if (nodeName === 'render') {
    throw new Error("REALM_SYNC_UNSUPPORTED_ROLE: nodeName 'render' is not permitted");
  }

  const localSeq = await resolveLocalPeerCursor(targetPool);
  const firstResp = await peerFetcher(localSeq);
  if (!firstResp || typeof firstResp !== 'object') {
    return {
      ok: false,
      usedSnapshot: false,
      appliedSeq: localSeq,
      appliedCount: 0,
      reason: 'EMPTY_PEER_RESPONSE',
    };
  }

  if (shouldTriggerSnapshot(firstResp, localSeq)) {
    return applyRealmSnapshotCatchup(targetPool, firstResp, localSeq, nodeName, opts);
  }

  const maxPages = Math.max(1, Math.floor(Number(opts.maxPages ?? 100) || 100));
  const deltaBatches = [];
  let totalApplied = 0;
  let cursor = localSeq;
  let finalTargetSeq = localSeq;
  let hasMore = false;

  for (let page = 0; page < maxPages; page += 1) {
    const pageResp = page === 0 ? firstResp : await peerFetcher(cursor);
    if (!pageResp || typeof pageResp !== 'object') {
      throw new Error(`REALM_DELTA_PAGINATION_EMPTY_PAGE: peer returned invalid response at cursor ${cursor}`);
    }
    if (page > 0 && shouldTriggerSnapshot(pageResp, cursor)) {
      return applyRealmSnapshotCatchup(targetPool, pageResp, cursor, nodeName, opts);
    }

    const deltas = Array.isArray(pageResp.deltas)
      ? pageResp.deltas
      : (Array.isArray(pageResp.rows) ? pageResp.rows : []);
    const maxDeltaSeq = deltas.reduce((acc, d) => Math.max(acc, Number(d?.seq || 0)), 0);
    const explicitMaxSeq = parseFiniteSeq(pageResp.maxSeq);
    const pageLatestSeq = parseFiniteSeq(pageResp.latestSeq ?? pageResp.headSeq);
    const pageHasMore = pageResp.hasMore === true;
    const pageSeq = explicitMaxSeq !== null ? explicitMaxSeq : (deltas.length > 0 ? maxDeltaSeq : cursor);

    if (pageHasMore) {
      if (pageSeq <= cursor) {
        throw new Error(`REALM_DELTA_PAGINATION_STALLED: cursor remained at ${cursor}`);
      }
      if (deltas.length > 0) {
        deltaBatches.push(deltas);
        totalApplied += deltas.length;
      }
      cursor = pageSeq;
      finalTargetSeq = cursor;
      hasMore = true;
      continue;
    }

    if (deltas.length > 0) {
      deltaBatches.push(deltas);
      totalApplied += deltas.length;
    }
    finalTargetSeq = pageLatestSeq !== null
      ? Math.max(cursor, pageSeq, pageLatestSeq)
      : Math.max(cursor, pageSeq);
    hasMore = false;
    break;
  }

  await withRealmTransaction(
    async (tx) => {
      for (const batch of deltaBatches) {
        await tx.query(
          'SELECT realm.rpc_realm_sync_apply($1::jsonb, false, $2::text) AS result;',
          [JSON.stringify(batch), String(opts.originNode || 'peer')],
        );
      }
      await tx.query(
        `INSERT INTO realm.realm_sync_state (id, node_name, last_applied_seq, last_synced_at)
         VALUES ('default', $1, $2::bigint, now())
         ON CONFLICT (id) DO UPDATE SET
           last_applied_seq = GREATEST(realm.realm_sync_state.last_applied_seq, EXCLUDED.last_applied_seq),
           last_synced_at = now();`,
        [nodeName, finalTargetSeq],
      );
    },
    { pool: targetPool },
  );

  return {
    ok: true,
    usedSnapshot: false,
    appliedSeq: finalTargetSeq,
    appliedCount: totalApplied,
    ...(hasMore ? { hasMore: true } : {}),
  };
}

/**
 * Pushes un-mirrored deltas in `realm.realm_sync_log` to the LAN peer `/api/realm/sync/deltas`.
 * Rejects any `supa` or `supabase.co` peer URL via `assertNeverSupaTarget`.
 */
export async function mirrorRealmDeltaToPeer({
  pool = null,
  roleOverride = null,
  peerClient = null,
  peerUrl = null,
  syncKey = '',
  fetchImpl = globalThis.fetch,
  batchSize = 500,
  timeoutMs = 5000,
  env = process.env,
} = {}) {
  const localRole = assertRealmSyncNodeRole(roleOverride || resolveNodeRole(env) || 'legacy');
  const resolvedPeerUrl = resolveLanPeerUrl({ peerUrl, peerClient, roleOverride: localRole, env });
  if (!peerClient && !resolvedPeerUrl) {
    return {
      ok: false,
      skipped: true,
      reason: 'MISSING_LAN_PEER_URL',
      pushedCount: 0,
    };
  }

  const targetPool = pool || getRealmPgPool(localRole, { env });
  const stateRes = await targetPool.query(
    `SELECT node_name, COALESCE(last_peer_push_seq, 0)::bigint AS last_peer_push_seq
     FROM realm.realm_sync_state
     WHERE id = 'default'
     LIMIT 1;`,
  );
  const stateRow = stateRes?.rows?.[0] || {};
  const cursor = Math.max(0, Number(stateRow.last_peer_push_seq || 0));
  const originNode = String(stateRow.node_name || localRole)
    .trim()
    .toLowerCase();
  assertNeverSupaTarget(originNode);
  if (originNode === 'render') {
    throw new Error("REALM_SYNC_UNSUPPORTED_ROLE: origin_node 'render' is not permitted");
  }

  const logRes = await targetPool.query(
    `SELECT seq, table_name, op, pk_json, row_json, origin_node, origin_seq, created_at
     FROM realm.realm_sync_log
     WHERE seq > $1::bigint
     ORDER BY seq ASC
     LIMIT $2::integer;`,
    [cursor, Math.max(1, Math.min(5000, Math.floor(Number(batchSize) || 500)))],
  );
  const rows = Array.isArray(logRes?.rows) ? logRes.rows : [];
  if (rows.length === 0) {
    return { ok: true, pushedCount: 0, latestSeq: cursor };
  }

  const latestSeq = rows.reduce((acc, r) => Math.max(acc, Number(r?.seq || 0)), cursor);
  const payload = { originNode, deltas: rows, latestSeq };
  const headers = {
    'Content-Type': 'application/json',
    ...(syncKey ? { 'x-sync-key': String(syncKey) } : {}),
  };

  if (typeof peerClient === 'function') {
    const res = await peerClient({
      url: resolvedPeerUrl ? `${resolvedPeerUrl}/api/realm/sync/deltas` : '/api/realm/sync/deltas',
      payload,
      headers,
    });
    if (res && res.ok === false) {
      throw new Error(
        `REALM_PEER_MIRROR_REJECTED: ${String(res.error || res.status || 'peerClient returned ok=false')}`,
      );
    }
  } else if (typeof peerClient?.postDeltas === 'function') {
    const res = await peerClient.postDeltas(payload, headers);
    if (res && res.ok === false) {
      throw new Error(
        `REALM_PEER_MIRROR_REJECTED: ${String(res.error || res.status || 'postDeltas returned ok=false')}`,
      );
    }
  } else {
    const httpFetch = peerClient?.fetch || fetchImpl;
    const effectiveTimeoutMs =
      Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0 ? Number(timeoutMs) : 5000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), effectiveTimeoutMs);
    let resp;
    try {
      resp = await httpFetch(`${resolvedPeerUrl}/api/realm/sync/deltas`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!resp || !resp.ok) {
      const status = resp?.status ?? 0;
      throw new Error(`REALM_PEER_MIRROR_HTTP_${status}`);
    }
  }

  await targetPool.query(
    `UPDATE realm.realm_sync_state
     SET last_peer_push_seq = GREATEST(COALESCE(last_peer_push_seq, 0), $1::bigint),
         last_synced_at = now()
     WHERE id = 'default';`,
    [latestSeq],
  );

  return {
    ok: true,
    pushedCount: rows.length,
    latestSeq,
  };
}
