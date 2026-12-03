import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureUserInitializedWithClient } from '../../src/services/profileService.js';

function createFailingSelectClient({ failSelect = true, failInsert = false, failRefetch = false, failPets = false } = {}) {
  const calls = [];
  const makeChain = (table) => {
    const chain = {
      select() { return chain; },
      eq() { return chain; },
      limit() { return chain; },
      maybeSingle: async () => {
        calls.push({ table, op: 'maybeSingle' });
        if (table === 'user_pets' && failPets) {
          return { data: null, error: { message: 'Database connection error' } };
        }
        if (table === 'users' && failSelect) {
          return { data: null, error: { message: 'Database connection error' } };
        }
        return { data: null, error: failRefetch ? { message: 'Refetch connection error' } : null };
      },
      upsert(payload) {
        calls.push({ table, op: 'upsert', level: payload?.level });
        return {
          select: () => ({
            maybeSingle: async () => ({
              data: null,
              error: failInsert ? { message: 'Database connection error' } : null,
            }),
          }),
        };
      },
      insert(payload) {
        calls.push({ table, op: 'insert', payload });
        return Promise.resolve({ error: null });
      },
    };
    return chain;
  };
  return {
    calls,
    from: (table) => makeChain(table),
  };
}

test('ensureUserInitializedWithClient fails closed on SELECT error and NEVER upserts or returns fake Lv.1 payload', async () => {
  const client = createFailingSelectClient({ failSelect: true });
  const res = await ensureUserInitializedWithClient(client, '1311778045991850019', { username: 'felix.tws' });
  assert.equal(res.user, null);
  assert.equal(res.initializedNewUser, false);
  assert.equal(res.error, 'Database connection error');
  assert.equal(client.calls.some((c) => c.op === 'upsert'), false);
});

test('ensureUserInitializedWithClient NEVER returns unpersisted Lv.1 fallback when upsert+refetch fail', async () => {
  const client = createFailingSelectClient({ failSelect: false, failInsert: true, failRefetch: true });
  const res = await ensureUserInitializedWithClient(client, '941676836142874694', { username: 'thanh' });
  assert.equal(res.user, null);
  assert.equal(res.initializedNewUser, false);
  assert.ok(res.error);
});
