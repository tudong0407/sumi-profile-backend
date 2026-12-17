/**
 * src/data/v30ItemsAndDomainsCatalog.js
 * SuMi Ver 3.0 Mega Expansion — Task 7:
 * 1. 30 Pure Chân Thần Unique Weapons (weapon_v30_u_1..30 — 3 × 10 Hệ Nguyên Tố)
 *    + 30 Chân Thần Evolutions (V30_WEAPON_EVOLUTIONS)
 *    + V30_EQUIP_HAX & V30_EVOLVED_WEAPON_HAX (100% unified 1v1 + 3v3 keys, 0 orphans).
 *    Every evolved weapon keeps ATK <= 1174 so Stage 3 sig_weapon_* >= 1.35× max evolved weapon.
 * 2. 60 New +20% Domain Items at exact 70% Unique / 30% Normal split (42 Unique / 18 Normal):
 *    - 30 Linh Vực (21 Unique domain_v30_u_1..21 + 9 Normal domain_v30_n_1..9, 6 × 5 public Domain Elements, 0 Hỗn Độn Vực)
 *    - 15 Thần Thức (11 Unique sense_v30_u_1..11 + 4 Normal sense_v30_n_1..4)
 *    - 15 Thần Cảnh (10 Unique realm_v30_u_1..10 + 5 Normal realm_v30_n_1..5)
 *    100% globally unique modifier keySetSigs, +20% baseline scaling, and 1:1 parity with Batch 4 & Batch 5 JSON manifests.
 * 3. Zero raw Windows Unicode pictographs.
 */

// =========================================================================
// 1. PLACEHOLDER EMOJI FALLBACKS (60 Weapon/Evo + 60 Domain/Sense/Realm = 120)
// =========================================================================
const V30_WEAPON_FALLBACK_POOL = [
  'weapon_unique_1', 'weapon_unique_2', 'weapon_unique_3', 'weapon_unique_4', 'weapon_unique_5',
  'weapon_unique_6', 'weapon_unique_7', 'weapon_unique_8', 'weapon_unique_9', 'weapon_unique_10',
];
const V30_DOMAIN_FALLBACK_BY_ELEMENT = {
  'Kiếm Vực': 'domain_unique_21',
  'Trận Vực': 'domain_unique_16',
  'Minh Vực': 'domain_unique_24',
  'Huyễn Vực': 'domain_unique_19',
  'Thánh Vực': 'domain_unique_18',
};

// =========================================================================
// 2. 30 VŨ KHÍ ĐỘC NHẤT MỚI + 30 TIẾN HÓA CHÂN THẦN (BATCH 4 — 3 × 10 HỆ)
// =========================================================================
function buildV30WeaponEntry(w) {
  return {
    item_id: w.item_id,
    item_name: w.item_name,
    item_type: 'weapon',
    rarity: 'Tối Thượng',
    rarity_key: 'mythic',
    element: w.element,
    bonus_atk: w.stats[0],
    bonus_def: w.stats[1],
    bonus_spd: w.stats[2],
    bonus_hp: w.stats[3],
    bonus_crit: w.stats[4],
    hax_skill: w.hax_skill,
    hax_description: w.hax_description,
    drop_rate: 0.6,
    is_unique: true,
    file: `items/${w.item_id}.webp`,
    emoji_key: w.item_id,
  };
}

