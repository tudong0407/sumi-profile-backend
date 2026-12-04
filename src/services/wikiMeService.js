/**
 * src/services/wikiMeService.js
 * Strictly 100% Read-Only Backend Service for Wiki `/me/` & `/quanli/live-meta`.
 * NEVER invokes .insert(), .update(), .upsert(), .delete(), or .rpc().
 */

import crypto from 'node:crypto';
import { supabase } from '../config/supabase.js';
import { sanitizeUserId } from './profileService.js';
import { getRuntimeConfig } from './runtimeConfigService.js';
import { computePlotSnapshot } from './farmService.js';
import { ALCHEMY_RECIPE_BY_ID, ALCHEMY_DM_WARN_MINUTES } from '../data/v161AlchemyCatalog.js';
import { V14_EXPLORER_MAP_BY_ID } from '../data/v14ExpansionCatalog.js';
import { DOMAIN_TO_PET_ELEMENTS } from './battleEngine/setBonusEngine.js';
import {
  getCurrentQuanliSeason,
  getQuanliWeekKey,
  getWeeklyHotTrend,
  V20_SHOPS,
  V20_SHOP_BY_ID,
  MAINTENANCE_DECAY_PCT_PER_DAY,
  computeShopEconomyMetrics,
  getActivePetShopIncomeMult,
  resolvePetBudgetTierKey,
} from '../data/v20ShopCatalog.js';
import {
  simulateShopWindowDeterministic,
  summarizeGuestbookProgress,
} from './quanliService.js';
import {
  PET_CATALOG,
  PET_BY_TYPE,
  EQUIPMENT_CATALOG,
  EQUIPMENT_BY_ID,
  DOMAIN_CATALOG,
  DOMAIN_BY_ID,
  DIVINE_SENSE_CATALOG,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_CATALOG,
  DIVINE_REALM_BY_ID,
  AVATAR_FRAMES,
  GACHA_ROLE_CATALOG,
  ENCHANT_GRADE_ORDER,
  normalizeEnchantGrade,
} from '../data/catalog.js';

const VN_OFFSET_MS = 7 * 3600000;
const HOUR_MS = 3600000;
const DAY_MS = 86400000;
const EDGE_AUTH_MAX_SKEW_MS = 120_000;
const GRADE_ORDER = ENCHANT_GRADE_ORDER;
const RARITY_ORDER = {
  common: 1,
  rare: 2,
  epic: 3,
  mythic: 4,
  unique_supreme: 5,
  evolved_supreme: 6,
  supreme: 7,
  hon_nguyen: 8,
};

const TOWER_ARCHETYPES = [
  {
    id: 'loi_toc_pha_tran',
    name: 'Lôi Tốc Phá Trận',
    threat: 'Tốc độ cực cao, đánh phủ đầu gây Choáng / Tê Liệt và xuyên giáp tuyến trước.',
    counter_elements: ['Thổ', 'Hỗn Độn', 'Hư Không', 'Mộc'],
    avoid_elements: ['Kim', 'Thủy'],
    tactic_note: 'Ưu tiên Pet Thổ/Hỗn Độn hoặc Mộc hồi phục kết hợp Bảo Ngọc giảm sát thương & kháng Choáng.',
  },
  {
    id: 'tho_kim_phan_don',
    name: 'Thổ Kim Phản Đòn',
    threat: 'Khiên dày, DEF cao và Phản Đòn sát thương chuẩn trừ thẳng HP.',
    counter_elements: ['Mộc', 'Hỏa', 'Lôi', 'Hỗn Độn', 'Hư Không'],
    avoid_elements: [],
    tactic_note: 'Dùng Mộc/Hỏa/Lôi khắc hệ hoặc Hỗn Độn xuyên 60% DEF, kèm Vực/Ngọc kháng Phản Đòn & DoT.',
  },
  {
    id: 'hoa_doc_cam_hoi',
    name: 'Hỏa Độc Cấm Hồi',
    threat: 'Thiêu Đốt & Trúng Độc bỏ qua Khiên kèm hiệu ứng Giảm Hồi Máu.',
    counter_elements: ['Thủy', 'Quang', 'Hỗn Độn', 'Hư Không'],
    avoid_elements: ['Kim'],
    tactic_note: 'Ưu tiên Thủy khắc Hỏa & Quang/Hỗn Độn có Thanh Tẩy 10 Debuff hoặc Khiên dày chống sốc.',
  },
  {
    id: 'bang_thuy_khong_che',
    name: 'Băng Thủy Khống Chế',
    threat: 'Đóng Băng, giảm SPD và làm suy yếu ATK khiến đội chậm nhịp.',
    counter_elements: ['Lôi', 'Thổ', 'Quang', 'Hỗn Độn'],
    avoid_elements: ['Hỏa'],
    tactic_note: 'Dùng Lôi (x1.30 lên Thủy) hoặc Thổ/Quang miễn nhiễm khống chế để giữ nhịp ra đòn.',
  },
  {
    id: 'quang_am_thanh_tay',
    name: 'Quang Ám Thanh Tẩy',
    threat: 'Xóa buff có lợi, phản phệ Mị Hoặc và trao đổi sát thương lưỡng cực.',
    counter_elements: ['Ám', 'Quang', 'Hỗn Độn', 'Hư Không'],
    avoid_elements: [],
    tactic_note: 'Đấu lưỡng cực Quang/Ám (x1.25) hoặc Hỗn Độn/Hư Không miễn bị khắc hệ và giữ sát thương ổn định.',
  },
  {
    id: 'hu_khong_xuyen_khien',
    name: 'Hư Không Xuyên Khiên',
    threat: 'Xuyên 60% DEF, bỏ qua Khiên và giảm 15% mọi sát thương gánh chịu.',
    counter_elements: ['Hỗn Độn', 'Hư Không', 'Quang', 'Thủy', 'Lôi'],
    avoid_elements: [],
    tactic_note: 'Dùng Hỗn Độn/Hư Không cân kèo, kết hợp Bất Tử/Tái Sinh, Hồi Máu và Né Tránh cao.',
  },
];

