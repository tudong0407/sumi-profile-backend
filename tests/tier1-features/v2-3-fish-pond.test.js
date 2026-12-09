import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadImage } from '@napi-rs/canvas';

import {
  POND_MAX_SLOTS,
  POND_STARTER_FREE_SLOTS,
  POND_MAX_OFFSPRING_PER_SLOT,
  POND_MAX_FEED_HOURS_PER_SLOT,
  POND_STARVE_GRACE_HOURS,
  POND_EXCHANGE_DAILY_LT_HARD_CAP,
  POND_EXCHANGE_DAILY_NP_HARD_CAP,
  POND_SLOT_UNLOCK_SPECS,
  POND_BASE_OFFSPRING_PER_DAY,
  POND_FEEDS,
  POND_FEED_BY_ID,
  getPondFeedEffect,
  computePondFishSellUnitPrice,
} from '../../src/data/v23FishPondCatalog.js';
import { FISH_BY_ID } from '../../src/data/v22FishingCatalog.js';
import {
  SHOP_CONSUMABLES,
  SHOP_CONSUMABLE_BY_ID,
  ALL_CONSUMABLE_BY_ID,
} from '../../src/data/catalog.js';
import { em } from '../../src/config/emojiHelper.js';
import {
  __setSupabaseMockForShop,
  buyShopItem,
  getShopCatalog,
} from '../../src/services/shopService.js';
import {
  GIFT_ALLOWED_ITEMS,
  sendGift,
} from '../../src/services/economyService.js';
import {
  cookTienTruDish,
  giftFishToPet,
  manageAquarium,
} from '../../src/services/fishingService.js';
import {
  settlePondSlotsState,
  getFishPondHub,
  unlockFishPondSlot,
  stockFishPondSlot,
  feedFishPondSlots,
  harvestFishPond,
  clearFishPondSlot,
  getFishPondCardImage,
  getExchangeFishHub,
  sellExchangeFish,
  clearFishPondCardCache,
} from '../../src/services/fishPondService.js';
import {
  renderFishPondCard,
  computeFishPondCardSignature,
} from '../../src/canvas/fishPondRenderer.js';
import { markUserAckedInCache, clearUpdateGateCache } from '../../src/services/updateGateService.js';
import { isEdgeCacheableImageRoute } from '../../cloudflare/sumi-api-router/routerCore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

function createMockPondSupabase(initialTables = {}, opts = {}) {
  const tables = new Map();
  for (const [tName, rows] of Object.entries(initialTables)) {
    tables.set(tName, (rows || []).map((r) => structuredClone(r)));
  }
  const getTable = (tName) => {
    if (!tables.has(tName)) tables.set(tName, []);
    return tables.get(tName);
  };
  let failProfileUpdateOnce = Boolean(opts.failProfileUpdateOnce);

  class QueryBuilder {
    constructor(tableName) {
      this.tableName = tableName;
      this.op = 'select';
      this.payload = null;
      this.upsertOpts = null;
      this.filters = [];
      this.orders = [];
      this.limitCount = null;
    }
    select() { return this; }
    insert(rowOrRows) { this.op = 'insert'; this.payload = rowOrRows; return this; }
    update(patch) { this.op = 'update'; this.payload = patch; return this; }
    upsert(rowOrRows, uOpts = {}) { this.op = 'upsert'; this.payload = rowOrRows; this.upsertOpts = uOpts; return this; }
    delete() { this.op = 'delete'; return this; }
    eq(col, val) { this.filters.push((r) => String(r?.[col] ?? '') === String(val ?? '')); return this; }
    neq(col, val) { this.filters.push((r) => String(r?.[col] ?? '') !== String(val ?? '')); return this; }
    gt(col, val) { this.filters.push((r) => Number(r?.[col] ?? 0) > Number(val)); return this; }
    gte(col, val) { this.filters.push((r) => Number(r?.[col] ?? 0) >= Number(val)); return this; }
    in(col, vals = []) {
      const set = new Set((vals || []).map((v) => String(v)));
      this.filters.push((r) => set.has(String(r?.[col] ?? '')));
      return this;
    }
    order(col, { ascending = true } = {}) { this.orders.push({ col, ascending }); return this; }
    limit(n) { this.limitCount = Number(n); return this; }
    _exec() {
      const rows = getTable(this.tableName);
      if (this.op === 'update' && this.tableName === 'user_fishing_profiles' && failProfileUpdateOnce) {
        failProfileUpdateOnce = false;
        return { data: null, error: { message: 'INJECTED_PROFILE_WRITE_FAILURE' } };
      }
      if (this.op === 'insert') {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload];
        const inserted = list.map((x) => structuredClone(x));
        rows.push(...inserted);
        return { data: inserted.map((x) => structuredClone(x)), error: null };
      }
      if (this.op === 'upsert') {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload];
        const conflictCols = String(this.upsertOpts?.onConflict || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const out = [];
        for (const item of list) {
          const copy = structuredClone(item);
          const idx = conflictCols.length > 0
            ? rows.findIndex((r) => conflictCols.every((c) => String(r?.[c] ?? '') === String(copy?.[c] ?? '')))
            : -1;
          if (idx >= 0) {
            rows[idx] = { ...rows[idx], ...copy };
            out.push(structuredClone(rows[idx]));
          } else {
            rows.push(copy);
            out.push(structuredClone(copy));
          }
        }
        return { data: out, error: null };
      }
      if (this.op === 'update') {
        const matched = [];
        for (let i = 0; i < rows.length; i += 1) {
          if (this.filters.every((fn) => fn(rows[i]))) {
            rows[i] = { ...rows[i], ...structuredClone(this.payload) };
            matched.push(structuredClone(rows[i]));
          }
        }
        return { data: matched, error: null };
      }
      if (this.op === 'delete') {
        const kept = [];
        const removed = [];
        for (const r of rows) {
          if (this.filters.every((fn) => fn(r))) removed.push(r);
          else kept.push(r);
        }
        tables.set(this.tableName, kept);
        return { data: removed, error: null };
      }
      let res = rows.filter((r) => this.filters.every((fn) => fn(r))).map((r) => structuredClone(r));
      for (let i = this.orders.length - 1; i >= 0; i -= 1) {
        const { col, ascending } = this.orders[i];
        res.sort((a, b) => {
          const av = a?.[col];
          const bv = b?.[col];
          if (av === bv) return 0;
          if (av === undefined || av === null) return ascending ? -1 : 1;
          if (bv === undefined || bv === null) return ascending ? 1 : -1;
          return (av < bv ? -1 : 1) * (ascending ? 1 : -1);
        });
      }
      if (this.limitCount !== null) res = res.slice(0, this.limitCount);
      return { data: res, error: null };
    }
    async maybeSingle() {
      const { data, error } = this._exec();
      if (error) return { data: null, error };
      return { data: Array.isArray(data) ? (data[0] || null) : data, error: null };
    }
    async single() {
      return this.maybeSingle();
    }
    then(resolve, reject) {
      return Promise.resolve(this._exec()).then(resolve, reject);
    }
  }

  return {
    tables,
    setFailProfileUpdateOnce(v) { failProfileUpdateOnce = Boolean(v); },
    from(tableName) { return new QueryBuilder(tableName); },
  };
}

