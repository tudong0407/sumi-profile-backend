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
    sigCat.V26_SIGNATURE_STAGE_HAX.sig_weapon_bach_de_kiem_ho_quan[1],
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
