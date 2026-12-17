/**
 * src/services/realm/realmDiscordHubService.js
 * Discord `/chinhdo` Hub Embed formatter & atomic `realm.dm_outbox` DM poller batcher
 * for SuMi Ver 2.8 (« Vạn Giới Chinh Đồ »).
 */

import { em } from '../../config/emojiHelper.js';
import { ECONOMY_TIERS } from '../../data/v28RealmCatalog.js';
import { getSeasonStageState, getPlayerShieldState } from './realmCitadelService.js';
import { getRealmPgPool } from './realmDbService.js';

export const REALM_PORTAL_URL = 'https://realm.thodong.com';

const DEFAULT_HUB_COLOR = '#0ea5e9';
const WARN_COLOR = '#ef4444';
const GOLD_COLOR = '#f59e0b';
const SHIELD_COLOR = '#38bdf8';

function safeEm(key, fallbackKey = 'su_sparkle') {
  const val = em(key, '');
  if (val) return val;
  return fallbackKey ? em(fallbackKey, '') : '';
}

function fmtNum(val) {
  const n = Math.max(0, Math.floor(Number(val) || 0));
  return n.toLocaleString('vi-VN');
}

function resolveTierCapLt(summaryOrPlayer) {
  if (summaryOrPlayer?.weeklyCapLt != null && Number.isFinite(Number(summaryOrPlayer.weeklyCapLt))) {
    return Math.max(0, Math.floor(Number(summaryOrPlayer.weeklyCapLt)));
  }
  const tierKey = String(summaryOrPlayer?.econ_tier || summaryOrPlayer?.tier || 'casual').toLowerCase();
  const meta = Object.hasOwn(ECONOMY_TIERS, tierKey) ? ECONOMY_TIERS[tierKey] : ECONOMY_TIERS.casual;
  return Math.max(0, Math.floor(Number(meta?.weeklyCapLt || 60_000)));
}

function normalizeDmKind(rawKind) {
  const k = String(rawKind || '').trim().toUpperCase();
  if (k === 'RADAR_OUTPOST_RAID') return 'RADAR_OUTPOST_RAID';
  if (k === 'RADAR_HOSTILE_MARCH' || k === 'RADAR_SIEGE_WARNING') return 'RADAR_SIEGE_WARNING';
  if (k === 'PET_PERMADEATH') return 'PET_PERMADEATH';
  if (k === 'NEWBIE_SHIELD_EXPIRED') return 'NEWBIE_SHIELD_EXPIRED';
  if (k === 'VASSAL_DEMAND') return 'VASSAL_DEMAND';
  return k || 'RADAR_SIEGE_WARNING';
}

/**
 * Formats a Vietnamese Discord DM alert embed from a `realm.dm_outbox` record
 * with zero raw Unicode pictographs and strict single-level bullet formatting.
 */
