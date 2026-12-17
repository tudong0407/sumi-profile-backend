/**
 * src/routes/v30EconomyRoutes.js
 * Express router mounted at `/api/v30` for SuMi Ver 3.0 Economy Modes:
 *  - Task 4 Daily LT Modes (`Lv.1+`, `0 LT` capital, hard `1.350x` internal cap, `0%` external Role `%LT`):
 *      - GET  /api/v30/truytinh/hub/:userId
 *      - POST /api/v30/truytinh/observe
 *      - POST /api/v30/truytinh/claim-jar
 *      - POST /api/v30/truytinh/upgrade-tool
 *      - GET  /api/v30/batdiep/hub/:userId
 *      - POST /api/v30/batdiep/catch
 *      - POST /api/v30/batdiep/claim-chime
 *      - POST /api/v30/batdiep/upgrade-net
 *  - Task 5 Heavy Investment LT Modes (`Lv.45+` / `Lv.75+`, hard `1.250x` cap, `0%` external Role `%LT`, 100% principal safety):
 *      - GET  /api/v30/thuongdoan/hub/:userId
 *      - POST /api/v30/thuongdoan/upgrade
 *      - POST /api/v30/thuongdoan/dispatch
 *      - POST /api/v30/thuongdoan/resolve-event
 *      - POST /api/v30/thuongdoan/claim
 *      - GET  /api/v30/tulong/hub/:userId
 *      - POST /api/v30/tulong/upgrade
 *      - POST /api/v30/tulong/activate
 *      - POST /api/v30/tulong/stabilize
 *      - POST /api/v30/tulong/harvest
 */

import crypto from 'node:crypto';
import express from 'express';
import { isUnresolvedBotGhostVar } from '../services/profileService.js';
import {
  getTruytinhHub,
  observeTruytinh,
  claimTruytinhJar,
  upgradeTruytinhTool,
} from '../services/truytinhService.js';
import {
  getBatdiepHub,
  catchBatdiep,
  claimBatdiepChime,
  upgradeBatdiepNet,
} from '../services/batdiepService.js';
import {
  getThuongdoanHub,
  upgradeThuongdoanShip,
  dispatchThuongdoanVoyage,
  resolveThuongdoanEvent,
  claimThuongdoanVoyage,
} from '../services/thuongdoanService.js';
import {
  getTulongHub,
  upgradeTulongArray,
  activateTulongArray,
  stabilizeTulongArray,
  harvestTulongArray,
} from '../services/tulongService.js';
import { em, uiEm } from '../config/emojiHelper.js';

const PUBLIC_DB_ERROR_FALLBACK = 'Hệ thống dữ liệu đang đồng bộ hoặc bận tạm thời, đạo hữu vui lòng thử lại sau ít giây nhé!';
const INTERNAL_DB_ERR_RE = /(?:violates foreign key|duplicate key value|relation\s+(?:"[^"]+"|[\w.]+)\s+does not exist|column\s+(?:"[^"]+"|[\w.]+)|PGRST\d+|invalid input syntax|syntax error at or near|ReferenceError:|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|rpc_adjust_user_lt)/i;
const SAFE_HTTP_5XX_ERROR_CODE_RE = /^[A-Z0-9_]{3,48}$/;

function sanitizeMsg(raw) {
  if (typeof raw !== 'string') return '';
  return INTERNAL_DB_ERR_RE.test(raw) ? PUBLIC_DB_ERROR_FALLBACK : raw;
}

