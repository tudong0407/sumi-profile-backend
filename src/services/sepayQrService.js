/**
 * src/services/sepayQrService.js
 *
 * Core business service for SuMi Family SePay Auto-QR payments:
 *  - Shorthand Vietnamese VND amount parser (`10k`, `500k`, `1.5m`, `1m5`, `1tr2`, `50.000`, ...)
 *  - Unique `SDCK` + 16-digit payment code generator with DB 23505 collision retry
 *  - VietQR URL builder (`https://vietqr.app/img`)
 *  - Vietnam timezone (`Asia/Ho_Chi_Minh`, UTC+7) transaction timestamp parser
 *  - Fail-closed HMAC-SHA256 & ApiKey SePay webhook authenticator using exact raw bytes
 *  - Atomic webhook reconciliation, replay idempotency, race-safe message binding,
 *    expiry sweeper, and transactional Discord outbox queue.
 *
 * Security & Privacy:
 *  - NEVER logs `content`, `description`, sender names, full bank account numbers,
 *    `X-SePay-Signature`, `Authorization`, or secrets/tokens.
 *  - NEVER regex-parses bank transfer memos (`content`) to guess an order code.
 */

import crypto from 'node:crypto';
import {
  supabase,
  getDbControlState,
  resolveNodeRole,
  getSupabaseHealthMeta,
} from '../config/supabase.js';
import { isUnresolvedBotGhostVar } from './profileService.js';
import {
  maskAccountLast4,
  formatVnd,
  buildPendingQrMessagePayload,
  buildEditedOrderMessagePayload,
  buildChannelNoticePayload,
  buildAccountingLogPayload,
} from './sepayQrDiscordPayloads.js';

export const DEFAULT_ACCOUNTING_CHANNEL_ID = '1528273401938972744';
export const DEFAULT_QR_TTL_MINUTES = 30;
export const SEPAY_MIN_VND = 1000;
export const SEPAY_MAX_VND = 499999999;

const DEFAULT_BANK_CODE = 'MBBank';
const DEFAULT_ACCOUNT_NAME = 'Lê Văn Kiệt';
const DEFAULT_GUILD_ID = '1026096141273661450';
const ORDER_CODE_PATTERN = /^SDCK[0-9]{16}$/;
const ORDER_CODE_MAX_RETRIES = 5;
const HMAC_MAX_SKEW_SECONDS = 300;
const OUTBOX_MAX_ATTEMPTS = 8;
const OUTBOX_STALE_CLAIM_MS = 2 * 60 * 1000;
const BOTGHOST_TRIGGER_TIMEOUT_MS = 3500;
const REPLAY_POLL_MAX_ATTEMPTS = 6;
const REPLAY_POLL_BASE_DELAY_MS = 100;
const STALE_PROCESSING_RECLAIM_MS = 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

let testDepsOverride = null;
let sweepIntervalTimer = null;
let retryIntervalTimer = null;
let sweepTickInFlight = false;
let retryTickInFlight = false;

export function setSepayServiceDepsForTest(overrideDeps) {
  testDepsOverride = overrideDeps && typeof overrideDeps === 'object' ? overrideDeps : null;
}

function getHeaderCaseInsensitive(headers, targetName) {
  if (!headers || typeof headers !== 'object') return '';
  const lowerTarget = String(targetName || '').toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (String(k).toLowerCase() === lowerTarget) {
      if (Array.isArray(v)) return String(v[0] ?? '').trim();
      return String(v ?? '').trim();
    }
  }
  return '';
}