function readHeaderCaseInsensitive(headers, targetName) {
  if (!headers) return '';
  if (typeof headers.get === 'function') {
    return String(headers.get(targetName) || '').trim();
  }
  const lower = targetName.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (String(k).toLowerCase() === lower) {
      return Array.isArray(v) ? String(v[0] || '').trim() : String(v ?? '').trim();
    }
  }
  return '';
}

function safeDecodeUri(raw) {
  const s = String(raw || '');
  if (!s) return '';
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

async function safeSelect(queryOrPromise) {
  if (!queryOrPromise) return { data: null, error: null };
  try {
    const res = await queryOrPromise;
    return { data: res?.data ?? null, error: res?.error ?? null };
  } catch (err) {
    return { data: null, error: err };
  }
}

function roundPct(owned, total) {
  if (!total || total <= 0) return 0;
  return Number(((owned / total) * 100).toFixed(2));
}

function pickHigherGrade(curGrade, nextGrade) {
  const curNorm = normalizeEnchantGrade(curGrade || 'D');
  const nextNorm = normalizeEnchantGrade(nextGrade || 'D');
  return GRADE_ORDER.indexOf(nextNorm) > GRADE_ORDER.indexOf(curNorm) ? nextNorm : curNorm;
}

/**
 * Compute live `/quanli` season, week key, weekly hot trend & strictly future Monday countdown.
 */
export function getQuanliLiveMeta(nowInput = new Date()) {
  const now = nowInput instanceof Date ? nowInput : new Date(nowInput);
  const weekKey = getQuanliWeekKey(now);
  let seasonOverride = 'auto';
  try {
    seasonOverride = getRuntimeConfig('shop_street')?.seasonOverride || 'auto';
  } catch {
    seasonOverride = 'auto';
  }
  const season = getCurrentQuanliSeason(now, seasonOverride);
  const trend = getWeeklyHotTrend(now);

  const [y, m, d] = weekKey.split('-').map(Number);
  const thisMondayUtcMs = Date.UTC(y, m - 1, d) - VN_OFFSET_MS;
  const next_monday_ms = thisMondayUtcMs + 7 * DAY_MS;
  const countdown_ms = Math.max(0, next_monday_ms - now.getTime());

  return {
    ok: true,
    now_iso: now.toISOString(),
    week_key: weekKey,
    season_override: seasonOverride,
    season: { ...season },
    weekly_hot_trend: { ...trend },
    next_monday_ms,
    next_monday_iso: new Date(next_monday_ms).toISOString(),
    countdown_ms,
  };
}

/**
 * Verify Cloudflare Worker signed identity headers (`x-sumi-wiki-*`) with constant-time HMAC-SHA256.
 */
export function verifyWikiEdgeAuthHeaders(headers, secret, nowMs = Date.now()) {
  const cleanSecret = String(secret || '').trim();
  if (!cleanSecret) {
    return { ok: false, error: 'SECRET_NOT_CONFIGURED' };
  }

  const userId = readHeaderCaseInsensitive(headers, 'x-sumi-wiki-user-id');
  if (!/^\d{15,22}$/.test(userId)) {
    return { ok: false, error: 'INVALID_USER_ID' };
  }

  const rawTs = readHeaderCaseInsensitive(headers, 'x-sumi-wiki-auth-ts');
  if (!/^\d+$/.test(rawTs)) {
    return { ok: false, error: 'INVALID_AUTH_TS' };
  }
  const ts = Number(rawTs);
  if (!Number.isFinite(ts) || Math.abs(nowMs - ts) > EDGE_AUTH_MAX_SKEW_MS) {
    return { ok: false, error: 'EXPIRED_AUTH_TS' };
  }

  const providedHex = readHeaderCaseInsensitive(headers, 'x-sumi-wiki-auth-sig').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(providedHex)) {
    return { ok: false, error: 'INVALID_AUTH_SIG' };
  }

  const expectedHex = crypto
    .createHmac('sha256', cleanSecret)
    .update(`${userId}:${rawTs}`)
    .digest('hex');

  const a = Buffer.from(providedHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: 'SIGNATURE_MISMATCH' };
  }

  const username = safeDecodeUri(readHeaderCaseInsensitive(headers, 'x-sumi-wiki-username'));
  const globalName = safeDecodeUri(readHeaderCaseInsensitive(headers, 'x-sumi-wiki-global-name')) || username;
  const avatar = readHeaderCaseInsensitive(headers, 'x-sumi-wiki-avatar') || null;

  return {
    ok: true,
    userId,
    username,
    globalName,
    avatar,
    ts,
  };
}

