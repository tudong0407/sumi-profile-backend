/**
 * tests/tier1-features/v3-0-emoji-cleanup.test.js
 * SuMi Ver 3.0 — Task 1 Verification Gate:
 *  1. PROTECTED_EMOJI_KEYS (crash_fly, all coin_*, ui_nav_next, linh_nguyen_hon_nguyen)
 *     are strictly excluded from Level-1 & Level-2 deletion candidates and resolve to valid Discord tags.
 *  2. test_signature_stage_1_2_3_preserve_distinct_hd_webp_paths_after_emoji_collapse:
 *     All 162 Cứu Cực sig_* relics collapse _s1 & _s2 (plus bare/truncated aliases) to _s3 in
 *     src/config/custom_emojis.json & emojiHelper.equipEmojiKey(), while getSignatureRelicAssetPath()
 *     and publicAssetUrl() strictly preserve 3 distinct HD .webp paths (_s1.webp, _s2.webp, _s3.webp).
 *  3. EMOJI_VAULT_GUILD_IDS registers all 12 Vault servers (Vault #1..#12 including #11 & #12),
 *     syncs with ingest_v2_6_dongphu_assets.mjs, and proves projected free slots >= 735 after L1 + L2.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  V26_SIGNATURE_RELICS,
  V27_SIGNATURE_RELICS,
  getSignatureRelicAssetPath,
  publicAssetUrl,
} from '../../src/data/catalog.js';
import {
  em,
  equipEmoji,
  equipEmojiKey,
  itemEmoji,
  itemEmojiKey,
  reloadEmojiMap,
} from '../../src/config/emojiHelper.js';
import { EMOJI_VAULT_GUILDS as INGEST_VAULT_GUILDS } from '../../scripts/ingest_v2_6_dongphu_assets.mjs';
import {
  APP_ID,
  DISCORD_APP_EMOJI_LIMIT,
  EMOJI_VAULT_GUILDS,
  EMOJI_VAULT_GUILD_IDS,
  PROTECTED_EMOJI_KEYS,
  LEVEL1_DEAD_CUSTOM_KEYS,
  isProtectedEmojiKey,
  parseCleanupCliArgs,
  computeCleanupPlan,
  remapSignatureEmojisInMap,
  removeDeletedLevel1KeysFromMap,
} from '../../scripts/cleanup_v3_0_emoji_slots.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKTREE_ROOT = path.resolve(__dirname, '../..');
const CUSTOM_EMOJIS_PATH = path.join(WORKTREE_ROOT, 'src', 'config', 'custom_emojis.json');
const LIVE_SNAPSHOT_PATH =
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\9abbaad2-6235-42b0-b398-d02578f3639c\\scratch\\live_emoji_snapshot.json';

const DISCORD_EMOJI_TAG_RE = /^<a?:[a-zA-Z0-9_]{2,32}:\d{17,20}>$/;

test('1. PROTECTED_EMOJI_KEYS (crash_fly, coin_*, ui_nav_next, linh_nguyen_hon_nguyen) strictly excluded & valid', () => {
  assert.equal(Object.isFrozen(PROTECTED_EMOJI_KEYS), true, 'PROTECTED_EMOJI_KEYS must be frozen');
  for (const requiredKey of [
    'crash_fly',
    'coin_heads',
    'coin_tails',
    'coin_spin',
    'ui_nav_next',
    'linh_nguyen_hon_nguyen',
  ]) {
    assert.ok(
      PROTECTED_EMOJI_KEYS.includes(requiredKey),
      `PROTECTED_EMOJI_KEYS missing ${requiredKey}`,
    );
  }

  const customEmojis = JSON.parse(fs.readFileSync(CUSTOM_EMOJIS_PATH, 'utf8'));
  reloadEmojiMap();

  const allCoinKeys = Object.keys(customEmojis).filter((k) => k.startsWith('coin_'));
  assert.ok(allCoinKeys.length >= 3, 'Expected at least 3 coin_* keys in custom_emojis.json');

  const mustKeepKeys = [...new Set([...PROTECTED_EMOJI_KEYS, ...allCoinKeys, 'thutrieu_hodao', 'ui_mute_voice'])];
  for (const key of mustKeepKeys) {
    assert.ok(customEmojis[key], `Protected key "${key}" missing from custom_emojis.json`);
    const tag = em(key);
    assert.match(tag, DISCORD_EMOJI_TAG_RE, `em('${key}') must resolve to valid Discord tag, got: ${tag}`);
  }

  // Protected check helper rejects protected keys and any coin_* key
  for (const key of PROTECTED_EMOJI_KEYS) {
    assert.equal(isProtectedEmojiKey(key), true, `isProtectedEmojiKey('${key}') must be true`);
  }
  assert.equal(isProtectedEmojiKey('coin_custom_future'), true, 'Any coin_* key must be protected');
  assert.equal(isProtectedEmojiKey('vein_mine_e'), true, 'Active vein_mine_* keys must be protected');
  assert.equal(isProtectedEmojiKey('ui_mute_voice'), true, 'Active ui_mute_voice must be protected');

  // CLI argument parser defaults safely to dry-run
  const def = parseCleanupCliArgs([]);
  assert.equal(def.dryRun, true);
  assert.equal(def.apply, false);
  assert.equal(def.level, 'all');

  const l1Apply = parseCleanupCliArgs(['--level=1', '--apply']);
  assert.equal(l1Apply.level, '1');
  assert.equal(l1Apply.apply, true);
  assert.equal(l1Apply.dryRun, false);

  const l2Dry = parseCleanupCliArgs(['--level=2', '--dry-run']);
  assert.equal(l2Dry.level, '2');
  assert.equal(l2Dry.dryRun, true);
  assert.equal(l2Dry.apply, false);

  // Deleted Level-1 keys (38 entries in custom_emojis.json) must be cleaned out while active thutrieu_hodao remains
  assert.equal(LEVEL1_DEAD_CUSTOM_KEYS.length, 38, 'Expected 38 Level-1 dead custom_emojis.json keys');
  for (const deadKey of LEVEL1_DEAD_CUSTOM_KEYS) {
    assert.equal(
      Object.hasOwn(customEmojis, deadKey),
      false,
      `Deleted Level-1 dead key "${deadKey}" should be removed from custom_emojis.json`,
    );
  }
  assert.equal(
    customEmojis.thutrieu_hodao?.id,
    '1580508485957853286',
    'Active thutrieu_hodao ID must remain intact after removing old duplicate 1580501688220127323',
  );
});

test('2. test_signature_stage_1_2_3_preserve_distinct_hd_webp_paths_after_emoji_collapse', () => {
  const customEmojis = JSON.parse(fs.readFileSync(CUSTOM_EMOJIS_PATH, 'utf8'));
  reloadEmojiMap();

  // V26_SIGNATURE_RELICS contains all 162 relics (123 Pack 2 + 39 V27_SIGNATURE_RELICS)
  const allSignatureRelics = [
    ...new Map(
      [...V26_SIGNATURE_RELICS, ...V27_SIGNATURE_RELICS].map((r) => [r.item_id, r]),
    ).values(),
  ];
  assert.equal(allSignatureRelics.length, 162, 'Expected exact 162 existing Cứu Cực signature relics');

  const s3IdSet = new Set();
  for (const relic of allSignatureRelics) {
    const sigId = relic.item_id;
    const s1Key = `${sigId}_s1`;
    const s2Key = `${sigId}_s2`;
    const s3Key = `${sigId}_s3`;

    const s1Entry = customEmojis[s1Key];
    const s2Entry = customEmojis[s2Key];
    const s3Entry = customEmojis[s3Key];

    assert.ok(s3Entry, `Missing _s3 entry in custom_emojis.json for ${sigId}`);
    assert.match(String(s3Entry.tag || ''), DISCORD_EMOJI_TAG_RE, `Invalid _s3 tag for ${sigId}: ${s3Entry.tag}`);
    s3IdSet.add(String(s3Entry.id));

    // Exact Level-2 collapse invariant: _s1 and _s2 point to the EXACT _s3 entry & tag
    assert.deepEqual(s1Entry, s3Entry, `${s1Key} must match ${s3Key} exactly in custom_emojis.json`);
    assert.deepEqual(s2Entry, s3Entry, `${s2Key} must match ${s3Key} exactly in custom_emojis.json`);

    // Bare sig_* alias (if present) must also point to _s3
    if (customEmojis[sigId]) {
      assert.deepEqual(customEmojis[sigId], s3Entry, `Bare ${sigId} must also match ${s3Key}`);
    }

    // emojiHelper.equipEmojiKey & equipEmoji / itemEmoji resolve all stages (1, 2, 3) to _s3
    assert.equal(equipEmojiKey(sigId, false, 1), s3Key, `equipEmojiKey(${sigId}, false, 1) must return ${s3Key}`);
    assert.equal(equipEmojiKey(sigId, false, 2), s3Key, `equipEmojiKey(${sigId}, false, 2) must return ${s3Key}`);
    assert.equal(equipEmojiKey(sigId, false, 3), s3Key, `equipEmojiKey(${sigId}, false, 3) must return ${s3Key}`);
    assert.equal(equipEmojiKey(sigId), s3Key, `equipEmojiKey(${sigId}) default must return ${s3Key}`);
    assert.equal(itemEmojiKey(sigId, false, 1), s3Key);
    assert.equal(equipEmoji(sigId, '', false, 1), s3Entry.tag);
    assert.equal(equipEmoji(sigId, '', false, 2), s3Entry.tag);
    assert.equal(equipEmoji(sigId, '', false, 3), s3Entry.tag);
    assert.equal(itemEmoji(sigId, '', false, 1), s3Entry.tag);
    assert.equal(em(s1Key), s3Entry.tag);
    assert.equal(em(s2Key), s3Entry.tag);
    assert.equal(em(s3Key), s3Entry.tag);

    // CRITICAL: Canvas / R2 / Wiki HD .webp URLs MUST STILL return 3 DISTINCT stage files!
    const rel1 = getSignatureRelicAssetPath(sigId, 1);
    const rel2 = getSignatureRelicAssetPath(sigId, 2);
    const rel3 = getSignatureRelicAssetPath(sigId, 3);
    assert.match(rel1, /_s1\.webp$/, `${sigId} stage 1 asset path must end in _s1.webp, got ${rel1}`);
    assert.match(rel2, /_s2\.webp$/, `${sigId} stage 2 asset path must end in _s2.webp, got ${rel2}`);
    assert.match(rel3, /_s3\.webp$/, `${sigId} stage 3 asset path must end in _s3.webp, got ${rel3}`);
    assert.equal(new Set([rel1, rel2, rel3]).size, 3, `${sigId} must preserve 3 distinct relative .webp paths`);

    const url1 = publicAssetUrl(rel1);
    const url2 = publicAssetUrl(rel2);
    const url3 = publicAssetUrl(rel3);
    assert.match(url1, /_s1\.webp$/, `${sigId} stage 1 public URL must end in _s1.webp, got ${url1}`);
    assert.match(url2, /_s2\.webp$/, `${sigId} stage 2 public URL must end in _s2.webp, got ${url2}`);
    assert.match(url3, /_s3\.webp$/, `${sigId} stage 3 public URL must end in _s3.webp, got ${url3}`);
    assert.equal(new Set([url1, url2, url3]).size, 3, `${sigId} must preserve 3 distinct public .webp URLs`);
  }

  assert.equal(s3IdSet.size, 162, 'All 162 _s3 signature relics must have 162 distinct live Discord emoji IDs');

  // Verify zero truncated s[wgs]_*_s1/_s2 keys still point to stale non-_s3 IDs
  const truncatedStale = Object.entries(customEmojis).filter(
    ([k, v]) => /^s[wgs]_.+_s[12]$/.test(k) && !s3IdSet.has(String(v?.id || '')),
  );
  assert.deepEqual(
    truncatedStale.map(([k]) => k),
    [],
    'All truncated sw_/sg_/ss_*_s1/_s2 alias keys must also remap to their _s3 IDs',
  );
});

test('3. EMOJI_VAULT_GUILD_IDS has 12 Vaults (#1..#12 incl. #11 & #12) & L1+L2 cleanup yields >= 735 free slots', () => {
  assert.equal(APP_ID, '916469360401453067');
  assert.equal(DISCORD_APP_EMOJI_LIMIT, 2000);
  assert.equal(EMOJI_VAULT_GUILD_IDS.length, 12, 'Must register all 12 Emoji Vault guild IDs');
  assert.equal(new Set(EMOJI_VAULT_GUILD_IDS).size, 12, 'All 12 Emoji Vault guild IDs must be unique');
  assert.ok(EMOJI_VAULT_GUILD_IDS.includes('1582786365068943533'), 'Missing Vault #11 (1582786365068943533)');
  assert.ok(EMOJI_VAULT_GUILD_IDS.includes('1582786877444980738'), 'Missing Vault #12 (1582786877444980738)');

  // Vault registry parity with scripts/ingest_v2_6_dongphu_assets.mjs
  assert.equal(INGEST_VAULT_GUILDS.length, 12, 'ingest_v2_6_dongphu_assets.mjs EMOJI_VAULT_GUILDS must register all 12 vaults');
  assert.deepEqual(
    INGEST_VAULT_GUILDS.map((g) => g.id),
    [...EMOJI_VAULT_GUILD_IDS],
    'Vault guild IDs must stay identical between cleanup script and ingest script',
  );
  assert.equal(EMOJI_VAULT_GUILDS.length, 12);

  // Verify pure remap & removal helpers on synthetic copy
  const synthMap = {
    crash_fly: { id: '1574149334805651456', name: 'crash_fly', animated: true, tag: '<a:crash_fly:1574149334805651456>' },
    kawaii_UwU: { id: '1571060373312766033', name: 'kawaii_UwU', animated: false, tag: '<:kawaii_UwU:1571060373312766033>' },
    sig_weapon_demo_s1: { id: '1000000000000000001', name: 'sig_weapon_demo_s1', animated: false, tag: '<:sig_weapon_demo_s1:1000000000000000001>' },
    sig_weapon_demo_s2: { id: '1000000000000000002', name: 'sig_weapon_demo_s2', animated: false, tag: '<:sig_weapon_demo_s2:1000000000000000002>' },
    sig_weapon_demo_s3: { id: '1000000000000000003', name: 'sig_weapon_demo_s3', animated: false, tag: '<:sig_weapon_demo_s3:1000000000000000003>' },
    sig_weapon_demo: { id: '1000000000000000001', name: 'sig_weapon_demo_s1', animated: false, tag: '<:sig_weapon_demo_s1:1000000000000000001>' },
  };
  const afterL1 = removeDeletedLevel1KeysFromMap(synthMap, ['kawaii_UwU', 'crash_fly']);
  assert.equal(Object.hasOwn(afterL1.map, 'kawaii_UwU'), false);
  assert.equal(Object.hasOwn(afterL1.map, 'crash_fly'), true, 'removeDeletedLevel1KeysFromMap must NEVER remove protected keys');

  const afterL2 = remapSignatureEmojisInMap(afterL1.map);
  assert.deepEqual(afterL2.map.sig_weapon_demo_s1, afterL2.map.sig_weapon_demo_s3);
  assert.deepEqual(afterL2.map.sig_weapon_demo_s2, afterL2.map.sig_weapon_demo_s3);
  assert.deepEqual(afterL2.map.sig_weapon_demo, afterL2.map.sig_weapon_demo_s3);

  // Verify live snapshot projection proves exact 39 L1 + 324 L2 = 363 freed -> 740 >= 735 total free slots
  assert.equal(fs.existsSync(LIVE_SNAPSHOT_PATH), true, `Live snapshot required at ${LIVE_SNAPSHOT_PATH}`);
  const snapshot = JSON.parse(fs.readFileSync(LIVE_SNAPSHOT_PATH, 'utf8'));
  const vaultEmojisByGuild = Object.fromEntries(
    EMOJI_VAULT_GUILD_IDS.map((gid) => {
      const g = snapshot.guilds.find((x) => String(x.id) === gid);
      return [gid, g ? g.emojis : []];
    }),
  );

  const plan = computeCleanupPlan({
    appEmojis: snapshot.applicationEmojis.items,
    vaultEmojisByGuild,
    level: 'all',
  });

  assert.equal(plan.level1.length, 39, `Expected 39 Level-1 candidates, got ${plan.level1.length}`);
  assert.equal(plan.level2.length, 324, `Expected 324 Level-2 candidates, got ${plan.level2.length}`);
  assert.equal(plan.candidates.length, 363, `Expected 363 total cleanup candidates, got ${plan.candidates.length}`);

  // Zero protected keys or _s3 emojis in any deletion list
  for (const item of plan.candidates) {
    assert.equal(
      isProtectedEmojiKey(item.name),
      false,
      `Protected emoji leaked into deletion list: ${item.name} (${item.id})`,
    );
    assert.equal(
      item.id === '1580508485957853286',
      false,
      'Active thutrieu_hodao ID must NEVER be in deletion list',
    );
    assert.equal(
      /_s3$/.test(item.name),
      false,
      `Stage-3 _s3 emoji leaked into deletion list: ${item.name}`,
    );
  }

  assert.ok(
    plan.projection.projectedTotalFreeSlots >= 735,
    `Projected free slots (${plan.projection.projectedTotalFreeSlots}) must be >= 735`,
  );
  assert.equal(plan.projection.projectedTotalFreeSlots, 740, 'Expected exact 740 projected free slots (363 App + 377 Vault)');
  assert.equal(plan.projection.projectedAppFreeSlots, 363);
  assert.equal(plan.projection.projectedVaultStaticFreeSlots, 377);
});
