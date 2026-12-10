/**
 * src/data/v26SignatureRelicsCatalog.js
 * Danh mục chuẩn (Single Source of Truth) cho 123 Cứu Cực Thần Khí Chuyên Vũ (Signature Relics)
 * = 41 Linh Thú Chủ Nhân (35 Kemonomimi + 5 Nữ Tinh Linh + 1 Cửu Vĩ Hồng Hồ độc quyền Fuyumi) × 3 Ô (weapon / gem / soul).
 *
 * - 120 món Cứu Cực công khai (drop_rate: 0 ở /roll thường — chỉ rơi từ Đài Quay Trấn!).
 * - 3 món Cứu Cực độc quyền Fuyumi (`is_exclusive_fuyumi: true`, `drop_rate: 0` mọi nơi).
 * - 3 Dạng Thức Tỉnh:
 *   + Dạng 1 (0 TT): Nguyên Bản Cứu Cực — Nội tại HAX Chuyên Vũ đồng điệu cơ chế Pet chủ nhân.
 *   + Dạng 2 (20 TT, cần Pet Chân Thần+): Thức Tỉnh Chân Thần — Mở khóa Tuyệt Kỹ Trấn Bảo v1 (`ultimateEngine.js`).
 *   + Dạng 3 (40 TT, cần Pet Hồn Nguyên): Đỉnh Cao Hồn Nguyên — Chỉ số tối đa (+35% trở lên so với Chân Thần đỉnh nhất),
 *     Tuyệt Kỹ Trấn Bảo v2 & Thần Kỹ Sáng Thế Trấn Bảo 3 Trục (Weapon = Công/Trảm, Gem = Hộ/Kiên, Soul = Vực/Nhịp).
 * - Quy tắc Ver 2.5B (Mở Trấn & Tinh Luyện R1-R5):
 *   + Tinh Luyện (Refinement R1..R5): Trùng Trấn Bảo tự cộng +1 tầng Tinh Luyện (1.00x / 1.06x / 1.12x / 1.18x / 1.25x chỉ số & +0..+4% Crit cho Vũ Khí/Chiến Hồn).
 *   + Khác Chủ Nhân (Off-Owner — Bậc 1): Giữ 100% chỉ số Dạng 1 × Tinh Luyện (R1..R5) + 100% nội tại HAX Dạng 1 (khóa Dạng 2/3, Tuyệt Kỹ, Thần Kỹ Sáng Thế và Bộ Trấn; riêng 3 món độc quyền Fuyumi không kích HAX khi Khác Chủ).
 * - Tuyệt đối 0 Unicode pictograph emojis.
 */

export const FUYUMI_LEGACY_TRU_TIEN_IDS = Object.freeze([
  'weapon_mythic_1',
  'gem_mythic_3',
  'soul_mythic_1',
]);

export const SIGNATURE_MAX_REFINE = 5;
export const SIGNATURE_OFF_OWNER_STAT_MULT = 1.0;
export const SIGNATURE_WRONG_PET_STAT_MULT = SIGNATURE_OFF_OWNER_STAT_MULT;
export const SIGNATURE_OFF_OWNER_LABEL = '(Khác Chủ — Bậc 1)';
export const SIGNATURE_WRONG_PET_LABEL = SIGNATURE_OFF_OWNER_LABEL;

export const SIGNATURE_REFINEMENT_CONFIG = Object.freeze({
  1: Object.freeze({ refine: 1, code: 'R1', label: 'Tinh Luyện 1 (R1)', statMult: 1.00, critBonus: 0 }),
  2: Object.freeze({ refine: 2, code: 'R2', label: 'Tinh Luyện 2 (R2)', statMult: 1.06, critBonus: 1 }),
  3: Object.freeze({ refine: 3, code: 'R3', label: 'Tinh Luyện 3 (R3)', statMult: 1.12, critBonus: 2 }),
  4: Object.freeze({ refine: 4, code: 'R4', label: 'Tinh Luyện 4 (R4)', statMult: 1.18, critBonus: 3 }),
  5: Object.freeze({ refine: 5, code: 'R5', label: 'Tinh Luyện 5 (R5 MAX)', statMult: 1.25, critBonus: 4 }),
});

export const SIGNATURE_STAGE_CONFIG = Object.freeze({
  1: Object.freeze({
    stage: 1,
    code: 's1',
    label: 'Dạng 1 — Nguyên Bản Cứu Cực',
    shortLabel: 'Dạng 1: Nguyên Bản',
    ttCost: 0,
    requiredRealm: 'any',
    requiredRealmLabel: 'Sở hữu Linh Thú chủ nhân',
    statMult: 1.0,
    unlocksUltimate: false,
    unlocksGenesis: false,
  }),
  2: Object.freeze({
    stage: 2,
    code: 's2',
    label: 'Dạng 2 — Thức Tỉnh Chân Thần',
    shortLabel: 'Dạng 2: Thức Tỉnh',
    ttCost: 20,
    requiredRealm: 'chan_than',
    requiredRealmLabel: 'Linh Thú chủ nhân đạt Chân Thần+',
    statMult: 1.2,
    unlocksUltimate: true,
    unlocksGenesis: false,
  }),
  3: Object.freeze({
    stage: 3,
    code: 's3',
    label: 'Dạng 3 — Đỉnh Cao Hồn Nguyên',
    shortLabel: 'Dạng 3: Hồn Nguyên',
    ttCost: 40,
    requiredRealm: 'hon_nguyen',
    requiredRealmLabel: 'Linh Thú chủ nhân đạt Hồn Nguyên',
    statMult: 1.42,
    unlocksUltimate: true,
    unlocksGenesis: true,
  }),
});

/**
 * 41 Chủ Nhân × 3 Trấn Bảo (khớp 1:1 Pack 2 Art Prompt JSON).
 * Mỗi Pet mang một bộ 3 cơ chế đồng điệu riêng (Weapon = Công/Đột Phá, Gem = Hộ/Phòng Ngự, Soul = Vực/Nhịp/Duy Trì),
 * không dùng filler chung chung và 100% key HAX đều được battleEngine tiêu thụ trực tiếp.
 */
