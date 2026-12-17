import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as cat from '../../src/data/catalog.js';
import {
  V26_SIGNATURE_RELICS,
  getSignatureRelicHaxForStage,
  getSignatureRelicUltimateForStage,
} from '../../src/data/v26SignatureRelicsCatalog.js';
import { buildEquipmentEntry } from '../../scripts/build_sumi_wiki.mjs';
import {
  V13_EQUIP_HAX,
  ALL_EVOLVED_EQUIP_HAX,
  V13_PET_HAX,
  getV13EntryPierceCap,
  PHASE3_DOT_IMMUNE_CONVERT_IDS,
} from '../../src/services/battleEngine/v13HaxRegistry.js';
import { resolveSideModifiers } from '../../src/services/battleEngine/domainEngine.js';
import {
  computeEffectiveDefPiercePct,
  computeEffectiveShieldPiercePct,
  getConvertedBonusAtk,
  shouldTriggerExtraStrike,
  triggerAttackPhase,
  triggerDamageReceived,
  evaluateTargetDodgePhase,
} from '../../src/services/battleEngine/haxEngine.js';
import { createInitialCombatState, compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import { simulateBattle } from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle } from '../../src/services/battleEngine/teamBattleService.js';
import {
  __resetPhapTuongTestStore,
  __getPhapTuongTestState,
  getPhapTuongHub,
  awakenPhapTuong,
  upgradePhapTuong,
  promotePhapTuongTier,
  ascendThaiSoPhapTuong,
} from '../../src/services/phapTuongService.js';
import {
  __setSupabaseMockForExplorer,
  __setRoleBuffLoaderForExplorer,
  getExplorerHub,
  getExplorerLoadoutEditor,
} from '../../src/services/explorerService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const UNICODE_PICTO_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/u;

test('1. /phaptuong Hub displays active pet, 3 branches (b1/b2/b3) when unawakened, and owned Pháp Tướng/Thái Sơ details when awakened', async () => {
  __resetPhapTuongTestStore({
    u_unawakened: {
      linh_thach: 25000,
      red_gold_crystals: 40,
      inventory: { linh_nguyen_doc_nhat: 3 },
      pets: [
        {
          pet_id: 4896,
          pet_type: 'tu_tieu_thien_loi_long',
          pet_name: '« Tử Tiêu Thiên Lôi Long »',
          element: 'Lôi',
          rarity_key: 'unique_supreme',
          is_unique: true,
          is_active: true,
          power_score: 44614,
        },
        {
          pet_id: 4901,
          pet_type: 'hoa_thach_nham_nham',
          pet_name: 'Hóa Thạch Nham Nham Thú',
          element: 'Thổ',
          rarity_key: 'common',
          is_active: false,
          power_score: 3000,
        },
      ],
    },
    u_fuyumi_max: {
      linh_thach: 500000,
      red_gold_crystals: 500,
      inventory: { linh_nguyen_hon_nguyen: 2 },
      pets: [
        {
          pet_id: 1,
          pet_type: 'cuu_vi_hong_ho',
          pet_name: '« Hồng - Nguyên Sơ Thánh Nữ »',
          element: 'Hỗn Độn',
          rarity_key: 'hon_nguyen',
          is_unique: true,
          is_evolved: true,
          is_hon_nguyen: true,
          is_active: true,
          power_score: 999999,
        },
      ],
      phapTuong: {
        1: {
          pet_id: 1,
          pet_type: 'cuu_vi_hong_ho',
          element: 'Hỗn Độn',
          tier_key: 'hon_nguyen',
          branch_key: 'b3',
          branch_locked: true,
          power_pct: 400,
          upgrade_level: 10,
          is_thai_so: true,
          thai_so_level: 10,
        },
      },
    },
  });

  try {
    const hubUn = await getPhapTuongHub('u_unawakened');
    assert.equal(hubUn.success, true);
    assert.equal(UNICODE_PICTO_RE.test(hubUn.message), false, 'Hub must have 0 Unicode pictograph emojis');
    assert.ok(hubUn.message.length <= 3900, `Hub message too long: ${hubUn.message.length}`);
    assert.equal(hubUn.message.includes('\u00A0\u00A0\u00A0\u00A0↳'), false, 'No 2-level ↳ nesting');
    assert.ok(hubUn.message.includes('#4896'), 'Hub must show numeric pet_id #4896');
    assert.ok(hubUn.message.includes('tu_tieu_thien_loi_long'), 'Hub must show pet_type');
    // Must show all 3 Lôi branches (b1/b2/b3) so player can preview before awakening!
    assert.ok(hubUn.message.includes('Cửu Tiêu Tật Điện'), 'Hub must display Lôi b1 branch');
    assert.ok(hubUn.message.includes('Lôi Ảnh Huyễn Bộ'), 'Hub must display Lôi b2 branch');
    assert.ok(hubUn.message.includes('Thiên Kiếp Phán Quyết'), 'Hub must display Lôi b3 branch');
    assert.ok(hubUn.message.includes('`b1`') && hubUn.message.includes('`b2`') && hubUn.message.includes('`b3`'));
    assert.equal(hubUn.message.includes('PHÁP TƯỚNG THỨC TỈNH & THÁI SƠ PHÁP TƯỚNG'), false, 'No duplicate header under BotGhost embed title');
    assert.equal(hubUn.message.includes('Hướng Dẫn Thao Tác Nhanh'), false, 'No verbose 3-step tutorial wall');

    const hubMax = await getPhapTuongHub('u_fuyumi_max');
    assert.equal(hubMax.success, true);
    assert.equal(UNICODE_PICTO_RE.test(hubMax.message), false);
    assert.ok(hubMax.message.length <= 3900);
    assert.equal(hubMax.message.includes('PHÁP TƯỚNG THỨC TỈNH & THÁI SƠ PHÁP TƯỚNG'), false, 'No duplicate header under BotGhost embed title');
    assert.equal(hubMax.message.includes('Hướng Dẫn Thao Tác Nhanh'), false, 'No verbose 3-step tutorial wall');
    assert.equal(hubMax.message.includes('Khuếch đại +'), false, 'No duplicated Khuếch đại phrasing');
    assert.ok(hubMax.message.split('\n').length <= 10, `Maxed Hub should be airy (<= 10 lines), got ${hubMax.message.split('\n').length}`);
    assert.ok(hubMax.message.includes('Thái Sơ Pháp Tướng'), 'Hub must show owned Thái Sơ Pháp Tướng');
    assert.ok(hubMax.message.includes('400%'), 'Hub must show 400% power');
    assert.ok(hubMax.message.includes('Lv.10/10'), 'Hub must show Lv.10/10');
    assert.ok(hubMax.message.includes('Hồng Mông Phá Đạo'), 'Thái Sơ hub must list branch 1');
    assert.ok(hubMax.message.includes('Thái Sơ Vạn Tượng'), 'Thái Sơ hub must list branch 2');
    assert.ok(hubMax.message.includes('Hỗn Độn Vĩnh Hằng'), 'Thái Sơ hub must list branch 3');
  } finally {
    __resetPhapTuongTestStore(null);
  }
});

