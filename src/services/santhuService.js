/**
 * src/services/santhuService.js
 * SuMi Ver 3.1 — `/santhu` Active 24/7 Pet PvE Service
 *
 * Part 1 (Task 2):
 *  - Hub view (`getSanthuHub`) — embed-first (<1.2s, R2 CDN thumbnails, zero Canvas lag)
 *  - Zone & Tier Hunt loop (`runSanthuHunt`) — 10 Elemental Zones x 3 Tiers (`100/130/150 LT`),
 *    4h Địa Mạch rotation (`+25% Ma Hồn Tinh`), 220 Thuần Linh Thú pools, Soft-Decay (`0%` external Role `%LT`)
 *  - Đồ Giám Ma Thú (`getSanthuCodex`) — `+1%..+15%` PvE efficiency + Titles, strictly `0%` PvP
 */

import { supabase as _supabase } from '../config/supabase.js';
import { withGlobalUserLock } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic } from '../utils/atomicLedger.js';
import { sanitizeUserId } from './profileService.js';
import { em, uiEm, elementEmoji, petEmoji } from '../config/emojiHelper.js';
import { PET_BY_TYPE, publicAssetUrl } from '../data/catalog.js';
import { RUNTIME_CONFIG_SCHEMA, getRuntimeConfig } from './runtimeConfigService.js';
import {
  ELEMENTS_10,
  normalizeElement10,
  getElementalAdvantage,
  getElementalMultiplier,
} from './battleEngine/elementalMatrix.js';
import {
  getVnDateKey,
  getVnWeekKey,
  computeDecayMultiplier,
  applySoftDecayLt,
  consumeActivePveFightAtomic,
  getActivePveDailyCount,
} from './activePveDecayService.js';
import {
  SANTHU_MODE_KEY,
  SANTHU_ZONES,
  SANTHU_ZONE_LIST,
  SANTHU_TIERS,
  SANTHU_ALPHA_BOSSES,
  SANTHU_ALPHA_ACTION_LIST,
  SANTHU_ALPHA_CONFIG,
  SANTHU_PURE_PET_POOL,
  SANTHU_VEIN_MHT_BONUS_PCT,
  getActiveVeinZone,
  getVeinWindowInfo,
  resolveSanthuZoneKey,
  computeSanthuCodexBonus,
} from '../data/santhuCatalog.js';

let supabase = _supabase;
let mockExplicitlySet = false;

export function __setSupabaseMockForSanthu(mockClient) {
  if (mockClient === undefined) {
    supabase = _supabase;
    mockExplicitlySet = false;
  } else {
    supabase = mockClient;
    mockExplicitlySet = true;
  }
}

export function __resetSanthuTestStore() {
  supabase = _supabase;
  mockExplicitlySet = false;
}

function getDb(opts = {}) {
  if (mockExplicitlySet) {
    if (opts?.supabase && opts.supabase !== _supabase) return opts.supabase;
    return supabase;
  }
  if (opts && opts.supabase !== undefined) return opts.supabase;
  return supabase;
}

function resolveRng(opts = {}) {
  return typeof opts?.rng === 'function' ? opts.rng : Math.random;
}

function resolveNowMs(opts = {}) {
  if (opts?.nowMs instanceof Date) {
    const t = opts.nowMs.getTime();
    return Number.isFinite(t) ? t : Date.now();
  }
  if (opts?.nowMs !== undefined && opts?.nowMs !== null) {
    const n = Number(opts.nowMs);
    if (Number.isFinite(n)) return n;
  }
  return Date.now();
}

function readRuntimeSanthuCfg() {
  if (!RUNTIME_CONFIG_SCHEMA || !RUNTIME_CONFIG_SCHEMA.santhu) return null;
  try {
    return getRuntimeConfig('santhu');
  } catch {
    return null;
  }
}

function resolveTierBaseLt(tierNum, runtimeCfg) {
  const def = SANTHU_TIERS[tierNum] || SANTHU_TIERS[1];
  if (!runtimeCfg) return def.baseLt;
  if (tierNum === 1 && Number.isFinite(Number(runtimeCfg.tier1Lt))) return Number(runtimeCfg.tier1Lt);
  if (tierNum === 2 && Number.isFinite(Number(runtimeCfg.tier2Lt))) return Number(runtimeCfg.tier2Lt);
  if (tierNum === 3 && Number.isFinite(Number(runtimeCfg.tier3Lt))) return Number(runtimeCfg.tier3Lt);
  return def.baseLt;
}

function resolveVeinBonusPct(runtimeCfg) {
  if (runtimeCfg && Number.isFinite(Number(runtimeCfg.veinBonusPct))) {
    return Math.max(0, Number(runtimeCfg.veinBonusPct));
  }
  return SANTHU_VEIN_MHT_BONUS_PCT;
}

function santhuEm(key, fallback = '*') {
  return em(key, fallback);
}

