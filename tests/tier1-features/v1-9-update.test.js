import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LATEST_VERSION,
  V19_CHANGELOG,
  getUpdateAckBundle,
} from '../../src/data/changelogs.js';
import { getWikiData } from '../../src/services/wikiService.js';
import {
  SHOP_CONSUMABLE_BY_ID,
  JOBS_CATALOG,
  WEEKLY_CONTRACTS_CONFIG,
} from '../../src/data/catalog.js';
import { buildV17SpecialConsumables } from '../../src/data/v17ExpansionCatalog.js';
import {
  DOIQUA_EXP_UNIT,
  DOIQUA_LINH_THACH_PER_UNIT,
  ROLL_SINGLE_COST,
  ROLL_TEN_COST,
} from '../../src/services/economyService.js';
import {
  BATTLE_WIN_LT_MIN,
  BATTLE_WIN_LT_MAX,
} from '../../src/services/battleEngine/battleService.js';
import { selectDailyQuestIds } from '../../src/services/questService.js';
import { STONE_TIERS } from '../../src/data/v16ExpansionCatalog.js';
import { TOTAL_DUNGEON_CLUES, generateDoorClue } from '../../src/data/v19DungeonClueBank.js';
import {
  __resetBetTestStore,
  convertBetChips,
  placeBetWager,
  buyBetShopItem,
  getBetHub,
} from '../../src/services/betService.js';
import {
  __resetDungeonTestStore,
  computeDungeonLtCap,
  getDungeonHub,
  startDungeonRun,
  chooseDungeonDoor,
  retreatDungeonRun,
} from '../../src/services/dungeonService.js';
import { PET_BOND_GIFT_CATALOG } from '../../src/data/v18PetBondCatalog.js';

test('Ver 1.9 Changelog & Wiki: version 1.9, bundle 1500 LT / 200 LQ / 5 TT, and STRICTLY omit secret minigame 45%/55%', () => {
  assert.equal(LATEST_VERSION, '1.9');
  assert.equal(V19_CHANGELOG.version, '1.9');
  const bundle = getUpdateAckBundle('1.9');
  assert.equal(bundle.linh_thach, 1500);
  assert.equal(bundle.farm_essence, 200);
  assert.equal(bundle.red_gold_crystals, 5);

  const fullChangelogText = JSON.stringify(V19_CHANGELOG);
  assert.doesNotMatch(fullChangelogText, /45%\s*\/\s*55%|coinflip|blackjack|slots|crash/i);

  const wikiText = JSON.stringify(getWikiData('kinh_te', 1));
  assert.doesNotMatch(wikiText, /45%\s*\/\s*55%/i);
});

test('Ver 1.9 Catalog & Economy constants: tickets 80/90, roll 80/90, doiqua 100, battle 40-50, dothach, jobs +15%, 7 daily / 4 weekly', () => {
  assert.equal(SHOP_CONSUMABLE_BY_ID.gacha_ticket_equip.price, 80);
  assert.equal(SHOP_CONSUMABLE_BY_ID.gacha_ticket_pet.price, 80);
  assert.equal(SHOP_CONSUMABLE_BY_ID.gacha_ticket_domain.price, 90);
  const specialById = Object.fromEntries(buildV17SpecialConsumables().map((c) => [c.item_id, c]));
  assert.equal(specialById.unique_selector_card.admin_only, true);
  assert.equal(specialById.pet_bond_card.item_id, 'pet_bond_card');
  assert.equal(PET_BOND_GIFT_CATALOG.pet_bond_card.points, 250);
  assert.equal(PET_BOND_GIFT_CATALOG.pet_bond_card.capped, false);

  assert.equal(DOIQUA_EXP_UNIT, 1000);
  assert.equal(DOIQUA_LINH_THACH_PER_UNIT, 100);
  assert.equal(ROLL_SINGLE_COST, 80);
  assert.equal(ROLL_TEN_COST, 720);
  assert.equal(BATTLE_WIN_LT_MIN, 40);
  assert.equal(BATTLE_WIN_LT_MAX, 50);

  for (const job of JOBS_CATALOG) {
    assert.equal(job.ltMin % 10, 0);
    assert.equal(job.ltMax % 10, 0);
  }
  assert.ok(WEEKLY_CONTRACTS_CONFIG.dungeon_explorer);
  assert.equal(selectDailyQuestIds('757091869183311872', '2026-11-30').length, 7);

  // Stone cutting empty_rate -10pp (0.28, 0.24, 0.22, 0.20)
  assert.deepEqual(
    STONE_TIERS.map((t) => t.empty_rate),
    [0.28, 0.24, 0.22, 0.20]
  );
});

