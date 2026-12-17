/**
 * src/services/roleConvertService.js
 * SuMi Ver 2.4 — Hub /roles Quick Equip/Unequip & Chiết Hạn Đổi Role Cùng Cấp (2 : 1).
 *
 * - Tính chính xác tới mili-giây: grantMs = Math.floor(cutMs / 2) (không làm tròn cụt ngày gây mất 12 giờ).
 * - Khóa toàn bộ trường hợp Role Vĩnh Viễn (nguồn hoặc đích), chéo phẩm cấp, hoặc nguồn < 14 ngày trước mọi ghi DB.
 * - Hỗ trợ chuyển giao ô trang bị tự động (auto-slot handoff) khi chuyển 100% (mode === 'all') trên Role đang đeo.
 * - Tuyệt đối 0 ký tự emoji Unicode.
 */

import { supabase as _supabase } from '../config/supabase.js';
import {
  GACHA_ROLE_CATALOG,
  ROLE_BY_ID,
  MAX_ROLE_ACCUMULATED_DAYS,
  formatRoleBuffText,
} from '../data/catalog.js';
import { em, roleIconEmoji, roleTierEmoji, uiEm } from '../config/emojiHelper.js';
import { withGlobalUserLock } from '../utils/userMutex.js';
import {
  sanitizeUserId,
  getMaxRoleSlotsByLevel,
  sanitizeRolePerkForDb,
  ensureUserInitializedWithClient,
} from './profileService.js';
import { invalidateInventoryCache } from './inventoryService.js';

let supabase = _supabase;

export function __setSupabaseMockForRoleConvert(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}

export const MIN_CONVERT_SOURCE_DAYS = 14;
export const MIN_KEEP_DAYS = 1;
export const DAY_MS = 86400000;
const HOUR_MS = 3600000;

const RARITY_RANK = {
  supreme: 5,
  mythic: 4,
  epic: 3,
  rare: 2,
  common: 1,
};

function resolveNowDate(now) {
  if (now instanceof Date && Number.isFinite(now.getTime())) return now;
  const parsed = now ? new Date(now) : new Date();
  return Number.isFinite(parsed.getTime()) ? parsed : new Date();
}

