import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import * as cat from '../../src/data/catalog.js';
import { LATEST_VERSION, V25_CHANGELOG, getUpdateAckBundle } from '../../src/data/changelogs.js';
import {
  __resetUpdateGateTestStore,
  __getUpdateGateTestState,
  acknowledgeUpdate,
} from '../../src/services/updateGateService.js';
import {
  __resetPhapTuongTestStore,
  __getPhapTuongTestState,
  __setSupabaseMockForPhapTuong,
  getVnDateKey,
  getPhapTuongHub,
  lockDailyLinhNguyenSnapshot,
  accrueLinhNguyenFromPetWallet,
  synthesizeLinhNguyen,
  awakenPhapTuong,
  upgradePhapTuong,
  ascendThaiSoPhapTuong,
} from '../../src/services/phapTuongService.js';
import { getProfileData } from '../../src/services/profileService.js';
import { compileCombatant, createInitialCombatState } from '../../src/services/battleEngine/statsCompiler.js';
import {
  addShield,
  computeEffectiveDefPiercePct,
  computeEffectiveShieldPiercePct,
  getTrueDamageResistPct,
  evaluateTargetDodgePhase,
  triggerAttackPhase,
} from '../../src/services/battleEngine/haxEngine.js';
import { simulateBattle } from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle } from '../../src/services/battleEngine/teamBattleService.js';
import {
  resolvePetSplashAsset,
  resolveHonNguyenPortraitAsset,
  resolveEquipItemAsset,
  resolvePhapTuongAsset,
} from '../../src/canvas/drawUtils.js';
import {
  petEmoji,
  equipEmoji,
  phapTuongEmoji,
  linhNguyenEmoji,
} from '../../src/config/emojiHelper.js';
import {
  EARLY_V25_ACK_USER_IDS,
  EARLY_V25_ACK_DELTA_BUNDLE,
  buildVer26FullMigrationSql,
  planEarlyV25AckDeltaReconciliation,
} from '../../scripts/migrate_v2_6_expansion.mjs';
import {
  DEFAULT_MASTER_JSON_PATH,
  DEFAULT_SOURCE_DIR,
  planAssetIngestion,
} from '../../scripts/ingest_v2_6_expansion_assets.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const PACK4_JSON_PATH =
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\Ver2_5_Expansion_Art_Prompt_Pack\\SuMi_Expansion_138_PhapTuong_And_LinhNguyen_Prompts.json';
const UNICODE_PICTO_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/u;

test('1. Exact 138-entry Pack 4 JSON 1:1 parity, 30 unique non-overlapping proportional branches & ALL_CONSUMABLES wiring', () => {
  assert.equal(cat.V26_PHAP_TUONG_REALM_ICONS.length, 120);
  assert.equal(cat.V26_PHAP_TUONG_THAI_SO_ICONS.length, 10);
  assert.equal(cat.LINH_NGUYEN_TIERS.length, 7);
  assert.equal(cat.V26_PACK4_ALL_ENTRIES.length, 138);

  const p4 = JSON.parse(fs.readFileSync(PACK4_JSON_PATH, 'utf8'));
  assert.equal(p4.items.length, 138);

  for (const it of p4.items) {
    const entry = cat.V26_PACK4_BY_ID[it.id];
    assert.ok(entry, `Missing Pack 4 entry in catalog: ${it.id}`);
    assert.equal(entry.id, it.id);
    assert.equal(entry.name_vi, it.name_vi, `name_vi mismatch on ${it.id}`);
    assert.equal(entry.element, it.element, `element mismatch on ${it.id}`);
    assert.equal(entry.stage, it.stage, `stage mismatch on ${it.id}`);
    assert.equal(entry.target_asset_path, it.target_asset_path, `target_asset_path mismatch on ${it.id}`);
    assert.equal(entry.emoji_key, it.emoji_key, `emoji_key mismatch on ${it.id}`);
  }

  // 30 unique proportional branches (10 elements x 3 branches, ZERO overlap across elements)
  assert.equal(cat.PHAP_TUONG_BRANCHES.length, 30);
  const mechKeys = new Set(cat.PHAP_TUONG_BRANCHES.map((b) => b.mechanic_key));
  assert.equal(mechKeys.size, 30, 'All 30 branches must have distinct non-overlapping mechanic_keys');

  // All 7 Linh Nguyên + ve_cau_tran registered in ALL_CONSUMABLES
  for (const ln of cat.LINH_NGUYEN_TIERS) {
    assert.ok(cat.ALL_CONSUMABLE_BY_ID[ln.id], `ALL_CONSUMABLES missing ${ln.id}`);
  }
  assert.ok(cat.ALL_CONSUMABLE_BY_ID.ve_cau_tran, 'ALL_CONSUMABLES missing ve_cau_tran');
  assert.equal(cat.LINH_NGUYEN_BY_TIER_KEY.common.canCraftFromLower, false);
  assert.equal(cat.LINH_NGUYEN_BY_TIER_KEY.hon_nguyen.canCraftFromLower, false);
  for (const tk of ['rare', 'epic', 'mythic', 'unique_supreme', 'evolved_supreme']) {
    assert.equal(cat.LINH_NGUYEN_BY_TIER_KEY[tk].canCraftFromLower, true);
  }
});

test('2. Proportional/Multiplicative scaling: Thủy b1 (+20%) turns 100% shield -> 120% and 10% shield -> 12%', () => {
  assert.ok(Math.abs(cat.scaleProportionalStat(1.0, 0.20) - 1.20) < 1e-9);
  assert.ok(Math.abs(cat.scaleProportionalStat(0.10, 0.20) - 0.12) < 1e-9);

  // Build combatant with Thủy b1 at exact +20% shieldCapacityScalePct (unique_supreme tierMult 2.0 * base_rate 0.05 * power_pct 200% = 0.20!)
  const makeShieldUnit = (withPhapTuong) => ({
    id: withPhapTuong ? 'thuy_pt' : 'thuy_plain',
    element: 'Thủy',
    maxHp: 10000,
    currentHp: 10000,
    shield: 0,
    state: createInitialCombatState(),
    _v13CacheList: [],
    _v13Pet: '',
    _v13W: '',
    _v13WEvo: false,
    _v13G: '',
    _v13S: '',
    ...(withPhapTuong
      ? {
          phapTuong: {
            element: 'Thủy',
            tier_key: 'unique_supreme',
            branch_key: 'b1',
            power_pct: 200,
            is_thai_so: false,
          },
        }
      : {}),
  });

  // 100% MaxHP shield (10,000) -> 12,000 (120%)
  const u100Base = makeShieldUnit(false);
  const u100Pt = makeShieldUnit(true);
  assert.equal(addShield(u100Base, 10000), 10000);
  assert.equal(addShield(u100Pt, 10000), 12000);

  // 10% MaxHP shield (1,000) -> 1,200 (12%)
  const u10Base = makeShieldUnit(false);
  const u10Pt = makeShieldUnit(true);
  assert.equal(addShield(u10Base, 1000), 1000);
  assert.equal(addShield(u10Pt, 1000), 1200);
});

