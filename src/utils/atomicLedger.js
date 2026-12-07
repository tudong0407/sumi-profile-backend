/**
 * src/utils/atomicLedger.js
 * Atomic Supabase RPC helpers for Linh Thạch and user_inventory quantity updates,
 * with clean fallback for minimal test Supabase mocks without `.rpc()`.
 */

import { supabase as defaultSupabase } from '../config/supabase.js';

const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;
const warnedMissingRpcs = new Set();
const fallbackQueueByKey = new Map();

export function __resetAtomicLedgerWarningsForTest() {
  warnedMissingRpcs.clear();
}

function isMissingRpcError(error) {
  if (!error) return false;
  const code = String(error.code || '').trim().toUpperCase();
  if (code === 'PGRST202' || code === '42883') return true;
  const msg = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`;
  return /could not find the function|unknown mock rpc/i.test(msg);
}

function warnMissingRpcOnce(fnName, error) {
  if (warnedMissingRpcs.has(fnName)) return;
  warnedMissingRpcs.add(fnName);
  console.warn(
    `[atomicLedger] Missing RPC ${fnName} (${error?.code || 'NO_CODE'}: ${error?.message || 'missing function'}); executing safe in-process compare-and-update fallback.`,
  );
}

async function runFallbackSerial(key, fn) {
  const prev = fallbackQueueByKey.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  const tracked = next.finally(() => {
    if (fallbackQueueByKey.get(key) === tracked) {
      fallbackQueueByKey.delete(key);
    }
  });
  fallbackQueueByKey.set(key, tracked);
  return next;
}

function parseSignedSafeInt(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isSafeInteger(raw)) return null;
    return raw === 0 ? 0 : raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^-?\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    if (!Number.isSafeInteger(n)) return null;
    return n === 0 ? 0 : n;
  }
  return null;
}

export async function adjustUserLinhThachAtomic(userId, delta, options = {}) {
  const client = options.client !== undefined ? options.client : defaultSupabase;
  const cleanId = (typeof userId === 'string' || typeof userId === 'number') ? String(userId).trim() : '';
  const safeDelta = parseSignedSafeInt(delta);

  if (!cleanId || safeDelta === null) {
    return { ok: false, newBalance: null, error: 'INVALID_INPUT' };
  }
  if (!client) {
    return { ok: false, newBalance: null, error: 'DB_UNAVAILABLE' };
  }

  if (typeof client.rpc === 'function') {
    const { data, error } = await client.rpc('rpc_adjust_user_lt', {
      p_user_id: cleanId,
      p_delta: safeDelta,
    });
    if (error) {
      if (isMissingRpcError(error)) {
        warnMissingRpcOnce('rpc_adjust_user_lt', error);
      } else {
        return { ok: false, newBalance: null, error: error.message || 'RPC_ERROR' };
      }
    } else {
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) {
        return { ok: false, newBalance: null, error: 'EMPTY_RPC_RESPONSE' };
      }
      return {
        ok: Boolean(row.ok),
        newBalance: row.new_balance !== null && row.new_balance !== undefined ? Number(row.new_balance) : null,
        error: row.error || null,
      };
    }
  }

  // Fallback for minimal mock Supabase clients without `.rpc()` or unmigrated nodes missing RPC
  return runFallbackSerial(`lt:${cleanId}`, async () => {
    const MAX_CAS_ATTEMPTS = 4; // 1 initial + up to 3 CAS retries
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
      const { data: userRow, error: readErr } = await client
        .from('users')
        .select('linh_thach')
        .eq('user_id', cleanId)
        .maybeSingle();

      if (readErr) {
        return { ok: false, newBalance: null, error: readErr.message || 'READ_ERROR' };
      }
      if (!userRow) {
        return { ok: false, newBalance: null, error: 'USER_NOT_FOUND' };
      }

      const rawCur = userRow.linh_thach;
      const cur = Number(rawCur || 0);
      const next = cur + safeDelta;
      if (safeDelta < 0 && next < 0) {
        return { ok: false, newBalance: cur, error: 'INSUFFICIENT_LT' };
      }

      let updQuery = client
        .from('users')
        .update({ linh_thach: next, updated_at: new Date().toISOString() })
        .eq('user_id', cleanId);

      let usedCas = false;
      if (rawCur === null || rawCur === undefined) {
        if (updQuery && typeof updQuery.is === 'function') {
          updQuery = updQuery.is('linh_thach', null);
          usedCas = true;
        }
      } else if (updQuery && typeof updQuery.eq === 'function') {
        updQuery = updQuery.eq('linh_thach', cur);
        usedCas = true;
      }
      let usedSelect = false;
      if (updQuery && typeof updQuery.select === 'function') {
        updQuery = updQuery.select('linh_thach');
        usedSelect = true;
      }

      const updRes = await updQuery;
      const updErr = updRes?.error || null;
      if (updErr) {
        return { ok: false, newBalance: null, error: updErr.message || 'UPDATE_ERROR' };
      }
      if (usedCas && usedSelect && Array.isArray(updRes?.data) && updRes.data.length === 0) {
        if (attempt < MAX_CAS_ATTEMPTS - 1) continue;
        return { ok: false, newBalance: null, error: 'CONCURRENT_BALANCE_MODIFICATION' };
      }
      return { ok: true, newBalance: next, error: null };
    }
    return { ok: false, newBalance: null, error: 'CONCURRENT_BALANCE_MODIFICATION' };
  });
}

export async function adjustUserFarmEssenceAtomic(userId, delta, options = {}) {
  const client = options.client !== undefined ? options.client : defaultSupabase;
  const cleanId = (typeof userId === 'string' || typeof userId === 'number') ? String(userId).trim() : '';
  const safeDelta = parseSignedSafeInt(delta);

  if (!cleanId || safeDelta === null) {
    return { ok: false, newBalance: null, error: 'INVALID_INPUT' };
  }
  if (!client) {
    return { ok: false, newBalance: null, error: 'DB_UNAVAILABLE' };
  }

  if (typeof client.rpc === 'function') {
    const { data, error } = await client.rpc('rpc_adjust_user_farm_essence', {
      p_user_id: cleanId,
      p_delta: safeDelta,
    });
    if (error) {
      if (isMissingRpcError(error)) {
        warnMissingRpcOnce('rpc_adjust_user_farm_essence', error);
      } else {
        return { ok: false, newBalance: null, error: error.message || 'RPC_ERROR' };
      }
    } else {
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) {
        return { ok: false, newBalance: null, error: 'EMPTY_RPC_RESPONSE' };
      }
      return {
        ok: Boolean(row.ok),
        newBalance: row.new_balance !== null && row.new_balance !== undefined ? Number(row.new_balance) : null,
        error: row.error || null,
      };
    }
  }

  // Fallback for minimal mock Supabase clients without `.rpc()` or unmigrated nodes missing RPC
  return runFallbackSerial(`fe:${cleanId}`, async () => {
    const MAX_CAS_ATTEMPTS = 4;
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
      const { data: userRow, error: readErr } = await client
        .from('users')
        .select('farm_essence')
        .eq('user_id', cleanId)
        .maybeSingle();

      if (readErr) {
        return { ok: false, newBalance: null, error: readErr.message || 'READ_ERROR' };
      }
      if (!userRow) {
        return { ok: false, newBalance: null, error: 'USER_NOT_FOUND' };
      }

      const rawCur = userRow.farm_essence;
      const cur = Number(rawCur || 0);
      const next = cur + safeDelta;
      if (safeDelta < 0 && next < 0) {
        return { ok: false, newBalance: cur, error: 'INSUFFICIENT_FARM_ESSENCE' };
      }

      let updQuery = client
        .from('users')
        .update({ farm_essence: next, updated_at: new Date().toISOString() })
        .eq('user_id', cleanId);

      let usedCas = false;
      if (rawCur === null || rawCur === undefined) {
        if (updQuery && typeof updQuery.is === 'function') {
          updQuery = updQuery.is('farm_essence', null);
          usedCas = true;
        }
      } else if (updQuery && typeof updQuery.eq === 'function') {
        updQuery = updQuery.eq('farm_essence', cur);
        usedCas = true;
      }
      let usedSelect = false;
      if (updQuery && typeof updQuery.select === 'function') {
        updQuery = updQuery.select('farm_essence');
        usedSelect = true;
      }

      const updRes = await updQuery;
      const updErr = updRes?.error || null;
      if (updErr) {
        return { ok: false, newBalance: null, error: updErr.message || 'UPDATE_ERROR' };
      }
      if (usedCas && usedSelect && Array.isArray(updRes?.data) && updRes.data.length === 0) {
        if (attempt < MAX_CAS_ATTEMPTS - 1) continue;
        return { ok: false, newBalance: null, error: 'CONCURRENT_BALANCE_MODIFICATION' };
      }
      return { ok: true, newBalance: next, error: null };
    }
    return { ok: false, newBalance: null, error: 'CONCURRENT_BALANCE_MODIFICATION' };
  });
}

export async function adjustInventoryQtyAtomic(userId, itemId, category = 'consumable', delta, maxStack = null, options = {}) {
  const client = options.client !== undefined ? options.client : defaultSupabase;
  const cleanId = (typeof userId === 'string' || typeof userId === 'number') ? String(userId).trim() : '';
  const cleanItemId = (typeof itemId === 'string' || typeof itemId === 'number') ? String(itemId).trim() : '';
  const cleanCat = (typeof category === 'string' && category.trim()) ? category.trim() : 'consumable';
  const safeDelta = parseSignedSafeInt(delta);
  let safeMaxStack = null;
  if (maxStack !== null && maxStack !== undefined) {
    safeMaxStack = parseSignedSafeInt(maxStack);
    if (safeMaxStack === null || safeMaxStack < 0 || safeMaxStack > INT32_MAX) {
      return { ok: false, newQty: 0, error: 'INVALID_INPUT' };
    }
  }

  if (!cleanId || !cleanItemId || safeDelta === null || safeDelta < INT32_MIN || safeDelta > INT32_MAX) {
    return { ok: false, newQty: 0, error: 'INVALID_INPUT' };
  }
  if (!client) {
    return { ok: false, newQty: 0, error: 'DB_UNAVAILABLE' };
  }

  if (typeof client.rpc === 'function') {
    const { data, error } = await client.rpc('rpc_adjust_inventory_qty', {
      p_user_id: cleanId,
      p_item_id: cleanItemId,
      p_item_category: cleanCat,
      p_delta: safeDelta,
      p_max_stack: safeMaxStack,
    });
    if (error) {
      if (isMissingRpcError(error)) {
        warnMissingRpcOnce('rpc_adjust_inventory_qty', error);
      } else {
        return { ok: false, newQty: 0, error: error.message || 'RPC_ERROR' };
      }
    } else {
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) {
        return { ok: false, newQty: 0, error: 'EMPTY_RPC_RESPONSE' };
      }
      return {
        ok: Boolean(row.ok),
        newQty: row.new_qty !== null && row.new_qty !== undefined ? Number(row.new_qty) : 0,
        error: row.error || null,
      };
    }
  }

  // Fallback for minimal mock Supabase clients without `.rpc()` or unmigrated nodes missing RPC
  return runFallbackSerial(`inv:${cleanId}:${cleanItemId}`, async () => {
    const MAX_CAS_ATTEMPTS = 4; // 1 initial + up to 3 CAS retries
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
      const { data: existing, error: readErr } = await client
        .from('user_inventory')
        .select('quantity')
        .eq('user_id', cleanId)
        .eq('item_id', cleanItemId)
        .maybeSingle();

      if (readErr) {
        return { ok: false, newQty: 0, error: readErr.message || 'READ_ERROR' };
      }

      const rawCurQty = existing?.quantity;
      const curQty = Number(rawCurQty || 0);
      const nextQty = curQty + safeDelta;

      if (nextQty < 0) {
        return { ok: false, newQty: curQty, error: 'INSUFFICIENT_QTY' };
      }
      if (safeDelta > 0 && safeMaxStack !== null && nextQty > safeMaxStack) {
        return { ok: false, newQty: curQty, error: 'EXCEEDS_MAX_STACK' };
      }
      if (nextQty > INT32_MAX) {
        return { ok: false, newQty: curQty, error: 'INT32_OVERFLOW' };
      }

      if (existing) {
        if (nextQty <= 0) {
          let delQuery = client
            .from('user_inventory')
            .delete()
            .eq('user_id', cleanId)
            .eq('item_id', cleanItemId);

          let usedCas = false;
          if (rawCurQty === null || rawCurQty === undefined) {
            if (delQuery && typeof delQuery.is === 'function') {
              delQuery = delQuery.is('quantity', null);
              usedCas = true;
            }
          } else if (delQuery && typeof delQuery.eq === 'function') {
            delQuery = delQuery.eq('quantity', curQty);
            usedCas = true;
          }
          let usedSelect = false;
          if (delQuery && typeof delQuery.select === 'function') {
            delQuery = delQuery.select('quantity');
            usedSelect = true;
          }

          const delRes = await delQuery;
          const delErr = delRes?.error || null;
          if (delErr) {
            return { ok: false, newQty: curQty, error: delErr.message || 'DELETE_ERROR' };
          }
          if (usedCas && usedSelect && Array.isArray(delRes?.data) && delRes.data.length === 0) {
            if (attempt < MAX_CAS_ATTEMPTS - 1) continue;
            return { ok: false, newQty: curQty, error: 'CONCURRENT_INVENTORY_MODIFICATION' };
          }
          return { ok: true, newQty: 0, error: null };
        }

        let updQuery = client
          .from('user_inventory')
          .update({ quantity: nextQty, item_category: cleanCat, updated_at: new Date().toISOString() })
          .eq('user_id', cleanId)
          .eq('item_id', cleanItemId);

        let usedCas = false;
        if (rawCurQty === null || rawCurQty === undefined) {
          if (updQuery && typeof updQuery.is === 'function') {
            updQuery = updQuery.is('quantity', null);
            usedCas = true;
          }
        } else if (updQuery && typeof updQuery.eq === 'function') {
          updQuery = updQuery.eq('quantity', curQty);
          usedCas = true;
        }
        let usedSelect = false;
        if (updQuery && typeof updQuery.select === 'function') {
          updQuery = updQuery.select('quantity');
          usedSelect = true;
        }

        const updRes = await updQuery;
        const updErr = updRes?.error || null;
        if (updErr) {
          return { ok: false, newQty: curQty, error: updErr.message || 'UPDATE_ERROR' };
        }
        if (usedCas && usedSelect && Array.isArray(updRes?.data) && updRes.data.length === 0) {
          if (attempt < MAX_CAS_ATTEMPTS - 1) continue;
          return { ok: false, newQty: curQty, error: 'CONCURRENT_INVENTORY_MODIFICATION' };
        }
        return { ok: true, newQty: nextQty, error: null };
      }

      if (nextQty <= 0) {
        return { ok: true, newQty: 0, error: null };
      }

      const insRes = await client.from('user_inventory').insert({
        user_id: cleanId,
        item_id: cleanItemId,
        item_category: cleanCat,
        quantity: nextQty,
        updated_at: new Date().toISOString(),
      });
      const insErr = insRes?.error || null;
      if (insErr) {
        const insCode = String(insErr.code || '').trim();
        if ((insCode === '23505' || /duplicate key/i.test(String(insErr.message || ''))) && attempt < MAX_CAS_ATTEMPTS - 1) {
          continue;
        }
        return { ok: false, newQty: 0, error: insErr.message || 'INSERT_ERROR' };
      }
      return { ok: true, newQty: nextQty, error: null };
    }
    return { ok: false, newQty: 0, error: 'CONCURRENT_INVENTORY_MODIFICATION' };
  });
}

async function adjustUserNumericColumnAtomic({
  userId,
  delta,
  column,
  rpcName,
  insufficientError,
  lockPrefix,
  options = {},
}) {
  const client = options.client !== undefined ? options.client : defaultSupabase;
  const cleanId = (typeof userId === 'string' || typeof userId === 'number') ? String(userId).trim() : '';
  const safeDelta = parseSignedSafeInt(delta);

  if (!cleanId || safeDelta === null) {
    return { ok: false, newBalance: null, error: 'INVALID_INPUT' };
  }
  if (!client) {
    return { ok: false, newBalance: null, error: 'DB_UNAVAILABLE' };
  }

  if (typeof client.rpc === 'function') {
    const { data, error } = await client.rpc(rpcName, {
      p_user_id: cleanId,
      p_delta: safeDelta,
    });
    if (error) {
      if (isMissingRpcError(error)) {
        warnMissingRpcOnce(rpcName, error);
      } else {
        return { ok: false, newBalance: null, error: error.message || 'RPC_ERROR' };
      }
    } else {
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) {
        return { ok: false, newBalance: null, error: 'EMPTY_RPC_RESPONSE' };
      }
      return {
        ok: Boolean(row.ok),
        newBalance: row.new_balance !== null && row.new_balance !== undefined ? Number(row.new_balance) : null,
        error: row.error || null,
      };
    }
  }

  return runFallbackSerial(`${lockPrefix}:${cleanId}`, async () => {
    const MAX_CAS_ATTEMPTS = 4;
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
      const { data: userRow, error: readErr } = await client
        .from('users')
        .select(column)
        .eq('user_id', cleanId)
        .maybeSingle();

      if (readErr) {
        return { ok: false, newBalance: null, error: readErr.message || 'READ_ERROR' };
      }
      if (!userRow) {
        return { ok: false, newBalance: null, error: 'USER_NOT_FOUND' };
      }

      const rawCur = userRow[column];
      const cur = Number(rawCur || 0);
      const next = cur + safeDelta;
      if (safeDelta < 0 && next < 0) {
        return { ok: false, newBalance: cur, error: insufficientError };
      }

      let updQuery = client
        .from('users')
        .update({ [column]: next, updated_at: new Date().toISOString() })
        .eq('user_id', cleanId);

      let usedCas = false;
      if (rawCur === null || rawCur === undefined) {
        if (updQuery && typeof updQuery.is === 'function') {
          updQuery = updQuery.is(column, null);
          usedCas = true;
        }
      } else if (updQuery && typeof updQuery.eq === 'function') {
        updQuery = updQuery.eq(column, cur);
        usedCas = true;
      }
      let usedSelect = false;
      if (updQuery && typeof updQuery.select === 'function') {
        updQuery = updQuery.select(column);
        usedSelect = true;
      }

      const updRes = await updQuery;
      const updErr = updRes?.error || null;
      if (updErr) {
        return { ok: false, newBalance: null, error: updErr.message || 'UPDATE_ERROR' };
      }
      if (usedCas && usedSelect && Array.isArray(updRes?.data) && updRes.data.length === 0) {
        if (attempt < MAX_CAS_ATTEMPTS - 1) continue;
        return { ok: false, newBalance: null, error: 'CONCURRENT_BALANCE_MODIFICATION' };
      }
      return { ok: true, newBalance: next, error: null };
    }
    return { ok: false, newBalance: null, error: 'CONCURRENT_BALANCE_MODIFICATION' };
  });
}

export async function adjustUserRedGoldCrystalsAtomic(userId, delta, options = {}) {
  return adjustUserNumericColumnAtomic({
    userId,
    delta,
    column: 'red_gold_crystals',
    rpcName: 'rpc_adjust_user_red_gold_crystals',
    insufficientError: 'INSUFFICIENT_CRYSTALS',
    lockPrefix: 'tt',
    options,
  });
}

export async function adjustUserSignatureTicketsAtomic(userId, delta, options = {}) {
  return adjustUserNumericColumnAtomic({
    userId,
    delta,
    column: 'signature_tickets',
    rpcName: 'rpc_adjust_user_signature_tickets',
    insufficientError: 'INSUFFICIENT_SIGNATURE_TICKETS',
    lockPrefix: 'sig_tkt',
    options,
  });
}
