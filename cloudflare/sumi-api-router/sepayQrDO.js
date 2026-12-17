/**
 * cloudflare/sumi-api-router/sepayQrDO.js
 *
 * Pure-JS Cloudflare Durable Object core class for SuMi Family SePay Auto-QR.
 *
 * Architectural Guarantees:
 *  - ZERO `node:*` imports and ZERO top-level `cloudflare:workers` import so `node --test`
 *    can import and exercise `SumiSepayQrDO` directly against `node:sqlite`.
 *  - SQLite schema initializes inside `ctx.blockConcurrencyWhile(...)` when available.
 *  - External BotGhost sync triggers execute strictly AFTER SQLite commit:
 *      - Inside `fetch()`: scheduled via `ctx.waitUntil(...)` so SePay receives immediate 200.
 *      - Inside `alarm()`: awaited via `Promise.allSettled(...)` so alarm never throws on
 *        transient BotGhost outages.
 *  - EVERY `/api/sepay/webhook` response (200/400/401/404/405/413/500) is strictly pure
 *    `{ success: true }` or `{ success: false }` with `Cache-Control: no-store`.
 */

import { createSepayQrEdgeEngine } from './sepayQrEdgeEngine.js';

export const SEPAY_MAX_WEBHOOK_BYTES = 256 * 1024;
export const SEPAY_MAX_INTERNAL_BODY_BYTES = 128 * 1024;

const MAX_TRIGGER_CONCURRENCY = 4;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function jsonRes(data, status = 200, extraHeaders = {}) {
  const headers = new Headers(extraHeaders);
  headers.set('Content-Type', 'application/json');
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Sumi-Active-Node', 'cloudflare-do');
  return new Response(JSON.stringify(data), { status, headers });
}

function logSafeError(logger, event, err) {
  try {
    const payload = JSON.stringify({
      service: 'sepay-do',
      event,
      error: err instanceof Error ? err.message.slice(0, 200) : 'UNKNOWN',
    });
    logger?.error?.(payload);
  } catch {
    // Non-fatal logger guard
  }
}

export function parseContentLengthExceeds(rawContentLength, maxBytes) {
  const raw = (rawContentLength && typeof rawContentLength === 'object' && typeof rawContentLength.headers?.get === 'function')
    ? rawContentLength.headers.get('content-length')
    : rawContentLength;
  if (raw === null || raw === undefined || String(raw).trim() === '') return false;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > maxBytes;
}

export async function readBoundedRequestBytes(request, maxBytes) {
  if (parseContentLengthExceeds(request?.headers?.get?.('content-length'), maxBytes)) {
    await request?.body?.cancel?.().catch(() => {});
    return { ok: false, tooLarge: true };
  }

  if (request?.body && typeof request.body.getReader === 'function') {
    const reader = request.body.getReader();
    const chunks = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value === null || value === undefined) continue;
        let chunk;
        if (value instanceof Uint8Array) {
          chunk = value;
        } else if (ArrayBuffer.isView(value)) {
          chunk = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        } else if (value instanceof ArrayBuffer) {
          chunk = new Uint8Array(value);
        } else {
          chunk = textEncoder.encode(String(value));
        }
        if (chunk.byteLength === 0) continue;
        totalBytes += chunk.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          return { ok: false, tooLarge: true };
        }
        chunks.push(chunk);
      }
    } finally {
      try {
        reader.releaseLock?.();
      } catch {
        // Ignore if reader already released or closed
      }
    }

    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ok: true, bytes };
  }

  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    return { ok: false, tooLarge: true };
  }
  return { ok: true, bytes: new Uint8Array(buf) };
}

async function runSettledWithConcurrency(items, concurrency, taskFn) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const idx = nextIndex;
        nextIndex += 1;
        try {
          results[idx] = { status: 'fulfilled', value: await taskFn(items[idx]) };
        } catch (reason) {
          results[idx] = { status: 'rejected', reason };
        }
      }
    }),
  );
  return results;
}

function parseNormalizedPathSegments(rawPathname) {
  const rawParts = String(rawPathname || '/').split('/');
  const segments = [];
  for (const part of rawParts) {
    if (!part) continue;
    let decoded;
    try {
      decoded = decodeURIComponent(part);
    } catch {
      return { ok: false };
    }
    if (/[\u0000-\u001F\u007F\\]/.test(decoded)) {
      return { ok: false };
    }
    if (decoded === '.') continue;
    if (decoded === '..') {
      if (segments.length > 0) segments.pop();
    } else {
      segments.push(decoded);
    }
  }
  const lowerSegments = segments.map((s) => s.toLowerCase());
  return {
    ok: true,
    segments,
    lowerSegments,
    lowerPath: `/${lowerSegments.join('/')}`,
  };
}

