/**
 * src/services/dongPhuService.js
 * SuMi Ver 2.6 — Động Phủ Tiên Khí (/dongphu) Voice Cultivation & Trọc Khí Engine:
 * - 8 Động Phủ (4 Tốc Tu 0–8h: 270->140 LT/h; 4 Bế Quan >8h: 130->260 LT/h)
 * - Piecewise 2-phase cross-8h integration, 15m reconnect grace, -20%/h off-voice decay
 * - +37% free resonance cap (+12% peers, +10% element, +10% minigame, +5% Ấu Linh)
 *   + +20% Overdrive (+57% total) + x1.25 Kỳ Ngộ Linh Triều (4h UTC+7 rotation)
 * - Hard /explorer Pet separation (180m solo fallback & 0 overflow discontent on exploring Pet)
 * - Ghost-session safe 2-step Tick -> Reconcile overflow architecture (Shield save 75% vs Phản Phệ 25% burn)
 * - Sovereign Fuyumi (757091869183311872), Server Owner (511187329889861651, kick_voice: false) & Staff Patrol (pos >= 124) exemptions
 * - 6 Linh Dược Động Phủ, Truyền Công Đồng Đạo, Minigame Vent & Phản Phệ -15% Luck hook.
 *
 * Quy chuẩn bắt buộc:
 * - TUYỆT ĐỐI KHÔNG chứa raw Unicode emoji trong mọi chuỗi hiển thị Bot/Embed (không nhúng chamber.channelName vào embed).
 * - Đúng chuẩn Discord Embed Formatting Guardrail: đầu mục cấp 1 dùng `• **...**`, mục con 1 cấp `\u00A0\u00A0↳ ...`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;

import {
  DONG_PHU_CONSTANTS,
  TROC_KHI_CAPACITY_MINUTES_BY_TIER,
  DONG_PHU_CHAMBERS,
  DONG_PHU_BY_ID,
  DONG_PHU_POTIONS,
  DONG_PHU_POTION_BY_ID,
  computeAuLinhCodexBonusPct,
  getActiveLinhTrieuChamber,
} from '../data/v26DongPhuCatalog.js';
import {
  FUYUMI_USER_ID as CATALOG_FUYUMI_USER_ID,
  PET_BY_TYPE,
  ALL_PET_EVOLUTIONS,
  ALL_V20_HON_NGUYEN_BY_PET,
  ALL_CONSUMABLE_BY_ID,
  publicAssetUrl,
} from '../data/catalog.js';
import { resolvePetBudgetTierKey } from '../data/v20ShopCatalog.js';
import { grantInventoryItemCapped } from '../data/v23ResetDropCatalog.js';
import { computeBondTierState } from '../data/v18PetBondCatalog.js';
import { adjustUserLinhThachAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import { sanitizeUserId } from './profileService.js';
import { invalidateInventoryCache } from './inventoryService.js';
import { getActiveWishMultipliers } from './wishTreeService.js';
import { em, uiEm, tierEmoji, elementEmoji, petEmoji, itemEmoji } from '../config/emojiHelper.js';

export const FUYUMI_USER_ID = CATALOG_FUYUMI_USER_ID; // '757091869183311872'
export const SERVER_OWNER_USER_ID = '511187329889861651';

/**
 * Staff roles with pos >= 124 in SuMi Family hierarchy (strictly excluding Tiểu Băng Hồ pos=123 `1467018309059870812`):
 * - 1487172968105640069 `.`
 * - 1468649836856344689 `« Huyễn Chủ »`
 * - 1519354498412314785 `« Tuyết Nguyệt Yêu Hồ »`
 * - 1521913861660344320 `Sêu sêu đẹp`
 * - 1477314328104276170 `« Columbina »`
 * - 1027173664069795921 `« Huyền Thiên Hồ Sứ »`
 * - 1468632899971584234 `« Huyết Nguyệt Yêu Hồ »`
 * - 1264915703438381099 `« Chấp Pháp Linh Hồ »` (live pos=124; alias `1026111000279265322` accepted for backward compatibility)
 */
export const STAFF_PATROL_ROLE_IDS = Object.freeze([
  '1487172968105640069',
  '1468649836856344689',
  '1519354498412314785',
  '1521913861660344320',
  '1477314328104276170',
  '1027173664069795921',
  '1468632899971584234',
  '1264915703438381099',
  '1026111000279265322',
]);

const STAFF_PATROL_ROLE_SET = new Set(STAFF_PATROL_ROLE_IDS);
const VN_UTC_OFFSET_MS = 7 * 3600_000;
const GHOST_VERIFY_INTERVAL_MINUTES = 30;
export const DEFAULT_DONG_PHU_CHANNELS_CONFIG_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../config/dong_phu_channels.json',
);

let testChannelMap = null;
let testChannelConfigPath = null;
let cachedTrackedChannelConfig = {
  filePath: '',
  mtimeMs: -1,
  size: -1,
  map: {},
};
let customAuLinhBonusProvider = null;
const lastVoiceVerifiedMsByUser = new Map();

function markVoiceVerified(uid, nowMs) {
  if (!uid || !Number.isFinite(nowMs)) return;
  lastVoiceVerifiedMsByUser.set(String(uid), Number(nowMs));
}

function clearVoiceVerified(uid) {
  if (!uid) return;
  lastVoiceVerifiedMsByUser.delete(String(uid));
}

function resolveLastVoiceVerifiedMs(uid, profile, fallbackMs) {
  const key = String(uid || '');
  const memMs = lastVoiceVerifiedMsByUser.get(key);
  if (typeof memMs === 'number' && Number.isFinite(memMs)) {
    return memMs;
  }
  const rawJoined = profile?.joined_voice_at || profile?.session_started_at || profile?.last_settled_at;
  const parsed = rawJoined ? Date.parse(rawJoined) : NaN;
  const resolved = Number.isFinite(parsed) ? parsed : fallbackMs;
  if (key && Number.isFinite(resolved)) {
    lastVoiceVerifiedMsByUser.set(key, resolved);
  }
  return resolved;
}

function computeUnverifiedVoiceMinutes(uid, profile, nowMs) {
  const prevMs = profile?.last_settled_at ? Date.parse(profile.last_settled_at) : nowMs;
  const lastVerifiedMs = resolveLastVoiceVerifiedMs(uid, profile, prevMs);
  const unverifiedMin = Number.isFinite(lastVerifiedMs) && nowMs > lastVerifiedMs
    ? (nowMs - lastVerifiedMs) / 60_000
    : 0;
  const alreadyUnverifiedSettledMin = Number.isFinite(prevMs)
    && Number.isFinite(lastVerifiedMs)
    && prevMs > lastVerifiedMs
    ? (prevMs - lastVerifiedMs) / 60_000
    : 0;
  const remainingGraceCapMin = Math.max(0, GHOST_VERIFY_INTERVAL_MINUTES - alreadyUnverifiedSettledMin);
  return {
    lastVerifiedMs,
    unverifiedMin,
    alreadyUnverifiedSettledMin,
    remainingGraceCapMin,
  };
}

export function __resetDongPhuTestStore() {
  lastVoiceVerifiedMsByUser.clear();
  testChannelMap = null;
  testChannelConfigPath = null;
  cachedTrackedChannelConfig = {
    filePath: '',
    mtimeMs: -1,
    size: -1,
    map: {},
  };
  customAuLinhBonusProvider = null;
}

export function __setSupabaseMockForDongPhu(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
  lastVoiceVerifiedMsByUser.clear();
}

export function __setDongPhuChannelMapForTest(channelMap = null) {
  testChannelMap = channelMap && typeof channelMap === 'object' ? { ...channelMap } : null;
}

export function __setDongPhuChannelConfigPathForTest(filePath = null) {
  testChannelConfigPath = filePath ? String(filePath) : null;
  cachedTrackedChannelConfig = {
    filePath: '',
    mtimeMs: -1,
    size: -1,
    map: {},
  };
}

export function registerAuLinhBonusProvider(fn = null) {
  customAuLinhBonusProvider = typeof fn === 'function' ? fn : null;
}

function getDb(opts = {}) {
  return opts && opts.supabase !== undefined ? opts.supabase : supabase;
}

function toNowDate(rawNow) {
  if (rawNow instanceof Date && Number.isFinite(rawNow.getTime())) return rawNow;
  if (typeof rawNow === 'number' || typeof rawNow === 'string') {
    const d = new Date(rawNow);
    if (Number.isFinite(d.getTime())) return d;
  }
  return new Date();
}

