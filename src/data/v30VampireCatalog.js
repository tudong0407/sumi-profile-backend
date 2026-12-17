/**
 * src/data/v30VampireCatalog.js
 * SuMi Ver 3.0 Mega Expansion — Task 9:
 * - Tộc Vampire Mắt Đỏ Phát Quang (5 Linh Thú Nữ Huyết Tộc Độc Nhất, TIER_RANK = 5 tại Hồn Nguyên):
 *   1. `huyet_to_nu_so_vampire`       (« Chân Tổ - Huyết Tổ Nữ Sơ Hoàng », Hỗn Độn, Thánh Vực — KHÔNG dùng Hỗn Độn Vực!) -> Top #1 Public
 *   2. `huyet_nguyet_ba_tuoc_vampire` (« Vĩnh Dạ - Huyết Nguyệt Nữ Bá Tước », Ám, Minh Vực) -> Top #2..#12
 *   3. `ngan_huyet_thanh_vuong_vampire` (« Đoạn Mạch - Ngân Huyết Thánh Vương », Lôi, Kiếm Vực) -> Top #2..#12
 *   4. `xich_hong_cong_chua_vampire`  (« Tinh Huyết - Xích Hồng Đế Cơ », Hỏa, Trận Vực) -> Top #2..#12
 *   5. `u_huyet_co_nuong_vampire`     (« Bỉ Ngạn - U Huyết Thần Cơ », Hư Không, Huyễn Vực) -> Top #2..#12
 * - 15 Huyết Vực Cứu Cực (5 Chủ Nhân × 3 Ô: Linh Vực / Thần Thức / Thần Cảnh × 3 Dạng S1/S2/S3):
 *   + Luật 6-Cứu-Cực: 100% Huyết Vực Cứu Cực (Set 1/3..3/3 + Stage 1..3 + R1..R5) & 70% Pháp Bảo Cứu Cực (0% Pháp Bảo Set).
 *   + Cơ chế Mode Tiêu Hao -> Bào Mạch (<= 2 Linh Mạch/hiệp, tôn trọng trần 20 & miễn nhiễm ∞ của Fuyumi) -> Mode Shock Vĩnh Viễn
 *     + Huyết Thuế Phệ Dưỡng khắc chế tuyệt đối đội hình Sustain trong <= 16 hiệp ở cả 1v1 và 3v3.
 * - Khớp 100% verbatim với Batch_1_Vampire_Faction_75.json; 0 import emojiHelper/genesisEngine; 0 Windows Unicode pictographs.
 */

import {
  VAMPIRE_PHAP_BAO_SIG_MULT,
  VAMPIRE_PHAP_BAO_DAMP_LABEL,
  buildVampireSignatureDomainsFromSpecs,
} from './signatureRelicBuilder.js';

export { VAMPIRE_PHAP_BAO_SIG_MULT, VAMPIRE_PHAP_BAO_DAMP_LABEL };

// =========================================================================
// 1. DANH SÁCH ID & HELPER NHẬN DIỆN TỘC VAMPIRE
// =========================================================================
export const V30_VAMPIRE_PET_IDS = Object.freeze([
  'huyet_to_nu_so_vampire',
  'huyet_nguyet_ba_tuoc_vampire',
  'ngan_huyet_thanh_vuong_vampire',
  'xich_hong_cong_chua_vampire',
  'u_huyet_co_nuong_vampire',
]);

export const V30_VAMPIRE_PET_ID_SET = new Set(V30_VAMPIRE_PET_IDS);

export function isVampirePetType(petOrType) {
  if (!petOrType) return false;
  if (typeof petOrType === 'string') {
    const clean = petOrType.trim().toLowerCase();
    return V30_VAMPIRE_PET_ID_SET.has(clean);
  }
  if (typeof petOrType === 'object') {
    if (petOrType.is_vampire === true || petOrType.isVampire === true || petOrType.species_tag === 'vampire') {
      return true;
    }
    const pt = String(petOrType.pet_type || petOrType.petType || petOrType.type || petOrType.pet?.pet_type || '').trim().toLowerCase();
    return V30_VAMPIRE_PET_ID_SET.has(pt);
  }
  return false;
}

// =========================================================================
// 2. BẢNG ÁNH XẠ EMOJI PLACEHOLDER VAMPIRE (5 PET + 15 HUYẾT VỰC -> LIVE VAULT)
// =========================================================================
const VAMPIRE_EMOJI_MAP_SPECS = [
  ['huyet_to_nu_so_vampire', 'nu_so', 'vinh_da_huyet_tinh_elf', 'domain_mythic_1', 'sense_mythic_1', 'realm_mythic_1'],
  ['huyet_nguyet_ba_tuoc_vampire', 'ba_tuoc', 'huyet_nguyet_thien_lang_nu', 'domain_mythic_1', 'sense_mythic_1', 'realm_mythic_1'],
  ['ngan_huyet_thanh_vuong_vampire', 'thanh_vuong', 'tu_nguc_phan_quyet_elf', 'domain_mythic_1', 'sense_mythic_1', 'realm_mythic_1'],
  ['xich_hong_cong_chua_vampire', 'cong_chua', 'xich_viem_thien_su_nu', 'domain_mythic_1', 'sense_mythic_1', 'realm_mythic_1'],
  ['u_huyet_co_nuong_vampire', 'co_nuong', 'hoang_tuyen_bi_ngan_elf', 'domain_mythic_1', 'sense_mythic_1', 'realm_mythic_1'],
];

const VAMPIRE_SHORT_EMOJI_KEYS = Object.freeze({
  ngan_huyet_thanh_vuong_vampire: Object.freeze({
    evo: 'ngan_huyet_thanh_vuong_vamp_evo',
    hn: 'ngan_huyet_thanh_vuong_vamp_hn',
  }),
});

const _vampirePlaceholders = {};
for (const [petId, slug, fbPet, fbDom, fbSense, fbRealm] of VAMPIRE_EMOJI_MAP_SPECS) {
  _vampirePlaceholders[petId] = fbPet;
  _vampirePlaceholders[`${petId}_evo`] = `${fbPet}_evo`;
  _vampirePlaceholders[`${petId}_hon_nguyen`] = `${fbPet}_hn`;
  _vampirePlaceholders[`${petId}_hn`] = `${fbPet}_hn`;
  const shortKeys = VAMPIRE_SHORT_EMOJI_KEYS[petId];
  if (shortKeys?.evo) _vampirePlaceholders[shortKeys.evo] = `${fbPet}_evo`;
  if (shortKeys?.hn) _vampirePlaceholders[shortKeys.hn] = `${fbPet}_hn`;

  for (const [prefix, fb] of [
    [`sig_domain_${slug}`, fbDom],
    [`sig_sense_${slug}`, fbSense],
    [`sig_realm_${slug}`, fbRealm],
  ]) {
    _vampirePlaceholders[prefix] = fb;
    _vampirePlaceholders[`${prefix}_s1`] = fb;
    _vampirePlaceholders[`${prefix}_s2`] = fb;
    _vampirePlaceholders[`${prefix}_s3`] = fb;
  }
}