function formatDurationShortVi(ms) {
  const safeMs = Math.max(0, Math.floor(Number(ms) || 0));
  const totalSec = Math.floor(safeMs / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}g ${String(m).padStart(2, '0')}p`;
  if (m > 0) return `${m}p ${String(s).padStart(2, '0')}s`;
  return `${Math.max(1, s)}s`;
}

function parseJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseJsonObject(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return { ...raw };
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function buildDefaultSanthuState(userId, nowMs, rng = Math.random) {
  const todayKey = getVnDateKey(nowMs);
  const weekKey = getVnWeekKey(nowMs);
  const activeVein = getActiveVeinZone(nowMs);
  const span = SANTHU_ALPHA_CONFIG.normalMaxHunts - SANTHU_ALPHA_CONFIG.normalMinHunts + 1;
  const threshold = SANTHU_ALPHA_CONFIG.normalMinHunts + Math.floor(Math.min(0.999999, Math.max(0, Number(rng()) || 0)) * span);
  return {
    user_id: userId,
    ma_hon_tinh: 0,
    selected_zone: activeVein,
    selected_tier: 1,
    hunts_since_alpha: 0,
    next_alpha_threshold: threshold,
    alpha_pending_counter: null,
    alpha_pending_zone: null,
    alpha_pending_tier: null,
    alpha_pending_boss_id: null,
    alpha_issued_at_ms: null,
    macro_strike_count: 0,
    soft_cd_until_ms: 0,
    lure_zone: null,
    lure_charges: 0,
    daily_date: todayKey,
    bond_pts_today: 0,
    bounties_today: 0,
    active_bounty: null,
    furnace_week_key: weekKey,
    furnace_weekly_counts: {},
    unlocked_titles: [],
    lifetime_hunts: 0,
    lifetime_alpha_wins: 0,
    lifetime_lt: 0,
    lifetime_mht: 0,
    updated_at: new Date(nowMs).toISOString(),
  };
}

function normalizeSanthuState(row, userId, nowMs, rng = Math.random) {
  const todayKey = getVnDateKey(nowMs);
  const weekKey = getVnWeekKey(nowMs);
  if (!row || typeof row !== 'object') {
    return buildDefaultSanthuState(userId, nowMs, rng);
  }
  const sameDay = String(row.daily_date || '') === todayKey;
  const sameWeek = String(row.furnace_week_key || '') === weekKey;
  const zoneKey = SANTHU_ZONES[row.selected_zone] ? row.selected_zone : getActiveVeinZone(nowMs);
  const tierNum = [1, 2, 3].includes(Number(row.selected_tier)) ? Number(row.selected_tier) : 1;

  return {
    user_id: userId,
    ma_hon_tinh: Math.max(0, Math.floor(Number(row.ma_hon_tinh || 0))),
    selected_zone: zoneKey,
    selected_tier: tierNum,
    hunts_since_alpha: Math.max(0, Math.floor(Number(row.hunts_since_alpha || 0))),
    next_alpha_threshold: Math.max(1, Math.floor(Number(row.next_alpha_threshold || SANTHU_ALPHA_CONFIG.normalMinHunts))),
    alpha_pending_counter: row.alpha_pending_counter ? String(row.alpha_pending_counter) : null,
    alpha_pending_zone: row.alpha_pending_zone && SANTHU_ZONES[row.alpha_pending_zone] ? row.alpha_pending_zone : null,
    alpha_pending_tier: row.alpha_pending_tier ? Number(row.alpha_pending_tier) : null,
    alpha_pending_boss_id: row.alpha_pending_boss_id ? String(row.alpha_pending_boss_id) : null,
    alpha_issued_at_ms: row.alpha_issued_at_ms !== null && row.alpha_issued_at_ms !== undefined
      ? Number(row.alpha_issued_at_ms)
      : null,
    macro_strike_count: Math.max(0, Math.floor(Number(row.macro_strike_count || 0))),
    soft_cd_until_ms: Math.max(0, Math.floor(Number(row.soft_cd_until_ms || 0))),
    lure_zone: row.lure_zone && SANTHU_ZONES[row.lure_zone] ? row.lure_zone : null,
    lure_charges: Math.max(0, Math.floor(Number(row.lure_charges || 0))),
    daily_date: todayKey,
    bond_pts_today: sameDay ? Math.max(0, Math.floor(Number(row.bond_pts_today || 0))) : 0,
    bounties_today: sameDay ? Math.max(0, Math.floor(Number(row.bounties_today || 0))) : 0,
    active_bounty: row.active_bounty && typeof row.active_bounty === 'object' ? { ...row.active_bounty } : null,
    furnace_week_key: weekKey,
    furnace_weekly_counts: sameWeek ? parseJsonObject(row.furnace_weekly_counts) : {},
    unlocked_titles: parseJsonArray(row.unlocked_titles),
    lifetime_hunts: Math.max(0, Math.floor(Number(row.lifetime_hunts || 0))),
    lifetime_alpha_wins: Math.max(0, Math.floor(Number(row.lifetime_alpha_wins || 0))),
    lifetime_lt: Math.max(0, Math.floor(Number(row.lifetime_lt || 0))),
    lifetime_mht: Math.max(0, Math.floor(Number(row.lifetime_mht || 0))),
    updated_at: row.updated_at || new Date(nowMs).toISOString(),
  };
}

function buildSanthuResponse({
  success = true,
  status = 200,
  error = null,
  title,
  description,
  color = '#6366f1',
  footer = 'SuMi Family • Ver 3.1 Săn Thú 24/7',
  thumbnailUrl = null,
  components = [],
  componentsMeta = {},
  extra = {},
}) {
  const cleanTitle = String(title || '').trim();
  const cleanDesc = String(description || '').trim();
  const embed = {
    title: cleanTitle,
    description: cleanDesc,
    color,
    ...(thumbnailUrl ? { thumbnail: { url: thumbnailUrl } } : {}),
    ...(footer ? { footer: { text: footer } } : {}),
  };
  return {
    ok: Boolean(success),
    success: Boolean(success),
    status,
    ...(error ? { error } : {}),
    title: cleanTitle,
    description: cleanDesc,
    message: cleanDesc,
    color,
    footer,
    embed,
    embeds: [embed],
    components,
    components_meta: componentsMeta,
    external_role_lt_bonus_pct: 0,
    ...extra,
  };
}

async function fetchUserAndActivePetForSanthu(db, userId) {
  const { data: user, error: uErr } = await db
    .from('users')
    .select('user_id, username, linh_thach, level, signature_tickets')
    .eq('user_id', userId)
    .maybeSingle();

  if (uErr || !user) return { user: null, pet: null, error: uErr || null };

  const { data: pets } = await db
    .from('user_pets')
    .select('*')
    .eq('user_id', userId);

  const list = Array.isArray(pets) ? pets : [];
  const activePet = list.find((p) => p && p.is_active) || list[0] || null;
  return { user, pet: activePet, error: null };
}

async function loadSanthuState(db, userId, nowMs, rng = Math.random) {
  const { data } = await db
    .from('santhu_user_state')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  return normalizeSanthuState(data, userId, nowMs, rng);
}

async function saveSanthuState(db, state, nowMs) {
  const payload = {
    ...state,
    updated_at: new Date(nowMs).toISOString(),
  };
  const { error } = await db
    .from('santhu_user_state')
    .upsert(payload, { onConflict: 'user_id' });
  if (error) {
    throw new Error(error.message || 'SANTHU_STATE_SAVE_FAILED');
  }
  return payload;
}

async function loadCodexRows(db, userId) {
  const { data } = await db
    .from('santhu_codex_progress')
    .select('*')
    .eq('user_id', userId);
  return Array.isArray(data) ? data : [];
}

function summarizeCodexRows(rows = []) {
  const byZone = new Map();
  for (const r of rows) {
    if (r && r.zone_key && SANTHU_ZONES[r.zone_key]) {
      byZone.set(r.zone_key, {
        zone_key: r.zone_key,
        kills: Math.max(0, Math.floor(Number(r.kills || 0))),
        alpha_kills: Math.max(0, Math.floor(Number(r.alpha_kills || 0))),
        codex_points: Math.max(0, Math.floor(Number(r.codex_points || 0))),
        discovered_species: parseJsonArray(r.discovered_species),
      });
    }
  }
  let totalKills = 0;
  let totalAlphaKills = 0;
  let totalCodexPoints = 0;
  const discoveredAll = new Set();

  const zones = ELEMENTS_10.map((el) => {
    const entry = byZone.get(el) || {
      zone_key: el,
      kills: 0,
      alpha_kills: 0,
      codex_points: 0,
      discovered_species: [],
    };
    totalKills += entry.kills;
    totalAlphaKills += entry.alpha_kills;
    totalCodexPoints += entry.codex_points;
    for (const sp of entry.discovered_species) discoveredAll.add(sp);
    return {
      ...entry,
      zoneName: SANTHU_ZONES[el].name,
      elementLabel: SANTHU_ZONES[el].elementLabel,
      poolSize: SANTHU_ZONES[el].mobCount,
    };
  });

  const bonus = computeSanthuCodexBonus(totalCodexPoints);
  return {
    zones,
    byZone,
    totalKills,
    totalAlphaKills,
    totalCodexPoints,
    discoveredSpeciesCount: discoveredAll.size,
    totalPureSpecies: SANTHU_PURE_PET_POOL.length,
    ...bonus,
  };
}

function resolvePetElementLabel(pet) {
  if (!pet) return 'Kim';
  const meta = PET_BY_TYPE[pet.pet_type];
  return pet.element || meta?.element || 'Kim';
}

function describeElementMatchup(petElem, zoneElem) {
  const adv = getElementalAdvantage(petElem, zoneElem);
  const mult = getElementalMultiplier(petElem, zoneElem);
  if (mult >= 1.2) {
    return { mult, label: `Khắc chế thuận (${mult.toFixed(2)}x ST)`, favorable: true, adv };
  }
  if (mult < 1.0) {
    return { mult, label: `Bị khắc nhẹ (${mult.toFixed(2)}x ST)`, favorable: false, adv };
  }
  return { mult, label: `Cân bằng (${mult.toFixed(2)}x ST)`, favorable: false, adv };
}

function pickMobFromZone(zone, rng = Math.random) {
  const pool = zone?.purePetPool?.length ? zone.purePetPool : SANTHU_PURE_PET_POOL;
  const r = Math.min(0.999999, Math.max(0, Number(rng()) || 0));
  return pool[Math.floor(r * pool.length)] || pool[0];
}

function buildHubComponentsMeta(state, veinInfo, fightsToday, nextDecay) {
  return {
    selected_zone: state.selected_zone,
    selected_tier: state.selected_tier,
    active_vein_zone: veinInfo.zoneKey,
    alpha_pending: Boolean(state.alpha_pending_counter),
    alpha_actions: SANTHU_ALPHA_ACTION_LIST.map((a) => ({ id: a.id, label: a.label })),
    fights_today: fightsToday,
    next_decay_tier: nextDecay.tier,
    next_decay_pct: Math.round(nextDecay.mult * 100),
    lure_charges: state.lure_charges,
    has_active_bounty: Boolean(state.active_bounty),
  };
}

/**
 * GET Hub payload for `/santhu`.
 * Embed-first (<1.2s, R2 thumbnail URL, zero Canvas generation).
 */
export async function getSanthuHub(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return buildSanthuResponse({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_warn', '[!]')} THIẾU ĐỊNH DANH TU SĨ`,
      description: '• Không xác định được `userId` hợp lệ để mở Bảng Săn Thú.',
      color: '#ef4444',
    });
  }

  const db = getDb(opts);
  if (!db) {
    return buildSanthuResponse({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn', '[!]')} HỆ THỐNG ĐANG ĐỒNG BỘ`,
      description: '• Cơ sở dữ liệu tạm thời chưa sẵn sàng, vui lòng thử lại sau ít giây.',
      color: '#ef4444',
    });
  }

  const nowMs = resolveNowMs(opts);
  const rng = resolveRng(opts);
  const runtimeCfg = readRuntimeSanthuCfg();

  const { user, pet } = await fetchUserAndActivePetForSanthu(db, cleanId);
  if (!user) {
    return buildSanthuResponse({
      success: false,
      status: 404,
      error: 'USER_NOT_FOUND',
      title: `${uiEm('ui_warn', '[!]')} CHƯA KHỞI TẠO HỒ SƠ TU TIÊN`,
      description: '• Đạo hữu vui lòng mở `/profile` hoặc nhận Linh Thú khởi đầu trước khi vào `/santhu`.',
      color: '#f59e0b',
    });
  }

  const [state, codexRows, fightsToday] = await Promise.all([
    loadSanthuState(db, cleanId, nowMs, rng),
    loadCodexRows(db, cleanId),
    getActivePveDailyCount(cleanId, SANTHU_MODE_KEY, { nowMs, supabase: db }),
  ]);

  const veinInfo = getVeinWindowInfo(nowMs);
  const veinBonusPct = resolveVeinBonusPct(runtimeCfg);
  const codex = summarizeCodexRows(codexRows);
  const nextDecay = computeDecayMultiplier(fightsToday + 1, runtimeCfg);
  const selectedZone = SANTHU_ZONES[state.selected_zone] || veinInfo.zone;
  const selectedTier = SANTHU_TIERS[state.selected_tier] || SANTHU_TIERS[1];
  const petElemLabel = resolvePetElementLabel(pet);
  const matchup = describeElementMatchup(petElemLabel, selectedZone.elementLabel);

  const lines = [
    `• **Địa Mạch 4 Giờ (+${veinBonusPct}% Ma Hồn Tinh):** ${elementEmoji(veinInfo.zone.elementLabel, '*')} **${veinInfo.zone.name}** *(đổi sau ${formatDurationShortVi(veinInfo.remainingMs)})*`,
    `• **Khu Vực Đang Chọn:** ${elementEmoji(selectedZone.elementLabel, '*')} **${selectedZone.name}** • **${selectedTier.name}**`,
    `\u00A0\u00A0↳ Tương khắc Pet chính (${pet ? `${petEmoji(pet.pet_type, '*')} ${pet.pet_name}` : 'Chưa chọn Pet'} • Hệ ${petElemLabel}): **${matchup.label}**`,
    `• **Soft-Decay Hôm Nay:** Trận #${fightsToday + 1} -> **${Math.round(nextDecay.mult * 100)}% LT** *(Tầng ${nextDecay.tier} • 0% Role %LT • sàn 15% vĩnh viễn)*`,
    `• **Kho Ma Hồn Tinh:** ${santhuEm('ma_hon_tinh', '*')} **${state.ma_hon_tinh.toLocaleString('en-US')} MHT** • Linh Thạch: **${Number(user.linh_thach || 0).toLocaleString('en-US')} LT**`,
    `• **Đồ Giám Ma Thú:** Cấp **${codex.level}/${codex.maxLevel}** (+**${codex.pveEfficiencyBonusPct}%** hiệu suất PvE • **0%** PvP • ${codex.discoveredSpeciesCount}/${codex.totalPureSpecies} loài)`,
  ];

  if (state.lure_charges > 0) {
    const lureZoneName = state.lure_zone && SANTHU_ZONES[state.lure_zone] ? SANTHU_ZONES[state.lure_zone].name : selectedZone.name;
    lines.push(`• **Hương Dụ Đang Cháy:** ${santhuEm('santhu_lure', '*')} Còn **${state.lure_charges}** trận tại **${lureZoneName}** *(Alpha 6–8 trận • trần Bond +40/ngày)*`);
  }
  if (state.alpha_pending_counter) {
    const boss = SANTHU_ALPHA_BOSSES[state.alpha_pending_boss_id] || selectedZone.alphaBoss;
    lines.push(`• **Cảnh Báo Alpha Đột Kích:** ${santhuEm('santhu_omen', '[!]')} **${boss.name}** đang chặn đường! Hãy chọn đúng chiêu phản xạ trước khi săn tiếp.`);
  }

  return buildSanthuResponse({
    success: true,
    status: 200,
    title: `${santhuEm('ma_hon_tinh', '*')} BẢNG SĂN THÚ 24/7 — ${selectedZone.name.toUpperCase()}`,
    description: lines.join('\n'),
    color: selectedZone.color,
    thumbnailUrl: selectedZone.thumbnailUrl,
    componentsMeta: buildHubComponentsMeta(state, veinInfo, fightsToday, nextDecay),
    extra: {
      hub: {
        userId: cleanId,
        activeVeinZone: veinInfo.zoneKey,
        veinRemainingMs: veinInfo.remainingMs,
        veinBonusPct,
        selectedZone: selectedZone.key,
        selectedTier: selectedTier.tier,
        fightsToday,
        nextDecay,
        maHonTinh: state.ma_hon_tinh,
        linhThach: Number(user.linh_thach || 0),
        lureZone: state.lure_zone,
        lureCharges: state.lure_charges,
        bountiesToday: state.bounties_today,
        activeBounty: state.active_bounty,
        alphaPending: Boolean(state.alpha_pending_counter),
        elementMatchup: matchup,
        codex: {
          level: codex.level,
          totalCodexPoints: codex.totalCodexPoints,
          pveEfficiencyBonusPct: codex.pveEfficiencyBonusPct,
          pvpBonusPct: 0,
          discoveredSpeciesCount: codex.discoveredSpeciesCount,
        },
        zones: SANTHU_ZONE_LIST.map((z) => ({
          key: z.key,
          name: z.name,
          element: z.elementLabel,
          isActiveVein: z.key === veinInfo.zoneKey,
          mobCount: z.mobCount,
        })),
      },
    },
  });
}