function getVnDateKeyLocal(date = new Date()) {
  return new Date(date.getTime() + VN_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

function foldVi(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

const CHANNEL_CONFIG_META_KEYS = new Set([
  'guild_id',
  'category_id',
  'category_name',
  'channel_map',
  'channels',
]);

function extractChannelMapFromConfigObject(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const out = {};
  if (parsed.channel_map && typeof parsed.channel_map === 'object' && !Array.isArray(parsed.channel_map)) {
    for (const [k, v] of Object.entries(parsed.channel_map)) {
      const ks = String(k || '').trim();
      const vs = v === null || v === undefined ? '' : String(v).trim();
      if (ks && vs) out[ks] = vs;
    }
    if (Object.keys(out).length > 0) return out;
  }
  if (Array.isArray(parsed.channels)) {
    for (const item of parsed.channels) {
      const ks = String(item?.chamber_id || '').trim();
      const vs = item?.channel_id === null || item?.channel_id === undefined ? '' : String(item.channel_id).trim();
      if (ks && vs) out[ks] = vs;
    }
    if (Object.keys(out).length > 0) return out;
  }
  for (const [k, v] of Object.entries(parsed)) {
    const ks = String(k || '').trim();
    if (!ks || CHANNEL_CONFIG_META_KEYS.has(ks)) continue;
    if (typeof v !== 'string' && typeof v !== 'number') continue;
    const vs = String(v).trim();
    if (vs) out[ks] = vs;
  }
  return out;
}

function readTrackedDongPhuChannelMapSync() {
  const targetPath = testChannelConfigPath || DEFAULT_DONG_PHU_CHANNELS_CONFIG_PATH;
  try {
    const st = fs.statSync(targetPath);
    if (
      testChannelConfigPath === null
      && cachedTrackedChannelConfig.filePath === targetPath
      && cachedTrackedChannelConfig.mtimeMs === st.mtimeMs
      && cachedTrackedChannelConfig.size === st.size
    ) {
      return cachedTrackedChannelConfig.map;
    }
    const raw = fs.readFileSync(targetPath, 'utf8');
    const parsed = JSON.parse(raw);
    const extracted = extractChannelMapFromConfigObject(parsed);
    cachedTrackedChannelConfig = {
      filePath: targetPath,
      mtimeMs: st.mtimeMs,
      size: st.size,
      map: extracted,
    };
    return extracted;
  } catch {
    return {};
  }
}

function resolveChannelMapSync(overrideMap = null) {
  const merged = {};
  Object.assign(merged, readTrackedDongPhuChannelMapSync());
  if (process.env.DONG_PHU_CHANNELS_JSON) {
    try {
      const parsed = JSON.parse(process.env.DONG_PHU_CHANNELS_JSON);
      Object.assign(merged, extractChannelMapFromConfigObject(parsed));
    } catch {
      // ignore malformed env JSON
    }
  }
  if (testChannelMap) Object.assign(merged, testChannelMap);
  if (overrideMap && typeof overrideMap === 'object') Object.assign(merged, overrideMap);
  return merged;
}

const DISCORD_SNOWFLAKE_RE = /^\d{15,22}$/;

/**
 * Resolves the Discord Voice Channel Snowflake ID for a given chamberId, or null if unconfigured / non-Snowflake.
 */
export function resolveChamberChannelId(chamberId, channelMapOverride = null) {
  const cid = String(chamberId || '').trim();
  if (!cid) return null;
  const map = resolveChannelMapSync(channelMapOverride);
  const direct = map[cid];
  if (direct !== undefined && direct !== null) {
    const val = String(direct).trim();
    if (DISCORD_SNOWFLAKE_RE.test(val)) return val;
  }
  for (const [k, v] of Object.entries(map)) {
    const ks = String(k || '').trim();
    const vs = String(v || '').trim();
    if (vs === cid && DISCORD_SNOWFLAKE_RE.test(ks)) return ks;
  }
  return null;
}

/**
 * Formats a clickable Discord channel mention `<#channelId>` when a valid Snowflake is configured,
 * falling back to `` `chamber_id` `` in offline/unit-test environments.
 */
export function formatChamberChannelMention(chamberId, channelMapOverride = null) {
  const snowflake = resolveChamberChannelId(chamberId, channelMapOverride);
  if (snowflake) return `<#${snowflake}>`;
  return `\`${String(chamberId || '').trim()}\``;
}

/**
 * Resolves a Discord Voice channelId (or explicit chamberId in tests/fallback) to a chamber object.
 * Returns null for non-Động-Phủ voice channels.
 */
export function resolveVoiceChamber(rawChannelOrChamberId, channelMapOverride = null) {
  if (rawChannelOrChamberId === null || rawChannelOrChamberId === undefined) return null;
  const raw = String(rawChannelOrChamberId).trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();

  if (DONG_PHU_BY_ID[lower]) return DONG_PHU_BY_ID[lower];

  const map = resolveChannelMapSync(channelMapOverride);
  for (const [k, v] of Object.entries(map)) {
    const ks = String(k || '').trim();
    const vs = String(v || '').trim();
    if (vs === raw && DONG_PHU_BY_ID[ks]) return DONG_PHU_BY_ID[ks];
    if (ks === raw && DONG_PHU_BY_ID[vs]) return DONG_PHU_BY_ID[vs];
  }

  const byChannelName = DONG_PHU_CHAMBERS.find(
    (c) => c.channelName === raw || c.channelSlug === lower,
  );
  return byChannelName || null;
}

/**
 * Flexible user input resolver for `/dongphu` interactive actions (rent / switch):
 * accepts `dp_1_thanh_van`, `dp_1`, `1..8`, `#1..#8`, `<:dp_1_thanh_van:id>`, or chamber name.
 */
export function resolveChamberInput(rawInput, channelMapOverride = null) {
  if (rawInput === null || rawInput === undefined) return null;
  let raw = String(rawInput).replace(/`/g, '').trim();
  if (!raw) return null;

  const emojiMatch = raw.match(/^<a?:([a-zA-Z0-9_]+):\d+>$/);
  if (emojiMatch) raw = emojiMatch[1];

  const direct = resolveVoiceChamber(raw, channelMapOverride);
  if (direct) return direct;

  const lower = raw.toLowerCase().replace(/^#/, '');
  if (/^[1-8]$/.test(lower)) {
    return DONG_PHU_CHAMBERS[Number(lower) - 1] || null;
  }
  const dpNumMatch = lower.match(/^dp_?([1-8])$/);
  if (dpNumMatch) {
    return DONG_PHU_CHAMBERS[Number(dpNumMatch[1]) - 1] || null;
  }

  const qFold = foldVi(raw);
  if (!qFold) return null;
  return (
    DONG_PHU_CHAMBERS.find((c) => foldVi(c.name) === qFold)
    || DONG_PHU_CHAMBERS.find((c) => foldVi(c.name).includes(qFold) || c.chamber_id.includes(qFold))
    || null
  );
}

export function isStaffPatrolEligible(opts = {}) {
  if (!opts || typeof opts !== 'object') return false;
  if (opts.isStaffPatrol === true || opts.is_staff_patrol === true) return true;
  if (opts.isAdmin === true || opts.is_admin === true || opts.hasAdminPerm === true) return true;

  const perms = opts.permissions ?? opts.memberPermissions;
  if (typeof perms === 'string') {
    if (perms.toUpperCase().includes('ADMINISTRATOR')) return true;
    if (/^\d+$/.test(perms.trim())) {
      try {
        if ((BigInt(perms.trim()) & 8n) === 8n) return true;
      } catch { /* ignore */ }
    }
  } else if (typeof perms === 'number' && Number.isFinite(perms)) {
    if ((Math.trunc(perms) & 8) === 8) return true;
  } else if (Array.isArray(perms) && perms.some((p) => String(p).toUpperCase() === 'ADMINISTRATOR')) {
    return true;
  }

  const rawRoles = opts.userRoleIds ?? opts.user_role_ids ?? opts.roleIds ?? opts.role_ids ?? opts.roles ?? [];
  const roleList = typeof rawRoles === 'string'
    ? rawRoles.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean)
    : (Array.isArray(rawRoles) ? rawRoles.map((r) => String(r || '').trim()).filter(Boolean) : []);

  return roleList.some((rid) => STAFF_PATROL_ROLE_SET.has(rid));
}

/**
 * Hard `/explorer` Pet separation:
 * Active pet is available ONLY when `pet && pet.status !== 'exploring' && pet.status !== 'injured' && Number(pet.discontent || 0) < 100`.
 */
export function isPetAvailableForDongPhu(pet) {
  if (!pet || typeof pet !== 'object') return false;
  const status = String(pet.status || 'ready').trim().toLowerCase();
  if (status === 'exploring' || status === 'injured') return false;
  if (Number(pet.discontent || 0) >= 100) return false;
  return true;
}

function resolvePetElement(pet) {
  if (!pet || typeof pet !== 'object') return '';
  if (pet.element && String(pet.element).trim()) return String(pet.element).trim();
  const pt = String(pet.pet_type || '').trim();
  if (!pt) return '';
  return String(
    (pet.is_hon_nguyen && ALL_V20_HON_NGUYEN_BY_PET[pt]?.element)
    || (pet.is_evolved && ALL_PET_EVOLUTIONS[pt]?.element)
    || PET_BY_TYPE[pt]?.element
    || '',
  ).trim();
}

export function resolvePetDongPhuTrait(pet, chamber = null) {
  const available = isPetAvailableForDongPhu(pet);
  if (!available) {
    return {
      available: false,
      tierKey: 'solo',
      capacityMinutes: TROC_KHI_CAPACITY_MINUTES_BY_TIER.solo,
      petElement: resolvePetElement(pet),
      hasElementMatch: false,
    };
  }
  const tierKey = resolvePetBudgetTierKey(pet);
  const capacityMinutes = TROC_KHI_CAPACITY_MINUTES_BY_TIER[tierKey] || TROC_KHI_CAPACITY_MINUTES_BY_TIER.common;
  const petElement = resolvePetElement(pet);
  const hasElementMatch = Boolean(
    chamber
    && petElement
    && (petElement === 'Hỗn Độn' || (Array.isArray(chamber.elements) && chamber.elements.includes(petElement))),
  );
  return {
    available: true,
    tierKey,
    capacityMinutes,
    petElement,
    hasElementMatch,
  };
}

/**
 * Piecewise 2-phase base LT integration across the 480-minute (8h) boundary.
 */
export function computePiecewisePhaseBreakdown(chamber, startContMin, deltaMin) {
  const safeStart = Math.max(0, Number(startContMin) || 0);
  const safeDelta = Math.max(0, Number(deltaMin) || 0);
  if (!chamber || safeDelta <= 0) {
    return { minInFirst8h: 0, minAfter8h: 0, baseLt: 0 };
  }
  const split = DONG_PHU_CONSTANTS.PHASE_SPLIT_MINUTES; // 480
  const minInFirst8h = Math.max(0, Math.min(split, safeStart + safeDelta) - Math.min(split, safeStart));
  const minAfter8h = Math.max(0, safeDelta - minInFirst8h);
  const baseLt = (
    minInFirst8h * Number(chamber.rateFirst8h || 0)
    + minAfter8h * Number(chamber.rateAfter8h || 0)
  ) / 60;
  return { minInFirst8h, minAfter8h, baseLt };
}

export function computePiecewiseBaseLt(chamber, startContMin, deltaMin) {
  return computePiecewisePhaseBreakdown(chamber, startContMin, deltaMin).baseLt;
}

/**
 * Telescoping cumulative floor difference so frequent 2-minute ticks suffer 0 integer truncation drift.
 */
function computeTelescopingEarnedLt(chamber, startContMin, effectiveMin, totalLtMult) {
  if (!chamber || effectiveMin <= 0 || totalLtMult <= 0) return 0;
  const cumBefore = computePiecewiseBaseLt(chamber, 0, startContMin) * totalLtMult;
  const cumAfter = computePiecewiseBaseLt(chamber, 0, startContMin + effectiveMin) * totalLtMult;
  return Math.max(0, Math.floor(cumAfter + 1e-9) - Math.floor(cumBefore + 1e-9));
}

function buildDefaultProfile(userId, nowIso) {
  return {
    user_id: userId,
    active_chamber_id: null,
    active_channel_id: null,
    session_mode: 'idle',
    session_started_at: null,
    last_settled_at: null,
    last_left_at: null,
    last_left_chamber_id: null,
    continuous_minutes: 0,
    specialty_progress_minutes: 0,
    troc_khi_pct: 0,
    troc_khi_updated_at: nowIso,
    meridian_shield_charges: 0,
    slow_aura_until: null,
    overdrive_until: null,
    minigame_buff_until: null,
    reflection_debuff_until: null,
    lockout_until: null,
    unclaimed_lt: 0,
    unclaimed_items_json: [],
    assist_date_vn: null,
    assist_given_today: 0,
    assist_received_today: 0,
    last_assist_at: null,
    pending_overflow_kick: false,
    pending_overflow_at: null,
    total_harvested_lt: 0,
    total_cultivation_minutes: 0,
    updated_at: nowIso,
  };
}

function normalizeBufferedItems(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const byId = new Map();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const itemId = String(entry.item_id || entry.itemId || '').trim();
    const qty = Math.max(0, Math.floor(Number(entry.qty ?? entry.quantity ?? 0)));
    if (!itemId || qty <= 0) continue;
    byId.set(itemId, (byId.get(itemId) || 0) + qty);
  }
  return [...byId.entries()].map(([item_id, qty]) => ({ item_id, qty }));
}

function countBufferedItemUnits(items = []) {
  return (items || []).reduce((sum, it) => sum + Math.max(0, Math.floor(Number(it?.qty || 0))), 0);
}

function rollChamberSpecialtyDrop(chamber, rng = Math.random) {
  const drops = Array.isArray(chamber?.drops) ? chamber.drops : [];
  if (drops.length === 0) return null;
  const total = drops.reduce((s, d) => s + Math.max(0, Number(d.weight || 0)), 0);
  if (total <= 0) return drops[0];
  let r = rng() * total;
  for (const d of drops) {
    const w = Math.max(0, Number(d.weight || 0));
    if (w <= 0) continue;
    if (r < w) return d;
    r -= w;
  }
  return drops[drops.length - 1];
}

function computeNextCasUpdatedAt(prevUpdatedAt, nowIso) {
  const nowMs = Date.parse(nowIso);
  const prevMs = prevUpdatedAt ? Date.parse(prevUpdatedAt) : NaN;
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (Number.isFinite(prevMs) && safeNowMs <= prevMs) {
    return new Date(prevMs + 1).toISOString();
  }
  return new Date(safeNowMs).toISOString();
}

function isAmbiguousNetworkError(errOrMsg) {
  const raw = typeof errOrMsg === 'string'
    ? errOrMsg
    : `${errOrMsg?.code || ''} ${errOrMsg?.message || ''} ${errOrMsg?.details || ''}`;
  return /timeout|timed out|etimedout|econnreset|econnrefused|epipe|08006|08001|57p01|524|504|502|503|fetch failed|network|socket hang up|aborted/i.test(raw);
}

async function fetchOrInitProfile(db, uid, nowIso) {
  const { data, error } = await db
    .from('user_dong_phu_profiles')
    .select('*')
    .eq('user_id', uid)
    .maybeSingle();
  if (error) throw new Error(error.message || 'DONG_PHU_PROFILE_READ_FAILED');
  if (data) {
    return {
      ...buildDefaultProfile(uid, nowIso),
      ...data,
      updated_at: Object.prototype.hasOwnProperty.call(data, 'updated_at') ? data.updated_at : null,
      unclaimed_items_json: normalizeBufferedItems(data.unclaimed_items_json),
    };
  }
  const fresh = buildDefaultProfile(uid, nowIso);
  await db.from('user_dong_phu_profiles').upsert(fresh, { onConflict: 'user_id' });
  return fresh;
}

async function persistProfile(db, profile, nowIso) {
  const next = {
    ...profile,
    unclaimed_items_json: normalizeBufferedItems(profile.unclaimed_items_json),
    updated_at: nowIso,
  };
  const { error } = await db
    .from('user_dong_phu_profiles')
    .upsert(next, { onConflict: 'user_id' });
  if (error) throw new Error(error.message || 'DONG_PHU_PROFILE_SAVE_FAILED');
  profile.updated_at = next.updated_at;
  return next;
}

async function commitProfileCas(db, profile, { prevUpdatedAt = null, nowIso } = {}) {
  const nextUpdatedAt = computeNextCasUpdatedAt(prevUpdatedAt, nowIso);
  const next = {
    ...profile,
    unclaimed_items_json: normalizeBufferedItems(profile.unclaimed_items_json),
    updated_at: nextUpdatedAt,
  };
  let updQuery = db
    .from('user_dong_phu_profiles')
    .update(next)
    .eq('user_id', profile.user_id);

  if (prevUpdatedAt === null || prevUpdatedAt === undefined) {
    if (typeof updQuery.is === 'function') {
      updQuery = updQuery.is('updated_at', null);
    }
  } else {
    updQuery = updQuery.eq('updated_at', prevUpdatedAt);
  }
  let attachedSelect = false;
  if (typeof updQuery.select === 'function') {
    updQuery = updQuery.select('user_id');
    attachedSelect = true;
  }

  const { data: rows, error } = await updQuery;
  if (error) throw new Error(error.message || 'DONG_PHU_PROFILE_SAVE_FAILED');
  if (attachedSelect && (!Array.isArray(rows) || rows.length === 0)) {
    return { ok: false, conflict: true, payload: null };
  }
  profile.updated_at = next.updated_at;
  return { ok: true, conflict: false, payload: next };
}

async function restoreProfileSafe(db, prevProfile, committedUpdatedAt) {
  try {
    if (!prevProfile || !prevProfile.user_id) return false;
    const restorePayload = {
      ...prevProfile,
      unclaimed_items_json: normalizeBufferedItems(prevProfile.unclaimed_items_json),
    };
    let updQuery = db
      .from('user_dong_phu_profiles')
      .update(restorePayload)
      .eq('user_id', prevProfile.user_id);
    if (committedUpdatedAt !== null && committedUpdatedAt !== undefined) {
      updQuery = updQuery.eq('updated_at', committedUpdatedAt);
    }
    const { error } = await updQuery;
    if (error) {
      console.error('[DongPhu] CRITICAL profile rollback failed:', prevProfile.user_id, error.message || error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[DongPhu] CRITICAL profile rollback exception:', prevProfile?.user_id, err?.message || err);
    return false;
  }
}

async function fetchActivePetForUser(db, uid) {
  const [{ data: userRow, error: uErr }, { data: pets, error: pErr }] = await Promise.all([
    db.from('users').select('user_id, username, linh_thach').eq('user_id', uid).maybeSingle(),
    db.from('user_pets').select('*').eq('user_id', uid).order('pet_id', { ascending: true }),
  ]);
  if (uErr) {
    console.error('[DongPhu] fetchActivePetForUser users query error:', uErr);
    throw new Error(uErr.message || 'USER_READ_FAILED');
  }
  if (pErr) {
    console.error('[DongPhu] fetchActivePetForUser pets query error:', pErr);
    throw new Error(pErr.message || 'PETS_READ_FAILED');
  }
  const list = Array.isArray(pets) ? pets : [];
  const activePet = list.find((p) => Boolean(p.is_active)) || null;
  return { userRow: userRow || null, activePet, allPets: list };
}

async function fetchActiveRentalsForUser(db, uid, now) {
  if (uid === FUYUMI_USER_ID) {
    const permanentIso = new Date(now.getTime() + 3650 * 86400_000).toISOString();
    return DONG_PHU_CHAMBERS.map((c) => ({
      user_id: uid,
      chamber_id: c.chamber_id,
      expires_at: permanentIso,
      is_permanent_fuyumi: true,
    }));
  }
  const { data } = await db
    .from('user_dong_phu_rentals')
    .select('*')
    .eq('user_id', uid);
  const nowMs = now.getTime();
  return (data || []).filter((r) => r?.expires_at && Date.parse(r.expires_at) > nowMs);
}

async function countActivePeersInChamber(db, chamberId, excludeUserId) {
  if (!chamberId) return 0;
  const { data } = await db
    .from('user_dong_phu_profiles')
    .select('user_id, active_chamber_id, session_mode')
    .eq('active_chamber_id', chamberId);
  return (data || []).filter(
    (r) => r
      && String(r.user_id) !== String(excludeUserId)
      && String(r.session_mode || 'cultivating') === 'cultivating',
  ).length;
}

async function resolveAuLinhBonusPct(db, uid) {
  if (customAuLinhBonusProvider) {
    const val = await customAuLinhBonusProvider(uid);
    const num = Number(val);
    return Number.isFinite(num) && num > 0 ? num : 0;
  }
  try {
    const { data } = await db
      .from('user_pet_minigames')
      .select('au_linh_codex_json')
      .eq('user_id', uid)
      .maybeSingle();
    return computeAuLinhCodexBonusPct(data?.au_linh_codex_json || []);
  } catch {
    return 0;
  }
}

function isFutureTimestamp(iso, nowMs) {
  if (!iso) return false;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > nowMs;
}

function formatRemainingDurationVi(untilIso, nowMs) {
  if (!untilIso) return '0p';
  const diffMs = Math.max(0, Date.parse(untilIso) - nowMs);
  const totalMins = Math.max(1, Math.ceil(diffMs / 60_000));
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs > 0 && mins > 0) return `${hrs}g ${mins}p`;
  if (hrs > 0) return `${hrs}g`;
  return `${mins}p`;
}

/**
 * Computes live Resonance & Trọc Khí multipliers for a user in a specific chamber (or null when idle).
 * Strictly isolated from `/daily` Role/Frame LT buffs.
 */
async function computeCultivationRates({ db, uid, profile, activePet, chamber, now }) {
  const nowMs = now.getTime();
  const petTrait = resolvePetDongPhuTrait(activePet, chamber);
  const peerCount = chamber ? await countActivePeersInChamber(db, chamber.chamber_id, uid) : 0;
  const peerBonus = Math.min(
    DONG_PHU_CONSTANTS.PEER_BONUS_CAP_PCT,
    peerCount * DONG_PHU_CONSTANTS.PEER_BONUS_PER_USER_PCT,
  );
  const elemBonus = petTrait.hasElementMatch ? DONG_PHU_CONSTANTS.ELEM_SYNERGY_LT_PCT : 0;
  const minigameActive = isFutureTimestamp(profile.minigame_buff_until, nowMs);
  const minigameBonus = minigameActive ? DONG_PHU_CONSTANTS.MINIGAME_BUFF_LT_PCT : 0;
  const rawAuLinhBonus = await resolveAuLinhBonusPct(db, uid);
  const auLinhBonus = Math.max(0, Number(rawAuLinhBonus || 0));

  const freeResonance = Math.min(
    DONG_PHU_CONSTANTS.FREE_RESONANCE_CAP_PCT,
    peerBonus + elemBonus + minigameBonus + auLinhBonus,
  );

  const overdriveActive = isFutureTimestamp(profile.overdrive_until, nowMs);
  const overdriveBonus = overdriveActive ? DONG_PHU_CONSTANTS.OVERDRIVE_BONUS_PCT : 0;
  const slowAuraActive = isFutureTimestamp(profile.slow_aura_until, nowMs);

  const activeLinhTrieu = getActiveLinhTrieuChamber(now);
  const linhTrieuActive = Boolean(chamber && activeLinhTrieu.chamberId === chamber.chamber_id);
  const linhTrieuMult = linhTrieuActive ? DONG_PHU_CONSTANTS.LINH_TRIEU_LT_MULT : 1.0;
  const totalLtMult = (1 + freeResonance + overdriveBonus) * linhTrieuMult;

  const wishMultipliers = await getActiveWishMultipliers(uid, { now, supabase: db }).catch(() => null);
  const wishDongPhuReducePct = Number(wishMultipliers?.dongPhuTrocKhiReducePct || 0);
  const wishServerRainReducePct = Number(wishMultipliers?.serverRainTrocKhiReducePct || 0);
  const wishTrocKhiMult = Number(wishMultipliers?.dongPhuTrocKhiMult || 1);

  const trocKhiMult = (petTrait.hasElementMatch ? DONG_PHU_CONSTANTS.ELEM_SYNERGY_TROC_KHI_MULT : 1.0)
    * (slowAuraActive ? DONG_PHU_CONSTANTS.SLOW_AURA_TROC_KHI_MULT : 1.0)
    * (overdriveActive ? DONG_PHU_CONSTANTS.OVERDRIVE_TROC_KHI_MULT : 1.0)
    * wishTrocKhiMult;
  const ratePctPerMin = (100 / petTrait.capacityMinutes) * trocKhiMult;

  return {
    petTrait,
    peerCount,
    peerBonus,
    elemBonus,
    minigameActive,
    minigameBonus,
    auLinhBonus,
    freeResonance,
    overdriveActive,
    overdriveBonus,
    slowAuraActive,
    wishDongPhuActive: wishDongPhuReducePct > 0,
    wishDongPhuReducePct,
    wishServerRainActive: wishServerRainReducePct > 0,
    wishServerRainReducePct,
    wishTrocKhiMult,
    activeLinhTrieu,
    linhTrieuActive,
    linhTrieuMult,
    totalLtMult,
    trocKhiMult,
    ratePctPerMin,
  };
}

/**
 * Applies off-voice passive Trọc Khí decay (-20% / hour) when `active_chamber_id === null` (or non-cultivating).
 */
function applyOffVoiceDecayInPlace(profile, now) {
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  if (profile.active_chamber_id && profile.session_mode === 'cultivating') return profile;

  const prevMs = profile.troc_khi_updated_at ? Date.parse(profile.troc_khi_updated_at) : nowMs;
  if (Number.isFinite(prevMs) && nowMs > prevMs) {
    const elapsedHours = (nowMs - prevMs) / 3600_000;
    const decay = elapsedHours * DONG_PHU_CONSTANTS.OFF_VOICE_DECAY_PCT_PER_HOUR;
    profile.troc_khi_pct = Math.max(0, Number((Number(profile.troc_khi_pct || 0) - decay).toFixed(6)));
  }
  profile.troc_khi_updated_at = nowIso;
  return profile;
}

/**
 * Settles active `'cultivating'` progress over `[last_settled_at, now]`.
 * - `maxMinutesCap`: optional cap (e.g. `30` for ghost-session close).
 * - `preventExact100`: when `true` (voluntary leave / ghost close / non-destructive hub preview),
 *   clamps final `troc_khi_pct <= 99.9` so destructive overflow is only executed in `reconcileDongPhuVoiceState`.
 */
async function settleActiveCultivationInPlace({
  db,
  uid,
  profile,
  activePet,
  now,
  rng = Math.random,
  maxMinutesCap = null,
  preventExact100 = false,
}) {
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  if (!profile.active_chamber_id || profile.session_mode !== 'cultivating') {
    applyOffVoiceDecayInPlace(profile, now);
    return {
      settled: false,
      reachedOverflow: false,
      effectiveMin: 0,
      earnedLt: 0,
      rates: await computeCultivationRates({ db, uid, profile, activePet, chamber: null, now }),
    };
  }

  const chamber = DONG_PHU_BY_ID[profile.active_chamber_id];
  if (!chamber) {
    profile.active_chamber_id = null;
    profile.active_channel_id = null;
    profile.session_mode = 'idle';
    return {
      settled: false,
      reachedOverflow: false,
      effectiveMin: 0,
      earnedLt: 0,
      rates: await computeCultivationRates({ db, uid, profile, activePet, chamber: null, now }),
    };
  }

  const rates = await computeCultivationRates({ db, uid, profile, activePet, chamber, now });
  const prevMs = profile.last_settled_at ? Date.parse(profile.last_settled_at) : nowMs;
  const rawDeltaMin = Number.isFinite(prevMs) && nowMs > prevMs ? (nowMs - prevMs) / 60_000 : 0;
  let deltaMin = maxMinutesCap !== null ? Math.min(rawDeltaMin, Math.max(0, maxMinutesCap)) : rawDeltaMin;

  const isFuyumi = uid === FUYUMI_USER_ID;
  const startTrocKhi = Math.max(0, Math.min(100, Number(profile.troc_khi_pct || 0)));
  let effectiveMin = deltaMin;
  let reachedOverflow = false;

  if (!isFuyumi && rates.ratePctPerMin > 0) {
    const projectedTrocKhi = startTrocKhi + deltaMin * rates.ratePctPerMin;
    if (projectedTrocKhi >= 100 - 1e-9) {
      effectiveMin = Math.max(0, (100 - startTrocKhi) / rates.ratePctPerMin);
      reachedOverflow = true;
    }
  }

  const startContMin = Math.max(0, Number(profile.continuous_minutes || 0));
  const earnedLt = computeTelescopingEarnedLt(chamber, startContMin, effectiveMin, rates.totalLtMult);
  const prevUnclaimedLt = Math.max(0, Math.floor(Number(profile.unclaimed_lt || 0)));
  profile.unclaimed_lt = Math.min(DONG_PHU_CONSTANTS.MAX_UNCLAIMED_LT, prevUnclaimedLt + earnedLt);
  profile.continuous_minutes = Number((startContMin + effectiveMin).toFixed(6));
  profile.total_cultivation_minutes = Number(
    (Math.max(0, Number(profile.total_cultivation_minutes || 0)) + effectiveMin).toFixed(6),
  );

  // Specialty drop buffering (120m standard, 80m during Linh Triều, max 30 items)
  const dropThreshold = rates.linhTrieuActive
    ? DONG_PHU_CONSTANTS.LINH_TRIEU_DROP_MINUTES
    : DONG_PHU_CONSTANTS.SPECIALTY_DROP_MINUTES;
  let specMin = Math.max(0, Number(profile.specialty_progress_minutes || 0)) + effectiveMin;
  const items = normalizeBufferedItems(profile.unclaimed_items_json);

  while (specMin >= dropThreshold - 1e-9) {
    specMin = Math.max(0, specMin - dropThreshold);
    const curTotalUnits = countBufferedItemUnits(items);
    if (curTotalUnits >= DONG_PHU_CONSTANTS.MAX_UNCLAIMED_ITEMS) {
      specMin = Math.min(specMin, dropThreshold - 0.01);
      break;
    }
    const rolled = rollChamberSpecialtyDrop(chamber, rng);
    if (rolled) {
      const room = DONG_PHU_CONSTANTS.MAX_UNCLAIMED_ITEMS - curTotalUnits;
      const addQty = Math.min(Math.max(1, Number(rolled.qty || 1)), room);
      if (addQty > 0) {
        const hit = items.find((x) => x.item_id === rolled.item_id);
        if (hit) hit.qty += addQty;
        else items.push({ item_id: rolled.item_id, qty: addQty });
      }
    }
  }
  profile.specialty_progress_minutes = Number(specMin.toFixed(6));
  profile.unclaimed_items_json = items;

  if (isFuyumi) {
    const nextTk = startTrocKhi + effectiveMin * rates.ratePctPerMin;
    profile.troc_khi_pct = nextTk >= 100 ? 0 : Number(nextTk.toFixed(6));
    reachedOverflow = false;
  } else if (reachedOverflow) {
    profile.troc_khi_pct = preventExact100 ? 99.9 : 100;
  } else {
    profile.troc_khi_pct = Number(Math.min(100, startTrocKhi + effectiveMin * rates.ratePctPerMin).toFixed(6));
  }

  profile.last_settled_at = nowIso;
  profile.troc_khi_updated_at = nowIso;

  return {
    settled: true,
    reachedOverflow,
    rawDeltaMin,
    effectiveMin,
    earnedLt,
    rates,
  };
}

async function computeProjectedTrocKhi({ db, uid, profile, activePet, now }) {
  if (!profile.active_chamber_id || profile.session_mode !== 'cultivating') {
    return { projectedTk: Number(profile.troc_khi_pct || 0), wouldOverflow: false, rawDelta: 0 };
  }
  const nowMs = now.getTime();
  const prevMs = profile.last_settled_at ? Date.parse(profile.last_settled_at) : nowMs;
  const rawDelta = Number.isFinite(prevMs) && nowMs > prevMs ? (nowMs - prevMs) / 60_000 : 0;
  const chamber = DONG_PHU_BY_ID[profile.active_chamber_id] || null;
  const rates = await computeCultivationRates({ db, uid, profile, activePet, chamber, now });
  const projectedTk = Number(profile.troc_khi_pct || 0) + rawDelta * rates.ratePctPerMin;
  const wouldOverflow = uid !== FUYUMI_USER_ID && projectedTk >= 100 - 1e-9;
  return { projectedTk, wouldOverflow, rawDelta, rates };
}

/**
 * Enforces 100% Trọc Khí Tẩu Hỏa settlement (Meridian Shield Save OR full Phản Phệ)
 * whenever `projectedTk >= 100%`, preventing leave/switch/rejoin/vent/potion/minigame bypasses.
 */
async function enforceTauHoaOverflowIfTriggered({ db, uid, profile, activePet, now }) {
  if (uid === FUYUMI_USER_ID || !profile.active_chamber_id || profile.session_mode !== 'cultivating') {
    return { triggered: false, action: null };
  }
  const proj = await computeProjectedTrocKhi({ db, uid, profile, activePet, now });
  if (!proj.wouldOverflow) {
    return { triggered: false, action: null, projectedTk: proj.projectedTk };
  }

  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const chamberId = profile.active_chamber_id;
  await settleActiveCultivationInPlace({
    db,
    uid,
    profile,
    activePet,
    now,
    preventExact100: false,
  });
  profile.pending_overflow_kick = false;
  profile.pending_overflow_at = null;

  if (Number(profile.meridian_shield_charges || 0) >= 1) {
    profile.meridian_shield_charges = Math.max(0, Number(profile.meridian_shield_charges || 1) - 1);
    profile.troc_khi_pct = DONG_PHU_CONSTANTS.SHIELD_SAVE_TROC_KHI_PCT; // 75
    profile.troc_khi_updated_at = nowIso;
    markVoiceVerified(uid, nowMs);
    return {
      triggered: true,
      action: 'shield_saved',
      chamber_id: chamberId,
      burned_lt: 0,
      pet_discontent_added: 0,
    };
  }

  const settledLt = Math.max(0, Math.floor(Number(profile.unclaimed_lt || 0)));
  const retainedLt = Math.floor(settledLt * (1 - DONG_PHU_CONSTANTS.OVERFLOW_LT_BURN_RATIO));
  const burnedLt = Math.max(0, settledLt - retainedLt);

  let petDiscontentAdded = 0;
  if (activePet && isPetAvailableForDongPhu(activePet)) {
    const curDisc = Math.max(0, Math.min(100, Number(activePet.discontent || 0)));
    const nextPetDiscontent = Math.min(100, curDisc + DONG_PHU_CONSTANTS.OVERFLOW_PET_DISCONTENT_ADD);
    petDiscontentAdded = nextPetDiscontent - curDisc;
    if (petDiscontentAdded > 0) {
      await db
        .from('user_pets')
        .update({ discontent: nextPetDiscontent })
        .eq('pet_id', activePet.pet_id);
      activePet.discontent = nextPetDiscontent;
    }
  }

  const reflectionUntilIso = new Date(
    nowMs + DONG_PHU_CONSTANTS.OVERFLOW_LUCK_DEBUFF_HOURS * 3600_000,
  ).toISOString();
  const lockoutUntilIso = new Date(
    nowMs + DONG_PHU_CONSTANTS.OVERFLOW_LOCKOUT_MINUTES * 60_000,
  ).toISOString();

  profile.unclaimed_lt = retainedLt;
  profile.troc_khi_pct = DONG_PHU_CONSTANTS.OVERFLOW_RESET_TROC_KHI_PCT; // 40
  profile.troc_khi_updated_at = nowIso;
  profile.reflection_debuff_until = reflectionUntilIso;
  profile.lockout_until = lockoutUntilIso;
  profile.continuous_minutes = 0;
  profile.active_chamber_id = null;
  profile.active_channel_id = null;
  profile.session_mode = 'idle';
  profile.last_left_chamber_id = null;
  profile.last_left_at = null;
  clearVoiceVerified(uid);

  return {
    triggered: true,
    action: 'kicked_overflow',
    chamber_id: chamberId,
    burned_lt: burnedLt,
    unclaimed_lt: retainedLt,
    pet_discontent_added: petDiscontentAdded,
    reflection_debuff_until: reflectionUntilIso,
    lockout_until: lockoutUntilIso,
    kick_voice: uid !== SERVER_OWNER_USER_ID,
  };
}

/**
 * Phản Phệ -15% Luck Penalty reader consumed by `src/services/luckAndFortuneService.js`.
 */
export async function getDongPhuReflectionLuckPenalty(userId, now = new Date(), opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid || uid === FUYUMI_USER_ID) {
    return { active: false, penaltyPct: 0, until: null };
  }
  const db = getDb(opts);
  if (!db) {
    return { active: false, penaltyPct: 0, until: null };
  }
  const nowDate = toNowDate(now);
  const nowMs = nowDate.getTime();
  try {
    const { data } = await db
      .from('user_dong_phu_profiles')
      .select('reflection_debuff_until')
      .eq('user_id', uid)
      .maybeSingle();
    if (data?.reflection_debuff_until && isFutureTimestamp(data.reflection_debuff_until, nowMs)) {
      return {
        active: true,
        penaltyPct: DONG_PHU_CONSTANTS.OVERFLOW_LUCK_PENALTY_PCT, // 15
        until: data.reflection_debuff_until,
      };
    }
  } catch {
    // degrade cleanly when offline / table not yet migrated
  }
  return { active: false, penaltyPct: 0, until: null };
}

export function getDongPhuCatalogSummary(opts = {}) {
  const now = toNowDate(opts.now);
  const linhTrieu = getActiveLinhTrieuChamber(now);
  return {
    success: true,
    status: 200,
    constants: DONG_PHU_CONSTANTS,
    capacity_minutes_by_tier: TROC_KHI_CAPACITY_MINUTES_BY_TIER,
    active_linh_trieu: {
      chamber_id: linhTrieu.chamberId,
      chamber_name: linhTrieu.chamber.name,
      slot_key: linhTrieu.slotKey,
      starts_at: linhTrieu.startsAtIso,
      ends_at: linhTrieu.endsAtIso,
    },
    chambers: DONG_PHU_CHAMBERS.map((c) => ({
      chamber_id: c.chamber_id,
      order: c.order,
      name: c.name,
      group: c.group,
      group_label: c.groupLabel,
      rate_first_8h: c.rateFirst8h,
      rate_after_8h: c.rateAfter8h,
      elements: [...c.elements],
      specialty_summary: c.specialtySummary,
      image_url: publicAssetUrl(c.file),
    })),
    potions: DONG_PHU_POTIONS.map((p) => ({
      item_id: p.item_id,
      name: p.name,
      price: p.price,
      daily_limit: p.daily_limit,
      max_stack: p.max_stack,
      rarity: p.rarity,
      rarity_key: p.rarity_key,
      effect_desc: p.effect_desc,
      image_url: publicAssetUrl(p.file),
    })),
  };
}

/**
 * Interactive `/dongphu` Hub overview.
 */
export async function getDongPhuHub(userId, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      message: 'ID người dùng không hợp lệ.',
    };
  }
  const db = getDb(opts);
  if (!db) {
    return {
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      message: 'Hệ thống cơ sở dữ liệu Động Phủ tạm thời chưa sẵn sàng.',
    };
  }

  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  return withGlobalUserLock(uid, async () => {
    const [profile, { userRow, activePet }, activeRentals] = await Promise.all([
      fetchOrInitProfile(db, uid, nowIso),
      fetchActivePetForUser(db, uid),
      fetchActiveRentalsForUser(db, uid, now),
    ]);

    if (profile.active_chamber_id && profile.session_mode === 'cultivating') {
      // Non-destructive settle preview (clamps <= 99.9% so tick/reconcile verifies voice before any 25% burn)
      const projRates = await computeCultivationRates({
        db,
        uid,
        profile,
        activePet,
        chamber: DONG_PHU_BY_ID[profile.active_chamber_id] || null,
        now,
      });
      const prevMs = profile.last_settled_at ? Date.parse(profile.last_settled_at) : nowMs;
      const rawDelta = Number.isFinite(prevMs) && nowMs > prevMs ? (nowMs - prevMs) / 60_000 : 0;
      const { unverifiedMin } = computeUnverifiedVoiceMinutes(uid, profile, nowMs);
      const wouldOverflow = uid !== FUYUMI_USER_ID
        && (Number(profile.troc_khi_pct || 0) + rawDelta * projRates.ratePctPerMin >= 100 - 1e-9);
      if (
        !profile.pending_overflow_kick
        && !wouldOverflow
        && (uid === FUYUMI_USER_ID || unverifiedMin < GHOST_VERIFY_INTERVAL_MINUTES - 1e-9)
      ) {
        await settleActiveCultivationInPlace({
          db,
          uid,
          profile,
          activePet,
          now,
          preventExact100: true,
        });
        await persistProfile(db, profile, nowIso);
      }
    } else {
      applyOffVoiceDecayInPlace(profile, now);
      await persistProfile(db, profile, nowIso);
    }

    const activeChamber = profile.active_chamber_id ? (DONG_PHU_BY_ID[profile.active_chamber_id] || null) : null;
    const referenceChamber = activeChamber
      || (activeRentals[0] ? DONG_PHU_BY_ID[activeRentals[0].chamber_id] : null)
      || null;
    const rates = await computeCultivationRates({
      db,
      uid,
      profile,
      activePet,
      chamber: referenceChamber,
      now,
    });

    const lt = em('su_linhthach');
    const linhTrieu = rates.activeLinhTrieu;
    const ltChamber = linhTrieu.chamber;
    const todayVn = getVnDateKeyLocal(now);
    const givenToday = profile.assist_date_vn === todayVn ? Number(profile.assist_given_today || 0) : 0;
    const receivedToday = profile.assist_date_vn === todayVn ? Number(profile.assist_received_today || 0) : 0;

    const bufferedItems = normalizeBufferedItems(profile.unclaimed_items_json);
    const bufferedCount = countBufferedItemUnits(bufferedItems);
    const bufferedPreview = bufferedItems.length > 0
      ? bufferedItems
        .slice(0, 6)
        .map((it) => `${itemEmoji(it.item_id)} **${ALL_CONSUMABLE_BY_ID[it.item_id]?.name || it.item_id}** \`x${it.qty}\``)
        .join(' • ')
      : 'Chưa có đặc sản chờ nhận';

    const fuyumiAllChannelMentions = uid === FUYUMI_USER_ID
      ? DONG_PHU_CHAMBERS.map((c) => resolveChamberChannelId(c.chamber_id)).filter(Boolean).map((id) => `<#${id}>`)
      : [];

    const rentalLines = uid === FUYUMI_USER_ID
      ? [
        `\u00A0\u00A0↳ ${em('su_realm_star')} **Đặc quyền Chủ Nhân Tối Cao:** Mở khóa vĩnh viễn toàn bộ **8/8 Động Phủ** *(Miễn trừ 100% Trọc Khí & Phản Phệ)*`,
        ...(fuyumiAllChannelMentions.length > 0
          ? [`\u00A0\u00A0↳ **Lối Tắt 8 Kênh Thoại:** ${fuyumiAllChannelMentions.join(' • ')}`]
          : []),
      ]
      : activeRentals.length > 0
        ? activeRentals.map((r) => {
          const ch = DONG_PHU_BY_ID[r.chamber_id];
          const remLabel = formatRemainingDurationVi(r.expires_at, nowMs);
          const chCid = resolveChamberChannelId(r.chamber_id);
          return chCid
            ? `\u00A0\u00A0↳ ${em(ch?.emoji_key || 'su_mountain')} **${ch?.name || r.chamber_id}** — Vào phòng: <#${chCid}> *(\`${r.chamber_id}\` • Còn **${remLabel}**)*`
            : `\u00A0\u00A0↳ ${em(ch?.emoji_key || 'su_mountain')} **${ch?.name || r.chamber_id}** (\`${r.chamber_id}\`) — Còn **${remLabel}**`;
        })
        : [`\u00A0\u00A0↳ Chưa thuê Động Phủ nào *(Thuê **${DONG_PHU_CONSTANTS.RENT_PRICE_LT.toLocaleString('vi-VN')}** ${lt} / 7 ngày, tối đa 28 ngày; chuyển phòng **${DONG_PHU_CONSTANTS.SWITCH_FEE_LT.toLocaleString('vi-VN')}** ${lt})*`];

    const activeCid = activeChamber ? resolveChamberChannelId(activeChamber.chamber_id) : null;
    const firstRentedCid = !activeChamber && (uid === FUYUMI_USER_ID || activeRentals.length > 0)
      ? resolveChamberChannelId((activeRentals[0]?.chamber_id) || ltChamber.chamber_id)
      : null;

    const sessionStatusLine = activeChamber
      ? (profile.session_mode === 'cultivating'
        ? `• **Trạng Thái Tọa Thiền:** Đang tu luyện tại ${em(activeChamber.emoji_key)} **${activeChamber.name}**${activeCid ? ` (<#${activeCid}>)` : ''} *(Liên tục: **${Math.floor(Number(profile.continuous_minutes || 0))} phút**)*`
        : `• **Trạng Thái Phòng Voice:** Chế độ **${profile.session_mode === 'patrol' ? 'Tuần Tra Staff' : 'Quan Sát'}** tại ${em(activeChamber.emoji_key)} **${activeChamber.name}**${activeCid ? ` (<#${activeCid}>)` : ''} *(0 LT/phút • Không tính cộng hưởng)*`)
      : firstRentedCid
        ? `• **Trạng Thái Tọa Thiền:** Đang nghỉ ngoài Động Phủ *(-20% Trọc Khí / giờ)* — **Bấm thẳng <#${firstRentedCid}> bên dưới để vào kênh thoại tọa thiền ngay** *(nếu cột trái ẩn phòng, bật **Hiển thị tất cả kênh** ở menu tên Server)*!`
        : '• **Trạng Thái Tọa Thiền:** Đang nghỉ ngoài Động Phủ *(Tự động tịnh hóa **-20% Trọc Khí / giờ**)*';

    const petSubLines = [];
    if (rates.petTrait.available && activePet) {
      const elLabel = rates.petTrait.petElement ? `${elementEmoji(rates.petTrait.petElement)} **${rates.petTrait.petElement}**` : 'Vô Hệ';
      petSubLines.push(
        `\u00A0\u00A0↳ ${petEmoji(activePet.pet_type, em('su_pet_paw'), Boolean(activePet.is_evolved || activePet.is_hon_nguyen), Boolean(activePet.is_hon_nguyen))} **${activePet.pet_name || activePet.pet_type}** (${elLabel}) — Sức chứa Trọc Khí **${rates.petTrait.capacityMinutes} phút**${rates.petTrait.hasElementMatch ? ' • **Thuận Hệ (+10% LT & -15% Trọc Khí)**' : ''}`,
      );
    } else if (activePet && String(activePet.status || '').toLowerCase() === 'exploring') {
      petSubLines.push(
        `\u00A0\u00A0↳ ${uiEm('ui_info')} Linh Thú chính **${activePet.pet_name || activePet.pet_type}** đang đi **Thám Hiểm (\`/explorer\`)** — hiện dùng mức cơ bản **180 phút (3.0h)**. Hãy đổi tạm 1 Linh Thú phụ đang rảnh qua \`/linhthu\` để mở rộng sức chứa Trọc Khí & kích hoạt Thuận Hệ!`,
      );
    } else if (activePet && String(activePet.status || '').toLowerCase() === 'injured') {
      petSubLines.push(
        `\u00A0\u00A0↳ ${uiEm('ui_warn')} Linh Thú chính đang **Trọng Thương** — hiện dùng mức cơ bản **180 phút (3.0h)**. Hãy trị thương hoặc đổi Linh Thú rảnh tại \`/linhthu\`.`,
      );
    } else {
      petSubLines.push(
        '\u00A0\u00A0↳ Chưa có Linh Thú hộ pháp khả dụng — hiện dùng mức cơ bản **180 phút (3.0h)**.',
      );
    }

    const freeResPct = Math.round(rates.freeResonance * 1000) / 10;
    const totalMultLabel = `×${rates.totalLtMult.toFixed(3)}`;
    const statusPills = [];
    if (Number(profile.meridian_shield_charges || 0) >= 1) {
      statusPills.push(`${em('potion_dp_meridian_shield')} Khiên Hộ Mạch \`1/1\``);
    }
    if (rates.slowAuraActive) {
      statusPills.push(`${em('potion_dp_slow_aura')} Quy Nguyên \`${formatRemainingDurationVi(profile.slow_aura_until, nowMs)}\``);
    }
    if (rates.overdriveActive) {
      statusPills.push(`${em('potion_dp_overdrive')} Bạo Khí \`+20% LT (${formatRemainingDurationVi(profile.overdrive_until, nowMs)})\``);
    }
    if (rates.minigameActive) {
      statusPills.push(`${em('su_sparkle')} Hộ Đạo \`+10% LT (${formatRemainingDurationVi(profile.minigame_buff_until, nowMs)})\``);
    }
    if (rates.wishDongPhuActive) {
      statusPills.push(`${em('wish_buff_dongphu')} Thanh Khí Dưỡng Thần \`-${rates.wishDongPhuReducePct}% Trọc Khí\``);
    }
    if (rates.wishServerRainActive) {
      statusPills.push(`${em('wish_tree_bloom')} Mưa Hoa Tiên Giới \`-${rates.wishServerRainReducePct}% Trọc Khí\``);
    }
    if (isFutureTimestamp(profile.reflection_debuff_until, nowMs)) {
      statusPills.push(`${uiEm('ui_warn')} Phản Phệ \`-15% Luck (${formatRemainingDurationVi(profile.reflection_debuff_until, nowMs)})\``);
    }
    if (isFutureTimestamp(profile.lockout_until, nowMs)) {
      statusPills.push(`${uiEm('ui_warn')} Khóa Phòng \`${formatRemainingDurationVi(profile.lockout_until, nowMs)}\``);
    }

    const ltCid = resolveChamberChannelId(ltChamber.chamber_id);
    const lines = [
      `• **Kỳ Ngộ Linh Triều (4h):** ${em(ltChamber.emoji_key)} **${ltChamber.name}**${ltCid ? ` • <#${ltCid}>` : ''} *(\`×1.25 LT\` & Đặc sản mỗi \`80 phút\` • Còn **${formatRemainingDurationVi(linhTrieu.endsAtIso, nowMs)}**)*`,
      sessionStatusLine,
      `• **Kinh Mạch & Hộ Pháp:** Trọc Khí **\`${Number(profile.troc_khi_pct || 0).toFixed(1)}% / 100%\`** *(Truyền Công hôm nay: tặng \`${givenToday}/5\` • nhận \`${receivedToday}/3\`)*`,
      ...petSubLines,
      `• **Cộng Hưởng Linh Khí:** Tổng hệ số **\`${totalMultLabel}\`** *(Cộng hưởng miễn phí: **+${freeResPct}% / +37%**)*`,
      `\u00A0\u00A0↳ Đồng đạo \`+${Math.round(rates.peerBonus * 100)}%\` (${rates.peerCount} người) • Thuận Hệ \`+${Math.round(rates.elemBonus * 100)}%\` • Thú Triều \`+${Math.round(rates.minigameBonus * 100)}%\` • Ấu Linh Đồ Giám \`+${(Math.min(0.05, rates.auLinhBonus) * 100).toFixed(1)}%\``,
      `• **Đan Dược & Trạng Thái:** ${statusPills.length > 0 ? statusPills.join(' • ') : 'Bình ổn (Mua Linh Dược tại Quầy 8 `/shop` hoặc dùng `/use`)'}`,
      `• **Tụ Bảo Bồn Chờ Thu Hoạch:** **${Number(profile.unclaimed_lt || 0).toLocaleString('vi-VN')} / ${DONG_PHU_CONSTANTS.MAX_UNCLAIMED_LT.toLocaleString('vi-VN')}** ${lt} • Đặc sản **\`${bufferedCount}/${DONG_PHU_CONSTANTS.MAX_UNCLAIMED_ITEMS}\`**`,
      `\u00A0\u00A0↳ ${bufferedPreview}`,
      `• **Động Phủ Đang Thuê (${uid === FUYUMI_USER_ID ? '8/8 Vĩnh Viễn' : `${activeRentals.length}/8`}):**`,
      ...rentalLines,
    ];

    const bannerChamber = activeChamber || referenceChamber || ltChamber;
    return {
      success: true,
      status: 200,
      user_id: uid,
      username: userRow?.username || 'Đạo Hữu',
      linh_thach: Number(userRow?.linh_thach || 0),
      active_chamber_id: profile.active_chamber_id,
      session_mode: profile.session_mode,
      continuous_minutes: Number(profile.continuous_minutes || 0),
      troc_khi_pct: Number(profile.troc_khi_pct || 0),
      capacity_minutes: rates.petTrait.capacityMinutes,
      pet_available: rates.petTrait.available,
      pet_status: activePet?.status || 'none',
      has_element_match: rates.petTrait.hasElementMatch,
      peer_count: rates.peerCount,
      free_resonance_pct: Number((rates.freeResonance * 100).toFixed(2)),
      total_lt_mult: Number(rates.totalLtMult.toFixed(4)),
      troc_khi_mult: Number(rates.trocKhiMult.toFixed(6)),
      wish_troc_khi_mult: Number(rates.wishTrocKhiMult.toFixed(6)),
      wish_dong_phu_reduce_pct: Number(rates.wishDongPhuReducePct || 0),
      wish_server_rain_reduce_pct: Number(rates.wishServerRainReducePct || 0),
      meridian_shield_charges: Number(profile.meridian_shield_charges || 0),
      unclaimed_lt: Number(profile.unclaimed_lt || 0),
      unclaimed_items: bufferedItems,
      rentals: activeRentals,
      active_linh_trieu_chamber_id: linhTrieu.chamberId,
      title: `${em(bannerChamber.emoji_key)} ĐỘNG PHỦ TIÊN KHÍ — TỌA THIỀN & TỤ BẢO BỒN`,
      description: lines.join('\n'),
      color: '#10b981',
      image_url: publicAssetUrl(bannerChamber.file),
    };
  });
}

/**
 * Rent or extend a Động Phủ (`18,000 LT * weeks`, max `now + 28 days`).
 */
export async function rentDongPhu(userId, chamberId, weeks = 1, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  }
  const chamber = resolveChamberInput(chamberId);
  if (!chamber) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_CHAMBER',
      message: 'Không tìm thấy Động Phủ hợp lệ (nhập `dp_1_thanh_van` .. `dp_8_thai_hu` hoặc `1..8`).',
    };
  }
  const parsedWeeks = parsePositiveSafeInt(weeks ?? 1, { min: 1, max: 4 });
  if (parsedWeeks === null) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_WEEKS',
      message: 'Số tuần thuê phải là số nguyên từ `1` đến `4` tuần.',
    };
  }

  const db = getDb(opts);
  if (!db) {
    return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };
  }

  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const lt = em('su_linhthach');

  const chamberCid = resolveChamberChannelId(chamber.chamber_id);

  if (uid === FUYUMI_USER_ID) {
    const desc = [
      `• **Động Phủ:** ${em(chamber.emoji_key)} **${chamber.name}** (\`${chamber.chamber_id}\`)`,
      '• **Đặc Quyền Tối Cao:** Chủ nhân sở hữu vĩnh viễn toàn bộ **8/8 Động Phủ** (`0 LT`).',
      ...(chamberCid
        ? [`• **Vào Kênh Thoại Ngay (1 Chạm):** Bấm trực tiếp vào <#${chamberCid}> để bắt đầu tọa thiền tích Linh Thạch & Đặc sản *(nếu cột kênh trái chưa hiện, tích **Hiển thị tất cả kênh** ở menu tên Server)*!`]
        : []),
    ].join('\n');
    return {
      success: true,
      status: 200,
      complimentary: true,
      chamber_id: chamber.chamber_id,
      channel_id: chamberCid,
      chamber_name: chamber.name,
      weeks: parsedWeeks,
      cost_lt: 0,
      title: `${em(chamber.emoji_key)} ĐẶC QUYỀN ĐỘNG PHỦ VĨNH VIỄN`,
      description: desc,
      message: desc,
      image_url: publicAssetUrl(chamber.file),
    };
  }

  return withGlobalUserLock(uid, async () => {
    const { data: existing } = await db
      .from('user_dong_phu_rentals')
      .select('*')
      .eq('user_id', uid)
      .eq('chamber_id', chamber.chamber_id)
      .maybeSingle();

    const activeExisting = existing?.expires_at && Date.parse(existing.expires_at) > nowMs;
    const baseMs = activeExisting ? Date.parse(existing.expires_at) : nowMs;
    const addedMs = parsedWeeks * DONG_PHU_CONSTANTS.RENT_DAYS * 86400_000;
    const nextExpiresMs = baseMs + addedMs;
    const maxAllowedMs = nowMs + DONG_PHU_CONSTANTS.MAX_RENT_ACCUMULATED_DAYS * 86400_000;

    if (nextExpiresMs > maxAllowedMs + 1000) {
      const msg = [
        `• **Động Phủ:** ${em(chamber.emoji_key)} **${chamber.name}**`,
        `• **Giới Hạn Tích Lũy:** Thời hạn thuê cộng dồn không thể vượt quá **${DONG_PHU_CONSTANTS.MAX_RENT_ACCUMULATED_DAYS} ngày** *(Hiện còn **${formatRemainingDurationVi(existing?.expires_at, nowMs)}**)*!`,
      ].join('\n');
      return {
        success: false,
        status: 400,
        error: 'RENT_CAP_EXCEEDED',
        chamber_id: chamber.chamber_id,
        title: `${uiEm('ui_warn')} VƯỢT TRẦN THỜI HẠN THUÊ 28 NGÀY`,
        description: msg,
        message: msg,
      };
    }

    const costLt = DONG_PHU_CONSTANTS.RENT_PRICE_LT * parsedWeeks;
    const ltRes = await adjustUserLinhThachAtomic(uid, -costLt, { client: db });
    if (!ltRes?.ok) {
      const msg = ltRes?.error === 'INSUFFICIENT_LT'
        ? `• **Chi Phí Cần Thiết:** **${costLt.toLocaleString('vi-VN')}** ${lt} cho **${parsedWeeks * 7} ngày** thuê ${em(chamber.emoji_key)} **${chamber.name}** *(Số dư hiện tại không đủ)*!`
        : '• **Lỗi Giao Dịch:** Không thể khấu trừ Linh Thạch lúc này, vui lòng thử lại.';
      return {
        success: false,
        status: 400,
        error: ltRes?.error || 'RENT_PAYMENT_FAILED',
        cost_lt: costLt,
        title: `${uiEm('ui_warn')} CHƯA ĐỦ LINH THẠCH THUÊ ĐỘNG PHỦ`,
        description: msg,
        message: msg,
      };
    }

    const nextExpiresIso = new Date(nextExpiresMs).toISOString();
    const { error: writeErr } = await db
      .from('user_dong_phu_rentals')
      .upsert(
        {
          user_id: uid,
          chamber_id: chamber.chamber_id,
          expires_at: nextExpiresIso,
          rented_at: activeExisting ? (existing.rented_at || nowIso) : nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'user_id,chamber_id' },
      );

    if (writeErr) {
      await adjustUserLinhThachAtomic(uid, costLt, { client: db }).catch(() => {});
      return {
        success: false,
        status: 500,
        error: 'RENTAL_SAVE_FAILED',
        message: 'Không thể lưu hợp đồng thuê Động Phủ — đã hoàn lại Linh Thạch.',
      };
    }

    const profile = await fetchOrInitProfile(db, uid, nowIso);
    const isLockoutActive = uid !== FUYUMI_USER_ID && isFutureTimestamp(profile.lockout_until, nowMs);
    let promotedSession = false;
    if (
      profile.active_chamber_id === chamber.chamber_id
      && ['observer', 'patrol'].includes(profile.session_mode)
      && !isLockoutActive
    ) {
      applyOffVoiceDecayInPlace(profile, now);
      if (Number(profile.troc_khi_pct || 0) >= 100) {
        profile.troc_khi_pct = 99;
      }
      profile.session_mode = 'cultivating';
      profile.session_started_at = nowIso;
      profile.last_settled_at = nowIso;
      profile.troc_khi_updated_at = nowIso;
      profile.continuous_minutes = 0;
      profile.pending_overflow_kick = false;
      profile.pending_overflow_at = null;
      markVoiceVerified(uid, nowMs);
      await persistProfile(db, profile, nowIso);
      promotedSession = true;
    }

    const totalDays = Number(((nextExpiresMs - nowMs) / 86400_000).toFixed(1));
    const desc = [
      `• **Động Phủ Khai Mở:** ${em(chamber.emoji_key)} **${chamber.name}** (\`${chamber.chamber_id}\` • *${chamber.groupLabel}*)`,
      `• **Chi Phí & Thời Hạn:** **-${costLt.toLocaleString('vi-VN')}** ${lt} *(+**${parsedWeeks * 7} ngày** • Tổng hiệu lực còn **${totalDays} ngày**)*`,
      `• **Sản Lượng & Nguyên Tố:** **${chamber.rateFirst8h} LT/giờ** *(0–8h)* → **${chamber.rateAfter8h} LT/giờ** *(>8h)* • Hệ ${chamber.elements.map((el) => `${elementEmoji(el)} **${el}**`).join(' • ')}`,
      ...(promotedSession
        ? ['• **Kích Hoạt Tọa Thiền Tức Thì:** Phiên Quan Sát / Tuần Tra hiện tại đã tự động chuyển sang **Đang Tu Luyện** ngay trong kênh thoại!']
        : (chamberCid
          ? [`• **Vào Kênh Thoại Ngay (1 Chạm):** Bấm trực tiếp vào <#${chamberCid}> để bắt đầu tọa thiền tích Linh Thạch & Đặc sản *(nếu cột kênh trái chưa hiện, tích **Hiển thị tất cả kênh** ở menu tên Server)*!`]
          : [])),
    ].join('\n');

    return {
      success: true,
      status: 200,
      chamber_id: chamber.chamber_id,
      channel_id: chamberCid,
      chamber_name: chamber.name,
      weeks: parsedWeeks,
      added_days: parsedWeeks * DONG_PHU_CONSTANTS.RENT_DAYS,
      cost_lt: costLt,
      new_balance: ltRes.newBalance,
      expires_at: nextExpiresIso,
      promoted_session: promotedSession,
      session_mode: profile.session_mode,
      title: `${em(chamber.emoji_key)} KHAI MỞ ĐỘNG PHỦ TIÊN KHÍ THÀNH CÔNG`,
      description: desc,
      message: desc,
      color: '#10b981',
      image_url: publicAssetUrl(chamber.file),
    };
  });
}

