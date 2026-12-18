import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';

import * as drawUtils from '../../src/canvas/drawUtils.js';
import { renderProfileCard } from '../../src/canvas/profileRenderer.js';
import { renderBattleCard } from '../../src/canvas/battleRenderer.js';
import { renderTeamBattleCard } from '../../src/canvas/teamBattleRenderer.js';
import { renderTeamTowerLineupCard } from '../../src/canvas/teamTowerLineupRenderer.js';
import { renderTournamentDeckCard } from '../../src/canvas/tournamentDeckRenderer.js';
import { renderWikiItemCard, renderWikiPetCard } from '../../src/canvas/wikiRenderer.js';
import {
  V30_VAMPIRE_SIG_DOMAIN_BY_ID,
  V30_VAMPIRE_BY_ID,
} from '../../src/data/v30VampireCatalog.js';
import {
  V26_PUBLIC_SIGNATURE_RELICS,
  V26_FUYUMI_SIGNATURE_RELICS,
} from '../../src/data/v26SignatureRelicsCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const PROOF_DIR = path.join(REPO_ROOT, '.superpowers', 'sdd');

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function assertNoLegacyRainbow(obj, label = 'style') {
  const serialized = JSON.stringify(obj).toLowerCase();
  assert.ok(!serialized.includes('#67e8f9'), `${label} must not contain legacy cyan #67e8f9`);
  assert.ok(!serialized.includes('#f472b6'), `${label} must not contain legacy neon pink #f472b6`);
}

function assertValidPaletteShape(pal, label) {
  assert.ok(pal && typeof pal === 'object', `${label} palette must be an object`);
  assert.equal(pal.slotBg?.length, 3, `${label} slotBg must have 3 stops`);
  assert.equal(pal.slotBorder1?.length, 3, `${label} slotBorder1 must have 3 stops`);
  assert.equal(pal.slotBorder2?.length, 3, `${label} slotBorder2 must have 3 stops`);
  assert.equal(pal.slotBorder3?.length, 3, `${label} slotBorder3 must have 3 stops`);
  assert.equal(pal.frameBorder?.length, 3, `${label} frameBorder must have 3 stops`);
  assert.equal(pal.frameBg?.length, 3, `${label} frameBg must have 3 stops`);
  assert.equal(pal.petBadgeBg?.length, 3, `${label} petBadgeBg must have 3 stops`);
  assert.equal(pal.petBadgeBorder?.length, 3, `${label} petBadgeBorder must have 3 stops`);
  assert.equal(pal.hpStops?.length, 3, `${label} hpStops must have 3 stops`);
  assert.ok(typeof pal.accent === 'string' && pal.accent.startsWith('#'), `${label} accent must be hex`);
  assert.ok(typeof pal.highlight === 'string' && pal.highlight.startsWith('#'), `${label} highlight must be hex`);
  assertNoLegacyRainbow(pal, label);
}

test('drawUtils exports C1 Silky Velvet helpers', () => {
  assert.equal(typeof drawUtils.resolveHonNguyenPalette, 'function');
  assert.equal(typeof drawUtils.fillSilkyVelvetSurface, 'function');
  assert.equal(typeof drawUtils.drawHonNguyenPetFrame, 'function');
  assert.equal(typeof drawUtils.drawSetMatchedHpBar, 'function');
  assert.equal(typeof drawUtils.resolveCuuCucStage, 'function');
  assert.equal(typeof drawUtils.getCuuCucStageVisualStyle, 'function');
  assert.equal(typeof drawUtils.drawCuuCucSlotBox, 'function');
});

