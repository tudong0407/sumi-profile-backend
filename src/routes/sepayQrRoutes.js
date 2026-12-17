/**
 * src/routes/sepayQrRoutes.js
 *
 * Express route registration for SuMi Family SePay Auto-QR payments:
 *  - POST  /api/sepay/orders                      (requireBackendApiKey)
 *  - PATCH /api/sepay/orders/:orderCode/message   (requireBackendApiKey)
 *  - GET   /api/sepay/orders/:orderCode           (requireBackendApiKey)
 *  - POST  /api/sepay/webhook                     (PUBLIC — authenticated ONLY via HMAC-SHA256 / Apikey on exact req.rawBody)
 *  - POST  /api/sepay/discord-jobs/claim          (requireBackendApiKey)
 *  - POST  /api/sepay/discord-jobs/:jobId/ack     (requireBackendApiKey)
 *  - POST  /api/admin/sync-sepay-env              (verifySyncToken — strict SEPAY_* allowlist, never echoes secrets)
 */

import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import {
  createSePayQrOrder,
  bindSePayOrderMessage,
  getSePayOrderPublicStatus,
  processSePayWebhook,
  claimNextDiscordOutboxJob,
  ackDiscordOutboxJob,
} from '../services/sepayQrService.js';

export const ALLOWED_SEPAY_SYNC_ENV_KEYS = new Set([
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
]);

const ORDER_SERVER_ERROR_CODES = new Set([
  'SEPAY_ACCOUNT_NOT_CONFIGURED',
  'CONFIG_MISSING',
  'DB_UNAVAILABLE',
  'DB_INSERT_FAILED',
  'DB_ERROR',
  'ORDER_CODE_COLLISION',
]);

let testEnvFilePathOverride = null;

/**
 * Isolated test seam for redirecting `/api/admin/sync-sepay-env` `.env` writes to a temp file
 * without touching the repository's `.env`.
 */
export function setSepayEnvFilePathForTest(filePathOrNull) {
  testEnvFilePathOverride = typeof filePathOrNull === 'string' && filePathOrNull.trim()
    ? filePathOrNull.trim()
    : null;
}

function isBgCaller(req) {
  return String(req?.query?.bg || '').trim() === '1';
}

/**
 * Format a `.env` `KEY=VALUE` line compatible with `dotenv@16` quoting rules and
 * verified via `dotenv.parse` single-line + multi-line round-trip.
 * Returns `null` if the value cannot round-trip cleanly without risking cross-line bleed.
 */