test('2. /phaptuong resolves pets by pet_id, #pet_id, pet_type, Vietnamese/folded pet_name, blank/active, flexible branchKey, and fodder pet_type/pet_name', async () => {
  __resetPhapTuongTestStore({
    u_flex: {
      linh_thach: 5_000_000,
      red_gold_crystals: 500,
      inventory: { linh_nguyen_pham: 80 },
      pets: [
        {
          pet_id: 4896,
          pet_type: 'bach_ho',
          pet_name: '« Bạch Hổ Kiếm Linh »',
          element: 'Kim',
          rarity_key: 'common',
          is_active: true,
          quantity: 1,
          power_score: 5000,
        },
        {
          pet_id: 4910,
          pet_type: 'hoa_thach_nham_nham',
          pet_name: 'Hóa Thạch Nham Nham Thú',
          element: 'Thổ',
          rarity_key: 'common',
          is_active: false,
          quantity: 2,
          power_score: 2000,
        },
        {
          pet_id: 4911,
          pet_type: 'bang_tuyet_ho',
          pet_name: 'Băng Tuyết Hồ',
          element: 'Thủy',
          rarity_key: 'common',
          is_active: false,
          quantity: 1,
          power_score: 2000,
        },
      ],
    },
  });

  try {
    // Reject invalid branchKey cleanly while listing valid branches for that element
    const badBr = await awakenPhapTuong('u_flex', { petId: 'bach_ho', branchKey: 'b4' });
    assert.equal(badBr.success, false);
    assert.equal(badBr.error, 'INVALID_BRANCH_KEY');
    assert.ok(badBr.message.includes('Kiếm Khí Xuyên Giáp'), 'Invalid branch error should show element branches');

    // Awaken using pet_type ('bach_ho') and Vietnamese branch name ('Bạo Kiếm Đỉnh Phong' -> 'b2')
    const aw = await awakenPhapTuong('u_flex', { petId: 'bach_ho', branchKey: 'Bạo Kiếm Đỉnh Phong' });
    assert.equal(aw.success, true, `Expected awaken by pet_type + branch name to succeed, got: ${aw.message}`);
    assert.equal(aw.phap_tuong.pet_id, 4896);
    assert.equal(aw.phap_tuong.branch_key, 'b2');

    // Upgrade using #4896, folded pet name ('bach ho kiem linh'), blank/active, and pet_type
    const up1 = await upgradePhapTuong('u_flex', { petId: '#4896' });
    assert.equal(up1.success, true);
    const up2 = await upgradePhapTuong('u_flex', { petId: 'bach ho kiem linh' });
    assert.equal(up2.success, true);
    const up3 = await upgradePhapTuong('u_flex', { petId: '' });
    assert.equal(up3.success, true);
    for (let i = 4; i <= 10; i += 1) {
      const u = await upgradePhapTuong('u_flex', { petId: 'active' });
      assert.equal(u.success, true);
    }

    // Ascend Thái Sơ using target pet_name and fodder pet_type + folded pet_name!
    const asc = await ascendThaiSoPhapTuong('u_flex', {
      petId: '« Bạch Hổ Kiếm Linh »',
      fodderPetIds: ['hoa_thach_nham_nham', 'bang tuyet ho'],
    });
    assert.equal(asc.success, true, `Expected Thái Sơ ascension by pet_type/name to succeed, got: ${asc.message}`);
    assert.equal(asc.phap_tuong.is_thai_so, true);
    assert.equal(asc.phap_tuong.power_pct, 300);
  } finally {
    __resetPhapTuongTestStore(null);
  }
});

test('3. /explorer Hub and Loadout Editor display Chân Thần evolved weapon names, *_evo icons, and Cứu Cực [Dạng X • RY]', async () => {
  const uid = '618368652269453323';
  const makeMockExplorerSb = () => {
    const tables = {
      users: { user_id: uid, username: 'Ayamesan', level: 80, linh_thach: 50000, active_loadout_slot: 2 },
      user_pets: [
        {
          pet_id: 700,
          user_id: uid,
          pet_type: 'tu_tieu_thien_loi_long',
          pet_name: '« Tử Tiêu Thiên Lôi Long »',
          element: 'Lôi',
          pet_rarity: 'Tối Thượng',
          level: 40,
          star: 8,
          atk: 1200,
          def: 900,
          spd: 1100,
          power_score: 12000,
          is_active: true,
          is_evolved: true,
          is_hon_nguyen: false,
          status: 'ready',
        },
      ],
      user_pet_items: [
        {
          id: 11,
          user_id: uid,
          item_id: 'weapon_unique_1',
          slot: 'weapon',
          equipped_to_pet: 'tu_tieu_thien_loi_long',
          enchant_grade: 'S',
          is_evolved: true,
          quantity: 1,
        },
        {
          id: 12,
          user_id: uid,
          item_id: 'sig_gem_hong_mong_cuu_vy_tien',
          slot: 'gem',
          equipped_to_pet: 'tu_tieu_thien_loi_long',
          enchant_grade: 'S',
          is_evolved: false,
          is_signature: true,
          signature_stage: 2,
          signature_refine: 3,
          quantity: 1,
        },
      ],
      user_domains: [],
      user_inventory: [],
      user_loadouts: [],
      explorer_expeditions: [],
      explorer_map_drops: [],
      user_roles: [],
    };
    const makeChain = (tbl) => {
      let singleMode = null;
      const exec = () => {
        const val = tables[tbl];
        if (singleMode === 'maybeSingle' || singleMode === 'single') {
          return { data: Array.isArray(val) ? (val[0] ?? null) : (val ?? null), error: null };
        }
        return { data: Array.isArray(val) ? val : (val ? [val] : []), error: null };
      };
      const ch = {
        select() { return ch; },
        eq() { return ch; },
        in() { return ch; },
        or() { return ch; },
        order() { return ch; },
        limit() { return ch; },
        update() { return ch; },
        insert() { return ch; },
        upsert() { return ch; },
        delete() { return ch; },
        single() { singleMode = 'single'; return Promise.resolve(exec()); },
        maybeSingle() { singleMode = 'maybeSingle'; return Promise.resolve(exec()); },
        then(res, rej) { return Promise.resolve(exec()).then(res, rej); },
      };
      return ch;
    };
    return { from: (tbl) => makeChain(tbl) };
  };

  __setSupabaseMockForExplorer(makeMockExplorerSb());
  __setRoleBuffLoaderForExplorer(async () => ({ powerPct: 0, expPct: 0, ltPct: 0 }));
  try {
    const hub = await getExplorerHub(uid);
    assert.equal(hub.success, true, `getExplorerHub failed: ${hub.message}`);
    assert.ok(
      hub.message.includes('« Chân Thần • Khai Thiên Phá Vạn Pháp Kiếm »'),
      `Explorer hub must display Chân Thần evolved weapon name, got:\n${hub.message}`,
    );
    assert.ok(
      hub.message.includes('weapon_unique_1_evo'),
      'Explorer hub must render evolved weapon emoji (*_evo)',
    );
    assert.ok(
      hub.message.includes('R3'),
      'Explorer hub must display Signature Relic refinement badge',
    );

    const editor = await getExplorerLoadoutEditor(uid, 'weapon');
    assert.equal(editor.success, true);
    const serializedEd = JSON.stringify(editor);
    assert.ok(
      serializedEd.includes('« Chân Thần • Khai Thiên Phá Vạn Pháp Kiếm »'),
      'Explorer loadout editor must display Chân Thần evolved weapon name',
    );
  } finally {
    __setSupabaseMockForExplorer(undefined);
    __setRoleBuffLoaderForExplorer(undefined);
  }
});