function getInvQty(db, userId, itemId) {
  const rows = db.tables.get('user_inventory') || [];
  const hit = rows.find((r) => r.user_id === userId && r.item_id === itemId);
  return Number(hit?.quantity || 0);
}

test('1. Catalog, Assets, App Emojis, Shop Feeds (+35%, max_stack=200) & /tangqua Exclusion', async (t) => {
  t.after(() => __setSupabaseMockForShop(undefined));

  // 8-slot unlock totals: 116,000 LT + 1,150 NP + 6 Vảy Hải Vương
  assert.equal(POND_SLOT_UNLOCK_SPECS.length, POND_MAX_SLOTS);
  const sumLt = POND_SLOT_UNLOCK_SPECS.reduce((s, x) => s + x.cost_lt, 0);
  const sumNp = POND_SLOT_UNLOCK_SPECS.reduce((s, x) => s + x.cost_np, 0);
  const sumScales = POND_SLOT_UNLOCK_SPECS.reduce((s, x) => s + x.cost_scales, 0);
  assert.equal(sumLt, 116000);
  assert.equal(sumNp, 1150);
  assert.equal(sumScales, 6);

  // Banner & 3 feed files + emojis
  assert.equal(fs.existsSync(path.join(ROOT, 'assets/cdn_webp/banner_fish_pond.webp')), true);
  assert.equal(SHOP_CONSUMABLES.length, 17);

  for (const [id, price] of [['fish_feed_basic', 165], ['fish_feed_spirit', 475], ['fish_feed_mythic', 950]]) {
    const feed = POND_FEED_BY_ID[id];
    const shopItem = SHOP_CONSUMABLE_BY_ID[id];
    assert.ok(feed && shopItem && ALL_CONSUMABLE_BY_ID[id]);
    assert.equal(shopItem.price, price);
    assert.equal(shopItem.max_stack, 200);
    assert.equal(fs.existsSync(path.join(ROOT, feed.file)), true, `Missing asset ${feed.file}`);
    assert.ok(/^<a?:[a-zA-Z0-9_]+:\d+>$/.test(em(id)), `Missing custom emoji tag for ${id}`);
    assert.equal(UNICODE_EMOJI_RE.test(shopItem.icon), false);
    assert.equal(UNICODE_EMOJI_RE.test(shopItem.description), false);
    assert.equal(GIFT_ALLOWED_ITEMS.has(id), false, `${id} must be banned from /tangqua`);
  }

  // Feed tier matrix checks
  assert.deepEqual(getPondFeedEffect('fish_feed_basic', 'common'), { speed_mult: 1.0, shimmer_chance: 0 });
  assert.deepEqual(getPondFeedEffect('fish_feed_basic', 'epic'), { speed_mult: 0.4, shimmer_chance: 0 });
  assert.deepEqual(getPondFeedEffect('fish_feed_basic', 'mythic'), { speed_mult: 0, shimmer_chance: 0 });
  assert.deepEqual(getPondFeedEffect('fish_feed_basic', 'sovereign'), { speed_mult: 0, shimmer_chance: 0 });
  assert.deepEqual(getPondFeedEffect('fish_feed_spirit', 'epic'), { speed_mult: 1.2, shimmer_chance: 0.08 });
  assert.deepEqual(getPondFeedEffect('fish_feed_spirit', 'mythic'), { speed_mult: 0.7, shimmer_chance: 0.04 });
  assert.deepEqual(getPondFeedEffect('fish_feed_spirit', 'sovereign'), { speed_mult: 0.35, shimmer_chance: 0.02 });
  assert.deepEqual(getPondFeedEffect('fish_feed_mythic', 'sovereign'), { speed_mult: 1.4, shimmer_chance: 0.18 });

  // Verify shop purchase respects max_stack=200
  const uid = '930000000000000001';
  const db = createMockPondSupabase({
    users: [{ user_id: uid, username: 'FeedBuyer', level: 30, linh_thach: 200000 }],
    user_roles: [],
    user_inventory: [{ user_id: uid, item_id: 'fish_feed_basic', item_category: 'consumable', quantity: 195 }],
  });
  __setSupabaseMockForShop(db);

  const catRes = await getShopCatalog('consumables', { userId: uid });
  assert.equal(catRes.success, true);
  assert.equal(catRes.items.length, 17);

  const overStackRes = await buyShopItem(uid, { category: 'consumables', itemId: 'fish_feed_basic', quantity: 10 });
  assert.equal(overStackRes.success, false);
  assert.equal(overStackRes.error, 'INVENTORY_STACK_LIMIT');

  const okBuyRes = await buyShopItem(uid, { category: 'consumables', itemId: 'fish_feed_basic', quantity: 5 });
  assert.equal(okBuyRes.success, true);
  assert.equal(okBuyRes.cost, 165 * 5);
  assert.equal(getInvQty(db, uid, 'fish_feed_basic'), 200);

  // /tangqua explicitly rejects feeds
  const gRes = await sendGift(uid, '930000000000000002', 'fish_feed_basic', 1);
  assert.equal(gRes.success, false);
  assert.equal(gRes.error, 'INVALID_GIFT_TYPE');
});

