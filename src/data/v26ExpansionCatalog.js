/**
 * src/data/v26ExpansionCatalog.js
 * Hệ Sinh Thái Mở Rộng SuMi Ver 2.6 (Task 2.1 — 30 Pháp Bảo Mới + 30 Tiến Hóa Chân Thần Mới):
 * - 30 Pháp Bảo Mới (5 Vũ Khí Thần Thoại + 5 Vũ Khí Tối Thượng + 5 Bảo Ngọc Thần Thoại + 5 Bảo Ngọc Tối Thượng + 5 Chiến Hồn Thần Thoại + 5 Chiến Hồn Tối Thượng)
 * - 5 Vũ Khí Chân Thần Mới (weapon_v25_u_1..5 -> V26_NEW_WEAPON_EVOLUTIONS & V26_EVOLVED_NEW_WEAPON_HAX)
 * - 25 Bảo Ngọc Chân Thần (20 Ngọc Độc Nhất cũ gem_mythic_1..3, gem_unique_1..17 + 5 Ngọc Độc Nhất mới gem_v25_u_1..5 -> V26_GEM_EVOLUTIONS & V26_EVOLVED_GEM_HAX)
 *
 * Quy tắc:
 * - ID, name_vi, element, rarity, target_asset_path khớp 1:1 với Pack 3 Art Prompt JSON.
 * - Tuyệt đối KHÔNG dùng Unicode pictograph emoji.
 * - Mọi khóa HAX tuân thủ trần xuyên Ver 2.5 (DEF Pierce 0.45/0.52/0.58; Shield Pierce 0.40/0.46/0.52)
 *   và 100% được tiêu thụ tại battleEngine (1v1 & 3v3).
 */

// =========================================================================
// 1A. 5 VŨ KHÍ THẦN THOẠI MỚI (weapon_v25_m_1..5)
// =========================================================================
const V26_MYTHIC_WEAPON_SPECS = [
  {
    id: 'weapon_v25_m_1',
    name: '« Hỗn Nguyên Khai Phách Chiến Kích »',
    el: 'Hỗn Độn',
    atk: 716, def: 132, spd: 298, crit: 18,
    hax_skill: 'Hỗn Nguyên Khai Phách',
    hax_description: 'Xuyên 44% DEF & đòn đánh gây thêm 14% ATK sát thương chuẩn.',
    hax: { defPiercePct: 0.44, bonusTrueAtkPct: 0.14 },
  },
  {
    id: 'weapon_v25_m_2',
    name: '« Bất Diệt Thanh Mộc Linh Kiếm »',
    el: 'Mộc',
    atk: 682, def: 196, spd: 288, crit: 15,
    hax_skill: 'Thanh Mộc Bất Diệt Kiếm',
    hax_description: 'Mỗi hiệp hồi 6% MaxHP, mỗi 2 hiệp thanh tẩy 1 debuff & +18% Hiệu quả Hồi Máu.',
    hax: { turnHealInterval: 1, turnHealPct: 0.06, turnCleanseInterval: 2, healBonusPct: 0.18 },
  },
  {
    id: 'weapon_v25_m_3',
    name: '« Cửu Châu Trấn Địa Thần Chùy »',
    el: 'Thổ',
    atk: 676, def: 284, spd: 256, crit: 13,
    hax_skill: 'Cửu Châu Trấn Nhạc Chùy',
    hax_description: 'Chuyển 28% DEF thành ATK, tăng 1.9x ST lên Khiên & 24% Choáng khi tấn công.',
    hax: { defToAtkPct: 0.28, shieldDamageMult: 1.9, ccProc: { chance: 0.24, kind: 'stun', skill: 'Cửu Châu Trấn Nhạc Chùy' } },
  },
  {
    id: 'weapon_v25_m_4',
    name: '« Thương Khung Phạt Ma Lôi Thương »',
    el: 'Lôi',
    atk: 702, def: 118, spd: 326, crit: 18,
    hax_skill: 'Thương Khung Lôi Phạt',
    hax_description: '30% tung đòn phụ 65% ATK xuyên 38% Khiên & tăng +18% SPD trong 2 hiệp đầu.',
    hax: { extraStrike: { chance: 0.30, atkRatio: 0.65, shieldPierce: 0.38, label: 'Thương Khung Lôi Phạt' }, earlySpdBonusPct: 0.18, earlySpdBonusTurns: 2 },
  },
  {
    id: 'weapon_v25_m_5',
    name: '« Phạn Thiên Tịnh Quang Thánh Kiếm »',
    el: 'Quang',
    atk: 688, def: 186, spd: 294, crit: 16,
    hax_skill: 'Phạn Thiên Tịnh Quang',
    hax_description: 'Mỗi 2 hiệp xóa 1 buff địch, xuyên 38% Khiên & +16% Chính Xác bản thân.',
    hax: { stripEnemyBuffInterval: 2, shieldPiercePct: 0.38, flatAccuracyBonus: 0.16 },
  },
];

