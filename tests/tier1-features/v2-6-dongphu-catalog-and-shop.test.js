/**
 * tests/tier1-features/v2-6-dongphu-catalog-and-shop.test.js
 * Ver 2.6 Task 1 TDD Suite:
 * - v26DongPhuCatalog (constants, 8 chambers, 4h Linh Triều rotation, 6 potions, 16 Ấu Linh, 18 Vân Du, Wave config, 36 placeholder fallbacks)
 * - emojiHelper & resolveSafeAssetPath fallback safety (0 raw Unicode, 0 missing disk assets)
 * - Shop Tab 8 ('potions', 9 items) + consumables split (17 items) + 26-item backward-compatible maps
 * - 3-Node DDL Migration Script (--dry-run) & dbSyncService user-delete cascade parity
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DONG_PHU_CONSTANTS,
  TROC_KHI_CAPACITY_MINUTES_BY_TIER,
  DONG_PHU_CHAMBERS,
  DONG_PHU_BY_ID,
  DONG_PHU_POTIONS,
  DONG_PHU_POTION_BY_ID,
  getActiveLinhTrieuChamber,
  AU_LINH_CODEX_SPECIES,
  AU_LINH_BY_ID,
  VAN_DU_ENCOUNTERS,
  doesPetMatchVanDuBloodline,
  THU_TRIEU_WAVE_CONFIG,
  V26_PLACEHOLDER_EMOJI_FALLBACKS,
} from '../../src/data/v26DongPhuCatalog.js';
import {
  SHOP_POTIONS,
  SHOP_POTION_BY_ID,
  SHOP_CONSUMABLES,
  SHOP_CONSUMABLE_BY_ID,
  ALL_CONSUMABLES,
  ALL_CONSUMABLE_BY_ID,
  ROLE_BUFF_CONFIG,
  resolveSafeAssetPath,
  publicAssetUrl,
} from '../../src/data/catalog.js';
import { SPECIES_TAGS_11 } from '../../src/data/v20ShopCatalog.js';
import { em, itemEmoji, reloadEmojiMap } from '../../src/config/emojiHelper.js';
import {
  SHOP_CATEGORIES,
  __setSupabaseMockForShop,
  resolveShopEntry,
  getShopCatalog,
  previewShopItem,
  buyShopItem,
} from '../../src/services/shopService.js';
import { deduplicateSyncChanges } from '../../src/services/dbSyncService.js';
import { parseSchemaMetaFromSql } from '../../scripts/migrate_v2_2_sync_triggers.mjs';
import {
  buildV26DongPhuMigrationStatements,
  runMigration,
} from '../../scripts/migrate_v2_6_dongphu_thutrieu.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKTREE_ROOT = path.resolve(__dirname, '../..');

const CUSTOM_EMOJI_TAG_RE = /^<a?:[a-zA-Z0-9_]+:\d+>$/;

function assertZeroRawUnicodeEmoji(text, label) {
  const s = String(text || '');
  assert.ok(!/\bundefined\b/i.test(s), `${label}: contains 'undefined'`);
  assert.ok(!/\bNaN\b/.test(s), `${label}: contains 'NaN'`);
  const stripped = s.replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '');
  const match = stripped.match(/\p{Extended_Pictographic}/u);
  assert.equal(Boolean(match), false, `${label}: contains raw Unicode emoji '${match?.[0] || ''}'`);
}

function createMockShopSupabase(initial = {}) {
  const state = {
    users: new Map((initial.users || []).map((u) => [String(u.user_id), { ...u }])),
    user_roles: [...(initial.user_roles || [])],
    user_inventory: new Map(
      (initial.user_inventory || []).map((r) => [`${r.user_id}:${r.item_id}`, { ...r }]),
    ),
    daily_shop_rotations: new Map(),
    daily_shop_purchases: new Map(),
    shop_selections: new Map(),
    shop_message_selections: new Map(),
    shop_weekly_claims: new Map(),
    user_quests: new Map(),
  };

  function makeBuilder(table) {
    const filters = [];
    let action = 'select';
    let payload = null;
    let conflictCols = '';
    let gtCol = null;
    let gtVal = null;

    const matchFilters = (row) => {
      if (!row) return false;
      for (const [col, val] of filters) {
        if (String(row[col] ?? '') !== String(val ?? '')) return false;
      }
      if (gtCol !== null && !(Number(row[gtCol] || 0) > Number(gtVal))) return false;
      return true;
    };

    const listRows = () => {
      if (table === 'users') return [...state.users.values()];
      if (table === 'user_roles') return state.user_roles;
      if (table === 'user_inventory') return [...state.user_inventory.values()];
      if (table === 'daily_shop_rotations') return [...state.daily_shop_rotations.values()];
      if (table === 'daily_shop_purchases') return [...state.daily_shop_purchases.values()];
      if (table === 'shop_selections') return [...state.shop_selections.values()];
      if (table === 'shop_message_selections') return [...state.shop_message_selections.values()];
      if (table === 'shop_weekly_claims') return [...state.shop_weekly_claims.values()];
      if (table === 'user_quests') return [...state.user_quests.values()];
      return [];
    };

    const exec = async (singleMode = null) => {
      if (action === 'upsert') {
        const rows = Array.isArray(payload) ? payload : [payload];
        for (const r of rows) {
          if (table === 'users') {
            const prev = state.users.get(String(r.user_id)) || {};
            state.users.set(String(r.user_id), { ...prev, ...r });
          } else if (table === 'user_inventory') {
            const k = `${r.user_id}:${r.item_id}`;
            const prev = state.user_inventory.get(k) || {};
            state.user_inventory.set(k, { ...prev, ...r });
          } else if (table === 'daily_shop_rotations') {
            state.daily_shop_rotations.set(String(r.date_key), { ...r });
          } else if (table === 'daily_shop_purchases') {
            const k = `${r.date_key}:${r.user_id}:${r.slot_index}`;
            const prev = state.daily_shop_purchases.get(k) || {};
            state.daily_shop_purchases.set(k, { ...prev, ...r });
          } else if (table === 'shop_selections') {
            state.shop_selections.set(String(r.user_id), { ...r });
          } else if (table === 'shop_message_selections') {
            state.shop_message_selections.set(`${r.user_id}:${r.message_id}`, { ...r });
          } else if (table === 'shop_weekly_claims') {
            const k = `${r.user_id}:${r.item_id}:${r.week_key}`;
            state.shop_weekly_claims.set(k, { ...r });
          } else if (table === 'user_quests') {
            const prev = state.user_quests.get(String(r.user_id)) || {};
            state.user_quests.set(String(r.user_id), { ...prev, ...r });
          }
        }
        return { data: rows, error: null };
      }

      if (action === 'update') {
        const matched = listRows().filter(matchFilters);
        for (const row of matched) {
          Object.assign(row, payload);
        }
        return { data: singleMode ? (matched[0] || null) : matched, error: null };
      }

      const matched = listRows().filter(matchFilters);
      if (singleMode === 'maybeSingle' || singleMode === 'single') {
        return { data: matched[0] || null, error: null };
      }
      return { data: matched, error: null };
    };

    const builder = {
      select() { return builder; },
      eq(col, val) { filters.push([col, val]); return builder; },
      in(col, vals) {
        const set = new Set((vals || []).map((v) => String(v)));
        const origExec = exec;
        builder._inFilter = [col, set];
        return builder;
      },
      gt(col, val) { gtCol = col; gtVal = val; return builder; },
      order() { return builder; },
      limit() { return builder; },
      upsert(data, opts = {}) { action = 'upsert'; payload = data; conflictCols = opts.onConflict || ''; return builder; },
      insert(data) { action = 'upsert'; payload = data; return builder; },
      update(data) { action = 'update'; payload = data; return builder; },
      maybeSingle() { return exec('maybeSingle'); },
      single() { return exec('single'); },
      then(onFulfilled, onRejected) { return exec(null).then(onFulfilled, onRejected); },
    };
    return builder;
  }

  return {
    state,
    from(table) {
      return makeBuilder(table);
    },
    async rpc(fnName, params = {}) {
      if (fnName === 'rpc_adjust_user_lt' || fnName === 'rpc_adjust_user_linh_thach') {
        const uid = String(params.p_user_id || '');
        const delta = Number(params.p_delta || 0);
        const u = state.users.get(uid);
        if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
        const cur = Number(u.linh_thach || 0);
        if (delta < 0 && cur + delta < 0) {
          return { data: [{ ok: false, new_balance: cur, error: 'INSUFFICIENT_LT' }], error: null };
        }
        u.linh_thach = cur + delta;
        return { data: [{ ok: true, new_balance: u.linh_thach, error: null }], error: null };
      }
      if (fnName === 'rpc_adjust_inventory_qty') {
        const uid = String(params.p_user_id || '');
        const itemId = String(params.p_item_id || '');
        const itemCat = String(params.p_item_category || 'consumable');
        const delta = Number(params.p_delta || 0);
        const maxStack = params.p_max_stack !== null && params.p_max_stack !== undefined ? Number(params.p_max_stack) : null;
        const k = `${uid}:${itemId}`;
        const prev = state.user_inventory.get(k) || { user_id: uid, item_id: itemId, item_category: itemCat, quantity: 0 };
        const cur = Number(prev.quantity || 0);
        const next = cur + delta;
        if (next < 0) return { data: [{ ok: false, new_qty: cur, error: 'INSUFFICIENT_QTY' }], error: null };
        if (maxStack !== null && delta > 0 && next > maxStack) {
          return { data: [{ ok: false, new_qty: cur, error: 'STACK_CAP_EXCEEDED' }], error: null };
        }
        prev.quantity = next;
        state.user_inventory.set(k, prev);
        return { data: [{ ok: true, new_qty: next, error: null }], error: null };
      }
      return { data: null, error: { message: `Unsupported mock RPC: ${fnName}` } };
    },
  };
}

test('1. DONG_PHU_CONSTANTS & TROC_KHI_CAPACITY_MINUTES_BY_TIER are frozen and match exact Ver 2.6 spec values', () => {
  assert.equal(Object.isFrozen(DONG_PHU_CONSTANTS), true);
  assert.equal(Object.isFrozen(TROC_KHI_CAPACITY_MINUTES_BY_TIER), true);

  assert.equal(DONG_PHU_CONSTANTS.RENT_PRICE_LT, 18000);
  assert.equal(DONG_PHU_CONSTANTS.RENT_DAYS, 7);
  assert.equal(DONG_PHU_CONSTANTS.MAX_RENT_ACCUMULATED_DAYS, 28);
  assert.equal(DONG_PHU_CONSTANTS.SWITCH_FEE_LT, 3000);
  assert.equal(DONG_PHU_CONSTANTS.PHASE_SPLIT_MINUTES, 480);
  assert.equal(DONG_PHU_CONSTANTS.GRACE_RECONNECT_MINUTES, 15);
  assert.equal(DONG_PHU_CONSTANTS.SPECIALTY_DROP_MINUTES, 120);
  assert.equal(DONG_PHU_CONSTANTS.LINH_TRIEU_DROP_MINUTES, 80);
  assert.equal(DONG_PHU_CONSTANTS.LINH_TRIEU_LT_MULT, 1.25);
  assert.equal(DONG_PHU_CONSTANTS.MAX_UNCLAIMED_LT, 25000);
  assert.equal(DONG_PHU_CONSTANTS.MAX_UNCLAIMED_ITEMS, 30);
  assert.equal(DONG_PHU_CONSTANTS.FREE_RESONANCE_CAP_PCT, 0.37);
  assert.equal(DONG_PHU_CONSTANTS.OVERDRIVE_BONUS_PCT, 0.20);
  assert.equal(DONG_PHU_CONSTANTS.OVERDRIVE_TROC_KHI_MULT, 1.25);
  assert.equal(DONG_PHU_CONSTANTS.SLOW_AURA_TROC_KHI_MULT, 0.70);
  assert.equal(DONG_PHU_CONSTANTS.ELEM_SYNERGY_LT_PCT, 0.10);
  assert.equal(DONG_PHU_CONSTANTS.ELEM_SYNERGY_TROC_KHI_MULT, 0.85);
  assert.equal(DONG_PHU_CONSTANTS.PEER_BONUS_PER_USER_PCT, 0.03);
  assert.equal(DONG_PHU_CONSTANTS.PEER_BONUS_CAP_PCT, 0.12);
  assert.equal(DONG_PHU_CONSTANTS.MINIGAME_BUFF_LT_PCT, 0.10);
  assert.equal(DONG_PHU_CONSTANTS.MINIGAME_BUFF_HOURS, 2);
  assert.equal(DONG_PHU_CONSTANTS.MINIGAME_BUFF_MAX_HOURS, 6);
  assert.equal(DONG_PHU_CONSTANTS.MINIGAME_VENT_PCT, 18);
  assert.equal(DONG_PHU_CONSTANTS.OFF_VOICE_DECAY_PCT_PER_HOUR, 20);
  assert.equal(DONG_PHU_CONSTANTS.OVERFLOW_LT_BURN_RATIO, 0.25);
  assert.equal(DONG_PHU_CONSTANTS.OVERFLOW_PET_DISCONTENT_ADD, 25);
  assert.equal(DONG_PHU_CONSTANTS.OVERFLOW_LUCK_PENALTY_PCT, 15);
  assert.equal(DONG_PHU_CONSTANTS.OVERFLOW_LUCK_DEBUFF_HOURS, 2);
  assert.equal(DONG_PHU_CONSTANTS.OVERFLOW_LOCKOUT_MINUTES, 30);
  assert.equal(DONG_PHU_CONSTANTS.OVERFLOW_RESET_TROC_KHI_PCT, 40);
  assert.equal(DONG_PHU_CONSTANTS.SHIELD_SAVE_TROC_KHI_PCT, 75);
  assert.equal(DONG_PHU_CONSTANTS.ASSIST_REDUCE_PCT, 10);
  assert.equal(DONG_PHU_CONSTANTS.ASSIST_MIN_TARGET_PCT, 15);
  assert.equal(DONG_PHU_CONSTANTS.ASSIST_REWARD_LT, 80);
  assert.equal(DONG_PHU_CONSTANTS.ASSIST_REWARD_BOND, 15);
  assert.equal(DONG_PHU_CONSTANTS.ASSIST_COOLDOWN_MINUTES, 60);
  assert.equal(DONG_PHU_CONSTANTS.ASSIST_GIVE_DAILY_MAX, 5);
  assert.equal(DONG_PHU_CONSTANTS.ASSIST_RECEIVE_DAILY_MAX, 3);

  assert.deepEqual(TROC_KHI_CAPACITY_MINUTES_BY_TIER, {
    solo: 180,
    common: 240,
    rare: 300,
    epic: 360,
    mythic: 450,
    unique_supreme: 540,
    evolved_supreme: 630,
    hon_nguyen: 720,
  });
});

test('2. 8 DONG_PHU_CHAMBERS have exact LT rates, drop weights summing to 1.000 with valid item IDs, and deterministic 4h Linh Triều rotation', () => {
  assert.equal(DONG_PHU_CHAMBERS.length, 8);

  const expectedIds = [
    'dp_1_thanh_van',
    'dp_2_than_nong',
    'dp_3_tu_tieu',
    'dp_4_luu_ly',
    'dp_5_xich_diem',
    'dp_6_huyen_bang',
    'dp_7_u_minh',
    'dp_8_thai_hu',
  ];
  assert.deepEqual(DONG_PHU_CHAMBERS.map((c) => c.chamber_id), expectedIds);

  for (let i = 0; i < DONG_PHU_CHAMBERS.length; i += 1) {
    const ch = DONG_PHU_CHAMBERS[i];
    assert.equal(DONG_PHU_BY_ID[ch.chamber_id], ch);
    assertZeroRawUnicodeEmoji(ch.name, `chamber:${ch.chamber_id}:name`);
    assertZeroRawUnicodeEmoji(ch.description, `chamber:${ch.chamber_id}:description`);
    if (i < 4) {
      assert.equal(ch.group, 'short');
      assert.equal(ch.rateFirst8h, 420);
      assert.equal(ch.rateAfter8h, 220);
      assert.equal(8 * ch.rateFirst8h + 16 * ch.rateAfter8h, 6880);
    } else {
      assert.equal(ch.group, 'long');
      assert.equal(ch.rateFirst8h, 200);
      assert.equal(ch.rateAfter8h, 400);
      assert.equal(8 * ch.rateFirst8h + 16 * ch.rateAfter8h, 8000);
    }

    assert.ok(Array.isArray(ch.elements) && ch.elements.length >= 2);
    assert.ok(Array.isArray(ch.drops) && ch.drops.length >= 3);
    const weightSum = ch.drops.reduce((acc, d) => acc + Number(d.weight || 0), 0);
    assert.ok(Math.abs(weightSum - 1.0) < 1e-9, `${ch.chamber_id} drop weights sum=${weightSum}, expected 1.0`);

    for (const d of ch.drops) {
      assert.ok(ALL_CONSUMABLE_BY_ID[d.item_id], `${ch.chamber_id} references unknown drop item_id '${d.item_id}'`);
      assert.ok(Number.isInteger(d.qty) && d.qty >= 1, `${ch.chamber_id} invalid qty for ${d.item_id}`);
    }
  }

  // Deterministic 4h UTC+7 rotation across 8 consecutive windows (32 hours)
  const baseUtcMs = Date.UTC(2026, 11, 8, 17, 0, 0); // 2026-12-09 00:00:00 UTC+7
  const seenChambers = new Set();
  const seenGroups = [];
  for (let w = 0; w < 8; w += 1) {
    const res = getActiveLinhTrieuChamber(new Date(baseUtcMs + w * 4 * 3600_000 + 60_000));
    assert.ok(res.chamberId && DONG_PHU_BY_ID[res.chamberId]);
    assert.equal(res.chamber, DONG_PHU_BY_ID[res.chamberId]);
    assert.ok(res.slotKey && typeof res.slotKey === 'string');
    assert.equal(new Date(res.endsAtIso).getTime() - new Date(res.startsAtIso).getTime(), 4 * 3600_000);
    seenChambers.add(res.chamberId);
    seenGroups.push(res.chamber.group);
  }
  assert.equal(seenChambers.size, 8, 'Every 32h cycle must visit all 8 chambers once');
  for (let w = 1; w < seenGroups.length; w += 1) {
    assert.notEqual(seenGroups[w], seenGroups[w - 1], 'Linh Triều rotation must alternate short and long chambers');
  }
});

test('3. 6 DONG_PHU_POTIONS, 16 AU_LINH_CODEX_SPECIES, 18 VAN_DU_ENCOUNTERS, and THU_TRIEU_WAVE_CONFIG meet all exact constraints', () => {
  assert.equal(DONG_PHU_POTIONS.length, 6);
  const expectedPotions = [
    ['potion_dp_calm_minor', 'Thanh Tâm Tán', 450, 10, 50, 'rare', 'vent_instant'],
    ['potion_dp_calm_major', 'Tịnh Thế Ngọc Lộ', 950, 6, 50, 'epic', 'vent_instant'],
    ['potion_dp_nirvana', 'Cửu Chuyển Định Thần Đan', 2200, 3, 30, 'mythic', 'nirvana_cleanse'],
    ['potion_dp_slow_aura', 'Quy Nguyên Bảo Dịch', 850, 5, 30, 'epic', 'slow_aura'],
    ['potion_dp_meridian_shield', 'Hộ Mạch Linh Dịch', 1400, 3, 20, 'mythic', 'meridian_shield'],
    ['potion_dp_overdrive', 'Tụ Linh Bạo Khí Đan', 1100, 4, 30, 'epic', 'overdrive'],
  ];
  for (const [id, name, price, dailyLimit, maxStack, rarityKey, effectKind] of expectedPotions) {
    const p = DONG_PHU_POTION_BY_ID[id];
    assert.ok(p, `Missing potion ${id}`);
    assert.equal(p.name, name);
    assert.equal(p.price, price);
    assert.equal(p.daily_limit, dailyLimit);
    assert.equal(p.max_stack, maxStack);
    assert.equal(p.rarity_key, rarityKey);
    assert.equal(p.effect_kind, effectKind);
    assert.equal(p.category, 'consumable');
    assert.equal(p.shop_category, 'potions');
    assert.equal(p.file, `items/${id}.webp`);
    assertZeroRawUnicodeEmoji(p.name, `${id}:name`);
    assertZeroRawUnicodeEmoji(p.description, `${id}:description`);
    assertZeroRawUnicodeEmoji(p.effect_desc, `${id}:effect_desc`);
  }

  // 16 Ấu Linh Codex Species: 2 per 8 base elements
  assert.equal(AU_LINH_CODEX_SPECIES.length, 16);
  const elemCounts = new Map();
  for (let i = 1; i <= 16; i += 1) {
    const id = `au_linh_${String(i).padStart(2, '0')}`;
    const sp = AU_LINH_BY_ID[id];
    assert.ok(sp, `Missing Ấu Linh ${id}`);
    assert.equal(sp.bonus_lt_pct, 0.005);
    elemCounts.set(sp.element, (elemCounts.get(sp.element) || 0) + 1);
    assertZeroRawUnicodeEmoji(sp.name, `${id}:name`);
    assertZeroRawUnicodeEmoji(sp.description, `${id}:description`);
  }
  for (const baseEl of ['Kim', 'Mộc', 'Thủy', 'Hỏa', 'Thổ', 'Lôi', 'Quang', 'Ám']) {
    assert.equal(elemCounts.get(baseEl), 2, `Expected 2 Ấu Linh species for element ${baseEl}`);
  }

  // 18 Vân Du Encounters covering all 11 SPECIES_TAGS_11 + 'elf'
  assert.equal(VAN_DU_ENCOUNTERS.length, 18);
  const coveredPrimaryTags = new Set(VAN_DU_ENCOUNTERS.map((e) => e.species_tag));
  const coveredAllTags = new Set(VAN_DU_ENCOUNTERS.flatMap((e) => e.species_tags || [e.species_tag]));
  for (const tag of [...SPECIES_TAGS_11, 'elf']) {
    assert.equal(coveredPrimaryTags.has(tag), true, `VAN_DU_ENCOUNTERS missing primary species_tag '${tag}'`);
  }
  for (const alias of ['fox', 'dragon', 'cat', 'wolf_dog', 'tiger_lion', 'bird', 'rabbit', 'deer_ungulate', 'turtle_aquatic', 'butterfly_moth', 'spirit_plant', 'elf']) {
    assert.equal(coveredAllTags.has(alias), true, `VAN_DU_ENCOUNTERS missing species alias '${alias}'`);
  }
  for (const enc of VAN_DU_ENCOUNTERS) {
    assert.ok(enc.choices?.safe && enc.choices?.risk && enc.choices?.bloodline, `${enc.encounter_id} missing choices`);
    assertZeroRawUnicodeEmoji(enc.title, `${enc.encounter_id}:title`);
    assertZeroRawUnicodeEmoji(enc.prompt, `${enc.encounter_id}:prompt`);
  }
  const elfEnc = VAN_DU_ENCOUNTERS.find((e) => e.is_elf === true);
  assert.ok(elfEnc, 'Expected at least one is_elf Vân Du encounter');
  assert.equal(doesPetMatchVanDuBloodline(elfEnc, { pet_type: 'vinh_da_huyet_tinh_elf', is_elf: true, species_tag: 'flora_insect' }), true);
  assert.equal(doesPetMatchVanDuBloodline(elfEnc, { pet_type: 'hoa_linh_tieu_ho', is_elf: false, species_tag: 'fox' }), false);

  // Thú Triều Wave Config
  assert.equal(THU_TRIEU_WAVE_CONFIG.PLAYS_PER_DAY, 10);
  assert.equal(THU_TRIEU_WAVE_CONFIG.COOLDOWN_MINUTES, 90);
  assert.equal(THU_TRIEU_WAVE_CONFIG.HO_DAO_DURATION_MINUTES, 25);
  assert.equal(THU_TRIEU_WAVE_CONFIG.LT_REWARD_BY_WAVE[5], 600);
  assert.equal(THU_TRIEU_WAVE_CONFIG.LT_REWARD_BY_WAVE[10], 720);
  assert.equal(THU_TRIEU_WAVE_CONFIG.LT_REWARD_BY_WAVE[15], 820);
  assert.equal(THU_TRIEU_WAVE_CONFIG.LT_REWARD_BY_WAVE[20], 880);
  assert.equal(THU_TRIEU_WAVE_CONFIG.LT_REWARD_BY_WAVE[25], 920);
  assert.equal(THU_TRIEU_WAVE_CONFIG.LT_REWARD_BY_WAVE[30], 960);
  assert.ok(Array.isArray(THU_TRIEU_WAVE_CONFIG.BOSS_TEMPLATES) && THU_TRIEU_WAVE_CONFIG.BOSS_TEMPLATES.length >= 8);
});

test('4. All 36 V26_PLACEHOLDER_EMOJI_FALLBACKS exist in custom_emojis.json, resolve valid <:...:id> tags via em(), and resolveSafeAssetPath returns existing disk files', () => {
  const customEmojis = JSON.parse(
    fs.readFileSync(path.join(WORKTREE_ROOT, 'src/config/custom_emojis.json'), 'utf8'),
  );
  const keys = Object.keys(V26_PLACEHOLDER_EMOJI_FALLBACKS);
  assert.equal(keys.length, 36);

  for (const key of keys) {
    assert.ok(key.length <= 32, `Emoji key '${key}' exceeds 32 chars`);
    if (customEmojis[key]) {
      assert.match(String(customEmojis[key].id || ''), /^\d{17,21}$/, `Live Vault emoji '${key}' must have valid Snowflake id`);
      assert.ok(customEmojis[key].guild_id, `Live Vault emoji '${key}' must record Vault guild_id`);
    }
    const target = V26_PLACEHOLDER_EMOJI_FALLBACKS[key];
    assert.ok(customEmojis[target], `Fallback target '${target}' for '${key}' missing in custom_emojis.json`);

    const resolvedTag = em(key);
    assert.match(resolvedTag, CUSTOM_EMOJI_TAG_RE, `em('${key}') did not return valid Discord custom emoji tag: ${resolvedTag}`);
  }

  // Verify automatic switchover once custom_emojis.json has the real key
  const liveMap = reloadEmojiMap();
  try {
    liveMap.potion_dp_calm_minor = {
      id: '999999999999999999',
      name: 'potion_dp_calm_minor',
      animated: false,
      tag: '<:potion_dp_calm_minor:999999999999999999>',
    };
    assert.equal(em('potion_dp_calm_minor'), '<:potion_dp_calm_minor:999999999999999999>');
  } finally {
    reloadEmojiMap();
  }

  for (const p of DONG_PHU_POTIONS) {
    assert.match(itemEmoji(p.item_id), CUSTOM_EMOJI_TAG_RE, `itemEmoji('${p.item_id}') invalid`);
    const safeDiskRel = resolveSafeAssetPath(p.file);
    assert.equal(fs.existsSync(path.join(WORKTREE_ROOT, safeDiskRel)), true, `Missing disk fallback for ${p.file} -> ${safeDiskRel}`);
    assert.match(publicAssetUrl(p.file), /^https:\/\/cdn\.thodong\.com\//);
  }

  for (const ch of DONG_PHU_CHAMBERS) {
    const safeDiskRel = resolveSafeAssetPath(`assets/dong_phu/${ch.chamber_id}.webp`);
    assert.equal(fs.existsSync(path.join(WORKTREE_ROOT, safeDiskRel)), true, `Missing disk fallback for chamber ${ch.chamber_id}`);
  }
  for (const sp of AU_LINH_CODEX_SPECIES) {
    const safeDiskRel = resolveSafeAssetPath(`assets/au_linh/${sp.species_id}.webp`);
    assert.equal(fs.existsSync(path.join(WORKTREE_ROOT, safeDiskRel)), true, `Missing disk fallback for ${sp.species_id}`);
  }
});

test('5. Shop Tab 8 potions (9 items), consumables split (17 items), 26-item backward-compatible maps, Role discount, daily_limit & max_stack', async (t) => {
  t.after(() => __setSupabaseMockForShop(undefined));

  assert.deepEqual(SHOP_CATEGORIES, [
    'rings',
    'pets',
    'equipment',
    'roles',
    'consumables',
    'potions',
    'backgrounds',
    'frames',
  ]);
  assert.equal(SHOP_POTIONS.length, 9);
  assert.equal(SHOP_CONSUMABLES.length, 17);
  assert.equal(SHOP_CONSUMABLES.some((c) => c.item_id.startsWith('potion_')), false);
  assert.equal(Object.keys(SHOP_POTION_BY_ID).length, 9);
  assert.equal(Object.keys(SHOP_CONSUMABLE_BY_ID).length, 26);

  for (const pid of ['potion_luck_minor', 'potion_luck_major', 'potion_luck_supreme', ...DONG_PHU_POTIONS.map((p) => p.item_id)]) {
    assert.ok(SHOP_POTION_BY_ID[pid], `SHOP_POTION_BY_ID missing ${pid}`);
    assert.ok(SHOP_CONSUMABLE_BY_ID[pid], `SHOP_CONSUMABLE_BY_ID must retain ${pid}`);
    assert.ok(ALL_CONSUMABLE_BY_ID[pid], `ALL_CONSUMABLE_BY_ID must retain ${pid}`);
    assert.ok(ALL_CONSUMABLES.some((c) => c.item_id === pid), `ALL_CONSUMABLES must include ${pid}`);
  }

  // resolveShopEntry routing & backward-compatible fallback
  assert.equal(resolveShopEntry('potions', 'potion_luck_minor')?.category, 'potions');
  assert.equal(resolveShopEntry('', 'potion_luck_minor')?.category, 'potions');
  assert.equal(resolveShopEntry('potions', 'potion_dp_calm_minor')?.category, 'potions');
  assert.equal(resolveShopEntry('consumables', 'potion_luck_minor')?.category, 'potions');
  assert.equal(resolveShopEntry('consumables', 'enchant_stone')?.category, 'consumables');
  assert.equal(resolveShopEntry('potions', 'enchant_stone'), null);

  // Catalog listings & <=25 Discord select option limits
  const allCat = await getShopCatalog('all');
  assert.equal(allCat.success, true);
  assertZeroRawUnicodeEmoji(allCat.summary_text, 'shop:all:summary');
  assert.equal(allCat.categories.potions.length, 9);
  assert.equal(allCat.categories.consumables.length, 17);

  const potCat = await getShopCatalog('potions');
  assert.equal(potCat.success, true);
  assert.equal(potCat.items.length, 9);
  assert.equal(potCat.dropdown_options.length, 9);
  assertZeroRawUnicodeEmoji(potCat.summary_text, 'shop:potions:summary');

  const consCat = await getShopCatalog('consumables');
  assert.equal(consCat.success, true);
  assert.equal(consCat.items.length, 17);
  assert.equal(consCat.dropdown_options.length, 17);

  // Role with shopDiscountPct > 0
  const discountEntry = Object.entries(ROLE_BUFF_CONFIG).find(([, cfg]) => Number(cfg?.shopDiscountPct || 0) > 0);
  assert.ok(discountEntry, 'Expected at least one role with shopDiscountPct > 0');
  const [discountRoleId, discountCfg] = discountEntry;
  const discountPct = Number(discountCfg.shopDiscountPct);

  const uid = '960000000000000001';
  const mockDb = createMockShopSupabase({
    users: [{ user_id: uid, username: 'PotionTester', level: 60, linh_thach: 50000 }],
    user_roles: [{
      id: 1,
      user_id: uid,
      role_id: discountRoleId,
      role_name: 'Role Giảm Giá',
      is_permanent: true,
      is_equipped: true,
      equipped_slot: 1,
    }],
    user_inventory: [],
  });
  __setSupabaseMockForShop(mockDb);

  const day1 = new Date('2026-12-09T08:00:00.000Z'); // 15:00 UTC+7
  const prevRes = await previewShopItem(uid, 'potions', 'potion_dp_nirvana', { now: day1 });
  assert.equal(prevRes.success, true);
  assert.equal(prevRes.category, 'potions');
  const expectedUnitDiscounted = Math.max(1, Math.round(2200 * (1 - discountPct / 100)));
  assert.equal(prevRes.price, expectedUnitDiscounted);
  assertZeroRawUnicodeEmoji(prevRes.title, 'preview:potions:title');
  assertZeroRawUnicodeEmoji(prevRes.description, 'preview:potions:desc');

  // Buy 3/3 daily_limit of potion_dp_nirvana on day1
  const buy3 = await buyShopItem(uid, { category: 'potions', itemId: 'potion_dp_nirvana', quantity: 3, now: day1 });
  assert.equal(buy3.success, true);
  const expectedTotal3 = Math.max(1, Math.round((2200 * 3) * (1 - discountPct / 100)));
  assert.equal(buy3.cost, expectedTotal3);
  assert.equal(mockDb.state.user_inventory.get(`${uid}:potion_dp_nirvana`)?.quantity, 3);

  const balAfterBuy3 = mockDb.state.users.get(uid).linh_thach;

  // 4th purchase on same UTC+7 day must fail with DAILY_BUY_LIMIT & 0 LT deducted
  const buyOverDaily = await buyShopItem(uid, { category: 'potions', itemId: 'potion_dp_nirvana', quantity: 1, now: day1 });
  assert.equal(buyOverDaily.success, false);
  assert.equal(buyOverDaily.error, 'DAILY_BUY_LIMIT');
  assert.equal(mockDb.state.users.get(uid).linh_thach, balAfterBuy3);

  // Next UTC+7 day resets daily_limit cleanly
  const day2 = new Date('2026-12-10T08:00:00.000Z');
  const buyNextDay = await buyShopItem(uid, { category: 'potions', itemId: 'potion_dp_nirvana', quantity: 1, now: day2 });
  assert.equal(buyNextDay.success, true);
  assert.equal(mockDb.state.user_inventory.get(`${uid}:potion_dp_nirvana`)?.quantity, 4);

  // max_stack enforcement on potion_dp_meridian_shield (max_stack: 20, daily_limit: 3)
  mockDb.state.user_inventory.set(`${uid}:potion_dp_meridian_shield`, {
    user_id: uid,
    item_id: 'potion_dp_meridian_shield',
    item_category: 'consumable',
    quantity: 19,
  });
  const balBeforeStackCheck = mockDb.state.users.get(uid).linh_thach;
  const buyOverStack = await buyShopItem(uid, {
    category: 'potions',
    itemId: 'potion_dp_meridian_shield',
    quantity: 2,
    now: day2,
  });
  assert.equal(buyOverStack.success, false);
  assert.equal(buyOverStack.error, 'INVENTORY_STACK_LIMIT');
  assert.equal(mockDb.state.users.get(uid).linh_thach, balBeforeStackCheck);
});

test('6. migrate_v2_6_dongphu_thutrieu.mjs --dry-run builds valid 3-table PostgreSQL DDL & dbSyncService drops deleted-user child rows', async () => {
  const stmts = buildV26DongPhuMigrationStatements();
  assert.ok(Array.isArray(stmts) && stmts.length >= 6);
  const fullSql = stmts.join('\n\n');

  assert.match(fullSql, /CREATE TABLE IF NOT EXISTS public\.user_dong_phu_profiles/i);
  assert.match(fullSql, /CREATE TABLE IF NOT EXISTS public\.user_dong_phu_rentals/i);
  assert.match(fullSql, /CREATE TABLE IF NOT EXISTS public\.user_pet_minigames/i);
  assert.match(fullSql, /idx_dong_phu_active_chamber/i);
  assert.match(fullSql, /idx_dong_phu_overflow_queue/i);
  assert.match(fullSql, /idx_pet_minigames_wave_week/i);
  assert.match(fullSql, /GRANT ALL/i);
  assert.match(fullSql, /service_role/i);

  // Verify 3-node sync trigger SQL parser compatibility
  const parsed = parseSchemaMetaFromSql(fullSql);
  assert.deepEqual(parsed.tables, [
    'user_dong_phu_profiles',
    'user_dong_phu_rentals',
    'user_pet_minigames',
  ]);
  const byName = Object.fromEntries(parsed.tableDetails.map((t) => [t.tableName, t]));
  assert.deepEqual(byName.user_dong_phu_profiles.pkColumns, ['user_id']);
  assert.deepEqual(byName.user_dong_phu_rentals.pkColumns, ['user_id', 'chamber_id']);
  assert.deepEqual(byName.user_pet_minigames.pkColumns, ['user_id']);

  const dryRes = await runMigration(['--dry-run', '--target', 'all']);
  assert.equal(dryRes.mode, 'dry-run');
  assert.equal(dryRes.applied, false);

  // dbSyncService cascade filter when users:D occurs in same batch
  const deletedUid = '999000000000099999';
  const keptUid = '999000000000088888';
  const compacted = deduplicateSyncChanges([
    { seq: 1, table_name: 'user_dong_phu_profiles', op: 'I', pk_json: { user_id: deletedUid }, row_json: { user_id: deletedUid, troc_khi_pct: 20 } },
    { seq: 2, table_name: 'user_dong_phu_rentals', op: 'I', pk_json: { user_id: deletedUid, chamber_id: 'dp_1_thanh_van' }, row_json: { user_id: deletedUid, chamber_id: 'dp_1_thanh_van' } },
    { seq: 3, table_name: 'user_pet_minigames', op: 'U', pk_json: { user_id: deletedUid }, row_json: { user_id: deletedUid, plays_today: 2 } },
    { seq: 4, table_name: 'user_dong_phu_profiles', op: 'I', pk_json: { user_id: keptUid }, row_json: { user_id: keptUid, troc_khi_pct: 5 } },
    { seq: 5, table_name: 'users', op: 'D', pk_json: { user_id: deletedUid }, row_json: null },
  ]);

  assert.equal(compacted.some((r) => r.table_name !== 'users' && (r.row_json?.user_id === deletedUid || r.pk_json?.user_id === deletedUid)), false);
  assert.equal(compacted.some((r) => r.table_name === 'users' && r.op === 'D' && r.pk_json?.user_id === deletedUid), true);
  assert.equal(compacted.some((r) => r.table_name === 'user_dong_phu_profiles' && r.pk_json?.user_id === keptUid), true);
});