test('2. Profit Simulation Across All 4 Regimes (Day 1-2, Early 1k+, Mid ~3-5k, Endgame 10.2k-12.1k Net) + Optimal Rate <= 5.5/day', () => {
  // Verify optimal per-slot daily rate <= 5.5 offspring/day so 1-2 harvests/day fits inside 6-cap
  const optimalFeedByRarity = {
    common: 'fish_feed_basic',
    rare: 'fish_feed_basic',
    epic: 'fish_feed_spirit',
    mythic: 'fish_feed_mythic',
    sovereign: 'fish_feed_mythic',
  };
  for (const [rarity, feedId] of Object.entries(optimalFeedByRarity)) {
    const rate = POND_BASE_OFFSPRING_PER_DAY[rarity] * getPondFeedEffect(feedId, rarity).speed_mult;
    assert.ok(rate <= 5.5, `Optimal rate for ${rarity} (${rate.toFixed(2)}) must be <= 5.5/day`);
  }

  function simulateRegimeNetLt({ fishIds, feedId, acclimPct, seasonId = 'spring', shopDiscountPct = 0 }) {
    const feed = POND_FEED_BY_ID[feedId];
    const discountedUnitFeedCost = shopDiscountPct > 0
      ? Math.max(1, Math.round(feed.price * (1 - shopDiscountPct / 100)))
      : feed.price;
    let totalGross = 0;
    for (const fid of fishIds) {
      const fish = FISH_BY_ID[fid];
      const eff = getPondFeedEffect(feedId, fish.rarity_key);
      const seasonMult = fish.season_id === seasonId ? 1.15 : 1.0;
      const rate = POND_BASE_OFFSPRING_PER_DAY[fish.rarity_key] * (acclimPct / 100) * eff.speed_mult * seasonMult;
      const normalLt = computePondFishSellUnitPrice(fish, { currency: 'lt', isShimmer: false });
      const shimmerLt = computePondFishSellUnitPrice(fish, { currency: 'lt', isShimmer: true });
      const avgUnitLt = normalLt * (1 - eff.shimmer_chance) + shimmerLt * eff.shimmer_chance;
      totalGross += rate * avgUnitLt;
    }
    const cappedGross = Math.min(POND_EXCHANGE_DAILY_LT_HARD_CAP, totalGross);
    const totalFeedCost = discountedUnitFeedCost * fishIds.length;
    return {
      rawGross: Math.round(totalGross),
      cappedGross: Math.round(cappedGross),
      feedCost: totalFeedCost,
      netLt: Math.round(cappedGross - totalFeedCost),
    };
  }

  // Day 1-2 (2 starter slots Ground I common/rare + basic 330 LT)
  const day1 = simulateRegimeNetLt({
    fishIds: ['fish_p1_nguyet_ly', 'fish_p1_ngan_lien_ngu'],
    feedId: 'fish_feed_basic',
    acclimPct: 40,
  });
  const day2 = simulateRegimeNetLt({
    fishIds: ['fish_p1_nguyet_ly', 'fish_p1_ngan_lien_ngu'],
    feedId: 'fish_feed_basic',
    acclimPct: 70,
  });
  assert.ok(day1.netLt >= -150 && day1.netLt <= 220, `Day 1 net ${day1.netLt} expected in [-150, 220]`);
  assert.ok(day2.netLt >= -150 && day2.netLt <= 220, `Day 2 net ${day2.netLt} expected in [-150, 220]`);

  // Early steady (3-4 slots Ground I-II + seasonal, basic feed 495-660 LT)
  const early3 = simulateRegimeNetLt({
    fishIds: ['fish_s_xuan_dao_hoa', 'fish_p2_luc_bao_quy', 'fish_p1_ngan_lien_ngu'],
    feedId: 'fish_feed_basic',
    acclimPct: 100,
    seasonId: 'spring',
  });
  const early4 = simulateRegimeNetLt({
    fishIds: ['fish_s_xuan_dao_hoa', 'fish_p2_luc_bao_quy', 'fish_p1_ngan_lien_ngu', 'fish_p2_thanh_giac_ngu'],
    feedId: 'fish_feed_basic',
    acclimPct: 100,
    seasonId: 'spring',
  });
  assert.ok(early3.netLt >= 1000 && early3.netLt <= 1800, `Early 3 slots net ${early3.netLt} expected in [1000, 1800]`);
  assert.ok(early4.netLt >= 1000 && early4.netLt <= 1800, `Early 4 slots net ${early4.netLt} expected in [1000, 1800]`);

  // Mid steady (5-6 slots Ground III-V, spirit feed 2,375-2,850 LT)
  const mid5 = simulateRegimeNetLt({
    fishIds: ['fish_p5_tu_loi_ca_duoi', 'fish_p5_dien_quang_ngu', 'fish_p4_uc_nien_hai_sam', 'fish_p4_huyen_bang_muc', 'fish_p3_xich_kiem_ngu'],
    feedId: 'fish_feed_spirit',
    acclimPct: 100,
  });
  const mid6 = simulateRegimeNetLt({
    fishIds: ['fish_p5_tu_loi_ca_duoi', 'fish_p5_dien_quang_ngu', 'fish_p4_uc_nien_hai_sam', 'fish_p4_huyen_bang_muc', 'fish_p3_xich_kiem_ngu', 'fish_s_xuan_bich_ngoc'],
    feedId: 'fish_feed_spirit',
    acclimPct: 100,
    seasonId: 'spring',
  });
  assert.ok(mid5.netLt >= 2900 && mid5.netLt <= 5500, `Mid 5 slots net ${mid5.netLt} expected in [2900, 5500]`);
  assert.ok(mid6.netLt >= 2900 && mid6.netLt <= 5500, `Mid 6 slots net ${mid6.netLt} expected in [2900, 5500]`);

  // Endgame max (8/8 top 4 Sovereign + 4 top Mythic, mythic feed 7,600 LT or 5,704 LT @ -25% Role)
  const endgameIds = [
    'fish_p7_thai_co_con_bang_au',
    'fish_p7_am_duong_song_ly',
    'fish_p6_tinh_hai_huyen_con',
    'fish_p5_cuu_thien_loi_long_ngu',
    'fish_p7_hon_don_huyet_man',
    'fish_p7_thai_so_anh_ngu',
    'fish_p6_hu_khong_diep_ngu',
    'fish_p5_loi_nha_giao',
  ];
  const end0 = simulateRegimeNetLt({ fishIds: endgameIds, feedId: 'fish_feed_mythic', acclimPct: 100, shopDiscountPct: 0 });
  const end25 = simulateRegimeNetLt({ fishIds: endgameIds, feedId: 'fish_feed_mythic', acclimPct: 100, shopDiscountPct: 25 });
  assert.ok(end0.rawGross >= POND_EXCHANGE_DAILY_LT_HARD_CAP, `Endgame rawGross ${end0.rawGross} must hit 17,800 cap`);
  assert.equal(end0.cappedGross, 17800);
  assert.equal(end0.feedCost, 7600);
  assert.equal(end0.netLt, 10200);
  assert.equal(end25.feedCost, 5704);
  assert.equal(end25.netLt, 12096);
});

