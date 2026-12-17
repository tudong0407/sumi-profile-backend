/**
 * src/data/v20ExpansionCatalog.js
 * Hệ Sinh Thái Mở Rộng SuMi Ver 2.0 (Phase 2B Content Catalog):
 * - 20 Nữ Thú Nhân Độc Nhất Mới (V20_UNIQUE_KEMO_PETS, base_power 4.650–4.760, Chân Thần 1.34–1.38x)
 * - 30 Linh Thú Độc Nhất Mới (V20_UNIQUE_BEAST_PETS, base_power 3.720–4.030, Chân Thần 1.28–1.34x, zero DoT xuyên khiên tràn lan)
 * - 30 Linh Thú Thần Thoại Mới (V20_MYTHIC_PETS, base_power 3.320–3.520)
 * - 50 Ultimate Tái Kích Hoạt & 50 Chân Thần Tiến Hóa (V20_PET_ULTIMATES / V20_PET_EVOLUTIONS)
 * - 30 Pháp Bảo Thần Thoại Mới (weapon_mythic_49..78) + 10 Pháp Bảo Chân Thần Mới (weapon_v20_ct_*)
 * - 30 Tiến Hóa Vũ Khí Chân Thần (20 cũ + 10 mới, V20_WEAPON_EVOLUTIONS & V20_EVOLVED_WEAPON_HAX)
 * - 40 Lĩnh Vực Mới (20 Linh Vực + 10 Thần Thức + 10 Thần Cảnh, chữ ký modifier duy nhất 100%)
 * - 31 Tiến Hóa Hồn Nguyên (30 Kemo + 1 Fuyumi Cửu Vĩ Hồng Hồ) & helper upgradeHonNguyenUltimateDef()
 * - 3 Đá / Mảnh Tiến Hóa Ver 2.0 (hon_nguyen_dao_tinh, chan_than_binh_tinh, chan_than_binh_manh)
 *
 * Quy tắc:
 * - Tuyệt đối KHÔNG dùng Unicode emoji Windows (kể cả ký tự mũi tên hai chiều).
 * - Chỉ dùng khóa HAX / Ultimate / Domain đã được hỗ trợ thực sự tại battleEngine.
 */

import { em } from '../config/emojiHelper.js';
import { V26_HON_NGUYEN_EVOLUTIONS } from './v26ExpansionCatalog.js';
import { V27_HON_NGUYEN_EVOLUTIONS } from './v27ExpansionCatalog.js';
import { V30_GEN2_HON_NGUYEN } from './v30Gen2PetsCatalog.js';
import { V30_VAMPIRE_HON_NGUYEN } from './v30VampireCatalog.js';

function rawPower(atk, def, spd) {
  return atk * 3 + def * 2 + spd * 2;
}

// =========================================================================
// 1. 20 NỮ THÚ NHÂN ĐỘC NHẤT MỚI (2/Hệ x 10 Hệ)
//    Role split chuẩn: 4 Elite DoT, 5 Shield/DEF, 4 Pure DMG/Crit, 4 Evasion/Reflect, 3 Effect
//    base_power (atk*3 + def*2 + spd*2 + 50) và rawPower đều nằm chặt trong [4650, 4760]
// =========================================================================
const KEMO_SPECS = [
  // Kim (2): Evasion/Reflect + Pure DMG/Crit
  {
    pet_type: 'linh_tieu_ngan_hac_co',
    pet_name: 'Linh Tiêu Ngân Hạc Cơ',
    element: 'Kim',
    role: 'evasion_reflect',
    species_tag: 'kemonomimi',
    archetype: 'Ngân Hạc Thú Nhân (Nữ)',
    hnName: 'Linh Tiêu - Thái Bạch Kiếm Hạc Thánh Nữ',
    stats: [668, 598, 742, 3980, 19], // raw 4684, +50 = 4734
    stat_mult: { atk: 1.36, def: 1.34, spd: 1.38, hp: 1.35 },
    hn_mult: { atk: 1.44, def: 1.42, spd: 1.48 },
    hax_skill: 'Bạch Hạc Kiếm Ảnh',
    hax_description: '+24% Né tránh, khi né phản kích 65% ATK xuyên 45% DEF & hồi 8% MaxHP.',
    hax: {
      label: 'Bạch Hạc Kiếm Ảnh',
      dodgePct: 0.24,
      dodgeCounterAtkRatio: 0.65,
      dodgeCounterDefPierce: 0.45,
      dodgeCounterLabel: 'Bạch Hạc Kiếm Ảnh',
      onDodgeHealPct: 0.08,
    },
    ult: {
      id: 'ult_linh_tieu_ngan_hac_co',
      name: 'Thái Bạch Thiên Vũ Loạn Trảm',
      trigger: { kind: 'turnsOrDodges', turns: 3, dodges: 2, label: 'Đủ 3 hiệp hoặc Né 2 đòn' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.95, ignoreDodge: true, guaranteeDodgeNextHit: true, spdBuffPct: 0.18, spdBuffTurns: 2 },
      desc: 'Gây 195% ATK không thể né, bảo đảm né 100% đòn kế & +18% SPD (2h) (CD 4)',
    },
  },
  {
    pet_type: 'han_kim_tuyet_bao_co',
    pet_name: 'Hàn Kim Tuyết Báo Cơ',
    element: 'Kim',
    role: 'pure_dmg_crit',
    species_tag: 'kemonomimi',
    archetype: 'Tuyết Báo Thú Nhân (Nữ)',
    hnName: 'Hàn Kim - Phá Không Tuyết Báo Nữ Đế',
    stats: [744, 558, 672, 3820, 20], // raw 4692, +50 = 4742
    stat_mult: { atk: 1.38, def: 1.34, spd: 1.37, hp: 1.35 },
    hn_mult: { atk: 1.48, def: 1.42, spd: 1.46 },
    hax_skill: 'Tuyết Nhận Đoạt Mệnh',
    hax_description: 'Xuyên 42% DEF, tăng +28% ST Bạo Kích & bạo kích xuyên 46% Khiên (Chân Thần 52%).',
    hax: {
      label: 'Tuyết Nhận Đoạt Mệnh',
      defPiercePct: 0.42,
      critDmgBonusPct: 0.28,
      critShieldPiercePct: 0.52,
    },
    ult: {
      id: 'ult_han_kim_tuyet_bao_co',
      name: 'Hàn Mang Phá Không Nhất Kích',
      trigger: { kind: 'critsOrDmgDealt', crits: 3, pctMaxHp: 1.85, label: 'Đủ 3 Bạo Kích hoặc gây 185% MaxHP ST' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 2.15, guaranteeCrit: true, ignoreDmgRed: true, defDebuffPct: 0.26, defDebuffTurns: 2 },
      desc: 'Gây 215% ATK Bạo Kích chắc chắn (Xuyên Giảm ST) & Giảm 26% DEF địch (2h) (CD 4)',
    },
  },

  // Mộc (2): Elite DoT + Effect
  {
    pet_type: 'luc_anh_khong_tuoc_co',
    pet_name: 'Lục Ảnh Khổng Tước Cơ',
    element: 'Mộc',
    role: 'elite_dot',
    species_tag: 'kemonomimi',
    archetype: 'Khổng Tước Thú Nhân (Nữ)',
    hnName: 'Lục Ảnh - Vạn Độc Khổng Tước Đế Cơ',
    stats: [692, 640, 662, 4120, 18], // raw 4680, +50 = 4730
    stat_mult: { atk: 1.36, def: 1.35, spd: 1.35, hp: 1.36 },
    hn_mult: { atk: 1.45, def: 1.43, spd: 1.44 },
    hax_skill: 'Vạn Độc Khổng Tước Vũ',
    hax_description: 'Mỗi đòn gieo Độc 6.5% MaxHP (xuyên Khiên), giảm 24% Hồi Máu & tích 15% Lượng Độc thành Khiên.',
    hax: {
      label: 'Vạn Độc Khổng Tước Vũ',
      poisonPct: 0.065,
      poisonIgnoresShield: true,
      healRedOnHitPct: 0.24,
      healReductionTurns: 2,
      poisonToShieldPct: 0.15,
    },
    ult: {
      id: 'ult_luc_anh_khong_tuoc_co',
      name: 'Thiên Vũ Bách Độc Tỏa Hồn',
      trigger: { kind: 'poisonStacksOrShieldAbsorb', stacks: 4, shieldAbsorbPct: 1.1, label: 'Gây 4 tầng Độc hoặc Khiên chặn 110% MaxHP' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.65, poisonPct: 0.09, poisonTurns: 3, healReductionPct: 0.55, healReductionTurns: 3 },
      desc: 'Gây 165% ATK, gieo Độc 9%/h (3h) & Giảm 55% Hồi Máu địch (3h) (CD 4)',
    },
  },
  {
    pet_type: 'lac_anh_dao_linh_tien',
    pet_name: 'Lạc Anh Đào Linh Tiên',
    element: 'Mộc',
    role: 'effect',
    species_tag: 'kemonomimi',
    archetype: 'Hoa Đào Thú Nhân (Nữ)',
    hnName: 'Lạc Anh - Vĩnh Hằng Đào Hoa Thánh Mẫu',
    stats: [676, 650, 678, 4210, 18], // raw 4684, +50 = 4734
    stat_mult: { atk: 1.35, def: 1.36, spd: 1.36, hp: 1.38 },
    hn_mult: { atk: 1.43, def: 1.45, spd: 1.45 },
    hax_skill: 'Đào Hoa Chiếu Hồn',
    hax_description: '32% Mị Hoặc khiến địch tự đánh bản thân, thanh tẩy 1 debuff mỗi 2 hiệp & +20% Hiệu quả Hồi Máu.',
    hax: {
      label: 'Đào Hoa Chiếu Hồn',
      charmPct: 0.32,
      turnCleanseInterval: 2,
      healBonusPct: 0.20,
    },
    ult: {
      id: 'ult_lac_anh_dao_linh_tien',
      name: 'Vĩnh Xuân Lạc Anh Phổ Chiếu',
      trigger: { kind: 'healsOrCleanses', count: 3, pctMaxHp: 0.55, label: 'Đủ 3 lần Hồi/Thanh tẩy hoặc hồi 55% MaxHP' },
      cooldownTurns: 4,
      effect: { cleanseAll: true, healMaxHpPct: 0.22, enemyDmgDebuffPct: 0.22, enemyDmgDebuffTurns: 2, stunChance: 0.45 },
      desc: 'Thanh tẩy toàn bộ debuff, hồi 22% MaxHP, giảm 22% ST địch (2h) & 45% Choáng (CD 4)',
    },
  },

  // Thủy (2): Effect + Shield/DEF
  {
    pet_type: 'hong_lien_cam_ly_tien',
    pet_name: 'Hồng Liên Cẩm Lý Tiên',
    element: 'Thủy',
    role: 'effect',
    species_tag: 'kemonomimi',
    archetype: 'Cẩm Lý Thú Nhân (Nữ)',
    hnName: 'Hồng Liên - Nhân Quả Long Môn Thánh Nữ',
    stats: [674, 646, 686, 4180, 18], // raw 4686, +50 = 4736
    stat_mult: { atk: 1.35, def: 1.35, spd: 1.37, hp: 1.37 },
    hn_mult: { atk: 1.43, def: 1.44, spd: 1.46 },
    hax_skill: 'Cẩm Lý Độ Nhân Quả',
    hax_description: '30% phản ngược debuff lên địch, hồi 6% MaxHP mỗi hiệp & giảm 18% ST địch nhận vào.',
    hax: {
      label: 'Cẩm Lý Độ Nhân Quả',
      debuffReflectChance: 0.30,
      turnHealInterval: 1,
      turnHealPct: 0.06,
      dmgRedPct: 0.18,
    },
    ult: {
      id: 'ult_hong_lien_cam_ly_tien',
      name: 'Liên Hoa Thủy Kính Nghịch Chuyển',
      trigger: { kind: 'debuffsOrHealPct', count: 4, pctMaxHp: 0.55, label: 'Gây/nhận 4 Debuff hoặc hồi 55% MaxHP' },
      cooldownTurns: 4,
      effect: { reflectAllDebuffs: true, cleanseAll: true, healMaxHpPct: 0.18, shieldMaxHpPct: 0.20 },
      desc: 'Phản ngược toàn bộ debuff lên địch, thanh tẩy, hồi 18% HP & tạo Khiên 20% MaxHP (CD 4)',
    },
  },
  {
    pet_type: 'u_lam_hai_mau_co',
    pet_name: 'U Lam Hải Mẫu Cơ',
    element: 'Thủy',
    role: 'shield_def',
    species_tag: 'kemonomimi',
    archetype: 'Hải Mẫu Thú Nhân (Nữ)',
    hnName: 'U Lam - Trầm Uyên Thủy Mẫu Đế Nữ',
    stats: [626, 734, 668, 4560, 17], // raw 4682, +50 = 4732
    stat_mult: { atk: 1.34, def: 1.38, spd: 1.35, hp: 1.38 },
    hn_mult: { atk: 1.42, def: 1.48, spd: 1.43 },
    hax_skill: 'Thâm Uyên Thủy Kết',
    hax_description: 'Vào trận tạo Khiên 26% MaxHP, mỗi 2 hiệp tạo Khiên 16% MaxHP & tăng +25% Độ Dày Khiên.',
    hax: {
      label: 'Thâm Uyên Thủy Kết',
      startShieldPct: 0.26,
      turnShieldInterval: 2,
      turnShieldPct: 0.16,
      shieldBonusPct: 0.25,
    },
    ult: {
      id: 'ult_u_lam_hai_mau_co',
      name: 'Thủy Mẫu Kết Giới Vạn Trọng',
      trigger: { kind: 'shieldTurnsOrHeal', turns: 3, healPctMaxHp: 0.70, label: 'Duy trì Khiên 3 hiệp hoặc hồi 70% MaxHP' },
      cooldownTurns: 4,
      effect: { shieldMaxHpPct: 0.36, freezeTurns: 1, dmgRedPct: 0.28, dmgRedTurns: 2 },
      desc: 'Tạo Khiên 36% MaxHP, Đóng Băng địch 1h & Giảm 28% ST nhận vào (2h) (CD 4)',
    },
  },

  // Hỏa (2): Elite DoT + Pure DMG/Crit
  {
    pet_type: 'xich_nhat_kim_o_nu',
    pet_name: 'Xích Nhật Kim Ô Nữ',
    element: 'Hỏa',
    role: 'elite_dot',
    species_tag: 'kemonomimi',
    archetype: 'Kim Ô Thú Nhân (Nữ)',
    hnName: 'Phù Tang - Thập Nhật Kim Ô Nữ Đế',
    stats: [702, 628, 660, 4050, 18], // raw 4682, +50 = 4732
    stat_mult: { atk: 1.37, def: 1.34, spd: 1.36, hp: 1.35 },
    hn_mult: { atk: 1.47, def: 1.42, spd: 1.45 },
    hax_skill: 'Thái Dương Chân Hỏa',
    hax_description: 'Thiêu Đốt 6.5% MaxHP xuyên Khiên mỗi đòn, +25% Kháng DoT & Xuyên 35% DEF.',
    hax: {
      label: 'Thái Dương Chân Hỏa',
      burnOnHitPct: 0.065,
      burnIgnoresShield: true,
      defPiercePct: 0.35,
      dotResistPct: 0.25,
    },
    ult: {
      id: 'ult_xich_nhat_kim_o_nu',
      name: 'Thập Nhật Phần Thiên Kiếp',
      trigger: { kind: 'burnStacksOrDmg', stacks: 4, pctMaxHp: 1.80, label: 'Đủ 4 tầng Thiêu Đốt hoặc gây 180% MaxHP ST' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.85, burnPct: 0.095, burnTurns: 3, burnIgnoresShield: true, defDebuffPct: 0.22, defDebuffTurns: 2 },
      desc: 'Gây 185% ATK, Thiêu Đốt 9.5%/h (3h, xuyên Khiên) & Giảm 22% DEF địch (2h) (CD 4)',
    },
  },
  {
    pet_type: 'xich_tieu_huynh_hoa_co',
    pet_name: 'Xích Tiêu Huỳnh Hỏa Cơ',
    element: 'Hỏa',
    role: 'pure_dmg_crit',
    species_tag: 'kemonomimi',
    archetype: 'Huỳnh Hỏa Thú Nhân (Nữ)',
    hnName: 'Xích Tiêu - Tinh Diệm Huỳnh Hỏa Thánh Cơ',
    stats: [738, 560, 676, 3840, 20], // raw 4686, +50 = 4736
    stat_mult: { atk: 1.38, def: 1.34, spd: 1.37, hp: 1.35 },
    hn_mult: { atk: 1.48, def: 1.42, spd: 1.46 },
    hax_skill: 'Huỳnh Hỏa Bạo Liệt',
    hax_description: 'Tăng +12% Bạo Kích thẳng, mỗi lần đánh cộng +7% ATK (tối đa 5 tầng) & +20% ST Bạo.',
    hax: {
      label: 'Huỳnh Hỏa Bạo Liệt',
      flatCritPct: 0.12,
      atkStackPct: 0.07,
      atkStackMax: 5,
      critDmgBonusPct: 0.20,
    },
    ult: {
      id: 'ult_xich_tieu_huynh_hoa_co',
      name: 'Xích Tiêu Tinh Diệm Cuồng Bạo',
      trigger: { kind: 'critsOrDefShred', crits: 3, defShredPct: 0.24, label: 'Đủ 3 Bạo Kích hoặc phá 24% DEF địch' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 2.20, guaranteeCrit: true, ignoreDodge: true, atkBuffPct: 0.24, atkBuffTurns: 2 },
      desc: 'Gây 220% ATK Bạo Kích tất trúng & +24% ATK bản thân (2h) (CD 4)',
    },
  },

  // Thổ (2): Shield/DEF + Evasion/Reflect
  {
    pet_type: 'cuu_tran_ngoc_quy_co',
    pet_name: 'Cửu Trấn Ngọc Quy Cơ',
    element: 'Thổ',
    role: 'shield_def',
    species_tag: 'kemonomimi',
    archetype: 'Huyền Quy Thú Nhân (Nữ)',
    hnName: 'Hậu Thổ - Bất Động Huyền Quy Thánh Mẫu',
    stats: [614, 750, 670, 4640, 16], // raw 4682, +50 = 4732
    stat_mult: { atk: 1.34, def: 1.38, spd: 1.34, hp: 1.38 },
    hn_mult: { atk: 1.42, def: 1.48, spd: 1.42 },
    hax_skill: 'Ngọc Quy Bất Động Giáp',
    hax_description: 'Chuyển 35% DEF thành ATK cộng thêm, +28% Kháng ST Chuẩn & giảm 28% ST Bạo Kích nhận vào.',
    hax: {
      label: 'Ngọc Quy Bất Động Giáp',
      defToAtkPct: 0.35,
      trueDmgResistPct: 0.28,
      critDmgRedPct: 0.28,
    },
    ult: {
      id: 'ult_cuu_tran_ngoc_quy_co',
      name: 'Cửu Trấn Địa Mạch Hộ Thể',
      trigger: { kind: 'shieldsOrDmgTaken', shields: 3, pctMaxHp: 1.45, label: 'Tạo Khiên 3 lần hoặc chịu 145% MaxHP ST' },
      cooldownTurns: 4,
      effect: { shieldMaxHpPct: 0.34, defBuffPct: 0.35, defBuffTurns: 2, trueDmgResistBuffPct: 0.35, trueDmgResistBuffTurns: 2 },
      desc: 'Tạo Khiên 34% MaxHP, +35% DEF & +35% Kháng ST Chuẩn (2h) (CD 4)',
    },
  },
  {
    pet_type: 'cuu_sac_linh_duong_co',
    pet_name: 'Cửu Sắc Linh Dương Cơ',
    element: 'Thổ',
    role: 'evasion_reflect',
    species_tag: 'kemonomimi',
    archetype: 'Linh Dương Thú Nhân (Nữ)',
    hnName: 'Đôn Hoàng - Cửu Thải Thần Dương Thánh Nữ',
    stats: [656, 616, 740, 4020, 18], // raw 4680, +50 = 4730
    stat_mult: { atk: 1.35, def: 1.36, spd: 1.38, hp: 1.36 },
    hn_mult: { atk: 1.43, def: 1.45, spd: 1.47 },
    hax_skill: 'Cửu Sắc Huyễn Ảnh',
    hax_description: '+22% Né tránh, phản 24% sát thương trực tiếp nhận vào (xuyên 30% Khiên) & né đòn cướp 8% ATK địch (tối đa 4 tầng).',
    hax: {
      label: 'Cửu Sắc Huyễn Ảnh',
      dodgePct: 0.22,
      reflectPct: 0.24,
      onDodgeStealAtkPct: 0.08,
      onDodgeStealMaxStacks: 4,
      onDodgeStealTurns: 3,
    },
    ult: {
      id: 'ult_cuu_sac_linh_duong_co',
      name: 'Đôn Hoàng Thánh Dương Phản Chiếu',
      trigger: { kind: 'healsOrDodges', count: 3, label: 'Tổng số lần Hồi Máu + Né đạt 3 lần' },
      cooldownTurns: 4,
      effect: { healMaxHpPct: 0.24, shieldReflectPct: 0.35, shieldReflectTurns: 2, dodgeBuffPct: 0.20, dodgeBuffTurns: 2 },
      desc: 'Hồi 24% MaxHP, tạo Khiên Phản 35% ST & +20% Né tránh (2h) (CD 4)',
    },
  },

  // Lôi (2): Evasion/Reflect + Pure DMG/Crit
  {
    pet_type: 'kinh_loi_tu_yen_co',
    pet_name: 'Kinh Lôi Tử Yến Cơ',
    element: 'Lôi',
    role: 'evasion_reflect',
    species_tag: 'kemonomimi',
    archetype: 'Tử Yến Thú Nhân (Nữ)',
    hnName: 'Kinh Lôi - Chớp Ảnh Tử Yến Nữ Đế',
    stats: [666, 594, 748, 3960, 19], // raw 4682, +50 = 4732
    stat_mult: { atk: 1.36, def: 1.34, spd: 1.38, hp: 1.35 },
    hn_mult: { atk: 1.44, def: 1.42, spd: 1.48 },
    hax_skill: 'Tử Điện Kinh Yến',
    hax_description: '+23% Né tránh, +16% SPD vĩnh viễn & mỗi đòn 42% tung đòn phụ 65% ATK xuyên 40% DEF.',
    hax: {
      label: 'Tử Điện Kinh Yến',
      dodgePct: 0.23,
      permanentSpdBonusPct: 0.16,
      extraStrike: { chance: 0.42, atkRatio: 0.65, defPierce: 0.40, label: 'Tử Điện Kinh Yến' },
    },
    ult: {
      id: 'ult_kinh_loi_tu_yen_co',
      name: 'Cửu Thiên Lôi Yến Loạn Ảnh',
      trigger: { kind: 'turnsOrDodges', turns: 3, dodges: 2, label: 'Đủ 3 hiệp hoặc Né 2 đòn' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.85, spdStealPct: 0.20, stunChance: 0.45, dodgeBuffPct: 0.22, dodgeBuffTurns: 2 },
      desc: 'Gây 185% ATK, cướp 20% SPD địch, 45% Choáng & +22% Né (2h) (CD 4)',
    },
  },
  {
    pet_type: 'thien_am_loi_thien_co',
    pet_name: 'Thiên Âm Lôi Thiền Cơ',
    element: 'Lôi',
    role: 'pure_dmg_crit',
    species_tag: 'kemonomimi',
    archetype: 'Kim Thiền Thú Nhân (Nữ)',
    hnName: 'Thiên Âm - Trầm Mặc Kim Thiền Đế Cơ',
    stats: [736, 566, 672, 3880, 20], // raw 4684, +50 = 4734
    stat_mult: { atk: 1.38, def: 1.34, spd: 1.37, hp: 1.35 },
    hn_mult: { atk: 1.48, def: 1.43, spd: 1.46 },
    hax_skill: 'Lôi Âm Chấn Phạt',
    hax_description: 'Đòn đánh bỏ qua 35% Giảm Sát Thương địch, 28% Choáng & bạo kích gây thêm 14% ATK ST chuẩn.',
    hax: {
      label: 'Lôi Âm Chấn Phạt',
      ignoreEnemyDmgRedPct: 0.35,
      ccProc: { chance: 0.28, kind: 'stun', skill: 'Lôi Âm Chấn Phạt' },
      critBonusTrueAtkPct: 0.14,
    },
    ult: {
      id: 'ult_thien_am_loi_thien_co',
      name: 'Thiên Âm Trầm Mặc Lôi Đình',
      trigger: { kind: 'firstStrikesOrStuns', count: 2, label: 'Đạt 2 lượt Đánh Trước hoặc Choáng địch' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 2.05, stunChance: 0.60, defDebuffPct: 0.25, defDebuffTurns: 2 },
      desc: 'Gây 205% ATK, 60% Choáng Lôi Phạt & Giảm 25% DEF địch (2h) (CD 4)',
    },
  },

  // Quang (2): Shield/DEF + Effect
  {
    pet_type: 'dao_tri_bach_nga_co',
    pet_name: 'Dao Trì Bạch Nga Cơ',
    element: 'Quang',
    role: 'shield_def',
    species_tag: 'kemonomimi',
    archetype: 'Bạch Nga Thú Nhân (Nữ)',
    hnName: 'Dao Trì - Tịnh Thế Bạch Nga Thánh Nữ',
    stats: [624, 738, 668, 4520, 17], // raw 4684, +50 = 4734
    stat_mult: { atk: 1.34, def: 1.38, spd: 1.35, hp: 1.38 },
    hn_mult: { atk: 1.42, def: 1.47, spd: 1.44 },
    hax_skill: 'Thánh Quang Ngọc Vũ',
    hax_description: 'Hấp thụ 22% ST địch thành Khiên, mỗi 2 hiệp thanh tẩy 1 debuff & +25% Kháng Hiệu Ứng Bạo.',
    hax: {
      label: 'Thánh Quang Ngọc Vũ',
      absorbDmgAsShieldPct: 0.22,
      turnCleanseInterval: 2,
      critResistPct: 0.25,
    },
    ult: {
      id: 'ult_dao_tri_bach_nga_co',
      name: 'Dao Trì Tịnh Thế Thánh Thuẫn',
      trigger: { kind: 'shieldsOrCleanses', shields: 3, cleanses: 2, label: 'Tạo Khiên 3 lần hoặc Thanh tẩy 2 lần' },
      cooldownTurns: 4,
      effect: { shieldMaxHpPct: 0.34, cleanseAll: true, healMaxHpPct: 0.16, stripBuffCount: 1 },
      desc: 'Tạo Khiên 34% MaxHP, thanh tẩy toàn bộ debuff, hồi 16% HP & xóa 1 buff địch (CD 4)',
    },
  },
  {
    pet_type: 'thien_quang_huyen_diep_tien',
    pet_name: 'Thiên Quang Huyễn Điệp Tiên',
    element: 'Quang',
    role: 'effect',
    species_tag: 'kemonomimi',
    archetype: 'Thần Điệp Thú Nhân (Nữ)',
    hnName: 'Thiên Quang - Thất Thải Lăng Kính Thánh Nữ',
    stats: [678, 638, 688, 4120, 18], // raw 4686, +50 = 4736
    stat_mult: { atk: 1.36, def: 1.35, spd: 1.37, hp: 1.36 },
    hn_mult: { atk: 1.45, def: 1.43, spd: 1.47 },
    hax_skill: 'Thất Thải Mộng Kính',
    hax_description: '32% Mù địch khi bị đánh, 28% Mù chủ động khi tấn công & +20% Chính Xác bản thân.',
    hax: {
      label: 'Thất Thải Mộng Kính',
      passiveBlindChance: 0.32,
      ccProc: { chance: 0.28, kind: 'blind', skill: 'Thất Thải Mộng Kính' },
      flatAccuracyBonus: 0.20,
    },
    ult: {
      id: 'ult_thien_quang_huyen_diep_tien',
      name: 'Lăng Kính Thất Thải Mộng Cảnh',
      trigger: { kind: 'debuffsOrDmgTaken', count: 4, pctMaxHp: 1.45, label: 'Đủ 4 Debuff hoặc chịu 145% MaxHP ST' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.80, blindTurns: 2, stripBuffCount: 2, addLinhMach: 2 },
      desc: 'Gây 180% ATK, Mù 2h, xóa 2 buff địch & +2 Linh Mạch cho Vực phe ta (CD 4)',
    },
  },

  // Ám (2): Elite DoT + Pure DMG/Crit
  {
    pet_type: 'tuyet_da_ngan_xa_co',
    pet_name: 'Tuyệt Dạ Ngân Xà Cơ',
    element: 'Ám',
    role: 'elite_dot',
    species_tag: 'kemonomimi',
    archetype: 'Ngân Xà Thú Nhân (Nữ)',
    hnName: 'Tuyệt Dạ - Băng Độc Ngân Xà Ma Đế',
    stats: [698, 632, 662, 4080, 18], // raw 4682, +50 = 4732
    stat_mult: { atk: 1.37, def: 1.35, spd: 1.35, hp: 1.36 },
    hn_mult: { atk: 1.46, def: 1.43, spd: 1.44 },
    hax_skill: 'Ngân Xà Phệ Độc',
    hax_description: 'Mỗi đòn gieo Độc 6% MaxHP (xuyên Khiên), giảm 8% DEF cộng dồn (tối đa 32%) & 22% Hút Máu.',
    hax: {
      label: 'Ngân Xà Phệ Độc',
      poisonPct: 0.06,
      poisonIgnoresShield: true,
      defDebuffPerHitPct: 0.08,
      defDebuffMaxTotal: 0.32,
      lifestealPct: 0.22,
    },
    ult: {
      id: 'ult_tuyet_da_ngan_xa_co',
      name: 'Tuyệt Dạ Băng Độc Vạn Xà',
      trigger: { kind: 'debuffsOrLowEnemyHp', count: 4, enemyHpLt: 0.45, label: 'Gây 4 Debuff hoặc HP địch <= 45%' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.80, poisonPct: 0.09, poisonTurns: 3, lifestealUltPct: 0.30, enemyDmgDebuffPct: 0.20, enemyDmgDebuffTurns: 2 },
      desc: 'Gây 180% ATK, hút 30% ST Ult, gieo Độc 9%/h (3h) & Giảm 20% ST địch (CD 4)',
    },
  },
  {
    pet_type: 'da_uyen_huyen_nha_co',
    pet_name: 'Dạ Uyên Huyền Nha Cơ',
    element: 'Ám',
    role: 'pure_dmg_crit',
    species_tag: 'kemonomimi',
    archetype: 'Huyền Nha Thú Nhân (Nữ)',
    hnName: 'Dạ Uyên - Đoạt Mệnh Huyền Nha Nữ Đế',
    stats: [746, 554, 672, 3800, 20], // raw 4690, +50 = 4740
    stat_mult: { atk: 1.38, def: 1.34, spd: 1.37, hp: 1.34 },
    hn_mult: { atk: 1.48, def: 1.42, spd: 1.46 },
    hax_skill: 'Ám Nha Trảm Hồn',
    hax_description: 'Đòn đánh kết liễu mục tiêu < 20% HP (38%), xuyên 40% Khiên & gây +25% ST lên mục tiêu dưới 45% HP.',
    hax: {
      label: 'Ám Nha Trảm Hồn',
      executeHpPct: 0.20,
      executeChance: 0.38,
      shieldPiercePct: 0.40,
      lowEnemyHpThreshold: 0.45,
      lowEnemyHpBonusDmgPct: 0.25,
    },
    ult: {
      id: 'ult_da_uyen_huyen_nha_co',
      name: 'Dạ Uyên Tuyệt Sát Đen Tối',
      trigger: { kind: 'dmgOrLowEnemyHp', pctMaxHp: 1.65, enemyHpLt: 0.48, label: 'Gây 165% MaxHP ST hoặc HP địch <= 48%' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 2.05, trueMaxHpDmgPct: 0.10, healReductionPct: 0.50, healReductionTurns: 2 },
      desc: 'Gây 205% ATK + 10% MaxHP ST Chuẩn & Giảm 50% Hồi Máu địch (2h) (CD 4)',
    },
  },

  // Hư Không (2): Shield/DEF + Evasion/Reflect
  {
    pet_type: 'ngan_ha_tinh_kinh_co',
    pet_name: 'Ngân Hà Tinh Kình Cơ',
    element: 'Hư Không',
    role: 'shield_def',
    species_tag: 'kemonomimi',
    archetype: 'Tinh Kình Thú Nhân (Nữ)',
    hnName: 'Ngân Hà - Hộ Hải Tinh Kình Thánh Nữ',
    stats: [622, 742, 666, 4600, 17], // raw 4682, +50 = 4732
    stat_mult: { atk: 1.34, def: 1.38, spd: 1.35, hp: 1.38 },
    hn_mult: { atk: 1.42, def: 1.48, spd: 1.44 },
    hax_skill: 'Tinh Hải Hộ Thuẫn',
    hax_description: 'Mỗi 2 hiệp tạo Khiên 18% MaxHP, khi có Khiên tăng +22% DEF/ATK & giảm 22% ST nhận vào.',
    hax: {
      label: 'Tinh Hải Hộ Thuẫn',
      turnShieldInterval: 2,
      turnShieldPct: 0.18,
      shieldActiveAtkBonusPct: 0.22,
      shieldActiveDmgRedPct: 0.22,
    },
    ult: {
      id: 'ult_ngan_ha_tinh_kinh_co',
      name: 'Ngân Hà Tinh Hải Hộ Bích',
      trigger: { kind: 'shieldTurnsOrDmg', turns: 3, pctMaxHp: 1.60, label: 'Duy trì Khiên 3 hiệp hoặc gây 160% MaxHP ST' },
      cooldownTurns: 4,
      effect: { shieldMaxHpPct: 0.38, trueDmgResistBuffPct: 0.30, trueDmgResistBuffTurns: 2, stripAllBuffs: true },
      desc: 'Tạo Khiên 38% MaxHP, +30% Kháng ST Chuẩn (2h) & Xóa Sạch Buff Địch (CD 4)',
    },
  },
  {
    pet_type: 'luu_ly_tinh_nga_co',
    pet_name: 'Lưu Ly Tinh Nga Cơ',
    element: 'Hư Không',
    role: 'evasion_reflect',
    species_tag: 'kemonomimi',
    archetype: 'Tinh Nga Thú Nhân (Nữ)',
    hnName: 'Lưu Ly - Nhật Thực Tinh Nga Thánh Cơ',
    stats: [660, 610, 740, 3990, 19], // raw 4680, +50 = 4730
    stat_mult: { atk: 1.36, def: 1.35, spd: 1.38, hp: 1.35 },
    hn_mult: { atk: 1.44, def: 1.44, spd: 1.48 },
    hax_skill: 'Lưu Ly Tinh Kính',
    hax_description: '+22% Né tránh, khi né tăng +9% ATK (tối đa +36% ATK) & phản 22% ST nhận vào (xuyên 30% Khiên).',
    hax: {
      label: 'Lưu Ly Tinh Kính',
      dodgePct: 0.22,
      onDodgeAtkBuffPct: 0.09,
      onDodgeAtkBuffMax: 0.36,
      reflectPct: 0.22,
    },
    ult: {
      id: 'ult_luu_ly_tinh_nga_co',
      name: 'Nhật Thực Lưu Ly Hoán Ảnh',
      trigger: { kind: 'countersOrDmg', counters: 2, pctMaxHp: 1.65, label: 'Phản/Né 2 lần hoặc tổng ST 165% MaxHP' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.80, guaranteeDodgeNextHit: true, shieldReflectPct: 0.32, shieldReflectTurns: 2 },
      desc: 'Gây 180% ATK, bảo đảm né đòn kế & bật Khiên Phản 32% ST (2h) (CD 4)',
    },
  },

  // Hỗn Độn (2): Elite DoT + Shield/DEF
  {
    pet_type: 'cuu_thien_long_phuong_co',
    pet_name: 'Cửu Thiên Long Phượng Cơ',
    element: 'Hỗn Độn',
    role: 'elite_dot',
    species_tag: 'kemonomimi',
    archetype: 'Long Phượng Thú Nhân (Nữ)',
    hnName: 'Cửu Thiên - Song Diễm Long Phượng Nữ Đế',
    stats: [704, 626, 662, 4100, 19], // raw 4688, +50 = 4738
    stat_mult: { atk: 1.38, def: 1.35, spd: 1.36, hp: 1.36 },
    hn_mult: { atk: 1.47, def: 1.44, spd: 1.45 },
    hax_skill: 'Song Diễm Long Phượng',
    hax_description: 'Đòn đánh gây Thiêu Đốt 6.5% MaxHP xuyên Khiên, 1 lần chết giả hồi 32% HP + 18% Khiên.',
    hax: {
      label: 'Song Diễm Long Phượng',
      burnOnHitPct: 0.065,
      burnIgnoresShield: true,
      reviveHpPct: 0.32,
      reviveShieldPct: 0.18,
    },
    ult: {
      id: 'ult_cuu_thien_long_phuong_co',
      name: 'Long Phượng Song Diệm Tái Sinh',
      trigger: { kind: 'burnStacksOrRevive', stacks: 3, label: 'Gây 3 tầng Thiêu Đốt hoặc đã Tái Sinh' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.95, burnPct: 0.095, burnTurns: 3, burnIgnoresShield: true, restoreMissingHpPct: 0.25 },
      desc: 'Gây 195% ATK, Thiêu Đốt 9.5%/h (3h, xuyên Khiên) & hồi 25% HP đã mất (CD 4)',
    },
  },
  {
    pet_type: 'hong_mong_dao_lien_co',
    pet_name: 'Hồng Mông Đạo Liên Cơ',
    element: 'Hỗn Độn',
    role: 'shield_def',
    species_tag: 'kemonomimi',
    archetype: 'Đạo Liên Thú Nhân (Nữ)',
    hnName: 'Hồng Mông - Khai Nguyên Đạo Liên Thánh Mẫu',
    stats: [628, 736, 666, 4580, 17], // raw 4688, +50 = 4738
    stat_mult: { atk: 1.35, def: 1.38, spd: 1.35, hp: 1.38 },
    hn_mult: { atk: 1.44, def: 1.48, spd: 1.44 },
    hax_skill: 'Hồng Mông Đạo Đài',
    hax_description: 'Vào trận tạo Khiên 28% MaxHP, kháng 100% Choáng 2 hiệp đầu & sinh tồn tối thiểu 1 HP (1h Bất Tử).',
    hax: {
      label: 'Hồng Mông Đạo Đài',
      startShieldPct: 0.28,
      stunImmuneTurns: 2,
      cheatDeathMinHp1ImmortalTurns: 1,
    },
    ult: {
      id: 'ult_hong_mong_dao_lien_co',
      name: 'Khai Nguyên Đạo Liên Hộ Giới',
      trigger: { kind: 'dmgTakenOrOwnShieldBreak', pctMaxHp: 1.40, label: 'Chịu 140% MaxHP ST hoặc vỡ Khiên' },
      cooldownTurns: 4,
      effect: { shieldMaxHpPct: 0.36, cleanseAll: true, healMaxHpPct: 0.20, addLinhMach: 2 },
      desc: 'Tạo Khiên 36% MaxHP, thanh tẩy, hồi 20% HP & +2 Linh Mạch Vực phe ta (CD 4)',
    },
  },
];