// =========================================================================
// 1B. 5 VŨ KHÍ TỐI THƯỢNG MỚI (weapon_v25_u_1..5) + CHÂN THẦN EVO
// =========================================================================
const V26_UNIQUE_WEAPON_SPECS = [
  {
    id: 'weapon_v25_u_1',
    name: '« Vạn Kiếp Hồng Mông Tuyệt Đao »',
    el: 'Hỗn Độn',
    atk: 874, def: 175, spd: 348, crit: 20,
    hax_skill: 'Vạn Kiếp Hồng Mông Trảm',
    hax_description: 'Xuyên 50% DEF, xuyên 44% Khiên & chuyển 16% ST gây ra thành Khiên.',
    hax: { defPiercePct: 0.50, shieldPiercePct: 0.44, dmgDealtToShieldPct: 0.16 },
    evo: {
      evolved_name: '« Chân Thần • Vạn Kiếp Hồng Mông Tuyệt Đao »',
      stat_mult: { atk: 1.30, def: 1.30, spd: 1.24, hp: 1.00 },
      hax_skill: 'Hồng Mông Vạn Kiếp Tuyệt Đao Quyết',
      hax_description: 'Xuyên 58% DEF, xuyên 52% Khiên, chuyển 22% ST thành Khiên & bạo kích gây thêm 16% ATK ST chuẩn.',
      evoHax: { defPiercePct: 0.58, shieldPiercePct: 0.52, dmgDealtToShieldPct: 0.22, critBonusTrueAtkPct: 0.16 },
    },
  },
  {
    id: 'weapon_v25_u_2',
    name: '« Cửu Thiên Canh Kim Phá Đạo Kiếm »',
    el: 'Kim',
    atk: 876, def: 158, spd: 352, crit: 20,
    hax_skill: 'Canh Kim Phá Đạo Kiếm',
    hax_description: 'Xuyên 52% DEF, tăng +22% ST Bạo Kích & bạo kích xuyên 44% Khiên.',
    hax: { defPiercePct: 0.52, critDmgBonusPct: 0.22, critShieldPiercePct: 0.44 },
    evo: {
      evolved_name: '« Chân Thần • Cửu Thiên Canh Kim Phá Đạo Kiếm »',
      stat_mult: { atk: 1.30, def: 1.28, spd: 1.24, hp: 1.00 },
      hax_skill: 'Cửu Thiên Canh Kim Tuyệt Đạo',
      hax_description: 'Xuyên 58% DEF, xuyên 50% Khiên, +30% ST Bạo Kích & bỏ qua 26% Giảm ST địch.',
      evoHax: { defPiercePct: 0.58, shieldPiercePct: 0.50, critDmgBonusPct: 0.30, ignoreEnemyDmgRedPct: 0.26 },
    },
  },
  {
    id: 'weapon_v25_u_3',
    name: '« Huyền Minh Phúc Hải Hàn Long Thương »',
    el: 'Thủy',
    atk: 864, def: 218, spd: 340, crit: 18,
    hax_skill: 'Huyền Minh Phúc Hải Long',
    hax_description: '30% Đóng Băng địch, vào trận giảm 22% SPD địch & xuyên 42% Khiên.',
    hax: { ccProc: { chance: 0.30, kind: 'freeze', skill: 'Huyền Minh Phúc Hải Long' }, startSpdDebuffPct: 0.22, shieldPiercePct: 0.42 },
    evo: {
      evolved_name: '« Chân Thần • Huyền Minh Phúc Hải Hàn Long Thương »',
      stat_mult: { atk: 1.29, def: 1.32, spd: 1.23, hp: 1.00 },
      hax_skill: 'Huyền Minh Hàn Long Phá Hải',
      hax_description: '36% Đóng Băng địch, vào trận giảm 28% SPD, xuyên 50% Khiên & giảm 38% Hồi Máu địch.',
      evoHax: { ccProc: { chance: 0.36, kind: 'freeze', skill: 'Huyền Minh Hàn Long Phá Hải' }, startSpdDebuffPct: 0.28, shieldPiercePct: 0.50, enemyHealRedPct: 0.38 },
    },
  },
  {
    id: 'weapon_v25_u_4',
    name: '« Phần Thiên Cửu Diễm Chúc Long Kích »',
    el: 'Hỏa',
    atk: 878, def: 162, spd: 344, crit: 19,
    hax_skill: 'Cửu Diễm Chúc Long Phần',
    hax_description: 'Xuyên 48% DEF, Thiêu Đốt 6.5% MaxHP (bị Khiên chặn) & +24% ST lên mục tiêu có Khiên.',
    hax: { defPiercePct: 0.48, burnOnHitPct: 0.065, burnIgnoresShield: false, antiShieldDmgBonusPct: 0.24 },
    evo: {
      evolved_name: '« Chân Thần • Phần Thiên Cửu Diễm Chúc Long Kích »',
      stat_mult: { atk: 1.30, def: 1.28, spd: 1.23, hp: 1.00 },
      hax_skill: 'Chúc Long Cửu Diễm Diệt Thế',
      hax_description: 'Xuyên 56% DEF, Thiêu Đốt 8.5% MaxHP (bị Khiên chặn), +32% ST lên Khiên & bỏ qua 28% Giảm ST địch.',
      evoHax: { defPiercePct: 0.56, burnOnHitPct: 0.085, burnIgnoresShield: false, antiShieldDmgBonusPct: 0.32, ignoreEnemyDmgRedPct: 0.28 },
    },
  },
  {
    id: 'weapon_v25_u_5',
    name: '« Vĩnh Tịch U Đô Đoạn Mệnh Liêm »',
    el: 'Ám',
    atk: 874, def: 156, spd: 348, crit: 19,
    hax_skill: 'U Đô Đoạn Mệnh Trảm',
    hax_description: 'Hút 24% ST, giảm 48% Hồi Máu địch & kết liễu mục tiêu < 21% HP (38%).',
    hax: { lifestealPct: 0.24, enemyHealRedPct: 0.48, executeHpPct: 0.21, executeChance: 0.38 },
    evo: {
      evolved_name: '« Chân Thần • Vĩnh Tịch U Đô Đoạn Mệnh Liêm »',
      stat_mult: { atk: 1.30, def: 1.28, spd: 1.24, hp: 1.00 },
      hax_skill: 'Vĩnh Tịch U Đô Tuyệt Mệnh',
      hax_description: 'Hút 30% ST, giảm 60% Hồi Máu địch, kết liễu < 25% HP (44%) & xuyên 52% DEF.',
      evoHax: { lifestealPct: 0.30, enemyHealRedPct: 0.60, executeHpPct: 0.25, executeChance: 0.44, defPiercePct: 0.52 },
    },
  },
];

