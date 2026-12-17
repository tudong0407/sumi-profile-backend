/**
 * src/services/fishPondService.js
 * Hệ Thống Hồ Nuôi Cá 8 Ô « Linh Ngư Trì » & /exchange fish (SuMi Ver 2.3 — Track 6):
 * - Mở miễn phí Ô #1–2 khi đạt Lv.10+ & total_catches >= 5; mở thêm Ô #3..#8 (tổng 116k LT + 1.150 NP + 6 Vảy Hải Vương)
 * - Cách ly kho 100%: Thả cá trừ 2 cá thường vật lý từ fish_bag_json (KHÔNG động golden_qty & cá Bể Thủy Cung),
 *   thu hoạch đưa cá con vào pond_harvest_json RIÊNG BIỆT (KHÔNG gộp fish_bag_json), Xả Ô chỉ trả lại 2 cá gốc.
 * - KHÔNG có vacation_mode: Bỏ đói > 48h giảm -25%/24h Thích Nghi, chạm 0% chết sạch ô.
 * - /exchange fish quy đổi pond_harvest_json sang LT (trần cứng 17.800 LT/ngày UTC+7, miễn +15% Bond)
 *   hoặc Ngư Phù (trần cứng 120 Ngư Phù/ngày UTC+7).
 * Tuyệt đối KHÔNG dùng ký tự emoji Unicode Windows và KHÔNG dùng Map khóa cục bộ.
 */

import { supabase as defaultSupabase } from '../config/supabase.js';
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';
import { invalidateInventoryCache } from './inventoryService.js';
import { getVnDateKey } from './questService.js';
import { getCurrentQuanliSeason } from '../data/v20ShopCatalog.js';
import { PUBLIC_BASE_URL, publicAssetUrl } from '../data/catalog.js';
import { em, uiEm } from '../config/emojiHelper.js';
import {
  FISH_BY_ID,
  FISH_RARITY_META,
} from '../data/v22FishingCatalog.js';
import {
  POND_MAX_SLOTS,
  POND_STARTER_FREE_SLOTS,
  POND_STARTER_MIN_LEVEL,
  POND_STARTER_MIN_CATCHES,
  POND_BROODSTOCK_PER_SLOT,
  POND_MAX_OFFSPRING_PER_SLOT,
  POND_FEED_HOURS_PER_BAG,
  POND_MAX_FEED_HOURS_PER_SLOT,
  POND_STARVE_GRACE_HOURS,
  POND_STARVE_DECAY_PCT_PER_HOUR,
  POND_ACCLIMATION_INITIAL_PCT,
  POND_ACCLIMATION_MAX_PCT,
  POND_ACCLIMATION_RECOVER_PCT_PER_HOUR,
  POND_SEASON_MATCH_MULT,
  POND_EXCHANGE_DAILY_LT_HARD_CAP,
  POND_EXCHANGE_DAILY_NP_HARD_CAP,
  POND_BANNER_FILE,
  POND_SLOT_UNLOCK_BY_INDEX,
  POND_BASE_OFFSPRING_PER_DAY,
  POND_FEEDS,
  POND_FEED_BY_ID,
  getPondFeedEffect,
  resolvePondFeedInput,
  computePondFishSellUnitPrice,
} from '../data/v23FishPondCatalog.js';
import {
  resolveFishInput,
  parseJsonSafe,
  validateFishingContext,
  normalizeFishBag,
  serializeFishBag,
  addFishToNormalizedBag,
  removeFishFromNormalizedBag,
  getAquariumReservedFishSet,
  ensureUserAndFishingProfile,
  updateFishingProfileRow,
} from './fishingService.js';
import {
  renderFishPondCard,
  computeFishPondCardSignature,
} from '../canvas/fishPondRenderer.js';

const POND_CARD_CACHE_MAX = 150;
const pondCardCache = new Map();
const POND_FEED_IDS = POND_FEEDS.map((f) => f.feed_id);

function getCachedPondCard(cacheKey) {
  if (!pondCardCache.has(cacheKey)) return null;
  const hit = pondCardCache.get(cacheKey);
  pondCardCache.delete(cacheKey);
  pondCardCache.set(cacheKey, hit);
  return hit;
}

function setCachedPondCard(cacheKey, buffer) {
  if (!buffer) return;
  if (pondCardCache.has(cacheKey)) pondCardCache.delete(cacheKey);
  else if (pondCardCache.size >= POND_CARD_CACHE_MAX) {
    const oldest = pondCardCache.keys().next().value;
    if (oldest !== undefined) pondCardCache.delete(oldest);
  }
  pondCardCache.set(cacheKey, buffer);
}

export function clearFishPondCardCache() {
  pondCardCache.clear();
}

function resolveDb(opts = {}) {
  return opts?.supabase !== undefined ? opts.supabase : defaultSupabase;
}

