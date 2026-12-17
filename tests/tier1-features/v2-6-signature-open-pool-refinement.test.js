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
import * as v13Reg from '../../src/services/battleEngine/v13HaxRegistry.js';
import * as haxEngine from '../../src/services/battleEngine/haxEngine.js';
import * as setBonusEngine from '../../src/services/battleEngine/setBonusEngine.js';
import * as ultimateEngine from '../../src/services/battleEngine/ultimateEngine.js';
import * as genesisEngine from '../../src/services/battleEngine/genesisEngine.js';
import * as statsCompiler from '../../src/services/battleEngine/statsCompiler.js';
import * as battleService from '../../src/services/battleEngine/battleService.js';
import * as teamBattleService from '../../src/services/battleEngine/teamBattleService.js';
import * as sigSvc from '../../src/services/signatureRelicService.js';
import * as specialShopSvc from '../../src/services/specialShopService.js';
import * as petBondSvc from '../../src/services/petBondService.js';
import * as explorerSvc from '../../src/services/explorerService.js';
import * as teamTowerSvc from '../../src/services/teamTowerService.js';
import * as teamTowerRenderer from '../../src/canvas/teamTowerLineupRenderer.js';
import * as invSvc from '../../src/services/inventoryService.js';
import * as profileSvc from '../../src/services/profileService.js';
import * as buildTestSvc from '../../src/services/buildTestService.js';
import * as wikiMeSvc from '../../src/services/wikiMeService.js';
import * as infoSvc from '../../src/services/infoService.js';
import * as wikiSvc from '../../src/services/wikiService.js';
import * as staticCacheSvc from '../../src/services/staticAssetCacheService.js';
import * as wikiRenderer from '../../src/canvas/wikiRenderer.js';
import { V25_CHANGELOG } from '../../src/data/changelogs.js';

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

  // Public off-owner gets Stage-1 HAX clamped to unique off-owner pierce caps (52% DEF / 46% Shield), null Ultimate & null Genesis
  const pubOffHax = cat.getSignatureRelicHaxForStage(pubWeapon, 3, true);
  assert.deepEqual(pubOffHax, cat.getSignatureRelicHaxForStage(pubWeapon.item_id, 1, true));
  assert.equal(pubOffHax.defPiercePct, 0.52);
  assert.equal(pubOffHax.shieldPiercePct, 0.46);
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

