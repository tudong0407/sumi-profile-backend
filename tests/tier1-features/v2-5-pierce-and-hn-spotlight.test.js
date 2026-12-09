import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';

import {
  ALL_V20_HON_NGUYEN_BY_PET,
  V26_HON_NGUYEN_EVOLUTIONS,
  DOMAIN_BY_ID,
  EQUIPMENT_BY_ID,
  PET_BY_TYPE,
  getHonNguyenPortraitUrl,
} from '../../src/data/catalog.js';
import { petEmoji, petEmojiKey } from '../../src/config/emojiHelper.js';
import {
  DEF_PIERCE_TIER_CAPS,
  SHIELD_PIERCE_TIER_CAPS,
  combinePierceSources,
  computeEffectiveDefPiercePct,
  computeEffectiveShieldPiercePct,
  getTrueDamageResistPct,
  triggerAttackPhase,
} from '../../src/services/battleEngine/haxEngine.js';
import { createInitialCombatState, compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import { getElementalAdvantage } from '../../src/services/battleEngine/elementalMatrix.js';
import { simulateBattle } from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle, cacheTeamBattle, renderTeamBattleLogHtml } from '../../src/services/battleEngine/teamBattleService.js';
import {
  __resetPetBondTestStore,
  getPetBondHub,
} from '../../src/services/petBondService.js';
import {
  __resetQuanliTestStore,
  __seedQuanliTestUser,
  getQuanliHub,
  getPetShoppingLogs,
} from '../../src/services/quanliService.js';
import {
  __resetEvolutionTestStore,
  getEvolutionHub,
  evolveHonNguyen,
} from '../../src/services/evolutionService.js';
import { buildTowerAdvisor } from '../../src/services/wikiMeService.js';
import {
  drawHonNguyenPortraitCrest,
  resolveHonNguyenPortraitAsset,
} from '../../src/canvas/drawUtils.js';
import { renderProfileCard } from '../../src/canvas/profileRenderer.js';
import { renderBattleCard } from '../../src/canvas/battleRenderer.js';
import { renderTeamBattleCard } from '../../src/canvas/teamBattleRenderer.js';
import { renderTeamTowerLineupCard } from '../../src/canvas/teamTowerLineupRenderer.js';
import { renderWikiPetCard } from '../../src/canvas/wikiRenderer.js';

function makeUnit(overrides = {}) {
  const base = {
    id: overrides.id || 'u_test',
    name: overrides.name || 'TuSi',
    petType: overrides.petType || 'hoa_thach_nham_nham',
    petName: overrides.petName || 'Linh Thu',
    petRarity: overrides.petRarity || 'Thần Thoại',
    petRarityKey: overrides.petRarityKey || 'mythic',
    element: overrides.element || 'Kim',
    level: overrides.level ?? 100,
    star: overrides.star ?? 10,
    atk: overrides.atk ?? 10000,
    def: overrides.def ?? 10000,
    spd: overrides.spd ?? 1000,
    maxHp: overrides.maxHp ?? 80000,
    currentHp: overrides.currentHp ?? 80000,
    shield: overrides.shield ?? 0,
    critRate: overrides.critRate ?? 0,
    isEvolved: Boolean(overrides.isEvolved),
    isHonNguyen: Boolean(overrides.isHonNguyen),
    equipment: overrides.equipment || { weapon: null, gem: null, soul: null },
    domainRuntime: overrides.domainRuntime || null,
    setBonus: overrides.setBonus || { active: false, statBonusPct: 0, defPiercePct: 0, bonusStartingLinhMach: 0 },
    state: { ...createInitialCombatState(), ...(overrides.state || {}) },
    ...overrides,
  };
  return base;
}

function isValidImageBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 256) return false;
  const isWebp = buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  return isWebp || isPng;
}

// ============================================================================
// PART A — COMBAT PIERCE REBALANCE & TRUE DMG RESIST CLAMP
// ============================================================================

