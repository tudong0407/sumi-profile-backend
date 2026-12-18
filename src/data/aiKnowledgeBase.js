/**
 * src/data/aiKnowledgeBase.js
 * Mini-RAG Knowledge Base (Ver 3.1) & Cold/Slay Curated Custom Emotes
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
    '[CẢNH GIỚI, LEVEL & WIKI] (/profile, /top, /info, /frames, /wiki, /updates, /chinhdo, /santhu):',
    '• 7 Đại Cảnh Giới Lv.1→100 mở 1→5 Slot Role; EXP 78*(Lv^1.45) (max 500k), Chat 23–35 EXP/45s, Voice 85–135/5p; Phế Tu Vi 1.000 EXP=100 LT (gộp vào /exchange) & Thẻ Cấp Độ /rank (gộp vào /profile).',
    '• 8 mốc Level Roles: Lv.5 Ảnh, Lv.10 Stream, Lv.20 Gia Tộc, Lv.35 Embed, Lv.45 Sticker & Lò #2, Lv.60 Voice Msg, Lv.80 Soundboard, Lv.100 External. Mode: /santhu, /truytinh, /batdiep (Lv.1), /thuongdoan (Lv.45), /tulong (Lv.75).',
    '• Wiki https://wiki.thodong.com/ (/meta/) & https://realm.thodong.com. Ver 3.1: /santhu 24/7, PA B2 /quaytran, 74/74 Nền HN, C1 Silky Velvet & dọn lệnh Tier-1 (71/100 ON). Fuyumi giữ Độc Bản Cửu Vĩ Hồng Hồ.',
  ].join('\n'),

  v30_economy_meta: [
    '[VER 3.0: 4 MODE LT, META APEX ECP, VAMPIRE & 60 HIỆP] (/truytinh, /batdiep, /thuongdoan, /tulong):',
    '• Daily Lv.1 (0 LT vốn ban đầu, 0% PvP, +35% ~37.5k→50.6k LT/w): /truytinh 8 lượt/ngày (Bình 12h), /batdiep 12 lượt/ngày (2 Chuông 6h). Heavy (bảo toàn 100% vốn gốc, +25% ~67.5k→84.4k/w): /thuongdoan Lv.45 & /tulong Lv.75 PvE. Cả 4 mode 0% Role %LT.',
    '• Meta ECP v3.0 (không lộ WR/TLT nội bộ): Angel > Vampire≈Elf≈Thú Nhân. Top 5: #1 « Sơ Nguyên - Hỗn Độn Sáng Thế Sứ » (Angel), #2 « Tinh Huyết - Xích Hồng Đế Cơ » (Vampire Hỏa; Nữ Sơ là Vampire Hỗn Độn), #3 « U Lâm - Cổ Mộc Tinh Linh Hậu » (Elf), #4 « Ngân Hà - Hải Triều Thần Sứ » (Angel), #5 « Thánh Lộc - Quang Minh Linh Hậu » (Thú Nhân).',
    '• Vampire 6-Cứu-Cực: 100% Huyết Vực + Set 3 (đốt linh mạch → Mode Shock) & 70% Pháp Bảo (0% Set PB). Đánh tối đa 60 hiệp (Hiệp 51 Suy Kiệt); +34 Chiến Hồn Chân Thần & +90 đồ/vực (+20%).',
  ].join('\n'),

  combat: [
    '[CHIẾN ĐẤU, KHẮC ẤN, TIẾN HÓA & ĐÁ] (/battle, /testbuild, /inv, /enchant, /tienhoa):',
    '• 3 Loadout đồng bộ /inv, /explorer & 3v3; /enchant D→S (+0/+8/+18/+32/+50%, A→S 20%+5% Pity). Xuyên DEF nhân giảm dần trần 72%, Xuyên Khiên 40/46/52% trần 65%, Hỗn Độn ×1.20 ST, Thanh Tẩy 10 Debuff. 10 Thiên Thần/Angel SPD 695–770 (Apex v3.0: Angel > Vampire≈Elf≈Thú Nhân; #1 Công Khai: Hỗn Độn - Sơ Nguyên Thiên Sứ).',
    '• /tienhoa 5 tab: (1) Chân Thần Pet (Lv.40 8★+2 Hồng Mông +5k–30k LT); (2) 75 Vũ Khí, 35 Bảo Ngọc & 34 Chiến Hồn Chân Thần (B+ +2 Binh Tinh+20k LT); (3) 74 Hồn Nguyên (Lv.100 10★+1 Đạo Tinh+5 Hồng Mông+60k LT=70%); (4) Chế Đá (10k/8k LT); (5) Lò Dung Luyện (35 phôi+120k LT, 65%, CD 14d; fail đốt 10+CD 3d; Tẩy Trần 95k LT 1/tuần).',
    '• Đá: Đạo Tinh (F500/750/1000, 3v3 F300, F12 /dungeon 0.2–0.5% Pity 36, /shop_dacbiet 280 TT 1/14d); Hồng Mông (160 TT); Binh Tinh (F510+, /dungeon).',
  ].join('\n'),

  tower: [
    '[THÁP ĐƠN F1–F1000 & TAM THÚ THẦN THÁP 3v3 F1–F300] (/nhiemvu):',
    '• Tháp Đơn (5 lượt/ngày): F501–F1000 xoay 10 Hệ có Soi Thủ Tháp; Boss F510+ rớt Mảnh Binh Tinh; từ F600–F1000 điều chỉnh -10% LT; F500/750/1000 tặng Đạo Tinh; F650/900 tặng Tẩy Trần; F1000 danh hiệu Thiên Đạo Vô Cực. Thẻ Reset Tháp (5.000 LT /shop, 4.000 LT /shop_ngay, 2.000 Chip /bet, 650 Tinh Hoa /exchange) tối đa 15 thẻ/ngày.',
    '• Tháp 3v3 (F1–F300, 5 lượt/ngày): 3 Pet khác loài + 9 Pháp Bảo + Lãnh Địa Đội Trưởng ([Tháo Đội Hình]); thắng +2đ Thiện Cảm; F300 mở khung Vạn Thú Chí Tôn (+52% EXP/LT). Thẻ Tẩy Tủy Tam Thú (/use, <F300, 1/ngày) reset +5 lượt.',
  ].join('\n'),

  tournament: [
    '[ĐẤU TRƯỜNG ROGUELIKE ĐỘI HÌNH ẢO 30 ẢI] (/tournament):',
    '• Chinh phục 30 Ải (6 Chương × 5 Ải), Solo 1p hoặc Party 2–3p, 2 lượt/ngày; cô lập 100% (tourn_) khỏi túi đồ thật. Ver 2.3 hoàn thiện 30/30 Battle Cards + Deck Canvas trực quan + Web Log lưu 1 giờ (1h).',
    '• Đầu mỗi ải hồi 100% MaxHP; mỗi chương có 1 lần Đổi Lại Thẻ; hạn chọn thẻ 90s (AFK >=5 lần tự chọn liên tiếp bị đóng băng thưởng). Trùm xuất hiện ở ải 5, 10, 15, 20, 25, 30.',
    '• Tổng kết trần cứng 15.000 LT/người/lượt (sau mọi buff), Mảnh Hỗn Độn, Mảnh Chân Thần Binh. Dùng Thẻ Chiêu Chiến Vạn Giới (/use, Lv.25+, tối đa 1/ngày & 2/tuần) để thêm +1 lượt.',
  ].join('\n'),

  cauca_pond: [
    '[CÂU CÁ TIÊN HỒ THÙY ĐIẾU & LINH NGƯ TRÌ] (/cauca, /exchange fish):',
    '• /cauca v2.7: 7 Ngư Trường (Lv.1–100), 40 cá, 4 Mồi, 2 Ngư Lung 6h, 6 Hải Vương (+12% khung), Thủy Cung 6 ô (+1%/ô; 0% PvP). Chợ Cá 800 LT/ngày. Đổi 3 mồi bằng Linh Quả tại /exchange (Ngũ Sắc 8, Đan Hương 12, Huyết Long 25 [riêng Huyết Long trần 2/ngày]); ghim mồi 0 viên tự đổi Linh Quả.',
    '• Nâng Cần tại /cauca → Ngư Cụ Các (6 bậc): B1 free • B2: 120 NP • B3: 320 NP • B4: 700 NP • B5: 1.400 NP • B6: 2.600 NP + 6 Vảy Hải Vương.',
    '• Linh Ngư Trì (8 ô, free 2 ô): 3 Cám 195 / 550 / 1.050 LT (mua /shop, rải ở /cauca — không /use); >48h bỏ đói -25%/ngày dẫn tới chết cá (không Nghỉ Phép).',
    '• /exchange fish: bán cá nuôi 1.25x trần 11.500 LT (11.5k) & 120 NP/ngày; cá Ánh Kim 1.5x.',
  ].join('\n'),

  quanli: [
    '[PHỐ THƯƠNG MẠI TIÊN GIỚI /QUANLI]:',
    '• Tối đa 4 ô quán (Lv.5/20/45/70) từ 12 Quán theo 4 Mùa (7d/mùa), nâng Hiệu Suất/Danh Tiếng/Sức Chứa & xếp Pet dự bị theo 294 khẩu vị. Sản lượng LT điều chỉnh -5% (0.95x).',
    '• Sức Chứa (C): giảm hao mòn 25%→15%/ngày, mỗi bậc +8% Tip VIP (max +72%), +0.35% VIP, +10% EXP/Bond Pet phụ, +0.35 điểm Hạng. Ca Trực (6/d, CD 30p): Đứng Bếp (+30% LT/h), Khách Quý (+20 Bond), Quảng Bá (free rồi 15 Linh Quả).',
    '• HĐ Tuần "Hoạt động thương mại /quanli" tính đủ 5 thao tác thủ công (Thu tiền, Ca Trực, Tiếp tế 24h, Bảo dưỡng, Nạp Ví Bé) + cấp ví qua đêm.',
    '• Quỹ Khóa 30k LT chỉ cho Pet Chính tiêu vặt — khác Thẻ Tẩy Trần Dung Luyện (95k LT /shop xóa CD 14d Lò Dung Luyện). Độ Khó Chịu (+34%/d khi 0 LT) dừng khi Nghỉ Phép / /explorer / Trọng Thương.',
  ].join('\n'),

  farm_alchemy_vein: [
    '[NÔNG TRẠI, LUYỆN ĐAN, THÁM HIỂM, LINH MẠCH & PET] (/farm, /autofarm, /luyendan, /explorer, /linhmach, /pet):',
    '• /farm & /autofarm: 8 ô trồng nhanh & tự gieo (lãi dương; Thẻ Bảo Vệ 850 LT); Pet bậc 5–10 tự chăm & thu. /luyendan: tối đa 2 Lò (Lv.45 hoặc 2.500 LT), 6 mẻ/ngày, 6 công thức; quá ân hạn cháy 30 LT + nổ khóa 4h (sửa 300 LT).',
    '• /explorer: 12 Địa danh (155–235 LT/h, 2/3/6/12h), 0% rớt Binh Tinh. /linhmach: 6 Giờ Vàng, 4 Mỏ (5–92 LT/p), chiếm +25% Mệt Mỏi (trần 90%, hồi -10%/h). /pet: 7 chăm sóc (+15đ, 8/ngày), max +40% Lực Pet, +50% EXP, +15% LT.',
    '• Bẫy không bấm /use: Thẻ Bảo Vệ Farm & Lò Đan tự kích <5p (+2h); Hoàn Hồn Lộ hồi sinh trong /explorer; Cá Nướng Hoàng Kim chọn khi đi /explorer (+6% sống, +12% LT).',
  ].join('\n'),

  economy_reset_drop: [
    '[KINH TẾ, GACHA, CHỐNG CLONE, BÍ CẢNH & LỆNH GỌN] (/roll, /autoroll, /bet, /tangqua, /dungeon, /gieoque, /marry):',
    '• /roll 135/1.200 LT (Đồ/Pet) & 150/1.350 LT (Vực), Độc Nhất 0.015% (ưu tiên Tối Thượng thường trước HN 15%), Pity 450 mốc 2.5%; /autoroll hỗ trợ signature/Cứu Cực phí nền 10%. /shop_dacbiet 1.200 LT=1 TT.',
    '• /bet 50–2.000 Chip, thuế rút 15%; /dungeon F12 Đạo Tinh 0.2–0.5% Pity cứng 36 lượt (800–3.000 LT); Thẻ Reset Bí Cảnh/Tam Thú/Vạn Giới dùng /use.',
    '• /tangqua Chống Clone 4 lớp: trần phẳng 10k/ngày, 50k/tuần, 15k/cặp/tuần, thuế 15%, khóa 24h, Lv>=30+Discord>=30d+Bot>=14d+active<=7d; tự đóng băng clone (>=70đ).',
    '• Gỡ /dothach, /blackjack, /slots, /crash (giữ /coinflip); /thaplinhhuong gộp vào /gieoque, /divorce gộp 2 bước vào /marry.',
  ].join('\n'),

  roles: [
    '[65 ROLE QUYỀN NĂNG, BUFF MỚI & CHIẾT HẠN 2:1] (/roles, /roll loai:role, /shop, /shop_dacbiet, /use):',
    '• 65 Role (0 role 0% buff): 5 Chí Tôn (0.03% cố định, bỏ mốc 7d: 45% 30d/30% 60d/20% 90d/5% VV), 8 Thần Thoại (0.57%), 12 Tiên (14%), 16 Linh (25%), 24 Phàm (60.4% & bán lẻ /shop).',
    '• Buff thực chiến v2.5: EXP, Daily LT, farmLtPct (trần +75%; /exchange gói LT phẳng 500 LT), quanliLtPct (trần +60%), explorerLtPct (trần +60%), Chiến Lực Pet (+42%), giảm Shop -25% & /roll -20%; trần cộng dồn thời hạn Role 365 ngày (dư tự rã LT).',
    '• Hub /roles (1–5 Slot): Đeo/Tháo nhanh & Chiết Hạn Đổi Role Cùng Cấp 2:1 (từ 14 ngày trở lên, không áp dụng Vĩnh Viễn, tính chuẩn theo giờ, Chuyển hẳn 100% tự đổi ô Discord).',
    '• Hộp Role Chí Tôn 30 Ngày (120 TT, 1/tuần, chặn nếu đủ 5/5 VV) mua tại /shop_dacbiet mở bằng /use.',
  ].join('\n'),

  signature_phap_tuong: [
    '[ĐÀI QUAY TRẤN PA B2 R1–R5, HUYẾT VỰC VAMPIRE & PHÁP TƯỚNG] (/quaytran, /phaptuong, /autoroll):',
    '• /quaytran Bể Tổng Roll (881 món): 219 Cứu Cực (73 Pet HN gồm 5 Vampire + 15 Huyết Vực; 0.0065% miễn Luck, Hard Pity 9.580, 4:1:0 R1–R5) + 50% Pháp Bảo (391) + 50% Lãnh Địa (271). Giá PA B2: 3 TT=15 Vé (không giới hạn ngày), 225 LT/Vé, 10x=9 Vé/2.000 LT, Gói 15 Vé=3.375 LT (mua LT tối đa 15 Vé/ngày); /autoroll loai:signature (+10% LT=2.200 LT, 0% nếu dùng Vé).',
    '• Luật 6-Cứu-Cực Vampire: 100% Huyết Vực + 70% Pháp Bảo Cứu Cực (0% Set PB). Thiên Thần khác chủ 1.14x & Set 2/3. Dạng 2 (80 TT+80k LT) & Dạng 3 (160 TT+180k LT).',
    '• /phaptuong: 30 nhánh (100%→200%), Thái Sơ 3/3 (300%→400%); 7 bậc Linh Nguyên (khóa ghép HN).',
  ].join('\n'),

  v31_santhu_pab2: [
    '[VER 3.1: /SANTHU 24/7, SOFT-DECAY, C1 SILKY VELVET & LỆNH GỘP TIER-1]:',
    '• /santhu 24/7: 10 Khu Nguyên Tố (tách Hư Không & Hỗn Độn) × 3 Tầng (100/130/150 LT nền), Địa Mạch 4h (+25% Ma Hồn Tinh). Soft-Decay 100/60/30/15% sàn vĩnh viễn (trận 1..20/21..50/51..100/101+, 0% Role %LT, reset UTC+7).',
    '• Đồ Giám Ma Thú (+1%→+15% PvE, 0% PvP), Alpha Đột Kích mỗi 12–15 trận (Phá Chiêu/Phản Kích/Né Tránh: 1.5x LT + 2x MHT; Hương Dụ 1.500 LT rút còn 6–8 trận & trần Bond +25→+40/ngày), Lò Hồn Tinh (cấm Linh Nguyên HN), Truy Nã 3.500/7.500 LT (<=3/d).',
    '• Màu C1 Silky Velvet + HP /battle Phương án A + 74/74 Nền HN. Lệnh Tier-1 (71/100): /giveaway, /music, /sticky, /farm (autofarm), /roll (autosell), /profile (rank), /exchange (doiqua); giữ /qr, /play, /giveaway_create.',
  ].join('\n'),

  dongphu_thutrieu: [
    '[ĐỘNG PHỦ & 4 MINIGAME] (/dongphu, /thutrieu, /shop potions, /use):',
    '• /dongphu v2.7: 8 phòng song song (22k LT/7d, max 28d; đổi phòng 4k LT giữ hạn). Treo Voice tích Tụ Bảo Bồn (trần 16k LT & 30 đặc sản, ân hạn 15p); tách cứng Pet đi /explorer.',
    '• Trọc Khí (3h–12h theo Pet rảnh; rời Voice -20%/h): chạm 100% nổ Tẩu Hỏa (-25% két LT, -15% Luck 2h, khóa 30p, +25% Khó Chịu Pet rảnh). Cộng hưởng: Hợp Hệ (+10% LT, -15% Trọc), Đồng Đạo (+3..+12% LT), Truyền Công (-10% Trọc, +50 LT), Linh Triều 1.25x, Sổ Ấu Linh +5% LT.',
    '• /shop Tab 8 Linh Dược (3 bình Luck + 6 bình /use): Thanh Tâm 450, Tịnh Thế 950, Định Thần 2.200, Quy Nguyên 850, Hộ Mạch 1.400, Tụ Linh 1.100.',
    '• /thutrieu (10 lượt/d, CD 90p, thắng -18% Trọc +10% LT 2h; tính quest Minigame): Wave 320–600 LT + BXH; Ấp Đản 5đ nở 16 Ấu Linh (+5% LT); Vân Du 3 bước; Hộ Đạo 25p.',
  ].join('\n'),

  uocnguyen: [
    '[LINH THỤ ƯỚC NGUYỆN & THẢ HOA ĐĂNG] (/uocnguyen — 0% PvP):',
    '• 3 Nấc Dâng Lễ hàng ngày (trần 46.000 LT/ngày, reset 00:00 UTC+7): Treo Dải Lụa (2.000 LT hoặc Phiếu Miễn Phí, 5/d: +1 Phúc Duyên, +6 Thiện Cảm, +1đ Cây); Thả Hoa Đăng (6.000 LT, 3/d: +3đ, Phúc Lợi 3h); Đèn Thiên Hà (18.000 LT, 1/d: 3 gói quà, Phúc Lợi 6h chọn 1 hoặc Toàn Diện 4, +10đ, Bảng Công Đức).',
    '• 4 Phúc Lợi (max 12h): +10% EXP Chat/Voice, -12% thời gian /explorer, +12% cá Hiếm/Thần Thoại, xả -18% & -12% tốc Trọc Khí. Cây Server 50/50 bật Mưa Hoa Tiên Giới 2h (+12% EXP, -15% Trọc Khí) + [Hái Lộc Linh Thụ] (1/ngày).',
    '• Quầy Phúc Duyên: 3 Danh hiệu (25/60/120đ), Đạo Cảnh (90đ), Khung Hoa Đăng (140đ • +12% EXP & LT), 5 vật phẩm tiện ích 1/tuần.',
  ].join('\n'),

  v28_van_gioi_chinh_do: [
    '[VẠN GIỚI CHINH ĐỒ — WEB] (/chinhdo & https://realm.thodong.com):',
    '• Map lục giác 900×900 (20 Vùng, Lõi Cấm Base 250×250, cách >=12 ô; LEGACY độc lập TUF). 4 Chặng (3 ngày/chặng): C1 Lv.1–3, C2 Lv.4–5/Tiền Đồn/Cổ Tháp Mê Cung, C3 Lv.6–7/PvP, C4 Lv.8/Thiên Đô. Tân thủ Khiên 5d + 10k TL. Radar Thành Chính 120–144 ô, Tiền Đồn 24–36 ô (DM 2p đang tắt).',
    '• Stack công trình & Gỡ/Xây Lại 4 ô (-TL, không hoàn cũ): Lò Tinh Luyện + Công Phường stack chung -10%/cấp (trần -50% @5); Kho Hầm Băng Thành Chính KHÔNG stack (1 cái -50%), Tiền Đồn stack -10%/cấp (trần -50% @5); Y Quán stack thủ PvP +5%/cấp (trần +25% → 75%, chữa 12 TL/lính); Bến Sông/Giáo Trường chỉ cần 1.',
    '• 5 Pet Sinh Tử giữ 100% Cứu Cực & Ví Bé; Cổ Tháp Mê Cung 0% chết thật (Rương 7d). Tiền Đồn 3 nhánh + Auto-Convoy (sàn 25%). Nạp 10k LT=2k TL (2k/d, 10k/w); Cầu Đổi 60k–225k/w (Sàn 70%); PvP đốt 60%.',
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

export const SLICE_MATCH_RULES = Object.freeze({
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
    { kw: '195', w: 3 },
    { kw: '550', w: 3 },
    { kw: '1050', w: 3 },
    { kw: '11.5k', w: 4 },
    { kw: '11500', w: 4 },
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
    { kw: 'bi canh', w: 4 },
    { kw: 'dungeon', w: 4 },
    { kw: 'daily', w: 4 },
    { kw: 'roll', w: 4 },
    { kw: 'autoroll', w: 6 },
    { kw: 'gacha', w: 4 },
    { kw: 'pity', w: 4 },
    { kw: 'thuongtra', w: 4 },
    { kw: 'thuong tra', w: 4 },
    { kw: 'gieoque', w: 5 },
    { kw: 'thap linh huong', w: 5 },
    { kw: 'marry', w: 4 },
    { kw: 'ly hon', w: 5 },
    { kw: 'tangqua', w: 6 },
    { kw: 'tang qua', w: 5 },
    { kw: 'chong clone', w: 6 },
    { kw: 'clone', w: 5 },
    { kw: 'coinflip', w: 5 },
    { kw: 'shop', w: 3 },
    { kw: 'bet', w: 3 },
    { kw: 'ca cuoc', w: 4 },
    { kw: '/use', w: 4 },
    { kw: 'reset', w: 2 },
    { kw: 'khong dung duoc', w: 4 },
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
    { kw: 'truytinh', w: 7 },
    { kw: 'truy tinh', w: 7 },
    { kw: 'quan tinh', w: 6 },
    { kw: 'batdiep', w: 7 },
    { kw: 'bat diep', w: 7 },
    { kw: 'bach hoa', w: 6 },
    { kw: 'thuongdoan', w: 7 },
    { kw: 'thuong doan', w: 7 },
    { kw: 'tien chu', w: 6 },
    { kw: 'tulong', w: 7 },
    { kw: 'tu long', w: 7 },
    { kw: 'long mach tu linh', w: 7 },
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
    { kw: 'angel', w: 6 },
    { kw: 'thien than', w: 6 },
    { kw: 'thien su van tuong', w: 6 },
    { kw: 'r5', w: 4 },
    { kw: 'vampire', w: 7 },
    { kw: 'huyet toc', w: 7 },
    { kw: 'huyet vuc', w: 7 },
    { kw: 'nu so', w: 6 },
    { kw: '6-cuu-cuc', w: 7 },
    { kw: '6 cuu cuc', w: 7 },
    { kw: 'cuu cuc lanh dia', w: 7 },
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
  uocnguyen: [
    { kw: 'uocnguyen', w: 7 },
    { kw: 'uoc nguyen', w: 7 },
    { kw: 'linh thu uoc nguyen', w: 7 },
    { kw: 'tha hoa dang', w: 7 },
    { kw: 'hoa dang', w: 6 },
    { kw: 'dai lua', w: 6 },
    { kw: 'cau phuc', w: 6 },
    { kw: 'den thien ha', w: 7 },
    { kw: 'phuc duyen', w: 7 },
    { kw: 'mua hoa tien gioi', w: 7 },
    { kw: 'hai loc linh thu', w: 7 },
    { kw: 'bang cong duc', w: 6 },
    { kw: 'huong hoa tinh tam', w: 6 },
    { kw: 'thuan phong tam bao', w: 6 },
    { kw: 'ngu thuy dong dieu', w: 6 },
    { kw: 'thanh khi duong than', w: 6 },
  ],
  v30_economy_meta: [
    { kw: '3.0', w: 7 },
    { kw: 'v3.0', w: 8 },
    { kw: 'ver 3.0', w: 8 },
    { kw: 'truytinh', w: 8 },
    { kw: 'truy tinh', w: 8 },
    { kw: 'quan tinh', w: 7 },
    { kw: 'batdiep', w: 8 },
    { kw: 'bat diep', w: 8 },
    { kw: 'bach hoa', w: 7 },
    { kw: 'thuongdoan', w: 8 },
    { kw: 'thuong doan', w: 8 },
    { kw: 'tien chu', w: 7 },
    { kw: 'tulong', w: 8 },
    { kw: 'tu long', w: 8 },
    { kw: 'long mach', w: 7 },
    { kw: 'dia mach', w: 7 },
    { kw: 'ecp', w: 8 },
    { kw: 'meta', w: 7 },
    { kw: 'tier list', w: 7 },
    { kw: 'top 1', w: 6 },
    { kw: 'top 5', w: 6 },
    { kw: 'so nguyen', w: 7 },
    { kw: 'vampire', w: 8 },
    { kw: 'huyet toc', w: 8 },
    { kw: 'huyet vuc', w: 8 },
    { kw: 'nu so', w: 7 },
    { kw: 'mode shock', w: 7 },
    { kw: '60 hiep', w: 8 },
    { kw: 'hiep 51', w: 7 },
    { kw: 'chong cau gio', w: 7 },
    { kw: 'chien hon chan than', w: 7 },
    { kw: 'qua 3.0', w: 7 },
    { kw: 'gen-2', w: 6 },
    { kw: 'gen 2', w: 6 },
  ],
  v31_santhu_pab2: [
    { kw: '3.1', w: 8 },
    { kw: 'v3.1', w: 9 },
    { kw: 'ver 3.1', w: 9 },
    { kw: 'santhu', w: 9 },
    { kw: 'san thu', w: 9 },
    { kw: 'ma hon tinh', w: 8 },
    { kw: 'do giam ma thu', w: 8 },
    { kw: 'alpha dot kich', w: 8 },
    { kw: 'pha chieu', w: 6 },
    { kw: 'lo hon tinh', w: 8 },
    { kw: 'huong du', w: 7 },
    { kw: 'truy na', w: 7 },
    { kw: 'soft decay', w: 7 },
    { kw: 'soft-decay', w: 7 },
    { kw: 'pa b2', w: 8 },
    { kw: '225 lt', w: 7 },
    { kw: '2000 lt', w: 6 },
    { kw: '3375 lt', w: 7 },
    { kw: '15 ve/ngay', w: 8 },
    { kw: 'silky velvet', w: 7 },
    { kw: 'phuong an a', w: 6 },
    { kw: 'tier 1', w: 6 },
    { kw: 'tier-1', w: 6 },
    { kw: 'gop lenh', w: 7 },
    { kw: 'nen hon nguyen', w: 6 },
  ],
  v28_van_gioi_chinh_do: [
    { kw: 'van gioi chinh do', w: 8 },
    { kw: 'van gioi', w: 6 },
    { kw: 'chinhdo', w: 8 },
    { kw: 'realm.thodong.com', w: 8 },
    { kw: 'tri linh', w: 7 },
    { kw: 'co thap me cung', w: 8 },
    { kw: 'me cung', w: 6 },
    { kw: 'me cung slime', w: 7 },
    { kw: 'linh hoan hoi sinh', w: 7 },
    { kw: 'vong tay hoi sinh', w: 7 },
    { kw: 'auto-retreat', w: 6 },
    { kw: 'quan dao', w: 6 },
    { kw: 'van gioi thien do', w: 7 },
    { kw: 'cam base', w: 6 },
    { kw: 'no-base core', w: 6 },
    { kw: 'linh chu', w: 6 },
    { kw: 'thanh chinh', w: 6 },
    { kw: 'sinh tu that', w: 6 },
    { kw: 'nap tri linh', w: 7 },
    { kw: 'von khai quoc', w: 7 },
    { kw: 'tien don', w: 7 },
    { kw: 'outpost', w: 7 },
    { kw: 'auto-convoy', w: 6 },
    { kw: 'supply convoy', w: 6 },
    { kw: 'lo tinh luyen', w: 7 },
    { kw: 'kho ham bang', w: 7 },
    { kw: 'y quan', w: 7 },
    { kw: 'cong don', w: 5 },
    { kw: 'stack', w: 5 },
    { kw: 'go cong trinh', w: 7 },
    { kw: 'xay lai', w: 5 },
  ],
});

/**
 * Mini-RAG selector: mặc định trích xuất 1-3 mảnh liên quan nhất (~400-1.800 ký tự),
 * và ở chế độ ngữ cảnh rộng 30k (`maxChars = 2900, maxSlices = 3, alwaysIncludeCore = true`)
 * nạp gọn tổng quan Ver 3.0 + chi tiết các hệ thống liên quan để giữ độ trễ tối ưu.
 */
export function selectRelevantKnowledgeSlices(
  message,
  { maxChars = 1800, maxSlices = 3, alwaysIncludeCore = false } = {},
) {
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
    if (score > 0 && AI_KNOWLEDGE_SLICES[key]) {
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

  if (
    alwaysIncludeCore
    && !selectedKeys.includes('core')
    && selectedKeys.length < maxSlices
    && AI_KNOWLEDGE_SLICES.core
  ) {
    const sepLen = selectedSlices.length > 0 ? 2 : 0;
    if (totalLen + sepLen + AI_KNOWLEDGE_SLICES.core.length <= maxChars) {
      selectedKeys.push('core');
      selectedSlices.push(AI_KNOWLEDGE_SLICES.core);
      totalLen += sepLen + AI_KNOWLEDGE_SLICES.core.length;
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