// =========================================================================
// 2. 30 LINH THÚ ĐỘC NHẤT MỚI (3/Hệ x 10 Hệ, is_kemonomimi: false)
//    base_power và rawPower đều nằm chặt trong [3720, 4030]
//    Chân Thần stat_mult: 1.28–1.34
//    KHÔNG CÓ blanket shield-piercing DoT!
// =========================================================================
const BEAST_UNIQUE_SPECS = [
  // Kim (3)
  {
    pet_type: 'thai_bach_kim_ho_de',
    pet_name: 'Thái Bạch Kim Hồ Đế',
    element: 'Kim',
    species_tag: 'fox',
    stats: [596, 508, 530, 3580, 17], // raw 3864, +50 = 3914
    stat_mult: { atk: 1.33, def: 1.29, spd: 1.32, hp: 1.31 },
    hax_skill: 'Thái Bạch Kiếm Vĩ',
    hax_description: 'Xuyên 36% DEF & 30% tung đòn phụ 60% ATK xuyên 40% DEF.',
    hax: { label: 'Thái Bạch Kiếm Vĩ', defPiercePct: 0.36, extraStrike: { chance: 0.30, atkRatio: 0.60, defPierce: 0.40, label: 'Thái Bạch Kiếm Vĩ' } },
    ult: {
      id: 'ult_thai_bach_kim_ho_de',
      name: 'Thái Bạch Kim Kiếm Quét Sạch',
      trigger: { kind: 'hitsOrCounters', hits: 4, counters: 2, label: 'Đánh trúng 4 lần hoặc Phản 2 lần' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.85, guaranteeCrit: true, defDebuffPct: 0.22, defDebuffTurns: 2 },
      desc: 'Gây 185% ATK Bạo Kích chắc chắn & Giảm 22% DEF địch (2h) (CD 4)',
    },
  },
  {
    pet_type: 'cuu_kiem_kim_su_vuong',
    pet_name: 'Cửu Kiếm Kim Sư Vương',
    element: 'Kim',
    species_tag: 'tiger_lion',
    stats: [586, 528, 514, 3660, 16], // raw 3842, +50 = 3892
    stat_mult: { atk: 1.33, def: 1.31, spd: 1.29, hp: 1.31 },
    hax_skill: 'Kim Sư Bá Khiếu',
    hax_description: 'Đòn đánh giảm 20% ATK địch đầu trận (2h) & bạo kích tăng +22% ST.',
    hax: { label: 'Kim Sư Bá Khiếu', startAtkDebuffPct: 0.20, startAtkDebuffTurns: 2, critDmgBonusPct: 0.22 },
    ult: {
      id: 'ult_cuu_kiem_kim_su_vuong',
      name: 'Cửu Kiếm Kim Sư Nộ Hống',
      trigger: { kind: 'critsOrDmgDealt', crits: 3, pctMaxHp: 1.75, label: 'Đủ 3 Bạo Kích hoặc gây 175% MaxHP ST' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.95, stunChance: 0.40, atkBuffPct: 0.20, atkBuffTurns: 2 },
      desc: 'Gây 195% ATK, 40% Choáng & +20% ATK bản thân (2h) (CD 4)',
    },
  },
  {
    pet_type: 'thien_canh_kim_diep_vuong',
    pet_name: 'Thiên Cảnh Kim Điệp Vương',
    element: 'Kim',
    species_tag: 'flora_insect',
    stats: [548, 510, 588, 3540, 16], // raw 3840, +50 = 3890
    stat_mult: { atk: 1.30, def: 1.29, spd: 1.34, hp: 1.30 },
    hax_skill: 'Kim Điệp Loạn Vũ',
    hax_description: '+20% Né tránh & đòn đánh bỏ qua 35% Né của mục tiêu.',
    hax: { label: 'Kim Điệp Loạn Vũ', dodgePct: 0.20, dodgeIgnorePct: 0.35 },
    ult: {
      id: 'ult_thien_canh_kim_diep_vuong',
      name: 'Thiên Cảnh Kim Trần Huyễn Ảnh',
      trigger: { kind: 'turnsOrDodges', turns: 3, dodges: 2, label: 'Đủ 3 hiệp hoặc Né 2 đòn' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.75, ignoreDodge: true, blindTurns: 1, dodgeBuffPct: 0.18, dodgeBuffTurns: 2 },
      desc: 'Gây 175% ATK tất trúng, Mù 1h & +18% Né (2h) (CD 4)',
    },
  },

  // Mộc (3)
  {
    pet_type: 'van_sinh_thanh_long_vuong',
    pet_name: 'Vạn Sinh Thanh Long Vương',
    element: 'Mộc',
    species_tag: 'dragon',
    stats: [558, 562, 524, 3920, 15], // raw 3846, +50 = 3896
    stat_mult: { atk: 1.31, def: 1.33, spd: 1.30, hp: 1.34 },
    hax_skill: 'Thanh Long Sinh Mạch',
    hax_description: 'Hồi 7% MaxHP mỗi hiệp & thanh tẩy 1 debuff mỗi 2 hiệp.',
    hax: { label: 'Thanh Long Sinh Mạch', turnHealInterval: 1, turnHealPct: 0.07, turnCleanseInterval: 2 },
    ult: {
      id: 'ult_van_sinh_thanh_long_vuong',
      name: 'Vạn Sinh Thanh Long Khởi Nguyên',
      trigger: { kind: 'healsOrCleanses', count: 3, pctMaxHp: 0.50, label: 'Đủ 3 lần Hồi/Thanh tẩy hoặc hồi 50% MaxHP' },
      cooldownTurns: 4,
      effect: { cleanseAll: true, healMaxHpPct: 0.24, atkDmgPct: 1.55 },
      desc: 'Thanh tẩy toàn bộ debuff, hồi 24% MaxHP & gây 155% ATK (CD 4)',
    },
  },
  {
    pet_type: 'thien_moc_linh_loc_de',
    pet_name: 'Thiên Mộc Linh Lộc Đế',
    element: 'Mộc',
    species_tag: 'qilin_herbivore',
    stats: [544, 558, 544, 3880, 15], // raw 3836, +50 = 3886
    stat_mult: { atk: 1.30, def: 1.32, spd: 1.31, hp: 1.33 },
    hax_skill: 'Thiên Lộc Bảo Lâm',
    hax_description: '+22% Kháng DoT, +18% Hiệu quả Hồi Máu & 26% phản debuff về địch.',
    hax: { label: 'Thiên Lộc Bảo Lâm', dotResistPct: 0.22, healBonusPct: 0.18, debuffReflectChance: 0.26 },
    ult: {
      id: 'ult_thien_moc_linh_loc_de',
      name: 'Linh Lâm Tịnh Thổ Hộ Mệnh',
      trigger: { kind: 'healsOrShields', count: 3, label: 'Tổng Hồi Máu + Khiên đạt 3 lần' },
      cooldownTurns: 4,
      effect: { healMaxHpPct: 0.22, shieldMaxHpPct: 0.22, cleanseAll: true },
      desc: 'Hồi 22% MaxHP, tạo Khiên 22% MaxHP & thanh tẩy debuff (CD 4)',
    },
  },
  {
    pet_type: 'thanh_lam_linh_mieu_vuong',
    pet_name: 'Thanh Lam Linh Miêu Vương',
    element: 'Mộc',
    species_tag: 'feline_rabbit',
    stats: [562, 502, 578, 3520, 17], // raw 3846, +50 = 3896
    stat_mult: { atk: 1.32, def: 1.29, spd: 1.34, hp: 1.30 },
    hax_skill: 'Linh Miêu Độc Trảo',
    hax_description: 'Đòn đánh gieo Độc 5.5% MaxHP (bị Khiên chặn), +18% Hút Máu & +14% SPD.',
    hax: { label: 'Linh Miêu Độc Trảo', poisonPct: 0.055, poisonIgnoresShield: false, lifestealPct: 0.18, permanentSpdBonusPct: 0.14 },
    ult: {
      id: 'ult_thanh_lam_linh_mieu_vuong',
      name: 'Thanh Lam Lôi Độc Liên Trảo',
      trigger: { kind: 'hitsOrCounters', hits: 4, counters: 2, label: 'Đánh trúng 4 lần hoặc Phản 2 lần' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.80, lifestealUltPct: 0.28, healReductionPct: 0.45, healReductionTurns: 2 },
      desc: 'Gây 180% ATK, hút 28% ST & Giảm 45% Hồi Máu địch (2h) (CD 4)',
    },
  },

  // Thủy (3)
  {
    pet_type: 'thuong_uyen_giao_long_de',
    pet_name: 'Thương Uyên Giao Long Đế',
    element: 'Thủy',
    species_tag: 'dragon',
    stats: [578, 534, 522, 3760, 16], // raw 3846, +50 = 3896
    stat_mult: { atk: 1.32, def: 1.31, spd: 1.30, hp: 1.32 },
    hax_skill: 'Thương Uyên Thủy Long',
    hax_description: '26% Đóng Băng địch khi đánh, vào trận giảm 18% SPD địch & hồi 14% ST thành HP.',
    hax: { label: 'Thương Uyên Thủy Long', ccProc: { chance: 0.26, kind: 'freeze', skill: 'Thương Uyên Thủy Long' }, startSpdDebuffPct: 0.18, lifestealPct: 0.14 },
    ult: {
      id: 'ult_thuong_uyen_giao_long_de',
      name: 'Thương Uyên Băng Long Trấn Hải',
      trigger: { kind: 'debuffsOrDmgTaken', count: 4, pctMaxHp: 1.45, label: 'Gây 4 Debuff hoặc chịu 145% MaxHP ST' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.75, freezeTurns: 1, spdStealPct: 0.18 },
      desc: 'Gây 175% ATK, Đóng Băng 1h & Cướp 18% SPD địch (CD 4)',
    },
  },
  {
    pet_type: 'thien_hai_huyen_ngao_de',
    pet_name: 'Thiên Hải Huyền Ngao Đế',
    element: 'Thủy',
    species_tag: 'aquatic_turtle',
    stats: [524, 628, 510, 4180, 14], // raw 3848, +50 = 3898
    stat_mult: { atk: 1.29, def: 1.34, spd: 1.28, hp: 1.34 },
    hax_skill: 'Huyền Ngao Băng Bích',
    hax_description: 'Mỗi 2 hiệp tạo Khiên 18% MaxHP, +24% DEF vĩnh viễn & +22% Kháng ST Chuẩn.',
    hax: { label: 'Huyền Ngao Băng Bích', turnShieldInterval: 2, turnShieldPct: 0.18, permanentDefBonusPct: 0.24, trueDmgResistPct: 0.22 },
    ult: {
      id: 'ult_thien_hai_huyen_ngao_de',
      name: 'Thiên Hải Băng Sơn Hộ Thể',
      trigger: { kind: 'shieldsOrDmgTaken', shields: 3, pctMaxHp: 1.45, label: 'Tạo Khiên 3 lần hoặc chịu 145% MaxHP ST' },
      cooldownTurns: 4,
      effect: { shieldMaxHpPct: 0.34, defBuffPct: 0.30, defBuffTurns: 2, dmgRedPct: 0.24, dmgRedTurns: 2 },
      desc: 'Tạo Khiên 34% MaxHP, +30% DEF & Giảm 24% ST nhận vào (2h) (CD 4)',
    },
  },
  {
    pet_type: 'bang_tuyet_nguyet_tho_vuong',
    pet_name: 'Băng Tuyết Nguyệt Thố Vương',
    element: 'Thủy',
    species_tag: 'feline_rabbit',
    stats: [548, 514, 588, 3560, 16], // raw 3848, +50 = 3898
    stat_mult: { atk: 1.31, def: 1.30, spd: 1.34, hp: 1.30 },
    hax_skill: 'Nguyệt Thố Hàn Ảnh',
    hax_description: '+21% Né tránh, khi né hồi 8% MaxHP & tăng +16% SPD đầu trận (3h).',
    hax: { label: 'Nguyệt Thố Hàn Ảnh', dodgePct: 0.21, onDodgeHealPct: 0.08, earlySpdBonusPct: 0.16, earlySpdBonusTurns: 3 },
    ult: {
      id: 'ult_bang_tuyet_nguyet_tho_vuong',
      name: 'Băng Tuyết Hàn Nguyệt Bước',
      trigger: { kind: 'healsOrDodges', count: 3, label: 'Hồi Máu + Né đạt 3 lần' },
      cooldownTurns: 4,
      effect: { guaranteeDodgeNextHit: true, healMaxHpPct: 0.20, atkDmgPct: 1.65 },
      desc: 'Bảo đảm né 100% đòn kế, hồi 20% MaxHP & gây 165% ATK (CD 4)',
    },
  },

  // Hỏa (3)
  {
    pet_type: 'thai_duong_tam_tuc_o_de',
    pet_name: 'Thái Dương Tam Túc Ô Đế',
    element: 'Hỏa',
    species_tag: 'phoenix_bird',
    stats: [584, 518, 532, 3620, 17], // raw 3852, +50 = 3902
    stat_mult: { atk: 1.33, def: 1.30, spd: 1.31, hp: 1.31 },
    hax_skill: 'Tam Túc Kim Diễm',
    hax_description: 'Đòn đánh Thiêu Đốt 5.5% MaxHP (bị Khiên chặn) & hồi sinh 1 lần với 28% HP + 14% Khiên.',
    hax: { label: 'Tam Túc Kim Diễm', burnOnHitPct: 0.055, burnIgnoresShield: false, reviveHpPct: 0.28, reviveShieldPct: 0.14 },
    ult: {
      id: 'ult_thai_duong_tam_tuc_o_de',
      name: 'Tam Túc Nhật Luân Hỏa Vũ',
      trigger: { kind: 'burnStacksOrRevive', stacks: 3, label: 'Đủ 3 tầng Thiêu Đốt hoặc Tái Sinh' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.85, burnPct: 0.08, burnTurns: 3, burnIgnoresShield: false },
      desc: 'Gây 185% ATK & Thiêu Đốt 8%/h (3h, bị Khiên chặn) (CD 4)',
    },
  },
  {
    pet_type: 'xich_diem_hoa_ho_vuong',
    pet_name: 'Xích Diệm Hỏa Hồ Vương',
    element: 'Hỏa',
    species_tag: 'fox',
    stats: [592, 504, 536, 3550, 17], // raw 3856, +50 = 3906
    stat_mult: { atk: 1.34, def: 1.29, spd: 1.32, hp: 1.30 },
    hax_skill: 'Xích Diệm Liệt Trảo',
    hax_description: 'Đòn đánh Thiêu Đốt 5% MaxHP (bị Khiên chặn), xuyên 34% DEF & +10% Bạo Kích thẳng.',
    hax: { label: 'Xích Diệm Liệt Trảo', burnOnHitPct: 0.05, burnIgnoresShield: false, defPiercePct: 0.34, flatCritPct: 0.10 },
    ult: {
      id: 'ult_xich_diem_hoa_ho_vuong',
      name: 'Hỏa Hồ Cửu Vĩ Thiên Diệm',
      trigger: { kind: 'critsOrDmgDealt', crits: 3, pctMaxHp: 1.75, label: 'Đủ 3 Bạo Kích hoặc gây 175% MaxHP ST' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.95, guaranteeCrit: true, burnPct: 0.075, burnTurns: 2, burnIgnoresShield: false },
      desc: 'Gây 195% ATK Bạo Kích chắc chắn & Thiêu Đốt 7.5%/h (2h, bị Khiên chặn) (CD 4)',
    },
  },
  {
    pet_type: 'phan_thien_cuu_dau_xa',
    pet_name: 'Phần Thiên Cửu Đầu Xà',
    element: 'Hỏa',
    species_tag: 'serpent',
    stats: [576, 536, 524, 3780, 16], // raw 3848, +50 = 3898
    stat_mult: { atk: 1.32, def: 1.31, spd: 1.30, hp: 1.32 },
    hax_skill: 'Cửu Đầu Phần Hồn',
    hax_description: 'Thiêu Đốt 5.5% MaxHP (bị Khiên chặn), giảm 24% Hồi Máu địch & mỗi đòn giảm 6% SPD địch (tối đa 18%).',
    hax: { label: 'Cửu Đầu Phần Hồn', burnOnHitPct: 0.055, burnIgnoresShield: false, healRedOnHitPct: 0.24, spdDebuffOnHitPct: 0.06, spdDebuffMaxTotal: 0.18 },
    ult: {
      id: 'ult_phan_thien_cuu_dau_xa',
      name: 'Cửu Thủ Độc Diệm Phần Thiên',
      trigger: { kind: 'debuffsOrLowEnemyHp', count: 4, enemyHpLt: 0.45, label: 'Gây 4 Debuff hoặc HP địch <= 45%' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.85, healReductionPct: 0.50, healReductionTurns: 3, burnPct: 0.08, burnTurns: 2, burnIgnoresShield: false },
      desc: 'Gây 185% ATK, Giảm 50% Hồi Máu (3h) & Thiêu Đốt 8%/h (bị Khiên chặn) (CD 4)',
    },
  },

  // Thổ (3)
  {
    pet_type: 'hau_tho_tran_nhac_hung',
    pet_name: 'Hậu Thổ Trấn Nhạc Hùng',
    element: 'Thổ',
    species_tag: 'titan_ape_bear',
    stats: [534, 626, 496, 4220, 15], // raw 3846, +50 = 3896
    stat_mult: { atk: 1.30, def: 1.34, spd: 1.28, hp: 1.34 },
    hax_skill: 'Trấn Nhạc Cự Chưởng',
    hax_description: 'Chuyển 32% DEF thành ATK, +24% Kháng ST Chuẩn & phản 18% ST nhận vào (xuyên 30% Khiên).',
    hax: { label: 'Trấn Nhạc Cự Chưởng', defToAtkPct: 0.32, trueDmgResistPct: 0.24, reflectPct: 0.18 },
    ult: {
      id: 'ult_hau_tho_tran_nhac_hung',
      name: 'Bàn Sơn Đảo Hải Cự Chưởng',
      trigger: { kind: 'dmgTaken', pctMaxHp: 1.35, label: 'Chịu 135% MaxHP ST' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.85, shieldMaxHpPct: 0.26, defBuffPct: 0.30, defBuffTurns: 2 },
      desc: 'Gây 185% ATK, tạo Khiên 26% MaxHP & +30% DEF (2h) (CD 4)',
    },
  },
  {
    pet_type: 'cuu_chau_kim_ky_lan',
    pet_name: 'Cửu Châu Kim Kỳ Lân',
    element: 'Thổ',
    species_tag: 'qilin_herbivore',
    stats: [552, 574, 520, 3960, 16], // raw 3844, +50 = 3894
    stat_mult: { atk: 1.31, def: 1.33, spd: 1.30, hp: 1.33 },
    hax_skill: 'Thụy Lân Trấn Thế',
    hax_description: 'Vào trận tạo Khiên 24% MaxHP, thanh tẩy 1 debuff ở hiệp 2 & +22% Kháng DoT.',
    hax: { label: 'Thụy Lân Trấn Thế', startShieldPct: 0.24, cleanseTurn2: true, dotResistPct: 0.22 },
    ult: {
      id: 'ult_cuu_chau_kim_ky_lan',
      name: 'Kỳ Lân Thụy Quang Hộ Cửu Châu',
      trigger: { kind: 'shieldsOrCleanses', shields: 3, cleanses: 1, label: 'Tạo Khiên 3 lần hoặc Thanh tẩy 1 lần' },
      cooldownTurns: 4,
      effect: { shieldMaxHpPct: 0.30, cleanseAll: true, healMaxHpPct: 0.18 },
      desc: 'Tạo Khiên 30% MaxHP, thanh tẩy toàn bộ debuff & hồi 18% HP (CD 4)',
    },
  },
  {
    pet_type: 'dia_mach_hoang_quy_de',
    pet_name: 'Địa Mạch Hoàng Quy Đế',
    element: 'Thổ',
    species_tag: 'aquatic_turtle',
    stats: [518, 636, 502, 4240, 14], // raw 3830, +50 = 3880
    stat_mult: { atk: 1.29, def: 1.34, spd: 1.28, hp: 1.34 },
    hax_skill: 'Hoàng Quy Bất Phá',
    hax_description: 'Mỗi 2 hiệp +15% DEF (cộng dồn), giảm 24% ST Bạo Kích nhận vào & hấp thụ 20% ST thành Khiên.',
    hax: { label: 'Hoàng Quy Bất Phá', turnDefBuffInterval: 2, turnDefBuffPct: 0.15, critDmgRedPct: 0.24, absorbDmgAsShieldPct: 0.20 },
    ult: {
      id: 'ult_dia_mach_hoang_quy_de',
      name: 'Địa Mạch Huyền Quy Trấn Ngục',
      trigger: { kind: 'shieldTurnsOrDmg', turns: 3, pctMaxHp: 1.50, label: 'Duy trì Khiên 3 hiệp hoặc gây 150% MaxHP ST' },
      cooldownTurns: 4,
      effect: { shieldMaxHpPct: 0.34, shieldReflectPct: 0.30, shieldReflectTurns: 2, dmgRedPct: 0.24, dmgRedTurns: 2 },
      desc: 'Tạo Khiên 34% MaxHP, Khiên Phản 30% ST & Giảm 24% ST nhận (2h) (CD 4)',
    },
  },

  // Lôi (3)
  {
    pet_type: 'tu_tieu_loi_dieu_vuong',
    pet_name: 'Tử Tiêu Lôi Điểu Vương',
    element: 'Lôi',
    species_tag: 'phoenix_bird',
    stats: [576, 502, 558, 3560, 17], // raw 3848, +50 = 3898
    stat_mult: { atk: 1.32, def: 1.29, spd: 1.34, hp: 1.30 },
    hax_skill: 'Tử Tiêu Lôi Dực',
    hax_description: 'Đầu trận +20% SPD (3h), 26% Choáng địch khi đánh & +18% Né tránh.',
    hax: { label: 'Tử Tiêu Lôi Dực', earlySpdBonusPct: 0.20, earlySpdBonusTurns: 3, ccProc: { chance: 0.26, kind: 'stun', skill: 'Tử Tiêu Lôi Dực' }, dodgePct: 0.18 },
    ult: {
      id: 'ult_tu_tieu_loi_dieu_vuong',
      name: 'Tử Tiêu Thần Dực Lôi Kích',
      trigger: { kind: 'firstStrikesOrStuns', count: 2, label: 'Đạt 2 lượt Đánh Trước hoặc Choáng địch' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.85, stunChance: 0.50, spdBuffPct: 0.20, spdBuffTurns: 2 },
      desc: 'Gây 185% ATK, 50% Choáng Lôi Phạt & +20% SPD (2h) (CD 4)',
    },
  },
  {
    pet_type: 'cuong_loi_ma_lang_de',
    pet_name: 'Cuồng Lôi Ma Lang Đế',
    element: 'Lôi',
    species_tag: 'wolf_hound',
    stats: [590, 504, 536, 3600, 17], // raw 3850, +50 = 3900
    stat_mult: { atk: 1.33, def: 1.29, spd: 1.32, hp: 1.31 },
    hax_skill: 'Cuồng Lôi Phệ Huyết',
    hax_description: 'Hút 18% ST thành HP, mỗi đòn giảm 7% DEF địch (tối đa 28%) & cướp 16% SPD đầu trận.',
    hax: { label: 'Cuồng Lôi Phệ Huyết', lifestealPct: 0.18, defDebuffPerHitPct: 0.07, defDebuffMaxTotal: 0.28, startSpdStealPct: 0.16 },
    ult: {
      id: 'ult_cuong_loi_ma_lang_de',
      name: 'Cuồng Lôi Huyết Nha Đoạt Mệnh',
      trigger: { kind: 'critsOrDefShred', crits: 3, defShredPct: 0.20, label: 'Đủ 3 Bạo Kích hoặc phá 20% DEF địch' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.95, lifestealUltPct: 0.25, defDebuffPct: 0.22, defDebuffTurns: 2 },
      desc: 'Gây 195% ATK, hút 25% ST Ult & Giảm 22% DEF địch (2h) (CD 4)',
    },
  },
  {
    pet_type: 'thien_kiep_loi_ho_vuong',
    pet_name: 'Thiên Kiếp Lôi Hổ Vương',
    element: 'Lôi',
    species_tag: 'tiger_lion',
    stats: [588, 520, 522, 3680, 17], // raw 3848, +50 = 3898
    stat_mult: { atk: 1.33, def: 1.31, spd: 1.30, hp: 1.31 },
    hax_skill: 'Thiên Kiếp Lôi Trảo',
    hax_description: 'Bỏ qua 30% Giảm Sát Thương địch, xuyên 34% DEF & 30% tung đòn phụ 62% ATK.',
    hax: { label: 'Thiên Kiếp Lôi Trảo', ignoreEnemyDmgRedPct: 0.30, defPiercePct: 0.34, extraStrike: { chance: 0.30, atkRatio: 0.62, label: 'Thiên Kiếp Lôi Trảo' } },
    ult: {
      id: 'ult_thien_kiep_loi_ho_vuong',
      name: 'Thiên Kiếp Cửu Lôi Phá Giới',
      trigger: { kind: 'dmgDealtAndTaken', pctMaxHp: 1.85, label: 'Tổng ST gây/nhận đạt 185% MaxHP' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 2.00, ignoreDmgRed: true, stunChance: 0.45 },
      desc: 'Gây 200% ATK (Xuyên Giảm ST) & 45% Choáng Lôi Phạt (CD 4)',
    },
  },

  // Quang (3)
  {
    pet_type: 'thien_quang_bach_hac_de',
    pet_name: 'Thiên Quang Bạch Hạc Đế',
    element: 'Quang',
    species_tag: 'phoenix_bird',
    stats: [552, 540, 558, 3720, 16], // raw 3852, +50 = 3902
    stat_mult: { atk: 1.31, def: 1.31, spd: 1.33, hp: 1.32 },
    hax_skill: 'Thiên Quang Tịnh Vũ',
    hax_description: 'Thanh tẩy 1 debuff mỗi 2 hiệp, +20% Né tránh & hồi 6% MaxHP mỗi hiệp.',
    hax: { label: 'Thiên Quang Tịnh Vũ', turnCleanseInterval: 2, dodgePct: 0.20, turnHealInterval: 1, turnHealPct: 0.06 },
    ult: {
      id: 'ult_thien_quang_bach_hac_de',
      name: 'Thiên Quang Bạch Vũ Chiếu Thần',
      trigger: { kind: 'healsOrCleanses', count: 3, pctMaxHp: 0.50, label: 'Đủ 3 lần Hồi/Thanh tẩy hoặc hồi 50% MaxHP' },
      cooldownTurns: 4,
      effect: { cleanseAll: true, healMaxHpPct: 0.20, stripBuffCount: 1, atkDmgPct: 1.65 },
      desc: 'Thanh tẩy toàn bộ debuff, hồi 20% HP, xóa 1 buff địch & gây 165% ATK (CD 4)',
    },
  },
  {
    pet_type: 'quang_minh_thanh_lan_vuong',
    pet_name: 'Quang Minh Thánh Lân Vương',
    element: 'Quang',
    species_tag: 'qilin_herbivore',
    stats: [560, 568, 518, 3920, 16], // raw 3852, +50 = 3902
    stat_mult: { atk: 1.31, def: 1.33, spd: 1.30, hp: 1.33 },
    hax_skill: 'Thánh Lân Chiếu Diệu',
    hax_description: 'Mỗi 2 hiệp xóa 1 buff địch, giảm 22% ST Bạo Kích nhận vào & tăng +20% Độ Dày Khiên.',
    hax: { label: 'Thánh Lân Chiếu Diệu', stripEnemyBuffInterval: 2, critDmgRedPct: 0.22, shieldBonusPct: 0.20 },
    ult: {
      id: 'ult_quang_minh_thanh_lan_vuong',
      name: 'Thánh Lân Quang Minh Tịnh Thế',
      trigger: { kind: 'hitsOnBuffedOrShielded', count: 3, label: 'Đánh trúng địch có Buff/Khiên 3 lần' },
      cooldownTurns: 4,
      effect: { stripAllBuffs: true, shieldMaxHpPct: 0.28, atkDmgPct: 1.75 },
      desc: 'Xóa Sạch Buff Địch, tạo Khiên 28% MaxHP & gây 175% ATK (CD 4)',
    },
  },
  {
    pet_type: 'nhat_nguyet_linh_diep_de',
    pet_name: 'Nhật Nguyệt Linh Điệp Đế',
    element: 'Quang',
    species_tag: 'flora_insect',
    stats: [554, 522, 574, 3660, 16], // raw 3854, +50 = 3904
    stat_mult: { atk: 1.31, def: 1.30, spd: 1.34, hp: 1.31 },
    hax_skill: 'Nhật Nguyệt Mộng Trần',
    hax_description: '28% Mù địch khi bị đánh, 25% Mù chủ động khi đánh & +18% Chính Xác.',
    hax: { label: 'Nhật Nguyệt Mộng Trần', passiveBlindChance: 0.28, ccProc: { chance: 0.25, kind: 'blind', skill: 'Nhật Nguyệt Mộng Trần' }, flatAccuracyBonus: 0.18 },
    ult: {
      id: 'ult_nhat_nguyet_linh_diep_de',
      name: 'Nhật Nguyệt Giao Huy Mộng Cảnh',
      trigger: { kind: 'debuffsOrHealPct', count: 3, pctMaxHp: 0.50, label: 'Gây 3 Debuff hoặc hồi 50% MaxHP' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.75, blindTurns: 2, addLinhMach: 2 },
      desc: 'Gây 175% ATK, Mù 2h & +2 Linh Mạch cho Vực phe ta (CD 4)',
    },
  },

  // Ám (3)
  {
    pet_type: 'u_uyen_huyen_lang_de',
    pet_name: 'U Uyên Huyền Lang Đế',
    element: 'Ám',
    species_tag: 'wolf_hound',
    stats: [594, 504, 534, 3580, 17], // raw 3858, +50 = 3908
    stat_mult: { atk: 1.34, def: 1.29, spd: 1.32, hp: 1.31 },
    hax_skill: 'U Uyên Ám Nha',
    hax_description: 'Kết liễu mục tiêu < 18% HP (34%), giảm 35% Hồi Máu địch & hút 18% ST.',
    hax: { label: 'U Uyên Ám Nha', executeHpPct: 0.18, executeChance: 0.34, enemyHealRedPct: 0.35, lifestealPct: 0.18 },
    ult: {
      id: 'ult_u_uyen_huyen_lang_de',
      name: 'U Uyên Thệ Hồn Đoạt Mệnh',
      trigger: { kind: 'dmgOrLowEnemyHp', pctMaxHp: 1.65, enemyHpLt: 0.45, label: 'Gây 165% MaxHP ST hoặc HP địch <= 45%' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.95, healReductionPct: 0.55, healReductionTurns: 2, drainEnemyCurrHpPct: 0.12 },
      desc: 'Gây 195% ATK, rút 12% HP hiện tại địch & Giảm 55% Hồi Máu (2h) (CD 4)',
    },
  },
  {
    pet_type: 'minh_gioi_am_xa_vuong',
    pet_name: 'Minh Giới Ám Xà Vương',
    element: 'Ám',
    species_tag: 'serpent',
    stats: [570, 530, 540, 3720, 16], // raw 3850, +50 = 3900
    stat_mult: { atk: 1.32, def: 1.31, spd: 1.32, hp: 1.32 },
    hax_skill: 'Minh Giới Ám Độc',
    hax_description: 'Đòn đánh gieo Độc 5.5% MaxHP (bị Khiên chặn), giảm 18% Chính Xác địch (2h) & cướp 6% ATK/đòn.',
    hax: { label: 'Minh Giới Ám Độc', poisonPct: 0.055, poisonIgnoresShield: false, enemyAccDebuffPct: 0.18, enemyAccDebuffTurns: 2, stealAtkPerHitPct: 0.06, stealAtkMaxStacks: 4 },
    ult: {
      id: 'ult_minh_gioi_am_xa_vuong',
      name: 'Minh Giới Vạn Xà Thực Hồn',
      trigger: { kind: 'debuffsOrDmgTaken', count: 4, pctMaxHp: 1.45, label: 'Gây 4 Debuff hoặc chịu 145% MaxHP ST' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.75, atkDebuffPct: 0.24, atkDebuffTurns: 2, stealAtkDefPct: 0.12 },
      desc: 'Gây 175% ATK, Giảm 24% ATK địch (2h) & Cướp 12% ATK/DEF (CD 4)',
    },
  },
  {
    pet_type: 'da_nguyet_huyen_bao_de',
    pet_name: 'Dạ Nguyệt Huyền Báo Đế',
    element: 'Ám',
    species_tag: 'tiger_lion',
    stats: [586, 498, 550, 3540, 18], // raw 3854, +50 = 3904
    stat_mult: { atk: 1.33, def: 1.28, spd: 1.34, hp: 1.30 },
    hax_skill: 'Dạ Nguyệt Ảnh Trảo',
    hax_description: 'Đòn bạo kích xuyên 46% Khiên (Chân Thần 50%) & 45% DEF, cộng thêm +12% Bạo Kích thẳng.',
    hax: { label: 'Dạ Nguyệt Ảnh Trảo', critShieldPiercePct: 0.50, critDefPiercePct: 0.45, flatCritPct: 0.12 },
    ult: {
      id: 'ult_da_nguyet_huyen_bao_de',
      name: 'Dạ Nguyệt Ám Ảnh Phá Khiên',
      trigger: { kind: 'shieldBreakOrDmg', pctMaxHp: 1.75, label: 'Phá vỡ Khiên địch hoặc gây 175% MaxHP ST' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.95, guaranteeCrit: true, enemyDmgDebuffPct: 0.20, enemyDmgDebuffTurns: 2 },
      desc: 'Gây 195% ATK Bạo Kích chắc chắn & Giảm 20% ST địch (2h) (CD 4)',
    },
  },

  // Hư Không (3)
  {
    pet_type: 'tinh_khong_ngan_kinh_de',
    pet_name: 'Tinh Không Ngân Kình Đế',
    element: 'Hư Không',
    species_tag: 'aquatic_turtle',
    stats: [528, 622, 514, 4160, 15], // raw 3856, +50 = 3906
    stat_mult: { atk: 1.29, def: 1.34, spd: 1.29, hp: 1.34 },
    hax_skill: 'Ngân Kình Tĩnh Không',
    hax_description: 'Vào trận tạo Khiên 26% MaxHP, mỗi 2 hiệp cướp 25% Khiên địch & giảm 20% ST khi có Khiên.',
    hax: { label: 'Ngân Kình Tĩnh Không', startShieldPct: 0.26, stealShieldEvery2TurnsPct: 0.25, shieldActiveDmgRedPct: 0.20 },
    ult: {
      id: 'ult_tinh_khong_ngan_kinh_de',
      name: 'Tinh Không Kình Thôn Vạn Thuẫn',
      trigger: { kind: 'shieldsOrDmgTaken', shields: 3, pctMaxHp: 1.45, label: 'Tạo Khiên 3 lần hoặc chịu 145% MaxHP ST' },
      cooldownTurns: 4,
      effect: { shieldMaxHpPct: 0.34, stripAllBuffs: true, atkDmgPct: 1.65 },
      desc: 'Tạo Khiên 34% MaxHP, Xóa Sạch Buff Địch & gây 165% ATK (CD 4)',
    },
  },
  {
    pet_type: 'hu_vo_thien_tinh_ho',
    pet_name: 'Hư Vô Thiên Tinh Hồ',
    element: 'Hư Không',
    species_tag: 'fox',
    stats: [574, 518, 548, 3660, 17], // raw 3854, +50 = 3904
    stat_mult: { atk: 1.32, def: 1.30, spd: 1.33, hp: 1.31 },
    hax_skill: 'Thiên Tinh Đảo Ảnh',
    hax_description: '+18% Né tránh, phản 18% ST (xuyên 30% Khiên) & 30% phản ngược debuff về địch.',
    hax: { label: 'Thiên Tinh Đảo Ảnh', dodgePct: 0.18, reflectPct: 0.18, debuffReflectChance: 0.30 },
    ult: {
      id: 'ult_hu_vo_thien_tinh_ho',
      name: 'Hư Vô Tinh Kính Nghịch Loạn',
      trigger: { kind: 'countersOrDmg', counters: 2, pctMaxHp: 1.65, label: 'Phản/Né 2 lần hoặc tổng ST 165% MaxHP' },
      cooldownTurns: 4,
      effect: { reflectAllDebuffs: true, cleanseAll: true, atkDmgPct: 1.75 },
      desc: 'Phản ngược toàn bộ debuff, thanh tẩy & gây 175% ATK (CD 4)',
    },
  },
  {
    pet_type: 'tinh_van_huyen_mieu_de',
    pet_name: 'Tinh Vân Huyễn Miêu Đế',
    element: 'Hư Không',
    species_tag: 'feline_rabbit',
    stats: [558, 504, 588, 3560, 17], // raw 3858, +50 = 3908
    stat_mult: { atk: 1.31, def: 1.29, spd: 1.34, hp: 1.30 },
    hax_skill: 'Tinh Vân Huyễn Bộ',
    hax_description: '+20% Né tránh, khi né phản kích 60% ATK & đánh trượt khiến địch giảm 16% ST.',
    hax: { label: 'Tinh Vân Huyễn Bộ', dodgePct: 0.20, dodgeCounterAtkRatio: 0.60, dodgeCounterLabel: 'Tinh Vân Huyễn Bộ', hitEnemyDmgDebuffPct: 0.16, hitEnemyDmgDebuffTurns: 2 },
    ult: {
      id: 'ult_tinh_van_huyen_mieu_de',
      name: 'Tinh Vân Huyễn Miêu Song Trảm',
      trigger: { kind: 'turnsOrDodges', turns: 3, dodges: 2, label: 'Đủ 3 hiệp hoặc Né 2 đòn' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.85, ignoreDodge: true, guaranteeDodgeNextHit: true },
      desc: 'Gây 185% ATK tất trúng & bảo đảm né 100% đòn kế (CD 4)',
    },
  },

  // Hỗn Độn (3)
  {
    pet_type: 'hong_mong_to_long_de',
    pet_name: 'Hồng Mông Tổ Long Đế',
    element: 'Hỗn Độn',
    species_tag: 'dragon',
    stats: [586, 540, 524, 3840, 17], // raw 3886, +50 = 3936
    stat_mult: { atk: 1.34, def: 1.33, spd: 1.31, hp: 1.33 },
    hax_skill: 'Hồng Mông Long Tức',
    hax_description: 'Xuyên 35% Khiên, chuyển 16% ST gây ra thành Khiên & đánh thường +20% hiệu lực khi có Vực.',
    hax: { label: 'Hồng Mông Long Tức', shieldPiercePct: 0.35, dmgDealtToShieldPct: 0.16, domainActiveDmgBonusPct: 0.20 },
    ult: {
      id: 'ult_hong_mong_to_long_de',
      name: 'Tổ Long Khai Thiên Hủy Diệt',
      trigger: { kind: 'dmgDealtAndTaken', pctMaxHp: 1.80, label: 'Tổng ST gây/nhận đạt 180% MaxHP' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 2.00, trueMaxHpDmgPct: 0.09, addLinhMach: 2 },
      desc: 'Gây 200% ATK + 9% MaxHP ST Chuẩn & +2 Linh Mạch Vực phe ta (CD 4)',
    },
  },
  {
    pet_type: 'hon_don_thai_co_vien',
    pet_name: 'Hỗn Độn Thái Cổ Viên',
    element: 'Hỗn Độn',
    species_tag: 'titan_ape_bear',
    stats: [548, 616, 504, 4120, 15], // raw 3884, +50 = 3934
    stat_mult: { atk: 1.31, def: 1.34, spd: 1.29, hp: 1.34 },
    hax_skill: 'Thái Cổ Phá Thiên Quyền',
    hax_description: 'Sinh tồn tối thiểu 1 HP (1h Bất Tử), mỗi 3 hiệp hồi 15% MaxHP & ST khi HP < 45% tăng 28%.',
    hax: { label: 'Thái Cổ Phá Thiên Quyền', cheatDeathMinHp1ImmortalTurns: 1, turnHealInterval: 3, turnHealPct: 0.15, lowHpThreshold: 0.45, lowHpBonusDmgPct: 0.28 },
    ult: {
      id: 'ult_hon_don_thai_co_vien',
      name: 'Thái Cổ Hỗn Độn Cự Quyền',
      trigger: { kind: 'dmgTakenOrOwnShieldBreak', pctMaxHp: 1.40, label: 'Chịu 140% MaxHP ST hoặc vỡ Khiên' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 2.05, restoreMissingHpPct: 0.24, shieldMaxHpPct: 0.24 },
      desc: 'Gây 205% ATK, hồi 24% HP đã mất & tạo Khiên 24% MaxHP (CD 4)',
    },
  },
  {
    pet_type: 'thai_so_huyen_nga_de',
    pet_name: 'Thái Sơ Huyền Nga Đế',
    element: 'Hỗn Độn',
    species_tag: 'flora_insect',
    stats: [566, 534, 558, 3760, 17], // raw 3882, +50 = 3932
    stat_mult: { atk: 1.32, def: 1.31, spd: 1.33, hp: 1.32 },
    hax_skill: 'Thái Sơ Huyền Trần',
    hax_description: 'Khóa HAX địch 1 hiệp đầu trận, 26% Mê Hoặc & giảm 22% Bạo Kích địch (2h).',
    hax: { label: 'Thái Sơ Huyền Trần', startHaxLockTurns: 1, charmPct: 0.26, enemyCritDebuffPct: 0.22, enemyCritDebuffTurns: 2 },
    ult: {
      id: 'ult_thai_so_huyen_nga_de',
      name: 'Thái Sơ Huyễn Thế Hỗn Độn Trần',
      trigger: { kind: 'debuffsOrHealPct', count: 4, pctMaxHp: 0.55, label: 'Gây 4 Debuff hoặc hồi 55% MaxHP' },
      cooldownTurns: 4,
      effect: { atkDmgPct: 1.85, stripBuffCount: 2, blindTurns: 1, enemyDmgDebuffPct: 0.20, enemyDmgDebuffTurns: 2 },
      desc: 'Gây 185% ATK, xóa 2 buff địch, Mù 1h & Giảm 20% ST địch (CD 4)',
    },
  },
];