test('4. 100% Catalog vs Battle Engine Pierce Cap & DoT Description Parity (Equipment, Evolutions, Signatures, Pets, Exclusive Domain)', () => {
  // 4a. Non-signature base equipment within tier caps
  for (const eq of cat.EQUIPMENT_CATALOG) {
    if (String(eq.item_id).startsWith('sig_')) continue;
    const h = V13_EQUIP_HAX[eq.item_id];
    if (!h) continue;
    const isUnique = Boolean(eq.is_unique || eq.rarity_key === 'unique_supreme' || eq.item_id.includes('_unique_') || eq.item_id.includes('_v25_u_'));
    const entry = { id: eq.item_id, _slot: eq.slot || eq.item_type || 'weapon', _isEvolved: false, _isUnique: isUnique, ...h };
    const defCap = getV13EntryPierceCap(entry, null, 'def');
    const shCap = getV13EntryPierceCap(entry, null, 'shield');
    assert.ok((h.defPiercePct || 0) <= defCap + 1e-9, `${eq.item_id} defPiercePct ${h.defPiercePct} > ${defCap}`);
    assert.ok((h.shieldPiercePct || 0) <= shCap + 1e-9, `${eq.item_id} shieldPiercePct ${h.shieldPiercePct} > ${shCap}`);
    assert.ok((h.critDefPiercePct || 0) <= defCap + 1e-9, `${eq.item_id} critDefPiercePct ${h.critDefPiercePct} > ${defCap}`);
    assert.ok((h.critShieldPiercePct || 0) <= shCap + 1e-9, `${eq.item_id} critShieldPiercePct ${h.critShieldPiercePct} > ${shCap}`);
  }

  // 4b. Evolved equipment within evolved tier caps (0.58 DEF / 0.52 Shield)
  for (const [id, evo] of Object.entries(cat.ALL_EQUIP_EVOLUTIONS)) {
    const h = ALL_EVOLVED_EQUIP_HAX[id];
    if (!h) continue;
    const entry = { id, _slot: evo.item_type || 'weapon', _isEvolved: true, _isUnique: true, ...h };
    const defCap = getV13EntryPierceCap(entry, null, 'def');
    const shCap = getV13EntryPierceCap(entry, null, 'shield');
    assert.ok((h.defPiercePct || 0) <= defCap + 1e-9, `Evolved ${id} defPiercePct ${h.defPiercePct} > ${defCap}`);
    assert.ok((h.shieldPiercePct || 0) <= shCap + 1e-9, `Evolved ${id} shieldPiercePct ${h.shieldPiercePct} > ${shCap}`);
  }

  // 4c. Signature relics stages 1..3 on-owner within caps (0.58 DEF / 0.52 Shield, 0.75 Fuyumi Tru Tiên)
  for (const rel of V26_SIGNATURE_RELICS) {
    const id = rel.item_id;
    const isTruTien = id === 'sig_weapon_cuu_vi_hong_ho';
    for (const stage of [1, 2, 3]) {
      const h = getSignatureRelicHaxForStage(id, stage, false);
      if (!h) continue;
      assert.ok((h.defPiercePct || 0) <= 0.58 + 1e-9, `${id} s${stage} defPiercePct ${h.defPiercePct} > 0.58`);
      const shCap = isTruTien ? 0.75 : 0.52;
      assert.ok((h.shieldPiercePct || 0) <= shCap + 1e-9, `${id} s${stage} shieldPiercePct ${h.shieldPiercePct} > ${shCap}`);
      assert.ok((h.critShieldPiercePct || 0) <= shCap + 1e-9, `${id} s${stage} critShieldPiercePct ${h.critShieldPiercePct} > ${shCap}`);
    }
  }

  // 4d. Pets within max achievable tier caps (non-unique 0.45/0.40, unique non-evo 0.52/0.46, unique evolvable 0.58/0.52)
  for (const pet of cat.PET_CATALOG) {
    const h = V13_PET_HAX[pet.pet_type];
    if (!h) continue;
    const hasEvo = Boolean(cat.ALL_PET_EVOLUTIONS[pet.pet_type]);
    const defCap = hasEvo ? 0.58 : (pet.is_unique ? 0.52 : 0.45);
    const shCap = pet.pet_type === 'cuu_vi_hong_ho' ? 0.75 : (hasEvo ? 0.52 : (pet.is_unique ? 0.46 : 0.40));
    assert.ok((h.defPiercePct || 0) <= defCap + 1e-9, `Pet ${pet.pet_type} defPiercePct ${h.defPiercePct} > ${defCap}`);
    assert.ok((h.shieldPiercePct || 0) <= shCap + 1e-9, `Pet ${pet.pet_type} shieldPiercePct ${h.shieldPiercePct} > ${shCap}`);
    assert.ok((h.critShieldPiercePct || 0) <= shCap + 1e-9, `Pet ${pet.pet_type} critShieldPiercePct ${h.critShieldPiercePct} > ${shCap}`);
  }

  // 4e. Zero stale "miễn nhiễm Độc/Đốt" descriptions on converted PHASE3_DOT_IMMUNE_CONVERT_IDS
  for (const id of PHASE3_DOT_IMMUNE_CONVERT_IDS) {
    const desc = cat.EQUIPMENT_BY_ID[id]?.hax_description || cat.PET_BY_TYPE[id]?.hax_description || '';
    assert.equal(/miễn nhiễm.*(độc|đốt)|miễn độc/i.test(desc), false, `Stale DoT immunity text on ${id}: ${desc}`);
  }

  // 4f. Fuyumi's exclusive domain keeps 0.60 shieldPiercePct when is_exclusive_fuyumi: true
  const fuyumiDom = cat.DOMAIN_BY_ID.domain_fuyumi_cuu_vi_hong_mong;
  const fMod = resolveSideModifiers({ hasDomain: true, activated: true, energy: 999, maxEnergy: 999, domain: fuyumiDom, sense: null, realm: null, eqBonuses: {} }, null);
  assert.equal(fMod.isExclusiveFuyumi, true);
  assert.ok(Math.abs((fMod.buffs.shieldPiercePct || 0) - 0.60) < 1e-9, `Fuyumi exclusive domain shieldPiercePct should be 0.60, got ${fMod.buffs.shieldPiercePct}`);
  const fActor = { domainRuntime: { own: fMod, incomingDebuffs: {} } };
  assert.ok(Math.abs(computeEffectiveDefPiercePct(fActor, { includeActorPassives: false }).defPiercePct - 0.60) < 1e-9);
  assert.ok(Math.abs(computeEffectiveShieldPiercePct(fActor, null, { includeActorPassives: false }).shieldPiercePct - 0.60) < 1e-9);
});

test('5. Web Wiki Ver 2.5 completeness (RARITY_ORDER cuu_cuc, Cứu Cực filter, 3-stage images, phap_tuong.json, Ver 2.5 counts)', () => {
  const appJs = fs.readFileSync(path.join(ROOT, 'scripts/wiki_templates/app.js'), 'utf8');
  assert.match(appJs, /cuu_cuc:\s*8/, 'app.js RARITY_ORDER must place cuu_cuc: 8 at top');
  assert.ok(appJs.includes('stage_images'), 'app.js renderEquipModal must support 3-stage Signature images');
  assert.ok(appJs.includes('ultimate_s2') && appJs.includes('genesis_s3'), 'app.js must render Signature Ultimate & Genesis');

  const wikiIdxPath = path.join(ROOT, 'sumi-wiki/index.html');
  const eqJsonPath = path.join(ROOT, 'sumi-wiki/data/equipment.json');
  const ptJsonPath = path.join(ROOT, 'sumi-wiki/data/phap_tuong.json');
  assert.equal(fs.existsSync(wikiIdxPath), true);
  assert.equal(fs.existsSync(eqJsonPath), true);
  assert.equal(fs.existsSync(ptJsonPath), true, 'Missing sumi-wiki/data/phap_tuong.json');

  const idxHtml = fs.readFileSync(wikiIdxPath, 'utf8');
  assert.ok(idxHtml.includes('value="cuu_cuc"'), 'Wiki #eq-rar must have cuu_cuc option');
  assert.ok(idxHtml.includes('data-tab="phaptuong"'), 'Wiki must have Pháp Tướng tab');
  assert.ok(idxHtml.includes('>294<') && idxHtml.includes('>601<'), 'Wiki must display Ver 3.0 counts (294 Pets, 601 Equipment)');

  const eqJson = JSON.parse(fs.readFileSync(eqJsonPath, 'utf8'));
  const sigs = eqJson.filter((e) => e.is_signature);
  assert.equal(sigs.length, 207);
  for (const s of sigs) {
    assert.ok(s.stage_images?.[1] && s.stage_images?.[2] && s.stage_images?.[3], `Missing 3 stage_images on ${s.item_id}`);
  }

  const ptJson = JSON.parse(fs.readFileSync(ptJsonPath, 'utf8'));
  assert.equal(ptJson.branches.length, 30);
  assert.equal(ptJson.thai_so_icons.length, 10);
  assert.equal(ptJson.linh_nguyen.length, 7);
});