/**
 * Switch an active Động Phủ rental to another unrented chamber for `3,000 LT`, preserving `expires_at`.
 */
export async function switchDongPhuRental(userId, fromChamberId, toChamberId, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  }
  const fromCh = resolveChamberInput(fromChamberId);
  const toCh = resolveChamberInput(toChamberId);
  if (!fromCh || !toCh) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_CHAMBER',
      message: 'Vui lòng chọn đúng Động Phủ gốc và Động Phủ đích cần chuyển.',
    };
  }
  if (fromCh.chamber_id === toCh.chamber_id) {
    return {
      success: false,
      status: 400,
      error: 'SAME_CHAMBER',
      message: 'Động Phủ đích trùng với Động Phủ hiện tại.',
    };
  }

  const db = getDb(opts);
  if (!db) {
    return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };
  }

  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const lt = em('su_linhthach');

  const toCid = resolveChamberChannelId(toCh.chamber_id);

  if (uid === FUYUMI_USER_ID) {
    const desc = [
      `• **Đặc Quyền Tối Cao:** Chủ nhân đã sở hữu vĩnh viễn cả **8/8 Động Phủ**, có thể tự do tọa thiền tại ${em(toCh.emoji_key)} **${toCh.name}** mà không tốn phí chuyển phòng.`,
      ...(toCid
        ? [`• **Vào Phòng Mới Ngay (1 Chạm):** Bấm trực tiếp vào <#${toCid}> để tiếp tục tọa thiền *(nếu cột kênh trái chưa hiện, tích **Hiển thị tất cả kênh** ở menu tên Server)*!`]
        : []),
    ].join('\n');
    return {
      success: true,
      status: 200,
      complimentary: true,
      from_chamber_id: fromCh.chamber_id,
      to_chamber_id: toCh.chamber_id,
      to_channel_id: toCid,
      fee_lt: 0,
      title: `${em(toCh.emoji_key)} ĐẶC QUYỀN ĐỘNG PHỦ TỐI CAO`,
      description: desc,
      message: desc,
    };
  }

  return withGlobalUserLock(uid, async () => {
    const { data: rentals } = await db
      .from('user_dong_phu_rentals')
      .select('*')
      .eq('user_id', uid);

    const list = Array.isArray(rentals) ? rentals : [];
    const fromRental = list.find(
      (r) => r.chamber_id === fromCh.chamber_id && r.expires_at && Date.parse(r.expires_at) > nowMs,
    );
    if (!fromRental) {
      return {
        success: false,
        status: 400,
        error: 'SOURCE_RENTAL_NOT_ACTIVE',
        message: `• **Chưa Thuê Phòng Gốc:** Bạn hiện không có hợp đồng thuê còn hạn tại ${em(fromCh.emoji_key)} **${fromCh.name}**!`,
      };
    }

    const toRental = list.find(
      (r) => r.chamber_id === toCh.chamber_id && r.expires_at && Date.parse(r.expires_at) > nowMs,
    );
    if (toRental) {
      return {
        success: false,
        status: 409,
        error: 'TARGET_ALREADY_RENTED',
        message: `• **Đã Thuê Phòng Đích:** Bạn đã đang thuê ${em(toCh.emoji_key)} **${toCh.name}** song song rồi, không cần chuyển đổi!`,
      };
    }

    const feeLt = DONG_PHU_CONSTANTS.SWITCH_FEE_LT;
    const ltRes = await adjustUserLinhThachAtomic(uid, -feeLt, { client: db });
    if (!ltRes?.ok) {
      return {
        success: false,
        status: 400,
        error: ltRes?.error || 'INSUFFICIENT_LT',
        message: `• **Thiếu Phí Chuyển Phòng:** Cần **${feeLt.toLocaleString('vi-VN')}** ${lt} để chuyển hợp đồng sang ${em(toCh.emoji_key)} **${toCh.name}**.`,
      };
    }

    const { error: delErr } = await db
      .from('user_dong_phu_rentals')
      .delete()
      .eq('user_id', uid)
      .eq('chamber_id', fromCh.chamber_id);

    if (delErr) {
      await adjustUserLinhThachAtomic(uid, feeLt, { client: db }).catch(() => {});
      return {
        success: false,
        status: 500,
        error: 'SWITCH_DELETE_FAILED',
        message: 'Không thể hủy hợp đồng Động Phủ cũ lúc này — đã hoàn lại Linh Thạch.',
      };
    }

    const { error: insErr } = await db
      .from('user_dong_phu_rentals')
      .upsert(
        {
          user_id: uid,
          chamber_id: toCh.chamber_id,
          expires_at: fromRental.expires_at,
          rented_at: fromRental.rented_at || nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'user_id,chamber_id' },
      );

    if (insErr) {
      try {
        await db.from('user_dong_phu_rentals').upsert(fromRental, { onConflict: 'user_id,chamber_id' });
      } catch (restoreErr) {
        console.error('[DongPhu] CRITICAL failed to restore old rental on switch failure:', uid, restoreErr?.message || restoreErr);
      }
      await adjustUserLinhThachAtomic(uid, feeLt, { client: db }).catch(() => {});
      return {
        success: false,
        status: 500,
        error: 'SWITCH_SAVE_FAILED',
        message: 'Không thể hoàn tất chuyển đổi Động Phủ — đã khôi phục phòng cũ và hoàn lại Linh Thạch.',
      };
    }

    const [profile, { activePet }] = await Promise.all([
      fetchOrInitProfile(db, uid, nowIso),
      fetchActivePetForUser(db, uid),
    ]);

    let wasInOldChamber = false;
    let vacatedTransition = null;
    let promotedSession = false;

    if (profile.active_chamber_id === fromCh.chamber_id) {
      wasInOldChamber = true;
      let overflowSettled = null;
      if (profile.session_mode === 'cultivating') {
        overflowSettled = await enforceTauHoaOverflowIfTriggered({ db, uid, profile, activePet, now });
        if (!overflowSettled.triggered || overflowSettled.action === 'shield_saved') {
          if (!overflowSettled.triggered) {
            await settleActiveCultivationInPlace({
              db,
              uid,
              profile,
              activePet,
              now,
              preventExact100: true,
            });
          }
          profile.last_left_chamber_id = fromCh.chamber_id;
          profile.last_left_at = nowIso;
        }
      }
      if (overflowSettled?.action !== 'kicked_overflow') {
        profile.pending_overflow_kick = false;
        profile.pending_overflow_at = null;
        profile.continuous_minutes = 0;
        clearVoiceVerified(uid);

        if (uid === SERVER_OWNER_USER_ID) {
          profile.session_mode = 'observer';
          vacatedTransition = 'observer';
        } else if (isStaffPatrolEligible(opts)) {
          profile.session_mode = 'patrol';
          vacatedTransition = 'patrol';
        } else {
          profile.active_chamber_id = null;
          profile.active_channel_id = null;
          profile.session_mode = 'idle';
          vacatedTransition = 'closed';
        }
      } else {
        vacatedTransition = 'kicked_overflow';
      }
      await persistProfile(db, profile, nowIso);
    } else if (
      profile.active_chamber_id === toCh.chamber_id
      && ['observer', 'patrol'].includes(profile.session_mode)
      && !(uid !== FUYUMI_USER_ID && isFutureTimestamp(profile.lockout_until, nowMs))
    ) {
      applyOffVoiceDecayInPlace(profile, now);
      if (Number(profile.troc_khi_pct || 0) >= 100) {
        profile.troc_khi_pct = 99;
      }
      profile.session_mode = 'cultivating';
      profile.session_started_at = nowIso;
      profile.last_settled_at = nowIso;
      profile.troc_khi_updated_at = nowIso;
      profile.continuous_minutes = 0;
      profile.pending_overflow_kick = false;
      profile.pending_overflow_at = null;
      markVoiceVerified(uid, nowMs);
      await persistProfile(db, profile, nowIso);
      promotedSession = true;
    }

    const sessionNoteLines = [];
    if (vacatedTransition === 'observer') {
      sessionNoteLines.push(
        '• **Tất Toán & Chuyển Chế Độ:** Đã chốt sạch Linh Thạch & Đặc sản tại phòng cũ vào Tụ Bảo Bồn và chuyển sang chế độ **Quan Sát**; hãy chuyển sang kênh thoại phòng mới để tiếp tục tọa thiền.',
      );
    } else if (vacatedTransition === 'patrol') {
      sessionNoteLines.push(
        '• **Tất Toán & Chuyển Chế Độ:** Đã chốt sạch Linh Thạch & Đặc sản tại phòng cũ vào Tụ Bảo Bồn và chuyển sang chế độ **Tuần Tra**; hãy chuyển sang kênh thoại phòng mới để tiếp tục tọa thiền.',
      );
    } else if (wasInOldChamber) {
      sessionNoteLines.push(
        '• **Tất Toán & Đóng Phiên Phòng Cũ:** Đã chốt sạch Linh Thạch & Đặc sản tại phòng cũ vào Tụ Bảo Bồn và đóng phiên tu luyện phòng cũ — vui lòng chuyển sang kênh thoại Động Phủ mới để tiếp tục tọa thiền!',
      );
    } else if (promotedSession) {
      sessionNoteLines.push(
        '• **Kích Hoạt Tọa Thiền Tức Thì:** Phiên Quan Sát / Tuần Tra tại phòng đích đã tự động chuyển sang **Đang Tu Luyện** ngay trong kênh thoại!',
      );
    }

    const desc = [
      `• **Chuyển Đổi Hợp Đồng:** ${em(fromCh.emoji_key)} **${fromCh.name}** → ${em(toCh.emoji_key)} **${toCh.name}**`,
      `• **Phí Chuyển & Thời Hạn:** **-${feeLt.toLocaleString('vi-VN')}** ${lt} • Giữ nguyên thời hạn còn **${formatRemainingDurationVi(fromRental.expires_at, nowMs)}**`,
      ...sessionNoteLines,
      ...(!promotedSession && toCid
        ? [`• **Vào Phòng Mới Ngay (1 Chạm):** Bấm trực tiếp vào <#${toCid}> để tiếp tục tọa thiền *(nếu cột kênh trái chưa hiện, tích **Hiển thị tất cả kênh** ở menu tên Server)*!`]
        : []),
    ].join('\n');

    return {
      success: true,
      status: 200,
      from_chamber_id: fromCh.chamber_id,
      to_chamber_id: toCh.chamber_id,
      to_channel_id: toCid,
      fee_lt: feeLt,
      expires_at: fromRental.expires_at,
      was_in_old_chamber: wasInOldChamber,
      vacated_transition: vacatedTransition,
      promoted_session: promotedSession,
      session_mode: profile.session_mode,
      kick_voice: vacatedTransition === 'closed',
      new_balance: ltRes.newBalance,
      title: `${em(toCh.emoji_key)} CHUYỂN ĐỔI ĐỘNG PHỦ THÀNH CÔNG`,
      description: desc,
      message: desc,
      color: '#10b981',
      image_url: publicAssetUrl(toCh.file),
    };
  });
}

