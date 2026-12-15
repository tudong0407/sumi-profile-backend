import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

import {
  BIOMES_BY_ID,
  REFINED_GOOD_BY_ID,
  ECONOMY_TIERS,
  LABYRINTH_PRESET_BY_ID,
  WEB_SHOP_ITEM_BY_ID,
} from '../../src/data/v28RealmCatalog.js';
import {
  NEGOTIATION_TIMEOUT_MS,
  computeRegionalDemandMultiplier,
  executeTradeAtRegionalCity,
  evaluateAutoTradeRule,
  resolveManualNegotiation,
  signTradeCityAllianceOrContract,
} from '../../src/services/realm/realmTradeService.js';
import {
  LABYRINTH_CHEST_COOLDOWN_MS,
  raidTempestLabyrinth,
  configureGateTownBoss,
  settleGateTownRevenue,
} from '../../src/services/realm/realmLabyrinthService.js';
import {
  computeProgressiveBridgePayout,
  applyPvpLootBurn,
  bridgeTriLinhToLinhThach,
  purchaseWebShopItem,
} from '../../src/services/realm/realmBridgeAndShopService.js';

// Verbatim Plan Test 1
test('Slime Labyrinth guarantees zero Pet/troop permanent death and allows Gate Town passive Tri Linh revenue', async () => {
  const raid = await raidTempestLabyrinth({ labyrinthUnlocked: true }, '1', { petIds: [55], simulatedLoss: true }, Date.now());
  assert.equal(raid.permanentLossCount, 0); // Vòng Tay Hồi Sinh
  const gate = await configureGateTownBoss({ labyrinthUnlocked: true, freePet: true }, '1', 55, 250);
  assert.equal(gate.bossPetId, 55);
});

// Verbatim Plan Test 2
test('Bridge applies 120k/225k caps, 1.25->2.50 ladder, 70% Operating Floor penalty, Activity Seal (-65%), PvP loot ban & idempotency (Review Focus #1)', async () => {
  const fullMid = computeProgressiveBridgePayout(999_999, 0, 120_000);
  assert.equal(fullMid.ltOut, 120_000);
  assert.equal(evaluateAutoTradeRule({ minMult: 1.2, maxMult: 1.3 }, 1.4).accepted, false);
  const expired = await resolveManualNegotiation({}, 'off_1', 'wait_expired', Date.now() + 5 * 3600_000);
  assert.equal(expired.prestigeDelta < 0, true);

  let ledgerCalls = 0;
  const ctx = {
    withGlobalUserLock: async (_id, fn) => fn(),
    fetchUserState: async () => ({
      idempotencySeen: false,
      tier: 'midgame',
      pureTl: 300_000,
      pvpLootTl: 100_000,
      floorReserveRequiredTl: 50_000,
      claimedWeekLt: 0,
      discordAgeDays: 20, // Fails 30d Seal => -65% cap!
      botAgeDays: 14,
      activeDaysThisWeek: 4,
    }),
    debitRealmTl: async () => {},
    creditPublicLt: async () => { ledgerCalls++; },
  };
  await assert.rejects(() => bridgeTriLinhToLinhThach('1', 50_000, 'idem-pvp', { ...ctx, usePvpLoot: true }), /PVP_LOOT_CANNOT_BRIDGE_LT/);
  const sealed = await bridgeTriLinhToLinhThach('1', 200_000, 'idem-1', ctx);
  assert.equal(sealed.effectiveCapLt, 42_000); // 120,000 * 0.35 (-65% penalty)
  assert.equal(ledgerCalls, 1);
});

test('Regional Trade multipliers (1.4x-1.7x), pure Tri Linh credit, Auto-Trade, 4h negotiation timeout & Diplomacy', async () => {
  const b16Food = computeRegionalDemandMultiplier(16, 'ref_01_luong_kho');
  assert.equal(b16Food.isHighDemand, true);
  assert.equal(b16Food.multiplier, 1.7);

  const b1Demand = computeRegionalDemandMultiplier(1, 'ref_02_thit_muoi');
  assert.equal(b1Demand.isHighDemand, true);
  assert.ok(b1Demand.multiplier >= 1.4 && b1Demand.multiplier <= 1.7);

  const b1NonDemand = computeRegionalDemandMultiplier(1, 'ref_01_luong_kho');
  assert.equal(b1NonDemand.isHighDemand, false);
  assert.ok(b1NonDemand.multiplier >= 1.0 && b1NonDemand.multiplier <= 1.15);

  const b8Coastal = computeRegionalDemandMultiplier(8, 'ref_21_go_dong_xe');
  assert.equal(b8Coastal.negotiationBonusPct, 10);
  assert.ok(b8Coastal.multiplier > 1.45);

  const capUnallied = computeRegionalDemandMultiplier(0, 'ref_43_hong_mong_linh_loi');
  const capAllied = computeRegionalDemandMultiplier(0, 'ref_43_hong_mong_linh_loi', { isAllied: true });
  assert.ok(capUnallied.multiplier >= 1.4 && capUnallied.multiplier <= 1.7);
  assert.ok(capAllied.multiplier > capUnallied.multiplier);

  assert.throws(() => computeRegionalDemandMultiplier(99, 'ref_01_luong_kho'), /INVALID_BIOME_ID/);
  assert.throws(() => computeRegionalDemandMultiplier(1, 'bad_good'), /UNKNOWN_REFINED_GOOD/);

  // Execute trade into pure tri_linh (both mock & PG FOR UPDATE)
  const mockTx = {
    player: { player_id: 'p1', season_id: 's1', user_id: '1', tri_linh: 1000, pvp_spoils_tl: 500, meta: {} },
  };
  const tradeRes = await executeTradeAtRegionalCity(mockTx, '1', 16, 'ref_01_luong_kho', 10);
  assert.equal(tradeRes.tlBucket, 'tri_linh');
  assert.equal(tradeRes.isPvpSpoils, false);
  assert.equal(tradeRes.pureTlEarned, Math.floor(REFINED_GOOD_BY_ID.ref_01_luong_kho.basePriceTl * 1.7 * 10));
  assert.equal(mockTx.player.tri_linh, 1000 + tradeRes.pureTlEarned);
  assert.equal(mockTx.player.pvp_spoils_tl, 500);

  const pgQueries = [];
  const pgTx = {
    query: async (sql, params) => {
      pgQueries.push({ sql, params });
      if (/FROM realm\.players/i.test(sql) && /FOR UPDATE/i.test(sql)) {
        return { rows: [{ player_id: 'p1', season_id: 's1', user_id: '1', tri_linh: 2000, meta: {} }] };
      }
      if (/UPDATE realm\.players/i.test(sql)) {
        return { rows: [{ player_id: 'p1', tri_linh: 2000 + Number(params[0]) }] };
      }
      return { rows: [] };
    },
  };
  const pgTrade = await executeTradeAtRegionalCity(pgTx, '1', 16, 'ref_01_luong_kho', 5);
  assert.equal(pgTrade.pureTlEarned, Math.floor(34 * 1.7 * 5));
  assert.ok(pgQueries.some((q) => /FOR UPDATE/i.test(q.sql)));
  assert.ok(pgQueries.some((q) => /INSERT INTO realm\.economy_ledger/i.test(q.sql)));

  // Auto-trade boundaries
  assert.equal(evaluateAutoTradeRule({ minMult: 1.2, maxMult: 1.3 }, 1.25).accepted, true);
  assert.equal(evaluateAutoTradeRule({ minMult: 1.2, maxMult: 1.3 }, 1.15).accepted, false);

  // Manual negotiation 4h window & auto-expiry even on late 'accept'
  const baseNow = Date.UTC(2026, 11, 14, 10, 0, 0);
  assert.equal(NEGOTIATION_TIMEOUT_MS, 4 * 3_600_000);
  const offers = [
    { listing_id: 'off_ok', seller_player_id: 'p1', unit_price_tl: 100, qty: 5, status: 'open', expires_at: new Date(baseNow + NEGOTIATION_TIMEOUT_MS).toISOString() },
    { listing_id: 'off_late', seller_player_id: 'p1', unit_price_tl: 100, qty: 5, status: 'open', expires_at: new Date(baseNow + NEGOTIATION_TIMEOUT_MS).toISOString() },
  ];
  const accepted = await resolveManualNegotiation({ offers }, 'off_ok', 'accept', baseNow + 2 * 3_600_000);
  assert.equal(accepted.status, 'accepted');
  assert.ok(accepted.prestigeDelta > 0);
  assert.ok(accepted.favorabilityDelta > 0);

  const lateExpired = await resolveManualNegotiation({ offers }, 'off_late', 'accept', baseNow + NEGOTIATION_TIMEOUT_MS + 1000);
  assert.equal(lateExpired.status, 'expired');
  assert.equal(lateExpired.expired, true);
  assert.ok(lateExpired.prestigeDelta < 0);
  assert.ok(lateExpired.favorabilityDelta < 0);

  // Diplomacy: Stage 1 lock vs Stage 2 Alliance, Long-Term Contract & Regional Mercenary Quality
  const seasonStart = Date.UTC(2026, 11, 1, 0, 0, 0);
  await assert.rejects(
    () => signTradeCityAllianceOrContract({ season: { starts_at: seasonStart } }, '1', 8, 'alliance', { nowMs: seasonStart + 86_400_000 }),
    /STAGE_LOCKED_FOR_DIPLOMACY/,
  );

  const dipTx = {
    seasonStage: 2,
    player: { player_id: 'p1', season_id: 's1', user_id: '1', tri_linh: 50_000, meta: { favorability: { 8: 50 } } },
    citadel: { citadel_id: 'cit_1', season_id: 's1', player_id: 'p1', user_id: '1' },
    tradeContracts: [],
  };
  const ally = await signTradeCityAllianceOrContract(dipTx, '1', 8, 'alliance');
  assert.equal(ally.allied, true);
  assert.equal(dipTx.player.meta.alliances['8'].allied, true);

  const contract = await signTradeCityAllianceOrContract(dipTx, '1', 16, 'long_term_contract', {
    goodsId: 'ref_01_luong_kho',
    qtyPerRun: 25,
  });
  assert.equal(contract.contract.dest_biome_id, 16);
  assert.equal(dipTx.tradeContracts.length, 1);

  const humanMercs = await signTradeCityAllianceOrContract(dipTx, '1', 9, 'hire_mercenaries', { count: 20 });
  const ancientMercs = await signTradeCityAllianceOrContract(dipTx, '1', 19, 'hire_mercenaries', { count: 20 });
  assert.ok(ancientMercs.qualityMult > humanMercs.qualityMult);
});