test('Ver 1.9 /bet flow: convert, wager, shop -10% & pet_bond_card 1/day cap', async () => {
  __resetBetTestStore({
    users: {
      u1: { user_id: 'u1', linh_thach: 10000, bet_chips: 0, bet_win_streak: 0, bet_weekly_profit: 0 },
    },
    nowMs: Math.floor(1796000000000 / 210000) * 210000 + 30000,
  });

  const hub0 = await getBetHub('u1');
  assert.equal(hub0.success, true);

  const conv1 = await convertBetChips('u1', 'lt_to_chip', 5000);
  assert.equal(conv1.success, true);
  assert.equal(conv1.linh_thach, 5000);
  assert.equal(conv1.bet_chips, 5000);

  const wager = await placeBetWager('u1', 'A', 500);
  assert.equal(wager.success, true);
  assert.equal(wager.bet_chips, 4500);

  const dupWager = await placeBetWager('u1', 'B', 100);
  assert.equal(dupWager.success, false);

  const buyCard = await buyBetShopItem('u1', 'pet_bond_card', 1);
  assert.equal(buyCard.success, true);
  assert.equal(buyCard.bet_chips, 1000);

  const buyCardAgain = await buyBetShopItem('u1', 'pet_bond_card', 1);
  assert.equal(buyCardAgain.success, false);

  const cashout = await convertBetChips('u1', 'chip_to_lt', 1000);
  assert.equal(cashout.success, true);
  assert.equal(cashout.fee, 150);
  assert.equal(cashout.ltGain, 850);

  __resetBetTestStore(null);
});

test('Ver 1.9 /dungeon flow: >2800 clues, CP scaling 1k-4k, doors, retreat 100%', async () => {
  assert.ok(TOTAL_DUNGEON_CLUES >= 2800, `Expected >= 2800 clues, got ${TOTAL_DUNGEON_CLUES}`);
  assert.equal(computeDungeonLtCap(0), 1000);
  assert.equal(computeDungeonLtCap(200000), 4000);

  const clue = generateDoorClue('chest_buff');
  assert.ok(typeof clue.text === 'string' && clue.text.length > 10);

  __resetDungeonTestStore({
    users: { u1: { user_id: 'u1', linh_thach: 0 } },
    combatPowerByUser: { u1: 200000 },
  });

  const hub = await getDungeonHub('u1');
  assert.equal(hub.success, true);
  assert.equal(hub.status, 'idle');

  const started = await startDungeonRun('u1');
  assert.equal(started.success, true);
  assert.equal(started.floor, 1);
  assert.equal(started.doors.length, 3);

  const step1 = await chooseDungeonDoor('u1', 0);
  assert.equal(step1.success, true);

  if (step1.status === 'active') {
    const ret = await retreatDungeonRun('u1');
    assert.equal(ret.success, true);
    assert.equal(ret.status, 'retreated');
    assert.equal(ret.ui_state, 'ended');
  }

  __resetDungeonTestStore(null);
});

