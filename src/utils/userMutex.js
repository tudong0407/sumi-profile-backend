/**
 * src/utils/userMutex.js
 * Global per-user re-entrant async mutex + strict positive safe integer parser.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

const lockAls = new AsyncLocalStorage();
const lockMap = new Map();

function normalizeLockKeys(userIds) {
  const rawList = Array.isArray(userIds) ? userIds : [userIds];
  const unique = new Set();
  for (const id of rawList) {
    if (id === null || id === undefined || typeof id === 'symbol' || typeof id === 'object') continue;
    const key = String(id).trim();
    if (key) unique.add(key);
  }
  return [...unique].sort();
}

async function acquireSingleLock(key, priority = false) {
  let state = lockMap.get(key);
  if (!state) {
    state = { active: false, queue: [], tail: Promise.resolve() };
    lockMap.set(key, state);
  }

  let releaseTurn;
  const turnPromise = new Promise((resolve) => {
    releaseTurn = resolve;
  });
  state.tail = turnPromise;

  if (state.active) {
    await new Promise((resolve) => {
      const waiter = { priority: Boolean(priority), resolve };
      if (waiter.priority) {
        const firstNormalIdx = state.queue.findIndex((w) => !w.priority);
        if (firstNormalIdx === -1) state.queue.push(waiter);
        else state.queue.splice(firstNormalIdx, 0, waiter);
      } else {
        state.queue.push(waiter);
      }
    });
  }

  state.active = true;
  return () => {
    releaseTurn();
    const next = state.queue.shift();
    if (next) {
      next.resolve();
    } else {
      state.active = false;
      if (lockMap.get(key) === state && state.tail === turnPromise) {
        lockMap.delete(key);
      } else if (lockMap.get(key) === state && !state.active && state.queue.length === 0) {
        lockMap.delete(key);
      }
    }
  };
}

/**
 * Serializes concurrent operations for the same user ID(s) while allowing
 * nested re-entrant calls on already-held IDs within the same async chain.
 */
export async function withGlobalUserLock(userIds, fn, opts = {}) {
  const normalized = normalizeLockKeys(userIds);
  if (normalized.length === 0) {
    return await fn();
  }

  const held = lockAls.getStore();
  const needed = held ? normalized.filter((id) => !held.has(id)) : normalized;
  if (needed.length === 0) {
    return await fn();
  }

  const priority = Boolean(opts?.priority);
  const releases = [];
  try {
    for (const key of needed) {
      releases.push(await acquireSingleLock(key, priority));
    }
    const nextHeld = new Set(held || []);
    for (const key of needed) nextHeld.add(key);
    return await lockAls.run(nextHeld, fn);
  } finally {
    for (let i = releases.length - 1; i >= 0; i -= 1) {
      releases[i]();
    }
  }
}

export function isUserLocked(userId) {
  if (userId === null || userId === undefined || typeof userId === 'symbol' || typeof userId === 'object') {
    return false;
  }
  const key = String(userId).trim();
  return key ? Boolean(lockMap.get(key)?.active) : false;
}

export function __getActiveLockCountForTest() {
  return lockMap.size;
}

/**
 * Strictly validates a positive safe integer within [min, max].
 * Rejects Infinity, 1e309, NaN, floats, negatives, objects, Symbols, and non-digit strings.
 */
export function parsePositiveSafeInt(raw, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'symbol' || typeof raw === 'object' || typeof raw === 'boolean' || typeof raw === 'bigint' || typeof raw === 'function') {
    return null;
  }

  let n;
  if (typeof raw === 'number') {
    n = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    n = Number(trimmed);
  } else {
    return null;
  }

  if (!Number.isSafeInteger(n)) return null;
  if (n < min || n > max) return null;
  return n;
}
