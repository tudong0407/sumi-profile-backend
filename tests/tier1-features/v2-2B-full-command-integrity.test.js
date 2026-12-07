import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { em, uiEm, getEmojiEntry, LEGACY_TO_UID_ALIAS } from '../../src/config/emojiHelper.js';
import { computeCosmeticBuffTotals, AVATAR_FRAME_BY_ID } from '../../src/data/catalog.js';
import { autoRollGacha, rollGacha } from '../../src/services/economyService.js';
import { unequipDomainEntity } from '../../src/services/domainService.js';
import { backfillBotGhostErrorFields } from '../../src/server.js';
import { buildBotGhostSafeRouterErrorPayload } from '../../cloudflare/sumi-api-router/routerCore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

test('1. All 34 Ver 2.2B missing emoji keys resolve cleanly without [ui_*] or blank strings', () => {
  const keys = [
    'ui_heart_bond', 'su_crown', 'su_gem', 'su_backpack', 'su_quest_scroll',
    'su_tower_boss', 'su_farm_seed', 'su_gift', 'quanli_spring', 'quanli_summer',
    'quanli_autumn', 'quanli_winter', 'su_enchant_anvil', 'su_sword', 'su_shield',
    'ui_sparkle', 'ui_info', 'su_star', 'su_fire', 'su_ice', 'su_thunder',
    'su_dark', 'su_sun', 'su_heart', 'farm_harvest', 'su_boss_skull', 'su_chest',
    'su_clock_timer', 'su_coin', 'su_compass', 'su_merchant', 'su_portal',
    'su_warn', 'su_warning',
  ];
  for (const k of keys) {
    assert.ok(LEGACY_TO_UID_ALIAS[k], `LEGACY_TO_UID_ALIAS missing ${k}`);
    const entry = getEmojiEntry(k);
    assert.ok(entry?.tag && /^<a?:[a-zA-Z0-9_]+:\d+>$/.test(entry.tag), `Expected valid live Discord emoji tag for ${k}, got ${entry?.tag}`);
    assert.equal(em(k), entry.tag);
    assert.ok(!uiEm(k).startsWith('['), `uiEm(${k}) must not leak literal [${k}]`);
  }
});

test('2. src/server.js imports withCanvasRenderSlot and EXCLUDED_LEADERBOARD_IDS cleanly', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/server.js'), 'utf8');
  assert.match(src, /import\s*\{[^}]*\bwithCanvasRenderSlot\b[^}]*\}\s*from\s*['"]\.\/canvas\/drawUtils\.js['"]/);
  assert.match(src, /import\s*\{[^}]*\bEXCLUDED_LEADERBOARD_IDS\b[^}]*\}\s*from\s*['"]\.\/services\/leaderboardService\.js['"]/);
});

test('3. Paid /shop_dacbiet Mythic frames (price_tt > 0) grant full +10% EXP & +10% LT buffs', () => {
  const specialFrames = Object.values(AVATAR_FRAME_BY_ID).filter((f) => Number(f.price_tt || 0) > 0 || f.source === 'special_shop');
  assert.ok(specialFrames.length >= 5, `Expected >= 5 special_shop frames, got ${specialFrames.length}`);
  for (const [key, f] of Object.entries(AVATAR_FRAME_BY_ID)) {
    if (!(Number(f.price_tt || 0) > 0 || f.source === 'special_shop')) continue;
    const fid = f.frame_id || f.id || key;
    const totals = computeCosmeticBuffTotals(fid, 'default_background.png');
    assert.ok(totals.expPct >= 10, `Special shop frame ${fid} must grant >= 10% EXP, got ${totals.expPct}`);
    assert.ok(totals.dailyJobLtPct >= 10, `Special shop frame ${fid} must grant >= 10% LT, got ${totals.dailyJobLtPct}`);
  }
});