function stripCustomEmojiTags(str) {
  return String(str || '')
    .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function clampSelectText(str, maxLen = 100) {
  const clean = stripCustomEmojiTags(str);
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 3)).trimEnd()}...`;
}

function parseActiveRemainingMs(row, nowMs) {
  if (!row || row.is_permanent || !row.expires_at) return 0;
  const expMs = Date.parse(row.expires_at);
  if (!Number.isFinite(expMs)) return 0;
  return Math.max(0, expMs - nowMs);
}

/**
 * Định dạng thời lượng chính xác theo ngày + giờ tiếng Việt (không làm mất 12 giờ lẻ).
 * VD: 45d -> "45 ngày", 648000000ms -> "7 ngày 12 giờ", 14h -> "14 giờ".
 */
export function formatDurationDaysHours(ms) {
  const safeMs = Math.max(0, Math.floor(Number(ms) || 0));
  if (safeMs === 0) return '0 giờ';
  const totalHours = Math.floor(safeMs / HOUR_MS);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0 && hours > 0) return `${days} ngày ${hours} giờ`;
  if (days > 0) return `${days} ngày`;
  if (hours > 0) return `${hours} giờ`;
  return 'dưới 1 giờ';
}

/**
 * Lọc danh sách Role nguồn hợp lệ để chiết hạn 2:1:
 * - Thuộc ROLE_BY_ID (tự động loại Role Cảnh Giới / Level Roles)
 * - !is_permanent
 * - Còn >= 14 ngày (14 * DAY_MS)
 * - Sắp xếp theo phẩm cấp giảm dần, sau đó thời hạn còn lại giảm dần.
 */
export function getConvertibleSourceRoles(userRoles = [], now = new Date()) {
  const nowMs = resolveNowDate(now).getTime();
  const minMs = MIN_CONVERT_SOURCE_DAYS * DAY_MS;

  const list = [];
  for (const row of userRoles || []) {
    if (!row || row.is_permanent) continue;
    const roleId = String(row.role_id || '').trim();
    const meta = ROLE_BY_ID[roleId];
    if (!meta) continue;
    const remMs = parseActiveRemainingMs(row, nowMs);
    if (remMs < minMs) continue;

    list.push({
      ...row,
      role_id: roleId,
      role_name: meta.name,
      rarity: meta.rarity,
      rarity_key: meta.rarity_key,
      is_equipped: Boolean(row.is_equipped),
      equipped_slot: row.equipped_slot ?? null,
      remaining_ms: remMs,
      duration_label: formatDurationDaysHours(remMs),
      icon: roleIconEmoji(roleId),
      tier_icon: roleTierEmoji(meta.rarity_key),
    });
  }

  list.sort((a, b) => (
    ((RARITY_RANK[b.rarity_key] || 0) - (RARITY_RANK[a.rarity_key] || 0))
    || (b.remaining_ms - a.remaining_ms)
    || String(a.role_name).localeCompare(String(b.role_name), 'vi')
  ));

  return list;
}

/**
 * Lấy toàn bộ Role đích cùng phẩm cấp hợp lệ cho sourceRoleId:
 * - Cùng rarity_key, khác sourceRoleId
 * - Loại trừ mọi Role người chơi đã sở hữu Vĩnh Viễn (is_permanent === true)
 * - Tối đa 23 mục (ngay cả Phàm Phẩm 24 Role) -> vừa khít 1 Discord Select Menu (<= 24 mục).
 */
export function getEligibleSameTierTargets(sourceRoleId, userRoles = [], now = new Date()) {
  const cleanSourceId = String(sourceRoleId || '').trim();
  const sourceMeta = ROLE_BY_ID[cleanSourceId];
  if (!sourceMeta) return [];

  const nowMs = resolveNowDate(now).getTime();
  const ownedById = new Map();
  for (const row of userRoles || []) {
    const rid = String(row?.role_id || '').trim();
    if (!rid) continue;
    ownedById.set(rid, row);
  }

  const targets = [];
  for (const cand of GACHA_ROLE_CATALOG) {
    if (cand.rarity_key !== sourceMeta.rarity_key) continue;
    if (cand.role_id === cleanSourceId) continue;

    const owned = ownedById.get(cand.role_id);
    if (owned?.is_permanent) continue;

    const remMs = owned ? parseActiveRemainingMs(owned, nowMs) : 0;
    const ownedActive = remMs > 0;
    targets.push({
      role_id: cand.role_id,
      name: cand.name,
      rarity: cand.rarity,
      rarity_key: cand.rarity_key,
      perk: cand.perk,
      buff_summary: formatRoleBuffText(cand.role_id),
      icon: roleIconEmoji(cand.role_id),
      tier_icon: roleTierEmoji(cand.rarity_key),
      owned_active: ownedActive,
      owned_remaining_ms: remMs,
      owned_duration_label: ownedActive ? formatDurationDaysHours(remMs) : 'Chưa sở hữu',
      is_equipped: Boolean(ownedActive && owned?.is_equipped),
    });
  }

  return targets;
}

function buildErrorPayload(status, error, titleText, messageText, extra = {}) {
  return {
    success: false,
    status,
    error,
    title: `${uiEm('ui_warn')} ${titleText}`,
    description: messageText,
    message: messageText,
    revoke_discord_role_id: '',
    grant_discord_role_id: '',
    has_revoke_role: 'false',
    has_grant_role: 'false',
    ...extra,
  };
}

/**
 * Helper kiểm tra toàn bộ khóa hợp lệ giữa sourceRoleId và targetRoleId trước mọi preview / ghi DB.
 */
function validateConversionPair(sourceRoleId, targetRoleId, userRoles, nowMs) {
  const srcId = String(sourceRoleId || '').trim();
  const tgtId = String(targetRoleId || '').trim();
  const sourceMeta = ROLE_BY_ID[srcId];
  const targetMeta = ROLE_BY_ID[tgtId];

  if (!sourceMeta || !targetMeta) {
    return {
      ok: false,
      result: buildErrorPayload(
        400,
        'INVALID_ROLE_ID',
        'MÃ ROLE KHÔNG HỢP LỆ',
        'Role nguồn hoặc Role đích không thuộc danh mục 65 Role Quyền Năng Ver 2.4.',
      ),
    };
  }

  if (srcId === tgtId) {
    return {
      ok: false,
      result: buildErrorPayload(
        400,
        'SAME_ROLE_FORBIDDEN',
        'TRÙNG ROLE NGUỒN VÀ ĐÍCH',
        'Không thể chiết hạn đổi sang chính Role nguồn đang chọn.',
      ),
    };
  }

  if (sourceMeta.rarity_key !== targetMeta.rarity_key) {
    return {
      ok: false,
      result: buildErrorPayload(
        400,
        'TIER_MISMATCH',
        'CHỈ ĐỔI ROLE CÙNG PHẨM CẤP',
        `Role nguồn **${sourceMeta.name}** (${sourceMeta.rarity}) không cùng phẩm cấp với Role đích **${targetMeta.name}** (${targetMeta.rarity}).`,
      ),
    };
  }

  const rows = userRoles || [];
  const sourceRow = rows.find((r) => String(r.role_id) === srcId) || null;
  const targetRow = rows.find((r) => String(r.role_id) === tgtId) || null;

  if (!sourceRow) {
    return {
      ok: false,
      result: buildErrorPayload(
        404,
        'SOURCE_ROLE_NOT_FOUND',
        'KHÔNG SỞ HỮU ROLE NGUỒN',
        `Bạn hiện không sở hữu Role nguồn **${sourceMeta.name}** trong kho.`,
      ),
    };
  }

  if (sourceRow.is_permanent) {
    return {
      ok: false,
      result: buildErrorPayload(
        400,
        'SOURCE_PERMANENT_FORBIDDEN',
        'ROLE NGUỒN VĨNH VIỄN',
        `Role nguồn **${sourceMeta.name}** đã **Vĩnh Viễn** nên không thể chiết hạn.`,
      ),
    };
  }

  const sourceExpMs = sourceRow.expires_at ? Date.parse(sourceRow.expires_at) : NaN;
  if (!Number.isFinite(sourceExpMs) || sourceExpMs <= nowMs) {
    return {
      ok: false,
      result: buildErrorPayload(
        404,
        'SOURCE_ROLE_NOT_FOUND',
        'ROLE NGUỒN ĐÃ HẾT HẠN',
        `Role nguồn **${sourceMeta.name}** đã hết hạn sử dụng.`,
      ),
    };
  }

  const remMs = sourceExpMs - nowMs;
  if (remMs < MIN_CONVERT_SOURCE_DAYS * DAY_MS) {
    return {
      ok: false,
      result: buildErrorPayload(
        400,
        'SOURCE_DURATION_TOO_SHORT',
        'THỜI HẠN NGUỒN QUÁ NGẮN',
        `Role nguồn **${sourceMeta.name}** chỉ còn **${formatDurationDaysHours(remMs)}** (yêu cầu tối thiểu **${MIN_CONVERT_SOURCE_DAYS} ngày** để chiết hạn 2:1).`,
      ),
    };
  }

  if (targetRow?.is_permanent) {
    return {
      ok: false,
      result: buildErrorPayload(
        400,
        'TARGET_ALREADY_PERMANENT',
        'ROLE ĐÍCH ĐÃ VĨNH VIỄN',
        `Bạn đã sở hữu **${targetMeta.name}** ở dạng **Vĩnh Viễn**, không thể chuyển thêm thời hạn vào Role này.`,
      ),
    };
  }

  return {
    ok: true,
    srcId,
    tgtId,
    sourceMeta,
    targetMeta,
    sourceRow,
    targetRow,
    sourceExpMs,
    remMs,
  };
}

/**
 * Lấy danh sách Role đích hợp lệ cùng phẩm cấp sau khi người chơi chọn Role nguồn trên /roles Hub.
 * Phục vụ endpoint `GET /api/roles/convert-targets/:userId?sourceRoleId=...`.
 */
export async function getConvertTargetsForUser(userId, sourceRoleId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return buildErrorPayload(400, 'INVALID_USER_ID', 'ID KHÔNG HỢP LỆ', 'ID người dùng không hợp lệ.');
  }
  if (!supabase) {
    return buildErrorPayload(503, 'DB_UNAVAILABLE', 'HỆ THỐNG CHƯA SẴN SÀNG', 'Cơ sở dữ liệu chưa sẵn sàng.');
  }

  const cleanSourceId = String(sourceRoleId || '').trim();
  const sourceMeta = ROLE_BY_ID[cleanSourceId];
  if (!sourceMeta) {
    return buildErrorPayload(400, 'INVALID_ROLE_ID', 'MÃ ROLE KHÔNG HỢP LỆ', 'Role nguồn không thuộc danh mục 65 Role Quyền Năng.');
  }

  const now = resolveNowDate(options.now);
  const nowMs = now.getTime();

  const { data: userRoles, error } = await supabase
    .from('user_roles')
    .select('*')
    .eq('user_id', cleanId);
  if (error) throw new Error(`Failed loading user roles for convert targets: ${error.message}`);

  const sourceRow = (userRoles || []).find((r) => String(r.role_id) === cleanSourceId) || null;
  if (!sourceRow) {
    return buildErrorPayload(404, 'SOURCE_ROLE_NOT_FOUND', 'KHÔNG SỞ HỮU ROLE NGUỒN', `Bạn chưa sở hữu **${sourceMeta.name}**.`);
  }
  if (sourceRow.is_permanent) {
    return buildErrorPayload(400, 'SOURCE_PERMANENT_FORBIDDEN', 'ROLE NGUỒN VĨNH VIỄN', `Role **${sourceMeta.name}** đã Vĩnh Viễn, không thể chiết hạn.`);
  }
  const remMs = parseActiveRemainingMs(sourceRow, nowMs);
  if (remMs <= 0) {
    return buildErrorPayload(404, 'SOURCE_ROLE_NOT_FOUND', 'ROLE NGUỒN ĐÃ HẾT HẠN', `Role **${sourceMeta.name}** đã hết hạn sử dụng.`);
  }
  if (remMs < MIN_CONVERT_SOURCE_DAYS * DAY_MS) {
    return buildErrorPayload(
      400,
      'SOURCE_DURATION_TOO_SHORT',
      'THỜI HẠN NGUỒN QUÁ NGẮN',
      `Role **${sourceMeta.name}** chỉ còn **${formatDurationDaysHours(remMs)}** (cần tối thiểu **${MIN_CONVERT_SOURCE_DAYS} ngày**).`,
    );
  }

  const targets = getEligibleSameTierTargets(cleanSourceId, userRoles || [], now);
  const targetOptions = targets.slice(0, 24).map((t) => {
    const buffPlain = stripCustomEmojiTags(t.buff_summary || '');
    const statusPlain = t.owned_active ? `Đang có: ${t.owned_duration_label}` : 'Chưa sở hữu';
    return {
      label: clampSelectText(t.name, 100),
      value: t.role_id,
      description: clampSelectText(`${statusPlain}${buffPlain ? ` • ${buffPlain}` : ''}`, 100),
    };
  });

  const remLabel = formatDurationDaysHours(remMs);
  const lines = [
    `• **Role Nguồn:** ${roleIconEmoji(cleanSourceId)} **${sourceMeta.name}** (${sourceMeta.rarity})`,
    `\u00A0\u00A0↳ Thời hạn hiện có: **${remLabel}**${sourceRow.is_equipped ? ` • Đang đeo ở **Slot #${sourceRow.equipped_slot}**` : ''}`,
    `• **Quy tắc chiết hạn:** Tỷ lệ **2 : 1** chính xác tới giờ (giữ tối thiểu **${MIN_KEEP_DAYS} ngày** nếu không chuyển 100%).`,
    `• **Role Đích Khả Dụng (${targets.length}):** Chọn Role cùng bậc **${sourceMeta.rarity}** ở menu bên dưới.`,
  ];
  if (targets.length === 0) {
    lines.push(`\u00A0\u00A0↳ Bạn đã sở hữu Vĩnh Viễn toàn bộ Role khác cùng bậc **${sourceMeta.rarity}**.`);
  }

  return {
    success: true,
    source_role_id: cleanSourceId,
    source_role_name: sourceMeta.name,
    source_rarity: sourceMeta.rarity,
    source_rarity_key: sourceMeta.rarity_key,
    source_remaining_ms: remMs,
    source_remaining_label: remLabel,
    target_count: targets.length,
    has_targets: targets.length > 0 ? 'true' : 'false',
    title: `${em('su_medal_role')} CHIẾT HẠN 2:1 — CHỌN ROLE ĐÍCH (${sourceMeta.rarity.toUpperCase()})`,
    description: lines.join('\n'),
    targets,
    target_options: targetOptions,
  };
}

/**
 * Xem trước toàn bộ 5 mốc chiết hạn (30d, 60d, 90d, 50%, 100%) cho cặp Role cùng cấp.
 */
export async function previewSameTierRoleConversion(userId, { sourceRoleId, targetRoleId, now = new Date() } = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return buildErrorPayload(400, 'INVALID_USER_ID', 'ID KHÔNG HỢP LỆ', 'ID người dùng không hợp lệ.');
  }
  if (!supabase) {
    return buildErrorPayload(503, 'DB_UNAVAILABLE', 'HỆ THỐNG CHƯA SẴN SÀNG', 'Cơ sở dữ liệu chưa sẵn sàng.');
  }

  const nowDate = resolveNowDate(now);
  const nowMs = nowDate.getTime();

  const { data: userRoles, error } = await supabase
    .from('user_roles')
    .select('*')
    .eq('user_id', cleanId);
  if (error) throw new Error(`Failed loading user roles for convert preview: ${error.message}`);

  const check = validateConversionPair(sourceRoleId, targetRoleId, userRoles || [], nowMs);
  if (!check.ok) return check.result;

  const { srcId, tgtId, sourceMeta, targetMeta, sourceRow, targetRow, remMs } = check;
  const targetActiveMs = targetRow ? parseActiveRemainingMs(targetRow, nowMs) : 0;
  const minKeepMs = MIN_KEEP_DAYS * DAY_MS;
  const maxRoleCapMs = MAX_ROLE_ACCUMULATED_DAYS * DAY_MS;
  const targetHeadroomMs = Math.max(0, maxRoleCapMs - targetActiveMs);
  const fitsCap = (grantMs) => Boolean(targetRow?.is_permanent)
    || (targetActiveMs < maxRoleCapMs && (targetActiveMs + grantMs) <= maxRoleCapMs);

  const halfCutMs = Math.floor(remMs / 2);
  const halfGrantMs = Math.floor(halfCutMs / 2);
  const allCutMs = remMs;
  const allGrantMs = Math.floor(remMs / 2);

  const hasDays30 = remMs - 30 * DAY_MS >= minKeepMs;
  const hasDays60 = remMs - 60 * DAY_MS >= minKeepMs;
  const hasDays90 = remMs - 90 * DAY_MS >= minKeepMs;
  const hasDaysHalf = remMs >= MIN_CONVERT_SOURCE_DAYS * DAY_MS;
  const hasDaysAll = remMs >= MIN_CONVERT_SOURCE_DAYS * DAY_MS;

  const cap30 = fitsCap(15 * DAY_MS);
  const cap60 = fitsCap(30 * DAY_MS);
  const cap90 = fitsCap(45 * DAY_MS);
  const capHalf = fitsCap(halfGrantMs);
  const capAll = fitsCap(allGrantMs);

  const can30 = hasDays30 && cap30;
  const can60 = hasDays60 && cap60;
  const can90 = hasDays90 && cap90;
  const canHalf = hasDaysHalf && capHalf;
  const canAll = hasDaysAll && capAll;

  const targetActivelyEquipped = Boolean(targetRow?.is_equipped && targetActiveMs > 0);
  const willAutoHandoff = Boolean(sourceRow.is_equipped) && !targetActivelyEquipped;
  const previews = {
    '30d': {
      enabled: can30,
      exceeds_cap_365d: !cap30,
      cut_ms: 30 * DAY_MS,
      grant_ms: 15 * DAY_MS,
      label: 'Cắt 30 ngày -> Nhận +15 ngày',
      source_after_label: can30 ? formatDurationDaysHours(remMs - 30 * DAY_MS) : null,
      target_after_label: formatDurationDaysHours(Math.min(maxRoleCapMs, targetActiveMs + 15 * DAY_MS)),
    },
    '60d': {
      enabled: can60,
      exceeds_cap_365d: !cap60,
      cut_ms: 60 * DAY_MS,
      grant_ms: 30 * DAY_MS,
      label: 'Cắt 60 ngày -> Nhận +30 ngày',
      source_after_label: can60 ? formatDurationDaysHours(remMs - 60 * DAY_MS) : null,
      target_after_label: formatDurationDaysHours(Math.min(maxRoleCapMs, targetActiveMs + 30 * DAY_MS)),
    },
    '90d': {
      enabled: can90,
      exceeds_cap_365d: !cap90,
      cut_ms: 90 * DAY_MS,
      grant_ms: 45 * DAY_MS,
      label: 'Cắt 90 ngày -> Nhận +45 ngày',
      source_after_label: can90 ? formatDurationDaysHours(remMs - 90 * DAY_MS) : null,
      target_after_label: formatDurationDaysHours(Math.min(maxRoleCapMs, targetActiveMs + 45 * DAY_MS)),
    },
    half: {
      enabled: canHalf,
      exceeds_cap_365d: !capHalf,
      cut_ms: halfCutMs,
      grant_ms: halfGrantMs,
      label: `Cắt 50% (${formatDurationDaysHours(halfCutMs)}) -> Nhận +${formatDurationDaysHours(halfGrantMs)}`,
      source_after_label: formatDurationDaysHours(remMs - halfCutMs),
      target_after_label: formatDurationDaysHours(Math.min(maxRoleCapMs, targetActiveMs + halfGrantMs)),
    },
    all: {
      enabled: canAll,
      exceeds_cap_365d: !capAll,
      cut_ms: allCutMs,
      grant_ms: allGrantMs,
      label: `Chuyển 100% (${formatDurationDaysHours(allCutMs)}) -> Nhận +${formatDurationDaysHours(allGrantMs)}`,
      source_after_label: 'Gỡ Role Nguồn (0 giờ)',
      target_after_label: formatDurationDaysHours(Math.min(maxRoleCapMs, targetActiveMs + allGrantMs)),
      auto_slot_handoff: willAutoHandoff,
    },
  };

  const capLimitText = `Vượt trần tích lũy ${MAX_ROLE_ACCUMULATED_DAYS} ngày (đích chỉ còn trống **${formatDurationDaysHours(targetHeadroomMs)}**)`;
  const lines = [
    `• **Role Nguồn:** ${roleIconEmoji(srcId)} **${sourceMeta.name}** (${sourceMeta.rarity})`,
    `\u00A0\u00A0↳ Hiện còn: **${formatDurationDaysHours(remMs)}**${sourceRow.is_equipped ? ` • Đang đeo tại **Slot #${sourceRow.equipped_slot}**` : ''}`,
    `• **Role Đích:** ${roleIconEmoji(tgtId)} **${targetMeta.name}** (${targetMeta.rarity})`,
    `\u00A0\u00A0↳ Trạng thái hiện tại: **${targetActiveMs > 0 ? formatDurationDaysHours(targetActiveMs) : 'Chưa sở hữu'}** *(trần tích lũy tối đa **${MAX_ROLE_ACCUMULATED_DAYS} ngày** — còn trống **${formatDurationDaysHours(targetHeadroomMs)}**)*`,
    `• **Các mức chiết hạn 2:1 khả dụng:**`,
    `\u00A0\u00A0↳ **30 Ngày -> +15 Ngày:** ${can30 ? `Khả dụng (Nguồn còn **${previews['30d'].source_after_label}**)` : (!hasDays30 ? 'Không đủ hạn (cần >= 31 ngày)' : capLimitText)}`,
    `\u00A0\u00A0↳ **60 Ngày -> +30 Ngày:** ${can60 ? `Khả dụng (Nguồn còn **${previews['60d'].source_after_label}**)` : (!hasDays60 ? 'Không đủ hạn (cần >= 61 ngày)' : capLimitText)}`,
    `\u00A0\u00A0↳ **90 Ngày -> +45 Ngày:** ${can90 ? `Khả dụng (Nguồn còn **${previews['90d'].source_after_label}**)` : (!hasDays90 ? 'Không đủ hạn (cần >= 91 ngày)' : capLimitText)}`,
    `\u00A0\u00A0↳ **Cắt 50%:** ${canHalf ? `Cắt **${formatDurationDaysHours(halfCutMs)}** -> Nhận **+${formatDurationDaysHours(halfGrantMs)}** (Nguồn còn **${previews.half.source_after_label}**)` : capLimitText}`,
    `\u00A0\u00A0↳ **Chuyển Hẳn 100%:** ${canAll ? `Gỡ Role Nguồn -> Nhận **+${formatDurationDaysHours(allGrantMs)}**${willAutoHandoff ? ` • Tự động chuyển giao vào **Slot #${sourceRow.equipped_slot}**!` : ''}` : capLimitText}`,
    `• **Tùy chỉnh:** Hỗ trợ nhập số ngày tùy ý (**>= ${MIN_CONVERT_SOURCE_DAYS} ngày**, giữ lại ít nhất **${MIN_KEEP_DAYS} ngày**, tổng Role đích **<= ${MAX_ROLE_ACCUMULATED_DAYS} ngày**).`,
  ];

  return {
    success: true,
    title: `${em('su_sparkle')} XEM TRƯỚC CHIẾT HẠN ĐỔI ROLE (2 : 1)`,
    description: lines.join('\n'),
    source_role_id: srcId,
    target_role_id: tgtId,
    source_role_name: sourceMeta.name,
    target_role_name: targetMeta.name,
    rarity: sourceMeta.rarity,
    rarity_key: sourceMeta.rarity_key,
    source_remaining_ms: remMs,
    source_remaining_label: formatDurationDaysHours(remMs),
    target_current_ms: targetActiveMs,
    target_current_label: targetActiveMs > 0 ? formatDurationDaysHours(targetActiveMs) : 'Chưa sở hữu',
    target_remaining_cap_ms: targetHeadroomMs,
    max_accumulated_days: MAX_ROLE_ACCUMULATED_DAYS,
    source_is_equipped: Boolean(sourceRow.is_equipped),
    source_equipped_slot: sourceRow.equipped_slot ?? null,
    auto_slot_handoff: willAutoHandoff ? 'true' : 'false',
    can_cut_30d: can30 ? 'true' : 'false',
    can_cut_60d: can60 ? 'true' : 'false',
    can_cut_90d: can90 ? 'true' : 'false',
    can_cut_half: canHalf ? 'true' : 'false',
    can_cut_all: canAll ? 'true' : 'false',
    previews,
  };
}

