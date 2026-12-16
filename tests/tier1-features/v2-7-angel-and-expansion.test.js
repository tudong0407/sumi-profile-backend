import fs from 'fs';
import path from 'path';
import test from 'node:test';
import assert from 'node:assert/strict';

import * as cat from '../../src/data/catalog.js';
import * as v27 from '../../src/data/v27ExpansionCatalog.js';
import * as v27Sig from '../../src/data/v27SignatureRelicsCatalog.js';
import * as eh from '../../src/config/emojiHelper.js';
import { V13_PET_HAX, V13_EQUIP_HAX, ALL_EVOLVED_EQUIP_HAX, getCombatantV13HaxList } from '../../src/services/battleEngine/v13HaxRegistry.js';
import { compileCombatant, createInitialCombatState } from '../../src/services/battleEngine/statsCompiler.js';
import { evaluateSignatureSetBonus } from '../../src/services/battleEngine/setBonusEngine.js';
import { getActiveSignatureRelicUltimates } from '../../src/services/battleEngine/ultimateEngine.js';
import { GENESIS_SKILL_REGISTRY, getCombatantSignatureGenesisList } from '../../src/services/battleEngine/genesisEngine.js';
import {
  triggerTurnStart,
  triggerAttackPhase,
  triggerDamageReceived,
  triggerHaxTurnEnd,
  getConvertedBonusDef,
} from '../../src/services/battleEngine/haxEngine.js';
import { simulateBattle, simulateBattleFast } from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle } from '../../src/services/battleEngine/teamBattleService.js';
import { getSignatureRelicCatalogSummary, assertValidPublicWishlistPet } from '../../src/services/signatureRelicService.js';
import { resolveEquipItemAsset, resolvePetSplashAsset } from '../../src/canvas/drawUtils.js';

const MASTER_JSON_PATH = 'C:/Users/Fuyumi-ASUSF16/.gemini/antigravity/scratch/Ver2_7_Mega_Art_Prompt_Pack/SuMi_Ver2_7_All_307_Prompts_Master.json';
const METRICS_JSON_PATH = path.resolve(process.cwd(), 'src/data/v18BondFrameMetrics.json');
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

const ANGEL_PET_IDS = [
  'thanh_linh_angel',
  'loi_phat_angel',
  'doa_lac_angel',
  'thanh_thu_angel',
  'tinh_khong_angel',
];

function cleanMasterName(nameVi) {
  return String(nameVi || '')
    .replace(/^Huy Hiệu Medallion Hồn Nguyên\s*•\s*/i, '')
    .replace(/\s*—\s*(Bản Gốc|Chân Thần|Hồn Nguyên|Dạng\s+[123]:\s*[^—]+)$/i, '')
    .replace(/\s*\(Chân Thần\)$/i, '')
    .trim();
}

function makeRawUnit(id, petType, overrides = {}) {
  const st = createInitialCombatState();
  return {
    id,
    name: id,
    petName: petType,
    petType,
    element: 'Quang',
    equippedItems: [],
    equipment: {},
    atk: 2000,
    baseAtk: 2000,
    def: 1200,
    baseDef: 1200,
    spd: 1000,
    baseSpd: 1000,
    maxHp: 20000,
    currentHp: 20000,
    shield: 0,
    critRate: 0.05,
    domainRuntime: { own: null, incomingDebuffs: {} },
    setBonus: { active: false, statBonusPct: 0, defPiercePct: 0, bonusStartingLinhMach: 0 },
    state: st,
    ...overrides,
    state: { ...st, ...(overrides.state || {}) },
  };
}

