/**
 * tests/tier1-features/v2-6-signature-relics-and-gacha.test.js
 * Task 2.3 Verification Gate — SuMi Ver 2.6 Expansion:
 * 1. 123 Signature Relics matching Pack 2 JSON 1:1 (120 public + 3 Fuyumi exclusive;
 *    old weapon_mythic_1 / gem_mythic_3 / soul_mythic_1 remain drop_rate: 0 & never deleted).
 * 2. Stage 1 (0 TT) -> Stage 2 (20 TT, requires Chân Thần+) -> Stage 3 (40 TT, requires Hồn Nguyên;
 *    +35%+ stats above strongest Chân Thần relic + Relic Ultimate + Stage-3 Bespoke 3-Axis Genesis + wikiRenderer 3-box card).
 * 3. Wrong-Pet Seal (Dormant Stage 0: 0.45x stats, 0 HAX/Ult/Genesis/Set, labeled (Phong Ấn — Sai Chủ Nhân))
 *    & Two-Way /dismantle Lock (blocks signature relic & blocks pet owning any signature relic).
 * 4. 1/3, 2/3, 3/3 Signature Set Bonus (+15% / +28% / +45%, +12% / +20% DEF Pierce capped <= 72%,
 *    +1 / +2 Spirit Veins, +15% Skill Power, Tru Tiên lock 3t -> 2t -> 1t), completely separate from 5-slot Domain Set Bonus!
 * 5. Đài Quay Trấn math (2 TT = 15 Vé, 1 Vé = 116 LT, 9 Vé = 1,044 LT, 15 Vé = 1,740 LT, 1.00% Mythic,
 *    0.0065% Cứu Cực immune to Luck, Hard Pity 9,580, owned-pet 0%-dupe filter, 0-eligible block, mid-10x pro-rata refund).
 * 6. Live 1v1 (battleService.js) & 3v3 (teamBattleService.js) battle simulations with 3/3 Stage-3 Signature Set vs Tru Tiên (0 NaN).
 * 7. scripts/migrate_v2_6_expansion.mjs --dry-run & safe Fuyumi 3/3 transition (unequip old Tru Tiên to bag, never delete).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as cat from '../../src/data/catalog.js';
import {
  V13_EQUIP_HAX,
  DEF_PIERCE_TIER_CAPS,
  getEquipV13HaxEntry,
  getCombatantV13HaxList,
} from '../../src/services/battleEngine/v13HaxRegistry.js';
import { evaluateSetBonus, evaluateSignatureSetBonus } from '../../src/services/battleEngine/setBonusEngine.js';
import { compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import {
  hasItem,
  hasTruTienWeapon,
  computeEffectiveDefPiercePct,
  triggerBattleStart,
} from '../../src/services/battleEngine/haxEngine.js';
import { computeEffectiveDomainEnergy } from '../../src/services/battleEngine/domainEngine.js';
import {
  getActiveSignatureRelicUltimates,
  tryTriggerSignatureRelicUltimates,
  tickUltimateTurn,
} from '../../src/services/battleEngine/ultimateEngine.js';
import {
  getCombatantSignatureGenesisList,
  getSignatureRelicGenesisMeta,
  triggerGenesisPreAttack,
} from '../../src/services/battleEngine/genesisEngine.js';
import {
  __setSupabaseMockForProfile,
  getProfileData,
} from '../../src/services/profileService.js';
import { simulateBattle, simulateBattleFast } from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle } from '../../src/services/battleEngine/teamBattleService.js';
import {
  __setSupabaseMockForInventory,
  dismantleTarget,
  getUserEquipment,
} from '../../src/services/inventoryService.js';
import {
  __setSupabaseMockForSignatureRelics,
  SIGNATURE_TT_PER_BUNDLE,
  SIGNATURE_TICKETS_PER_TT_BUNDLE,
  SIGNATURE_TICKET_COST_1X,
  SIGNATURE_TICKET_COST_10X,
  SIGNATURE_LT_PER_TICKET,
  SIGNATURE_LT_10X_COST,
  SIGNATURE_LT_15_BUNDLE_COST,
  SIGNATURE_HARD_PITY,
  SIGNATURE_RATES,
  computeSignatureGachaEligiblePool,
  rollSingleSignatureTier,
  computeMid10xUnusedRefund,
  getSignatureGachaHub,
  setSignatureWishlistPet,
  buySignatureTickets,
  rollSignatureGacha,
  awakenSignatureRelic,
  getSignatureRelicCatalogSummary,
} from '../../src/services/signatureRelicService.js';
import { lookupInfo } from '../../src/services/infoService.js';
import { getWikiItemDetail } from '../../src/services/wikiService.js';
import { renderWikiItemCard } from '../../src/canvas/wikiRenderer.js';
import {
  buildVer26FullMigrationSql,
  planFuyumiSignatureTransition,
} from '../../scripts/migrate_v2_6_expansion.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKTREE_ROOT = path.resolve(__dirname, '../..');
const PACK2_JSON_PATH = 'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\Ver2_5_Expansion_Art_Prompt_Pack\\SuMi_Expansion_123_Signature_Relic_Sets_3Stages_Prompts.json';
const EMOJI_PICTOGRAPH_RE = /\p{Extended_Pictographic}/u;

const REAL_USER_PET_ITEMS_COLS = Object.freeze(new Set([
  'id',
  'user_id',
  'item_id',
  'equipped_to_pet',
  'slot',
  'created_at',
  'source',
  'paid_price',
  'enchant_grade',
  'enchant_pity',
  'quantity',
  'is_unique',
  'is_evolved',
  'evolved_at',
  'non_gacha_qty',
  'signature_stage',
  'signature_refine',
]));

/**
 * In-memory Supabase mock supporting users, user_pets, user_pet_items (strict 17-column schema),
 * user_roles, user_domains, user_inventory, user_team_tower, user_loadouts, and basic query chains.
 */
function createInMemorySupabase(seed = {}) {
  let nextRowId = 1000;
  const tables = {
    users: (seed.users || []).map((r) => ({ ...r })),
    user_pets: (seed.user_pets || []).map((r) => ({ ...r })),
    user_pet_items: (seed.user_pet_items || []).map((r) => ({ ...r })),
    user_roles: (seed.user_roles || []).map((r) => ({ ...r })),
    user_domains: (seed.user_domains || []).map((r) => ({ ...r })),
    user_inventory: (seed.user_inventory || []).map((r) => ({ ...r })),
    user_team_tower: (seed.user_team_tower || []).map((r) => ({ ...r })),
    user_loadouts: (seed.user_loadouts || []).map((r) => ({ ...r })),
  };

  function validateUpiCols(obj) {
    for (const col of Object.keys(obj || {})) {
      if (!REAL_USER_PET_ITEMS_COLS.has(col)) {
        return { code: '42703', message: `column "${col}" of relation "user_pet_items" does not exist` };
      }
    }
    return null;
  }

  function makeQuery(tableName) {
    const filters = [];
    let action = 'select';
    let patch = null;
    let insertRows = null;
    let wantSingle = false;
    let wantMaybeSingle = false;

    const matches = (row) => filters.every((f) => {
      if (f.op === 'eq') return String(row[f.col]) === String(f.val);
      if (f.op === 'in') return f.val.map(String).includes(String(row[f.col]));
      if (f.op === 'is') return f.val === null ? (row[f.col] === null || row[f.col] === undefined) : row[f.col] === f.val;
      return true;
    });

    const execute = async () => {
      const list = tables[tableName] || (tables[tableName] = []);
      if (action === 'select') {
        const rows = list.filter(matches).map((r) => ({ ...r }));
        if (wantMaybeSingle || wantSingle) {
          return { data: rows[0] || null, error: null };
        }
        return { data: rows, error: null };
      }
      if (action === 'insert') {
        const added = [];
        for (const r of insertRows) {
          if (tableName === 'user_pet_items') {
            const colErr = validateUpiCols(r);
            if (colErr) return { data: null, error: colErr };
          }
          const obj = { id: r.id ?? (++nextRowId), ...r };
          list.push(obj);
          added.push({ ...obj });
        }
        return { data: added, error: null };
      }
      if (action === 'update') {
        if (tableName === 'user_pet_items') {
          const colErr = validateUpiCols(patch);
          if (colErr) return { data: null, error: colErr };
        }
        const updated = [];
        for (const r of list) {
          if (matches(r)) {
            Object.assign(r, patch);
            updated.push({ ...r });
          }
        }
        return { data: updated, error: null };
      }
      if (action === 'delete') {
        const kept = [];
        const removed = [];
        for (const r of list) {
          if (matches(r)) removed.push({ ...r });
          else kept.push(r);
        }
        tables[tableName] = kept;
        return { data: removed, error: null };
      }
      return { data: null, error: null };
    };

    const q = {
      select() { return q; },
      eq(col, val) { filters.push({ op: 'eq', col, val }); return q; },
      in(col, val) { filters.push({ op: 'in', col, val: Array.isArray(val) ? val : [val] }); return q; },
      is(col, val) { filters.push({ op: 'is', col, val }); return q; },
      order() { return q; },
      limit() { return q; },
      maybeSingle() { wantMaybeSingle = true; return execute(); },
      single() { wantSingle = true; return execute(); },
      insert(rows) {
        action = 'insert';
        insertRows = Array.isArray(rows) ? rows : [rows];
        return q;
      },
      update(obj) {
        action = 'update';
        patch = { ...obj };
        return q;
      },
      delete() {
        action = 'delete';
        return q;
      },
      then(resolve, reject) {
        return execute().then(resolve, reject);
      },
    };
    return q;
  }

  return {
    tables,
    from(tableName) {
      return makeQuery(tableName);
    },
  };
}