function resolveNow(opts = {}) {
  if (opts?.now instanceof Date && !Number.isNaN(opts.now.getTime())) {
    return opts.now;
  }
  if (opts?.now !== undefined && opts?.now !== null) {
    const parsed = new Date(opts.now);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function resolveRng(opts = {}) {
  return typeof opts?.rng === 'function' ? opts.rng : Math.random;
}

function makeEmptySlot(slotIndex, nowMs) {
  return {
    slot_index: slotIndex,
    fish_id: null,
    broodstock_qty: 0,
    offspring_qty: 0,
    shimmer_offspring_qty: 0,
    feed_id: null,
    feed_hours_remaining: 0,
    starved_hours: 0,
    acclimation_pct: 0,
    breed_progress: 0,
    stocked_at_ms: null,
    last_settled_at_ms: nowMs,
  };
}

export function normalizePondSlots(rawSlots, nowMs = Date.now()) {
  const parsed = parseJsonSafe(rawSlots, []);
  const slots = Array.from({ length: POND_MAX_SLOTS }, (_, i) => makeEmptySlot(i + 1, nowMs));
  if (!Array.isArray(parsed)) return slots;

  for (let i = 0; i < parsed.length && i < POND_MAX_SLOTS; i += 1) {
    const raw = parsed[i];
    if (!raw || typeof raw !== 'object') continue;
    const slotNum = Math.max(1, Math.min(POND_MAX_SLOTS, Math.floor(Number(raw.slot_index ?? (i + 1)))));
    const idx = slotNum - 1;
    const rawFish = raw.fish_id ? String(raw.fish_id).trim() : '';
    const validFish = rawFish && FISH_BY_ID[rawFish] ? rawFish : null;
    const brood = validFish ? Math.min(POND_BROODSTOCK_PER_SLOT, Math.max(0, Math.floor(Number(raw.broodstock_qty ?? 0)))) : 0;

    if (!validFish || brood <= 0) {
      slots[idx] = {
        ...makeEmptySlot(slotNum, Number.isFinite(Number(raw.last_settled_at_ms)) ? Number(raw.last_settled_at_ms) : nowMs),
        last_cleared_at_ms: Number.isFinite(Number(raw.last_cleared_at_ms)) ? Number(raw.last_cleared_at_ms) : null,
      };
      continue;
    }

    const offQty = Math.min(POND_MAX_OFFSPRING_PER_SLOT, Math.max(0, Math.floor(Number(raw.offspring_qty || 0))));
    const shimQty = Math.min(offQty, Math.max(0, Math.floor(Number(raw.shimmer_offspring_qty || 0))));
    const rawFeed = raw.feed_id ? String(raw.feed_id).trim() : '';
    const validFeed = rawFeed && POND_FEED_BY_ID[rawFeed] ? rawFeed : null;
    const feedHours = validFeed
      ? Math.min(POND_MAX_FEED_HOURS_PER_SLOT, Math.max(0, Number(raw.feed_hours_remaining || 0)))
      : 0;
    const starvedHours = feedHours > 0 ? 0 : Math.max(0, Number(raw.starved_hours || 0));
    const acclim = Math.min(
      POND_ACCLIMATION_MAX_PCT,
      Math.max(0, Number(raw.acclimation_pct ?? POND_ACCLIMATION_INITIAL_PCT)),
    );
    const progress = offQty >= POND_MAX_OFFSPRING_PER_SLOT
      ? 0
      : Math.min(0.999999, Math.max(0, Number(raw.breed_progress || 0)));
    const lastSettledMs = Number.isFinite(Number(raw.last_settled_at_ms))
      ? Number(raw.last_settled_at_ms)
      : (raw.last_settled_at ? new Date(raw.last_settled_at).getTime() : nowMs);
    const stockedAtMs = Number.isFinite(Number(raw.stocked_at_ms))
      ? Number(raw.stocked_at_ms)
      : lastSettledMs;

    slots[idx] = {
      slot_index: slotNum,
      fish_id: validFish,
      broodstock_qty: brood,
      offspring_qty: offQty,
      shimmer_offspring_qty: shimQty,
      feed_id: validFeed,
      feed_hours_remaining: feedHours,
      starved_hours: starvedHours,
      acclimation_pct: acclim,
      breed_progress: progress,
      stocked_at_ms: Number.isFinite(stockedAtMs) ? stockedAtMs : nowMs,
      last_settled_at_ms: Number.isFinite(lastSettledMs) ? lastSettledMs : nowMs,
    };
  }

  return slots;
}

export function serializePondSlots(slots) {
  return slots.map((s, idx) => ({
    slot_index: idx + 1,
    fish_id: s.fish_id || null,
    broodstock_qty: s.fish_id ? Math.min(POND_BROODSTOCK_PER_SLOT, Math.max(0, Math.floor(Number(s.broodstock_qty || 0)))) : 0,
    offspring_qty: s.fish_id ? Math.min(POND_MAX_OFFSPRING_PER_SLOT, Math.max(0, Math.floor(Number(s.offspring_qty || 0)))) : 0,
    shimmer_offspring_qty: s.fish_id ? Math.min(POND_MAX_OFFSPRING_PER_SLOT, Math.max(0, Math.floor(Number(s.shimmer_offspring_qty || 0)))) : 0,
    feed_id: s.feed_id || null,
    feed_hours_remaining: Number(Math.max(0, Math.min(POND_MAX_FEED_HOURS_PER_SLOT, Number(s.feed_hours_remaining || 0))).toFixed(6)),
    starved_hours: Number(Math.max(0, Number(s.starved_hours || 0)).toFixed(6)),
    acclimation_pct: Number(Math.max(0, Math.min(POND_ACCLIMATION_MAX_PCT, Number(s.acclimation_pct || 0))).toFixed(4)),
    breed_progress: Number(Math.max(0, Math.min(0.999999, Number(s.breed_progress || 0))).toFixed(6)),
    stocked_at_ms: s.stocked_at_ms || null,
    last_settled_at_ms: s.last_settled_at_ms || Date.now(),
    ...(s.last_cleared_at_ms ? { last_cleared_at_ms: s.last_cleared_at_ms } : {}),
  }));
}

export function normalizePondHarvest(rawHarvest) {
  const parsed = parseJsonSafe(rawHarvest, {});
  const out = {};
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return out;
  for (const [fid, val] of Object.entries(parsed)) {
    if (!FISH_BY_ID[fid]) continue;
    if (typeof val === 'number') {
      const qty = Math.max(0, Math.floor(val));
      if (qty > 0) out[fid] = { qty, shimmer_qty: 0 };
    } else if (val && typeof val === 'object') {
      const qty = Math.max(0, Math.floor(Number(val.qty ?? val.count ?? 0)));
      if (qty > 0) {
        const shimmerQty = Math.min(qty, Math.max(0, Math.floor(Number(val.shimmer_qty || 0))));
        out[fid] = { qty, shimmer_qty: shimmerQty };
      }
    }
  }
  return out;
}

export function serializePondHarvest(harvestMap) {
  const out = {};
  for (const [fid, entry] of Object.entries(harvestMap || {})) {
    if (!FISH_BY_ID[fid] || !entry) continue;
    const qty = Math.max(0, Math.floor(Number(entry.qty || 0)));
    if (qty <= 0) continue;
    const shimmerQty = Math.min(qty, Math.max(0, Math.floor(Number(entry.shimmer_qty || 0))));
    out[fid] = { qty, shimmer_qty: shimmerQty };
  }
  return out;
}

function addFishToPondHarvest(harvestMap, fishId, qty, shimmerQty = 0) {
  if (!FISH_BY_ID[fishId] || qty <= 0) return;
  if (!harvestMap[fishId]) {
    harvestMap[fishId] = { qty: 0, shimmer_qty: 0 };
  }
  harvestMap[fishId].qty += qty;
  harvestMap[fishId].shimmer_qty = Math.min(
    harvestMap[fishId].qty,
    harvestMap[fishId].shimmer_qty + Math.max(0, Math.min(qty, shimmerQty)),
  );
}

function removeFishFromPondHarvest(harvestMap, fishId, count, { preferNormalFirst = true } = {}) {
  const entry = harvestMap[fishId];
  if (!entry || entry.qty < count || count <= 0) {
    return { removed: 0, normalRemoved: 0, shimmerRemoved: 0 };
  }
  const normalOwned = Math.max(0, entry.qty - entry.shimmer_qty);
  let normalRemoved = 0;
  let shimmerRemoved = 0;
  if (preferNormalFirst) {
    normalRemoved = Math.min(normalOwned, count);
    shimmerRemoved = count - normalRemoved;
  } else {
    shimmerRemoved = Math.min(entry.shimmer_qty, count);
    normalRemoved = count - shimmerRemoved;
  }
  entry.qty -= count;
  entry.shimmer_qty = Math.max(0, Math.min(entry.qty, entry.shimmer_qty - shimmerRemoved));
  if (entry.qty <= 0) delete harvestMap[fishId];
  return { removed: count, normalRemoved, shimmerRemoved };
}

export function normalizePondDeathLog(rawLog) {
  const parsed = parseJsonSafe(rawLog, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((x) => x && typeof x === 'object' && x.slot_index)
    .slice(-20);
}

export function normalizeDailyPondExchangeCounters(profile, todayKey) {
  const sameDay = profile?.pond_exchange_date === todayKey;
  return {
    exchangeDate: todayKey,
    ltToday: sameDay
      ? Math.min(POND_EXCHANGE_DAILY_LT_HARD_CAP, Math.max(0, Math.floor(Number(profile?.pond_exchange_lt_today || 0))))
      : 0,
    npToday: sameDay
      ? Math.min(POND_EXCHANGE_DAILY_NP_HARD_CAP, Math.max(0, Math.floor(Number(profile?.pond_exchange_np_today || 0))))
      : 0,
  };
}

export function computeStarterGateState(user, profile) {
  const level = Math.max(1, Math.floor(Number(user?.level || 1)));
  const totalCatches = Math.max(0, Math.floor(Number(profile?.total_catches || 0)));
  const meetsStarterGate = level >= POND_STARTER_MIN_LEVEL && totalCatches >= POND_STARTER_MIN_CATCHES;
  const rawDbUnlocked = Math.max(
    POND_STARTER_FREE_SLOTS,
    Math.min(POND_MAX_SLOTS, Math.floor(Number(profile?.pond_slots_unlocked ?? POND_STARTER_FREE_SLOTS))),
  );
  return {
    level,
    totalCatches,
    meetsStarterGate,
    effectiveUnlockedSlots: meetsStarterGate ? rawDbUnlocked : 0,
    rawDbUnlocked,
  };
}

/**
 * Mô phỏng trạng thái Linh Ngư Trì theo thời gian thực (Lazy Settle).
 * TUYỆT ĐỐI KHÔNG đọc hoặc đóng băng theo vacation_mode!
 */
export function settlePondSlotsState(profile, user, now = new Date(), rng = Math.random) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const season = getCurrentQuanliSeason(new Date(nowMs));
  const gate = computeStarterGateState(user, profile);
  const slots = normalizePondSlots(profile?.pond_slots_json, nowMs);
  const deathLog = normalizePondDeathLog(profile?.pond_death_log_json);
  const diedSlots = [];
  let changed = false;

  if (gate.meetsStarterGate && Number(profile?.pond_slots_unlocked || 0) < POND_STARTER_FREE_SLOTS) {
    changed = true;
  }

  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i];
    if (!slot.fish_id || slot.broodstock_qty <= 0) {
      if (slot.last_settled_at_ms !== nowMs) {
        slot.last_settled_at_ms = nowMs;
      }
      continue;
    }

    const fishMeta = FISH_BY_ID[slot.fish_id];
    if (!fishMeta) {
      slots[i] = makeEmptySlot(slot.slot_index, nowMs);
      changed = true;
      continue;
    }

    const elapsedHours = Math.max(0, (nowMs - Number(slot.last_settled_at_ms || nowMs)) / 3600000);
    if (elapsedHours <= 0) continue;
    changed = true;

    // 1. Pha Có Thức Ăn (Fed Phase)
    const dtFed = Math.min(elapsedHours, Math.max(0, Number(slot.feed_hours_remaining || 0)));
    if (dtFed > 0) {
      slot.starved_hours = 0;
      const a0 = Math.max(0, Math.min(POND_ACCLIMATION_MAX_PCT, Number(slot.acclimation_pct || 0)));
      const hoursToCap = a0 < POND_ACCLIMATION_MAX_PCT
        ? Math.min(dtFed, (POND_ACCLIMATION_MAX_PCT - a0) / POND_ACCLIMATION_RECOVER_PCT_PER_HOUR)
        : 0;
      const aMidEnd = Math.min(
        POND_ACCLIMATION_MAX_PCT,
        a0 + hoursToCap * POND_ACCLIMATION_RECOVER_PCT_PER_HOUR,
      );
      const integralAcclimationHours =
        ((a0 + aMidEnd) / 200) * hoursToCap + Math.max(0, dtFed - hoursToCap) * 1.0;
      const nextAcclim = Math.min(
        POND_ACCLIMATION_MAX_PCT,
        a0 + dtFed * POND_ACCLIMATION_RECOVER_PCT_PER_HOUR,
      );

      const feedEff = getPondFeedEffect(slot.feed_id, fishMeta.rarity_key);
      const seasonMult = fishMeta.season_id && fishMeta.season_id === season.season_id
        ? POND_SEASON_MATCH_MULT
        : 1.0;
      const baseRatePerDay = Number(POND_BASE_OFFSPRING_PER_DAY[fishMeta.rarity_key] || 4.0);

      if (slot.offspring_qty < POND_MAX_OFFSPRING_PER_SLOT && feedEff.speed_mult > 0) {
        const expectedOffspring = (baseRatePerDay / 24) * feedEff.speed_mult * seasonMult * integralAcclimationHours;
        const totalProgress = Number(slot.breed_progress || 0) + expectedOffspring;
        const room = POND_MAX_OFFSPRING_PER_SLOT - slot.offspring_qty;
        const spawned = Math.min(room, Math.floor(totalProgress));

        if (spawned > 0) {
          for (let k = 0; k < spawned; k += 1) {
            if (feedEff.shimmer_chance > 0 && rng() < feedEff.shimmer_chance) {
              slot.shimmer_offspring_qty += 1;
            }
          }
          slot.offspring_qty += spawned;
        }
        slot.breed_progress = slot.offspring_qty >= POND_MAX_OFFSPRING_PER_SLOT
          ? 0
          : Math.max(0, totalProgress - spawned);
      } else if (slot.offspring_qty >= POND_MAX_OFFSPRING_PER_SLOT) {
        slot.breed_progress = 0;
      }

      slot.acclimation_pct = Number(nextAcclim.toFixed(4));
      slot.feed_hours_remaining = Math.max(0, Number((slot.feed_hours_remaining - dtFed).toFixed(6)));
      if (slot.feed_hours_remaining <= 1e-6) {
        slot.feed_hours_remaining = 0;
      }
    }

    // 2. Pha Bỏ Đói (Unfed Phase): 0..48h tạm ngưng sinh sản; >48h giảm -25%/24h Thích Nghi; 0% -> Chết Sạch Ô
    const dtUnfed = elapsedHours - dtFed;
    if (dtUnfed > 0) {
      const prevStarved = Math.max(0, Number(slot.starved_hours || 0));
      const newStarved = prevStarved + dtUnfed;
      const decayHours = Math.max(0, newStarved - POND_STARVE_GRACE_HOURS)
        - Math.max(0, prevStarved - POND_STARVE_GRACE_HOURS);
      slot.starved_hours = Number(newStarved.toFixed(6));

      if (decayHours > 0) {
        const decayPct = decayHours * POND_STARVE_DECAY_PCT_PER_HOUR;
        slot.acclimation_pct = Math.max(0, Number((slot.acclimation_pct - decayPct).toFixed(4)));
        if (slot.acclimation_pct <= 1e-4) {
          const deathRecord = {
            slot_index: slot.slot_index,
            fish_id: slot.fish_id,
            fish_name: fishMeta.name,
            broodstock_lost: slot.broodstock_qty,
            offspring_lost: slot.offspring_qty,
            shimmer_lost: slot.shimmer_offspring_qty,
            starved_hours: Number(newStarved.toFixed(1)),
            died_at: new Date(nowMs).toISOString(),
            died_at_ms: nowMs,
          };
          deathLog.push(deathRecord);
          if (deathLog.length > 20) deathLog.splice(0, deathLog.length - 20);
          diedSlots.push(deathRecord);

          slots[i] = {
            ...makeEmptySlot(slot.slot_index, nowMs),
            just_died: true,
          };
          continue;
        }
      }
    }

    slot.last_settled_at_ms = nowMs;
  }

  return {
    slots,
    deathLog,
    diedSlots,
    changed,
    gate,
    season,
    nowMs,
  };
}

async function readFeedInventoryCounts(db, cleanId) {
  const { data: rows, error } = await db
    .from('user_inventory')
    .select('item_id, quantity')
    .eq('user_id', cleanId)
    .in('item_id', POND_FEED_IDS);
  if (error) {
    throw new Error(`FishPond read feed inventory failed: ${error.message}`);
  }
  const counts = {
    fish_feed_basic: 0,
    fish_feed_spirit: 0,
    fish_feed_mythic: 0,
  };
  for (const r of rows || []) {
    const id = String(r?.item_id || '').trim();
    if (POND_FEED_BY_ID[id]) {
      counts[id] = Math.max(0, Math.floor(Number(r?.quantity || 0)));
    }
  }
  return counts;
}

function buildLatestDeathBySlot(deathLog) {
  const map = new Map();
  for (const entry of deathLog || []) {
    if (!entry || !entry.slot_index) continue;
    map.set(Number(entry.slot_index), entry);
  }
  return map;
}

function enrichPondSlotForClient(slot, slotIndex, unlockedSlots, season, latestDeathMap) {
  const unlocked = slotIndex <= unlockedSlots;
  const spec = POND_SLOT_UNLOCK_BY_INDEX[slotIndex] || {};
  const isActive = unlocked && Boolean(slot.fish_id) && Number(slot.broodstock_qty || 0) > 0;
  const fishMeta = isActive ? FISH_BY_ID[slot.fish_id] : null;
  const seasonalMatch = Boolean(fishMeta?.season_id && fishMeta.season_id === season.season_id);

  let effectiveRatePerDay = 0;
  if (isActive && fishMeta && Number(slot.feed_hours_remaining || 0) > 0) {
    const feedEff = getPondFeedEffect(slot.feed_id, fishMeta.rarity_key);
    const baseRate = Number(POND_BASE_OFFSPRING_PER_DAY[fishMeta.rarity_key] || 4.0);
    const acclimMult = Math.max(0, Math.min(1, Number(slot.acclimation_pct || 0) / 100));
    const seasonMult = seasonalMatch ? POND_SEASON_MATCH_MULT : 1.0;
    effectiveRatePerDay = Number((baseRate * feedEff.speed_mult * acclimMult * seasonMult).toFixed(3));
  }

  let lastDeath = null;
  if (unlocked && !isActive) {
    const d = latestDeathMap.get(slotIndex);
    if (d) {
      const diedMs = Number(d.died_at_ms || (d.died_at ? new Date(d.died_at).getTime() : 0));
      const clearedMs = Number(slot.last_cleared_at_ms || 0);
      if (diedMs >= clearedMs) {
        lastDeath = d;
      }
    }
  }

  return {
    slot_index: slotIndex,
    unlocked,
    req_level: spec.req_level || 10,
    req_catches: spec.req_catches || 5,
    cost_lt: spec.cost_lt || 0,
    cost_np: spec.cost_np || 0,
    cost_scales: spec.cost_scales || 0,
    fish_id: isActive ? slot.fish_id : null,
    fish_name: fishMeta?.name || null,
    rarity_key: fishMeta?.rarity_key || null,
    rarity: fishMeta?.rarity || null,
    seasonal_match: seasonalMatch,
    broodstock_qty: isActive ? slot.broodstock_qty : 0,
    offspring_qty: isActive ? slot.offspring_qty : 0,
    shimmer_offspring_qty: isActive ? slot.shimmer_offspring_qty : 0,
    total_fish_qty: isActive ? slot.broodstock_qty + slot.offspring_qty : 0,
    feed_id: isActive ? slot.feed_id : null,
    feed_name: isActive && slot.feed_id ? (POND_FEED_BY_ID[slot.feed_id]?.name || slot.feed_id) : null,
    feed_hours_remaining: isActive ? Number(Number(slot.feed_hours_remaining || 0).toFixed(2)) : 0,
    starved_hours: isActive ? Number(Number(slot.starved_hours || 0).toFixed(2)) : 0,
    acclimation_pct: isActive ? Number(Number(slot.acclimation_pct || 0).toFixed(2)) : 0,
    breed_progress: isActive ? Number(Number(slot.breed_progress || 0).toFixed(4)) : 0,
    effective_rate_per_day: effectiveRatePerDay,
    just_died: Boolean(slot.just_died),
    last_death: lastDeath,
  };
}