// =========================================================================
// 3. 30 LINH THÚ THẦN THOẠI MỚI (3/Hệ x 10 Hệ, is_unique: false, is_kemonomimi: false)
//    base_power và rawPower đều nằm chặt trong [3320, 3520]
// =========================================================================
const MYTHIC_BEAST_SPECS = [
  // Kim (3)
  {
    pet_type: 'bach_kim_kiem_ho_linh', pet_name: 'Bạch Kim Kiếm Hồ Linh', element: 'Kim', species_tag: 'fox',
    stats: [518, 456, 476, 3320, 15], // raw 3418, +50 = 3468
    hax_skill: 'Bạch Kim Kiếm Vĩ', hax_description: 'Xuyên 28% DEF & +12% ST Bạo Kích.',
    hax: { label: 'Bạch Kim Kiếm Vĩ', defPiercePct: 0.28, critDmgBonusPct: 0.12 },
  },
  {
    pet_type: 'thiet_vu_kim_ung_hoang', pet_name: 'Thiết Vũ Kim Ưng Hoàng', element: 'Kim', species_tag: 'phoenix_bird',
    stats: [506, 448, 498, 3260, 15], // raw 3410, +50 = 3460
    hax_skill: 'Thiết Vũ Phi Lược', hax_description: '+15% Né tránh & đòn đánh bỏ qua 25% Né địch.',
    hax: { label: 'Thiết Vũ Phi Lược', dodgePct: 0.15, dodgeIgnorePct: 0.25 },
  },
  {
    pet_type: 'kim_giap_cu_vien', pet_name: 'Kim Giáp Cự Viên', element: 'Kim', species_tag: 'titan_ape_bear',
    stats: [476, 540, 444, 3680, 13], // raw 3396, +50 = 3446
    hax_skill: 'Kim Giáp Hộ Thân', hax_description: 'Chuyển 26% DEF thành ATK & +16% DEF vĩnh viễn.',
    hax: { label: 'Kim Giáp Hộ Thân', defToAtkPct: 0.26, permanentDefBonusPct: 0.16 },
  },

  // Mộc (3)
  {
    pet_type: 'thanh_lam_moc_xa_linh', pet_name: 'Thanh Lam Mộc Xà Linh', element: 'Mộc', species_tag: 'serpent',
    stats: [504, 466, 468, 3380, 14], // raw 3380, +50 = 3430
    hax_skill: 'Thanh Mộc Độc Tức', hax_description: 'Đòn đánh gieo Độc 4% MaxHP (bị Khiên chặn) & giảm 18% Hồi Máu địch.',
    hax: { label: 'Thanh Mộc Độc Tức', poisonPct: 0.04, poisonIgnoresShield: false, healRedOnHitPct: 0.18 },
  },
  {
    pet_type: 'van_diep_linh_tho', pet_name: 'Vạn Điệp Linh Thố', element: 'Mộc', species_tag: 'feline_rabbit',
    stats: [494, 456, 498, 3300, 14], // raw 3390, +50 = 3440
    hax_skill: 'Linh Thố Hồi Xuân', hax_description: 'Hồi 5% MaxHP mỗi hiệp & +14% Né tránh.',
    hax: { label: 'Linh Thố Hồi Xuân', turnHealInterval: 1, turnHealPct: 0.05, dodgePct: 0.14 },
  },
  {
    pet_type: 'co_moc_thien_loc', pet_name: 'Cổ Mộc Thiên Lộc', element: 'Mộc', species_tag: 'qilin_herbivore',
    stats: [478, 520, 458, 3560, 13], // raw 3390, +50 = 3440
    hax_skill: 'Cổ Mộc Thanh Tâm', hax_description: 'Mỗi 2 hiệp thanh tẩy 1 debuff & +16% Hiệu quả Hồi Máu.',
    hax: { label: 'Cổ Mộc Thanh Tâm', turnCleanseInterval: 2, healBonusPct: 0.16 },
  },

  // Thủy (3)
  {
    pet_type: 'huyen_bang_hai_long', pet_name: 'Huyền Băng Hải Long', element: 'Thủy', species_tag: 'dragon',
    stats: [508, 474, 468, 3440, 14], // raw 3408, +50 = 3458
    hax_skill: 'Huyền Băng Long Tức', hax_description: '20% Đóng Băng địch khi đánh & vào trận giảm 14% SPD địch.',
    hax: { label: 'Huyền Băng Long Tức', ccProc: { chance: 0.20, kind: 'freeze', skill: 'Huyền Băng Long Tức' }, startSpdDebuffPct: 0.14 },
  },
  {
    pet_type: 'ngoc_lo_tien_ly_ngu', pet_name: 'Ngọc Lộ Tiên Lý Ngư', element: 'Thủy', species_tag: 'aquatic_turtle',
    stats: [480, 508, 470, 3520, 13], // raw 3396, +50 = 3446
    hax_skill: 'Ngọc Lộ Hộ Bích', hax_description: 'Vào trận tạo Khiên 18% MaxHP & +15% Độ Dày Khiên.',
    hax: { label: 'Ngọc Lộ Hộ Bích', startShieldPct: 0.18, shieldBonusPct: 0.15 },
  },
  {
    pet_type: 'thuy_tinh_linh_mieu', pet_name: 'Thủy Tinh Linh Miêu', element: 'Thủy', species_tag: 'feline_rabbit',
    stats: [498, 454, 496, 3320, 15], // raw 3394, +50 = 3444
    hax_skill: 'Thủy Tinh Mị Ảnh', hax_description: '+15% Né tránh & mỗi khi né hồi 6% MaxHP.',
    hax: { label: 'Thủy Tinh Mị Ảnh', dodgePct: 0.15, onDodgeHealPct: 0.06 },
  },

  // Hỏa (3)
  {
    pet_type: 'xich_diem_chien_lang', pet_name: 'Xích Diệm Chiến Lang', element: 'Hỏa', species_tag: 'wolf_hound',
    stats: [520, 452, 474, 3300, 15], // raw 3412, +50 = 3462
    hax_skill: 'Chiến Lang Xích Hỏa', hax_description: 'Đòn đánh Thiêu Đốt 4% MaxHP (bị Khiên chặn) & hút 14% ST.',
    hax: { label: 'Chiến Lang Xích Hỏa', burnOnHitPct: 0.04, burnIgnoresShield: false, lifestealPct: 0.14 },
  },
  {
    pet_type: 'hoa_van_linh_ho_vuong', pet_name: 'Hỏa Vân Linh Hổ Vương', element: 'Hỏa', species_tag: 'tiger_lion',
    stats: [516, 466, 464, 3380, 15], // raw 3408, +50 = 3458
    hax_skill: 'Hỏa Vân Bạo Trảo', hax_description: '+8% Bạo Kích thẳng & mỗi đòn cộng +5% ATK (tối đa 4 tầng).',
    hax: { label: 'Hỏa Vân Bạo Trảo', flatCritPct: 0.08, atkStackPct: 0.05, atkStackMax: 4 },
  },
  {
    pet_type: 'tan_diem_chu_tuoc', pet_name: 'Tẫn Diệm Chu Tước', element: 'Hỏa', species_tag: 'phoenix_bird',
    stats: [506, 462, 480, 3360, 15], // raw 3402, +50 = 3452
    hax_skill: 'Chu Tước Tẫn Vũ', hax_description: 'Hồi sinh 1 lần với 20% HP & Thiêu Đốt 4% MaxHP (bị Khiên chặn).',
    hax: { label: 'Chu Tước Tẫn Vũ', reviveHpPct: 0.20, burnOnHitPct: 0.04, burnIgnoresShield: false },
  },

  // Thổ (3)
  {
    pet_type: 'hoang_nham_dia_long', pet_name: 'Hoàng Nham Địa Long', element: 'Thổ', species_tag: 'dragon',
    stats: [490, 526, 444, 3620, 14], // raw 3410, +50 = 3460
    hax_skill: 'Địa Long Nham Giáp', hax_description: 'Mỗi 2 hiệp tạo Khiên 14% MaxHP & phản 14% ST nhận vào (xuyên 30% Khiên).',
    hax: { label: 'Địa Long Nham Giáp', turnShieldInterval: 2, turnShieldPct: 0.14, reflectPct: 0.14 },
  },
  {
    pet_type: 'thach_tinh_cu_hung', pet_name: 'Thạch Tinh Cự Hùng', element: 'Thổ', species_tag: 'titan_ape_bear',
    stats: [478, 538, 442, 3680, 13], // raw 3394, +50 = 3444
    hax_skill: 'Thạch Hùng Bất Động', hax_description: '+18% Kháng ST Chuẩn & giảm 18% ST Bạo Kích nhận vào.',
    hax: { label: 'Thạch Hùng Bất Động', trueDmgResistPct: 0.18, critDmgRedPct: 0.18 },
  },
  {
    pet_type: 'ngoc_thach_linh_duong', pet_name: 'Ngọc Thạch Linh Dương', element: 'Thổ', species_tag: 'qilin_herbivore',
    stats: [484, 502, 474, 3480, 14], // raw 3404, +50 = 3454
    hax_skill: 'Ngọc Thạch Tịnh Thân', hax_description: '+18% Kháng DoT & giảm 14% ST trực tiếp nhận vào.',
    hax: { label: 'Ngọc Thạch Tịnh Thân', dotResistPct: 0.18, dmgRedPct: 0.14 },
  },

  // Lôi (3)
  {
    pet_type: 'tu_dien_loi_ho_linh', pet_name: 'Tử Điện Lôi Hồ Linh', element: 'Lôi', species_tag: 'fox',
    stats: [508, 452, 492, 3300, 15], // raw 3412, +50 = 3462
    hax_skill: 'Tử Điện Linh Vĩ', hax_description: '+14% SPD đầu trận (3h) & 20% Choáng địch khi đánh.',
    hax: { label: 'Tử Điện Linh Vĩ', earlySpdBonusPct: 0.14, earlySpdBonusTurns: 3, ccProc: { chance: 0.20, kind: 'stun', skill: 'Tử Điện Linh Vĩ' } },
  },
  {
    pet_type: 'loi_nguc_chien_su', pet_name: 'Lôi Ngục Chiến Sư', element: 'Lôi', species_tag: 'tiger_lion',
    stats: [518, 464, 460, 3360, 15], // raw 3402, +50 = 3452
    hax_skill: 'Lôi Ngục Cuồng Hống', hax_description: 'Xuyên 26% DEF & bỏ qua 22% Giảm Sát Thương địch.',
    hax: { label: 'Lôi Ngục Cuồng Hống', defPiercePct: 0.26, ignoreEnemyDmgRedPct: 0.22 },
  },
  {
    pet_type: 'kinh_loi_ngan_xa', pet_name: 'Kinh Lôi Ngân Xà', element: 'Lôi', species_tag: 'serpent',
    stats: [504, 458, 486, 3340, 15], // raw 3400, +50 = 3450
    hax_skill: 'Kinh Lôi Độc Nha', hax_description: 'Cướp 12% SPD đầu trận & 24% tung đòn phụ 52% ATK.',
    hax: { label: 'Kinh Lôi Độc Nha', startSpdStealPct: 0.12, extraStrike: { chance: 0.24, atkRatio: 0.52, label: 'Kinh Lôi Độc Nha' } },
  },

  // Quang (3)
  {
    pet_type: 'bach_ngoc_thien_loan', pet_name: 'Bạch Ngọc Thiên Loan', element: 'Quang', species_tag: 'phoenix_bird',
    stats: [496, 476, 482, 3420, 14], // raw 3404, +50 = 3454
    hax_skill: 'Thiên Loan Quang Vũ', hax_description: '+14% Né tránh & mỗi 2 hiệp thanh tẩy 1 debuff.',
    hax: { label: 'Thiên Loan Quang Vũ', dodgePct: 0.14, turnCleanseInterval: 2 },
  },
  {
    pet_type: 'thanh_quang_ky_lan', pet_name: 'Thánh Quang Kỳ Lân', element: 'Quang', species_tag: 'qilin_herbivore',
    stats: [492, 506, 464, 3540, 14], // raw 3416, +50 = 3466
    hax_skill: 'Thánh Quang Hộ Thuẫn', hax_description: 'Vào trận tạo Khiên 18% MaxHP & giảm 18% ST Bạo Kích nhận vào.',
    hax: { label: 'Thánh Quang Hộ Thuẫn', startShieldPct: 0.18, critDmgRedPct: 0.18 },
  },
  {
    pet_type: 'quang_anh_huynh_diep', pet_name: 'Quang Ảnh Huỳnh Điệp', element: 'Quang', species_tag: 'flora_insect',
    stats: [494, 464, 496, 3360, 14], // raw 3402, +50 = 3452
    hax_skill: 'Huỳnh Quang Huyễn Phấn', hax_description: '22% Mù địch khi bị đánh & +14% Chính Xác.',
    hax: { label: 'Huỳnh Quang Huyễn Phấn', passiveBlindChance: 0.22, flatAccuracyBonus: 0.14 },
  },

  // Ám (3)
  {
    pet_type: 'huyet_nguyet_ma_lang', pet_name: 'Huyết Nguyệt Ma Lang', element: 'Ám', species_tag: 'wolf_hound',
    stats: [520, 452, 474, 3320, 15], // raw 3412, +50 = 3462
    hax_skill: 'Huyết Nguyệt Phệ Cốt', hax_description: 'Hút 16% ST thành HP & giảm 28% Hồi Máu địch.',
    hax: { label: 'Huyết Nguyệt Phệ Cốt', lifestealPct: 0.16, enemyHealRedPct: 0.28 },
  },
  {
    pet_type: 'u_minh_doc_xa', pet_name: 'U Minh Độc Xà', element: 'Ám', species_tag: 'serpent',
    stats: [506, 468, 468, 3400, 14], // raw 3390, +50 = 3440
    hax_skill: 'U Minh Độc Nha', hax_description: 'Đòn đánh gieo Độc 4% MaxHP (bị Khiên chặn) & giảm 14% Chính Xác địch (2h).',
    hax: { label: 'U Minh Độc Nha', poisonPct: 0.04, poisonIgnoresShield: false, enemyAccDebuffPct: 0.14, enemyAccDebuffTurns: 2 },
  },
  {
    pet_type: 'da_uyen_linh_mieu', pet_name: 'Dạ Uyên Linh Miêu', element: 'Ám', species_tag: 'feline_rabbit',
    stats: [514, 448, 490, 3280, 16], // raw 3418, +50 = 3468
    hax_skill: 'Dạ Uyên Ám Trảo', hax_description: 'Kết liễu mục tiêu < 14% HP (28%) & +14% Né tránh.',
    hax: { label: 'Dạ Uyên Ám Trảo', executeHpPct: 0.14, executeChance: 0.28, dodgePct: 0.14 },
  },

  // Hư Không (3)
  {
    pet_type: 'tinh_ha_ngan_long', pet_name: 'Tinh Hà Ngân Long', element: 'Hư Không', species_tag: 'dragon',
    stats: [510, 474, 472, 3440, 15], // raw 3422, +50 = 3472
    hax_skill: 'Tinh Hà Phá Khiên', hax_description: 'Xuyên 28% Khiên & chuyển 12% ST gây ra thành Khiên.',
    hax: { label: 'Tinh Hà Phá Khiên', shieldPiercePct: 0.28, dmgDealtToShieldPct: 0.12 },
  },
  {
    pet_type: 'hu_khong_linh_quy', pet_name: 'Hư Không Linh Quy', element: 'Hư Không', species_tag: 'aquatic_turtle',
    stats: [474, 540, 446, 3680, 13], // raw 3394, +50 = 3444
    hax_skill: 'Hư Không Huyền Giáp', hax_description: 'Hấp thụ 16% ST thành Khiên & +18% Kháng ST Chuẩn.',
    hax: { label: 'Hư Không Huyền Giáp', absorbDmgAsShieldPct: 0.16, trueDmgResistPct: 0.18 },
  },
  {
    pet_type: 'tinh_tu_huyen_ho', pet_name: 'Tinh Tú Huyền Hồ', element: 'Hư Không', species_tag: 'fox',
    stats: [502, 460, 492, 3360, 15], // raw 3410, +50 = 3460
    hax_skill: 'Tinh Tú Phản Chiếu', hax_description: 'Phản 14% ST nhận vào (xuyên 30% Khiên) & 22% phản debuff về phía địch.',
    hax: { label: 'Tinh Tú Phản Chiếu', reflectPct: 0.14, debuffReflectChance: 0.22 },
  },

  // Hỗn Độn (3)
  {
    pet_type: 'hon_don_bach_ho_linh', pet_name: 'Hỗn Độn Bạch Hổ Linh', element: 'Hỗn Độn', species_tag: 'tiger_lion',
    stats: [518, 468, 466, 3420, 15], // raw 3422, +50 = 3472
    hax_skill: 'Hỗn Độn Bạch Trảo', hax_description: 'Xuyên 28% DEF & đòn bạo kích tăng +15% ST.',
    hax: { label: 'Hỗn Độn Bạch Trảo', defPiercePct: 0.28, critDmgBonusPct: 0.15 },
  },
  {
    pet_type: 'hong_mong_huyen_lang', pet_name: 'Hồng Mông Huyền Lang', element: 'Hỗn Độn', species_tag: 'wolf_hound',
    stats: [514, 464, 476, 3380, 15], // raw 3422, +50 = 3472
    hax_skill: 'Hồng Mông Độc Nha', hax_description: 'Mỗi đòn giảm 6% DEF (tối đa 24%) & hút 14% ST.',
    hax: { label: 'Hồng Mông Độc Nha', defDebuffPerHitPct: 0.06, defDebuffMaxTotal: 0.24, lifestealPct: 0.14 },
  },
  {
    pet_type: 'thai_so_tinh_diep', pet_name: 'Thái Sơ Tinh Điệp', element: 'Hỗn Độn', species_tag: 'flora_insect',
    stats: [498, 466, 494, 3380, 15], // raw 3414, +50 = 3464
    hax_skill: 'Thái Sơ Huyễn Vũ', hax_description: '22% Mê Hoặc địch & đầu trận giảm 16% ATK địch (2h).',
    hax: { label: 'Thái Sơ Huyễn Vũ', charmPct: 0.22, startAtkDebuffPct: 0.16, startAtkDebuffTurns: 2 },
  },
];