test('3. Permanent branch lock, 100%->200% (10 upgrades), 5:1 & 25:1 synthesis + Hồn Nguyên hard lock', async () => {
  __resetPhapTuongTestStore({
    u_prog: {
      linh_thach: 5_000_000,
      red_gold_crystals: 500,
      inventory: {
        linh_nguyen_pham: 40,
        linh_nguyen_chan_than: 100,
        linh_nguyen_hon_nguyen: 0,
      },
      pets: [
        { pet_id: 101, pet_type: 'bach_ho', pet_name: 'Bạch Hổ', element: 'Kim', rarity_key: 'common', is_active: true },
      ],
    },
  });

  try {
    // 5:1 synthesis (+1 tier: pham -> linh)
    const syn1 = await synthesizeLinhNguyen('u_prog', { from: 'linh_nguyen_pham', to: 'linh_nguyen_linh', quantity: 2 });
    assert.equal(syn1.success, true);
    assert.equal(syn1.consumed_qty, 10);
    assert.equal(syn1.crafted_qty, 2);

    // 25:1 synthesis (+2 tiers: pham -> tien)
    const syn2 = await synthesizeLinhNguyen('u_prog', { from: 'linh_nguyen_pham', to: 'linh_nguyen_tien', quantity: 1 });
    assert.equal(syn2.success, true);
    assert.equal(syn2.consumed_qty, 25);
    assert.equal(syn2.crafted_qty, 1);

    // STRICT HARD LOCK: lower tiers can NEVER synthesize Hồn Nguyên Linh Nguyên!
    const locked1 = await synthesizeLinhNguyen('u_prog', { from: 'linh_nguyen_chan_than', to: 'linh_nguyen_hon_nguyen', quantity: 1 });
    assert.equal(locked1.success, false);
    assert.equal(locked1.error, 'HON_NGUYEN_SYNTHESIS_LOCKED');

    // Add pham Linh Nguyên for awakening + 10 upgrades
    const st = __getPhapTuongTestState('u_prog');
    assert.equal(st.inventory.linh_nguyen_pham, 5);
    __resetPhapTuongTestStore({
      u_prog: {
        linh_thach: 5_000_000,
        red_gold_crystals: 500,
        inventory: { linh_nguyen_pham: 50 },
        pets: [{ pet_id: 101, pet_type: 'bach_ho', pet_name: 'Bạch Hổ', element: 'Kim', rarity_key: 'common', is_active: true }],
      },
    });

    // Awaken b1 at 100%
    const aw = await awakenPhapTuong('u_prog', { petId: 101, branchKey: 'b1' });
    assert.equal(aw.success, true);
    assert.equal(aw.phap_tuong.branch_key, 'b1');
    assert.equal(aw.phap_tuong.branch_locked, true);
    assert.equal(aw.phap_tuong.power_pct, 100);
    assert.equal(aw.phap_tuong.upgrade_level, 0);

    // Permanent branch lock: attempting to re-awaken or switch to b2 is REJECTED!
    const switchAttempt = await awakenPhapTuong('u_prog', { petId: 101, branchKey: 'b2' });
    assert.equal(switchAttempt.success, false);
    assert.equal(switchAttempt.error, 'PHAP_TUONG_BRANCH_PERMANENTLY_LOCKED');

    // Upgrade 10 times: 100% -> 200%
    for (let step = 1; step <= 10; step += 1) {
      const up = await upgradePhapTuong('u_prog', { petId: 101 });
      assert.equal(up.success, true, `Step ${step} must succeed`);
      assert.equal(up.phap_tuong.upgrade_level, step);
      assert.equal(up.phap_tuong.power_pct, 100 + step * 10);
    }

    // 11th upgrade blocked until Thái Sơ Ascension
    const up11 = await upgradePhapTuong('u_prog', { petId: 101 });
    assert.equal(up11.success, false);
    assert.equal(up11.error, 'PHAP_TUONG_READY_FOR_THAI_SO');

    const hub = await getPhapTuongHub('u_prog');
    assert.equal(hub.success, true);
    assert.equal(UNICODE_PICTO_RE.test(hub.message), false, 'Hub message must have 0 Unicode pictograph emojis');
  } finally {
    __resetPhapTuongTestStore(null);
  }
});

test('4. Thái Sơ Ascension (200% required, 1-of-1 server protection for Hồn Nguyên/Unique, 3/3 branches 300% -> 400% MAX)', async () => {
  __resetPhapTuongTestStore({
    u_ts: {
      linh_thach: 20_000_000,
      red_gold_crystals: 2000,
      inventory: {
        linh_nguyen_hon_nguyen: 100,
        evo_crystal: 20,
        hon_nguyen_dao_tinh: 5,
      },
      pets: [
        {
          pet_id: 1,
          pet_type: 'hong_mong_cuu_vy_tien',
          pet_name: 'Hồng Mông Cửu Vĩ Tiên',
          element: 'Hỏa',
          rarity_key: 'hon_nguyen',
          is_unique: true,
          is_evolved: true,
          is_hon_nguyen: true,
          is_active: true,
        },
        // Two valid non-unique Mythic fodder pets (with wallet_lt and equipped items!)
        {
          pet_id: 2,
          pet_type: 'hoa_thach_nham_nham',
          pet_name: 'Phôi Thần Thoại 1',
          element: 'Thổ',
          rarity_key: 'mythic',
          is_unique: false,
          is_active: false,
          pet_wallet_lt: 4500,
        },
        {
          pet_id: 3,
          pet_type: 'bang_tuyet_ho',
          pet_name: 'Phôi Thần Thoại 2',
          element: 'Thủy',
          rarity_key: 'mythic',
          is_unique: false,
          is_active: false,
          pet_wallet_lt: 3500,
        },
        // One 1-of-1 Unique pet (MUST NEVER be sacrificable!)
        {
          pet_id: 4,
          pet_type: 'thai_so_cuu_phuong_hoang',
          pet_name: 'Độc Bản Phượng Hoàng',
          element: 'Hỏa',
          rarity_key: 'unique_supreme',
          is_unique: true,
          is_active: false,
        },
      ],
      petItems: [
        { id: 501, item_id: 'weapon_epic_1', quantity: 1, equipped_to_pet: '2', slot: 'weapon' },
      ],
      domains: [
        { id: 601, entity_id: 'domain_common_1', equipped_to_pet: '3', is_equipped: true },
      ],
      phapTuong: {
        1: {
          pet_id: 1,
          pet_type: 'hong_mong_cuu_vy_tien',
          element: 'Hỏa',
          tier_key: 'hon_nguyen',
          branch_key: 'b1',
          branch_locked: true,
          power_pct: 190,
          upgrade_level: 9,
          is_thai_so: false,
          thai_so_level: 0,
        },
      },
    },
  });

  try {
    // Reject < 200%
    const earlyTs = await ascendThaiSoPhapTuong('u_ts', { petId: 1, fodderPetIds: [2, 3] });
    assert.equal(earlyTs.success, false);
    assert.equal(earlyTs.error, 'THAI_SO_REQUIRES_200_PCT');

    // Upgrade to 200% (Lv.10)
    const up10 = await upgradePhapTuong('u_ts', { petId: 1 });
    assert.equal(up10.success, true);
    assert.equal(up10.phap_tuong.power_pct, 200);

    // 1-of-1 Server Protection: sacrificing Unique pet #4 is HARD-BLOCKED!
    const uniqFodderAttempt = await ascendThaiSoPhapTuong('u_ts', { petId: 1, fodderPetIds: [2, 4] });
    assert.equal(uniqFodderAttempt.success, false);
    assert.equal(uniqFodderAttempt.error, 'FODDER_UNIQUE_PROTECTION_LOCKED');

    const ltBefore = __getPhapTuongTestState('u_ts').user.linh_thach;

    // Valid Ascension using 2 non-unique Mythic fodder pets + 5 HN Linh Nguyên + 10 evo_crystal + 2 hon_nguyen_dao_tinh + 360 TT
    const asc = await ascendThaiSoPhapTuong('u_ts', { petId: 1, fodderPetIds: [2, 3] });
    assert.equal(asc.success, true);
    assert.equal(asc.phap_tuong.is_thai_so, true);
    assert.equal(asc.phap_tuong.power_pct, 300);
    assert.equal(asc.phap_tuong.thai_so_level, 0);
    assert.equal(asc.effects.activeBranches.length, 3, 'Thái Sơ must activate ALL 3/3 branches simultaneously');

    // Guard 3 Auto-Refund & Auto-Unequip verified:
    assert.equal(asc.refunded_wallet_lt, 8000, 'Must auto-refund 100% of fodder pet_wallet_lt (4500 + 3500 = 8000, 0% tax)');
    assert.deepEqual(asc.unequipped_item_ids, ['weapon_epic_1']);
    assert.deepEqual(asc.unequipped_domain_ids, ['domain_common_1']);

    const afterAsc = __getPhapTuongTestState('u_ts');
    assert.equal(afterAsc.user.linh_thach, ltBefore + 8000);
    assert.equal(afterAsc.petItems[0].equipped_to_pet, null);
    assert.equal(afterAsc.petItems[0].slot, null);
    assert.equal(afterAsc.domains[0].is_equipped, false);
    assert.equal(afterAsc.pets.some((p) => p.pet_id === 2 || p.pet_id === 3), false);

    // Upgrade Thái Sơ 10 more times: 300% -> 400% MAX
    for (let step = 1; step <= 10; step += 1) {
      const upTs = await upgradePhapTuong('u_ts', { petId: 1 });
      assert.equal(upTs.success, true, `Thái Sơ step ${step} must succeed`);
      assert.equal(upTs.phap_tuong.thai_so_level, step);
      assert.equal(upTs.phap_tuong.power_pct, 300 + step * 10);
    }

    // Step 11 rejected at 400% MAX
    const maxAttempt = await upgradePhapTuong('u_ts', { petId: 1 });
    assert.equal(maxAttempt.success, false);
    assert.equal(maxAttempt.error, 'THAI_SO_MAX_LEVEL');
  } finally {
    __resetPhapTuongTestStore(null);
  }
});