/**
 * Harvest buffered `unclaimed_lt` & `unclaimed_items_json`, preserving any overflow items that hit inventory `max_stack`.
 */
export async function harvestDongPhu(userId, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  }
  const db = getDb(opts);
  if (!db) {
    return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };
  }

  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const lt = em('su_linhthach');

  return withGlobalUserLock(uid, async () => {
    const [profile, { activePet }] = await Promise.all([
      fetchOrInitProfile(db, uid, nowIso),
      fetchActivePetForUser(db, uid),
    ]);

    if (profile.active_chamber_id && profile.session_mode === 'cultivating') {
      const prevMs = profile.last_settled_at ? Date.parse(profile.last_settled_at) : nowMs;
      const rawDelta = Number.isFinite(prevMs) && nowMs > prevMs ? (nowMs - prevMs) / 60_000 : 0;
      const { unverifiedMin } = computeUnverifiedVoiceMinutes(uid, profile, nowMs);
      const projRates = await computeCultivationRates({
        db,
        uid,
        profile,
        activePet,
        chamber: DONG_PHU_BY_ID[profile.active_chamber_id] || null,
        now,
      });
      const wouldOverflow = uid !== FUYUMI_USER_ID
        && (Number(profile.troc_khi_pct || 0) + rawDelta * projRates.ratePctPerMin >= 100 - 1e-9);
      if (
        !profile.pending_overflow_kick
        && !wouldOverflow
        && (uid === FUYUMI_USER_ID || unverifiedMin < GHOST_VERIFY_INTERVAL_MINUTES - 1e-9)
      ) {
        await settleActiveCultivationInPlace({
          db,
          uid,
          profile,
          activePet,
          now,
          preventExact100: true,
        });
      }
    } else {
      applyOffVoiceDecayInPlace(profile, now);
    }

    const pendingLt = Math.max(0, Math.floor(Number(profile.unclaimed_lt || 0)));
    const pendingItems = normalizeBufferedItems(profile.unclaimed_items_json);

    if (pendingLt <= 0 && pendingItems.length === 0) {
      await persistProfile(db, profile, nowIso);
      const msg = '• **Tụ Bảo Bồn Trống:** Hiện chưa có Linh Thạch hay Đặc sản nào tích lũy để thu hoạch.';
      return {
        success: false,
        status: 400,
        error: 'NOTHING_TO_HARVEST',
        harvested_lt: 0,
        granted_items: [],
        kept_overflow_items: [],
        title: `${uiEm('ui_info')} TỤ BẢO BỒN CHƯA CÓ THU HOẠCH`,
        description: msg,
        message: msg,
      };
    }

    // Zero unclaimed_lt & unclaimed_items_json via Write-Ahead Optimistic CAS FIRST to eliminate dual-node double-claim
    const prevUpdatedAt = profile.updated_at ?? null;
    const prevProfileSnapshot = {
      ...profile,
      unclaimed_items_json: normalizeBufferedItems(profile.unclaimed_items_json),
    };
    const prevTotalHarvestedLt = Math.max(0, Number(profile.total_harvested_lt || 0));
    profile.unclaimed_lt = 0;
    profile.unclaimed_items_json = [];
    profile.total_harvested_lt = prevTotalHarvestedLt + pendingLt;

    let committedUpdatedAt = null;
    try {
      const casRes = await commitProfileCas(db, profile, { prevUpdatedAt, nowIso });
      if (!casRes.ok) {
        Object.assign(profile, prevProfileSnapshot);
        return {
          success: false,
          status: 409,
          error: 'CONCURRENT_STATE_CONFLICT',
          message: 'Tụ Bảo Bồn vừa được cập nhật ở phiên khác, vui lòng thử thu hoạch lại!',
        };
      }
      committedUpdatedAt = casRes.payload.updated_at;
    } catch (zeroErr) {
      Object.assign(profile, prevProfileSnapshot);
      return {
        success: false,
        status: 500,
        error: 'HARVEST_PROFILE_ZERO_FAILED',
        message: zeroErr?.message || 'Không thể cập nhật Tụ Bảo Bồn lúc này, tài sản vẫn được bảo toàn nguyên vẹn.',
      };
    }

    let harvestedLt = 0;
    let newBalance = null;
    if (pendingLt > 0) {
      const ltRes = await adjustUserLinhThachAtomic(uid, pendingLt, { client: db });
      if (!ltRes?.ok) {
        if (!isAmbiguousNetworkError(ltRes?.error)) {
          Object.assign(profile, prevProfileSnapshot);
          await restoreProfileSafe(db, prevProfileSnapshot, committedUpdatedAt);
        } else {
          console.error('[DongPhu] CRITICAL ambiguous LT timeout after harvest CAS commit — NOT reverting unclaimed_lt:', uid, pendingLt, ltRes?.error);
        }
        return {
          success: false,
          status: 500,
          error: ltRes?.error || 'HARVEST_LT_FAILED',
          message: 'Không thể nhận Linh Thạch từ Tụ Bảo Bồn lúc này, tài sản vẫn được bảo toàn nguyên vẹn.',
        };
      }
      harvestedLt = pendingLt;
      newBalance = ltRes.newBalance;
    }

    const grantedItems = [];
    const keptOverflowItems = [];
    for (const entry of pendingItems) {
      const grantRes = await grantInventoryItemCapped(db, uid, entry.item_id, entry.qty);
      const grantedQty = grantRes?.ok ? Math.max(0, Number(grantRes.grantedQty || 0)) : 0;
      if (grantedQty > 0) {
        grantedItems.push({ item_id: entry.item_id, qty: grantedQty });
      }
      const rem = Math.max(0, entry.qty - grantedQty);
      if (rem > 0) {
        keptOverflowItems.push({ item_id: entry.item_id, qty: rem });
      }
    }

    if (keptOverflowItems.length > 0) {
      profile.unclaimed_items_json = keptOverflowItems;
      await persistProfile(db, profile, nowIso);
    }
    if (grantedItems.length > 0) {
      invalidateInventoryCache(uid);
    }

    const lines = [
      `• **Linh Thạch Thu Hoạch:** **+${harvestedLt.toLocaleString('vi-VN')}** ${lt}${newBalance !== null ? ` *(Số dư: **${Number(newBalance).toLocaleString('vi-VN')}** ${lt})*` : ''}`,
    ];
    if (grantedItems.length > 0) {
      lines.push(
        `• **Đặc Sản Nhận Về Túi:** ${grantedItems.map((it) => `${itemEmoji(it.item_id)} **${ALL_CONSUMABLE_BY_ID[it.item_id]?.name || it.item_id}** \`x${it.qty}\``).join(' • ')}`,
      );
    }
    if (keptOverflowItems.length > 0) {
      lines.push(
        `• **Bảo Lưu Chạm Trần Túi Đồ:** ${keptOverflowItems.map((it) => `${itemEmoji(it.item_id)} **${ALL_CONSUMABLE_BY_ID[it.item_id]?.name || it.item_id}** \`x${it.qty}\``).join(' • ')} *(vẫn giữ an toàn trong Tụ Bảo Bồn)*`,
      );
    }

    const desc = lines.join('\n');
    return {
      success: true,
      status: 200,
      harvested_lt: harvestedLt,
      new_balance: newBalance,
      granted_items: grantedItems,
      kept_overflow_items: keptOverflowItems,
      title: `${em('su_chest')} THU HOẠCH TỤ BẢO BỒN ĐỘNG PHỦ`,
      description: desc,
      message: desc,
      color: '#10b981',
    };
  });
}

/**
 * Consume 1x `potion_dp_*` Linh Dược Động Phủ atomically (wired into `/dongphu` & `/use`).
 */
export async function useDongPhuPotion(userId, itemId, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  }
  const cleanItemId = String(itemId || '').trim().toLowerCase();
  const potion = DONG_PHU_POTION_BY_ID[cleanItemId];
  if (!potion) {
    return {
      success: false,
      status: 404,
      error: 'POTION_NOT_FOUND',
      message: `Không tìm thấy Linh Dược Động Phủ \`${itemId}\`.`,
    };
  }

  const db = getDb(opts);
  if (!db) {
    return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };
  }

  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  return withGlobalUserLock(uid, async () => {
    const [profile, { activePet }] = await Promise.all([
      fetchOrInitProfile(db, uid, nowIso),
      fetchActivePetForUser(db, uid),
    ]);

    let potionOverflowRes = { triggered: false, action: null };
    if (profile.active_chamber_id && profile.session_mode === 'cultivating') {
      // Enforce 100% Trọc Khí Tẩu Hỏa settlement BEFORE any potion can vent or clear pending_overflow_kick!
      potionOverflowRes = await enforceTauHoaOverflowIfTriggered({ db, uid, profile, activePet, now });
      if (!potionOverflowRes.triggered) {
        const { unverifiedMin } = computeUnverifiedVoiceMinutes(uid, profile, nowMs);
        if (!profile.pending_overflow_kick && (uid === FUYUMI_USER_ID || unverifiedMin < GHOST_VERIFY_INTERVAL_MINUTES - 1e-9)) {
          await settleActiveCultivationInPlace({
            db,
            uid,
            profile,
            activePet,
            now,
            preventExact100: true,
          });
        }
      } else {
        await persistProfile(db, profile, nowIso);
      }
    } else {
      applyOffVoiceDecayInPlace(profile, now);
    }

    if (potionOverflowRes.action === 'kicked_overflow' && potion.effect_kind !== 'nirvana_cleanse') {
      const msg = `• **Tẩu Hỏa Nhập Ma Đã Bạo Phát:** Trọc Khí đã chạm \`100%\` trước khi uống Linh Dược — Phản Phệ đã giáng xuống *(đốt \`${potionOverflowRes.burned_lt.toLocaleString('vi-VN')} LT\`, khóa phòng 30 phút)*! Bình **${potion.name}** **chưa bị tiêu hao**; hãy dùng **Tịnh Thế Niết Bàn Đan** để giải Phản Phệ nếu cần.`;
      return {
        success: false,
        status: 409,
        error: 'TAU_HOA_OVERFLOW_TRIGGERED',
        action: 'kicked_overflow',
        burned_lt: potionOverflowRes.burned_lt,
        troc_khi_pct: Number(profile.troc_khi_pct || 40),
        lockout_until: profile.lockout_until,
        title: `${uiEm('ui_warn')} TẨU HỎA NHẬP MA ĐÃ BẠO PHÁT`,
        description: msg,
        message: msg,
      };
    }

    // Reject BEFORE consuming inventory if Meridian Shield is already active (1/1)
    if (potion.effect_kind === 'meridian_shield' && Number(profile.meridian_shield_charges || 0) >= 1) {
      await persistProfile(db, profile, nowIso);
      const msg = `• **Khiên Đã Bật Sẵn:** Bạn đã có **1/1 tầng** ${em('potion_dp_meridian_shield')} **Hộ Mạch Linh Dịch** đang hộ thể — bình thuốc **chưa bị tiêu hao**!`;
      return {
        success: false,
        status: 409,
        error: 'SHIELD_ALREADY_ACTIVE',
        item_id: potion.item_id,
        meridian_shield_charges: Number(profile.meridian_shield_charges || 1),
        title: `${uiEm('ui_info')} KHIÊN HỘ MẠCH ĐÃ KÍCH HOẠT SẴN`,
        description: msg,
        message: msg,
      };
    }

    const invRes = await adjustInventoryQtyAtomic(uid, potion.item_id, 'consumable', -1, null, { client: db });
    if (!invRes?.ok) {
      const msg = `• **Thiếu Linh Dược:** Bạn chưa có ${em(potion.item_id)} **${potion.name}** trong túi đồ! Hãy ghé Quầy 8 **Linh Dược** tại \`/shop\` để mua.`;
      return {
        success: false,
        status: 400,
        error: 'NO_POTION_IN_INVENTORY',
        item_id: potion.item_id,
        title: `${uiEm('ui_warn')} CHƯA CÓ LINH DƯỢC TRONG TÚI`,
        description: msg,
        message: msg,
      };
    }

    const prevTrocKhi = Number(profile.troc_khi_pct || 0);
    let effectLine = '';

    if (potion.effect_kind === 'vent_instant') {
      const vent = Number(potion.vent_pct || 25);
      profile.troc_khi_pct = Math.max(0, Number((prevTrocKhi - vent).toFixed(6)));
      profile.troc_khi_updated_at = nowIso;
      // Never clear pending_overflow_kick when already flagged for unverified voice/overflow reconciliation
      effectLine = `• **Tịnh Hóa Kinh Mạch:** Trọc Khí \`${prevTrocKhi.toFixed(1)}%\` → **\`${profile.troc_khi_pct.toFixed(1)}%\`** *(Xả **-${vent}%**)*`;
    } else if (potion.effect_kind === 'nirvana_cleanse') {
      profile.troc_khi_pct = 0;
      profile.troc_khi_updated_at = nowIso;
      profile.reflection_debuff_until = null;
      profile.lockout_until = null;
      profile.pending_overflow_kick = false;
      profile.pending_overflow_at = null;
      effectLine = `• **Định Thần Tối Thượng:** Trọc Khí \`${prevTrocKhi.toFixed(1)}%\` → **\`0.0%\`** • Đã hóa giải sạch **Phản Phệ -15% Luck** và gỡ **Khóa phòng 30 phút**!`;
    } else if (potion.effect_kind === 'slow_aura') {
      const baseMs = isFutureTimestamp(profile.slow_aura_until, nowMs) ? Date.parse(profile.slow_aura_until) : nowMs;
      const nextMs = Math.min(
        nowMs + Number(potion.max_hours || 12) * 3600_000,
        baseMs + Number(potion.duration_hours || 4) * 3600_000,
      );
      profile.slow_aura_until = new Date(nextMs).toISOString();
      effectLine = `• **Ổn Định Chu Thiên:** Giảm **-30% tốc độ tích tụ Trọc Khí** *(Tổng hiệu lực còn **${formatRemainingDurationVi(profile.slow_aura_until, nowMs)}** / tối đa 12g)*`;
    } else if (potion.effect_kind === 'meridian_shield') {
      profile.meridian_shield_charges = 1;
      effectLine = '• **Khiên Hộ Mạch (`1/1`):** Tự động chặn **Tẩu Hỏa Nhập Ma** khi chạm `100%` Trọc Khí và kéo Trọc Khí về **`75%`**!';
    } else if (potion.effect_kind === 'overdrive') {
      const baseMs = isFutureTimestamp(profile.overdrive_until, nowMs) ? Date.parse(profile.overdrive_until) : nowMs;
      const nextMs = Math.min(
        nowMs + Number(potion.max_hours || 9) * 3600_000,
        baseMs + Number(potion.duration_hours || 3) * 3600_000,
      );
      profile.overdrive_until = new Date(nextMs).toISOString();
      effectLine = `• **Bạo Khí Bứt Phá:** Tăng **+20% tốc độ Linh Thạch** vượt trần cộng hưởng miễn phí, đổi lại **+25% tốc độ Trọc Khí** *(Tổng hiệu lực còn **${formatRemainingDurationVi(profile.overdrive_until, nowMs)}** / tối đa 9g)*`;
    }

    try {
      await persistProfile(db, profile, nowIso);
    } catch (saveErr) {
      await adjustInventoryQtyAtomic(uid, potion.item_id, 'consumable', 1, null, { client: db }).catch(() => {});
      return {
        success: false,
        status: 500,
        error: 'POTION_APPLY_FAILED',
        message: saveErr?.message || 'Không thể kích hoạt Linh Dược lúc này — đã hoàn lại vật phẩm.',
      };
    }

    invalidateInventoryCache(uid);
    const desc = [
      `• **Linh Dược Sử Dụng:** ${em(potion.item_id)} **${potion.name}** *(Còn lại trong túi: \`x${Number(invRes.newQty ?? 0)}\`)*`,
      effectLine,
    ].join('\n');

    return {
      success: true,
      status: 200,
      item_id: potion.item_id,
      potion_name: potion.name,
      remaining_qty: Number(invRes.newQty ?? 0),
      troc_khi_pct: Number(profile.troc_khi_pct || 0),
      meridian_shield_charges: Number(profile.meridian_shield_charges || 0),
      slow_aura_until: profile.slow_aura_until,
      overdrive_until: profile.overdrive_until,
      reflection_debuff_until: profile.reflection_debuff_until,
      lockout_until: profile.lockout_until,
      title: `${em(potion.item_id)} SỬ DỤNG LINH DƯỢC — ${potion.name.toUpperCase()}`,
      description: desc,
      message: desc,
      color: '#10b981',
      image_url: publicAssetUrl(potion.file),
    };
  });
}