// Build exported Pet Arrays & Registries
export const V20_UNIQUE_KEMO_PETS = KEMO_SPECS.map((s) => ({
  pet_type: s.pet_type,
  pet_name: s.pet_name,
  element: s.element,
  role: s.role,
  species_tag: s.species_tag,
  archetype: s.archetype,
  rarity: 'Tối Thượng',
  rarity_key: 'mythic',
  is_unique: true,
  is_kemonomimi: true,
  base_atk: s.stats[0],
  base_def: s.stats[1],
  base_spd: s.stats[2],
  base_hp: s.stats[3],
  base_crit: s.stats[4],
  base_power: rawPower(s.stats[0], s.stats[1], s.stats[2]) + 50,
  hax_skill: s.hax_skill,
  hax_description: s.hax_description,
  drop_rate: 0.6,
  image_file: `pets/${s.pet_type}.webp`,
}));

export const V20_UNIQUE_BEAST_PETS = BEAST_UNIQUE_SPECS.map((s) => ({
  pet_type: s.pet_type,
  pet_name: s.pet_name,
  element: s.element,
  species_tag: s.species_tag,
  rarity: 'Tối Thượng',
  rarity_key: 'mythic',
  is_unique: true,
  is_kemonomimi: false,
  base_atk: s.stats[0],
  base_def: s.stats[1],
  base_spd: s.stats[2],
  base_hp: s.stats[3],
  base_crit: s.stats[4],
  base_power: rawPower(s.stats[0], s.stats[1], s.stats[2]) + 50,
  hax_skill: s.hax_skill,
  hax_description: s.hax_description,
  drop_rate: 0.6,
  image_file: `pets/${s.pet_type}.webp`,
}));

