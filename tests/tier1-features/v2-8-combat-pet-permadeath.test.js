import test from 'node:test';
import assert from 'node:assert/strict';

import { V26_PUBLIC_SIGNATURE_RELICS } from '../../src/data/catalog.js';
import { CITADEL_LEVELS } from '../../src/data/v28RealmCatalog.js';
import { getTile, hexDistance } from '../../src/services/realm/realmWorldEngine.js';
import { getPlayerShieldState } from '../../src/services/realm/realmCitadelService.js';
import {
  COUNTER_WHEEL,
  getCounterModifiers,
  resolveArmyClash,
  resolvePetVsArmySkirmish,
  resolvePetVsPetRealBattle,
} from '../../src/services/realm/realmCombatEngine.js';
import {
  scanRadarAndEnqueueDm,
  executeAutoDefensePolicy,
  applyVassalageConquest,
  triggerPetAutoRetreat,
  executeRealPetPermadeath,
} from '../../src/services/realm/realmSiegeAndPetService.js';

// Verbatim Plan Test 1
test('R^1.5 combat formula prevents 201v200 mutual annihilation, applies +25%/-25% counter & 30% ranged support', () => {
  const even = resolveArmyClash(
    { type: 'infantry', count: 201, atk: 100, def: 100 },
    { type: 'infantry', count: 200, atk: 100, def: 100 },
    { supportRangedStacks: 2 },
  );
  assert.equal(even.attackerWon, true);
  assert.equal(even.attackerSurvivors >= 35, true); // R^1.5 leaves healthy winner vs 1 unit
  const petSkirmish = resolvePetVsArmySkirmish(
    { rarityKey: 'chan_than', trainLv: 0 },
    { type: 'infantry', count: 100, atk: 100, def: 100 },
  );
  assert.equal(petSkirmish.equivalentInfantryPower, 3.0);
});

// Verbatim Plan Test 2
test('120-hex radar enqueues DM 4h+ before arrival; Pet Permadeath deletes Pet + Chan Than relic, frees 1/1 unique, keeps ONLY signature relic + Vi Be (Review Focus #1 & #4)', async () => {
  const dm = await scanRadarAndEnqueueDm(
    {},
    { distHexes: 120, paceMinPerHex: 2.0, enemyCount: 600, attackerId: '2' },
    { user_id: '1', radar_radius: 120 },
    Date.now(),
  );
  assert.equal(dm.alertQueued, true);
  assert.equal(Math.round(dm.etaMinutes), 240);

  const retreat = triggerPetAutoRetreat(
    { current_hp_pct: 22, current_q: 246, current_r: 540, home_q: 296, home_r: 558, pet_train_lv: 0 },
    Date.now(),
  );
  assert.equal(retreat.retreating, true);
  assert.equal(retreat.paceMinPerHex, 2.05);

  const dbOps = [];
  const res = await executeRealPetPermadeath(
    '757091869183311872',
    { pet_id: 99, pet_type: 'bach_trach_unique', is_unique: true },
    { killerId: '2' },
    {
      withGlobalUserLock: async (_id, fn) => fn(),
      publicDb: {
        fetchEquippedItems: async () => [
          { id: 1, item_id: 'weapon_chan_than_x', is_signature: false, is_unique: false },
          { id: 2, item_id: 'sig_bach_trach_1', is_signature: true, is_unique: true },
          { id: 3, item_id: 'gem_unique_7', is_signature: false, is_unique: true },
        ],
        deletePetRow: async (pid) => dbOps.push(`del_pet:${pid}`),
        deleteOrReleaseItemRow: async (id, mode) => dbOps.push(`${mode}:${id}`),
        returnSignatureToInv: async (id) => dbOps.push(`keep_sig:${id}`),
      },
      realmTx: { markHeroShrine: async () => dbOps.push('shrine') },
    },
  );
  assert.deepEqual(res.destroyedItemIds, ['weapon_chan_than_x', 'gem_unique_7']);
  assert.deepEqual(res.preservedSignatureIds, ['sig_bach_trach_1']);
  assert.equal(dbOps.includes('del_pet:99'), true);
  assert.equal(dbOps.includes('keep_sig:2'), true);
});

test('201 vs 200 even with 0 ranged support leaves >= 35 survivors and preserves exact casualty partition invariant', () => {
  const noSupport = resolveArmyClash(
    { type: 'infantry', count: 201, atk: 100, def: 100 },
    { type: 'infantry', count: 200, atk: 100, def: 100 },
    { supportRangedStacks: 0 },
  );
  assert.equal(noSupport.attackerWon, true);
  assert.equal(noSupport.attackerSurvivors >= 35, true);
  assert.equal(
    noSupport.attackerSurvivors + noSupport.attackerWounded + noSupport.attackerDead,
    201,
  );
  assert.equal(
    noSupport.defenderSurvivors + noSupport.defenderWounded + noSupport.defenderDead,
    200,
  );
  assert.equal(noSupport.woundedRecoveryRate, 0.5);
});

test('Counter wheel (+25%/-25%), siege walls/cavalry, worker 0/0, hidden defender skipping ranged support, and 3-angle encirclement', () => {
  assert.equal(COUNTER_WHEEL.infantry.beats, 'mage');
  assert.equal(COUNTER_WHEEL.mage.beats, 'shield');
  assert.equal(COUNTER_WHEEL.shield.beats, 'cavalry');
  assert.equal(COUNTER_WHEEL.cavalry.beats, 'archer');
  assert.equal(COUNTER_WHEEL.archer.beats, 'infantry');

  const adv = getCounterModifiers('infantry', 'mage');
  assert.equal(adv.dealMult, 1.25);
  assert.equal(adv.takeMult, 0.75);

  const rev = getCounterModifiers('mage', 'infantry');
  assert.equal(rev.dealMult, 0.75);
  assert.equal(rev.takeMult, 1.25);

  const siegeWall = getCounterModifiers('siege', 'shield', { isCitadelDefense: true });
  assert.equal(siegeWall.dealMult, 1.5);

  const siegeVsCav = getCounterModifiers('siege', 'cavalry');
  assert.equal(siegeVsCav.takeMult, 1.25);

  // Hidden defender ignores adjacent ranged support fire
  const baseline = resolveArmyClash(
    { type: 'infantry', count: 200 },
    { type: 'infantry', count: 200 },
    { supportRangedStacks: 0 },
  );
  const hidden = resolveArmyClash(
    { type: 'infantry', count: 200 },
    { type: 'infantry', count: 200 },
    { supportRangedStacks: 2, defenderHidden: true },
  );
  assert.equal(hidden.supportStacksApplied, 0);
  assert.equal(hidden.attackerPower, baseline.attackerPower);
  assert.equal(hidden.attackerSurvivors, baseline.attackerSurvivors);

  // Encirclement >= 3 angles reduces wounded recovery 50% -> 15%
  const surrounded = resolveArmyClash(
    { type: 'infantry', count: 300 },
    { type: 'infantry', count: 150 },
    { encirclementAngles: 3 },
  );
  assert.equal(surrounded.woundedRecoveryRate, 0.15);
  assert.equal(
    surrounded.defenderSurvivors + surrounded.defenderWounded + surrounded.defenderDead,
    150,
  );

  // Citadel defense 1.5x DEF & 0.7x ATK + Night camp +25% DEF
  const fieldFight = resolveArmyClash(
    { type: 'infantry', count: 200 },
    { type: 'infantry', count: 200 },
    { isCitadelDefense: false },
  );
  const wallFight = resolveArmyClash(
    { type: 'infantry', count: 200 },
    { type: 'infantry', count: 200 },
    { isCitadelDefense: true, defenderCampedAtNight: true },
  );
  assert.equal(wallFight.attackerWon, false);
  assert.ok(wallFight.defenderPower > fieldFight.defenderPower);

  // Worker has 0 ATK / 0 DEF
  const workerVsInf = resolveArmyClash(
    { type: 'worker', count: 100 },
    { type: 'infantry', count: 50 },
  );
  assert.equal(workerVsInf.attackerPower, 0);
  assert.equal(workerVsInf.attackerWon, false);
  assert.equal(workerVsInf.defenderLosses, 0);
});

test('Pet vs Army Skirmish scales Mythic (1.6x), Unique (2.2x), Chan Than (3.0x) and >=3 flank +15%/angle damage', () => {
  const mythic = resolvePetVsArmySkirmish({ rarityKey: 'mythic' }, { type: 'infantry', count: 100 });
  assert.equal(mythic.equivalentInfantryPower, 1.6);
  assert.equal(mythic.petAtk, 160);
  assert.equal(mythic.petDef, 170);

  const unique = resolvePetVsArmySkirmish({ rarityKey: 'toi_thuong' }, { type: 'infantry', count: 100 });
  assert.equal(unique.equivalentInfantryPower, 2.2);
  assert.equal(unique.petAtk, 220);
  assert.equal(unique.petDef, 235);

  const chanNoFlank = resolvePetVsArmySkirmish(
    { rarityKey: 'hon_nguyen', hp_pct: 100 },
    { type: 'infantry', count: 150, trainLv: 10 },
    { encirclementAngles: 2 },
  );
  assert.equal(chanNoFlank.equivalentInfantryPower, 3.0);
  assert.equal(chanNoFlank.encirclementApplied, false);

  const chanFlanked = resolvePetVsArmySkirmish(
    { rarityKey: 'hon_nguyen', hp_pct: 100 },
    { type: 'infantry', count: 150, trainLv: 10 },
    { encirclementAngles: 4 },
  );
  assert.equal(chanFlanked.encirclementApplied, true);
  assert.ok(chanFlanked.hpDamagePct > chanNoFlank.hpDamagePct);
  const ratio = chanFlanked.hpDamagePct / chanNoFlank.hpDamagePct;
  assert.ok(Math.abs(ratio - 1.6) < 0.02, `expected ~1.60x flank damage scaling, got ${ratio}`);
});