test('1. 1:1 Master JSON Parity across 307 prompts, 279 emoji_keys, 0 collisions & 0 Unicode emojis', () => {
  const master = JSON.parse(fs.readFileSync(MASTER_JSON_PATH, 'utf8'));
  const items = master.items || [];
  assert.equal(items.length, 307, 'Expected 307 items in Master JSON');

  // Verify 279 emoji_key entries resolve in emojiHelper without missing keys
  const masterEmojiKeys = [...new Set(items.map((x) => x.emoji_key).filter(Boolean))];
  assert.equal(Object.keys(v27.V27_PLACEHOLDER_EMOJI_FALLBACKS).length, 279);
  for (const ek of masterEmojiKeys) {
    assert.ok(eh.getEmojiEntry(ek), `Missing emojiHelper resolution for Master emoji_key: ${ek}`);
    assert.ok(eh.em(ek), `em('${ek}') returned empty string`);
  }

  const frameMetrics = JSON.parse(fs.readFileSync(METRICS_JSON_PATH, 'utf8'));

  // Batch 1: 12 /uocnguyen resource placeholders mapped in V27_PLACEHOLDER_EMOJI_FALLBACKS
  const b1 = items.filter((i) => i.batch === 1);
  assert.equal(b1.length, 12);
  for (const row of b1) {
    if (row.emoji_key) {
      assert.ok(v27.V27_PLACEHOLDER_EMOJI_FALLBACKS[row.emoji_key], `Missing Batch 1 fallback for ${row.emoji_key}`);
    }
  }

  // Batch 2: 20 Supreme Pets + 20 _evo
  const b2 = items.filter((i) => i.batch === 2);
  assert.equal(b2.length, 40);
  for (const row of b2) {
    if (row.id.endsWith('_evo')) {
      const baseId = row.id.slice(0, -4);
      const evo = cat.ALL_PET_EVOLUTIONS[baseId];
      assert.ok(evo, `Missing Batch 2 pet evolution: ${baseId}`);
      assert.equal(`assets/${evo.evo_image_file}`, row.target_rel_path);
      assert.ok(evo.evolved_name.includes(cleanMasterName(row.name_vi)) || cleanMasterName(row.name_vi).includes(evo.evolved_name.replace(/\s*\(Chân Thần\)$/i, '')), `Name mismatch on ${row.id}`);
    } else {
      const pet = cat.PET_BY_TYPE[row.id];
      assert.ok(pet, `Missing Batch 2 pet: ${row.id}`);
      assert.equal(pet.element, row.element, `Element mismatch on ${row.id}`);
      assert.equal(`assets/${pet.image_file}`, row.target_rel_path);
      assert.equal(pet.pet_name, cleanMasterName(row.name_vi), `Name mismatch on ${row.id}`);
      assert.equal(EMOJI_RE.test(`${pet.pet_name} ${pet.hax_skill} ${pet.hax_description}`), false);
    }
  }

  // Batch 3: 13 Hon Nguyen lines x 6 assets (base, _evo, _hon_nguyen, _hn, frame_bond_, frame_hon_nguyen_)
  const b3 = items.filter((i) => i.batch === 3);
  assert.equal(b3.length, 78);
  for (const row of b3) {
    if (row.id.startsWith('frame_bond_') || row.id.startsWith('frame_hon_nguyen_')) {
      const fr = cat.AVATAR_FRAME_BY_ID[row.id];
      assert.ok(fr, `Missing Batch 3 avatar frame: ${row.id}`);
      assert.ok(frameMetrics[row.id], `Missing frame metrics for ${row.id}`);
      assert.equal(`assets/${fr.image_path}`, row.target_rel_path);
    } else if (row.id.endsWith('_hn')) {
      const baseId = row.id.slice(0, -3);
      const hn = cat.ALL_V20_HON_NGUYEN_BY_PET[baseId];
      assert.ok(hn, `Missing Batch 3 HN icon entry: ${baseId}`);
      assert.equal(`assets/${hn.hn_image_fallback}`, row.target_rel_path);
    } else if (row.id.endsWith('_hon_nguyen')) {
      const baseId = row.id.slice(0, -11);
      const hn = cat.ALL_V20_HON_NGUYEN_BY_PET[baseId];
      assert.ok(hn, `Missing Batch 3 HN splash entry: ${baseId}`);
      assert.equal(`assets/${hn.hn_splash_file}`, row.target_rel_path);
      assert.equal(hn.hon_nguyen_name, cleanMasterName(row.name_vi));
    } else if (row.id.endsWith('_evo')) {
      const baseId = row.id.slice(0, -4);
      const evo = cat.ALL_PET_EVOLUTIONS[baseId];
      assert.ok(evo, `Missing Batch 3 evo entry: ${baseId}`);
      assert.equal(`assets/${evo.evo_image_file}`, row.target_rel_path);
    } else {
      const pet = cat.PET_BY_TYPE[row.id];
      assert.ok(pet, `Missing Batch 3 pet: ${row.id}`);
      assert.equal(pet.element, row.element);
      assert.equal(`assets/${pet.image_file}`, row.target_rel_path);
      assert.equal(pet.pet_name, cleanMasterName(row.name_vi));
    }
  }

  // Batch 4: 13 Owners x 3 Slots x 3 Stages = 117 Signature stage prompts
  const b4 = items.filter((i) => i.batch === 4);
  assert.equal(b4.length, 117);
  for (const row of b4) {
    const m = row.id.match(/^(sig_(?:weapon|gem|soul)_.+)_s([123])$/);
    assert.ok(m, `Unexpected Batch 4 signature stage id format: ${row.id}`);
    const baseItemId = m[1];
    const stageNum = Number(m[2]);
    const sig = cat.EQUIPMENT_BY_ID[baseItemId];
    assert.ok(sig && sig.is_signature, `Missing signature item: ${baseItemId}`);
    assert.equal(sig.element, row.element, `Element mismatch on ${baseItemId}`);
    assert.equal(cat.getSignatureRelicAssetPath(baseItemId, stageNum), row.target_rel_path);
    assert.equal(sig.item_name, cleanMasterName(row.name_vi));
    assert.equal(EMOJI_RE.test(`${sig.item_name} ${sig.hax_skill} ${sig.hax_description}`), false);
  }

  // Batch 5: 30 Unique Relics + 10 Weapon Evos + 10 Gem Evos + 10 Domains = 60
  const b5 = items.filter((i) => i.batch === 5);
  assert.equal(b5.length, 60);
  for (const row of b5) {
    if (row.id.startsWith('domain_unique_')) {
      const dom = cat.DOMAIN_BY_ID[row.id];
      assert.ok(dom, `Missing Batch 5 domain: ${row.id}`);
      assert.equal(`assets/${dom.file}`, row.target_rel_path);
      assert.equal(dom.name, row.name_vi);
      assert.equal(EMOJI_RE.test(`${dom.name} ${dom.buff_desc} ${dom.debuff_desc}`), false);
    } else if (row.id.endsWith('_evo')) {
      const baseId = row.id.slice(0, -4);
      const evo = cat.ALL_EQUIP_EVOLUTIONS[baseId];
      assert.ok(evo, `Missing Batch 5 equip evolution: ${baseId}`);
      assert.equal(`assets/${evo.evo_image_file}`, row.target_rel_path);
      assert.equal(evo.evolved_name, row.name_vi);
      assert.equal(EMOJI_RE.test(`${evo.evolved_name} ${evo.evolved_hax_skill} ${evo.evolved_hax_desc}`), false);
    } else {
      const eq = cat.EQUIPMENT_BY_ID[row.id];
      assert.ok(eq, `Missing Batch 5 equipment: ${row.id}`);
      assert.equal(eq.element, row.element);
      assert.equal(`assets/${eq.file}`, row.target_rel_path);
      assert.equal(eq.item_name, row.name_vi);
      assert.equal(EMOJI_RE.test(`${eq.item_name} ${eq.hax_skill} ${eq.hax_description}`), false);
    }
  }
});