/**
 * Peer assistance `Truyền Công Đồng Đạo`:
 * Both active in same chamber, target Trọc Khí >= 15%, giver < 5/day & 60m CD, receiver < 3/day.
 * Target -10% Trọc Khí; giver +80 LT & +15 Pet Bond (if active pet available).
 */
export async function assistPeerTruyenCong(userId, targetUserId, opts = {}) {
  const uid = sanitizeUserId(userId);
  const targetUid = sanitizeUserId(targetUserId);
  if (!uid || !targetUid) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      message: 'Vui lòng chọn đúng đạo hữu cần Truyền Công.',
    };
  }
  if (uid === targetUid) {
    return {
      success: false,
      status: 400,
      error: 'CANNOT_ASSIST_SELF',
      message: 'Không thể tự Truyền Công cho chính mình! Hãy chọn một đồng đạo đang tọa thiền cùng phòng.',
    };
  }

  const db = getDb(opts);
  if (!db) {
    return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };
  }

  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const todayVn = getVnDateKeyLocal(now);

  return withGlobalUserLock([uid, targetUid], async () => {
    const [giverProfile, targetProfile, giverData, targetData] = await Promise.all([
      fetchOrInitProfile(db, uid, nowIso),
      fetchOrInitProfile(db, targetUid, nowIso),
      fetchActivePetForUser(db, uid),
      fetchActivePetForUser(db, targetUid),
    ]);

    if (!giverProfile.active_chamber_id || giverProfile.session_mode !== 'cultivating') {
      return {
        success: false,
        status: 400,
        error: 'GIVER_NOT_CULTIVATING',
        message: '• **Chưa Tọa Thiền:** Bạn phải đang trực tiếp tọa thiền trong Động Phủ mới có thể Truyền Công!',
      };
    }
    if (!targetProfile.active_chamber_id || targetProfile.session_mode !== 'cultivating') {
      return {
        success: false,
        status: 400,
        error: 'TARGET_NOT_CULTIVATING',
        message: '• **Đồng Đạo Chưa Tọa Thiền:** Đạo hữu mục tiêu hiện không tọa thiền trong Động Phủ.',
      };
    }
    if (giverProfile.active_chamber_id !== targetProfile.active_chamber_id) {
      return {
        success: false,
        status: 400,
        error: 'NOT_SAME_CHAMBER',
        message: '• **Khác Động Phủ:** Hai đạo hữu phải đang tọa thiền **cùng một phòng Động Phủ** mới có thể Truyền Công!',
      };
    }

    const giverWasSameDay = giverProfile.assist_date_vn === todayVn;
    const targetWasSameDay = targetProfile.assist_date_vn === todayVn;

    const givenToday = giverWasSameDay ? Number(giverProfile.assist_given_today || 0) : 0;
    if (givenToday >= DONG_PHU_CONSTANTS.ASSIST_GIVE_DAILY_MAX) {
      return {
        success: false,
        status: 400,
        error: 'ASSIST_GIVE_DAILY_LIMIT',
        message: `• **Hết Lượt Truyền Công:** Hôm nay bạn đã Truyền Công đủ **${DONG_PHU_CONSTANTS.ASSIST_GIVE_DAILY_MAX}/${DONG_PHU_CONSTANTS.ASSIST_GIVE_DAILY_MAX} lần** *(đặt lại lúc 00:00 UTC+7)*!`,
      };
    }

    if (giverProfile.last_assist_at) {
      const elapsedMin = (nowMs - Date.parse(giverProfile.last_assist_at)) / 60_000;
      if (Number.isFinite(elapsedMin) && elapsedMin < DONG_PHU_CONSTANTS.ASSIST_COOLDOWN_MINUTES) {
        const remMin = Math.max(1, Math.ceil(DONG_PHU_CONSTANTS.ASSIST_COOLDOWN_MINUTES - elapsedMin));
        return {
          success: false,
          status: 400,
          error: 'ASSIST_COOLDOWN',
          remaining_minutes: remMin,
          message: `• **Đang Điều Tức Chân Nguyên:** Vui lòng chờ thêm **${remMin} phút** trước lần Truyền Công kế tiếp *(hồi chiêu 60 phút)*.`,
        };
      }
    }

    const receivedToday = targetWasSameDay ? Number(targetProfile.assist_received_today || 0) : 0;
    if (receivedToday >= DONG_PHU_CONSTANTS.ASSIST_RECEIVE_DAILY_MAX) {
      return {
        success: false,
        status: 400,
        error: 'ASSIST_RECEIVE_DAILY_LIMIT',
        message: `• **Đồng Đạo Đã Đầy Lượt:** Đạo hữu này đã nhận tối đa **${DONG_PHU_CONSTANTS.ASSIST_RECEIVE_DAILY_MAX}/${DONG_PHU_CONSTANTS.ASSIST_RECEIVE_DAILY_MAX} lần** Truyền Công hôm nay!`,
      };
    }

    // Enforce 100% Trọc Khí Tẩu Hỏa settlement on target FIRST before peer assist can vent!
    const targetOverflowRes = await enforceTauHoaOverflowIfTriggered({
      db,
      uid: targetUid,
      profile: targetProfile,
      activePet: targetData.activePet,
      now,
    });
    if (targetOverflowRes.action === 'kicked_overflow') {
      await persistProfile(db, targetProfile, nowIso);
      return {
        success: false,
        status: 409,
        error: 'TARGET_TAU_HOA_OVERFLOW',
        action: 'kicked_overflow',
        message: '• **Đồng Đạo Đã Bạo Phát Tẩu Hỏa:** Trọc Khí của đồng đạo đã chạm `100%` trước khi kịp Truyền Công nên Phản Phệ đã giáng xuống!',
      };
    }

    // Settle target Trọc Khí up to now (only while within verified 30m window) before checking >= 15% threshold
    const { unverifiedMin: targetUnverifiedMin } = computeUnverifiedVoiceMinutes(targetUid, targetProfile, nowMs);
    if (
      !targetOverflowRes.triggered
      && !targetProfile.pending_overflow_kick
      && (targetUid === FUYUMI_USER_ID || targetUnverifiedMin < GHOST_VERIFY_INTERVAL_MINUTES - 1e-9)
    ) {
      await settleActiveCultivationInPlace({
        db,
        uid: targetUid,
        profile: targetProfile,
        activePet: targetData.activePet,
        now,
        preventExact100: true,
      });
    }

    const targetPrevTk = Number(targetProfile.troc_khi_pct || 0);
    if (targetPrevTk < DONG_PHU_CONSTANTS.ASSIST_MIN_TARGET_PCT) {
      await persistProfile(db, targetProfile, nowIso);
      return {
        success: false,
        status: 400,
        error: 'TARGET_TROC_KHI_TOO_LOW',
        target_troc_khi_pct: targetPrevTk,
        message: `• **Kinh Mạch Đồng Đạo Đang Sạch:** Trọc Khí của đồng đạo mới ở mức **\`${targetPrevTk.toFixed(1)}%\`** *(cần tối thiểu \`${DONG_PHU_CONSTANTS.ASSIST_MIN_TARGET_PCT}%\` để Truyền Công)*.`,
      };
    }

    const targetNextTk = Math.max(0, Number((targetPrevTk - DONG_PHU_CONSTANTS.ASSIST_REDUCE_PCT).toFixed(6)));
    targetProfile.troc_khi_pct = targetNextTk;
    targetProfile.troc_khi_updated_at = nowIso;
    targetProfile.assist_date_vn = todayVn;
    targetProfile.assist_received_today = receivedToday + 1;
    if (!targetWasSameDay) {
      targetProfile.assist_given_today = 0;
    }

    giverProfile.assist_date_vn = todayVn;
    giverProfile.assist_given_today = givenToday + 1;
    giverProfile.last_assist_at = nowIso;
    if (!giverWasSameDay) {
      giverProfile.assist_received_today = 0;
    }

    await Promise.all([
      persistProfile(db, targetProfile, nowIso),
      persistProfile(db, giverProfile, nowIso),
    ]);

    const rewardLt = DONG_PHU_CONSTANTS.ASSIST_REWARD_LT;
    const ltRes = await adjustUserLinhThachAtomic(uid, rewardLt, { client: db });

    let bondGranted = 0;
    const giverPet = giverData.activePet;
    if (giverPet && isPetAvailableForDongPhu(giverPet)) {
      const bondState = computeBondTierState(giverPet);
      const nextPoints = Math.min(bondState.maxPoints, bondState.points + DONG_PHU_CONSTANTS.ASSIST_REWARD_BOND);
      bondGranted = Math.max(0, nextPoints - bondState.points);
      if (bondGranted > 0) {
        const nextTierState = computeBondTierState(giverPet, nextPoints);
        await db
          .from('user_pets')
          .update({
            affection_points: nextPoints,
            affection_tier: nextTierState.tier,
          })
          .eq('pet_id', giverPet.pet_id);
      }
    }

    const ch = DONG_PHU_BY_ID[giverProfile.active_chamber_id];
    const lt = em('su_linhthach');
    const desc = [
      `• **Động Phủ Cộng Hưởng:** ${em(ch?.emoji_key || 'su_mountain')} **${ch?.name || giverProfile.active_chamber_id}**`,
      `• **Hộ Pháp Đồng Đạo:** Đã thanh lọc cho <@${targetUid}> từ \`${targetPrevTk.toFixed(1)}%\` → **\`${targetNextTk.toFixed(1)}% Trọc Khí\`** *(Nhận \`${targetProfile.assist_received_today}/3\` hôm nay)*`,
      `• **Phúc Báo Truyền Công:** **+${rewardLt}** ${lt}${bondGranted > 0 ? ` • **+${bondGranted} Điểm Thiện Cảm** cho **${giverPet.pet_name || giverPet.pet_type}**` : ''} *(Đã tặng \`${giverProfile.assist_given_today}/5\` hôm nay)*`,
    ].join('\n');

    return {
      success: true,
      status: 200,
      chamber_id: giverProfile.active_chamber_id,
      giver_id: uid,
      target_id: targetUid,
      target_prev_troc_khi_pct: targetPrevTk,
      target_troc_khi_pct: targetNextTk,
      reward_lt: rewardLt,
      reward_bond: bondGranted,
      new_balance: ltRes?.newBalance ?? null,
      assist_given_today: giverProfile.assist_given_today,
      target_assist_received_today: targetProfile.assist_received_today,
      title: `${em('su_sparkle')} TRUYỀN CÔNG ĐỒNG ĐẠO THÀNH CÔNG`,
      description: desc,
      message: desc,
      color: '#10b981',
    };
  });
}