test('Ver 1.9.1 /bet loadouts + 15s lock + /dungeon ui_state + BotGhost {user_id} parity', async () => {
  const fs = await import('node:fs');
  const deployScript = fs.readFileSync('scripts/deploy_v1_9_botghost.mjs', 'utf8');
  assert.equal(/userId[^}\n]*\{user\.id\}/.test(deployScript), false, 'deploy_v1_9_botghost.mjs must NEVER pass {user.id} as userId');
  assert.equal(deployScript.includes('/hub/{user.id}'), false, 'deploy_v1_9_botghost.mjs must NEVER pass {user.id} in URLs');

  __resetBetTestStore({
    users: { u1: { user_id: 'u1', linh_thach: 0, bet_chips: 2000, bet_win_streak: 0, bet_weekly_profit: 0 } },
    nowMs: 1795900000000,
  });
  const hub = await getBetHub('u1');
  assert.equal(hub.success, true);
  assert.ok(hub.match.botA.weaponName && hub.match.botA.domainName, 'Bet botA must have full weapon + domain loadout');
  assert.ok(hub.match.botB.weaponName && hub.match.botB.domainName, 'Bet botB must have full weapon + domain loadout');
  assert.equal(hub.description.includes('Quầy Đổi Chip'), false, 'Bet hub text must NOT clutter with Quầy Đổi Chip list');
  assert.equal(hub.description.includes('[ui_info]'), false, 'Bet hub must NEVER render literal [ui_info]');
  assert.ok(String(hub.image_url).includes('/api/bet/card/'), 'Bet hub must use /api/bet/card/ Battle Preview Card');

  // Test 30s post-result cooldown before next epoch (210s cycle -> at remaining = 25s <= 30s)
  const { BET_EPOCH_MS: betEpochMs } = await import('../../src/data/v19BetCatalog.js');
  __resetBetTestStore({
    users: { u1: { user_id: 'u1', linh_thach: 0, bet_chips: 2000, bet_win_streak: 0, bet_weekly_profit: 0 } },
    nowMs: Math.floor(1795900000000 / betEpochMs) * betEpochMs + (betEpochMs - 25000),
  });
  const locked = await placeBetWager('u1', 'A', 500);
  assert.equal(locked.success, false, 'Wager must be locked during 30s post-result cooldown');
  const cdHub = await getBetHub('u1');
  assert.equal(cdHub.phase, 'fighting', 'Hub must be in fighting/cooldown phase during last 30s');
  assert.ok(cdHub.top_text.includes('Đợi 25s'), 'Hub top_text must show 25s cooldown countdown');
  __resetBetTestStore(null);

  __resetDungeonTestStore({
    users: { u1: { user_id: 'u1', linh_thach: 0 } },
    combatPowerByUser: { u1: 120000 },
  });
  const dgHub = await getDungeonHub('u1');
  assert.equal(dgHub.ui_state, 'hub');
  assert.equal(dgHub.description.includes('[ui_info]'), false);
  const dgStart = await startDungeonRun('u1');
  assert.equal(dgStart.ui_state, 'doors');
  __resetDungeonTestStore(null);
});

test('Ver 1.9.2 uiEm(ui_sparkle) fallback & /wiki glossary completeness', async () => {
  const { uiEm } = await import('../../src/config/emojiHelper.js');
  const { getWikiData } = await import('../../src/services/wikiService.js');

  assert.notEqual(uiEm('ui_sparkle'), '[ui_sparkle]');
  assert.notEqual(uiEm('ui_info'), '[ui_info]');

  const p1 = getWikiData('glossary', 1);
  const p2 = getWikiData('glossary', 2);
  const p4 = getWikiData('glossary', 4);
  const combined = [p1, p2, p4]
    .map((p) => `${p.v2.header}\n${p.v2.block_1}\n${p.v2.block_2}\n${p.v2.footer}`)
    .join('\n');

  assert.ok(combined.includes('55%/món'), 'Glossary must document 55%/món per-item CC roll');
  assert.ok(combined.includes('10 Debuff'), 'Glossary must document Thanh Tẩy 10 Debuff');
  assert.ok(combined.includes('Kết Liễu Tức Thì'), 'Glossary must document Kết Liễu Tức Thì');
  assert.ok(combined.includes('Mị Hoặc Phản Phệ'), 'Glossary must document Mị Hoặc Phản Phệ');
  assert.ok(combined.includes('Xuyên Giảm ST'), 'Glossary must document Xuyên Giảm ST');
  assert.ok(combined.includes('/dungeon'), 'Glossary must document /dungeon rules');
});