test('3. Starter Gate (Lv.10+ & Catches >= 5), Sequential Unlock #3..#8 + Atomic LT Rollback', async () => {
  const uid = '930000000000000003';
  const db = createMockPondSupabase({
    users: [{ user_id: uid, username: 'StarterTest', level: 9, linh_thach: 500000 }],
    user_fishing_profiles: [{
      user_id: uid,
      ngu_phu: 2000,
      sea_boss_scales: 10,
      total_catches: 4,
      fish_bag_json: { fish_p1_nguyet_ly: { qty: 5, golden_qty: 0, best_weight_kg: 1.5 } },
      pond_slots_unlocked: 2,
      pond_slots_json: [],
    }],
  });

  // Lv.9 & catches=4 -> locked even though DB default pond_slots_unlocked=2
  const lockedHub = await getFishPondHub(uid, { supabase: db });
  assert.equal(lockedHub.success, true);
  assert.equal(lockedHub.starter_unlocked, false);
  assert.equal(lockedHub.unlocked_slots, 0);

  const lockedStock = await stockFishPondSlot(uid, { fishId: 'fish_p1_nguyet_ly' }, { supabase: db });
  assert.equal(lockedStock.success, false);
  assert.equal(lockedStock.error, 'POND_STARTER_GATE_LOCKED');

  // Reach Lv.10 & catches=5 -> #1-2 free unlock!
  db.tables.get('users')[0].level = 10;
  db.tables.get('user_fishing_profiles')[0].total_catches = 5;
  const openHub = await getFishPondHub(uid, { supabase: db });
  assert.equal(openHub.starter_unlocked, true);
  assert.equal(openHub.unlocked_slots, POND_STARTER_FREE_SLOTS);

  // Unlock #3 requires Lv.20
  const lowLvlUnlock = await unlockFishPondSlot(uid, { supabase: db });
  assert.equal(lowLvlUnlock.success, false);
  assert.equal(lowLvlUnlock.error, 'LEVEL_TOO_LOW');

  // Set Lv.95 and test rollback on DB failure during unlock #3
  db.tables.get('users')[0].level = 95;
  db.setFailProfileUpdateOnce(true);
  await assert.rejects(() => unlockFishPondSlot(uid, { supabase: db }), /INJECTED_PROFILE_WRITE_FAILURE/);
  // LT MUST be fully rolled back to 500,000!
  assert.equal(db.tables.get('users')[0].linh_thach, 500000);
  assert.equal(db.tables.get('user_fishing_profiles')[0].pond_slots_unlocked, 2);

  // Unlock #3..#8 sequentially -> exact totals 116,000 LT + 1,150 NP + 6 scales
  for (let expectedSlot = 3; expectedSlot <= 8; expectedSlot += 1) {
    const uRes = await unlockFishPondSlot(uid, { supabase: db });
    assert.equal(uRes.success, true, `Failed unlocking slot #${expectedSlot}: ${uRes.error}`);
    assert.equal(uRes.unlocked_slot_index, expectedSlot);
  }
  assert.equal(db.tables.get('users')[0].linh_thach, 500000 - 116000);
  assert.equal(db.tables.get('user_fishing_profiles')[0].ngu_phu, 2000 - 1150);
  assert.equal(db.tables.get('user_fishing_profiles')[0].sea_boss_scales, 10 - 6);

  const overMax = await unlockFishPondSlot(uid, { supabase: db });
  assert.equal(overMax.success, false);
  assert.equal(overMax.error, 'POND_MAX_SLOTS_REACHED');
});

