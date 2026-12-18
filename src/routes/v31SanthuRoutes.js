/**
 * src/routes/v31SanthuRoutes.js
 * Express router mounted at `/api/v31` for SuMi Ver 3.1 `/santhu` Active 24/7 Pet PvE:
 *  - GET  /api/v31/santhu/hub/:userId
 *  - POST /api/v31/santhu/hunt
 *  - POST /api/v31/santhu/alpha-reply
 *  - GET  /api/v31/santhu/codex/:userId
 *  - POST /api/v31/santhu/furnace
 *  - POST /api/v31/santhu/lure
 *  - POST /api/v31/santhu/bounty
 *
 * Security & BotGhost conventions match `src/routes/v30EconomyRoutes.js`:
 *  - Rejects unresolved `{var}` / BotGhost template variables with HTTP 400
 *  - Enforces `requireBackendApiKey` (`x-api-key`, `timingSafeEqual`, fail-closed Option B)
 *  - Enforces `requireUpdateAck` middleware
 *  - Sanitizes internal DB errors & supports `?bg=1` BotGhost mode
 */

import crypto from 'node:crypto';
import express from 'express';
import { isUnresolvedBotGhostVar } from '../services/profileService.js';
import {
  getSanthuHub,
  runSanthuHunt,
  resolveAlphaAmbush,
  getSanthuCodex,
  craftSoulFurnace,
  buySanthuLure,
  acceptSanthuBounty,
} from '../services/santhuService.js';
import { em, uiEm } from '../config/emojiHelper.js';

const PUBLIC_DB_ERROR_FALLBACK = 'Hệ thống dữ liệu đang đồng bộ hoặc bận tạm thời, đạo hữu vui lòng thử lại sau ít giây nhé!';
const INTERNAL_DB_ERR_RE = /(?:violates foreign key|duplicate key value|relation\s+(?:"[^"]+"|[\w.]+)\s+does not exist|column\s+(?:"[^"]+"|[\w.]+)|PGRST\d+|invalid input syntax|syntax error at or near|ReferenceError:|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|rpc_adjust_user_lt)/i;
const SAFE_HTTP_5XX_ERROR_CODE_RE = /^[A-Z0-9_]{3,48}$/;
const GENERIC_TEMPLATE_VAR_RE = /^\{[a-zA-Z0-9_.-]+\}$/;
const OPTIONAL_DISPLAY_PARAM_KEYS = new Set(['username', 'displayName', 'display_name']);

function sanitizeMsg(raw) {
  if (typeof raw !== 'string') return '';
  return INTERNAL_DB_ERR_RE.test(raw) ? PUBLIC_DB_ERROR_FALLBACK : raw;
}

function isUnresolvedTemplateScalar(val) {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  return isUnresolvedBotGhostVar(trimmed) || GENERIC_TEMPLATE_VAR_RE.test(trimmed);
}

function findUnresolvedTemplateVar(req) {
  const buckets = [
    ['params', req.params],
    ['query', req.query],
    ['body', req.body],
  ];
  for (const [scope, obj] of buckets) {
    if (!obj || typeof obj !== 'object') continue;
    for (const [key, val] of Object.entries(obj)) {
      if (scope !== 'params' && OPTIONAL_DISPLAY_PARAM_KEYS.has(key)) continue;
      if (typeof val === 'string' && isUnresolvedTemplateScalar(val)) {
        return `${scope}.${key}`;
      }
    }
  }
  return null;
}

function cleanScalar(val) {
  if (val === undefined || val === null) return null;
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed && !isUnresolvedTemplateScalar(trimmed)) return trimmed;
  }
  return null;
}

function pickParam(...candidates) {
  for (const c of candidates) {
    const clean = cleanScalar(c);
    if (clean !== null) return clean;
  }
  return null;
}