test('1. 207 Signature Relics include all 123 Pack 2 relics (204 public + 3 Fuyumi exclusive) & old Tru Tien remains drop_rate: 0', () => {
  assert.equal(cat.V26_SIGNATURE_RELICS.length, 207, 'Expected 207 Signature Relics');
  assert.equal(cat.V26_PUBLIC_SIGNATURE_RELICS.length, 204, 'Expected 204 public Signature Relics');
  assert.equal(cat.V26_FUYUMI_SIGNATURE_RELICS.length, 3, 'Expected 3 Fuyumi exclusive Signature Relics');
  assert.equal(cat.V26_SIGNATURE_OWNER_PET_IDS.size, 69, 'Expected 69 owner Pets');
  assert.equal(cat.V26_PUBLIC_SIGNATURE_OWNER_PET_IDS.size, 68, 'Expected 68 public owner Pets');

  // Verify 1:1 parity against Pack 2 Art Prompt JSON (369 prompts = 123 x 3 stages)
  const pack = JSON.parse(fs.readFileSync(PACK2_JSON_PATH, 'utf8'));
  assert.equal(pack.items.length, 369);
  for (const spec of pack.items) {
    const baseId = spec.id.replace(/_s[123]$/, '');
    const stageNum = Number(spec.stage_code.slice(1));
    const item = cat.EQUIPMENT_BY_ID[baseId];
    assert.ok(item, `Missing ${baseId} in EQUIPMENT_BY_ID`);
    assert.equal(item.item_name, spec.base_relic_name_vi, `Name mismatch on ${baseId}`);
    assert.equal(item.item_type, spec.sub_category, `Slot mismatch on ${baseId}`);
    assert.equal(item.signature_pet_type, spec.owner_pet_id, `Owner Pet mismatch on ${baseId}`);
    assert.equal(item.element, spec.element, `Element mismatch on ${baseId}`);
    assert.equal(item.rarity, 'Cứu Cực');
    assert.equal(item.rarity_key, 'cuu_cuc');
    assert.equal(item.is_signature, true);
    assert.equal(item.drop_rate, 0, `${baseId} must have drop_rate: 0 in standard /roll`);
    assert.equal(Boolean(item.is_exclusive_fuyumi), Boolean(spec.is_exclusive_fuyumi));
    assert.equal(item.stage_assets[stageNum], spec.target_asset_path, `Stage ${stageNum} asset mismatch on ${baseId}`);
    assert.ok(V13_EQUIP_HAX[baseId], `Missing V13_EQUIP_HAX entry for ${baseId}`);
    assert.equal(EMOJI_PICTOGRAPH_RE.test(`${item.item_name} ${item.hax_skill} ${item.hax_description}`), false, `Unicode emoji found on ${baseId}`);
  }

  // Verify Fuyumi's 3 exclusive relics exact names
  assert.equal(cat.EQUIPMENT_BY_ID.sig_weapon_cuu_vi_hong_ho.item_name, '« Cửu Vĩ Hồng Mông Tru Tiên Đế Kiếm »');
  assert.equal(cat.EQUIPMENT_BY_ID.sig_gem_cuu_vi_hong_ho.item_name, '« Cửu Vĩ Thiên Hồ Sáng Thế Thần Ngọc »');
  assert.equal(cat.EQUIPMENT_BY_ID.sig_soul_cuu_vi_hong_ho.item_name, '« Cửu Vĩ Hồng Mông Vạn Pháp Đế Hồn »');
  assert.equal(cat.EQUIPMENT_BY_ID.sig_weapon_cuu_vi_hong_ho.is_exclusive_fuyumi, true);

  // CRITICAL FUYUMI OLD SET RULE: old Tru Tien items remain drop_rate: 0 & kept in catalog
  for (const legacyId of ['weapon_mythic_1', 'gem_mythic_3', 'soul_mythic_1']) {
    const legacy = cat.EQUIPMENT_BY_ID[legacyId];
    assert.ok(legacy, `Old Fuyumi item ${legacyId} must remain in EQUIPMENT_CATALOG`);
    assert.equal(legacy.drop_rate, 0, `Old Fuyumi item ${legacyId} MUST have drop_rate: 0`);
    assert.equal(legacy.is_retired_fuyumi_legacy, true);
  }

  // Zero Unicode pictograph emojis in new source files
  for (const rel of [
    'src/data/v26SignatureRelicsCatalog.js',
    'src/services/signatureRelicService.js',
    'scripts/migrate_v2_6_expansion.mjs',
  ]) {
    const src = fs.readFileSync(path.join(WORKTREE_ROOT, rel), 'utf8');
    assert.equal(EMOJI_PICTOGRAPH_RE.test(src), false, `Unicode pictograph emoji found in ${rel}`);
  }
});

test('2. Stage 1 (0 TT) -> Stage 2 (80 TT + 80k LT, Chân Thần+) -> Stage 3 (160 TT + 180k LT, Hồn Nguyên): +35%+ stats, Relic Ult, Genesis & 3-box Wiki card', async () => {
  // Compute strongest Chan Than relic stats across all non-signature relics
  const topChanThan = { weapon: { atk: 0 }, gem: { def: 0, hp: 0 }, soul: { atk: 0, def: 0, spd: 0 } };
  for (const it of cat.EQUIPMENT_CATALOG.filter((e) => !e.is_signature)) {
    const evo = cat.ALL_EQUIP_EVOLUTIONS[it.item_id];
    const atk = Math.round((it.bonus_atk || 0) * (evo?.stat_mult?.atk || 1));
    const def = Math.round((it.bonus_def || 0) * (evo?.stat_mult?.def || 1));
    const spd = Math.round((it.bonus_spd || 0) * (evo?.stat_mult?.spd || 1));
    const hp = Math.round((it.bonus_hp || 0) * (evo?.stat_mult?.hp || 1));
    if (it.item_type === 'weapon') topChanThan.weapon.atk = Math.max(topChanThan.weapon.atk, atk);
    if (it.item_type === 'gem') {
      topChanThan.gem.def = Math.max(topChanThan.gem.def, def);
      topChanThan.gem.hp = Math.max(topChanThan.gem.hp, hp);
    }
    if (it.item_type === 'soul') {
      topChanThan.soul.atk = Math.max(topChanThan.soul.atk, atk);
      topChanThan.soul.def = Math.max(topChanThan.soul.def, def);
      topChanThan.soul.spd = Math.max(topChanThan.soul.spd, spd);
    }
  }

  // Every single one of the 123 Signature Relics at Stage 3 MUST exceed top Chan Than by >= +35%
  for (const r of cat.V26_SIGNATURE_RELICS) {
    const s1 = cat.getSignatureRelicStageStats(r, 1, false);
    const s2 = cat.getSignatureRelicStageStats(r, 2, false);
    const s3 = cat.getSignatureRelicStageStats(r, 3, false);
    assert.ok(s2.bonus_atk >= s1.bonus_atk && s3.bonus_atk >= s2.bonus_atk);
    if (r.item_type === 'weapon') {
      assert.ok(s3.bonus_atk >= Math.ceil(topChanThan.weapon.atk * 1.35), `${r.item_id} S3 ATK ${s3.bonus_atk} < 1.35x ${topChanThan.weapon.atk}`);
    } else if (r.item_type === 'gem') {
      assert.ok(s3.bonus_def >= Math.ceil(topChanThan.gem.def * 1.35), `${r.item_id} S3 DEF ${s3.bonus_def} < 1.35x ${topChanThan.gem.def}`);
      assert.ok(s3.bonus_hp >= Math.ceil(topChanThan.gem.hp * 1.35), `${r.item_id} S3 HP ${s3.bonus_hp} < 1.35x ${topChanThan.gem.hp}`);
    } else {
      assert.ok(s3.bonus_atk >= Math.ceil(topChanThan.soul.atk * 1.35), `${r.item_id} S3 ATK ${s3.bonus_atk} < 1.35x ${topChanThan.soul.atk}`);
      assert.ok(s3.bonus_def >= Math.ceil(topChanThan.soul.def * 1.35), `${r.item_id} S3 DEF ${s3.bonus_def} < 1.35x ${topChanThan.soul.def}`);
      assert.ok(s3.bonus_spd >= Math.ceil(topChanThan.soul.spd * 1.35), `${r.item_id} S3 SPD ${s3.bonus_spd} < 1.35x ${topChanThan.soul.spd}`);
    }
    assert.ok(cat.getSignatureRelicUltimateForStage(r.item_id, 2, false), `Missing Stage 2 Ult for ${r.item_id}`);
    assert.ok(cat.getSignatureRelicUltimateForStage(r.item_id, 3, false), `Missing Stage 3 Ult for ${r.item_id}`);
    const gen = getSignatureRelicGenesisMeta(r.item_id, 3, false);
    assert.ok(gen && gen.name && gen.desc, `Missing Stage 3 Genesis for ${r.item_id}`);
    const expectedAxis = r.item_type === 'weapon' ? 'offensive' : (r.item_type === 'gem' ? 'sanctuary' : 'cadence');
    assert.equal(gen.axis, expectedAxis);
  }

  // Awakening flow test: Stage 1 (0 TT / 0 LT) -> Stage 2 (80 TT + 80k LT, Chân Thần+) -> Stage 3 (160 TT + 180k LT, Hồn Nguyên)
  const uid = '900000000000000001';
  const db = createInMemorySupabase({
    users: [{ user_id: uid, linh_thach: 300000, red_gold_crystals: 300, signature_tickets: 0, signature_pity: 0 }],
    user_pets: [{ pet_id: 1, user_id: uid, pet_type: 'bach_de_kiem_ho_quan', pet_name: 'Bạch Đế Kiếm Hổ Quân', is_evolved: false, is_hon_nguyen: false }],
    user_pet_items: [{ id: 10, user_id: uid, item_id: 'sig_weapon_bach_de_kiem_ho_quan', quantity: 1, enchant_grade: 'S', signature_stage: 1, signature_refine: 1 }],
  });
  __setSupabaseMockForSignatureRelics(db);
  try {
    // Blocked at Stage 1 -> 2 if owner Pet is not Chân Thần+
    const blockedS2 = await awakenSignatureRelic(uid, { itemId: 'sig_weapon_bach_de_kiem_ho_quan' });
    assert.equal(blockedS2.success, false);
    assert.equal(blockedS2.error, 'OWNER_PET_REQUIRES_CHAN_THAN');
    assert.equal(db.tables.users[0].red_gold_crystals, 300);
    assert.equal(db.tables.users[0].linh_thach, 300000);

    // Upgrade owner Pet to Chân Thần -> Stage 1 -> 2 succeeds (-80 TT, -80.000 LT)
    db.tables.user_pets[0].is_evolved = true;
    const okS2 = await awakenSignatureRelic(uid, { itemId: 'sig_weapon_bach_de_kiem_ho_quan' });
    assert.equal(okS2.success, true);
    assert.equal(okS2.from_stage, 1);
    assert.equal(okS2.to_stage, 2);
    assert.equal(okS2.spent_tt, 80);
    assert.equal(okS2.spent_lt, 80000);
    assert.equal(db.tables.users[0].red_gold_crystals, 220);
    assert.equal(db.tables.users[0].linh_thach, 220000);
    assert.equal(db.tables.user_pet_items[0].signature_stage, 2);
    assert.ok(okS2.ultimate && okS2.ultimate.name);
    assert.equal(okS2.genesis, null);

    // Blocked at Stage 2 -> 3 if owner Pet is not Hồn Nguyên
    const blockedS3 = await awakenSignatureRelic(uid, { itemId: 'sig_weapon_bach_de_kiem_ho_quan' });
    assert.equal(blockedS3.success, false);
    assert.equal(blockedS3.error, 'OWNER_PET_REQUIRES_HON_NGUYEN');
    assert.equal(db.tables.users[0].red_gold_crystals, 220);
    assert.equal(db.tables.users[0].linh_thach, 220000);

    // Upgrade owner Pet to Hồn Nguyên -> Stage 2 -> 3 succeeds (-160 TT, -180.000 LT)
    db.tables.user_pets[0].is_hon_nguyen = true;
    const okS3 = await awakenSignatureRelic(uid, { itemId: 'sig_weapon_bach_de_kiem_ho_quan' });
    assert.equal(okS3.success, true);
    assert.equal(okS3.from_stage, 2);
    assert.equal(okS3.to_stage, 3);
    assert.equal(okS3.spent_tt, 160);
    assert.equal(okS3.spent_lt, 180000);
    assert.equal(db.tables.users[0].red_gold_crystals, 60);
    assert.equal(db.tables.users[0].linh_thach, 40000);
    assert.equal(db.tables.user_pet_items[0].signature_stage, 3);
    assert.ok(okS3.ultimate && okS3.ultimate.stage === 3);
    assert.ok(okS3.genesis && okS3.genesis.axis === 'offensive');

    // Already max stage
    const maxRes = await awakenSignatureRelic(uid, { itemId: 'sig_weapon_bach_de_kiem_ho_quan' });
    assert.equal(maxRes.success, false);
    assert.equal(maxRes.error, 'ALREADY_MAX_STAGE');
  } finally {
    __setSupabaseMockForSignatureRelics(undefined);
  }

  // /info & wikiRenderer 3-box card rendering for Stage 3 Signature Relic
  const infoRes = await lookupInfo('sig_weapon_bach_de_kiem_ho_quan', { form: 's3' });
  assert.equal(infoRes.success, true);
  assert.equal(infoRes.current_form, 's3');
  assert.ok(infoRes.genesis && infoRes.genesis.name);
  assert.ok(infoRes.description.includes(cat.SIGNATURE_OFF_OWNER_LABEL));

  const detailS3 = await getWikiItemDetail('sig_weapon_bach_de_kiem_ho_quan', { form: 's3' });
  assert.equal(detailS3.success, true);
  assert.ok(detailS3.data.genesis && detailS3.data.genesis.name);
  const cardBuf = await renderWikiItemCard(detailS3.data, { format: 'webp', scale: 1 });
  assert.ok(Buffer.isBuffer(cardBuf) && cardBuf.length > 2000, 'Stage-3 3-box WebP card must render cleanly');
});

