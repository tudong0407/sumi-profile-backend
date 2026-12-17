import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import {
  SUMI_QR_EMOJIS,
  maskAccountLast4,
  formatVnd,
  escapeDiscordText,
  formatVietnamTimeLabel,
  buildPendingQrMessagePayload,
  buildEditedOrderMessagePayload,
  buildChannelNoticePayload,
  buildAccountingLogPayload,
} from '../../cloudflare/sumi-api-router/sepayQrEdgePayloads.js';

import {
  DEFAULT_ACCOUNTING_CHANNEL_ID,
  DEFAULT_QR_TTL_MINUTES,
  SEPAY_MIN_VND,
  SEPAY_MAX_VND,
  parseVndAmountInput,
  normalizeAccountId,
  generateOrderCode,
  buildVietQrUrl,
  parseVietnamTransactionDate,
  verifySePayWebhookAuth,
  getSepayEdgeConfig,
  sanitizeOptionalBotGhostField,
  isOutboxJobActionable,
  dispatchBotGhostTrigger,
  createSepayQrEdgeEngine,
} from '../../cloudflare/sumi-api-router/sepayQrEdgeEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const PAYLOADS_PATH = path.join(ROOT, 'cloudflare', 'sumi-api-router', 'sepayQrEdgePayloads.js');
const ENGINE_PATH = path.join(ROOT, 'cloudflare', 'sumi-api-router', 'sepayQrEdgeEngine.js');

const TEST_ACCOUNT = '0987659943';
const TEST_SECRET = 'whsec_cf_edge_super_secret_hmac_key_do_not_log';
const TEST_API_KEY = 'sepay_apikey_cf_edge_secret_987654321';
const TEST_BOTGHOST_URL = 'https://api.botghost.com/webhook/1026096141273661450/sepay_sync';
const TEST_BOTGHOST_KEY = 'bg_edge_webhook_secret_token_do_not_log';

// ---------------------------------------------------------------------------
// Real Cloudflare Durable Object SQLite + Storage Adapter over node:sqlite
// ---------------------------------------------------------------------------
function createDoSqliteHarness() {
  const db = new DatabaseSync(':memory:');
  let alarmMs = null;
  const alarmHistory = [];
  let deleteAlarmCalls = 0;

  const sql = {
    exec(query, ...params) {
      const stmt = db.prepare(query);
      const trimmed = String(query).trim();
      const returnsRows = /^(?:SELECT|PRAGMA|WITH|EXPLAIN)\b/i.test(trimmed) || /\bRETURNING\b/i.test(trimmed);
      if (returnsRows) {
        const rows = stmt.all(...params).map((r) => ({ ...r }));
        return {
          toArray: () => rows,
          one: () => {
            if (rows.length !== 1) {
              throw new Error(`Expected exactly 1 row, got ${rows.length}`);
            }
            return rows[0];
          },
          [Symbol.iterator]: () => rows[Symbol.iterator](),
        };
      }
      stmt.run(...params);
      return {
        toArray: () => [],
        one: () => {
          throw new Error('Query returned no rows');
        },
        [Symbol.iterator]: () => [][Symbol.iterator](),
      };
    },
  };

  const storage = {
    sql,
    transactionSync(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore rollback error
        }
        throw err;
      }
    },
    async setAlarm(tsMs) {
      alarmMs = tsMs;
      alarmHistory.push(tsMs);
    },
    async getAlarm() {
      return alarmMs;
    },
    async deleteAlarm() {
      alarmMs = null;
      deleteAlarmCalls += 1;
    },
  };

  return {
    db,
    sql,
    storage,
    getAlarm: () => alarmMs,
    getAlarmHistory: () => [...alarmHistory],
    getDeleteAlarmCalls: () => deleteAlarmCalls,
  };
}

function createTestEnv(overrides = {}) {
  return {
    SEPAY_BANK_CODE: 'MBBank',
    SEPAY_ACCOUNT_NUMBER: TEST_ACCOUNT,
    SEPAY_ACCOUNT_NAME: 'Lê Văn Kiệt',
    SEPAY_WEBHOOK_SECRET: TEST_SECRET,
    SEPAY_WEBHOOK_API_KEY: TEST_API_KEY,
    SEPAY_WEBHOOK_AUTH_MODE: 'hmac',
    SEPAY_ACCOUNTING_CHANNEL_ID: DEFAULT_ACCOUNTING_CHANNEL_ID,
    SEPAY_QR_TTL_MINUTES: '30',
    SEPAY_AUDIT_RETENTION_DAYS: '180',
    SEPAY_BOTGHOST_WEBHOOK_URL: TEST_BOTGHOST_URL,
    SEPAY_BOTGHOST_WEBHOOK_KEY: TEST_BOTGHOST_KEY,
    SEPAY_MODE: 'sandbox',
    ...overrides,
  };
}

function createCaptureLogger() {
  const entries = [];
  return {
    entries,
    log: (msg) => entries.push({ level: 'log', msg: String(msg) }),
    info: (msg) => entries.push({ level: 'info', msg: String(msg) }),
    warn: (msg) => entries.push({ level: 'warn', msg: String(msg) }),
    error: (msg) => entries.push({ level: 'error', msg: String(msg) }),
    allText: () => entries.map((e) => e.msg).join('\n'),
  };
}

function signHmacRaw(rawBytes, timestampSec, secret = TEST_SECRET) {
  const buf = Buffer.isBuffer(rawBytes)
    ? rawBytes
    : (rawBytes instanceof Uint8Array ? Buffer.from(rawBytes) : Buffer.from(String(rawBytes), 'utf8'));
  const hex = crypto
    .createHmac('sha256', secret)
    .update(`${timestampSec}.`)
    .update(buf)
    .digest('hex');
  return `sha256=${hex}`;
}

function makeSignedWebhookRequest(payloadObj, { nowMs, secret = TEST_SECRET, rawStringOverride = null, timestampOverride = null } = {}) {
  const rawStr = rawStringOverride ?? JSON.stringify(payloadObj);
  const rawBytes = new TextEncoder().encode(rawStr);
  const tsSec = timestampOverride ?? Math.floor(nowMs / 1000);
  const sig = signHmacRaw(rawBytes, tsSec, secret);
  return {
    headers: {
      'X-SePay-Timestamp': String(tsSec),
      'X-SePay-Signature': sig,
    },
    rawBytes,
    body: payloadObj,
  };
}