test('Slime Labyrinth Stage 2 gate, 7d chest cooldown, busy Pet lock & Gate Town passive Tri Linh idempotency', async () => {
  const seasonStart = Date.UTC(2026, 11, 1, 0, 0, 0);
  const stage1Now = seasonStart + 2 * 86_400_000;
  const stage2Now = seasonStart + 5 * 86_400_000;

  // Stage 1 blocked
  await assert.rejects(
    () => raidTempestLabyrinth({}, '1', { petIds: [11] }, stage1Now, { seasonStartedAt: seasonStart }),
    /STAGE_LOCKED_FOR_LABYRINTH/,
  );
  await assert.rejects(
    () => configureGateTownBoss({}, '1', 11, 300, { seasonStartedAt: seasonStart, nowMs: stage1Now }),
    /STAGE_LOCKED_FOR_LABYRINTH/,
  );

  // Stage 2 raid win -> 7d chest reward, then cooldown blocks duplicate big chest
  const labPlayer = { player_id: 'p1', season_id: 's1', user_id: '1', tri_linh: 0, meta: {} };
  const firstClear = await raidTempestLabyrinth(
    { player: labPlayer },
    '1',
    { petIds: [55], partyPower: 5000 },
    stage2Now,
    { seasonStartedAt: seasonStart, presetId: 'lab_preset_slime_sanctuary' },
  );
  assert.equal(firstClear.victory, true);
  assert.equal(firstClear.chestOpened, true);
  assert.equal(firstClear.permanentLossCount, 0);
  assert.ok(firstClear.pureTlReward > 1000);
  assert.equal(labPlayer.tri_linh, firstClear.pureTlReward);

  const secondClearSameWeek = await raidTempestLabyrinth(
    { player: labPlayer },
    '1',
    { petIds: [55], partyPower: 5000 },
    stage2Now + 2 * 86_400_000,
    { seasonStartedAt: seasonStart, presetId: 'lab_preset_slime_sanctuary' },
  );
  assert.equal(secondClearSameWeek.chestOpened, false);
  assert.equal(secondClearSameWeek.chestOnCooldown, true);
  assert.equal(secondClearSameWeek.pureTlReward, 0);
  assert.equal(labPlayer.tri_linh, firstClear.pureTlReward);

  const after7dClear = await raidTempestLabyrinth(
    { player: labPlayer },
    '1',
    { petIds: [55], partyPower: 5000 },
    stage2Now + LABYRINTH_CHEST_COOLDOWN_MS + 1000,
    { seasonStartedAt: seasonStart, presetId: 'lab_preset_slime_sanctuary' },
  );
  assert.equal(after7dClear.chestOpened, true);

  // Busy Pet in /explorer or field deployment cannot guard Gate Town
  await assert.rejects(
    () => configureGateTownBoss({ labyrinthUnlocked: true, freePet: false }, '1', 55, 250),
    /PET_BUSY_CANNOT_GUARD_LABYRINTH/,
  );
  await assert.rejects(
    () => configureGateTownBoss({
      labyrinthUnlocked: true,
      petDeployments: [{ pet_id: 55, user_id: '1', status: 'active' }],
    }, '1', 55, 250),
    /PET_BUSY_CANNOT_GUARD_LABYRINTH/,
  );

  // Configure Gate Town & settle revenue idempotently over 3 hours
  const t0 = stage2Now;
  const gateTx = {
    labyrinthUnlocked: true,
    freePet: true,
    player: { player_id: 'p1', season_id: 's1', user_id: '1', tri_linh: 0, meta: {} },
    citadel: { citadel_id: 'cit_1', season_id: 's1', player_id: 'p1', user_id: '1' },
  };
  const configured = await configureGateTownBoss(gateTx, '1', 55, 250, {
    nowMs: t0,
    presetId: 'lab_preset_crystal_cavern',
  });
  assert.equal(configured.reviveBraceletActive, true);
  assert.equal(configured.isOpen, true);

  const settled = await settleGateTownRevenue(gateTx, '1', t0 + 3 * 3_600_000, { playerVisitors: 4 });
  assert.equal(settled.settled, true);
  assert.ok(settled.npcVisitors >= 30); // Crystal Cavern 10/h * 3h * floorBonus
  assert.equal(settled.playerVisitors, 4);
  assert.equal(settled.pureTlEarned, (settled.npcVisitors + 4) * 250);
  assert.equal(gateTx.player.tri_linh, settled.pureTlEarned);

  // Idempotent repeat at same timestamp earns 0
  const repeatSettle = await settleGateTownRevenue(gateTx, '1', t0 + 3 * 3_600_000);
  assert.equal(repeatSettle.alreadySettled, true);
  assert.equal(repeatSettle.pureTlEarned, 0);
  assert.equal(gateTx.player.tri_linh, settled.pureTlEarned);
});