function buildFarmSection(farmRows = [], user, now) {
  const nowMs = now.getTime();
  const plots = (farmRows || []).map((row) => {
    const snap = computePlotSnapshot(row, now);
    return {
      slot_index: Number(snap.slot_index || 0),
      plot_type: snap.plot_type || 'linh_dien',
      plot_label: snap.plot_label || 'Linh Điền',
      status: snap.status || 'empty',
      computed_status: snap.computed_status || 'empty',
      needs_care: Boolean(snap.needs_care),
      seed_id: snap.seed_id || null,
      seed_name: snap.seed?.name || null,
      planted_at: snap.planted_at || null,
      last_cared_at: snap.last_cared_at || null,
      care_count: Number(snap.care_count || 0),
      mature_at_iso: snap.mature_at_iso || null,
      summary: snap.summary || '',
    };
  });

  const summary = {
    total_plots: plots.length,
    growing: plots.filter((p) => p.computed_status === 'growing').length,
    ready: plots.filter((p) => p.computed_status === 'ready').length,
    wilted: plots.filter((p) => p.computed_status === 'wilted').length,
    needs_care: plots.filter((p) => p.needs_care).length,
    empty: plots.filter((p) => p.computed_status === 'empty').length,
  };

  return {
    auto_farm_until: user?.auto_farm_until || null,
    auto_farm_active: Boolean(user?.auto_farm_until && new Date(user.auto_farm_until).getTime() > nowMs),
    summary,
    plots,
  };
}

function buildAlchemySection(alcProfile, furnaceRows = [], now) {
  const nowMs = now.getTime();
  const warnWindowMs = (ALCHEMY_DM_WARN_MINUTES + 5) * 60_000;
  const sorted = [...(furnaceRows || [])].sort(
    (a, b) => Number(a.slot_index ?? a.furnace_slot ?? 0) - Number(b.slot_index ?? b.furnace_slot ?? 0),
  );

  const furnaces = sorted.map((s) => {
    const slotIndex = Number(s.slot_index ?? s.furnace_slot ?? 1);
    const rawStatus = String(s.status || 'idle');
    const recipe = s.recipe_id ? (ALCHEMY_RECIPE_BY_ID[s.recipe_id] || null) : null;
    const readyAt = s.ready_at || s.finish_at || null;
    const burnAt = s.burn_at || s.explode_at || null;
    const repairUntil = s.repair_until || null;
    const protectedThisCycle = Boolean(s.protected_this_cycle);

    const readyMs = readyAt ? new Date(readyAt).getTime() : NaN;
    const burnMs = burnAt ? new Date(burnAt).getTime() : NaN;
    const repairMs = repairUntil ? new Date(repairUntil).getTime() : NaN;

    let computedStatus = rawStatus;
    if (rawStatus === 'exploded') {
      computedStatus = Number.isFinite(repairMs) && nowMs >= repairMs ? 'idle' : 'exploded';
    } else if (rawStatus === 'brewing') {
      if (Number.isFinite(burnMs) && nowMs >= burnMs) computedStatus = 'burned';
      else if (Number.isFinite(readyMs) && nowMs >= readyMs) computedStatus = 'ready';
      else computedStatus = 'brewing';
    }

    const msToReady = Number.isFinite(readyMs) ? Math.max(0, readyMs - nowMs) : null;
    const msToExplode = Number.isFinite(burnMs) ? Math.max(0, burnMs - nowMs) : null;
    const nearingExplode = Boolean(
      rawStatus === 'brewing'
      && Number.isFinite(burnMs)
      && burnMs > nowMs
      && (burnMs - nowMs) <= warnWindowMs,
    );

    return {
      slot_index: slotIndex,
      status: rawStatus,
      computed_status: computedStatus,
      recipe_id: s.recipe_id || null,
      recipe_name: recipe?.name || s.recipe_id || null,
      started_at: s.started_at || null,
      ready_at: readyAt,
      burn_at: burnAt,
      repair_until: repairUntil,
      protected_this_cycle: protectedThisCycle,
      ms_to_ready: msToReady,
      ms_to_explode: msToExplode,
      nearing_explode: nearingExplode,
    };
  });

  return {
    furnace_level: Number(alcProfile?.furnace_level || 1),
    slot2_unlocked: Boolean(alcProfile?.slot2_unlocked),
    batches_today: Number(alcProfile?.batches_today || 0),
    total_batches_completed: Number(alcProfile?.total_batches_completed || 0),
    furnaces,
  };
}

function buildExplorerSection(expeditions = [], now) {
  const nowMs = now.getTime();
  const active_expeditions = (expeditions || []).map((exp) => {
    const startedMs = exp.started_at ? new Date(exp.started_at).getTime() : NaN;
    const endsMs = exp.ends_at ? new Date(exp.ends_at).getTime() : NaN;
    let progressPct = 0;
    if (Number.isFinite(startedMs) && Number.isFinite(endsMs) && endsMs > startedMs) {
      progressPct = Math.max(0, Math.min(100, Number((((nowMs - startedMs) / (endsMs - startedMs)) * 100).toFixed(2))));
    } else if (Number.isFinite(endsMs) && nowMs >= endsMs) {
      progressPct = 100;
    }
    const completed = Number.isFinite(endsMs) && nowMs >= endsMs;
    const remainingMs = Number.isFinite(endsMs) ? Math.max(0, endsMs - nowMs) : 0;
    const mapMeta = V14_EXPLORER_MAP_BY_ID[exp.map_id] || null;

    return {
      expedition_id: exp.expedition_id || exp.id || null,
      map_id: exp.map_id || null,
      map_name: mapMeta?.name || exp.map_id || 'Chưa rõ',
      pet_id: exp.pet_id ?? null,
      pet_type: exp.pet_type || null,
      duration_hours: Number(exp.duration_hours || 0),
      started_at: exp.started_at || null,
      ends_at: exp.ends_at || null,
      progress_pct: progressPct,
      completed,
      remaining_ms: remainingMs,
    };
  });

  return { active_expeditions };
}