function buildPondHubPayload({
  cleanId,
  user,
  profile,
  settled,
  feedCounts,
  todayKey,
  headlineNote = '',
}) {
  const harvestMap = normalizePondHarvest(profile.pond_harvest_json);
  const dailyEx = normalizeDailyPondExchangeCounters(profile, todayKey);
  const latestDeathMap = buildLatestDeathBySlot(settled.deathLog);
  const unlockedSlots = settled.gate.effectiveUnlockedSlots;

  const clientSlots = settled.slots.map((s, idx) =>
    enrichPondSlotForClient(s, idx + 1, unlockedSlots, settled.season, latestDeathMap),
  );

  let harvestTotalQty = 0;
  let harvestShimmerQty = 0;
  for (const h of Object.values(harvestMap)) {
    harvestTotalQty += h.qty;
    harvestShimmerQty += h.shimmer_qty;
  }

  const cardData = {
    user_id: cleanId,
    username: user.username || `Tu Sĩ #${cleanId.slice(-4)}`,
    unlocked_slots: unlockedSlots,
    season_id: settled.season.season_id,
    season_name: settled.season.name,
    harvest_total_qty: harvestTotalQty,
    harvest_shimmer_qty: harvestShimmerQty,
    exchange_lt_today: dailyEx.ltToday,
    exchange_lt_cap: POND_EXCHANGE_DAILY_LT_HARD_CAP,
    exchange_np_today: dailyEx.npToday,
    exchange_np_cap: POND_EXCHANGE_DAILY_NP_HARD_CAP,
    slots: clientSlots,
  };
  const sig = computeFishPondCardSignature(cardData);
  const imageUrl = `${PUBLIC_BASE_URL}/api/fishing/pond-card/${cleanId}.webp?sig=${sig}`;
  const bannerUrl = publicAssetUrl(POND_BANNER_FILE);

  const nextSpec = unlockedSlots < POND_MAX_SLOTS
    ? (unlockedSlots === 0 ? POND_SLOT_UNLOCK_BY_INDEX[1] : POND_SLOT_UNLOCK_BY_INDEX[unlockedSlots + 1])
    : null;

  const activeSlots = clientSlots.filter((s) => s.fish_id);
  const readyHarvestOffspring = activeSlots.reduce((sum, s) => sum + s.offspring_qty, 0);

  const feedSummaryStr = POND_FEEDS.map(
    (f) => `${em(f.emoji_key, em('su_sparkle'))} **${f.short_name}:** \`${feedCounts[f.feed_id] || 0}\``,
  ).join(' • ');

  const slotBullets = clientSlots.map((s) => {
    if (!s.unlocked) {
      const reqStr = s.cost_lt > 0
        ? `Lv.${s.req_level}+ • ${s.cost_lt.toLocaleString('vi-VN')} LT + ${s.cost_np} NP${s.cost_scales > 0 ? ` + ${s.cost_scales} Vảy` : ''}`
        : `Lv.${POND_STARTER_MIN_LEVEL}+ & Câu >= ${POND_STARTER_MIN_CATCHES} cá (Miễn phí)`;
      return `\u00A0\u00A0↳ Ô #${s.slot_index} *(Chưa mở)* — ${reqStr}`;
    }
    if (!s.fish_id) {
      if (s.last_death) {
        return `\u00A0\u00A0↳ Ô #${s.slot_index} *(Trống • ĐÃ CHẾT ĐÓI)* — **${s.last_death.fish_name}** chết do bỏ đói quá hạn`;
      }
      return `\u00A0\u00A0↳ Ô #${s.slot_index} *(Trống)* — Sẵn sàng thả 2 cá thường`;
    }
    const feedTxt = s.feed_hours_remaining > 0
      ? `${POND_FEED_BY_ID[s.feed_id]?.short_name || 'Cám'} (\`${s.feed_hours_remaining.toFixed(1)}h/72h\`)`
      : `**BỎ ĐÓI ${s.starved_hours.toFixed(1)}h**`;
    const seasonTag = s.seasonal_match ? ' • **+15% Mùa**' : '';
    const shimTag = s.shimmer_offspring_qty > 0 ? ` (${s.shimmer_offspring_qty} Ánh Kim)` : '';
    return `\u00A0\u00A0↳ Ô #${s.slot_index}: ${em(s.fish_id, em('su_sparkle'))} **${s.fish_name}** — \`${s.total_fish_qty}/8\` (${s.offspring_qty} con${shimTag}) • Thích nghi \`${Math.round(s.acclimation_pct)}%\` • ${feedTxt}${seasonTag}`;
  });

  const deathAlertLine = settled.diedSlots.length > 0
    ? `• ${uiEm('ui_warn')} **Cảnh Báo Chết Đói:** ${settled.diedSlots.map((d) => `Ô #${d.slot_index} (**${d.fish_name}**)`).join(', ')} vừa tụt Thích Nghi xuống \`0%\` và chết sạch!`
    : '';

  const descLines = [
    headlineNote ? `• ${headlineNote}` : '',
    deathAlertLine,
    !settled.gate.meetsStarterGate
      ? `• ${uiEm('ui_lock')} **Điều Kiện Khai Hồ:** Đạt **Lv.${POND_STARTER_MIN_LEVEL}+** (hiện Lv.${settled.gate.level}) và câu thành công **>= ${POND_STARTER_MIN_CATCHES} cá** (hiện ${settled.gate.totalCatches}) để mở miễn phí **2 Ô đầu**!`
      : `• ${em('fish_p1_nguyet_anh_cam_ly', em('su_sparkle'))} **Tổng Quan Linh Ngư Trì:** Đã mở **${unlockedSlots}/${POND_MAX_SLOTS} Ô** • Đang nuôi **${activeSlots.length}** loài • Chờ thu hoạch **${readyHarvestOffspring}** cá con`,
    `• ${em('fish_token_ngu_phu', em('su_linhthach'))} **Giỏ Thu Hoạch (/exchange fish) & Thức Ăn:**`,
    `\u00A0\u00A0↳ Giỏ thu hoạch riêng: **${harvestTotalQty}** con (*${harvestShimmerQty} Ánh Kim*) • Trần hôm nay: **${dailyEx.ltToday.toLocaleString('vi-VN')}/${POND_EXCHANGE_DAILY_LT_HARD_CAP.toLocaleString('vi-VN')}** ${em('su_linhthach')} • **${dailyEx.npToday}/${POND_EXCHANGE_DAILY_NP_HARD_CAP}** ${em('fish_token_ngu_phu')}`,
    `\u00A0\u00A0↳ Thức ăn trong túi: ${feedSummaryStr}`,
    nextSpec && settled.gate.meetsStarterGate
      ? `• **Mở Ô #${nextSpec.slot_index} Kế Tiếp:** Yêu cầu **Lv.${nextSpec.req_level}+** • Chi phí: **${nextSpec.cost_lt.toLocaleString('vi-VN')}** ${em('su_linhthach')} + **${nextSpec.cost_np}** ${em('fish_token_ngu_phu')}${nextSpec.cost_scales > 0 ? ` + **${nextSpec.cost_scales} Vảy Hải Vương**` : ''}`
      : '',
    `• **Chi Tiết 8 Ô Nuôi Cá (Tiết Khí: ${settled.season.name}):**`,
    ...slotBullets,
  ].filter(Boolean);

  return {
    success: true,
    status: 200,
    user_id: cleanId,
    starter_unlocked: settled.gate.meetsStarterGate,
    unlocked_slots: unlockedSlots,
    max_slots: POND_MAX_SLOTS,
    season: {
      season_id: settled.season.season_id,
      name: settled.season.name,
    },
    slots: clientSlots,
    died_slots: settled.diedSlots,
    feed_counts: feedCounts,
    harvest_bag: harvestMap,
    harvest_total_qty: harvestTotalQty,
    harvest_shimmer_qty: harvestShimmerQty,
    exchange_daily: {
      date: dailyEx.exchangeDate,
      lt_today: dailyEx.ltToday,
      lt_cap: POND_EXCHANGE_DAILY_LT_HARD_CAP,
      lt_remaining: Math.max(0, POND_EXCHANGE_DAILY_LT_HARD_CAP - dailyEx.ltToday),
      np_today: dailyEx.npToday,
      np_cap: POND_EXCHANGE_DAILY_NP_HARD_CAP,
      np_remaining: Math.max(0, POND_EXCHANGE_DAILY_NP_HARD_CAP - dailyEx.npToday),
    },
    card_sig: sig,
    card_payload: { ...cardData, sig },
    thumbnail_url: bannerUrl,
    banner_image_url: bannerUrl,
    image_url: imageUrl,
    title: `${em('fish_p7_am_duong_song_ly', em('su_sparkle'))} LINH NGƯ TRÌ — HỒ NUÔI 8 Ô (/cauca)`,
    description: descLines.join('\n'),
    message: descLines.join('\n'),
  };
}

/**
 * 1. GET /api/fishing/pond/hub/:userId — Hub Linh Ngư Trì (tự động quyết toán lazy & mở miễn phí Ô #1-2)
 */
export async function getFishPondHub(userId, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'LINH NGƯ TRÌ');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, rng, todayKey } = ctx;

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'LINH NGƯ TRÌ', description: desc, message: desc };
    }

    const [settled, feedCounts] = await Promise.all([
      Promise.resolve(settlePondSlotsState(profile, user, now, rng)),
      readFeedInventoryCounts(db, cleanId),
    ]);

    if (settled.changed) {
      const patch = {
        pond_slots_json: serializePondSlots(settled.slots),
        pond_death_log_json: settled.deathLog,
      };
      if (settled.gate.meetsStarterGate && Number(profile.pond_slots_unlocked || 0) < POND_STARTER_FREE_SLOTS) {
        patch.pond_slots_unlocked = POND_STARTER_FREE_SLOTS;
      }
      await updateFishingProfileRow(db, cleanId, patch);
      profile.pond_slots_json = patch.pond_slots_json;
      profile.pond_death_log_json = patch.pond_death_log_json;
      if (patch.pond_slots_unlocked) profile.pond_slots_unlocked = patch.pond_slots_unlocked;
    }

    return buildPondHubPayload({ cleanId, user, profile, settled, feedCounts, todayKey });
  });
}

/**
 * 2. POST /api/fishing/pond/unlock — Mở khóa Ô #3..#8 (atomic LT + Ngư Phù + Vảy Hải Vương, rollback LT nếu lỗi)
 */