test('2. Stat Scaling Bounds, Species Flags (Kemo/Elf/Angel), Caps & HAX/Ult Uniqueness', () => {
  assert.equal(v27.V27_SUPREME_PETS.length, 20);
  assert.equal(v27.V27_HN_LINE_PETS.length, 13);
  assert.equal(v27.V27_KEMO_PETS.length, 5);
  assert.equal(v27.V27_ELF_PETS.length, 3);
  assert.equal(v27.V27_ANGEL_PETS.length, 5);

  const fuyumi = cat.PET_BY_TYPE.cuu_vi_hong_ho;
  assert.equal(fuyumi.base_atk, 99999);
  assert.equal(fuyumi.base_def, 99999);
  assert.equal(fuyumi.base_spd, 99999);

  const supCount = v27.V27_SUPREME_PETS.length;
  const supAvgAtk = v27.V27_SUPREME_PETS.reduce((s, p) => s + p.base_atk, 0) / supCount;
  const supAvgDef = v27.V27_SUPREME_PETS.reduce((s, p) => s + p.base_def, 0) / supCount;
  const supAvgSpd = v27.V27_SUPREME_PETS.reduce((s, p) => s + p.base_spd, 0) / supCount;
  const supAvgHp = v27.V27_SUPREME_PETS.reduce((s, p) => s + p.base_hp, 0) / supCount;
  assert.ok(supAvgAtk >= 590 && supAvgAtk <= 610, `Supreme avg ATK ${supAvgAtk} out of target (~600)`);
  assert.ok(supAvgDef >= 565 && supAvgDef <= 590, `Supreme avg DEF ${supAvgDef} out of target (~575)`);
  assert.ok(supAvgSpd >= 585 && supAvgSpd <= 610, `Supreme avg SPD ${supAvgSpd} out of target (~595)`);
  assert.ok(supAvgHp >= 3800 && supAvgHp <= 3950, `Supreme avg HP ${supAvgHp} out of target (~3870)`);

  const seenUltNames = new Set();
  for (const p of v27.V27_SUPREME_PETS) {
    assert.equal(Boolean(p.is_unique), true);
    assert.ok(!p.is_angel && !p.is_elf && !p.is_kemonomimi, `${p.pet_type} must be a pure beast`);
    assert.ok(p.base_atk >= 510 && p.base_atk <= 700, `${p.pet_type} base_atk ${p.base_atk} out of range`);
    assert.ok(p.base_def >= 500 && p.base_def <= 700, `${p.pet_type} base_def ${p.base_def} out of range`);
    assert.ok(p.base_spd >= 500 && p.base_spd <= 700, `${p.pet_type} base_spd ${p.base_spd} out of range`);
    const evo = cat.ALL_PET_EVOLUTIONS[p.pet_type];
    assert.ok(evo && evo.stat_mult.atk >= 1.44 && evo.stat_mult.atk <= 1.48);
    assert.ok(!seenUltNames.has(evo.ultimate.name), `Duplicate ult name ${evo.ultimate.name}`);
    seenUltNames.add(evo.ultimate.name);
  }

  for (const p of v27.V27_HN_LINE_PETS) {
    assert.equal(Boolean(p.is_unique), true);
    const evo = cat.ALL_PET_EVOLUTIONS[p.pet_type];
    const hn = cat.ALL_V20_HON_NGUYEN_BY_PET[p.pet_type];
    assert.ok(evo && evo.stat_mult.atk >= 1.44 && evo.stat_mult.atk <= 1.48);
    assert.ok(hn && hn.stat_mult.atk >= 1.47 && hn.stat_mult.atk <= 1.50);
    assert.ok(p.base_atk < fuyumi.base_atk && p.base_spd < fuyumi.base_spd);
    assert.ok(!seenUltNames.has(evo.ultimate.name));
    seenUltNames.add(evo.ultimate.name);

    if (ANGEL_PET_IDS.includes(p.pet_type)) {
      assert.equal(p.is_angel, true);
      assert.equal(p.species_tag, 'angel');
      assert.equal(p.species_label, 'Thiên Thần (Angel)');
      assert.ok(p.base_spd >= 690 && p.base_spd <= 770, `Angel ${p.pet_type} base_spd ${p.base_spd} must be in 690-770`);
    } else if (p.pet_type.endsWith('_elf')) {
      assert.equal(p.is_elf, true);
      assert.equal(p.species_tag, 'elf');
    } else {
      assert.equal(p.is_kemonomimi, true);
      assert.equal(p.species_tag, 'kemo');
    }
  }

  // Cap compliance across V27 unique & evolved items
  for (const [id, hx] of Object.entries(v27.V27_EQUIP_HAX)) {
    assert.ok((hx.defPiercePct || 0) <= 0.52, `${id} defPiercePct exceeds 52%`);
    assert.ok((hx.shieldPiercePct || 0) <= 0.46, `${id} shieldPiercePct exceeds 46%`);
    assert.ok((hx.reflectPct || 0) <= 0.58, `${id} reflectPct exceeds 58%`);
    assert.ok((hx.dotResistPct || 0) <= 0.55, `${id} dotResistPct exceeds 55%`);
    assert.ok((hx.startSpdStealPct || 0) <= 0.32, `${id} startSpdStealPct exceeds 32%`);
  }
  for (const [id, hx] of Object.entries({ ...v27.V27_EVOLVED_WEAPON_HAX, ...v27.V27_EVOLVED_GEM_HAX })) {
    assert.ok((hx.defPiercePct || 0) <= 0.58, `${id} evo defPiercePct exceeds 58%`);
    assert.ok((hx.shieldPiercePct || 0) <= 0.52, `${id} evo shieldPiercePct exceeds 52%`);
    assert.ok((hx.reflectPct || 0) <= 0.65, `${id} evo reflectPct exceeds 65%`);
    assert.ok((hx.dotResistPct || 0) <= 0.55, `${id} evo dotResistPct exceeds 55%`);
    assert.ok((hx.startSpdStealPct || 0) <= 0.32, `${id} evo startSpdStealPct exceeds 32%`);
  }
});