function timingSafeEqualUtf8(a, b) {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function normalizeAccountId(val) {
  return String(val ?? '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

export async function rollbackProcessingEvent(db, sepayTxId) {
  if (!db || !sepayTxId) return { error: null };
  try {
    return await db
      .from('sepay_webhook_events')
      .delete()
      .eq('sepay_tx_id', sepayTxId)
      .eq('outcome', 'processing');
  } catch (err) {
    return { error: err };
  }
}

function isUniqueViolationError(err) {
  if (!err) return false;
  if (String(err.code || '') === '23505') return true;
  const msg = String(err.message || '').toLowerCase();
  return msg.includes('23505') || msg.includes('duplicate key');
}

function safeLogInfo(logger, message) {
  try {
    logger?.log?.(message);
  } catch {
    // Non-fatal logger guard
  }
}

function safeLogWarn(logger, message) {
  try {
    logger?.warn?.(message);
  } catch {
    // Non-fatal logger guard
  }
}

function safeLogError(logger, message) {
  try {
    logger?.error?.(message);
  } catch {
    // Non-fatal logger guard
  }
}

function resolveDeps(deps = {}) {
  const override = testDepsOverride || {};
  const explicitControlOverride = Boolean(deps?.getControlState || override.getControlState);
  return {
    db: deps?.db ?? deps?.supabase ?? override.db ?? override.supabase ?? supabase,
    config: deps?.config ?? override.config ?? getSepayConfig(),
    fetchImpl: deps?.fetchImpl ?? override.fetchImpl ?? globalThis.fetch,
    now: typeof deps?.now === 'function'
      ? deps.now
      : (typeof override.now === 'function' ? override.now : () => Date.now()),
    generateOrderCodeFn: typeof deps?.generateOrderCode === 'function'
      ? deps.generateOrderCode
      : (typeof override.generateOrderCode === 'function' ? override.generateOrderCode : generateOrderCode),
    getControlState: typeof deps?.getControlState === 'function'
      ? deps.getControlState
      : (typeof override.getControlState === 'function' ? override.getControlState : getDbControlState),
    getNodeRole: typeof deps?.getNodeRole === 'function'
      ? deps.getNodeRole
      : (typeof override.getNodeRole === 'function' ? override.getNodeRole : resolveNodeRole),
    logger: deps?.logger ?? override.logger ?? console,
    triggerBotGhost: typeof deps?.triggerBotGhost === 'function'
      ? deps.triggerBotGhost
      : (typeof override.triggerBotGhost === 'function' ? override.triggerBotGhost : null),
    enforceActiveWriter: deps?.enforceActiveWriter ?? override.enforceActiveWriter ?? undefined,
    hasExplicitControlOverride: explicitControlOverride,
    replayPollMaxAttempts: Number.isInteger(deps?.replayPollMaxAttempts) && deps.replayPollMaxAttempts >= 1
      ? deps.replayPollMaxAttempts
      : (Number.isInteger(override.replayPollMaxAttempts) && override.replayPollMaxAttempts >= 1
        ? override.replayPollMaxAttempts
        : REPLAY_POLL_MAX_ATTEMPTS),
    replayPollDelayMs: Number.isFinite(deps?.replayPollDelayMs) && deps.replayPollDelayMs >= 0
      ? deps.replayPollDelayMs
      : (Number.isFinite(override.replayPollDelayMs) && override.replayPollDelayMs >= 0
        ? override.replayPollDelayMs
        : REPLAY_POLL_BASE_DELAY_MS),
    staleProcessingReclaimMs: Number.isFinite(deps?.staleProcessingReclaimMs) && deps.staleProcessingReclaimMs >= 0
      ? deps.staleProcessingReclaimMs
      : (Number.isFinite(override.staleProcessingReclaimMs) && override.staleProcessingReclaimMs >= 0
        ? override.staleProcessingReclaimMs
        : STALE_PROCESSING_RECLAIM_MS),
  };
}

function isOutboxJobActionable(job) {
  if (!job) return false;
  return Boolean(
    (job.edit_payload && job.message_id) ||
    job.channel_notice_payload ||
    job.accounting_payload,
  );
}

function shouldSkipForNonActiveWriter(resolved) {
  if (resolved.enforceActiveWriter === false) return false;
  const shouldCheck = resolved.enforceActiveWriter === true
    || resolved.hasExplicitControlOverride
    || Boolean(getSupabaseHealthMeta()?.stateUpdatedAt);
  if (!shouldCheck) return false;

  const nodeRole = String(resolved.getNodeRole?.() || '').trim().toLowerCase();
  const state = resolved.getControlState?.();
  const activeWriter = String(state?.activeWriter || '').trim().toLowerCase();
  if (!nodeRole || !activeWriter) return false;
  // Only skip non-matching nodes when a specific local node ('legacy' | 'tuf') owns writes;
  // in Cloud 'supa' failover mode, allow execution and rely on atomic SQL conditional updates.
  if (!['legacy', 'tuf'].includes(activeWriter)) return false;
  return nodeRole !== activeWriter;
}

/**
 * Read SePay configuration from environment variables.
 * Never embeds hardcoded account numbers or secrets.
 */
export function getSepayConfig(env = process.env) {
  const rawMode = String(env?.SEPAY_WEBHOOK_AUTH_MODE || '').trim().toLowerCase();
  const webhookAuthMode = rawMode === 'apikey' ? 'apikey' : 'hmac';
  const parsedTtl = Number(env?.SEPAY_QR_TTL_MINUTES);
  const ttlMinutes = Number.isInteger(parsedTtl) && parsedTtl >= 1 && parsedTtl <= 1440
    ? parsedTtl
    : DEFAULT_QR_TTL_MINUTES;

  return {
    bankCode: String(env?.SEPAY_BANK_CODE || '').trim() || DEFAULT_BANK_CODE,
    accountNumber: String(env?.SEPAY_ACCOUNT_NUMBER || '').trim(),
    accountName: String(env?.SEPAY_ACCOUNT_NAME || '').trim() || DEFAULT_ACCOUNT_NAME,
    webhookSecret: String(env?.SEPAY_WEBHOOK_SECRET || '').trim(),
    webhookApiKey: String(env?.SEPAY_WEBHOOK_API_KEY || '').trim(),
    webhookAuthMode,
    accountingChannelId: String(env?.SEPAY_ACCOUNTING_CHANNEL_ID || '').trim() || DEFAULT_ACCOUNTING_CHANNEL_ID,
    ttlMinutes,
    botghostWebhookUrl: String(env?.SEPAY_BOTGHOST_WEBHOOK_URL || '').trim(),
    botghostWebhookKey: String(env?.SEPAY_BOTGHOST_WEBHOOK_KEY || '').trim(),
    mode: String(env?.SEPAY_MODE || 'sandbox').trim().toLowerCase() || 'sandbox',
  };
}

/**
 * Normalize optional BotGhost input fields.
 * Treats empty strings, `"null"`, `"undefined"`, and unresolved `{...}` placeholders as `null`.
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

function sanitizeChannelId(val, { requireDigits = false } = {}) {
  const clean = sanitizeOptionalBotGhostField(val);
  if (!clean) return null;
  const mentionMatch = clean.match(/^<#(\d{17,20})>$/);
  const extracted = mentionMatch ? mentionMatch[1] : clean;
  if (requireDigits && !/^\d+$/.test(extracted)) return null;
  return extracted;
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
 * `SDCK` + 16 numeric digits (`^SDCK[0-9]{16}$`).
 */
export function generateOrderCode(nowDate = new Date()) {
  const baseMs = nowDate instanceof Date && !Number.isNaN(nowDate.getTime())
    ? nowDate.getTime()
    : Date.now();
  const vn = new Date(baseMs + VN_OFFSET_MS);
  const yy = String(vn.getUTCFullYear()).slice(-2);
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const randA = String(crypto.randomInt(0, 100000)).padStart(5, '0');
  const randB = String(crypto.randomInt(0, 100000)).padStart(5, '0');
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
 * Parse SePay's naive `YYYY-MM-DD HH:mm:ss` timestamp explicitly as Vietnam time (`+07:00`).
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

    // Validate real calendar date (rejects e.g. 2026-02-31)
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

  // ISO string with explicit timezone designator (`Z` or `+HH:MM` / `-HH:MM`)
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  return null;
}

/**
 * Authenticate inbound SePay webhook using fail-closed HMAC-SHA256 (default) or ApiKey mode.
 * MUST receive exact raw body bytes (`Buffer` or exact un-parsed raw string).
 */
export function verifySePayWebhookAuth({ headers, rawBody, config, nowMs = Date.now() } = {}) {
  const cfg = config && typeof config === 'object' ? config : getSepayConfig();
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
    if (!providedKey || !timingSafeEqualUtf8(providedKey, expectedKey)) {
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

  const sigMatch = sigRaw.match(/^sha256=([0-9a-fA-F]{64})$/);
  if (!sigMatch) {
    return { ok: false, error: 'INVALID_SIGNATURE_HEADER', mode: 'hmac' };
  }

  let rawBuf = null;
  if (Buffer.isBuffer(rawBody)) {
    rawBuf = rawBody;
  } else if (typeof rawBody === 'string') {
    rawBuf = Buffer.from(rawBody, 'utf8');
  } else {
    return { ok: false, error: 'MISSING_RAW_BODY', mode: 'hmac' };
  }

  const expectedDigest = crypto
    .createHmac('sha256', secret)
    .update(`${tsRaw}.`)
    .update(rawBuf)
    .digest();
  const providedDigest = Buffer.from(sigMatch[1].toLowerCase(), 'hex');

  if (expectedDigest.length !== providedDigest.length || !crypto.timingSafeEqual(expectedDigest, providedDigest)) {
    return { ok: false, error: 'INVALID_HMAC_SIGNATURE', mode: 'hmac' };
  }

  return { ok: true, mode: 'hmac', timestamp: tsSec };
}

async function dispatchBotGhostTrigger(jobMeta, resolved) {
  if (typeof resolved.triggerBotGhost === 'function') {
    try {
      await resolved.triggerBotGhost(jobMeta);
    } catch (err) {
      safeLogWarn(
        resolved.logger,
        `[SePay] BotGhost trigger callback failed job_id=${jobMeta?.job_id || '-'} err=${err?.message || 'UNKNOWN'}`,
      );
    }
    return;
  }

  const url = String(resolved.config?.botghostWebhookUrl || '').trim();
  if (!url || typeof resolved.fetchImpl !== 'function') return;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('BOTGHOST_WEBHOOK_TIMEOUT')), BOTGHOST_TRIGGER_TIMEOUT_MS);
  timer.unref?.();

  try {
    const headers = { 'Content-Type': 'application/json' };
    const webhookKey = String(resolved.config?.botghostWebhookKey || '').trim();
    if (webhookKey) {
      headers.Authorization = webhookKey;
    }
    const resp = await resolved.fetchImpl(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        variables: [
          { name: 'job_id', variable: '{event_job_id}', value: String(jobMeta.job_id ?? '') },
          { name: 'order_code', variable: '{event_order_code}', value: String(jobMeta.order_code ?? '') },
          { name: 'event_type', variable: '{event_type}', value: String(jobMeta.event_type ?? '') },
        ],
      }),
      signal: controller.signal,
    });
    await resp?.body?.cancel?.().catch(() => {});
    if (!resp?.ok) {
      safeLogWarn(
        resolved.logger,
        `[SePay] BotGhost webhook returned HTTP_${resp?.status || 0} job_id=${jobMeta.job_id} order_code=${jobMeta.order_code}`,
      );
    }
  } catch (err) {
    safeLogWarn(
      resolved.logger,
      `[SePay] BotGhost webhook trigger failed job_id=${jobMeta.job_id} order_code=${jobMeta.order_code} err=${err?.message || 'NETWORK_ERROR'}`,
    );
  } finally {
    clearTimeout(timer);
  }
}