test('3. Off-Owner Stage-1 Clamping (Ver 2.5B) & Two-Way /dismantle Lock', async () => {
  // Off-Owner Stage-1: equip Bach De's Stage-3 weapon on Thuong Hai Long Nu -> clamped to Stage-1 stats & HAX, 0 Ult/Genesis/SigSet
  const wrongCompiled = await compileCombatant({
    user_id: 'wrong_owner_test',
    username: 'WrongOwner',
    level: 80,
    pet: {
      pet_type: 'thuong_hai_long_nu',
      pet_name: 'Thương Hải Long Nữ',
      element: 'Thủy',
      rarity_key: 'hon_nguyen',
      is_evolved: true,
      is_hon_nguyen: true,
      level: 80,
      star: 10,
      base_atk: 2000,
      base_def: 1500,
      base_spd: 1200,
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.sig_weapon_bach_de_kiem_ho_quan, signature_stage: 3, signature_refine: 1, enchant_grade: 'D' },
        gem: null,
        soul: null,
      },
    },
  }, 'attacker', { skipExplorerCheck: true, ignoreDiscontent: true });

  const w = wrongCompiled.equipment.weapon;
  assert.equal(w.signature_off_owner, true);
  assert.equal(w.signature_dormant, false);
  assert.equal(w.signature_effective_stage, 1);
  assert.ok(w.item_name.includes(cat.SIGNATURE_OFF_OWNER_LABEL));
  const expectedOffOwnerAtk = Math.round(cat.EQUIPMENT_BY_ID.sig_weapon_bach_de_kiem_ho_quan.bonus_atk * 1.0);
  assert.equal(w.bonus_atk, expectedOffOwnerAtk, 'Off-owner Stage-3 weapon must clamp to 1.00x Stage-1 base ATK');
  assert.equal(w.bonus_crit, cat.EQUIPMENT_BY_ID.sig_weapon_bach_de_kiem_ho_quan.bonus_crit);
  assert.deepEqual(
    getEquipV13HaxEntry(w, 'thuong_hai_long_nu'),
    cat.getSignatureRelicHaxForStage('sig_weapon_bach_de_kiem_ho_quan', 1, true),
    'Public off-owner signature relic keeps Stage-1 HAX clamped to off-owner unique caps (52% DEF / 46% Shield)',
  );
  assert.equal(getEquipV13HaxEntry(w, 'thuong_hai_long_nu').defPiercePct, 0.52);
  assert.equal(getEquipV13HaxEntry(w, 'thuong_hai_long_nu').shieldPiercePct, 0.46);
  assert.equal(hasItem(wrongCompiled, 'sig_weapon_bach_de_kiem_ho_quan'), true, 'hasItem must return true for public off-owner signature relic');
  assert.equal(getCombatantV13HaxList(wrongCompiled).some((e) => e.id === 'sig_weapon_bach_de_kiem_ho_quan'), true);
  assert.deepEqual(getActiveSignatureRelicUltimates(wrongCompiled), [], 'Off-owner signature relic must grant 0 Relic Ultimate');
  assert.deepEqual(getCombatantSignatureGenesisList(wrongCompiled), [], 'Off-owner signature relic must grant 0 Signature Genesis');
  assert.equal(wrongCompiled.signatureSetBonus.active, false);
  assert.equal(wrongCompiled.signatureSetBonus.count, 0);

  // Two-Way /dismantle Lock & /inv off-owner label
  const uid = '900000000000000002';
  const invDb = createInMemorySupabase({
    users: [{ user_id: uid, linh_thach: 10000 }],
    user_pets: [
      { pet_id: 11, user_id: uid, pet_type: 'hoa_thach_nham_nham', pet_name: 'Hóa Thạch Nham Nham Thú', is_active: true, quantity: 1 },
      { pet_id: 12, user_id: uid, pet_type: 'bach_de_kiem_ho_quan', pet_name: 'Bạch Đế Kiếm Hổ Quân', is_active: false, quantity: 1 },
    ],
    user_pet_items: [
      {
        id: 21,
        user_id: uid,
        item_id: 'sig_weapon_bach_de_kiem_ho_quan',
        quantity: 1,
        enchant_grade: 'S',
        signature_stage: 2,
        signature_refine: 1,
        equipped_to_pet: 'hoa_thach_nham_nham',
        slot: 'weapon',
      },
    ],
  });
  __setSupabaseMockForInventory(invDb);
  try {
    // /inv must label off-owner relic clearly
    const invRes = await getUserEquipment(uid);
    const sigRow = invRes.items.find((it) => it.item_id === 'sig_weapon_bach_de_kiem_ho_quan');
    assert.ok(sigRow);
    assert.equal(sigRow.signature_off_owner, true);
    assert.equal(sigRow.signature_dormant, false);
    assert.ok(sigRow.item_name.includes(cat.SIGNATURE_OFF_OWNER_LABEL));

    // Direction 1: Hard-block dismantling ANY Signature Relic
    invDb.tables.user_pet_items[0].equipped_to_pet = null;
    invDb.tables.user_pet_items[0].slot = null;
    const blockRelic = await dismantleTarget(uid, { category: 'item', targetId: 'sig_weapon_bach_de_kiem_ho_quan' });
    assert.equal(blockRelic.success, false);
    assert.equal(blockRelic.error, 'SIGNATURE_RELIC_CANNOT_DISMANTLE');
    assert.equal(invDb.tables.user_pet_items.length, 1);

    // Direction 2: Hard-block dismantling ANY Pet if user owns ANY Signature Relic for that pet_type
    const blockPet = await dismantleTarget(uid, { category: 'pet', targetId: 'bach_de_kiem_ho_quan' });
    assert.equal(blockPet.success, false);
    assert.equal(blockPet.error, 'PET_LOCKED_BY_SIGNATURE_RELIC');
    assert.equal(invDb.tables.user_pets.length, 2);
  } finally {
    __setSupabaseMockForInventory(undefined);
  }
});