/**
 * `/thutrieu` Minigame clear hook: settles current Trọc Khí, vents `-18%` (`>= 0`),
 * and extends `minigame_buff_until` by `+2h` (capped at `now + 6h`).
 */
export async function ventTrocKhiFromMinigame(
  userId,
  {
    ventPct = DONG_PHU_CONSTANTS.MINIGAME_VENT_PCT,
    buffHours = DONG_PHU_CONSTANTS.MINIGAME_BUFF_HOURS,
    now: rawNow,
    supabase: dbOverride,
  } = {},
) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  }
  const db = getDb({ supabase: dbOverride });
  if (!db) {
    return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };
  }

  const now = toNowDate(rawNow);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  return withGlobalUserLock(uid, async () => {
    const [profile, { activePet }] = await Promise.all([
      fetchOrInitProfile(db, uid, nowIso),
      fetchActivePetForUser(db, uid),
    ]);

    if (profile.active_chamber_id && profile.session_mode === 'cultivating') {
      const overflowRes = await enforceTauHoaOverflowIfTriggered({ db, uid, profile, activePet, now });
      if (!overflowRes.triggered) {
        const { unverifiedMin } = computeUnverifiedVoiceMinutes(uid, profile, nowMs);
        if (!profile.pending_overflow_kick && (uid === FUYUMI_USER_ID || unverifiedMin < GHOST_VERIFY_INTERVAL_MINUTES - 1e-9)) {
          await settleActiveCultivationInPlace({
            db,
            uid,
            profile,
            activePet,
            now,
            preventExact100: true,
          });
        }
      }
    } else {
      applyOffVoiceDecayInPlace(profile, now);
    }

    const prevTk = Number(profile.troc_khi_pct || 0);
    const safeVent = Math.max(0, Number(ventPct) || 0);
    const nextTk = Math.max(0, Number((prevTk - safeVent).toFixed(6)));
    profile.troc_khi_pct = nextTk;
    profile.troc_khi_updated_at = nowIso;

    const safeHours = Math.max(0, Number(buffHours) || 0);
    const baseMs = isFutureTimestamp(profile.minigame_buff_until, nowMs)
      ? Date.parse(profile.minigame_buff_until)
      : nowMs;
    const maxMs = nowMs + DONG_PHU_CONSTANTS.MINIGAME_BUFF_MAX_HOURS * 3600_000;
    const nextBuffMs = Math.min(maxMs, baseMs + safeHours * 3600_000);
    profile.minigame_buff_until = new Date(nextBuffMs).toISOString();

    await persistProfile(db, profile, nowIso);

    return {
      success: true,
      status: 200,
      user_id: uid,
      prev_troc_khi_pct: prevTk,
      troc_khi_pct: nextTk,
      vented_pct: Number((prevTk - nextTk).toFixed(4)),
      minigame_buff_until: profile.minigame_buff_until,
    };
  });
}