const V30_WEAPON_SPECS = [
  // ---- KIM (1..3) ----
  {
    item_id: 'weapon_v30_u_1',
    item_name: '« Thái Bạch Đoạn Tinh Trảm Mã Đao »',
    element: 'Kim',
    stats: [892, 168, 368, 0, 21],
    hax_skill: 'Thái Bạch Đoạn Tinh Trảm',
    hax_description: 'Xuyên 52% DEF, +24% ST Bạo Kích & mỗi đòn phá 11% DEF địch (tối đa 44%).',
    hax: { defPiercePct: 0.52, critDmgBonusPct: 0.24, defDebuffPerHitPct: 0.11, defDebuffMaxTotal: 0.44, label: 'Thái Bạch Đoạn Tinh Trảm' },
    evo: {
      evolved_name: '« Chân Thần • Thái Bạch Đoạn Tinh Trảm Mã Đao »',
      stat_mult: { atk: 1.31, def: 1.25, spd: 1.26, hp: 1 },
      hax_skill: 'Chân Thần • Thái Bạch Đoạn Tinh Tuyệt Đao',
      hax_description: 'Xuyên 58% DEF, +34% ST Bạo Kích, phá 15% DEF/đòn (tối đa 50%) & CRIT xuyên 50% Khiên.',
      hax: { defPiercePct: 0.58, critDmgBonusPct: 0.34, defDebuffPerHitPct: 0.15, defDebuffMaxTotal: 0.50, critShieldPiercePct: 0.50, label: 'Chân Thần • Thái Bạch Đoạn Tinh Tuyệt Đao' },
    },
  },
  {
    item_id: 'weapon_v30_u_2',
    item_name: '« Canh Kim Lưu Quang Song Luân »',
    element: 'Kim',
    stats: [882, 162, 384, 0, 20],
    hax_skill: 'Canh Kim Lưu Quang Liên Hoàn',
    hax_description: '38% tung thêm đòn luân phụ 74% ATK xuyên 48% DEF & bỏ qua 32% Né tránh địch.',
    hax: { extraStrike: { chance: 0.38, atkRatio: 0.74, defPierce: 0.48, label: 'Canh Kim Lưu Quang Liên Hoàn' }, dodgeIgnorePct: 0.32 },
    evo: {
      evolved_name: '« Chân Thần • Canh Kim Lưu Quang Song Luân »',
      stat_mult: { atk: 1.31, def: 1.25, spd: 1.28, hp: 1 },
      hax_skill: 'Chân Thần • Lưu Quang Canh Kim Song Luân',
      hax_description: '46% tung đòn luân phụ 88% ATK xuyên 56% DEF, bỏ qua 46% Né địch & +16% Bạo Kích thẳng.',
      hax: { extraStrike: { chance: 0.46, atkRatio: 0.88, defPierce: 0.56, label: 'Chân Thần • Lưu Quang Canh Kim Song Luân' }, dodgeIgnorePct: 0.46, flatCritPct: 0.16 },
    },
  },
  {
    item_id: 'weapon_v30_u_3',
    item_name: '« Bạch Đế Lăng Tiêu Ngân Thương »',
    element: 'Kim',
    stats: [888, 174, 376, 0, 21],
    hax_skill: 'Bạch Đế Lăng Tiêu Xuyên Phá',
    hax_description: 'Xuyên 46% Khiên, đòn Bạo Kích xuyên 52% DEF & tăng +24% ST khi HP địch trên 60%.',
    hax: { shieldPiercePct: 0.46, critDefPiercePct: 0.52, highHpThreshold: 0.60, highHpBonusDmgPct: 0.24, label: 'Bạch Đế Lăng Tiêu Xuyên Phá' },
    evo: {
      evolved_name: '« Chân Thần • Bạch Đế Lăng Tiêu Ngân Thương »',
      stat_mult: { atk: 1.31, def: 1.26, spd: 1.27, hp: 1 },
      hax_skill: 'Chân Thần • Bạch Đế Lăng Tiêu Thần Thương',
      hax_description: 'Xuyên 52% Khiên, CRIT xuyên 58% DEF, +32% ST khi HP địch trên 60% & gây thêm 15% ATK ST chuẩn.',
      hax: { shieldPiercePct: 0.52, critDefPiercePct: 0.58, highHpThreshold: 0.60, highHpBonusDmgPct: 0.32, bonusTrueAtkPct: 0.15, label: 'Chân Thần • Bạch Đế Lăng Tiêu Thần Thương' },
    },
  },

  // ---- MỘC (4..6) ----
  {
    item_id: 'weapon_v30_u_4',
    item_name: '« Thanh Đế Vạn Hoa Ngọc Địch »',
    element: 'Mộc',
    stats: [856, 208, 368, 0, 19],
    hax_skill: 'Thanh Đế Vạn Hoa Khúc',
    hax_description: 'Hồi 9% MaxHP mỗi hiệp, thanh tẩy 1 debuff mỗi 2 hiệp & tẩm kịch độc 8% MaxHP.',
    hax: { turnHealPct: 0.09, turnCleanseInterval: 2, poisonPct: 0.08, label: 'Thanh Đế Vạn Hoa Khúc' },
    evo: {
      evolved_name: '« Chân Thần • Thanh Đế Vạn Hoa Ngọc Địch »',
      stat_mult: { atk: 1.29, def: 1.29, spd: 1.27, hp: 1 },
      hax_skill: 'Chân Thần • Vạn Hoa Thanh Đế Tiên Khúc',
      hax_description: 'Hồi 12% MaxHP & thanh tẩy 1 debuff/hiệp, tẩm độc 10% MaxHP & +28% Hiệu quả Hồi Máu.',
      hax: { turnHealPct: 0.12, turnCleanse: 1, poisonPct: 0.10, healBonusPct: 0.28, label: 'Chân Thần • Vạn Hoa Thanh Đế Tiên Khúc' },
    },
  },
  {
    item_id: 'weapon_v30_u_5',
    item_name: '« Kiến Mộc Sinh Cơ Linh Tiễn Cung »',
    element: 'Mộc',
    stats: [872, 186, 378, 0, 20],
    hax_skill: 'Kiến Mộc Sinh Cơ Độc Tiễn',
    hax_description: 'Tẩm độc tăng dần 6% -> 12% MaxHP/hiệp, chuyển 40% ST Độc thành Khiên & +20% Chính Xác.',
    hax: { poisonScaling: { base: 0.06, step: 0.02, max: 0.12 }, poisonToShieldPct: 0.40, flatAccuracyBonus: 0.20, label: 'Kiến Mộc Sinh Cơ Độc Tiễn' },
    evo: {
      evolved_name: '« Chân Thần • Kiến Mộc Sinh Cơ Linh Tiễn Cung »',
      stat_mult: { atk: 1.30, def: 1.27, spd: 1.28, hp: 1 },
      hax_skill: 'Chân Thần • Kiến Mộc Vạn Sinh Thần Tiễn',
      hax_description: 'Độc tăng dần 7% -> 14% MaxHP/hiệp, chuyển 52% ST Độc thành Khiên, +28% Chính Xác & xuyên 52% DEF.',
      hax: { poisonScaling: { base: 0.07, step: 0.02, max: 0.14 }, poisonToShieldPct: 0.52, flatAccuracyBonus: 0.28, defPiercePct: 0.52, label: 'Chân Thần • Kiến Mộc Vạn Sinh Thần Tiễn' },
    },
  },
  {
    item_id: 'weapon_v30_u_6',
    item_name: '« Trường Xuân Bích Diệp Lưu Ly Phiến »',
    element: 'Mộc',
    stats: [860, 204, 372, 0, 19],
    hax_skill: 'Trường Xuân Bích Diệp Vũ',
    hax_description: '+22% Né tránh, mỗi lần né hồi 9% MaxHP & giảm 20% ST địch trong 2 hiệp sau đòn đánh.',
    hax: { dodgePct: 0.22, onDodgeHealPct: 0.09, hitEnemyDmgDebuffPct: 0.20, hitEnemyDmgDebuffTurns: 2, label: 'Trường Xuân Bích Diệp Vũ' },
    evo: {
      evolved_name: '« Chân Thần • Trường Xuân Bích Diệp Lưu Ly Phiến »',
      stat_mult: { atk: 1.29, def: 1.29, spd: 1.27, hp: 1 },
      hax_skill: 'Chân Thần • Bích Diệp Lưu Ly Trường Xuân',
      hax_description: '+28% Né tránh, mỗi lần né hồi 12% MaxHP, giảm 26% ST địch (2h) & Khiên Chống DoT (-50% hao Khiên).',
      hax: { dodgePct: 0.28, onDodgeHealPct: 0.12, hitEnemyDmgDebuffPct: 0.26, hitEnemyDmgDebuffTurns: 2, dotShieldResistPct: 0.55, label: 'Chân Thần • Bích Diệp Lưu Ly Trường Xuân' },
    },
  },

  // ---- THỦY (7..9) ----
  {
    item_id: 'weapon_v30_u_7',
    item_name: '« Thương Minh Băng Long Tam Xoa Kích »',
    element: 'Thủy',
    stats: [878, 192, 364, 0, 20],
    hax_skill: 'Thương Minh Băng Long Trấn',
    hax_description: '32% Đóng Băng 1 hiệp, xuyên 46% Khiên & +24% ST lên mục tiêu đang có Khiên.',
    hax: { ccProc: { chance: 0.32, kind: 'freeze', skill: 'Thương Minh Băng Long Trấn' }, shieldPiercePct: 0.46, antiShieldDmgBonusPct: 0.24 },
    evo: {
      evolved_name: '« Chân Thần • Thương Minh Băng Long Tam Xoa Kích »',
      stat_mult: { atk: 1.30, def: 1.28, spd: 1.26, hp: 1 },
      hax_skill: 'Chân Thần • Thương Minh Băng Long Đế Kích',
      hax_description: '38% Đóng Băng 1 hiệp, xuyên 52% Khiên, +34% ST phá Khiên & đầu trận giảm 26% SPD địch.',
      hax: { ccProc: { chance: 0.38, kind: 'freeze', skill: 'Chân Thần • Thương Minh Băng Long Đế Kích' }, shieldPiercePct: 0.52, antiShieldDmgBonusPct: 0.34, startSpdDebuffPct: 0.26 },
    },
  },
  {
    item_id: 'weapon_v30_u_8',
    item_name: '« Bắc Hải Tuyết Lãng Huyền Cầm »',
    element: 'Thủy',
    stats: [864, 198, 374, 0, 19],
    hax_skill: 'Bắc Hải Tuyết Lãng Âm',
    hax_description: 'Đầu trận giảm 24% ATK địch (3h), mỗi đòn giảm 14% SPD địch (tối đa 42%) & +28% Kháng DoT.',
    hax: { startAtkDebuffPct: 0.24, startAtkDebuffTurns: 3, spdDebuffOnHitPct: 0.14, spdDebuffMaxTotal: 0.42, spdDebuffTurns: 2, dotResistPct: 0.28, label: 'Bắc Hải Tuyết Lãng Âm' },
    evo: {
      evolved_name: '« Chân Thần • Bắc Hải Tuyết Lãng Huyền Cầm »',
      stat_mult: { atk: 1.29, def: 1.29, spd: 1.27, hp: 1 },
      hax_skill: 'Chân Thần • Bắc Hải Tuyết Lãng Thần Cầm',
      hax_description: 'Đầu trận giảm 30% ATK địch (3h), giảm 18% SPD/đòn (tối đa 48%), +40% Kháng DoT & 34% Đóng Băng.',
      hax: { startAtkDebuffPct: 0.30, startAtkDebuffTurns: 3, spdDebuffOnHitPct: 0.18, spdDebuffMaxTotal: 0.48, spdDebuffTurns: 3, dotResistPct: 0.40, ccProc: { chance: 0.34, kind: 'freeze', skill: 'Chân Thần • Bắc Hải Tuyết Lãng Thần Cầm' } },
    },
  },
  {
    item_id: 'weapon_v30_u_9',
    item_name: '« Huyền Thủy Phá Lãng Ngọc Kiếm »',
    element: 'Thủy',
    stats: [884, 178, 376, 0, 20],
    hax_skill: 'Huyền Thủy Phá Lãng Kiếm',
    hax_description: 'Xuyên 50% DEF, chuyển 20% ST gây ra thành Khiên & mỗi 2 hiệp xóa 1 Buff có lợi của địch.',
    hax: { defPiercePct: 0.50, dmgDealtToShieldPct: 0.20, stripEnemyBuffInterval: 2, label: 'Huyền Thủy Phá Lãng Kiếm' },
    evo: {
      evolved_name: '« Chân Thần • Huyền Thủy Phá Lãng Ngọc Kiếm »',
      stat_mult: { atk: 1.31, def: 1.27, spd: 1.27, hp: 1 },
      hax_skill: 'Chân Thần • Huyền Thủy Phá Lãng Đế Kiếm',
      hax_description: 'Xuyên 57% DEF, chuyển 26% ST thành Khiên, mỗi 2 hiệp xóa Buff địch & gây thêm 16% ATK ST chuẩn.',
      hax: { defPiercePct: 0.57, dmgDealtToShieldPct: 0.26, stripEnemyBuffInterval: 2, bonusTrueAtkPct: 0.16, label: 'Chân Thần • Huyền Thủy Phá Lãng Đế Kiếm' },
    },
  },

  // ---- HỎA (10..12) ----
  {
    item_id: 'weapon_v30_u_10',
    item_name: '« Chúc Dung Phần Nhật Kim Ô Kích »',
    element: 'Hỏa',
    stats: [894, 158, 370, 0, 21],
    hax_skill: 'Chúc Dung Phần Nhật Diệm',
    hax_description: 'Thiêu đốt 11% MaxHP địch (xuyên 70% Khiên), xuyên 50% DEF & +24% ST lên mục tiêu có Khiên.',
    hax: { burnOnHitPct: 0.11, burnIgnoresShield: true, defPiercePct: 0.50, antiShieldDmgBonusPct: 0.24, label: 'Chúc Dung Phần Nhật Diệm' },
    evo: {
      evolved_name: '« Chân Thần • Chúc Dung Phần Nhật Kim Ô Kích »',
      stat_mult: { atk: 1.31, def: 1.24, spd: 1.26, hp: 1 },
      hax_skill: 'Chân Thần • Chúc Dung Phần Nhật Thần Kích',
      hax_description: 'Thiêu đốt 14% MaxHP (xuyên 70% Khiên), xuyên 58% DEF, +34% ST phá Khiên & +24% ST Bạo Kích.',
      hax: { burnOnHitPct: 0.14, burnIgnoresShield: true, defPiercePct: 0.58, antiShieldDmgBonusPct: 0.34, critDmgBonusPct: 0.24, label: 'Chân Thần • Chúc Dung Phần Nhật Thần Kích' },
    },
  },
  {
    item_id: 'weapon_v30_u_11',
    item_name: '« Chu Tước Niết Bàn Hồng Liên Đèn »',
    element: 'Hỏa',
    stats: [870, 188, 366, 0, 20],
    hax_skill: 'Chu Tước Hồng Liên Niết Bàn',
    hax_description: 'Thiêu đốt 10% HP hiện tại địch, giảm 44% Hồi Máu địch (3h) & bỏ qua 24% Giảm ST của mục tiêu.',
    hax: { burnOnHitPct: 0.10, burnMode: 'current', healRedOnHitPct: 0.44, healReductionTurns: 3, ignoreEnemyDmgRedPct: 0.24, label: 'Chu Tước Hồng Liên Niết Bàn' },
    evo: {
      evolved_name: '« Chân Thần • Chu Tước Niết Bàn Hồng Liên Đèn »',
      stat_mult: { atk: 1.30, def: 1.27, spd: 1.26, hp: 1 },
      hax_skill: 'Chân Thần • Chu Tước Niết Bàn Thánh Đăng',
      hax_description: 'Thiêu đốt 13% HP hiện tại, giảm 56% Hồi Máu (3h), bỏ qua 34% Giảm ST & hồi 10% MaxHP/hiệp.',
      hax: { burnOnHitPct: 0.13, burnMode: 'current', healRedOnHitPct: 0.56, healReductionTurns: 3, ignoreEnemyDmgRedPct: 0.34, turnHealPct: 0.10, label: 'Chân Thần • Chu Tước Niết Bàn Thánh Đăng' },
    },
  },
  {
    item_id: 'weapon_v30_u_12',
    item_name: '« Phần Thiên Xích Diệm Long Tiên »',
    element: 'Hỏa',
    stats: [886, 166, 376, 0, 20],
    hax_skill: 'Phần Thiên Xích Diệm Tiên',
    hax_description: 'Mỗi đòn tích +8% ATK (tối đa 5 tầng), thiêu đốt 10% MaxHP & xuyên 45% Khiên.',
    hax: { atkStackPct: 0.08, atkStackMax: 5, burnOnHitPct: 0.10, shieldPiercePct: 0.45, label: 'Phần Thiên Xích Diệm Tiên' },
    evo: {
      evolved_name: '« Chân Thần • Phần Thiên Xích Diệm Long Tiên »',
      stat_mult: { atk: 1.31, def: 1.25, spd: 1.27, hp: 1 },
      hax_skill: 'Chân Thần • Xích Diệm Long Vương Phần Tiên',
      hax_description: 'Mỗi đòn tích +10% ATK (5 tầng), thiêu đốt 13% MaxHP (xuyên 70% Khiên) & xuyên 52% Khiên.',
      hax: { atkStackPct: 0.10, atkStackMax: 5, burnOnHitPct: 0.13, burnIgnoresShield: true, shieldPiercePct: 0.52, label: 'Chân Thần • Xích Diệm Long Vương Phần Tiên' },
    },
  },

  // ---- THỔ (13..15) ----
  {
    item_id: 'weapon_v30_u_13',
    item_name: '« Hậu Thổ Trấn Nhạc Bàn Long Chùy »',
    element: 'Thổ',
    stats: [876, 224, 342, 0, 19],
    hax_skill: 'Hậu Thổ Bàn Long Chấn Nhạc',
    hax_description: 'Chuyển 35% DEF thành ATK, x2.3 sát thương phá Khiên & 28% gây Choáng 1 hiệp.',
    hax: { defToAtkPct: 0.35, shieldDamageMult: 2.30, ccProc: { chance: 0.28, kind: 'stun', skill: 'Hậu Thổ Bàn Long Chấn Nhạc' } },
    evo: {
      evolved_name: '« Chân Thần • Hậu Thổ Trấn Nhạc Bàn Long Chùy »',
      stat_mult: { atk: 1.30, def: 1.30, spd: 1.24, hp: 1 },
      hax_skill: 'Chân Thần • Hậu Thổ Trấn Nhạc Thần Chùy',
      hax_description: 'Chuyển 46% DEF thành ATK, x2.7 sát thương phá Khiên, 35% Choáng 1h & vỡ Khiên nổ 16% MaxHP ST chuẩn.',
      hax: { defToAtkPct: 0.46, shieldDamageMult: 2.70, ccProc: { chance: 0.35, kind: 'stun', skill: 'Chân Thần • Hậu Thổ Trấn Nhạc Thần Chùy' }, bonusTrueOnShieldBreakPct: 0.16 },
    },
  },
  {
    item_id: 'weapon_v30_u_14',
    item_name: '« Côn Lôn Hoàng Kim Sơn Hà Thuẫn »',
    element: 'Thổ',
    stats: [854, 232, 340, 0, 18],
    hax_skill: 'Côn Lôn Sơn Hà Hộ Thuẫn',
    hax_description: 'Tăng +24% DEF vĩnh viễn, hấp thụ 22% ST nhận thành Khiên & phản 46% ST nhận (xuyên 30% Khiên).',
    hax: { permanentDefBonusPct: 0.24, absorbDmgAsShieldPct: 0.22, reflectPct: 0.46, label: 'Côn Lôn Sơn Hà Hộ Thuẫn' },
    evo: {
      evolved_name: '« Chân Thần • Côn Lôn Hoàng Kim Sơn Hà Thuẫn »',
      stat_mult: { atk: 1.29, def: 1.31, spd: 1.24, hp: 1 },
      hax_skill: 'Chân Thần • Côn Lôn Hoàng Kim Bất Hoại Thuẫn',
      hax_description: 'Tăng +32% DEF vĩnh viễn, hấp thụ 30% ST thành Khiên, phản 58% ST (xuyên 30% Khiên) & +28% Kháng ST Chuẩn.',
      hax: { permanentDefBonusPct: 0.32, absorbDmgAsShieldPct: 0.30, reflectPct: 0.58, trueDmgResistPct: 0.28, label: 'Chân Thần • Côn Lôn Hoàng Kim Bất Hoại Thuẫn' },
    },
  },
  {
    item_id: 'weapon_v30_u_15',
    item_name: '« Bàn Cổ Khai Địa Huyền Thạch Đao »',
    element: 'Thổ',
    stats: [884, 212, 348, 0, 20],
    hax_skill: 'Bàn Cổ Khai Địa Trảm',
    hax_description: 'Xuyên 50% DEF, chuyển 30% DEF thành ATK & vỡ Khiên địch nổ 14% MaxHP ST chuẩn.',
    hax: { defPiercePct: 0.50, defToAtkPct: 0.30, bonusTrueOnShieldBreakPct: 0.14, label: 'Bàn Cổ Khai Địa Trảm' },
    evo: {
      evolved_name: '« Chân Thần • Bàn Cổ Khai Địa Huyền Thạch Đao »',
      stat_mult: { atk: 1.30, def: 1.30, spd: 1.25, hp: 1 },
      hax_skill: 'Chân Thần • Bàn Cổ Khai Thiên Phá Địa Đao',
      hax_description: 'Xuyên 58% DEF, chuyển 42% DEF thành ATK, vỡ Khiên nổ 18% MaxHP ST chuẩn & bỏ qua 28% Giảm ST.',
      hax: { defPiercePct: 0.58, defToAtkPct: 0.42, bonusTrueOnShieldBreakPct: 0.18, ignoreEnemyDmgRedPct: 0.28, label: 'Chân Thần • Bàn Cổ Khai Thiên Phá Địa Đao' },
    },
  },

  // ---- QUANG (16..18) ----
  {
    item_id: 'weapon_v30_u_16',
    item_name: '« Thánh Quang Dục Nhật Phán Quyết Trượng »',
    element: 'Quang',
    stats: [868, 196, 378, 0, 20],
    hax_skill: 'Thánh Quang Dục Nhật Phán',
    hax_description: 'Khi Linh Vực hoạt động tăng +22% ST, thanh tẩy 1 debuff/hiệp & gây thêm 14% ATK ST chuẩn.',
    hax: { domainActiveDmgBonusPct: 0.22, turnCleanse: 1, bonusTrueAtkPct: 0.14, label: 'Thánh Quang Dục Nhật Phán' },
    evo: {
      evolved_name: '« Chân Thần • Thánh Quang Dục Nhật Phán Quyết Trượng »',
      stat_mult: { atk: 1.30, def: 1.28, spd: 1.27, hp: 1 },
      hax_skill: 'Chân Thần • Dục Nhật Thánh Quang Thiên Trượng',
      hax_description: 'Khi Linh Vực hoạt động +32% ST, thanh tẩy 1 debuff/hiệp, +20% ATK ST chuẩn & xuyên 52% DEF.',
      hax: { domainActiveDmgBonusPct: 0.32, turnCleanse: 1, bonusTrueAtkPct: 0.20, defPiercePct: 0.52, label: 'Chân Thần • Dục Nhật Thánh Quang Thiên Trượng' },
    },
  },
  {
    item_id: 'weapon_v30_u_17',
    item_name: '« Hi Hòa Thần Quang Bạch Kim Kiếm »',
    element: 'Quang',
    stats: [880, 178, 386, 0, 21],
    hax_skill: 'Hi Hòa Thần Quang Kiếm',
    hax_description: 'Chuyển 30% SPD thành ATK, CRIT gây thêm 18% ATK ST chuẩn & bỏ qua 34% Né tránh địch.',
    hax: { spdToAtkPct: 0.30, critBonusTrueAtkPct: 0.18, dodgeIgnorePct: 0.34, label: 'Hi Hòa Thần Quang Kiếm' },
    evo: {
      evolved_name: '« Chân Thần • Hi Hòa Thần Quang Bạch Kim Kiếm »',
      stat_mult: { atk: 1.31, def: 1.26, spd: 1.28, hp: 1 },
      hax_skill: 'Chân Thần • Hi Hòa Bạch Kim Thánh Kiếm',
      hax_description: 'Chuyển 40% SPD thành ATK, CRIT gây thêm 24% ATK ST chuẩn, bỏ qua 48% Né & xuyên 55% DEF.',
      hax: { spdToAtkPct: 0.40, critBonusTrueAtkPct: 0.24, dodgeIgnorePct: 0.48, defPiercePct: 0.55, label: 'Chân Thần • Hi Hòa Bạch Kim Thánh Kiếm' },
    },
  },
  {
    item_id: 'weapon_v30_u_18',
    item_name: '« Nhật Nguyệt Minh Kính Thiên Tán »',
    element: 'Quang',
    stats: [862, 202, 378, 0, 19],
    hax_skill: 'Nhật Nguyệt Minh Kính Phản',
    hax_description: '+24% Né tránh, khi né lập tức phản công 82% ATK xuyên 48% DEF & +24% Kháng ST Chuẩn.',
    hax: { dodgePct: 0.24, dodgeCounterAtkRatio: 0.82, dodgeCounterDefPierce: 0.48, dodgeCounterLabel: 'Nhật Nguyệt Minh Kính Phản', trueDmgResistPct: 0.24 },
    evo: {
      evolved_name: '« Chân Thần • Nhật Nguyệt Minh Kính Thiên Tán »',
      stat_mult: { atk: 1.29, def: 1.29, spd: 1.28, hp: 1 },
      hax_skill: 'Chân Thần • Nhật Nguyệt Thiên Kính Đảo Ảnh',
      hax_description: '+30% Né tránh, khi né phản công 96% ATK xuyên 56% DEF, +32% Kháng ST Chuẩn & miễn Choáng/Băng cơ bản.',
      hax: { dodgePct: 0.30, dodgeCounterAtkRatio: 0.96, dodgeCounterDefPierce: 0.56, dodgeCounterLabel: 'Chân Thần • Nhật Nguyệt Thiên Kính Đảo Ảnh', trueDmgResistPct: 0.32, ccImmuneBasic: true },
    },
  },

  // ---- ÁM (19..21) ----
  {
    item_id: 'weapon_v30_u_19',
    item_name: '« Vĩnh Dạ Thệ Huyết Liêm Đao »',
    element: 'Ám',
    stats: [894, 156, 372, 0, 21],
    hax_skill: 'Vĩnh Dạ Huyết Nguyệt Trảm',
    hax_description: 'Hút máu 30% ST gây ra, địch dưới 22% HP có 40% Kết Liễu & xuyên 46% Khiên.',
    hax: { lifestealPct: 0.30, executeHpPct: 0.22, executeChance: 0.40, shieldPiercePct: 0.46, label: 'Vĩnh Dạ Huyết Nguyệt Trảm' },
    evo: {
      evolved_name: '« Chân Thần • Vĩnh Dạ Thệ Huyết Liêm Đao »',
      stat_mult: { atk: 1.31, def: 1.24, spd: 1.27, hp: 1 },
      hax_skill: 'Chân Thần • Vĩnh Dạ Huyết Nguyệt Tịch Liêm',
      hax_description: 'Hút máu 38% ST, địch dưới 25% HP có 48% Kết Liễu, xuyên 52% Khiên & giảm 56% Hồi Máu địch.',
      hax: { lifestealPct: 0.38, executeHpPct: 0.25, executeChance: 0.48, shieldPiercePct: 0.52, enemyHealRedPct: 0.56, label: 'Chân Thần • Vĩnh Dạ Huyết Nguyệt Tịch Liêm' },
    },
  },
  {
    item_id: 'weapon_v30_u_20',
    item_name: '« Cửu U U Minh Phệ Hồn Tiêu »',
    element: 'Ám',
    stats: [876, 174, 374, 0, 20],
    hax_skill: 'Cửu U Phệ Hồn Khúc',
    hax_description: 'Tẩm kịch độc 9% MaxHP, giảm 52% Hồi Máu địch & cướp +6% ATK mỗi đòn (tối đa 4 tầng).',
    hax: { poisonPct: 0.09, enemyHealRedPct: 0.52, stealAtkPerHitPct: 0.06, stealAtkMaxStacks: 4, label: 'Cửu U Phệ Hồn Khúc' },
    evo: {
      evolved_name: '« Chân Thần • Cửu U U Minh Phệ Hồn Tiêu »',
      stat_mult: { atk: 1.30, def: 1.26, spd: 1.27, hp: 1 },
      hax_skill: 'Chân Thần • Cửu U Phệ Hồn Đoạt Mệnh Tiêu',
      hax_description: 'Tẩm độc 12% MaxHP, giảm 64% Hồi Máu địch, cướp +8% ATK/đòn (5 tầng) & hút máu 26% ST.',
      hax: { poisonPct: 0.12, enemyHealRedPct: 0.64, stealAtkPerHitPct: 0.08, stealAtkMaxStacks: 5, lifestealPct: 0.26, label: 'Chân Thần • Cửu U Phệ Hồn Đoạt Mệnh Tiêu' },
    },
  },
  {
    item_id: 'weapon_v30_u_21',
    item_name: '« Hoàng Tuyền Dạ Sát Song Đoản Kiếm »',
    element: 'Ám',
    stats: [890, 152, 384, 0, 21],
    hax_skill: 'Hoàng Tuyền Dạ Sát Liên Kích',
    hax_description: 'Khi địch dưới 45% HP tăng +30% sát thương, xuyên 50% DEF & 36% chém phụ 72% ATK xuyên 48% DEF.',
    hax: { lowEnemyHpThreshold: 0.45, lowEnemyHpBonusDmgPct: 0.30, defPiercePct: 0.50, extraStrike: { chance: 0.36, atkRatio: 0.72, defPierce: 0.48, label: 'Hoàng Tuyền Dạ Sát Liên Kích' } },
    evo: {
      evolved_name: '« Chân Thần • Hoàng Tuyền Dạ Sát Song Đoản Kiếm »',
      stat_mult: { atk: 1.31, def: 1.24, spd: 1.28, hp: 1 },
      hax_skill: 'Chân Thần • Hoàng Tuyền Tuyệt Sát Song Nhận',
      hax_description: 'Khi địch dưới 45% HP +40% ST, xuyên 58% DEF, 44% chém phụ 86% ATK xuyên 55% DEF & +24% ST Bạo.',
      hax: { lowEnemyHpThreshold: 0.45, lowEnemyHpBonusDmgPct: 0.40, defPiercePct: 0.58, critDmgBonusPct: 0.24, extraStrike: { chance: 0.44, atkRatio: 0.86, defPierce: 0.55, label: 'Chân Thần • Hoàng Tuyền Tuyệt Sát Song Nhận' } },
    },
  },

  // ---- LÔI (22..24) ----
  {
    item_id: 'weapon_v30_u_22',
    item_name: '« Cửu Tiêu Tử Điện Lôi Công Phủ »',
    element: 'Lôi',
    stats: [886, 168, 382, 0, 20],
    hax_skill: 'Cửu Tiêu Tử Điện Phá Phủ',
    hax_description: '32% gây Choáng 1 hiệp, xuyên 46% Khiên & mỗi 2 hiệp giáng lôi phủ 92% ATK xuyên 50% DEF.',
    hax: { ccProc: { chance: 0.32, kind: 'stun', skill: 'Cửu Tiêu Tử Điện Phá Phủ' }, shieldPiercePct: 0.46, every2TurnStrike: { atkRatio: 0.92, defPierce: 0.50, label: 'Cửu Tiêu Tử Điện Phá Phủ' } },
    evo: {
      evolved_name: '« Chân Thần • Cửu Tiêu Tử Điện Lôi Công Phủ »',
      stat_mult: { atk: 1.31, def: 1.25, spd: 1.28, hp: 1 },
      hax_skill: 'Chân Thần • Cửu Tiêu Lôi Công Thiên Phủ',
      hax_description: '38% Choáng 1h, xuyên 52% Khiên & mỗi 2 hiệp giáng 106% ATK xuyên 58% DEF / 52% Khiên.',
      hax: { ccProc: { chance: 0.38, kind: 'stun', skill: 'Chân Thần • Cửu Tiêu Lôi Công Thiên Phủ' }, shieldPiercePct: 0.52, every2TurnStrike: { atkRatio: 1.06, defPierce: 0.58, shieldPierce: 0.52, label: 'Chân Thần • Cửu Tiêu Lôi Công Thiên Phủ' } },
    },
  },
  {
    item_id: 'weapon_v30_u_23',
    item_name: '« Thiên Phạt Lôi Đình Tốc Ảnh Thương »',
    element: 'Lôi',
    stats: [876, 160, 392, 0, 21],
    hax_skill: 'Thiên Phạt Lôi Đình Tốc Thương',
    hax_description: 'Ưu tiên Đánh Trước, đầu trận cướp 28% SPD địch & giáng SHOCK ST chuẩn bằng 54% chênh lệch SPD.',
    hax: { firstStrike: true, startSpdStealPct: 0.28, spdAdvShockTrueDmgPct: 0.54, label: 'Thiên Phạt Lôi Đình Tốc Thương' },
    evo: {
      evolved_name: '« Chân Thần • Thiên Phạt Lôi Đình Tốc Ảnh Thương »',
      stat_mult: { atk: 1.30, def: 1.25, spd: 1.29, hp: 1 },
      hax_skill: 'Chân Thần • Thiên Phạt Cửu Lôi Tốc Ảnh',
      hax_description: 'Ưu tiên Đánh Trước, đầu trận cướp 32% SPD địch, giáng SHOCK ST 72% chênh SPD & +18% SPD vĩnh viễn.',
      hax: { firstStrike: true, startSpdStealPct: 0.32, spdAdvShockTrueDmgPct: 0.72, permanentSpdBonusPct: 0.18, label: 'Chân Thần • Thiên Phạt Cửu Lôi Tốc Ảnh' },
    },
  },
  {
    item_id: 'weapon_v30_u_24',
    item_name: '« Lôi Đế Chấn Thiên Cửu Cổ Chùy »',
    element: 'Lôi',
    stats: [882, 184, 376, 0, 20],
    hax_skill: 'Lôi Đế Chấn Thiên Cổ',
    hax_description: 'Tăng +16% SPD vĩnh viễn, 30% gây Choáng 1 hiệp & cuối hiệp nổ 44% SPD ST chuẩn.',
    hax: { permanentSpdBonusPct: 0.16, ccProc: { chance: 0.30, kind: 'stun', skill: 'Lôi Đế Chấn Thiên Cổ' }, spdEndTurnBurstPct: 0.44 },
    evo: {
      evolved_name: '« Chân Thần • Lôi Đế Chấn Thiên Cửu Cổ Chùy »',
      stat_mult: { atk: 1.30, def: 1.27, spd: 1.29, hp: 1 },
      hax_skill: 'Chân Thần • Lôi Đế Cửu Cổ Chấn Càn Khôn',
      hax_description: '+22% SPD vĩnh viễn, 36% Choáng 1h, cuối hiệp nổ 60% SPD ST chuẩn (×1.65 dưới 32% HP) & xuyên 52% DEF.',
      hax: { permanentSpdBonusPct: 0.22, ccProc: { chance: 0.36, kind: 'stun', skill: 'Chân Thần • Lôi Đế Cửu Cổ Chấn Càn Khôn' }, spdEndTurnBurstPct: 0.60, spdEndTurnExecuteThreshold: 0.32, defPiercePct: 0.52 },
    },
  },

  // ---- HƯ KHÔNG (25..27) ----
  {
    item_id: 'weapon_v30_u_25',
    item_name: '« Hư Vô Tinh Khung Trảm Giới Kiếm »',
    element: 'Hư Không',
    stats: [890, 170, 382, 0, 21],
    hax_skill: 'Hư Vô Trảm Giới Kiếm Ý',
    hax_description: 'Khóa HAX địch 2 lượt đầu, xuyên 52% DEF & bỏ qua 26% Giảm Sát Thương của mục tiêu.',
    hax: { startHaxLockTurns: 2, defPiercePct: 0.52, ignoreEnemyDmgRedPct: 0.26, label: 'Hư Vô Trảm Giới Kiếm Ý' },
    evo: {
      evolved_name: '« Chân Thần • Hư Vô Tinh Khung Trảm Giới Kiếm »',
      stat_mult: { atk: 1.31, def: 1.26, spd: 1.28, hp: 1 },
      hax_skill: 'Chân Thần • Hư Vô Tinh Khung Đoạn Giới',
      hax_description: 'Khóa HAX địch 2 lượt đầu, xuyên 58% DEF, bỏ qua 36% Giảm ST & xuyên 50% Khiên.',
      hax: { startHaxLockTurns: 2, defPiercePct: 0.58, ignoreEnemyDmgRedPct: 0.36, shieldPiercePct: 0.50, label: 'Chân Thần • Hư Vô Tinh Khung Đoạn Giới' },
    },
  },
  {
    item_id: 'weapon_v30_u_26',
    item_name: '« Thời Không Tinh La Hư Vô Bàn »',
    element: 'Hư Không',
    stats: [872, 190, 386, 0, 19],
    hax_skill: 'Thời Không Tinh La Ấn',
    hax_description: 'Đầu trận cướp 26% SPD địch, +22% Né tránh & cuối hiệp nổ 46% SPD ST chuẩn.',
    hax: { startSpdStealPct: 0.26, dodgePct: 0.22, spdEndTurnBurstPct: 0.46, label: 'Thời Không Tinh La Ấn' },
    evo: {
      evolved_name: '« Chân Thần • Thời Không Tinh La Hư Vô Bàn »',
      stat_mult: { atk: 1.30, def: 1.27, spd: 1.29, hp: 1 },
      hax_skill: 'Chân Thần • Thời Không Tinh La Đảo Chuyển',
      hax_description: 'Đầu trận cướp 32% SPD địch, +28% Né, cuối hiệp nổ 62% SPD ST chuẩn & 1 lần/trận kích hoạt Song Hiệp.',
      hax: { startSpdStealPct: 0.32, dodgePct: 0.28, spdEndTurnBurstPct: 0.62, doubleTurnOnce: true, label: 'Chân Thần • Thời Không Tinh La Đảo Chuyển' },
    },
  },
  {
    item_id: 'weapon_v30_u_27',
    item_name: '« Vạn Giới Mộng Điệp Tinh Không Trượng »',
    element: 'Hư Không',
    stats: [868, 186, 384, 0, 20],
    hax_skill: 'Vạn Giới Mộng Điệp Mê Ảo',
    hax_description: '36% Mị Hoặc địch tự đánh mình, +20% Mù thụ động & mỗi 2 hiệp xóa 1 Buff địch.',
    hax: { charmPct: 0.36, passiveBlindChance: 0.20, stripEnemyBuffInterval: 2, label: 'Vạn Giới Mộng Điệp Mê Ảo' },
    evo: {
      evolved_name: '« Chân Thần • Vạn Giới Mộng Điệp Tinh Không Trượng »',
      stat_mult: { atk: 1.30, def: 1.27, spd: 1.28, hp: 1 },
      hax_skill: 'Chân Thần • Vạn Giới Mộng Điệp Huyễn Trượng',
      hax_description: '46% Mị Hoặc địch, +26% Mù thụ động, xóa Buff mỗi 2 hiệp & +20% ATK ST chuẩn khi bạo kích.',
      hax: { charmPct: 0.46, passiveBlindChance: 0.26, stripEnemyBuffInterval: 2, critBonusTrueAtkPct: 0.20, label: 'Chân Thần • Vạn Giới Mộng Điệp Huyễn Trượng' },
    },
  },

  // ---- HỖN ĐỘN (28..30) ----
  {
    item_id: 'weapon_v30_u_28',
    item_name: '« Hồng Mông Khai Thiên Hỗn Độn Kiếm »',
    element: 'Hỗn Độn',
    stats: [896, 176, 380, 0, 21],
    hax_skill: 'Hồng Mông Khai Thiên Kiếm Quyết',
    hax_description: 'Xuyên 52% DEF, xuyên 46% Khiên & mỗi đòn cộng +8% ATK (tối đa 5 tầng).',
    hax: { defPiercePct: 0.52, shieldPiercePct: 0.46, atkStackPct: 0.08, atkStackMax: 5, label: 'Hồng Mông Khai Thiên Kiếm Quyết' },
    evo: {
      evolved_name: '« Chân Thần • Hồng Mông Khai Thiên Hỗn Độn Kiếm »',
      stat_mult: { atk: 1.31, def: 1.26, spd: 1.28, hp: 1 },
      hax_skill: 'Chân Thần • Hồng Mông Khai Thiên Thần Kiếm',
      hax_description: 'Xuyên 58% DEF, xuyên 52% Khiên, cộng +10% ATK/đòn (5 tầng) & +20% ATK ST chuẩn.',
      hax: { defPiercePct: 0.58, shieldPiercePct: 0.52, atkStackPct: 0.10, atkStackMax: 5, bonusTrueAtkPct: 0.20, label: 'Chân Thần • Hồng Mông Khai Thiên Thần Kiếm' },
    },
  },
  {
    item_id: 'weapon_v30_u_29',
    item_name: '« Thái Sơ Vạn Pháp Thiên Đạo Kích »',
    element: 'Hỗn Độn',
    stats: [892, 182, 376, 0, 21],
    hax_skill: 'Thái Sơ Vạn Pháp Thiên Kích',
    hax_description: 'Bỏ qua 28% Giảm ST, +26% ST Bạo Kích & khi Linh Vực hoạt động tăng +22% sát thương.',
    hax: { ignoreEnemyDmgRedPct: 0.28, critDmgBonusPct: 0.26, domainActiveDmgBonusPct: 0.22, label: 'Thái Sơ Vạn Pháp Thiên Kích' },
    evo: {
      evolved_name: '« Chân Thần • Thái Sơ Vạn Pháp Thiên Đạo Kích »',
      stat_mult: { atk: 1.31, def: 1.27, spd: 1.27, hp: 1 },
      hax_skill: 'Chân Thần • Thái Sơ Thiên Đạo Vạn Pháp Kích',
      hax_description: 'Bỏ qua 38% Giảm ST, +36% ST Bạo, Linh Vực hoạt động +32% ST & xuyên 56% DEF.',
      hax: { ignoreEnemyDmgRedPct: 0.38, critDmgBonusPct: 0.36, domainActiveDmgBonusPct: 0.32, defPiercePct: 0.56, label: 'Chân Thần • Thái Sơ Thiên Đạo Vạn Pháp Kích' },
    },
  },
  {
    item_id: 'weapon_v30_u_30',
    item_name: '« Vô Cực Sáng Thế Hỗn Nguyên Bút »',
    element: 'Hỗn Độn',
    stats: [884, 192, 384, 0, 20],
    hax_skill: 'Vô Cực Sáng Thế Đạo Bút',
    hax_description: 'Chuyển 22% ST gây ra thành Khiên, gây thêm 15% ATK ST chuẩn & mỗi 2 hiệp tung thêm 92% ATK xuyên 50% DEF.',
    hax: { dmgDealtToShieldPct: 0.22, bonusTrueAtkPct: 0.15, every2TurnStrike: { atkRatio: 0.92, defPierce: 0.50, label: 'Vô Cực Sáng Thế Đạo Bút' } },
    evo: {
      evolved_name: '« Chân Thần • Vô Cực Sáng Thế Hỗn Nguyên Bút »',
      stat_mult: { atk: 1.31, def: 1.28, spd: 1.28, hp: 1 },
      hax_skill: 'Chân Thần • Vô Cực Hỗn Nguyên Sáng Thế Bút',
      hax_description: 'Chuyển 28% ST thành Khiên, +22% ATK ST chuẩn & mỗi 2 hiệp giáng 106% ATK xuyên 58% DEF / 52% Khiên.',
      hax: { dmgDealtToShieldPct: 0.28, bonusTrueAtkPct: 0.22, every2TurnStrike: { atkRatio: 1.06, defPierce: 0.58, shieldPierce: 0.52, label: 'Chân Thần • Vô Cực Hỗn Nguyên Sáng Thế Bút' } },
    },
  },
];