test('Progressive Bridge brackets (60k/120k/180k/225k), 60% PvP burn, 70% Floor Penalty, Concurrency Lock & Rollback (Review Focus #1)', async () => {
  // Exact 120k ladder math: 30k*1.25 + 36k*1.65 + 30k*2.05 + 24k*2.50 = 218,400 TL
  const midFull = computeProgressiveBridgePayout(218_400, 0, ECONOMY_TIERS.midgame.cap);
  assert.equal(midFull.ltOut, 120_000);
  assert.equal(midFull.tlConsumed, 218_400);

  const partial = computeProgressiveBridgePayout(59_400, 30_000, 120_000);
  assert.equal(partial.ltOut, 36_000);
  assert.equal(partial.tlConsumed, 59_400);

  const endgameFull = computeProgressiveBridgePayout(999_999, 0, ECONOMY_TIERS.endgame.cap);
  assert.equal(endgameFull.ltOut, 225_000);

  // PvP Loot 60% burn
  const burned = applyPvpLootBurn(100_000);
  assert.equal(burned.retainedPvpLootTl, 40_000);
  assert.equal(burned.burnedTl, 60_000);
  assert.equal(burned.canBridgeToLt, false);

  // 70% Operating Floor Penalty: 10 TL = 1 LT, 35% burn, -2 Citadel lv, 7d lock
  const now = Date.UTC(2026, 11, 14, 12, 0, 0);
  const floorState = {
    tier: 'midgame',
    pureTl: 100_000,
    pvpLootTl: 0,
    weeklyGrossTl: 100_000, // floorReserveRequiredTl = 70,000
    claimedWeekLt: 0,
    citadelLevel: 5,
    discordAgeDays: 45,
    botAgeDays: 30,
    activeDaysThisWeek: 5,
    bridgeLockedUntil: null,
  };
  let debitedRecord = null;
  let publicLt = 0;
  const floorPenaltyRes = await bridgeTriLinhToLinhThach('u_floor', 50_000, 'idem-floor-1', {
    nowMs: now,
    fetchUserState: async () => ({ ...floorState }),
    debitRealmTl: async (d) => {
      debitedRecord = d;
      floorState.pureTl -= d.totalTlDeducted;
      floorState.claimedWeekLt += d.ltOut;
      floorState.citadelLevel = Math.max(1, floorState.citadelLevel + d.citadelLevelDelta);
      floorState.bridgeLockedUntil = d.bridgeLockedUntil;
    },
    creditPublicLt: async (_uid, lt) => { publicLt += lt; },
  });
  assert.equal(floorPenaltyRes.breachedOperatingFloor, true);
  assert.equal(floorPenaltyRes.ltOut, 5_000); // 50,000 / 10 = 5,000 LT
  assert.equal(floorPenaltyRes.reserveBurnedTl, Math.floor(50_000 * 0.35)); // 17,500
  assert.equal(floorPenaltyRes.citadelLevelDelta, -2);
  assert.equal(floorState.citadelLevel, 3);
  assert.equal(publicLt, 5_000);
  assert.ok(debitedRecord.bridgeLockedUntil);

  // Attempting to bridge during 7d lock throws
  await assert.rejects(
    () => bridgeTriLinhToLinhThach('u_floor', 10_000, 'idem-floor-2', {
      nowMs: now + 2 * 86_400_000,
      fetchUserState: async () => ({ ...floorState }),
      debitRealmTl: async () => {},
      creditPublicLt: async () => {},
    }),
    /BRIDGE_LOCKED_OPERATING_FLOOR_PENALTY/,
  );

  // Real withGlobalUserLock concurrency & duplicate idempotencyKey test
  const idemStore = new Set();
  const concurrentState = {
    tier: 'midgame',
    pureTl: 500_000,
    pvpLootTl: 0,
    floorReserveRequiredTl: 0,
    claimedWeekLt: 0,
    discordAgeDays: 60,
    botAgeDays: 30,
    activeDaysThisWeek: 6,
  };
  let creditCount = 0;
  let totalPublicLt = 0;
  const concDeps = {
    idempotencyStore: idemStore,
    fetchUserState: async () => ({ ...concurrentState }),
    debitRealmTl: async (d) => {
      await new Promise((r) => setTimeout(r, 15));
      concurrentState.pureTl -= d.totalTlDeducted;
      concurrentState.claimedWeekLt += d.ltOut;
    },
    creditPublicLt: async (_uid, lt) => {
      await new Promise((r) => setTimeout(r, 15));
      creditCount += 1;
      totalPublicLt += lt;
    },
  };
  const [r1, r2] = await Promise.all([
    bridgeTriLinhToLinhThach('u_conc', 37_500, 'idem-dup-conc', concDeps),
    bridgeTriLinhToLinhThach('u_conc', 37_500, 'idem-dup-conc', concDeps),
  ]);
  assert.equal(creditCount, 1);
  assert.equal(totalPublicLt, 30_000);
  assert.equal(r1.alreadyProcessed !== r2.alreadyProcessed, true);

  // Cross-schema rollback when creditPublicLt throws -> TL refunded, idempotency NOT marked
  let rollbackCalled = false;
  const rbState = {
    tier: 'midgame',
    pureTl: 150_000,
    pvpLootTl: 0,
    floorReserveRequiredTl: 0,
    claimedWeekLt: 0,
    discordAgeDays: 40,
    botAgeDays: 20,
    activeDaysThisWeek: 5,
  };
  const rbIdem = new Set();
  await assert.rejects(
    () => bridgeTriLinhToLinhThach('u_rb', 37_500, 'idem-rb-1', {
      idempotencyStore: rbIdem,
      fetchUserState: async () => ({ ...rbState }),
      debitRealmTl: async (d) => { rbState.pureTl -= d.totalTlDeducted; },
      refundRealmTl: async (d) => { rollbackCalled = true; rbState.pureTl += d.totalTlDeducted; },
      creditPublicLt: async () => { throw new Error('SUPABASE_DOWN'); },
    }),
    /SUPABASE_DOWN/,
  );
  assert.equal(rollbackCalled, true);
  assert.equal(rbState.pureTl, 150_000);
  assert.equal(rbIdem.has('idem-rb-1'), false);
});

test('Web Shop grants allowed items via adjustInventoryQtyAtomic, enforces weeklyLimit, bans Dao Tinh/TT/Cuu Cuc & rolls back on error', async () => {
  for (const bannedId of ['hon_nguyen_dao_tinh', 'hong_mong_tinh', 'than_thach', 'sig_bach_trach_1', 'cuu_cuc_sword']) {
    await assert.rejects(
      () => purchaseWebShopItem('u_shop', bannedId, `idem-ban-${bannedId}`),
      /BANNED_WEB_SHOP_ITEM/,
    );
  }

  // Mock Supabase client exercising real adjustInventoryQtyAtomic fallback
  const invRows = [];
  const mockSupabase = {
    from(table) {
      assert.equal(table, 'user_inventory');
      return {
        _filters: {},
        select() { return this; },
        eq(col, val) { this._filters[col] = val; return this; },
        async maybeSingle() {
          const hit = invRows.find(
            (r) => r.user_id === this._filters.user_id && r.item_id === this._filters.item_id,
          );
          return { data: hit ? { ...hit } : null, error: null };
        },
        update(patch) {
          return {
            _f: {},
            eq(c, v) { this._f[c] = v; return this; },
            select() { return this; },
            then(resolve) {
              const hit = invRows.find(
                (r) => r.user_id === this._f.user_id && r.item_id === this._f.item_id,
              );
              if (hit) Object.assign(hit, patch);
              resolve({ data: hit ? [hit] : [], error: null });
            },
          };
        },
        async insert(row) {
          invRows.push({ ...row });
          return { data: [row], error: null };
        },
      };
    },
  };

  const shopState = {
    pureTl: 30_000,
    pvpLootTl: 10_000,
    weeklyShopPurchases: {},
  };
  const shopDeps = {
    supabase: mockSupabase,
    idempotencyStore: new Set(),
    fetchUserState: async () => ({ ...shopState, weeklyShopPurchases: { ...shopState.weeklyShopPurchases } }),
    debitRealmTl: async (d) => {
      shopState.pvpLootTl -= d.pvpSpent;
      shopState.pureTl -= d.pureSpent;
      shopState.weeklyShopPurchases[d.itemId] = (shopState.weeklyShopPurchases[d.itemId] || 0) + d.qty;
    },
    refundRealmTl: async (d) => {
      shopState.pvpLootTl += d.pvpSpent;
      shopState.pureTl += d.pureSpent;
      shopState.weeklyShopPurchases[d.itemId] = Math.max(0, (shopState.weeklyShopPurchases[d.itemId] || 0) - d.qty);
    },
  };

  const buy1 = await purchaseWebShopItem('u_shop', 'tower_reset_card', 'idem-shop-1', { ...shopDeps, qty: 2 });
  assert.equal(buy1.totalCostTl, WEB_SHOP_ITEM_BY_ID.tower_reset_card.priceTl * 2); // 25,000 TL
  assert.equal(buy1.pvpSpoilsSpentTl, 10_000);
  assert.equal(buy1.pureTlSpentTl, 15_000);
  assert.equal(invRows[0].quantity, 2);

  // Weekly limit for tower_reset_card is 3 -> buying 2 more fails
  await assert.rejects(
    () => purchaseWebShopItem('u_shop', 'tower_reset_card', 'idem-shop-2', { ...shopDeps, qty: 2 }),
    /WEB_SHOP_WEEKLY_LIMIT_EXCEEDED/,
  );

  // Rollback on public grant error restores TL
  const prevPure = shopState.pureTl;
  await assert.rejects(
    () => purchaseWebShopItem('u_shop', 'enchant_stone', 'idem-shop-fail', {
      ...shopDeps,
      qty: 1,
      grantPublicItem: async () => ({ ok: false, error: 'INVENTORY_LOCKED' }),
    }),
    /PUBLIC_ITEM_GRANT_FAILED/,
  );
  assert.equal(shopState.pureTl, prevPure);
});