function fireBotGhostTriggerNonBlocking(jobMeta, resolved) {
  void dispatchBotGhostTrigger(jobMeta, resolved).catch(() => {});
}

/**
 * Create a new 30-minute SePay Auto-QR order with DB unique retry on 23505.
 */
export async function createSePayQrOrder(input = {}, deps = {}) {
  const resolved = resolveDeps(deps);
  const cfg = resolved.config || getSepayConfig();
  const nowMs = resolved.now();

  const amountRaw = input.so_tien ?? input.amount ?? input.amount_input;
  const parsedAmount = parseVndAmountInput(amountRaw);
  if (!parsedAmount.ok) {
    return {
      ok: false,
      success: false,
      error: parsedAmount.error,
      message: parsedAmount.message,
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
      success: false,
      error: 'SEPAY_ACCOUNT_NOT_CONFIGURED',
      message: 'Hệ thống chưa cấu hình số tài khoản nhận tiền SePay.',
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
      success: false,
      error: 'MISSING_CHANNEL_ID',
      message: 'Không xác định được kênh gửi mã QR.',
    };
  }

  if (!resolved.db) {
    return {
      ok: false,
      success: false,
      error: 'DB_UNAVAILABLE',
      message: 'Cơ sở dữ liệu tạm thời không khả dụng. Vui lòng thử lại sau.',
    };
  }

  const guildId = sanitizeOptionalBotGhostField(input.guild_id ?? input.guildId) || DEFAULT_GUILD_ID;
  const staffId = sanitizeOptionalBotGhostField(input.staff_id ?? input.staffId ?? input.user_id ?? input.userId) || '0';
  const staffName = sanitizeOptionalBotGhostField(input.staff_name ?? input.staffName);
  const rawNote = sanitizeOptionalBotGhostField(input.ghi_chu ?? input.note);
  const note = rawNote ? rawNote.slice(0, 200) : null;

  const createdAtIso = new Date(nowMs).toISOString();
  const expiresAtMs = nowMs + ttlMinutes * 60 * 1000;
  const expiresAtIso = new Date(expiresAtMs).toISOString();
  const expiresAtUnix = Math.floor(expiresAtMs / 1000);

  let insertedOrder = null;
  let lastDbError = null;

  for (let attempt = 1; attempt <= ORDER_CODE_MAX_RETRIES; attempt += 1) {
    const orderCode = String(resolved.generateOrderCodeFn(new Date(nowMs)) || '').trim().toUpperCase();
    if (!ORDER_CODE_PATTERN.test(orderCode)) {
      lastDbError = new Error('INVALID_GENERATED_ORDER_CODE');
      continue;
    }

    const qrUrl = buildVietQrUrl({
      bankCode,
      accountNumber,
      amount: parsedAmount.amount,
      orderCode,
      template: 'qronly',
    });

    const row = {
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
      paid_at: null,
      paid_amount: null,
      sepay_tx_id: null,
      reference_code: null,
      metadata: {
        origin_channel_id: originChannelId || targetChannelId,
        ttl_minutes: ttlMinutes,
      },
      created_at: createdAtIso,
      updated_at: createdAtIso,
    };

    const { data, error } = await resolved.db
      .from('sepay_qr_orders')
      .insert(row)
      .select()
      .single();

    if (!error && data) {
      insertedOrder = data;
      break;
    }

    if (isUniqueViolationError(error)) {
      lastDbError = error;
      continue;
    }

    lastDbError = error;
    break;
  }

  if (!insertedOrder) {
    safeLogError(
      resolved.logger,
      `[SePay] Failed to create QR order err=${lastDbError?.code || lastDbError?.message || 'UNKNOWN'}`,
    );
    return {
      ok: false,
      success: false,
      error: isUniqueViolationError(lastDbError) ? 'ORDER_CODE_COLLISION' : 'DB_INSERT_FAILED',
      message: 'Không thể tạo đơn thanh toán lúc này. Vui lòng thử lại.',
    };
  }

  const discordPayload = buildPendingQrMessagePayload(insertedOrder);
  const accountLast4 = maskAccountLast4(accountNumber);
  const amountFormatted = formatVnd(parsedAmount.amount);

  safeLogInfo(
    resolved.logger,
    `[SePay] Created QR order order_code=${insertedOrder.order_code} amount=${parsedAmount.amount} account=${accountLast4}`,
  );

  return {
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
  };
}

/**
 * Bind Discord `(channel_id, message_id)` onto an existing QR order.
 * Race-safe: if a payment / mismatch / late / expiry event ALREADY occurred before bind,
 * backfills `message_id` onto pending outbox jobs or creates an edit-only outbox job so
 * the original QR card is still edited to remove the QR image.
 */