/**
 * `/uocnguyen` Thanh Khí Dưỡng Thần hook: xả ngay -18% Trọc Khí (tối thiểu 0%)
 * mà không gia hạn thêm `minigame_buff_until`.
 */
export async function ventTrocKhiInstantForWish(
  userId,
  {
    ventPct = 18,
    now: rawNow,
    supabase: dbOverride,
  } = {},
) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  }
  const db = getDb({ supabase: dbOverride });
  if (!db) {
    return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };
  }

  const now = toNowDate(rawNow);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  return withGlobalUserLock(uid, async () => {
    const [profile, { activePet }] = await Promise.all([
      fetchOrInitProfile(db, uid, nowIso),
      fetchActivePetForUser(db, uid),
    ]);

    if (profile.active_chamber_id && profile.session_mode === 'cultivating') {
      const overflowRes = await enforceTauHoaOverflowIfTriggered({ db, uid, profile, activePet, now });
      if (!overflowRes.triggered) {
        const { unverifiedMin } = computeUnverifiedVoiceMinutes(uid, profile, nowMs);
        if (!profile.pending_overflow_kick && (uid === FUYUMI_USER_ID || unverifiedMin < GHOST_VERIFY_INTERVAL_MINUTES - 1e-9)) {
          await settleActiveCultivationInPlace({
            db,
            uid,
            profile,
            activePet,
            now,
            preventExact100: true,
          });
        }
      }
    } else {
      applyOffVoiceDecayInPlace(profile, now);
    }

    const prevTk = Number(profile.troc_khi_pct || 0);
    const safeVent = Math.max(0, Number(ventPct) || 0);
    const nextTk = Math.max(0, Number((prevTk - safeVent).toFixed(6)));
    profile.troc_khi_pct = nextTk;
    profile.troc_khi_updated_at = nowIso;

    await persistProfile(db, profile, nowIso);

    return {
      success: true,
      status: 200,
      user_id: uid,
      prev_troc_khi_pct: prevTk,
      troc_khi_pct: nextTk,
      vented_pct: Number((prevTk - nextTk).toFixed(4)),
    };
  });
}

/**
 * Voice Join / Leave / Switch event handler (`POST /api/dongphu/voice-event`).
 */
function cleanBotGhostChannelParam(rawVal) {
  if (rawVal === null || rawVal === undefined) return null;
  const str = String(rawVal).trim();
  if (!str || str === 'null' || str === 'undefined') return null;
  // Strip unreplaced BotGhost variable placeholders (e.g. "{VoiceState.channelId}", "{dpt_vs_res.response.channel_id}")
  if (/^\{.+\}$/.test(str) || /\{[A-Za-z0-9_.\[\]-]+\}/.test(str)) return null;
  return str;
}

export async function handleDongPhuVoiceEvent(payload = {}, opts = {}) {
  const uid = sanitizeUserId(payload.userId ?? payload.user_id);
  if (!uid) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      kick_voice: false,
      send_dm: false,
      message: 'ID người dùng không hợp lệ.',
    };
  }
  const db = getDb(opts);
  if (!db) {
    return {
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      kick_voice: false,
      send_dm: false,
      message: 'Cơ sở dữ liệu chưa sẵn sàng.',
    };
  }

  const now = toNowDate(payload.now ?? opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  const rawEventType = String(payload.eventType ?? payload.event_type ?? payload.action ?? payload.type ?? 'join')
    .trim()
    .toLowerCase();
  const cleanNewChannel =
    cleanBotGhostChannelParam(payload.newChannelId) ??
    cleanBotGhostChannelParam(payload.new_channel_id);
  const cleanDirectChannel =
    cleanBotGhostChannelParam(payload.channelId) ??
    cleanBotGhostChannelParam(payload.channel_id);
  const cleanChamberParam =
    cleanBotGhostChannelParam(payload.chamberId) ??
    cleanBotGhostChannelParam(payload.chamber_id);

  // On voiceChannelSwitch, prioritize newChannelId first so an unreplaced/shadowing channelId never masks destination!
  const rawNewChannel =
    rawEventType === 'switch'
      ? cleanNewChannel ?? cleanDirectChannel ?? cleanChamberParam ?? null
      : cleanDirectChannel ?? cleanNewChannel ?? cleanChamberParam ?? null;
  const rawOldChannel =
    cleanBotGhostChannelParam(payload.oldChannelId) ??
    cleanBotGhostChannelParam(payload.old_channel_id) ??
    cleanBotGhostChannelParam(payload.prevChannelId) ??
    cleanBotGhostChannelParam(payload.fromChannelId) ??
    null;

  const targetChamber = rawEventType === 'leave' ? null : resolveVoiceChamber(rawNewChannel);
  const oldChamber = resolveVoiceChamber(rawOldChannel);

  return withGlobalUserLock(uid, async () => {
    const [profile, { activePet }, activeRentals] = await Promise.all([
      fetchOrInitProfile(db, uid, nowIso),
      fetchActivePetForUser(db, uid),
      fetchActiveRentalsForUser(db, uid, now),
    ]);

    // Case 1: Leaving Động Phủ (explicit leave or switching to a non-Động-Phủ channel)
    if (!targetChamber) {
      if (!profile.active_chamber_id && !oldChamber) {
        return {
          success: true,
          status: 200,
          ignored: true,
          action: 'noop_non_dongphu',
          kick_voice: false,
          send_dm: false,
        };
      }

      const leavingChamberId = profile.active_chamber_id || oldChamber?.chamber_id || null;
      if (profile.active_chamber_id && profile.session_mode === 'cultivating') {
        const overflowRes = await enforceTauHoaOverflowIfTriggered({ db, uid, profile, activePet, now });
        if (overflowRes.action === 'kicked_overflow') {
          await persistProfile(db, profile, nowIso);
          return {
            success: true,
            status: 200,
            action: 'kicked_overflow',
            chamber_id: leavingChamberId,
            continuous_minutes: 0,
            troc_khi_pct: Number(profile.troc_khi_pct || 40),
            unclaimed_lt: Number(profile.unclaimed_lt || 0),
            burned_lt: overflowRes.burned_lt,
            pet_discontent_added: overflowRes.pet_discontent_added,
            reflection_debuff_until: overflowRes.reflection_debuff_until,
            lockout_until: overflowRes.lockout_until,
            kick_voice: false,
            send_dm: false,
          };
        }
        if (!overflowRes.triggered) {
          await settleActiveCultivationInPlace({
            db,
            uid,
            profile,
            activePet,
            now,
            preventExact100: true,
          });
        }
        profile.last_left_chamber_id = leavingChamberId;
        profile.last_left_at = nowIso;
      }
      profile.active_chamber_id = null;
      profile.active_channel_id = null;
      profile.session_mode = 'idle';
      profile.pending_overflow_kick = false;
      profile.pending_overflow_at = null;
      clearVoiceVerified(uid);
      await persistProfile(db, profile, nowIso);

      return {
        success: true,
        status: 200,
        action: 'left_dongphu',
        chamber_id: leavingChamberId,
        continuous_minutes: Number(profile.continuous_minutes || 0),
        troc_khi_pct: Number(profile.troc_khi_pct || 0),
        unclaimed_lt: Number(profile.unclaimed_lt || 0),
        kick_voice: false,
        send_dm: false,
      };
    }

    // Case 2: Joining or Switching INTO `targetChamber`
    // 2a. Idempotent duplicate join for the exact same active chamber
    if (profile.active_chamber_id === targetChamber.chamber_id && profile.session_mode === 'cultivating') {
      const overflowRes = await enforceTauHoaOverflowIfTriggered({ db, uid, profile, activePet, now });
      if (overflowRes.action === 'kicked_overflow') {
        await persistProfile(db, profile, nowIso);
        return {
          success: true,
          status: 200,
          action: 'kicked_overflow',
          session_mode: 'idle',
          chamber_id: targetChamber.chamber_id,
          continuous_minutes: 0,
          troc_khi_pct: Number(profile.troc_khi_pct || 40),
          unclaimed_lt: Number(profile.unclaimed_lt || 0),
          burned_lt: overflowRes.burned_lt,
          pet_discontent_added: overflowRes.pet_discontent_added,
          reflection_debuff_until: overflowRes.reflection_debuff_until,
          lockout_until: overflowRes.lockout_until,
          kick_voice: overflowRes.kick_voice,
          send_dm: false,
        };
      }
      if (!overflowRes.triggered) {
        await settleActiveCultivationInPlace({
          db,
          uid,
          profile,
          activePet,
          now,
          preventExact100: true,
        });
      }
      profile.active_channel_id = String(rawNewChannel || targetChamber.chamber_id);
      profile.pending_overflow_kick = false;
      profile.pending_overflow_at = null;
      markVoiceVerified(uid, nowMs);
      await persistProfile(db, profile, nowIso);
      return {
        success: true,
        status: 200,
        action: overflowRes.action === 'shield_saved' ? 'shield_saved' : 'cultivating',
        session_mode: 'cultivating',
        chamber_id: targetChamber.chamber_id,
        continuous_minutes: Number(profile.continuous_minutes || 0),
        troc_khi_pct: Number(profile.troc_khi_pct || 0),
        kick_voice: false,
        send_dm: false,
      };
    }

    // 2b. If switching directly from a different Động Phủ chamber, settle previous chamber first
    if (profile.active_chamber_id && profile.active_chamber_id !== targetChamber.chamber_id) {
      let switchOverflowRes = { triggered: false, action: null };
      if (profile.session_mode === 'cultivating') {
        const prevChamberId = profile.active_chamber_id;
        switchOverflowRes = await enforceTauHoaOverflowIfTriggered({ db, uid, profile, activePet, now });
        if (switchOverflowRes.action !== 'kicked_overflow') {
          if (!switchOverflowRes.triggered) {
            await settleActiveCultivationInPlace({
              db,
              uid,
              profile,
              activePet,
              now,
              preventExact100: true,
            });
          }
          profile.last_left_chamber_id = prevChamberId;
          profile.last_left_at = nowIso;
        }
      }
      if (switchOverflowRes.action !== 'kicked_overflow') {
        profile.active_chamber_id = null;
        profile.active_channel_id = null;
        profile.session_mode = 'idle';
        profile.pending_overflow_kick = false;
        profile.pending_overflow_at = null;
      }
    }

    // 2c. Apply off-voice passive Trọc Khí decay (-20% / hour) while active_chamber_id === null
    applyOffVoiceDecayInPlace(profile, now);

    const isFuyumi = uid === FUYUMI_USER_ID;
    const isServerOwner = uid === SERVER_OWNER_USER_ID;
    const isLockedOut = !isFuyumi && isFutureTimestamp(profile.lockout_until, nowMs);
    const hasRental = isFuyumi || activeRentals.some((r) => r.chamber_id === targetChamber.chamber_id);

    // 2d. 30m Phản Phệ Lockout enforcement
    if (isLockedOut) {
      clearVoiceVerified(uid);
      if (isServerOwner) {
        profile.active_chamber_id = targetChamber.chamber_id;
        profile.active_channel_id = String(rawNewChannel || targetChamber.chamber_id);
        profile.session_mode = 'observer';
        await persistProfile(db, profile, nowIso);
        return {
          success: true,
          status: 200,
          action: 'observer',
          session_mode: 'observer',
          chamber_id: targetChamber.chamber_id,
          kick_voice: false,
          send_dm: false,
        };
      }
      await persistProfile(db, profile, nowIso);
      const remLabel = formatRemainingDurationVi(profile.lockout_until, nowMs);
      const dmTitle = `${uiEm('ui_warn')} KINH MẠCH ĐANG PHONG BẾ SAU PHẢN PHỆ`;
      const dmDesc = [
        `• **Động Phủ Tạm Khóa:** Kinh mạch của bạn vẫn đang bất ổn sau **Tẩu Hỏa Nhập Ma** *(còn **${remLabel}** mới có thể vào lại Động Phủ)*.`,
        `• **Hóa Giải Tức Thì:** Dùng ${em('potion_dp_nirvana')} **Cửu Chuyển Định Thần Đan** qua \`/use vat_pham:potion_dp_nirvana\` để mở khóa ngay lập tức!`,
      ].join('\n');
      return {
        success: false,
        status: 403,
        error: 'CHAMBER_LOCKOUT',
        action: 'denied_lockout',
        chamber_id: targetChamber.chamber_id,
        lockout_until: profile.lockout_until,
        kick_voice: true,
        send_dm: true,
        title: dmTitle,
        description: dmDesc,
        message: dmDesc,
        dm_title: dmTitle,
        dm_description: dmDesc,
      };
    }

    // 2e. Unrented chamber handling (Server Owner -> observer; Staff Patrol -> patrol; Regular -> kick)
    if (!hasRental) {
      clearVoiceVerified(uid);
      if (isServerOwner) {
        profile.active_chamber_id = targetChamber.chamber_id;
        profile.active_channel_id = String(rawNewChannel || targetChamber.chamber_id);
        profile.session_mode = 'observer';
        await persistProfile(db, profile, nowIso);
        return {
          success: true,
          status: 200,
          action: 'observer',
          session_mode: 'observer',
          chamber_id: targetChamber.chamber_id,
          kick_voice: false,
          send_dm: false,
        };
      }

      if (isStaffPatrolEligible(payload)) {
        profile.active_chamber_id = targetChamber.chamber_id;
        profile.active_channel_id = String(rawNewChannel || targetChamber.chamber_id);
        profile.session_mode = 'patrol';
        await persistProfile(db, profile, nowIso);
        return {
          success: true,
          status: 200,
          action: 'patrol',
          session_mode: 'patrol',
          chamber_id: targetChamber.chamber_id,
          kick_voice: false,
          send_dm: false,
        };
      }

      await persistProfile(db, profile, nowIso);
      const lt = em('su_linhthach');
      const targetCid = resolveChamberChannelId(targetChamber.chamber_id);
      const dmTitle = `${em(targetChamber.emoji_key)} CHƯA KHAI MỞ HỢP ĐỒNG ĐỘNG PHỦ`;
      const dmDesc = [
        `• **Phòng Tu Luyện:** ${em(targetChamber.emoji_key)} **${targetChamber.name}**${targetCid ? ` • <#${targetCid}>` : ''} (\`${targetChamber.chamber_id}\`)`,
        `• **Hướng Dẫn Khai Mở:** Gõ \`/dongphu\` để thuê phòng với phí **${DONG_PHU_CONSTANTS.RENT_PRICE_LT.toLocaleString('vi-VN')}** ${lt} / 7 ngày rồi vào lại kênh thoại tọa thiền nhé!`,
      ].join('\n');
      return {
        success: false,
        status: 403,
        error: 'CHAMBER_NOT_RENTED',
        action: 'denied_unrented',
        chamber_id: targetChamber.chamber_id,
        kick_voice: true,
        send_dm: true,
        title: dmTitle,
        description: dmDesc,
        message: dmDesc,
        dm_title: dmTitle,
        dm_description: dmDesc,
      };
    }

    // 2f. Valid Renter (or Sovereign Fuyumi): check 15m reconnect grace on continuous_minutes
    const graceMs = DONG_PHU_CONSTANTS.GRACE_RECONNECT_MINUTES * 60_000;
    const leftAtMs = profile.last_left_at ? Date.parse(profile.last_left_at) : NaN;
    const withinGrace = profile.last_left_chamber_id === targetChamber.chamber_id
      && Number.isFinite(leftAtMs)
      && (nowMs - leftAtMs) >= 0
      && (nowMs - leftAtMs) <= graceMs;

    if (!withinGrace) {
      profile.continuous_minutes = 0;
    }
    if (isFuyumi && Number(profile.troc_khi_pct || 0) >= 100) {
      profile.troc_khi_pct = 0;
    } else if (!isFuyumi && Number(profile.troc_khi_pct || 0) >= 100) {
      profile.troc_khi_pct = 99;
    }

    profile.active_chamber_id = targetChamber.chamber_id;
    profile.active_channel_id = String(rawNewChannel || targetChamber.chamber_id);
    profile.session_mode = 'cultivating';
    profile.session_started_at = nowIso;
    profile.last_settled_at = nowIso;
    profile.troc_khi_updated_at = nowIso;
    profile.pending_overflow_kick = false;
    profile.pending_overflow_at = null;
    markVoiceVerified(uid, nowMs);

    await persistProfile(db, profile, nowIso);
    return {
      success: true,
      status: 200,
      action: 'cultivating',
      session_mode: 'cultivating',
      chamber_id: targetChamber.chamber_id,
      grace_preserved: withinGrace,
      continuous_minutes: Number(profile.continuous_minutes || 0),
      troc_khi_pct: Number(profile.troc_khi_pct || 0),
      kick_voice: false,
      send_dm: false,
    };
  });
}

/**
 * 2-minute Cron Tick (`POST /api/dongphu/tick`):
 * Settles safe non-overflowed cultivators and returns reconciliation tasks for any cultivator
 * whose projected Trọc Khí >= 100% OR elapsed time since `last_settled_at` >= 30m,
 * WITHOUT applying destructive 25% LT burn before Discord voice-state verification!
 */