test('resolvePetVsPetRealBattle clamps Met Moi Linh Luc to [5%, 35%], forwards options to spy, and passes live simulateBattle smoke test', async () => {
  let seenAtk = null;
  let seenDef = null;
  let seenOpts = null;

  const unitA = {
    id: 'u1',
    name: 'Tester A',
    petName: 'Thanh Long',
    petType: 'hoa_thach_nham_nham',
    element: 'Thổ',
    level: 20,
    star: 3,
    atk: 1000,
    def: 1000,
    spd: 500,
    maxHp: 10000,
    currentHp: 10000,
    equipment: {},
  };
  const unitB = {
    id: 'u2',
    name: 'Tester B',
    petName: 'Bach Ho',
    petType: 'hoa_thach_nham_nham',
    element: 'Kim',
    level: 20,
    star: 3,
    atk: 1000,
    def: 1000,
    spd: 500,
    maxHp: 10000,
    currentHp: 10000,
    equipment: {},
  };

  const spyLow = await resolvePetVsPetRealBattle(unitA, unitB, 2, {
    simulateBattle: async (a, d, o) => {
      seenAtk = a;
      seenDef = d;
      seenOpts = o;
      return { success: true, winnerRole: 'defender' };
    },
  });
  assert.equal(spyLow.appliedFatiguePct, 5);
  assert.equal(seenAtk.atk, 950);
  assert.equal(seenAtk.def, 950);
  assert.equal(seenAtk.spd, 475);
  assert.equal(seenAtk.maxHp, 9500);
  assert.equal(seenAtk.currentHp, 9500);
  assert.equal(seenDef.atk, 1000);
  assert.equal(seenOpts.skipExplorerCheck, true);
  assert.equal(seenOpts.skipExplorerPetCheck, true);
  assert.equal(seenOpts.ignoreDiscontent, true);

  const spyHigh = await resolvePetVsPetRealBattle(unitA, unitB, 60, {
    fatiguedSide: 'both',
    simulateBattle: async (a, d) => {
      seenAtk = a;
      seenDef = d;
      return { success: true };
    },
  });
  assert.equal(spyHigh.appliedFatiguePct, 35);
  assert.equal(seenAtk.atk, 650);
  assert.equal(seenDef.atk, 650);

  // Real simulateBattle integration smoke test (offline, 0 Supabase calls)
  const realSmoke = await resolvePetVsPetRealBattle(
    {
      user_id: 'realm_atk',
      username: 'Do Si A',
      pet_type: 'hoa_thach_nham_nham',
      pet_name: 'Nham Thu A',
      level: 10,
      star: 2,
      atk: 800,
      def: 700,
      spd: 400,
    },
    {
      user_id: 'realm_def',
      username: 'Do Si B',
      pet_type: 'hoa_thach_nham_nham',
      pet_name: 'Nham Thu B',
      level: 10,
      star: 2,
      atk: 750,
      def: 650,
      spd: 350,
    },
    15,
    { battleOptions: { seed: 'v28-smoke-seed', saveBattleLog: false } },
  );
  assert.equal(realSmoke.appliedFatiguePct, 15);
  assert.equal(realSmoke.battleResult.success, true);
  assert.ok(realSmoke.battleResult.turnCount >= 1);
  assert.ok(['attacker', 'defender'].includes(realSmoke.battleResult.winnerRole));
});

test('Radar rejects marches outside 120-144 hexes, clamps radius, deduplicates early_warned_at, and pushes WS hub event', async () => {
  const outOfRange = await scanRadarAndEnqueueDm(
    { dmOutbox: [] },
    { march_id: 'm_far', cur_q: 600, cur_r: 500, pace_min_per_hex: 2.0 },
    { user_id: 'u_def', citadel_id: 'cit_1', center_q: 400, center_r: 500, radar_radius: 200 },
    Date.now(),
  );
  assert.equal(outOfRange.alertQueued, false);
  assert.equal(outOfRange.outOfRange, true);
  assert.equal(outOfRange.radarRadius, 144); // clamped from 200 to 144

  const dmOutbox = [];
  const wsPushes = [];
  const marchRow = { march_id: 'm_in', season_id: 's1', distHexes: 130, pace_min_per_hex: 2.0, player_id: 'p_atk' };
  const citadel = { citadel_id: 'cit_1', season_id: 's1', user_id: 'u_def', center_q: 300, center_r: 500, radar_radius: 144 };

  const first = await scanRadarAndEnqueueDm(
    { dmOutbox },
    marchRow,
    citadel,
    Date.UTC(2026, 11, 14, 10, 0, 0),
    { publishHubEvent: async (channel, evt) => wsPushes.push({ channel, evt }) },
  );
  assert.equal(first.alertQueued, true);
  assert.equal(first.etaMinutes, 260);
  assert.equal(dmOutbox.length, 1);
  assert.equal(wsPushes.length, 1);
  assert.equal(wsPushes[0].channel, 'user:u_def');
  assert.ok(marchRow.early_warned_at);

  const dup = await scanRadarAndEnqueueDm({ dmOutbox }, marchRow, citadel, Date.UTC(2026, 11, 14, 10, 5, 0));
  assert.equal(dup.alertQueued, false);
  assert.equal(dup.alreadyWarned, true);
  assert.equal(dmOutbox.length, 1);
});

test('executeAutoDefensePolicy closes gates, recalls Shield/Archer first, evacuates Pets, breaks Newbie Shield, and applyVassalageConquest sets 5-day pact', async () => {
  const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);
  const attackerPlayer = {
    player_id: 's1:p_atk',
    user_id: 'p_atk',
    newbie_shield_until: new Date(nowMs + 4 * 86_400_000).toISOString(),
    meta: {},
  };
  const defenderPlayer = { player_id: 's1:p_def', user_id: 'p_def', meta: {} };
  const citadel = {
    citadel_id: 'cit_def',
    season_id: 's1',
    user_id: 'p_def',
    level: 1, // garrison cap 200
    center_q: 300,
    center_r: 500,
    auto_defend: true,
    garrison_count: 50,
  };
  const nearbyStacks = [
    { stackId: 'st_inf', unitType: 'infantry', count: 100, q: 302, r: 500 },
    { stackId: 'st_arch', unitType: 'archer', count: 80, q: 301, r: 501 },
    { stackId: 'st_shd', unitType: 'shield', count: 90, q: 303, r: 500 },
    { stackId: 'st_far', unitType: 'shield', count: 90, q: 350, r: 500 },
  ];
  const petDeployments = [
    { deployment_id: 'pd_1', user_id: 'p_def', pet_id: 77, status: 'active', cur_q: 304, cur_r: 502 },
  ];
  const tx = { players: [attackerPlayer, defenderPlayer], petDeployments };

  const defense = await executeAutoDefensePolicy(
    tx,
    citadel,
    { attackerId: 'p_atk', player_id: 's1:p_atk' },
    { nearbyStacks, breakAttackerShield: true, nowMs },
  );
  assert.equal(defense.activated, true);
  assert.equal(defense.gatesClosed, true);
  assert.equal(citadel.gates_closed, true);
  assert.equal(defense.garrisonCap, CITADEL_LEVELS[1].garrison);
  // 150 cap remaining: shield (90) + archer partial/full (60 of 80) -> priority shield > archer > infantry
  assert.equal(defense.recalledStacks[0].unitType, 'shield');
  assert.equal(defense.recalledStacks[1].unitType, 'archer');
  assert.equal(defense.recalledCount, 150);
  assert.equal(defense.evacuatedPets.length, 1);
  assert.equal(petDeployments[0].status, 'evacuated');
  assert.equal(defense.attackerShieldBroken, true);
  assert.equal(getPlayerShieldState(attackerPlayer, nowMs).active, false);

  // Vassalage conquest: tribute clamped [15, 20] & 5-day rebellion pact
  const vassal = await applyVassalageConquest(tx, 's1:p_atk', 's1:p_def', { tributePct: 28, nowMs });
  assert.equal(vassal.vassal_lord_id, 's1:p_atk');
  assert.equal(vassal.tributePct, 20);
  assert.equal(vassal.rebellionEligibleAtMs, nowMs + 5 * 86_400_000);
  assert.equal(defenderPlayer.vassal_lord_id, 's1:p_atk');
});

test('triggerPetAutoRetreat handles Lv.10 escape vs Lv.0 ~100-hex catch-up and avoids Sea hexes', () => {
  const healthy = triggerPetAutoRetreat({ current_hp_pct: 60, auto_retreat_pct: 25, current_q: 300, current_r: 500, home_q: 290, home_r: 500 });
  assert.equal(healthy.retreating, false);

  // Lv.0 Pet (2.05) vs Lv.0 Cavalry (2.00) -> ~103 hex catchup
  const lv0VsCav0 = triggerPetAutoRetreat(
    { current_hp_pct: 20, current_q: 300, current_r: 500, home_q: 450, home_r: 500, pet_train_lv: 0 },
    Date.now(),
    { pursuerCavalryLv: 0 },
  );
  assert.equal(lv0VsCav0.retreating, true);
  assert.equal(lv0VsCav0.paceMinPerHex, 2.05);
  assert.equal(lv0VsCav0.catchupPossible, true);
  assert.ok(lv0VsCav0.cavalryCatchupHexes >= 95 && lv0VsCav0.cavalryCatchupHexes <= 110);
  assert.equal(hexDistance(300, 500, lv0VsCav0.disengageHex.q, lv0VsCav0.disengageHex.r), 1);

  // Lv.10 Pet (1.845) escapes Lv.0 Cavalry (2.00) cleanly
  const lv10VsCav0 = triggerPetAutoRetreat(
    { current_hp_pct: 15, current_q: 300, current_r: 500, home_q: 450, home_r: 500, pet_train_lv: 10 },
    Date.now(),
    { pursuerCavalryLv: 0 },
  );
  assert.equal(lv10VsCav0.paceMinPerHex, 1.845);
  assert.equal(lv10VsCav0.catchupPossible, false);
  assert.equal(lv10VsCav0.cavalryCatchupHexes, null);

  // Near East Sea: (858, 500) is Sea directly toward home (890, 500), so disengage MUST avoid Sea
  assert.equal(getTile(858, 500).water, 'sea');
  const nearSea = triggerPetAutoRetreat(
    { current_hp_pct: 10, current_q: 857, current_r: 500, home_q: 890, home_r: 500, pet_train_lv: 0 },
    Date.now(),
  );
  const chosenTile = getTile(nearSea.disengageHex.q, nearSea.disengageHex.r);
  assert.notEqual(chosenTile.water, 'sea');
  assert.equal(nearSea.disengageHex.q === 858 && nearSea.disengageHex.r === 500, false);
});