test('5. Anti-Exploit Guards 1, 2 & 3 (Wallet >=10m maturity, UTC+7 23:59 swap blocker, all 5 Fodder Safety Locks)', async () => {
  const tMorning = new Date('2026-12-08T03:00:00Z'); // 10:00:00 UTC+7 (2026-12-08)
  const tDeposit5mAgo = new Date(tMorning.getTime() - 5 * 60 * 1000).toISOString();
  const tDeposit15mAgo = new Date(tMorning.getTime() - 15 * 60 * 1000).toISOString();
  const tNight2359 = new Date('2026-12-08T16:59:30Z'); // 23:59:30 UTC+7 (still 2026-12-08!)
  const tNextDay0001 = new Date('2026-12-08T17:01:00Z'); // 00:01:00 UTC+7 (2026-12-09!)

  assert.equal(getVnDateKey(tMorning), '2026-12-08');
  assert.equal(getVnDateKey(tNight2359), '2026-12-08');
  assert.equal(getVnDateKey(tNextDay0001), '2026-12-09');

  __resetPhapTuongTestStore({
    u_guard: {
      linh_thach: 1_000_000,
      red_gold_crystals: 1000,
      inventory: { linh_nguyen_common: 20, linh_nguyen_pham: 20 },
      pets: [
        { pet_id: 10, pet_type: 'hoa_thach_nham_nham', pet_name: 'Pet Young Deposit', rarity_key: 'common', is_active: true, pet_wallet_lt: 5000, wallet_deposited_at: tDeposit5mAgo, discontent: 0 },
        { pet_id: 11, pet_type: 'bach_ho', pet_name: 'Pet Mature Common', rarity_key: 'common', is_active: false, pet_wallet_lt: 5000, wallet_deposited_at: tDeposit15mAgo, discontent: 0 },
        { pet_id: 12, pet_type: 'hong_mong_cuu_vy_tien', pet_name: 'Pet HN Swap Target', rarity_key: 'hon_nguyen', is_hon_nguyen: true, is_evolved: true, is_active: false, pet_wallet_lt: 50000, wallet_deposited_at: tDeposit15mAgo, discontent: 0 },
        // Guard 3 fodder lock test candidates:
        { pet_id: 21, pet_type: 'bach_ho', pet_name: 'Fodder In Loadout', rarity_key: 'common', is_active: false },
        { pet_id: 22, pet_type: 'bach_ho', pet_name: 'Fodder Exploring', rarity_key: 'common', is_active: false, status: 'exploring' },
        { pet_id: 23, pet_type: 'bach_ho', pet_name: 'Fodder Shop Staff', rarity_key: 'common', is_active: false },
        { pet_id: 24, pet_type: 'cuu_vi_hong_ho', pet_name: 'Fodder Sig Owner', rarity_key: 'common', is_active: false },
        { pet_id: 25, pet_type: 'bach_ho', pet_name: 'Fodder Clean', rarity_key: 'common', is_active: false },
      ],
      petItems: [
        { id: 700, item_id: 'sig_weapon_cuu_vi_hong_ho', quantity: 1, equipped_to_pet: null, slot: null },
      ],
      phapTuong: {
        11: { pet_id: 11, pet_type: 'bach_ho', element: 'Kim', tier_key: 'common', branch_key: 'b1', branch_locked: true, power_pct: 200, upgrade_level: 10, is_thai_so: false, thai_so_level: 0 },
      },
      loadoutPetIds: [21],
      explorerPetIds: [22],
      shopStaffPetIds: [23],
    },
  });

  try {
    // GUARD 1: heldMinutes < 10 blocked!
    const g1Fail = await accrueLinhNguyenFromPetWallet('u_guard', { petId: 10, now: tMorning });
    assert.equal(g1Fail.success, false);
    assert.equal(g1Fail.error, 'WALLET_MATURITY_LOCKED');

    // GUARD 2: Lock morning snapshot to pet #11, attempt 23:59 swap onto Hồn Nguyên pet #12 -> BLOCKED!
    const snap = await lockDailyLinhNguyenSnapshot('u_guard', 11, tMorning);
    assert.equal(snap.success, true);

    const g2SwapBlocked = await accrueLinhNguyenFromPetWallet('u_guard', { petId: 12, now: tNight2359 });
    assert.equal(g2SwapBlocked.success, false);
    assert.equal(g2SwapBlocked.error, 'DAILY_SNAPSHOT_PET_MISMATCH');

    // Claiming on the snapshot-locked pet #11 succeeds once
    const g2Ok = await accrueLinhNguyenFromPetWallet('u_guard', { petId: 11, now: tNight2359 });
    assert.equal(g2Ok.success, true);
    assert.equal(g2Ok.linh_nguyen_id, 'linh_nguyen_pham');

    // Double-claim same UTC+7 day blocked
    const g2Dup = await accrueLinhNguyenFromPetWallet('u_guard', { petId: 11, now: tNight2359 });
    assert.equal(g2Dup.success, false);
    assert.equal(g2Dup.error, 'DAILY_LINH_NGUYEN_ALREADY_CLAIMED');

    // Next UTC+7 day (00:01) allows fresh accrual on Hồn Nguyên pet #12!
    const g2NextDay = await accrueLinhNguyenFromPetWallet('u_guard', { petId: 12, now: tNextDay0001 });
    assert.equal(g2NextDay.success, true);
    assert.equal(g2NextDay.linh_nguyen_id, 'linh_nguyen_hon_nguyen');

    // GUARD 3: All 5 fodder safety locks hard-block sacrifice!
    const lockActive = await ascendThaiSoPhapTuong('u_guard', { petId: 11, fodderPetIds: [10, 25] });
    assert.equal(lockActive.success, false);
    assert.equal(lockActive.error, 'FODDER_PET_ACTIVE_OR_EQUIPPED');

    const lockLoadout = await ascendThaiSoPhapTuong('u_guard', { petId: 11, fodderPetIds: [21, 25] });
    assert.equal(lockLoadout.success, false);
    assert.equal(lockLoadout.error, 'FODDER_PET_IN_LOADOUT_OR_TEAM');

    const lockExplorer = await ascendThaiSoPhapTuong('u_guard', { petId: 11, fodderPetIds: [22, 25] });
    assert.equal(lockExplorer.success, false);
    assert.equal(lockExplorer.error, 'FODDER_PET_BUSY_EXPLORING');

    const lockStaff = await ascendThaiSoPhapTuong('u_guard', { petId: 11, fodderPetIds: [23, 25] });
    assert.equal(lockStaff.success, false);
    assert.equal(lockStaff.error, 'FODDER_PET_SHOP_STAFF');

    const lockSig = await ascendThaiSoPhapTuong('u_guard', { petId: 11, fodderPetIds: [24, 25] });
    assert.equal(lockSig.success, false);
    assert.equal(lockSig.error, 'FODDER_PET_OWNS_SIGNATURE_RELIC');
  } finally {
    __resetPhapTuongTestStore(null);
  }
});