export const V20_UNIQUE_PETS = [
  ...V20_UNIQUE_KEMO_PETS,
  ...V20_UNIQUE_BEAST_PETS,
];

export const V20_MYTHIC_PETS = MYTHIC_BEAST_SPECS.map((s) => ({
  pet_type: s.pet_type,
  pet_name: s.pet_name,
  element: s.element,
  species_tag: s.species_tag,
  rarity: 'Thần Thoại',
  rarity_key: 'mythic',
  is_unique: false,
  is_kemonomimi: false,
  base_atk: s.stats[0],
  base_def: s.stats[1],
  base_spd: s.stats[2],
  base_hp: s.stats[3],
  base_crit: s.stats[4],
  base_power: rawPower(s.stats[0], s.stats[1], s.stats[2]) + 50,
  hax_skill: s.hax_skill,
  hax_description: s.hax_description,
  drop_rate: 0.6,
  image_file: `pets/${s.pet_type}.webp`,
}));

export const V20_PET_HAX = Object.fromEntries([
  ...KEMO_SPECS.map((s) => [s.pet_type, s.hax]),
  ...BEAST_UNIQUE_SPECS.map((s) => [s.pet_type, s.hax]),
  ...MYTHIC_BEAST_SPECS.map((s) => [s.pet_type, s.hax]),
]);

export const V20_PET_ULTIMATES = Object.fromEntries([
  ...KEMO_SPECS.map((s) => [s.pet_type, s.ult]),
  ...BEAST_UNIQUE_SPECS.map((s) => [s.pet_type, s.ult]),
]);

export const V20_PET_EVOLUTIONS = Object.fromEntries([
  ...KEMO_SPECS.map((s) => [
    s.pet_type,
    {
      base_pet_type: s.pet_type,
      evolved_name: `${s.pet_name} (Chân Thần)`,
      element: s.element,
      evo_image_file: `pets/${s.pet_type}_evo.webp`,
      evo_emoji_key: `${s.pet_type}_evo`,
      is_kemonomimi: true,
      stat_mult: s.stat_mult,
      ultimate: s.ult,
    },
  ]),
  ...BEAST_UNIQUE_SPECS.map((s) => [
    s.pet_type,
    {
      base_pet_type: s.pet_type,
      evolved_name: `${s.pet_name} (Chân Thần)`,
      element: s.element,
      evo_image_file: `pets/${s.pet_type}_evo.webp`,
      evo_emoji_key: `${s.pet_type}_evo`,
      is_kemonomimi: false,
      stat_mult: s.stat_mult,
      ultimate: s.ult,
    },
  ]),
]);

// =========================================================================
// 4. PHÁP BẢO VER 2.0: 30 THẦN THOẠI MỚI + 10 CHÂN THẦN MỚI + 30 TIẾN HÓA
// =========================================================================
const MYTHIC_WEAPON_DATA = [
  // Kim (3)
  {
    id: 'weapon_mythic_49', name: 'Thái Bạch Bất Động Thuẫn Kiếm', el: 'Kim', role: 'def_shield',
    atk: 662, def: 280, spd: 255, crit: 12,
    hax_skill: 'Bất Động Kiếm Thuẫn',
    hax_description: 'Mỗi 2 hiệp tạo Khiên 13% MaxHP & tăng +16% DEF vĩnh viễn.',
    hax: { turnShieldInterval: 2, turnShieldPct: 0.13, permanentDefBonusPct: 0.16 },
  },
  {
    id: 'weapon_mythic_50', name: 'Tàn Ảnh Phá Giáp Đoản Đao', el: 'Kim', role: 'pure_crit',
    atk: 708, def: 85, spd: 295, crit: 19,
    hax_skill: 'Tàn Ảnh Đoản Nhận',
    hax_description: 'Xuyên 38% DEF & đòn bạo kích tăng +16% ST.',
    hax: { defPiercePct: 0.38, critDmgBonusPct: 0.16 },
  },
  {
    id: 'weapon_mythic_51', name: 'Linh Tiêu Tật Phong Phiến', el: 'Kim', role: 'evasion_spd',
    atk: 682, def: 125, spd: 332, crit: 15,
    hax_skill: 'Linh Tiêu Tật Vũ',
    hax_description: '+15% Né tránh & +14% SPD đầu trận (3h).',
    hax: { dodgePct: 0.15, earlySpdBonusPct: 0.14, earlySpdBonusTurns: 3 },
  },

  // Mộc (3)
  {
    id: 'weapon_mythic_52', name: 'Thanh Đế Hộ Tâm Đạo Trượng', el: 'Mộc', role: 'def_shield',
    atk: 664, def: 270, spd: 260, crit: 12,
    hax_skill: 'Thanh Đế Hộ Tâm',
    hax_description: '+22% Kháng DoT, hồi 5% MaxHP mỗi hiệp & +15% Độ Dày Khiên.',
    hax: { dotResistPct: 0.22, turnHealInterval: 1, turnHealPct: 0.05, shieldBonusPct: 0.15 },
  },
  {
    id: 'weapon_mythic_53', name: 'Vạn Độc Khổng Tước Châm', el: 'Mộc', role: 'normal_dot',
    atk: 688, def: 130, spd: 285, crit: 15,
    hax_skill: 'Khổng Tước Độc Châm',
    hax_description: 'Đòn đánh gieo Độc 4.5% MaxHP (bị Khiên chặn) & giảm 20% Hồi Máu địch.',
    hax: { poisonPct: 0.045, poisonIgnoresShield: false, healRedOnHitPct: 0.20 },
  },
  {
    id: 'weapon_mythic_54', name: 'Lạc Anh Hồi Xuân Cầm', el: 'Mộc', role: 'effect',
    atk: 672, def: 195, spd: 282, crit: 14,
    hax_skill: 'Lạc Anh Cầm Âm',
    hax_description: 'Mỗi 2 hiệp thanh tẩy 1 debuff & +18% Hiệu quả Hồi Máu.',
    hax: { turnCleanseInterval: 2, healBonusPct: 0.18 },
  },

  // Thủy (3)
  {
    id: 'weapon_mythic_55', name: 'Huyền Vũ Băng Tinh Thuẫn', el: 'Thủy', role: 'def_shield',
    atk: 658, def: 295, spd: 248, crit: 11,
    hax_skill: 'Băng Tinh Hộ Thuẫn',
    hax_description: 'Vào trận tạo Khiên 20% MaxHP & +20% Kháng DoT.',
    hax: { startShieldPct: 0.20, dotResistPct: 0.20 },
  },
  {
    id: 'weapon_mythic_56', name: 'Thương Hải Xuyên Tâm Kích', el: 'Thủy', role: 'pure_crit',
    atk: 704, def: 95, spd: 292, crit: 18,
    hax_skill: 'Thương Hải Xuyên Tâm',
    hax_description: 'Xuyên 36% Khiên & 32% DEF địch.',
    hax: { shieldPiercePct: 0.36, defPiercePct: 0.32 },
  },
  {
    id: 'weapon_mythic_57', name: 'Ngọc Lộ Tĩnh Tâm Địch', el: 'Thủy', role: 'effect',
    atk: 674, def: 185, spd: 288, crit: 14,
    hax_skill: 'Ngọc Lộ Hàn Địch',
    hax_description: '22% Đóng Băng địch khi đánh & đầu trận giảm 14% SPD địch.',
    hax: { ccProc: { chance: 0.22, kind: 'freeze', skill: 'Ngọc Lộ Hàn Địch' }, startSpdDebuffPct: 0.14 },
  },

  // Hỏa (3)
  {
    id: 'weapon_mythic_58', name: 'Phần Thiên Viêm Dương Thương', el: 'Hỏa', role: 'pure_crit',
    atk: 712, def: 80, spd: 294, crit: 19,
    hax_skill: 'Viêm Dương Phá Giáp',
    hax_description: 'Bỏ qua 25% Giảm Sát Thương địch & bạo kích gây thêm 10% ATK ST chuẩn.',
    hax: { ignoreEnemyDmgRedPct: 0.25, critBonusTrueAtkPct: 0.10 },
  },
  {
    id: 'weapon_mythic_59', name: 'Xích Tiêu Hỏa Liên Đăng', el: 'Hỏa', role: 'normal_dot',
    atk: 686, def: 140, spd: 280, crit: 15,
    hax_skill: 'Hỏa Liên Thiêu Đốt',
    hax_description: 'Đòn đánh Thiêu Đốt 4.5% MaxHP (bị Khiên chặn) & tăng +20% ST lên Khiên.',
    hax: { burnOnHitPct: 0.045, burnIgnoresShield: false, antiShieldDmgBonusPct: 0.20 },
  },
  {
    id: 'weapon_mythic_60', name: 'Chu Tước Tẫn Vũ Tiễn', el: 'Hỏa', role: 'evasion_spd',
    atk: 684, def: 115, spd: 336, crit: 16,
    hax_skill: 'Chu Tước Tẫn Ảnh',
    hax_description: '+15% SPD vĩnh viễn & đòn đánh bỏ qua 28% Né của mục tiêu.',
    hax: { permanentSpdBonusPct: 0.15, dodgeIgnorePct: 0.28 },
  },

  // Thổ (3)
  {
    id: 'weapon_mythic_61', name: 'Hậu Thổ Kim Cang Xử', el: 'Thổ', role: 'def_shield',
    atk: 660, def: 300, spd: 242, crit: 11,
    hax_skill: 'Kim Cang Bất Hoại',
    hax_description: 'Chuyển 28% DEF thành ATK & +20% Kháng ST Chuẩn.',
    hax: { defToAtkPct: 0.28, trueDmgResistPct: 0.20 },
  },
  {
    pet_role_note: 'pure_crit',
    id: 'weapon_mythic_62', name: 'Đôn Hoàng Cổ Ngọc Phủ', el: 'Thổ', role: 'pure_crit',
    atk: 714, def: 105, spd: 278, crit: 18,
    hax_skill: 'Cổ Ngọc Phá Thuẫn',
    hax_description: 'Xuyên 35% DEF & gây +18% ST lên mục tiêu có Khiên.',
    hax: { defPiercePct: 0.35, antiShieldDmgBonusPct: 0.18 },
  },
  {
    id: 'weapon_mythic_63', name: 'Trấn Sơn Bát Quái Kính', el: 'Thổ', role: 'effect',
    atk: 670, def: 205, spd: 274, crit: 13,
    hax_skill: 'Bát Quái Trấn Hồi',
    hax_description: 'Giảm 32% Hồi Máu địch & phản 16% sát thương nhận vào (xuyên 30% Khiên).',
    hax: { enemyHealRedPct: 0.32, reflectPct: 0.16 },
  },

  // Lôi (3)
  {
    id: 'weapon_mythic_64', name: 'Tử Tiêu Tật Ảnh Song Đao', el: 'Lôi', role: 'evasion_spd',
    atk: 688, def: 112, spd: 340, crit: 16,
    hax_skill: 'Tật Ảnh Song Nhận',
    hax_description: '+15% Né tránh & 25% tung đòn phụ 55% ATK.',
    hax: { dodgePct: 0.15, extraStrike: { chance: 0.25, atkRatio: 0.55, label: 'Tật Ảnh Song Nhận' } },
  },
  {
    id: 'weapon_mythic_65', name: 'Thiên Âm Lôi Cổ Chùy', el: 'Lôi', role: 'effect',
    atk: 678, def: 180, spd: 276, crit: 14,
    hax_skill: 'Lôi Cổ Chấn Hồn',
    hax_description: '24% Choáng địch khi đánh & giảm 22% ST Bạo Kích nhận vào.',
    hax: { ccProc: { chance: 0.24, kind: 'stun', skill: 'Lôi Cổ Chấn Hồn' }, critDmgRedPct: 0.22 },
  },
  {
    id: 'weapon_mythic_66', name: 'Kinh Lôi Phá Không Kiếm', el: 'Lôi', role: 'pure_crit',
    atk: 710, def: 88, spd: 300, crit: 19,
    hax_skill: 'Kinh Lôi Phá Không',
    hax_description: '+10% Bạo Kích thẳng & đòn bạo kích xuyên 42% DEF.',
    hax: { flatCritPct: 0.10, critDefPiercePct: 0.42 },
  },

  // Quang (3)
  {
    id: 'weapon_mythic_67', name: 'Dao Trì Tịnh Thế Bảo Luân', el: 'Quang', role: 'def_shield',
    atk: 662, def: 282, spd: 262, crit: 12,
    hax_skill: 'Tịnh Thế Bảo Luân',
    hax_description: 'Hấp thụ 16% ST thành Khiên & +20% Kháng DoT.',
    hax: { absorbDmgAsShieldPct: 0.16, dotResistPct: 0.20 },
  },
  {
    id: 'weapon_mythic_68', name: 'Thái Dương Phá Ám Cung', el: 'Quang', role: 'pure_crit',
    atk: 706, def: 90, spd: 298, crit: 19,
    hax_skill: 'Thái Dương Phá Ám',
    hax_description: 'Xuyên 38% Khiên & +14% Chính Xác bản thân.',
    hax: { shieldPiercePct: 0.38, flatAccuracyBonus: 0.14 },
  },
  {
    id: 'weapon_mythic_69', name: 'Thiên Quang Lăng Kính Trượng', el: 'Quang', role: 'effect',
    atk: 676, def: 190, spd: 286, crit: 14,
    hax_skill: 'Lăng Kính Tịnh Hóa',
    hax_description: 'Mỗi 2 hiệp xóa 1 buff địch & thanh tẩy 1 debuff bản thân.',
    hax: { stripEnemyBuffInterval: 2, turnCleanseInterval: 2 },
  },

  // Ám (3)
  {
    id: 'weapon_mythic_70', name: 'U Minh Đoạn Hồi Liêm', el: 'Ám', role: 'effect',
    atk: 682, def: 165, spd: 284, crit: 15,
    hax_skill: 'U Minh Đoạn Hồi',
    hax_description: 'Giảm 35% Hồi Máu địch & hút 16% ST gây ra.',
    hax: { enemyHealRedPct: 0.35, lifestealPct: 0.16 },
  },
  {
    id: 'weapon_mythic_71', name: 'Tuyệt Dạ Độc Nha Chủy', el: 'Ám', role: 'normal_dot',
    atk: 690, def: 120, spd: 292, crit: 16,
    hax_skill: 'Độc Nha Xuyên Hầu',
    hax_description: 'Đòn đánh gieo Độc 4.5% MaxHP (bị Khiên chặn) & giảm 6% DEF/đòn (tối đa 24%).',
    hax: { poisonPct: 0.045, poisonIgnoresShield: false, defDebuffPerHitPct: 0.06, defDebuffMaxTotal: 0.24 },
  },
  {
    id: 'weapon_mythic_72', name: 'Dạ Uyên Huyền Vũ Thuẫn', el: 'Ám', role: 'def_shield',
    atk: 660, def: 288, spd: 252, crit: 12,
    hax_skill: 'Dạ Uyên Huyền Bích',
    hax_description: 'Giảm 15% ST trực tiếp nhận vào & tạo Khiên 14% MaxHP mỗi 2 hiệp.',
    hax: { dmgRedPct: 0.15, turnShieldInterval: 2, turnShieldPct: 0.14 },
  },

  // Hư Không (3)
  {
    id: 'weapon_mythic_73', name: 'Tinh Hà Phá Giới Thái Đao', el: 'Hư Không', role: 'pure_crit',
    atk: 710, def: 92, spd: 302, crit: 19,
    hax_skill: 'Phá Giới Nhất Đao',
    hax_description: 'Xuyên 36% DEF & bạo kích xuyên 40% Khiên.',
    hax: { defPiercePct: 0.36, critShieldPiercePct: 0.40 },
  },
  {
    id: 'weapon_mythic_74', name: 'Lưu Ly Hoán Ảnh Kính', el: 'Hư Không', role: 'evasion_spd',
    atk: 678, def: 135, spd: 334, crit: 15,
    hax_skill: 'Lưu Ly Hoán Ảnh',
    hax_description: '+15% Né tránh & 24% phản ngược debuff về địch.',
    hax: { dodgePct: 0.15, debuffReflectChance: 0.24 },
  },
  {
    id: 'weapon_mythic_75', name: 'Hư Vô Hộ Hải Cổ Ấn', el: 'Hư Không', role: 'def_shield',
    atk: 665, def: 278, spd: 258, crit: 12,
    hax_skill: 'Hộ Hải Cổ Ấn',
    hax_description: 'Vào trận tạo Khiên 20% MaxHP & +18% Kháng ST Chuẩn.',
    hax: { startShieldPct: 0.20, trueDmgResistPct: 0.18 },
  },

  // Hỗn Độn (3)
  {
    id: 'weapon_mythic_76', name: 'Hồng Mông Khai Nguyên Ấn', el: 'Hỗn Độn', role: 'def_shield',
    atk: 668, def: 285, spd: 260, crit: 13,
    hax_skill: 'Khai Nguyên Thánh Ấn',
    hax_description: 'Chuyển 14% ST gây ra thành Khiên & +20% Kháng Hiệu Ứng Bạo.',
    hax: { dmgDealtToShieldPct: 0.14, critResistPct: 0.20 },
  },
  {
    id: 'weapon_mythic_77', name: 'Cửu Thiên Song Diễm Kích', el: 'Hỗn Độn', role: 'pure_crit',
    atk: 715, def: 96, spd: 296, crit: 19,
    hax_skill: 'Song Diễm Phá Thiên',
    hax_description: 'Xuyên 36% DEF & +16% ST Bạo Kích.',
    hax: { defPiercePct: 0.36, critDmgBonusPct: 0.16 },
  },
  {
    id: 'weapon_mythic_78', name: 'Thái Sơ Tịch Diệt Độc Châu', el: 'Hỗn Độn', role: 'normal_dot',
    atk: 692, def: 128, spd: 286, crit: 16,
    hax_skill: 'Thái Sơ Tịch Độc',
    hax_description: 'Đòn đánh gieo Độc 4.5% MaxHP (bị Khiên chặn) & mỗi đòn giảm 6% SPD địch (tối đa 18%).',
    hax: { poisonPct: 0.045, poisonIgnoresShield: false, spdDebuffOnHitPct: 0.06, spdDebuffMaxTotal: 0.18 },
  },
];

export const V20_MYTHIC_WEAPONS = MYTHIC_WEAPON_DATA.map((w) => ({
  item_id: w.id,
  item_name: w.name,
  item_type: 'weapon',
  rarity: 'Thần Thoại',
  rarity_key: 'mythic',
  element: w.el,
  role: w.role,
  bonus_atk: w.atk,
  bonus_def: w.def,
  bonus_spd: w.spd,
  bonus_hp: 0,
  bonus_crit: w.crit,
  hax_skill: w.hax_skill,
  hax_description: w.hax_description,
  drop_rate: 0.6,
  is_unique: false,
  file: `items/${w.id}.webp`,
}));