test('Review Focus #1: executeRealPetPermadeath enforces idempotencyKey and rolls back ALL publicDb + wallet mutations if realmTx throws', async () => {
  const realSigId = V26_PUBLIC_SIGNATURE_RELICS[0].item_id;
  const idempotencyStore = new Set();
  let rollbackLog = [];
  let cacheInvalidatedCount = 0;

  const failingPublicDb = {
    fetchEquippedItems: async () => [
      { id: 11, item_id: 'weapon_chan_than_1', is_signature: false, is_unique: false },
      { id: 12, item_id: realSigId, is_signature: false, is_unique: true }, // detected via catalog isSignatureRelicItem!
      { id: 13, item_id: 'soul_unique_1', is_signature: false, is_unique: true },
    ],
    fetchEquippedDomains: async () => [
      { id: 21, entity_kind: 'domain', entity_id: 'dom_unique_1', is_unique: true },
    ],
    returnSignatureToInv: async (id) => rollbackLog.push(`do:keep_sig:${id}`),
    reEquipSignature: async (id) => rollbackLog.push(`undo:re_equip_sig:${id}`),
    deleteOrReleaseItemRow: async (id, mode) => rollbackLog.push(`do:${mode}:${id}`),
    restoreItemRow: async (item) => rollbackLog.push(`undo:restore_item:${item.id}`),
    deleteOrReleaseDomainRow: async (id, mode) => rollbackLog.push(`do:dom_${mode}:${id}`),
    restoreDomainRow: async (dom) => rollbackLog.push(`undo:restore_dom:${dom.id}`),
    deletePetRow: async (pid) => rollbackLog.push(`do:del_pet:${pid}`),
    restorePetRow: async (pet) => rollbackLog.push(`undo:restore_pet:${pet.pet_id}`),
    refundPetWalletLt: async (_uid, amt) => rollbackLog.push(`do:wallet:+${amt}`),
    reverseWalletRefund: async (_uid, amt) => rollbackLog.push(`undo:wallet:-${amt}`),
  };

  const failingDeployRow = {
    season_id: 's1',
    pet_id: 501,
    pet_type: 'bach_trach_unique',
    is_unique: true,
    pet_wallet_lt: 45000,
    locked_pet_wallet_lt: 99999, // must NEVER be refunded
    cur_q: 280,
    cur_r: 410,
  };

  await assert.rejects(
    () => executeRealPetPermadeath('757091869183311872', failingDeployRow, { killerId: '999' }, {
      idempotencyKey: 'perm:s1:501',
      idempotencyStore,
      withGlobalUserLock: async (_id, fn) => fn(),
      publicDb: failingPublicDb,
      realmTx: {
        markHeroShrine: async () => {
          throw new Error('REALM_PG_DEADLOCK');
        },
      },
      invalidateUniqueOwnersMapCache: () => {
        cacheInvalidatedCount += 1;
      },
    }),
    /REALM_PG_DEADLOCK/,
  );

  // Idempotency key NOT committed on failure, unique cache NOT invalidated, and reverse rollbacks executed!
  assert.equal(idempotencyStore.has('perm:s1:501'), false);
  assert.equal(cacheInvalidatedCount, 0);
  const undoOps = rollbackLog.filter((op) => op.startsWith('undo:'));
  assert.deepEqual(undoOps, [
    'undo:wallet:-45000',
    'undo:restore_pet:501',
    'undo:restore_dom:21',
    'undo:restore_item:13',
    'undo:re_equip_sig:12',
    'undo:restore_item:11',
  ]);

  // Retry succeeds cleanly and commits idempotency
  rollbackLog = [];
  let shrineCalls = 0;
  const okRes = await executeRealPetPermadeath('757091869183311872', failingDeployRow, { killerId: '999' }, {
    idempotencyKey: 'perm:s1:501',
    idempotencyStore,
    withGlobalUserLock: async (_id, fn) => fn(),
    publicDb: failingPublicDb,
    realmTx: {
      markHeroShrine: async (payload) => {
        shrineCalls += 1;
        return { shrineId: 'shrine_501', ...payload };
      },
    },
    invalidateUniqueOwnersMapCache: () => {
      cacheInvalidatedCount += 1;
    },
  });
  assert.equal(okRes.alreadyProcessed, false);
  assert.equal(okRes.refundedWalletLt, 45000);
  assert.deepEqual(okRes.preservedSignatureIds, [realSigId]);
  assert.deepEqual(okRes.destroyedItemIds, ['weapon_chan_than_1', 'soul_unique_1']);
  assert.deepEqual(okRes.destroyedDomainIds, ['dom_unique_1']);
  assert.equal(shrineCalls, 1);
  assert.equal(cacheInvalidatedCount, 1);
  assert.equal(idempotencyStore.has('perm:s1:501'), true);

  // Duplicate retry with same idempotencyKey performs ZERO mutations
  rollbackLog = [];
  const dupRes = await executeRealPetPermadeath('757091869183311872', failingDeployRow, { killerId: '999' }, {
    idempotencyKey: 'perm:s1:501',
    idempotencyStore,
    withGlobalUserLock: async (_id, fn) => fn(),
    publicDb: failingPublicDb,
    realmTx: {
      markHeroShrine: async () => {
        shrineCalls += 1;
      },
    },
    invalidateUniqueOwnersMapCache: () => {
      cacheInvalidatedCount += 1;
    },
  });
  assert.equal(dupRes.alreadyProcessed, true);
  assert.equal(dupRes.refundedWalletLt, 0);
  assert.deepEqual(dupRes.destroyedItemIds, []);
  assert.deepEqual(dupRes.preservedSignatureIds, []);
  assert.equal(rollbackLog.length, 0);
  assert.equal(shrineCalls, 1);
  assert.equal(cacheInvalidatedCount, 1);
});

test('PG tx paths work cleanly for Radar DM dedupe, Auto-Defense, Vassalage, and Permadeath Hero Shrine', async () => {
  const queries = [];
  let marchUpdateCount = 0;
  const mockPgTx = {
    async query(sql, params) {
      queries.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      if (/UPDATE realm\.marches/i.test(sql)) {
        marchUpdateCount += 1;
        return marchUpdateCount === 1 ? { rows: [{ march_id: 'm_pg_1' }] } : { rows: [] };
      }
      if (/UPDATE realm\.pet_deployments/i.test(sql)) {
        return { rows: [{ deployment_id: 'pd_pg_1', status: 'evacuated' }] };
      }
      if (/SELECT player_id, season_id, user_id, newbie_shield_until/i.test(sql)) {
        return { rows: [{ player_id: 's1:p_atk', user_id: 'p_atk', meta: {} }] };
      }
      if (/UPDATE realm\.players/i.test(sql)) {
        return { rows: [{ player_id: params[params.length - 1], vassal_lord_id: params[0] }] };
      }
      return { rows: [] };
    },
  };

  const radar1 = await scanRadarAndEnqueueDm(
    mockPgTx,
    { march_id: 'm_pg_1', season_id: 's1', distHexes: 120, pace_min_per_hex: 2.0, player_id: 'p_atk' },
    { citadel_id: 'cit_pg', season_id: 's1', user_id: 'p_def', center_q: 300, center_r: 500 },
  );
  assert.equal(radar1.alertQueued, true);
  // Concurrent/duplicate DB call sees 0 rows from conditional UPDATE -> alreadyWarned without duplicate INSERT
  const radar2 = await scanRadarAndEnqueueDm(
    mockPgTx,
    { march_id: 'm_pg_1', season_id: 's1', distHexes: 120, pace_min_per_hex: 2.0, player_id: 'p_atk' },
    { citadel_id: 'cit_pg', season_id: 's1', user_id: 'p_def', center_q: 300, center_r: 500 },
  );
  assert.equal(radar2.alertQueued, false);
  assert.equal(radar2.alreadyWarned, true);

  const defRes = await executeAutoDefensePolicy(
    mockPgTx,
    { citadel_id: 'cit_pg', season_id: 's1', user_id: 'p_def', level: 2, center_q: 300, center_r: 500 },
    { attackerId: 'p_atk' },
    { breakAttackerShield: true },
  );
  assert.equal(defRes.gatesClosed, true);
  assert.equal(defRes.evacuatedPets.length, 1);
  assert.equal(defRes.attackerShieldBroken, true);

  const vasRes = await applyVassalageConquest(mockPgTx, 's1:p_atk', 's1:p_def', { tributePct: 17 });
  assert.equal(vasRes.tributePct, 17);
  assert.equal(vasRes.vassal_lord_id, 's1:p_atk');

  const permPg = await executeRealPetPermadeath(
    'p_def',
    { season_id: 's1', player_id: 's1:p_def', pet_id: 808, pet_type: 'hoa_thach_nham_nham', cur_q: 310, cur_r: 505 },
    { killerId: 'p_atk' },
    {
      withGlobalUserLock: async (_id, fn) => fn(),
      publicDb: {
        fetchEquippedItems: async () => [],
        deletePetRow: async () => {},
      },
      realmTx: mockPgTx,
    },
  );
  assert.equal(permPg.shrineResult.shrineNodeId, 'shrine_s1_808');
  assert.ok(queries.some((q) => /INSERT INTO realm\.resource_nodes/i.test(q.sql)));
  assert.ok(queries.some((q) => /INSERT INTO realm\.dm_outbox/i.test(q.sql)));
});

