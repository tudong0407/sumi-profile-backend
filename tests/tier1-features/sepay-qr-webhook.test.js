import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import {
  maskAccountLast4,
  formatVnd,
  escapeDiscordText,
  formatVietnamTimeLabel,
  buildPendingQrMessagePayload,
  buildEditedOrderMessagePayload,
  buildChannelNoticePayload,
  buildAccountingLogPayload,
} from '../../src/services/sepayQrDiscordPayloads.js';

import {
  DEFAULT_ACCOUNTING_CHANNEL_ID,
  DEFAULT_QR_TTL_MINUTES,
  SEPAY_MIN_VND,
  SEPAY_MAX_VND,
  parseVndAmountInput,
  generateOrderCode,
  buildVietQrUrl,
  parseVietnamTransactionDate,
  verifySePayWebhookAuth,
  normalizeAccountId,
  rollbackProcessingEvent,
  getSepayConfig,
  sanitizeOptionalBotGhostField,
  createSePayQrOrder,
  bindSePayOrderMessage,
  getSePayOrderPublicStatus,
  processSePayWebhook,
  claimNextDiscordOutboxJob,
  ackDiscordOutboxJob,
  sweepExpiredSePayOrders,
  retryPendingOutboxJobs,
  setSepayServiceDepsForTest,
  startSePayQrBackgroundLoops,
  stopSePayQrBackgroundLoops,
} from '../../src/services/sepayQrService.js';

// ---------------------------------------------------------------------------
// Realistic Stateful In-Memory Supabase / PostgREST Mock Adapter
// Supports PK uniqueness (23505), conditional atomic UPDATE, eq/in/lte/is/order/limit
// ---------------------------------------------------------------------------
function createInMemorySepayDb({ failTablesOnInsert = new Set(), onBeforeExecute = null } = {}) {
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
      mode: 'many', // 'many' | 'single' | 'maybeSingle'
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

      if (typeof onBeforeExecute === 'function') {
        const injected = await onBeforeExecute({ tableName, action: state.action, payload: state.payload, filters: state.filters, tables });
        if (injected) return injected;
      }

      if (state.action === 'insert') {
        if (failTablesOnInsert.has(tableName)) {
          return { data: null, error: { code: '08006', message: 'Simulated database connection failure' } };
        }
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
        if (state.mode === 'single') return { data: inserted[0] || null, error: null };
        if (state.mode === 'maybeSingle') return { data: inserted[0] || null, error: null };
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

      // SELECT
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
    failTablesOnInsert,
    from(tableName) {
      return makeBuilder(tableName);
    },
  };
}

function signSePayPayload(rawBody, secret, timestampSec) {
  const ts = String(timestampSec);
  const rawBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
  const hex = crypto
    .createHmac('sha256', secret)
    .update(`${ts}.`)
    .update(rawBuf)
    .digest('hex');
  return {
    'X-SePay-Timestamp': ts,
    'X-SePay-Signature': `sha256=${hex}`,
  };
}

const TEST_CONFIG = Object.freeze({
  bankCode: 'MBBank',
  accountNumber: '0987659943',
  accountName: 'Lê Văn Kiệt',
  webhookSecret: 'whsec_test_super_secret_9876543210',
  webhookApiKey: 'sepay_apikey_secret_123456',
  webhookAuthMode: 'hmac',
  accountingChannelId: DEFAULT_ACCOUNTING_CHANNEL_ID,
  ttlMinutes: DEFAULT_QR_TTL_MINUTES,
  botghostWebhookUrl: 'https://api.botghost.com/webhook/000000000000000000/test_webhook_slug',
  botghostWebhookKey: 'bg_secret_webhook_key_xyz',
  mode: 'sandbox',
});

// ---------------------------------------------------------------------------
// 1. Shorthand VND Parser Tests
// ---------------------------------------------------------------------------
test('parseVndAmountInput parses all valid Vietnamese shorthand, formatted numbers, and currency suffixes', () => {
  const cases = [
    ['10k', 10000],
    ['20K', 20000],
    ['500k', 500000],
    ['1m', 1000000],
    ['2M', 2000000],
    ['1.5m', 1500000],
    ['1,5m', 1500000],
    ['1m5', 1500000],
    ['1.5k', 1500],
    ['1k5', 1500],
    ['1tr', 1000000],
    ['1tr2', 1200000],
    ['2tr5', 2500000],
    ['2tr', 2000000],
    ['50.000', 50000],
    ['1.200.000', 1200000],
    ['500,000', 500000],
    ['1.500', 1500],
    ['10000', 10000],
    ['25000đ', 25000],
    ['100k vnd', 100000],
    ['100k vnđ', 100000],
    ['  1.5m  vnđ  ', 1500000],
    ['1000', SEPAY_MIN_VND],
    ['499999999', SEPAY_MAX_VND],
    [50000, 50000],
  ];

  for (const [input, expected] of cases) {
    const res = parseVndAmountInput(input);
    assert.equal(res.ok, true, `Expected valid parse for ${JSON.stringify(input)}, got ${JSON.stringify(res)}`);
    assert.equal(res.amount, expected, `Wrong amount for ${JSON.stringify(input)}`);
  }
});

test('parseVndAmountInput rejects out-of-range, negative, fractional, malformed, and unresolved BotGhost inputs', () => {
  const badInputs = [
    '0',
    '-10k',
    '-50000',
    '500',
    '999',
    '500000000',
    '500m',
    '1.2345k',
    '1k2345',
    '1.5',
    '100.50',
    '1.200,000',
    'abc',
    '',
    '   ',
    '10k20k',
    '10k 20k',
    '{option_so_tien}',
    null,
    undefined,
    NaN,
    1234.5,
  ];

  for (const input of badInputs) {
    const res = parseVndAmountInput(input);
    assert.equal(res.ok, false, `Expected failure for ${JSON.stringify(input)}, got ${JSON.stringify(res)}`);
    assert.ok(typeof res.error === 'string' && res.error.length > 0);
    assert.ok(typeof res.message === 'string' && res.message.length > 0);
  }
});

// ---------------------------------------------------------------------------
// 2. BotGhost Optional Field Sanitizer, Order Code & VietQR URL Tests
// ---------------------------------------------------------------------------
test('sanitizeOptionalBotGhostField treats blank, nullish strings, and unresolved BotGhost vars as null', () => {
  assert.equal(sanitizeOptionalBotGhostField(''), null);
  assert.equal(sanitizeOptionalBotGhostField('   '), null);
  assert.equal(sanitizeOptionalBotGhostField('null'), null);
  assert.equal(sanitizeOptionalBotGhostField('UNDEFINED'), null);
  assert.equal(sanitizeOptionalBotGhostField('{option_channel}'), null);
  assert.equal(sanitizeOptionalBotGhostField('{option_ghi_chu}'), null);
  assert.equal(sanitizeOptionalBotGhostField('{user_id}'), null);
  assert.equal(sanitizeOptionalBotGhostField('{unknown_placeholder}'), null);
  assert.equal(sanitizeOptionalBotGhostField('Gói VIP tháng 12'), 'Gói VIP tháng 12');
  assert.equal(sanitizeOptionalBotGhostField('1528273401938972744'), '1528273401938972744');
});

test('generateOrderCode always matches ^SDCK[0-9]{16}$ and stays unique across 100 calls', () => {
  const seen = new Set();
  for (let i = 0; i < 100; i += 1) {
    const code = generateOrderCode(new Date('2026-12-16T15:30:00.000Z'));
    assert.match(code, /^SDCK[0-9]{16}$/);
    seen.add(code);
  }
  assert.equal(seen.size, 100);
});

test('createSePayQrOrder retries on DB 23505 PK collision and succeeds on non-colliding code', async () => {
  const db = createInMemorySepayDb();
  const collidingCode = 'SDCK2612160000000001';
  const winningCode = 'SDCK2612160000000002';
  // Pre-seed colliding order
  db.tables.sepay_qr_orders.set(collidingCode, { order_code: collidingCode });

  let calls = 0;
  const res = await createSePayQrOrder(
    {
      so_tien: '500k',
      guild_id: '1026096141273661450',
      channel_id: '111111111111111111',
      option_channel: '{option_channel}',
      ghi_chu: '{option_ghi_chu}',
      staff_id: '757091869183311872',
    },
    {
      db,
      config: TEST_CONFIG,
      now: () => Date.parse('2026-12-16T15:30:00.000Z'),
      generateOrderCode: () => {
        calls += 1;
        return calls <= 2 ? collidingCode : winningCode;
      },
    },
  );

  assert.equal(res.ok, true);
  assert.equal(res.success, true);
  assert.equal(calls, 3);
  assert.equal(res.order_code, winningCode);
  assert.equal(res.amount, 500000);
  assert.equal(res.amount_formatted, '500.000 VND');
  assert.equal(res.account_last4, '****9943');
  assert.equal(res.target_channel_id, '111111111111111111');
  assert.equal(res.note, '');
  assert.equal(res.expires_at, '2026-12-16T16:00:00.000Z');
  assert.equal(res.expires_at_unix, Math.floor(Date.parse('2026-12-16T16:00:00.000Z') / 1000));
  assert.equal('account_number' in res, false, 'Top-level BotGhost response must NOT expose full account_number');
  assert.ok(res.qr_url.startsWith('https://vietqr.app/img?'));
  assert.equal(JSON.parse(res.discord_message_payload_json).flags, 32768);
});

test('buildVietQrUrl formats exact vietqr.app URL with orderCode at start of des', () => {
  const url = buildVietQrUrl({
    bankCode: 'MBBank',
    accountNumber: '0987659943',
    amount: 500000,
    orderCode: 'SDCK2612161234567890',
  });
  const parsed = new URL(url);
  assert.equal(parsed.origin + parsed.pathname, 'https://vietqr.app/img');
  assert.equal(parsed.searchParams.get('acc'), '0987659943');
  assert.equal(parsed.searchParams.get('bank'), 'MBBank');
  assert.equal(parsed.searchParams.get('amount'), '500000');
  assert.equal(parsed.searchParams.get('des'), 'SDCK2612161234567890');
  assert.equal(parsed.searchParams.get('template'), 'compact');
});

// ---------------------------------------------------------------------------
// 3. Vietnam Timezone (UTC+7) Parsing & Formatting Tests
// ---------------------------------------------------------------------------
test('parseVietnamTransactionDate parses naive Vietnam time explicitly as UTC+7', () => {
  const dt = parseVietnamTransactionDate('2026-12-16 22:30:00');
  assert.ok(dt instanceof Date);
  assert.equal(dt.toISOString(), '2026-12-16T15:30:00.000Z');
  assert.equal(formatVietnamTimeLabel(dt), '22:30:00 16/12/2026 (UTC+7)');

  // Boundary: 22:59:59 UTC+7 === 15:59:59Z (1s before 16:00:00Z expiry)
  const beforeExpiry = parseVietnamTransactionDate('2026-12-16 22:59:59');
  assert.equal(beforeExpiry.toISOString(), '2026-12-16T15:59:59.000Z');

  // Invalid date rejected
  assert.equal(parseVietnamTransactionDate('2026-02-31 10:00:00'), null);
  assert.equal(parseVietnamTransactionDate('not-a-date'), null);
  assert.equal(parseVietnamTransactionDate(''), null);
});