export async function unlockFishPondSlot(userId, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'MỞ Ô LINH NGƯ TRÌ');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, rng, todayKey } = ctx;

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'MỞ Ô LINH NGƯ TRÌ', description: desc, message: desc };
    }

    const settled = settlePondSlotsState(profile, user, now, rng);
    if (settled.changed) {
      const sPatch = {
        pond_slots_json: serializePondSlots(settled.slots),
        pond_death_log_json: settled.deathLog,
      };
      if (settled.gate.meetsStarterGate && Number(profile.pond_slots_unlocked || 0) < POND_STARTER_FREE_SLOTS) {
        sPatch.pond_slots_unlocked = POND_STARTER_FREE_SLOTS;
      }
      await updateFishingProfileRow(db, cleanId, sPatch);
      if (sPatch.pond_slots_unlocked) profile.pond_slots_unlocked = sPatch.pond_slots_unlocked;
    }

    if (!settled.gate.meetsStarterGate) {
      const desc = `• Cần đạt **Lv.${POND_STARTER_MIN_LEVEL}+** (hiện Lv.${settled.gate.level}) và câu tối thiểu **${POND_STARTER_MIN_CATCHES} cá** (hiện ${settled.gate.totalCatches}) để khai mở **2 Ô đầu miễn phí** trước!`;
      return {
        success: false,
        status: 200,
        error: 'POND_STARTER_GATE_LOCKED',
        title: `${uiEm('ui_lock')} CHƯA ĐỦ ĐIỀU KIỆN KHAI HỒ`,
        description: desc,
        message: desc,
      };
    }

    const curUnlocked = settled.gate.effectiveUnlockedSlots;
    if (curUnlocked >= POND_MAX_SLOTS) {
      const desc = `• Linh Ngư Trì của bạn đã mở tối đa **${POND_MAX_SLOTS}/${POND_MAX_SLOTS} Ô**!`;
      return {
        success: false,
        status: 200,
        error: 'POND_MAX_SLOTS_REACHED',
        title: 'ĐÃ MỞ TỐI ĐA 8/8 Ô',
        description: desc,
        message: desc,
      };
    }

    const nextSlotIdx = curUnlocked + 1;
    const spec = POND_SLOT_UNLOCK_BY_INDEX[nextSlotIdx];
    if (settled.gate.level < spec.req_level) {
      const desc = `• Mở **Ô #${nextSlotIdx}** yêu cầu tu vi tối thiểu **Lv.${spec.req_level}+** *(hiện tại: Lv.${settled.gate.level})*.`;
      return {
        success: false,
        status: 200,
        error: 'LEVEL_TOO_LOW',
        required_level: spec.req_level,
        current_level: settled.gate.level,
        title: `${uiEm('ui_lock')} CHƯA ĐỦ CẢNH GIỚI`,
        description: desc,
        message: desc,
      };
    }

    const curLt = Math.max(0, Math.floor(Number(user.linh_thach || 0)));
    const curNp = Math.max(0, Math.floor(Number(profile.ngu_phu || 0)));
    const curScales = Math.max(0, Math.floor(Number(profile.sea_boss_scales || 0)));

    if (curLt < spec.cost_lt) {
      const desc = `• Mở **Ô #${nextSlotIdx}** cần **${spec.cost_lt.toLocaleString('vi-VN')}** ${em('su_linhthach')} *(hiện có: ${curLt.toLocaleString('vi-VN')})*.`;
      return {
        success: false,
        status: 200,
        error: 'INSUFFICIENT_LINH_THACH',
        required: spec.cost_lt,
        balance: curLt,
        title: `${uiEm('ui_cross')} KHÔNG ĐỦ LINH THẠCH`,
        description: desc,
        message: desc,
      };
    }
    if (curNp < spec.cost_np) {
      const desc = `• Mở **Ô #${nextSlotIdx}** cần **${spec.cost_np.toLocaleString('vi-VN')}** ${em('fish_token_ngu_phu')} **Ngư Phù** *(hiện có: ${curNp.toLocaleString('vi-VN')})*.`;
      return {
        success: false,
        status: 200,
        error: 'INSUFFICIENT_NGU_PHU',
        required: spec.cost_np,
        balance: curNp,
        title: `${uiEm('ui_cross')} KHÔNG ĐỦ NGƯ PHÙ`,
        description: desc,
        message: desc,
      };
    }
    if (curScales < spec.cost_scales) {
      const desc = `• Mở **Ô #${nextSlotIdx}** cần **${spec.cost_scales}× Vảy Hải Vương** *(hiện có: ${curScales})*! Hãy săn Thủy Quái Hải Vương tại \`/cauca\`.`;
      return {
        success: false,
        status: 200,
        error: 'INSUFFICIENT_SEA_BOSS_SCALES',
        required: spec.cost_scales,
        balance: curScales,
        title: `${uiEm('ui_cross')} THIẾU VẢY HẢI VƯƠNG`,
        description: desc,
        message: desc,
      };
    }

    // 1. Trừ LT nguyên tử trước
    let ltDeducted = false;
    let nextLtBalance = curLt;
    if (spec.cost_lt > 0) {
      const ltRes = await adjustUserLinhThachAtomic(cleanId, -spec.cost_lt, { client: db });
      if (!ltRes.ok) {
        const desc = `• Khấu trừ Linh Thạch thất bại (${ltRes.error || 'INSUFFICIENT_LT'}).`;
        return {
          success: false,
          status: 200,
          error: 'INSUFFICIENT_LINH_THACH',
          title: `${uiEm('ui_cross')} KHÔNG ĐỦ LINH THẠCH`,
          description: desc,
          message: desc,
        };
      }
      ltDeducted = true;
      nextLtBalance = Number(ltRes.newBalance ?? (curLt - spec.cost_lt));
    }

    const nextNp = curNp - spec.cost_np;
    const nextScales = curScales - spec.cost_scales;
    try {
      await updateFishingProfileRow(db, cleanId, {
        pond_slots_unlocked: nextSlotIdx,
        ngu_phu: nextNp,
        sea_boss_scales: nextScales,
        pond_slots_json: serializePondSlots(settled.slots),
        pond_death_log_json: settled.deathLog,
      });
    } catch (err) {
      if (ltDeducted && spec.cost_lt > 0) {
        await adjustUserLinhThachAtomic(cleanId, spec.cost_lt, { client: db }).catch(() => {});
      }
      throw err;
    }

    user.linh_thach = nextLtBalance;
    profile.pond_slots_unlocked = nextSlotIdx;
    profile.ngu_phu = nextNp;
    profile.sea_boss_scales = nextScales;
    settled.gate.effectiveUnlockedSlots = nextSlotIdx;

    const feedCounts = await readFeedInventoryCounts(db, cleanId);
    const hub = buildPondHubPayload({
      cleanId,
      user,
      profile,
      settled,
      feedCounts,
      todayKey,
      headlineNote: `${uiEm('ui_check')} Đã khai mở **Ô Linh Ngư Trì #${nextSlotIdx}/${POND_MAX_SLOTS}**! *(-${spec.cost_lt.toLocaleString('vi-VN')} LT, -${spec.cost_np} Ngư Phù${spec.cost_scales > 0 ? `, -${spec.cost_scales} Vảy Hải Vương` : ''})*`,
    });

    return {
      ...hub,
      unlocked_slot_index: nextSlotIdx,
      cost_lt: spec.cost_lt,
      cost_np: spec.cost_np,
      cost_scales: spec.cost_scales,
      linh_thach: nextLtBalance,
      ngu_phu: nextNp,
      sea_boss_scales: nextScales,
    };
  });
}

/**
 * 3. POST /api/fishing/pond/stock — Thả 2 cá thường vật lý từ fish_bag_json vào 1 ô trống
 */
export async function stockFishPondSlot(userId, { fishId, slotIndex = null } = {}, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'THẢ CÁ VÀO LINH NGƯ TRÌ');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, rng, todayKey } = ctx;

  const rawFishInput = String(fishId || '').trim();
  if (!rawFishInput) {
    const desc = 'Vui lòng chọn loài cá hợp lệ để thả vào Linh Ngư Trì.';
    return { success: false, status: 400, error: 'INVALID_FISH_ID', title: 'THẢ CÁ VÀO HỒ', description: desc, message: desc };
  }

  let parsedSlot = null;
  if (slotIndex !== null && slotIndex !== undefined && String(slotIndex).trim() !== '') {
    parsedSlot = parsePositiveSafeInt(slotIndex, { min: 1, max: POND_MAX_SLOTS });
    if (parsedSlot === null) {
      const desc = `Số ô Linh Ngư Trì phải từ \`1\` đến \`${POND_MAX_SLOTS}\`.`;
      return { success: false, status: 400, error: 'INVALID_POND_SLOT', title: 'THẢ CÁ VÀO HỒ', description: desc, message: desc };
    }
  }

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'THẢ CÁ VÀO HỒ', description: desc, message: desc };
    }

    const settled = settlePondSlotsState(profile, user, now, rng);
    if (settled.changed) {
      await updateFishingProfileRow(db, cleanId, {
        pond_slots_json: serializePondSlots(settled.slots),
        pond_death_log_json: settled.deathLog,
      });
    }

    if (!settled.gate.meetsStarterGate) {
      const desc = `• Cần đạt **Lv.${POND_STARTER_MIN_LEVEL}+** và câu tối thiểu **${POND_STARTER_MIN_CATCHES} cá** trước khi sử dụng Linh Ngư Trì!`;
      return { success: false, status: 200, error: 'POND_STARTER_GATE_LOCKED', title: `${uiEm('ui_lock')} HỒ NUÔI CHƯA MỞ`, description: desc, message: desc };
    }

    const bag = normalizeFishBag(profile.fish_bag_json);
    const reservedSet = getAquariumReservedFishSet(profile.aquarium_slots_json);
    const stockableIds = Object.entries(bag)
      .filter(([fid, info]) => {
        const normalQty = Math.max(0, (info?.qty || 0) - (info?.golden_qty || 0));
        const unreserved = Math.max(0, (info?.qty || 0) - (reservedSet.has(fid) ? 1 : 0));
        return Math.min(normalQty, unreserved) >= POND_BROODSTOCK_PER_SLOT;
      })
      .map(([fid]) => fid);
    const ownedIds = Object.keys(bag);

    const cleanFishId = resolveFishInput(rawFishInput, stockableIds) || resolveFishInput(rawFishInput, ownedIds) || '';
    const fishMeta = cleanFishId ? FISH_BY_ID[cleanFishId] : null;
    if (!fishMeta) {
      const desc = `Mã hoặc tên loài cá \`${rawFishInput}\` không tồn tại.`;
      return { success: false, status: 400, error: 'INVALID_FISH_ID', title: 'THẢ CÁ VÀO HỒ', description: desc, message: desc };
    }

    // Kiểm tra trùng loài trên toàn 8 ô
    const unlockedSlots = settled.gate.effectiveUnlockedSlots;
    const dupSlot = settled.slots.find((s) => s.fish_id === cleanFishId && s.broodstock_qty > 0);
    if (dupSlot) {
      const desc = `• Loài **${fishMeta.name}** đã đang nuôi ở **Ô #${dupSlot.slot_index}**! Mỗi ô Linh Ngư Trì chỉ nuôi **1 loài cá riêng biệt**.`;
      return {
        success: false,
        status: 200,
        error: 'DUPLICATE_POND_SPECIES',
        title: `${uiEm('ui_warn')} TRÙNG LOÀI TRONG HỒ`,
        description: desc,
        message: desc,
      };
    }

    // Tìm ô trống đích
    let targetSlotIdx = parsedSlot;
    if (targetSlotIdx !== null) {
      if (targetSlotIdx > unlockedSlots) {
        const desc = `• **Ô #${targetSlotIdx}** chưa được mở khóa! Hãy bấm **[Mở Ô Hồ Cá]** trước.`;
        return { success: false, status: 200, error: 'POND_SLOT_LOCKED', title: `${uiEm('ui_lock')} Ô CHƯA MỞ KHÓA`, description: desc, message: desc };
      }
      const target = settled.slots[targetSlotIdx - 1];
      if (target.fish_id && target.broodstock_qty > 0) {
        const desc = `• **Ô #${targetSlotIdx}** đang nuôi **${FISH_BY_ID[target.fish_id]?.name || target.fish_id}**! Hãy chọn ô trống khác hoặc **Xả Ô** trước.`;
        return { success: false, status: 200, error: 'POND_SLOT_OCCUPIED', title: `${uiEm('ui_warn')} Ô ĐÃ CÓ CÁ`, description: desc, message: desc };
      }
    } else {
      const empty = settled.slots.find((s) => s.slot_index <= unlockedSlots && (!s.fish_id || s.broodstock_qty <= 0));
      if (!empty) {
        const desc = `• Tất cả **${unlockedSlots}/${unlockedSlots} Ô** đã có cá! Hãy mở thêm ô hoặc Xả bớt ô cũ.`;
        return { success: false, status: 200, error: 'POND_ALL_SLOTS_FULL', title: `${uiEm('ui_warn')} HỒ NUÔI ĐÃ ĐẦY`, description: desc, message: desc };
      }
      targetSlotIdx = empty.slot_index;
    }

    // Kiểm tra đủ 2 cá THƯỜNG (KHÔNG cướp cá Hoàng Kim & KHÔNG cướp 1 con giữ trong Bể Thủy Cung!)
    const bagEntry = bag[cleanFishId] || { qty: 0, golden_qty: 0 };
    const totalOwned = Math.max(0, Number(bagEntry.qty || 0));
    const goldenOwned = Math.max(0, Number(bagEntry.golden_qty || 0));
    const normalOwned = Math.max(0, totalOwned - goldenOwned);
    const reservedCount = reservedSet.has(cleanFishId) ? 1 : 0;
    const availNormal = Math.min(normalOwned, Math.max(0, totalOwned - reservedCount));

    if (availNormal < POND_BROODSTOCK_PER_SLOT) {
      const hintParts = [];
      if (goldenOwned > 0) hintParts.push(`${goldenOwned} con Hoàng Kim được bảo vệ`);
      if (reservedCount > 0) hintParts.push('1 con giữ trong Bể Thủy Cung');
      const hint = hintParts.length > 0 ? ` *(${hintParts.join(', ')})*` : '';
      const desc = `• Thả giống **${fishMeta.name}** cần **${POND_BROODSTOCK_PER_SLOT} con cá thường** khả dụng trong giỏ${hint} — hiện có: **${availNormal}** con thường khả dụng.`;
      return {
        success: false,
        status: 200,
        error: 'INSUFFICIENT_NORMAL_FISH_FOR_POND',
        available_normal: availNormal,
        title: `${uiEm('ui_cross')} KHÔNG ĐỦ 2 CÁ THƯỜNG ĐỂ THẢ`,
        description: desc,
        message: desc,
      };
    }

    // Trừ vật lý 2 cá thường (preferNormalFirst: true, đảm bảo goldenRemoved === 0)
    const rem = removeFishFromNormalizedBag(bag, cleanFishId, POND_BROODSTOCK_PER_SLOT, { preferNormalFirst: true });
    if (rem.removed !== POND_BROODSTOCK_PER_SLOT || rem.goldenRemoved > 0) {
      const desc = '• Không thể trích xuất đúng 2 cá thường từ giỏ cá.';
      return { success: false, status: 200, error: 'INSUFFICIENT_NORMAL_FISH_FOR_POND', title: 'THẢ CÁ THẤT BẠI', description: desc, message: desc };
    }

    settled.slots[targetSlotIdx - 1] = {
      slot_index: targetSlotIdx,
      fish_id: cleanFishId,
      broodstock_qty: POND_BROODSTOCK_PER_SLOT,
      offspring_qty: 0,
      shimmer_offspring_qty: 0,
      feed_id: null,
      feed_hours_remaining: 0,
      starved_hours: 0,
      acclimation_pct: POND_ACCLIMATION_INITIAL_PCT,
      breed_progress: 0,
      stocked_at_ms: settled.nowMs,
      last_settled_at_ms: settled.nowMs,
    };

    const nextBagSerialized = serializeFishBag(bag);
    const nextSlotsSerialized = serializePondSlots(settled.slots);
    await updateFishingProfileRow(db, cleanId, {
      fish_bag_json: nextBagSerialized,
      pond_slots_json: nextSlotsSerialized,
      pond_death_log_json: settled.deathLog,
    });
    profile.fish_bag_json = nextBagSerialized;
    profile.pond_slots_json = nextSlotsSerialized;

    const feedCounts = await readFeedInventoryCounts(db, cleanId);
    const hub = buildPondHubPayload({
      cleanId,
      user,
      profile,
      settled,
      feedCounts,
      todayKey,
      headlineNote: `${uiEm('ui_check')} Đã thả **2× ${fishMeta.name}** (cá thường) vào **Ô #${targetSlotIdx}**! *(Thích nghi khởi đầu: \`40%\` -> \`70%\` -> \`100%\` — Hãy rải thức ăn ngay để cá bắt đầu sinh sản!)*`,
    });

    return {
      ...hub,
      stocked_slot_index: targetSlotIdx,
      fish_id: cleanFishId,
      fish_name: fishMeta.name,
    };
  });
}