test('6. All 41 Hồn Nguyên Ultimates display upgraded +10% effect numbers & -28% faster Vietnamese triggers (0 raw English trigger_label)', () => {
  const petsJsonPath = path.join(ROOT, 'sumi-wiki/data/pets.json');
  const petsJson = JSON.parse(fs.readFileSync(petsJsonPath, 'utf8'));
  const evoPets = petsJson.filter((p) => p.evo?.ultimate);
  const hnPets = petsJson.filter((p) => p.hn?.ultimate);
  assert.equal(evoPets.length, 154);
  assert.equal(hnPets.length, 74);

  for (const p of evoPets) {
    const lbl = String(p.evo.ultimate.trigger_label || '');
    assert.ok(lbl.length > 0, `${p.pet_type} evo trigger_label missing`);
    assert.equal(/^[a-z]+[A-Z][a-zA-Z]+$/.test(lbl), false, `${p.pet_type} evo raw camelCase trigger_label: ${lbl}`);
  }

  for (const p of hnPets) {
    const evoUlt = p.evo.ultimate;
    const hnUlt = p.hn.ultimate;
    const lbl = String(hnUlt.trigger_label || '');
    assert.ok(lbl.length > 0, `${p.pet_type} hn trigger_label missing`);
    assert.equal(/^[a-z]+[A-Z][a-zA-Z]+$/.test(lbl), false, `${p.pet_type} hn raw camelCase trigger_label: ${lbl}`);
    assert.notEqual(lbl, evoUlt.trigger_label, `${p.pet_type} hn trigger_label must reflect -28% faster trigger vs evo`);

    const naiveCdOnly = `[Hồn Nguyên] ${String(evoUlt.desc || '').replace(/\bCD\s*\d+\b/gi, `CD ${hnUlt.cooldownTurns}`)}`;
    assert.notEqual(
      hnUlt.desc,
      naiveCdOnly,
      `${p.pet_type} Hồn Nguyên Ultimate desc must update upgraded +10% effect numbers, got identical:\n${hnUlt.desc}`,
    );
  }

  // Exact verification on Fuyumi's reported screenshot pet: thai_thuc_doa_quang_elf
  const elf = petsJson.find((p) => p.pet_type === 'thai_thuc_doa_quang_elf');
  assert.ok(elf?.hn?.ultimate?.desc.includes('+33% DEF'), `Expected +33% DEF in HN desc: ${elf?.hn?.ultimate?.desc}`);
  assert.ok(elf?.hn?.ultimate?.desc.includes('198% DEF'), `Expected 198% DEF in HN desc: ${elf?.hn?.ultimate?.desc}`);
  assert.ok(elf?.hn?.ultimate?.desc.includes('7.15% MaxHP'), `Expected 7.15% MaxHP in HN desc: ${elf?.hn?.ultimate?.desc}`);
  assert.equal(elf?.evo?.ultimate?.trigger_label, 'Tạo Khiên 3 lần hoặc chịu 125% MaxHP ST');
  assert.equal(elf?.hn?.ultimate?.trigger_label, 'Tạo Khiên 2 lần hoặc chịu 90% MaxHP ST');
});

test('7. All 123 Signature Relic Ultimates (Dạng 2 & Dạng 3) expose full Vietnamese desc & description + accurate Set Bonus text', () => {
  assert.equal(V26_SIGNATURE_RELICS.length, 207);
  for (const r of V26_SIGNATURE_RELICS) {
    const s2 = getSignatureRelicUltimateForStage(r.item_id, 2, false);
    const s3 = getSignatureRelicUltimateForStage(r.item_id, 3, false);
    assert.ok(s2 && s3, `Missing S2/S3 ultimate on ${r.item_id}`);
    assert.ok(typeof s2.desc === 'string' && s2.desc.length > 10, `${r.item_id} S2 missing desc`);
    assert.ok(typeof s3.desc === 'string' && s3.desc.length > 10, `${r.item_id} S3 missing desc`);
    assert.equal(s2.desc, s2.description, `${r.item_id} S2 desc must mirror description`);
    assert.equal(s3.desc, s3.description, `${r.item_id} S3 desc must mirror description`);
    assert.equal(s2.desc.includes('Khai mở khi nâng Trấn Bảo'), false, `${r.item_id} S2 placeholder leak`);
    assert.equal(s3.desc.includes('Khai mở khi nâng Trấn Bảo'), false, `${r.item_id} S3 placeholder leak`);
    assert.equal(UNICODE_PICTO_RE.test(s2.desc), false, `${r.item_id} S2 desc has Unicode emoji`);
    assert.equal(UNICODE_PICTO_RE.test(s3.desc), false, `${r.item_id} S3 desc has Unicode emoji`);
    assert.ok(s2.desc.includes('Hồi chiêu 3 hiệp'), `${r.item_id} S2 CD mismatch: ${s2.desc}`);
    assert.ok(s3.desc.includes('Hồi chiêu 2 hiệp'), `${r.item_id} S3 CD mismatch: ${s3.desc}`);
    assert.notEqual(s3.desc, s2.desc, `${r.item_id} S3 desc must differ from S2`);
  }

  // Fuyumi's reported item: sig_gem_van_hoa_linh_loc_co
  const locS2 = getSignatureRelicUltimateForStage('sig_gem_van_hoa_linh_loc_co', 2, false);
  const locS3 = getSignatureRelicUltimateForStage('sig_gem_van_hoa_linh_loc_co', 3, false);
  assert.ok(locS2.desc.includes('Tạo khiên 38% HP') && locS2.desc.includes('Hồi 36% HP') && locS2.desc.includes('Thanh tẩy toàn bộ debuff'), locS2.desc);
  assert.ok(locS3.desc.includes('Tạo khiên 47.5% HP') && locS3.desc.includes('Hồi 45% HP') && locS3.desc.includes('Thanh tẩy toàn bộ debuff'), locS3.desc);

  // Extra effect keys previously omitted: dodgeBuffPct + guaranteeDodgeNextHit & lifestealUltPct + sustainedAura
  const mieuS3 = getSignatureRelicUltimateForStage('sig_gem_hoang_sa_linh_mieu_co', 3, false);
  assert.ok(mieuS3.desc.includes('Né tránh') && mieuS3.desc.includes('Né 100% đòn kế tiếp'), mieuS3.desc);
  const elfW3 = getSignatureRelicUltimateForStage('sig_weapon_vinh_da_huyet_tinh_elf', 3, false);
  assert.ok(elfW3.desc.includes('Hút máu') && elfW3.desc.includes('hút 7.5% MaxHP/h'), elfW3.desc);

  // buildEquipmentEntry parity for Web Wiki JSON
  const locItem = V26_SIGNATURE_RELICS.find((x) => x.item_id === 'sig_gem_van_hoa_linh_loc_co');
  const wikiEntry = buildEquipmentEntry(locItem, (p) => `https://cdn.thodong.com/${p}`, []);
  assert.equal(wikiEntry.ultimate_s2.desc, locS2.desc);
  assert.equal(wikiEntry.ultimate_s3.desc, locS3.desc);
  assert.ok(wikiEntry.set_bonus_text.includes('+45%'), wikiEntry.set_bonus_text);
});