test('resolveCuuCucStage detects Vampire sig_domain/sig_sense/sig_realm and is_signature_domain across stages 1..3', () => {
  const { resolveCuuCucStage } = drawUtils;

  assert.equal(resolveCuuCucStage({ item_id: 'sig_domain_xich_hong_cong_chua_vampire', stage: 3 }), 3);
  assert.equal(resolveCuuCucStage({ domain_id: 'sig_domain_cong_chua', stage: 2 }), 2);
  assert.equal(resolveCuuCucStage({ sense_id: 'sig_sense_cong_chua', signature_stage: 3 }), 3);
  assert.equal(resolveCuuCucStage({ realm_id: 'sig_realm_cong_chua', signature_effective_stage: 1 }), 1);
  assert.equal(resolveCuuCucStage({ id: 'custom_blood_domain', is_signature_domain: true, stage: 3 }), 3);
  assert.equal(resolveCuuCucStage({ entity_id: 'sig_sense_nu_so', file: 'assets/domains/sig_sense_nu_so_s2.webp' }), 2);

  // Real catalog Vampire signature domains
  const realDom = V30_VAMPIRE_SIG_DOMAIN_BY_ID.sig_domain_cong_chua;
  const realSense = V30_VAMPIRE_SIG_DOMAIN_BY_ID.sig_sense_cong_chua;
  const realRealm = V30_VAMPIRE_SIG_DOMAIN_BY_ID.sig_realm_cong_chua;
  assert.equal(resolveCuuCucStage({ ...realDom, signature_stage: 3 }), 3);
  assert.equal(resolveCuuCucStage({ ...realSense, signature_stage: 2 }), 2);
  assert.equal(resolveCuuCucStage({ ...realRealm, signature_stage: 1 }), 1);

  // Classic signature relics & non-Cuu-Cuc safety
  assert.equal(resolveCuuCucStage({ item_id: 'sig_weapon_hon_don_so_nguyen_angel', stage: 3 }), 3);
  assert.equal(resolveCuuCucStage({ item_id: 'weapon_mythic_1', rarity: 'Thần Thoại' }), 0);
  assert.equal(resolveCuuCucStage({ domain_id: 'domain_mythic_1', rarity: 'Thần Thoại' }), 0);
  assert.equal(resolveCuuCucStage(null), 0);
  assert.equal(resolveCuuCucStage({}), 0);
});