function cleanScalar(val) {
  if (val === undefined || val === null) return null;
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed && !isUnresolvedBotGhostVar(trimmed)) return trimmed;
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
    const errTitle = `${uiEm('ui_warn')} LỖI CẤU HÌNH XÁC THỰC`;
    const errDesc = 'Máy chủ chưa cấu hình khóa xác thực BACKEND_API_KEY.';
    return res.status(503).json({
      success: false,
      status: 503,
      error: 'BACKEND_API_KEY_NOT_CONFIGURED',
      title: errTitle,
      description: errDesc,
      message: errDesc,
      footer: 'SuMi Family • Ver 3.0',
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
    const errTitle = `${uiEm('ui_warn')} LỖI XÁC THỰC`;
    const errDesc = 'Thiếu hoặc sai khóa xác thực x-api-key.';
    return res.status(401).json({
      success: false,
      status: 401,
      error: 'Unauthorized',
      title: errTitle,
      description: errDesc,
      message: errDesc,
      footer: 'SuMi Family • Ver 3.0',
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

function sendV30BotGhostJson(req, res, result, defaults = {}) {
  res.set('Cache-Control', 'no-store');
  const safeRes = result && typeof result === 'object'
    ? { ...result }
    : { success: false, status: 500, error: 'INTERNAL_ERROR', message: PUBLIC_DB_ERROR_FALLBACK };
  const rawStatus = Number(safeRes.status || 200);
  if (rawStatus >= 500 && safeRes.error !== undefined && safeRes.error !== null) {
    const rawCode = String(safeRes.error).trim();
    safeRes.error = (SAFE_HTTP_5XX_ERROR_CODE_RE.test(rawCode) && !INTERNAL_DB_ERR_RE.test(rawCode))
      ? rawCode
      : 'INTERNAL_ERROR';
  }
  const isOk = Boolean(safeRes.success);
  const safeTitle = sanitizeMsg(
    safeRes.title || (isOk ? (defaults.ok || `${em('su_realm_star', '*')} THAO TÁC THÀNH CÔNG`) : (defaults.err || `${uiEm('ui_warn')} THAO TÁC CHƯA THÀNH CÔNG`)),
  );
  const safeDesc = sanitizeMsg(safeRes.description || safeRes.message || '');
  const safeMsg = sanitizeMsg(safeRes.message || safeRes.description || '');
  const rawFooter =
    typeof safeRes.footer === 'string'
      ? safeRes.footer
      : (safeRes.footer?.text || safeRes.embeds?.[0]?.footer?.text || '');
  const safeFooter = sanitizeMsg(rawFooter).trim() || 'SuMi Family • Ver 3.0';

  const enriched = {
    ...safeRes,
    update_required: String(safeRes.update_required || 'false'),
    needs_update_ack: String(safeRes.needs_update_ack || 'false'),
    title: safeTitle,
    description: safeDesc,
    message: safeMsg || safeDesc,
    footer: safeFooter,
    top_text: sanitizeMsg(safeRes.top_text || `## ${safeTitle}`),
    body_text: sanitizeMsg(safeRes.body_text || safeDesc || safeMsg || safeTitle),
    color: safeRes.color || (isOk ? (defaults.okColor || '#6366f1') : '#ef4444'),
  };

  const isBg = String(req.query?.bg || '').trim() === '1';
  const httpStatus = isBg && rawStatus >= 400 && rawStatus < 500 ? 200 : rawStatus;
  return res.status(httpStatus).json(enriched);
}

function sendV30CatchError(req, res, errorCode, _err, errTitle) {
  return sendV30BotGhostJson(req, res, {
    success: false,
    status: 500,
    error: errorCode,
    message: PUBLIC_DB_ERROR_FALLBACK,
    description: PUBLIC_DB_ERROR_FALLBACK,
    footer: 'SuMi Family • Ver 3.0',
  }, { err: errTitle || `${uiEm('ui_warn')} LỖI HỆ THỐNG` });
}

export function createV30EconomyRouter({ requireUpdateAck } = {}) {
  const router = express.Router();
  const updateAckMw = typeof requireUpdateAck === 'function'
    ? requireUpdateAck
    : (_req, _res, next) => next();

  // =========================================================================
  // 1. /truytinh — « QUAN TINH TRÍCH NGUYỆT » (Lv.1+, 0 LT capital)
  // =========================================================================
  const handleTruytinhHub = async (req, res) => {
    try {
      const uid = pickParam(req.params?.userId, req.query?.userId, req.query?.user_id);
      const username = pickParam(req.query?.username, req.query?.displayName, req.query?.display_name);
      const result = await getTruytinhHub(uid, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('su_realm_star', '*')} QUAN TINH TRÍCH NGUYỆT`,
        err: `${uiEm('ui_warn')} KHÔNG THỂ MỞ ĐÀI QUAN TINH`,
        okColor: '#6366f1',
      });
    } catch (err) {
      console.error('[V30] GET /api/v30/truytinh/hub error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'TRUYTINH_HUB_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ MỞ ĐÀI QUAN TINH`);
    }
  };
  router.get('/truytinh/hub', requireBackendApiKey, updateAckMw, handleTruytinhHub);
  router.get('/truytinh/hub/:userId', requireBackendApiKey, updateAckMw, handleTruytinhHub);

  router.post('/truytinh/observe', requireBackendApiKey, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const action = pickParam(b.action, b.hanh_dong, b.dong_tac);
      const username = pickParam(b.username, b.displayName, b.display_name);
      const result = await observeTruytinh(uid, action, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('su_realm_star', '*')} QUAN TINH THÀNH CÔNG`,
        err: `${uiEm('ui_warn')} KHÔNG THỂ QUAN TINH`,
        okColor: '#6366f1',
      });
    } catch (err) {
      console.error('[V30] POST /api/v30/truytinh/observe error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'TRUYTINH_OBSERVE_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ QUAN TINH`);
    }
  });

  router.post('/truytinh/claim-jar', requireBackendApiKey, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const username = pickParam(b.username, b.displayName, b.display_name);
      const result = await claimTruytinhJar(uid, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('su_realm_star', '*')} THU BÌNH LƯU LY THÀNH CÔNG`,
        err: `${uiEm('ui_warn')} CHƯA THỂ THU BÌNH LƯU LY`,
        okColor: '#10b981',
      });
    } catch (err) {
      console.error('[V30] POST /api/v30/truytinh/claim-jar error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'TRUYTINH_CLAIM_JAR_FAILED', err, `${uiEm('ui_warn')} CHƯA THỂ THU BÌNH LƯU LY`);
    }
  });

  router.post('/truytinh/upgrade-tool', requireBackendApiKey, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const username = pickParam(b.username, b.displayName, b.display_name);
      const result = await upgradeTruytinhTool(uid, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('su_realm_star', '*')} NÂNG CẤP KÍNH TINH BÀN THÀNH CÔNG`,
        err: `${uiEm('ui_warn')} KHÔNG THỂ NÂNG CẤP KÍNH TINH BÀN`,
        okColor: '#10b981',
      });
    } catch (err) {
      console.error('[V30] POST /api/v30/truytinh/upgrade-tool error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'TRUYTINH_UPGRADE_TOOL_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ NÂNG CẤP KÍNH TINH BÀN`);
    }
  });

  // =========================================================================
  // 2. /batdiep — « BÁCH HOA BỘ ĐIỆP » (Lv.1+, 0 LT capital)
  // =========================================================================
  const handleBatdiepHub = async (req, res) => {
    try {
      const uid = pickParam(req.params?.userId, req.query?.userId, req.query?.user_id);
      const username = pickParam(req.query?.username, req.query?.displayName, req.query?.display_name);
      const result = await getBatdiepHub(uid, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('su_sakura', '*')} BÁCH HOA BỘ ĐIỆP`,
        err: `${uiEm('ui_warn')} KHÔNG THỂ MỞ VƯỜN BÁCH HOA`,
        okColor: '#ec4899',
      });
    } catch (err) {
      console.error('[V30] GET /api/v30/batdiep/hub error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'BATDIEP_HUB_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ MỞ VƯỜN BÁCH HOA`);
    }
  };
  router.get('/batdiep/hub', requireBackendApiKey, updateAckMw, handleBatdiepHub);
  router.get('/batdiep/hub/:userId', requireBackendApiKey, updateAckMw, handleBatdiepHub);

  router.post('/batdiep/catch', requireBackendApiKey, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const action = pickParam(b.action, b.hanh_dong, b.dong_tac);
      const username = pickParam(b.username, b.displayName, b.display_name);
      const result = await catchBatdiep(uid, action, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('su_sakura', '*')} CHIẾT LINH MẬT THÀNH CÔNG`,
        err: `${uiEm('ui_warn')} KHÔNG THỂ BẮT ĐƯỢC LINH ĐIỆP`,
        okColor: '#ec4899',
      });
    } catch (err) {
      console.error('[V30] POST /api/v30/batdiep/catch error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'BATDIEP_CATCH_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ BẮT ĐƯỢC LINH ĐIỆP`);
    }
  });

  router.post('/batdiep/claim-chime', requireBackendApiKey, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const slot = pickParam(b.slot, b.chuong) || 'all';
      const username = pickParam(b.username, b.displayName, b.display_name);
      const result = await claimBatdiepChime(uid, { slot, username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('su_sakura', '*')} THU CHUÔNG GIÓ THÀNH CÔNG`,
        err: `${uiEm('ui_warn')} CHƯA THỂ THU CHUÔNG GIÓ`,
        okColor: '#10b981',
      });
    } catch (err) {
      console.error('[V30] POST /api/v30/batdiep/claim-chime error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'BATDIEP_CLAIM_CHIME_FAILED', err, `${uiEm('ui_warn')} CHƯA THỂ THU CHUÔNG GIÓ`);
    }
  });

  router.post('/batdiep/upgrade-net', requireBackendApiKey, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const username = pickParam(b.username, b.displayName, b.display_name);
      const result = await upgradeBatdiepNet(uid, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('su_sakura', '*')} NÂNG CẤP VỢT TƠ TIÊN THÀNH CÔNG`,
        err: `${uiEm('ui_warn')} KHÔNG THỂ NÂNG CẤP VỢT TƠ TIÊN`,
        okColor: '#10b981',
      });
    } catch (err) {
      console.error('[V30] POST /api/v30/batdiep/upgrade-net error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'BATDIEP_UPGRADE_NET_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ NÂNG CẤP VỢT TƠ TIÊN`);
    }
  });

  // =========================================================================
  // 3. /thuongdoan — « VÂN HẢI TIÊN CHU THƯƠNG ĐOÀN » (Lv.45+, Heavy CapEx)
  // =========================================================================
  const handleThuongdoanHub = async (req, res) => {
    try {
      const uid = pickParam(req.params?.userId, req.query?.userId, req.query?.user_id);
      const username = pickParam(req.query?.username, req.query?.displayName, req.query?.display_name);
      const result = await getThuongdoanHub(uid, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('ui_compass_dir', '*')} VÂN HẢI TIÊN CHU THƯƠNG ĐOÀN`,
        err: `${uiEm('ui_warn')} KHÔNG THỂ MỞ BẾN THƯƠNG ĐOÀN`,
        okColor: '#d97706',
      });
    } catch (err) {
      console.error('[V30] GET /api/v30/thuongdoan/hub error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'THUONGDOAN_HUB_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ MỞ BẾN THƯƠNG ĐOÀN`);
    }
  };
  router.get('/thuongdoan/hub', requireBackendApiKey, updateAckMw, handleThuongdoanHub);
  router.get('/thuongdoan/hub/:userId', requireBackendApiKey, updateAckMw, handleThuongdoanHub);

  router.post('/thuongdoan/upgrade', requireBackendApiKey, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const username = pickParam(b.username, b.displayName, b.display_name);
      const result = await upgradeThuongdoanShip(uid, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('dao_ap_crest', '*')} NÂNG CẤP TIÊN CHU THÀNH CÔNG`,
        err: `${uiEm('ui_warn')} KHÔNG THỂ NÂNG CẤP TIÊN CHU`,
        okColor: '#10b981',
      });
    } catch (err) {
      console.error('[V30] POST /api/v30/thuongdoan/upgrade error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'THUONGDOAN_UPGRADE_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ NÂNG CẤP TIÊN CHU`);
    }
  });

  router.post('/thuongdoan/dispatch', requireBackendApiKey, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const routeId = pickParam(b.routeId, b.route_id, b.tuyen, b.route);
      const captainPetId = pickParam(b.captainPetId, b.captain_pet_id, b.petId, b.pet_id);
      const username = pickParam(b.username, b.displayName, b.display_name);
      const result = await dispatchThuongdoanVoyage(uid, { routeId, captainPetId }, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('ui_compass_dir', '*')} XUẤT BẾN THƯƠNG ĐOÀN THÀNH CÔNG`,
        err: `${uiEm('ui_warn')} KHÔNG THỂ XUẤT BẾN THƯƠNG ĐOÀN`,
        okColor: '#d97706',
      });
    } catch (err) {
      console.error('[V30] POST /api/v30/thuongdoan/dispatch error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'THUONGDOAN_DISPATCH_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ XUẤT BẾN THƯƠNG ĐOÀN`);
    }
  });

  router.post('/thuongdoan/resolve-event', requireBackendApiKey, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const choice = pickParam(b.choice, b.action, b.lua_chon, b.hanh_dong);
      const username = pickParam(b.username, b.displayName, b.display_name);
      const result = await resolveThuongdoanEvent(uid, { choice }, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('su_el_loi', '*')} XỬ LÝ SỰ KIỆN THƯƠNG ĐOÀN THÀNH CÔNG`,
        err: `${uiEm('ui_warn')} KHÔNG THỂ XỬ LÝ SỰ KIỆN`,
        okColor: '#10b981',
      });
    } catch (err) {
      console.error('[V30] POST /api/v30/thuongdoan/resolve-event error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'THUONGDOAN_RESOLVE_EVENT_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ XỬ LÝ SỰ KIỆN`);
    }
  });

  router.post('/thuongdoan/claim', requireBackendApiKey, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const username = pickParam(b.username, b.displayName, b.display_name);
      const result = await claimThuongdoanVoyage(uid, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('dungeon_chest_buff', '*')} QUYẾT TOÁN THƯƠNG ĐOÀN THÀNH CÔNG`,
        err: `${uiEm('ui_warn')} CHƯA THỂ QUYẾT TOÁN THƯƠNG ĐOÀN`,
        okColor: '#10b981',
      });
    } catch (err) {
      console.error('[V30] POST /api/v30/thuongdoan/claim error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'THUONGDOAN_CLAIM_FAILED', err, `${uiEm('ui_warn')} CHƯA THỂ QUYẾT TOÁN THƯƠNG ĐOÀN`);
    }
  });

  // =========================================================================
  // 4. /tulong — « LONG MẠCH TỤ LINH ĐẠI TRẬN » (Lv.75+, 100% Private PvE)
  // =========================================================================
  const handleTulongHub = async (req, res) => {
    try {
      const uid = pickParam(req.params?.userId, req.query?.userId, req.query?.user_id);
      const username = pickParam(req.query?.username, req.query?.displayName, req.query?.display_name);
      const result = await getTulongHub(uid, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('su_realm_star', '*')} LONG MẠCH TỤ LINH ĐẠI TRẬN`,
        err: `${uiEm('ui_warn')} KHÔNG THỂ MỞ TỤ LONG ĐẠI TRẬN`,
        okColor: '#0ea5e9',
      });
    } catch (err) {
      console.error('[V30] GET /api/v30/tulong/hub error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'TULONG_HUB_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ MỞ TỤ LONG ĐẠI TRẬN`);
    }
  };
  router.get('/tulong/hub', requireBackendApiKey, updateAckMw, handleTulongHub);
  router.get('/tulong/hub/:userId', requireBackendApiKey, updateAckMw, handleTulongHub);

  router.post('/tulong/upgrade', requireBackendApiKey, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const username = pickParam(b.username, b.displayName, b.display_name);
      const result = await upgradeTulongArray(uid, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('dao_ap_crest', '*')} NÂNG CẤP TỤ LINH ĐẠI TRẬN THÀNH CÔNG`,
        err: `${uiEm('ui_warn')} KHÔNG THỂ NÂNG CẤP ĐẠI TRẬN`,
        okColor: '#10b981',
      });
    } catch (err) {
      console.error('[V30] POST /api/v30/tulong/upgrade error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'TULONG_UPGRADE_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ NÂNG CẤP ĐẠI TRẬN`);
    }
  });

  router.post('/tulong/activate', requireBackendApiKey, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const veinId = pickParam(b.veinId, b.vein_id, b.mach, b.long_mach, b.vein);
      const username = pickParam(b.username, b.displayName, b.display_name);
      const result = await activateTulongArray(uid, { veinId }, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('su_realm_star', '*')} KHAI MẠCH TỤ LINH THÀNH CÔNG`,
        err: `${uiEm('ui_warn')} KHÔNG THỂ KHAI MẠCH TỤ LINH`,
        okColor: '#0ea5e9',
      });
    } catch (err) {
      console.error('[V30] POST /api/v30/tulong/activate error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'TULONG_ACTIVATE_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ KHAI MẠCH TỤ LINH`);
    }
  });

  router.post('/tulong/stabilize', requireBackendApiKey, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const action = pickParam(b.action, b.choice, b.hanh_dong, b.lua_chon);
      const username = pickParam(b.username, b.displayName, b.display_name);
      const result = await stabilizeTulongArray(uid, { action }, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('su_el_hoa', '*')} ỔN ĐỊNH LONG MẠCH THÀNH CÔNG`,
        err: `${uiEm('ui_warn')} KHÔNG THỂ ỔN ĐỊNH LONG MẠCH`,
        okColor: '#10b981',
      });
    } catch (err) {
      console.error('[V30] POST /api/v30/tulong/stabilize error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'TULONG_STABILIZE_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ ỔN ĐỊNH LONG MẠCH`);
    }
  });

  router.post('/tulong/harvest', requireBackendApiKey, updateAckMw, async (req, res) => {
    try {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const uid = pickParam(b.userId, b.user_id);
      const username = pickParam(b.username, b.displayName, b.display_name);
      const result = await harvestTulongArray(uid, { username });
      return sendV30BotGhostJson(req, res, result, {
        ok: `${em('su_el_hondon', '*')} THU HOẠCH LONG MẠCH THÀNH CÔNG`,
        err: `${uiEm('ui_warn')} CHƯA THỂ THU HOẠCH LONG MẠCH`,
        okColor: '#10b981',
      });
    } catch (err) {
      console.error('[V30] POST /api/v30/tulong/harvest error:', err?.message || 'UNKNOWN');
      return sendV30CatchError(req, res, 'TULONG_HARVEST_FAILED', err, `${uiEm('ui_warn')} CHƯA THỂ THU HOẠCH LONG MẠCH`);
    }
  });

  return router;
}

const v30EconomyRoutes = createV30EconomyRouter();
export default v30EconomyRoutes;