export async function bindSePayOrderMessage(orderCode, params = {}, deps = {}) {
  const resolved = resolveDeps(deps);
  const code = String(orderCode || '').trim().toUpperCase();
  const cleanChannelId = sanitizeChannelId(params.channelId ?? params.channel_id);
  const cleanMessageId = sanitizeOptionalBotGhostField(params.messageId ?? params.message_id);

  if (!code || !cleanMessageId) {
    return { ok: false, error: 'INVALID_PARAMS' };
  }
  if (!resolved.db) {
    return { ok: false, error: 'DB_UNAVAILABLE' };
  }

  const nowIso = new Date(resolved.now()).toISOString();
  const { data: existingOrder, error: findErr } = await resolved.db
    .from('sepay_qr_orders')
    .select('*')
    .eq('order_code', code)
    .maybeSingle();

  if (findErr || !existingOrder) {
    return { ok: false, error: 'ORDER_NOT_FOUND' };
  }

  const effectiveChannelId = cleanChannelId || existingOrder.channel_id;
  const { data: updatedOrder, error: updErr } = await resolved.db
    .from('sepay_qr_orders')
    .update({
      channel_id: effectiveChannelId,
      message_id: cleanMessageId,
      updated_at: nowIso,
    })
    .eq('order_code', code)
    .select()
    .single();

  if (updErr || !updatedOrder) {
    return { ok: false, error: 'DB_UPDATE_FAILED' };
  }

  // Check existing outbox jobs for webhook-before-bind race
  const { data: outboxJobs } = await resolved.db
    .from('sepay_discord_outbox')
    .select('*')
    .eq('order_code', code)
    .order('created_at', { ascending: false })
    .limit(10);

  const jobs = Array.isArray(outboxJobs) ? outboxJobs : [];
  let backfilledCount = 0;
  let triggeredEdit = false;

  // 1. Backfill any pending outbox jobs that still have message_id === null
  const pendingWithoutMsg = jobs.filter((j) => j.status === 'pending' && !j.message_id);
  for (const job of pendingWithoutMsg) {
    const { data: patched } = await resolved.db
      .from('sepay_discord_outbox')
      .update({
        channel_id: effectiveChannelId,
        message_id: cleanMessageId,
        next_retry_at: nowIso,
        updated_at: nowIso,
      })
      .eq('job_id', job.job_id)
      .eq('status', 'pending')
      .select();

    if (patched && patched.length > 0) {
      backfilledCount += 1;
      const coversCurrentCardEdit = Boolean(job.edit_payload)
        && (updatedOrder.status === 'pending' || job.event_type === updatedOrder.status);
      if (coversCurrentCardEdit) {
        triggeredEdit = true;
      }
      await dispatchBotGhostTrigger(
        { job_id: job.job_id, order_code: code, event_type: job.event_type },
        resolved,
      );
    }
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
        // Only reuse a prior unedited edit_payload if it matches the order's current editEventType
        const matchingUneditedJob = jobs.find(
          (j) => !j.message_id && j.edit_payload && j.event_type === editEventType,
        );
        const editPayload = matchingUneditedJob?.edit_payload || buildEditedOrderMessagePayload(updatedOrder, {
          event_type: editEventType,
          transfer_amount: updatedOrder.paid_amount ?? lastMismatch?.transfer_amount ?? updatedOrder.expected_amount,
          reference_code: updatedOrder.reference_code ?? lastMismatch?.reference_code,
          transaction_date_utc: updatedOrder.paid_at ?? lastMismatch?.transaction_date_utc ?? nowIso,
        });

        const editJobId = `editbind_${editEventType}_${code}_${cleanMessageId}`;
        const accountingChannelId = resolved.config?.accountingChannelId || DEFAULT_ACCOUNTING_CHANNEL_ID;
        const { error: insErr } = await resolved.db
          .from('sepay_discord_outbox')
          .insert({
            job_id: editJobId,
            order_code: code,
            event_type: ['paid', 'amount_mismatch', 'paid_late', 'expired', 'duplicate_payment'].includes(editEventType)
              ? editEventType
              : 'paid',
            channel_id: effectiveChannelId,
            message_id: cleanMessageId,
            accounting_channel_id: accountingChannelId,
            edit_payload: editPayload,
            channel_notice_payload: null,
            accounting_payload: null,
            status: 'pending',
            attempts: 0,
            last_error: null,
            next_retry_at: nowIso,
            created_at: nowIso,
            updated_at: nowIso,
          });

        if (!insErr) {
          backfilledCount += 1;
          triggeredEdit = true;
          await dispatchBotGhostTrigger(
            { job_id: editJobId, order_code: code, event_type: editEventType },
            resolved,
          );
        }
      }
    }
  }

  return {
    ok: true,
    order_code: code,
    channel_id: effectiveChannelId,
    message_id: cleanMessageId,
    status: updatedOrder.status,
    backfilled_outbox_jobs: backfilledCount,
    triggered_edit: triggeredEdit,
  };
}

/**
 * Public non-PII status lookup for an order (status, amount due, expires_at only).
 */
export async function getSePayOrderPublicStatus(orderCode, deps = {}) {
  const resolved = resolveDeps(deps);
  const code = String(orderCode || '').trim().toUpperCase();
  if (!code || !resolved.db) {
    return { ok: false, error: !code ? 'INVALID_ORDER_CODE' : 'DB_UNAVAILABLE' };
  }

  const { data: order, error } = await resolved.db
    .from('sepay_qr_orders')
    .select('order_code,status,expected_amount,expires_at,paid_at')
    .eq('order_code', code)
    .maybeSingle();

  if (error || !order) {
    return { ok: false, error: 'ORDER_NOT_FOUND' };
  }

  const expectedAmount = Number(order.expected_amount || 0);
  const expiresMs = Date.parse(order.expires_at);
  return {
    ok: true,
    order_code: order.order_code,
    status: order.status,
    expected_amount: expectedAmount,
    amount_due: order.status === 'paid' ? 0 : expectedAmount,
    amount_formatted: formatVnd(expectedAmount),
    expires_at: order.expires_at,
    expires_at_unix: Number.isFinite(expiresMs) ? Math.floor(expiresMs / 1000) : null,
    paid_at: order.paid_at || null,
  };
}

async function enqueueOutboxJob(
  { jobId, order, eventType, editPayload, channelNoticePayload, accountingPayload, nowIso },
  resolved,
) {
  const accountingChannelId = resolved.config?.accountingChannelId || DEFAULT_ACCOUNTING_CHANNEL_ID;
  const { error } = await resolved.db.from('sepay_discord_outbox').insert({
    job_id: jobId,
    order_code: order.order_code,
    event_type: eventType,
    channel_id: order.channel_id,
    message_id: order.message_id || null,
    accounting_channel_id: accountingChannelId,
    edit_payload: editPayload,
    channel_notice_payload: channelNoticePayload,
    accounting_payload: accountingPayload,
    status: 'pending',
    attempts: 0,
    last_error: null,
    next_retry_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso,
  });

  if (error && !isUniqueViolationError(error)) {
    safeLogError(
      resolved.logger,
      `[SePay] Outbox insert failed job_id=${jobId} order_code=${order.order_code} err=${error.code || error.message || 'UNKNOWN'}`,
    );
    return false;
  }
  return !error;
}

/**
 * Process an inbound SePay webhook with fail-closed auth, dedupe on `sepay_tx_id`,
 * strict code/account matching (never memo regex), UTC+7 deadline check, and atomic paid transition.
 */