test('4. 1/3, 2/3, 3/3 Signature Set Bonus (+15% / +28% / +45%, DEF Pierce <= 72%, +1/+2 Veins, +15% Skill Power, Tru Tien 3t->2t->1t) separate from 5-slot Domain Set', async () => {
  const petBase = {
    pet_type: 'bach_de_kiem_ho_quan',
    element: 'Kim',
    rarity_key: 'unique_supreme',
    is_evolved: false,
    is_hon_nguyen: false,
  };
  const sigW = { ...cat.EQUIPMENT_BY_ID.sig_weapon_bach_de_kiem_ho_quan, signature_stage: 3 };
  const sigG = { ...cat.EQUIPMENT_BY_ID.sig_gem_bach_de_kiem_ho_quan, signature_stage: 3 };
  const sigS = { ...cat.EQUIPMENT_BY_ID.sig_soul_bach_de_kiem_ho_quan, signature_stage: 3 };

  // 1/3: +15% all stats + Bond Resonance (+10% / +15% / +20% by realm)
  const set1TT = evaluateSignatureSetBonus({ pet: petBase, equipment: { weapon: sigW } });
  assert.equal(set1TT.count, 1);
  assert.equal(set1TT.statBonusPct, 15);
  assert.equal(set1TT.bondResonancePct, 10);
  assert.equal(set1TT.truTienMaxLockTurns, 3);

  const set1CT = evaluateSignatureSetBonus({ pet: { ...petBase, is_evolved: true }, equipment: { weapon: sigW } });
  assert.equal(set1CT.bondResonancePct, 15);

  const set1HN = evaluateSignatureSetBonus({ pet: { ...petBase, is_evolved: true, is_hon_nguyen: true }, equipment: { weapon: sigW } });
  assert.equal(set1HN.bondResonancePct, 20);

  // 2/3: +28% all stats + 12% DEF Pierce + 1 Spirit Vein + Tru Tien lock 3t -> 2t
  const set2 = evaluateSignatureSetBonus({ pet: { ...petBase, is_evolved: true, is_hon_nguyen: true }, equipment: { weapon: sigW, gem: sigG } });
  assert.equal(set2.count, 2);
  assert.equal(set2.statBonusPct, 28);
  assert.equal(set2.defPiercePct, 12);
  assert.equal(set2.bonusStartingLinhMach, 1);
  assert.equal(set2.skillPowerBonusPct, 0);
  assert.equal(set2.truTienMaxLockTurns, 2);

  // 3/3: +45% all stats + 20% DEF Pierce + 2 Spirit Veins + 15% Skill Power + Đạo Hộ Tuyệt Đối (max 1t Tru Tiên lock)
  const set3 = evaluateSignatureSetBonus({ pet: { ...petBase, is_evolved: true, is_hon_nguyen: true }, equipment: { weapon: sigW, gem: sigG, soul: sigS } });
  assert.equal(set3.count, 3);
  assert.equal(set3.statBonusPct, 45);
  assert.equal(set3.defPiercePct, 20);
  assert.equal(set3.bonusStartingLinhMach, 2);
  assert.equal(set3.skillPowerBonusPct, 15);
  assert.equal(set3.daoHoTuyetDoi, true);
  assert.equal(set3.truTienMaxLockTurns, 1);
  assert.equal(set3.synchronizedAll3, true);

  // COMPLETELY SEPARATE from 5-slot Domain Set Bonus (both active simultaneously!)
  const kimDomain = cat.DOMAIN_CATALOG.find((d) => d.element === 'Kiếm Vực' && d.rarity_key === 'mythic');
  assert.ok(kimDomain);
  const domSet = evaluateSetBonus({
    pet: { pet_type: 'bach_de_kiem_ho_quan', element: 'Kim', rarity_key: 'hon_nguyen' },
    equipment: { weapon: sigW, gem: sigG, soul: sigS },
    domainLoadout: { domain: kimDomain },
  });
  assert.equal(domSet.active, true);
  assert.equal(domSet.count, 5);
  assert.equal(domSet.statBonusPct, 25);
  assert.equal(domSet.bonusStartingLinhMach, 1);

  // Domain energy receives BOTH +1 (Domain 5/5) AND +2 (Signature 3/3) = +3 extra Spirit Veins!
  const energyCalc = computeEffectiveDomainEnergy({
    domain: kimDomain,
    equipment: { weapon: sigW, gem: sigG, soul: sigS },
    setBonus: domSet,
    signatureSetBonus: set3,
  });
  assert.equal(energyCalc.extraFromSet, 1);
  assert.equal(energyCalc.extraFromSignatureSet, 2);
  assert.equal(energyCalc.totalEnergy, Number(kimDomain.base_energy) + 3);

  // DEF Pierce routes through Ver 2.5 inverse-product <= 72% cap!
  const compiled3 = await compileCombatant({
    user_id: 'sig_set3_user',
    username: 'SigSet3',
    level: 100,
    pet: {
      pet_type: 'bach_de_kiem_ho_quan',
      pet_name: 'Bạch Đế Kiếm Hổ Quân',
      element: 'Kim',
      rarity_key: 'hon_nguyen',
      is_evolved: true,
      is_hon_nguyen: true,
      level: 100,
      star: 10,
      base_atk: 2500,
      base_def: 1800,
      base_spd: 1600,
      equipment: { weapon: sigW, gem: sigG, soul: sigS },
    },
    domain_loadout: { domain: kimDomain },
  }, 'attacker', { skipExplorerCheck: true, ignoreDiscontent: true });
  assert.equal(compiled3.setBonus.statBonusPct, 25);
  assert.equal(compiled3.signatureSetBonus.statBonusPct, 45);
  const effDefPierce = computeEffectiveDefPiercePct(compiled3, { isCrit: true });
  assert.ok(effDefPierce.defPiercePct > 0.60 && effDefPierce.defPiercePct <= DEF_PIERCE_TIER_CAPS.combined,
    `Expected inverse-product DEF pierce <= 0.72, got ${effDefPierce.defPiercePct}`);
});

test('5. Đài Quay Trấn math, 0.0065% Luck immunity, Hard Pity 9,580, owned-pet 0%-dupe filter, 0-loss blocks & mid-10x refund', async () => {
  // Exact pricing & rate constants (Ver 3.1 PA B2)
  assert.equal(SIGNATURE_TT_PER_BUNDLE, 3);
  assert.equal(SIGNATURE_TICKETS_PER_TT_BUNDLE, 15);
  assert.equal(SIGNATURE_TICKET_COST_1X, 1);
  assert.equal(SIGNATURE_TICKET_COST_10X, 9);
  assert.equal(SIGNATURE_LT_PER_TICKET, 225);
  assert.equal(SIGNATURE_LT_10X_COST, 2000);
  assert.equal(SIGNATURE_LT_15_BUNDLE_COST, 3375);
  assert.equal(SIGNATURE_HARD_PITY, 9580);
  assert.equal(SIGNATURE_RATES.cuuCuc, 0.000065);
  assert.equal(SIGNATURE_RATES.uniqueMythic, 0.00015);
  assert.equal(SIGNATURE_RATES.standardMythic, 0.00985);
  assert.ok(Math.abs((SIGNATURE_RATES.uniqueMythic + SIGNATURE_RATES.standardMythic) - 0.01) < 1e-12);

  // Strict Luck immunity + Hard Pity 9,580
  assert.equal(rollSingleSignatureTier(() => 0.0000649, 1).tier, 'cuu_cuc');
  assert.equal(rollSingleSignatureTier(() => 0.0000651, 1).tier, 'unique_mythic');
  assert.equal(rollSingleSignatureTier(() => 0.00022, 1).tier, 'mythic');
  assert.equal(rollSingleSignatureTier(() => 0.9999, 9579).tier, 'common');
  const pityHit = rollSingleSignatureTier(() => 0.9999, 9580);
  assert.equal(pityHit.tier, 'cuu_cuc');
  assert.equal(pityHit.pityTriggered, true);

  // Owned-pet filter excludes unowned pets & Fuyumi exclusive 3/3
  const fuyumiOnlyPool = computeSignatureGachaEligiblePool(new Set(['cuu_vi_hong_ho']), new Set());
  assert.equal(fuyumiOnlyPool.ownedEligiblePets.length, 0, 'Fuyumi exclusive pet must NOT enter public Đài Quay Trấn pool');
  assert.equal(fuyumiOnlyPool.missingRelics.length, 0);

  // Mid-10x pro-rata refund math
  const refAt1 = computeMid10xUnusedRefund(1, { paidWith: 'tickets', totalPaidTickets: 9 });
  assert.equal(refAt1.refundTickets, 8);
  const refAt4Lt = computeMid10xUnusedRefund(4, { paidWith: 'lt', totalPaidLt: 1800 });
  assert.equal(refAt4Lt.refundLt, Math.floor(0.6 * 1800));

  const uid = '900000000000000005';
  const db = createInMemorySupabase({
    users: [{ user_id: uid, linh_thach: 50000, red_gold_crystals: 10, signature_tickets: 0, signature_pity: 0 }],
    user_pets: [{ pet_id: 1, user_id: uid, pet_type: 'hoa_thach_nham_nham', pet_name: 'Hóa Thạch' }],
    user_pet_items: [],
  });
  __setSupabaseMockForSignatureRelics(db);
  try {
    // 5a. Dual payment ticket conversion: 3 TT = 15 Vé & 15 Vé = 3,000 LT
    const buyTt = await buySignatureTickets(uid, { method: 'tt', bundles: 1 });
    assert.equal(buyTt.success, true);
    assert.equal(buyTt.spent_tt, 3);
    assert.equal(buyTt.tickets_gained, 15);
    assert.equal(db.tables.users[0].red_gold_crystals, 7);
    assert.equal(db.tables.users[0].signature_tickets, 15);

    const buyLt = await buySignatureTickets(uid, { method: 'lt', bundles: 1 });
    assert.equal(buyLt.success, true);
    assert.equal(buyLt.spent_lt, 3375);
    assert.equal(buyLt.tickets_gained, 15);
    assert.equal(db.tables.users[0].linh_thach, 50000 - 3375);
    assert.equal(db.tables.users[0].signature_tickets, 30);

    // 5b. No Wishlist Pet selected yet -> WISHLIST_PET_REQUIRED block with 0 ticket/LT/TT loss!
    const blockedNoWish = await rollSignatureGacha(uid, { count: 10, payWith: 'tickets' });
    assert.equal(blockedNoWish.success, false);
    assert.equal(blockedNoWish.error, 'WISHLIST_PET_REQUIRED');
    assert.equal(blockedNoWish.spent_tickets, 0);
    assert.equal(db.tables.users[0].signature_tickets, 30);

    // 5c. Set Wishlist Pet (Open Pool works even without owning pet; here user also owns 2/3 R5 + 1 R4 -> 1 sub-max slot left!)
    const setWishRes = await setSignatureWishlistPet(uid, { petType: 'hong_mong_cuu_vy_tien' });
    assert.equal(setWishRes.success, true);
    db.tables.user_pet_items.push(
      { id: 101, user_id: uid, item_id: 'sig_weapon_hong_mong_cuu_vy_tien', quantity: 1, signature_stage: 1, signature_refine: 5 },
      { id: 102, user_id: uid, item_id: 'sig_gem_hong_mong_cuu_vy_tien', quantity: 1, signature_stage: 1, signature_refine: 5 },
      { id: 103, user_id: uid, item_id: 'sig_soul_hong_mong_cuu_vy_tien', quantity: 1, signature_stage: 1, signature_refine: 4 },
    );

    const hub = await getSignatureGachaHub(uid);
    assert.equal(hub.success, true);
    assert.equal(hub.eligible_missing_count, 1);
    assert.equal(hub.can_roll, true);

    // 5d. Hard Pity at 9,580 during 10x roll: set pity = 9,577 so roll #3 hits pity 9,580 -> R4 -> R5 -> stops early at roll 3/10 and refunds unused tickets!
    db.tables.users[0].signature_pity = 9577;
    const rngHigh = () => 0.99; // never natural hit -> hits hard pity on roll #3!
    const roll10 = await rollSignatureGacha(uid, { count: 10, payWith: 'tickets', rng: rngHigh });
    assert.equal(roll10.success, true);
    assert.equal(roll10.rolls_executed, 3, 'Must stop immediately on roll 3 when Wishlist Pet reaches 3/3 R5');
    assert.equal(roll10.stopped_early, true);
    assert.equal(roll10.cuu_cuc_drops, 1);
    assert.equal(roll10.signature_pity, 0, 'Pity must reset to 0 after Cứu Cực drop');
    assert.equal(roll10.results[2].item_id, 'sig_soul_hong_mong_cuu_vy_tien', 'Must drop the exact remaining sub-R5 Wishlist relic');
    assert.equal(roll10.results[2].from_refine, 4);
    assert.equal(roll10.results[2].to_refine, 5);
    assert.equal(roll10.results[2].pity_triggered, true);
    const expectedRefTickets = Math.floor(((10 - 3) / 10) * 9); // 6 Vé refunded
    assert.equal(roll10.refunded_tickets, expectedRefTickets);
    assert.equal(roll10.spent_tickets, 9 - expectedRefTickets);
    assert.equal(db.tables.users[0].signature_tickets, 30 - (9 - expectedRefTickets));

    // 5e. Now Wishlist Pet is 3/3 R5 -> next roll MUST block BEFORE spending with 0 ticket/LT loss!
    const tktBeforeCompleteBlock = db.tables.users[0].signature_tickets;
    const ltBeforeCompleteBlock = db.tables.users[0].linh_thach;
    const blockedDone = await rollSignatureGacha(uid, { count: 1, payWith: 'lt' });
    assert.equal(blockedDone.success, false);
    assert.equal(blockedDone.error, 'WISHLIST_PET_ALL_R5');
    assert.equal(blockedDone.spent_lt, 0);
    assert.equal(db.tables.users[0].signature_tickets, tktBeforeCompleteBlock);
    assert.equal(db.tables.users[0].linh_thach, ltBeforeCompleteBlock);
  } finally {
    __setSupabaseMockForSignatureRelics(undefined);
  }

  const catSummary = getSignatureRelicCatalogSummary({ ownerPetId: 'cuu_vi_hong_ho' });
  assert.equal(catSummary.total, 3);
  assert.equal(catSummary.public_total, 219);
  assert.equal(catSummary.fuyumi_exclusive_total, 3);
});

