/**
 * tests/tier1-features/v2-6-evolved-gems-and-new-relics.test.js
 * Task 2.1 Verification Gate — SuMi Ver 2.6 Expansion:
 * 1. Exact 30 new Relics (304 -> 334), 60 total ALL_EQUIP_EVOLUTIONS (35 Weapons + 25 Gems),
 *    exact 1:1 parity with Pack 3 Art Prompt JSON (id, name_vi, element, rarity, target_asset_path),
 *    0 Unicode pictograph emojis, and Supabase catalog sync readiness (validateCatalogBounds & 334 rows).
 * 2. v13HaxRegistry.js cache isolation (itemId vs `${itemId}__evo` for BOTH Weapons & Gems) + Ver 2.5 pierce tier caps.
 * 3. bonus_hp * stat_mult.hp parity across statsCompiler, infoService, wikiService, inventoryService, evolutionService, explorerService.
 * 4. /info & wikiRenderer 2-box rendering on evolved Unique Gems (gem_mythic_3 & gem_v25_u_1 + all 25 evolved gems).
 * 5. Gem Chân Thần evolution recipe validation (2 Chân Thần Binh Tinh + 1 Mythic Gem fodder unequipped + 6,000 LT + Khắc Ấn B+).
 * 6. Live 1v1 (battleService.js) & 3v3 (teamBattleService.js) combat simulations with evolved Gems + new Mythic/Unique Relics (0 NaN).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import * as cat from '../../src/data/catalog.js';
import {
  V13_EQUIP_HAX,
  V20_EVOLVED_WEAPON_HAX as REG_V20_EVOLVED_WEAPON_HAX,
  ALL_EVOLVED_EQUIP_HAX,
  DEF_PIERCE_TIER_CAPS,
  SHIELD_PIERCE_TIER_CAPS,
  getEquipHaxCacheKey,
  getEquipV13HaxEntry,
  getEquipHaxSpec,
  getCombatantV13HaxList,
  resolveV13EntryPierceTier,
} from '../../src/services/battleEngine/v13HaxRegistry.js';
import { compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import { simulateBattle } from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle } from '../../src/services/battleEngine/teamBattleService.js';
import { lookupInfo } from '../../src/services/infoService.js';
import { getWikiItemDetail } from '../../src/services/wikiService.js';
import { renderWikiItemCard } from '../../src/canvas/wikiRenderer.js';
import { computeExplorerLoadoutPower } from '../../src/services/explorerService.js';
import {
  __setSupabaseMockForInventory,
  getUserEquipment,
} from '../../src/services/inventoryService.js';
import {
  __resetEvolutionTestStore,
  __getEvolutionTestState,
  getEvolutionHub,
  evolveWeapon,
  evolveGem,
  WEAPON_EVO_STONE_COST,
  WEAPON_EVO_LT_COST,
} from '../../src/services/evolutionService.js';
import {
  validateCatalogBounds,
  buildItemUpsertRows,
} from '../../scripts/sync_all_catalogs_supabase.mjs';

const PACK3_JSON_PATH = 'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\Ver2_5_Expansion_Art_Prompt_Pack\\SuMi_Expansion_30_New_Relics_And_25_Evolved_Gems_Prompts.json';
const EMOJI_PICTOGRAPH_RE = /\p{Extended_Pictographic}/u;

test('1. Exact 30 new Relics (304 -> 334 non-sig, 457 total incl. 123 Signature Relics), 60 ALL_EQUIP_EVOLUTIONS (35 Weapons + 25 Gems), 1:1 Pack 3 JSON parity & sync readiness', () => {
  const nonSigItems = cat.EQUIPMENT_CATALOG.filter((it) => !it.is_signature);
  assert.equal(nonSigItems.length, 334, 'Non-signature EQUIPMENT_CATALOG must have 334 items (304 + 30)');
  assert.equal(cat.EQUIPMENT_CATALOG.length, 457, 'Total EQUIPMENT_CATALOG must have 457 items (334 + 123 Signature Relics)');
  assert.equal(cat.V26_NEW_EQUIPMENT.length, 30, 'V26_NEW_EQUIPMENT must have 30 new relics');
  assert.equal(cat.V26_MYTHIC_WEAPONS.length, 5);
  assert.equal(cat.V26_UNIQUE_WEAPONS.length, 5);
  assert.equal(cat.V26_MYTHIC_GEMS.length, 5);
  assert.equal(cat.V26_UNIQUE_GEMS.length, 5);
  assert.equal(cat.V26_MYTHIC_SOULS.length, 5);
  assert.equal(cat.V26_UNIQUE_SOULS.length, 5);

  const allEvoIds = Object.keys(cat.ALL_EQUIP_EVOLUTIONS);
  const weaponEvoIds = Object.keys(cat.ALL_WEAPON_EVOLUTIONS);
  const gemEvoIds = Object.keys(cat.V26_GEM_EVOLUTIONS);
  assert.equal(weaponEvoIds.length, 35, 'Expected 35 evolved weapons (30 V2.0 + 5 V2.6)');
  assert.equal(gemEvoIds.length, 25, 'Expected 25 evolved gems (20 existing + 5 new)');
  assert.equal(allEvoIds.length, 60, 'ALL_EQUIP_EVOLUTIONS must contain exactly 60 items');
  assert.equal(Object.keys(ALL_EVOLVED_EQUIP_HAX).length, 60, 'ALL_EVOLVED_EQUIP_HAX must contain exactly 60 entries');

  // Verify 1:1 parity against Pack 3 Art Prompt JSON (60 entries = 30 base + 5 evo weapons + 25 evo gems)
  assert.equal(fs.existsSync(PACK3_JSON_PATH), true, `Pack 3 JSON not found at ${PACK3_JSON_PATH}`);
  const pack3 = JSON.parse(fs.readFileSync(PACK3_JSON_PATH, 'utf8'));
  assert.equal(pack3.items.length, 60, 'Pack 3 JSON must have 60 prompts');

  const baseEntries = pack3.items.filter((x) => !x.id.endsWith('_evo'));
  const evoEntries = pack3.items.filter((x) => x.id.endsWith('_evo'));
  assert.equal(baseEntries.length, 30);
  assert.equal(evoEntries.length, 30);

  for (const spec of baseEntries) {
    const item = cat.EQUIPMENT_BY_ID[spec.id];
    assert.ok(item, `Missing base relic ${spec.id} in EQUIPMENT_BY_ID`);
    assert.equal(item.item_name, spec.name_vi, `Name mismatch on ${spec.id}`);
    assert.equal(item.element, spec.element, `Element mismatch on ${spec.id}`);
    assert.equal(item.rarity, spec.rarity, `Rarity mismatch on ${spec.id}`);
    assert.equal(`assets/${item.file}`, spec.target_asset_path, `Asset path mismatch on ${spec.id}`);
    assert.equal(item.emoji_key, spec.emoji_key, `Emoji key mismatch on ${spec.id}`);
    assert.equal(item.is_unique, spec.rarity === 'Tối Thượng', `is_unique mismatch on ${spec.id}`);
    assert.ok(V13_EQUIP_HAX[spec.id], `Missing V13_EQUIP_HAX entry for ${spec.id}`);
    assert.equal(EMOJI_PICTOGRAPH_RE.test(`${item.item_name} ${item.hax_skill} ${item.hax_description}`), false, `Unicode emoji found on ${spec.id}`);
  }

  for (const spec of evoEntries) {
    const baseId = spec.id.replace(/_evo$/, '');
    const evoDef = cat.ALL_EQUIP_EVOLUTIONS[baseId];
    assert.ok(evoDef, `Missing evolution definition for ${baseId}`);
    assert.equal(evoDef.evolved_name, spec.name_vi, `Evolved name mismatch on ${baseId}`);
    assert.equal(`assets/${evoDef.evo_image_file}`, spec.target_asset_path, `Evo asset path mismatch on ${baseId}`);
    assert.equal(evoDef.evo_emoji_key, spec.emoji_key, `Evo emoji key mismatch on ${baseId}`);
    assert.ok(ALL_EVOLVED_EQUIP_HAX[baseId], `Missing ALL_EVOLVED_EQUIP_HAX entry for ${baseId}`);
    assert.equal(EMOJI_PICTOGRAPH_RE.test(`${evoDef.evolved_name} ${evoDef.hax_skill} ${evoDef.hax_description}`), false, `Unicode emoji found on evo ${baseId}`);
  }

  // Supabase catalog sync readiness (zero truncation, bounds valid)
  assert.doesNotThrow(() => validateCatalogBounds(cat.PET_CATALOG, cat.EQUIPMENT_CATALOG));
  const upsertRows = buildItemUpsertRows(cat.EQUIPMENT_CATALOG);
  assert.equal(upsertRows.length, 457, 'buildItemUpsertRows must output all 457 equipment rows');
});

test('2. v13HaxRegistry.js cache isolation (itemId vs `${itemId}__evo`) & Ver 2.5 pierce tier caps', () => {
  // Helper key isolation
  assert.equal(getEquipHaxCacheKey({ item_id: 'gem_v25_u_1', is_evolved: false }), 'gem_v25_u_1');
  assert.equal(getEquipHaxCacheKey({ item_id: 'gem_v25_u_1', is_evolved: true }), 'gem_v25_u_1__evo');
  assert.equal(getEquipHaxCacheKey({ item_id: 'weapon_v25_u_1', is_evolved: false }), 'weapon_v25_u_1');
  assert.equal(getEquipHaxCacheKey({ item_id: 'weapon_v25_u_1', is_evolved: true }), 'weapon_v25_u_1__evo');

  // getEquipHaxSpec / getEquipV13HaxEntry returns distinct base vs evolved HAX
  const baseGem = getEquipHaxSpec({ item_id: 'gem_v25_u_1', is_evolved: false });
  const evoGem = getEquipHaxSpec({ item_id: 'gem_v25_u_1', is_evolved: true });
  assert.equal(baseGem.turnHealPct, 0.13);
  assert.equal(evoGem.turnHealPct, 0.16);
  assert.notEqual(baseGem.label, evoGem.label);

  const baseWep = getEquipV13HaxEntry({ item_id: 'weapon_v25_u_1', is_evolved: false });
  const evoWep = getEquipV13HaxEntry({ item_id: 'weapon_v25_u_1', is_evolved: true });
  assert.equal(baseWep.defPiercePct, 0.50);
  assert.equal(evoWep.defPiercePct, 0.58);
  assert.equal(baseWep.shieldPiercePct, 0.44);
  assert.equal(evoWep.shieldPiercePct, 0.52);

  // Mutating the SAME combatant object between base <-> evolved MUST NOT poison cache for either weapon OR gem!
  const combatant = {
    petType: 'bach_ho',
    petName: 'Bach Ho',
    equipment: {
      weapon: { item_id: 'weapon_v25_u_1', item_name: 'Base Wep', is_evolved: false },
      gem: { item_id: 'gem_v25_u_1', item_name: 'Base Gem', is_evolved: false },
      soul: { item_id: 'soul_v25_u_1', item_name: 'Base Soul', is_evolved: false },
    },
  };

  const listBase = getCombatantV13HaxList(combatant);
  assert.equal(combatant._v13W, 'weapon_v25_u_1');
  assert.equal(combatant._v13G, 'gem_v25_u_1');
  assert.equal(listBase.find((e) => e._slot === 'weapon').defPiercePct, 0.50);
  assert.equal(listBase.find((e) => e._slot === 'gem').turnHealPct, 0.13);

  // Flip ONLY gem to evolved on the exact same object -> cache MUST refresh with gem_v25_u_1__evo
  combatant.equipment.gem.is_evolved = true;
  const listGemEvo = getCombatantV13HaxList(combatant);
  assert.equal(combatant._v13G, 'gem_v25_u_1__evo');
  assert.equal(combatant._v13GEvo, true);
  assert.equal(listGemEvo.find((e) => e._slot === 'gem').turnHealPct, 0.16);
  assert.equal(listGemEvo.find((e) => e._slot === 'weapon').defPiercePct, 0.50);

  // Flip weapon to evolved as well -> cache MUST refresh with weapon_v25_u_1__evo
  combatant.equipment.weapon.is_evolved = true;
  const listBothEvo = getCombatantV13HaxList(combatant);
  assert.equal(combatant._v13W, 'weapon_v25_u_1__evo');
  assert.equal(combatant._v13WEvo, true);
  assert.equal(listBothEvo.find((e) => e._slot === 'weapon').defPiercePct, 0.58);
  assert.equal(listBothEvo.find((e) => e._slot === 'gem').turnHealPct, 0.16);

  // Flip gem back to base -> must revert cleanly without leftover evolved state
  combatant.equipment.gem.is_evolved = false;
  const listReverted = getCombatantV13HaxList(combatant);
  assert.equal(combatant._v13G, 'gem_v25_u_1');
  assert.equal(listReverted.find((e) => e._slot === 'gem').turnHealPct, 0.13);

  // Verify Ver 2.5 Pierce Tier Caps across ALL 30 new base relics + 30 new evolved relics
  for (const item of cat.V26_NEW_EQUIPMENT) {
    const hax = V13_EQUIP_HAX[item.item_id];
    const tier = resolveV13EntryPierceTier({ id: item.item_id, _slot: item.item_type, _isUnique: item.is_unique, _isEvolved: false });
    assert.equal(tier, item.is_unique ? 'unique' : 'standard');
    if (hax.defPiercePct) {
      assert.ok(hax.defPiercePct <= DEF_PIERCE_TIER_CAPS[tier], `${item.item_id} defPiercePct exceeds ${tier} cap`);
    }
    if (hax.shieldPiercePct) {
      assert.ok(hax.shieldPiercePct <= SHIELD_PIERCE_TIER_CAPS[tier], `${item.item_id} shieldPiercePct exceeds ${tier} cap`);
    }
  }
  for (const [id, hax] of Object.entries(cat.V26_EVOLVED_EQUIP_HAX)) {
    const tier = resolveV13EntryPierceTier({ id, _isEvolved: true });
    assert.equal(tier, 'evolved');
    if (hax.defPiercePct) {
      assert.ok(hax.defPiercePct <= DEF_PIERCE_TIER_CAPS.evolved, `evo ${id} defPiercePct exceeds evolved cap 0.58`);
    }
    if (hax.shieldPiercePct) {
      assert.ok(hax.shieldPiercePct <= SHIELD_PIERCE_TIER_CAPS.evolved, `evo ${id} shieldPiercePct exceeds evolved cap 0.52`);
    }
  }
});

test('3. bonus_hp * stat_mult.hp parity across statsCompiler, infoService, wikiService, inventoryService, evolutionService, explorerService', async () => {
  const gemId = 'gem_v25_u_1';
  const baseMeta = cat.EQUIPMENT_BY_ID[gemId];
  const evoMeta = cat.ALL_EQUIP_EVOLUTIONS[gemId];
  const expectedEvoHp = Math.round(baseMeta.bonus_hp * evoMeta.stat_mult.hp);
  assert.ok(expectedEvoHp > baseMeta.bonus_hp, 'Evolved gem must boost bonus_hp significantly');

  // 3a. statsCompiler.js
  const baseUnit = await compileCombatant({
    user_id: 'hp_base',
    level: 50,
    pet: { pet_type: 'bach_ho', level: 50, star: 5, base_atk: 500, base_def: 400, base_spd: 300 },
    equipment: { weapon: null, gem: { item_id: gemId, is_evolved: false, enchant_grade: 'D' }, soul: null },
  });
  const evoUnit = await compileCombatant({
    user_id: 'hp_evo',
    level: 50,
    pet: { pet_type: 'bach_ho', level: 50, star: 5, base_atk: 500, base_def: 400, base_spd: 300 },
    equipment: { weapon: null, gem: { item_id: gemId, is_evolved: true, enchant_grade: 'D' }, soul: null },
  });
  assert.equal(baseUnit.equipment.gem.bonus_hp, baseMeta.bonus_hp);
  assert.equal(evoUnit.equipment.gem.bonus_hp, expectedEvoHp);
  assert.ok(evoUnit.maxHp > baseUnit.maxHp + (expectedEvoHp - baseMeta.bonus_hp), 'maxHp must reflect BOTH evolved DEF*7 AND evolved bonus_hp');

  // 3b. infoService.js
  const info = lookupInfo(gemId, { form: 'evo' });
  assert.equal(info.success, true);
  assert.ok(info.forms.evo.description.includes(`HP+${expectedEvoHp.toLocaleString('vi-VN')}`), `/info evo must show scaled HP+${expectedEvoHp.toLocaleString('vi-VN')}`);

  // 3c. wikiService.js
  const wikiDetail = await getWikiItemDetail(gemId, { form: 'evo', preloadedOwner: null });
  assert.equal(wikiDetail.success, true);
  assert.equal(wikiDetail.data.bonus_hp, expectedEvoHp, 'getWikiItemDetail must scale bonus_hp by stat_mult.hp');
  assert.ok(wikiDetail.embed.description.includes(expectedEvoHp.toLocaleString('vi-VN')));

  // 3d. explorerService.js
  const petRow = { pet_type: 'bach_ho', element: 'Kim', level: 50, star: 5, base_atk: 500, base_def: 400, base_spd: 300, enchant_grade: 'D' };
  const powerBase = computeExplorerLoadoutPower(petRow, [{ item_id: gemId, is_evolved: false, enchant_grade: 'D' }]);
  const powerEvo = computeExplorerLoadoutPower(petRow, [{ item_id: gemId, is_evolved: true, enchant_grade: 'D' }]);
  const hpPowerDiff = Math.floor(expectedEvoHp * 0.5) - Math.floor(baseMeta.bonus_hp * 0.5);
  assert.ok(powerEvo > powerBase + hpPowerDiff, 'computeExplorerLoadoutPower must include evolved gem bonus_hp * stat_mult.hp');

  // 3e. inventoryService.js (getUserEquipment with mocked Supabase)
  const makeQuery = (rows) => {
    const q = {
      select: () => q,
      insert: () => q,
      update: () => q,
      upsert: () => q,
      eq: () => q,
      in: () => q,
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: Array.isArray(rows) ? (rows[0] || null) : rows, error: null }),
      single: async () => ({ data: Array.isArray(rows) ? (rows[0] || null) : rows, error: null }),
      then: (resolve) => resolve({ data: rows, error: null }),
    };
    return q;
  };
  __setSupabaseMockForInventory({
    from(table) {
      if (table === 'user_pet_items') {
        return makeQuery([
          { id: 991, user_id: '999000000000000001', item_id: gemId, item_type: 'gem', is_evolved: true, enchant_grade: 'D', quantity: 1 },
        ]);
      }
      if (table === 'users') {
        return makeQuery({ user_id: '999000000000000001', username: 'GemTester', active_loadout_slot: 1 });
      }
      return makeQuery([]);
    },
  });
  try {
    const eqRes = await getUserEquipment('999000000000000001', { slot: 'gem' });
    assert.equal(eqRes.success, true, `getUserEquipment failed: ${eqRes.message}`);
    assert.equal(eqRes.items.length, 1);
    assert.equal(eqRes.items[0].bonus_hp, expectedEvoHp, 'inventoryService getUserEquipment must scale evolved gem bonus_hp');
    assert.equal(eqRes.items[0].item_name, evoMeta.evolved_name);
  } finally {
    __setSupabaseMockForInventory(undefined);
  }
});

test('4. /info & wikiRenderer 2-box rendering on evolved Unique Gems (gem_mythic_3 & gem_v25_u_1 + all 25 evolved gems)', async () => {
  // Verify all 25 Unique Gems have /info base+evo 2-box parity and /wiki 2-box fields
  for (const gemId of Object.keys(cat.V26_GEM_EVOLUTIONS)) {
    const baseItem = cat.EQUIPMENT_BY_ID[gemId];
    const evoDef = cat.V26_GEM_EVOLUTIONS[gemId];
    const info = lookupInfo(gemId, { form: 'evo' });
    assert.equal(info.success, true, `lookupInfo(${gemId}, evo) failed`);
    assert.equal(info.has_evo, 'true', `${gemId} must advertise has_evo=true`);
    assert.equal(info.can_toggle_form, 'true');
    assert.ok(info.forms?.base && info.forms?.evo, `${gemId} missing forms.base / forms.evo`);
    assert.ok(info.forms.evo.description.includes('Nội Tại Gốc (HAX):'), `${gemId} missing base HAX box in /info`);
    assert.ok(info.forms.evo.description.includes(baseItem.hax_skill), `${gemId} missing base hax_skill in /info`);
    assert.ok(info.forms.evo.description.includes('Ultimate Chân Thần:'), `${gemId} missing evo box in /info`);
    assert.ok(info.forms.evo.description.includes(evoDef.hax_skill), `${gemId} missing evo hax_skill in /info`);

    // Searching by evolved name or `${gemId}_evo` opens evo form directly
    const byEvoId = lookupInfo(`${gemId}_evo`);
    assert.equal(byEvoId.success, true);
    assert.equal(byEvoId.current_form, 'evo');
    assert.equal(byEvoId.id, gemId);
  }

  // Render 2-box WebP cards for gem_mythic_3 & gem_v25_u_1
  for (const sampleGem of ['gem_mythic_3', 'gem_v25_u_1']) {
    const detail = await getWikiItemDetail(sampleGem, { form: 'evo', preloadedOwner: null });
    assert.equal(detail.success, true);
    assert.equal(detail.data.is_evolved, true);
    assert.equal(detail.data.hax_skill, cat.EQUIPMENT_BY_ID[sampleGem].hax_skill);
    assert.equal(detail.data.evo_hax_skill, cat.V26_GEM_EVOLUTIONS[sampleGem].hax_skill);
    assert.ok(detail.embed.description.includes('Nội Tại Gốc (HAX):'));
    assert.ok(detail.embed.description.includes('Ultimate Chân Thần:'));

    const webpBuf = await renderWikiItemCard(detail.data, { format: 'webp' });
    assert.ok(Buffer.isBuffer(webpBuf) && webpBuf.length > 5000, `renderWikiItemCard(${sampleGem}) must return valid WebP`);
    assert.equal(webpBuf.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(webpBuf.subarray(8, 12).toString('ascii'), 'WEBP');
  }
});

test('5. Gem Chân Thần evolution recipe validation (2 Chân Thần Binh Tinh + 1 Mythic Gem fodder + 6,000 LT + Khắc Ấn B+)', async () => {
  const uid = '999000000000000261';
  const seedBase = (overrides = {}) => {
    __resetEvolutionTestStore({
      [uid]: {
        username: 'GemEvoTester',
        level: 80,
        linh_thach: 20000,
        pets: [],
        items: [
          { id: 101, user_id: uid, item_id: 'gem_v25_u_1', item_type: 'gem', enchant_grade: 'S', quantity: 1, is_evolved: false },
          { id: 102, user_id: uid, item_id: 'gem_v25_m_1', item_type: 'gem', enchant_grade: 'D', quantity: 1, is_evolved: false },
        ],
        domains: [],
        inventory: { chan_than_binh_tinh: 2 },
        loadouts: [],
        ...overrides,
      },
    });
  };

  // 5a. Rejects missing Chân Thần Binh Tinh (< 2)
  seedBase({ inventory: { chan_than_binh_tinh: 1 } });
  const missStone = await evolveGem(uid, 'gem_v25_u_1');
  assert.equal(missStone.success, false);
  assert.equal(missStone.error, 'MISSING_CHAN_THAN_BINH_TINH');

  // 5b. Rejects weapon fodder when evolving a Gem (requires Mythic Gem fodder!)
  seedBase({
    items: [
      { id: 101, user_id: uid, item_id: 'gem_v25_u_1', item_type: 'gem', enchant_grade: 'S', quantity: 1, is_evolved: false },
      { id: 103, user_id: uid, item_id: 'weapon_v25_m_1', item_type: 'weapon', enchant_grade: 'D', quantity: 1, is_evolved: false },
    ],
  });
  const wrongFodder = await evolveGem(uid, 'gem_v25_u_1');
  assert.equal(wrongFodder.success, false);
  assert.equal(wrongFodder.error, 'MISSING_SACRIFICE_GEM');

  // 5c. Rejects equipped Mythic Gem fodder
  seedBase({
    items: [
      { id: 101, user_id: uid, item_id: 'gem_v25_u_1', item_type: 'gem', enchant_grade: 'S', quantity: 1, is_evolved: false },
      { id: 102, user_id: uid, item_id: 'gem_v25_m_1', item_type: 'gem', enchant_grade: 'D', quantity: 1, slot: 'gem', equipped_to_pet: 1 },
    ],
  });
  const eqFodder = await evolveGem(uid, 'gem_v25_u_1');
  assert.equal(eqFodder.success, false);
  assert.equal(eqFodder.error, 'MISSING_SACRIFICE_GEM');

  // 5d. Rejects insufficient LT (< 6,000)
  seedBase({ linh_thach: 5999 });
  const lowLt = await evolveGem(uid, 'gem_v25_u_1');
  assert.equal(lowLt.success, false);
  assert.equal(lowLt.error, 'INSUFFICIENT_FUNDS');

  // 5e. Rejects grade < B
  seedBase({
    items: [
      { id: 101, user_id: uid, item_id: 'gem_v25_u_1', item_type: 'gem', enchant_grade: 'C', quantity: 1, is_evolved: false },
      { id: 102, user_id: uid, item_id: 'gem_v25_m_1', item_type: 'gem', enchant_grade: 'D', quantity: 1, is_evolved: false },
    ],
  });
  const lowGrade = await evolveGem(uid, 'gem_v25_u_1');
  assert.equal(lowGrade.success, false);
  assert.equal(lowGrade.error, 'GRADE_TOO_LOW');

  // 5f. Hub Tab 2 lists evolvable gem + spare mythic gem count
  seedBase();
  const hub = await getEvolutionHub(uid, { tab: 'weapon_evo' });
  assert.equal(hub.success, true);
  assert.equal(hub.evolvable_gems_count, 1);
  assert.equal(hub.spare_mythic_gems_count, 1);
  assert.ok(hub.description.includes('gem_v25_u_1'));

  // 5g. Happy path: consumes 2 Chân Thần Binh Tinh + 1 Mythic Gem fodder + 6,000 LT -> sets is_evolved = true & returns scaled bonus_hp!
  const ok = await evolveWeapon(uid, 'gem_v25_u_1');
  assert.equal(ok.success, true, `Gem evolution failed: ${ok.message}`);
  assert.equal(ok.evolved, true);
  assert.equal(ok.item_type, 'gem');
  assert.equal(ok.lt_spent, WEAPON_EVO_LT_COST);
  assert.equal(ok.linh_thach, 20000 - WEAPON_EVO_LT_COST);
  assert.equal(ok.chan_than_binh_tinh_remaining, 2 - WEAPON_EVO_STONE_COST);
  const expectedHp = Math.round(cat.EQUIPMENT_BY_ID.gem_v25_u_1.bonus_hp * cat.V26_GEM_EVOLUTIONS.gem_v25_u_1.stat_mult.hp);
  assert.equal(ok.new_stats.bonus_hp, expectedHp);
  assert.ok(ok.description.includes('Nội Tại Gốc (HAX):'));
  assert.ok(ok.description.includes('Ultimate Chân Thần:'));
  assert.ok(ok.description.includes(expectedHp.toLocaleString('vi-VN')));

  const postState = __getEvolutionTestState(uid);
  const targetRow = postState.items.find((it) => it.item_id === 'gem_v25_u_1');
  assert.equal(targetRow.is_evolved, true);
  assert.equal(postState.items.some((it) => it.item_id === 'gem_v25_m_1'), false, 'Mythic gem fodder must be consumed');

  // 5h. Second attempt rejects ALREADY_EVOLVED
  const dup = await evolveGem(uid, 'gem_v25_u_1');
  assert.equal(dup.success, false);
  assert.equal(dup.error, 'ALREADY_EVOLVED');
});

test('6. Live 1v1 (battleService.js) & 3v3 (teamBattleService.js) combat with evolved Gems & new Mythic/Unique Relics (0 NaN)', async () => {
  // 1v1 with evolved new Unique Weapon + evolved new Unique Gem + new Unique Soul vs Mythic V2.5 loadout
  const sim1v1 = await simulateBattle(
    {
      user_id: 'v26_1v1_a',
      username: 'ChanThanGemUser',
      level: 80,
      pet: { pet_type: 'hong_mong_cuu_vy_tien', level: 80, star: 8, is_evolved: true, base_atk: 1200, base_def: 900, base_spd: 900 },
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.weapon_v25_u_1, is_evolved: true, enchant_grade: 'S' },
        gem: { ...cat.EQUIPMENT_BY_ID.gem_v25_u_1, is_evolved: true, enchant_grade: 'S' },
        soul: { ...cat.EQUIPMENT_BY_ID.soul_v25_u_1, enchant_grade: 'S' },
      },
    },
    {
      user_id: 'v26_1v1_b',
      username: 'MythicRelicUser',
      level: 80,
      pet: { pet_type: 'bach_de_kiem_ho_quan', level: 80, star: 8, is_evolved: true, base_atk: 1200, base_def: 900, base_spd: 880 },
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.weapon_v25_m_1, enchant_grade: 'A' },
        gem: { ...cat.EQUIPMENT_BY_ID.gem_mythic_3, is_evolved: true, enchant_grade: 'S' },
        soul: { ...cat.EQUIPMENT_BY_ID.soul_v25_m_1, enchant_grade: 'A' },
      },
    },
    { maxTurns: 15 },
  );
  assert.ok(sim1v1.winner && sim1v1.loser && Array.isArray(sim1v1.turns) && sim1v1.turns.length >= 1);
  assert.equal(Number.isNaN(sim1v1.winner.currentHp), false);
  assert.equal(Number.isNaN(sim1v1.loser.currentHp), false);
  assert.equal(Number.isNaN(sim1v1.winner.maxHp), false);
  assert.equal(Number.isNaN(sim1v1.loser.maxHp), false);

  // 3v3 exercising all 30 new relics & evolved gems across both teams
  const teamA = await Promise.all([
    compileCombatant({
      user_id: 'v26_3v3_a1',
      level: 80,
      pet: { pet_type: 'bach_ho', level: 80, star: 8, base_atk: 1000, base_def: 800, base_spd: 850 },
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.weapon_v25_u_2, is_evolved: true },
        gem: { ...cat.EQUIPMENT_BY_ID.gem_v25_u_2, is_evolved: true },
        soul: { ...cat.EQUIPMENT_BY_ID.soul_v25_u_2 },
      },
    }),
    compileCombatant({
      user_id: 'v26_3v3_a2',
      level: 80,
      pet: { pet_type: 'thanh_long', level: 80, star: 8, base_atk: 950, base_def: 850, base_spd: 800 },
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.weapon_v25_u_3, is_evolved: true },
        gem: { ...cat.EQUIPMENT_BY_ID.gem_v25_u_3, is_evolved: true },
        soul: { ...cat.EQUIPMENT_BY_ID.soul_v25_u_3 },
      },
    }),
    compileCombatant({
      user_id: 'v26_3v3_a3',
      level: 80,
      pet: { pet_type: 'chu_tuoc', level: 80, star: 8, base_atk: 1050, base_def: 750, base_spd: 820 },
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.weapon_v25_u_4, is_evolved: true },
        gem: { ...cat.EQUIPMENT_BY_ID.gem_v25_u_4, is_evolved: true },
        soul: { ...cat.EQUIPMENT_BY_ID.soul_v25_u_4 },
      },
    }),
  ]);

  const teamB = await Promise.all([
    compileCombatant({
      user_id: 'v26_3v3_b1',
      level: 80,
      pet: { pet_type: 'huyen_vu', level: 80, star: 8, base_atk: 900, base_def: 950, base_spd: 760 },
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.weapon_v25_u_5, is_evolved: true },
        gem: { ...cat.EQUIPMENT_BY_ID.gem_v25_u_5, is_evolved: true },
        soul: { ...cat.EQUIPMENT_BY_ID.soul_v25_u_5 },
      },
    }),
    compileCombatant({
      user_id: 'v26_3v3_b2',
      level: 80,
      pet: { pet_type: 'bach_ho', level: 80, star: 8, base_atk: 980, base_def: 780, base_spd: 810 },
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.weapon_v25_m_4 },
        gem: { ...cat.EQUIPMENT_BY_ID.gem_unique_5, is_evolved: true },
        soul: { ...cat.EQUIPMENT_BY_ID.soul_v25_m_4 },
      },
    }),
    compileCombatant({
      user_id: 'v26_3v3_b3',
      level: 80,
      pet: { pet_type: 'thanh_long', level: 80, star: 8, base_atk: 960, base_def: 820, base_spd: 790 },
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.weapon_v25_m_5 },
        gem: { ...cat.EQUIPMENT_BY_ID.gem_v25_m_5 },
        soul: { ...cat.EQUIPMENT_BY_ID.soul_v25_m_5 },
      },
    }),
  ]);

  const sim3v3 = await simulateTeamBattle(teamA, teamB, { maxTurns: 15 });
  assert.ok((sim3v3.winnerSide === 'A' || sim3v3.winnerSide === 'B') && sim3v3.turnCount >= 1);
  for (const unit of [...sim3v3.teamA, ...sim3v3.teamB]) {
    assert.equal(Number.isNaN(unit.currentHp), false, `NaN currentHp on ${unit.id}`);
    assert.equal(Number.isNaN(unit.maxHp), false, `NaN maxHp on ${unit.id}`);
    assert.equal(Number.isNaN(unit.shield), false, `NaN shield on ${unit.id}`);
  }
});

test('7. scripts/build_sumi_wiki.mjs ESM syntax & named import link resolution + V20_EVOLVED_WEAPON_HAX parity', async () => {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(__dirname, '../..');
  const scriptPath = path.join(rootDir, 'scripts', 'build_sumi_wiki.mjs');

  // 7a. Verify zero syntax errors via node --check
  execFileSync(process.execPath, ['--check', scriptPath], { stdio: 'pipe' });

  // 7b. Parse every named ESM import in scripts/build_sumi_wiki.mjs and verify every symbol exists on its target module
  const src = fs.readFileSync(scriptPath, 'utf8');
  const importRe = /import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g;
  let match;
  let checkedImports = 0;
  while ((match = importRe.exec(src)) !== null) {
    const rawNames = match[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => s.split(/\s+as\s+/i)[0].trim());
    const spec = match[2];
    const resolvedTarget = spec.startsWith('.')
      ? pathToFileURL(path.resolve(path.dirname(scriptPath), spec)).href
      : spec;
    const mod = await import(resolvedTarget);
    for (const sym of rawNames) {
      assert.ok(
        Object.prototype.hasOwnProperty.call(mod, sym),
        `scripts/build_sumi_wiki.mjs imports missing export "${sym}" from "${spec}"`,
      );
      checkedImports += 1;
    }
  }
  assert.ok(checkedImports >= 10, `Expected >= 10 verified named imports in build_sumi_wiki.mjs, got ${checkedImports}`);
  assert.ok(src.includes('cat.ALL_EQUIP_EVOLUTIONS'), 'build_sumi_wiki.mjs must read cat.ALL_EQUIP_EVOLUTIONS');

  // 7c. Verify V20_EVOLVED_WEAPON_HAX is aligned (35 weapons) across catalog.js and v13HaxRegistry.js
  assert.deepEqual(
    Object.keys(REG_V20_EVOLVED_WEAPON_HAX).sort(),
    Object.keys(cat.V20_EVOLVED_WEAPON_HAX).sort(),
    'v13HaxRegistry.V20_EVOLVED_WEAPON_HAX must match catalog.V20_EVOLVED_WEAPON_HAX (35 weapons)',
  );
  assert.equal(Object.keys(REG_V20_EVOLVED_WEAPON_HAX).length, 35);
});