export async function processSePayWebhook({ headers, rawBody, body } = {}, deps = {}) {
  const resolved = resolveDeps(deps);
  const cfg = resolved.config || getSepayConfig();
  const nowMs = resolved.now();
  const nowIso = new Date(nowMs).toISOString();

  // 1. Fail-closed auth verification on exact raw bytes
  const auth = verifySePayWebhookAuth({ headers, rawBody, config: cfg, nowMs });
  if (!auth.ok) {
    safeLogWarn(resolved.logger, `[SePay] Webhook auth rejected reason=${auth.error} mode=${auth.mode}`);
    return { httpStatus: 401, body: { success: false } };
  }

  // 2. Parse / validate minimal payload shape
  let payload = body;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    try {
      const str = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody || '');
      payload = JSON.parse(str);
    } catch {
      return { httpStatus: 400, body: { success: false } };
    }
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { httpStatus: 400, body: { success: false } };
  }

  const rawId = payload.id;
  if (rawId === null || rawId === undefined || String(rawId).trim() === '') {
    return { httpStatus: 400, body: { success: false } };
  }
  const sepayTxId = String(rawId).trim();

  if (!resolved.db) {
    return { httpStatus: 500, body: { success: false } };
  }

  // Normalize SePay payload fields safely (never regex-parse content/description)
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
  const txIso = txDateUtc ? txDateUtc.toISOString() : nowIso;

  // 3. Deduplicate on sepay_tx_id FIRST via PK insert
  const { error: eventInsertErr } = await resolved.db
    .from('sepay_webhook_events')
    .insert({
      sepay_tx_id: sepayTxId,
      order_code: normalizedCode,
      gateway,
      account_last4: accountLast4,
      transfer_type: transferType || null,
      transfer_amount: transferAmount,
      reference_code: referenceCode,
      transaction_date_utc: txDateUtc ? txDateUtc.toISOString() : null,
      verdict_success: false,
      outcome: 'processing',
      raw_payload: payload,
      created_at: nowIso,
    });

  if (eventInsertErr) {
    if (isUniqueViolationError(eventInsertErr)) {
      let existing = null;
      let lastSelectErr = null;
      let reclaimedStaleProcessing = false;
      const maxAttempts = resolved.replayPollMaxAttempts;
      const baseDelayMs = resolved.replayPollDelayMs;

      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const { data: row, error: selectErr } = await resolved.db
          .from('sepay_webhook_events')
          .select('verdict_success,outcome,created_at')
          .eq('sepay_tx_id', sepayTxId)
          .maybeSingle();

        lastSelectErr = selectErr || null;
        existing = selectErr ? null : row;

        if (!selectErr && existing && existing.outcome !== 'processing') {
          const verdict = Boolean(existing.verdict_success);
          safeLogInfo(
            resolved.logger,
            `[SePay] Webhook replay sepay_tx_id=${sepayTxId} order_code=${normalizedCode || '-'} outcome=${existing.outcome} verdict_success=${verdict}`,
          );
          return { httpStatus: 200, body: { success: verdict } };
        }

        // If a previous worker crashed and left a stale 'processing' row (>60s), atomically reclaim it
        if (!selectErr && existing && existing.outcome === 'processing') {
          const createdMs = Date.parse(existing.created_at);
          if (Number.isFinite(createdMs) && nowMs - createdMs >= resolved.staleProcessingReclaimMs) {
            const staleCutoffIso = new Date(nowMs - resolved.staleProcessingReclaimMs).toISOString();
            const { data: reclaimedRows, error: reclaimErr } = await resolved.db
              .from('sepay_webhook_events')
              .update({ created_at: nowIso })
              .eq('sepay_tx_id', sepayTxId)
              .eq('outcome', 'processing')
              .lte('created_at', staleCutoffIso)
              .select();
            if (!reclaimErr && reclaimedRows && reclaimedRows.length === 1) {
              reclaimedStaleProcessing = true;
              safeLogWarn(
                resolved.logger,
                `[SePay] Reclaimed stale processing webhook sepay_tx_id=${sepayTxId} order_code=${normalizedCode || '-'}`,
              );
              break;
            }
          }
        }

        if (attempt + 1 < maxAttempts && baseDelayMs > 0) {
          await new Promise((r) => setTimeout(r, baseDelayMs * (attempt + 1)));
        }
      }

      if (!reclaimedStaleProcessing) {
        const reason = lastSelectErr
          ? `SELECT_ERROR:${lastSelectErr.code || lastSelectErr.message || 'DB_ERROR'}`
          : (!existing ? 'EVENT_ROW_MISSING' : 'STILL_PROCESSING');
        safeLogWarn(
          resolved.logger,
          `[SePay] Webhook replay unresolved sepay_tx_id=${sepayTxId} order_code=${normalizedCode || '-'} reason=${reason} -> returning 500 for retry`,
        );
        return { httpStatus: 500, body: { success: false } };
      }
    } else {
      safeLogError(
        resolved.logger,
        `[SePay] Event store failed sepay_tx_id=${sepayTxId} err=${eventInsertErr.code || eventInsertErr.message || 'DB_ERROR'}`,
      );
      return { httpStatus: 500, body: { success: false } };
    }
  }

  const finalizeEvent = async (verdictSuccess, outcome, orderCodeForRow = normalizedCode) => {
    const patch = {
      order_code: orderCodeForRow,
      verdict_success: Boolean(verdictSuccess),
      outcome,
    };

    let finErr = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const { error } = await resolved.db
        .from('sepay_webhook_events')
        .update(patch)
        .eq('sepay_tx_id', sepayTxId);
      if (!error) {
        finErr = null;
        break;
      }
      finErr = error;
    }

    if (finErr) {
      safeLogError(
        resolved.logger,
        `[SePay] Finalize event update failed sepay_tx_id=${sepayTxId} order_code=${orderCodeForRow || '-'} outcome=${outcome} err=${finErr.code || finErr.message || 'DB_ERROR'}`,
      );
      return { httpStatus: 500, body: { success: false } };
    }

    safeLogInfo(
      resolved.logger,
      `[SePay] Webhook handled sepay_tx_id=${sepayTxId} order_code=${orderCodeForRow || '-'} amount=${transferAmount} account=${accountLast4} outcome=${outcome} verdict_success=${Boolean(verdictSuccess)}`,
    );
    return { httpStatus: 200, body: { success: Boolean(verdictSuccess) } };
  };

  // 4a. Outgoing transfer -> never pays an order
  if (transferType !== 'in') {
    return finalizeEvent(false, 'outgoing_transfer', normalizedCode);
  }

  // 4b. Expected receiving account verification (checks main account & alphanumeric VA subAccount)
  const inAccNorm = normalizeAccountId(incomingAccount);
  const inSubNorm = normalizeAccountId(incomingSubAccount);
  const matchesExpectedAccount = (expectedNorm) =>
    Boolean(expectedNorm) && (
      (Boolean(inAccNorm) && inAccNorm === expectedNorm)
      || (Boolean(inSubNorm) && inSubNorm === expectedNorm)
    );
  const expectedCfgAcc = normalizeAccountId(cfg.accountNumber);
  if (expectedCfgAcc && !matchesExpectedAccount(expectedCfgAcc)) {
    return finalizeEvent(false, 'wrong_account', normalizedCode);
  }

  // 4c. Strict code match ONLY (NEVER regex-parse content/description)
  if (!normalizedCode) {
    return finalizeEvent(false, 'unmatched', null);
  }

  const { data: order, error: orderFindErr } = await resolved.db
    .from('sepay_qr_orders')
    .select('*')
    .eq('order_code', normalizedCode)
    .maybeSingle();

  if (orderFindErr) {
    // Transient DB error mid-processing: roll back processing row best-effort so SePay retries
    await rollbackProcessingEvent(resolved.db, sepayTxId);
    safeLogError(
      resolved.logger,
      `[SePay] Order lookup failed sepay_tx_id=${sepayTxId} order_code=${normalizedCode} err=${orderFindErr.code || orderFindErr.message || 'DB_ERROR'}`,
    );
    return { httpStatus: 500, body: { success: false } };
  }

  if (!order) {
    return finalizeEvent(false, 'unmatched', normalizedCode);
  }

  // 4c-2. Fail-closed receiving account verification against order.account_number (and cfg.accountNumber)
  const expectedOrderAcc = normalizeAccountId(order.account_number);
  const effectiveExpectedAcc = expectedOrderAcc || expectedCfgAcc;
  if (!effectiveExpectedAcc || !matchesExpectedAccount(effectiveExpectedAcc)) {
    return finalizeEvent(false, 'wrong_account', order.order_code);
  }

  const baseEventMeta = {
    sepay_tx_id: sepayTxId,
    gateway: gateway || order.bank_code,
    account_number: incomingAccount || order.account_number,
    transfer_amount: transferAmount,
    reference_code: referenceCode,
    transaction_date_utc: txIso,
  };

  const enqueueAndTrigger = async (targetOrder, eventType, { includeEdit = true, includeNotice = true, includeAccounting = true } = {}) => {
    const meta = { ...baseEventMeta, event_type: eventType };
    const jobId = `${eventType}_${targetOrder.order_code}_${sepayTxId}`;
    const created = await enqueueOutboxJob(
      {
        jobId,
        order: targetOrder,
        eventType,
        editPayload: includeEdit ? buildEditedOrderMessagePayload(targetOrder, meta) : null,
        channelNoticePayload: includeNotice ? buildChannelNoticePayload(targetOrder, meta) : null,
        accountingPayload: includeAccounting ? buildAccountingLogPayload(targetOrder, meta) : null,
        nowIso,
      },
      resolved,
    );
    if (created) {
      fireBotGhostTriggerNonBlocking(
        { job_id: jobId, order_code: targetOrder.order_code, event_type: eventType },
        resolved,
      );
    }
  };

  // 4d. Order already paid -> crash-recovery if same sepay_tx_id, else duplicate_payment (accounting alert ONLY)
  if (order.status === 'paid') {
    if (String(order.sepay_tx_id || '') === sepayTxId) {
      await enqueueAndTrigger(order, 'paid', {
        includeEdit: true,
        includeNotice: true,
        includeAccounting: true,
      });
      return finalizeEvent(true, 'paid', order.order_code);
    }
    await enqueueAndTrigger(order, 'duplicate_payment', {
      includeEdit: false,
      includeNotice: false,
      includeAccounting: true,
    });
    return finalizeEvent(false, 'duplicate_payment', order.order_code);
  }

  // 4e. Late payment check (order already expired/paid_late OR transaction booked after expires_at in UTC+7)
  const expiresAtMs = Date.parse(order.expires_at);
  const effectiveTxMs = txDateUtc ? txDateUtc.getTime() : nowMs;
  const isLate = order.status === 'expired'
    || order.status === 'paid_late'
    || (Number.isFinite(expiresAtMs) && effectiveTxMs > expiresAtMs);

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

    const { data: lateUpdated, error: lateUpdErr } = await resolved.db
      .from('sepay_qr_orders')
      .update({
        status: 'paid_late',
        paid_at: txIso,
        paid_amount: transferAmount,
        sepay_tx_id: sepayTxId,
        reference_code: referenceCode,
        metadata: lateMetadata,
        updated_at: nowIso,
      })
      .eq('order_code', order.order_code)
      .in('status', ['pending', 'expired'])
      .select();

    if (lateUpdErr) {
      await rollbackProcessingEvent(resolved.db, sepayTxId);
      safeLogError(
        resolved.logger,
        `[SePay] Late payment update failed sepay_tx_id=${sepayTxId} order_code=${order.order_code} err=${lateUpdErr.code || lateUpdErr.message || 'DB_ERROR'}`,
      );
      return { httpStatus: 500, body: { success: false } };
    }

    if ((!lateUpdated || lateUpdated.length === 0) && order.status !== 'paid_late') {
      const { data: reloaded, error: reloadErr } = await resolved.db
        .from('sepay_qr_orders')
        .select('*')
        .eq('order_code', order.order_code)
        .maybeSingle();
      if (reloadErr) {
        await rollbackProcessingEvent(resolved.db, sepayTxId);
        safeLogError(
          resolved.logger,
          `[SePay] Late payment reload failed sepay_tx_id=${sepayTxId} order_code=${order.order_code} err=${reloadErr.code || reloadErr.message || 'DB_ERROR'}`,
        );
        return { httpStatus: 500, body: { success: false } };
      }
      if (reloaded?.status === 'paid') {
        await enqueueAndTrigger(reloaded, 'duplicate_payment', {
          includeEdit: false,
          includeNotice: false,
          includeAccounting: true,
        });
        return finalizeEvent(false, 'duplicate_payment', order.order_code);
      }
    }

    const effectiveLateOrder = (lateUpdated && lateUpdated[0]) || { ...order, status: 'paid_late' };
    await enqueueAndTrigger(effectiveLateOrder, 'paid_late', {
      includeEdit: true,
      includeNotice: true,
      includeAccounting: true,
    });
    return finalizeEvent(false, 'paid_late', order.order_code);
  }

  // 4f. Amount mismatch on pending order -> keep status = 'pending', record mismatch in metadata, alert both channels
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
    const { error: mmUpdErr } = await resolved.db
      .from('sepay_qr_orders')
      .update({
        metadata: mismatchMetadata,
        updated_at: nowIso,
      })
      .eq('order_code', order.order_code)
      .eq('status', 'pending');

    if (mmUpdErr) {
      await rollbackProcessingEvent(resolved.db, sepayTxId);
      safeLogError(
        resolved.logger,
        `[SePay] Amount mismatch update failed sepay_tx_id=${sepayTxId} order_code=${order.order_code} err=${mmUpdErr.code || mmUpdErr.message || 'DB_ERROR'}`,
      );
      return { httpStatus: 500, body: { success: false } };
    }

    await enqueueAndTrigger(order, 'amount_mismatch', {
      includeEdit: true,
      includeNotice: true,
      includeAccounting: true,
    });
    return finalizeEvent(false, 'amount_mismatch', order.order_code);
  }

  // 4g. Exact match within 30 minutes -> atomic conditional UPDATE
  const { data: paidRows, error: paidUpdErr } = await resolved.db
    .from('sepay_qr_orders')
    .update({
      status: 'paid',
      paid_at: txIso,
      paid_amount: transferAmount,
      sepay_tx_id: sepayTxId,
      reference_code: referenceCode,
      updated_at: nowIso,
    })
    .eq('order_code', order.order_code)
    .eq('status', 'pending')
    .eq('expected_amount', transferAmount)
    .select();

  if (paidUpdErr) {
    await rollbackProcessingEvent(resolved.db, sepayTxId);
    safeLogError(
      resolved.logger,
      `[SePay] Atomic paid update failed sepay_tx_id=${sepayTxId} order_code=${order.order_code} err=${paidUpdErr.code || paidUpdErr.message || 'DB_ERROR'}`,
    );
    return { httpStatus: 500, body: { success: false } };
  }

  if (paidRows && paidRows.length === 1) {
    const paidOrder = paidRows[0];
    await enqueueAndTrigger(paidOrder, 'paid', {
      includeEdit: true,
      includeNotice: true,
      includeAccounting: true,
    });
    return finalizeEvent(true, 'paid', order.order_code);
  }

  // Lost parallel race: re-read order to distinguish crash-recovery, late/expired, vs duplicate_payment
  const { data: latestOrder, error: latestErr } = await resolved.db
    .from('sepay_qr_orders')
    .select('*')
    .eq('order_code', order.order_code)
    .maybeSingle();

  if (latestErr || !latestOrder) {
    await rollbackProcessingEvent(resolved.db, sepayTxId);
    safeLogError(
      resolved.logger,
      `[SePay] Lost-race order reload failed sepay_tx_id=${sepayTxId} order_code=${order.order_code} err=${latestErr?.code || latestErr?.message || 'ORDER_NOT_FOUND'}`,
    );
    return { httpStatus: 500, body: { success: false } };
  }

  if (latestOrder.status === 'paid' && String(latestOrder.sepay_tx_id || '') === sepayTxId) {
    await enqueueAndTrigger(latestOrder, 'paid', {
      includeEdit: true,
      includeNotice: true,
      includeAccounting: true,
    });
    return finalizeEvent(true, 'paid', order.order_code);
  }

  if (latestOrder.status === 'expired') {
    const lateMetadata = {
      ...(latestOrder.metadata && typeof latestOrder.metadata === 'object' ? latestOrder.metadata : {}),
      late_payment: {
        sepay_tx_id: sepayTxId,
        transfer_amount: transferAmount,
        reference_code: referenceCode,
        transaction_date_utc: txIso,
        recorded_at: nowIso,
      },
    };
    const { data: racedLateRows, error: racedLateErr } = await resolved.db
      .from('sepay_qr_orders')
      .update({
        status: 'paid_late',
        paid_at: txIso,
        paid_amount: transferAmount,
        sepay_tx_id: sepayTxId,
        reference_code: referenceCode,
        metadata: lateMetadata,
        updated_at: nowIso,
      })
      .eq('order_code', order.order_code)
      .eq('status', 'expired')
      .select();

    if (racedLateErr) {
      await rollbackProcessingEvent(resolved.db, sepayTxId);
      safeLogError(
        resolved.logger,
        `[SePay] Raced late payment update failed sepay_tx_id=${sepayTxId} order_code=${order.order_code} err=${racedLateErr.code || racedLateErr.message || 'DB_ERROR'}`,
      );
      return { httpStatus: 500, body: { success: false } };
    }

    const effectiveRacedLate = (racedLateRows && racedLateRows[0]) || { ...latestOrder, status: 'paid_late' };
    await enqueueAndTrigger(effectiveRacedLate, 'paid_late', {
      includeEdit: true,
      includeNotice: true,
      includeAccounting: true,
    });
    return finalizeEvent(false, 'paid_late', order.order_code);
  }

  if (latestOrder.status === 'paid_late') {
    await enqueueAndTrigger(latestOrder, 'paid_late', {
      includeEdit: true,
      includeNotice: true,
      includeAccounting: true,
    });
    return finalizeEvent(false, 'paid_late', order.order_code);
  }

  await enqueueAndTrigger(latestOrder, 'duplicate_payment', {
    includeEdit: false,
    includeNotice: false,
    includeAccounting: true,
  });
  return finalizeEvent(false, 'duplicate_payment', order.order_code);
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