test('All 4 economy tiers (60k/120k/180k/225k), PG FOR UPDATE + economy_ledger DB idempotency & PG ROLLBACK on failure', async () => {
  for (const [tierKey, expectedCap] of [['casual', 60_000], ['midgame', 120_000], ['hardcore', 180_000], ['endgame', 225_000]]) {
    const res = computeProgressiveBridgePayout(2_000_000, 0, ECONOMY_TIERS[tierKey].cap);
    assert.equal(res.ltOut, expectedCap);
  }

  // Simulated PG pool with transactional rollback and DB-level ledger_id primary key constraint
  const db = {
    player: {
      player_id: 'p_pg_1',
      season_id: 's1',
      user_id: 'u_pg_1',
      tri_linh: 250_000,
      pvp_spoils_tl: 20_000,
      weekly_lt_bridged: 0,
      weekly_lt_week: '2026-12-14',
      econ_tier: 'casual',
      meta: { discord_age_days: 90, bot_age_days: 60, active_days_this_week: 7 },
    },
    citadel: { citadel_id: 'cit_pg_1', level: 4 },
    ledger: new Map(),
  };

  let snapshot = null;
  const pgActions = [];
  const mockPool = {
    async connect() {
      return {
        async query(sql, params = []) {
          pgActions.push(sql.trim().split('\n')[0]);
          if (sql === 'BEGIN') {
            snapshot = {
              player: { ...db.player, meta: { ...db.player.meta } },
              citadel: { ...db.citadel },
              ledger: new Map(db.ledger),
            };
            return { rows: [] };
          }
          if (sql === 'COMMIT') {
            snapshot = null;
            return { rows: [] };
          }
          if (sql === 'ROLLBACK') {
            if (snapshot) {
              db.player = snapshot.player;
              db.citadel = snapshot.citadel;
              db.ledger = snapshot.ledger;
              snapshot = null;
            }
            return { rows: [] };
          }
          if (/SELECT ledger_id/i.test(sql)) {
            const hit = db.ledger.get(params[0]);
            return { rows: hit ? [hit] : [] };
          }
          if (/FROM realm\.players/i.test(sql) && /FOR UPDATE/i.test(sql)) {
            return { rows: [{ ...db.player }] };
          }
          if (/FROM realm\.citadels/i.test(sql) && /FOR UPDATE/i.test(sql)) {
            return { rows: [{ ...db.citadel }] };
          }
          if (/COALESCE\(SUM\(tl_delta\), 0\)/i.test(sql)) {
            return { rows: [{ weekly_gross_tl: 0 }] };
          }
          if (/INSERT INTO realm\.economy_ledger/i.test(sql)) {
            if (db.ledger.has(params[0])) return { rows: [] };
            db.ledger.set(params[0], {
              ledger_id: params[0],
              player_id: params[2],
              tx_type: params[3],
              tl_delta: params[4],
              lt_delta: params[5],
            });
            return { rows: [{ ledger_id: params[0] }] };
          }
          if (/UPDATE realm\.players/i.test(sql)) {
            if (/tri_linh = tri_linh - \$1/i.test(sql)) {
              const deduct = Number(params[0]);
              if (db.player.tri_linh < deduct) return { rows: [] };
              db.player.tri_linh -= deduct;
              db.player.weekly_lt_bridged += Number(params[2]);
              db.player.weekly_lt_week = params[1];
              return { rows: [{ tri_linh: db.player.tri_linh, weekly_lt_bridged: db.player.weekly_lt_bridged }] };
            }
            if (/pvp_spoils_tl = pvp_spoils_tl - \$1/i.test(sql)) {
              const pvpSpent = Number(params[0]);
              const pureSpent = Number(params[1]);
              if (db.player.pvp_spoils_tl < pvpSpent || db.player.tri_linh < pureSpent) return { rows: [] };
              db.player.pvp_spoils_tl -= pvpSpent;
              db.player.tri_linh -= pureSpent;
              return { rows: [{ tri_linh: db.player.tri_linh, pvp_spoils_tl: db.player.pvp_spoils_tl }] };
            }
          }
          if (/COALESCE\(SUM\(\(meta->>'qty'\)::integer\), 0\)/i.test(sql)) {
            return { rows: [{ bought_qty: 0 }] };
          }
          return { rows: [] };
        },
        release() {},
      };
    },
  };

  const now = Date.UTC(2026, 11, 14, 12, 0, 0);
  // Failed public LT credit triggers PG ROLLBACK -> TL & ledger remain untouched
  await assert.rejects(
    () => bridgeTriLinhToLinhThach('u_pg_1', 18_750, 'pg-idem-1', {
      pool: mockPool,
      nowMs: now,
      creditPublicLt: async () => { throw new Error('RPC_TIMEOUT'); },
    }),
    /RPC_TIMEOUT/,
  );
  assert.equal(db.player.tri_linh, 250_000);
  assert.equal(db.ledger.has('pg-idem-1'), false);
  assert.ok(pgActions.includes('ROLLBACK'));

  // Retry succeeds & subsequent duplicate key returns alreadyProcessed via DB ledger_id without idempotencyStore
  let pgCreditTotal = 0;
  const ok1 = await bridgeTriLinhToLinhThach('u_pg_1', 18_750, 'pg-idem-1', {
    pool: mockPool,
    nowMs: now,
    creditPublicLt: async (_uid, lt) => { pgCreditTotal += lt; },
  });
  assert.equal(ok1.ltOut, 15_000);
  assert.equal(db.player.tri_linh, 231_250);
  assert.equal(pgCreditTotal, 15_000);

  const dup2 = await bridgeTriLinhToLinhThach('u_pg_1', 18_750, 'pg-idem-1', {
    pool: mockPool,
    nowMs: now,
    creditPublicLt: async (_uid, lt) => { pgCreditTotal += lt; },
  });
  assert.equal(dup2.alreadyProcessed, true);
  assert.equal(pgCreditTotal, 15_000);

  // PG Web Shop rollback on failure, then successful purchase
  await assert.rejects(
    () => purchaseWebShopItem('u_pg_1', 'enchant_stone', 'pg-shop-1', {
      pool: mockPool,
      nowMs: now,
      qty: 1,
      grantPublicItem: async () => { throw new Error('SUPA_ERR'); },
    }),
    /SUPA_ERR/,
  );
  assert.equal(db.player.pvp_spoils_tl, 20_000);

  const shopOk = await purchaseWebShopItem('u_pg_1', 'enchant_stone', 'pg-shop-1', {
    pool: mockPool,
    nowMs: now,
    qty: 2,
    grantPublicItem: async () => ({ ok: true }),
  });
  assert.equal(shopOk.pvpSpoilsSpentTl, 2_800);
  assert.equal(db.player.pvp_spoils_tl, 17_200);

  // PG Labyrinth configure + settle FOR UPDATE & Trade negotiation PG path
  const pgCalls = [];
  const labStart = now - 5 * 86_400_000;
  const pgLabRow = {
    labyrinth_id: 'lab_cit_pg_1',
    season_id: 's1',
    player_id: 'p_pg_1',
    citadel_id: 'cit_pg_1',
    preset_id: 'lab_preset_slime_sanctuary',
    boss_pet_id: 77,
    revive_bracelet_active: true,
    entry_fee_tl: 250,
    floor_depth: 3,
    total_visitors: 0,
    revenue_tl: 0,
    is_open: true,
    updated_at: new Date(now).toISOString(),
  };
  const pgLabyrinthTx = {
    query: async (sql, params = []) => {
      pgCalls.push(sql.trim().split('\n')[0]);
      if (/FROM realm\.seasons/i.test(sql)) {
        return { rows: [{ current_stage: 2, starts_at: new Date(labStart).toISOString() }] };
      }
      if (/FROM realm\.players/i.test(sql)) {
        return { rows: [{ ...db.player, meta: { last_labyrinth_settled_at: new Date(now).toISOString() } }] };
      }
      if (/FROM realm\.pet_deployments/i.test(sql)) {
        return { rows: [] };
      }
      if (/FROM realm\.citadels/i.test(sql)) {
        return { rows: [{ citadel_id: 'cit_pg_1' }] };
      }
      if (/INSERT INTO realm\.labyrinths/i.test(sql)) {
        return { rows: [pgLabRow] };
      }
      if (/FROM realm\.labyrinths/i.test(sql)) {
        return { rows: [pgLabRow] };
      }
      if (/UPDATE realm\.labyrinths/i.test(sql)) {
        pgLabRow.total_visitors += Number(params[0]);
        pgLabRow.revenue_tl += Number(params[1]);
        return { rows: [{ total_visitors: pgLabRow.total_visitors, revenue_tl: pgLabRow.revenue_tl }] };
      }
      if (/FROM realm\.trade_listings/i.test(sql)) {
        return {
          rows: [{
            listing_id: params[0],
            seller_player_id: 'p_pg_1',
            biome_id: 8,
            unit_price_tl: 150,
            status: 'open',
            expires_at: new Date(now - 60_000).toISOString(),
          }],
        };
      }
      return { rows: [] };
    },
  };

  const pgBoss = await configureGateTownBoss(pgLabyrinthTx, 'u_pg_1', 77, 250, {
    nowMs: now,
    checkPublicExplorer: false,
  });
  assert.equal(pgBoss.reviveBraceletActive, true);
  const pgSettled = await settleGateTownRevenue(pgLabyrinthTx, 'u_pg_1', now + 2 * 3_600_000);
  assert.ok(pgSettled.npcVisitors > 0);
  assert.ok(pgCalls.some((s) => /FROM realm\.labyrinths .* FOR UPDATE/i.test(s)));

  const pgExpiredOffer = await resolveManualNegotiation(pgLabyrinthTx, 'off_pg_1', 'accept', now);
  assert.equal(pgExpiredOffer.status, 'expired');
  assert.equal(pgExpiredOffer.prestigeDelta, -5);
  assert.equal(pgExpiredOffer.favorabilityDelta, -10);
});

