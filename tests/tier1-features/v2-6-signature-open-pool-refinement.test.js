/**
 * tests/tier1-features/v2-6-signature-open-pool-refinement.test.js
 * TDD Verification Gate for SuMi Ver 2.5B Task 1:
 *  - Catalog R1-R5 Refinement (`SIGNATURE_REFINEMENT_CONFIG`, `normalizeSignatureRefine`)
 *  - Off-Owner Stage-1 stats/HAX clamping & Fuyumi exclusive HAX isolation
 *  - [RT1-01] `onDodgeAtkBuffMax` fix (0.40 / 0.48)
 *  - [RT3-02] `RARITY_TIERS` numeric `rank` (`cuu_cuc.rank === 11`)
 *  - ACID Migration (`signature_refine`, `signature_wishlist_pet`, `signature_fate_points`,
 *    `v_user_equipped_items`, partial unique index, 6 CHECK constraints, `rpc_claim_signature_drop`,
 *    123 `pet_items` seed BEFORE Fuyumi grant, zero illegal `item_type` on `user_pet_items`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as cat from '../../src/data/catalog.js';
import * as sigCat from '../../src/data/v26SignatureRelicsCatalog.js';
import * as mig from '../../scripts/migrate_v2_6_expansion.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKTREE_ROOT = path.resolve(__dirname, '../..');
const EMOJI_PICTOGRAPH_RE = /\p{Extended_Pictographic}/u;

test('1. SIGNATURE_REFINEMENT_CONFIG (R1-R5), constants, normalizeSignatureRefine & RARITY_TIERS ranks', () => {
  assert.equal(sigCat.SIGNATURE_MAX_REFINE, 5);
  assert.equal(cat.SIGNATURE_MAX_REFINE, 5);
  assert.equal(sigCat.SIGNATURE_OFF_OWNER_STAT_MULT, 1.0);
  assert.equal(cat.SIGNATURE_OFF_OWNER_STAT_MULT, 1.0);
  assert.equal(sigCat.SIGNATURE_WRONG_PET_STAT_MULT, 1.0);
  assert.equal(cat.SIGNATURE_WRONG_PET_STAT_MULT, 1.0);
  assert.equal(sigCat.SIGNATURE_OFF_OWNER_LABEL, '(Khác Chủ — Bậc 1)');
  assert.equal(cat.SIGNATURE_OFF_OWNER_LABEL, '(Khác Chủ — Bậc 1)');
  assert.equal(sigCat.SIGNATURE_WRONG_PET_LABEL, '(Khác Chủ — Bậc 1)');
  assert.equal(cat.SIGNATURE_WRONG_PET_LABEL, '(Khác Chủ — Bậc 1)');

  const cfg = cat.SIGNATURE_REFINEMENT_CONFIG;
  assert.ok(cfg, 'SIGNATURE_REFINEMENT_CONFIG must be exported from catalog.js');
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((r) => ({
      refine: cfg[r].refine,
      code: cfg[r].code,
      statMult: cfg[r].statMult,
      critBonus: cfg[r].critBonus,
    })),
    [
      { refine: 1, code: 'R1', statMult: 1.00, critBonus: 0 },
      { refine: 2, code: 'R2', statMult: 1.06, critBonus: 1 },
      { refine: 3, code: 'R3', statMult: 1.12, critBonus: 2 },
      { refine: 4, code: 'R4', statMult: 1.18, critBonus: 3 },
      { refine: 5, code: 'R5', statMult: 1.25, critBonus: 4 },
    ],
  );
  assert.equal(cfg[1].label, 'Tinh Luyện 1 (R1)');
  assert.equal(cfg[5].label, 'Tinh Luyện 5 (R5 MAX)');

  assert.equal(cat.normalizeSignatureRefine(0), 1);
  assert.equal(cat.normalizeSignatureRefine(-3), 1);
  assert.equal(cat.normalizeSignatureRefine(null), 1);
  assert.equal(cat.normalizeSignatureRefine(undefined), 1);
  assert.equal(cat.normalizeSignatureRefine(3), 3);
  assert.equal(cat.normalizeSignatureRefine(5), 5);
  assert.equal(cat.normalizeSignatureRefine(99), 5);

  // [RT3-02] RARITY_TIERS numeric ranks
  const expectedRanks = {
    common: 3,
    rare: 4,
    epic: 5,
    mythic: 7,
    unique_supreme: 8,
    evolved_supreme: 9,
    supreme: 9,
    hon_nguyen: 10,
    cuu_cuc: 11,
  };
  for (const [key, rank] of Object.entries(expectedRanks)) {
    assert.equal(cat.RARITY_TIERS[key]?.rank, rank, `RARITY_TIERS.${key}.rank must be ${rank}`);
    assert.equal(cat.RARITY_TIERS[key]?.key, key);
    assert.ok(cat.RARITY_TIERS[key]?.label);
  }
});

test('2. Off-owner Stage-3 clamping (100% Stage-1 stats x Refine, Stage-1 HAX, null Ult/Genesis) & Fuyumi exclusive HAX isolation', () => {
  const pubWeapon = cat.V26_SIGNATURE_BY_ID.sig_weapon_bach_de_kiem_ho_quan;
  const pubGem = cat.V26_SIGNATURE_BY_ID.sig_gem_bach_de_kiem_ho_quan;
  const pubSoul = cat.V26_SIGNATURE_BY_ID.sig_soul_bach_de_kiem_ho_quan;
  const fuyumiWeapon = cat.V26_SIGNATURE_BY_ID.sig_weapon_cuu_vi_hong_ho;

  assert.equal(cat.isSignatureRelicOffOwner, cat.isSignatureRelicDormantForPet);
  assert.equal(cat.isSignatureRelicOffOwner(pubWeapon, 'bach_de_kiem_ho_quan'), false);
  assert.equal(cat.isSignatureRelicOffOwner(pubWeapon, 'thai_co_kim_o'), true);

  // Off-owner Stage 3 at R1..R5 clamps to effectiveStage=1 * refineMult, +0..+4 Crit on Weapon/Soul, 0 Crit on Gem
  const expectedMults = [1.00, 1.06, 1.12, 1.18, 1.25];
  for (let refine = 1; refine <= 5; refine += 1) {
    const mult = expectedMults[refine - 1];
    const critAdd = refine - 1;

    const wOff = cat.getSignatureRelicStageStats(pubWeapon, 3, true, refine);
    assert.equal(wOff.stage, 3);
    assert.equal(wOff.effectiveStage, 1);
    assert.equal(wOff.refine, refine);
    assert.equal(wOff.offOwner, true);
    assert.equal(wOff.dormant, false);
    assert.equal(wOff.statMult, 1.0);
    assert.equal(wOff.refineMult, mult);
    assert.equal(wOff.totalMult, mult);
    assert.equal(wOff.bonus_atk, Math.round(pubWeapon.bonus_atk * mult));
    assert.equal(wOff.bonus_def, Math.round(pubWeapon.bonus_def * mult));
    assert.equal(wOff.bonus_spd, Math.round(pubWeapon.bonus_spd * mult));
    assert.equal(wOff.bonus_hp, Math.round(pubWeapon.bonus_hp * mult));
    assert.equal(wOff.bonus_crit, Number((pubWeapon.bonus_crit + critAdd).toFixed(2)));

    const sOff = cat.getSignatureRelicStageStats(pubSoul, 3, true, refine);
    assert.equal(sOff.bonus_crit, Number((pubSoul.bonus_crit + critAdd).toFixed(2)));

    // Gem has base bonus_crit = 0 -> MUST remain 0 even at R5!
    assert.equal(pubGem.bonus_crit, 0);
    const gOff = cat.getSignatureRelicStageStats(pubGem, 3, true, refine);
    assert.equal(gOff.bonus_crit, 0, `Gem bonus_crit must stay 0 at R${refine}`);
    assert.equal(gOff.bonus_hp, Math.round(pubGem.bonus_hp * mult));
  }

  // Rightful owner Stage 3 + R5 -> 1.42 * 1.25 = 1.775
  const wOwnS3R5 = cat.getSignatureRelicStageStats(pubWeapon, 3, false, 5);
  assert.equal(wOwnS3R5.stage, 3);
  assert.equal(wOwnS3R5.effectiveStage, 3);
  assert.equal(wOwnS3R5.offOwner, false);
  assert.equal(wOwnS3R5.statMult, 1.42);
  assert.equal(wOwnS3R5.refineMult, 1.25);
  assert.equal(wOwnS3R5.totalMult, 1.42 * 1.25);
  assert.equal(wOwnS3R5.bonus_atk, Math.round(pubWeapon.bonus_atk * 1.42 * 1.25));
  assert.equal(wOwnS3R5.bonus_crit, Number((pubWeapon.bonus_crit + 4).toFixed(2)));

  // Public off-owner gets 100% Stage-1 HAX (NOT Stage-3), null Ultimate & null Genesis
  const pubOffHax = cat.getSignatureRelicHaxForStage(pubWeapon, 3, true);
  assert.deepEqual(pubOffHax, cat.V26_SIGNATURE_STAGE_HAX[pubWeapon.item_id][1]);
  assert.notDeepEqual(pubOffHax, cat.V26_SIGNATURE_STAGE_HAX[pubWeapon.item_id][3]);
  assert.equal(cat.getSignatureRelicUltimateForStage(pubWeapon, 3, true), null);
  assert.equal(cat.getSignatureRelicGenesisForStage(pubWeapon, 3, true), null);

  // Fuyumi's exclusive signature relics NEVER leak HAX off-owner!
  for (const fRelic of cat.V26_FUYUMI_SIGNATURE_RELICS) {
    assert.equal(cat.getSignatureRelicHaxForStage(fRelic, 3, true), null, `${fRelic.item_id} must return null HAX off-owner`);
    assert.equal(cat.getSignatureRelicUltimateForStage(fRelic, 3, true), null);
    assert.equal(cat.getSignatureRelicGenesisForStage(fRelic, 3, true), null);
    assert.deepEqual(
      cat.getSignatureRelicHaxForStage(fRelic, 3, false),
      cat.V26_SIGNATURE_STAGE_HAX[fRelic.item_id][3],
      `${fRelic.item_id} keeps Stage-3 HAX on-owner`,
    );
  }
  assert.equal(cat.getSignatureRelicHaxForStage(fuyumiWeapon.item_id, 1, true), null);
});

test('3. [RT1-01] onDodgeAtkBuffMax fixed to decimal caps 0.40 & 0.48 across all stages', () => {
  const thoId = 'sig_weapon_thai_am_ngoc_tho_tien';
  const ngaId = 'sig_weapon_luu_ly_tinh_nga_co';

  assert.equal(cat.V26_SIGNATURE_EQUIP_HAX[thoId].onDodgeAtkBuffMax, 0.40);
  assert.equal(cat.V26_SIGNATURE_EQUIP_HAX[ngaId].onDodgeAtkBuffMax, 0.48);

  for (const stage of [1, 2, 3]) {
    assert.equal(cat.V26_SIGNATURE_STAGE_HAX[thoId][stage].onDodgeAtkBuffMax, 0.40);
    assert.equal(cat.V26_SIGNATURE_STAGE_HAX[ngaId][stage].onDodgeAtkBuffMax, 0.48);
  }
});

test('4. ACID Migration SQL, 123 pet_items seed before Fuyumi grant, zero item_type on user_pet_items, 0 emojis', () => {
  assert.equal(typeof mig.buildSignatureCatalogSeedSql, 'function', 'buildSignatureCatalogSeedSql must be exported');

  const seedStmts = mig.buildSignatureCatalogSeedSql();
  assert.equal(seedStmts.length, 123, 'Expected 123 pet_items seed statements');
  for (const stmt of seedStmts) {
    assert.match(stmt, /INSERT\s+INTO\s+public\.pet_items\s*\(/i);
    assert.match(stmt, /ON\s+CONFLICT\s*\(item_id\)\s+DO\s+UPDATE\s+SET/i);
    assert.equal(EMOJI_PICTOGRAPH_RE.test(stmt), false, 'Seed SQL must contain 0 Unicode emojis');
  }

  const allStmts = mig.buildVer26FullMigrationSql({ includeFuyumiGrant: true });
  const fullSql = allStmts.join('\n\n');

  // 1. signature_refine column + dirty row clamps
  assert.match(fullSql, /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+signature_refine\s+INTEGER\s+NOT\s+NULL\s+DEFAULT\s+1/i);
  assert.match(fullSql, /UPDATE\s+public\.user_pet_items\s+SET\s+quantity\s*=\s*1\s+WHERE\s+item_id::text\s+LIKE\s+'sig_%'/i);
  assert.match(fullSql, /signature_refine\s*=\s*LEAST\(5,\s*GREATEST\(1,\s*COALESCE\(signature_refine,\s*1\)\)\)/i);

  // 2. v_user_equipped_items appends upi.signature_refine AT THE VERY END after upi.signature_stage
  assert.match(
    fullSql,
    /upi\.quantity,\s*upi\.signature_stage,\s*upi\.signature_refine\s+FROM\s+public\.user_pet_items\s+upi/i,
    'upi.signature_refine must be appended directly after upi.signature_stage at the end of v_user_equipped_items',
  );

  // 3. signature_wishlist_pet & signature_fate_points on users
  assert.match(fullSql, /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+signature_wishlist_pet\s+TEXT/i);
  assert.match(fullSql, /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+signature_fate_points\s+INTEGER\s+NOT\s+NULL\s+DEFAULT\s+0/i);

  // 4. Partial unique index [RT2-06]
  assert.match(
    fullSql,
    /CREATE\s+UNIQUE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+uq_user_pet_items_signature_user_item\s+ON\s+public\.user_pet_items\s*\(user_id,\s*item_id\)\s+WHERE\s*\(item_id::text\s+LIKE\s+'sig_%'\)/i,
  );

  // 5. All 6 idempotent CHECK constraints [RT2-09]
  for (const conName of [
    'chk_upi_signature_stage',
    'chk_upi_signature_refine',
    'chk_upi_signature_qty_one',
    'chk_users_signature_tickets',
    'chk_users_signature_pity',
    'chk_users_signature_fate_points',
  ]) {
    assert.ok(fullSql.includes(conName), `Missing CHECK constraint ${conName}`);
  }

  // 6. ACID RPC rpc_claim_signature_drop [RT2-03, RT2-06]
  assert.match(fullSql, /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.rpc_claim_signature_drop\s*\(/i);
  assert.match(fullSql, /pg_advisory_xact_lock\(hashtext\('sig_gacha:'\s*\|\|\s*p_user_id\)\)/i);
  assert.match(fullSql, /PITY_STATE_CONFLICT/);
  assert.match(fullSql, /SIGNATURE_RELIC_ALREADY_MAX_REFINE/);
  assert.match(fullSql, /ON\s+CONFLICT\s*\(user_id,\s*item_id\)\s+WHERE\s*\(item_id::text\s+LIKE\s+'sig_%'\)\s+DO\s+UPDATE\s+SET/i);

  // 7. All 123 pet_items seeds appear BEFORE Fuyumi user_pet_items insert
  const petItemsMatches = fullSql.match(/INSERT\s+INTO\s+public\.pet_items\s*\(/gi) || [];
  assert.equal(petItemsMatches.length, 123, 'Full migration must contain all 123 pet_items seed upserts');
  const lastSeedIdx = fullSql.lastIndexOf('INSERT INTO public.pet_items');
  const fuyumiGrantIdx = fullSql.indexOf("'fuyumi_exclusive'");
  assert.ok(lastSeedIdx > 0 && fuyumiGrantIdx > lastSeedIdx, 'All 123 pet_items seeds MUST run before Fuyumi grant');

  // 8. ZERO illegal item_type in ANY INSERT INTO public.user_pet_items
  const upiInserts = fullSql.match(/INSERT\s+INTO\s+public\.user_pet_items\s*\([^)]+\)/gi) || [];
  assert.ok(upiInserts.length >= 4, `Expected at least 4 user_pet_items INSERTs (1 RPC + 3 Fuyumi), got ${upiInserts.length}`);
  for (const ins of upiInserts) {
    assert.doesNotMatch(ins, /\bitem_type\b/i, `Illegal item_type column found in: ${ins}`);
  }

  // 9. Fuyumi grant sets signature_stage=3, signature_refine=5, quantity=1
  const fuyumiSql = mig.buildFuyumiSignatureGrantSql().join('\n');
  assert.match(fuyumiSql, /signature_stage\s*=\s*3/);
  assert.match(fuyumiSql, /signature_refine\s*=\s*5/);
  assert.match(fuyumiSql, /quantity\s*=\s*1/);
  assert.doesNotMatch(fuyumiSql, /GREATEST\(COALESCE\(quantity/i);

  // 10. Zero Unicode pictograph emojis in full SQL and modified files
  assert.equal(EMOJI_PICTOGRAPH_RE.test(fullSql), false, 'Full migration SQL must contain 0 Unicode pictograph emojis');
  for (const rel of [
    'src/data/v26SignatureRelicsCatalog.js',
    'scripts/migrate_v2_6_expansion.mjs',
  ]) {
    const src = fs.readFileSync(path.join(WORKTREE_ROOT, rel), 'utf8');
    assert.equal(EMOJI_PICTOGRAPH_RE.test(src), false, `Unicode pictograph emoji found in ${rel}`);
  }
});

test('5. planFuyumiSignatureTransition clamps quantity=1, sets stage=3/refine=5, omits item_type & preserves Tru Tien in bag', () => {
  const existing = [
    { user_id: cat.FUYUMI_USER_ID, item_id: 'weapon_mythic_1', equipped_to_pet: 'cuu_vi_hong_ho', slot: 'weapon', quantity: 1, enchant_grade: 'S' },
    { user_id: cat.FUYUMI_USER_ID, item_id: 'gem_mythic_3', equipped_to_pet: 'cuu_vi_hong_ho', slot: 'gem', quantity: 1, enchant_grade: 'S' },
    { user_id: cat.FUYUMI_USER_ID, item_id: 'soul_mythic_1', equipped_to_pet: 'cuu_vi_hong_ho', slot: 'soul', quantity: 1, enchant_grade: 'S' },
    // Simulate a dirty existing signature row with quantity=4 and illegal item_type
    { user_id: cat.FUYUMI_USER_ID, item_id: 'sig_weapon_cuu_vi_hong_ho', item_type: 'weapon', equipped_to_pet: null, slot: null, quantity: 4, signature_stage: 1, signature_refine: 2 },
  ];

  const plan = mig.planFuyumiSignatureTransition(existing);
  assert.deepEqual(plan.deletedIds, []);
  assert.equal(plan.unequippedLegacyIds.length, 3);
  assert.equal(plan.grantedSignatureIds.length, 3);

  for (const legacyId of cat.FUYUMI_LEGACY_TRU_TIEN_IDS) {
    const row = plan.rows.find((r) => r.item_id === legacyId);
    assert.ok(row, `Legacy Tru Tien ${legacyId} must remain in bag`);
    assert.equal(row.equipped_to_pet, null);
    assert.equal(row.slot, null);
  }

  for (const relic of cat.V26_FUYUMI_SIGNATURE_RELICS) {
    const row = plan.rows.find((r) => r.item_id === relic.item_id);
    assert.ok(row, `Missing granted Fuyumi relic ${relic.item_id}`);
    assert.equal('item_type' in row, false, `${relic.item_id} row must NOT include item_type`);
    assert.equal(row.quantity, 1, `${relic.item_id} quantity must be clamped to 1`);
    assert.equal(row.signature_stage, 3);
    assert.equal(row.signature_refine, 5);
    assert.equal(row.enchant_grade, 'S');
    assert.equal(row.source, 'fuyumi_exclusive');
    assert.equal(row.paid_price, 0);
    assert.equal(row.enchant_pity, 0);
    assert.equal(row.equipped_to_pet, 'cuu_vi_hong_ho');
    assert.equal(row.slot, relic.item_type);
  }
});