async function readBoundedJsonObject(request, maxBytes = SEPAY_MAX_INTERNAL_BODY_BYTES) {
  let bodyRead;
  try {
    bodyRead = await readBoundedRequestBytes(request, maxBytes);
  } catch {
    return { ok: false, status: 400, error: 'INVALID_JSON_BODY' };
  }
  if (!bodyRead.ok) {
    return { ok: false, status: 413, error: 'PAYLOAD_TOO_LARGE' };
  }
  const { bytes } = bodyRead;
  if (bytes.byteLength === 0) {
    return { ok: true, body: {} };
  }
  const rawText = textDecoder.decode(bytes);
  if (!rawText.trim()) {
    return { ok: true, body: {} };
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, status: 400, error: 'INVALID_JSON_BODY' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, status: 400, error: 'INVALID_JSON_BODY' };
  }
  return { ok: true, body: parsed };
}

export class SumiSepayQrDO {
  constructor(ctx, env = {}, options = {}) {
    this.ctx = ctx;
    this.env = env;
    this.options = options;
    this.logger = options.logger || console;

    this.engine = createSepayQrEdgeEngine({
      sql: ctx?.storage?.sql,
      storage: ctx?.storage,
      env,
      fetchImpl: options.fetchImpl,
      nowFn: options.nowFn,
      logger: this.logger,
      generateOrderCodeFn: options.generateOrderCodeFn,
    });

    if (typeof ctx?.blockConcurrencyWhile === 'function') {
      ctx.blockConcurrencyWhile(async () => {
        this.engine.initSchema();
      });
    } else {
      this.engine.initSchema();
    }
  }

  async dispatchTriggers(triggers, { awaitAll = false } = {}) {
    if (!Array.isArray(triggers) || triggers.length === 0) return null;
    const promise = runSettledWithConcurrency(
      triggers,
      MAX_TRIGGER_CONCURRENCY,
      (t) => this.engine.dispatchBotGhostTrigger(t),
    );
    if (awaitAll) {
      return promise;
    }
    if (typeof this.ctx?.waitUntil === 'function') {
      this.ctx.waitUntil(promise);
      return null;
    }
    if (this.options.awaitTriggersWhenNoWaitUntil !== false) {
      return promise;
    }
    void promise.catch(() => {});
    return null;
  }

  async getHealthStats() {
    return this.engine.getHealthStats();
  }

  async alarm() {
    const result = await this.engine.handleAlarm();
    if (result?.triggers?.length > 0) {
      await this.dispatchTriggers(result.triggers, { awaitAll: true });
    }
    return result;
  }

  async fetch(request) {
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return jsonRes({ ok: false, error: 'INVALID_URL' }, 400);
    }

    const parsedPath = parseNormalizedPathSegments(url.pathname);
    if (!parsedPath.ok) {
      if (/^\/api\/sepay\/webhook(?:\/|$)/i.test(url.pathname)) {
        return jsonRes({ success: false }, 400);
      }
      return jsonRes({ ok: false, error: 'INVALID_PATH' }, 400);
    }

    const { segments, lowerSegments, lowerPath } = parsedPath;
    const method = String(request.method || 'GET').toUpperCase();
    const isBg = String(url.searchParams.get('bg') || '').trim() === '1';

    // 1. POST /api/sepay/webhook (and strict pure { success: false } on any /api/sepay/webhook/* error)
    if (lowerPath === '/api/sepay/webhook') {
      if (method !== 'POST') {
        return jsonRes({ success: false }, 405, { Allow: 'POST' });
      }
      let bodyRead;
      try {
        bodyRead = await readBoundedRequestBytes(request, SEPAY_MAX_WEBHOOK_BYTES);
      } catch (err) {
        logSafeError(this.logger, 'webhook_body_read_error', err);
        return jsonRes({ success: false }, 400);
      }
      if (!bodyRead.ok) {
        return jsonRes({ success: false }, 413);
      }
      try {
        const result = await this.engine.processWebhook({
          headers: request.headers,
          rawBytes: bodyRead.bytes,
        });
        await this.dispatchTriggers(result?.triggers, { awaitAll: false });
        const status = Number.isInteger(result?.httpStatus) ? result.httpStatus : 500;
        return jsonRes({ success: Boolean(result?.body?.success) }, status);
      } catch (err) {
        logSafeError(this.logger, 'webhook_unhandled_error', err);
        return jsonRes({ success: false }, 500);
      }
    }