test('Fix Round 1: PG COMMIT failure keeps idempotency clean, rejects pg.Pool as realmTx, and blocks prototype keys', async () => {
  // 1. Prototype-property bypass rejected across Web Shop, Trade, and Labyrinth
  for (const protoKey of ['toString', 'constructor', '__proto__']) {
    await assert.rejects(() => purchaseWebShopItem('u1', protoKey, `idem-p-${protoKey}`), /UNKNOWN_WEB_SHOP_ITEM/);
    assert.throws(() => computeRegionalDemandMultiplier(1, protoKey), /UNKNOWN_REFINED_GOOD/);
    await assert.rejects(
      () => raidTempestLabyrinth({ labyrinthUnlocked: true }, 'u1', { presetId: protoKey }),
      /UNKNOWN_LABYRINTH_PRESET/,
    );
    await assert.rejects(
      () => configureGateTownBoss({ labyrinthUnlocked: true, freePet: true }, 'u1', 55, 100, { presetId: protoKey }),
      /UNKNOWN_LABYRINTH_PRESET/,
    );
  }
  await assert.rejects(() => purchaseWebShopItem('u1', '   ', 'idem-empty'), /INVALID_WEB_SHOP_ITEM/);

  // 2. pg.Pool passed as realmTx/tx rejected, and unmanaged realmTx rejected
  const fakePool = { connect: async () => {}, query: async () => ({ rows: [] }) };
  await assert.rejects(
    () => bridgeTriLinhToLinhThach('u1', 5000, 'idem-pool', { realmTx: fakePool }),
    /REALM_POOL_PASSED_AS_TX/,
  );
  await assert.rejects(
    () => purchaseWebShopItem('u1', 'enchant_stone', 'idem-pool-shop', { realmTx: fakePool }),
    /REALM_POOL_PASSED_AS_TX/,
  );
  await assert.rejects(
    () => executeTradeAtRegionalCity(fakePool, 'u1', 1, 'ref_02_thit_muoi', 1),
    /REALM_POOL_PASSED_AS_TX/,
  );
  await assert.rejects(
    () => configureGateTownBoss(fakePool, 'u1', 55, 100),
    /REALM_POOL_PASSED_AS_TX/,
  );

  const rawTx = { query: async () => ({ rows: [] }) };
  await assert.rejects(
    () => bridgeTriLinhToLinhThach('u1', 5000, 'idem-unmanaged', { realmTx: rawTx }),
    /UNMANAGED_REALM_TX_FORBIDDEN/,
  );

  // Managed realmTx invokes onRealmRollback on public compensation
  let rollbackHookFn = null;
  let publicBal = 0;
  const managedRes = await bridgeTriLinhToLinhThach('u_mng', 12_500, 'idem-mng-1', {
    realmTx: { query: async () => ({ rows: [] }) },
    onRealmRollback: (fn) => { rollbackHookFn = fn; },
    fetchUserState: async () => ({
      tier: 'midgame',
      pureTl: 50_000,
      pvpLootTl: 0,
      claimedWeekLt: 0,
      discordAgeDays: 40,
      botAgeDays: 20,
      activeDaysThisWeek: 5,
    }),
    debitRealmTl: async () => {},
    creditPublicLt: async (_uid, lt) => { publicBal += lt; },
  });
  assert.equal(managedRes.ltOut, 10_000);
  assert.equal(publicBal, 10_000);
  assert.equal(typeof rollbackHookFn, 'function');
  await rollbackHookFn(new Error('OUTER_TX_ABORTED'));
  assert.equal(publicBal, 0);

  // 3. PG COMMIT failure rolls back public LT AND leaves idempotencyStore unpoisoned so retry succeeds
  const idemStore = new Set();
  const db = {
    player: {
      player_id: 'p_commit_1',
      season_id: 's1',
      user_id: 'u_commit',
      tri_linh: 200_000,
      pvp_spoils_tl: 10_000,
      weekly_lt_bridged: 0,
      weekly_lt_week: '2026-12-14',
      econ_tier: 'midgame',
      meta: { discord_age_days: 90, bot_age_days: 60, active_days_this_week: 7 },
    },
    citadel: { citadel_id: 'cit_c_1', level: 4 },
    ledger: new Map(),
  };
  let failNextCommit = true;
  let publicWalletLt = 0;
  let snap = null;

  const commitFailPool = {
    async connect() {
      return {
        async query(sql, params = []) {
          if (sql === 'BEGIN') {
            snap = {
              player: { ...db.player, meta: { ...db.player.meta } },
              ledger: new Map(db.ledger),
            };
            return { rows: [] };
          }
          if (sql === 'COMMIT') {
            if (failNextCommit) {
              failNextCommit = false;
              throw new Error('PG_COMMIT_SERIALIZATION_FAILURE');
            }
            snap = null;
            return { rows: [] };
          }
          if (sql === 'ROLLBACK') {
            if (snap) {
              db.player = snap.player;
              db.ledger = snap.ledger;
              snap = null;
            }
            return { rows: [] };
          }
          if (/SELECT ledger_id/i.test(sql)) {
            const hit = db.ledger.get(params[0]);
            return { rows: hit ? [hit] : [] };
          }
          if (/FROM realm\.players/i.test(sql) && /FOR UPDATE/i.test(sql)) {
            return { rows: [{ ...db.player }] };
          }
          if (/FROM realm\.citadels/i.test(sql) && /FOR UPDATE/i.test(sql)) {
            return { rows: [{ ...db.citadel }] };
          }
          if (/COALESCE\(SUM\(tl_delta\), 0\)/i.test(sql)) {
            return { rows: [{ weekly_gross_tl: 0 }] };
          }
          if (/INSERT INTO realm\.economy_ledger/i.test(sql)) {
            if (db.ledger.has(params[0])) return { rows: [] };
            db.ledger.set(params[0], {
              ledger_id: params[0],
              player_id: params[2],
              tx_type: params[3],
              meta: JSON.parse(params[6]),
            });
            return { rows: [{ ledger_id: params[0] }] };
          }
          if (/UPDATE realm\.players/i.test(sql)) {
            db.player.tri_linh -= Number(params[0]);
            db.player.weekly_lt_bridged += Number(params[2]);
            return { rows: [{ tri_linh: db.player.tri_linh, weekly_lt_bridged: db.player.weekly_lt_bridged }] };
          }
          return { rows: [] };
        },
        release() {},
      };
    },
  };

  const now = Date.UTC(2026, 11, 14, 12, 0, 0);
  await assert.rejects(
    () => bridgeTriLinhToLinhThach('u_commit', 12_500, 'idem-commit-fail', {
      pool: commitFailPool,
      nowMs: now,
      idempotencyStore: idemStore,
      creditPublicLt: async (_uid, lt) => { publicWalletLt += lt; },
    }),
    /PG_COMMIT_SERIALIZATION_FAILURE/,
  );
  assert.equal(publicWalletLt, 0);
  assert.equal(db.player.tri_linh, 200_000);
  assert.equal(idemStore.has('idem-commit-fail'), false);

  // Retry with the exact same idempotencyKey now succeeds cleanly!
  const retryOk = await bridgeTriLinhToLinhThach('u_commit', 12_500, 'idem-commit-fail', {
    pool: commitFailPool,
    nowMs: now,
    idempotencyStore: idemStore,
    creditPublicLt: async (_uid, lt) => { publicWalletLt += lt; },
  });
  assert.equal(retryOk.alreadyProcessed, false);
  assert.equal(retryOk.ltOut, 10_000);
  assert.equal(publicWalletLt, 10_000);
  assert.equal(idemStore.has('idem-commit-fail'), true);

  // Cross-user / cross-tx_type ledger_id collision throws IDEMPOTENCY_KEY_CONFLICT
  await assert.rejects(
    () => purchaseWebShopItem('u_commit', 'enchant_stone', 'idem-commit-fail', {
      pool: commitFailPool,
      nowMs: now,
      grantPublicItem: async () => ({ ok: true }),
    }),
    /IDEMPOTENCY_KEY_CONFLICT/,
  );

  db.player.user_id = 'u_other';
  db.player.player_id = 'p_other';
  await assert.rejects(
    () => bridgeTriLinhToLinhThach('u_other', 12_500, 'idem-commit-fail', {
      pool: commitFailPool,
      nowMs: now,
      creditPublicLt: async () => {},
    }),
    /IDEMPOTENCY_KEY_CONFLICT/,
  );
});

