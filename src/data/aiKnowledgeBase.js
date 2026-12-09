/**
 * src/data/aiKnowledgeBase.js
 * Mini-RAG Knowledge Base (Ver 2.6) & Cold/Slay Curated Custom Emotes
 * cho hệ thống Nhiễm Nhiễm — AI Mention.
 */

export const COLD_SLAY_EMOTES = Object.freeze([
  Object.freeze({
    key: 'fox_SilvervaleAnimeGlasses',
    id: '1571059663842185227',
    animated: true,
    tag: '<a:fox_SilvervaleAnimeGlasses:1571059663842185227>',
    role: 'sharp_analysis',
  }),
  Object.freeze({
    key: 'fox_SilvervaleCool',
    id: '1571059509642919966',
    animated: false,
    tag: '<:fox_SilvervaleCool:1571059509642919966>',
    role: 'cold_slay',
  }),
  Object.freeze({
    key: 'kawaii_SusSmirk',
    id: '1571060303528198164',
    animated: false,
    tag: '<:kawaii_SusSmirk:1571060303528198164>',
    role: 'smirk_skeptical',
  }),
  Object.freeze({
    key: 'kawaii_UwUSmirk',
    id: '1571060858325434409',
    animated: false,
    tag: '<:kawaii_UwUSmirk:1571060858325434409>',
    role: 'confident_smirk',
  }),
  Object.freeze({
    key: 'ani_kannainspect',
    id: '1571061723811807242',
    animated: false,
    tag: '<:ani_kannainspect:1571061723811807242>',
    role: 'inspect_focus',
  }),
  Object.freeze({
    key: 'fox_SilvervaleLove',
    id: '1571059627968172054',
    animated: false,
    tag: '<:fox_SilvervaleLove:1571059627968172054>',
    role: 'loyal_fuyumi',
  }),
  Object.freeze({
    key: 'ui_crown_king',
    id: '1574471981275811850',
    animated: false,
    tag: '<:ui_crown_king:1574471981275811850>',
    role: 'royal_guard',
  }),
  Object.freeze({
    key: 'su_sparkle',
    id: '1573411649543737426',
    animated: true,
    tag: '<a:su_sparkle:1573411649543737426>',
    role: 'serene_shine',
  }),
  Object.freeze({
    key: 'su_sakura',
    id: '1573411580366815302',
    animated: true,
    tag: '<a:su_sakura:1573411580366815302>',
    role: 'refined_grace',
  }),
  Object.freeze({
    key: 'kawaii_SenkoLook',
    id: '1571060626531287150',
    animated: true,
    tag: '<a:kawaii_SenkoLook:1571060626531287150>',
    role: 'kitsune_gaze',
  }),
]);