    if (lowerPath.startsWith('/api/sepay/webhook/')) {
      return jsonRes({ success: false }, 404);
    }

    // 2. POST /api/sepay/orders
    if (lowerPath === '/api/sepay/orders') {
      if (method !== 'POST') {
        return jsonRes({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'POST' });
      }
      const parsed = await readBoundedJsonObject(request, SEPAY_MAX_INTERNAL_BODY_BYTES);
      if (!parsed.ok) {
        if (parsed.status === 413) {
          return jsonRes(
            {
              ok: false,
              success: false,
              error: 'PAYLOAD_TOO_LARGE',
              message: 'Dữ liệu yêu cầu quá lớn (vượt giới hạn 128KB).',
            },
            413,
          );
        }
        return jsonRes(
          {
            ok: false,
            success: false,
            error: parsed.error,
            message: 'Dữ liệu JSON không hợp lệ.',
          },
          isBg ? 200 : 400,
        );
      }
      try {
        const b = parsed.body;
        const result = await this.engine.createOrder({
          so_tien: b.so_tien ?? b.amount ?? b.amount_input,
          channel_id: b.channel_id ?? b.channelId,
          option_channel: b.option_channel ?? b.target_channel_id ?? b.targetChannelId ?? b.channel,
          guild_id: b.guild_id ?? b.guildId,
          staff_id: b.staff_id ?? b.staffId ?? b.user_id ?? b.userId,
          staff_name: b.staff_name ?? b.staffName,
          note: b.note ?? b.ghi_chu,
        });
        const status = result?.ok ? 200 : (isBg ? 200 : (result?.httpStatus || 400));
        return jsonRes(result?.body || { ok: false, success: false, error: 'INTERNAL_ERROR' }, status);
      } catch (err) {
        logSafeError(this.logger, 'orders_create_unhandled_error', err);
        return jsonRes(
          {
            ok: false,
            success: false,
            error: 'INTERNAL_ERROR',
            message: 'Không thể tạo đơn thanh toán lúc này. Vui lòng thử lại.',
          },
          isBg ? 200 : 500,
        );
      }
    }

    // 3. PATCH /api/sepay/orders/:orderCode/message
    if (
      lowerSegments.length === 5
      && lowerSegments[0] === 'api'
      && lowerSegments[1] === 'sepay'
      && lowerSegments[2] === 'orders'
      && lowerSegments[4] === 'message'
    ) {
      if (method !== 'PATCH') {
        return jsonRes({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'PATCH' });
      }
      const parsed = await readBoundedJsonObject(request, SEPAY_MAX_INTERNAL_BODY_BYTES);
      if (!parsed.ok) {
        if (parsed.status === 413) {
          return jsonRes(
            {
              ok: false,
              success: false,
              error: 'PAYLOAD_TOO_LARGE',
              message: 'Dữ liệu yêu cầu quá lớn (vượt giới hạn 128KB).',
            },
            413,
          );
        }
        return jsonRes({ ok: false, success: false, error: parsed.error }, isBg ? 200 : 400);
      }
      try {
        const orderCode = segments[3];
        const b = parsed.body;
        const result = await this.engine.bindOrderMessage(orderCode, {
          channelId: b.channel_id ?? b.channelId,
          messageId: b.message_id ?? b.messageId,
        });
        await this.dispatchTriggers(result?.triggers, { awaitAll: false });
        const payload = { ...(result?.body || {}), success: Boolean(result?.ok) };
        const status = result?.ok ? 200 : (isBg ? 200 : (result?.httpStatus || 400));
        return jsonRes(payload, status);
      } catch (err) {
        logSafeError(this.logger, 'orders_bind_unhandled_error', err);
        return jsonRes({ ok: false, success: false, error: 'INTERNAL_ERROR' }, isBg ? 200 : 500);
      }
    }