// 10 Pháp Bảo Chân Thần Mới (weapon_v20_ct_*, is_unique: true, base bonus_atk 855–875, evolved ~1080–1140)
// Không shieldPiercePct > 0.42 và KHÔNG DoT xuyên khiên!
const NEW_CT_WEAPON_DATA = [
  {
    id: 'weapon_v20_ct_kim', name: '« Bạch Đế Thái A Thiên Kiếm »', el: 'Kim',
    atk: 868, def: 160, spd: 345, crit: 19,
    hax_skill: 'Thái A Tru Kiếm',
    hax_description: 'Xuyên 48% DEF, +20% ST Bạo Kích & bạo kích xuyên 40% Khiên.',
    hax: { defPiercePct: 0.48, critDmgBonusPct: 0.20, critShieldPiercePct: 0.40 },
    evo: {
      evolved_name: '« Chân Thần • Bạch Đế Thái A Thiên Kiếm »',
      stat_mult: { atk: 1.28, def: 1.30, spd: 1.22 }, // atk ~1111
      hax_skill: 'Thái A Đế Kiếm Quyết',
      hax_description: 'Xuyên 58% DEF, +28% ST Bạo Kích, xuyên 42% Khiên & +12% ST Chuẩn khi bạo.',
      evoHax: { defPiercePct: 0.58, critDmgBonusPct: 0.28, shieldPiercePct: 0.42, critBonusTrueAtkPct: 0.12 },
    },
  },
  {
    id: 'weapon_v20_ct_moc', name: '« Thanh Đế Thế Giới Đạo Trượng »', el: 'Mộc',
    atk: 856, def: 235, spd: 325, crit: 16,
    hax_skill: 'Thế Giới Thụ Mạch',
    hax_description: 'Hồi 6% MaxHP mỗi hiệp, thanh tẩy 1 debuff mỗi 2 hiệp & +24% Kháng DoT.',
    hax: { turnHealInterval: 1, turnHealPct: 0.06, turnCleanseInterval: 2, dotResistPct: 0.24 },
    evo: {
      evolved_name: '« Chân Thần • Thanh Đế Thế Giới Đạo Trượng »',
      stat_mult: { atk: 1.27, def: 1.34, spd: 1.20 }, // atk ~1087
      hax_skill: 'Thanh Đế Vạn Sinh Đạo Ấn',
      hax_description: 'Hồi 8% MaxHP mỗi hiệp, thanh tẩy mỗi hiệp, +30% Kháng DoT & +24% Hiệu quả Hồi.',
      evoHax: { turnHealInterval: 1, turnHealPct: 0.08, turnCleanse: 1, dotResistPct: 0.30, healBonusPct: 0.24 },
    },
  },
  {
    id: 'weapon_v20_ct_thuy', name: '« Thương Hải Huyền Băng Thần Kích »', el: 'Thủy',
    atk: 862, def: 210, spd: 335, crit: 17,
    hax_skill: 'Huyền Băng Vĩnh Tịch',
    hax_description: '28% Đóng Băng địch, vào trận giảm 20% SPD địch & tạo Khiên 20% MaxHP.',
    hax: { ccProc: { chance: 0.28, kind: 'freeze', skill: 'Huyền Băng Vĩnh Tịch' }, startSpdDebuffPct: 0.20, startShieldPct: 0.20 },
    evo: {
      evolved_name: '« Chân Thần • Thương Hải Huyền Băng Thần Kích »',
      stat_mult: { atk: 1.28, def: 1.32, spd: 1.22 }, // atk ~1103
      hax_skill: 'Thương Hải Băng Ấn Đế Kích',
      hax_description: '35% Đóng Băng, giảm 26% SPD đầu trận, Khiên 26% MaxHP & hút 18% ST.',
      evoHax: { ccProc: { chance: 0.35, kind: 'freeze', skill: 'Thương Hải Băng Ấn Đế Kích' }, startSpdDebuffPct: 0.26, startShieldPct: 0.26, lifestealPct: 0.18 },
    },
  },
  {
    id: 'weapon_v20_ct_hoa', name: '« Phần Thiên Phượng Vũ Chiến Mâu »', el: 'Hỏa',
    atk: 874, def: 155, spd: 340, crit: 19,
    hax_skill: 'Phượng Vũ Viêm Mâu',
    hax_description: 'Thiêu Đốt 5.5% MaxHP (bị Khiên chặn), xuyên 44% DEF & bỏ qua 28% Giảm ST địch.',
    hax: { burnOnHitPct: 0.055, burnIgnoresShield: false, defPiercePct: 0.44, ignoreEnemyDmgRedPct: 0.28 },
    evo: {
      evolved_name: '« Chân Thần • Phần Thiên Phượng Vũ Chiến Mâu »',
      stat_mult: { atk: 1.30, def: 1.28, spd: 1.23 }, // atk ~1136
      hax_skill: 'Phượng Vũ Diệt Thế Thần Mâu',
      hax_description: 'Thiêu Đốt 7% MaxHP (bị Khiên chặn), xuyên 54% DEF, bỏ qua 36% Giảm ST & +14% Bạo.',
      evoHax: { burnOnHitPct: 0.07, burnIgnoresShield: false, defPiercePct: 0.54, ignoreEnemyDmgRedPct: 0.36, flatCritPct: 0.14 },
    },
  },
  {
    id: 'weapon_v20_ct_tho', name: '« Hậu Thổ Trấn Nhạc Bát Quái Phiến »', el: 'Thổ',
    atk: 855, def: 265, spd: 315, crit: 16,
    hax_skill: 'Trấn Nhạc Bát Quái',
    hax_description: 'Chuyển 32% DEF thành ATK, +25% Kháng ST Chuẩn & phản 20% ST nhận vào (xuyên 30% Khiên).',
    hax: { defToAtkPct: 0.32, trueDmgResistPct: 0.25, reflectPct: 0.20 },
    evo: {
      evolved_name: '« Chân Thần • Hậu Thổ Trấn Nhạc Bát Quái Phiến »',
      stat_mult: { atk: 1.27, def: 1.35, spd: 1.19 }, // atk ~1086
      hax_skill: 'Hậu Thổ Bất Phá Bát Quái',
      hax_description: 'Chuyển 40% DEF thành ATK, +32% Kháng ST Chuẩn, phản 25% ST (xuyên 30% Khiên) & giảm 26% ST Bạo.',
      evoHax: { defToAtkPct: 0.40, trueDmgResistPct: 0.32, reflectPct: 0.25, critDmgRedPct: 0.26 },
    },
  },
  {
    id: 'weapon_v20_ct_loi', name: '« Tử Tiêu Cửu Thiên Lôi Cung »', el: 'Lôi',
    atk: 870, def: 140, spd: 362, crit: 20,
    hax_skill: 'Cửu Thiên Lôi Tiễn',
    hax_description: '32% tung đòn phụ 68% ATK xuyên 40% Khiên, +22% SPD đầu trận (3h) & cướp 20% SPD.',
    hax: { extraStrike: { chance: 0.32, atkRatio: 0.68, shieldPierce: 0.40, label: 'Cửu Thiên Lôi Tiễn' }, earlySpdBonusPct: 0.22, earlySpdBonusTurns: 3, startSpdStealPct: 0.20 },
    evo: {
      evolved_name: '« Chân Thần • Tử Tiêu Cửu Thiên Lôi Cung »',
      stat_mult: { atk: 1.29, def: 1.26, spd: 1.25 }, // atk ~1122
      hax_skill: 'Tử Tiêu Thần Lôi Đế Tiễn',
      hax_description: '40% tung đòn phụ 78% ATK (xuyên 40% Khiên, bỏ qua 50% Né), +22% SPD đầu trận (3h), cướp 26% SPD & 28% Choáng.',
      evoHax: {
        extraStrike: { chance: 0.40, atkRatio: 0.78, shieldPierce: 0.40, dodgeIgnore: 0.50, label: 'Tử Tiêu Thần Lôi Đế Tiễn' },
        earlySpdBonusPct: 0.22,
        earlySpdBonusTurns: 3,
        startSpdStealPct: 0.26,
        ccProc: { chance: 0.28, kind: 'stun', skill: 'Tử Tiêu Thần Lôi Đế Tiễn' },
      },
    },
  },
  {
    id: 'weapon_v20_ct_quang', name: '« Dao Trì Nhật Nguyệt Song Luân »', el: 'Quang',
    atk: 860, def: 215, spd: 342, crit: 18,
    hax_skill: 'Nhật Nguyệt Tịnh Luân',
    hax_description: 'Mỗi 2 hiệp xóa 1 buff địch, +22% Độ Dày Khiên & +24% Kháng Hiệu Ứng Bạo.',
    hax: { stripEnemyBuffInterval: 2, shieldBonusPct: 0.22, critResistPct: 0.24 },
    evo: {
      evolved_name: '« Chân Thần • Dao Trì Nhật Nguyệt Song Luân »',
      stat_mult: { atk: 1.28, def: 1.32, spd: 1.22 }, // atk ~1101
      hax_skill: 'Dao Trì Song Luân Thánh Kính',
      hax_description: 'Xóa 1 buff địch mỗi 2h, +22% Độ Dày Khiên, hấp thụ 22% ST thành Khiên, +30% Kháng Bạo & 30% phản debuff.',
      evoHax: { stripEnemyBuffInterval: 2, shieldBonusPct: 0.22, absorbDmgAsShieldPct: 0.22, critResistPct: 0.30, debuffReflectChance: 0.30 },
    },
  },
  {
    id: 'weapon_v20_ct_am', name: '« U Uyên Đoạn Mệnh Huyết Liêm »', el: 'Ám',
    atk: 872, def: 150, spd: 344, crit: 19,
    hax_skill: 'Đoạn Mệnh Huyết Ấn',
    hax_description: 'Hút 22% ST, giảm 45% Hồi Máu địch & kết liễu mục tiêu < 20% HP (36%).',
    hax: { lifestealPct: 0.22, enemyHealRedPct: 0.45, executeHpPct: 0.20, executeChance: 0.36 },
    evo: {
      evolved_name: '« Chân Thần • U Uyên Đoạn Mệnh Huyết Liêm »',
      stat_mult: { atk: 1.30, def: 1.28, spd: 1.22 }, // atk ~1134
      hax_skill: 'U Uyên Huyết Liêm Trảm Hồn',
      hax_description: 'Hút 28% ST, giảm 58% Hồi Máu, kết liễu < 24% HP (42%) & +24% ST lên địch < 45% HP.',
      evoHax: { lifestealPct: 0.28, enemyHealRedPct: 0.58, executeHpPct: 0.24, executeChance: 0.42, lowEnemyHpThreshold: 0.45, lowEnemyHpBonusDmgPct: 0.24 },
    },
  },
  {
    id: 'weapon_v20_ct_hukhong', name: '« Tinh Hà Trảm Giới Thái Đao »', el: 'Hư Không',
    atk: 866, def: 168, spd: 354, crit: 19,
    hax_skill: 'Trảm Giới Thời Không',
    hax_description: 'Xuyên 40% Khiên & 45% DEF, +18% Né tránh.',
    hax: { shieldPiercePct: 0.40, defPiercePct: 0.45, dodgePct: 0.18 },
    evo: {
      evolved_name: '« Chân Thần • Tinh Hà Trảm Giới Thái Đao »',
      stat_mult: { atk: 1.29, def: 1.29, spd: 1.24 }, // atk ~1117
      hax_skill: 'Tinh Hà Phá Giới Vô Song',
      hax_description: 'Xuyên 42% Khiên & 55% DEF, +22% Né tránh & đòn né phản kích 65% ATK xuyên 45% DEF.',
      evoHax: { shieldPiercePct: 0.42, defPiercePct: 0.55, dodgePct: 0.22, dodgeCounterAtkRatio: 0.65, dodgeCounterDefPierce: 0.45, dodgeCounterLabel: 'Tinh Hà Phá Giới Vô Song' },
    },
  },
  {
    id: 'weapon_v20_ct_hondon', name: '« Hồng Mông Khai Thiên Cổ Cầm »', el: 'Hỗn Độn',
    atk: 865, def: 210, spd: 338, crit: 18,
    hax_skill: 'Hồng Mông Cầm Vận',
    hax_description: 'Chuyển 16% ST thành Khiên, giảm 18% ATK địch đầu trận & gây thêm 10% ATK ST Chuẩn.',
    hax: { dmgDealtToShieldPct: 0.16, startAtkDebuffPct: 0.18, startAtkDebuffTurns: 2, bonusTrueAtkPct: 0.10 },
    evo: {
      evolved_name: '« Chân Thần • Hồng Mông Khai Thiên Cổ Cầm »',
      stat_mult: { atk: 1.29, def: 1.32, spd: 1.22 }, // atk ~1116
      hax_skill: 'Hồng Mông Khai Thiên Tuyệt Âm',
      hax_description: 'Chuyển 22% ST thành Khiên, giảm 24% ATK địch đầu trận, thanh tẩy 1 debuff mỗi 2h & +16% ST Chuẩn.',
      evoHax: { dmgDealtToShieldPct: 0.22, startAtkDebuffPct: 0.24, startAtkDebuffTurns: 3, turnCleanseInterval: 2, bonusTrueAtkPct: 0.16 },
    },
  },
];

export const V20_NEW_CHAN_THAN_WEAPONS = NEW_CT_WEAPON_DATA.map((w) => ({
  item_id: w.id,
  item_name: w.name,
  item_type: 'weapon',
  rarity: 'Tối Thượng',
  rarity_key: 'mythic',
  element: w.el,
  bonus_atk: w.atk,
  bonus_def: w.def,
  bonus_spd: w.spd,
  bonus_hp: 0,
  bonus_crit: w.crit,
  hax_skill: w.hax_skill,
  hax_description: w.hax_description,
  drop_rate: 0.6,
  is_unique: true,
  file: `items/${w.id}.webp`,
}));

export const V20_NEW_EQUIPMENT = [
  ...V20_MYTHIC_WEAPONS,
  ...V20_NEW_CHAN_THAN_WEAPONS,
];

export const V20_EQUIP_HAX = Object.fromEntries([
  ...MYTHIC_WEAPON_DATA.map((w) => [w.id, { label: w.hax_skill, ...w.hax }]),
  ...NEW_CT_WEAPON_DATA.map((w) => [w.id, { label: w.hax_skill, ...w.hax }]),
]);

// 20 Tiến Hóa Vũ Khí Cũ (weapon_mythic_1..3 + weapon_unique_1..17)
const OLD_WEAPON_EVOS = {
  weapon_mythic_1: {
    evolved_name: '« Chân Thần • Tru Tiên Diệt Thần Kiếm »',
    stat_mult: { atk: 1.28, def: 1.28, spd: 1.22 },
    hax_skill: 'Tru Tiên Diệt Thần Quyết',
    hax_description: 'Bỏ qua 24% Giảm ST địch & bạo kích gây thêm 14% ATK ST chuẩn.',
    evoHax: { ignoreEnemyDmgRedPct: 0.24, critBonusTrueAtkPct: 0.14 },
  },
  weapon_mythic_2: {
    evolved_name: '« Chân Thần • Cửu Thiên Lôi Đình Cổ Thần Thương »',
    stat_mult: { atk: 1.27, def: 1.32, spd: 1.22 },
    hax_skill: 'Cổ Thần Lôi Thương Trấn',
    hax_description: 'Xuyên 42% DEF & 30% Choáng Lôi Phạt khi tấn công.',
    evoHax: { defPiercePct: 0.42, ccProc: { chance: 0.30, kind: 'stun', skill: 'Cổ Thần Lôi Thương Trấn' } },
  },
  weapon_mythic_3: {
    evolved_name: '« Chân Thần • Hồng Mông Hỗn Độn Trượng »',
    stat_mult: { atk: 1.26, def: 1.34, spd: 1.20 },
    hax_skill: 'Hồng Mông Nghịch Đảo Đạo',
    hax_description: 'Mỗi hiệp thanh tẩy 1 debuff & chuyển 16% ST gây ra thành Khiên.',
    evoHax: { turnCleanse: 1, dmgDealtToShieldPct: 0.16 },
  },
  weapon_unique_1: {
    evolved_name: '« Chân Thần • Khai Thiên Phá Vạn Pháp Kiếm »',
    stat_mult: { atk: 1.28, def: 1.28, spd: 1.22 },
    hax_skill: 'Khai Thiên Vạn Pháp Quy Nhất',
    hax_description: 'Xuyên 52% Khiên, 58% DEF, +24% ST Bạo Kích & bỏ qua 24% hiệu lực giảm ST địch.',
    evoHax: { shieldPiercePct: 0.52, defPiercePct: 0.58, critDmgBonusPct: 0.24, ignoreEnemyDmgRedPct: 0.24 },
  },
  weapon_unique_2: {
    evolved_name: '« Chân Thần • Cửu Diệu Phần Thế Thần Thương »',
    stat_mult: { atk: 1.29, def: 1.26, spd: 1.23 },
    hax_skill: 'Cửu Nhật Phần Thế Thần Diệm',
    hax_description: 'Xuyên 58% DEF, +30% ST lên Khiên & thiêu đốt 12.5% MaxHP/hiệp (xuyên 70% Khiên).',
    evoHax: { defPiercePct: 0.58, burnOnHitPct: 0.125, burnIgnoresShield: true, antiShieldDmgBonusPct: 0.30 },
  },
  weapon_unique_3: {
    evolved_name: '« Chân Thần • Thái Thủy Tuyệt Đống Thần Kích »',
    stat_mult: { atk: 1.27, def: 1.32, spd: 1.22 },
    hax_skill: 'Thái Thủy Vĩnh Đống Đế Ấn',
    hax_description: '38% Đóng Băng địch, đầu trận giảm 30% SPD & giảm 35% Hồi Máu địch.',
    evoHax: { ccProc: { chance: 0.38, kind: 'freeze', skill: 'Thái Thủy Vĩnh Đống Đế Ấn' }, startSpdDebuffPct: 0.30, enemyHealRedPct: 0.35 },
  },
  weapon_unique_4: {
    evolved_name: '« Chân Thần • Cửu Kiếp Thần Lôi Đế Cung »',
    stat_mult: { atk: 1.28, def: 1.25, spd: 1.25 },
    hax_skill: 'Cửu Kiếp Xuyên Vân Đế Tiễn',
    hax_description: '42% tung đòn phụ 85% ATK xuyên 52% Khiên & cướp 30% SPD đầu trận.',
    evoHax: { extraStrike: { chance: 0.42, atkRatio: 0.85, shieldPierce: 0.52, label: 'Cửu Kiếp Xuyên Vân Đế Tiễn' }, startSpdStealPct: 0.30 },
  },
  weapon_unique_5: {
    evolved_name: '« Chân Thần • Hỗn Độn Sinh Diệt Thần Trượng »',
    stat_mult: { atk: 1.26, def: 1.33, spd: 1.20 },
    hax_skill: 'Luân Hồi Sinh Diệt Đạo Tức',
    hax_description: 'Hút 32% ST, thanh tẩy 1 debuff mỗi hiệp & Thiêu Đốt 9% MaxHP.',
    evoHax: { lifestealPct: 0.32, turnCleanse: 1, burnOnHitPct: 0.09 },
  },
  weapon_unique_6: {
    evolved_name: '« Chân Thần • Trấn Nhạc Thần Hoàng Đại Phủ »',
    stat_mult: { atk: 1.29, def: 1.34, spd: 1.18 },
    hax_skill: 'Hoàng Thiên Trấn Sát Đại Phủ',
    hax_description: 'Xuyên 58% DEF & tăng 2.5x sát thương đánh vào Khiên.',
    evoHax: { defPiercePct: 0.58, shieldDamageMult: 2.5 },
  },
  weapon_unique_7: {
    evolved_name: '« Chân Thần • Vạn Quang Thái Dương Thánh Kiếm »',
    stat_mult: { atk: 1.28, def: 1.30, spd: 1.22 },
    hax_skill: 'Vạn Quang Phá Ám Thánh Quyết',
    hax_description: 'Xóa 1 buff địch mỗi 2 hiệp & bạo kích gây thêm 26% ATK ST chuẩn.',
    evoHax: { stripEnemyBuffInterval: 2, critBonusTrueAtkPct: 0.26 },
  },
  weapon_unique_8: {
    evolved_name: '« Chân Thần • Thệ Hồn Đoạn Tuyệt Ma Đao »',
    stat_mult: { atk: 1.29, def: 1.27, spd: 1.22 },
    hax_skill: 'Thệ Hồn Tuyệt Mệnh Ma Trảm',
    hax_description: 'Giảm 65% Hồi Máu địch, hút 32% ST & kết liễu < 25% HP (44%).',
    evoHax: { enemyHealRedPct: 0.65, lifestealPct: 0.32, executeHpPct: 0.25, executeChance: 0.44 },
  },
  weapon_unique_9: {
    evolved_name: '« Chân Thần • Thời Không Vạn Tượng Thần Nhận »',
    stat_mult: { atk: 1.28, def: 1.28, spd: 1.24 },
    hax_skill: 'Thời Không Vạn Tượng Trảm',
    hax_description: 'Xuyên 58% DEF & 42% tung đòn phụ 78% ATK xuyên 58% DEF.',
    evoHax: { defPiercePct: 0.58, extraStrike: { chance: 0.42, atkRatio: 0.78, defPierce: 0.58, label: 'Thời Không Vạn Tượng Trảm' } },
  },
  weapon_unique_10: {
    evolved_name: '« Chân Thần • Hồng Mông Đế Tôn Kiếm »',
    stat_mult: { atk: 1.28, def: 1.30, spd: 1.22 },
    hax_skill: 'Hồng Mông Khai Vực Đế Kiếm',
    hax_description: 'Xuyên 52% Khiên, +24% ST Bạo Kích, +20% Buff Vực & +10% Debuff Vực.',
    evoHax: { shieldPiercePct: 0.52, critDmgBonusPct: 0.24 },
  },
  weapon_unique_11: {
    evolved_name: '« Chân Thần • Thái Sơ Hỗn Độn Chiến Kích »',
    stat_mult: { atk: 1.28, def: 1.29, spd: 1.22 },
    hax_skill: 'Thái Sơ Hỗn Độn Phá Thuẫn',
    hax_description: 'Xuyên 52% Khiên, 58% DEF & +22% ST Bạo Kích chuẩn.',
    evoHax: { shieldPiercePct: 0.52, defPiercePct: 0.58, critBonusTrueAtkPct: 0.22 },
  },
  weapon_unique_12: {
    evolved_name: '« Chân Thần • Phần Nhật Chu Tước Thần Kiếm »',
    stat_mult: { atk: 1.29, def: 1.27, spd: 1.22 },
    hax_skill: 'Chu Tước Phần Thần Đế Diệm',
    hax_description: 'Xuyên 58% DEF, +30% ST lên Khiên & thiêu đốt 12% MaxHP/hiệp (xuyên 70% Khiên).',
    evoHax: { defPiercePct: 0.58, burnOnHitPct: 0.12, burnIgnoresShield: true, antiShieldDmgBonusPct: 0.30 },
  },
  weapon_unique_13: {
    evolved_name: '« Chân Thần • Vạn Kiếp Bạch Đế Long Thương »',
    stat_mult: { atk: 1.28, def: 1.29, spd: 1.23 },
    hax_skill: 'Bạch Đế Long Thương Trấn',
    hax_description: '42% tung đòn phụ 80% ATK xuyên 52% Khiên & cướp 30% SPD đầu trận.',
    evoHax: { extraStrike: { chance: 0.42, atkRatio: 0.80, shieldPierce: 0.52, label: 'Bạch Đế Long Thương Trấn' }, startSpdStealPct: 0.30 },
  },
  weapon_unique_14: {
    // Đã chuẩn hóa theo tên Thủy: « Bắc Hải Tuyệt Đống Băng Trượng »
    evolved_name: '« Chân Thần • Bắc Hải Tuyệt Đống Băng Trượng »',
    stat_mult: { atk: 1.27, def: 1.31, spd: 1.22 },
    hax_skill: 'Bắc Hải Tuyệt Đống Đoạn Hồi',
    hax_description: 'Hút 34% ST, giảm 64% Hồi Máu địch & kết liễu < 25% HP (44%).',
    evoHax: { lifestealPct: 0.34, enemyHealRedPct: 0.64, executeHpPct: 0.25, executeChance: 0.44 },
  },
  weapon_unique_15: {
    evolved_name: '« Chân Thần • Tinh Không Đoạn Giới Thần Cung »',
    stat_mult: { atk: 1.28, def: 1.29, spd: 1.22 },
    hax_skill: 'Tinh Không Phá Vạn Thuẫn',
    hax_description: 'Xuyên 52% Khiên, 58% DEF & +22% ST Bạo Kích chuẩn.',
    evoHax: { shieldPiercePct: 0.52, defPiercePct: 0.58, critBonusTrueAtkPct: 0.22 },
  },
  weapon_unique_16: {
    // Đã chuẩn hóa theo tên Lôi: « Cửu Tiêu Lôi Đình Thần Đao »
    evolved_name: '« Chân Thần • Cửu Tiêu Lôi Đình Thần Đao »',
    stat_mult: { atk: 1.29, def: 1.27, spd: 1.22 },
    hax_skill: 'Cửu Tiêu Lôi Đình Trảm',
    hax_description: 'Xuyên 58% DEF, +30% ST lên Khiên & thiêu đốt 12% MaxHP/hiệp (xuyên 70% Khiên).',
    evoHax: { defPiercePct: 0.58, burnOnHitPct: 0.12, burnIgnoresShield: true, antiShieldDmgBonusPct: 0.30 },
  },
  weapon_unique_17: {
    evolved_name: '« Chân Thần • Vĩnh Dạ Huyết Nguyệt Ma Liêm »',
    stat_mult: { atk: 1.28, def: 1.29, spd: 1.23 },
    hax_skill: 'Vĩnh Dạ Huyết Liêm Đoạt Hồn',
    hax_description: '42% tung đòn phụ 80% ATK xuyên 52% Khiên & cướp 30% SPD đầu trận.',
    evoHax: { extraStrike: { chance: 0.42, atkRatio: 0.80, shieldPierce: 0.52, label: 'Vĩnh Dạ Huyết Liêm Đoạt Hồn' }, startSpdStealPct: 0.30 },
  },
};

export const V20_WEAPON_EVOLUTIONS = {
  ...Object.fromEntries(
    Object.entries(OLD_WEAPON_EVOS).map(([id, ev]) => [
      id,
      {
        base_item_id: id,
        evolved_name: ev.evolved_name,
        evo_image_file: `items/${id}_evo.webp`,
        evo_emoji_key: `${id}_evo`,
        stat_mult: ev.stat_mult,
        hax_skill: ev.hax_skill,
        hax_description: ev.hax_description,
      },
    ])
  ),
  ...Object.fromEntries(
    NEW_CT_WEAPON_DATA.map((w) => [
      w.id,
      {
        base_item_id: w.id,
        evolved_name: w.evo.evolved_name,
        evo_image_file: `items/${w.id}_evo.webp`,
        evo_emoji_key: `${w.id}_evo`,
        stat_mult: w.evo.stat_mult,
        hax_skill: w.evo.hax_skill,
        hax_description: w.evo.hax_description,
      },
    ])
  ),
};

export const V20_EVOLVED_WEAPON_HAX = {
  ...Object.fromEntries(
    Object.entries(OLD_WEAPON_EVOS).map(([id, ev]) => [
      id,
      { label: ev.hax_skill, ...ev.evoHax },
    ])
  ),
  ...Object.fromEntries(
    NEW_CT_WEAPON_DATA.map((w) => [
      w.id,
      { label: w.evo.hax_skill, ...w.evo.evoHax },
    ])
  ),
};

