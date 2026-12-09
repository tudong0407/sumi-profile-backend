/**
 * tests/tier1-features/v2-4-roles-overhaul.test.js
 * SuMi Ver 2.4 — 65-Role Catalog, Buffs, Colors, supreme_role_box_30d Asset/Emoji & Catalog Parity Gate.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadImage, createCanvas } from '@napi-rs/canvas';

import * as v24 from '../../src/data/v24RoleCatalog.js';
import * as cat from '../../src/data/catalog.js';
import {
  em,
  getEmojiEntry,
  tierEmoji,
  roleTierEmoji,
  roleTierEmojiKey,
  roleIconEmoji,
} from '../../src/config/emojiHelper.js';
import { lookupInfo } from '../../src/services/infoService.js';
import * as profileSvc from '../../src/services/profileService.js';
import * as expSvc from '../../src/services/expService.js';
import * as farmSvc from '../../src/services/farmService.js';
import * as quanliSvc from '../../src/services/quanliService.js';
import * as explorerSvc from '../../src/services/explorerService.js';
import * as economySvc from '../../src/services/economyService.js';
import * as invSvc from '../../src/services/inventoryService.js';
import * as specialShopSvc from '../../src/services/specialShopService.js';
import * as useSvc from '../../src/services/useService.js';
import * as roleConvertSvc from '../../src/services/roleConvertService.js';
import { markUserAckedInCache } from '../../src/services/updateGateService.js';
import { createTestServer } from '../helpers/testServer.js';
import { V20_SHOPS } from '../../src/data/v20ShopCatalog.js';
import { renderProfileCard } from '../../src/canvas/profileRenderer.js';
import { getWikiData } from '../../src/services/wikiService.js';
import { getWikiMeSnapshot } from '../../src/services/wikiMeService.js';
import { AI_KNOWLEDGE_SLICES, selectRelevantKnowledgeSlices } from '../../src/data/aiKnowledgeBase.js';

const { ROLE_PERKS_MAP, getFuyumiProfileMock } = profileSvc;

const MANIFEST_PATH = path.resolve('scripts/v2_4_provisioned_roles.json');
const MANIFEST = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

const LEGACY_40_SNOWFLAKES = [
  // 5 Legacy Mythic
  '1573185998857183253',
  '1573186003101941830',
  '1573186007262695644',
  '1573186011478102096',
  '1573186015785521265',
  // 6 Legacy Epic
  '1573577799539892314',
  '1573577805286080523',
  '1573577808867762186',
  '1573577811786993756',
  '1573577814437789797',
  '1573577816690401401',
  // 8 Legacy Rare
  '1573577773279219763',
  '1573577776454434899',
  '1573577779621138542',
  '1573577782380728410',
  '1573577786218651688',
  '1573577788965781504',
  '1573577794091225108',
  '1573577796742152314',
  // 21 Legacy Common
  '1573186019858317422',
  '1573186024048173076',
  '1573186028196462613',
  '1573186032289980416',
  '1573186036585201726',
  '1573186040716468316',
  '1573186045468614687',
  '1573186049289756712',
  '1573186053500833802',
  '1573186057778888745',
  '1573186061860077568',
  '1573186066134073394',
  '1573186070206742578',
  '1573186074153324608',
  '1573186078402158776',
  '1573186082768560198',
  '1573186087088554085',
  '1573186091094245416',
  '1573186095120908329',
  '1573186099663343747',
  '1573186103664574524',
];

function assertNoUnicodeEmoji(text, label) {
  const stripped = String(text || '').replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '');
  const match = stripped.match(/\p{Extended_Pictographic}/u);
  assert.equal(match, null, `${label} contains raw Unicode emoji: ${match?.[0]}`);
}

test('Ver 2.4 Role Catalog counts (24/16/12/8/5 = 65), re-exports & manifest snowflake parity', () => {
  assert.equal(v24.SHOP_ROLE_PACKAGES.length, 24);
  assert.equal(v24.MULTI_PERK_ROLES.length, 28);
  assert.equal(v24.MULTI_PERK_ROLES.filter((r) => r.rarity_key === 'rare').length, 16);
  assert.equal(v24.MULTI_PERK_ROLES.filter((r) => r.rarity_key === 'epic').length, 12);
  assert.equal(v24.SUPREME_ROLES.length, 8);
  assert.equal(v24.CHITON_ROLES.length, 5);
  assert.equal(v24.GACHA_ROLE_CATALOG.length, 65);
  assert.equal(Object.keys(v24.ROLE_BY_ID).length, 65);
  assert.equal(Object.keys(v24.SHOP_ROLE_BY_ID).length, 24);
  assert.equal(Object.keys(v24.ROLE_DISCORD_PERMS_BY_ID).length, 65);
  assert.equal(Object.keys(v24.ROLE_COLOR_PALETTE_BY_ID).length, 65);
  assert.equal(Object.keys(v24.ROLE_SLUG_BY_ID).length, 65);

  // Catalog re-exports match v24RoleCatalog identically
  assert.equal(cat.CHITON_ROLES.length, 5);
  assert.equal(cat.SUPREME_ROLES.length, 8);
  assert.equal(cat.MULTI_PERK_ROLES.length, 28);
  assert.equal(cat.SHOP_ROLE_PACKAGES.length, 24);
  assert.equal(cat.GACHA_ROLE_CATALOG.length, 65);
  assert.equal(cat.ROLE_FARM_LT_CAP_PCT, 75);
  assert.equal(cat.ROLE_QUANLI_LT_CAP_PCT, 60);
  assert.equal(cat.ROLE_EXPLORER_LT_CAP_PCT, 60);

  // All 40 legacy snowflakes preserved
  for (const legacyId of LEGACY_40_SNOWFLAKES) {
    assert.ok(v24.ROLE_BY_ID[legacyId], `Missing legacy role snowflake: ${legacyId}`);
  }

  // All 65 snowflakes are valid 17-20 digit IDs and match live provisioned manifest 1:1
  const manifestById = new Map(MANIFEST.roles.map((r) => [String(r.role_id), r]));
  assert.equal(manifestById.size, 65);
  for (const role of v24.GACHA_ROLE_CATALOG) {
    assert.match(String(role.role_id), /^\d{17,20}$/, `Invalid snowflake ID: ${role.role_id}`);
    const m = manifestById.get(role.role_id);
    assert.ok(m, `Role ${role.role_id} (${role.name}) not found in scripts/v2_4_provisioned_roles.json`);
    assert.equal(role.name, m.name, `Name drift for ${role.role_id}`);
    assert.equal(role.rarity_key, m.rarity_key, `rarity_key drift for ${role.role_id}`);
    assert.equal(v24.ROLE_SLUG_BY_ID[role.role_id], m.slug, `slug drift for ${role.role_id}`);
    const pal = v24.ROLE_COLOR_PALETTE_BY_ID[role.role_id];
    assert.equal(pal.primary, m.primary_hex, `primary_hex drift for ${role.role_id}`);
    assert.equal(pal.secondary, m.secondary_hex, `secondary_hex drift for ${role.role_id}`);
    assert.equal(pal.hoist, m.hoist, `hoist drift for ${role.role_id}`);
  }
});

test('Ver 2.4 Role Buffs: 65/65 non-zero, exact values & separate quanli/explorer branches + caps', () => {
  assert.equal(Object.keys(v24.ROLE_BUFF_CONFIG).length, 65);
  for (const role of v24.GACHA_ROLE_CATALOG) {
    const cfg = v24.ROLE_BUFF_CONFIG[role.role_id];
    assert.ok(cfg, `Missing ROLE_BUFF_CONFIG for ${role.role_id} (${role.name})`);
    const sum =
      Number(cfg.expPct || 0)
      + Number(cfg.dailyLtPct || 0)
      + Number(cfg.farmLtPct || 0)
      + Number(cfg.quanliLtPct || 0)
      + Number(cfg.explorerLtPct || 0)
      + Number(cfg.petPowerPct || 0)
      + Number(cfg.shopDiscountPct || 0)
      + Number(cfg.gachaDiscountPct || 0);
    assert.ok(sum > 0, `Role ${role.role_id} (${role.name}) has 0 total buff!`);
  }

  // Spot-check Chí Tôn #1 & #3
  const supreme1 = v24.CHITON_ROLES[0];
  assert.deepEqual(v24.ROLE_BUFF_CONFIG[supreme1.role_id], {
    expPct: 100, dailyLtPct: 100, farmLtPct: 35, quanliLtPct: 30, explorerLtPct: 30, petPowerPct: 40,
  });
  const supreme3 = v24.CHITON_ROLES[2];
  assert.deepEqual(v24.ROLE_BUFF_CONFIG[supreme3.role_id], {
    dailyLtPct: 180, farmLtPct: 50, quanliLtPct: 45, explorerLtPct: 45, shopDiscountPct: 20, gachaDiscountPct: 15,
  });

  // Spot-check single-branch vs dual-branch quanli / explorer
  // #9 Hỗn Nguyên Kim Khuyết Đạo Quân: +25% LT /quanli ONLY
  assert.equal(v24.ROLE_BUFF_CONFIG['1573186011478102096'].quanliLtPct, 25);
  assert.equal(v24.ROLE_BUFF_CONFIG['1573186011478102096'].explorerLtPct || 0, 0);
  // #10 Huyết Nguyệt Cửu Vĩ Yêu Hoàng: +20% LT /explorer ONLY
  assert.equal(v24.ROLE_BUFF_CONFIG['1573186015785521265'].explorerLtPct, 20);
  assert.equal(v24.ROLE_BUFF_CONFIG['1573186015785521265'].quanliLtPct || 0, 0);
  // #7 Vô Thượng Thiên Các Đế Quân: +25% LT /quanli & /explorer -> BOTH
  assert.equal(v24.ROLE_BUFF_CONFIG['1573186003101941830'].quanliLtPct, 25);
  assert.equal(v24.ROLE_BUFF_CONFIG['1573186003101941830'].explorerLtPct, 25);
  // #32 Phá Trận Chiến Hồn Thống Lĩnh: +12% Pet, +8% EXP
  assert.equal(v24.ROLE_BUFF_CONFIG['1573577794091225108'].petPowerPct, 12);
  assert.equal(v24.ROLE_BUFF_CONFIG['1573577794091225108'].expPct, 8);
  // #59 Chiêu Tài Tiến Bảo Khách: +20% Daily LT, +8% LT /farm
  assert.equal(v24.ROLE_BUFF_CONFIG['1573186091094245416'].dailyLtPct, 20);
  assert.equal(v24.ROLE_BUFF_CONFIG['1573186091094245416'].farmLtPct, 8);

  // ROLE_SUPREME_DURATION_TIERS: 5/20/30/45 = 100%, zero 7d
  assert.equal(v24.ROLE_SUPREME_DURATION_TIERS.length, 4);
  assert.equal(
    v24.ROLE_SUPREME_DURATION_TIERS.reduce((acc, t) => acc + t.pct, 0),
    100,
  );
  assert.equal(v24.ROLE_SUPREME_DURATION_TIERS.some((t) => t.key === '7d'), false);

  // formatRoleBuffText & formatRoleBuffDetailedText display new farm/quanli/explorer buffs
  const s1Short = cat.formatRoleBuffText(supreme1.role_id);
  const s1Det = cat.formatRoleBuffDetailedText(supreme1.role_id);
  assert.ok(s1Short.includes('+35% LT /farm'));
  assert.ok(s1Short.includes('+30% LT /quanli'));
  assert.ok(s1Short.includes('+30% LT /explorer'));
  assert.ok(s1Det.includes('+100% EXP (Chat, Voice & /job)'));
  assert.ok(s1Det.includes('+35% LT /farm'));
  assert.ok(s1Det.includes('+30% LT /quanli'));
  assert.ok(s1Det.includes('+30% LT /explorer'));
});

test('Ver 2.4 Color Palette (0 duplicate hex pairs, correct hoist) & 0 Unicode emojis in source', () => {
  const seenPairs = new Set();
  for (const [rid, pal] of Object.entries(v24.ROLE_COLOR_PALETTE_BY_ID)) {
    assert.match(pal.primary, /^#[0-9A-F]{6}$/i, `Invalid primary hex on ${rid}`);
    assert.match(pal.secondary, /^#[0-9A-F]{6}$/i, `Invalid secondary hex on ${rid}`);
    const key = `${pal.primary.toUpperCase()}->${pal.secondary.toUpperCase()}`;
    assert.equal(seenPairs.has(key), false, `Duplicate gradient pair ${key} on ${rid}`);
    seenPairs.add(key);

    const role = v24.ROLE_BY_ID[rid];
    const shouldHoist = role.rarity_key === 'supreme' || role.rarity_key === 'mythic';
    assert.equal(pal.hoist, shouldHoist, `Hoist mismatch on ${rid} (${role.rarity_key})`);
  }

  const rawSource = fs.readFileSync(path.resolve('src/data/v24RoleCatalog.js'), 'utf8');
  assertNoUnicodeEmoji(rawSource, 'src/data/v24RoleCatalog.js');
  for (const r of v24.GACHA_ROLE_CATALOG) {
    assertNoUnicodeEmoji(r.name, `role:${r.role_id}:name`);
    assertNoUnicodeEmoji(r.perk, `role:${r.role_id}:perk`);
    assertNoUnicodeEmoji(r.discord_perms, `role:${r.role_id}:discord_perms`);
    assert.equal(ROLE_PERKS_MAP[r.role_id], r.perk, `ROLE_PERKS_MAP drift on ${r.role_id}`);
  }
});

test('Emoji helpers: roleIconEmoji, roleTierEmoji(supreme), tierEmoji(supreme) resolve valid custom tags', () => {
  const tagRegex = /^<a?:[a-zA-Z0-9_]+:\d{17,20}>$/;

  assert.ok(getEmojiEntry(roleTierEmojiKey('supreme')), 'roleTierEmojiKey(supreme) missing in custom_emojis.json');
  assert.match(roleTierEmoji('supreme'), tagRegex, `Invalid roleTierEmoji(supreme): ${roleTierEmoji('supreme')}`);
  assert.match(tierEmoji('supreme'), tagRegex, `Invalid tierEmoji(supreme): ${tierEmoji('supreme')}`);

  for (const r of v24.GACHA_ROLE_CATALOG) {
    const icon = roleIconEmoji(r.role_id);
    assert.match(icon, tagRegex, `Invalid roleIconEmoji(${r.role_id}): ${icon}`);
  }
});

test('supreme_role_box_30d consumable catalog, custom emoji, and 512x512 transparent WebP asset', async () => {
  assert.equal(cat.ALL_CONSUMABLES.length, 62); // 48 legacy + 7 Linh Nguyên + 1 Vé Cầu Trấn + 6 Linh Dược Động Phủ
  const box = cat.ALL_CONSUMABLE_BY_ID.supreme_role_box_30d;
  assert.ok(box, 'supreme_role_box_30d missing from ALL_CONSUMABLE_BY_ID');
  assert.equal(box.name, '« Hộp Role Chí Tôn (30 Ngày) »');
  assert.equal(box.usable, true);
  assert.equal(box.image_file, 'consumables/supreme_role_box_30d.webp');
  assert.match(box.icon, /^<:supreme_role_box_30d:\d{17,20}>$/);
  assert.equal(box.icon, em('supreme_role_box_30d'));
  assertNoUnicodeEmoji(box.description, 'supreme_role_box_30d:description');

  const assetPath = path.resolve('assets/consumables/supreme_role_box_30d.webp');
  assert.equal(fs.existsSync(assetPath), true, 'Missing assets/consumables/supreme_role_box_30d.webp');

  const img = await loadImage(fs.readFileSync(assetPath));
  assert.equal(img.width, 512);
  assert.equal(img.height, 512);
  const c = createCanvas(img.width, img.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, img.width, img.height).data;
  const corners = [
    d[3],
    d[(img.width - 1) * 4 + 3],
    d[((img.height - 1) * img.width) * 4 + 3],
    d[((img.height - 1) * img.width + (img.width - 1)) * 4 + 3],
  ];
  assert.deepEqual(corners, [0, 0, 0, 0], `Corners must be fully transparent, got ${JSON.stringify(corners)}`);
});

test('/info lookupInfo succeeds on all 65 roles (including 5 Chí Tôn) & supreme_role_box_30d + profileRenderer handles supreme role', async () => {
  for (const r of v24.GACHA_ROLE_CATALOG) {
    const res = lookupInfo(r.role_id, { requesterId: cat.FUYUMI_USER_ID });
    assert.equal(res.success, true, `lookupInfo(${r.role_id}) failed`);
    assert.equal(res.category, 'role');
    assert.ok(!/\bundefined\b|\bNaN\b/i.test(res.title + res.description));
    assertNoUnicodeEmoji(res.title, `info:${r.role_id}:title`);
    assertNoUnicodeEmoji(res.description, `info:${r.role_id}:desc`);
    if (r.rarity_key === 'supreme') {
      assert.ok(res.description.includes('0.03%'), `Chí Tôn ${r.role_id} /info should mention 0.03% rate`);
    }
  }

  const boxInfo = lookupInfo('supreme_role_box_30d', { requesterId: cat.FUYUMI_USER_ID });
  assert.equal(boxInfo.success, true, 'lookupInfo(supreme_role_box_30d) failed');
  assert.equal(boxInfo.category, 'consumable');
  assert.ok(boxInfo.title.includes('Hộp Role Chí Tôn'));
  assert.ok(boxInfo.description.includes('120 TT'));
  assert.ok(!/\bundefined\b|\bNaN\b/i.test(boxInfo.title + boxInfo.description));
  assertNoUnicodeEmoji(boxInfo.title, 'info:supreme_role_box_30d:title');
  assertNoUnicodeEmoji(boxInfo.description, 'info:supreme_role_box_30d:desc');

  // Verify profileRenderer renders cleanly with a Chí Tôn (supreme) role equipped
  const mock = getFuyumiProfileMock();
  const supreme1 = v24.CHITON_ROLES[0];
  mock.equipped_roles[0] = {
    slot: 1,
    role_id: supreme1.role_id,
    name: supreme1.name,
    perk: supreme1.perk,
    rarity: 'supreme',
  };
  const buf = await renderProfileCard(mock);
  assert.ok(Buffer.isBuffer(buf) && buf.length > 10000);
});

// =========================================================================
// STEP 3: Practical Role Buff Engine (farmLtPct, quanliLtPct, explorerLtPct, petPowerPct) & /buff Breakdown
// =========================================================================

function createInMemSupabaseMock(initial = {}) {
  const state = {};
  for (const [k, rows] of Object.entries(initial)) {
    state[k] = (rows || []).map((r) => ({ ...r }));
  }

  return {
    state,
    from(table) {
      if (!state[table]) state[table] = [];
      const filters = [];
      const orders = [];
      let limitN = null;
      let mode = 'select';
      let payload = null;
      let wantsReturn = false;

      const applyFilters = (rows) => rows.filter((row) => filters.every((fn) => fn(row)));

      const execute = () => {
        const rows = state[table];
        if (mode === 'select') {
          let out = applyFilters(rows).map((r) => ({ ...r }));
          for (const ord of orders) {
            out.sort((a, b) => {
              const va = a[ord.col];
              const vb = b[ord.col];
              if (va === vb) return 0;
              if (va === undefined || va === null) return 1;
              if (vb === undefined || vb === null) return -1;
              return ord.ascending ? (va > vb ? 1 : -1) : (va < vb ? 1 : -1);
            });
          }
          if (limitN !== null) out = out.slice(0, limitN);
          return { data: out, error: null };
        }
        if (mode === 'update') {
          const matched = applyFilters(rows);
          for (const m of matched) Object.assign(m, payload);
          return { data: wantsReturn ? matched.map((r) => ({ ...r })) : null, error: null };
        }
        if (mode === 'insert') {
          const items = Array.isArray(payload) ? payload : [payload];
          const inserted = items.map((it) => {
            const copy = { ...it };
            if (copy.id === undefined) copy.id = rows.length + 1;
            rows.push(copy);
            return { ...copy };
          });
          return { data: wantsReturn ? inserted : null, error: null };
        }
        if (mode === 'upsert') {
          const items = Array.isArray(payload) ? payload : [payload];
          const out = [];
          for (const it of items) {
            const existing = rows.find((r) => (
              (it.user_id !== undefined && it.item_id !== undefined && r.user_id === it.user_id && r.item_id === it.item_id)
              || (it.user_id !== undefined && it.slot_index !== undefined && r.user_id === it.user_id && r.slot_index === it.slot_index)
            ));
            if (existing) {
              Object.assign(existing, it);
              out.push({ ...existing });
            } else {
              const copy = { ...it };
              if (copy.id === undefined) copy.id = rows.length + 1;
              rows.push(copy);
              out.push({ ...copy });
            }
          }
          return { data: wantsReturn ? out : null, error: null };
        }
        if (mode === 'delete') {
          const kept = [];
          const removed = [];
          for (const r of rows) {
            if (filters.every((fn) => fn(r))) removed.push(r);
            else kept.push(r);
          }
          state[table] = kept;
          return { data: wantsReturn ? removed : null, error: null };
        }
        return { data: null, error: null };
      };

      const builder = {
        select() {
          if (mode === 'select') return builder;
          wantsReturn = true;
          return builder;
        },
        update(patch) { mode = 'update'; payload = patch; return builder; },
        insert(rowsToAdd) { mode = 'insert'; payload = rowsToAdd; return builder; },
        upsert(rowsToUpsert) { mode = 'upsert'; payload = rowsToUpsert; return builder; },
        delete() { mode = 'delete'; return builder; },
        eq(col, val) { filters.push((r) => r[col] === val); return builder; },
        neq(col, val) { filters.push((r) => r[col] !== val); return builder; },
        gt(col, val) { filters.push((r) => r[col] > val); return builder; },
        gte(col, val) { filters.push((r) => r[col] >= val); return builder; },
        lt(col, val) { filters.push((r) => r[col] < val); return builder; },
        lte(col, val) { filters.push((r) => r[col] <= val); return builder; },
        in(col, vals) { const s = new Set(vals || []); filters.push((r) => s.has(r[col])); return builder; },
        order(col, opts = {}) { orders.push({ col, ascending: opts.ascending !== false }); return builder; },
        limit(n) { limitN = n; return builder; },
        maybeSingle() {
          const res = execute();
          const row = Array.isArray(res.data) ? (res.data[0] || null) : res.data;
          return Promise.resolve({ data: row, error: res.error });
        },
        single() {
          const res = execute();
          const row = Array.isArray(res.data) ? (res.data[0] || null) : res.data;
          return Promise.resolve({ data: row, error: res.error });
        },
        then(resolve, reject) {
          try {
            return Promise.resolve(execute()).then(resolve, reject);
          } catch (err) {
            return Promise.reject(err).then(resolve, reject);
          }
        },
      };
      return builder;
    },
  };
}

test('Step 3.1: computeActiveRoleBuffTotals enforces caps (farm<=75, quanli<=60, explorer<=60, shop<=25, gacha<=20), slots & expiry', () => {
  assert.equal(typeof profileSvc.computeActiveRoleBuffTotals, 'function');
  assert.equal(typeof profileSvc.getUserActiveRoleBuffTotals, 'function');

  const now = new Date('2026-12-07T00:00:00.000Z');
  const futureIso = '2027-01-01T00:00:00.000Z';
  const pastIso = '2026-11-01T00:00:00.000Z';

  // 5 Chí Tôn roles equipped at Lv.100 (5 slots):
  // s1: exp 100, daily 100, farm 35, ql 30, expL 30, pet 40
  // s2: exp 120, ql 25, expL 25, pet 42, gacha 15
  // s3: daily 180, farm 50, ql 45, expL 45, shop 20, gacha 15
  // s4: exp 85, daily 80, ql 40, expL 40, pet 42
  // s5: exp 95, daily 90, farm 50, ql 35, expL 35, pet 35
  // Raw totals from roles:
  //   farm = 35 + 50 + 50 = 135 -> capped at 120
  //   quanli = 30 + 25 + 45 + 40 + 35 = 175 -> capped at 100
  //   explorer = 30 + 25 + 45 + 40 + 35 = 175 -> capped at 100
  //   gacha = 15 + 15 = 30 -> capped at 20
  //   shop = 20 -> 20 (<= 25)
  const all5SupremeRows = v24.CHITON_ROLES.map((r, i) => ({
    role_id: r.role_id,
    role_name: r.name,
    is_permanent: true,
    expires_at: null,
    equipped_slot: i + 1,
  }));
  // Add a duplicate + an expired role + an over-slot role (slot 6 > maxSlots 5)
  all5SupremeRows.push(
    { role_id: v24.CHITON_ROLES[0].role_id, is_permanent: true, equipped_slot: 1 },
    { role_id: '1573186011478102096', is_permanent: false, expires_at: pastIso, equipped_slot: 2 },
    { role_id: '1573186011478102096', is_permanent: false, expires_at: futureIso, equipped_slot: 6 },
  );

  const res100 = profileSvc.computeActiveRoleBuffTotals(all5SupremeRows, 100, now);
  assert.equal(res100.farmLtBonusPct, 75, 'farmLtBonusPct must cap at 75');
  assert.equal(res100.quanliLtBonusPct, 60, 'quanliLtBonusPct must cap at 60');
  assert.equal(res100.explorerLtBonusPct, 60, 'explorerLtBonusPct must cap at 60');
  assert.equal(res100.shopDiscountPct, 20);
  assert.equal(res100.gachaDiscountPct, 20, 'gachaDiscountPct must cap at 20');
  assert.equal(res100.levelExpPct, 50);
  assert.equal(res100.equippedRolesExpPct, 100 + 120 + 85 + 95);
  assert.equal(res100.expBonusPct, 50 + 400);
  assert.equal(res100.dailyLtBonusPct, 50 + 100 + 180 + 80 + 90);
  assert.equal(res100.petPowerBonusPct, 20 + 40 + 42 + 42 + 35);
  assert.equal(res100.equippedRolesFarmLtPct, 75);
  assert.equal(res100.equippedRolesQuanliLtPct, 60);
  assert.equal(res100.equippedRolesExplorerLtPct, 60);
  assert.equal(res100.activeRoles.length, 5);

  // At Lv.10 (maxSlots = 1): only equipped_slot <= 1 counts
  const res10 = profileSvc.computeActiveRoleBuffTotals(all5SupremeRows, 10, now);
  assert.equal(res10.activeRoles.length, 1);
  assert.equal(res10.farmLtBonusPct, 35);
  assert.equal(res10.quanliLtBonusPct, 30);
  assert.equal(res10.explorerLtBonusPct, 30);

  // Expired role excluded, active future role included
  const timedRes = profileSvc.computeActiveRoleBuffTotals([
    { role_id: '1573186011478102096', is_permanent: false, expires_at: pastIso, equipped_slot: 1 }, // expired
    { role_id: '1573186015785521265', is_permanent: false, expires_at: futureIso, equipped_slot: 2 }, // +20% explorer only
  ], 25, now);
  assert.equal(timedRes.activeRoles.length, 1);
  assert.equal(timedRes.farmLtBonusPct, 0);
  assert.equal(timedRes.quanliLtBonusPct, 0);
  assert.equal(timedRes.explorerLtBonusPct, 20);
});

test('Step 3.2: getUserActiveRoleBuffTotals is null-DB mock safe and reads mock DB accurately', async () => {
  const zero = await profileSvc.getUserActiveRoleBuffTotals('757091869183311872', { db: null });
  assert.equal(zero.expBonusPct, 0);
  assert.equal(zero.dailyLtBonusPct, 0);
  assert.equal(zero.farmLtBonusPct, 0);
  assert.equal(zero.quanliLtBonusPct, 0);
  assert.equal(zero.explorerLtBonusPct, 0);
  assert.equal(zero.petPowerBonusPct, 0);
  assert.equal(zero.shopDiscountPct, 0);
  assert.equal(zero.gachaDiscountPct, 0);
  assert.deepEqual(zero.activeRoles, []);

  const mockDb = createInMemSupabaseMock({
    users: [{ user_id: '999000000000000301', level: 60 }],
    user_roles: [
      { user_id: '999000000000000301', role_id: '1579208367602270432', is_equipped: true, is_permanent: true, equipped_slot: 1 }, // farm 50, ql 45, expL 45
      { user_id: '999000000000000301', role_id: '1573186011478102096', is_equipped: true, is_permanent: true, equipped_slot: 2 }, // farm 35, ql 25
      { user_id: '999000000000000301', role_id: '1579208396522135797', is_equipped: false, is_permanent: true, equipped_slot: null }, // unequipped
    ],
  });
  const live = await profileSvc.getUserActiveRoleBuffTotals('999000000000000301', { db: mockDb });
  assert.equal(live.farmLtBonusPct, 75);
  assert.equal(live.quanliLtBonusPct, 60);
  assert.equal(live.explorerLtBonusPct, 45);
  assert.equal(live.activeRoles.length, 2);
});

test('Step 3.3: farmService applies farmLtBonusPct on harvest LT and /exchange LT pack ONLY (consumables unchanged)', async () => {
  assert.equal(typeof farmSvc.__setRoleBuffLoaderForFarm, 'function');
  const uid = '999000000000000302';
  const now = new Date('2026-12-07T12:00:00.000Z');
  const seed = cat.FARM_SEED_BY_ID.seed_linh_thao;
  assert.ok(seed && seed.reward_lt > 0);
  const plantedAt = new Date(now.getTime() - (seed.growth_hours + 2) * 3600000).toISOString();

  const makeMock = (roleRows = []) => createInMemSupabaseMock({
    users: [{
      user_id: uid,
      username: 'FarmTester',
      level: 80,
      linh_thach: 1000,
      farm_essence: 500,
      farm_slots_unlocked: 4,
      farm_yield_starch_active: false,
    }],
    user_farm_plots: [
      { id: 1, user_id: uid, slot_index: 1, plot_type: 'linh_dien', seed_id: seed.seed_id, status: 'ready', planted_at: plantedAt, last_cared_at: plantedAt, care_count: 0 },
      { id: 2, user_id: uid, slot_index: 2, plot_type: 'linh_dien', seed_id: null, status: 'empty', planted_at: null, last_cared_at: null, care_count: 0 },
      { id: 3, user_id: uid, slot_index: 3, plot_type: 'linh_cac', seed_id: null, status: 'empty', planted_at: null, last_cared_at: null, care_count: 0 },
      { id: 4, user_id: uid, slot_index: 4, plot_type: 'linh_cac', seed_id: null, status: 'empty', planted_at: null, last_cared_at: null, care_count: 0 },
    ],
    user_roles: roleRows,
    user_inventory: [],
  });

  try {
    // 1. Harvest with 0% role buff
    farmSvc.__setRoleBuffLoaderForFarm(null);
    const db0 = makeMock([]);
    const h0 = await farmSvc.harvestAllPlots(uid, { supabase: db0, now, rng: () => 0.99 });
    assert.equal(h0.success, true);
    assert.equal(h0.reward_linh_thach, seed.reward_lt);
    assert.equal(h0.reward_essence, seed.reward_essence);

    // 2. Harvest with +50% role farmLtBonusPct (from mocked user_roles table)
    const db50 = makeMock([
      { user_id: uid, role_id: '1579208367602270432', is_equipped: true, is_permanent: true, equipped_slot: 1 }, // +50% farm
    ]);
    const h50 = await farmSvc.harvestAllPlots(uid, { supabase: db50, now, rng: () => 0.99 });
    assert.equal(h50.success, true);
    assert.equal(h50.reward_linh_thach, Math.round(seed.reward_lt * 1.5));
    assert.equal(h50.reward_essence, seed.reward_essence, 'Essence must NOT be multiplied by farmLtBonusPct');

    // 3. Exchange LT pack (exchange_lt_500: 500 LT) — Ver 2.5 Rule 1: flat 500 LT (no role double-dip)
    farmSvc.__setSupabaseMockForFarm(db50);
    const exLt = await farmSvc.buyExchangeItem(uid, 'exchange_lt_500', 1, { now });
    assert.equal(exLt.success, true);
    assert.equal(exLt.reward_linh_thach, 500);

    // 4. Exchange consumable item (enchant_stone: 1 qty) with +50% role buff -> STILL 1 qty (NEVER multiplied!)
    const exItem = await farmSvc.buyExchangeItem(uid, 'enchant_stone', 2, { now });
    assert.equal(exItem.success, true);
    assert.equal(exItem.quantity, 2, 'Consumable exchange quantity must NEVER be multiplied by farmLtBonusPct');
    assert.equal(exItem.inventory_quantity, 2);
  } finally {
    farmSvc.__setSupabaseMockForFarm(undefined);
    farmSvc.__setRoleBuffLoaderForFarm(null);
  }
});

test('Step 3.4: quanliService simulateShopWindowDeterministic & claimShopRevenue apply settle-time roleQuanliLtPct (capped <= 100%)', async () => {
  assert.equal(typeof quanliSvc.__setRoleBuffLoaderForQuanli, 'function');
  const now = new Date('2026-12-07T12:00:00.000Z');
  const sixHoursAgo = new Date(now.getTime() - 6 * 3600000).toISOString();
  const baseShop = {
    shop_id: 101,
    slot_index: 1,
    shop_type: V20_SHOPS[0].shop_id,
    eff_level: 3,
    rep_level: 3,
    cap_level: 3,
    pending_lt: 0,
    pending_visits_count: 0,
    recent_visits: [],
    last_settled_at: sixHoursAgo,
    condition_pct: 100,
    supply_tier: 0,
  };
  const commonCtx = { userId: '999000000000000303', now, activePet: null, staffEntries: [], guestbookSummary: { permanent_rep_bonus_pct: 0 } };

  const sim0 = quanliSvc.simulateShopWindowDeterministic(baseShop, { ...commonCtx, roleQuanliLtPct: 0 });
  const sim40 = quanliSvc.simulateShopWindowDeterministic(baseShop, { ...commonCtx, roleQuanliLtPct: 40 });
  const sim100 = quanliSvc.simulateShopWindowDeterministic(baseShop, { ...commonCtx, roleQuanliLtPct: 100 });
  const sim180 = quanliSvc.simulateShopWindowDeterministic(baseShop, { ...commonCtx, roleQuanliLtPct: 180 });

  assert.ok(sim0.delta_lt > 0, 'Baseline 6h shop simulation must generate LT');
  assert.ok(sim40.delta_lt > sim0.delta_lt, `40% quanli role buff must increase settle LT (${sim40.delta_lt} > ${sim0.delta_lt})`);
  assert.ok(sim100.delta_lt > sim40.delta_lt, `100% quanli role buff must increase settle LT (${sim100.delta_lt} > ${sim40.delta_lt})`);
  assert.equal(sim180.delta_lt, sim100.delta_lt, 'roleQuanliLtPct > 100 must be capped at 100%');

  // Verify claimShopRevenue uses settle-time role buff loader safely in in-memory mode
  try {
    quanliSvc.__resetQuanliTestStore({});
    const uid = '999000000000000304';
    quanliSvc.__seedQuanliTestUser(uid, {
      user: { user_id: uid, username: 'QuanliTester', level: 80, linh_thach: 0 },
      shops: [{ ...baseShop, shop_id: 201, user_id: uid, last_settled_at: sixHoursAgo }],
    });
    quanliSvc.__setRoleBuffLoaderForQuanli(async () => ({ quanliLtBonusPct: 0 }));
    const claim0 = await quanliSvc.claimShopRevenue(uid, null, { now });
    assert.equal(claim0.success, true);

    quanliSvc.__resetQuanliTestStore({});
    quanliSvc.__seedQuanliTestUser(uid, {
      user: { user_id: uid, username: 'QuanliTester', level: 80, linh_thach: 0 },
      shops: [{ ...baseShop, shop_id: 201, user_id: uid, last_settled_at: sixHoursAgo }],
    });
    quanliSvc.__setRoleBuffLoaderForQuanli(async () => ({ quanliLtBonusPct: 50 }));
    const claim50 = await quanliSvc.claimShopRevenue(uid, null, { now });
    assert.equal(claim50.success, true);
    assert.ok(claim50.claimed_lt > claim0.claimed_lt, `claimShopRevenue with +50% role must earn more LT (${claim50.claimed_lt} > ${claim0.claimed_lt})`);
  } finally {
    quanliSvc.__setRoleBuffLoaderForQuanli(null);
    quanliSvc.__resetQuanliTestStore(null);
  }
});

test('Step 3.5: explorerService claimExpedition applies additive roleExplorerLtPct and preserves adminOv.custom_lt', async () => {
  assert.equal(typeof explorerSvc.__setRoleBuffLoaderForExplorer, 'function');
  const uid = '999000000000000305';
  const now = new Date('2026-12-07T12:00:00.000Z');
  const endedAt = new Date(now.getTime() - 60000).toISOString();
  const startedAt = new Date(now.getTime() - 4 * 3600000).toISOString();

  const makeExpDb = (outcomeJson = null) => createInMemSupabaseMock({
    users: [{ user_id: uid, username: 'ExpTester', level: 80, linh_thach: 500, avatar_frame: null, background_url: null }],
    user_pets: [{ pet_id: 901, user_id: uid, pet_name: 'Foxie', pet_type: 'starter_rock', status: 'exploring' }],
    explorer_expeditions: [{
      expedition_id: 701,
      user_id: uid,
      status: 'active',
      map_id: 'linh_khue_thao_nguyen',
      duration_hours: 3,
      pet_id: 901,
      pet_type: 'starter_rock',
      pet_name: 'Foxie',
      pet_power: 50000,
      map_power: 10000,
      food_item_id: null,
      locked_equip_ids: [],
      locked_domain_ids: [],
      started_at: startedAt,
      ends_at: endedAt,
      outcome_json: outcomeJson,
    }],
    user_inventory: [],
    explorer_dropped_equips: [],
  });

  const fixedRng = () => 0.5;
  try {
    // 1. Baseline 0% explorer role buff
    explorerSvc.__setSupabaseMockForExplorer(makeExpDb());
    explorerSvc.__setRoleBuffLoaderForExplorer(async () => ({ explorerLtBonusPct: 0 }));
    const res0 = await explorerSvc.claimExpedition(uid, { now, rng: fixedRng, forceOutcome: 'survive' });
    assert.equal(res0.success, true);
    assert.ok(res0.outcome?.earnedLt > 0);

    // 2. +40% explorer role buff -> exact +40% additive increase (no other bonuses active)
    explorerSvc.__setSupabaseMockForExplorer(makeExpDb());
    explorerSvc.__setRoleBuffLoaderForExplorer(async () => ({ explorerLtBonusPct: 40 }));
    const res40 = await explorerSvc.claimExpedition(uid, { now, rng: fixedRng, forceOutcome: 'survive' });
    assert.equal(res40.success, true);
    assert.equal(res40.outcome.earnedLt, Math.round(res0.outcome.earnedLt * 1.4));

    // 3. adminOv.custom_lt override MUST remain exact even with +40% explorer role buff
    explorerSvc.__setSupabaseMockForExplorer(makeExpDb({ admin_override: { custom_lt: 777 } }));
    const resCustom = await explorerSvc.claimExpedition(uid, { now, rng: fixedRng, forceOutcome: 'survive' });
    assert.equal(resCustom.success, true);
    assert.equal(resCustom.outcome.earnedLt, 777);
  } finally {
    explorerSvc.__setSupabaseMockForExplorer(undefined);
    explorerSvc.__setRoleBuffLoaderForExplorer(null);
  }
});

test('Step 3.6: /buff (getUserExpBoostSummary) returns role_farm_lt_pct, role_quanli_lt_pct, role_explorer_lt_pct with 0 Unicode emojis & 0 2-level nesting', async () => {
  const uid = '999000000000000306';
  const now = new Date('2026-12-07T12:00:00.000Z');
  const summary = await expSvc.getUserExpBoostSummary(uid, {
    now,
    user: {
      user_id: uid,
      username: 'BuffTester',
      level: 80,
      exp: 1000,
      streak: 10,
      clan_id: null,
      marry_user_id: null,
      avatar_frame: null,
      background_url: null,
    },
    equippedRoles: [
      { role_id: '1579208334693634285', is_permanent: true, equipped_slot: 1 }, // Chí Tôn #1: farm 35, ql 30, expL 30, pet 40
      { role_id: '1579208367602270432', is_permanent: true, equipped_slot: 2 }, // Chí Tôn #3: farm 50, ql 45, expL 45, shop 20, gacha 15
    ],
    skipExternalDb: true,
  });

  assert.equal(summary.success, true);
  assert.equal(summary.buff_summary.role_farm_lt_pct, 75);
  assert.equal(summary.buff_summary.role_quanli_lt_pct, 60);
  assert.equal(summary.buff_summary.role_explorer_lt_pct, 60);
  assert.ok(summary.description.includes('LT Nông Trại (`/farm`): **+75%**'));
  assert.ok(summary.description.includes('LT Phố (`/quanli`): **+60%**'));
  assert.ok(summary.description.includes('LT Viễn Chinh (`/explorer`): **+60%**'));

  // STRICT Discord Embed Formatting Guardrail: 0 Unicode emojis & 0 2-level nesting
  assertNoUnicodeEmoji(summary.title, '/buff:title');
  assertNoUnicodeEmoji(summary.description, '/buff:description');
  assert.equal(/\u00A0{3,}↳|\s{4,}↳/.test(summary.description), false, '/buff description must have ZERO 2-level ↳ nesting');
});

// =========================================================================
// STEP 4: Gacha 0.03% Chí Tôn, /dismantle Values & Batch Protection, /shop_dacbiet Box & /use Opening
// =========================================================================

test('Step 4.1: rollRoleSupremeDurationTier distribution (5% perm / 20% 90d / 30% 60d / 45% 30d, ZERO 7d)', () => {
  assert.equal(typeof economySvc.rollRoleSupremeDurationTier, 'function');

  // Exact boundary checks
  assert.equal(economySvc.rollRoleSupremeDurationTier(() => 0.0).key, 'permanent');
  assert.equal(economySvc.rollRoleSupremeDurationTier(() => 0.0499).key, 'permanent');
  assert.equal(economySvc.rollRoleSupremeDurationTier(() => 0.05).key, '90d');
  assert.equal(economySvc.rollRoleSupremeDurationTier(() => 0.2499).key, '90d');
  assert.equal(economySvc.rollRoleSupremeDurationTier(() => 0.25).key, '60d');
  assert.equal(economySvc.rollRoleSupremeDurationTier(() => 0.5499).key, '60d');
  assert.equal(economySvc.rollRoleSupremeDurationTier(() => 0.55).key, '30d');
  assert.equal(economySvc.rollRoleSupremeDurationTier(() => 0.9999).key, '30d');

  // 10,000-grid sweep: ZERO 7d, exact expected shares
  const counts = { permanent: 0, '90d': 0, '60d': 0, '30d': 0 };
  const N = 10000;
  for (let i = 0; i < N; i += 1) {
    const u = (i + 0.5) / N;
    const tier = economySvc.rollRoleSupremeDurationTier(() => u);
    assert.notEqual(tier.key, '7d', 'Chí Tôn duration MUST NEVER return 7d');
    assert.ok(Object.prototype.hasOwnProperty.call(counts, tier.key), `Unexpected tier key: ${tier.key}`);
    counts[tier.key] += 1;
  }
  assert.equal(counts.permanent, 500);
  assert.equal(counts['90d'], 2000);
  assert.equal(counts['60d'], 3000);
  assert.equal(counts['30d'], 4500);
});

test('Step 4.2: rollGacha & autoRollGacha hit 0.03% Chí Tôn (never 7d, never auto-sold, dup perm 600 LT + 5 stones)', async () => {
  assert.equal(typeof economySvc.__setSupabaseMockForEconomy, 'function');
  const uid = '999000000000000401';
  const chitonIds = new Set(v24.CHITON_ROLES.map((r) => r.role_id));
  const mythicIds = new Set(v24.SUPREME_ROLES.map((r) => r.role_id));

  const seqRng = (vals) => {
    let idx = 0;
    return () => {
      const v = vals[Math.min(idx, vals.length - 1)];
      idx += 1;
      return v;
    };
  };

  try {
    // 1. rollGacha wantUnique=true (0.0001 < 0.0003) -> CHITON_ROLES, 30d duration (rng=0.8), NOT auto-sold even with autosellOverride='all'
    const db1 = createInMemSupabaseMock({
      users: [{ user_id: uid, username: 'SupremeRoller', level: 80, linh_thach: 5000, autosell_config: { common: true, rare: true, epic: true, keep_new: false }, gacha_pity: {} }],
      user_roles: [],
      user_inventory: [],
    });
    economySvc.__setSupabaseMockForEconomy(db1);

    const resSup = await economySvc.rollGacha(uid, {
      pool: 'role',
      count: 1,
      skipDarkHand: true,
      autosellOverride: { common: true, rare: true, epic: true, mythic: true, supreme: true, keep_new: false },
      rng: seqRng([0.0001, 0.0, 0.8]), // rarity (<0.03% -> wantUnique), picked index 0, duration 0.8 -> 30d
    });
    assert.equal(resSup.success, true);
    assert.equal(resSup.autosell_count, 0, 'Chí Tôn role must NEVER be auto-sold');
    assert.equal(resSup.results.length, 1);
    const hit = resSup.results[0];
    assert.equal(hit.kind, 'new_role');
    assert.equal(hit.rarity_key, 'supreme');
    assert.ok(chitonIds.has(hit.role_id), `Expected Chí Tôn role_id, got ${hit.role_id}`);
    assert.equal(hit.duration, '30d');
    assert.equal(hit.duration_days, 30);
    assert.notEqual(hit.duration, '7d');
    assertNoUnicodeEmoji(hit.emoji, 'rollGacha:supreme:emoji');
    assertNoUnicodeEmoji(resSup.message, 'rollGacha:supreme:message');

    // 2. rollGacha wantUnique=false (0.001 -> mythic non-unique) -> SUPREME_ROLES (mythic), NEVER CHITON_ROLES
    const resMythic = await economySvc.rollGacha(uid, {
      pool: 'role',
      count: 1,
      skipDarkHand: true,
      rng: seqRng([0.001, 0.0, 0.8]), // 0.1% is between 0.03% and 0.60% -> mythic non-unique
    });
    assert.equal(resMythic.success, true);
    assert.equal(resMythic.results[0].rarity_key, 'mythic');
    assert.ok(mythicIds.has(resMythic.results[0].role_id), 'Non-unique mythic roll must pick from SUPREME_ROLES');
    assert.equal(chitonIds.has(resMythic.results[0].role_id), false);

    // 3. Duplicate permanent Chí Tôn refund: 2000 LT + 5 pet_star_stone (Ver 2.5 Rule 3)
    const sup0 = v24.CHITON_ROLES[0];
    const dbDup = createInMemSupabaseMock({
      users: [{ user_id: uid, username: 'SupremeDup', level: 80, linh_thach: 1000, gacha_pity: {} }],
      user_roles: [{ id: 1, user_id: uid, role_id: sup0.role_id, role_name: sup0.name, is_permanent: true, expires_at: null, is_equipped: true, equipped_slot: 1 }],
      user_inventory: [],
    });
    economySvc.__setSupabaseMockForEconomy(dbDup);

    const resDup = await economySvc.rollGacha(uid, {
      pool: 'role',
      count: 1,
      skipDarkHand: true,
      rng: seqRng([0.0001, 0.0, 0.01]), // wantUnique, index 0 (sup0), permanent
    });
    assert.equal(resDup.success, true);
    assert.equal(resDup.results[0].kind, 'duplicate_role_refund');
    assert.equal(resDup.results[0].rarity_key, 'supreme');
    assert.equal(resDup.refund_linh_thach, 2000);
    assert.equal(resDup.bonus_star_stones, 5);
    const stoneRow = dbDup.state.user_inventory.find((r) => r.user_id === uid && r.item_id === 'pet_star_stone');
    assert.equal(Number(stoneRow?.quantity || 0), 5, 'Duplicate permanent Chí Tôn must grant 5 pet_star_stone');

    // 4. autoRollGacha on pool:'role' hitting 0.03% Chí Tôn via real rollGacha batch
    economySvc.clearAutoRollCooldownForTest();
    const dbAuto = createInMemSupabaseMock({
      users: [{ user_id: uid, username: 'SupremeAuto', level: 80, linh_thach: 50000, gacha_pity: {} }],
      user_roles: [],
      user_inventory: [],
    });
    economySvc.__setSupabaseMockForEconomy(dbAuto);

    const autoRes = await economySvc.autoRollGacha(uid, {
      pool: 'role',
      target: 'mythic',
      maxRolls: 10,
      skipCooldown: true,
      autosellPreset: 'all',
      rng: seqRng([0.0001, 0.2, 0.01]), // wantUnique -> CHITON_ROLES[1], permanent
    });
    assert.equal(autoRes.success, true);
    assert.equal(autoRes.target_hit, true);
    assert.ok(dbAuto.state.user_roles.some((r) => chitonIds.has(r.role_id)), 'autoRollGacha must save Chí Tôn role to user_roles');
  } finally {
    economySvc.__setSupabaseMockForEconomy(undefined);
  }
});

test('Step 4.3: GACHA_DISMANTLE_VALUES.role.supreme (600/320/180/90) & batch dismantle skips supreme', async () => {
  assert.equal(invSvc.GACHA_DISMANTLE_VALUES.role.permanent.supreme, 600);
  assert.equal(invSvc.GACHA_DISMANTLE_VALUES.role.timed_60d.supreme, 320);
  assert.equal(invSvc.GACHA_DISMANTLE_VALUES.role.timed_30d.supreme, 180);
  assert.equal(invSvc.GACHA_DISMANTLE_VALUES.role.timed_7d.supreme, 90);

  assert.equal(invSvc.getGachaDismantleValue('role', 'supreme', { isPermanent: true }), 600);
  assert.equal(invSvc.getGachaDismantleValue('role', 'supreme', { isPermanent: false, remDays: 60 }), 320);
  assert.equal(invSvc.getGachaDismantleValue('role', 'supreme', { isPermanent: false, remDays: 90 }), 320);
  assert.equal(invSvc.getGachaDismantleValue('role', 'supreme', { isPermanent: false, remDays: 30 }), 180);
  assert.equal(invSvc.getGachaDismantleValue('role', 'supreme', { isPermanent: false, remDays: 7 }), 90);

  const uid = '999000000000000402';
  const now = new Date('2026-12-07T12:00:00.000Z');
  const exp30d = new Date(now.getTime() + 30 * 86400000).toISOString();
  const sup0 = v24.CHITON_ROLES[0];
  const sup1 = v24.CHITON_ROLES[1];
  const common0 = v24.SHOP_ROLE_PACKAGES[0];

  try {
    // Batch dismantle with mixed common + supreme -> dismantles common ONLY, skips supreme!
    const dbBatch = createInMemSupabaseMock({
      users: [{ user_id: uid, username: 'DismantleTester', level: 80, linh_thach: 100 }],
      user_roles: [
        { id: 1, user_id: uid, role_id: common0.role_id, role_name: common0.name, is_permanent: true, expires_at: null, is_equipped: false, source: 'gacha', paid_price: 0 },
        { id: 2, user_id: uid, role_id: sup0.role_id, role_name: sup0.name, is_permanent: false, expires_at: exp30d, is_equipped: false, source: 'gacha', paid_price: 0 },
        { id: 3, user_id: uid, role_id: sup1.role_id, role_name: sup1.name, is_permanent: true, expires_at: null, is_equipped: false, source: 'gacha', paid_price: 0 },
      ],
      user_team_tower: [],
    });
    invSvc.__setSupabaseMockForInventory(dbBatch);

    const mixedRes = await invSvc.dismantleTarget(uid, {
      category: 'role',
      targetId: `${common0.role_id},${sup0.role_id}`,
      now,
    });
    assert.equal(mixedRes.success, true);
    assert.equal(mixedRes.dismantled_count, 1);
    assert.equal(mixedRes.skipped_supreme_count, 1);
    assert.equal(mixedRes.refund_linh_thach, 10); // common permanent = 10
    assert.ok(dbBatch.state.user_roles.some((r) => r.role_id === sup0.role_id), 'Supreme role must remain untouched after mixed batch dismantle');

    // Batch dismantle of ONLY supreme roles -> rejected cleanly with 400 SUPREME_ROLES_PROTECTED_IN_BATCH
    const supOnlyBatch = await invSvc.dismantleTarget(uid, {
      category: 'role',
      targetId: `${sup0.role_id},${sup1.role_id}`,
      now,
    });
    assert.equal(supOnlyBatch.success, false);
    assert.equal(supOnlyBatch.status, 400);
    assert.equal(supOnlyBatch.error, 'SUPREME_ROLES_PROTECTED_IN_BATCH');
    assert.equal(dbBatch.state.user_roles.length, 2);

    // Explicit single-target dismantle of an unequipped timed 30d supreme role -> refunds 180 LT
    const singleRes = await invSvc.dismantleTarget(uid, {
      category: 'role',
      targetId: sup0.role_id,
      now,
    });
    assert.equal(singleRes.success, true);
    assert.equal(singleRes.refund_linh_thach, 180);
  } finally {
    invSvc.__setSupabaseMockForInventory(undefined);
  }
});

test('Step 4.4: /shop_dacbiet supreme_role_box_30d (120 TT, 1/week, blocks 400 ALL_SUPREME_ROLES_PERMANENT with 0 TT deducted)', async () => {
  const boxEntry = specialShopSvc.SPECIAL_SHOP_BY_ID.supreme_role_box_30d;
  assert.ok(boxEntry, 'supreme_role_box_30d missing from SPECIAL_SHOP_CATALOG');
  assert.equal(boxEntry.price_tt, 120);
  assert.equal(boxEntry.weekly_limit, 1);
  assert.equal(boxEntry.category, 'consumable');
  assertNoUnicodeEmoji(boxEntry.name, 'specialShop:supreme_role_box_30d:name');
  assertNoUnicodeEmoji(boxEntry.description, 'specialShop:supreme_role_box_30d:desc');

  const sunOpen = new Date('2026-12-06T03:00:00.000Z'); // Sunday 10:00 UTC+7
  const uidNormal = '999000000000000403';
  const uidAllPerm = '999000000000000404';
  const uidFourPerm = '999000000000000405';

  try {
    specialShopSvc.__resetSpecialShopTestStore({
      [uidNormal]: { red_gold_crystals: 300, roles: [] },
      [uidAllPerm]: {
        red_gold_crystals: 300,
        roles: v24.CHITON_ROLES.map((r) => ({ role_id: r.role_id, is_permanent: true })),
      },
      [uidFourPerm]: {
        red_gold_crystals: 200,
        roles: [
          ...v24.CHITON_ROLES.slice(0, 4).map((r) => ({ role_id: r.role_id, is_permanent: true })),
          { role_id: v24.CHITON_ROLES[4].role_id, is_permanent: false, expires_at: '2027-01-01T00:00:00.000Z' },
        ],
      },
    });

    // 1. Normal buy succeeds (120 TT deducted, 1 box in inventory), 2nd buy same week blocked
    const buy1 = await specialShopSvc.buySpecialShopItem(uidNormal, 'supreme_role_box_30d', 1, { now: sunOpen });
    assert.equal(buy1.success, true);
    assert.equal(buy1.cost_tt, 120);
    assert.equal(buy1.red_gold_crystals, 180);
    assert.equal(specialShopSvc.__getSpecialShopTestState(uidNormal).inventory.supreme_role_box_30d, 1);

    const buy2 = await specialShopSvc.buySpecialShopItem(uidNormal, 'supreme_role_box_30d', 1, { now: sunOpen });
    assert.equal(buy2.success, false);
    assert.equal(buy2.error, 'WEEKLY_LIMIT_REACHED');

    // 2. All 5/5 permanent Chí Tôn -> rejected 400 ALL_SUPREME_ROLES_PERMANENT with 0 TT deducted
    const blockAll = await specialShopSvc.buySpecialShopItem(uidAllPerm, 'supreme_role_box_30d', 1, { now: sunOpen });
    assert.equal(blockAll.success, false);
    assert.equal(blockAll.status, 400);
    assert.equal(blockAll.error, 'ALL_SUPREME_ROLES_PERMANENT');
    assert.equal(specialShopSvc.__getSpecialShopTestState(uidAllPerm).user.red_gold_crystals, 300, '0 TT may be deducted on ALL_SUPREME_ROLES_PERMANENT');
    assert.equal(Number(specialShopSvc.__getSpecialShopTestState(uidAllPerm).inventory.supreme_role_box_30d || 0), 0);

    // 3. 4 permanent + 1 timed -> allowed!
    const buy4 = await specialShopSvc.buySpecialShopItem(uidFourPerm, 'supreme_role_box_30d', 1, { now: sunOpen });
    assert.equal(buy4.success, true);
    assert.equal(buy4.red_gold_crystals, 80);
  } finally {
    specialShopSvc.__resetSpecialShopTestStore(null);
  }
});

test('Step 4.5: /use supreme_role_box_30d prefers unowned, adds +30d with is_equipped=false on new row, and blocks all-5-permanent without consuming box', async () => {
  assert.equal(useSvc.USABLE_ITEM_IDS.has('supreme_role_box_30d'), true);
  assert.equal(useSvc.normalizeUseItemId('supreme_role_box_30d'), 'supreme_role_box_30d');
  assert.equal(useSvc.normalizeUseItemId('« Hộp Role Chí Tôn (30 Ngày) »'), 'supreme_role_box_30d');

  const now = new Date('2026-12-07T12:00:00.000Z');
  const uid1 = '999000000000000406';
  const uid2 = '999000000000000407';
  const uid3 = '999000000000000408';

  try {
    // Case 1: 3 permanent + 1 active timed + 1 unowned (CHITON_ROLES[4]) -> MUST pick CHITON_ROLES[4], insert with is_equipped=false
    const unownedRole = v24.CHITON_ROLES[4];
    const db1 = createInMemSupabaseMock({
      user_inventory: [{ id: 1, user_id: uid1, item_id: 'supreme_role_box_30d', category: 'consumable', quantity: 2 }],
      user_roles: [
        ...v24.CHITON_ROLES.slice(0, 3).map((r, i) => ({
          id: i + 1, user_id: uid1, role_id: r.role_id, role_name: r.name, is_permanent: true, expires_at: null, is_equipped: false,
        })),
        {
          id: 4,
          user_id: uid1,
          role_id: v24.CHITON_ROLES[3].role_id,
          role_name: v24.CHITON_ROLES[3].name,
          is_permanent: false,
          expires_at: new Date(now.getTime() + 10 * 86400000).toISOString(),
          is_equipped: false,
        },
      ],
    });
    useSvc.__setSupabaseMockForUse(db1);

    const openNew = await useSvc.useConsumableItem(uid1, { itemId: 'supreme_role_box_30d' }, { now, rng: () => 0.0 });
    assert.equal(openNew.success, true);
    assert.equal(openNew.role_id, unownedRole.role_id, 'Must prefer completely unowned Chí Tôn role');
    assert.equal(openNew.is_equipped, false, 'Newly inserted role from /use MUST have is_equipped: false');
    assert.equal(openNew.added_days, 30);
    assert.ok(openNew.message.includes('/roles'), 'Must instruct user to open /roles to equip on Discord');
    assertNoUnicodeEmoji(openNew.title, 'use:supreme_role_box_30d:title');
    assertNoUnicodeEmoji(openNew.message, 'use:supreme_role_box_30d:message');
    const insertedRow = db1.state.user_roles.find((r) => r.role_id === unownedRole.role_id);
    assert.ok(insertedRow);
    assert.equal(insertedRow.is_equipped, false);
    assert.equal(insertedRow.equipped_slot, null);
    assert.equal(insertedRow.is_permanent, false);
    assert.equal(new Date(insertedRow.expires_at).getTime(), now.getTime() + 30 * 86400000);
    assert.equal(db1.state.user_inventory[0].quantity, 1, 'Must consume exactly 1 box');

    // Case 2: All 5 owned (4 permanent + 1 active timed equipped at slot 2) -> extends +30d & preserves is_equipped: true
    const timedRole = v24.CHITON_ROLES[3];
    const origExpMs = now.getTime() + 10 * 86400000;
    const db2 = createInMemSupabaseMock({
      user_inventory: [{ id: 1, user_id: uid2, item_id: 'supreme_role_box_30d', category: 'consumable', quantity: 1 }],
      user_roles: [
        ...v24.CHITON_ROLES.filter((r) => r.role_id !== timedRole.role_id).map((r, i) => ({
          id: i + 1, user_id: uid2, role_id: r.role_id, role_name: r.name, is_permanent: true, expires_at: null, is_equipped: false,
        })),
        {
          id: 5,
          user_id: uid2,
          role_id: timedRole.role_id,
          role_name: timedRole.name,
          is_permanent: false,
          expires_at: new Date(origExpMs).toISOString(),
          is_equipped: true,
          equipped_slot: 2,
        },
      ],
    });
    useSvc.__setSupabaseMockForUse(db2);

    const openExt = await useSvc.useConsumableItem(uid2, { itemId: 'supreme_role_box_30d' }, { now, rng: () => 0.0 });
    assert.equal(openExt.success, true);
    assert.equal(openExt.role_id, timedRole.role_id);
    assert.equal(openExt.is_equipped, true, 'Must preserve existing is_equipped when extending timed role');
    const extRow = db2.state.user_roles.find((r) => r.role_id === timedRole.role_id);
    assert.equal(extRow.is_equipped, true);
    assert.equal(extRow.equipped_slot, 2);
    assert.equal(new Date(extRow.expires_at).getTime(), origExpMs + 30 * 86400000);

    // Case 3: All 5/5 Chí Tôn permanent -> rejects 400 ALL_SUPREME_ROLES_PERMANENT WITHOUT consuming box!
    const db3 = createInMemSupabaseMock({
      user_inventory: [{ id: 1, user_id: uid3, item_id: 'supreme_role_box_30d', category: 'consumable', quantity: 2 }],
      user_roles: v24.CHITON_ROLES.map((r, i) => ({
        id: i + 1, user_id: uid3, role_id: r.role_id, role_name: r.name, is_permanent: true, expires_at: null, is_equipped: false,
      })),
    });
    useSvc.__setSupabaseMockForUse(db3);

    const openBlocked = await useSvc.useConsumableItem(uid3, { itemId: 'supreme_role_box_30d' }, { now });
    assert.equal(openBlocked.success, false);
    assert.equal(openBlocked.status, 400);
    assert.equal(openBlocked.error, 'ALL_SUPREME_ROLES_PERMANENT');
    assert.equal(db3.state.user_inventory[0].quantity, 2, 'Box MUST NOT be consumed when ALL_SUPREME_ROLES_PERMANENT');
  } finally {
    useSvc.__setSupabaseMockForUse(undefined);
  }
});

// =========================================================================
// STEP 5: /roles Hub Backend, Quick Equip/Unequip & 2:1 Same-Tier Role Day Conversion
// =========================================================================

test('Step 5.1: formatDurationDaysHours, getConvertibleSourceRoles & getEligibleSameTierTargets helpers', () => {
  const { DAY_MS, MIN_CONVERT_SOURCE_DAYS, MIN_KEEP_DAYS } = roleConvertSvc;
  assert.equal(DAY_MS, 86400000);
  assert.equal(MIN_CONVERT_SOURCE_DAYS, 14);
  assert.equal(MIN_KEEP_DAYS, 1);

  assert.equal(roleConvertSvc.formatDurationDaysHours(45 * DAY_MS), '45 ngày');
  assert.equal(roleConvertSvc.formatDurationDaysHours(648000000), '7 ngày 12 giờ'); // 15d / 2 exact
  assert.equal(roleConvertSvc.formatDurationDaysHours(14 * 3600000), '14 giờ');
  assert.equal(roleConvertSvc.formatDurationDaysHours(0), '0 giờ');

  const now = new Date('2026-12-07T12:00:00.000Z');
  const nowMs = now.getTime();
  const epicA = '1573577811786993756'; // Bát Hoang Phá Quân Chiến Thần (epic)
  const epicB = '1573577799539892314'; // Cửu Tiêu Lôi Đình Bá Chủ (epic)
  const epicC = '1573577805286080523'; // Thái Hư Tuyệt Ảnh Chân Quân (epic)
  const mythicA = '1573185998857183253'; // Cửu Vĩ Thiên Hồ Thần Chủ (mythic)
  const commonA = v24.SHOP_ROLE_PACKAGES[0].role_id;
  const levelRoleId = cat.LEVEL_ROLE_MILESTONES[0].roleId;

  const sampleRoles = [
    { id: 1, role_id: levelRoleId, is_permanent: false, expires_at: new Date(nowMs + 90 * DAY_MS).toISOString() }, // Level role -> excluded
    { id: 2, role_id: epicA, is_permanent: false, expires_at: new Date(nowMs + 60 * DAY_MS).toISOString(), is_equipped: true, equipped_slot: 1 },
    { id: 3, role_id: epicB, is_permanent: true, expires_at: null, is_equipped: false }, // Permanent -> excluded
    { id: 4, role_id: epicC, is_permanent: false, expires_at: new Date(nowMs + 13 * DAY_MS).toISOString() }, // < 14d -> excluded
    { id: 5, role_id: mythicA, is_permanent: false, expires_at: new Date(nowMs + 30 * DAY_MS).toISOString() },
    { id: 6, role_id: commonA, is_permanent: false, expires_at: new Date(nowMs + 180 * DAY_MS).toISOString() },
  ];

  const convertible = roleConvertSvc.getConvertibleSourceRoles(sampleRoles, now);
  assert.deepEqual(
    convertible.map((r) => r.role_id),
    [mythicA, epicA, commonA],
    'Must exclude level/permanent/<14d roles and sort by rarity desc then remMs desc',
  );

  // Eligible same-tier targets for epicA: 12 epic - 1 source (epicA) - 1 permanent owned (epicB) = 10
  const epicTargets = roleConvertSvc.getEligibleSameTierTargets(epicA, sampleRoles, now);
  assert.equal(epicTargets.length, 10);
  assert.equal(epicTargets.some((t) => t.role_id === epicA), false);
  assert.equal(epicTargets.some((t) => t.role_id === epicB), false);
  assert.equal(epicTargets.every((t) => t.rarity_key === 'epic'), true);

  // Eligible same-tier targets for commonA (24 common roles): 23 <= 24 (fits 1 single Discord Select Menu)
  const commonTargets = roleConvertSvc.getEligibleSameTierTargets(commonA, sampleRoles, now);
  assert.equal(commonTargets.length, 23);
  assert.ok(commonTargets.length <= 24);
});

test('Step 5.2: convertSameTierRoleDays & previewSameTierRoleConversion enforce all hard guards with ZERO DB writes on rejection', async () => {
  const { DAY_MS } = roleConvertSvc;
  const uid = '999000000000000501';
  const now = new Date('2026-12-07T12:00:00.000Z');
  const nowMs = now.getTime();

  const epicSrc = '1573577811786993756'; // Bát Hoang Phá Quân Chiến Thần (epic)
  const epicTgtPerm = '1573577799539892314'; // Cửu Tiêu Lôi Đình Bá Chủ (epic)
  const epicShort = '1573577805286080523'; // Thái Hư Tuyệt Ảnh Chân Quân (epic)
  const epicTargetOpen = '1573577808867762186'; // Thiên Kim Vạn Bảo Các Chủ (epic)
  const mythicOther = '1573185998857183253'; // mythic

  const makeMockWithGuard = () => createInMemSupabaseMock({
    users: [{ user_id: uid, username: 'GuardTester', level: 80 }],
    user_roles: [
      { id: 1, user_id: uid, role_id: epicSrc, role_name: '« Bát Hoang Phá Quân Chiến Thần »', is_permanent: false, expires_at: new Date(nowMs + 40 * DAY_MS).toISOString(), is_equipped: false },
      { id: 2, user_id: uid, role_id: epicTgtPerm, role_name: '« Cửu Tiêu Lôi Đình Bá Chủ »', is_permanent: true, expires_at: null, is_equipped: false },
      { id: 3, user_id: uid, role_id: epicShort, role_name: '« Thái Hư Tuyệt Ảnh Chân Quân »', is_permanent: false, expires_at: new Date(nowMs + 13 * DAY_MS).toISOString(), is_equipped: false },
    ],
  });

  try {
    const db = makeMockWithGuard();
    const snapshotBefore = JSON.stringify(db.state.user_roles);
    roleConvertSvc.__setSupabaseMockForRoleConvert(db);

    // 1. Permanent source -> 400 SOURCE_PERMANENT_FORBIDDEN
    const permSrc = await roleConvertSvc.convertSameTierRoleDays(uid, { sourceRoleId: epicTgtPerm, targetRoleId: epicTargetOpen, mode: 'half', now });
    assert.equal(permSrc.success, false);
    assert.equal(permSrc.status, 400);
    assert.equal(permSrc.error, 'SOURCE_PERMANENT_FORBIDDEN');

    // 2. Permanent target -> 400 TARGET_ALREADY_PERMANENT
    const permTgt = await roleConvertSvc.convertSameTierRoleDays(uid, { sourceRoleId: epicSrc, targetRoleId: epicTgtPerm, mode: '30d', now });
    assert.equal(permTgt.success, false);
    assert.equal(permTgt.status, 400);
    assert.equal(permTgt.error, 'TARGET_ALREADY_PERMANENT');

    // 3. Cross-tier -> 400 TIER_MISMATCH
    const crossTier = await roleConvertSvc.convertSameTierRoleDays(uid, { sourceRoleId: epicSrc, targetRoleId: mythicOther, mode: 'half', now });
    assert.equal(crossTier.success, false);
    assert.equal(crossTier.status, 400);
    assert.equal(crossTier.error, 'TIER_MISMATCH');

    // 4. Source < 14d -> 400 SOURCE_DURATION_TOO_SHORT
    const tooShort = await roleConvertSvc.convertSameTierRoleDays(uid, { sourceRoleId: epicShort, targetRoleId: epicTargetOpen, mode: 'half', now });
    assert.equal(tooShort.success, false);
    assert.equal(tooShort.status, 400);
    assert.equal(tooShort.error, 'SOURCE_DURATION_TOO_SHORT');

    // 5. Same role -> 400 SAME_ROLE_FORBIDDEN
    const sameRole = await roleConvertSvc.convertSameTierRoleDays(uid, { sourceRoleId: epicSrc, targetRoleId: epicSrc, mode: 'half', now });
    assert.equal(sameRole.success, false);
    assert.equal(sameRole.status, 400);
    assert.equal(sameRole.error, 'SAME_ROLE_FORBIDDEN');

    // 6. Preset 60d when only 40d left -> 400 INSUFFICIENT_REMAINING_DAYS
    const overCut = await roleConvertSvc.convertSameTierRoleDays(uid, { sourceRoleId: epicSrc, targetRoleId: epicTargetOpen, mode: '60d', now });
    assert.equal(overCut.success, false);
    assert.equal(overCut.status, 400);
    assert.equal(overCut.error, 'INSUFFICIENT_REMAINING_DAYS');

    // 7. Custom 40d when 40d left (leaves 0d < 1d min keep) -> 400 INSUFFICIENT_REMAINING_DAYS
    const customNoKeep = await roleConvertSvc.convertSameTierRoleDays(uid, { sourceRoleId: epicSrc, targetRoleId: epicTargetOpen, mode: 'custom', customDays: 40, now });
    assert.equal(customNoKeep.success, false);
    assert.equal(customNoKeep.status, 400);
    assert.equal(customNoKeep.error, 'INSUFFICIENT_REMAINING_DAYS');

    // 8. Custom < 14d -> 400 INVALID_CUSTOM_DAYS
    const customSmall = await roleConvertSvc.convertSameTierRoleDays(uid, { sourceRoleId: epicSrc, targetRoleId: epicTargetOpen, mode: 'custom', customDays: 10, now });
    assert.equal(customSmall.success, false);
    assert.equal(customSmall.status, 400);
    assert.equal(customSmall.error, 'INVALID_CUSTOM_DAYS');

    // ZERO DB writes occurred across all 8 rejected calls!
    assert.equal(JSON.stringify(db.state.user_roles), snapshotBefore, 'Rejected conversions MUST perform ZERO DB writes');

    // Preview on valid pair (40d remaining): 30d allowed, 60d/90d false, half & all true
    const preview = await roleConvertSvc.previewSameTierRoleConversion(uid, { sourceRoleId: epicSrc, targetRoleId: epicTargetOpen, now });
    assert.equal(preview.success, true);
    assert.equal(preview.can_cut_30d, 'true');
    assert.equal(preview.can_cut_60d, 'false');
    assert.equal(preview.can_cut_90d, 'false');
    assert.equal(preview.can_cut_half, 'true');
    assert.equal(preview.can_cut_all, 'true');
    assertNoUnicodeEmoji(preview.title, 'preview:title');
    assertNoUnicodeEmoji(preview.description, 'preview:description');
  } finally {
    roleConvertSvc.__setSupabaseMockForRoleConvert(undefined);
  }
});

test('Step 5.3: convertSameTierRoleDays exact math (180d->90d/+45d, odd 15d->7d 12h exact ms, mode=all equipped slot handoff)', async () => {
  const { DAY_MS } = roleConvertSvc;
  const uid = '999000000000000502';
  const now = new Date('2026-12-07T12:00:00.000Z');
  const nowMs = now.getTime();

  const chienThan = '1573577811786993756'; // Bát Hoang Phá Quân Chiến Thần (epic)
  const targetEpic1 = '1573577799539892314'; // Cửu Tiêu Lôi Đình Bá Chủ (epic)
  const targetEpic2 = '1573577805286080523'; // Thái Hư Tuyệt Ảnh Chân Quân (epic)

  try {
    // Case A: User's exact example — 180d Chiến Thần cut 90d -> source 90d, target +45d
    const dbA = createInMemSupabaseMock({
      users: [{ user_id: uid, username: 'MathTester', level: 80 }],
      user_roles: [
        { id: 1, user_id: uid, role_id: chienThan, role_name: '« Bát Hoang Phá Quân Chiến Thần »', is_permanent: false, expires_at: new Date(nowMs + 180 * DAY_MS).toISOString(), is_equipped: true, equipped_slot: 1 },
      ],
    });
    roleConvertSvc.__setSupabaseMockForRoleConvert(dbA);

    const res90 = await roleConvertSvc.convertSameTierRoleDays(uid, {
      sourceRoleId: chienThan,
      targetRoleId: targetEpic1,
      mode: '90d',
      now,
    });
    assert.equal(res90.success, true);
    assert.equal(res90.cut_ms, 90 * DAY_MS);
    assert.equal(res90.grant_ms, 45 * DAY_MS);
    assert.equal(res90.cut_label, '90 ngày');
    assert.equal(res90.grant_label, '45 ngày');
    assert.equal(res90.source_remaining_label, '90 ngày');
    assert.equal(res90.target_total_label, '45 ngày');
    assert.equal(res90.revoke_discord_role_id, '');
    assert.equal(res90.grant_discord_role_id, '');
    assert.equal(res90.has_revoke_role, 'false');
    assert.equal(res90.has_grant_role, 'false');
    assertNoUnicodeEmoji(res90.title, 'convert90:title');
    assertNoUnicodeEmoji(res90.description, 'convert90:description');

    const srcAfter90 = dbA.state.user_roles.find((r) => r.role_id === chienThan);
    const tgtAfter90 = dbA.state.user_roles.find((r) => r.role_id === targetEpic1);
    assert.equal(Date.parse(srcAfter90.expires_at), nowMs + 90 * DAY_MS);
    assert.equal(Date.parse(tgtAfter90.expires_at), nowMs + 45 * DAY_MS);
    assert.equal(tgtAfter90.is_equipped, false);
    assert.equal(tgtAfter90.source, 'role_convert');

    // Case B: Odd custom days (15d) -> exact 7 ngày 12 giờ = 648,000,000ms (0 hour loss!) stacked onto targetEpic1 (45d -> 52d 12h)
    const resOdd = await roleConvertSvc.convertSameTierRoleDays(uid, {
      sourceRoleId: chienThan,
      targetRoleId: targetEpic1,
      mode: 'custom',
      customDays: 15,
      now,
    });
    assert.equal(resOdd.success, true);
    assert.equal(resOdd.cut_ms, 15 * DAY_MS);
    assert.equal(resOdd.grant_ms, 648000000);
    assert.equal(resOdd.grant_label, '7 ngày 12 giờ');
    assert.equal(resOdd.source_remaining_label, '75 ngày');
    assert.equal(resOdd.target_total_label, '52 ngày 12 giờ');
    const tgtAfterOdd = dbA.state.user_roles.find((r) => r.role_id === targetEpic1);
    assert.equal(Date.parse(tgtAfterOdd.expires_at), nowMs + 45 * DAY_MS + 648000000);

    // Case C: mode === 'all' on equipped source (slot #2) -> deletes source, returns revoke_discord_role_id, auto-equips target into exact slot #2 & returns grant_discord_role_id
    const dbC = createInMemSupabaseMock({
      users: [{ user_id: uid, username: 'HandoffTester', level: 80 }],
      user_roles: [
        { id: 10, user_id: uid, role_id: chienThan, role_name: '« Bát Hoang Phá Quân Chiến Thần »', is_permanent: false, expires_at: new Date(nowMs + 31 * DAY_MS).toISOString(), is_equipped: true, equipped_slot: 2 },
      ],
    });
    roleConvertSvc.__setSupabaseMockForRoleConvert(dbC);

    const resAll = await roleConvertSvc.convertSameTierRoleDays(uid, {
      sourceRoleId: chienThan,
      targetRoleId: targetEpic2,
      mode: 'all',
      now,
    });
    assert.equal(resAll.success, true);
    assert.equal(resAll.cut_ms, 31 * DAY_MS);
    assert.equal(resAll.grant_ms, Math.floor((31 * DAY_MS) / 2)); // 15d 12h
    assert.equal(resAll.grant_label, '15 ngày 12 giờ');
    assert.equal(resAll.revoke_discord_role_id, chienThan);
    assert.equal(resAll.grant_discord_role_id, targetEpic2);
    assert.equal(resAll.has_revoke_role, 'true');
    assert.equal(resAll.has_grant_role, 'true');
    assert.equal(dbC.state.user_roles.some((r) => r.role_id === chienThan), false, 'Source row must be deleted on mode=all');
    const handedOff = dbC.state.user_roles.find((r) => r.role_id === targetEpic2);
    assert.ok(handedOff);
    assert.equal(handedOff.is_equipped, true);
    assert.equal(handedOff.equipped_slot, 2, 'Target must inherit exact equipped_slot #2');
    assertNoUnicodeEmoji(resAll.title, 'convertAll:title');
    assertNoUnicodeEmoji(resAll.description, 'convertAll:description');
    assert.equal(/\u00A0{3,}↳|\s{4,}↳/.test(resAll.description), false, 'convertAll description must have ZERO 2-level ↳ nesting');

    // Case D: mode === 'all' when target is ALREADY equipped at slot #1 and source is at slot #2 -> revokes source, keeps target at slot #1, grant_discord_role_id === ''
    const dbD = createInMemSupabaseMock({
      users: [{ user_id: uid, username: 'AlreadyEqTester', level: 80 }],
      user_roles: [
        { id: 11, user_id: uid, role_id: targetEpic1, role_name: '« Cửu Tiêu Lôi Đình Bá Chủ »', is_permanent: false, expires_at: new Date(nowMs + 20 * DAY_MS).toISOString(), is_equipped: true, equipped_slot: 1 },
        { id: 12, user_id: uid, role_id: chienThan, role_name: '« Bát Hoang Phá Quân Chiến Thần »', is_permanent: false, expires_at: new Date(nowMs + 30 * DAY_MS).toISOString(), is_equipped: true, equipped_slot: 2 },
      ],
    });
    roleConvertSvc.__setSupabaseMockForRoleConvert(dbD);

    const resAlreadyEq = await roleConvertSvc.convertSameTierRoleDays(uid, {
      sourceRoleId: chienThan,
      targetRoleId: targetEpic1,
      mode: 'all',
      now,
    });
    assert.equal(resAlreadyEq.success, true);
    assert.equal(resAlreadyEq.revoke_discord_role_id, chienThan);
    assert.equal(resAlreadyEq.grant_discord_role_id, '');
    assert.equal(resAlreadyEq.has_revoke_role, 'true');
    assert.equal(resAlreadyEq.has_grant_role, 'false');
    const keptTarget = dbD.state.user_roles.find((r) => r.role_id === targetEpic1);
    assert.equal(keptTarget.is_equipped, true);
    assert.equal(keptTarget.equipped_slot, 1, 'Already-equipped target must preserve its original slot #1');
    assert.equal(Date.parse(keptTarget.expires_at), nowMs + 35 * DAY_MS);

    // Raw source check: 0 Unicode emojis in src/services/roleConvertService.js
    const rcSource = fs.readFileSync(path.resolve('src/services/roleConvertService.js'), 'utf8');
    assertNoUnicodeEmoji(rcSource, 'src/services/roleConvertService.js');
  } finally {
    roleConvertSvc.__setSupabaseMockForRoleConvert(undefined);
  }
});

test('Step 5.4: toggleEquipRoleFromHub equips into free slot, blocks 400 ROLE_SLOTS_FULL, and unequips cleanly', async () => {
  const { DAY_MS } = roleConvertSvc;
  const uid = '999000000000000503';
  const now = new Date('2026-12-07T12:00:00.000Z');
  const futureIso = new Date(now.getTime() + 30 * DAY_MS).toISOString();
  const r1 = v24.CHITON_ROLES[0].role_id;
  const r2 = v24.CHITON_ROLES[1].role_id;

  try {
    // Lv.10 -> maxRoleSlots = 1
    const db = createInMemSupabaseMock({
      users: [{ user_id: uid, username: 'ToggleTester', level: 10 }],
      user_roles: [
        { id: 1, user_id: uid, role_id: r1, role_name: v24.CHITON_ROLES[0].name, is_permanent: true, expires_at: null, is_equipped: false, equipped_slot: null },
        { id: 2, user_id: uid, role_id: r2, role_name: v24.CHITON_ROLES[1].name, is_permanent: false, expires_at: futureIso, is_equipped: false, equipped_slot: null },
      ],
    });
    roleConvertSvc.__setSupabaseMockForRoleConvert(db);

    // 1. Equip r1 -> slot 1, grant_discord_role_id = r1
    const eq1 = await roleConvertSvc.toggleEquipRoleFromHub(uid, { roleId: r1, now });
    assert.equal(eq1.success, true);
    assert.equal(eq1.action, 'equipped');
    assert.equal(eq1.slot, 1);
    assert.equal(eq1.grant_discord_role_id, r1);
    assert.equal(eq1.revoke_discord_role_id, '');
    assert.equal(eq1.has_grant_role, 'true');
    assert.equal(eq1.has_revoke_role, 'false');
    assertNoUnicodeEmoji(eq1.title, 'toggle:eq:title');
    assertNoUnicodeEmoji(eq1.description, 'toggle:eq:description');

    // 2. Equip r2 when 1/1 slot full -> 400 ROLE_SLOTS_FULL listing r1
    const fullErr = await roleConvertSvc.toggleEquipRoleFromHub(uid, { roleId: r2, now });
    assert.equal(fullErr.success, false);
    assert.equal(fullErr.status, 400);
    assert.equal(fullErr.error, 'ROLE_SLOTS_FULL');
    assert.ok(fullErr.description.includes(v24.CHITON_ROLES[0].name), 'ROLE_SLOTS_FULL must list currently equipped role');
    assertNoUnicodeEmoji(fullErr.title, 'toggle:full:title');
    assertNoUnicodeEmoji(fullErr.description, 'toggle:full:description');

    // 3. Toggle r1 again -> unequip, revoke_discord_role_id = r1
    const un1 = await roleConvertSvc.toggleEquipRoleFromHub(uid, { roleId: r1, now });
    assert.equal(un1.success, true);
    assert.equal(un1.action, 'unequipped');
    assert.equal(un1.revoke_discord_role_id, r1);
    assert.equal(un1.grant_discord_role_id, '');
    assert.equal(un1.has_revoke_role, 'true');
    assert.equal(un1.has_grant_role, 'false');
    assertNoUnicodeEmoji(un1.title, 'toggle:un:title');
    assertNoUnicodeEmoji(un1.description, 'toggle:un:description');
    assert.equal(db.state.user_roles.find((r) => r.role_id === r1).is_equipped, false);
    assert.equal(db.state.user_roles.find((r) => r.role_id === r1).equipped_slot, null);
  } finally {
    roleConvertSvc.__setSupabaseMockForRoleConvert(undefined);
  }
});

test('Step 5.5: getUserRoles Hub enrichment & Express /api/roles/* endpoints (order, auth, targets, preview, convert, toggle)', async () => {
  const { DAY_MS } = roleConvertSvc;
  const uid = '999000000000000504';
  const now = new Date('2026-12-07T12:00:00.000Z');
  const nowMs = now.getTime();
  const chienThan = '1573577811786993756';
  const targetEpic = '1573577799539892314';
  const supreme0 = v24.CHITON_ROLES[0].role_id;

  const db = createInMemSupabaseMock({
    users: [{ user_id: uid, username: 'HubTester', level: 80 }],
    user_roles: [
      { id: 1, user_id: uid, role_id: supreme0, role_name: v24.CHITON_ROLES[0].name, is_permanent: true, expires_at: null, is_equipped: true, equipped_slot: 1 },
      { id: 2, user_id: uid, role_id: chienThan, role_name: '« Bát Hoang Phá Quân Chiến Thần »', is_permanent: false, expires_at: new Date(nowMs + 90 * DAY_MS).toISOString(), is_equipped: false, equipped_slot: null },
    ],
  });

  const prevKey = process.env.BACKEND_API_KEY;
  let testServer = null;
  try {
    invSvc.__setSupabaseMockForInventory(db);
    roleConvertSvc.__setSupabaseMockForRoleConvert(db);
    markUserAckedInCache(uid);

    // 1. Direct getUserRoles Hub enrichment check
    const hub = await invSvc.getUserRoles(uid, { now });
    assert.equal(hub.success, true);
    assert.equal(hub.max_role_slots, 5);
    assert.equal(hub.equipped_count, 1);
    assert.equal(hub.convertible_count, 1);
    assert.equal(hub.has_convertible, 'true');
    assert.equal(hub.owned_options.length, 2);
    assert.equal(hub.owned_options[0].value, supreme0, 'Equipped role must sort first in owned_options');
    assert.equal(hub.convertible_options.length, 1);
    assert.equal(hub.convertible_options[0].value, chienThan);
    assertNoUnicodeEmoji(hub.filter_summary, 'getUserRoles:filter_summary');
    assertNoUnicodeEmoji(hub.summary, 'getUserRoles:summary');
    for (const opt of [...hub.owned_options, ...hub.convertible_options]) {
      assertNoUnicodeEmoji(opt.label, 'getUserRoles:opt:label');
      assertNoUnicodeEmoji(opt.description, 'getUserRoles:opt:desc');
      assert.ok(opt.label.length <= 100 && opt.description.length <= 100);
    }

    // 2. Express routes (static paths BEFORE /api/roles/:userId + requireBackendApiKey on POST)
    process.env.BACKEND_API_KEY = 'step5-secret-key';
    testServer = await createTestServer();

    // GET /api/roles/convert-targets/:userId must NOT be swallowed by /api/roles/:userId
    const tgtRes = await testServer.fetch(`/api/roles/convert-targets/${uid}?sourceRoleId=${chienThan}`);
    assert.equal(tgtRes.status, 200);
    const tgtJson = await tgtRes.json();
    assert.equal(tgtJson.success, true);
    assert.equal(tgtJson.source_role_id, chienThan);
    assert.equal(tgtJson.has_targets, 'true');
    assert.equal(tgtJson.target_options.length, 11); // 12 epic - 1 source
    assert.ok(tgtJson.target_options.length <= 24);

    // POST routes enforce x-api-key -> 401 without key
    for (const ep of ['/api/roles/convert-preview', '/api/roles/convert-days', '/api/roles/toggle-equip']) {
      const unauth = await testServer.fetch(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: uid }),
      });
      assert.equal(unauth.status, 401, `${ep} must require x-api-key`);
    }

    // POST /api/roles/convert-preview with key -> 200
    const prevRes = await testServer.fetch('/api/roles/convert-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': 'step5-secret-key' },
      body: JSON.stringify({ userId: uid, sourceRoleId: chienThan, targetRoleId: targetEpic }),
    });
    assert.equal(prevRes.status, 200);
    const prevJson = await prevRes.json();
    assert.equal(prevJson.success, true);
    assert.equal(prevJson.can_cut_30d, 'true');
    assert.equal(prevJson.can_cut_60d, 'true');

    // POST /api/roles/toggle-equip with key -> equips chienThan into slot 2
    const togRes = await testServer.fetch('/api/roles/toggle-equip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': 'step5-secret-key' },
      body: JSON.stringify({ userId: uid, roleId: chienThan }),
    });
    assert.equal(togRes.status, 200);
    const togJson = await togRes.json();
    assert.equal(togJson.success, true);
    assert.equal(togJson.action, 'equipped');
    assert.equal(togJson.slot, 2);
    assert.equal(togJson.grant_discord_role_id, chienThan);

    // POST /api/roles/convert-days with key (mode: '30d') -> +15d to targetEpic
    const convRes = await testServer.fetch('/api/roles/convert-days', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': 'step5-secret-key' },
      body: JSON.stringify({ userId: uid, sourceRoleId: chienThan, targetRoleId: targetEpic, mode: '30d' }),
    });
    assert.equal(convRes.status, 200);
    const convJson = await convRes.json();
    assert.equal(convJson.success, true);
    assert.equal(convJson.grant_ms, 15 * DAY_MS);
  } finally {
    if (testServer) await testServer.close();
    if (prevKey === undefined) delete process.env.BACKEND_API_KEY;
    else process.env.BACKEND_API_KEY = prevKey;
    invSvc.__setSupabaseMockForInventory(undefined);
    roleConvertSvc.__setSupabaseMockForRoleConvert(undefined);
  }
});

test('Step 5.6: convertSameTierRoleDays performs compensating rollback on secondary target DB write failure (mode=all & partial)', async () => {
  const { DAY_MS } = roleConvertSvc;
  const uid = '999000000000000505';
  const now = new Date('2026-12-07T12:00:00.000Z');
  const nowMs = now.getTime();
  const chienThan = '1573577811786993756';
  const targetEpic = '1573577799539892314';
  const origExpIso = new Date(nowMs + 90 * DAY_MS).toISOString();

  function wrapFailOnTargetWrite(baseDb, targetRoleId) {
    return {
      state: baseDb.state,
      from(table) {
        const inner = baseDb.from(table);
        const origInsert = inner.insert.bind(inner);
        const origUpdate = inner.update.bind(inner);
        let failThisCall = false;
        inner.insert = (payload) => {
          const items = Array.isArray(payload) ? payload : [payload];
          if (table === 'user_roles' && items.some((it) => String(it?.role_id) === String(targetRoleId))) {
            failThisCall = true;
          }
          return origInsert(payload);
        };
        inner.update = (patch) => {
          if (table === 'user_roles' && patch && patch.role_name && patch.expires_at) {
            failThisCall = true;
          }
          return origUpdate(patch);
        };
        const origThen = inner.then.bind(inner);
        inner.then = (resolve, reject) => {
          if (failThisCall) {
            return Promise.resolve({ data: null, error: { message: 'SIMULATED_TARGET_WRITE_ERROR' } }).then(resolve, reject);
          }
          return origThen(resolve, reject);
        };
        return inner;
      },
    };
  }

  try {
    // 1. mode === 'all': sourceRow deleted, target insert fails -> sourceRow MUST be re-inserted with original fields!
    const baseAll = createInMemSupabaseMock({
      users: [{ user_id: uid, username: 'RollbackAll', level: 80 }],
      user_roles: [
        { id: 101, user_id: uid, role_id: chienThan, role_name: '« Bát Hoang Phá Quân Chiến Thần »', is_permanent: false, expires_at: origExpIso, is_equipped: true, equipped_slot: 2, source: 'gacha', paid_price: 0 },
      ],
    });
    roleConvertSvc.__setSupabaseMockForRoleConvert(wrapFailOnTargetWrite(baseAll, targetEpic));

    await assert.rejects(
      () => roleConvertSvc.convertSameTierRoleDays(uid, { sourceRoleId: chienThan, targetRoleId: targetEpic, mode: 'all', now }),
      /SIMULATED_TARGET_WRITE_ERROR/,
    );
    const restoredAll = baseAll.state.user_roles.find((r) => r.role_id === chienThan);
    assert.ok(restoredAll, 'Source row must be restored via compensating insert when mode=all target write fails');
    assert.equal(restoredAll.expires_at, origExpIso);
    assert.equal(restoredAll.is_equipped, true);
    assert.equal(restoredAll.equipped_slot, 2);

    // 2. partial mode ('30d'): sourceRow decremented, target update fails -> sourceRow.expires_at MUST be restored!
    const basePartial = createInMemSupabaseMock({
      users: [{ user_id: uid, username: 'RollbackPartial', level: 80 }],
      user_roles: [
        { id: 201, user_id: uid, role_id: chienThan, role_name: '« Bát Hoang Phá Quân Chiến Thần »', is_permanent: false, expires_at: origExpIso, is_equipped: true, equipped_slot: 1 },
        { id: 202, user_id: uid, role_id: targetEpic, role_name: '« Cửu Tiêu Lôi Đình Bá Chủ »', is_permanent: false, expires_at: new Date(nowMs + 10 * DAY_MS).toISOString(), is_equipped: false, equipped_slot: null },
      ],
    });
    roleConvertSvc.__setSupabaseMockForRoleConvert(wrapFailOnTargetWrite(basePartial, targetEpic));

    await assert.rejects(
      () => roleConvertSvc.convertSameTierRoleDays(uid, { sourceRoleId: chienThan, targetRoleId: targetEpic, mode: '30d', now }),
      /SIMULATED_TARGET_WRITE_ERROR/,
    );
    const restoredPartial = basePartial.state.user_roles.find((r) => r.role_id === chienThan);
    assert.ok(restoredPartial);
    assert.equal(restoredPartial.expires_at, origExpIso, 'Source expires_at must be restored on partial-mode target write failure');
  } finally {
    roleConvertSvc.__setSupabaseMockForRoleConvert(undefined);
  }
});

test('Step 5.7: mode=all & preview handle stale-expired targetRow (is_equipped: true + past expires_at) with auto-slot handoff & >= boundary copy', async () => {
  const { DAY_MS } = roleConvertSvc;
  const uid = '999000000000000506';
  const now = new Date('2026-12-07T12:00:00.000Z');
  const nowMs = now.getTime();
  const chienThan = '1573577811786993756';
  const staleTarget = '1573577799539892314';

  const db = createInMemSupabaseMock({
    users: [{ user_id: uid, username: 'StaleTargetTester', level: 80 }],
    user_roles: [
      { id: 301, user_id: uid, role_id: chienThan, role_name: '« Bát Hoang Phá Quân Chiến Thần »', is_permanent: false, expires_at: new Date(nowMs + 20 * DAY_MS).toISOString(), is_equipped: true, equipped_slot: 3 },
      { id: 302, user_id: uid, role_id: staleTarget, role_name: '« Cửu Tiêu Lôi Đình Bá Chủ »', is_permanent: false, expires_at: new Date(nowMs - 5 * DAY_MS).toISOString(), is_equipped: true, equipped_slot: 1 },
    ],
  });

  try {
    roleConvertSvc.__setSupabaseMockForRoleConvert(db);

    // 1. Preview must mark auto_slot_handoff = 'true' and show >= 31 / >= 61 / >= 91 copy
    const preview = await roleConvertSvc.previewSameTierRoleConversion(uid, { sourceRoleId: chienThan, targetRoleId: staleTarget, now });
    assert.equal(preview.success, true);
    assert.equal(preview.auto_slot_handoff, 'true', 'Preview must detect auto-slot handoff when target is stale-expired');
    assert.equal(preview.previews.all.auto_slot_handoff, true);
    assert.ok(preview.description.includes('cần >= 31 ngày'));
    assert.ok(preview.description.includes('cần >= 61 ngày'));
    assert.ok(preview.description.includes('cần >= 91 ngày'));

    // 2. Convert mode='all' must auto-equip stale-expired target into sourceRow.equipped_slot (#3) & return grant_discord_role_id
    const res = await roleConvertSvc.convertSameTierRoleDays(uid, { sourceRoleId: chienThan, targetRoleId: staleTarget, mode: 'all', now });
    assert.equal(res.success, true);
    assert.equal(res.revoke_discord_role_id, chienThan);
    assert.equal(res.grant_discord_role_id, staleTarget);
    assert.equal(res.has_revoke_role, 'true');
    assert.equal(res.has_grant_role, 'true');
    assert.equal(res.auto_equipped_slot, 3);

    const updatedTarget = db.state.user_roles.find((r) => r.role_id === staleTarget);
    assert.ok(updatedTarget);
    assert.equal(updatedTarget.is_equipped, true);
    assert.equal(updatedTarget.equipped_slot, 3, 'Stale-expired target must inherit sourceRow.equipped_slot #3');
    assert.equal(Date.parse(updatedTarget.expires_at), nowMs + 10 * DAY_MS);
  } finally {
    roleConvertSvc.__setSupabaseMockForRoleConvert(undefined);
  }
});

test('Step 6A.1: Discord /wiki roles packs all 65 roles across 3 pages (< 3,800 chars, 0 Unicode emojis) + Chiết Hạn 2:1 & Hộp Chí Tôn', () => {
  const realmsP2 = getWikiData('realms', 2);
  assert.equal(realmsP2.success, true);
  assert.match(realmsP2.embed_flat.description, /65 Role Quyền Năng/);
  assertNoUnicodeEmoji(realmsP2.embed_flat.description, 'wiki:realms:p2');

  let combinedRolesDesc = '';
  for (const page of [1, 2, 3]) {
    const res = getWikiData('roles', page);
    assert.equal(res.success, true);
    assert.equal(res.total_pages, 3);
    assert.ok(res.embed_flat.description.length < 3800, `roles page ${page} exceeded 3800 chars: ${res.embed_flat.description.length}`);
    assertNoUnicodeEmoji(res.embed_flat.title, `wiki:roles:p${page}:title`);
    assertNoUnicodeEmoji(res.embed_flat.description, `wiki:roles:p${page}:desc`);
    for (const f of res.pages[page - 1].fields) {
      assert.ok(f.value.length <= 1024, `roles page ${page} field "${f.name}" exceeded 1024 chars: ${f.value.length}`);
    }
    combinedRolesDesc += `\n${res.embed_flat.description}`;
  }

  for (const r of v24.GACHA_ROLE_CATALOG) {
    const cleanName = r.name.replace(/^[«\s]+|[»\s]+$/g, '').trim();
    assert.ok(combinedRolesDesc.includes(cleanName), `Discord /wiki roles missing role: ${cleanName}`);
  }
  assert.match(combinedRolesDesc, /Chiết Hạn Đổi Role Cùng Cấp.*2:1/i);
  assert.match(combinedRolesDesc, /Hộp Role Chí Tôn.*120 TT/i);
});

test('Step 6A.2: wikiMeService passes roleQuanliLtPct into simulateShopWindowDeterministic (0 DB writes) & exposes Ver 2.4 role_buffs + 65 roles total', async () => {
  const uid = '999000000000000601';
  const now = new Date('2026-12-07T12:00:00.000Z');
  const earlier = new Date(now.getTime() - 6 * 3600 * 1000).toISOString();
  const supremeEcoId = '1579208367602270432'; // +180% Daily, +50% Farm, +45% QL/Exp

  const makeStrictReadOnlyDb = (roleRows) => {
    let writes = 0;
    const failWrite = (op) => () => { writes += 1; throw new Error(`FORBIDDEN_WRITE:${op}`); };
    const tables = {
      users: [{ user_id: uid, username: 'WikiMeV24', level: 80, exp: 100000, linh_thach: 50000 }],
      user_roles: roleRows,
      user_pets: [{ pet_id: 1, user_id: uid, pet_type: 'hoa_linh_tieu_ho', is_active: true, level: 50, star: 5, power_score: 10000, wallet_lt: 5000 }],
      user_quanli_profiles: [{ user_id: uid, vacation_mode: false, merchant_score: 500 }],
      user_shops: [{
        shop_id: 101,
        user_id: uid,
        slot_index: 1,
        shop_type: 'milk_tea',
        eff_level: 5,
        rep_level: 5,
        cap_level: 5,
        pending_lt: 0,
        last_settled_at: earlier,
        condition_pct: 100,
        last_maintained_at: now.toISOString(),
      }],
    };
    return {
      getWrites: () => writes,
      rpc: failWrite('rpc'),
      from(t) {
        const filters = [];
        const qb = {
          select: () => qb,
          insert: failWrite('insert'),
          update: failWrite('update'),
          upsert: failWrite('upsert'),
          delete: failWrite('delete'),
          eq: (c, v) => { filters.push((r) => String(r?.[c] ?? '') === String(v ?? '')); return qb; },
          in: (c, vs) => { const s = new Set((vs || []).map(String)); filters.push((r) => s.has(String(r?.[c] ?? ''))); return qb; },
          gte: (c, v) => { filters.push((r) => Number(r?.[c] ?? 0) >= Number(v)); return qb; },
          lte: (c, v) => { filters.push((r) => Number(r?.[c] ?? 0) <= Number(v)); return qb; },
          order: () => qb,
          _exec: () => (tables[t] || []).filter((r) => filters.every((f) => f(r))),
          maybeSingle: () => Promise.resolve({ data: qb._exec()[0] || null, error: null }),
          then: (res, rej) => Promise.resolve({ data: qb._exec(), error: null }).then(res, rej),
        };
        return qb;
      },
    };
  };

  const dbNoRole = makeStrictReadOnlyDb([]);
  const dbWithRole = makeStrictReadOnlyDb([
    { id: 1, user_id: uid, role_id: supremeEcoId, is_permanent: true, is_equipped: true, equipped_slot: 1 },
  ]);

  const snapBase = await getWikiMeSnapshot(uid, { username: 'WikiMeV24' }, { supabase: dbNoRole, now });
  const snapBuff = await getWikiMeSnapshot(uid, { username: 'WikiMeV24' }, { supabase: dbWithRole, now });

  assert.equal(dbNoRole.getWrites(), 0);
  assert.equal(dbWithRole.getWrites(), 0);
  assert.equal(snapBuff.ok, true);
  assert.equal(snapBuff.codex.index_stats.roles.total, 65);
  assert.equal(snapBuff.profile.role_buffs.farm_lt_pct, 50);
  assert.equal(snapBuff.profile.role_buffs.quanli_lt_pct, 45);
  assert.equal(snapBuff.profile.role_buffs.explorer_lt_pct, 45);
  assert.equal(snapBuff.quanli.role_quanli_lt_pct, 45);
  assert.ok(
    snapBuff.quanli.shops[0].projected_stored_lt > snapBase.quanli.shops[0].projected_stored_lt,
    `Expected roleQuanliLtPct (+45%) to raise projected_stored_lt: buff=${snapBuff.quanli.shops[0].projected_stored_lt} vs base=${snapBase.quanli.shops[0].projected_stored_lt}`,
  );
});

test('Step 6A.3: @Nhiễm Nhiễm Mini-RAG retrieves Ver 2.4 roles slice & keeps every 2-slice pair <= 1,800 chars', () => {
  for (const q of ['doi ngay role', 'chiet han', 'chi ton', 'hop role', 'role farm', 'doi role']) {
    const res = selectRelevantKnowledgeSlices(q);
    assert.ok(res.keys.includes('roles'), `Expected "roles" slice for "${q}", got ${JSON.stringify(res.keys)}`);
    assert.match(res.text, /65 Role/);
    assert.match(res.text, /Chiết Hạn Đổi Role Cùng Cấp 2:1/);
    assert.match(res.text, /120 TT/);
  }
  const keys = Object.keys(AI_KNOWLEDGE_SLICES);
  for (let i = 0; i < keys.length; i += 1) {
    for (let j = i + 1; j < keys.length; j += 1) {
      const len = AI_KNOWLEDGE_SLICES[keys[i]].length + 2 + AI_KNOWLEDGE_SLICES[keys[j]].length;
      assert.ok(len <= 1800, `Pair ${keys[i]}+${keys[j]} exceeds 1800 chars: ${len}`);
    }
  }
});

test('Step 6A.4: Built Web Wiki exports 65 roles (5 Chí Tôn + gradients + buffs), 62 item guides (supreme_role_box_30d), and Chí Tôn filter', () => {
  const rc = JSON.parse(fs.readFileSync(path.resolve('sumi-wiki/data/roles_cosmetics.json'), 'utf8'));
  const guides = JSON.parse(fs.readFileSync(path.resolve('sumi-wiki/data/guides.json'), 'utf8'));
  const indexHtml = fs.readFileSync(path.resolve('sumi-wiki/index.html'), 'utf8');

  assert.equal(rc.roles.length, 65);
  assert.equal(rc.roles.filter((r) => r.rarity_key === 'supreme').length, 5);
  for (const r of rc.roles) {
    assert.match(r.primary_hex, /^#[0-9A-F]{6}$/i, `Invalid primary_hex on ${r.role_id}`);
    assert.match(r.secondary_hex, /^#[0-9A-F]{6}$/i, `Invalid secondary_hex on ${r.role_id}`);
    assert.ok(r.buff_text && r.buff_text.length > 0, `Missing buff_text on ${r.role_id}`);
    assert.ok(r.discord_perms && r.discord_perms.length > 0, `Missing discord_perms on ${r.role_id}`);
  }
  assert.equal(guides.items_guide.length, 76);
  const boxItem = guides.items_guide.find((it) => it.id === 'supreme_role_box_30d');
  assert.ok(boxItem, 'Missing supreme_role_box_30d in sumi-wiki/data/guides.json');
  assert.match(boxItem.image_url, /consumables\/supreme_role_box_30d\.webp$/);
  assert.match(indexHtml, /id="roles-rar"/);
  assert.match(indexHtml, /value="supreme"/);
});

test('Step 8: All 65 Role Icons (512x512 RGBA WebP), 65 distinct custom App Emojis, /info image_url, and Web Wiki icon_url parity', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve('scripts/v2_4_provisioned_roles.json'), 'utf8'));
  const emojis = JSON.parse(fs.readFileSync(path.resolve('src/config/custom_emojis.json'), 'utf8'));
  const rc = JSON.parse(fs.readFileSync(path.resolve('sumi-wiki/data/roles_cosmetics.json'), 'utf8'));

  assert.equal(manifest.roles.length, 65);
  const seenEmojiIds = new Set();

  for (const entry of manifest.roles) {
    // 1. Local 512x512 RGBA WebP asset with transparent corners
    const webpPath = path.resolve('assets/roles', `${entry.slug}.webp`);
    assert.ok(fs.existsSync(webpPath), `Missing role icon WebP: ${webpPath}`);
    const img = await loadImage(fs.readFileSync(webpPath));
    assert.equal(img.width, 512, `${entry.slug}.webp width must be 512`);
    assert.equal(img.height, 512, `${entry.slug}.webp height must be 512`);
    const cv = createCanvas(512, 512);
    const ctx = cv.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, 512, 512).data;
    const corners = [px[3], px[(512 - 1) * 4 + 3], px[((512 - 1) * 512) * 4 + 3], px[((512 - 1) * 512 + 511) * 4 + 3]];
    assert.deepEqual(corners, [0, 0, 0, 0], `${entry.slug}.webp corners must be transparent`);

    // 2. Distinct custom App Emoji entry & roleIconEmoji resolution
    const emObj = emojis[entry.slug];
    assert.ok(emObj && /^\d{17,20}$/.test(String(emObj.id || '')), `Missing valid custom_emojis.json entry for ${entry.slug}`);
    assert.equal(seenEmojiIds.has(emObj.id), false, `Duplicate emoji ID ${emObj.id} for ${entry.slug}`);
    seenEmojiIds.add(emObj.id);
    const resolved = roleIconEmoji(entry.role_id);
    assert.equal(resolved, emObj.tag, `roleIconEmoji(${entry.role_id}) must resolve directly to ${emObj.tag}`);

    // 3. /info returns both custom emoji in title & valid role icon image_url
    const info = lookupInfo(entry.role_id);
    assert.equal(info.success, true);
    assert.ok(info.title.includes(emObj.tag), `/info ${entry.role_id} title must include custom emoji ${emObj.tag}`);
    assert.match(info.image_url, new RegExp(`assets/roles/${entry.slug}\\.webp$`), `/info ${entry.role_id} image_url mismatch: ${info.image_url}`);

    // 4. Web Wiki roles_cosmetics.json has live CDN icon_url
    const wikiRole = rc.roles.find((r) => r.role_id === entry.role_id);
    assert.ok(wikiRole, `Missing ${entry.role_id} in sumi-wiki/data/roles_cosmetics.json`);
    assert.match(wikiRole.icon_url, new RegExp(`^https://cdn\\.thodong\\.com/.*assets/roles/${entry.slug}\\.webp$`), `Missing CDN icon_url for ${entry.slug}: ${wikiRole.icon_url}`);
  }
  assert.equal(seenEmojiIds.size, 65);
});

test('Step 9: Official Ver 2.4 Release Cut (/updates v2.4 +2.000 LT, 0 Unicode emojis, BotGhost v2.3->v2.4 ack sweep)', async () => {
  const changelogsMod = await import('../../src/data/changelogs.js');
  const bumpMod = await import('../../scripts/deploy_v2_4_release_bump_botghost.mjs');
  const wave5Mod = await import('../../scripts/deploy_v2_2_wave5_botghost.mjs');

  assert.equal(changelogsMod.LATEST_VERSION, '2.6');
  assert.ok(changelogsMod.CHANGELOGS.includes(changelogsMod.V24_CHANGELOG));
  assert.equal(changelogsMod.CHANGELOGS[0], changelogsMod.V26_CHANGELOG);
  assert.equal(changelogsMod.getUpdateAckReward('2.4'), 2000);
  const bundle = changelogsMod.getUpdateAckBundle('2.4');
  assert.equal(bundle.linh_thach, 2000);
  assert.deepEqual(bundle.items, []);
  assert.equal(bundle.summary, '+2.000 LT');

  const p1 = changelogsMod.getChangelogPayload('2.4', 1);
  const p2 = changelogsMod.getChangelogPayload('2.4', 2);
  assert.equal(p1.success, true);
  assert.equal(p2.success, true);
  assert.equal(p1.total_pages, 2);
  assert.ok(p1.description.length < 3950);
  assert.ok(p2.description.length < 3950);
  const allTxt = [changelogsMod.V24_CHANGELOG.title, changelogsMod.V24_CHANGELOG.summary, p1.title, p1.description, p2.title, p2.description].join('\n');
  assertNoUnicodeEmoji(allTxt, 'V24_CHANGELOG');
  assert.equal(/\u00A0\u00A0\u00A0\u00A0↳/.test(allTxt), false, 'V24_CHANGELOG must use single-level ↳ only');
  assert.equal(/45%|55%/.test(allTxt), false, 'V24_CHANGELOG must not trigger 45%/55% winrate leak guard');

  const upd = wave5Mod.buildUpdatesV22Command();
  const sel = upd.elements.find((e) => e.id === 'sel_upds_ver');
  assert.equal(sel?.data?.data?.basic_options?.length, 20);
  assert.equal(sel?.data?.data?.basic_options?.[0]?.value, '2.6');

  const sample = [
    { id: 'b1', data: { data: { label: 'Xác Nhận Đã Đọc & Nhận Quà v2.3' } } },
    { id: 'm1', data: { data: { message: { embeds: [{ title: 'ĐÃ XÁC NHẬN CẬP NHẬT v2.3 (+2.000 LT • +3× Cám)', description: 'Ver 2.3 feature note' }] } } } },
  ];
  const pass1 = bumpMod.patchCommandV23ToV24AckLabels(sample);
  assert.equal(pass1.changed, true);
  assert.equal(pass1.elements[0].data.data.label, 'Xác Nhận Đã Đọc & Nhận Quà v2.4');
  assert.equal(pass1.elements[1].data.data.message.embeds[0].title, 'ĐÃ XÁC NHẬN CẬP NHẬT v2.4 (+2.000 LT)');
  assert.equal(pass1.elements[1].data.data.message.embeds[0].description, 'Ver 2.3 feature note');
  const pass2 = bumpMod.patchCommandV23ToV24AckLabels(pass1.elements);
  assert.equal(pass2.changed, false);
});