test('Fix Round 1: Gate Town reconfigure settles old fee first, Explorer fails closed, Mercenaries persist, Trade dedupes before inventory, and Floor PG cap', async () => {
  const t0 = Date.UTC(2026, 11, 10, 0, 0, 0);
  const t1 = t0 + 4 * 3_600_000;

  // 1. Mock Gate Town reconfigure settles 4h at OLD 100 TL fee before setting NEW 5000 TL fee
  const gtMock = {
    labyrinthUnlocked: true,
    freePet: true,
    player: { player_id: 'p_gt', season_id: 's1', user_id: 'u_gt', tri_linh: 0, meta: { last_labyrinth_settled_at: new Date(t0).toISOString() } },
    citadel: { citadel_id: 'cit_gt', user_id: 'u_gt' },
    labyrinth: {
      labyrinth_id: 'lab_gt',
      season_id: 's1',
      player_id: 'p_gt',
      citadel_id: 'cit_gt',
      preset_id: 'lab_preset_slime_sanctuary',
      boss_pet_id: 11,
      entry_fee_tl: 100,
      floor_depth: 3,
      total_visitors: 0,
      revenue_tl: 0,
      is_open: true,
      updated_at: new Date(t0).toISOString(),
    },
  };
  const reconf = await configureGateTownBoss(gtMock, 'u_gt', 11, 5000, {
    nowMs: t1,
    presetId: 'lab_preset_supreme_vault',
  });
  assert.ok(reconf.priorSettlement);
  assert.equal(reconf.priorSettlement.pureTlEarned, reconf.priorSettlement.npcVisitors * 100);
  assert.equal(gtMock.player.tri_linh, reconf.priorSettlement.pureTlEarned);
  assert.equal(gtMock.player.meta.last_labyrinth_settled_at, new Date(t1).toISOString());

  // Immediate settle right after reconfig does NOT retroactively grant 4h at 5000 TL!
  const afterReconf = await settleGateTownRevenue(gtMock, 'u_gt', t1);
  assert.equal(afterReconf.alreadySettled, true);
  assert.equal(afterReconf.pureTlEarned, 0);

  // PG-mode Gate Town reconfigure settles 2h at OLD 150 TL fee FIRST & updates last_labyrinth_settled_at
  const pgLabState = {
    player: {
      player_id: 'p_pg_gt',
      season_id: 's1',
      user_id: 'u_pg_gt',
      tri_linh: 0,
      meta: { last_labyrinth_settled_at: new Date(t0).toISOString() },
    },
    labyrinth: {
      labyrinth_id: 'lab_pg_gt',
      season_id: 's1',
      player_id: 'p_pg_gt',
      citadel_id: 'cit_pg_gt',
      preset_id: 'lab_preset_slime_sanctuary',
      boss_pet_id: 11,
      entry_fee_tl: 150,
      floor_depth: 3,
      total_visitors: 0,
      revenue_tl: 0,
      is_open: true,
      updated_at: new Date(t0).toISOString(),
    },
  };
  const t2 = t0 + 2 * 3_600_000;
  const pgGtTx = {
    query: async (sql, params = []) => {
      if (/FROM realm\.seasons/i.test(sql)) return { rows: [{ current_stage: 2, starts_at: new Date(t0 - 5 * 86_400_000).toISOString() }] };
      if (/FROM realm\.players/i.test(sql)) return { rows: [{ ...pgLabState.player, meta: { ...pgLabState.player.meta } }] };
      if (/FROM realm\.pet_deployments/i.test(sql)) return { rows: [] };
      if (/FROM realm\.citadels/i.test(sql)) return { rows: [{ citadel_id: 'cit_pg_gt' }] };
      if (/FROM realm\.labyrinths/i.test(sql)) return { rows: [{ ...pgLabState.labyrinth }] };
      if (/UPDATE realm\.labyrinths/i.test(sql)) {
        pgLabState.labyrinth.total_visitors += Number(params[0]);
        pgLabState.labyrinth.revenue_tl += Number(params[1]);
        return { rows: [{ total_visitors: pgLabState.labyrinth.total_visitors, revenue_tl: pgLabState.labyrinth.revenue_tl }] };
      }
      if (/UPDATE realm\.players/i.test(sql)) {
        if (/tri_linh = tri_linh \+/i.test(sql)) {
          pgLabState.player.tri_linh += Number(params[0]);
          pgLabState.player.meta = JSON.parse(params[1]);
        } else {
          pgLabState.player.meta = JSON.parse(params[0]);
        }
        return { rows: [pgLabState.player] };
      }
      if (/INSERT INTO realm\.labyrinths/i.test(sql)) {
        pgLabState.labyrinth.preset_id = params[4];
        pgLabState.labyrinth.boss_pet_id = params[5];
        pgLabState.labyrinth.entry_fee_tl = params[6];
        pgLabState.labyrinth.floor_depth = params[7];
        pgLabState.labyrinth.updated_at = params[8];
        return { rows: [{ ...pgLabState.labyrinth }] };
      }
      return { rows: [] };
    },
  };
  const pgReconf = await configureGateTownBoss(pgGtTx, 'u_pg_gt', 11, 5000, {
    nowMs: t2,
    presetId: 'lab_preset_supreme_vault',
    checkPublicExplorer: false,
  });
  assert.ok(pgReconf.priorSettlement);
  assert.equal(pgReconf.priorSettlement.pureTlEarned, pgReconf.priorSettlement.npcVisitors * 150);
  assert.equal(pgLabState.player.tri_linh, pgReconf.priorSettlement.pureTlEarned);
  assert.equal(pgLabState.player.meta.last_labyrinth_settled_at, new Date(t2).toISOString());
  const pgImmediate = await settleGateTownRevenue(pgGtTx, 'u_pg_gt', t2);
  assert.equal(pgImmediate.alreadySettled, true);
  assert.equal(pgImmediate.pureTlEarned, 0);

  // Strict entranceFeeTl validation rejects null / boolean
  await assert.rejects(() => configureGateTownBoss({ labyrinthUnlocked: true, freePet: true }, 'u_gt', 11, null), /INVALID_ENTRANCE_FEE_TL/);
  await assert.rejects(() => configureGateTownBoss({ labyrinthUnlocked: true, freePet: true }, 'u_gt', 11, ''), /INVALID_ENTRANCE_FEE_TL/);

  // 2. assertPetIdleForGateTown fails closed on Supabase error, unowned petId, and injured status
  const mkSb = ({ expErr = null, expData = null, petErr = null, petData = null }) => ({
    from(tbl) {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          if (tbl === 'explorer_expeditions') return { data: expData, error: expErr };
          return { data: petData, error: petErr };
        },
      };
    },
  });
  await assert.rejects(
    () => configureGateTownBoss({ labyrinthUnlocked: true }, 'u_gt', 11, 200, {
      supabase: mkSb({ expErr: { message: 'TIMEOUT' } }),
    }),
    /EXPLORER_CHECK_FAILED/,
  );
  await assert.rejects(
    () => configureGateTownBoss({ labyrinthUnlocked: true }, 'u_gt', 11, 200, {
      supabase: mkSb({ petData: null }),
    }),
    /PET_NOT_OWNED_FOR_LABYRINTH/,
  );
  await assert.rejects(
    () => configureGateTownBoss({ labyrinthUnlocked: true }, 'u_gt', 11, 200, {
      supabase: mkSb({ petData: { pet_id: 11, user_id: 'u_gt', status: 'injured' } }),
    }),
    /PET_BUSY_CANNOT_GUARD_LABYRINTH/,
  );

  // 3. 0-favorability Alliance rejected without fee & PG Stage 2 enforced without opts.seasonId
  await assert.rejects(
    () => signTradeCityAllianceOrContract({ seasonStage: 2, player: { player_id: 'p1', user_id: 'u1', meta: {} } }, 'u1', 8, 'alliance'),
    /INSUFFICIENT_CITY_FAVORABILITY/,
  );
  const pgStage1Tx = {
    query: async (sql) => {
      if (/FROM realm\.players/i.test(sql)) return { rows: [{ player_id: 'p1', season_id: 's1', user_id: 'u1', tri_linh: 50_000, meta: { city_favorability: { 8: 40 } } }] };
      if (/FROM realm\.seasons/i.test(sql)) return { rows: [{ current_stage: 1, starts_at: new Date(t1).toISOString() }] };
      return { rows: [] };
    },
  };
  await assert.rejects(
    () => signTradeCityAllianceOrContract(pgStage1Tx, 'u1', 8, 'alliance', { nowMs: t1 }),
    /STAGE_LOCKED_FOR_DIPLOMACY/,
  );

  // 4. PG hire_mercenaries persists into realm.army_units
  const armyQueries = [];
  const pgMercTx = {
    query: async (sql, params = []) => {
      armyQueries.push({ sql, params });
      if (/FROM realm\.players/i.test(sql)) return { rows: [{ player_id: 'p1', season_id: 's1', user_id: 'u1', tri_linh: 50_000, meta: {} }] };
      if (/FROM realm\.citadels/i.test(sql)) return { rows: [{ citadel_id: 'cit_1' }] };
      if (/UPDATE realm\.players/i.test(sql)) return { rows: [{ tri_linh: 48_700 }] };
      if (/INSERT INTO realm\.army_units/i.test(sql)) {
        return { rows: [{ unit_stack_id: params[0], unit_type: params[4], count: params[5] }] };
      }
      return { rows: [] };
    },
  };
  const hired = await signTradeCityAllianceOrContract(pgMercTx, 'u1', 19, 'hire_mercenaries', { count: 20 });
  assert.equal(hired.citadelId, 'cit_1');
  assert.equal(hired.armyUnitStack.count, 20);
  assert.ok(armyQueries.some((q) => /INSERT INTO realm\.army_units/i.test(q.sql)));

  // 5. PG executeTradeAtRegionalCity duplicate idempotencyKey does NOT deduct citadel inventory_json
  const tradeLedger = new Map([['dup-trade-1', { ledger_id: 'dup-trade-1', player_id: 'p1', tx_type: 'regional_trade' }]]);
  let citadelUpdateCalled = false;
  const pgTradeDupTx = {
    query: async (sql, params = []) => {
      if (/FROM realm\.players/i.test(sql)) return { rows: [{ player_id: 'p1', season_id: 's1', user_id: 'u1', tri_linh: 1000, meta: {} }] };
      if (/SELECT ledger_id, player_id, tx_type FROM realm\.economy_ledger/i.test(sql)) {
        const hit = tradeLedger.get(params[0]);
        return { rows: hit ? [hit] : [] };
      }
      if (/UPDATE realm\.citadels/i.test(sql)) {
        citadelUpdateCalled = true;
      }
      return { rows: [] };
    },
  };
  const dupTrade = await executeTradeAtRegionalCity(pgTradeDupTx, 'u1', 16, 'ref_01_luong_kho', 5, {
    deductInventory: true,
    idempotencyKey: 'dup-trade-1',
  });
  assert.equal(dupTrade.alreadyProcessed, true);
  assert.equal(citadelUpdateCalled, false);

  // 6. Operating Floor PG weekly_gross_tl derivation + excess TL cap protection + tlAmount < 10 rejection
  let floorPureTl = 70_002;
  const pgFloorTx = {
    query: async (sql) => {
      if (/FROM realm\.players/i.test(sql)) {
        return {
          rows: [{
            player_id: 'p_fl',
            season_id: 's1',
            user_id: 'u_fl',
            tri_linh: floorPureTl,
            pvp_spoils_tl: 0,
            weekly_lt_bridged: 59_500,
            weekly_lt_week: '2026-12-14',
            econ_tier: 'casual',
            meta: { discord_age_days: 90, bot_age_days: 60, active_days_this_week: 7 },
          }],
        };
      }
      if (/FROM realm\.citadels/i.test(sql)) return { rows: [{ citadel_id: 'cit_fl', level: 2 }] };
      if (/COALESCE\(SUM\(tl_delta\), 0\)/i.test(sql)) return { rows: [{ weekly_gross_tl: 100_000 }] };
      if (/SELECT ledger_id/i.test(sql)) return { rows: [] };
      if (/INSERT INTO realm\.economy_ledger/i.test(sql)) return { rows: [{ ledger_id: 'fl-1' }] };
      if (/UPDATE realm\.players/i.test(sql)) return { rows: [{ tri_linh: 0, weekly_lt_bridged: 60_000 }] };
      return { rows: [] };
    },
  };
  await assert.rejects(
    () => bridgeTriLinhToLinhThach('u_fl', 5, 'fl-too-small', {
      realmTx: pgFloorTx,
      allowManagedRealmTx: true,
      nowMs: Date.UTC(2026, 11, 14, 12, 0, 0),
      creditPublicLt: async () => {},
    }),
    /BRIDGE_AMOUNT_TOO_SMALL_FOR_PENALTY_RATE/,
  );

  // Remaining cap is 500 LT -> asking 50,000 TL under floor collapse only consumes 5,000 TL (500 * 10), never burning excess 45k!
  floorPureTl = 100_000;
  const cappedFloor = await bridgeTriLinhToLinhThach('u_fl', 50_000, 'fl-cap-1', {
    realmTx: pgFloorTx,
    allowManagedRealmTx: true,
    nowMs: Date.UTC(2026, 11, 14, 12, 0, 0),
    creditPublicLt: async () => {},
  });
  assert.equal(cappedFloor.breachedOperatingFloor, true);
  assert.equal(cappedFloor.ltOut, 500);
  assert.equal(cappedFloor.tlConsumed, 5_000);
  assert.equal(cappedFloor.citadelLevelDelta, -1); // Lv.2 -> Lv.1

  // 7. preferPureTlFirst fallback to pvpLootTl + evaluateAutoTradeRule invalid range guard
  const prefState = { pureTl: 1000, pvpLootTl: 1000, weeklyShopPurchases: {} };
  const prefBuy = await purchaseWebShopItem('u_pref', 'pet_star_stone', 'idem-pref-1', {
    preferPureTlFirst: true,
    fetchUserState: async () => ({ ...prefState }),
    debitRealmTl: async (d) => { prefState.pureTl -= d.pureSpent; prefState.pvpLootTl -= d.pvpSpent; },
    grantPublicItem: async () => ({ ok: true }),
  });
  assert.equal(prefBuy.pureTlSpentTl, 1000);
  assert.equal(prefBuy.pvpSpoilsSpentTl, 100);
  assert.throws(() => evaluateAutoTradeRule({ minMult: 1.5, maxMult: 1.2 }, 1.3), /INVALID_AUTO_TRADE_RULE/);
});