function buildQuanliSection({
  cleanId,
  now,
  qlProfile,
  shopRows,
  staffRows,
  pets,
  activePet,
}) {
  const nowMs = now.getTime();
  const profile = qlProfile || {};
  const vacationMode = Boolean(profile.vacation_mode);
  const guestbookSummary = summarizeGuestbookProgress(profile.guestbook_json || {});
  let shopCfg = {};
  try {
    shopCfg = getRuntimeConfig('shop_street') || {};
  } catch {
    shopCfg = {};
  }

  const petById = new Map((pets || []).map((p) => [Number(p.pet_id), p]));
  const staffByShop = new Map();
  for (const st of staffRows || []) {
    const sid = Number(st.shop_id);
    if (!staffByShop.has(sid)) staffByShop.set(sid, []);
    staffByShop.get(sid).push({
      ...st,
      pet: petById.get(Number(st.pet_id)) || null,
    });
  }
  for (const list of staffByShop.values()) {
    list.sort((a, b) => Number(a.slot_pos || 0) - Number(b.slot_pos || 0));
  }

  const isHnActive = resolvePetBudgetTierKey(activePet || {}) === 'hon_nguyen';
  const activePetMult = getActivePetShopIncomeMult(activePet);

  const shops = [...(shopRows || [])]
    .sort((a, b) => Number(a.slot_index || 0) - Number(b.slot_index || 0))
    .map((s) => {
      const shopMeta = V20_SHOP_BY_ID[s.shop_type] || V20_SHOPS[0];
      const staffEntries = staffByShop.get(Number(s.shop_id)) || [];
      const prevSettledMs = s.last_settled_at ? new Date(s.last_settled_at).getTime() : nowMs;
      const rawElapsedHours = Math.max(0, (nowMs - prevSettledMs) / HOUR_MS);
      const prevCond = Math.max(0, Math.min(100, Number(s.condition_pct ?? 100)));
      const decayAmt = vacationMode ? 0 : rawElapsedHours * (MAINTENANCE_DECAY_PCT_PER_DAY / 24);
      const liveConditionPct = Math.max(0, Number((prevCond - decayAmt).toFixed(2)));

      const sim = vacationMode
        ? {
            delta_lt: 0,
            recent_visits: Array.isArray(s.recent_visits) ? s.recent_visits : [],
            metrics: computeShopEconomyMetrics(s, { cfg: shopCfg, isHonNguyenActive: isHnActive }),
          }
        : simulateShopWindowDeterministic(s, {
            userId: cleanId,
            now,
            activePet,
            staffEntries,
            guestbookSummary,
            shopCfg,
            poolMap: new Map(),
          });

      const capHours = Number(sim.metrics.capHours.toFixed(2));
      const elapsedHours = Number(Math.min(capHours, rawElapsedHours).toFixed(2));
      const pendingBase = Number(s.pending_lt || 0);
      const deltaLt = Number(sim.delta_lt || 0);
      const projectedStoredLt = Number((pendingBase + deltaLt).toFixed(2));
      const estimatedCapLt = Math.max(1, Math.round(sim.metrics.baseDailyLt * (capHours / 24) * activePetMult));
      const timeFillPct = capHours > 0 ? (elapsedHours / capHours) * 100 : 0;
      const ltFillPct = (projectedStoredLt / estimatedCapLt) * 100;
      const capFillPct = Number(Math.min(100, Math.max(timeFillPct, ltFillPct)).toFixed(2));

      const supplyTier = Number(s.supply_tier || 0);
      const supplyExpiresMs = s.supply_expires_at ? new Date(s.supply_expires_at).getTime() : NaN;
      const supplyActive = supplyTier > 0 && Number.isFinite(supplyExpiresMs) && supplyExpiresMs > nowMs;
      const supplyExpired = Boolean(s.supply_expires_at && Number.isFinite(supplyExpiresMs) && supplyExpiresMs <= nowMs);

      return {
        shop_id: Number(s.shop_id),
        slot_index: Number(s.slot_index || 1),
        shop_type: s.shop_type,
        shop_name: shopMeta?.name || s.shop_type,
        eff_level: Number(s.eff_level || 1),
        rep_level: Number(s.rep_level || 1),
        cap_level: Number(s.cap_level || 1),
        rank: sim.metrics.rankInfo?.rank || 1,
        rank_name: sim.metrics.rankInfo?.name || '',
        projected_stored_lt: projectedStoredLt,
        pending_lt_base: pendingBase,
        delta_lt: deltaLt,
        condition_pct: liveConditionPct,
        cap_hours: capHours,
        elapsed_hours: elapsedHours,
        cap_fill_pct: capFillPct,
        supply_tier: supplyTier,
        supply_expires_at: s.supply_expires_at || null,
        supply_active: supplyActive,
        supply_expired: supplyExpired,
        staff: staffEntries.map((st) => ({
          slot_pos: Number(st.slot_pos || 1),
          pet_id: Number(st.pet_id),
          pet_type: st.pet?.pet_type || null,
          pet_name: st.pet?.pet_name || null,
          element: st.pet?.element || null,
        })),
        recent_visits: Array.isArray(sim.recent_visits) ? sim.recent_visits : [],
      };
    });

  return {
    shops,
    pet_wallet_lt: Number(activePet?.wallet_lt || 0),
    locked_pet_wallet_lt: Number(profile.locked_pet_wallet_lt || 0),
    grace_free_lt: Number(activePet?.grace_free_lt || 0),
    vacation_mode: vacationMode,
    merchant_score: Number(profile.merchant_score || 0),
    guestbook_summary: guestbookSummary,
    live_meta: getQuanliLiveMeta(now),
  };
}