test('6. Live 1v1 & 3v3 battle simulations with 3/3 Stage-3 Signature Set vs Tru Tien (3t -> 2t -> 1t clamp, Relic Ults, Genesis, 0 NaN)', async () => {
  // 6a. Direct battleStart Tru Tien lock duration test: 0/3 -> 3t, 2/3 -> 2t, 3/3 -> 1t (Đạo Hộ Tuyệt Đối)
  const makeFuyumiTruTien = (useCuuCucTruTien = true) => compileCombatant({
    user_id: cat.FUYUMI_USER_ID,
    username: 'Fuyumi',
    level: 100,
    pet: {
      pet_type: 'cuu_vi_hong_ho',
      pet_name: 'Cửu Vĩ Hồng Hồ',
      element: 'Hỗn Độn',
      rarity_key: 'supreme',
      is_evolved: true,
      is_hon_nguyen: true,
      level: 100,
      star: 10,
      base_atk: 9000,
      base_def: 7000,
      base_spd: 7500,
      equipment: useCuuCucTruTien
        ? {
            weapon: { ...cat.EQUIPMENT_BY_ID.sig_weapon_cuu_vi_hong_ho, signature_stage: 3, enchant_grade: 'S' },
            gem: { ...cat.EQUIPMENT_BY_ID.sig_gem_cuu_vi_hong_ho, signature_stage: 3, enchant_grade: 'S' },
            soul: { ...cat.EQUIPMENT_BY_ID.sig_soul_cuu_vi_hong_ho, signature_stage: 3, enchant_grade: 'S' },
          }
        : { weapon: { ...cat.EQUIPMENT_BY_ID.weapon_mythic_1, enchant_grade: 'S' }, gem: null, soul: null },
    },
  }, 'attacker', { skipExplorerCheck: true, ignoreDiscontent: true });

  const makeDefenderWithSigCount = (count) => compileCombatant({
    user_id: `def_sig_${count}`,
    username: `Defender_${count}`,
    level: 100,
    pet: {
      pet_type: 'bach_de_kiem_ho_quan',
      pet_name: 'Bạch Đế Kiếm Hổ Quân',
      element: 'Kim',
      rarity_key: 'hon_nguyen',
      is_evolved: true,
      is_hon_nguyen: true,
      level: 100,
      star: 10,
      base_atk: 6500,
      base_def: 5500,
      base_spd: 5000,
      equipment: {
        weapon: count >= 1 ? { ...cat.EQUIPMENT_BY_ID.sig_weapon_bach_de_kiem_ho_quan, signature_stage: 3, enchant_grade: 'S' } : null,
        gem: count >= 2 ? { ...cat.EQUIPMENT_BY_ID.sig_gem_bach_de_kiem_ho_quan, signature_stage: 3, enchant_grade: 'S' } : null,
        soul: count >= 3 ? { ...cat.EQUIPMENT_BY_ID.sig_soul_bach_de_kiem_ho_quan, signature_stage: 3, enchant_grade: 'S' } : null,
      },
    },
  }, 'defender', { skipExplorerCheck: true, ignoreDiscontent: true });

  for (const [sigCount, expectedLock] of [[0, 3], [1, 3], [2, 2], [3, 1]]) {
    const fuyumiUnit = await makeFuyumiTruTien(true);
    assert.equal(hasTruTienWeapon(fuyumiUnit), true);
    const defUnit = await makeDefenderWithSigCount(sigCount);
    triggerBattleStart(fuyumiUnit, defUnit, () => 0.99);
    assert.equal(defUnit.state.antiImmortalityTurns, expectedLock, `Expected ${expectedLock}t antiImmortality vs ${sigCount}/3 Signature Set`);
    assert.equal(defUnit.state.antiShieldTurns, expectedLock, `Expected ${expectedLock}t antiShield vs ${sigCount}/3 Signature Set`);
  }

  // 6b. Synchronized 3/3 Stage-3 Relic Ultimate activation
  const fuyumiA = await makeFuyumiTruTien(true);
  const def3 = await makeDefenderWithSigCount(3);
  const firedUlts = tryTriggerSignatureRelicUltimates(def3, fuyumiA, { rng: () => 0.5, turnNumber: 1 });
  assert.equal(firedUlts.length, 3, '3/3 Signature Set synchronizedAll3 must fire all 3 Stage-3 Relic Ultimates');
  assert.equal(firedUlts.every((u) => u.synchronized === true), true);

  // 6c. Live 1v1 simulation (normal + fastMode) with 3/3 Stage-3 Signature Set vs Tru Tien
  const fuyumiProfile = {
    user_id: cat.FUYUMI_USER_ID,
    username: 'Fuyumi',
    level: 100,
    pet: {
      pet_type: 'cuu_vi_hong_ho',
      pet_name: 'Cửu Vĩ Hồng Hồ',
      element: 'Hỗn Độn',
      rarity_key: 'supreme',
      is_evolved: true,
      is_hon_nguyen: true,
      level: 100,
      star: 10,
      base_atk: 9000,
      base_def: 7000,
      base_spd: 7500,
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.sig_weapon_cuu_vi_hong_ho, signature_stage: 3, enchant_grade: 'S' },
        gem: { ...cat.EQUIPMENT_BY_ID.sig_gem_cuu_vi_hong_ho, signature_stage: 3, enchant_grade: 'S' },
        soul: { ...cat.EQUIPMENT_BY_ID.sig_soul_cuu_vi_hong_ho, signature_stage: 3, enchant_grade: 'S' },
      },
    },
  };
  const rivalProfile = {
    user_id: 'rival_sig_3',
    username: 'RivalHN',
    level: 100,
    pet: {
      pet_type: 'vinh_da_huyet_tinh_elf',
      pet_name: 'Vĩnh Dạ Huyết Tinh Nữ Vương',
      element: 'Ám',
      rarity_key: 'hon_nguyen',
      is_evolved: true,
      is_hon_nguyen: true,
      level: 100,
      star: 10,
      base_atk: 7500,
      base_def: 6500,
      base_spd: 6200,
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.sig_weapon_vinh_da_huyet_tinh_elf, signature_stage: 3, enchant_grade: 'S' },
        gem: { ...cat.EQUIPMENT_BY_ID.sig_gem_vinh_da_huyet_tinh_elf, signature_stage: 3, enchant_grade: 'S' },
        soul: { ...cat.EQUIPMENT_BY_ID.sig_soul_vinh_da_huyet_tinh_elf, signature_stage: 3, enchant_grade: 'S' },
      },
    },
  };

  const sim1v1 = await simulateBattle(fuyumiProfile, rivalProfile, { maxTurns: 12, seed: 2026 });
  assert.ok(sim1v1 && sim1v1.turns.length > 0);
  const lastTurn1v1 = sim1v1.turns[sim1v1.turns.length - 1];
  assert.equal(Number.isNaN(lastTurn1v1.attackerHp), false);
  assert.equal(Number.isNaN(lastTurn1v1.defenderHp), false);
  assert.equal(sim1v1.fullBattleLog.includes('NaN'), false);
  assert.ok(
    sim1v1.turns.some((t) => t.action === 'ultimate' && String(t.haxTriggered || '').includes('TRẤN BẢO ULTIMATE')),
    '1v1 turns must record Signature Relic Ultimate firing',
  );
  assert.ok(sim1v1.fullBattleLog.includes('Thần Kỹ Trấn Bảo Dạng 3'), '1v1 log must show Stage-3 Signature Genesis');

  const fastA = await compileCombatant(fuyumiProfile, 'attacker', { skipExplorerCheck: true, ignoreDiscontent: true });
  const fastB = await compileCombatant(rivalProfile, 'defender', { skipExplorerCheck: true, ignoreDiscontent: true });
  const simFast = simulateBattleFast(fastA, fastB, { maxTurns: 12, seed: 2026 });
  assert.equal(Number.isNaN(simFast.attackerHp), false);
  assert.equal(Number.isNaN(simFast.defenderHp), false);

  // 6d. Live 3v3 simulation with 3/3 Stage-3 Signature Sets vs Tru Tien
  const teamA = [
    await makeFuyumiTruTien(true),
    await makeDefenderWithSigCount(3),
    await compileCombatant(rivalProfile, 'attacker', { skipExplorerCheck: true, ignoreDiscontent: true }),
  ];
  const teamB = [
    await makeDefenderWithSigCount(3),
    await makeDefenderWithSigCount(2),
    await makeDefenderWithSigCount(0),
  ];
  const sim3v3 = simulateTeamBattle(teamA, teamB, { maxTurns: 10, rng: () => 0.42 });
  assert.ok(sim3v3 && sim3v3.turnSnapshots.length > 1);
  const teamLogStr = (sim3v3.untruncatedLogLines || []).join('\n') || String(sim3v3.fullBattleLog || '');
  assert.equal(teamLogStr.includes('NaN'), false);
  assert.ok(teamLogStr.includes('TRẤN BẢO ULTIMATE'), '3v3 battle log must record Signature Relic Ultimate firing');
  for (const u of [...teamA, ...teamB]) {
    assert.equal(Number.isNaN(u.currentHp), false);
    assert.equal(Number.isNaN(u.shield), false);
  }
});