test('8. All 118 Divine Senses & Realms are 100% unique, Elves separated cleanly on Wiki, Hồn Nguyên apex sort & large 3-relic showcase present', () => {
  const senses = cat.DIVINE_SENSE_CATALOG || [];
  const realms = cat.DIVINE_REALM_CATALOG || [];
  assert.equal(senses.length, 79);
  assert.equal(realms.length, 79);

  const senseSigs = new Set();
  const senseDescs = new Set();
  for (const s of senses) {
    const sig = JSON.stringify({
      b: s.bonus_energy,
      bb: s.buff_boost_pct,
      cr: s.clash_resist_chance,
      ed: s.extra_enemy_drain,
      eb: Object.entries(s.extra_buffs || {}).sort(([a], [b]) => a.localeCompare(b)),
    });
    assert.equal(senseSigs.has(sig), false, `Duplicate Sense passive signature on ${s.sense_id}`);
    senseSigs.add(sig);
    const dk = String(s.desc || s.description || '').trim();
    assert.equal(senseDescs.has(dk), false, `Duplicate Sense desc on ${s.sense_id}: ${dk}`);
    senseDescs.add(dk);
  }

  const realmSigs = new Set();
  const realmDescs = new Set();
  for (const r of realms) {
    const sig = JSON.stringify({
      db: r.debuff_boost_pct,
      ed: Object.entries(r.extra_debuffs || {}).sort(([a], [b]) => a.localeCompare(b)),
    });
    assert.equal(realmSigs.has(sig), false, `Duplicate Realm passive signature on ${r.realm_id}`);
    realmSigs.add(sig);
    const dk = String(r.desc || r.description || '').trim();
    assert.equal(realmDescs.has(dk), false, `Duplicate Realm desc on ${r.realm_id}: ${dk}`);
    realmDescs.add(dk);
  }

  // Verify Web Wiki pets.json cleanly separates Vampires (5), Angels (10), Elves (13), and Kemonomimi (46 = 45 public + 1 Fuyumi exclusive)
  const petsJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'sumi-wiki/data/pets.json'), 'utf8'));
  const wikiVamps = petsJson.filter((p) => p.is_vampire);
  const wikiAngels = petsJson.filter((p) => p.is_angel);
  const wikiElves = petsJson.filter((p) => p.is_elf);
  const wikiKemos = petsJson.filter((p) => p.is_kemonomimi);
  assert.equal(wikiVamps.length, 5, `Expected 5 Vampires in pets.json, got ${wikiVamps.length}`);
  assert.equal(wikiAngels.length, 10, `Expected 10 Angels in pets.json, got ${wikiAngels.length}`);
  assert.equal(wikiElves.length, 13, `Expected 13 Elves in pets.json, got ${wikiElves.length}`);
  assert.equal(wikiKemos.length, 46, `Expected 46 Kemonomimi in pets.json, got ${wikiKemos.length}`);
  for (const vamp of wikiVamps) {
    assert.equal(vamp.is_kemonomimi, false);
    assert.equal(vamp.is_elf, false);
    assert.equal(vamp.is_angel, false);
    assert.equal(vamp.species_tag, 'vampire');
    assert.equal(vamp.species_label, 'Huyết Tộc (Vampire)');
    assert.equal(vamp.signature_domains?.length, 3, `${vamp.pet_type} must expose 3/3 Huyết Vực Cứu Cực on Wiki`);
  }
  for (const elf of wikiElves) {
    assert.equal(elf.is_kemonomimi, false, `${elf.pet_type} must NOT be tagged is_kemonomimi`);
    assert.equal(elf.species_tag, 'elf', `${elf.pet_type} must have species_tag === 'elf'`);
    assert.equal(elf.species_label, 'Tinh Linh (Elf)');
  }

  // Verify HTML/JS wiring for Elf filter, Hồn Nguyên apex sort & large 3-relic showcase
  const indexHtml = fs.readFileSync(path.join(ROOT, 'sumi-wiki/index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'sumi-wiki/app.js'), 'utf8');
  assert.ok(indexHtml.includes('<option value="elf">'), 'Missing Elf option in #pet-evo');
  assert.ok(indexHtml.includes('<option value="hon_nguyen">'), 'Missing Hồn Nguyên option in #pet-rar');
  assert.ok(appJs.includes('getPetApexTierOrder'), 'Missing getPetApexTierOrder apex sort');
  assert.ok(appJs.includes('sig-showcase-grid') && appJs.includes('sig-showcase-card'), 'Missing large 3-relic Cứu Cực showcase grid');
});

test('9. Hư Vô Elf SPD-conversion hooks: spdToAtkPct (<=0.65 cap), spdLeadDodgeMaxPct (Guard 4 <=55%), and extraStrike.spdLeadThreshold (1v1 & 3v3 parity)', async () => {
  const mkUnit = (id, overrides = {}) => ({
    id,
    name: id,
    petType: 'hoa_thach_nham_nham',
    element: 'Hư Không',
    atk: 1000,
    def: 0,
    spd: 2000,
    baseSpd: 2000,
    maxHp: 50000,
    currentHp: 50000,
    shield: 0,
    critRate: 0,
    equipment: { weapon: null, gem: null, soul: null },
    domainRuntime: { own: { buffs: {} }, incomingDebuffs: {} },
    state: createInitialCombatState(),
    ...overrides,
  });

  // 9a. spdToAtkPct converts combat SPD -> ATK capped at 0.65 in triggerAttackPhase & counter-strike
  const spdUnit = mkUnit('spd_actor', {
    atk: 1000,
    spd: 10000,
    baseSpd: 10000,
    _v13Pet: 'hoa_thach_nham_nham',
    _v13W: '',
    _v13G: '',
    _v13S: '',
    _v13CacheList: [
      { id: 'pet_spd', spdToAtkPct: 0.40, counterOnHitAtkRatio: 1.0, counterOnHitDefPierce: 1.0 },
      { id: 'sig_w_spd', spdToAtkPct: 0.40 },
    ],
  });
  const dummyTarget = mkUnit('dummy_t', { def: 0, spd: 1000, baseSpd: 1000 });
  assert.equal(getConvertedBonusAtk(spdUnit), 6500, 'spdToAtkPct must cap at 0.65 (10000 * 0.65 = 6500)');
  const atkRes = triggerAttackPhase(spdUnit, dummyTarget, 1000, () => 0.99, { multiplier: 1, isTrueDamage: false });
  assert.equal(atkRes.damage, 15000, 'Attack spdToAtkPct capped at 0.65: (1000 + 6500) * 2 = 15000');
  const recvRes = triggerDamageReceived(spdUnit, 500, dummyTarget, () => 0.99);
  assert.equal(recvRes.counterStrikeDamage, 15000, 'Counter-strike spdToAtkPct capped at 0.65: (1000 + 6500) * 2 = 15000');

  // 9b. spdLeadDodgeMaxPct scales with SPD lead and strictly obeys Guard 4 <= 55% dodge + <= 20% graze
  const fastDef = mkUnit('fast_def', {
    spd: 3000,
    baseSpd: 3000,
    _v13Pet: 'hoa_thach_nham_nham',
    _v13W: '',
    _v13G: '',
    _v13S: '',
    _v13CacheList: [{ id: 'pet_evade', spdLeadDodgeMaxPct: 0.20, dodgePct: 0.20, dodgeCapBonus: 0.10 }],
  });
  const slowAtk = mkUnit('slow_atk', { spd: 1500, baseSpd: 1500 });
  const fastAtk = mkUnit('fast_atk', { spd: 3000, baseSpd: 3000 });
  // vs slowAtk (lead +100% -> full +0.20 + 0.20 = 0.40 dodge): rng=0.38 dodges
  const dodgeLead = evaluateTargetDodgePhase(slowAtk, fastDef, () => 0.38, { fastMode: true });
  assert.equal(dodgeLead?.isDodged, true, 'SPD lead +100% must grant full +20% spdLeadDodgeMaxPct (total 40% > 0.38)');
  // vs equal-speed fastAtk (lead 0% -> 0.35 * 0.20 = 0.07 + 0.20 = 0.27 dodge): rng=0.38 does NOT dodge
  const dodgeEqual = evaluateTargetDodgePhase(fastAtk, fastDef, () => 0.38, { fastMode: true });
  assert.equal(dodgeEqual, null, 'Equal SPD must only grant 35% baseline of spdLeadDodgeMaxPct (total 27% < 0.38)');
  // Guard 4 hard cap: even with massive dodgePct + spdLeadDodgeMaxPct + dodgeCapBonus, rng=0.56 cannot full-dodge (only Graze <= 0.75)
  const capDef = mkUnit('cap_def', {
    spd: 5000,
    baseSpd: 5000,
    _v13Pet: 'hoa_thach_nham_nham',
    _v13W: '',
    _v13G: '',
    _v13S: '',
    _v13CacheList: [{ id: 'pet_cap', dodgePct: 0.80, spdLeadDodgeMaxPct: 0.35, dodgeCapBonus: 0.30 }],
  });
  const capRoll56 = evaluateTargetDodgePhase(slowAtk, capDef, () => 0.56, { fastMode: true });
  assert.equal(Boolean(capRoll56?.isDodged), false, 'Guard 4 hard cap: rng=0.56 must NOT full-dodge (> 55% cap)');
  assert.equal(capRoll56?.isGraze, true, 'Overflow above 55% must convert into Graze at rng=0.56');
  const capRoll76 = evaluateTargetDodgePhase(slowAtk, capDef, () => 0.76, { fastMode: true });
  assert.equal(capRoll76, null, 'Guard 4 hard cap: rng=0.76 must hit cleanly (> 55% dodge + 20% graze)');

  // 9c. shouldTriggerExtraStrike unit check + live 1v1 & 3v3 parity for hu_vo_doan_tuyet_elf
  const es = V13_PET_HAX.hu_vo_doan_tuyet_elf.extraStrike;
  assert.equal(es?.spdLeadThreshold, 0.25, 'hu_vo_doan_tuyet_elf must define extraStrike.spdLeadThreshold = 0.25');
  assert.equal(shouldTriggerExtraStrike(es, mkUnit('a', { spd: 1250 }), mkUnit('b', { spd: 1000 }), 1, () => 0.99, 1), true);
  assert.equal(shouldTriggerExtraStrike(es, mkUnit('a', { spd: 1200 }), mkUnit('b', { spd: 1000 }), 1, () => 0.99, 1), false);

  const huVoProfile = {
    user_id: 'test_huvo_1v1',
    username: 'HuVoElf',
    level: 80,
    pet: { pet_type: 'hu_vo_doan_tuyet_elf', level: 80, star: 8, base_atk: 1200, base_def: 1000, base_spd: 3000 },
  };
  const slowProfile = {
    user_id: 'test_slow_1v1',
    username: 'SlowTank',
    level: 80,
    pet: { pet_type: 'hoa_thach_nham_nham', level: 80, star: 8, base_atk: 800, base_def: 1200, base_spd: 900 },
  };
  const fastFoeProfile = {
    user_id: 'test_fast_1v1',
    username: 'FastFoe',
    level: 80,
    pet: { pet_type: 'hoa_thach_nham_nham', level: 80, star: 8, base_atk: 800, base_def: 1200, base_spd: 9000 },
  };

  const res1v1Fast = await simulateBattle(huVoProfile, slowProfile, { maxTurns: 3, rng: () => 0.99 });
  const lines1v1Fast = res1v1Fast.untruncatedLogLines || [];
  assert.ok(
    lines1v1Fast.some((l) => l.includes('Nhị Đoạn Thời Không Trảm')),
    '1v1 must fire Nhị Đoạn Thời Không Trảm when Hư Vô SPD >= enemy SPD * 1.25',
  );

  const res1v1Slower = await simulateBattle(huVoProfile, fastFoeProfile, { maxTurns: 2, rng: () => 0.99 });
  const lines1v1Slower = res1v1Slower.untruncatedLogLines || [];
  assert.equal(
    lines1v1Slower.some((l) => l.includes('Nhị Đoạn Thời Không Trảm')),
    false,
    '1v1 must NOT fire Nhị Đoạn Thời Không Trảm when Hư Vô is slower than enemy',
  );

  // 3v3 parity
  const cHuVo = await compileCombatant(huVoProfile, 'attacker');
  const cSlow = await compileCombatant(slowProfile, 'defender');
  const res3v3 = simulateTeamBattle([cHuVo], [cSlow], { maxTurns: 3, rng: () => 0.99 });
  assert.ok(
    (res3v3.untruncatedLogLines || []).some((l) => l.includes('Nhị Đoạn Thời Không Trảm')),
    '3v3 must fire Nhị Đoạn Thời Không Trảm when Hư Vô SPD >= enemy SPD * 1.25',
  );
  const cHuVo2 = await compileCombatant(huVoProfile, 'attacker');
  const cFast = await compileCombatant(fastFoeProfile, 'defender');
  const res3v3Slower = simulateTeamBattle([cHuVo2], [cFast], { maxTurns: 2, rng: () => 0.99 });
  assert.equal(
    (res3v3Slower.untruncatedLogLines || []).some((l) => l.includes('Nhị Đoạn Thời Không Trảm')),
    false,
    '3v3 must NOT fire Nhị Đoạn Thời Không Trảm when Hư Vô is slower than enemy',
  );
});