/**
 * 4. POST /api/fishing/pond/feed — Cho ăn 1 ô hoặc tất cả ô sống tương thích (+24h/túi, tối đa 72h/ô)
 */
export async function feedFishPondSlots(userId, { feedId, slotIndex = null, bags = 1 } = {}, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'CHO ĂN LINH NGƯ TRÌ');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, rng, todayKey } = ctx;

  const cleanFeedId = resolvePondFeedInput(feedId);
  const feedMeta = cleanFeedId ? POND_FEED_BY_ID[cleanFeedId] : null;
  if (!feedMeta) {
    const desc = `Loại thức ăn hồ cá \`${feedId || ''}\` không hợp lệ! Hãy chọn \`fish_feed_basic\`, \`fish_feed_spirit\` hoặc \`fish_feed_mythic\`.`;
    return { success: false, status: 400, error: 'INVALID_FEED_ID', title: 'CHO ĂN LINH NGƯ TRÌ', description: desc, message: desc };
  }

  const reqBags = parsePositiveSafeInt(bags ?? 1, { min: 1, max: 200 });
  if (reqBags === null) {
    const desc = 'Số túi thức ăn phải là số nguyên dương từ 1 đến 200.';
    return { success: false, status: 400, error: 'INVALID_POND_BAGS', title: 'CHO ĂN LINH NGƯ TRÌ', description: desc, message: desc };
  }

  let targetAll = false;
  let parsedSlot = null;
  const rawSlotStr = slotIndex === null || slotIndex === undefined ? '' : String(slotIndex).trim().toLowerCase();
  if (!rawSlotStr || rawSlotStr === 'all' || rawSlotStr === 'tat_ca' || /^\{.+\}$/.test(rawSlotStr)) {
    targetAll = true;
  } else {
    parsedSlot = parsePositiveSafeInt(rawSlotStr, { min: 1, max: POND_MAX_SLOTS });
    if (parsedSlot === null) {
      const desc = `Vị trí ô cho ăn phải từ \`1\` đến \`${POND_MAX_SLOTS}\` hoặc \`all\`.`;
      return { success: false, status: 400, error: 'INVALID_POND_SLOT', title: 'CHO ĂN LINH NGƯ TRÌ', description: desc, message: desc };
    }
  }

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'CHO ĂN LINH NGƯ TRÌ', description: desc, message: desc };
    }

    // BẮT BUỘC quyết toán lazy TRƯỚC khi cho ăn! Nếu ô vừa chết đói, KHÔNG được trừ túi thức ăn!
    const settled = settlePondSlotsState(profile, user, now, rng);
    if (settled.changed) {
      await updateFishingProfileRow(db, cleanId, {
        pond_slots_json: serializePondSlots(settled.slots),
        pond_death_log_json: settled.deathLog,
      });
    }

    const unlockedSlots = settled.gate.effectiveUnlockedSlots;
    const feedCounts = await readFeedInventoryCounts(db, cleanId);
    const ownedBags = feedCounts[cleanFeedId] || 0;

    let candidateSlots = [];
    if (!targetAll) {
      if (parsedSlot > unlockedSlots) {
        const desc = `• **Ô #${parsedSlot}** chưa được mở khóa!`;
        return { success: false, status: 200, error: 'POND_SLOT_LOCKED', title: `${uiEm('ui_lock')} Ô CHƯA MỞ`, description: desc, message: desc };
      }
      const justDiedTarget = settled.diedSlots.find((d) => d.slot_index === parsedSlot);
      if (justDiedTarget) {
        const desc = `• ${uiEm('ui_warn')} **Ô #${parsedSlot} (${justDiedTarget.fish_name})** vừa chết đói do bỏ đói quá hạn (\`0%\` Thích Nghi) — toàn bộ cá đã mất và **không tiêu tốn thức ăn**! Hãy thả cá mới trước.`;
        return {
          success: false,
          status: 200,
          error: 'POND_SLOT_DIED',
          died_slots: settled.diedSlots,
          bags_consumed: 0,
          title: `${uiEm('ui_warn')} Ô CÁ ĐÃ CHẾT ĐÓI`,
          description: desc,
          message: desc,
        };
      }
      const target = settled.slots[parsedSlot - 1];
      if (!target.fish_id || target.broodstock_qty <= 0) {
        const desc = `• **Ô #${parsedSlot}** đang trống, chưa có cá để cho ăn! *(Không tiêu tốn thức ăn)*`;
        return {
          success: false,
          status: 200,
          error: 'POND_SLOT_EMPTY',
          bags_consumed: 0,
          title: `${uiEm('ui_warn')} Ô ĐANG TRỐNG`,
          description: desc,
          message: desc,
        };
      }
      const fishMeta = FISH_BY_ID[target.fish_id];
      const eff = getPondFeedEffect(cleanFeedId, fishMeta.rarity_key);
      if (eff.speed_mult <= 0) {
        const desc = `• **${feedMeta.name}** không tương thích với cá bậc **${fishMeta.rarity}** (**${fishMeta.name}**)! Hãy dùng **Tiên Tảo** hoặc **Long Tủy Hoàn**.`;
        return {
          success: false,
          status: 200,
          error: 'INCOMPATIBLE_FEED_TIER',
          bags_consumed: 0,
          title: `${uiEm('ui_cross')} THỨC ĂN KHÔNG TƯƠNG THÍCH`,
          description: desc,
          message: desc,
        };
      }
      if (target.feed_hours_remaining > 0 && target.feed_id && target.feed_id !== cleanFeedId) {
        const curName = POND_FEED_BY_ID[target.feed_id]?.name || target.feed_id;
        const desc = `• **Ô #${parsedSlot}** đang còn **${target.feed_hours_remaining.toFixed(1)}h** thức ăn **${curName}** — hãy dùng cùng loại hoặc chờ hết giờ ăn trước khi đổi loại khác!`;
        return {
          success: false,
          status: 200,
          error: 'FEED_TYPE_MISMATCH',
          bags_consumed: 0,
          title: `${uiEm('ui_warn')} KHÔNG THỂ TRỘN LOẠI THỨC ĂN`,
          description: desc,
          message: desc,
        };
      }
      if (POND_MAX_FEED_HOURS_PER_SLOT - target.feed_hours_remaining < POND_FEED_HOURS_PER_BAG - 1e-6) {
        const desc = `• **Ô #${parsedSlot}** hiện còn **${target.feed_hours_remaining.toFixed(1)}h/${POND_MAX_FEED_HOURS_PER_SLOT}h** thức ăn *(mỗi túi cộng ${POND_FEED_HOURS_PER_BAG}h — chỉ cho ăn thêm khi ô còn dưới hoặc bằng **${POND_MAX_FEED_HOURS_PER_SLOT - POND_FEED_HOURS_PER_BAG}h** để tránh lãng phí túi)*!`;
        return {
          success: false,
          status: 200,
          error: 'POND_SLOT_FEED_FULL',
          bags_consumed: 0,
          title: `${uiEm('ui_warn')} THỨC ĂN ĐÃ GẦN ĐẦY 72H`,
          description: desc,
          message: desc,
        };
      }
      candidateSlots = [target];
    } else {
      const aliveSlots = settled.slots.filter((s) => s.slot_index <= unlockedSlots && s.fish_id && s.broodstock_qty > 0);
      if (aliveSlots.length === 0) {
        if (settled.diedSlots.length > 0) {
          const desc = `• ${uiEm('ui_warn')} Các ô cá vừa chết đói hết sạch (${settled.diedSlots.map((d) => `Ô #${d.slot_index}`).join(', ')}) — **không tiêu tốn thức ăn**!`;
          return {
            success: false,
            status: 200,
            error: 'POND_SLOT_DIED',
            died_slots: settled.diedSlots,
            bags_consumed: 0,
            title: `${uiEm('ui_warn')} HỒ CÁ VỪA CHẾT ĐÓI`,
            description: desc,
            message: desc,
          };
        }
        const desc = '• Hồ cá hiện không có ô nào đang nuôi cá sống để cho ăn!';
        return {
          success: false,
          status: 200,
          error: 'POND_NO_ACTIVE_SLOTS',
          bags_consumed: 0,
          title: `${uiEm('ui_warn')} CHƯA CÓ CÁ TRONG HỒ`,
          description: desc,
          message: desc,
        };
      }
      const compatible = aliveSlots.filter((s) => {
        const fm = FISH_BY_ID[s.fish_id];
        return fm && getPondFeedEffect(cleanFeedId, fm.rarity_key).speed_mult > 0;
      });
      if (compatible.length === 0) {
        const desc = `• Không có ô nào trong hồ tương thích với **${feedMeta.name}**! Cá Thần Thoại/Vương Giả cần **Tiên Tảo** hoặc **Long Tủy Hoàn**.`;
        return {
          success: false,
          status: 200,
          error: 'INCOMPATIBLE_FEED_TIER',
          bags_consumed: 0,
          title: `${uiEm('ui_cross')} THỨC ĂN KHÔNG TƯƠNG THÍCH`,
          description: desc,
          message: desc,
        };
      }
      const nonMixed = compatible.filter((s) => s.feed_hours_remaining <= 0 || !s.feed_id || s.feed_id === cleanFeedId);
      if (nonMixed.length === 0) {
        const desc = `• Các ô tương thích đang còn thức ăn loại khác — hãy chờ hết thức ăn cũ hoặc chọn đúng loại thức ăn đang dùng!`;
        return {
          success: false,
          status: 200,
          error: 'FEED_TYPE_MISMATCH',
          bags_consumed: 0,
          title: `${uiEm('ui_warn')} ĐANG DÙNG LOẠI THỨC ĂN KHÁC`,
          description: desc,
          message: desc,
        };
      }
      candidateSlots = nonMixed.filter(
        (s) => POND_MAX_FEED_HOURS_PER_SLOT - s.feed_hours_remaining >= POND_FEED_HOURS_PER_BAG - 1e-6,
      );
      if (candidateSlots.length === 0) {
        const desc = `• Tất cả các ô tương thích đều đã trữ trên **${POND_MAX_FEED_HOURS_PER_SLOT - POND_FEED_HOURS_PER_BAG}h/${POND_MAX_FEED_HOURS_PER_SLOT}h** *(chưa đủ trống ${POND_FEED_HOURS_PER_BAG}h cho 1 túi mới — không tiêu hao thức ăn)*!`;
        return {
          success: false,
          status: 200,
          error: 'POND_SLOT_FEED_FULL',
          bags_consumed: 0,
          title: `${uiEm('ui_warn')} THỨC ĂN ĐÃ GẦN ĐẦY 72H`,
          description: desc,
          message: desc,
        };
      }
    }

    if (ownedBags <= 0) {
      const desc = `• Trong túi không có ${em(feedMeta.emoji_key, em('su_sparkle'))} **${feedMeta.name}**! Hãy mua tại \`/shop\` (*${feedMeta.price.toLocaleString('vi-VN')} LT/túi*).`;
      return {
        success: false,
        status: 200,
        error: 'INSUFFICIENT_FEED_BAGS',
        bags_consumed: 0,
        title: `${uiEm('ui_cross')} HẾT THỨC ĂN TRONG TÚI`,
        description: desc,
        message: desc,
      };
    }

    if (!targetAll && candidateSlots.length === 1) {
      const roomHours = Math.max(0, POND_MAX_FEED_HOURS_PER_SLOT - candidateSlots[0].feed_hours_remaining);
      const neededBags = Math.min(reqBags, Math.floor((roomHours + 1e-6) / POND_FEED_HOURS_PER_BAG));
      if (neededBags > ownedBags) {
        const desc = `• Cần **${neededBags}× ${feedMeta.name}** để cho **Ô #${candidateSlots[0].slot_index}** ăn *(trong túi hiện có: ${ownedBags})*.`;
        return {
          success: false,
          status: 200,
          error: 'INSUFFICIENT_FEED_BAGS',
          required: neededBags,
          available: ownedBags,
          bags_consumed: 0,
          title: `${uiEm('ui_cross')} KHÔNG ĐỦ THỨC ĂN`,
          description: desc,
          message: desc,
        };
      }
    }

    let remainingOwned = ownedBags;
    let totalBagsUsed = 0;
    const fedSlotPlans = [];

    for (const slot of candidateSlots) {
      if (remainingOwned <= 0) break;
      const roomHours = Math.max(0, POND_MAX_FEED_HOURS_PER_SLOT - slot.feed_hours_remaining);
      const maxUsableBags = Math.floor((roomHours + 1e-6) / POND_FEED_HOURS_PER_BAG);
      const takeBags = Math.min(reqBags, maxUsableBags, remainingOwned);
      if (takeBags <= 0) continue;
      remainingOwned -= takeBags;
      totalBagsUsed += takeBags;
      fedSlotPlans.push({ slot, takeBags });
    }

    if (totalBagsUsed <= 0) {
      const desc = `• Không thể cho ăn thêm vào lúc này.`;
      return { success: false, status: 200, error: 'POND_NO_FEED_APPLIED', bags_consumed: 0, title: 'CHO ĂN LINH NGƯ TRÌ', description: desc, message: desc };
    }

    const invDed = await adjustInventoryQtyAtomic(cleanId, cleanFeedId, 'consumable', -totalBagsUsed, null, { client: db });
    if (!invDed.ok) {
      const desc = `• Trong túi không đủ **${totalBagsUsed}× ${feedMeta.name}**!`;
      return { success: false, status: 200, error: 'INSUFFICIENT_FEED_BAGS', bags_consumed: 0, title: `${uiEm('ui_cross')} KHÔNG ĐỦ THỨC ĂN`, description: desc, message: desc };
    }

    for (const plan of fedSlotPlans) {
      const s = plan.slot;
      s.feed_id = cleanFeedId;
      s.feed_hours_remaining = Math.min(
        POND_MAX_FEED_HOURS_PER_SLOT,
        Number((s.feed_hours_remaining + plan.takeBags * POND_FEED_HOURS_PER_BAG).toFixed(4)),
      );
      s.starved_hours = 0;
      s.last_settled_at_ms = settled.nowMs;
    }

    const nextSlotsSerialized = serializePondSlots(settled.slots);
    try {
      await updateFishingProfileRow(db, cleanId, {
        pond_slots_json: nextSlotsSerialized,
        pond_death_log_json: settled.deathLog,
      });
    } catch (err) {
      await adjustInventoryQtyAtomic(cleanId, cleanFeedId, 'consumable', totalBagsUsed, feedMeta.max_stack, { client: db }).catch(() => {});
      throw err;
    }

    invalidateInventoryCache(cleanId);
    profile.pond_slots_json = nextSlotsSerialized;
    feedCounts[cleanFeedId] = Number(invDed.newQty ?? Math.max(0, ownedBags - totalBagsUsed));

    const fedLabel = fedSlotPlans.map((p) => `Ô #${p.slot.slot_index} (+${p.takeBags} túi -> ${p.slot.feed_hours_remaining.toFixed(1)}h)`).join(', ');
    const hub = buildPondHubPayload({
      cleanId,
      user,
      profile,
      settled,
      feedCounts,
      todayKey,
      headlineNote: `${uiEm('ui_check')} Đã rải **${totalBagsUsed}× ${feedMeta.name}** cho **${fedSlotPlans.length}** ô: ${fedLabel}!`,
    });

    return {
      ...hub,
      feed_id: cleanFeedId,
      bags_consumed: totalBagsUsed,
      fed_slots: fedSlotPlans.map((p) => ({
        slot_index: p.slot.slot_index,
        bags: p.takeBags,
        feed_hours_remaining: p.slot.feed_hours_remaining,
      })),
    };
  });
}