function createMockSupabaseForPermadeath(tables, hooks = {}) {
  function applyFilters(rows, filters) {
    return rows.filter((row) => filters.every((f) => row[f.col] === f.val));
  }
  return {
    from(tableName) {
      const state = { filters: [], op: 'select', payload: null, single: false };
      const exec = async () => {
        if (hooks.onOp) {
          const override = await hooks.onOp(tableName, state.op, state.payload, state.filters);
          if (override) return override;
        }
        const rows = tables[tableName];
        if (!rows) {
          return { data: null, error: { code: 'PGRST205', message: `missing table ${tableName}` } };
        }
        if (state.op === 'select') {
          const matched = applyFilters(rows, state.filters).map((r) => ({ ...r }));
          return { data: state.single ? (matched[0] || null) : matched, error: null };
        }
        if (state.op === 'insert') {
          const items = Array.isArray(state.payload) ? state.payload : [state.payload];
          for (const item of items) rows.push({ ...item });
          return { data: items, error: null };
        }
        if (state.op === 'update') {
          const matched = applyFilters(rows, state.filters);
          for (const r of matched) Object.assign(r, state.payload);
          return { data: matched, error: null };
        }
        if (state.op === 'delete') {
          const remaining = [];
          const deleted = [];
          for (const r of rows) {
            if (state.filters.every((f) => r[f.col] === f.val)) deleted.push(r);
            else remaining.push(r);
          }
          tables[tableName] = remaining;
          return { data: deleted, error: null };
        }
        return { data: [], error: null };
      };

      const chain = {
        select() { return chain; },
        insert(payload) { state.op = 'insert'; state.payload = payload; return chain; },
        update(payload) { state.op = 'update'; state.payload = payload; return chain; },
        delete() { state.op = 'delete'; return chain; },
        eq(col, val) { state.filters.push({ col, val }); return chain; },
        is(col, val) { state.filters.push({ col, val }); return chain; },
        maybeSingle() { state.single = true; return chain; },
        then(onFulfilled, onRejected) { return exec().then(onFulfilled, onRejected); },
      };
      return chain;
    },
  };
}

test('Review Fixes #1 & #2: prod adapter handles user_domains without equipped_to_pet, livePetRow.wallet_lt, quantity>1, phap_tuong/loadouts, same-species, and checked rollbacks', async () => {
  const sigId = V26_PUBLIC_SIGNATURE_RELICS[0].item_id;
  const uid = '757091869183311872';
  const tables = {
    users: [{ user_id: uid, linh_thach: 10000 }],
    user_pets: [
      { pet_id: 701, user_id: uid, pet_type: 'bach_trach_unique', pet_name: 'Bach Trach', quantity: 1, wallet_lt: 32000, is_unique: true, is_active: true },
      { pet_id: 702, user_id: uid, pet_type: 'hoa_thach_nham_nham', pet_name: 'Nham 1', quantity: 1, wallet_lt: 5000, is_unique: false, is_active: false },
      { pet_id: 703, user_id: uid, pet_type: 'hoa_thach_nham_nham', pet_name: 'Nham 2', quantity: 1, wallet_lt: 8000, is_unique: false, is_active: false },
    ],
    user_pet_items: [
      { id: 1, user_id: uid, item_id: sigId, is_signature: true, is_unique: true, quantity: 1, equipped_to_pet: '701', slot: 'weapon' },
      { id: 2, user_id: uid, item_id: 'gem_chan_than_x', is_signature: false, is_unique: false, quantity: 2, equipped_to_pet: '701', slot: 'gem' },
      { id: 3, user_id: uid, item_id: 'soul_unique_9', is_signature: false, is_unique: true, quantity: 1, equipped_to_pet: '701', slot: 'soul' },
      { id: 4, user_id: uid, item_id: 'weapon_common_1', is_signature: false, is_unique: false, quantity: 1, equipped_to_pet: 'hoa_thach_nham_nham', slot: 'weapon' },
      { id: 5, user_id: uid, item_id: 'gem_common_2', is_signature: false, is_unique: false, quantity: 1, equipped_to_pet: '702', slot: 'gem' },
    ],
    // Production schema: NO equipped_to_pet column on user_domains!
    user_domains: [
      { id: 91, user_id: uid, entity_kind: 'domain', entity_id: 'dom_unique_prod', is_equipped: true, quantity: 1, is_unique: true },
      { id: 92, user_id: uid, entity_kind: 'sense', entity_id: 'sense_multi_prod', is_equipped: true, quantity: 2, is_unique: false },
    ],
    user_loadouts: [
      { user_id: uid, slot_index: 1, pet_id: '701', pet_type: 'bach_trach_unique', weapon_id: sigId, gem_id: 'gem_chan_than_x', soul_id: 'soul_unique_9', domain_id: 'dom_unique_prod', sense_id: 'sense_multi_prod', realm_id: null, is_initialized: true },
    ],
    user_pet_phap_tuong: [
      { user_id: uid, pet_id: 701, pet_type: 'bach_trach_unique', element: 'Thuy', tier_key: 'unique', branch_key: 'b1' },
    ],
  };

  const mockSupabase = createMockSupabaseForPermadeath(tables);
  // 1) Rollback when realmTx fails: livePetRow (NOT deployment row), quantity>1, domains, loadouts, phap_tuong, and wallet all restore!
  const deployRow701 = {
    deployment_id: 'dep_701',
    season_id: 's1',
    pet_id: 701,
    pet_type: 'bach_trach_unique',
    cur_q: 333,
    cur_r: 444,
    loadout_snapshot: { domain_id: 'dom_unique_prod', sense_id: 'sense_multi_prod' },
  };
  await assert.rejects(
    () => executeRealPetPermadeath(uid, deployRow701, { killerId: 'enemy_1' }, {
      supabase: mockSupabase,
      realmTx: { markHeroShrine: async () => { throw new Error('SHRINE_FAIL'); } },
    }),
    /SHRINE_FAIL/,
  );

  // Verify exact restoration without deployment_id/cur_q pollution
  assert.equal(tables.users[0].linh_thach, 10000);
  const restored701 = tables.user_pets.find((p) => p.pet_id === 701);
  assert.ok(restored701);
  assert.equal(restored701.wallet_lt, 32000);
  assert.equal(restored701.deployment_id, undefined);
  assert.equal(restored701.cur_q, undefined);
  assert.equal(tables.user_pet_items.find((i) => i.id === 1).equipped_to_pet, '701');
  assert.equal(tables.user_pet_items.find((i) => i.id === 2).quantity, 2);
  assert.equal(tables.user_pet_items.find((i) => i.id === 2).equipped_to_pet, '701');
  assert.equal(tables.user_pet_items.find((i) => i.id === 3).item_id, 'soul_unique_9');
  assert.equal(tables.user_domains.find((d) => d.id === 91).entity_id, 'dom_unique_prod');
  assert.equal(tables.user_domains.find((d) => d.id === 92).quantity, 2);
  assert.equal(tables.user_domains.find((d) => d.id === 92).is_equipped, true);
  assert.equal(tables.user_loadouts[0].pet_id, '701');
  assert.equal(tables.user_loadouts[0].domain_id, 'dom_unique_prod');
  assert.equal(tables.user_pet_phap_tuong.length, 1);

  // 2) Success execution via buildDefaultPublicDbAdapter (no pet_wallet_lt on deployRow, reads livePetRow.wallet_lt = 32000!)
  let uniqueCacheCleared = 0;
  const ok701 = await executeRealPetPermadeath(uid, deployRow701, { killerId: 'enemy_1' }, {
    supabase: mockSupabase,
    realmTx: { markHeroShrine: async (p) => ({ ok: true, ...p }) },
    invalidateUniqueOwnersMapCache: () => { uniqueCacheCleared += 1; },
  });
  assert.equal(ok701.refundedWalletLt, 32000);
  assert.equal(tables.users[0].linh_thach, 42000);
  assert.deepEqual(ok701.preservedSignatureIds, [sigId]);
  assert.deepEqual(ok701.destroyedItemIds, ['gem_chan_than_x', 'soul_unique_9']);
  assert.deepEqual([...ok701.destroyedDomainIds].sort(), ['dom_unique_prod', 'sense_multi_prod']);
  assert.equal(uniqueCacheCleared, 1);
  assert.equal(tables.user_pets.some((p) => p.pet_id === 701), false);
  assert.equal(tables.user_pet_items.find((i) => i.id === 2).quantity, 1); // decremented 2 -> 1
  assert.equal(tables.user_pet_items.find((i) => i.id === 2).equipped_to_pet, null);
  assert.equal(tables.user_pet_items.some((i) => i.id === 3), false);
  assert.equal(tables.user_domains.some((d) => d.id === 91), false);
  assert.equal(tables.user_domains.find((d) => d.id === 92).quantity, 1);
  assert.equal(tables.user_domains.find((d) => d.id === 92).is_equipped, false);
  assert.equal(tables.user_loadouts[0].pet_id, null);
  assert.equal(tables.user_loadouts[0].domain_id, null);
  assert.equal(tables.user_pet_phap_tuong.length, 0);

  // 3) Same-species collision: pet 702 dies while pet 703 (same pet_type) survives -> item 5 (pet_id 702) destroyed, item 4 (pet_type) stays!
  const ok702 = await executeRealPetPermadeath(uid, { season_id: 's1', pet_id: 702, pet_type: 'hoa_thach_nham_nham' }, { killerId: 'enemy_1' }, {
    supabase: mockSupabase,
    realmTx: { markHeroShrine: async () => ({ ok: true }) },
  });
  assert.deepEqual(ok702.destroyedItemIds, ['gem_common_2']);
  assert.equal(tables.user_pet_items.some((i) => i.id === 4), true); // surviving copy keeps species-tagged item

  // 4) Stacked pet quantity > 1 decrements 2 -> 1 without wiping wallet_lt, and checked rollback captures Supabase errors
  tables.user_pets.push({ pet_id: 704, user_id: uid, pet_type: 'tieu_ho_common', quantity: 2, wallet_lt: 9999, is_unique: false, is_active: true });
  const failingRbSupabase = createMockSupabaseForPermadeath(tables, {
    onOp: async (tbl, op) => {
      if (tbl === 'user_pets' && op === 'update' && tables.user_pets.find((p) => p.pet_id === 704)?.quantity === 1) {
        return { data: null, error: { message: 'RESTORE_PET_DB_ERROR' } };
      }
      return null;
    },
  });
  let caughtErr = null;
  try {
    await executeRealPetPermadeath(uid, { season_id: 's1', pet_id: 704, pet_type: 'tieu_ho_common' }, {}, {
      supabase: failingRbSupabase,
      realmTx: { markHeroShrine: async () => { throw new Error('FORCE_RB_CHECK'); } },
    });
  } catch (err) {
    caughtErr = err;
  }
  assert.ok(caughtErr);
  assert.match(caughtErr.message, /FORCE_RB_CHECK/);
  assert.ok(Array.isArray(caughtErr.rollbackErrors));
  assert.match(caughtErr.rollbackErrors[0].message, /RESTORE_PET_DB_ERROR/);
  // Also verify stacked pet succeeds cleanly without refunding wallet_lt while row still exists
  tables.user_pets.find((p) => p.pet_id === 704).quantity = 2;
  const stackedRes = await executeRealPetPermadeath(uid, { season_id: 's1', pet_id: 704, pet_type: 'tieu_ho_common' }, {}, {
    supabase: mockSupabase,
    realmTx: { markHeroShrine: async () => ({ ok: true }) },
  });
  assert.equal(stackedRes.refundedWalletLt, 0);
  assert.equal(tables.user_pets.find((p) => p.pet_id === 704).quantity, 1);
});