test('4. backfillBotGhostErrorFields & routerCore sanitize raw PostgreSQL SQL errors, keep user.username object & scope V2 images/thumbs', () => {
  const rawErr = 'Pet insert failed: insert or update on table "user_pets" violates foreign key constraint "user_pets_pet_type_fkey"';
  const generic = backfillBotGhostErrorFields({ success: false, message: rawErr }, '/api/roll/autoroll');
  assert.ok(!generic.message.includes('violates foreign key'), 'Raw SQL FK text must be masked');
  assert.ok(!generic.description.includes('user_pets_pet_type_fkey'), 'Raw FK constraint name must be masked');
  assert.equal(typeof generic.user, 'object');
  assert.ok(generic.user.username, 'user.username must be populated');
  assert.equal(generic.image_url, '', 'Generic path must keep image_url empty for ^https:// guards');
  assert.equal(generic.thumbnail_url, '', 'Generic path must keep thumbnail_url empty');

  const betErr = backfillBotGhostErrorFields({ success: false, message: rawErr }, '/api/bet/hub/123');
  assert.match(betErr.image_url, /^https:\/\/cdn\.thodong\.com\//);
  assert.match(betErr.thumbnail_url, /^https:\/\/cdn\.thodong\.com\//);

  const dgErr = backfillBotGhostErrorFields({ success: false, message: rawErr }, '/api/dungeon/action');
  assert.match(dgErr.image_url, /^https:\/\/cdn\.thodong\.com\//);
  assert.match(dgErr.thumbnail_url, /^https:\/\/cdn\.thodong\.com\//);

  const routerErr = buildBotGhostSafeRouterErrorPayload({
    message: 'Upstream 502',
    status: 502,
    pathname: '/api/bet/hub/123',
  });
  assert.equal(typeof routerErr.user, 'object');
  assert.ok(routerErr.user.username);
  assert.match(routerErr.thumbnail_url, /^https:\/\//);
});

test('5. autoRollGacha blocks cross-pool permanent_role on non-role pools & unequipDomainEntity blocks unknown targets', async () => {
  const arRes = await autoRollGacha('757091869183311872', {
    pool: 'pet',
    target: 'permanent_role',
    maxRolls: 100,
  });
  assert.equal(arRes.success, false);
  assert.equal(arRes.error, 'INVALID_TARGET_FOR_POOL');

  const domRes = await unequipDomainEntity('757091869183311872', 'definitely_not_a_real_domain_xyz_999');
  assert.equal(domRes.success, false);
  assert.equal(domRes.error, 'INVALID_UNEQUIP_TARGET');
});

test('6. Ver 2.2B offline BotGhost bundles (58 RPG + 25 Mod/Music + 3 Events) have 0 errors and 0 dead emojis', () => {
  const rpgCandidates = [
    path.join(ROOT, 'tmp/v2_2B_patched_rpg_trees.json'),
    path.resolve(ROOT, '../sumi-profile-backend/tmp/v2_2B_patched_rpg_trees.json'),
  ];
  const modCandidates = [
    path.join(ROOT, 'tmp/v2_2B_patched_mod_events.json'),
    path.resolve(ROOT, '../sumi-profile-backend/tmp/v2_2B_patched_mod_events.json'),
  ];
  const rpgPath = rpgCandidates.find((p) => fs.existsSync(p)) || rpgCandidates[0];
  const modPath = modCandidates.find((p) => fs.existsSync(p)) || modCandidates[0];
  assert.ok(fs.existsSync(rpgPath), 'Missing tmp/v2_2B_patched_rpg_trees.json');
  assert.ok(fs.existsSync(modPath), 'Missing tmp/v2_2B_patched_mod_events.json');
  const rpg = JSON.parse(fs.readFileSync(rpgPath, 'utf8'));
  const mod = JSON.parse(fs.readFileSync(modPath, 'utf8'));
  const rpgCommands = rpg.commands || rpg.slashPatches || rpg;
  const rpgCount = Array.isArray(rpgCommands) ? rpgCommands.length : Object.keys(rpgCommands).length;
  assert.ok(rpgCount >= 58, `Expected >= 58 patched RPG commands, got ${rpgCount}`);
  assert.ok(Array.isArray(mod.slashPatches) ? mod.slashPatches.length >= 24 : Object.keys(mod.slashPatches || {}).length >= 24);
  assert.ok(Array.isArray(mod.eventPatches) ? mod.eventPatches.length >= 3 : Object.keys(mod.eventPatches || {}).length >= 3);
  const deadIds = [
    '1573965871087485050', '1573965883770933279', '1573965895422705744',
    '1573965904960688160', '1573965916776046642', '1575068934372069426',
    '1575068949819953252', '1553384804706160692', '1539558289879339061',
    '1511766680345383093',
  ];
  const rpgRaw = fs.readFileSync(rpgPath, 'utf8');
  const modRaw = fs.readFileSync(modPath, 'utf8');
  for (const id of deadIds) {
    assert.ok(!rpgRaw.includes(id), `Dead emoji ID ${id} still present in RPG bundle!`);
    assert.ok(!modRaw.includes(id), `Dead emoji ID ${id} still present in Mod bundle!`);
  }
});

test('7. Global unique ownership & /info owner lookups enforce is_unique=true so non-claimed copies do not block gacha/forge/selector', () => {
  const mustHaveIsUniqueFilter = [
    ['src/services/economyService.js', [
      ".from('user_pet_items')\n              .select('item_id')\n              .eq('is_unique', true)",
      ".from('user_domains')\n                .select('entity_id')\n                .eq('entity_kind', kind)\n                .eq('is_unique', true)",
      ".from('user_pets')\n              .select('pet_type')\n              .eq('is_unique', true)",
      "supabase.from('user_pet_items').select('item_id').eq('is_unique', true).in('item_id', uniqueIds)",
      "supabase.from('user_pets').select('pet_type').eq('is_unique', true).in('pet_type', uniqueTypes)",
      "supabase.from('user_domains').select('entity_id').eq('is_unique', true).in('entity_id', uniqueDom)",
    ]],
    ['src/services/specialShopService.js', [
      "supabase.from('user_pets').select('pet_type').eq('is_unique', true).in('pet_type', uniqueIds)",
      "supabase.from('user_pet_items').select('item_id').eq('is_unique', true).in('item_id', uniqueIds)",
      "supabase.from('user_domains').select('entity_id').eq('entity_kind', catKey).eq('is_unique', true).in('entity_id', uniqueIds)",
    ]],
    ['src/services/uniqueForgeService.js', [
      ".from('user_pets')\n        .select('pet_type')\n        .eq('is_unique', true)",
      "client.from('user_pet_items').select('item_id').eq('is_unique', true).in('item_id', equipIds)",
      "client.from('user_domains').select('entity_kind, entity_id').eq('is_unique', true).in('entity_id', domainIds)",
    ]],
    ['src/services/wikiService.js', [
      ".from('user_pet_items')\n        .select('user_id, is_evolved')\n        .eq('item_id', itemId)\n        .eq('is_unique', true)",
      "if (!PET_BY_TYPE?.[cleanType]?.is_exclusive_fuyumi) {\n      ownerQuery = ownerQuery.eq('is_unique', true);",
      ".from('user_domains')\n      .select('user_id')\n      .eq('entity_kind', entityKind)\n      .eq('entity_id', entityId)\n      .eq('is_unique', true)",
    ]],
  ];

  for (const [rel, needles] of mustHaveIsUniqueFilter) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
    for (const needle of needles) {
      assert.ok(content.includes(needle), `${rel} missing is_unique=true filter for snippet:\n${needle}`);
    }
  }
});