test('4. Strict Inventory Isolation: Golden & Aquarium Guards on Stock, Isolated pond_harvest_json & Clear Returning ONLY 2 Normal Broodstock', async () => {
  const uid = '930000000000000004';
  const now = new Date('2026-12-06T00:00:00.000Z');
  const db = createMockPondSupabase({
    users: [{ user_id: uid, username: 'IsoTest', level: 60, linh_thach: 10000 }],
    user_fishing_profiles: [{
      user_id: uid,
      ngu_phu: 100,
      sea_boss_scales: 0,
      total_catches: 20,
      aquarium_slots_json: ['fish_p1_nguyet_ly'],
      fish_bag_json: {
        // 2 total but 1 reserved in Aquarium -> only 1 available -> MUST reject!
        fish_p1_nguyet_ly: { qty: 2, golden_qty: 0, best_weight_kg: 2.0 },
        // 2 total with 1 golden -> only 1 normal -> MUST reject!
        fish_p1_bang_ha: { qty: 2, golden_qty: 1, best_weight_kg: 1.2 },
        // 3 total with 1 golden -> 2 normal -> MUST succeed and preserve 1 golden!
        fish_p1_ngan_lien_ngu: { qty: 3, golden_qty: 1, best_weight_kg: 3.1 },
        // 4 normal in bag & 1 reserved in Aquarium -> 3 available -> MUST succeed leaving >= 2!
        fish_p2_luc_bao_quy: { qty: 4, golden_qty: 0, best_weight_kg: 5.5 },
      },
      pond_slots_unlocked: 3,
      pond_slots_json: [],
      pond_harvest_json: {},
    }],
    user_inventory: [
      { user_id: uid, item_id: 'fish_feed_basic', item_category: 'consumable', quantity: 10 },
    ],
  });

  // A. Aquarium reservation guard (2 total - 1 reserved = 1 < 2)
  const aqBlock = await stockFishPondSlot(uid, { fishId: 'fish_p1_nguyet_ly' }, { supabase: db, now });
  assert.equal(aqBlock.success, false);
  assert.equal(aqBlock.error, 'INSUFFICIENT_NORMAL_FISH_FOR_POND');

  // B. Golden fish protection guard (2 total - 1 golden = 1 normal < 2)
  const goldBlock = await stockFishPondSlot(uid, { fishId: 'fish_p1_bang_ha' }, { supabase: db, now });
  assert.equal(goldBlock.success, false);
  assert.equal(goldBlock.error, 'INSUFFICIENT_NORMAL_FISH_FOR_POND');

  // C. Valid stock deducts 2 normal physically, preserving golden_qty=1
  const okStock1 = await stockFishPondSlot(uid, { fishId: 'fish_p1_ngan_lien_ngu', slotIndex: 1 }, { supabase: db, now });
  assert.equal(okStock1.success, true);
  let bag = db.tables.get('user_fishing_profiles')[0].fish_bag_json;
  assert.deepEqual(bag.fish_p1_ngan_lien_ngu, { qty: 1, golden_qty: 1, best_weight_kg: 3.1 });

  // D. Duplicate species across slots rejected
  await stockFishPondSlot(uid, { fishId: 'fish_p2_luc_bao_quy', slotIndex: 2 }, { supabase: db, now });
  const dupRes = await stockFishPondSlot(uid, { fishId: 'fish_p2_luc_bao_quy', slotIndex: 3 }, { supabase: db, now });
  assert.equal(dupRes.success, false);
  assert.equal(dupRes.error, 'DUPLICATE_POND_SPECIES');

  // E. Feed & advance 24h -> harvest moves offspring to pond_harvest_json ONLY (never fish_bag_json!)
  await feedFishPondSlots(uid, { feedId: 'fish_feed_basic', slotIndex: 'all', bags: 1 }, { supabase: db, now });
  const later24h = new Date(now.getTime() + 24 * 3600000);
  const harvRes = await harvestFishPond(uid, { slotIndex: 1 }, { supabase: db, now: later24h, rng: () => 0.99 });
  assert.equal(harvRes.success, true);
  assert.ok(harvRes.harvested_count >= 2);
  const prof = db.tables.get('user_fishing_profiles')[0];
  assert.equal(prof.fish_bag_json.fish_p1_ngan_lien_ngu.qty, 1, 'Harvest MUST NOT touch fish_bag_json');
  assert.equal(prof.pond_harvest_json.fish_p1_ngan_lien_ngu.qty, harvRes.harvested_count);

  // Verify pond_harvest_json fish CANNOT be used in Tien Tru cooking, pet gifting, or aquarium
  prof.pond_harvest_json.fish_p4_uc_nien_hai_sam = { qty: 3, shimmer_qty: 1 };
  prof.pond_harvest_json.fish_p7_thai_co_con_bang_au = { qty: 2, shimmer_qty: 1 };
  const cookSpecFail = await cookTienTruDish(uid, { dishId: 'dish_tuyet_lien_hai_sam' }, { supabase: db, now: later24h });
  assert.equal(cookSpecFail.success, false);
  assert.equal(cookSpecFail.error, 'INSUFFICIENT_FISH_INGREDIENT');

  const cookMythFail = await cookTienTruDish(uid, { dishId: 'item_ngu_linh_chau' }, { supabase: db, now: later24h });
  assert.equal(cookMythFail.success, false);
  assert.equal(cookMythFail.error, 'INSUFFICIENT_FISH_INGREDIENT');

  const giftFail = await giftFishToPet(uid, { fishId: 'fish_p4_uc_nien_hai_sam' }, { supabase: db, now: later24h });
  assert.equal(giftFail.success, false);
  assert.equal(giftFail.error, 'INSUFFICIENT_FISH');

  const aqFail = await manageAquarium(uid, { action: 'place', fishId: 'fish_p4_uc_nien_hai_sam' }, { supabase: db, now: later24h });
  assert.equal(aqFail.success, false);
  assert.equal(aqFail.error, 'FISH_NOT_OWNED');

  // F. Clear slot 2: uncollected offspring -> pond_harvest_json, ONLY 2 broodstock -> fish_bag_json
  const profBeforeClear = db.tables.get('user_fishing_profiles')[0];
  const bagQtyBeforeClear = profBeforeClear.fish_bag_json.fish_p2_luc_bao_quy.qty; // 2 left from 4
  const clearRes = await clearFishPondSlot(uid, { slotIndex: 2 }, { supabase: db, now: later24h, rng: () => 0.99 });
  assert.equal(clearRes.success, true);
  assert.equal(clearRes.returned_broodstock, 2);
  assert.ok(clearRes.moved_offspring_to_harvest >= 2);
  const profAfterClear = db.tables.get('user_fishing_profiles')[0];
  assert.equal(profAfterClear.fish_bag_json.fish_p2_luc_bao_quy.qty, bagQtyBeforeClear + 2);
  assert.equal(profAfterClear.pond_harvest_json.fish_p2_luc_bao_quy.qty, clearRes.moved_offspring_to_harvest);
});