test('4. ACID Migration SQL, 207 pet_items seed before Fuyumi grant, zero item_type on user_pet_items, 0 emojis', () => {
  assert.equal(typeof mig.buildSignatureCatalogSeedSql, 'function', 'buildSignatureCatalogSeedSql must be exported');

  const seedStmts = mig.buildSignatureCatalogSeedSql();
  assert.equal(seedStmts.length, 207, 'Expected 207 pet_items seed statements (123 v2.6 + 39 v2.7 + 45 v3.0 Gen-2)');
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

  // 7. All 207 pet_items seeds appear BEFORE Fuyumi user_pet_items insert
  const petItemsMatches = fullSql.match(/INSERT\s+INTO\s+public\.pet_items\s*\(/gi) || [];
  assert.equal(petItemsMatches.length, 207, 'Full migration must contain all 207 pet_items seed upserts');
  const lastSeedIdx = fullSql.lastIndexOf('INSERT INTO public.pet_items');
  const fuyumiGrantIdx = fullSql.indexOf("'fuyumi_exclusive'");
  assert.ok(lastSeedIdx > 0 && fuyumiGrantIdx > lastSeedIdx, 'All 207 pet_items seeds MUST run before Fuyumi grant');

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

// =============================================================================
// TASK 2 TDD SUITE: Battle Engine Off-Owner Stage-1 HAX, R1-R5 & [RT1-01..10]
// =============================================================================

function makeCombatUnit(overrides = {}) {
  const st = statsCompiler.createInitialCombatState();
  const { state: stateOverrides, ...restOverrides } = overrides;
  return {
    id: 'u_a',
    name: 'Unit A',
    petType: 'bach_ho',
    petName: 'Bạch Hổ',
    element: 'Kim',
    level: 80,
    star: 8,
    baseAtk: 5000,
    baseDef: 4000,
    baseSpd: 3000,
    atk: 5000,
    def: 4000,
    spd: 3000,
    critRate: 0.05,
    maxHp: 100000,
    currentHp: 100000,
    shield: 0,
    equipment: { weapon: null, gem: null, soul: null },
    domainLoadout: { domain: null, sense: null, realm: null },
    domainRuntime: { own: null, incomingDebuffs: {} },
    hax: {},
    setBonus: { active: false, statBonusPct: 0, defPiercePct: 0, bonusStartingLinhMach: 0 },
    signatureSetBonus: { active: false, count: 0, defPiercePct: 0, bonusStartingLinhMach: 0, truTienMaxLockTurns: 3 },
    ...restOverrides,
    state: { ...st, ...(stateOverrides || {}) },
  };
}

test('6. [RT1-01] onDodgeAtkBuffPct adds linearly from baseAtk with normalized cap <= 0.60 (no exponential compound)', () => {
  const attacker = makeCombatUnit({ id: 'atk', atk: 5000, critRate: 0 });
  const nga = makeCombatUnit({
    id: 'nga',
    petType: 'luu_ly_tinh_nga_co',
    baseAtk: 1000,
    atk: 1000,
    equipment: {
      weapon: { ...sigCat.V26_SIGNATURE_BY_ID.sig_weapon_luu_ly_tinh_nga_co, signature_stage: 3 },
      gem: null,
      soul: null,
    },
  });
  for (let i = 0; i < 40; i += 1) {
    haxEngine.evaluateTargetDodgePhase(attacker, nga, () => 0.01, { turnNumber: i + 1, fastMode: true });
  }
  assert.ok(nga.atk <= 1480, `Stage-3 luu_ly_tinh_nga_co additive ATK cap must be <= 1480, got ${nga.atk}`);
  assert.ok(nga.atk >= 1470, `Stage-3 luu_ly_tinh_nga_co should reach near +48% baseAtk, got ${nga.atk}`);

  // Defense-in-depth: even if raw integer onDodgeAtkBuffMax=4 & pct=0.20 is injected, global cap 0.60 applies
  const defenseUnit = makeCombatUnit({
    id: 'def_in_depth',
    baseAtk: 1000,
    atk: 1000,
    _v13Pet: 'bach_ho',
    _v13W: '',
    _v13G: '',
    _v13S: '',
    _v13CacheList: [{ id: 'mock_dodge_atk', dodgePct: 0.45, onDodgeAtkBuffPct: 0.20, onDodgeAtkBuffMax: 4 }],
  });
  for (let i = 0; i < 30; i += 1) {
    haxEngine.evaluateTargetDodgePhase(attacker, defenseUnit, () => 0.01, { turnNumber: i + 1, fastMode: true });
  }
  assert.equal(defenseUnit.atk, 1600, 'Global cap 0.60 must clamp even integer onDodgeAtkBuffMax > 1');
});

test('7. [RT1-02] absorbDamageWithShield returns shieldConsumed, addShield caps at 2.0x MaxHP & bypassShieldBonus prevents infinite shield loop', () => {
  const attacker = makeCombatUnit({ id: 'atk', atk: 10000 });
  const tank = makeCombatUnit({
    id: 'tank',
    def: 40000,
    maxHp: 50000,
    currentHp: 50000,
    shield: 40000,
    _v13Pet: 'bach_ho',
    _v13W: '',
    _v13G: '',
    _v13S: '',
    _v13CacheList: [
      { id: 'sig_gem_mock', absorbDmgAsShieldPct: 0.36, shieldMitigateType: 'phys', shieldMitigatePct: 0.45 },
      { id: 'sig_soul_mock', absorbDmgAsShieldPct: 0.34, shieldBonusPct: 0.65 },
    ],
    domainRuntime: { own: { buffs: { shieldStrengthBonusPct: 0.25 } }, incomingDebuffs: {} },
  });

  let prevShield = tank.shield;
  for (let hit = 0; hit < 10; hit += 1) {
    const abs = haxEngine.absorbDamageWithShield(tank, 10000, { damageType: 'phys', pierceRatio: 0 });
    assert.equal(typeof abs.shieldConsumed, 'number', 'absorbDamageWithShield must return numeric shieldConsumed');
    assert.ok(abs.shieldConsumed > 0 && abs.shieldConsumed < abs.absorbed, 'shieldConsumed must reflect post-DR shield spent');
    haxEngine.triggerPostDamage(tank, attacker, {
      incomingDamage: abs.hpLoss + abs.absorbed,
      damageDealt: abs.hpLoss,
      absorbedByShield: abs.absorbed,
      shieldConsumed: abs.shieldConsumed,
      rng: () => 0.99,
      fastMode: true,
    });
    assert.ok(tank.shield < prevShield, `Hit ${hit + 1}: shield must strictly decrease (${prevShield} -> ${tank.shield})`);
    prevShield = tank.shield;
  }
  assert.ok(tank.shield < 20000, `Shield must deplete cleanly from 40000 -> ${tank.shield}`);

  // 2.0x MaxHP hard cap + passiveBonus <= 0.45 cap on addShield
  const capUnit = makeCombatUnit({
    maxHp: 50000,
    shield: 0,
    _v13Pet: 'bach_ho',
    _v13W: '',
    _v13G: '',
    _v13S: '',
    _v13CacheList: [{ id: 'mock_sb', shieldBonusPct: 0.80 }],
  });
  const added1 = haxEngine.addShield(capUnit, 10000);
  assert.equal(added1, 14500, 'passive shieldBonusPct must be capped at 0.45 (10000 * 1.45 = 14500)');
  haxEngine.addShield(capUnit, 300000);
  assert.equal(capUnit.shield, 100000, 'addShield must enforce 2.0x MaxHP hard cap (100,000)');

  // Zero regression on hax-full-integrity fallback (incomingDamage-only call)
  const legacyUnit = makeCombatUnit({
    maxHp: 10000,
    currentHp: 10000,
    shield: 0,
    petType: 'hong_mong_nguyen_phuong',
  });
  haxEngine.triggerPostDamage(legacyUnit, attacker, { incomingDamage: 1000, fastMode: true });
  assert.equal(legacyUnit.shield, 120, 'Fallback incomingDamage-only call must preserve exact 120 shield');
});

test('8. [RT1-03] Tru Tien strictly restricted to weapon_mythic_1 & rightful cuu_vi_hong_ho (blocks off-owner Fuyumi & van_kiem_de_ton_ho)', () => {
  const offOwnerHolder = makeCombatUnit({
    id: 'off_tt',
    petType: 'hoa_thach_nham_nham',
    equipment: {
      weapon: { ...sigCat.V26_SIGNATURE_BY_ID.sig_weapon_cuu_vi_hong_ho, signature_stage: 3 },
      gem: null,
      soul: null,
    },
  });
  const victim1 = makeCombatUnit({ id: 'v1', shield: 20000 });
  assert.equal(haxEngine.hasItem(offOwnerHolder, 'sig_weapon_cuu_vi_hong_ho'), false);
  assert.equal(haxEngine.hasTruTienWeapon(offOwnerHolder), false);
  assert.equal(haxEngine.hasHax(offOwnerHolder, 'tru tiên'), false);
  haxEngine.triggerBattleStart(offOwnerHolder, victim1, () => 0.99, { fastMode: true });
  assert.equal(victim1.state.antiShieldTurns, 0, 'Off-owner Fuyumi weapon must NEVER trigger Tru Tien lock');

  const publicTiger = makeCombatUnit({ id: 'tiger', petType: 'van_kiem_de_ton_ho' });
  const victim2 = makeCombatUnit({ id: 'v2', shield: 20000 });
  assert.equal(haxEngine.hasTruTienWeapon(publicTiger), false);
  haxEngine.triggerBattleStart(publicTiger, victim2, () => 0.99, { fastMode: true });
  assert.equal(victim2.state.antiShieldTurns, 0, 'van_kiem_de_ton_ho must NOT false-trigger Tru Tien lock');

  // Public off-owner signature relic remains active via hasItem
  const publicOffOwner = makeCombatUnit({
    petType: 'bach_ho',
    equipment: { weapon: { ...sigCat.V26_SIGNATURE_BY_ID.sig_weapon_bach_de_kiem_ho_quan, signature_stage: 3 }, gem: null, soul: null },
  });
  assert.equal(haxEngine.hasItem(publicOffOwner, 'sig_weapon_bach_de_kiem_ho_quan'), true);

  // Rightful Fuyumi cuu_vi_hong_ho & legacy weapon_mythic_1 still trigger Tru Tien
  const rightfulFuyumi = makeCombatUnit({
    id: 'fuyumi',
    petType: 'cuu_vi_hong_ho',
    equipment: { weapon: { ...sigCat.V26_SIGNATURE_BY_ID.sig_weapon_cuu_vi_hong_ho, signature_stage: 3 }, gem: null, soul: null },
  });
  const victim3 = makeCombatUnit({ id: 'v3', shield: 20000 });
  assert.equal(haxEngine.hasTruTienWeapon(rightfulFuyumi), true);
  haxEngine.triggerBattleStart(rightfulFuyumi, victim3, () => 0.99, { fastMode: true });
  assert.equal(victim3.state.antiShieldTurns, 3);

  const legacyHolder = makeCombatUnit({
    id: 'leg_tt',
    petType: 'bach_ho',
    equipment: { weapon: cat.EQUIPMENT_BY_ID.weapon_mythic_1, gem: null, soul: null },
  });
  const victim4 = makeCombatUnit({ id: 'v4', shield: 20000 });
  assert.equal(haxEngine.hasTruTienWeapon(legacyHolder), true);
  haxEngine.triggerBattleStart(legacyHolder, victim4, () => 0.99, { fastMode: true });
  assert.equal(victim4.state.antiShieldTurns, 3);
});

test('9. [RT1-04] statsCompiler idempotently recomputes Signature stats (Stage x Refine x Enchant S=1.50) with zero Stage-3 leak on swap', async () => {
  assert.equal(cat.getEnchantMultiplier('S'), 1.50, 'Real S enchant multiplier must be 1.50');
  const baseMeta = sigCat.V26_SIGNATURE_BY_ID.sig_weapon_bach_de_kiem_ho_quan;
  const expectedOwnS3R3S = Math.round(Math.round(baseMeta.bonus_atk * 1.42 * 1.12) * 1.50);
  const expectedOffS1R3S = Math.round(Math.round(baseMeta.bonus_atk * 1.00 * 1.12) * 1.50);

  // 1. Compile on rightful owner Stage-3 R3 S
  const ownCompiled = await statsCompiler.compileCombatant({
    user_id: 'rt104_own',
    username: 'OwnTest',
    level: 50,
    pet: {
      pet_type: 'bach_de_kiem_ho_quan',
      level: 50,
      star: 5,
      base_atk: 500,
      base_def: 300,
      base_spd: 300,
      equipment: {
        weapon: { ...baseMeta, signature_stage: 3, signature_refine: 3, enchant_grade: 'S' },
        gem: null,
        soul: null,
      },
    },
  });
  assert.equal(ownCompiled.equipment.weapon.bonus_atk, expectedOwnS3R3S);
  assert.equal(ownCompiled.equipment.weapon.bonus_crit, Number((baseMeta.bonus_crit + 2).toFixed(2)));
  assert.equal(ownCompiled.equipment.weapon.signature_effective_stage, 3);
  assert.equal(ownCompiled.equipment.weapon.signature_refine, 3);
  assert.equal(ownCompiled.equipment.weapon.signature_off_owner, false);
  assert.equal(ownCompiled.equipment.weapon.signature_dormant, false);

  // 2. Pass the ALREADY-ENRICHED owner Stage-3 weapon onto off-owner pet -> MUST clamp to Stage-1 R3 S!
  const offCompiled = await statsCompiler.compileCombatant({
    user_id: 'rt104_off',
    username: 'OffTest',
    level: 50,
    pet: {
      pet_type: 'thai_co_kim_o',
      level: 50,
      star: 5,
      base_atk: 500,
      base_def: 300,
      base_spd: 300,
      equipment: { weapon: ownCompiled.equipment.weapon, gem: null, soul: null },
    },
  });
  const offW = offCompiled.equipment.weapon;
  assert.equal(offW.signature_stage, 3);
  assert.equal(offW.signature_effective_stage, 1);
  assert.equal(offW.signature_refine, 3);
  assert.equal(offW.signature_off_owner, true);
  assert.equal(offW.signature_dormant, false);
  assert.equal(offW.signature_seal_label, cat.SIGNATURE_OFF_OWNER_LABEL);
  assert.equal(offW.bonus_atk, expectedOffS1R3S, 'Zero Stage-3 1.42x leak & zero double-multiply on swap');
  assert.equal(offW.bonus_crit, Number((baseMeta.bonus_crit + 2).toFixed(2)));
  assert.ok(offW.hax_skill, 'Public off-owner must keep hax_skill');
  assert.ok(offW.hax_description.includes(cat.SIGNATURE_OFF_OWNER_LABEL));

  // 3. Round-trip back to rightful owner -> restores exact Stage-3 R3 S!
  const backCompiled = await statsCompiler.compileCombatant({
    user_id: 'rt104_back',
    username: 'BackTest',
    level: 50,
    pet: {
      pet_type: 'bach_de_kiem_ho_quan',
      level: 50,
      star: 5,
      base_atk: 500,
      base_def: 300,
      base_spd: 300,
      equipment: { weapon: offW, gem: null, soul: null },
    },
  });
  assert.equal(backCompiled.equipment.weapon.signature_effective_stage, 3);
  assert.equal(backCompiled.equipment.weapon.signature_off_owner, false);
  assert.equal(backCompiled.equipment.weapon.bonus_atk, expectedOwnS3R3S);

  // 4. Fuyumi exclusive off-owner seals hax_skill & bonus_crit
  const fuyumiOff = await statsCompiler.compileCombatant({
    user_id: 'rt104_fuyumi_off',
    username: 'FuyumiOff',
    level: 50,
    pet: {
      pet_type: 'bach_ho',
      level: 50,
      star: 5,
      base_atk: 500,
      base_def: 300,
      base_spd: 300,
      equipment: {
        weapon: { ...sigCat.V26_SIGNATURE_BY_ID.sig_weapon_cuu_vi_hong_ho, signature_stage: 3, signature_refine: 5 },
        gem: null,
        soul: null,
      },
    },
  });
  assert.equal(fuyumiOff.equipment.weapon.hax_skill, null);
  assert.equal(fuyumiOff.equipment.weapon.bonus_crit, 0);
});

test('10. [RT1-05] Simultaneous Phase-0 startHaxLockTurns eliminates attacker-first bias in mirror PvP', () => {
  const mkMirror = (id) => makeCombatUnit({
    id,
    name: id,
    petType: 'vu_tru_khong_lo',
    maxHp: 50000,
    currentHp: 50000,
    shield: 0,
    equipment: { weapon: null, gem: cat.EQUIPMENT_BY_ID.gem_mythic_6, soul: null },
  });
  const p1 = mkMirror('P1');
  const p2 = mkMirror('P2');
  haxEngine.triggerBattleStart(p1, p2, () => 0.99, { fastMode: true });
  assert.equal(p1.state.haxLockedTurns, 1, 'Mirror P1 must be locked symmetrically');
  assert.equal(p2.state.haxLockedTurns, 1, 'Mirror P2 must be locked symmetrically');
  assert.equal(p1.shield, 0, 'Mirror P1 must not bypass symmetric HAX lock to gain shield');
  assert.equal(p2.shield, 0, 'Mirror P2 must match P1 symmetrically');

  // Defender-only lock still locks attacker cleanly
  const aOnly = makeCombatUnit({ id: 'A', petType: 'bach_ho' });
  const dLock = makeCombatUnit({ id: 'D', petType: 'vu_tru_khong_lo' });
  haxEngine.triggerBattleStart(aOnly, dLock, () => 0.99, { fastMode: true });
  assert.equal(aOnly.state.haxLockedTurns, 1);
  assert.equal(dLock.state.haxLockedTurns, 0);
});

test('11. [RT1-06 PA B] Off-owner Stage-1 resolves to unique pierce tier (52%/46%); Rightful owner Stage 1/2/3 resolves to evolved (58%/52%)', () => {
  const sigWeaponId = 'sig_weapon_xich_nhat_kim_o_nu';
  const offUnit = makeCombatUnit({
    petType: 'thai_co_kim_o',
    equipment: {
      weapon: { ...sigCat.V26_SIGNATURE_BY_ID[sigWeaponId], signature_stage: 3 },
      gem: null,
      soul: null,
    },
  });
  const ownS1Unit = makeCombatUnit({
    petType: 'xich_nhat_kim_o_nu',
    equipment: {
      weapon: { ...sigCat.V26_SIGNATURE_BY_ID[sigWeaponId], signature_stage: 1 },
      gem: null,
      soul: null,
    },
  });
  const ownS3Unit = makeCombatUnit({
    petType: 'xich_nhat_kim_o_nu',
    equipment: {
      weapon: { ...sigCat.V26_SIGNATURE_BY_ID[sigWeaponId], signature_stage: 3 },
      gem: null,
      soul: null,
    },
  });

  const offList = v13Reg.getCombatantV13HaxList(offUnit);
  const offW = offList.find((e) => e.id === sigWeaponId);
  assert.ok(offW, 'Public off-owner must receive Stage-1 HAX entry');
  assert.equal(offW._isOffOwner, true);
  assert.equal(offW._sigEffectiveStage, 1);
  assert.equal(offW._isEvolved, false);
  assert.equal(offW._isUnique, true);
  assert.equal(v13Reg.resolveV13EntryPierceTier(offW, offUnit), 'unique');
  assert.equal(v13Reg.getV13EntryPierceCap(offW, offUnit, 'def'), 0.52);
  assert.equal(v13Reg.getV13EntryPierceCap(offW, offUnit, 'shield'), 0.46);

  // PA B: Rightful owner Stage 1 AND Stage 3 BOTH get 'evolved' (58% DEF / 52% Shield)!
  const ownS1Entry = v13Reg.getCombatantV13HaxList(ownS1Unit).find((e) => e.id === sigWeaponId);
  assert.equal(ownS1Entry._isOffOwner, false);
  assert.equal(ownS1Entry._isEvolved, true);
  assert.equal(v13Reg.resolveV13EntryPierceTier(ownS1Entry, ownS1Unit), 'evolved');
  assert.equal(v13Reg.getV13EntryPierceCap(ownS1Entry, ownS1Unit, 'def'), 0.58);
  assert.equal(v13Reg.getV13EntryPierceCap(ownS1Entry, ownS1Unit, 'shield'), 0.52);

  const ownS3Entry = v13Reg.getCombatantV13HaxList(ownS3Unit).find((e) => e.id === sigWeaponId);
  assert.equal(v13Reg.resolveV13EntryPierceTier(ownS3Entry, ownS3Unit), 'evolved');
});

test('12. [RT1-07 PA A] healBonusPct <= 0.50, onDodgeHealPct <= 0.16/turn & Max 2 lethal saves with 50% diminishing on 2nd save', () => {
  // 1. applyHeal caps healBonusPct at +50%
  const healer = makeCombatUnit({
    maxHp: 100000,
    currentHp: 10000,
    _v13Pet: 'bach_ho',
    _v13W: '',
    _v13G: '',
    _v13S: '',
    _v13CacheList: [
      { id: 'pet_h', healBonusPct: 0.20 },
      { id: 'w_h', healBonusPct: 0.31 },
      { id: 's_h', healBonusPct: 0.30 },
    ],
  });
  const healed = haxEngine.applyHeal(healer, 10000);
  assert.equal(healed, 15000, 'applyHeal must cap healBonusPct at +50% (10000 -> 15000)');

  // 2. onDodgeHealPct capped at 16% MaxHP per turn
  const dodgeHealer = makeCombatUnit({
    maxHp: 100000,
    currentHp: 10000,
    _v13Pet: 'bach_ho',
    _v13W: '',
    _v13G: '',
    _v13S: '',
    _v13CacheList: [
      { id: 'p_dh', dodgePct: 0.30, onDodgeHealPct: 0.08 },
      { id: 'g_dh', dodgePct: 0.24, onDodgeHealPct: 0.12 },
    ],
  });
  const dummyAtk = makeCombatUnit({ id: 'atk', critRate: 0 });
  for (let i = 0; i < 4; i += 1) {
    haxEngine.evaluateTargetDodgePhase(dummyAtk, dodgeHealer, () => 0.01, { turnNumber: 1, fastMode: true });
  }
  assert.equal(dodgeHealer.currentHp - 10000, 16000, 'onDodgeHealPct must cap at 16% MaxHP/turn');
  // Next turn resets per-turn dodge heal budget
  haxEngine.evaluateTargetDodgePhase(dummyAtk, dodgeHealer, () => 0.01, { turnNumber: 2, fastMode: true });
  assert.equal(dodgeHealer.currentHp - 10000, 32000, 'Turn 2 resets 16% MaxHP/turn dodge heal budget');

  // 3. Diminishing multi-life guard: Max 2 lethal saves, 2nd save halved, 3rd blocked
  const franken = makeCombatUnit({
    maxHp: 100000,
    currentHp: 0,
    shield: 0,
    _v13Pet: 'bach_ho',
    _v13W: '',
    _v13G: '',
    _v13S: '',
    _v13CacheList: [
      { id: 's_cd', source: 'CD', cheatDeathMinHp1ImmortalTurns: 2 },
      { id: 'g_rv', source: 'RV', reviveHpPct: 0.62, reviveShieldPct: 0.45 },
    ],
  });
  assert.equal(franken.state.lethalSavesUsed, 0);
  const save1 = haxEngine.triggerLethalInterception(franken, dummyAtk, () => 0.5, 2);
  assert.equal(save1.survived, true);
  assert.equal(franken.state.isImmortalTurns, 2, '1st lethal save keeps full 2t immortal');
  assert.equal(franken.state.lethalSavesUsed, 1);

  franken.currentHp = 0;
  franken.state.isImmortalTurns = 0;
  franken.shield = 0;
  const save2 = haxEngine.triggerLethalInterception(franken, dummyAtk, () => 0.5, 4);
  assert.equal(save2.survived, true);
  assert.equal(franken.currentHp, 30000, '2nd lethal save revive HP halved & capped at 30% (30,000)');
  assert.equal(franken.shield, 22000, '2nd lethal save revive Shield halved & capped at 22% (22,000)');
  assert.equal(franken.state.lethalSavesUsed, 2);

  // Even if cheatDeathUsed/reviveUsed were reset, 3rd lethal save is strictly blocked for non-boss
  franken.currentHp = 0;
  franken.state.reviveUsed = false;
  const save3 = haxEngine.triggerLethalInterception(franken, dummyAtk, () => 0.5, 5);
  assert.equal(save3.survived, false, '3rd lethal save must be hard-blocked for non-boss');

  // Boss keeps full bossConfig revive even if lethalSavesUsed >= 2
  const boss = makeCombatUnit({
    isBoss: true,
    maxHp: 200000,
    currentHp: 0,
    bossConfig: { reviveHpPct: 0.50, reviveShieldPct: 0.30 },
    state: { lethalSavesUsed: 2 },
  });
  const bossSave = haxEngine.triggerLethalInterception(boss, dummyAtk, () => 0.5, 6);
  assert.equal(bossSave.survived, true);
  assert.equal(boss.currentHp, 100000, 'Boss keeps full bossConfig revive');
});

test('13. [RT1-08] Owner-only equipment firstStrike, permDef<=0.35 / permSpd<=0.30, startSpdSteal<=0.32 & defToAtk<=0.65', async () => {
  // 1. hasFirstStrikePriority
  const ownerRoc = makeCombatUnit({
    petType: 'kim_si_dai_bang_co',
    equipment: { weapon: null, gem: null, soul: { ...sigCat.V26_SIGNATURE_BY_ID.sig_soul_kim_si_dai_bang_co, signature_stage: 1 } },
  });
  const offOwnerTank = makeCombatUnit({
    petType: 'hoang_thien_ban_co_lan',
    equipment: { weapon: null, gem: null, soul: { ...sigCat.V26_SIGNATURE_BY_ID.sig_soul_kim_si_dai_bang_co, signature_stage: 3 } },
  });
  assert.equal(haxEngine.hasFirstStrikePriority(ownerRoc), true, 'Rightful owner activates Signature Soul firstStrike');
  assert.equal(haxEngine.hasFirstStrikePriority(offOwnerTank), false, 'Off-owner Tank MUST NOT steal firstStrike');

  // 2. permDefBonus <= 0.35 & permSpdBonus <= 0.30 in statsCompiler
  // Pick pets/items with permanentSpdBonusPct & permanentDefBonusPct via compileCombatant
  const spdStacked = await statsCompiler.compileCombatant({
    user_id: 'rt108_spd',
    username: 'SpdStack',
    level: 50,
    pet: {
      pet_type: 'kim_si_dai_bang_co',
      level: 50,
      star: 5,
      base_atk: 1000,
      base_def: 1000,
      base_spd: 1000,
      equipment: {
        weapon: { ...sigCat.V26_SIGNATURE_BY_ID.sig_weapon_kim_si_dai_bang_co, signature_stage: 3 },
        gem: { ...sigCat.V26_SIGNATURE_BY_ID.sig_gem_kim_si_dai_bang_co, signature_stage: 3 },
        soul: { ...sigCat.V26_SIGNATURE_BY_ID.sig_soul_kim_si_dai_bang_co, signature_stage: 3 },
      },
    },
  });
  assert.ok(Number.isFinite(spdStacked.spd) && spdStacked.spd > 0);
  const statsSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/services/battleEngine/statsCompiler.js'), 'utf8');
  assert.match(statsSrc, /Math\.min\(0\.35,/, 'statsCompiler must clamp permDefBonus <= 0.35');
  assert.match(statsSrc, /Math\.min\(0\.30,/, 'statsCompiler must clamp permSpdBonus <= 0.30');

  // 3. startSpdStealPct cumulative cap <= 0.32 against snapshotted initial SPD
  const thief = makeCombatUnit({
    id: 'thief',
    atk: 5000,
    petType: 'cuu_thien_loi_de_ho', // 0.28
    equipment: {
      weapon: cat.EQUIPMENT_BY_ID.weapon_unique_4, // 0.25
      gem: null,
      soul: cat.EQUIPMENT_BY_ID.soul_unique_6, // 0.36
    },
  });
  const slowTarget = makeCombatUnit({ id: 'tgt', spd: 10000, baseSpd: 10000 });
  haxEngine.triggerBattleStart(thief, slowTarget, () => 0.99, { fastMode: true });
  assert.equal(slowTarget.spd, 6800, 'Cumulative startSpdStealPct must be capped at 32% (10000 -> 6800)');
  assert.equal(thief.atk, 8200, 'Thief gains exact capped 3200 ATK from SPD steal');

  // 4. defToAtkPct capped <= 0.65 in BOTH triggerAttackPhase & triggerDamageReceived counter-strike
  const defNuker = makeCombatUnit({
    atk: 1000,
    def: 10000,
    critRate: 0,
    _v13Pet: 'bach_ho',
    _v13W: '',
    _v13G: '',
    _v13S: '',
    _v13CacheList: [
      { id: 'pet_d', defToAtkPct: 0.35, counterOnHitAtkRatio: 1.0, counterOnHitDefPierce: 1.0 },
      { id: 'sig_w_d', defToAtkPct: 0.34 },
    ],
    domainRuntime: { own: { buffs: { defToAtkPct: 0.30 } }, incomingDebuffs: {} },
  });
  const dummy = makeCombatUnit({ id: 'd', def: 0, critRate: 0 });
  const atkRes = haxEngine.triggerAttackPhase(defNuker, dummy, 0, () => 0.99, { multiplier: 1, isTrueDamage: false }, { fastMode: true });
  assert.equal(atkRes.damage, 15000, 'Attack defToAtkPct capped at 0.65: (1000 + 6500) * 2 = 15000');

  const recvRes = haxEngine.triggerDamageReceived(defNuker, 100, dummy, () => 0.99, { fastMode: true });
  assert.equal(recvRes.counterStrikeDamage, 15000, 'Counter-strike defToAtkPct capped at 0.65: (1000 + 6500) * 2 = 15000');
});

test('14. [RT1-09] Cache key separation (__sig1__off vs __sig{st}__own vs __excl_sealed), fail-closed empty petType & off-owner 5-slot Set Bonus', () => {
  const s1Own = v13Reg.getEquipHaxCacheKey({ item_id: 'sig_soul_kim_si_dai_bang_co', signature_stage: 1 }, 'kim_si_dai_bang_co');
  const s3Own = v13Reg.getEquipHaxCacheKey({ item_id: 'sig_soul_kim_si_dai_bang_co', signature_stage: 3 }, 'kim_si_dai_bang_co');
  const s1Off = v13Reg.getEquipHaxCacheKey({ item_id: 'sig_soul_kim_si_dai_bang_co', signature_stage: 1 }, 'bach_ho');
  const s3Off = v13Reg.getEquipHaxCacheKey({ item_id: 'sig_soul_kim_si_dai_bang_co', signature_stage: 3 }, 'bach_ho');
  const exclOff = v13Reg.getEquipHaxCacheKey({ item_id: 'sig_weapon_cuu_vi_hong_ho', signature_stage: 3 }, 'bach_ho');
  assert.equal(s1Own, 'sig_soul_kim_si_dai_bang_co__sig1__own');
  assert.equal(s3Own, 'sig_soul_kim_si_dai_bang_co__sig3__own');
  assert.equal(s1Off, 'sig_soul_kim_si_dai_bang_co__sig1__off');
  assert.equal(s3Off, 'sig_soul_kim_si_dai_bang_co__sig1__off');
  assert.notEqual(s1Own, s1Off);
  assert.equal(exclOff, 'sig_weapon_cuu_vi_hong_ho__excl_sealed');
  assert.equal(v13Reg.getEquipV13HaxEntry({ item_id: 'sig_weapon_cuu_vi_hong_ho', signature_stage: 3 }, 'bach_ho'), null);
  assert.deepEqual(
    v13Reg.getEquipV13HaxEntry({ item_id: 'sig_weapon_bach_de_kiem_ho_quan', signature_stage: 3 }, 'bach_ho'),
    sigCat.getSignatureRelicHaxForStage('sig_weapon_bach_de_kiem_ho_quan', 1, true),
  );

  // Empty petType fails CLOSED in ultimateEngine, genesisEngine & evaluateSignatureSetBonus
  const s3Weapon = { ...sigCat.V26_SIGNATURE_BY_ID.sig_weapon_bach_de_kiem_ho_quan, signature_stage: 3 };
  const malformedUnit = makeCombatUnit({
    petType: '',
    pet: {},
    equipment: { weapon: s3Weapon, gem: null, soul: null },
  });
  assert.equal(ultimateEngine.getActiveSignatureRelicUltimates(malformedUnit).length, 0, 'ultimateEngine must fail CLOSED on empty petType');
  assert.equal(genesisEngine.getCombatantSignatureGenesisList(malformedUnit).length, 0, 'genesisEngine must fail CLOSED on empty petType');
  const sigSetEmpty = setBonusEngine.evaluateSignatureSetBonus({ pet: { pet_type: '' }, equipment: { weapon: s3Weapon } });
  assert.equal(sigSetEmpty.active, false, 'evaluateSignatureSetBonus must fail CLOSED on empty petType');

  // Public off-owner Cuu Cuc gear counts toward 5-slot Elemental/Mythic setBonus, while Fuyumi exclusive off-owner does NOT
  const kimSigW = sigCat.V26_SIGNATURE_BY_ID.sig_weapon_bach_de_kiem_ho_quan; // Kim
  const kimSigG = sigCat.V26_SIGNATURE_BY_ID.sig_gem_bach_de_kiem_ho_quan; // Kim
  const kimSigS = sigCat.V26_SIGNATURE_BY_ID.sig_soul_bach_de_kiem_ho_quan; // Kim
  const offSetRes = setBonusEngine.evaluateSetBonus({
    pet: { pet_type: 'thai_co_bach_ho', element: 'Kim', rarity_key: 'mythic' },
    equipment: { weapon: kimSigW, gem: kimSigG, soul: kimSigS },
    domainLoadout: { domain: cat.DOMAIN_BY_ID.domain_mythic_1 }, // Kiếm Vực -> Kim/Lôi
  });
  assert.equal(offSetRes.active, true);
  assert.equal(offSetRes.count, 5, 'Public off-owner Cuu Cuc gear must count toward 5-slot Mythic Set Bonus');
  assert.equal(offSetRes.statBonusPct, 25);

  const fuyumiExclSet = setBonusEngine.evaluateSetBonus({
    pet: { pet_type: 'hoa_thach_nham_nham', element: 'Hỏa', rarity_key: 'mythic' },
    equipment: {
      weapon: sigCat.V26_SIGNATURE_BY_ID.sig_weapon_cuu_vi_hong_ho,
      gem: sigCat.V26_SIGNATURE_BY_ID.sig_gem_cuu_vi_hong_ho,
      soul: sigCat.V26_SIGNATURE_BY_ID.sig_soul_cuu_vi_hong_ho,
    },
    domainLoadout: {},
  });
  assert.equal(fuyumiExclSet.active, false, 'Fuyumi exclusive gear worn off-owner must NOT count toward Set Bonus');
});

test('15. [RT1-10] battleService & teamBattleService wiring (signatureSetBonus domain energy, shieldConsumed, hasFirstStrikePriority) & live 1v1/3v3 parity', async () => {
  const bSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/services/battleEngine/battleService.js'), 'utf8');
  const tSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/services/battleEngine/teamBattleService.js'), 'utf8');

  const domCalls = [...bSrc.matchAll(/computeEffectiveDomainEnergy\(\{[\s\S]*?\}\)/g)].map((m) => m[0]);
  assert.equal(domCalls.length, 2);
  for (const callStr of domCalls) {
    assert.ok(callStr.includes('signatureSetBonus'), 'battleService computeEffectiveDomainEnergy must pass signatureSetBonus');
  }
  assert.ok(bSrc.includes('shieldConsumed: hitAbs.shieldConsumed'), 'battleService must pass shieldConsumed to triggerPostDamage');
  assert.ok(tSrc.includes('shieldConsumed: hitAbs.shieldConsumed'), 'teamBattleService must pass shieldConsumed to triggerPostDamage');
  assert.ok(bSrc.includes('hasFirstStrikePriority('), 'battleService must use hasFirstStrikePriority');
  assert.ok(tSrc.includes('hasFirstStrikePriority('), 'teamBattleService must use hasFirstStrikePriority');

  // Live 1v1 simulation: slower rightful owner with Signature Soul firstStrike acts first!
  const pRoc = {
    user_id: 'live_roc',
    username: 'RocOwner',
    level: 80,
    pet: {
      pet_type: 'kim_si_dai_bang_co',
      level: 80,
      star: 8,
      base_atk: 1200,
      base_def: 900,
      base_spd: 400, // slower SPD, relies on sig_soul_kim_si_dai_bang_co firstStrike!
      equipment: {
        weapon: null,
        gem: null,
        soul: { ...sigCat.V26_SIGNATURE_BY_ID.sig_soul_kim_si_dai_bang_co, signature_stage: 1, signature_refine: 2 },
      },
    },
  };
  const pFast = {
    user_id: 'live_fast',
    username: 'FastFoe',
    level: 80,
    pet: {
      pet_type: 'bach_ho',
      level: 80,
      star: 8,
      base_atk: 1200,
      base_def: 900,
      base_spd: 2500, // much faster SPD, no firstStrike!
      equipment: {
        weapon: { ...sigCat.V26_SIGNATURE_BY_ID.sig_weapon_bach_de_kiem_ho_quan, signature_stage: 3, signature_refine: 5 },
        gem: null,
        soul: null,
      },
    },
  };
  const sim1v1 = await battleService.simulateBattle(pFast, pRoc, { seed: 'rt1-task2-1v1', skipExplorerCheck: true, ignoreDiscontent: true });
  assert.ok(sim1v1 && Array.isArray(sim1v1.turns) && sim1v1.turns.length > 0);
  const firstAction = sim1v1.turns.find((t) => t.turn === 1 && (t.action === 'attack' || t.action === 'crit' || t.action === 'miss'));
  assert.equal(firstAction?.actor, 'defender', 'Rightful owner Roc with Signature Soul firstStrike must act before faster non-firstStrike attacker!');
  assert.equal(Number.isNaN(sim1v1.finalHp.attacker), false);
  assert.equal(Number.isNaN(sim1v1.finalHp.defender), false);

  // Live 3v3 simulation parity
  const u1 = await statsCompiler.compileCombatant(pFast, 'attacker', { skipExplorerCheck: true, ignoreDiscontent: true });
  const u2 = await statsCompiler.compileCombatant(pRoc, 'defender', { skipExplorerCheck: true, ignoreDiscontent: true });
  const sim3v3 = teamBattleService.simulateTeamBattle([u1], [u2], { rng: () => 0.5 });
  assert.ok(sim3v3 && sim3v3.winnerSide);
  const turn1OrderLine = (sim3v3.untruncatedLogLines || []).find((l) => l.includes('Hiệp 1:') && l.includes('Thứ tự SPD:'));
  assert.ok(turn1OrderLine, '3v3 log must include Turn 1 SPD order line');
  assert.ok(
    turn1OrderLine.indexOf('RocOwner') < turn1OrderLine.indexOf('FastFoe'),
    `3v3 teamBattleService must honor Signature Soul firstStrike for rightful owner! Got: ${turn1OrderLine}`,
  );
});

// =============================================================================
// TASK 3 TDD SUITE: Open-Pool Signature Gacha, Wishlist PA A, 4:1:0 R1-R5,
// ACID RPC, Server Route & Atomic TT ([RT2-01..10])
// =============================================================================

const STRICT_USER_PET_ITEMS_COLS = Object.freeze(new Set([
  'id',
  'user_id',
  'item_id',
  'equipped_to_pet',
  'slot',
  'created_at',
  'source',
  'paid_price',
  'enchant_grade',
  'enchant_pity',
  'quantity',
  'is_unique',
  'is_evolved',
  'evolved_at',
  'non_gacha_qty',
  'signature_stage',
  'signature_refine',
]));

const STRICT_USERS_COLS = Object.freeze(new Set([
  'user_id',
  'username',
  'level',
  'linh_thach',
  'red_gold_crystals',
  'weekly_tt_converted',
  'weekly_tt_week_key',
  'signature_tickets',
  'signature_pity',
  'signature_wishlist_pet',
  'signature_fate_points',
  'farm_essence',
  'updated_at',
]));

const ENCHANT_RANK_T3 = Object.freeze({ D: 0, C: 1, B: 2, A: 3, S: 4 });

function createStrictPgGachaMock({
  users = [],
  user_pets = [],
  user_pet_items = [],
  user_domains = [],
  explorer_expeditions = [],
  special_shop_purchases = [],
  user_inventory = [],
  enableRpc = true,
  hooks = {},
} = {}) {
  let nextId = 5000;
  const tables = {
    users: users.map((r) => ({
      linh_thach: 0,
      red_gold_crystals: 0,
      weekly_tt_converted: 0,
      weekly_tt_week_key: null,
      signature_tickets: 0,
      signature_pity: 0,
      signature_wishlist_pet: null,
      signature_fate_points: 0,
      ...r,
    })),
    user_pets: user_pets.map((r) => ({ ...r })),
    user_pet_items: user_pet_items.map((r) => ({
      equipped_to_pet: null,
      slot: null,
      source: 'gacha',
      paid_price: 0,
      enchant_grade: 'D',
      enchant_pity: 0,
      quantity: 1,
      is_unique: false,
      is_evolved: false,
      evolved_at: null,
      non_gacha_qty: 0,
      signature_stage: 1,
      signature_refine: 1,
      ...r,
    })),
    explorer_expeditions: explorer_expeditions.map((r) => ({ ...r })),
    user_domains: user_domains.map((r) => ({
      quantity: 1,
      is_equipped: false,
      is_unique: false,
      is_signature_domain: true,
      signature_stage: 1,
      signature_refine: 1,
      enchant_grade: 'D',
      ...r,
    })),
    special_shop_purchases: special_shop_purchases.map((r) => ({ ...r })),
    user_inventory: user_inventory.map((r) => ({ ...r })),
  };

  const lockQueues = new Map();
  async function withLock(key, fn) {
    const prev = lockQueues.get(key) || Promise.resolve();
    let release;
    const gate = new Promise((res) => { release = res; });
    lockQueues.set(key, prev.then(() => gate));
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  function validateCols(tableName, obj) {
    if (tableName === 'user_pet_items') {
      for (const col of Object.keys(obj)) {
        if (!STRICT_USER_PET_ITEMS_COLS.has(col)) {
          return { code: '42703', message: `column "${col}" of relation "user_pet_items" does not exist` };
        }
      }
    }
    if (tableName === 'users') {
      for (const col of Object.keys(obj)) {
        if (!STRICT_USERS_COLS.has(col)) {
          return { code: '42703', message: `column "${col}" of relation "users" does not exist` };
        }
      }
    }
    return null;
  }

  function validateChecks(tableName, row, skipId = null) {
    if (tableName === 'user_pet_items') {
      if (row.quantity < 1) return { code: '23514', message: 'violates user_pet_items_quantity_check' };
      if (String(row.item_id || '').startsWith('sig_')) {
        if (row.quantity !== 1) return { code: '23514', message: 'violates chk_upi_signature_qty_one' };
        if (row.signature_stage < 1 || row.signature_stage > 3) return { code: '23514', message: 'violates chk_upi_signature_stage' };
        if (row.signature_refine < 1 || row.signature_refine > 5) return { code: '23514', message: 'violates chk_upi_signature_refine' };
        const dup = tables.user_pet_items.find(
          (r) => r.id !== skipId && String(r.user_id) === String(row.user_id) && r.item_id === row.item_id,
        );
        if (dup) return { code: '23505', message: 'duplicate key value violates unique constraint "uq_user_pet_items_signature_user_item"' };
      }
    }
    if (tableName === 'users') {
      if (row.signature_tickets < 0) return { code: '23514', message: 'violates chk_users_signature_tickets' };
      if (row.signature_pity < 0 || row.signature_pity > 9580) return { code: '23514', message: 'violates chk_users_signature_pity' };
      if (row.signature_fate_points < 0 || row.signature_fate_points > 1) return { code: '23514', message: 'violates chk_users_signature_fate_points' };
    }
    return null;
  }

  function makeQuery(tableName) {
    const filters = [];
    let action = 'select';
    let patch = null;
    let insertRows = null;
    let wantMaybeSingle = false;
    let wantSingle = false;

    const matches = (row) => filters.every((f) => {
      if (f.op === 'eq') return String(row[f.col]) === String(f.val);
      if (f.op === 'in') return f.val.map(String).includes(String(row[f.col]));
      if (f.op === 'is') return f.val === null ? (row[f.col] === null || row[f.col] === undefined) : row[f.col] === f.val;
      return true;
    });

    const execute = async () => {
      if (hooks.beforeQuery) {
        const err = await hooks.beforeQuery({ tableName, action, patch, insertRows, filters });
        if (err) return { data: null, error: err };
      }
      const list = tables[tableName] || (tables[tableName] = []);
      if (action === 'select') {
        const rows = list.filter(matches).map((r) => ({ ...r }));
        if (wantMaybeSingle) return { data: rows[0] || null, error: null };
        if (wantSingle) return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'Expected 1 row' } };
        return { data: rows, error: null };
      }
      if (action === 'insert' || action === 'upsert') {
        const added = [];
        for (const r of insertRows) {
          const colErr = validateCols(tableName, r);
          if (colErr) return { data: null, error: colErr };
          if (action === 'upsert' && tableName === 'special_shop_purchases') {
            const existing = list.find((x) => String(x.user_id) === String(r.user_id) && x.item_id === r.item_id && x.week_key === r.week_key);
            if (existing) {
              Object.assign(existing, r);
              added.push({ ...existing });
              continue;
            }
          }
          const obj = tableName === 'user_pet_items'
            ? {
                id: r.id ?? `uuid-${++nextId}`,
                equipped_to_pet: null,
                slot: null,
                source: 'gacha',
                paid_price: 0,
                enchant_grade: 'D',
                enchant_pity: 0,
                quantity: 1,
                is_unique: false,
                is_evolved: false,
                evolved_at: null,
                non_gacha_qty: 0,
                signature_stage: 1,
                signature_refine: 1,
                ...r,
              }
            : { id: r.id ?? ++nextId, ...r };
          const chkErr = validateChecks(tableName, obj, null);
          if (chkErr) return { data: null, error: chkErr };
          list.push(obj);
          added.push({ ...obj });
        }
        return { data: added, error: null };
      }
      if (action === 'update') {
        const colErr = validateCols(tableName, patch);
        if (colErr) return { data: null, error: colErr };
        const updated = [];
        for (const r of list) {
          if (matches(r)) {
            const candidate = { ...r, ...patch };
            const chkErr = validateChecks(tableName, candidate, r.id);
            if (chkErr) return { data: null, error: chkErr };
            Object.assign(r, patch);
            updated.push({ ...r });
          }
        }
        return { data: updated, error: null };
      }
      if (action === 'delete') {
        const kept = [];
        const removed = [];
        for (const r of list) {
          if (matches(r)) removed.push({ ...r });
          else kept.push(r);
        }
        tables[tableName] = kept;
        return { data: removed, error: null };
      }
      return { data: null, error: null };
    };

    const q = {
      select() { return q; },
      insert(rows) { action = 'insert'; insertRows = Array.isArray(rows) ? rows : [rows]; return q; },
      upsert(rows) { action = 'upsert'; insertRows = Array.isArray(rows) ? rows : [rows]; return q; },
      update(p) { action = 'update'; patch = { ...p }; return q; },
      delete() { action = 'delete'; return q; },
      eq(col, val) { filters.push({ op: 'eq', col, val }); return q; },
      in(col, val) { filters.push({ op: 'in', col, val: Array.isArray(val) ? val : [val] }); return q; },
      is(col, val) { filters.push({ op: 'is', col, val }); return q; },
      order() { return q; },
      limit() { return q; },
      maybeSingle() { wantMaybeSingle = true; return execute(); },
      single() { wantSingle = true; return execute(); },
      then(resolve, reject) { return execute().then(resolve, reject); },
    };
    return q;
  }

  const rpcCalls = [];
  const client = {
    __tables: tables,
    __rpcCalls: rpcCalls,
    from: (t) => makeQuery(t),
  };

  if (enableRpc) {
    client.rpc = async (fnName, params = {}) => {
      rpcCalls.push({ fnName, params: { ...params } });
      if (hooks.beforeRpc) {
        const err = await hooks.beforeRpc(fnName, params);
        if (err) return { data: null, error: err };
      }
      if (fnName === 'rpc_adjust_user_lt' || fnName === 'rpc_adjust_user_red_gold_crystals' || fnName === 'rpc_adjust_user_signature_tickets') {
        const col = fnName === 'rpc_adjust_user_lt'
          ? 'linh_thach'
          : (fnName === 'rpc_adjust_user_red_gold_crystals' ? 'red_gold_crystals' : 'signature_tickets');
        const errCode = fnName === 'rpc_adjust_user_lt'
          ? 'INSUFFICIENT_LT'
          : (fnName === 'rpc_adjust_user_red_gold_crystals' ? 'INSUFFICIENT_CRYSTALS' : 'INSUFFICIENT_SIGNATURE_TICKETS');
        return withLock(`bal:${params.p_user_id}`, async () => {
          const u = tables.users.find((x) => String(x.user_id) === String(params.p_user_id));
          if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
          const cur = Number(u[col] || 0);
          const next = cur + Number(params.p_delta);
          if (params.p_delta < 0 && next < 0) {
            return { data: [{ ok: false, new_balance: cur, error: errCode }], error: null };
          }
          u[col] = next;
          return { data: [{ ok: true, new_balance: next, error: null }], error: null };
        });
      }
      if (fnName === 'rpc_adjust_inventory_qty') {
        return withLock(`inv:${params.p_user_id}:${params.p_item_id}`, async () => {
          const ex = tables.user_inventory.find((x) => String(x.user_id) === String(params.p_user_id) && x.item_id === params.p_item_id);
          const cur = Number(ex?.quantity || 0);
          const next = cur + Number(params.p_delta);
          if (next < 0) return { data: [{ ok: false, new_qty: cur, error: 'INSUFFICIENT_QTY' }], error: null };
          if (ex) ex.quantity = next;
          else tables.user_inventory.push({ user_id: String(params.p_user_id), item_id: params.p_item_id, item_category: params.p_item_category, quantity: next });
          return { data: [{ ok: true, new_qty: next, error: null }], error: null };
        });
      }
      if (fnName === 'rpc_quanli_atomic_bond_add') {
        const p = tables.user_pets.find((x) => Number(x.pet_id) === Number(params.p_pet_id));
        if (!p) return { data: null, error: { message: 'PET_NOT_FOUND' } };
        const nextPts = Math.min(Number(params.p_max_pts || 12000), Number(p.affection_points || 0) + Number(params.p_delta || 0));
        p.affection_points = nextPts;
        return { data: nextPts, error: null };
      }
      if (fnName === 'rpc_claim_signature_drop') {
        return withLock(`sig_gacha:${params.p_user_id}`, async () => {
          const u = tables.users.find((x) => String(x.user_id) === String(params.p_user_id));
          if (!u) return { data: [{ ok: false, error: 'USER_NOT_FOUND' }], error: null };
          if (Number(u.signature_pity || 0) !== Number(params.p_expected_pity) || Number(u.signature_fate_points || 0) !== Number(params.p_expected_fate)) {
            return { data: [{ ok: false, error: 'PITY_STATE_CONFLICT' }], error: null };
          }
          const existing = tables.user_pet_items.find(
            (r) => String(r.user_id) === String(params.p_user_id) && r.item_id === params.p_item_id,
          );
          const newGrade = String(params.p_enchant_grade || 'D').toUpperCase();
          if (existing) {
            const prevRefine = cat.normalizeSignatureRefine(existing.signature_refine ?? 1);
            if (prevRefine >= 5) {
              return { data: [{ ok: false, existed: true, from_refine: prevRefine, to_refine: prevRefine, enchant_grade: existing.enchant_grade, grade_upgraded: false, error: 'SIGNATURE_RELIC_ALREADY_MAX_REFINE' }], error: null };
            }
            const toRefine = Math.min(5, prevRefine + 1);
            const prevGrade = String(existing.enchant_grade || 'D').toUpperCase();
            const bestGrade = (ENCHANT_RANK_T3[newGrade] ?? 0) > (ENCHANT_RANK_T3[prevGrade] ?? 0) ? newGrade : prevGrade;
            u.signature_pity = Number(params.p_next_pity);
            u.signature_fate_points = Number(params.p_next_fate);
            existing.signature_refine = toRefine;
            existing.quantity = 1;
            existing.enchant_grade = bestGrade;
            return {
              data: [{ ok: true, existed: true, from_refine: prevRefine, to_refine: toRefine, enchant_grade: bestGrade, grade_upgraded: bestGrade !== prevGrade, error: null }],
              error: null,
            };
          }
          u.signature_pity = Number(params.p_next_pity);
          u.signature_fate_points = Number(params.p_next_fate);
          tables.user_pet_items.push({
            id: `uuid-${++nextId}`,
            user_id: String(params.p_user_id),
            item_id: params.p_item_id,
            equipped_to_pet: null,
            slot: null,
            source: 'signature_gacha',
            paid_price: 0,
            enchant_grade: newGrade,
            enchant_pity: 0,
            quantity: 1,
            is_unique: false,
            is_evolved: false,
            evolved_at: null,
            non_gacha_qty: 0,
            signature_stage: 1,
            signature_refine: 1,
          });
          return {
            data: [{ ok: true, existed: false, from_refine: 0, to_refine: 1, enchant_grade: newGrade, grade_upgraded: false, error: null }],
            error: null,
          };
        });
      }
      return { data: null, error: { code: 'PGRST202', message: `Could not find the function ${fnName}` } };
    };
  }

  return client;
}

test('16. [RT2-01, RT2-08] Exports, assertValidPublicWishlistPet, strict 17-column insert (no item_type) & Open Pool with 0 Kemo/Elf owned', async () => {
  assert.equal(sigSvc.SIGNATURE_SOFT_GUARANTEE_PITY, 8500);
  assert.equal(sigSvc.SIGNATURE_EARLY_WISHLIST_CHANCE, 0.40);
  assert.deepEqual(sigSvc.SIGNATURE_DROP_WEIGHTS, { unowned: 4, ownedSubMax: 1, maxed: 0 });
  assert.equal(typeof sigSvc.assertValidPublicWishlistPet, 'function');
  assert.equal(typeof sigSvc.pickWeightedSignatureRelic, 'function');
  assert.equal(typeof sigSvc.computeSignatureWishlistPool, 'function');
  assert.equal(typeof sigSvc.setSignatureWishlistPet, 'function');

  // Shared wishlist validator [RT2-08]
  assert.equal(sigSvc.assertValidPublicWishlistPet('').error, 'MISSING_WISHLIST_PET');
  assert.equal(sigSvc.assertValidPublicWishlistPet(null).error, 'MISSING_WISHLIST_PET');
  assert.equal(sigSvc.assertValidPublicWishlistPet('cuu_vi_hong_ho').error, 'EXCLUSIVE_PET_NOT_ROLLABLE');
  assert.equal(sigSvc.assertValidPublicWishlistPet('hoa_thach_nham_nham').error, 'INVALID_WISHLIST_PET');
  const validWish = sigSvc.assertValidPublicWishlistPet('  BACH_DE_KIEM_HO_QUAN  ');
  assert.equal(validWish.ok, true);
  assert.equal(validWish.petType, 'bach_de_kiem_ho_quan');

  // Open Pool: user owns 0 Kemo/Elf pets (user_pets = []), rolls successfully on strict 17-col DB (no item_type!)
  const db = createStrictPgGachaMock({
    users: [{ user_id: 'open_u1', signature_tickets: 10, signature_pity: 9579, signature_fate_points: 0 }],
    user_pets: [],
    enableRpc: false, // test direct INSERT into user_pet_items (no item_type!)
  });
  sigSvc.__setSupabaseMockForSignatureRelics(db);
  try {
    // Missing wishlist -> WISHLIST_PET_REQUIRED, 0 spent
    const reqWish = await sigSvc.rollSignatureGacha('open_u1', { count: 1, payWith: 'tickets' });
    assert.equal(reqWish.success, false);
    assert.equal(reqWish.error, 'WISHLIST_PET_REQUIRED');
    assert.equal(reqWish.spent_tickets, 0);

    // Reject cuu_vi_hong_ho via setSignatureWishlistPet & roll payload
    const rejExcl = await sigSvc.setSignatureWishlistPet('open_u1', { petType: 'cuu_vi_hong_ho' });
    assert.equal(rejExcl.success, false);
    assert.equal(rejExcl.error, 'EXCLUSIVE_PET_NOT_ROLLABLE');

    // Set valid wishlist & verify Hub (Open Pool copy, 0 emojis, no '0% trùng')
    const setOk = await sigSvc.setSignatureWishlistPet('open_u1', { petType: 'bach_de_kiem_ho_quan' });
    assert.equal(setOk.success, true);
    assert.equal(setOk.wishlist_pet_type, 'bach_de_kiem_ho_quan');
    assert.equal(setOk.is_owned_pet, false);
    assert.equal(EMOJI_PICTOGRAPH_RE.test(setOk.message), false);

    const hub = await sigSvc.getSignatureGachaHub('open_u1');
    assert.equal(hub.success, true);
    assert.equal(hub.can_roll, true);
    assert.equal(hub.signature_wishlist_pet, 'bach_de_kiem_ho_quan');
    assert.equal(hub.message.includes('0% trùng'), false, 'Hub must remove old 0% dupe copy');
    assert.equal(EMOJI_PICTOGRAPH_RE.test(hub.message), false);

    // Roll 1x at pity=9579 -> hits Hard Pity 9580 on strict 17-col DB with ZERO item_type!
    const rollOk = await sigSvc.rollSignatureGacha('open_u1', { count: 1, payWith: 'tickets', rng: () => 0.1 });
    assert.equal(rollOk.success, true, `Expected strict 17-col roll to succeed, got: ${rollOk.message}`);
    assert.equal(db.__tables.user_pet_items.length, 1);
    assert.equal('item_type' in db.__tables.user_pet_items[0], false, 'Must NEVER insert illegal item_type column');
    assert.equal(db.__tables.user_pet_items[0].quantity, 1);
    assert.equal(db.__tables.user_pet_items[0].signature_refine, 1);
    assert.equal(db.__tables.users[0].signature_pity, 0);
  } finally {
    sigSvc.__setSupabaseMockForSignatureRelics(undefined);
  }
});

test('17. [RT2-05, RT2-09] pickWeightedSignatureRelic 4:1:0 weights, RNG=1.0/NaN safety & ensureTakenUniques error propagation', async () => {
  const three = cat.V26_PUBLIC_SIGNATURE_RELICS.filter((r) => r.signature_pet_type === 'bach_de_kiem_ho_quan');
  const refineMap = new Map([[three[0].item_id, 1]]); // weights: [1, 4, 4], total 9
  for (const edge of [0, 0.5, 1 - 1e-16, 1.0, 1.5, -0.5, Number.NaN]) {
    const picked = sigSvc.pickWeightedSignatureRelic(three, refineMap, () => edge);
    assert.ok(picked && picked.item_id, `Expected valid relic for rng=${edge}`);
  }
  assert.equal(sigSvc.pickWeightedSignatureRelic(three, refineMap, () => 0.05).item_id, three[0].item_id);
  assert.equal(sigSvc.pickWeightedSignatureRelic(three, refineMap, () => 0.12).item_id, three[1].item_id);
  assert.equal(sigSvc.pickWeightedSignatureRelic(three, refineMap, () => 0.60).item_id, three[2].item_id);

  // R5 gets strictly weight 0 (0% across all RNG)
  refineMap.set(three[0].item_id, 5);
  for (let k = 0; k <= 100; k += 1) {
    const picked = sigSvc.pickWeightedSignatureRelic(three, refineMap, () => k / 100);
    assert.notEqual(picked.item_id, three[0].item_id, 'R5 relic must have strictly 0% weight');
  }
  // All 3 R5 -> returns null
  refineMap.set(three[1].item_id, 5);
  refineMap.set(three[2].item_id, 5);
  assert.equal(sigSvc.pickWeightedSignatureRelic(three, refineMap, () => 0.5), null);

  // ensureTakenUniques throws on DB error without caching empty set [RT2-09]
  const dbUniqErr = createStrictPgGachaMock({
    users: [{ user_id: 'u_uniq', signature_tickets: 5, signature_pity: 0, signature_wishlist_pet: 'bach_de_kiem_ho_quan' }],
    hooks: {
      beforeQuery: async ({ tableName, action, filters }) => {
        if (tableName === 'user_pet_items' && action === 'select' && filters.some((f) => f.col === 'is_unique')) {
          return { code: '08006', message: 'Connection lost during unique lookup' };
        }
        return null;
      },
    },
  });
  sigSvc.__setSupabaseMockForSignatureRelics(dbUniqErr);
  try {
    const res = await sigSvc.rollSignatureGacha('u_uniq', { count: 1, payWith: 'tickets', rng: () => 0.0001 });
    assert.equal(res.success, false);
    assert.match(res.message, /Unique ownership lookup failed/i);
    assert.equal(dbUniqErr.__tables.users[0].signature_tickets, 5, 'Full ticket refund when 0 rolls committed');
  } finally {
    sigSvc.__setSupabaseMockForSignatureRelics(undefined);
  }
});

test('18. [RT2-07 PA A, RT2-06, RT2-08] Near-Pity >= 8500 preserves fate_points=1, early < 8500 consumes fate_points=1 & wishlist switch preserves pity/fate', async () => {
  const wishPet = 'bach_de_kiem_ho_quan';
  const db = createStrictPgGachaMock({
    users: [{ user_id: 'u_paa', signature_tickets: 10, signature_pity: 8499, signature_fate_points: 1, signature_wishlist_pet: wishPet }],
    enableRpc: true,
  });
  sigSvc.__setSupabaseMockForSignatureRelics(db);
  try {
    // Switching wishlist preserves pity=8499 & fate_points=1
    const sw1 = await sigSvc.setSignatureWishlistPet('u_paa', { petType: 'thuong_hai_long_nu' });
    assert.equal(sw1.success, true);
    assert.equal(db.__tables.users[0].signature_pity, 8499);
    assert.equal(db.__tables.users[0].signature_fate_points, 1);

    // Switch back to bach_de_kiem_ho_quan
    await sigSvc.setSignatureWishlistPet('u_paa', { petType: wishPet });

    // Roll 1 at nextPity=8500 (>= 8500) with fate_points=1: guaranteed Wishlist AND PA A preserves fate_points=1!
    const r1 = await sigSvc.rollSignatureGacha('u_paa', { count: 1, payWith: 'tickets', rng: () => 0.00001 });
    assert.equal(r1.success, true);
    assert.equal(r1.results[0].is_wishlist_drop, true);
    assert.equal(r1.signature_pity, 0);
    assert.equal(r1.signature_fate_points, 1, 'PA A MUST preserve fate_points=1 when nextPity >= 8500');
    assert.equal(db.__tables.users[0].signature_fate_points, 1);

    // Roll 2 early at nextPity=1 (< 8500): consumes preserved fate_points (1 -> 0) to guarantee Wishlist!
    const r2 = await sigSvc.rollSignatureGacha('u_paa', { count: 1, payWith: 'tickets', rng: () => 0.00001 });
    assert.equal(r2.success, true);
    assert.equal(r2.results[0].is_wishlist_drop, true);
    assert.equal(r2.signature_fate_points, 0, 'Early drop < 8500 MUST consume preserved fate_points (1 -> 0)');
    assert.equal(db.__tables.users[0].signature_fate_points, 0);
    assert.equal(db.__tables.user_pet_items.every((r) => r.quantity === 1), true, 'Signature quantity strictly 1');

    // Payload wishlistPet rejected when target pet is already 3/3 R5 -> MUST NOT overwrite stored wishlist!
    const fullPet = 'thuong_hai_long_nu';
    const fullRelics = cat.V26_PUBLIC_SIGNATURE_RELICS.filter((r) => r.signature_pet_type === fullPet);
    for (const rel of fullRelics) {
      db.__tables.user_pet_items.push({
        id: `full-${rel.item_id}`,
        user_id: 'u_paa',
        item_id: rel.item_id,
        quantity: 1,
        signature_stage: 1,
        signature_refine: 5,
        enchant_grade: 'S',
      });
    }
    const rejFull = await sigSvc.rollSignatureGacha('u_paa', { count: 1, payWith: 'tickets', wishlistPet: fullPet });
    assert.equal(rejFull.success, false);
    assert.equal(rejFull.error, 'WISHLIST_PET_ALL_R5');
    assert.equal(rejFull.spent_tickets, 0);
    assert.equal(db.__tables.users[0].signature_wishlist_pet, wishPet, 'Rejected roll must NOT overwrite stored wishlist');
  } finally {
    sigSvc.__setSupabaseMockForSignatureRelics(undefined);
  }
});

test('19. [RT2-03, RT2-05] Multi-drop 10x live state, 117-all-R5 fallback, mid-10x 3/3 R5 early stop & ACID mid-10x crash pity=0/fate=0', async () => {
  const wishPet = 'bach_de_kiem_ho_quan';
  const wishRelics = cat.V26_PUBLIC_SIGNATURE_RELICS.filter((r) => r.signature_pet_type === wishPet);

  // 19a. Double drop inside single 10x: Roll 1 off-target (grants live fate=1), Roll 2 early drop consumes live fate=1 -> Wishlist & fate=0!
  const dbDouble = createStrictPgGachaMock({
    users: [{ user_id: 'u_dbl', signature_tickets: 9, signature_pity: 100, signature_fate_points: 0, signature_wishlist_pet: wishPet }],
    enableRpc: true,
  });
  // Roll 1: tier=0.00001 (cuu_cuc), grade=0.01 (S), branch=0.9 (60% off-target), pick=0.0 -> fate=1
  // Roll 2: tier=0.00001 (cuu_cuc), grade=0.01 (S), fate=1 guarantees wishlist (no branch roll), pick=0.0 -> fate=0
  // Rolls 3..10: common (0.9)
  const seqDbl = [0.00001, 0.01, 0.9, 0.0, 0.00001, 0.01, 0.0];
  let idxDbl = 0;
  sigSvc.__setSupabaseMockForSignatureRelics(dbDouble);
  try {
    const resDbl = await sigSvc.rollSignatureGacha('u_dbl', {
      count: 10,
      payWith: 'tickets',
      rng: () => (idxDbl < seqDbl.length ? seqDbl[idxDbl++] : 0.9),
    });
    assert.equal(resDbl.success, true);
    assert.equal(resDbl.results[0].kind, 'signature_relic');
    assert.equal(resDbl.results[0].is_wishlist_drop, false);
    assert.equal(resDbl.results[0].fate_points_after, 1);
    assert.equal(resDbl.results[1].kind, 'signature_relic');
    assert.equal(resDbl.results[1].is_wishlist_drop, true, 'Roll 2 in same 10x MUST consume live fate_points=1');
    assert.equal(resDbl.signature_fate_points, 0);
    assert.equal(dbDouble.__tables.users[0].signature_fate_points, 0);
  } finally {
    sigSvc.__setSupabaseMockForSignatureRelics(undefined);
  }

  // 19b. All off-target public Cứu Cực (Pháp Bảo + 15 Vampire Huyết Vực) ALL R5 -> 60% branch falls back to Wishlist -> MUST NOT grant free fate_points=1!
  const off117Rows = cat.V26_PUBLIC_SIGNATURE_RELICS
    .filter((r) => r.signature_pet_type !== wishPet)
    .map((r, i) => ({ id: `off-${i}`, user_id: 'u_117', item_id: r.item_id, quantity: 1, signature_stage: 1, signature_refine: 5 }));
  const offVampDomRows = cat.V30_VAMPIRE_SIGNATURE_DOMAINS
    .map((r, i) => ({ id: `off-dom-${i}`, user_id: 'u_117', entity_kind: r.entity_kind, entity_id: r.item_id, quantity: 1, is_signature_domain: true, signature_stage: 1, signature_refine: 5 }));
  const db117 = createStrictPgGachaMock({
    users: [{ user_id: 'u_117', signature_tickets: 1, signature_pity: 50, signature_fate_points: 0, signature_wishlist_pet: wishPet }],
    user_pet_items: off117Rows,
    user_domains: offVampDomRows,
    enableRpc: true,
  });
  const seq117 = [0.00001, 0.01, 0.95, 0.0];
  let idx117 = 0;
  sigSvc.__setSupabaseMockForSignatureRelics(db117);
  try {
    const res117 = await sigSvc.rollSignatureGacha('u_117', { count: 1, payWith: 'tickets', rng: () => seq117[idx117++] ?? 0.0 });
    assert.equal(res117.success, true);
    assert.equal(res117.results[0].is_wishlist_drop, true);
    assert.equal(res117.signature_fate_points, 0, '117-all-R5 fallback to Wishlist must NEVER grant fate_points=1');
  } finally {
    sigSvc.__setSupabaseMockForSignatureRelics(undefined);
  }

  // 19c. Mid-10x 3/3 R5 completion early stop (2 at R5, 3rd at R4 -> R5 on Roll 1) + pro-rata refund (8 tickets)
  const dbEarly = createStrictPgGachaMock({
    users: [{ user_id: 'u_early', signature_tickets: 9, signature_pity: 9579, signature_fate_points: 0, signature_wishlist_pet: wishPet }],
    user_pet_items: [
      { id: 'w1', user_id: 'u_early', item_id: wishRelics[0].item_id, quantity: 1, signature_stage: 1, signature_refine: 5 },
      { id: 'w2', user_id: 'u_early', item_id: wishRelics[1].item_id, quantity: 1, signature_stage: 1, signature_refine: 5 },
      { id: 'w3', user_id: 'u_early', item_id: wishRelics[2].item_id, quantity: 1, signature_stage: 1, signature_refine: 4, enchant_grade: 'B' },
    ],
    enableRpc: true,
  });
  sigSvc.__setSupabaseMockForSignatureRelics(dbEarly);
  try {
    const resEarly = await sigSvc.rollSignatureGacha('u_early', { count: 10, payWith: 'tickets', rng: () => 0.01 });
    assert.equal(resEarly.success, true);
    assert.equal(resEarly.rolls_executed, 1);
    assert.equal(resEarly.stopped_early, true);
    assert.equal(resEarly.refunded_tickets, 8);
    assert.equal(resEarly.results[0].from_refine, 4);
    assert.equal(resEarly.results[0].to_refine, 5);
    assert.equal(resEarly.results[0].grade_upgraded, true);
    const w3Row = dbEarly.__tables.user_pet_items.find((r) => r.item_id === wishRelics[2].item_id);
    assert.equal(w3Row.signature_refine, 5);
    assert.equal(w3Row.quantity, 1, 'Auto-refinement R4 -> R5 must keep quantity strictly 1');
    assert.equal(w3Row.enchant_grade, 'S');
  } finally {
    sigSvc.__setSupabaseMockForSignatureRelics(undefined);
  }

  // 19d. Mid-10x crash after Roll 1 commits Cứu Cực at early drop (consuming fate=1 -> 0): DB pity=0, fate=0, pro-rata refund 8 tickets!
  let stdInserts = 0;
  const dbCrash = createStrictPgGachaMock({
    users: [{ user_id: 'u_crash', signature_tickets: 9, signature_pity: 500, signature_fate_points: 1, signature_wishlist_pet: wishPet }],
    enableRpc: true,
    hooks: {
      beforeQuery: async ({ tableName, action }) => {
        if ((tableName === 'user_pet_items' || tableName === 'user_domains') && action === 'insert') {
          stdInserts += 1;
          if (stdInserts === 1) return { code: '57014', message: 'Transient Roll 2 DB timeout' };
        }
        return null;
      },
    },
  });
  const seqCrash = [0.00001, 0.01, 0.0, 0.9, 0.5, 0.5];
  let idxCrash = 0;
  sigSvc.__setSupabaseMockForSignatureRelics(dbCrash);
  try {
    const resCrash = await sigSvc.rollSignatureGacha('u_crash', { count: 10, payWith: 'tickets', rng: () => seqCrash[idxCrash++] ?? 0.9 });
    assert.equal(resCrash.success, false);
    assert.equal(resCrash.partial_rolls_committed, 1);
    assert.equal(dbCrash.__tables.users[0].signature_pity, 0, 'Roll 1 pity=0 must stay committed in DB');
    assert.equal(dbCrash.__tables.users[0].signature_fate_points, 0, 'Roll 1 fate=0 must stay committed in DB');
    assert.equal(resCrash.refunded_tickets, 8, 'Only 9 unexecuted rolls refunded (pro-rata = 8 tickets)');
    assert.equal(dbCrash.__tables.users[0].signature_tickets, 8);
  } finally {
    sigSvc.__setSupabaseMockForSignatureRelics(undefined);
  }
});

test('20. [RT2-06, RT2-10, RT3-07] buySignatureTickets 120/120 R5 block, awakenSignatureRelic CAS + /explorer block + R5 stats', async () => {
  const all120R5 = cat.V26_PUBLIC_SIGNATURE_RELICS.map((r, i) => ({
    id: `m-${i}`,
    user_id: 'whale120',
    item_id: r.item_id,
    quantity: 1,
    signature_stage: 1,
    signature_refine: 5,
    enchant_grade: 'S',
  }));
  const allVampDomR5 = cat.V30_VAMPIRE_SIGNATURE_DOMAINS.map((r, i) => ({
    id: `md-${i}`,
    user_id: 'whale120',
    entity_kind: r.entity_kind,
    entity_id: r.item_id,
    quantity: 1,
    is_signature_domain: true,
    signature_stage: 1,
    signature_refine: 5,
    enchant_grade: 'S',
  }));
  const dbWhale = createStrictPgGachaMock({
    users: [{ user_id: 'whale120', linh_thach: 999999, red_gold_crystals: 200, signature_tickets: 0 }],
    user_pets: [{ pet_id: 1, user_id: 'whale120', pet_type: 'bach_de_kiem_ho_quan', pet_name: 'Bạch Đế', is_evolved: true, is_hon_nguyen: true }],
    user_pet_items: all120R5,
    user_domains: allVampDomR5,
    explorer_expeditions: [
      { user_id: 'whale120', status: 'active', pet_id: 1, pet_type: 'bach_de_kiem_ho_quan', locked_equip_ids: ['sig_weapon_bach_de_kiem_ho_quan'], locked_domain_ids: [] },
    ],
    enableRpc: true,
  });
  sigSvc.__setSupabaseMockForSignatureRelics(dbWhale);
  try {
    // 20a. 120/120 R5 blocks buySignatureTickets for BOTH TT and LT with 0 spent
    const blkTt = await sigSvc.buySignatureTickets('whale120', { method: 'tt', bundles: 1 });
    const blkLt = await sigSvc.buySignatureTickets('whale120', { method: 'lt', tickets: 15 });
    assert.equal(blkTt.success, false);
    assert.equal(blkTt.error, 'ALL_PUBLIC_SIGNATURES_MAXED_R5');
    assert.equal(blkTt.spent_tt, 0);
    assert.equal(blkLt.success, false);
    assert.equal(blkLt.error, 'ALL_PUBLIC_SIGNATURES_MAXED_R5');
    assert.equal(blkLt.spent_lt, 0);
    assert.equal(dbWhale.__tables.users[0].red_gold_crystals, 200);
    assert.equal(dbWhale.__tables.users[0].linh_thach, 999999);

    // 20b. awakenSignatureRelic blocked when item is busy exploring [RT3-07] -> 0 TT spent
    const blkExp = await sigSvc.awakenSignatureRelic('whale120', { itemId: 'sig_weapon_bach_de_kiem_ho_quan' });
    assert.equal(blkExp.success, false);
    assert.equal(blkExp.error, 'ITEM_BUSY_EXPLORING');
    assert.equal(dbWhale.__tables.users[0].red_gold_crystals, 200);

    // 20c. Clear expedition -> awakenSignatureRelic Stage 1 -> 2 returns Stage 2 x R5 stats! [RT2-10] (-80 TT, -80k LT)
    dbWhale.__tables.explorer_expeditions = [];
    const wId = 'sig_weapon_bach_de_kiem_ho_quan';
    const wMeta = cat.V26_SIGNATURE_BY_ID[wId];
    const okAw = await sigSvc.awakenSignatureRelic('whale120', { itemId: wId });
    assert.equal(okAw.success, true);
    assert.equal(okAw.spent_tt, 80);
    assert.equal(okAw.spent_lt, 80000);
    assert.equal(okAw.signature_refine, 5);
    assert.equal(okAw.stats.bonus_atk, Math.round(wMeta.bonus_atk * 1.2 * 1.25));
    assert.equal(okAw.stats.bonus_crit, Number((wMeta.bonus_crit + 4).toFixed(2)));
    assert.equal(dbWhale.__tables.users[0].red_gold_crystals, 120);
    assert.equal(dbWhale.__tables.users[0].linh_thach, 999999 - 80000);

    // 20d. CAS conflict on awakenSignatureRelic (simulate concurrent Stage 2 -> 3 update landing before CAS) -> 409 + LT & TT refunded!
    const casDb = createStrictPgGachaMock({
      users: [{ user_id: 'u_cas', linh_thach: 250000, red_gold_crystals: 200 }],
      user_pets: [{ pet_id: 2, user_id: 'u_cas', pet_type: 'bach_de_kiem_ho_quan', is_evolved: true, is_hon_nguyen: true }],
      user_pet_items: [{ id: 'sig-cas-1', user_id: 'u_cas', item_id: wId, quantity: 1, signature_stage: 2, signature_refine: 3 }],
      enableRpc: true,
      hooks: {
        beforeQuery: async ({ tableName, action, patch }) => {
          if (tableName === 'user_pet_items' && action === 'update' && patch?.signature_stage === 3) {
            // Another node already promoted signature_stage to 3 before our CAS update runs!
            casDb.__tables.user_pet_items[0].signature_stage = 3;
          }
          return null;
        },
      },
    });
    sigSvc.__setSupabaseMockForSignatureRelics(casDb);
    const casRes = await sigSvc.awakenSignatureRelic('u_cas', { itemId: wId });
    assert.equal(casRes.success, false);
    assert.equal(casRes.status, 409);
    assert.equal(casRes.error, 'CONCURRENT_AWAKEN_CONFLICT');
    assert.equal(casDb.__tables.users[0].red_gold_crystals, 200, 'TT must be atomically refunded on 409 CAS conflict');
    assert.equal(casDb.__tables.users[0].linh_thach, 250000, 'LT must be atomically refunded on 409 CAS conflict');
  } finally {
    sigSvc.__setSupabaseMockForSignatureRelics(undefined);
  }
});

test('21. [RT2-06, RT2-08] server.js wishlist route + specialShopService & petBondService atomic TT (zero blind red_gold_crystals overwrite)', async () => {
  // 21a. Static route wiring check in src/server.js
  const srvSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/server.js'), 'utf8');
  assert.match(srvSrc, /setSignatureWishlistPet/, 'server.js must import setSignatureWishlistPet');
  assert.match(srvSrc, /app\.post\(\s*['"]\/api\/signature-gacha\/wishlist['"]/, 'server.js must expose POST /api/signature-gacha/wishlist');
  assert.match(srvSrc, /\/api\/signature-gacha\/roll[\s\S]{0,600}wishlistPet/, 'POST /api/signature-gacha/roll must forward wishlistPet');

  // 21b. Static guard: zero blind users.update({ red_gold_crystals }) in specialShopService.js & petBondService.js
  const shopSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/services/specialShopService.js'), 'utf8');
  const bondSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/services/petBondService.js'), 'utf8');
  assert.match(shopSrc, /adjustUserRedGoldCrystalsAtomic/, 'specialShopService.js must use adjustUserRedGoldCrystalsAtomic');
  assert.match(bondSrc, /adjustUserRedGoldCrystalsAtomic/, 'petBondService.js must use adjustUserRedGoldCrystalsAtomic');
  assert.doesNotMatch(shopSrc, /\.update\(\{[^}]*red_gold_crystals/, 'specialShopService.js must have ZERO blind red_gold_crystals updates');
  assert.doesNotMatch(bondSrc, /persistUserPatch\([^)]*red_gold_crystals/, 'petBondService.js must have ZERO blind red_gold_crystals updates');

  // 21c. Behavioral atomic TT test on specialShopService.convertLtToCrystals & buySpecialShopItem via RPC mock
  const sundayNoon = new Date('2026-04-12T05:00:00Z'); // Sunday 12:00 UTC+7
  const shopUid = '900000000000000121';
  const dbShop = createStrictPgGachaMock({
    users: [{ user_id: shopUid, username: 'ShopUser', level: 50, linh_thach: 50000, red_gold_crystals: 30 }],
    enableRpc: true,
  });
  specialShopSvc.__setSupabaseMockForSpecialShop(dbShop);
  try {
    const conv = await specialShopSvc.convertLtToCrystals(shopUid, 10, { now: sundayNoon, bypassSchedule: true });
    assert.equal(conv.success, true, `convertLtToCrystals failed: ${conv.message}`);
    assert.equal(dbShop.__tables.users[0].red_gold_crystals, 40);
    assert.equal(
      dbShop.__rpcCalls.some((c) => c.fnName === 'rpc_adjust_user_red_gold_crystals' && c.params.p_delta === 10),
      true,
      'convertLtToCrystals must credit TT via rpc_adjust_user_red_gold_crystals',
    );

    const buyRes = await specialShopSvc.buySpecialShopItem(shopUid, 'chaos_essence_shard', 1, { now: sundayNoon, bypassSchedule: true });
    assert.equal(buyRes.success, true, `buySpecialShopItem failed: ${buyRes.message}`);
    assert.equal(
      dbShop.__rpcCalls.some((c) => c.fnName === 'rpc_adjust_user_red_gold_crystals' && c.params.p_delta < 0),
      true,
      'buySpecialShopItem must deduct TT via rpc_adjust_user_red_gold_crystals',
    );
  } finally {
    specialShopSvc.__setSupabaseMockForSpecialShop(undefined);
  }

  // 21d. Behavioral atomic TT test on petBondService.giftToPet ('red_gold_crystals') via RPC mock
  const bondUid = '900000000000000122';
  const dbBond = createStrictPgGachaMock({
    users: [{ user_id: bondUid, username: 'BondUser', level: 50, linh_thach: 10000, red_gold_crystals: 20, farm_essence: 0 }],
    user_pets: [{
      pet_id: 77,
      user_id: bondUid,
      pet_type: 'bach_de_kiem_ho_quan',
      pet_name: 'Bạch Đế Kiếm Hổ Quân',
      is_active: true,
      affection_points: 0,
      affection_tier: 0,
    }],
    enableRpc: true,
  });
  petBondSvc.__setSupabaseMockForPetBond(dbBond);
  try {
    const gRes = await petBondSvc.giftToPet(bondUid, 'red_gold_crystals', 2, { now: sundayNoon });
    assert.equal(gRes.success, true, `giftToPet failed: ${gRes.message}`);
    assert.equal(dbBond.__tables.users[0].red_gold_crystals, 18);
    assert.equal(
      dbBond.__rpcCalls.some((c) => c.fnName === 'rpc_adjust_user_red_gold_crystals' && c.params.p_delta === -2),
      true,
      'petBondService.giftToPet must deduct TT via rpc_adjust_user_red_gold_crystals',
    );
  } finally {
    petBondSvc.__setSupabaseMockForPetBond(undefined);
  }
});

test('22. Fix Round 1 [CAS Hardening]: k>=2 10x drop skips blind pre-drop pity sync & fallback restore uses CAS predicates', async () => {
  const wishPet = 'bach_de_kiem_ho_quan';

  // 22a. Roll 1 = common, concurrent node mutates DB signature_pity=500, Roll 2 = cuu_cuc:
  //      MUST NOT run blind pre-drop users.update; rpc_claim_signature_drop receives original persistedPity=100 -> PITY_STATE_CONFLICT, DB stays 500!
  let blindUserPityUpdates = 0;
  let stdInsertSeen = 0;
  const dbRace = createStrictPgGachaMock({
    users: [{ user_id: 'u_cas_k2', signature_tickets: 9, signature_pity: 100, signature_fate_points: 0, signature_wishlist_pet: wishPet }],
    enableRpc: true,
    hooks: {
      beforeQuery: async ({ tableName, action, patch }) => {
        if (tableName === 'users' && action === 'update' && patch && 'signature_pity' in patch) {
          blindUserPityUpdates += 1;
        }
        if (tableName === 'user_pet_items' && action === 'insert') {
          stdInsertSeen += 1;
          if (stdInsertSeen === 1) {
            // Concurrent node commits pity=500 between Roll 1 and Roll 2!
            dbRace.__tables.users[0].signature_pity = 500;
          }
        }
        return null;
      },
    },
  });
  // Roll 1: tier=0.9 (common), grade=0.9 (D), branch=0.1 (equipment), pick=0.1 -> commits Roll 1, concurrent node sets DB pity=500
  // Roll 2: tier=0.00001 (cuu_cuc), grade=0.01 (S), branch=0.1 (wishlist), pick=0.0 -> calls RPC with expectedPity=100 -> PITY_STATE_CONFLICT!
  const seqRace = [0.9, 0.9, 0.1, 0.1, 0.00001, 0.01, 0.1, 0.0];
  let idxRace = 0;
  sigSvc.__setSupabaseMockForSignatureRelics(dbRace);
  try {
    const resRace = await sigSvc.rollSignatureGacha('u_cas_k2', {
      count: 10,
      payWith: 'tickets',
      rng: () => seqRace[idxRace++] ?? 0.9,
    });
    assert.equal(resRace.success, false);
    assert.match(resRace.message, /PITY_STATE_CONFLICT/);
    assert.equal(blindUserPityUpdates, 0, 'Must NOT execute any blind pre-drop or conflict-clobbering users.update({ signature_pity })');
    const claimCall = dbRace.__rpcCalls.find((c) => c.fnName === 'rpc_claim_signature_drop');
    assert.ok(claimCall, 'rpc_claim_signature_drop must have been called');
    assert.equal(claimCall.params.p_expected_pity, 100, 'RPC must receive original persistedPity=100 (NOT unsynced 101)');
    assert.equal(claimCall.params.p_expected_fate, 0);
    assert.equal(dbRace.__tables.users[0].signature_pity, 500, 'Concurrent node DB pity=500 must NOT be clobbered');
    assert.equal(dbRace.__tables.user_pet_items.filter((r) => String(r.item_id).startsWith('sig_')).length, 0, 'Zero signature relic granted on conflict');
  } finally {
    sigSvc.__setSupabaseMockForSignatureRelics(undefined);
  }

  // 22b. Non-raced k=2 cuu_cuc drop inside 10x succeeds cleanly with ZERO pre-drop users.update and p_expected_pity=100
  let preDropUpdatesOk = 0;
  const dbCleanK2 = createStrictPgGachaMock({
    users: [{ user_id: 'u_cas_ok', signature_tickets: 9, signature_pity: 100, signature_fate_points: 0, signature_wishlist_pet: wishPet }],
    enableRpc: true,
    hooks: {
      beforeQuery: async ({ tableName, action, patch }) => {
        if (tableName === 'users' && action === 'update' && patch && 'signature_pity' in patch) {
          preDropUpdatesOk += 1;
        }
        return null;
      },
    },
  });
  // Roll 1: common (equipment); Roll 2: cuu_cuc wishlist; Rolls 3..10: common (final pity=8 persisted once at end of loop)
  const seqOk = [0.9, 0.9, 0.1, 0.1, 0.00001, 0.01, 0.1, 0.0];
  let idxOk = 0;
  sigSvc.__setSupabaseMockForSignatureRelics(dbCleanK2);
  try {
    const resOk = await sigSvc.rollSignatureGacha('u_cas_ok', {
      count: 10,
      payWith: 'tickets',
      rng: () => seqOk[idxOk++] ?? 0.9,
    });
    assert.equal(resOk.success, true);
    const claimCallOk = dbCleanK2.__rpcCalls.find((c) => c.fnName === 'rpc_claim_signature_drop');
    assert.equal(claimCallOk.params.p_expected_pity, 100);
    assert.equal(preDropUpdatesOk, 1, 'Only final end-of-10x pity persist (0 pre-drop blind updates!)');
    assert.equal(dbCleanK2.__tables.users[0].signature_pity, 8);
  } finally {
    sigSvc.__setSupabaseMockForSignatureRelics(undefined);
  }

  // 22c. Non-RPC fallback catch (grantErr): compensating restore MUST include CAS predicates
  //      .eq('signature_pity', nextPity).eq('signature_fate_points', nextFate) and NOT clobber concurrent writer!
  let restoreFilters = null;
  const dbFallbackRace = createStrictPgGachaMock({
    users: [{ user_id: 'u_fb_cas', signature_tickets: 1, signature_pity: 9579, signature_fate_points: 0, signature_wishlist_pet: wishPet }],
    enableRpc: false,
    hooks: {
      beforeQuery: async ({ tableName, action, patch, filters }) => {
        if (tableName === 'user_pet_items' && action === 'insert') {
          // Concurrent writer moves DB to (777, 1) right before our item insert fails!
          dbFallbackRace.__tables.users[0].signature_pity = 777;
          dbFallbackRace.__tables.users[0].signature_fate_points = 1;
          return { code: '57014', message: 'Simulated grant failure under contention' };
        }
        if (tableName === 'users' && action === 'update' && patch?.signature_pity === 9579) {
          restoreFilters = filters.map((f) => ({ ...f }));
        }
        return null;
      },
    },
  });
  sigSvc.__setSupabaseMockForSignatureRelics(dbFallbackRace);
  try {
    const resFb = await sigSvc.rollSignatureGacha('u_fb_cas', { count: 1, payWith: 'tickets', rng: () => 0.1 });
    assert.equal(resFb.success, false);
    assert.ok(restoreFilters, 'Compensating restore update must have executed');
    assert.equal(
      restoreFilters.some((f) => f.op === 'eq' && f.col === 'signature_pity' && f.val === 0),
      true,
      'Compensating restore must filter by .eq("signature_pity", nextPity)',
    );
    assert.equal(
      restoreFilters.some((f) => f.op === 'eq' && f.col === 'signature_fate_points' && f.val === 0),
      true,
      'Compensating restore must filter by .eq("signature_fate_points", nextFate)',
    );
    assert.equal(dbFallbackRace.__tables.users[0].signature_pity, 777, 'CAS restore must NOT clobber concurrent writer pity=777');
    assert.equal(dbFallbackRace.__tables.users[0].signature_fate_points, 1, 'CAS restore must NOT clobber concurrent writer fate=1');
  } finally {
    sigSvc.__setSupabaseMockForSignatureRelics(undefined);
  }

  // 22d. Non-RPC fallback catch without concurrent contention cleanly restores (9579, 0)
  const dbFallbackClean = createStrictPgGachaMock({
    users: [{ user_id: 'u_fb_ok', signature_tickets: 1, signature_pity: 9579, signature_fate_points: 0, signature_wishlist_pet: wishPet }],
    enableRpc: false,
    hooks: {
      beforeQuery: async ({ tableName, action }) => {
        if (tableName === 'user_pet_items' && action === 'insert') {
          return { code: '57014', message: 'Simulated transient item insert failure' };
        }
        return null;
      },
    },
  });
  sigSvc.__setSupabaseMockForSignatureRelics(dbFallbackClean);
  try {
    const resFbClean = await sigSvc.rollSignatureGacha('u_fb_ok', { count: 1, payWith: 'tickets', rng: () => 0.1 });
    assert.equal(resFbClean.success, false);
    assert.equal(dbFallbackClean.__tables.users[0].signature_pity, 9579, 'Uncontended CAS restore recovers original pity=9579');
    assert.equal(dbFallbackClean.__tables.users[0].signature_fate_points, 0, 'Uncontended CAS restore recovers original fate=0');
  } finally {
    sigSvc.__setSupabaseMockForSignatureRelics(undefined);
  }
});

// =============================================================================
// TASK 4 TDD SUITE: /explorer No-Drop, /pet Equipped Sync, 3v3 Auto-Fill,
//                   Profile 1v1 2-Step Fallback, buildTest & wikiMe [RT3-01..06, RT3-08, RT1-04]
// =============================================================================

function createTask4MockDb(seed = {}, opts = {}) {
  let nextId = 5000;
  const tables = {};
  for (const [k, rows] of Object.entries(seed)) {
    tables[k] = (rows || []).map((r) => ({ ...r }));
  }
  const dropCols = opts.missingColumnsByTable || {};

  function getTable(name) {
    if (!tables[name]) tables[name] = [];
    return tables[name];
  }

  return {
    __tables: tables,
    from(tableName) {
      let action = 'select';
      let selectCols = '*';
      let payload = null;
      const filters = [];
      let wantSingle = false;
      let wantMaybeSingle = false;

      const matches = (row) => filters.every((f) => {
        if (f.op === 'eq') return String(row[f.col]) === String(f.val);
        if (f.op === 'neq') return String(row[f.col]) !== String(f.val);
        if (f.op === 'gt') return Number(row[f.col]) > Number(f.val);
        if (f.op === 'lte') return Number(row[f.col]) <= Number(f.val);
        if (f.op === 'in') return f.val.map(String).includes(String(row[f.col]));
        if (f.op === 'is') return f.val === null ? (row[f.col] === null || row[f.col] === undefined) : row[f.col] === f.val;
        if (f.op === 'not_is_null') return row[f.col] !== null && row[f.col] !== undefined;
        return true;
      });

      const exec = async () => {
        // Simulate missing column error when configured (e.g. pre-migration signature_refine)
        const missingCols = dropCols[tableName] || [];
        if (action === 'select' && selectCols && selectCols !== '*' && missingCols.length > 0) {
          const requested = String(selectCols).split(',').map((s) => s.trim());
          const bad = requested.find((c) => missingCols.includes(c));
          if (bad) {
            return { data: null, error: { code: '42703', message: `column ${tableName}.${bad} does not exist` } };
          }
        }

        // Virtual view support for v_user_equipped_items
        if (tableName === 'v_user_equipped_items' && action === 'select') {
          const upi = getTable('user_pet_items');
          const joined = upi.filter(matches).map((r) => {
            const meta = cat.EQUIPMENT_BY_ID[r.item_id] || {};
            return {
              ...meta,
              ...r,
              item_type: r.item_type || meta.item_type || r.slot || 'weapon',
            };
          });
          if (wantMaybeSingle || wantSingle) return { data: joined[0] || null, error: null };
          return { data: joined, error: null };
        }

        const list = getTable(tableName);
        if (action === 'select') {
          const rows = list.filter(matches).map((r) => ({ ...r }));
          if (wantMaybeSingle) return { data: rows[0] || null, error: null };
          if (wantSingle) {
            return rows[0] ? { data: rows[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'not found' } };
          }
          return { data: rows, error: null };
        }
        if (action === 'insert') {
          const items = Array.isArray(payload) ? payload : [payload];
          const inserted = items.map((it) => {
            const obj = { id: it.id ?? (++nextId), drop_id: it.drop_id ?? `drop_${nextId}`, ...it };
            list.push(obj);
            return { ...obj };
          });
          if (wantMaybeSingle || wantSingle) return { data: inserted[0] || null, error: null };
          return { data: inserted, error: null };
        }
        if (action === 'upsert') {
          const items = Array.isArray(payload) ? payload : [payload];
          const out = [];
          for (const it of items) {
            const idx = list.findIndex((r) => r.user_id && it.user_id && String(r.user_id) === String(it.user_id));
            if (idx >= 0) {
              Object.assign(list[idx], it);
              out.push({ ...list[idx] });
            } else {
              const obj = { id: ++nextId, ...it };
              list.push(obj);
              out.push({ ...obj });
            }
          }
          if (wantMaybeSingle || wantSingle) return { data: out[0] || null, error: null };
          return { data: out, error: null };
        }
        if (action === 'update') {
          const matched = list.filter(matches);
          for (const m of matched) Object.assign(m, payload);
          const cloned = matched.map((r) => ({ ...r }));
          if (wantMaybeSingle || wantSingle) return { data: cloned[0] || null, error: null };
          return { data: cloned, error: null };
        }
        if (action === 'delete') {
          const removed = [];
          tables[tableName] = list.filter((r) => {
            if (matches(r)) {
              removed.push({ ...r });
              return false;
            }
            return true;
          });
          return { data: removed, error: null };
        }
        return { data: [], error: null };
      };

      const q = {
        select(cols) { selectCols = cols || '*'; return q; },
        insert(v) { action = 'insert'; payload = v; return q; },
        upsert(v) { action = 'upsert'; payload = v; return q; },
        update(v) { action = 'update'; payload = { ...v }; return q; },
        delete() { action = 'delete'; return q; },
        eq(col, val) { filters.push({ op: 'eq', col, val }); return q; },
        neq(col, val) { filters.push({ op: 'neq', col, val }); return q; },
        gt(col, val) { filters.push({ op: 'gt', col, val }); return q; },
        lte(col, val) { filters.push({ op: 'lte', col, val }); return q; },
        in(col, val) { filters.push({ op: 'in', col, val: Array.isArray(val) ? val : [val] }); return q; },
        is(col, val) { filters.push({ op: 'is', col, val }); return q; },
        not(col, op, val) {
          if (op === 'is' && val === null) filters.push({ op: 'not_is_null', col });
          return q;
        },
        order() { return q; },
        limit() { return q; },
        maybeSingle() { wantMaybeSingle = true; return exec(); },
        single() { wantSingle = true; return exec(); },
        then(resolve, reject) { return exec().then(resolve, reject); },
      };
      return q;
    },
  };
}

test('23. [RT3-01] /explorer death protects ALL Cứu Cực relics (no delete, no map drop), UI label, salvage block & qty=1 clamp', async () => {
  const pubSig = sigCat.V26_PUBLIC_SIGNATURE_RELICS.find((r) => r.item_type === 'weapon');
  const userId = '900000000000000401';

  // 1. Live expedition death: public Cứu Cực MUST return to bag with stage & refine intact, ZERO map drops
  const deathDb = createTask4MockDb({
    users: [{ user_id: userId, username: 'ExplorerTester', level: 50, linh_thach: 1000 }],
    explorer_expeditions: [{
      expedition_id: 'exp-t4-death',
      user_id: userId,
      map_id: 'map_01_linh_lam',
      duration_hours: 2,
      pet_id: 401,
      pet_type: pubSig.signature_pet_type,
      locked_equip_ids: [pubSig.item_id],
      locked_domain_ids: [],
      loadout_power: 5000,
      status: 'active',
      started_at: new Date(Date.now() - 3 * 3600_000).toISOString(),
      ends_at: new Date(Date.now() - 60_000).toISOString(),
      food_id: null,
      admin_override: null,
    }],
    user_pets: [{
      pet_id: 401,
      user_id: userId,
      pet_type: pubSig.signature_pet_type,
      pet_name: pubSig.owner_pet_name,
      is_active: true,
      is_unique: true,
      status: 'exploring',
      level: 80,
      star: 10,
      atk: 500,
      def: 500,
      spd: 500,
      power_score: 5000,
      enchant_grade: 'S',
      quantity: 1,
    }],
    user_pet_items: [{
      id: 901,
      user_id: userId,
      item_id: pubSig.item_id,
      equipped_to_pet: pubSig.signature_pet_type,
      slot: 'weapon',
      quantity: 1,
      non_gacha_qty: 0,
      enchant_grade: 'S',
      signature_stage: 3,
      signature_refine: 5,
    }],
    explorer_map_drops: [],
    user_loadouts: [],
  });

  explorerSvc.__setSupabaseMockForExplorer(deathDb);
  try {
    const res = await explorerSvc.claimExpedition(userId, { rng: () => 0.9999, now: new Date() });
    assert.equal(res.success, true);
    assert.equal(res.survived, false);
    assert.equal(deathDb.__tables.user_pet_items.length, 1, 'Cứu Cực must NOT be deleted on /explorer death');
    assert.equal(deathDb.__tables.user_pet_items[0].item_id, pubSig.item_id);
    assert.equal(deathDb.__tables.user_pet_items[0].signature_stage, 3, 'signature_stage preserved on death');
    assert.equal(deathDb.__tables.user_pet_items[0].signature_refine, 5, 'signature_refine preserved on death');
    assert.equal(deathDb.__tables.explorer_map_drops.length, 0, 'Cứu Cực must NEVER drop to explorer_map_drops');
    assert.equal(res.outcome.droppedItems.length, 0);
    assert.ok(res.outcome.returnedUniqueItems.includes(pubSig.item_name));

    // 2. UI protection label in getExplorerLoadoutEditor
    const picker = await explorerSvc.getExplorerLoadoutEditor(userId, 'weapon');
    assert.equal(picker.success, true);
    const sigLine = picker.items.find((it) => it.id === pubSig.item_id)?.line || '';
    assert.ok(sigLine.includes(' • Cứu Cực — Không Mất'), `Expected Cứu Cực protection tag, got: ${sigLine}`);
  } finally {
    explorerSvc.__setSupabaseMockForExplorer(undefined);
  }

  // 3. Defense-in-depth: salvage loop skips Cứu Cực AND grantEquipmentPreserveGrade blocks salvage & clamps qty=1
  const salvUser = '900000000000000402';
  const salvDb = createTask4MockDb({
    users: [{ user_id: salvUser, username: 'Salvager', level: 80, linh_thach: 5000 }],
    explorer_expeditions: [{
      expedition_id: 'exp-t4-salvage',
      user_id: salvUser,
      map_id: 'map_01_linh_lam',
      duration_hours: 2,
      pet_id: 402,
      pet_type: 'hoa_thach_nham_nham',
      locked_equip_ids: [],
      locked_domain_ids: [],
      pet_power: 900000,
      map_power: 10000,
      status: 'active',
      started_at: new Date(Date.now() - 3 * 3600_000).toISOString(),
      ends_at: new Date(Date.now() - 60_000).toISOString(),
      food_id: null,
      admin_override: null,
    }],
    user_pets: [{
      pet_id: 402,
      user_id: salvUser,
      pet_type: 'hoa_thach_nham_nham',
      pet_name: 'Hóa Thạch Nham Nham Thú',
      is_active: true,
      status: 'exploring',
      level: 80,
      star: 10,
      atk: 5000,
      def: 5000,
      spd: 5000,
      power_score: 900000,
      enchant_grade: 'S',
      quantity: 1,
    }],
    user_pet_items: [{
      id: 902,
      user_id: salvUser,
      item_id: pubSig.item_id,
      equipped_to_pet: null,
      slot: null,
      quantity: 1,
      enchant_grade: 'A',
      signature_stage: 2,
      signature_refine: 2,
    }],
    explorer_map_drops: [{
      drop_id: 'drop_illegal_sig',
      map_id: 'map_01_linh_lam',
      min_duration_hours: 2,
      item_id: pubSig.item_id,
      item_type: 'weapon',
      enchant_grade: 'S',
      dropped_by_user_id: '900000000000000999',
      status: 'available',
      dropped_at: new Date(Date.now() - 3600_000).toISOString(),
    }],
    user_inventory: [],
  });
  explorerSvc.__setSupabaseMockForExplorer(salvDb);
  try {
    const survRes = await explorerSvc.claimExpedition(salvUser, { rng: () => 0.01, forceSalvage: true, now: new Date() });
    assert.equal(survRes.success, true);
    assert.equal(survRes.survived, true);
    assert.equal(salvDb.__tables.user_pet_items[0].quantity, 1, 'Salvage loop must NEVER bump Cứu Cực quantity > 1');
    assert.equal(salvDb.__tables.explorer_map_drops[0].status, 'available', 'Cứu Cực candidate skipped cleanly');

    // Direct grantEquipmentPreserveGrade defense check
    assert.equal(typeof explorerSvc.grantEquipmentPreserveGrade, 'function', 'grantEquipmentPreserveGrade exported for defense verification');
    const blockSalv = await explorerSvc.grantEquipmentPreserveGrade(salvUser, pubSig.item_id, 'S', 'explorer_salvage');
    assert.equal(blockSalv.ok, false);
    assert.equal(blockSalv.blocked, true);
    assert.equal(blockSalv.error, 'SIGNATURE_RELIC_SALVAGE_BLOCKED');

    const dupAdmin = await explorerSvc.grantEquipmentPreserveGrade(salvUser, pubSig.item_id, 'S', 'admin_grant');
    assert.equal(dupAdmin.ok, true);
    assert.equal(salvDb.__tables.user_pet_items[0].quantity, 1, 'Duplicate signature grant strictly keeps quantity === 1');
    assert.equal(salvDb.__tables.user_pet_items[0].enchant_grade, 'S', 'Higher enchant_grade still preserved');
  } finally {
    explorerSvc.__setSupabaseMockForExplorer(undefined);
  }
});

test('24. [RT3-04, RT3-05] computeExplorerLoadoutPower includes signature_stage x signature_refine x Grade S (1.50x) & off-owner clamp', () => {
  const pubSig = sigCat.V26_PUBLIC_SIGNATURE_RELICS.find((r) => r.item_type === 'weapon');
  assert.equal(cat.getEnchantMultiplier('S'), 1.50);

  const ownerPet = {
    pet_type: pubSig.signature_pet_type,
    element: pubSig.element,
    level: 100,
    star: 10,
    atk: 1000,
    def: 1000,
    spd: 1000,
    enchant_grade: 'S',
  };
  const noBuffCtx = { couplePowerPct: 0, rolePetPowerPct: 0, bondPetPowerPct: 0 };

  const pS1R1 = explorerSvc.computeExplorerLoadoutPower(ownerPet, [{ item_id: pubSig.item_id, enchant_grade: 'S', signature_stage: 1, signature_refine: 1 }], null, noBuffCtx);
  const pS3R1 = explorerSvc.computeExplorerLoadoutPower(ownerPet, [{ item_id: pubSig.item_id, enchant_grade: 'S', signature_stage: 3, signature_refine: 1 }], null, noBuffCtx);
  const pS3R5 = explorerSvc.computeExplorerLoadoutPower(ownerPet, [{ item_id: pubSig.item_id, enchant_grade: 'S', signature_stage: 3, signature_refine: 5 }], null, noBuffCtx);
  assert.ok(pS3R5 > pS3R1 && pS3R1 > pS1R1, `Expected S3+R5 (${pS3R5}) > S3+R1 (${pS3R1}) > S1+R1 (${pS1R1})`);

  // Off-owner clamps to Stage 1 x Refine (NOT Stage 3!)
  const wrongPet = { ...ownerPet, pet_type: 'hoa_thach_nham_nham', element: 'Thổ' };
  const pOffS3R5 = explorerSvc.computeExplorerLoadoutPower(wrongPet, [{ item_id: pubSig.item_id, enchant_grade: 'S', signature_stage: 3, signature_refine: 5 }], null, noBuffCtx);
  const pOffS1R5 = explorerSvc.computeExplorerLoadoutPower(wrongPet, [{ item_id: pubSig.item_id, enchant_grade: 'S', signature_stage: 1, signature_refine: 5 }], null, noBuffCtx);
  assert.equal(pOffS3R5, pOffS1R5, 'Off-owner Explorer power must clamp Stage 3 to Stage 1');
});

test('25. [RT3-02, RT3-08] teamTowerService cuu_cuc=11, 2-Pass owner-first autoFill, locked_equip_ids & lineup card cache signature', async () => {
  const sig1 = sigCat.V26_PUBLIC_SIGNATURE_RELICS.find((r) => r.item_type === 'weapon');
  const sig2 = sigCat.V26_PUBLIC_SIGNATURE_RELICS.find(
    (r) => r.item_type === 'weapon' && r.signature_pet_type !== sig1.signature_pet_type,
  );
  const mythicWeapon = cat.EQUIPMENT_CATALOG.find((e) => e.item_type === 'weapon' && e.rarity_key === 'mythic' && !e.is_signature);
  const commonWeapon = cat.EQUIPMENT_CATALOG.find((e) => e.item_type === 'weapon' && e.rarity_key === 'common');
  const busySigGem = sigCat.V26_PUBLIC_SIGNATURE_RELICS.find((r) => r.item_type === 'gem' && r.signature_pet_type === sig1.signature_pet_type);
  const freeMythicGem = cat.EQUIPMENT_CATALOG.find((e) => e.item_type === 'gem' && e.rarity_key === 'mythic' && !e.is_signature);

  const uid = '900000000000000405';
  const ttDb = createTask4MockDb({
    users: [{ user_id: uid, username: 'TowerTester', level: 80, linh_thach: 10000 }],
    user_pets: [
      // Slot 0 (strongest pet): NO signature weapon in pool
      { pet_id: 1, user_id: uid, pet_type: 'hoa_thach_nham_nham', pet_name: 'Hóa Thạch Nham Nham Thú', element: 'Thổ', level: 100, star: 10, power_score: 90000, enchant_grade: 'S', status: 'ready', quantity: 1 },
      // Slot 1: rightful owner of sig1
      { pet_id: 2, user_id: uid, pet_type: sig1.signature_pet_type, pet_name: sig1.owner_pet_name, element: sig1.element, level: 95, star: 10, power_score: 80000, enchant_grade: 'S', status: 'ready', quantity: 1 },
      // Slot 2: rightful owner of sig2
      { pet_id: 3, user_id: uid, pet_type: sig2.signature_pet_type, pet_name: sig2.owner_pet_name, element: sig2.element, level: 90, star: 10, power_score: 70000, enchant_grade: 'S', status: 'ready', quantity: 1 },
    ],
    user_pet_items: [
      { id: 10, user_id: uid, item_id: commonWeapon.item_id, enchant_grade: 'S', quantity: 1 },
      { id: 11, user_id: uid, item_id: mythicWeapon.item_id, enchant_grade: 'S', quantity: 1 },
      { id: 12, user_id: uid, item_id: sig1.item_id, enchant_grade: 'S', signature_stage: 3, signature_refine: 5, quantity: 1 },
      { id: 13, user_id: uid, item_id: sig2.item_id, enchant_grade: 'A', signature_stage: 2, signature_refine: 2, quantity: 1 },
      // Busy exploring signature gem (qty=1) must be excluded via locked_equip_ids!
      { id: 14, user_id: uid, item_id: busySigGem.item_id, enchant_grade: 'S', signature_stage: 3, signature_refine: 5, quantity: 1 },
      { id: 15, user_id: uid, item_id: freeMythicGem.item_id, enchant_grade: 'S', quantity: 1 },
    ],
    user_domains: [],
    explorer_expeditions: [{
      expedition_id: 'exp-tt-busy',
      user_id: uid,
      status: 'active',
      pet_id: 999,
      pet_type: 'bach_ho',
      locked_equip_ids: [busySigGem.item_id],
      locked_domain_ids: [],
    }],
    user_team_tower: [],
    user_roles: [],
    user_quanli_profiles: [],
  });

  const fillRes = await teamTowerSvc.autoFillTeamTower(uid, { supabase: ttDb });
  assert.equal(fillRes.success, true, `autoFillTeamTower failed: ${fillRes.message}`);
  const slotByPet = Object.fromEntries(fillRes.slots.map((s) => [String(s.pet_id), s]));
  assert.equal(slotByPet['2'].weapon_id, sig1.item_id, 'Owner Slot #2 must get sig1 via Pass 1');
  assert.equal(slotByPet['3'].weapon_id, sig2.item_id, 'Owner Slot #3 must get sig2 via Pass 1');
  assert.equal(slotByPet['1'].weapon_id, mythicWeapon.item_id, 'Non-owner Slot #1 gets strongest remaining weapon (mythic > common)');
  // [RT3-08] Busy gem via locked_equip_ids must NOT be assigned to ANY slot
  for (const s of fillRes.slots) {
    assert.notEqual(s.gem_id, busySigGem.item_id, 'Busy /explorer gem in locked_equip_ids must be excluded from 3v3 autoFill');
  }

  // [RT3-02] computeTeamTowerCardSignature invalidates on signature_stage, signature_refine, gem_evo, soul_evo
  const baseCard = {
    userId: uid,
    current_floor: 120,
    attempts_today: 1,
    slots: [{
      pet_id: 2,
      pet_type: sig1.signature_pet_type,
      level: 95,
      star: 10,
      enchant_grade: 'S',
      weapon_id: sig1.item_id,
      weapon: { item_id: sig1.item_id, enchant_grade: 'S', signature_stage: 1, signature_refine: 1 },
      gem_id: busySigGem.item_id,
      gem: { item_id: busySigGem.item_id, enchant_grade: 'S', is_evolved: false, signature_stage: 1, signature_refine: 1 },
      soul_id: null,
      soul: null,
    }],
  };
  const h1 = teamTowerRenderer.computeTeamTowerCardSignature(baseCard);
  const cStage = structuredClone(baseCard);
  cStage.slots[0].weapon.signature_stage = 2;
  const h2 = teamTowerRenderer.computeTeamTowerCardSignature(cStage);
  const cRefine = structuredClone(cStage);
  cRefine.slots[0].weapon.signature_refine = 4;
  const h3 = teamTowerRenderer.computeTeamTowerCardSignature(cRefine);
  const cGemEvo = structuredClone(cRefine);
  cGemEvo.slots[0].gem.is_evolved = true;
  const h4 = teamTowerRenderer.computeTeamTowerCardSignature(cGemEvo);
  assert.notEqual(h1, h2, 'weapon signature_stage change must invalidate card signature');
  assert.notEqual(h2, h3, 'weapon signature_refine change must invalidate card signature');
  assert.notEqual(h3, h4, 'gem_evo change must invalidate card signature');
});

test('26. [RT3-03, RT3-07, RT3-08] inventoryService: cuu_cuc dismantle=0, setActivePet sync, /phapbao live pet, dismantle rebind & /inv sig fields', async () => {
  // 1. getGachaDismantleValue('item', 'cuu_cuc') === 0
  assert.equal(invSvc.getGachaDismantleValue('item', 'cuu_cuc'), 0, 'Cứu Cực dismantle value must be 0');

  const pubSig = sigCat.V26_PUBLIC_SIGNATURE_RELICS.find((r) => r.item_type === 'weapon');
  const uid = '900000000000000406';
  const tempPetType = cat.PET_CATALOG.find(
    (p) => p.rarity_key === 'common' && p.pet_type !== 'hoa_thach_nham_nham' && p.pet_type !== pubSig.signature_pet_type,
  ).pet_type;

  const invDb = createTask4MockDb({
    users: [{ user_id: uid, username: 'InvTester', level: 80, linh_thach: 10000, active_loadout_slot: 1 }],
    user_pets: [
      { pet_id: 601, user_id: uid, pet_type: tempPetType, pet_name: 'Temp Common Pet', element: 'Thổ', level: 10, star: 1, power_score: 500, is_active: true, status: 'ready', quantity: 1 },
      { pet_id: 602, user_id: uid, pet_type: pubSig.signature_pet_type, pet_name: pubSig.owner_pet_name, element: pubSig.element, level: 80, star: 10, power_score: 50000, is_active: false, status: 'ready', quantity: 1 },
    ],
    user_pet_items: [
      {
        id: 701,
        user_id: uid,
        item_id: pubSig.item_id,
        equipped_to_pet: tempPetType,
        slot: 'weapon',
        quantity: 1,
        enchant_grade: 'S',
        signature_stage: 3,
        signature_refine: 4,
      },
    ],
    user_inventory: [],
    user_domains: [],
    user_loadouts: [],
    user_team_tower: [],
    user_roles: [],
  });

  invSvc.__setSupabaseMockForInventory(invDb);
  try {
    // Before swap: active pet is tempPetType -> /phapbao marks off-owner with Stage 1 x R4
    const eqBefore = await invSvc.getUserEquipment(uid);
    const sigBefore = eqBefore.items.find((it) => it.item_id === pubSig.item_id);
    assert.equal(sigBefore.signature_off_owner, true);
    assert.equal(sigBefore.signature_dormant, false);
    assert.equal(sigBefore.signature_stage, 3);
    assert.equal(sigBefore.signature_effective_stage, 1);
    assert.equal(sigBefore.signature_refine, 4);
    assert.ok(sigBefore.item_name.includes(cat.SIGNATURE_OFF_OWNER_LABEL));
    assert.equal(sigBefore.rarity, 'Cứu Cực (Bậc 1 • R4)');
    assert.equal(sigBefore.bonus_crit, Number((pubSig.bonus_crit + 3).toFixed(2)));

    // 2. setActivePet -> MUST sync user_pet_items.equipped_to_pet to owner pet!
    const swapRes = await invSvc.setActivePet(uid, String(602));
    assert.equal(swapRes.success, true);
    assert.equal(invDb.__tables.user_pet_items[0].equipped_to_pet, pubSig.signature_pet_type, 'setActivePet must sync equipped_to_pet');
    assert.equal(invDb.__tables.user_pet_items[0].slot, 'weapon');

    // 3. /phapbao after swap -> Active (off_owner=false, effective_stage=3, R4)
    const eqAfter = await invSvc.getUserEquipment(uid);
    const sigAfter = eqAfter.items.find((it) => it.item_id === pubSig.item_id);
    assert.equal(sigAfter.signature_off_owner, false);
    assert.equal(sigAfter.signature_dormant, false);
    assert.equal(sigAfter.signature_effective_stage, 3);
    assert.equal(sigAfter.rarity, 'Cứu Cực (Dạng 3 • R4)');

    // 4. Even if a legacy dirty row still had equipped_to_pet = tempPetType, /phapbao uses live active pet AND dismantling tempPetType heals (rebinds) instead of stripping!
    invDb.__tables.user_pet_items[0].equipped_to_pet = tempPetType;
    const eqDirty = await invSvc.getUserEquipment(uid);
    assert.equal(eqDirty.items[0].signature_off_owner, false, '/phapbao compares against live active pet');

    const dismRes = await invSvc.dismantleTarget(uid, { category: 'pet', targetId: String(601) });
    assert.equal(dismRes.success, true, `dismantle inactive tempPet failed: ${dismRes.message}`);
    assert.equal(invDb.__tables.user_pet_items[0].slot, 'weapon', 'Dismantling inactive pet must NOT strip active slotted gear');
    assert.equal(invDb.__tables.user_pet_items[0].equipped_to_pet, pubSig.signature_pet_type, 'Dismantle rebinds stale equipped_to_pet to live active pet');

    // 5. /inv (getInventory) populates is_signature, signature_stage, signature_refine, tier_icon
    invSvc.invalidateInventoryCache(uid);
    const invRes = await invSvc.getInventory(uid, { includeRaw: true });
    assert.equal(invRes.success, true);
    const invSig = invRes.equipment_items.find((it) => it.item_id === pubSig.item_id);
    assert.ok(invSig, '/inv must include signature item');
    assert.equal(invSig.is_signature, true);
    assert.equal(invSig.signature_stage, 3);
    assert.equal(invSig.signature_refine, 4);
    assert.ok(invSig.tier_icon, '/inv signature item must include tier_icon');

    // 6. [RT3-08] isProtectedHighTier protects cuu_cuc / is_signature / hon_nguyen even in batch all_dup mode
    invDb.__tables.user_pet_items[0].slot = null;
    invDb.__tables.user_pet_items[0].equipped_to_pet = null;
    const batchRes = await invSvc.dismantleTarget(uid, { category: 'item', targetId: 'all_dup' });
    assert.equal(batchRes.success, false, 'Batch all_dup must skip protected Cứu Cực item');
    assert.equal(invDb.__tables.user_pet_items.length, 1, 'Cứu Cực item must remain untouched after batch dismantle');
  } finally {
    invSvc.__setSupabaseMockForInventory(undefined);
  }
});

test('27. [RT1-04, RT3-03, RT3-07] profileService 2-step signature_refine fallback preserves Stage 2/3 & Ver 2.5B bonus_crit / off-owner copy', async () => {
  const pubSig = sigCat.V26_PUBLIC_SIGNATURE_RELICS.find((r) => r.item_type === 'weapon');
  const fuyumiSig = sigCat.V26_FUYUMI_SIGNATURE_RELICS.find((r) => r.item_type === 'weapon');
  const uid = '900000000000000407';

  // Case A: Pre-migration DB missing signature_refine column (42703) -> Stage 3 MUST NOT be silently lost!
  const preMigDb = createTask4MockDb({
    users: [{ user_id: uid, username: 'PreMigTester', level: 80, linh_thach: 5000 }],
    user_pets: [{
      pet_id: 701,
      user_id: uid,
      pet_type: pubSig.signature_pet_type,
      pet_name: pubSig.owner_pet_name,
      element: pubSig.element,
      level: 80,
      star: 10,
      atk: 1000,
      def: 1000,
      spd: 1000,
      power_score: 50000,
      is_active: true,
      enchant_grade: 'S',
    }],
    user_pet_items: [{
      id: 801,
      user_id: uid,
      item_id: pubSig.item_id,
      equipped_to_pet: pubSig.signature_pet_type,
      slot: 'weapon',
      quantity: 1,
      enchant_grade: 'S',
      signature_stage: 3,
    }],
    user_roles: [],
    user_domains: [],
    explorer_expeditions: [],
    user_quanli_profiles: [],
  }, { missingColumnsByTable: { user_pet_items: ['signature_refine'] } });

  // Also strip signature_stage from v_user_equipped_items output to prove 2-step user_pet_items query supplied it!
  const origFrom = preMigDb.from.bind(preMigDb);
  preMigDb.from = (tbl) => {
    const q = origFrom(tbl);
    if (tbl === 'v_user_equipped_items') {
      const origThen = q.then.bind(q);
      q.then = (res, rej) => origThen((out) => {
        if (Array.isArray(out?.data)) {
          out.data = out.data.map(({ signature_stage: _s, signature_refine: _r, ...rest }) => rest);
        }
        return res(out);
      }, rej);
    }
    return q;
  };

  profileSvc.__setSupabaseMockForProfile(preMigDb);
  try {
    const prof = await profileSvc.getProfileData(uid);
    const w = prof.pet.equipment.weapon;
    assert.equal(w.signature_stage, 3, '2-step fallback must preserve Stage 3 when signature_refine column is missing');
    assert.equal(w.signature_effective_stage, 3);
    assert.equal(w.signature_refine, 1);
    assert.equal(w.signature_off_owner, false);
    assert.equal(w.signature_dormant, false);
    assert.equal(w.bonus_crit, Number(pubSig.bonus_crit || 0));
  } finally {
    profileSvc.__setSupabaseMockForProfile(undefined);
  }

  // Case B: Full Ver 2.5B off-owner public weapon (Stage 3, R5) + off-owner Fuyumi exclusive
  const fullDb = createTask4MockDb({
    users: [{ user_id: uid, username: 'OffOwnerProf', level: 80, linh_thach: 5000 }],
    user_pets: [{
      pet_id: 702,
      user_id: uid,
      pet_type: 'hoa_thach_nham_nham',
      pet_name: 'Hóa Thạch Nham Nham Thú',
      element: 'Thổ',
      level: 80,
      star: 10,
      atk: 1000,
      def: 1000,
      spd: 1000,
      power_score: 50000,
      is_active: true,
      enchant_grade: 'S',
    }],
    user_pet_items: [{
      id: 802,
      user_id: uid,
      item_id: pubSig.item_id,
      equipped_to_pet: 'hoa_thach_nham_nham',
      slot: 'weapon',
      quantity: 1,
      enchant_grade: 'S',
      signature_stage: 3,
      signature_refine: 5,
    }],
    user_roles: [],
    user_domains: [],
    explorer_expeditions: [],
    user_quanli_profiles: [],
  });

  profileSvc.__setSupabaseMockForProfile(fullDb);
  try {
    const profOff = await profileSvc.getProfileData(uid);
    const wOff = profOff.pet.equipment.weapon;
    assert.equal(wOff.signature_stage, 3);
    assert.equal(wOff.signature_effective_stage, 1);
    assert.equal(wOff.signature_refine, 5);
    assert.equal(wOff.signature_off_owner, true);
    assert.equal(wOff.signature_dormant, false);
    assert.equal(wOff.signature_seal_label, cat.SIGNATURE_OFF_OWNER_LABEL);
    assert.equal(wOff.rarity, 'Cứu Cực (Bậc 1 • R5)');
    assert.equal(wOff.bonus_crit, Number((pubSig.bonus_crit + 4).toFixed(2)), '[RT1-04] bonus_crit must reflect getSignatureRelicStageStats');
    assert.ok(wOff.hax_skill, 'Public off-owner weapon must keep hax_skill');
    assert.doesNotMatch(String(wOff.hax_description || ''), /45%|0 HAX/i, 'No stale 45% or 0 HAX copy');

    // Fuyumi exclusive off-owner seals hax_skill & bonus_crit
    fullDb.__tables.user_pet_items[0].item_id = fuyumiSig.item_id;
    const profFuyumiOff = await profileSvc.getProfileData(uid);
    const wFuyumiOff = profFuyumiOff.pet.equipment.weapon;
    assert.equal(wFuyumiOff.hax_skill, null, 'Fuyumi exclusive off-owner must seal hax_skill');
    assert.equal(wFuyumiOff.bonus_crit, 0, 'Fuyumi exclusive off-owner must zero bonus_crit');
    assert.doesNotMatch(String(wFuyumiOff.hax_description || ''), /45%/i);
  } finally {
    profileSvc.__setSupabaseMockForProfile(undefined);
  }
});

test('28. [RT1-10, RT3-06] buildTestService stage/refine sort & wikiMeService cuu_cuc=9 owner-aware scoring', () => {
  const pubSig = sigCat.V26_PUBLIC_SIGNATURE_RELICS.find((r) => r.item_type === 'weapon');
  const pubSig2 = sigCat.V26_PUBLIC_SIGNATURE_RELICS.find(
    (r) => r.item_type === 'weapon' && r.signature_pet_type !== pubSig.signature_pet_type,
  );
  const mythicWeapon = cat.EQUIPMENT_CATALOG.find((e) => e.item_type === 'weapon' && e.rarity_key === 'mythic' && !e.is_signature);

  // 1. buildTestService.pickBestOwnedItem sorts signature_stage desc, then signature_refine desc
  const bestStage = buildTestSvc.pickBestOwnedItem([
    { item_id: pubSig.item_id, slot: 'weapon', quantity: 1, enchant_grade: 'S', signature_stage: 1, signature_refine: 5 },
    { item_id: pubSig.item_id, slot: 'weapon', quantity: 1, enchant_grade: 'A', signature_stage: 3, signature_refine: 1 },
    { item_id: pubSig.item_id, slot: 'weapon', quantity: 1, enchant_grade: 'A', signature_stage: 3, signature_refine: 4 },
  ], pubSig.item_id, 'weapon');
  assert.equal(bestStage.signature_stage, 3);
  assert.equal(bestStage.signature_refine, 4);

  // 2. wikiMeService.buildTowerAdvisor ranks cuu_cuc highest & prefers owner-matched signature weapon
  const advisor = wikiMeSvc.buildTowerAdvisor({
    petRows: [{
      pet_id: 1,
      pet_type: pubSig.signature_pet_type,
      pet_name: pubSig.owner_pet_name,
      element: pubSig.element,
      level: 100,
      star: 10,
      power_score: 120000,
      enchant_grade: 'S',
      is_evolved: true,
      is_hon_nguyen: true,
      quantity: 1,
    }],
    itemRows: [
      { item_id: mythicWeapon.item_id, enchant_grade: 'S', quantity: 1 },
      { item_id: pubSig2.item_id, enchant_grade: 'S', signature_stage: 3, signature_refine: 5, quantity: 1 },
      { item_id: pubSig.item_id, enchant_grade: 'S', signature_stage: 2, signature_refine: 3, quantity: 1 },
    ],
    domainRows: [],
    towerFloor: 50,
    userPowerScore: 150000,
  });
  const firstRec = advisor.archetypes?.[0]?.recommended || advisor.next_floor?.recommended;
  assert.ok(firstRec && firstRec.weapon, 'Tower advisor must recommend a weapon');
  assert.equal(firstRec.weapon.item_id, pubSig.item_id, 'wikiMeService must prefer owner-matched Cứu Cực over off-owner & Mythic');
  assert.equal(firstRec.weapon.rarity_key, 'cuu_cuc');
  assert.equal(firstRec.weapon.is_signature, true);
  assert.equal(firstRec.weapon.signature_stage, 2);
  assert.equal(firstRec.weapon.signature_refine, 3);
});

// =============================================================================
// TASK 5 TDD SUITE: /info, /wiki, s1/s2/s3 Image Cache, wikiRenderer, changelogs & build_sumi_wiki [RT3-07]
// =============================================================================

test('29. [RT3-07] infoService.js displays Ver 2.5B Open Pool, Tinh Luyện R1-R5, Off-Owner 100% & /explorer lock (0 emojis, 0 stale copy)', () => {
  const infoSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/services/infoService.js'), 'utf8');
  assert.doesNotMatch(infoSrc, /\bSIGNATURE_WRONG_PET_LABEL\b/, 'infoService.js must use SIGNATURE_OFF_OWNER_LABEL instead of legacy SIGNATURE_WRONG_PET_LABEL');

  const pubInfo = infoSvc.lookupInfo('sig_weapon_bach_de_kiem_ho_quan', { form: 's3' });
  assert.equal(pubInfo.success, true);
  assert.equal(pubInfo.current_form, 's3');
  assert.match(pubInfo.image_url, /form=s3$/);
  for (const token of [
    'Đài Quay Trấn — Bể Mở Toàn Server',
    '0.0065%',
    'Pet Tâm Nguyện',
    '9.580',
    '8.500+',
    'Ấn Định Mệnh',
    '4:1:0',
    cat.SIGNATURE_OFF_OWNER_LABEL,
    '100% Chỉ Số',
    'Tinh Luyện',
    'R1 → R5',
    '+25%',
    'R5 MAX',
    '/explorer',
    'không rơi',
  ]) {
    assert.ok(pubInfo.description.includes(token), `Public /info description missing "${token}"`);
  }
  assert.doesNotMatch(pubInfo.description, /45%|Phong Ấn|0% trùng/i, 'Public /info must have zero stale 45%/Phong Ấn/0% trùng strings');
  assert.equal(EMOJI_PICTOGRAPH_RE.test(`${pubInfo.title}\n${pubInfo.description}`), false, 'Public /info must contain 0 Unicode pictographs');

  const fuyumiInfo = infoSvc.lookupInfo('sig_weapon_cuu_vi_hong_ho', { requesterId: cat.FUYUMI_USER_ID, form: 's3' });
  assert.equal(fuyumiInfo.success, true);
  assert.ok(fuyumiInfo.description.includes('ĐỘC QUYỀN FUYUMI'));
  assert.ok(fuyumiInfo.description.includes(cat.SIGNATURE_OFF_OWNER_LABEL));
  assert.ok(fuyumiInfo.description.includes('Tinh Luyện'));
  assert.ok(fuyumiInfo.description.includes('không rơi'));
  assert.doesNotMatch(fuyumiInfo.description, /45%|Phong Ấn|0% trùng/i);
  assert.equal(EMOJI_PICTOGRAPH_RE.test(`${fuyumiInfo.title}\n${fuyumiInfo.description}`), false, 'Fuyumi /info must contain 0 Unicode pictographs');
});

test('30. [RT3-07] wikiService.js getWikiItemDetail emits &form=s2/s3, passes sigStage to itemEmoji & includes Ver 2.5B rules (0 emojis)', async () => {
  const wikiSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/services/wikiService.js'), 'utf8');
  assert.match(wikiSrc, /itemEmoji\([^\n;]*,\s*sigStage\)/, 'wikiService.js must pass sigStage as 4th arg to itemEmoji for signature items');

  const detailS2 = await wikiSvc.getWikiItemDetail('sig_weapon_bach_de_kiem_ho_quan', { form: 's2' });
  const detailS3 = await wikiSvc.getWikiItemDetail('sig_weapon_bach_de_kiem_ho_quan', { form: 's3' });
  assert.equal(detailS2.success, true);
  assert.equal(detailS3.success, true);
  assert.match(detailS2.embed.image_url, /form=s2$/);
  assert.match(detailS2.data.image_url, /form=s2$/);
  assert.match(detailS3.embed.image_url, /form=s3$/);
  assert.match(detailS3.data.image_url, /form=s3$/);

  for (const token of [
    cat.SIGNATURE_OFF_OWNER_LABEL,
    '100%',
    'Tinh Luyện',
    'R1',
    'R5',
    '4:1:0',
    'Tâm Nguyện',
    '9.580',
    '8.500+',
    '/explorer',
    'không rơi',
  ]) {
    assert.ok(detailS3.embed.description.includes(token), `/wiki signature description missing "${token}"`);
  }
  assert.doesNotMatch(detailS3.embed.description, /45%|Phong Ấn|0% trùng/i);
  assert.equal(
    EMOJI_PICTOGRAPH_RE.test(`${detailS2.embed.title}\n${detailS2.embed.description}\n${detailS3.embed.title}\n${detailS3.embed.description}`),
    false,
    '/wiki signature output must contain 0 Unicode pictographs',
  );
});

test('31. [RT3-07] staticAssetCacheService.js separates s1/s2/s3 cache keys for both Unique and Non-Unique Signature Relics', () => {
  const pubSig = sigCat.V26_SIGNATURE_BY_ID.sig_weapon_bach_de_kiem_ho_quan;
  const fuyumiSig = sigCat.V26_SIGNATURE_BY_ID.sig_weapon_cuu_vi_hong_ho;

  // Unique / RAM item cache keys
  const uS1 = staticCacheSvc.buildUniqueItemCacheKeys({ ...fuyumiSig, signature_stage: 1 }, 'webp');
  const uS2 = staticCacheSvc.buildUniqueItemCacheKeys({ ...fuyumiSig, signature_stage: 2 }, 'webp');
  const uS3 = staticCacheSvc.buildUniqueItemCacheKeys({ ...fuyumiSig, signature_stage: 3 }, 'webp');
  assert.equal(new Set([uS1.cacheKey, uS2.cacheKey, uS3.cacheKey]).size, 3, 'Unique signature cacheKeys must be distinct across s1/s2/s3');
  assert.equal(new Set([uS1.ownerKey, uS2.ownerKey, uS3.ownerKey]).size, 3, 'Unique signature ownerKeys must be distinct across s1/s2/s3');
  assert.match(uS1.cacheKey, /:s1:/);
  assert.match(uS2.cacheKey, /:s2:/);
  assert.match(uS3.cacheKey, /:s3:/);

  // Requested form fallback when signature_stage is omitted
  const uReqS3 = staticCacheSvc.buildUniqueItemCacheKeys({ ...pubSig, requested_form: 's3' }, 'webp');
  assert.match(uReqS3.cacheKey, /:s3:/);

  // Non-unique disk+RAM cache keys helper
  assert.equal(typeof staticCacheSvc.buildNonUniqueItemCacheKeys, 'function', 'buildNonUniqueItemCacheKeys must be exported');
  const nS1 = staticCacheSvc.buildNonUniqueItemCacheKeys({ ...pubSig, signature_stage: 1 });
  const nS2 = staticCacheSvc.buildNonUniqueItemCacheKeys({ ...pubSig, requested_form: 's2' });
  const nS3 = staticCacheSvc.buildNonUniqueItemCacheKeys({ ...pubSig, signature_stage: 3 });
  assert.equal(new Set([nS1.ramKey, nS2.ramKey, nS3.ramKey]).size, 3, 'Non-unique signature ramKeys must be distinct across s1/s2/s3');
  assert.equal(new Set([nS1.filenameBase, nS2.filenameBase, nS3.filenameBase]).size, 3, 'Non-unique signature filenameBases must be distinct across s1/s2/s3');
  assert.equal(nS1.ramKey, `item:${pubSig.item_id}_s1`);
  assert.equal(nS2.ramKey, `item:${pubSig.item_id}_s2`);
  assert.equal(nS3.ramKey, `item:${pubSig.item_id}_s3`);
  assert.equal(nS2.filenameBase, `item_${pubSig.item_id}_s2`);

  // Non-signature item stays unchanged (no _s / :s suffix)
  const regularItem = cat.EQUIPMENT_BY_ID.weapon_common_1;
  const regKeys = staticCacheSvc.buildNonUniqueItemCacheKeys(regularItem);
  assert.equal(regKeys.ramKey, 'item:weapon_common_1');
  assert.equal(regKeys.filenameBase, 'item_weapon_common_1');
});

test('32. [RT3-07] wikiRenderer.js removes hardcoded ✨ emoji and supports R1-R5 badge & SIGNATURE_OFF_OWNER_LABEL', async () => {
  const rendererSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/canvas/wikiRenderer.js'), 'utf8');
  const itemCardFnStart = rendererSrc.indexOf('export async function renderWikiItemCard');
  const itemCardFnEnd = rendererSrc.indexOf('export async function renderWikiPetCard');
  const itemCardSrc = rendererSrc.slice(itemCardFnStart, itemCardFnEnd);

  assert.equal(itemCardSrc.includes('✨'), false, 'renderWikiItemCard must NOT contain hardcoded ✨');
  assert.equal(EMOJI_PICTOGRAPH_RE.test(itemCardSrc), false, 'renderWikiItemCard must contain 0 Unicode pictographs');
  assert.match(itemCardSrc, /SIGNATURE_OFF_OWNER_LABEL/, 'renderWikiItemCard must reference SIGNATURE_OFF_OWNER_LABEL');
  assert.match(itemCardSrc, /R\$\{sigRefine\}/, 'renderWikiItemCard must render R${sigRefine} badge when signature_refine is provided');
  assert.doesNotMatch(itemCardSrc, /45%|Phong Ấn/i);

  const detailS3 = await wikiSvc.getWikiItemDetail('sig_weapon_bach_de_kiem_ho_quan', { form: 's3' });
  const bufR5 = await wikiRenderer.renderWikiItemCard(
    { ...detailS3.data, signature_refine: 5, signature_off_owner: true },
    { format: 'webp', scale: 1 },
  );
  assert.ok(Buffer.isBuffer(bufR5) && bufR5.length > 2000, 'Signature Stage-3 R5 off-owner card must render cleanly');
});

test('33. [RT3-07] changelogs.js V25_CHANGELOG accurately documents Ver 2.5B (0 stale 45%/Phong Ấn/0% Trùng, 0 emojis)', () => {
  const serialized = JSON.stringify(V25_CHANGELOG);
  assert.equal(EMOJI_PICTOGRAPH_RE.test(serialized), false, 'V25_CHANGELOG must contain 0 Unicode pictograph emojis');
  assert.doesNotMatch(serialized, /45%` chỉ số|chỉ số bị phong ấn|phong ấn khi đeo sai|0% Trùng|0% trùng|khóa HAX/i);

  const page2Bullet = V25_CHANGELOG.pages[1].sections[0].bullets[0];
  for (const token of [
    'Bể Mở Toàn Server',
    'Pet Tâm Nguyện',
    '9.580',
    '8.500+',
    'Ấn Định Mệnh',
    '4:1:0',
    'Tinh Luyện',
    'R1',
    'R5',
    '100%',
    '/explorer',
    'không rơi',
  ]) {
    assert.ok(page2Bullet.includes(token), `V25_CHANGELOG page 2 signature bullet missing "${token}"`);
  }
});

test('34. [RT3-07] scripts/build_sumi_wiki.mjs builds complete Ver 2.5B signature JSON metadata & never falls back to 3 LT', async () => {
  const buildWikiPath = path.join(WORKTREE_ROOT, 'scripts/build_sumi_wiki.mjs');
  const buildWikiSrc = fs.readFileSync(buildWikiPath, 'utf8');

  assert.match(buildWikiSrc, /export\s+function\s+buildEquipmentEntry\b/, 'build_sumi_wiki.mjs must export buildEquipmentEntry');
  assert.match(buildWikiSrc, /isMainModule/, 'build_sumi_wiki.mjs must guard main() with isMainModule');

  const { buildEquipmentEntry } = await import('../../scripts/build_sumi_wiki.mjs');
  const stubResolveR2 = (...candidates) => {
    const first = candidates.find(Boolean);
    return first ? `https://cdn.thodong.com/${String(first).replace(/^\/+/, '')}` : null;
  };

  // 1. Public Cứu Cực weapon
  const pubItem = cat.EQUIPMENT_BY_ID.sig_weapon_bach_de_kiem_ho_quan;
  const pubJson = buildEquipmentEntry(pubItem, stubResolveR2);
  assert.deepEqual(pubJson.dismantle_lt, { gacha: null, shop: null, can_dismantle: false });
  assert.equal(pubJson.source_text, 'Độc quyền Đài Quay Trấn — Bể Mở Toàn Server (0.0065% cố định, Chọn Pet Tâm Nguyện, Pity cứng 9.580 & cận Pity 8.500+, Tinh Luyện R1-R5 ưu tiên món mới 4:1:0)');
  assert.equal(pubJson.is_signature, true);
  assert.equal(pubJson.owner_pet_id, 'bach_de_kiem_ho_quan');
  assert.equal(pubJson.owner_pet_name, pubItem.owner_pet_name);
  assert.deepEqual(pubJson.stage_stats[1], cat.getSignatureRelicStageStats(pubItem, 1, false, 1));
  assert.deepEqual(pubJson.stage_stats[2], cat.getSignatureRelicStageStats(pubItem, 2, false, 1));
  assert.deepEqual(pubJson.stage_stats[3], cat.getSignatureRelicStageStats(pubItem, 3, false, 1));
  assert.deepEqual(pubJson.refinement_config, cat.SIGNATURE_REFINEMENT_CONFIG);
  assert.ok(pubJson.ultimate_s2 && pubJson.ultimate_s2.name);
  assert.ok(pubJson.ultimate_s3 && pubJson.ultimate_s3.name);
  assert.ok(pubJson.genesis_s3 && pubJson.genesis_s3.name);
  assert.equal(
    pubJson.off_owner_rule,
    'Giữ 100% Chỉ Số & HAX Dạng 1 (+ Tinh Luyện R1-R5); khóa Dạng 2/3, Tuyệt Kỹ, Sáng Thế & Set Chuyên Vũ cho đúng chủ nhân',
  );
  assert.equal(pubJson.explorer_protected, true);
  assert.equal(EMOJI_PICTOGRAPH_RE.test(JSON.stringify(pubJson)), false, 'Generated public signature JSON must have 0 Unicode emojis');

  // 2. Fuyumi exclusive Cứu Cực weapon
  const fuyumiItem = cat.EQUIPMENT_BY_ID.sig_weapon_cuu_vi_hong_ho;
  const fuyumiJson = buildEquipmentEntry(fuyumiItem, stubResolveR2);
  assert.deepEqual(fuyumiJson.dismantle_lt, { gacha: null, shop: null, can_dismantle: false });
  assert.equal(fuyumiJson.source_text, 'ĐỘC QUYỀN FUYUMI — Không thể quay tại /roll hay Đài Quay Trấn');
  assert.equal(fuyumiJson.is_signature, true);
  assert.equal(fuyumiJson.explorer_protected, true);
  assert.equal(EMOJI_PICTOGRAPH_RE.test(JSON.stringify(fuyumiJson)), false, 'Generated Fuyumi signature JSON must have 0 Unicode emojis');

  // 3. Regular item preserves normal dismantle value
  const commonItem = cat.EQUIPMENT_BY_ID.weapon_common_1;
  const commonJson = buildEquipmentEntry(commonItem, stubResolveR2);
  assert.equal(typeof commonJson.dismantle_lt.gacha, 'number');
  assert.ok(commonJson.dismantle_lt.gacha > 0);
  assert.equal(commonJson.is_signature, undefined);
});