test('resolveHonNguyenPalette maps Vampire, Fuyumi, Angel Hon Don, all 10 Elements, and null/{} safely', () => {
  const { resolveHonNguyenPalette } = drawUtils;

  // 1. Vampire Crimson Blood-Ruby & Antique Gold
  const vampPetPal = resolveHonNguyenPalette({ pet_type: 'xich_hong_cong_chua_vampire', element: 'Hỏa' });
  assertValidPaletteShape(vampPetPal, 'vampire pet');
  assert.equal(vampPetPal.accent.toUpperCase(), '#DC2626');
  assert.deepEqual(vampPetPal.slotBg, ['#1B060B', '#310912', '#140508']);
  assert.deepEqual(vampPetPal.frameBorder, ['#DC2626', '#E2B872', '#7F1D1D']);

  const vampFlagPal = resolveHonNguyenPalette({ isVampire: true, element: 'Hư Không' });
  assert.equal(vampFlagPal.accent.toUpperCase(), '#DC2626');

  const vampV30Pal = resolveHonNguyenPalette({ is_v30_vampire: true });
  assert.equal(vampV30Pal.accent.toUpperCase(), '#DC2626');

  const vampDomPal = resolveHonNguyenPalette(V30_VAMPIRE_SIG_DOMAIN_BY_ID.sig_domain_cong_chua);
  assert.equal(vampDomPal.accent.toUpperCase(), '#DC2626');

  const vampIdDomPal = resolveHonNguyenPalette({ item_id: 'sig_realm_xich_hong_cong_chua_vampire' });
  assert.equal(vampIdDomPal.accent.toUpperCase(), '#DC2626');

  // 2. Fuyumi Rank 6 Imperial Rose-Gold
  const fuyumiPal = resolveHonNguyenPalette({ pet_type: 'cuu_vi_hong_ho', element: 'Hỗn Độn' });
  assertValidPaletteShape(fuyumiPal, 'fuyumi');
  assert.equal(fuyumiPal.accent.toUpperCase(), '#E8A85B');
  assert.equal(fuyumiPal.highlight.toUpperCase(), '#FFF1C9');
  assert.equal(resolveHonNguyenPalette({ is_exclusive_fuyumi: true }).accent.toUpperCase(), '#E8A85B');

  // 3. Angel Hỗn Độn Champagne Platinum
  const angelPal = resolveHonNguyenPalette({ pet_type: 'hon_don_so_nguyen_angel', element: 'Hỗn Độn' });
  assertValidPaletteShape(angelPal, 'angel_hon_don');
  assert.deepEqual(angelPal.frameBorder, ['#E8C988', '#F8F5EE', '#B58FD4']);
  assert.deepEqual(
    resolveHonNguyenPalette({ race: 'Angel (Thiên Thần)', element: 'Hỗn Độn' }).frameBorder,
    ['#E8C988', '#F8F5EE', '#B58FD4'],
  );

  // 4. All 10 Elements fallback
  const expectedElements = [
    ['Kim', null],
    ['Mộc', '#10B981'],
    ['Thủy', '#38BDF8'],
    ['Hỏa', '#EA580C'],
    ['Thổ', '#C28240'],
    ['Lôi', '#A78BFA'],
    ['Quang', '#E5C17B'],
    ['Ám', '#9333EA'],
    ['Hư Không', '#6366F1'],
    ['Hỗn Độn', '#D8B778'],
  ];
  const seenAccents = new Set();
  for (const [elem, expectedAccent] of expectedElements) {
    const pal = resolveHonNguyenPalette({ element: elem });
    assertValidPaletteShape(pal, `element:${elem}`);
    if (expectedAccent) {
      assert.equal(pal.accent.toUpperCase(), expectedAccent.toUpperCase(), `element ${elem} accent mismatch`);
    }
    seenAccents.add(pal.accent.toUpperCase());
  }
  assert.equal(seenAccents.size, 10, 'All 10 elements must have distinct C1 accent tones');

  // 5. Safe fallback for null / undefined / {} / legacy unknown element
  for (const bad of [null, undefined, {}, { element: '' }, { element: null }, { element: 'LegacyUnknownElement' }]) {
    const fb = resolveHonNguyenPalette(bad);
    assertValidPaletteShape(fb, `fallback:${JSON.stringify(bad)}`);
  }
});

test('getCuuCucStageVisualStyle harmonizes to C1 Silky Velvet with zero legacy rainbow', () => {
  const { getCuuCucStageVisualStyle } = drawUtils;
  const vamp = { pet_type: 'xich_hong_cong_chua_vampire', element: 'Hỏa' };
  const angel = { pet_type: 'hon_don_so_nguyen_angel', element: 'Hỗn Độn' };

  for (const stage of [1, 2, 3]) {
    const sVamp = getCuuCucStageVisualStyle(stage, vamp);
    const sAngel = getCuuCucStageVisualStyle(stage, angel);
    const sDefault = getCuuCucStageVisualStyle(stage);
    assert.equal(sVamp.stage, stage);
    assert.equal(sVamp.key, `cuu_cuc_s${stage}`);
    assertNoLegacyRainbow(sVamp, `vamp D${stage}`);
    assertNoLegacyRainbow(sAngel, `angel D${stage}`);
    assertNoLegacyRainbow(sDefault, `default D${stage}`);
    assert.notEqual(sVamp.glow, sAngel.glow, 'Vampire and Angel Cứu Cực glow should reflect distinct sets');
  }
});

test('C1 Canvas drawing primitives execute cleanly on @napi-rs/canvas', () => {
  const {
    resolveHonNguyenPalette,
    fillSilkyVelvetSurface,
    drawHonNguyenPetFrame,
    drawSetMatchedHpBar,
    drawCuuCucSlotBox,
  } = drawUtils;

  const canvas = createCanvas(400, 300);
  const ctx = canvas.getContext('2d');
  const vampPal = resolveHonNguyenPalette({ pet_type: 'xich_hong_cong_chua_vampire' });

  fillSilkyVelvetSurface(ctx, 10, 10, 150, 68, 7, 3, vampPal);
  drawHonNguyenPetFrame(ctx, 180, 10, 138, 118, 10, vampPal);
  drawSetMatchedHpBar(ctx, 10, 140, 320, 24, 0.82, vampPal);
  const st = drawCuuCucSlotBox(ctx, 10, 180, 150, 68, 7, 3, {
    item: V30_VAMPIRE_SIG_DOMAIN_BY_ID.sig_domain_cong_chua,
  });
  assert.equal(st.stage, 3);
  assertNoLegacyRainbow(st, 'drawCuuCucSlotBox return');
});