export const V30_VAMPIRE_PLACEHOLDER_EMOJI_FALLBACKS = Object.freeze(_vampirePlaceholders);

// =========================================================================
// 3. 5 LINH THÚ TỘC VAMPIRE MẮT ĐỎ PHÁT QUANG (HP & ATK ĐỘT BIẾN, DEF/SPD CÂN BẰNG)
// =========================================================================
export const V30_VAMPIRE_PET_SPECS = [
  {
    pet_type: 'huyet_to_nu_so_vampire',
    slug: 'nu_so',
    pet_name: 'Huyết Tổ - Nữ Sơ Chân Tổ Hoàng',
    hon_nguyen_name: '« Chân Tổ - Huyết Tổ Nữ Sơ Hoàng »',
    element: 'Hỗn Độn',
    domainElement: 'Thánh Vực', // TUYỆT ĐỐI KHÔNG dùng Hỗn Độn Vực (độc quyền Fuyumi)!
    archetype: 'Huyết Tổ Nguyên Sơ (Vampire Progenitor Sovereign)',
    quanliSpecies: 'fox',
    taste: { top3: ['night_bazaar', 'spa_fashion', 'nail_salon'], staple: 'night_bazaar', hated: ['fruit_market'] },
    // Abnormal high ATK & HP (via combat_hp_mult + hp_mult + Huyết Vực HP/ATK); DEF/SPD balanced in HN band
    stats: [776, 628, 635, 4880, 22],
    combat_hp_mult: 1.36,
    stat_mult: { atk: 1.50, def: 1.46, spd: 1.47, hp: 1.50 },
    hn_mult: { atk: 1.53, def: 1.47, spd: 1.48 },
    hp_mult: 1.42,
    modeShockAtkMult: 0.36,
    hax_skill: 'Chân Tổ Huyết Tế Nguyên Sơ',
    hax_description: 'Hút máu 26% xuyên cả Khiên chắn, xuyên 49% DEF & 42% Khiên, khắc Giảm 52% Hồi Máu (3h), thiêu Huyết Viêm 6.5% MaxHP xuyên Khiên, giảm 23% ST nhận, hồi 6% HP/hiệp & +17% SPD.',
    hax: {
      label: 'Chân Tổ Huyết Tế Nguyên Sơ',
      lifestealPiercesShield: true,
      permanentSpdBonusPct: 0.17,
      defPiercePct: 0.49,
      shieldPiercePct: 0.42,
      lifestealPct: 0.26,
      healRedOnHitPct: 0.52,
      healReductionTurns: 3,
      burnOnHitPct: 0.065,
      burnIgnoresShield: true,
      dmgRedPct: 0.23,
      turnHealPct: 0.06,
    },
    ult: {
      id: 'ult_huyet_to_nu_so_vampire',
      name: 'Chân Tổ Huyết Hải Chung Yên',
      trigger: { kind: 'debuffsOrLowEnemyHp', count: 2, enemyHpLt: 0.55, label: 'Khắc 2 Debuff hoặc Địch dưới 55% HP' },
      cooldownTurns: 3,
      effect: {
        atkDmgPct: 1.88,
        trueMaxHpDmgPct: 0.08,
        defPierce: 0.50,
        shieldPierce: 0.44,
        lifestealUltPct: 0.32,
        healReductionPct: 0.62,
        healReductionTurns: 3,
        sustainedAura: {
          durationTurns: 3,
          label: 'Chân Tổ Huyết Vực Khế',
          siphonDotPct: 0.045,
          siphonToHealRatio: 0.60,
          siphonToShieldRatio: 0.40,
          shieldErodePct: 0.20,
        },
      },
      desc: 'Giáng 188% ATK + 8% MaxHP ST chuẩn xuyên 50% DEF & 44% Khiên, hút 32% ST, giảm 62% Hồi Máu (3h) & mở Huyết Vực Khế 3h (CD 3)',
    },
    genesis: {
      genesisId: 'gen_v30_huyet_to_nu_so_vampire',
      name: 'Chân Tổ Huyết Khế — Phệ Dưỡng Nguyên Sơ',
      mechanicTag: 'v30_vampire_progenitor_blood_tithe',
      desc: 'Khắc Huyết Ấn Cấm Dưỡng (-50% Hồi Máu & -44% Khiên), xé 35% Khiên địch đầu hiệp thành Huyết Chuẩn 4.8% MaxHP, tích Huyết Thuế Phệ Dưỡng mỗi khi địch hồi máu/dựng khiên để cắt Trần HP & khóa Mode Shock đoạn tuyệt Sustain.',
    },
  },
  {
    pet_type: 'huyet_nguyet_ba_tuoc_vampire',
    slug: 'ba_tuoc',
    pet_name: 'Huyết Nguyệt - Vĩnh Dạ Nữ Bá Tước',
    hon_nguyen_name: '« Vĩnh Dạ - Huyết Nguyệt Nữ Bá Tước »',
    element: 'Ám',
    domainElement: 'Minh Vực',
    archetype: 'Vĩnh Dạ Nữ Bá Tước (Vampire Eclipse Countess)',
    quanliSpecies: 'wolf_hound',
    taste: { top3: ['night_bazaar', 'bbq_meat', 'nail_salon'], staple: 'night_bazaar', hated: ['flower_tea'] },
    stats: [756, 622, 616, 4660, 21],
    combat_hp_mult: 1.33,
    stat_mult: { atk: 1.49, def: 1.45, spd: 1.46, hp: 1.48 },
    hn_mult: { atk: 1.51, def: 1.46, spd: 1.47 },
    hp_mult: 1.38,
    modeShockAtkMult: 0.30,
    hax_skill: 'Vĩnh Dạ Huyết Tước Liêm',
    hax_description: 'Hút máu 24% xuyên cả Khiên chắn, xuyên 47% DEF & 40% Khiên, khắc Giảm 48% Hồi Máu (3h), thiêu Huyết Nguyệt 6% MaxHP xuyên Khiên, giảm 21% ST nhận, hồi 5.5% HP/hiệp & +14% SPD.',
    hax: {
      label: 'Vĩnh Dạ Huyết Tước Liêm',
      lifestealPiercesShield: true,
      permanentSpdBonusPct: 0.14,
      defPiercePct: 0.47,
      shieldPiercePct: 0.40,
      lifestealPct: 0.24,
      healRedOnHitPct: 0.48,
      healReductionTurns: 3,
      burnOnHitPct: 0.06,
      burnIgnoresShield: true,
      dmgRedPct: 0.21,
      turnHealPct: 0.055,
    },
    ult: {
      id: 'ult_huyet_nguyet_ba_tuoc_vampire',
      name: 'Vĩnh Dạ Huyết Nguyệt Tước Ấn',
      trigger: { kind: 'debuffsOrLowEnemyHp', count: 2, enemyHpLt: 0.55, label: 'Khắc 2 Debuff hoặc Địch dưới 55% HP' },
      cooldownTurns: 3,
      effect: {
        atkDmgPct: 1.84,
        trueMaxHpDmgPct: 0.075,
        guaranteeCrit: true,
        shieldPierce: 0.42,
        lifestealUltPct: 0.30,
        healReductionPct: 0.58,
        healReductionTurns: 3,
        sustainedAura: {
          durationTurns: 3,
          label: 'Huyết Nguyệt Tước Khế',
          siphonDotPct: 0.042,
          siphonToHealRatio: 0.60,
          siphonToShieldRatio: 0.40,
          shieldErodePct: 0.18,
        },
      },
      desc: 'Bạo kích chắc chắn 184% ATK + 7.5% MaxHP ST chuẩn xuyên 42% Khiên, hút 30% ST, giảm 58% Hồi Máu (3h) & mở Tước Khế 3h (CD 3)',
    },
    genesis: {
      genesisId: 'gen_v30_huyet_nguyet_ba_tuoc_vampire',
      name: 'Huyết Nguyệt Tước Khế — Đoạt Mệnh Hồng Quan',
      mechanicTag: 'v30_vampire_countess_crimson_coffin',
      desc: 'Khắc Hồng Quan Cấm Dưỡng (-46% Hồi Máu & -40% Khiên), xé 38% Khiên địch đầu hiệp thành Hấp Huyết 5.8% MaxHP, tích Huyết Thuế Hồng Quan cắt Trần HP & bẻ gãy đội hình câu giờ.',
    },
  },
  {
    pet_type: 'ngan_huyet_thanh_vuong_vampire',
    slug: 'thanh_vuong',
    pet_name: 'Ngân Huyết - Đoạn Mạch Nữ Vương',
    hon_nguyen_name: '« Đoạn Mạch - Ngân Huyết Thánh Vương »',
    element: 'Lôi',
    domainElement: 'Kiếm Vực',
    archetype: 'Đoạn Mạch Nữ Vương (Vampire Silver Rapier Queen)',
    quanliSpecies: 'tiger_lion',
    taste: { top3: ['bbq_meat', 'night_bazaar', 'spa_fashion'], staple: 'spa_fashion', hated: ['milk_tea'] },
    stats: [760, 615, 646, 4560, 21],
    combat_hp_mult: 1.34,
    stat_mult: { atk: 1.47, def: 1.44, spd: 1.47, hp: 1.46 },
    hn_mult: { atk: 1.50, def: 1.45, spd: 1.48 },
    hp_mult: 1.35,
    modeShockAtkMult: 0.28,
    hax_skill: 'Ngân Huyết Tật Kiếm Đoạn Mạch',
    hax_description: 'Hút máu 22% xuyên cả Khiên chắn, xuyên 46% DEF & 38% Khiên, chuyển 18% SPD thành ATK, khắc Giảm 46% Hồi Máu (3h), +10% Né tránh, giảm 19% ST nhận & hồi 4.8% HP/hiệp.',
    hax: {
      label: 'Ngân Huyết Tật Kiếm Đoạn Mạch',
      lifestealPiercesShield: true,
      defPiercePct: 0.46,
      shieldPiercePct: 0.38,
      lifestealPct: 0.22,
      healRedOnHitPct: 0.46,
      healReductionTurns: 3,
      spdToAtkPct: 0.18,
      dodgePct: 0.10,
      dmgRedPct: 0.19,
      turnHealPct: 0.048,
    },
    ult: {
      id: 'ult_ngan_huyet_thanh_vuong_vampire',
      name: 'Ngân Huyết Đoạn Mạch Thập Tự Trảm',
      trigger: { kind: 'turnsOrDodges', turns: 2, dodges: 2, label: 'Đủ 2 hiệp hoặc Né 2 đòn' },
      cooldownTurns: 3,
      effect: {
        atkDmgPct: 1.78,
        defPierce: 0.48,
        spdStealPct: 0.18,
        lifestealUltPct: 0.28,
        healReductionPct: 0.56,
        healReductionTurns: 3,
        sustainedAura: {
          durationTurns: 3,
          label: 'Đoạn Mạch Huyết Kiếm',
          siphonDotPct: 0.038,
          siphonToHealRatio: 0.55,
          siphonToShieldRatio: 0.45,
          spdSlowPct: 0.12,
        },
      },
      desc: 'Thập Tự Trảm 178% ATK xuyên 48% DEF, cướp 18% SPD, hút 28% ST, giảm 56% Hồi Máu (3h) & mở Huyết Kiếm 3h (CD 3)',
    },
    genesis: {
      genesisId: 'gen_v30_ngan_huyet_thanh_vuong_vampire',
      name: 'Ngân Huyết Đoạn Mạch — Thập Tự Tật Trảm',
      mechanicTag: 'v30_vampire_silver_rapier_sever',
      desc: 'Khắc Kiếm Ấn Cấm Dưỡng (-44% Hồi Máu & -36% Khiên), khai trận +10% SPD & xé 34% Khiên địch đầu hiệp thành Đoạn Mạch 5.2% MaxHP, tích Huyết Thuế cắt đứt mạch hồi phục.',
    },
  },
  {
    pet_type: 'xich_hong_cong_chua_vampire',
    slug: 'cong_chua',
    pet_name: 'Xích Hồng - Tinh Huyết Đế Cơ',
    hon_nguyen_name: '« Tinh Huyết - Xích Hồng Đế Cơ »',
    element: 'Hỏa',
    domainElement: 'Trận Vực',
    archetype: 'Tinh Huyết Đế Cơ (Vampire Crimson Blood-Flame Princess)',
    quanliSpecies: 'phoenix_bird',
    taste: { top3: ['hotpot_herbal', 'bbq_meat', 'night_bazaar'], staple: 'hotpot_herbal', hated: ['ice_cream'] },
    stats: [754, 618, 608, 4600, 20],
    combat_hp_mult: 1.34,
    stat_mult: { atk: 1.48, def: 1.45, spd: 1.45, hp: 1.47 },
    hn_mult: { atk: 1.50, def: 1.46, spd: 1.46 },
    hp_mult: 1.36,
    modeShockAtkMult: 0.29,
    hax_skill: 'Xích Hồng Huyết Viêm Kinh',
    hax_description: 'Hút máu 23% xuyên cả Khiên chắn, xuyên 45% DEF, thiêu Huyết Viêm 8% MaxHP xuyên Khiên, khắc Giảm 46% Hồi Máu (3h), kháng 36% DoT, giảm 18% ST nhận, hồi 5% HP/hiệp & +10% SPD.',
    hax: {
      label: 'Xích Hồng Huyết Viêm Kinh',
      lifestealPiercesShield: true,
      permanentSpdBonusPct: 0.10,
      defPiercePct: 0.45,
      burnOnHitPct: 0.08,
      burnIgnoresShield: true,
      lifestealPct: 0.23,
      healRedOnHitPct: 0.46,
      healReductionTurns: 3,
      dotResistPct: 0.36,
      dmgRedPct: 0.18,
      turnHealPct: 0.05,
    },
    ult: {
      id: 'ult_xich_hong_cong_chua_vampire',
      name: 'Xích Hồng Tinh Huyết Phần Ngục',
      trigger: { kind: 'burnStacksOrDmg', stacks: 2, pctMaxHp: 1.45, label: 'Thiêu đốt 2 lượt hoặc gây 145% MaxHP ST' },
      cooldownTurns: 3,
      effect: {
        atkDmgPct: 1.82,
        burnPct: 0.09,
        burnTurns: 3,
        burnIgnoresShield: true,
        shieldMaxHpPct: 0.24,
        healMaxHpPct: 0.18,
        healReductionPct: 0.56,
        healReductionTurns: 3,
        sustainedAura: {
          durationTurns: 3,
          label: 'Xích Hồng Huyết Viêm',
          siphonDotPct: 0.042,
          siphonToHealRatio: 0.55,
          siphonToShieldRatio: 0.45,
          shieldErodePct: 0.16,
        },
      },
      desc: 'Phần Ngục 182% ATK, thiêu đốt 9% (3h, xuyên Khiên), dựng Khiên 24% HP, hồi 18% HP, giảm 56% Hồi Máu (3h) & mở Huyết Viêm 3h (CD 3)',
    },
    genesis: {
      genesisId: 'gen_v30_xich_hong_cong_chua_vampire',
      name: 'Xích Hồng Tinh Huyết — Phần Mạch Hồng Liên',
      mechanicTag: 'v30_vampire_princess_blood_flame',
      desc: 'Khắc Huyết Viêm Cấm Dưỡng (-44% Hồi Máu & -38% Khiên), xé 36% Khiên địch đầu hiệp thành Thiêu Mạch 5.5% MaxHP, nung chảy lượng hồi phục của địch qua Huyết Thuế thành Huyết Hỏa.',
    },
  },
  {
    pet_type: 'u_huyet_co_nuong_vampire',
    slug: 'co_nuong',
    pet_name: 'U Huyết - Bỉ Ngạn Huyết Cơ',
    hon_nguyen_name: '« Bỉ Ngạn - U Huyết Thần Cơ »',
    element: 'Hư Không',
    domainElement: 'Huyễn Vực',
    archetype: 'Bỉ Ngạn Huyết Cơ (Vampire Crimson-Mist Maiden)',
    quanliSpecies: 'flora_insect',
    taste: { top3: ['hot_spring', 'flower_tea', 'night_bazaar'], staple: 'hot_spring', hated: ['bbq_meat'] },
    stats: [752, 612, 604, 4520, 20],
    combat_hp_mult: 1.34,
    stat_mult: { atk: 1.46, def: 1.44, spd: 1.45, hp: 1.46 },
    hn_mult: { atk: 1.49, def: 1.45, spd: 1.46 },
    hp_mult: 1.34,
    modeShockAtkMult: 0.26,
    hax_skill: 'U Huyết Sương Mù Hấp Phệ',
    hax_description: 'Hút máu 21% xuyên cả Khiên chắn, gieo Huyết Độc 5.5% MaxHP xuyên Khiên, khắc Giảm 44% Hồi Máu (3h), +8% Né tránh (né hồi 4% HP), giảm 17% ST nhận & +8% SPD.',
    hax: {
      label: 'U Huyết Sương Mù Hấp Phệ',
      lifestealPiercesShield: true,
      permanentSpdBonusPct: 0.08,
      poisonPct: 0.055,
      poisonIgnoresShield: true,
      lifestealPct: 0.21,
      healRedOnHitPct: 0.44,
      healReductionTurns: 3,
      dodgePct: 0.08,
      onDodgeHealPct: 0.04,
      dmgRedPct: 0.17,
    },
    ult: {
      id: 'ult_u_huyet_co_nuong_vampire',
      name: 'U Huyết Huyễn Mộng Tịch Diệt',
      trigger: { kind: 'debuffsOrDmgTaken', count: 3, pctMaxHp: 1.35, label: 'Khắc 3 Debuff hoặc Chịu 135% MaxHP ST' },
      cooldownTurns: 3,
      effect: {
        atkDmgPct: 1.74,
        poisonPct: 0.075,
        poisonTurns: 2,
        shieldMaxHpPct: 0.22,
        healMaxHpPct: 0.16,
        healReductionPct: 0.54,
        healReductionTurns: 3,
        sustainedAura: {
          durationTurns: 3,
          label: 'U Huyết Sương Giới',
          mistDotPct: 0.038,
          healPerTurnPct: 0.04,
          shieldErodePct: 0.15,
        },
      },
      desc: 'Tịch Diệt 174% ATK, gieo Độc 7.5% (2h), dựng Khiên 22% HP, hồi 16% HP, giảm 54% Hồi Máu (3h) & mở Sương Giới 3h (CD 3)',
    },
    genesis: {
      genesisId: 'gen_v30_u_huyet_co_nuong_vampire',
      name: 'U Huyết Sương Ngục — Huyễn Vụ Phệ Tâm',
      mechanicTag: 'v30_vampire_mist_maiden_erosion',
      desc: 'Khắc Sương Máu Cấm Dưỡng (-42% Hồi Máu & -34% Khiên), xé 30% Khiên địch đầu hiệp thành Phệ Sương 4.8% MaxHP, tích Huyết Thuế bào mòn sinh lực các hệ phòng thủ kéo dài.',
    },
  },
];