/**
 * Executes a single `/santhu` hunt inside one of the 10 Elemental Zones x 3 Tiers.
 * Enforces Soft-Decay (atomic CAS counter), 0% external Role %LT, 4h Địa Mạch +25% MHT,
 * and increments Đồ Giám Ma Thú progress.
 */
export async function runSanthuHunt(userId, params = {}, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return buildSanthuResponse({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_warn', '[!]')} THIẾU ĐỊNH DANH TU SĨ`,
      description: '• Không xác định được `userId` hợp lệ để đi Săn Thú.',
      color: '#ef4444',
    });
  }

  const db = getDb(opts);
  if (!db) {
    return buildSanthuResponse({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn', '[!]')} HỆ THỐNG ĐANG ĐỒNG BỘ`,
      description: '• Cơ sở dữ liệu tạm thời chưa sẵn sàng.',
      color: '#ef4444',
    });
  }

  return withGlobalUserLock(cleanId, async () => {
    const nowMs = resolveNowMs(opts);
    const rng = resolveRng(opts);
    const runtimeCfg = readRuntimeSanthuCfg();

    const { user, pet } = await fetchUserAndActivePetForSanthu(db, cleanId);
    if (!user) {
      return buildSanthuResponse({
        success: false,
        status: 404,
        error: 'USER_NOT_FOUND',
        title: `${uiEm('ui_warn', '[!]')} CHƯA KHỞI TẠO HỒ SƠ TU TIÊN`,
        description: '• Đạo hữu chưa có hồ sơ tu tiên.',
        color: '#f59e0b',
      });
    }
    if (!pet) {
      return buildSanthuResponse({
        success: false,
        status: 400,
        error: 'NO_ACTIVE_PET',
        title: `${uiEm('ui_warn', '[!]')} CHƯA CÓ LINH THÚ XUẤT TRẬN`,
        description: '• Đạo hữu cần sở hữu và kích hoạt ít nhất 1 Linh Thú trước khi vào `/santhu`.',
        color: '#f59e0b',
      });
    }
    if (String(pet.status || '').toLowerCase() === 'injured') {
      return buildSanthuResponse({
        success: false,
        status: 400,
        error: 'PET_INJURED',
        title: `${uiEm('ui_warn', '[!]')} LINH THÚ ĐANG TRỌNG THƯƠNG`,
        description: '• Linh Thú chính đang trọng thương, hãy hồi phục hoặc đổi Linh Thú khác để tiếp tục săn.',
        color: '#f59e0b',
      });
    }

    const state = await loadSanthuState(db, cleanId, nowMs, rng);

    // Block hunt if an Alpha Ambush is pending resolution
    if (state.alpha_pending_counter) {
      const boss = SANTHU_ALPHA_BOSSES[state.alpha_pending_boss_id] || SANTHU_ZONES[state.selected_zone].alphaBoss;
      return buildSanthuResponse({
        success: false,
        status: 409,
        error: 'ALPHA_PENDING',
        title: `${santhuEm('santhu_omen', '[!]')} ALPHA MA VƯƠNG ĐANG CHẶN ĐƯỜNG`,
        description: `• **${boss.name}** đang đột kích! Hãy phản ứng bằng **Phá Chiêu / Phản Kích / Né Tránh** trước khi tiếp tục đi săn.`,
        color: '#dc2626',
        thumbnailUrl: boss.thumbnailUrl,
        componentsMeta: {
          alpha_pending: true,
          alpha_boss_id: boss.id,
          alpha_actions: SANTHU_ALPHA_ACTION_LIST.map((a) => ({ id: a.id, label: a.label })),
        },
      });
    }

    // Check anti-macro soft cooldown (NEVER bans/freezes account)
    if (state.soft_cd_until_ms > nowMs) {
      const waitSec = Math.max(1, Math.ceil((state.soft_cd_until_ms - nowMs) / 1000));
      return buildSanthuResponse({
        success: false,
        status: 429,
        error: 'SOFT_COOLDOWN_ACTIVE',
        title: `${uiEm('ui_clock_timer', '[CD]')} ĐANG HỒI KHÍ NHẸ`,
        description: `• Hệ thống phát hiện thao tác bất thường — vui lòng nghỉ **${waitSec}s** rồi tiếp tục săn bình thường.`,
        color: '#f59e0b',
        extra: { retryAfterMs: state.soft_cd_until_ms - nowMs, retryAfterSec: waitSec },
      });
    }

    // Resolve zone & tier
    let zoneKey = state.selected_zone;
    if (params?.zoneKey !== undefined && params?.zoneKey !== null && String(params.zoneKey).trim() !== '') {
      const parsedZone = resolveSanthuZoneKey(params.zoneKey);
      if (!parsedZone) {
        return buildSanthuResponse({
          success: false,
          status: 400,
          error: 'INVALID_ZONE',
          title: `${uiEm('ui_warn', '[!]')} KHU VỰC KHÔNG HỢP LỆ`,
          description: `• Vui lòng chọn 1 trong 10 khu vực nguyên tố: ${ELEMENTS_10.join(', ')}.`,
          color: '#ef4444',
        });
      }
      zoneKey = parsedZone;
    }

    let tierNum = state.selected_tier || 1;
    if (params?.tier !== undefined && params?.tier !== null && String(params.tier).trim() !== '') {
      const parsedTier = Number(params.tier);
      if (![1, 2, 3].includes(parsedTier)) {
        return buildSanthuResponse({
          success: false,
          status: 400,
          error: 'INVALID_TIER',
          title: `${uiEm('ui_warn', '[!]')} TẦNG SĂN KHÔNG HỢP LỆ`,
          description: '• Tầng săn chỉ nhận giá trị `1`, `2`, hoặc `3`.',
          color: '#ef4444',
        });
      }
      tierNum = parsedTier;
    }

    const zone = SANTHU_ZONES[zoneKey];
    const tierDef = SANTHU_TIERS[tierNum];
    const veinInfo = getVeinWindowInfo(nowMs);
    const isActiveVein = veinInfo.zoneKey === zone.key;
    const veinBonusPct = resolveVeinBonusPct(runtimeCfg);

    // Atomic Soft-Decay counter increment (Review Focus #1 safe!)
    const decay = await consumeActivePveFightAtomic(cleanId, SANTHU_MODE_KEY, {
      nowMs,
      supabase: db,
      cfg: runtimeCfg,
    });

    // Load current Đồ Giám bonus before hunt
    const codexRows = await loadCodexRows(db, cleanId);
    const codexBefore = summarizeCodexRows(codexRows);

    // Pick wild Thuần Linh Thú from this zone's pool
    const enemyMob = pickMobFromZone(zone, rng);
    const petElemLabel = resolvePetElementLabel(pet);
    const matchup = describeElementMatchup(petElemLabel, zone.elementLabel);

    // Payout calculation: exact 100/130/150 LT x Soft-Decay (0% external Role %LT!)
    const baseLt = resolveTierBaseLt(tierNum, runtimeCfg);
    const ltEarned = applySoftDecayLt(baseLt, decay.fightIndex, {
      externalRoleLtPct: opts.externalRoleLtPct || 0,
      cfg: runtimeCfg,
    });

    // Ma Hồn Tinh calculation: baseMht x (+25% if active 4h Địa Mạch) x (1 + Đồ Giám PvE % / 100)
    const baseMht = tierDef.baseMht;
    const veinMult = isActiveVein ? (1 + veinBonusPct / 100) : 1;
    const codexMult = 1 + (codexBefore.pveEfficiencyBonusPct / 100);
    const mhtEarned = Math.max(1, Math.round(baseMht * veinMult * codexMult));

    // Settle LT atomically
    const ltRes = await adjustUserLinhThachAtomic(cleanId, ltEarned, { client: db });
    if (!ltRes.ok) {
      return buildSanthuResponse({
        success: false,
        status: 500,
        error: ltRes.error || 'LT_SETTLEMENT_FAILED',
        title: `${uiEm('ui_warn', '[!]')} CHƯA THỂ QUYẾT TOÁN LINH THẠCH`,
        description: '• Giao dịch cộng Linh Thạch tạm thời gián đoạn, vui lòng thử lại.',
        color: '#ef4444',
      });
    }

    // Update Đồ Giám progress for this zone
    const prevZoneCodex = codexBefore.byZone.get(zone.key) || {
      zone_key: zone.key,
      kills: 0,
      alpha_kills: 0,
      codex_points: 0,
      discovered_species: [],
    };
    const nextDiscovered = prevZoneCodex.discovered_species.includes(enemyMob.pet_type)
      ? prevZoneCodex.discovered_species
      : [...prevZoneCodex.discovered_species, enemyMob.pet_type];
    const nextZoneCodex = {
      user_id: cleanId,
      zone_key: zone.key,
      kills: prevZoneCodex.kills + 1,
      alpha_kills: prevZoneCodex.alpha_kills,
      codex_points: prevZoneCodex.codex_points + tierDef.codexPoints,
      discovered_species: nextDiscovered,
      updated_at: new Date(nowMs).toISOString(),
    };
    await db
      .from('santhu_codex_progress')
      .upsert(nextZoneCodex, { onConflict: 'user_id,zone_key' });

    const newTotalCodexPoints = codexBefore.totalCodexPoints + tierDef.codexPoints;
    const codexAfter = computeSanthuCodexBonus(newTotalCodexPoints);

    // Update santhu_user_state
    const nextState = {
      ...state,
      selected_zone: zone.key,
      selected_tier: tierNum,
      ma_hon_tinh: state.ma_hon_tinh + mhtEarned,
      hunts_since_alpha: state.hunts_since_alpha + 1,
      unlocked_titles: codexAfter.unlockedTitles,
      lifetime_hunts: state.lifetime_hunts + 1,
      lifetime_lt: state.lifetime_lt + ltEarned,
      lifetime_mht: state.lifetime_mht + mhtEarned,
    };
    await saveSanthuState(db, nextState, nowMs);

    const enemyThumb = publicAssetUrl(enemyMob.image_file);
    const descLines = [
      `• **Khu Vực:** ${elementEmoji(zone.elementLabel, '*')} **${zone.name}** • **${tierDef.name}**${isActiveVein ? ` *(Địa Mạch +${veinBonusPct}% MHT!)*` : ''}`,
      `• **Mục Tiêu Hạ Gục:** ${petEmoji(enemyMob.pet_type, '*')} **${enemyMob.pet_name}** *(Hệ ${enemyMob.element})*`,
      `\u00A0\u00A0↳ Tương khắc: **${matchup.label}** • Hiệu suất Đồ Giám PvE: **+${codexBefore.pveEfficiencyBonusPct}%** *(0% PvP)*`,
      `• **Chiến Lợi Phẩm (Trận #${decay.fightIndex} • Tầng Decay ${decay.tier} — ${Math.round(decay.mult * 100)}%):**`,
      `\u00A0\u00A0↳ Linh Thạch: **+${ltEarned.toLocaleString('en-US')} LT** *(0% Role %LT • Tổng ví: ${Number(ltRes.newBalance ?? 0).toLocaleString('en-US')} LT)*`,
      `\u00A0\u00A0↳ Ma Hồn Tinh: ${santhuEm('ma_hon_tinh', '*')} **+${mhtEarned} MHT** *(Tổng kho: ${nextState.ma_hon_tinh.toLocaleString('en-US')} MHT)*`,
      `\u00A0\u00A0↳ Đồ Giám Ma Thú: **+${tierDef.codexPoints} điểm** *(Cấp ${codexAfter.level}/${codexAfter.maxLevel} • +${codexAfter.pveEfficiencyBonusPct}% PvE)*`,
    ];

    return buildSanthuResponse({
      success: true,
      status: 200,
      title: `${elementEmoji(zone.elementLabel, '*')} SĂN THÚ THÀNH CÔNG — ${enemyMob.pet_name.toUpperCase()}`,
      description: descLines.join('\n'),
      color: zone.color,
      thumbnailUrl: enemyThumb,
      componentsMeta: buildHubComponentsMeta(nextState, veinInfo, decay.fightIndex, computeDecayMultiplier(decay.fightIndex + 1, runtimeCfg)),
      extra: {
        enemy: enemyMob,
        zone: { key: zone.key, name: zone.name, element: zone.elementLabel },
        tier: tierNum,
        matchup,
        rewards: {
          fightIndex: decay.fightIndex,
          decayTier: decay.tier,
          decayMult: decay.mult,
          dateKey: decay.dateKey,
          baseLt,
          ltEarned,
          newLtBalance: ltRes.newBalance,
          baseMht,
          isActiveVein,
          veinBonusPct: isActiveVein ? veinBonusPct : 0,
          codexPveBonusPct: codexBefore.pveEfficiencyBonusPct,
          pvpBonusPct: 0,
          mhtEarned,
          totalMht: nextState.ma_hon_tinh,
          codexPointsGained: tierDef.codexPoints,
          totalCodexPoints: newTotalCodexPoints,
          codexLevel: codexAfter.level,
        },
      },
    });
  });
}