test('Ver 1.9.2 /dungeon terminal result idempotency against double-click', async () => {
  __resetDungeonTestStore({
    users: { u1: { user_id: 'u1', linh_thach: 0 } },
    combatPowerByUser: { u1: 120000 },
  });
  await startDungeonRun('u1');
  const ret = await retreatDungeonRun('u1');
  assert.equal(ret.status, 'retreated');

  // Immediate duplicate click on door or retreat within 25s must return cached terminal result instead of "Chưa vào Bí Cảnh"
  const dupDoor = await chooseDungeonDoor('u1', 0);
  assert.equal(dupDoor.status, 'retreated');
  assert.equal(dupDoor.success, true);

  const dupRet = await retreatDungeonRun('u1');
  assert.equal(dupRet.status, 'retreated');
  assert.equal(dupRet.success, true);

  __resetDungeonTestStore(null);
});

test('Tower floor >=150 secret 1% Fuyumi 67M cameo excludes %5/%10 floors & stays omitted from /updates', async () => {
  const {
    shouldSpawnFuyumiTowerCameo,
    buildFuyumiTowerCameoGuardian,
  } = await import('../../src/services/questService.js');

  assert.equal(shouldSpawnFuyumiTowerCameo(149, () => 0), false);
  for (const f of [150, 155, 160, 165, 200, 250, 300, 500]) {
    assert.equal(shouldSpawnFuyumiTowerCameo(f, () => 0), false, `Floor ${f} must never spawn cameo`);
  }
  for (const f of [151, 154, 159, 499]) {
    assert.equal(shouldSpawnFuyumiTowerCameo(f, () => 0.005), true, `Floor ${f} should spawn at 0.5% roll`);
    assert.equal(shouldSpawnFuyumiTowerCameo(f, () => 0.01), false, `Floor ${f} must not spawn at >= 1%`);
  }

  const g = await buildFuyumiTowerCameoGuardian(151);
  assert.equal(g.petType, 'cuu_vi_hong_ho');
  assert.ok(g.powerScore >= 67000000);
  assert.equal(g.equipment.weapon.item_id, 'weapon_mythic_1');
  assert.equal(g.equipment.gem.item_id, 'gem_mythic_3');
  assert.equal(g.equipment.soul.item_id, 'soul_mythic_1');
  assert.equal(g.domainLoadout.domain.domain_id, 'domain_fuyumi_cuu_vi_hong_mong');

  const logJoined = JSON.stringify(V19_CHANGELOG);
  assert.equal(logJoined.includes('Fuyumi') || logJoined.includes('67m'), false);
});