test('A1. DEF Pierce inverse-product math (0.40 + 0.40 => 0.64), tier caps (0.45/0.52/0.58), combined cap <= 0.72, Hỗn Độn 0.60 floor & Law 2 override', () => {
  // Pure inverse-product helper
  assert.ok(Math.abs(combinePierceSources([0.40, 0.40], 0.72) - 0.64) < 1e-9);
  assert.ok(Math.abs(combinePierceSources([0.52, 0.52], 0.72) - 0.72) < 1e-9);
  assert.equal(combinePierceSources([], 0.72), 0);

  const target = makeUnit({ id: 'def_t', def: 10000, shield: 20000 });
  const neutralElem = { multiplier: 1.0, isTrueDamage: false, defPiercePct: 0 };

  // Standard Mythic weapon (weapon_mythic_11 has raw defPiercePct: 0.55) => capped at 0.45
  const stdMythic = makeUnit({
    id: 'a_std',
    equipment: { weapon: { ...EQUIPMENT_BY_ID.weapon_mythic_11, is_evolved: false }, gem: null, soul: null },
  });
  const stdRes = triggerAttackPhase(stdMythic, target, 10000, () => 0.99, neutralElem, { fastMode: true });
  assert.ok(Math.abs(stdRes.defPiercePct - DEF_PIERCE_TIER_CAPS.standard) < 1e-9, `Standard Mythic DEF pierce must cap at 0.45, got ${stdRes.defPiercePct}`);

  // Unique weapon (weapon_unique_6 has raw defPiercePct: 0.60, is_unique: true) => capped at 0.52
  const uniqW = makeUnit({
    id: 'a_uniq',
    equipment: { weapon: { ...EQUIPMENT_BY_ID.weapon_unique_6, is_evolved: false }, gem: null, soul: null },
  });
  const uniqRes = triggerAttackPhase(uniqW, target, 10000, () => 0.99, neutralElem, { fastMode: true });
  assert.ok(Math.abs(uniqRes.defPiercePct - DEF_PIERCE_TIER_CAPS.unique) < 1e-9, `Unique DEF pierce must cap at 0.52, got ${uniqRes.defPiercePct}`);

  // Chân Thần evolved weapon (weapon_unique_6 evolved has raw defPiercePct: 0.68) => capped at 0.58
  const evoW = makeUnit({
    id: 'a_evo',
    equipment: { weapon: { ...EQUIPMENT_BY_ID.weapon_unique_6, is_evolved: true }, gem: null, soul: null },
  });
  const evoRes = triggerAttackPhase(evoW, target, 10000, () => 0.99, neutralElem, { fastMode: true });
  assert.ok(Math.abs(evoRes.defPiercePct - DEF_PIERCE_TIER_CAPS.evolved) < 1e-9, `Evolved Chân Thần DEF pierce must cap at 0.58, got ${evoRes.defPiercePct}`);

  // Two 0.40 sources => exact 0.64 inverse-product
  const two40 = makeUnit({
    id: 'a_two40',
    _v13CacheList: [{ id: 'dp1', defPiercePct: 0.40 }, { id: 'dp2', defPiercePct: 0.40 }],
    _v13Pet: 'hoa_thach_nham_nham',
    _v13PEvo: false,
    _v13PHn: false,
    _v13W: '',
    _v13WEvo: false,
    _v13G: '',
    _v13S: '',
  });
  const two40Res = triggerAttackPhase(two40, target, 10000, () => 0.99, neutralElem, { fastMode: true });
  assert.ok(Math.abs(two40Res.defPiercePct - 0.64) < 1e-9, `0.40 + 0.40 DEF pierce must equal 0.64, got ${two40Res.defPiercePct}`);

  // Heavy stack (evolved weapon 0.58 + soul_unique_1 0.50 + domain 0.35) => combined cap strictly <= 0.72
  const megaStack = makeUnit({
    id: 'a_mega',
    equipment: {
      weapon: { ...EQUIPMENT_BY_ID.weapon_unique_6, is_evolved: true },
      gem: null,
      soul: { ...EQUIPMENT_BY_ID.soul_unique_1, is_evolved: false },
    },
    domainRuntime: { own: { active: true, buffs: { defPiercePct: 0.35 } }, incomingDebuffs: {} },
  });
  const megaRes = triggerAttackPhase(megaStack, target, 10000, () => 0.99, neutralElem, { fastMode: true });
  assert.ok(Math.abs(megaRes.defPiercePct - 0.72) < 1e-9, `Combined DEF pierce must cap strictly at 0.72, got ${megaRes.defPiercePct}`);

  // Hỗn Độn innate 0.60 floor preserved when solo, and capped <= 0.72 when stacked
  const honDonElem = getElementalAdvantage('Hỗn Độn', 'Kim');
  assert.equal(honDonElem.defPiercePct, 0.60);
  const nakedHonDon = makeUnit({ id: 'a_hd', element: 'Hỗn Độn' });
  const hdSolo = triggerAttackPhase(nakedHonDon, target, 10000, () => 0.99, honDonElem, { fastMode: true });
  assert.ok(Math.abs(hdSolo.defPiercePct - 0.60) < 1e-9, `Hỗn Độn solo DEF pierce must preserve 0.60 floor, got ${hdSolo.defPiercePct}`);

  const hdStacked = computeEffectiveDefPiercePct(megaStack, { elemData: honDonElem, includeActorPassives: true });
  assert.ok(Math.abs(hdStacked.defPiercePct - 0.72) < 1e-9, `Hỗn Độn + stacked items must still cap at 0.72, got ${hdStacked.defPiercePct}`);

  // Hồn Nguyên Genesis Divine Law 2 override can exceed 0.72 up to 1.0
  const law2Override = computeEffectiveDefPiercePct(nakedHonDon, { elemData: neutralElem, genDefPiercePct: 1.0 });
  assert.equal(law2Override.defPiercePct, 1.0, 'Genesis Law 2 defPiercePct override must reach 1.0');
});