test('3. Angel SPD-Scaled HAX in Unit Hooks, 1v1 (simulateBattle) & 3v3 (simulateTeamBattle)', async () => {
  // 3a. thanh_linh_angel: spdToHealBonusPct + spdToTurnShieldPct
  const tlSlow = makeRawUnit('tl1', 'thanh_linh_angel', { spd: 500, baseSpd: 500, maxHp: 20000, currentHp: 12000 });
  const tlFast = makeRawUnit('tl2', 'thanh_linh_angel', { spd: 3000, baseSpd: 3000, maxHp: 20000, currentHp: 12000 });
  const dummyFoe = makeRawUnit('foe', 'bach_ho', { spd: 400, baseSpd: 400 });
  const evSlow = triggerTurnStart(tlSlow, dummyFoe, () => 0.5, 1, { fastMode: false });
  const evFast = triggerTurnStart(tlFast, dummyFoe, () => 0.5, 1, { fastMode: false });
  assert.ok(tlFast.shield > tlSlow.shield, 'High SPD thanh_linh_angel must generate larger SPD turn shield');
  assert.ok(tlFast.currentHp > tlSlow.currentHp, 'High SPD thanh_linh_angel must boost turn heal potency');
  assert.ok(evFast.events.some((e) => e.skill.includes('Khiên Tốc') || e.skill.includes('Tốc Dược')));

  // 3b. loi_phat_angel: spdAdvShockTrueDmgPct scales with SPD lead over target
  const lpActor = makeRawUnit('lp1', 'loi_phat_angel', { element: 'Lôi', spd: 2500, baseSpd: 2500 });
  const slowerTarget = makeRawUnit('t1', 'bach_ho', { spd: 800, baseSpd: 800 });
  const fasterTarget = makeRawUnit('t2', 'bach_ho', { spd: 2800, baseSpd: 2800 });
  const atkAhead = triggerAttackPhase(lpActor, slowerTarget, 2000, () => 0.99, { multiplier: 1, isTrueDamage: false }, { fastMode: false, turnNumber: 1 });
  const atkBehind = triggerAttackPhase(lpActor, fasterTarget, 2000, () => 0.99, { multiplier: 1, isTrueDamage: false }, { fastMode: false, turnNumber: 1 });
  assert.ok(atkAhead.damage > atkBehind.damage, 'loi_phat_angel must deal extra Shock damage when faster than enemy');
  assert.ok(atkAhead.haxTriggered && atkAhead.haxTriggered.includes('Lôi Tốc Chênh'));

  // 3c. doa_lac_angel: spdToCounterTrueDmgPct triggers counterstrike on hit
  const dlTarget = makeRawUnit('dl1', 'doa_lac_angel', { element: 'Ám', spd: 2200, baseSpd: 2200, atk: 2400 });
  const dlAttacker = makeRawUnit('atk1', 'bach_ho', { spd: 900, baseSpd: 900 });
  const dlRecv = triggerDamageReceived(dlTarget, 1500, dlAttacker, () => 0.99, { fastMode: false, turnNumber: 1 });
  assert.ok(dlRecv.counterStrikeDamage >= Math.floor(2200 * 0.52), `Expected SPD counter >= 1144, got ${dlRecv.counterStrikeDamage}`);
  assert.ok(dlRecv.counterStrikeShieldPierce >= 0.46);
  assert.ok(dlRecv.events.some((e) => e.skill.includes('Huyết Phản Tốc')));

  // 3d. thanh_thu_angel: spdToDefPct in compileCombatant & excess in getConvertedBonusDef + spdToDmgRedPct
  const ttCompiled = await compileCombatant({
    user_id: 'tt_angel',
    level: 50,
    pet: { pet_type: 'thanh_thu_angel', level: 50, star: 8, is_evolved: true },
  });
  const ttRefBaseline = await compileCombatant({
    user_id: 'tt_ref',
    level: 50,
    pet: { pet_type: 'bach_ho', level: 50, star: 8, base_atk: ttCompiled.pet.base_atk, base_def: ttCompiled.pet.base_def, base_spd: ttCompiled.pet.base_spd },
  });
  assert.ok(ttCompiled.def > ttRefBaseline.def, 'thanh_thu_angel must convert SPD into compiled DEF');
  const ttRawLow = makeRawUnit('ttl', 'thanh_thu_angel', { def: 1000, spd: 500, baseSpd: 500 });
  const ttRawHigh = makeRawUnit('tth', 'thanh_thu_angel', { def: 1000, spd: 2200, baseSpd: 2200 });
  assert.ok(getConvertedBonusDef(ttRawHigh) > getConvertedBonusDef(ttRawLow));
  const recvLow = triggerDamageReceived(ttRawLow, 5000, dlAttacker, () => 0.99, { fastMode: true, turnNumber: 1 });
  const recvHigh = triggerDamageReceived(ttRawHigh, 5000, dlAttacker, () => 0.99, { fastMode: true, turnNumber: 1 });
  assert.ok(recvHigh.finalDamage < recvLow.finalDamage, 'Higher SPD on thanh_thu_angel must reduce incoming damage via spdToDmgRedPct');

  // 3e. tinh_khong_angel: spdEndTurnBurstPct + spdEndTurnExecuteThreshold via triggerHaxTurnEnd
  const tkFull = makeRawUnit('tk1', 'tinh_khong_angel', { spd: 2400, baseSpd: 2400, atk: 3000 });
  const foeHighHp = makeRawUnit('fh', 'bach_ho', { maxHp: 50000, currentHp: 45000 });
  const foeLowHp = makeRawUnit('fl', 'bach_ho', { maxHp: 50000, currentHp: 12000 });
  const endNorm = triggerHaxTurnEnd([tkFull], [foeHighHp], () => 0.5, 1, { fastMode: false });
  const endExec = triggerHaxTurnEnd([tkFull], [foeLowHp], () => 0.5, 1, { fastMode: false });
  assert.equal(endNorm.length, 1);
  assert.equal(endExec.length, 1);
  assert.ok(endExec[0].damage > endNorm[0].damage, 'spdEndTurnExecuteThreshold <= 35% HP must amplify end-turn burst by 1.65x');

  // 3f. Live 1v1 & 3v3 across all 5 Angels (normal + _fastMode)
  for (const angelId of ANGEL_PET_IDS) {
    const sim1v1 = await simulateBattle(
      { user_id: `a1_${angelId}`, level: 60, pet: { pet_type: angelId, level: 60, star: 10, is_evolved: true, is_hon_nguyen: true } },
      { user_id: `b1_${angelId}`, level: 60, pet: { pet_type: 'bach_ho', level: 60, star: 8, is_evolved: true } },
      { maxTurns: 12 },
    );
    assert.ok(sim1v1.winner && sim1v1.turns.length >= 1, `1v1 battle failed for ${angelId}`);

    const fast1v1 = await simulateBattleFast(
      { user_id: `af_${angelId}`, level: 60, pet: { pet_type: angelId, level: 60, star: 10, is_evolved: true, is_hon_nguyen: true } },
      { user_id: `bf_${angelId}`, level: 60, pet: { pet_type: 'bach_ho', level: 60, star: 8, is_evolved: true } },
      { maxTurns: 12 },
    );
    assert.equal(typeof fast1v1.attackerWon, 'boolean');
  }

  const teamA = await Promise.all([
    compileCombatant({ user_id: 'ta1', level: 70, pet: { pet_type: 'thanh_linh_angel', level: 70, star: 10, is_evolved: true, is_hon_nguyen: true } }),
    compileCombatant({ user_id: 'ta2', level: 70, pet: { pet_type: 'loi_phat_angel', level: 70, star: 10, is_evolved: true, is_hon_nguyen: true } }),
    compileCombatant({ user_id: 'ta3', level: 70, pet: { pet_type: 'tinh_khong_angel', level: 70, star: 10, is_evolved: true, is_hon_nguyen: true } }),
  ]);
  const teamB = await Promise.all([
    compileCombatant({ user_id: 'tb1', level: 70, pet: { pet_type: 'thanh_thu_angel', level: 70, star: 10, is_evolved: true } }),
    compileCombatant({ user_id: 'tb2', level: 70, pet: { pet_type: 'doa_lac_angel', level: 70, star: 10, is_evolved: true } }),
    compileCombatant({ user_id: 'tb3', level: 70, pet: { pet_type: 'bach_ho', level: 70, star: 8, is_evolved: true } }),
  ]);
  const res3v3 = await simulateTeamBattle(teamA, teamB, { maxTurns: 12 });
  assert.ok((res3v3.winnerSide === 'A' || res3v3.winnerSide === 'B') && res3v3.turnCount >= 1);
  assert.ok(Array.isArray(res3v3.turnSnapshots) && res3v3.turnSnapshots.length >= 1);
  const all3v3Text = [...(res3v3.untruncatedLogLines || [])].join('\n');
  assert.ok(all3v3Text.length > 0);
});