/**
 * GET Đồ Giám Ma Thú (`V3.1-A A2`) progress across all 10 elemental zones.
 * Strictly PvE-only efficiency (+1%..+15%) + milestone Titles (`0%` PvP).
 */
export async function getSanthuCodex(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return buildSanthuResponse({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_warn', '[!]')} THIẾU ĐỊNH DANH TU SĨ`,
      description: '• Không xác định được `userId` hợp lệ để xem Đồ Giám Ma Thú.',
      color: '#ef4444',
    });
  }

  const db = getDb(opts);
  if (!db) {
    return buildSanthuResponse({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn', '[!]')} HỆ THỐNG ĐANG ĐỒNG BỘ`,
      description: '• Cơ sở dữ liệu tạm thời chưa sẵn sàng.',
      color: '#ef4444',
    });
  }

  const rows = await loadCodexRows(db, cleanId);
  const codex = summarizeCodexRows(rows);

  const lines = [
    `• **Tổng Tiến Độ Đồ Giám:** Cấp **${codex.level}/${codex.maxLevel}** (${codex.totalCodexPoints.toLocaleString('en-US')} điểm • ${codex.progressPct}%)`,
    `\u00A0\u00A0↳ Hiệu suất PvE Săn Thú: **+${codex.pveEfficiencyBonusPct}%** *(Trần +15% • PvP: **0%**)*`,
    `\u00A0\u00A0↳ Loài Thuần Linh Thú đã ghi nhận: **${codex.discoveredSpeciesCount}/${codex.totalPureSpecies}** • Tổng hạ gục: **${codex.totalKills}** *(Alpha: ${codex.totalAlphaKills})*`,
    `• **Danh Hiệu Mở Khóa:** ${codex.unlockedTitles.length > 0 ? codex.unlockedTitles.map((t) => `\`${t}\``).join(' • ') : '*Chưa mở khóa (đạt Cấp 3)*'}`,
    `• **Chi Tiết 10 Khu Nguyên Tố:**`,
    ...codex.zones.map(
      (z) => `\u00A0\u00A0↳ ${elementEmoji(z.elementLabel, '*')} **${z.zoneName}:** ${z.kills} diệt • ${z.discovered_species.length}/${z.poolSize} loài • ${z.codex_points}đ`,
    ),
  ];

  return buildSanthuResponse({
    success: true,
    status: 200,
    title: `${santhuEm('ma_hon_tinh', '*')} ĐỒ GIÁM MA THÚ — V3.1-A`,
    description: lines.join('\n'),
    color: '#8b5cf6',
    thumbnailUrl: SANTHU_ZONES[getActiveVeinZone(resolveNowMs(opts))].thumbnailUrl,
    componentsMeta: {
      codex_level: codex.level,
      pve_bonus_pct: codex.pveEfficiencyBonusPct,
      pvp_bonus_pct: 0,
    },
    extra: { codex },
  });
}