function buildAlerts({ farm, alchemy, explorer, quanli, pets }) {
  const alerts = [];

  for (const p of farm.plots || []) {
    if (p.computed_status === 'wilted') {
      alerts.push({
        level: 'danger',
        system: 'farm',
        title: `Ô Nông Trại #${p.slot_index} đã héo`,
        detail: `${p.seed_name || 'Cây/Trứng'} tại ${p.plot_label} đã quá hạn chăm sóc.`,
      });
    } else if (p.computed_status === 'ready') {
      alerts.push({
        level: 'info',
        system: 'farm',
        title: `Ô Nông Trại #${p.slot_index} sẵn sàng thu hoạch`,
        detail: `${p.seed_name || 'Nông sản'} tại ${p.plot_label} đã chín muồi.`,
      });
    } else if (p.needs_care) {
      alerts.push({
        level: 'warn',
        system: 'farm',
        title: `Ô Nông Trại #${p.slot_index} cần chăm sóc`,
        detail: `${p.seed_name || 'Ô trồng'} cần tưới nước / cho ăn ngay.`,
      });
    }
  }

  for (const f of alchemy.furnaces || []) {
    if (f.computed_status === 'exploded') {
      alerts.push({
        level: 'danger',
        system: 'alchemy',
        title: `Lò Luyện Đan #${f.slot_index} đã nổ`,
        detail: `Cần chờ hết khóa hoặc dùng /luyendan để sửa lò.`,
      });
    } else if (f.computed_status === 'burned') {
      alerts.push({
        level: 'danger',
        system: 'alchemy',
        title: `Lò #${f.slot_index} bị cháy phế đan`,
        detail: `${f.recipe_name || 'Mẻ đan'} đã quá hạn ân hạn.`,
      });
    } else if (f.nearing_explode) {
      const minsLeft = Math.max(1, Math.ceil((f.ms_to_explode || 0) / 60_000));
      alerts.push({
        level: 'danger',
        system: 'alchemy',
        title: `Lò #${f.slot_index} sắp cháy nổ (${minsLeft}p)`,
        detail: `${f.recipe_name || 'Mẻ đan'} sắp hết ân hạn${f.protected_this_cycle ? '' : ' (chưa có Hộ Lò)'}.`,
      });
    } else if (f.computed_status === 'ready') {
      alerts.push({
        level: 'info',
        system: 'alchemy',
        title: `Lò #${f.slot_index} đã chín`,
        detail: `${f.recipe_name || 'Đan dược'} đã hoàn tất, vào thu hoạch ngay.`,
      });
    } else if (f.computed_status === 'brewing' && !f.protected_this_cycle) {
      alerts.push({
        level: 'warn',
        system: 'alchemy',
        title: `Lò #${f.slot_index} đang nấu chưa có bảo vệ`,
        detail: `${f.recipe_name || 'Mẻ đan'} chưa bật Hộ Lò chu kỳ này.`,
      });
    }
  }

  for (const exp of explorer.active_expeditions || []) {
    if (exp.completed) {
      alerts.push({
        level: 'info',
        system: 'explorer',
        title: `Chuyến thám hiểm ${exp.map_name} đã hoàn tất`,
        detail: `Dùng /explorer để nhận thưởng và giải phóng Linh Thú.`,
      });
    }
  }

  for (const s of quanli.shops || []) {
    if (s.condition_pct <= 50) {
      alerts.push({
        level: s.condition_pct <= 15 ? 'danger' : 'warn',
        system: 'quanli',
        title: `Quán #${s.slot_index} (${s.shop_name}) xuống cấp (${s.condition_pct}%)`,
        detail: `Độ bền còn ${s.condition_pct}%, cần bảo trì để tránh giảm danh tiếng.`,
      });
    }
    if (s.supply_expired) {
      alerts.push({
        level: 'warn',
        system: 'quanli',
        title: `Quán #${s.slot_index} (${s.shop_name}) hết hạn Tiếp Tế`,
        detail: `Gói Tiếp Tế đã hết hạn, hãy nạp lại tại /quanli.`,
      });
    }
    if (s.cap_fill_pct >= 90) {
      alerts.push({
        level: 'warn',
        system: 'quanli',
        title: `Quán #${s.slot_index} (${s.shop_name}) gần đầy trần (${s.cap_fill_pct}%)`,
        detail: `Đã tích lũy ~${Math.round(s.projected_stored_lt).toLocaleString('vi-VN')} LT (${s.elapsed_hours}/${s.cap_hours}h).`,
      });
    }
  }

  for (const pet of pets || []) {
    const disc = Number(pet.discontent || 0);
    if (disc >= 70) {
      alerts.push({
        level: disc >= 90 ? 'danger' : 'warn',
        system: 'pet',
        title: `${pet.pet_name || pet.pet_type} đang khó chịu (${disc}%)`,
        detail: `Độ khó chịu đạt ${disc}%, hãy nạp Ví Tiêu Vặt hoặc tương tác tại /pet & /quanli.`,
      });
    }
  }

  return alerts;
}