// ---------------------------------------------------------------------------
// 1. Static Check: STRICTLY ZERO node:* imports in Cloudflare Edge modules
// ---------------------------------------------------------------------------
test('Cloudflare Edge SePay modules have strictly ZERO node:* imports or Node Buffer usage', () => {
  for (const filePath of [PAYLOADS_PATH, ENGINE_PATH]) {
    const src = fs.readFileSync(filePath, 'utf8');
    assert.equal(
      /from\s+['"]node:/.test(src),
      false,
      `${path.basename(filePath)} must NOT import any node:* module`,
    );
    assert.equal(
      /import\s*\(\s*['"]node:/.test(src),
      false,
      `${path.basename(filePath)} must NOT dynamically import any node:* module`,
    );
    assert.equal(
      /\brequire\s*\(/.test(src),
      false,
      `${path.basename(filePath)} must NOT call require()`,
    );
    assert.equal(
      /\bBuffer\./.test(src),
      false,
      `${path.basename(filePath)} must NOT rely on Node global Buffer`,
    );
    assert.equal(
      /\bprocess\.env\b/.test(src),
      false,
      `${path.basename(filePath)} must NOT reference process.env`,
    );
  }
});

// ---------------------------------------------------------------------------
// 2. VND Shorthand Amount Parser (BigInt exactness & boundaries)
// ---------------------------------------------------------------------------
test('parseVndAmountInput parses all Vietnamese shorthands and rejects invalid/fractional/out-of-range inputs', () => {
  const validCases = [
    ['10k', 10_000],
    ['20K', 20_000],
    ['500k', 500_000],
    ['1m', 1_000_000],
    ['2M', 2_000_000],
    ['1.5m', 1_500_000],
    ['1,5m', 1_500_000],
    ['1m5', 1_500_000],
    ['1.5k', 1_500],
    ['1k5', 1_500],
    ['1tr', 1_000_000],
    ['1tr2', 1_200_000],
    ['2tr5', 2_500_000],
    ['50.000', 50_000],
    ['1.200.000', 1_200_000],
    ['500,000', 500_000],
    ['10000', 10_000],
    ['50k đ', 50_000],
    ['100.000 vnd', 100_000],
    ['250k VNĐ', 250_000],
    [SEPAY_MIN_VND, 1_000],
    [SEPAY_MAX_VND, 499_999_999],
  ];

  for (const [input, expected] of validCases) {
    const res = parseVndAmountInput(input);
    assert.equal(res.ok, true, `Expected ${JSON.stringify(input)} to parse cleanly, got ${JSON.stringify(res)}`);
    assert.equal(res.amount, expected, `Amount mismatch for ${JSON.stringify(input)}`);
  }

  const invalidCases = [
    ['', 'INVALID_AMOUNT'],
    ['   ', 'INVALID_AMOUNT'],
    [null, 'INVALID_AMOUNT'],
    [undefined, 'INVALID_AMOUNT'],
    ['{option_so_tien}', 'INVALID_AMOUNT'],
    ['null', 'INVALID_AMOUNT'],
    ['abc', 'INVALID_AMOUNT'],
    ['50.00', 'INVALID_AMOUNT'],
    ['1,20.000', 'INVALID_AMOUNT'],
    ['0', 'AMOUNT_OUT_OF_RANGE'],
    ['999', 'AMOUNT_OUT_OF_RANGE'],
    ['-10k', 'AMOUNT_OUT_OF_RANGE'],
    ['500m', 'AMOUNT_OUT_OF_RANGE'],
    ['500000000', 'AMOUNT_OUT_OF_RANGE'],
    ['1.5555k', 'FRACTIONAL_VND'],
    ['1.1234567m', 'FRACTIONAL_VND'],
    [1000.5, 'INVALID_AMOUNT'],
  ];

  for (const [input, expectedErr] of invalidCases) {
    const res = parseVndAmountInput(input);
    assert.equal(res.ok, false, `Expected ${JSON.stringify(input)} to fail`);
    assert.equal(res.error, expectedErr, `Error code mismatch for ${JSON.stringify(input)}`);
  }
});

// ---------------------------------------------------------------------------
// 3. Utilities: Order Code (WebCrypto), VietQR URL, UTC+7 Date Parser, Sanitizer
// ---------------------------------------------------------------------------
test('generateOrderCode, buildVietQrUrl, parseVietnamTransactionDate, normalizeAccountId, sanitizeOptionalBotGhostField', () => {
  // 2026-12-16T17:30:00Z == 2026-12-17 00:30:00 UTC+7
  const utcMs = Date.UTC(2026, 11, 16, 17, 30, 0);
  const codes = new Set();
  for (let i = 0; i < 40; i += 1) {
    const c = generateOrderCode(utcMs);
    assert.match(c, /^SDCK261217[0-9]{10}$/);
    assert.equal(c.length, 20);
    codes.add(c);
  }
  assert.ok(codes.size >= 38, 'Unbiased WebCrypto generator should produce unique order codes');

  const qrUrl = buildVietQrUrl({
    bankCode: 'MBBank',
    accountNumber: TEST_ACCOUNT,
    amount: 100000,
    orderCode: 'sdck2612171234567890',
  });
  assert.equal(
    qrUrl,
    'https://vietqr.app/img?acc=0987659943&bank=MBBank&amount=100000&des=SDCK2612171234567890&template=compact',
  );

  // Vietnam UTC+7 date parser
  const parsedVn = parseVietnamTransactionDate('2026-12-16 22:30:00');
  assert.ok(parsedVn instanceof Date);
  assert.equal(parsedVn.toISOString(), '2026-12-16T15:30:00.000Z');
  assert.equal(parseVietnamTransactionDate('2026-02-31 12:00:00'), null);
  assert.equal(parseVietnamTransactionDate('2026-13-01 12:00:00'), null);
  assert.equal(parseVietnamTransactionDate('not-a-date'), null);
  const parsedIso = parseVietnamTransactionDate('2026-12-16T15:30:00Z');
  assert.equal(parsedIso?.toISOString(), '2026-12-16T15:30:00.000Z');

  assert.equal(normalizeAccountId('vqrq-0012 34'), 'VQRQ001234');
  assert.equal(normalizeAccountId(' 0987-659-943 '), '0987659943');

  assert.equal(sanitizeOptionalBotGhostField('{option_ghi_chu}'), null);
  assert.equal(sanitizeOptionalBotGhostField('null'), null);
  assert.equal(sanitizeOptionalBotGhostField('undefined'), null);
  assert.equal(sanitizeOptionalBotGhostField('  Đơn mua gói VIP  '), 'Đơn mua gói VIP');
});

// ---------------------------------------------------------------------------
// 4. WebCrypto verifySePayWebhookAuth (HMAC raw bytes + ApiKey SHA-256)
// ---------------------------------------------------------------------------
test('verifySePayWebhookAuth validates exact raw-byte HMAC-SHA256, UTF-8, skew, fail-closed, and ApiKey SHA-256', async () => {
  const nowMs = Date.UTC(2026, 11, 16, 15, 0, 0);
  const nowSec = Math.floor(nowMs / 1000);
  const cfg = getSepayEdgeConfig(createTestEnv());

  // 4a. Exact raw UTF-8 bytes with Vietnamese text & emoji (not re-encoded)
  const rawStr = '{"id":101,"content":"Chuyển khoản gói ✨ SuMi","transferAmount":100000,"code":"SDCK2612160000000001"}';
  const rawBytes = new TextEncoder().encode(rawStr);
  const validSig = signHmacRaw(rawBytes, nowSec, TEST_SECRET);

  const okObj = await verifySePayWebhookAuth({
    headers: { 'X-SePay-Timestamp': String(nowSec), 'X-SePay-Signature': validSig },
    rawBytes,
    config: cfg,
    nowMs,
  });
  assert.equal(okObj.ok, true);
  assert.equal(okObj.mode, 'hmac');

  // Also works with Web standard Headers object
  const webHeaders = new Headers({
    'x-sepay-timestamp': String(nowSec),
    'x-sepay-signature': validSig,
  });
  const okHeaders = await verifySePayWebhookAuth({
    headers: webHeaders,
    rawBytes,
    config: cfg,
    nowMs,
  });
  assert.equal(okHeaders.ok, true);

  // 4b. Tampered single raw byte (e.g., extra trailing space) -> 401
  const tamperedBytes = new TextEncoder().encode(`${rawStr} `);
  const tamperedRes = await verifySePayWebhookAuth({
    headers: { 'X-SePay-Timestamp': String(nowSec), 'X-SePay-Signature': validSig },
    rawBytes: tamperedBytes,
    config: cfg,
    nowMs,
  });
  assert.equal(tamperedRes.ok, false);
  assert.equal(tamperedRes.error, 'INVALID_HMAC_SIGNATURE');

  // 4c. Timestamp skew > 300s (past & future) -> fail
  const staleRes = await verifySePayWebhookAuth({
    headers: {
      'X-SePay-Timestamp': String(nowSec - 301),
      'X-SePay-Signature': signHmacRaw(rawBytes, nowSec - 301, TEST_SECRET),
    },
    rawBytes,
    config: cfg,
    nowMs,
  });
  assert.equal(staleRes.ok, false);
  assert.equal(staleRes.error, 'TIMESTAMP_OUT_OF_WINDOW');

  const futureRes = await verifySePayWebhookAuth({
    headers: {
      'X-SePay-Timestamp': String(nowSec + 301),
      'X-SePay-Signature': signHmacRaw(rawBytes, nowSec + 301, TEST_SECRET),
    },
    rawBytes,
    config: cfg,
    nowMs,
  });
  assert.equal(futureRes.ok, false);
  assert.equal(futureRes.error, 'TIMESTAMP_OUT_OF_WINDOW');

  // 4d. Empty secret -> fail-closed
  const noSecretRes = await verifySePayWebhookAuth({
    headers: { 'X-SePay-Timestamp': String(nowSec), 'X-SePay-Signature': validSig },
    rawBytes,
    config: { ...cfg, webhookSecret: '' },
    nowMs,
  });
  assert.equal(noSecretRes.ok, false);
  assert.equal(noSecretRes.error, 'WEBHOOK_SECRET_NOT_CONFIGURED');

  // 4e. ApiKey mode (SHA-256 constant-time digest compare)
  const apiCfg = getSepayEdgeConfig(createTestEnv({ SEPAY_WEBHOOK_AUTH_MODE: 'apikey' }));
  const apiOk = await verifySePayWebhookAuth({
    headers: new Headers({ Authorization: `Apikey ${TEST_API_KEY}` }),
    rawBytes,
    config: apiCfg,
    nowMs,
  });
  assert.equal(apiOk.ok, true);
  assert.equal(apiOk.mode, 'apikey');

  const apiWrongLen = await verifySePayWebhookAuth({
    headers: { Authorization: 'Apikey short' },
    rawBytes,
    config: apiCfg,
    nowMs,
  });
  assert.equal(apiWrongLen.ok, false);
  assert.equal(apiWrongLen.error, 'INVALID_APIKEY');

  const apiUnconfigured = await verifySePayWebhookAuth({
    headers: { Authorization: `Apikey ${TEST_API_KEY}` },
    rawBytes,
    config: { ...apiCfg, webhookApiKey: '' },
    nowMs,
  });
  assert.equal(apiUnconfigured.ok, false);
  assert.equal(apiUnconfigured.error, 'WEBHOOK_API_KEY_NOT_CONFIGURED');
});

// ---------------------------------------------------------------------------
// 5. Discord Payloads: Parity, Single-Backtick Inline Escape, Dynamic TTL, Zero QR on Edits
// ---------------------------------------------------------------------------
test('sepayQrEdgePayloads preserves exact SuMi V2 structure, escapes single backticks in inline code, and uses dynamic TTL', () => {
  assert.equal(maskAccountLast4(TEST_ACCOUNT), '****9943');
  assert.equal(formatVnd(1_500_000), '1.500.000 VND');
  assert.equal(formatVietnamTimeLabel('2026-12-16T15:30:00.000Z'), '22:30:00 16/12/2026 (UTC+7)');

  const order15m = {
    order_code: 'SDCK2612161234567890',
    guild_id: '1026096141273661450',
    channel_id: '111111111111111111',
    message_id: '222222222222222222',
    staff_id: '757091869183311872',
    note: 'Đơn @everyone @here ```code```',
    bank_code: 'MBBank',
    account_number: TEST_ACCOUNT,
    account_name: 'Lê Văn Kiệt',
    expected_amount: 100_000,
    status: 'pending',
    qr_url: 'https://vietqr.app/img?acc=0987659943&bank=MBBank&amount=100000&des=SDCK2612161234567890&template=qronly',
    expires_at: '2026-12-16T16:15:00.000Z',
    metadata: { ttl_minutes: 15 },
  };

  const pending = buildPendingQrMessagePayload(order15m);
  assert.equal(pending.flags, 32768);
  assert.equal(pending.components[0].type, 17);
  assert.equal(pending.components[0].accent_color, 0x3b82f6);
  const pendingGallery = pending.components[0].components.find((c) => c.type === 12);
  assert.ok(pendingGallery, 'Pending card must include Media Gallery (type 12)');
  assert.equal('description' in pendingGallery.items[0], false, 'Media Gallery must omit description so Discord does not overlay ALT badge on QR');
  const pendingJson = JSON.stringify(pending);
  assert.ok(pendingJson.includes(SUMI_QR_EMOJIS.SETTING));
  assert.ok(pendingJson.includes('Vui lòng chuyển **đúng số tiền** và **giữ nguyên nội dung**.'));
  assert.equal(pendingJson.includes('Hệ thống SePay tự động xác nhận'), false, 'Pending QR must keep short warning only');
  assert.ok(pendingJson.includes('-# '), 'Pending QR must place expiry/staff/note in compact subtext footer');
  assert.equal(pendingJson.includes('@everyone'), false);

  // Single-backtick breakout test in order_code / sepay_tx_id across edited/notice/accounting (all Components V2!)
  const hostileRef = 'FT`spoof`26@everyone';
  for (const evType of ['paid', 'amount_mismatch', 'paid_late', 'expired']) {
    const edited = buildEditedOrderMessagePayload(order15m, {
      event_type: evType,
      transfer_amount: evType === 'amount_mismatch' ? 80_000 : 100_000,
      reference_code: hostileRef,
      transaction_date_utc: '2026-12-16T16:20:00.000Z',
    });
    assert.equal(edited.flags, 32768);
    assert.equal(edited.components[0].type, 17);
    assert.equal(edited.components[0].components.some((c) => c.type === 12), false);
    const s = JSON.stringify(edited);
    assert.equal(s.includes('vietqr.app'), false, `${evType} edited card must strip QR URL`);
    assert.equal(s.includes(TEST_ACCOUNT), false, `${evType} edited card must never expose full account`);
    assert.equal(s.includes('Tài khoản nhận'), false, `${evType} edited card must omit single-account field`);
    assert.equal(s.includes('Mã tham chiếu'), false, `${evType} edited card must omit reference code`);
    assert.equal(s.includes('FT`spoof'), false, `${evType} must not leak hostile ref`);
    if (evType === 'paid_late') {
      assert.ok(s.includes('SAU 15 PHÚT'), 'paid_late title must use dynamic TTL');
      assert.ok(s.includes('hết hạn 15 phút'), 'paid_late footer must use dynamic TTL');
    }
    if (evType === 'expired') {
      assert.ok(s.includes('(15 PHÚT)'), 'expired title must use dynamic TTL');
    }
  }

  const lateNotice = buildChannelNoticePayload(order15m, {
    event_type: 'paid_late',
    transfer_amount: 100_000,
    reference_code: hostileRef,
    transaction_date_utc: '2026-12-16T16:20:00.000Z',
  });
  assert.equal(lateNotice.flags, 32768, 'Channel notice must use Components V2');
  assert.equal('content' in lateNotice, false, 'Components V2 must not set top-level content');
  assert.equal('embeds' in lateNotice, false, 'Components V2 must not set top-level embeds');
  assert.equal(lateNotice.components[0].type, 17);
  assert.ok(JSON.stringify(lateNotice).includes('sau 15 phút'));
  assert.equal(JSON.stringify(lateNotice).includes('Tài khoản nhận'), false);
  assert.equal(JSON.stringify(lateNotice).includes('Mã tham chiếu'), false);
  assert.equal(JSON.stringify(lateNotice).includes('FT`spoof'), false);

  const acctLate = buildAccountingLogPayload(order15m, {
    event_type: 'paid_late',
    transfer_amount: 100_000,
    reference_code: hostileRef,
    sepay_tx_id: 'tx`999',
    transaction_date_utc: '2026-12-16T16:20:00.000Z',
  });
  assert.equal(acctLate.flags, 32768, 'Accounting log must use Components V2');
  assert.equal('embeds' in acctLate, false, 'Components V2 accounting log must not set top-level embeds');
  assert.equal(acctLate.components[0].type, 17);
  assert.ok(JSON.stringify(acctLate).includes('sau 15 phút'));
  assert.equal(JSON.stringify(acctLate).includes('Ngân hàng / Tài khoản'), false);
  assert.equal(JSON.stringify(acctLate).includes('Mã tham chiếu'), false);
  assert.equal(JSON.stringify(acctLate).includes('tx`999'), false);
  assert.equal(buildChannelNoticePayload(order15m, { event_type: 'expired' }), null);
  assert.equal(buildChannelNoticePayload(order15m, { event_type: 'duplicate_payment' }), null);
  assert.equal(buildAccountingLogPayload(order15m, { event_type: 'expired' }), null);
});

// ---------------------------------------------------------------------------
// 6. Real SQLite Atomic processWebhook Matrix + Order Collision Retry + Health Stats
// ---------------------------------------------------------------------------
test('processWebhook atomic SQLite matrix: paid, replay, duplicate_payment, amount_mismatch, paid_late, unmatched, wrong_account, outgoing', async () => {
  let currentNowMs = Date.UTC(2026, 11, 16, 15, 0, 0); // 22:00:00 UTC+7
  const harness = createDoSqliteHarness();
  const logger = createCaptureLogger();
  const engine = createSepayQrEdgeEngine({
    sql: harness.sql,
    storage: harness.storage,
    env: createTestEnv(),
    nowFn: () => currentNowMs,
    logger,
  });
  engine.initSchema();

  // Create order 1 (bound) -> 100k
  const o1 = await engine.createOrder({
    so_tien: '100k',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
    note: 'VIP package',
  });
  assert.equal(o1.ok, true);
  assert.equal(o1.httpStatus, 200);
  assert.equal(o1.body.amount, 100_000);
  assert.equal(o1.body.account_last4, '****9943');
  assert.equal(harness.getAlarm(), currentNowMs + 30 * 60 * 1000, 'createOrder must arm alarm at exact expires_at_ms');

  const bind1 = await engine.bindOrderMessage(o1.body.order_code, {
    channelId: '111111111111111111',
    messageId: '222222222222222222',
  });
  assert.equal(bind1.ok, true);
  assert.deepEqual(bind1.triggers, []);

  // Public status before payment
  const pubBefore = engine.getOrderPublicStatus(o1.body.order_code);
  assert.equal(pubBefore.httpStatus, 200);
  assert.equal(pubBefore.body.status, 'pending');
  assert.equal(pubBefore.body.amount_due, 100_000);
  assert.equal(JSON.stringify(pubBefore.body).includes(TEST_ACCOUNT), false);

  // 6a. Underpayment -> amount_mismatch (keeps status='pending', returns 200 { success: false })
  currentNowMs += 5 * 60 * 1000; // 22:05:00 UTC+7
  const underpay = await engine.processWebhook(makeSignedWebhookRequest({
    id: 1001,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:05:00',
    accountNumber: TEST_ACCOUNT,
    code: o1.body.order_code.toLowerCase(), // case-insensitive code match
    content: 'NGUYEN VAN A chuyen tien',
    transferType: 'in',
    transferAmount: 80_000,
    referenceCode: 'FT_UNDER_1',
    description: 'Private sender memo do not log',
  }, { nowMs: currentNowMs }));
  assert.equal(underpay.httpStatus, 200);
  assert.deepEqual(underpay.body, { success: false });
  assert.equal(underpay.triggers.length, 1);
  assert.equal(underpay.triggers[0].event_type, 'amount_mismatch');
  assert.equal(engine.getOrderPublicStatus(o1.body.order_code).body.status, 'pending');

  // 6b. Exact payment -> paid (200 { success: true })
  currentNowMs += 2 * 60 * 1000; // 22:07:00 UTC+7
  const exactReq = makeSignedWebhookRequest({
    id: 1002,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:07:00',
    accountNumber: TEST_ACCOUNT,
    code: o1.body.order_code,
    content: 'NGUYEN VAN A thanh toan du',
    transferType: 'in',
    transferAmount: 100_000,
    referenceCode: 'FT_PAID_1',
  }, { nowMs: currentNowMs });
  const paidRes = await engine.processWebhook(exactReq);
  assert.equal(paidRes.httpStatus, 200);
  assert.deepEqual(paidRes.body, { success: true });
  assert.equal(paidRes.triggers.length, 1);
  assert.equal(paidRes.triggers[0].event_type, 'paid');
  assert.equal(engine.getOrderPublicStatus(o1.body.order_code).body.status, 'paid');
  assert.equal(engine.getOrderPublicStatus(o1.body.order_code).body.amount_due, 0);

  // 6c. Replay of SAME sepay_tx_id (1002) -> 200 { success: true }, ZERO duplicate triggers!
  const replayRes = await engine.processWebhook(exactReq);
  assert.equal(replayRes.httpStatus, 200);
  assert.deepEqual(replayRes.body, { success: true });
  assert.deepEqual(replayRes.triggers, []);

  // 6d. Second distinct transaction on already 'paid' order -> duplicate_payment (accounting ONLY)
  const dupRes = await engine.processWebhook(makeSignedWebhookRequest({
    id: 1003,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:08:00',
    accountNumber: TEST_ACCOUNT,
    code: o1.body.order_code,
    transferType: 'in',
    transferAmount: 100_000,
    referenceCode: 'FT_DUP_1',
  }, { nowMs: currentNowMs }));
  assert.equal(dupRes.httpStatus, 200);
  assert.deepEqual(dupRes.body, { success: false });
  assert.equal(dupRes.triggers.length, 1);
  assert.equal(dupRes.triggers[0].event_type, 'duplicate_payment');

  const dupClaim = await engine.claimNextOutboxJob({ jobId: dupRes.triggers[0].job_id });
  assert.equal(dupClaim.body.has_job, 'true');
  assert.equal(dupClaim.body.has_edit, 'false');
  assert.equal(dupClaim.body.has_channel_notice, 'false');
  assert.equal(dupClaim.body.has_accounting_log, 'true');

  // 6e. Late payment (UTC+7 transactionDate 1 second past expires_at)
  const o2 = await engine.createOrder({
    so_tien: '200k',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
  });
  // o2 created at 22:07:00 UTC+7 -> expires at 22:37:00 UTC+7
  const lateRes = await engine.processWebhook(makeSignedWebhookRequest({
    id: 1004,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:37:01', // 1s past expires_at in UTC+7!
    accountNumber: TEST_ACCOUNT,
    code: o2.body.order_code,
    transferType: 'in',
    transferAmount: 200_000,
    referenceCode: 'FT_LATE_1',
  }, { nowMs: currentNowMs }));
  assert.equal(lateRes.httpStatus, 200);
  assert.deepEqual(lateRes.body, { success: false });
  assert.equal(lateRes.triggers.length, 1);
  assert.equal(lateRes.triggers[0].event_type, 'paid_late');
  assert.equal(engine.getOrderPublicStatus(o2.body.order_code).body.status, 'paid_late');

  // 6f. Empty `code` even when `content` contains valid order_code -> NEVER regex-parse content!
  const o3 = await engine.createOrder({
    so_tien: '50k',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
  });
  const emptyCodeRes = await engine.processWebhook(makeSignedWebhookRequest({
    id: 1005,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:08:00',
    accountNumber: TEST_ACCOUNT,
    code: null,
    content: `Thanh toan ${o3.body.order_code} ngay`,
    transferType: 'in',
    transferAmount: 50_000,
  }, { nowMs: currentNowMs }));
  assert.equal(emptyCodeRes.httpStatus, 200);
  assert.deepEqual(emptyCodeRes.body, { success: false });
  assert.deepEqual(emptyCodeRes.triggers, []);
  assert.equal(engine.getOrderPublicStatus(o3.body.order_code).body.status, 'pending');

  // 6g. Wrong receiving account -> rejected, no outbox
  const wrongAccRes = await engine.processWebhook(makeSignedWebhookRequest({
    id: 1006,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:08:00',
    accountNumber: '9999999999',
    code: o3.body.order_code,
    transferType: 'in',
    transferAmount: 50_000,
  }, { nowMs: currentNowMs }));
  assert.equal(wrongAccRes.httpStatus, 200);
  assert.deepEqual(wrongAccRes.body, { success: false });
  assert.deepEqual(wrongAccRes.triggers, []);
  assert.equal(engine.getOrderPublicStatus(o3.body.order_code).body.status, 'pending');

  // 6h. Outgoing transfer -> rejected, no outbox
  const outgoingRes = await engine.processWebhook(makeSignedWebhookRequest({
    id: 1007,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:08:00',
    accountNumber: TEST_ACCOUNT,
    code: o3.body.order_code,
    transferType: 'out',
    transferAmount: 50_000,
  }, { nowMs: currentNowMs }));
  assert.equal(outgoingRes.httpStatus, 200);
  assert.deepEqual(outgoingRes.body, { success: false });
  assert.deepEqual(outgoingRes.triggers, []);
  assert.equal(engine.getOrderPublicStatus(o3.body.order_code).body.status, 'pending');

  // 6i. Alphanumeric VA subAccount match & empty expected account fail-closed
  const vaHarness = createDoSqliteHarness();
  const vaEngine = createSepayQrEdgeEngine({
    sql: vaHarness.sql,
    storage: vaHarness.storage,
    env: createTestEnv({ SEPAY_ACCOUNT_NUMBER: 'VQRQ001234' }),
    nowFn: () => currentNowMs,
    logger: createCaptureLogger(),
  });
  vaEngine.initSchema();
  const oVa = await vaEngine.createOrder({
    so_tien: '50k',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
  });
  const vaPaid = await vaEngine.processWebhook(makeSignedWebhookRequest({
    id: 2001,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:08:00',
    accountNumber: '000011112222',
    subAccount: 'vqrq-0012 34',
    code: oVa.body.order_code,
    transferType: 'in',
    transferAmount: 50_000,
  }, { nowMs: currentNowMs }));
  assert.equal(vaPaid.httpStatus, 200);
  assert.deepEqual(vaPaid.body, { success: true });

  // Fail-closed when expected account is empty on both config and order row
  const emptyAccHarness = createDoSqliteHarness();
  const emptyAccEngine = createSepayQrEdgeEngine({
    sql: emptyAccHarness.sql,
    storage: emptyAccHarness.storage,
    env: createTestEnv({ SEPAY_ACCOUNT_NUMBER: '' }),
    nowFn: () => currentNowMs,
    logger: createCaptureLogger(),
  });
  emptyAccEngine.initSchema();
  emptyAccHarness.sql.exec(
    `INSERT INTO sepay_qr_orders (
      order_code, guild_id, channel_id, message_id, staff_id, staff_name, note,
      bank_code, account_number, account_name, expected_amount, status, qr_url,
      expires_at, expires_at_ms, metadata_json, created_at, created_at_ms, updated_at, updated_at_ms
    ) VALUES (?, ?, ?, NULL, ?, NULL, NULL, 'MBBank', '', 'Test', 50000, 'pending', 'https://vietqr.app/img', ?, ?, '{}', ?, ?, ?, ?)`,
    'SDCK2612169999999999',
    '1026096141273661450',
    '111111111111111111',
    '757091869183311872',
    new Date(currentNowMs + 1800_000).toISOString(),
    currentNowMs + 1800_000,
    new Date(currentNowMs).toISOString(),
    currentNowMs,
    new Date(currentNowMs).toISOString(),
    currentNowMs,
  );
  const failClosedAcc = await emptyAccEngine.processWebhook(makeSignedWebhookRequest({
    id: 3001,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:08:00',
    accountNumber: TEST_ACCOUNT,
    code: 'SDCK2612169999999999',
    transferType: 'in',
    transferAmount: 50_000,
  }, { nowMs: currentNowMs }));
  assert.equal(failClosedAcc.httpStatus, 200);
  assert.deepEqual(failClosedAcc.body, { success: false });
  assert.deepEqual(failClosedAcc.triggers, []);

  // 6j. Zero PII/secrets leaked in structured JSON logs
  const allLogs = logger.allText();
  assert.equal(allLogs.includes(TEST_ACCOUNT), false, 'Logs must NEVER contain full bank account');
  assert.equal(allLogs.includes(TEST_SECRET), false, 'Logs must NEVER contain webhook secret');
  assert.equal(allLogs.includes(TEST_BOTGHOST_KEY), false, 'Logs must NEVER contain BotGhost key');
  assert.equal(allLogs.includes('NGUYEN VAN A'), false, 'Logs must NEVER contain sender name/content');
  assert.equal(allLogs.includes('Private sender memo'), false, 'Logs must NEVER contain description');
  assert.ok(allLogs.includes('****9943'), 'Logs should include masked ****9943');
  for (const entry of logger.entries) {
    assert.doesNotThrow(() => JSON.parse(entry.msg), `Log entry must be valid JSON: ${entry.msg}`);
  }

  // Health stats contain zero PII
  const health = engine.getHealthStats();
  assert.equal(typeof health.pendingOrders, 'number');
  assert.equal(typeof health.pendingOutbox, 'number');
  assert.equal(health.mode, 'sandbox');
  assert.equal(JSON.stringify(health).includes(TEST_ACCOUNT), false);
});

// ---------------------------------------------------------------------------
// 7. SQLite Primary Key Collision Retry on createOrder
// ---------------------------------------------------------------------------
test('createOrder retries up to 5 times on SQLite PRIMARY KEY collision and returns ORDER_CODE_COLLISION when exhausted', async () => {
  const nowMs = Date.UTC(2026, 11, 16, 15, 0, 0);
  const harness = createDoSqliteHarness();
  let seq = 0;
  const fixedCodes = [
    'SDCK2612161111111111',
    'SDCK2612161111111111', // collides on order 2 attempt 1
    'SDCK2612162222222222', // succeeds on order 2 attempt 2
  ];
  const engine = createSepayQrEdgeEngine({
    sql: harness.sql,
    storage: harness.storage,
    env: createTestEnv(),
    nowFn: () => nowMs,
    logger: createCaptureLogger(),
    generateOrderCodeFn: () => fixedCodes[seq++] || 'SDCK2612161111111111',
  });
  engine.initSchema();

  const first = await engine.createOrder({ so_tien: '10k', channel_id: '111111111111111111', staff_id: '757091869183311872' });
  assert.equal(first.ok, true);
  assert.equal(first.body.order_code, 'SDCK2612161111111111');

  const second = await engine.createOrder({ so_tien: '20k', channel_id: '111111111111111111', staff_id: '757091869183311872' });
  assert.equal(second.ok, true);
  assert.equal(second.body.order_code, 'SDCK2612162222222222');

  const exhausted = await engine.createOrder({ so_tien: '30k', channel_id: '111111111111111111', staff_id: '757091869183311872' });
  assert.equal(exhausted.ok, false);
  assert.equal(exhausted.httpStatus, 500);
  assert.equal(exhausted.body.error, 'ORDER_CODE_COLLISION');
});

// ---------------------------------------------------------------------------
// 8. Webhook-Before-Bind Race, Non-Edit Pending Guard, Idempotent Bind, Actionable Claim Guard
// ---------------------------------------------------------------------------
test('bindOrderMessage handles webhook-before-bind race, pending duplicate_payment guard, and idempotent retries', async () => {
  const nowMs = Date.UTC(2026, 11, 16, 15, 0, 0);
  const harness = createDoSqliteHarness();
  const engine = createSepayQrEdgeEngine({
    sql: harness.sql,
    storage: harness.storage,
    env: createTestEnv(),
    nowFn: () => nowMs,
    logger: createCaptureLogger(),
  });
  engine.initSchema();

  // Order created without message_id yet
  const created = await engine.createOrder({
    so_tien: '100k',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
  });
  const code = created.body.order_code;

  // 1) Webhook 'paid' arrives BEFORE Discord message bind
  const paidRes = await engine.processWebhook(makeSignedWebhookRequest({
    id: 5001,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:01:00',
    accountNumber: TEST_ACCOUNT,
    code,
    transferType: 'in',
    transferAmount: 100_000,
    referenceCode: 'FT_RACE_1',
  }, { nowMs }));
  assert.equal(paidRes.body.success, true);

  // BotGhost claims & completes notice + accounting (has_edit='false' because message_id is null)
  const claimPaid = await engine.claimNextOutboxJob({ jobId: paidRes.triggers[0].job_id });
  assert.equal(claimPaid.body.has_job, 'true');
  assert.equal(claimPaid.body.has_edit, 'false');
  assert.equal(claimPaid.body.has_channel_notice, 'true');
  assert.equal(claimPaid.body.has_accounting_log, 'true');
  const ackPaid = await engine.ackOutboxJob(claimPaid.body.job_id, { ok: true });
  assert.equal(ackPaid.body.status, 'done');

  // 2) Duplicate payment arrives BEFORE bind (creates pending accounting-only job with edit_payload=null)
  const dupRes = await engine.processWebhook(makeSignedWebhookRequest({
    id: 5002,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:02:00',
    accountNumber: TEST_ACCOUNT,
    code,
    transferType: 'in',
    transferAmount: 100_000,
    referenceCode: 'FT_RACE_DUP',
  }, { nowMs }));
  assert.equal(dupRes.body.success, false);

  // 3) Now bindOrderMessage arrives! Must BOTH backfill dup job AND create editbind_paid_... so QR card is edited!
  const bindRes = await engine.bindOrderMessage(code, {
    channelId: '111111111111111111',
    messageId: '999888777666555444',
  });
  assert.equal(bindRes.ok, true);
  assert.equal(bindRes.body.triggered_edit, true);
  const expectedEditJobId = `editbind_paid_${code}_999888777666555444`;
  assert.ok(
    bindRes.triggers.some((t) => t.job_id === expectedEditJobId && t.event_type === 'paid'),
    'Pending duplicate_payment must NOT suppress edit-only job creation for paid order',
  );

  // Verify the edit-only job claims cleanly with has_edit='true' and zero QR URL
  const editClaim = await engine.claimNextOutboxJob({ jobId: expectedEditJobId });
  assert.equal(editClaim.body.has_job, 'true');
  assert.equal(editClaim.body.has_edit, 'true');
  assert.equal(editClaim.body.has_channel_notice, 'false');
  assert.equal(editClaim.body.has_accounting_log, 'false');
  assert.equal(editClaim.body.edit_payload_json.includes('vietqr.app'), false);

  // 4) Idempotent bind retry with same messageId must NOT duplicate edit job
  const bindRetry = await engine.bindOrderMessage(code, {
    channelId: '111111111111111111',
    messageId: '999888777666555444',
  });
  assert.equal(bindRetry.ok, true);
  assert.equal(bindRetry.body.triggered_edit, false);
  assert.equal(
    bindRetry.triggers.some((t) => t.job_id === expectedEditJobId),
    false,
    'Idempotent bind retry must not re-create editbind job',
  );

  // 5) Actionable outbox guard: manually insert a non-actionable pending row (edit_payload only, message_id=NULL)
  harness.sql.exec(
    `INSERT INTO sepay_discord_outbox (
      job_id, order_code, event_type, channel_id, message_id, accounting_channel_id,
      edit_payload_json, channel_notice_payload_json, accounting_payload_json,
      status, attempts, last_error, claimable_at_ms, next_retry_at, next_retry_at_ms,
      created_at, created_at_ms, updated_at, updated_at_ms
    ) VALUES (?, ?, 'expired', '111111111111111111', NULL, ?, '{"flags":32768}', NULL, NULL, 'pending', 0, NULL, ?, ?, ?, ?, ?, ?, ?)`,
    'non_actionable_expired_job',
    code,
    DEFAULT_ACCOUNTING_CHANNEL_ID,
    nowMs,
    new Date(nowMs).toISOString(),
    nowMs,
    new Date(nowMs).toISOString(),
    nowMs,
    new Date(nowMs).toISOString(),
    nowMs,
  );
  assert.equal(isOutboxJobActionable({ edit_payload: { flags: 32768 }, message_id: null }), false);
  const explicitNonAct = await engine.claimNextOutboxJob({ jobId: 'non_actionable_expired_job' });
  assert.equal(explicitNonAct.body.has_job, 'false', 'Explicit jobId claim must reject non-actionable job');
});

// ---------------------------------------------------------------------------
// 9. Real DO Alarm Lifecycle: Expiry (Unbound vs Bound), Backoff Retry, Stale Claim (>90s), Immutable Done, Audit Purge (>180d)
// ---------------------------------------------------------------------------
test('handleAlarm manages expiry (bound vs unbound), backoff retries, stale claim recovery (>90s), immutable done ack, and 180d audit purge', async () => {
  let currentNowMs = Date.UTC(2026, 11, 16, 15, 0, 0);
  const harness = createDoSqliteHarness();
  const engine = createSepayQrEdgeEngine({
    sql: harness.sql,
    storage: harness.storage,
    env: createTestEnv(),
    nowFn: () => currentNowMs,
    logger: createCaptureLogger(),
  });
  engine.initSchema();

  // 9a. Unbound pending order expires -> skips outbox, deletes alarm when idle
  const unbound = await engine.createOrder({
    so_tien: '50k',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
  });
  const expMs = currentNowMs + 30 * 60 * 1000;
  assert.equal(harness.getAlarm(), expMs);

  currentNowMs = expMs + 1000;
  const alarmUnbound = await engine.handleAlarm();
  assert.equal(alarmUnbound.expiredCount, 1);
  assert.equal(alarmUnbound.triggers.length, 0, 'Unbound expired order must skip outbox');
  assert.equal(alarmUnbound.nextAlarmMs, null);
  assert.equal(harness.getAlarm(), null, 'Idle DO must delete alarm');
  assert.equal(engine.getOrderPublicStatus(unbound.body.order_code).body.status, 'expired');

  // 9b. Bound pending order expires -> creates edit-only outbox + trigger
  const bound = await engine.createOrder({
    so_tien: '75k',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
  });
  await engine.bindOrderMessage(bound.body.order_code, {
    channelId: '111111111111111111',
    messageId: '333333333333333333',
  });

  currentNowMs += 30 * 60 * 1000 + 1000;
  const alarmBound = await engine.handleAlarm();
  assert.equal(alarmBound.expiredCount, 1);
  assert.equal(alarmBound.triggers.length, 1);
  assert.equal(alarmBound.triggers[0].event_type, 'expired');
  assert.equal(alarmBound.triggers[0].job_id, `expired_${bound.body.order_code}`);

  // 9c. Claim + Fail Ack -> exponential backoff retry via alarm
  const expClaim1 = await engine.claimNextOutboxJob();
  assert.equal(expClaim1.body.has_job, 'true');
  assert.equal(expClaim1.body.has_edit, 'true');
  assert.equal(expClaim1.body.has_channel_notice, 'false');
  assert.equal(expClaim1.body.has_accounting_log, 'false');
  assert.equal(expClaim1.body.edit_payload_json.includes('vietqr.app'), false);

  const failAck1 = await engine.ackOutboxJob(expClaim1.body.job_id, { ok: false, error: 'DISCORD_503' });
  assert.equal(failAck1.body.status, 'pending');
  assert.equal(failAck1.body.attempts, 1);
  // Attempt 1 backoff = 15s
  assert.equal(harness.getAlarm(), currentNowMs + 15_000);

  // Before 15s elapses, generic claim & alarm do not retry
  currentNowMs += 5_000;
  assert.equal((await engine.claimNextOutboxJob()).body.has_job, 'false');
  assert.equal((await engine.handleAlarm()).retriedCount, 0);

  // At 15s, alarm fires and retries
  currentNowMs += 10_000;
  const alarmRetry = await engine.handleAlarm();
  assert.equal(alarmRetry.retriedCount, 1);
  assert.equal(alarmRetry.triggers.length, 1);
  assert.equal(alarmRetry.triggers[0].job_id, expClaim1.body.job_id);

  // 9d. Stale claim recovery (>90s)
  const expClaim2 = await engine.claimNextOutboxJob({ jobId: expClaim1.body.job_id });
  assert.equal(expClaim2.body.has_job, 'true');
  assert.equal(harness.getAlarm(), currentNowMs + 90_000, 'Claiming job must arm 90s stale-claim alarm');

  currentNowMs += 91_000;
  const staleAlarm = await engine.handleAlarm();
  assert.equal(staleAlarm.retriedCount, 1);
  assert.equal(staleAlarm.triggers[0].job_id, expClaim1.body.job_id);

  // 9e. Complete job & verify immutable 'done' ack guard
  const expClaim3 = await engine.claimNextOutboxJob({ jobId: expClaim1.body.job_id });
  assert.equal(expClaim3.body.has_job, 'true');
  const doneAck = await engine.ackOutboxJob(expClaim3.body.job_id, { ok: true });
  assert.equal(doneAck.body.status, 'done');
  assert.equal(harness.getAlarm(), null, 'After final ack done, alarm must be deleted');

  // Late failure ack on already 'done' job MUST NOT revert status!
  const lateErrAck = await engine.ackOutboxJob(expClaim3.body.job_id, { ok: false, error: 'LATE_TIMEOUT' });
  assert.equal(lateErrAck.ok, true);
  assert.equal(lateErrAck.body.status, 'done');

  // 9f. Max attempts (8) transitions job to terminal 'failed'
  const oFail = await engine.createOrder({ so_tien: '10k', channel_id: '111111111111111111', staff_id: '757091869183311872' });
  const paidFail = await engine.processWebhook(makeSignedWebhookRequest({
    id: 9001,
    gateway: 'MBBank',
    transactionDate: formatVietnamDateForWebhook(currentNowMs),
    accountNumber: TEST_ACCOUNT,
    code: oFail.body.order_code,
    transferType: 'in',
    transferAmount: 10_000,
  }, { nowMs: currentNowMs }));
  const failJobId = paidFail.triggers[0].job_id;
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    const c = await engine.claimNextOutboxJob({ jobId: failJobId });
    assert.equal(c.body.has_job, 'true');
    const a = await engine.ackOutboxJob(failJobId, { ok: false, error: `ERR_${attempt}` });
    if (attempt < 8) {
      assert.equal(a.body.status, 'pending');
      // Claiming explicitly before backoff expires MUST respect claimable_at_ms <= nowMs
      const earlyClaim = await engine.claimNextOutboxJob({ jobId: failJobId });
      assert.equal(earlyClaim.body.has_job, 'false', 'Requested jobId claim must enforce claimable_at_ms backoff');
      currentNowMs += 300_000;
    } else {
      assert.equal(a.body.status, 'failed');
      assert.equal(a.body.attempts, 8);
    }
  }
  assert.equal(harness.getAlarm(), null, 'Terminal failed job should leave DO idle with no alarm');

  // 9g. Audit retention purge (> 180 days)
  const oldTxTime = currentNowMs;
  // Move clock forward 181 days and insert one fresh event, then run handleAlarm()
  currentNowMs = oldTxTime + 181 * 24 * 60 * 60 * 1000;
  await engine.processWebhook(makeSignedWebhookRequest({
    id: 9002,
    gateway: 'MBBank',
    transactionDate: formatVietnamDateForWebhook(currentNowMs),
    accountNumber: TEST_ACCOUNT,
    code: null,
    transferType: 'in',
    transferAmount: 10_000,
  }, { nowMs: currentNowMs }));

  const purgeAlarm = await engine.handleAlarm();
  assert.equal(purgeAlarm.purgedAuditCount, 1, 'Event older than 180 days must be purged');
  const remainingEvents = harness.sql.exec('SELECT sepay_tx_id FROM sepay_webhook_events').toArray();
  assert.deepEqual(remainingEvents.map((r) => r.sepay_tx_id), ['9002']);
});

function formatVietnamDateForWebhook(ms) {
  const vn = new Date(ms + 7 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${vn.getUTCFullYear()}-${p(vn.getUTCMonth() + 1)}-${p(vn.getUTCDate())} ${p(vn.getUTCHours())}:${p(vn.getUTCMinutes())}:${p(vn.getUTCSeconds())}`;
}

// ---------------------------------------------------------------------------
// 10. BotGhost Webhook Trigger Format & Authorization Header
// ---------------------------------------------------------------------------
test('dispatchBotGhostTrigger posts exact { variables: [...] } body and Authorization header without leaking secrets', async () => {
  const calls = [];
  const logger = createCaptureLogger();
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, body: { cancel: async () => {} } };
  };

  const cfg = getSepayEdgeConfig(createTestEnv());
  const res = await dispatchBotGhostTrigger(
    { job_id: 'paid_SDCK2612161234567890_1002', order_code: 'SDCK2612161234567890', event_type: 'paid' },
    { config: cfg, fetchImpl: fakeFetch, logger },
  );

  assert.equal(res.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, TEST_BOTGHOST_URL);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.equal(calls[0].init.headers.Authorization, TEST_BOTGHOST_KEY);
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    variables: [
      { name: 'job_id', variable: '{event_job_id}', value: 'paid_SDCK2612161234567890_1002' },
      { name: 'order_code', variable: '{event_order_code}', value: 'SDCK2612161234567890' },
      { name: 'event_type', variable: '{event_type}', value: 'paid' },
    ],
  });
  assert.equal(logger.allText().includes(TEST_BOTGHOST_KEY), false);
});

// ---------------------------------------------------------------------------
// 11. Edge Cases: Raw-Bytes-Only Webhook, Overpayment, Expired->PaidLate, All Race Paths, Stale Max-Attempt Fail
// ---------------------------------------------------------------------------
test('Edge cases: rawBytes-only parsing, 400/401 guards, overpayment, expired->paid_late, pending-job backfill, late-bind expired, stale max-attempts', async () => {
  let currentNowMs = Date.UTC(2026, 11, 16, 15, 0, 0);
  const harness = createDoSqliteHarness();
  const engine = createSepayQrEdgeEngine({
    sql: harness.sql,
    storage: harness.storage,
    env: createTestEnv(),
    nowFn: () => currentNowMs,
    logger: createCaptureLogger(),
  });
  engine.initSchema();

  // 11a. Invalid HMAC -> 401; signed malformed JSON -> 400; signed missing id -> 400
  const badAuth = await engine.processWebhook({
    headers: { 'X-SePay-Timestamp': String(Math.floor(currentNowMs / 1000)), 'X-SePay-Signature': `sha256=${'0'.repeat(64)}` },
    rawBytes: new TextEncoder().encode('{"id":1}'),
  });
  assert.equal(badAuth.httpStatus, 401);
  assert.deepEqual(badAuth.body, { success: false });
  assert.deepEqual(badAuth.triggers, []);

  const malformedBytes = new TextEncoder().encode('{not-valid-json');
  const tsSec = Math.floor(currentNowMs / 1000);
  const badJson = await engine.processWebhook({
    headers: new Headers({
      'X-SePay-Timestamp': String(tsSec),
      'X-SePay-Signature': signHmacRaw(malformedBytes, tsSec),
    }),
    rawBytes: malformedBytes,
  });
  assert.equal(badJson.httpStatus, 400);
  assert.deepEqual(badJson.body, { success: false });

  const noIdBytes = new TextEncoder().encode('{"code":"SDCK2612160000000001"}');
  const noIdRes = await engine.processWebhook({
    headers: new Headers({
      'X-SePay-Timestamp': String(tsSec),
      'X-SePay-Signature': signHmacRaw(noIdBytes, tsSec),
    }),
    rawBytes: noIdBytes,
  });
  assert.equal(noIdRes.httpStatus, 400);

  // 11b. Overpayment via rawBytes-only (no body arg) + replay of failed tx returns false with 0 triggers
  const oOver = await engine.createOrder({
    so_tien: '100k',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
  });
  const overReq = makeSignedWebhookRequest({
    id: 7001,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:02:00',
    accountNumber: TEST_ACCOUNT,
    code: oOver.body.order_code,
    transferType: 'in',
    transferAmount: 150_000,
    referenceCode: 'FT_OVER_1',
  }, { nowMs: currentNowMs });
  const overRes = await engine.processWebhook({ headers: overReq.headers, rawBytes: overReq.rawBytes });
  assert.equal(overRes.httpStatus, 200);
  assert.deepEqual(overRes.body, { success: false });
  assert.equal(overRes.triggers[0].event_type, 'amount_mismatch');
  assert.equal(engine.getOrderPublicStatus(oOver.body.order_code).body.status, 'pending');

  const overClaim = await engine.claimNextOutboxJob({ jobId: overRes.triggers[0].job_id });
  assert.ok(overClaim.body.channel_notice_payload_json.includes('Dư 50.000 VND'));
  await engine.ackOutboxJob(overClaim.body.job_id, { ok: true });

  // Replay failed tx 7001 -> 200 { success: false }, 0 triggers
  const overReplay = await engine.processWebhook({ headers: overReq.headers, rawBytes: overReq.rawBytes });
  assert.equal(overReplay.httpStatus, 200);
  assert.deepEqual(overReplay.body, { success: false });
  assert.deepEqual(overReplay.triggers, []);

  // Late bind after completed amount_mismatch -> creates editbind_amount_mismatch_...
  const bindOver = await engine.bindOrderMessage(oOver.body.order_code, {
    channelId: '111111111111111111',
    messageId: '444444444444444444',
  });
  assert.equal(bindOver.body.triggered_edit, true);
  assert.equal(bindOver.triggers[0].job_id, `editbind_amount_mismatch_${oOver.body.order_code}_444444444444444444`);
  await engine.ackOutboxJob(bindOver.triggers[0].job_id, { ok: true });

  // 11c. Pending paid job backfilled in place on bindOrderMessage (no extra editbind_ job)
  const oPendingBackfill = await engine.createOrder({
    so_tien: '60k',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
  });
  const paidPending = await engine.processWebhook(makeSignedWebhookRequest({
    id: 7002,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:03:00',
    accountNumber: TEST_ACCOUNT,
    code: oPendingBackfill.body.order_code,
    transferType: 'in',
    transferAmount: 60_000,
    referenceCode: 'FT_BACKFILL',
  }, { nowMs: currentNowMs }));
  assert.equal(paidPending.body.success, true);

  const bindBackfill = await engine.bindOrderMessage(oPendingBackfill.body.order_code, {
    channelId: '111111111111111111',
    messageId: '555555555555555555',
  });
  assert.equal(bindBackfill.body.triggered_edit, true);
  assert.equal(bindBackfill.body.backfilled_outbox_jobs, 1);
  assert.equal(bindBackfill.triggers.length, 1);
  assert.equal(bindBackfill.triggers[0].job_id, paidPending.triggers[0].job_id);

  const claimedBackfilled = await engine.claimNextOutboxJob({ jobId: paidPending.triggers[0].job_id });
  assert.equal(claimedBackfilled.body.has_edit, 'true');
  assert.equal(claimedBackfilled.body.message_id, '555555555555555555');
  assert.equal(claimedBackfilled.body.has_channel_notice, 'true');
  assert.equal(claimedBackfilled.body.has_accounting_log, 'true');
  await engine.ackOutboxJob(claimedBackfilled.body.job_id, { ok: true });

  // 11d. Unbound order expires -> late bind creates editbind_expired_..., and payment on expired -> paid_late
  const oExp1 = await engine.createOrder({ so_tien: '25k', channel_id: '111111111111111111', staff_id: '757091869183311872' });
  const oExp2 = await engine.createOrder({ so_tien: '35k', channel_id: '111111111111111111', staff_id: '757091869183311872' });
  currentNowMs += 31 * 60 * 1000;
  const expAlarm = await engine.handleAlarm();
  assert.equal(expAlarm.expiredCount, 3); // oOver (still pending after mismatch), oExp1, oExp2

  const lateBindExpired = await engine.bindOrderMessage(oExp1.body.order_code, {
    channelId: '111111111111111111',
    messageId: '666666666666666666',
  });
  assert.equal(lateBindExpired.body.triggered_edit, true);
  assert.equal(lateBindExpired.triggers[0].job_id, `editbind_expired_${oExp1.body.order_code}_666666666666666666`);
  await engine.ackOutboxJob(lateBindExpired.triggers[0].job_id, { ok: true });

  // Payment arrives on already 'expired' order oExp2 -> transitions to 'paid_late'
  const lateOnExpired = await engine.processWebhook(makeSignedWebhookRequest({
    id: 7003,
    gateway: 'MBBank',
    transactionDate: formatVietnamDateForWebhook(currentNowMs),
    accountNumber: TEST_ACCOUNT,
    code: oExp2.body.order_code,
    transferType: 'in',
    transferAmount: 35_000,
    referenceCode: 'FT_EXPIRED_LATE',
  }, { nowMs: currentNowMs }));
  assert.equal(lateOnExpired.httpStatus, 200);
  assert.deepEqual(lateOnExpired.body, { success: false });
  assert.equal(lateOnExpired.triggers[0].event_type, 'paid_late');
  assert.equal(engine.getOrderPublicStatus(oExp2.body.order_code).body.status, 'paid_late');

  // 11e. Stale claim at max attempts (8) transitions directly to 'failed' without re-trigger
  const staleMaxJobId = lateOnExpired.triggers[0].job_id;
  harness.sql.exec(
    "UPDATE sepay_discord_outbox SET status = 'claimed', attempts = 8, updated_at_ms = ? WHERE job_id = ?",
    currentNowMs,
    staleMaxJobId,
  );
  await engine.ackOutboxJob(`expired_${oOver.body.order_code}`, { ok: true });
  currentNowMs += 91_000;
  const staleMaxAlarm = await engine.handleAlarm();
  assert.equal(staleMaxAlarm.retriedCount, 0);
  const finalRow = harness.sql.exec('SELECT status, last_error FROM sepay_discord_outbox WHERE job_id = ?', staleMaxJobId).one();
  assert.equal(finalRow.status, 'failed');
  assert.equal(finalRow.last_error, 'MAX_ATTEMPTS_EXCEEDED_STALE_CLAIM');
  assert.equal(harness.getAlarm(), null, 'No active jobs/orders left -> alarm deleted');

  // 11f. Generic claimNextOutboxJob skips non-actionable pending rows
  harness.sql.exec(
    `INSERT INTO sepay_discord_outbox (
      job_id, order_code, event_type, channel_id, message_id, accounting_channel_id,
      edit_payload_json, channel_notice_payload_json, accounting_payload_json,
      status, attempts, last_error, claimable_at_ms, next_retry_at, next_retry_at_ms,
      created_at, created_at_ms, updated_at, updated_at_ms
    ) VALUES (?, ?, 'expired', '111111111111111111', NULL, ?, '{"flags":32768}', NULL, NULL, 'pending', 0, NULL, ?, ?, ?, ?, ?, ?, ?)`,
    'generic_non_actionable_expired',
    oExp2.body.order_code,
    DEFAULT_ACCOUNTING_CHANNEL_ID,
    currentNowMs,
    new Date(currentNowMs).toISOString(),
    currentNowMs,
    new Date(currentNowMs).toISOString(),
    currentNowMs,
    new Date(currentNowMs).toISOString(),
    currentNowMs,
  );
  const genericClaim = await engine.claimNextOutboxJob();
  assert.equal(genericClaim.body.has_job, 'false', 'Generic claim must also skip non-actionable rows');
});

// ---------------------------------------------------------------------------
// 12. Fix Round 1: Conditional Paid UPDATE Fail-Closed + Unclaimed Outbox Exponential Backoff & Cap
// ---------------------------------------------------------------------------
test('processWebhook fails closed when order is in non-pending status (e.g. amount_mismatch) and paid UPDATE affects 0 rows', async () => {
  const currentNowMs = Date.UTC(2026, 11, 16, 15, 0, 0);
  const harness = createDoSqliteHarness();
  const engine = createSepayQrEdgeEngine({
    sql: harness.sql,
    storage: harness.storage,
    env: createTestEnv(),
    nowFn: () => currentNowMs,
    logger: createCaptureLogger(),
  });
  engine.initSchema();

  const created = await engine.createOrder({
    so_tien: '100k',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
  });
  const code = created.body.order_code;

  // Simulate pre-existing order row in 'amount_mismatch' status (permitted by table CHECK constraint)
  harness.sql.exec("UPDATE sepay_qr_orders SET status = 'amount_mismatch' WHERE order_code = ?", code);

  // Valid signed webhook with exact expected_amount within TTL must NOT produce a false 'paid' verdict
  const req = makeSignedWebhookRequest({
    id: 8101,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:05:00',
    accountNumber: TEST_ACCOUNT,
    code,
    transferType: 'in',
    transferAmount: 100_000,
    referenceCode: 'FT_NON_PENDING',
  }, { nowMs: currentNowMs });

  const res = await engine.processWebhook({ headers: req.headers, rawBytes: req.rawBytes });
  assert.equal(res.httpStatus, 200);
  assert.deepEqual(res.body, { success: false }, '0-row conditional paid UPDATE must fail closed with success:false');
  assert.deepEqual(res.triggers, [], 'Must NOT enqueue a paid outbox job when 0 rows were updated');

  const orderRow = harness.sql.exec('SELECT status, sepay_tx_id FROM sepay_qr_orders WHERE order_code = ?', code).one();
  assert.equal(orderRow.status, 'amount_mismatch', 'Order status must remain untouched');
  assert.equal(orderRow.sepay_tx_id, null);

  const outboxRows = harness.sql.exec('SELECT * FROM sepay_discord_outbox WHERE order_code = ?', code).toArray();
  assert.equal(outboxRows.length, 0, 'No outbox job should be inserted on failed conditional paid UPDATE');

  const eventRow = harness.sql.exec('SELECT verdict_success, outcome FROM sepay_webhook_events WHERE sepay_tx_id = ?', '8101').one();
  assert.equal(eventRow.verdict_success, 0);
  assert.equal(eventRow.outcome, 'order_not_pending');

  // Replay of same sepay_tx_id returns cached false verdict with 0 triggers
  const replay = await engine.processWebhook({ headers: req.headers, rawBytes: req.rawBytes });
  assert.equal(replay.httpStatus, 200);
  assert.deepEqual(replay.body, { success: false });
  assert.deepEqual(replay.triggers, []);
});

test('handleAlarm backs off unclaimed pending outbox jobs (15s->30s->60s->120s->240s->300s) and terminates after max trigger cap', async () => {
  let currentNowMs = Date.UTC(2026, 11, 16, 15, 0, 0);
  const harness = createDoSqliteHarness();
  const engine = createSepayQrEdgeEngine({
    sql: harness.sql,
    storage: harness.storage,
    env: createTestEnv({ SEPAY_BOTGHOST_WEBHOOK_URL: '' }),
    nowFn: () => currentNowMs,
    logger: createCaptureLogger(),
  });
  engine.initSchema();

  // Create & pay an order -> leaves 1 unclaimed pending outbox job (attempts = 0)
  const created = await engine.createOrder({
    so_tien: '100k',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
  });
  const paidRes = await engine.processWebhook(makeSignedWebhookRequest({
    id: 8201,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:01:00',
    accountNumber: TEST_ACCOUNT,
    code: created.body.order_code,
    transferType: 'in',
    transferAmount: 100_000,
    referenceCode: 'FT_UNCLAIMED',
  }, { nowMs: currentNowMs }));
  assert.equal(paidRes.body.success, true);
  const jobId = paidRes.triggers[0].job_id;

  // Initial alarm scheduled at +15s grace period
  assert.equal(harness.getAlarm(), currentNowMs + 15_000);

  const observedDelays = [];
  let alarmRounds = 0;
  while (harness.getAlarm() !== null && alarmRounds < 30) {
    currentNowMs = harness.getAlarm();
    const res = await engine.handleAlarm();
    alarmRounds += 1;
    if (res.nextAlarmMs !== null) {
      observedDelays.push(res.nextAlarmMs - currentNowMs);
      assert.equal(res.retriedCount, 1, `Expected alarm round ${alarmRounds} to emit 1 retry trigger`);
      assert.equal(res.triggers.length, 1);
      assert.equal(res.triggers[0].job_id, jobId);
    } else {
      // Final termination wake-up: marks failed, emits 0 triggers, deletes alarm
      assert.equal(res.retriedCount, 0);
      assert.deepEqual(res.triggers, []);
    }
  }

  // Must follow exact exponential backoff progression: 15s -> 30s -> 60s -> 120s -> 240s -> 300s...
  assert.deepEqual(
    observedDelays.slice(0, 7),
    [15_000, 30_000, 60_000, 120_000, 240_000, 300_000, 300_000],
    `Expected exact exponential backoff progression, got ${JSON.stringify(observedDelays)}`,
  );
  assert.equal(observedDelays.length, 16, 'Expected bounded cap of 16 alarm re-triggers before termination');
  assert.equal(harness.getAlarm(), null, 'DO must delete alarm once unclaimed job hits terminal failure');

  const finalJob = harness.sql
    .exec('SELECT status, attempts, trigger_attempts, last_error FROM sepay_discord_outbox WHERE job_id = ?', jobId)
    .one();
  assert.equal(finalJob.status, 'failed');
  assert.equal(finalJob.attempts, 0, 'Claim/ack attempts must remain undisturbed at 0');
  assert.equal(finalJob.trigger_attempts, 16);
  assert.equal(finalJob.last_error, 'MAX_TRIGGER_RETRIES_EXCEEDED');
});

// ---------------------------------------------------------------------------
// 13. Final Fix Wave: SQL Actionable Filter Before LIMIT 50, Post-Purge Replay,
//     Strict rawBytes Parsing, Terminal Failed Ack Guard, Alarm failedCount Warn,
//     and metadata_json TTL Resolution
// ---------------------------------------------------------------------------
test('Final Fix Wave (Important #2): 55 non-actionable pending rows ahead of 1 actionable row never starve claimNextOutboxJob, handleAlarm, or scheduleNextAlarm', async () => {
  const nowMs = Date.UTC(2026, 11, 16, 15, 0, 0);
  const harness = createDoSqliteHarness();
  const engine = createSepayQrEdgeEngine({
    sql: harness.sql,
    storage: harness.storage,
    env: createTestEnv(),
    nowFn: () => nowMs,
    logger: createCaptureLogger(),
  });
  engine.initSchema();

  const orderCode = 'SDCK2612165555555555';
  const baseTs = nowMs - 120_000;
  // Insert 55 older non-actionable pending rows (edit_payload only, message_id NULL or whitespace)
  for (let i = 1; i <= 55; i += 1) {
    const rowTs = baseTs + i * 1000;
    const rowIso = new Date(rowTs).toISOString();
    const blankMsgId = i % 2 === 0 ? '   ' : null;
    harness.sql.exec(
      `INSERT INTO sepay_discord_outbox (
        job_id, order_code, event_type, channel_id, message_id, accounting_channel_id,
        edit_payload_json, channel_notice_payload_json, accounting_payload_json,
        status, attempts, trigger_attempts, last_error, claimable_at_ms, next_retry_at, next_retry_at_ms,
        created_at, created_at_ms, updated_at, updated_at_ms
      ) VALUES (?, ?, 'expired', '111111111111111111', ?, ?, '{"flags":32768}', NULL, NULL, 'pending', 0, 0, NULL, ?, ?, ?, ?, ?, ?, ?)`,
      `non_actionable_${String(i).padStart(2, '0')}`,
      orderCode,
      blankMsgId,
      DEFAULT_ACCOUNTING_CHANNEL_ID,
      rowTs,
      rowIso,
      rowTs,
      rowIso,
      rowTs,
      rowIso,
      rowTs,
    );
  }

  // Insert row #56 (newest created_at_ms, actionable accounting log)
  const actionableId = 'actionable_row_56';
  const row56Ts = nowMs - 1000;
  const row56Iso = new Date(row56Ts).toISOString();
  harness.sql.exec(
    `INSERT INTO sepay_discord_outbox (
      job_id, order_code, event_type, channel_id, message_id, accounting_channel_id,
      edit_payload_json, channel_notice_payload_json, accounting_payload_json,
      status, attempts, trigger_attempts, last_error, claimable_at_ms, next_retry_at, next_retry_at_ms,
      created_at, created_at_ms, updated_at, updated_at_ms
    ) VALUES (?, ?, 'paid', '111111111111111111', NULL, ?, NULL, NULL, '{"embeds":[{"title":"ok"}]}', 'pending', 0, 0, NULL, ?, ?, ?, ?, ?, ?, ?)`,
    actionableId,
    orderCode,
    DEFAULT_ACCOUNTING_CHANNEL_ID,
    row56Ts,
    row56Iso,
    row56Ts,
    row56Iso,
    row56Ts,
    row56Iso,
    row56Ts,
  );

  // 1) handleAlarm must find and re-trigger row #56 despite 55 earlier non-actionable rows
  const alarmRes = await engine.handleAlarm();
  assert.equal(alarmRes.retriedCount, 1, 'handleAlarm must find actionable row #56 past 55 non-actionable rows');
  assert.equal(alarmRes.triggers.length, 1);
  assert.equal(alarmRes.triggers[0].job_id, actionableId);
  // Alarm must NOT spin at 1s for the 55 whitespace/null non-actionable rows; next alarm is row #56's +15s backoff
  assert.equal(alarmRes.nextAlarmMs, nowMs + 15_000, 'scheduleNextAlarm must ignore whitespace/null non-actionable rows');

  // 2) claimNextOutboxJob must find and claim row #56 despite 55 earlier non-actionable rows
  const claimRes = await engine.claimNextOutboxJob();
  assert.equal(claimRes.body.has_job, 'true', 'claimNextOutboxJob must find actionable row #56 past LIMIT 50');
  assert.equal(claimRes.body.job_id, actionableId);
  assert.equal(claimRes.body.has_accounting_log, 'true');

  // 3) Once row #56 is acked done, alarm must be deleted (zero 1s alarm spin on the 55 non-actionable rows)
  const ackRes = await engine.ackOutboxJob(actionableId, { ok: true });
  assert.equal(ackRes.body.status, 'done');
  assert.equal(harness.getAlarm(), null, 'No actionable rows left -> alarm must be deleted');
});

test('Final Fix Wave (Important #3): replay of original paying sepay_tx_id after >180d audit purge returns 200 { success: true } with zero duplicate alerts', async () => {
  let currentNowMs = Date.UTC(2026, 11, 16, 15, 0, 0);
  const harness = createDoSqliteHarness();
  const engine = createSepayQrEdgeEngine({
    sql: harness.sql,
    storage: harness.storage,
    env: createTestEnv(),
    nowFn: () => currentNowMs,
    logger: createCaptureLogger(),
  });
  engine.initSchema();

  const created = await engine.createOrder({
    so_tien: '100k',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
  });
  const code = created.body.order_code;

  const payingPayload = {
    id: 8301,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:02:00',
    accountNumber: TEST_ACCOUNT,
    code,
    transferType: 'in',
    transferAmount: 100_000,
    referenceCode: 'FT_ORIG_PAID',
  };
  const firstPaid = await engine.processWebhook(makeSignedWebhookRequest(payingPayload, { nowMs: currentNowMs }));
  assert.equal(firstPaid.httpStatus, 200);
  assert.deepEqual(firstPaid.body, { success: true });
  assert.equal(firstPaid.triggers.length, 1);

  // Simulate >180d audit retention purge deleting sepay_webhook_events row for 8301
  harness.sql.exec('DELETE FROM sepay_webhook_events WHERE sepay_tx_id = ?', '8301');
  assert.equal(
    harness.sql.exec('SELECT COUNT(*) AS cnt FROM sepay_webhook_events WHERE sepay_tx_id = ?', '8301').one().cnt,
    0,
  );

  // Replay exact paying sepay_tx_id 8301 -> must NOT fire duplicate_payment!
  currentNowMs += 5000;
  const postPurgeReplay = await engine.processWebhook(makeSignedWebhookRequest(payingPayload, { nowMs: currentNowMs }));
  assert.equal(postPurgeReplay.httpStatus, 200);
  assert.deepEqual(postPurgeReplay.body, { success: true }, 'Post-purge replay of paying tx must preserve 200 { success: true }');
  assert.deepEqual(postPurgeReplay.triggers, [], 'Post-purge replay must emit zero duplicate alerts');

  const dupJobs = harness.sql
    .exec("SELECT * FROM sepay_discord_outbox WHERE order_code = ? AND event_type = 'duplicate_payment'", code)
    .toArray();
  assert.equal(dupJobs.length, 0, 'Must NOT enqueue duplicate_payment outbox job for original paying tx');

  const reRecorded = harness.sql
    .exec('SELECT verdict_success, outcome, order_code FROM sepay_webhook_events WHERE sepay_tx_id = ?', '8301')
    .one();
  assert.equal(reRecorded.verdict_success, 1);
  assert.equal(reRecorded.outcome, 'paid');
  assert.equal(reRecorded.order_code, code);

  // Distinct second tx 8302 on the same paid order still triggers duplicate_payment
  const distinctDup = await engine.processWebhook(makeSignedWebhookRequest({
    ...payingPayload,
    id: 8302,
    referenceCode: 'FT_REAL_DUP',
  }, { nowMs: currentNowMs }));
  assert.equal(distinctDup.httpStatus, 200);
  assert.deepEqual(distinctDup.body, { success: false });
  assert.equal(distinctDup.triggers.length, 1);
  assert.equal(distinctDup.triggers[0].event_type, 'duplicate_payment');
});

test('Final Fix Wave (Important #4): processWebhook strictly parses verified rawBytes even when tampered body is also passed', async () => {
  const nowMs = Date.UTC(2026, 11, 16, 15, 0, 0);
  const harness = createDoSqliteHarness();
  const engine = createSepayQrEdgeEngine({
    sql: harness.sql,
    storage: harness.storage,
    env: createTestEnv(),
    nowFn: () => nowMs,
    logger: createCaptureLogger(),
  });
  engine.initSchema();

  const created = await engine.createOrder({
    so_tien: '100k',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
  });
  const code = created.body.order_code;

  // Signed rawBytes carry amount = 50_000 (mismatch), while tampered body claims amount = 100_000 (exact match)
  const signedPayload = {
    id: 8401,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:02:00',
    accountNumber: TEST_ACCOUNT,
    code,
    transferType: 'in',
    transferAmount: 50_000,
    referenceCode: 'FT_SIGNED_50K',
  };
  const signedReq = makeSignedWebhookRequest(signedPayload, { nowMs });
  const tamperedBody = {
    ...signedPayload,
    transferAmount: 100_000,
  };

  const res = await engine.processWebhook({
    headers: signedReq.headers,
    rawBytes: signedReq.rawBytes,
    body: tamperedBody,
  });

  assert.equal(res.httpStatus, 200);
  assert.deepEqual(res.body, { success: false }, 'Reconciliation must use verified rawBytes (50k mismatch), NOT tampered body (100k)');
  assert.equal(res.triggers.length, 1);
  assert.equal(res.triggers[0].event_type, 'amount_mismatch');
  assert.equal(engine.getOrderPublicStatus(code).body.status, 'pending');

  const eventRow = harness.sql
    .exec('SELECT transfer_amount, outcome FROM sepay_webhook_events WHERE sepay_tx_id = ?', '8401')
    .one();
  assert.equal(eventRow.transfer_amount, 50_000);
  assert.equal(eventRow.outcome, 'amount_mismatch');

  // Signed invalid JSON rawBytes paired with valid body object must still return 400
  const invalidBytes = new TextEncoder().encode('{corrupted-json');
  const tsSec = Math.floor(nowMs / 1000);
  const badRes = await engine.processWebhook({
    headers: {
      'X-SePay-Timestamp': String(tsSec),
      'X-SePay-Signature': signHmacRaw(invalidBytes, tsSec),
    },
    rawBytes: invalidBytes,
    body: tamperedBody,
  });
  assert.equal(badRes.httpStatus, 400);
  assert.deepEqual(badRes.body, { success: false });
});

test('Final Fix Wave (Minors 5A, 5B, 5D): terminal failed ack guard, alarm failedCount warn log, and metadata_json TTL fallback', async () => {
  let currentNowMs = Date.UTC(2026, 11, 16, 15, 0, 0);
  const harness = createDoSqliteHarness();
  const logger = createCaptureLogger();
  const engine = createSepayQrEdgeEngine({
    sql: harness.sql,
    storage: harness.storage,
    env: createTestEnv(),
    nowFn: () => currentNowMs,
    logger,
  });
  engine.initSchema();

  // 5D: resolveOrderTtlMinutes handles raw metadata_json string when metadata object is absent
  const rawSqlOrder = {
    order_code: 'SDCK2612167777777777',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
    bank_code: 'MBBank',
    account_number: TEST_ACCOUNT,
    account_name: 'Lê Văn Kiệt',
    expected_amount: 50_000,
    qr_url: 'https://vietqr.app/img?acc=0987659943&bank=MBBank&amount=50000&des=SDCK2612167777777777&template=qronly',
    expires_at: '2026-12-16T15:12:00.000Z',
    metadata_json: JSON.stringify({ ttl_minutes: 12 }),
  };
  assert.ok(JSON.stringify(buildEditedOrderMessagePayload(rawSqlOrder, { event_type: 'expired' })).includes('(12 PHÚT)'));
  assert.ok(JSON.stringify(buildEditedOrderMessagePayload(rawSqlOrder, { event_type: 'paid_late' })).includes('SAU 12 PHÚT'));

  // 5B: handleAlarm tracks failedCount across Step 2 (stale max attempts) and Step 3 (max trigger retries) and logs warn
  const staleIso = new Date(currentNowMs - 100_000).toISOString();
  const staleMs = currentNowMs - 100_000;
  harness.sql.exec(
    `INSERT INTO sepay_discord_outbox (
      job_id, order_code, event_type, channel_id, message_id, accounting_channel_id,
      edit_payload_json, channel_notice_payload_json, accounting_payload_json,
      status, attempts, trigger_attempts, last_error, claimable_at_ms, next_retry_at, next_retry_at_ms,
      created_at, created_at_ms, updated_at, updated_at_ms
    ) VALUES (?, ?, 'paid', '111111111111111111', '222222222222222222', ?, '{"flags":32768}', NULL, NULL, 'claimed', 8, 1, NULL, ?, ?, ?, ?, ?, ?, ?)`,
    'stale_fail_job',
    'SDCK2612167777777777',
    DEFAULT_ACCOUNTING_CHANNEL_ID,
    staleMs,
    staleIso,
    staleMs,
    staleIso,
    staleMs,
    staleIso,
    staleMs,
  );
  harness.sql.exec(
    `INSERT INTO sepay_discord_outbox (
      job_id, order_code, event_type, channel_id, message_id, accounting_channel_id,
      edit_payload_json, channel_notice_payload_json, accounting_payload_json,
      status, attempts, trigger_attempts, last_error, claimable_at_ms, next_retry_at, next_retry_at_ms,
      created_at, created_at_ms, updated_at, updated_at_ms
    ) VALUES (?, ?, 'paid', '111111111111111111', '222222222222222222', ?, '{"flags":32768}', NULL, NULL, 'pending', 0, 16, NULL, ?, ?, ?, ?, ?, ?, ?)`,
    'trigger_cap_fail_job',
    'SDCK2612167777777777',
    DEFAULT_ACCOUNTING_CHANNEL_ID,
    staleMs,
    staleIso,
    staleMs,
    staleIso,
    staleMs,
    staleIso,
    staleMs,
  );

  const warnAlarm = await engine.handleAlarm();
  assert.equal(warnAlarm.expiredCount, 0);
  assert.equal(warnAlarm.retriedCount, 0);
  assert.equal(warnAlarm.failedCount, 2, 'handleAlarm must report failedCount across Step 2 and Step 3');
  const warnLogs = logger.entries
    .filter((e) => e.level === 'warn')
    .map((e) => JSON.parse(e.msg))
    .filter((p) => p.event === 'alarm_processed');
  assert.equal(warnLogs.length, 1, 'handleAlarm must emit a warn-level alarm_processed log when failedCount > 0');
  assert.equal(warnLogs[0].failed_count, 2);

  // 5A: Late ok:false ack on terminal 'failed' job must return status:'failed' without lying 'pending' or touching alarm
  const alarmHistoryBefore = harness.getAlarmHistory().length;
  const deleteAlarmBefore = harness.getDeleteAlarmCalls();
  const lateFailAck = await engine.ackOutboxJob('trigger_cap_fail_job', { ok: false, error: 'LATE_DISCORD_ERR' });
  assert.equal(lateFailAck.ok, true);
  assert.equal(lateFailAck.httpStatus, 200);
  assert.deepEqual(lateFailAck.body, {
    ok: true,
    job_id: 'trigger_cap_fail_job',
    status: 'failed',
    attempts: 0,
  });
  assert.equal(harness.getAlarmHistory().length, alarmHistoryBefore, 'Late fail ack on failed job must not schedule alarm');
  assert.equal(harness.getDeleteAlarmCalls(), deleteAlarmBefore, 'Late fail ack on failed job must not touch alarm');
  const dbRowAfter = harness.sql.exec('SELECT status FROM sepay_discord_outbox WHERE job_id = ?', 'trigger_cap_fail_job').one();
  assert.equal(dbRowAfter.status, 'failed');
});

// ---------------------------------------------------------------------------
// 16. Edge-Case Audit Hardening: accounting_only_retry, stale-edit supersede,
//     preserve amount_mismatch on TTL expiry, single-line subtext & surrogate safety
// ---------------------------------------------------------------------------
test('Edge-Case Audit Hardening: accounting_only_retry strips edit/notice, supersedes stale edits, preserves mismatch card at TTL, sanitizes multiline/surrogates', async () => {
  let currentNowMs = Date.UTC(2026, 11, 17, 5, 0, 0);
  const harness = createDoSqliteHarness();
  const engine = createSepayQrEdgeEngine({
    sql: harness.sql,
    storage: harness.storage,
    env: createTestEnv(),
    nowFn: () => currentNowMs,
    logger: createCaptureLogger(),
  });
  engine.initSchema();

  // 16a. accounting_only_retry clears edit_payload_json & channel_notice_payload_json on failure ack
  const ord1 = await engine.createOrder({
    so_tien: '50k',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
    ghi_chu: `Line1\n# Heading\n${'a'.repeat(190)}🚀`,
  });
  assert.equal(ord1.ok, true);
  // Ensure multiline note stays single-line in subtext and never leaves lone surrogates
  assert.equal(ord1.body.discord_message_payload_json.includes('-# Ghi chú: Line1 # Heading'), true);
  assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(ord1.body.discord_message_payload_json), false);

  await engine.bindOrderMessage(ord1.body.order_code, {
    channelId: '111111111111111111',
    messageId: '444444444444444444',
  });
  const paid1 = await engine.processWebhook(makeSignedWebhookRequest({
    id: 99101,
    gateway: 'MBBank',
    transactionDate: formatVietnamDateForWebhook(currentNowMs),
    accountNumber: TEST_ACCOUNT,
    code: ord1.body.order_code,
    transferType: 'in',
    transferAmount: 50_000,
  }, { nowMs: currentNowMs }));
  const job1 = paid1.triggers[0].job_id;
  const c1 = await engine.claimNextOutboxJob({ jobId: job1 });
  assert.equal(c1.body.has_edit, 'true');
  assert.equal(c1.body.has_channel_notice, 'true');
  assert.equal(c1.body.has_accounting_log, 'true');

  const acctRetryAck = await engine.ackOutboxJob(job1, {
    ok: false,
    error: 'DISCORD_ACCT_LOG_FAILED:429',
    accountingOnlyRetry: true,
  });
  assert.equal(acctRetryAck.body.status, 'pending');
  currentNowMs += 20_000;
  const c1Retry = await engine.claimNextOutboxJob({ jobId: job1 });
  assert.equal(c1Retry.body.has_job, 'true');
  assert.equal(c1Retry.body.has_edit, 'false', 'accounting_only_retry must strip edit payload');
  assert.equal(c1Retry.body.has_channel_notice, 'false', 'accounting_only_retry must strip notice payload');
  assert.equal(c1Retry.body.has_accounting_log, 'true', 'accounting_only_retry must preserve accounting payload');
  await engine.ackOutboxJob(job1, { ok: true });

  // 16b. Paid supersedes older pending amount_mismatch edit so stale retry never overwrites Paid card
  const ord2 = await engine.createOrder({
    so_tien: '100k',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
  });
  await engine.bindOrderMessage(ord2.body.order_code, {
    channelId: '111111111111111111',
    messageId: '555555555555555555',
  });
  const mis2 = await engine.processWebhook(makeSignedWebhookRequest({
    id: 99102,
    gateway: 'MBBank',
    transactionDate: formatVietnamDateForWebhook(currentNowMs),
    accountNumber: TEST_ACCOUNT,
    code: ord2.body.order_code,
    transferType: 'in',
    transferAmount: 80_000,
  }, { nowMs: currentNowMs }));
  const misJobId = mis2.triggers[0].job_id;
  // Paid arrives while mismatch job is still pending retry
  await engine.processWebhook(makeSignedWebhookRequest({
    id: 99103,
    gateway: 'MBBank',
    transactionDate: formatVietnamDateForWebhook(currentNowMs + 2000),
    accountNumber: TEST_ACCOUNT,
    code: ord2.body.order_code,
    transferType: 'in',
    transferAmount: 100_000,
  }, { nowMs: currentNowMs + 2000 }));
  const misClaim = await engine.claimNextOutboxJob({ jobId: misJobId });
  assert.equal(misClaim.body.has_edit, 'false', 'Superseded mismatch job must NOT overwrite newer Paid QR card');
  assert.equal(misClaim.body.has_accounting_log, 'true', 'Superseded mismatch job still preserves its accounting audit log');

  // 16c. Order with last_amount_mismatch preserves mismatch warning card at 30m TTL (still transitions DB status to expired)
  const ord3 = await engine.createOrder({
    so_tien: '100k',
    channel_id: '111111111111111111',
    staff_id: '757091869183311872',
  });
  await engine.bindOrderMessage(ord3.body.order_code, {
    channelId: '111111111111111111',
    messageId: '666666666666666666',
  });
  await engine.processWebhook(makeSignedWebhookRequest({
    id: 99104,
    gateway: 'MBBank',
    transactionDate: formatVietnamDateForWebhook(currentNowMs + 5000),
    accountNumber: TEST_ACCOUNT,
    code: ord3.body.order_code,
    transferType: 'in',
    transferAmount: 70_000,
  }, { nowMs: currentNowMs + 5000 }));

  currentNowMs += 31 * 60 * 1000;
  const ttlAlarm = await engine.handleAlarm();
  assert.equal(engine.getOrderPublicStatus(ord3.body.order_code).body.status, 'expired');
  const expJob3 = harness.sql
    .exec('SELECT * FROM sepay_discord_outbox WHERE job_id = ?', `expired_${ord3.body.order_code}`)
    .toArray();
  assert.equal(expJob3.length, 0, 'TTL alarm must NOT overwrite an existing amount_mismatch warning card');
  assert.equal(ttlAlarm.triggers.some((t) => t.job_id === `expired_${ord3.body.order_code}`), false);
});