    // 4. GET /api/sepay/orders/:orderCode
    if (
      lowerSegments.length === 4
      && lowerSegments[0] === 'api'
      && lowerSegments[1] === 'sepay'
      && lowerSegments[2] === 'orders'
    ) {
      if (method !== 'GET') {
        return jsonRes({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'GET' });
      }
      try {
        const orderCode = segments[3];
        const result = this.engine.getOrderPublicStatus(orderCode);
        const status = result?.httpStatus || (result?.ok ? 200 : 400);
        return jsonRes(result?.body || { ok: false, error: 'INTERNAL_ERROR' }, status);
      } catch (err) {
        logSafeError(this.logger, 'orders_status_unhandled_error', err);
        return jsonRes({ ok: false, error: 'INTERNAL_ERROR' }, 500);
      }
    }

    // 5. POST /api/sepay/discord-jobs/claim
    if (lowerPath === '/api/sepay/discord-jobs/claim') {
      if (method !== 'POST') {
        return jsonRes({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'POST' });
      }
      const parsed = await readBoundedJsonObject(request, SEPAY_MAX_INTERNAL_BODY_BYTES);
      if (!parsed.ok) {
        if (parsed.status === 413) {
          return jsonRes({ ok: false, has_job: 'false', error: 'PAYLOAD_TOO_LARGE' }, 413);
        }
        return jsonRes({ ok: false, has_job: 'false', error: parsed.error }, isBg ? 200 : 400);
      }
      try {
        const b = parsed.body;
        const jobId = b.job_id ?? b.jobId ?? url.searchParams.get('job_id') ?? url.searchParams.get('jobId');
        const result = await this.engine.claimNextOutboxJob({ jobId });
        return jsonRes(result?.body || { ok: false, has_job: 'false', error: 'INTERNAL_ERROR' }, 200);
      } catch (err) {
        logSafeError(this.logger, 'discord_jobs_claim_unhandled_error', err);
        return jsonRes({ ok: false, has_job: 'false', error: 'INTERNAL_ERROR' }, isBg ? 200 : 500);
      }
    }

    // 6. POST /api/sepay/discord-jobs/:jobId/ack
    if (
      lowerSegments.length === 5
      && lowerSegments[0] === 'api'
      && lowerSegments[1] === 'sepay'
      && lowerSegments[2] === 'discord-jobs'
      && lowerSegments[4] === 'ack'
    ) {
      if (method !== 'POST') {
        return jsonRes({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'POST' });
      }
      const parsed = await readBoundedJsonObject(request, SEPAY_MAX_INTERNAL_BODY_BYTES);
      if (!parsed.ok) {
        if (parsed.status === 413) {
          return jsonRes({ ok: false, error: 'PAYLOAD_TOO_LARGE' }, 413);
        }
        return jsonRes({ ok: false, error: parsed.error }, isBg ? 200 : 400);
      }
      try {
        const jobId = segments[3];
        const b = parsed.body;
        const rawOk = b.ok;
        const ok = rawOk === true || String(rawOk ?? '').trim().toLowerCase() === 'true';
        const rawAcctRetry = b.accounting_only_retry ?? b.accountingOnlyRetry;
        const accountingOnlyRetry = rawAcctRetry === true
          || String(rawAcctRetry ?? '').trim().toLowerCase() === 'true';
        const result = await this.engine.ackOutboxJob(jobId, { ok, error: b.error, accountingOnlyRetry });
        const status = result?.ok ? 200 : (isBg ? 200 : (result?.httpStatus || 400));
        return jsonRes(result?.body || { ok: false, error: 'INTERNAL_ERROR' }, status);
      } catch (err) {
        logSafeError(this.logger, 'discord_jobs_ack_unhandled_error', err);
        return jsonRes({ ok: false, error: 'INTERNAL_ERROR' }, isBg ? 200 : 500);
      }
    }

    // 7. GET /api/sepay/health
    if (lowerPath === '/api/sepay/health') {
      if (method !== 'GET') {
        return jsonRes({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'GET' });
      }
      try {
        return jsonRes({
          ok: true,
          runtime: 'cloudflare-do',
          ...this.engine.getHealthStats(),
        }, 200);
      } catch (err) {
        logSafeError(this.logger, 'health_unhandled_error', err);
        return jsonRes({ ok: false, runtime: 'cloudflare-do', error: 'INTERNAL_ERROR' }, 500);
      }
    }

    // 8. Fallback
    return jsonRes({ ok: false, error: 'NOT_FOUND' }, 404);
  }
}