/**
 * 5. POST /api/fishing/pond/harvest — Thu hoạch cá con vào pond_harvest_json RIÊNG BIỆT (KHÔNG gộp vào fish_bag_json)
 */
export async function harvestFishPond(userId, { slotIndex = null } = {}, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'THU HOẠCH LINH NGƯ TRÌ');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, rng, todayKey } = ctx;

  let targetAll = false;
  let parsedSlot = null;
  const rawSlotStr = slotIndex === null || slotIndex === undefined ? '' : String(slotIndex).trim().toLowerCase();
  if (!rawSlotStr || rawSlotStr === 'all' || rawSlotStr === 'tat_ca' || /^\{.+\}$/.test(rawSlotStr)) {
    targetAll = true;
  } else {
    parsedSlot = parsePositiveSafeInt(rawSlotStr, { min: 1, max: POND_MAX_SLOTS });
    if (parsedSlot === null) {
      const desc = `Vị trí ô thu hoạch phải từ \`1\` đến \`${POND_MAX_SLOTS}\` hoặc \`all\`.`;
      return { success: false, status: 400, error: 'INVALID_POND_SLOT', title: 'THU HOẠCH HỒ CÁ', description: desc, message: desc };
    }
  }

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'THU HOẠCH HỒ CÁ', description: desc, message: desc };
    }

    const settled = settlePondSlotsState(profile, user, now, rng);
    const unlockedSlots = settled.gate.effectiveUnlockedSlots;
    const harvestMap = normalizePondHarvest(profile.pond_harvest_json);

    const targets = targetAll
      ? settled.slots.filter((s) => s.slot_index <= unlockedSlots && s.fish_id && s.offspring_qty > 0)
      : [settled.slots[parsedSlot - 1]];

    if (!targetAll) {
      if (parsedSlot > unlockedSlots) {
        if (settled.changed) {
          await updateFishingProfileRow(db, cleanId, {
            pond_slots_json: serializePondSlots(settled.slots),
            pond_death_log_json: settled.deathLog,
          });
        }
        const desc = `• **Ô #${parsedSlot}** chưa được mở khóa!`;
        return { success: false, status: 200, error: 'POND_SLOT_LOCKED', title: `${uiEm('ui_lock')} Ô CHƯA MỞ`, description: desc, message: desc };
      }
      const t = targets[0];
      if (!t.fish_id || t.broodstock_qty <= 0 || t.offspring_qty <= 0) {
        if (settled.changed) {
          await updateFishingProfileRow(db, cleanId, {
            pond_slots_json: serializePondSlots(settled.slots),
            pond_death_log_json: settled.deathLog,
          });
        }
        const desc = `• **Ô #${parsedSlot}** hiện chưa có cá con mới nở để thu hoạch!`;
        return { success: false, status: 200, error: 'NOTHING_TO_HARVEST', title: `${uiEm('ui_warn')} CHƯA CÓ CÁ THU HOẠCH`, description: desc, message: desc };
      }
    } else if (targets.length === 0) {
      if (settled.changed) {
        await updateFishingProfileRow(db, cleanId, {
          pond_slots_json: serializePondSlots(settled.slots),
          pond_death_log_json: settled.deathLog,
        });
      }
      const desc = '• Hồ cá hiện chưa có cá con nào sẵn sàng thu hoạch!';
      return { success: false, status: 200, error: 'NOTHING_TO_HARVEST', title: `${uiEm('ui_warn')} CHƯA CÓ CÁ THU HOẠCH`, description: desc, message: desc };
    }

    let totalHarvested = 0;
    let totalShimmerHarvested = 0;
    const harvestedDetails = [];

    for (const s of targets) {
      const off = Math.max(0, Math.floor(Number(s.offspring_qty || 0)));
      const shim = Math.min(off, Math.max(0, Math.floor(Number(s.shimmer_offspring_qty || 0))));
      if (off <= 0 || !s.fish_id) continue;
      addFishToPondHarvest(harvestMap, s.fish_id, off, shim);
      totalHarvested += off;
      totalShimmerHarvested += shim;
      harvestedDetails.push({
        slot_index: s.slot_index,
        fish_id: s.fish_id,
        fish_name: FISH_BY_ID[s.fish_id]?.name || s.fish_id,
        qty: off,
        shimmer_qty: shim,
      });
      s.offspring_qty = 0;
      s.shimmer_offspring_qty = 0;
    }

    const nextSlotsSerialized = serializePondSlots(settled.slots);
    const nextHarvestSerialized = serializePondHarvest(harvestMap);
    await updateFishingProfileRow(db, cleanId, {
      pond_slots_json: nextSlotsSerialized,
      pond_harvest_json: nextHarvestSerialized,
      pond_death_log_json: settled.deathLog,
    });
    profile.pond_slots_json = nextSlotsSerialized;
    profile.pond_harvest_json = nextHarvestSerialized;

    const feedCounts = await readFeedInventoryCounts(db, cleanId);
    const hub = buildPondHubPayload({
      cleanId,
      user,
      profile,
      settled,
      feedCounts,
      todayKey,
      headlineNote: `${uiEm('ui_check')} Thu hoạch **+${totalHarvested} cá con** (*${totalShimmerHarvested} Ánh Kim*) vào **Giỏ Thu Hoạch (/exchange fish)** — giữ nguyên 2 cá giống gốc trong hồ!`,
    });

    return {
      ...hub,
      harvested_count: totalHarvested,
      harvested_shimmer_count: totalShimmerHarvested,
      harvested_items: harvestedDetails,
    };
  });
}

/**
 * 6. POST /api/fishing/pond/clear — Xả 1 ô nuôi (chuyển cá con vào pond_harvest_json, trả CHỈ 2 cá gốc về fish_bag_json)
 */