test('Review Fixes #3, #4, #5, #6, #7: DB-level idempotency, PG army_units auto-defense, combat equipment+initialMaxHp, radar edge cases, and real userMutex concurrency', async () => {
  // Fix 3a: Upfront PG SELECT status === 'dead' stops BEFORE touching publicDb
  let publicFetchCalled = 0;
  const deadPgTx = {
    async query(sql) {
      if (/SELECT status FROM realm\.pet_deployments/i.test(sql)) {
        return { rows: [{ status: 'dead' }] };
      }
      return { rows: [] };
    },
  };
  const dbIdemRes = await executeRealPetPermadeath('u_db_idem', { season_id: 's1', pet_id: 901 }, {}, {
    publicDb: {
      fetchEquippedItems: async () => { publicFetchCalled += 1; return []; },
      deletePetRow: async () => { publicFetchCalled += 1; },
    },
    realmTx: deadPgTx,
  });
  assert.equal(dbIdemRes.alreadyProcessed, true);
  assert.equal(publicFetchCalled, 0);

  // Fix 3b: Race conflict on UPDATE ... WHERE status <> 'dead' triggers full publicDb rollback
  let rolledBackItem = false;
  let rolledBackPet = false;
  let updateAttempted = false;
  const racePgTx = {
    async query(sql) {
      if (/SELECT status FROM realm\.pet_deployments/i.test(sql)) {
        return { rows: [{ status: updateAttempted ? 'dead' : 'active' }] };
      }
      if (/UPDATE realm\.pet_deployments/i.test(sql)) {
        updateAttempted = true;
        return { rows: [], rowCount: 0 };
      }
      return { rows: [] };
    },
  };
  await assert.rejects(
    () => executeRealPetPermadeath('u_race', { season_id: 's1', pet_id: 902 }, {}, {
      publicDb: {
        fetchEquippedItems: async () => [{ id: 1, item_id: 'weapon_test', is_signature: false }],
        deleteOrReleaseItemRow: async () => {},
        restoreItemRow: async () => { rolledBackItem = true; },
        deletePetRow: async () => {},
        restorePetRow: async () => { rolledBackPet = true; },
      },
      realmTx: racePgTx,
    }),
    /PERMADEATH_ALREADY_APPLIED/,
  );
  assert.equal(rolledBackItem, true);
  assert.equal(rolledBackPet, true);

  // Fix 4: PG executeAutoDefensePolicy queries realm.army_units (shield > archer > infantry, excludes worker) & respects buildings_json.auto_evacuate_pets
  let petEvacUpdateCount = 0;
  const pgAutoDefTx = {
    async query(sql) {
      if (/FROM realm\.army_units/i.test(sql)) {
        return {
          rows: [
            { unit_stack_id: 'u_wrk', unit_type: 'worker', count: 50, train_level: 0 },
            { unit_stack_id: 'u_inf', unit_type: 'infantry', count: 120, train_level: 2 },
            { unit_stack_id: 'u_arc', unit_type: 'archer', count: 80, train_level: 1 },
            { unit_stack_id: 'u_shd', unit_type: 'shield', count: 90, train_level: 3 },
          ],
        };
      }
      if (/UPDATE realm\.pet_deployments/i.test(sql)) {
        petEvacUpdateCount += 1;
      }
      return { rows: [] };
    },
  };
  const pgDef = await executeAutoDefensePolicy(
    pgAutoDefTx,
    {
      citadel_id: 'cit_army',
      season_id: 's1',
      user_id: 'u_def',
      level: 1, // cap 200
      center_q: 300,
      center_r: 500,
      buildings_json: { auto_evacuate_pets: false },
    },
    {},
  );
  assert.equal(pgDef.recalledCount, 200);
  assert.deepEqual(
    pgDef.recalledStacks.map((s) => [s.unitType, s.count]),
    [['shield', 90], ['archer', 80], ['infantry', 30]],
  );
  assert.equal(petEvacUpdateCount, 0);

  // Fix 5: resolvePetVsPetRealBattle forwards `equipment` (not just `equip`) and scales `initialMaxHp`
  const noGear = await resolvePetVsPetRealBattle(
    { user_id: 'g1', username: 'G1', pet_type: 'hoa_thach_nham_nham', level: 10, atk: 500, def: 400, spd: 300 },
    { user_id: 'g2', username: 'G2', pet_type: 'hoa_thach_nham_nham', level: 10, atk: 500, def: 400, spd: 300 },
    0,
    { simulateBattle: async (a, d) => ({ a, d }) },
  );
  const withGear = await resolvePetVsPetRealBattle(
    {
      user_id: 'g1',
      username: 'G1',
      pet_type: 'hoa_thach_nham_nham',
      level: 10,
      atk: 500,
      def: 400,
      spd: 300,
      equipment: { weapon: { item_id: 'weapon_common_1', bonus_atk: 250, bonus_hp: 1000 } },
    },
    { user_id: 'g2', username: 'G2', pet_type: 'hoa_thach_nham_nham', level: 10, atk: 500, def: 400, spd: 300 },
    0,
    { simulateBattle: async (a, d) => ({ a, d }) },
  );
  assert.ok(withGear.attackerUnit.atk > noGear.attackerUnit.atk);

  const precompiledInit = await resolvePetVsPetRealBattle(
    { petName: 'Pre', atk: 1000, def: 800, spd: 500, maxHp: 10000, initialMaxHp: 10000, currentHp: 10000 },
    { petName: 'Opp', atk: 1000, def: 800, spd: 500, maxHp: 10000, initialMaxHp: 10000, currentHp: 10000 },
    20,
    { simulateBattle: async (a) => ({ a }) },
  );
  assert.equal(precompiledInit.attackerUnit.maxHp, 8000);
  assert.equal(precompiledInit.attackerUnit.initialMaxHp, 8000);

  // Fix 6: scanRadarAndEnqueueDm rejects negative distance & supports force: true timestamped outbox in PG
  const negDist = await scanRadarAndEnqueueDm({}, { distHexes: -5 }, { user_id: 'u1', radar_radius: 120 });
  assert.equal(negDist.alertQueued, false);
  assert.equal(negDist.outOfRange, true);
  assert.equal(negDist.invalidDistance, true);

  const forcedInserts = [];
  const forcedPg = {
    async query(sql, params) {
      if (/UPDATE realm\.marches/i.test(sql)) return { rows: [{ march_id: 'm_force' }] };
      if (/INSERT INTO realm\.dm_outbox/i.test(sql)) forcedInserts.push({ sql, params });
      return { rows: [] };
    },
  };
  const forceNow = Date.UTC(2026, 11, 14, 16, 0, 0);
  const forcedAlert = await scanRadarAndEnqueueDm(
    forcedPg,
    { march_id: 'm_force', season_id: 's1', distHexes: 120, early_warned_at: '2026-12-14T15:00:00Z' },
    { user_id: 'u1', radar_radius: 120 },
    forceNow,
    { force: true },
  );
  assert.equal(forcedAlert.alertQueued, true);
  assert.equal(forcedAlert.outboxId, `dm_radar_s1_m_force_${forceNow}`);
  assert.match(forcedInserts[0].sql, /ON CONFLICT \(outbox_id\) DO UPDATE/i);

  // Fix 7: Real withGlobalUserLock serialization under concurrent calls (NO mock lock!)
  const sharedIdem = new Set();
  let lockExecutions = 0;
  let concurrentOverlap = false;
  let activeInCritical = 0;
  const realMutexPublicDb = {
    async fetchEquippedItems() {
      activeInCritical += 1;
      if (activeInCritical > 1) concurrentOverlap = true;
      await new Promise((r) => setTimeout(r, 20));
      activeInCritical -= 1;
      return [];
    },
    async deletePetRow() {
      lockExecutions += 1;
    },
  };
  const deployConcurrent = { season_id: 's1', pet_id: 950, pet_type: 'hoa_thach_nham_nham', pet_wallet_lt: 1500 };
  const [c1, c2] = await Promise.all([
    executeRealPetPermadeath('757091869183311899', deployConcurrent, {}, {
      idempotencyStore: sharedIdem,
      publicDb: realMutexPublicDb,
      realmTx: { markHeroShrine: async () => ({ ok: true }) },
    }),
    executeRealPetPermadeath('757091869183311899', deployConcurrent, {}, {
      idempotencyStore: sharedIdem,
      publicDb: realMutexPublicDb,
      realmTx: { markHeroShrine: async () => ({ ok: true }) },
    }),
  ]);
  assert.equal(concurrentOverlap, false);
  assert.equal(lockExecutions, 1);
  assert.equal([c1.alreadyProcessed, c2.alreadyProcessed].filter(Boolean).length, 1);
  assert.equal(c1.refundedWalletLt + c2.refundedWalletLt, 1500);
});