test('10. Hướng 1 — Pháp Tướng retains invested tier on Pet evolution (Hub == Combat parity) + Thăng Bậc Pháp Tướng delta promotion (0 bypass, telescopic)', async () => {
  // 10a. Exact cumulative & delta promotion math verification
  const ctToHnMax = cat.getPhapTuongTierPromotionCost('evolved_supreme', 'hon_nguyen', {
    upgradeLevel: 10,
    isThaiSo: true,
    thaiSoLevel: 10,
  });
  assert.ok(ctToHnMax);
  assert.equal(ctToHnMax.linh_nguyen_id, 'linh_nguyen_hon_nguyen');
  assert.equal(ctToHnMax.linh_nguyen_qty, 74, 'Hồn Nguyên promotion at 400% MAX must require full 74 locked Linh Nguyên Hồn Nguyên');
  assert.equal(ctToHnMax.lt_cost, 978800, 'Chân Thần -> Hồn Nguyên LT delta at 400% MAX must be 2,447,000 - 1,468,200 = 978,800');
  assert.equal(ctToHnMax.tt_cost, 198, 'Chân Thần -> Hồn Nguyên TT delta at 400% MAX must be 654 - 456 = 198');
  assert.equal(ctToHnMax.fodder_count, 0, 'Promotion must never re-sacrifice fodder pets');
  assert.deepEqual(
    ctToHnMax.stones.map((s) => `${s.item_id}:${s.qty}`),
    ['evo_crystal:4', 'hon_nguyen_dao_tinh:2'],
    'Chân Thần -> Hồn Nguyên stone delta at Thái Sơ must be 4 evo_crystal + 2 hon_nguyen_dao_tinh',
  );

  // Craftable promotion (unique_supreme -> evolved_supreme at 400% MAX) credits exact 5:1 synthesis equivalence
  const uqToCtMax = cat.getPhapTuongTierPromotionCost('unique_supreme', 'evolved_supreme', {
    upgradeLevel: 10,
    isThaiSo: true,
    thaiSoLevel: 10,
  });
  assert.ok(uqToCtMax);
  assert.equal(uqToCtMax.linh_nguyen_id, 'linh_nguyen_chan_than');
  assert.equal(uqToCtMax.linh_nguyen_qty, 60, 'ceil(74 * 0.8) = 60 Linh Nguyên Chân Thần');
  assert.equal(uqToCtMax.lt_cost, 611750);
  assert.equal(uqToCtMax.tt_cost, 169);
  assert.deepEqual(uqToCtMax.stones.map((s) => `${s.item_id}:${s.qty}`), ['evo_crystal:3']);

  // Already synced tier returns null
  assert.equal(cat.getPhapTuongTierPromotionCost('hon_nguyen', 'hon_nguyen', { isThaiSo: true, thaiSoLevel: 10 }), null);

  // 10b. Live Hub == Combat parity after Chân Thần 400% MAX pet evolves to Hồn Nguyên + Promotion via [Cường Hóa +10%]
  const uid = 'u_pt_h1_max';
  __resetPhapTuongTestStore({
    [uid]: {
      linh_thach: 2_000_000,
      red_gold_crystals: 500,
      inventory: {
        linh_nguyen_chan_than: 100,
        linh_nguyen_hon_nguyen: 0,
        evo_crystal: 10,
        hon_nguyen_dao_tinh: 5,
      },
      pets: [
        {
          pet_id: 4346,
          pet_type: 'thai_am_ngoc_tho_tien',
          pet_name: 'Thái Âm Ngọc Thố Tiên (Hồn Nguyên)',
          element: 'Thủy',
          rarity_key: 'hon_nguyen',
          is_evolved: true,
          is_hon_nguyen: true,
          is_active: true,
        },
      ],
      phapTuong: {
        4346: {
          pet_id: 4346,
          pet_type: 'thai_am_ngoc_tho_tien',
          element: 'Thủy',
          tier_key: 'evolved_supreme',
          branch_key: 'b1',
          branch_locked: true,
          power_pct: 400,
          upgrade_level: 10,
          is_thai_so: true,
          thai_so_level: 10,
        },
      },
    },
  });

  try {
    // Hub MUST show invested Chân Thần multiplier (×2.45), NOT free ×3.00, AND display Thăng Bậc Pháp Tướng line!
    const hubBefore = await getPhapTuongHub(uid);
    assert.equal(hubBefore.success, true);
    assert.equal(UNICODE_PICTO_RE.test(hubBefore.message), false, 'Hub must contain 0 Unicode emojis');
    const summaryBefore = hubBefore.pets.find((p) => p.pet_id === 4346);
    assert.equal(summaryBefore.tier_key, 'evolved_supreme');
    assert.equal(summaryBefore.pet_live_tier_key, 'hon_nguyen');
    assert.equal(summaryBefore.can_promote_tier, true);
    assert.equal(summaryBefore.effects.tierMult, 2.45, 'Hub must compute effects at invested Chân Thần ×2.45 before promotion');
    assert.ok(hubBefore.message.includes('×2.45'), 'Hub message must display active ×2.45 tier multiplier');
    assert.ok(hubBefore.message.includes('Thăng Bậc Pháp Tướng (×2.45 → ×3)'), 'Hub message must display Thăng Bậc Pháp Tướng cost hint');

    // Combat compiler MUST match Hub 1:1 (×2.45 before promotion)
    const stBefore = __getPhapTuongTestState(uid);
    const compiledBefore = await compileCombatant({
      user_id: uid,
      level: 100,
      pet: { ...stBefore.pets[0], level: 100, star: 10, phap_tuong: stBefore.phapTuong['4346'] },
    }, 'attacker');
    assert.equal(compiledBefore.phapTuongEffects.tierMult, 2.45, 'Combat must use invested Chân Thần ×2.45 before promotion');

    // Attempting [Cường Hóa +10%] at 400% MAX with 0 Linh Nguyên Hồn Nguyên MUST fail with INSUFFICIENT_LINH_NGUYEN (0 bypass!)
    const failNoLn = await upgradePhapTuong(uid, { petId: '#4346' });
    assert.equal(failNoLn.success, false);
    assert.equal(failNoLn.error, 'INSUFFICIENT_LINH_NGUYEN');

    // Now seed exact 74 Linh Nguyên Hồn Nguyên and click [Cường Hóa +10%] with `#4346` -> auto-promotes!
    __resetPhapTuongTestStore({
      [uid]: {
        linh_thach: 2_000_000,
        red_gold_crystals: 500,
        inventory: {
          linh_nguyen_hon_nguyen: 74,
          evo_crystal: 10,
          hon_nguyen_dao_tinh: 5,
        },
        pets: stBefore.pets,
        phapTuong: stBefore.phapTuong,
      },
    });
    const promoRes = await upgradePhapTuong(uid, { petId: '#4346' });
    assert.equal(promoRes.success, true, `Auto-promote at 400% MAX failed: ${promoRes.message}`);
    assert.equal(promoRes.promoted, true);
    assert.equal(promoRes.from_tier_key, 'evolved_supreme');
    assert.equal(promoRes.to_tier_key, 'hon_nguyen');
    assert.equal(promoRes.phap_tuong.tier_key, 'hon_nguyen');
    assert.equal(promoRes.phap_tuong.power_pct, 400);
    assert.equal(promoRes.effects.tierMult, 3.0);
    assert.equal(UNICODE_PICTO_RE.test(promoRes.message), false);

    const stAfter = __getPhapTuongTestState(uid);
    assert.equal(stAfter.inventory.linh_nguyen_hon_nguyen, 0);
    assert.equal(stAfter.inventory.evo_crystal, 6);
    assert.equal(stAfter.inventory.hon_nguyen_dao_tinh, 3);
    assert.equal(stAfter.user.linh_thach, 2_000_000 - 978800);
    assert.equal(stAfter.user.red_gold_crystals, 500 - 198);

    // Hub & Combat now both show ×3.00 and no further promotion needed
    const hubAfter = await getPhapTuongHub(uid);
    const summaryAfter = hubAfter.pets.find((p) => p.pet_id === 4346);
    assert.equal(summaryAfter.tier_key, 'hon_nguyen');
    assert.equal(summaryAfter.can_promote_tier, false);
    assert.equal(summaryAfter.effects.tierMult, 3.0);
    const compiledAfter = await compileCombatant({
      user_id: uid,
      level: 100,
      pet: { ...stAfter.pets[0], level: 100, star: 10, phap_tuong: stAfter.phapTuong['4346'] },
    }, 'attacker');
    assert.equal(compiledAfter.phapTuongEffects.tierMult, 3.0);

    // Subsequent click at 400% MAX Hồn Nguyên returns THAI_SO_MAX_LEVEL
    const maxAgain = await upgradePhapTuong(uid, { petId: '#4346' });
    assert.equal(maxAgain.success, false);
    assert.equal(maxAgain.error, 'THAI_SO_MAX_LEVEL');

    // 10c. Mid-level telescopic promotion: `bac #500` promotes Lv.4 (140%) Chân Thần -> Hồn Nguyên, then Lv.5 uses Hồn Nguyên cost
    const uidMid = 'u_pt_h1_mid';
    __resetPhapTuongTestStore({
      [uidMid]: {
        linh_thach: 5_000_000,
        red_gold_crystals: 1000,
        inventory: {
          linh_nguyen_chan_than: 50,
          linh_nguyen_hon_nguyen: 100,
          evo_crystal: 20,
          hon_nguyen_dao_tinh: 5,
        },
        pets: [
          {
            pet_id: 500,
            pet_type: 'bach_de_kiem_ho_quan',
            pet_name: 'Bạch Đế Kiếm Hồ Quân',
            element: 'Kim',
            rarity_key: 'hon_nguyen',
            is_evolved: true,
            is_hon_nguyen: true,
            is_active: true,
          },
        ],
        phapTuong: {
          500: {
            pet_id: 500,
            pet_type: 'bach_de_kiem_ho_quan',
            element: 'Kim',
            tier_key: 'evolved_supreme',
            branch_key: 'b1',
            branch_locked: true,
            power_pct: 140,
            upgrade_level: 4,
            is_thai_so: false,
            thai_so_level: 0,
          },
        },
      },
    });
    const midPromo = await upgradePhapTuong(uidMid, { petId: 'bac #500' });
    assert.equal(midPromo.success, true, `Mid-level bac #500 failed: ${midPromo.message}`);
    assert.equal(midPromo.promoted, true);
    assert.equal(midPromo.phap_tuong.tier_key, 'hon_nguyen');
    assert.equal(midPromo.phap_tuong.upgrade_level, 4);
    assert.equal(midPromo.phap_tuong.power_pct, 140);
    // Expected LN at Lv.4: 1 (awaken) + 1+1+1+2 = 6 LN Hồn Nguyên; stones = 0 (not yet Thái Sơ)
    assert.equal(midPromo.cost.linh_nguyen_qty, 6);
    assert.equal(midPromo.cost.stones.length, 0);

    // Direct promotePhapTuongTier when already synced returns PHAP_TUONG_TIER_ALREADY_SYNCED
    const already = await promotePhapTuongTier(uidMid, { petId: 500 });
    assert.equal(already.success, false);
    assert.equal(already.error, 'PHAP_TUONG_TIER_ALREADY_SYNCED');
  } finally {
    __resetPhapTuongTestStore(null);
  }
});