test('Fix Round 2: accepts real pg.Client, rejects real pg.Pool, clears idempotencyStore on managed tx rollback, and polishes', async () => {
  // 1. Real pg.Pool throws REALM_POOL_PASSED_AS_TX across Trade, Labyrinth, Bridge, and Shop
  const realPool = new pg.Pool({ connectionString: 'postgres://u:p@127.0.0.1:5432/db' });
  try {
    await assert.rejects(
      () => executeTradeAtRegionalCity(realPool, 'u_pg', 16, 'ref_01_luong_kho', 2),
      /REALM_POOL_PASSED_AS_TX/,
    );
    await assert.rejects(
      () => raidTempestLabyrinth(realPool, 'u_pg', { partyPower: 5000 }),
      /REALM_POOL_PASSED_AS_TX/,
    );
    await assert.rejects(
      () => bridgeTriLinhToLinhThach('u_pg', 5000, 'idem-real-pool', { realmTx: realPool }),
      /REALM_POOL_PASSED_AS_TX/,
    );
    await assert.rejects(
      () => purchaseWebShopItem('u_pg', 'enchant_stone', 'idem-real-pool-shop', { realmTx: realPool }),
      /REALM_POOL_PASSED_AS_TX/,
    );
  } finally {
    await realPool.end();
  }

  // 2. Real pg.Client (with stubbed .query) succeeds across Trade, Labyrinth, and managed Bridge
  const now = Date.UTC(2026, 11, 14, 12, 0, 0);
  const seasonStart = now - 5 * 86_400_000;
  const realClient = new pg.Client({ connectionString: 'postgres://u:p@127.0.0.1:5432/db' });
  const pgClientState = {
    tri_linh: 200_000,
    pvp_spoils_tl: 10_000,
    weekly_lt_bridged: 0,
    weekly_lt_week: '2026-12-14',
    ledger: new Map(),
  };
  realClient.query = async (sql, params = []) => {
    if (/FROM realm\.seasons/i.test(sql)) {
      return { rows: [{ current_stage: 2, starts_at: new Date(seasonStart).toISOString() }] };
    }
    if (/FROM realm\.players/i.test(sql)) {
      return {
        rows: [{
          player_id: 'p_real_client',
          season_id: 's1',
          user_id: 'u_real_client',
          tri_linh: pgClientState.tri_linh,
          pvp_spoils_tl: pgClientState.pvp_spoils_tl,
          weekly_lt_bridged: pgClientState.weekly_lt_bridged,
          weekly_lt_week: pgClientState.weekly_lt_week,
          econ_tier: 'midgame',
          meta: { discord_age_days: 90, bot_age_days: 60, active_days_this_week: 7 },
        }],
      };
    }
    if (/FROM realm\.citadels/i.test(sql)) return { rows: [{ citadel_id: 'cit_rc', level: 4 }] };
    if (/COALESCE\(SUM\(tl_delta\), 0\)/i.test(sql)) return { rows: [{ weekly_gross_tl: 0 }] };
    if (/SELECT ledger_id/i.test(sql)) {
      const hit = pgClientState.ledger.get(params[0]);
      return { rows: hit ? [hit] : [] };
    }
    if (/INSERT INTO realm\.economy_ledger/i.test(sql)) {
      if (pgClientState.ledger.has(params[0])) return { rows: [] };
      pgClientState.ledger.set(params[0], { ledger_id: params[0], player_id: params[2], tx_type: params[3] });
      return { rows: [{ ledger_id: params[0] }] };
    }
    if (/UPDATE realm\.players/i.test(sql)) {
      if (/tri_linh = tri_linh \+ \$1/i.test(sql)) {
        pgClientState.tri_linh += Number(params[0]);
      } else if (/tri_linh = tri_linh - \$1/i.test(sql)) {
        pgClientState.tri_linh -= Number(params[0]);
        pgClientState.weekly_lt_bridged += Number(params[2]);
      }
      return { rows: [{ tri_linh: pgClientState.tri_linh, weekly_lt_bridged: pgClientState.weekly_lt_bridged }] };
    }
    return { rows: [] };
  };

  const tradeClientRes = await executeTradeAtRegionalCity(realClient, 'u_real_client', 16, 'ref_01_luong_kho', 5, { nowMs: now });
  assert.ok(tradeClientRes.pureTlEarned > 0);
  const labClientRes = await raidTempestLabyrinth(realClient, 'u_real_client', { partyPower: 5000 }, now);
  assert.equal(labClientRes.victory, true);
  assert.equal(labClientRes.permanentLossCount, 0);

  let clientLt = 0;
  const bridgeClientRes = await bridgeTriLinhToLinhThach('u_real_client', 12_500, 'idem-real-client-1', {
    realmTx: realClient,
    allowManagedRealmTx: true,
    nowMs: now,
    creditPublicLt: async (_uid, lt) => { clientLt += lt; },
  });
  assert.equal(bridgeClientRes.ltOut, 10_000);
  assert.equal(clientLt, 10_000);

  // 3. Managed deps.realmTx + idempotencyStore outer rollback clears idempotencyStore & reverses public.*
  const mngBridgeIdem = new Set();
  let mngBridgeRollback = null;
  let mngBridgePublicLt = 0;
  await bridgeTriLinhToLinhThach('u_real_client', 12_500, 'idem-mng-rb-1', {
    realmTx: realClient,
    idempotencyStore: mngBridgeIdem,
    onRealmRollback: (fn) => { mngBridgeRollback = fn; },
    nowMs: now,
    creditPublicLt: async (_uid, lt) => { mngBridgePublicLt += lt; },
  });
  assert.equal(mngBridgeIdem.has('idem-mng-rb-1'), true);
  assert.equal(mngBridgePublicLt, 10_000);
  await mngBridgeRollback(new Error('OUTER_ROLLBACK'));
  assert.equal(mngBridgePublicLt, 0);
  assert.equal(mngBridgeIdem.has('idem-mng-rb-1'), false);

  // Retry succeeds cleanly with same key after rollback
  pgClientState.ledger.delete('idem-mng-rb-1');
  const retryBridge = await bridgeTriLinhToLinhThach('u_real_client', 12_500, 'idem-mng-rb-1', {
    realmTx: realClient,
    idempotencyStore: mngBridgeIdem,
    onRealmRollback: () => {},
    nowMs: now,
    creditPublicLt: async (_uid, lt) => { mngBridgePublicLt += lt; },
  });
  assert.equal(retryBridge.alreadyProcessed, false);
  assert.equal(mngBridgePublicLt, 10_000);

  // Managed Web Shop outer rollback clears idempotencyStore & reverses granted item, plus onRealmCommit deferral
  const mngShopIdem = new Set();
  let mngShopRollback = null;
  let mngShopCommit = null;
  let mngShopQty = 0;
  await purchaseWebShopItem('u_real_client', 'enchant_stone', 'idem-shop-mng-1', {
    realmTx: realClient,
    idempotencyStore: mngShopIdem,
    onRealmRollback: (fn) => { mngShopRollback = fn; },
    onRealmCommit: (fn) => { mngShopCommit = fn; },
    nowMs: now,
    qty: 2,
    fetchUserState: async () => ({ pureTl: 50_000, pvpLootTl: 0, weeklyShopPurchases: {} }),
    debitRealmTl: async () => {},
    grantPublicItem: async (_u, _it, q) => { mngShopQty += q; },
    refundPublicItem: async (_u, _it, q) => { mngShopQty -= q; },
  });
  // Deferred until onRealmCommit fires!
  assert.equal(mngShopIdem.has('idem-shop-mng-1'), false);
  assert.equal(mngShopQty, 2);
  await mngShopRollback(new Error('OUTER_SHOP_ROLLBACK'));
  assert.equal(mngShopQty, 0);
  assert.equal(mngShopIdem.has('idem-shop-mng-1'), false);
  await mngShopCommit();
  assert.equal(mngShopIdem.has('idem-shop-mng-1'), false); // Rolled back so commit hook stays no-op

  // Retry succeeds & commit hook commits idempotencyStore
  await purchaseWebShopItem('u_real_client', 'enchant_stone', 'idem-shop-mng-1', {
    realmTx: realClient,
    idempotencyStore: mngShopIdem,
    onRealmRollback: () => {},
    onRealmCommit: (fn) => { mngShopCommit = fn; },
    nowMs: now,
    qty: 2,
    fetchUserState: async () => ({ pureTl: 50_000, pvpLootTl: 0, weeklyShopPurchases: {} }),
    debitRealmTl: async () => {},
    grantPublicItem: async (_u, _it, q) => { mngShopQty += q; },
    refundPublicItem: async (_u, _it, q) => { mngShopQty -= q; },
  });
  await mngShopCommit();
  assert.equal(mngShopQty, 2);
  assert.equal(mngShopIdem.has('idem-shop-mng-1'), true);

  // 4. Minor polishes: non-numeric allianceFeeTl rejected & clock skew doesn't rewind last_labyrinth_settled_at
  await assert.rejects(
    () => signTradeCityAllianceOrContract(
      { seasonStage: 2, player: { player_id: 'p1', user_id: 'u1', meta: { city_favorability: { 8: 0 } } } },
      'u1',
      8,
      'alliance',
      { allianceFeeTl: 'not_a_number' },
    ),
    /INVALID_ALLIANCE_FEE/,
  );

  const futureSettledIso = new Date(now + 10 * 3_600_000).toISOString();
  const skewTx = {
    labyrinthUnlocked: true,
    freePet: true,
    lastSettledAt: futureSettledIso,
    player: { player_id: 'p_skew', user_id: 'u_skew', tri_linh: 0, meta: { last_labyrinth_settled_at: futureSettledIso } },
    labyrinth: {
      labyrinth_id: 'lab_skew',
      preset_id: 'lab_preset_slime_sanctuary',
      entry_fee_tl: 100,
      floor_depth: 3,
      total_visitors: 0,
      revenue_tl: 0,
      is_open: true,
      updated_at: futureSettledIso,
    },
  };
  await configureGateTownBoss(skewTx, 'u_skew', 11, 200, { nowMs: now });
  assert.equal(skewTx.player.meta.last_labyrinth_settled_at, futureSettledIso);
});