test('Neon XHigh Fixes #1-#7: 5-pet gear resolution, active duplicate bypass block, missing-pet/deployment safety, atomic cleanupPetRelations, 0-HP retreat, cache invalidation & string fatigue', async () => {
  const sigId = V26_PUBLIC_SIGNATURE_RELICS[0].item_id;
  const uid = '757091869183311888';

  // 1a. Non-active deployed Pet (#2..#5) resolves items via loadout_snapshot + user_loadouts
  const tablesMulti = {
    users: [{ user_id: uid, linh_thach: 5000 }],
    user_pets: [
      { pet_id: 1001, user_id: uid, pet_type: 'hoa_thach_nham_nham', quantity: 1, wallet_lt: 1000, is_active: true },
      { pet_id: 1002, user_id: uid, pet_type: 'bach_trach_unique', quantity: 1, wallet_lt: 7000, is_unique: true, is_active: false },
    ],
    user_pet_items: [
      // Production: active pet #1001 item has equipped_to_pet = pet_type, non-active #1002 items have equipped_to_pet = null (stored in loadout_snapshot/user_loadouts)
      { id: 101, user_id: uid, item_id: 'weapon_common_active', is_signature: false, is_unique: false, quantity: 1, equipped_to_pet: 'hoa_thach_nham_nham', slot: 'weapon' },
      { id: 102, user_id: uid, item_id: 'weapon_chan_than_p2', is_signature: false, is_unique: false, quantity: 1, equipped_to_pet: null, slot: null },
      { id: 103, user_id: uid, item_id: 'gem_unique_p2', is_signature: false, is_unique: true, quantity: 1, equipped_to_pet: null, slot: null },
      { id: 104, user_id: uid, item_id: sigId, is_signature: true, is_unique: true, quantity: 1, equipped_to_pet: null, slot: null },
      { id: 105, user_id: uid, item_id: 'soul_qty2_shared', is_signature: false, is_unique: false, quantity: 2, equipped_to_pet: null, slot: null },
    ],
    user_domains: [
      { id: 201, user_id: uid, entity_kind: 'domain', entity_id: 'dom_qty2_shared', is_equipped: false, quantity: 2, is_unique: false },
    ],
    user_loadouts: [
      { user_id: uid, slot_index: 1, pet_id: '1001', pet_type: 'hoa_thach_nham_nham', weapon_id: 'weapon_common_active', gem_id: null, soul_id: 'soul_qty2_shared', domain_id: 'dom_qty2_shared', sense_id: null, realm_id: null },
      { user_id: uid, slot_index: 2, pet_id: '1002', pet_type: 'bach_trach_unique', weapon_id: 'weapon_chan_than_p2', gem_id: 'gem_unique_p2', soul_id: 'soul_qty2_shared', domain_id: 'dom_qty2_shared', sense_id: null, realm_id: null },
    ],
    user_pet_phap_tuong: [
      { user_id: uid, pet_id: 1002, pet_type: 'bach_trach_unique', element: 'Thuy', tier_key: 'unique', branch_key: 'b1' },
    ],
  };

  let invCacheClearedFor = null;
  const mockSbMulti = createMockSupabaseForPermadeath(tablesMulti);
  const resP2 = await executeRealPetPermadeath(
    uid,
    {
      season_id: 's1',
      pet_id: 1002,
      pet_type: 'bach_trach_unique',
      loadout_snapshot: {
        weapon_id: 'weapon_chan_than_p2',
        gem_id: 'gem_unique_p2',
        soul: { id: 105, item_id: 'soul_qty2_shared' },
        items: [sigId],
        domain: 'dom_qty2_shared',
      },
    },
    { killerId: 'enemy_x' },
    {
      supabase: mockSbMulti,
      realmTx: { markHeroShrine: async () => ({ ok: true }) },
      invalidateInventoryCache: (u) => { invCacheClearedFor = u; },
    },
  );
  assert.deepEqual([...resP2.destroyedItemIds].sort(), ['gem_unique_p2', 'soul_qty2_shared', 'weapon_chan_than_p2']);
  assert.deepEqual(resP2.preservedSignatureIds, [sigId]);
  assert.deepEqual(resP2.destroyedDomainIds, ['dom_qty2_shared']);
  assert.equal(resP2.refundedWalletLt, 7000);
  assert.equal(invCacheClearedFor, uid);
  // Active Pet #1001's slot 1 MUST keep soul_qty2_shared & dom_qty2_shared because quantity was 2 -> 1 (not exhausted)!
  assert.equal(tablesMulti.user_loadouts[0].soul_id, 'soul_qty2_shared');
  assert.equal(tablesMulti.user_loadouts[0].domain_id, 'dom_qty2_shared');
  // Dying Pet #1002's slot 2 MUST be cleared!
  assert.equal(tablesMulti.user_loadouts[1].pet_id, null);
  assert.equal(tablesMulti.user_loadouts[1].soul_id, null);
  assert.equal(tablesMulti.user_loadouts[1].domain_id, null);

  // 1b. Active Pet with equipped_to_pet = pet_type CANNOT evade permadeath by keeping a Lv.1 duplicate of same species!
  const dupBypassTables = {
    users: [{ user_id: uid, linh_thach: 0 }],
    user_pets: [
      { pet_id: 2001, user_id: uid, pet_type: 'cuu_thien_loi_phuong', quantity: 1, wallet_lt: 2000, is_active: true },
      { pet_id: 2002, user_id: uid, pet_type: 'cuu_thien_loi_phuong', quantity: 1, wallet_lt: 0, is_active: false }, // Lv.1 duplicate!
    ],
    user_pet_items: [
      { id: 301, user_id: uid, item_id: 'weapon_chan_than_active', is_signature: false, is_unique: false, quantity: 1, equipped_to_pet: 'cuu_thien_loi_phuong', slot: 'weapon' },
      { id: 302, user_id: uid, item_id: 'gem_unique_active', is_signature: false, is_unique: true, quantity: 1, equipped_to_pet: 'cuu_thien_loi_phuong', slot: 'gem' },
    ],
    user_domains: [],
    user_loadouts: [],
    user_pet_phap_tuong: [],
  };
  const dupActiveRes = await executeRealPetPermadeath(
    uid,
    { season_id: 's1', pet_id: 2001, pet_type: 'cuu_thien_loi_phuong' },
    {},
    {
      supabase: createMockSupabaseForPermadeath(dupBypassTables),
      realmTx: { markHeroShrine: async () => ({ ok: true }) },
    },
  );
  assert.deepEqual([...dupActiveRes.destroyedItemIds].sort(), ['gem_unique_active', 'weapon_chan_than_active']);
  assert.equal(dupBypassTables.user_pet_items.length, 0);

  // 2a. Missing livePetRow with hasPetLookup => walletLt=0 (no double-refund) and restorePetRow NOT called with petDeployRow!
  let restorePetCalled = false;
  let deletePetCalled = false;
  const missingPetRes = await executeRealPetPermadeath(
    uid,
    { season_id: 's1', pet_id: 3001, pet_type: 'hoa_thach_nham_nham', pet_wallet_lt: 55000 },
    {},
    {
      publicDb: {
        fetchPetRow: async () => null,
        fetchEquippedItems: async () => [],
        deletePetRow: async () => { deletePetCalled = true; },
        restorePetRow: async () => { restorePetCalled = true; },
      },
      realmTx: { markHeroShrine: async () => ({ ok: true }) },
    },
  );
  assert.equal(missingPetRes.refundedWalletLt, 0);
  assert.equal(deletePetCalled, false);
  await assert.rejects(
    () => executeRealPetPermadeath(
      uid,
      { season_id: 's1', pet_id: 3001, pet_type: 'hoa_thach_nham_nham', pet_wallet_lt: 55000 },
      {},
      {
        publicDb: {
          fetchPetRow: async () => null,
          fetchEquippedItems: async () => [],
          deletePetRow: async () => { deletePetCalled = true; },
          restorePetRow: async () => { restorePetCalled = true; },
        },
        realmTx: { markHeroShrine: async () => { throw new Error('FAIL_AFTER_MISSING'); } },
      },
    ),
    /FAIL_AFTER_MISSING/,
  );
  assert.equal(restorePetCalled, false);

  // 2b. PG applyRealmPermadeathPg throws PET_DEPLOYMENT_NOT_FOUND when deployment row is missing
  const missingDeployPg = {
    async query(sql) {
      if (/SELECT status FROM realm\.pet_deployments/i.test(sql)) return { rows: [] };
      if (/UPDATE realm\.pet_deployments/i.test(sql)) return { rows: [], rowCount: 0 };
      return { rows: [] };
    },
  };
  let rolledBackMissingDep = false;
  await assert.rejects(
    () => executeRealPetPermadeath(
      uid,
      { season_id: 's1', pet_id: 3002, pet_type: 'hoa_thach_nham_nham', pet_wallet_lt: 1000 },
      {},
      {
        publicDb: {
          fetchEquippedItems: async () => [{ id: 1, item_id: 'w_tmp', is_signature: false }],
          deleteOrReleaseItemRow: async () => {},
          restoreItemRow: async () => { rolledBackMissingDep = true; },
          deletePetRow: async () => {},
          restorePetRow: async () => {},
        },
        realmTx: missingDeployPg,
      },
    ),
    /PET_DEPLOYMENT_NOT_FOUND/,
  );
  assert.equal(rolledBackMissingDep, true);

  // 3. Partial failure mid-cleanupPetRelations unwinds user_pet_phap_tuong AND earlier user_loadouts slots!
  const relFailTables = {
    users: [{ user_id: uid, linh_thach: 0 }],
    user_pets: [
      { pet_id: 4001, user_id: uid, pet_type: 'bach_trach_unique', quantity: 1, wallet_lt: 1000, is_active: false },
    ],
    user_pet_items: [],
    user_domains: [],
    user_loadouts: [
      { user_id: uid, slot_index: 1, pet_id: '4001', pet_type: 'bach_trach_unique', weapon_id: null, gem_id: null, soul_id: null, domain_id: null, sense_id: null, realm_id: null },
      { user_id: uid, slot_index: 2, pet_id: '4001', pet_type: 'bach_trach_unique', weapon_id: null, gem_id: null, soul_id: null, domain_id: null, sense_id: null, realm_id: null },
    ],
    user_pet_phap_tuong: [
      { user_id: uid, pet_id: 4001, pet_type: 'bach_trach_unique', element: 'Thuy', tier_key: 'unique', branch_key: 'b1' },
    ],
  };
  let loadoutUpdateAttempts = 0;
  const relFailSb = createMockSupabaseForPermadeath(relFailTables, {
    onOp: async (tbl, op) => {
      if (tbl === 'user_loadouts' && op === 'update') {
        loadoutUpdateAttempts += 1;
        // Succeed slot 1 update, fail slot 2 update -> must roll back slot 1 AND phap_tuong!
        if (loadoutUpdateAttempts === 2) {
          return { data: null, error: { message: 'LOADOUT_SLOT2_BOOM' } };
        }
      }
      return null;
    },
  });
  await assert.rejects(
    () => executeRealPetPermadeath(
      uid,
      { season_id: 's1', pet_id: 4001, pet_type: 'bach_trach_unique' },
      {},
      { supabase: relFailSb, realmTx: { markHeroShrine: async () => ({ ok: true }) } },
    ),
    /LOADOUT_SLOT2_BOOM/,
  );
  assert.equal(relFailTables.user_pet_phap_tuong.length, 1);
  assert.equal(relFailTables.user_loadouts[0].pet_id, '4001');
  assert.equal(relFailTables.user_loadouts[1].pet_id, '4001');

  // 4. Lethal 0 HP Pet never triggers auto-retreat in skirmish or triggerPetAutoRetreat (even with manual: true)
  const lethalSkirmish = resolvePetVsArmySkirmish(
    { rarityKey: 'mythic', hp_pct: 50, auto_retreat_pct: 25 },
    { type: 'infantry', count: 500, atk: 100, def: 100 },
    { encirclementAngles: 4 },
  );
  assert.equal(lethalSkirmish.remainingHpPct, 0);
  assert.equal(lethalSkirmish.isLethal, true);
  assert.equal(lethalSkirmish.shouldAutoRetreat, false);

  const zeroHpRetreat = triggerPetAutoRetreat(
    { current_hp_pct: 0, current_q: 300, current_r: 500, home_q: 310, home_r: 500 },
    Date.now(),
    { manual: true },
  );
  assert.equal(zeroHpRetreat.retreating, false);
  assert.equal(zeroHpRetreat.isDead, true);

  // 6. resolvePetVsPetRealBattle string userId compiles & scales fatigue when compiler provided, and rejects if uncompilable with fatigue > 0
  const strFatigueRes = await resolvePetVsPetRealBattle(
    'user_str_a',
    'user_str_b',
    25,
    {
      compileCombatant: async (id, role) => ({
        id,
        name: id,
        petName: `Pet_${role}`,
        petType: 'hoa_thach_nham_nham',
        atk: 1000,
        def: 800,
        spd: 400,
        maxHp: 10000,
        initialMaxHp: 10000,
        currentHp: 10000,
      }),
      simulateBattle: async (a, d) => ({ a, d }),
    },
  );
  assert.equal(strFatigueRes.appliedFatiguePct, 25);
  assert.equal(strFatigueRes.attackerUnit.atk, 750);
  assert.equal(strFatigueRes.attackerUnit.maxHp, 7500);
  assert.equal(strFatigueRes.defenderUnit.atk, 1000);

  await assert.rejects(
    () => resolvePetVsPetRealBattle('user_str_a', 'user_str_b', 25, {
      supabase: null,
      simulateBattle: async () => ({ ok: true }),
    }),
    /UNCOMPILABLE_COMBATANT_FOR_FATIGUE/,
  );
});