export async function processDongPhuTick({ now: rawNow, limit = 8, supabase: dbOverride } = {}) {
  const db = getDb({ supabase: dbOverride });
  if (!db) {
    return { success: false, status: 503, error: 'DB_UNAVAILABLE', has_task: false, tasks: [] };
  }
  const now = toNowDate(rawNow);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const maxTasks = Math.max(1, Math.min(50, Math.floor(Number(limit) || 8)));

  const { data: activeRows, error } = await db
    .from('user_dong_phu_profiles')
    .select('*')
    .not('active_chamber_id', 'is', null);

  if (error) {
    console.error('[DongPhu] processDongPhuTick query error:', error);
    return {
      success: false,
      status: 500,
      error: 'TICK_QUERY_FAILED',
      message: 'Hệ thống dữ liệu Động Phủ tạm gián đoạn, sẽ tự động thử lại ở chu kỳ kế tiếp.',
      has_task: false,
      tasks: [],
    };
  }

  const tasks = [];
  let settledCount = 0;

  for (const row of activeRows || []) {
    if (!row?.user_id || row.session_mode !== 'cultivating') continue;
    const uid = String(row.user_id);

    await withGlobalUserLock(uid, async () => {
      const [profile, { activePet }] = await Promise.all([
        fetchOrInitProfile(db, uid, nowIso),
        fetchActivePetForUser(db, uid),
      ]);
      if (!profile.active_chamber_id || profile.session_mode !== 'cultivating') return;

      const chamber = DONG_PHU_BY_ID[profile.active_chamber_id];
      if (!chamber) return;

      // Fuyumi auto-purifies 100% -> 0% seamlessly without ever emitting an overflow task
      if (uid === FUYUMI_USER_ID) {
        await settleActiveCultivationInPlace({ db, uid, profile, activePet, now });
        await persistProfile(db, profile, nowIso);
        settledCount += 1;
        return;
      }

      const rates = await computeCultivationRates({ db, uid, profile, activePet, chamber, now });
      const prevMs = profile.last_settled_at ? Date.parse(profile.last_settled_at) : nowMs;
      const deltaMin = Number.isFinite(prevMs) && nowMs > prevMs ? (nowMs - prevMs) / 60_000 : 0;
      const { unverifiedMin } = computeUnverifiedVoiceMinutes(uid, profile, nowMs);
      const projectedTk = Number(profile.troc_khi_pct || 0) + deltaMin * rates.ratePctPerMin;
      const needsReconcile = Boolean(
        profile.pending_overflow_kick
        || projectedTk >= 100 - 1e-9
        || unverifiedMin >= GHOST_VERIFY_INTERVAL_MINUTES - 1e-9,
      );

      if (needsReconcile) {
        profile.pending_overflow_kick = true;
        profile.pending_overflow_at = profile.pending_overflow_at || nowIso;
        await persistProfile(db, profile, nowIso);
        if (tasks.length < maxTasks) {
          tasks.push({
            user_id: uid,
            expected_chamber_id: chamber.chamber_id,
            expected_channel_id: profile.active_channel_id || chamber.chamber_id,
            projected_troc_khi_pct: Number(Math.min(999, projectedTk).toFixed(2)),
            elapsed_minutes: Number(deltaMin.toFixed(2)),
            unverified_minutes: Number(unverifiedMin.toFixed(2)),
            reason: projectedTk >= 100 - 1e-9 ? 'projected_overflow' : 'periodic_voice_verify',
          });
        }
        return;
      }

      await settleActiveCultivationInPlace({ db, uid, profile, activePet, now });
      await persistProfile(db, profile, nowIso);
      settledCount += 1;
    });
  }

  return {
    success: true,
    status: 200,
    has_task: tasks.length > 0,
    task_count: tasks.length,
    settled_count: settledCount,
    first_task: tasks[0] || null,
    tasks,
  };
}

/**
 * Step-2 Voice State Reconciliation (`POST /api/dongphu/reconcile`) after BotGhost queries
 * `GET /guilds/{guildId}/voice-states/{userId}`:
 * - `inExpectedVoiceChannel === false`: `ghost_closed` (settle <= min(projectedMinBefore100, 30m), 0 penalty!)
 * - `inExpectedVoiceChannel === true` & projected >= 100%:
 *   - Shield >= 1 -> `shield_saved` (charges 1->0, troc_khi_pct = 75, keep active_chamber_id, kick_voice: false)
 *   - No shield -> `kicked_overflow` (25% LT burn, +25 discontent ONLY on available non-exploring Pet,
 *     -15% Luck 2h, 30m lockout, troc_khi_pct = 40, continuous_minutes = 0, active_chamber_id = null,
 *     kick_voice: uid !== SERVER_OWNER_USER_ID).
 */
export async function reconcileDongPhuVoiceState(payload = {}, opts = {}) {
  const uid = sanitizeUserId(payload.userId ?? payload.user_id);
  if (!uid) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      kick_voice: false,
      send_dm: false,
      message: 'ID người dùng không hợp lệ.',
    };
  }
  const db = getDb(opts);
  if (!db) {
    return {
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      kick_voice: false,
      send_dm: false,
      message: 'Cơ sở dữ liệu chưa sẵn sàng.',
    };
  }

  const now = toNowDate(payload.now ?? opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  // Accept explicit boolean `inExpectedVoiceChannel` OR derive from `actualChannelId` + `voiceStatus`
  const rawInExpected = payload.inExpectedVoiceChannel ?? payload.in_expected_voice_channel;
  const hasExplicitInExpected =
    typeof rawInExpected === 'boolean'
    || (typeof rawInExpected === 'string'
      && ['true', 'false', '1', '0'].includes(rawInExpected.trim().toLowerCase()));
  const actualChannelId =
    cleanBotGhostChannelParam(payload.actualChannelId) ??
    cleanBotGhostChannelParam(payload.actual_channel_id) ??
    null;
  const rawVoiceStatus = payload.voiceStatus ?? payload.voice_status;
  const hasExplicitVoiceStatus =
    rawVoiceStatus !== undefined
    && rawVoiceStatus !== null
    && String(rawVoiceStatus).trim() !== '';
  const rawVoiceStatusStr = hasExplicitVoiceStatus ? String(rawVoiceStatus).trim() : '';
  const voiceStatus = hasExplicitVoiceStatus
    ? (/^[0-9]+$/.test(rawVoiceStatusStr) ? Number(rawVoiceStatusStr) : NaN)
    : 200;

  return withGlobalUserLock(uid, async () => {
    const [profile, { activePet }] = await Promise.all([
      fetchOrInitProfile(db, uid, nowIso),
      fetchActivePetForUser(db, uid),
    ]);

    if (!profile.active_chamber_id || profile.session_mode !== 'cultivating') {
      profile.pending_overflow_kick = false;
      profile.pending_overflow_at = null;
      clearVoiceVerified(uid);
      await persistProfile(db, profile, nowIso);
      return {
        success: true,
        status: 200,
        action: 'already_idle',
        kick_voice: false,
        send_dm: false,
      };
    }

    const chamber = DONG_PHU_BY_ID[profile.active_chamber_id];
    if (!chamber) {
      profile.active_chamber_id = null;
      profile.active_channel_id = null;
      profile.session_mode = 'idle';
      profile.pending_overflow_kick = false;
      profile.pending_overflow_at = null;
      clearVoiceVerified(uid);
      await persistProfile(db, profile, nowIso);
      return { success: true, status: 200, action: 'already_idle', kick_voice: false, send_dm: false };
    }

    // Transient Discord 429 / 5xx / timeout (0) / unreplaced placeholder status:
    // defer non-destructively so active cultivation is never falsely ghost_closed!
    if (
      !hasExplicitInExpected
      && hasExplicitVoiceStatus
      && (
        !Number.isFinite(voiceStatus)
        || voiceStatus <= 0
        || voiceStatus === 408
        || voiceStatus === 429
        || voiceStatus >= 500
        || (voiceStatus !== 200 && voiceStatus !== 404)
      )
    ) {
      return {
        success: true,
        ok: true,
        status: 200,
        action: 'voice_verify_deferred',
        chamber_id: chamber.chamber_id,
        voice_status: Number.isFinite(voiceStatus) ? voiceStatus : rawVoiceStatusStr,
        troc_khi_pct: Number(profile.troc_khi_pct || 0),
        unclaimed_lt: Number(profile.unclaimed_lt || 0),
        kick_voice: false,
        send_dm: false,
      };
    }

    let inExpectedVoice = true;
    if (hasExplicitInExpected) {
      if (typeof rawInExpected === 'boolean') {
        inExpectedVoice = rawInExpected;
      } else {
        const normInExp = rawInExpected.trim().toLowerCase();
        inExpectedVoice = normInExp === 'true' || normInExp === '1';
      }
    } else if (voiceStatus === 404 || (voiceStatus === 200 && !actualChannelId)) {
      inExpectedVoice = false;
    } else {
      const resolvedActual = resolveVoiceChamber(actualChannelId);
      inExpectedVoice = String(actualChannelId) === String(profile.active_channel_id || '')
        || resolvedActual?.chamber_id === chamber.chamber_id;
    }

    // Branch A: Ghost Session (Discord dropped voiceChannelLeave earlier -> 404 / user not in room!)
    if (!inExpectedVoice) {
      const prevSettledMs = profile.last_settled_at ? Date.parse(profile.last_settled_at) : nowMs;
      const totalElapsedMin = Number.isFinite(prevSettledMs) && nowMs > prevSettledMs
        ? (nowMs - prevSettledMs) / 60_000
        : 0;
      const { remainingGraceCapMin } = computeUnverifiedVoiceMinutes(uid, profile, nowMs);

      const settleRes = await settleActiveCultivationInPlace({
        db,
        uid,
        profile,
        activePet,
        now,
        maxMinutesCap: remainingGraceCapMin, // total unverified accrual strictly <= 30m since lastVerifiedMs
        preventExact100: true,               // strictly < 100%
      });

      // Apply passive off-voice decay for the remaining off-voice time after the 30m grace settle
      const offVoiceRemainderMin = Math.max(0, totalElapsedMin - settleRes.effectiveMin);
      if (offVoiceRemainderMin > 0) {
        const decay = (offVoiceRemainderMin / 60) * DONG_PHU_CONSTANTS.OFF_VOICE_DECAY_PCT_PER_HOUR;
        profile.troc_khi_pct = Math.max(0, Number((Number(profile.troc_khi_pct || 0) - decay).toFixed(6)));
      }
      profile.troc_khi_pct = Math.min(99, Number(profile.troc_khi_pct || 0));

      const leftEstimateIso = Number.isFinite(prevSettledMs)
        ? new Date(prevSettledMs + settleRes.effectiveMin * 60_000).toISOString()
        : nowIso;
      profile.last_left_chamber_id = chamber.chamber_id;
      profile.last_left_at = leftEstimateIso;
      profile.active_chamber_id = null;
      profile.active_channel_id = null;
      profile.session_mode = 'idle';
      profile.pending_overflow_kick = false;
      profile.pending_overflow_at = null;
      profile.troc_khi_updated_at = nowIso;
      clearVoiceVerified(uid);

      await persistProfile(db, profile, nowIso);
      return {
        success: true,
        status: 200,
        action: 'ghost_closed',
        chamber_id: chamber.chamber_id,
        grace_settled_minutes: Number(settleRes.effectiveMin.toFixed(2)),
        troc_khi_pct: Number(profile.troc_khi_pct || 0),
        unclaimed_lt: Number(profile.unclaimed_lt || 0),
        burned_lt: 0,
        kick_voice: false,
        send_dm: false,
      };
    }

    // Branch B: Sovereign Fuyumi in voice -> auto-purify 100% -> 0% seamlessly
    if (uid === FUYUMI_USER_ID) {
      await settleActiveCultivationInPlace({ db, uid, profile, activePet, now });
      profile.pending_overflow_kick = false;
      profile.pending_overflow_at = null;
      markVoiceVerified(uid, nowMs);
      await persistProfile(db, profile, nowIso);
      return {
        success: true,
        status: 200,
        action: 'verified_active',
        troc_khi_pct: Number(profile.troc_khi_pct || 0),
        unclaimed_lt: Number(profile.unclaimed_lt || 0),
        kick_voice: false,
        send_dm: false,
      };
    }

    // Branch C: Live user confirmed in expected voice channel -> settle up to now (clamped at 100%)
    const settleRes = await settleActiveCultivationInPlace({ db, uid, profile, activePet, now });
    profile.pending_overflow_kick = false;
    profile.pending_overflow_at = null;

    if (!settleRes.reachedOverflow && Number(profile.troc_khi_pct || 0) < 100 - 1e-9) {
      markVoiceVerified(uid, nowMs);
      await persistProfile(db, profile, nowIso);
      return {
        success: true,
        status: 200,
        action: 'verified_active',
        chamber_id: chamber.chamber_id,
        troc_khi_pct: Number(profile.troc_khi_pct || 0),
        unclaimed_lt: Number(profile.unclaimed_lt || 0),
        kick_voice: false,
        send_dm: false,
      };
    }

    // Branch C1: Meridian Shield Save (`meridian_shield_charges >= 1`)
    if (Number(profile.meridian_shield_charges || 0) >= 1) {
      profile.meridian_shield_charges = Math.max(0, Number(profile.meridian_shield_charges || 1) - 1);
      profile.troc_khi_pct = DONG_PHU_CONSTANTS.SHIELD_SAVE_TROC_KHI_PCT; // 75
      profile.troc_khi_updated_at = nowIso;
      markVoiceVerified(uid, nowMs);
      await persistProfile(db, profile, nowIso);

      const dmTitle = `${em('potion_dp_meridian_shield')} KHIÊN HỘ MẠCH KÍCH HOẠT — CHẶN TẨU HỎA NHẬP MA`;
      const dmDesc = [
        `• **Động Phủ Đang Tu Luyện:** ${em(chamber.emoji_key)} **${chamber.name}**`,
        `• **Hộ Thể Thành Công:** Khiên **Hộ Mạch Linh Dịch** đã chặn đòn bạo phát \`100% Trọc Khí\`, giữ nguyên phiên tọa thiền & Tụ Bảo Bồn và kéo Trọc Khí về **\`75%\`**!`,
        `• **Nhắc Nhở:** Hãy dùng Linh Dược xả Trọc Khí (\`/use\`), gọi đồng đạo Truyền Công hoặc chơi \`/thutrieu\` trước khi chạm \`100%\` lần kế tiếp nhé!`,
      ].join('\n');

      return {
        success: true,
        status: 200,
        action: 'shield_saved',
        chamber_id: chamber.chamber_id,
        troc_khi_pct: 75,
        meridian_shield_charges: profile.meridian_shield_charges,
        unclaimed_lt: Number(profile.unclaimed_lt || 0),
        kick_voice: false,
        send_dm: true,
        title: dmTitle,
        description: dmDesc,
        message: dmDesc,
        dm_title: dmTitle,
        dm_description: dmDesc,
      };
    }

    // Branch C2: Unshielded Overflow -> Phản Phệ (`kicked_overflow`)
    const settledLt = Math.max(0, Math.floor(Number(profile.unclaimed_lt || 0)));
    const retainedLt = Math.floor(settledLt * (1 - DONG_PHU_CONSTANTS.OVERFLOW_LT_BURN_RATIO)); // floor(lt * 0.75)
    const burnedLt = Math.max(0, settledLt - retainedLt);

    // CRITICAL Review Focus #2: ONLY add +25 discontent when active pet is actually available (NOT 'exploring'!)
    let petDiscontentAdded = 0;
    let nextPetDiscontent = null;
    if (activePet && isPetAvailableForDongPhu(activePet)) {
      const curDisc = Math.max(0, Math.min(100, Number(activePet.discontent || 0)));
      nextPetDiscontent = Math.min(100, curDisc + DONG_PHU_CONSTANTS.OVERFLOW_PET_DISCONTENT_ADD);
      petDiscontentAdded = nextPetDiscontent - curDisc;
      if (petDiscontentAdded > 0) {
        await db
          .from('user_pets')
          .update({ discontent: nextPetDiscontent })
          .eq('pet_id', activePet.pet_id);
      }
    }

    const reflectionUntilIso = new Date(
      nowMs + DONG_PHU_CONSTANTS.OVERFLOW_LUCK_DEBUFF_HOURS * 3600_000,
    ).toISOString();
    const lockoutUntilIso = new Date(
      nowMs + DONG_PHU_CONSTANTS.OVERFLOW_LOCKOUT_MINUTES * 60_000,
    ).toISOString();

    profile.unclaimed_lt = retainedLt;
    profile.troc_khi_pct = DONG_PHU_CONSTANTS.OVERFLOW_RESET_TROC_KHI_PCT; // 40
    profile.troc_khi_updated_at = nowIso;
    profile.reflection_debuff_until = reflectionUntilIso;
    profile.lockout_until = lockoutUntilIso;
    profile.continuous_minutes = 0;
    profile.active_chamber_id = null;
    profile.active_channel_id = null;
    profile.session_mode = 'idle';
    profile.last_left_chamber_id = null;
    profile.last_left_at = nowIso;
    clearVoiceVerified(uid);

    await persistProfile(db, profile, nowIso);

    const lt = em('su_linhthach');
    const dmTitle = `${uiEm('ui_warn')} TẨU HỎA NHẬP MA — TRỌC KHÍ ĐỘNG PHỦ QUÁ TẢI 100%`;
    const dmLines = [
      `• **Động Phủ Bạo Phát:** ${em(chamber.emoji_key)} **${chamber.name}** *(Đã ngắt tọa thiền & hạ Trọc Khí về \`40%\`)*`,
      `• **Tổn Thất Tụ Bảo Bồn (-25%):** Thiêu hủy **-${burnedLt.toLocaleString('vi-VN')}** ${lt} *(Giữ lại **${retainedLt.toLocaleString('vi-VN')}** ${lt} & toàn bộ Đặc sản đã nhặt)*`,
      `• **Hậu Quả Phản Phệ:** **-15% Luck** trong **2 giờ** • Tạm khóa Động Phủ **30 phút**${petDiscontentAdded > 0 ? ` • Linh Thú **+${petDiscontentAdded}% Khó Chịu** (\`${nextPetDiscontent}%\`)` : ''}`,
      `• **Cách Hóa Giải:** Dùng ${em('potion_dp_nirvana')} **Cửu Chuyển Định Thần Đan** (\`/use vat_pham:potion_dp_nirvana\`) để xóa ngay Phản Phệ & mở khóa phòng, hoặc trang bị ${em('potion_dp_meridian_shield')} **Hộ Mạch Linh Dịch** trước khi bế quan dài!`,
    ];
    const dmDesc = dmLines.join('\n');

    return {
      success: true,
      status: 200,
      action: 'kicked_overflow',
      chamber_id: chamber.chamber_id,
      burned_lt: burnedLt,
      retained_lt: retainedLt,
      unclaimed_lt: retainedLt,
      troc_khi_pct: 40,
      pet_discontent_added: petDiscontentAdded,
      reflection_debuff_until: reflectionUntilIso,
      lockout_until: lockoutUntilIso,
      kick_voice: uid !== SERVER_OWNER_USER_ID,
      send_dm: true,
      title: dmTitle,
      description: dmDesc,
      message: dmDesc,
      dm_title: dmTitle,
      dm_description: dmDesc,
    };
  });
}