test('A2. Shield Pierce tier caps (0.40/0.46/0.52), combined cap <= 0.65, Tru Tiên 0.75 active override & Law 2 override', () => {
  const target = makeUnit({ id: 'sh_t', shield: 50000 });
  const neutralElem = { multiplier: 1.0, isTrueDamage: false, defPiercePct: 0 };

  // Standard Mythic (weapon_mythic_6 has raw shieldPiercePct: 0.60, !is_unique, !is_evolved) => capped at 0.40
  const stdMythic = makeUnit({
    id: 's_std',
    equipment: { weapon: { ...EQUIPMENT_BY_ID.weapon_mythic_6, is_evolved: false }, gem: null, soul: null },
  });
  const stdHit = triggerAttackPhase(stdMythic, target, 10000, () => 0.99, neutralElem, { fastMode: true });
  assert.ok(Math.abs(stdHit.shieldPiercePct - SHIELD_PIERCE_TIER_CAPS.standard) < 1e-9, `Standard Mythic shield pierce must cap at 0.40, got ${stdHit.shieldPiercePct}`);

  // Unique (weapon_unique_1 has raw shieldPiercePct: 0.70, is_unique: true, !is_evolved) => capped at 0.46
  const uniqW = makeUnit({
    id: 's_uniq',
    equipment: { weapon: { ...EQUIPMENT_BY_ID.weapon_unique_1, is_evolved: false }, gem: null, soul: null },
  });
  const uniqHit = triggerAttackPhase(uniqW, target, 10000, () => 0.99, neutralElem, { fastMode: true });
  assert.ok(Math.abs(uniqHit.shieldPiercePct - SHIELD_PIERCE_TIER_CAPS.unique) < 1e-9, `Unique shield pierce must cap at 0.46, got ${uniqHit.shieldPiercePct}`);

  // Chân Thần evolved (weapon_unique_1 is_evolved: true, raw 0.78) => capped at 0.52
  const evoW = makeUnit({
    id: 's_evo',
    equipment: { weapon: { ...EQUIPMENT_BY_ID.weapon_unique_1, is_evolved: true }, gem: null, soul: null },
  });
  const evoHit = triggerAttackPhase(evoW, target, 10000, () => 0.99, neutralElem, { fastMode: true });
  assert.ok(Math.abs(evoHit.shieldPiercePct - SHIELD_PIERCE_TIER_CAPS.evolved) < 1e-9, `Evolved Chân Thần shield pierce must cap at 0.52, got ${evoHit.shieldPiercePct}`);

  // Combined cap strictly <= 0.65 even with evolved weapon (0.52) + soul_mythic_8 (0.40) + domain (0.35)
  const stackedSp = makeUnit({
    id: 's_stack',
    equipment: {
      weapon: { ...EQUIPMENT_BY_ID.weapon_unique_1, is_evolved: true },
      gem: null,
      soul: { ...EQUIPMENT_BY_ID.soul_mythic_8, is_evolved: false },
    },
    domainRuntime: { own: { active: true, buffs: { shieldPiercePct: 0.35 } }, incomingDebuffs: {} },
  });
  const stackHit = triggerAttackPhase(stackedSp, target, 10000, () => 0.99, neutralElem, { fastMode: true });
  assert.ok(Math.abs(stackHit.shieldPiercePct - 0.65) < 1e-9, `Combined shield pierce must cap at 0.65, got ${stackHit.shieldPiercePct}`);

  // Tru Tiên Diệt Thần Kiếm active 3-turn override => 0.75 preserved
  const truTien = makeUnit({
    id: 's_tt',
    equipment: { weapon: { ...EQUIPMENT_BY_ID.weapon_mythic_1, is_evolved: false }, gem: null, soul: null },
  });
  const ttTarget = makeUnit({ id: 'sh_tt', shield: 50000, state: { antiShieldTurns: 3 } });
  const ttHit = triggerAttackPhase(truTien, ttTarget, 10000, () => 0.99, neutralElem, { fastMode: true });
  assert.equal(ttHit.shieldPiercePct, 0.75, 'Tru Tiên 3-turn active 0.75 shield pierce override must be preserved');

  // Genesis Law 2 override => 1.0 preserved
  const genSp = computeEffectiveShieldPiercePct(stdMythic, target, { genShieldPiercePct: 1.0 });
  assert.equal(genSp.shieldPiercePct, 1.0, 'Genesis Law 2 shieldPiercePct override must reach 1.0');

  // 3v3 teamBattleService parity: domain shieldPiercePct respects 0.40 per-source cap AND defender targetAntiPierceCut (no Math.max bypass)
  // domain_fuyumi_cuu_vi_hong_mong has raw buffs.shieldPiercePct = 0.60 (> 0.40 cap)
  const highSpDomainLoadout = {
    domain: {
      ...DOMAIN_BY_ID.domain_fuyumi_cuu_vi_hong_mong,
      is_exclusive_fuyumi: false,
      buffs: { shieldPiercePct: 0.60 },
      debuffs: {},
    },
  };
  const striker3v3 = makeUnit({
    id: 'tb_sp_atk',
    name: 'Striker3v3',
    petType: 'hoa_thach_nham_nham',
    petRarityKey: 'mythic',
    element: 'Kim',
    atk: 10000,
    def: 1000,
    spd: 5000,
    maxHp: 200000,
    currentHp: 200000,
    shield: 0,
    critRate: 0,
    setBonus: { active: true, statBonusPct: 0, defPiercePct: 0, bonusStartingLinhMach: 10 },
    domainLoadout: highSpDomainLoadout,
  });
  const defender3v3 = makeUnit({
    id: 'tb_sp_def',
    name: 'Defender3v3',
    petType: 'hoa_thach_nham_nham',
    petRarityKey: 'mythic',
    element: 'Kim',
    atk: 100,
    def: 0,
    spd: 100,
    maxHp: 200000,
    currentHp: 200000,
    shield: 100000,
    critRate: 0,
  });
  const tbCapRes = simulateTeamBattle([striker3v3], [defender3v3], { rng: () => 0.99, maxTurns: 2 });
  // Turn 2 domain active (raw buffs.shieldPiercePct = 0.60 -> capped at 0.40):
  // Raw 20,000 dmg splits into EXACTLY 8,000 HP loss (40%) and 12,000 shield absorbed (60%).
  // Before fix, leftover Math.max(strikerOwnBuffs.shieldPiercePct=0.60) bypassed the 0.40 cap and dealt 12,000 HP loss!
  const snapT1 = tbCapRes.turnSnapshots?.[1]?.hpBars?.find((b) => b.side === 'B');
  const snapT2 = tbCapRes.turnSnapshots?.[2]?.hpBars?.find((b) => b.side === 'B');
  const hpLostCap = Number(snapT1?.hp ?? 200000) - Number(snapT2?.hp ?? tbCapRes.teamB[0].currentHp);
  const shieldUsedCap = Number(snapT1?.shield ?? 80000) - Number(snapT2?.shield ?? 80000);
  assert.equal(hpLostCap, 8000, `3v3 domain shieldPiercePct must respect 0.40 cap (expected exact 8000 HP loss on 20k hit, got ${hpLostCap})`);
  assert.equal(shieldUsedCap, 12000, `3v3 domain shieldPiercePct must absorb remaining 60% (expected 12000 shield absorbed, got ${shieldUsedCap})`);

  // With defender antiPierceCut (ngan_ha_tinh_kinh_co 70% cut), effective shield pierce drops from 0.40 to 0.40 * 0.30 = 0.12
  const strikerCut = makeUnit({
    id: 'tb_cut_atk',
    name: 'StrikerCut',
    petType: 'hoa_thach_nham_nham',
    petRarityKey: 'mythic',
    element: 'Kim',
    atk: 10000,
    def: 1000,
    spd: 5000,
    maxHp: 200000,
    currentHp: 200000,
    shield: 0,
    critRate: 0,
    setBonus: { active: true, statBonusPct: 0, defPiercePct: 0, bonusStartingLinhMach: 10 },
    domainLoadout: highSpDomainLoadout,
  });
  const whaleDef3v3 = makeUnit({
    id: 'tb_cut_def',
    name: 'WhaleDef3v3',
    petType: 'ngan_ha_tinh_kinh_co',
    petRarityKey: 'hon_nguyen',
    isEvolved: true,
    isHonNguyen: true,
    element: 'Kim',
    atk: 100,
    def: 0,
    spd: 100,
    maxHp: 200000,
    currentHp: 200000,
    shield: 100000,
    critRate: 0,
  });
  const tbCutRes = simulateTeamBattle([strikerCut], [whaleDef3v3], { rng: () => 0.99, maxTurns: 2 });
  const snapWhaleT1 = tbCutRes.turnSnapshots?.[1]?.hpBars?.find((b) => b.side === 'B');
  const snapWhaleT2 = tbCutRes.turnSnapshots?.[2]?.hpBars?.find((b) => b.side === 'B');
  const hpLostCut = Number(snapWhaleT1?.hp ?? 200000) - Number(snapWhaleT2?.hp ?? tbCutRes.teamB[0].currentHp);
  assert.ok(hpLostCut > 0 && hpLostCut < hpLostCap * 0.5, `3v3 targetAntiPierceCut must cut domain shield pierce (hpLostCut=${hpLostCut} must be < 50% of hpLostCap=${hpLostCap})`);
});