function formatClaimedJobResponse(job) {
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

/**
 * Atomically claim the next pending Discord outbox job (or a specific `jobId`) for BotGhost delivery.
 */
export async function claimNextDiscordOutboxJob(params = {}, deps = {}) {
  const resolved = resolveDeps(deps);
  if (!resolved.db) {
    return { ...emptyClaimResponse(), ok: false, error: 'DB_UNAVAILABLE' };
  }

  const nowIso = new Date(resolved.now()).toISOString();
  const requestedJobId = sanitizeOptionalBotGhostField(params.jobId ?? params.job_id);

  let candidates = [];
  if (requestedJobId) {
    const { data: row } = await resolved.db
      .from('sepay_discord_outbox')
      .select('*')
      .eq('job_id', requestedJobId)
      .eq('status', 'pending')
      .maybeSingle();
    if (row && isOutboxJobActionable(row)) candidates = [row];
  } else {
    const { data: rows } = await resolved.db
      .from('sepay_discord_outbox')
      .select('*')
      .eq('status', 'pending')
      .lte('next_retry_at', nowIso)
      .order('created_at', { ascending: true })
      .limit(50);
    candidates = (Array.isArray(rows) ? rows : []).filter((job) => isOutboxJobActionable(job));
  }

  for (const job of candidates) {
    const nextAttempts = Number(job.attempts || 0) + 1;
    const { data: claimedRows } = await resolved.db
      .from('sepay_discord_outbox')
      .update({
        status: 'claimed',
        attempts: nextAttempts,
        updated_at: nowIso,
      })
      .eq('job_id', job.job_id)
      .eq('status', 'pending')
      .select();

    if (claimedRows && claimedRows.length === 1) {
      return formatClaimedJobResponse(claimedRows[0]);
    }
  }

  return emptyClaimResponse();
}

/**
 * Acknowledge a claimed Discord outbox job as completed (`done`) or schedule exponential-backoff retry.
 */
export async function ackDiscordOutboxJob(jobId, { ok = true, error = null } = {}, deps = {}) {
  const resolved = resolveDeps(deps);
  const cleanJobId = sanitizeOptionalBotGhostField(jobId);
  if (!cleanJobId || !resolved.db) {
    return { ok: false, error: !cleanJobId ? 'INVALID_JOB_ID' : 'DB_UNAVAILABLE' };
  }

  const nowMs = resolved.now();
  const nowIso = new Date(nowMs).toISOString();

  const { data: job, error: findErr } = await resolved.db
    .from('sepay_discord_outbox')
    .select('*')
    .eq('job_id', cleanJobId)
    .maybeSingle();

  if (findErr || !job) {
    return { ok: false, error: 'JOB_NOT_FOUND' };
  }

  // Never roll back a job already marked 'done' (prevents duplicate Discord notifications on late error acks)
  if (job.status === 'done') {
    return { ok: true, job_id: cleanJobId, status: 'done' };
  }

  const isSuccess = ok === true || String(ok).trim().toLowerCase() === 'true';
  if (isSuccess) {
    const { error: doneErr } = await resolved.db
      .from('sepay_discord_outbox')
      .update({
        status: 'done',
        last_error: null,
        updated_at: nowIso,
      })
      .eq('job_id', cleanJobId);

    if (doneErr) {
      safeLogError(
        resolved.logger,
        `[SePay] Ack done update failed job_id=${cleanJobId} err=${doneErr.code || doneErr.message || 'DB_ERROR'}`,
      );
      return { ok: false, error: 'DB_UPDATE_FAILED' };
    }

    return { ok: true, job_id: cleanJobId, status: 'done' };
  }

  const attempts = Math.max(1, Number(job.attempts || 1));
  const safeErr = String(error || 'DELIVERY_FAILED').slice(0, 300);

  if (attempts >= OUTBOX_MAX_ATTEMPTS) {
    const { data: failedRows, error: failErr } = await resolved.db
      .from('sepay_discord_outbox')
      .update({
        status: 'failed',
        last_error: safeErr,
        updated_at: nowIso,
      })
      .eq('job_id', cleanJobId)
      .in('status', ['claimed', 'pending'])
      .select();

    if (failErr) {
      safeLogError(
        resolved.logger,
        `[SePay] Ack fail update failed job_id=${cleanJobId} err=${failErr.code || failErr.message || 'DB_ERROR'}`,
      );
      return { ok: false, error: 'DB_UPDATE_FAILED' };
    }
    if (!failedRows || failedRows.length === 0) {
      const { data: latest } = await resolved.db
        .from('sepay_discord_outbox')
        .select('status')
        .eq('job_id', cleanJobId)
        .maybeSingle();
      if (latest?.status === 'done') {
        return { ok: true, job_id: cleanJobId, status: 'done' };
      }
    }

    return { ok: true, job_id: cleanJobId, status: 'failed', attempts };
  }

  const backoffSec = Math.min(300, 15 * (2 ** Math.max(0, attempts - 1)));
  const nextRetryIso = new Date(nowMs + backoffSec * 1000).toISOString();
  const { data: retryRows, error: retryErr } = await resolved.db
    .from('sepay_discord_outbox')
    .update({
      status: 'pending',
      last_error: safeErr,
      next_retry_at: nextRetryIso,
      updated_at: nowIso,
    })
    .eq('job_id', cleanJobId)
    .in('status', ['claimed', 'pending'])
    .select();

  if (retryErr) {
    safeLogError(
      resolved.logger,
      `[SePay] Ack retry update failed job_id=${cleanJobId} err=${retryErr.code || retryErr.message || 'DB_ERROR'}`,
    );
    return { ok: false, error: 'DB_UPDATE_FAILED' };
  }
  if (!retryRows || retryRows.length === 0) {
    const { data: latest } = await resolved.db
      .from('sepay_discord_outbox')
      .select('status')
      .eq('job_id', cleanJobId)
      .maybeSingle();
    if (latest?.status === 'done') {
      return { ok: true, job_id: cleanJobId, status: 'done' };
    }
  }

  return { ok: true, job_id: cleanJobId, status: 'pending', attempts, next_retry_at: nextRetryIso };
}

/**
 * Atomically sweep overdue pending QR orders (`expires_at <= now`) to `expired`
 * and enqueue `expired` Discord outbox edit jobs (removing QR image, no channel notice/accounting log).
 */
export async function sweepExpiredSePayOrders(deps = {}) {
  const resolved = resolveDeps(deps);
  if (shouldSkipForNonActiveWriter(resolved)) {
    return { ok: true, expiredCount: 0, jobsCreated: 0, skipped: true, reason: 'NOT_ACTIVE_WRITER' };
  }
  if (!resolved.db) {
    return { ok: false, expiredCount: 0, jobsCreated: 0, error: 'DB_UNAVAILABLE' };
  }

  const nowIso = new Date(resolved.now()).toISOString();
  const { data: overdueOrders, error } = await resolved.db
    .from('sepay_qr_orders')
    .select('*')
    .eq('status', 'pending')
    .lte('expires_at', nowIso)
    .order('expires_at', { ascending: true })
    .limit(50);

  if (error || !Array.isArray(overdueOrders) || overdueOrders.length === 0) {
    return { ok: !error, expiredCount: 0, jobsCreated: 0 };
  }

  let expiredCount = 0;
  let jobsCreated = 0;

  for (const order of overdueOrders) {
    const { data: updatedRows } = await resolved.db
      .from('sepay_qr_orders')
      .update({
        status: 'expired',
        updated_at: nowIso,
      })
      .eq('order_code', order.order_code)
      .eq('status', 'pending')
      .lte('expires_at', nowIso)
      .select();

    if (!updatedRows || updatedRows.length !== 1) continue;
    expiredCount += 1;

    const expiredOrder = updatedRows[0];
    // Skip inserting a non-actionable outbox row for unbound orders (no Discord message to edit);
    // if bindSePayOrderMessage arrives late, Step 2 detects status === 'expired' and creates an edit-only job.
    if (!expiredOrder.message_id) continue;

    const jobId = `expired_${expiredOrder.order_code}`;
    const editPayload = buildEditedOrderMessagePayload(expiredOrder, { event_type: 'expired' });
    const created = await enqueueOutboxJob(
      {
        jobId,
        order: expiredOrder,
        eventType: 'expired',
        editPayload,
        channelNoticePayload: buildChannelNoticePayload(expiredOrder, { event_type: 'expired' }),
        accountingPayload: buildAccountingLogPayload(expiredOrder, { event_type: 'expired' }),
        nowIso,
      },
      resolved,
    );

    if (created) {
      jobsCreated += 1;
      await dispatchBotGhostTrigger(
        { job_id: jobId, order_code: expiredOrder.order_code, event_type: 'expired' },
        resolved,
      );
    }
  }

  return { ok: true, expiredCount, jobsCreated };
}

/**
 * Reclaim stale claimed outbox jobs (> 2m) and re-trigger BotGhost for due pending jobs.
 */
export async function retryPendingOutboxJobs(deps = {}) {
  const resolved = resolveDeps(deps);
  if (shouldSkipForNonActiveWriter(resolved)) {
    return { ok: true, retriedCount: 0, reclaimedCount: 0, skipped: true, reason: 'NOT_ACTIVE_WRITER' };
  }
  if (!resolved.db) {
    return { ok: false, retriedCount: 0, reclaimedCount: 0, error: 'DB_UNAVAILABLE' };
  }

  const nowMs = resolved.now();
  const nowIso = new Date(nowMs).toISOString();
  const staleCutoffIso = new Date(nowMs - OUTBOX_STALE_CLAIM_MS).toISOString();

  // 1. Reclaim stale claimed jobs
  let reclaimedCount = 0;
  const { data: staleClaimed } = await resolved.db
    .from('sepay_discord_outbox')
    .select('*')
    .eq('status', 'claimed')
    .lte('updated_at', staleCutoffIso)
    .limit(20);

  for (const job of Array.isArray(staleClaimed) ? staleClaimed : []) {
    const nextStatus = Number(job.attempts || 0) >= OUTBOX_MAX_ATTEMPTS ? 'failed' : 'pending';
    const { data: patched } = await resolved.db
      .from('sepay_discord_outbox')
      .update({
        status: nextStatus,
        last_error: nextStatus === 'failed' ? 'MAX_ATTEMPTS_EXCEEDED_STALE_CLAIM' : 'STALE_CLAIM_RECLAIMED',
        next_retry_at: nowIso,
        updated_at: nowIso,
      })
      .eq('job_id', job.job_id)
      .eq('status', 'claimed')
      .select();
    if (patched && patched.length === 1) {
      reclaimedCount += 1;
    }
  }

  // 2. Trigger BotGhost for due pending jobs
  const { data: dueJobs } = await resolved.db
    .from('sepay_discord_outbox')
    .select('*')
    .eq('status', 'pending')
    .lte('next_retry_at', nowIso)
    .order('created_at', { ascending: true })
    .limit(50);

  let retriedCount = 0;
  for (const job of Array.isArray(dueJobs) ? dueJobs : []) {
    if (!isOutboxJobActionable(job)) continue;

    await dispatchBotGhostTrigger(
      { job_id: job.job_id, order_code: job.order_code, event_type: job.event_type },
      resolved,
    );
    retriedCount += 1;
  }

  return { ok: true, retriedCount, reclaimedCount };
}

/**
 * Start background timers for expiry sweeping and outbox retries (Dual-Node safe).
 */
export function startSePayQrBackgroundLoops(deps = {}) {
  const allowInTest = deps?.allowInTest === true;
  if (
    process.env.VERCEL ||
    process.env.DISABLE_BG_SYNC === '1' ||
    (!allowInTest && process.env.NODE_ENV === 'test')
  ) {
    return { started: false };
  }

  const sweepIntervalMs = Number(deps?.sweepIntervalMs || 30_000);
  const retryIntervalMs = Number(deps?.retryIntervalMs || 45_000);
  const loopDeps = { ...deps, enforceActiveWriter: deps?.enforceActiveWriter ?? true };

  if (!sweepIntervalTimer) {
    sweepIntervalTimer = setInterval(async () => {
      if (sweepTickInFlight) return;
      sweepTickInFlight = true;
      try {
        await sweepExpiredSePayOrders(loopDeps);
      } catch (err) {
        safeLogWarn(loopDeps.logger || console, `[SePay] Expiry sweep error: ${err?.message || 'UNKNOWN'}`);
      } finally {
        sweepTickInFlight = false;
      }
    }, sweepIntervalMs);
    sweepIntervalTimer.unref?.();
  }

  if (!retryIntervalTimer) {
    retryIntervalTimer = setInterval(async () => {
      if (retryTickInFlight) return;
      retryTickInFlight = true;
      try {
        await retryPendingOutboxJobs(loopDeps);
      } catch (err) {
        safeLogWarn(loopDeps.logger || console, `[SePay] Outbox retry error: ${err?.message || 'UNKNOWN'}`);
      } finally {
        retryTickInFlight = false;
      }
    }, retryIntervalMs);
    retryIntervalTimer.unref?.();
  }

  return { started: true };
}

export function stopSePayQrBackgroundLoops() {
  if (sweepIntervalTimer) {
    clearInterval(sweepIntervalTimer);
    sweepIntervalTimer = null;
  }
  if (retryIntervalTimer) {
    clearInterval(retryIntervalTimer);
    retryIntervalTimer = null;
  }
  sweepTickInFlight = false;
  retryTickInFlight = false;
}