// =========================================================================
// 4. 15 HUYẾT VỰC CỨU CỰC (5 VAMPIRE × 3 Ô: DOMAIN / SENSE / REALM × 3 DẠNG)
// =========================================================================
export const V30_VAMPIRE_SIG_DOMAIN_SPECS = [
  {
    pet: 'huyet_to_nu_so_vampire',
    petName: 'Huyết Tổ - Nữ Sơ Chân Tổ Hoàng',
    slug: 'nu_so',
    petElement: 'Hỗn Độn',
    domainElement: 'Thánh Vực',
    domainId: 'sig_domain_nu_so',
    domainName: '« Huyết Tổ - Chân Tổ Thánh Huyết Vực »',
    senseId: 'sig_sense_nu_so',
    senseName: '« Huyết Tổ - Hồng Mông Huyết Đồng Thức »',
    realmId: 'sig_realm_nu_so',
    realmName: '« Huyết Tổ - Sơ Nguyên Huyết Điện Cảnh »',
    stage1Stats: {
      domain: { bonus_atk: 1120, bonus_def: 240, bonus_spd: 250, bonus_hp: 4200, bonus_crit: 12 },
      sense: { bonus_atk: 540, bonus_def: 290, bonus_spd: 350, bonus_hp: 3800, bonus_crit: 6 },
      realm: { bonus_atk: 440, bonus_def: 460, bonus_spd: 150, bonus_hp: 6600, bonus_crit: 0 },
    },
    domainConfig: {
      base_energy: 9,
      enemy_active_debuff_pierce: 0.72,
      enemy_buff_suppression: 0.08,
      buffs: { lifestealPct: 0.26, defPiercePct: 0.42, trueDmgResistPct: 0.22 },
      debuffs: { healReductionPct: 0.55, shieldDecayPct: 0.32, maxHpCutPct: 0.20 },
      dao_ap: { durationTurns: 3, scaleFactor: 1.35, label: 'Huyết Tổ Đạo Áp' },
      buff_desc: 'Hút máu +26%, Xuyên 42% DEF, Kháng 22% ST Chuẩn & tự động bào -1..-2 Linh Mạch địch/hiệp chuyển Mode Shock.',
      debuff_desc: 'Giảm 55% Hồi Máu, Bào mòn 32% Khiên/hiệp & Cắt 20% Trần HP tối đa địch (Xuyên kháng Vực 72%).',
    },
    senseConfig: {
      bonus_energy: 8,
      buff_boost_pct: 0.28,
      clash_resist_chance: 0.84,
      extra_buffs: { dodgeIgnorePct: 0.22, controlResistPct: 0.22, dotResistPct: 0.22 },
      desc: '+8 Linh Mạch, +28% Buff Vực, 84% Kháng Mạch, +22% Xuyên Né, +22% Kháng Khống Chế & +22% Kháng DoT.',
    },
    realmConfig: {
      debuff_boost_pct: 0.38,
      extra_debuffs: { enemyShieldCapReductionPct: 0.36, dotMaxHpPct: 0.10, defReductionPct: 0.28 },
      desc: '+38% Debuff Vực, giảm 36% Trần Khiên địch, Phệ Hồn 10% MaxHP/hiệp & phá 28% DEF địch.',
    },
    dUlt: { name: 'Nguyên Sơ Thánh Huyết Phán', atkRatio: 1.42, defPierce: 0.48, lifestealUltPct: 0.30, bleedPct: 0.06 },
    rUlt: { name: 'Sơ Nguyên Huyết Điện Thánh Thuẫn', shieldPct: 0.32, healPct: 0.18, cleanseAll: true },
    sUlt: { name: 'Hồng Mông Huyết Đồng Tụ Mạch', addLinhMach: 2, spdBuffPct: 0.15, spdBuffTurns: 2 },
    dGen: { name: 'Thánh Huyết Vực Trảm Luật', kind: 'vampire_domain_execute_law', dmgMult: 0.16, shieldErodePct: 0.16, trueAtkPct: 0.14, desc: 'Trục Huyết Vực: Bào 16% Khiên địch, tăng +16% sát thương thực chiến & bồi 14% ATK Huyết Chuẩn.' },
    rGen: { name: 'Huyết Điện Cảnh Hộ Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.14, turnShieldPct: 0.065, turnHealPct: 0.042, desc: 'Trục Huyết Cảnh: Giảm 14% sát thương dồn, tái lập 6.5% MaxHP Khiên & hồi 4.2% MaxHP mỗi hiệp.' },
    sGen: { name: 'Huyết Đồng Thức Nhịp Mạch', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.08, ultCdReduce: 1, desc: 'Trục Huyết Thức: Mỗi 2 hiệp sinh +1 Linh Mạch, tăng +8% SPD & rút ngắn hồi chiêu Tuyệt Kỹ.' },
  },
  {
    pet: 'huyet_nguyet_ba_tuoc_vampire',
    petName: 'Huyết Nguyệt - Vĩnh Dạ Nữ Bá Tước',
    slug: 'ba_tuoc',
    petElement: 'Ám',
    domainElement: 'Minh Vực',
    domainId: 'sig_domain_ba_tuoc',
    domainName: '« Huyết Nguyệt - Vĩnh Dạ Minh Huyết Vực »',
    senseId: 'sig_sense_ba_tuoc',
    senseName: '« Huyết Nguyệt - Huyết Toản Nhiếp Hồn Thức »',
    realmId: 'sig_realm_ba_tuoc',
    realmName: '« Huyết Nguyệt - Vĩnh Dạ Bá Tước Bảo Cảnh »',
    stage1Stats: {
      domain: { bonus_atk: 1060, bonus_def: 230, bonus_spd: 240, bonus_hp: 3950, bonus_crit: 11 },
      sense: { bonus_atk: 510, bonus_def: 280, bonus_spd: 335, bonus_hp: 3550, bonus_crit: 5 },
      realm: { bonus_atk: 410, bonus_def: 450, bonus_spd: 145, bonus_hp: 6250, bonus_crit: 0 },
    },
    domainConfig: {
      base_energy: 9,
      enemy_active_debuff_pierce: 0.70,
      enemy_buff_suppression: 0.07,
      buffs: { lifestealPct: 0.26, defPiercePct: 0.40, reflectResistPct: 0.46 },
      debuffs: { healReductionPct: 0.52, shieldDecayPct: 0.30, critTakenBonusPct: 0.30 },
      dao_ap: { durationTurns: 3, scaleFactor: 1.34, label: 'Huyết Tước Đạo Áp' },
      buff_desc: 'Hút máu +26%, Xuyên 40% DEF, Kháng 46% Phản Đòn & bào -1..-2 Linh Mạch địch/hiệp chuyển Mode Shock.',
      debuff_desc: 'Giảm 52% Hồi Máu, Bào mòn 30% Khiên/hiệp & tăng +30% ST Bạo Kích nhận vào (Xuyên kháng Vực 70%).',
    },
    senseConfig: {
      bonus_energy: 8,
      buff_boost_pct: 0.27,
      clash_resist_chance: 0.82,
      extra_buffs: { dodgeIgnorePct: 0.22, trueDmgResistPct: 0.18, dotResistPct: 0.18 },
      desc: '+8 Linh Mạch, +27% Buff Vực, 82% Kháng Mạch, +22% Xuyên Né, +18% Kháng ST Chuẩn & +18% Kháng DoT.',
    },
    realmConfig: {
      debuff_boost_pct: 0.37,
      extra_debuffs: { maxHpCutPct: 0.19, enemyShieldCapReductionPct: 0.32, dotMaxHpPct: 0.10 },
      desc: '+37% Debuff Vực, Cắt 19% Trần HP, giảm 32% Trần Khiên địch & Phệ Hồn 10% MaxHP/hiệp.',
    },
    dUlt: { name: 'Vĩnh Dạ Minh Huyết Cổ Bảo Trảm', atkRatio: 1.40, lifestealUltPct: 0.30, bleedPct: 0.06 },
    rUlt: { name: 'Bá Tước Bảo Cảnh Huyết Giáp', shieldPct: 0.32, healPct: 0.19, cleanseAll: true },
    sUlt: { name: 'Huyết Toản Nhiếp Hồn Tụ Mạch', addLinhMach: 2, atkBuffPct: 0.18, atkBuffTurns: 2 },
    dGen: { name: 'Minh Huyết Vực Trảm Luật', kind: 'vampire_domain_execute_law', dmgMult: 0.15, shieldErodePct: 0.15, trueAtkPct: 0.13, desc: 'Trục Huyết Vực: Bào 15% Khiên địch, tăng +15% sát thương & bồi 13% ATK Minh Huyết chuẩn.' },
    rGen: { name: 'Bá Tước Bảo Cảnh Hộ Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.13, turnShieldPct: 0.062, turnHealPct: 0.042, desc: 'Trục Huyết Cảnh: Giảm 13% ST trực diện, tạo 6.2% MaxHP Khiên & hồi 4.2% MaxHP mỗi hiệp.' },
    sGen: { name: 'Nhiếp Hồn Thức Nhịp Mạch', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.08, ultCdReduce: 1, desc: 'Trục Huyết Thức: Cứ 2 hiệp sinh +1 Linh Mạch, tăng +8% SPD & rút ngắn hồi chiêu Tuyệt Kỹ.' },
  },
  {
    pet: 'ngan_huyet_thanh_vuong_vampire',
    petName: 'Ngân Huyết - Đoạn Mạch Nữ Vương',
    slug: 'thanh_vuong',
    petElement: 'Lôi',
    domainElement: 'Kiếm Vực',
    domainId: 'sig_domain_thanh_vuong',
    domainName: '« Ngân Huyết - Đoạn Mạch Huyết Kiếm Vực »',
    senseId: 'sig_sense_thanh_vuong',
    senseName: '« Ngân Huyết - Đoạn Mạch Kiếm Đồng Thức »',
    realmId: 'sig_realm_thanh_vuong',
    realmName: '« Ngân Huyết - Huyết Kiếm Thánh Điện Cảnh »',
    stage1Stats: {
      domain: { bonus_atk: 1020, bonus_def: 220, bonus_spd: 265, bonus_hp: 3800, bonus_crit: 11 },
      sense: { bonus_atk: 495, bonus_def: 270, bonus_spd: 360, bonus_hp: 3400, bonus_crit: 5 },
      realm: { bonus_atk: 390, bonus_def: 435, bonus_spd: 155, bonus_hp: 6050, bonus_crit: 0 },
    },
    domainConfig: {
      base_energy: 9,
      enemy_active_debuff_pierce: 0.68,
      enemy_buff_suppression: 0.07,
      buffs: { defPiercePct: 0.39, dodgeIgnorePct: 0.40, lifestealPct: 0.23 },
      debuffs: { healReductionPct: 0.50, defReductionPct: 0.30, shieldDecayPct: 0.26 },
      dao_ap: { durationTurns: 3, scaleFactor: 1.33, label: 'Ngân Huyết Đạo Áp' },
      buff_desc: 'Xuyên 39% DEF, Xuyên 40% Né, Hút máu +23% & bào -1..-2 Linh Mạch địch/hiệp chuyển Mode Shock.',
      debuff_desc: 'Giảm 50% Hồi Máu, Phá 30% DEF & Bào mòn 26% Khiên/hiệp (Xuyên kháng Vực 68%).',
    },
    senseConfig: {
      bonus_energy: 8,
      buff_boost_pct: 0.26,
      clash_resist_chance: 0.80,
      extra_buffs: { dodgeBonusPct: 0.10, trueDmgResistPct: 0.17, controlResistPct: 0.18 },
      desc: '+8 Linh Mạch, +26% Buff Vực, 80% Kháng Mạch, +10% Né tránh, +17% Kháng ST Chuẩn & +18% Kháng Khống Chế.',
    },
    realmConfig: {
      debuff_boost_pct: 0.36,
      extra_debuffs: { critTakenBonusPct: 0.28, enemyShieldCapReductionPct: 0.30, maxHpCutPct: 0.18 },
      desc: '+36% Debuff Vực, tăng +28% ST Bạo Kích nhận vào, giảm 30% Trần Khiên & Cắt 18% Trần HP địch.',
    },
    dUlt: { name: 'Đoạn Mạch Huyết Kiếm Trảm', atkRatio: 1.36, defPierce: 0.48, lifestealUltPct: 0.26 },
    rUlt: { name: 'Huyết Kiếm Thánh Điện Thuẫn', shieldPct: 0.30, healPct: 0.18, cleanseAll: true },
    sUlt: { name: 'Kiếm Đồng Huyết Thức Tụ Mạch', addLinhMach: 2, spdBuffPct: 0.16, spdBuffTurns: 2 },
    dGen: { name: 'Huyết Kiếm Vực Trảm Luật', kind: 'vampire_domain_execute_law', dmgMult: 0.14, shieldErodePct: 0.14, trueAtkPct: 0.12, desc: 'Trục Huyết Vực: Bào 14% Khiên địch, tăng +14% sát thương kiếm khí & bồi 12% ATK Lôi Huyết chuẩn.' },
    rGen: { name: 'Thánh Điện Cảnh Hộ Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.12, turnShieldPct: 0.058, turnHealPct: 0.038, desc: 'Trục Huyết Cảnh: Giảm 12% ST trực diện, tạo 5.8% MaxHP Khiên & hồi 3.8% MaxHP mỗi hiệp.' },
    sGen: { name: 'Kiếm Đồng Thức Nhịp Mạch', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.085, ultCdReduce: 1, desc: 'Trục Huyết Thức: Cứ 2 hiệp sinh +1 Linh Mạch, tăng +8.5% SPD & rút ngắn hồi chiêu Tuyệt Kỹ.' },
  },
  {
    pet: 'xich_hong_cong_chua_vampire',
    petName: 'Xích Hồng - Tinh Huyết Đế Cơ',
    slug: 'cong_chua',
    petElement: 'Hỏa',
    domainElement: 'Trận Vực',
    domainId: 'sig_domain_cong_chua',
    domainName: '« Xích Hồng - Tinh Huyết Thánh Trận Vực »',
    senseId: 'sig_sense_cong_chua',
    senseName: '« Xích Hồng - Tam Hoàn Huyết Ấn Thức »',
    realmId: 'sig_realm_cong_chua',
    realmName: '« Xích Hồng - Tinh Huyết Tu Viện Cảnh »',
    stage1Stats: {
      domain: { bonus_atk: 1035, bonus_def: 225, bonus_spd: 235, bonus_hp: 3850, bonus_crit: 11 },
      sense: { bonus_atk: 500, bonus_def: 275, bonus_spd: 325, bonus_hp: 3450, bonus_crit: 5 },
      realm: { bonus_atk: 400, bonus_def: 440, bonus_spd: 140, bonus_hp: 6150, bonus_crit: 0 },
    },
    domainConfig: {
      base_energy: 9,
      enemy_active_debuff_pierce: 0.69,
      enemy_buff_suppression: 0.07,
      buffs: { haxDamageBonusPct: 0.28, shieldPiercePct: 0.38, lifestealPct: 0.24 },
      debuffs: { healReductionPct: 0.51, dotMaxHpPct: 0.10, shieldDecayPct: 0.27 },
      dao_ap: { durationTurns: 3, scaleFactor: 1.33, label: 'Xích Hồng Đạo Áp' },
      buff_desc: '+28% ST HAX, Xuyên 38% Khiên, Hút máu +24% & bào -1..-2 Linh Mạch địch/hiệp chuyển Mode Shock.',
      debuff_desc: 'Giảm 51% Hồi Máu, Thiêu Đốt Vực 10% MaxHP/hiệp & Bào mòn 27% Khiên/hiệp (Xuyên kháng Vực 69%).',
    },
    senseConfig: {
      bonus_energy: 8,
      buff_boost_pct: 0.26,
      clash_resist_chance: 0.81,
      extra_buffs: { dotResistPct: 0.22, trueDmgResistPct: 0.17, reflectResistPct: 0.20 },
      desc: '+8 Linh Mạch, +26% Buff Vực, 81% Kháng Mạch, +22% Kháng DoT, +17% Kháng ST Chuẩn & +20% Kháng Phản.',
    },
    realmConfig: {
      debuff_boost_pct: 0.36,
      extra_debuffs: { critTakenBonusPct: 0.26, defReductionPct: 0.26, enemyShieldCapReductionPct: 0.31 },
      desc: '+36% Debuff Vực, tăng +26% ST Bạo Kích nhận vào, phá 26% DEF & giảm 31% Trần Khiên địch.',
    },
    dUlt: { name: 'Tinh Huyết Thánh Trận Phán', atkRatio: 1.38, burnPct: 0.08, lifestealUltPct: 0.27 },
    rUlt: { name: 'Tu Viện Tinh Huyết Hộ Giáp', shieldPct: 0.30, healPct: 0.18, cleanseAll: true },
    sUlt: { name: 'Tam Hoàn Huyết Ấn Tụ Mạch', addLinhMach: 2, defBuffPct: 0.16, defBuffTurns: 2 },
    dGen: { name: 'Thánh Trận Vực Trảm Luật', kind: 'vampire_domain_execute_law', dmgMult: 0.15, shieldErodePct: 0.14, trueAtkPct: 0.125, desc: 'Trục Huyết Vực: Bào 14% Khiên địch, tăng +15% sát thương Huyết Viêm & bồi 12.5% ATK Hỏa Chuẩn.' },
    rGen: { name: 'Tu Viện Cảnh Hộ Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.13, turnShieldPct: 0.06, turnHealPct: 0.04, desc: 'Trục Huyết Cảnh: Giảm 13% ST trực diện, tạo 6% MaxHP Khiên & hồi 4% MaxHP mỗi hiệp.' },
    sGen: { name: 'Tam Hoàn Thức Nhịp Mạch', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.08, ultCdReduce: 1, desc: 'Trục Huyết Thức: Cứ 2 hiệp sinh +1 Linh Mạch, tăng +8% SPD & rút ngắn hồi chiêu Tuyệt Kỹ.' },
  },
  {
    pet: 'u_huyet_co_nuong_vampire',
    petName: 'U Huyết - Bỉ Ngạn Huyết Cơ',
    slug: 'co_nuong',
    petElement: 'Hư Không',
    domainElement: 'Huyễn Vực',
    domainId: 'sig_domain_co_nuong',
    domainName: '« U Huyết - Bỉ Ngạn Huyễn Huyết Vực »',
    senseId: 'sig_sense_co_nuong',
    senseName: '« U Huyết - Bỉ Ngạn Mị Huyễn Thức »',
    realmId: 'sig_realm_co_nuong',
    realmName: '« U Huyết - Bỉ Ngạn Huyết Hoa Cảnh »',
    stage1Stats: {
      domain: { bonus_atk: 1005, bonus_def: 215, bonus_spd: 230, bonus_hp: 3750, bonus_crit: 10 },
      sense: { bonus_atk: 485, bonus_def: 265, bonus_spd: 320, bonus_hp: 3350, bonus_crit: 5 },
      realm: { bonus_atk: 380, bonus_def: 430, bonus_spd: 135, bonus_hp: 5950, bonus_crit: 0 },
    },
    domainConfig: {
      base_energy: 9,
      enemy_active_debuff_pierce: 0.67,
      enemy_buff_suppression: 0.06,
      buffs: { dodgeBonusPct: 0.09, lifestealPct: 0.23, dotResistPct: 0.38 },
      debuffs: { healReductionPct: 0.48, accuracyDownPct: 0.14, shieldDecayPct: 0.25 },
      dao_ap: { durationTurns: 3, scaleFactor: 1.32, label: 'U Huyết Đạo Áp' },
      buff_desc: '+9% Né tránh, Hút máu +23%, Kháng 38% DoT & bào -1..-2 Linh Mạch địch/hiệp chuyển Mode Shock.',
      debuff_desc: 'Giảm 48% Hồi Máu, Giảm 14% Chính Xác & Bào mòn 25% Khiên/hiệp (Xuyên kháng Vực 67%).',
    },
    senseConfig: {
      bonus_energy: 8,
      buff_boost_pct: 0.25,
      clash_resist_chance: 0.79,
      extra_buffs: { dodgeBonusPct: 0.08, reflectResistPct: 0.20, trueDmgResistPct: 0.16 },
      desc: '+8 Linh Mạch, +25% Buff Vực, 79% Kháng Mạch, +8% Né tránh, +20% Kháng Phản & +16% Kháng ST Chuẩn.',
    },
    realmConfig: {
      debuff_boost_pct: 0.35,
      extra_debuffs: { accuracyDownPct: 0.12, maxHpCutPct: 0.17, enemyShieldCapReductionPct: 0.28 },
      desc: '+35% Debuff Vực, Giảm 12% Chính Xác, Cắt 17% Trần HP & giảm 28% Trần Khiên địch.',
    },
    dUlt: { name: 'Bỉ Ngạn Huyễn Huyết Phán', atkRatio: 1.34, poisonPct: 0.075, lifestealUltPct: 0.24 },
    rUlt: { name: 'Bỉ Ngạn Huyết Hoa Hộ Màn', shieldPct: 0.28, healPct: 0.17, cleanseAll: true },
    sUlt: { name: 'Mị Huyễn Huyết Thức Tụ Mạch', addLinhMach: 2, dodgeBuffPct: 0.14, dodgeBuffTurns: 2 },
    dGen: { name: 'Huyễn Huyết Vực Trảm Luật', kind: 'vampire_domain_execute_law', dmgMult: 0.14, shieldErodePct: 0.13, trueAtkPct: 0.115, desc: 'Trục Huyết Vực: Bào 13% Khiên địch, tăng +14% sát thương sương huyết & bồi 11.5% ATK Hư Không chuẩn.' },
    rGen: { name: 'Huyết Hoa Cảnh Hộ Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.12, turnShieldPct: 0.055, turnHealPct: 0.038, desc: 'Trục Huyết Cảnh: Giảm 12% ST trực diện, tạo 5.5% MaxHP Khiên & hồi 3.8% MaxHP mỗi hiệp.' },
    sGen: { name: 'Mị Huyễn Thức Nhịp Mạch', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.075, ultCdReduce: 1, desc: 'Trục Huyết Thức: Cứ 2 hiệp sinh +1 Linh Mạch, tăng +7.5% SPD & rút ngắn hồi chiêu Tuyệt Kỹ.' },
  },
];

// =========================================================================
// 5. CHUẨN HÓA EXPORTS: PETS, EVOLUTIONS, HỒN NGUYÊN, GENESIS & 15 HUYẾT VỰC
// =========================================================================
function buildVampirePetRecord(spec) {
  const [base_atk, base_def, base_spd, base_hp, base_crit] = spec.stats;
  const base_power = base_atk * 3 + base_def * 2 + base_spd * 2 + 50;
  return {
    pet_type: spec.pet_type,
    pet_name: spec.pet_name,
    element: spec.element,
    rarity: 'Tối Thượng',
    rarity_key: 'mythic',
    is_unique: true,
    is_vampire: true,
    is_kemonomimi: false,
    is_elf: false,
    is_angel: false,
    species_tag: 'vampire',
    species_label: 'Huyết Tộc (Vampire)',
    archetype: spec.archetype,
    gender: 'female',
    base_atk,
    base_def,
    base_spd,
    base_hp,
    base_crit,
    base_power,
    combat_hp_mult: spec.combat_hp_mult,
    mode_shock_atk_mult: spec.modeShockAtkMult,
    hax_skill: spec.hax_skill,
    hax_description: spec.hax_description,
    drop_rate: 0.6,
    is_starter: false,
    is_exclusive_fuyumi: false,
    image_file: `pets/${spec.pet_type}.webp`,
    emoji_key: spec.pet_type,
  };
}

export const V30_VAMPIRE_PETS = V30_VAMPIRE_PET_SPECS.map(buildVampirePetRecord);
export const V30_VAMPIRE_BY_ID = Object.fromEntries(V30_VAMPIRE_PETS.map((p) => [p.pet_type, p]));
export const V30_VAMPIRE_MODE_SHOCK_MULT_BY_PET = Object.freeze(
  Object.fromEntries(V30_VAMPIRE_PET_SPECS.map((s) => [s.pet_type, Number(s.modeShockAtkMult || 0.28)])),
);

export const V30_VAMPIRE_PET_HAX = Object.fromEntries(
  V30_VAMPIRE_PET_SPECS.map((s) => [s.pet_type, { ...s.hax }]),
);

export const V30_VAMPIRE_PET_ULTIMATES = Object.fromEntries(
  V30_VAMPIRE_PET_SPECS.map((s) => [s.pet_type, s.ult]),
);

export const V30_VAMPIRE_EVOLUTIONS = Object.fromEntries(
  V30_VAMPIRE_PET_SPECS.map((s) => [
    s.pet_type,
    {
      base_pet_type: s.pet_type,
      evolved_name: `${s.pet_name} (Chân Thần)`,
      element: s.element,
      evo_image_file: `pets/${s.pet_type}_evo.webp`,
      evo_emoji_key: VAMPIRE_SHORT_EMOJI_KEYS[s.pet_type]?.evo || `${s.pet_type}_evo`,
      stat_mult: s.stat_mult,
      ultimate: s.ult,
    },
  ]),
);
export const V30_VAMPIRE_PET_EVOLUTIONS = V30_VAMPIRE_EVOLUTIONS;

export const V30_VAMPIRE_HON_NGUYEN = Object.fromEntries(
  V30_VAMPIRE_PET_SPECS.map((s) => [
    s.pet_type,
    {
      base_pet_type: s.pet_type,
      hon_nguyen_name: s.hon_nguyen_name,
      element: s.element,
      is_vampire: true,
      is_kemonomimi: false,
      is_elf: false,
      is_angel: false,
      species_tag: 'vampire',
      species_label: 'Huyết Tộc (Vampire)',
      gender: 'female',
      hn_image_file: `pets/${s.pet_type}_hon_nguyen_icon.webp`,
      hn_image_fallback: `hon_nguyen_icons/${s.pet_type}_hn.webp`,
      hn_splash_file: `pets/${s.pet_type}_hon_nguyen.webp`,
      hn_emoji_key: VAMPIRE_SHORT_EMOJI_KEYS[s.pet_type]?.hn || `${s.pet_type}_hn`,
      stat_mult: s.hn_mult,
      hp_mult: s.hp_mult,
      min_level: 100,
      min_star: 10,
      min_bond_tier: 9,
    },
  ]),
);
export const V30_VAMPIRE_HON_NGUYEN_EVOLUTIONS = V30_VAMPIRE_HON_NGUYEN;

export const V30_VAMPIRE_GENESIS_SKILLS = Object.freeze(
  V30_VAMPIRE_PET_SPECS.map((s) => Object.freeze({
    petType: s.pet_type,
    element: s.element,
    species_tag: 'vampire',
    genesisId: s.genesis.genesisId,
    name: s.genesis.name,
    mechanicTag: s.genesis.mechanicTag,
    desc: s.genesis.desc,
  })),
);

export const V30_VAMPIRE_GENESIS_BY_PET = Object.freeze(
  Object.fromEntries(V30_VAMPIRE_GENESIS_SKILLS.map((g) => [g.petType, g])),
);

export const V30_VAMPIRE_SPECIES_MAP = Object.freeze(
  Object.fromEntries(V30_VAMPIRE_PET_SPECS.map((s) => [s.pet_type, s.quanliSpecies])),
);

export const V30_VAMPIRE_TASTE_PROFILES = Object.freeze(
  Object.fromEntries(V30_VAMPIRE_PET_SPECS.map((s) => [s.pet_type, s.taste])),
);

const builtVampireDomains = buildVampireSignatureDomainsFromSpecs(V30_VAMPIRE_SIG_DOMAIN_SPECS);

export const V30_VAMPIRE_DOMAINS = builtVampireDomains.domains;
export const V30_VAMPIRE_DIVINE_SENSES = builtVampireDomains.senses;
export const V30_VAMPIRE_DIVINE_REALMS = builtVampireDomains.realms;
export const V30_VAMPIRE_SIGNATURE_DOMAINS = builtVampireDomains.allItems;
export const V30_VAMPIRE_SIG_DOMAIN_BY_ID = builtVampireDomains.byId;
export const V30_VAMPIRE_SIG_DOMAINS_BY_PET = builtVampireDomains.byPet;
export const V30_VAMPIRE_SIG_DOMAIN_ULTIMATES = builtVampireDomains.ultimates;
export const V30_VAMPIRE_SIG_DOMAIN_GENESIS = builtVampireDomains.genesis;

export function isVampireSignatureDomainItem(entityOrId) {
  if (!entityOrId) return false;
  if (typeof entityOrId === 'string') return Boolean(V30_VAMPIRE_SIG_DOMAIN_BY_ID[entityOrId.trim().toLowerCase()]);
  const id = String(entityOrId.domain_id || entityOrId.sense_id || entityOrId.realm_id || entityOrId.entity_id || entityOrId.item_id || entityOrId.id || '').trim().toLowerCase();
  return Boolean(entityOrId.is_signature_domain || (id && V30_VAMPIRE_SIG_DOMAIN_BY_ID[id]));
}

export function isVampireSignatureDomainOffOwner(entityOrId, petType) {
  const id = typeof entityOrId === 'string'
    ? entityOrId.trim().toLowerCase()
    : String(entityOrId?.domain_id || entityOrId?.sense_id || entityOrId?.realm_id || entityOrId?.entity_id || entityOrId?.item_id || entityOrId?.id || '').trim().toLowerCase();
  const meta = (id && V30_VAMPIRE_SIG_DOMAIN_BY_ID[id]) || (typeof entityOrId === 'object' ? entityOrId : null);
  if (!meta || !meta.is_signature_domain) return false;
  const owner = String(meta.signature_pet_type || meta.owner_pet_id || '').trim();
  const equippedPet = String(petType || '').trim();
  if (!owner || !equippedPet) return true;
  return owner !== equippedPet;
}