test('A3. getTrueDamageResistPct passive safety clamp strictly <= 0.75 (protects against 400% Pháp Tướng scaling)', async () => {
  // Rank 5 Hồn Nguyên unit with 400% Pháp Tướng domain scaling (domTrueRes = 1.20 + v13TrueRes = 0.50)
  const hnUnit = makeUnit({
    id: 'hn_tr',
    petType: 'ngan_ha_tinh_kinh_co',
    petRarityKey: 'hon_nguyen',
    isEvolved: true,
    isHonNguyen: true,
    domainRuntime: { own: { active: true, buffs: { trueDmgResistPct: 1.20 } }, incomingDebuffs: {} },
    _v13CacheList: [{ id: 'tr_src', trueDmgResistPct: 0.50 }],
    _v13Pet: 'ngan_ha_tinh_kinh_co',
    _v13PEvo: true,
    _v13PHn: true,
    _v13W: '',
    _v13WEvo: false,
    _v13G: '',
    _v13S: '',
  });
  const resHn = getTrueDamageResistPct(hnUnit);
  assert.ok(resHn <= 0.75 && Math.abs(resHn - 0.75) < 1e-9, `Hồn Nguyên passive trueDmgResistPct must clamp strictly at 0.75, got ${resHn}`);

  // Even Rank 6 without Genesis active override clamps pure passive trueDmgResist <= 0.75
  const r6PassiveOnly = makeUnit({
    id: 'r6_passive',
    petType: 'cuu_vi_hong_ho',
    petRarityKey: 'supreme',
    isEvolved: true,
    isHonNguyen: true,
    domainRuntime: { own: { active: true, buffs: { trueDmgResistPct: 1.00 } }, incomingDebuffs: {} },
  });
  const resR6Passive = getTrueDamageResistPct(r6PassiveOnly);
  assert.ok(resR6Passive <= 0.75, `Rank 6 passive-only trueDmgResistPct must clamp <= 0.75, got ${resR6Passive}`);

  // Live 1v1 and 3v3 execution smoke with rebalanced pierce
  const sim1v1 = await simulateBattle(
    makeUnit({ id: 'p1', petType: 'bach_de_kiem_ho_quan', element: 'Kim', equipment: { weapon: { ...EQUIPMENT_BY_ID.weapon_unique_6, is_evolved: true }, gem: null, soul: null } }),
    makeUnit({ id: 'p2', petType: 'ngan_ha_tinh_kinh_co', element: 'Thủy', def: 15000, shield: 30000 }),
    { seed: 42, fastMode: true },
  );
  assert.ok(sim1v1.turnCount >= 1 && (sim1v1.winner?.id === 'p1' || sim1v1.winner?.id === 'p2' || sim1v1.winnerId === 'p1' || sim1v1.winnerId === 'p2'));
});