test('6. Guard 4 — Pre-Cap Combat Routing at 400% MAX Thái Sơ in statsCompiler, haxEngine, 1v1 & 3v3 simulations', async () => {
  // (a) Crit Rate <= 95% even with 400% MAX Thái Sơ Kim + massive bonus_crit
  const kimMax = await compileCombatant({
    user_id: 'g4_kim',
    username: 'KimThaiSo',
    level: 100,
    pet: {
      pet_type: 'van_kiem_de_ton_ho',
      element: 'Kim',
      level: 100,
      star: 10,
      is_evolved: true,
      is_hon_nguyen: true,
      base_atk: 5000,
      base_def: 3000,
      base_spd: 3000,
      phap_tuong: { element: 'Kim', tier_key: 'hon_nguyen', branch_key: 'b1', is_thai_so: true, power_pct: 400 },
    },
    equipment: {
      weapon: { item_id: 'weapon_mythic_4', bonus_atk: 1000, bonus_crit: 90 },
      gem: { item_id: 'gem_mythic_1', bonus_crit: 50 },
      soul: { item_id: 'soul_mythic_1', bonus_crit: 50 },
    },
  }, 'attacker', { ignoreDiscontent: true, skipExplorerCheck: true });
  assert.ok(kimMax.critRate <= 0.95, `critRate must be <= 0.95 at 400% MAX Thái Sơ, got ${kimMax.critRate}`);

  // (b) DEF Pierce <= 72% even with 400% MAX Thái Sơ Kim + stacked DEF pierce
  const defPierceRes = computeEffectiveDefPiercePct(kimMax, { isCrit: true });
  assert.ok(defPierceRes.defPiercePct <= 0.72 + 1e-9, `defPiercePct must be <= 0.72, got ${defPierceRes.defPiercePct}`);

  // (c) Shield Pierce <= 65% (and Tru Tiên <= 75%) even with 400% MAX Thái Sơ Hỏa/Hỗn Độn
  const hoaMax = await compileCombatant({
    user_id: 'g4_hoa',
    username: 'HoaThaiSo',
    level: 100,
    pet: {
      pet_type: 'hong_mong_cuu_vy_tien',
      element: 'Hỏa',
      level: 100,
      star: 10,
      is_evolved: true,
      is_hon_nguyen: true,
      base_atk: 5000,
      base_def: 3000,
      base_spd: 3000,
      phap_tuong: { element: 'Hỏa', tier_key: 'hon_nguyen', branch_key: 'b2', is_thai_so: true, power_pct: 400 },
    },
    equipment: {
      weapon: { item_id: 'weapon_epic_5', bonus_atk: 900 },
    },
  }, 'attacker', { ignoreDiscontent: true, skipExplorerCheck: true });
  const spRes = computeEffectiveShieldPiercePct(hoaMax, kimMax, { forcedShieldPiercePct: 0.60 });
  assert.ok(spRes.shieldPiercePct <= 0.65 + 1e-9, `shieldPiercePct must be <= 0.65, got ${spRes.shieldPiercePct}`);

  // (d) True Damage Resist <= 75% even with 400% MAX Thái Sơ Thổ/Quang + stacked trueDmgResistPct
  const thoMax = await compileCombatant({
    user_id: 'g4_tho',
    username: 'ThoThaiSo',
    level: 100,
    pet: {
      pet_type: 'huyen_hoang_thach_su',
      element: 'Thổ',
      level: 100,
      star: 10,
      is_evolved: true,
      is_hon_nguyen: true,
      base_atk: 4000,
      base_def: 6000,
      base_spd: 2000,
      phap_tuong: { element: 'Thổ', tier_key: 'hon_nguyen', branch_key: 'b3', is_thai_so: true, power_pct: 400 },
    },
  }, 'defender', { ignoreDiscontent: true, skipExplorerCheck: true });
  thoMax.bossConfig = { trueDamageResistPct: 0.60 };
  const trueRes = getTrueDamageResistPct(thoMax, kimMax, 1);
  assert.ok(trueRes <= 0.75 + 1e-9, `trueDmgResistPct must be <= 0.75, got ${trueRes}`);

  // (e) Evasion <= 55% even with 400% MAX Thái Sơ Lôi + thai_am_ngoc_tho + soul_epic_5 + dodgeCapBonus
  const loiMax = await compileCombatant({
    user_id: 'g4_loi',
    username: 'LoiThaiSo',
    level: 100,
    pet: {
      pet_type: 'thai_am_ngoc_tho',
      element: 'Lôi',
      level: 100,
      star: 10,
      is_evolved: true,
      is_hon_nguyen: true,
      base_atk: 4500,
      base_def: 3000,
      base_spd: 6000,
      phap_tuong: { element: 'Lôi', tier_key: 'hon_nguyen', branch_key: 'b2', is_thai_so: true, power_pct: 400 },
    },
    equipment: {
      soul: { item_id: 'soul_epic_5' },
    },
  }, 'defender', { ignoreDiscontent: true, skipExplorerCheck: true });
  // Roll at 0.56 MUST NOT full-dodge (evasion cap strictly <= 0.55!)
  const dodgeAt56 = evaluateTargetDodgePhase(kimMax, loiMax, () => 0.56, { checkGuaranteedDodge: false });
  assert.ok(!dodgeAt56 || !dodgeAt56.isDodged, 'Roll 0.56 must NOT full-dodge because evasion cap is strictly <= 55%');

  // Verify triggerAttackPhase produces finite positive damage (zero NaN)
  const atkPhase = triggerAttackPhase(kimMax, thoMax, 5000, () => 0.96, { multiplier: 1, isTrueDamage: false });
  assert.ok(Number.isFinite(atkPhase.damage) && atkPhase.damage > 0);
  assert.equal(atkPhase.isCrit, false, 'Roll 0.96 must NOT crit because critRate cap is strictly <= 95%');

  // (f) Live 1v1 simulation with BOTH combatants at 400% MAX Thái Sơ -> completes cleanly, finite HP, 0 NaN
  const sim1v1 = await simulateBattle(kimMax, hoaMax, { seed: 42, fastMode: false });
  assert.ok(sim1v1 && Boolean(sim1v1.winnerId || sim1v1.winner), '1v1 simulation must resolve a winner');
  const atkEndHp = Number(sim1v1.finalHp?.attacker ?? sim1v1.attacker?.currentHp ?? kimMax.currentHp);
  const defEndHp = Number(sim1v1.finalHp?.defender ?? sim1v1.defender?.currentHp ?? hoaMax.currentHp);
  assert.ok(Number.isFinite(atkEndHp) && Number.isFinite(defEndHp), '1v1 end HP must be finite numbers');

  // (g) Live 3v3 simulation with 400% MAX Thái Sơ combatants -> completes cleanly, finite HP, 0 NaN
  const sim3v3 = simulateTeamBattle(
    [kimMax, hoaMax],
    [thoMax, loiMax],
    { seed: 77 },
  );
  assert.ok(sim3v3 && ['A', 'B', 'teamA', 'teamB'].includes(sim3v3.winnerSide || sim3v3.winner), `3v3 simulation must resolve a winner, got ${sim3v3?.winnerSide || sim3v3?.winner}`);
  for (const u of [...sim3v3.teamA, ...sim3v3.teamB]) {
    assert.ok(Number.isFinite(u.currentHp) && Number.isFinite(u.maxHp));
  }
});