export const V30_NEW_WEAPONS = V30_WEAPON_SPECS.map(buildV30WeaponEntry);
export const V30_NEW_EQUIPMENT = [...V30_NEW_WEAPONS];

export const V30_EQUIP_HAX = Object.fromEntries(
  V30_WEAPON_SPECS.map((w) => [w.item_id, { ...w.hax }]),
);

export const V30_WEAPON_EVOLUTIONS = Object.fromEntries(
  V30_WEAPON_SPECS.map((w) => [
    w.item_id,
    {
      base_item_id: w.item_id,
      item_type: 'weapon',
      evolved_name: w.evo.evolved_name,
      evo_image_file: `items/${w.item_id}_evo.webp`,
      evo_file: `items/${w.item_id}_evo.webp`,
      evo_emoji_key: `${w.item_id}_evo`,
      stat_mult: w.evo.stat_mult,
      hax_skill: w.evo.hax_skill,
      hax_description: w.evo.hax_description,
      evo_hax_skill: w.evo.hax_skill,
      evo_hax_description: w.evo.hax_description,
    },
  ]),
);

export const V30_EVOLVED_WEAPON_HAX = Object.fromEntries(
  V30_WEAPON_SPECS.map((w) => [w.item_id, { ...w.evo.hax }]),
);