// ============================================================================
// PART B — 4-TIER SPOTLIGHT FOR 31 HỒN NGUYÊN PORTRAIT ICONS
// ============================================================================

test('B1. Tier 1 Custom Emoji Parity: all 41 Hồn Nguyên pets (31 legacy _hn + 10 staged v2.6 fallback) emit valid tags with 0 leaks', async () => {
  const hnPetTypes = Object.keys(ALL_V20_HON_NGUYEN_BY_PET);
  assert.equal(hnPetTypes.length, 41, 'Must have exactly 41 Hồn Nguyên pets (31 legacy + 10 Ver 2.6)');

  const v26StagedSet = new Set(Object.keys(V26_HON_NGUYEN_EVOLUTIONS));
  for (const pt of hnPetTypes) {
    const key = petEmojiKey(pt, { isEvolved: true, isHonNguyen: true });
    const tag = petEmoji(pt, '', { isEvolved: true, isHonNguyen: true });
    if (v26StagedSet.has(pt)) {
      assert.match(tag, /^<a?:[a-z0-9_]+:\d+>$/i, `Staged v2.6 HN pet ${pt} must resolve valid custom emoji fallback, got ${tag}`);
    } else {
      assert.equal(key, `${pt}_hn`, `petEmojiKey(${pt}, { isHonNguyen: true }) must resolve to ${pt}_hn`);
      assert.match(tag, new RegExp(`^<a?:${pt}_hn:\\d+>$`), `petEmoji must emit <:${pt}_hn:id>, got ${tag}`);
    }
  }

  const samplePet = 'linh_tieu_ngan_hac_co';
  const expectedTag = petEmoji(samplePet, '', { isEvolved: true, isHonNguyen: true });
  const expectedUrl = getHonNguyenPortraitUrl(samplePet);
  assert.ok(expectedUrl && (expectedUrl.includes(`${samplePet}_hn.webp`) || expectedUrl.includes(`${samplePet}_hon_nguyen_icon.webp`)), `Expected HD HN icon URL, got ${expectedUrl}`);

  // 1) petBondService (/pet) — Tier 1 emoji + Tier 3 thumbnail_url & author_icon_url
  __resetPetBondTestStore({
    u_hn_bond: {
      username: 'HonNguyenMaster',
      level: 100,
      pets: [{
        pet_id: 101,
        pet_type: samplePet,
        pet_name: ALL_V20_HON_NGUYEN_BY_PET[samplePet].hon_nguyen_name,
        pet_rarity: 'Tối Thượng Hồn Nguyên',
        level: 100,
        star: 10,
        is_active: true,
        is_evolved: true,
        is_hon_nguyen: true,
        affection_points: 10000,
        affection_tier: 10,
      }],
    },
  });
  const bondHub = await getPetBondHub('u_hn_bond');
  assert.equal(bondHub.success, true);
  assert.ok(bondHub.description.includes(expectedTag), `/pet description must render ${expectedTag}`);
  assert.equal(bondHub.thumbnail_url, expectedUrl, '/pet must attach HD HN portrait URL on thumbnail_url');
  assert.equal(bondHub.author_icon_url, expectedUrl, '/pet must attach HD HN portrait URL on author_icon_url');
  __resetPetBondTestStore();

  // 2) quanliService (/quanli) — Tier 1 emoji + Tier 3 thumbnail_url & author_icon_url (preserving banner_url)
  __resetQuanliTestStore({});
  __seedQuanliTestUser('u_hn_ql', {
    user: { user_id: 'u_hn_ql', username: 'QuanLiMaster', level: 100, linh_thach: 500000, farm_essence: 200 },
    pets: [{
      pet_id: 202,
      pet_type: samplePet,
      pet_name: ALL_V20_HON_NGUYEN_BY_PET[samplePet].hon_nguyen_name,
      pet_rarity: 'Tối Thượng Hồn Nguyên',
      level: 100,
      star: 10,
      is_active: true,
      is_evolved: true,
      is_hon_nguyen: true,
      wallet_lt: 10000,
      discontent: 0,
    }],
  });
  const qlHub = await getQuanliHub('u_hn_ql');
  assert.equal(qlHub.success, true);
  assert.ok(qlHub.description.includes(expectedTag), `/quanli overview must render ${expectedTag}`);
  assert.equal(qlHub.thumbnail_url, expectedUrl, '/quanli overview must attach HN portrait on thumbnail_url');
  assert.equal(qlHub.author_icon_url, expectedUrl, '/quanli overview must attach HN portrait on author_icon_url');
  assert.ok(qlHub.banner_url && qlHub.banner_url.includes('assets/'), '/quanli must preserve seasonal banner_url');

  const qlLog = await getPetShoppingLogs('u_hn_ql');
  assert.equal(qlLog.success, true);
  assert.ok(qlLog.description.includes(expectedTag), `/quanli pet shopping log must render ${expectedTag}`);
  assert.equal(qlLog.thumbnail_url, expectedUrl, '/quanli pet shopping log must attach HN portrait on thumbnail_url');
  __resetQuanliTestStore();

  // 3) evolutionService (/tienhoa) — Tier 1 emoji + Tier 3 thumbnail_url & author_icon_url (preserving evolved_image_url)
  __resetEvolutionTestStore({
    u_hn_evo: {
      linh_thach: 500000,
      inventory: { hon_nguyen_dao_tinh: 5, evo_crystal: 20 },
      pets: [{
        pet_id: 303,
        pet_type: samplePet,
        pet_name: 'Linh Tieu Chan Than',
        pet_rarity: 'Tối Thượng Chân Thần',
        level: 100,
        star: 10,
        is_active: true,
        is_evolved: true,
        is_hon_nguyen: false,
        affection_points: 10000,
        affection_tier: 10,
        atk: 5000,
        def: 4000,
        spd: 4500,
        power_score: 30000,
      }],
    },
  });
  const evoRes = await evolveHonNguyen('u_hn_evo', { petId: 303, rng: () => 0.01 });
  assert.equal(evoRes.success, true);
  assert.ok(evoRes.description.includes(expectedTag), `/tienhoa HN breakthrough must render ${expectedTag}`);
  assert.equal(evoRes.thumbnail_url, expectedUrl, '/tienhoa HN breakthrough must attach HN portrait on thumbnail_url');
  assert.equal(evoRes.author_icon_url, expectedUrl, '/tienhoa HN breakthrough must attach HN portrait on author_icon_url');
  assert.ok(evoRes.evolved_image_url.includes('/api/wiki/pet/'), '/tienhoa must NEVER overwrite evolved_image_url');

  const evoHub = await getEvolutionHub('u_hn_evo', 'hon_nguyen');
  assert.equal(evoHub.success, true);
  assert.equal(evoHub.thumbnail_url, expectedUrl, '/tienhoa hub must attach HN portrait on thumbnail_url when user has HN pet');
  __resetEvolutionTestStore();

  // 4) teamBattleService (3v3) — petIconTag emits <:<pet_id>_hn:...>
  const cA = await compileCombatant({
    user_id: 'tb_a',
    username: 'TeamA',
    level: 100,
    pet: { pet_type: samplePet, level: 100, star: 10, is_evolved: true, is_hon_nguyen: true, atk: 12000, def: 9000, spd: 8000 },
  });
  const cB = await compileCombatant({
    user_id: 'tb_b',
    username: 'TeamB',
    level: 100,
    pet: { pet_type: 'bach_de_kiem_ho_quan', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true, atk: 12000, def: 9000, spd: 8000 },
  });
  const tbRes = simulateTeamBattle([cA], [cB], { seed: 7 });
  cacheTeamBattle('v25_hn_test_battle', tbRes);
  const tbHtmlRes = await renderTeamBattleLogHtml('v25_hn_test_battle');
  const tbHtml = typeof tbHtmlRes === 'string' ? tbHtmlRes : String(tbHtmlRes?.html || '');
  assert.ok(tbHtml.includes(`${samplePet}_hn`) || tbHtml.includes(expectedTag.match(/:(\d+)>$/)?.[1] || '___'), '3v3 teamBattleService must emit Hồn Nguyên _hn emoji in team side cards');

  // 5) Static leak audit on partyService.js & inventoryService.js
  const partySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/partyService.js'), 'utf8');
  assert.ok(partySrc.includes('is_hon_nguyen'), 'partyService.js must select and forward is_hon_nguyen');
  assert.ok(!/petEmoji\(p\.pet_type\)/.test(partySrc), 'partyService.js must not call bare petEmoji(p.pet_type) without isHonNguyen');

  const invSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/inventoryService.js'), 'utf8');
  assert.ok(!/petEmoji\(hit\.pet_type,\s*em\('su_pet_paw'\)\)/.test(invSrc), 'inventoryService.js must pass isHonNguyen on hit.pet_type');
});

