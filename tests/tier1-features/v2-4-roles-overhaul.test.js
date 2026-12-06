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
import { ROLE_PERKS_MAP, getFuyumiProfileMock } from '../../src/services/profileService.js';
import { renderProfileCard } from '../../src/canvas/profileRenderer.js';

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
  assert.equal(cat.ROLE_FARM_LT_CAP_PCT, 120);
  assert.equal(cat.ROLE_QUANLI_LT_CAP_PCT, 100);
  assert.equal(cat.ROLE_EXPLORER_LT_CAP_PCT, 100);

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
  assert.equal(cat.ALL_CONSUMABLES.length, 48);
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