export const AI_KNOWLEDGE_SLICES = Object.freeze({
  core: [
    '[CẢNH GIỚI, LEVEL & WIKI] (/profile, /rank, /exp, /doiqua, /top, /info, /frames, /wiki, /updates):',
    '• 7 Đại Cảnh Giới từ Lv.1→Lv.100 mở dần 1→5 Slot Role; công thức EXP 78*(Lv^1.45) (max 500k), Chat 23–35 EXP/45s, Voice 85–135 EXP/5p.',
    '• /doiqua đổi 1.000 EXP lấy 100 LT (cho phép tụt cấp tới tối thiểu Lv.1). 8 mốc Level Roles: Lv.5 Ảnh/File, Lv.10 Stream, Lv.20 Emoji Nitro & Gia Tộc, Lv.35 Embed, Lv.45 Sticker & Lò #2, Lv.60 Voice Msg, Lv.80 Soundboard, Lv.100 External Sounds.',
    '• Web Wiki chính thức: https://wiki.thodong.com/ (Ver 2.6: Codex, /guides/ 76 HDSD + 88 FAQ, /commands/ 75 lệnh + @Nhiễm Nhiễm, /quanli/, /cauca/, /dongphu, /thutrieu, /me/ OAuth2; /updates v2.6 +2.000 LT). Tiểu thư Fuyumi là chủ nhân tối cao sở hữu Cửu Vĩ Hồng Hồ (Hồng Mông Đế Nữ).',
  ].join('\n'),

  combat: [
    '[CHIẾN ĐẤU, KHẮC ẤN, TIẾN HÓA & ĐÁ] (/battle, /testbuild, /inv, /enchant, /tienhoa):',
    '• 3 Loadout (Bộ 1/2/3) đồng bộ /inv, /explorer & Tam Thú; /enchant D→S (+0/+8/+18/+32/+50%, A→S 20% +5% Pity). Meta v2.5: DEF (K=10k), Xuyên DEF nhân giảm dần trần 72%, Xuyên Khiên 40/46/52% trần 65%, Hỗn Độn ×1.20 ST, Mệt Mỏi Hồi hiệp 8+ (max -50%), Thanh Tẩy 10 Debuff.',
    '• /tienhoa 5 tab: (1) 100 Pet Chân Thần (Lv.40 8★+2 Hồng Mông, thêm 5 Thú Nhân Nữ & 5 Nữ Elf Duy Trì); (2) 35 Vũ Khí & 25 Bảo Ngọc Chân Thần (B+ +2 Binh Tinh+6k LT); (3) 41 Hồn Nguyên (Lv.100 10★+1 Đạo Tinh+5 Hồng Mông+15k LT=70%); (4) Chế Đá; (5) Luyện Đỉnh (20 phôi TT+25k LT, CD 7d).',
    '• Đá: Hồn Nguyên Đạo Tinh (F500/750/1000, 3v3 F300, T12 /dungeon, /shop_dacbiet); Hồng Mông (Tab 4, Tháp, Quà /pet, /shop_dacbiet — /dungeon 0%); Binh Tinh (Mảnh F510+, /dungeon, /tournament, /shop_dacbiet — /explorer 0%).',
  ].join('\n'),

  tower: [
    '[THÁP ĐƠN F1–F1000 & TAM THÚ THẦN THÁP 3v3 F1–F300] (/nhiemvu):',
    '• Tháp Đơn (5 lượt/ngày, reset bằng Thẻ Reset Tháp): Ver 2.3 tăng +15% LT từ F500 trở lên (F501–F1000 xoay vòng 10 Hệ cố định có Soi Thủ Tháp; Boss F510+ mỗi 10 tầng rớt Mảnh Chân Thần Binh Tinh). Mốc F500/750/1000 tặng Hồn Nguyên Đạo Tinh; F650/900 tặng Thẻ Tẩy Trần Dung Luyện; F1000 mở danh hiệu Thiên Đạo Vô Cực.',
    '• Tam Thú Thần Tháp 3v3 (F1–F300, 5 lượt/ngày): xuất trận 3 Linh Thú khác loài + 9 Pháp Bảo + Lãnh Địa Đội Trưởng (có nút [Tháo Đội Hình]). Ver 2.3 tăng +20% LT toàn tháp 3v3; thắng +2đ Thiện Cảm cả đội; F300 mở khung Vạn Thú Chí Tôn (+52% EXP/LT). Dùng Thẻ Tẩy Tủy Tam Thú (/use, khi <F300, 1/ngày) để reset +5 lượt.',
  ].join('\n'),

  tournament: [
    '[ĐẤU TRƯỜNG ROGUELIKE ĐỘI HÌNH ẢO 30 ẢI] (/tournament):',
    '• Chinh phục 30 Ải (6 Chương × 5 Ải), Solo 1p hoặc Party 2–3p, 2 lượt/ngày; cô lập 100% (tourn_) khỏi túi đồ thật. Ver 2.3 hoàn thiện 30/30 Battle Cards + Deck Canvas trực quan + Web Log lưu 1 giờ (1h).',
    '• Đầu mỗi ải hồi 100% MaxHP; mỗi chương có 1 lần Đổi Lại Thẻ; hạn chọn thẻ 90s (AFK >=5 lần tự chọn liên tiếp bị đóng băng thưởng). Trùm xuất hiện ở ải 5, 10, 15, 20, 25, 30.',
    '• Tổng kết trần cứng 15.000 LT/người/lượt (sau mọi buff), Mảnh Hỗn Độn, Mảnh Chân Thần Binh. Dùng Thẻ Chiêu Chiến Vạn Giới (/use, Lv.25+, tối đa 1/ngày & 2/tuần) để thêm +1 lượt.',
  ].join('\n'),

  cauca_pond: [
    '[CÂU CÁ TIÊN HỒ THÙY ĐIẾU & LINH NGƯ TRÌ] (/cauca, /exchange fish):',
    '• /cauca v2.5: 7 Ngư Trường (Lv.1–100), 40 cá, 4 Mồi, 2 Ngư Lung 6h, 6 Hải Vương (+12% khung), Thủy Cung 6 ô (+1%/ô; 0% PvP). Chợ Cá 1.200 LT/ngày. Đổi 3 mồi bằng Linh Quả tại /exchange (Ngũ Sắc 8, Đan Hương 12, Huyết Long 25 — chung trần 2/ngày); ghim mồi 0 viên tự đổi Linh Quả (giữ Ngư Phù, không tụt mồi dởm).',
    '• Nâng Cần tại /cauca → Ngư Cụ Các (6 bậc): B1 free • B2: 120 NP • B3: 320 NP • B4: 700 NP • B5: 1.400 NP • B6: 2.600 NP + 6 Vảy Hải Vương.',
    '• Linh Ngư Trì (8 ô, free 2 ô): 3 Cám 165 / 475 / 950 LT (mua /shop, rải ở /cauca — không /use); >48h bỏ đói -25%/ngày dẫn tới chết cá (không Nghỉ Phép).',
    '• /exchange fish: bán cá nuôi trần 17.800 LT (17.8k) & 120 NP/ngày; cá Ánh Kim 1.5x.',
  ].join('\n'),

  quanli: [
    '[PHỐ THƯƠNG MẠI TIÊN GIỚI /QUANLI]:',
    '• Tối đa 4 ô quán (Lv.5/20/45/70) từ 12 Quán theo 4 Mùa (7d/mùa), nâng Hiệu Suất/Danh Tiếng/Sức Chứa & xếp Pet dự bị theo 231 khẩu vị.',
    '• Sức Chứa (C) PA A (v2.5): hao mòn 25%→15%/ngày (-40% ở C=10), bỏ phí sửa/đổi quán theo C, mỗi bậc +8% Tip VIP (max +72%), +0.35% VIP (max +3.15%), +10% EXP/Bond Pet phụ (max +90%), +0.35 điểm Hạng. Ca Trực (6/d, CD 30p): Đứng Bếp (+30% LT/h), Khách Quý (+20 Bond), Quảng Bá (free rồi 15 Linh Quả).',
    '• HĐ Tuần "Hoạt động thương mại /quanli" tính đủ 5 thao tác thủ công (Thu tiền, Ca Trực, Tiếp tế 24h, Bảo dưỡng, Nạp Ví Bé) + cấp ví qua đêm.',
    '• Quỹ Khóa 30k LT chỉ cho Pet Chính tiêu vặt & cấm rút — khác Thẻ Tẩy Trần (30k LT /shop xóa CD 7d Tab 5 /tienhoa). Độ Khó Chịu (+34%/d khi 0 LT) tạm dừng khi Nghỉ Phép / /explorer / Trọng Thương.',
  ].join('\n'),

  farm_alchemy_vein: [
    '[NÔNG TRẠI, LUYỆN ĐAN, THÁM HIỂM, LINH MẠCH & PET] (/farm, /autofarm, /luyendan, /explorer, /linhmach, /pet):',
    '• /farm & /autofarm: 8 ô trồng nhanh & tự gieo dưới Thẻ Auto 24h; Pet bậc 5–10 tự chăm (-30p) & thu hoạch. /luyendan: tối đa 2 Lò (Lò #2 mở Lv.45 hoặc 2.500 LT), 6 mẻ/ngày, 6 công thức; quá ân hạn cháy 30 LT + nổ khóa 4h (sửa 300 LT).',
    '• /explorer: 12 Địa danh (3.5k–112k lực, 2/3/6/12h), 0% rớt Binh Tinh; Pet Độc Nhất thất bại chuyển Trọng Thương. /linhmach: 6 Giờ Vàng (08/12/18/20/21/22h), 4 Mỏ F→SSS+, chiếm +25% Mệt Mỏi (trần 90%, hồi -10%/h; bị cướp -15%). /pet: 6 chăm sóc (+15đ, 8/ngày), max +40% Lực Pet, +50% EXP, +15% LT.',
    '• Bẫy không bấm /use: Thẻ Bảo Vệ Farm & Lò Đan tự kích hoạt khi còn <5 phút trước héo/cháy nổ (+2h); Cửu Chuyển Hoàn Hồn Lộ bấm hồi sinh trong /explorer; Cá Nướng Hoàng Kim chọn khi đi /explorer (+6% sống, +12% LT).',
  ].join('\n'),

  economy_reset_drop: [
    '[KINH TẾ, GACHA, BÍ CẢNH, 3 THẺ RESET & BẪY /USE] (/daily, /roll, /bet, /dungeon, /use):',
    '• /daily LT+Luck chuỗi; /thuongtra 3 Điểm/ngày; Giờ Hoàng Đạo (11/17/21h) +10% Luck; /roll 80 LT (Đồ/Pet) & 90 LT (Linh Vực), Pity 350, Tay Hắc Ám chống spam <3.5s (nút đỏ 7s); /bet 3p+30s, 50–5k Chip, trần 5k/ngày.',
    '• /dungeon (12 tầng, 2 lượt/ngày, 1k–4k LT): cấm hồi máu/hồi sinh/bất tử, khiên -50%; 0% Hồng Mông Tiến Hóa Tinh.',
    '• 3 Thẻ Reset (/use, max 10): Thẻ Tẩy Tủy Tam Thú (+5 lượt 3v3 <F300, 1/ngày), Thẻ Khai Mở Bí Cảnh (+1 /dungeon, 1/ngày), Thẻ Chiêu Chiến Vạn Giới (+1 /tournament, Lv.25+, 1/ngày & 2/tuần) — rớt chéo 10 chế độ, 0% tự rớt cùng mode.',
    '• Không bấm /use: Cám Cá (/cauca), Cá Nướng Hoàng Kim (/explorer), Đan Tinh Hoa pill_ess_1/2 (Tiếp Tế /quanli, /upgrade), Thẻ Bảo Vệ Farm/Đan (tự kích <5p), Cửu Chuyển Hoàn Hồn Lộ (cứu Pet /explorer).',
  ].join('\n'),

  roles: [
    '[65 ROLE QUYỀN NĂNG, BUFF MỚI & CHIẾT HẠN 2:1] (/roles, /roll loai:role, /shop, /shop_dacbiet, /use):',
    '• 65 Role (0 role 0% buff): 5 Chí Tôn (0.03% cố định, bỏ mốc 7d: 45% 30d/30% 60d/20% 90d/5% VV), 8 Thần Thoại (0.57%), 12 Tiên (14%), 16 Linh (25%), 24 Phàm (60.4% & bán lẻ /shop).',
    '• Buff thực chiến v2.5: EXP, Daily LT, farmLtPct (trần +75%; /exchange gói LT phẳng 500 LT), quanliLtPct (trần +60%), explorerLtPct (trần +60%), Chiến Lực Pet (+42%), giảm Shop -25% & /roll -20%; trần cộng dồn thời hạn Role 365 ngày (dư tự rã LT).',
    '• Hub /roles (1–5 Slot): Đeo/Tháo nhanh & Chiết Hạn Đổi Role Cùng Cấp 2:1 (từ 14 ngày trở lên, không áp dụng Vĩnh Viễn, tính chuẩn theo giờ, Chuyển hẳn 100% tự đổi ô Discord).',
    '• Hộp Role Chí Tôn 30 Ngày (120 TT, 1/tuần, chặn nếu đủ 5/5 VV) mua tại /shop_dacbiet mở bằng /use.',
  ].join('\n'),

  signature_phap_tuong: [
    '[ĐÀI QUAY TRẤN CỨU CỰC R1–R5 & PHÁP TƯỚNG THÁI SƠ] (/quaytran, /phaptuong):',
    '• /quaytran Bể Mở 120 Trấn công khai (2 TT=15 Vé hoặc 116 LT/Vé, 10x=9 Vé/1.044 LT): chọn 1/40 Pet Tâm Nguyện, 0.0065% miễn Luck, cận Pity 8.500–9.580 (Hard Pity 9.580) bảo lưu Ấn Định Mệnh 1/1; trọng số 4:1:0 tự Tinh Luyện R1–R5 (quantity=1).',
    '• Đeo khác chủ giữ 100% chỉ số & HAX Dạng 1 (trần Xuyên 52%/46%); Chính chủ Thức Tỉnh Dạng 2 (20 TT, Pet CT+) & Dạng 3 (40 TT, Pet HN, mở Thần Kỹ Sáng Thế); tử trận /explorer tự về túi (0 rơi).',
    '• /phaptuong: 30 nhánh 10 Hệ (100%→200%), Thăng Hoa Thái Sơ hợp nhất 3/3 nhánh (300%→400% MAX); 7 bậc Linh Nguyên tích từ Ví Pet (0% Khó Chịu, giữ ví >=10p, chốt UTC+7), ghép 5:1/25:1 (khóa cứng Hồn Nguyên). Pet tiến hóa lên Chân Thần/Hồn Nguyên giữ nguyên % & hệ số bậc cũ (×2.00/×2.45), dùng Thăng Bậc Pháp Tướng (bù chênh lệch, 0 tốn lại phôi) để lên ×2.45/×3.00.',
  ].join('\n'),

  dongphu_thutrieu: [
    '[ĐỘNG PHỦ & 4 MINIGAME] (/dongphu, /thutrieu, /shop potions, /use):',
    '• /dongphu: 8 phòng song song (18k LT/7d, max 28d; đổi phòng 3k LT giữ hạn). Treo Voice tích Tụ Bảo Bồn (trần 25k LT & 30 đặc sản, ân hạn 15p); tách cứng Pet đi /explorer.',
    '• Trọc Khí (3h–12h theo Pet rảnh; rời Voice -20%/h): chạm 100% nổ Tẩu Hỏa (-25% két LT, -15% Luck 2h, khóa 30p, +25% Khó Chịu Pet rảnh). Cộng hưởng: Hợp Hệ (+10% LT, -15% Trọc), Đồng Đạo (+3..+12% LT), Truyền Công (-10% Trọc, +80 LT), Linh Triều 1.25x, Sổ Ấu Linh +5% LT.',
    '• /shop Tab 8 Linh Dược (3 bình Luck + 6 bình /use): Thanh Tâm 450 (-25%), Tịnh Thế 950 (-55%), Định Thần 2.200 (-100%, gỡ Phản Phệ/Khóa), Quy Nguyên 850 (-30% tốc 4h), Hộ Mạch 1.400 (chặn nổ -> 75%), Tụ Linh 1.100 (+20% LT/+25% Trọc 3h).',
    '• /thutrieu (10 lượt/d, CD 90p, thắng xả -18% Trọc +10% LT Động Phủ 2h): Wave vô tận + BXH Tuần; Ấp Đản 5đ nở 16 Ấu Linh (+5% LT); Vân Du 3 bước; Hộ Đạo 25p.',
  ].join('\n'),
});