export function formatRadarWarningDmEmbed(item = {}) {
  const rawKind = item.event_type || item.kind || 'RADAR_SIEGE_WARNING';
  const kind = normalizeDmKind(rawKind);
  const p = item.payload && typeof item.payload === 'object' ? item.payload : {};

  if (kind === 'PET_PERMADEATH') {
    const petName = String(p.petName || p.petType || p.pet_type || (p.petId ? `Pet #${p.petId}` : 'Linh Thú'));
    const coords = p.shrineCoords || (p.q != null && p.r != null ? { q: p.q, r: p.r } : null);
    const coordStr = coords ? `(${coords.q}, ${coords.r})` : 'chiến trường Vạn Giới';
    const refundedWalletLt = fmtNum(p.refundedWalletLt ?? 0);
    const destroyedCount = Array.isArray(p.destroyedItemIds) ? p.destroyedItemIds.length : Number(p.destroyedCount || 0);
    const preservedSigCount = Array.isArray(p.preservedSignatureIds) ? p.preservedSignatureIds.length : Number(p.preservedSigCount || 0);

    return {
      title: `${safeEm('ui_skull_ko', 'ui_warn')} KHẾ ƯỚC SINH TỬ — ${petName.toUpperCase()} TỬ TRẬN`,
      description: [
        `• **Linh Thú Thất Thủ:** **${petName}** đã ngã xuống tại tọa độ **${coordStr}** (để lại Đền Thờ Chiến Trường).`,
        `\u00A0\u00A0↳ **Bảo Toàn Tuyệt Đối:** Hoàn **\`+${refundedWalletLt} LT\`** Ví Bé + bảo lưu **${preservedSigCount}** Trấn Cứu Cực về Túi Chính.`,
        `\u00A0\u00A0↳ **Tổn Thất Trang Bị:** **${destroyedCount}** Pháp Bảo thường / Độc Nhất đã bị phá hủy vĩnh viễn.`,
        `• **Kiểm Tra Túi & Lập Đền:** ${REALM_PORTAL_URL}`,
      ].join('\n'),
      color: WARN_COLOR,
      footer: 'Vạn Giới Chinh Đồ • Cảnh Báo Sinh Tử Thật',
    };
  }

  if (kind === 'NEWBIE_SHIELD_EXPIRED') {
    const coordStr = p.q != null && p.r != null ? `(${p.q}, ${p.r})` : 'Thành Chính của bạn';
    return {
      title: `${safeEm('su_shield_def', 'ui_warn')} KHIÊN TÂN THỦ ĐÃ HẾT HIỆU LỰC`,
      description: [
        `• **Thông Báo Phòng Thủ:** Khiên Tân Thủ 5 ngày tại **${coordStr}** đã kết thúc.`,
        `\u00A0\u00A0↳ **Khuyến Nghị:** Nâng Tường Thành, Tháp Canh Trinh Sát và điều động quân đồn trú hoặc gia nhập Minh Ước ngay.`,
        `• **Điều Quân Phòng Ngự:** ${REALM_PORTAL_URL}`,
      ].join('\n'),
      color: SHIELD_COLOR,
      footer: 'Vạn Giới Chinh Đồ • Bảo Hộ Tân Thủ',
    };
  }

  if (kind === 'VASSAL_DEMAND') {
    const overlord = String(p.overlordName || p.attackerName || 'Tông Chủ Đối Địch');
    const tributePct = Number(p.tributePct ?? 10);
    return {
      title: `${safeEm('su_crossed_swords', 'ui_warn')} TỐI HẬU THƯ CHƯ HẦU — ${overlord.toUpperCase()}`,
      description: [
        `• **Yêu Sách Chư Hầu:** **${overlord}** vừa gửi lệnh đòi cống nạp **\`${tributePct}%\`** sản lượng đặc sản.`,
        `\u00A0\u00A0↳ **Lựa Chọn:** Vào Bản Đồ Chiến Lược để **Chấp Nhận Cống Nạp**, **Kháng Cự**, hoặc **Cầu Viện Đồng Minh**.`,
        `• **Phản Hồi Ngoại Giao:** ${REALM_PORTAL_URL}`,
      ].join('\n'),
      color: GOLD_COLOR,
      footer: 'Vạn Giới Chinh Đồ • Ngoại Giao Chiến Trường',
    };
  }

  if (kind === 'RADAR_OUTPOST_RAID') {
    const attackerName = String(p.attackerName || p.originLabel || 'Đội Quân Địch');
    const outpostName = String(p.outpostName || 'Tiền Đồn Viễn Chinh');
    const targetCoords = p.targetCoords || (p.center_q != null && p.center_r != null ? { q: p.center_q, r: p.center_r } : null);
    const coordStr = targetCoords ? `(${targetCoords.q}, ${targetCoords.r})` : 'tiền tuyến';
    const distHexes = Math.max(0, Math.floor(Number(p.distHexes ?? 24) || 0));
    const radarRadius = Math.max(24, Math.floor(Number(p.radarRadius ?? 24) || 24));
    const etaMinutes = p.etaMinutes != null
      ? Math.max(1, Math.round(Number(p.etaMinutes)))
      : Math.max(1, Math.round(Number(p.etaSec || 600) / 60));

    return {
      title: `${safeEm('ui_warn')} CẢNH BÁO RADAR TIỀN ĐỒN — ĐỊCH ĐANG TẬP KÍCH`,
      description: [
        `• **Tiền Đồn Bị Tập Kích:** **${outpostName}** tại tọa độ **${coordStr}** (tầm quét **\`${radarRadius}\`** ô).`,
        `\u00A0\u00A0↳ **Địch Áp Sát:** **${attackerName}** đang cách **\`${distHexes}\`** ô • ETA khoảng **\`${etaMinutes} phút\`**.`,
        `\u00A0\u00A0↳ **Hành Động Khẩn:** Chuyển bớt kho vật tư hoặc điều viện quân bảo vệ tuyến tiếp tế.`,
        `• **Mở Bản Đồ Ứng Chiến:** ${REALM_PORTAL_URL}`,
      ].join('\n'),
      color: WARN_COLOR,
      footer: 'Vạn Giới Chinh Đồ • Radar Tiền Đồn 24–36 Ô',
    };
  }

  // Default: RADAR_SIEGE_WARNING / radar_hostile_march
  const attackerName = String(p.attackerName || p.originLabel || 'Đội Quân Địch');
  const targetCoords = p.targetCoords || (p.q != null && p.r != null ? { q: p.q, r: p.r } : null);
  const coordStr = targetCoords ? `(${targetCoords.q}, ${targetCoords.r})` : 'Thành Chính của bạn';
  const distHexes = Math.max(0, Math.floor(Number(p.distHexes ?? 120) || 0));
  const etaMinutes = p.etaMinutes != null
    ? Math.max(1, Math.round(Number(p.etaMinutes)))
    : Math.max(1, Math.round(Number(p.etaSec || 1800) / 60));

  return {
    title: `${safeEm('ui_warn')} CẢNH BÁO RADAR TRINH SÁT — ĐỊCH ĐANG TIẾN CÔNG`,
    description: [
      `• **Phát Hiện Hành Quân Địch:** **${attackerName}** đang áp sát **${coordStr}** (cách **\`${distHexes}\`** ô).`,
      `\u00A0\u00A0↳ **Thời Gian Dự Kiến Tới Thành (ETA):** Khoảng **\`${etaMinutes} phút\`**.`,
      `\u00A0\u00A0↳ **Hành Động Khẩn:** Rút đặc sản vào kho an toàn, kích hoạt phòng tuyến hoặc xuất kích đánh chặn.`,
      `• **Mở Bản Đồ Ứng Chiến:** ${REALM_PORTAL_URL}`,
    ].join('\n'),
    color: WARN_COLOR,
    footer: 'Vạn Giới Chinh Đồ • Radar Tháp Canh 120–144 Ô',
  };
}