test('Live render of /profile (Vampire 6-Cuu-Cuc + Angel + null-safe legacy pet) & /battle (Vampire vs Angel Phương án A HP bar) + all 4 remaining renderers', async () => {
  fs.mkdirSync(PROOF_DIR, { recursive: true });

  const vampSpec = V30_VAMPIRE_BY_ID.xich_hong_cong_chua_vampire;
  const vampDom = { ...V30_VAMPIRE_SIG_DOMAIN_BY_ID.sig_domain_cong_chua, signature_stage: 3, stage: 3 };
  const vampSense = { ...V30_VAMPIRE_SIG_DOMAIN_BY_ID.sig_sense_cong_chua, signature_stage: 3, stage: 3 };
  const vampRealm = { ...V30_VAMPIRE_SIG_DOMAIN_BY_ID.sig_realm_cong_chua, signature_stage: 3, stage: 3 };

  const angelSigs = V26_PUBLIC_SIGNATURE_RELICS.filter((r) => r.owner_pet_id === 'hon_don_so_nguyen_angel');
  const angelWeapon = { ...angelSigs.find((r) => r.item_type === 'weapon'), signature_stage: 3, enchant_grade: 'S' };
  const angelGem = { ...angelSigs.find((r) => r.item_type === 'gem'), signature_stage: 3, enchant_grade: 'S' };
  const angelSoul = { ...angelSigs.find((r) => r.item_type === 'soul'), signature_stage: 3, enchant_grade: 'S' };

  const elfSigs = V26_PUBLIC_SIGNATURE_RELICS.filter((r) => r.owner_pet_id === 'co_moc_u_lam_elf');
  const vampEquip = {
    weapon: { ...elfSigs.find((r) => r.item_type === 'weapon'), signature_stage: 1, enchant_grade: 'S' },
    gem: { ...elfSigs.find((r) => r.item_type === 'gem'), signature_stage: 2, enchant_grade: 'S' },
    soul: { ...elfSigs.find((r) => r.item_type === 'soul'), signature_stage: 3, enchant_grade: 'S' },
  };

  // 1. /profile Vampire holding 3 Huyết Vực Cứu Cực (D3) + 3 Pháp Bảo Cứu Cực (D1/D2/D3)
  const profileVampBuf = await renderProfileCard({
    user_id: '100000000000000001',
    username: 'Huyết Chủ Xích Hồng',
    level: 100,
    exp: 420000,
    next_level_exp: 500000,
    linh_thach: 985400,
    realm: 'X. Hỗn Nguyên Chí Tôn',
    custom_title: 'Lãnh Chúa Huyết Vực',
    bio: 'Tinh Huyết Bất Diệt • C1 Silky Velvet Ver 3.1',
    max_role_slots: 5,
    equipped_roles: [
      { slot: 1, name: 'Huyết Đế Tôn Giả', rarity: 'supreme', perk: '+25% Chiến Lực' },
      { slot: 2, name: 'Vĩnh Dạ Chi Chủ', rarity: 'mythic', perk: '+15% Tốc Độ' },
    ],
    pet: {
      pet_type: 'xich_hong_cong_chua_vampire',
      name: 'Tinh Huyết - Xích Hồng Đế Cơ',
      element: vampSpec.element,
      rarity: 'Tối Thượng Hồn Nguyên',
      display_rarity_key: 'hon_nguyen',
      is_evolved: true,
      is_hon_nguyen: true,
      is_vampire: true,
      level: 100,
      star: 10,
      affection_tier: 10,
      enchant_grade: 'S',
      hax_skill: vampSpec.hax_skill,
      power: 1862450,
      atk: 98420,
      def: 51200,
      spd: 49850,
      equipment: vampEquip,
    },
    domain_loadout: {
      domain: vampDom,
      sense: vampSense,
      realm: vampRealm,
    },
  }, { format: 'png' });

  assert.ok(Buffer.isBuffer(profileVampBuf) && profileVampBuf.length > 10000, 'Vampire /profile PNG must be non-empty');
  assert.ok(profileVampBuf.subarray(0, 8).equals(PNG_SIG), 'Vampire /profile must have valid PNG header');
  fs.writeFileSync(path.join(PROOF_DIR, 'v31_proof_profile_vampire.png'), profileVampBuf);

  // Pixel-level C1 verification on /profile: Vampire Huyết Vực slot #1 top border/velvet is Crimson (R > G && R > B)
  {
    const img = await loadImage(profileVampBuf);
    const c = createCanvas(img.width, img.height);
    const cx = c.getContext('2d');
    cx.drawImage(img, 0, 0);
    const sx = img.width / 1000;
    const sy = img.height / 500;
    // Sample Vampire Huyết Vực slot #1 interior velvet (logical x=640, y=418)
    const p = cx.getImageData(Math.round(640 * sx), Math.round(418 * sy), 1, 1).data;
    assert.ok(p[0] > p[1] + 15 && p[0] > p[2] + 10, `Vampire Huyết Vực slot must be Crimson velvet, got rgb(${p[0]},${p[1]},${p[2]})`);
  }

  // 1b. /profile Null/Legacy safety check (Review Focus #3)
  const profileLegacyBuf = await renderProfileCard({
    user_id: '100000000000000002',
    username: 'Tu Sĩ Legacy',
    level: 25,
    pet: {
      name: 'Linh Thú Cổ Đại',
      pet_type: null,
      element: null,
      rarity: 'Tối Thượng Hồn Nguyên',
      is_hon_nguyen: true,
      level: 100,
      star: 10,
      equipment: {
        weapon: { item_id: 'sig_weapon_legacy_unknown', item_name: 'Cổ Kiếm Cứu Cực', stage: 3 },
      },
    },
    domain_loadout: {},
  }, { format: 'png' });
  assert.ok(Buffer.isBuffer(profileLegacyBuf) && profileLegacyBuf.length > 5000);

  // 2. /battle Vampire vs Angel Hỗn Độn (Phương án A Set-matched HP Bar!)
  const battleBuf = await renderBattleCard({
    winnerRole: 'attacker',
    winner: { id: '1001', name: 'Huyết Chủ Vampire', pet: 'Tinh Huyết - Xích Hồng Đế Cơ' },
    loser: { id: '1002', name: 'Thánh Sứ Sơ Nguyên', pet: 'Sơ Nguyên - Hỗn Độn Sáng Thế Sứ' },
    elementMatchup: {
      attackerToDefender: { multiplier: 1.0, isTrueDamage: false },
      defenderToAttacker: { multiplier: 1.2, isTrueDamage: true },
    },
    domainSummary: {
      attacker: { domainId: 'sig_domain_cong_chua', startEnergy: 12, endEnergy: 8 },
      defender: { startEnergy: 0, endEnergy: 0 },
    },
    combatants: {
      attacker: {
        id: '1001',
        name: 'Huyết Chủ Vampire',
        userLevel: 100,
        petName: 'Tinh Huyết - Xích Hồng Đế Cơ',
        petType: 'xich_hong_cong_chua_vampire',
        petRarity: 'Tối Thượng Hồn Nguyên',
        isEvolved: true,
        isHonNguyen: true,
        is_vampire: true,
        element: 'Hỏa',
        level: 100,
        star: 10,
        enchantGrade: 'S',
        atk: 98420,
        def: 51200,
        spd: 49850,
        maxHp: 1862667,
        finalHp: 1452880,
        equipment: vampEquip,
        domainLoadout: { domain: vampDom, sense: vampSense, realm: vampRealm },
      },
      defender: {
        id: '1002',
        name: 'Thánh Sứ Sơ Nguyên',
        userLevel: 100,
        petName: 'Sơ Nguyên - Hỗn Độn Sáng Thế Sứ',
        petType: 'hon_don_so_nguyen_angel',
        petRarity: 'Tối Thượng Hồn Nguyên',
        isEvolved: true,
        isHonNguyen: true,
        element: 'Hỗn Độn',
        level: 100,
        star: 10,
        enchantGrade: 'S',
        atk: 92180,
        def: 66400,
        spd: 76800,
        maxHp: 1920000,
        finalHp: 1190400,
        equipment: { weapon: angelWeapon, gem: angelGem, soul: angelSoul },
        domainLoadout: {},
      },
    },
  }, {
    format: 'png',
    frame: {
      isFinal: false,
      currentTurn: 6,
      totalTurns: 12,
      attackerHp: 1601893,
      defenderHp: 1382400,
      turnLabel: 'Huyết Thuế Phệ Dưỡng • Mode Shock',
    },
  });

  assert.ok(Buffer.isBuffer(battleBuf) && battleBuf.length > 10000, '/battle PNG must be non-empty');
  assert.ok(battleBuf.subarray(0, 8).equals(PNG_SIG), '/battle must have valid PNG header');
  fs.writeFileSync(path.join(PROOF_DIR, 'v31_proof_battle_vampire_vs_angel.png'), battleBuf);

  // Pixel-level Phương án A HP bar check on /battle: Left Vampire = Crimson, Right Angel = Champagne Gold (not neon pink!)
  {
    const img = await loadImage(battleBuf);
    const c = createCanvas(img.width, img.height);
    const cx = c.getContext('2d');
    cx.drawImage(img, 0, 0);
    const sx = img.width / 1000;
    const sy = img.height / 500;
    // Left Vampire HP bar fill (logical x=80, y=306)
    const lv = cx.getImageData(Math.round(80 * sx), Math.round(306 * sy), 1, 1).data;
    assert.ok(lv[0] > 110 && lv[0] > lv[1] * 2 && lv[0] > lv[2] * 2, `Vampire HP bar must be Crimson, got rgb(${lv[0]},${lv[1]},${lv[2]})`);
    // Right Angel HP bar fill (logical x=676, y=306)
    const ra = cx.getImageData(Math.round(676 * sx), Math.round(306 * sy), 1, 1).data;
    assert.ok(ra[0] > 120 && ra[1] > 90 && ra[1] > ra[2] + 15, `Angel HP bar must be Champagne Gold (not pink), got rgb(${ra[0]},${ra[1]},${ra[2]})`);
  }

  // 3. teamBattleRenderer (1v1 / 3v3 with HN Vampire & Angel)
  const teamBuf = await renderTeamBattleCard({
    mode: 'pvp',
    winnerSide: 'attackers',
    attackers: [
      {
        id: '1001',
        name: 'Huyết Chủ Vampire',
        isLeader: true,
        petType: 'xich_hong_cong_chua_vampire',
        petName: 'Tinh Huyết - Xích Hồng Đế Cơ',
        element: 'Hỏa',
        level: 100,
        star: 10,
        isEvolved: true,
        isHonNguyen: true,
        enchantGrade: 'S',
        atk: 98420,
        def: 51200,
        spd: 49850,
        currentHp: 1500000,
        maxHp: 1862667,
        equipment: vampEquip,
      },
    ],
    defenders: [
      {
        id: '1002',
        name: 'Thánh Sứ Sơ Nguyên',
        isLeader: true,
        petType: 'hon_don_so_nguyen_angel',
        petName: 'Sơ Nguyên - Hỗn Độn Sáng Thế Sứ',
        element: 'Hỗn Độn',
        level: 100,
        star: 10,
        isEvolved: true,
        isHonNguyen: true,
        enchantGrade: 'S',
        atk: 92180,
        def: 66400,
        spd: 76800,
        currentHp: 900000,
        maxHp: 1920000,
        equipment: { weapon: angelWeapon, gem: angelGem, soul: angelSoul },
      },
    ],
  }, { format: 'png' });
  assert.ok(Buffer.isBuffer(teamBuf) && teamBuf.length > 10000, 'teamBattleRenderer must render cleanly');

  // 4. teamTowerLineupRenderer
  const towerBuf = await renderTeamTowerLineupCard({
    userId: '1001',
    username: 'Huyết Chủ',
    current_floor: 280,
    max_floor: 300,
    domain: vampDom,
    sense: vampSense,
    realm: vampRealm,
    slots: [
      {
        pet: {
          pet_type: 'xich_hong_cong_chua_vampire',
          pet_name: 'Tinh Huyết - Xích Hồng Đế Cơ',
          element: 'Hỏa',
          level: 100,
          star: 10,
          is_evolved: true,
          is_hon_nguyen: true,
          enchant_grade: 'S',
          power_score: 1862450,
        },
        weapon: vampEquip.weapon,
        gem: vampEquip.gem,
        soul: vampEquip.soul,
      },
      {
        pet: {
          pet_type: 'hon_don_so_nguyen_angel',
          pet_name: 'Sơ Nguyên - Hỗn Độn Sáng Thế Sứ',
          element: 'Hỗn Độn',
          level: 100,
          star: 10,
          is_evolved: true,
          is_hon_nguyen: true,
          enchant_grade: 'S',
          power_score: 2418680,
        },
        weapon: angelWeapon,
        gem: angelGem,
        soul: angelSoul,
      },
    ],
  });
  assert.ok(Buffer.isBuffer(towerBuf) && towerBuf.length > 5000, 'teamTowerLineupRenderer must render cleanly');

  // 5. tournamentDeckRenderer
  const tournBuf = await renderTournamentDeckCard({
    current_stage: 5,
    next_stage: 6,
    choices: [
      {
        card_id: 'hn:xich_hong_cong_chua_vampire',
        title: 'Thức Tỉnh Hồn Nguyên Vampire',
        description: 'Khai mở Huyết Vực Cứu Cực Đỏ Huyết Ngọc.',
        effect: { kind: 'ascend_hon_nguyen_pet', target_pet_type: 'xich_hong_cong_chua_vampire' },
      },
      {
        card_id: 'sigdom:sig_domain_cong_chua',
        title: 'Thức Tỉnh Huyết Vực Dạng 3',
        description: 'Nâng cấp Huyết Vực lên Dạng 3 Cứu Cực.',
        effect: { kind: 'awaken_signature_domain', slot: 'domain', entity_id: 'sig_domain_cong_chua', next_stage: 3 },
      },
      {
        card_id: 'sig:sig_weapon_hon_don_so_nguyen_angel',
        title: 'Thức Tỉnh Trấn Bảo Angel',
        description: 'Bạch Kim Champagne Cứu Cực.',
        effect: { kind: 'awaken_signature', item_id: 'sig_weapon_hon_don_so_nguyen_angel', next_stage: 3 },
      },
    ],
  }, { format: 'png' });
  assert.ok(Buffer.isBuffer(tournBuf) && tournBuf.length > 5000, 'tournamentDeckRenderer must render cleanly');

  // 6. wikiRenderer (Item Card + Pet Card)
  const fuyumiSig = V26_FUYUMI_SIGNATURE_RELICS[0];
  const wikiItemBuf = await renderWikiItemCard({
    ...fuyumiSig,
    signature_stage: 3,
    signature_refine: 5,
  }, { format: 'png' });
  assert.ok(Buffer.isBuffer(wikiItemBuf) && wikiItemBuf.length > 5000, 'wikiRenderer item card must render cleanly');

  const wikiPetBuf = await renderWikiPetCard({
    ...vampSpec,
    is_evolved: true,
    is_hon_nguyen: true,
    requested_form: 'hn',
  }, { format: 'png' });
  assert.ok(Buffer.isBuffer(wikiPetBuf) && wikiPetBuf.length > 5000, 'wikiRenderer pet card must render cleanly');
});