function foldForMatch(raw) {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

const SLICE_MATCH_RULES = Object.freeze({
  cauca_pond: [
    { kw: 'linh ngu tri', w: 6 },
    { kw: 'ho ca', w: 5 },
    { kw: 'ao ca', w: 5 },
    { kw: 'cauca', w: 5 },
    { kw: 'cau ca', w: 5 },
    { kw: 'thuy cung', w: 4 },
    { kw: 'ngu phu', w: 4 },
    { kw: 'hai vuong', w: 3 },
    { kw: 'tien tru', w: 4 },
    { kw: 'ngu lung', w: 4 },
    { kw: 'exchange fish', w: 5 },
    { kw: 'cho ca', w: 4 },
    { kw: '165', w: 3 },
    { kw: '475', w: 3 },
    { kw: '950', w: 3 },
    { kw: '17.8k', w: 4 },
    { kw: '17800', w: 4 },
    { kw: '48h', w: 3 },
    { kw: 'can cau', w: 4 },
    { kw: 'moi cau', w: 4 },
    { kw: 'ngu cu cac', w: 6 },
    { kw: 'nang cap can', w: 5 },
    { kw: 'nang can', w: 5 },
    { kw: 'ho nuoi ca', w: 6 },
    { kw: 'nuoi ca', w: 5 },
    { kw: 'chet ca', w: 5 },
    { kw: 'bo doi', w: 4 },
    { kw: 'anh kim', w: 4 },
    { kw: 'cam ca', w: 5 },
    { kw: 'cam linh thao', w: 5 },
    { kw: 'tien tao', w: 5 },
    { kw: 'long tuy', w: 5 },
  ],
  tower: [
    { kw: 'tam thu', w: 5 },
    { kw: 'thap 3v3', w: 6 },
    { kw: '3v3', w: 4 },
    { kw: 'thap don', w: 5 },
    { kw: 'thap thi luyen', w: 5 },
    { kw: 'leo thap', w: 4 },
    { kw: 'nhiemvu', w: 4 },
    { kw: 'nhiem vu', w: 3 },
    { kw: 'f500', w: 4 },
    { kw: 'f1000', w: 4 },
    { kw: 'f300', w: 4 },
    { kw: 'thao doi hinh', w: 5 },
    { kw: 'tay tuy tam thu', w: 4 },
    { kw: 'thap', w: 3 },
  ],
  tournament: [
    { kw: 'tournament', w: 6 },
    { kw: 'roguelike', w: 5 },
    { kw: 'doi hinh ao', w: 5 },
    { kw: '30 ai', w: 5 },
    { kw: 'co duyen', w: 4 },
    { kw: 'deck', w: 4 },
    { kw: 'battle card', w: 3 },
    { kw: 'chieu chien van gioi', w: 4 },
    { kw: 'dau truong luan hoi', w: 5 },
    { kw: 'dau truong', w: 2 },
  ],
  economy_reset_drop: [
    { kw: 'the reset', w: 5 },
    { kw: 'reset bi canh', w: 6 },
    { kw: 'reset dungeon', w: 6 },
    { kw: 'reset tournament', w: 6 },
    { kw: 'reset thap', w: 5 },
    { kw: 'khai mo bi canh', w: 5 },
    { kw: 'tay tuy tam thu', w: 4 },
    { kw: 'chieu chien van gioi', w: 4 },
    { kw: 'rot cheo', w: 5 },
    { kw: 'cross-mode', w: 5 },
    { kw: '10 che do', w: 4 },
    { kw: 'bi canh', w: 4 },
    { kw: 'dungeon', w: 4 },
    { kw: 'dothach', w: 4 },
    { kw: 'do thach', w: 4 },
    { kw: 'daily', w: 4 },
    { kw: 'roll', w: 4 },
    { kw: 'gacha', w: 4 },
    { kw: 'pity', w: 4 },
    { kw: 'tay hac am', w: 5 },
    { kw: 'thuongtra', w: 4 },
    { kw: 'thuong tra', w: 4 },
    { kw: 'thaplinhhuong', w: 4 },
    { kw: 'gieoque', w: 4 },
    { kw: 'shop', w: 3 },
    { kw: 'bet', w: 3 },
    { kw: 'ca cuoc', w: 4 },
    { kw: '/use', w: 4 },
    { kw: 'reset', w: 2 },
    { kw: 'khong dung duoc', w: 4 },
    { kw: 'pill_ess', w: 5 },
    { kw: 'dan tinh hoa', w: 5 },
    { kw: 'ca nuong', w: 4 },
    { kw: 'the bao ve', w: 4 },
    { kw: 'hoan hon lo', w: 5 },
  ],
  quanli: [
    { kw: 'quanli', w: 6 },
    { kw: 'quan li', w: 4 },
    { kw: 'pho thuong mai', w: 5 },
    { kw: 'hoat dong thuong mai', w: 6 },
    { kw: 'thuong mai', w: 5 },
    { kw: 'ca truc', w: 5 },
    { kw: 'bao duong', w: 5 },
    { kw: 'tiep te', w: 4 },
    { kw: 'vi tieu vat', w: 5 },
    { kw: 'vi be', w: 5 },
    { kw: 'quy khoa', w: 6 },
    { kw: 'nap vi', w: 5 },
    { kw: 'kho chiu', w: 5 },
    { kw: 'khach quy', w: 4 },
    { kw: 'nhan vien', w: 3 },
    { kw: 'nghi phep', w: 4 },
    { kw: 'mo quan', w: 4 },
  ],
  combat: [
    { kw: 'tienhoa', w: 6 },
    { kw: 'tien hoa', w: 5 },
    { kw: 'chan than', w: 4 },
    { kw: 'hon nguyen', w: 4 },
    { kw: 'dao tinh', w: 5 },
    { kw: 'hong mong', w: 4 },
    { kw: 'binh tinh', w: 6 },
    { kw: 'manh chan than', w: 5 },
    { kw: 'f510', w: 4 },
    { kw: 'doc ban luyen dinh', w: 5 },
    { kw: 'luyen dinh', w: 5 },
    { kw: 'tay tran dung luyen', w: 4 },
    { kw: 'testbuild', w: 5 },
    { kw: 'loadout', w: 5 },
    { kw: 'bo 1', w: 3 },
    { kw: 'bo 2', w: 3 },
    { kw: 'bo 3', w: 3 },
    { kw: 'battle', w: 4 },
    { kw: 'pvp', w: 4 },
    { kw: 'party', w: 3 },
    { kw: 'phap bao', w: 4 },
    { kw: 'linh vuc', w: 4 },
    { kw: 'than thuc', w: 4 },
    { kw: 'than canh', w: 4 },
    { kw: 'khac an', w: 4 },
    { kw: 'enchant', w: 4 },
    { kw: 'graze', w: 4 },
    { kw: 'xuyen giap', w: 4 },
    { kw: 'hyperbolic', w: 5 },
    { kw: 'khien', w: 3 },
    { kw: 'thanh tay', w: 4 },
    { kw: 'debuff', w: 4 },
    { kw: 'hax', w: 3 },
  ],
  farm_alchemy_vein: [
    { kw: 'autofarm', w: 6 },
    { kw: '/farm', w: 5 },
    { kw: 'nong trai', w: 5 },
    { kw: 'luyendan', w: 6 },
    { kw: 'luyen dan', w: 5 },
    { kw: 'lo luyen', w: 5 },
    { kw: 'lo #2', w: 5 },
    { kw: 'lo thu 2', w: 5 },
    { kw: 'mo khoa lo', w: 5 },
    { kw: 'explorer', w: 6 },
    { kw: 'tham hiem', w: 5 },
    { kw: 'linhmach', w: 6 },
    { kw: 'linh mach', w: 5 },
    { kw: 'met moi', w: 3 },
    { kw: 'thien cam', w: 4 },
    { kw: '/pet', w: 4 },
    { kw: 'linh thu', w: 3 },
    { kw: 'cham soc', w: 3 },
    { kw: 'linh qua', w: 3 },
    { kw: 'the bao ve', w: 5 },
    { kw: 'hoan hon lo', w: 5 },
    { kw: 'trong thuong', w: 4 },
    { kw: 'bi thuong', w: 4 },
    { kw: 'no lo', w: 5 },
    { kw: 'ca nuong', w: 5 },
  ],
  core: [
    { kw: '/profile', w: 5 },
    { kw: '/rank', w: 5 },
    { kw: '/exp', w: 5 },
    { kw: 'doiqua', w: 5 },
    { kw: 'doi qua', w: 4 },
    { kw: 'canh gioi', w: 5 },
    { kw: 'level role', w: 5 },
    { kw: 'khung avatar', w: 4 },
    { kw: '/frames', w: 5 },
    { kw: '/wiki', w: 5 },
    { kw: '/info', w: 4 },
    { kw: '/updates', w: 5 },
    { kw: 'wiki.thodong.com', w: 5 },
    { kw: 'sumi', w: 2 },
    { kw: 'cap do', w: 3 },
    { kw: 'len cap', w: 3 },
    { kw: 'luc chien', w: 3 },
    { kw: 'lenh bot', w: 4 },
  ],
  roles: [
    { kw: 'doi ngay role', w: 7 },
    { kw: 'chiet han', w: 7 },
    { kw: 'chi ton', w: 6 },
    { kw: 'hop role', w: 6 },
    { kw: 'role farm', w: 6 },
    { kw: 'buff farm', w: 6 },
    { kw: 'buff role', w: 6 },
    { kw: 'doi role', w: 6 },
    { kw: '/roles', w: 6 },
    { kw: '65 role', w: 6 },
    { kw: 'role quyen nang', w: 6 },
    { kw: 'chuyen han', w: 5 },
    { kw: 'role quanli', w: 5 },
    { kw: 'role explorer', w: 5 },
    { kw: 'supreme_role_box', w: 6 },
    { kw: '2:1', w: 5 },
    { kw: 'deo role', w: 4 },
    { kw: 'thao role', w: 4 },
    { kw: 'slot role', w: 5 },
  ],
  signature_phap_tuong: [
    { kw: 'quay tran', w: 7 },
    { kw: 'quaytran', w: 7 },
    { kw: 'tran bao', w: 6 },
    { kw: 'cuu cuc', w: 6 },
    { kw: 'tam nguyen', w: 6 },
    { kw: 'tinh luyen', w: 6 },
    { kw: 'an dinh menh', w: 6 },
    { kw: 've cau tran', w: 6 },
    { kw: 'phap tuong', w: 7 },
    { kw: 'phaptuong', w: 7 },
    { kw: 'linh nguyen', w: 7 },
    { kw: 'thai so', w: 6 },
    { kw: 'thang bac', w: 6 },
    { kw: 'bao ngoc chan than', w: 6 },
    { kw: 'elf', w: 4 },
    { kw: 'r5', w: 4 },
  ],
  dongphu_thutrieu: [
    { kw: 'dongphu', w: 7 },
    { kw: 'dong phu', w: 7 },
    { kw: 'troc khi', w: 7 },
    { kw: 'tau hoa nhap ma', w: 6 },
    { kw: 'tu bao bon', w: 6 },
    { kw: 'truyen cong', w: 5 },
    { kw: 'linh trieu', w: 5 },
    { kw: 'thutrieu', w: 7 },
    { kw: 'thu trieu', w: 7 },
    { kw: 'ap trung', w: 7 },
    { kw: 'linh dan', w: 7 },
    { kw: 'au linh', w: 7 },
    { kw: 'so au linh', w: 7 },
    { kw: 'van du', w: 7 },
    { kw: 'ho dao', w: 7 },
    { kw: 'linh duoc', w: 7 },
    { kw: 'thanh tam tan', w: 7 },
    { kw: 'tinh the ngoc lo', w: 7 },
    { kw: 'quy nguyen bao dich', w: 7 },
    { kw: 'dinh than dan', w: 6 },
    { kw: 'tran mach', w: 6 },
    { kw: 'ho mach', w: 6 },
    { kw: 'bao khi dan', w: 6 },
  ],
});

/**
 * Mini-RAG selector: chỉ trích xuất 1-3 mảnh kiến thức liên quan nhất (~400-1.800 ký tự)
 * thay vì nhồi toàn bộ tài liệu mâu thuẫn >10k ký tự.
 */
export function selectRelevantKnowledgeSlices(message, { maxChars = 1800, maxSlices = 3 } = {}) {
  const folded = foldForMatch(message);
  if (!folded) {
    return { keys: [], slices: [], text: '', charCount: 0 };
  }

  const scored = [];
  for (const [key, rules] of Object.entries(SLICE_MATCH_RULES)) {
    let score = 0;
    for (const rule of rules) {
      if (folded.includes(rule.kw)) {
        score += rule.w;
      }
    }
    if (score > 0) {
      scored.push({ key, score, text: AI_KNOWLEDGE_SLICES[key] });
    }
  }

  if (scored.length === 0) {
    return { keys: [], slices: [], text: '', charCount: 0 };
  }

  scored.sort((a, b) => b.score - a.score);

  const selectedKeys = [];
  const selectedSlices = [];
  let totalLen = 0;

  for (const item of scored) {
    if (selectedKeys.length >= maxSlices) break;
    const sepLen = selectedSlices.length > 0 ? 2 : 0;
    if (totalLen + sepLen + item.text.length <= maxChars) {
      selectedKeys.push(item.key);
      selectedSlices.push(item.text);
      totalLen += sepLen + item.text.length;
    }
  }

  if (selectedKeys.length === 0 && scored[0]) {
    selectedKeys.push(scored[0].key);
    selectedSlices.push(scored[0].text.slice(0, maxChars));
  }

  const text = selectedSlices.join('\n\n');
  return {
    keys: selectedKeys,
    slices: selectedSlices,
    text,
    charCount: text.length,
  };
}