test('B2. Tier 2 Canvas Spotlight: drawHonNguyenPortraitCrest + all 5 Canvas renderers produce valid WebP/PNG buffers with 0 errors', async () => {
  const petA = 'linh_tieu_ngan_hac_co';
  const petB = 'bach_de_kiem_ho_quan';

  // Direct crest helper verification (all 31 legacy icons resolve dedicated _hon_nguyen_icon.webp + 10 staged v2.6 pets resolve via safe placeholder fallback)
  const v26StagedSet = new Set(Object.keys(V26_HON_NGUYEN_EVOLUTIONS));
  for (const pt of Object.keys(ALL_V20_HON_NGUYEN_BY_PET)) {
    const resolved = resolveHonNguyenPortraitAsset(pt);
    assert.ok(resolved, `HN pet ${pt} must resolve either dedicated icon or safe placeholder fallback`);
    if (!v26StagedSet.has(pt)) {
      assert.ok(!resolved.isFullSplashFallback && !resolved.isPlaceholderFallback, `31 legacy HN pet ${pt} must resolve dedicated _hon_nguyen_icon.webp`);
    }
  }
  const testCanvas = createCanvas(120, 120);
  const tCtx = testCanvas.getContext('2d');
  assert.equal(await drawHonNguyenPortraitCrest(tCtx, petA, 60, 60, 28), true);
  assert.equal(await drawHonNguyenPortraitCrest(tCtx, 'hoa_thach_nham_nham', 60, 60, 24), true, 'Fallback splash head-crop must still succeed cleanly');

  // 1) profileRenderer
  const profileBuf = await renderProfileCard({
    user_id: 'u_prof_hn',
    username: 'HonNguyenProf',
    level: 100,
    exp: 50000,
    exp_next: 100000,
    linh_thach: 999999,
    pet: {
      pet_type: petA,
      pet_name: ALL_V20_HON_NGUYEN_BY_PET[petA].hon_nguyen_name,
      element: PET_BY_TYPE[petA].element,
      rarity: 'Tối Thượng Hồn Nguyên',
      display_rarity_key: 'hon_nguyen',
      level: 100,
      star: 10,
      is_evolved: true,
      is_hon_nguyen: true,
      atk: 18000,
      def: 14000,
      spd: 15000,
      power_score: 99000,
    },
  }, { format: 'webp' });
  assert.ok(isValidImageBuffer(profileBuf), 'profileRenderer must render valid WebP buffer for Hồn Nguyên pet');

  // 2) battleRenderer (BOTH attacker AND defender Hồn Nguyên!)
  const atkC = await compileCombatant({
    user_id: 'b_atk_hn',
    username: 'AttackerHN',
    level: 100,
    pet: { pet_type: petA, level: 100, star: 10, is_evolved: true, is_hon_nguyen: true, atk: 15000, def: 12000, spd: 11000 },
  });
  const defC = await compileCombatant({
    user_id: 'b_def_hn',
    username: 'DefenderHN',
    level: 100,
    pet: { pet_type: petB, level: 100, star: 10, is_evolved: true, is_hon_nguyen: true, atk: 15000, def: 12000, spd: 10000 },
  });
  const sim1v1 = await simulateBattle(atkC, defC, { seed: 99 });
  const battleBuf = await renderBattleCard(sim1v1, { format: 'webp' });
  assert.ok(isValidImageBuffer(battleBuf), 'battleRenderer must render valid WebP buffer when both sides are Hồn Nguyên');

  // 3) teamBattleRenderer (3v3)
  const sim3v3 = simulateTeamBattle([atkC], [defC], { seed: 101 });
  const teamBattleBuf = await renderTeamBattleCard(sim3v3, { format: 'webp' });
  assert.ok(isValidImageBuffer(teamBattleBuf), 'teamBattleRenderer must render valid WebP buffer for Hồn Nguyên slots');

  // 4) teamTowerLineupRenderer
  const lineupBuf = await renderTeamTowerLineupCard({
    username: 'TowerMaster',
    floor: 45,
    total_cp: 350000,
    slots: [
      {
        slot_index: 1,
        is_leader: true,
        cp: 140000,
        pet: {
          pet_type: petA,
          pet_name: ALL_V20_HON_NGUYEN_BY_PET[petA].hon_nguyen_name,
          element: PET_BY_TYPE[petA].element,
          level: 100,
          star: 10,
          enchant_grade: 'S',
          is_evolved: true,
          is_hon_nguyen: true,
        },
        equipment: { weapon: null, gem: null, soul: null },
      },
      {
        slot_index: 2,
        is_leader: false,
        cp: 120000,
        pet: {
          pet_type: petB,
          pet_name: ALL_V20_HON_NGUYEN_BY_PET[petB].hon_nguyen_name,
          element: PET_BY_TYPE[petB].element,
          level: 100,
          star: 10,
          enchant_grade: 'S',
          is_evolved: true,
          is_hon_nguyen: true,
        },
        equipment: { weapon: null, gem: null, soul: null },
      },
      { slot_index: 3, is_leader: false, cp: 0, pet: null, equipment: {} },
    ],
  }, { format: 'webp' });
  assert.ok(isValidImageBuffer(lineupBuf), 'teamTowerLineupRenderer must render valid WebP buffer for Hồn Nguyên lineup');

  // 5) wikiRenderer (Hồn Nguyên pet card)
  const wikiPetBuf = await renderWikiPetCard({
    ...PET_BY_TYPE[petA],
    pet_name: ALL_V20_HON_NGUYEN_BY_PET[petA].hon_nguyen_name,
    is_evolved: true,
    is_hon_nguyen: true,
    display_rarity_key: 'hon_nguyen',
  }, { format: 'webp' });
  assert.ok(isValidImageBuffer(wikiPetBuf), 'wikiRenderer must render valid WebP buffer for Hồn Nguyên pet info card');
});