function buildHubEmbedFromSummary(summary) {
  const seasonName = String(summary.seasonName || 'Mùa 1: Vạn Giới Tranh Hùng');
  const stage = Math.max(1, Math.min(4, Math.floor(Number(summary.stage || 1))));
  const dayIndex = Math.max(1, Math.floor(Number(summary.dayIndex || 1)));
  const daysRemaining = Math.max(0, Math.floor(Number(summary.daysRemaining ?? 0)));

  const cit = summary.citadel;
  const citLine = cit
    ? `**${cit.name || 'Thành Chính'}** Lv.**${cit.level || 1}** tại tọa độ **\`(${cit.q ?? cit.center_q}, ${cit.r ?? cit.center_r})\`**`
    : 'Chưa dựng Thành Chính *(hãy vào Web chọn ô ngoài lõi cấm 250×250)*';

  const shieldDetail = summary.shieldActive
    ? `Khiên Tân Thủ đang bật (còn ~${Math.max(1, Math.floor(Number(summary.shieldHoursRemaining || 1)))} giờ)`
    : 'Khiên Tân Thủ đã kết thúc — giữ phòng tuyến & Tháp Canh hoạt động';

  const pureTl = fmtNum(summary.pureTl || 0);
  const pvpTl = fmtNum(summary.pvpSpoilsTl || 0);
  const bridgedLt = fmtNum(summary.weeklyBridgedLt || 0);
  const capLt = fmtNum(summary.weeklyCapLt || 60_000);
  const marches = Math.max(0, Math.floor(Number(summary.activeMarchesCount || 0)));
  const warns = Math.max(0, Math.floor(Number(summary.pendingWarningsCount || 0)));

  const title = `${safeEm('su_realm_star')} Vạn Giới Chinh Đồ — Cổng Chiến Lược (/chinhdo)`;
  const description = [
    `${safeEm('explorer_world_map_v14', 'su_sparkle')} Bản đồ 900×900 • 20 Vùng Sinh Thái • Đế Đô 169 Ô (Chính trị thời gian thực trên Web)`,
    '',
    `• **Mùa Giải & Chặng:** **${seasonName}** (Chặng **\`${stage}/4\`** • Ngày **\`${dayIndex}\`**)`,
    `\u00A0\u00A0↳ Còn lại: **\`${daysRemaining}\`** ngày trong chu kỳ chinh phạt.`,
    `• **Thành Chính:** ${citLine}`,
    `\u00A0\u00A0↳ Trạng thái bảo hộ: ${shieldDetail}.`,
    `• **Ngân Khố Tri Linh:** **\`${pureTl} TL\`** Tri Linh Sạch`,
    `\u00A0\u00A0↳ Chiến lợi phẩm PvP: **\`${pvpTl} TL\`** *(chỉ dùng Shop Web)* • Cầu Đổi Tuần: **\`${bridgedLt}/${capLt} LT\`**`,
    `• **Cảnh Báo Trinh Sát & Hành Quân:** **\`${marches}\`** cánh quân đang đi • **\`${warns}\`** cảnh báo chờ đọc`,
    `• **Cổng Chiến Lược Web:** ${REALM_PORTAL_URL}`,
  ].join('\n');

  return {
    title,
    description,
    color: DEFAULT_HUB_COLOR,
    footer: 'SuMi Ver 2.8 • Vận hành riêng LEGACY <-> TUF • Mở realm.thodong.com để thao tác chi tiết',
  };
}