const SIGNATURE_OWNER_SPECS = [
  {
    pet: 'cuu_vi_hong_ho',
    petName: 'Cửu Vĩ Hồng Hồ',
    element: 'Hỗn Độn',
    excl: true,
    weaponName: '« Cửu Vĩ Hồng Mông Tru Tiên Đế Kiếm »',
    gemName: '« Cửu Vĩ Thiên Hồ Sáng Thế Thần Ngọc »',
    soulName: '« Cửu Vĩ Hồng Mông Vạn Pháp Đế Hồn »',
    wSkill: 'Hồng Mông Tru Tiên Đế Trảm',
    wDesc: 'Kế thừa & thăng hoa Tru Tiên: xuyên 75% khiên, khóa Khiên & Bất Tử đầu trận, xuyên 58% DEF, bỏ qua 22% giảm ST địch & Crit cộng 24% ATK ST chuẩn.',
    wHax: { defPiercePct: 0.58, shieldPiercePct: 0.75, ignoreEnemyDmgRedPct: 0.22, critBonusTrueAtkPct: 0.24 },
    wUlt: { name: 'Tru Tiên Hồng Mông Cửu Kiếm', atkRatio: 2.35, trueAtkRatio: 0.65, defPierce: 0.72, shieldPierce: 0.75, stripBuffCount: 2 },
    wGen: { name: 'Đế Kiếm Khai Nguyên Luật', kind: 'sovereign_tru_tien_law', dmgMult: 0.26, trueAtkPct: 0.28, desc: 'Trục Vũ Khí: Mọi đòn công khắc ấn Tru Tiên Đế Luật, gia tăng +26% sát thương thực chiến & bồi thêm 28% ATK sát thương chuẩn xuyên mọi tầng giáp.' },
    gSkill: 'Thiên Hồ Sáng Thế Bất Hoại',
    gDesc: 'Đầu trận tạo khiên 115% HP (giảm thêm 24% ST khi còn khiên), giảm 34% sát thương nhận vào, kháng 36% sát thương chuẩn & chặn kết liễu tức thì.',
    gHax: { startShieldPct: 1.15, dmgRedPct: 0.34, trueDmgResistPct: 0.36, executeBlock: true, shieldActiveDmgRedPct: 0.24 },
    gUlt: { name: 'Sáng Thế Cửu Vĩ Thánh Thuẫn', shieldPct: 0.55, healPct: 0.26, cleanseAll: true, trueDmgResistBuffPct: 0.25, trueDmgResistBuffTurns: 2 },
    gGen: { name: 'Thần Ngọc Vạn Kiếp Thủ Hộ', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.20, turnShieldPct: 0.14, desc: 'Trục Bảo Ngọc: Dựng kết giới Thiên Hồ Sáng Thế giảm 20% mọi sát thương dội vào & tự tái tạo 14% MaxHP khiên mỗi hiệp.' },
    sSkill: 'Hồng Mông Vạn Pháp Quy Tông',
    sDesc: 'Miễn nhiễm khống chế toàn diện, hồi 14% HP/hiệp, thanh tẩy 1 debuff, 35% Mị Hoặc & tăng +16% tốc độ vĩnh viễn.',
    sHax: { ccImmuneAll: true, turnHealPct: 0.14, turnCleanse: 1, permanentSpdBonusPct: 0.16, charmPct: 0.35 },
    sUlt: { name: 'Vạn Pháp Hồng Mông Đạo Luật', atkBuffPct: 0.25, spdBuffPct: 0.22, atkBuffTurns: 2, spdBuffTurns: 2, addLinhMach: 2, healPct: 0.20 },
    sGen: { name: 'Đế Hồn Khai Vực Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.12, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Cứ 2 hiệp tự sinh +1 Linh Mạch, tăng +12% nhịp SPD và rút ngắn hồi chiêu Tuyệt Kỹ của Cửu Vĩ Hồng Hồ.' },
  },
  {
    pet: 'hong_mong_cuu_vy_tien',
    petName: 'Hồng Mông Cửu Vĩ Tiên',
    element: 'Hỗn Độn',
    weaponName: '« Hồng Mông Cửu Vĩ Mị Đạo Phiến »',
    gemName: '« Hồng Mông Mị Ấn Đạo Tổ Ngọc »',
    soulName: '« Hồng Mông Đạo Tổ Cửu Vĩ Linh Hồn »',
    wSkill: 'Mị Đạo Phá Giảm Thương',
    wDesc: 'Bỏ qua 24% giảm sát thương của địch, xuyên 52% DEF & chuyển hóa 28% sát thương gây ra thành khiên.',
    wHax: { ignoreEnemyDmgRedPct: 0.24, defPiercePct: 0.52, dmgDealtToShieldPct: 0.28 },
    wUlt: { name: 'Cửu Vĩ Mị Đạo Loạn Thiên', atkRatio: 1.95, trueAtkRatio: 0.35, enemyDmgDebuffPct: 0.24, enemyDmgDebuffTurns: 2 },
    wGen: { name: 'Mị Đạo Đoạt Lực Phán Quyết', kind: 'chaos_charm_execute', dmgMult: 0.20, stealAtkPct: 0.08, desc: 'Trục Vũ Khí: Đòn đánh của Hồng Mông Cửu Vĩ Tiên rút 8% ATK địch thành công kích bản thân & tăng +20% sát thương lên mục tiêu bị giảm ATK.' },
    gSkill: 'Mị Ấn Hộ Tâm Đạo Ngọc',
    gDesc: 'Đầu trận nhận khiên 92% HP, giảm 28% sát thương khi còn khiên, hấp thụ 30% sát thương thành khiên & +24% Kháng ST Chuẩn.',
    gHax: { startShieldPct: 0.92, shieldActiveDmgRedPct: 0.28, absorbDmgAsShieldPct: 0.30, trueDmgResistPct: 0.24 },
    gUlt: { name: 'Đạo Tổ Mị Ấn Thần Bình', shieldPct: 0.44, cleanseAll: true, defBuffPct: 0.22, defBuffTurns: 2 },
    gGen: { name: 'Đạo Ngọc Phản Mị Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.16, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Tái lập 10% MaxHP khiên Mị Ấn mỗi hiệp & cắt 16% sát thương xuyên khiên từ đối thủ.' },
    sSkill: 'Đạo Tổ Cửu Vĩ Mị Hồn',
    sDesc: 'Đầu trận giảm 20% ATK địch (3 hiệp), 34% Mị Hoặc mỗi hiệp & hồi 10% HP/hiệp.',
    sHax: { startAtkDebuffPct: 0.20, startAtkDebuffTurns: 3, charmPct: 0.34, turnHealPct: 0.10 },
    sUlt: { name: 'Hồng Mông Mị Hồn Tụ Vực', addLinhMach: 2, healPct: 0.20, enemyDmgDebuffPct: 0.20, enemyDmgDebuffTurns: 2 },
    sGen: { name: 'Cửu Vĩ Linh Mạch Cộng Hưởng', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.10, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Khuếch đại nhịp Linh Vực (+1 Linh Mạch mỗi 2 hiệp) và hồi nhanh chu kỳ Mị Đạo Tuyệt Kỹ.' },
  },
  {
    pet: 'huyet_nguyet_thien_lang_nu',
    petName: 'Huyết Nguyệt Thiên Lang Nữ',
    element: 'Ám',
    weaponName: '« Huyết Nguyệt Phệ Hồn Lang Đao »',
    gemName: '« Huyết Hoa Diệt Thế Nguyệt Châu »',
    soulName: '« Huyết Nguyệt Ma Lang Chiến Hồn »',
    wSkill: 'Huyết Nguyệt Phệ Mệnh Trảm',
    wDesc: 'Hút máu 32% sát thương, giảm 55% hồi máu địch & kết liễu địch dưới 22% HP (38%).',
    wHax: { lifestealPct: 0.32, enemyHealRedPct: 0.55, executeHpPct: 0.22, executeChance: 0.38 },
    wUlt: { name: 'Huyết Đao Tàn Nguyệt Trảm', atkRatio: 2.05, lifestealUltPct: 0.45, bleedPct: 0.10 },
    wGen: { name: 'Lang Đao Huyết Tế Luật', kind: 'blood_execute_law', dmgMult: 0.22, lowHpThreshold: 0.45, desc: 'Trục Vũ Khí: Mục tiêu dưới 45% HP chịu thêm +22% sát thương Huyết Tế & chuyển toàn bộ máu tràn thành áp lực trảm sát.' },
    gSkill: 'Huyết Hoa Nguyệt Kiên Hộ',
    gDesc: 'Khi HP dưới 40% hồi khẩn 42% HP & tăng +22% DEF; giảm 28% sát thương nhận vào.',
    gHax: { emergencyHealPct: 0.42, emergencyThreshold: 0.40, emergencyDefBonusPct: 0.22, dmgRedPct: 0.28 },
    gUlt: { name: 'Huyết Hoa Tái Sinh Nguyệt Thuẫn', healPct: 0.32, shieldPct: 0.34, trueDmgResistBuffPct: 0.20, trueDmgResistBuffTurns: 2 },
    gGen: { name: 'Nguyệt Châu Huyết Giáp Bất Diệt', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.16, turnHealPct: 0.08, desc: 'Trục Bảo Ngọc: Mỗi hiệp hồi 8% MaxHP từ Huyết Hoa & giảm 16% sát thương chí mạng nhận vào.' },
    sSkill: 'Ma Lang Phệ Hồn Sát Ý',
    sDesc: 'Đòn đánh khắc giảm 45% hồi máu (2 hiệp), cộng dồn +7% ATK/hiệp (tối đa 5 tầng) & hút 22% máu.',
    sHax: { healRedOnHitPct: 0.45, healReductionTurns: 2, atkStackPct: 0.07, atkStackMax: 5, lifestealPct: 0.22 },
    sUlt: { name: 'Huyết Nguyệt Ma Lang Cuồng Hống', atkBuffPct: 0.28, atkBuffTurns: 2, addLinhMach: 1, lifestealUltPct: 0.35 },
    sGen: { name: 'Huyết Mạch Trì Trệ Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.11, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Khi địch bị giảm hồi máu, Thiên Lang Nữ tăng +11% SPD và tự nạp +1 Linh Mạch mỗi 2 hiệp.' },
  },
  {
    pet: 'xich_diem_phuong_hoang_co',
    petName: 'Xích Diễm Phượng Hoàng Cơ',
    element: 'Hỏa',
    weaponName: '« Niết Bàn Tẫn Diệm Phượng Linh Thương »',
    gemName: '« Niết Bàn Phượng Tâm Hỏa Phách »',
    soulName: '« Tẫn Diệm Phượng Hoàng Thánh Hồn »',
    wSkill: 'Tẫn Diệm Phần Thiên Thương',
    wDesc: 'Thiêu đốt 11% HP tối đa (xuyên 70% Khiên), xuyên 52% DEF & tăng +25% sát thương lên mục tiêu có khiên.',
    wHax: { burnOnHitPct: 0.11, burnIgnoresShield: true, defPiercePct: 0.52, antiShieldDmgBonusPct: 0.25 },
    wUlt: { name: 'Phượng Linh Cửu Diệm Xuyên Vân', atkRatio: 1.98, burnPct: 0.12, trueAtkRatio: 0.36 },
    wGen: { name: 'Tẫn Diệm Phần Hồn Luật', kind: 'burn_detonate_law', dmgMult: 0.22, burnBonusPct: 0.05, desc: 'Trục Vũ Khí: Mọi đòn công kích nổ thêm 5% MaxHP hỏa sát chuẩn lên mục tiêu đang Thiêu Đốt & tăng +22% sát thương Hỏa.' },
    gSkill: 'Phượng Tâm Niết Bàn Hộ Thể',
    gDesc: 'Hồi sinh 62% HP kèm khiên 45% HP (1 lần/trận), phản đốt 8% HP & kháng 48% DoT.',
    gHax: { reviveHpPct: 0.62, reviveShieldPct: 0.45, reflectBurnPct: 0.08, dotResistPct: 0.48 },
    gUlt: { name: 'Niết Bàn Phượng Vũ Tái Sinh', healPct: 0.30, shieldPct: 0.38, cleanseAll: true },
    gGen: { name: 'Hỏa Phách Bất Diệt Chân Thân', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.16, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Bao phủ Hỏa Phách giảm 16% sát thương & tái tạo 10% MaxHP khiên Niết Bàn mỗi hiệp.' },
    sSkill: 'Tẫn Diệm Phượng Hoàng Thánh Ý',
    sDesc: 'Đốt 9% HP địch mỗi đòn (xuyên 70% Khiên), tăng +18% Crit & hồi 10% HP mỗi hiệp.',
    sHax: { burnOnHitPct: 0.09, burnIgnoresShield: true, flatCritPct: 0.18, turnHealPct: 0.10 },
    sUlt: { name: 'Thánh Hồn Phượng Hỏa Khai Vực', addLinhMach: 2, atkBuffPct: 0.24, atkBuffTurns: 2, burnPct: 0.10 },
    sGen: { name: 'Phượng Hỏa Niết Bàn Chu Kỳ', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.10, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Hỏa mạch tuần hoàn sinh +1 Linh Mạch mỗi 2 hiệp và đẩy nhanh chu kỳ Niết Bàn.' },
  },
  {
    pet: 'bach_de_kiem_ho_quan',
    petName: 'Bạch Đế Kiếm Hổ Quân',
    element: 'Kim',
    weaponName: '« Bạch Đế Tru Thần Hổ Nha Kiếm »',
    gemName: '« Bạch Đế Kiếm Ý Kim Hổ Ấn »',
    soulName: '« Bạch Đế Canh Kim Hổ Tôn Hồn »',
    wSkill: 'Hổ Nha Phá Giáp Đoạn Thuẫn',
    wDesc: 'Xuyên 56% DEF, xuyên 52% khiên chắn, tăng +16% Crit & +30% sát thương bạo kích.',
    wHax: { defPiercePct: 0.56, shieldPiercePct: 0.52, critDmgBonusPct: 0.30, flatCritPct: 0.16 },
    wUlt: { name: 'Bạch Đế Nhất Kiếm Trảm Cửu Tiêu', atkRatio: 2.15, defPierce: 0.65, shieldPierce: 0.58 },
    wGen: { name: 'Canh Kim Kiếm Ý Phá Luật', kind: 'crit_pierce_law', dmgMult: 0.24, trueAtkPct: 0.20, desc: 'Trục Vũ Khí: Đòn bạo kích của Bạch Đế Kiếm Hổ Quân cộng thêm 20% ATK sát thương chuẩn & +24% uy lực trảm phá.' },
    gSkill: 'Kim Hổ Ấn Trấn Giáp',
    gDesc: 'Đầu trận tạo khiên 88% HP (Khiên giảm 42% ST Vật Lý); khi còn khiên tăng +22% ATK & giảm 26% sát thương.',
    gHax: { startShieldPct: 0.88, shieldActiveAtkBonusPct: 0.22, shieldActiveDmgRedPct: 0.26, shieldMitigateType: 'phys', shieldMitigatePct: 0.42 },
    gUlt: { name: 'Kim Hổ Kiếm Thuẫn Bất Phá', shieldPct: 0.42, atkBuffPct: 0.20, atkBuffTurns: 2 },
    gGen: { name: 'Kiếm Ý Kim Cương Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.17, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Kim Hổ Ấn giảm 17% sát thương trực diện & tạo 10% MaxHP khiên kiếm khí mỗi hiệp.' },
    sSkill: 'Canh Kim Hổ Tôn Kiếm Vực',
    sDesc: 'Cứ 2 hiệp tung thêm 1 đòn kiếm khí 82% ATK xuyên 55% DEF & tăng +16% Crit.',
    sHax: { every2TurnStrike: { atkRatio: 0.82, defPierce: 0.55, label: 'Canh Kim Hổ Trảm' }, flatCritPct: 0.16 },
    sUlt: { name: 'Hổ Tôn Vạn Kiếm Quy Tông', atkRatio: 1.75, addLinhMach: 2, spdBuffPct: 0.18, spdBuffTurns: 2 },
    sGen: { name: 'Canh Kim Kiếm Mạch Tăng Tốc', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.12, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Tăng +12% nhịp SPD kiếm ý, nạp +1 Linh Mạch mỗi 2 hiệp và rút ngắn hồi chiêu.' },
  },
  {
    pet: 'thuong_hai_long_nu',
    petName: 'Thương Hải Long Nữ',
    element: 'Thủy',
    weaponName: '« Thương Hải Thái Sơ Long Lân Kích »',
    gemName: '« Thương Hải Băng Tâm Long Châu »',
    soulName: '« Thương Hải Thái Sơ Long Đế Hồn »',
    wSkill: 'Long Lân Hàn Triều Kích',
    wDesc: '32% đóng băng địch 1 hiệp, giảm 16% SPD mỗi đòn (tối đa 48%) & xuyên 48% DEF.',
    wHax: { ccProc: { chance: 0.32, kind: 'freeze', skill: 'Long Lân Băng Phong' }, spdDebuffOnHitPct: 0.16, spdDebuffMaxTotal: 0.48, spdDebuffTurns: 2, defPiercePct: 0.48 },
    wUlt: { name: 'Thái Sơ Long Kích Liệt Hải', atkRatio: 1.92, freezeChance: 0.55, spdDebuffPct: 0.25 },
    wGen: { name: 'Long Lân Vĩnh Đống Trảm', kind: 'frost_control_law', dmgMult: 0.20, trueAtkPct: 0.18, desc: 'Trục Vũ Khí: Mục tiêu bị làm chậm hoặc đóng băng chịu thêm +20% sát thương & 18% ATK hàn sát chuẩn.' },
    gSkill: 'Thương Hải Băng Tâm Long Thuẫn',
    gDesc: 'Mỗi 2 hiệp tạo khiên 38% HP, giảm 30% sát thương & 30% phản đóng băng kẻ tấn công.',
    gHax: { turnShieldInterval: 2, turnShieldPct: 0.38, dmgRedPct: 0.30, reflectFreezeChance: 0.30 },
    gUlt: { name: 'Băng Tâm Hải Long Hộ Chủ', shieldPct: 0.48, cleanseAll: true, defBuffPct: 0.24, defBuffTurns: 2 },
    gGen: { name: 'Long Châu Băng Giáp Hộ Hải', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.18, turnShieldPct: 0.12, desc: 'Trục Bảo Ngọc: Mỗi hiệp sinh 12% MaxHP khiên Băng Tâm & cắt 18% sát thương dồn.' },
    sSkill: 'Thái Sơ Long Đế Thanh Tẩy',
    sDesc: 'Mỗi hiệp thanh tẩy 1 debuff, hồi 11% HP, tăng +25% độ dày khiên & +70% Kháng Khống Chế.',
    sHax: { turnCleanse: 1, turnHealPct: 0.11, shieldBonusPct: 0.25, ccResistPct: 0.70 },
    sUlt: { name: 'Long Đế Khai Hải Triều Sinh', addLinhMach: 2, healPct: 0.24, shieldPct: 0.30 },
    sGen: { name: 'Thương Hải Triều Tịch Chu Kỳ', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.10, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Hải triều cấp +1 Linh Mạch mỗi 2 hiệp và duy trì nhịp thanh tẩy liên tục.' },
  },
  {
    pet: 'tu_tieu_loi_ho_quan',
    petName: 'Tử Tiêu Lôi Hồ Quân',
    element: 'Lôi',
    weaponName: '« Tử Tiêu Cửu Thiên Lôi Nha Song Đao »',
    gemName: '« Tử Tiêu Tật Điện Lôi Linh Châu »',
    soulName: '« Tử Tiêu Lôi Hồ Thiên Tôn Hồn »',
    wSkill: 'Cửu Thiên Lôi Nha Song Trảm',
    wDesc: '36% tung thêm đòn sét 75% ATK xuyên 52% khiên, tăng +26% sát thương lên khiên & 30% Choáng.',
    wHax: { extraStrike: { chance: 0.36, atkRatio: 0.75, shieldPierce: 0.52, label: 'Tử Tiêu Song Lôi' }, antiShieldDmgBonusPct: 0.26, ccProc: { chance: 0.30, kind: 'stun', skill: 'Lôi Nha Chấn Hồn' } },
    wUlt: { name: 'Cửu Thiên Lôi Đao Phá Không', atkRatio: 2.02, stunChance: 0.50, shieldPierce: 0.60 },
    wGen: { name: 'Lôi Nha Tật Sát Luật', kind: 'speed_lightning_law', dmgMult: 0.22, trueAtkPct: 0.20, desc: 'Trục Vũ Khí: Khi SPD cao hơn đối thủ, Tử Tiêu Lôi Hồ Quân gây thêm +22% sát thương & 20% ATK lôi sát chuẩn.' },
    gSkill: 'Tật Điện Lôi Linh Hộ Thuẫn',
    gDesc: 'Đầu trận tạo khiên 84% HP (Khiên giảm 40% ST Kỹ Năng), 32% phản choáng kẻ đánh & tăng +20% né tránh.',
    gHax: { startShieldPct: 0.84, reflectStunChance: 0.32, dodgePct: 0.20, shieldMitigateType: 'skill', shieldMitigatePct: 0.40 },
    gUlt: { name: 'Lôi Linh Tật Ảnh Bích Lũy', shieldPct: 0.40, guaranteeDodgeNextHit: true, spdBuffPct: 0.24, spdBuffTurns: 2 },
    gGen: { name: 'Tật Điện Tĩnh Lôi Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.16, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Tái sinh 10% MaxHP khiên Lôi Linh mỗi hiệp & giảm 16% sát thương nhận vào.' },
    sSkill: 'Lôi Hồ Thiên Tôn Cướp Tốc',
    sDesc: 'Tăng +18% SPD vĩnh viễn, khai trận cướp 30% SPD địch & giành quyền tiên công.',
    sHax: { permanentSpdBonusPct: 0.18, startSpdStealPct: 0.30, firstStrike: true },
    sUlt: { name: 'Thiên Tôn Lôi Vực Tật Tốc', addLinhMach: 2, spdBuffPct: 0.26, spdBuffTurns: 2, atkBuffPct: 0.20, atkBuffTurns: 2 },
    sGen: { name: 'Tử Tiêu Lôi Mạch Siêu Tốc', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.14, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Tăng +14% nhịp SPD lôi mạch & nạp +1 Linh Mạch mỗi 2 hiệp.' },
  },
  {
    pet: 'van_hoa_linh_loc_co',
    petName: 'Vạn Hoa Linh Lộc Cơ',
    element: 'Mộc',
    weaponName: '« Thế Giới Thụ Anh Hoa Linh Trượng »',
    gemName: '« Vạn Hoa Tịnh Thế Thánh Lộc Ngọc »',
    soulName: '« Vạn Sinh Thánh Lộc Thế Giới Hồn »',
    wSkill: 'Anh Hoa Sinh Mệnh Trượng',
    wDesc: 'Hút 28% sát thương thành HP, xuyên 44% DEF, thanh tẩy 1 debuff mỗi hiệp & tăng +26% hiệu quả hồi máu.',
    wHax: { lifestealPct: 0.28, turnCleanse: 1, healBonusPct: 0.26, defPiercePct: 0.44 },
    wUlt: { name: 'Thế Giới Thụ Vạn Hoa Phán', atkRatio: 1.82, healPct: 0.30, cleanseAll: true },
    wGen: { name: 'Anh Hoa Tịnh Hóa Trảm Luật', kind: 'verdant_vitality_law', dmgMult: 0.20, trueAtkPct: 0.18, desc: 'Trục Vũ Khí: Khi HP trên 60%, đòn đánh của Vạn Hoa Linh Lộc Cơ cộng thêm +20% sát thương & 18% ATK Mộc sát chuẩn.' },
    gSkill: 'Vạn Hoa Tịnh Thế Bất Diệt Ngọc',
    gDesc: 'Hồi 14% HP mỗi hiệp, kháng 52% DoT, Khiên Chống DoT (-50% hao Khiên) & giảm 28% sát thương.',
    gHax: { turnHealPct: 0.14, dotResistPct: 0.52, dotShieldResistPct: 0.55, dmgRedPct: 0.28 },
    gUlt: { name: 'Thánh Lộc Vạn Sinh Kết Giới', healPct: 0.36, shieldPct: 0.38, cleanseAll: true },
    gGen: { name: 'Thánh Lộc Trường Sinh Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.17, turnHealPct: 0.09, desc: 'Trục Bảo Ngọc: Mỗi hiệp hồi thêm 9% MaxHP & cắt 17% sát thương dồn vào Vạn Hoa Linh Lộc Cơ.' },
    sSkill: 'Vạn Sinh Thế Giới Hồn Mạch',
    sDesc: 'Chặn đòn chí tử tại 15% HP (1 hiệp bất tử), hồi 12% HP/hiệp & tăng +25% hiệu quả hồi phục.',
    sHax: { cheatDeathHpPct: 0.15, cheatDeathImmortalTurns: 1, turnHealPct: 0.12, healBonusPct: 0.25 },
    sUlt: { name: 'Thế Giới Thụ Vạn Mạch Hồi Xuân', addLinhMach: 2, healPct: 0.28, defBuffPct: 0.22, defBuffTurns: 2 },
    sGen: { name: 'Thế Giới Thụ Sinh Mạch Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.10, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Cây Thế Giới cấp +1 Linh Mạch mỗi 2 hiệp và duy trì nhịp hồi sinh liên hoàn.' },
  },
  {
    pet: 'thai_am_ngoc_tho_tien',
    petName: 'Thái Âm Ngọc Thố Tiên',
    element: 'Quang',
    weaponName: '« Thái Âm Thực Nguyệt Thời Không Luân »',
    gemName: '« Thái Âm Nguyệt Hoa Lưu Ly Kính »',
    soulName: '« Thái Âm Ngọc Thố Nguyệt Linh Hồn »',
    wSkill: 'Thực Nguyệt Luân Chuyển Trảm',
    wDesc: 'Tăng +24% né tránh, khi né phản kích 95% ATK xuyên 56% DEF & tăng +10% ATK (tối đa 4 tầng).',
    wHax: { dodgePct: 0.24, dodgeCounterAtkRatio: 0.95, dodgeCounterDefPierce: 0.56, dodgeCounterLabel: 'Thực Nguyệt Phản Luân', onDodgeAtkBuffPct: 0.10, onDodgeAtkBuffMax: 0.40 },
    wUlt: { name: 'Thực Nguyệt Thời Không Đoạn Luân', atkRatio: 1.98, guaranteeDodgeNextHit: true, trueAtkRatio: 0.34 },
    wGen: { name: 'Thời Không Nguyệt Luân Luật', kind: 'lunar_evasion_law', dmgMult: 0.22, trueAtkPct: 0.20, desc: 'Trục Vũ Khí: Sau mỗi lần né tránh thành công, đòn tiếp theo của Thái Âm Ngọc Thố Tiên tăng +22% uy lực & 20% ATK Quang sát chuẩn.' },
    gSkill: 'Nguyệt Hoa Lưu Ly Phản Kính',
    gDesc: 'Giảm 32% sát thương nhận vào, phản 55% sát thương (xuyên 30% Khiên), +22% Kháng ST Chuẩn & tăng +22% né tránh.',
    gHax: { dmgRedPct: 0.32, reflectPct: 0.55, dodgePct: 0.22, trueDmgResistPct: 0.22 },
    gUlt: { name: 'Lưu Ly Nguyệt Kính Thánh Màn', shieldPct: 0.42, dodgeBuffPct: 0.28, dodgeBuffTurns: 2 },
    gGen: { name: 'Lưu Ly Nguyệt Ảnh Thủ Hộ', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.17, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Ánh trăng Lưu Ly giảm 17% sát thương trực tiếp & bồi 10% MaxHP khiên mỗi hiệp.' },
    sSkill: 'Ngọc Thố Nguyệt Linh Hoán Ảnh',
    sDesc: 'Tăng +15% SPD vĩnh viễn, 1 lần/trận tung liên hoàn 2 lượt & hồi 10% HP/hiệp.',
    sHax: { permanentSpdBonusPct: 0.15, doubleTurnOnce: true, turnHealPct: 0.10 },
    sUlt: { name: 'Nguyệt Linh Thời Không Tụ Mạch', addLinhMach: 2, spdBuffPct: 0.24, spdBuffTurns: 2, dodgeBuffPct: 0.22, dodgeBuffTurns: 2 },
    sGen: { name: 'Thái Âm Nguyệt Tịch Chu Kỳ', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.12, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Nhịp trăng Thái Âm sinh +1 Linh Mạch mỗi 2 hiệp & tăng +12% SPD.' },
  },
  {
    pet: 'tinh_ha_nguyet_mieu_co',
    petName: 'Tinh Hà Nguyệt Miêu Cơ',
    element: 'Hư Không',
    weaponName: '« Tinh Hà Hư Vô Kính Nhận Song Chủy »',
    gemName: '« Tinh Ảnh Ảo Mộng Hư Không Kính »',
    soulName: '« Tinh Hà Nguyệt Miêu Hư Ảo Hồn »',
    wSkill: 'Hư Vô Kính Nhận Đoạn Không',
    wDesc: 'Xuyên 54% DEF, bỏ qua 50% né tránh khi bạo kích & 34% tung thêm nhát chém Hư Không 68% ATK xuyên 56% DEF.',
    wHax: { defPiercePct: 0.54, critDodgeIgnorePct: 0.50, extraStrike: { chance: 0.34, atkRatio: 0.68, defPierce: 0.56, label: 'Hư Vô Kính Nhận' } },
    wUlt: { name: 'Kính Nhận Toái Tinh Hà', atkRatio: 2.02, trueAtkRatio: 0.38, defPierce: 0.62 },
    wGen: { name: 'Kính Nhận Phản Chiếu Luật', kind: 'void_mirror_law', dmgMult: 0.22, trueAtkPct: 0.20, desc: 'Trục Vũ Khí: Mọi đòn công xuyên không của Tinh Hà Nguyệt Miêu Cơ tăng +22% sát thương & bồi 20% ATK Hư Không chuẩn.' },
    gSkill: 'Tinh Ảnh Hư Không Phản Kính',
    gDesc: '42% phản ngược debuff về kẻ đánh, tăng +26% né tránh & đầu trận nhận khiên 78% HP.',
    gHax: { debuffReflectChance: 0.42, dodgePct: 0.26, startShieldPct: 0.78 },
    gUlt: { name: 'Ảo Mộng Kính Giới Chuyển Họa', shieldPct: 0.40, reflectAllDebuffs: true, dodgeBuffPct: 0.25, dodgeBuffTurns: 2 },
    gGen: { name: 'Hư Không Kính Ảnh Hộ Thân', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.16, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Kính Hư Không giảm 16% sát thương & tái lập 10% MaxHP khiên ảo ảnh mỗi hiệp.' },
    sSkill: 'Nguyệt Miêu Hư Ảo Nghịch Chuyển',
    sDesc: 'Khi HP dưới 35% dịch chuyển hồi 32% HP & thêm 1 lượt; tăng +16% né tránh.',
    sHax: { phaseShift: { hpRatio: 0.35, healPct: 0.32, doubleTurn: true, label: 'Tinh Hà Hoán Ảnh' }, dodgePct: 0.16 },
    sUlt: { name: 'Hư Ảo Miêu Hồn Khai Vực', addLinhMach: 2, spdBuffPct: 0.22, spdBuffTurns: 2, guaranteeDodgeNextHit: true },
    sGen: { name: 'Tinh Hà Ảo Mạch Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.12, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Hư Không linh mạch sinh +1 Linh Mạch mỗi 2 hiệp & tăng +12% nhịp SPD.' },
  },
  {
    pet: 'hoang_thien_ky_lan_quan',
    petName: 'Hoàng Thiên Kỳ Lân Quân',
    element: 'Thổ',
    weaponName: '« Hoàng Thiên Trấn Thế Kỳ Lân Trùy »',
    gemName: '« Hoàng Thiên Kỳ Lân Trấn Sơn Ấn »',
    soulName: '« Hoàng Thiên Kỳ Lân Hậu Thổ Hồn »',
    wSkill: 'Trấn Thế Lân Trùy Phá Địa',
    wDesc: 'Chuyển hóa 32% DEF thành ATK, gây x2.2 sát thương lên khiên & xuyên 52% DEF.',
    wHax: { defToAtkPct: 0.32, shieldDamageMult: 2.2, defPiercePct: 0.52 },
    wUlt: { name: 'Kỳ Lân Trấn Thế Liệt Sơn', atkRatio: 2.05, shieldPierce: 0.58, stunChance: 0.40 },
    wGen: { name: 'Trấn Thế Trọng Lực Phá Luật', kind: 'earth_juggernaut_law', dmgMult: 0.21, defScaleTruePct: 0.35, desc: 'Trục Vũ Khí: Đòn nện của Hoàng Thiên Kỳ Lân Quân cộng thêm 35% DEF thành sát thương chuẩn & +21% uy lực.' },
    gSkill: 'Kỳ Lân Trấn Sơn Bất Hoại Ấn',
    gDesc: 'Đầu trận nhận khiên 105% HP, kháng 34% sát thương chuẩn, giảm 30% sát thương & chống kết liễu.',
    gHax: { startShieldPct: 1.05, trueDmgResistPct: 0.34, dmgRedPct: 0.30, executeBlock: true },
    gUlt: { name: 'Trấn Sơn Bát Hoang Kim Giáp', shieldPct: 0.52, defBuffPct: 0.28, defBuffTurns: 2, trueDmgResistBuffPct: 0.22, trueDmgResistBuffTurns: 2 },
    gGen: { name: 'Sơn Hà Bất Động Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.19, turnShieldPct: 0.12, desc: 'Trục Bảo Ngọc: Dựng kết giới Hậu Thổ giảm 19% sát thương & tái tạo 12% MaxHP khiên mỗi hiệp.' },
    sSkill: 'Hậu Thổ Kỳ Lân Địa Mạch',
    sDesc: 'Tăng +18% DEF vĩnh viễn, khiên vỡ phát nổ 22% MaxHP sát thương chuẩn & hồi 10% HP/hiệp.',
    sHax: { permanentDefBonusPct: 0.18, shieldExplodePct: 0.22, turnHealPct: 0.10 },
    sUlt: { name: 'Hậu Thổ Địa Mạch Trấn Vực', addLinhMach: 2, shieldPct: 0.35, defBuffPct: 0.25, defBuffTurns: 2 },
    sGen: { name: 'Hoàng Thiên Địa Mạch Bất Tận', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.09, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Địa mạch Trấn Sơn sinh +1 Linh Mạch mỗi 2 hiệp & tăng độ bền chiến đấu.' },
  },
  {
    pet: 'linh_tieu_ngan_hac_co',
    petName: 'Linh Tiêu Ngân Hạc Cơ',
    element: 'Kim',
    weaponName: '« Linh Tiêu Thái Bạch Hạc Vũ Kiếm »',
    gemName: '« Bạch Hạc Kiếm Ảnh Ngân Vũ Bội »',
    soulName: '« Linh Tiêu Ngân Hạc Kiếm Linh Hồn »',
    wSkill: 'Thái Bạch Hạc Vũ Phản Kiếm',
    wDesc: 'Tăng +24% né tránh, phản kích 100% ATK xuyên 58% DEF khi né & tăng +16% Crit.',
    wHax: { dodgePct: 0.24, dodgeCounterAtkRatio: 1.0, dodgeCounterDefPierce: 0.58, dodgeCounterLabel: 'Thái Bạch Hạc Phản', flatCritPct: 0.16 },
    wUlt: { name: 'Thái Bạch Ngân Vũ Kiếm Vũ', atkRatio: 2.04, defPierce: 0.62, guaranteeDodgeNextHit: true },
    wGen: { name: 'Ngân Hạc Kiếm Vũ Phản Luật', kind: 'crane_counter_law', dmgMult: 0.22, trueAtkPct: 0.20, desc: 'Trục Vũ Khí: Mọi kiếm ảnh phản kích và công kích của Ngân Hạc Cơ tăng +22% sát thương & 20% ATK Kim sát chuẩn.' },
    gSkill: 'Ngân Vũ Bội Khinh Thân Hộ',
    gDesc: 'Khi né hồi 14% HP, tăng +22% né tránh, +30% Kháng Bạo & đầu trận tạo khiên 80% HP.',
    gHax: { onDodgeHealPct: 0.14, dodgePct: 0.22, startShieldPct: 0.80, critResistPct: 0.30 },
    gUlt: { name: 'Bạch Hạc Ngân Vũ Tịnh Thuẫn', shieldPct: 0.42, healPct: 0.24, dodgeBuffPct: 0.26, dodgeBuffTurns: 2 },
    gGen: { name: 'Ngân Vũ Lưu Quang Thủ Hộ', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.16, turnHealPct: 0.07, desc: 'Trục Bảo Ngọc: Ngân Vũ Bội giảm 16% sát thương & hồi 7% MaxHP mỗi hiệp.' },
    sSkill: 'Ngân Hạc Kiếm Linh Thần Tốc',
    sDesc: 'Tăng +16% SPD vĩnh viễn, xóa 1 buff địch mỗi 2 hiệp & tăng +20% sát thương chuẩn phụ.',
    sHax: { permanentSpdBonusPct: 0.16, stripEnemyBuffInterval: 2, bonusTrueAtkPct: 0.20 },
    sUlt: { name: 'Kiếm Linh Hạc Khiếu Tụ Mạch', addLinhMach: 2, spdBuffPct: 0.24, spdBuffTurns: 2, atkBuffPct: 0.20, atkBuffTurns: 2 },
    sGen: { name: 'Linh Tiêu Kiếm Phong Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.13, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Kiếm phong ngân hạc nạp +1 Linh Mạch mỗi 2 hiệp & tăng +13% SPD.' },
  },
  {
    pet: 'han_kim_tuyet_bao_co',
    petName: 'Hàn Kim Tuyết Báo Cơ',
    element: 'Kim',
    weaponName: '« Hàn Kim Phá Không Tuyết Báo Trảo »',
    gemName: '« Tuyết Nhận Đoạt Mệnh Hàn Tinh Ngọc »',
    soulName: '« Hàn Kim Tuyết Báo Phá Không Hồn »',
    wSkill: 'Tuyết Báo Phá Không Sát Trảo',
    wDesc: 'Xuyên 56% DEF, khi Crit xuyên 52% khiên, tăng +18% Crit & +32% sát thương bạo kích.',
    wHax: { defPiercePct: 0.56, critShieldPiercePct: 0.52, critDmgBonusPct: 0.32, flatCritPct: 0.18 },
    wUlt: { name: 'Hàn Kim Tuyết Trảo Đoạn Hồn', atkRatio: 2.12, defPierce: 0.65, shieldPierce: 0.62 },
    wGen: { name: 'Tuyết Nhận Phá Giáp Luật', kind: 'crit_pierce_law', dmgMult: 0.23, trueAtkPct: 0.22, desc: 'Trục Vũ Khí: Đòn bạo kích của Hàn Kim Tuyết Báo Cơ gây thêm +23% sát thương & 22% ATK sát thương chuẩn.' },
    gSkill: 'Hàn Tinh Ngọc Tật Ảnh Hộ',
    gDesc: 'Đầu trận tạo khiên 82% HP, giảm 26% sát thương, giảm 35% ST Bạo & 28% phản đóng băng kẻ đánh.',
    gHax: { startShieldPct: 0.82, dmgRedPct: 0.26, reflectFreezeChance: 0.28, critDmgRedPct: 0.35 },
    gUlt: { name: 'Hàn Tinh Tuyết Bích Hộ Thể', shieldPct: 0.42, freezeChance: 0.45, defBuffPct: 0.22, defBuffTurns: 2 },
    gGen: { name: 'Hàn Tinh Băng Kim Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.16, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Giảm 16% sát thương trực diện & tạo 10% MaxHP khiên Hàn Kim mỗi hiệp.' },
    sSkill: 'Tuyết Báo Phá Không Truy Sát',
    sDesc: 'Tăng +16% SPD vĩnh viễn, mục tiêu dưới 50% HP chịu thêm +26% sát thương & tăng +18% Crit.',
    sHax: { permanentSpdBonusPct: 0.16, lowEnemyHpThreshold: 0.50, lowEnemyHpBonusDmgPct: 0.26, flatCritPct: 0.18 },
    sUlt: { name: 'Phá Không Báo Ảnh Tụ Vực', addLinhMach: 2, spdBuffPct: 0.25, spdBuffTurns: 2, atkBuffPct: 0.22, atkBuffTurns: 2 },
    sGen: { name: 'Hàn Kim Săn Mồi Chu Kỳ', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.13, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Tăng +13% SPD săn mồi & tự nạp +1 Linh Mạch mỗi 2 hiệp.' },
  },
  {
    pet: 'luc_anh_khong_tuoc_co',
    petName: 'Lục Ảnh Khổng Tước Cơ',
    element: 'Mộc',
    weaponName: '« Lục Ảnh Vạn Độc Khổng Tước Linh Phiến »',
    gemName: '« Vạn Độc Khổng Tước Linh Nhãn Ngọc »',
    soulName: '« Lục Ảnh Khổng Tước Đế Cơ Hồn »',
    wSkill: 'Vạn Độc Khổng Tước Phiến',
    wDesc: 'Tẩm kịch độc 10% HP tối đa (xuyên 70% Khiên), giảm 52% hồi máu địch & chuyển 40% sát thương độc thành khiên.',
    wHax: { poisonPct: 0.10, poisonIgnoresShield: true, healRedOnHitPct: 0.52, healReductionTurns: 2, poisonToShieldPct: 0.40 },
    wUlt: { name: 'Khổng Tước Vạn Độc Tán Thiên', atkRatio: 1.88, poisonPct: 0.11, enemyDmgDebuffPct: 0.22, enemyDmgDebuffTurns: 2 },
    wGen: { name: 'Vạn Độc Thực Mệnh Luật', kind: 'venom_corrode_law', dmgMult: 0.21, venomTruePct: 0.06, desc: 'Trục Vũ Khí: Mục tiêu trúng Độc chịu thêm +21% sát thương & nổ thêm 6% MaxHP độc sát chuẩn mỗi đòn.' },
    gSkill: 'Khổng Tước Linh Nhãn Giải Độc',
    gDesc: 'Kháng 55% DoT, Khiên Chống DoT (-50% hao Khiên), giảm 28% sát thương & đầu trận tạo khiên 84% HP.',
    gHax: { dotResistPct: 0.55, dotShieldResistPct: 0.55, dmgRedPct: 0.28, startShieldPct: 0.84 },
    gUlt: { name: 'Linh Nhãn Bích Độc Hộ Thuẫn', shieldPct: 0.44, healPct: 0.24, cleanseAll: true },
    gGen: { name: 'Linh Nhãn Vạn Độc Bất Xâm', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.17, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Linh Nhãn Ngọc giảm 17% sát thương & tái lập 10% MaxHP khiên mỗi hiệp.' },
    sSkill: 'Khổng Tước Đế Cơ Độc Mạch',
    sDesc: 'Kịch độc leo thang (6%→12% HP), hồi 10% HP/hiệp & giảm 45% hồi máu địch.',
    sHax: { poisonScaling: { base: 0.06, step: 0.02, max: 0.12 }, turnHealPct: 0.10, enemyHealRedPct: 0.45 },
    sUlt: { name: 'Đế Cơ Khổng Tước Tụ Độc Vực', addLinhMach: 2, poisonPct: 0.10, healPct: 0.20 },
    sGen: { name: 'Vạn Độc Sinh Mạch Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.10, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Độc mạch Khổng Tước cấp +1 Linh Mạch mỗi 2 hiệp và đẩy nhanh Tuyệt Kỹ.' },
  },
  {
    pet: 'lac_anh_dao_linh_tien',
    petName: 'Lạc Anh Đào Linh Tiên',
    element: 'Mộc',
    weaponName: '« Lạc Anh Vĩnh Xuân Đào Hoa Tỳ Bà »',
    gemName: '« Đào Hoa Chiếu Hồn Vĩnh Hằng Ngọc »',
    soulName: '« Lạc Anh Đào Linh Thánh Mẫu Hồn »',
    wSkill: 'Đào Hoa Tỳ Bà Mê Hồn Khúc',
    wDesc: '38% Mị Hoặc địch mỗi hiệp, giảm 22% sát thương địch (2 hiệp) & hút 24% máu.',
    wHax: { charmPct: 0.38, hitEnemyDmgDebuffPct: 0.22, hitEnemyDmgDebuffTurns: 2, lifestealPct: 0.24 },
    wUlt: { name: 'Vĩnh Xuân Đào Hoa Mộng Khúc', atkRatio: 1.85, healPct: 0.28, enemyDmgDebuffPct: 0.26, enemyDmgDebuffTurns: 2 },
    wGen: { name: 'Đào Hoa Ấn Khúc Phán Quyết', kind: 'charm_bloom_law', dmgMult: 0.20, trueAtkPct: 0.18, desc: 'Trục Vũ Khí: Khúc tỳ bà đào hoa tăng +20% sát thương & bồi 18% ATK Mộc sát chuẩn lên địch bị khống chế/giảm công.' },
    gSkill: 'Đào Hoa Vĩnh Hằng Tịnh Ngọc',
    gDesc: 'Thanh tẩy 1 debuff mỗi hiệp, tăng +28% hiệu quả hồi máu, hồi 12% HP/hiệp & kháng 70% CC.',
    gHax: { turnCleanse: 1, healBonusPct: 0.28, turnHealPct: 0.12, ccResistPct: 0.70 },
    gUlt: { name: 'Chiếu Hồn Đào Hoa Thánh Bình', healPct: 0.36, shieldPct: 0.36, cleanseAll: true },
    gGen: { name: 'Vĩnh Hằng Đào Ấn Thủ Hộ', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.16, turnHealPct: 0.08, desc: 'Trục Bảo Ngọc: Mỗi hiệp hồi 8% MaxHP từ cánh đào & cắt 16% sát thương nhận vào.' },
    sSkill: 'Đào Linh Thánh Mẫu Mộng Vực',
    sDesc: 'Miễn nhiễm khống chế cơ bản, 35% Mị Hoặc, hồi 12% HP/hiệp & +22% Hiệu quả Hồi.',
    sHax: { ccImmuneBasic: true, charmPct: 0.35, turnHealPct: 0.12, healBonusPct: 0.22 },
    sUlt: { name: 'Thánh Mẫu Đào Nguyên Khai Vực', addLinhMach: 2, healPct: 0.26, cleanseAll: true },
    sGen: { name: 'Đào Nguyên Vĩnh Xuân Chu Kỳ', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.10, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Đào Nguyên cấp +1 Linh Mạch mỗi 2 hiệp & tăng +10% nhịp SPD.' },
  },
  {
    pet: 'hong_lien_cam_ly_tien',
    petName: 'Hồng Liên Cẩm Lý Tiên',
    element: 'Thủy',
    weaponName: '« Hồng Liên Long Môn Cẩm Lý Tán »',
    gemName: '« Cẩm Lý Độ Nhân Quả Liên Châu »',
    soulName: '« Hồng Liên Cẩm Lý Long Môn Hồn »',
    wSkill: 'Hồng Liên Tán Nhân Quả Phản',
    wDesc: '40% phản ngược debuff về kẻ đánh, phản 52% sát thương (xuyên 30% Khiên) & xuyên 46% DEF.',
    wHax: { debuffReflectChance: 0.40, reflectPct: 0.52, defPiercePct: 0.46 },
    wUlt: { name: 'Hồng Liên Long Môn Nhân Quả Trảm', atkRatio: 1.92, reflectAllDebuffs: true, trueAtkRatio: 0.34 },
    wGen: { name: 'Long Môn Nhân Quả Phán Luật', kind: 'karma_echo_law', dmgMult: 0.21, trueAtkPct: 0.20, desc: 'Trục Vũ Khí: Mọi đòn phản nhân quả của Hồng Liên Cẩm Lý Tiên tăng +21% sát thương & 20% ATK Thủy sát chuẩn.' },
    gSkill: 'Nhân Quả Liên Châu Bất Hoại',
    gDesc: 'Giảm 32% sát thương, hồi 12% HP/hiệp, kháng 28% sát thương chuẩn & đầu trận khiên 85% HP.',
    gHax: { dmgRedPct: 0.32, turnHealPct: 0.12, trueDmgResistPct: 0.28, startShieldPct: 0.85 },
    gUlt: { name: 'Nhân Quả Hồng Liên Thánh Thuẫn', shieldPct: 0.44, healPct: 0.28, shieldReflectPct: 0.35, shieldReflectTurns: 2 },
    gGen: { name: 'Liên Châu Nhân Quả Hộ Thân', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.18, turnHealPct: 0.08, desc: 'Trục Bảo Ngọc: Liên Châu cắt 18% sát thương & tự hồi 8% MaxHP mỗi hiệp.' },
    sSkill: 'Cẩm Lý Long Môn Khí Vận',
    sDesc: 'Thanh tẩy 1 debuff mỗi hiệp, 35% phản ngược debuff, hồi 16% HP mỗi 2 hiệp & +65% Kháng Khống Chế.',
    sHax: { turnCleanse: 1, debuffReflectChance: 0.35, turnHealInterval: 2, turnHealPct: 0.16, ccResistPct: 0.65 },
    sUlt: { name: 'Long Môn Cẩm Lý Vận Mệnh Vực', addLinhMach: 2, healPct: 0.24, cleanseAll: true },
    sGen: { name: 'Cẩm Lý Khí Vận Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.10, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Khí vận Long Môn sinh +1 Linh Mạch mỗi 2 hiệp & tăng +10% nhịp SPD.' },
  },
  {
    pet: 'u_lam_hai_mau_co',
    petName: 'U Lam Hải Mẫu Cơ',
    element: 'Thủy',
    weaponName: '« U Lam Trầm Uyên Thủy Mẫu Đăng Trượng »',
    gemName: '« Thâm Uyên Thủy Kết Hải Mẫu Châu »',
    soulName: '« U Lam Trầm Uyên Hải Mẫu Hồn »',
    wSkill: 'Thủy Mẫu Đăng Trượng Hấp Lực',
    wDesc: 'Chuyển 30% sát thương gây ra thành khiên, giảm 22% sát thương địch (2 hiệp) & 28% đóng băng.',
    wHax: { dmgDealtToShieldPct: 0.30, hitEnemyDmgDebuffPct: 0.22, hitEnemyDmgDebuffTurns: 2, ccProc: { chance: 0.28, kind: 'freeze', skill: 'Trầm Uyên Thủy Tỏa' } },
    wUlt: { name: 'U Lam Hải Đăng Trầm Uyên Phạt', atkRatio: 1.88, shieldPct: 0.36, freezeChance: 0.45 },
    wGen: { name: 'Trầm Uyên Thủy Áp Luật', kind: 'abyss_shield_law', dmgMult: 0.21, shieldToTruePct: 0.18, desc: 'Trục Vũ Khí: Khi còn khiên, U Lam Hải Mẫu Cơ gây thêm +21% sát thương & chuyển 18% lượng khiên hiện tại thành sát thương chuẩn (có trần).' },
    gSkill: 'Thâm Uyên Thủy Kết Vô Tận',
    gDesc: 'Đầu trận khiên 102% HP, mỗi 2 hiệp bổ sung khiên 36% HP, tăng +28% độ dày khiên & giảm 28% ST khi còn khiên.',
    gHax: { startShieldPct: 1.02, turnShieldInterval: 2, turnShieldPct: 0.36, shieldBonusPct: 0.28, shieldActiveDmgRedPct: 0.28 },
    gUlt: { name: 'Thâm Uyên Thủy Kính Tuyệt Bích', shieldPct: 0.54, trueDmgResistBuffPct: 0.24, trueDmgResistBuffTurns: 2 },
    gGen: { name: 'Hải Mẫu Trầm Uyên Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.18, turnShieldPct: 0.13, desc: 'Trục Bảo Ngọc: Mỗi hiệp tạo 13% MaxHP khiên Thủy Kết & giảm 18% sát thương.' },
    sSkill: 'Trầm Uyên Hải Mẫu Hộ Hồn',
    sDesc: 'Hấp thụ 34% sát thương thành khiên, khiên nổ 20% MaxHP khi vỡ & hồi 10% HP/hiệp.',
    sHax: { absorbDmgAsShieldPct: 0.34, shieldExplodePct: 0.20, turnHealPct: 0.10 },
    sUlt: { name: 'Hải Mẫu Trầm Uyên Triều Mạch', addLinhMach: 2, shieldPct: 0.40, healPct: 0.20 },
    sGen: { name: 'Trầm Uyên Hải Mạch Chu Kỳ', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.10, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Trầm Uyên cấp +1 Linh Mạch mỗi 2 hiệp & duy trì mạch khiên liên hoàn.' },
  },
  {
    pet: 'xich_nhat_kim_o_nu',
    petName: 'Xích Nhật Kim Ô Nữ',
    element: 'Hỏa',
    weaponName: '« Phù Tang Thập Nhật Kim Ô Cung »',
    gemName: '« Thái Dương Chân Hỏa Kim Ô Ấn »',
    soulName: '« Phù Tang Kim Ô Thập Nhật Hồn »',
    wSkill: 'Thập Nhật Kim Ô Xuyên Thiên Tiễn',
    wDesc: 'Xuyên 58% DEF, thiêu đốt 12% HP tối đa (xuyên 70% Khiên) & tăng +18% Crit.',
    wHax: { defPiercePct: 0.58, burnOnHitPct: 0.12, burnIgnoresShield: true, flatCritPct: 0.18 },
    wUlt: { name: 'Phù Tang Thập Nhật Phần Khung', atkRatio: 2.12, defPierce: 0.65, burnPct: 0.12 },
    wGen: { name: 'Thập Nhật Chân Hỏa Luật', kind: 'burn_detonate_law', dmgMult: 0.23, burnBonusPct: 0.05, desc: 'Trục Vũ Khí: Mũi tên Thái Dương nổ thêm 5% MaxHP chân hỏa chuẩn lên địch đang cháy & tăng +23% sát thương.' },
    gSkill: 'Thái Dương Kim Ô Chân Hỏa Ấn',
    gDesc: 'Kháng 52% DoT, Khiên Chống DoT (-50% hao Khiên), đầu trận khiên 86% HP & phản đốt 8% HP.',
    gHax: { dotResistPct: 0.52, dotShieldResistPct: 0.55, startShieldPct: 0.86, reflectBurnPct: 0.08 },
    gUlt: { name: 'Kim Ô Nhật Luân Hộ Thể', shieldPct: 0.44, atkBuffPct: 0.22, atkBuffTurns: 2, cleanseAll: true },
    gGen: { name: 'Kim Ô Nhật Viêm Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.16, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Nhật Luân giảm 16% sát thương & tái lập 10% MaxHP khiên chân hỏa mỗi hiệp.' },
    sSkill: 'Phù Tang Thập Nhật Dương Hồn',
    sDesc: 'Đốt 10% HP mỗi đòn (xuyên 70% Khiên), bỏ qua 20% giảm ST địch & tích +7% ATK/hiệp (tối đa 5 tầng).',
    sHax: { burnOnHitPct: 0.10, burnIgnoresShield: true, ignoreEnemyDmgRedPct: 0.20, atkStackPct: 0.07, atkStackMax: 5 },
    sUlt: { name: 'Thập Nhật Kim Ô Khai Dương Vực', addLinhMach: 2, atkBuffPct: 0.26, atkBuffTurns: 2, burnPct: 0.10 },
    sGen: { name: 'Phù Tang Nhật Mạch Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.11, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Dương mạch Phù Tang nạp +1 Linh Mạch mỗi 2 hiệp & tăng +11% SPD.' },
  },
  {
    pet: 'xich_tieu_huynh_hoa_co',
    petName: 'Xích Tiêu Huỳnh Hỏa Cơ',
    element: 'Hỏa',
    weaponName: '« Xích Tiêu Tinh Diệm Huỳnh Hỏa Tiên »',
    gemName: '« Huỳnh Hỏa Bạo Liệt Tinh Đăng Châu »',
    soulName: '« Xích Tiêu Huỳnh Hỏa Thánh Cơ Hồn »',
    wSkill: 'Tinh Diệm Huỳnh Hỏa Bạo Tiên',
    wDesc: 'Tăng +24% Crit, +34% sát thương bạo kích & tích +8% ATK mỗi hiệp (tối đa 5 tầng).',
    wHax: { flatCritPct: 0.24, critDmgBonusPct: 0.34, atkStackPct: 0.08, atkStackMax: 5 },
    wUlt: { name: 'Huỳnh Hỏa Tinh Diệm Liên Bạo', atkRatio: 2.14, trueAtkRatio: 0.38, burnPct: 0.10 },
    wGen: { name: 'Huỳnh Hỏa Bạo Kích Phán Luật', kind: 'crit_pierce_law', dmgMult: 0.24, trueAtkPct: 0.20, desc: 'Trục Vũ Khí: Mọi đòn bạo kích Tinh Diệm tăng +24% uy lực & cộng thêm 20% ATK hỏa sát chuẩn.' },
    gSkill: 'Tinh Đăng Bạo Liệt Hộ Châu',
    gDesc: 'Đầu trận khiên 84% HP, khi khiên còn tăng +22% ATK, giảm 24% ST & phản đốt 8% HP.',
    gHax: { startShieldPct: 0.84, shieldActiveAtkBonusPct: 0.22, reflectBurnPct: 0.08, dmgRedPct: 0.24 },
    gUlt: { name: 'Tinh Đăng Huỳnh Quang Bích', shieldPct: 0.42, atkBuffPct: 0.24, atkBuffTurns: 2 },
    gGen: { name: 'Tinh Đăng Tinh Hỏa Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.16, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Tinh Đăng giảm 16% sát thương & tái tạo 10% MaxHP khiên mỗi hiệp.' },
    sSkill: 'Huỳnh Hỏa Thánh Cơ Bạo Mạch',
    sDesc: 'Đòn Crit cộng thêm 24% ATK sát thương chuẩn, tăng +18% Crit & đốt 8% HP (xuyên 70% Khiên).',
    sHax: { critBonusTrueAtkPct: 0.24, flatCritPct: 0.18, burnOnHitPct: 0.08, burnIgnoresShield: true },
    sUlt: { name: 'Thánh Cơ Tinh Diệm Tụ Mạch', addLinhMach: 2, atkBuffPct: 0.25, atkBuffTurns: 2, spdBuffPct: 0.18, spdBuffTurns: 2 },
    sGen: { name: 'Xích Tiêu Tinh Mạch Chu Kỳ', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.12, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Tinh Diệm cấp +1 Linh Mạch mỗi 2 hiệp & tăng +12% nhịp SPD.' },
  },
  {
    pet: 'cuu_tran_ngoc_quy_co',
    petName: 'Cửu Trấn Ngọc Quy Cơ',
    element: 'Thổ',
    weaponName: '« Hậu Thổ Cửu Trấn Huyền Quy Thuẫn »',
    gemName: '« Ngọc Quy Bất Động Địa Mạch Bội »',
    soulName: '« Hậu Thổ Bất Động Huyền Quy Hồn »',
    wSkill: 'Cửu Trấn Huyền Quy Trọng Thuẫn',
    wDesc: 'Chuyển 34% DEF thành ATK, phản 55% sát thương (xuyên 30% Khiên) & giảm 26% sát thương nhận vào.',
    wHax: { defToAtkPct: 0.34, reflectPct: 0.55, dmgRedPct: 0.26 },
    wUlt: { name: 'Hậu Thổ Cửu Trấn Chấn Địa', atkRatio: 1.90, shieldPct: 0.44, shieldReflectPct: 0.38, shieldReflectTurns: 2 },
    wGen: { name: 'Cửu Trấn Địa Giáp Phản Luật', kind: 'earth_juggernaut_law', dmgMult: 0.20, defScaleTruePct: 0.38, desc: 'Trục Vũ Khí: Biến 38% DEF của Cửu Trấn Ngọc Quy Cơ thành sát thương chuẩn cộng thêm & tăng +20% uy lực phản chấn.' },
    gSkill: 'Địa Mạch Bất Động Kim Thân',
    gDesc: 'Kháng 36% sát thương chuẩn, giảm 48% sát thương bạo kích, giảm 30% ST & đầu trận khiên 100% HP.',
    gHax: { trueDmgResistPct: 0.36, critDmgRedPct: 0.48, dmgRedPct: 0.30, startShieldPct: 1.0 },
    gUlt: { name: 'Ngọc Quy Bất Động Thần Ấn', shieldPct: 0.52, trueDmgResistBuffPct: 0.25, trueDmgResistBuffTurns: 2, defBuffPct: 0.28, defBuffTurns: 2 },
    gGen: { name: 'Ngọc Quy Địa Mạch Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.19, turnShieldPct: 0.12, desc: 'Trục Bảo Ngọc: Giảm 19% sát thương dội vào & sinh 12% MaxHP khiên Ngọc Quy mỗi hiệp.' },
    sSkill: 'Huyền Quy Bất Động Thần Hồn',
    sDesc: 'Tăng +20% DEF vĩnh viễn, chặn chí tử tại 1 HP (2 hiệp bất tử) & hồi 10% HP/hiệp.',
    sHax: { permanentDefBonusPct: 0.20, cheatDeathMinHp1ImmortalTurns: 2, turnHealPct: 0.10 },
    sUlt: { name: 'Hậu Thổ Quy Hồn Trấn Vực', addLinhMach: 2, defBuffPct: 0.28, defBuffTurns: 2, healPct: 0.24 },
    sGen: { name: 'Cửu Trấn Thổ Mạch Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.08, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Địa mạch Huyền Quy nạp +1 Linh Mạch mỗi 2 hiệp & duy trì thế thủ bất hoại.' },
  },
  {
    pet: 'cuu_sac_linh_duong_co',
    petName: 'Cửu Sắc Linh Dương Cơ',
    element: 'Thổ',
    weaponName: '« Đôn Hoàng Cửu Thải Phi Thiên Tỳ Bạch »',
    gemName: '« Đôn Hoàng Cửu Sắc Lưu Ly Bội »',
    soulName: '« Đôn Hoàng Cửu Sắc Thần Dương Hồn »',
    wSkill: 'Cửu Thải Phi Thiên Hấp Công',
    wDesc: 'Tăng +24% né tránh, mỗi lần né cướp 14% ATK địch (tối đa 3 tầng) & phản 50% sát thương (xuyên 30% Khiên).',
    wHax: { dodgePct: 0.24, onDodgeStealAtkPct: 0.14, onDodgeStealMaxStacks: 3, onDodgeStealTurns: 3, reflectPct: 0.50 },
    wUlt: { name: 'Đôn Hoàng Cửu Thải Phi Thiên Vũ', atkRatio: 1.94, stealAtkDefPct: 0.14, dodgeBuffPct: 0.26, dodgeBuffTurns: 2 },
    wGen: { name: 'Phi Thiên Cửu Sắc Phản Luật', kind: 'lunar_evasion_law', dmgMult: 0.21, trueAtkPct: 0.19, desc: 'Trục Vũ Khí: Dải lụa Phi Thiên tăng +21% sát thương & bồi 19% ATK Thổ sát chuẩn sau khi né tránh.' },
    gSkill: 'Cửu Sắc Lưu Ly Huyễn Giáp',
    gDesc: 'Phản 58% sát thương (xuyên 30% Khiên), tăng +22% né tránh, giảm 28% sát thương & đầu trận khiên 84% HP.',
    gHax: { reflectPct: 0.58, dodgePct: 0.22, dmgRedPct: 0.28, startShieldPct: 0.84 },
    gUlt: { name: 'Lưu Ly Cửu Sắc Huyễn Bình', shieldPct: 0.44, shieldReflectPct: 0.36, shieldReflectTurns: 2, guaranteeDodgeNextHit: true },
    gGen: { name: 'Đôn Hoàng Lưu Ly Thủ Hộ', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.17, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Lưu Ly Bội cắt 17% sát thương & tái tạo 10% MaxHP khiên mỗi hiệp.' },
    sSkill: 'Cửu Sắc Thần Dương Hồn Vũ',
    sDesc: 'Khi né hồi 12% HP, tăng +15% SPD vĩnh viễn & phản kích 85% ATK xuyên 50% DEF.',
    sHax: { onDodgeHealPct: 0.12, permanentSpdBonusPct: 0.15, dodgeCounterAtkRatio: 0.85, dodgeCounterDefPierce: 0.50, dodgeCounterLabel: 'Cửu Sắc Phản Ảnh' },
    sUlt: { name: 'Thần Dương Cửu Sắc Tụ Mạch', addLinhMach: 2, dodgeBuffPct: 0.24, dodgeBuffTurns: 2, healPct: 0.22 },
    sGen: { name: 'Đôn Hoàng Quang Mạch Chu Kỳ', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.12, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Cửu Sắc linh mạch cấp +1 Linh Mạch mỗi 2 hiệp & tăng +12% SPD.' },
  },
  {
    pet: 'kinh_loi_tu_yen_co',
    petName: 'Kinh Lôi Tử Yến Cơ',
    element: 'Lôi',
    weaponName: '« Kinh Lôi Chớp Ảnh Tử Yến Song Nhận »',
    gemName: '« Tử Điện Kinh Yến Lôi Dực Bội »',
    soulName: '« Kinh Lôi Tử Yến Chớp Ảnh Hồn »',
    wSkill: 'Chớp Ảnh Tử Yến Liên Nhận',
    wDesc: '38% tung thêm đòn sét 76% ATK xuyên 50% DEF, tăng +22% né tránh & tăng +16% SPD.',
    wHax: { extraStrike: { chance: 0.38, atkRatio: 0.76, defPierce: 0.50, label: 'Tử Yến Chớp Nhận' }, dodgePct: 0.22, permanentSpdBonusPct: 0.16 },
    wUlt: { name: 'Kinh Lôi Chớp Ảnh Tam Liên Trảm', atkRatio: 2.08, spdBuffPct: 0.22, spdBuffTurns: 2, trueAtkRatio: 0.34 },
    wGen: { name: 'Chớp Ảnh Siêu Tốc Trảm Luật', kind: 'speed_lightning_law', dmgMult: 0.23, trueAtkPct: 0.20, desc: 'Trục Vũ Khí: Kinh Lôi Tử Yến Cơ dẫn trước SPD nhận +23% sát thương & 20% ATK lôi sát chuẩn.' },
    gSkill: 'Tử Điện Lôi Dực Khinh Giáp',
    gDesc: 'Tăng +24% né tránh, 30% phản choáng kẻ đánh, +28% Kháng Bạo & đầu trận khiên 80% HP.',
    gHax: { dodgePct: 0.24, reflectStunChance: 0.30, startShieldPct: 0.80, critResistPct: 0.28 },
    gUlt: { name: 'Lôi Dực Chớp Ảnh Hộ Thân', shieldPct: 0.40, guaranteeDodgeNextHit: true, dodgeBuffPct: 0.24, dodgeBuffTurns: 2 },
    gGen: { name: 'Lôi Dực Huyễn Ảnh Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.16, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Giảm 16% sát thương trực diện & tạo 10% MaxHP khiên lôi điện mỗi hiệp.' },
    sSkill: 'Tử Yến Chớp Ảnh Thần Hành',
    sDesc: 'Tăng +18% SPD vĩnh viễn, 1 lần/trận hành động 2 lượt liên tiếp & cướp 25% SPD đầu trận.',
    sHax: { permanentSpdBonusPct: 0.18, doubleTurnOnce: true, startSpdStealPct: 0.25 },
    sUlt: { name: 'Chớp Ảnh Yến Hồn Khai Vực', addLinhMach: 2, spdBuffPct: 0.28, spdBuffTurns: 2, atkBuffPct: 0.18, atkBuffTurns: 2 },
    sGen: { name: 'Kinh Lôi Tật Phong Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.14, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Tăng +14% nhịp SPD & nạp +1 Linh Mạch mỗi 2 hiệp.' },
  },
  {
    pet: 'thien_am_loi_thien_co',
    petName: 'Thiên Âm Lôi Thiền Cơ',
    element: 'Lôi',
    weaponName: '« Thiên Âm Trầm Mặc Lôi Thiền Chung Trượng »',
    gemName: '« Lôi Âm Chấn Phạt Kim Thiền Ngọc »',
    soulName: '« Thiên Âm Kim Thiền Lôi Đình Hồn »',
    wSkill: 'Lôi Thiền Chung Phá Giảm Thương',
    wDesc: 'Bỏ qua 26% giảm ST địch, đòn Crit cộng 24% ATK chuẩn & 32% gây Choáng.',
    wHax: { ignoreEnemyDmgRedPct: 0.26, critBonusTrueAtkPct: 0.24, ccProc: { chance: 0.32, kind: 'stun', skill: 'Thiên Âm Trầm Mặc' } },
    wUlt: { name: 'Thiên Âm Lôi Chung Chấn Cửu Tiêu', atkRatio: 2.02, stunChance: 0.52, trueAtkRatio: 0.38 },
    wGen: { name: 'Thiên Âm Phá Luật Chấn Kích', kind: 'thunder_verdict_law', dmgMult: 0.22, trueAtkPct: 0.22, desc: 'Trục Vũ Khí: Sóng âm Lôi Thiền xuyên thủng phòng tuyến, tăng +22% sát thương & bồi 22% ATK chuẩn.' },
    gSkill: 'Kim Thiền Lôi Âm Hộ Tâm',
    gDesc: 'Kháng 75% khống chế, đầu trận khiên 88% HP, 30% phản choáng & giảm 26% sát thương.',
    gHax: { ccResistPct: 0.75, startShieldPct: 0.88, reflectStunChance: 0.30, dmgRedPct: 0.26 },
    gUlt: { name: 'Kim Thiền Phạm Âm Thánh Chung', shieldPct: 0.44, cleanseAll: true, trueDmgResistBuffPct: 0.22, trueDmgResistBuffTurns: 2 },
    gGen: { name: 'Kim Thiền Chung Hộ Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.17, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Chuông Kim Thiền giảm 17% sát thương & tái lập 10% MaxHP khiên mỗi hiệp.' },
    sSkill: 'Kim Thiền Lôi Đình Định Hồn',
    sDesc: 'Đầu trận khóa HAX địch 1 hiệp, xóa 1 buff địch mỗi 2 hiệp, xuyên 48% DEF & tăng +16% Crit.',
    sHax: { startHaxLockTurns: 1, defPiercePct: 0.48, flatCritPct: 0.16, stripEnemyBuffInterval: 2 },
    sUlt: { name: 'Lôi Đình Phạm Chung Khai Vực', addLinhMach: 2, atkBuffPct: 0.22, atkBuffTurns: 2, stunChance: 0.40 },
    sGen: { name: 'Thiên Âm Lôi Mạch Cộng Hưởng', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.11, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Tiếng chuông Thiên Âm sinh +1 Linh Mạch mỗi 2 hiệp & tăng +11% SPD.' },
  },
  {
    pet: 'dao_tri_bach_nga_co',
    petName: 'Dao Trì Bạch Nga Cơ',
    element: 'Quang',
    weaponName: '« Dao Trì Tịnh Thế Bạch Nga Thánh Cầm »',
    gemName: '« Thánh Quang Ngọc Vũ Bạch Nga Châu »',
    soulName: '« Dao Trì Bạch Nga Tịnh Thế Hồn »',
    wSkill: 'Bạch Nga Thánh Cầm Tịnh Hóa',
    wDesc: 'Thanh tẩy 1 debuff mỗi hiệp, xóa 1 buff địch mỗi 2 hiệp, hồi 12% HP/hiệp & cộng thêm 18% ATK ST chuẩn.',
    wHax: { turnCleanse: 1, stripEnemyBuffInterval: 2, turnHealPct: 0.12, bonusTrueAtkPct: 0.18 },
    wUlt: { name: 'Dao Trì Thánh Cầm Tịnh Thế Khúc', atkRatio: 1.88, healPct: 0.30, cleanseAll: true, stripBuffCount: 2 },
    wGen: { name: 'Thánh Cầm Tịnh Quang Phán Luật', kind: 'verdant_vitality_law', dmgMult: 0.20, trueAtkPct: 0.20, desc: 'Trục Vũ Khí: Âm luật Dao Trì tăng +20% sát thương & 20% ATK Quang sát chuẩn khi Bạch Nga Cơ còn trên 60% HP.' },
    gSkill: 'Thánh Quang Ngọc Vũ Hộ Châu',
    gDesc: 'Hấp thụ 36% sát thương thành khiên, kháng 45% bạo kích, giảm 30% sát thương & đầu trận khiên 92% HP.',
    gHax: { absorbDmgAsShieldPct: 0.36, critResistPct: 0.45, dmgRedPct: 0.30, startShieldPct: 0.92 },
    gUlt: { name: 'Ngọc Vũ Thánh Quang Tuyệt Giới', shieldPct: 0.48, healPct: 0.26, trueDmgResistBuffPct: 0.22, trueDmgResistBuffTurns: 2 },
    gGen: { name: 'Bạch Nga Thánh Vũ Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.18, turnHealPct: 0.08, desc: 'Trục Bảo Ngọc: Ngọc Vũ Châu cắt 18% sát thương & hồi 8% MaxHP mỗi hiệp.' },
    sSkill: 'Dao Trì Tịnh Thế Tiên Hồn',
    sDesc: 'Miễn nhiễm khống chế toàn diện, hồi 12% HP/hiệp & tăng +24% hiệu quả hồi phục.',
    sHax: { ccImmuneAll: true, turnHealPct: 0.12, healBonusPct: 0.24 },
    sUlt: { name: 'Dao Trì Tiên Hồn Khai Thánh Vực', addLinhMach: 2, healPct: 0.28, shieldPct: 0.32 },
    sGen: { name: 'Dao Trì Thánh Mạch Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.10, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Thánh mạch Dao Trì sinh +1 Linh Mạch mỗi 2 hiệp & tăng +10% nhịp SPD.' },
  },
  {
    pet: 'thien_quang_huyen_diep_tien',
    petName: 'Thiên Quang Huyễn Điệp Tiên',
    element: 'Quang',
    weaponName: '« Thiên Quang Thất Thải Lăng Kính Quyền Trượng »',
    gemName: '« Thất Thải Mộng Kính Thần Điệp Ngọc »',
    soulName: '« Thiên Quang Lăng Kính Thần Điệp Hồn »',
    wSkill: 'Thất Thải Lăng Kính Huyễn Quang',
    wDesc: '24% mù lòa bị động, 32% ru ngủ đối thủ, xuyên 46% DEF & tăng +16% độ chính xác.',
    wHax: { passiveBlindChance: 0.24, ccProc: { chance: 0.32, kind: 'sleep', skill: 'Thất Thải Mộng Điệp' }, flatAccuracyBonus: 0.16, defPiercePct: 0.46 },
    wUlt: { name: 'Thất Thải Lăng Kính Huyễn Giới', atkRatio: 1.94, blindTurns: 2, trueAtkRatio: 0.34 },
    wGen: { name: 'Lăng Kính Khúc Xạ Phán Luật', kind: 'prism_illusion_law', dmgMult: 0.21, trueAtkPct: 0.19, desc: 'Trục Vũ Khí: Ánh sáng khúc xạ tăng +21% sát thương & 19% ATK Quang sát chuẩn xuyên né tránh.' },
    gSkill: 'Mộng Kính Thần Điệp Hộ Ngọc',
    gDesc: 'Giảm 20% chính xác địch (2 hiệp), tăng +24% né tránh & đầu trận khiên 86% HP.',
    gHax: { enemyAccDebuffPct: 0.20, enemyAccDebuffTurns: 2, dodgePct: 0.24, startShieldPct: 0.86 },
    gUlt: { name: 'Mộng Kính Thất Thải Hộ Bình', shieldPct: 0.44, blindTurns: 1, dodgeBuffPct: 0.26, dodgeBuffTurns: 2 },
    gGen: { name: 'Thần Điệp Mộng Ảnh Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.16, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Mộng Kính cắt 16% sát thương & tái lập 10% MaxHP khiên huyễn quang mỗi hiệp.' },
    sSkill: 'Lăng Kính Thần Điệp Mộng Hồn',
    sDesc: 'Giảm 22% sát thương địch (2 hiệp), hồi 10% HP/hiệp & tăng +15% SPD vĩnh viễn.',
    sHax: { hitEnemyDmgDebuffPct: 0.22, hitEnemyDmgDebuffTurns: 2, turnHealPct: 0.10, permanentSpdBonusPct: 0.15 },
    sUlt: { name: 'Thần Điệp Lăng Kính Tụ Mạch', addLinhMach: 2, blindTurns: 1, spdBuffPct: 0.22, spdBuffTurns: 2 },
    sGen: { name: 'Thất Thải Quang Mạch Chu Kỳ', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.12, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Lăng Kính sinh +1 Linh Mạch mỗi 2 hiệp & tăng +12% nhịp SPD.' },
  },
  {
    pet: 'tuyet_da_ngan_xa_co',
    petName: 'Tuyệt Dạ Ngân Xà Cơ',
    element: 'Ám',
    weaponName: '« Tuyệt Dạ Băng Độc Ngân Xà Nhuyễn Kiếm »',
    gemName: '« Ngân Xà Phệ Độc Huyết Tinh Ngọc »',
    soulName: '« Tuyệt Dạ Ngân Xà Ma Đế Hồn »',
    wSkill: 'Băng Độc Ngân Xà Phá Giáp',
    wDesc: 'Tẩm kịch độc 11% HP (xuyên 70% Khiên), mỗi đòn phá 14% DEF (tối đa 56%) & hút 28% máu.',
    wHax: { poisonPct: 0.11, poisonIgnoresShield: true, defDebuffPerHitPct: 0.14, defDebuffMaxTotal: 0.56, lifestealPct: 0.28 },
    wUlt: { name: 'Ngân Xà Tuyệt Dạ Độc Nhận Trảm', atkRatio: 2.02, poisonPct: 0.12, lifestealUltPct: 0.35 },
    wGen: { name: 'Ngân Xà Thực Giáp Độc Luật', kind: 'venom_corrode_law', dmgMult: 0.22, venomTruePct: 0.06, desc: 'Trục Vũ Khí: Mục tiêu trúng Độc chịu thêm +22% sát thương & 6% MaxHP độc sát chuẩn mỗi đòn.' },
    gSkill: 'Huyết Tinh Ngân Xà Phệ Độc',
    gDesc: 'Đầu trận khiên 82% HP, chuyển 42% sát thương độc thành khiên, kháng 50% DoT & giảm 28% sát thương nhận vào.',
    gHax: { poisonToShieldPct: 0.42, dotResistPct: 0.50, dmgRedPct: 0.28, startShieldPct: 0.82 },
    gUlt: { name: 'Huyết Tinh Ngân Xà Hộ Giáp', shieldPct: 0.42, healPct: 0.26, defBuffPct: 0.22, defBuffTurns: 2 },
    gGen: { name: 'Ngân Xà Huyết Ngọc Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.17, turnHealPct: 0.07, desc: 'Trục Bảo Ngọc: Huyết Tinh Ngọc giảm 17% sát thương & hồi 7% MaxHP mỗi hiệp.' },
    sSkill: 'Ngân Xà Ma Đế Độc Mạch',
    sDesc: 'Giảm 50% hồi máu địch, hút 26% sát thương & tăng +15% SPD vĩnh viễn.',
    sHax: { enemyHealRedPct: 0.50, lifestealPct: 0.26, permanentSpdBonusPct: 0.15 },
    sUlt: { name: 'Ma Đế Ngân Xà Khai Độc Vực', addLinhMach: 2, poisonPct: 0.10, atkBuffPct: 0.22, atkBuffTurns: 2 },
    sGen: { name: 'Tuyệt Dạ Độc Mạch Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.11, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Độc mạch Tuyệt Dạ cấp +1 Linh Mạch mỗi 2 hiệp & tăng +11% SPD.' },
  },
  {
    pet: 'da_uyen_huyen_nha_co',
    petName: 'Dạ Uyên Huyền Nha Cơ',
    element: 'Ám',
    weaponName: '« Dạ Uyên Đoạt Mệnh Huyền Nha Liêm »',
    gemName: '« Ám Nha Trảm Hồn Huyền Vũ Ngọc »',
    soulName: '« Dạ Uyên Huyền Nha Tuyệt Sát Hồn »',
    wSkill: 'Huyền Nha Đoạt Mệnh Trảm Hồn',
    wDesc: 'Xuyên 52% khiên, địch dưới 26% HP có 45% kết liễu tức thì & địch dưới 50% HP chịu +28% ST.',
    wHax: { shieldPiercePct: 0.52, executeHpPct: 0.26, executeChance: 0.45, lowEnemyHpThreshold: 0.50, lowEnemyHpBonusDmgPct: 0.28 },
    wUlt: { name: 'Dạ Uyên Huyền Liêm Đoạt Mệnh', atkRatio: 2.15, shieldPierce: 0.62, trueAtkRatio: 0.36 },
    wGen: { name: 'Huyền Liêm Tuyệt Sát Luật', kind: 'blood_execute_law', dmgMult: 0.25, lowHpThreshold: 0.50, desc: 'Trục Vũ Khí: Mục tiêu dưới 50% HP chịu thêm +25% sát thương trảm sát từ Dạ Uyên Huyền Nha Cơ.' },
    gSkill: 'Huyền Vũ Ám Nha Hộ Hồn Ngọc',
    gDesc: 'Chặn đòn chí tử tại 15% HP (1 hiệp bất tử), hút 26% sát thương & đầu trận khiên 80% HP.',
    gHax: { cheatDeathHpPct: 0.15, cheatDeathImmortalTurns: 1, lifestealPct: 0.26, startShieldPct: 0.80 },
    gUlt: { name: 'Huyền Vũ Ám Ảnh Hộ Thể', shieldPct: 0.42, lifestealUltPct: 0.40, dodgeBuffPct: 0.22, dodgeBuffTurns: 2 },
    gGen: { name: 'Ám Nha Huyền Vũ Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.16, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Giảm 16% sát thương & tái tạo 10% MaxHP khiên Ám Nha mỗi hiệp.' },
    sSkill: 'Dạ Uyên Huyền Nha Truy Hồn',
    sDesc: 'Xuyên 52% DEF, tăng +16% SPD vĩnh viễn & tăng +18% Crit.',
    sHax: { defPiercePct: 0.52, permanentSpdBonusPct: 0.16, flatCritPct: 0.18 },
    sUlt: { name: 'Huyền Nha Tuyệt Sát Tụ Vực', addLinhMach: 2, atkBuffPct: 0.25, atkBuffTurns: 2, spdBuffPct: 0.20, spdBuffTurns: 2 },
    sGen: { name: 'Dạ Uyên Sát Mạch Chu Kỳ', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.13, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Dạ Uyên nạp +1 Linh Mạch mỗi 2 hiệp & tăng +13% nhịp SPD truy sát.' },
  },
  {
    pet: 'ngan_ha_tinh_kinh_co',
    petName: 'Ngân Hà Tinh Kình Cơ',
    element: 'Hư Không',
    weaponName: '« Ngân Hà Hộ Hải Tinh Kình Trọng Kích »',
    gemName: '« Tinh Hải Hộ Thuẫn Ngân Hà Châu »',
    soulName: '« Ngân Hà Tinh Kình Hộ Hải Hồn »',
    wSkill: 'Tinh Kình Trọng Kích Hải Trấn',
    wDesc: 'Khi còn khiên tăng +26% ATK, xuyên 50% DEF & chuyển 30% sát thương gây ra thành khiên.',
    wHax: { shieldActiveAtkBonusPct: 0.26, defPiercePct: 0.50, dmgDealtToShieldPct: 0.30 },
    wUlt: { name: 'Ngân Hà Tinh Kình Phá Hải Kích', atkRatio: 2.00, shieldPct: 0.40, trueAtkRatio: 0.34 },
    wGen: { name: 'Tinh Kình Trọng Hải Phá Luật', kind: 'abyss_shield_law', dmgMult: 0.22, shieldToTruePct: 0.18, desc: 'Trục Vũ Khí: Khi có khiên Ngân Hà, đòn kích tăng +22% sát thương & cộng thêm 18% lượng khiên thành sát thương chuẩn.' },
    gSkill: 'Tinh Hải Ngân Hà Vô Tận Thuẫn',
    gDesc: 'Đầu trận khiên 104% HP, mỗi 2 hiệp bổ sung khiên 38% HP, giảm 30% ST khi còn khiên & kháng 30% ST chuẩn.',
    gHax: { startShieldPct: 1.04, turnShieldInterval: 2, turnShieldPct: 0.38, shieldActiveDmgRedPct: 0.30, trueDmgResistPct: 0.30 },
    gUlt: { name: 'Ngân Hà Tinh Hải Thần Bích', shieldPct: 0.54, trueDmgResistBuffPct: 0.24, trueDmgResistBuffTurns: 2 },
    gGen: { name: 'Ngân Hà Châu Tinh Bích Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.18, turnShieldPct: 0.13, desc: 'Trục Bảo Ngọc: Mỗi hiệp sinh 13% MaxHP khiên Tinh Hải & giảm 18% sát thương.' },
    sSkill: 'Tinh Kình Hộ Hải Tinh Mạch',
    sDesc: 'Cứ 2 hiệp cướp 38% khiên địch, tăng +26% độ dày khiên & hồi 10% HP/hiệp.',
    sHax: { stealShieldEvery2TurnsPct: 0.38, shieldBonusPct: 0.26, turnHealPct: 0.10 },
    sUlt: { name: 'Hộ Hải Tinh Kình Khai Tinh Vực', addLinhMach: 2, shieldPct: 0.42, defBuffPct: 0.22, defBuffTurns: 2 },
    sGen: { name: 'Ngân Hà Tinh Mạch Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.10, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Tinh Hải cấp +1 Linh Mạch mỗi 2 hiệp & duy trì mạch khiên ngân hà.' },
  },
  {
    pet: 'luu_ly_tinh_nga_co',
    petName: 'Lưu Ly Tinh Nga Cơ',
    element: 'Hư Không',
    weaponName: '« Lưu Ly Nhật Thực Tinh Nga Song Kính Đao »',
    gemName: '« Lưu Ly Tinh Kính Nhật Thực Ngọc »',
    soulName: '« Lưu Ly Tinh Nga Nhật Thực Hồn »',
    wSkill: 'Nhật Thực Song Kính Phản Đao',
    wDesc: 'Tăng +24% né tránh, khi né tăng +12% ATK (tối đa 4 tầng) & phản 54% sát thương (xuyên 30% Khiên).',
    wHax: { dodgePct: 0.24, onDodgeAtkBuffPct: 0.12, onDodgeAtkBuffMax: 0.48, reflectPct: 0.54 },
    wUlt: { name: 'Lưu Ly Nhật Thực Song Kính Trảm', atkRatio: 2.02, dodgeBuffPct: 0.25, dodgeBuffTurns: 2, trueAtkRatio: 0.36 },
    wGen: { name: 'Tinh Kính Nhật Thực Phản Luật', kind: 'void_mirror_law', dmgMult: 0.22, trueAtkPct: 0.20, desc: 'Trục Vũ Khí: Song Kính Đao khuếch đại +22% sát thương & 20% ATK Hư Không chuẩn sau mỗi pha phản chiếu.' },
    gSkill: 'Tinh Kính Nhật Thực Hộ Ngọc',
    gDesc: 'Phản 56% sát thương (xuyên 30% Khiên), 38% phản ngược debuff, +20% Né tránh & đầu trận nhận khiên 84% HP.',
    gHax: { reflectPct: 0.56, debuffReflectChance: 0.38, startShieldPct: 0.84, dodgePct: 0.20 },
    gUlt: { name: 'Nhật Thực Lưu Ly Phản Kính', shieldPct: 0.44, reflectAllDebuffs: true, shieldReflectPct: 0.36, shieldReflectTurns: 2 },
    gGen: { name: 'Lưu Ly Nhật Thực Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.17, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Tinh Kính giảm 17% sát thương & tái lập 10% MaxHP khiên mỗi hiệp.' },
    sSkill: 'Tinh Nga Nhật Thực Ảo Hồn',
    sDesc: '22% mù lòa bị động, +16% Né tránh, tăng +15% SPD vĩnh viễn & hồi 10% HP/hiệp.',
    sHax: { passiveBlindChance: 0.22, permanentSpdBonusPct: 0.15, turnHealPct: 0.10, dodgePct: 0.16 },
    sUlt: { name: 'Nhật Thực Tinh Nga Khai Vực', addLinhMach: 2, blindTurns: 1, spdBuffPct: 0.22, spdBuffTurns: 2 },
    sGen: { name: 'Lưu Ly Tinh Thực Chu Kỳ', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.12, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Nhật Thực Tinh Nga sinh +1 Linh Mạch mỗi 2 hiệp & tăng +12% SPD.' },
  },
  {
    pet: 'cuu_thien_long_phuong_co',
    petName: 'Cửu Thiên Long Phượng Cơ',
    element: 'Hỗn Độn',
    weaponName: '« Cửu Thiên Song Diễm Long Phượng Song Kiếm »',
    gemName: '« Song Diễm Long Phượng Hỗn Độn Châu »',
    soulName: '« Cửu Thiên Long Phượng Song Diệm Hồn »',
    wSkill: 'Long Phượng Song Diễm Trảm',
    wDesc: 'Xuyên 54% DEF, thiêu đốt 11% HP (xuyên 70% Khiên) & 35% tung thêm kiếm khí Song Diễm 72% ATK xuyên 55% DEF.',
    wHax: { defPiercePct: 0.54, burnOnHitPct: 0.11, burnIgnoresShield: true, extraStrike: { chance: 0.35, atkRatio: 0.72, defPierce: 0.55, label: 'Long Phượng Song Diễm' } },
    wUlt: { name: 'Cửu Thiên Long Phượng Hợp Bích Trảm', atkRatio: 2.12, burnPct: 0.12, trueAtkRatio: 0.38 },
    wGen: { name: 'Song Diễm Long Phượng Luật', kind: 'burn_detonate_law', dmgMult: 0.23, burnBonusPct: 0.05, desc: 'Trục Vũ Khí: Song kiếm Long Phượng nổ thêm 5% MaxHP Hỗn Độn hỏa chuẩn & +23% sát thương lên địch đang cháy.' },
    gSkill: 'Long Phượng Hỗn Độn Niết Bàn Châu',
    gDesc: 'Hồi sinh 60% HP kèm khiên 45% HP (1 lần/trận), giảm 28% sát thương & kháng 28% ST chuẩn.',
    gHax: { reviveHpPct: 0.60, reviveShieldPct: 0.45, dmgRedPct: 0.28, trueDmgResistPct: 0.28 },
    gUlt: { name: 'Song Diễm Hỗn Độn Thần Thuẫn', shieldPct: 0.46, healPct: 0.28, cleanseAll: true },
    gGen: { name: 'Long Phượng Hỗn Độn Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.17, turnShieldPct: 0.11, desc: 'Trục Bảo Ngọc: Hỗn Độn Châu giảm 17% sát thương & tạo 11% MaxHP khiên Song Diễm mỗi hiệp.' },
    sSkill: 'Long Phượng Song Diệm Thánh Hồn',
    sDesc: 'Tích +8% ATK mỗi hiệp (tối đa 5 tầng), hồi 11% HP/hiệp & đốt 9% HP (xuyên 70% Khiên).',
    sHax: { atkStackPct: 0.08, atkStackMax: 5, turnHealPct: 0.11, burnOnHitPct: 0.09, burnIgnoresShield: true },
    sUlt: { name: 'Cửu Thiên Long Phượng Khai Hỗn Vực', addLinhMach: 2, atkBuffPct: 0.26, atkBuffTurns: 2, healPct: 0.22 },
    sGen: { name: 'Long Phượng Hỗn Mạch Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.11, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Long Phượng giao hòa sinh +1 Linh Mạch mỗi 2 hiệp & rút ngắn hồi chiêu.' },
  },
  {
    pet: 'hong_mong_dao_lien_co',
    petName: 'Hồng Mông Đạo Liên Cơ',
    element: 'Hỗn Độn',
    weaponName: '« Hồng Mông Khai Nguyên Đạo Liên Bảo Trượng »',
    gemName: '« Hồng Mông Đạo Đài Khai Nguyên Liên Ngọc »',
    soulName: '« Hồng Mông Đạo Liên Khai Nguyên Hồn »',
    wSkill: 'Khai Nguyên Đạo Liên Bảo Trượng',
    wDesc: 'Xóa 1 buff địch mỗi 2 hiệp, xuyên 50% DEF, bỏ qua 22% giảm ST địch & cộng thêm 22% ATK sát thương chuẩn.',
    wHax: { stripEnemyBuffInterval: 2, ignoreEnemyDmgRedPct: 0.22, bonusTrueAtkPct: 0.22, defPiercePct: 0.50 },
    wUlt: { name: 'Khai Nguyên Thanh Liên Phán Thế', atkRatio: 2.02, stripBuffCount: 2, trueAtkRatio: 0.40 },
    wGen: { name: 'Đạo Liên Khai Nguyên Phán Luật', kind: 'chaos_charm_execute', dmgMult: 0.22, stealAtkPct: 0.08, desc: 'Trục Vũ Khí: Đạo Liên Trượng rút 8% ATK địch & khuếch đại +22% sát thương Khai Nguyên.' },
    gSkill: 'Đạo Đài Khai Nguyên Bất Hoại Ngọc',
    gDesc: 'Đầu trận khiên 104% HP, miễn choáng 3 hiệp, chặn chí tử tại 1 HP (2 hiệp bất tử) & kháng 32% ST chuẩn.',
    gHax: { startShieldPct: 1.04, stunImmuneTurns: 3, cheatDeathMinHp1ImmortalTurns: 2, trueDmgResistPct: 0.32 },
    gUlt: { name: 'Hồng Mông Đạo Đài Cửu Phẩm Thuẫn', shieldPct: 0.52, healPct: 0.26, cleanseAll: true },
    gGen: { name: 'Đạo Đài Liên Hoa Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.18, turnShieldPct: 0.12, desc: 'Trục Bảo Ngọc: Đạo Đài cắt 18% sát thương & tái lập 12% MaxHP khiên Thanh Liên mỗi hiệp.' },
    sSkill: 'Đạo Liên Khai Nguyên Hỗn Hồn',
    sDesc: 'Thanh tẩy 1 debuff mỗi hiệp, hồi 12% HP/hiệp, giảm 24% ST & chống kết liễu tức thì.',
    sHax: { turnCleanse: 1, turnHealPct: 0.12, executeBlock: true, dmgRedPct: 0.24 },
    sUlt: { name: 'Hồng Mông Đạo Liên Khai Thiên Vực', addLinhMach: 2, shieldPct: 0.36, healPct: 0.24 },
    sGen: { name: 'Khai Nguyên Đạo Mạch Bất Tận', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.10, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Đạo Liên sinh +1 Linh Mạch mỗi 2 hiệp & ổn định chu kỳ Thần Kỹ.' },
  },
  {
    pet: 'kim_si_dai_bang_co',
    petName: 'Kim Sí Đại Bằng Cơ',
    element: 'Kim',
    weaponName: '« Kim Sí Đại Bằng Liệt Không Chiến Kích »',
    gemName: '« Bằng Dực Liệt Không Kim Vũ Ấn »',
    soulName: '« Kim Sí Đại Bằng Cửu Thiên Hồn »',
    wSkill: 'Liệt Không Chiến Kích Xuyên Mây',
    wDesc: 'Xuyên 56% DEF, bỏ qua 55% né tránh của mục tiêu, tăng +16% Crit & +18% SPD vĩnh viễn.',
    wHax: { defPiercePct: 0.56, dodgeIgnorePct: 0.55, permanentSpdBonusPct: 0.18, flatCritPct: 0.16 },
    wUlt: { name: 'Đại Bằng Liệt Không Cửu Vạn Lý', atkRatio: 2.12, defPierce: 0.64, trueAtkRatio: 0.36 },
    wGen: { name: 'Đại Bằng Liệt Không Trảm Luật', kind: 'speed_lightning_law', dmgMult: 0.23, trueAtkPct: 0.21, desc: 'Trục Vũ Khí: Khi dẫn tốc SPD, Kim Sí Đại Bằng Cơ gây thêm +23% sát thương & 21% ATK Kim sát chuẩn xuyên né.' },
    gSkill: 'Bằng Dực Kim Vũ Bất Phá Ấn',
    gDesc: 'Tăng +24% né tránh, đầu trận khiên 84% HP (Khiên giảm 40% ST Vật Lý) & giảm 26% sát thương.',
    gHax: { dodgePct: 0.24, startShieldPct: 0.84, dmgRedPct: 0.26, shieldMitigateType: 'phys', shieldMitigatePct: 0.40 },
    gUlt: { name: 'Kim Vũ Bằng Dực Hộ Không', shieldPct: 0.42, guaranteeDodgeNextHit: true, spdBuffPct: 0.24, spdBuffTurns: 2 },
    gGen: { name: 'Kim Vũ Liệt Phong Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.16, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Bằng Dực Ấn giảm 16% sát thương & tạo 10% MaxHP khiên Kim Vũ mỗi hiệp.' },
    sSkill: 'Kim Sí Đại Bằng Cửu Thiên Tốc',
    sDesc: 'Luôn tiên công, tăng +18% SPD vĩnh viễn & 34% tung thêm đòn Kim Dực 72% ATK xuyên 55% DEF.',
    sHax: { firstStrike: true, permanentSpdBonusPct: 0.18, extraStrike: { chance: 0.34, atkRatio: 0.72, defPierce: 0.55, label: 'Kim Dực Liệt Phong' } },
    sUlt: { name: 'Cửu Thiên Bằng Hồn Tụ Vực', addLinhMach: 2, spdBuffPct: 0.26, spdBuffTurns: 2, atkBuffPct: 0.22, atkBuffTurns: 2 },
    sGen: { name: 'Cửu Thiên Phong Mạch Chu Kỳ', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.14, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Tăng +14% nhịp SPD Cửu Thiên & nạp +1 Linh Mạch mỗi 2 hiệp.' },
  },
  {
    pet: 'thai_at_bach_trach_co',
    petName: 'Thái Ất Bạch Trạch Cơ',
    element: 'Mộc',
    weaponName: '« Thái Ất Bạch Trạch Đồ Giám Ngọc Quyển »',
    gemName: '« Bạch Trạch Thông Thiên Vạn Vật Ngọc »',
    soulName: '« Thái Ất Bạch Trạch Thánh Thú Hồn »',
    wSkill: 'Đồ Giám Ngọc Quyển Phá Giải',
    wDesc: 'Xóa 1 buff địch mỗi 2 hiệp, xuyên 48% DEF, thanh tẩy 1 debuff mỗi hiệp & tăng +24% hiệu quả hồi máu.',
    wHax: { stripEnemyBuffInterval: 2, turnCleanse: 1, healBonusPct: 0.24, defPiercePct: 0.48 },
    wUlt: { name: 'Bạch Trạch Đồ Giám Phán Vạn Vật', atkRatio: 1.90, stripBuffCount: 2, healPct: 0.28, cleanseAll: true },
    wGen: { name: 'Đồ Giám Giải Luật Phán Quyết', kind: 'verdant_vitality_law', dmgMult: 0.21, trueAtkPct: 0.19, desc: 'Trục Vũ Khí: Giải mã điểm yếu địch tăng +21% sát thương & 19% ATK Mộc sát chuẩn.' },
    gSkill: 'Thông Thiên Vạn Vật Hộ Ngọc',
    gDesc: 'Hồi 14% HP mỗi hiệp, kháng 52% DoT, Khiên Chống DoT (-50% hao Khiên) & kháng 30% sát thương chuẩn.',
    gHax: { turnHealPct: 0.14, dotResistPct: 0.52, dotShieldResistPct: 0.55, trueDmgResistPct: 0.30 },
    gUlt: { name: 'Vạn Vật Tịnh Hóa Bạch Trạch Bình', shieldPct: 0.44, healPct: 0.34, trueDmgResistBuffPct: 0.22, trueDmgResistBuffTurns: 2 },
    gGen: { name: 'Bạch Trạch Thông Thiên Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.18, turnHealPct: 0.08, desc: 'Trục Bảo Ngọc: Vạn Vật Ngọc cắt 18% sát thương & hồi 8% MaxHP mỗi hiệp.' },
    sSkill: 'Thái Ất Bạch Trạch Tiên Dược Hồn',
    sDesc: 'Miễn nhiễm khống chế cơ bản, thanh tẩy 1 debuff mỗi hiệp, hồi 16% HP mỗi 2 hiệp & tăng +26% hiệu quả hồi phục.',
    sHax: { ccImmuneBasic: true, turnHealInterval: 2, turnHealPct: 0.16, healBonusPct: 0.26, turnCleanse: 1 },
    sUlt: { name: 'Thánh Thú Bạch Trạch Tụ Dược Vực', addLinhMach: 2, healPct: 0.30, defBuffPct: 0.22, defBuffTurns: 2 },
    sGen: { name: 'Thái Ất Linh Mạch Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.10, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Đồ Giám cấp +1 Linh Mạch mỗi 2 hiệp & tăng +10% nhịp SPD.' },
  },
  {
    pet: 'thuong_minh_giao_nhan_co',
    petName: 'Thương Minh Giao Nhân Cơ',
    element: 'Thủy',
    weaponName: '« Thương Minh Giao Nhân Khấp Châu Thủy Địch »',
    gemName: '« Giao Châu Khấp Lệ Hải Tâm Bảo Ngọc »',
    soulName: '« Thương Minh Giao Hoàng Thâm Hải Hồn »',
    wSkill: 'Khấp Châu Thủy Địch Huyễn Âm',
    wDesc: '36% phản ngược debuff, chuyển 28% sát thương gây ra thành khiên & 30% đóng băng.',
    wHax: { debuffReflectChance: 0.36, dmgDealtToShieldPct: 0.28, ccProc: { chance: 0.30, kind: 'freeze', skill: 'Giao Địch Băng Tâm' } },
    wUlt: { name: 'Khấp Châu Thủy Địch Hải Khiếu', atkRatio: 1.92, shieldPct: 0.38, reflectAllDebuffs: true },
    wGen: { name: 'Giao Địch Triều Âm Phá Luật', kind: 'abyss_shield_law', dmgMult: 0.21, shieldToTruePct: 0.17, desc: 'Trục Vũ Khí: Khi có khiên Giao Châu, tiếng sáo tăng +21% sát thương & cộng thêm 17% lượng khiên thành sát thương chuẩn.' },
    gSkill: 'Hải Tâm Giao Châu Vô Tận Giáp',
    gDesc: 'Đầu trận khiên 100% HP, hấp thụ 35% sát thương thành khiên, tăng +28% độ dày khiên & giảm 28% ST.',
    gHax: { startShieldPct: 1.0, absorbDmgAsShieldPct: 0.35, shieldBonusPct: 0.28, dmgRedPct: 0.28 },
    gUlt: { name: 'Hải Tâm Giao Châu Thánh Bích', shieldPct: 0.50, healPct: 0.24, cleanseAll: true },
    gGen: { name: 'Giao Châu Hải Tâm Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.18, turnShieldPct: 0.12, desc: 'Trục Bảo Ngọc: Mỗi hiệp sinh 12% MaxHP khiên Hải Tâm & giảm 18% sát thương.' },
    sSkill: 'Giao Hoàng Thâm Hải Triều Hồn',
    sDesc: 'Hồi 11% HP/hiệp, mỗi 2 hiệp cướp 35% khiên địch & giảm 20% sát thương địch (2 hiệp).',
    sHax: { turnHealPct: 0.11, stealShieldEvery2TurnsPct: 0.35, hitEnemyDmgDebuffPct: 0.20, hitEnemyDmgDebuffTurns: 2 },
    sUlt: { name: 'Giao Hoàng Thâm Hải Tụ Mạch', addLinhMach: 2, shieldPct: 0.38, healPct: 0.22 },
    sGen: { name: 'Thương Minh Hải Mạch Chu Kỳ', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.11, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Hải Tâm cấp +1 Linh Mạch mỗi 2 hiệp & tăng +11% SPD.' },
  },
  {
    pet: 'xich_viem_thien_su_nu',
    petName: 'Xích Viêm Thiên Sư Nữ',
    element: 'Hỏa',
    weaponName: '« Xích Viêm Phần Thiên Sư Đế Đại Đao »',
    gemName: '« Thiên Sư Phần Nộ Dung Nham Hỏa Châu »',
    soulName: '« Xích Viêm Thiên Sư Bạo Diệm Hồn »',
    wSkill: 'Sư Đế Đại Đao Cuồng Diệm Trảm',
    wDesc: 'Tích +8% ATK mỗi hiệp (tối đa 5 tầng), xuyên 56% DEF, +20% Crit & +32% sát thương bạo kích.',
    wHax: { atkStackPct: 0.08, atkStackMax: 5, defPiercePct: 0.56, flatCritPct: 0.20, critDmgBonusPct: 0.32 },
    wUlt: { name: 'Xích Viêm Sư Đế Phần Thiên Đao', atkRatio: 2.18, defPierce: 0.65, burnPct: 0.11 },
    wGen: { name: 'Sư Đế Bạo Diệm Phá Luật', kind: 'crit_pierce_law', dmgMult: 0.24, trueAtkPct: 0.22, desc: 'Trục Vũ Khí: Đại Đao Xích Viêm cộng +24% uy lực bạo kích & 22% ATK dung nham sát chuẩn.' },
    gSkill: 'Dung Nham Hỏa Châu Sư Giáp',
    gDesc: 'Đầu trận khiên 88% HP, khi còn khiên tăng +24% ATK, phản đốt 9% HP & giảm 26% ST.',
    gHax: { startShieldPct: 0.88, shieldActiveAtkBonusPct: 0.24, reflectBurnPct: 0.09, dmgRedPct: 0.26 },
    gUlt: { name: 'Thiên Sư Dung Nham Hộ Thuẫn', shieldPct: 0.44, atkBuffPct: 0.26, atkBuffTurns: 2 },
    gGen: { name: 'Dung Nham Sư Vương Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.16, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Hỏa Châu giảm 16% sát thương & tái tạo 10% MaxHP khiên dung nham mỗi hiệp.' },
    sSkill: 'Thiên Sư Bạo Diệm Sư Hống',
    sDesc: 'Đốt 10% HP mỗi đòn (xuyên 70% Khiên), địch dưới 45% HP chịu +25% ST & đòn Crit cộng 22% ATK chuẩn.',
    sHax: { burnOnHitPct: 0.10, burnIgnoresShield: true, lowEnemyHpThreshold: 0.45, lowEnemyHpBonusDmgPct: 0.25, critBonusTrueAtkPct: 0.22 },
    sUlt: { name: 'Xích Viêm Sư Hống Khai Hỏa Vực', addLinhMach: 2, atkBuffPct: 0.28, atkBuffTurns: 2, burnPct: 0.10 },
    sGen: { name: 'Thiên Sư Diệm Mạch Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.11, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Diệm mạch Sư Vương sinh +1 Linh Mạch mỗi 2 hiệp & tăng +11% nhịp SPD.' },
  },
  {
    pet: 'hoang_sa_linh_mieu_co',
    petName: 'Hoàng Sa Linh Miêu Cơ',
    element: 'Thổ',
    weaponName: '« Hoàng Sa Lưu Kim Miêu Trảo Loan Đao »',
    gemName: '« Lưu Sa Ảnh Bộ Thời Sa Bảo Ngọc »',
    soulName: '« Hoàng Sa Linh Miêu Sa Mạc Hồn »',
    wSkill: 'Lưu Kim Loan Đao Đoạt Tốc',
    wDesc: 'Mỗi đòn giảm 16% SPD địch (tối đa 48%), chuyển 28% ST thành khiên & xuyên 52% DEF.',
    wHax: { spdDebuffOnHitPct: 0.16, spdDebuffMaxTotal: 0.48, spdDebuffTurns: 2, dmgDealtToShieldPct: 0.28, defPiercePct: 0.52 },
    wUlt: { name: 'Hoàng Sa Loan Đao Phong Bạo Trảm', atkRatio: 2.02, spdDebuffPct: 0.28, trueAtkRatio: 0.34 },
    wGen: { name: 'Lưu Sa Phong Bạo Trảm Luật', kind: 'lunar_evasion_law', dmgMult: 0.22, trueAtkPct: 0.20, desc: 'Trục Vũ Khí: Mục tiêu bị bão cát làm chậm chịu thêm +22% sát thương & 20% ATK Thổ sát chuẩn.' },
    gSkill: 'Thời Sa Bảo Ngọc Ảo Ảnh',
    gDesc: 'Tăng +24% né tránh, đầu trận khiên 86% HP, giảm 26% ST & khi né hồi 12% HP.',
    gHax: { dodgePct: 0.24, startShieldPct: 0.86, onDodgeHealPct: 0.12, dmgRedPct: 0.26 },
    gUlt: { name: 'Thời Sa Lưu Kim Hộ Màn', shieldPct: 0.44, dodgeBuffPct: 0.26, dodgeBuffTurns: 2, guaranteeDodgeNextHit: true },
    gGen: { name: 'Thời Sa Ảo Bộ Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.17, turnShieldPct: 0.10, desc: 'Trục Bảo Ngọc: Thời Sa Ngọc giảm 17% sát thương & tạo 10% MaxHP khiên cát vàng mỗi hiệp.' },
    sSkill: 'Linh Miêu Sa Mạc Thời Sa Hồn',
    sDesc: 'Đầu trận cướp 28% SPD địch, tăng +16% SPD vĩnh viễn & phản kích 85% ATK xuyên 50% DEF khi né.',
    sHax: { startSpdStealPct: 0.28, permanentSpdBonusPct: 0.16, dodgeCounterAtkRatio: 0.85, dodgeCounterDefPierce: 0.50, dodgeCounterLabel: 'Lưu Sa Miêu Phản' },
    sUlt: { name: 'Sa Mạc Miêu Hồn Khai Thời Vực', addLinhMach: 2, spdBuffPct: 0.25, spdBuffTurns: 2, atkBuffPct: 0.20, atkBuffTurns: 2 },
    sGen: { name: 'Hoàng Sa Thời Mạch Chu Kỳ', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.13, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Cát thời gian sinh +1 Linh Mạch mỗi 2 hiệp & tăng +13% SPD.' },
  },
  // === 5 NỮ TINH LINH (PURE SUSTAINED ANTI-HERO ELVES) ===
  {
    pet: 'vinh_da_huyet_tinh_elf',
    petName: 'Vĩnh Dạ Huyết Tinh Nữ Vương',
    element: 'Ám',
    weaponName: '« Vĩnh Dạ Huyết Kinh Hồng Gai Trường Kiếm »',
    gemName: '« Vĩnh Dạ Huyết Khế Đọa Lạc Hồng Ngọc »',
    soulName: '« Vĩnh Dạ Huyết Tinh Nữ Vương Hồn »',
    wSkill: 'Huyết Kinh Hồng Gai Tẩm Nguyền',
    wDesc: 'Tẩm huyết độc 11% HP (xuyên 70% Khiên), giảm 55% hồi máu địch & hút 34% sát thương thành HP.',
    wHax: { poisonPct: 0.11, poisonIgnoresShield: true, healRedOnHitPct: 0.55, healReductionTurns: 3, lifestealPct: 0.34 },
    wUlt: { name: 'Vĩnh Dạ Huyết Kinh Trường Khế', atkRatio: 1.55, poisonPct: 0.12, lifestealUltPct: 0.45, sustainedAura: { label: 'Vĩnh Dạ Huyết Kinh Khế', durationTurns: 3, siphonDotPct: 0.06, siphonToHealRatio: 0.65, siphonToShieldRatio: 0.35 } },
    wGen: { name: 'Huyết Kinh Đọa Lạc Luật', kind: 'elf_sustained_siphon_law', dmgMult: 0.20, siphonPct: 0.05, desc: 'Trục Vũ Khí: Mỗi đòn của Nữ Vương Huyết Tinh hút thêm 5% MaxHP địch thành máu/khiên duy trì & tăng +20% sát thương lên mục tiêu trúng Huyết Nguyền.' },
    gSkill: 'Huyết Khế Đọa Lạc Hồng Giáp',
    gDesc: 'Chuyển 44% sát thương độc thành khiên, giảm 30% sát thương & khi HP dưới 40% hồi khẩn 42% HP (+22% DEF).',
    gHax: { poisonToShieldPct: 0.44, dmgRedPct: 0.30, emergencyHealPct: 0.42, emergencyThreshold: 0.40, emergencyDefBonusPct: 0.22 },
    gUlt: { name: 'Huyết Khế Hồng Ngọc Thánh Kết', shieldPct: 0.46, healPct: 0.30, trueDmgResistBuffPct: 0.22, trueDmgResistBuffTurns: 2 },
    gGen: { name: 'Hồng Ngọc Huyết Khế Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.18, turnHealPct: 0.08, desc: 'Trục Bảo Ngọc: Huyết Khế giảm 18% sát thương dồn & tự hồi 8% MaxHP mỗi hiệp.' },
    sSkill: 'Vĩnh Dạ Huyết Tinh Nữ Vương Ý',
    sDesc: 'Hút máu 30%, kịch độc leo thang (6%→12% HP) & hồi 10% HP/hiệp.',
    sHax: { lifestealPct: 0.30, poisonScaling: { base: 0.06, step: 0.02, max: 0.12 }, turnHealPct: 0.10 },
    sUlt: { name: 'Nữ Vương Huyết Tinh Vĩnh Dạ Vực', addLinhMach: 2, healPct: 0.26, sustainedAura: { label: 'Huyết Tinh Duy Trì', durationTurns: 3, healPerTurnPct: 0.07, linhMachPerTurn: 1 } },
    sGen: { name: 'Vĩnh Dạ Huyết Mạch Vĩnh Cửu', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.11, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Huyết Mạch Vĩnh Dạ cấp +1 Linh Mạch mỗi 2 hiệp & duy trì nhịp hút máu liên hoàn.' },
  },
  {
    pet: 'hu_vo_doan_tuyet_elf',
    petName: 'Hư Vô Đoạn Tuyệt Tinh Linh Nữ Vương',
    element: 'Hư Không',
    weaponName: '« Hư Vô Đoạn Tuyệt Tinh Kính Phá Giới Kiếm »',
    gemName: '« Đoạn Tuyệt Thời Không Liệt Kính Châu »',
    soulName: '« Hư Vô Đoạn Tuyệt Tinh Linh Hồn »',
    wSkill: 'Tinh Kính Phá Giới Đoạn Thuẫn',
    wDesc: 'Chuyển 30% SPD thành ATK, xuyên 44% DEF, hút 26% máu, xóa 1 buff & cướp 40% khiên mỗi 2 hiệp, mỗi đòn giảm 14% SPD địch (tối đa 42%).',
    wHax: { spdToAtkPct: 0.30, defPiercePct: 0.44, lifestealPct: 0.26, stealShieldEvery2TurnsPct: 0.40, spdDebuffOnHitPct: 0.14, spdDebuffMaxTotal: 0.42, spdDebuffTurns: 3, stripEnemyBuffInterval: 2 },
    wUlt: { name: 'Tinh Kính Phá Giới Đoạn Tuyệt', atkRatio: 1.58, stripBuffCount: 2, sustainedAura: { label: 'Đoạn Tuyệt Phá Giới', durationTurns: 3, shieldErodePct: 0.28, stripBuffPerTurn: 1 } },
    wGen: { name: 'Phá Giới Đoạn Tuyệt Luật', kind: 'void_erode_law', dmgMult: 0.21, shieldErodePct: 0.20, spdScaleTruePct: 0.32, desc: 'Trục Vũ Khí: Biến 32% SPD thành sát thương Hư Không chuẩn, ăn mòn 20% khiên trước đòn đánh & tăng +21% uy lực.' },
    gSkill: 'Liệt Kính Thời Không Hộ Châu',
    gDesc: 'Đầu trận khiên 92% HP, giảm 28% sát thương, +22% né tránh (+10% trần né, né hồi 8% HP), 38% phản debuff & kháng 28% ST chuẩn.',
    gHax: { startShieldPct: 0.92, dmgRedPct: 0.28, dodgePct: 0.22, dodgeCapBonus: 0.10, onDodgeHealPct: 0.08, debuffReflectChance: 0.38, trueDmgResistPct: 0.28 },
    gUlt: { name: 'Liệt Kính Thời Không Bất Xâm', shieldPct: 0.46, reflectAllDebuffs: true, dodgeBuffPct: 0.24, dodgeBuffTurns: 2 },
    gGen: { name: 'Thời Không Liệt Kính Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.18, turnShieldPct: 0.10, turnHealPct: 0.07, desc: 'Trục Bảo Ngọc: Liệt Kính Châu cắt 18% sát thương, hồi 7% MaxHP & sinh 10% MaxHP khiên mỗi hiệp.' },
    sSkill: 'Hư Vô Đoạn Tuyệt Thời Hồn',
    sDesc: 'Tăng +20% SPD vĩnh viễn, đầu trận cướp 28% SPD & khóa HAX địch 1 hiệp, mỗi hiệp hồi 9% HP, thanh tẩy 1 debuff & bỏ qua 22% giảm ST địch.',
    sHax: { permanentSpdBonusPct: 0.20, startSpdStealPct: 0.28, startHaxLockTurns: 1, turnHealPct: 0.09, turnCleanse: 1, ignoreEnemyDmgRedPct: 0.22 },
    sUlt: { name: 'Đoạn Tuyệt Tinh Linh Thời Vực', addLinhMach: 2, spdBuffPct: 0.24, spdBuffTurns: 2, sustainedAura: { label: 'Thời Không Trì Trệ', durationTurns: 3, spdSlowPct: 0.16, linhMachPerTurn: 1 } },
    sGen: { name: 'Hư Vô Đoạn Mạch Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.13, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Thời không đoạn mạch nạp +1 Linh Mạch mỗi 2 hiệp & tăng +13% SPD.' },
  },
  {
    pet: 'tu_nguc_phan_quyet_elf',
    petName: 'Tử Ngục Phán Quyết Tinh Linh Nữ Đế',
    element: 'Lôi',
    weaponName: '« Tử Ngục Phán Quyết Thiên Lôi Trường Mâu »',
    gemName: '« Tử Lôi Phán Quyết Ngục Tỏa Bảo Ngọc »',
    soulName: '« Tử Ngục Lôi Đình Tinh Linh Đế Hồn »',
    wSkill: 'Thiên Lôi Trường Mâu Hình Phạt',
    wDesc: 'Mỗi đòn phá 14% DEF (tối đa 56%), thiêu đốt 11% HP (xuyên 70% Khiên) & xuyên 52% DEF.',
    wHax: { defDebuffPerHitPct: 0.14, defDebuffMaxTotal: 0.56, burnOnHitPct: 0.11, burnIgnoresShield: true, defPiercePct: 0.52 },
    wUlt: { name: 'Tử Ngục Thiên Lôi Trường Hình', atkRatio: 1.62, burnPct: 0.11, sustainedAura: { label: 'Tử Ngục Lôi Hình', durationTurns: 3, shockDotPct: 0.06, spdSlowPct: 0.15 } },
    wGen: { name: 'Thiên Lôi Ngục Hình Phán Luật', kind: 'thunder_verdict_law', dmgMult: 0.22, trueAtkPct: 0.21, desc: 'Trục Vũ Khí: Ấn Lôi Hình tích tụ giúp mỗi đòn Trường Mâu tăng +22% sát thương & 21% ATK Lôi sát chuẩn.' },
    gSkill: 'Tử Lôi Ngục Tỏa Bất Phá Ngọc',
    gDesc: 'Đầu trận khiên 90% HP, 32% phản choáng, giảm 28% sát thương & kháng 28% ST chuẩn.',
    gHax: { startShieldPct: 0.90, reflectStunChance: 0.32, dmgRedPct: 0.28, trueDmgResistPct: 0.28 },
    gUlt: { name: 'Ngục Tỏa Tử Lôi Thánh Giáp', shieldPct: 0.46, defBuffPct: 0.24, defBuffTurns: 2, trueDmgResistBuffPct: 0.22, trueDmgResistBuffTurns: 2 },
    gGen: { name: 'Tử Lôi Ngục Tỏa Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.17, turnShieldPct: 0.11, desc: 'Trục Bảo Ngọc: Ngục Tỏa Ngọc giảm 17% sát thương & sinh 11% MaxHP khiên tử lôi mỗi hiệp.' },
    sSkill: 'Tử Ngục Lôi Đình Đế Hồn',
    sDesc: 'Bỏ qua 24% giảm ST địch, 30% gây Choáng & tăng +15% SPD vĩnh viễn.',
    sHax: { ignoreEnemyDmgRedPct: 0.24, ccProc: { chance: 0.30, kind: 'stun', skill: 'Tử Lôi Ngục Phạt' }, permanentSpdBonusPct: 0.15 },
    sUlt: { name: 'Tử Ngục Đế Hồn Khai Lôi Vực', addLinhMach: 2, atkBuffPct: 0.24, atkBuffTurns: 2, sustainedAura: { label: 'Tử Ngục Lôi Mạch', durationTurns: 3, shockDotPct: 0.05, linhMachPerTurn: 1 } },
    sGen: { name: 'Tử Ngục Lôi Mạch Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.12, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Lôi ngục sinh +1 Linh Mạch mỗi 2 hiệp & tăng +12% nhịp SPD phán quyết.' },
  },
  {
    pet: 'thai_thuc_doa_quang_elf',
    petName: 'Thái Thực Đọa Quang Tinh Linh Nữ Hoàng',
    element: 'Quang',
    weaponName: '« Thái Thực Đọa Quang Nhật Thực Thánh Thương »',
    gemName: '« Nhật Thực Đọa Quang Thiên Quan Châu »',
    soulName: '« Thái Thực Đọa Quang Tinh Linh Hoàng Hồn »',
    wSkill: 'Nhật Thực Thánh Thương Thẩm Phán',
    wDesc: 'Chuyển 34% DEF thành ATK, thiêu đốt 10% HP (xuyên 70% Khiên) & bỏ qua 22% giảm ST địch.',
    wHax: { defToAtkPct: 0.34, burnOnHitPct: 0.10, burnIgnoresShield: true, ignoreEnemyDmgRedPct: 0.22 },
    wUlt: { name: 'Nhật Thực Đọa Quang Trường Phán', atkRatio: 1.56, shieldPct: 0.38, sustainedAura: { label: 'Ấn Thẩm Phán Nhật Thực', durationTurns: 3, judgmentDotPct: 0.06, defShieldPerTurnMult: 0.55 } },
    wGen: { name: 'Nhật Thực Đọa Quang Phán Luật', kind: 'earth_juggernaut_law', dmgMult: 0.21, defScaleTruePct: 0.36, desc: 'Trục Vũ Khí: Biến 36% DEF của Nữ Hoàng Đọa Quang thành sát thương thẩm phán chuẩn & tăng +21% uy lực.' },
    gSkill: 'Thiên Quan Nhật Thực Thánh Giáp',
    gDesc: 'Hấp thụ 36% sát thương thành khiên, mỗi 2 hiệp tạo khiên 36% HP, giảm 30% ST & kháng 32% ST chuẩn.',
    gHax: { absorbDmgAsShieldPct: 0.36, turnShieldInterval: 2, turnShieldPct: 0.36, dmgRedPct: 0.30, trueDmgResistPct: 0.32 },
    gUlt: { name: 'Thiên Quan Nhật Thực Tuyệt Thuẫn', shieldPct: 0.52, defBuffPct: 0.26, defBuffTurns: 2, trueDmgResistBuffPct: 0.24, trueDmgResistBuffTurns: 2 },
    gGen: { name: 'Thiên Quan Nhật Thực Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.18, turnShieldPct: 0.12, desc: 'Trục Bảo Ngọc: Thiên Quan Châu cắt 18% sát thương & tạo 12% MaxHP khiên Nhật Thực mỗi hiệp.' },
    sSkill: 'Thái Thực Đọa Quang Hoàng Hồn',
    sDesc: 'Tăng +18% DEF vĩnh viễn, thanh tẩy 1 debuff mỗi hiệp, hồi 11% HP/hiệp & +24% Độ dày khiên.',
    sHax: { permanentDefBonusPct: 0.18, turnCleanse: 1, turnHealPct: 0.11, shieldBonusPct: 0.24 },
    sUlt: { name: 'Đọa Quang Hoàng Hồn Khai Thánh Vực', addLinhMach: 2, shieldPct: 0.40, sustainedAura: { label: 'Thiên Quan Duy Trì', durationTurns: 3, defShieldPerTurnMult: 0.45, linhMachPerTurn: 1 } },
    sGen: { name: 'Thái Thực Quang Mạch Tuần Hoàn', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.10, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Nhật Thực sinh +1 Linh Mạch mỗi 2 hiệp & duy trì mạch giáp không ngừng.' },
  },
  {
    pet: 'hoang_tuyen_bi_ngan_elf',
    petName: 'Hoàng Tuyền Bỉ Ngạn Tinh Linh Nữ Tổ',
    element: 'Hỗn Độn',
    weaponName: '« Hoàng Tuyền Bỉ Ngạn Luân Hồi Linh Tích Trượng »',
    gemName: '« Bỉ Ngạn Dẫn Hồn Hoàng Tuyền Bảo Ngọc »',
    soulName: '« Hoàng Tuyền Bỉ Ngạn Luân Hồi Nữ Tổ Hồn »',
    wSkill: 'Luân Hồi Linh Tích Trượng Sương',
    wDesc: 'Kịch độc leo thang (6%→12% HP, xuyên 70% Khiên), giảm 50% hồi máu địch & hút 28% máu.',
    wHax: { poisonScaling: { base: 0.06, step: 0.02, max: 0.12 }, poisonIgnoresShield: true, enemyHealRedPct: 0.50, lifestealPct: 0.28 },
    wUlt: { name: 'Hoàng Tuyền Bỉ Ngạn Luân Hồi Sương', atkRatio: 1.58, poisonPct: 0.11, sustainedAura: { label: 'Sương Hoàng Tuyền Bỉ Ngạn', durationTurns: 3, mistDotPct: 0.06, healPerTurnPct: 0.08 } },
    wGen: { name: 'Bỉ Ngạn Vong Xuyên Luật', kind: 'venom_corrode_law', dmgMult: 0.22, venomTruePct: 0.06, desc: 'Trục Vũ Khí: Sương Bỉ Ngạn khắc ăn mòn 6% MaxHP chuẩn & tăng +22% sát thương lên mục tiêu dính kịch độc.' },
    gSkill: 'Bỉ Ngạn Dẫn Hồn Hoàng Tuyền Giáp',
    gDesc: 'Hồi sinh 60% HP kèm khiên 44% HP (1 lần/trận), hồi 12% HP/hiệp & kháng 30% ST chuẩn.',
    gHax: { reviveHpPct: 0.60, reviveShieldPct: 0.44, turnHealPct: 0.12, trueDmgResistPct: 0.30 },
    gUlt: { name: 'Hoàng Tuyền Dẫn Hồn Trường Sinh', healPct: 0.34, shieldPct: 0.44, cleanseAll: true },
    gGen: { name: 'Hoàng Tuyền Luân Hồi Kết Giới', kind: 'sanctuary_ward_law', wardDmgCutPct: 0.18, turnHealPct: 0.08, desc: 'Trục Bảo Ngọc: Bảo Ngọc Bỉ Ngạn giảm 18% sát thương & hồi 8% MaxHP mỗi hiệp.' },
    sSkill: 'Hoàng Tuyền Nữ Tổ Luân Hồi Hồn',
    sDesc: 'Hồi 16% HP mỗi 2 hiệp, thanh tẩy 1 debuff mỗi hiệp, +48% Kháng DoT & tăng +24% hiệu quả hồi phục.',
    sHax: { turnHealInterval: 2, turnHealPct: 0.16, turnCleanse: 1, healBonusPct: 0.24, dotResistPct: 0.48 },
    sUlt: { name: 'Nữ Tổ Bỉ Ngạn Khai Vong Xuyên Vực', addLinhMach: 2, healPct: 0.28, sustainedAura: { label: 'Vong Xuyên Tuần Hoàn', durationTurns: 3, mistDotPct: 0.05, linhMachPerTurn: 1 } },
    sGen: { name: 'Vong Xuyên Luân Hồi Chu Kỳ', kind: 'cadence_domain_law', veinEvery2Turns: 1, spdPulsePct: 0.11, ultCdReduce: 1, desc: 'Trục Chiến Hồn: Vong Xuyên cấp +1 Linh Mạch mỗi 2 hiệp & thúc đẩy chu kỳ Luân Hồi.' },
  },
];

// Base Stage-1 stats:
// Top Chan Than benchmarks across catalog:
//   weapon: maxAtk=1141, maxDef=469, maxSpd=453 -> x1.35 = 1540 ATK
//   gem:    maxDef=1136, maxHp=7590, maxSpd=320 -> x1.35 = 1534 DEF, 10247 HP
//   soul:   maxAtk=490,  maxDef=430, maxSpd=525 -> x1.35 = 662 ATK, 581 DEF, 709 SPD
// With Stage-3 mult = 1.42:
//   weapon base: atk=1110 (S3=1576 >= +38%), def=310 (S3=440), spd=400 (S3=568), crit=20
//   gem base:    atk=220  (S3=312), def=1100 (S3=1562 >= +37.5%), spd=290 (S3=412), hp=7400 (S3=10508 >= +38.4%)
//   soul base:   atk=480  (S3=682 >= +39.2%), def=420 (S3=596 >= +38.6%), spd=515 (S3=731 >= +39.2%), hp=0, crit=14
// Fuyumi exclusive 3/3 gets +5% sovereign edge above public Cứu Cực!

function buildRelicBaseStats(slot, idx, isExcl) {
  const jitter = (idx % 5) * 4;
  const sov = isExcl ? 1.05 : 1.0;
  if (slot === 'weapon') {
    return {
      bonus_atk: Math.round((1110 + jitter) * sov),
      bonus_def: Math.round((310 + (idx % 4) * 10) * sov),
      bonus_spd: Math.round((400 + (idx % 3) * 12) * sov),
      bonus_hp: 0,
      bonus_crit: isExcl ? 24.0 : 20.0,
    };
  }
  if (slot === 'gem') {
    return {
      bonus_atk: Math.round((220 + (idx % 3) * 10) * sov),
      bonus_def: Math.round((1100 + jitter) * sov),
      bonus_spd: Math.round((290 + (idx % 4) * 8) * sov),
      bonus_hp: Math.round((7400 + (idx % 5) * 60) * sov),
      bonus_crit: 0.0,
    };
  }
  return {
    bonus_atk: Math.round((480 + jitter) * sov),
    bonus_def: Math.round((420 + (idx % 4) * 5) * sov),
    bonus_spd: Math.round((515 + jitter) * sov),
    bonus_hp: 0,
    bonus_crit: isExcl ? 18.0 : 14.0,
  };
}

const STAGE_HAX_FIELD_CAPS = Object.freeze({
  reflectPct: 0.65,
  dotResistPct: 0.55,
  ccResistPct: 0.85,
  startSpdStealPct: 0.32,
  absorbDmgAsShieldPct: 0.40,
  dmgDealtToShieldPct: 0.40,
  shieldExplodePct: 0.40,
  shieldBonusPct: 0.45,
  shieldMitigatePct: 0.50,
  burnOnHitPct: 0.14,
  poisonPct: 0.22,
  poisonToShieldPct: 0.60,
  turnHealPct: 0.22,
  healBonusPct: 0.50,
  lifestealPct: 0.65,
  charmPct: 0.60,
  debuffReflectChance: 0.60,
  executeChance: 0.65,
  ignoreEnemyDmgRedPct: 0.65,
  dmgRedPct: 0.65,
  trueDmgResistPct: 0.65,
  dodgePct: 0.55,
  spdLeadDodgeMaxPct: 0.55,
  dotShieldResistPct: 0.65,
});

function scaleHaxEntryForStage(baseHax, stage, isTruTien = false, isOffOwner = false) {
  if (!baseHax || typeof baseHax !== 'object') return {};
  const mult = isOffOwner ? 1.0 : (stage >= 3 ? 1.18 : stage === 2 ? 1.09 : 1.0);
  const maxDefPierce = isOffOwner ? 0.52 : 0.58;
  const maxShieldPierce = isTruTien ? 0.75 : (isOffOwner ? 0.46 : 0.52);
  const maxReflect = isOffOwner ? 0.58 : STAGE_HAX_FIELD_CAPS.reflectPct;
  const out = {};
  for (const [k, v] of Object.entries(baseHax)) {
    if (typeof v === 'number') {
      if (k.endsWith('Turns') || k.endsWith('Interval') || k.endsWith('Max') || k.endsWith('Stacks') || k === 'turnCleanse' || k === 'lowEnemyHpThreshold' || k === 'emergencyThreshold' || k === 'dodgeCapBonus') {
        out[k] = v;
      } else if (k === 'spdToAtkPct' || k === 'defToAtkPct') {
        out[k] = mult === 1.0 ? Math.min(0.65, v) : Math.min(0.65, Number((v * mult).toFixed(4)));
      } else if (k === 'defPiercePct' || k === 'critDefPiercePct' || k === 'dodgeCounterDefPierce') {
        out[k] = Math.min(maxDefPierce, Number((v * mult).toFixed(4)));
      } else if (k === 'shieldPiercePct' || k === 'critShieldPiercePct') {
        out[k] = Math.min(maxShieldPierce, Number((v * mult).toFixed(4)));
      } else if (k === 'reflectPct') {
        out[k] = Math.min(maxReflect, Number((v * mult).toFixed(4)));
      } else if (STAGE_HAX_FIELD_CAPS[k] !== undefined) {
        out[k] = Math.min(STAGE_HAX_FIELD_CAPS[k], Number((v * mult).toFixed(4)));
      } else {
        out[k] = mult === 1.0 ? v : Number((v * mult).toFixed(4));
      }
    } else if (v && typeof v === 'object') {
      out[k] = { ...v };
      if (typeof out[k].atkRatio === 'number' && mult !== 1.0) {
        out[k].atkRatio = Number((out[k].atkRatio * mult).toFixed(3));
      }
      if (typeof out[k].chance === 'number') {
        const chanceCap = k === 'ccProc' ? 0.55 : 0.60;
        out[k].chance = Math.min(chanceCap, Number((out[k].chance * mult).toFixed(3)));
      }
      if (typeof out[k].defPierce === 'number') {
        out[k].defPierce = Math.min(maxDefPierce, Number((out[k].defPierce * mult).toFixed(4)));
      }
      if (typeof out[k].shieldPierce === 'number') {
        out[k].shieldPierce = Math.min(maxShieldPierce, Number((out[k].shieldPierce * mult).toFixed(4)));
      }
    } else {
      out[k] = v;
    }
  }
  return out;
}

function fmtUltPct(val) {
  const p = Number((Number(val || 0) * 100).toFixed(1));
  return Number.isInteger(p) ? String(p) : p.toFixed(1);
}

const AURA_SCALABLE_SUBKEYS = new Set([
  'siphonDotPct',
  'healPerTurnPct',
  'shieldErodePct',
  'spdSlowPct',
  'shockDotPct',
  'judgmentDotPct',
  'defShieldPerTurnMult',
  'mistDotPct',
]);

function buildRelicUltimateDef(itemId, slot, ownerSpec, rawUlt, stage) {
  const isS3 = stage >= 3;
  const amp = isS3 ? 1.25 : 1.0;
  const effect = {};
  for (const [k, v] of Object.entries(rawUlt || {})) {
    if (k === 'name') continue;
    if (typeof v === 'number') {
      if (k.endsWith('Turns') || k === 'addLinhMach' || k === 'stripBuffCount' || k === 'blindTurns') {
        effect[k] = isS3 && k === 'addLinhMach' ? v + 1 : v;
      } else if (k.endsWith('Chance') || k === 'defPierce' || k === 'shieldPierce') {
        effect[k] = Math.min(0.85, Number((v * (isS3 ? 1.12 : 1.0)).toFixed(3)));
      } else {
        effect[k] = Number((v * amp).toFixed(3));
      }
    } else if (v && typeof v === 'object') {
      const cloned = { ...v };
      if (isS3 && k === 'sustainedAura') {
        for (const [ak, av] of Object.entries(cloned)) {
          if (typeof av === 'number' && AURA_SCALABLE_SUBKEYS.has(ak)) {
            cloned[ak] = Number((av * amp).toFixed(4));
          }
        }
      }
      effect[k] = cloned;
    } else {
      effect[k] = v;
    }
  }
  const cd = isS3 ? 2 : 3;
  const descParts = [];
  if (effect.atkRatio) descParts.push(`Gây ${fmtUltPct(effect.atkRatio)}% ATK`);
  if (effect.trueAtkRatio) descParts.push(`+${fmtUltPct(effect.trueAtkRatio)}% ATK ST chuẩn`);
  if (effect.defPierce) descParts.push(`Xuyên ${fmtUltPct(effect.defPierce)}% DEF`);
  if (effect.shieldPierce) descParts.push(`Xuyên ${fmtUltPct(effect.shieldPierce)}% Khiên`);
  if (effect.lifestealUltPct) descParts.push(`Hút máu ${fmtUltPct(effect.lifestealUltPct)}% ST`);
  if (effect.bleedPct) descParts.push(`Xuất huyết ${fmtUltPct(effect.bleedPct)}% HP`);
  if (effect.burnPct) descParts.push(`Thiêu đốt ${fmtUltPct(effect.burnPct)}% HP`);
  if (effect.poisonPct) descParts.push(`Trúng độc ${fmtUltPct(effect.poisonPct)}% HP`);
  if (effect.freezeChance) descParts.push(`${fmtUltPct(effect.freezeChance)}% Đóng Băng`);
  if (effect.stunChance) descParts.push(`${fmtUltPct(effect.stunChance)}% Gây Choáng`);
  if (effect.blindTurns) descParts.push(`Gây Mù (${effect.blindTurns}h)`);
  if (effect.spdDebuffPct) descParts.push(`Giảm ${fmtUltPct(effect.spdDebuffPct)}% SPD địch`);
  if (effect.enemyDmgDebuffPct) descParts.push(`Giảm ${fmtUltPct(effect.enemyDmgDebuffPct)}% ST địch (${effect.enemyDmgDebuffTurns || 2}h)`);
  if (effect.stealAtkDefPct) descParts.push(`Đoạt ${fmtUltPct(effect.stealAtkDefPct)}% ATK & DEF địch`);
  if (effect.shieldPct) descParts.push(`Tạo khiên ${fmtUltPct(effect.shieldPct)}% HP`);
  if (effect.healPct) descParts.push(`Hồi ${fmtUltPct(effect.healPct)}% HP`);
  if (effect.atkBuffPct) descParts.push(`+${fmtUltPct(effect.atkBuffPct)}% ATK (${effect.atkBuffTurns || 2}h)`);
  if (effect.defBuffPct) descParts.push(`+${fmtUltPct(effect.defBuffPct)}% DEF (${effect.defBuffTurns || 2}h)`);
  if (effect.spdBuffPct) descParts.push(`+${fmtUltPct(effect.spdBuffPct)}% SPD (${effect.spdBuffTurns || 2}h)`);
  if (effect.dodgeBuffPct) descParts.push(`+${fmtUltPct(effect.dodgeBuffPct)}% Né tránh (${effect.dodgeBuffTurns || 2}h)`);
  if (effect.guaranteeDodgeNextHit) descParts.push('Né 100% đòn kế tiếp');
  if (effect.trueDmgResistBuffPct) descParts.push(`+${fmtUltPct(effect.trueDmgResistBuffPct)}% Kháng ST chuẩn (${effect.trueDmgResistBuffTurns || 2}h)`);
  if (effect.shieldReflectPct) descParts.push(`Khiên phản ${fmtUltPct(effect.shieldReflectPct)}% ST (${effect.shieldReflectTurns || 2}h)`);
  if (effect.addLinhMach) descParts.push(`+${effect.addLinhMach} Linh Mạch`);
  if (effect.reflectAllDebuffs) descParts.push('Phản ngược & xóa toàn bộ debuff');
  else if (effect.cleanseAll) descParts.push('Thanh tẩy toàn bộ debuff');
  if (effect.stripBuffCount) descParts.push(`Xóa ${effect.stripBuffCount} Buff địch`);
  if (effect.sustainedAura?.label) {
    const a = effect.sustainedAura;
    const auraSub = [];
    if (a.siphonDotPct) auraSub.push(`hút ${fmtUltPct(a.siphonDotPct)}% MaxHP/h`);
    if (a.healPerTurnPct) auraSub.push(`hồi ${fmtUltPct(a.healPerTurnPct)}% HP/h`);
    if (a.defShieldPerTurnMult) auraSub.push(`khiên ${fmtUltPct(a.defShieldPerTurnMult)}% DEF/h`);
    if (a.shieldErodePct) auraSub.push(`bào ${fmtUltPct(a.shieldErodePct)}% khiên/h`);
    if (a.stripBuffPerTurn) auraSub.push(`xóa ${a.stripBuffPerTurn} buff/h`);
    if (a.spdSlowPct) auraSub.push(`-${fmtUltPct(a.spdSlowPct)}% SPD/h`);
    if (a.shockDotPct) auraSub.push(`lôi sát ${fmtUltPct(a.shockDotPct)}% HP/h`);
    if (a.judgmentDotPct) auraSub.push(`thẩm phán ${fmtUltPct(a.judgmentDotPct)}% HP/h`);
    if (a.mistDotPct) auraSub.push(`sương độc ${fmtUltPct(a.mistDotPct)}% HP/h`);
    if (a.linhMachPerTurn) auraSub.push(`+${a.linhMachPerTurn} Linh Mạch/h`);
    descParts.push(`Duy trì ${a.label} (${a.durationTurns || 3}h${auraSub.length ? `: ${auraSub.join(', ')}` : ''})`);
  }
  const summary = `${descParts.join(' • ')} (Hồi chiêu ${cd} hiệp).`;

  return {
    id: `relic_ult_${itemId}_s${isS3 ? 3 : 2}`,
    itemId,
    slot,
    ownerPetId: ownerSpec.pet,
    stage: isS3 ? 3 : 2,
    name: `${rawUlt.name}${isS3 ? ' (Hồn Nguyên)' : ''}`,
    cooldownTurns: cd,
    desc: summary,
    description: summary,
    effect,
  };
}

export const V26_SIGNATURE_RELICS = [];
export const V26_SIGNATURE_EQUIP_HAX = {};
export const V26_SIGNATURE_STAGE_HAX = {};
export const V26_SIGNATURE_OFF_OWNER_HAX = {};
export const V26_SIGNATURE_ULTIMATES = {};
export const V26_SIGNATURE_GENESIS = {};
export const V26_SIGNATURE_BY_PET = {};

SIGNATURE_OWNER_SPECS.forEach((spec, idx) => {
  const isExcl = Boolean(spec.excl);
  const triplet = [
    {
      slot: 'weapon',
      item_id: `sig_weapon_${spec.pet}`,
      item_name: spec.weaponName,
      hax_skill: spec.wSkill,
      hax_description: spec.wDesc,
      hax: spec.wHax,
      ult: spec.wUlt,
      gen: spec.wGen,
      axis: 'offensive',
    },
    {
      slot: 'gem',
      item_id: `sig_gem_${spec.pet}`,
      item_name: spec.gemName,
      hax_skill: spec.gSkill,
      hax_description: spec.gDesc,
      hax: spec.gHax,
      ult: spec.gUlt,
      gen: spec.gGen,
      axis: 'sanctuary',
    },
    {
      slot: 'soul',
      item_id: `sig_soul_${spec.pet}`,
      item_name: spec.soulName,
      hax_skill: spec.sSkill,
      hax_description: spec.sDesc,
      hax: spec.sHax,
      ult: spec.sUlt,
      gen: spec.sGen,
      axis: 'cadence',
    },
  ];

  V26_SIGNATURE_BY_PET[spec.pet] = {};

  for (const r of triplet) {
    const baseStats = buildRelicBaseStats(r.slot, idx, isExcl);
    const stageAssets = Object.freeze({
      1: `assets/items/signatures/${r.item_id}_s1.webp`,
      2: `assets/items/signatures/${r.item_id}_s2.webp`,
      3: `assets/items/signatures/${r.item_id}_s3.webp`,
    });
    const ultS2 = buildRelicUltimateDef(r.item_id, r.slot, spec, r.ult, 2);
    const ultS3 = buildRelicUltimateDef(r.item_id, r.slot, spec, r.ult, 3);
    const genesisMeta = Object.freeze({
      id: `sig_gen_${r.item_id}`,
      item_id: r.item_id,
      slot: r.slot,
      axis: r.axis,
      owner_pet_id: spec.pet,
      owner_pet_name: spec.petName,
      element: spec.element,
      name: r.gen.name,
      desc: r.gen.desc,
      kind: r.gen.kind,
      params: Object.freeze({ ...r.gen }),
    });

    const itemObj = {
      item_id: r.item_id,
      item_name: r.item_name,
      item_type: r.slot,
      rarity: 'Cứu Cực',
      rarity_key: 'cuu_cuc',
      display_rarity_key: 'cuu_cuc',
      element: spec.element,
      ...baseStats,
      hax_skill: r.hax_skill,
      hax_description: r.hax_description,
      drop_rate: 0,
      is_unique: false,
      is_signature: true,
      signature_pet_type: spec.pet,
      owner_pet_id: spec.pet,
      owner_pet_name: spec.petName,
      is_exclusive_fuyumi: isExcl,
      stage_assets: stageAssets,
      file: stageAssets[1],
      signature_ult_s2: ultS2,
      signature_ult_s3: ultS3,
      signature_genesis: genesisMeta,
    };

    V26_SIGNATURE_RELICS.push(itemObj);
    V26_SIGNATURE_BY_PET[spec.pet][r.slot] = itemObj;
    const isTruTienSig = r.item_id === 'sig_weapon_cuu_vi_hong_ho';
    V26_SIGNATURE_EQUIP_HAX[r.item_id] = scaleHaxEntryForStage(r.hax, 1, isTruTienSig, false);
    V26_SIGNATURE_OFF_OWNER_HAX[r.item_id] = isExcl ? null : scaleHaxEntryForStage(r.hax, 1, isTruTienSig, true);
    V26_SIGNATURE_STAGE_HAX[r.item_id] = {
      1: scaleHaxEntryForStage(r.hax, 1, isTruTienSig, false),
      2: scaleHaxEntryForStage(r.hax, 2, isTruTienSig, false),
      3: scaleHaxEntryForStage(r.hax, 3, isTruTienSig, false),
    };
    V26_SIGNATURE_ULTIMATES[r.item_id] = { 2: ultS2, 3: ultS3 };
    V26_SIGNATURE_GENESIS[r.item_id] = genesisMeta;
  }
});

export const V26_PUBLIC_SIGNATURE_RELICS = V26_SIGNATURE_RELICS.filter((r) => !r.is_exclusive_fuyumi);
export const V26_FUYUMI_SIGNATURE_RELICS = V26_SIGNATURE_RELICS.filter((r) => r.is_exclusive_fuyumi);
export const V26_SIGNATURE_BY_ID = Object.fromEntries(V26_SIGNATURE_RELICS.map((r) => [r.item_id, r]));
export const V26_SIGNATURE_OWNER_PET_IDS = new Set(SIGNATURE_OWNER_SPECS.map((s) => s.pet));
export const V26_PUBLIC_SIGNATURE_OWNER_PET_IDS = new Set(SIGNATURE_OWNER_SPECS.filter((s) => !s.excl).map((s) => s.pet));

export function normalizeSignatureStage(raw) {
  const n = Math.floor(Number(raw) || 1);
  if (n >= 3) return 3;
  if (n === 2) return 2;
  return 1;
}

export function normalizeSignatureRefine(raw) {
  return Math.max(1, Math.min(SIGNATURE_MAX_REFINE, Math.floor(Number(raw) || 1)));
}

export function isSignatureRelicItem(itemOrId) {
  if (!itemOrId) return false;
  if (typeof itemOrId === 'string') return Boolean(V26_SIGNATURE_BY_ID[itemOrId]);
  return Boolean(itemOrId.is_signature || V26_SIGNATURE_BY_ID[itemOrId.item_id]);
}

export function isSignatureRelicOffOwner(itemOrId, petType) {
  const meta = typeof itemOrId === 'string'
    ? V26_SIGNATURE_BY_ID[itemOrId]
    : (V26_SIGNATURE_BY_ID[itemOrId?.item_id] || itemOrId);
  if (!meta || !meta.is_signature) return false;
  const owner = String(meta.signature_pet_type || meta.owner_pet_id || '').trim();
  const equippedPet = String(petType || '').trim();
  if (!owner || !equippedPet) return false;
  return owner !== equippedPet;
}

export const isSignatureRelicDormantForPet = isSignatureRelicOffOwner;

export function getSignatureRelicAssetPath(itemOrId, stage = 1) {
  const id = typeof itemOrId === 'string' ? itemOrId : itemOrId?.item_id;
  const meta = V26_SIGNATURE_BY_ID[id];
  if (!meta) return null;
  const st = normalizeSignatureStage(stage);
  return meta.stage_assets?.[st] || meta.stage_assets?.[1] || `assets/items/signatures/${id}_s1.webp`;
}

export function getSignatureRelicStageStats(itemOrId, stage = 1, isOffOwner = false, refine = 1) {
  const id = typeof itemOrId === 'string' ? itemOrId : itemOrId?.item_id;
  const meta = V26_SIGNATURE_BY_ID[id] || (typeof itemOrId === 'object' ? itemOrId : null);
  if (!meta) return null;
  const storedStage = normalizeSignatureStage(stage);
  const effectiveStage = isOffOwner ? 1 : storedStage;
  const effRefine = normalizeSignatureRefine(refine);
  const stageMult = SIGNATURE_STAGE_CONFIG[effectiveStage]?.statMult || 1.0;
  const refineCfg = SIGNATURE_REFINEMENT_CONFIG[effRefine] || SIGNATURE_REFINEMENT_CONFIG[1];
  const totalMult = stageMult * refineCfg.statMult;
  const baseCrit = Number(meta.bonus_crit || 0);
  const bonusCrit = baseCrit > 0 ? Number((baseCrit + refineCfg.critBonus).toFixed(2)) : 0;
  return {
    stage: storedStage,
    effectiveStage,
    refine: effRefine,
    offOwner: Boolean(isOffOwner),
    dormant: false,
    statMult: stageMult,
    refineMult: refineCfg.statMult,
    totalMult,
    bonus_atk: Math.round((Number(meta.bonus_atk) || 0) * totalMult),
    bonus_def: Math.round((Number(meta.bonus_def) || 0) * totalMult),
    bonus_spd: Math.round((Number(meta.bonus_spd) || 0) * totalMult),
    bonus_hp: Math.round((Number(meta.bonus_hp) || 0) * totalMult),
    bonus_crit: bonusCrit,
  };
}

export function getSignatureRelicHaxForStage(itemOrId, stage = 1, isOffOwner = false) {
  const id = typeof itemOrId === 'string' ? itemOrId : itemOrId?.item_id;
  const meta = V26_SIGNATURE_BY_ID[id] || (typeof itemOrId === 'object' ? itemOrId : null);
  const byStage = V26_SIGNATURE_STAGE_HAX[id];
  if (!byStage) return null;
  if (isOffOwner && meta?.is_exclusive_fuyumi) return null;
  if (isOffOwner) return V26_SIGNATURE_OFF_OWNER_HAX[id] || byStage[1] || null;
  return byStage[normalizeSignatureStage(stage)] || byStage[1] || null;
}

export function getSignatureRelicUltimateForStage(itemOrId, stage = 1, isOffOwner = false) {
  if (isOffOwner) return null;
  const st = normalizeSignatureStage(stage);
  if (st < 2) return null;
  const id = typeof itemOrId === 'string' ? itemOrId : itemOrId?.item_id;
  return V26_SIGNATURE_ULTIMATES[id]?.[st] || null;
}

export function getSignatureRelicGenesisForStage(itemOrId, stage = 1, isOffOwner = false) {
  if (isOffOwner) return null;
  const st = normalizeSignatureStage(stage);
  if (st < 3) return null;
  const id = typeof itemOrId === 'string' ? itemOrId : itemOrId?.item_id;
  return V26_SIGNATURE_GENESIS[id] || null;
}
