/**
 * cloudflare/sumi-api-router/sepayQrEdgeEngine.js
 *
 * Pure Web-Standard (zero `node:*` dependencies) Cloudflare Durable Object SQLite engine
 * for SuMi Family SePay Auto-QR payments.
 *
 * Architectural & Security Guarantees:
 *  - Runs natively on Cloudflare Workers (`compatibility_date = "2026-01-01"`) using ONLY
 *    Web Standards (`crypto.subtle`, `crypto.getRandomValues`, `TextEncoder`, `TextDecoder`,
 *    `Uint8Array`, `fetch`, `URL`, `AbortController`, `setTimeout`, `clearTimeout`).
 *  - Synchronous SQLite mutations wrapped in `storage.transactionSync(() => { ... })` with
 *    ZERO `await` inside transactions; external BotGhost triggers are returned to the caller
 *    to run AFTER SQLite commit (e.g. via `ctx.waitUntil`).
 *  - Single DO Alarm (`scheduleNextAlarm`) spanning pending order expiries, pending outbox
 *    retries, and stale claim recovery (`STALE_CLAIM_MS = 90_000`), deleting the alarm when idle.
 *  - Exact SePay `v1.0.4` fail-closed WebCrypto HMAC-SHA256 (exact raw bytes) and ApiKey
 *    (SHA-256 constant-time digest) authentication, strict `body.code` matching (never memo
 *    regex), UTC+7 deadline validation, atomic dedupe on `sepay_tx_id`, and 180-day audit purge.
 *  - Structured JSON logging with zero PII/secrets (`****XXXX` masked accounts only).
 */

import {
  maskAccountLast4,
  formatVnd,
  buildPendingQrMessagePayload,
  buildEditedOrderMessagePayload,
  buildChannelNoticePayload,
  buildAccountingLogPayload,
} from './sepayQrEdgePayloads.js';

export const DEFAULT_ACCOUNTING_CHANNEL_ID = '1528273401938972744';
export const DEFAULT_QR_TTL_MINUTES = 30;
export const SEPAY_MIN_VND = 1000;
export const SEPAY_MAX_VND = 499999999;

const DEFAULT_BANK_CODE = 'MBBank';
const DEFAULT_ACCOUNT_NAME = 'Lê Văn Kiệt';
const DEFAULT_GUILD_ID = '1026096141273661450';
const DEFAULT_AUDIT_RETENTION_DAYS = 180;
const ORDER_CODE_PATTERN = /^SDCK[0-9]{16}$/;
const ORDER_CODE_MAX_RETRIES = 5;
const HMAC_MAX_SKEW_SECONDS = 300;
const OUTBOX_MAX_ATTEMPTS = 8;
const OUTBOX_MAX_TRIGGER_ATTEMPTS = 16;
const OUTBOX_INITIAL_RETRY_GRACE_MS = 15_000;
const STALE_CLAIM_MS = 90_000;
const BOTGHOST_TRIGGER_TIMEOUT_MS = 3500;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const UNRESOLVED_BOTGHOST_VAR_RE = /^\{(?:event_|user_|option_|server_|channel_|member_|target_|time_|encode_text|BGVAR_|isBot\b|[a-z0-9_]+\.[a-z0-9_.]+)/i;
const VALID_OUTBOX_EVENT_TYPES = new Set([
  'paid',
  'amount_mismatch',
  'paid_late',
  'expired',
  'duplicate_payment',
]);
const ACTIONABLE_OUTBOX_SQL =
  "((edit_payload_json IS NOT NULL AND TRIM(COALESCE(message_id, '')) != '') OR channel_notice_payload_json IS NOT NULL OR accounting_payload_json IS NOT NULL)";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function emitJsonLog(logger, level, event, fields = {}) {
  try {
    const payload = JSON.stringify({
      service: 'sepay-edge',
      event,
      ...fields,
    });
    if (level === 'error') {
      logger?.error?.(payload);
    } else if (level === 'warn') {
      logger?.warn?.(payload);
    } else {
      (logger?.log || logger?.info)?.call(logger, payload);
    }
  } catch {
    // Non-fatal logger guard
  }
}

function getHeaderCaseInsensitive(headers, targetName) {
  if (!headers) return '';
  if (typeof headers.get === 'function') {
    return String(headers.get(targetName) || '').trim();
  }
  if (typeof headers !== 'object') return '';
  const lowerTarget = String(targetName || '').toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (String(k).toLowerCase() === lowerTarget) {
      if (Array.isArray(v)) return String(v[0] ?? '').trim();
      return String(v ?? '').trim();
    }
  }
  return '';
}

function toUint8Array(raw) {
  if (raw instanceof Uint8Array) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  if (raw instanceof ArrayBuffer) {
    return new Uint8Array(raw);
  }
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  if (typeof raw === 'string') {
    return textEncoder.encode(raw);
  }
  return null;
}

function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    const byte = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) return null;
    out[i] = byte;
  }
  return out;
}

function constantTimeEqualBytes(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) return false;
  if (a.length !== b.length) return false;
  if (typeof crypto?.subtle?.timingSafeEqual === 'function') {
    return crypto.subtle.timingSafeEqual(a, b);
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function webCryptoRandomInt(maxExclusive) {
  const range = maxExclusive >>> 0;
  if (range <= 1) return 0;
  const limit = Math.floor(0x100000000 / range) * range;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    const val = buf[0];
    if (val < limit) {
      return val % range;
    }
  }
}

function isUnresolvedBotGhostVar(val) {
  if (typeof val !== 'string') return false;
  const s = val.trim();
  if (!s.startsWith('{') || !s.endsWith('}')) return false;
  return UNRESOLVED_BOTGHOST_VAR_RE.test(s);
}

function safeJsonParse(raw, fallback = null) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return fallback;
  }
}

function isSqliteUniqueViolation(err) {
  if (!err) return false;
  const msg = `${err.code || ''} ${err.errstr || ''} ${err.message || ''}`.toLowerCase();
  return (
    msg.includes('unique constraint') ||
    msg.includes('primary key') ||
    msg.includes('sqlite_constraint_unique') ||
    msg.includes('sqlite_constraint_primarykey')
  );
}

function runTransactionSync(storage, fn) {
  if (typeof storage?.transactionSync === 'function') {
    return storage.transactionSync(fn);
  }
  return fn();
}

function stripLoneSurrogates(str) {
  let out = '';
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += s[i] + s[i + 1];
        i += 1;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      continue;
    }
    out += s[i];
  }
  return out;
}

function sanitizeChannelId(val, { requireDigits = false } = {}) {
  const clean = sanitizeOptionalBotGhostField(val);
  if (!clean) return null;
  const mentionMatch = clean.match(/^<#(\d{17,20})>$/);
  const extracted = mentionMatch ? mentionMatch[1] : clean;
  if (requireDigits && !/^\d+$/.test(extracted)) return null;
  return extracted;
}

/**
 * Normalize optional BotGhost input fields.
 * Treats empty strings, `"null"`, `"undefined"`, `"none"`, and unresolved `{...}` placeholders as `null`.
 */
export function sanitizeOptionalBotGhostField(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  if (lower === 'null' || lower === 'undefined' || lower === 'none') return null;
  if (isUnresolvedBotGhostVar(s) || /^\{[^}\s]+\}$/.test(s)) return null;
  return s;
}

/**
 * Normalize a bank account or alphanumeric VA identifier for exact matching.
 */