// ---------------------------------------------------------------------------
// 4. SePay Webhook Security Verification (HMAC-SHA256 & ApiKey, Fail-Closed)
// ---------------------------------------------------------------------------
test('verifySePayWebhookAuth verifies raw-byte HMAC-SHA256, rejects tampered bytes, missing secret, and timestamp skew', () => {
  const nowMs = Date.parse('2026-12-16T15:35:00.000Z');
  const nowSec = Math.floor(nowMs / 1000);
  const rawJson = '{"id":1001,"code":"SDCK2612160000000001","transferAmount":100000}';
  const headers = signSePayPayload(rawJson, TEST_CONFIG.webhookSecret, nowSec);

  // Valid HMAC (lowercase hex)
  const okRes = verifySePayWebhookAuth({ headers, rawBody: Buffer.from(rawJson, 'utf8'), config: TEST_CONFIG, nowMs });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.mode, 'hmac');

  // Valid HMAC (uppercase hex)
  const upperHeaders = {
    ...headers,
    'X-SePay-Signature': headers['X-SePay-Signature'].replace(/^sha256=/, (p) => p)
      .slice(0, 7) + headers['X-SePay-Signature'].slice(7).toUpperCase(),
  };
  assert.equal(verifySePayWebhookAuth({ headers: upperHeaders, rawBody: rawJson, config: TEST_CONFIG, nowMs }).ok, true);

  // Tampered whitespace (same parsed JSON, different raw bytes) -> MUST FAIL 401
  const tamperedRaw = '{"id": 1001, "code": "SDCK2612160000000001", "transferAmount": 100000}';
  assert.equal(verifySePayWebhookAuth({ headers, rawBody: tamperedRaw, config: TEST_CONFIG, nowMs }).ok, false);

  // Fail-closed when secret is empty or missing
  assert.equal(
    verifySePayWebhookAuth({ headers, rawBody: rawJson, config: { ...TEST_CONFIG, webhookSecret: '' }, nowMs }).ok,
    false,
  );
  assert.equal(
    verifySePayWebhookAuth({ headers, rawBody: rawJson, config: { webhookAuthMode: 'hmac' }, nowMs }).ok,
    false,
  );

  // Timestamp skew > 300s old and > 300s future
  const oldHeaders = signSePayPayload(rawJson, TEST_CONFIG.webhookSecret, nowSec - 301);
  assert.equal(verifySePayWebhookAuth({ headers: oldHeaders, rawBody: rawJson, config: TEST_CONFIG, nowMs }).ok, false);

  const futureHeaders = signSePayPayload(rawJson, TEST_CONFIG.webhookSecret, nowSec + 301);
  assert.equal(verifySePayWebhookAuth({ headers: futureHeaders, rawBody: rawJson, config: TEST_CONFIG, nowMs }).ok, false);

  // Exact boundary 300s passes
  const edgeHeaders = signSePayPayload(rawJson, TEST_CONFIG.webhookSecret, nowSec - 300);
  assert.equal(verifySePayWebhookAuth({ headers: edgeHeaders, rawBody: rawJson, config: TEST_CONFIG, nowMs }).ok, true);

  // Non-numeric timestamp fails
  assert.equal(
    verifySePayWebhookAuth({
      headers: { 'X-SePay-Timestamp': 'abc', 'X-SePay-Signature': headers['X-SePay-Signature'] },
      rawBody: rawJson,
      config: TEST_CONFIG,
      nowMs,
    }).ok,
    false,
  );
});

test('verifySePayWebhookAuth supports apikey mode with constant-time compare and fail-closed on empty key', () => {
  const apiCfg = { ...TEST_CONFIG, webhookAuthMode: 'apikey' };
  const rawJson = '{"id":1001}';

  assert.equal(
    verifySePayWebhookAuth({
      headers: { Authorization: `Apikey ${TEST_CONFIG.webhookApiKey}` },
      rawBody: rawJson,
      config: apiCfg,
    }).ok,
    true,
  );
  assert.equal(
    verifySePayWebhookAuth({
      headers: { authorization: `apikey ${TEST_CONFIG.webhookApiKey}` },
      rawBody: rawJson,
      config: apiCfg,
    }).ok,
    true,
  );
  assert.equal(
    verifySePayWebhookAuth({
      headers: { Authorization: 'Apikey wrong_key' },
      rawBody: rawJson,
      config: apiCfg,
    }).ok,
    false,
  );
  assert.equal(
    verifySePayWebhookAuth({
      headers: { Authorization: `Apikey ${TEST_CONFIG.webhookApiKey}` },
      rawBody: rawJson,
      config: { ...apiCfg, webhookApiKey: '' },
    }).ok,
    false,
  );
  // Apikey header rejected in HMAC mode
  assert.equal(
    verifySePayWebhookAuth({
      headers: { Authorization: `Apikey ${TEST_CONFIG.webhookApiKey}` },
      rawBody: rawJson,
      config: TEST_CONFIG,
    }).ok,
    false,
  );
});

// ---------------------------------------------------------------------------
// 5. Discord Payload Builders (Components V2, Masking, Sanitization, Zero QR on Edited)
// ---------------------------------------------------------------------------
test('Discord payload builders format pending QR, strip QR on edited states, mask account, and sanitize mentions/backticks', () => {
  assert.equal(maskAccountLast4('0987659943'), '****9943');
  assert.equal(maskAccountLast4(''), '****');
  assert.equal(formatVnd(1200000), '1.200.000 VND');

  const sanitized = escapeDiscordText('Hello @everyone @here <@&123456789> ```js\nalert(1)\n```');
  assert.equal(sanitized.includes('@everyone'), false);
  assert.equal(sanitized.includes('@here'), false);
  assert.equal(sanitized.includes('<@&123456789>'), false);
  assert.equal(sanitized.includes('```'), false);

  const sampleOrder = {
    order_code: 'SDCK2612161234567890',
    guild_id: '1026096141273661450',
    channel_id: '111111111111111111',
    message_id: '222222222222222222',
    staff_id: '757091869183311872',
    note: 'Đơn của @everyone ```test```',
    bank_code: 'MBBank',
    account_number: '0987659943',
    account_name: 'Lê Văn Kiệt',
    expected_amount: 100000,
    status: 'pending',
    qr_url: 'https://vietqr.app/img?acc=0987659943&bank=MBBank&amount=100000&des=SDCK2612161234567890&template=qronly',
    expires_at: '2026-12-16T16:00:00.000Z',
  };

  // Pending QR payload
  const pending = buildPendingQrMessagePayload(sampleOrder);
  assert.equal(pending.flags, 32768);
  assert.equal(pending.components[0].type, 17);
  assert.equal(pending.components[0].accent_color, 0x3b82f6);
  const gallery = pending.components[0].components.find((c) => c.type === 12);
  assert.ok(gallery, 'Pending card must include Media Gallery (type 12)');
  assert.equal(gallery.items[0].media.url, sampleOrder.qr_url);
  assert.equal('description' in gallery.items[0], false, 'Pending card gallery must omit ALT description');
  const pendingStr = JSON.stringify(pending);
  assert.match(pendingStr, /<t:\d+:R>/);
  assert.equal(pendingStr.includes('@everyone'), false);
  assert.equal(pendingStr.includes('```test```'), false, 'Untrusted triple backticks in note must be neutralized');
  assert.ok(pendingStr.includes('```\\nSDCK2612161234567890\\n```'), 'Pending card must wrap NDCK in a fenced codeblock');

  // Edited cards across all 4 states: MUST NOT contain type:12, vietqr.app, full account, or reference code
  const expectedColors = {
    paid: 0x22c55e,
    amount_mismatch: 0xf59e0b,
    paid_late: 0xf59e0b,
    expired: 0xef4444,
  };
  for (const [evType, color] of Object.entries(expectedColors)) {
    const edited = buildEditedOrderMessagePayload(sampleOrder, {
      event_type: evType,
      transfer_amount: evType === 'amount_mismatch' ? 80000 : 100000,
      reference_code: 'FT26350@everyone```999',
      transaction_date_utc: '2026-12-16T15:40:00.000Z',
    });
    assert.equal(edited.flags, 32768);
    assert.equal(edited.components[0].type, 17);
    assert.equal(edited.components[0].accent_color, color);
    assert.equal(
      edited.components[0].components.some((c) => c.type === 12),
      false,
      `Edited ${evType} card must NOT include Media Gallery`,
    );
    const editedStr = JSON.stringify(edited);
    assert.equal(editedStr.includes('vietqr.app'), false, `Edited ${evType} card must NOT include QR URL`);
    assert.equal(editedStr.includes('0987659943'), false, `Edited ${evType} card must NOT expose full account`);
    assert.equal(editedStr.includes('@everyone'), false);
    assert.equal(editedStr.includes('```'), false);
    assert.equal(editedStr.includes('Tài khoản nhận'), false);
    assert.equal(editedStr.includes('Mã tham chiếu'), false);
  }

  // Channel notices & accounting logs (all upgraded to Components V2)
  assert.equal(buildChannelNoticePayload(sampleOrder, { event_type: 'expired' }), null);
  assert.equal(buildChannelNoticePayload(sampleOrder, { event_type: 'duplicate_payment' }), null);
  assert.equal(buildAccountingLogPayload(sampleOrder, { event_type: 'expired' }), null);

  const paidNotice = buildChannelNoticePayload(sampleOrder, {
    event_type: 'paid',
    transfer_amount: 100000,
    reference_code: 'FT123456',
    transaction_date_utc: '2026-12-16T15:40:00.000Z',
  });
  assert.equal(paidNotice.flags, 32768);
  assert.equal(paidNotice.components[0].type, 17);
  assert.ok(JSON.stringify(paidNotice).includes('<@757091869183311872>'));
  assert.deepEqual(paidNotice.allowed_mentions.users, ['757091869183311872']);
  assert.equal(JSON.stringify(paidNotice).includes('0987659943'), false);

  const acctLog = buildAccountingLogPayload(sampleOrder, {
    event_type: 'paid',
    transfer_amount: 100000,
    reference_code: 'FT123456',
    sepay_tx_id: '90001',
    gateway: 'MBBank',
    transaction_date_utc: '2026-12-16T15:40:00.000Z',
  });
  assert.equal(acctLog.flags, 32768);
  assert.equal(acctLog.components[0].type, 17);
  const acctStr = JSON.stringify(acctLog);
  assert.equal(acctStr.includes('0987659943'), false);
  assert.equal(acctStr.includes('<#111111111111111111>'), true);
  assert.equal(acctStr.includes('<@757091869183311872>'), true);
  assert.equal(acctStr.includes('90001'), true);
});