/**
 * Fetches player Realm summary (via injected `deps.fetchSummary` or PG `realm.*`)
 * and builds the Discord `/chinhdo` hub embed adhering to the embed formatting guardrail.
 */
export async function getRealmDiscordHubEmbed(userId, deps = {}) {
  const cleanUid = String(userId ?? '').trim();
  if (!cleanUid) {
    const err = new Error('INVALID_USER_ID: userId is required');
    err.code = 'INVALID_USER_ID';
    throw err;
  }

  let summary = null;
  if (typeof deps.fetchSummary === 'function') {
    const raw = await deps.fetchSummary(cleanUid);
    const weeklyCapLt = resolveTierCapLt(raw);
    summary = {
      seasonName: raw?.seasonName || 'Mùa 1: Vạn Giới Tranh Hùng',
      stage: raw?.stage ?? 1,
      dayIndex: raw?.dayIndex ?? 1,
      daysRemaining: raw?.daysRemaining ?? 0,
      citadel: raw?.citadel || null,
      pureTl: Number(raw?.pureTl ?? 0),
      pvpSpoilsTl: Number(raw?.pvpSpoilsTl ?? 0),
      weeklyBridgedLt: Number(raw?.weeklyBridgedLt ?? 0),
      weeklyCapLt,
      activeMarchesCount: Number(raw?.activeMarchesCount ?? 0),
      pendingWarningsCount: Number(raw?.pendingWarningsCount ?? 0),
      shieldActive: Boolean(raw?.shieldActive),
      shieldHoursRemaining: Number(raw?.shieldHoursRemaining ?? 0),
    };
  } else {
    const pool = deps.pool || getRealmPgPool(deps.nodeRole || 'legacy', { env: deps.env });
    const nowMs = Number.isFinite(Number(deps.nowMs)) ? Number(deps.nowMs) : Date.now();
    const seasonRes = await pool.query(
      `SELECT season_id, name, current_stage, status, starts_at, ends_at
       FROM realm.seasons
       WHERE status = 'active'
       ORDER BY starts_at DESC
       LIMIT 1;`,
    );
    const season = seasonRes?.rows?.[0] || null;
    const seasonId = season?.season_id ? String(season.season_id) : 'season_1';
    const stageState = season?.starts_at
      ? getSeasonStageState(season.starts_at, nowMs)
      : { stage: Number(season?.current_stage || 1), dayOfSeason: 1, seasonDays: 60 };
    const effectiveStage = Math.max(Number(season?.current_stage || 1), Number(stageState.stage || 1));
    const dayIndex = Number(stageState.dayOfSeason ?? stageState.dayIndex ?? 1);
    const seasonDays = Number(stageState.seasonDays || 60);
    const endsMs = season?.ends_at ? Date.parse(season.ends_at) : NaN;
    const daysRemaining = Number.isFinite(endsMs)
      ? Math.max(0, Math.ceil((endsMs - nowMs) / 86_400_000))
      : Math.max(0, seasonDays - dayIndex);

    const [playerRes, citadelRes, warnRes] = await Promise.all([
      pool.query(
        `SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1;`,
        [seasonId, cleanUid],
      ),
      pool.query(
        `SELECT citadel_id, name, level, center_q, center_r, hp, max_hp
         FROM realm.citadels
         WHERE season_id = $1 AND user_id = $2
         ORDER BY placed_at ASC
         LIMIT 1;`,
        [seasonId, cleanUid],
      ),
      pool.query(
        `SELECT COUNT(*)::int AS cnt FROM realm.dm_outbox WHERE user_id = $1 AND status = 'pending';`,
        [cleanUid],
      ),
    ]);

    const player = playerRes?.rows?.[0] || null;
    const citadelRow = citadelRes?.rows?.[0] || null;
    let activeMarchesCount = 0;
    if (player?.player_id) {
      const marchRes = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM realm.marches WHERE player_id = $1 AND status = 'marching';`,
        [player.player_id],
      );
      activeMarchesCount = Number(marchRes?.rows?.[0]?.cnt || 0);
    }

    const shieldState = player ? getPlayerShieldState(player, nowMs) : { active: false, remainingMs: 0 };

    summary = {
      seasonName: season?.name || 'Mùa 1: Vạn Giới Tranh Hùng',
      stage: effectiveStage,
      dayIndex,
      seasonDays,
      daysRemaining,
      citadel: citadelRow
        ? {
            citadel_id: citadelRow.citadel_id,
            name: citadelRow.name || 'Thành Chính',
            level: Number(citadelRow.level || 1),
            q: Number(citadelRow.center_q),
            r: Number(citadelRow.center_r),
            hp: Number(citadelRow.hp || 0),
            maxHp: Number(citadelRow.max_hp || 0),
          }
        : null,
      pureTl: Number(player?.tri_linh || 0),
      pvpSpoilsTl: Number(player?.pvp_spoils_tl || 0),
      weeklyBridgedLt: Number(player?.weekly_lt_bridged || 0),
      weeklyCapLt: resolveTierCapLt(player),
      activeMarchesCount,
      pendingWarningsCount: Number(warnRes?.rows?.[0]?.cnt || 0),
      shieldActive: Boolean(shieldState.active),
      shieldHoursRemaining: shieldState.active ? Math.ceil(Number(shieldState.remainingMs || 0) / 3_600_000) : 0,
    };
  }

  const embed = buildHubEmbedFromSummary(summary);
  return {
    ok: true,
    userId: cleanUid,
    portalUrl: REALM_PORTAL_URL,
    summary,
    embed,
  };
}

/**
 * Claims up to `limit` (clamped 1..25, default 10) pending `realm.dm_outbox` alerts
 * atomically via `FOR UPDATE SKIP LOCKED` and maps them into Discord DM embeds.
 */
export async function drainRealmDmOutboxBatch(deps = {}) {
  const limit = Math.max(1, Math.min(25, Math.floor(Number(deps.limit ?? 10) || 10)));
  let rows = [];

  if (typeof deps.claimPending === 'function') {
    const claimed = await deps.claimPending(limit);
    rows = Array.isArray(claimed) ? claimed.slice(0, limit) : [];
  } else {
    const pool = deps.pool || getRealmPgPool(deps.nodeRole || 'legacy', { env: deps.env });
    const res = await pool.query(
      `WITH claimed AS (
         SELECT outbox_id
         FROM realm.dm_outbox
         WHERE status = 'pending'
         ORDER BY created_at ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE realm.dm_outbox
       SET status = 'sent',
           sent_at = now(),
           updated_at = now(),
           attempts = COALESCE(attempts, 0) + 1
       FROM claimed
       WHERE realm.dm_outbox.outbox_id = claimed.outbox_id
       RETURNING realm.dm_outbox.*;`,
      [limit],
    );
    rows = Array.isArray(res?.rows) ? res.rows : [];
  }

  const deliveries = rows.map((row) => {
    const outboxId = String(row.outbox_id || row.id || '');
    const userId = String(row.user_id || row.userId || '');
    const kind = String(row.event_type || row.kind || 'RADAR_SIEGE_WARNING');
    const embed = formatRadarWarningDmEmbed({ ...row, kind });
    return {
      id: outboxId,
      outboxId,
      userId,
      user_id: userId,
      kind,
      embed,
      title: embed.title,
      description: embed.description,
      color: embed.color,
      footer: embed.footer,
      content: embed.description,
      payload: row.payload || {},
      createdAt: row.created_at || null,
    };
  });

  const first = deliveries[0]
    ? {
        id: deliveries[0].id,
        user_id: deliveries[0].user_id,
        kind: deliveries[0].kind,
        title: deliveries[0].title,
        description: deliveries[0].description,
        footer: deliveries[0].footer,
        color: deliveries[0].color,
      }
    : null;

  return {
    ok: true,
    deliveries,
    count: deliveries.length,
    deliveries_count: deliveries.length,
    first_delivery: first,
  };
}