test('4. Angel Universal Off-Owner Signature Relics (1.14x stats, 2/3 Set +8% SPD & +6% All Stats, Stage 2/3 Lock, 68/204/207 Pool)', async () => {
  assert.equal(v27Sig.V27_SIGNATURE_RELICS.length, 39);
  assert.equal(v27Sig.V27_ANGEL_SIGNATURE_RELICS.length, 15);
  assert.equal(cat.V26_PUBLIC_SIGNATURE_OWNER_PET_IDS.size, 68);
  assert.equal(cat.V26_PUBLIC_SIGNATURE_RELICS.length, 204);
  assert.equal(cat.V26_FUYUMI_SIGNATURE_RELICS.length, 3);
  assert.equal(cat.V26_SIGNATURE_RELICS.length, 207);
  assert.equal(cat.SIGNATURE_ANGEL_OFF_OWNER_STAT_MULT, 1.14);

  const summary = getSignatureRelicCatalogSummary();
  assert.equal(summary.total, 207);
  assert.equal(summary.public_total, 204);
  assert.equal(summary.fuyumi_exclusive_total, 3);

  // Public wishlist validation accepts both new Angel and Ver 2.7 Kemo/Elf pets, excludes cuu_vi_hong_ho
  assert.equal(assertValidPublicWishlistPet('thanh_linh_angel').ok, true);
  assert.equal(assertValidPublicWishlistPet('ngoc_ho_tien_co').ok, true);
  assert.equal(assertValidPublicWishlistPet('tinh_hai_elf').ok, true);
  assert.equal(assertValidPublicWishlistPet('cuu_vi_hong_ho').ok, false);

  const angelWep = cat.EQUIPMENT_BY_ID.sig_weapon_loi_phat_angel;
  const angelGem = cat.EQUIPMENT_BY_ID.sig_gem_thanh_thu_angel;
  const angelSoul = cat.EQUIPMENT_BY_ID.sig_soul_tinh_khong_angel;
  assert.equal(angelWep.is_angel_universal_relic, true);

  // 1.14x off-owner stat check vs Stage 1 on owner (across R1 and R3)
  const s1OwnerR3 = cat.getSignatureRelicStageStats(angelWep, 1, false, 3);
  const s3OffOwnerR3 = cat.getSignatureRelicStageStats(angelWep, 3, true, 3);
  assert.equal(s3OffOwnerR3.angelUniversalOffOwner, true);
  assert.equal(s3OffOwnerR3.effectiveStage, 1);
  assert.equal(s3OffOwnerR3.bonus_atk, Math.round(angelWep.bonus_atk * 1.14 * 1.12));

  // Off-owner single Angel relic keeps 100% Stage 1 HAX, locks Stage 2/3 Ultimate & Genesis
  const compiledOff1 = await compileCombatant({
    user_id: 'off1',
    level: 60,
    pet: { pet_type: 'bach_ho', level: 60, star: 8, is_evolved: true },
    equipment: { weapon: { ...angelWep, signature_stage: 3, signature_refine: 1 } },
  });
  const haxOff1 = getCombatantV13HaxList(compiledOff1).find((h) => h.id === angelWep.item_id);
  assert.ok(haxOff1 && haxOff1._isOffOwner === true && haxOff1._sigEffectiveStage === 1);
  assert.equal(getActiveSignatureRelicUltimates(compiledOff1).length, 0, 'Stage 2/3 Ultimates must remain locked off-owner');
  assert.equal(getCombatantSignatureGenesisList(compiledOff1).length, 0, 'Stage 3 Genesis must remain locked off-owner');

  // Set Bonus: 1 Angel relic off-owner does NOT trigger Universal Set; 2 or 3 DO trigger +8% SPD & +6% All Stats (unlockFullRelicSkills stays false!)
  const set1 = evaluateSignatureSetBonus({
    pet: { pet_type: 'bach_ho', rarity_key: 'mythic', is_evolved: true },
    equipment: { weapon: { ...angelWep, signature_stage: 3 } },
  });
  assert.equal(set1.active, false);
  assert.equal(set1.angelUniversalSetActive, false);

  const set2 = evaluateSignatureSetBonus({
    pet: { pet_type: 'bach_ho', rarity_key: 'mythic', is_evolved: true },
    equipment: {
      weapon: { ...angelWep, signature_stage: 3 },
      gem: { ...angelGem, signature_stage: 3 },
    },
  });
  assert.equal(set2.active, true);
  assert.equal(set2.angelUniversalSetActive, true);
  assert.equal(set2.angelUniversalCount, 2);
  assert.equal(set2.statBonusPct, 6);
  assert.equal(set2.spdBonusPct, 8);
  assert.equal(set2.unlockFullRelicSkills, false);

  // Verify compiled stats reflect +8% SPD & +6% All Stats numerically when wearing 2+ off-owner Angel relics
  const cleanAngelGem = cat.EQUIPMENT_BY_ID.sig_gem_thanh_linh_angel;
  const compiledOneAngel = await compileCombatant({
    user_id: 'off_set_1',
    level: 60,
    pet: { pet_type: 'bach_ho', level: 60, star: 8, is_evolved: true },
    equipment: {
      weapon: { ...angelWep, signature_stage: 1, signature_refine: 1 },
    },
  });
  const compiledTwoAngel = await compileCombatant({
    user_id: 'off_set_2',
    level: 60,
    pet: { pet_type: 'bach_ho', level: 60, star: 8, is_evolved: true },
    equipment: {
      weapon: { ...angelWep, signature_stage: 1, signature_refine: 1 },
      gem: { ...cleanAngelGem, signature_stage: 1, signature_refine: 1 },
    },
  });
  const expectedGemOffStats = cat.getSignatureRelicStageStats(cleanAngelGem, 1, true, 1);
  assert.equal(compiledTwoAngel.atk, Math.round((compiledOneAngel.atk + expectedGemOffStats.bonus_atk) * 1.06));
  assert.equal(compiledTwoAngel.def, Math.round((compiledOneAngel.def + expectedGemOffStats.bonus_def) * 1.06));
  assert.equal(compiledTwoAngel.spd, Math.round((compiledOneAngel.spd + expectedGemOffStats.bonus_spd) * 1.14));

  const nonAngelWep = cat.EQUIPMENT_BY_ID.sig_weapon_ngoc_ho_tien_co;
  const nonAngelGem = cat.EQUIPMENT_BY_ID.sig_gem_ngoc_ho_tien_co;
  const compiledWithAngelSet = await compileCombatant({
    user_id: 'off_set_a',
    level: 60,
    pet: { pet_type: 'bach_ho', level: 60, star: 8, is_evolved: true },
    equipment: {
      weapon: { ...angelWep, signature_stage: 1, signature_refine: 1 },
      gem: { ...angelGem, signature_stage: 1, signature_refine: 1 },
      soul: { ...angelSoul, signature_stage: 1, signature_refine: 1 },
    },
  });
  assert.equal(compiledWithAngelSet.signatureSetBonus.angelUniversalSetActive, true);
  assert.equal(compiledWithAngelSet.signatureSetBonus.angelUniversalCount, 3);
  assert.equal(compiledWithAngelSet.signatureSetBonus.spdBonusPct, 8);
  assert.equal(getActiveSignatureRelicUltimates(compiledWithAngelSet).length, 0);
  assert.equal(getCombatantSignatureGenesisList(compiledWithAngelSet).length, 0);

  // Non-Angel off-owner keeps 1.0x base stats and no Universal Set
  const nonAngelSet = evaluateSignatureSetBonus({
    pet: { pet_type: 'bach_ho', rarity_key: 'mythic', is_evolved: true },
    equipment: { weapon: nonAngelWep, gem: nonAngelGem },
  });
  assert.equal(nonAngelSet.active, false);
  assert.equal(cat.getSignatureRelicStageStats(nonAngelWep, 3, true, 1).bonus_atk, nonAngelWep.bonus_atk);

  // Fuyumi Cuu Vi Hong Ho exclusive relics remain untouched & strictly sealed off-owner
  for (const fr of cat.V26_FUYUMI_SIGNATURE_RELICS) {
    assert.notEqual(fr.is_angel_universal_relic, true);
    const compiledOnOther = await compileCombatant({
      user_id: 'other_fuyumi',
      level: 80,
      pet: { pet_type: 'bach_ho', level: 80, star: 8 },
      equipment: { weapon: { ...fr, signature_stage: 3 } },
    });
    assert.equal(getCombatantV13HaxList(compiledOnOther).some((h) => h.id === fr.item_id), false);
  }
});