// ---------------------------------------------------------------------------
// 6. Full Webhook Processing Matrix + Replay + Parallel Race + Privacy Logs
// ---------------------------------------------------------------------------
test('processSePayWebhook handles exact paid match, replay idempotency, and zero PII/secrets in logs', async () => {
  const db = createInMemorySepayDb();
  const triggers = [];
  const logs = [];
  const spyLogger = {
    log: (...args) => logs.push(args.join(' ')),
    warn: (...args) => logs.push(args.join(' ')),
    error: (...args) => logs.push(args.join(' ')),
  };

  const createdMs = Date.parse('2026-12-16T15:30:00.000Z');
  const orderRes = await createSePayQrOrder(
    {
      so_tien: '100k',
      guild_id: '1026096141273661450',
      channel_id: '111111111111111111',
      staff_id: '757091869183311872',
      ghi_chu: 'Nạp gói test',
    },
    { db, config: TEST_CONFIG, now: () => createdMs, logger: spyLogger },
  );
  await bindSePayOrderMessage(
    orderRes.order_code,
    { channelId: '111111111111111111', messageId: '222222222222222222' },
    { db, config: TEST_CONFIG, now: () => createdMs + 1000, logger: spyLogger },
  );

  const webhookMs = Date.parse('2026-12-16T15:40:00.000Z'); // 22:40:00 UTC+7 (inside 30m)
  const payload = {
    id: 90001,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:40:00',
    accountNumber: '0987659943',
    code: orderRes.order_code.toLowerCase(), // verify case-insensitive code match
    content: 'NGUYEN VAN SECRET 0909123456 chuyen tien ' + orderRes.order_code,
    transferType: 'in',
    transferAmount: 100000,
    referenceCode: 'FT26350999888',
    description: 'Memo rieng tu bi mat',
  };
  const rawBody = JSON.stringify(payload);
  const headers = signSePayPayload(rawBody, TEST_CONFIG.webhookSecret, Math.floor(webhookMs / 1000));

  const deps = {
    db,
    config: TEST_CONFIG,
    now: () => webhookMs,
    logger: spyLogger,
    triggerBotGhost: async (jobMeta) => {
      triggers.push(jobMeta);
    },
  };

  // First delivery -> paid (200 { success: true })
  const res1 = await processSePayWebhook({ headers, rawBody, body: payload }, deps);
  assert.equal(res1.httpStatus, 200);
  assert.deepEqual(res1.body, { success: true });
  assert.deepEqual(Object.keys(res1.body), ['success']);

  const storedOrder = db.tables.sepay_qr_orders.get(orderRes.order_code);
  assert.equal(storedOrder.status, 'paid');
  assert.equal(storedOrder.paid_amount, 100000);
  assert.equal(storedOrder.sepay_tx_id, '90001');
  assert.equal(storedOrder.reference_code, 'FT26350999888');
  assert.equal(storedOrder.paid_at, '2026-12-16T15:40:00.000Z');

  assert.equal(db.tables.sepay_discord_outbox.size, 1);
  assert.equal(triggers.length, 1);
  const outboxJob = [...db.tables.sepay_discord_outbox.values()][0];
  assert.equal(outboxJob.event_type, 'paid');
  assert.equal(outboxJob.accounting_channel_id, DEFAULT_ACCOUNTING_CHANNEL_ID);
  assert.equal(JSON.stringify(outboxJob.edit_payload).includes('vietqr.app'), false);
  assert.equal(outboxJob.accounting_payload.flags, 32768);
  assert.equal(JSON.stringify(outboxJob.accounting_payload).includes('0987659943'), false);

  // Public status check: zero PII
  const pubStatus = await getSePayOrderPublicStatus(orderRes.order_code, deps);
  assert.equal(pubStatus.ok, true);
  assert.equal(pubStatus.status, 'paid');
  assert.equal(pubStatus.amount_due, 0);
  assert.equal('account_number' in pubStatus, false);
  assert.equal('note' in pubStatus, false);

  // Replay exact same sepay_tx_id -> repeats { success: true } with ZERO new outbox jobs/triggers
  const resReplay = await processSePayWebhook({ headers, rawBody, body: payload }, deps);
  assert.equal(resReplay.httpStatus, 200);
  assert.deepEqual(resReplay.body, { success: true });
  assert.equal(db.tables.sepay_discord_outbox.size, 1);
  assert.equal(triggers.length, 1);

  // Verify ZERO PII / secrets leaked to logs
  const allLogs = logs.join('\n');
  for (const forbidden of [
    '0987659943',
    'NGUYEN VAN SECRET',
    '0909123456',
    'Memo rieng tu bi mat',
    TEST_CONFIG.webhookSecret,
    TEST_CONFIG.webhookApiKey,
    TEST_CONFIG.botghostWebhookKey,
    headers['X-SePay-Signature'],
  ]) {
    assert.equal(allLogs.includes(forbidden), false, `Forbidden secret/PII leaked into logs: ${forbidden}`);
  }
});

test('processSePayWebhook parallel race for same pending order yields exactly ONE paid and ONE duplicate_payment', async () => {
  const db = createInMemorySepayDb();
  const triggers = [];
  const createdMs = Date.parse('2026-12-16T15:30:00.000Z');
  const orderRes = await createSePayQrOrder(
    { so_tien: '200k', guild_id: '1026096141273661450', channel_id: '111', staff_id: '757091869183311872' },
    { db, config: TEST_CONFIG, now: () => createdMs },
  );
  await bindSePayOrderMessage(orderRes.order_code, { channelId: '111', messageId: '222' }, { db, config: TEST_CONFIG });

  const webhookMs = Date.parse('2026-12-16T15:35:00.000Z');
  const makeReq = (txId) => {
    const body = {
      id: txId,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:35:00',
      accountNumber: '0987659943',
      code: orderRes.order_code,
      transferType: 'in',
      transferAmount: 200000,
      referenceCode: `FT-${txId}`,
    };
    const rawBody = JSON.stringify(body);
    const headers = signSePayPayload(rawBody, TEST_CONFIG.webhookSecret, Math.floor(webhookMs / 1000));
    return { headers, rawBody, body };
  };

  const deps = {
    db,
    config: TEST_CONFIG,
    now: () => webhookMs,
    triggerBotGhost: async (m) => triggers.push(m),
  };

  const [r1, r2] = await Promise.all([
    processSePayWebhook(makeReq(50001), deps),
    processSePayWebhook(makeReq(50002), deps),
  ]);

  assert.equal(r1.httpStatus, 200);
  assert.equal(r2.httpStatus, 200);
  const successes = [r1.body.success, r2.body.success].filter(Boolean);
  const failures = [r1.body.success, r2.body.success].filter((v) => v === false);
  assert.equal(successes.length, 1, 'Exactly ONE parallel tx must win paid');
  assert.equal(failures.length, 1, 'Second parallel tx must return success: false');

  const outboxJobs = [...db.tables.sepay_discord_outbox.values()];
  const paidJobs = outboxJobs.filter((j) => j.event_type === 'paid');
  const dupJobs = outboxJobs.filter((j) => j.event_type === 'duplicate_payment');
  assert.equal(paidJobs.length, 1);
  assert.equal(dupJobs.length, 1);
  assert.equal(dupJobs[0].edit_payload, null, 'duplicate_payment must NOT overwrite paid QR card');
  assert.equal(dupJobs[0].channel_notice_payload, null);
  assert.ok(dupJobs[0].accounting_payload, 'duplicate_payment must alert accounting channel');
});

test('processSePayWebhook handles underpayment, overpayment, late payment (UTC+7), unmatched/no-content-regex, wrong account, outgoing, and DB failure 500', async () => {
  const db = createInMemorySepayDb();
  const createdMs = Date.parse('2026-12-16T15:30:00.000Z'); // expires 16:00:00Z (23:00:00 UTC+7)
  const orderRes = await createSePayQrOrder(
    { so_tien: '100k', guild_id: '1026096141273661450', channel_id: '111', staff_id: '757091869183311872' },
    { db, config: TEST_CONFIG, now: () => createdMs },
  );
  await bindSePayOrderMessage(orderRes.order_code, { channelId: '111', messageId: '222' }, { db, config: TEST_CONFIG });

  const sendWebhook = async (body, nowMsOverride = Date.parse('2026-12-16T15:40:00.000Z'), dbOverride = db) => {
    const rawBody = JSON.stringify(body);
    const headers = signSePayPayload(rawBody, TEST_CONFIG.webhookSecret, Math.floor(nowMsOverride / 1000));
    return processSePayWebhook(
      { headers, rawBody, body },
      { db: dbOverride, config: TEST_CONFIG, now: () => nowMsOverride, triggerBotGhost: async () => {} },
    );
  };

  // 1. Outgoing transfer -> success: false, order untouched, no outbox
  const outRes = await sendWebhook({
    id: 70001,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:40:00',
    accountNumber: '0987659943',
    code: orderRes.order_code,
    transferType: 'out',
    transferAmount: 100000,
  });
  assert.equal(outRes.httpStatus, 200);
  assert.deepEqual(outRes.body, { success: false });
  assert.equal(db.tables.sepay_qr_orders.get(orderRes.order_code).status, 'pending');
  assert.equal(db.tables.sepay_discord_outbox.size, 0);

  // 2. Wrong receiving account -> success: false, order untouched, no outbox
  const wrongAccRes = await sendWebhook({
    id: 70002,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:40:00',
    accountNumber: '9999990000',
    code: orderRes.order_code,
    transferType: 'in',
    transferAmount: 100000,
  });
  assert.equal(wrongAccRes.httpStatus, 200);
  assert.deepEqual(wrongAccRes.body, { success: false });
  assert.equal(db.tables.sepay_webhook_events.get('70002').outcome, 'wrong_account');
  assert.equal(db.tables.sepay_discord_outbox.size, 0);

  // 3. Empty code EVEN IF content contains valid order_code -> NEVER regex-parse content!
  const noCodeRes = await sendWebhook({
    id: 70003,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:40:00',
    accountNumber: '0987659943',
    code: null,
    content: `Khach chuyen khoan ${orderRes.order_code}`,
    transferType: 'in',
    transferAmount: 100000,
  });
  assert.equal(noCodeRes.httpStatus, 200);
  assert.deepEqual(noCodeRes.body, { success: false });
  assert.equal(db.tables.sepay_webhook_events.get('70003').outcome, 'unmatched');
  assert.equal(db.tables.sepay_qr_orders.get(orderRes.order_code).status, 'pending');
  assert.equal(db.tables.sepay_discord_outbox.size, 0);

  // 4. Underpayment (80,000 for 100,000) -> success: false, order stays pending, amount_mismatch outbox
  const underRes = await sendWebhook({
    id: 70004,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:40:00',
    accountNumber: '0987659943',
    code: orderRes.order_code,
    transferType: 'in',
    transferAmount: 80000,
    referenceCode: 'FT-UNDER',
  });
  assert.equal(underRes.httpStatus, 200);
  assert.deepEqual(underRes.body, { success: false });
  assert.equal(db.tables.sepay_qr_orders.get(orderRes.order_code).status, 'pending');
  assert.equal(db.tables.sepay_webhook_events.get('70004').outcome, 'amount_mismatch');
  assert.equal(db.tables.sepay_discord_outbox.size, 1);

  // Replay of failed amount_mismatch repeats { success: false } without new outbox
  const underReplay = await sendWebhook({
    id: 70004,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:40:00',
    accountNumber: '0987659943',
    code: orderRes.order_code,
    transferType: 'in',
    transferAmount: 80000,
    referenceCode: 'FT-UNDER',
  });
  assert.deepEqual(underReplay.body, { success: false });
  assert.equal(db.tables.sepay_discord_outbox.size, 1);

  // 5. Overpayment (120,000 for 100,000) -> success: false, order stays pending, amount_mismatch outbox
  const overRes = await sendWebhook({
    id: 70005,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:41:00',
    accountNumber: '0987659943',
    code: orderRes.order_code,
    transferType: 'in',
    transferAmount: 120000,
    referenceCode: 'FT-OVER',
  });
  assert.equal(overRes.httpStatus, 200);
  assert.deepEqual(overRes.body, { success: false });
  assert.equal(db.tables.sepay_qr_orders.get(orderRes.order_code).status, 'pending');
  assert.equal(db.tables.sepay_discord_outbox.size, 2);

  // 6. Late payment: 23:00:01 UTC+7 === 16:00:01Z (1 second AFTER expires_at 16:00:00Z!)
  const lateRes = await sendWebhook(
    {
      id: 70006,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 23:00:01',
      accountNumber: '0987659943',
      code: orderRes.order_code,
      transferType: 'in',
      transferAmount: 100000,
      referenceCode: 'FT-LATE',
    },
    Date.parse('2026-12-16T16:00:02.000Z'),
  );
  assert.equal(lateRes.httpStatus, 200);
  assert.deepEqual(lateRes.body, { success: false });
  assert.equal(db.tables.sepay_qr_orders.get(orderRes.order_code).status, 'paid_late');
  assert.equal(db.tables.sepay_webhook_events.get('70006').outcome, 'paid_late');
  const lateJob = [...db.tables.sepay_discord_outbox.values()].find((j) => j.event_type === 'paid_late');
  assert.ok(lateJob);
  assert.equal(JSON.stringify(lateJob.edit_payload).includes('vietqr.app'), false);

  // 7. DB failure before storing event -> 500 so SePay retries
  const brokenDb = createInMemorySepayDb({ failTablesOnInsert: new Set(['sepay_webhook_events']) });
  const errRes = await sendWebhook(
    {
      id: 70007,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:45:00',
      accountNumber: '0987659943',
      code: orderRes.order_code,
      transferType: 'in',
      transferAmount: 100000,
    },
    Date.parse('2026-12-16T15:45:00.000Z'),
    brokenDb,
  );
  assert.equal(errRes.httpStatus, 500);
  assert.deepEqual(errRes.body, { success: false });
});