/**
 * Thực thi chiết hạn đổi thời hạn giữa 2 Role cùng phẩm cấp theo tỷ lệ 2 : 1 chính xác tới mili-giây.
 */
export async function convertSameTierRoleDays(
  userId,
  { sourceRoleId, targetRoleId, mode = 'half', customDays = null, now = new Date() } = {},
) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return buildErrorPayload(400, 'INVALID_USER_ID', 'ID KHÔNG HỢP LỆ', 'ID người dùng không hợp lệ.');
  }
  if (!supabase) {
    return buildErrorPayload(503, 'DB_UNAVAILABLE', 'HỆ THỐNG CHƯA SẴN SÀNG', 'Cơ sở dữ liệu chưa sẵn sàng.');
  }

  return withGlobalUserLock(cleanId, async () => {
    const nowDate = resolveNowDate(now);
    const nowMs = nowDate.getTime();

    const { data: userRoles, error: readErr } = await supabase
      .from('user_roles')
      .select('*')
      .eq('user_id', cleanId);
    if (readErr) throw new Error(`Failed loading user roles for conversion: ${readErr.message}`);

    const check = validateConversionPair(sourceRoleId, targetRoleId, userRoles || [], nowMs);
    if (!check.ok) return check.result;

    const { srcId, tgtId, sourceMeta, targetMeta, sourceRow, targetRow, sourceExpMs, remMs } = check;
    const modeKey = String(mode || 'half').trim().toLowerCase();
    const minKeepMs = MIN_KEEP_DAYS * DAY_MS;

    let cutMs = 0;
    if (modeKey === '30d' || modeKey === '60d' || modeKey === '90d') {
      const cutDays = modeKey === '30d' ? 30 : (modeKey === '60d' ? 60 : 90);
      cutMs = cutDays * DAY_MS;
      if (remMs - cutMs < minKeepMs) {
        return buildErrorPayload(
          400,
          'INSUFFICIENT_REMAINING_DAYS',
          'KHÔNG ĐỦ HẠN ĐỂ CẮT MỐC NÀY',
          `Role nguồn còn **${formatDurationDaysHours(remMs)}**, cắt **${cutDays} ngày** sẽ không giữ đủ tối thiểu **${MIN_KEEP_DAYS} ngày**. Hãy chọn mức nhỏ hơn hoặc **Chuyển 100%**.`,
        );
      }
    } else if (modeKey === 'custom') {
      const rawStr = String(customDays ?? '').trim();
      const parsedDays = /^\d+$/.test(rawStr) ? Number.parseInt(rawStr, 10) : NaN;
      if (!Number.isSafeInteger(parsedDays) || parsedDays < MIN_CONVERT_SOURCE_DAYS) {
        return buildErrorPayload(
          400,
          'INVALID_CUSTOM_DAYS',
          'SỐ NGÀY TÙY Ý KHÔNG HỢP LỆ',
          `Vui lòng nhập số nguyên dương từ **${MIN_CONVERT_SOURCE_DAYS} ngày** trở lên.`,
        );
      }
      cutMs = parsedDays * DAY_MS;
      if (remMs - cutMs < minKeepMs) {
        return buildErrorPayload(
          400,
          'INSUFFICIENT_REMAINING_DAYS',
          'SỐ NGÀY CẮT VƯỢT QUÁ GIỚI HẠN',
          `Role nguồn chỉ còn **${formatDurationDaysHours(remMs)}**. Cắt tùy ý phải giữ lại tối thiểu **${MIN_KEEP_DAYS} ngày** (muốn chuyển toàn bộ hãy dùng nút **Chuyển 100%**).`,
        );
      }
    } else if (modeKey === 'half') {
      cutMs = Math.floor(remMs / 2);
    } else if (modeKey === 'all') {
      cutMs = remMs;
    } else {
      return buildErrorPayload(
        400,
        'INVALID_CONVERT_MODE',
        'CHẾ ĐỘ CHIẾT HẠN KHÔNG HỢP LỆ',
        'Chế độ chiết hạn hợp lệ: `30d`, `60d`, `90d`, `half`, `all`, hoặc `custom`.',
      );
    }

    const grantMs = Math.floor(cutMs / 2);
    const targetActiveExpMs = (targetRow && targetRow.expires_at && Date.parse(targetRow.expires_at) > nowMs)
      ? Date.parse(targetRow.expires_at)
      : null;
    const targetRemDays = targetActiveExpMs ? Math.max(0, (targetActiveExpMs - nowMs) / DAY_MS) : 0;
    const gainDays = grantMs / DAY_MS;
    if (!targetRow?.is_permanent && (targetRemDays >= MAX_ROLE_ACCUMULATED_DAYS || targetRemDays + gainDays > MAX_ROLE_ACCUMULATED_DAYS)) {
      return buildErrorPayload(
        400,
        'ROLE_ACCUMULATION_CAP_365D',
        'VƯỢT TRẦN TÍCH LŨY 365 NGÀY',
        `Role đích **${targetMeta.name}** hiện còn **${Math.ceil(targetRemDays)} ngày** — cộng thêm **+${Number(gainDays.toFixed(1))} ngày** sẽ vượt trần tích lũy tối đa **${MAX_ROLE_ACCUMULATED_DAYS} ngày**! Chưa cắt hạn Role nguồn.`,
      );
    }
    const newTargetExpiresMs = (targetActiveExpMs || nowMs) + grantMs;
    const newTargetExpiresIso = new Date(newTargetExpiresMs).toISOString();
    const targetTotalMs = Math.max(0, newTargetExpiresMs - nowMs);
    const dbPerk = sanitizeRolePerkForDb(targetMeta.perk);

    let revokeDiscordRoleId = '';
    let grantDiscordRoleId = '';
    let autoEquippedSlot = null;
    let sourceRemainingMs = 0;
    let sourceRemainingLabel = 'Đã gỡ Role Nguồn (0 giờ)';

    const { id: _sourceId, ...sourceRestoreRow } = sourceRow;
    const originalSourceExpiresAt = sourceRow.expires_at;
    const targetActivelyEquipped = Boolean(targetRow?.is_equipped && targetActiveExpMs);

    if (modeKey === 'all') {
      const { error: delErr } = await supabase
        .from('user_roles')
        .delete()
        .eq('id', sourceRow.id);
      if (delErr) throw new Error(`Failed deleting converted source role: ${delErr.message}`);

      revokeDiscordRoleId = sourceRow.is_equipped ? srcId : '';
      const shouldAutoEquipTarget = Boolean(sourceRow.is_equipped) && !targetActivelyEquipped;
      const targetNextEquipped = shouldAutoEquipTarget ? true : targetActivelyEquipped;
      const targetNextSlot = shouldAutoEquipTarget
        ? (sourceRow.equipped_slot ?? null)
        : (targetNextEquipped ? (targetRow?.equipped_slot ?? null) : null);

      if (shouldAutoEquipTarget) {
        grantDiscordRoleId = tgtId;
        autoEquippedSlot = targetNextSlot;
      }

      try {
        if (targetRow) {
          const { error: updTgtErr } = await supabase
            .from('user_roles')
            .update({
              role_name: targetMeta.name,
              role_perk: dbPerk,
              is_permanent: false,
              expires_at: newTargetExpiresIso,
              is_equipped: targetNextEquipped,
              equipped_slot: targetNextSlot,
            })
            .eq('id', targetRow.id);
          if (updTgtErr) throw new Error(`Failed updating conversion target role: ${updTgtErr.message}`);
        } else {
          const { error: insTgtErr } = await supabase
            .from('user_roles')
            .insert({
              user_id: cleanId,
              role_id: tgtId,
              role_name: targetMeta.name,
              role_perk: dbPerk,
              is_permanent: false,
              expires_at: newTargetExpiresIso,
              is_equipped: targetNextEquipped,
              equipped_slot: targetNextSlot,
              source: 'role_convert',
              paid_price: 0,
            });
          if (insTgtErr) throw new Error(`Failed inserting conversion target role: ${insTgtErr.message}`);
        }
      } catch (targetWriteErr) {
        try {
          await supabase.from('user_roles').insert({ ...sourceRestoreRow });
        } catch {
          // best-effort compensating rollback
        }
        throw targetWriteErr;
      }
    } else {
      const newSourceExpiresMs = sourceExpMs - cutMs;
      const newSourceExpiresIso = new Date(newSourceExpiresMs).toISOString();
      sourceRemainingMs = Math.max(0, newSourceExpiresMs - nowMs);
      sourceRemainingLabel = formatDurationDaysHours(sourceRemainingMs);

      const { error: updSrcErr } = await supabase
        .from('user_roles')
        .update({ expires_at: newSourceExpiresIso })
        .eq('id', sourceRow.id);
      if (updSrcErr) throw new Error(`Failed updating source role expiry: ${updSrcErr.message}`);

      try {
        if (targetRow) {
          const preserveEquipped = targetActivelyEquipped;
          const { error: updTgtErr } = await supabase
            .from('user_roles')
            .update({
              role_name: targetMeta.name,
              role_perk: dbPerk,
              is_permanent: false,
              expires_at: newTargetExpiresIso,
              is_equipped: preserveEquipped,
              equipped_slot: preserveEquipped ? (targetRow.equipped_slot ?? null) : null,
            })
            .eq('id', targetRow.id);
          if (updTgtErr) throw new Error(`Failed updating target role expiry: ${updTgtErr.message}`);
        } else {
          const { error: insTgtErr } = await supabase
            .from('user_roles')
            .insert({
              user_id: cleanId,
              role_id: tgtId,
              role_name: targetMeta.name,
              role_perk: dbPerk,
              is_permanent: false,
              expires_at: newTargetExpiresIso,
              is_equipped: false,
              equipped_slot: null,
              source: 'role_convert',
              paid_price: 0,
            });
          if (insTgtErr) throw new Error(`Failed inserting target role: ${insTgtErr.message}`);
        }
      } catch (targetWriteErr) {
        try {
          await supabase
            .from('user_roles')
            .update({ expires_at: originalSourceExpiresAt })
            .eq('id', sourceRow.id);
        } catch {
          // best-effort compensating rollback
        }
        throw targetWriteErr;
      }
    }

    invalidateInventoryCache(cleanId);

    const cutLabel = formatDurationDaysHours(cutMs);
    const grantLabel = formatDurationDaysHours(grantMs);
    const targetTotalLabel = formatDurationDaysHours(targetTotalMs);

    const lines = [
      `• **Role Nguồn:** ${roleIconEmoji(srcId)} **${sourceMeta.name}** (${sourceMeta.rarity})`,
      `\u00A0\u00A0↳ Đã cắt: **-${cutLabel}** • Còn lại: **${sourceRemainingLabel}**`,
      `• **Role Đích:** ${roleIconEmoji(tgtId)} **${targetMeta.name}** (${targetMeta.rarity})`,
      `\u00A0\u00A0↳ Nhận mới (2:1): **+${grantLabel}** • Tổng hạn mới: **${targetTotalLabel}**`,
    ];
    if (grantDiscordRoleId) {
      lines.push(`• **Chuyển Giao Slot Tự Động:** Đã gỡ Role nguồn và tự động đeo **${targetMeta.name}** vào **Slot #${autoEquippedSlot}**!`);
    } else if (revokeDiscordRoleId) {
      lines.push(`• **Đồng Bộ Discord:** Đã gỡ Role nguồn **${sourceMeta.name}** khỏi hồ sơ Discord.`);
    }

    return {
      success: true,
      mode: modeKey,
      title: `${uiEm('ui_check')} CHIẾT HẠN ĐỔI ROLE THÀNH CÔNG (2 : 1)`,
      description: lines.join('\n'),
      message: `Đã chuyển ${cutLabel} từ ${sourceMeta.name} sang +${grantLabel} cho ${targetMeta.name}.`,
      source_role_id: srcId,
      target_role_id: tgtId,
      source_role_name: sourceMeta.name,
      target_role_name: targetMeta.name,
      rarity: sourceMeta.rarity,
      rarity_key: sourceMeta.rarity_key,
      cut_ms: cutMs,
      grant_ms: grantMs,
      cut_label: cutLabel,
      grant_label: grantLabel,
      source_remaining_ms: sourceRemainingMs,
      source_remaining_label: sourceRemainingLabel,
      target_total_ms: targetTotalMs,
      target_total_label: targetTotalLabel,
      auto_equipped_slot: autoEquippedSlot,
      revoke_discord_role_id: revokeDiscordRoleId,
      grant_discord_role_id: grantDiscordRoleId,
      has_revoke_role: revokeDiscordRoleId ? 'true' : 'false',
      has_grant_role: grantDiscordRoleId ? 'true' : 'false',
    };
  });
}

