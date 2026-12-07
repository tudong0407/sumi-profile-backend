/**
 * tests/tier1-features/v2-2-trutien-info-parity.test.js
 * Regression suite for:
 * 1. Tru Tiên Diệt Thần Kiếm (weapon_mythic_1) 4 combat bug fixes (full 3-turn anti-immortality/shield
 *    via end-of-round tick, Rank 6 Mirror immortalHits suppression, 3v3 team-wide suppression,
 *    forcedDamage Tru Tiên 75% shield pierce) & Evolved Chân Thần 0.50 per-item shield pierce cap.
 * 2. Group B Evolved Weapon completeness (weapon_v20_ct_loi, weapon_v20_ct_quang, weapon_unique_10, weapon_mythic_1 desc).
 * 3. 2-Box Nội Tại Gốc (HAX) + Ultimate Chân Thần parity across all 30 Evolved Weapons (/info, /wiki, Canvas Card, statsCompiler, Web Battle Log).
 * 4. /info multi-form precomputation + Pet form collision fix + ?own= cache tag formatting.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
  V20_WEAPON_EVOLUTIONS,
  V20_EVOLVED_WEAPON_HAX,
  FUYUMI_USER_ID,
} from '../../src/data/catalog.js';
import { createInitialCombatState, compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import {
  triggerBattleStart,
  triggerAttackPhase,
  triggerDamageReceived,
  isCombatantImmortal,
  tickEndOfTurnAntiEffects,
} from '../../src/services/battleEngine/haxEngine.js';
import { simulateBattle, simulateBattleFast } from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle } from '../../src/services/battleEngine/teamBattleService.js';
import { renderPreBattleLoadoutPage } from '../../src/services/battleEngine/webBattleLogHtml.js';
import { lookupInfo, lookupInfoWithLiveOwner } from '../../src/services/infoService.js';
import {
  getWikiItemDetail,
  getWikiPetDetail,
  formatUniqueOwnerTag,
  appendUniqueCacheParams,
} from '../../src/services/wikiService.js';
import { renderWikiItemCard, renderWikiPetCard } from '../../src/canvas/wikiRenderer.js';
import { getCachedUniquePetCard } from '../../src/services/staticAssetCacheService.js';

function makeCombatant(overrides = {}) {
  const petType = overrides.petType || 'hoa_thach_nham_nham';
  const catPet = PET_BY_TYPE[petType] || {};
  const maxHp = overrides.maxHp ?? 20000;
  return {
    id: overrides.id || `u_${petType}`,
    name: overrides.name || `Tu Sĩ ${petType}`,
    petType,
    petName: overrides.petName || catPet.pet_name || petType,
    petRarity: overrides.petRarity || catPet.rarity || 'Thần Thoại',
    petRarityKey: overrides.petRarityKey || catPet.rarity_key || 'mythic',
    element: overrides.element || catPet.element || 'Kim',
    level: overrides.level ?? 80,
    star: overrides.star ?? 10,
    atk: overrides.atk ?? 3000,
    def: overrides.def ?? 1000,
    spd: overrides.spd ?? 1000,
    baseAtk: overrides.atk ?? 3000,
    baseDef: overrides.def ?? 1000,
    baseSpd: overrides.spd ?? 1000,
    maxHp,
    currentHp: overrides.currentHp ?? maxHp,
    shield: overrides.shield ?? 0,
    critRate: overrides.critRate ?? 0.0,
    isEvolved: Boolean(overrides.isEvolved),
    isHonNguyen: Boolean(overrides.isHonNguyen),
    equipment: overrides.equipment || { weapon: null, gem: null, soul: null },
    hax: overrides.hax || {},
    domainLoadout: overrides.domainLoadout || {},
    state: createInitialCombatState(),
    pet: {
      pet_type: petType,
      pet_name: overrides.petName || catPet.pet_name || petType,
      rarity: overrides.petRarity || catPet.rarity || 'Thần Thoại',
      rarity_key: overrides.petRarityKey || catPet.rarity_key || 'mythic',
      element: overrides.element || catPet.element || 'Kim',
      is_evolved: Boolean(overrides.isEvolved),
      is_hon_nguyen: Boolean(overrides.isHonNguyen),
      is_exclusive_fuyumi: Boolean(catPet.is_exclusive_fuyumi),
      level: overrides.level ?? 80,
      star: overrides.star ?? 10,
    },
  };
}

test('1a. weapon_mythic_1 suppresses faster thai_so_cuu_phuong_hoang revive across ALL 3 full turns (Turn 3 kill does NOT revive)', async () => {
  const buildPair = () => {
    const atkUnit = makeCombatant({
      id: 'tt_slower',
      name: 'Kiếm Tu',
      petType: 'hoa_thach_nham_nham',
      element: 'Kim',
      atk: 4500,
      def: 5000,
      spd: 500, // slower than enemy!
      maxHp: 200000,
      equipment: { weapon: { ...EQUIPMENT_BY_ID.weapon_mythic_1, is_evolved: false }, gem: null, soul: null },
    });
    const defUnit = makeCombatant({
      id: 'phoenix_fast',
      name: 'Phượng Hoàng Nhanh',
      petType: 'thai_so_cuu_phuong_hoang',
      element: 'Kim',
      atk: 500,
      def: 500,
      spd: 2500, // acts FIRST every turn!
      maxHp: 22000, // ~8,100 dmg/hit -> Turn 1: ~13,900, Turn 2: ~5,800, Turn 3: 0 HP!
      equipment: { weapon: null, gem: null, soul: null },
    });
    return { atkUnit, defUnit };
  };

  // Full simulateBattle
  const fullPair = buildPair();
  const fullRes = await simulateBattle(fullPair.atkUnit, fullPair.defUnit, {
    rng: () => 0.5,
    saveBattleLog: false,
    preRender: false,
    skipClanWar: true,
  });
  assert.equal(fullRes.winner.id, 'tt_slower', 'Attacker with weapon_mythic_1 must win on Turn 3');
  assert.equal(fullRes.turnCount, 3, `Expected exact Turn 3 kill, got Turn ${fullRes.turnCount}`);
  assert.equal(fullPair.defUnit.currentHp, 0, 'Defender must stay at 0 HP');
  assert.equal(fullPair.defUnit.state.reviveUsed, false, 'thai_so_cuu_phuong_hoang MUST NOT revive on Turn 3!');

  // Fast simulateBattleFast parity
  const fastPair = buildPair();
  const fastRes = simulateBattleFast(fastPair.atkUnit, fastPair.defUnit, { rng: () => 0.5 });
  assert.equal(fastRes.attackerWon, true);
  assert.equal(fastRes.turnCount, 3, `Fast sim expected exact Turn 3 kill, got Turn ${fastRes.turnCount}`);
  assert.equal(fastPair.defUnit.state.reviveUsed, false, 'Fast sim: thai_so_cuu_phuong_hoang MUST NOT revive on Turn 3!');

  // Edge case: Turn 4 kill DOES revive after all 3 turns expire
  const t4Pair = buildPair();
  t4Pair.defUnit.maxHp = 28000;
  t4Pair.defUnit.currentHp = 28000;
  const t4Res = simulateBattleFast(t4Pair.atkUnit, t4Pair.defUnit, { rng: () => 0.5 });
  assert.equal(t4Pair.defUnit.state.reviveUsed, true, 'After 3 full turns expire, Turn 4 lethal MUST allow revive');
  assert.ok(t4Res.turnCount >= 4, `Expected battle to last >= 4 turns after Turn 4 revive, got ${t4Res.turnCount}`);
});

test('1b. Rank 6 Mirror cuu_vi_hong_ho with weapon_mythic_1 suppresses immortalHits and deals > 0 dmg on Turns 1–2', async () => {
  const fuyumiA = makeCombatant({
    id: 'fuyumi_a',
    name: 'Fuyumi A',
    petType: 'cuu_vi_hong_ho',
    petRarity: 'Tối Thượng Thần Thoại',
    petRarityKey: 'supreme',
    element: 'Hỗn Độn',
    atk: 6000,
    def: 3000,
    spd: 2200,
    maxHp: 120000,
    isEvolved: true,
    isHonNguyen: true,
    equipment: { weapon: { ...EQUIPMENT_BY_ID.weapon_mythic_1, is_evolved: true }, gem: null, soul: null },
  });
  const fuyumiB = makeCombatant({
    id: 'fuyumi_b',
    name: 'Fuyumi B',
    petType: 'cuu_vi_hong_ho',
    petRarity: 'Tối Thượng Thần Thoại',
    petRarityKey: 'supreme',
    element: 'Hỗn Độn',
    atk: 4000,
    def: 3000,
    spd: 1800,
    maxHp: 120000,
    isEvolved: true,
    isHonNguyen: true,
    equipment: { weapon: null, gem: null, soul: null },
  });

  const res = await simulateBattle(fuyumiA, fuyumiB, {
    rng: () => 0.5,
    saveBattleLog: false,
    preRender: false,
    skipClanWar: true,
    maxTurns: 4,
  });

  const t1Hits = res.turns.filter((t) => t.turn === 1 && t.actor === 'attacker' && t.action === 'attack');
  const t2Hits = res.turns.filter((t) => t.turn === 2 && t.actor === 'attacker' && t.action === 'attack');
  assert.ok(t1Hits.length > 0 && t1Hits[0].damage > 0, `Turn 1 attacker hit must deal > 0 dmg (immortalHits suppressed), got ${JSON.stringify(t1Hits)}`);
  assert.ok(t2Hits.length > 0 && t2Hits[0].damage > 0, `Turn 2 attacker hit must deal > 0 dmg (immortalHits suppressed), got ${JSON.stringify(t2Hits)}`);

  // Direct unit check on isCombatantImmortal & triggerDamageReceived with antiImmortalityTurns > 0
  const dummy = makeCombatant({ id: 'imm_test', petType: 'cuu_vi_hong_ho', isEvolved: true, isHonNguyen: true });
  dummy.state.immortalHits = 3;
  dummy.state.isImmortalTurns = 2;
  dummy.state.antiImmortalityTurns = 2;
  assert.equal(isCombatantImmortal(dummy), false, 'isCombatantImmortal must be false when antiImmortalityTurns > 0');
  const dmgRecv = triggerDamageReceived(dummy, 5000, fuyumiA, () => 0.5, { turnNumber: 1 });
  assert.equal(dmgRecv.nullified, false, 'triggerDamageReceived must NOT nullify when antiImmortalityTurns > 0');
  assert.ok(dmgRecv.finalDamage > 0, 'finalDamage must be > 0 when antiImmortalityTurns > 0');
});

test('1c. Genesis xich_diem_phuong_hoang_co rebirth suppressed by same-rank weapon_mythic_1 but protected vs lower-rank (Law 2)', () => {
  // Rank 5 Mirror: weapon_mythic_1 suppresses Phoenix onFatalCheck
  const hnAttacker = makeCombatant({
    id: 'hn_atk',
    petType: 'bach_de_kiem_ho_quan',
    element: 'Kim',
    atk: 45000,
    def: 3000,
    spd: 2500,
    maxHp: 300000,
    isEvolved: true,
    isHonNguyen: true,
    equipment: { weapon: { ...EQUIPMENT_BY_ID.weapon_mythic_1, is_evolved: true }, gem: null, soul: null },
  });
  const hnPhoenix = makeCombatant({
    id: 'hn_phx',
    petType: 'xich_diem_phuong_hoang_co',
    element: 'Hỏa',
    atk: 1000,
    def: 500,
    spd: 1000,
    maxHp: 25000,
    isEvolved: true,
    isHonNguyen: true,
  });
  const resMirror = simulateBattleFast(hnAttacker, hnPhoenix, { rng: () => 0.5 });
  assert.equal(resMirror.attackerWon, true);
  assert.equal(resMirror.turnCount, 1, 'Same-rank weapon_mythic_1 must suppress Genesis Phoenix rebirth on Turn 1');
  assert.equal(hnPhoenix.state?.genesis?.flags?.phoenixRebirthsLeft, 1, 'Phoenix rebirth charge must remain unconsumed when suppressed');

  // Lower-rank (Rank 3) attacker with weapon_mythic_1 vs Rank 5 Phoenix: Law 2 blocks antiImmortalityTurns
  const lowAttacker = makeCombatant({
    id: 'low_atk',
    petType: 'cuu_tieu_kim_long',
    petRarity: 'Thần Thoại',
    petRarityKey: 'mythic',
    atk: 5000,
    def: 1000,
    spd: 2000,
    maxHp: 50000,
    equipment: { weapon: { ...EQUIPMENT_BY_ID.weapon_mythic_1, is_evolved: false }, gem: null, soul: null },
  });
  const hnPhoenix2 = makeCombatant({
    id: 'hn_phx_2',
    petType: 'xich_diem_phuong_hoang_co',
    element: 'Hỏa',
    atk: 3000,
    def: 1000,
    spd: 1000,
    maxHp: 50000,
    isEvolved: true,
    isHonNguyen: true,
  });
  triggerBattleStart(lowAttacker, hnPhoenix2, () => 0.5, {});
  assert.equal(hnPhoenix2.state.antiImmortalityTurns, 0, 'Law 2 must protect Rank 5 Phoenix from Rank 3 weapon_mythic_1');
});

test('1d. 3v3 teamBattleService weapon_mythic_1 suppresses teamB[1] & teamB[2] shields & revives (even from non-leader wielder)', async () => {
  const buildTeamMember = (overrides) => ({
    ...makeCombatant(overrides),
    side: overrides.side,
    isLeader: Boolean(overrides.isLeader),
  });

  // Member #2 (non-leader!) wields weapon_mythic_1
  const teamA = [
    buildTeamMember({ id: 'a0', name: 'A0', side: 'A', isLeader: true, atk: 12000, def: 4000, spd: 1800, maxHp: 200000 }),
    buildTeamMember({
      id: 'a1',
      name: 'A1 TruTien',
      side: 'A',
      atk: 12000,
      def: 4000,
      spd: 1700,
      maxHp: 200000,
      equipment: { weapon: { ...EQUIPMENT_BY_ID.weapon_mythic_1, is_evolved: true }, gem: null, soul: null },
    }),
    buildTeamMember({ id: 'a2', name: 'A2', side: 'A', atk: 12000, def: 4000, spd: 1600, maxHp: 200000 }),
  ];
  const teamB = [
    buildTeamMember({ id: 'b0', name: 'B0', side: 'B', isLeader: true, atk: 500, def: 500, spd: 900, maxHp: 15000 }),
    buildTeamMember({
      id: 'b1',
      name: 'B1 Shield',
      side: 'B',
      petType: 'hoang_thien_ky_lan',
      atk: 500,
      def: 500,
      spd: 900,
      maxHp: 15000,
      equipment: { weapon: null, gem: { ...EQUIPMENT_BY_ID.gem_mythic_3 }, soul: null },
    }),
    buildTeamMember({
      id: 'b2',
      name: 'B2 Phoenix',
      side: 'B',
      petType: 'thai_so_cuu_phuong_hoang',
      atk: 500,
      def: 500,
      spd: 2800, // faster than all of Team A!
      maxHp: 15000,
    }),
  ];

  const res = await simulateTeamBattle(teamA, teamB, {
    rng: () => 0.5,
    saveBattleLog: false,
    preRender: false,
  });

  assert.equal(res.winnerSide, 'A', 'Team A must win decisively');
  const b1Snap = res.turnSnapshots?.[0]?.hpBars?.find((b) => String(b.label || '').includes('B1 Shield'));
  assert.equal(b1Snap?.shield ?? 0, 0, 'teamB[1] start shields (hoang_thien_ky_lan + gem_mythic_3) MUST be suppressed to 0');
  const allTeamLogText = String(res.fullLog || res.summary || '') + JSON.stringify(res.turnSnapshots || []);
  assert.ok(!/Tái Sinh|Trùng Sinh|Hồi Sinh/i.test(allTeamLogText), `teamB[2] thai_so_cuu_phuong_hoang MUST NOT revive! Log: ${allTeamLogText.slice(0, 400)}`);
  assert.ok(res.turnCount <= 2, `Expected fast 1-2 turn sweep with shields/revives suppressed, got ${res.turnCount} turns`);
});

test('1e. Evolved Chân Thần weapon allows per-item shield pierce cap up to 0.52 (vs 0.46 Unique base) while keeping 0.65 combined cap', () => {
  const baseW = makeCombatant({
    id: 'w_base',
    equipment: { weapon: { ...EQUIPMENT_BY_ID.weapon_unique_1, is_evolved: false }, gem: null, soul: null },
  });
  const evoW = makeCombatant({
    id: 'w_evo',
    equipment: { weapon: { ...EQUIPMENT_BY_ID.weapon_unique_1, is_evolved: true }, gem: null, soul: null },
  });
  const target = makeCombatant({ id: 't_sh', shield: 50000 });
  const elem = { multiplier: 1, isTrueDamage: false, defPiercePct: 0 };
  const baseHit = triggerAttackPhase(baseW, target, 5000, () => 0.5, elem, { turnNumber: 1 });
  const evoHit = triggerAttackPhase(evoW, target, 5000, () => 0.5, elem, { turnNumber: 1 });
  assert.ok(Math.abs(baseHit.shieldPiercePct - 0.46) < 1e-9, `Non-evolved Unique weapon per-item shield pierce must cap at 0.46, got ${baseHit.shieldPiercePct}`);
  assert.ok(Math.abs(evoHit.shieldPiercePct - 0.52) < 1e-9, `Evolved Chân Thần weapon per-item shield pierce must allow up to 0.52, got ${evoHit.shieldPiercePct}`);

  // tickEndOfTurnAntiEffects decrements cleanly
  const unit = makeCombatant({ id: 'tick_u' });
  unit.state.antiImmortalityTurns = 3;
  unit.state.antiShieldTurns = 3;
  tickEndOfTurnAntiEffects(unit);
  assert.equal(unit.state.antiImmortalityTurns, 2);
  assert.equal(unit.state.antiShieldTurns, 2);
});

test('2. Group B Evolved Weapon completeness (weapon_v20_ct_loi, weapon_v20_ct_quang, weapon_unique_10, weapon_mythic_1)', () => {
  assert.equal(V20_EVOLVED_WEAPON_HAX.weapon_v20_ct_loi.earlySpdBonusPct, 0.22);
  assert.equal(V20_EVOLVED_WEAPON_HAX.weapon_v20_ct_loi.earlySpdBonusTurns, 3);
  assert.equal(V20_EVOLVED_WEAPON_HAX.weapon_v20_ct_loi.extraStrike?.shieldPierce, 0.40);
  assert.equal(V20_EVOLVED_WEAPON_HAX.weapon_v20_ct_quang.shieldBonusPct, 0.22);
  assert.ok(V20_WEAPON_EVOLUTIONS.weapon_unique_10.hax_description.includes('+20% Buff Vực'));
  assert.ok(V20_WEAPON_EVOLUTIONS.weapon_unique_10.hax_description.includes('+10% Debuff Vực'));
  assert.ok(EQUIPMENT_BY_ID.weapon_mythic_1.hax_description.includes('Xuyên 75% khiên chắn có sẵn'));
});

test('3. /info multi-form precomputation + 2-Box weapon parity + HN Genesis line + renderWikiItemCard WebP buffer', async () => {
  const info = lookupInfo('weapon_mythic_1');
  assert.equal(info.success, true);
  assert.ok(info.forms?.base, 'lookupInfo must precompute forms.base');
  assert.ok(info.forms?.evo, 'lookupInfo must precompute forms.evo');
  assert.ok(info.forms.evo.description.includes('Tuyệt Diệt Bất Tử'), 'forms.evo must include Base HAX Tuyệt Diệt Bất Tử');
  assert.ok(info.forms.evo.description.includes('Tru Tiên Diệt Thần Quyết'), 'forms.evo must include Ultimate Chân Thần Tru Tiên Diệt Thần Quyết');
  assert.ok(info.forms.evo.description.includes('Nội Tại Gốc (HAX):'));
  assert.ok(info.forms.evo.description.includes('Ultimate Chân Thần:'));

  // All 35 evolved weapons preserve Base HAX + Evo HAX in both /info and /wiki
  const evoIds = Object.keys(V20_WEAPON_EVOLUTIONS);
  assert.equal(evoIds.length, 35, 'Expected 35 evolved weapons');
  for (const wid of evoIds) {
    const baseItem = EQUIPMENT_BY_ID[wid];
    const evoDef = V20_WEAPON_EVOLUTIONS[wid];
    const wInfo = lookupInfo(wid, { form: 'evo' });
    assert.equal(wInfo.success, true, `lookupInfo(${wid}, evo) failed`);
    assert.ok(wInfo.forms.evo.description.includes(baseItem.hax_skill), `${wid} missing base HAX in /info evo`);
    assert.ok(wInfo.forms.evo.description.includes(evoDef.hax_skill), `${wid} missing evo Ultimate in /info evo`);
    const detail = await getWikiItemDetail(wid, { form: 'evo', preloadedOwner: null });
    assert.equal(detail.success, true);
    assert.equal(detail.data.hax_skill, baseItem.hax_skill, `${wid} getWikiItemDetail must preserve base hax_skill`);
    assert.equal(detail.data.evo_hax_skill, evoDef.hax_skill, `${wid} getWikiItemDetail must attach evo_hax_skill`);
  }

  // Render 2-box Chân Thần Canvas WebP card for weapon_mythic_1
  const evoDetail = await getWikiItemDetail('weapon_mythic_1', {
    form: 'evo',
    preloadedOwner: { user_id: FUYUMI_USER_ID, username: 'Fuyumi', is_evolved: true },
  });
  const webpBuf = await renderWikiItemCard(evoDetail.data, { format: 'webp' });
  assert.ok(Buffer.isBuffer(webpBuf) && webpBuf.length > 5000, 'renderWikiItemCard must return valid WebP buffer');
  assert.equal(webpBuf.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(webpBuf.subarray(8, 12).toString('ascii'), 'WEBP');

  // Hồn Nguyên pet /info includes Thần Kỹ Sáng Thế in forms.hn
  const hnInfo = lookupInfo('cuu_vi_hong_ho', { requesterId: FUYUMI_USER_ID, form: 'hn' });
  assert.equal(hnInfo.success, true);
  assert.ok(hnInfo.forms?.base && hnInfo.forms?.evo && hnInfo.forms?.hn);
  assert.ok(hnInfo.forms.hn.description.includes('Thần Kỹ Sáng Thế:'), 'forms.hn must include Thần Kỹ Sáng Thế');

  // statsCompiler & Web Battle Log preserve both base HAX and evo HAX
  const compiled = await compileCombatant({
    user_id: 'test_comp',
    username: 'Test',
    level: 80,
    pet: {
      pet_type: 'hoa_thach_nham_nham',
      pet_name: 'Test Pet',
      level: 80,
      star: 10,
      atk: 1000,
      def: 1000,
      spd: 1000,
      equipment: {
        weapon: { item_id: 'weapon_mythic_1', is_evolved: true, enchant_grade: 'S' },
      },
    },
  });
  assert.equal(compiled.equipment.weapon.hax_skill, 'Tuyệt Diệt Bất Tử');
  assert.equal(compiled.equipment.weapon.evo_hax_skill, 'Tru Tiên Diệt Thần Quyết');
  assert.equal(compiled.equipment.weapon.file, 'items/weapon_mythic_1_evo.webp');

  const html = renderPreBattleLoadoutPage({
    title: 'Test',
    rosterStructured: {
      leftUnits: [{
        playerName: 'A',
        petName: 'P',
        stats: { atk: 1, def: 1, spd: 1, hp: 10 },
        equipment: [{
          slotLabel: 'Vũ Khí',
          name: V20_WEAPON_EVOLUTIONS.weapon_mythic_1.evolved_name,
          haxName: 'Tuyệt Diệt Bất Tử',
          haxDesc: EQUIPMENT_BY_ID.weapon_mythic_1.hax_description,
          evoHaxName: 'Tru Tiên Diệt Thần Quyết',
          evoHaxDesc: V20_WEAPON_EVOLUTIONS.weapon_mythic_1.hax_description,
        }],
      }],
      rightUnits: [],
    },
  });
  assert.ok(html.includes('Tuyệt Diệt Bất Tử'));
  assert.ok(html.includes('Tru Tiên Diệt Thần Quyết'));
});

test('4. Pet form collision fix + formatUniqueOwnerTag + lookupInfoWithLiveOwner multi-form ?own= sync', async () => {
  assert.equal(formatUniqueOwnerTag(null), 'none');
  assert.equal(formatUniqueOwnerTag({ user_id: '12345' }), '12345');
  assert.equal(formatUniqueOwnerTag({ user_id: '12345', is_evolved: true }), '12345_evo');
  assert.equal(formatUniqueOwnerTag({ user_id: '12345', is_evolved: true, is_hon_nguyen: true }), '12345_hn');

  const tagged = appendUniqueCacheParams('https://api.thodong.com/api/wiki/pet/x.webp?form=base', {
    owner: { user_id: '999', is_evolved: true, is_hon_nguyen: true },
    kind: 'pet',
    id: 'x',
  });
  assert.ok(tagged.includes('own=999_hn'), `Expected own=999_hn in ${tagged}`);

  // Explicit form='base' must NEVER be overridden by evolved/HN owner
  const fakeOwner = { user_id: '777', username: 'OwnerHN', is_evolved: true, is_hon_nguyen: true };
  const basePet = await getWikiPetDetail('hong_mong_cuu_vy_tien', { form: 'base', preloadedOwner: fakeOwner });
  assert.equal(basePet.success, true);
  assert.equal(basePet.data.requested_form, 'base');
  assert.equal(basePet.data.is_evolved, false);
  assert.equal(basePet.data.is_hon_nguyen, false);
  const baseCardBuf = await getCachedUniquePetCard(basePet.data, 'webp');
  const evoPet = await getWikiPetDetail('hong_mong_cuu_vy_tien', { form: 'evo', preloadedOwner: fakeOwner });
  const evoCardBuf = await getCachedUniquePetCard(evoPet.data, 'webp');
  assert.ok(Buffer.isBuffer(baseCardBuf) && Buffer.isBuffer(evoCardBuf));
  assert.notEqual(baseCardBuf.compare(evoCardBuf), 0, 'form=base and form=evo cached pet cards MUST NOT collide!');

  // lookupInfoWithLiveOwner attaches ?own= to all precomputed forms
  const liveItem = await lookupInfoWithLiveOwner('weapon_mythic_1', { prewarm: false });
  assert.equal(liveItem.success, true);
  assert.ok(liveItem.forms?.base?.image_url.includes('own='), 'forms.base must include ?own=');
  assert.ok(liveItem.forms?.evo?.image_url.includes('own='), 'forms.evo must include ?own=');

  // Default omitted form in getWikiPetDetail must match base title emoji (never leak owner HN emoji onto Base form)
  const omittedFormPet = await getWikiPetDetail('hong_mong_cuu_vy_tien', { preloadedOwner: fakeOwner });
  assert.equal(omittedFormPet.success, true);
  assert.equal(omittedFormPet.current_form, 'base');
  assert.equal(omittedFormPet.embed.title, basePet.embed.title, 'Omitted form must use Base emoji in title, not owner HN emoji');

  // buildPetFormRenderData-shaped payloads (no requested_form, no is_hon_nguyen boolean) must NEVER be overridden by HN owner
  const cuuViBase = PET_BY_TYPE.cuu_vi_hong_ho;
  const fuyumiOwner = { user_id: FUYUMI_USER_ID, username: 'Fuyumi', is_evolved: true, is_hon_nguyen: true };
  const payloadBase = { ...cuuViBase, is_evolved: false, force_base_image: true, current_owner: fuyumiOwner };
  const payloadEvo = { ...cuuViBase, is_evolved: true, display_rarity_key: 'supreme', current_owner: fuyumiOwner };
  const payloadHn = { ...cuuViBase, is_evolved: true, is_hon_nguyen: true, display_rarity_key: 'hon_nguyen', current_owner: fuyumiOwner };
  const [bufBase, bufEvo, bufHn] = await Promise.all([
    getCachedUniquePetCard(payloadBase, 'webp'),
    getCachedUniquePetCard(payloadEvo, 'webp'),
    getCachedUniquePetCard(payloadHn, 'webp'),
  ]);
  assert.notEqual(bufBase.compare(bufEvo), 0, 'cuu_vi_hong_ho base vs evo card MUST NOT collide under HN owner');
  assert.notEqual(bufEvo.compare(bufHn), 0, 'cuu_vi_hong_ho evo vs hn card MUST NOT collide under HN owner');
  assert.notEqual(bufBase.compare(bufHn), 0, 'cuu_vi_hong_ho base vs hn card MUST NOT collide under HN owner');
});

test('5. 3v3 non-leader weapon_mythic_1 pre-suppresses Genesis & Legacy start hooks (no false shields / 3 Vĩ Bất Tử logs)', () => {
  const mk = (o) => ({
    ...makeCombatant(o),
    side: o.side,
    isLeader: Boolean(o.isLeader),
  });
  const teamA = [
    mk({ id: 'a0', name: 'A0', side: 'A', isLeader: true, petType: 'cuu_vi_hong_ho', petRarityKey: 'supreme', isEvolved: true, isHonNguyen: true, atk: 5000, spd: 1500, maxHp: 50000 }),
    mk({
      id: 'a1',
      name: 'A1_TT',
      side: 'A',
      petType: 'cuu_vi_hong_ho',
      petRarityKey: 'supreme',
      isEvolved: true,
      isHonNguyen: true,
      atk: 5000,
      spd: 1500,
      maxHp: 50000,
      equipment: { weapon: { ...EQUIPMENT_BY_ID.weapon_mythic_1, is_evolved: true }, gem: null, soul: null },
    }),
  ];
  const teamB = [
    mk({
      id: 'b0',
      name: 'B0_Kylan',
      side: 'B',
      isLeader: true,
      petType: 'hoang_thien_ky_lan',
      atk: 1000,
      spd: 1200,
      maxHp: 50000,
      equipment: { weapon: null, gem: { ...EQUIPMENT_BY_ID.gem_mythic_3 }, soul: null },
    }),
    mk({
      id: 'b1',
      name: 'B1_CuuVi',
      side: 'B',
      petType: 'cuu_vi_hong_ho',
      petRarityKey: 'supreme',
      isEvolved: true,
      isHonNguyen: true,
      atk: 1000,
      spd: 1200,
      maxHp: 50000,
    }),
  ];

  const res = simulateTeamBattle(teamA, teamB, { rng: () => 0.5, maxTurns: 1 });
  const startLog = (res.untruncatedLogLines || []).join('\n');
  assert.ok(!startLog.includes('B0_Kylan nhận khiên'), `B0_Kylan must NOT log start shields when suppressed by A1_TT! Log:\n${startLog.slice(0, 800)}`);
  assert.ok(startLog.includes('Cửu Vĩ Đế Sắc (Bị Khóa Bất Tử)'), `B1_CuuVi must log Bị Khóa Bất Tử during Genesis battle start! Log:\n${startLog.slice(0, 800)}`);
  assert.equal(teamB[0].state.shieldExplodePct || 0, 0, 'B0_Kylan must NOT retain shieldExplodePct when start shield is locked');
});
