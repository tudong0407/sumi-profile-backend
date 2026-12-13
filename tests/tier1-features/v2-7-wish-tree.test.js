/**
 * tests/tier1-features/v2-7-wish-tree.test.js
 * SuMi Ver 2.7 Task 2 (Phase 3A):
 * - Batch 1 12-asset parity & catalog/frame/bg/voucher registration (0 raw Unicode, 0 PvP/Hon Nguyen drops)
 * - /uocnguyen 3 offering tiers (5/3/1, 46.000 LT/day cap), wish_silk_ribbon free voucher + /use integration
 * - 12h Lifestyle Buff stacking & cross-service math (expService, explorerService, fishingService, dongPhuService, profileService)
 * - 50-pt Server Wish Tree -> 2h « Mưa Hoa Tiên Giới », contributor-only [Hái Lộc Linh Thụ], Donor Board
 * - Quầy Đổi Phúc Duyên (3 titles + bg + frame + 5 weekly 1/wk utility items) & equipWishTitle
 * - UTC+7 daily/weekly lazy resets, Discord embed guardrail (flush • & 1-level ↳), HTTP routes, and migrate_v2_7_mega --dry-run
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  WISH_CONSTANTS,
  WISH_FORBIDDEN_DROP_IDS,
  WISH_LIFESTYLE_BUFFS,
  WISH_OFFERING_TIERS,
  WISH_BLOOM_LOOT_POOL,
  WISH_TITLES,
  WISH_BLESSING_SHOP_ITEMS,
} from '../../src/data/v27WishCatalog.js';
import {
  ALL_CONSUMABLE_BY_ID,
  AVATAR_FRAMES,
  AVATAR_FRAME_BY_ID,
  BACKGROUND_CATALOG,
  BACKGROUND_BY_ID,
  resolveSafeAssetPath,
} from '../../src/data/catalog.js';
import { em } from '../../src/config/emojiHelper.js';
import { lookupInfo } from '../../src/services/infoService.js';
import { USABLE_ITEM_IDS, __setSupabaseMockForUse, useConsumableItem } from '../../src/services/useService.js';
import {
  equipTarget,
  isPaidCosmeticItem,
  getFramesOverview,
  __setSupabaseMockForInventory,
} from '../../src/services/inventoryService.js';
import {
  __setSupabaseMockForWishTree,
  __resetWishTreeTestStore,
  getWishHub,
  makeWishOffering,
  claimWishTreeBloom,
  buyWishShopItem,
  equipWishTitle,
  getWishDonors,
  getActiveWishMultipliers,
  formatWishProfileLines,
} from '../../src/services/wishTreeService.js';
import { computeExpMultiplier, getUserExpBoostSummary } from '../../src/services/expService.js';
import { __setSupabaseMockForExplorer, startExpedition } from '../../src/services/explorerService.js';
import { rollFishFromGroundAndSeason } from '../../src/services/fishingService.js';
import {
  __setSupabaseMockForDongPhu,
  getDongPhuHub,
  ventTrocKhiInstantForWish,
} from '../../src/services/dongPhuService.js';
import { __setSupabaseMockForProfile, getProfileData } from '../../src/services/profileService.js';
import { __resetUpdateGateTestStore } from '../../src/services/updateGateService.js';
import { LATEST_VERSION } from '../../src/data/changelogs.js';
import app from '../../src/server.js';
import {
  buildV27MegaMigrationStatements,
  runMigration as runV27Migration,
} from '../../scripts/migrate_v2_7_mega.mjs';
import { V27_MEGA_SYNC_TABLES } from '../../scripts/migrate_v2_2_sync_triggers.mjs';
import { V27_WISH_USER_CHILD_TABLES } from '../../src/services/dbSyncService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKTREE_ROOT = path.resolve(__dirname, '../..');
const BATCH1_JSON_PATH = 'C:/Users/Fuyumi-ASUSF16/.gemini/antigravity/scratch/Ver2_7_Mega_Art_Prompt_Pack/SuMi_Ver2_7_Batch1_UocNguyen_12_Prompts.json';
const METRICS_JSON_PATH = path.join(WORKTREE_ROOT, 'src/data/v18BondFrameMetrics.json');

function assertCleanEmbedFormat(text, label) {
  const s = String(text || '');
  assert.ok(!/\bundefined\b/i.test(s), `${label}: contains undefined`);
  assert.ok(!/\bNaN\b/.test(s), `${label}: contains NaN`);
  const stripped = s.replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '');
  const emojiMatch = stripped.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]|\p{Extended_Pictographic}/u);
  assert.equal(Boolean(emojiMatch), false, `${label}: raw Unicode emoji '${emojiMatch?.[0] || ''}' found`);
  for (const line of s.split('\n')) {
    assert.ok(!line.startsWith('\u00A0\u00A0\u00A0\u00A0↳'), `${label}: 2-level indent found in line '${line}'`);
    assert.ok(!/^\s+•\s/.test(line), `${label}: indented top-level bullet found in line '${line}'`);
  }
}

function createWishMockSupabase(seed = {}) {
  const tables = {
    users: new Map((seed.users || []).map((r) => [String(r.user_id), { ...r }])),
    user_wish_profiles: new Map((seed.user_wish_profiles || []).map((r) => [String(r.user_id), { ...r }])),
    server_wish_tree_daily: new Map((seed.server_wish_tree_daily || []).map((r) => [String(r.day_key), { ...r }])),
    user_inventory: new Map((seed.user_inventory || []).map((r) => [`${r.user_id}:${r.item_id}`, { ...r }])),
    user_frames: new Map((seed.user_frames || []).map((r) => [`${r.user_id}:${r.frame_id}`, { ...r }])),
    user_pets: new Map((seed.user_pets || []).map((r) => [String(r.pet_id), { ...r }])),
    user_dong_phu_profiles: new Map((seed.user_dong_phu_profiles || []).map((r) => [String(r.user_id), { ...r }])),
    user_dong_phu_rentals: new Map((seed.user_dong_phu_rentals || []).map((r) => [`${r.user_id}:${r.chamber_id}`, { ...r }])),
    user_pet_minigames: new Map((seed.user_pet_minigames || []).map((r) => [String(r.user_id), { ...r }])),
    user_pet_items: [...(seed.user_pet_items || [])],
    user_roles: [...(seed.user_roles || [])],
    user_domains: [...(seed.user_domains || [])],
    explorer_expeditions: [...(seed.explorer_expeditions || [])],
    user_quanli_profiles: new Map((seed.user_quanli_profiles || []).map((r) => [String(r.user_id), { ...r }])),
    user_pet_phap_tuong: [...(seed.user_pet_phap_tuong || [])],
    v_user_equipped_items: [...(seed.v_user_equipped_items || [])],
    user_quests: new Map((seed.user_quests || []).map((r) => [String(r.user_id), { ...r }])),
    clans: new Map((seed.clans || []).map((r) => [String(r.clan_id), { ...r }])),
  };

  function getRows(tableName) {
    const store = tables[tableName];
    if (!store) return [];
    if (store instanceof Map) return [...store.values()].map((r) => ({ ...r }));
    return store.map((r) => ({ ...r }));
  }

  function upsertRow(tableName, row, onConflict) {
    const store = tables[tableName];
    if (!store) return { ...row };
    if (store instanceof Map) {
      let key = null;
      if (tableName === 'users' || tableName === 'user_wish_profiles' || tableName === 'user_dong_phu_profiles' || tableName === 'user_pet_minigames' || tableName === 'user_quanli_profiles' || tableName === 'user_quests') {
        key = String(row.user_id);
      } else if (tableName === 'server_wish_tree_daily') {
        key = String(row.day_key);
      } else if (tableName === 'user_inventory') {
        key = `${row.user_id}:${row.item_id}`;
      } else if (tableName === 'user_frames') {
        key = `${row.user_id}:${row.frame_id}`;
      } else if (tableName === 'user_dong_phu_rentals') {
        key = `${row.user_id}:${row.chamber_id}`;
      } else if (tableName === 'user_pets') {
        key = String(row.pet_id);
      } else if (onConflict && row[onConflict] !== undefined) {
        key = String(row[onConflict]);
      }
      const prev = key ? store.get(key) : null;
      const merged = prev ? { ...prev, ...row } : { ...row };
      if (key) store.set(key, merged);
      return { ...merged };
    }
    const copy = { ...row };
    if (tableName === 'explorer_expeditions' && copy.id === undefined) {
      copy.id = store.length + 1;
    }
    store.push(copy);
    return { ...copy };
  }

  function makeQuery(tableName) {
    const filters = [];
    let action = 'select';
    let writePayload = null;
    let conflictCols = '';
    let orderCol = null;
    let orderAsc = true;
    let limitCount = null;
    let isSingle = false;
    let isMaybeSingle = false;

    const builder = {
      select() { return builder; },
      eq(col, val) { filters.push({ op: 'eq', col, val }); return builder; },
      is(col, val) { filters.push({ op: 'is', col, val }); return builder; },
      gt(col, val) { filters.push({ op: 'gt', col, val }); return builder; },
      in(col, vals) { filters.push({ op: 'in', col, vals: Array.isArray(vals) ? vals : [vals] }); return builder; },
      order(col, opts = {}) { orderCol = col; orderAsc = opts.ascending !== false; return builder; },
      limit(n) { limitCount = Number(n); return builder; },
      insert(payload) { action = 'insert'; writePayload = payload; return builder; },
      upsert(payload, opts = {}) { action = 'upsert'; writePayload = payload; conflictCols = opts.onConflict || ''; return builder; },
      update(payload) { action = 'update'; writePayload = payload; return builder; },
      delete() { action = 'delete'; return builder; },
      single() { isSingle = true; return exec(); },
      maybeSingle() { isMaybeSingle = true; return exec(); },
      then(resolve, reject) { return exec().then(resolve, reject); },
    };

    function matchesFilters(row) {
      return filters.every((f) => {
        if (f.op === 'eq') return row[f.col] === f.val;
        if (f.op === 'is') return f.val === null ? (row[f.col] === null || row[f.col] === undefined) : row[f.col] === f.val;
        if (f.op === 'gt') return Number(row[f.col]) > Number(f.val);
        if (f.op === 'in') return f.vals.includes(row[f.col]);
        return true;
      });
    }

    async function exec() {
      if (tables.delayOnTable && tables.delayOnTable === tableName) {
        await new Promise((resolve) => setTimeout(resolve, Number(tables.delayMs || 15)));
      }
      if (tables.throwOnTable && tables.throwOnTable === tableName) {
        return { data: null, error: { code: 'MOCK_TABLE_ERROR', message: `Mock failure on ${tableName}` } };
      }

      if (action === 'select') {
        let rows = getRows(tableName).filter(matchesFilters);
        if (orderCol) {
          rows.sort((a, b) => {
            if (a[orderCol] === b[orderCol]) return 0;
            const cmp = a[orderCol] > b[orderCol] ? 1 : -1;
            return orderAsc ? cmp : -cmp;
          });
        }
        if (limitCount !== null && Number.isFinite(limitCount)) {
          rows = rows.slice(0, limitCount);
        }
        if (isSingle) {
          if (rows.length === 0) return { data: null, error: { code: 'PGRST116', message: 'Not found' } };
          return { data: rows[0], error: null };
        }
        if (isMaybeSingle) {
          return { data: rows[0] || null, error: null };
        }
        return { data: rows, error: null };
      }

      if (action === 'insert' || action === 'upsert') {
        const list = Array.isArray(writePayload) ? writePayload : [writePayload];
        const saved = list.map((row) => upsertRow(tableName, row, conflictCols));
        return { data: isSingle ? saved[0] : saved, error: null };
      }

      if (action === 'update') {
        const store = tables[tableName];
        const updated = [];
        if (store instanceof Map) {
          for (const [k, row] of store.entries()) {
            if (matchesFilters(row)) {
              const next = { ...row, ...writePayload };
              store.set(k, next);
              updated.push({ ...next });
            }
          }
        } else if (Array.isArray(store)) {
          for (let i = 0; i < store.length; i += 1) {
            if (matchesFilters(store[i])) {
              store[i] = { ...store[i], ...writePayload };
              updated.push({ ...store[i] });
            }
          }
        }
        return { data: isSingle ? updated[0] : updated, error: null };
      }

      if (action === 'delete') {
        const store = tables[tableName];
        const deleted = [];
        if (store instanceof Map) {
          for (const [k, row] of store.entries()) {
            if (matchesFilters(row)) {
              deleted.push({ ...row });
              store.delete(k);
            }
          }
        }
        return { data: deleted, error: null };
      }

      return { data: null, error: null };
    }

    return builder;
  }

  return {
    _tables: tables,
    from(tableName) {
      return makeQuery(tableName);
    },
  };
}

test('1. Batch 1 12-asset parity, catalog/frame/bg/voucher registration & 0% PvP / 0% Hồn Nguyên guarantee', async () => {
  const batch1 = JSON.parse(fs.readFileSync(BATCH1_JSON_PATH, 'utf8'));
  const metrics = JSON.parse(fs.readFileSync(METRICS_JSON_PATH, 'utf8'));
  assert.equal(batch1.items.length, 12);

  for (const item of batch1.items) {
    if (item.emoji_key) {
      const resolvedEmoji = em(item.emoji_key);
      assert.ok(resolvedEmoji && resolvedEmoji.startsWith('<'), `Missing em() resolution for ${item.emoji_key}`);
    }
    const safeRel = resolveSafeAssetPath(item.target_rel_path);
    assert.ok(safeRel && fs.existsSync(path.join(WORKTREE_ROOT, safeRel)), `Missing fallback asset on disk for ${item.target_rel_path} -> ${safeRel}`);
  }

  // Cosmetic & consumable registrations
  assert.ok(AVATAR_FRAMES.some((f) => f.frame_id === 'frame_hoa_dang_linh_thu'));
  assert.ok(AVATAR_FRAME_BY_ID.frame_hoa_dang_linh_thu);
  assert.ok(metrics.frame_hoa_dang_linh_thu, 'frame_hoa_dang_linh_thu missing in v18BondFrameMetrics.json');

  assert.ok(BACKGROUND_CATALOG.some((b) => b.bg_id === 'bg_linh_thu_uoc_nguyen'));
  assert.ok(BACKGROUND_BY_ID.bg_linh_thu_uoc_nguyen);

  assert.ok(ALL_CONSUMABLE_BY_ID.wish_silk_ribbon);
  assert.equal(ALL_CONSUMABLE_BY_ID.wish_silk_ribbon.price, 0);
  assert.equal(USABLE_ITEM_IDS.has('wish_silk_ribbon'), true);

  // /info resolves all 3 user-facing items cleanly + uocnguyen_shop paid cosmetic recognition
  const [infoRibbon, infoBg, infoFrame] = await Promise.all([
    lookupInfo('wish_silk_ribbon'),
    lookupInfo('bg_linh_thu_uoc_nguyen'),
    lookupInfo('frame_hoa_dang_linh_thu'),
  ]);
  assert.equal(infoRibbon.success, true);
  assert.equal(infoBg.success, true);
  assert.equal(infoFrame.success, true);
  assert.match(infoBg.description, /\+7% EXP & \+7% Linh Thạch/);
  assert.doesNotMatch(infoBg.description, /\+0%/);
  assert.match(infoFrame.description, /\+12% EXP Chat\/Voice & \+12% LT/);
  assert.equal(isPaidCosmeticItem(BACKGROUND_BY_ID.bg_linh_thu_uoc_nguyen), true);
  assert.equal(isPaidCosmeticItem(AVATAR_FRAME_BY_ID.frame_hoa_dang_linh_thu), true);
  assertCleanEmbedFormat(infoRibbon.description, 'info wish_silk_ribbon');
  assertCleanEmbedFormat(infoBg.description, 'info bg_linh_thu_uoc_nguyen');
  assertCleanEmbedFormat(infoFrame.description, 'info frame_hoa_dang_linh_thu');

  // /frames background tab renders Epic +7% EXP & LT badge for bg_linh_thu_uoc_nguyen (not Mặc định)
  const framesUid = '101010101010101010';
  const framesDb = createWishMockSupabase({
    users: [{ user_id: framesUid, username: 'FrameTester', avatar_frame: 'default', background_url: 'default_background.png' }],
    user_inventory: [{ user_id: framesUid, item_id: 'bg_linh_thu_uoc_nguyen', item_category: 'background', quantity: 1 }],
  });
  __setSupabaseMockForInventory(framesDb);
  try {
    const framesBgRes = await getFramesOverview(framesUid, { tab: 'backgrounds' });
    assert.equal(framesBgRes.success, true);
    assert.match(framesBgRes.description, /bg_linh_thu_uoc_nguyen/);
    assert.match(framesBgRes.description, /\+7% EXP & LT/);
    assert.doesNotMatch(framesBgRes.description, /Linh Thụ Hoa Đăng Dạ Cảnh[^\n]*Mặc định/);
  } finally {
    __setSupabaseMockForInventory();
  }

  // Strict 0% PvP & 0% Hồn Nguyên drop verification across all tiers & bloom pool
  const forbidden = new Set(WISH_FORBIDDEN_DROP_IDS);
  assert.ok(forbidden.has('linh_nguyen_hon_nguyen'));
  assert.ok(forbidden.has('hon_nguyen_dao_tinh'));
  for (const tier of WISH_OFFERING_TIERS) {
    for (const d of tier.drops) {
      assert.equal(forbidden.has(d.item_id), false, `Forbidden item ${d.item_id} in tier ${tier.tier_id}`);
      assert.ok(ALL_CONSUMABLE_BY_ID[d.item_id], `Unknown drop item ${d.item_id} in tier ${tier.tier_id}`);
    }
  }
  for (const d of WISH_BLOOM_LOOT_POOL) {
    assert.equal(forbidden.has(d.item_id), false, `Forbidden item ${d.item_id} in WISH_BLOOM_LOOT_POOL`);
    assert.ok(ALL_CONSUMABLE_BY_ID[d.item_id], `Unknown drop item ${d.item_id} in bloom pool`);
  }
  assert.equal(WISH_TITLES.length, 3);
  assert.deepEqual(WISH_TITLES.map((t) => t.cost_points), [25, 60, 120]);
  assert.equal(WISH_BLESSING_SHOP_ITEMS.filter((x) => x.weekly_limit === 1).length, 5);
});

test('2. Offering caps (5/3/1 = 46.000 LT/day), free wish_silk_ribbon voucher + /use, Bond +6 & Buff 12h cap', async () => {
  const uid = '111222333444555666';
  const evolvedUid = '111222333444555777';
  const now = new Date('2026-12-13T05:00:00.000Z'); // 12:00 UTC+7
  const db = createWishMockSupabase({
    users: [
      { user_id: uid, username: 'LinhCo', linh_thach: 100000, level: 40, exp: 500, farm_essence: 10 },
      { user_id: evolvedUid, username: 'TienHoaTester', linh_thach: 20000, level: 50, exp: 500, farm_essence: 10 },
    ],
    user_pets: [
      { pet_id: 1, user_id: uid, pet_type: 'cuu_vi_hong_ho', pet_name: 'Hồng Hồ', is_active: true, is_evolved: false, affection_points: 0, affection_tier: 1 },
      { pet_id: 2, user_id: evolvedUid, pet_type: 'hoa_thach_nham_nham', pet_name: 'Nham Nham Chân Thần', is_active: true, is_evolved: true, affection_points: 196, affection_tier: 1 },
    ],
    user_inventory: [{ user_id: uid, item_id: 'wish_silk_ribbon', category: 'consumable', quantity: 2 }],
    user_dong_phu_profiles: [{ user_id: uid, troc_khi_pct: 50, troc_khi_updated_at: now.toISOString(), session_mode: 'idle' }],
  });

  __setSupabaseMockForWishTree(db);
  __setSupabaseMockForUse(db);
  __setSupabaseMockForDongPhu(db);

  try {
    // 1) Free voucher via /use (0 LT spent & 0 daily_lt_spent_today!)
    const useVoucherRes = await useConsumableItem(uid, { itemId: 'wish_silk_ribbon', quantity: 1 }, { now, supabase: db });
    assert.equal(useVoucherRes.success, true);
    assert.equal(useVoucherRes.used_voucher, true);
    assert.equal(useVoucherRes.paid_lt, 0);
    assert.equal(useVoucherRes.bond_granted, 6);
    assert.equal(db._tables.users.get(uid).linh_thach, 100000);
    assert.equal(db._tables.user_inventory.get(`${uid}:wish_silk_ribbon`).quantity, 1);
    assert.equal(db._tables.user_pets.get('1').affection_points, 6);
    assert.equal(db._tables.user_pets.get('1').affection_tier, 1);

    const hubAfterVoucher = await getWishHub(uid, { now });
    assert.equal(hubAfterVoucher.success, true);
    assert.equal(hubAfterVoucher.profile.silk_used, 1);
    assert.equal(hubAfterVoucher.profile.silk_vouchers_used, 1);
    assert.equal(hubAfterVoucher.profile.daily_lt_spent_today, 0);
    assert.match(hubAfterVoucher.description, /0\/46\.000/);

    // 2) Auto voucher via makeWishOffering (2nd free voucher -> 0 remaining, still 0 LT spent)
    const offerVoucherRes = await makeWishOffering(uid, 'silk_ribbon', { now, rng: () => 0.1 });
    assert.equal(offerVoucherRes.success, true);
    assert.equal(offerVoucherRes.used_voucher, true);
    assert.equal(offerVoucherRes.paid_lt, 0);
    assert.equal(db._tables.user_pets.get('1').affection_points, 12);
    assert.equal(db._tables.user_pets.get('1').affection_tier, 1);

    const hubAfterTwoVouchers = await getWishHub(uid, { now });
    assert.equal(hubAfterTwoVouchers.profile.silk_vouchers_used, 2);
    assert.equal(hubAfterTwoVouchers.profile.daily_lt_spent_today, 0);

    // 2b) Evolved common pet uses supreme scale (max 12.000 instead of 120; 196 + 6 = 202 -> tier 2!)
    const evolvedBondRes = await makeWishOffering(evolvedUid, 'silk_ribbon', { now, rng: () => 0.15 });
    assert.equal(evolvedBondRes.success, true);
    assert.equal(evolvedBondRes.bond_granted, 6);
    assert.equal(db._tables.user_pets.get('2').affection_points, 202);
    assert.equal(db._tables.user_pets.get('2').affection_tier, 2);

    // 3) Remaining 3 silk_ribbon offerings spend 2.000 LT each (total 5/5)
    for (let i = 0; i < 3; i += 1) {
      const r = await makeWishOffering(uid, 'silk_ribbon', { now, rng: () => 0.25 });
      assert.equal(r.success, true);
      assert.equal(r.used_voucher, false);
      assert.equal(r.paid_lt, 2000);
    }
    const overSilk = await makeWishOffering(uid, 'silk_ribbon', { now });
    assert.equal(overSilk.success, false);
    assert.equal(overSilk.error, 'DAILY_TIER_LIMIT_REACHED');

    // 4) 3x sky_lantern (6.000 LT each = 18.000 LT) stacking 'exp' buff 3h+3h+3h = 9h
    for (let i = 0; i < 3; i += 1) {
      const r = await makeWishOffering(uid, 'sky_lantern', { now, buffType: 'exp', rng: () => 0.3 });
      assert.equal(r.success, true);
      assert.equal(r.paid_lt, 6000);
      assert.deepEqual(r.buff_applied, ['exp']);
      assertCleanEmbedFormat(r.description, `sky_lantern_${i}`);
    }
    const overSky = await makeWishOffering(uid, 'sky_lantern', { now, buffType: 'exp' });
    assert.equal(overSky.success, false);
    assert.equal(overSky.error, 'DAILY_TIER_LIMIT_REACHED');

    // 5) 1x celestial_lantern (18.000 LT) with buffType='all':
    //    - 'exp' clamps strictly at 12h cap (9h + 6h -> 12h!)
    //    - 'dongphu' immediately vents -18% Trọc Khí (50 -> 32)
    //    - drops 3x items, +10 Phúc Duyên, +10 Tree points, records Donor Board
    const celRes = await makeWishOffering(uid, 'celestial_lantern', { now, buffType: 'all', rng: () => 0.4 });
    assert.equal(celRes.success, true);
    assert.equal(celRes.paid_lt, 18000);
    assert.equal(celRes.drops.reduce((s, d) => s + d.rolled_qty, 0) >= 3, true);
    assert.deepEqual(celRes.buff_applied, ['exp', 'explorer', 'fishing', 'dongphu']);
    assert.equal(celRes.dong_phu_vented_pct, 18);
    assert.equal(db._tables.user_dong_phu_profiles.get(uid).troc_khi_pct, 32);

    const overCel = await makeWishOffering(uid, 'celestial_lantern', { now });
    assert.equal(overCel.success, false);
    assert.equal(overCel.error, 'DAILY_TIER_LIMIT_REACHED');

    // Verify 12h cap strictly honored for exp buff
    const profRow = db._tables.user_wish_profiles.get(uid);
    const expRemMs = Date.parse(profRow.buff_exp_until) - now.getTime();
    assert.equal(expRemMs, WISH_CONSTANTS.MAX_LIFESTYLE_BUFF_MS);

    // Total LT spent when 2 vouchers used: 2.000*3 + 6.000*3 + 18.000 = 42.000 (<= 46.000 cap);
    // and full paid 5/3/1 max = 5*2000 + 3*6000 + 1*18000 = 46.000 LT
    assert.equal(db._tables.users.get(uid).linh_thach, 100000 - 6000 - 18000 - 18000);
    assert.equal(profRow.blessing_points, 5 * 1 + 3 * 3 + 10);
    assert.equal(profRow.tree_points_today, 5 * 1 + 3 * 3 + 10);
    const hubAfterAll = await getWishHub(uid, { now });
    assert.equal(hubAfterAll.profile.daily_lt_spent_today, 42000);

    // Instant vent clamps cleanly >= 0 on small Trọc Khí
    db._tables.user_dong_phu_profiles.get(uid).troc_khi_pct = 10;
    const clampVent = await ventTrocKhiInstantForWish(uid, { ventPct: 18, now, supabase: db });
    assert.equal(clampVent.success, true);
    assert.equal(clampVent.troc_khi_pct, 0);
  } finally {
    __resetWishTreeTestStore();
    __setSupabaseMockForUse();
    __setSupabaseMockForDongPhu();
  }
});

test('3. Server Wish Tree 50/50 -> 2h Mưa Hoa Tiên Giới, contributor-only [Hái Lộc Linh Thụ] & Donor Board', async () => {
  const uidA = '222333444555666777';
  const uidB = '333444555666777888';
  const nonContrib = '444555666777888999';
  const now = new Date('2026-12-13T06:00:00.000Z');
  const todayKey = '2026-12-13';

  const db = createWishMockSupabase({
    users: [
      { user_id: uidA, username: 'FuyumiA', linh_thach: 50000, level: 50, farm_essence: 5 },
      { user_id: uidB, username: 'SuMiB', linh_thach: 50000, level: 40, farm_essence: 5 },
      { user_id: nonContrib, username: 'NguoiLa', linh_thach: 50000, level: 40, farm_essence: 5 },
    ],
    server_wish_tree_daily: [
      { day_key: todayKey, total_points: 40, bloom_started_at: null, bloom_expires_at: null, top_donors: [] },
    ],
  });
  __setSupabaseMockForWishTree(db);

  try {
    // Below 50/50 -> cannot claim
    await makeWishOffering(uidA, 'silk_ribbon', { now }); // +1 -> 41 pts
    const preBloomClaim = await claimWishTreeBloom(uidA, { now });
    assert.equal(preBloomClaim.success, false);
    assert.equal(preBloomClaim.error, 'TREE_NOT_BLOOMED');

    // uidB drops Celestial Lantern (+10 -> 51 pts >= 50) -> activates 2h Mưa Hoa Tiên Giới!
    const triggerRes = await makeWishOffering(uidB, 'celestial_lantern', { now, buffType: 'exp' });
    assert.equal(triggerRes.success, true);
    assert.equal(triggerRes.triggered_server_bloom, true);
    assert.equal(triggerRes.server_tree.total_points, 51);
    assert.equal(triggerRes.server_tree.is_full_bloom, true);
    assert.equal(triggerRes.server_tree.rain_active, true);
    assert.equal(
      Date.parse(triggerRes.server_tree.bloom_expires_at) - now.getTime(),
      WISH_CONSTANTS.SERVER_BLOOM_DURATION_MS,
    );

    // Non-contributor blocked
    const nonContribRes = await claimWishTreeBloom(nonContrib, { now });
    assert.equal(nonContribRes.success, false);
    assert.equal(nonContribRes.error, 'NOT_CONTRIBUTOR_TODAY');

    // Contributor uidA claims once cleanly, 2nd claim blocked
    const claimA = await claimWishTreeBloom(uidA, { now, rng: () => 0.2 });
    assert.equal(claimA.success, true);
    assert.equal(claimA.rewards.linh_thach, 600);
    assert.equal(claimA.rewards.blessing_points, 2);
    assert.equal(claimA.rewards.farm_essence, 4);
    assert.ok(claimA.rewards.item?.item_id);
    assert.equal(WISH_FORBIDDEN_DROP_IDS.includes(claimA.rewards.item.item_id), false);
    assertCleanEmbedFormat(claimA.description, 'claimWishTreeBloom');

    const claimA2 = await claimWishTreeBloom(uidA, { now });
    assert.equal(claimA2.success, false);
    assert.equal(claimA2.error, 'BLOOM_ALREADY_CLAIMED');

    // Donor Board shows uidB
    const donorsRes = await getWishDonors({ now });
    assert.equal(donorsRes.success, true);
    assert.equal(donorsRes.donors.length, 1);
    assert.equal(donorsRes.donors[0].user_id, uidB);
    assert.equal(donorsRes.donors[0].celestial_count, 1);
    assertCleanEmbedFormat(donorsRes.description, 'getWishDonors');

    // Concurrent server_wish_tree_daily RMW race protection (withGlobalUserLock('__server_wish_tree__'))
    const raceDayKey = '2026-12-14';
    const raceNow = new Date('2026-12-14T06:00:00.000Z');
    db._tables.server_wish_tree_daily.set(raceDayKey, {
      day_key: raceDayKey,
      total_points: 40,
      bloom_started_at: null,
      bloom_expires_at: null,
      top_donors: [],
    });
    db._tables.delayOnTable = 'server_wish_tree_daily';
    db._tables.delayMs = 20;
    const [raceResA, raceResB] = await Promise.all([
      makeWishOffering(uidA, 'celestial_lantern', { now: raceNow, buffType: 'exp' }),
      makeWishOffering(uidB, 'celestial_lantern', { now: raceNow, buffType: 'exp' }),
    ]);
    db._tables.delayOnTable = null;
    assert.equal(raceResA.success, true);
    assert.equal(raceResB.success, true);
    assert.equal(db._tables.server_wish_tree_daily.get(raceDayKey).total_points, 60);
    assert.equal(db._tables.server_wish_tree_daily.get(raceDayKey).top_donors.length, 2);
    const bloomTriggerCount = [raceResA, raceResB].filter((r) => r.triggered_server_bloom).length;
    assert.equal(bloomTriggerCount, 1);
  } finally {
    __resetWishTreeTestStore();
  }
});

test('4. Cross-service Lifestyle Buff math (+22% EXP, -12% explorer, +12% fishing, -12%/-15% DongPhu, /profile)', async () => {
  const uid = '555666777888999000';
  const now = new Date('2026-12-13T07:00:00.000Z');
  const futureIso = new Date(now.getTime() + 2 * 3600_000).toISOString();

  const db = createWishMockSupabase({
    users: [{
      user_id: uid,
      username: 'TuSiTester',
      linh_thach: 50000,
      level: 10,
      exp: 100,
      streak: 0,
      avatar_frame: 'default',
      background_url: 'default_background.png',
    }],
    user_wish_profiles: [{
      user_id: uid,
      blessing_points: 80,
      lifetime_points: 80,
      owned_titles: ['wish_title_hoa_dang'],
      equipped_title: 'wish_title_hoa_dang',
      daily_date: '2026-12-13',
      silk_used: 0,
      sky_used: 1,
      celestial_used: 0,
      tree_points_today: 3,
      buff_exp_until: futureIso,
      buff_explorer_until: futureIso,
      buff_fishing_until: futureIso,
      buff_dongphu_until: futureIso,
    }],
    server_wish_tree_daily: [{
      day_key: '2026-12-13',
      total_points: 50,
      bloom_started_at: now.toISOString(),
      bloom_expires_at: futureIso,
      top_donors: [],
    }],
    user_pets: [{
      pet_id: 10,
      user_id: uid,
      pet_type: 'hoa_thach_nham_nham',
      pet_name: 'Nham Nham',
      is_active: true,
      is_evolved: false,
      level: 40,
      star: 1,
      status: 'ready',
      affection_points: 0,
      affection_tier: 1,
      atk: 500,
      def: 500,
      spd: 500,
      hp: 3000,
    }],
    user_dong_phu_profiles: [{
      user_id: uid,
      active_chamber_id: 'dp_3_linh_ho',
      session_mode: 'cultivating',
      troc_khi_pct: 20,
      troc_khi_updated_at: now.toISOString(),
    }],
    user_dong_phu_rentals: [{
      user_id: uid,
      chamber_id: 'dp_3_linh_ho',
      expires_at: futureIso,
    }],
  });

  __setSupabaseMockForWishTree(db);
  __setSupabaseMockForDongPhu(db);
  __setSupabaseMockForProfile(db);
  __setSupabaseMockForExplorer(db);

  try {
    // Active multipliers check
    const mults = await getActiveWishMultipliers(uid, { now, supabase: db });
    assert.equal(mults.expPct, 10);
    assert.equal(mults.serverRainExpPct, 12);
    assert.equal(mults.totalExpPct, 22);
    assert.equal(mults.explorerTimeReducePct, 12);
    assert.equal(mults.fishingRareBonusPct, 12);
    assert.equal(mults.dongPhuTrocKhiReducePct, 12);
    assert.equal(mults.serverRainTrocKhiReducePct, 15);
    assert.ok(Math.abs(mults.dongPhuTrocKhiMult - 0.748) < 1e-6);

    // 4a. expService computeExpMultiplier & getUserExpBoostSummary (/buff)
    const expMult = await computeExpMultiplier(uid, new Set(), db._tables.users.get(uid), now);
    // Level 10 gives +5% (`1.05`) + 22% Wish/Rain = 1.27
    assert.ok(expMult >= 1.27, `Expected expMult >= 1.27 (got ${expMult})`);
    const buffSummary = await getUserExpBoostSummary(uid, {
      user: db._tables.users.get(uid),
      equippedRoles: [],
      now,
    });
    assert.equal(buffSummary.success, true);
    assert.match(buffSummary.description, /Linh Thụ Ước Nguyện.*?\+22% EXP/);
    assertCleanEmbedFormat(buffSummary.description, 'expService getUserExpBoostSummary');

    // 4b. dongPhuService hub & rate math
    const dpHub = await getDongPhuHub(uid, { now, supabase: db });
    assert.equal(dpHub.success, true);
    assert.equal(dpHub.wish_dong_phu_reduce_pct, 12);
    assert.equal(dpHub.wish_server_rain_reduce_pct, 15);
    assert.ok(Math.abs(dpHub.wish_troc_khi_mult - 0.748) < 1e-6);
    assert.ok(Math.abs(dpHub.troc_khi_mult - 0.748) < 1e-6);
    assertCleanEmbedFormat(dpHub.description, 'dongPhuHub');

    // 4c. fishingService rare/mythic weight boost
    const samples = 4000;
    let baseRarePlus = 0;
    let boostedRarePlus = 0;
    for (let i = 0; i < samples; i += 1) {
      const r = (i + 0.37) / samples;
      const basePick = rollFishFromGroundAndSeason({
        groundId: 'ground_1',
        seasonId: 'season_xuan',
        rodMeta: { rare_bonus_pct: 0, weight_bonus_pct: 0 },
        baitMeta: { rare_bonus_pct: 0, pearl_bonus_pct: 0, weight_bonus_pct: 0 },
        goldenHour: false,
        wishRareBonusPct: 0,
        rng: () => r,
      });
      const wishPick = rollFishFromGroundAndSeason({
        groundId: 'ground_1',
        seasonId: 'season_xuan',
        rodMeta: { rare_bonus_pct: 0, weight_bonus_pct: 0 },
        baitMeta: { rare_bonus_pct: 0, pearl_bonus_pct: 0, weight_bonus_pct: 0 },
        goldenHour: false,
        wishRareBonusPct: 12,
        rng: () => r,
      });
      if (['rare', 'epic', 'mythic', 'sovereign'].includes(basePick.fish.rarity_key)) baseRarePlus += 1;
      if (['rare', 'epic', 'mythic', 'sovereign'].includes(wishPick.fish.rarity_key)) boostedRarePlus += 1;
    }
    assert.ok(boostedRarePlus > baseRarePlus, `Expected +12% fishing buff to increase rare/mythic count (${boostedRarePlus} vs ${baseRarePlus})`);

    // 4d. explorerService -12% trip duration (2h = 7200s -> 6336s)
    const expStartRes = await startExpedition(uid, 'map_01_linh_co_thao_nguyen', 2, null, { now });
    assert.equal(expStartRes.success, true);
    assert.equal(expStartRes.effective_seconds, Math.round(7200 * (1 - 0.12)));

    // 4e. profileService renders wish title & flush/single-level wish summary
    const profile = await getProfileData(uid);
    assert.equal(profile.custom_title, 'Thắp Sáng Hoa Đăng');
    assert.equal(profile.wish_title.title_id, 'wish_title_hoa_dang');
    assert.equal(profile.wish_buffs.totalExpPct, 22);
    assertCleanEmbedFormat(profile.wish_summary_text, 'profile wish_summary_text');
    const profLines = formatWishProfileLines(profile.wish_buffs);
    assert.ok(profLines[0].startsWith('• **Danh Hiệu Linh Thụ:**'));
    assert.ok(profLines.some((l) => l.startsWith('\u00A0\u00A0↳ ')));
  } finally {
    __resetWishTreeTestStore();
    __setSupabaseMockForDongPhu();
    __setSupabaseMockForProfile();
    __setSupabaseMockForExplorer();
  }
});

test('5. Quầy Đổi Phúc Duyên (3 titles + bg + frame + 5 weekly items), equipWishTitle & UTC+7 lazy resets', async () => {
  const uid = '666777888999000111';
  const sundayBeforeReset = new Date('2026-12-13T16:30:00.000Z'); // Sunday 23:30 UTC+7
  const mondayAfterReset = new Date('2026-12-13T17:05:00.000Z'); // Monday 00:05 UTC+7 (new day + new week!)

  const db = createWishMockSupabase({
    users: [{ user_id: uid, username: 'DaiGiaPhucDuyen', linh_thach: 10000, level: 50, custom_title: null }],
    user_wish_profiles: [{
      user_id: uid,
      blessing_points: 600,
      lifetime_points: 600,
      owned_titles: [],
      equipped_title: null,
      daily_date: '2026-12-13',
      silk_used: 5,
      silk_vouchers_used: 2,
      sky_used: 3,
      celestial_used: 1,
      tree_points_today: 24,
      bloom_claimed_date: '2026-12-13',
      weekly_shop_week: '2026-12-07',
      weekly_shop_counts: {},
    }],
  });

  __setSupabaseMockForWishTree(db);

  try {
    // Buy all 3 titles (25 + 60 + 120 = 205)
    for (const t of WISH_TITLES) {
      const r = await buyWishShopItem(uid, t.title_id, { now: sundayBeforeReset });
      assert.equal(r.success, true);
      assert.equal(r.cost_points, t.cost_points);
    }

    // Equip highest title & verify users.custom_title synced
    const eqRes = await equipWishTitle(uid, 'wish_title_linh_thu_chi_ton', { now: sundayBeforeReset });
    assert.equal(eqRes.success, true);
    assert.equal(eqRes.equipped_title, 'wish_title_linh_thu_chi_ton');
    assert.equal(db._tables.users.get(uid).custom_title, 'Linh Thụ Chí Tôn Hộ Mệnh');

    // Buy bg (90) & frame (140)
    const bgRes = await buyWishShopItem(uid, 'bg_linh_thu_uoc_nguyen', { now: sundayBeforeReset });
    assert.equal(bgRes.success, true);
    assert.equal(db._tables.user_inventory.get(`${uid}:bg_linh_thu_uoc_nguyen`).quantity, 1);
    const bgDup = await buyWishShopItem(uid, 'bg_linh_thu_uoc_nguyen', { now: sundayBeforeReset });
    assert.equal(bgDup.success, false);
    assert.equal(bgDup.error, 'ALREADY_OWNED');

    const frRes = await buyWishShopItem(uid, 'frame_hoa_dang_linh_thu', { now: sundayBeforeReset });
    assert.equal(frRes.success, true);
    assert.ok(db._tables.user_frames.get(`${uid}:frame_hoa_dang_linh_thu`));
    const frDup = await buyWishShopItem(uid, 'frame_hoa_dang_linh_thu', { now: sundayBeforeReset });
    assert.equal(frDup.success, false);
    assert.equal(frDup.error, 'ALREADY_OWNED');

    // Buy all 5 weekly-capped utility items (1/week each)
    const weeklyIds = [
      'team_tower_reset_card',
      'dungeon_reset_card',
      'tournament_reset_card',
      'abs_enchant_charm',
      'enchant_stone_absolute',
    ];
    for (const itemId of weeklyIds) {
      const buyOk = await buyWishShopItem(uid, itemId, { now: sundayBeforeReset });
      assert.equal(buyOk.success, true, `Failed weekly shop purchase for ${itemId}: ${buyOk.error}`);
      assert.equal(db._tables.user_inventory.get(`${uid}:${itemId}`).quantity, 1);

      const buySecond = await buyWishShopItem(uid, itemId, { now: sundayBeforeReset });
      assert.equal(buySecond.success, false);
      assert.equal(buySecond.error, 'WEEKLY_LIMIT_REACHED');
    }

    // Rollover across Sunday 23:30 UTC+7 -> Monday 00:05 UTC+7:
    // Both daily offering counters & weekly shop counters lazily reset, while blessing_points/owned_titles persist!
    const pointsBeforeRollover = db._tables.user_wish_profiles.get(uid).blessing_points;
    const hubAfterReset = await getWishHub(uid, { now: mondayAfterReset });
    assert.equal(hubAfterReset.success, true);
    assert.equal(hubAfterReset.profile.blessing_points, pointsBeforeRollover);
    assert.equal(hubAfterReset.profile.silk_remaining, 5);
    assert.equal(hubAfterReset.profile.silk_vouchers_used, 0);
    assert.equal(hubAfterReset.profile.daily_lt_spent_today, 0);
    assert.equal(hubAfterReset.profile.sky_remaining, 3);
    assert.equal(hubAfterReset.profile.celestial_remaining, 1);
    assert.equal(hubAfterReset.profile.owned_titles.length, 3);
    assert.equal(hubAfterReset.server_tree.total_points, 0);
    assertCleanEmbedFormat(hubAfterReset.description, 'getWishHub');

    // Can buy weekly utility item again in new Monday UTC+7 week!
    const nextWeekBuy = await buyWishShopItem(uid, 'team_tower_reset_card', { now: mondayAfterReset });
    assert.equal(nextWeekBuy.success, true);
    assert.equal(db._tables.user_inventory.get(`${uid}:team_tower_reset_card`).quantity, 2);
  } finally {
    __resetWishTreeTestStore();
  }
});

test('6. HTTP /api/uocnguyen/* routes use sendBotGhostCompatibleJson + sendBotGhostCatchError & migrate_v2_7_mega --dry-run', async () => {
  const uid = '777888999000111222';
  const db = createWishMockSupabase({
    users: [{ user_id: uid, username: 'HttpTester', linh_thach: 30000, level: 40 }],
  });
  __setSupabaseMockForWishTree(db);
  __resetUpdateGateTestStore({
    [uid]: { last_seen_update_version: LATEST_VERSION },
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    const apiKeyHeaders = process.env.BACKEND_API_KEY ? { 'x-api-key': process.env.BACKEND_API_KEY } : {};

    const hubResp = await fetch(`${base}/api/uocnguyen/hub/${uid}`);
    assert.equal(hubResp.status, 200);
    const hubJson = await hubResp.json();
    assert.equal(hubJson.success, true);
    assert.equal(hubJson.update_required, 'false');
    assert.ok(Array.isArray(hubJson.embeds) && hubJson.embeds.length === 1);
    assert.ok(Array.isArray(hubJson.components) && hubJson.components.length >= 2);
    assertCleanEmbedFormat(hubJson.description, 'HTTP /api/uocnguyen/hub');

    const offerResp = await fetch(`${base}/api/uocnguyen/offer`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...apiKeyHeaders },
      body: JSON.stringify({ userId: uid, tier: 'celestial_lantern', buffType: 'exp' }),
    });
    assert.equal(offerResp.status, 200);
    const offerJson = await offerResp.json();
    assert.equal(offerJson.success, true);
    assert.equal(offerJson.blessing_points_added, 10);

    const donorsResp = await fetch(`${base}/api/uocnguyen/donors`);
    assert.equal(donorsResp.status, 200);
    const donorsJson = await donorsResp.json();
    assert.equal(donorsJson.success, true);
    assert.equal(donorsJson.donors.length, 1);

    // Trigger DB throw -> verify sendBotGhostCatchError wraps safely with 500 & BotGhost fields
    db._tables.throwOnTable = 'user_wish_profiles';
    const errResp = await fetch(`${base}/api/uocnguyen/claim-bloom`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...apiKeyHeaders },
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(errResp.status, 500);
    const errJson = await errResp.json();
    assert.equal(errJson.success, false);
    assert.equal(errJson.error, 'UOC_NGUYEN_CLAIM_BLOOM_FAILED');
    assert.ok(typeof errJson.title === 'string' && errJson.title.length > 0);
    assert.ok(typeof errJson.message === 'string' && errJson.message.length > 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    __resetWishTreeTestStore();
    __resetUpdateGateTestStore(null);
  }

  // Verify migrate_v2_7_mega --dry-run DDL + sync trigger parity
  const dryRes = await runV27Migration(['--target', 'tuf', '--dry-run']);
  assert.equal(dryRes.mode, 'dry-run');
  assert.equal(dryRes.applied, false);
  const fullSql = buildV27MegaMigrationStatements('tuf').join('\n');
  assert.match(fullSql, /CREATE TABLE IF NOT EXISTS public\.user_wish_profiles/i);
  assert.match(fullSql, /silk_vouchers_used\s+INTEGER\s+NOT\s+NULL\s+DEFAULT\s+0/i);
  assert.match(fullSql, /CREATE TABLE IF NOT EXISTS public\.server_wish_tree_daily/i);
  assert.match(fullSql, /CREATE TABLE IF NOT EXISTS public\.anti_clone_flags/i);
  assert.match(fullSql, /ALTER TABLE IF EXISTS public\.user_quests/i);
  assert.match(fullSql, /tower_resets_used_today/i);
  assert.match(fullSql, /tower_resets_date/i);
  assert.match(fullSql, /public\.server_runtime_config/i);
  assert.match(fullSql, /config_json/i);
  assert.match(fullSql, /'2000'::jsonb/i);
  assert.match(fullSql, /'0\.15'::jsonb/i);
  assert.match(fullSql, /GRANT ALL ON TABLE public\.user_wish_profiles, public\.server_wish_tree_daily, public\.anti_clone_flags/i);
  assert.match(fullSql, /trg_sumi_sync_capture/i);

  assert.deepEqual(V27_MEGA_SYNC_TABLES, ['user_wish_profiles', 'server_wish_tree_daily', 'anti_clone_flags']);
  assert.deepEqual(V27_WISH_USER_CHILD_TABLES, ['user_wish_profiles']);
});
