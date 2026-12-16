/**
 * src/data/v30SoulEvolutionsCatalog.js
 * SuMi Ver 3.0 Mega Expansion — 3rd Pháp Bảo Slot Evolution:
 * 34/34 Chiến Hồn Tiến Hóa Chân Thần (soul_mythic_1..3, soul_unique_1..16, soul_v25_u_1..5, soul_v27_u_1..10).
 * - Tên evolved_name & đường dẫn evo_file khớp 1:1 Batch_3_Chien_Hon_Chan_Than_34.json.
 * - Lưu ý: soul_mythic_1..3 đã chạy legacy base HAX riêng trong haxEngine.js, nên evoHax bổ trợ cộng dồn không trùng lặp.
 * - Các soul_unique_1..16, soul_v25_u_1..5 & soul_v27_u_1..10 thay thế entry base V13_EQUIP_HAX khi is_evolved = true.
 * - Tuyệt đối 0 ký tự pictograph Unicode.
 */

const V30_SOUL_EVO_SPECS = {
  soul_mythic_1: {
    evolved_name: '« Chân Thần • Cửu Vĩ Thiên Tiên Hồn »',
    stat_mult: { atk: 1.28, def: 1.28, spd: 1.29, hp: 1.28 },
    hax_skill: 'Cửu Vĩ Thiên Tiên Mị Đạo',
    hax_description: 'Cường hóa Mị Hồn: +20% Né tránh, 30% phản ngược debuff về địch & giảm 35% Hồi Máu địch.',
    evoHax: { dodgePct: 0.20, debuffReflectChance: 0.30, enemyHealRedPct: 0.35 },
  },
  soul_mythic_2: {
    evolved_name: '« Chân Thần • Thái Sơ Thời Không Ma Thần Hồn »',
    stat_mult: { atk: 1.29, def: 1.27, spd: 1.29, hp: 1.28 },
    hax_skill: 'Thái Sơ Thời Không Ngưng Đọng',
    hax_description: 'Cường hóa Thời Không: Ưu tiên Đánh Trước, +22% Né tránh & đầu trận cướp 24% SPD địch.',
    evoHax: { firstStrike: true, dodgePct: 0.22, startSpdStealPct: 0.24 },
  },
  soul_mythic_3: {
    evolved_name: '« Chân Thần • Luân Hồi Bất Diệt Chiến Hồn »',
    stat_mult: { atk: 1.28, def: 1.29, spd: 1.29, hp: 1.28 },
    hax_skill: 'Lục Đạo Luân Hồi Tái Tạo',
    hax_description: 'Cường hóa Luân Hồi: Hồi 12% MaxHP mỗi hiệp, +26% Kháng ST Chuẩn & hồi sinh 1 lần với 50% MaxHP.',
    evoHax: { turnHealPct: 0.12, trueDmgResistPct: 0.26, reviveHpPct: 0.50 },
  },
  soul_unique_1: {
    evolved_name: '« Chân Thần • Hỗn Nguyên Tổ Long Đế Hồn »',
    stat_mult: { atk: 1.30, def: 1.28, spd: 1.28, hp: 1.28 },
    hax_skill: 'Hỗn Nguyên Tổ Long Đế Uy',
    hax_description: 'Mỗi hiệp +9% ATK (tối đa 5 tầng), Xuyên 56% DEF, hồi 9% MaxHP/hiệp & +20% Kháng ST Chuẩn.',
    evoHax: { atkStackPct: 0.09, atkStackMax: 5, defPiercePct: 0.56, turnHealPct: 0.09, trueDmgResistPct: 0.20 },
  },
  soul_unique_2: {
    evolved_name: '« Chân Thần • Bất Tử Thần Hoàng Chiến Hồn »',
    stat_mult: { atk: 1.30, def: 1.28, spd: 1.28, hp: 1.28 },
    hax_skill: 'Bất Tử Thần Hoàng Chân Hỏa',
    hax_description: 'Hồi sinh 1 lần với 70% MaxHP + Khiên 38% MaxHP, +32% ST lên Khiên & Thiêu Đốt 12% MaxHP địch (xuyên 70% Khiên).',
    evoHax: { reviveHpPct: 0.70, reviveShieldPct: 0.38, burnOnHitPct: 0.12, burnIgnoresShield: true, antiShieldDmgBonusPct: 0.32 },
  },
  soul_unique_3: {
    evolved_name: '« Chân Thần • Thái Cổ Bạch Đế Kiếm Hồn »',
    stat_mult: { atk: 1.30, def: 1.27, spd: 1.28, hp: 1.28 },
    hax_skill: 'Thái Cổ Bạch Đế Thần Kiếm',
    hax_description: 'Mỗi 2 hiệp giáng kiếm khí 102% ATK xuyên 58% DEF & 52% Khiên, đồng thời +16% Bạo Kích thẳng.',
    evoHax: { every2TurnStrike: { atkRatio: 1.02, defPierce: 0.58, shieldPierce: 0.52, label: 'Thái Cổ Bạch Đế Thần Kiếm' }, flatCritPct: 0.16 },
  },
  soul_unique_4: {
    evolved_name: '« Chân Thần • Thời Không Thần Vương Hồn »',
    stat_mult: { atk: 1.28, def: 1.28, spd: 1.27, hp: 1.28 },
    hax_skill: 'Thời Không Thần Vương Đạo Cảnh',
    hax_description: '1 lần/trận ngưng đọng thời gian tung Song Hiệp 2 lượt, +24% Né tránh & đầu trận cướp 22% SPD địch.',
    evoHax: { doubleTurnOnce: true, dodgePct: 0.24, startSpdStealPct: 0.22 },
  },
  soul_unique_5: {
    evolved_name: '« Chân Thần • Huyền Minh Đế Quy Thần Hồn »',
    stat_mult: { atk: 1.26, def: 1.31, spd: 1.28, hp: 1.28 },
    hax_skill: 'Huyền Minh Đế Quy Huyền Giáp',
    hax_description: 'Giảm 38% ST nhận vào, phản đòn 62% (xuyên 30% Khiên), 34% phản Đóng Băng địch & +22% Kháng ST Chuẩn.',
    evoHax: { dmgRedPct: 0.38, reflectPct: 0.62, reflectFreezeChance: 0.34, trueDmgResistPct: 0.22 },
  },
  soul_unique_6: {
    evolved_name: '« Chân Thần • Cửu Thiên Lôi Đế Chiến Hồn »',
    stat_mult: { atk: 1.29, def: 1.27, spd: 1.26, hp: 1.28 },
    hax_skill: 'Cửu Thiên Lôi Đế Thiên Phạt',
    hax_description: 'Đầu trận cướp 32% SPD địch, 38% gây Choáng 1 hiệp & ưu tiên Đánh Trước.',
    evoHax: { startSpdStealPct: 0.32, ccProc: { chance: 0.38, kind: 'stun', skill: 'Cửu Thiên Lôi Đế Thiên Phạt' }, firstStrike: true },
  },
  soul_unique_7: {
    evolved_name: '« Chân Thần • Thiên Hồ Độc Tôn Mị Hồn »',
    stat_mult: { atk: 1.28, def: 1.29, spd: 1.28, hp: 1.28 },
    hax_skill: 'Thiên Hồ Tuyệt Thế Mị Vực',
    hax_description: '50% Mị Hoặc địch tự đánh mình, miễn nhiễm Choáng/Đóng Băng, +18% Né tránh & 26% phản ngược debuff.',
    evoHax: { charmPct: 0.50, ccImmuneBasic: true, dodgePct: 0.18, debuffReflectChance: 0.26 },
  },
  soul_unique_8: {
    evolved_name: '« Chân Thần • Vô Tận Minh Hoàng Chiến Hồn »',
    stat_mult: { atk: 1.30, def: 1.27, spd: 1.28, hp: 1.28 },
    hax_skill: 'Vô Tận Minh Hoàng Trảm Mệnh',
    hax_description: 'Hút máu 40% ST gây ra, giảm 65% Hồi Máu địch & kết liễu mục tiêu dưới 25% HP (46%).',
    evoHax: { lifestealPct: 0.40, enemyHealRedPct: 0.65, executeHpPct: 0.25, executeChance: 0.46 },
  },
  soul_unique_9: {
    evolved_name: '« Chân Thần • Thanh Đế Thái Ất Thần Hồn »',
    stat_mult: { atk: 1.27, def: 1.30, spd: 1.28, hp: 1.30 },
    hax_skill: 'Thanh Đế Thái Ất Trường Sinh',
    hax_description: 'Hồi 17% MaxHP & thanh tẩy 1 debuff mỗi hiệp, +52% Kháng DoT, Khiên Chống DoT (-50% hao Khiên) & +24% Hiệu quả Hồi.',
    evoHax: { turnHealPct: 0.17, turnCleanse: 1, dotResistPct: 0.52, dotShieldResistPct: 0.62, healBonusPct: 0.24 },
  },
  soul_unique_10: {
    evolved_name: '« Chân Thần • Bàn Cổ Khai Thiên Chiến Hồn »',
    stat_mult: { atk: 1.28, def: 1.31, spd: 1.28, hp: 1.30 },
    hax_skill: 'Bàn Cổ Khai Thiên Trấn Vực',
    hax_description: 'Khiên 92% MaxHP đầu trận (Khiên giảm 50% ST Phản Đòn), +24% Độ Dày Khiên, +20% Cường Hóa Debuff Vực & +2 Linh Mạch khởi đầu.',
    evoHax: { startShieldPct: 0.92, shieldMitigateType: 'reflect', shieldMitigatePct: 0.50, shieldBonusPct: 0.24 },
  },
  soul_unique_11: {
    evolved_name: '« Chân Thần • Hồng Mông Nguyên Thủy Thần Hồn »',
    stat_mult: { atk: 1.30, def: 1.29, spd: 1.31, hp: 1.28 },
    hax_skill: 'Hồng Mông Nguyên Thủy Khai Giới',
    hax_description: 'Xuyên 58% DEF, tích +9% ATK/hiệp (5 tầng), hồi 10% MaxHP/hiệp & +16% ST Bạo Kích.',
    evoHax: { defPiercePct: 0.58, atkStackPct: 0.09, atkStackMax: 5, turnHealPct: 0.10, critDmgBonusPct: 0.16 },
  },
  soul_unique_12: {
    evolved_name: '« Chân Thần • Chúc Long Phần Thiên Đế Hồn »',
    stat_mult: { atk: 1.30, def: 1.28, spd: 1.31, hp: 1.28 },
    hax_skill: 'Chúc Long Phần Thiên Bất Diệt',
    hax_description: 'Hồi sinh 1 lần với 68% MaxHP + Khiên 36% MaxHP, +32% ST lên Khiên & Thiêu Đốt 12% MaxHP địch (xuyên 70% Khiên).',
    evoHax: { reviveHpPct: 0.68, reviveShieldPct: 0.36, burnOnHitPct: 0.12, burnIgnoresShield: true, antiShieldDmgBonusPct: 0.32 },
  },
  soul_unique_13: {
    evolved_name: '« Chân Thần • Vạn Kiếm Thiên Tôn Chiến Hồn »',
    stat_mult: { atk: 1.30, def: 1.29, spd: 1.31, hp: 1.28 },
    hax_skill: 'Vạn Kiếm Thiên Tôn Cửu Tiêu',
    hax_description: 'Mỗi 2 hiệp giáng kiếm khí 102% ATK xuyên 58% DEF & 52% Khiên, đồng thời +18% Chính Xác.',
    evoHax: { every2TurnStrike: { atkRatio: 1.02, defPierce: 0.58, shieldPierce: 0.52, label: 'Vạn Kiếm Thiên Tôn Cửu Tiêu' }, flatAccuracyBonus: 0.18 },
  },
  soul_unique_14: {
    evolved_name: '« Chân Thần • Bắc Minh Băng Đế Thần Hồn »',
    stat_mult: { atk: 1.30, def: 1.28, spd: 1.31, hp: 1.28 },
    hax_skill: 'Bắc Minh Băng Đế Tuyệt Mệnh',
    hax_description: 'Hút máu 40% ST, giảm 64% Hồi Máu địch, kết liễu mục tiêu dưới 25% HP (46%) & 30% phản Đóng Băng.',
    evoHax: { lifestealPct: 0.40, enemyHealRedPct: 0.64, executeHpPct: 0.25, executeChance: 0.46, reflectFreezeChance: 0.30 },
  },
  soul_unique_15: {
    evolved_name: '« Chân Thần • Tinh Không Chủ Tể Chiến Hồn »',
    stat_mult: { atk: 1.30, def: 1.29, spd: 1.31, hp: 1.28 },
    hax_skill: 'Tinh Không Chủ Tể Tinh Hải',
    hax_description: 'Xuyên 58% DEF, tích +9% ATK/hiệp (5 tầng), hồi 10% MaxHP/hiệp & +18% Né tránh.',
    evoHax: { defPiercePct: 0.58, atkStackPct: 0.09, atkStackMax: 5, turnHealPct: 0.10, dodgePct: 0.18 },
  },
  soul_unique_16: {
    evolved_name: '« Chân Thần • Vĩnh Dạ Huyết Hoàng Ma Hồn »',
    stat_mult: { atk: 1.30, def: 1.28, spd: 1.31, hp: 1.28 },
    hax_skill: 'Vĩnh Dạ Huyết Hoàng Tái Sinh',
    hax_description: 'Hồi sinh 1 lần với 68% MaxHP, hút máu 26% ST, +32% ST lên Khiên & Thiêu Đốt 12% MaxHP địch (xuyên 70% Khiên).',
    evoHax: { reviveHpPct: 0.68, lifestealPct: 0.26, burnOnHitPct: 0.12, burnIgnoresShield: true, antiShieldDmgBonusPct: 0.32 },
  },
  soul_v25_u_1: {
    evolved_name: '« Chân Thần • Cửu Thiên Hỗn Nguyên Tổ Hoàng Hồn »',
    stat_mult: { atk: 1.30, def: 1.29, spd: 1.31, hp: 1.28 },
    hax_skill: 'Cửu Thiên Hỗn Nguyên Đế Uy',
    hax_description: 'Mỗi đòn cộng +9% ATK (tối đa 5 tầng), xuyên 58% DEF, xuyên 52% Khiên & +22% Kháng ST Chuẩn.',
    evoHax: { atkStackPct: 0.09, atkStackMax: 5, defPiercePct: 0.58, shieldPiercePct: 0.52, trueDmgResistPct: 0.22 },
  },
  soul_v25_u_2: {
    evolved_name: '« Chân Thần • Bạch Đế Canh Kim Kiếm Thánh Hồn »',
    stat_mult: { atk: 1.30, def: 1.28, spd: 1.31, hp: 1.28 },
    hax_skill: 'Canh Kim Kiếm Thánh Tuyệt Trảm',
    hax_description: 'Mỗi 2 hiệp tung Kiếm Khí 100% ATK xuyên 58% DEF / 52% Khiên, +18% Bạo Kích thẳng & +18% ST Bạo Kích.',
    evoHax: { every2TurnStrike: { atkRatio: 1.00, defPierce: 0.58, shieldPierce: 0.52, label: 'Canh Kim Kiếm Thánh Tuyệt Trảm' }, flatCritPct: 0.18, critDmgBonusPct: 0.18 },
  },
  soul_v25_u_3: {
    evolved_name: '« Chân Thần • Bắc Hải Côn Bằng Phúc Hải Hồn »',
    stat_mult: { atk: 1.29, def: 1.30, spd: 1.31, hp: 1.28 },
    hax_skill: 'Bắc Hải Côn Bằng Liệt Không',
    hax_description: 'Đầu trận cướp 32% SPD địch, 36% Đóng Băng mục tiêu, +24% Né tránh & cuối hiệp nổ 40% SPD ST chuẩn.',
    evoHax: { startSpdStealPct: 0.32, ccProc: { chance: 0.36, kind: 'freeze', skill: 'Bắc Hải Côn Bằng Liệt Không' }, dodgePct: 0.24, spdEndTurnBurstPct: 0.40 },
  },
  soul_v25_u_4: {
    evolved_name: '« Chân Thần • Thái Cổ Phần Thiên Kim Ô Đế Hồn »',
    stat_mult: { atk: 1.30, def: 1.29, spd: 1.31, hp: 1.28 },
    hax_skill: 'Thái Cổ Kim Ô Phần Giới Hồn',
    hax_description: 'Hồi sinh 1 lần với 68% MaxHP + Khiên 40% MaxHP, Thiêu Đốt 11% MaxHP & +34% ST lên mục tiêu có Khiên.',
    evoHax: { reviveHpPct: 0.68, reviveShieldPct: 0.40, burnOnHitPct: 0.11, burnIgnoresShield: false, antiShieldDmgBonusPct: 0.34 },
  },
  soul_v25_u_5: {
    evolved_name: '« Chân Thần • Vạn Giới Tinh Khung Du Long Hồn »',
    stat_mult: { atk: 1.29, def: 1.29, spd: 1.32, hp: 1.28 },
    hax_skill: 'Vạn Giới Tinh Khung Long Vũ',
    hax_description: 'Kích hoạt Song Hiệp 1 lần/trận, +26% Né tránh & né đòn phản kích 92% ATK xuyên 56% DEF.',
    evoHax: { doubleTurnOnce: true, dodgePct: 0.26, dodgeCounterAtkRatio: 0.92, dodgeCounterDefPierce: 0.56, dodgeCounterLabel: 'Vạn Giới Tinh Khung Long Vũ' },
  },
  soul_v27_u_1: {
    evolved_name: '« Chân Thần • Hỗn Nguyên Vạn Pháp Chiến Đế Hồn »',
    stat_mult: { atk: 1.30, def: 1.29, spd: 1.31, hp: 1.28 },
    hax_skill: 'Vạn Pháp Chiến Đế Chân Hồn',
    hax_description: 'Mỗi đòn cộng +10% ATK (5 tầng), xuyên 58% DEF, chuyển 24% ST gây ra thành Khiên & +20% Kháng ST Chuẩn.',
    evoHax: { atkStackPct: 0.10, atkStackMax: 5, defPiercePct: 0.58, dmgDealtToShieldPct: 0.24, trueDmgResistPct: 0.20 },
  },
  soul_v27_u_2: {
    evolved_name: '« Chân Thần • Thánh Dực Tốc Ảnh Thiên Sứ Hồn »',
    stat_mult: { atk: 1.28, def: 1.30, spd: 1.32, hp: 1.28 },
    hax_skill: 'Thánh Dực Tốc Ảnh Thần Hồn',
    hax_description: 'Thanh tẩy 1 debuff/hiệp, +24% hiệu suất hồi/1.000 SPD, tạo Khiên mỗi hiệp bằng 82% SPD & hồi 8% MaxHP/hiệp.',
    evoHax: { turnCleanse: 1, spdToHealBonusPct: 0.24, spdToTurnShieldPct: 0.82, turnHealPct: 0.08 },
  },
  soul_v27_u_3: {
    evolved_name: '« Chân Thần • U Minh Tịch Diệt Huyết Ma Hồn »',
    stat_mult: { atk: 1.30, def: 1.28, spd: 1.31, hp: 1.28 },
    hax_skill: 'U Minh Tịch Diệt Huyết Thần',
    hax_description: 'Hút máu 36% ST gây ra, xuyên 52% Khiên, giảm 40% Hồi Máu địch & khi địch dưới 45% HP tăng +36% sát thương.',
    evoHax: { lifestealPct: 0.36, shieldPiercePct: 0.52, enemyHealRedPct: 0.40, lowEnemyHpThreshold: 0.45, lowEnemyHpBonusDmgPct: 0.36 },
  },
  soul_v27_u_4: {
    evolved_name: '« Chân Thần • Thiên Phạt Thần Lôi Đế Ưng Hồn »',
    stat_mult: { atk: 1.30, def: 1.28, spd: 1.32, hp: 1.28 },
    hax_skill: 'Thiên Phạt Thần Lôi Liệt Thiên',
    hax_description: 'Ưu tiên Đánh Trước, +20% Bạo Kích thẳng, xuyên 54% DEF & giáng SHOCK ST chuẩn bằng 62% chênh lệch SPD vượt địch.',
    evoHax: { firstStrike: true, flatCritPct: 0.20, defPiercePct: 0.54, spdAdvShockTrueDmgPct: 0.62 },
  },
  soul_v27_u_5: {
    evolved_name: '« Chân Thần • Bắc Hải Huyền Vũ Băng Lân Hồn »',
    stat_mult: { atk: 1.27, def: 1.31, spd: 1.30, hp: 1.29 },
    hax_skill: 'Bắc Hải Huyền Vũ Thần Lân',
    hax_description: 'Phản 60% ST nhận vào (xuyên 30% Khiên), hấp thụ 25% ST thành Khiên, đầu trận giảm 28% ATK địch (3h) & giảm 18% ST nhận vào.',
    evoHax: { reflectPct: 0.60, absorbDmgAsShieldPct: 0.25, startAtkDebuffPct: 0.28, startAtkDebuffTurns: 3, dmgRedPct: 0.18 },
  },
  soul_v27_u_6: {
    evolved_name: '« Chân Thần • Thanh Đế Trường Xuân Tiên Hạc Hồn »',
    stat_mult: { atk: 1.27, def: 1.30, spd: 1.31, hp: 1.30 },
    hax_skill: 'Trường Xuân Tiên Hạc Bất Lão',
    hax_description: 'Hồi 14% MaxHP & thanh tẩy 1 debuff mỗi hiệp, +52% Kháng DoT, +26% Né tránh & mỗi lần né hồi thêm 11% MaxHP.',
    evoHax: { turnHealPct: 0.14, turnCleanse: 1, dotResistPct: 0.52, dodgePct: 0.26, onDodgeHealPct: 0.11 },
  },
  soul_v27_u_7: {
    evolved_name: '« Chân Thần • Phần Thiên Chu Tước Niết Bàn Hồn »',
    stat_mult: { atk: 1.30, def: 1.28, spd: 1.31, hp: 1.28 },
    hax_skill: 'Phần Thiên Chu Tước Thần Diễm',
    hax_description: 'Thiêu đốt 12% MaxHP địch (xuyên 70% Khiên), +34% ST lên mục tiêu có Khiên, +28% ST khi HP địch trên 65% & hồi sinh 1 lần với 48% MaxHP.',
    evoHax: { burnOnHitPct: 0.12, burnIgnoresShield: true, antiShieldDmgBonusPct: 0.34, highHpThreshold: 0.65, highHpBonusDmgPct: 0.28, reviveHpPct: 0.48 },
  },
  soul_v27_u_8: {
    evolved_name: '« Chân Thần • Hoàng Thiên Hậu Thổ Kỳ Lân Hồn »',
    stat_mult: { atk: 1.27, def: 1.31, spd: 1.29, hp: 1.30 },
    hax_skill: 'Hoàng Thiên Hậu Thổ Trấn Nhạc',
    hax_description: 'Tăng +28% DEF vĩnh viễn, +38% Độ Dày Khiên, mỗi 2 hiệp tăng thêm +18% DEF & giảm 20% ST nhận vào.',
    evoHax: { permanentDefBonusPct: 0.28, shieldBonusPct: 0.38, turnDefBuffInterval: 2, turnDefBuffPct: 0.18, dmgRedPct: 0.20 },
  },
  soul_v27_u_9: {
    evolved_name: '« Chân Thần • Canh Kim Sát Phạt Bạch Hổ Hồn »',
    stat_mult: { atk: 1.30, def: 1.28, spd: 1.31, hp: 1.28 },
    hax_skill: 'Canh Kim Bạch Hổ Sát Thần Trảm',
    hax_description: 'Tăng +26% Chính Xác, +16% Bạo Kích thẳng & mỗi 2 hiệp tung hổ trảo 108% ATK xuyên 58% DEF / 52% Khiên.',
    evoHax: { flatAccuracyBonus: 0.26, flatCritPct: 0.16, every2TurnStrike: { atkRatio: 1.08, defPierce: 0.58, shieldPierce: 0.52, label: 'Canh Kim Bạch Hổ Sát Thần Trảm' } },
  },
  soul_v27_u_10: {
    evolved_name: '« Chân Thần • Hư Không Thời Luân Tinh Điệp Hồn »',
    stat_mult: { atk: 1.29, def: 1.29, spd: 1.32, hp: 1.28 },
    hax_skill: 'Hư Không Thời Luân Tinh Điệp Vũ',
    hax_description: 'Đầu trận cướp 32% SPD địch, tăng đến +28% Né khi dẫn SPD, +16% Né cơ bản & cuối hiệp nổ 56% SPD ST chuẩn.',
    evoHax: { startSpdStealPct: 0.32, spdLeadDodgeMaxPct: 0.28, dodgePct: 0.16, spdEndTurnBurstPct: 0.56 },
  },
};

export const V30_SOUL_EVOLUTIONS = Object.fromEntries(
  Object.entries(V30_SOUL_EVO_SPECS).map(([id, ev]) => [
    id,
    {
      base_item_id: id,
      item_type: 'soul',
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

export const V30_EVOLVED_SOUL_HAX = Object.fromEntries(
  Object.entries(V30_SOUL_EVO_SPECS).map(([id, ev]) => [
    id,
    { label: ev.hax_skill, ...ev.evoHax },
  ]),
);
