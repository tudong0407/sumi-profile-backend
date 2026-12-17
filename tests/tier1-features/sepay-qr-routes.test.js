import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

process.env.NODE_ENV = 'test';

import app, { isBotGhostExpressApiPath } from '../../src/server.js';
import { setSepayServiceDepsForTest } from '../../src/services/sepayQrService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const TEST_BACKEND_API_KEY = 'task3-test-backend-api-key-999';
const TEST_ADMIN_SYNC_SECRET = 'task3-test-admin-sync-secret-888';
const TEST_WEBHOOK_SECRET = 'whsec_task3_test_hmac_secret_value_do_not_echo';
const TEST_BANK_ACCOUNT = '0987659943';
const TEST_ACCOUNTING_CHANNEL = '1528273401938972744';

// ---------------------------------------------------------------------------
// Realistic Stateful In-Memory Supabase / PostgREST Mock Adapter
// ---------------------------------------------------------------------------
function createInMemorySepayDb() {
  const tables = {
    sepay_qr_orders: new Map(),
    sepay_webhook_events: new Map(),
    sepay_discord_outbox: new Map(),
  };
  const pkCols = {
    sepay_qr_orders: 'order_code',
    sepay_webhook_events: 'sepay_tx_id',
    sepay_discord_outbox: 'job_id',
  };

  function clone(v) {
    return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  }

  function matchesFilters(row, filters) {
    for (const f of filters) {
      const val = row[f.col];
      if (f.op === 'eq') {
        if (val !== f.val && String(val) !== String(f.val)) return false;
      } else if (f.op === 'in') {
        if (!f.val.some((item) => val === item || String(val) === String(item))) return false;
      } else if (f.op === 'lte') {
        if (val === null || val === undefined) return false;
        const a = Date.parse(val);
        const b = Date.parse(f.val);
        if (Number.isFinite(a) && Number.isFinite(b)) {
          if (a > b) return false;
        } else if (val > f.val) {
          return false;
        }
      } else if (f.op === 'is') {
        if (f.val === null) {
          if (val !== null && val !== undefined) return false;
        } else if (val !== f.val) {
          return false;
        }
      }
    }
    return true;
  }

  function makeBuilder(tableName) {
    const state = {
      action: 'select',
      payload: null,
      filters: [],
      orderBy: null,
      limitCount: null,
      wantSelect: false,
      mode: 'many',
    };

    const builder = {
      select() {
        state.wantSelect = true;
        return builder;
      },
      insert(rows) {
        state.action = 'insert';
        state.payload = rows;
        return builder;
      },
      update(patch) {
        state.action = 'update';
        state.payload = patch;
        return builder;
      },
      delete() {
        state.action = 'delete';
        return builder;
      },
      eq(col, val) {
        state.filters.push({ op: 'eq', col, val });
        return builder;
      },
      in(col, vals) {
        state.filters.push({ op: 'in', col, val: vals });
        return builder;
      },
      lte(col, val) {
        state.filters.push({ op: 'lte', col, val });
        return builder;
      },
      is(col, val) {
        state.filters.push({ op: 'is', col, val });
        return builder;
      },
      order(col, { ascending = true } = {}) {
        state.orderBy = { col, ascending };
        return builder;
      },
      limit(n) {
        state.limitCount = n;
        return builder;
      },
      single() {
        state.mode = 'single';
        return execute();
      },
      maybeSingle() {
        state.mode = 'maybeSingle';
        return execute();
      },
      then(resolve, reject) {
        return execute().then(resolve, reject);
      },
    };

    async function execute() {
      const store = tables[tableName];
      const pkCol = pkCols[tableName];
      if (!store) {
        return { data: null, error: { code: '42P01', message: `Unknown table ${tableName}` } };
      }

      if (state.action === 'insert') {
        const rows = Array.isArray(state.payload) ? state.payload : [state.payload];
        const inserted = [];
        for (const rawRow of rows) {
          const pk = String(rawRow[pkCol]);
          if (store.has(pk)) {
            return {
              data: null,
              error: {
                code: '23505',
                message: `duplicate key value violates unique constraint "${tableName}_pkey"`,
              },
            };
          }
        }
        for (const rawRow of rows) {
          const pk = String(rawRow[pkCol]);
          const rowCopy = clone(rawRow);
          store.set(pk, rowCopy);
          inserted.push(clone(rowCopy));
        }
        if (state.mode === 'single' || state.mode === 'maybeSingle') {
          return { data: inserted[0] || null, error: null };
        }
        return { data: state.wantSelect ? inserted : null, error: null };
      }

      if (state.action === 'update') {
        const updated = [];
        for (const [pk, existing] of store.entries()) {
          if (matchesFilters(existing, state.filters)) {
            const next = { ...existing, ...clone(state.payload) };
            store.set(pk, next);
            updated.push(clone(next));
          }
        }
        if (state.mode === 'single') {
          if (updated.length !== 1) return { data: null, error: { code: 'PGRST116', message: 'Expected 1 row' } };
          return { data: updated[0], error: null };
        }
        if (state.mode === 'maybeSingle') {
          return { data: updated[0] || null, error: null };
        }
        return { data: state.wantSelect ? updated : null, error: null };
      }

      if (state.action === 'delete') {
        const deleted = [];
        for (const [pk, existing] of [...store.entries()]) {
          if (matchesFilters(existing, state.filters)) {
            store.delete(pk);
            deleted.push(clone(existing));
          }
        }
        return { data: state.wantSelect ? deleted : null, error: null };
      }

      let rows = [...store.values()].filter((row) => matchesFilters(row, state.filters)).map(clone);
      if (state.orderBy) {
        const { col, ascending } = state.orderBy;
        rows.sort((a, b) => {
          const av = a[col] ?? '';
          const bv = b[col] ?? '';
          if (av < bv) return ascending ? -1 : 1;
          if (av > bv) return ascending ? 1 : -1;
          return 0;
        });
      }
      if (typeof state.limitCount === 'number') {
        rows = rows.slice(0, state.limitCount);
      }
      if (state.mode === 'single') {
        if (rows.length !== 1) return { data: null, error: { code: 'PGRST116', message: 'Row not found' } };
        return { data: rows[0], error: null };
      }
      if (state.mode === 'maybeSingle') {
        return { data: rows[0] || null, error: null };
      }
      return { data: rows, error: null };
    }

    return builder;
  }

  return {
    tables,
    from: (tableName) => makeBuilder(tableName),
  };
}