export async function clearFishPondSlot(userId, { slotIndex } = {}, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'XẢ Ô LINH NGƯ TRÌ');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, rng, todayKey } = ctx;

  const parsedSlot = parsePositiveSafeInt(slotIndex, { min: 1, max: POND_MAX_SLOTS });
  if (parsedSlot === null) {
    const desc = `Vui lòng chọn số ô cần xả hợp lệ (\`1\`–\`${POND_MAX_SLOTS}\`).`;
    return { success: false, status: 400, error: 'INVALID_POND_SLOT', title: 'XẢ Ô LINH NGƯ TRÌ', description: desc, message: desc };
  }

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'XẢ Ô LINH NGƯ TRÌ', description: desc, message: desc };
    }

    const settled = settlePondSlotsState(profile, user, now, rng);
    const unlockedSlots = settled.gate.effectiveUnlockedSlots;
    if (parsedSlot > unlockedSlots) {
      if (settled.changed) {
        await updateFishingProfileRow(db, cleanId, {
          pond_slots_json: serializePondSlots(settled.slots),
          pond_death_log_json: settled.deathLog,
        });
      }
      const desc = `• **Ô #${parsedSlot}** chưa được mở khóa!`;
      return { success: false, status: 200, error: 'POND_SLOT_LOCKED', title: `${uiEm('ui_lock')} Ô CHƯA MỞ`, description: desc, message: desc };
    }

    const target = settled.slots[parsedSlot - 1];
    if (!target.fish_id || target.broodstock_qty <= 0) {
      if (settled.changed) {
        await updateFishingProfileRow(db, cleanId, {
          pond_slots_json: serializePondSlots(settled.slots),
          pond_death_log_json: settled.deathLog,
        });
      }
      const justDiedTarget = settled.diedSlots.find((d) => d.slot_index === parsedSlot);
      if (justDiedTarget) {
        const desc = `• ${uiEm('ui_warn')} **Ô #${parsedSlot} (${justDiedTarget.fish_name})** vừa chết đói sạch sẽ nên không có cá gốc để thu hồi!`;
        return { success: false, status: 200, error: 'POND_SLOT_DIED', died_slots: settled.diedSlots, title: `${uiEm('ui_warn')} Ô CÁ ĐÃ CHẾT ĐÓI`, description: desc, message: desc };
      }
      const desc = `• **Ô #${parsedSlot}** hiện đang trống!`;
      return { success: false, status: 200, error: 'POND_SLOT_EMPTY', title: `${uiEm('ui_warn')} Ô ĐANG TRỐNG`, description: desc, message: desc };
    }

    const fishId = target.fish_id;
    const fishMeta = FISH_BY_ID[fishId];
    const bag = normalizeFishBag(profile.fish_bag_json);
    const harvestMap = normalizePondHarvest(profile.pond_harvest_json);

    // Cá con đang chờ -> chuyển vào pond_harvest_json (cách ly hoàn toàn!)
    const movedOffspring = Math.max(0, Math.floor(Number(target.offspring_qty || 0)));
    const movedShimmer = Math.min(movedOffspring, Math.max(0, Math.floor(Number(target.shimmer_offspring_qty || 0))));
    if (movedOffspring > 0) {
      addFishToPondHarvest(harvestMap, fishId, movedOffspring, movedShimmer);
    }

    // CHỈ trả lại 2 cá giống gốc (thường, không golden) về fish_bag_json!
    const returnedBroodstock = Math.min(POND_BROODSTOCK_PER_SLOT, Math.max(0, Math.floor(Number(target.broodstock_qty || 0))));
    addFishToNormalizedBag(bag, fishId, Number(fishMeta?.min_kg || 1.0), false, returnedBroodstock);

    settled.slots[parsedSlot - 1] = {
      ...makeEmptySlot(parsedSlot, settled.nowMs),
      last_cleared_at_ms: settled.nowMs,
    };

    const nextBagSerialized = serializeFishBag(bag);
    const nextHarvestSerialized = serializePondHarvest(harvestMap);
    const nextSlotsSerialized = serializePondSlots(settled.slots);

    await updateFishingProfileRow(db, cleanId, {
      fish_bag_json: nextBagSerialized,
      pond_harvest_json: nextHarvestSerialized,
      pond_slots_json: nextSlotsSerialized,
      pond_death_log_json: settled.deathLog,
    });
    profile.fish_bag_json = nextBagSerialized;
    profile.pond_harvest_json = nextHarvestSerialized;
    profile.pond_slots_json = nextSlotsSerialized;

    const feedCounts = await readFeedInventoryCounts(db, cleanId);
    const hub = buildPondHubPayload({
      cleanId,
      user,
      profile,
      settled,
      feedCounts,
      todayKey,
      headlineNote: `${uiEm('ui_check')} Đã xả **Ô #${parsedSlot} (${fishMeta?.name || fishId})**: Trả lại **${returnedBroodstock} cá gốc** vào giỏ \`/cauca\`${movedOffspring > 0 ? ` & chuyển **${movedOffspring} cá con** sang \`/exchange fish\`` : ''}.`,
    });

    return {
      ...hub,
      cleared_slot_index: parsedSlot,
      fish_id: fishId,
      returned_broodstock: returnedBroodstock,
      moved_offspring_to_harvest: movedOffspring,
      moved_shimmer_to_harvest: movedShimmer,
    };
  });
}

/**
 * 7. GET /api/fishing/pond-card/:userId.webp — Render & cache thẻ ảnh 1600x900 WebP Linh Ngư Trì
 */
export async function getFishPondCardImage(userId, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'LINH NGƯ TRÌ');
  if (!ctx.ok) {
    return {
      ok: false,
      status: ctx.errorResponse.status || 400,
      error: ctx.errorResponse.error,
      message: ctx.errorResponse.message,
    };
  }
  const { cleanId, db, now, rng, todayKey } = ctx;

  const requestedSig = typeof opts.sig === 'string' ? opts.sig.trim() : '';
  if (requestedSig) {
    const cached = getCachedPondCard(`${cleanId}:${requestedSig}`);
    if (cached) return { ok: true, buffer: cached, sig: requestedSig };
  }

  const { user, profile } = await ensureUserAndFishingProfile(db, cleanId, opts);
  if (!user) {
    return { ok: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ tu sĩ.' };
  }

  const settled = settlePondSlotsState(profile, user, now, rng);
  const harvestMap = normalizePondHarvest(profile.pond_harvest_json);
  const dailyEx = normalizeDailyPondExchangeCounters(profile, todayKey);
  const latestDeathMap = buildLatestDeathBySlot(settled.deathLog);
  const unlockedSlots = settled.gate.effectiveUnlockedSlots;
  const clientSlots = settled.slots.map((s, idx) =>
    enrichPondSlotForClient(s, idx + 1, unlockedSlots, settled.season, latestDeathMap),
  );

  let harvestTotalQty = 0;
  let harvestShimmerQty = 0;
  for (const h of Object.values(harvestMap)) {
    harvestTotalQty += h.qty;
    harvestShimmerQty += h.shimmer_qty;
  }

  const cardData = {
    user_id: cleanId,
    username: user.username || `Tu Sĩ #${cleanId.slice(-4)}`,
    unlocked_slots: unlockedSlots,
    season_id: settled.season.season_id,
    season_name: settled.season.name,
    harvest_total_qty: harvestTotalQty,
    harvest_shimmer_qty: harvestShimmerQty,
    exchange_lt_today: dailyEx.ltToday,
    exchange_lt_cap: POND_EXCHANGE_DAILY_LT_HARD_CAP,
    exchange_np_today: dailyEx.npToday,
    exchange_np_cap: POND_EXCHANGE_DAILY_NP_HARD_CAP,
    slots: clientSlots,
  };
  const sig = computeFishPondCardSignature(cardData);
  const cacheKey = `${cleanId}:${sig}`;
  const hit = getCachedPondCard(cacheKey);
  if (hit) return { ok: true, buffer: hit, sig };

  const buffer = await renderFishPondCard({ ...cardData, sig }, opts);
  setCachedPondCard(cacheKey, buffer);
  return { ok: true, buffer, sig };
}

/**
 * 8. GET /api/exchange/fish/:userId — Xem giỏ thu hoạch hồ cá (pond_harvest_json) & trần bán /exchange fish
 */
export async function getExchangeFishHub(userId, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'QUY ĐỔI CÁ HỒ NUÔI (/exchange fish)');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, rng, todayKey } = ctx;

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'QUY ĐỔI CÁ HỒ NUÔI', description: desc, message: desc };
    }

    // Tự động quyết toán nếu có thay đổi nhẹ (không bắt buộc thu hoạch hộ)
    const settled = settlePondSlotsState(profile, user, now, rng);
    if (settled.changed) {
      await updateFishingProfileRow(db, cleanId, {
        pond_slots_json: serializePondSlots(settled.slots),
        pond_death_log_json: settled.deathLog,
      });
    }

    const harvestMap = normalizePondHarvest(profile.pond_harvest_json);
    const dailyEx = normalizeDailyPondExchangeCounters(profile, todayKey);
    const ltRem = Math.max(0, POND_EXCHANGE_DAILY_LT_HARD_CAP - dailyEx.ltToday);
    const npRem = Math.max(0, POND_EXCHANGE_DAILY_NP_HARD_CAP - dailyEx.npToday);

    const items = [];
    let totalQty = 0;
    let totalShimmer = 0;
    let totalPotentialLt = 0;
    let totalPotentialNp = 0;

    for (const [fid, entry] of Object.entries(harvestMap)) {
      const meta = FISH_BY_ID[fid];
      if (!meta || entry.qty <= 0) continue;
      const normalQty = Math.max(0, entry.qty - entry.shimmer_qty);
      const shimmerQty = entry.shimmer_qty;
      const unitLtNormal = computePondFishSellUnitPrice(meta, { currency: 'lt', isShimmer: false });
      const unitLtShimmer = computePondFishSellUnitPrice(meta, { currency: 'lt', isShimmer: true });
      const unitNpNormal = computePondFishSellUnitPrice(meta, { currency: 'ngu_phu', isShimmer: false });
      const unitNpShimmer = computePondFishSellUnitPrice(meta, { currency: 'ngu_phu', isShimmer: true });
      const sumLt = normalQty * unitLtNormal + shimmerQty * unitLtShimmer;
      const sumNp = normalQty * unitNpNormal + shimmerQty * unitNpShimmer;

      totalQty += entry.qty;
      totalShimmer += shimmerQty;
      totalPotentialLt += sumLt;
      totalPotentialNp += sumNp;

      items.push({
        fish_id: fid,
        name: meta.name,
        rarity_key: meta.rarity_key,
        rarity: meta.rarity,
        qty: entry.qty,
        normal_qty: normalQty,
        shimmer_qty: shimmerQty,
        unit_lt_normal: unitLtNormal,
        unit_lt_shimmer: unitLtShimmer,
        unit_np_normal: unitNpNormal,
        unit_np_shimmer: unitNpShimmer,
        total_lt: sumLt,
        total_np: sumNp,
      });
    }

    items.sort((a, b) => (b.total_lt - a.total_lt) || String(a.name).localeCompare(String(b.name), 'vi'));

    const itemLines = items.length > 0
      ? items.slice(0, 12).map((it) => {
          const shimStr = it.shimmer_qty > 0 ? ` *(${it.shimmer_qty} Ánh Kim)*` : '';
          return `\u00A0\u00A0↳ ${em(it.fish_id, em('su_sparkle'))} **${it.name}** (\`${it.fish_id}\`) ×**${it.qty}**${shimStr} — ~**${it.total_lt.toLocaleString('vi-VN')}** ${em('su_linhthach')} | **${it.total_np}** ${em('fish_token_ngu_phu')}`;
        })
      : ['\u00A0\u00A0↳ *Giỏ thu hoạch hiện đang trống — hãy thu hoạch cá con từ Linh Ngư Trì trước!*'];

    const desc = [
      `• ${em('fish_token_ngu_phu', em('su_linhthach'))} **Hạn Mức Quy Đổi Hôm Nay (Reset 00:00 UTC+7):**`,
      `\u00A0\u00A0↳ **Linh Thạch:** **${dailyEx.ltToday.toLocaleString('vi-VN')}/${POND_EXCHANGE_DAILY_LT_HARD_CAP.toLocaleString('vi-VN')}** ${em('su_linhthach')} *(Còn lại: **${ltRem.toLocaleString('vi-VN')} LT** • Miễn buff Bond)*`,
      `\u00A0\u00A0↳ **Ngư Phù:** **${dailyEx.npToday}/${POND_EXCHANGE_DAILY_NP_HARD_CAP}** ${em('fish_token_ngu_phu')} *(Còn lại: **${npRem} Ngư Phù**)*`,
      `• **Giỏ Thu Hoạch Hồ Nuôi (${totalQty} con • ${totalShimmer} Ánh Kim):**`,
      ...itemLines,
      items.length > 12 ? `\u00A0\u00A0↳ *...và ${items.length - 12} loài khác*` : '',
    ].filter(Boolean).join('\n');

    const bannerUrl = publicAssetUrl(POND_BANNER_FILE);
    return {
      success: true,
      status: 200,
      user_id: cleanId,
      items,
      total_qty: totalQty,
      total_shimmer_qty: totalShimmer,
      total_potential_lt: totalPotentialLt,
      total_potential_np: totalPotentialNp,
      exchange_daily: {
        date: dailyEx.exchangeDate,
        lt_today: dailyEx.ltToday,
        lt_cap: POND_EXCHANGE_DAILY_LT_HARD_CAP,
        lt_remaining: ltRem,
        np_today: dailyEx.npToday,
        np_cap: POND_EXCHANGE_DAILY_NP_HARD_CAP,
        np_remaining: npRem,
      },
      linh_thach: Math.max(0, Math.floor(Number(user.linh_thach || 0))),
      ngu_phu: Math.max(0, Math.floor(Number(profile.ngu_phu || 0))),
      banner_image_url: bannerUrl,
      image_url: bannerUrl,
      title: `${em('fish_token_ngu_phu', em('su_linhthach'))} THƯƠNG HỘI THU MUA CÁ HỒ (/exchange fish)`,
      description: desc,
      message: desc,
    };
  });
}

function normalizeExchangeCurrency(raw) {
  const s = String(raw || 'lt').trim().toLowerCase();
  if (!s || s === 'lt' || s === 'linh_thach' || s === 'linhthach') return 'lt';
  if (s === 'ngu_phu' || s === 'nguphu' || s === 'np') return 'ngu_phu';
  return null;
}

/**
 * 9. POST /api/exchange/fish/sell — Bán cá từ pond_harvest_json lấy LT (cap 17.800/ngày, 0% Bond) hoặc Ngư Phù (cap 120/ngày)
 */