// ---------------------------------------------------------------------------
// 7. Webhook-Before-Bind Race Condition Tests
// ---------------------------------------------------------------------------
test('bindSePayOrderMessage backfills message_id onto pending outbox job when webhook paid before bind', async () => {
  const db = createInMemorySepayDb();
  const triggers = [];
  const createdMs = Date.parse('2026-12-16T15:30:00.000Z');
  const deps = {
    db,
    config: TEST_CONFIG,
    now: () => createdMs + 2000,
    triggerBotGhost: async (m) => triggers.push(m),
  };

  const orderRes = await createSePayQrOrder(
    { so_tien: '50k', guild_id: '1026096141273661450', channel_id: '111', staff_id: '757091869183311872' },
    { db, config: TEST_CONFIG, now: () => createdMs },
  );

  // Webhook arrives BEFORE bindSePayOrderMessage!
  const body = {
    id: 80001,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:30:02',
    accountNumber: '0987659943',
    code: orderRes.order_code,
    transferType: 'in',
    transferAmount: 50000,
    referenceCode: 'FT-FAST',
  };
  const rawBody = JSON.stringify(body);
  const headers = signSePayPayload(rawBody, TEST_CONFIG.webhookSecret, Math.floor((createdMs + 2000) / 1000));
  const whRes = await processSePayWebhook({ headers, rawBody, body }, deps);
  assert.equal(whRes.httpStatus, 200);
  assert.deepEqual(whRes.body, { success: true });

  const jobBeforeBind = [...db.tables.sepay_discord_outbox.values()][0];
  assert.equal(jobBeforeBind.message_id, null);

  // Now BotGhost finishes posting QR and binds message_id
  const bindRes = await bindSePayOrderMessage(
    orderRes.order_code,
    { channelId: '111', messageId: '999888777666' },
    deps,
  );
  assert.equal(bindRes.ok, true);
  assert.equal(bindRes.triggered_edit, true);
  assert.equal(triggers.length, 2);

  // Claiming the outbox job now has message_id and has_edit: 'true'
  const claimed = await claimNextDiscordOutboxJob({}, deps);
  assert.equal(claimed.has_job, 'true');
  assert.equal(claimed.message_id, '999888777666');
  assert.equal(claimed.has_edit, 'true');
  assert.equal(claimed.has_channel_notice, 'true');
  assert.equal(claimed.has_accounting_log, 'true');
});

test('bindSePayOrderMessage creates edit-only outbox job if initial paid job already finished while message_id was null', async () => {
  const db = createInMemorySepayDb();
  const triggers = [];
  const createdMs = Date.parse('2026-12-16T15:30:00.000Z');
  const deps = {
    db,
    config: TEST_CONFIG,
    now: () => createdMs + 2000,
    triggerBotGhost: async (m) => triggers.push(m),
  };

  const orderRes = await createSePayQrOrder(
    { so_tien: '50k', guild_id: '1026096141273661450', channel_id: '111', staff_id: '757091869183311872' },
    { db, config: TEST_CONFIG, now: () => createdMs },
  );

  const body = {
    id: 80002,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:30:02',
    accountNumber: '0987659943',
    code: orderRes.order_code,
    transferType: 'in',
    transferAmount: 50000,
    referenceCode: 'FT-FAST-2',
  };
  const rawBody = JSON.stringify(body);
  const headers = signSePayPayload(rawBody, TEST_CONFIG.webhookSecret, Math.floor((createdMs + 2000) / 1000));
  await processSePayWebhook({ headers, rawBody, body }, deps);

  // BotGhost claims & finishes the first job while message_id is null
  const firstClaim = await claimNextDiscordOutboxJob({}, deps);
  assert.equal(firstClaim.has_job, 'true');
  assert.equal(firstClaim.has_edit, 'false');
  assert.equal(firstClaim.has_channel_notice, 'true');
  assert.equal(firstClaim.has_accounting_log, 'true');
  await ackDiscordOutboxJob(firstClaim.job_id, { ok: true }, deps);

  // Now bind arrives late -> must enqueue edit-only job (NO duplicate notice/accounting)
  const bindRes = await bindSePayOrderMessage(
    orderRes.order_code,
    { channelId: '111', messageId: '555444333222' },
    deps,
  );
  assert.equal(bindRes.ok, true);
  assert.equal(bindRes.triggered_edit, true);

  const secondClaim = await claimNextDiscordOutboxJob({}, deps);
  assert.equal(secondClaim.has_job, 'true');
  assert.equal(secondClaim.message_id, '555444333222');
  assert.equal(secondClaim.has_edit, 'true');
  assert.equal(secondClaim.has_channel_notice, 'false');
  assert.equal(secondClaim.has_accounting_log, 'false');
});

// ---------------------------------------------------------------------------
// 8. Expiry Sweeper, Dual-Node Active Writer Guard, Outbox Ack & Retry
// ---------------------------------------------------------------------------
test('sweepExpiredSePayOrders expires overdue pending orders atomically and respects dual-node activeWriter', async () => {
  const db = createInMemorySepayDb();
  const triggers = [];
  const t0 = Date.parse('2026-12-16T15:00:00.000Z'); // expires 15:30:00Z
  const tFresh = Date.parse('2026-12-16T15:25:00.000Z'); // expires 15:55:00Z

  const overdue = await createSePayQrOrder(
    { so_tien: '10k', guild_id: '1026096141273661450', channel_id: '111', staff_id: '757091869183311872' },
    { db, config: TEST_CONFIG, now: () => t0 },
  );
  await bindSePayOrderMessage(overdue.order_code, { channelId: '111', messageId: 'msg-overdue' }, { db, config: TEST_CONFIG });

  const fresh = await createSePayQrOrder(
    { so_tien: '20k', guild_id: '1026096141273661450', channel_id: '111', staff_id: '757091869183311872' },
    { db, config: TEST_CONFIG, now: () => tFresh },
  );

  // Non-active writer node MUST skip cleanly
  const skipped = await sweepExpiredSePayOrders({
    db,
    config: TEST_CONFIG,
    now: () => Date.parse('2026-12-16T15:31:00.000Z'),
    getControlState: () => ({ activeWriter: 'legacy' }),
    getNodeRole: () => 'tuf',
    triggerBotGhost: async (m) => triggers.push(m),
  });
  assert.equal(skipped.expiredCount, 0);
  assert.equal(skipped.skipped, true);
  assert.equal(db.tables.sepay_qr_orders.get(overdue.order_code).status, 'pending');

  // Active writer runs sweep
  const swept = await sweepExpiredSePayOrders({
    db,
    config: TEST_CONFIG,
    now: () => Date.parse('2026-12-16T15:31:00.000Z'),
    getControlState: () => ({ activeWriter: 'tuf' }),
    getNodeRole: () => 'tuf',
    triggerBotGhost: async (m) => triggers.push(m),
  });
  assert.equal(swept.expiredCount, 1);
  assert.equal(swept.jobsCreated, 1);
  assert.equal(db.tables.sepay_qr_orders.get(overdue.order_code).status, 'expired');
  assert.equal(db.tables.sepay_qr_orders.get(fresh.order_code).status, 'pending');

  const expJob = [...db.tables.sepay_discord_outbox.values()][0];
  assert.equal(expJob.event_type, 'expired');
  assert.equal(expJob.channel_notice_payload, null);
  assert.equal(expJob.accounting_payload, null);
  assert.equal(JSON.stringify(expJob.edit_payload).includes('vietqr.app'), false);
});

test('ackDiscordOutboxJob handles backoff retries, max attempts failure, and retryPendingOutboxJobs reclaims stale claims', async () => {
  const db = createInMemorySepayDb();
  const triggers = [];
  let currentMs = Date.parse('2026-12-16T15:30:00.000Z');
  const deps = {
    db,
    config: TEST_CONFIG,
    now: () => currentMs,
    getControlState: () => ({ activeWriter: 'tuf' }),
    getNodeRole: () => 'tuf',
    triggerBotGhost: async (m) => triggers.push(m),
  };

  db.tables.sepay_discord_outbox.set('job_retry_1', {
    job_id: 'job_retry_1',
    order_code: 'SDCK2612160000000099',
    event_type: 'paid',
    channel_id: '111',
    message_id: '222',
    accounting_channel_id: DEFAULT_ACCOUNTING_CHANNEL_ID,
    edit_payload: { flags: 32768, components: [] },
    channel_notice_payload: { content: 'ok' },
    accounting_payload: { embeds: [] },
    status: 'pending',
    attempts: 0,
    last_error: null,
    next_retry_at: new Date(currentMs).toISOString(),
    created_at: new Date(currentMs).toISOString(),
    updated_at: new Date(currentMs).toISOString(),
  });

  // Claim job -> status='claimed', attempts=1
  const claim1 = await claimNextDiscordOutboxJob({}, deps);
  assert.equal(claim1.has_job, 'true');
  assert.equal(claim1.job_id, 'job_retry_1');

  // Empty claim while already claimed
  const claimEmpty = await claimNextDiscordOutboxJob({}, deps);
  assert.equal(claimEmpty.has_job, 'false');

  // Ack with failure -> schedules retry with backoff
  const failAck = await ackDiscordOutboxJob('job_retry_1', { ok: false, error: 'Discord 502' }, deps);
  assert.equal(failAck.ok, true);
  assert.equal(failAck.status, 'pending');
  assert.ok(Date.parse(failAck.next_retry_at) > currentMs);

  // Before next_retry_at -> retry worker skips
  const retryEarly = await retryPendingOutboxJobs(deps);
  assert.equal(retryEarly.retriedCount, 0);

  // Advance clock past next_retry_at -> retry worker triggers BotGhost
  currentMs += 60_000;
  const retryDue = await retryPendingOutboxJobs(deps);
  assert.equal(retryDue.retriedCount, 1);
  assert.equal(triggers.length, 1);

  // Simulate stale claimed job stuck > 2 minutes -> retryPendingOutboxJobs reclaims it
  await claimNextDiscordOutboxJob({}, deps);
  currentMs += 180_000;
  const retryStale = await retryPendingOutboxJobs(deps);
  assert.equal(retryStale.reclaimedCount, 1);
  assert.equal(retryStale.retriedCount, 1);

  // Verify test seam & background loops start/stop cleanly
  setSepayServiceDepsForTest({ db, config: TEST_CONFIG });
  assert.equal(getSepayConfig({ SEPAY_BANK_CODE: 'MBBank' }).accountingChannelId, DEFAULT_ACCOUNTING_CHANNEL_ID);
  setSepayServiceDepsForTest(null);
  startSePayQrBackgroundLoops({ allowInTest: false });
  stopSePayQrBackgroundLoops();
});