test('B3. Tier 4 Web Wiki & /me/ Data Plumbing exposes hon_nguyen_icon_url', () => {
  const samplePet = 'cuu_vi_hong_ho';
  const expectedUrl = getHonNguyenPortraitUrl(samplePet);
  assert.ok(expectedUrl && (expectedUrl.includes(`${samplePet}_hn.webp`) || expectedUrl.includes(`${samplePet}_hon_nguyen_icon.webp`)));

  // wikiMeService buildTowerAdvisor / active_pet / codex plumbing
  const advisor = buildTowerAdvisor({
    petRows: [{
      pet_id: 1,
      pet_type: samplePet,
      pet_name: ALL_V20_HON_NGUYEN_BY_PET[samplePet].hon_nguyen_name,
      level: 100,
      star: 10,
      is_evolved: true,
      is_hon_nguyen: true,
      power_score: 120000,
      status: 'ready',
    }],
    itemRows: [],
    domainRows: [],
    towerFloor: 10,
    userPowerScore: 120000,
  });
  assert.ok(advisor && typeof advisor === 'object');

  const wikiMeSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/wikiMeService.js'), 'utf8');
  assert.ok(wikiMeSrc.includes('hon_nguyen_icon_url'), 'wikiMeService.js must expose hon_nguyen_icon_url');

  const buildWikiSrc = fs.readFileSync(path.resolve(process.cwd(), 'scripts/build_sumi_wiki.mjs'), 'utf8');
  assert.ok(buildWikiSrc.includes('hon_nguyen_icon_url'), 'scripts/build_sumi_wiki.mjs must expose hon_nguyen_icon_url on pet dataset');
});