test('7. Unified V25_CHANGELOG gift bundle (4,000 LT + 15 TT + 1/2/1 Reset Cards ignore_cap:true) & 7-user early-ack delta reconciliation', async () => {
  assert.equal(LATEST_VERSION, '2.6');
  assert.equal(V25_CHANGELOG.ack_reward_lt, 4000);
  assert.equal(V25_CHANGELOG.ack_reward_bundle.linh_thach, 4000);
  assert.equal(V25_CHANGELOG.ack_reward_bundle.red_gold_crystals, 15);
  assert.equal(
    V25_CHANGELOG.ack_reward_summary,
    '+4.000 LT • +15 TT • +1× Thẻ Reset Bí Cảnh • +2× Thẻ Reset Tháp 3v3 • +1× Thẻ Reset Đấu Trường',
  );
  assert.equal(UNICODE_PICTO_RE.test(JSON.stringify(V25_CHANGELOG)), false, 'V25_CHANGELOG must have 0 Unicode pictograph emojis');

  // Verify historical V25 bundle preserves 4,000 LT + 15 TT + 1/2/1 Reset Cards with ignore_cap: true,
  // while active acknowledgeUpdate grants LATEST_VERSION ('2.6' -> +2,000 LT short gift).
  const v25Bundle = getUpdateAckBundle('2.5');
  assert.equal(v25Bundle.linh_thach, 4000);
  assert.equal(v25Bundle.red_gold_crystals, 15);
  assert.equal(v25Bundle.items.length, 3);
  for (const item of v25Bundle.items) {
    assert.equal(item.ignore_cap, true);
  }

  const v25AckUid = '900000000000250001'; // Aged Discord Snowflake (>30d)
  __resetUpdateGateTestStore({
    [v25AckUid]: {
      level: 30,
      updated_at: new Date().toISOString(),
      linh_thach: 1000,
      red_gold_crystals: 5,
      last_seen_update_version: '2.5',
      inventory: {
        dungeon_reset_card: 10,
        team_tower_reset_card: 10,
        tournament_reset_card: 10,
      },
    },
  });
  try {
    const ack = await acknowledgeUpdate(v25AckUid);
    assert.equal(ack.success, true);
    assert.equal(ack.acknowledged_version, '2.6');
    assert.equal(ack.granted_lt, 2000);
    assert.equal(ack.granted_tt, 0);
    assert.equal(ack.linh_thach, 3000);
    assert.equal(ack.red_gold_crystals, 5);
  } finally {
    __resetUpdateGateTestStore(null);
  }

  // Exact 7 early-ack user IDs delta reconciliation (+2,000 LT + 15 TT + 1/2/1 reset cards ignore_cap:true, idempotent!)
  assert.deepEqual([...EARLY_V25_ACK_USER_IDS], [
    '1573994047905861674',
    '470996182072819723',
    '1027878267325272155',
    '941676836142874694',
    '994613794405896232',
    '618368652269453323',
    '821912616774664223',
  ]);
  assert.equal(EARLY_V25_ACK_DELTA_BUNDLE.linh_thach, 2000);
  assert.equal(EARLY_V25_ACK_DELTA_BUNDLE.red_gold_crystals, 15);

  const seedUsers = {};
  const seedInv = {};
  for (const uid of EARLY_V25_ACK_USER_IDS) {
    seedUsers[uid] = { linh_thach: 2000, red_gold_crystals: 0 };
    seedInv[uid] = { dungeon_reset_card: 10, team_tower_reset_card: 10, tournament_reset_card: 10 };
  }
  const pass1 = planEarlyV25AckDeltaReconciliation(seedUsers, seedInv, new Set());
  assert.equal(pass1.appliedUserIds.length, 7);
  for (const uid of EARLY_V25_ACK_USER_IDS) {
    assert.equal(pass1.users[uid].linh_thach, 4000);
    assert.equal(pass1.users[uid].red_gold_crystals, 15);
    assert.equal(pass1.inventory[uid].dungeon_reset_card, 11);
    assert.equal(pass1.inventory[uid].team_tower_reset_card, 12);
    assert.equal(pass1.inventory[uid].tournament_reset_card, 11);
  }
  // 2nd run is 100% idempotent (0 double-pay!)
  const pass2 = planEarlyV25AckDeltaReconciliation(pass1.users, pass1.inventory, pass1.grantedSet);
  assert.equal(pass2.appliedUserIds.length, 0);
  assert.equal(pass2.skippedAlreadyGrantedIds.length, 7);
  assert.equal(pass2.users[EARLY_V25_ACK_USER_IDS[0]].linh_thach, 4000);

  // SQL plan contains all new tables + 7-user reconciliation blocks
  const sqlList = buildVer26FullMigrationSql();
  const fullSql = sqlList.join('\n');
  assert.ok(fullSql.includes('CREATE TABLE IF NOT EXISTS public.user_pet_phap_tuong'));
  assert.ok(fullSql.includes('CREATE TABLE IF NOT EXISTS public.user_linh_nguyen_ledger'));
  assert.ok(fullSql.includes('CREATE TABLE IF NOT EXISTS public.v25_early_ack_delta_grants'));
  assert.ok(fullSql.includes('GRANT ALL PRIVILEGES ON TABLE public.user_pet_phap_tuong'));
  assert.ok(fullSql.includes('user_linh_nguyen_ledger_id_seq'));
  assert.ok(fullSql.includes('INSERT INTO public.user_pet_phap_tuong'));
  assert.ok(fullSql.includes("'b3'") && fullSql.includes('400'));
  for (const uid of EARLY_V25_ACK_USER_IDS) {
    assert.ok(fullSql.includes(uid), `Migration SQL missing early-ack user ${uid}`);
  }
});

