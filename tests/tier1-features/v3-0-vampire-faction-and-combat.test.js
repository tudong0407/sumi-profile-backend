/**
 * tests/tier1-features/v3-0-vampire-faction-and-combat.test.js
 * Task 9 Verification Gate — SuMi Ver 3.0 Mega Expansion (`Vampire` Faction Engine):
 * 1. 5 Glowing-Red-Eyed Vampires + 15 Huyết Vực Cứu Cực matching Batch_1_Vampire_Faction_75.json 100% verbatim
 *    (`sig_domain_nu_so.element === 'Thánh Vực'`, NEVER `'Hỗn Độn Vực'`; zero Unicode pictographs).
 * 2. Exact `6-Cứu-Cực` Rule & Cache Isolation (`test_vampire_70pct_relic_cache_isolation_between_vampire_and_non_vampire`):
 *    - 100% Huyết Vực Cứu Cực stats & 1/3..3/3 Signature Set Bonus (`isCuuCucDomain: true` caps 0.55 / 0.52 < 0.60 Fuyumi).
 *    - 0.70× (`VAMPIRE_PHAP_BAO_SIG_MULT = 0.70`) stats & numeric HAX + 0% Pháp Bảo Set Bonus (no 1/3..3/3, no Angel 2/3,
 *      excluded from 5/5 Elemental Set); normal non-signature Pháp Bảo works at 100%.
 *    - `getEquipHaxCacheKey(piece, petType)` appends `'__vamp70'` on Vampire only -> zero cross-contamination with non-Vampire in same process/battle.
 * 3. Abnormal High HP & ATK vs Balanced DEF/SPD at real Lv.100 10-star compiled stats.
 * 4. Huyết Vực Attrition -> Domain Vein Burn (<= 2 extra/turn, respecting Hard Cap 20 & Fuyumi ∞ immunity)
 *    -> Permanent Mode Shock (on enemy domain break OR Turn 4 if no enemy domain) + Huyết Thuế Phệ Dưỡng
 *    defeats 100% of Sustain builds (`thanh_linh_angel`, `hong_mong_dao_lien_co`, `dao_tri_bach_nga_co`, `thanh_thu_angel`)
 *    in <= 16 turns in BOTH 1v1 (`battleService.js`) AND 3v3 (`teamBattleService.js`).
 * 5. Real Lv.100 10-star Round-Robin across all 73 public Hồn Nguyên proves 4-Faction Apex hierarchy:
 *    `hon_don_so_nguyen_angel` = #1 Public (TIER_RANK = 5, >= 95% WR), `xich_hong_cong_chua_vampire` = #2 Public (#1 Vampire),
 *    `co_moc_u_lam_elf` = #3 Public (#1 Elf), Top 5 is 100% Ver 3.0 NEW pets with >=1 from every faction (2 Angel + 1 Vampire + 1 Elf + 1 Kemo),
 *    clear cliffs at #1->#2 and #5->#6, tight steps across #2..#5 & #6..#20, Top 12 includes all 4 factions (all 5 Gen-2 Angels, >=2 each rival),
 *    Top 20 balances exact 5A/5V/5E/5K (Angel mean WR highest > Vampire ≈ Kemo ≈ Elf), and Fuyumi Rank 6 wins 10/10 vs all Top 5 + 5 Angels + 5 Vampires.
 * 6. Unified `/quaytran` (73 Wish Pets / 219 Public Cứu Cực Items) + `/autoroll` `pool: 'signature'` routing Vampire drops/refine/awaken into `public.user_domains`,
 *    plus `scripts/migrate_v3_0_vampire_domains.mjs --dry-run`.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import * as cat from '../../src/data/catalog.js';
import * as vampCat from '../../src/data/v30VampireCatalog.js';
import * as bondCat from '../../src/data/v18PetBondCatalog.js';
import * as shopCat from '../../src/data/v20ShopCatalog.js';
import * as eh from '../../src/config/emojiHelper.js';
import {
  computeScaledPetBaseStats,
  enchantTarget,
  __setSupabaseMockForInventory,
} from '../../src/services/inventoryService.js';
import { __setSupabaseMockForExplorer, computeExplorerLoadoutPower } from '../../src/services/explorerService.js';
import { buildSyntheticProfile } from '../../src/services/buildTestService.js';
import { computeEligibleItemScore } from '../../src/services/teamTowerService.js';
import { getEvolutionHub, __resetEvolutionTestStore } from '../../src/services/evolutionService.js';
import {
  evaluateFodderPetSafetyLock,
  ascendThaiSoPhapTuong,
  __setSupabaseMockForPhapTuong,
} from '../../src/services/phapTuongService.js';
import { scaleVampireSignatureHax70 } from '../../src/data/signatureRelicBuilder.js';
import { compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import { evaluateSetBonus, evaluateSignatureSetBonus } from '../../src/services/battleEngine/setBonusEngine.js';
import {
  V13_PET_HAX,
  getEquipHaxCacheKey,
  getEquipV13HaxEntry,
  getCombatantV13HaxList,
} from '../../src/services/battleEngine/v13HaxRegistry.js';
import {
  DOMAIN_ENERGY_HARD_CAP,
  combineModifierMaps,
  resolveSideModifiers,
  initDomainBattleState,
  processTurnDomainPhase,
  applyVampireDomainVeinBurn,
  syncVampireModeShockState,
} from '../../src/services/battleEngine/domainEngine.js';
import {
  computeEffectiveDefPiercePct,
  computeEffectiveShieldPiercePct,
  applyHeal,
  addShield,
} from '../../src/services/battleEngine/haxEngine.js';
import {
  GENESIS_SKILL_REGISTRY,
  getTierRank,
  getCombatantSignatureGenesisList,
  initGenesisBattleState,
  resetTurnGenesisBudgets,
  triggerGenesisPostDamage,
} from '../../src/services/battleEngine/genesisEngine.js';
import { getProfileData } from '../../src/services/profileService.js';
import {
  getActiveSignatureRelicUltimates,
} from '../../src/services/battleEngine/ultimateEngine.js';
import {
  simulateBattle,
  simulateBattleFast,
} from '../../src/services/battleEngine/battleService.js';
import {
  simulateTeamBattle,
} from '../../src/services/battleEngine/teamBattleService.js';
import {
  __setSupabaseMockForSignatureRelics,
  SIGNATURE_STANDARD_DOMAIN_SHARE,
  SIGNATURE_DOMAIN_KIND_SPLIT,
  pickSignatureDomainKind,
  buildSignatureStandardPools,
  assertValidPublicWishlistPet,
  getSignatureGachaHub,
  setSignatureWishlistPet,
  rollSignatureGacha,
  awakenSignatureRelic,
  getSignatureRelicCatalogSummary,
} from '../../src/services/signatureRelicService.js';
import {
  autoRollGacha,
} from '../../src/services/economyService.js';
import {
  buildV30VampireDomainsMigrationStatements,
} from '../../scripts/migrate_v3_0_vampire_domains.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKTREE_ROOT = path.resolve(__dirname, '../..');
const METRICS_JSON_PATH = path.join(WORKTREE_ROOT, 'src/data/v18BondFrameMetrics.json');
const BATCH1_JSON_PATH = 'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\Ver3_0_Mega_Art_Prompt_Pack\\Batch_1_Vampire_Faction_75.json';
const EMOJI_PICTOGRAPH_RE = /\p{Extended_Pictographic}/u;
const DISCORD_EMOJI_TAG_RE = /^<a?:[a-zA-Z0-9_]+:\d+>$/;

const VAMPIRE_IDS = [
  'huyet_to_nu_so_vampire',
  'huyet_nguyet_ba_tuoc_vampire',
  'ngan_huyet_thanh_vuong_vampire',
  'xich_hong_cong_chua_vampire',
  'u_huyet_co_nuong_vampire',
];

const VAMPIRE_DOMAIN_SLUGS = {
  huyet_to_nu_so_vampire: { slug: 'nu_so', domElement: 'Thánh Vực', petElement: 'Hỗn Độn' },
  huyet_nguyet_ba_tuoc_vampire: { slug: 'ba_tuoc', domElement: 'Minh Vực', petElement: 'Ám' },
  ngan_huyet_thanh_vuong_vampire: { slug: 'thanh_vuong', domElement: 'Kiếm Vực', petElement: 'Lôi' },
  xich_hong_cong_chua_vampire: { slug: 'cong_chua', domElement: 'Trận Vực', petElement: 'Hỏa' },
  u_huyet_co_nuong_vampire: { slug: 'co_nuong', domElement: 'Huyễn Vực', petElement: 'Hư Không' },
};

function mkSeededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function getBestV30DomainForElement(element) {
  const domMap = {
    Kim: 'Kiếm Vực',
    Lôi: 'Kiếm Vực',
    Thủy: 'Huyễn Vực',
    Mộc: 'Huyễn Vực',
    'Hư Không': 'Huyễn Vực',
    Thổ: 'Trận Vực',
    Hỏa: 'Trận Vực',
    Ám: 'Minh Vực',
    Quang: 'Thánh Vực',
    'Hỗn Độn': 'Hỗn Độn Vực',
  };
  const targetDomEl = domMap[element] || 'Thánh Vực';
  const dom = cat.DOMAIN_CATALOG.find((d) => !d.is_exclusive_fuyumi && !d.is_signature_domain && d.is_unique && d.element === targetDomEl && d.is_v30_domain)
    || cat.DOMAIN_CATALOG.find((d) => !d.is_exclusive_fuyumi && !d.is_signature_domain && d.is_unique && d.element === targetDomEl)
    || cat.DOMAIN_CATALOG.find((d) => !d.is_exclusive_fuyumi && !d.is_signature_domain && d.is_unique);
  const sense = cat.DIVINE_SENSE_CATALOG.find((s) => !s.is_exclusive_fuyumi && !s.is_signature_domain && s.is_unique && s.is_v30_domain)
    || cat.DIVINE_SENSE_CATALOG.find((s) => !s.is_exclusive_fuyumi && !s.is_signature_domain && s.is_unique);
  const realm = cat.DIVINE_REALM_CATALOG.find((r) => !r.is_exclusive_fuyumi && !r.is_signature_domain && r.is_unique && r.is_v30_domain)
    || cat.DIVINE_REALM_CATALOG.find((r) => !r.is_exclusive_fuyumi && !r.is_signature_domain && r.is_unique);
  return { domain: dom, sense, realm };
}

async function compileFullHnUnit(petType, role = 'attacker', opts = {}) {
  const meta = cat.PET_BY_TYPE[petType];
  assert.ok(meta, `Missing pet meta for ${petType}`);
  const isFuyumi = petType === 'cuu_vi_hong_ho';
  const isVamp = vampCat.isVampirePetType(petType);
  const scaled = computeScaledPetBaseStats(meta, 100, 10, true, true);

  let equip;
  let domLoadout;

  if (isVamp) {
    const vampDom = vampCat.V30_VAMPIRE_SIG_DOMAINS_BY_PET[petType];
    const [wId, gId, sId] = opts.equipIds || [
      'sig_weapon_vinh_da_huyet_tinh_elf',
      'sig_gem_doa_lac_angel',
      'sig_soul_tram_nguyet_elf',
    ];
    equip = {
      weapon: { ...cat.EQUIPMENT_BY_ID[wId], enchant_grade: 'S', signature_stage: 3, signature_refine: opts.refine || 1 },
      gem: { ...cat.EQUIPMENT_BY_ID[gId], enchant_grade: 'S', signature_stage: 3, signature_refine: opts.refine || 1 },
      soul: { ...cat.EQUIPMENT_BY_ID[sId], enchant_grade: 'S', signature_stage: 3, signature_refine: opts.refine || 1 },
    };
    domLoadout = opts.noDomain
      ? { domain: null, sense: null, realm: null }
      : {
          domain: { ...vampDom.domain, enchant_grade: 'S', signature_stage: 3, signature_refine: opts.refine || 1 },
          sense: { ...vampDom.sense, enchant_grade: 'S', signature_stage: 3, signature_refine: opts.refine || 1 },
          realm: { ...vampDom.realm, enchant_grade: 'S', signature_stage: 3, signature_refine: opts.refine || 1 },
        };
  } else if (isFuyumi) {
    const sigs = cat.V26_SIGNATURE_BY_PET[petType];
    equip = {
      weapon: { ...sigs.weapon, enchant_grade: 'S', signature_stage: 3, signature_refine: 5 },
      gem: { ...sigs.gem, enchant_grade: 'S', signature_stage: 3, signature_refine: 5 },
      soul: { ...sigs.soul, enchant_grade: 'S', signature_stage: 3, signature_refine: 5 },
    };
    domLoadout = {
      domain: cat.DOMAIN_BY_ID.domain_fuyumi_cuu_vi_hong_mong,
      sense: cat.DIVINE_SENSE_BY_ID.sense_fuyumi_thai_thuong_hong_ho,
      realm: cat.DIVINE_REALM_BY_ID.realm_fuyumi_van_co_tuyet_diet,
    };
  } else {
    const sigs = cat.V26_SIGNATURE_BY_PET[petType];
    equip = sigs
      ? {
          weapon: { ...sigs.weapon, enchant_grade: 'S', signature_stage: 3, signature_refine: opts.refine || 1 },
          gem: { ...sigs.gem, enchant_grade: 'S', signature_stage: 3, signature_refine: opts.refine || 1 },
          soul: { ...sigs.soul, enchant_grade: 'S', signature_stage: 3, signature_refine: opts.refine || 1 },
        }
      : {};
    domLoadout = opts.noDomain ? { domain: null, sense: null, realm: null } : getBestV30DomainForElement(meta.element);
  }

  return compileCombatant(
    {
      user_id: isFuyumi ? cat.FUYUMI_USER_ID : (opts.userId || `u_${petType}`),
      username: opts.username || petType,
      level: 100,
      isNpc: true,
      pet_bond_power_bonus_pct: 15,
      pet: {
        pet_type: petType,
        pet_name: meta.pet_name,
        element: meta.element,
        level: 100,
        star: 10,
        enchant_grade: 'S',
        is_evolved: true,
        evolved_at: '2026-01-01T00:00:00Z',
        is_hon_nguyen: true,
        hon_nguyen_at: '2026-01-01T00:00:00Z',
        atk: scaled.atk,
        def: scaled.def,
        spd: scaled.spd,
        equipment: equip,
      },
      domain_loadout: domLoadout,
    },
    role,
    { skipExplorerCheck: true, ignoreDiscontent: true },
  );
}

function createVampireUnifiedGachaMock(seed = {}) {
  let nextRowId = 9000;
  const tables = {
    users: (seed.users || []).map((r) => ({
      linh_thach: 0,
      red_gold_crystals: 0,
      signature_tickets: 0,
      signature_pity: 0,
      signature_wishlist_pet: null,
      signature_fate_points: 0,
      ...r,
    })),
    user_pets: (seed.user_pets || []).map((r) => ({ ...r })),
    user_pet_items: (seed.user_pet_items || []).map((r) => ({ ...r })),
    user_domains: (seed.user_domains || []).map((r) => ({
      quantity: 1,
      is_equipped: false,
      is_unique: false,
      is_signature_domain: false,
      signature_stage: 0,
      signature_refine: 0,
      enchant_grade: 'D',
      ...r,
    })),
    explorer_expeditions: (seed.explorer_expeditions || []).map((r) => ({ ...r })),
  };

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
        if (wantMaybeSingle || wantSingle) return { data: rows[0] || null, error: null };
        return { data: rows, error: null };
      }
      if (action === 'insert') {
        const added = [];
        for (const r of insertRows) {
          const obj = { id: r.id ?? (++nextRowId), ...r };
          list.push(obj);
          added.push({ ...obj });
        }
        return { data: added, error: null };
      }
      if (action === 'update') {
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
      select() { if (action === 'select') return q; return q; },
      insert(rows) { action = 'insert'; insertRows = Array.isArray(rows) ? rows : [rows]; return q; },
      update(p) { action = 'update'; patch = { ...p }; return q; },
      delete() { action = 'delete'; return q; },
      eq(col, val) { filters.push({ op: 'eq', col, val }); return q; },
      in(col, val) { filters.push({ op: 'in', col, val }); return q; },
      is(col, val) { filters.push({ op: 'is', col, val }); return q; },
      order() { return q; },
      limit() { return q; },
      maybeSingle() { wantMaybeSingle = true; return execute(); },
      single() { wantSingle = true; return execute(); },
      then(resolve, reject) { return execute().then(resolve, reject); },
    };
    return q;
  }

  const rpc = async (fnName, args = {}) => {
    if (fnName === 'rpc_adjust_user_signature_tickets') {
      const u = tables.users.find((x) => String(x.user_id) === String(args.p_user_id));
      if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
      const next = Number(u.signature_tickets || 0) + Number(args.p_delta || 0);
      if (next < 0) return { data: [{ ok: false, new_balance: Number(u.signature_tickets || 0), error: 'INSUFFICIENT_SIGNATURE_TICKETS' }], error: null };
      u.signature_tickets = next;
      return { data: [{ ok: true, new_balance: next, error: null }], error: null };
    }
    if (fnName === 'rpc_adjust_user_linh_thach') {
      const u = tables.users.find((x) => String(x.user_id) === String(args.p_user_id));
      if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
      const next = Number(u.linh_thach || 0) + Number(args.p_delta || 0);
      if (next < 0) return { data: [{ ok: false, new_balance: Number(u.linh_thach || 0), error: 'INSUFFICIENT_LT' }], error: null };
      u.linh_thach = next;
      return { data: [{ ok: true, new_balance: next, error: null }], error: null };
    }
    if (fnName === 'rpc_adjust_user_red_gold_crystals') {
      const u = tables.users.find((x) => String(x.user_id) === String(args.p_user_id));
      if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
      const next = Number(u.red_gold_crystals || 0) + Number(args.p_delta || 0);
      if (next < 0) return { data: [{ ok: false, new_balance: Number(u.red_gold_crystals || 0), error: 'INSUFFICIENT_CRYSTALS' }], error: null };
      u.red_gold_crystals = next;
      return { data: [{ ok: true, new_balance: next, error: null }], error: null };
    }
    return { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${fnName}` } };
  };

  return { from: makeQuery, rpc, tables };
}

test('1. 5 Vampires & 15 Huyết Vực Cứu Cực catalog, Batch 1 JSON verbatim parity, frames, /quanli & 0 pictographs', () => {
  assert.equal(vampCat.V30_VAMPIRE_PETS.length, 5, 'Expected exactly 5 Vampire pets');
  assert.equal(vampCat.V30_VAMPIRE_SIGNATURE_DOMAINS.length, 15, 'Expected exactly 15 Huyết Vực Cứu Cực items');
  assert.equal(vampCat.VAMPIRE_PHAP_BAO_SIG_MULT, 0.70, 'VAMPIRE_PHAP_BAO_SIG_MULT must be 0.70');

  // Verify sig_domain_nu_so uses Thánh Vực, NEVER Hỗn Độn Vực
  const nuSoDom = cat.DOMAIN_BY_ID.sig_domain_nu_so;
  assert.ok(nuSoDom, 'sig_domain_nu_so must exist in DOMAIN_BY_ID');
  assert.equal(nuSoDom.element, 'Thánh Vực', 'sig_domain_nu_so MUST use Thánh Vực, NEVER Hỗn Độn Vực');
  assert.notEqual(nuSoDom.element, 'Hỗn Độn Vực');
  assert.equal(nuSoDom.is_signature_domain, true);
  assert.equal(nuSoDom.is_cuu_cuc_domain, true);
  assert.equal(nuSoDom.drop_rate, 0);

  const frameMetrics = JSON.parse(fs.readFileSync(METRICS_JSON_PATH, 'utf8'));

  for (const id of VAMPIRE_IDS) {
    const expected = VAMPIRE_DOMAIN_SLUGS[id];
    const pet = cat.PET_BY_TYPE[id];
    const evo = cat.ALL_PET_EVOLUTIONS[id];
    const hn = cat.ALL_V20_HON_NGUYEN_BY_PET[id];
    const gen = GENESIS_SKILL_REGISTRY[id];

    assert.equal(vampCat.isVampirePetType(id), true, `isVampirePetType(${id}) must be true`);
    assert.ok(pet, `Missing Vampire pet in PET_BY_TYPE: ${id}`);
    assert.equal(pet.element, expected.petElement);
    assert.equal(pet.is_vampire, true);
    assert.equal(pet.species_tag, 'vampire');
    assert.equal(pet.is_unique, true);
    assert.equal(cat.MYTHIC_UNIQUE_PET_TYPES.has(id), true);
    assert.ok(evo && evo.ultimate && evo.stat_mult, `Missing Chân Thần evolution for ${id}`);
    assert.ok(hn && hn.hon_nguyen_name && hn.stat_mult, `Missing Hồn Nguyên evolution for ${id}`);
    assert.ok(gen && gen.name && gen.desc, `Missing Genesis skill for ${id}`);
    assert.ok(V13_PET_HAX[id], `Missing V13_PET_HAX for ${id}`);

    // 3 Huyết Vực Cứu Cực wired into DOMAIN_BY_ID, DIVINE_SENSE_BY_ID, DIVINE_REALM_BY_ID
    const domId = `sig_domain_${expected.slug}`;
    const senseId = `sig_sense_${expected.slug}`;
    const realmId = `sig_realm_${expected.slug}`;
    const dom = cat.DOMAIN_BY_ID[domId];
    const sense = cat.DIVINE_SENSE_BY_ID[senseId];
    const realm = cat.DIVINE_REALM_BY_ID[realmId];
    assert.ok(dom, `Missing ${domId} in DOMAIN_BY_ID`);
    assert.ok(sense, `Missing ${senseId} in DIVINE_SENSE_BY_ID`);
    assert.ok(realm, `Missing ${realmId} in DIVINE_REALM_BY_ID`);
    assert.equal(dom.element, expected.domElement);
    assert.equal(dom.owner_pet_id, id);
    assert.equal(sense.owner_pet_id, id);
    assert.equal(realm.owner_pet_id, id);

    // Frames & metrics
    assert.ok(bondCat.PET_BOND_FRAME_PET_TYPES.includes(id), `${id} missing from PET_BOND_FRAME_PET_TYPES`);
    assert.ok(cat.AVATAR_FRAME_BY_ID[`frame_bond_${id}`], `Missing frame_bond_${id}`);
    assert.ok(cat.AVATAR_FRAME_BY_ID[`frame_hon_nguyen_${id}`], `Missing frame_hon_nguyen_${id}`);
    assert.ok(frameMetrics[`frame_bond_${id}`], `Missing frame metrics for frame_bond_${id}`);
    assert.ok(frameMetrics[`frame_hon_nguyen_${id}`], `Missing frame metrics for frame_hon_nguyen_${id}`);

    // /quanli species & taste profiles
    const spTag = shopCat.resolvePetSpeciesTag(pet);
    assert.ok(shopCat.SPECIES_TAGS_11.includes(spTag), `Invalid /quanli species tag ${spTag} on ${id}`);
    assert.ok(shopCat.PET_TASTE_BY_TYPE[id]?.favorite_shops?.length >= 3, `Missing /quanli taste for ${id}`);
    assert.ok(shopCat.GUESTBOOK_ENTRIES.some((g) => g.pet_type === id), `Missing ${id} in GUESTBOOK_ENTRIES`);

    // Live Discord emoji fallback tags
    for (const ek of [id, `${id}_evo`, `${id}_hn`, `${domId}_s3`, `${senseId}_s3`, `${realmId}_s3`]) {
      assert.match(eh.em(ek), DISCORD_EMOJI_TAG_RE, `em('${ek}') failed to resolve`);
    }

    // Zero raw Windows Unicode pictographs
    const blob = `${pet.pet_name} ${pet.hax_skill} ${pet.hax_description} ${evo.evolved_name} ${evo.ultimate.name} ${evo.ultimate.desc} ${hn.hon_nguyen_name} ${gen.name} ${gen.desc} ${dom.name} ${dom.buff_desc} ${dom.debuff_desc} ${sense.name} ${sense.desc} ${realm.name} ${realm.desc}`;
    assert.equal(EMOJI_PICTOGRAPH_RE.test(blob), false, `Raw Unicode pictograph detected on ${id}`);
  }

  // Exact Batch_1_Vampire_Faction_75.json parity when present
  if (fs.existsSync(BATCH1_JSON_PATH)) {
    const batch1 = JSON.parse(fs.readFileSync(BATCH1_JSON_PATH, 'utf8'));
    assert.equal(batch1.items.length, 75, 'Batch 1 manifest must have 75 assets');
    for (const row of batch1.items) {
      if (row.sub_category === 'pet_base') {
        const p = cat.PET_BY_TYPE[row.id];
        assert.ok(p, `Missing Batch 1 base pet ${row.id}`);
        assert.equal(p.element, row.element);
        assert.equal(`assets/${p.image_file}`, row.target_rel_path);
      } else if (row.sub_category === 'huyet_vuc_domain') {
        const baseId = row.id.replace(/_s[123]$/, '');
        const d = cat.DOMAIN_BY_ID[baseId];
        assert.ok(d, `Missing Batch 1 domain ${baseId}`);
        assert.equal(d.element, row.element);
        assert.equal(d.owner_pet_id, row.owner_pet_id);
        const st = Number(row.id.slice(-1));
        assert.equal(d.stage_assets[st], row.target_rel_path);
      } else if (row.sub_category === 'huyet_vuc_sense') {
        const baseId = row.id.replace(/_s[123]$/, '');
        const s = cat.DIVINE_SENSE_BY_ID[baseId];
        assert.ok(s, `Missing Batch 1 sense ${baseId}`);
        assert.equal(s.owner_pet_id, row.owner_pet_id);
        const st = Number(row.id.slice(-1));
        assert.equal(s.stage_assets[st], row.target_rel_path);
      } else if (row.sub_category === 'huyet_vuc_realm') {
        const baseId = row.id.replace(/_s[123]$/, '');
        const r = cat.DIVINE_REALM_BY_ID[baseId];
        assert.ok(r, `Missing Batch 1 realm ${baseId}`);
        assert.equal(r.owner_pet_id, row.owner_pet_id);
        const st = Number(row.id.slice(-1));
        assert.equal(r.stage_assets[st], row.target_rel_path);
      }
    }
  }
});

test('2. test_vampire_70pct_relic_cache_isolation_between_vampire_and_non_vampire (6-Cứu-Cực Rule, 0% Pháp Bảo Set, 100% Huyết Vực Set, __vamp70 Isolation)', async () => {
  const sigWeapon = cat.EQUIPMENT_BY_ID.sig_weapon_bach_de_kiem_ho_quan;
  const angelWeapon = cat.EQUIPMENT_BY_ID.sig_weapon_loi_phat_angel;
  const angelGem = cat.EQUIPMENT_BY_ID.sig_gem_doa_lac_angel;
  const angelSoul = cat.EQUIPMENT_BY_ID.sig_soul_tinh_khong_angel;

  // 2a. Cache key MUST append '__vamp70' for Vampire and NEVER for non-Vampire
  const pieceS3 = { ...sigWeapon, signature_stage: 3, signature_refine: 1, enchant_grade: 'S' };
  const vampKey = getEquipHaxCacheKey(pieceS3, 'huyet_to_nu_so_vampire');
  const otherKey = getEquipHaxCacheKey(pieceS3, 'loi_phat_angel');
  const ownKey = getEquipHaxCacheKey(pieceS3, 'bach_de_kiem_ho_quan');
  assert.ok(vampKey.endsWith('__vamp70'), `Expected '__vamp70' suffix for Vampire, got ${vampKey}`);
  assert.ok(!otherKey.endsWith('__vamp70'), `Non-Vampire off-owner key must NOT contain '__vamp70', got ${otherKey}`);
  assert.ok(!ownKey.endsWith('__vamp70'), `Non-Vampire owner key must NOT contain '__vamp70', got ${ownKey}`);

  // 2b. Exact 0.70x HAX on Vampire vs immediate 1.00x HAX on non-Vampire in same process!
  const vampHax = getEquipV13HaxEntry(pieceS3, 'huyet_to_nu_so_vampire');
  const otherHax = getEquipV13HaxEntry(pieceS3, 'loi_phat_angel');
  const ownHax = getEquipV13HaxEntry(pieceS3, 'bach_de_kiem_ho_quan');
  assert.equal(vampHax.defPiercePct, Number((otherHax.defPiercePct * 0.70).toFixed(4)));
  assert.equal(vampHax.shieldPiercePct, Number((otherHax.shieldPiercePct * 0.70).toFixed(4)));
  assert.equal(otherHax.defPiercePct, 0.52, 'Non-Vampire off-owner HAX must stay 1.00x (0.52) after Vampire lookup');
  assert.equal(ownHax.defPiercePct, 0.58, 'Owner Stage-3 HAX must stay 1.00x (0.58) after Vampire lookup');

  // 2c. Exact 0.70x stats on Vampire wearing Cứu Cực Pháp Bảo (including Angel Universal — NO 1.14x!) vs 1.00x/1.14x on non-Vampire
  const vampAngelStats = cat.getSignatureRelicStageStats(angelWeapon, 3, true, 1, 'huyet_to_nu_so_vampire');
  const nonVampAngelStats = cat.getSignatureRelicStageStats(angelWeapon, 3, true, 1, 'bach_de_kiem_ho_quan');
  assert.equal(vampAngelStats.totalMult, 0.70, 'Vampire wearing Angel Universal Relic MUST be clamped to 0.70x');
  assert.equal(vampAngelStats.bonus_atk, Math.round(angelWeapon.bonus_atk * 0.70));
  assert.equal(nonVampAngelStats.totalMult, 1.14, 'Non-Vampire wearing Angel Universal Relic MUST remain 1.14x');

  // 2d. ZERO Pháp Bảo Set Bonus on Vampire (no Signature Pháp Bảo set, no Angel Universal 2/3, excluded from 5/5 Elemental Set!)
  const vampWith3AngelSig = evaluateSignatureSetBonus({
    pet: { pet_type: 'huyet_to_nu_so_vampire', rarity_key: 'hon_nguyen', is_evolved: true, is_hon_nguyen: true },
    equipment: {
      weapon: { ...angelWeapon, signature_stage: 3 },
      gem: { ...angelGem, signature_stage: 3 },
      soul: { ...angelSoul, signature_stage: 3 },
    },
    domainLoadout: { domain: null, sense: null, realm: null },
  });
  assert.equal(vampWith3AngelSig.active, false, 'Vampire wearing 3 Angel Cứu Cực Pháp Bảo with 0 Huyết Vực MUST get 0% Pháp Bảo Set Bonus');
  assert.equal(vampWith3AngelSig.angelUniversalSetActive, false);
  assert.equal(vampWith3AngelSig.statBonusPct, 0);
  assert.equal(vampWith3AngelSig.spdBonusPct, 0);

  // Exclude is_signature Pháp Bảo from 5/5 Elemental Set on Vampire!
  const fireSigW = cat.EQUIPMENT_BY_ID.sig_weapon_xich_diem_phuong_hoang_co;
  const fireSigG = cat.EQUIPMENT_BY_ID.sig_gem_xich_diem_phuong_hoang_co;
  const fireSigS = cat.EQUIPMENT_BY_ID.sig_soul_xich_diem_phuong_hoang_co;
  const vampElemWithSigGear = evaluateSetBonus({
    pet: { pet_type: 'xich_hong_cong_chua_vampire', element: 'Hỏa', rarity_key: 'hon_nguyen' },
    equipment: { weapon: fireSigW, gem: fireSigG, soul: fireSigS },
    domainLoadout: { domain: null, sense: null, realm: null },
  });
  assert.equal(vampElemWithSigGear.active, false, 'Cứu Cực Pháp Bảo must NOT count toward Elemental Set on Vampire');

  // Normal non-signature Pháp Bảo STILL works at 100% and counts toward Elemental Set on Vampire!
  const normalFireW = cat.EQUIPMENT_CATALOG.find((e) => !e.is_signature && e.item_type === 'weapon' && e.element === 'Hỏa' && e.rarity_key === 'mythic');
  const normalFireG = cat.EQUIPMENT_CATALOG.find((e) => !e.is_signature && e.item_type === 'gem' && e.element === 'Hỏa' && e.rarity_key === 'mythic');
  const normalFireS = cat.EQUIPMENT_CATALOG.find((e) => !e.is_signature && e.item_type === 'soul' && e.element === 'Hỏa' && e.rarity_key === 'mythic');
  const vampElemWithNormalGear = evaluateSetBonus({
    pet: { pet_type: 'xich_hong_cong_chua_vampire', element: 'Hỏa', rarity_key: 'hon_nguyen' },
    equipment: { weapon: normalFireW, gem: normalFireG, soul: normalFireS },
    domainLoadout: { domain: cat.DOMAIN_BY_ID.sig_domain_cong_chua, sense: null, realm: null },
  });
  assert.equal(vampElemWithNormalGear.active, true, 'Normal non-signature Pháp Bảo MUST count normally toward 5/5 Elemental Set on Vampire');
  assert.equal(vampElemWithNormalGear.count, 5);

  // 2e. 100% Huyết Vực Signature Set Bonus (1/3, 2/3, 3/3) on Owner Vampire
  const nuSoDom = vampCat.V30_VAMPIRE_SIG_DOMAINS_BY_PET.huyet_to_nu_so_vampire;
  const set1 = evaluateSignatureSetBonus({
    pet: { pet_type: 'huyet_to_nu_so_vampire', rarity_key: 'hon_nguyen', is_evolved: true, is_hon_nguyen: true },
    equipment: { weapon: angelWeapon, gem: angelGem, soul: angelSoul },
    domainLoadout: { domain: nuSoDom.domain, sense: null, realm: null },
  });
  const set2 = evaluateSignatureSetBonus({
    pet: { pet_type: 'huyet_to_nu_so_vampire', rarity_key: 'hon_nguyen', is_evolved: true, is_hon_nguyen: true },
    equipment: { weapon: angelWeapon, gem: angelGem, soul: angelSoul },
    domainLoadout: { domain: nuSoDom.domain, sense: nuSoDom.sense, realm: null },
  });
  const set3 = evaluateSignatureSetBonus({
    pet: { pet_type: 'huyet_to_nu_so_vampire', rarity_key: 'hon_nguyen', is_evolved: true, is_hon_nguyen: true },
    equipment: { weapon: angelWeapon, gem: angelGem, soul: angelSoul },
    domainLoadout: { domain: nuSoDom.domain, sense: nuSoDom.sense, realm: nuSoDom.realm },
  });
  assert.equal(set1.statBonusPct, 15);
  assert.equal(set1.bondResonancePct, 20);
  assert.equal(set2.statBonusPct, 28);
  assert.equal(set2.defPiercePct, 12);
  assert.equal(set2.bonusStartingLinhMach, 1);
  assert.equal(set3.statBonusPct, 45);
  assert.equal(set3.bondResonancePct, 20);
  assert.equal(set3.defPiercePct, 20);
  assert.equal(set3.bonusStartingLinhMach, 2);
  assert.equal(set3.skillPowerBonusPct, 15);
  assert.equal(set3.truTienMaxLockTurns, 1);
  assert.equal(set3.daoHoTuyetDoi, true);
  assert.equal(set3.synchronizedAll3, true);

  // 2f. Same-battle isolation between Vampire and Non-Vampire wearing exact same sig_weapon_bach_de_kiem_ho_quan!
  const vampUnit = await compileFullHnUnit('huyet_to_nu_so_vampire', 'attacker', {
    equipIds: ['sig_weapon_bach_de_kiem_ho_quan', 'sig_gem_doa_lac_angel', 'sig_soul_tram_nguyet_elf'],
  });
  const nonVampUnit = await compileFullHnUnit('bach_de_kiem_ho_quan', 'defender');
  const vampHaxList = getCombatantV13HaxList(vampUnit);
  const nonVampHaxList = getCombatantV13HaxList(nonVampUnit);
  const vampW = vampHaxList.find((x) => x.id === 'sig_weapon_bach_de_kiem_ho_quan');
  const nonVampW = nonVampHaxList.find((x) => x.id === 'sig_weapon_bach_de_kiem_ho_quan');
  assert.ok(vampW && nonVampW);
  assert.equal(vampUnit._v13W, 'sig_weapon_bach_de_kiem_ho_quan__sig1__off__vamp70');
  assert.equal(nonVampUnit._v13W, 'sig_weapon_bach_de_kiem_ho_quan__sig3__own');
  assert.equal(vampW.defPiercePct, Number((0.52 * 0.70).toFixed(4)));
  assert.equal(nonVampW.defPiercePct, 0.58);

  // Also verify Vampire collects 3 Stage-3 Huyết Vực Ultimates & 3 Stage-3 Genesis axes!
  assert.equal(getActiveSignatureRelicUltimates(vampUnit).length, 3, 'Vampire with 3 Stage-3 Huyết Vực must collect 3 Huyết Vực Ultimates');
  assert.equal(getCombatantSignatureGenesisList(vampUnit).length, 3, 'Vampire with 3 Stage-3 Huyết Vực must collect 3 Huyết Vực Genesis axes');

  // Verify combineModifierMaps Cứu Cực Domain caps (0.55 DEF pierce / 0.52 Shield pierce < 0.60 Fuyumi)
  const cuuCucCap = combineModifierMaps({ defPiercePct: 0.90, shieldPiercePct: 0.90 }, {}, 1.0, 1.0, { isCuuCucDomain: true });
  const fuyumiCap = combineModifierMaps({ defPiercePct: 0.90, shieldPiercePct: 0.90 }, {}, 1.0, 1.0, { isExclusiveFuyumi: true });
  assert.equal(cuuCucCap.defPiercePct, 0.55);
  assert.equal(cuuCucCap.shieldPiercePct, 0.52);
  assert.equal(fuyumiCap.defPiercePct, 0.60);
  assert.equal(fuyumiCap.shieldPiercePct, 0.60);

  // Live battle between Vampire and Non-Vampire wearing identical weapon -> zero mutation / NaN
  const bRes = await simulateBattle(structuredClone(vampUnit), structuredClone(nonVampUnit), { maxTurns: 15, rng: mkSeededRng(42) });
  assert.ok(bRes.winner && !Number.isNaN(bRes.finalHp.attacker) && !Number.isNaN(bRes.finalHp.defender));
});

test('3. Abnormal High HP & ATK vs Balanced DEF/SPD at real Lv.100 10-star compiled stats', async () => {
  const nonVampPublicIds = Object.keys(cat.V20_HON_NGUYEN_EVOLUTIONS).filter((id) => !vampCat.isVampirePetType(id));
  const baselineUnits = await Promise.all(nonVampPublicIds.map((id) => compileFullHnUnit(id)));
  const avgAtk = baselineUnits.reduce((s, u) => s + u.atk, 0) / baselineUnits.length;
  const avgDef = baselineUnits.reduce((s, u) => s + u.def, 0) / baselineUnits.length;
  const avgSpd = baselineUnits.reduce((s, u) => s + u.spd, 0) / baselineUnits.length;
  const avgHp = baselineUnits.reduce((s, u) => s + u.maxHp, 0) / baselineUnits.length;
  const maxDef = Math.max(...baselineUnits.map((u) => u.def));
  const maxSpd = Math.max(...baselineUnits.map((u) => u.spd));

  for (const vId of VAMPIRE_IDS) {
    const vu = await compileFullHnUnit(vId);
    assert.equal(getTierRank(vu), 5, `${vId} must be TIER_RANK 5 (Hồn Nguyên)`);
    assert.ok(vu.maxHp > avgHp * 1.18, `${vId} maxHp (${vu.maxHp}) must be abnormally high vs avg HN (${Math.round(avgHp)})`);
    assert.ok(vu.atk > avgAtk * 1.10, `${vId} atk (${vu.atk}) must be abnormally high vs avg HN (${Math.round(avgAtk)})`);
    assert.ok(vu.def <= maxDef * 1.15 && vu.def >= avgDef * 0.80, `${vId} def (${vu.def}) should stay in balanced HN band (avg=${Math.round(avgDef)}, max=${maxDef})`);
    assert.ok(vu.spd <= maxSpd * 1.10 && vu.spd >= avgSpd * 0.78, `${vId} spd (${vu.spd}) should stay in balanced HN band (avg=${Math.round(avgSpd)}, max=${maxSpd})`);
  }
});

test('4. Domain Vein Burn (<= 2/turn, Fuyumi ∞ immune) -> Permanent Mode Shock & 100% Sustain-Killer <= 16 turns in 1v1 & 3v3', async () => {
  // 4a. Unit verify Domain Vein Burn hard cap <= 2 extra/turn & Fuyumi ∞ immunity
  const vampU = await compileFullHnUnit('huyet_to_nu_so_vampire', 'attacker');
  const enemyU = await compileFullHnUnit('thanh_linh_angel', 'defender');
  const domState = initDomainBattleState(vampU, enemyU);
  domState.attacker.activated = true;
  domState.defender.activated = true;
  const startEnemyEnergy = domState.defender.energy;
  assert.ok(startEnemyEnergy > 4 && startEnemyEnergy <= DOMAIN_ENERGY_HARD_CAP);

  const b1 = applyVampireDomainVeinBurn(domState.attacker, domState.defender, 1, { sourceLabel: 'Test1' });
  const b2 = applyVampireDomainVeinBurn(domState.attacker, domState.defender, 1, { sourceLabel: 'Test2' });
  const b3 = applyVampireDomainVeinBurn(domState.attacker, domState.defender, 1, { sourceLabel: 'Test3_OverCap' });
  assert.equal(b1.drained, 1);
  assert.equal(b2.drained, 1);
  assert.equal(b3.drained, 0, 'Domain Vein Burn MUST hard-cap extra drain at <= 2 per turn');
  assert.equal(domState.defender.energy, startEnemyEnergy - 2);

  // Fuyumi ∞ immunity
  const fuyumiU = await compileFullHnUnit('cuu_vi_hong_ho', 'defender');
  const fDomState = initDomainBattleState(vampU, fuyumiU);
  fDomState.attacker.activated = true;
  fDomState.defender.activated = true;
  const fb = applyVampireDomainVeinBurn(fDomState.attacker, fDomState.defender, 2, { sourceLabel: 'VsFuyumi' });
  assert.equal(fb.drained, 0, 'Fuyumi ∞ domain must be 100% immune to Vampire Domain Vein Burn');
  assert.equal(fDomState.defender.indestructible, true);

  // No-domain opponent -> Mode Shock locks by Turn 4
  const noDomEnemy = await compileFullHnUnit('thanh_linh_angel', 'defender', { noDomain: true });
  const noDomSim = await simulateBattle(structuredClone(vampU), structuredClone(noDomEnemy), { maxTurns: 16, rng: mkSeededRng(101) });
  assert.equal(noDomSim.winner.id, vampU.id);
  assert.ok(noDomSim.turnCount <= 16, `No-domain sustain should fall <= 16t, got ${noDomSim.turnCount}t`);

  // 4b. 1v1 Sustain-Killer Gate: ALL 4 Sustain builds defeated 100% in <= 16 turns by Vampires!
  const sustainTargets = ['thanh_linh_angel', 'hong_mong_dao_lien_co', 'dao_tri_bach_nga_co', 'thanh_thu_angel'];
  const compiledSustains = await Promise.all(sustainTargets.map((id) => compileFullHnUnit(id, 'defender')));
  const compiledVamps = await Promise.all(VAMPIRE_IDS.map((id) => compileFullHnUnit(id, 'attacker')));

  for (let vi = 0; vi < compiledVamps.length; vi += 1) {
    const vProto = compiledVamps[vi];
    for (let si = 0; si < compiledSustains.length; si += 1) {
      const sProto = compiledSustains[si];
      for (let seedIdx = 1; seedIdx <= 3; seedIdx += 1) {
        const res = simulateBattleFast(
          structuredClone(vProto),
          structuredClone(sProto),
          { maxTurns: 60, rng: mkSeededRng(7000 + vi * 97 + si * 19 + seedIdx) },
        );
        assert.equal(res.attackerWon, true, `1v1: ${vProto.petType} MUST defeat Sustain ${sProto.petType} (seed ${seedIdx})`);
        assert.ok(res.turnCount <= 16, `1v1: ${vProto.petType} vs ${sProto.petType} took ${res.turnCount}t (must be <= 16t)`);
      }
    }
  }

  // 4c. 3v3 Sustain-Killer Gate (`teamBattleService.js`): Vampire trio defeats full Sustain trio 100% in <= 16 turns!
  const vampTeam = [
    await compileFullHnUnit('huyet_to_nu_so_vampire', 'attacker', { userId: 'vt_1' }),
    await compileFullHnUnit('huyet_nguyet_ba_tuoc_vampire', 'attacker', { userId: 'vt_2' }),
    await compileFullHnUnit('xich_hong_cong_chua_vampire', 'attacker', { userId: 'vt_3' }),
  ];
  const sustainTeamA = [
    await compileFullHnUnit('thanh_linh_angel', 'defender', { userId: 'st_1' }),
    await compileFullHnUnit('hong_mong_dao_lien_co', 'defender', { userId: 'st_2' }),
    await compileFullHnUnit('dao_tri_bach_nga_co', 'defender', { userId: 'st_3' }),
  ];
  const sustainTeamB = [
    await compileFullHnUnit('thanh_thu_angel', 'defender', { userId: 'st_4' }),
    await compileFullHnUnit('thanh_linh_angel', 'defender', { userId: 'st_5' }),
    await compileFullHnUnit('hong_mong_dao_lien_co', 'defender', { userId: 'st_6' }),
  ];
  for (const [label, enemyTeam] of [['SustainTrioA', sustainTeamA], ['SustainTrioB', sustainTeamB]]) {
    for (let seedIdx = 1; seedIdx <= 3; seedIdx += 1) {
      const tRes = simulateTeamBattle(
        structuredClone(vampTeam),
        structuredClone(enemyTeam),
        { maxTurns: 60, rng: mkSeededRng(9100 + seedIdx * 31) },
      );
      assert.equal(tRes.winnerSide, 'A', `3v3: Vampire trio MUST defeat ${label} (seed ${seedIdx})`);
      assert.ok(tRes.turnCount <= 16, `3v3: Vampire trio vs ${label} took ${tRes.turnCount}t (must be <= 16t)`);
    }
  }
});

test('5. Real Lv.100 10-star 73-Pet Round-Robin (4-Faction Apex: #1 Hỗn Độn Angel >> Top 5 All-4-Factions New Pets >> #6..#20 smooth, Top 12 5 Angels + all 4 factions, Top 20 5/5/5/5) & Law 2 Fuyumi 10/10', async () => {
  // 5a. Law 2 Gate: Fuyumi Rank 6 cuu_vi_hong_ho MUST win 100% (10/10) against all 5 Gen-2 Angels, 5 Vampires, and Top 5 Elf/Kemo champions
  const fuyumiProto = await compileFullHnUnit('cuu_vi_hong_ho', 'attacker');
  assert.equal(getTierRank(fuyumiProto), 6, 'Fuyumi cuu_vi_hong_ho must be Rank 6');

  const gen2AngelIds = [
    'hon_don_so_nguyen_angel',
    'hai_trieu_thien_su_angel',
    'thanh_moc_sinh_menh_angel',
    'canh_kim_than_su_angel',
    'thien_hoa_chuc_phuc_angel',
  ];
  for (const targetId of [...gen2AngelIds, ...VAMPIRE_IDS, 'co_moc_u_lam_elf', 'quang_minh_linh_loc_co']) {
    const tProto = await compileFullHnUnit(targetId, 'defender');
    let fWins = 0;
    for (let s = 1; s <= 10; s += 1) {
      const asAtk = s <= 5;
      const res = simulateBattleFast(
        structuredClone(asAtk ? fuyumiProto : tProto),
        structuredClone(asAtk ? tProto : fuyumiProto),
        { maxTurns: 60, rng: mkSeededRng(12000 + s * 43) },
      );
      const fWon = asAtk ? res.attackerWon : !res.attackerWon;
      if (fWon) fWins += 1;
    }
    assert.equal(fWins, 10, `Law 2 violation: Fuyumi Rank 6 won ${fWins}/10 vs ${targetId} (must be 10/10)`);
  }

  // 5b. Full 73-Pet Public Hồn Nguyên Round-Robin
  const publicHnIds = Object.keys(cat.V20_HON_NGUYEN_EVOLUTIONS);
  assert.equal(publicHnIds.length, 73, `Expected 73 public Hồn Nguyên pets (68 + 5 Vampires), got ${publicHnIds.length}`);
  const protos = await Promise.all(publicHnIds.map((id) => compileFullHnUnit(id)));
  const wins = new Array(protos.length).fill(0);
  const games = new Array(protos.length).fill(0);

  for (let i = 0; i < protos.length; i += 1) {
    for (let j = i + 1; j < protos.length; j += 1) {
      for (const [a, b, sd] of [[i, j, 3000 + i * 131 + j], [j, i, 70000 + i * 131 + j]]) {
        const res = simulateBattleFast(structuredClone(protos[a]), structuredClone(protos[b]), { maxTurns: 60, rng: mkSeededRng(sd) });
        games[a] += 1;
        games[b] += 1;
        if (res.attackerWon) wins[a] += 1;
        else wins[b] += 1;
      }
    }
  }

  const board = protos.map((u, idx) => {
    const id = publicHnIds[idx];
    const m = cat.PET_BY_TYPE[id];
    const faction = m.is_angel ? 'angel' : (m.is_vampire ? 'vampire' : (m.is_elf ? 'elf' : (m.is_kemonomimi ? 'kemo' : 'beast')));
    return {
      id,
      faction,
      wr: Number(((wins[idx] / games[idx]) * 100).toFixed(1)),
      atk: u.atk,
      def: u.def,
      spd: u.spd,
      hp: u.maxHp,
    };
  });
  board.sort((a, b) => b.wr - a.wr || b.hp - a.hp);
  board.forEach((row, idx) => { row.rank = idx + 1; });

  // #1 Public Apex = hon_don_so_nguyen_angel with clear gap over #2
  const kingRow = board.find((r) => r.id === 'hon_don_so_nguyen_angel');
  assert.equal(kingRow.rank, 1, `hon_don_so_nguyen_angel MUST be Rank #1 Public, got #${kingRow.rank} (WR ${kingRow.wr}%)`);
  assert.ok(kingRow.wr >= 95.0, `hon_don_so_nguyen_angel WR must be >= 95%, got ${kingRow.wr}%`);

  const countFactions = (slice) => slice.reduce((acc, r) => {
    acc[r.faction] = (acc[r.faction] || 0) + 1;
    return acc;
  }, { angel: 0, vampire: 0, elf: 0, kemo: 0 });

  // Top 5 = 100% Ver 3.0 NEW pets covering ALL 4 factions (2 Angel + 1 Vampire + 1 Elf + 1 Kemo),
  // with clear cliffs ONLY at #1->#2 and #5->#6 and tight steps inside #2..#5 & #6..#20
  const allV30NewPetIds = new Set([
    ...VAMPIRE_IDS,
    ...Object.keys(cat.V30_GEN2_PET_BY_TYPE || {}),
    ...(Array.isArray(cat.V30_GEN2_PETS) ? cat.V30_GEN2_PETS.map((p) => p.pet_type) : []),
  ]);
  assert.equal(allV30NewPetIds.size, 20, `Expected 20 Ver 3.0 new pets (15 Gen-2 + 5 Vampires), got ${allV30NewPetIds.size}`);
  const top5 = board.slice(0, 5);
  assert.equal(
    top5.every((r) => allV30NewPetIds.has(r.id)),
    true,
    `Top 5 must be 100% Ver 3.0 NEW pets (0 Gen-1), got ${top5.map((r) => `${r.rank}:${r.id}(${r.wr}%)`).join(', ')}`,
  );
  const top5Counts = countFactions(top5);
  assert.equal(top5Counts.angel, 2, `Top 5 must have 2 Angels (#1 + #2/#3), got ${JSON.stringify(top5Counts)}`);
  assert.equal(top5Counts.vampire, 1, `Top 5 must have 1 Vampire, got ${JSON.stringify(top5Counts)}`);
  assert.equal(top5Counts.elf, 1, `Top 5 must have 1 Elf, got ${JSON.stringify(top5Counts)}`);
  assert.equal(top5Counts.kemo, 1, `Top 5 must have 1 Kemo, got ${JSON.stringify(top5Counts)}`);
  assert.ok((board[0].wr - board[1].wr) >= 4.5, `Gap #1->#2 must be >= 4.5% WR, got ${(board[0].wr - board[1].wr).toFixed(1)}%`);
  for (let k = 1; k <= 3; k += 1) {
    assert.ok((board[k].wr - board[k + 1].wr) <= 2.5, `Step #${k + 1}->#${k + 2} inside Top #2..#5 must stay tight <= 2.5%, got ${(board[k].wr - board[k + 1].wr).toFixed(1)}%`);
  }
  assert.ok((board[4].wr - board[5].wr) >= 3.5, `Gap #5->#6 must be >= 3.5% WR, got ${(board[4].wr - board[5].wr).toFixed(1)}%`);
  for (let k = 5; k < 19; k += 1) {
    assert.ok((board[k].wr - board[k + 1].wr) <= 2.5, `Step #${k + 1}->#${k + 2} inside Top #6..#20 must stay smooth <= 2.5%, got ${(board[k].wr - board[k + 1].wr).toFixed(1)}%`);
  }

  // Top 12: all 4 factions present, Angel holds full 5 Gen-2 slots (most), each rival faction >= 2
  const top12Counts = countFactions(board.slice(0, 12));
  assert.equal(top12Counts.angel, 5, `Top 12 must have 5 Angels, got ${JSON.stringify(top12Counts)}`);
  assert.ok(
    gen2AngelIds.every((aid) => board.slice(0, 12).some((r) => r.id === aid)),
    `All 5 Gen-2 Angels must sit inside Top 12`,
  );
  assert.ok(top12Counts.vampire >= 2 && top12Counts.elf >= 2 && top12Counts.kemo >= 2, `Top 12 must include all 4 factions (>=2 each), got ${JSON.stringify(top12Counts)}`);

  // Top 20: balanced exact 5 Angel + 5 Vampire + 5 Elf + 5 Kemo; Angel mean WR highest > Vampire ≈ Kemo ≈ Elf; Nữ Sơ leads Vampire in Top 5
  const top20 = board.slice(0, 20);
  const top20Counts = countFactions(top20);
  assert.equal(top20Counts.angel, 5, `Top 20 Angel count must be 5, got ${JSON.stringify(top20Counts)}`);
  assert.equal(top20Counts.vampire, 5, `Top 20 Vampire count must be 5, got ${JSON.stringify(top20Counts)}`);
  assert.equal(top20Counts.elf, 5, `Top 20 Elf count must be 5, got ${JSON.stringify(top20Counts)}`);
  assert.equal(top20Counts.kemo, 5, `Top 20 Kemo count must be 5, got ${JSON.stringify(top20Counts)}`);

  const meanWr = (faction) => {
    const rows = top20.filter((r) => r.faction === faction);
    return rows.reduce((s, r) => s + r.wr, 0) / rows.length;
  };
  const angelMeanWr = meanWr('angel');
  const vampMeanWr = meanWr('vampire');
  const kemoMeanWr = meanWr('kemo');
  const elfMeanWr = meanWr('elf');
  assert.ok(
    angelMeanWr > Math.max(vampMeanWr, kemoMeanWr, elfMeanWr) + 5.0,
    `Angel mean WR (${angelMeanWr.toFixed(1)}%) must exceed Vampire (${vampMeanWr.toFixed(1)}%), Kemo (${kemoMeanWr.toFixed(1)}%) & Elf (${elfMeanWr.toFixed(1)}%) by > 5%`,
  );

  const xichHongRow = board.find((r) => r.id === 'xich_hong_cong_chua_vampire');
  assert.equal(xichHongRow.rank, 2, `xich_hong_cong_chua_vampire MUST be Rank #2 Public (#1 Vampire), got #${xichHongRow.rank} (WR ${xichHongRow.wr}%)`);
  const coMocRow = board.find((r) => r.id === 'co_moc_u_lam_elf');
  assert.equal(coMocRow.rank, 3, `co_moc_u_lam_elf MUST be Rank #3 Public (#1 Elf), got #${coMocRow.rank} (WR ${coMocRow.wr}%)`);
  for (const vId of VAMPIRE_IDS) {
    const row = board.find((r) => r.id === vId);
    assert.ok(row.rank >= 2 && row.rank <= 20, `${vId} must rank in Top #2..#20, got #${row.rank} (WR ${row.wr}%)`);
    if (vId !== 'xich_hong_cong_chua_vampire') {
      assert.ok(xichHongRow.wr >= row.wr, `Xích Hồng Đế Cơ (${xichHongRow.wr}%) must remain #1 Vampire vs ${vId} (${row.wr}%)`);
    }
  }
});

test('6. Unified /quaytran (73 Wish Pets / 219 Public Cứu Cực Items), /autoroll signature, user_domains routing & migration --dry-run', async () => {
  const summary = getSignatureRelicCatalogSummary();
  assert.equal(summary.public_total, 219, 'Unified /quaytran public_total must be 219 (204 Pháp Bảo + 15 Huyết Vực)');
  assert.equal(summary.total, 222, 'Unified total must be 222 (219 public + 3 Fuyumi exclusive)');
  assert.equal(summary.fuyumi_exclusive_total, 3);
  assert.equal(cat.PUBLIC_UNIFIED_SIGNATURE_OWNER_PET_IDS.size, 73, 'Must expose 73 public Wish Pets');

  for (const vId of VAMPIRE_IDS) {
    assert.equal(assertValidPublicWishlistPet(vId).ok, true, `${vId} must be valid /quaytran Wish Pet`);
  }
  assert.equal(assertValidPublicWishlistPet('cuu_vi_hong_ho').ok, false);

  const uid = '880000000000000009';
  const db = createVampireUnifiedGachaMock({
    users: [{
      user_id: uid,
      linh_thach: 500_000,
      red_gold_crystals: 500,
      signature_tickets: 50,
      signature_pity: 9579,
      signature_fate_points: 0,
      signature_wishlist_pet: null,
    }],
    user_pets: [{
      pet_id: 901,
      user_id: uid,
      pet_type: 'huyet_to_nu_so_vampire',
      pet_name: 'Huyết Tổ - Nữ Sơ Chân Tổ Hoàng',
      is_evolved: true,
      is_hon_nguyen: true,
    }],
  });

  __setSupabaseMockForSignatureRelics(db);
  try {
    const setWish = await setSignatureWishlistPet(uid, { petType: 'huyet_to_nu_so_vampire' });
    assert.equal(setWish.success, true);
    assert.equal(setWish.wishlist_pet_type, 'huyet_to_nu_so_vampire');

    const hub = await getSignatureGachaHub(uid);
    assert.equal(hub.success, true);
    assert.equal(hub.total_public_count, 219);
    assert.equal(hub.wishlist_options.length, 73);
    assert.equal(hub.can_roll, true);

    // Roll 1 at hard pity 9579 -> guarantees Vampire Huyết Vực drop into user_domains!
    const roll1 = await rollSignatureGacha(uid, { count: 1, payWith: 'tickets', rng: () => 0.01 });
    assert.equal(roll1.success, true);
    assert.equal(roll1.cuu_cuc_drops, 1);
    const drop1 = roll1.results[0];
    assert.ok(['sig_domain_nu_so', 'sig_sense_nu_so', 'sig_realm_nu_so'].includes(drop1.item_id), `Unexpected drop ${drop1.item_id}`);
    assert.equal(drop1.is_signature_domain, true);
    assert.equal(drop1.storage_table, 'user_domains');
    assert.equal(db.tables.user_domains.length, 1, 'Vampire Huyết Vực MUST be stored in public.user_domains');
    assert.equal(db.tables.user_pet_items.filter((x) => x.item_id === drop1.item_id).length, 0, 'Huyết Vực must NOT be inserted into user_pet_items');
    assert.equal(db.tables.user_domains[0].is_signature_domain, true);
    assert.equal(db.tables.user_domains[0].signature_stage, 1);
    assert.equal(db.tables.user_domains[0].signature_refine, 1);

    // Duplicate drop refines R1 -> R2 in user_domains (quantity stays 1)
    db.tables.users[0].signature_pity = 9579;
    // Set other 2 slots R5 so roll hits drop1 again
    for (const otherId of ['sig_domain_nu_so', 'sig_sense_nu_so', 'sig_realm_nu_so'].filter((x) => x !== drop1.item_id)) {
      const kind = otherId.startsWith('sig_domain_') ? 'domain' : (otherId.startsWith('sig_sense_') ? 'sense' : 'realm');
      db.tables.user_domains.push({
        id: db.tables.user_domains.length + 9501,
        user_id: uid,
        entity_kind: kind,
        entity_id: otherId,
        quantity: 1,
        is_equipped: false,
        is_unique: false,
        is_signature_domain: true,
        signature_stage: 1,
        signature_refine: 5,
        enchant_grade: 'S',
      });
    }
    const roll2 = await rollSignatureGacha(uid, { count: 1, payWith: 'tickets', rng: () => 0.01 });
    assert.equal(roll2.success, true);
    assert.equal(roll2.results[0].item_id, drop1.item_id);
    assert.equal(roll2.results[0].from_refine, 1);
    assert.equal(roll2.results[0].to_refine, 2);
    const updatedDomRow = db.tables.user_domains.find((r) => r.entity_id === drop1.item_id);
    assert.equal(updatedDomRow.signature_refine, 2);
    assert.equal(updatedDomRow.quantity, 1);

    // Awaken Stage 1 -> 2 -> 3 in user_domains
    const aw2 = await awakenSignatureRelic(uid, { itemId: drop1.item_id });
    assert.equal(aw2.success, true, `Awaken S1->S2 failed: ${aw2.message}`);
    assert.equal(aw2.to_stage, 2);
    assert.equal(db.tables.user_domains.find((r) => r.entity_id === drop1.item_id).signature_stage, 2);

    const aw3 = await awakenSignatureRelic(uid, { itemId: drop1.item_id });
    assert.equal(aw3.success, true, `Awaken S2->S3 failed: ${aw3.message}`);
    assert.equal(aw3.to_stage, 3);
    assert.ok(aw3.genesis, 'Stage 3 Huyết Vực awaken must return unlocked Genesis meta');
    assert.equal(db.tables.user_domains.find((r) => r.entity_id === drop1.item_id).signature_stage, 3);

    // /autoroll pool:'signature' matches Vampire Huyết Vực drop cleanly
    db.tables.users[0].signature_pity = 9579;
    const autoRes = await autoRollGacha(uid, {
      pool: 'signature',
      target: 'cuu_cuc',
      maxRolls: 10,
      useTicket: true,
      skipCooldown: true,
      testCtx: {
        getBalance: async () => Number(db.tables.users[0].linh_thach || 0),
        runBatch: (batchCount) => rollSignatureGacha(uid, {
          count: batchCount,
          payWith: 'tickets',
          wishlistPet: 'huyet_to_nu_so_vampire',
          rng: () => 0.01,
        }),
      },
    });
    assert.equal(autoRes.success, true, `autoRollGacha failed: ${autoRes.message}`);
    assert.equal(autoRes.target_hit, true, '/autoroll pool:signature must match Vampire Huyết Vực Cứu Cực');
  } finally {
    __setSupabaseMockForSignatureRelics(undefined);
  }

  // Migration DDL & --dry-run check
  const stmts = buildV30VampireDomainsMigrationStatements('tuf');
  const fullSql = stmts.join('\n');
  assert.match(fullSql, /signature_stage\s+SMALLINT/i);
  assert.match(fullSql, /signature_refine\s+SMALLINT/i);
  assert.match(fullSql, /enchant_grade\s+TEXT/i);
  assert.match(fullSql, /is_signature_domain\s+BOOLEAN/i);
  assert.match(fullSql, /rpc_claim_signature_domain_drop/i);
  const dryOut = execFileSync(process.execPath, [path.join(WORKTREE_ROOT, 'scripts/migrate_v3_0_vampire_domains.mjs'), '--dry-run'], { encoding: 'utf8' });
  assert.match(dryOut, /DRY-RUN|dry-run/i);
});

test('7. Review Fix Round 1 Regressions: #74 reactive counter, 0 Huyết Vực keySet collisions, tiered domain pierce caps, clean genesis state & /profile parity', async () => {
  // 7a. Critical #1: #74 u_huyet_co_nuong_vampire reactive onPostDamage fires live when attacked
  const coNuong = await compileFullHnUnit('u_huyet_co_nuong_vampire', 'defender');
  const attacker = await compileFullHnUnit('thien_hoa_chuc_phuc_angel', 'attacker');
  initGenesisBattleState([attacker], [coNuong], { mode: 'pvp' });
  const prevAtkHp = attacker.currentHp;
  const postEvents = triggerGenesisPostDamage(
    coNuong,
    attacker,
    { damage: 5000, hpLoss: 5000, nullified: false, isCrit: false },
    mkSeededRng(17),
    { turnNumber: 2, fastMode: false, allies: [attacker], enemies: [coNuong] },
  );
  assert.ok(
    postEvents.some((e) => e.actor === coNuong.id && /Bỉ Ngạn Huyết Vụ Phản Kích/.test(String(e.skill || ''))),
    `Expected Bỉ Ngạn Huyết Vụ Phản Kích reactive counter event, got: ${JSON.stringify(postEvents)}`,
  );
  assert.ok(attacker.currentHp < prevAtkHp, 'Reactive counter must deal real Genesis damage to attacker');

  // 7b. Important #2: Zero keySet collisions across ALL 15 Huyết Vực & all mythic/V3.0 domains/senses/realms
  const domKeyFn = (d) => `B:${Object.keys(d.buffs || {}).sort().join(',')}|D:${Object.keys(d.debuffs || {}).sort().join(',')}`;
  const senseKeyFn = (s) => Object.keys(s.extra_buffs || {}).sort().join(',');
  const realmKeyFn = (r) => Object.keys(r.extra_debuffs || {}).sort().join(',');

  const checkNoCollisions = (label, allItems, keyFn, idField) => {
    const byKey = new Map();
    for (const x of allItems) {
      if (x.rarity_key !== 'mythic' && x.rarity_key !== 'cuu_cuc') continue;
      const k = keyFn(x);
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(x[idField]);
    }
    for (const v of allItems.filter((x) => x.is_signature_domain)) {
      const k = keyFn(v);
      const matches = byKey.get(k) || [];
      assert.equal(matches.length, 1, `${label} keySet collision for ${v[idField]} (${k}): ${matches.join(', ')}`);
    }
  };
  checkNoCollisions('DOMAINS', cat.DOMAIN_CATALOG, domKeyFn, 'domain_id');
  checkNoCollisions('SENSES', cat.DIVINE_SENSE_CATALOG, senseKeyFn, 'sense_id');
  checkNoCollisions('REALMS', cat.DIVINE_REALM_CATALOG, realmKeyFn, 'realm_id');

  // 7c. Important #3: resolveSideModifiers() exports isCuuCucDomain/isV30PlusDomain & haxEngine enforces tiered pierce caps (0.45/0.40 < 0.52/0.48 < 0.55/0.52 < 0.60/0.60)
  const mkDomSide = (domainObj) => ({
    hasDomain: true,
    activated: true,
    energy: 10,
    maxEnergy: 10,
    domain: {
      name: domainObj.name || 'Test Domain',
      element: domainObj.element || 'Thánh Vực',
      buffs: { defPiercePct: 0.90, shieldPiercePct: 0.90 },
      debuffs: {},
      ...domainObj,
    },
    sense: null,
    realm: null,
    eqBonuses: { buffBonusPct: 0, debuffBonusPct: 0 },
  });
  const modStd = resolveSideModifiers(mkDomSide({ domain_id: 'domain_mythic_1' }), null);
  const modV30 = resolveSideModifiers(mkDomSide({ domain_id: 'domain_v30_u_1', is_v30_domain: true }), null);
  const modCuuCuc = resolveSideModifiers(mkDomSide({ domain_id: 'sig_domain_nu_so', rarity_key: 'cuu_cuc', is_cuu_cuc_domain: true }), null);
  const modFuyumi = resolveSideModifiers(mkDomSide({ domain_id: 'domain_fuyumi_cuu_vi_hong_mong', is_exclusive_fuyumi: true }), null);

  assert.equal(modStd.isCuuCucDomain, false);
  assert.equal(modStd.isV30PlusDomain, false);
  assert.equal(modV30.isV30PlusDomain, true);
  assert.equal(modV30.isCuuCucDomain, false);
  assert.equal(modCuuCuc.isCuuCucDomain, true);
  assert.equal(modCuuCuc.isV30PlusDomain, true);

  const probePierce = (ownMod) => {
    const dummy = { id: 'p', state: {}, domainRuntime: { own: ownMod, incomingDebuffs: {} } };
    const defP = computeEffectiveDefPiercePct(dummy, { includeActorPassives: false }).defPiercePct;
    const shP = computeEffectiveShieldPiercePct(dummy, null, { includeActorPassives: false }).shieldPiercePct;
    return { defP, shP };
  };
  const pStd = probePierce(modStd);
  const pV30 = probePierce(modV30);
  const pCuuCuc = probePierce(modCuuCuc);
  const pFuyumi = probePierce(modFuyumi);

  const assertNear = (actual, expected, msg) => assert.ok(Math.abs(actual - expected) < 1e-9, `${msg}: got ${actual}, expected ${expected}`);
  assertNear(pStd.defP, 0.45, 'Standard domain DEF pierce cap');
  assertNear(pStd.shP, 0.40, 'Standard domain Shield pierce cap');
  assertNear(pV30.defP, 0.52, 'V3.0 domain DEF pierce cap');
  assertNear(pV30.shP, 0.48, 'V3.0 domain Shield pierce cap');
  assertNear(pCuuCuc.defP, 0.55, 'Cuu Cuc domain DEF pierce cap');
  assertNear(pCuuCuc.shP, 0.52, 'Cuu Cuc domain Shield pierce cap');
  assertNear(pFuyumi.defP, 0.60, 'Fuyumi domain DEF pierce cap');
  assertNear(pFuyumi.shP, 0.60, 'Fuyumi domain Shield pierce cap');

  // 7d. Important #4 + Minor #7: applyHeal/addShield/syncVampireModeShockState before initGenesisBattleState NEVER create a partial state.genesis stub
  const freshVamp = await compileFullHnUnit('huyet_to_nu_so_vampire', 'attacker');
  const freshFoe = await compileFullHnUnit('thanh_linh_angel', 'defender');
  freshFoe.currentHp = Math.floor(freshFoe.maxHp * 0.5);
  assert.equal(freshFoe.state.genesis, null);
  applyHeal(freshFoe, 5000);
  addShield(freshFoe, 8000);
  syncVampireModeShockState(freshVamp, [freshFoe], 4, null, {});
  // Even if onGenesisHealApplied legitimately called getOrCreateGenesisState, it MUST be a complete object (never a partial `{ flags: {} }` stub)
  if (freshFoe.state.genesis !== null) {
    assert.ok(typeof freshFoe.state.genesis.cooldowns === 'object' && freshFoe.state.genesis.cooldowns !== null, 'state.genesis must have complete cooldowns');
    assert.ok(typeof freshFoe.state.genesis.triggerCounts === 'object' && freshFoe.state.genesis.triggerCounts !== null, 'state.genesis must have complete triggerCounts');
    assert.ok(Array.isArray(freshFoe.state.genesis.extraHitsQueue), 'state.genesis must have complete extraHitsQueue');
    assert.ok(freshFoe.state.genesis.baseMaxHp > 0, 'state.genesis must have valid baseMaxHp');
    assert.equal(freshFoe.state.genesis.flags?._vampRawHeal, undefined);
    assert.equal(freshFoe.state.genesis.flags?._vampRawShield, undefined);
    assert.equal(freshFoe.state.genesis.flags?._vampModeShockHealBlock, undefined);
  }
  // And on a fresh unit where Mode Shock blocks before any genesis hook runs, state.genesis stays strictly null!
  const untouchedFoe = await compileFullHnUnit('thanh_thu_angel', 'defender');
  assert.equal(untouchedFoe.state.genesis, null);
  syncVampireModeShockState(freshVamp, [untouchedFoe], 4, null, {});
  assert.equal(applyHeal(untouchedFoe, 5000), 0);
  assert.equal(untouchedFoe.state.genesis, null, 'syncVampireModeShockState + blocked applyHeal must NOT stub state.genesis');

  assert.ok(freshFoe.state._vampRawHeal >= 5000);
  assert.ok(freshFoe.state._vampRawShield >= 8000);
  assert.equal(freshFoe.state._vampModeShockHealBlock, true);
  assert.equal(applyHeal(freshFoe, 10000), 0, '_vampModeShockHealBlock must block heals directly on state');

  initGenesisBattleState([freshVamp], [freshFoe], { mode: 'pvp' });
  assert.ok(freshFoe.state.genesis && typeof freshFoe.state.genesis.cooldowns === 'object', 'initGenesisBattleState must populate cooldowns');
  assert.ok(Array.isArray(freshFoe.state.genesis.extraHitsQueue), 'initGenesisBattleState must populate extraHitsQueue');
  assert.ok(freshFoe.state.genesis.baseMaxHp > 0, 'initGenesisBattleState must populate baseMaxHp');

  resetTurnGenesisBudgets([freshVamp, freshFoe], 2);
  assert.equal(freshFoe.state._vampRawHeal, 0, 'resetTurnGenesisBudgets must reset _vampRawHeal once per turn');
  assert.equal(freshFoe.state._vampRawShield, 0, 'resetTurnGenesisBudgets must reset _vampRawShield once per turn');

  // 7e. Important #5: /profile Display & Stat Parity for Vampire wearing Angel Universal Relic + 3/3 Huyết Vực Cứu Cực
  const profUid = '990000000000000099';
  const angelCat = cat.V26_SIGNATURE_RELICS.find((r) => r.is_angel_universal_relic && r.item_type === 'weapon');
  assert.ok(angelCat && angelCat.is_angel_universal_relic, 'Must find a Gen-2 Angel Universal weapon relic');
  const angelRelicId = angelCat.item_id;

  const mkQueryChain = (rows, isSingle = false) => {
    const chain = {
      _rows: rows,
      select() { return chain; },
      eq(col, val) {
        chain._rows = chain._rows.filter((r) => String(r[col]) === String(val));
        return chain;
      },
      order() { return chain; },
      limit(n) { chain._rows = chain._rows.slice(0, n); return chain; },
      single() {
        return Promise.resolve(chain._rows.length ? { data: chain._rows[0], error: null } : { data: null, error: { code: 'PGRST116' } });
      },
      maybeSingle() {
        return Promise.resolve({ data: chain._rows[0] || null, error: null });
      },
      then(resolve, reject) {
        return Promise.resolve({ data: chain._rows, error: null }).then(resolve, reject);
      },
    };
    return chain;
  };
  const buildProfileSb = (withHuyetVuc) => ({
    from(table) {
      const dataMap = {
        users: [{ user_id: profUid, username: 'VampTest', level: 100, exp: 0, linh_thach: 100000, max_role_slots: 3 }],
        user_pets: [{
          pet_id: 7001,
          user_id: profUid,
          pet_type: 'huyet_to_nu_so_vampire',
          pet_name: 'Huyết Tổ - Nữ Sơ Chân Tổ Hoàng',
          element: 'Hỗn Độn',
          pet_rarity: 'Tối Thượng',
          level: 100,
          star: 10,
          atk: 20000,
          def: 15000,
          spd: 15000,
          enchant_grade: 'S',
          is_active: true,
          is_evolved: true,
          is_hon_nguyen: true,
        }],
        v_user_equipped_items: [{
          user_id: profUid,
          item_id: angelRelicId,
          item_name: angelCat.item_name,
          item_type: 'weapon',
          slot: 'weapon',
          rarity: 'Cứu Cực',
          element: angelCat.element,
          is_signature: true,
          signature_stage: 3,
          signature_refine: 5,
          enchant_grade: 'S',
          quantity: 1,
          bonus_atk: angelCat.bonus_atk,
          bonus_def: angelCat.bonus_def,
          bonus_spd: angelCat.bonus_spd,
          bonus_hp: angelCat.bonus_hp,
        }],
        user_pet_items: [{ user_id: profUid, item_id: angelRelicId, is_evolved: false, signature_stage: 3, signature_refine: 5 }],
        user_pet_phap_tuong: [],
        user_roles: [],
        user_domains: withHuyetVuc
          ? [
              { user_id: profUid, entity_kind: 'domain', entity_id: 'sig_domain_nu_so', quantity: 1, is_equipped: true, is_signature_domain: true, signature_stage: 3, signature_refine: 5, enchant_grade: 'S' },
              { user_id: profUid, entity_kind: 'sense', entity_id: 'sig_sense_nu_so', quantity: 1, is_equipped: true, is_signature_domain: true, signature_stage: 3, signature_refine: 5, enchant_grade: 'S' },
              { user_id: profUid, entity_kind: 'realm', entity_id: 'sig_realm_nu_so', quantity: 1, is_equipped: true, is_signature_domain: true, signature_stage: 3, signature_refine: 5, enchant_grade: 'S' },
            ]
          : [],
        explorer_expeditions: [],
        user_quanli_profiles: [],
        user_wish_buffs: [],
      };
      return mkQueryChain([...(dataMap[table] || [])]);
    },
  });

  const profNoDom = await getProfileData(profUid, { supabase: buildProfileSb(false) });
  const profWithDom = await getProfileData(profUid, { supabase: buildProfileSb(true) });

  // Vampire wearing Angel Universal relic must show [70% Huyết Tộc] copy, NEVER 1.14x Angel Universal copy
  const wEq = profWithDom.pet.equipment.weapon;
  assert.equal(wEq.signature_vampire_damped, true);
  assert.equal(wEq.signature_seal_label, cat.VAMPIRE_PHAP_BAO_DAMP_LABEL);
  assert.ok(wEq.item_name.includes(cat.VAMPIRE_PHAP_BAO_DAMP_LABEL), `Expected damp label on weapon name, got: ${wEq.item_name}`);
  assert.ok(wEq.hax_description.includes('70%'), `Expected 70% Vampire damp copy, got: ${wEq.hax_description}`);
  assert.ok(!wEq.hax_description.includes('1.14'), `Must NOT leak Angel 1.14x copy onto Vampire profile: ${wEq.hax_description}`);
  assert.ok(!wEq.hax_description.includes('Thiên Thần Vạn Tương'), `Must NOT leak Angel Universal copy onto Vampire profile: ${wEq.hax_description}`);

  // Vampire wearing 3/3 Huyết Vực Cứu Cực must include Huyết Vực bonus_atk/def/spd/hp & power on /profile
  const domAtkSum = (profWithDom.domain_loadout.domain.bonus_atk || 0)
    + (profWithDom.domain_loadout.sense.bonus_atk || 0)
    + (profWithDom.domain_loadout.realm.bonus_atk || 0);
  assert.ok(domAtkSum > 0, 'Enriched Huyết Vực Cứu Cực must carry positive Stage3xR5xS bonus_atk on /profile');
  assert.equal(profWithDom.pet.atk - profNoDom.pet.atk, domAtkSum, '/profile pet.atk must include Vampire Huyết Vực bonus_atk');
  assert.ok(profWithDom.pet.bonus_hp > profNoDom.pet.bonus_hp, '/profile pet.bonus_hp must include Vampire Huyết Vực bonus_hp');
  assert.equal(profWithDom.signature_set_bonus.tier, 'signature_domain_3', '/profile must activate 3/3 Huyết Vực Set Bonus');
  assert.equal(profWithDom.signature_set_bonus.statBonusPct, 45);
  assert.equal(profWithDom.signature_set_bonus.bondResonancePct, 20);
  assert.ok(profWithDom.pet.power > profNoDom.pet.power * 1.5, '/profile pet.power must reflect Huyết Vực stats + 3/3 Set Bonus');
});

test('8. Final Fix Wave Regressions: Critical-1 emoji aliases & sig_*_s3 domain helpers, Critical-3 /enchant Huyết Vực & /phaptuong fodder guard, Minors #5/#6/#7', async () => {
  // 8a. Critical-1: ngan_huyet_thanh_vuong_vampire _evo/_hn alias + sig_*_s3 domain/sense/realm emoji keys
  assert.equal(eh.LEGACY_TO_UID_ALIAS.ngan_huyet_thanh_vuong_vampire_evo, 'ngan_huyet_thanh_vuong_vamp_evo');
  assert.equal(eh.LEGACY_TO_UID_ALIAS.ngan_huyet_thanh_vuong_vampire_hn, 'ngan_huyet_thanh_vuong_vamp_hn');
  assert.equal(vampCat.V30_VAMPIRE_EVOLUTIONS.ngan_huyet_thanh_vuong_vampire.evo_emoji_key, 'ngan_huyet_thanh_vuong_vamp_evo');
  assert.equal(vampCat.V30_VAMPIRE_HON_NGUYEN.ngan_huyet_thanh_vuong_vampire.hn_emoji_key, 'ngan_huyet_thanh_vuong_vamp_hn');
  assert.equal(eh.petEmojiKey('ngan_huyet_thanh_vuong_vampire', true, false), 'ngan_huyet_thanh_vuong_vamp_evo');
  assert.equal(eh.petEmojiKey('ngan_huyet_thanh_vuong_vampire', true, true), 'ngan_huyet_thanh_vuong_vamp_hn');
  assert.equal(eh.domainEmojiKey('sig_domain_nu_so'), 'sig_domain_nu_so_s3');
  assert.equal(eh.senseEmojiKey('sig_sense_nu_so'), 'sig_sense_nu_so_s3');
  assert.equal(eh.realmEmojiKeyById('sig_realm_nu_so'), 'sig_realm_nu_so_s3');

  // 8b. Critical-3 DDL: migrate_v3_0_vampire_domains adds enchant_pity column onto public.user_domains
  const migSql = buildV30VampireDomainsMigrationStatements('tuf').join('\n');
  assert.match(migSql, /ADD COLUMN IF NOT EXISTS enchant_pity INTEGER NOT NULL DEFAULT 0/i);

  // 8c. Critical-3: /enchant supports Vampire Huyết Vực Cứu Cực (D -> C -> B -> A -> S, pity, absolute stone, explorer lock, rejects non-sig domain)
  const enchUid = '990123456789012345';
  const enchState = {
    users: [{ user_id: enchUid, username: 'VampEnchanter', level: 100, linh_thach: 500000 }],
    user_pets: [
      { pet_id: 7701, user_id: enchUid, pet_type: 'huyet_to_nu_so_vampire', pet_name: 'Huyết Tổ', element: 'Hỗn Độn', rarity_key: 'hon_nguyen', is_active: true, quantity: 1 },
    ],
    user_pet_items: [],
    user_domains: [
      {
        id: 8801,
        user_id: enchUid,
        entity_kind: 'domain',
        entity_id: 'sig_domain_nu_so',
        quantity: 1,
        is_equipped: true,
        is_unique: false,
        is_signature_domain: true,
        signature_stage: 3,
        signature_refine: 5,
        enchant_grade: 'D',
        enchant_pity: 0,
      },
      {
        id: 8802,
        user_id: enchUid,
        entity_kind: 'domain',
        entity_id: 'domain_mythic_1',
        quantity: 1,
        is_equipped: false,
        is_unique: false,
        is_signature_domain: false,
        enchant_grade: 'D',
        enchant_pity: 0,
      },
    ],
    user_inventory: [
      { user_id: enchUid, item_id: 'enchant_stone', quantity: 50 },
      { user_id: enchUid, item_id: 'enchant_stone_absolute', quantity: 2 },
    ],
    explorer_expeditions: [],
  };

  const makeMockDb = () => ({
    from(table) {
      const filters = [];
      let updatePayload = null;
      let insertPayload = null;
      const runSelect = () => {
        let rows = [...(enchState[table] || [])];
        for (const [k, v] of filters) rows = rows.filter((r) => String(r[k]) === String(v));
        return rows;
      };
      const exec = () => {
        if (insertPayload) {
          const arr = enchState[table] || (enchState[table] = []);
          const items = Array.isArray(insertPayload) ? insertPayload : [insertPayload];
          arr.push(...items.map((x) => ({ ...x })));
          return { data: items, error: null };
        }
        if (updatePayload) {
          const rows = enchState[table] || [];
          for (const r of rows) {
            if (filters.every(([k, v]) => String(r[k]) === String(v))) {
              Object.assign(r, updatePayload);
            }
          }
          return { data: null, error: null };
        }
        return { data: runSelect(), error: null };
      };
      const chain = {
        select: () => chain,
        eq: (k, v) => { filters.push([k, v]); return chain; },
        limit: () => chain,
        insert: (p) => { insertPayload = p; return chain; },
        update: (p) => { updatePayload = p; return chain; },
        maybeSingle: () => Promise.resolve({ data: runSelect()[0] || null, error: null }),
        single: () => Promise.resolve({ data: runSelect()[0] || null, error: null }),
        then: (res, rej) => Promise.resolve(exec()).then(res, rej),
      };
      return chain;
    },
    async rpc(fn, params) {
      if (fn === 'rpc_adjust_inventory_qty') {
        const row = enchState.user_inventory.find((r) => r.user_id === params.p_user_id && r.item_id === params.p_item_id);
        const nextQty = Number(row?.quantity || 0) + Number(params.p_delta || 0);
        if (nextQty < 0) return { data: [{ ok: false, error: 'INSUFFICIENT_QTY' }], error: null };
        if (row) row.quantity = nextQty;
        return { data: [{ ok: true, new_qty: nextQty }], error: null };
      }
      if (fn === 'rpc_adjust_user_lt') {
        const u = enchState.users.find((x) => x.user_id === params.p_user_id);
        const nextBal = Number(u?.linh_thach || 0) + Number(params.p_delta || 0);
        if (nextBal < 0) return { data: [{ ok: false, error: 'INSUFFICIENT_LT' }], error: null };
        if (u) u.linh_thach = nextBal;
        return { data: [{ ok: true, new_balance: nextBal }], error: null };
      }
      return { data: null, error: { code: 'PGRST202', message: 'unknown mock rpc' } };
    },
  });

  const mockDb = makeMockDb();
  __setSupabaseMockForInventory(mockDb);
  __setSupabaseMockForExplorer(mockDb);
  try {
    // Non-signature domain explicitly rejected
    const badDom = await enchantTarget(enchUid, 'domain', 'domain_mythic_1', { rng: () => 0.01 });
    assert.equal(badDom.success, false);
    assert.equal(badDom.error, 'DOMAIN_NOT_ENCHANTABLE');

    // Explorer busy-domain lock blocks /enchant on locked Huyết Vực
    enchState.explorer_expeditions.push({
      user_id: enchUid,
      status: 'active',
      pet_id: 1,
      locked_equip_ids: [],
      locked_domain_ids: ['sig_domain_nu_so'],
    });
    const busyDom = await enchantTarget(enchUid, 'linhvuc', 'sig_domain_nu_so', { rng: () => 0.01 });
    assert.equal(busyDom.success, false);
    assert.equal(busyDom.error, 'DOMAIN_BUSY_EXPLORING');
    enchState.explorer_expeditions.length = 0;

    // Deterministic fail increments enchant_pity without dropping grade
    const failRoll = await enchantTarget(enchUid, 'domain', 'sig_domain_nu_so', { rng: () => 0.99 });
    assert.equal(failRoll.success, true);
    assert.equal(failRoll.upgraded, false);
    assert.equal(failRoll.target_type, 'domain');
    assert.equal(failRoll.target_id, 'sig_domain_nu_so');
    assert.equal(failRoll.new_grade, 'D');
    assert.equal(failRoll.pity_count, 1);
    assert.equal(enchState.user_domains[0].enchant_pity, 1);

    // Deterministic successes D -> C -> B -> A via auto-resolve (empty type) & explicit 'domain'
    for (const expectedGrade of ['C', 'B', 'A']) {
      const okRoll = await enchantTarget(enchUid, '', 'sig_domain_nu_so', { rng: () => 0.001 });
      assert.equal(okRoll.success, true, `Upgrade to ${expectedGrade} failed: ${okRoll.message}`);
      assert.equal(okRoll.upgraded, true);
      assert.equal(okRoll.new_grade, expectedGrade);
      assert.equal(okRoll.pity_count, 0);
      assert.equal(enchState.user_domains[0].enchant_grade, expectedGrade);
    }

    // Absolute stone guarantees A -> S
    const absRoll = await enchantTarget(enchUid, 'domain', 'sig_domain_nu_so', { useAbsoluteStone: true });
    assert.equal(absRoll.success, true);
    assert.equal(absRoll.upgraded, true);
    assert.equal(absRoll.new_grade, 'S');
    assert.equal(absRoll.target_id, 'sig_domain_nu_so');
    assert.equal(enchState.user_domains[0].enchant_grade, 'S');
  } finally {
    __setSupabaseMockForInventory(undefined);
    __setSupabaseMockForExplorer(undefined);
  }

  // 8d. Critical-3: /phaptuong blocks sacrificing a Vampire pet owning ANY Huyết Vực Cứu Cực in user_domains
  const fodderVamp = { pet_id: 901, pet_type: 'huyet_to_nu_so_vampire', pet_name: 'Huyết Tổ - Nữ Sơ Chân Tổ Hoàng', is_active: false };
  const lockCheck = evaluateFodderPetSafetyLock(fodderVamp, {
    targetPetId: 900,
    userPetItems: [],
    userDomains: [{ id: 1, entity_kind: 'domain', entity_id: 'sig_domain_nu_so', quantity: 1 }],
  });
  assert.equal(lockCheck.locked, true);
  assert.equal(lockCheck.error, 'FODDER_PET_OWNS_SIGNATURE_RELIC');
  assert.equal(lockCheck.signature_domain_id, 'sig_domain_nu_so');

  // Live-DB path in ascendThaiSoPhapTuong loads user_domains and blocks Vampire fodder owning sig_domain_nu_so
  const ptUid = '990123456789012346';
  const ptTables = {
    users: [{ user_id: ptUid, username: 'PtGuardTest', linh_thach: 999999, red_gold_crystals: 500 }],
    user_inventory: [{ user_id: ptUid, item_id: 'linh_nguyen_pham', quantity: 50 }],
    user_pets: [
      { pet_id: 10, user_id: ptUid, pet_type: 'bach_ho', pet_name: 'Target', element: 'Kim', rarity_key: 'common', is_active: true, quantity: 1 },
      { pet_id: 11, user_id: ptUid, pet_type: 'huyet_to_nu_so_vampire', pet_name: 'VampFodder', element: 'Hỗn Độn', rarity_key: 'common', is_active: false, quantity: 1 },
      { pet_id: 12, user_id: ptUid, pet_type: 'bach_ho', pet_name: 'CleanFodder', element: 'Kim', rarity_key: 'common', is_active: false, quantity: 1 },
    ],
    user_pet_items: [],
    user_domains: [{ id: 55, user_id: ptUid, entity_kind: 'domain', entity_id: 'sig_domain_nu_so', quantity: 1, is_equipped: false, is_signature_domain: true }],
    user_pet_phap_tuong: [{ user_id: ptUid, pet_id: 10, pet_type: 'bach_ho', element: 'Kim', tier_key: 'common', branch_key: 'b1', branch_locked: true, power_pct: 200, upgrade_level: 10, is_thai_so: false, thai_so_level: 0 }],
    user_loadouts: [{ user_id: ptUid, pet_id: 10 }],
    user_team_tower: [],
    explorer_expeditions: [],
    user_shop_staff: [],
  };
  const ptMockDb = {
    from(table) {
      const rows = ptTables[table] || [];
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        maybeSingle: () => Promise.resolve({ data: rows[0] || null, error: null }),
        then: (res, rej) => Promise.resolve({ data: rows, error: null }).then(res, rej),
      };
      return chain;
    },
  };
  __setSupabaseMockForPhapTuong(ptMockDb);
  try {
    const blockedAsc = await ascendThaiSoPhapTuong(ptUid, { petId: 10, fodderPetIds: [11, 12] });
    assert.equal(blockedAsc.success, false);
    assert.equal(blockedAsc.error, 'FODDER_PET_OWNS_SIGNATURE_RELIC');
  } finally {
    __setSupabaseMockForPhapTuong(undefined);
  }

  // 8e. Minor #5: domainEngine splits buffCapOpts (domain+sense) vs debuffCapOpts (domain+realm)
  const mixedMod = resolveSideModifiers(
    {
      hasDomain: true,
      activated: true,
      energy: 6,
      maxEnergy: 6,
      domain: { domain_id: 'domain_mythic_1', name: 'Old', element: 'Kiếm Vực', buffs: { defPiercePct: 0.58 }, debuffs: { defDownPct: 0.40 } },
      sense: null,
      realm: { realm_id: 'sig_realm_nu_so', name: 'Huyết Cảnh', rarity_key: 'cuu_cuc', is_cuu_cuc_domain: true, debuff_boost_pct: 0.20, extra_debuffs: {} },
      eqBonuses: { buffBonusPct: 0, debuffBonusPct: 0 },
      daoApActiveTurns: 0,
    },
    null,
  );
  // Old domain + Cứu Cực realm -> buffs must stay at non-V30/non-CuuCuc cap (0.48), NOT inherit realm's 0.55!
  assert.ok(mixedMod.buffs.defPiercePct <= 0.48 + 1e-9, `Non-V30 domain buffs must stay capped at 0.48, got ${mixedMod.buffs.defPiercePct}`);

  // 8f. Minor #6: scaleVampireSignatureHax70 scales onDodgeAtkBuffMax (0.70x) while preserving integer stack limits
  const scaled = scaleVampireSignatureHax70({
    onDodgeAtkBuffMax: 0.40,
    atkStackMax: 5,
    maxStacks: 4,
    maxTriggers: 2,
    defPiercePct: 0.50,
  });
  assert.equal(scaled.onDodgeAtkBuffMax, 0.28);
  assert.equal(scaled.atkStackMax, 5);
  assert.equal(scaled.maxStacks, 4);
  assert.equal(scaled.maxTriggers, 2);
  assert.equal(scaled.defPiercePct, 0.35);

  // 8g. Minor #7: Vampire wearing Fuyumi's exclusive signature relic displays Vampire 70% copy consistently
  const fuyumiRelicId = 'sig_weapon_cuu_vi_hong_ho';
  const fuyumiCat = cat.EQUIPMENT_BY_ID[fuyumiRelicId];
  const vampFuyumiUid = '990123456789012347';
  const vampFuyumiProf = await getProfileData(vampFuyumiUid, {
    supabase: {
      from(table) {
        const dataMap = {
          users: [{ user_id: vampFuyumiUid, username: 'VampFuyumiTest', level: 100, exp: 0, linh_thach: 1000, max_role_slots: 3 }],
          user_pets: [{ pet_id: 7002, user_id: vampFuyumiUid, pet_type: 'huyet_to_nu_so_vampire', pet_name: 'Huyết Tổ', element: 'Hỗn Độn', level: 100, star: 10, atk: 20000, def: 15000, spd: 15000, enchant_grade: 'S', is_active: true, is_evolved: true, is_hon_nguyen: true }],
          v_user_equipped_items: [{ user_id: vampFuyumiUid, item_id: fuyumiRelicId, item_name: fuyumiCat.item_name, item_type: 'weapon', slot: 'weapon', rarity: 'Cứu Cực', element: fuyumiCat.element, is_signature: true, signature_stage: 3, signature_refine: 5, enchant_grade: 'S', quantity: 1, bonus_atk: fuyumiCat.bonus_atk, bonus_def: fuyumiCat.bonus_def, bonus_spd: fuyumiCat.bonus_spd, bonus_hp: fuyumiCat.bonus_hp }],
          user_pet_items: [{ user_id: vampFuyumiUid, item_id: fuyumiRelicId, is_evolved: false, signature_stage: 3, signature_refine: 5 }],
          user_pet_phap_tuong: [],
          user_roles: [],
          user_domains: [],
          explorer_expeditions: [],
          user_quanli_profiles: [],
          user_wish_buffs: [],
        };
        const rows = [...(dataMap[table] || [])];
        const chain = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          order: () => chain,
          limit: () => chain,
          single: () => Promise.resolve({ data: rows[0] || null, error: null }),
          maybeSingle: () => Promise.resolve({ data: rows[0] || null, error: null }),
          then: (res, rej) => Promise.resolve({ data: rows, error: null }).then(res, rej),
        };
        return chain;
      },
    },
  });
  assert.ok(vampFuyumiProf.pet.equipment.weapon.hax_description.includes('70%'), 'Vampire wearing Fuyumi relic must show 70% Vampire damp copy');
});

test('9. /quaytran Bể Tổng Roll Toàn Bộ (881 món: 219 Cứu Cực + 391 Pháp Bảo + 271 Lãnh Địa gồm đủ 60 Lãnh Địa Ver 3.0)', async () => {
  assert.equal(SIGNATURE_STANDARD_DOMAIN_SHARE, 0.50);
  assert.deepEqual(SIGNATURE_DOMAIN_KIND_SPLIT, { domain: 0.34, sense: 0.33, realm: 0.33 });
  assert.equal(pickSignatureDomainKind(() => 0.10), 'domain');
  assert.equal(pickSignatureDomainKind(() => 0.50), 'sense');
  assert.equal(pickSignatureDomainKind(() => 0.85), 'realm');

  const pools = buildSignatureStandardPools();
  assert.equal(pools.counts.cuu_cuc_public, 219);
  assert.equal(pools.counts.equipment_total, 391);
  assert.equal(pools.counts.domain_total, 125);
  assert.equal(pools.counts.sense_total, 73);
  assert.equal(pools.counts.realm_total, 73);
  assert.equal(pools.counts.all_domains_total, 271);
  assert.equal(pools.counts.standard_total, 662);
  assert.equal(pools.counts.public_total_all, 881);

  // Verify all 60 Ver 3.0 Lãnh Địa (30 Linh Vực + 15 Thần Thức + 15 Thần Cảnh) enter the total pool
  const allDomPool = [
    ...Object.values(pools.domainsByKindAndRarity.domain).flat(),
    ...Object.values(pools.domainsByKindAndRarity.sense).flat(),
    ...Object.values(pools.domainsByKindAndRarity.realm).flat(),
  ];
  const v30DomCount = allDomPool.filter((x) => x.is_v30_domain).length;
  assert.equal(v30DomCount, 60, `Expected all 60 Ver 3.0 Lãnh Địa in /quaytran total pool, got ${v30DomCount}`);
  assert.equal(allDomPool.some((x) => x.is_exclusive_fuyumi || x.is_signature || x.is_signature_domain || x.is_hon_nguyen_only), false);

  const summary = getSignatureRelicCatalogSummary();
  assert.equal(summary.public_total, 219);
  assert.deepEqual(summary.unified_pool_summary, pools.counts);

  const uid = '880000000000000091';
  const db = createVampireUnifiedGachaMock({
    users: [{
      user_id: uid,
      linh_thach: 500_000,
      red_gold_crystals: 100,
      signature_tickets: 30,
      signature_pity: 0,
      signature_fate_points: 0,
      signature_wishlist_pet: 'hon_don_so_nguyen_angel',
    }],
    user_pets: [],
    user_pet_items: [],
    user_domains: [],
  });

  __setSupabaseMockForSignatureRelics(db);
  try {
    const hub = await getSignatureGachaHub(uid);
    assert.equal(hub.success, true);
    assert.deepEqual(hub.unified_pool_summary, pools.counts);
    assert.match(hub.message, /BỂ TỔNG ROLL TOÀN BỘ/);
    assert.match(hub.message, /881 món công khai/);
    assert.match(hub.message, /50%\*\* Pháp Bảo \/ \*\*50%\*\* Lãnh Địa/);
    assert.equal(EMOJI_PICTOGRAPH_RE.test(hub.message), false, 'Hub must have 0 Unicode pictographs');

    // 9a. Standard Linh Vực, Thần Thức, Thần Cảnh drops + duplicate stacking in user_domains (no signature cols set)
    const seqDrops = [
      // Roll 1: mythic (0.005) -> grade (0.5) -> domain branch (0.80) -> kind 'domain' (0.10) -> idx 0 (0.0)
      0.005, 0.5, 0.80, 0.10, 0.0,
      // Roll 2: SAME mythic domain -> stacks quantity 1 -> 2
      0.005, 0.5, 0.80, 0.10, 0.0,
      // Roll 3: epic (0.05) -> grade (0.5) -> domain branch (0.70) -> kind 'sense' (0.50) -> idx 0 (0.0)
      0.05, 0.5, 0.70, 0.50, 0.0,
      // Roll 4: rare (0.20) -> grade (0.5) -> domain branch (0.90) -> kind 'realm' (0.90) -> idx 0 (0.0)
      0.20, 0.5, 0.90, 0.90, 0.0,
      // Roll 5: common (0.70) -> grade (0.5) -> equipment branch (0.20) -> idx 0 (0.0)
      0.70, 0.5, 0.20, 0.0,
    ];
    let idxDrop = 0;
    const nextRng = () => seqDrops[idxDrop++] ?? 0.5;

    const r1 = await rollSignatureGacha(uid, { count: 1, payWith: 'tickets', rng: nextRng });
    assert.equal(r1.success, true);
    assert.equal(r1.results[0].kind, 'domain');
    assert.equal(r1.results[0].entity_kind, 'domain');
    assert.equal(r1.results[0].rarity_key, 'mythic');
    assert.equal(r1.results[0].is_unique, false);
    assert.equal(r1.results[0].grade_emoji, '');
    assert.equal(r1.results[0].quantity, 1);
    assert.match(r1.message, /Linh Vực/);
    assert.equal(EMOJI_PICTOGRAPH_RE.test(r1.message), false);

    const domRow1 = db.tables.user_domains.find((d) => d.entity_id === r1.results[0].entity_id);
    assert.ok(domRow1);
    assert.equal(domRow1.source, 'signature_gacha');
    assert.equal(domRow1.quantity, 1);
    assert.equal('signature_stage' in domRow1, false, 'Standard domain insert must omit signature_stage so PG default 0 applies');
    assert.equal('signature_refine' in domRow1, false, 'Standard domain insert must omit signature_refine so PG default 0 applies');
    assert.equal('is_signature_domain' in domRow1, false, 'Standard domain insert must omit is_signature_domain so PG default false applies');

    const r2 = await rollSignatureGacha(uid, { count: 1, payWith: 'tickets', rng: nextRng });
    assert.equal(r2.success, true);
    assert.equal(r2.results[0].entity_id, r1.results[0].entity_id);
    assert.equal(r2.results[0].quantity, 2);
    assert.equal(db.tables.user_domains.find((d) => d.entity_id === r1.results[0].entity_id).quantity, 2);

    const r3 = await rollSignatureGacha(uid, { count: 1, payWith: 'tickets', rng: nextRng });
    assert.equal(r3.success, true);
    assert.equal(r3.results[0].kind, 'domain');
    assert.equal(r3.results[0].entity_kind, 'sense');
    assert.equal(r3.results[0].slot_label, 'Thần Thức');
    assert.equal(r3.results[0].rarity_key, 'epic');

    const r4 = await rollSignatureGacha(uid, { count: 1, payWith: 'tickets', rng: nextRng });
    assert.equal(r4.success, true);
    assert.equal(r4.results[0].kind, 'domain');
    assert.equal(r4.results[0].entity_kind, 'realm');
    assert.equal(r4.results[0].slot_label, 'Thần Cảnh');
    assert.equal(r4.results[0].rarity_key, 'rare');

    const r5 = await rollSignatureGacha(uid, { count: 1, payWith: 'tickets', rng: nextRng });
    assert.equal(r5.success, true);
    assert.equal(r5.results[0].kind, 'equipment');
    assert.equal(r5.results[0].rarity_key, 'common');
    assert.equal(db.tables.user_pet_items.length, 1);

    // 9b. Unique Domain cross-kind fallback: mark all unique `domain` rows owned by another user -> falls over to unowned `sense` or `realm` unique!
    for (const domId of cat.MYTHIC_UNIQUE_DOMAIN_IDS) {
      db.tables.user_domains.push({
        id: db.tables.user_domains.length + 50000,
        user_id: 'other_whale',
        entity_kind: 'domain',
        entity_id: domId,
        quantity: 1,
        is_equipped: false,
        is_unique: true,
        source: 'gacha',
      });
    }
    const seqUniqCross = [0.0001, 0.5, 0.75, 0.10, 0.0, 0.0]; // unique_mythic -> domain branch -> kind 'domain' (exhausted!) -> altKind 'sense' -> idx 0
    let idxUC = 0;
    const rUniqCross = await rollSignatureGacha(uid, { count: 1, payWith: 'tickets', rng: () => seqUniqCross[idxUC++] ?? 0.0 });
    assert.equal(rUniqCross.success, true);
    assert.equal(rUniqCross.results[0].kind, 'domain');
    assert.equal(rUniqCross.results[0].is_unique, true);
    assert.ok(['sense', 'realm'].includes(rUniqCross.results[0].entity_kind), `Expected cross-kind fallback to sense/realm, got ${rUniqCross.results[0].entity_kind}`);
    assert.match(rUniqCross.message, /ĐỘC NHẤT/);

    // 9c. All unique domains across all 3 kinds owned globally -> falls back cleanly to standard mythic domain
    for (const sId of cat.MYTHIC_UNIQUE_SENSE_IDS) {
      db.tables.user_domains.push({ id: db.tables.user_domains.length + 60000, user_id: 'other_whale', entity_kind: 'sense', entity_id: sId, quantity: 1, is_unique: true, source: 'gacha' });
    }
    for (const rmId of cat.MYTHIC_UNIQUE_REALM_IDS) {
      db.tables.user_domains.push({ id: db.tables.user_domains.length + 70000, user_id: 'other_whale', entity_kind: 'realm', entity_id: rmId, quantity: 1, is_unique: true, source: 'gacha' });
    }
    const seqUniqExh = [0.0001, 0.5, 0.75, 0.10, 0.0];
    let idxUE = 0;
    const rUniqExh = await rollSignatureGacha(uid, { count: 1, payWith: 'tickets', rng: () => seqUniqExh[idxUE++] ?? 0.0 });
    assert.equal(rUniqExh.success, true);
    assert.equal(rUniqExh.results[0].kind, 'domain');
    assert.equal(rUniqExh.results[0].rarity_key, 'mythic');
    assert.equal(rUniqExh.results[0].is_unique, false);

    // 9d. /autoroll pool:'signature' matches standard mythic Lãnh Địa when target:'mythic'
    const seqArDom = [0.005, 0.5, 0.85, 0.50, 0.0];
    let idxAr = 0;
    const arDomRes = await autoRollGacha(uid, {
      pool: 'signature',
      target: 'mythic',
      maxRolls: 10,
      useTicket: true,
      skipCooldown: true,
      testCtx: {
        getBalance: async () => 500_000,
        runBatch: (batchCount) => rollSignatureGacha(uid, {
          count: batchCount,
          payWith: 'tickets',
          rng: () => seqArDom[idxAr++] ?? 0.5,
        }),
      },
    });
    assert.equal(arDomRes.success, true);
    assert.equal(arDomRes.target_hit, true, '/autoroll pool:signature target:mythic must hit standard mythic Lãnh Địa');
    assert.match(arDomRes.title, /BỂ TỔNG ROLL/);
  } finally {
    __setSupabaseMockForSignatureRelics(undefined);
  }

  // 9e. ensureTakenUniqueDomains DB error fails closed with full ticket refund
  const errDb = createVampireUnifiedGachaMock({
    users: [{
      user_id: uid,
      linh_thach: 500_000,
      red_gold_crystals: 10,
      signature_tickets: 10,
      signature_pity: 0,
      signature_fate_points: 0,
      signature_wishlist_pet: 'hon_don_so_nguyen_angel',
    }],
  });
  const domErrMock = {
    from(tableName) {
      const q = errDb.from(tableName);
      if (tableName === 'user_domains') {
        const origIn = q.in.bind(q);
        q.in = (col, vals) => {
          if (col === 'entity_id') {
            return {
              then(resolve) {
                return Promise.resolve({ data: null, error: { code: '08006', message: 'Domain unique DB timeout' } }).then(resolve);
              },
            };
          }
          return origIn(col, vals);
        };
      }
      return q;
    },
  };
  __setSupabaseMockForSignatureRelics(domErrMock);
  try {
    const seqErr = [0.0001, 0.5, 0.75, 0.10];
    let idxE = 0;
    const resErr = await rollSignatureGacha(uid, { count: 1, payWith: 'tickets', rng: () => seqErr[idxE++] ?? 0.5 });
    assert.equal(resErr.success, false);
    assert.match(resErr.message, /Unique domain ownership lookup failed/i);
    assert.equal(errDb.tables.users[0].signature_tickets, 10, 'Must refund full ticket on unique domain DB failure');
  } finally {
    __setSupabaseMockForSignatureRelics(undefined);
  }

  // 9f. Postgres 23505 unique conflict on user_domains falls back cleanly to standard mythic domain
  const cflDb = createVampireUnifiedGachaMock({
    users: [{
      user_id: uid,
      linh_thach: 500_000,
      red_gold_crystals: 10,
      signature_tickets: 10,
      signature_pity: 0,
      signature_fate_points: 0,
      signature_wishlist_pet: 'hon_don_so_nguyen_angel',
    }],
  });
  let dom23505Fired = false;
  const dom23505Mock = {
    from(tableName) {
      const q = cflDb.from(tableName);
      if (tableName === 'user_domains') {
        const origInsert = q.insert.bind(q);
        q.insert = (rows) => {
          const row = Array.isArray(rows) ? rows[0] : rows;
          if (row?.is_unique && !dom23505Fired) {
            dom23505Fired = true;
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
  __setSupabaseMockForSignatureRelics(dom23505Mock);
  try {
    const seq23505 = [0.0001, 0.5, 0.75, 0.10, 0.0, 0.0];
    let idxC = 0;
    const res23505 = await rollSignatureGacha(uid, { count: 1, payWith: 'tickets', rng: () => seq23505[idxC++] ?? 0.0 });
    assert.equal(res23505.success, true, `23505 domain conflict must fall back cleanly, got: ${res23505.message}`);
    assert.equal(dom23505Fired, true);
    assert.equal(res23505.results[0].kind, 'domain');
    assert.equal(res23505.results[0].rarity_key, 'mythic');
    assert.equal(res23505.results[0].is_unique, false);
    assert.equal(typeof res23505.is_all_public_maxed, 'boolean');
  } finally {
    __setSupabaseMockForSignatureRelics(undefined);
  }
});

test('10. Cross-service Vampire parity, /enchant loai:item fallback, _hon_nguyen->_hn guard, standard domain 23505 recovery & /tienhoa copy', async () => {
  const uid = '900000000000300010';
  const vampType = 'huyet_to_nu_so_vampire';
  const vampMeta = cat.PET_BY_TYPE[vampType];
  const angelWeapon = cat.EQUIPMENT_BY_ID.sig_weapon_loi_phat_angel;
  const fireSigW = cat.EQUIPMENT_BY_ID.sig_weapon_xich_diem_phuong_hoang_co;
  const fireSigG = cat.EQUIPMENT_BY_ID.sig_gem_xich_diem_phuong_hoang_co;
  const fireSigS = cat.EQUIPMENT_BY_ID.sig_soul_xich_diem_phuong_hoang_co;

  // 10a. buildTestService preserves Vampire Huyết Vực Stage 3 + R5 + Grade S through compileCombatant
  const baseDom = { id: 501, entity_kind: 'domain', entity_id: 'sig_domain_nu_so', quantity: 1, is_signature_domain: true, signature_stage: 1, signature_refine: 1, enchant_grade: 'D' };
  const maxDom = { id: 502, entity_kind: 'domain', entity_id: 'sig_domain_nu_so', quantity: 1, is_signature_domain: true, signature_stage: 3, signature_refine: 5, enchant_grade: 'S' };
  const petRow = { pet_id: 1, pet_type: vampType, pet_name: vampMeta.pet_name, element: vampMeta.element, level: 100, star: 10, atk: 5000, def: 4000, spd: 3000, is_evolved: true, is_hon_nguyen: true, enchant_grade: 'S', quantity: 1 };
  const loadout = { slot_index: 1, pet_id: 1, pet_type: vampType, weapon_id: null, gem_id: null, soul_id: null, domain_id: 'sig_domain_nu_so', sense_id: null, realm_id: null };

  const synthBase = buildSyntheticProfile(uid, 'VampBuilder', { level: 100 }, 1, loadout, [petRow], [], [baseDom], true);
  const synthMax = buildSyntheticProfile(uid, 'VampBuilder', { level: 100 }, 2, loadout, [petRow], [], [maxDom], true);
  assert.equal(synthMax.domain_loadout.domain.signature_stage, 3);
  assert.equal(synthMax.domain_loadout.domain.signature_refine, 5);
  assert.equal(synthMax.domain_loadout.domain.enchant_grade, 'S');
  const compBase = await compileCombatant(synthBase, 'attacker', { skipExplorerCheck: true, ignoreDiscontent: true });
  const compMax = await compileCombatant(synthMax, 'defender', { skipExplorerCheck: true, ignoreDiscontent: true });
  assert.ok(compMax.atk > compBase.atk && compMax.maxHp > compBase.maxHp, 'buildTestService must preserve Huyết Vực Stage 3 + R5 + Grade S stats');

  // 10b. explorerService applies Vampire 0.70x damp, excludes sig gear from Elemental Set & includes Huyết Vực stats
  const noBuff = { couplePowerPct: 0, rolePetPowerPct: 0, bondPetPowerPct: 0 };
  const vampPetExp = { pet_type: 'xich_hong_cong_chua_vampire', element: 'Hỏa', level: 100, atk: 5000, def: 4000, spd: 3000, enchant_grade: 'D' };
  const nonVampPetExp = { pet_type: 'bach_de_kiem_ho_quan', element: 'Hỏa', level: 100, atk: 5000, def: 4000, spd: 3000, enchant_grade: 'D' };
  const pVampWithAngelSig = computeExplorerLoadoutPower(vampPetExp, [{ item_id: angelWeapon.item_id, signature_stage: 3, signature_refine: 1, enchant_grade: 'D' }], null, noBuff);
  const pNonVampWithAngelSig = computeExplorerLoadoutPower(nonVampPetExp, [{ item_id: angelWeapon.item_id, signature_stage: 3, signature_refine: 1, enchant_grade: 'D' }], null, noBuff);
  assert.ok(pVampWithAngelSig < pNonVampWithAngelSig, 'Explorer power must damp Vampire Cứu Cực Pháp Bảo to 0.70x vs Non-Vampire 1.14x');

  const pVampNoDom = computeExplorerLoadoutPower(vampPetExp, [], null, noBuff);
  const pVampWithHuyetVuc = computeExplorerLoadoutPower(
    vampPetExp,
    [],
    { entity_kind: 'domain', entity_id: 'sig_domain_cong_chua', is_signature_domain: true, signature_stage: 3, signature_refine: 5, enchant_grade: 'S' },
    noBuff,
  );
  assert.ok(pVampWithHuyetVuc > pVampNoDom, 'Explorer power must include Vampire Huyết Vực user_domains stat bonuses');

  // Verify Vampire with 3 Fire Signature Pháp Bảo gets 0% Elemental Set bonus in Explorer (exact match with sum of individual stats)
  const fireSigRows = [fireSigW, fireSigG, fireSigS].map((it) => ({ item_id: it.item_id, signature_stage: 1, signature_refine: 1, enchant_grade: 'D' }));
  const pVampFireSigs = computeExplorerLoadoutPower(vampPetExp, fireSigRows, null, noBuff);
  const expectedVampBase = 5000 * 3 + 4000 * 2 + 3000 * 2 + 100 * 50;
  let expectedSigBonus = 0;
  for (const it of [fireSigW, fireSigG, fireSigS]) {
    const st = cat.getSignatureRelicStageStats(it, 1, true, 1, vampPetExp.pet_type);
    expectedSigBonus += st.bonus_atk * 3 + st.bonus_def * 2 + st.bonus_spd * 2 + Math.floor(st.bonus_hp * 0.5);
  }
  assert.equal(pVampFireSigs, expectedVampBase + expectedSigBonus, 'Explorer must NOT grant 4/5 Elemental Set to Vampire wearing Cứu Cực Pháp Bảo');

  // 10c. teamTowerService computeEligibleItemScore applies Vampire 0.70x damp
  const scoreVamp = computeEligibleItemScore({ item_id: angelWeapon.item_id, signature_stage: 3, signature_refine: 1, enchant_grade: 'S' }, vampType);
  const scoreNonVamp = computeEligibleItemScore({ item_id: angelWeapon.item_id, signature_stage: 3, signature_refine: 1, enchant_grade: 'S' }, 'bach_de_kiem_ho_quan');
  assert.ok(scoreVamp < scoreNonVamp, `teamTowerService score for Vampire (${scoreVamp}) must be lower than non-Vampire (${scoreNonVamp})`);

  // 10d. /enchant defense-in-depth: cached Discord client sending targetType: 'item' can enchant Huyết Vực Cứu Cực!
  const enchDb = createVampireUnifiedGachaMock({
    users: [{ user_id: uid, linh_thach: 500_000 }],
    user_domains: [{ id: 8801, user_id: uid, entity_kind: 'domain', entity_id: 'sig_domain_nu_so', quantity: 1, is_signature_domain: true, signature_stage: 1, signature_refine: 1, enchant_grade: 'D', enchant_pity: 0 }],
    user_pet_items: [],
  });
  enchDb.tables.user_inventory = [{ id: 1, user_id: uid, item_id: 'enchant_stone', item_category: 'consumable', quantity: 50 }];
  const origRpc = enchDb.rpc;
  enchDb.rpc = async (fnName, args) => {
    if (fnName === 'rpc_adjust_user_lt') return origRpc('rpc_adjust_user_linh_thach', args);
    if (fnName === 'rpc_adjust_inventory_qty') {
      const row = enchDb.tables.user_inventory.find((r) => r.user_id === args.p_user_id && r.item_id === args.p_item_id);
      const cur = Number(row?.quantity || 0);
      const next = cur + Number(args.p_delta || 0);
      if (next < 0) return { data: [{ ok: false, new_qty: cur, error: 'INSUFFICIENT_QTY' }], error: null };
      if (row) row.quantity = next;
      return { data: [{ ok: true, new_qty: next, error: null }], error: null };
    }
    return origRpc(fnName, args);
  };
  __setSupabaseMockForInventory(enchDb);
  __setSupabaseMockForExplorer(enchDb);
  try {
    const enchRes = await enchantTarget(uid, 'item', 'sig_domain_nu_so', { rng: () => 0.0 });
    assert.equal(enchRes.success, true, `Expected loai:item fallback to enchant Huyết Vực, got: ${enchRes.message}`);
    assert.equal(enchRes.target_type, 'domain');
    assert.equal(enchRes.target_id, 'sig_domain_nu_so');
    assert.equal(enchRes.new_grade, 'C');
  } finally {
    __setSupabaseMockForInventory(undefined);
    __setSupabaseMockForExplorer(undefined);
  }

  // 10d-2. battleService & teamBattleService pass active events array (never null) to syncVampireModeShockState
  const battleSvcSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/services/battleEngine/battleService.js'), 'utf8');
  const teamBattleSvcSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/services/battleEngine/teamBattleService.js'), 'utf8');
  assert.doesNotMatch(battleSvcSrc, /syncVampireModeShockState\([^)]*,\s*null\s*,/);
  assert.doesNotMatch(teamBattleSvcSrc, /syncVampireModeShockState\([^)]*,\s*null\s*,/);

  // 10e. emojiHelper _hon_nguyen -> _hn guard resolves real uploaded _hn entry before placeholder fallback
  const realHnEntry = eh.getEmojiEntry('bach_de_kiem_ho_quan_hn');
  const viaHonNguyen = eh.getEmojiEntry('bach_de_kiem_ho_quan_hon_nguyen');
  assert.ok(realHnEntry && viaHonNguyen, 'Expected both _hn and _hon_nguyen entries to resolve');
  assert.equal(viaHonNguyen.id, realHnEntry.id, '_hon_nguyen lookup must resolve to real _hn entry');

  // 10f. signatureRelicService standard non-unique domain 23505 insert race recovers via re-lookup + quantity + 1
  const stdRaceDb = createVampireUnifiedGachaMock({
    users: [{
      user_id: uid,
      linh_thach: 500_000,
      red_gold_crystals: 10,
      signature_tickets: 10,
      signature_pity: 0,
      signature_fate_points: 0,
      signature_wishlist_pet: 'hon_don_so_nguyen_angel',
    }],
  });
  let std23505Fired = false;
  const std23505Mock = {
    from(tableName) {
      const q = stdRaceDb.from(tableName);
      if (tableName === 'user_domains') {
        const origInsert = q.insert.bind(q);
        q.insert = (rows) => {
          const row = Array.isArray(rows) ? rows[0] : rows;
          if (row && !row.is_unique && !row.is_signature_domain && !std23505Fired) {
            std23505Fired = true;
            // Simulate concurrent writer inserting the row first
            stdRaceDb.tables.user_domains.push({ id: 9911, ...row, quantity: 1 });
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
    rpc: stdRaceDb.rpc,
  };
  __setSupabaseMockForSignatureRelics(std23505Mock);
  try {
    // 0.90 -> common tier; 0.5 -> grade; 0.75 -> wantDomain; 0.10 -> domain kind; 0.0 -> first common domain
    const seqStd = [0.90, 0.5, 0.75, 0.10, 0.0];
    let idxS = 0;
    const stdRes = await rollSignatureGacha(uid, { count: 1, payWith: 'tickets', rng: () => seqStd[idxS++] ?? 0.0 });
    assert.equal(stdRes.success, true, `Standard domain 23505 race must recover cleanly, got: ${stdRes.message}`);
    assert.equal(std23505Fired, true);
    assert.equal(stdRes.results[0].kind, 'domain');
    assert.equal(stdRes.results[0].quantity, 2, 'Recovered standard domain must increment quantity from 1 -> 2');
    assert.equal(stdRes.is_all_public_maxed, false);
  } finally {
    __setSupabaseMockForSignatureRelics(undefined);
  }

  // 10g. evolutionService Overview Hub reflects Ver 3.0 copy (74 Hồn Nguyên + 35 phôi + 120.000 LT + CD 14 ngày)
  __resetEvolutionTestStore({
    [uid]: {
      username: 'HubCopyCheck',
      level: 100,
      linh_thach: 500_000,
      pets: [],
      items: [],
      domains: [],
      inventory: {},
    },
  });
  try {
    const overviewHub = await getEvolutionHub(uid, { tab: 'overview' });
    assert.equal(overviewHub.success, true);
    assert.match(overviewHub.description, /74 Thú Nhân, Tinh Linh, Thiên Thần & Huyết Tộc Vampire/);
    assert.match(overviewHub.description, /35 phôi Thần Thoại thường \+ 120\.000 LT/);
    assert.match(overviewHub.description, /CD 14 ngày/);
  } finally {
    __resetEvolutionTestStore();
  }
});