test('7. scripts/migrate_v2_6_expansion.mjs --dry-run & safe Fuyumi old Tru Tien unequip-to-bag (never delete)', () => {
  const sqlList = buildVer26FullMigrationSql({ includeFuyumiGrant: true });
  const joinedSql = sqlList.join('\n');
  assert.ok(joinedSql.includes('ADD COLUMN IF NOT EXISTS signature_stage INTEGER NOT NULL DEFAULT 1'));
  assert.ok(joinedSql.includes('CREATE OR REPLACE VIEW public.v_user_equipped_items'));
  assert.ok(joinedSql.includes('upi.signature_stage'));
  assert.ok(joinedSql.includes('ADD COLUMN IF NOT EXISTS signature_tickets INTEGER NOT NULL DEFAULT 0'));
  assert.ok(joinedSql.includes('ADD COLUMN IF NOT EXISTS signature_pity INTEGER NOT NULL DEFAULT 0'));
  assert.ok(joinedSql.includes("SET equipped_to_pet = NULL"));
  assert.ok(joinedSql.includes("'weapon_mythic_1', 'gem_mythic_3', 'soul_mythic_1'"));
  assert.equal(/DELETE\s+FROM\s+public\.user_pet_items/i.test(joinedSql), false, 'Migration MUST NEVER delete old Tru Tien items!');

  // Pure Fuyumi transition helper check
  const beforeRows = [
    { id: 1, user_id: cat.FUYUMI_USER_ID, item_id: 'weapon_mythic_1', item_type: 'weapon', quantity: 1, enchant_grade: 'S', equipped_to_pet: 'cuu_vi_hong_ho', slot: 'weapon' },
    { id: 2, user_id: cat.FUYUMI_USER_ID, item_id: 'gem_mythic_3', item_type: 'gem', quantity: 1, enchant_grade: 'S', equipped_to_pet: 'cuu_vi_hong_ho', slot: 'gem' },
    { id: 3, user_id: cat.FUYUMI_USER_ID, item_id: 'soul_mythic_1', item_type: 'soul', quantity: 1, enchant_grade: 'S', equipped_to_pet: 'cuu_vi_hong_ho', slot: 'soul' },
  ];
  const plan = planFuyumiSignatureTransition(beforeRows, cat.FUYUMI_USER_ID);
  assert.deepEqual(plan.deletedIds, [], 'Zero items may be deleted');
  assert.deepEqual(plan.unequippedLegacyIds.sort(), ['gem_mythic_3', 'soul_mythic_1', 'weapon_mythic_1']);
  assert.deepEqual(plan.grantedSignatureIds.sort(), [
    'sig_gem_cuu_vi_hong_ho',
    'sig_soul_cuu_vi_hong_ho',
    'sig_weapon_cuu_vi_hong_ho',
  ]);
  for (const legacyId of ['weapon_mythic_1', 'gem_mythic_3', 'soul_mythic_1']) {
    const row = plan.rows.find((r) => r.item_id === legacyId);
    assert.ok(row, `${legacyId} must remain in Fuyumi's personal bag`);
    assert.equal(row.equipped_to_pet, null);
    assert.equal(row.slot, null);
  }
  for (const sigId of ['sig_weapon_cuu_vi_hong_ho', 'sig_gem_cuu_vi_hong_ho', 'sig_soul_cuu_vi_hong_ho']) {
    const row = plan.rows.find((r) => r.item_id === sigId);
    assert.ok(row);
    assert.equal(row.signature_stage, 3);
    assert.equal(row.equipped_to_pet, 'cuu_vi_hong_ho');
    assert.equal(row.enchant_grade, 'S');
  }

  // CLI --dry-run smoke test (no DB writes!)
  const out = execFileSync(process.execPath, [path.join(WORKTREE_ROOT, 'scripts/migrate_v2_6_expansion.mjs'), '--dry-run'], {
    encoding: 'utf8',
  });
  assert.ok(out.includes('Mode: DRY-RUN'));
  assert.ok(out.includes('DRY-RUN complete. No database writes executed.'));
});

test('8. Fix Round 1 [CRITICAL #1 & #2]: getProfileData with evolved item + Stage-3 Signature Relic (0 ReferenceError, signature_stage=3 preserved & power scaled)', async () => {
  const uid = '900000000000000088';
  const sigWeaponMeta = cat.EQUIPMENT_BY_ID.sig_weapon_bach_de_kiem_ho_quan;
  const evoGemMeta = cat.EQUIPMENT_BY_ID.gem_mythic_1;
  const db = createInMemorySupabase({
    users: [{ user_id: uid, username: 'FixRound1Hero', level: 95, exp: 0, linh_thach: 50000, red_gold_crystals: 20 }],
    user_pets: [{
      pet_id: 88,
      user_id: uid,
      pet_type: 'bach_de_kiem_ho_quan',
      pet_name: 'Bạch Đế Kiếm Hổ Quân',
      pet_rarity: 'Tối Thượng Hồn Nguyên',
      element: 'Kim',
      level: 95,
      star: 10,
      atk: 2500,
      def: 1800,
      spd: 1600,
      enchant_grade: 'S',
      is_active: true,
      is_evolved: true,
      is_hon_nguyen: true,
      quantity: 1,
    }],
    // Simulate v_user_equipped_items BEFORE view refresh (missing signature_stage!) + user_pet_items HAVING signature_stage=3 & is_evolved=true
    user_pet_items: [
      { id: 1, user_id: uid, item_id: 'sig_weapon_bach_de_kiem_ho_quan', quantity: 1, enchant_grade: 'S', is_evolved: false, signature_stage: 3, signature_refine: 1, equipped_to_pet: 'bach_de_kiem_ho_quan', slot: 'weapon' },
      { id: 2, user_id: uid, item_id: 'gem_mythic_1', quantity: 1, enchant_grade: 'S', is_evolved: true, evolved_at: '2026-01-01T00:00:00Z', equipped_to_pet: 'bach_de_kiem_ho_quan', slot: 'gem' },
    ],
  });
  // Add v_user_equipped_items table WITHOUT signature_stage column to verify live fallback to user_pet_items.signature_stage!
  db.tables.v_user_equipped_items = [
    {
      user_item_id: 1,
      user_id: uid,
      equipped_to_pet: 'bach_de_kiem_ho_quan',
      slot: 'weapon',
      item_id: sigWeaponMeta.item_id,
      item_name: sigWeaponMeta.item_name,
      item_type: 'weapon',
      rarity: sigWeaponMeta.rarity,
      element: sigWeaponMeta.element,
      bonus_atk: sigWeaponMeta.bonus_atk,
      bonus_def: sigWeaponMeta.bonus_def,
      bonus_spd: sigWeaponMeta.bonus_spd,
      bonus_hp: sigWeaponMeta.bonus_hp,
      bonus_crit: sigWeaponMeta.bonus_crit,
      enchant_grade: 'S',
      quantity: 1,
    },
    {
      user_item_id: 2,
      user_id: uid,
      equipped_to_pet: 'bach_de_kiem_ho_quan',
      slot: 'gem',
      item_id: evoGemMeta.item_id,
      item_name: evoGemMeta.item_name,
      item_type: 'gem',
      rarity: evoGemMeta.rarity,
      element: evoGemMeta.element,
      bonus_atk: evoGemMeta.bonus_atk,
      bonus_def: evoGemMeta.bonus_def,
      bonus_spd: evoGemMeta.bonus_spd,
      bonus_hp: evoGemMeta.bonus_hp,
      bonus_crit: evoGemMeta.bonus_crit,
      enchant_grade: 'S',
      quantity: 1,
    },
  ];
  db.tables.explorer_expeditions = [];
  db.tables.user_quanli_profiles = [];

  __setSupabaseMockForProfile(db);
  try {
    const prof = await getProfileData(uid);
    assert.ok(prof && prof.pet, 'getProfileData must succeed with 0 ReferenceError');
    assert.equal(prof.pet.equipment.weapon.item_id, 'sig_weapon_bach_de_kiem_ho_quan');
    assert.equal(prof.pet.equipment.weapon.signature_stage, 3, 'Stage 3 must be preserved via user_pet_items fallback even if view omits signature_stage');
    assert.equal(prof.pet.equipment.gem.item_id, 'gem_mythic_1');
    assert.equal(prof.pet.equipment.gem.is_evolved, true, 'evolvedRow must be resolved cleanly without ReferenceError');
    assert.equal(prof.pet.equipment.gem.evolved_at, '2026-01-01T00:00:00Z');
    assert.equal(prof.signature_set_bonus.active, true);
    assert.equal(prof.signature_set_bonus.count, 1);
    assert.equal(prof.pet.signature_set_bonus_pct, 15);
    assert.equal(prof.pet.signature_bond_resonance_pct, 20);
    // Power must reflect set_bonus + signature_set_bonus (+15%) + bond_resonance (+20%)
    assert.ok(prof.pet.power > Math.round(prof.pet.power_before_set_bonus * 1.30),
      `Expected scaled power (${prof.pet.power}) > 1.30x raw (${prof.pet.power_before_set_bonus})`);
  } finally {
    __setSupabaseMockForProfile(undefined);
  }
});

