/**
 * src/services/realm/realmDbService.js
 * Isolated PostgreSQL pool & transaction manager for schema `realm.*`.
 * Strictly enforces LEGACY <-> TUF isolation: NEVER connects or writes to SUPA.
 */

import pg from 'pg';
import { getDbNodeUrlMap, resolveNodeRole } from '../../config/supabase.js';

const { Pool } = pg;

const realmPoolCache = new Map();

function resolveSslOption(connStr) {
  if (/sslmode=disable/i.test(connStr)) return false;
  if (/127\.0\.0\.1|localhost|192\.168\.|10\.\d+\.|172\.(1[6-9]|2\d|3[01])\./i.test(connStr)) {
    return false;
  }
  return false;
}

/**
 * Hard guard ensuring schema `realm.*` never targets Supabase Cloud or `'supa'` / `'all'`.
 * Throws Error with code `SUPA_FORBIDDEN_FOR_REALM`.
 */
export function assertNeverSupaTarget(targetRoleOrUrl) {
  const raw = String(targetRoleOrUrl ?? '').trim();
  if (!raw) return;
  const norm = raw.toLowerCase();
  if (
    norm === 'supa' ||
    norm === 'all' ||
    /supabase\.(co|com)/i.test(norm) ||
    /supa/i.test(norm)
  ) {
    throw new Error(`SUPA_FORBIDDEN_FOR_REALM: target '${raw}' is forbidden for isolated realm.* schema`);
  }
}

/**
 * Resolves a PostgreSQL connection string for `'legacy'` or `'tuf'` only.
 */
export function resolveRealmPgUrl(roleOverride = null, { env = process.env, pgUrl = null } = {}) {
  if (roleOverride !== null && roleOverride !== undefined) {
    assertNeverSupaTarget(roleOverride);
  }
  const role = String(roleOverride || resolveNodeRole(env) || 'legacy').trim().toLowerCase();
  assertNeverSupaTarget(role);

  if (role !== 'legacy' && role !== 'tuf') {
    throw new Error(`REALM_PG_UNSUPPORTED_ROLE: '${role}' (expected 'legacy' or 'tuf')`);
  }

  if (pgUrl) {
    const cleanExplicit = String(pgUrl).trim();
    assertNeverSupaTarget(cleanExplicit);
    return { role, connectionString: cleanExplicit };
  }

  const clean = (v) => String(v || '').trim();
  const isPgConn = (v) => /^postgres(?:ql)?:\/\//i.test(v);
  const localRole = resolveNodeRole(env);
  const nodeUrlMap = getDbNodeUrlMap(env);

  const rawEnvUrl = role === 'tuf' ? clean(env.DB_URL_TUF) : clean(env.DB_URL_LEGACY);
  if (rawEnvUrl && /supabase\.(co|com)/i.test(rawEnvUrl)) {
    assertNeverSupaTarget(rawEnvUrl);
  }

  const candidates = role === 'tuf'
    ? [
        clean(env.PG_URL_TUF),
        clean(env.LOCAL_TUF_PG_URL),
        isPgConn(rawEnvUrl) ? rawEnvUrl : '',
        isPgConn(clean(nodeUrlMap.DB_URL_TUF)) ? clean(nodeUrlMap.DB_URL_TUF) : '',
        localRole === 'tuf' ? clean(env.LOCAL_PG_URL) : '',
        localRole === 'tuf' && isPgConn(clean(env.DATABASE_URL)) ? clean(env.DATABASE_URL) : '',
        localRole === 'tuf' ? 'postgresql://postgres@127.0.0.1:5432/sumi' : '',
      ]
    : [
        clean(env.PG_URL_LEGACY),
        clean(env.LOCAL_LEGACY_PG_URL),
        isPgConn(rawEnvUrl) ? rawEnvUrl : '',
        isPgConn(clean(nodeUrlMap.DB_URL_LEGACY)) ? clean(nodeUrlMap.DB_URL_LEGACY) : '',
        localRole === 'legacy' ? clean(env.LOCAL_PG_URL) : '',
        localRole === 'legacy' && isPgConn(clean(env.DATABASE_URL)) ? clean(env.DATABASE_URL) : '',
        localRole === 'legacy' ? 'postgresql://postgres@127.0.0.1:5432/sumi' : '',
      ];

  for (const cand of candidates) {
    if (!cand) continue;
    assertNeverSupaTarget(cand);
    return { role, connectionString: cand };
  }

  throw new Error(`MISSING_REALM_PG_URL_FOR_${role.toUpperCase()}`);
}

/**
 * Returns a cached `pg.Pool` bound to `'legacy'` or `'tuf'` (never connects on module import).
 */
export function getRealmPgPool(roleOverride = null, opts = {}) {
  const { role, connectionString } = resolveRealmPgUrl(roleOverride, opts);
  const cacheKey = `${role}::${connectionString}`;
  if (realmPoolCache.has(cacheKey)) {
    return realmPoolCache.get(cacheKey);
  }
  const ssl = resolveSslOption(connectionString);
  const pool = new Pool({
    connectionString,
    ...(ssl ? { ssl } : {}),
    max: Math.max(1, Number(opts.max || 5)),
    idleTimeoutMillis: Number(opts.idleTimeoutMillis || 15_000),
    connectionTimeoutMillis: Number(opts.connectionTimeoutMillis || 3_000),
  });
  pool.on('error', () => {});
  realmPoolCache.set(cacheKey, pool);
  return pool;
}

/**
 * Runs `fn(client)` inside an atomic BEGIN / COMMIT / ROLLBACK transaction.
 * Supports both `pg.Pool` (via `.connect()`) and minimal `{ query }` test pools.
 */
export async function withRealmTransaction(fn, { pool = null, roleOverride = null, env = process.env, pgUrl = null } = {}) {
  if (roleOverride !== null && roleOverride !== undefined) {
    assertNeverSupaTarget(roleOverride);
  }
  const targetPool = pool || getRealmPgPool(roleOverride, { env, pgUrl });

  if (typeof targetPool.connect === 'function') {
    const client = await targetPool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      if (typeof client.release === 'function') {
        client.release();
      }
    }
  }

  try {
    await targetPool.query('BEGIN');
    const result = await fn(targetPool);
    await targetPool.query('COMMIT');
    return result;
  } catch (err) {
    await targetPool.query('ROLLBACK').catch(() => {});
    throw err;
  }
}

/**
 * Gracefully drains and closes all cached realm PostgreSQL pools.
 */
export async function closeRealmPgPools() {
  const pools = [...realmPoolCache.values()];
  realmPoolCache.clear();
  await Promise.all(pools.map((p) => p.end().catch(() => {})));
}