test('5. 10 New Weapon Evos, 10 New Gem Evos, 10 Domains (domain_unique_26..35) & Missing .webp Fallbacks', async () => {
  assert.equal(Object.keys(v27.V27_WEAPON_EVOLUTIONS).length, 10);
  assert.equal(Object.keys(v27.V27_GEM_EVOLUTIONS).length, 10);
  assert.equal(v27.V27_DOMAINS.length, 10);

  const wBase = await compileCombatant({
    user_id: 'w_b',
    level: 60,
    pet: { pet_type: 'bach_ho', level: 60, star: 8 },
    equipment: { weapon: { ...cat.EQUIPMENT_BY_ID.weapon_v27_u_1, is_evolved: false } },
  });
  const wEvo = await compileCombatant({
    user_id: 'w_e',
    level: 60,
    pet: { pet_type: 'bach_ho', level: 60, star: 8 },
    equipment: {
      weapon: { ...cat.EQUIPMENT_BY_ID.weapon_v27_u_1, is_evolved: true },
      gem: { ...cat.EQUIPMENT_BY_ID.gem_v27_u_1, is_evolved: true },
      soul: { ...cat.EQUIPMENT_BY_ID.soul_v27_u_1 },
    },
    domain: cat.DOMAIN_BY_ID.domain_unique_26,
  });
  assert.ok(wEvo.atk > wBase.atk);
  assert.ok(getCombatantV13HaxList(wEvo).some((h) => h.id === 'weapon_v27_u_1' && h._isEvolved === true));
  assert.ok(getCombatantV13HaxList(wEvo).some((h) => h.id === 'gem_v27_u_1' && h._isEvolved === true));

  const domSim = await simulateBattle(
    {
      user_id: 'd_a',
      level: 70,
      pet: { pet_type: 'thai_cuc_kim_tiem', level: 70, star: 10, is_evolved: true },
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.weapon_v27_u_2, is_evolved: true },
        gem: { ...cat.EQUIPMENT_BY_ID.gem_v27_u_2, is_evolved: true },
        soul: cat.EQUIPMENT_BY_ID.soul_v27_u_2,
      },
      domain: cat.DOMAIN_BY_ID.domain_unique_27,
    },
    {
      user_id: 'd_b',
      level: 70,
      pet: { pet_type: 'con_lon_huyen_qui', level: 70, star: 10, is_evolved: true },
      domain: cat.DOMAIN_BY_ID.domain_unique_35,
    },
    { maxTurns: 10 },
  );
  assert.ok(domSim.winner && domSim.turns.length >= 1);

  // Post-ingest real Ver 2.7 assets resolve directly AND missing .webp assets still fall back gracefully
  assert.equal(resolveEquipItemAsset({ item_id: 'weapon_v27_u_1', item_type: 'weapon' }), 'items/weapon_v27_u_1.webp');
  assert.equal(resolveEquipItemAsset({ item_id: 'gem_v27_u_1', item_type: 'gem' }), 'items/gem_v27_u_1.webp');
  assert.equal(resolveEquipItemAsset({ item_id: 'soul_v27_u_1', item_type: 'soul' }), 'items/soul_v27_u_1.webp');
  assert.equal(resolveEquipItemAsset(cat.EQUIPMENT_BY_ID.sig_gem_thanh_thu_angel), 'items/signatures/sig_gem_thanh_thu_angel_s1.webp');
  assert.equal(resolvePetSplashAsset('thanh_linh_angel', true, undefined, true), 'pets/thanh_linh_angel_hon_nguyen.webp');
  assert.equal(cat.resolveSafeAssetPath('assets/domains/domain_unique_26.webp'), 'assets/domains/domain_unique_26.webp');
  assert.equal(cat.resolveSafeAssetPath('assets/badges/wish_tree_idle.webp'), 'assets/badges/wish_tree_idle.webp');
  assert.equal(cat.resolveSafeAssetPath('assets/backgrounds/bg_linh_thu_uoc_nguyen.png'), 'assets/backgrounds/bg_linh_thu_uoc_nguyen.png');

  assert.equal(resolveEquipItemAsset({ item_id: 'weapon_nonexistent_v27', item_type: 'weapon' }), 'items/weapon_mythic_1.webp');
  assert.equal(resolveEquipItemAsset({ item_id: 'gem_nonexistent_v27', item_type: 'gem' }), 'items/gem_mythic_1.webp');
  assert.equal(resolveEquipItemAsset({ item_id: 'soul_nonexistent_v27', item_type: 'soul' }), 'items/soul_mythic_1.webp');
  assert.equal(resolvePetSplashAsset('nonexistent_pet_v27', true, undefined, true), 'pets/hoa_thach_nham_nham.png');
  assert.equal(cat.resolveSafeAssetPath('assets/domains/nonexistent_domain_v27.webp'), 'assets/domains/domain_mythic_1.webp');
  assert.equal(cat.resolveSafeAssetPath('assets/badges/nonexistent_badge_v27.webp'), 'assets/badges/su_sparkle.webp');
  assert.equal(cat.resolveSafeAssetPath('assets/backgrounds/nonexistent_bg_v27.png'), 'assets/default_background.webp');
  const safePath = cat.resolveSafeAssetPath('assets/domains/domain_unique_26.webp');
  assert.ok(safePath && fs.existsSync(path.resolve(process.cwd(), safePath)));
});