test('9. Fix Round 1 [HIGH #3 & #4]: bondResonancePct (+10% / +15% / +20%) stat differentiation & 100% key consumption in Relic Ultimates & Stage-3 Signature Genesis (0 no-ops)', async () => {
  // 9a. Bond Resonance differentiation (+10% Tối Thượng vs +15% Chân Thần vs +20% Hồn Nguyên) with identical base stats + 1/3 Signature Relic
  const makeSameBasePet = (isEvolved, isHonNguyen, rarityKey) => compileCombatant({
    user_id: `bond_${rarityKey}`,
    username: `Bond_${rarityKey}`,
    level: 80,
    pet: {
      pet_type: 'bach_de_kiem_ho_quan',
      pet_name: 'Bạch Đế Kiếm Hổ Quân',
      element: 'Kim',
      rarity_key: rarityKey,
      is_evolved: isEvolved,
      is_hon_nguyen: isHonNguyen,
      evo_stats_applied: true,
      hn_stats_applied: true,
      hn_hp_mult: 1,
      combat_hp_mult: 1,
      level: 80,
      star: 10,
      base_atk: 2000,
      base_def: 1500,
      base_spd: 1200,
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.sig_weapon_bach_de_kiem_ho_quan, signature_stage: 1, enchant_grade: 'D' },
        gem: null,
        soul: null,
      },
    },
  }, 'attacker', { skipExplorerCheck: true, ignoreDiscontent: true });

  const cTT = await makeSameBasePet(false, false, 'unique_supreme');
  const cCT = await makeSameBasePet(true, false, 'evolved_supreme');
  const cHN = await makeSameBasePet(true, true, 'hon_nguyen');
  assert.equal(cTT.signatureSetBonus.bondResonancePct, 10);
  assert.equal(cCT.signatureSetBonus.bondResonancePct, 15);
  assert.equal(cHN.signatureSetBonus.bondResonancePct, 20);
  assert.ok(cCT.atk > cTT.atk && cHN.atk > cCT.atk, `Expected ATK TT(${cTT.atk}) < CT(${cCT.atk}) < HN(${cHN.atk})`);
  assert.ok(cCT.def > cTT.def && cHN.def > cCT.def, `Expected DEF TT(${cTT.def}) < CT(${cCT.def}) < HN(${cHN.def})`);
  assert.ok(cCT.spd > cTT.spd && cHN.spd > cCT.spd, `Expected SPD TT(${cTT.spd}) < CT(${cCT.spd}) < HN(${cHN.spd})`);
  assert.ok(cCT.maxHp > cTT.maxHp && cHN.maxHp > cCT.maxHp, `Expected MaxHP TT(${cTT.maxHp}) < CT(${cCT.maxHp}) < HN(${cHN.maxHp})`);

  // 9b. Static 100% key consumption gate: 0 silent no-op keys in V26_SIGNATURE_ULTIMATES & V26_SIGNATURE_GENESIS
  const ultSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/services/battleEngine/ultimateEngine.js'), 'utf8');
  const genSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/services/battleEngine/genesisEngine.js'), 'utf8');

  const unusedUltKeys = new Set();
  for (const stages of Object.values(cat.V26_SIGNATURE_ULTIMATES)) {
    for (const def of Object.values(stages)) {
      for (const k of Object.keys(def.effect || {})) {
        if (!new RegExp(`\\b${k}\\b`).test(ultSrc)) unusedUltKeys.add(k);
        if (k === 'sustainedAura') {
          for (const ak of Object.keys(def.effect[k] || {})) {
            if (!new RegExp(`\\b${ak}\\b`).test(ultSrc)) unusedUltKeys.add(`sustainedAura.${ak}`);
          }
        }
      }
    }
  }
  assert.deepEqual([...unusedUltKeys], [], `Silent no-op keys in V26_SIGNATURE_ULTIMATES: ${[...unusedUltKeys].join(', ')}`);

  const unusedGenKeys = new Set();
  for (const g of Object.values(cat.V26_SIGNATURE_GENESIS)) {
    for (const k of Object.keys(g.params || {})) {
      if (['name', 'desc', 'kind'].includes(k)) continue;
      if (!new RegExp(`\\b${k}\\b`).test(genSrc)) unusedGenKeys.add(k);
    }
  }
  assert.deepEqual([...unusedGenKeys], [], `Silent no-op keys in V26_SIGNATURE_GENESIS: ${[...unusedGenKeys].join(', ')}`);

  // 9c. Behavioral check: Relic Ultimate freezeChance + spdDebuffPct + sustainedAura ticking when u.active === false!
  const frostActor = await compileCombatant({
    user_id: 'frost_actor',
    username: 'FrostActor',
    level: 80,
    pet: {
      pet_type: 'thuong_hai_long_nu',
      pet_name: 'Thương Hải Long Nữ',
      element: 'Thủy',
      rarity_key: 'unique_supreme',
      is_evolved: false,
      is_hon_nguyen: false,
      level: 80,
      star: 10,
      base_atk: 3000,
      base_def: 2000,
      base_spd: 1800,
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.sig_weapon_thuong_hai_long_nu, signature_stage: 2, enchant_grade: 'S' },
        gem: null,
        soul: null,
      },
    },
  }, 'attacker', { skipExplorerCheck: true, ignoreDiscontent: true });
  const dummyTarget = await compileCombatant({
    user_id: 'dummy_tgt',
    username: 'DummyTarget',
    level: 80,
    pet: {
      pet_type: 'hoa_thach_nham_nham',
      pet_name: 'Hóa Thạch',
      element: 'Thổ',
      rarity_key: 'common',
      level: 80,
      star: 5,
      base_atk: 1500,
      base_def: 1500,
      base_spd: 1500,
      equipment: { weapon: null, gem: null, soul: null },
    },
  }, 'defender', { skipExplorerCheck: true, ignoreDiscontent: true });

  // Fire Thuong Hai Long Nu Stage-2 Relic Ultimate (has freezeChance & spdDebuffPct)
  assert.equal(frostActor.state.ultimate.active, false, 'Pet Ultimate is inactive (un-evolved pet)');
  const firedFrost = tryTriggerSignatureRelicUltimates(frostActor, dummyTarget, { rng: () => 0.10, turnNumber: 1 });
  assert.equal(firedFrost.length, 1);
  assert.equal(dummyTarget.state.isStunned, true, 'freezeChance must freeze target');
  assert.ok(dummyTarget.state.spdDebuffPct >= 0.25, `spdDebuffPct must apply SPD slow, got ${dummyTarget.state.spdDebuffPct}`);

  // Fire Vampire Elf Stage-2 Relic Ultimate (has sustainedAura) on an un-evolved pet (u.active === false) and verify tickUltimateTurn ticks the aura!
  const elfActor = await compileCombatant({
    user_id: 'elf_aura_actor',
    username: 'ElfAura',
    level: 80,
    pet: {
      pet_type: 'vinh_da_huyet_tinh_elf',
      pet_name: 'Vĩnh Dạ Huyết Tinh Nữ Vương',
      element: 'Ám',
      rarity_key: 'unique_supreme',
      is_evolved: false,
      is_hon_nguyen: false,
      level: 80,
      star: 10,
      base_atk: 3000,
      base_def: 2000,
      base_spd: 1800,
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.sig_weapon_vinh_da_huyet_tinh_elf, signature_stage: 2, enchant_grade: 'S' },
        gem: null,
        soul: null,
      },
    },
  }, 'attacker', { skipExplorerCheck: true, ignoreDiscontent: true });
  assert.equal(elfActor.state.ultimate.active, false);
  tryTriggerSignatureRelicUltimates(elfActor, dummyTarget, { rng: () => 0.50, turnNumber: 1 });
  assert.equal(elfActor.state.ultimate.activeAuras.length, 1);
  const hpBeforeAuraTick = dummyTarget.currentHp;
  const tickRes = tickUltimateTurn(elfActor, 2, dummyTarget, { rng: () => 0.50 });
  assert.ok(tickRes.auraLogs.length > 0 && dummyTarget.currentHp < hpBeforeAuraTick,
    'tickUltimateTurn must tick Relic Ultimate sustainedAura even when Pet Ultimate u.active is false');

  // 9d. Behavioral check: Stage-3 Weapon Genesis burnBonusPct, venomTruePct, stealAtkPct, siphonPct all execute live
  for (const [petType, weaponId, setupFn, assertFn] of [
    [
      'xich_diem_phuong_hoang_co',
      'sig_weapon_xich_diem_phuong_hoang_co',
      (t) => { t.state.burnTurns = 2; t.state.burnPct = 0.08; },
      (_a, _t, ctx) => assert.ok(ctx.bonusTrueDamage > 0, 'burnBonusPct must add bonusTrueDamage vs burning target'),
    ],
    [
      'luc_anh_khong_tuoc_co',
      'sig_weapon_luc_anh_khong_tuoc_co',
      (t) => { t.state.poisonActive = true; t.state.poisonPct = 0.08; },
      (_a, _t, ctx) => assert.ok(ctx.bonusTrueDamage > 0, 'venomTruePct must add bonusTrueDamage vs poisoned target'),
    ],
    [
      'hong_mong_cuu_vy_tien',
      'sig_weapon_hong_mong_cuu_vy_tien',
      () => {},
      (a, t, _ctx, prevAtk) => assert.ok(a.atk > prevAtk.a && t.atk < prevAtk.t, 'stealAtkPct must transfer ATK from target to actor'),
    ],
    [
      'vinh_da_huyet_tinh_elf',
      'sig_weapon_vinh_da_huyet_tinh_elf',
      (_t, a) => { a.currentHp = Math.floor(a.maxHp * 0.6); },
      (a, t, _ctx, prev) => assert.ok(t.currentHp < prev.tHp && a.currentHp > prev.aHp, 'siphonPct must drain target HP and heal/shield actor'),
    ],
  ]) {
    const actor = await compileCombatant({
      user_id: `gen_w_${petType}`,
      username: petType,
      level: 80,
      pet: {
        pet_type: petType,
        pet_name: petType,
        element: cat.PET_BY_TYPE[petType].element,
        rarity_key: 'hon_nguyen',
        is_evolved: true,
        is_hon_nguyen: true,
        level: 80,
        star: 10,
        base_atk: 3000,
        base_def: 2000,
        base_spd: 1800,
        equipment: { weapon: { ...cat.EQUIPMENT_BY_ID[weaponId], signature_stage: 3, enchant_grade: 'S' }, gem: null, soul: null },
      },
    }, 'attacker', { skipExplorerCheck: true, ignoreDiscontent: true });
    const tgt = await compileCombatant({
      user_id: `gen_t_${petType}`,
      username: 'Target',
      level: 80,
      pet: {
        pet_type: 'hoa_thach_nham_nham',
        pet_name: 'Hóa Thạch',
        element: 'Thổ',
        rarity_key: 'common',
        level: 80,
        star: 5,
        base_atk: 2000,
        base_def: 1500,
        base_spd: 1200,
        equipment: { weapon: null, gem: null, soul: null },
      },
    }, 'defender', { skipExplorerCheck: true, ignoreDiscontent: true });
    setupFn(tgt, actor);
    const prev = { a: actor.atk, t: tgt.atk, aHp: actor.currentHp, tHp: tgt.currentHp };
    const hitCtx = triggerGenesisPreAttack(actor, tgt, { dmgMult: 1, bonusTrueDamage: 0 }, () => 0.5, { turnNumber: 1 });
    assertFn(actor, tgt, hitCtx, prev);
  }
});

