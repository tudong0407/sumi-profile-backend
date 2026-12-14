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