/**
 * Đeo / Tháo nhanh Role Quyền Năng trực tiếp từ Hub /roles.
 */
export async function toggleEquipRoleFromHub(userId, { roleId, now = new Date() } = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return buildErrorPayload(400, 'INVALID_USER_ID', 'ID KHÔNG HỢP LỆ', 'ID người dùng không hợp lệ.');
  }
  if (!supabase) {
    return buildErrorPayload(503, 'DB_UNAVAILABLE', 'HỆ THỐNG CHƯA SẴN SÀNG', 'Cơ sở dữ liệu chưa sẵn sàng.');
  }

  const cleanRoleId = String(roleId || '').trim();
  const roleMeta = ROLE_BY_ID[cleanRoleId];
  if (!roleMeta) {
    return buildErrorPayload(
      400,
      'INVALID_ROLE_ID',
      'MÃ ROLE KHÔNG HỢP LỆ',
      'Role được chọn không thuộc danh mục 65 Role Quyền Năng có thể đeo/tháo.',
    );
  }

  return withGlobalUserLock(cleanId, async () => {
    const nowDate = resolveNowDate(now);
    const nowMs = nowDate.getTime();

    let userLevel = 1;
    const { data: existingUser } = await supabase
      .from('users')
      .select('user_id, level')
      .eq('user_id', cleanId)
      .maybeSingle();
    if (existingUser) {
      userLevel = Number(existingUser.level || 1);
    } else {
      const initRes = await ensureUserInitializedWithClient(supabase, cleanId);
      userLevel = Number(initRes?.user?.level || 1);
    }
    const maxSlots = getMaxRoleSlotsByLevel(userLevel);

    const { data: userRoles, error: readErr } = await supabase
      .from('user_roles')
      .select('*')
      .eq('user_id', cleanId);
    if (readErr) throw new Error(`Failed loading user roles for toggle equip: ${readErr.message}`);

    const allRows = userRoles || [];
    const expiredEquippedIds = allRows
      .filter((r) => !r.is_permanent && r.expires_at && Date.parse(r.expires_at) <= nowMs && r.is_equipped)
      .map((r) => r.id);
    if (expiredEquippedIds.length > 0) {
      await supabase
        .from('user_roles')
        .update({ is_equipped: false, equipped_slot: null })
        .in('id', expiredEquippedIds);
    }

    const targetRow = allRows.find((r) => String(r.role_id) === cleanRoleId) || null;
    if (!targetRow) {
      return buildErrorPayload(
        404,
        'ROLE_NOT_OWNED',
        'CHƯA SỞ HỮU ROLE',
        `Bạn chưa sở hữu Role **${roleMeta.name}** trong kho.`,
      );
    }
    if (!targetRow.is_permanent && (!targetRow.expires_at || Date.parse(targetRow.expires_at) <= nowMs)) {
      return buildErrorPayload(
        400,
        'ROLE_EXPIRED',
        'ROLE ĐÃ HẾT HẠN',
        `Role **${roleMeta.name}** đã hết hạn sử dụng và không thể trang bị.`,
      );
    }

    if (targetRow.is_equipped) {
      const { error: unErr } = await supabase
        .from('user_roles')
        .update({ is_equipped: false, equipped_slot: null })
        .eq('id', targetRow.id);
      if (unErr) throw new Error(`Failed unequipping role: ${unErr.message}`);

      invalidateInventoryCache(cleanId);
      const desc = [
        `• Đã tháo ${roleIconEmoji(cleanRoleId)} **${roleMeta.name}** (${roleMeta.rarity}) khỏi hồ sơ.`,
        `\u00A0\u00A0↳ Role vẫn được giữ an toàn trong kho \`/roles\` để đeo lại bất cứ lúc nào.`,
      ].join('\n');

      return {
        success: true,
        action: 'unequipped',
        role_id: cleanRoleId,
        role_name: roleMeta.name,
        rarity: roleMeta.rarity,
        rarity_key: roleMeta.rarity_key,
        slot: null,
        max_role_slots: maxSlots,
        revoke_discord_role_id: cleanRoleId,
        grant_discord_role_id: '',
        has_revoke_role: 'true',
        has_grant_role: 'false',
        title: `${em('su_medal_role')} ĐÃ THÁO ROLE QUYỀN NĂNG`,
        description: desc,
        message: `Đã tháo ${roleMeta.name}.`,
      };
    }

    const activeEquipped = allRows
      .filter((r) => r.is_equipped && (r.is_permanent || (r.expires_at && Date.parse(r.expires_at) > nowMs)))
      .sort((a, b) => (Number(a.equipped_slot) || 99) - (Number(b.equipped_slot) || 99));

    const usedSlots = new Set(
      activeEquipped
        .map((r) => Number(r.equipped_slot))
        .filter((s) => Number.isInteger(s) && s >= 1 && s <= maxSlots),
    );

    let freeSlot = null;
    for (let s = 1; s <= maxSlots; s += 1) {
      if (!usedSlots.has(s)) {
        freeSlot = s;
        break;
      }
    }

    if (!freeSlot || activeEquipped.length >= maxSlots) {
      const equippedLines = activeEquipped.map((r, idx) => {
        const meta = ROLE_BY_ID[String(r.role_id)];
        const slotNum = r.equipped_slot ?? (idx + 1);
        return `\u00A0\u00A0↳ Slot #${slotNum}: **${meta?.name || r.role_name || r.role_id}**`;
      });
      const fullDesc = [
        `• Đã dùng hết **${activeEquipped.length}/${maxSlots}** ô trang bị Role ở cảnh giới hiện tại.`,
        ...equippedLines,
        `• Hãy chọn một Role đang đeo trong menu \`/roles\` để tháo bớt trước khi đeo **${roleMeta.name}**.`,
      ].join('\n');

      return buildErrorPayload(
        400,
        'ROLE_SLOTS_FULL',
        'ĐÃ ĐẦY Ô TRANG BỊ ROLE',
        fullDesc,
        {
          max_role_slots: maxSlots,
          equipped_count: activeEquipped.length,
          equipped_roles: activeEquipped.map((r) => ({
            role_id: r.role_id,
            role_name: ROLE_BY_ID[String(r.role_id)]?.name || r.role_name,
            equipped_slot: r.equipped_slot ?? null,
          })),
        },
      );
    }

    const { error: eqErr } = await supabase
      .from('user_roles')
      .update({ is_equipped: true, equipped_slot: freeSlot })
      .eq('id', targetRow.id);
    if (eqErr) throw new Error(`Failed equipping role: ${eqErr.message}`);

    invalidateInventoryCache(cleanId);

    const durLabel = targetRow.is_permanent
      ? 'Vĩnh Viễn'
      : formatDurationDaysHours(parseActiveRemainingMs(targetRow, nowMs));
    const desc = [
      `• Đã trang bị ${roleIconEmoji(cleanRoleId)} **${roleMeta.name}** (${roleMeta.rarity}) vào **Slot #${freeSlot}/${maxSlots}**!`,
      `\u00A0\u00A0↳ Thời hạn: **${durLabel}** • Buff: ${formatRoleBuffText(cleanRoleId)}`,
    ].join('\n');

    return {
      success: true,
      action: 'equipped',
      role_id: cleanRoleId,
      role_name: roleMeta.name,
      rarity: roleMeta.rarity,
      rarity_key: roleMeta.rarity_key,
      slot: freeSlot,
      max_role_slots: maxSlots,
      grant_discord_role_id: cleanRoleId,
      revoke_discord_role_id: '',
      has_grant_role: 'true',
      has_revoke_role: 'false',
      title: `${uiEm('ui_check')} ĐÃ TRANG BỊ ROLE QUYỀN NĂNG`,
      description: desc,
      message: `Đã trang bị ${roleMeta.name} vào Slot #${freeSlot}/${maxSlots}.`,
    };
  });
}