// =========================================================================
// 3. 30 LINH VỰC MỚI (+20% POWER • 21 ĐỘC NHẤT + 9 THƯỜNG • 6 × 5 HỆ CÔNG KHAI)
//    Tuyệt đối 0 Hỗn Độn Vực; mọi tổ hợp buffs::debuffs đều DUY NHẤT 100%.
// =========================================================================
const V30_LINH_VUC_DEFS = [
  // ---- KIẾM VỰC (5U + 1N = 6) ----
  {
    id: 'domain_v30_u_1', name: '« Thái Cổ Vạn Kiếm Quy Nhất Vực »', element: 'Kiếm Vực', is_unique: true,
    buffs: { defPiercePct: 0.43, haxDamageBonusPct: 0.25 },
    debuffs: { defReductionPct: 0.34, critTakenBonusPct: 0.22, enemyShieldCapReductionPct: 0.14 },
    buff_desc: '+43% Xuyên DEF & +25% ST Kỹ Năng/HAX. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Giảm 34% DEF, Địch nhận +22% ST Bạo & Giảm 14% Trần Khiên (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_u_2', name: '« Tru Tiên Tử Tiêu Kiếm Trận Vực »', element: 'Kiếm Vực', is_unique: true,
    buffs: { defPiercePct: 0.42, shieldPiercePct: 0.41 },
    debuffs: { defReductionPct: 0.34, shieldDecayPct: 0.22, haxFailPct: 0.14 },
    buff_desc: '+42% Xuyên DEF & +41% Xuyên Khiên. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Giảm 34% DEF, Bào Mòn 22% Khiên & 14% Xịt HAX Địch (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_u_3', name: '« Băng Phong Tuyết Ảnh Kiếm Ngục Vực »', element: 'Kiếm Vực', is_unique: true,
    buffs: { defPiercePct: 0.41, dodgeIgnorePct: 0.30, critResistPct: 0.14 },
    debuffs: { accuracyDownPct: 0.32, defReductionPct: 0.36 },
    buff_desc: '+41% Xuyên DEF, Bỏ qua 30% Né Địch & +14% Kháng Bạo. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Giảm 32% Chính Xác & Giảm 36% DEF (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_u_4', name: '« Xích Diễm Phần Thiên Kiếm Hỏa Vực »', element: 'Kiếm Vực', is_unique: true,
    buffs: { shieldPiercePct: 0.41, haxDamageBonusPct: 0.30 },
    debuffs: { dotMaxHpPct: 0.12, enemyShieldCapReductionPct: 0.38, shieldDecayPct: 0.18 },
    buff_desc: '+41% Xuyên Khiên & +30% ST Kỹ Năng/HAX. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Đốt 12% HP/hiệp, Giảm 38% Trần Khiên & Bào Mòn 18% Khiên (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_u_5', name: '« Hư Không Trảm Giới Tinh Kiếm Vực »', element: 'Kiếm Vực', is_unique: true,
    buffs: { defPiercePct: 0.42, haxProcBonusPct: 0.28 },
    debuffs: { haxFailPct: 0.24, defReductionPct: 0.34, maxHpCutPct: 0.12 },
    buff_desc: '+42% Xuyên DEF & +28% Tỷ Lệ HAX. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: '24% Xịt HAX Địch, Giảm 34% DEF & Cắt 12% Trần HP (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_n_1', name: '« Thanh Phong Kiếm Ý Vực »', element: 'Kiếm Vực', is_unique: false,
    buffs: { defPiercePct: 0.34, dodgeIgnorePct: 0.30 },
    debuffs: { defReductionPct: 0.30, critTakenBonusPct: 0.26 },
    buff_desc: '+34% Xuyên DEF & Bỏ qua 30% Né Địch.',
    debuff_desc: 'Giảm 30% DEF & Địch nhận +26% ST Bạo (Xuyên Kháng Vực 65%).',
  },

  // ---- TRẬN VỰC (4U + 2N = 6) ----
  {
    id: 'domain_v30_u_6', name: '« Bát Quái Cửu Cung Thiên Đạo Vực »', element: 'Trận Vực', is_unique: true,
    buffs: { shieldStrengthBonusPct: 0.36, controlResistPct: 0.38 },
    debuffs: { enemyShieldCapReductionPct: 0.40, haxFailPct: 0.26 },
    buff_desc: '+36% Độ Dày Khiên & +38% Kháng Khống Chế. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Giảm 40% Trần Khiên Địch & 26% Xịt HAX Địch (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_u_7', name: '« Côn Lôn Bất Động Kim Cương Trận »', element: 'Trận Vực', is_unique: true,
    buffs: { defToAtkPct: 0.32, shieldStrengthBonusPct: 0.38 },
    debuffs: { defReductionPct: 0.30, enemyShieldCapReductionPct: 0.24, accuracyDownPct: 0.14 },
    buff_desc: 'Chuyển 32% DEF thành ATK & +38% Độ Dày Khiên. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Giảm 30% DEF, Giảm 24% Trần Khiên & Giảm 14% Chính Xác (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_u_8', name: '« Kiến Mộc Vạn Sinh Thanh Liên Trận »', element: 'Trận Vực', is_unique: true,
    buffs: { dotResistPct: 0.40, trueDmgResistPct: 0.36, cleansePerTurn: 1 },
    debuffs: { healReductionPct: 0.46, dotMaxHpPct: 0.11, accuracyDownPct: 0.14 },
    buff_desc: '+40% Kháng DoT, +36% Kháng ST Chuẩn & Thanh tẩy 1 debuff/hiệp. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Giảm 46% Hồi Máu, Đốt 11% HP/hiệp & Giảm 14% Chính Xác (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_u_9', name: '« Chu Thiên Tinh Đẩu Đại Trận Vực »', element: 'Trận Vực', is_unique: true,
    buffs: { defToAtkPct: 0.32, critResistPct: 0.38 },
    debuffs: { critTakenBonusPct: 0.32, shieldDecayPct: 0.24, haxFailPct: 0.14 },
    buff_desc: 'Chuyển 32% DEF thành ATK & +38% Kháng Bạo Kích. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Địch nhận +32% ST Bạo, Bào Mòn 24% Khiên & 14% Xịt HAX (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_n_2', name: '« Ngũ Hành Tụ Linh Trận Vực »', element: 'Trận Vực', is_unique: false,
    buffs: { shieldStrengthBonusPct: 0.34, trueDmgResistPct: 0.28 },
    debuffs: { enemyShieldCapReductionPct: 0.32, shieldDecayPct: 0.24 },
    buff_desc: '+34% Độ Dày Khiên & +28% Kháng ST Chuẩn.',
    debuff_desc: 'Giảm 32% Trần Khiên & Bào Mòn 24% Khiên/hiệp (Xuyên Kháng Vực 65%).',
  },
  {
    id: 'domain_v30_n_3', name: '« Thạch Bích Hộ Thành Trận Vực »', element: 'Trận Vực', is_unique: false,
    buffs: { defToAtkPct: 0.28, controlResistPct: 0.34 },
    debuffs: { defReductionPct: 0.30, shieldDecayPct: 0.28 },
    buff_desc: 'Chuyển 28% DEF thành ATK & +34% Kháng Khống Chế.',
    debuff_desc: 'Giảm 30% DEF & Bào Mòn 28% Khiên/hiệp (Xuyên Kháng Vực 65%).',
  },

  // ---- MINH VỰC (4U + 2N = 6) ----
  {
    id: 'domain_v30_u_10', name: '« Cửu U Hoàng Tuyền Lục Đạo Vực »', element: 'Minh Vực', is_unique: true,
    buffs: { lifestealPct: 0.26, trueDmgResistPct: 0.38 },
    debuffs: { healReductionPct: 0.48, maxHpCutPct: 0.20 },
    buff_desc: '+26% Hút Máu & +38% Kháng ST Chuẩn. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Giảm 48% Hồi Máu & Cắt 20% Trần HP Tối Đa (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_u_11', name: '« Vĩnh Dạ Thực Nguyệt U Minh Vực »', element: 'Minh Vực', is_unique: true,
    buffs: { lifestealPct: 0.25, shieldPiercePct: 0.41 },
    debuffs: { healReductionPct: 0.44, shieldDecayPct: 0.26 },
    buff_desc: '+25% Hút Máu & +41% Xuyên Khiên. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Giảm 44% Hồi Máu & Bào Mòn 26% Khiên/hiệp (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_u_12', name: '« Tu La Huyết Hải Sát Phạt Vực »', element: 'Minh Vực', is_unique: true,
    buffs: { lifestealPct: 0.26, defPiercePct: 0.42 },
    debuffs: { dotMaxHpPct: 0.12, maxHpCutPct: 0.20, healReductionPct: 0.36 },
    buff_desc: '+26% Hút Máu & +42% Xuyên DEF. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Đốt 12% HP/hiệp, Cắt 20% Trần HP & Giảm 36% Hồi Máu (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_u_13', name: '« Tịch Diệt Bỉ Ngạn U Hồn Vực »', element: 'Minh Vực', is_unique: true,
    buffs: { reflectResistPct: 0.42, dotResistPct: 0.34 },
    debuffs: { dotMaxHpPct: 0.12, healReductionPct: 0.42, enemyShieldCapReductionPct: 0.16 },
    buff_desc: '+42% Kháng Phản Đòn & +34% Kháng DoT. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Đốt 12% HP/hiệp, Giảm 42% Hồi Máu & Giảm 16% Trần Khiên (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_n_4', name: '« U Ám Dạ Ảnh Minh Vực »', element: 'Minh Vực', is_unique: false,
    buffs: { lifestealPct: 0.22, reflectResistPct: 0.38 },
    debuffs: { healReductionPct: 0.38, maxHpCutPct: 0.20 },
    buff_desc: '+22% Hút Máu & +38% Kháng Phản Đòn.',
    debuff_desc: 'Giảm 38% Hồi Máu & Cắt 20% Trần HP Tối Đa (Xuyên Kháng Vực 65%).',
  },
  {
    id: 'domain_v30_n_5', name: '« Hàn Đàm Quỷ Hỏa Minh Vực »', element: 'Minh Vực', is_unique: false,
    buffs: { lifestealPct: 0.21, dotResistPct: 0.39 },
    debuffs: { dotMaxHpPct: 0.10, healReductionPct: 0.44 },
    buff_desc: '+21% Hút Máu & +39% Kháng DoT.',
    debuff_desc: 'Đốt 10% HP/hiệp & Giảm 44% Hồi Máu (Xuyên Kháng Vực 65%).',
  },

  // ---- HUYỄN VỰC (4U + 2N = 6) ----
  {
    id: 'domain_v30_u_14', name: '« Kính Hoa Thủy Nguyệt Vạn Tượng Vực »', element: 'Huyễn Vực', is_unique: true,
    buffs: { dodgeBonusPct: 0.21, reflectResistPct: 0.44 },
    debuffs: { accuracyDownPct: 0.32, critTakenBonusPct: 0.34 },
    buff_desc: '+21% Né tránh & +44% Kháng Phản Đòn. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Giảm 32% Chính Xác & Địch nhận +34% ST Bạo (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_u_15', name: '« Thời Không Mộng Điệp Mê Cung Vực »', element: 'Huyễn Vực', is_unique: true,
    buffs: { dodgeBonusPct: 0.21, haxProcBonusPct: 0.26, dodgeIgnorePct: 0.20 },
    debuffs: { accuracyDownPct: 0.30, haxFailPct: 0.26, maxHpCutPct: 0.14 },
    buff_desc: '+21% Né tránh, +26% Tỷ Lệ HAX & Bỏ qua 20% Né Địch. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Giảm 30% Chính Xác, 26% Xịt HAX Địch & Cắt 14% Trần HP (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_u_16', name: '« Cửu Vĩ Mị Ảnh Hồng Trần Vực »', element: 'Huyễn Vực', is_unique: true,
    buffs: { dodgeBonusPct: 0.21, critResistPct: 0.44 },
    debuffs: { accuracyDownPct: 0.32, healReductionPct: 0.38 },
    buff_desc: '+21% Né tránh & +44% Kháng Bạo Kích. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Giảm 32% Chính Xác & Giảm 38% Hồi Máu (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_u_17', name: '« Hải Thị Thận Lâu Thương Hải Vực »', element: 'Huyễn Vực', is_unique: true,
    buffs: { dodgeBonusPct: 0.21, controlResistPct: 0.45 },
    debuffs: { haxFailPct: 0.25, enemyShieldCapReductionPct: 0.41 },
    buff_desc: '+21% Né tránh & +45% Kháng Khống Chế. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: '25% Xịt HAX Địch & Giảm 41% Trần Khiên Địch (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_n_6', name: '« Vụ Ảo Thanh Lam Huyễn Vực »', element: 'Huyễn Vực', is_unique: false,
    buffs: { dodgeBonusPct: 0.19, dotResistPct: 0.40 },
    debuffs: { accuracyDownPct: 0.28, haxFailPct: 0.22 },
    buff_desc: '+19% Né tránh & +40% Kháng DoT.',
    debuff_desc: 'Giảm 28% Chính Xác & 22% Xịt HAX Địch (Xuyên Kháng Vực 65%).',
  },
  {
    id: 'domain_v30_n_7', name: '« Mộng Ảnh Hoa Vũ Huyễn Vực »', element: 'Huyễn Vực', is_unique: false,
    buffs: { dodgeBonusPct: 0.18, haxDamageBonusPct: 0.36 },
    debuffs: { accuracyDownPct: 0.28, shieldDecayPct: 0.28 },
    buff_desc: '+18% Né tránh & +36% ST Kỹ Năng/HAX.',
    debuff_desc: 'Giảm 28% Chính Xác & Bào Mòn 28% Khiên/hiệp (Xuyên Kháng Vực 65%).',
  },

  // ---- THÁNH VỰC (4U + 2N = 6) ----
  {
    id: 'domain_v30_u_18', name: '« Cửu Thiên Thánh Quang Đế Điện Vực »', element: 'Thánh Vực', is_unique: true,
    buffs: { cleansePerTurn: 1, controlResistPct: 0.44, trueDmgResistPct: 0.28 },
    debuffs: { critTakenBonusPct: 0.34, healReductionPct: 0.36 },
    buff_desc: 'Thanh tẩy 1 debuff/hiệp, +44% Kháng Khống Chế & +28% Kháng ST Chuẩn. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Địch nhận +34% ST Bạo & Giảm 36% Hồi Máu (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_u_19', name: '« Hồng Mông Sáng Thế Thánh Đạo Vực »', element: 'Thánh Vực', is_unique: true,
    buffs: { cleansePerTurn: 1, defPiercePct: 0.41, shieldStrengthBonusPct: 0.32 },
    debuffs: { defReductionPct: 0.34, maxHpCutPct: 0.18, haxFailPct: 0.18 },
    buff_desc: 'Thanh tẩy 1 debuff/hiệp, +41% Xuyên DEF & +32% Độ Dày Khiên. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Giảm 34% DEF, Cắt 18% Trần HP & 18% Xịt HAX Địch (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_u_20', name: '« Thái Dương Thánh Ca Chúc Phúc Vực »', element: 'Thánh Vực', is_unique: true,
    buffs: { cleansePerTurn: 1, haxDamageBonusPct: 0.34, critResistPct: 0.36 },
    debuffs: { dotMaxHpPct: 0.12, critTakenBonusPct: 0.34, shieldDecayPct: 0.22 },
    buff_desc: 'Thanh tẩy 1 debuff/hiệp, +34% ST Kỹ Năng/HAX & +36% Kháng Bạo. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Đốt 12% HP/hiệp, Địch nhận +34% ST Bạo & Bào Mòn 22% Khiên (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_u_21', name: '« Bất Diệt Thánh Thành Thủ Hộ Vực »', element: 'Thánh Vực', is_unique: true,
    buffs: { shieldStrengthBonusPct: 0.40, reflectResistPct: 0.36 },
    debuffs: { enemyShieldCapReductionPct: 0.38, maxHpCutPct: 0.18, accuracyDownPct: 0.14 },
    buff_desc: '+40% Độ Dày Khiên & +36% Kháng Phản Đòn. + Áp Chế 6% Buff Vực địch.',
    debuff_desc: 'Giảm 38% Trần Khiên, Cắt 18% Trần HP & Giảm 14% Chính Xác (Xuyên Kháng Vực 72%).',
  },
  {
    id: 'domain_v30_n_8', name: '« Thanh Tịnh Bạch Liên Thánh Vực »', element: 'Thánh Vực', is_unique: false,
    buffs: { cleansePerTurn: 1, controlResistPct: 0.36, shieldStrengthBonusPct: 0.28 },
    debuffs: { healReductionPct: 0.38, maxHpCutPct: 0.16 },
    buff_desc: 'Thanh tẩy 1 debuff/hiệp, +36% Kháng Khống Chế & +28% Độ Dày Khiên.',
    debuff_desc: 'Giảm 38% Hồi Máu & Cắt 16% Trần HP Tối Đa (Xuyên Kháng Vực 65%).',
  },
  {
    id: 'domain_v30_n_9', name: '« Quang Minh Hiểu Nhật Thánh Vực »', element: 'Thánh Vực', is_unique: false,
    buffs: { trueDmgResistPct: 0.34, critResistPct: 0.32 },
    debuffs: { critTakenBonusPct: 0.30, enemyShieldCapReductionPct: 0.28 },
    buff_desc: '+34% Kháng ST Chuẩn & +32% Kháng Bạo Kích.',
    debuff_desc: 'Địch nhận +30% ST Bạo & Giảm 28% Trần Khiên (Xuyên Kháng Vực 65%).',
  },
];

export const V30_DOMAINS = V30_LINH_VUC_DEFS.map((d) => ({
  domain_id: d.id,
  name: d.name,
  element: d.element,
  rarity: d.is_unique ? 'Tối Thượng' : 'Thần Thoại',
  rarity_key: 'mythic',
  is_unique: d.is_unique,
  is_v30_domain: true,
  base_energy: d.is_unique ? 8 : 7,
  enemy_active_debuff_pierce: d.is_unique ? 0.72 : 0.65,
  enemy_buff_suppression: d.is_unique ? 0.06 : 0,
  buffs: d.buffs,
  debuffs: d.debuffs,
  buff_desc: d.buff_desc,
  debuff_desc: d.debuff_desc,
  is_domain: true,
  category: 'domain',
  dao_ap: {
    durationTurns: d.is_unique ? 3 : 2,
    scaleFactor: d.is_unique ? 1.34 : 1.29,
    label: `Đạo Áp • ${d.name.replace(/[«»]/g, '').trim()}`,
  },
  file: `domains/${d.id}.webp`,
  drop_rate: 0.6,
}));

// =========================================================================
// 4. 15 THẦN THỨC MỚI (+20% POWER • 11 ĐỘC NHẤT + 4 THƯỜNG • 100% UNIQUE keySetSig)
// =========================================================================
const V30_SENSE_DEFS = [
  {
    id: 'sense_v30_u_1', name: '« Kiếm Tâm Thông Minh Thần Thức »', element: 'Kiếm Vực', is_unique: true,
    bonus_energy: 6, buff_boost_pct: 0.24, clash_resist_chance: 0.78,
    extra_buffs: { defPiercePct: 0.18, dodgeBonusPct: 0.12 },
    desc: '+6 Linh Mạch tối đa, +24% Cường Hóa Buff Vực, 78% Kháng Trừ Linh Mạch Khắc Vực, +18% Xuyên DEF & +12% Né tránh.',
  },
  {
    id: 'sense_v30_u_2', name: '« Trảm Hồn Đoạn Niệm Kiếm Thức »', element: 'Kiếm Vực', is_unique: true,
    bonus_energy: 7, buff_boost_pct: 0.25, clash_resist_chance: 0.80,
    extra_buffs: { defPiercePct: 0.17, reflectResistPct: 0.15 },
    desc: '+7 Linh Mạch tối đa, +25% Cường Hóa Buff Vực, 80% Kháng Trừ Linh Mạch Khắc Vực, +17% Xuyên DEF & +15% Kháng Phản Đòn.',
  },
  {
    id: 'sense_v30_u_3', name: '« Vô Thượng Kiếm Đế Uy Áp Thức »', element: 'Kiếm Vực', is_unique: true,
    bonus_energy: 7, buff_boost_pct: 0.26, clash_resist_chance: 0.84,
    extra_buffs: { defPiercePct: 0.18, defToAtkPct: 0.14 },
    desc: '+7 Linh Mạch tối đa, +26% Cường Hóa Buff Vực, 84% Kháng Trừ Linh Mạch Khắc Vực, +18% Xuyên DEF & Chuyển 14% DEF thành ATK.',
  },
  {
    id: 'sense_v30_u_4', name: '« Thiên Cơ Diễn Toán Bát Quái Thức »', element: 'Trận Vực', is_unique: true,
    bonus_energy: 7, buff_boost_pct: 0.25, clash_resist_chance: 0.82,
    extra_buffs: { defToAtkPct: 0.16, haxProcBonusPct: 0.15 },
    desc: '+7 Linh Mạch tối đa, +25% Cường Hóa Buff Vực, 82% Kháng Trừ Linh Mạch Khắc Vực, Chuyển 16% DEF thành ATK & +15% Tỷ Lệ HAX.',
  },
  {
    id: 'sense_v30_u_5', name: '« Côn Lôn Bất Động Tâm Ấn Thức »', element: 'Trận Vực', is_unique: true,
    bonus_energy: 7, buff_boost_pct: 0.26, clash_resist_chance: 0.84,
    extra_buffs: { controlResistPct: 0.18, defToAtkPct: 0.14 },
    desc: '+7 Linh Mạch tối đa, +26% Cường Hóa Buff Vực, 84% Kháng Trừ Linh Mạch Khắc Vực, +18% Kháng Khống Chế & Chuyển 14% DEF thành ATK.',
  },
  {
    id: 'sense_v30_n_1', name: '« Ngưng Thần Định Trận Linh Thức »', element: 'Trận Vực', is_unique: false,
    bonus_energy: 5, buff_boost_pct: 0.19, clash_resist_chance: 0.56,
    extra_buffs: { dotResistPct: 0.09, shieldStrengthBonusPct: 0.08 },
    desc: '+5 Linh Mạch tối đa, +19% Cường Hóa Buff Vực, 56% Kháng Trừ Linh Mạch Khắc Vực, +9% Kháng DoT & +8% Độ Dày Khiên.',
  },
  {
    id: 'sense_v30_u_6', name: '« U Minh Nhiếp Hồn Tịch Diệt Thức »', element: 'Minh Vực', is_unique: true,
    bonus_energy: 6, buff_boost_pct: 0.24, clash_resist_chance: 0.80,
    extra_buffs: { lifestealPct: 0.14, shieldPiercePct: 0.17 },
    desc: '+6 Linh Mạch tối đa, +24% Cường Hóa Buff Vực, 80% Kháng Trừ Linh Mạch Khắc Vực, +14% Hút Máu & +17% Xuyên Khiên.',
  },
  {
    id: 'sense_v30_u_7', name: '« Luân Hồi Minh Vương Phán Thức »', element: 'Minh Vực', is_unique: true,
    bonus_energy: 7, buff_boost_pct: 0.25, clash_resist_chance: 0.82,
    extra_buffs: { dotResistPct: 0.18, lifestealPct: 0.14 },
    desc: '+7 Linh Mạch tối đa, +25% Cường Hóa Buff Vực, 82% Kháng Trừ Linh Mạch Khắc Vực, +18% Kháng DoT & +14% Hút Máu.',
  },
  {
    id: 'sense_v30_n_2', name: '« Dạ Mục Dò Hồn Minh Thức »', element: 'Minh Vực', is_unique: false,
    bonus_energy: 5, buff_boost_pct: 0.20, clash_resist_chance: 0.58,
    extra_buffs: { lifestealPct: 0.08, trueDmgResistPct: 0.09 },
    desc: '+5 Linh Mạch tối đa, +20% Cường Hóa Buff Vực, 58% Kháng Trừ Linh Mạch Khắc Vực, +8% Hút Máu & +9% Kháng ST Chuẩn.',
  },
  {
    id: 'sense_v30_u_8', name: '« Mộng Điệp Xuyên Không Huyễn Thức »', element: 'Huyễn Vực', is_unique: true,
    bonus_energy: 6, buff_boost_pct: 0.25, clash_resist_chance: 0.82,
    extra_buffs: { dodgeBonusPct: 0.11, dodgeIgnorePct: 0.20 },
    desc: '+6 Linh Mạch tối đa, +25% Cường Hóa Buff Vực, 82% Kháng Trừ Linh Mạch Khắc Vực, +11% Né tránh & Bỏ qua 20% Né Địch.',
  },
  {
    id: 'sense_v30_u_9', name: '« Cửu Vĩ Huyễn Tâm Mị Hoặc Thức »', element: 'Huyễn Vực', is_unique: true,
    bonus_energy: 7, buff_boost_pct: 0.26, clash_resist_chance: 0.83,
    extra_buffs: { dodgeBonusPct: 0.12, lifestealPct: 0.18 },
    desc: '+7 Linh Mạch tối đa, +26% Cường Hóa Buff Vực, 83% Kháng Trừ Linh Mạch Khắc Vực, +12% Né tránh & +18% Hút Máu.',
  },
  {
    id: 'sense_v30_n_3', name: '« Thủy Kính Ánh Nguyệt Huyễn Thức »', element: 'Huyễn Vực', is_unique: false,
    bonus_energy: 5, buff_boost_pct: 0.21, clash_resist_chance: 0.60,
    extra_buffs: { dodgeBonusPct: 0.07, dotResistPct: 0.11 },
    desc: '+5 Linh Mạch tối đa, +21% Cường Hóa Buff Vực, 60% Kháng Trừ Linh Mạch Khắc Vực, +7% Né tránh & +11% Kháng DoT.',
  },
  {
    id: 'sense_v30_u_10', name: '« Thánh Quang Toàn Tri Thiên Mục Thức »', element: 'Thánh Vực', is_unique: true,
    bonus_energy: 7, buff_boost_pct: 0.25, clash_resist_chance: 0.83,
    extra_buffs: { cleansePerTurn: 1, controlResistPct: 0.16, trueDmgResistPct: 0.16 },
    desc: '+7 Linh Mạch tối đa, +25% Cường Hóa Buff Vực, 83% Kháng Trừ Linh Mạch Khắc Vực, Thanh tẩy 1 debuff/hiệp, +16% Kháng Khống Chế & +16% Kháng ST Chuẩn.',
  },
  {
    id: 'sense_v30_u_11', name: '« Hồng Mông Đạo Tâm Sáng Thế Thức »', element: 'Thánh Vực', is_unique: true,
    bonus_energy: 7, buff_boost_pct: 0.26, clash_resist_chance: 0.84,
    extra_buffs: { cleansePerTurn: 1, shieldStrengthBonusPct: 0.17, reflectResistPct: 0.15 },
    desc: '+7 Linh Mạch tối đa, +26% Cường Hóa Buff Vực, 84% Kháng Trừ Linh Mạch Khắc Vực, Thanh tẩy 1 debuff/hiệp, +17% Độ Dày Khiên & +15% Kháng Phản Đòn.',
  },
  {
    id: 'sense_v30_n_4', name: '« Minh Tâm Tịnh Niệm Thánh Thức »', element: 'Thánh Vực', is_unique: false,
    bonus_energy: 6, buff_boost_pct: 0.23, clash_resist_chance: 0.62,
    extra_buffs: { critResistPct: 0.09, dotResistPct: 0.09 },
    desc: '+6 Linh Mạch tối đa, +23% Cường Hóa Buff Vực, 62% Kháng Trừ Linh Mạch Khắc Vực, +9% Kháng Bạo & +9% Kháng DoT.',
  },
];

export const V30_DIVINE_SENSES = V30_SENSE_DEFS.map((s) => ({
  sense_id: s.id,
  name: s.name,
  element: s.element,
  rarity: s.is_unique ? 'Tối Thượng' : 'Thần Thoại',
  rarity_key: 'mythic',
  is_unique: s.is_unique,
  is_v30_domain: true,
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

// =========================================================================
// 5. 15 THẦN CẢNH MỚI (+20% POWER • 10 ĐỘC NHẤT + 5 THƯỜNG • 100% UNIQUE 3-KEY)
// =========================================================================
const V30_REALM_DEFS = [
  {
    id: 'realm_v30_u_1', name: '« Kiếm Trủng Cửu Thiên Thần Cảnh »', element: 'Kiếm Vực', is_unique: true,
    debuff_boost_pct: 0.33,
    extra_debuffs: { defReductionPct: 0.24, critTakenBonusPct: 0.21, shieldDecayPct: 0.15 },
    desc: 'Tăng +33% Cường Hóa Debuff Vực, Giảm 24% DEF, Địch nhận +21% ST Bạo & Bào Mòn 15% Khiên/hiệp.',
  },
  {
    id: 'realm_v30_u_2', name: '« Tử Tiêu Lôi Kiếm Đế Cảnh »', element: 'Kiếm Vực', is_unique: true,
    debuff_boost_pct: 0.34,
    extra_debuffs: { defReductionPct: 0.24, critTakenBonusPct: 0.20, haxFailPct: 0.16 },
    desc: 'Tăng +34% Cường Hóa Debuff Vực, Giảm 24% DEF, Địch nhận +20% ST Bạo & 16% Xịt HAX Địch.',
  },
  {
    id: 'realm_v30_n_1', name: '« Thanh Phong Kiếm Cốc Thần Cảnh »', element: 'Kiếm Vực', is_unique: false,
    debuff_boost_pct: 0.28,
    extra_debuffs: { defReductionPct: 0.20, accuracyDownPct: 0.14, critTakenBonusPct: 0.14 },
    desc: 'Tăng +28% Cường Hóa Debuff Vực, Giảm 20% DEF, Giảm 14% Chính Xác & Địch nhận +14% ST Bạo.',
  },
  {
    id: 'realm_v30_u_3', name: '« Thiên Đạo Bát Quái Đế Cung Cảnh »', element: 'Trận Vực', is_unique: true,
    debuff_boost_pct: 0.35,
    extra_debuffs: { enemyShieldCapReductionPct: 0.24, defReductionPct: 0.21, haxFailPct: 0.16 },
    desc: 'Tăng +35% Cường Hóa Debuff Vực, Giảm 24% Trần Khiên, Giảm 21% DEF & 16% Xịt HAX Địch.',
  },
  {
    id: 'realm_v30_u_4', name: '« Côn Lôn Tổ Mạch Long Sơn Cảnh »', element: 'Trận Vực', is_unique: true,
    debuff_boost_pct: 0.35,
    extra_debuffs: { enemyShieldCapReductionPct: 0.25, defReductionPct: 0.21, maxHpCutPct: 0.16 },
    desc: 'Tăng +35% Cường Hóa Debuff Vực, Giảm 25% Trần Khiên, Giảm 21% DEF & Cắt 16% Trần HP.',
  },
  {
    id: 'realm_v30_n_2', name: '« Linh Tuyền Tụ Khí Trận Cảnh »', element: 'Trận Vực', is_unique: false,
    debuff_boost_pct: 0.29,
    extra_debuffs: { enemyShieldCapReductionPct: 0.20, accuracyDownPct: 0.14, shieldDecayPct: 0.14 },
    desc: 'Tăng +29% Cường Hóa Debuff Vực, Giảm 20% Trần Khiên, Giảm 14% Chính Xác & Bào Mòn 14% Khiên.',
  },
  {
    id: 'realm_v30_u_5', name: '« Hoàng Tuyền U Đô Minh Đế Cảnh »', element: 'Minh Vực', is_unique: true,
    debuff_boost_pct: 0.35,
    extra_debuffs: { healReductionPct: 0.34, dotMaxHpPct: 0.10, maxHpCutPct: 0.17 },
    desc: 'Tăng +35% Cường Hóa Debuff Vực, Giảm 34% Hồi Máu, Đốt 10% HP/hiệp & Cắt 17% Trần HP.',
  },
  {
    id: 'realm_v30_u_6', name: '« Vĩnh Dạ Huyết Nguyệt Cổ Thành Cảnh »', element: 'Minh Vực', is_unique: true,
    debuff_boost_pct: 0.35,
    extra_debuffs: { healReductionPct: 0.34, dotMaxHpPct: 0.10, shieldDecayPct: 0.17 },
    desc: 'Tăng +35% Cường Hóa Debuff Vực, Giảm 34% Hồi Máu, Đốt 10% HP/hiệp & Bào Mòn 17% Khiên.',
  },
  {
    id: 'realm_v30_n_3', name: '« U Cốc Dạ Đăng Minh Cảnh »', element: 'Minh Vực', is_unique: false,
    debuff_boost_pct: 0.30,
    extra_debuffs: { healReductionPct: 0.24, dotMaxHpPct: 0.08, defReductionPct: 0.16 },
    desc: 'Tăng +30% Cường Hóa Debuff Vực, Giảm 24% Hồi Máu, Đốt 8% HP/hiệp & Giảm 16% DEF.',
  },
  {
    id: 'realm_v30_u_7', name: '« Tinh Hải Mộng Điệp Hư Vô Cảnh »', element: 'Huyễn Vực', is_unique: true,
    debuff_boost_pct: 0.35,
    extra_debuffs: { accuracyDownPct: 0.24, haxFailPct: 0.20, maxHpCutPct: 0.17 },
    desc: 'Tăng +35% Cường Hóa Debuff Vực, Giảm 24% Chính Xác, 20% Xịt HAX Địch & Cắt 17% Trần HP.',
  },
  {
    id: 'realm_v30_u_8', name: '« Thương Minh Bồng Lai Tiên Đảo Cảnh »', element: 'Huyễn Vực', is_unique: true,
    debuff_boost_pct: 0.36,
    extra_debuffs: { accuracyDownPct: 0.22, haxFailPct: 0.19, critTakenBonusPct: 0.21 },
    desc: 'Tăng +36% Cường Hóa Debuff Vực, Giảm 22% Chính Xác, 19% Xịt HAX & Địch nhận +21% ST Bạo.',
  },
  {
    id: 'realm_v30_n_4', name: '« Nguyệt Ảnh Hoa Lâm Huyễn Cảnh »', element: 'Huyễn Vực', is_unique: false,
    debuff_boost_pct: 0.31,
    extra_debuffs: { accuracyDownPct: 0.16, haxFailPct: 0.14, healReductionPct: 0.19 },
    desc: 'Tăng +31% Cường Hóa Debuff Vực, Giảm 16% Chính Xác, 14% Xịt HAX & Giảm 19% Hồi Máu.',
  },
  {
    id: 'realm_v30_u_9', name: '« Cửu Thiên Thánh Giới Thiên Cung Cảnh »', element: 'Thánh Vực', is_unique: true,
    debuff_boost_pct: 0.36,
    extra_debuffs: { healReductionPct: 0.26, enemyShieldCapReductionPct: 0.20, critTakenBonusPct: 0.16 },
    desc: 'Tăng +36% Cường Hóa Debuff Vực, Giảm 26% Hồi Máu, Giảm 20% Trần Khiên & Địch nhận +16% ST Bạo.',
  },
  {
    id: 'realm_v30_u_10', name: '« Hồng Mông Thái Sơ Sáng Thế Cảnh »', element: 'Thánh Vực', is_unique: true,
    debuff_boost_pct: 0.36,
    extra_debuffs: { maxHpCutPct: 0.20, enemyShieldCapReductionPct: 0.23, haxFailPct: 0.19 },
    desc: 'Tăng +36% Cường Hóa Debuff Vực, Cắt 20% Trần HP, Giảm 23% Trần Khiên & 19% Xịt HAX Địch.',
  },
  {
    id: 'realm_v30_n_5', name: '« Bạch Ngọc Tiên Đàn Thánh Cảnh »', element: 'Thánh Vực', is_unique: false,
    debuff_boost_pct: 0.32,
    extra_debuffs: { healReductionPct: 0.22, maxHpCutPct: 0.14, shieldDecayPct: 0.13 },
    desc: 'Tăng +32% Cường Hóa Debuff Vực, Giảm 22% Hồi Máu, Cắt 14% Trần HP & Bào Mòn 13% Khiên.',
  },
];

export const V30_DIVINE_REALMS = V30_REALM_DEFS.map((r) => ({
  realm_id: r.id,
  name: r.name,
  element: r.element,
  rarity: r.is_unique ? 'Tối Thượng' : 'Thần Thoại',
  rarity_key: 'mythic',
  is_unique: r.is_unique,
  is_v30_domain: true,
  debuff_boost_pct: r.debuff_boost_pct,
  extra_debuffs: r.extra_debuffs,
  desc: r.desc,
  is_realm: true,
  category: 'realm',
  file: `domains/${r.id}.webp`,
  drop_rate: 0.6,
}));

export const V30_PLACEHOLDER_EMOJI_FALLBACKS = Object.freeze({
  ...Object.fromEntries(
    V30_WEAPON_SPECS.flatMap((w, idx) => {
      const fb = V30_WEAPON_FALLBACK_POOL[idx % V30_WEAPON_FALLBACK_POOL.length];
      return [
        [w.item_id, fb],
        [`${w.item_id}_evo`, `${fb}_evo`],
      ];
    }),
  ),
  ...Object.fromEntries(
    V30_LINH_VUC_DEFS.map((d) => [d.id, V30_DOMAIN_FALLBACK_BY_ELEMENT[d.element] || 'domain_unique_16']),
  ),
  ...Object.fromEntries(
    V30_SENSE_DEFS.map((s, idx) => [s.id, s.is_unique ? `sense_unique_${(idx % 12) + 1}` : `sense_mythic_${(idx % 5) + 33}`]),
  ),
  ...Object.fromEntries(
    V30_REALM_DEFS.map((r, idx) => [r.id, r.is_unique ? `realm_unique_${(idx % 12) + 1}` : `realm_mythic_${(idx % 5) + 33}`]),
  ),
});