// =========================================================================
// 5. 40 LĨNH VỰC MỚI (20 Linh Vực + 10 Thần Thức + 10 Thần Cảnh)
//    Role split Linh Vực: 5 Trận Vực, 5 Kiếm Vực, 4 Thánh Vực, 3 Huyễn Vực, 3 Minh Vực
//    Mọi chữ ký buffs/debuffs/extra_buffs/extra_debuffs đều DUY NHẤT 100%
// =========================================================================
const V20_LINH_VUC_DEFS = [
  // 10 Mythic (domain_mythic_36..45)
  {
    id: 'domain_mythic_36', name: '« Thái Bạch Kim Cang Trận Vực »', element: 'Trận Vực', is_unique: false,
    buffs: { defToAtkPct: 0.24, shieldStrengthBonusPct: 0.30 },
    debuffs: { enemyShieldCapReductionPct: 0.30, defReductionPct: 0.22 },
    buff_desc: 'Chuyển 24% DEF thành ATK & +30% Độ Dày Khiên.',
    debuff_desc: 'Giảm 30% Trần Khiên Địch & Giảm 22% DEF (Xuyên Kháng Vực 54%).',
  },
  {
    id: 'domain_mythic_37', name: '« Thanh Mộc Đằng Đao Kiếm Vực »', element: 'Kiếm Vực', is_unique: false,
    buffs: { dodgeIgnorePct: 0.30, defPiercePct: 0.28 },
    debuffs: { defReductionPct: 0.28, healReductionPct: 0.32 },
    buff_desc: 'Bỏ qua 30% Né Địch & +28% Xuyên DEF.',
    debuff_desc: 'Giảm 28% DEF & Giảm 32% Hồi Máu (Xuyên Kháng Vực 54%).',
  },
  {
    id: 'domain_mythic_38', name: '« Cam Lộ Bích Hải Thánh Vực »', element: 'Thánh Vực', is_unique: false,
    buffs: { dotResistPct: 0.34, cleansePerTurn: 1 },
    debuffs: { healReductionPct: 0.32, accuracyDownPct: 0.20 },
    buff_desc: '+34% Kháng DoT & Thanh tẩy 1 debuff/hiệp.',
    debuff_desc: 'Giảm 32% Hồi Máu & Giảm 20% Chính Xác (Xuyên Kháng Vực 54%).',
  },
  {
    id: 'domain_mythic_39', name: '« Xích Tiêu Mộng Diệm Huyễn Vực »', element: 'Huyễn Vực', is_unique: false,
    buffs: { dodgeBonusPct: 0.16, haxProcBonusPct: 0.20 },
    debuffs: { accuracyDownPct: 0.24, critTakenBonusPct: 0.22 },
    buff_desc: '+16% Né tránh & +20% Tỷ Lệ HAX.',
    debuff_desc: 'Giảm 24% Chính Xác & Địch nhận +22% ST Bạo (Xuyên Kháng Vực 54%).',
  },
  {
    id: 'domain_mythic_40', name: '« Hoàng Nham Thực Thần Minh Vực »', element: 'Minh Vực', is_unique: false,
    buffs: { lifestealPct: 0.18, trueDmgResistPct: 0.26 },
    debuffs: { dotMaxHpPct: 0.08, maxHpCutPct: 0.12 },
    buff_desc: '+18% Hút Máu & +26% Kháng ST Chuẩn.',
    debuff_desc: 'Đốt 8% HP/hiệp & Cắt 12% Trần HP (Xuyên Kháng Vực 54%).',
  },
  {
    id: 'domain_mythic_41', name: '« Tử Tiêu Lôi Đình Trận Vực »', element: 'Trận Vực', is_unique: false,
    buffs: { shieldStrengthBonusPct: 0.32, critResistPct: 0.30 },
    debuffs: { shieldDecayPct: 0.24, haxFailPct: 0.16 },
    buff_desc: '+32% Độ Dày Khiên & +30% Kháng Bạo Kích.',
    debuff_desc: 'Bào Mòn 24% Khiên/hiệp & 16% Xịt HAX Địch (Xuyên Kháng Vực 54%).',
  },
  {
    id: 'domain_mythic_42', name: '« Dao Trì Thiên Quang Kiếm Vực »', element: 'Kiếm Vực', is_unique: false,
    buffs: { haxDamageBonusPct: 0.22, dodgeIgnorePct: 0.26 },
    debuffs: { critTakenBonusPct: 0.26, shieldDecayPct: 0.20 },
    buff_desc: '+22% ST Kỹ Năng/HAX & Bỏ qua 26% Né Địch.',
    debuff_desc: 'Địch nhận +26% ST Bạo & Bào Mòn 20% Khiên (Xuyên Kháng Vực 54%).',
  },
  {
    id: 'domain_mythic_43', name: '« Dạ Uyên Tĩnh Mịch Thánh Vực »', element: 'Thánh Vực', is_unique: false,
    buffs: { dotResistPct: 0.32, controlResistPct: 0.38 },
    debuffs: { healReductionPct: 0.36, haxFailPct: 0.16 },
    buff_desc: '+32% Kháng DoT & +38% Kháng Khống Chế.',
    debuff_desc: 'Giảm 36% Hồi Máu & 16% Xịt HAX Địch (Xuyên Kháng Vực 54%).',
  },
  {
    id: 'domain_mythic_44', name: '« Tinh Vân Lăng Kính Huyễn Vực »', element: 'Huyễn Vực', is_unique: false,
    buffs: { dodgeBonusPct: 0.17, reflectResistPct: 0.40 },
    debuffs: { accuracyDownPct: 0.25, defReductionPct: 0.22 },
    buff_desc: '+17% Né tránh & +40% Kháng Phản Đòn.',
    debuff_desc: 'Giảm 25% Chính Xác & Giảm 22% DEF (Xuyên Kháng Vực 54%).',
  },
  {
    id: 'domain_mythic_45', name: '« Hồng Mông Khai Nguyên Trận Vực »', element: 'Trận Vực', is_unique: false,
    buffs: { defToAtkPct: 0.22, trueDmgResistPct: 0.28 },
    debuffs: { enemyShieldCapReductionPct: 0.32, critTakenBonusPct: 0.22 },
    buff_desc: 'Chuyển 22% DEF thành ATK & +28% Kháng ST Chuẩn.',
    debuff_desc: 'Giảm 32% Trần Khiên Địch & Địch nhận +22% ST Bạo (Xuyên Kháng Vực 54%).',
  },

  // 10 Unique (domain_unique_16..25)
  {
    id: 'domain_unique_16', name: '« Thái Bạch Bất Diệt Trận Vực »', element: 'Trận Vực', is_unique: true,
    buffs: { dotResistPct: 0.42, shieldStrengthBonusPct: 0.36 },
    debuffs: { enemyShieldCapReductionPct: 0.34, defReductionPct: 0.28 },
    buff_desc: '+42% Kháng DoT & +36% Độ Dày Khiên. + Áp Chế 5% Buff Vực địch.',
    debuff_desc: 'Giảm 34% Trần Khiên & Giảm 28% DEF (Xuyên Kháng Vực 60%).',
  },
  {
    id: 'domain_unique_17', name: '« Vạn Sinh Nhất Kiếm Kiếm Vực »', element: 'Kiếm Vực', is_unique: true,
    buffs: { dodgeIgnorePct: 0.38, defPiercePct: 0.35 },
    debuffs: { defReductionPct: 0.33, shieldDecayPct: 0.24 },
    buff_desc: 'Bỏ qua 38% Né Địch & +35% Xuyên DEF. + Áp Chế 5% Buff Vực địch.',
    debuff_desc: 'Giảm 33% DEF & Bào Mòn 24% Khiên (Xuyên Kháng Vực 60%).',
  },
  {
    id: 'domain_unique_18', name: '« Thương Hải Tịnh Thế Thánh Vực »', element: 'Thánh Vực', is_unique: true,
    buffs: { cleansePerTurn: 1, dotResistPct: 0.38 },
    debuffs: { healReductionPct: 0.40, enemyShieldCapReductionPct: 0.30 },
    buff_desc: 'Thanh tẩy 1 debuff/hiệp & +38% Kháng DoT. + Áp Chế 5% Buff Vực địch.',
    debuff_desc: 'Giảm 40% Hồi Máu & Giảm 30% Trần Khiên (Xuyên Kháng Vực 60%).',
  },
  {
    id: 'domain_unique_19', name: '« Phù Tang Thập Nhật Huyễn Vực »', element: 'Huyễn Vực', is_unique: true,
    buffs: { dodgeBonusPct: 0.19, trueDmgResistPct: 0.32 },
    debuffs: { accuracyDownPct: 0.28, haxFailPct: 0.20 },
    buff_desc: '+19% Né tránh & +32% Kháng ST Chuẩn. + Áp Chế 5% Buff Vực địch.',
    debuff_desc: 'Giảm 28% Chính Xác & 20% Xịt HAX Địch (Xuyên Kháng Vực 60%).',
  },
  {
    id: 'domain_unique_20', name: '« Hậu Thổ Trầm Uyên Minh Vực »', element: 'Minh Vực', is_unique: true,
    buffs: { defToAtkPct: 0.26, lifestealPct: 0.22 },
    debuffs: { healReductionPct: 0.42, maxHpCutPct: 0.16 },
    buff_desc: 'Chuyển 26% DEF thành ATK & +22% Hút Máu. + Áp Chế 5% Buff Vực địch.',
    debuff_desc: 'Giảm 42% Hồi Máu & Cắt 16% Trần HP (Xuyên Kháng Vực 60%).',
  },
  {
    id: 'domain_unique_21', name: '« Kinh Lôi Phá Thần Kiếm Vực »', element: 'Kiếm Vực', is_unique: true,
    buffs: { haxDamageBonusPct: 0.26, defPiercePct: 0.34 },
    debuffs: { critTakenBonusPct: 0.30, defReductionPct: 0.28 },
    buff_desc: '+26% ST Kỹ Năng/HAX & +34% Xuyên DEF. + Áp Chế 5% Buff Vực địch.',
    debuff_desc: 'Địch nhận +30% ST Bạo & Giảm 28% DEF (Xuyên Kháng Vực 60%).',
  },
  {
    id: 'domain_unique_22', name: '« Dao Trì Bất Phá Trận Vực »', element: 'Trận Vực', is_unique: true,
    buffs: { shieldStrengthBonusPct: 0.38, trueDmgResistPct: 0.34 },
    debuffs: { critTakenBonusPct: 0.26, shieldDecayPct: 0.25 },
    buff_desc: '+38% Độ Dày Khiên & +34% Kháng ST Chuẩn. + Áp Chế 5% Buff Vực địch.',
    debuff_desc: 'Địch nhận +26% ST Bạo & Bào Mòn 25% Khiên (Xuyên Kháng Vực 60%).',
  },
  {
    id: 'domain_unique_23', name: '« Tuyệt Dạ Ngân Liên Thánh Vực »', element: 'Thánh Vực', is_unique: true,
    buffs: { cleansePerTurn: 1, controlResistPct: 0.44 },
    debuffs: { healReductionPct: 0.38, accuracyDownPct: 0.24 },
    buff_desc: 'Thanh tẩy 1 debuff/hiệp & +44% Kháng Khống Chế. + Áp Chế 5% Buff Vực địch.',
    debuff_desc: 'Giảm 38% Hồi Máu & Giảm 24% Chính Xác (Xuyên Kháng Vực 60%).',
  },
  {
    id: 'domain_unique_24', name: '« Ngân Hà Tịch Diệt Minh Vực »', element: 'Minh Vực', is_unique: true,
    buffs: { lifestealPct: 0.24, shieldPiercePct: 0.35 },
    debuffs: { dotMaxHpPct: 0.10, healReductionPct: 0.36 },
    buff_desc: '+24% Hút Máu & +35% Xuyên Khiên. + Áp Chế 5% Buff Vực địch.',
    debuff_desc: 'Đốt 10% HP/hiệp & Giảm 36% Hồi Máu (Xuyên Kháng Vực 60%).',
  },
  {
    id: 'domain_unique_25', name: '« Hồng Mông Nguyên Sơ Kiếm Vực »', element: 'Kiếm Vực', is_unique: true,
    buffs: { dodgeIgnorePct: 0.40, haxDamageBonusPct: 0.24 },
    debuffs: { defReductionPct: 0.34, haxFailPct: 0.20 },
    buff_desc: 'Bỏ qua 40% Né Địch & +24% ST Kỹ Năng/HAX. + Áp Chế 5% Buff Vực địch.',
    debuff_desc: 'Giảm 34% DEF & 20% Xịt HAX Địch (Xuyên Kháng Vực 60%).',
  },
];

export const V20_DOMAINS = V20_LINH_VUC_DEFS.map((d) => ({
  domain_id: d.id,
  name: d.name,
  element: d.element,
  rarity: d.is_unique ? 'Tối Thượng' : 'Thần Thoại',
  rarity_key: 'mythic',
  is_unique: d.is_unique,
  base_energy: d.is_unique ? 7 : 6,
  enemy_active_debuff_pierce: d.is_unique ? 0.60 : 0.54,
  enemy_buff_suppression: d.is_unique ? 0.05 : 0,
  buffs: d.buffs,
  debuffs: d.debuffs,
  buff_desc: d.buff_desc,
  debuff_desc: d.debuff_desc,
  is_domain: true,
  category: 'domain',
  dao_ap: {
    durationTurns: d.is_unique ? 3 : 2,
    scaleFactor: d.is_unique ? 1.28 : 1.24,
    label: `Đạo Áp • ${d.name.replace(/[«»]/g, '').trim()}`,
  },
  file: `domains/${d.id}.webp`,
  drop_rate: 0.6,
}));

// 10 Thần Thức Mới (sense_mythic_33..37 + sense_unique_8..12)
const V20_SENSE_DEFS = [
  {
    id: 'sense_mythic_33', name: '« Thái Bạch Thiên Kiếm Thức »', is_unique: false,
    bonus_energy: 4, buff_boost_pct: 0.16, clash_resist_chance: 0.46,
    extra_buffs: { dodgeIgnorePct: 0.14 },
    desc: '+4 Linh Mạch tối đa, +16% Cường Hóa Buff Vực, 46% Kháng Trừ Linh Mạch Khắc Vực & Bỏ qua 14% Né Địch.',
  },
  {
    id: 'sense_mythic_34', name: '« Thanh Đế Tịnh Lâm Thức »', is_unique: false,
    bonus_energy: 4, buff_boost_pct: 0.17, clash_resist_chance: 0.48,
    extra_buffs: { dotResistPct: 0.14 },
    desc: '+4 Linh Mạch tối đa, +17% Cường Hóa Buff Vực, 48% Kháng Trừ Linh Mạch Khắc Vực & +14% Kháng DoT.',
  },
  {
    id: 'sense_mythic_35', name: '« Thương Uyên Thủy Kính Thức »', is_unique: false,
    bonus_energy: 4, buff_boost_pct: 0.16, clash_resist_chance: 0.50,
    extra_buffs: { defToAtkPct: 0.12 },
    desc: '+4 Linh Mạch tối đa, +16% Cường Hóa Buff Vực, 50% Kháng Trừ Linh Mạch Khắc Vực & Chuyển 12% DEF thành ATK.',
  },
  {
    id: 'sense_mythic_36', name: '« Xích Nhật Kim Diễm Thức »', is_unique: false,
    bonus_energy: 5, buff_boost_pct: 0.18, clash_resist_chance: 0.49,
    extra_buffs: { haxDamageBonusPct: 0.08, haxProcBonusPct: 0.06 },
    desc: '+5 Linh Mạch tối đa, +18% Cường Hóa Buff Vực, 49% Kháng Trừ Linh Mạch Khắc Vực, +8% ST Kỹ Năng/HAX & +6% Tỉ Lệ HAX.',
  },
  {
    id: 'sense_mythic_37', name: '« Hậu Thổ Sơn Nhạc Thức »', is_unique: false,
    bonus_energy: 5, buff_boost_pct: 0.19, clash_resist_chance: 0.52,
    extra_buffs: { defToAtkPct: 0.09, shieldStrengthBonusPct: 0.10 },
    desc: '+5 Linh Mạch tối đa, +19% Cường Hóa Buff Vực, 52% Kháng Trừ Linh Mạch Khắc Vực, Chuyển 9% DEF thành ATK & +10% Độ Bền Khiên.',
  },
  {
    id: 'sense_unique_8', name: '« Tử Tiêu Thần Nhãn Thức »', is_unique: true,
    bonus_energy: 5, buff_boost_pct: 0.20, clash_resist_chance: 0.65,
    extra_buffs: { dodgeIgnorePct: 0.18, haxProcBonusPct: 0.08 },
    desc: '+5 Linh Mạch tối đa, +20% Cường Hóa Buff Vực, 65% Kháng Trừ Linh Mạch Khắc Vực, Bỏ qua 18% Né Địch & +8% Tỷ Lệ HAX.',
  },
  {
    id: 'sense_unique_9', name: '« Dao Trì Thiên Đạo Thức »', is_unique: true,
    bonus_energy: 5, buff_boost_pct: 0.21, clash_resist_chance: 0.68,
    extra_buffs: { dotResistPct: 0.20, cleansePerTurn: 1 },
    desc: '+5 Linh Mạch tối đa, +21% Cường Hóa Buff Vực, 68% Kháng Trừ Linh Mạch Khắc Vực, +20% Kháng DoT & Thanh tẩy 1 debuff/hiệp.',
  },
  {
    id: 'sense_unique_10', name: '« Tuyệt Dạ Minh Kính Thức »', is_unique: true,
    bonus_energy: 6, buff_boost_pct: 0.20, clash_resist_chance: 0.67,
    extra_buffs: { defToAtkPct: 0.16, critResistPct: 0.14 },
    desc: '+6 Linh Mạch tối đa, +20% Cường Hóa Buff Vực, 67% Kháng Trừ Linh Mạch Khắc Vực, Chuyển 16% DEF thành ATK & +14% Kháng Bạo.',
  },
  {
    id: 'sense_unique_11', name: '« Tinh Hà Vô Ngấn Thức »', is_unique: true,
    bonus_energy: 6, buff_boost_pct: 0.22, clash_resist_chance: 0.70,
    extra_buffs: { dodgeBonusPct: 0.09, trueDmgResistPct: 0.15 },
    desc: '+6 Linh Mạch tối đa, +22% Cường Hóa Buff Vực, 70% Kháng Trừ Linh Mạch Khắc Vực, +9% Né tránh & +15% Kháng ST Chuẩn.',
  },
  {
    id: 'sense_unique_12', name: '« Hồng Mông Nguyên Thủy Thức »', is_unique: true,
    bonus_energy: 6, buff_boost_pct: 0.22, clash_resist_chance: 0.72,
    extra_buffs: { defPiercePct: 0.15, shieldPiercePct: 0.15 },
    desc: '+6 Linh Mạch tối đa, +22% Cường Hóa Buff Vực, 72% Kháng Trừ Linh Mạch Khắc Vực, +15% Xuyên DEF & +15% Xuyên Khiên.',
  },
];

export const V20_DIVINE_SENSES = V20_SENSE_DEFS.map((s) => ({
  sense_id: s.id,
  name: s.name,
  rarity: s.is_unique ? 'Tối Thượng' : 'Thần Thoại',
  rarity_key: 'mythic',
  is_unique: s.is_unique,
  bonus_energy: s.bonus_energy,
  buff_boost_pct: s.buff_boost_pct,
  clash_resist_chance: s.clash_resist_chance,
  extra_enemy_drain: 0,
  desc: s.desc,
  is_sense: true,
  category: 'sense',
  file: `domains/${s.id}.webp`,
  extra_buffs: s.extra_buffs,
  drop_rate: 0.6,
}));

// 10 Thần Cảnh Mới (realm_mythic_33..37 + realm_unique_8..12)
const V20_REALM_DEFS = [
  {
    id: 'realm_mythic_33', name: '« Thái Bạch Kiếm Khư Cảnh »', is_unique: false,
    debuff_boost_pct: 0.23,
    extra_debuffs: { defReductionPct: 0.26, shieldDecayPct: 0.15 },
    desc: 'Tăng +23% Cường Hóa Debuff Vực, Giảm 26% DEF & Bào Mòn 15% Khiên/hiệp.',
  },
  {
    id: 'realm_mythic_34', name: '« Thanh Đế Trường Xuân Cảnh »', is_unique: false,
    debuff_boost_pct: 0.24,
    extra_debuffs: { healReductionPct: 0.34, accuracyDownPct: 0.16 },
    desc: 'Tăng +24% Cường Hóa Debuff Vực, Giảm 34% Hồi Máu & Giảm 16% Chính Xác.',
  },
  {
    id: 'realm_mythic_35', name: '« Thương Hải Huyền Băng Cảnh »', is_unique: false,
    debuff_boost_pct: 0.25,
    extra_debuffs: { enemyShieldCapReductionPct: 0.26, haxFailPct: 0.16 },
    desc: 'Tăng +25% Cường Hóa Debuff Vực, Giảm 26% Trần Khiên & 16% Xịt HAX Địch.',
  },
  {
    id: 'realm_mythic_36', name: '« Phù Tang Phần Thiên Cảnh »', is_unique: false,
    debuff_boost_pct: 0.26,
    extra_debuffs: { dotMaxHpPct: 0.09, defReductionPct: 0.21 },
    desc: 'Tăng +26% Cường Hóa Debuff Vực, Đốt 9% HP/hiệp & Giảm 21% DEF địch.',
  },
  {
    id: 'realm_mythic_37', name: '« Hậu Thổ Trấn Ngục Cảnh »', is_unique: false,
    debuff_boost_pct: 0.27,
    extra_debuffs: { maxHpCutPct: 0.16, critTakenBonusPct: 0.22 },
    desc: 'Tăng +27% Cường Hóa Debuff Vực, Cắt 16% Trần HP Tối Đa & khiến địch nhận +22% ST Bạo Kích.',
  },
  {
    id: 'realm_unique_8', name: '« Tử Tiêu Lôi Đình Thần Cảnh »', is_unique: true,
    debuff_boost_pct: 0.28,
    extra_debuffs: { critTakenBonusPct: 0.28, haxFailPct: 0.22 },
    desc: 'Tăng +28% Cường Hóa Debuff Vực, Địch nhận +28% ST Bạo & 22% Xịt HAX Địch.',
  },
  {
    id: 'realm_unique_9', name: '« Dao Trì Bích Lạc Thần Cảnh »', is_unique: true,
    debuff_boost_pct: 0.29,
    extra_debuffs: { healReductionPct: 0.42, enemyShieldCapReductionPct: 0.28 },
    desc: 'Tăng +29% Cường Hóa Debuff Vực, Giảm 42% Hồi Máu & Giảm 28% Trần Khiên.',
  },
  {
    id: 'realm_unique_10', name: '« Tuyệt Dạ Vĩnh Hằng Thần Cảnh »', is_unique: true,
    debuff_boost_pct: 0.29,
    extra_debuffs: { dotMaxHpPct: 0.095, accuracyDownPct: 0.22 },
    desc: 'Tăng +29% Cường Hóa Debuff Vực, Đốt 9.5% HP/hiệp & Giảm 22% Chính Xác.',
  },
  {
    id: 'realm_unique_11', name: '« Tinh Hà Hư Vô Thần Cảnh »', is_unique: true,
    debuff_boost_pct: 0.30,
    extra_debuffs: { maxHpCutPct: 0.21, enemyShieldCapReductionPct: 0.28 },
    desc: 'Tăng +30% Cường Hóa Debuff Vực, Cắt 21% Trần HP & Giảm 28% Trần Khiên.',
  },
  {
    id: 'realm_unique_12', name: '« Hồng Mông Khai Giới Thần Cảnh »', is_unique: true,
    debuff_boost_pct: 0.30,
    extra_debuffs: { defReductionPct: 0.30, shieldDecayPct: 0.24 },
    desc: 'Tăng +30% Cường Hóa Debuff Vực, Giảm 30% DEF & Bào Mòn 24% Khiên/hiệp.',
  },
];

export const V20_DIVINE_REALMS = V20_REALM_DEFS.map((r) => ({
  realm_id: r.id,
  name: r.name,
  rarity: r.is_unique ? 'Tối Thượng' : 'Thần Thoại',
  rarity_key: 'mythic',
  is_unique: r.is_unique,
  debuff_boost_pct: r.debuff_boost_pct,
  extra_debuffs: r.extra_debuffs,
  desc: r.desc,
  is_realm: true,
  category: 'realm',
  file: `domains/${r.id}.webp`,
  drop_rate: 0.6,
}));

function fmtUltPct(ratio) {
  const pct = Math.round(Number(ratio || 0) * 10000) / 100;
  return `${Number(pct.toFixed(2))}%`;
}

/**
 * Chuẩn hóa nhãn điều kiện kích hoạt Ultimate sang tiếng Việt đầy đủ cho toàn bộ 26 trigger.kind
 * (không bao giờ rơi về camelCase tiếng Anh như "shieldsOrDmgTaken").
 */