export function normalizeAccountId(val) {
  return String(val ?? '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

/**
 * Read SePay edge configuration from Worker `env`.
 * Never embeds hardcoded account numbers or secrets.
 */
export function getSepayEdgeConfig(env = {}) {
  const rawMode = String(env?.SEPAY_WEBHOOK_AUTH_MODE || '').trim().toLowerCase();
  const webhookAuthMode = rawMode === 'apikey' ? 'apikey' : 'hmac';
  const parsedTtl = Number(env?.SEPAY_QR_TTL_MINUTES);
  const ttlMinutes = Number.isInteger(parsedTtl) && parsedTtl >= 1 && parsedTtl <= 1440
    ? parsedTtl
    : DEFAULT_QR_TTL_MINUTES;
  const parsedRetention = Number(env?.SEPAY_AUDIT_RETENTION_DAYS);
  const auditRetentionDays = Number.isInteger(parsedRetention) && parsedRetention >= 1 && parsedRetention <= 3650
    ? parsedRetention
    : DEFAULT_AUDIT_RETENTION_DAYS;

  return {
    bankCode: String(env?.SEPAY_BANK_CODE || '').trim() || DEFAULT_BANK_CODE,
    accountNumber: String(env?.SEPAY_ACCOUNT_NUMBER || '').trim(),
    accountName: String(env?.SEPAY_ACCOUNT_NAME || '').trim() || DEFAULT_ACCOUNT_NAME,
    webhookSecret: String(env?.SEPAY_WEBHOOK_SECRET || '').trim(),
    webhookApiKey: String(env?.SEPAY_WEBHOOK_API_KEY || '').trim(),
    webhookAuthMode,
    accountingChannelId: String(env?.SEPAY_ACCOUNTING_CHANNEL_ID || '').trim() || DEFAULT_ACCOUNTING_CHANNEL_ID,
    ttlMinutes,
    auditRetentionDays,
    botghostWebhookUrl: String(env?.SEPAY_BOTGHOST_WEBHOOK_URL || '').trim(),
    botghostWebhookKey: String(env?.SEPAY_BOTGHOST_WEBHOOK_KEY || '').trim(),
    mode: String(env?.SEPAY_MODE || 'sandbox').trim().toLowerCase() || 'sandbox',
  };
}

function validateVndBigIntBounds(valBigInt) {
  if (valBigInt < BigInt(SEPAY_MIN_VND) || valBigInt > BigInt(SEPAY_MAX_VND)) {
    return {
      ok: false,
      error: 'AMOUNT_OUT_OF_RANGE',
      message: `Số tiền phải nằm trong khoảng ${formatVnd(SEPAY_MIN_VND)} đến ${formatVnd(SEPAY_MAX_VND)}.`,
    };
  }
  return { ok: true, amount: Number(valBigInt) };
}

function computeScaledVnd(intStr, fracStr, power) {
  const trimmedFrac = String(fracStr || '').replace(/0+$/, '');
  if (trimmedFrac.length > power) {
    return {
      ok: false,
      error: 'FRACTIONAL_VND',
      message: 'Số tiền VND phải là số nguyên (không có phần lẻ dưới 1 VND).',
    };
  }
  const scale = 10n ** BigInt(power);
  const intVal = BigInt(intStr) * scale;
  const fracVal = trimmedFrac ? BigInt(trimmedFrac.padEnd(power, '0')) : 0n;
  return validateVndBigIntBounds(intVal + fracVal);
}

/**
 * Parse Vietnamese shorthand / formatted VND strings into strict integer VND in [1000, 499999999].
 */
export function parseVndAmountInput(raw) {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isInteger(raw)) {
      return {
        ok: false,
        error: 'INVALID_AMOUNT',
        message: 'Số tiền không hợp lệ. Ví dụ hợp lệ: `10k`, `500k`, `1.5m`, `1m5`, `1tr2`, `50.000`.',
      };
    }
    return validateVndBigIntBounds(BigInt(raw));
  }

  if (typeof raw !== 'string') {
    return {
      ok: false,
      error: 'INVALID_AMOUNT',
      message: 'Vui lòng nhập số tiền hợp lệ (ví dụ: `10k`, `500k`, `1m`, `1m5`, `50.000`).',
    };
  }

  const trimmed = raw.trim();
  if (!trimmed || sanitizeOptionalBotGhostField(trimmed) === null) {
    return {
      ok: false,
      error: 'INVALID_AMOUNT',
      message: 'Vui lòng nhập số tiền hợp lệ (ví dụ: `10k`, `500k`, `1m`, `1m5`, `50.000`).',
    };
  }

  // Strip optional trailing Vietnamese currency markers (đ, vnd, vnđ)
  const cleaned = trimmed
    .toLowerCase()
    .replace(/\s*(?:vnđ|vnd|đ)$/i, '')
    .trim();

  if (!cleaned) {
    return {
      ok: false,
      error: 'INVALID_AMOUNT',
      message: 'Số tiền không hợp lệ. Ví dụ hợp lệ: `10k`, `500k`, `1.5m`, `1m5`, `1tr2`, `50.000`.',
    };
  }

  if (cleaned.startsWith('-')) {
    return {
      ok: false,
      error: 'AMOUNT_OUT_OF_RANGE',
      message: `Số tiền phải lớn hơn hoặc bằng ${formatVnd(SEPAY_MIN_VND)}.`,
    };
  }

  // Case 1: Infix shorthand (`1m5`, `1k5`, `1tr2`, `2tr5`)
  const infixMatch = cleaned.match(/^(\d+)\s*(k|m|tr)\s*(\d+)$/i);
  if (infixMatch) {
    const [, intStr, unit, fracStr] = infixMatch;
    const power = unit.toLowerCase() === 'k' ? 3 : 6;
    return computeScaledVnd(intStr, fracStr, power);
  }

  // Case 2: Trailing unit with optional single decimal separator (`10k`, `1.5m`, `1,5m`, `1.5k`, `2tr`)
  const unitMatch = cleaned.match(/^(\d+)(?:[.,](\d+))?\s*(k|m|tr)$/i);
  if (unitMatch) {
    const [, intStr, fracStr = '', unit] = unitMatch;
    const power = unit.toLowerCase() === 'k' ? 3 : 6;
    return computeScaledVnd(intStr, fracStr, power);
  }

  // Case 3: Plain digits (`10000`, `500000`)
  if (/^\d+$/.test(cleaned)) {
    return validateVndBigIntBounds(BigInt(cleaned));
  }

  // Case 4: Strict thousands-separated dot groups (`50.000`, `1.200.000`, `1.500`)
  if (/^\d{1,3}(?:\.\d{3})+$/.test(cleaned)) {
    return validateVndBigIntBounds(BigInt(cleaned.replace(/\./g, '')));
  }

  // Case 5: Strict thousands-separated comma groups (`50,000`, `500,000`, `1,200,000`)
  if (/^\d{1,3}(?:,\d{3})+$/.test(cleaned)) {
    return validateVndBigIntBounds(BigInt(cleaned.replace(/,/g, '')));
  }

  return {
    ok: false,
    error: 'INVALID_AMOUNT',
    message: 'Định dạng số tiền không hợp lệ. Ví dụ hợp lệ: `10k`, `20k`, `500k`, `1m`, `1m5`, `1tr2`, `50.000`.',
  };
}

/**
 * Generate a unique payment code matching SePay's active PayCodeStructures:
 * `SDCK` + 16 numeric digits (`^SDCK[0-9]{16}$`), using unbiased WebCrypto rejection sampling.
 */
export function generateOrderCode(nowMs = Date.now()) {
  const baseMs = typeof nowMs === 'number' && Number.isFinite(nowMs)
    ? nowMs
    : (nowMs instanceof Date && !Number.isNaN(nowMs.getTime()) ? nowMs.getTime() : Date.now());
  const vn = new Date(baseMs + VN_OFFSET_MS);
  const yy = String(vn.getUTCFullYear()).slice(-2);
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const randA = String(webCryptoRandomInt(100000)).padStart(5, '0');
  const randB = String(webCryptoRandomInt(100000)).padStart(5, '0');
  return `SDCK${yy}${mm}${dd}${randA}${randB}`;
}

/**
 * Build the official SePay/VietQR dynamic image URL (`orderCode` at the very start of `des`).
 */
export function buildVietQrUrl({ bankCode, accountNumber, amount, orderCode, template = 'compact' } = {}) {
  const cleanBank = String(bankCode || DEFAULT_BANK_CODE).trim();
  const cleanAcc = String(accountNumber || '').replace(/\s+/g, '');
  const cleanAmount = Math.trunc(Number(amount));
  const cleanCode = String(orderCode || '').trim().toUpperCase();
  const cleanTemplate = String(template || 'compact').trim() || 'compact';

  if (!cleanAcc) throw new Error('MISSING_ACCOUNT_NUMBER');
  if (!Number.isInteger(cleanAmount) || cleanAmount <= 0) throw new Error('INVALID_QR_AMOUNT');
  if (!cleanCode) throw new Error('MISSING_ORDER_CODE');

  return (
    `https://vietqr.app/img?acc=${encodeURIComponent(cleanAcc)}` +
    `&bank=${encodeURIComponent(cleanBank)}` +
    `&amount=${cleanAmount}` +
    `&des=${encodeURIComponent(cleanCode)}` +
    `&template=${encodeURIComponent(cleanTemplate)}`
  );
}

/**
 * Parse SePay's naive `YYYY-MM-DD HH:mm:ss` timestamp explicitly as Vietnam time (`+07:00`)
 * with real calendar validation.
 */
export function parseVietnamTransactionDate(dateStr) {
  if (dateStr === null || dateStr === undefined || dateStr === '') return null;
  if (dateStr instanceof Date) {
    return Number.isNaN(dateStr.getTime()) ? null : dateStr;
  }
  const trimmed = String(dateStr).trim();
  if (!trimmed) return null;

  const naiveMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/);
  if (naiveMatch) {
    const [, yStr, mStr, dStr, hStr, minStr, sStr, msStr = ''] = naiveMatch;
    const year = Number(yStr);
    const month = Number(mStr);
    const day = Number(dStr);
    const hour = Number(hStr);
    const minute = Number(minStr);
    const second = Number(sStr);
    const ms = msStr ? Number(msStr.padEnd(3, '0')) : 0;

    if (
      month < 1 || month > 12 ||
      day < 1 || day > 31 ||
      hour > 23 || minute > 59 || second > 59
    ) {
      return null;
    }

    const checkUtc = new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms));
    if (
      checkUtc.getUTCFullYear() !== year ||
      checkUtc.getUTCMonth() !== month - 1 ||
      checkUtc.getUTCDate() !== day
    ) {
      return null;
    }

    return new Date(checkUtc.getTime() - VN_OFFSET_MS);
  }

  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  return null;
}

/**
 * WebCrypto fail-closed SePay webhook authenticator:
 *  - Default `hmac` mode: verifies `X-SePay-Timestamp` (±300s) and `X-SePay-Signature`
 *    (`sha256=<64hex>`) over exact raw bytes `${ts}.${rawBytes}` via `crypto.subtle.sign`.
 *  - Optional `apikey` mode: verifies `Authorization: Apikey <key>` by SHA-256 hashing both
 *    keys and comparing the 32-byte digests in constant time (hides key length).
 */
export async function verifySePayWebhookAuth({ headers, rawBytes, rawBody, config, nowMs = Date.now() } = {}) {
  const cfg = config && typeof config === 'object' ? config : {};
  const authMode = String(cfg.webhookAuthMode || 'hmac').trim().toLowerCase() === 'apikey'
    ? 'apikey'
    : 'hmac';

  if (authMode === 'apikey') {
    const expectedKey = String(cfg.webhookApiKey || '').trim();
    if (!expectedKey) {
      return { ok: false, error: 'WEBHOOK_API_KEY_NOT_CONFIGURED', mode: 'apikey' };
    }
    const authHeader = getHeaderCaseInsensitive(headers, 'authorization');
    const match = authHeader.match(/^Apikey\s+(.+)$/i);
    if (!match) {
      return { ok: false, error: 'MISSING_OR_INVALID_APIKEY_HEADER', mode: 'apikey' };
    }
    const providedKey = match[1].trim();
    if (!providedKey) {
      return { ok: false, error: 'INVALID_APIKEY', mode: 'apikey' };
    }

    const [providedDigest, expectedDigest] = await Promise.all([
      crypto.subtle.digest('SHA-256', textEncoder.encode(providedKey)),
      crypto.subtle.digest('SHA-256', textEncoder.encode(expectedKey)),
    ]);

    if (!constantTimeEqualBytes(new Uint8Array(providedDigest), new Uint8Array(expectedDigest))) {
      return { ok: false, error: 'INVALID_APIKEY', mode: 'apikey' };
    }
    return { ok: true, mode: 'apikey' };
  }

  // Default HMAC-SHA256 mode (fail-closed)
  const secret = String(cfg.webhookSecret || '').trim();
  if (!secret) {
    return { ok: false, error: 'WEBHOOK_SECRET_NOT_CONFIGURED', mode: 'hmac' };
  }

  const tsRaw = getHeaderCaseInsensitive(headers, 'x-sepay-timestamp');
  const sigRaw = getHeaderCaseInsensitive(headers, 'x-sepay-signature');
  if (!tsRaw || !/^\d+$/.test(tsRaw)) {
    return { ok: false, error: 'INVALID_TIMESTAMP_HEADER', mode: 'hmac' };
  }
  const tsSec = Number(tsRaw);
  const nowSec = nowMs / 1000;
  if (!Number.isFinite(tsSec) || Math.abs(nowSec - tsSec) > HMAC_MAX_SKEW_SECONDS) {
    return { ok: false, error: 'TIMESTAMP_OUT_OF_WINDOW', mode: 'hmac' };
  }

  const sigMatch = sigRaw.match(/^sha256=([0-9a-f]{64})$/i);
  if (!sigMatch) {
    return { ok: false, error: 'INVALID_SIGNATURE_HEADER', mode: 'hmac' };
  }

  const bodyBytes = toUint8Array(rawBytes !== undefined ? rawBytes : rawBody);
  if (!bodyBytes) {
    return { ok: false, error: 'MISSING_RAW_BODY', mode: 'hmac' };
  }

  const prefixBytes = textEncoder.encode(`${tsRaw}.`);
  const signedData = new Uint8Array(prefixBytes.length + bodyBytes.length);
  signedData.set(prefixBytes, 0);
  signedData.set(bodyBytes, prefixBytes.length);

  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const expectedSigBuf = await crypto.subtle.sign('HMAC', key, signedData);
  const expectedBytes = new Uint8Array(expectedSigBuf);
  const providedBytes = hexToBytes(sigMatch[1]);

  if (!providedBytes || !constantTimeEqualBytes(expectedBytes, providedBytes)) {
    return { ok: false, error: 'INVALID_HMAC_SIGNATURE', mode: 'hmac' };
  }

  return { ok: true, mode: 'hmac', timestamp: tsSec };
}