function buildCodexSection({ petRows, itemRows, domainRows, frameRows, roleRows, now }) {
  const nowMs = now.getTime();
  const petsOwnedMap = {};
  for (const p of petRows || []) {
    const key = String(p.pet_type || '').trim();
    if (!key) continue;
    const prev = petsOwnedMap[key];
    petsOwnedMap[key] = {
      owned: true,
      is_evolved: Boolean(prev?.is_evolved || p.is_evolved),
      is_hon_nguyen: Boolean(prev?.is_hon_nguyen || p.is_hon_nguyen || p.hon_nguyen_at),
      max_level: Math.max(prev?.max_level || 0, Number(p.level || 1)),
      max_stars: Math.max(prev?.max_stars || 0, Number(p.star || 1)),
    };
  }

  const equipOwnedMap = {};
  for (const it of itemRows || []) {
    const key = String(it.item_id || '').trim();
    if (!key) continue;
    const prev = equipOwnedMap[key];
    equipOwnedMap[key] = {
      owned: true,
      is_evolved: Boolean(prev?.is_evolved || it.is_evolved),
      max_level: Math.max(prev?.max_level || 0, Number(it.level || 1)),
      best_grade: pickHigherGrade(prev?.best_grade, it.enchant_grade || 'D'),
    };
  }

  const domainsOwnedMap = {};
  for (const d of domainRows || []) {
    const key = String(d.entity_id || d.domain_id || '').trim();
    if (!key) continue;
    domainsOwnedMap[key] = {
      owned: true,
      entity_kind: d.entity_kind || (DOMAIN_BY_ID[key] ? 'domain' : DIVINE_SENSE_BY_ID[key] ? 'sense' : 'realm'),
    };
  }

  const frameSet = new Set();
  for (const f of frameRows || []) {
    const fid = String(f.frame_id || '').trim();
    if (fid) frameSet.add(fid);
  }
  const frames = [...frameSet];

  const roleSet = new Set();
  for (const r of roleRows || []) {
    const rid = String(r.role_id || '').trim();
    if (!rid) continue;
    const active = Boolean(r.is_permanent) || !r.expires_at || new Date(r.expires_at).getTime() > nowMs;
    if (active) roleSet.add(rid);
  }
  const roles = [...roleSet];

  const validDomainIds = new Set([
    ...DOMAIN_CATALOG.map((d) => d.domain_id),
    ...DIVINE_SENSE_CATALOG.map((s) => s.sense_id),
    ...DIVINE_REALM_CATALOG.map((r) => r.realm_id),
  ]);
  const validFrameIds = new Set(AVATAR_FRAMES.map((f) => f.frame_id));
  const validRoleIds = new Set(GACHA_ROLE_CATALOG.map((r) => r.role_id));

  const petOwnedCount = Object.keys(petsOwnedMap).filter((k) => Boolean(PET_BY_TYPE[k])).length;
  const equipOwnedCount = Object.keys(equipOwnedMap).filter((k) => Boolean(EQUIPMENT_BY_ID[k])).length;
  const domainOwnedCount = Object.keys(domainsOwnedMap).filter((k) => validDomainIds.has(k)).length;
  const frameOwnedCount = frames.filter((k) => validFrameIds.has(k)).length;
  const roleOwnedCount = roles.filter((k) => validRoleIds.has(k)).length;

  const totalPets = PET_CATALOG.length;
  const totalEquip = EQUIPMENT_CATALOG.length;
  const totalDomains = DOMAIN_CATALOG.length + DIVINE_SENSE_CATALOG.length + DIVINE_REALM_CATALOG.length;
  const totalFrames = AVATAR_FRAMES.length;
  const totalRoles = GACHA_ROLE_CATALOG.length;

  const overallOwned = petOwnedCount + equipOwnedCount + domainOwnedCount + frameOwnedCount + roleOwnedCount;
  const overallTotal = totalPets + totalEquip + totalDomains + totalFrames + totalRoles;

  return {
    owned: {
      pets: petsOwnedMap,
      equipment: equipOwnedMap,
      domains: domainsOwnedMap,
      frames,
      roles,
    },
    index_stats: {
      pets: { owned: petOwnedCount, total: totalPets, pct: roundPct(petOwnedCount, totalPets) },
      equipment: { owned: equipOwnedCount, total: totalEquip, pct: roundPct(equipOwnedCount, totalEquip) },
      domains: { owned: domainOwnedCount, total: totalDomains, pct: roundPct(domainOwnedCount, totalDomains) },
      frames: { owned: frameOwnedCount, total: totalFrames, pct: roundPct(frameOwnedCount, totalFrames) },
      roles: { owned: roleOwnedCount, total: totalRoles, pct: roundPct(roleOwnedCount, totalRoles) },
      overall: { owned: overallOwned, total: overallTotal, pct: roundPct(overallOwned, overallTotal) },
    },
  };
}

function scoreElementFit(entityElement, counterSet, avoidSet) {
  if (!entityElement) return 0;
  if (counterSet.has(entityElement)) return 1000;
  if (avoidSet.has(entityElement)) return -400;
  return 100;
}

function scoreDomainFit(domainCatalogEntry, counterSet, avoidSet) {
  const mapped = DOMAIN_TO_PET_ELEMENTS[String(domainCatalogEntry?.element || '').trim()] || [];
  let best = 0;
  for (const el of mapped) {
    if (counterSet.has(el)) best = Math.max(best, 1000);
    else if (avoidSet.has(el)) best = Math.min(best, -300);
  }
  return best;
}