export function formatUltimateTriggerVi(trigger) {
  if (!trigger || typeof trigger !== 'object') return '';
  const t = trigger;
  const k = String(t.kind || '').trim();
  const pct = (v) => fmtUltPct(v);
  const dmgPct = t.pctMaxHp ?? t.dmgPctMaxHp;
  switch (k) {
    case 'dmgDealtAndTaken':
      return `Tích đủ ${pct(dmgPct)} MaxHP tổng ST gây & nhận`;
    case 'dmgDealt':
      return `Gây đủ ${pct(dmgPct)} MaxHP sát thương`;
    case 'dmgTaken':
      return `Chịu đủ ${pct(dmgPct)} MaxHP sát thương`;
    case 'burnStacksOrRevive':
      return `Gây ${t.stacks || 3} tầng Thiêu Đốt hoặc ngay sau khi Hồi Sinh`;
    case 'burnStacksOrDmg':
      return `Đủ ${t.stacks || 3} tầng Thiêu Đốt hoặc gây ${pct(dmgPct)} MaxHP ST`;
    case 'poisonStacksOrShieldAbsorb':
      return `Gây ${t.stacks || t.ticks || 3} tầng Độc hoặc Khiên chặn ${pct(t.shieldAbsorbPct)} MaxHP`;
    case 'critsOrDmgDealt':
      return `Đủ ${t.crits || 2} Bạo Kích hoặc gây ${pct(dmgPct)} MaxHP ST`;
    case 'critsOrDefShred':
      return `Đủ ${t.crits || 2} Bạo Kích hoặc bào mòn ${pct(t.defShredPct)} DEF địch`;
    case 'turnsOrDodges':
      return `Sinh tồn ${t.turns || 3} hiệp hoặc Né ${t.dodges || 2} đòn`;
    case 'dodgesOrHitsTaken':
      return `Né ${t.dodges || 2} đòn hoặc chịu ${t.hitsTaken || t.hits || 2} đòn`;
    case 'healsOrCleanses':
      if (t.heals != null || t.cleanses != null) {
        return `Hồi máu ${t.heals || 3} lần hoặc Thanh tẩy ${t.cleanses || 2} lần`;
      }
      return dmgPct
        ? `Đủ ${t.count || 3} lần Hồi/Thanh tẩy hoặc hồi ${pct(dmgPct)} MaxHP`
        : `Tích ${t.count || 3} lần Hồi HP hoặc Thanh tẩy`;
    case 'healsOrShields':
      if (t.heals != null || t.shields != null) {
        return `Hồi máu ${t.heals || 3} lần hoặc Tạo Khiên ${t.shields || 3} lần`;
      }
      return `Tích ${t.count || 3} lần Hồi HP hoặc tạo Khiên`;
    case 'healsOrDodges':
      if (t.heals != null || t.dodges != null) {
        return `Hồi máu ${t.heals || 3} lần hoặc Né ${t.dodges || 2} đòn`;
      }
      return `Tích ${t.count || 3} lần Hồi HP hoặc Né tránh`;
    case 'shieldsOrCleanses':
      return `Tạo Khiên ${t.shields || 3} lần hoặc Thanh tẩy ${t.cleanses || 2} lần`;
    case 'shieldsOrDmgTaken':
      return `Tạo Khiên ${t.shields || 3} lần hoặc chịu ${pct(dmgPct)} MaxHP ST`;
    case 'shieldTurnsOrHeal':
      return `Duy trì Khiên ${t.turns || t.shieldTurns || 3} hiệp hoặc hồi ${pct(t.healPctMaxHp)} MaxHP`;
    case 'shieldTurnsOrDmg':
      return `Duy trì Khiên ${t.turns || t.shieldTurns || 3} hiệp hoặc gây ${pct(dmgPct)} MaxHP ST`;
    case 'shieldBreakOrDmg':
      return `Phá vỡ Khiên địch hoặc gây ${pct(dmgPct)} MaxHP ST`;
    case 'dmgTakenOrOwnShieldBreak':
      return `Chịu ${pct(dmgPct)} MaxHP ST hoặc Khiên bản thân bị vỡ`;
    case 'dmgOrLowEnemyHp':
      return `Gây ${pct(dmgPct)} MaxHP ST hoặc HP địch dưới ${pct(t.enemyHpLt ?? t.enemyHpBelow ?? 0.45)}`;
    case 'debuffsOrLowEnemyHp':
      return `Gây ${t.count || t.debuffs || 3} Debuff hoặc HP địch dưới ${pct(t.enemyHpLt ?? t.enemyHpBelow ?? 0.45)}`;
    case 'debuffsOrDmgTaken':
      return `Đủ ${t.count || t.debuffs || 3} Debuff hoặc chịu ${pct(dmgPct)} MaxHP ST`;
    case 'debuffsOrHealPct':
      return `Đủ ${t.count || t.debuffs || 3} Debuff hoặc hồi ${pct(dmgPct)} MaxHP`;
    case 'firstStrikesOrStuns':
      return `Đạt ${t.count || 3} lượt Đánh Trước hoặc gây Choáng`;
    case 'hitsOrCounters':
      return `Đánh trúng ${t.hits || 3} đòn hoặc Phản kích ${t.counters || 2} lần`;
    case 'countersOrDmg':
      return `Phản/Né ${t.counters || 2} lần hoặc tổng ST ${pct(dmgPct)} MaxHP`;
    case 'hitsOnBuffedOrShielded':
      return `Đánh trúng mục tiêu có Buff/Khiên ${t.count || t.hits || 3} lần`;
    case 'turns':
      return `Mỗi ${t.turns || 3} hiệp`;
    case 'lowHp':
      return `HP bản thân dưới ${pct(dmgPct || 0.4)}`;
    case 'onDeathOrLowHp':
      return 'Khi sinh tử hoặc HP xuống thấp';
    default:
      return String(t.label || k || '');
  }
}

function escapeRegExpStr(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replacePctPairsSinglePass(text, pairs) {
  if (!text || !pairs.length) return text;
  const dedup = new Map();
  for (const [oldStr, newStr] of pairs) {
    if (!oldStr || oldStr === newStr || dedup.has(oldStr)) continue;
    dedup.set(oldStr, newStr);
  }
  if (dedup.size === 0) return text;
  const keys = [...dedup.keys()].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(?<![\\d.])(${keys.map(escapeRegExpStr).join('|')})(?!\\d)`, 'g');
  return text.replace(pattern, (m) => dedup.get(m) ?? m);
}

// =========================================================================
// 6. 31 TIẾN HÓA HỒN NGUYÊN (30 Kemo + 1 Fuyumi) + upgradeHonNguyenUltimateDef()
// =========================================================================
export function upgradeHonNguyenUltimateDef(ultDef) {
  if (!ultDef || typeof ultDef !== 'object') return null;
  if (ultDef.hon_nguyen_upgraded) return ultDef;

  const round4 = (n) => Math.round(Number(n) * 10000) / 10000;
  const round2 = (n) => Math.round(Number(n) * 100) / 100;

  const rawCd = Number(ultDef.cooldownTurns || 4);
  const nextCd = Math.max(3, rawCd >= 6 ? rawCd - 2 : rawCd - 1);

  const origTr = ultDef.trigger && typeof ultDef.trigger === 'object' ? ultDef.trigger : {};
  const srcTr = { ...origTr };
  for (const k of ['pctMaxHp', 'dmgPctMaxHp', 'healPctMaxHp', 'shieldAbsorbPct', 'defShredPct']) {
    if (typeof srcTr[k] === 'number' && srcTr[k] > 0) {
      srcTr[k] = Math.max(0.15, round2(srcTr[k] * 0.72));
    }
  }
  for (const k of ['crits', 'stacks', 'ticks', 'count', 'debuffs', 'heals', 'turns', 'shieldTurns', 'dodges', 'shields', 'cleanses', 'hits', 'hitsTaken', 'counters']) {
    if (typeof srcTr[k] === 'number' && srcTr[k] > 0) {
      const scaled = Math.round(srcTr[k] * 0.72);
      srcTr[k] = srcTr[k] >= 2 ? Math.max(1, Math.min(srcTr[k] - 1, scaled)) : 1;
    }
  }
  for (const k of ['enemyHpLt', 'enemyHpBelow']) {
    if (typeof srcTr[k] === 'number' && srcTr[k] > 0) {
      srcTr[k] = Math.min(0.65, round2(srcTr[k] + 0.10));
    }
  }
  if (srcTr.kind) {
    srcTr.label = formatUltimateTriggerVi(srcTr);
  }

  const origEf = ultDef.effect && typeof ultDef.effect === 'object' ? ultDef.effect : {};
  const srcEf = { ...origEf };
  const UNCAPS_SCALE = [
    'trueMaxHpDmgPct', 'atkDmgPct', 'drainEnemyCurrHpPct', 'healMaxHpPct',
    'restoreMissingHpPct', 'shieldMaxHpPct', 'lifestealUltPct',
    'atkBuffPct', 'defBuffPct', 'spdBuffPct', 'shieldReflectPct', 'stolenAmpMult',
  ];
  for (const k of UNCAPS_SCALE) {
    if (typeof srcEf[k] === 'number' && srcEf[k] > 0) {
      srcEf[k] = round4(srcEf[k] * 1.10);
    }
  }
  if (typeof srcEf.defDebuffPct === 'number' && srcEf.defDebuffPct > 0) srcEf.defDebuffPct = Math.min(0.75, round4(srcEf.defDebuffPct * 1.10));
  if (typeof srcEf.atkDebuffPct === 'number' && srcEf.atkDebuffPct > 0) srcEf.atkDebuffPct = Math.min(0.75, round4(srcEf.atkDebuffPct * 1.10));
  if (typeof srcEf.enemyDmgDebuffPct === 'number' && srcEf.enemyDmgDebuffPct > 0) srcEf.enemyDmgDebuffPct = Math.min(0.75, round4(srcEf.enemyDmgDebuffPct * 1.10));
  if (typeof srcEf.dmgRedPct === 'number' && srcEf.dmgRedPct > 0) srcEf.dmgRedPct = Math.min(0.75, round4(srcEf.dmgRedPct * 1.10));
  if (typeof srcEf.burnPct === 'number' && srcEf.burnPct > 0) srcEf.burnPct = Math.min(0.25, round4(srcEf.burnPct * 1.10));
  if (typeof srcEf.poisonPct === 'number' && srcEf.poisonPct > 0) srcEf.poisonPct = Math.min(0.25, round4(srcEf.poisonPct * 1.10));
  if (typeof srcEf.bleedPct === 'number' && srcEf.bleedPct > 0) srcEf.bleedPct = Math.min(0.25, round4(srcEf.bleedPct * 1.10));
  if (typeof srcEf.healReductionPct === 'number' && srcEf.healReductionPct > 0) {
    srcEf.healReductionPct = Math.max(origEf.healReductionPct, Math.min(0.90, round4(srcEf.healReductionPct * 1.10)));
  }
  if (typeof srcEf.spdStealPct === 'number' && srcEf.spdStealPct > 0) srcEf.spdStealPct = Math.min(0.50, round4(srcEf.spdStealPct * 1.10));
  if (typeof srcEf.stealAtkDefPct === 'number' && srcEf.stealAtkDefPct > 0) srcEf.stealAtkDefPct = Math.min(0.50, round4(srcEf.stealAtkDefPct * 1.10));
  if (typeof srcEf.stunChance === 'number' && srcEf.stunChance > 0) srcEf.stunChance = Math.min(1, round4(srcEf.stunChance * 1.10));
  if (typeof srcEf.dodgeBuffPct === 'number' && srcEf.dodgeBuffPct > 0) srcEf.dodgeBuffPct = Math.min(0.60, round4(srcEf.dodgeBuffPct * 1.10));
  if (typeof srcEf.trueDmgResistBuffPct === 'number' && srcEf.trueDmgResistBuffPct > 0) srcEf.trueDmgResistBuffPct = Math.min(0.75, round4(srcEf.trueDmgResistBuffPct * 1.10));
  if (srcEf.sustainedAura && typeof srcEf.sustainedAura === 'object') {
    const aura = { ...srcEf.sustainedAura };
    for (const k of ['siphonDotPct', 'shockDotPct', 'judgmentDotPct', 'mistDotPct']) {
      if (typeof aura[k] === 'number' && aura[k] > 0) aura[k] = Math.min(0.22, round4(aura[k] * 1.10));
    }
    if (typeof aura.shieldErodePct === 'number' && aura.shieldErodePct > 0) aura.shieldErodePct = Math.min(0.60, round4(aura.shieldErodePct * 1.10));
    if (typeof aura.spdSlowPct === 'number' && aura.spdSlowPct > 0) aura.spdSlowPct = Math.min(0.45, round4(aura.spdSlowPct * 1.10));
    if (typeof aura.defShieldPerTurnMult === 'number' && aura.defShieldPerTurnMult > 0) aura.defShieldPerTurnMult = round4(aura.defShieldPerTurnMult * 1.10);
    if (typeof aura.healPerTurnPct === 'number' && aura.healPerTurnPct > 0) aura.healPerTurnPct = Math.min(0.25, round4(aura.healPerTurnPct * 1.10));
    srcEf.sustainedAura = aura;
  }

  // Đồng bộ toàn bộ con số đã cường hóa vào mô tả hiển thị (Wiki /info /profile /tienhoa)
  const effectPctPairs = [];
  const collectEffectPair = (oldVal, newVal) => {
    if (typeof oldVal === 'number' && typeof newVal === 'number' && Math.abs(newVal - oldVal) > 1e-9) {
      effectPctPairs.push([fmtUltPct(oldVal), fmtUltPct(newVal)]);
    }
  };
  for (const k of [
    ...UNCAPS_SCALE.filter((x) => x !== 'stolenAmpMult'),
    'defDebuffPct', 'atkDebuffPct', 'enemyDmgDebuffPct', 'dmgRedPct',
    'burnPct', 'poisonPct', 'bleedPct', 'healReductionPct',
    'spdStealPct', 'stealAtkDefPct', 'stunChance', 'dodgeBuffPct', 'trueDmgResistBuffPct',
  ]) {
    collectEffectPair(origEf[k], srcEf[k]);
  }
  if (origEf.sustainedAura && srcEf.sustainedAura) {
    for (const k of ['siphonDotPct', 'shockDotPct', 'judgmentDotPct', 'mistDotPct', 'shieldErodePct', 'spdSlowPct', 'defShieldPerTurnMult', 'healPerTurnPct']) {
      collectEffectPair(origEf.sustainedAura[k], srcEf.sustainedAura[k]);
    }
  }

  const upgradeEffectClause = (clause) => {
    let out = clause;
    if (typeof origEf.stolenAmpMult === 'number' && typeof srcEf.stolenAmpMult === 'number' && srcEf.stolenAmpMult !== origEf.stolenAmpMult) {
      const oldAmp = fmtUltPct(origEf.stolenAmpMult - 1);
      const newAmp = fmtUltPct(srcEf.stolenAmpMult - 1);
      out = out.replace(new RegExp(`(\\+)${escapeRegExpStr(oldAmp)}(\\s*uy lực)`, 'gi'), `$1${newAmp}$2`);
    }
    return replacePctPairsSinglePass(out, effectPctPairs);
  };

  const upgradeTriggerClause = (clause) => {
    let out = clause;
    const trPctPairs = [];
    for (const k of ['pctMaxHp', 'healPctMaxHp', 'shieldAbsorbPct', 'defShredPct', 'enemyHpLt', 'enemyHpBelow']) {
      if (typeof origTr[k] === 'number' && typeof srcTr[k] === 'number' && Math.abs(srcTr[k] - origTr[k]) > 1e-9) {
        trPctPairs.push([fmtUltPct(origTr[k]), fmtUltPct(srcTr[k])]);
      }
    }
    out = replacePctPairsSinglePass(out, trPctPairs);
    const intPairs = [];
    for (const k of ['crits', 'stacks', 'count', 'turns', 'dodges', 'shields', 'cleanses', 'hits', 'counters']) {
      if (typeof origTr[k] === 'number' && typeof srcTr[k] === 'number' && origTr[k] !== srcTr[k]) {
        intPairs.push([String(origTr[k]), String(srcTr[k])]);
      }
    }
    if (intPairs.length > 0) {
      const dedupInt = new Map(intPairs);
      const pat = new RegExp(`(?<![\\d.%])(${[...dedupInt.keys()].sort((a, b) => b.length - a.length).join('|')})(?![\\d.%])`, 'g');
      out = out.replace(pat, (m) => dedupInt.get(m) ?? m);
    }
    return out;
  };

  let upgradedDesc = String(ultDef.desc || '');
  const arrowIdx = upgradedDesc.indexOf('→');
  if (arrowIdx >= 0) {
    const pre = upgradedDesc.slice(0, arrowIdx);
    const post = upgradedDesc.slice(arrowIdx + 1);
    upgradedDesc = `${upgradeTriggerClause(pre)}→${upgradeEffectClause(post)}`;
  } else {
    upgradedDesc = upgradeEffectClause(upgradedDesc);
  }

  const hasCd = /\bCD\s*\d+\b/i.test(upgradedDesc);
  const baseDesc = hasCd
    ? upgradedDesc.replace(/\bCD\s*\d+\b/gi, `CD ${nextCd}`)
    : `${upgradedDesc} (CD ${nextCd})`;
  const nextDesc = `[Hồn Nguyên] ${baseDesc}`;

  return {
    ...ultDef,
    hon_nguyen_upgraded: true,
    name: `${ultDef.name} (Hồn Nguyên)`,
    cooldownTurns: nextCd,
    trigger: srcTr,
    effect: srcEf,
    desc: nextDesc,
  };
}

const V17_KEMO_HN_SPECS = [
  {
    pet_type: 'hong_mong_cuu_vy_tien',
    hon_nguyen_name: 'Cửu Vĩ - Hồng Mông Đạo Tổ Nữ',
    element: 'Hỗn Độn',
    stat_mult: { atk: 1.48, def: 1.44, spd: 1.46 },
  },
  {
    pet_type: 'huyet_nguyet_thien_lang_nu',
    hon_nguyen_name: 'Huyết Nguyệt - Diệt Thế Ma Đế Nữ',
    element: 'Ám',
    stat_mult: { atk: 1.47, def: 1.42, spd: 1.47 },
  },
  {
    pet_type: 'xich_diem_phuong_hoang_co',
    hon_nguyen_name: 'Niết Bàn - Tẫn Diệm Phượng Hoàng Đế',
    element: 'Hỏa',
    stat_mult: { atk: 1.47, def: 1.43, spd: 1.45 },
  },
  {
    pet_type: 'bach_de_kiem_ho_quan',
    hon_nguyen_name: 'Bạch Đế - Tru Thần Kiếm Tôn',
    element: 'Kim',
    stat_mult: { atk: 1.48, def: 1.42, spd: 1.46 },
  },
  {
    pet_type: 'thuong_hai_long_nu',
    hon_nguyen_name: 'Thương Hải - Thái Sơ Long Đế Nữ',
    element: 'Thủy',
    stat_mult: { atk: 1.44, def: 1.46, spd: 1.44 },
  },
  {
    pet_type: 'tu_tieu_loi_ho_quan',
    hon_nguyen_name: 'Tử Tiêu - Cửu Thiên Lôi Đế Quân',
    element: 'Lôi',
    stat_mult: { atk: 1.46, def: 1.42, spd: 1.48 },
  },
  {
    pet_type: 'van_hoa_linh_loc_co',
    hon_nguyen_name: 'Thế Giới Thụ - Vạn Sinh Thánh Lộc Nữ',
    element: 'Mộc',
    stat_mult: { atk: 1.43, def: 1.45, spd: 1.45 },
  },
  {
    pet_type: 'thai_am_ngoc_tho_tien',
    hon_nguyen_name: 'Thái Âm - Thực Nguyệt Thời Không Nữ Đế',
    element: 'Quang',
    stat_mult: { atk: 1.44, def: 1.43, spd: 1.48 },
  },
  {
    pet_type: 'tinh_ha_nguyet_mieu_co',
    hon_nguyen_name: 'Tinh Hà - Hư Vô Kính Đế Cơ',
    element: 'Hư Không',
    stat_mult: { atk: 1.45, def: 1.43, spd: 1.47 },
  },
  {
    pet_type: 'hoang_thien_ky_lan_quan',
    hon_nguyen_name: 'Hoàng Thiên - Trấn Thế Kỳ Lân Đế',
    element: 'Thổ',
    stat_mult: { atk: 1.42, def: 1.48, spd: 1.42 },
  },
];

export const V20_HON_NGUYEN_EVOLUTIONS = {
  ...Object.fromEntries([
    ...V17_KEMO_HN_SPECS.map((h) => [
      h.pet_type,
      {
        base_pet_type: h.pet_type,
        hon_nguyen_name: h.hon_nguyen_name,
        element: h.element,
        hn_image_file: `pets/${h.pet_type}_hn.webp`,
        hn_emoji_key: `${h.pet_type}_hn`,
        stat_mult: h.stat_mult,
        hp_mult: 1.28,
        min_level: 100,
        min_star: 10,
        min_bond_tier: 9,
      },
    ]),
    ...KEMO_SPECS.map((s) => [
      s.pet_type,
      {
        base_pet_type: s.pet_type,
        hon_nguyen_name: s.hnName,
        element: s.element,
        hn_image_file: `pets/${s.pet_type}_hn.webp`,
        hn_emoji_key: `${s.pet_type}_hn`,
        stat_mult: s.hn_mult,
        hp_mult: 1.28,
        min_level: 100,
        min_star: 10,
        min_bond_tier: 9,
      },
    ]),
  ]),
  ...V26_HON_NGUYEN_EVOLUTIONS,
  ...V27_HON_NGUYEN_EVOLUTIONS,
  ...V30_GEN2_HON_NGUYEN,
  ...V30_VAMPIRE_HON_NGUYEN,
};

export const FUYUMI_HON_NGUYEN_EVOLUTION = {
  base_pet_type: 'cuu_vi_hong_ho',
  hon_nguyen_name: '« Hồng - Nguyên Sơ Thánh Nữ »',
  element: 'Hỗn Độn',
  hn_image_file: 'pets/cuu_vi_hong_ho_hon_nguyen.webp',
  hn_emoji_key: 'cuu_vi_hong_ho_hn',
  stat_mult: { atk: 1.48, def: 1.48, spd: 1.48 },
  hp_mult: 1.28,
  min_level: 99,
  min_star: 10,
  min_bond_tier: 9,
  is_exclusive_fuyumi: true,
};

export const ALL_V20_HON_NGUYEN_BY_PET = {
  ...V20_HON_NGUYEN_EVOLUTIONS,
  [FUYUMI_HON_NGUYEN_EVOLUTION.base_pet_type]: FUYUMI_HON_NGUYEN_EVOLUTION,
};

// =========================================================================
// 7. 3 ĐÁ & MẢNH TIẾN HÓA VER 2.0
// =========================================================================
export const V20_STONES = [
  {
    item_id: 'hon_nguyen_dao_tinh',
    name: 'Hồn Nguyên Đạo Tinh',
    category: 'consumable',
    price: 0,
    price_tt: 280,
    cooldown_days: 14,
    max_stack: 20,
    icon: em('hon_nguyen_dao_tinh', em('su_tier_honnguyen')),
    file: 'shop/hon_nguyen_dao_tinh.webp',
    description: 'Đá Chí Bảo để đột phá 54 Thú Nhân, Tinh Linh & Thiên Thần Chân Thần lên cảnh giới Tối Thượng Hồn Nguyên (/tienhoa). Rơi tại Bí Cảnh Tầng 12 (giết >= 3 Mini-Boss, 0.2%–0.5%, bảo hiểm 36 lượt), Tháp Tầng 500 & Shop Đặc Biệt (280 TT, 14 ngày/lần).',
  },
  {
    item_id: 'chan_than_binh_tinh',
    name: 'Chân Thần Binh Tinh',
    category: 'consumable',
    price: 0,
    price_tt: 0,
    max_stack: 99,
    icon: em('chan_than_binh_tinh', em('evo_crystal')),
    file: 'shop/chan_than_binh_tinh.webp',
    description: 'Tinh thể rèn luyện nâng cấp Pháp Bảo Độc Nhất (Vũ Khí & Bảo Ngọc) lên Pháp Bảo Chân Thần (/tienhoa, phí 20.000 LT). Ghép từ 3 Mảnh Chân Thần Binh Tinh + 1 Pháp Bảo Thần Thoại thường + 8.000 LT.',
  },
  {
    item_id: 'chan_than_binh_manh',
    name: 'Mảnh Chân Thần Binh Tinh',
    category: 'consumable',
    price: 0,
    price_tt: 14,
    weekly_limit: 5,
    max_stack: 200,
    icon: em('chan_than_binh_manh', em('chaos_essence_shard')),
    file: 'shop/chan_than_binh_manh.webp',
    description: 'Mảnh nguyên liệu dùng để rèn Chân Thần Binh Tinh (3 Mảnh + 1 Pháp Bảo Thần Thoại thường + 8.000 LT = 1 Chân Thần Binh Tinh). Rơi tại Bí Cảnh Tầng 8-12 & Shop Đặc Biệt.',
  },
];

export function buildV20SpecialConsumables() {
  return V20_STONES.map((s) => ({
    ...s,
    icon: em(s.item_id, s.icon),
    emoji_key: s.item_id,
  }));
}