function shouldFailClosedWhenApiKeyUnset() {
  const nodeEnv = String(process.env.NODE_ENV || '').trim().toLowerCase();
  if (nodeEnv === 'test' || String(process.env.ALLOW_UNAUTH_LOCAL_TEST || '').trim() === '1') {
    return false;
  }
  if (Boolean(process.env.RENDER) || String(process.env.REQUIRE_BACKEND_API_KEY || '').trim() === '1') {
    return true;
  }
  const nodeRole = String(process.env.NODE_ROLE || '').trim().toLowerCase();
  if (nodeRole === 'legacy' || nodeRole === 'tuf') {
    return false;
  }
  return nodeEnv === 'production';
}

function requireBackendApiKey(req, res, next) {
  const configuredKey = String(process.env.BACKEND_API_KEY || '').trim();
  if (!configuredKey) {
    if (!shouldFailClosedWhenApiKeyUnset()) return next();
    res.set('Cache-Control', 'no-store');
    const errTitle = `${uiEm('ui_warn', '[!]')} LỖI CẤU HÌNH XÁC THỰC`;
    const errDesc = 'Máy chủ chưa cấu hình khóa xác thực BACKEND_API_KEY.';
    return res.status(503).json({
      ok: false,
      success: false,
      status: 503,
      error: 'BACKEND_API_KEY_NOT_CONFIGURED',
      title: errTitle,
      description: errDesc,
      message: errDesc,
      footer: 'SuMi Family • Ver 3.1',
      top_text: `## ${errTitle}`,
      body_text: errDesc,
      color: '#ef4444',
      update_required: 'false',
      needs_update_ack: 'false',
      update_title: '',
      update_description: '',
    });
  }

  const provided = String(req.headers['x-api-key'] || req.query?.api_key || '');
  const a = Buffer.from(configuredKey, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.set('Cache-Control', 'no-store');
    const errTitle = `${uiEm('ui_warn', '[!]')} LỖI XÁC THỰC`;
    const errDesc = 'Thiếu hoặc sai khóa xác thực x-api-key.';
    return res.status(401).json({
      ok: false,
      success: false,
      status: 401,
      error: 'Unauthorized',
      title: errTitle,
      description: errDesc,
      message: errDesc,
      footer: 'SuMi Family • Ver 3.1',
      top_text: `## ${errTitle}`,
      body_text: errDesc,
      color: '#ef4444',
      update_required: 'false',
      needs_update_ack: 'false',
      update_title: '',
      update_description: '',
    });
  }
  return next();
}