// =========================================================================
// 1C. 5 BẢO NGỌC THẦN THOẠI MỚI (gem_v25_m_1..5)
// =========================================================================
const V26_MYTHIC_GEM_SPECS = [
  {
    id: 'gem_v25_m_1',
    name: '« Thái Sơ Vô Cực Huyền Châu »',
    el: 'Hỗn Độn',
    atk: 150, def: 765, spd: 180, hp: 5100,
    hax_skill: 'Thái Sơ Huyền Thuẫn',
    hax_description: 'Vào trận tạo Khiên 72% MaxHP & +22% Kháng Sát Thương Chuẩn.',
    hax: { startShieldPct: 0.72, trueDmgResistPct: 0.22 },
  },
  {
    id: 'gem_v25_m_2',
    name: '« Kiến Mộc Sinh Cơ Bích Ngọc »',
    el: 'Mộc',
    atk: 130, def: 755, spd: 185, hp: 5150,
    hax_skill: 'Kiến Mộc Sinh Cơ',
    hax_description: 'Mỗi hiệp hồi 10% MaxHP, +42% Kháng DoT & Khiên kháng 45% sát thương DoT.',
    hax: { turnHealInterval: 1, turnHealPct: 0.10, dotResistPct: 0.42, dotShieldResistPct: 0.45 },
  },
  {
    id: 'gem_v25_m_3',
    name: '« Côn Lôn Hậu Thổ Thần Bích »',
    el: 'Thổ',
    atk: 135, def: 775, spd: 165, hp: 5200,
    hax_skill: 'Côn Lôn Hậu Thổ Bích',
    hax_description: 'Vào trận tạo Khiên 80% MaxHP, giảm 38% ST Bạo Kích & Khiên giảm 36% ST Vật Lý.',
    hax: { startShieldPct: 0.80, critDmgRedPct: 0.38, shieldMitigateType: 'phys', shieldMitigatePct: 0.36 },
  },
  {
    id: 'gem_v25_m_4',
    name: '« Cửu Kiếp Thiên Lôi Đạo Châu »',
    el: 'Lôi',
    atk: 155, def: 750, spd: 195, hp: 4950,
    hax_skill: 'Cửu Kiếp Lôi Giáp',
    hax_description: 'Vào trận tạo Khiên 68% MaxHP, 25% phản Choáng kẻ tấn công & +55% Kháng Khống Chế.',
    hax: { startShieldPct: 0.68, reflectStunChance: 0.25, ccResistPct: 0.55 },
  },
  {
    id: 'gem_v25_m_5',
    name: '« Nhật Nguyệt Minh Vương Thánh Châu »',
    el: 'Quang',
    atk: 145, def: 760, spd: 185, hp: 5050,
    hax_skill: 'Nhật Nguyệt Tịnh Tâm',
    hax_description: 'Giảm 24% ST nhận vào, mỗi 2 hiệp thanh tẩy 1 debuff & +28% Kháng Hiệu Ứng Bạo.',
    hax: { dmgRedPct: 0.24, turnCleanseInterval: 2, critResistPct: 0.28 },
  },
];

// =========================================================================
// 1D. 5 BẢO NGỌC TỐI THƯỢNG MỚI (gem_v25_u_1..5)
// =========================================================================
const V26_UNIQUE_GEM_SPECS = [
  {
    id: 'gem_v25_u_1',
    name: '« Bất Lão Thế Giới Thụ Tâm Ngọc »',
    el: 'Mộc',
    atk: 175, def: 815, spd: 205, hp: 5450,
    hax_skill: 'Thế Giới Thụ Tâm Mạch',
    hax_description: 'Hồi 13% MaxHP & thanh tẩy 1 debuff mỗi hiệp, +45% Kháng DoT, Khiên kháng 55% DoT & +22% Hiệu quả Hồi.',
    hax: { turnHealInterval: 1, turnHealPct: 0.13, turnCleanse: 1, dotResistPct: 0.45, dotShieldResistPct: 0.55, healBonusPct: 0.22 },
  },
  {
    id: 'gem_v25_u_2',
    name: '« Huyền Hoàng Trấn Thế Sơn Hà Kính »',
    el: 'Thổ',
    atk: 180, def: 835, spd: 185, hp: 5500,
    hax_skill: 'Huyền Hoàng Sơn Hà Bích',
    hax_description: 'Vào trận tạo Khiên 100% MaxHP, giảm 26% ST nhận, Khiên giảm 44% ST Vật Lý & chặn kết liễu tức thì (1 lần).',
    hax: { startShieldPct: 1.00, dmgRedPct: 0.26, shieldMitigateType: 'phys', shieldMitigatePct: 0.44, executeBlock: true },
  },
  {
    id: 'gem_v25_u_3',
    name: '« Tử Tiêu Lôi Trì Phạt Thần Ấn »',
    el: 'Lôi',
    atk: 200, def: 795, spd: 235, hp: 5250,
    hax_skill: 'Tử Tiêu Lôi Trì Hộ',
    hax_description: 'Vào trận tạo Khiên 85% MaxHP, 30% phản Choáng, +20% ATK khi còn Khiên & Khiên giảm 42% ST Kỹ Năng.',
    hax: { startShieldPct: 0.85, reflectStunChance: 0.30, shieldActiveAtkBonusPct: 0.20, shieldMitigateType: 'skill', shieldMitigatePct: 0.42 },
  },
  {
    id: 'gem_v25_u_4',
    name: '« Cửu U Thệ Uyên Hồn Đăng Châu »',
    el: 'Ám',
    atk: 205, def: 790, spd: 215, hp: 5300,
    hax_skill: 'Thệ Uyên Hồn Đăng',
    hax_description: 'Hấp thụ 34% ST thành Khiên, phản Thiêu Đốt 8% HP & hồi sinh 1 lần với 52% HP + 32% Khiên.',
    hax: { absorbDmgAsShieldPct: 0.34, reflectBurnPct: 0.08, reviveHpPct: 0.52, reviveShieldPct: 0.32 },
  },
  {
    id: 'gem_v25_u_5',
    name: '« Vạn Giới Thời Không Tinh La Bàn »',
    el: 'Hư Không',
    atk: 190, def: 805, spd: 240, hp: 5350,
    hax_skill: 'Thời Không Tinh La Bàn',
    hax_description: '+22% Né tránh, 32% phản ngược debuff, +30% Kháng ST Chuẩn & đầu trận tạo Khiên 80% MaxHP.',
    hax: { dodgePct: 0.22, debuffReflectChance: 0.32, trueDmgResistPct: 0.30, startShieldPct: 0.80 },
  },
];