test('5. Acclimation 40->70->100 (Zero Retroactive Abuse), Season +15%, Shimmer, & Incompatible Feed Rejection', async () => {
  const uid = '930000000000000005';
  const t0 = new Date('2026-12-07T00:00:00.000Z'); // Monday -> check current season dynamically
  const db = createMockPondSupabase({
    users: [{ user_id: uid, username: 'Breeder', level: 90, linh_thach: 10000 }],
    user_fishing_profiles: [{
      user_id: uid,
      ngu_phu: 100,
      total_catches: 50,
      pond_slots_unlocked: 3,
      fish_bag_json: {
        fish_p7_thai_co_con_bang_au: { qty: 2, golden_qty: 0, best_weight_kg: 80 },
        fish_p1_nguyet_ly: { qty: 2, golden_qty: 0, best_weight_kg: 1.5 },
      },
      pond_slots_json: [],
      pond_harvest_json: {},
    }],
    user_inventory: [
      { user_id: uid, item_id: 'fish_feed_basic', item_category: 'consumable', quantity: 5 },
      { user_id: uid, item_id: 'fish_feed_mythic', item_category: 'consumable', quantity: 10 },
    ],
  });

  await stockFishPondSlot(uid, { fishId: 'fish_p7_thai_co_con_bang_au', slotIndex: 1 }, { supabase: db, now: t0 });
  await stockFishPondSlot(uid, { fishId: 'fish_p1_nguyet_ly', slotIndex: 2 }, { supabase: db, now: t0 });

  // Basic feed rejected on Sovereign without consuming bags
  const badFeed = await feedFishPondSlots(uid, { feedId: 'fish_feed_basic', slotIndex: 1, bags: 1 }, { supabase: db, now: t0 });
  assert.equal(badFeed.success, false);
  assert.equal(badFeed.error, 'INCOMPATIBLE_FEED_TIER');
  assert.equal(badFeed.bags_consumed, 0);
  assert.equal(getInvQty(db, uid, 'fish_feed_basic'), 5);

  // Feed Sovereign with 3x mythic (72h) -> verify acclimation 40 -> 70 -> 100 and time-invariance (24h once == 24 x 1h)
  const okFeed = await feedFishPondSlots(uid, { feedId: 'fish_feed_mythic', slotIndex: 1, bags: 3 }, { supabase: db, now: t0 });
  assert.equal(okFeed.success, true);
  assert.equal(okFeed.bags_consumed, 3);
  assert.equal(okFeed.slots[0].feed_hours_remaining, 72);
  assert.equal(okFeed.slots[0].acclimation_pct, 40);

  // Mix feed type rejected while feed_hours_remaining > 0
  await feedFishPondSlots(uid, { feedId: 'fish_feed_basic', slotIndex: 2, bags: 1 }, { supabase: db, now: t0 });
  const mixFeed = await feedFishPondSlots(uid, { feedId: 'fish_feed_mythic', slotIndex: 2, bags: 1 }, { supabase: db, now: t0 });
  assert.equal(mixFeed.success, false);
  assert.equal(mixFeed.error, 'FEED_TYPE_MISMATCH');

  // Check 24h settle once vs 24 x 1h step invariance
  const baseProfClone = structuredClone(db.tables.get('user_fishing_profiles')[0]);
  const userRow = db.tables.get('users')[0];
  const sOnce = settlePondSlotsState(structuredClone(baseProfClone), userRow, new Date(t0.getTime() + 24 * 3600000), () => 0.05);
  let stepProf = structuredClone(baseProfClone);
  for (let h = 1; h <= 24; h += 1) {
    const resH = settlePondSlotsState(stepProf, userRow, new Date(t0.getTime() + h * 3600000), () => 0.05);
    stepProf = { ...stepProf, pond_slots_json: resH.slots, pond_death_log_json: resH.deathLog };
  }
  assert.equal(sOnce.slots[0].acclimation_pct, 70);
  assert.equal(stepProf.pond_slots_json[0].acclimation_pct, 70);
  assert.equal(sOnce.slots[0].offspring_qty, stepProf.pond_slots_json[0].offspring_qty);
  assert.ok(Math.abs(sOnce.slots[0].breed_progress - stepProf.pond_slots_json[0].breed_progress) < 1e-4);

  // Verify Day 1 produces less than Day 3 (no retroactive 100% abuse) and Shimmer triggers at rng=0.05 < 0.18
  const day1Offspring = sOnce.slots[0].offspring_qty + sOnce.slots[0].breed_progress;
  const s48 = settlePondSlotsState(structuredClone({ ...baseProfClone, pond_slots_json: sOnce.slots }), userRow, new Date(t0.getTime() + 48 * 3600000), () => 0.05);
  assert.equal(s48.slots[0].acclimation_pct, 100);
  const day3Input = structuredClone({
    ...baseProfClone,
    pond_slots_json: s48.slots.map((s) => ({ ...s, offspring_qty: 0, shimmer_offspring_qty: 0, breed_progress: 0 })),
  });
  const s72 = settlePondSlotsState(day3Input, userRow, new Date(t0.getTime() + 72 * 3600000), () => 0.05);
  const day3Offspring = s72.slots[0].offspring_qty + s72.slots[0].breed_progress;
  assert.ok(day1Offspring < day3Offspring * 0.65, `Day 1 (${day1Offspring}) must be much lower than Day 3 (${day3Offspring})`);
  assert.equal(s72.slots[0].shimmer_offspring_qty, s72.slots[0].offspring_qty, 'rng=0.05 < 0.18 grants Shimmer');
});

test('6. NO vacation_mode Freeze + Starvation Death Rule (>48h -25%/24h -> 0% Death, Zero Feed Consumed on Dead Slot)', async () => {
  const uid = '930000000000000006';
  const t0 = new Date('2026-12-06T00:00:00.000Z');
  const db = createMockPondSupabase({
    users: [{ user_id: uid, username: 'StarveTest', level: 50, linh_thach: 10000 }],
    // Put vacation_mode: true in user_quanli_profiles — fishPondService MUST completely ignore it!
    user_quanli_profiles: [{ user_id: uid, vacation_mode: true }],
    user_fishing_profiles: [{
      user_id: uid,
      ngu_phu: 100,
      total_catches: 10,
      pond_slots_unlocked: 2,
      fish_bag_json: { fish_p1_ngan_lien_ngu: { qty: 4, golden_qty: 0, best_weight_kg: 2.0 } },
      pond_slots_json: [{
        slot_index: 1,
        fish_id: 'fish_p1_ngan_lien_ngu',
        broodstock_qty: 2,
        offspring_qty: 2,
        shimmer_offspring_qty: 0,
        feed_id: 'fish_feed_basic',
        feed_hours_remaining: 24,
        starved_hours: 0,
        acclimation_pct: 100,
        breed_progress: 0,
        stocked_at_ms: t0.getTime(),
        last_settled_at_ms: t0.getTime(),
      }],
      pond_harvest_json: {},
      pond_death_log_json: [],
    }],
    user_inventory: [
      { user_id: uid, item_id: 'fish_feed_basic', item_category: 'consumable', quantity: 5 },
    ],
  });

  // Advance 24h fed + 48h grace = 72h -> feed=0, starved=48, acclimation STILL 100% despite vacation_mode=true!
  const tGraceEnd = new Date(t0.getTime() + 72 * 3600000);
  const hubGrace = await getFishPondHub(uid, { supabase: db, now: tGraceEnd, rng: () => 0.99 });
  assert.equal(hubGrace.slots[0].feed_hours_remaining, 0);
  assert.equal(hubGrace.slots[0].starved_hours, POND_STARVE_GRACE_HOURS);
  assert.equal(hubGrace.slots[0].acclimation_pct, 100);
  assert.equal(hubGrace.slots[0].broodstock_qty, 2);

  // Advance +24h beyond grace (total +96h from t0) -> acclimation drops -25% (100 -> 75%)
  const tDecay24 = new Date(tGraceEnd.getTime() + 24 * 3600000);
  const hubDecay = await getFishPondHub(uid, { supabase: db, now: tDecay24, rng: () => 0.99 });
  assert.equal(hubDecay.slots[0].starved_hours, 72);
  assert.equal(hubDecay.slots[0].acclimation_pct, 75);

  // Advance +72h more (75% -> 0% death!) AND try feeding -> MUST fail POND_SLOT_DIED & consume ZERO bags!
  const tDead = new Date(tDecay24.getTime() + 72 * 3600000);
  const feedOnDead = await feedFishPondSlots(
    uid,
    { feedId: 'fish_feed_basic', slotIndex: 1, bags: 1 },
    { supabase: db, now: tDead, rng: () => 0.99 },
  );
  assert.equal(feedOnDead.success, false);
  assert.equal(feedOnDead.error, 'POND_SLOT_DIED');
  assert.equal(feedOnDead.bags_consumed, 0);
  assert.equal(getInvQty(db, uid, 'fish_feed_basic'), 5, 'Feed bags MUST NOT be consumed when slot dies on settle');

  const profAfterDeath = db.tables.get('user_fishing_profiles')[0];
  assert.equal(profAfterDeath.pond_slots_json[0].broodstock_qty, 0);
  assert.equal(profAfterDeath.pond_slots_json[0].offspring_qty, 0);
  assert.equal(profAfterDeath.pond_slots_json[0].fish_id, null);
  assert.equal(profAfterDeath.pond_slots_unlocked, 2, 'Slot remains unlocked after death');
  assert.equal(profAfterDeath.pond_death_log_json.length, 1);
  assert.equal(profAfterDeath.pond_death_log_json[0].fish_id, 'fish_p1_ngan_lien_ngu');
});

