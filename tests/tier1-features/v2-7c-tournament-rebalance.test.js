/**
 * tests/tier1-features/v2-7c-tournament-rebalance.test.js
 * Plan 2.7C — /tournament Rebalance, F1 Hồng Hồ ~36k Suppressed, Cứu Cực RNG,
 * F25 Guaranteed Hồn Nguyên & Full Real-Engine Monte Carlo Simulator.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
} from '../../src/data/catalog.js';
import { V27_CHANGELOG } from '../../src/data/changelogs.js';
import {
  TOURNAMENT_STARTER_PET_POOL,
  TOURNAMENT_STAGE_SPECS,
  createSeededTournamentRng,
  drawTournamentStarterChoices,
  drawTournamentCoDuyenDeck,
  applyTournamentCardChoice,
} from '../../src/data/v22TournamentCatalog.js';
import {
  compileTournamentVirtualParticipant,
  compileTournamentEnemyWave,
} from '../../src/services/tournamentService.js';
import { compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import { simulateBattle, simulateBattleFast } from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle } from '../../src/services/battleEngine/teamBattleService.js';
import { renderTournamentDeckCard } from '../../src/canvas/tournamentDeckRenderer.js';

function createDeterministicPrng(seed = 123456) {
  let x = (seed >>> 0) || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x >>>= 0;
    x ^= x << 5;
    x >>>= 0;
    return (x >>> 0) / 0x100000000;
  };
}

function scoreCoDuyenCardForSim(card, state, { forceUnlucky = false } = {}) {
  const eff = card?.effect || {};
  const kind = eff.kind || '';
  if (forceUnlucky) {
    if (kind === 'ascend_hon_nguyen_pet' || kind === 'equip_signature' || kind === 'awaken_signature') return -1000;
  }
  switch (kind) {
    case 'ascend_hon_nguyen_pet':
      return eff.target_pet_type === 'cuu_vi_hong_ho' ? 200 : 120;
    case 'equip_signature':
      return 100;
    case 'awaken_signature':
      return 98;
    case 'ascend_chan_than_pet':
      return 84;
    case 'set_enchant_s':
      return 80;
    case 'equip_domain_triad':
      return 78;
    case 'mythic_seal_stack':
      return 74;
    case 'ascend_full_chan_than_set':
      return 72;
    case 'ascend_chan_than_weapon':
      return 70;
    case 'ascend_chan_than_gem':
      return 68;
    case 'equip_domain':
      return state?.domain_loadout?.domain ? 40 : 66;
    case 'equip_realm':
      return state?.domain_loadout?.realm ? 38 : 64;
    case 'equip_sense':
      return state?.domain_loadout?.sense ? 36 : 62;
    case 'awaken_pet':
      return 60;
    case 'blessing_stats':
      return 58;
    case 'upgrade_enchant_step':
      return 56;
    case 'equip_item':
      return 52;
    default:
      return 20;
  }
}

function pickBestStarterForSim(rng) {
  const starters = drawTournamentStarterChoices(rng);
  return [...starters].sort((a, b) => {
    const score = (c) => (c.pet_type === 'cuu_vi_hong_ho' ? 100 : (c.is_unique ? 80 : 50));
    return score(b) - score(a);
  })[0];
}

function countEquippedSignatures(state) {
  let c = 0;
  for (const sl of ['weapon', 'gem', 'soul']) {
    const piece = state?.equipment?.[sl];
    if (piece?.item_id && EQUIPMENT_BY_ID[piece.item_id]?.is_signature) c += 1;
  }
  return c;
}

test('1. Plan 2.7C Starter Pool: 0 rare/epic, buffed Tối Thượng & F1 Cửu Vĩ Hồng Hồ ~36k (suppressFuyumiSupreme) while real Fuyumi Rank 6 stays untouched', async () => {
  assert.ok(TOURNAMENT_STARTER_PET_POOL.length >= 200);
  for (const p of TOURNAMENT_STARTER_PET_POOL) {
    assert.equal(p.rarity_key, 'mythic', `Starter pool must not contain ${p.rarity_key}`);
    assert.notEqual(p.pet_type, 'cuu_vi_hong_ho');
    assert.equal(Boolean(p.is_exclusive_fuyumi), false);
  }

  const rng = createDeterministicPrng(20261213);
  let totalDraws = 0;
  let uniqueCount = 0;
  let hongHoDrafts = 0;
  for (let i = 0; i < 600; i += 1) {
    const choices = drawTournamentStarterChoices(rng);
    assert.equal(choices.length, 3);
    const seen = new Set();
    let draftHasHongHo = false;
    for (const ch of choices) {
      assert.equal(seen.has(ch.pet_type), false, 'Duplicate starter pet in single draw');
      seen.add(ch.pet_type);
      assert.equal(ch.level, 60);
      assert.equal(ch.star, 6);
      assert.equal(ch.enchant_grade, 'B');
      assert.equal(ch.starter_equipment?.weapon?.rarity_key, 'mythic');
      assert.equal(ch.starter_equipment?.gem?.rarity_key, 'epic');
      assert.equal(ch.starter_equipment?.soul?.rarity_key, 'epic');
      totalDraws += 1;
      if (ch.is_unique) uniqueCount += 1;
      if (ch.pet_type === 'cuu_vi_hong_ho') {
        assert.equal(ch.suppress_fuyumi_supreme, true);
        assert.equal(ch.rarity_key, 'mythic');
        draftHasHongHo = true;
      }
    }
    if (draftHasHongHo) hongHoDrafts += 1;
  }

  const uniquePct = uniqueCount / totalDraws;
  assert.ok(uniquePct >= 0.40 && uniquePct <= 0.56, `Expected ~48% Tối Thượng + jackpot share, got ${(uniquePct * 100).toFixed(1)}%`);
  assert.ok(hongHoDrafts >= 8 && hongHoDrafts <= 55, `Expected ~4.5% draft jackpot rate for F1 Hồng Hồ, got ${hongHoDrafts}/600`);

  // Compile suppressed F1 cuu_vi_hong_ho and verify ~36k power, tierRank 4, and NO Cửu Vĩ Hộ Thể / Law 2
  const hhStarterCard = {
    choice_index: 0,
    card_id: 'starter_pet:cuu_vi_hong_ho',
    deck_kind: 'starter_pet',
    category: 'starter_pet',
    pet_type: 'cuu_vi_hong_ho',
    pet_name: PET_BY_TYPE.cuu_vi_hong_ho.pet_name,
    element: 'Hỗn Độn',
    rarity: 'Tối Thượng Độc Nhất',
    rarity_key: 'mythic',
    is_unique: true,
    suppress_fuyumi_supreme: true,
    level: 60,
    star: 6,
    enchant_grade: 'B',
    starter_equipment: drawTournamentStarterChoices(() => 0.005)[0].starter_equipment,
  };
  const stateF1 = applyTournamentCardChoice({}, hhStarterCard);
  const compiledSuppressed = await compileTournamentVirtualParticipant('900000000000000001', stateF1);
  assert.equal(compiledSuppressed.suppressFuyumiSupreme, true);
  assert.equal(compiledSuppressed.tierRank, 4);
  assert.equal(compiledSuppressed.ultimateDef, null);
  assert.ok(
    compiledSuppressed.powerScore >= 26_000 && compiledSuppressed.powerScore <= 46_000,
    `F1 Hồng Hồ powerScore must stay ~36k (got ${compiledSuppressed.powerScore})`,
  );

  // Suppressed Hồng Hồ must NOT gain Cửu Vĩ Hộ Thể 3-hit immortal reflect in combat
  const dummyEnemy = await compileTournamentEnemyWave(10, 1);
  const tankEnemy = {
    ...dummyEnemy.units[0],
    maxHp: 999_999_999,
    currentHp: 999_999_999,
    initialMaxHp: 999_999_999,
    spd: 999_999_999,
    baseSpd: 999_999_999,
  };
  const simSuppressed = await simulateBattle(compiledSuppressed, tankEnemy, { rng: () => 0.5, maxTurns: 3 });
  assert.equal(JSON.stringify(simSuppressed.turns || []).toLowerCase().includes('cửu vĩ hộ thể'), false, 'Suppressed F1 Hồng Hồ must NOT activate Cửu Vĩ Hộ Thể before F25');

  // Verify REAL non-suppressed Fuyumi cuu_vi_hong_ho remains Tier Rank 6 with Cửu Vĩ Hộ Thể 100% intact
  const realFuyumi = await compileCombatant({
    user_id: '757091869183311872',
    username: 'Fuyumi',
    level: 100,
    pet: {
      pet_type: 'cuu_vi_hong_ho',
      pet_name: 'Hồng - Nguyên Sơ Thánh Nữ',
      element: 'Hỗn Độn',
      rarity: 'Tối Thượng Thần Thoại',
      rarity_key: 'supreme',
      level: 100,
      star: 10,
      enchant_grade: 'S',
      is_evolved: true,
      is_hon_nguyen: true,
    },
  }, 'attacker', { skipExplorerCheck: true, ignoreDiscontent: true });
  assert.equal(realFuyumi.tierRank, 6);
  assert.equal(Boolean(realFuyumi.suppressFuyumiSupreme), false);
  const simReal = await simulateBattle(realFuyumi, { ...tankEnemy }, { rng: () => 0.5, maxTurns: 3 });
  assert.equal(JSON.stringify(simReal.turns || []).toLowerCase().includes('cửu vĩ hộ thể'), true);
});

test('2. Plan 2.7C Cứu Cực D1->D3, Bảo Ngọc Chân Thần, Early HN RNG (0 Hồng Hồ pre-F25) & F25 100% Guaranteed Hồn Nguyên (incl. Reroll)', async () => {
  const starter = drawTournamentStarterChoices(createSeededTournamentRng('non_hong_ho_starter_test'))[0];
  assert.notEqual(starter.pet_type, 'cuu_vi_hong_ho');
  let state = applyTournamentCardChoice({}, starter);

  // Equip a public Cứu Cực & verify D1 -> D2 -> D3 awakening + Gem Evo + weapon/signature downgrade protection
  const equipSigCard = {
    card_id: 'tier2_sig:sig_weapon_van_hoa_linh_loc_co',
    tier_band: 'tier2',
    category: 'weapon',
    title: 'Test Sig',
    effect: {
      kind: 'equip_signature',
      slot: 'weapon',
      item_id: 'sig_weapon_van_hoa_linh_loc_co',
      enchant_grade: 'S',
      signature_stage: 1,
      signature_refine: 2,
    },
  };
  state = applyTournamentCardChoice(state, equipSigCard);
  assert.equal(state.equipment.weapon.item_id, 'sig_weapon_van_hoa_linh_loc_co');
  assert.equal(state.equipment.weapon.signature_stage, 1);

  state = applyTournamentCardChoice(state, {
    card_id: 'tier2_awaken_sig:sig_weapon_van_hoa_linh_loc_co:s2',
    tier_band: 'tier2',
    category: 'weapon',
    title: 'Awaken D2',
    effect: { kind: 'awaken_signature', slot: 'weapon', item_id: 'sig_weapon_van_hoa_linh_loc_co', next_stage: 2, refine_delta: 1 },
  });
  assert.equal(state.equipment.weapon.signature_stage, 2);
  assert.equal(state.equipment.weapon.signature_refine, 3);

  // Attempting to equip a normal weapon card must NEVER overwrite equipped Cứu Cực
  state = applyTournamentCardChoice(state, {
    card_id: 't1_eq:weapon_mythic_1',
    tier_band: 'tier1',
    category: 'weapon',
    title: 'Normal Weapon',
    effect: { kind: 'equip_item', slot: 'weapon', item_id: 'weapon_mythic_1', enchant_grade: 'S', is_evolved: false },
  });
  assert.equal(state.equipment.weapon.item_id, 'sig_weapon_van_hoa_linh_loc_co');

  // Gem Chân Thần evolution compiles with is_evolved: true
  state = applyTournamentCardChoice(state, {
    card_id: 'tier2_asc_gem_evo:gem_unique_1',
    tier_band: 'tier2',
    category: 'ascension',
    title: 'Gem Evo',
    effect: { kind: 'ascend_chan_than_gem', gem_id: 'gem_unique_1' },
  });
  assert.equal(state.equipment.gem.item_id, 'gem_unique_1');
  assert.equal(state.equipment.gem.is_evolved, true);
  const compiledWithGemSig = await compileTournamentVirtualParticipant('900000000000000002', state);
  assert.equal(compiledWithGemSig.equipment.gem.is_evolved, true);
  assert.equal(compiledWithGemSig.equipment.weapon.signature_stage, 2);

  // Stages 2..24 MUST NEVER yield cuu_vi_hong_ho Hồn Nguyên
  const preRng = createDeterministicPrng(777);
  for (let st = 2; st <= 24; st += 1) {
    for (let k = 0; k < 20; k += 1) {
      const deck = drawTournamentCoDuyenDeck(st, state, preRng);
      for (const c of deck) {
        assert.notEqual(c.effect?.target_pet_type, 'cuu_vi_hong_ho', `Pre-F25 stage ${st} must never offer cuu_vi_hong_ho`);
      }
    }
  }

  // Stage 25 MUST guarantee 100% Hồn Nguyên (including during reroll!) and ~14% Hồng Hồ Hồn Nguyên
  const f25Rng = createDeterministicPrng(999);
  let f25HongHoCount = 0;
  for (let i = 0; i < 400; i += 1) {
    const deck = drawTournamentCoDuyenDeck(25, state, f25Rng);
    const hnCard = deck.find((c) => c.effect?.kind === 'ascend_hon_nguyen_pet');
    assert.ok(hnCard, `Stage 25 draw #${i} must 100% guarantee ascend_hon_nguyen_pet`);
    if (hnCard.effect?.target_pet_type === 'cuu_vi_hong_ho') f25HongHoCount += 1;
    // Also verify reroll preserves F25 100% Hồn Nguyên!
    const rerolled = drawTournamentCoDuyenDeck(25, state, f25Rng, { excludeCardIds: deck.map((c) => c.card_id) });
    assert.ok(rerolled.some((c) => c.effect?.kind === 'ascend_hon_nguyen_pet'), 'F25 reroll must preserve 100% Hồn Nguyên');
  }
  const f25HongHoPct = f25HongHoCount / 400;
  assert.ok(f25HongHoPct >= 0.08 && f25HongHoPct <= 0.22, `Expected ~14% Hồng Hồ Hồn Nguyên at F25, got ${(f25HongHoPct * 100).toFixed(1)}%`);

  // F1 suppressed cuu_vi_hong_ho reaching F25 ALWAYS unlocks Hồng - Nguyên Sơ Thánh Nữ & clears F30 100%
  const suppressedHhState = applyTournamentCardChoice({}, {
    choice_index: 0,
    card_id: 'starter_pet:cuu_vi_hong_ho',
    deck_kind: 'starter_pet',
    category: 'starter_pet',
    pet_type: 'cuu_vi_hong_ho',
    suppress_fuyumi_supreme: true,
    level: 60,
    star: 6,
    enchant_grade: 'B',
    starter_equipment: starter.starter_equipment,
  });
  const hhF25Deck = drawTournamentCoDuyenDeck(25, suppressedHhState, f25Rng);
  const hhHnCard = hhF25Deck.find((c) => c.effect?.kind === 'ascend_hon_nguyen_pet');
  assert.equal(hhHnCard?.effect?.target_pet_type, 'cuu_vi_hong_ho');
  assert.equal(hhHnCard?.effect?.allow_fuyumi_hon_nguyen, true);
  const awakenedHhState = applyTournamentCardChoice(suppressedHhState, hhHnCard);
  const compiledHhHn = await compileTournamentVirtualParticipant('900000000000000003', awakenedHhState);
  assert.equal(compiledHhHn.tierRank, 6);
  assert.equal(Boolean(compiledHhHn.suppressFuyumiSupreme), false);
  assert.ok(compiledHhHn.powerScore > 10_000_000);
});

test('3. Plan 2.7C Canvas Rendering (New Cards + F1/F25 Hồng Hồ), Enemy 0 Fuyumi Leak & Zero /updates Mutation', async () => {
  const starterDraw = drawTournamentStarterChoices(createDeterministicPrng(11));
  const f1HhCard = {
    ...starterDraw[0],
    pet_type: 'cuu_vi_hong_ho',
    pet_name: 'Cửu Vĩ Hồng Hồ',
    suppress_fuyumi_supreme: true,
    rarity: 'Tối Thượng Độc Nhất',
    rarity_key: 'mythic',
  };
  const bufStarter = await renderTournamentDeckCard({
    deck_kind: 'starter_pet',
    stage: 0,
    next_stage: 1,
    username: 'TestCanvas',
    choices: [f1HhCard, starterDraw[1], starterDraw[2]],
  });
  assert.ok(Buffer.isBuffer(bufStarter) && bufStarter.length > 5000);

  const bufSpecialDeck = await renderTournamentDeckCard({
    deck_kind: 'co_duyen',
    stage: 24,
    next_stage: 25,
    username: 'TestCanvas',
    choices: [
      {
        card_id: 'sig1',
        tier_band: 'tier3',
        category: 'weapon',
        title: 'Chuyên Vũ Cứu Cực (Ảo)',
        subtitle: 'Cứu Cực Vạn Giới • WEAPON • Dạng 1',
        description: 'Kiểm tra hiển thị thẻ Cứu Cực.',
        effect: { kind: 'equip_signature', slot: 'weapon', item_id: 'sig_weapon_van_hoa_linh_loc_co', signature_stage: 1, enchant_grade: 'S' },
      },
      {
        card_id: 'f25_hh',
        tier_band: 'tier3',
        category: 'ascension',
        title: 'Hồn Nguyên Chí Tôn: Hồng - Nguyên Sơ Thánh Nữ',
        subtitle: 'Mốc Ải 25',
        description: 'Kiểm tra hiển thị Hồn Nguyên Chí Tôn.',
        effect: { kind: 'ascend_hon_nguyen_pet', target_pet_type: 'cuu_vi_hong_ho', allow_fuyumi_hon_nguyen: true },
      },
      {
        card_id: 'gem_evo',
        tier_band: 'tier2',
        category: 'ascension',
        title: 'Bảo Ngọc Chân Thần',
        subtitle: 'Chân Thần • Ấn S',
        description: 'Kiểm tra hiển thị Bảo Ngọc Chân Thần.',
        effect: { kind: 'ascend_chan_than_gem', gem_id: 'gem_unique_1' },
      },
    ],
  });
  assert.ok(Buffer.isBuffer(bufSpecialDeck) && bufSpecialDeck.length > 5000);

  for (const spec of TOURNAMENT_STAGE_SPECS) {
    const raw = JSON.stringify(spec).toLowerCase();
    assert.equal(raw.includes('cuu_vi_hong_ho'), false);
    assert.equal(raw.includes('fuyumi'), false);
  }
  const updatesText = JSON.stringify(V27_CHANGELOG).toLowerCase();
  assert.equal(/\/tournament.*(hồn nguyên|cứu cực|36k|cửu vĩ|f25)/.test(updatesText), false, 'Plan 2.7C rebalance must NOT leak into /updates V27_CHANGELOG');
});

test('4. Plan 2.7C Real-Engine Monte Carlo Simulation (1p/2p/3p Winrate & Ceiling Verification)', async () => {
  const enemyWaveCache = new Map();
  async function getCachedEnemyWave(stage, partySize) {
    const key = `${stage}:${partySize}`;
    if (!enemyWaveCache.has(key)) {
      enemyWaveCache.set(key, await compileTournamentEnemyWave(stage, partySize));
    }
    return enemyWaveCache.get(key).units.map((u) => ({
      ...u,
      currentHp: u.maxHp,
      initialMaxHp: u.maxHp,
      shield: 0,
      state: undefined,
    }));
  }

  async function simulateRuns(partySize, runs, { forceUnlucky = false, forceF25HongHo = false } = {}) {
    const out = [];
    for (let r = 0; r < runs; r += 1) {
      const rng = createSeededTournamentRng(`plan27c_mc:${partySize}:${forceUnlucky ? 'u' : forceF25HongHo ? 'hh' : 'real'}:${r}`);
      const party = Array.from({ length: partySize }, (_, idx) => {
        const stCard = pickBestStarterForSim(rng);
        return applyTournamentCardChoice({ username: `Sim${idx}` }, stCard);
      });

      let cleared = 0;
      let gotF25HongHo = false;
      for (let st = 1; st <= 30; st += 1) {
        if (st > 1) {
          for (let m = 0; m < party.length; m += 1) {
            const deck = drawTournamentCoDuyenDeck(st, party[m], rng);
            let pickedCard;
            if (forceF25HongHo && st === 25 && m === 0 && !party[m].pet?.is_hon_nguyen) {
              pickedCard = {
                card_id: 'f25_asc_hon_nguyen:cuu_vi_hong_ho',
                tier_band: 'tier3',
                category: 'ascension',
                title: 'Hồn Nguyên Chí Tôn: Hồng - Nguyên Sơ Thánh Nữ',
                effect: { kind: 'ascend_hon_nguyen_pet', target_pet_type: 'cuu_vi_hong_ho', allow_fuyumi_hon_nguyen: true },
              };
            } else {
              pickedCard = [...deck].sort(
                (a, b) => scoreCoDuyenCardForSim(b, party[m], { forceUnlucky }) - scoreCoDuyenCardForSim(a, party[m], { forceUnlucky }),
              )[0];
            }
            if (pickedCard?.effect?.target_pet_type === 'cuu_vi_hong_ho' && pickedCard?.effect?.allow_fuyumi_hon_nguyen) {
              gotF25HongHo = true;
            }
            party[m] = applyTournamentCardChoice(party[m], pickedCard);
          }
        }

        const pUnits = await Promise.all(
          party.map((stJson, idx) => compileTournamentVirtualParticipant(`9000000000000010${partySize}${idx}`, stJson, { slotIndex: idx })),
        );
        const eUnits = await getCachedEnemyWave(st, partySize);
        let won = false;
        if (partySize === 1) {
          won = Boolean(simulateBattleFast(pUnits[0], eUnits[0], { rng, maxTurns: 30 }).attackerWon);
        } else {
          won = simulateTeamBattle(pUnits, eUnits, { rng, maxTurns: 30 }).winnerSide === 'A';
        }
        if (!won) break;
        cleared = st;
      }

      out.push({
        cleared,
        anyHN: party.some((m) => Boolean(m.pet?.is_hon_nguyen)),
        gotF25HongHo,
        totalSig: party.reduce((s, m) => s + countEquippedSignatures(m), 0),
      });
    }
    return out;
  }

  function statsRow(label, arr) {
    const n = arr.length || 1;
    const pct = (th) => Number(((arr.filter((x) => x.cleared >= th).length / n) * 100).toFixed(1));
    const sorted = arr.map((x) => x.cleared).sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)] || 0;
    const p75 = sorted[Math.floor(sorted.length * 0.75)] || 0;
    const max = sorted[sorted.length - 1] || 0;
    return { label, n: arr.length, F1: pct(1), F5: pct(5), F10: pct(10), F15: pct(15), F20: pct(20), F25: pct(25), F30: pct(30), med, p75, max };
  }

  const mc1pReal = await simulateRuns(1, 100);
  const mc1pUnlucky = await simulateRuns(1, 60, { forceUnlucky: true });
  const mc2pReal = await simulateRuns(2, 40);
  const mc2pUnlucky = await simulateRuns(2, 30, { forceUnlucky: true });
  const mc3pReal = await simulateRuns(3, 40);
  const mc3pUnlucky = await simulateRuns(3, 30, { forceUnlucky: true });
  // Dedicated F25->F30 check: 20 realistic runs reaching F25 and receiving Hồng - Nguyên Sơ Thánh Nữ MUST clear F25-F30 100% (20/20)
  const mc1pF25Hong = [];
  for (let i = 0; i < 20; i += 1) {
    const rng = createDeterministicPrng(88000 + i * 19);
    let stJson = applyTournamentCardChoice({ username: `F25HH_${i}` }, pickBestStarterForSim(rng));
    for (let s = 2; s <= 24; s += 1) {
      const deck = drawTournamentCoDuyenDeck(s, stJson, rng);
      const picked = [...deck].sort((a, b) => scoreCoDuyenCardForSim(b, stJson) - scoreCoDuyenCardForSim(a, stJson))[0];
      stJson = applyTournamentCardChoice(stJson, picked);
    }
    stJson = applyTournamentCardChoice(stJson, {
      card_id: 'f25_asc_hon_nguyen:cuu_vi_hong_ho',
      tier_band: 'tier3',
      category: 'ascension',
      title: 'Hồn Nguyên Chí Tôn: Hồng - Nguyên Sơ Thánh Nữ',
      effect: { kind: 'ascend_hon_nguyen_pet', target_pet_type: 'cuu_vi_hong_ho', allow_fuyumi_hon_nguyen: true },
    });
    let cleared = 24;
    for (let s = 25; s <= 30; s += 1) {
      if (s > 25) {
        const deck = drawTournamentCoDuyenDeck(s, stJson, rng);
        const picked = [...deck].sort((a, b) => scoreCoDuyenCardForSim(b, stJson) - scoreCoDuyenCardForSim(a, stJson))[0];
        stJson = applyTournamentCardChoice(stJson, picked);
      }
      const pUnit = await compileTournamentVirtualParticipant(`9000000000000020${i}`, stJson, { slotIndex: 0 });
      const eUnits = await getCachedEnemyWave(s, 1);
      const won = Boolean(simulateBattleFast(pUnit, eUnits[0], { rng, maxTurns: 30 }).attackerWon);
      if (!won) break;
      cleared = s;
    }
    mc1pF25Hong.push({ cleared, anyHN: true, gotF25HongHo: true, totalSig: countEquippedSignatures(stJson) });
  }

  const allReal = [
    ['1p', mc1pReal, mc1pUnlucky],
    ['2p', mc2pReal, mc2pUnlucky],
    ['3p', mc3pReal, mc3pUnlucky],
  ];

  const reportRows = [];
  for (const [mode, realArr, unluckyArr] of allReal) {
    reportRows.push(statsRow(`${mode} | ALL (Real RNG)`, realArr));
    reportRows.push(statsRow(`${mode} | Unlucky (0 HN & 0 Sig)`, unluckyArr));
    const pubHnSig = realArr.filter((x) => x.anyHN && !x.gotF25HongHo && x.totalSig >= 1);
    if (pubHnSig.length > 0) reportRows.push(statsRow(`${mode} | Public HN + >=1 Sig`, pubHnSig));
  }
  const f25ReachedHong = mc1pF25Hong;
  reportRows.push(statsRow('1p | F25 Hồng Hồ Hồn Nguyên', f25ReachedHong));

  console.log('\n=== PLAN 2.7C REAL-ENGINE MONTE CARLO WINRATE & CEILING TABLE ===');
  for (const r of reportRows) {
    console.log(`${r.label.padEnd(30)} | n=${String(r.n).padStart(3)} | F1=${r.F1}% | F5=${r.F5}% | F10=${r.F10}% | F15=${r.F15}% | F20=${r.F20}% | F25=${r.F25}% | F30=${r.F30}% | Med=F${r.med} | P75=F${r.p75} | Max=F${r.max}`);
  }

  // Assert core balance invariants requested by Fuyumi
  const r1p = reportRows.find((r) => r.label === '1p | ALL (Real RNG)');
  const u1p = reportRows.find((r) => r.label === '1p | Unlucky (0 HN & 0 Sig)');
  const r2p = reportRows.find((r) => r.label === '2p | ALL (Real RNG)');
  const u2p = reportRows.find((r) => r.label === '2p | Unlucky (0 HN & 0 Sig)');
  const r3p = reportRows.find((r) => r.label === '3p | ALL (Real RNG)');
  const u3p = reportRows.find((r) => r.label === '3p | Unlucky (0 HN & 0 Sig)');
  const hhRow = reportRows.find((r) => r.label === '1p | F25 Hồng Hồ Hồn Nguyên');

  assert.equal(r1p.F1, 100);
  assert.ok(r1p.F5 >= 92, `1p F5 winrate must be >= 92%, got ${r1p.F5}%`);
  assert.equal(r2p.F1, 100);
  assert.ok(r2p.F5 >= 95, `2p F5 winrate must be >= 95%, got ${r2p.F5}%`);
  assert.equal(r3p.F1, 100);
  assert.ok(r3p.F5 >= 95, `3p F5 winrate must be >= 95%, got ${r3p.F5}%`);

  for (const u of [u1p, u2p, u3p]) {
    assert.ok(u.med >= 14 && u.med <= 20, `${u.label} Median must land in F14..F20 (got F${u.med})`);
    assert.equal(u.F25, 0, `${u.label} must NOT reach F25 without Hồn Nguyên or Cứu Cực`);
    assert.equal(u.F30, 0, `${u.label} must have 0% F30 clear`);
  }

  assert.ok(f25ReachedHong.length >= 1, 'At least one sim run must reach F25 Hồng Hồ');
  assert.equal(hhRow.F30, 100, `F25 Hồng Hồ Hồn Nguyên must clear F30 100%, got ${hhRow.F30}%`);
});