test('11. [Ver 2.6 Full Sync] 100% Cap, Wording & Numeric Parity across all 457 Equipment, 60 Evolutions, 123 Signatures (S1/S2/S3/Off-Owner) and 241 Pets', () => {
  const pctNums = (str) => [...String(str || '').matchAll(/(\d+(?:\.\d+)?)%/g)].map((m) => Number(m[1]));
  const BAD_TEXT_RE = /bỏ qua khiên|70% Khiên \/ 30% HP|Khiên kháng \d+% DoT|Khiên kháng \d+% sát thương DoT|khiên chống DoT \d+%|miễn nhiễm \d+% sát thương Độc|Miễn nhiễm \d+% Khống Chế/i;
  const SKIP_NUM_KEYS = new Set([
    'label', 'turnCleanse', 'turnCleanseInterval', 'turnHealInterval', 'turnShieldInterval', 'turnDefBuffInterval',
    'atkStackMax', 'startAtkDebuffTurns', 'spdDebuffTurns', 'healReductionTurns',
    'hitEnemyDmgDebuffTurns', 'stunImmuneTurns', 'cheatDeathImmortalTurns',
    'cheatDeathMinHp1ImmortalTurns', 'dotShieldResistPct', 'shieldMitigateType',
    'dodgeCounterLabel', 'ccImmuneAll', 'ccImmuneBasic', 'executeBlock', 'firstStrike',
    'doubleTurnOnce', 'burnIgnoresShield', 'poisonIgnoresShield', 'stripEnemyBuffInterval',
    'startHaxLockTurns', 'onDodgeStealMaxStacks', 'onDodgeStealTurns', 'enemyAccDebuffTurns',
    'onDodgeAtkBuffMax', 'shieldDamageMult', 'startShieldFlat', 'cleanseTurn2',
    'earlyDmgRedTurns', 'earlySpdBonusTurns', 'defDebuffTurns', 'atkDebuffTurns',
    'stealAtkMaxStacks', 'burnMode', 'startSpdDebuffTurns', 'dodgeCapBonus',
    'burnChance', 'poisonScaling', 'stealShieldEvery2TurnsPct', 'siphonEvery3TurnsPct',
    'hpSwapThreshold', 'lowHpThreshold', 'highHpThreshold', 'emergencyThreshold',
    'lowEnemyHpThreshold', 'startSpdDebuffPct', 'defDebuffPerHitPct', 'defDebuffMaxTotal',
    'spdDebuffOnHitPct', 'spdDebuffMaxTotal',
  ]);

  const failures = [];
  const checkCaps = (obj, prefix, dCap, sCap, rCap) => {
    if (!obj) return;
    if (obj.defPiercePct > dCap) failures.push(`${prefix}:defPierce=${obj.defPiercePct}>${dCap}`);
    if (obj.critDefPiercePct > dCap) failures.push(`${prefix}:critDefPierce=${obj.critDefPiercePct}>${dCap}`);
    if (obj.shieldPiercePct > sCap) failures.push(`${prefix}:shieldPierce=${obj.shieldPiercePct}>${sCap}`);
    if (obj.critShieldPiercePct > sCap) failures.push(`${prefix}:critShieldPierce=${obj.critShieldPiercePct}>${sCap}`);
    if (obj.reflectPct > rCap) failures.push(`${prefix}:reflect=${obj.reflectPct}>${rCap}`);
    if (obj.dotResistPct > 0.55) failures.push(`${prefix}:dotResist=${obj.dotResistPct}>0.55`);
    if (obj.ccResistPct > 0.85) failures.push(`${prefix}:ccResist=${obj.ccResistPct}>0.85`);
    if (obj.startSpdStealPct > 0.32) failures.push(`${prefix}:spdSteal=${obj.startSpdStealPct}>0.32`);
    if (obj.absorbDmgAsShieldPct > 0.40) failures.push(`${prefix}:absorbSh=${obj.absorbDmgAsShieldPct}>0.40`);
    if (obj.extraStrike?.defPierce > dCap) failures.push(`${prefix}:extra.defP=${obj.extraStrike.defPierce}>${dCap}`);
    if (obj.extraStrike?.shieldPierce > sCap) failures.push(`${prefix}:extra.shP=${obj.extraStrike.shieldPierce}>${sCap}`);
    if (obj.every2TurnStrike?.defPierce > dCap) failures.push(`${prefix}:e2t.defP=${obj.every2TurnStrike.defPierce}>${dCap}`);
    if (obj.every2TurnStrike?.shieldPierce > sCap) failures.push(`${prefix}:e2t.shP=${obj.every2TurnStrike.shieldPierce}>${sCap}`);
    if (obj.dodgeCounterDefPierce > dCap) failures.push(`${prefix}:dodge.defP=${obj.dodgeCounterDefPierce}>${dCap}`);
  };

  for (const e of cat.EQUIPMENT_CATALOG) {
    const id = e.item_id;
    const desc = e.hax_description || '';
    if (id !== 'soul_mythic_1' && BAD_TEXT_RE.test(desc)) {
      failures.push(`EQUIP_BAD_TEXT:${id}:${desc}`);
    }
    const isSig = id.startsWith('sig_');
    const h = isSig ? getSignatureRelicHaxForStage(id, 1, false) : V13_EQUIP_HAX[id];
    if (!h) continue;
    const isTruTien = id === 'sig_weapon_cuu_vi_hong_ho';
    const isUnique = Boolean(e.is_unique);
    const dCap = isSig ? 0.58 : (isUnique ? 0.52 : 0.45);
    const sCap = isTruTien ? 0.75 : (isSig ? 0.52 : (isUnique ? 0.46 : 0.40));
    const rCap = isSig ? 0.65 : (isUnique ? 0.58 : 0.50);
    checkCaps(h, `EQUIP_S1:${id}`, dCap, sCap, rCap);
    if (isSig) {
      checkCaps(getSignatureRelicHaxForStage(id, 2, false), `SIG_S2:${id}`, 0.58, isTruTien ? 0.75 : 0.52, 0.65);
      checkCaps(getSignatureRelicHaxForStage(id, 3, false), `SIG_S3:${id}`, 0.58, isTruTien ? 0.75 : 0.52, 0.65);
      if (!e.is_exclusive_fuyumi) {
        checkCaps(getSignatureRelicHaxForStage(id, 1, true), `SIG_OFF:${id}`, 0.52, 0.46, 0.58);
      }
    }
    const nums = pctNums(desc);
    const checkNum = (k, v) => {
      if (typeof v !== 'number' || v <= 0) return;
      const pct = Math.round(v * 1000) / 10;
      if (!nums.some((n) => Math.abs(n - pct) < 0.15)) {
        failures.push(`EQUIP_NUM_MISSING:${id}:${k}=${pct}%`);
      }
    };
    for (const [k, v] of Object.entries(h)) {
      if (SKIP_NUM_KEYS.has(k)) continue;
      if (k === 'extraStrike' && v) {
        checkNum('extra.chance', v.chance);
        checkNum('extra.atkRatio', v.atkRatio);
        checkNum('extra.defPierce', v.defPierce);
        checkNum('extra.shieldPierce', v.shieldPierce);
      } else if (k === 'every2TurnStrike' && v) {
        checkNum('e2t.atkRatio', v.atkRatio);
        checkNum('e2t.defPierce', v.defPierce);
        checkNum('e2t.shieldPierce', v.shieldPierce);
      } else if (k === 'ccProc' && v) {
        checkNum('cc.chance', v.chance);
      } else if (k === 'phaseShift' && v) {
        checkNum('ps.hpRatio', v.hpRatio);
        checkNum('ps.healPct', v.healPct);
      } else if (typeof v === 'number') {
        checkNum(k, v);
      }
    }
    if (h.reflectPct && !/xuyên 30% Khiên/i.test(desc)) failures.push(`EQUIP_REFLECT_WORDING:${id}`);
    if (h.dotShieldResistPct && !/Khiên Chống DoT \(-50% hao Khiên\)/i.test(desc)) failures.push(`EQUIP_DOTSHIELD_WORDING:${id}`);
    if ((h.burnIgnoresShield || h.poisonIgnoresShield) && !/xuyên 70% Khiên/i.test(desc)) failures.push(`EQUIP_ELITEDOT_WORDING:${id}`);
  }

  for (const [id, evo] of Object.entries(cat.ALL_EQUIP_EVOLUTIONS)) {
    const desc = evo.hax_description || '';
    const h = ALL_EVOLVED_EQUIP_HAX[id];
    if (BAD_TEXT_RE.test(desc)) failures.push(`EVO_BAD_TEXT:${id}:${desc}`);
    checkCaps(h, `EVO:${id}`, 0.58, 0.52, 0.65);
    if (h?.reflectPct && !/xuyên 30% Khiên/i.test(desc)) failures.push(`EVO_REFLECT_WORDING:${id}`);
    if (h?.dotShieldResistPct && !/Khiên Chống DoT \(-50% hao Khiên\)/i.test(desc)) failures.push(`EVO_DOTSHIELD_WORDING:${id}`);
    if (h?.burnIgnoresShield && !/xuyên 70% Khiên/i.test(desc)) failures.push(`EVO_ELITEDOT_WORDING:${id}`);
  }

  const directTrueHpPets = new Set(['hoang_thien_ky_lan', 'moc_hoang_than_tuoc', 'thach_hoang_cu_linh', 'hoang_thien_ban_co_lan', 'da_sat_minh_vuong_lang']);
  for (const p of cat.PET_CATALOG) {
    const id = p.pet_type;
    const desc = p.hax_description || '';
    if (!directTrueHpPets.has(id) && BAD_TEXT_RE.test(desc)) failures.push(`PET_BAD_TEXT:${id}:${desc}`);
    const h = V13_PET_HAX[id];
    if (!h) continue;
    const isUnique = Boolean(p.is_unique);
    checkCaps(h, `PET:${id}`, isUnique ? 0.58 : 0.45, isUnique ? 0.52 : 0.40, isUnique ? 0.65 : 0.50);
    if (h.reflectPct && !/xuyên 30% Khiên/i.test(desc)) failures.push(`PET_REFLECT_WORDING:${id}`);
    if (h.dotShieldResistPct && !/Khiên Chống DoT \(-50% hao Khiên\)/i.test(desc)) failures.push(`PET_DOTSHIELD_WORDING:${id}`);
  }

  assert.deepEqual(failures, [], `Full-catalog parity failures:\n${failures.join('\n')}`);
});