// =========================================================================
// 1E. 5 CHIẾN HỒN THẦN THOẠI MỚI (soul_v25_m_1..5)
// =========================================================================
const V26_MYTHIC_SOUL_SPECS = [
  {
    id: 'soul_v25_m_1',
    name: '« Thái Sơ Hỗn Độn Cự Thú Hồn »',
    el: 'Hỗn Độn',
    atk: 452, def: 385, spd: 325, crit: 14,
    hax_skill: 'Hỗn Độn Cự Thú Chiến Hồn',
    hax_description: 'Mỗi đòn đánh cộng +6% ATK (tối đa 5 tầng) & xuyên 42% DEF.',
    hax: { atkStackPct: 0.06, atkStackMax: 5, defPiercePct: 0.42 },
  },
  {
    id: 'soul_v25_m_2',
    name: '« Thanh Mộc Thần Lộ Tiên Lộc Hồn »',
    el: 'Mộc',
    atk: 428, def: 392, spd: 332, crit: 11,
    hax_skill: 'Thần Lộ Tiên Lộc Hồn',
    hax_description: 'Mỗi hiệp hồi 8% MaxHP, mỗi 2 hiệp thanh tẩy 1 debuff & +18% Hiệu quả Hồi Máu.',
    hax: { turnHealInterval: 1, turnHealPct: 0.08, turnCleanseInterval: 2, healBonusPct: 0.18 },
  },
  {
    id: 'soul_v25_m_3',
    name: '« Huyền Hoàng Trấn Nhạc Thạch Sư Hồn »',
    el: 'Thổ',
    atk: 430, def: 405, spd: 312, crit: 11,
    hax_skill: 'Trấn Nhạc Thạch Sư Hồn',
    hax_description: 'Giảm 22% ST nhận vào, phản 36% ST & chuyển 22% DEF thành ATK.',
    hax: { dmgRedPct: 0.22, reflectPct: 0.36, defToAtkPct: 0.22 },
  },
  {
    id: 'soul_v25_m_4',
    name: '« Tử Tiêu Lôi Dực Thiên Ưng Hồn »',
    el: 'Lôi',
    atk: 446, def: 368, spd: 348, crit: 15,
    hax_skill: 'Lôi Dực Thiên Ưng Hồn',
    hax_description: 'Đầu trận cướp 26% SPD địch & 25% Choáng kẻ địch khi tấn công.',
    hax: { startSpdStealPct: 0.26, ccProc: { chance: 0.25, kind: 'stun', skill: 'Lôi Dực Thiên Ưng Hồn' } },
  },
  {
    id: 'soul_v25_m_5',
    name: '« Bạch Trạch Thánh Quang Thần Thú Hồn »',
    el: 'Quang',
    atk: 438, def: 390, spd: 328, crit: 12,
    hax_skill: 'Bạch Trạch Thánh Quang',
    hax_description: 'Miễn nhiễm Khống Chế cơ bản, đầu trận tạo Khiên 58% MaxHP & +26% Kháng Hiệu Ứng Bạo.',
    hax: { ccImmuneBasic: true, startShieldPct: 0.58, critResistPct: 0.26 },
  },
];

// =========================================================================
// 1F. 5 CHIẾN HỒN TỐI THƯỢNG MỚI (soul_v25_u_1..5)
// =========================================================================
const V26_UNIQUE_SOUL_SPECS = [
  {
    id: 'soul_v25_u_1',
    name: '« Cửu Thiên Hỗn Nguyên Tổ Hoàng Hồn »',
    el: 'Hỗn Độn',
    atk: 486, def: 410, spd: 362, crit: 18,
    hax_skill: 'Hỗn Nguyên Tổ Hoàng Uy',
    hax_description: 'Mỗi đòn cộng +7% ATK (tối đa 5 tầng), xuyên 50% DEF & xuyên 44% Khiên.',
    hax: { atkStackPct: 0.07, atkStackMax: 5, defPiercePct: 0.50, shieldPiercePct: 0.44 },
  },
  {
    id: 'soul_v25_u_2',
    name: '« Bạch Đế Canh Kim Kiếm Thánh Hồn »',
    el: 'Kim',
    atk: 490, def: 395, spd: 366, crit: 18,
    hax_skill: 'Bạch Đế Kiếm Thánh Ý',
    hax_description: 'Mỗi 2 hiệp tung Kiếm Khí 82% ATK xuyên 50% DEF / 44% Khiên & +14% Bạo Kích thẳng.',
    hax: { every2TurnStrike: { atkRatio: 0.82, defPierce: 0.50, shieldPierce: 0.44, label: 'Bạch Đế Kiếm Thánh Ý' }, flatCritPct: 0.14 },
  },
  {
    id: 'soul_v25_u_3',
    name: '« Bắc Hải Côn Bằng Phúc Hải Hồn »',
    el: 'Thủy',
    atk: 476, def: 412, spd: 364, crit: 16,
    hax_skill: 'Côn Bằng Phúc Hải Dực',
    hax_description: 'Đầu trận cướp 32% SPD địch, 28% Đóng Băng mục tiêu & +18% Né tránh.',
    hax: { startSpdStealPct: 0.32, ccProc: { chance: 0.28, kind: 'freeze', skill: 'Côn Bằng Phúc Hải Dực' }, dodgePct: 0.18 },
  },
  {
    id: 'soul_v25_u_4',
    name: '« Thái Cổ Phần Thiên Kim Ô Đế Hồn »',
    el: 'Hỏa',
    atk: 488, def: 398, spd: 356, crit: 17,
    hax_skill: 'Kim Ô Phần Thiên Hồn',
    hax_description: 'Hồi sinh 1 lần với 56% HP, Thiêu Đốt 8.5% MaxHP (bị Khiên chặn) & +26% ST lên mục tiêu có Khiên.',
    hax: { reviveHpPct: 0.56, burnOnHitPct: 0.085, burnIgnoresShield: false, antiShieldDmgBonusPct: 0.26 },
  },
  {
    id: 'soul_v25_u_5',
    name: '« Vạn Giới Tinh Khung Du Long Hồn »',
    el: 'Hư Không',
    atk: 482, def: 406, spd: 370, crit: 17,
    hax_skill: 'Tinh Khung Du Long Đạo',
    hax_description: 'Kích hoạt Song Hiệp 1 lần/trận, +20% Né tránh & né đòn phản kích 75% ATK xuyên 48% DEF.',
    hax: { doubleTurnOnce: true, dodgePct: 0.20, dodgeCounterAtkRatio: 0.75, dodgeCounterDefPierce: 0.48, dodgeCounterLabel: 'Tinh Khung Du Long Đạo' },
  },
];