test('Adversarial edge cases: UTF-8/unicode-escaped HMAC bytes, auth 401 / 400, VA subAccount, mismatch-then-exact-pay, expired-then-late-pay, concurrent same-id replay, max-attempts outbox, and real fetch BotGhost trigger', async () => {
  const db = createInMemorySepayDb();
  const logs = [];
  const spyLogger = {
    log: (...args) => logs.push(args.join(' ')),
    warn: (...args) => logs.push(args.join(' ')),
    error: (...args) => logs.push(args.join(' ')),
  };

  // 1. UTF-8 vs unicode-escaped JSON bytes in HMAC
  const nowMs = Date.parse('2026-12-16T15:35:00.000Z');
  const nowSec = Math.floor(nowMs / 1000);
  const escapedRaw = '{"id":1,"name":"L\\u00ea V\\u0103n Ki\\u1ec7t"}';
  const unescapedRaw = '{"id":1,"name":"Lê Văn Kiệt"}';
  const sigEscaped = signSePayPayload(escapedRaw, TEST_CONFIG.webhookSecret, nowSec);
  assert.equal(verifySePayWebhookAuth({ headers: sigEscaped, rawBody: Buffer.from(escapedRaw, 'utf8'), config: TEST_CONFIG, nowMs }).ok, true);
  assert.equal(verifySePayWebhookAuth({ headers: sigEscaped, rawBody: Buffer.from(unescapedRaw, 'utf8'), config: TEST_CONFIG, nowMs }).ok, false);

  // 2. processSePayWebhook 401 (bad signature) and 400 (missing id) must NOT write to DB or leak secrets
  const badAuthRes = await processSePayWebhook(
    {
      headers: { 'X-SePay-Timestamp': String(nowSec), 'X-SePay-Signature': 'sha256=' + 'a'.repeat(64) },
      rawBody: '{"id":123}',
      body: { id: 123 },
    },
    { db, config: TEST_CONFIG, now: () => nowMs, logger: spyLogger },
  );
  assert.equal(badAuthRes.httpStatus, 401);
  assert.deepEqual(badAuthRes.body, { success: false });
  assert.deepEqual(Object.keys(badAuthRes.body), ['success']);
  assert.equal(db.tables.sepay_webhook_events.size, 0);

  const missingIdRaw = '{"code":"SDCK2612160000000001"}';
  const missingIdHeaders = signSePayPayload(missingIdRaw, TEST_CONFIG.webhookSecret, nowSec);
  const badShapeRes = await processSePayWebhook(
    { headers: missingIdHeaders, rawBody: missingIdRaw, body: { code: 'SDCK2612160000000001' } },
    { db, config: TEST_CONFIG, now: () => nowMs, logger: spyLogger },
  );
  assert.equal(badShapeRes.httpStatus, 400);
  assert.deepEqual(badShapeRes.body, { success: false });
  assert.equal(db.tables.sepay_webhook_events.size, 0);

  // 3. createSePayQrOrder validation: missing account, 5x collision exhaustion, mention option_channel extraction
  const noAccRes = await createSePayQrOrder(
    { so_tien: '10k', channel_id: '111', staff_id: '757091869183311872' },
    { db, config: { ...TEST_CONFIG, accountNumber: '' }, logger: spyLogger },
  );
  assert.equal(noAccRes.ok, false);
  assert.equal(noAccRes.error, 'SEPAY_ACCOUNT_NOT_CONFIGURED');

  const fixedCollision = 'SDCK2612169999999999';
  db.tables.sepay_qr_orders.set(fixedCollision, { order_code: fixedCollision });
  const exhaustedRes = await createSePayQrOrder(
    { so_tien: '10k', channel_id: '111', staff_id: '757091869183311872' },
    { db, config: TEST_CONFIG, generateOrderCode: () => fixedCollision, logger: spyLogger },
  );
  assert.equal(exhaustedRes.ok, false);
  assert.equal(exhaustedRes.error, 'ORDER_CODE_COLLISION');

  // 4. Mismatch FIRST (order stays pending) -> then EXACT payment via VA subAccount succeeds!
  const fetchCalls = [];
  const fakeFetch = async (url, init) => {
    fetchCalls.push({ url, init });
    return { ok: false, status: 503, body: { cancel: async () => {} } }; // verify non-2xx never throws or leaks key
  };

  const createdMs = Date.parse('2026-12-16T15:30:00.000Z');
  const order1 = await createSePayQrOrder(
    {
      so_tien: '1m5',
      channel_id: '111111111111111111',
      option_channel: '<#1528273401938972799>',
      staff_id: '757091869183311872',
    },
    { db, config: TEST_CONFIG, now: () => createdMs, logger: spyLogger },
  );
  assert.equal(order1.ok, true);
  assert.equal(order1.target_channel_id, '1528273401938972799');
  assert.equal(order1.amount, 1500000);

  const sendWh = async (body, atMs = Date.parse('2026-12-16T15:40:00.000Z')) => {
    const rawBody = JSON.stringify(body);
    const headers = signSePayPayload(rawBody, TEST_CONFIG.webhookSecret, Math.floor(atMs / 1000));
    return processSePayWebhook(
      { headers, rawBody, body },
      { db, config: TEST_CONFIG, now: () => atMs, fetchImpl: fakeFetch, logger: spyLogger },
    );
  };

  // Underpayment first
  const mmRes = await sendWh({
    id: 91001,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:40:00',
    accountNumber: '1111111111',
    subAccount: '0987659943', // VA subAccount matches configured account!
    code: order1.order_code,
    transferType: 'in',
    transferAmount: 1000000,
    referenceCode: 'FT-MM-1',
  });
  assert.deepEqual(mmRes, { httpStatus: 200, body: { success: false } });
  assert.equal(db.tables.sepay_qr_orders.get(order1.order_code).status, 'pending');

  // Exact payment at exact expiry boundary (23:00:00 UTC+7 === 16:00:00Z <= expires_at 16:00:00Z)
  // Fired twice concurrently with the EXACT SAME sepay_tx_id -> both return { success: true }, 1 paid outbox job!
  const exactBody = {
    id: 91002,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 23:00:00',
    accountNumber: '1111111111',
    subAccount: '0987659943',
    code: order1.order_code,
    transferType: 'in',
    transferAmount: 1500000,
    referenceCode: 'FT-EXACT-EDGE',
  };
  const [same1, same2] = await Promise.all([
    sendWh(exactBody, Date.parse('2026-12-16T16:00:00.000Z')),
    sendWh(exactBody, Date.parse('2026-12-16T16:00:00.000Z')),
  ]);
  assert.deepEqual(same1, { httpStatus: 200, body: { success: true } });
  assert.deepEqual(same2, { httpStatus: 200, body: { success: true } });
  assert.equal(db.tables.sepay_qr_orders.get(order1.order_code).status, 'paid');

  // Allow non-blocking fetch microtask to flush
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(fetchCalls.length >= 2);
  assert.equal(fetchCalls[0].url, TEST_CONFIG.botghostWebhookUrl);
  assert.equal(fetchCalls[0].init.headers.Authorization, TEST_CONFIG.botghostWebhookKey);
  assert.deepEqual(JSON.parse(fetchCalls[0].init.body), {
    variables: [
      { name: 'job_id', variable: '{event_job_id}', value: `amount_mismatch_${order1.order_code}_91001` },
      { name: 'order_code', variable: '{event_order_code}', value: order1.order_code },
      { name: 'event_type', variable: '{event_type}', value: 'amount_mismatch' },
    ],
  });
  assert.deepEqual(JSON.parse(fetchCalls[1].init.body), {
    variables: [
      { name: 'job_id', variable: '{event_job_id}', value: `paid_${order1.order_code}_91002` },
      { name: 'order_code', variable: '{event_order_code}', value: order1.order_code },
      { name: 'event_type', variable: '{event_type}', value: 'paid' },
    ],
  });

  // 5. Already-expired order receiving a transfer -> transitions expired -> paid_late (success: false)
  const order2 = await createSePayQrOrder(
    { so_tien: '20k', channel_id: '111', staff_id: '757091869183311872' },
    { db, config: TEST_CONFIG, now: () => createdMs, logger: spyLogger },
  );
  await sweepExpiredSePayOrders({
    db,
    config: TEST_CONFIG,
    now: () => Date.parse('2026-12-16T16:05:00.000Z'),
    triggerBotGhost: async () => {},
  });
  assert.equal(db.tables.sepay_qr_orders.get(order2.order_code).status, 'expired');

  const lateAfterSweep = await sendWh(
    {
      id: 91003,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 23:10:00',
      accountNumber: '0987659943',
      code: order2.order_code,
      transferType: 'in',
      transferAmount: 20000,
      referenceCode: 'FT-LATE-SWEEP',
    },
    Date.parse('2026-12-16T16:10:00.000Z'),
  );
  assert.deepEqual(lateAfterSweep, { httpStatus: 200, body: { success: false } });
  assert.equal(db.tables.sepay_qr_orders.get(order2.order_code).status, 'paid_late');

  // 6. Claim specific jobId vs unresolved BotGhost placeholder & concurrent double-claim & max attempts failure
  const db2 = createInMemorySepayDb();
  const baseMs = Date.parse('2026-12-16T15:30:00.000Z');
  for (const id of ['job_A', 'job_B']) {
    db2.tables.sepay_discord_outbox.set(id, {
      job_id: id,
      order_code: 'SDCK2612160000000100',
      event_type: 'paid',
      channel_id: '111',
      message_id: '222',
      accounting_channel_id: DEFAULT_ACCOUNTING_CHANNEL_ID,
      edit_payload: { flags: 32768, components: [] },
      channel_notice_payload: { content: 'hi' },
      accounting_payload: { embeds: [] },
      status: 'pending',
      attempts: 0,
      last_error: null,
      next_retry_at: new Date(baseMs).toISOString(),
      created_at: new Date(baseMs + (id === 'job_B' ? 1000 : 0)).toISOString(),
      updated_at: new Date(baseMs).toISOString(),
    });
  }
  const [c1, c2] = await Promise.all([
    claimNextDiscordOutboxJob({ jobId: 'job_B' }, { db: db2, now: () => baseMs }),
    claimNextDiscordOutboxJob({ jobId: 'job_B' }, { db: db2, now: () => baseMs }),
  ]);
  assert.equal([c1.has_job, c2.has_job].filter((v) => v === 'true').length, 1);
  assert.equal([c1, c2].find((c) => c.has_job === 'true').job_id, 'job_B');

  // Unresolved BotGhost placeholder `{event_job_id}` falls back to claiming oldest pending (`job_A`)
  const cFallback = await claimNextDiscordOutboxJob({ job_id: '{event_job_id}' }, { db: db2, now: () => baseMs });
  assert.equal(cFallback.has_job, 'true');
  assert.equal(cFallback.job_id, 'job_A');

  // Exhaust 8 attempts -> status becomes 'failed'
  db2.tables.sepay_discord_outbox.get('job_A').attempts = 8;
  const maxFailAck = await ackDiscordOutboxJob('job_A', { ok: false, error: 'HTTP 500' }, { db: db2, now: () => baseMs });
  assert.equal(maxFailAck.ok, true);
  assert.equal(maxFailAck.status, 'failed');

  // Verify zero secrets in logs across all error & fetch paths
  const combinedLogs = logs.join('\n');
  for (const secret of [TEST_CONFIG.webhookSecret, TEST_CONFIG.webhookApiKey, TEST_CONFIG.botghostWebhookKey, '0987659943']) {
    assert.equal(combinedLogs.includes(secret), false, `Secret leaked into logs: ${secret}`);
  }
});