test('Fix Round 3: multi-pet slot isolation, active gear survival on qty>1 inactive death, and active qty=1 protection', async () => {
  const uid = '757091869183311777';

  // 1. Active Pet #2001 (same_fox) dies while surviving Pet #2002 (same_fox) has Slot 2 (pet_id: '2002')
  //    -> #2001 gear destroyed, #2002 Slot 2 gear & domain 100% untouched!
  const sameSpeciesSlotTables = {
    users: [{ user_id: uid, linh_thach: 0 }],
    user_pets: [
      { pet_id: 2001, user_id: uid, pet_type: 'same_fox', quantity: 1, wallet_lt: 500, is_active: true },
      { pet_id: 2002, user_id: uid, pet_type: 'same_fox', quantity: 1, wallet_lt: 0, is_active: false },
    ],
    user_pet_items: [
      { id: 501, user_id: uid, item_id: 'weapon_active_fox', is_signature: false, is_unique: false, quantity: 1, equipped_to_pet: 'same_fox', slot: 'weapon' },
      { id: 502, user_id: uid, item_id: 'weapon_slot2_unique', is_signature: false, is_unique: true, quantity: 1, equipped_to_pet: null, slot: null },
    ],
    user_domains: [
      { id: 601, user_id: uid, entity_kind: 'domain', entity_id: 'dom_active_fox', is_equipped: true, quantity: 1, is_unique: false },
      { id: 602, user_id: uid, entity_kind: 'domain', entity_id: 'dom_slot2_unique', is_equipped: false, quantity: 1, is_unique: true },
    ],
    user_loadouts: [
      { user_id: uid, slot_index: 1, pet_id: '2001', pet_type: 'same_fox', weapon_id: 'weapon_active_fox', gem_id: null, soul_id: null, domain_id: 'dom_active_fox', sense_id: null, realm_id: null },
      { user_id: uid, slot_index: 2, pet_id: '2002', pet_type: 'same_fox', weapon_id: 'weapon_slot2_unique', gem_id: null, soul_id: null, domain_id: 'dom_slot2_unique', sense_id: null, realm_id: null },
    ],
    user_pet_phap_tuong: [],
  };

  const res2001 = await executeRealPetPermadeath(
    uid,
    { season_id: 's1', pet_id: 2001, pet_type: 'same_fox' },
    {},
    {
      supabase: createMockSupabaseForPermadeath(sameSpeciesSlotTables),
      realmTx: { markHeroShrine: async () => ({ ok: true }) },
    },
  );
  assert.deepEqual(res2001.destroyedItemIds, ['weapon_active_fox']);
  assert.deepEqual(res2001.destroyedDomainIds, ['dom_active_fox']);
  assert.equal(sameSpeciesSlotTables.user_pet_items.some((i) => i.item_id === 'weapon_slot2_unique'), true);
  assert.equal(sameSpeciesSlotTables.user_domains.some((d) => d.entity_id === 'dom_slot2_unique'), true);
  assert.equal(sameSpeciesSlotTables.user_loadouts[1].pet_id, '2002');
  assert.equal(sameSpeciesSlotTables.user_loadouts[1].weapon_id, 'weapon_slot2_unique');
  assert.equal(sameSpeciesSlotTables.user_loadouts[1].domain_id, 'dom_slot2_unique');

  // 2. Inactive Pet #2002 (same_fox) carries qty: 2 shared soul + qty: 2 domain while surviving Active Pet #2001
  //    has equipped_to_pet: 'same_fox', slot: 'soul' and is_equipped: true -> qty decrements 2 -> 1 AND active Pet keeps gear!
  const sharedQty2Tables = {
    users: [{ user_id: uid, linh_thach: 0 }],
    user_pets: [
      { pet_id: 2001, user_id: uid, pet_type: 'same_fox', quantity: 1, wallet_lt: 0, is_active: true },
      { pet_id: 2002, user_id: uid, pet_type: 'same_fox', quantity: 1, wallet_lt: 900, is_active: false },
    ],
    user_pet_items: [
      { id: 701, user_id: uid, item_id: 'soul_shared_qty2', is_signature: false, is_unique: false, quantity: 2, equipped_to_pet: 'same_fox', slot: 'soul' },
    ],
    user_domains: [
      { id: 801, user_id: uid, entity_kind: 'domain', entity_id: 'dom_shared_qty2', is_equipped: true, quantity: 2, is_unique: false },
    ],
    user_loadouts: [
      { user_id: uid, slot_index: 1, pet_id: '2001', pet_type: 'same_fox', weapon_id: null, gem_id: null, soul_id: 'soul_shared_qty2', domain_id: 'dom_shared_qty2', sense_id: null, realm_id: null },
      { user_id: uid, slot_index: 2, pet_id: '2002', pet_type: 'same_fox', weapon_id: null, gem_id: null, soul_id: 'soul_shared_qty2', domain_id: 'dom_shared_qty2', sense_id: null, realm_id: null },
    ],
    user_pet_phap_tuong: [],
  };

  const res2002 = await executeRealPetPermadeath(
    uid,
    {
      season_id: 's1',
      pet_id: 2002,
      pet_type: 'same_fox',
      loadout_snapshot: { equip: { soul: 'soul_shared_qty2' }, domainLoadout: { domain: 'dom_shared_qty2' } },
    },
    {},
    {
      supabase: createMockSupabaseForPermadeath(sharedQty2Tables),
      realmTx: { markHeroShrine: async () => ({ ok: true }) },
    },
  );
  assert.deepEqual(res2002.destroyedItemIds, ['soul_shared_qty2']);
  assert.deepEqual(res2002.destroyedDomainIds, ['dom_shared_qty2']);
  const survivingSoul = sharedQty2Tables.user_pet_items.find((i) => i.id === 701);
  assert.equal(survivingSoul.quantity, 1);
  assert.equal(survivingSoul.equipped_to_pet, 'same_fox');
  assert.equal(survivingSoul.slot, 'soul');
  const survivingDom = sharedQty2Tables.user_domains.find((d) => d.id === 801);
  assert.equal(survivingDom.quantity, 1);
  assert.equal(survivingDom.is_equipped, true);
  assert.equal(sharedQty2Tables.user_loadouts[0].soul_id, 'soul_shared_qty2');
  assert.equal(sharedQty2Tables.user_loadouts[1].pet_id, null);

  // 3. Inactive Pet #1002 (other_fox, loadout_snapshot: {}) whose Discord user_loadouts shares qty: 1 weapon
  //    AND sole qty: 1 is_equipped: true 1/1 Unique domain actively equipped on surviving Active Pet #1001
  //    -> #1001's sole weapon, sole 1/1 Unique domain, AND Slot 1 loadout remain 100% intact!
  const activeSoleProtectionTables = {
    users: [{ user_id: uid, linh_thach: 0 }],
    user_pets: [
      { pet_id: 1001, user_id: uid, pet_type: 'active_fox', quantity: 1, wallet_lt: 0, is_active: true },
      { pet_id: 1002, user_id: uid, pet_type: 'other_fox', quantity: 1, wallet_lt: 400, is_active: false },
    ],
    user_pet_items: [
      { id: 901, user_id: uid, item_id: 'weapon_sole_active', is_signature: false, is_unique: false, quantity: 1, equipped_to_pet: 'active_fox', slot: 'weapon' },
      { id: 902, user_id: uid, item_id: 'gem_inactive_own', is_signature: false, is_unique: false, quantity: 1, equipped_to_pet: '1002', slot: 'gem' },
    ],
    user_domains: [
      { id: 911, user_id: uid, entity_kind: 'domain', entity_id: 'dom_sole_active_unique', is_equipped: true, quantity: 1, is_unique: true },
      { id: 912, user_id: uid, entity_kind: 'sense', entity_id: 'sense_inactive_own', is_equipped: false, quantity: 1, is_unique: false },
    ],
    user_loadouts: [
      { user_id: uid, slot_index: 1, pet_id: '1001', pet_type: 'active_fox', weapon_id: 'weapon_sole_active', gem_id: null, soul_id: null, domain_id: 'dom_sole_active_unique', sense_id: null, realm_id: null },
      { user_id: uid, slot_index: 2, pet_id: '1002', pet_type: 'other_fox', weapon_id: 'weapon_sole_active', gem_id: 'gem_inactive_own', soul_id: null, domain_id: 'dom_sole_active_unique', sense_id: 'sense_inactive_own', realm_id: null },
    ],
    user_pet_phap_tuong: [],
  };

  let uniqueCacheHits1002 = 0;
  const res1002 = await executeRealPetPermadeath(
    uid,
    { season_id: 's1', pet_id: 1002, pet_type: 'other_fox', loadout_snapshot: {} },
    {},
    {
      supabase: createMockSupabaseForPermadeath(activeSoleProtectionTables),
      realmTx: { markHeroShrine: async () => ({ ok: true }) },
      invalidateUniqueOwnersMapCache: () => { uniqueCacheHits1002 += 1; },
    },
  );
  assert.deepEqual(res1002.destroyedItemIds, ['gem_inactive_own']);
  assert.deepEqual(res1002.destroyedDomainIds, ['sense_inactive_own']);
  assert.equal(uniqueCacheHits1002, 0);
  const soleActiveWeapon = activeSoleProtectionTables.user_pet_items.find((i) => i.id === 901);
  assert.ok(soleActiveWeapon);
  assert.equal(soleActiveWeapon.equipped_to_pet, 'active_fox');
  const soleActiveDomain = activeSoleProtectionTables.user_domains.find((d) => d.id === 911);
  assert.ok(soleActiveDomain);
  assert.equal(soleActiveDomain.is_equipped, true);
  assert.equal(soleActiveDomain.quantity, 1);
  assert.equal(activeSoleProtectionTables.user_domains.some((d) => d.id === 912), false);
  assert.equal(activeSoleProtectionTables.user_loadouts[0].weapon_id, 'weapon_sole_active');
  assert.equal(activeSoleProtectionTables.user_loadouts[0].domain_id, 'dom_sole_active_unique');
  assert.equal(activeSoleProtectionTables.user_loadouts[1].pet_id, null);
  assert.equal(activeSoleProtectionTables.user_loadouts[1].sense_id, null);
});

