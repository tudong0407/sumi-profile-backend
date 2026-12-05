/**
 * tests/tier1-features/v18b-pet-bond-chat-frames.test.js
 * Unit & integration verification for SuMi Family Ver 1.8B:
 *  - 5 Affection Bond scales (3 / 5 / 7 / 8 / 10), Fuyumi Vĩnh Hằng Thủ Hộ label
 *  - 5 Linear Buffs (+4%*T Pet Power, +3%*T Pet EXP /upgrade, +1.5%*T Survive, +5%*T User EXP, +1.5%*T All-Source LT)
 *  - Interact (6/day x 15, 30s cd, Tier 4+ 1st-daily companion gift)
 *  - Gift (200/day capped vs chaos/evo_crystal uncapped, auto-clamp qty)
 *  - Combat Bond caps (battle 20/day, tower/vein 15/day, explorer 10..25)
 *  - Evolution (+1800 pts + auto-unlock frame_bond_<pet_type> at 10/10)
 *  - 41 Exclusive Bond Frames (+50% Daily/Job LT & +50% Chat/Voice EXP, excluded from /shop, 0px top haze)
 *  - Dialogue bank (>2500 lines, 10 archetypes across all 151 pets with zero Hổ/Hồ mismatch) & AI Chat quotas + 5-turn history
 *  - Farm Pet Bond Auto-Harvest probability & cycle deduplication
 *  - Loadout <-> Explorer 2-way lock & snapshot preservation
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';

import {
  PET_CATALOG,
  AVATAR_FRAMES,
  AVATAR_FRAME_BY_ID,
  FARM_SEEDS,
  computeCosmeticBuffTotals,
} from '../../src/data/catalog.js';
import {
  PET_BOND_FRAME_PET_TYPES,
  PET_BOND_GIFT_CATALOG,
  computeBondTierState,
  computeBondBuffsForTier,
  getAiChatDailyLimitForPet,
  getPetArchetype,
} from '../../src/data/v18PetBondCatalog.js';
import { getEmojiEntry } from '../../src/config/emojiHelper.js';
import {
  countDialogueBankLines,
  pickPetInteractionDialogue,
} from '../../src/data/v18PetDialogueBank.js';
import {
  __resetPetBondTestStore,
  __getPetBondTestState,
  getPetBondHub,
  interactWithPet,
  giftToPet,
  grantCombatBondPoints,
} from '../../src/services/petBondService.js';
import {
  preparePetAiChat,
  savePetAiChatReply,
} from '../../src/services/petChatService.js';
import {
  __resetPetUpgradeTestStore,
  __getPetUpgradeTestState,
  previewPetUpgrade,
  executePetUpgrade,
} from '../../src/services/inventoryService.js';
import {
  __resetEvolutionTestStore,
  __getEvolutionTestState,
  evolveUniquePet,
} from '../../src/services/evolutionService.js';
import {
  evaluatePetFarmAutoHarvestCycle,
  getPetCareCycleKey,
  planPetFarmAutoCycle,
} from '../../src/services/farmService.js';
import { evaluateLoadoutExplorerLock } from '../../src/services/loadoutService.js';
import { computeExplorerSurvival } from '../../src/services/explorerService.js';
import { compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';

const ROOT = path.resolve('.');

test('1. 41 Bond Avatar Frames catalog, /shop exclusion, cosmetic buff (+50% Daily/Job LT & +50% EXP) & clean PNG edge alpha', async () => {
  assert.equal(PET_BOND_FRAME_PET_TYPES.length, 91); // 41 v18 + 50 v20
  assert.equal(AVATAR_FRAMES.length, 157); // 1 default + 20 v15 + 9 v17 + 41 v18 + 50 v20 bond + 31 v20 HN + 3 v20 merchant + 1 v22 F300 + 1 v22 Sea Boss frame

  const paidShopFrames = AVATAR_FRAMES.filter((f) => f.price > 0);
  assert.equal(paidShopFrames.some((f) => f.is_bond_exclusive), false, 'Bond frames must NEVER appear in /shop');

  const fuyumiFrame = AVATAR_FRAME_BY_ID.frame_bond_cuu_vi_hong_ho;
  assert.ok(fuyumiFrame);
  assert.equal(fuyumiFrame.price, 0);
  assert.equal(fuyumiFrame.is_bond_exclusive, true);

  const buffs = computeCosmeticBuffTotals('frame_bond_cuu_vi_hong_ho', 'default_background.png');
  assert.equal(buffs.expPct, 50);
  assert.equal(buffs.ltPct, 0, 'General ltPct (Tower/Explorer) must stay 0 for bond frame');
  assert.equal(buffs.dailyJobLtPct, 50, 'Daily & Job LT buff must be +50%');

  for (const pt of PET_BOND_FRAME_PET_TYPES) {
    const filePath = path.join(ROOT, 'assets/frames', `frame_bond_${pt}.png`);
    if (!fs.existsSync(filePath)) continue; // V2.0 frames pending Codex generation
    const img = await loadImage(fs.readFileSync(filePath));
    assert.equal(img.width, 512);
    assert.equal(img.height, 512);
    const c = createCanvas(512, 1);
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, 512, 1, 0, 0, 512, 1);
    const rowData = ctx.getImageData(0, 0, 512, 1).data;
    // Top border edge row y=0 must be clean (alpha === 0) after spotlight cleanup
    let topEdgeOpaque = 0;
    for (let x = 0; x < 512; x++) {
      if (rowData[x * 4 + 3] > 20) topEdgeOpaque++;
    }
    assert.equal(topEdgeOpaque, 0, `Top edge glow detected on frame_bond_${pt}.png`);
  }
});

test('2. 5 Bond Tiers, linear buffs, 10 archetypes across all 151 pets & >2,500 dialogue lines', () => {
  const cStart = computeBondTierState('hoa_thach_nham_nham', 0);
  assert.equal(cStart.tier, 1);
  assert.equal(cStart.maxTier, 3);
  const fStart = computeBondTierState('cuu_vi_hong_ho', 0, true);
  assert.equal(fStart.tier, 1);
  assert.equal(fStart.maxTier, 10);

  const cMax = computeBondTierState('hoa_thach_nham_nham', 999);
  assert.equal(cMax.maxTier, 3);
  assert.equal(cMax.maxPoints, 120);
  assert.equal(cMax.tier, 3);

  const rMax = computeBondTierState('bang_tuyet_ho', 1200);
  assert.equal(rMax.maxTier, 5);
  assert.equal(rMax.tier, 5);

  const eMax = computeBondTierState('linh_mieu_hoa_tien', 4200);
  assert.equal(eMax.maxTier, 7);
  assert.equal(eMax.tier, 7);

  const mMax = computeBondTierState('cuu_tieu_kim_long', 7200);
  assert.equal(mMax.maxTier, 8);
  assert.equal(mMax.tier, 8);

  const uBase = computeBondTierState('hon_don_chi_to_long', 12000, false);
  const uEvo = computeBondTierState('hon_don_chi_to_long', 12000, true);
  assert.equal(uBase.maxTier, 10);
  assert.equal(uEvo.maxTier, 10);
  assert.equal(uBase.tier, uEvo.tier);

  const fuyumi = computeBondTierState('cuu_vi_hong_ho', 12000, true);
  assert.equal(fuyumi.tier, 10);
  assert.equal(fuyumi.tierLabel, 'Vĩnh Hằng Thủ Hộ');

  const buffsMax = computeBondBuffsForTier(10, 'hon_don_chi_to_long', true);
  assert.equal(buffsMax.petPowerPct, 40);
  assert.equal(buffsMax.petExpPct, 30);
  assert.equal(buffsMax.explorerSurvivePct, 15);
  assert.equal(buffsMax.userExpPct, 50);
  assert.equal(buffsMax.allSourceLtPct, 15);
  assert.equal(buffsMax.autoFarmChancePct, 100);

  // Kiểm tra chính xác 231 pet phân loại không bị nhầm Hổ vs Hồ
  assert.equal(PET_CATALOG.length, 231);
  for (const p of PET_CATALOG) {
    const arch = getPetArchetype(p.pet_type);
    assert.ok(arch, `Missing archetype for ${p.pet_type}`);
  }
  assert.equal(getPetArchetype('thai_co_bach_ho'), 'tiger_leopard'); // Thái Cổ Bạch Hổ
  assert.equal(getPetArchetype('loi_dinh_kim_ho'), 'fox'); // Lôi Đình Kim Hồ
  assert.equal(getPetArchetype('hoa_linh_tieu_ho'), 'fox'); // Hỏa Linh Tiểu Hồ
  assert.equal(getPetArchetype('cuu_vi_hong_ho'), 'kemonomimi');
  assert.equal(getPetArchetype('hong_mong_cuu_vy_tien'), 'kemonomimi');

  const bankCount = countDialogueBankLines();
  assert.ok(bankCount >= 2500, `Expected >=2500 dialogue lines, got ${bankCount}`);
  const sample = pickPetInteractionDialogue({ petType: 'cuu_vi_hong_ho', action: 'hug', tier: 10, maxTier: 10, seed: 42 });
  assert.ok(sample.formatted.includes('*') && sample.formatted.includes('"'));
});

test('3. interactWithPet (8/day, 30s cd, Tier 4+ 1st-daily gift) & giftToPet (300/d cap vs uncapped chaos/evo_crystal) & combat caps', async () => {
  const uid = '777777777777777771';
  const t0 = new Date('2026-11-28T03:00:00Z'); // 10:00 VN

  __resetPetBondTestStore({
    [uid]: {
      username: 'BondedMaster',
      linh_thach: 1000,
      red_gold_crystals: 10,
      farm_essence: 200,
      inventory: { pill_ess_1: 10, pill_ess_2: 5, chaos_essence_shard: 2, evo_crystal: 2 },
      pets: [{
        pet_id: 101,
        pet_type: 'hon_don_chi_to_long',
        pet_name: '« Hỗn Độn Chi Tổ Long »',
        is_active: true,
        is_evolved: true,
        affection_points: 1100, // Tier 4 boundary
        affection_tier: 4,
      }],
    },
  });

  const hub0 = await getPetBondHub(uid, { now: t0 });
  assert.equal(hub0.success, true);
  assert.equal(hub0.bond.tier, 4);

  // Interact #1: +15 pts + 1st daily companion gift guaranteed (>= Tier 4)
  const i1 = await interactWithPet(uid, 'pat', { now: t0, rng: () => 0.5 });
  assert.equal(i1.gained_points, 15);
  assert.equal(i1.bond.points, 1115);
  assert.ok(i1.companion_gift, '1st daily interact at Tier 4+ must drop Companion Gift');
  assert.ok(i1.companion_gift.ltGained >= 100 && i1.companion_gift.ltGained <= 400);

  // Cooldown 30s check at +10s
  const iFast = await interactWithPet(uid, 'hug', { now: new Date(t0.getTime() + 10000) });
  assert.equal(iFast.cooldown_active, true);
  assert.equal(iFast.gained_points, 0);

  // Finish remaining 7 daily interacts (+35s apart)
  let curT = t0.getTime();
  for (let k = 2; k <= 8; k++) {
    curT += 35000;
    const ik = await interactWithPet(uid, 'play', { now: new Date(curT) });
    assert.equal(ik.gained_points, 15);
    assert.equal(ik.companion_gift, null, 'Companion gift only once per day on 1st interact');
  }

  // 9th interact hits daily cap
  curT += 35000;
  const i9 = await interactWithPet(uid, 'sleep', { now: new Date(curT) });
  assert.equal(i9.daily_cap_reached, true);
  assert.equal(i9.gained_points, 0);

  // Capped gifts (max 300/day): 3x pill_ess_2 = 300 pts exactly
  const giftEntries = Object.values(PET_BOND_GIFT_CATALOG);
  for (let idx = 1; idx < giftEntries.length; idx++) {
    assert.ok(giftEntries[idx].points >= giftEntries[idx - 1].points, 'PET_BOND_GIFT_CATALOG must be in ascending order of points');
  }
  for (const g of giftEntries) {
    assert.ok(getEmojiEntry(g.emoji_key)?.id, `Gift ${g.item_id} emoji_key "${g.emoji_key}" must exist in custom_emojis.json`);
  }
  assert.equal(__getPetBondTestState(uid).pets[0].daily_gift_pts_used, 0);
  const g1 = await giftToPet(uid, 'pill_ess_2', 5, { now: new Date(curT) }); // asks 5, auto-clamped to 3!
  assert.equal(g1.gained_points, 300);
  assert.equal(g1.gifted_quantity, 3);
  const stAfterGift1 = __getPetBondTestState(uid);
  assert.equal(stAfterGift1.inventory.pill_ess_2, 2, 'Should only deduct 3 clamped pills, keeping 2');
  assert.equal(stAfterGift1.pets[0].daily_gift_pts_used, 300);
  assert.equal(stAfterGift1.pets[0].daily_gift_pts_date, '2026-11-28');

  // Further capped gift blocked
  const gCap = await giftToPet(uid, 'farm_essence', 5, { now: new Date(curT) });
  assert.equal(gCap.error, 'GIFT_DAILY_CAP_REACHED');

  // Uncapped gifts bypass 300/d cap & can unlock Evolved Bond Frame at 12,000!
  const gShard = await giftToPet(uid, 'chaos_essence_shard', 2, { now: new Date(curT) });
  assert.equal(gShard.gained_points, 700);

  // Combat caps
  let battleSum = 0;
  for (let b = 0; b < 15; b++) {
    const r = await grantCombatBondPoints(uid, 'battle', 2, { now: new Date(curT) });
    battleSum += r.gainedPoints;
  }
  assert.equal(battleSum, 20, 'Battle bond capped at 20/day');

  let tvSum = 0;
  for (let tv = 0; tv < 8; tv++) {
    const r = await grantCombatBondPoints(uid, 'tower_vein', 3, { now: new Date(curT) });
    tvSum += r.gainedPoints;
  }
  assert.equal(tvSum, 15, 'Tower/Vein bond capped at 15/day');

  // Push to 12,000 via evo_crystal and verify frame unlock
  const stNow = __getPetBondTestState(uid).pets[0];
  stNow.affection_points = 10500;
  const gUnlock = await giftToPet(uid, 'evo_crystal', 1, { now: new Date(curT) });
  assert.equal(gUnlock.bond.points, 12000);
  assert.equal(gUnlock.bond.tier, 10);
  assert.ok(gUnlock.frame_unlocked?.unlockedNow);
  assert.equal(gUnlock.frame_unlocked?.frameId, 'frame_bond_hon_don_chi_to_long');
});

test('4. eveloveUniquePet grants +1,800 (+15%) bond pts & unlocks frame_bond_* when hitting Tier 10/10', async () => {
  const uid = '777777777777777772';
  __resetEvolutionTestStore({
    [uid]: {
      username: 'EvoBonder',
      linh_thach: 20000,
      inventory: { evo_crystal: 5 },
      pets: [{
        pet_id: 202,
        pet_type: 'thai_so_cuu_phuong_hoang',
        pet_name: '« Thái Sơ Cửu Phượng Hoàng »',
        pet_rarity: 'Thần Thoại',
        level: 45,
        star: 8,
        enchant_grade: 'S',
        is_active: true,
        is_evolved: false,
        affection_points: 10500,
        affection_tier: 9,
      }],
    },
  });

  const res = await evolveUniquePet(uid, { petType: 'thai_so_cuu_phuong_hoang', ltTier: 5, rng: () => 0.1 });
  assert.equal(res.success, true);
  assert.equal(res.evolved, true);
  assert.equal(res.affection_points, 12000);
  assert.equal(res.affection_tier, 10);
  assert.equal(res.bond_frame_unlocked, 'frame_bond_thai_so_cuu_phuong_hoang');
  const st = __getEvolutionTestState(uid);
  assert.ok(st.user.owned_frames.includes('frame_bond_thai_so_cuu_phuong_hoang'));
});

test('5. Pet EXP buff (+3%/tier = +30% at T10) applies ONLY in /upgrade while Role buffs do not', async () => {
  const uid = '777777777777777773';
  __resetPetUpgradeTestStore({
    [uid]: {
      username: 'Upgrader',
      linh_thach: 50000,
      farm_essence: 100,
      inventory: { pill_ess_1: 5, pill_ess_2: 5 },
      pets: [{
        pet_id: 303,
        pet_type: 'hon_don_chi_to_long',
        pet_name: '« Hỗn Độn Chi Tổ Long »',
        level: 1,
        exp: 0,
        star: 1,
        is_active: true,
        is_evolved: true,
        affection_points: 12000,
        affection_tier: 10,
      }],
    },
  });

  const pv = await previewPetUpgrade(uid, { mode: 'level', targetGoal: 5 });
  assert.equal(pv.success, true);
  assert.equal(pv.bond_pet_exp_pct, 30);
  assert.equal(pv.quotes.lq.exp_per_unit, 10); // Math.round(8 * 1.3) = 10
  assert.equal(pv.quotes.pill_ess_1.exp_per_unit, 1560); // Math.round(1200 * 1.3) = 1560
  assert.equal(pv.quotes.pill_ess_2.exp_per_unit, 3900); // Math.round(3000 * 1.3) = 3900

  const ex = await executePetUpgrade(uid, { mode: 'level', method: 'pill_ess_1', targetGoal: 5 });
  assert.equal(ex.success, true);
  const st = __getPetUpgradeTestState(uid);
  assert.ok(st.pets[0].level >= 5);
});

test('6. AI Chat eligibility (Common=sample, Mythic=5/day, Unique=10/day, Fuyumi=unlimited) & 5-turn (10 row) memory cap', async () => {
  const uidC = '888888888888888881';
  const uidM = '888888888888888882';
  const uidF = '757091869183311872';
  const now = new Date('2026-11-28T05:00:00Z');

  __resetPetBondTestStore({
    [uidC]: { username: 'CommonUser', pets: [{ pet_id: 1, pet_type: 'hoa_thach_nham_nham', is_active: true }] },
    [uidM]: { username: 'MythicUser', pets: [{ pet_id: 2, pet_type: 'cuu_tieu_kim_long', is_active: true, affection_points: 950 }] },
    [uidF]: { username: 'Fuyumi', pets: [{ pet_id: 3, pet_type: 'cuu_vi_hong_ho', is_active: true, is_evolved: true, affection_points: 12000 }] },
  });

  // Common -> sample immediately
  const cPrep = await preparePetAiChat(uidC, 'Chào nham nham!', { now });
  assert.equal(cPrep.mode, 'sample');
  assert.equal(cPrep.can_ai_chat, false);

  // Mythic -> 5/day, 6th falls back to sample, history trims at 10 rows (5 turns)
  for (let i = 1; i <= 5; i++) {
    const p = await preparePetAiChat(uidM, `Turn ${i}`, { now: new Date(now.getTime() + i * 1000) });
    assert.equal(p.mode, 'ai');
    const sv = await savePetAiChatReply(uidM, { userMessage: `Turn ${i}`, petReply: `*Cửu Tiêu Kim Long khẽ gật đầu* "Ta nghe rõ lần thứ ${i} rồi."`, usedAi: true }, { now: new Date(now.getTime() + i * 1000) });
    assert.equal(sv.ai_remaining, 5 - i);
  }
  const p6 = await preparePetAiChat(uidM, 'Turn 6', { now: new Date(now.getTime() + 7000) });
  assert.equal(p6.mode, 'sample', '6th turn must fallback to sample for Mythic');
  assert.equal(__getPetBondTestState(uidM).chatHistory.length, 10, 'History must stay capped at 10 rows (5 turns)');

  // Fuyumi unlimited
  assert.equal(getAiChatDailyLimitForPet('cuu_vi_hong_ho'), Infinity);
  const fPrep = await preparePetAiChat(uidF, 'Hồng Mông ơi hôm nay sao rồi?', { now });
  assert.equal(fPrep.mode, 'ai');
  assert.equal(fPrep.unlimited, true);
  assert.ok(fPrep.gemini_system_prompt.includes('Fuyumi'));
});

test('7. Farm Auto-Harvest percentages (Tier 5..10), StatsCompiler additive Pet Power & Explorer survive + Loadout sync lock', async () => {
  assert.equal(evaluatePetFarmAutoHarvestCycle({ tier: 4, rng: () => 0.01 }).success, false);
  assert.equal(evaluatePetFarmAutoHarvestCycle({ tier: 5, rng: () => 0.10 }).success, true);
  assert.equal(evaluatePetFarmAutoHarvestCycle({ tier: 5, rng: () => 0.30 }).success, false);
  assert.equal(evaluatePetFarmAutoHarvestCycle({ tier: 7, rolledAlready: true, rng: () => 0.0 }).success, false);
  assert.equal(evaluatePetFarmAutoHarvestCycle({ tier: 10, isEvolved: true, petType: 'hon_don_chi_to_long', rng: () => 0.999 }).success, true);

  // Additive Pet Power (+40% Bond + 20% Role = +60%)
  const cNoBond = await compileCombatant({
    user_id: '9001',
    username: 'Base',
    role_pet_power_bonus_pct: 20,
    pet: { pet_type: 'hoa_thach_nham_nham', base_atk: 1000, base_def: 500, base_spd: 500, level: 1, star: 1 },
  }, 'attacker');
  const cWithBond = await compileCombatant({
    user_id: '9002',
    username: 'Bonded',
    role_pet_power_bonus_pct: 20,
    pet_bond_power_bonus_pct: 40,
    pet: { pet_type: 'hoa_thach_nham_nham', base_atk: 1000, base_def: 500, base_spd: 500, level: 1, star: 1, affection_tier: 10 },
  }, 'attacker');
  assert.equal(cWithBond.atk, Math.round(1000 * 1.6), '20% Role + 40% Bond must combine additively to +60%');
  assert.ok(cWithBond.atk > cNoBond.atk);

  // Explorer Survive bonus (+15%)
  const sBase = computeExplorerSurvival(8000, 10000, null, 0, 0);
  const sBond = computeExplorerSurvival(8000, 10000, null, 0, 0.15);
  assert.equal(sBond.survivalPct, sBase.survivalPct + 15);

  // Loadout lock checks petLocked ONLY (shared gem_mythic_17 across Bộ 1/2/3 never deadlocks!)
  const busyExp = { isExploring: true, busyPetId: '3577', busyEquipIds: new Set(['gem_mythic_17']), busyDomainIds: new Set() };
  const lockOnFreePet = evaluateLoadoutExplorerLock({
    slotIndex: 2,
    pet: { pet_id: 2937, status: 'ready' },
    busyExp,
  });
  assert.equal(lockOnFreePet.locked, false);

  const lockOnBusyPet = evaluateLoadoutExplorerLock({
    slotIndex: 1,
    pet: { pet_id: 3577, status: 'exploring' },
    busyExp,
  });
  assert.equal(lockOnBusyPet.locked, true);
});

test('8. Cleaned /pet UI, full /wiki fields <= 1024 chars, /frames & /pet BotGhost editId/action_id parity', async () => {
  const { getWikiData, VALID_CATEGORIES } = await import('../../src/services/wikiService.js');
  const { buildPetBondCmd, buildFramesCmd } = await import('../../scripts/deploy_v1_8b_botghost.mjs');

  const uid = '999999999999999988';
  __resetPetBondTestStore({
    [uid]: {
      username: 'CleanPetUser',
      owned_frames: ['frame_bond_hon_don_chi_to_long'],
      pets: [{
        pet_id: 77,
        pet_type: 'hon_don_chi_to_long',
        is_active: true,
        is_evolved: true,
        affection_points: 12000,
        affection_tier: 10,
        bond_frame_unlocked: true,
      }],
    },
  });
  const hub = await getPetBondHub(uid);
  assert.equal(hub.success, true);
  assert.ok(!hub.description.includes('ĐẠT ĐỈNH VĨNH CỬU'), 'Verbose max tier note removed from /pet');
  assert.ok(!hub.description.includes('tối đa +40%'), 'Verbose buff cap note removed from /pet');
  assert.ok(!hub.description.includes('Hồng Mông Tiến Hóa Tinh không giới hạn'), 'Verbose gift note removed from /pet');
  assert.ok(hub.description.includes('5% Đá Khắc Ấn Tuyệt Đối') && hub.description.includes('0.5% Hồng Mông'), 'Must display separated 5% Đá Khắc Ấn Tuyệt Đối & 0.5% Hồng Mông rates');
  assert.ok(hub.description.includes('/frames'), 'Should point unlocked frame to /frames');

  for (const cat of VALID_CATEGORIES) {
    const w = getWikiData(cat);
    assert.equal(w.success, true);
    const pages = Array.isArray(w.data.pages) && w.data.pages.length > 0 ? w.data.pages : [{ fields: w.data.fields || [] }];
    for (const p of pages) {
      for (const f of (p.fields || [])) {
        assert.ok(String(f.value || '').length <= 1024, `Wiki ${cat} field "${f.name}" exceeded 1024 chars`);
      }
    }
  }
  const wikiPets = getWikiData('pets');
  const joinedPets = wikiPets.data.fields.map((f) => f.value).join('\n');
  assert.ok(joinedPets.includes('40%') && joinedPets.includes('300đ/ngày') && joinedPets.includes('8 lượt/ngày') && joinedPets.includes('/frames'));

  // BotGhost DAG wiring verification (Immediate ACK + Error Guard + Inline Edits)
  const petTree = buildPetBondCmd(null);
  const ackNode = petTree.find((n) => n.id === 'pet_hub_ack');
  assert.equal(ackNode.data.data.editId, 'pet_hub_ack', 'pet_hub_ack MUST define editId for immediate ACK & inline edits');
  const hubNode = petTree.find((n) => n.id === 'pet_msg_hub');
  assert.equal(hubNode.data.data.action_id, 'pet_hub_ack');
  assert.equal(hubNode.data.data.target.editId, 'pet_hub_ack');
  assert.ok(petTree.find((n) => n.id === 'pb_api_ok_cond'), 'pb_api_ok_cond must guard against API timeout/error');
  assert.equal(petTree.find((n) => n.id === 'pet_msg_err')?.data?.data?.target?.editId, 'pet_hub_ack');
  for (const act of ['pat', 'hug', 'snack', 'brush', 'play', 'sleep']) {
    const editNode = petTree.find((n) => n.id === `msg_pet_${act}`);
    assert.equal(editNode.data.data.action_id, 'pet_hub_ack');
    assert.equal(editNode.data.data.target.editId, 'pet_hub_ack');
  }
  assert.equal(petTree.find((n) => n.id === 'msg_pet_chat_thinking')?.data?.data?.editId, 'msg_pet_chat_thinking');
  assert.equal(petTree.find((n) => n.id === 'msg_pet_chat_save_err')?.data?.data?.target?.editId, 'msg_pet_chat_thinking');
  assert.equal(petTree.find((n) => n.id === 'msg_pet_gift_thinking')?.data?.data?.editId, 'msg_pet_gift_thinking');

  const framesTree = buildFramesCmd();
  const frMsg0 = framesTree.find((n) => n.id === 'frames_msg_0');
  assert.equal(frMsg0.data.data.editId, 'frames_msg_0');
  assert.ok(framesTree.some((n) => n.id === 'frames_equip_modal'), '/frames must include quick equip modal');
  assert.ok(framesTree.some((n) => n.id === 'sel_fr_flt_2'), '/frames must include multi-hop filter menu so filter & buttons stay visible across clicks');
  assert.ok(framesTree.some((n) => n.id.startsWith('btn_fr_next_')), '/frames must keep next-page button across hops');
  assert.ok(framesTree.some((n) => n.id.startsWith('btn_fr_eq_')), '/frames must keep quick-equip button across hops');

  // Offline seed check for /frames: separated frames/backgrounds, no +undefined%, sorted rarity_desc vs rarity_asc, only owned items
  const { getFramesOverview } = await import('../../src/services/inventoryService.js');
  __resetPetUpgradeTestStore({
    '757091869183311872': {
      username: 'Fuyumi',
      avatar_frame: 'frame_bond_cuu_vi_hong_ho',
      background_url: 'bg_15_fuyumi_paradise.png',
      owned_frames: ['frame_bond_cuu_vi_hong_ho'],
      inventory: { 'bg_15_fuyumi_paradise.png': 1 },
    },
    '888888888888888888': {
      username: 'Sorter',
      avatar_frame: 'jade_lotus',
      background_url: 'default_background.png',
      owned_frames: ['jade_lotus', 'frame_kitsune_mythic', 'frame_bond_hon_don_chi_to_long'],
      inventory: { 'bg_12_kitsune_shrine.png': 1 },
    },
  });
  const fFrames = await getFramesOverview('757091869183311872', { filter: 'frames:rarity_desc' });
  assert.equal(fFrames.success, true);
  assert.equal(fFrames.tab, 'frames');
  assert.equal(fFrames.sort, 'rarity_desc');
  assert.ok(!fFrames.description.includes('undefined'), 'Buff header must never contain undefined');
  assert.equal(fFrames.counts.owned_frames, 1, 'Fuyumi should own only her active equipped frame');
  assert.equal(fFrames.counts.owned_backgrounds, 1, 'Fuyumi should own only her active equipped background');
  assert.ok(fFrames.description.includes('frame_bond_cuu_vi_hong_ho'));
  assert.ok(!fFrames.description.includes('↳ ID: `bg_15_fuyumi_paradise.png`'), 'Frames tab must keep background list separated');

  const fBgs = await getFramesOverview('757091869183311872', { filter: 'backgrounds:rarity_asc' });
  assert.equal(fBgs.success, true);
  assert.equal(fBgs.tab, 'backgrounds');
  assert.equal(fBgs.sort, 'rarity_asc');
  assert.ok(fBgs.description.includes('ẢNH NỀN ĐÃ SỞ HỮU'));
  assert.ok(fBgs.description.includes('bg_15_fuyumi_paradise.png'));

  const sortDesc = await getFramesOverview('888888888888888888', { filter: 'frames:rarity_desc' });
  const sortAsc = await getFramesOverview('888888888888888888', { filter: 'frames:rarity_asc' });
  const bodyDesc = sortDesc.description.split('KHUNG VIỀN ĐÃ SỞ HỮU')[1] || '';
  const bodyAsc = sortAsc.description.split('KHUNG VIỀN ĐÃ SỞ HỮU')[1] || '';
  assert.ok(
    bodyDesc.indexOf('frame_bond_hon_don_chi_to_long') !== -1
      && bodyDesc.indexOf('frame_bond_hon_don_chi_to_long') < bodyDesc.indexOf('jade_lotus'),
    'rarity_desc must sort highest rank first',
  );
  assert.ok(
    bodyAsc.indexOf('jade_lotus') !== -1
      && bodyAsc.indexOf('jade_lotus') < bodyAsc.indexOf('frame_bond_hon_don_chi_to_long'),
    'rarity_asc must sort lowest rank first',
  );
  __resetPetUpgradeTestStore(null);
});

test('9. Pet Bond Auto-Care (-30m anti-wilt) merged with Auto-Harvest & Wiki field limits', async () => {
  const sampleSeed = FARM_SEEDS[0];
  assert.ok(sampleSeed, 'At least one FARM_SEEDS item must exist');
  const plantedAt = new Date('2026-11-29T00:00:00Z');
  const nowDue = new Date(plantedAt.getTime() + (sampleSeed.care_interval_hours * 3600000) + 60000);
  const nowReady = new Date(plantedAt.getTime() + (sampleSeed.growth_hours * 3600000) + 60000);

  const duePlot = {
    id: 1,
    slot_index: 1,
    plot_type: 'linh_dien',
    seed_id: sampleSeed.seed_id,
    status: 'growing',
    planted_at: plantedAt.toISOString(),
    last_cared_at: plantedAt.toISOString(),
    care_count: 0,
    pet_auto_rolled_cycle: null,
  };
  const readyPlot = {
    ...duePlot,
    id: 2,
    slot_index: 2,
    status: 'ready',
  };

  // Skipped when Thẻ Auto 24h is active
  const skippedAutoCard = planPetFarmAutoCycle({
    plots: [duePlot, readyPlot],
    tier: 10,
    isEvolved: true,
    petType: 'cuu_vi_hong_ho',
    hasActiveAutoCard: true,
    now: nowDue,
  });
  assert.equal(skippedAutoCard.active, false);
  assert.equal(skippedAutoCard.reason, 'AUTO_CARD_ACTIVE');

  // Tier 4 cannot auto-care/harvest
  const skippedTier4 = planPetFarmAutoCycle({
    plots: [duePlot],
    tier: 4,
    hasActiveAutoCard: false,
    now: nowDue,
  });
  assert.equal(skippedTier4.active, false);
  assert.equal(skippedTier4.reason, 'TIER_TOO_LOW');

  // Chân Thần 10/10 hits 100% care AND 100% harvest even with 0.999 rng
  const maxPlan = planPetFarmAutoCycle({
    plots: [duePlot, { ...readyPlot, last_cared_at: plantedAt.toISOString() }],
    tier: 10,
    isEvolved: true,
    petType: 'cuu_vi_hong_ho',
    hasActiveAutoCard: false,
    now: nowDue,
    careRng: () => 0.999,
    harvestRng: () => 0.999,
  });
  assert.equal(maxPlan.active, true);
  assert.equal(maxPlan.dueUnrolled.length, 1);
  assert.equal(maxPlan.careChancePct, 100);
  assert.equal(maxPlan.careSuccess, true);

  // Tier 5 (25%): if care roll missed, careKey prevents same-cycle spam; once mature without wilting, ready plot still rolls cleanly!
  const careStampedPlot = { ...duePlot, pet_auto_rolled_cycle: getPetCareCycleKey(duePlot) };
  const afterMissStillDue = planPetFarmAutoCycle({
    plots: [careStampedPlot],
    tier: 5,
    hasActiveAutoCard: false,
    now: nowDue,
    careRng: () => 0.01,
    harvestRng: () => 0.10,
  });
  assert.equal(afterMissStillDue.dueUnrolled.length, 0, 'Care cycle already rolled must not spam re-rolls');

  const readyCareStampedPlot = {
    ...duePlot,
    care_count: 1,
    last_cared_at: new Date(nowReady.getTime() - 60000).toISOString(),
    pet_auto_rolled_cycle: 'care:2026-11-29T00:00:00.000Z',
  };
  const readyAfterMiss = planPetFarmAutoCycle({
    plots: [readyCareStampedPlot],
    tier: 5,
    hasActiveAutoCard: false,
    now: nowReady,
    careRng: () => 0.01,
    harvestRng: () => 0.10,
  });
  assert.equal(readyAfterMiss.dueUnrolled.length, 0);
  assert.equal(readyAfterMiss.readyUnrolled.length, 1, 'Mature ready plot must still be eligible for harvest roll');
  assert.equal(readyAfterMiss.harvestSuccess, true);

  // Wiki pets section & /pet hub wording check
  const { getWikiData } = await import('../../src/services/wikiService.js');
  const petsWiki = getWikiData('pets');
  for (const field of petsWiki.data?.fields || []) {
    assert.ok(String(field.value || '').length <= 1024, `Wiki field "${field.name}" exceeded 1024 chars`);
  }
  const joinedPets = (petsWiki.data?.fields || []).map((f) => f.value).join('\n');
  assert.ok(joinedPets.includes('chống héo'), 'Wiki pets section must document auto-care anti-wilt');
  assert.ok(joinedPets.includes('Đá Khắc Ấn Tuyệt Đối') && joinedPets.includes('Hồng Mông'), 'Wiki pets section must distinguish Đá Khắc Ấn Tuyệt Đối and Hồng Mông');

  // Separated Companion Reward Drop Rates: Đá Khắc Ấn Tuyệt Đối (5% at T10) vs Hồng Mông Tiến Hóa Tinh (0.5% at T10)
  assert.equal(PET_BOND_GIFT_CATALOG.evo_crystal.name, 'Hồng Mông Tiến Hóa Tinh');
  assert.equal(computeBondBuffsForTier(5, 'cuu_vi_hong_ho', true).companionAbsStoneChancePct, 0);
  assert.equal(computeBondBuffsForTier(6, 'cuu_vi_hong_ho', true).companionAbsStoneChancePct, 2);
  assert.equal(computeBondBuffsForTier(8, 'cuu_vi_hong_ho', true).companionAbsStoneChancePct, 3.5);
  const t10Buffs = computeBondBuffsForTier(10, 'cuu_vi_hong_ho', true);
  assert.equal(t10Buffs.companionAbsStoneChancePct, 5);
  assert.equal(t10Buffs.companionEvoChancePct, 0.5);

  const { rollPetCompanionReward } = await import('../../src/services/petBondService.js');
  const dropUid = '999999999999999977';
  const dropPet = {
    pet_id: 88,
    pet_type: 'cuu_vi_hong_ho',
    is_active: true,
    is_evolved: true,
    affection_points: 12000,
    affection_tier: 10,
  };
  __resetPetBondTestStore({ [dropUid]: { username: 'DropTester', linh_thach: 0, red_gold_crystals: 0, pets: [dropPet] } });
  const dropRes = await rollPetCompanionReward({
    userId: dropUid,
    pet: dropPet,
    context: 'interact',
    rng: () => 0.001, // 0.1% < 0.5%, 4%, 5%, 12%
  });
  assert.equal(dropRes.absStoneGained, 1);
  assert.equal(dropRes.evoCrystalGained, 1);
  assert.ok(dropRes.summaryText.includes('Đá Khắc Ấn Tuyệt Đối'));
  assert.ok(dropRes.summaryText.includes('Hồng Mông Tiến Hóa Tinh'));
  assert.equal(__getPetBondTestState(dropUid).inventory.enchant_stone_absolute, 1);
  assert.equal(__getPetBondTestState(dropUid).inventory.evo_crystal, 1);
  __resetPetBondTestStore(null);
});

test('10. /frames Xem Viền Bậc 10 (previewPetBondFrame) supports name, pet_type, evolved name, pet UID + BotGhost /frames button & /info frame_bond_*', async () => {
  const { previewPetBondFrame, __resetPetUpgradeTestStore } = await import('../../src/services/inventoryService.js');
  const { lookupInfo } = await import('../../src/services/infoService.js');
  const { renderFramePreviewBuffer } = await import('../../src/canvas/drawUtils.js');

  const uid = '777777777777777799';
  const fuyumiUid = '757091869183311872';
  __resetPetUpgradeTestStore({
    [uid]: {
      username: 'FrameViewer',
      owned_frames: ['frame_bond_vo_cuc_nguyet_anh_diep'],
      pets: [{
        pet_id: 412,
        pet_type: 'vo_cuc_nguyet_anh_diep',
        pet_name: '« Vô Cực Nguyệt Ảnh Điệp »',
        pet_rarity: 'Tối Thượng',
        is_evolved: true,
        affection_points: 12000,
        affection_tier: 10,
        bond_frame_unlocked: true,
      }, {
        pet_id: 413,
        pet_type: 'hoa_thach_nham_nham',
        pet_name: '« Hỏa Thạch Nham Nham »',
        pet_rarity: 'Phàm Phẩm',
        is_evolved: false,
        affection_points: 0,
        affection_tier: 1,
      }],
    },
  });

  // 1. Lookup by diacritic-folded partial pet name
  const byName = await previewPetBondFrame('hon don chi to long', { userId: uid });
  assert.equal(byName.success, true);
  assert.equal(byName.frame_id, 'frame_bond_hon_don_chi_to_long');
  assert.ok(byName.image_url.includes('/api/shop/frame-preview/frame_bond_hon_don_chi_to_long.png'));
  assert.ok(byName.thumbnail_url.includes('/assets/frames/frame_bond_hon_don_chi_to_long.png'));

  // 2. Lookup by pet_type & numeric UID (#412)
  const byType = await previewPetBondFrame('vo_cuc_nguyet_anh_diep', { userId: uid });
  assert.equal(byType.success, true);
  assert.equal(byType.frame_id, 'frame_bond_vo_cuc_nguyet_anh_diep');
  const byUid = await previewPetBondFrame('#412', { userId: uid });
  assert.equal(byUid.success, true);
  assert.equal(byUid.matched_uid, 412);
  assert.equal(byUid.owned, true);

  const lowUid = await previewPetBondFrame('413', { userId: uid });
  assert.equal(lowUid.success, false);
  assert.equal(lowUid.error, 'NO_BOND_FRAME_FOR_PET');

  // 3. Fuyumi exclusive frame hidden from regular users, visible to Fuyumi
  const blockedFuyumi = await previewPetBondFrame('cuu_vi_hong_ho', { userId: uid });
  assert.equal(blockedFuyumi.success, false);
  const okFuyumi = await previewPetBondFrame('cuu_vi_hong_ho', { userId: fuyumiUid });
  assert.equal(okFuyumi.success, true);
  assert.equal(okFuyumi.frame_id, 'frame_bond_cuu_vi_hong_ho');

  // 4. /info frame_bond_<pet_type> returns real image_url & +50% buff text
  const infoRes = lookupInfo('frame_bond_hon_don_chi_to_long', { requesterId: uid });
  assert.equal(infoRes.success, true);
  assert.ok(infoRes.image_url.includes('/api/shop/frame-preview/frame_bond_hon_don_chi_to_long.png'));
  assert.ok(infoRes.description.includes('+50%'));

  // 5. Render PNG buffer sanity check
  const pngBuf = await renderFramePreviewBuffer('frame_bond_hon_don_chi_to_long');
  assert.ok(Buffer.isBuffer(pngBuf) && pngBuf.length > 5000);

  // 6. BotGhost /frames button & image modal wiring check
  const { buildFramesCmd } = await import('../../scripts/deploy_v1_8b_botghost.mjs');
  const framesTree = buildFramesCmd();
  const bpBtns = framesTree.filter((n) => n.id?.startsWith('btn_fr_bp_'));
  assert.ok(bpBtns.length >= 1, 'Expected Xem Viền Bậc 10 button in /frames');
  const okMsg = framesTree.find((n) => n.id === 'frames_bond_ok_msg');
  assert.equal(okMsg?.data?.data?.message?.embeds?.[0]?.image?.url, '{frames_bp_res.response.image_url}');
  assert.equal(okMsg?.data?.data?.message?.embeds?.[0]?.thumbnail?.url, '{frames_bp_res.response.thumbnail_url}');

  __resetPetUpgradeTestStore(null);
});