function sendV31BotGhostJson(req, res, result, defaults = {}) {
  res.set('Cache-Control', 'no-store');
  const safeRes = result && typeof result === 'object'
    ? { ...result }
    : { ok: false, success: false, status: 500, error: 'INTERNAL_ERROR', message: PUBLIC_DB_ERROR_FALLBACK };
  const rawStatus = Number(safeRes.status || 200);
  if (rawStatus >= 500 && safeRes.error !== undefined && safeRes.error !== null) {
    const rawCode = String(safeRes.error).trim();
    safeRes.error = (SAFE_HTTP_5XX_ERROR_CODE_RE.test(rawCode) && !INTERNAL_DB_ERR_RE.test(rawCode))
      ? rawCode
      : 'INTERNAL_ERROR';
  }
  const isOk = Boolean(safeRes.ok ?? safeRes.success);
  const safeTitle = sanitizeMsg(
    safeRes.title || (isOk ? (defaults.ok || `${em('ma_hon_tinh', '*')} THAO TÁC THÀNH CÔNG`) : (defaults.err || `${uiEm('ui_warn', '[!]')} THAO TÁC CHƯA THÀNH CÔNG`)),
  );
  const safeDesc = sanitizeMsg(safeRes.description || safeRes.message || '');
  const safeMsg = sanitizeMsg(safeRes.message || safeRes.description || '');
  const rawFooter =
    typeof safeRes.footer === 'string'
      ? safeRes.footer
      : (safeRes.footer?.text || safeRes.embed?.footer?.text || safeRes.embeds?.[0]?.footer?.text || '');
  const safeFooter = sanitizeMsg(rawFooter).trim() || 'SuMi Family • Ver 3.1 Săn Thú 24/7';
  const safeColor = safeRes.color || (isOk ? (defaults.okColor || '#6366f1') : '#ef4444');

  const safeEmbed = safeRes.embed && typeof safeRes.embed === 'object'
    ? {
        ...safeRes.embed,
        title: sanitizeMsg(safeRes.embed.title || safeTitle),
        description: sanitizeMsg(safeRes.embed.description || safeDesc),
        color: safeRes.embed.color || safeColor,
        footer: { text: safeFooter },
      }
    : {
        title: safeTitle,
        description: safeDesc,
        color: safeColor,
        footer: { text: safeFooter },
      };

  const enriched = {
    ...safeRes,
    ok: isOk,
    success: isOk,
    update_required: String(safeRes.update_required || 'false'),
    needs_update_ack: String(safeRes.needs_update_ack || 'false'),
    title: safeTitle,
    description: safeDesc,
    message: safeMsg || safeDesc,
    footer: safeFooter,
    thumbnail_url: typeof safeRes.thumbnail_url === 'string'
      ? safeRes.thumbnail_url
      : (safeEmbed?.thumbnail?.url || ''),
    top_text: sanitizeMsg(safeRes.top_text || `## ${safeTitle}`),
    body_text: sanitizeMsg(safeRes.body_text || safeDesc || safeMsg || safeTitle),
    color: safeColor,
    embed: safeEmbed,
    embeds: Array.isArray(safeRes.embeds) && safeRes.embeds.length > 0 ? safeRes.embeds : [safeEmbed],
    components_meta: safeRes.components_meta && typeof safeRes.components_meta === 'object' ? safeRes.components_meta : {},
  };

  const isBg = String(req.query?.bg || '').trim() === '1';
  const httpStatus = isBg && rawStatus >= 400 && rawStatus < 500 ? 200 : rawStatus;
  return res.status(httpStatus).json(enriched);
}

function rejectUnresolvedBotGhostVars(req, res, next) {
  const badField = findUnresolvedTemplateVar(req);
  if (badField) {
    return sendV31BotGhostJson(req, res, {
      ok: false,
      success: false,
      status: 400,
      error: 'UNRESOLVED_BOTGHOST_VAR',
      title: `${uiEm('ui_warn', '[!]')} THAM SỐ CHƯA ĐƯỢC GIẢI MÃ`,
      description: `• Phát hiện biến mẫu chưa được giải mã ở trường \`${badField}\`. Vui lòng thử gọi lại lệnh.`,
      color: '#ef4444',
    });
  }
  return next();
}

function sendV31CatchError(req, res, errorCode, _err, errTitle) {
  return sendV31BotGhostJson(req, res, {
    ok: false,
    success: false,
    status: 500,
    error: errorCode,
    message: PUBLIC_DB_ERROR_FALLBACK,
    description: PUBLIC_DB_ERROR_FALLBACK,
    footer: 'SuMi Family • Ver 3.1',
  }, { err: errTitle || `${uiEm('ui_warn', '[!]')} LỖI HỆ THỐNG` });
}