test('7. /exchange fish LT (17,800/day Cap, 0% Bond) & Ngư Phù (120/day Cap) + UTC+7 Reset', async () => {
  const uid = '930000000000000007';
  const day1 = new Date('2026-12-06T03:00:00.000Z'); // 10:00 VN Dec 6
  const day2 = new Date('2026-12-07T03:00:00.000Z'); // 10:00 VN Dec 7
  const db = createMockPondSupabase({
    users: [{ user_id: uid, username: 'ExchangeTester', level: 100, linh_thach: 0 }],
    // Active Tier-10 pet (+15% allSourceLtPct) MUST NOT boost /exchange fish!
    user_pets: [{ user_id: uid, pet_id: 7001, pet_type: 'cuu_vi_hong_ho', pet_name: 'Cửu Vĩ', is_active: true, affection_points: 12000, affection_tier: 10 }],
    user_fishing_profiles: [{
      user_id: uid,
      ngu_phu: 10,
      total_catches: 50,
      pond_slots_unlocked: 8,
      fish_bag_json: { fish_p1_nguyet_ly: { qty: 9, golden_qty: 0, best_weight_kg: 1.5 } },
      pond_harvest_json: {
        // 50 normal (512 LT each = 25,600 LT) + 5 shimmer (767 LT each)
        fish_p7_thai_co_con_bang_au: { qty: 55, shimmer_qty: 5 },
        // 10 common (2 NP each) + 10 epic (10 NP each)
        fish_p5_dien_quang_ngu: { qty: 20, shimmer_qty: 4 },
      },
      pond_exchange_date: null,
      pond_exchange_lt_today: 0,
      pond_exchange_np_today: 0,
    }],
  });

  // Verify exact unit pricing formula
  assert.equal(computePondFishSellUnitPrice('fish_p7_thai_co_con_bang_au', { currency: 'lt', isShimmer: false }), 512);
  assert.equal(computePondFishSellUnitPrice('fish_p7_thai_co_con_bang_au', { currency: 'lt', isShimmer: true }), 767);
  assert.equal(computePondFishSellUnitPrice('fish_p5_dien_quang_ngu', { currency: 'ngu_phu', isShimmer: false }), 9);
  assert.equal(computePondFishSellUnitPrice('fish_p5_dien_quang_ngu', { currency: 'ngu_phu', isShimmer: true }), 14);

  const exHub = await getExchangeFishHub(uid, { supabase: db, now: day1 });
  assert.equal(exHub.success, true);
  assert.equal(exHub.total_qty, 75);

  // Sell 1 normal sovereign -> exact 512 LT (exempt from +15% Bond!)
  const sellOne = await sellExchangeFish(uid, { fishId: 'fish_p7_thai_co_con_bang_au', currency: 'lt', qty: 1 }, { supabase: db, now: day1 });
  assert.equal(sellOne.success, true);
  assert.equal(sellOne.lt_gained, 512);
  assert.equal(db.tables.get('users')[0].linh_thach, 512);

  // Sell rest of sovereign -> hits hard cap 17,800 LT/day and preserves surplus fish in pond_harvest_json!
  const sellRest = await sellExchangeFish(uid, { fishId: 'fish_p7_thai_co_con_bang_au', currency: 'lt', sellAll: true }, { supabase: db, now: day1 });
  assert.equal(sellRest.success, true);
  assert.equal(sellRest.exchange_daily.lt_today, 17800);
  assert.equal(db.tables.get('users')[0].linh_thach, 17800);
  const leftSov = db.tables.get('user_fishing_profiles')[0].pond_harvest_json.fish_p7_thai_co_con_bang_au;
  assert.ok(leftSov && leftSov.qty > 10, 'Surplus fish beyond 17,800 cap must remain in pond_harvest_json');
  assert.equal(db.tables.get('user_fishing_profiles')[0].fish_bag_json.fish_p1_nguyet_ly.qty, 9, 'fish_bag_json untouched');

  // Further LT sell on same day blocked
  const blockedLt = await sellExchangeFish(uid, { currency: 'lt', sellAll: true }, { supabase: db, now: day1 });
  assert.equal(blockedLt.success, false);
  assert.equal(blockedLt.error, 'POND_EXCHANGE_DAILY_CAP_REACHED');

  // Same day Ngư Phù exchange still works up to 120 NP/day cap!
  const sellNp = await sellExchangeFish(uid, { fishId: 'fish_p5_dien_quang_ngu', currency: 'ngu_phu', sellAll: true }, { supabase: db, now: day1 });
  assert.equal(sellNp.success, true);
  assert.equal(sellNp.exchange_daily.np_today, 120);
  assert.equal(db.tables.get('user_fishing_profiles')[0].ngu_phu, 10 + 120);

  const blockedNp = await sellExchangeFish(uid, { currency: 'ngu_phu', sellAll: true }, { supabase: db, now: day1 });
  assert.equal(blockedNp.success, false);
  assert.equal(blockedNp.error, 'POND_EXCHANGE_DAILY_CAP_REACHED');

  // Next UTC+7 day resets both LT & NP caps!
  const nextDaySell = await sellExchangeFish(uid, { fishId: 'fish_p7_thai_co_con_bang_au', currency: 'lt', qty: 1 }, { supabase: db, now: day2 });
  assert.equal(nextDaySell.success, true);
  assert.equal(nextDaySell.lt_gained, 512);
  assert.equal(nextDaySell.exchange_daily.lt_today, 512);
  assert.equal(nextDaySell.exchange_daily.np_today, 0);
});