test('Fix Round 4: explicit snapshot domain guard, legacy sole-domain pinning protection, and shared qty>1 signature active preservation', async () => {
  const sigId = V26_PUBLIC_SIGNATURE_RELICS[0].item_id;
  const uid = '757091869183311778';

  // 1. Inactive Pet #1002 deploying with explicit loadout_snapshot: { domain_id: null }
  //    MUST NOT union user_loadouts Slot 2's domain (even when is_equipped: false)!
  const explicitNullSnapTables = {
    users: [{ user_id: uid, linh_thach: 0 }],
    user_pets: [
      { pet_id: 1001, user_id: uid, pet_type: 'active_fox', quantity: 1, wallet_lt: 0, is_active: true },
      { pet_id: 1002, user_id: uid, pet_type: 'other_fox', quantity: 1, wallet_lt: 300, is_active: false },
    ],
    user_pet_items: [],
    user_domains: [
      { id: 921, user_id: uid, entity_kind: 'domain', entity_id: 'dom_slot2_unequipped', is_equipped: false, quantity: 1, is_unique: false },
      { id: 922, user_id: uid, entity_kind: 'realm', entity_id: 'realm_slot2_unequipped', is_equipped: false, quantity: 1, is_unique: true },
    ],
    user_loadouts: [
      { user_id: uid, slot_index: 2, pet_id: '1002', pet_type: 'other_fox', weapon_id: null, gem_id: null, soul_id: null, domain_id: 'dom_slot2_unequipped', sense_id: null, realm_id: 'realm_slot2_unequipped' },
    ],
    user_pet_phap_tuong: [],
  };

  const resExplicitNull = await executeRealPetPermadeath(
    uid,
    { season_id: 's1', pet_id: 1002, pet_type: 'other_fox', loadout_snapshot: { domain_id: null } },
    {},
    {
      supabase: createMockSupabaseForPermadeath(explicitNullSnapTables),
      realmTx: { markHeroShrine: async () => ({ ok: true }) },
    },
  );
  assert.deepEqual(resExplicitNull.destroyedDomainIds, []);
  assert.equal(explicitNullSnapTables.user_domains.length, 2);
  assert.equal(explicitNullSnapTables.user_loadouts[0].pet_id, null);

  // 2. Legacy equipped_to_pet pinned sole domains on another numeric pet_id or surviving active species are skipped,
  //    while a sole domain pinned to dying Pet #1002 itself IS destroyed.
  const legacyPinnedTables = {
    users: [{ user_id: uid, linh_thach: 0 }],
    user_pets: [
      { pet_id: 1001, user_id: uid, pet_type: 'active_fox', quantity: 1, wallet_lt: 0, is_active: true },
      { pet_id: 1002, user_id: uid, pet_type: 'other_fox', quantity: 1, wallet_lt: 0, is_active: false },
      { pet_id: 1003, user_id: uid, pet_type: 'third_fox', quantity: 1, wallet_lt: 0, is_active: false },
    ],
    user_pet_items: [],
    user_domains: [
      { id: 931, user_id: uid, entity_kind: 'domain', entity_id: 'dom_pinned_1003', is_equipped: false, equipped_to_pet: '1003', quantity: 1, is_unique: false },
      { id: 932, user_id: uid, entity_kind: 'sense', entity_id: 'sense_pinned_active_type', is_equipped: false, equipped_to_pet: 'active_fox', quantity: 1, is_unique: false },
      { id: 933, user_id: uid, entity_kind: 'realm', entity_id: 'realm_pinned_1002', is_equipped: true, equipped_to_pet: '1002', quantity: 1, is_unique: false },
    ],
    user_loadouts: [],
    user_pet_phap_tuong: [],
  };

  const resLegacyPin = await executeRealPetPermadeath(
    uid,
    {
      season_id: 's1',
      pet_id: 1002,
      pet_type: 'other_fox',
      loadout_snapshot: { domains: ['dom_pinned_1003', 'sense_pinned_active_type', 'realm_pinned_1002'] },
    },
    {},
    {
      supabase: createMockSupabaseForPermadeath(legacyPinnedTables),
      realmTx: { markHeroShrine: async () => ({ ok: true }) },
    },
  );
  assert.deepEqual(resLegacyPin.destroyedDomainIds, ['realm_pinned_1002']);
  assert.equal(legacyPinnedTables.user_domains.some((d) => d.id === 931), true);
  assert.equal(legacyPinnedTables.user_domains.some((d) => d.id === 932), true);
  assert.equal(legacyPinnedTables.user_domains.some((d) => d.id === 933), false);

  // 3. Shared qty > 1 public signature relic on dying Inactive Pet #2002 MUST NOT unequip
  //    surviving Active Pet #2001's remaining copy (keeps equipped_to_pet & slot intact).
  const sharedSigTables = {
    users: [{ user_id: uid, linh_thach: 0 }],
    user_pets: [
      { pet_id: 2001, user_id: uid, pet_type: 'same_fox', quantity: 1, wallet_lt: 0, is_active: true },
      { pet_id: 2002, user_id: uid, pet_type: 'same_fox', quantity: 1, wallet_lt: 250, is_active: false },
    ],
    user_pet_items: [
      { id: 941, user_id: uid, item_id: sigId, is_signature: true, is_unique: false, quantity: 2, equipped_to_pet: 'same_fox', slot: 'weapon' },
    ],
    user_domains: [],
    user_loadouts: [
      { user_id: uid, slot_index: 1, pet_id: '2001', pet_type: 'same_fox', weapon_id: sigId, gem_id: null, soul_id: null, domain_id: null, sense_id: null, realm_id: null },
      { user_id: uid, slot_index: 2, pet_id: '2002', pet_type: 'same_fox', weapon_id: sigId, gem_id: null, soul_id: null, domain_id: null, sense_id: null, realm_id: null },
    ],
    user_pet_phap_tuong: [],
  };

  const resSharedSig = await executeRealPetPermadeath(
    uid,
    {
      season_id: 's1',
      pet_id: 2002,
      pet_type: 'same_fox',
      loadout_snapshot: { weapon_id: sigId },
    },
    {},
    {
      supabase: createMockSupabaseForPermadeath(sharedSigTables),
      realmTx: { markHeroShrine: async () => ({ ok: true }) },
    },
  );
  assert.deepEqual(resSharedSig.preservedSignatureIds, [sigId]);
  assert.deepEqual(resSharedSig.destroyedItemIds, []);
  const sharedSigRow = sharedSigTables.user_pet_items.find((i) => i.id === 941);
  assert.equal(sharedSigRow.quantity, 2);
  assert.equal(sharedSigRow.equipped_to_pet, 'same_fox');
  assert.equal(sharedSigRow.slot, 'weapon');
  assert.equal(sharedSigTables.user_loadouts[0].weapon_id, sigId);
  assert.equal(sharedSigTables.user_loadouts[1].pet_id, null);
});