function buildEquipEntry(spec, itemType, isUnique) {
  return {
    item_id: spec.id,
    item_name: spec.name,
    item_type: itemType,
    rarity: isUnique ? 'Tối Thượng' : 'Thần Thoại',
    rarity_key: 'mythic',
    element: spec.el,
    bonus_atk: Number(spec.atk || 0),
    bonus_def: Number(spec.def || 0),
    bonus_spd: Number(spec.spd || 0),
    bonus_hp: Number(spec.hp || 0),
    bonus_crit: Number(spec.crit || 0),
    hax_skill: spec.hax_skill,
    hax_description: spec.hax_description,
    drop_rate: 0.6,
    is_unique: Boolean(isUnique),
    file: `items/${spec.id}.webp`,
    emoji_key: spec.id,
  };
}

export const V26_MYTHIC_WEAPONS = V26_MYTHIC_WEAPON_SPECS.map((s) => buildEquipEntry(s, 'weapon', false));
export const V26_UNIQUE_WEAPONS = V26_UNIQUE_WEAPON_SPECS.map((s) => buildEquipEntry(s, 'weapon', true));
export const V26_MYTHIC_GEMS = V26_MYTHIC_GEM_SPECS.map((s) => buildEquipEntry(s, 'gem', false));
export const V26_UNIQUE_GEMS = V26_UNIQUE_GEM_SPECS.map((s) => buildEquipEntry(s, 'gem', true));
export const V26_MYTHIC_SOULS = V26_MYTHIC_SOUL_SPECS.map((s) => buildEquipEntry(s, 'soul', false));
export const V26_UNIQUE_SOULS = V26_UNIQUE_SOUL_SPECS.map((s) => buildEquipEntry(s, 'soul', true));

export const V26_NEW_EQUIPMENT = [
  ...V26_MYTHIC_WEAPONS,
  ...V26_UNIQUE_WEAPONS,
  ...V26_MYTHIC_GEMS,
  ...V26_UNIQUE_GEMS,
  ...V26_MYTHIC_SOULS,
  ...V26_UNIQUE_SOULS,
];

export const V26_EQUIP_HAX = Object.fromEntries([
  ...V26_MYTHIC_WEAPON_SPECS,
  ...V26_UNIQUE_WEAPON_SPECS,
  ...V26_MYTHIC_GEM_SPECS,
  ...V26_UNIQUE_GEM_SPECS,
  ...V26_MYTHIC_SOUL_SPECS,
  ...V26_UNIQUE_SOUL_SPECS,
].map((s) => [s.id, { label: s.hax_skill, ...s.hax }]));

// =========================================================================
// 2. 5 VŨ KHÍ CHÂN THẦN MỚI (weapon_v25_u_1..5)
// =========================================================================
export const V26_NEW_WEAPON_EVOLUTIONS = Object.fromEntries(
  V26_UNIQUE_WEAPON_SPECS.map((w) => [
    w.id,
    {
      base_item_id: w.id,
      item_type: 'weapon',
      evolved_name: w.evo.evolved_name,
      evo_image_file: `items/${w.id}_evo.webp`,
      evo_file: `items/${w.id}_evo.webp`,
      evo_emoji_key: `${w.id}_evo`,
      stat_mult: w.evo.stat_mult,
      hax_skill: w.evo.hax_skill,
      hax_description: w.evo.hax_description,
      evo_hax_skill: w.evo.hax_skill,
      evo_hax_description: w.evo.hax_description,
    },
  ]),
);

export const V26_EVOLVED_NEW_WEAPON_HAX = Object.fromEntries(
  V26_UNIQUE_WEAPON_SPECS.map((w) => [
    w.id,
    { label: w.evo.hax_skill, ...w.evo.evoHax },
  ]),
);