export function createV31SanthuRouter({ requireUpdateAck } = {}) {
  const router = express.Router();
  const updateAckMw = typeof requireUpdateAck === 'function'
    ? requireUpdateAck
    : (_req, _res, next) => next();

  // 1. GET /api/v31/santhu/hub/:userId (+ optional query fallback)
  const handleSanthuHub = async (req, res) => {
    try {
      const uid = pickParam(req.params?.userId, req.query?.userId, req.query?.user_id);
      const username = pickParam(req.query?.username, req.query?.displayName, req.query?.display_name);
      const result = await getSanthuHub(uid, { username });
      return sendV31BotGhostJson(req, res, result, {
        ok: `${em('ma_hon_tinh', '*')} BẢNG SĂN THÚ 24/7`,
        err: `${uiEm('ui_warn', '[!]')} KHÔNG THỂ MỞ BẢNG SĂN THÚ`,
        okColor: '#6366f1',
      });
    } catch (err) {
      console.error('[V31] GET /api/v31/santhu/hub error:', err?.message || 'UNKNOWN');
      return sendV31CatchError(req, res, 'SANTHU_HUB_FAILED', err, `${uiEm('ui_warn', '[!]')} KHÔNG THỂ MỞ BẢNG SĂN THÚ`);
    }
  };
  router.get('/santhu/hub', requireBackendApiKey, rejectUnresolvedBotGhostVars, updateAckMw, handleSanthuHub);
  router.get('/santhu/hub/:userId', requireBackendApiKey, rejectUnresolvedBotGhostVars, updateAckMw, handleSanthuHub);

  // 2. POST /api/v31/santhu/hunt
  router.post('/santhu/hunt', requireBackendApiKey, rejectUnresolvedBotGhostVars, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      let zoneKey = pickParam(b.zoneKey, b.zone_key, b.zone, b.khu_vuc);
      let tier = pickParam(b.tier, b.tang);
      const selection = pickParam(b.selection, b.huntSelection, b.hunt_selection);
      if (selection) {
        if (/^tier:[123]$/i.test(selection)) {
          if (!tier) tier = selection.slice(5);
        } else if (!zoneKey) {
          zoneKey = selection;
        }
      }
      const result = await runSanthuHunt(uid, { zoneKey, tier });
      return sendV31BotGhostJson(req, res, result, {
        ok: `${em('ma_hon_tinh', '*')} SĂN THÚ THÀNH CÔNG`,
        err: `${uiEm('ui_warn', '[!]')} KHÔNG THỂ ĐI SĂN THÚ`,
        okColor: '#6366f1',
      });
    } catch (err) {
      console.error('[V31] POST /api/v31/santhu/hunt error:', err?.message || 'UNKNOWN');
      return sendV31CatchError(req, res, 'SANTHU_HUNT_FAILED', err, `${uiEm('ui_warn', '[!]')} KHÔNG THỂ ĐI SĂN THÚ`);
    }
  });

  // 3. POST /api/v31/santhu/alpha-reply
  router.post('/santhu/alpha-reply', requireBackendApiKey, rejectUnresolvedBotGhostVars, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const action = pickParam(b.action, b.choice, b.hanh_dong, b.chieu);
      const rawResponseMs = b.responseMs ?? b.response_ms;
      const responseMs = rawResponseMs !== undefined && rawResponseMs !== null && rawResponseMs !== ''
        ? Number(rawResponseMs)
        : undefined;
      const result = await resolveAlphaAmbush(uid, { action, responseMs });
      return sendV31BotGhostJson(req, res, result, {
        ok: `${em('santhu_omen', '*')} XỬ LÝ ALPHA ĐỘT KÍCH`,
        err: `${uiEm('ui_warn', '[!]')} KHÔNG THỂ XỬ LÝ ALPHA`,
        okColor: '#10b981',
      });
    } catch (err) {
      console.error('[V31] POST /api/v31/santhu/alpha-reply error:', err?.message || 'UNKNOWN');
      return sendV31CatchError(req, res, 'SANTHU_ALPHA_REPLY_FAILED', err, `${uiEm('ui_warn', '[!]')} KHÔNG THỂ XỬ LÝ ALPHA`);
    }
  });

  // 4. GET /api/v31/santhu/codex/:userId
  const handleSanthuCodex = async (req, res) => {
    try {
      const uid = pickParam(req.params?.userId, req.query?.userId, req.query?.user_id);
      const result = await getSanthuCodex(uid);
      return sendV31BotGhostJson(req, res, result, {
        ok: `${em('ma_hon_tinh', '*')} ĐỒ GIÁM MA THÚ`,
        err: `${uiEm('ui_warn', '[!]')} KHÔNG THỂ MỞ ĐỒ GIÁM MA THÚ`,
        okColor: '#8b5cf6',
      });
    } catch (err) {
      console.error('[V31] GET /api/v31/santhu/codex error:', err?.message || 'UNKNOWN');
      return sendV31CatchError(req, res, 'SANTHU_CODEX_FAILED', err, `${uiEm('ui_warn', '[!]')} KHÔNG THỂ MỞ ĐỒ GIÁM MA THÚ`);
    }
  };
  router.get('/santhu/codex', requireBackendApiKey, rejectUnresolvedBotGhostVars, updateAckMw, handleSanthuCodex);
  router.get('/santhu/codex/:userId', requireBackendApiKey, rejectUnresolvedBotGhostVars, updateAckMw, handleSanthuCodex);

  // 5. POST /api/v31/santhu/furnace
  router.post('/santhu/furnace', requireBackendApiKey, rejectUnresolvedBotGhostVars, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const recipeId = pickParam(b.recipeId, b.recipe_id, b.itemId, b.item_id, b.cong_thuc);
      const qtyRaw = pickParam(b.qty, b.quantity, b.so_luong);
      const qty = qtyRaw !== null ? Number(qtyRaw) : 1;
      const result = await craftSoulFurnace(uid, { recipeId, qty });
      return sendV31BotGhostJson(req, res, result, {
        ok: `${em('ma_hon_tinh', '*')} TINH LUYỆN LÒ HỒN TINH THÀNH CÔNG`,
        err: `${uiEm('ui_warn', '[!]')} KHÔNG THỂ ĐỔI TẠI LÒ HỒN TINH`,
        okColor: '#10b981',
      });
    } catch (err) {
      console.error('[V31] POST /api/v31/santhu/furnace error:', err?.message || 'UNKNOWN');
      return sendV31CatchError(req, res, 'SANTHU_FURNACE_FAILED', err, `${uiEm('ui_warn', '[!]')} KHÔNG THỂ ĐỔI TẠI LÒ HỒN TINH`);
    }
  });

  // 6. POST /api/v31/santhu/lure
  router.post('/santhu/lure', requireBackendApiKey, rejectUnresolvedBotGhostVars, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const zoneKey = pickParam(b.zoneKey, b.zone_key, b.zone, b.khu_vuc);
      const result = await buySanthuLure(uid, { zoneKey });
      return sendV31BotGhostJson(req, res, result, {
        ok: `${em('santhu_lure', '*')} ĐỐT HƯƠNG DỤ THÚ LINH THÀNH CÔNG`,
        err: `${uiEm('ui_warn', '[!]')} KHÔNG THỂ MUA HƯƠNG DỤ`,
        okColor: '#10b981',
      });
    } catch (err) {
      console.error('[V31] POST /api/v31/santhu/lure error:', err?.message || 'UNKNOWN');
      return sendV31CatchError(req, res, 'SANTHU_LURE_FAILED', err, `${uiEm('ui_warn', '[!]')} KHÔNG THỂ MUA HƯƠNG DỤ`);
    }
  });

  // 7. POST /api/v31/santhu/bounty
  router.post('/santhu/bounty', requireBackendApiKey, rejectUnresolvedBotGhostVars, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const tier = pickParam(b.tier, b.hang, b.bountyTier, b.bounty_tier) || 'normal';
      const result = await acceptSanthuBounty(uid, { tier });
      return sendV31BotGhostJson(req, res, result, {
        ok: `${em('santhu_bounty', '*')} NHẬN LỆNH TRUY NÃ THÀNH CÔNG`,
        err: `${uiEm('ui_warn', '[!]')} KHÔNG THỂ NHẬN LỆNH TRUY NÃ`,
        okColor: '#d97706',
      });
    } catch (err) {
      console.error('[V31] POST /api/v31/santhu/bounty error:', err?.message || 'UNKNOWN');
      return sendV31CatchError(req, res, 'SANTHU_BOUNTY_FAILED', err, `${uiEm('ui_warn', '[!]')} KHÔNG THỂ NHẬN LỆNH TRUY NÃ`);
    }
  });

  return router;
}

const v31SanthuRoutes = createV31SanthuRouter();
export default v31SanthuRoutes;