test('8. Safe Placeholder Fallbacks & CLI Dry-Runs (migrate, ingest 658 master + 3 Elf medallions, release-bump offline-dry-run)', () => {
  // Placeholder asset & emoji fallbacks for unreleased v2.6 entries
  assert.match(cat.publicAssetUrl('assets/phap_tuong/phap_tuong_thai_so_kim.webp'), /^https:\/\/cdn\.thodong\.com\//);
  assert.match(cat.getHonNguyenPortraitUrl('vinh_da_huyet_tinh_elf'), /^https:\/\/cdn\.thodong\.com\//);
  assert.ok(resolvePetSplashAsset('vinh_da_huyet_tinh_elf', true, undefined, true));
  assert.ok(resolveHonNguyenPortraitAsset('vinh_da_huyet_tinh_elf'));
  assert.ok(resolveEquipItemAsset({ item_id: 'sig_weapon_vinh_da_huyet_tinh_elf', item_type: 'weapon' }));
  assert.ok(resolvePhapTuongAsset('phap_tuong_thai_so_kim'));
  assert.match(petEmoji('vinh_da_huyet_tinh_elf', '', { isEvolved: true, isHonNguyen: true }), /^<a?:[a-z0-9_]+:\d+>$/i);
  assert.match(equipEmoji('sig_weapon_vinh_da_huyet_tinh_elf'), /^<a?:[a-z0-9_]+:\d+>$/i);
  assert.match(phapTuongEmoji('pt_thai_so_kim', 'Kim'), /^<a?:[a-z0-9_]+:\d+>$/i);
  assert.match(linhNguyenEmoji('linh_nguyen_hon_nguyen'), /^<a?:[a-z0-9_]+:\d+>$/i);

  // Asset ingestion planner verifies 668 Master entries (incl. 10 Chân Thần + 10 Hồn Nguyên frames) & 3 saved Elf Medallions with dual target paths
  const plan = planAssetIngestion({ masterPath: DEFAULT_MASTER_JSON_PATH, sourceDir: DEFAULT_SOURCE_DIR, repoRoot: ROOT });
  assert.equal(plan.totalEntries, 668);
  assert.equal(plan.countsByKind.hn_medallion, 41);
  assert.equal(plan.countsByKind.frame, 20);
  assert.equal(plan.countsByKind.background, 10);
  assert.equal(plan.countsByKind.standard_sprite, 597);
  assert.equal(plan.emojiEligibleCount, 628);
  assert.equal(plan.emojiApiNameCollisions.length, 0);
  assert.ok(plan.matchedCount >= 3, `Expected >= 3 matched Elf medallions in generated_output, got ${plan.matchedCount}`);
  for (const m of plan.matched.filter((x) => x.kind === 'hn_medallion')) {
    assert.ok(m.relTargets.some((t) => t.startsWith('assets/pets/') && t.endsWith('_hon_nguyen_icon.webp')));
    assert.ok(m.relTargets.some((t) => t.startsWith('assets/hon_nguyen_icons/') && t.endsWith('_hn.webp')));
  }

  // CLI dry-run smoke checks (exit code 0, zero live DB / asset / BotGhost mutations!)
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/migrate_v2_6_expansion.mjs'), '--dry-run'], { stdio: 'pipe' });
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/ingest_v2_6_expansion_assets.mjs'), '--dry-run'], { stdio: 'pipe' });
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/deploy_v2_5_release_bump_botghost.mjs'), '--offline-dry-run'], { stdio: 'pipe' });
});

function createTrackedSupabaseMock({ tables = {}, failTable = null, failOnUpdateTable = null, rpcHandlers = {} } = {}) {
  const queryLog = [];
  const mutationLog = [];

  const makeChain = (tableName) => {
    const rec = { table: tableName, op: 'select', cols: null, eqs: {}, ins: {}, ors: [] };
    const exec = () => {
      queryLog.push({ ...rec });
      if (failTable === tableName) {
        return { data: null, error: { message: `mock_error_on_${tableName}` } };
      }
      if (rec.op === 'update' || rec.op === 'delete' || rec.op === 'insert') {
        mutationLog.push({ table: tableName, op: rec.op, payload: rec.payload, eqs: { ...rec.eqs }, ins: { ...rec.ins }, ors: [...rec.ors] });
        if (rec.op === 'update' && failOnUpdateTable === tableName) {
          return { data: null, error: { message: `mock_write_fail_${tableName}` } };
        }
        return { data: [], error: null };
      }
      const rows = tables[tableName];
      if (rec.singleMode === 'maybeSingle' || rec.singleMode === 'single') {
        if (Array.isArray(rows)) return { data: rows[0] ?? null, error: null };
        return { data: rows ?? null, error: null };
      }
      return { data: Array.isArray(rows) ? rows : (rows ? [rows] : []), error: null };
    };

    const chain = {
      select(cols) { rec.cols = cols; return chain; },
      eq(k, v) { rec.eqs[k] = v; return chain; },
      in(k, vals) { rec.ins[k] = vals; return chain; },
      or(expr) { rec.ors.push(expr); return chain; },
      order() { return chain; },
      limit() { return chain; },
      update(payload) { rec.op = 'update'; rec.payload = payload; return chain; },
      delete() { rec.op = 'delete'; return chain; },
      insert(payload) { rec.op = 'insert'; rec.payload = payload; return chain; },
      single() { rec.singleMode = 'single'; return Promise.resolve(exec()); },
      maybeSingle() { rec.singleMode = 'maybeSingle'; return Promise.resolve(exec()); },
      then(resolve, reject) { return Promise.resolve(exec()).then(resolve, reject); },
    };
    return chain;
  };

  return {
    queryLog,
    mutationLog,
    from: (tableName) => makeChain(tableName),
    rpc: async (fnName, params) => {
      mutationLog.push({ op: 'rpc', fnName, params });
      if (rpcHandlers[fnName]) return rpcHandlers[fnName](params);
      return { data: [{ ok: true, new_qty: 10, new_balance: 1000 }], error: null };
    },
  };
}

test('9. Fix Round 1 [CRITICAL #1]: Live DB Guard 3 queries use real schema (user_loadouts, user_team_tower, explorer_expeditions, user_shop_staff.in) & fail-closed on DB errors', async () => {
  const uid = '900111222333444555';
  const mockSb = createTrackedSupabaseMock({
    tables: {
      users: { user_id: uid, username: 'LiveSchemaTester', linh_thach: 500000, red_gold_crystals: 500 },
      user_inventory: [{ item_id: 'linh_nguyen_pham', quantity: 20 }],
      user_pets: [
        { pet_id: 1, user_id: uid, pet_type: 'bach_ho', pet_name: 'Target', element: 'Kim', rarity_key: 'common', is_active: true, quantity: 1 },
        { pet_id: 2, user_id: uid, pet_type: 'bach_ho', pet_name: 'TowerPet', element: 'Kim', rarity_key: 'common', is_active: false, quantity: 1 },
        { pet_id: 3, user_id: uid, pet_type: 'bach_ho', pet_name: 'CleanPet', element: 'Kim', rarity_key: 'common', is_active: false, quantity: 1 },
      ],
      user_pet_items: [],
      user_pet_phap_tuong: [
        { user_id: uid, pet_id: 1, pet_type: 'bach_ho', element: 'Kim', tier_key: 'common', branch_key: 'b1', branch_locked: true, power_pct: 200, upgrade_level: 10, is_thai_so: false, thai_so_level: 0 },
      ],
      user_loadouts: [{ pet_id: 1 }],
      user_team_tower: { slot1_pet_id: 1, slot2_pet_id: 2, slot3_pet_id: null },
      explorer_expeditions: [],
      user_shop_staff: [],
    },
  });

  __setSupabaseMockForPhapTuong(mockSb);
  try {
    // Pet #2 is in user_team_tower.slot2_pet_id -> MUST be blocked!
    const res = await ascendThaiSoPhapTuong(uid, { petId: 1, fodderPetIds: [2, 3] });
    assert.equal(res.success, false);
    assert.equal(res.error, 'FODDER_PET_IN_LOADOUT_OR_TEAM');

    // Verify exact real tables & columns queried:
    assert.equal(mockSb.queryLog.some((q) => q.table === 'user_explorations'), false, 'Must NEVER query nonexistent user_explorations');
    const loadoutsQ = mockSb.queryLog.find((q) => q.table === 'user_loadouts');
    assert.ok(loadoutsQ && !String(loadoutsQ.cols).includes('team_pet_ids'), 'user_loadouts query must NOT select nonexistent team_pet_ids');
    const towerQ = mockSb.queryLog.find((q) => q.table === 'user_team_tower');
    assert.ok(towerQ && String(towerQ.cols).includes('slot1_pet_id'), 'Must query user_team_tower slot1/2/3_pet_id');
    const expQ = mockSb.queryLog.find((q) => q.table === 'explorer_expeditions');
    assert.ok(expQ, 'Must query real explorer_expeditions table');
    assert.equal(String(expQ.cols).includes('completed_at'), false, 'explorer_expeditions has NO completed_at column');
    const staffQ = mockSb.queryLog.find((q) => q.table === 'user_shop_staff');
    assert.ok(staffQ && !staffQ.eqs.user_id && Array.isArray(staffQ.ins.pet_id), 'user_shop_staff must filter by .in(pet_id, petIds), NEVER .eq(user_id)');

    // Fail-closed test: if explorer_expeditions or user_shop_staff returns DB error, MUST reject/throw (NEVER treat as unlocked!)
    const failSb = createTrackedSupabaseMock({
      tables: {
        users: { user_id: uid, username: 'FailClosed', linh_thach: 500000, red_gold_crystals: 500 },
        user_pets: [{ pet_id: 1 }, { pet_id: 2 }, { pet_id: 3 }],
      },
      failTable: 'user_shop_staff',
    });
    __setSupabaseMockForPhapTuong(failSb);
    await assert.rejects(
      () => ascendThaiSoPhapTuong(uid, { petId: 1, fodderPetIds: [2, 3] }),
      /Fail-closed DB query error on user_shop_staff/,
    );
  } finally {
    __setSupabaseMockForPhapTuong(undefined);
  }
});

test('10. Fix Round 1 [CRITICAL #2]: getProfileData attaches pet.phap_tuong from user_pet_phap_tuong (and degrades safely on pre-migration DB)', async () => {
  const uid = '800222333444555666';
  const ptRow = {
    user_id: uid,
    pet_id: 42,
    pet_type: 'bach_ho',
    element: 'Kim',
    tier_key: 'common',
    branch_key: 'b2',
    branch_locked: true,
    power_pct: 200,
    upgrade_level: 10,
    is_thai_so: false,
    thai_so_level: 0,
  };
  const mockSb = createTrackedSupabaseMock({
    tables: {
      users: { user_id: uid, username: 'ProfilePtTester', level: 50, exp: 0, linh_thach: 1000, red_gold_crystals: 0 },
      user_pets: { pet_id: 42, user_id: uid, pet_type: 'bach_ho', pet_name: 'Bạch Hổ', element: 'Kim', rarity_key: 'common', level: 50, star: 5, atk: 500, def: 300, spd: 300, is_active: true },
      v_user_equipped_items: [],
      user_pet_items: [],
      user_pet_phap_tuong: [ptRow],
      user_roles: [],
      user_domains: [],
      explorer_expeditions: null,
      user_quanli_profiles: { user_id: uid, vacation_mode: false },
    },
  });

  const prof = await getProfileData(uid, { supabase: mockSb, skipCache: true });
  assert.ok(prof?.pet?.phap_tuong, 'getProfileData must attach pet.phap_tuong from user_pet_phap_tuong');
  assert.equal(prof.pet.phap_tuong.branch_key, 'b2');
  assert.equal(prof.pet.phap_tuong.power_pct, 200);

  // Graceful degradation when user_pet_phap_tuong errors (pre-migration DB) -> MUST NOT throw 503!
  const preMigSb = createTrackedSupabaseMock({
    tables: {
      users: { user_id: uid, username: 'PreMigTester', level: 50, exp: 0, linh_thach: 1000, red_gold_crystals: 0 },
      user_pets: { pet_id: 42, user_id: uid, pet_type: 'bach_ho', pet_name: 'Bạch Hổ', element: 'Kim', rarity_key: 'common', level: 50, star: 5, atk: 500, def: 300, spd: 300, is_active: true },
      v_user_equipped_items: [],
      user_pet_items: [],
      user_roles: [],
      user_domains: [],
      explorer_expeditions: null,
      user_quanli_profiles: { user_id: uid, vacation_mode: false },
    },
    failTable: 'user_pet_phap_tuong',
  });
  const preMigProf = await getProfileData(uid, { supabase: preMigSb, skipCache: true });
  assert.equal(preMigProf.username, 'PreMigTester');
  assert.equal(preMigProf.pet.phap_tuong, undefined);
});

test('11. Fix Round 1 [CRITICAL #3]: Guard 1 rejects stale wallet_deposited_at (2h old) when last_deposit_at is 3m ago', async () => {
  const now = new Date('2026-12-08T05:00:00Z');
  const twoHoursAgo = new Date(now.getTime() - 120 * 60 * 1000).toISOString();
  const threeMinsAgo = new Date(now.getTime() - 3 * 60 * 1000).toISOString();

  __resetPhapTuongTestStore({
    u_stale: {
      linh_thach: 10000,
      pets: [
        {
          pet_id: 77,
          pet_type: 'bach_ho',
          pet_name: 'StaleBypassPet',
          rarity_key: 'common',
          is_active: true,
          pet_wallet_lt: 5000,
          wallet_deposited_at: twoHoursAgo,
          last_deposit_at: threeMinsAgo,
          discontent: 0,
        },
      ],
    },
  });

  try {
    const res = await accrueLinhNguyenFromPetWallet('u_stale', { petId: 77, now });
    assert.equal(res.success, false);
    assert.equal(res.error, 'WALLET_MATURITY_LOCKED');
    assert.ok(res.held_minutes < 10, `held_minutes must reflect newer last_deposit_at (~3m), got ${res.held_minutes}`);
  } finally {
    __resetPhapTuongTestStore(null);
  }
});

test('12. Fix Round 1 [CRITICAL #4 & HIGH #5]: Stacked fodder quantity:3 -> quantity:2 (NOT wiped) + live order-of-operations & rollback on failure', async () => {
  // Part A: Stacked fodder quantity: 3 -> quantity: 2 (NOT deleted!) + single-copy fodder deleted & refunded
  __resetPhapTuongTestStore({
    u_stack: {
      linh_thach: 10000,
      red_gold_crystals: 100,
      inventory: { linh_nguyen_pham: 10 },
      pets: [
        { pet_id: 1, pet_type: 'bach_ho', pet_name: 'Target', element: 'Kim', rarity_key: 'common', is_active: true, quantity: 1 },
        { pet_id: 2, pet_type: 'hoa_thach_nham_nham', pet_name: 'StackedFodder', element: 'Thổ', rarity_key: 'common', is_active: false, quantity: 3, pet_wallet_lt: 9000 },
        { pet_id: 3, pet_type: 'bang_tuyet_ho', pet_name: 'LastCopyFodder', element: 'Thủy', rarity_key: 'common', is_active: false, quantity: 1, pet_wallet_lt: 1200 },
      ],
      petItems: [
        { id: 901, item_id: 'weapon_common_1', quantity: 1, equipped_to_pet: '2', slot: 'weapon' },
        { id: 902, item_id: 'weapon_common_2', quantity: 1, equipped_to_pet: '3', slot: 'weapon' },
      ],
      phapTuong: {
        1: { pet_id: 1, pet_type: 'bach_ho', element: 'Kim', tier_key: 'common', branch_key: 'b1', branch_locked: true, power_pct: 200, upgrade_level: 10, is_thai_so: false, thai_so_level: 0 },
      },
    },
  });

  try {
    const res = await ascendThaiSoPhapTuong('u_stack', { petId: 1, fodderPetIds: [2, 3] });
    assert.equal(res.success, true);
    const st = __getPhapTuongTestState('u_stack');
    const stackedRow = st.pets.find((p) => p.pet_id === 2);
    assert.ok(stackedRow, 'Stacked fodder row (quantity 3) must NOT be deleted!');
    assert.equal(stackedRow.quantity, 2, 'Stacked fodder row must decrement from 3 -> 2');
    assert.equal(st.pets.some((p) => p.pet_id === 3), false, 'Last-copy fodder row (quantity 1) must be deleted');
    // Only last-copy fodder #3 wallet (1200) refunded & item #902 unequipped; stacked #2 keeps its wallet & gear!
    assert.equal(res.refunded_wallet_lt, 1200);
    assert.equal(st.user.linh_thach, 11200);
    assert.equal(st.petItems.find((i) => i.id === 901).equipped_to_pet, '2');
    assert.equal(st.petItems.find((i) => i.id === 902).equipped_to_pet, null);
  } finally {
    __resetPhapTuongTestStore(null);
  }

  // Part B: Live DB rollback when user_pet_phap_tuong update fails -> deducts roll back & refundedWalletLt is NEVER credited!
  const uid = '911222333444555666';
  const failAscSb = createTrackedSupabaseMock({
    tables: {
      users: { user_id: uid, username: 'RollbackTester', linh_thach: 50000, red_gold_crystals: 500 },
      user_inventory: [{ item_id: 'linh_nguyen_pham', quantity: 20 }],
      user_pets: [
        { pet_id: 1, user_id: uid, pet_type: 'bach_ho', pet_name: 'Target', element: 'Kim', rarity_key: 'common', is_active: true, quantity: 1 },
        { pet_id: 2, user_id: uid, pet_type: 'bach_ho', pet_name: 'F1', element: 'Kim', rarity_key: 'common', is_active: false, quantity: 1, wallet_lt: 5000 },
        { pet_id: 3, user_id: uid, pet_type: 'bach_ho', pet_name: 'F2', element: 'Kim', rarity_key: 'common', is_active: false, quantity: 1, wallet_lt: 5000 },
      ],
      user_pet_items: [],
      user_pet_phap_tuong: [
        { user_id: uid, pet_id: 1, pet_type: 'bach_ho', element: 'Kim', tier_key: 'common', branch_key: 'b1', branch_locked: true, power_pct: 200, upgrade_level: 10, is_thai_so: false, thai_so_level: 0 },
      ],
      user_loadouts: [],
      user_team_tower: null,
      explorer_expeditions: [],
      user_shop_staff: [],
    },
    failOnUpdateTable: 'user_pet_phap_tuong',
  });

  __setSupabaseMockForPhapTuong(failAscSb);
  try {
    await assert.rejects(() => ascendThaiSoPhapTuong(uid, { petId: 1, fodderPetIds: [2, 3] }), /Ascend Thái Sơ failed/);
    // Verify LT refund RPC was NEVER called before failure!
    const ltRefundCalls = failAscSb.mutationLog.filter((m) => m.op === 'rpc' && m.fnName === 'rpc_adjust_user_lt');
    assert.equal(ltRefundCalls.length, 0, 'Wallet LT refund must NEVER execute when ascension fails!');
    // Verify TT and Linh Nguyên deductions were rolled back (+delta after -delta)
    const ttCalls = failAscSb.mutationLog.filter((m) => m.op === 'rpc' && m.fnName === 'rpc_adjust_user_red_gold_crystals');
    assert.equal(ttCalls.length, 2, 'TT deduction must be compensated on failure');
    assert.equal(ttCalls[0].params.p_delta + ttCalls[1].params.p_delta, 0);
    // Verify deleted last-copy fodder user_pets rows are re-inserted when Step 3 fails!
    const petRestoreInserts = failAscSb.mutationLog.filter((m) => m.table === 'user_pets' && m.op === 'insert');
    assert.equal(petRestoreInserts.length, 1, 'Deleted last-copy fodder user_pets rows must be re-inserted on Step 3 failure');
    assert.deepEqual(
      petRestoreInserts[0].payload.map((p) => p.pet_id).sort((a, b) => a - b),
      [2, 3],
      'Rollback must re-insert both deleted fodder pets #2 and #3',
    );
    // Verify same-species active target #1 (bach_ho) prevented matching equipped_to_pet by species pet_type!
    const unequipCalls = failAscSb.mutationLog.filter((m) => m.table === 'user_pet_items' && m.op === 'update');
    assert.ok(unequipCalls.length >= 2);
    for (const uq of unequipCalls) {
      assert.equal(uq.ors.some((o) => o.includes('bach_ho')), false, 'Must NOT unequip by pet_type when a surviving pet shares that species');
    }
  } finally {
    __setSupabaseMockForPhapTuong(undefined);
  }
});

test('13. Fix Round 1 [HIGH #6]: Kim b2 critRateScalePct applies ONCE (never squared across statsCompiler + haxEngine)', async () => {
  // Kim b2 at common 200% -> secondary_base_rate 0.025 * 1.0 * 2.0 = +0.05 (+5% proportional critRate)
  // Base critRate = 0.05 (base) + 0.15 (weapon_epic_2? No, explicit bonus_crit: 35 -> 0.40)
  // Scaled ONCE = 0.40 * 1.05 = 0.42 (if squared would be 0.40 * 1.05 * 1.05 = 0.441!)
  const actor = await compileCombatant({
    user_id: 'g6_kim_b2',
    username: 'KimB2SingleScale',
    level: 50,
    pet: {
      pet_type: 'hoa_thach_nham_nham',
      element: 'Kim',
      level: 50,
      star: 5,
      base_atk: 2000,
      base_def: 1000,
      base_spd: 1000,
      phap_tuong: { element: 'Kim', tier_key: 'common', branch_key: 'b2', power_pct: 200, is_thai_so: false },
    },
    equipment: {
      weapon: { item_id: 'weapon_common_1', bonus_atk: 150, bonus_crit: 35 },
    },
  }, 'attacker', { ignoreDiscontent: true, skipExplorerCheck: true });

  const target = await compileCombatant({
    user_id: 'g6_dummy',
    username: 'Dummy',
    level: 50,
    pet: { pet_type: 'hoa_thach_nham_nham', element: 'Thổ', level: 50, star: 5, base_atk: 1000, base_def: 1000, base_spd: 500 },
  }, 'defender', { ignoreDiscontent: true, skipExplorerCheck: true });

  // Verify compiled critRate = 0.40 * 1.05 = 0.42
  assert.ok(Math.abs(actor.critRate - 0.42) < 1e-6, `Expected compiled critRate 0.42, got ${actor.critRate}`);
  assert.equal(actor.ptCritRatePreScaled, true);

  // Verify triggerAttackPhase does NOT re-multiply critRate (roll 0.43 MUST NOT crit, effectiveCritRate === 0.42!)
  const atkRes = triggerAttackPhase(actor, target, 2000, () => 0.43, { multiplier: 1, isTrueDamage: false });
  assert.ok(Math.abs(atkRes.effectiveCritRate - 0.42) < 1e-6, `haxEngine must NOT square critRateScalePct (expected 0.42, got ${atkRes.effectiveCritRate})`);
  assert.equal(atkRes.isCrit, false, 'Roll 0.43 must NOT crit when single-scaled critRate is 0.42 (would falsely crit if squared to 0.441!)');
});

test('14. Web Battle Log & Pre-Battle Loadout render Hồn Nguyên Genesis, Pháp Tướng & Cứu Cực Stage/Refine/Ultimate/Genesis', async () => {
  const { renderPreBattleLoadoutHtml } = await import('../../src/services/battleEngine/battleService.js');
  const { renderTeamBattleLogHtml, cacheTeamBattle } = await import('../../src/services/battleEngine/teamBattleService.js');
  const fuyumiWeapon = cat.EQUIPMENT_BY_ID.sig_weapon_cuu_vi_hong_ho;

  const mockBattle = {
    battleId: 'test_web_v25_rich',
    initialHp: { attacker: 900000, defender: 200000 },
    finalHp: { attacker: 900000, defender: 0 },
    combatants: {
      attacker: {
        id: cat.FUYUMI_USER_ID,
        name: 'Fuyumi',
        petName: '« Hồng - Nguyên Sơ Thánh Nữ »',
        petType: 'cuu_vi_hong_ho',
        petRarity: 'Tối Thượng Hồn Nguyên',
        element: 'Hỗn Độn',
        level: 100,
        star: 10,
        isEvolved: true,
        isHonNguyen: true,
        atk: 2400000,
        def: 2400000,
        spd: 2300000,
        maxHp: 900000,
        phapTuong: { element: 'Hỗn Độn', tier_key: 'hon_nguyen', branch_key: 'b1', is_thai_so: true, power_pct: 400 },
        equipment: {
          weapon: {
            ...fuyumiWeapon,
            enchant_grade: 'S',
            signature_stage: 3,
            signature_effective_stage: 3,
            signature_refine: 5,
            signature_off_owner: false,
          },
          gem: null,
          soul: null,
        },
        domainLoadout: {},
        hax: {},
      },
      defender: {
        id: '2',
        name: 'Dummy',
        petName: 'Hóa Thạch Nham Nham Thú',
        petType: 'hoa_thach_nham_nham',
        petRarity: 'Phàm Phẩm',
        element: 'Thổ',
        level: 10,
        star: 1,
        atk: 500,
        def: 500,
        spd: 100,
        maxHp: 200000,
        equipment: {},
        domainLoadout: {},
        hax: {},
      },
    },
    domainSummary: { attacker: null, defender: null },
    untruncatedLogLines: ['**Diễn Biến**'],
  };

  const preHtml = renderPreBattleLoadoutHtml(mockBattle);
  assert.ok(preHtml.includes('Thần Kỹ Sáng Thế (Hồn Nguyên)'), 'Web HTML must render Hồn Nguyên Genesis card');
  assert.ok(preHtml.includes('Hồng Mông Sáng Thế'), 'Web HTML must show Fuyumi Genesis skill name');
  assert.ok(preHtml.includes('Thái Sơ Pháp Tướng (Hợp Nhất 3/3)'), 'Web HTML must render Thái Sơ Pháp Tướng card');
  assert.ok(preHtml.includes('400%'), 'Web HTML must show Pháp Tướng power percentage');
  assert.ok(preHtml.includes('Hồng Mông Phá Đạo'), 'Web HTML must list active Pháp Tướng branch');
  assert.ok(preHtml.includes('Chưa thức tỉnh Pháp Tướng'), 'Web HTML must show placeholder for unawakened defender');
  assert.ok(preHtml.includes('Cứu Cực • Dạng 3 • R5'), 'Web HTML must show Cứu Cực stage + refine badge');
  assert.ok(preHtml.includes('Tuyệt Kỹ Trấn Bảo (Dạng 3)'), 'Web HTML must show Signature Ultimate on Dạng 3');
  assert.ok(preHtml.includes('Thần Kỹ Sáng Thế (Dạng 3)'), 'Web HTML must show Signature Genesis on Dạng 3');

  cacheTeamBattle('test_team_web_v25_rich', {
    battleId: 'test_team_web_v25_rich',
    turnCount: 1,
    winnerSide: 'A',
    teamA: [{
      id: cat.FUYUMI_USER_ID,
      name: 'Fuyumi',
      pet: { pet_type: 'cuu_vi_hong_ho', pet_name: '« Hồng - Nguyên Sơ Thánh Nữ »', rarity: 'Tối Thượng Hồn Nguyên', element: 'Hỗn Độn', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
      isHonNguyen: true,
      phapTuong: { element: 'Hỗn Độn', tier_key: 'hon_nguyen', branch_key: 'b1', is_thai_so: false, power_pct: 150 },
      equipment: { weapon: mockBattle.combatants.attacker.equipment.weapon },
      atk: 2400000,
      def: 2400000,
      spd: 2300000,
      maxHp: 900000,
      currentHp: 900000,
    }],
    teamB: [{
      id: '2',
      name: 'Dummy',
      pet: { pet_type: 'hoa_thach_nham_nham', pet_name: 'Hóa Thạch Nham Nham Thú', rarity: 'Phàm Phẩm', element: 'Thổ', level: 10, star: 1 },
      equipment: {},
      atk: 500,
      def: 500,
      spd: 100,
      maxHp: 200000,
      currentHp: 0,
    }],
    turnSnapshots: [{ turn: 1, isFinal: true, teamAHp: [900000], teamBHp: [0], events: [] }],
    untruncatedLogLines: [],
  });
  const teamHtmlRes = await renderTeamBattleLogHtml('test_team_web_v25_rich');
  assert.equal(teamHtmlRes.found, true);
  assert.ok(teamHtmlRes.html.includes('Thần Kỹ Sáng Thế (Hồn Nguyên)'));
  assert.ok(teamHtmlRes.html.includes('Pháp Tướng Thức Tỉnh • 150%'));
  assert.ok(teamHtmlRes.html.includes('Cứu Cực • Dạng 3 • R5'));
});