// =========================================================================
// 3. 25 BẢO NGỌC CHÂN THẦN (20 CŨ gem_mythic_1..3, gem_unique_1..17 + 5 MỚI gem_v25_u_1..5)
//    Tên evolved_name khớp 1:1 Pack 3 JSON; stat_mult đẩy mạnh hp / def / spd!
//    Lưu ý: gem_mythic_1..3 đã chạy legacy base HAX riêng trong haxEngine.js, nên evoHax bổ trợ cộng dồn không trùng lặp.
//    Các gem_unique_1..17 & gem_v25_u_1..5 thay thế entry base V13_EQUIP_HAX -> evoHax chứa trọn gói nâng cấp.
// =========================================================================
const V26_GEM_EVO_SPECS = {
  gem_mythic_1: {
    evolved_name: '« Chân Thần • Bất Hủ Thần Hoàng Ngọc »',
    stat_mult: { atk: 1.24, def: 1.34, spd: 1.24, hp: 1.36 },
    hax_skill: 'Bất Hủ Thần Hoàng Bất Diệt',
    hax_description: 'Cường hóa Kim Thân: giảm 22% ST nhận vào, +26% Kháng ST Chuẩn & mỗi 2 hiệp thanh tẩy 1 debuff.',
    evoHax: { dmgRedPct: 0.22, trueDmgResistPct: 0.26, turnCleanseInterval: 2 },
  },
  gem_mythic_2: {
    evolved_name: '« Chân Thần • Vạn Tượng Quy Nhất Châu »',
    stat_mult: { atk: 1.22, def: 1.32, spd: 1.28, hp: 1.34 },
    hax_skill: 'Vạn Tượng Đạo Kính Quy Nhất',
    hax_description: 'Cường hóa Phản Kính: +18% Né tránh, 30% phản ngược debuff về địch & giảm 28% ST Bạo Kích nhận vào.',
    evoHax: { dodgePct: 0.18, debuffReflectChance: 0.30, critDmgRedPct: 0.28 },
  },
  gem_mythic_3: {
    evolved_name: '« Chân Thần • Thiên Hồ Hóa Thần Ngọc »',
    stat_mult: { atk: 1.24, def: 1.34, spd: 1.26, hp: 1.38 },
    hax_skill: 'Thiên Hồ Thần Diễm Hộ Thế',
    hax_description: 'Cường hóa Diễm Hộ: mỗi 2 hiệp tái tạo Khiên 24% MaxHP, +28% Độ Dày Khiên & +24% Kháng ST Chuẩn.',
    evoHax: { turnShieldInterval: 2, turnShieldPct: 0.24, shieldBonusPct: 0.28, trueDmgResistPct: 0.24 },
  },
  gem_unique_1: {
    evolved_name: '« Chân Thần • Thái Cổ Long Hoàng Ngọc Tỷ »',
    stat_mult: { atk: 1.26, def: 1.35, spd: 1.24, hp: 1.36 },
    hax_skill: 'Thái Cổ Long Hoàng Kim Thân',
    hax_description: 'Khiên 112% MaxHP đầu trận, giảm 36% ST khi còn Khiên, Khiên giảm 50% ST Vật Lý & +20% Kháng ST Chuẩn.',
    evoHax: { startShieldPct: 1.12, shieldActiveDmgRedPct: 0.36, shieldMitigateType: 'phys', shieldMitigatePct: 0.50, trueDmgResistPct: 0.20 },
  },
  gem_unique_2: {
    evolved_name: '« Chân Thần • Vạn Pháp Bất Xâm Đạo Châu »',
    stat_mult: { atk: 1.24, def: 1.34, spd: 1.26, hp: 1.35 },
    hax_skill: 'Vạn Pháp Quy Đạo Tịnh Tâm',
    hax_description: 'Miễn nhiễm 92% Khống Chế, +36% Kháng ST Chuẩn, hồi 11% MaxHP & thanh tẩy 1 debuff mỗi hiệp.',
    evoHax: { ccResistPct: 0.92, trueDmgResistPct: 0.36, turnHealPct: 0.11, turnCleanse: 1 },
  },
  gem_unique_3: {
    evolved_name: '« Chân Thần • Vĩnh Hằng Hàn Băng Thần Châu »',
    stat_mult: { atk: 1.24, def: 1.36, spd: 1.24, hp: 1.36 },
    hax_skill: 'Vĩnh Hằng Hàn Băng Đế Bích',
    hax_description: 'Giảm 40% ST nhận vào, 38% phản Đóng Băng kẻ tấn công & mỗi 2 hiệp tạo Khiên 22% MaxHP.',
    evoHax: { dmgRedPct: 0.40, reflectFreezeChance: 0.38, turnShieldInterval: 2, turnShieldPct: 0.22 },
  },
  gem_unique_4: {
    evolved_name: '« Chân Thần • Bất Tử Phượng Hoàng Tâm Ngọc »',
    stat_mult: { atk: 1.26, def: 1.30, spd: 1.26, hp: 1.35 },
    hax_skill: 'Niết Bàn Phượng Hoàng Tái Tạo',
    hax_description: 'Hồi sinh 1 lần với 72% MaxHP + Khiên 50% MaxHP, đồng thời phản Thiêu Đốt 7% HP địch.',
    evoHax: { reviveHpPct: 0.72, reviveShieldPct: 0.50, reflectBurnPct: 0.07 },
  },
  gem_unique_5: {
    evolved_name: '« Chân Thần • Cửu Chuyển Sinh Tử Đan Châu »',
    stat_mult: { atk: 1.23, def: 1.33, spd: 1.25, hp: 1.38 },
    hax_skill: 'Cửu Chuyển Sinh Tử Đạo Dược',
    hax_description: 'Hồi 17% MaxHP & thanh tẩy 1 debuff mỗi hiệp, +52% Kháng DoT, Khiên kháng 62% DoT & +26% Hiệu quả Hồi.',
    evoHax: { turnHealPct: 0.17, dotResistPct: 0.52, dotShieldResistPct: 0.62, turnCleanse: 1, healBonusPct: 0.26 },
  },
  gem_unique_6: {
    evolved_name: '« Chân Thần • Vô Cực Bàn Cổ Sơn Hà Ấn »',
    stat_mult: { atk: 1.24, def: 1.36, spd: 1.22, hp: 1.38 },
    hax_skill: 'Bàn Cổ Sơn Hà Bất Phá',
    hax_description: 'Khiên 122% MaxHP đầu trận, chặn kết liễu tức thì (1 lần), giảm 34% ST Bạo & +24% Độ Dày Khiên.',
    evoHax: { startShieldPct: 1.22, executeBlock: true, critDmgRedPct: 0.34, shieldBonusPct: 0.24 },
  },
  gem_unique_7: {
    evolved_name: '« Chân Thần • Thái Hư Phản Kính Thần Châu »',
    stat_mult: { atk: 1.25, def: 1.31, spd: 1.28, hp: 1.34 },
    hax_skill: 'Thái Hư Tuyệt Kính Phản Chấn',
    hax_description: 'Phản 84% ST nhận vào (bỏ qua Khiên), +25% Né tránh & 28% phản ngược debuff về địch.',
    evoHax: { reflectPct: 0.84, dodgePct: 0.25, debuffReflectChance: 0.28 },
  },
  gem_unique_8: {
    evolved_name: '« Chân Thần • Cửu Tiêu Lôi Đình Hộ Tâm Kính »',
    stat_mult: { atk: 1.26, def: 1.32, spd: 1.27, hp: 1.34 },
    hax_skill: 'Cửu Tiêu Lôi Thần Bất Hoại',
    hax_description: 'Chặn đòn chí tử tại 1 HP + Bất Tử 2 lượt, 38% phản Choáng & vào trận tạo Khiên 48% MaxHP.',
    evoHax: { cheatDeathMinHp1ImmortalTurns: 2, reflectStunChance: 0.38, startShieldPct: 0.48 },
  },
  gem_unique_9: {
    evolved_name: '« Chân Thần • Hoàng Tuyền Bất Diệt Hồn Thạch »',
    stat_mult: { atk: 1.26, def: 1.32, spd: 1.25, hp: 1.35 },
    hax_skill: 'Hoàng Tuyền Minh Hồn Đế Thạch',
    hax_description: 'Hấp thụ 42% ST địch thành Khiên, phản Thiêu Đốt 10% HP & giảm 20% ST trực tiếp nhận vào.',
    evoHax: { absorbDmgAsShieldPct: 0.42, reflectBurnPct: 0.10, dmgRedPct: 0.20 },
  },
  gem_unique_10: {
    evolved_name: '« Chân Thần • Hồng Mông Thiên Cơ Đạo Ấn »',
    stat_mult: { atk: 1.25, def: 1.34, spd: 1.26, hp: 1.36 },
    hax_skill: 'Hồng Mông Thiên Cơ Hộ Giới',
    hax_description: 'Khiên 108% MaxHP (giảm 48% ST Chuẩn vào Khiên), +24% Kháng ST Chuẩn, thanh tẩy mỗi 2h, +1 Linh Mạch, +25% Kháng Khắc Vực & +10% Buff Vực.',
    evoHax: { startShieldPct: 1.08, shieldMitigateType: 'true', shieldMitigatePct: 0.48, trueDmgResistPct: 0.24, turnCleanseInterval: 2 },
  },
  gem_unique_11: {
    evolved_name: '« Chân Thần • Thái Sơ Hỗn Độn Linh Châu »',
    stat_mult: { atk: 1.25, def: 1.34, spd: 1.25, hp: 1.36 },
    hax_skill: 'Thái Sơ Hỗn Độn Thần Châu',
    hax_description: 'Khiên 112% MaxHP đầu trận, +34% Kháng ST Chuẩn, hồi 11% MaxHP/hiệp & +24% Độ Dày Khiên.',
    evoHax: { startShieldPct: 1.12, trueDmgResistPct: 0.34, turnHealPct: 0.11, shieldBonusPct: 0.24 },
  },
  gem_unique_12: {
    evolved_name: '« Chân Thần • Bất Diệt Kim Ô Thần Ấn »',
    stat_mult: { atk: 1.25, def: 1.33, spd: 1.26, hp: 1.35 },
    hax_skill: 'Kim Ô Bất Diệt Tịnh Thế Ấn',
    hax_description: 'Miễn nhiễm 90% Khống Chế, thanh tẩy 1 debuff/hiệp, +52% Kháng DoT, Khiên kháng 60% DoT & phản Thiêu Đốt 7% HP.',
    evoHax: { ccResistPct: 0.90, turnCleanse: 1, dotResistPct: 0.52, dotShieldResistPct: 0.60, reflectBurnPct: 0.07 },
  },
  gem_unique_13: {
    evolved_name: '« Chân Thần • Vạn Kiếm Quy Tông Đạo Kính »',
    stat_mult: { atk: 1.26, def: 1.32, spd: 1.27, hp: 1.34 },
    hax_skill: 'Vạn Kiếm Quy Tông Phản Kính',
    hax_description: 'Phản 80% ST nhận vào (bỏ qua Khiên), +24% Né tránh & khi né phản kích 65% ATK xuyên 45% DEF.',
    evoHax: { reflectPct: 0.80, dodgePct: 0.24, dodgeCounterAtkRatio: 0.65, dodgeCounterDefPierce: 0.45, dodgeCounterLabel: 'Vạn Kiếm Quy Tông Phản Kính' },
  },
  gem_unique_14: {
    evolved_name: '« Chân Thần • Thương Hải Huyền Băng Ngọc Tỷ »',
    stat_mult: { atk: 1.24, def: 1.34, spd: 1.25, hp: 1.36 },
    hax_skill: 'Thương Hải Băng Phách Tái Sinh',
    hax_description: 'Hồi sinh 1 lần với 68% HP + Khiên 48% HP, phản Thiêu Đốt 8% HP & 30% phản Đóng Băng địch.',
    evoHax: { reviveHpPct: 0.68, reviveShieldPct: 0.48, reflectBurnPct: 0.08, reflectFreezeChance: 0.30 },
  },
  gem_unique_15: {
    evolved_name: '« Chân Thần • Tinh Không Vô Cực Bảo Châu »',
    stat_mult: { atk: 1.25, def: 1.34, spd: 1.27, hp: 1.36 },
    hax_skill: 'Tinh Không Vô Cực Hộ Giới',
    hax_description: 'Khiên 112% MaxHP đầu trận, +34% Kháng ST Chuẩn, hồi 11% MaxHP/hiệp & +18% Né tránh.',
    evoHax: { startShieldPct: 1.12, trueDmgResistPct: 0.34, turnHealPct: 0.11, dodgePct: 0.18 },
  },
  gem_unique_16: {
    evolved_name: '« Chân Thần • Cửu Tiêu Thánh Quang Đạo Bích »',
    stat_mult: { atk: 1.24, def: 1.34, spd: 1.26, hp: 1.36 },
    hax_skill: 'Cửu Tiêu Thánh Quang Tịnh Bích',
    hax_description: 'Miễn nhiễm 90% Khống Chế, thanh tẩy 1 debuff/hiệp, +52% Kháng DoT, Khiên kháng 60% DoT & +30% Kháng Bạo.',
    evoHax: { ccResistPct: 0.90, turnCleanse: 1, dotResistPct: 0.52, dotShieldResistPct: 0.60, critResistPct: 0.30 },
  },
  gem_unique_17: {
    evolved_name: '« Chân Thần • Cửu U Mạn Châu Hồn Châu »',
    stat_mult: { atk: 1.26, def: 1.32, spd: 1.27, hp: 1.34 },
    hax_skill: 'Mạn Châu Sa Hoa Phản Hồn',
    hax_description: 'Phản 80% ST nhận vào (bỏ qua Khiên), +24% Né tránh & giảm 38% Hồi Máu kẻ địch.',
    evoHax: { reflectPct: 0.80, dodgePct: 0.24, enemyHealRedPct: 0.38 },
  },
  gem_v25_u_1: {
    evolved_name: '« Chân Thần • Bất Lão Thế Giới Thụ Tâm Ngọc »',
    stat_mult: { atk: 1.24, def: 1.35, spd: 1.26, hp: 1.38 },
    hax_skill: 'Thế Giới Thụ Bất Lão Thánh Mạch',
    hax_description: 'Hồi 16% MaxHP & thanh tẩy 1 debuff mỗi hiệp, +52% Kháng DoT, Khiên kháng 62% DoT, +28% Hiệu quả Hồi & mỗi 2h tạo Khiên 20% MaxHP.',
    evoHax: { turnHealInterval: 1, turnHealPct: 0.16, turnCleanse: 1, dotResistPct: 0.52, dotShieldResistPct: 0.62, healBonusPct: 0.28, turnShieldInterval: 2, turnShieldPct: 0.20 },
  },
  gem_v25_u_2: {
    evolved_name: '« Chân Thần • Huyền Hoàng Trấn Thế Sơn Hà Kính »',
    stat_mult: { atk: 1.25, def: 1.36, spd: 1.24, hp: 1.38 },
    hax_skill: 'Huyền Hoàng Bất Phá Sơn Hà',
    hax_description: 'Khiên 118% MaxHP đầu trận, giảm 32% ST nhận vào, Khiên giảm 50% ST Vật Lý, chặn kết liễu tức thì & chuyển 24% DEF thành ATK.',
    evoHax: { startShieldPct: 1.18, dmgRedPct: 0.32, shieldMitigateType: 'phys', shieldMitigatePct: 0.50, executeBlock: true, defToAtkPct: 0.24 },
  },
  gem_v25_u_3: {
    evolved_name: '« Chân Thần • Tử Tiêu Lôi Trì Phạt Thần Ấn »',
    stat_mult: { atk: 1.27, def: 1.32, spd: 1.28, hp: 1.35 },
    hax_skill: 'Tử Tiêu Lôi Trì Đế Ấn',
    hax_description: 'Khiên 102% MaxHP đầu trận, 36% phản Choáng, +26% ATK khi còn Khiên, Khiên giảm 48% ST Kỹ Năng & +22% Độ Dày Khiên.',
    evoHax: { startShieldPct: 1.02, reflectStunChance: 0.36, shieldActiveAtkBonusPct: 0.26, shieldMitigateType: 'skill', shieldMitigatePct: 0.48, shieldBonusPct: 0.22 },
  },
  gem_v25_u_4: {
    evolved_name: '« Chân Thần • Cửu U Thệ Uyên Hồn Đăng Châu »',
    stat_mult: { atk: 1.26, def: 1.32, spd: 1.26, hp: 1.36 },
    hax_skill: 'Cửu U Hồn Đăng Bất Diệt',
    hax_description: 'Hấp thụ 42% ST thành Khiên, phản Thiêu Đốt 10% HP, hồi sinh 1 lần với 64% HP + 42% Khiên & giảm 35% Hồi Máu địch.',
    evoHax: { absorbDmgAsShieldPct: 0.42, reflectBurnPct: 0.10, reviveHpPct: 0.64, reviveShieldPct: 0.42, enemyHealRedPct: 0.35 },
  },
  gem_v25_u_5: {
    evolved_name: '« Chân Thần • Vạn Giới Thời Không Tinh La Bàn »',
    stat_mult: { atk: 1.25, def: 1.33, spd: 1.28, hp: 1.36 },
    hax_skill: 'Vạn Giới Thời Không Đạo Bàn',
    hax_description: '+26% Né tránh, 38% phản ngược debuff, +36% Kháng ST Chuẩn, Khiên 96% MaxHP đầu trận & +26% Kháng Bạo.',
    evoHax: { dodgePct: 0.26, debuffReflectChance: 0.38, trueDmgResistPct: 0.36, startShieldPct: 0.96, critResistPct: 0.26 },
  },
};

export const V26_GEM_EVOLUTIONS = Object.fromEntries(
  Object.entries(V26_GEM_EVO_SPECS).map(([id, ev]) => [
    id,
    {
      base_item_id: id,
      item_type: 'gem',
      evolved_name: ev.evolved_name,
      evo_image_file: `items/${id}_evo.webp`,
      evo_file: `items/${id}_evo.webp`,
      evo_emoji_key: `${id}_evo`,
      stat_mult: ev.stat_mult,
      hax_skill: ev.hax_skill,
      hax_description: ev.hax_description,
      evo_hax_skill: ev.hax_skill,
      evo_hax_description: ev.hax_description,
    },
  ]),
);

export const V26_EVOLVED_GEM_HAX = Object.fromEntries(
  Object.entries(V26_GEM_EVO_SPECS).map(([id, ev]) => [
    id,
    { label: ev.hax_skill, ...ev.evoHax },
  ]),
);

export const V26_EVOLVED_EQUIP_HAX = {
  ...V26_EVOLVED_NEW_WEAPON_HAX,
  ...V26_EVOLVED_GEM_HAX,
};