export function formatEnvLine(key, val) {
  if (!key || typeof val !== 'string' || /[\r\n\0]/.test(val)) {
    return null;
  }
  const candidates = [];
  const startsOrEndsWithQuote = /^['"`]|['"`]$/.test(val);
  const needsQuoting = val.includes('#') || startsOrEndsWithQuote || /^\s|\s$/.test(val);

  if (!needsQuoting) {
    candidates.push(`${key}=${val}`);
  }
  // In dotenv@16, a quoted value ending with `\` can escape its closing delimiter and
  // swallow subsequent `.env` lines (`'(?:\\'|[^'])*'`). Only quote when `!val.endsWith('\\')`.
  if (!val.endsWith('\\')) {
    if (!val.includes("'")) {
      candidates.push(`${key}='${val}'`);
    }
    if (!val.includes('`')) {
      candidates.push(`${key}=\`${val}\``);
    }
    if (!val.includes('"') && !/\\[nr]/.test(val)) {
      candidates.push(`${key}="${val}"`);
    }
  }

  for (const line of candidates) {
    const singleParsed = dotenv.parse(line);
    if (!Object.prototype.hasOwnProperty.call(singleParsed, key) || singleParsed[key] !== val) {
      continue;
    }
    const multiProbe = `${line}\n__DOTENV_Q1__=a'\n__DOTENV_Q2__=b"\n__DOTENV_Q3__=c\`\n`;
    const multiParsed = dotenv.parse(multiProbe);
    if (
      multiParsed[key] === val
      && multiParsed.__DOTENV_Q1__ === "a'"
      && multiParsed.__DOTENV_Q2__ === 'b"'
      && multiParsed.__DOTENV_Q3__ === 'c`'
    ) {
      return line;
    }
  }
  return null;
}

function isValidHttpUrl(val) {
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function mountSepayQrRoutes(app, { requireBackendApiKey, verifySyncToken, projectRoot, envFilePath } = {}) {
  if (typeof requireBackendApiKey !== 'function') {
    throw new Error('mountSepayQrRoutes requires requireBackendApiKey middleware');
  }
  if (typeof verifySyncToken !== 'function') {
    throw new Error('mountSepayQrRoutes requires verifySyncToken verifier');
  }

  // 1. Create a 30-minute VietQR payment order
  app.post('/api/sepay/orders', requireBackendApiKey, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const bg = isBgCaller(req);
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const result = await createSePayQrOrder({
        so_tien: b.so_tien ?? b.amount,
        channel_id: b.channel_id ?? b.channelId,
        option_channel: b.option_channel ?? b.target_channel_id ?? b.targetChannelId ?? b.channel,
        guild_id: b.guild_id ?? b.guildId,
        staff_id: b.staff_id ?? b.staffId ?? b.user_id ?? b.userId,
        staff_name: b.staff_name ?? b.staffName,
        note: b.note ?? b.ghi_chu,
      });

      if (result?.ok) {
        return res.status(200).json(result);
      }
      if (bg) {
        return res.status(200).json(result);
      }
      const status = ORDER_SERVER_ERROR_CODES.has(result?.error) ? 500 : 400;
      return res.status(status).json(result);
    } catch (err) {
      console.error('[SePay] POST /api/sepay/orders unhandled error:', err?.message || 'UNKNOWN');
      return res.status(bg ? 200 : 500).json({
        ok: false,
        success: false,
        error: 'INTERNAL_ERROR',
        message: 'Không thể tạo đơn thanh toán lúc này. Vui lòng thử lại.',
      });
    }
  });

  // 2. Bind Discord (channel_id, message_id) onto a created QR order (race-safe)
  app.patch('/api/sepay/orders/:orderCode/message', requireBackendApiKey, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const bg = isBgCaller(req);
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const result = await bindSePayOrderMessage(req.params.orderCode, {
        channelId: b.channel_id ?? b.channelId,
        messageId: b.message_id ?? b.messageId,
      });

      const payload = { ...result, success: Boolean(result?.ok) };
      if (result?.ok) {
        return res.status(200).json(payload);
      }
      if (bg) {
        return res.status(200).json(payload);
      }
      const status = result?.error === 'ORDER_NOT_FOUND'
        ? 404
        : (result?.error === 'INVALID_PARAMS' ? 400 : 500);
      return res.status(status).json(payload);
    } catch (err) {
      console.error('[SePay] PATCH /api/sepay/orders/:orderCode/message unhandled error:', err?.message || 'UNKNOWN');
      return res.status(bg ? 200 : 500).json({
        ok: false,
        success: false,
        error: 'INTERNAL_ERROR',
      });
    }
  });

  // 3. Public non-PII status lookup for a QR order
  app.get('/api/sepay/orders/:orderCode', requireBackendApiKey, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const result = await getSePayOrderPublicStatus(req.params.orderCode);
      if (result?.ok) {
        return res.status(200).json(result);
      }
      const status = result?.error === 'ORDER_NOT_FOUND'
        ? 404
        : (result?.error === 'INVALID_ORDER_CODE' ? 400 : 500);
      return res.status(status).json(result);
    } catch (err) {
      console.error('[SePay] GET /api/sepay/orders/:orderCode unhandled error:', err?.message || 'UNKNOWN');
      return res.status(500).json({ ok: false, error: 'INTERNAL_ERROR' });
    }
  });

  // 4. Inbound SePay Webhook (PUBLIC — NO requireBackendApiKey; verified solely via HMAC-SHA256 / Apikey on exact rawBody)
  app.post('/api/sepay/webhook', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const result = await processSePayWebhook({
        headers: req.headers,
        rawBody: req.rawBody,
        body: req.body,
      });
      const httpStatus = Number.isInteger(result?.httpStatus) ? result.httpStatus : 500;
      return res.status(httpStatus).json({ success: Boolean(result?.body?.success) });
    } catch (err) {
      console.error('[SePay] POST /api/sepay/webhook unhandled error:', err?.message || 'UNKNOWN');
      return res.status(500).json({ success: false });
    }
  });

  // 5. Claim next pending Discord outbox job for BotGhost delivery
  app.post('/api/sepay/discord-jobs/claim', requireBackendApiKey, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const result = await claimNextDiscordOutboxJob({
        jobId: b.job_id ?? b.jobId ?? req.query?.job_id ?? req.query?.jobId,
      });
      return res.status(200).json(result);
    } catch (err) {
      console.error('[SePay] POST /api/sepay/discord-jobs/claim unhandled error:', err?.message || 'UNKNOWN');
      return res.status(isBgCaller(req) ? 200 : 500).json({
        ok: false,
        has_job: 'false',
        error: 'INTERNAL_ERROR',
      });
    }
  });

  // 6. Acknowledge a claimed Discord outbox job as completed or schedule backoff retry
  app.post('/api/sepay/discord-jobs/:jobId/ack', requireBackendApiKey, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const bg = isBgCaller(req);
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const rawOk = b.ok;
      const ok = rawOk === true || String(rawOk ?? '').trim().toLowerCase() === 'true';
      const rawAcctRetry = b.accounting_only_retry ?? b.accountingOnlyRetry;
      const accountingOnlyRetry = rawAcctRetry === true
        || String(rawAcctRetry ?? '').trim().toLowerCase() === 'true';
      const result = await ackDiscordOutboxJob(req.params.jobId, {
        ok,
        error: b.error,
        accountingOnlyRetry,
        accounting_only_retry: accountingOnlyRetry,
      });

      if (result?.ok) {
        return res.status(200).json(result);
      }
      if (bg) {
        return res.status(200).json(result);
      }
      const status = result?.error === 'JOB_NOT_FOUND'
        ? 404
        : (result?.error === 'INVALID_JOB_ID' ? 400 : 500);
      return res.status(status).json(result);
    } catch (err) {
      console.error('[SePay] POST /api/sepay/discord-jobs/:jobId/ack unhandled error:', err?.message || 'UNKNOWN');
      return res.status(bg ? 200 : 500).json({
        ok: false,
        error: 'INTERNAL_ERROR',
      });
    }
  });

  // 7. Admin SePay env sync across Dual-Node (mirrors /api/admin/sync-ai-env; NEVER echoes values)
  app.post('/api/admin/sync-sepay-env', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const token = req.headers['x-sync-key'] || req.headers['x-api-key'] || '';
    if (!verifySyncToken(token)) {
      return res.status(403).json({
        ok: false,
        success: false,
        error: 'FORBIDDEN',
        message: 'Thiếu hoặc sai khóa đồng bộ x-sync-key.',
      });
    }
    if (process.env.RENDER) {
      return res.status(400).json({ ok: false, error: 'UNSUPPORTED_ON_RENDER' });
    }
    const vars = req.body?.vars;
    if (!vars || typeof vars !== 'object' || Array.isArray(vars)) {
      return res.status(400).json({ ok: false, error: 'INVALID_VARS_PAYLOAD' });
    }

    const updates = [];
    for (const [k, rawVal] of Object.entries(vars)) {
      if (!ALLOWED_SEPAY_SYNC_ENV_KEYS.has(k)) {
        return res.status(400).json({ ok: false, error: 'DISALLOWED_ENV_KEY', key: k });
      }
      if (typeof rawVal !== 'string' && !(typeof rawVal === 'number' && Number.isFinite(rawVal))) {
        return res.status(400).json({ ok: false, error: 'INVALID_ENV_VALUE', key: k });
      }
      const rawStr = String(rawVal);
      if (/[\r\n\0]/.test(rawStr)) {
        return res.status(400).json({ ok: false, error: 'INVALID_ENV_VALUE', key: k });
      }
      const val = rawStr.trim();
      if (!val || val.length > 512) {
        return res.status(400).json({ ok: false, error: 'INVALID_ENV_VALUE', key: k });
      }
      if (k === 'SEPAY_BOTGHOST_WEBHOOK_URL' && !isValidHttpUrl(val)) {
        return res.status(400).json({ ok: false, error: 'INVALID_ENV_VALUE', key: k });
      }
      const formattedLine = formatEnvLine(k, val);
      if (!formattedLine) {
        return res.status(400).json({ ok: false, error: 'INVALID_ENV_VALUE', key: k });
      }
      updates.push([k, val, formattedLine]);
    }
    if (updates.length === 0) {
      return res.status(400).json({ ok: false, error: 'EMPTY_UPDATES' });
    }

    try {
      const targetEnvPath = testEnvFilePathOverride
        || envFilePath
        || path.join(projectRoot || process.cwd(), '.env');
      const raw = fs.existsSync(targetEnvPath) ? fs.readFileSync(targetEnvPath, 'utf8') : '';
      const lines = raw ? raw.split(/\r?\n/) : [];
      for (const [k, , nextLine] of updates) {
        let replaced = false;
        for (let i = 0; i < lines.length; i += 1) {
          if (lines[i].startsWith(`${k}=`)) {
            if (!replaced) {
              lines[i] = nextLine;
              replaced = true;
            } else {
              lines.splice(i, 1);
              i -= 1;
            }
          }
        }
        if (!replaced) {
          lines.push(nextLine);
        }
      }
      const cleanOut = `${lines.join('\n').replace(/\n+$/, '')}\n`;
      fs.writeFileSync(targetEnvPath, cleanOut, 'utf8');
      for (const [k, val] of updates) {
        process.env[k] = val;
      }
      return res.status(200).json({
        ok: true,
        success: true,
        nodeRole: String(process.env.NODE_ROLE || '').trim().toLowerCase() || 'unknown',
        updated_keys: updates.map(([k]) => k),
        live_applied: true,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: 'SYNC_SEPAY_ENV_FAILED',
        message: err?.message || 'UNKNOWN',
      });
    }
  });
}