// ---------------------------------------------------------------------------
// 9. Reviewer Hardening Regression Tests (Critical #1 & Important #1-#5)
// ---------------------------------------------------------------------------
test('Critical #1: Replay while still processing, missing row, or SELECT error returns 500; stale processing (>60s) reclaims cleanly; finalizeEvent & order update DB errors handled', async () => {
  const nowMs = Date.parse('2026-12-16T15:40:00.000Z');
  const nowIso = new Date(nowMs).toISOString();
  const makeSigned = (body, atMs = nowMs) => {
    const rawBody = JSON.stringify(body);
    return {
      headers: signSePayPayload(rawBody, TEST_CONFIG.webhookSecret, Math.floor(atMs / 1000)),
      rawBody,
      body,
    };
  };

  // 1a. Concurrent replay while row stays 'processing' after poll window -> MUST return 500 (NOT 200 false!)
  const db1 = createInMemorySepayDb();
  db1.tables.sepay_webhook_events.set('99001', {
    sepay_tx_id: '99001',
    order_code: 'SDCK2612160000000055',
    verdict_success: false,
    outcome: 'processing',
    created_at: new Date(nowMs - 500).toISOString(),
  });
  const stillProcRes = await processSePayWebhook(
    makeSigned({ id: 99001, code: 'SDCK2612160000000055', transferType: 'in', transferAmount: 100000, accountNumber: '0987659943' }),
    { db: db1, config: TEST_CONFIG, now: () => nowMs, replayPollMaxAttempts: 2, replayPollDelayMs: 5 },
  );
  assert.equal(stillProcRes.httpStatus, 500);
  assert.deepEqual(stillProcRes.body, { success: false });

  // 1b. Replay SELECT hits transient DB error -> MUST return 500
  const dbSelectErr = createInMemorySepayDb({
    onBeforeExecute: ({ tableName, action }) => {
      if (tableName === 'sepay_webhook_events' && action === 'select') {
        return { data: null, error: { code: '08006', message: 'Transient read timeout' } };
      }
      return null;
    },
  });
  dbSelectErr.tables.sepay_webhook_events.set('99002', {
    sepay_tx_id: '99002',
    verdict_success: true,
    outcome: 'paid',
    created_at: nowIso,
  });
  const selErrRes = await processSePayWebhook(
    makeSigned({ id: 99002, code: 'SDCK2612160000000055', transferType: 'in', transferAmount: 100000, accountNumber: '0987659943' }),
    { db: dbSelectErr, config: TEST_CONFIG, now: () => nowMs, replayPollMaxAttempts: 2, replayPollDelayMs: 5 },
  );
  assert.equal(selErrRes.httpStatus, 500);
  assert.deepEqual(selErrRes.body, { success: false });

  // 1c. Replay when first worker rolled back & deleted row between 23505 and SELECT -> existing === null -> 500
  const dbDeleted = createInMemorySepayDb({
    onBeforeExecute: ({ tableName, action, tables }) => {
      if (tableName === 'sepay_webhook_events' && action === 'select') {
        tables.sepay_webhook_events.delete('99003');
      }
      return null;
    },
  });
  dbDeleted.tables.sepay_webhook_events.set('99003', {
    sepay_tx_id: '99003',
    verdict_success: false,
    outcome: 'processing',
    created_at: nowIso,
  });
  const missingRowRes = await processSePayWebhook(
    makeSigned({ id: 99003, code: 'SDCK2612160000000055', transferType: 'in', transferAmount: 100000, accountNumber: '0987659943' }),
    { db: dbDeleted, config: TEST_CONFIG, now: () => nowMs, replayPollMaxAttempts: 2, replayPollDelayMs: 5 },
  );
  assert.equal(missingRowRes.httpStatus, 500);
  assert.deepEqual(missingRowRes.body, { success: false });

  // 1d. Stale 'processing' row (>60s old, e.g. crashed after marking order paid with same sepay_tx_id) -> reclaims & recovers 200 { success: true }!
  const dbStale = createInMemorySepayDb();
  const orderStale = await createSePayQrOrder(
    { so_tien: '100k', channel_id: '111', staff_id: '757091869183311872' },
    { db: dbStale, config: TEST_CONFIG, now: () => Date.parse('2026-12-16T15:30:00.000Z') },
  );
  // Simulate crash right after marking order paid, leaving event row stuck in 'processing' for 65s
  const storedOrder = dbStale.tables.sepay_qr_orders.get(orderStale.order_code);
  storedOrder.status = 'paid';
  storedOrder.paid_amount = 100000;
  storedOrder.sepay_tx_id = '99004';
  dbStale.tables.sepay_webhook_events.set('99004', {
    sepay_tx_id: '99004',
    order_code: orderStale.order_code,
    verdict_success: false,
    outcome: 'processing',
    created_at: new Date(nowMs - 65_000).toISOString(),
  });
  const recoveredRes = await processSePayWebhook(
    makeSigned({
      id: 99004,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:39:00',
      accountNumber: '0987659943',
      code: orderStale.order_code,
      transferType: 'in',
      transferAmount: 100000,
      referenceCode: 'FT-RECOVER',
    }),
    { db: dbStale, config: TEST_CONFIG, now: () => nowMs, triggerBotGhost: async () => {} },
  );
  assert.equal(recoveredRes.httpStatus, 200);
  assert.deepEqual(recoveredRes.body, { success: true });
  assert.equal(dbStale.tables.sepay_webhook_events.get('99004').outcome, 'paid');
  assert.equal(dbStale.tables.sepay_webhook_events.get('99004').verdict_success, true);

  // 1e. finalizeEvent transient failure retries once and succeeds; double failure returns 500
  let finFailBudget = 1;
  const dbFinRetry = createInMemorySepayDb({
    onBeforeExecute: ({ tableName, action }) => {
      if (tableName === 'sepay_webhook_events' && action === 'update' && finFailBudget > 0) {
        finFailBudget -= 1;
        return { data: null, error: { code: '57P01', message: 'Transient update error' } };
      }
      return null;
    },
  });
  const finRetryRes = await processSePayWebhook(
    makeSigned({ id: 99005, gateway: 'MBBank', accountNumber: '0987659943', code: null, transferType: 'in', transferAmount: 10000 }),
    { db: dbFinRetry, config: TEST_CONFIG, now: () => nowMs },
  );
  assert.equal(finRetryRes.httpStatus, 200);
  assert.equal(dbFinRetry.tables.sepay_webhook_events.get('99005').outcome, 'unmatched');

  finFailBudget = 5;
  const finHardFailRes = await processSePayWebhook(
    makeSigned({ id: 99006, gateway: 'MBBank', accountNumber: '0987659943', code: null, transferType: 'in', transferAmount: 10000 }),
    { db: dbFinRetry, config: TEST_CONFIG, now: () => nowMs },
  );
  assert.equal(finHardFailRes.httpStatus, 500);
  assert.deepEqual(finHardFailRes.body, { success: false });

  // 1f. paid_late and amount_mismatch DB order update errors roll back processing event and return 500
  let failOrderUpdates = false;
  const dbUpdErr = createInMemorySepayDb({
    onBeforeExecute: ({ tableName, action }) => {
      if (failOrderUpdates && tableName === 'sepay_qr_orders' && action === 'update') {
        return { data: null, error: { code: '57014', message: 'Order update failed' } };
      }
      return null;
    },
  });
  const ordErr = await createSePayQrOrder(
    { so_tien: '100k', channel_id: '111', staff_id: '757091869183311872' },
    { db: dbUpdErr, config: TEST_CONFIG, now: () => Date.parse('2026-12-16T15:30:00.000Z') },
  );
  failOrderUpdates = true;

  const mmDbErrRes = await processSePayWebhook(
    makeSigned({
      id: 99007,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:40:00',
      accountNumber: '0987659943',
      code: ordErr.order_code,
      transferType: 'in',
      transferAmount: 50000,
    }),
    { db: dbUpdErr, config: TEST_CONFIG, now: () => nowMs },
  );
  assert.equal(mmDbErrRes.httpStatus, 500);
  assert.equal(dbUpdErr.tables.sepay_webhook_events.has('99007'), false, 'Processing row rolled back on mismatch DB error');

  const lateDbErrRes = await processSePayWebhook(
    makeSigned(
      {
        id: 99008,
        gateway: 'MBBank',
        transactionDate: '2026-12-16 23:10:00',
        accountNumber: '0987659943',
        code: ordErr.order_code,
        transferType: 'in',
        transferAmount: 100000,
      },
      Date.parse('2026-12-16T16:10:00.000Z'),
    ),
    { db: dbUpdErr, config: TEST_CONFIG, now: () => Date.parse('2026-12-16T16:10:00.000Z') },
  );
  assert.equal(lateDbErrRes.httpStatus, 500);
  assert.equal(dbUpdErr.tables.sepay_webhook_events.has('99008'), false, 'Processing row rolled back on late DB error');
});

test('Important #1: Cloud supa failover (activeWriter === "supa") allows expiry sweep and outbox retries on local/render nodes', async () => {
  const db = createInMemorySepayDb();
  const triggers = [];
  const t0 = Date.parse('2026-12-16T15:00:00.000Z');
  const overdue = await createSePayQrOrder(
    { so_tien: '15k', channel_id: '111', staff_id: '757091869183311872' },
    { db, config: TEST_CONFIG, now: () => t0 },
  );
  await bindSePayOrderMessage(overdue.order_code, { channelId: '111', messageId: 'msg-supa' }, { db, config: TEST_CONFIG });

  const supaDeps = {
    db,
    config: TEST_CONFIG,
    now: () => Date.parse('2026-12-16T15:35:00.000Z'),
    getControlState: () => ({ activeWriter: 'supa' }),
    getNodeRole: () => 'tuf',
    triggerBotGhost: async (m) => triggers.push(m),
  };

  const swept = await sweepExpiredSePayOrders(supaDeps);
  assert.equal(swept.skipped, undefined);
  assert.equal(swept.expiredCount, 1);
  assert.equal(swept.jobsCreated, 1);

  const retried = await retryPendingOutboxJobs({ ...supaDeps, getNodeRole: () => 'render' });
  assert.equal(retried.skipped, undefined);
  assert.equal(retried.retriedCount, 1);
});