export async function sellExchangeFish(userId, { fishId = null, currency = 'lt', sellAll = true, qty = null } = {}, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'QUY ĐỔI CÁ HỒ NUÔI (/exchange fish)');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, todayKey } = ctx;

  const normCurrency = normalizeExchangeCurrency(currency);
  if (!normCurrency) {
    const desc = `Đơn vị quy đổi \`${currency}\` không hợp lệ! Chỉ hỗ trợ \`lt\` hoặc \`ngu_phu\`.`;
    return { success: false, status: 400, error: 'INVALID_CURRENCY', title: 'QUY ĐỔI CÁ HỒ NUÔI', description: desc, message: desc };
  }

  let requestedQty = null;
  if (qty !== null && qty !== undefined && String(qty).trim() !== '' && !/^\{.+\}$/.test(String(qty).trim())) {
    requestedQty = parsePositiveSafeInt(qty, { min: 1, max: 100000 });
    if (requestedQty === null) {
      const desc = 'Số lượng cá quy đổi phải là số nguyên dương hợp lệ.';
      return { success: false, status: 400, error: 'INVALID_QUANTITY', title: 'QUY ĐỔI CÁ HỒ NUÔI', description: desc, message: desc };
    }
  }

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'QUY ĐỔI CÁ HỒ NUÔI', description: desc, message: desc };
    }

    const harvestMap = normalizePondHarvest(profile.pond_harvest_json);
    const dailyEx = normalizeDailyPondExchangeCounters(profile, todayKey);
    const capTotal = normCurrency === 'lt' ? POND_EXCHANGE_DAILY_LT_HARD_CAP : POND_EXCHANGE_DAILY_NP_HARD_CAP;
    const usedToday = normCurrency === 'lt' ? dailyEx.ltToday : dailyEx.npToday;
    const remainingCap = Math.max(0, capTotal - usedToday);

    if (remainingCap <= 0) {
      const unitLabel = normCurrency === 'lt' ? 'Linh Thạch' : 'Ngư Phù';
      const desc = `• Bạn đã chạm trần cứng quy đổi **${capTotal.toLocaleString('vi-VN')} ${unitLabel}/ngày** (reset \`00:00 UTC+7\`)! Hãy thử đổi sang loại tiền tệ còn lại hoặc đợi sang ngày mới.`;
      return {
        success: false,
        status: 200,
        error: 'POND_EXCHANGE_DAILY_CAP_REACHED',
        currency: normCurrency,
        cap_total: capTotal,
        used_today: usedToday,
        remaining_cap: 0,
        title: `${uiEm('ui_warn')} ĐẠT TRẦN QUY ĐỔI ${unitLabel.toUpperCase()} HÔM NAY`,
        description: desc,
        message: desc,
      };
    }

    const rawFishStr = fishId === null || fishId === undefined ? '' : String(fishId).trim();
    const isAllMode = !rawFishStr || rawFishStr.toLowerCase() === 'all' || /^\{.+\}$/.test(rawFishStr) || (sellAll === true && !rawFishStr);
    const ownedHarvestIds = Object.keys(harvestMap);

    const sellPlan = [];
    if (isAllMode) {
      for (const [fid, entry] of Object.entries(harvestMap)) {
        if (entry.qty > 0) sellPlan.push({ fishId: fid, maxCount: entry.qty });
      }
      sellPlan.sort((a, b) => {
        const ra = FISH_RARITY_META[FISH_BY_ID[a.fishId]?.rarity_key]?.weight_order || 1;
        const rb = FISH_RARITY_META[FISH_BY_ID[b.fishId]?.rarity_key]?.weight_order || 1;
        return (rb - ra) || ((FISH_BY_ID[b.fishId]?.base_lt || 0) - (FISH_BY_ID[a.fishId]?.base_lt || 0));
      });
    } else {
      const cleanFishId = resolveFishInput(rawFishStr, ownedHarvestIds) || '';
      if (!cleanFishId || !FISH_BY_ID[cleanFishId]) {
        const desc = `Mã hoặc tên loài cá \`${rawFishStr}\` không hợp lệ.`;
        return { success: false, status: 400, error: 'INVALID_FISH_ID', title: 'QUY ĐỔI CÁ HỒ NUÔI', description: desc, message: desc };
      }
      const entry = harvestMap[cleanFishId];
      if (!entry || entry.qty <= 0) {
        const desc = `• Bạn không có **${FISH_BY_ID[cleanFishId].name}** trong **Giỏ Thu Hoạch Hồ Nuôi**!`;
        return {
          success: false,
          status: 200,
          error: 'NO_HARVEST_FISH',
          title: `${uiEm('ui_cross')} KHÔNG CÓ CÁ THU HOẠCH`,
          description: desc,
          message: desc,
        };
      }
      const count = requestedQty !== null
        ? Math.min(entry.qty, requestedQty)
        : (sellAll ? entry.qty : 1);
      sellPlan.push({ fishId: cleanFishId, maxCount: count });
    }

    if (sellPlan.length === 0) {
      const desc = '• **Giỏ Thu Hoạch Hồ Nuôi** hiện đang trống! Hãy thu hoạch cá con trong Linh Ngư Trì trước.';
      return {
        success: false,
        status: 200,
        error: 'NO_HARVEST_FISH',
        title: `${uiEm('ui_warn')} GIỎ THU HOẠCH TRỐNG`,
        description: desc,
        message: desc,
      };
    }

    let gainedAmount = 0;
    let totalSoldCount = 0;
    let totalSoldShimmer = 0;
    const soldDetails = [];

    for (const plan of sellPlan) {
      if (gainedAmount >= remainingCap) break;
      const entry = harvestMap[plan.fishId];
      if (!entry || entry.qty <= 0) continue;
      const meta = FISH_BY_ID[plan.fishId];
      const unitNormal = computePondFishSellUnitPrice(meta, { currency: normCurrency, isShimmer: false });
      const unitShimmer = computePondFishSellUnitPrice(meta, { currency: normCurrency, isShimmer: true });

      let soldForSpecies = 0;
      let shimmerSoldForSpecies = 0;
      let earnedForSpecies = 0;

      // Bán cá thường trước, sau đó cá Ánh Kim; dừng ngay khi chạm remainingCap để không đốt cá dư
      let normalAvail = Math.max(0, entry.qty - entry.shimmer_qty);
      let shimmerAvail = entry.shimmer_qty;
      let leftToSell = Math.min(plan.maxCount, entry.qty);

      while (leftToSell > 0 && gainedAmount < remainingCap) {
        const useShimmer = normalAvail <= 0;
        if (useShimmer && shimmerAvail <= 0) break;
        const unitVal = useShimmer ? unitShimmer : unitNormal;
        const capRoom = remainingCap - gainedAmount;
        if (unitVal > capRoom) {
          // Bảo vệ cá giá trị cao: không đốt trọn 1 con cá khi hạn mức ngày còn lại < giá trị 1 con
          break;
        }
        gainedAmount += unitVal;
        earnedForSpecies += unitVal;
        soldForSpecies += 1;
        if (useShimmer) {
          shimmerAvail -= 1;
          shimmerSoldForSpecies += 1;
        } else {
          normalAvail -= 1;
        }
        leftToSell -= 1;
      }

      if (soldForSpecies > 0) {
        removeFishFromPondHarvest(harvestMap, plan.fishId, soldForSpecies, { preferNormalFirst: true });
        totalSoldCount += soldForSpecies;
        totalSoldShimmer += shimmerSoldForSpecies;
        soldDetails.push({
          fish_id: plan.fishId,
          fish_name: meta.name,
          qty: soldForSpecies,
          shimmer_qty: shimmerSoldForSpecies,
          earned: earnedForSpecies,
        });
      }
    }

    if (totalSoldCount <= 0 || gainedAmount <= 0) {
      const label = normCurrency === 'lt' ? 'Linh Thạch' : 'Ngư Phù';
      const desc = `• Hạn mức đổi **${label}** còn lại hôm nay chỉ còn **${remainingCap.toLocaleString('vi-VN')} ${label}**, nhỏ hơn giá trị 1 con cá bạn chọn — đã giữ nguyên cá trong giỏ để tránh lỗ giá trị!`;
      return {
        success: false,
        status: 200,
        error: 'DAILY_EXCHANGE_CAP_TOO_LOW',
        sold_count: 0,
        gained_amount: 0,
        remaining_cap: remainingCap,
        exchange_daily: {
          date: todayKey,
          lt_today: dailyEx.ltToday,
          lt_cap: POND_EXCHANGE_DAILY_LT_HARD_CAP,
          lt_remaining: Math.max(0, POND_EXCHANGE_DAILY_LT_HARD_CAP - dailyEx.ltToday),
          np_today: dailyEx.npToday,
          np_cap: POND_EXCHANGE_DAILY_NP_HARD_CAP,
          np_remaining: Math.max(0, POND_EXCHANGE_DAILY_NP_HARD_CAP - dailyEx.npToday),
        },
        title: `${uiEm('ui_warn')} HẠN MỨC CÒN LẠI NHỎ HƠN GIÁ 1 CON CÁ`,
        description: desc,
        message: desc,
      };
    }

    const nextHarvestSerialized = serializePondHarvest(harvestMap);
    const nextLtToday = normCurrency === 'lt' ? dailyEx.ltToday + gainedAmount : dailyEx.ltToday;
    const nextNpToday = normCurrency === 'ngu_phu' ? dailyEx.npToday + gainedAmount : dailyEx.npToday;

    let newUserLt = Math.max(0, Math.floor(Number(user.linh_thach || 0)));
    let newNguPhu = Math.max(0, Math.floor(Number(profile.ngu_phu || 0)));

    if (normCurrency === 'lt') {
      // Miễn +15% Bond, theo đúng luật /exchange
      const ltRes = await adjustUserLinhThachAtomic(cleanId, gainedAmount, { client: db });
      if (!ltRes.ok) {
        throw new Error(`Exchange fish credit LT failed: ${ltRes.error || 'UNKNOWN'}`);
      }
      newUserLt = Number(ltRes.newBalance ?? (newUserLt + gainedAmount));
      try {
        await updateFishingProfileRow(db, cleanId, {
          pond_harvest_json: nextHarvestSerialized,
          pond_exchange_date: todayKey,
          pond_exchange_lt_today: nextLtToday,
          pond_exchange_np_today: nextNpToday,
        });
      } catch (err) {
        await adjustUserLinhThachAtomic(cleanId, -gainedAmount, { client: db }).catch(() => {});
        throw err;
      }
    } else {
      newNguPhu += gainedAmount;
      await updateFishingProfileRow(db, cleanId, {
        pond_harvest_json: nextHarvestSerialized,
        ngu_phu: newNguPhu,
        pond_exchange_date: todayKey,
        pond_exchange_lt_today: nextLtToday,
        pond_exchange_np_today: nextNpToday,
      });
    }

    const currencyIcon = normCurrency === 'lt' ? em('su_linhthach') : em('fish_token_ngu_phu', em('su_sparkle'));
    const currencyLabel = normCurrency === 'lt' ? 'Linh Thạch' : 'Ngư Phù';
    const bannerUrl = publicAssetUrl(POND_BANNER_FILE);

    const desc = [
      `• ${uiEm('ui_check')} **Đã Quy Đổi:** **${totalSoldCount}** con cá hồ nuôi${totalSoldShimmer > 0 ? ` *(${totalSoldShimmer} Ánh Kim ×1.5)*` : ''}`,
      `• **Thu Về:** **+${gainedAmount.toLocaleString('vi-VN')}** ${currencyIcon} **${currencyLabel}**${normCurrency === 'lt' ? ' *(Miễn buff Bond)*' : ''}`,
      `\u00A0\u00A0↳ Trần ngày hôm nay: **${(normCurrency === 'lt' ? nextLtToday : nextNpToday).toLocaleString('vi-VN')}/${capTotal.toLocaleString('vi-VN')} ${currencyLabel}**`,
      `\u00A0\u00A0↳ Số dư hiện có: **${newUserLt.toLocaleString('vi-VN')}** ${em('su_linhthach')} • **${newNguPhu.toLocaleString('vi-VN')}** ${em('fish_token_ngu_phu')}`,
    ].join('\n');

    return {
      success: true,
      status: 200,
      currency: normCurrency,
      sold_count: totalSoldCount,
      sold_shimmer_count: totalSoldShimmer,
      sold_items: soldDetails,
      gained_amount: gainedAmount,
      lt_gained: normCurrency === 'lt' ? gainedAmount : 0,
      ngu_phu_gained: normCurrency === 'ngu_phu' ? gainedAmount : 0,
      linh_thach: newUserLt,
      ngu_phu: newNguPhu,
      exchange_daily: {
        date: todayKey,
        lt_today: nextLtToday,
        lt_cap: POND_EXCHANGE_DAILY_LT_HARD_CAP,
        lt_remaining: Math.max(0, POND_EXCHANGE_DAILY_LT_HARD_CAP - nextLtToday),
        np_today: nextNpToday,
        np_cap: POND_EXCHANGE_DAILY_NP_HARD_CAP,
        np_remaining: Math.max(0, POND_EXCHANGE_DAILY_NP_HARD_CAP - nextNpToday),
      },
      harvest_bag: nextHarvestSerialized,
      banner_image_url: bannerUrl,
      image_url: bannerUrl,
      title: `${currencyIcon} QUY ĐỔI CÁ HỒ NUÔI THÀNH CÔNG`,
      description: desc,
      message: desc,
    };
  });
}