function buildTowerAdvisor({ petRows, itemRows, domainRows }) {
  const enrichedPets = (petRows || []).map((p) => {
    const meta = PET_BY_TYPE[p.pet_type] || {};
    const rk = p.is_hon_nguyen ? 'hon_nguyen' : (p.is_evolved ? 'evolved_supreme' : (p.rarity_key || meta.rarity_key || 'common'));
    return {
      pet_id: p.pet_id,
      pet_type: p.pet_type,
      pet_name: p.pet_name || meta.pet_name || p.pet_type,
      element: p.element || meta.element || 'Kim',
      rarity_key: rk,
      level: Number(p.level || 1),
      star: Number(p.star || 1),
      power_score: Number(p.power_score || meta.base_power || 0),
      is_evolved: Boolean(p.is_evolved),
      is_hon_nguyen: Boolean(p.is_hon_nguyen),
    };
  });

  const enrichedItems = (itemRows || []).map((row) => {
    const meta = EQUIPMENT_BY_ID[row.item_id] || {};
    const grade = normalizeEnchantGrade(row.enchant_grade || 'D');
    return {
      item_id: row.item_id,
      item_name: meta.item_name || row.item_id,
      item_type: row.slot || meta.item_type || 'weapon',
      element: meta.element || 'Kim',
      rarity_key: meta.rarity_key || 'common',
      is_unique: Boolean(meta.is_unique),
      is_evolved: Boolean(row.is_evolved),
      enchant_grade: grade,
      grade_rank: GRADE_ORDER.indexOf(grade),
    };
  });

  const enrichedDomains = (domainRows || []).map((row) => {
    const id = row.entity_id || row.domain_id;
    const kind = row.entity_kind || (DOMAIN_BY_ID[id] ? 'domain' : DIVINE_SENSE_BY_ID[id] ? 'sense' : 'realm');
    const meta = kind === 'domain' ? DOMAIN_BY_ID[id] : kind === 'sense' ? DIVINE_SENSE_BY_ID[id] : DIVINE_REALM_BY_ID[id];
    return {
      entity_id: id,
      entity_kind: kind,
      name: meta?.name || id,
      element: meta?.element || '',
      rarity_key: meta?.rarity_key || 'common',
      is_unique: Boolean(meta?.is_unique),
    };
  });

  const pickBestPet = (counterSet, avoidSet) => {
    if (enrichedPets.length === 0) return null;
    const scored = enrichedPets.map((p) => {
      const elScore = scoreElementFit(p.element, counterSet, avoidSet) * 10000;
      const tierScore = (RARITY_ORDER[p.rarity_key] || 1) * 100000;
      const power = p.power_score;
      return { pet: p, score: elScore + tierScore + power };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored[0].pet;
  };

  const pickBestItem = (itemType, counterSet, avoidSet) => {
    const pool = enrichedItems.filter((it) => it.item_type === itemType);
    if (pool.length === 0) return null;
    const scored = pool.map((it) => {
      const elScore = scoreElementFit(it.element, counterSet, avoidSet) * 1000;
      const evoBonus = it.is_evolved ? 50000 : 0;
      const uniqueBonus = it.is_unique ? 20000 : 0;
      const rarBonus = (RARITY_ORDER[it.rarity_key] || 1) * 2000;
      const gradeBonus = it.grade_rank * 500;
      return { item: it, score: elScore + evoBonus + uniqueBonus + rarBonus + gradeBonus };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored[0].item;
  };

  const pickBestDomain = (kind, counterSet, avoidSet) => {
    const pool = enrichedDomains.filter((d) => d.entity_kind === kind);
    if (pool.length === 0) return null;
    const scored = pool.map((d) => {
      const elScore = scoreDomainFit(d, counterSet, avoidSet) * 1000;
      const uniqueBonus = d.is_unique ? 20000 : 0;
      const rarBonus = (RARITY_ORDER[d.rarity_key] || 1) * 2000;
      return { domain: d, score: elScore + uniqueBonus + rarBonus };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored[0].domain;
  };

  const archetypes = TOWER_ARCHETYPES.map((arch) => {
    const counterSet = new Set(arch.counter_elements);
    const avoidSet = new Set(arch.avoid_elements);
    return {
      ...arch,
      recommended: {
        pet: pickBestPet(counterSet, avoidSet),
        weapon: pickBestItem('weapon', counterSet, avoidSet),
        gem: pickBestItem('gem', counterSet, avoidSet),
        soul: pickBestItem('soul', counterSet, avoidSet),
        domain: pickBestDomain('domain', counterSet, avoidSet),
        sense: pickBestDomain('sense', counterSet, avoidSet),
        realm: pickBestDomain('realm', counterSet, avoidSet),
      },
    };
  });

  return {
    floor_range: 'F501-F1000',
    archetypes,
  };
}

/**
 * Assemble complete read-only personal snapshot for `/me/` dashboard.
 * STRICTLY READ-ONLY: only `.select(...)` queries, zero writes or RPCs.
 */
export async function getWikiMeSnapshot(userId, discordMeta = {}, deps = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return { ok: false, status: 400, error: 'INVALID_USER_ID' };
  }

  const sb = deps.supabase || supabase;
  const now = deps.now ? new Date(deps.now) : new Date();

  let userRes = { data: null };
  let petsRes = { data: [] };
  let itemsRes = { data: [] };
  let domainsRes = { data: [] };
  let rolesRes = { data: [] };
  let inventoryRes = { data: [] };
  let loadoutsRes = { data: [] };
  let farmRes = { data: [] };
  let explorerRes = { data: [] };
  let alcProfRes = { data: null };
  let alcFurnaceRes = { data: [] };
  let qlProfRes = { data: null };
  let shopsRes = { data: [] };
  let framesRes = { data: [] };
  let staffRows = [];

  if (sb) {
    [
      userRes,
      petsRes,
      itemsRes,
      domainsRes,
      rolesRes,
      inventoryRes,
      loadoutsRes,
      farmRes,
      explorerRes,
      alcProfRes,
      alcFurnaceRes,
      qlProfRes,
      shopsRes,
      framesRes,
    ] = await Promise.all([
      safeSelect(sb.from('users').select('*').eq('user_id', cleanId).maybeSingle()),
      safeSelect(sb.from('user_pets').select('*').eq('user_id', cleanId)),
      safeSelect(sb.from('user_pet_items').select('*').eq('user_id', cleanId)),
      safeSelect(sb.from('user_domains').select('*').eq('user_id', cleanId)),
      safeSelect(sb.from('user_roles').select('*').eq('user_id', cleanId)),
      safeSelect(sb.from('user_inventory').select('*').eq('user_id', cleanId)),
      safeSelect(sb.from('user_loadouts').select('*').eq('user_id', cleanId)),
      safeSelect(sb.from('user_farm_plots').select('*').eq('user_id', cleanId).order('slot_index', { ascending: true })),
      safeSelect(sb.from('explorer_expeditions').select('*').eq('user_id', cleanId).eq('status', 'active')),
      safeSelect(sb.from('user_alchemy_profiles').select('*').eq('user_id', cleanId).maybeSingle()),
      safeSelect(sb.from('user_alchemy_furnaces').select('*').eq('user_id', cleanId).order('slot_index', { ascending: true })),
      safeSelect(sb.from('user_quanli_profiles').select('*').eq('user_id', cleanId).maybeSingle()),
      safeSelect(sb.from('user_shops').select('*').eq('user_id', cleanId).order('slot_index', { ascending: true })),
      safeSelect(sb.from('user_frames').select('*').eq('user_id', cleanId)),
    ]);

    const shopIds = (shopsRes.data || [])
      .map((s) => Number(s.shop_id))
      .filter((id) => Number.isFinite(id) && id > 0);
    if (shopIds.length > 0) {
      const staffQuery = sb.from('user_shop_staff').select('*');
      const staffRes = typeof staffQuery.in === 'function'
        ? await safeSelect(staffQuery.in('shop_id', shopIds))
        : await safeSelect(staffQuery.eq('user_id', cleanId));
      staffRows = staffRes.data || [];
    }
  }

  const user = userRes.data || null;
  const petRows = petsRes.data || [];
  const itemRows = itemsRes.data || [];
  const domainRows = domainsRes.data || [];
  const roleRows = rolesRes.data || [];
  const inventoryRows = inventoryRes.data || [];
  const loadoutRows = loadoutsRes.data || [];
  const farmRows = farmRes.data || [];
  const expeditionRows = explorerRes.data || [];
  const alcProfile = alcProfRes.data || null;
  const furnaceRows = alcFurnaceRes.data || [];
  const qlProfile = qlProfRes.data || null;
  const shopRows = shopsRes.data || [];
  const frameRows = framesRes.data || [];

  const activePet = petRows.find((p) => Boolean(p.is_active)) || petRows[0] || null;
  const farm = buildFarmSection(farmRows, user, now);
  const alchemy = buildAlchemySection(alcProfile, furnaceRows, now);
  const explorer = buildExplorerSection(expeditionRows, now);
  const quanli = buildQuanliSection({
    cleanId,
    now,
    qlProfile,
    shopRows,
    staffRows,
    pets: petRows,
    activePet,
  });
  const alerts = buildAlerts({ farm, alchemy, explorer, quanli, pets: petRows });
  const codex = buildCodexSection({
    petRows,
    itemRows,
    domainRows,
    frameRows,
    roleRows,
    now,
  });
  const tower_advisor = buildTowerAdvisor({
    petRows,
    itemRows,
    domainRows,
  });

  const inventorySummary = {};
  for (const inv of inventoryRows) {
    if (inv?.item_id) {
      inventorySummary[inv.item_id] = Number(inv.quantity || 0);
    }
  }

  return {
    ok: true,
    read_only: true,
    generated_at: now.toISOString(),
    discord: {
      id: cleanId,
      username: discordMeta.username || user?.username || null,
      global_name: discordMeta.globalName || discordMeta.global_name || user?.username || null,
      avatar: discordMeta.avatar || null,
    },
    profile: {
      exists: Boolean(user),
      user_id: cleanId,
      username: user?.username || discordMeta.globalName || discordMeta.username || null,
      level: Number(user?.level || 1),
      exp: Number(user?.exp || 0),
      linh_thach: Number(user?.linh_thach ?? user?.coins ?? 0),
      farm_essence: Number(user?.farm_essence || 0),
      red_gold_crystals: Number(user?.red_gold_crystals || 0),
      power_score: Number(user?.power_score || 0),
      tower_floor: Number(user?.tower_floor || 0),
      active_loadout_slot: Number(user?.active_loadout_slot || 1),
      avatar_frame: user?.avatar_frame || 'default',
      marry_user_id: user?.marry_user_id || null,
      clan_id: user?.clan_id || null,
      active_pet: activePet
        ? {
            pet_id: activePet.pet_id,
            pet_type: activePet.pet_type,
            pet_name: activePet.pet_name || PET_BY_TYPE[activePet.pet_type]?.pet_name || activePet.pet_type,
            element: activePet.element || PET_BY_TYPE[activePet.pet_type]?.element || 'Kim',
            rarity_key: activePet.rarity_key || PET_BY_TYPE[activePet.pet_type]?.rarity_key || 'common',
            level: Number(activePet.level || 1),
            star: Number(activePet.star || 1),
            power_score: Number(activePet.power_score || 0),
            is_evolved: Boolean(activePet.is_evolved),
            is_hon_nguyen: Boolean(activePet.is_hon_nguyen || activePet.hon_nguyen_at),
            discontent: Number(activePet.discontent || 0),
            wallet_lt: Number(activePet.wallet_lt || 0),
            grace_free_lt: Number(activePet.grace_free_lt || 0),
            affection_points: Number(activePet.affection_points || 0),
            affection_tier: Number(activePet.affection_tier || 0),
            status: activePet.status || 'ready',
          }
        : null,
      loadouts: [...loadoutRows].sort((a, b) => Number(a.slot_index || 0) - Number(b.slot_index || 0)),
      inventory_summary: inventorySummary,
    },
    alerts,
    farm,
    alchemy,
    explorer,
    quanli,
    codex,
    tower_advisor,
  };
}