test('Important #2: Unbound expired orders do not insert non-actionable outbox rows, and claimNextDiscordOutboxJob({}) skips non-actionable rows', async () => {
  const db = createInMemorySepayDb();
  const t0 = Date.parse('2026-12-16T15:00:00.000Z');

  // Create unbound overdue order (message_id === null)
  const unboundOrder = await createSePayQrOrder(
    { so_tien: '30k', channel_id: '111', staff_id: '757091869183311872' },
    { db, config: TEST_CONFIG, now: () => t0 },
  );
  const sweepRes = await sweepExpiredSePayOrders({
    db,
    config: TEST_CONFIG,
    now: () => Date.parse('2026-12-16T15:35:00.000Z'),
    triggerBotGhost: async () => {},
  });
  assert.equal(sweepRes.expiredCount, 1);
  assert.equal(sweepRes.jobsCreated, 0);
  assert.equal(db.tables.sepay_qr_orders.get(unboundOrder.order_code).status, 'expired');
  assert.equal(db.tables.sepay_discord_outbox.size, 0, 'Must NOT insert non-actionable unbound expired outbox row');

  // Late bind on unbound expired order still creates edit-only job to remove QR image
  const lateBind = await bindSePayOrderMessage(
    unboundOrder.order_code,
    { channelId: '111', messageId: 'late-exp-msg' },
    { db, config: TEST_CONFIG, now: () => Date.parse('2026-12-16T15:36:00.000Z'), triggerBotGhost: async () => {} },
  );
  assert.equal(lateBind.ok, true);
  assert.equal(lateBind.triggered_edit, true);
  const lateExpClaim = await claimNextDiscordOutboxJob({}, { db, now: () => Date.parse('2026-12-16T15:36:00.000Z') });
  assert.equal(lateExpClaim.has_job, 'true');
  assert.equal(lateExpClaim.has_edit, 'true');
  assert.equal(lateExpClaim.event_type, 'expired');

  // Manually seed a non-actionable unbound expired row BEFORE a real actionable paid row -> generic claim skips non-actionable
  const db2 = createInMemorySepayDb();
  const baseMs = Date.parse('2026-12-16T15:40:00.000Z');
  db2.tables.sepay_discord_outbox.set('job_non_actionable', {
    job_id: 'job_non_actionable',
    order_code: 'SDCK2612160000000111',
    event_type: 'expired',
    channel_id: '111',
    message_id: null,
    accounting_channel_id: DEFAULT_ACCOUNTING_CHANNEL_ID,
    edit_payload: { flags: 32768, components: [] },
    channel_notice_payload: null,
    accounting_payload: null,
    status: 'pending',
    attempts: 0,
    last_error: null,
    next_retry_at: new Date(baseMs - 2000).toISOString(),
    created_at: new Date(baseMs - 2000).toISOString(),
    updated_at: new Date(baseMs - 2000).toISOString(),
  });

  // When only non-actionable row exists -> both generic and explicit jobId claims return has_job: 'false'
  const emptyClaim = await claimNextDiscordOutboxJob({}, { db: db2, now: () => baseMs });
  assert.equal(emptyClaim.has_job, 'false');
  const explicitNonActionableClaim = await claimNextDiscordOutboxJob(
    { jobId: 'job_non_actionable' },
    { db: db2, now: () => baseMs },
  );
  assert.equal(explicitNonActionableClaim.has_job, 'false');
  assert.equal(db2.tables.sepay_discord_outbox.get('job_non_actionable').status, 'pending');

  // Add real actionable job after it -> generic claim skips non-actionable and claims real job
  db2.tables.sepay_discord_outbox.set('job_actionable_paid', {
    job_id: 'job_actionable_paid',
    order_code: 'SDCK2612160000000222',
    event_type: 'paid',
    channel_id: '111',
    message_id: 'msg-222',
    accounting_channel_id: DEFAULT_ACCOUNTING_CHANNEL_ID,
    edit_payload: { flags: 32768, components: [] },
    channel_notice_payload: { content: 'paid' },
    accounting_payload: { embeds: [] },
    status: 'pending',
    attempts: 0,
    last_error: null,
    next_retry_at: new Date(baseMs).toISOString(),
    created_at: new Date(baseMs).toISOString(),
    updated_at: new Date(baseMs).toISOString(),
  });
  const realClaim = await claimNextDiscordOutboxJob({}, { db: db2, now: () => baseMs });
  assert.equal(realClaim.has_job, 'true');
  assert.equal(realClaim.job_id, 'job_actionable_paid');
  assert.equal(realClaim.has_edit, 'true');
});

test('Important #3: bindSePayOrderMessage handles pending duplicate_payment after completed paid, avoids stale mismatch payload reuse, and is idempotent on bind retry', async () => {
  const db = createInMemorySepayDb();
  const triggers = [];
  const t0 = Date.parse('2026-12-16T15:30:00.000Z');
  const deps = {
    db,
    config: TEST_CONFIG,
    now: () => t0 + 2000,
    triggerBotGhost: async (m) => triggers.push(m),
  };

  // Scenario A: completed 'paid' job while message_id=null + pending 'duplicate_payment' job (edit_payload=null)
  const ordA = await createSePayQrOrder(
    { so_tien: '50k', channel_id: '111', staff_id: '757091869183311872' },
    { db, config: TEST_CONFIG, now: () => t0 },
  );
  const sendSigned = async (body) => {
    const rawBody = JSON.stringify(body);
    const headers = signSePayPayload(rawBody, TEST_CONFIG.webhookSecret, Math.floor((t0 + 2000) / 1000));
    return processSePayWebhook({ headers, rawBody, body }, deps);
  };

  // First webhook pays while unbound; BotGhost claims & finishes it without editing
  await sendSigned({
    id: 95001,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:30:01',
    accountNumber: '0987659943',
    code: ordA.order_code,
    transferType: 'in',
    transferAmount: 50000,
    referenceCode: 'FT-A1',
  });
  const firstPaidClaim = await claimNextDiscordOutboxJob({}, deps);
  await ackDiscordOutboxJob(firstPaidClaim.job_id, { ok: true }, deps);

  // Second duplicate webhook arrives while STILL unbound -> creates pending duplicate_payment (edit_payload: null)
  await sendSigned({
    id: 95002,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:30:02',
    accountNumber: '0987659943',
    code: ordA.order_code,
    transferType: 'in',
    transferAmount: 50000,
    referenceCode: 'FT-A2',
  });

  // Now bind arrives -> MUST still create editbind_<eventType>_* for paid QR card even though Step 1 patched duplicate_payment!
  const bindA = await bindSePayOrderMessage(ordA.order_code, { channelId: '111', messageId: 'msg-A' }, deps);
  assert.equal(bindA.ok, true);
  assert.equal(bindA.triggered_edit, true);
  const editBindJob = db.tables.sepay_discord_outbox.get(`editbind_paid_${ordA.order_code}_msg-A`);
  assert.ok(editBindJob, 'editbind job must be created for paid QR card');
  assert.equal(editBindJob.event_type, 'paid');
  assert.equal(editBindJob.edit_payload.components[0].accent_color, 0x22c55e);

  // Idempotent bind retry on already-bound paid order -> ZERO redundant edit jobs / triggers
  const triggerCountBeforeRetry = triggers.length;
  const outboxSizeBeforeRetry = db.tables.sepay_discord_outbox.size;
  const bindARetry = await bindSePayOrderMessage(ordA.order_code, { channelId: '111', messageId: 'msg-A' }, deps);
  assert.equal(bindARetry.ok, true);
  assert.equal(bindARetry.triggered_edit, false);
  assert.equal(bindARetry.backfilled_outbox_jobs, 0);
  assert.equal(db.tables.sepay_discord_outbox.size, outboxSizeBeforeRetry);
  assert.equal(triggers.length, triggerCountBeforeRetry);

  // Scenario B: Stale payload check — order had unedited amount_mismatch job, then became paid (without matching unedited paid job) -> must build GREEN paid payload, NOT stale amber mismatch payload!
  const ordB = await createSePayQrOrder(
    { so_tien: '80k', channel_id: '111', staff_id: '757091869183311872' },
    { db, config: TEST_CONFIG, now: () => t0 },
  );
  await sendSigned({
    id: 95003,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:30:01',
    accountNumber: '0987659943',
    code: ordB.order_code,
    transferType: 'in',
    transferAmount: 40000,
    referenceCode: 'FT-B-MM',
  });
  // Claim & finish mismatch job while unbound
  const mmClaim = await claimNextDiscordOutboxJob({ jobId: `amount_mismatch_${ordB.order_code}_95003` }, deps);
  await ackDiscordOutboxJob(mmClaim.job_id, { ok: true }, deps);
  // Transition order to paid directly (simulating paid via reconciliation with no paid outbox row yet)
  const ordBRow = db.tables.sepay_qr_orders.get(ordB.order_code);
  ordBRow.status = 'paid';
  ordBRow.paid_amount = 80000;
  ordBRow.reference_code = 'FT-B-PAID';

  const bindB = await bindSePayOrderMessage(ordB.order_code, { channelId: '111', messageId: 'msg-B' }, deps);
  assert.equal(bindB.triggered_edit, true);
  const editBindB = db.tables.sepay_discord_outbox.get(`editbind_paid_${ordB.order_code}_msg-B`);
  assert.equal(editBindB.event_type, 'paid');
  assert.equal(editBindB.edit_payload.components[0].accent_color, 0x22c55e, 'Must NOT reuse stale amber amount_mismatch payload');
});

test('Important #4: ackDiscordOutboxJob never rolls back a done job on late failure ack and propagates DB update errors', async () => {
  let failUpdates = false;
  const db = createInMemorySepayDb({
    onBeforeExecute: ({ tableName, action }) => {
      if (failUpdates && tableName === 'sepay_discord_outbox' && action === 'update') {
        return { data: null, error: { code: '08006', message: 'DB write error' } };
      }
      return null;
    },
  });
  const baseMs = Date.parse('2026-12-16T15:30:00.000Z');
  db.tables.sepay_discord_outbox.set('job_done_guard', {
    job_id: 'job_done_guard',
    order_code: 'SDCK2612160000000333',
    event_type: 'paid',
    channel_id: '111',
    message_id: '222',
    accounting_channel_id: DEFAULT_ACCOUNTING_CHANNEL_ID,
    edit_payload: { flags: 32768, components: [] },
    channel_notice_payload: { content: 'ok' },
    accounting_payload: { embeds: [] },
    status: 'claimed',
    attempts: 1,
    last_error: null,
    next_retry_at: new Date(baseMs).toISOString(),
    created_at: new Date(baseMs).toISOString(),
    updated_at: new Date(baseMs).toISOString(),
  });

  // DB error during ack is returned cleanly (not silently ok: true)
  failUpdates = true;
  const errAck = await ackDiscordOutboxJob('job_done_guard', { ok: true }, { db, now: () => baseMs });
  assert.equal(errAck.ok, false);
  assert.equal(errAck.error, 'DB_UPDATE_FAILED');
  failUpdates = false;

  // Successful ack marks job 'done'
  const okAck = await ackDiscordOutboxJob('job_done_guard', { ok: true }, { db, now: () => baseMs });
  assert.deepEqual(okAck, { ok: true, job_id: 'job_done_guard', status: 'done' });
  assert.equal(db.tables.sepay_discord_outbox.get('job_done_guard').status, 'done');

  // Late failure ack MUST NOT roll back 'done' -> 'pending' or 'failed'
  const lateFailAck = await ackDiscordOutboxJob('job_done_guard', { ok: false, error: 'Late timeout' }, { db, now: () => baseMs + 5000 });
  assert.deepEqual(lateFailAck, { ok: true, job_id: 'job_done_guard', status: 'done' });
  assert.equal(db.tables.sepay_discord_outbox.get('job_done_guard').status, 'done');
});