function signSePayRawBody(rawBodyStr, secret, tsSec = Math.floor(Date.now() / 1000)) {
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${tsSec}.`)
    .update(Buffer.from(rawBodyStr, 'utf8'))
    .digest('hex');
  return {
    'x-sepay-timestamp': String(tsSec),
    'x-sepay-signature': `sha256=${sig}`,
  };
}

describe('Task 3 - SePay QR Express Routes, RawBody HMAC, Admin Env Sync & .env.example', () => {
  let server;
  let baseUrl;
  let db;
  let triggeredEvents = [];
  let fixedNowMs;
  let tempDir;
  let tempEnvPath;
  const savedEnv = {};

  const ENV_KEYS_TO_SNAPSHOT = [
    'BACKEND_API_KEY',
    'ADMIN_SYNC_SECRET',
    'NODE_ROLE',
    'RENDER',
    'SEPAY_BANK_CODE',
    'SEPAY_ACCOUNT_NUMBER',
    'SEPAY_ACCOUNT_NAME',
    'SEPAY_WEBHOOK_SECRET',
    'SEPAY_WEBHOOK_API_KEY',
    'SEPAY_WEBHOOK_AUTH_MODE',
    'SEPAY_ACCOUNTING_CHANNEL_ID',
    'SEPAY_QR_TTL_MINUTES',
    'SEPAY_BOTGHOST_WEBHOOK_URL',
    'SEPAY_BOTGHOST_WEBHOOK_KEY',
    'SEPAY_MODE',
  ];

  before(async () => {
    for (const k of ENV_KEYS_TO_SNAPSHOT) {
      savedEnv[k] = process.env[k];
    }
    process.env.BACKEND_API_KEY = TEST_BACKEND_API_KEY;
    process.env.ADMIN_SYNC_SECRET = TEST_ADMIN_SYNC_SECRET;
    process.env.NODE_ROLE = 'tuf';
    delete process.env.RENDER;

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sepay-routes-test-'));
    tempEnvPath = path.join(tempDir, '.env');

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    setSepayServiceDepsForTest(null);
    const routesMod = await import('../../src/routes/sepayQrRoutes.js').catch(() => null);
    routesMod?.setSepayEnvFilePathForTest?.(null);

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    for (const k of ENV_KEYS_TO_SNAPSHOT) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    db = createInMemorySepayDb();
    triggeredEvents = [];
    fixedNowMs = Date.parse('2026-12-16T15:00:00.000Z'); // 22:00:00 UTC+7

    setSepayServiceDepsForTest({
      db,
      now: () => fixedNowMs,
      config: {
        bankCode: 'MBBank',
        accountNumber: TEST_BANK_ACCOUNT,
        accountName: 'Lê Văn Kiệt',
        webhookSecret: TEST_WEBHOOK_SECRET,
        webhookApiKey: '',
        webhookAuthMode: 'hmac',
        accountingChannelId: TEST_ACCOUNTING_CHANNEL,
        ttlMinutes: 30,
        botghostWebhookUrl: '',
        botghostWebhookKey: '',
        mode: 'sandbox',
      },
      logger: { log: () => {}, warn: () => {}, error: () => {} },
      triggerBotGhost: async (meta) => {
        triggeredEvents.push(meta);
      },
    });
  });

  afterEach(() => {
    delete process.env.RENDER;
  });

  it('1. isBotGhostExpressApiPath excludes /api/sepay/webhook and /api/sepay/webhook/ cleanly', () => {
    assert.equal(isBotGhostExpressApiPath('/api/sepay/webhook'), false);
    assert.equal(isBotGhostExpressApiPath('/api/sepay/webhook/'), false);
    assert.equal(isBotGhostExpressApiPath('/API/SEPAY/WEBHOOK'), false);
  });

  it('2. POST /api/sepay/webhook validates exact raw-body HMAC-SHA256 and returns pure {"success": true} with zero BotGhost keys', async () => {
    // First create an order via HTTP so it exists in DB
    const orderRes = await fetch(`${baseUrl}/api/sepay/orders`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_BACKEND_API_KEY,
      },
      body: JSON.stringify({
        so_tien: '500k',
        channel_id: '1400000000000000001',
        staff_id: '757091869183311872',
        staff_name: 'Fuyumi',
      }),
    });
    assert.equal(orderRes.status, 200);
    const orderJson = await orderRes.json();
    assert.equal(orderJson.ok, true);

    // Send intentionally non-canonical JSON formatting (extra spaces & key ordering)
    // WITHOUT x-api-key (public SePay endpoint)
    const rawBodyStr = `{  "id":   91001 , "gateway": "MBBank",  "transactionDate": "2026-12-16 22:05:00", "accountNumber": "${TEST_BANK_ACCOUNT}", "code": "${orderJson.order_code}", "content": "CK ${orderJson.order_code}", "transferType": "in", "transferAmount": 500000, "referenceCode": "FT2635012345"  }`;
    const tsSec = Math.floor(fixedNowMs / 1000);
    const sigHeaders = signSePayRawBody(rawBodyStr, TEST_WEBHOOK_SECRET, tsSec);

    const whRes = await fetch(`${baseUrl}/api/sepay/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...sigHeaders,
      },
      body: rawBodyStr,
    });

    assert.equal(whRes.status, 200);
    assert.match(String(whRes.headers.get('cache-control') || ''), /no-store/i);
    const whBody = await whRes.json();
    assert.deepEqual(Object.keys(whBody), ['success']);
    assert.equal(whBody.success, true);
  });

  it('3. POST /api/sepay/webhook rejects signature computed over re-serialized JSON whitespace (proves exact req.rawBody verification)', async () => {
    const payloadObj = {
      id: 91002,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:05:00',
      accountNumber: TEST_BANK_ACCOUNT,
      code: 'SDCK2612160000000001',
      content: 'CK SDCK2612160000000001',
      transferType: 'in',
      transferAmount: 500000,
      referenceCode: 'FT2635099999',
    };
    // Sign compact JSON, but transmit pretty-printed / spaced JSON bytes over HTTP
    const compactSignedStr = JSON.stringify(payloadObj);
    const wireRawStr = JSON.stringify(payloadObj, null, 2);
    assert.notEqual(compactSignedStr, wireRawStr);

    const tsSec = Math.floor(fixedNowMs / 1000);
    const mismatchedSigHeaders = signSePayRawBody(compactSignedStr, TEST_WEBHOOK_SECRET, tsSec);

    const whRes = await fetch(`${baseUrl}/api/sepay/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...mismatchedSigHeaders,
      },
      body: wireRawStr,
    });

    assert.equal(whRes.status, 401);
    const whBody = await whRes.json();
    assert.deepEqual(Object.keys(whBody), ['success']);
    assert.equal(whBody.success, false);
  });

  it('4. POST /api/sepay/webhook returns 401 pure {"success": false} on missing/invalid signature and 400 pure {"success": false} on malformed JSON', async () => {
    const rawBodyStr = JSON.stringify({ id: 91003, transferType: 'in', transferAmount: 10000 });

    const missingRes = await fetch(`${baseUrl}/api/sepay/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: rawBodyStr,
    });
    assert.equal(missingRes.status, 401);
    const missingBody = await missingRes.json();
    assert.deepEqual(Object.keys(missingBody), ['success']);
    assert.equal(missingBody.success, false);

    const invalidSigRes = await fetch(`${baseUrl}/api/sepay/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-sepay-timestamp': String(Math.floor(fixedNowMs / 1000)),
        'x-sepay-signature': `sha256=${'0'.repeat(64)}`,
      },
      body: rawBodyStr,
    });
    assert.equal(invalidSigRes.status, 401);
    const invalidSigBody = await invalidSigRes.json();
    assert.deepEqual(Object.keys(invalidSigBody), ['success']);
    assert.equal(invalidSigBody.success, false);

    const malformedRes = await fetch(`${baseUrl}/api/sepay/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"id": 91003, broken',
    });
    assert.equal(malformedRes.status, 400);
    const malformedText = await malformedRes.text();
    const malformedBody = JSON.parse(malformedText);
    assert.deepEqual(Object.keys(malformedBody), ['success']);
    assert.equal(malformedBody.success, false);
    assert.ok(!malformedText.includes('SyntaxError') && !malformedText.includes('at '));
  });

  it('5. POST /api/sepay/webhook unmatched order returns 200 strictly {"success": false} with zero BotGhost backfill keys', async () => {
    const rawBodyStr = JSON.stringify({
      id: 91004,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:06:00',
      accountNumber: TEST_BANK_ACCOUNT,
      code: 'SDCK9999999999999999',
      content: 'CK SDCK9999999999999999',
      transferType: 'in',
      transferAmount: 50000,
      referenceCode: 'FT2635011111',
    });
    const sigHeaders = signSePayRawBody(rawBodyStr, TEST_WEBHOOK_SECRET, Math.floor(fixedNowMs / 1000));

    // Also test trailing slash path `/api/sepay/webhook/`
    const whRes = await fetch(`${baseUrl}/api/sepay/webhook/`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...sigHeaders,
      },
      body: rawBodyStr,
    });

    assert.equal(whRes.status, 200);
    const whBody = await whRes.json();
    assert.deepEqual(Object.keys(whBody), ['success']);
    assert.equal(whBody.success, false);
  });

  it('6. POST /api/sepay/orders enforces x-api-key, parses shorthand VND, and handles invalid input for standard & bg=1 callers', async () => {
    // Missing x-api-key -> 401/403
    const unauthRes = await fetch(`${baseUrl}/api/sepay/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ so_tien: '500k', channel_id: '1400000000000000001' }),
    });
    assert.ok([401, 403].includes(unauthRes.status), `Expected 401/403 without key, got ${unauthRes.status}`);

    // Valid creation with shorthand "500k"
    const okRes = await fetch(`${baseUrl}/api/sepay/orders`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_BACKEND_API_KEY,
      },
      body: JSON.stringify({
        so_tien: '500k',
        channel_id: '1400000000000000001',
        staff_id: '757091869183311872',
        staff_name: 'Fuyumi',
        ghi_chu: 'Don hang test',
      }),
    });
    assert.equal(okRes.status, 200);
    assert.match(String(okRes.headers.get('cache-control') || ''), /no-store/i);
    const okBody = await okRes.json();
    assert.equal(okBody.ok, true);
    assert.equal(okBody.success, true);
    assert.equal(okBody.amount, 500000);
    assert.match(okBody.order_code, /^SDCK\d{16}$/);
    const parsedPayload = JSON.parse(okBody.discord_message_payload_json);
    assert.equal(parsedPayload.flags, 32768);
    assert.ok(Array.isArray(parsedPayload.components) && parsedPayload.components.length > 0);

    // Invalid amount without bg=1 -> 400
    const badRes = await fetch(`${baseUrl}/api/sepay/orders`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_BACKEND_API_KEY,
      },
      body: JSON.stringify({
        so_tien: 'abc',
        channel_id: '1400000000000000001',
      }),
    });
    assert.equal(badRes.status, 400);
    const badBody = await badRes.json();
    assert.equal(badBody.ok, false);
    assert.equal(badBody.success, false);
    assert.equal(typeof badBody.message, 'string');
    assert.ok(badBody.message.length > 5);

    // Invalid amount with bg=1 -> 200 with ok: false, success: false, message
    const badBgRes = await fetch(`${baseUrl}/api/sepay/orders?bg=1`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_BACKEND_API_KEY,
      },
      body: JSON.stringify({
        so_tien: 'abc',
        channel_id: '1400000000000000001',
      }),
    });
    assert.equal(badBgRes.status, 200);
    const badBgBody = await badBgRes.json();
    assert.equal(badBgBody.ok, false);
    assert.equal(badBgBody.success, false);
    assert.equal(typeof badBgBody.message, 'string');
    assert.ok(badBgBody.message.length > 5);
  });

  it('7. Full HTTP roundtrip: create -> bind message -> status -> webhook paid -> claim job -> ack done', async () => {
    // Protected endpoints must reject missing x-api-key
    const patchUnauth = await fetch(`${baseUrl}/api/sepay/orders/SDCK0000000000000001/message`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ channel_id: '1400000000000000001', message_id: '1500000000000000001' }),
    });
    assert.ok([401, 403].includes(patchUnauth.status));

    const getUnauth = await fetch(`${baseUrl}/api/sepay/orders/SDCK0000000000000001`);
    assert.ok([401, 403].includes(getUnauth.status));

    const claimUnauth = await fetch(`${baseUrl}/api/sepay/discord-jobs/claim`, { method: 'POST' });
    assert.ok([401, 403].includes(claimUnauth.status));

    const ackUnauth = await fetch(`${baseUrl}/api/sepay/discord-jobs/job1/ack`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ok: true }),
    });
    assert.ok([401, 403].includes(ackUnauth.status));

    // Step 1: Create order
    const createRes = await fetch(`${baseUrl}/api/sepay/orders`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_BACKEND_API_KEY,
      },
      body: JSON.stringify({
        so_tien: '1m5',
        channel_id: '1400000000000000001',
        option_channel: '1400000000000000009',
        guild_id: '1026096141273661450',
        staff_id: '757091869183311872',
        staff_name: 'Fuyumi',
        note: 'Nap goi VIP',
      }),
    });
    assert.equal(createRes.status, 200);
    const created = await createRes.json();
    assert.equal(created.ok, true);
    assert.equal(created.amount, 1500000);
    assert.equal(created.target_channel_id, '1400000000000000009');
    const orderCode = created.order_code;

    // Step 2: Bind Discord message
    const bindRes = await fetch(`${baseUrl}/api/sepay/orders/${orderCode}/message`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_BACKEND_API_KEY,
      },
      body: JSON.stringify({
        channel_id: '1400000000000000009',
        message_id: '1555555555555555555',
      }),
    });
    assert.equal(bindRes.status, 200);
    const bound = await bindRes.json();
    assert.equal(bound.ok, true);
    assert.equal(bound.message_id, '1555555555555555555');

    // Step 3: Check public status -> pending
    const statusPendingRes = await fetch(`${baseUrl}/api/sepay/orders/${orderCode}`, {
      headers: { 'x-api-key': TEST_BACKEND_API_KEY },
    });
    assert.equal(statusPendingRes.status, 200);
    const statusPending = await statusPendingRes.json();
    assert.equal(statusPending.ok, true);
    assert.equal(statusPending.status, 'pending');
    assert.equal(statusPending.amount_due, 1500000);

    // Unknown order -> 404
    const notFoundRes = await fetch(`${baseUrl}/api/sepay/orders/SDCK0000000000000000`, {
      headers: { 'x-api-key': TEST_BACKEND_API_KEY },
    });
    assert.equal(notFoundRes.status, 404);

    // Step 4: SePay Webhook exact payment
    const webhookRaw = JSON.stringify({
      id: 92001,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:10:00',
      accountNumber: TEST_BANK_ACCOUNT,
      code: orderCode,
      content: `CK ${orderCode}`,
      transferType: 'in',
      transferAmount: 1500000,
      referenceCode: 'FT2635055555',
    });
    const sigHeaders = signSePayRawBody(webhookRaw, TEST_WEBHOOK_SECRET, Math.floor(fixedNowMs / 1000));
    const whRes = await fetch(`${baseUrl}/api/sepay/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...sigHeaders,
      },
      body: webhookRaw,
    });
    assert.equal(whRes.status, 200);
    const whBody = await whRes.json();
    assert.deepEqual(Object.keys(whBody), ['success']);
    assert.equal(whBody.success, true);

    // Confirm status is now paid
    const statusPaidRes = await fetch(`${baseUrl}/api/sepay/orders/${orderCode}`, {
      headers: { 'x-api-key': TEST_BACKEND_API_KEY },
    });
    assert.equal(statusPaidRes.status, 200);
    const statusPaid = await statusPaidRes.json();
    assert.equal(statusPaid.status, 'paid');
    assert.equal(statusPaid.amount_due, 0);

    // Step 5: Claim Discord outbox job
    const claimRes = await fetch(`${baseUrl}/api/sepay/discord-jobs/claim`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_BACKEND_API_KEY,
      },
      body: JSON.stringify({}),
    });
    assert.equal(claimRes.status, 200);
    assert.match(String(claimRes.headers.get('cache-control') || ''), /no-store/i);
    const claimed = await claimRes.json();
    assert.equal(claimed.ok, true);
    assert.equal(claimed.has_job, 'true');
    assert.equal(claimed.has_edit, 'true');
    assert.equal(claimed.has_channel_notice, 'true');
    assert.equal(claimed.has_accounting_log, 'true');
    assert.equal(claimed.order_code, orderCode);
    assert.equal(claimed.channel_id, '1400000000000000009');
    assert.equal(claimed.message_id, '1555555555555555555');
    assert.equal(claimed.accounting_channel_id, TEST_ACCOUNTING_CHANNEL);
    assert.ok(JSON.parse(claimed.edit_payload_json));
    assert.ok(JSON.parse(claimed.channel_notice_payload_json));
    assert.ok(JSON.parse(claimed.accounting_payload_json));

    // Step 6: Ack Discord outbox job -> done
    const ackRes = await fetch(`${baseUrl}/api/sepay/discord-jobs/${encodeURIComponent(claimed.job_id)}/ack`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_BACKEND_API_KEY,
      },
      body: JSON.stringify({ ok: true }),
    });
    assert.equal(ackRes.status, 200);
    const acked = await ackRes.json();
    assert.equal(acked.ok, true);
    assert.equal(acked.status, 'done');

    // Step 7: No more jobs pending
    const claimEmptyRes = await fetch(`${baseUrl}/api/sepay/discord-jobs/claim`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_BACKEND_API_KEY,
      },
      body: JSON.stringify({}),
    });
    assert.equal(claimEmptyRes.status, 200);
    const claimEmpty = await claimEmptyRes.json();
    assert.equal(claimEmpty.has_job, 'false');
  });

  it('8. POST /api/admin/sync-sepay-env enforces verifySyncToken, allowlist, validation, and writes isolated .env without echoing secrets', async () => {
    const routesMod = await import('../../src/routes/sepayQrRoutes.js');
    assert.equal(typeof routesMod.setSepayEnvFilePathForTest, 'function');
    assert.ok(routesMod.ALLOWED_SEPAY_SYNC_ENV_KEYS instanceof Set);
    assert.equal(routesMod.ALLOWED_SEPAY_SYNC_ENV_KEYS.size, 11);

    routesMod.setSepayEnvFilePathForTest(tempEnvPath);
    fs.writeFileSync(tempEnvPath, 'EXISTING_KEY=keep_me\nSEPAY_MODE=old\n', 'utf8');

    // Wrong x-sync-key -> 403
    const forbiddenRes = await fetch(`${baseUrl}/api/admin/sync-sepay-env`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-sync-key': 'wrong-sync-key',
      },
      body: JSON.stringify({ vars: { SEPAY_MODE: 'sandbox' } }),
    });
    assert.equal(forbiddenRes.status, 403);

    // Disallowed key (SUPABASE_KEY) -> 400
    const disallowedRes = await fetch(`${baseUrl}/api/admin/sync-sepay-env`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-sync-key': TEST_ADMIN_SYNC_SECRET,
      },
      body: JSON.stringify({ vars: { SUPABASE_KEY: 'hijack' } }),
    });
    assert.equal(disallowedRes.status, 400);
    const disallowedBody = await disallowedRes.json();
    assert.equal(disallowedBody.error, 'DISALLOWED_ENV_KEY');

    // Reject newline / null injection and >512 chars
    const newlineRes = await fetch(`${baseUrl}/api/admin/sync-sepay-env`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-sync-key': TEST_ADMIN_SYNC_SECRET,
      },
      body: JSON.stringify({ vars: { SEPAY_MODE: 'sandbox\nEVIL=1' } }),
    });
    assert.equal(newlineRes.status, 400);

    const tooLongRes = await fetch(`${baseUrl}/api/admin/sync-sepay-env`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-sync-key': TEST_ADMIN_SYNC_SECRET,
      },
      body: JSON.stringify({ vars: { SEPAY_WEBHOOK_SECRET: 'x'.repeat(513) } }),
    });
    assert.equal(tooLongRes.status, 400);

    // Reject on Render
    process.env.RENDER = 'true';
    const renderRes = await fetch(`${baseUrl}/api/admin/sync-sepay-env`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-sync-key': TEST_ADMIN_SYNC_SECRET,
      },
      body: JSON.stringify({ vars: { SEPAY_MODE: 'sandbox' } }),
    });
    assert.equal(renderRes.status, 400);
    delete process.env.RENDER;

    // Valid sync -> 200, writes temp .env, hot-applies process.env, NEVER echoes secret values
    const secretSentinel = 'whsec_ultra#secret_never_echo_42';
    const longWebhookUrl = `https://api.botghost.com/webhook/000000000000000000/test_webhook_slug?source=${'a'.repeat(240)}`;
    const okRes = await fetch(`${baseUrl}/api/admin/sync-sepay-env`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-sync-key': TEST_ADMIN_SYNC_SECRET,
      },
      body: JSON.stringify({
        vars: {
          SEPAY_MODE: 'sandbox',
          SEPAY_BANK_CODE: 'MBBank',
          SEPAY_WEBHOOK_SECRET: secretSentinel,
          SEPAY_BOTGHOST_WEBHOOK_URL: longWebhookUrl,
        },
      }),
    });
    assert.equal(okRes.status, 200);
    const okText = await okRes.text();
    assert.ok(!okText.includes(secretSentinel), 'Response MUST NEVER echo secret values!');
    assert.ok(!okText.includes(longWebhookUrl), 'Response MUST NEVER echo webhook URL values!');
    const okBody = JSON.parse(okText);
    assert.equal(okBody.ok, true);
    assert.equal(okBody.success, true);
    assert.equal(okBody.live_applied, true);
    assert.deepEqual(okBody.updated_keys, [
      'SEPAY_MODE',
      'SEPAY_BANK_CODE',
      'SEPAY_WEBHOOK_SECRET',
      'SEPAY_BOTGHOST_WEBHOOK_URL',
    ]);

    // Verify isolated temp .env file updated, dotenv-parseable (even with `#` in secret), & process.env hot-applied
    assert.equal(process.env.SEPAY_MODE, 'sandbox');
    assert.equal(process.env.SEPAY_BANK_CODE, 'MBBank');
    assert.equal(process.env.SEPAY_WEBHOOK_SECRET, secretSentinel);
    assert.equal(process.env.SEPAY_BOTGHOST_WEBHOOK_URL, longWebhookUrl);
    const writtenEnv = fs.readFileSync(tempEnvPath, 'utf8');
    const parsedWrittenEnv = dotenv.parse(writtenEnv);
    assert.equal(parsedWrittenEnv.EXISTING_KEY, 'keep_me');
    assert.equal(parsedWrittenEnv.SEPAY_MODE, 'sandbox');
    assert.equal(parsedWrittenEnv.SEPAY_BANK_CODE, 'MBBank');
    assert.equal(parsedWrittenEnv.SEPAY_WEBHOOK_SECRET, secretSentinel);
    assert.equal(parsedWrittenEnv.SEPAY_BOTGHOST_WEBHOOK_URL, longWebhookUrl);

    // Invalid URL for SEPAY_BOTGHOST_WEBHOOK_URL -> 400
    const badUrlRes = await fetch(`${baseUrl}/api/admin/sync-sepay-env`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-sync-key': TEST_ADMIN_SYNC_SECRET,
      },
      body: JSON.stringify({ vars: { SEPAY_BOTGHOST_WEBHOOK_URL: 'javascript:alert(1)' } }),
    });
    assert.equal(badUrlRes.status, 400);

    routesMod.setSepayEnvFilePathForTest(null);
  });

  it('8b. formatEnvLine & /api/admin/sync-sepay-env round-trip special chars (#, quotes, \\, literal \\n/\\r, backticks) under dotenv.parse and reject unrepresentable combos with 400', async () => {
    const routesMod = await import('../../src/routes/sepayQrRoutes.js');
    assert.equal(typeof routesMod.formatEnvLine, 'function');
    routesMod.setSepayEnvFilePathForTest(tempEnvPath);

    const roundTripCases = [
      { label: 'hash', val: 'whsec_alpha#beta' },
      { label: 'backslash', val: 'whsec_path\\seg\\end' },
      { label: 'bare_trailing_backslash', val: 'whsec_trailing\\' },
      { label: 'hash_and_backslash', val: 'whsec_#path\\seg' },
      { label: 'double_quote', val: 'whsec_"quoted"_val' },
      { label: 'hash_and_double_quote', val: 'whsec_#has"double' },
      { label: 'single_quote_and_hash', val: "whsec_#has'single" },
      { label: 'literal_backslash_n_and_r', val: 'whsec_lit\\nline\\rval' },
      { label: 'hash_and_literal_backslash_n', val: 'whsec_#lit\\nval' },
      { label: 'hash_single_quote_and_literal_backslash_n', val: "whsec_#it's\\nraw" },
      { label: 'surrounding_backticks', val: '`wrapped_in_backticks`' },
      { label: 'surrounding_single_quotes', val: "'wrapped_in_singles'" },
      { label: 'surrounding_double_quotes', val: '"wrapped_in_doubles"' },
      { label: 'single_and_backtick_with_hash_uses_double', val: "whsec_#a'b`c" },
    ];

    for (const tc of roundTripCases) {
      // Direct formatEnvLine round-trip check
      const formatted = routesMod.formatEnvLine('SEPAY_WEBHOOK_SECRET', tc.val);
      assert.ok(typeof formatted === 'string', `Expected formatted line for ${tc.label}`);
      const parsedDirect = dotenv.parse(formatted);
      assert.equal(
        parsedDirect.SEPAY_WEBHOOK_SECRET,
        tc.val,
        `Direct dotenv.parse mismatch for ${tc.label}: line=${formatted}`,
      );

      // Full HTTP sync-sepay-env write + file read + dotenv.parse round-trip
      fs.writeFileSync(tempEnvPath, 'KEEP_EXISTING=1\n', 'utf8');
      const syncRes = await fetch(`${baseUrl}/api/admin/sync-sepay-env`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sync-key': TEST_ADMIN_SYNC_SECRET,
        },
        body: JSON.stringify({ vars: { SEPAY_WEBHOOK_SECRET: tc.val } }),
      });
      assert.equal(syncRes.status, 200, `Expected 200 for ${tc.label}`);
      const syncText = await syncRes.text();
      assert.ok(!syncText.includes(tc.val), `Must never echo secret for ${tc.label}`);
      assert.equal(process.env.SEPAY_WEBHOOK_SECRET, tc.val);

      const diskParsed = dotenv.parse(fs.readFileSync(tempEnvPath, 'utf8'));
      assert.equal(diskParsed.KEEP_EXISTING, '1');
      assert.equal(
        diskParsed.SEPAY_WEBHOOK_SECRET,
        tc.val,
        `Disk .env dotenv.parse mismatch for ${tc.label}`,
      );
    }

    // Unrepresentable combos under dotenv@16 MUST fail closed with 400 INVALID_ENV_VALUE and leave .env untouched
    const unrepresentableCases = [
      { label: 'all_three_quotes_with_hash', val: 'a\'b"c`d#e' },
      { label: 'single_backtick_hash_and_literal_newline', val: "a'b`c#d\\ne" },
      { label: 'single_backtick_hash_and_literal_cr', val: "a'b`c#d\\re" },
      { label: 'hash_and_trailing_backslash', val: 'whsec_#trailing\\' },
    ];

    for (const tc of unrepresentableCases) {
      assert.equal(
        routesMod.formatEnvLine('SEPAY_WEBHOOK_SECRET', tc.val),
        null,
        `Expected formatEnvLine to return null for ${tc.label}`,
      );

      const sentinelBefore = 'KEEP_EXISTING=untouched\nSEPAY_WEBHOOK_SECRET=safe_prev\n';
      fs.writeFileSync(tempEnvPath, sentinelBefore, 'utf8');
      process.env.SEPAY_WEBHOOK_SECRET = 'safe_prev';

      const badRes = await fetch(`${baseUrl}/api/admin/sync-sepay-env`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sync-key': TEST_ADMIN_SYNC_SECRET,
        },
        body: JSON.stringify({ vars: { SEPAY_WEBHOOK_SECRET: tc.val } }),
      });
      assert.equal(badRes.status, 400, `Expected 400 for unrepresentable ${tc.label}`);
      const badBody = await badRes.json();
      assert.equal(badBody.ok, false);
      assert.equal(badBody.error, 'INVALID_ENV_VALUE');
      assert.equal(badBody.key, 'SEPAY_WEBHOOK_SECRET');
      assert.equal(fs.readFileSync(tempEnvPath, 'utf8'), sentinelBefore);
      assert.equal(process.env.SEPAY_WEBHOOK_SECRET, 'safe_prev');
    }

    routesMod.setSepayEnvFilePathForTest(null);
  });

  it('9. Edge cases: empty/non-JSON webhook body fails closed without 500, config-missing returns 500 (200 on bg=1), ack supports retry & string "true"', async () => {
    // Empty JSON body -> 401 pure {"success": false} (never 500)
    const emptyRes = await fetch(`${baseUrl}/api/sepay/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '',
    });
    assert.equal(emptyRes.status, 401);
    const emptyBody = await emptyRes.json();
    assert.deepEqual(Object.keys(emptyBody), ['success']);
    assert.equal(emptyBody.success, false);

    // Non-JSON text/plain body -> 401 pure {"success": false} (never 500)
    const textRes = await fetch(`${baseUrl}/api/sepay/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'not json at all',
    });
    assert.equal(textRes.status, 401);
    const textBody = await textRes.json();
    assert.deepEqual(Object.keys(textBody), ['success']);
    assert.equal(textBody.success, false);

    // I5: Oversized (>100kb) JSON payload -> HTTP 413 pure JSON {"success": false} with Cache-Control: no-store (zero HTML/stack)
    const oversizedJson = JSON.stringify({ id: 999999, padding: 'x'.repeat(120 * 1024) });
    const tooLargeRes = await fetch(`${baseUrl}/api/sepay/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: oversizedJson,
    });
    assert.equal(tooLargeRes.status, 413);
    assert.match(String(tooLargeRes.headers.get('cache-control') || ''), /no-store/i);
    assert.match(String(tooLargeRes.headers.get('content-type') || ''), /application\/json/i);
    const tooLargeText = await tooLargeRes.text();
    assert.equal(/<html|PayloadTooLargeError|stack/i.test(tooLargeText), false);
    const tooLargeBody = JSON.parse(tooLargeText);
    assert.deepEqual(tooLargeBody, { success: false });
    assert.deepEqual(Object.keys(tooLargeBody), ['success']);

    // I5: Unsupported charset -> HTTP 415 pure JSON {"success": false} with Cache-Control: no-store
    const badCharsetRes = await fetch(`${baseUrl}/api/sepay/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=koi8-r' },
      body: JSON.stringify({ id: 999998 }),
    });
    assert.equal(badCharsetRes.status, 415);
    assert.match(String(badCharsetRes.headers.get('cache-control') || ''), /no-store/i);
    const badCharsetBody = await badCharsetRes.json();
    assert.deepEqual(badCharsetBody, { success: false });
    assert.deepEqual(Object.keys(badCharsetBody), ['success']);

    // Missing SEPAY_ACCOUNT_NUMBER -> 500 without bg=1, 200 with bg=1
    setSepayServiceDepsForTest({
      db,
      now: () => fixedNowMs,
      config: {
        bankCode: 'MBBank',
        accountNumber: '',
        accountName: 'Lê Văn Kiệt',
        webhookSecret: TEST_WEBHOOK_SECRET,
        webhookApiKey: '',
        webhookAuthMode: 'hmac',
        accountingChannelId: TEST_ACCOUNTING_CHANNEL,
        ttlMinutes: 30,
        botghostWebhookUrl: '',
        botghostWebhookKey: '',
        mode: 'sandbox',
      },
      logger: { log: () => {}, warn: () => {}, error: () => {} },
    });

    const missingCfgRes = await fetch(`${baseUrl}/api/sepay/orders`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_BACKEND_API_KEY,
      },
      body: JSON.stringify({ so_tien: '10k', channel_id: '1400000000000000001' }),
    });
    assert.equal(missingCfgRes.status, 500);

    const missingCfgBgRes = await fetch(`${baseUrl}/api/sepay/orders?bg=1`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_BACKEND_API_KEY,
      },
      body: JSON.stringify({ so_tien: '10k', channel_id: '1400000000000000001' }),
    });
    assert.equal(missingCfgBgRes.status, 200);
    const missingCfgBgBody = await missingCfgBgRes.json();
    assert.equal(missingCfgBgBody.ok, false);
    assert.equal(missingCfgBgBody.error, 'SEPAY_ACCOUNT_NOT_CONFIGURED');

    // Restore valid config and verify PATCH 400/404 and ack retry + string "true"
    setSepayServiceDepsForTest({
      db,
      now: () => fixedNowMs,
      config: {
        bankCode: 'MBBank',
        accountNumber: TEST_BANK_ACCOUNT,
        accountName: 'Lê Văn Kiệt',
        webhookSecret: TEST_WEBHOOK_SECRET,
        webhookApiKey: '',
        webhookAuthMode: 'hmac',
        accountingChannelId: TEST_ACCOUNTING_CHANNEL,
        ttlMinutes: 30,
        botghostWebhookUrl: '',
        botghostWebhookKey: '',
        mode: 'sandbox',
      },
      logger: { log: () => {}, warn: () => {}, error: () => {} },
    });

    const patchMissingMsg = await fetch(`${baseUrl}/api/sepay/orders/SDCK0000000000000001/message`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-api-key': TEST_BACKEND_API_KEY },
      body: JSON.stringify({ channel_id: '1400000000000000001' }),
    });
    assert.equal(patchMissingMsg.status, 400);

    const patchNotFound = await fetch(`${baseUrl}/api/sepay/orders/SDCK0000000000000001/message`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-api-key': TEST_BACKEND_API_KEY },
      body: JSON.stringify({ channel_id: '1400000000000000001', message_id: '1555' }),
    });
    assert.equal(patchNotFound.status, 404);

    const ackMissing = await fetch(`${baseUrl}/api/sepay/discord-jobs/nonexistent-job/ack`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': TEST_BACKEND_API_KEY },
      body: JSON.stringify({ ok: true }),
    });
    assert.equal(ackMissing.status, 404);

    // Create + pay + claim -> ack ok:false (schedules pending retry) -> re-claim by jobId -> ack ok:"true" -> done
    const ordRes = await fetch(`${baseUrl}/api/sepay/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': TEST_BACKEND_API_KEY },
      body: JSON.stringify({ so_tien: '20k', channel_id: '1400000000000000001' }),
    });
    const ord = await ordRes.json();
    const rawWh = JSON.stringify({
      id: 93001,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:01:00',
      accountNumber: TEST_BANK_ACCOUNT,
      code: ord.order_code,
      transferType: 'in',
      transferAmount: 20000,
    });
    await fetch(`${baseUrl}/api/sepay/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...signSePayRawBody(rawWh, TEST_WEBHOOK_SECRET, Math.floor(fixedNowMs / 1000)),
      },
      body: rawWh,
    });
    const claim1 = await (await fetch(`${baseUrl}/api/sepay/discord-jobs/claim`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': TEST_BACKEND_API_KEY },
      body: JSON.stringify({}),
    })).json();
    assert.equal(claim1.has_job, 'true');

    const ackFailRes = await fetch(`${baseUrl}/api/sepay/discord-jobs/${encodeURIComponent(claim1.job_id)}/ack`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': TEST_BACKEND_API_KEY },
      body: JSON.stringify({ ok: false, error: 'DISCORD_RATE_LIMIT' }),
    });
    assert.equal(ackFailRes.status, 200);
    const ackFail = await ackFailRes.json();
    assert.equal(ackFail.ok, true);
    assert.equal(ackFail.status, 'pending');

    const claim2 = await (await fetch(`${baseUrl}/api/sepay/discord-jobs/claim`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': TEST_BACKEND_API_KEY },
      body: JSON.stringify({ job_id: claim1.job_id }),
    })).json();
    assert.equal(claim2.has_job, 'true');

    const ackStrTrueRes = await fetch(`${baseUrl}/api/sepay/discord-jobs/${encodeURIComponent(claim1.job_id)}/ack`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': TEST_BACKEND_API_KEY },
      body: JSON.stringify({ ok: 'true' }),
    });
    assert.equal(ackStrTrueRes.status, 200);
    const ackStrTrue = await ackStrTrueRes.json();
    assert.equal(ackStrTrue.ok, true);
    assert.equal(ackStrTrue.status, 'done');

    // Verify route forwards accounting_only_retry flag cleanly to service layer
    const routesSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'routes', 'sepayQrRoutes.js'), 'utf8');
    assert.match(routesSrc, /accounting_only_retry/, 'sepayQrRoutes.js must forward accounting_only_retry on ack');
    assert.match(routesSrc, /accountingOnlyRetry/, 'sepayQrRoutes.js must pass accountingOnlyRetry to ackDiscordOutboxJob');
  });

  it('10. src/server.js wires migrate_sepay_qr.mjs & background loops, and .env.example lists all 11 SEPAY_* keys with empty values', () => {
    const serverSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'server.js'), 'utf8');
    const sepayMigIdx = serverSrc.indexOf("runScript('migrate_sepay_qr.mjs')");
    const triggersMigIdx = serverSrc.indexOf("runScript('migrate_v2_2_sync_triggers.mjs')");
    assert.ok(sepayMigIdx > 0, 'src/server.js must run migrate_sepay_qr.mjs inside /api/admin/migrate-local-db');
    assert.ok(sepayMigIdx < triggersMigIdx, 'migrate_sepay_qr.mjs must run right before migrate_v2_2_sync_triggers.mjs');
    assert.ok(serverSrc.includes('migrateSepayQr:'), 'migrate-local-db response must include migrateSepayQr');
    assert.ok(serverSrc.includes('startSePayQrBackgroundLoops()'), 'src/server.js must start SePay QR background loops');
    assert.ok(serverSrc.includes('stopSePayQrBackgroundLoops()'), 'src/server.js must stop SePay QR background loops on shutdown');

    const envExample = fs.readFileSync(path.join(PROJECT_ROOT, '.env.example'), 'utf8');
    const expectedKeys = [
      'SEPAY_BANK_CODE',
      'SEPAY_ACCOUNT_NUMBER',
      'SEPAY_ACCOUNT_NAME',
      'SEPAY_WEBHOOK_SECRET',
      'SEPAY_WEBHOOK_API_KEY',
      'SEPAY_WEBHOOK_AUTH_MODE',
      'SEPAY_ACCOUNTING_CHANNEL_ID',
      'SEPAY_QR_TTL_MINUTES',
      'SEPAY_BOTGHOST_WEBHOOK_URL',
      'SEPAY_BOTGHOST_WEBHOOK_KEY',
      'SEPAY_MODE',
    ];
    for (const k of expectedKeys) {
      const re = new RegExp(`^${k}=\\s*$`, 'm');
      assert.match(envExample, re, `.env.example must define ${k}= with empty value (zero real credentials)`);
    }
  });
});