test('Ver 1.9.3 /bet V2 ACK + ^[AB]$ + flat choices & /dungeon ?q=fast render', async () => {
  const fs = await import('node:fs');
  const deployScript = fs.readFileSync('scripts/deploy_v1_9_botghost.mjs', 'utf8');
  const dungeonSrc = fs.readFileSync('src/services/dungeonService.js', 'utf8');

  assert.ok(deployScript.includes('bet_ack_msg'), '/bet must emit instant V2 ACK bet_ack_msg');
  assert.ok(deployScript.includes('^[AB]$'), '/bet quick condition must match ^[AB]$');
  assert.equal(/choices:\s*\[\s*\{/.test(deployScript), false, 'BotGhost option choices must be flat string arrays');
  assert.equal(/style:\s*'LINK'/.test(deployScript), false, 'Components V2 messages must NOT include style: LINK buttons');
  assert.ok(dungeonSrc.includes('?q=fast'), '/dungeon battle card URL must use ?q=fast');
  assert.ok(dungeonSrc.includes("renderTarget: 'dungeon_card'"), '/dungeon fast render must route via renderTarget dungeon_card');
});

test('Ver 1.9.4 /bet Modals, 1.0x card render & spoiler-free Pre-Battle Web HAX Inspector', async () => {
  const fs = await import('node:fs');
  const { renderPreBattleLoadoutHtml } = await import('../../src/services/battleService.js');
  const { resolveBetBattle } = await import('../../src/services/betService.js');
  const deployScript = fs.readFileSync('scripts/deploy_v1_9_botghost.mjs', 'utf8');
  const betSrc = fs.readFileSync('src/services/betService.js', 'utf8');
  const dungeonSrc = fs.readFileSync('src/services/dungeonService.js', 'utf8');

  for (const modalId of ['bet_m_conv_lt', 'bet_m_cash_lt', 'bet_m_a', 'bet_m_b', 'bet_m_shop']) {
    assert.ok(deployScript.includes(modalId), `deploy script must include modal ${modalId}`);
  }
  assert.equal(deployScript.includes('Đổi 500'), false, 'fixed 500 convert button must be removed');
  assert.equal(deployScript.includes('Cược Cửa A (500)'), false, 'fixed 500 wager button must be removed');
  assert.ok(betSrc.includes("renderTarget: 'bet_card'"), '/bet card render must route via renderTarget bet_card');
  assert.ok(betSrc.includes('Soi Full HAX & Trang Bị Phiên'), '/bet hub must link to pre-battle HAX inspector');
  assert.ok(betSrc.includes('Xem Kết Quả Phiên Trước'), '/bet hub must link to previous epoch result');
  assert.ok(dungeonSrc.includes('/dungeon/boss-loadout/'), '/dungeon Floor 12 must link to boss-loadout');

  const resolved = await resolveBetBattle(999);
  const sim = resolved.battleResult;
  const html = renderPreBattleLoadoutHtml(sim, {
    title: 'Soi Cửa Phiên Cược #999',
    countdownSec: 120,
  });

  assert.ok(html.includes('roster-details') && html.includes('<details class="roster-details" open>'));
  assert.ok(html.includes(sim.combatants.attacker.name) && html.includes(sim.combatants.defender.name));
  assert.ok(html.includes('Mở kết quả sau: 120s'));
  assert.equal(html.includes('winner-box'), false, 'Pre-Battle HTML must NOT contain winner-box');
  assert.equal(html.includes('turnLogEvents'), false, 'Pre-Battle HTML must NOT contain turnLogEvents');
  assert.equal(html.includes('renderAllUrl'), false, 'Pre-Battle HTML must NOT contain renderAllUrl');
  assert.equal(html.includes('Khai Trận HAX'), false, 'Pre-Battle HTML must NOT leak opening battle events');

  const { BET_EPOCH_MS, BET_RESULT_COOLDOWN_SECONDS, BET_CASHOUT_FEE_RATE, BET_DAILY_WIN_CHIP_CAP } = await import('../../src/data/v19BetCatalog.js');
  const { BET_LOCK_SECONDS, convertBetChips, placeBetWager, getBetHub, __resetBetTestStore } = await import('../../src/services/betService.js');
  const { BATTLE_LOG_TTL_MS } = await import('../../src/services/battleEngine/battleLogStore.js');
  assert.equal(BET_EPOCH_MS, 210 * 1000, '/bet cycle must be 3m betting + 30s cooldown = 210s');
  assert.equal(BET_RESULT_COOLDOWN_SECONDS, 30, '/bet result cooldown must be 30s');
  assert.equal(BET_LOCK_SECONDS, 30, 'BET_LOCK_SECONDS must be 30s');
  assert.equal(BET_CASHOUT_FEE_RATE, 0.15, 'Chip -> LT tax must be 15% (Ver 2.7)');
  assert.equal(BET_DAILY_WIN_CHIP_CAP, 5000, 'Daily bet win chip cap must be 5000');
  assert.equal(BATTLE_LOG_TTL_MS, 6 * 60 * 60 * 1000, 'Web battle log TTL must be 6 hours');

  // Test 15% cashout tax & 5,000/day win chip cap
  const baseNow = Math.floor(1796000000000 / BET_EPOCH_MS) * BET_EPOCH_MS + 30000;
  const todayVn = new Date(baseNow + 7 * 3600 * 1000).toISOString().slice(0, 10);
  __resetBetTestStore({
    users: {
      u_tax: { user_id: 'u_tax', linh_thach: 0, bet_chips: 2000, bet_win_streak: 0, bet_weekly_profit: 0, bet_daily_won_chips: 4500, bet_daily_won_date: todayVn },
      u_cap: { user_id: 'u_cap', linh_thach: 0, bet_chips: 2000, bet_win_streak: 0, bet_weekly_profit: 0, bet_daily_won_chips: 5000, bet_daily_won_date: todayVn },
    },
    nowMs: baseNow,
  });
  const cashRes = await convertBetChips('u_tax', 'chip_to_lt', 1000);
  assert.equal(cashRes.success, true);
  assert.equal(cashRes.fee, 150);
  assert.equal(cashRes.ltGain, 850);
  assert.equal(cashRes.bet_chips, 1000);

  const capBlocked = await placeBetWager('u_cap', 'A', 500);
  assert.equal(capBlocked.success, false, 'Must block betting when daily win cap 5000/5000 reached');
  const capHub = await getBetHub('u_tax');
  assert.ok(capHub.top_text.includes('4.500/5.000') && capHub.top_text.includes('5%'));
  __resetBetTestStore(null);
  for (const cls of ['.equip-row', '.dom-sub', '.slot-pill', '.grade-pill', '.dom-sub-desc']) {
    assert.ok(html.includes(cls), `Pre-Battle HTML must include CSS ${cls}`);
  }

  const petBondSrc = fs.readFileSync('src/services/petBondService.js', 'utf8');
  assert.equal(/user_inventory['"]\)\.insert\(\{[^}]*\bcategory\s*:/.test(betSrc), false, 'betService.js must use item_category, never category');
  assert.equal(/user_inventory['"]\)\.insert\(\{[^}]*\bcategory\s*:/.test(dungeonSrc), false, 'dungeonService.js must use item_category, never category');
  assert.ok(petBondSrc.includes("'pet_bond_card'"), 'petBondService.js fetchUserAndActivePet must query pet_bond_card');

  const { computeBetMatchup } = await import('../../src/services/betService.js');
  let mirrorPets = 0;
  let dupEquips = 0;
  let dupDoms = 0;
  for (let ep = 1000; ep < 1100; ep += 1) {
    const m = computeBetMatchup(ep);
    assert.equal(m.isMismatch, false, `epoch ${ep} must not be mismatch`);
    assert.equal(m.modeLabel, '100% Cân Sức');
    assert.equal(m.botA.level, m.botB.level);
    assert.equal(m.botA.star, m.botB.star);
    assert.equal(m.botA.grade, m.botB.grade);
    assert.equal(m.botA.isUniqueTier, m.botB.isUniqueTier);
    if (m.botA.petType === m.botB.petType) mirrorPets += 1;
    if (m.botA.weaponId === m.botB.weaponId || m.botA.gemId === m.botB.gemId || m.botA.soulId === m.botB.soulId) dupEquips += 1;
    if (m.botA.domainId === m.botB.domainId || m.botA.senseId === m.botB.senseId || m.botA.realmId === m.botB.realmId) dupDoms += 1;
  }
  assert.ok(mirrorPets <= 8, `mirrorPets across 100 epochs must be rare (got ${mirrorPets})`);
  assert.equal(dupEquips, 0, 'equipment must never duplicate between A & B');
  assert.equal(dupDoms, 0, 'domain/sense/realm must never duplicate between A & B');

  const { buildBetPreviewResult, deriveBetBattleSeed } = await import('../../src/services/betService.js');
  const { getCachedBattleReport } = await import('../../src/services/battleEngine/battleService.js');
  const preview = await buildBetPreviewResult(1200);
  assert.equal(getCachedBattleReport('bet_1200'), null, 'buildBetPreviewResult must NOT populate battleReportCache');
  assert.ok(preview.battleResult.combatants.attacker.atk > 1000, 'Bot ATK must be Lv82-88 scaled, not Lv1 raw');
  assert.ok(Number.isInteger(deriveBetBattleSeed(1200)) && deriveBetBattleSeed(1200) > 0);

  const serverSrc = fs.readFileSync('src/server.js', 'utf8');
  assert.ok(serverSrc.includes('getBetBattleLockState'), 'server.js must enforce getBetBattleLockState across battle log/report endpoints');
  assert.ok(serverSrc.includes('buildBetPreviewResult'), 'server.js must use buildBetPreviewResult during betting phase');
});

test('Ver 1.9.5 Instant pre-lock Tay Hắc Ám fixed 7s interception, double-click coalescing, priority lock & graph validation', async () => {
  const {
    rollGacha,
    claimDarkHandRoll,
    DARK_HAND_WINDOW_MS,
    DARK_HAND_GRACE_MS,
    __resetRollSpamTracker,
    __runWithUserLockForTest,
  } = await import('../../src/services/economyService.js');
  const { patchRollTreeV19 } = await import('../../scripts/deploy_v1_9_botghost.mjs');
  const { GraphBuilder, validateGraph } = await import('../../scripts/ga_builder_lib.mjs');
  __resetRollSpamTracker();

  assert.equal(DARK_HAND_WINDOW_MS, 7000);
  assert.equal(DARK_HAND_GRACE_MS, 500);

  // 1. Pre-lock instant interception + zero client-clock drift (<t:UNIX:R>)
  await rollGacha('888000111222333444', { pool: 'equipment', count: 1, rng: () => 0 });
  const spamRes = await rollGacha('888000111222333444', { pool: 'equipment', count: 1, rng: () => 0 });
  assert.equal(spamRes.success, true);
  assert.equal(spamRes.dark_hand_triggered, true);
  assert.equal(spamRes.has_dark_hand, 'true');
  assert.ok(spamRes.dark_hand_escrow_id.startsWith('dh_888000111222333444_'));
  assert.ok(spamRes.dark_hand_expires_unix > 0);
  assert.equal(spamRes.dark_hand_alert_desc.includes('<t:'), false, 'must NOT emit client-clock <t:UNIX:R> that drifts to 20s');
  assert.ok(spamRes.dark_hand_alert_desc.includes('7 giây'));

  // 2. Wrong user & unknown escrow rejected; rapid double-click on same escrow coalesces cleanly
  const wrongUser = await claimDarkHandRoll('999000111222333444', spamRes.dark_hand_escrow_id);
  assert.equal(wrongUser.success, false);
  const missingEscrow = await claimDarkHandRoll('888000111222333444', 'dh_nonexistent');
  assert.equal(missingEscrow.success, false);

  const [claimA, claimB] = await Promise.all([
    claimDarkHandRoll('888000111222333444', spamRes.dark_hand_escrow_id),
    claimDarkHandRoll('888000111222333444', spamRes.dark_hand_escrow_id),
  ]);
  assert.strictEqual(claimA.title, claimB.title, 'double-click must coalesce onto same claim result');
  assert.notEqual(claimB.title.includes('Quá Muộn'), true, 'second click must NOT flash Quá Muộn over rl_ack');

  // 3. Priority mutex ordering: priority=true jumps ahead of queued normal tasks
  const order = [];
  const p1 = __runWithUserLockForTest('777000111222333444', async () => {
    order.push('first');
    await new Promise((r) => setTimeout(r, 25));
  });
  const p2 = __runWithUserLockForTest('777000111222333444', async () => {
    order.push('normal_queued');
  });
  const p3 = __runWithUserLockForTest('777000111222333444', async () => {
    order.push('priority_claim');
  }, { priority: true });
  await Promise.all([p1, p2, p3]);
  assert.deepEqual(order, ['first', 'priority_claim', 'normal_queued']);

  // 4. BotGhost /roll patch validation: exact ack + error fallback chain, zero {user.id}
  const gb = new GraphBuilder();
  const root = gb.rootSlash('roll', 'test');
  gb.errorHandlerWait();
  const ack = gb.act('rl_ack', 'advanced_message', { action_id: 'rl_ack', target: { reply: true }, message: { content: '', embeds: [{ title: 'ack' }] } });
  const api = gb.act('rl_api', 'api_action', { name: 'roll_res', request_options: { method: 'POST', url: 'https://example.com' } });
  const { condId: gateId, no: gateNo } = gb.cmp('rl_gate', '{roll_res.response.needs_update_ack}', 'true', 'equal_to');
  const edit = gb.act('rl_edit', 'advanced_message', { editId: 'rl_ack', target: { editId: 'rl_ack' }, message: { content: '', embeds: [{ title: '{roll_res.response.message}' }] } });
  gb.chain([root, ack, api, gateId]);
  gb.link(gateNo, edit);
  const patched = patchRollTreeV19(gb.elements());
  assert.deepEqual(validateGraph(patched), []);
  assert.equal(JSON.stringify(patched).includes('{user.id}'), false);
  const edgePairs = new Set(patched.filter((e) => e.source).map((e) => `${e.source}->${e.target}`));
  assert.ok(edgePairs.has('rl_gate_no->roll_dark_hand_cond'));
  assert.ok(edgePairs.has('roll_dark_hand_btn->roll_dark_hand_ack_msg'));
  assert.ok(edgePairs.has('roll_dark_hand_ack_msg->roll_dark_hand_api'));
  assert.ok(edgePairs.has('roll_dark_hand_api->roll_dark_hand_has_ok'));
  assert.ok(edgePairs.has('roll_dark_hand_has_ok_yes->roll_dark_hand_msg'));
  assert.ok(edgePairs.has('roll_dark_hand_has_ok_no->roll_dark_hand_err_msg'));

  __resetRollSpamTracker();
});

test('Ver 1.9.5 /use item & category normalization + safe image_url/has_image + NaN quantity guard', async () => {
  const { normalizeUseItemId, normalizeUseCategory, useConsumableItem } = await import('../../src/services/useService.js');
  assert.equal(normalizeUseItemId('pet_bond_card'), 'pet_bond_card');
  assert.equal(normalizeUseItemId('  `pet_bond_card`  '), 'pet_bond_card');
  assert.equal(normalizeUseItemId('Thẻ Thiện Cảm Linh Thú'), 'pet_bond_card');
  assert.equal(normalizeUseItemId('Thẻ Triệu Hồi Độc Nhất'), 'unique_selector_card');
  assert.equal(normalizeUseCategory('Linh Thú (Pet)'), 'pet');
  assert.equal(normalizeUseCategory('Vũ Khí'), 'weapon');
  assert.equal(normalizeUseCategory(''), 'pet');

  const res = await useConsumableItem('invalid_uid_test', {
    itemId: 'pet_bond_card',
    category: 'Linh Thú (Pet)',
    quantity: '{option_so_luong}',
  });
  assert.equal(res.image_url, '');
  assert.equal(res.has_image, 'false');
  assert.notEqual(res.error, 'INVALID_QUANTITY');
});