// ---------------------------------------------------------------------------
// 10. Final Review Fix Wave Regression Tests (I2, I3, I4)
// ---------------------------------------------------------------------------
test('I2: Fail-closed receiving-account verification against order.account_number and alphanumeric VA normalization', async () => {
  assert.equal(normalizeAccountId('vqr-123456'), 'VQR123456');
  assert.equal(normalizeAccountId('  0987 659 943 '), '0987659943');
  assert.equal(normalizeAccountId(''), '');

  const db = createInMemorySepayDb();
  const t0 = Date.parse('2026-12-16T15:30:00.000Z');
  const nowMs = Date.parse('2026-12-16T15:35:00.000Z');
  const emptyAccConfig = { ...TEST_CONFIG, accountNumber: '' };
  const makeSigned = (body) => {
    const rawBody = JSON.stringify(body);
    return {
      headers: signSePayPayload(rawBody, TEST_CONFIG.webhookSecret, Math.floor(nowMs / 1000)),
      rawBody,
      body,
    };
  };

  // Order created with account 0987659943
  const ord1 = await createSePayQrOrder(
    { so_tien: '50k', channel_id: '111', staff_id: '757091869183311872' },
    { db, config: TEST_CONFIG, now: () => t0 },
  );

  // 1. Empty cfg.accountNumber + mismatched incoming account -> MUST fail closed as wrong_account!
  const wrongRes = await processSePayWebhook(
    makeSigned({
      id: 96001,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:35:00',
      accountNumber: '9999999999',
      code: ord1.order_code,
      transferType: 'in',
      transferAmount: 50000,
    }),
    { db, config: emptyAccConfig, now: () => nowMs, triggerBotGhost: async () => {} },
  );
  assert.equal(wrongRes.httpStatus, 200);
  assert.deepEqual(wrongRes.body, { success: false });
  assert.equal(db.tables.sepay_webhook_events.get('96001').outcome, 'wrong_account');
  assert.equal(db.tables.sepay_qr_orders.get(ord1.order_code).status, 'pending');

  // 2. Empty cfg.accountNumber + matching order.account_number -> succeeds!
  const matchOrderAccRes = await processSePayWebhook(
    makeSigned({
      id: 96002,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:35:05',
      accountNumber: '0987659943',
      code: ord1.order_code,
      transferType: 'in',
      transferAmount: 50000,
    }),
    { db, config: emptyAccConfig, now: () => nowMs, triggerBotGhost: async () => {} },
  );
  assert.equal(matchOrderAccRes.httpStatus, 200);
  assert.deepEqual(matchOrderAccRes.body, { success: true });
  assert.equal(db.tables.sepay_qr_orders.get(ord1.order_code).status, 'paid');

  // 3. Both cfg.accountNumber AND order.account_number empty -> MUST fail closed as wrong_account!
  const ordEmptyAcc = await createSePayQrOrder(
    { so_tien: '20k', channel_id: '111', staff_id: '757091869183311872' },
    { db, config: TEST_CONFIG, now: () => t0 },
  );
  db.tables.sepay_qr_orders.get(ordEmptyAcc.order_code).account_number = '';
  const bothEmptyRes = await processSePayWebhook(
    makeSigned({
      id: 96003,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:35:10',
      accountNumber: '0987659943',
      code: ordEmptyAcc.order_code,
      transferType: 'in',
      transferAmount: 20000,
    }),
    { db, config: emptyAccConfig, now: () => nowMs, triggerBotGhost: async () => {} },
  );
  assert.equal(bothEmptyRes.httpStatus, 200);
  assert.deepEqual(bothEmptyRes.body, { success: false });
  assert.equal(db.tables.sepay_webhook_events.get('96003').outcome, 'wrong_account');
  assert.equal(db.tables.sepay_qr_orders.get(ordEmptyAcc.order_code).status, 'pending');

  // 4. Alphanumeric VA subAccount (VQR123456): different alpha prefix with same digits MUST reject; matching VA MUST pass!
  const vaConfig = { ...TEST_CONFIG, accountNumber: 'VQR123456' };
  const ordVa = await createSePayQrOrder(
    { so_tien: '100k', channel_id: '111', staff_id: '757091869183311872' },
    { db, config: vaConfig, now: () => t0 },
  );

  const wrongAlphaPrefixRes = await processSePayWebhook(
    makeSigned({
      id: 96004,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:35:15',
      accountNumber: '1111111111',
      subAccount: 'ABC123456',
      code: ordVa.order_code,
      transferType: 'in',
      transferAmount: 100000,
    }),
    { db, config: vaConfig, now: () => nowMs, triggerBotGhost: async () => {} },
  );
  assert.equal(wrongAlphaPrefixRes.httpStatus, 200);
  assert.deepEqual(wrongAlphaPrefixRes.body, { success: false });
  assert.equal(db.tables.sepay_webhook_events.get('96004').outcome, 'wrong_account');
  assert.equal(db.tables.sepay_qr_orders.get(ordVa.order_code).status, 'pending');

  const validVaRes = await processSePayWebhook(
    makeSigned({
      id: 96005,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:35:20',
      accountNumber: '1111111111',
      subAccount: 'vqr-123456',
      code: ordVa.order_code,
      transferType: 'in',
      transferAmount: 100000,
    }),
    { db, config: vaConfig, now: () => nowMs, triggerBotGhost: async () => {} },
  );
  assert.equal(validVaRes.httpStatus, 200);
  assert.deepEqual(validVaRes.body, { success: true });
  assert.equal(db.tables.sepay_qr_orders.get(ordVa.order_code).status, 'paid');
});

test('I3: Step 4g lost-race reload handles latestErr -> 500, same-sepay_tx_id crash-recovery -> 200 true, and paid_late race -> paid_late', async () => {
  const t0 = Date.parse('2026-12-16T15:30:00.000Z');
  const nowMs = Date.parse('2026-12-16T15:35:00.000Z');
  const makeSigned = (body) => {
    const rawBody = JSON.stringify(body);
    return {
      headers: signSePayPayload(rawBody, TEST_CONFIG.webhookSecret, Math.floor(nowMs / 1000)),
      rawBody,
      body,
    };
  };

  // Case 1: Lost race (conditional update returns []) and reload SELECT returns DB error -> rollback processing & return 500
  let orderSelectCount1 = 0;
  const dbErr = createInMemorySepayDb({
    onBeforeExecute: ({ tableName, action }) => {
      if (tableName === 'sepay_qr_orders' && action === 'update') {
        return { data: [], error: null }; // Simulate lost parallel race
      }
      if (tableName === 'sepay_qr_orders' && action === 'select') {
        orderSelectCount1 += 1;
        if (orderSelectCount1 === 2) {
          return { data: null, error: { code: '08006', message: 'Transient reload failure' } };
        }
      }
      return null;
    },
  });
  const ord1 = await createSePayQrOrder(
    { so_tien: '100k', channel_id: '111', staff_id: '757091869183311872' },
    { db: dbErr, config: TEST_CONFIG, now: () => t0 },
  );
  const res1 = await processSePayWebhook(
    makeSigned({
      id: 97001,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:35:00',
      accountNumber: '0987659943',
      code: ord1.order_code,
      transferType: 'in',
      transferAmount: 100000,
    }),
    { db: dbErr, config: TEST_CONFIG, now: () => nowMs, triggerBotGhost: async () => {} },
  );
  assert.equal(res1.httpStatus, 500);
  assert.deepEqual(res1.body, { success: false });
  assert.equal(dbErr.tables.sepay_webhook_events.has('97001'), false, 'Processing row must be rolled back on 4g reload error');

  // Case 2: Lost race because order was ALREADY marked paid by SAME sepay_tx_id (crash recovery parity with 4d) -> 200 { success: true }
  const dbCrashRec = createInMemorySepayDb({
    onBeforeExecute: ({ tableName, action, tables }) => {
      if (tableName === 'sepay_qr_orders' && action === 'update') {
        const row = tables.sepay_qr_orders.get(ord2.order_code);
        row.status = 'paid';
        row.sepay_tx_id = '97002';
        row.paid_amount = 100000;
        return { data: [], error: null };
      }
      return null;
    },
  });
  const ord2 = await createSePayQrOrder(
    { so_tien: '100k', channel_id: '111', staff_id: '757091869183311872' },
    { db: dbCrashRec, config: TEST_CONFIG, now: () => t0 },
  );
  const res2 = await processSePayWebhook(
    makeSigned({
      id: 97002,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:35:00',
      accountNumber: '0987659943',
      code: ord2.order_code,
      transferType: 'in',
      transferAmount: 100000,
    }),
    { db: dbCrashRec, config: TEST_CONFIG, now: () => nowMs, triggerBotGhost: async () => {} },
  );
  assert.equal(res2.httpStatus, 200);
  assert.deepEqual(res2.body, { success: true });
  assert.equal(dbCrashRec.tables.sepay_webhook_events.get('97002').outcome, 'paid');
  assert.equal(dbCrashRec.tables.sepay_webhook_events.get('97002').verdict_success, true);
  assert.ok(dbCrashRec.tables.sepay_discord_outbox.has(`paid_${ord2.order_code}_97002`));

  // Case 3: Lost race because another worker moved order to paid_late -> outcome 'paid_late' (NOT duplicate_payment!)
  const dbLateRace = createInMemorySepayDb({
    onBeforeExecute: ({ tableName, action, tables }) => {
      if (tableName === 'sepay_qr_orders' && action === 'update') {
        const row = tables.sepay_qr_orders.get(ord3.order_code);
        row.status = 'paid_late';
        return { data: [], error: null };
      }
      return null;
    },
  });
  const ord3 = await createSePayQrOrder(
    { so_tien: '100k', channel_id: '111', staff_id: '757091869183311872' },
    { db: dbLateRace, config: TEST_CONFIG, now: () => t0 },
  );
  const res3 = await processSePayWebhook(
    makeSigned({
      id: 97003,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:35:00',
      accountNumber: '0987659943',
      code: ord3.order_code,
      transferType: 'in',
      transferAmount: 100000,
    }),
    { db: dbLateRace, config: TEST_CONFIG, now: () => nowMs, triggerBotGhost: async () => {} },
  );
  assert.equal(res3.httpStatus, 200);
  assert.deepEqual(res3.body, { success: false });
  assert.equal(dbLateRace.tables.sepay_webhook_events.get('97003').outcome, 'paid_late');
  assert.ok(dbLateRace.tables.sepay_discord_outbox.has(`paid_late_${ord3.order_code}_97003`));
});

test('I4: rollbackProcessingEvent only deletes outcome="processing" rows and NEVER erases finalized "paid" rows', async () => {
  const db = createInMemorySepayDb();
  const nowIso = '2026-12-16T15:35:00.000Z';

  db.tables.sepay_webhook_events.set('tx_finalized_paid', {
    sepay_tx_id: 'tx_finalized_paid',
    order_code: 'SDCK2612160000000777',
    verdict_success: true,
    outcome: 'paid',
    created_at: nowIso,
  });
  db.tables.sepay_webhook_events.set('tx_in_flight', {
    sepay_tx_id: 'tx_in_flight',
    order_code: 'SDCK2612160000000778',
    verdict_success: false,
    outcome: 'processing',
    created_at: nowIso,
  });

  await rollbackProcessingEvent(db, 'tx_finalized_paid');
  assert.equal(
    db.tables.sepay_webhook_events.has('tx_finalized_paid'),
    true,
    'Finalized outcome="paid" audit row MUST survive rollbackProcessingEvent',
  );
  assert.equal(db.tables.sepay_webhook_events.get('tx_finalized_paid').outcome, 'paid');

  await rollbackProcessingEvent(db, 'tx_in_flight');
  assert.equal(
    db.tables.sepay_webhook_events.has('tx_in_flight'),
    false,
    'In-flight outcome="processing" row should be deleted on rollback',
  );

  // End-to-end stalled worker guard inside processSePayWebhook:
  // If another worker already finalized the event to 'paid' before this stalled worker's order update fails,
  // rollback MUST NOT erase the finalized 'paid' row!
  const t0 = Date.parse('2026-12-16T15:30:00.000Z');
  const nowMs = Date.parse('2026-12-16T15:35:00.000Z');
  const dbStalled = createInMemorySepayDb({
    onBeforeExecute: ({ tableName, action, tables }) => {
      if (tableName === 'sepay_qr_orders' && action === 'update') {
        const ev = tables.sepay_webhook_events.get('98001');
        if (ev) {
          ev.outcome = 'paid';
          ev.verdict_success = true;
        }
        return { data: null, error: { code: '57014', message: 'Stalled worker DB timeout' } };
      }
      return null;
    },
  });
  const ord = await createSePayQrOrder(
    { so_tien: '50k', channel_id: '111', staff_id: '757091869183311872' },
    { db: dbStalled, config: TEST_CONFIG, now: () => t0 },
  );
  const body = {
    id: 98001,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:35:00',
    accountNumber: '0987659943',
    code: ord.order_code,
    transferType: 'in',
    transferAmount: 50000,
  };
  const rawBody = JSON.stringify(body);
  const headers = signSePayPayload(rawBody, TEST_CONFIG.webhookSecret, Math.floor(nowMs / 1000));
  const stalledRes = await processSePayWebhook(
    { headers, rawBody, body },
    { db: dbStalled, config: TEST_CONFIG, now: () => nowMs, triggerBotGhost: async () => {} },
  );
  assert.equal(stalledRes.httpStatus, 500);
  assert.equal(dbStalled.tables.sepay_webhook_events.has('98001'), true);
  assert.equal(dbStalled.tables.sepay_webhook_events.get('98001').outcome, 'paid');
  assert.equal(dbStalled.tables.sepay_webhook_events.get('98001').verdict_success, true);
});