/**
 * Determine whether an outbox job has at least one actionable Discord REST operation.
 * Accepts both parsed job objects and raw SQLite rows (`*_payload_json`).
 */
export function isOutboxJobActionable(job) {
  if (!job || typeof job !== 'object') return false;
  const hasMessageId = Boolean(job.message_id && String(job.message_id).trim());
  const hasEditPayload = Boolean(job.edit_payload || job.edit_payload_json);
  const hasChannelNotice = Boolean(job.channel_notice_payload || job.channel_notice_payload_json);
  const hasAccounting = Boolean(job.accounting_payload || job.accounting_payload_json);
  return Boolean((hasEditPayload && hasMessageId) || hasChannelNotice || hasAccounting);
}

/**
 * Dispatch an external BotGhost Custom Event webhook trigger AFTER SQLite commit.
 * Never logs Authorization key or PII.
 */
export async function dispatchBotGhostTrigger(
  jobMeta = {},
  { config, fetchImpl = globalThis.fetch, logger = console } = {},
) {
  const url = String(config?.botghostWebhookUrl || '').trim();
  if (!url || typeof fetchImpl !== 'function') {
    return { ok: false, skipped: true, error: 'BOTGHOST_WEBHOOK_NOT_CONFIGURED' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error('BOTGHOST_WEBHOOK_TIMEOUT'));
  }, BOTGHOST_TRIGGER_TIMEOUT_MS);
  timer?.unref?.();

  try {
    const headers = { 'Content-Type': 'application/json' };
    const webhookKey = String(config?.botghostWebhookKey || '').trim();
    if (webhookKey) {
      headers.Authorization = webhookKey;
    }

    const resp = await fetchImpl(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        variables: [
          { name: 'job_id', variable: '{event_job_id}', value: String(jobMeta?.job_id ?? '') },
          { name: 'order_code', variable: '{event_order_code}', value: String(jobMeta?.order_code ?? '') },
          { name: 'event_type', variable: '{event_type}', value: String(jobMeta?.event_type ?? '') },
        ],
      }),
      signal: controller.signal,
    });

    await resp?.body?.cancel?.().catch(() => {});

    if (!resp?.ok) {
      emitJsonLog(logger, 'warn', 'botghost_trigger_http_error', {
        status: resp?.status || 0,
        job_id: String(jobMeta?.job_id ?? ''),
        order_code: String(jobMeta?.order_code ?? ''),
        event_type: String(jobMeta?.event_type ?? ''),
      });
      return { ok: false, status: resp?.status || 0 };
    }

    return { ok: true, status: resp.status };
  } catch (err) {
    emitJsonLog(logger, 'warn', 'botghost_trigger_failed', {
      job_id: String(jobMeta?.job_id ?? ''),
      order_code: String(jobMeta?.order_code ?? ''),
      event_type: String(jobMeta?.event_type ?? ''),
      error: err instanceof Error ? err.message : 'NETWORK_ERROR',
    });
    return { ok: false, error: err instanceof Error ? err.message : 'NETWORK_ERROR' };
  } finally {
    clearTimeout(timer);
  }
}

function hydrateOrderRow(row) {
  if (!row) return null;
  const metadata = safeJsonParse(row.metadata_json, {}) || {};
  return {
    ...row,
    metadata,
  };
}

function hydrateOutboxRow(row) {
  if (!row) return null;
  return {
    ...row,
    edit_payload: safeJsonParse(row.edit_payload_json, null),
    channel_notice_payload: safeJsonParse(row.channel_notice_payload_json, null),
    accounting_payload: safeJsonParse(row.accounting_payload_json, null),
  };
}

function emptyClaimResponse() {
  return {
    ok: true,
    has_job: 'false',
    job_id: '',
    order_code: '',
    event_type: '',
    channel_id: '',
    message_id: '',
    accounting_channel_id: '',
    has_edit: 'false',
    has_channel_notice: 'false',
    has_accounting_log: 'false',
    edit_payload: null,
    edit_payload_json: '',
    channel_notice_payload: null,
    channel_notice_payload_json: '',
    accounting_payload: null,
    accounting_payload_json: '',
  };
}

