/**
 * tests/tier1-features/v3-0-soul-evolutions.test.js
 * Task 6 (SuMi Ver 3.0 Mega Expansion):
 * 1. Exact 34/34 Unique Chiến Hồn (soul) Chân Thần coverage in ALL_SOUL_EVOLUTIONS,
 *    ALL_EQUIP_EVOLUTIONS (114 = 45 Weapons + 35 Gems + 34 Souls) & ALL_EVOLVED_EQUIP_HAX (114),
 *    1:1 Batch 3 Art Prompt Pack JSON parity, HAX cap/wording compliance, zero Unicode emojis.
 * 2. /tienhoa 3-slot (weapon | gem | soul) Chân Thần evolution:
 *    Khắc Ấn B+ + 2 chan_than_binh_tinh + 1 spare normal Mythic soul + 20,000 LT (100% success),
 *    rejects C/D grade, Unique fodder, equipped/locked fodder, wrong-slot fodder, signature target/fodder.
 * 3. /tournament ascend_chan_than_soul deck exposure, redemption, downgrade/signature protection,
 *    compileTournamentVirtualParticipant (is_evolved: true for soul) & deck card canvas rendering.
 * 4. sig_soul_* Baseline Scaling: Stage 3 sig_soul_* >= 1.35x max evolved Chân Thần soul across
 *    ATK, DEF, SPD, HP & weighted power budget for all 54 signature souls (V2.6 + V2.7).
 * 5. Live 1v1 (battleService.js) & 3v3 (teamBattleService.js) combat parity with evolved souls.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as cat from '../../src/data/catalog.js';
import {
  ALL_EVOLVED_EQUIP_HAX,
  V30_EVOLVED_SOUL_HAX,
  getCombatantV13HaxList,
  getEquipV13HaxEntry,
  resolveV13EntryPierceTier,
} from '../../src/services/battleEngine/v13HaxRegistry.js';
import { buildRelicBaseStats } from '../../src/data/signatureRelicBuilder.js';
import {
  WEAPON_EVO_LT_COST,
  WEAPON_EVO_STONE_COST,
  getEvolutionHub,
  evolveWeapon,
  evolveSoul,
  __resetEvolutionTestStore,
  __getEvolutionTestState,
} from '../../src/services/evolutionService.js';
import {
  createSeededTournamentRng,
  drawTournamentStarterChoices,
  drawTournamentCoDuyenDeck,
  applyTournamentCardChoice,
} from '../../src/data/v22TournamentCatalog.js';
import { compileTournamentVirtualParticipant } from '../../src/services/tournamentService.js';
import { renderTournamentDeckCard } from '../../src/canvas/tournamentDeckRenderer.js';
import { compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import { createDomainCombatSide } from '../../src/services/battleEngine/domainEngine.js';
import { simulateBattle } from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle } from '../../src/services/battleEngine/teamBattleService.js';
import { getWikiItemDetail } from '../../src/services/wikiService.js';
import { renderWikiItemCard } from '../../src/canvas/wikiRenderer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKTREE_ROOT = path.resolve(__dirname, '../..');
const BATCH3_JSON_PATH = 'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\Ver3_0_Mega_Art_Prompt_Pack\\Batch_3_Chien_Hon_Chan_Than_34.json';
const EMOJI_PICTOGRAPH_RE = /\p{Extended_Pictographic}/u;
const BAD_TEXT_RE = /bỏ qua khiên|70% Khiên \/ 30% HP|Khiên kháng \d+% DoT|Khiên kháng \d+% sát thương DoT|khiên chống DoT \d+%|miễn nhiễm \d+% sát thương Độc|Miễn nhiễm \d+% Khống Chế/i;

const EXPECTED_34_SOUL_IDS = [
  'soul_mythic_1', 'soul_mythic_2', 'soul_mythic_3',
  'soul_unique_1', 'soul_unique_2', 'soul_unique_3', 'soul_unique_4',
  'soul_unique_5', 'soul_unique_6', 'soul_unique_7', 'soul_unique_8',
  'soul_unique_9', 'soul_unique_10', 'soul_unique_11', 'soul_unique_12',
  'soul_unique_13', 'soul_unique_14', 'soul_unique_15', 'soul_unique_16',
  'soul_v25_u_1', 'soul_v25_u_2', 'soul_v25_u_3', 'soul_v25_u_4', 'soul_v25_u_5',
  'soul_v27_u_1', 'soul_v27_u_2', 'soul_v27_u_3', 'soul_v27_u_4', 'soul_v27_u_5',
  'soul_v27_u_6', 'soul_v27_u_7', 'soul_v27_u_8', 'soul_v27_u_9', 'soul_v27_u_10',
];

test('1. Exact 34/34 Unique Chiến Hồn coverage in ALL_SOUL_EVOLUTIONS, ALL_EQUIP_EVOLUTIONS (114), ALL_EVOLVED_EQUIP_HAX (114) & Batch 3 JSON parity', () => {
  assert.ok(cat.ALL_SOUL_EVOLUTIONS && typeof cat.ALL_SOUL_EVOLUTIONS === 'object', 'ALL_SOUL_EVOLUTIONS must be exported from catalog.js');
  assert.ok(V30_EVOLVED_SOUL_HAX && typeof V30_EVOLVED_SOUL_HAX === 'object', 'V30_EVOLVED_SOUL_HAX must be exported from v13HaxRegistry.js');

  // Verify every single non-signature Unique soul in EQUIPMENT_CATALOG is covered (34/34, 0 missing, 0 orphans)
  const catalogUniqueSoulIds = cat.EQUIPMENT_CATALOG
    .filter((e) => e.item_type === 'soul' && e.is_unique && !e.is_signature && !e.is_exclusive_fuyumi)
    .map((e) => e.item_id)
    .sort();
  assert.deepEqual(catalogUniqueSoulIds, [...EXPECTED_34_SOUL_IDS].sort(), 'Catalog unique souls must match expected 34 IDs');

  const soulEvoIds = Object.keys(cat.ALL_SOUL_EVOLUTIONS).sort();
  const soulHaxIds = Object.keys(V30_EVOLVED_SOUL_HAX).sort();
  assert.equal(soulEvoIds.length, 34, 'ALL_SOUL_EVOLUTIONS must contain exactly 34 evolved souls');
  assert.deepEqual(soulEvoIds, catalogUniqueSoulIds, 'ALL_SOUL_EVOLUTIONS must have 0 missing and 0 orphan IDs');
  assert.deepEqual(soulHaxIds, catalogUniqueSoulIds, 'V30_EVOLVED_SOUL_HAX must have exact 34 matching keys');

  // Total ALL_EQUIP_EVOLUTIONS & ALL_EVOLVED_EQUIP_HAX = 75 weapons + 35 gems + 34 souls = 144
  assert.equal(Object.keys(cat.ALL_WEAPON_EVOLUTIONS).length, 75);
  assert.equal(Object.keys(cat.ALL_GEM_EVOLUTIONS).length, 35);
  assert.equal(Object.keys(cat.ALL_EQUIP_EVOLUTIONS).length, 144, 'ALL_EQUIP_EVOLUTIONS must contain 144 entries (75W + 35G + 34S)');
  assert.equal(Object.keys(ALL_EVOLVED_EQUIP_HAX).length, 144, 'ALL_EVOLVED_EQUIP_HAX must contain 144 entries');

  // 1:1 parity against Batch_3_Chien_Hon_Chan_Than_34.json
  assert.equal(fs.existsSync(BATCH3_JSON_PATH), true, `Batch 3 JSON missing at ${BATCH3_JSON_PATH}`);
  const batch3 = JSON.parse(fs.readFileSync(BATCH3_JSON_PATH, 'utf8'));
  assert.equal(batch3.items.length, 34);

  const seenHaxSkillNames = new Set();
  for (const spec of batch3.items) {
    const baseId = spec.source_item_id;
    const baseCat = cat.EQUIPMENT_BY_ID[baseId];
    const evo = cat.ALL_SOUL_EVOLUTIONS[baseId];
    const evoAll = cat.ALL_EQUIP_EVOLUTIONS[baseId];
    const hax = ALL_EVOLVED_EQUIP_HAX[baseId];

    assert.ok(baseCat, `Base soul ${baseId} missing in EQUIPMENT_BY_ID`);
    assert.ok(evo, `ALL_SOUL_EVOLUTIONS missing ${baseId}`);
    assert.deepEqual(evoAll, evo, `ALL_EQUIP_EVOLUTIONS[${baseId}] mismatch`);
    assert.ok(hax, `ALL_EVOLVED_EQUIP_HAX missing ${baseId}`);
    assert.equal(evo.base_item_id, baseId);
    assert.equal(evo.item_type, 'soul');
    assert.equal(evo.evolved_name, spec.name_vi, `evolved_name mismatch for ${baseId}`);
    assert.equal(evo.evo_file, `items/${baseId}_evo.webp`, `evo_file mismatch for ${baseId}`);
    assert.equal(evo.evo_image_file, `items/${baseId}_evo.webp`, `evo_image_file mismatch for ${baseId}`);
    assert.equal(`assets/${evo.evo_file}`, spec.target_rel_path, `target_rel_path mismatch for ${baseId}`);
    assert.equal(evo.evo_emoji_key, `${baseId}_evo`);
    assert.equal(evo.evo_hax_skill, evo.hax_skill);
    assert.equal(evo.evo_hax_description, evo.hax_description);
    assert.equal(hax.label, evo.hax_skill, `HAX label must match hax_skill for ${baseId}`);
    assert.ok(!seenHaxSkillNames.has(evo.hax_skill), `Duplicate evolved soul hax_skill: ${evo.hax_skill}`);
    seenHaxSkillNames.add(evo.hax_skill);

    // Stat mult bounds (~1.25 - 1.32)
    for (const k of ['atk', 'def', 'spd', 'hp']) {
      const m = Number(evo.stat_mult?.[k]);
      assert.ok(m >= 1.25 && m <= 1.32, `${baseId} stat_mult.${k}=${m} out of [1.25, 1.32]`);
    }

    // Evolved tier HAX caps & wording invariants
    assert.equal(EMOJI_PICTOGRAPH_RE.test(`${evo.evolved_name} ${evo.hax_skill} ${evo.hax_description}`), false, `Unicode emoji in ${baseId}`);
    assert.equal(BAD_TEXT_RE.test(evo.hax_description), false, `Forbidden wording in ${baseId}: ${evo.hax_description}`);
    assert.ok((hax.defPiercePct || 0) <= 0.58, `${baseId} defPiercePct > 0.58`);
    assert.ok((hax.shieldPiercePct || 0) <= 0.52, `${baseId} shieldPiercePct > 0.52`);
    assert.ok((hax.reflectPct || 0) <= 0.65, `${baseId} reflectPct > 0.65`);
    assert.ok((hax.dotResistPct || 0) <= 0.55, `${baseId} dotResistPct > 0.55`);
    assert.ok((hax.ccResistPct || 0) <= 0.85, `${baseId} ccResistPct > 0.85`);
    assert.ok((hax.startSpdStealPct || 0) <= 0.32, `${baseId} startSpdStealPct > 0.32`);
    assert.ok((hax.absorbDmgAsShieldPct || 0) <= 0.40, `${baseId} absorbDmgAsShieldPct > 0.40`);
    if (hax.every2TurnStrike) {
      assert.ok((hax.every2TurnStrike.defPierce || 0) <= 0.58);
      assert.ok((hax.every2TurnStrike.shieldPierce || 0) <= 0.52);
    }
    if (hax.dodgeCounterDefPierce) assert.ok(hax.dodgeCounterDefPierce <= 0.58);
    if (hax.reflectPct) assert.match(evo.hax_description, /xuyên 30% Khiên/i, `${baseId} reflect wording missing xuyên 30% Khiên`);
    if (hax.dotShieldResistPct) assert.match(evo.hax_description, /Khiên Chống DoT \(-50% hao Khiên\)/i, `${baseId} dotShield wording missing`);
    if (hax.burnIgnoresShield) assert.match(evo.hax_description, /xuyên 70% Khiên/i, `${baseId} burnIgnoresShield wording missing xuyên 70% Khiên`);
    assert.equal(resolveV13EntryPierceTier({ id: baseId, _slot: 'soul', _isEvolved: true }), 'evolved');
  }

  // Zero Unicode pictograph emojis in the new catalog source file
  const srcText = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/data/v30SoulEvolutionsCatalog.js'), 'utf8');
  assert.equal(EMOJI_PICTOGRAPH_RE.test(srcText), false, 'v30SoulEvolutionsCatalog.js must contain zero Unicode pictograph emojis');
});

test('2. /tienhoa 3rd slot (soul) Chân Thần evolution recipe, guards & 100% happy path', async () => {
  const uid = '999000000000003006';
  const seed = (overrides = {}) => {
    __resetEvolutionTestStore({
      [uid]: {
        username: 'SoulEvoTester',
        level: 90,
        linh_thach: 50000,
        pets: [],
        items: [
          { id: 201, user_id: uid, item_id: 'soul_unique_1', item_type: 'soul', enchant_grade: 'B', quantity: 1, is_evolved: false },
          { id: 202, user_id: uid, item_id: 'soul_mythic_6', item_type: 'soul', enchant_grade: 'D', quantity: 1, is_evolved: false },
        ],
        domains: [],
        inventory: { chan_than_binh_tinh: 3 },
        loadouts: [],
        teamTower: null,
        ...overrides,
      },
    });
  };

  // 2a. Rejects Grade C and Grade D
  for (const badGrade of ['C', 'D']) {
    seed({
      items: [
        { id: 201, user_id: uid, item_id: 'soul_unique_1', item_type: 'soul', enchant_grade: badGrade, quantity: 1, is_evolved: false },
        { id: 202, user_id: uid, item_id: 'soul_mythic_6', item_type: 'soul', enchant_grade: 'D', quantity: 1, is_evolved: false },
      ],
    });
    const res = await evolveSoul(uid, 'soul_unique_1');
    assert.equal(res.success, false, `Grade ${badGrade} must be rejected`);
    assert.equal(res.error, 'GRADE_TOO_LOW');
  }

  // 2b. Rejects Unique soul as fodder
  seed({
    items: [
      { id: 201, user_id: uid, item_id: 'soul_unique_1', item_type: 'soul', enchant_grade: 'S', quantity: 1, is_evolved: false },
      { id: 203, user_id: uid, item_id: 'soul_unique_2', item_type: 'soul', enchant_grade: 'D', quantity: 1, is_evolved: false },
    ],
  });
  const uniqueFodderRes = await evolveSoul(uid, 'soul_unique_1');
  assert.equal(uniqueFodderRes.success, false);
  assert.equal(uniqueFodderRes.error, 'MISSING_SACRIFICE_SOUL');

  // 2c. Rejects weapon or gem Mythic as fodder for soul
  seed({
    items: [
      { id: 201, user_id: uid, item_id: 'soul_unique_1', item_type: 'soul', enchant_grade: 'S', quantity: 1, is_evolved: false },
      { id: 204, user_id: uid, item_id: 'weapon_v25_m_1', item_type: 'weapon', enchant_grade: 'D', quantity: 1, is_evolved: false },
      { id: 205, user_id: uid, item_id: 'gem_v25_m_1', item_type: 'gem', enchant_grade: 'D', quantity: 1, is_evolved: false },
    ],
  });
  const wrongSlotFodder = await evolveSoul(uid, 'soul_unique_1');
  assert.equal(wrongSlotFodder.success, false);
  assert.equal(wrongSlotFodder.error, 'MISSING_SACRIFICE_SOUL');

  // 2d. Rejects equipped Mythic soul fodder
  seed({
    items: [
      { id: 201, user_id: uid, item_id: 'soul_unique_1', item_type: 'soul', enchant_grade: 'S', quantity: 1, is_evolved: false },
      { id: 202, user_id: uid, item_id: 'soul_mythic_6', item_type: 'soul', enchant_grade: 'D', quantity: 1, slot: 'soul', equipped_to_pet: 1 },
    ],
  });
  const equippedFodder = await evolveSoul(uid, 'soul_unique_1');
  assert.equal(equippedFodder.success, false);
  assert.equal(equippedFodder.error, 'MISSING_SACRIFICE_SOUL');

  // 2e. Rejects locked Mythic soul fodder (explicit is_locked or locked in user_loadouts / user_team_tower)
  seed({
    items: [
      { id: 201, user_id: uid, item_id: 'soul_unique_1', item_type: 'soul', enchant_grade: 'S', quantity: 1, is_evolved: false },
      { id: 202, user_id: uid, item_id: 'soul_mythic_6', item_type: 'soul', enchant_grade: 'D', quantity: 1, is_locked: true },
    ],
  });
  const flagLockedFodder = await evolveSoul(uid, 'soul_unique_1');
  assert.equal(flagLockedFodder.success, false);
  assert.equal(flagLockedFodder.error, 'MISSING_SACRIFICE_SOUL');

  seed({
    items: [
      { id: 201, user_id: uid, item_id: 'soul_unique_1', item_type: 'soul', enchant_grade: 'S', quantity: 1, is_evolved: false },
      { id: 202, user_id: uid, item_id: 'soul_mythic_6', item_type: 'soul', enchant_grade: 'D', quantity: 1 },
    ],
    loadouts: [{ slot_index: 1, soul_id: 'soul_mythic_6' }],
  });
  const loadoutLockedFodder = await evolveSoul(uid, 'soul_unique_1');
  assert.equal(loadoutLockedFodder.success, false);
  assert.equal(loadoutLockedFodder.error, 'MISSING_SACRIFICE_SOUL');

  seed({
    items: [
      { id: 201, user_id: uid, item_id: 'soul_unique_1', item_type: 'soul', enchant_grade: 'S', quantity: 1, is_evolved: false },
      { id: 202, user_id: uid, item_id: 'soul_mythic_6', item_type: 'soul', enchant_grade: 'D', quantity: 1 },
    ],
    teamTower: { slot1_soul_id: 'soul_mythic_6' },
  });
  const towerLockedFodder = await evolveSoul(uid, 'soul_unique_1');
  assert.equal(towerLockedFodder.success, false);
  assert.equal(towerLockedFodder.error, 'MISSING_SACRIFICE_SOUL');

  // Explicit Unique sacrificeItemId must still be rejected even when a valid spare exists
  seed({
    items: [
      { id: 201, user_id: uid, item_id: 'soul_unique_1', item_type: 'soul', enchant_grade: 'S', quantity: 1, is_evolved: false },
      { id: 202, user_id: uid, item_id: 'soul_mythic_6', item_type: 'soul', enchant_grade: 'D', quantity: 1 },
      { id: 203, user_id: uid, item_id: 'soul_unique_2', item_type: 'soul', enchant_grade: 'D', quantity: 1 },
    ],
  });
  const explicitUniqueSac = await evolveSoul(uid, 'soul_unique_1', { sacrificeItemId: 'soul_unique_2' });
  assert.equal(explicitUniqueSac.success, false);
  assert.equal(explicitUniqueSac.error, 'MISSING_SACRIFICE_SOUL');

  // 2f. Rejects signature relic as target AND as fodder
  seed({
    items: [
      { id: 206, user_id: uid, item_id: 'sig_soul_bach_de_kiem_ho_quan', item_type: 'soul', enchant_grade: 'S', quantity: 1, is_signature: true },
      { id: 202, user_id: uid, item_id: 'soul_mythic_6', item_type: 'soul', enchant_grade: 'D', quantity: 1 },
    ],
  });
  const sigTargetRes = await evolveSoul(uid, 'sig_soul_bach_de_kiem_ho_quan');
  assert.equal(sigTargetRes.success, false);
  assert.equal(sigTargetRes.error, 'WEAPON_NOT_EVOLVABLE');

  seed({
    items: [
      { id: 201, user_id: uid, item_id: 'soul_unique_1', item_type: 'soul', enchant_grade: 'S', quantity: 1, is_evolved: false },
      { id: 206, user_id: uid, item_id: 'sig_soul_bach_de_kiem_ho_quan', item_type: 'soul', enchant_grade: 'S', quantity: 1, is_signature: true },
    ],
  });
  const sigFodderRes = await evolveSoul(uid, 'soul_unique_1');
  assert.equal(sigFodderRes.success, false);
  assert.equal(sigFodderRes.error, 'MISSING_SACRIFICE_SOUL');

  // 2g. Rejects missing chan_than_binh_tinh (< 2) & insufficient LT (< 20,000)
  seed({ inventory: { chan_than_binh_tinh: 1 } });
  const lowStone = await evolveSoul(uid, 'soul_unique_1');
  assert.equal(lowStone.success, false);
  assert.equal(lowStone.error, 'MISSING_CHAN_THAN_BINH_TINH');

  seed({ linh_thach: WEAPON_EVO_LT_COST - 1 });
  const lowLt = await evolveSoul(uid, 'soul_unique_1');
  assert.equal(lowLt.success, false);
  assert.equal(lowLt.error, 'INSUFFICIENT_FUNDS');

  // 2h. Hub Tab 2 exposes evolvable souls & spare mythic souls
  seed();
  const hub = await getEvolutionHub(uid, { tab: 'weapon_evo' });
  assert.equal(hub.success, true);
  assert.equal(hub.evolvable_souls_count, 1);
  assert.equal(hub.spare_mythic_souls_count, 1);
  assert.ok(hub.description.includes('[Chiến Hồn]'), 'Hub Tab 2 must render [Chiến Hồn] slot tag');
  assert.ok(hub.description.includes('soul_unique_1'));

  // 2i. Happy path at Grade B (100% success, consumes 2 chan_than_binh_tinh + 1 spare mythic soul + 20,000 LT)
  const ok = await evolveWeapon(uid, { soulId: 'soul_unique_1' });
  assert.equal(ok.success, true, `Soul evolution failed: ${ok.message}`);
  assert.equal(ok.evolved, true);
  assert.equal(ok.item_id, 'soul_unique_1');
  assert.equal(ok.item_type, 'soul');
  assert.equal(ok.enchant_grade, 'B');
  assert.equal(ok.lt_spent, WEAPON_EVO_LT_COST);
  assert.equal(ok.linh_thach, 50000 - WEAPON_EVO_LT_COST);
  assert.equal(ok.chan_than_binh_tinh_remaining, 3 - WEAPON_EVO_STONE_COST);
  assert.equal(ok.evolved_name, cat.ALL_SOUL_EVOLUTIONS.soul_unique_1.evolved_name);
  assert.ok(ok.title.includes('CHIẾN HỒN'), `Success title must mention CHIẾN HỒN, got: ${ok.title}`);
  const expectedAtk = Math.round(cat.EQUIPMENT_BY_ID.soul_unique_1.bonus_atk * cat.ALL_SOUL_EVOLUTIONS.soul_unique_1.stat_mult.atk);
  const expectedDef = Math.round(cat.EQUIPMENT_BY_ID.soul_unique_1.bonus_def * cat.ALL_SOUL_EVOLUTIONS.soul_unique_1.stat_mult.def);
  const expectedSpd = Math.round(cat.EQUIPMENT_BY_ID.soul_unique_1.bonus_spd * cat.ALL_SOUL_EVOLUTIONS.soul_unique_1.stat_mult.spd);
  assert.equal(ok.new_stats.bonus_atk, expectedAtk);
  assert.equal(ok.new_stats.bonus_def, expectedDef);
  assert.equal(ok.new_stats.bonus_spd, expectedSpd);

  const post = __getEvolutionTestState(uid);
  assert.equal(post.items.find((it) => it.item_id === 'soul_unique_1')?.is_evolved, true);
  assert.equal(post.items.some((it) => it.item_id === 'soul_mythic_6'), false, 'Spare Mythic soul fodder must be consumed');

  // 2j. Second attempt rejects ALREADY_EVOLVED
  const dup = await evolveSoul(uid, 'soul_unique_1');
  assert.equal(dup.success, false);
  assert.equal(dup.error, 'ALREADY_EVOLVED');

  // 2k. Legacy soul_mythic_1 is ALSO evolvable with Grade S + spare mythic soul
  seed({
    items: [
      { id: 210, user_id: uid, item_id: 'soul_mythic_1', item_type: 'soul', enchant_grade: 'S', quantity: 1, is_evolved: false },
      { id: 211, user_id: uid, item_id: 'soul_v25_m_1', item_type: 'soul', enchant_grade: 'D', quantity: 1, is_evolved: false },
    ],
  });
  const legacyOk = await evolveSoul(uid, 'soul_mythic_1');
  assert.equal(legacyOk.success, true, `Legacy soul_mythic_1 evolution failed: ${legacyOk.message}`);
  assert.equal(legacyOk.evolved_name, '« Chân Thần • Cửu Vĩ Thiên Tiên Hồn »');
});

test('3. /tournament exposes & redeems ascend_chan_than_soul, compiles is_evolved soul & renders deck card', async () => {
  const rng = createSeededTournamentRng('v30_soul_tournament_test');
  const starter = drawTournamentStarterChoices(rng)[0];
  let state = applyTournamentCardChoice({ username: 'SoulTournTester' }, starter);

  // Verify drawTournamentCoDuyenDeck exposes ascend_chan_than_soul at stage >= 13
  let foundSoulAscCard = null;
  for (let i = 0; i < 200 && !foundSoulAscCard; i += 1) {
    const deck = drawTournamentCoDuyenDeck(15, state, rng);
    foundSoulAscCard = deck.find((c) => c.effect?.kind === 'ascend_chan_than_soul') || null;
  }
  assert.ok(foundSoulAscCard, 'drawTournamentCoDuyenDeck(15+) must expose ascend_chan_than_soul card');
  assert.ok(cat.ALL_SOUL_EVOLUTIONS[foundSoulAscCard.effect.soul_id], 'ascend_chan_than_soul soul_id must exist in ALL_SOUL_EVOLUTIONS');

  // Compile baseline non-evolved soul vs redeemed ascend_chan_than_soul
  const targetSoulId = foundSoulAscCard.effect.soul_id;
  const nonEvoState = applyTournamentCardChoice(state, {
    card_id: `t2_eq:${targetSoulId}`,
    tier_band: 'tier2',
    category: 'weapon',
    title: 'Base Soul',
    effect: { kind: 'equip_item', slot: 'soul', item_id: targetSoulId, enchant_grade: 'S', is_evolved: false },
  });
  const compiledBase = await compileTournamentVirtualParticipant('900000000000003010', nonEvoState);
  assert.equal(compiledBase.equipment.soul.is_evolved, false);

  const evoState = applyTournamentCardChoice(nonEvoState, foundSoulAscCard);
  assert.equal(evoState.equipment.soul.item_id, targetSoulId);
  assert.equal(evoState.equipment.soul.is_evolved, true);
  assert.equal(evoState.equipment.soul.enchant_grade, 'S');
  assert.equal(evoState.equipment.soul.item_name, cat.ALL_SOUL_EVOLUTIONS[targetSoulId].evolved_name);

  const compiledEvo = await compileTournamentVirtualParticipant('900000000000003010', evoState);
  assert.equal(compiledEvo.equipment.soul.is_evolved, true, 'compileTournamentVirtualParticipant must preserve is_evolved on soul');
  assert.ok(compiledEvo.atk > compiledBase.atk, 'Evolved soul in tournament must boost ATK');
  assert.ok(compiledEvo.def > compiledBase.def, 'Evolved soul in tournament must boost DEF');
  assert.ok(compiledEvo.spd > compiledBase.spd, 'Evolved soul in tournament must boost SPD');
  assert.ok(
    getCombatantV13HaxList(compiledEvo).some((h) => h.id === targetSoulId && h._isEvolved === true),
    'Compiled tournament combatant must carry evolved soul HAX',
  );

  // Normal equip_item card must NEVER downgrade an already evolved Chân Thần soul
  const afterNormalSoul = applyTournamentCardChoice(evoState, {
    card_id: 't1_eq:soul_mythic_6',
    tier_band: 'tier1',
    category: 'weapon',
    title: 'Normal Soul',
    effect: { kind: 'equip_item', slot: 'soul', item_id: 'soul_mythic_6', enchant_grade: 'A', is_evolved: false },
  });
  assert.equal(afterNormalSoul.equipment.soul.item_id, targetSoulId);
  assert.equal(afterNormalSoul.equipment.soul.is_evolved, true);

  // Equipped Cứu Cực sig_soul_* must NEVER be overwritten by ascend_chan_than_soul
  const sigSoulState = applyTournamentCardChoice(state, {
    card_id: 't3_sig:sig_soul_van_hoa_linh_loc_co',
    tier_band: 'tier3',
    category: 'weapon',
    title: 'Sig Soul',
    effect: { kind: 'equip_signature', slot: 'soul', item_id: 'sig_soul_van_hoa_linh_loc_co', signature_stage: 1, enchant_grade: 'S' },
  });
  const afterAscOnSig = applyTournamentCardChoice(sigSoulState, foundSoulAscCard);
  assert.equal(afterAscOnSig.equipment.soul.item_id, 'sig_soul_van_hoa_linh_loc_co');
  assert.equal(afterAscOnSig.equipment.soul.is_signature, true);

  // Deck canvas renders ascend_chan_than_soul cleanly
  const buf = await renderTournamentDeckCard({
    deck_kind: 'co_duyen',
    stage: 15,
    next_stage: 16,
    username: 'SoulCanvas',
    choices: [
      foundSoulAscCard,
      {
        card_id: 'gem_evo',
        tier_band: 'tier2',
        category: 'ascension',
        title: 'Bảo Ngọc Chân Thần',
        subtitle: 'Chân Thần • Ấn S',
        description: 'Kiểm tra Bảo Ngọc Chân Thần.',
        effect: { kind: 'ascend_chan_than_gem', gem_id: 'gem_unique_1' },
      },
      {
        card_id: 'wep_evo',
        tier_band: 'tier2',
        category: 'ascension',
        title: 'Vũ Khí Chân Thần',
        subtitle: 'Chân Thần • Ấn S',
        description: 'Kiểm tra Vũ Khí Chân Thần.',
        effect: { kind: 'ascend_chan_than_weapon', weapon_id: 'weapon_unique_1' },
      },
    ],
  });
  assert.ok(Buffer.isBuffer(buf) && buf.length > 5000);
});

test('4. sig_soul_* baseline scaling: Stage 3 sig_soul_* >= 1.35x max evolved Chân Thần soul across ATK/DEF/SPD/HP & power budget', () => {
  // Exact formula verification on buildRelicBaseStats('soul', idx, isExcl)
  const pub0 = buildRelicBaseStats('soul', 0, false);
  assert.deepEqual(pub0, {
    bonus_atk: 630,
    bonus_def: 565,
    bonus_spd: 640,
    bonus_hp: 5800,
    bonus_crit: 10.0,
  });
  const excl3 = buildRelicBaseStats('soul', 3, true);
  assert.deepEqual(excl3, {
    bonus_atk: Math.round((630 + 12) * 1.05),
    bonus_def: Math.round((565 + 30) * 1.05),
    bonus_spd: Math.round((640 + 0) * 1.05),
    bonus_hp: Math.round((5800 + 180) * 1.05),
    bonus_crit: 12.0,
  });

  // Compute max evolved Chân Thần soul across ALL non-signature souls
  const weightedPower = (atk, def, spd, hp) => atk * 3 + def * 2 + spd * 2 + Math.round(hp / 10);
  const maxEvoSoul = { atk: 0, def: 0, spd: 0, hp: 0, power: 0 };
  for (const it of cat.EQUIPMENT_CATALOG.filter((e) => !e.is_signature && e.item_type === 'soul')) {
    const evo = cat.ALL_EQUIP_EVOLUTIONS[it.item_id];
    const atk = Math.round((it.bonus_atk || 0) * (evo?.stat_mult?.atk || 1));
    const def = Math.round((it.bonus_def || 0) * (evo?.stat_mult?.def || 1));
    const spd = Math.round((it.bonus_spd || 0) * (evo?.stat_mult?.spd || 1));
    const hp = Math.round((it.bonus_hp || 0) * (evo?.stat_mult?.hp || 1));
    maxEvoSoul.atk = Math.max(maxEvoSoul.atk, atk);
    maxEvoSoul.def = Math.max(maxEvoSoul.def, def);
    maxEvoSoul.spd = Math.max(maxEvoSoul.spd, spd);
    maxEvoSoul.hp = Math.max(maxEvoSoul.hp, hp);
    maxEvoSoul.power = Math.max(maxEvoSoul.power, weightedPower(atk, def, spd, hp));
  }

  const allSigSouls = cat.EQUIPMENT_CATALOG.filter((e) => e.is_signature && e.item_type === 'soul');
  assert.equal(allSigSouls.length, 69, 'Expected 69 signature souls across V2.6 (41) + V2.7 (13) + V3.0 Gen-2 (15)');

  for (const sig of allSigSouls) {
    const s3 = cat.getSignatureRelicStageStats(sig, 3, false);
    assert.ok(s3.bonus_atk >= Math.ceil(maxEvoSoul.atk * 1.35), `${sig.item_id} S3 ATK ${s3.bonus_atk} < 1.35x ${maxEvoSoul.atk}`);
    assert.ok(s3.bonus_def >= Math.ceil(maxEvoSoul.def * 1.35), `${sig.item_id} S3 DEF ${s3.bonus_def} < 1.35x ${maxEvoSoul.def}`);
    assert.ok(s3.bonus_spd >= Math.ceil(maxEvoSoul.spd * 1.35), `${sig.item_id} S3 SPD ${s3.bonus_spd} < 1.35x ${maxEvoSoul.spd}`);
    assert.ok(s3.bonus_hp >= Math.ceil(maxEvoSoul.hp * 1.35) && s3.bonus_hp >= 8000, `${sig.item_id} S3 HP ${s3.bonus_hp} too low`);
    const s3Power = weightedPower(s3.bonus_atk, s3.bonus_def, s3.bonus_spd, s3.bonus_hp);
    assert.ok(s3Power >= Math.ceil(maxEvoSoul.power * 1.35), `${sig.item_id} S3 power ${s3Power} < 1.35x ${maxEvoSoul.power}`);
  }
});

test('5. Live 1v1 (battleService.js) & 3v3 (teamBattleService.js) combat + statsCompiler + domainEngine with evolved souls', async () => {
  // Compile comparison: base vs evolved soul_unique_10 (also preserves domain synergy +2 Linh Mạch & +20% Debuff Vực)
  const baseUnit = await compileCombatant({
    user_id: 'v30_soul_base',
    level: 80,
    pet: { pet_type: 'bach_ho', level: 80, star: 8, base_atk: 900, base_def: 700, base_spd: 750 },
    equipment: { soul: { ...cat.EQUIPMENT_BY_ID.soul_unique_10, is_evolved: false, enchant_grade: 'S' } },
    domain_loadout: { domain: cat.DOMAIN_BY_ID.domain_epic_1, sense: null, realm: null },
  });
  const evoUnit = await compileCombatant({
    user_id: 'v30_soul_evo',
    level: 80,
    pet: { pet_type: 'bach_ho', level: 80, star: 8, base_atk: 900, base_def: 700, base_spd: 750 },
    equipment: { soul: { ...cat.EQUIPMENT_BY_ID.soul_unique_10, is_evolved: true, enchant_grade: 'S' } },
    domain_loadout: { domain: cat.DOMAIN_BY_ID.domain_epic_1, sense: null, realm: null },
  });
  assert.ok(evoUnit.atk > baseUnit.atk && evoUnit.def > baseUnit.def && evoUnit.spd > baseUnit.spd);
  assert.equal(evoUnit.equipment.soul.is_evolved, true);
  assert.equal(evoUnit.equipment.soul.item_name, cat.ALL_SOUL_EVOLUTIONS.soul_unique_10.evolved_name);
  assert.equal(getEquipV13HaxEntry(evoUnit.equipment.soul)?.startShieldPct, V30_EVOLVED_SOUL_HAX.soul_unique_10.startShieldPct);
  const domSide = createDomainCombatSide(evoUnit);
  assert.equal(domSide.eqBonuses.extraEnergy, 2, 'Evolved soul_unique_10 must preserve +2 Linh Mạch synergy');
  assert.equal(domSide.eqBonuses.debuffBonusPct, 0.20, 'Evolved soul_unique_10 must preserve +20% Debuff Vực synergy');

  // Live 1v1 with evolved legacy soul_mythic_1 + evolved soul_v27_u_10
  const sim1v1 = await simulateBattle(
    {
      user_id: 'v30_1v1_a',
      username: 'ChanThanSoulA',
      level: 85,
      pet: { pet_type: 'hong_mong_cuu_vy_tien', level: 85, star: 9, is_evolved: true, base_atk: 1200, base_def: 900, base_spd: 950 },
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.weapon_v27_u_1, is_evolved: true, enchant_grade: 'S' },
        gem: { ...cat.EQUIPMENT_BY_ID.gem_v27_u_1, is_evolved: true, enchant_grade: 'S' },
        soul: { ...cat.EQUIPMENT_BY_ID.soul_v27_u_10, is_evolved: true, enchant_grade: 'S' },
      },
    },
    {
      user_id: 'v30_1v1_b',
      username: 'ChanThanSoulB',
      level: 85,
      pet: { pet_type: 'bach_de_kiem_ho_quan', level: 85, star: 9, is_evolved: true, base_atk: 1200, base_def: 900, base_spd: 900 },
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.weapon_mythic_1, is_evolved: true, enchant_grade: 'S' },
        gem: { ...cat.EQUIPMENT_BY_ID.gem_mythic_1, is_evolved: true, enchant_grade: 'S' },
        soul: { ...cat.EQUIPMENT_BY_ID.soul_mythic_1, is_evolved: true, enchant_grade: 'S' },
      },
    },
    { maxTurns: 18 },
  );
  assert.ok(sim1v1.winner && sim1v1.loser && Array.isArray(sim1v1.turns) && sim1v1.turns.length >= 1);
  assert.equal(Number.isNaN(sim1v1.winner.currentHp), false);
  assert.equal(Number.isNaN(sim1v1.loser.currentHp), false);

  // Live 3v3 exercising legacy, unique, v25, and v27 evolved souls
  const teamA = await Promise.all([
    compileCombatant({
      user_id: 'v30_3v3_a1',
      level: 85,
      pet: { pet_type: 'bach_ho', level: 85, star: 8, base_atk: 1000, base_def: 850, base_spd: 900 },
      equipment: { soul: { ...cat.EQUIPMENT_BY_ID.soul_mythic_2, is_evolved: true } },
    }),
    compileCombatant({
      user_id: 'v30_3v3_a2',
      level: 85,
      pet: { pet_type: 'thanh_long', level: 85, star: 8, base_atk: 980, base_def: 880, base_spd: 860 },
      equipment: { soul: { ...cat.EQUIPMENT_BY_ID.soul_unique_5, is_evolved: true } },
    }),
    compileCombatant({
      user_id: 'v30_3v3_a3',
      level: 85,
      pet: { pet_type: 'chu_tuoc', level: 85, star: 8, base_atk: 1050, base_def: 800, base_spd: 910 },
      equipment: { soul: { ...cat.EQUIPMENT_BY_ID.soul_v25_u_5, is_evolved: true } },
    }),
  ]);
  const teamB = await Promise.all([
    compileCombatant({
      user_id: 'v30_3v3_b1',
      level: 85,
      pet: { pet_type: 'huyen_vu', level: 85, star: 8, base_atk: 920, base_def: 960, base_spd: 820 },
      equipment: { soul: { ...cat.EQUIPMENT_BY_ID.soul_mythic_3, is_evolved: true } },
    }),
    compileCombatant({
      user_id: 'v30_3v3_b2',
      level: 85,
      pet: { pet_type: 'bach_ho', level: 85, star: 8, base_atk: 1010, base_def: 840, base_spd: 890 },
      equipment: { soul: { ...cat.EQUIPMENT_BY_ID.soul_v27_u_2, is_evolved: true } },
    }),
    compileCombatant({
      user_id: 'v30_3v3_b3',
      level: 85,
      pet: { pet_type: 'thanh_long', level: 85, star: 8, base_atk: 990, base_def: 870, base_spd: 870 },
      equipment: { soul: { ...cat.EQUIPMENT_BY_ID.soul_v27_u_4, is_evolved: true } },
    }),
  ]);
  const sim3v3 = await simulateTeamBattle(teamA, teamB, { maxTurns: 18 });
  assert.ok(sim3v3.winnerSide === 'A' || sim3v3.winnerSide === 'B');
  assert.ok(sim3v3.turnCount >= 1);
  for (const u of [...sim3v3.teamA, ...sim3v3.teamB]) {
    assert.equal(Number.isNaN(u.currentHp), false);
    assert.equal(Number.isNaN(u.maxHp), false);
  }

  // Wiki detail + WebP card rendering for evolved soul (even before *_evo.webp art is ingested on disk)
  const detail = await getWikiItemDetail('soul_unique_1', { form: 'evo', preloadedOwner: null });
  assert.equal(detail.success, true);
  assert.equal(detail.data.item_name, cat.ALL_SOUL_EVOLUTIONS.soul_unique_1.evolved_name);
  assert.equal(detail.data.evo_hax_skill, cat.ALL_SOUL_EVOLUTIONS.soul_unique_1.hax_skill);
  const webpBuf = await renderWikiItemCard(detail.data, { format: 'webp' });
  assert.ok(Buffer.isBuffer(webpBuf) && webpBuf.length > 5000);
  assert.equal(webpBuf.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(webpBuf.subarray(8, 12).toString('ascii'), 'WEBP');
});