test('8. 1600x900 WebP Canvas Render + Express Routes + Router Edge Cache Contract', async () => {
  clearFishPondCardCache();

  // 1. Render 1600x900 WebP and verify exact decoded image dimensions
  const samplePayload = {
    user_id: '930000000000000008',
    username: 'CanvasTester',
    unlocked_slots: 6,
    season_id: 'spring',
    season_name: 'Mùa Xuân',
    harvest_total_qty: 12,
    harvest_shimmer_qty: 3,
    exchange_lt_today: 8500,
    exchange_lt_cap: POND_EXCHANGE_DAILY_LT_HARD_CAP,
    exchange_np_today: 30,
    exchange_np_cap: POND_EXCHANGE_DAILY_NP_HARD_CAP,
    slots: [
      { slot_index: 1, unlocked: true, fish_id: 'fish_p2_luc_bao_quy', broodstock_qty: 2, offspring_qty: 3, shimmer_offspring_qty: 0, feed_id: 'fish_feed_basic', feed_hours_remaining: 48, starved_hours: 0, acclimation_pct: 70, breed_progress: 0.4, seasonal_match: false, effective_rate_per_day: 3.5 },
      { slot_index: 2, unlocked: true, fish_id: 'fish_s_xuan_bach_hoa_tien_ly', broodstock_qty: 2, offspring_qty: 6, shimmer_offspring_qty: 2, feed_id: 'fish_feed_mythic', feed_hours_remaining: 72, starved_hours: 0, acclimation_pct: 100, breed_progress: 0, seasonal_match: true, effective_rate_per_day: 5.95 },
      { slot_index: 3, unlocked: true, fish_id: 'fish_p5_cuu_thien_loi_long_ngu', broodstock_qty: 2, offspring_qty: 1, shimmer_offspring_qty: 0, feed_id: 'fish_feed_mythic', feed_hours_remaining: 0, starved_hours: 60, acclimation_pct: 87.5, breed_progress: 0.2, seasonal_match: false, effective_rate_per_day: 0 },
      { slot_index: 4, unlocked: true, fish_id: null, broodstock_qty: 0, offspring_qty: 0, shimmer_offspring_qty: 0, just_died: true, last_death: { fish_name: 'Lý Ngư Ánh Trăng', died_at: '2026-12-06T00:00:00.000Z' } },
      { slot_index: 5, unlocked: true, fish_id: null, broodstock_qty: 0, offspring_qty: 0, shimmer_offspring_qty: 0 },
      { slot_index: 6, unlocked: true, fish_id: null, broodstock_qty: 0, offspring_qty: 0, shimmer_offspring_qty: 0 },
      { slot_index: 7, unlocked: false },
      { slot_index: 8, unlocked: false },
    ],
  };
  samplePayload.sig = computeFishPondCardSignature(samplePayload);
  const webpBuf = await renderFishPondCard(samplePayload);
  assert.ok(Buffer.isBuffer(webpBuf) && webpBuf.length > 20000);
  assert.equal(webpBuf.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(webpBuf.subarray(8, 12).toString('ascii'), 'WEBP');
  const decodedImg = await loadImage(webpBuf);
  assert.equal(decodedImg.width, 1600);
  assert.equal(decodedImg.height, 900);

  // 2. Router Edge Cache & DB-backed getFishPondCardImage
  assert.equal(isEdgeCacheableImageRoute('/api/fishing/pond-card/930000000000000008.webp?sig=abc123'), true);

  const mockDb = createMockPondSupabase({
    users: [{ user_id: '930000000000000008', username: 'CardDbUser', level: 30, linh_thach: 5000 }],
    user_fishing_profiles: [{
      user_id: '930000000000000008',
      total_catches: 10,
      pond_slots_unlocked: 2,
      pond_slots_json: [],
      pond_harvest_json: {},
    }],
  });
  const cardRes = await getFishPondCardImage('930000000000000008', { supabase: mockDb });
  assert.equal(cardRes.ok, true);
  assert.equal(cardRes.buffer.subarray(0, 4).toString('ascii'), 'RIFF');

  // 3. Express HTTP contract across all 9 new routes
  const { default: app } = await import('../../src/server.js');
  const prevApiKey = process.env.BACKEND_API_KEY;
  process.env.BACKEND_API_KEY = prevApiKey || 'wave5a_test_secret';
  const apiKey = process.env.BACKEND_API_KEY;
  const uid = '930000000000000009';
  markUserAckedInCache(uid);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const authHeaders = { 'Content-Type': 'application/json', 'x-api-key': apiKey };

  try {
    const postRoutes = [
      '/api/fishing/pond/unlock',
      '/api/fishing/pond/stock',
      '/api/fishing/pond/feed',
      '/api/fishing/pond/harvest',
      '/api/fishing/pond/clear',
      '/api/exchange/fish/sell',
    ];
    for (const route of postRoutes) {
      const noKey = await fetch(`${baseUrl}${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: uid }),
      });
      assert.ok([401, 403].includes(noKey.status), `Expected 401/403 without x-api-key on ${route}`);

      const badUid = await fetch(`${baseUrl}${route}`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ userId: '{user_id}' }),
      });
      assert.equal(badUid.status, 400, `Expected 400 on INVALID_USER_ID for ${route}`);
      assert.equal((await badUid.json()).error, 'INVALID_USER_ID');
    }

    const badGetHub = await fetch(`${baseUrl}/api/fishing/pond/hub/invalid_uid`);
    assert.equal(badGetHub.status, 400);

    const badExHub = await fetch(`${baseUrl}/api/exchange/fish/invalid_uid`);
    assert.equal(badExHub.status, 400);

    const badCard = await fetch(`${baseUrl}/api/fishing/pond-card/invalid_uid.webp`);
    assert.equal(badCard.status, 400);
  } finally {
    clearUpdateGateCache(uid);
    if (prevApiKey === undefined) delete process.env.BACKEND_API_KEY;
    else process.env.BACKEND_API_KEY = prevApiKey;
    await new Promise((resolve) => server.close(resolve));
  }
});