function formatClaimedJobResponse(row) {
  const job = hydrateOutboxRow(row);
  const messageId = job.message_id ? String(job.message_id) : '';
  const hasEdit = Boolean(job.edit_payload && messageId);
  const hasNotice = Boolean(job.channel_notice_payload);
  const hasAccounting = Boolean(job.accounting_payload);

  return {
    ok: true,
    has_job: 'true',
    job_id: String(job.job_id),
    order_code: String(job.order_code),
    event_type: String(job.event_type),
    channel_id: String(job.channel_id || ''),
    message_id: messageId,
    accounting_channel_id: String(job.accounting_channel_id || DEFAULT_ACCOUNTING_CHANNEL_ID),
    has_edit: hasEdit ? 'true' : 'false',
    has_channel_notice: hasNotice ? 'true' : 'false',
    has_accounting_log: hasAccounting ? 'true' : 'false',
    edit_payload: hasEdit ? job.edit_payload : null,
    edit_payload_json: hasEdit ? JSON.stringify(job.edit_payload) : '',
    channel_notice_payload: hasNotice ? job.channel_notice_payload : null,
    channel_notice_payload_json: hasNotice ? JSON.stringify(job.channel_notice_payload) : '',
    accounting_payload: hasAccounting ? job.accounting_payload : null,
    accounting_payload_json: hasAccounting ? JSON.stringify(job.accounting_payload) : '',
  };
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS sepay_qr_orders (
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
    expected_amount INTEGER NOT NULL CHECK (expected_amount > 0),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','expired','paid_late','amount_mismatch')),
    qr_url TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    expires_at_ms INTEGER NOT NULL,
    paid_at TEXT,
    paid_amount INTEGER,
    sepay_tx_id TEXT,
    reference_code TEXT,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    updated_at_ms INTEGER NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS sepay_webhook_events (
    sepay_tx_id TEXT PRIMARY KEY,
    order_code TEXT,
    gateway TEXT,
    account_last4 TEXT,
    transfer_type TEXT,
    transfer_amount INTEGER,
    reference_code TEXT,
    transaction_date_utc TEXT,
    verdict_success INTEGER NOT NULL CHECK (verdict_success IN (0, 1)),
    outcome TEXT NOT NULL,
    created_at TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS sepay_discord_outbox (
    job_id TEXT PRIMARY KEY,
    order_code TEXT NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN ('paid','amount_mismatch','paid_late','expired','duplicate_payment')),
    channel_id TEXT NOT NULL,
    message_id TEXT,
    accounting_channel_id TEXT NOT NULL,
    edit_payload_json TEXT,
    channel_notice_payload_json TEXT,
    accounting_payload_json TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','claimed','done','failed')),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    trigger_attempts INTEGER NOT NULL DEFAULT 0 CHECK (trigger_attempts >= 0),
    last_error TEXT,
    claimable_at_ms INTEGER NOT NULL,
    next_retry_at TEXT NOT NULL,
    next_retry_at_ms INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    updated_at_ms INTEGER NOT NULL
  )`,

  `CREATE INDEX IF NOT EXISTS idx_sepay_qr_orders_status_expires_ms
    ON sepay_qr_orders (status, expires_at_ms)`,

  `CREATE INDEX IF NOT EXISTS idx_sepay_qr_orders_channel_created_ms
    ON sepay_qr_orders (channel_id, created_at_ms DESC)`,

  `CREATE INDEX IF NOT EXISTS idx_sepay_webhook_events_order_created_ms
    ON sepay_webhook_events (order_code, created_at_ms DESC)`,

  `CREATE INDEX IF NOT EXISTS idx_sepay_webhook_events_created_ms
    ON sepay_webhook_events (created_at_ms)`,

  `CREATE INDEX IF NOT EXISTS idx_sepay_discord_outbox_status_retry_ms
    ON sepay_discord_outbox (status, next_retry_at_ms)`,

  `CREATE INDEX IF NOT EXISTS idx_sepay_discord_outbox_status_claimable_ms
    ON sepay_discord_outbox (status, claimable_at_ms)`,

  `CREATE INDEX IF NOT EXISTS idx_sepay_discord_outbox_status_updated_ms
    ON sepay_discord_outbox (status, updated_at_ms)`,

  `CREATE INDEX IF NOT EXISTS idx_sepay_discord_outbox_order_created_ms
    ON sepay_discord_outbox (order_code, created_at_ms DESC)`,
];

/**
 * Create the Cloudflare Durable Object SQLite engine for SePay Auto-QR.
 */
export function createSepayQrEdgeEngine({
  sql,
  storage,
  env = {},
  fetchImpl = globalThis.fetch,
  nowFn = () => Date.now(),
  logger = console,
  generateOrderCodeFn = generateOrderCode,
} = {}) {
  const dbSql = sql || storage?.sql;
  if (!dbSql || typeof dbSql.exec !== 'function') {
    throw new Error('createSepayQrEdgeEngine requires a Cloudflare DO sql handle with exec()');
  }

  const getConfig = () => getSepayEdgeConfig(env);
  const now = () => Number(nowFn());

  function initSchema() {
    for (const stmt of SCHEMA_STATEMENTS) {
      dbSql.exec(stmt);
    }
    const outboxCols = dbSql.exec('PRAGMA table_info(sepay_discord_outbox)').toArray();
    const hasTriggerAttempts = outboxCols.some((c) => String(c?.name || '').toLowerCase() === 'trigger_attempts');
    if (!hasTriggerAttempts) {
      dbSql.exec(
        'ALTER TABLE sepay_discord_outbox ADD COLUMN trigger_attempts INTEGER NOT NULL DEFAULT 0 CHECK (trigger_attempts >= 0)',
      );
    }
  }

  function insertOutboxRowSync({
    jobId,
    order,
    eventType,
    channelId,
    messageId,
    accountingChannelId,
    editPayload,
    channelNoticePayload,
    accountingPayload,
    nowMs,
    nowIso,
  }) {
    const existing = dbSql
      .exec('SELECT job_id FROM sepay_discord_outbox WHERE job_id = ?', jobId)
      .toArray();
    if (existing.length > 0) return false;

    const nextRetryMs = nowMs + OUTBOX_INITIAL_RETRY_GRACE_MS;
    const nextRetryIso = new Date(nextRetryMs).toISOString();

    dbSql.exec(
      `INSERT INTO sepay_discord_outbox (
        job_id, order_code, event_type, channel_id, message_id, accounting_channel_id,
        edit_payload_json, channel_notice_payload_json, accounting_payload_json,
        status, attempts, last_error, claimable_at_ms, next_retry_at, next_retry_at_ms,
        created_at, created_at_ms, updated_at, updated_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, NULL, ?, ?, ?, ?, ?, ?, ?)`,
      jobId,
      order.order_code,
      eventType,
      channelId || order.channel_id,
      messageId ?? null,
      accountingChannelId,
      editPayload ? JSON.stringify(editPayload) : null,
      channelNoticePayload ? JSON.stringify(channelNoticePayload) : null,
      accountingPayload ? JSON.stringify(accountingPayload) : null,
      nowMs,
      nextRetryIso,
      nextRetryMs,
      nowIso,
      nowMs,
      nowIso,
      nowMs,
    );
    return true;
  }

  async function scheduleNextAlarm() {
    const nowMs = now();
    const pendingOrderRow = dbSql
      .exec("SELECT MIN(expires_at_ms) AS next_ms FROM sepay_qr_orders WHERE status = 'pending'")
      .toArray()[0];
    const pendingOutboxRow = dbSql
      .exec(
        `SELECT MIN(next_retry_at_ms) AS next_ms
         FROM sepay_discord_outbox
         WHERE status = 'pending'
           AND ${ACTIONABLE_OUTBOX_SQL}`,
      )
      .toArray()[0];
    const claimedOutboxRow = dbSql
      .exec("SELECT MIN(updated_at_ms) AS next_ms FROM sepay_discord_outbox WHERE status = 'claimed'")
      .toArray()[0];

    const candidates = [];
    if (pendingOrderRow && pendingOrderRow.next_ms !== null && Number.isFinite(Number(pendingOrderRow.next_ms))) {
      candidates.push(Number(pendingOrderRow.next_ms));
    }
    if (pendingOutboxRow && pendingOutboxRow.next_ms !== null && Number.isFinite(Number(pendingOutboxRow.next_ms))) {
      candidates.push(Number(pendingOutboxRow.next_ms));
    }
    if (claimedOutboxRow && claimedOutboxRow.next_ms !== null && Number.isFinite(Number(claimedOutboxRow.next_ms))) {
      candidates.push(Number(claimedOutboxRow.next_ms) + STALE_CLAIM_MS);
    }

    if (candidates.length === 0) {
      await storage?.deleteAlarm?.();
      return null;
    }

    const earliestMs = Math.min(...candidates);
    const nextAlarmMs = Math.max(nowMs + 1000, earliestMs);
    await storage?.setAlarm?.(nextAlarmMs);
    return nextAlarmMs;
  }

  async function createOrder(input = {}) {
    const cfg = getConfig();
    const nowMs = now();

    const amountRaw = input.so_tien ?? input.amount ?? input.amount_input;
    const parsedAmount = parseVndAmountInput(amountRaw);
    if (!parsedAmount.ok) {
      return {
        ok: false,
        httpStatus: 400,
        body: {
          ok: false,
          success: false,
          error: parsedAmount.error,
          message: parsedAmount.message,
        },
      };
    }

    const bankCode = cfg.bankCode || DEFAULT_BANK_CODE;
    const accountNumber = String(cfg.accountNumber || '').trim();
    const accountName = cfg.accountName || DEFAULT_ACCOUNT_NAME;
    const ttlMinutes = Number.isInteger(cfg.ttlMinutes) && cfg.ttlMinutes > 0
      ? cfg.ttlMinutes
      : DEFAULT_QR_TTL_MINUTES;

    if (!accountNumber) {
      return {
        ok: false,
        httpStatus: 500,
        body: {
          ok: false,
          success: false,
          error: 'SEPAY_ACCOUNT_NOT_CONFIGURED',
          message: 'Hệ thống chưa cấu hình số tài khoản nhận tiền SePay.',
        },
      };
    }

    const originChannelId = sanitizeChannelId(input.channel_id ?? input.channelId);
    const optionChannelId = sanitizeChannelId(
      input.option_channel ?? input.target_channel_id ?? input.targetChannelId ?? input.channel,
      { requireDigits: true },
    );
    const targetChannelId = optionChannelId || originChannelId;
    if (!targetChannelId) {
      return {
        ok: false,
        httpStatus: 400,
        body: {
          ok: false,
          success: false,
          error: 'MISSING_CHANNEL_ID',
          message: 'Không xác định được kênh gửi mã QR.',
        },
      };
    }

    const guildId = sanitizeOptionalBotGhostField(input.guild_id ?? input.guildId) || DEFAULT_GUILD_ID;
    const staffId = sanitizeOptionalBotGhostField(input.staff_id ?? input.staffId ?? input.user_id ?? input.userId) || '0';
    const staffName = sanitizeOptionalBotGhostField(input.staff_name ?? input.staffName);
    const rawNote = sanitizeOptionalBotGhostField(input.ghi_chu ?? input.note);
    const note = rawNote ? stripLoneSurrogates(rawNote.slice(0, 200)) : null;

    const createdAtIso = new Date(nowMs).toISOString();
    const expiresAtMs = nowMs + ttlMinutes * 60 * 1000;
    const expiresAtIso = new Date(expiresAtMs).toISOString();
    const expiresAtUnix = Math.floor(expiresAtMs / 1000);
    const metadata = {
      origin_channel_id: originChannelId || targetChannelId,
      ttl_minutes: ttlMinutes,
    };
    const metadataJson = JSON.stringify(metadata);

    let insertedOrder = null;
    let lastErr = null;

    for (let attempt = 1; attempt <= ORDER_CODE_MAX_RETRIES; attempt += 1) {
      const orderCode = String(generateOrderCodeFn(nowMs) || '').trim().toUpperCase();
      if (!ORDER_CODE_PATTERN.test(orderCode)) {
        lastErr = new Error('INVALID_GENERATED_ORDER_CODE');
        continue;
      }

      const qrUrl = buildVietQrUrl({
        bankCode,
        accountNumber,
        amount: parsedAmount.amount,
        orderCode,
        template: 'qronly',
      });

      try {
        runTransactionSync(storage, () => {
          dbSql.exec(
            `INSERT INTO sepay_qr_orders (
              order_code, guild_id, channel_id, message_id, staff_id, staff_name, note,
              bank_code, account_number, account_name, expected_amount, status, qr_url,
              expires_at, expires_at_ms, paid_at, paid_amount, sepay_tx_id, reference_code,
              metadata_json, created_at, created_at_ms, updated_at, updated_at_ms
            ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, NULL, NULL, NULL, NULL, ?, ?, ?, ?, ?)`,
            orderCode,
            guildId,
            targetChannelId,
            staffId,
            staffName ?? null,
            note ?? null,
            bankCode,
            accountNumber,
            accountName,
            parsedAmount.amount,
            qrUrl,
            expiresAtIso,
            expiresAtMs,
            metadataJson,
            createdAtIso,
            nowMs,
            createdAtIso,
            nowMs,
          );
        });

        insertedOrder = {
          order_code: orderCode,
          guild_id: guildId,
          channel_id: targetChannelId,
          message_id: null,
          staff_id: staffId,
          staff_name: staffName,
          note,
          bank_code: bankCode,
          account_number: accountNumber,
          account_name: accountName,
          expected_amount: parsedAmount.amount,
          status: 'pending',
          qr_url: qrUrl,
          expires_at: expiresAtIso,
          expires_at_ms: expiresAtMs,
          paid_at: null,
          paid_amount: null,
          sepay_tx_id: null,
          reference_code: null,
          metadata,
          created_at: createdAtIso,
          updated_at: createdAtIso,
        };
        break;
      } catch (err) {
        lastErr = err;
        if (isSqliteUniqueViolation(err)) {
          continue;
        }
        break;
      }
    }

    if (!insertedOrder) {
      const isCollision = isSqliteUniqueViolation(lastErr);
      emitJsonLog(logger, 'error', 'order_create_failed', {
        error: isCollision ? 'ORDER_CODE_COLLISION' : (lastErr?.message || 'DB_INSERT_FAILED'),
      });
      return {
        ok: false,
        httpStatus: 500,
        body: {
          ok: false,
          success: false,
          error: isCollision ? 'ORDER_CODE_COLLISION' : 'DB_INSERT_FAILED',
          message: 'Không thể tạo đơn thanh toán lúc này. Vui lòng thử lại.',
        },
      };
    }

    await scheduleNextAlarm();

    const discordPayload = buildPendingQrMessagePayload(insertedOrder);
    const accountLast4 = maskAccountLast4(accountNumber);
    const amountFormatted = formatVnd(parsedAmount.amount);

    emitJsonLog(logger, 'info', 'order_created', {
      order_code: insertedOrder.order_code,
      amount: parsedAmount.amount,
      account_last4: accountLast4,
      ttl_minutes: ttlMinutes,
    });

    return {
      ok: true,
      httpStatus: 200,
      body: {
        ok: true,
        success: true,
        order_code: insertedOrder.order_code,
        amount: parsedAmount.amount,
        amount_formatted: amountFormatted,
        bank_code: bankCode,
        account_last4: accountLast4,
        account_name: accountName,
        qr_url: insertedOrder.qr_url,
        target_channel_id: targetChannelId,
        expires_at: expiresAtIso,
        expires_at_unix: expiresAtUnix,
        note: note || '',
        discord_message_payload: discordPayload,
        discord_message_payload_json: JSON.stringify(discordPayload),
        message: `Đã tạo mã QR thanh toán **${amountFormatted}** (Mã: \`${insertedOrder.order_code}\`, hết hạn <t:${expiresAtUnix}:R>).`,
      },
    };
  }

  async function bindOrderMessage(orderCode, params = {}) {
    const cfg = getConfig();
    const code = String(orderCode || '').trim().toUpperCase();
    const cleanChannelId = sanitizeChannelId(params.channelId ?? params.channel_id);
    const cleanMessageId = sanitizeOptionalBotGhostField(params.messageId ?? params.message_id);

    if (!code || !cleanMessageId) {
      return {
        ok: false,
        httpStatus: 400,
        body: { ok: false, success: false, error: 'INVALID_PARAMS' },
        triggers: [],
      };
    }

    const nowMs = now();
    const nowIso = new Date(nowMs).toISOString();
    const accountingChannelId = cfg.accountingChannelId || DEFAULT_ACCOUNTING_CHANNEL_ID;

    const txOutcome = runTransactionSync(storage, () => {
      const existingRow = dbSql
        .exec('SELECT * FROM sepay_qr_orders WHERE order_code = ?', code)
        .toArray()[0];

      if (!existingRow) {
        return { notFound: true };
      }

      const effectiveChannelId = cleanChannelId || existingRow.channel_id;

      dbSql.exec(
        `UPDATE sepay_qr_orders
         SET channel_id = ?, message_id = ?, updated_at = ?, updated_at_ms = ?
         WHERE order_code = ?`,
        effectiveChannelId,
        cleanMessageId,
        nowIso,
        nowMs,
        code,
      );

      const updatedOrder = hydrateOrderRow(
        dbSql.exec('SELECT * FROM sepay_qr_orders WHERE order_code = ?', code).toArray()[0],
      );

      const rawJobs = dbSql
        .exec(
          `SELECT * FROM sepay_discord_outbox
           WHERE order_code = ?
           ORDER BY created_at_ms DESC
           LIMIT 20`,
          code,
        )
        .toArray();
      const jobs = rawJobs.map(hydrateOutboxRow);

      const triggers = [];
      let backfilledCount = 0;
      let triggeredEdit = false;
      const nextRetryMs = nowMs + OUTBOX_INITIAL_RETRY_GRACE_MS;
      const nextRetryIso = new Date(nextRetryMs).toISOString();

      // 1. Backfill any pending outbox jobs that still have message_id === null.
      // Only attach message_id to the newest pending edit job matching current order status;
      // clear obsolete older edit payloads so concurrent triggers never overwrite newer card states.
      const pendingWithoutMsg = jobs.filter((j) => j.status === 'pending' && !j.message_id);
      let backfilledEdit = false;
      for (const job of pendingWithoutMsg) {
        const isCurrentEdit = Boolean(job.edit_payload)
          && (updatedOrder.status === 'pending' || job.event_type === updatedOrder.status);
        const shouldKeepEdit = isCurrentEdit && !backfilledEdit;
        if (job.edit_payload && !shouldKeepEdit) {
          const hasOtherActions = Boolean(job.channel_notice_payload || job.accounting_payload);
          if (!hasOtherActions) {
            dbSql.exec(
              `UPDATE sepay_discord_outbox
               SET edit_payload_json = NULL, status = 'done', last_error = NULL, updated_at = ?, updated_at_ms = ?
               WHERE job_id = ? AND status = 'pending'`,
              nowIso,
              nowMs,
              job.job_id,
            );
            continue;
          }
          dbSql.exec(
            `UPDATE sepay_discord_outbox
             SET edit_payload_json = NULL, channel_id = ?, message_id = ?, claimable_at_ms = ?, next_retry_at = ?, next_retry_at_ms = ?, updated_at = ?, updated_at_ms = ?
             WHERE job_id = ? AND status = 'pending'`,
            effectiveChannelId,
            cleanMessageId,
            nowMs,
            nextRetryIso,
            nextRetryMs,
            nowIso,
            nowMs,
            job.job_id,
          );
        } else {
          dbSql.exec(
            `UPDATE sepay_discord_outbox
             SET channel_id = ?, message_id = ?, claimable_at_ms = ?, next_retry_at = ?, next_retry_at_ms = ?, updated_at = ?, updated_at_ms = ?
             WHERE job_id = ? AND status = 'pending'`,
            effectiveChannelId,
            cleanMessageId,
            nowMs,
            nextRetryIso,
            nextRetryMs,
            nowIso,
            nowMs,
            job.job_id,
          );
          if (shouldKeepEdit) {
            backfilledEdit = true;
            triggeredEdit = true;
          }
        }
        backfilledCount += 1;
        triggers.push({
          job_id: job.job_id,
          order_code: code,
          event_type: job.event_type,
        });
      }

      // 2. If no matching pending edit job was backfilled, check whether order already left pending OR had an un-edited job
      if (!triggeredEdit) {
        const hasPostPendingState = updatedOrder.status !== 'pending';
        const lastMismatch = updatedOrder.metadata?.last_amount_mismatch || null;
        const anyUneditedJob = jobs.find((j) => !j.message_id && j.edit_payload);

        if (hasPostPendingState || lastMismatch || anyUneditedJob) {
          const editEventType = hasPostPendingState
            ? updatedOrder.status
            : (lastMismatch ? 'amount_mismatch' : anyUneditedJob.event_type);

          const alreadyHandledEdit = jobs.some(
            (j) =>
              String(j.message_id || '') === String(cleanMessageId) &&
              Boolean(j.edit_payload) &&
              j.event_type === editEventType &&
              ['pending', 'claimed', 'done'].includes(j.status),
          );

          if (!alreadyHandledEdit) {
            const matchingUneditedJob = jobs.find(
              (j) => !j.message_id && j.edit_payload && j.event_type === editEventType,
            );
            const editPayload = matchingUneditedJob?.edit_payload || buildEditedOrderMessagePayload(updatedOrder, {
              event_type: editEventType,
              transfer_amount: updatedOrder.paid_amount ?? lastMismatch?.transfer_amount ?? updatedOrder.expected_amount,
              reference_code: updatedOrder.reference_code ?? lastMismatch?.reference_code,
              transaction_date_utc: updatedOrder.paid_at ?? lastMismatch?.transaction_date_utc ?? nowIso,
            });

            const safeEventType = VALID_OUTBOX_EVENT_TYPES.has(editEventType) ? editEventType : 'paid';
            const editJobId = `editbind_${safeEventType}_${code}_${cleanMessageId}`;

            const inserted = insertOutboxRowSync({
              jobId: editJobId,
              order: updatedOrder,
              eventType: safeEventType,
              channelId: effectiveChannelId,
              messageId: cleanMessageId,
              accountingChannelId,
              editPayload,
              channelNoticePayload: null,
              accountingPayload: null,
              nowMs,
              nowIso,
            });

            if (inserted) {
              backfilledCount += 1;
              triggeredEdit = true;
              triggers.push({
                job_id: editJobId,
                order_code: code,
                event_type: safeEventType,
              });
            }
          }
        }
      }

      return {
        notFound: false,
        effectiveChannelId,
        status: updatedOrder.status,
        backfilledCount,
        triggeredEdit,
        triggers,
      };
    });

    if (txOutcome.notFound) {
      return {
        ok: false,
        httpStatus: 404,
        body: { ok: false, success: false, error: 'ORDER_NOT_FOUND' },
        triggers: [],
      };
    }

    if (txOutcome.triggers.length > 0) {
      await scheduleNextAlarm();
    }

    return {
      ok: true,
      httpStatus: 200,
      body: {
        ok: true,
        success: true,
        order_code: code,
        channel_id: txOutcome.effectiveChannelId,
        message_id: cleanMessageId,
        status: txOutcome.status,
        backfilled_outbox_jobs: txOutcome.backfilledCount,
        triggered_edit: txOutcome.triggeredEdit,
      },
      triggers: txOutcome.triggers,
    };
  }

  function getOrderPublicStatus(orderCode) {
    const code = String(orderCode || '').trim().toUpperCase();
    if (!code) {
      return {
        ok: false,
        httpStatus: 400,
        body: { ok: false, error: 'INVALID_ORDER_CODE' },
      };
    }

    const row = dbSql
      .exec(
        'SELECT order_code, status, expected_amount, expires_at, expires_at_ms, paid_at FROM sepay_qr_orders WHERE order_code = ?',
        code,
      )
      .toArray()[0];

    if (!row) {
      return {
        ok: false,
        httpStatus: 404,
        body: { ok: false, error: 'ORDER_NOT_FOUND' },
      };
    }

    const expectedAmount = Number(row.expected_amount || 0);
    const expiresMs = Number.isFinite(Number(row.expires_at_ms))
      ? Number(row.expires_at_ms)
      : Date.parse(row.expires_at);

    return {
      ok: true,
      httpStatus: 200,
      body: {
        ok: true,
        order_code: row.order_code,
        status: row.status,
        expected_amount: expectedAmount,
        amount_due: row.status === 'paid' ? 0 : expectedAmount,
        amount_formatted: formatVnd(expectedAmount),
        expires_at: row.expires_at,
        expires_at_unix: Number.isFinite(expiresMs) ? Math.floor(expiresMs / 1000) : null,
        paid_at: row.paid_at || null,
      },
    };
  }

  async function processWebhook({ headers, rawBytes, rawBody, body } = {}) {
    const cfg = getConfig();
    const nowMs = now();
    const nowIso = new Date(nowMs).toISOString();

    // 1. Fail-closed WebCrypto auth on exact raw bytes BEFORE any SQLite transaction
    const effectiveRaw = rawBytes !== undefined ? rawBytes : rawBody;
    const auth = await verifySePayWebhookAuth({
      headers,
      rawBytes: effectiveRaw,
      config: cfg,
      nowMs,
    });
    if (!auth.ok) {
      emitJsonLog(logger, 'warn', 'webhook_auth_rejected', {
        reason: auth.error,
        mode: auth.mode,
      });
      return { httpStatus: 401, body: { success: false }, triggers: [] };
    }

    // 2. Parse minimal JSON payload shape (strictly from verified raw bytes whenever provided)
    let payload;
    if (effectiveRaw !== undefined) {
      try {
        const bytes = toUint8Array(effectiveRaw);
        const decoded = bytes ? textDecoder.decode(bytes) : '';
        payload = JSON.parse(decoded);
      } catch {
        return { httpStatus: 400, body: { success: false }, triggers: [] };
      }
    } else {
      payload = body;
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { httpStatus: 400, body: { success: false }, triggers: [] };
    }

    const rawId = payload.id;
    if (rawId === null || rawId === undefined || String(rawId).trim() === '') {
      return { httpStatus: 400, body: { success: false }, triggers: [] };
    }
    const sepayTxId = String(rawId).trim();

    // Normalize SePay payload fields strictly without ever regex-parsing `content` or `description`
    const rawCode = typeof payload.code === 'string' ? payload.code.trim() : '';
    const normalizedCode = rawCode ? rawCode.toUpperCase() : null;
    const transferType = String(payload.transferType || '').trim().toLowerCase();
    const rawAmount = Number(payload.transferAmount);
    const transferAmount = Number.isFinite(rawAmount) ? Math.trunc(rawAmount) : 0;
    const isValidPositiveIntegerAmount = Number.isSafeInteger(rawAmount) && rawAmount > 0;
    const incomingAccount = String(payload.accountNumber ?? '').trim();
    const incomingSubAccount = String(payload.subAccount ?? '').trim();
    const accountLast4 = maskAccountLast4(incomingAccount || incomingSubAccount);
    const gateway = String(payload.gateway ?? '').trim() || null;
    const refRaw = payload.referenceCode !== null && payload.referenceCode !== undefined
      ? String(payload.referenceCode).trim()
      : '';
    const referenceCode = refRaw && refRaw !== '0' ? refRaw : null;
    const txDateUtc = parseVietnamTransactionDate(payload.transactionDate);
    const txMs = txDateUtc ? txDateUtc.getTime() : nowMs;
    const txIso = txDateUtc ? txDateUtc.toISOString() : nowIso;

    const accountingChannelId = cfg.accountingChannelId || DEFAULT_ACCOUNTING_CHANNEL_ID;

    // 3. Atomic synchronous SQLite transaction (ZERO awaits inside!)
    const txResult = runTransactionSync(storage, () => {
      // 3a. Replay check first
      const existingEvent = dbSql
        .exec('SELECT verdict_success, outcome, order_code FROM sepay_webhook_events WHERE sepay_tx_id = ?', sepayTxId)
        .toArray()[0];

      if (existingEvent) {
        return {
          replay: true,
          verdictSuccess: Boolean(existingEvent.verdict_success),
          outcome: existingEvent.outcome,
          orderCode: existingEvent.order_code,
          triggers: [],
        };
      }

      const recordEvent = (verdictSuccess, outcome, orderCodeForRow = normalizedCode) => {
        dbSql.exec(
          `INSERT INTO sepay_webhook_events (
            sepay_tx_id, order_code, gateway, account_last4, transfer_type,
            transfer_amount, reference_code, transaction_date_utc,
            verdict_success, outcome, created_at, created_at_ms
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          sepayTxId,
          orderCodeForRow ?? null,
          gateway ?? null,
          accountLast4,
          transferType || null,
          transferAmount,
          referenceCode ?? null,
          txDateUtc ? txDateUtc.toISOString() : null,
          verdictSuccess ? 1 : 0,
          outcome,
          nowIso,
          nowMs,
        );
      };

      // 3b. Outgoing transfer -> never pays an order
      if (transferType !== 'in') {
        recordEvent(false, 'outgoing_transfer', normalizedCode);
        return {
          replay: false,
          verdictSuccess: false,
          outcome: 'outgoing_transfer',
          orderCode: normalizedCode,
          triggers: [],
        };
      }

      // 3c. Receiving account verification against configured account (supports main account & alphanumeric VA)
      const inAccNorm = normalizeAccountId(incomingAccount);
      const inSubNorm = normalizeAccountId(incomingSubAccount);
      const matchesExpectedAccount = (expectedNorm) =>
        Boolean(expectedNorm) && (
          (Boolean(inAccNorm) && inAccNorm === expectedNorm) ||
          (Boolean(inSubNorm) && inSubNorm === expectedNorm)
        );
      const expectedCfgAcc = normalizeAccountId(cfg.accountNumber);
      if (expectedCfgAcc && !matchesExpectedAccount(expectedCfgAcc)) {
        recordEvent(false, 'wrong_account', normalizedCode);
        return {
          replay: false,
          verdictSuccess: false,
          outcome: 'wrong_account',
          orderCode: normalizedCode,
          triggers: [],
        };
      }

      // 3d. Strict `body.code` matching ONLY (never regex-parse `content`)
      if (!normalizedCode) {
        recordEvent(false, 'unmatched', null);
        return {
          replay: false,
          verdictSuccess: false,
          outcome: 'unmatched',
          orderCode: null,
          triggers: [],
        };
      }

      const orderRow = dbSql
        .exec('SELECT * FROM sepay_qr_orders WHERE order_code = ?', normalizedCode)
        .toArray()[0];

      if (!orderRow) {
        recordEvent(false, 'unmatched', normalizedCode);
        return {
          replay: false,
          verdictSuccess: false,
          outcome: 'unmatched',
          orderCode: normalizedCode,
          triggers: [],
        };
      }

      const order = hydrateOrderRow(orderRow);

      // 3e. Fail-closed receiving account check against `order.account_number` (and `cfg.accountNumber`)
      const expectedOrderAcc = normalizeAccountId(order.account_number);
      const effectiveExpectedAcc = expectedOrderAcc || expectedCfgAcc;
      if (!effectiveExpectedAcc || !matchesExpectedAccount(effectiveExpectedAcc)) {
        recordEvent(false, 'wrong_account', order.order_code);
        return {
          replay: false,
          verdictSuccess: false,
          outcome: 'wrong_account',
          orderCode: order.order_code,
          triggers: [],
        };
      }

      const baseEventMeta = {
        sepay_tx_id: sepayTxId,
        gateway: gateway || order.bank_code,
        account_number: incomingAccount || incomingSubAccount || order.account_number,
        transfer_amount: transferAmount,
        reference_code: referenceCode,
        transaction_date_utc: txIso,
      };

      const enqueueJob = (targetOrder, eventType, { includeEdit = true, includeNotice = true, includeAccounting = true } = {}) => {
        const meta = { ...baseEventMeta, event_type: eventType };
        const jobId = `${eventType}_${targetOrder.order_code}_${sepayTxId}`;
        const created = insertOutboxRowSync({
          jobId,
          order: targetOrder,
          eventType,
          channelId: targetOrder.channel_id,
          messageId: targetOrder.message_id || null,
          accountingChannelId,
          editPayload: includeEdit ? buildEditedOrderMessagePayload(targetOrder, meta) : null,
          channelNoticePayload: includeNotice ? buildChannelNoticePayload(targetOrder, meta) : null,
          accountingPayload: includeAccounting ? buildAccountingLogPayload(targetOrder, meta) : null,
          nowMs,
          nowIso,
        });
        return created ? [{ job_id: jobId, order_code: targetOrder.order_code, event_type: eventType }] : [];
      };

      // 3f. Already 'paid':
      //  - Replay of original paying sepay_tx_id (e.g. after >180d audit purge) -> idempotent 200 { success: true }
      //  - Second distinct tx -> duplicate_payment (accounting log ONLY)
      if (order.status === 'paid') {
        if (String(order.sepay_tx_id || '') === sepayTxId) {
          recordEvent(true, 'paid', order.order_code);
          return {
            replay: true,
            verdictSuccess: true,
            outcome: 'paid',
            orderCode: order.order_code,
            triggers: [],
          };
        }
        const triggers = enqueueJob(order, 'duplicate_payment', {
          includeEdit: false,
          includeNotice: false,
          includeAccounting: true,
        });
        recordEvent(false, 'duplicate_payment', order.order_code);
        return {
          replay: false,
          verdictSuccess: false,
          outcome: 'duplicate_payment',
          orderCode: order.order_code,
          triggers,
        };
      }

      // 3g. Late payment (order already expired/paid_late OR transaction timestamp > expires_at_ms in UTC+7)
      const expiresAtMs = Number.isFinite(Number(order.expires_at_ms))
        ? Number(order.expires_at_ms)
        : Date.parse(order.expires_at);
      const isLate =
        order.status === 'expired' ||
        order.status === 'paid_late' ||
        (Number.isFinite(expiresAtMs) && txMs > expiresAtMs);

      if (isLate) {
        const lateMetadata = {
          ...(order.metadata && typeof order.metadata === 'object' ? order.metadata : {}),
          late_payment: {
            sepay_tx_id: sepayTxId,
            transfer_amount: transferAmount,
            reference_code: referenceCode,
            transaction_date_utc: txIso,
            recorded_at: nowIso,
          },
        };

        if (order.status === 'pending' || order.status === 'expired') {
          dbSql.exec(
            `UPDATE sepay_qr_orders
             SET status = 'paid_late', paid_at = ?, paid_amount = ?, sepay_tx_id = ?, reference_code = ?,
                 metadata_json = ?, updated_at = ?, updated_at_ms = ?
             WHERE order_code = ? AND status IN ('pending', 'expired')`,
            txIso,
            transferAmount,
            sepayTxId,
            referenceCode ?? null,
            JSON.stringify(lateMetadata),
            nowIso,
            nowMs,
            order.order_code,
          );
        }

        const updatedLateOrder = hydrateOrderRow(
          dbSql.exec('SELECT * FROM sepay_qr_orders WHERE order_code = ?', order.order_code).toArray()[0],
        ) || { ...order, status: 'paid_late', metadata: lateMetadata };

        // Prevent stale retrying expired/mismatch edits from overwriting this newer paid_late card
        dbSql.exec(
          `UPDATE sepay_discord_outbox
           SET edit_payload_json = NULL,
               status = CASE WHEN channel_notice_payload_json IS NULL AND accounting_payload_json IS NULL THEN 'done' ELSE status END,
               updated_at = ?, updated_at_ms = ?
           WHERE order_code = ? AND status = 'pending' AND edit_payload_json IS NOT NULL`,
          nowIso,
          nowMs,
          order.order_code,
        );

        const triggers = enqueueJob(updatedLateOrder, 'paid_late', {
          includeEdit: true,
          includeNotice: true,
          includeAccounting: true,
        });
        recordEvent(false, 'paid_late', order.order_code);
        return {
          replay: false,
          verdictSuccess: false,
          outcome: 'paid_late',
          orderCode: order.order_code,
          triggers,
        };
      }

      // 3h. Amount mismatch on 'pending' order -> keep 'pending', record mismatch metadata, alert all channels
      const expectedAmount = Number(order.expected_amount);
      if (!isValidPositiveIntegerAmount || transferAmount !== expectedAmount) {
        const mismatchMetadata = {
          ...(order.metadata && typeof order.metadata === 'object' ? order.metadata : {}),
          last_amount_mismatch: {
            sepay_tx_id: sepayTxId,
            transfer_amount: transferAmount,
            expected_amount: expectedAmount,
            delta: transferAmount - expectedAmount,
            reference_code: referenceCode,
            transaction_date_utc: txIso,
            recorded_at: nowIso,
          },
        };

        dbSql.exec(
          `UPDATE sepay_qr_orders
           SET metadata_json = ?, updated_at = ?, updated_at_ms = ?
           WHERE order_code = ? AND status = 'pending'`,
          JSON.stringify(mismatchMetadata),
          nowIso,
          nowMs,
          order.order_code,
        );

        const mismatchOrder = { ...order, metadata: mismatchMetadata };
        const triggers = enqueueJob(mismatchOrder, 'amount_mismatch', {
          includeEdit: true,
          includeNotice: true,
          includeAccounting: true,
        });
        recordEvent(false, 'amount_mismatch', order.order_code);
        return {
          replay: false,
          verdictSuccess: false,
          outcome: 'amount_mismatch',
          orderCode: order.order_code,
          triggers,
        };
      }

      // 3i. Exact match within TTL -> atomic transition to 'paid' (verify affected rows via RETURNING *)
      const updatedPaidRows = dbSql.exec(
        `UPDATE sepay_qr_orders
         SET status = 'paid', paid_at = ?, paid_amount = ?, sepay_tx_id = ?, reference_code = ?,
             updated_at = ?, updated_at_ms = ?
         WHERE order_code = ? AND status = 'pending' AND expected_amount = ?
         RETURNING *`,
        txIso,
        transferAmount,
        sepayTxId,
        referenceCode ?? null,
        nowIso,
        nowMs,
        order.order_code,
        transferAmount,
      ).toArray();

      const paidRow = updatedPaidRows[0];
      if (!paidRow || paidRow.status !== 'paid' || String(paidRow.sepay_tx_id || '') !== sepayTxId) {
        recordEvent(false, 'order_not_pending', order.order_code);
        return {
          replay: false,
          verdictSuccess: false,
          outcome: 'order_not_pending',
          orderCode: order.order_code,
          triggers: [],
        };
      }

      const paidOrder = hydrateOrderRow(paidRow);

      // Prevent stale retrying mismatch/expired edits from overwriting this authoritative paid card
      dbSql.exec(
        `UPDATE sepay_discord_outbox
         SET edit_payload_json = NULL,
             status = CASE WHEN channel_notice_payload_json IS NULL AND accounting_payload_json IS NULL THEN 'done' ELSE status END,
             updated_at = ?, updated_at_ms = ?
         WHERE order_code = ? AND status = 'pending' AND edit_payload_json IS NOT NULL`,
        nowIso,
        nowMs,
        order.order_code,
      );

      const triggers = enqueueJob(paidOrder, 'paid', {
        includeEdit: true,
        includeNotice: true,
        includeAccounting: true,
      });
      recordEvent(true, 'paid', order.order_code);
      return {
        replay: false,
        verdictSuccess: true,
        outcome: 'paid',
        orderCode: order.order_code,
        triggers,
      };
    });

    if (txResult.replay) {
      emitJsonLog(logger, 'info', 'webhook_replay', {
        sepay_tx_id: sepayTxId,
        order_code: txResult.orderCode || '-',
        outcome: txResult.outcome,
        verdict_success: txResult.verdictSuccess,
      });
      return {
        httpStatus: 200,
        body: { success: Boolean(txResult.verdictSuccess) },
        triggers: [],
      };
    }

    await scheduleNextAlarm();

    emitJsonLog(logger, 'info', 'webhook_processed', {
      sepay_tx_id: sepayTxId,
      order_code: txResult.orderCode || '-',
      amount: transferAmount,
      account_last4: accountLast4,
      outcome: txResult.outcome,
      verdict_success: txResult.verdictSuccess,
    });

    return {
      httpStatus: 200,
      body: { success: Boolean(txResult.verdictSuccess) },
      triggers: txResult.triggers,
    };
  }

  async function claimNextOutboxJob(params = {}) {
    const nowMs = now();
    const nowIso = new Date(nowMs).toISOString();
    const requestedJobId = sanitizeOptionalBotGhostField(params?.jobId ?? params?.job_id);

    const claimedRow = runTransactionSync(storage, () => {
      let candidates = [];
      if (requestedJobId) {
        const row = dbSql
          .exec(
            "SELECT * FROM sepay_discord_outbox WHERE job_id = ? AND status = 'pending' AND claimable_at_ms <= ?",
            requestedJobId,
            nowMs,
          )
          .toArray()[0];
        if (row && isOutboxJobActionable(row)) {
          candidates = [row];
        }
      } else {
        const rows = dbSql
          .exec(
            `SELECT * FROM sepay_discord_outbox
             WHERE status = 'pending' AND claimable_at_ms <= ?
               AND ${ACTIONABLE_OUTBOX_SQL}
             ORDER BY created_at_ms ASC
             LIMIT 50`,
            nowMs,
          )
          .toArray();
        candidates = rows.filter((r) => isOutboxJobActionable(r));
      }

      if (candidates.length === 0) return null;

      const target = candidates[0];
      const nextAttempts = Number(target.attempts || 0) + 1;
      dbSql.exec(
        `UPDATE sepay_discord_outbox
         SET status = 'claimed', attempts = ?, updated_at = ?, updated_at_ms = ?
         WHERE job_id = ? AND status = 'pending'`,
        nextAttempts,
        nowIso,
        nowMs,
        target.job_id,
      );

      return dbSql
        .exec('SELECT * FROM sepay_discord_outbox WHERE job_id = ?', target.job_id)
        .toArray()[0] || null;
    });

    if (claimedRow) {
      await scheduleNextAlarm();
      return {
        ok: true,
        httpStatus: 200,
        body: formatClaimedJobResponse(claimedRow),
      };
    }

    return {
      ok: true,
      httpStatus: 200,
      body: emptyClaimResponse(),
    };
  }

  async function ackOutboxJob(jobId, { ok = true, error = null, accountingOnlyRetry = false } = {}) {
    const cleanJobId = sanitizeOptionalBotGhostField(jobId);
    if (!cleanJobId) {
      return {
        ok: false,
        httpStatus: 400,
        body: { ok: false, error: 'INVALID_JOB_ID' },
      };
    }

    const nowMs = now();
    const nowIso = new Date(nowMs).toISOString();

    const result = runTransactionSync(storage, () => {
      const job = dbSql
        .exec('SELECT * FROM sepay_discord_outbox WHERE job_id = ?', cleanJobId)
        .toArray()[0];

      if (!job) {
        return {
          ok: false,
          httpStatus: 404,
          body: { ok: false, error: 'JOB_NOT_FOUND' },
          mutated: false,
        };
      }

      // Immutable 'done' guard: never roll back a completed job on late error acks
      if (job.status === 'done') {
        return {
          ok: true,
          httpStatus: 200,
          body: { ok: true, job_id: cleanJobId, status: 'done' },
          mutated: false,
        };
      }

      const isSuccess = ok === true || String(ok).trim().toLowerCase() === 'true';
      if (isSuccess) {
        dbSql.exec(
          `UPDATE sepay_discord_outbox
           SET status = 'done', last_error = NULL, updated_at = ?, updated_at_ms = ?
           WHERE job_id = ?`,
          nowIso,
          nowMs,
          cleanJobId,
        );
        return {
          ok: true,
          httpStatus: 200,
          body: { ok: true, job_id: cleanJobId, status: 'done' },
          mutated: true,
        };
      }

      if (job.status === 'failed') {
        return {
          ok: true,
          httpStatus: 200,
          body: { ok: true, job_id: cleanJobId, status: 'failed', attempts: Number(job.attempts || 0) },
          mutated: false,
        };
      }

      const isAccountingOnlyRetry = accountingOnlyRetry === true
        || String(accountingOnlyRetry ?? '').trim().toLowerCase() === 'true';

      if (isAccountingOnlyRetry && !job.accounting_payload_json) {
        dbSql.exec(
          `UPDATE sepay_discord_outbox
           SET edit_payload_json = NULL, channel_notice_payload_json = NULL, status = 'done',
               last_error = NULL, updated_at = ?, updated_at_ms = ?
           WHERE job_id = ?`,
          nowIso,
          nowMs,
          cleanJobId,
        );
        return {
          ok: true,
          httpStatus: 200,
          body: { ok: true, job_id: cleanJobId, status: 'done' },
          mutated: true,
        };
      }

      const attempts = Math.max(1, Number(job.attempts || 1));
      const safeErr = String(error || 'DELIVERY_FAILED').slice(0, 300);

      if (attempts >= OUTBOX_MAX_ATTEMPTS) {
        if (isAccountingOnlyRetry) {
          dbSql.exec(
            `UPDATE sepay_discord_outbox
             SET edit_payload_json = NULL, channel_notice_payload_json = NULL,
                 status = 'failed', last_error = ?, updated_at = ?, updated_at_ms = ?
             WHERE job_id = ? AND status IN ('claimed', 'pending')`,
            safeErr,
            nowIso,
            nowMs,
            cleanJobId,
          );
        } else {
          dbSql.exec(
            `UPDATE sepay_discord_outbox
             SET status = 'failed', last_error = ?, updated_at = ?, updated_at_ms = ?
             WHERE job_id = ? AND status IN ('claimed', 'pending')`,
            safeErr,
            nowIso,
            nowMs,
            cleanJobId,
          );
        }
        return {
          ok: true,
          httpStatus: 200,
          body: { ok: true, job_id: cleanJobId, status: 'failed', attempts },
          mutated: true,
        };
      }

      const backoffSec = Math.min(300, 15 * (2 ** Math.max(0, attempts - 1)));
      const nextRetryMs = nowMs + backoffSec * 1000;
      const nextRetryIso = new Date(nextRetryMs).toISOString();

      if (isAccountingOnlyRetry) {
        dbSql.exec(
          `UPDATE sepay_discord_outbox
           SET edit_payload_json = NULL, channel_notice_payload_json = NULL,
               status = 'pending', last_error = ?, claimable_at_ms = ?,
               next_retry_at = ?, next_retry_at_ms = ?, updated_at = ?, updated_at_ms = ?
           WHERE job_id = ? AND status IN ('claimed', 'pending')`,
          safeErr,
          nextRetryMs,
          nextRetryIso,
          nextRetryMs,
          nowIso,
          nowMs,
          cleanJobId,
        );
      } else {
        dbSql.exec(
          `UPDATE sepay_discord_outbox
           SET status = 'pending', last_error = ?, claimable_at_ms = ?,
               next_retry_at = ?, next_retry_at_ms = ?, updated_at = ?, updated_at_ms = ?
           WHERE job_id = ? AND status IN ('claimed', 'pending')`,
          safeErr,
          nextRetryMs,
          nextRetryIso,
          nextRetryMs,
          nowIso,
          nowMs,
          cleanJobId,
        );
      }

      return {
        ok: true,
        httpStatus: 200,
        body: { ok: true, job_id: cleanJobId, status: 'pending', attempts, next_retry_at: nextRetryIso },
        mutated: true,
      };
    });

    if (result.mutated) {
      await scheduleNextAlarm();
    }

    return {
      ok: result.ok,
      httpStatus: result.httpStatus,
      body: result.body,
    };
  }

  async function handleAlarm() {
    const cfg = getConfig();
    const nowMs = now();
    const nowIso = new Date(nowMs).toISOString();
    const staleCutoffMs = nowMs - STALE_CLAIM_MS;
    const auditCutoffMs = nowMs - cfg.auditRetentionDays * MS_PER_DAY;
    const accountingChannelId = cfg.accountingChannelId || DEFAULT_ACCOUNTING_CHANNEL_ID;

    const alarmResult = runTransactionSync(storage, () => {
      let expiredCount = 0;
      let retriedCount = 0;
      let failedCount = 0;
      const triggers = [];
      const newlyCreatedJobIds = new Set();

      // 1. Expire overdue pending orders
      const overdueRows = dbSql
        .exec(
          `SELECT * FROM sepay_qr_orders
           WHERE status = 'pending' AND expires_at_ms <= ?
           ORDER BY expires_at_ms ASC
           LIMIT 100`,
          nowMs,
        )
        .toArray();

      for (const row of overdueRows) {
        dbSql.exec(
          `UPDATE sepay_qr_orders
           SET status = 'expired', updated_at = ?, updated_at_ms = ?
           WHERE order_code = ? AND status = 'pending' AND expires_at_ms <= ?`,
          nowIso,
          nowMs,
          row.order_code,
          nowMs,
        );
        expiredCount += 1;

        const expiredOrder = hydrateOrderRow({ ...row, status: 'expired', updated_at: nowIso, updated_at_ms: nowMs });
        // Skip inserting non-actionable outbox row for unbound orders (no Discord message to edit);
        // if bindOrderMessage arrives later, Step 2 detects status === 'expired' and creates editbind_expired_...
        if (!expiredOrder.message_id) continue;
        // Preserve mismatch warning card if customer already transferred a mismatched amount
        // (QR image was already removed during amount_mismatch; overwriting with expired would hide the received transfer).
        if (expiredOrder.metadata?.last_amount_mismatch) continue;

        const jobId = `expired_${expiredOrder.order_code}`;
        const editPayload = buildEditedOrderMessagePayload(expiredOrder, { event_type: 'expired' });
        const inserted = insertOutboxRowSync({
          jobId,
          order: expiredOrder,
          eventType: 'expired',
          channelId: expiredOrder.channel_id,
          messageId: expiredOrder.message_id,
          accountingChannelId,
          editPayload,
          channelNoticePayload: buildChannelNoticePayload(expiredOrder, { event_type: 'expired' }),
          accountingPayload: buildAccountingLogPayload(expiredOrder, { event_type: 'expired' }),
          nowMs,
          nowIso,
        });

        if (inserted) {
          newlyCreatedJobIds.add(jobId);
          triggers.push({
            job_id: jobId,
            order_code: expiredOrder.order_code,
            event_type: 'expired',
          });
        }
      }

      // 2. Reclaim stale claimed outbox jobs (> 90s)
      const staleClaimedRows = dbSql
        .exec(
          `SELECT * FROM sepay_discord_outbox
           WHERE status = 'claimed' AND updated_at_ms <= ?
           ORDER BY updated_at_ms ASC
           LIMIT 50`,
          staleCutoffMs,
        )
        .toArray();

      for (const job of staleClaimedRows) {
        const attempts = Number(job.attempts || 0);
        if (attempts >= OUTBOX_MAX_ATTEMPTS) {
          dbSql.exec(
            `UPDATE sepay_discord_outbox
             SET status = 'failed', last_error = 'MAX_ATTEMPTS_EXCEEDED_STALE_CLAIM', updated_at = ?, updated_at_ms = ?
             WHERE job_id = ? AND status = 'claimed'`,
            nowIso,
            nowMs,
            job.job_id,
          );
          failedCount += 1;
        } else {
          dbSql.exec(
            `UPDATE sepay_discord_outbox
             SET status = 'pending', last_error = 'STALE_CLAIM_RECLAIMED',
                 claimable_at_ms = ?, next_retry_at = ?, next_retry_at_ms = ?,
                 updated_at = ?, updated_at_ms = ?
             WHERE job_id = ? AND status = 'claimed'`,
            nowMs,
            nowIso,
            nowMs,
            nowIso,
            nowMs,
            job.job_id,
          );
        }
      }

      // 3. Re-trigger due pending actionable outbox jobs (with cooldown bump to prevent 1s alarm storms)
      const duePendingRows = dbSql
        .exec(
          `SELECT * FROM sepay_discord_outbox
           WHERE status = 'pending' AND next_retry_at_ms <= ?
             AND ${ACTIONABLE_OUTBOX_SQL}
           ORDER BY created_at_ms ASC
           LIMIT 50`,
          nowMs,
        )
        .toArray();

      for (const job of duePendingRows) {
        if (newlyCreatedJobIds.has(job.job_id)) continue;
        if (!isOutboxJobActionable(job)) continue;

        const attempts = Math.max(0, Number(job.attempts || 0));
        const triggerAttempts = Math.max(0, Number(job.trigger_attempts || 0));

        if (triggerAttempts >= OUTBOX_MAX_TRIGGER_ATTEMPTS) {
          dbSql.exec(
            `UPDATE sepay_discord_outbox
             SET status = 'failed', last_error = 'MAX_TRIGGER_RETRIES_EXCEEDED',
                 updated_at = ?, updated_at_ms = ?
             WHERE job_id = ? AND status = 'pending'`,
            nowIso,
            nowMs,
            job.job_id,
          );
          failedCount += 1;
          continue;
        }

        const nextTriggerAttempts = triggerAttempts + 1;
        const effectiveAttempts = Math.max(attempts, nextTriggerAttempts);
        const cooldownMs = Math.min(300_000, 15_000 * (2 ** Math.min(5, Math.max(0, effectiveAttempts - 1))));
        const nextAlarmRetryMs = nowMs + cooldownMs;
        const nextAlarmRetryIso = new Date(nextAlarmRetryMs).toISOString();
        const nextClaimableMs = Math.min(Number(job.claimable_at_ms || nowMs), nowMs);

        dbSql.exec(
          `UPDATE sepay_discord_outbox
           SET trigger_attempts = ?, claimable_at_ms = ?, next_retry_at = ?, next_retry_at_ms = ?,
               updated_at = ?, updated_at_ms = ?
           WHERE job_id = ? AND status = 'pending'`,
          nextTriggerAttempts,
          nextClaimableMs,
          nextAlarmRetryIso,
          nextAlarmRetryMs,
          nowIso,
          nowMs,
          job.job_id,
        );

        retriedCount += 1;
        triggers.push({
          job_id: job.job_id,
          order_code: job.order_code,
          event_type: job.event_type,
        });
      }

      // 4. Audit retention cleanup (Decree 13/2023/NĐ-CP — default 180 days)
      const purgeCountRow = dbSql
        .exec('SELECT COUNT(*) AS cnt FROM sepay_webhook_events WHERE created_at_ms < ?', auditCutoffMs)
        .toArray()[0];
      const purgedAuditCount = Number(purgeCountRow?.cnt || 0);
      if (purgedAuditCount > 0) {
        dbSql.exec('DELETE FROM sepay_webhook_events WHERE created_at_ms < ?', auditCutoffMs);
      }

      return {
        expiredCount,
        retriedCount,
        failedCount,
        purgedAuditCount,
        triggers,
      };
    });

    const nextAlarmMs = await scheduleNextAlarm();

    if (
      alarmResult.expiredCount > 0 ||
      alarmResult.retriedCount > 0 ||
      alarmResult.purgedAuditCount > 0 ||
      alarmResult.failedCount > 0
    ) {
      emitJsonLog(logger, alarmResult.failedCount > 0 ? 'warn' : 'info', 'alarm_processed', {
        expired_count: alarmResult.expiredCount,
        retried_count: alarmResult.retriedCount,
        failed_count: alarmResult.failedCount,
        purged_audit_count: alarmResult.purgedAuditCount,
        trigger_count: alarmResult.triggers.length,
        next_alarm_ms: nextAlarmMs,
      });
    }

    return {
      ...alarmResult,
      nextAlarmMs,
    };
  }

  function getHealthStats() {
    const cfg = getConfig();
    const pendingOrdersRow = dbSql
      .exec("SELECT COUNT(*) AS cnt FROM sepay_qr_orders WHERE status = 'pending'")
      .toArray()[0];
    const pendingOutboxRow = dbSql
      .exec("SELECT COUNT(*) AS cnt FROM sepay_discord_outbox WHERE status = 'pending'")
      .toArray()[0];

    return {
      pendingOrders: Number(pendingOrdersRow?.cnt || 0),
      pendingOutbox: Number(pendingOutboxRow?.cnt || 0),
      mode: cfg.mode,
    };
  }

  return {
    initSchema,
    createOrder,
    bindOrderMessage,
    getOrderPublicStatus,
    processWebhook,
    claimNextOutboxJob,
    ackOutboxJob,
    handleAlarm,
    scheduleNextAlarm,
    getHealthStats,
    dispatchBotGhostTrigger: (jobMeta) => dispatchBotGhostTrigger(jobMeta, {
      config: getConfig(),
      fetchImpl,
      logger,
    }),
  };
}