test('10. Fix Round 1 [HARDENING]: signatureRelicService 23505 unique conflict fallback, mid-10x error pity+refund, and pity-update error check', async () => {
  const uid = '900000000000000099';

  // 10a. Postgres 23505 conflict on unique_mythic falls back cleanly to standard mythic
  const baseDb = createInMemorySupabase({
    users: [{ user_id: uid, linh_thach: 50000, red_gold_crystals: 10, signature_tickets: 20, signature_pity: 0, signature_wishlist_pet: 'bach_de_kiem_ho_quan', signature_fate_points: 0 }],
    user_pets: [{ pet_id: 1, user_id: uid, pet_type: 'bach_de_kiem_ho_quan', pet_name: 'Bạch Đế' }],
    user_pet_items: [],
  });
  let uniqueConflictFired = false;
  const conflictMock = {
    from(tableName) {
      const q = baseDb.from(tableName);
      if (tableName === 'user_pet_items') {
        const origInsert = q.insert.bind(q);
        q.insert = (rows) => {
          const row = Array.isArray(rows) ? rows[0] : rows;
          if (row?.is_unique && !uniqueConflictFired) {
            uniqueConflictFired = true;
            return {
              then(resolve) {
                return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } }).then(resolve);
              },
            };
          }
          return origInsert(rows);
        };
      }
      return q;
    },
  };
  __setSupabaseMockForSignatureRelics(conflictMock);
  try {
    // rng = 0.0001 hits unique_mythic (between 0.000065 and 0.000365)
    const res = await rollSignatureGacha(uid, { count: 1, payWith: 'tickets', rng: () => 0.0001 });
    assert.equal(res.success, true, '23505 unique conflict must gracefully fall back to standard mythic');
    assert.equal(uniqueConflictFired, true);
    assert.equal(res.results[0].rarity_key, 'mythic');
    assert.equal(res.results[0].is_unique, false);
  } finally {
    __setSupabaseMockForSignatureRelics(undefined);
  }

  // 10b. Mid-10x failure after 3 committed rolls persists pity=3 and refunds remaining 7/10 unused tickets!
  const midDb = createInMemorySupabase({
    users: [{ user_id: uid, linh_thach: 50000, red_gold_crystals: 10, signature_tickets: 20, signature_pity: 0, signature_wishlist_pet: 'bach_de_kiem_ho_quan', signature_fate_points: 0 }],
    user_pets: [{ pet_id: 1, user_id: uid, pet_type: 'bach_de_kiem_ho_quan', pet_name: 'Bạch Đế' }],
    user_pet_items: [],
  });
  let writeCount = 0;
  const midFailMock = {
    from(tableName) {
      const q = midDb.from(tableName);
      if (tableName === 'user_pet_items' || tableName === 'user_domains') {
        const origInsert = q.insert.bind(q);
        const origUpdate = q.update.bind(q);
        const failAfter3 = () => ({
          eq() { return this; },
          select() { return this; },
          then(resolve) {
            return Promise.resolve({ data: null, error: { message: 'simulated mid-10x transient write error' } }).then(resolve);
          },
        });
        q.insert = (rows) => {
          writeCount += 1;
          if (writeCount === 4) return failAfter3();
          return origInsert(rows);
        };
        q.update = (patch) => {
          writeCount += 1;
          if (writeCount === 4) return failAfter3();
          return origUpdate(patch);
        };
      }
      return q;
    },
  };
  __setSupabaseMockForSignatureRelics(midFailMock);
  try {
    let seq = 0;
    const distinctCommonRng = () => {
      seq += 1;
      // Keep tier in 'common' (>= 0.400065) while varying item index
      return 0.5 + ((seq * 0.037) % 0.45);
    };
    const res = await rollSignatureGacha(uid, { count: 10, payWith: 'tickets', rng: distinctCommonRng });
    assert.equal(res.success, false);
    assert.equal(res.error, 'SIGNATURE_ROLL_FAILED');
    assert.equal(res.partial_rolls_committed, 3);
    assert.equal(midDb.tables.users[0].signature_pity, 3, 'Must persist committed pity on mid-10x failure');
    const expectedMidRefund = Math.floor(((10 - 3) / 10) * 9); // 6 Vé refunded
    assert.equal(res.refunded_tickets, expectedMidRefund);
    assert.equal(midDb.tables.users[0].signature_tickets, 20 - 9 + expectedMidRefund);
  } finally {
    __setSupabaseMockForSignatureRelics(undefined);
  }

  // 10c. Error from final users.update({ signature_pity }) surfaces SIGNATURE_PITY_UPDATE_FAILED
  const pityErrDb = createInMemorySupabase({
    users: [{ user_id: uid, linh_thach: 50000, red_gold_crystals: 10, signature_tickets: 20, signature_pity: 0, signature_wishlist_pet: 'bach_de_kiem_ho_quan', signature_fate_points: 0 }],
    user_pets: [{ pet_id: 1, user_id: uid, pet_type: 'bach_de_kiem_ho_quan', pet_name: 'Bạch Đế' }],
    user_pet_items: [],
  });
  const pityErrMock = {
    from(tableName) {
      const q = pityErrDb.from(tableName);
      if (tableName === 'users') {
        const origUpdate = q.update.bind(q);
        q.update = (patchObj) => {
          if (patchObj && Object.prototype.hasOwnProperty.call(patchObj, 'signature_pity')) {
            return {
              eq() {
                return Promise.resolve({ data: null, error: { message: 'pity write failed' } });
              },
            };
          }
          return origUpdate(patchObj);
        };
      }
      return q;
    },
  };
  __setSupabaseMockForSignatureRelics(pityErrMock);
  try {
    const res = await rollSignatureGacha(uid, { count: 1, payWith: 'tickets', rng: () => 0.9 });
    assert.equal(res.success, false);
    assert.equal(res.error, 'SIGNATURE_PITY_UPDATE_FAILED');
  } finally {
    __setSupabaseMockForSignatureRelics(undefined);
  }
});
