/**
 * scripts/wiki_v2_3b/faq_progression_economy.mjs
 * 35 câu hỏi thường gặp (FAQ) cho người mới & người chơi SuMi Wiki Ver 2.3B:
 * - 5 nhóm: newbie_wiki (4), quests_nhiemvu (7), fishing_pond (9), evolution_stones (7), quanli_street (8)
 * - Schema thống nhất: id, category, category_label, question, answer (<= 55 từ), bullets, commands, keywords, featured, priority.
 * - Tuyệt đối không dùng emoji Unicode, không từ khóa dev nội bộ, không chuỗi legacy/cấm.
 */

export const FAQ_PROGRESSION_ECONOMY = [
  // =========================================================================
  // 1. newbie_wiki (4 FAQs)
  // =========================================================================
  {
    id: 'faq_start_day1',
    category: 'newbie_wiki',
    category_label: 'Tân Thủ & Web Wiki',
    question: 'Mới vào server bắt đầu chơi thế nào và làm sao tạo hồ sơ Lv.1?',
    answer:
      'Chỉ cần nhắn tin hoặc vào kênh Voice lần đầu là hệ thống tự tạo hồ sơ Lv.1 và tặng Pet Hóa Thạch Nham Nham Thú. Sau đó gõ /daily nhận Linh Thạch, /updates nhận quà mở bản và /roll để tìm Pet cùng trang bị.',
    bullets: [
      'Dùng /profile hoặc /inv xem chỉ số, lắp Bộ 1/2/3 và quản lý túi đồ.',
      'Từ Lv.5 mở Phố Thương Mại /quanli và từ Lv.10 mở Hồ Nuôi Cá /cauca.',
    ],
    commands: ['/daily', '/updates', '/roll', '/profile', '/inv'],
    keywords: ['tân thủ', 'tan thu', 'bắt đầu', 'bat dau', 'hồ sơ', 'lv1', 'newbie', 'nhập môn'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_updates_gate',
    category: 'newbie_wiki',
    category_label: 'Tân Thủ & Web Wiki',
    question: 'Tại sao gõ lệnh cứ bắt Xác Nhận /updates và quà v2.7 gồm những gì?',
    answer:
      'Đây là cổng xác nhận nhật ký phiên bản mới trước khi chơi. Gõ /updates rồi bấm nút Xác Nhận ở trang cuối để mở khóa toàn bộ lệnh; tài khoản Lv.15+, Discord >= 30 ngày & hoạt động <= 14 ngày nhận +2x Dải Lụa Cầu Phúc Miễn Phí.',
    bullets: [
      'Mỗi tài khoản chỉ cần xác nhận một lần cho mỗi phiên bản cập nhật mới (0 LT trực tiếp).',
      'Tài khoản chưa đủ điều kiện nhận quà vẫn được mở khóa toàn bộ lệnh gameplay bình thường.',
    ],
    commands: ['/updates', '/uocnguyen'],
    keywords: ['updates', 'xác nhận', 'xac nhan', 'quà v2.7', 'khóa lệnh', 'cập nhật', 'dải lụa'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_me_oauth',
    category: 'newbie_wiki',
    category_label: 'Tân Thủ & Web Wiki',
    question: 'Trang Tiên Phủ /me/ trên Web Wiki dùng để làm gì, có trừ tiền hay thay đổi đồ không?',
    answer:
      'Trang /me/ đăng nhập Discord OAuth2 ở chế độ Chỉ Đọc (Read-Only) 100%, tuyệt đối không trừ tiền hay chỉnh sửa kho. Bạn dùng để xem tiến độ Nông Trại, Luyện Đan, Hồ Cá, /quanli, /tournament, % Đồ Giám và Cố Vấn leo Tháp.',
    bullets: [
      'Hoàn toàn an toàn, chỉ hiển thị dữ liệu hồ sơ của chính bạn sau khi đăng nhập.',
      'Hỗ trợ soi nhanh khắc hệ Boss Tháp Đơn và các món Codex còn thiếu.',
    ],
    commands: ['/wiki'],
    keywords: ['tiên phủ', 'tien phu', 'web wiki', 'oauth', 'chỉ đọc', 'an toàn', 'cố vấn', '/me'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_level_roles',
    category: 'newbie_wiki',
    category_label: 'Tân Thủ & Web Wiki',
    question: '8 mốc Level (5..100) và 65 Role Quyền Năng (5 Chí Tôn, Chiết Hạn 2:1) hoạt động ra sao?',
    answer:
      'Đạt Lv.5–100 mở 8 Level Role (đỉnh Lv.100 Hỗn Độn Chúa Tể +50% EXP/Daily, +20% Pet) và mở 1–5 Slot đeo trong 65 Role Quyền Năng (5 Chí Tôn 0.03%, 8 Thần Thoại, 12 Tiên, 16 Linh, 24 Phàm /shop). Dùng /roles Đeo/Tháo và Chiết Hạn 2:1.',
    bullets: [
      'Trần buff kinh tế Role Ver 2.5: Farm +75%, /quanli +60%, /explorer +60%; trần tích lũy 365 ngày/Role (dư tự rã LT); /exchange gói LT phẳng 500 LT.',
      'Chiết Hạn 2:1 tại /roles yêu cầu Role nguồn >=14 ngày (không Vĩnh Viễn); Hộp Role Chí Tôn 30 Ngày bán 120 TT (1/tuần) ở /shop_dacbiet.',
    ],
    commands: ['/roles', '/rank', '/shop_dacbiet', '/use'],
    keywords: ['mốc level', 'moc level', 'cảnh giới', 'canh gioi', 'hỗn độn chúa tể', 'quyền role', 'lv100', '65 role', 'chí tôn', 'chi ton', 'chiết hạn', 'chiet han', '2:1', 'hộp role', 'hop role', 'đổi role', 'doi role', '120 tt'],
    featured: false,
    priority: 100,
  },

  // =========================================================================
  // 2. quests_nhiemvu (7 FAQs)
  // =========================================================================
  {
    id: 'faq_commercial_quest',
    category: 'quests_nhiemvu',
    category_label: 'Nhiệm Vụ /nhiemvu',
    question: 'Nhiệm vụ "Hoạt động thương mại /quanli" trong /nhiemvu là gì và tính qua 5 thao tác nào?',
    answer:
      'Đây là nhiệm vụ quản lý phố quán trong /nhiemvu (Ngày & Hợp Đồng Tuần). Mỗi lần thực hiện thành công 1 trong 5 thao tác tại /quanli đều cộng +1 tiến độ: Thu tiền quán, Ca Trực Vàng, Tiếp tế 24h, Bảo dưỡng quán và Nạp Ví Bé.',
    bullets: [
      'Bật Tự Động Cấp Tiêu Vặt khi qua ngày mới cũng được tính cộng tiến độ.',
      'Thao tác phải hoàn tất thành công trong /quanli mới được ghi nhận.',
    ],
    commands: ['/nhiemvu', '/quanli'],
    keywords: ['hoạt động thương mại', 'hoat dong thuong mai', 'quanli', 'nhiemvu', 'thu tiền', 'ca trực vàng', 'tiếp tế', 'bảo dưỡng', 'ví bé'],
    featured: true,
    priority: 4,
  },
  {
    id: 'faq_quest_wins_battle',
    category: 'quests_nhiemvu',
    category_label: 'Nhiệm Vụ /nhiemvu',
    question: 'Nhiệm vụ "Thắng hoặc Tham gia trận Battle / Tháp" tính những chế độ nào?',
    answer:
      'Nhiệm vụ ngày và Hợp Đồng Tuần này chỉ tính các trận đấu 1v1 từ /battle và leo Tháp Thí Luyện Đơn trong /nhiemvu. Tam Thú 3v3, /dungeon, /tournament, /bet, /linhmach, Hải Vương /cauca và /testbuild không cộng vào tiến độ này.',
    bullets: [
      'Mẹo nhanh: đánh /battle PvE tự do hoặc leo Tháp Đơn tại /nhiemvu để hoàn thành gọn.',
    ],
    commands: ['/nhiemvu', '/battle'],
    keywords: ['nhiệm vụ', 'nhiem vu', 'battle', 'tháp đơn', 'thap don', 'tam thú', 'dungeon', 'tournament'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_quest_minigame_shop',
    category: 'quests_nhiemvu',
    category_label: 'Nhiệm Vụ /nhiemvu',
    question: 'Nhiệm vụ "Chơi 2 ván Minigame" và "Mua 1 vật phẩm /shop" tính những lệnh nào?',
    answer:
      'Nhiệm vụ Minigame tính khi chơi /coinflip, /bet hoặc các chế độ tại /thutrieu. Nhiệm vụ Mua vật phẩm tính khi mua đồ tại /shop hoặc mục Shop Ngày trong /shop, không tính /shop_dacbiet hay mua mồi câu cá trong /cauca.',
    bullets: [
      'Mẹo tiết kiệm: mua 1 túi Cám Linh Thảo 195 LT ở /shop hoặc chơi /thutrieu là xong ngay.',
    ],
    commands: ['/nhiemvu', '/shop', '/coinflip', '/bet', '/thutrieu'],
    keywords: ['minigame', 'coinflip', 'bet', 'thutrieu', 'shop', 'shop ngày'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_quest_craft',
    category: 'quests_nhiemvu',
    category_label: 'Nhiệm Vụ /nhiemvu',
    question: 'Nhiệm vụ "/enchant hoặc /dismantle" có tính khi Khắc Ấn xịt hay Luyện Đan không?',
    answer:
      'Có! Tiến độ tính cả khi /enchant thành công hoặc xịt, phân rã đồ/Pet qua /dismantle, phân rã tại /linhvuc, thu đan /luyendan và rèn Độc Nhất Tab 5 /tienhoa. Ghép đá Tab 4 /tienhoa và nâng cấp /upgrade không được tính.',
    bullets: [
      'Khắc Ấn xịt vẫn cộng đủ 1 lượt, nên bạn không lo bị kẹt nhiệm vụ ngày.',
    ],
    commands: ['/nhiemvu', '/enchant', '/dismantle', '/luyendan', '/linhvuc', '/tienhoa'],
    keywords: ['enchant', 'dismantle', 'khắc ấn', 'khac an', 'luyện đan', 'phân rã', 'tienhoa'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_quest_weekly_6',
    category: 'quests_nhiemvu',
    category_label: 'Nhiệm Vụ /nhiemvu',
    question: 'Làm sao hoàn thành nhanh Hợp Đồng Tuần "6 lượt Bí Cảnh hoặc Thám Hiểm"?',
    answer:
      'Nhanh nhất là đi /explorer vì Xuất Phát cộng +1 và Nhận Quà cộng +1, chỉ cần 3 chuyến là đủ 6/6. Còn /dungeon tính khi phá đảo Tầng 12, tử trận, hoặc rút lui lúc đã đạt Tầng 3+ hay hạ ít nhất 1 Tinh Anh.',
    bullets: [
      'Thoát sớm /dungeon trước Tầng 3 khi chưa hạ Tinh Anh nào sẽ không tính lượt.',
    ],
    commands: ['/nhiemvu', '/explorer', '/dungeon'],
    keywords: ['hợp đồng tuần', 'hop dong tuan', 'explorer', 'dungeon', 'bí cảnh', 'thám hiểm', '6 lượt'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_quest_exp',
    category: 'quests_nhiemvu',
    category_label: 'Nhiệm Vụ /nhiemvu',
    question: 'Nhiệm vụ "Tích lũy EXP" có phải chỉ treo Chat hoặc Voice mới tăng không?',
    answer:
      'Không chỉ có Chat và Voice! Ngoài nhắn tin và treo Voice, mọi lượng EXP bạn nhận được từ làm việc /job và thu hoạch đan dược tại /luyendan cũng cộng trực tiếp vào tiến độ nhiệm vụ Tích lũy EXP ngày và tuần.',
    bullets: [
      'Kết hợp /job và thu đan /luyendan giúp chạm mốc EXP tuần 10.000 rất nhanh.',
    ],
    commands: ['/nhiemvu', '/job', '/luyendan'],
    keywords: ['tích lũy exp', 'tich luy exp', 'chat', 'voice', 'job', 'luyendan', '10000 exp'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_quest_rewards',
    category: 'quests_nhiemvu',
    category_label: 'Nhiệm Vụ /nhiemvu',
    question: 'Thưởng khi hoàn tất đủ 7/7 Nhiệm Vụ Ngày và 5/5 Hợp Đồng Tuần gồm những gì?',
    answer:
      'Đủ 7/7 Nhiệm Vụ Ngày thưởng +170 LT, 1 Vé Pháp Bảo, 1 Đá Sao, 1 Đá Khắc Ấn và +3 Thiện Cảm Pet. Đủ 5/5 Hợp Đồng Tuần thưởng +900 LT, 6 Đá Khắc Ấn và chắc chắn 100% nhận 1 Thẻ Reset Chéo.',
    bullets: [
      'Nhớ bấm nút Nhận Thưởng trong /nhiemvu trước 00:00 UTC+7 mỗi ngày.',
    ],
    commands: ['/nhiemvu'],
    keywords: ['thưởng ngày', 'thuong ngay', 'hợp đồng', 'thẻ reset', '7/7', '5/5', 'nhiemvu'],
    featured: false,
    priority: 100,
  },

  // =========================================================================
  // 3. fishing_pond (9 FAQs)
  // =========================================================================
  {
    id: 'faq_rod_upgrade',
    category: 'fishing_pond',
    category_label: 'Câu Cá & Hồ Cá /cauca',
    question: 'Nâng cần câu ở đâu và tốn bao nhiêu Ngư Phù từ Bậc 1 lên Bậc 6?',
    answer:
      'Gõ /cauca, mở menu chọn dòng thứ 2 rồi chọn dòng đầu "Ngư Cụ Các: Rèn Nâng Cấp Cần Câu". Giá nâng từng bậc: 120 -> 320 -> 700 -> 1.400 -> 2.600 Ngư Phù kèm 6 Vảy Hải Vương ở Bậc 6 (tổng 5.140 NP + 6 Vảy).',
    bullets: [
      'Cần bậc cao tăng cân nặng cá, tỉ lệ cá hiếm, lực đánh Hải Vương và mở Hồ III–VII.',
    ],
    commands: ['/cauca'],
    keywords: ['nâng cần câu', 'nang can cau', 'cần câu', 'can cau', 'ngư phù', 'ngu phu', 'vảy boss', 'bậc 6', 'cauca'],
    featured: true,
    priority: 1,
  },
  {
    id: 'faq_farm_np_scales',
    category: 'fishing_pond',
    category_label: 'Câu Cá & Hồ Cá /cauca',
    question: 'Cách cày Ngư Phù và Vảy Hải Vương nhanh nhất trong /cauca là gì?',
    answer:
      'Cày Ngư Phù nhanh bằng cách bán cá nuôi qua /exchange fish (tối đa 120 NP/ngày), câu vượt trần 800 LT ở /cauca kèm 2 Ngư Lung 6h và hạ Boss (+35..130 NP). Săn Vảy nên mua 2 Mồi Huyết Long/ngày đẩy 25–35% gặp Boss Hồ II–VII.',
    bullets: [
      'Ver 2.5: đổi 3 mồi đặc biệt bằng Linh Quả tại /exchange (8/12/25 Linh Quả, chung trần 2/ngày Huyết Long); hết mồi /cauca tự đổi Linh Quả bảo vệ Ngư Phù & không tụt mồi thường.',
      'Thắng Hải Vương rớt 1–4 Vảy Hải Vương; thua vẫn an toàn 100%, không mất đồ.',
    ],
    commands: ['/cauca', '/exchange'],
    keywords: ['ngư phù', 'ngu phu', 'vảy hải vương', 'vay hai vuong', 'huyết long', 'ngư lung', 'boss cá'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_fishing_rhythm',
    category: 'fishing_pond',
    category_label: 'Câu Cá & Hồ Cá /cauca',
    question: 'Cơ chế 2 bước đọc phao /cauca và khung giờ Triều Cường (11h, 17h, 21h) hoạt động ra sao?',
    answer:
      'Sau khi quăng cần, đọc tín hiệu mặt nước để bấm Giật Mạnh, Thả Dây hoặc Thu Đều (chọn chuẩn +15–25% cân nặng, Pet Chính có tỉ lệ cứu cá sẩy). Triều Cường 11h, 17h, 21h UTC+7 cộng +15% kg và x1.5 tỉ lệ gặp Hải Vương.',
    bullets: [
      'Cảnh giác động tác giả của cá lớn ở bước đọc phao để tránh bấm lệch nhịp.',
    ],
    commands: ['/cauca'],
    keywords: ['đọc phao', 'doc phao', 'triều cường', 'trieu cuong', 'giật mạnh', 'thả dây', 'thu đều', 'cauca'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_pond_unlock',
    category: 'fishing_pond',
    category_label: 'Câu Cá & Hồ Cá /cauca',
    question: 'Làm sao mở đủ 8 Ô Hồ Nuôi Cá Linh Ngư Trì?',
    answer:
      'Đạt Lv.10+ và từng câu đủ 5 con cá là mở miễn phí ngay Ô #1 và Ô #2. Các Ô #3 đến #8 mở dần từ Lv.20 đến Lv.95 với tổng chi phí 116.000 LT, 1.150 Ngư Phù và 6 Vảy Hải Vương.',
    bullets: [
      'Riêng Ô #7 (Lv.80) tốn 2 Vảy và Ô #8 (Lv.95) tốn 4 Vảy Hải Vương.',
    ],
    commands: ['/cauca'],
    keywords: ['hồ cá', 'ho ca', 'linh ngư trì', 'linh ngu tri', 'mở ô', 'mo o', '8 ô', 'vảy'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_pond_broodstock',
    category: 'fishing_pond',
    category_label: 'Câu Cá & Hồ Cá /cauca',
    question: 'Điều kiện thả cá giống vào Hồ Nuôi Cá là gì và Cá Hoàng Kim có bị thả nhầm không?',
    answer:
      'Mỗi ô cần đúng 2 con cá thường cùng loài làm bố mẹ, mỗi loài tối đa 1 ô và sinh tối đa 6 cá con/ô. Hệ thống khóa bảo vệ Cá Hoàng Kim và luôn chừa 1 con ở Bể Thủy Cung để bạn không thả nhầm.',
    bullets: [
      'Cá mới thả bắt đầu ở 40% Thích Nghi và tự hồi +30%/ngày lên 100% khi đủ cám.',
    ],
    commands: ['/cauca'],
    keywords: ['cá giống', 'ca giong', 'hoàng kim', 'thủy cung', 'thích nghi', 'thuần dưỡng', 'bố mẹ'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_pond_feeds',
    category: 'fishing_pond',
    category_label: 'Câu Cá & Hồ Cá /cauca',
    question: 'Ba loại cám cá (195 / 550 / 1.050 LT) khác nhau thế nào và sao cá Thần Thoại không ăn Cám Linh Thảo?',
    answer:
      'Mua tại /shop (+24h/túi, trữ tối đa 72h/ô, KHÔNG dùng /use). Cám Linh Thảo (195 LT) chỉ nuôi Phàm/Linh (1.0x) và Tiên (0.4x), không nuôi Thần Thoại/Vương Giả. Tiên Tảo (550 LT) nuôi mọi bậc (2–8% Ánh Kim); Long Tủy Hoàn (1.050 LT) đạt 1.4x và 18% Ánh Kim.',
    bullets: [
      'Cá Ánh Kim nở từ cám cao cấp bán nhân 1.5x giá tại /exchange fish.',
    ],
    commands: ['/shop', '/cauca', '/exchange'],
    keywords: ['cám cá', 'cam ca', 'linh thảo', 'tiên tảo', 'long tủy', 'ánh kim', '195', '550', '1050'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_pond_starve',
    category: 'fishing_pond',
    category_label: 'Câu Cá & Hồ Cá /cauca',
    question: 'Nuôi cá Linh Ngư Trì 8 ô, 3 loại cám, luật >48h bỏ đói và /exchange fish hoạt động thế nào?',
    answer:
      'Linh Ngư Trì (Lv.10+, 8 ô, 2 ô đầu miễn phí) dùng 3 loại cám 195/550/1.050 LT mua ở /shop (trữ 72h/ô). Hết cám >48h cá tụt -25%/ngày tới chết sạch (KHÔNG đóng băng Nghỉ Phép). Cá con bán qua /exchange fish trần 11.500 LT & 120 NP/ngày.',
    bullets: [
      'Cho ăn trực tiếp trong /cauca -> Hồ Nuôi Cá 8 Ô (KHÔNG dùng lệnh /use).',
      'Trần 11.500 LT của Hồ Cá tách biệt hoàn toàn với trần 800 LT Chợ Cá /cauca.',
    ],
    commands: ['/cauca', '/exchange', '/shop'],
    keywords: ['linh ngư trì', 'linh ngu tri', 'hồ nuôi cá', 'bỏ đói', 'bo doi', 'cá chết', '48h', 'nghỉ phép', 'exchange fish', '11500', '120 np', 'cám cá'],
    featured: true,
    priority: 5,
  },
  {
    id: 'faq_pond_exchange',
    category: 'fishing_pond',
    category_label: 'Câu Cá & Hồ Cá /cauca',
    question: 'Cá con thu hoạch bán ở đâu và trần /exchange fish mỗi ngày là bao nhiêu?',
    answer:
      'Sau khi thu hoạch cá con vào giỏ nuôi, bấm nút [Bán Cá (/exchange fish)] ngay trong Hồ Cá hoặc gõ /exchange hanh_dong:fish. Trần quy đổi mỗi ngày là 11.500 LT và 120 Ngư Phù; cá Ánh Kim nhân 1.5x giá bán.',
    bullets: [
      'Trần 11.500 LT của Hồ Cá tách biệt hoàn toàn với trần 800 LT Chợ Cá /cauca.',
    ],
    commands: ['/exchange', '/cauca'],
    keywords: ['bán cá', 'ban ca', 'exchange fish', 'trần ngày', '11500', '120 np', 'ánh kim', 'thu hoạch'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_pond_harvest_vs_clear',
    category: 'fishing_pond',
    category_label: 'Câu Cá & Hồ Cá /cauca',
    question: 'Thu Hoạch Cá Con khác gì với Xả Ô / Rút Giống trong Hồ Nuôi Cá?',
    answer:
      'Thu Hoạch Cá Con chỉ vớt số cá con đã nở vào giỏ thu hoạch để bán, giữ nguyên cặp cá bố mẹ, % Thích Nghi và lượng cám còn lại. Xả Ô / Rút Giống sẽ trả 2 cá giống về giỏ /cauca để đổi loài mới.',
    bullets: [
      'Xả Ô sẽ đặt lại % Thích Nghi về 40% khi bạn thả cặp cá giống mới.',
    ],
    commands: ['/cauca'],
    keywords: ['thu hoạch', 'thu hoach', 'xả ô', 'xa o', 'rút giống', 'cá con', 'đổi loài', 'linh ngư'],
    featured: false,
    priority: 100,
  },

  // =========================================================================
  // 4. evolution_stones (7 FAQs)
  // =========================================================================
  {
    id: 'faq_hon_nguyen_dao_tinh',
    category: 'evolution_stones',
    category_label: 'Tiến Hóa & Đá Quý',
    question: 'Cách kiếm Hồn Nguyên Đạo Tinh (đột phá Hồn Nguyên) ở những đâu?',
    answer:
      'Có 4 nguồn chính kiếm Hồn Nguyên Đạo Tinh: vượt mốc Tháp Đơn F500, F750, F1000; phá đảo Tam Thú 3v3 F300; diệt >=3 Tinh Anh tại /dungeon F12 (0.2%–0.5%, bảo hiểm cứng 36 lượt, tối đa 1/tuần); và mua /shop_dacbiet Chủ Nhật giá 280 TT.',
    bullets: [
      'Kệ /shop_dacbiet Chủ Nhật có hồi chiêu 14 ngày, yêu cầu Lv.80+ và >=1 Pet Chân Thần.',
    ],
    commands: ['/tienhoa', '/nhiemvu', '/dungeon', '/shop_dacbiet'],
    keywords: ['hồn nguyên đạo tinh', 'hon nguyen dao tinh', 'đạo tinh', 'dao tinh', 'tháp đơn', 'tam thú', 'dungeon', 'shop_dacbiet', '36 lượt'],
    featured: true,
    priority: 2,
  },
  {
    id: 'faq_hong_mong_tinh',
    category: 'evolution_stones',
    category_label: 'Tiến Hóa & Đá Quý',
    question: 'Cách kiếm Hồng Mông Tiến Hóa Tinh và Chân Thần Binh Tinh ở đâu?',
    answer:
      'Cả hai đều rèn tại Tab 4 /tienhoa từ 3 Mảnh + 1 Đồ/Vũ Khí Thần Thoại thường + 10.000/8.000 LT. Hồng Mông rơi thêm ở Tháp, Tam Thú, /pet Bậc 8–10, /shop_dacbiet (160 TT) — 0% tại /dungeon. Binh Tinh chỉ rèn từ Mảnh — 0% tại /explorer.',
    bullets: [
      'Mảnh Hỗn Độn rơi ở Tháp F100+, Tam Thú F50+, /explorer (0.5%), /tournament Ải 19–30, /shop_dacbiet (16 TT).',
      'Mảnh Chân Thần Binh Tinh rơi ở /dungeon Tầng 8–12, /tournament Ải 19–30, Tháp F510+, Tam Thú F100+, /shop_dacbiet (14 TT).',
    ],
    commands: ['/tienhoa', '/dungeon', '/explorer', '/tournament', '/shop_dacbiet'],
    keywords: ['hồng mông tiến hóa tinh', 'hong mong tien hoa tinh', 'chân thần binh tinh', 'chan than binh tinh', 'mảnh hỗn độn', 'mảnh binh tinh', 'tienhoa'],
    featured: true,
    priority: 3,
  },
  {
    id: 'faq_chan_than_binh_tinh',
    category: 'evolution_stones',
    category_label: 'Tiến Hóa & Đá Quý',
    question: 'Mảnh Chân Thần Binh Tinh săn nhanh nhất ở chế độ nào và /explorer có rớt không?',
    answer:
      'Mảnh Chân Thần Binh Tinh săn nhiều nhất tại /dungeon Tầng 8–12 (16–32% mỗi phòng, tỉ lệ cao ở Trùm F12), /tournament Ải 19–30, Tháp Đơn F510+, Tam Thú F100+ và /shop_dacbiet (14 TT, 5/tuần). /explorer có tỉ lệ 0% (KHÔNG rơi).',
    bullets: [
      'Gom 3 Mảnh + 1 Vũ Khí Thần Thoại thường + 8.000 LT vào Tab 4 /tienhoa để rèn 1 Chân Thần Binh Tinh.',
    ],
    commands: ['/dungeon', '/tournament', '/tienhoa', '/shop_dacbiet'],
    keywords: ['mảnh chân thần binh tinh', 'manh chan than binh tinh', 'binh tinh', 'vũ khí chân thần', 'dungeon', '0% explorer'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_tay_tran_card',
    category: 'evolution_stones',
    category_label: 'Tiến Hóa & Đá Quý',
    question: 'Kiếm Thẻ Tẩy Trần Dung Luyện (xóa hồi chiêu 14 ngày lò Độc Nhất) ở đâu?',
    answer:
      'Mua Thẻ Tẩy Trần Dung Luyện tại /shop giá 95.000 LT (tối đa 1 thẻ/tuần, túi 5), hoặc săn tại Tháp Đơn (chắc chắn ở F650 & F900, 0.8% Boss F510+), Tam Thú F200+ (0.8%), Hải Vương /cauca (0.6%) và /tournament Ải 25–30 (0.4–1.0%).',
    bullets: [
      'Thẻ xóa ngay hồi chiêu 14 ngày của Lò Dung Luyện Độc Nhất tại Tab 5 /tienhoa.',
    ],
    commands: ['/shop', '/tienhoa', '/use'],
    keywords: ['tẩy trần', 'tay tran', 'dung luyện', 'hồi chiêu 14 ngày', 'độc nhất', 'unique_forge_reset_card'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_tienhoa_fail',
    category: 'evolution_stones',
    category_label: 'Tiến Hóa & Đá Quý',
    question: 'Tiến hóa Chân Thần hoặc Đột Phá Hồn Nguyên bị xịt có bị mất Đá Quý không?',
    answer:
      'KHÔNG mất đá! Khi tiến hóa Pet Chân Thần (5.000–30.000 LT) hoặc đột phá Hồn Nguyên (+60.000 LT) thất bại, bạn chỉ mất số Linh Thạch phí rèn, còn toàn bộ Hồng Mông Tiến Hóa Tinh và Hồn Nguyên Đạo Tinh được giữ nguyên 100%.',
    bullets: [
      'Ở Tab 1 /tienhoa, bạn có thể chọn mức phí 30.000 LT để đạt tỉ lệ thành công 100%.',
    ],
    commands: ['/tienhoa'],
    keywords: ['tienhoa', 'xịt', 'xit', 'thất bại', 'mất đá', 'chân thần', 'hồn nguyên'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_forge_20_fodder',
    category: 'evolution_stones',
    category_label: 'Tiến Hóa & Đá Quý',
    question: 'Lò Dung Luyện Độc Nhất cần 35 phôi thế nào và rèn xịt có mất sạch không?',
    answer:
      'Lò Tab 5 /tienhoa cần 35 phôi Gacha Thần Thoại thường rảnh tay + 120.000 LT (tỉ lệ 65%, thắng CD 14 ngày). Nếu thất bại chỉ trừ 10 phôi yếu nhất (giữ 25 phôi), hoàn 100% Ví Bé và đặt hồi chiêu 3 ngày.',
    bullets: [
      'Hệ thống chặn đồ Shop Ngày (/shop), đồ nhặt /explorer, hoặc đồ đang lắp Bộ 1/2/3, Tam Thú hay /quanli.',
    ],
    commands: ['/tienhoa', '/inv', '/nhiemvu', '/quanli'],
    keywords: ['35 phôi', '35 phoi', '120000 lt', 'dung luyện', 'thiếu phôi', 'độc nhất', '65%', 'tab 5'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_stone_craft_where',
    category: 'evolution_stones',
    category_label: 'Tiến Hóa & Đá Quý',
    question: 'Ghép Hồng Mông Tiến Hóa Tinh và Chân Thần Binh Tinh ở tab nào trong /tienhoa?',
    answer:
      'Cả hai loại đá đều ghép tại Tab 4 "Xưởng Rèn Đá" trong lệnh /tienhoa. Mỗi viên cần 3 Mảnh tương ứng, phí Linh Thạch (10.000 LT cho Hồng Mông hoặc 8.000 LT cho Binh Tinh) và 1 món Thần Thoại thường đang rảnh.',
    bullets: [
      'Rèn Hồng Mông nhận Pet/Pháp Bảo/Lãnh Địa Thần Thoại; rèn Binh Tinh chỉ nhận Vũ Khí Thần Thoại.',
    ],
    commands: ['/tienhoa'],
    keywords: ['ghép đá', 'ghep da', 'xưởng đá', 'tab 4', 'tienhoa', 'hồng mông', 'binh tinh'],
    featured: false,
    priority: 100,
  },

  // =========================================================================
  // 5. quanli_street (8 FAQs)
  // =========================================================================
  {
    id: 'faq_pet_wallet_vs_locked',
    category: 'quanli_street',
    category_label: 'Phố Thương Mại /quanli',
    question: 'Ví Bé khác gì Quỹ Khóa V2.0 (30k) và luật hoàn trả trong 10 phút đầu ra sao?',
    answer:
      'Quỹ Khóa 30.000 LT tự trừ trước khi dạo phố và không thể rút. Ví Bé do bạn tự nạp được hoàn 0% phí trong 10 phút đầu; quá 10 phút phải đợi 24h, rút tối đa 1 lần/tuần với phí 5% và giữ lại ít nhất 1 ngày tiền tiêu vặt.',
    bullets: [
      'Khi phân rã hoặc hiến phôi Pet, số tiền bạn tự nạp trong Ví Bé được hoàn 100%.',
    ],
    commands: ['/quanli'],
    keywords: ['ví bé', 'vi be', 'quỹ khóa', 'rút tiền', '10 phút', 'tiêu vặt', 'quanli'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_discontent_active_only',
    category: 'quanli_street',
    category_label: 'Phố Thương Mại /quanli',
    question: 'Pet cất trong kho có tốn tiền tiêu vặt hay bị tăng Khó Chịu không?',
    answer:
      'Không! Chỉ Pet Chính đang xuất trận mới tiêu tiền và chịu phạt Lực Chiến (từ 40% đến 100% Khó Chịu). Tân thủ dưới Lv.15 được khóa trần phạt tối đa 50%, còn Pet cất trong kho vừa không tốn tiền vừa tự hồi -5% Khó Chịu mỗi giờ.',
    bullets: [
      'Giữ đủ Linh Thạch trong Ví Bé giúp Pet Chính vui vẻ, mang quà và hoàn 12–20% LT.',
    ],
    commands: ['/quanli', '/linhthu'],
    keywords: ['khó chịu', 'kho chiu', 'đình công', 'pet chính', 'tân thủ', 'cất kho', 'hồi phục'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_cure_discontent',
    category: 'quanli_street',
    category_label: 'Phố Thương Mại /quanli',
    question: 'Làm sao chữa nhanh khi Pet Chính bị 100% Khó Chịu (Đình Công)?',
    answer:
      'Có 3 cách xử lý nhanh: bấm Bồi Thường Khẩn trong /quanli để hạ ngay xuống 65%; dùng Đĩa Sashimi Linh Ngư qua /use để giảm -20% Khó Chịu; hoặc đổi tạm Pet khác làm Pet Chính để bé cũ nghỉ hồi -5%/giờ trong kho.',
    bullets: [
      'Đĩa Sashimi Linh Ngư nấu tại Tiên Trù trong /cauca, rất tiện dự phòng khi hết tiền.',
    ],
    commands: ['/quanli', '/use', '/cauca', '/linhthu'],
    keywords: ['chữa pet', 'chua pet', 'đình công', 'dinh cong', 'bồi thường', 'sashimi', '100%'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_quanli_vacation',
    category: 'quanli_street',
    category_label: 'Phố Thương Mại /quanli',
    question: 'Bật Nghỉ Ngơi /quanli hoặc cử Pet Chính đi /explorer thì quán và Ví Bé ra sao?',
    answer:
      'Bật Nghỉ Ngơi /quanli sẽ đóng băng 100% Phố quán lẫn Ví Bé (nhưng KHÔNG đóng băng Hồ Cá /cauca). Nếu chỉ cử Pet Chính đi /explorer hoặc bị Trọng Thương, Ví Bé tạm dừng trừ tiền nhưng các quán vẫn bán hàng thu doanh thu bình thường.',
    bullets: [
      'Nhớ tắt Nghỉ Ngơi khi chơi lại để các quán tiếp tục tích lũy Linh Thạch.',
    ],
    commands: ['/quanli', '/explorer'],
    keywords: ['nghỉ ngơi', 'nghi ngoi', 'nghỉ phép', 'đóng băng', 'explorer', 'trọng thương', 'ví bé'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_quanli_shifts',
    category: 'quanli_street',
    category_label: 'Phố Thương Mại /quanli',
    question: 'Ca Trực Vàng Chủ Quán (6 ca/ngày) trong /quanli chọn ca nào lời nhất?',
    answer:
      'Quảng Bá Lễ Hội miễn phí ca đầu (+35% Khách & +10% VIP). Đứng Bếp kèm 1 Cá Tươi nhân 1.5x thưởng nóng và +30% LT/h. Tiếp Khách Quý tặng +20 Thiện Cảm & 2x Sổ VIP. Cả 3 ca đều có cơ hội rơi Thẻ Reset Chéo.',
    bullets: [
      'Mỗi ngày có 6 ca trực (30 phút hồi chiêu), cộng dồn thời gian buff tối đa 6h.',
    ],
    commands: ['/quanli', '/cauca'],
    keywords: ['ca trực vàng', 'ca truc vang', 'đứng bếp', 'khách quý', 'quảng bá', 'cá tươi', 'quanli'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_quanli_maintenance',
    category: 'quanli_street',
    category_label: 'Phố Thương Mại /quanli',
    question: 'Quán tụt độ bền bao nhiêu thì bị phạt và Tự Động Bảo Dưỡng hoạt động thế nào?',
    answer:
      'Mỗi ngày quán giảm -25% độ bền; giữ 90–100% được +3% LT và +5% VIP, dưới 70% bị phạt Danh Tiếng. Bật Tự Động Bảo Dưỡng để hệ thống tự trích doanh thu quán sửa về 100% mỗi khi độ bền xuống dưới 70%.',
    bullets: [
      'Phí sửa chỉ tốn từ 5% (Lv.1) đến 10% (Lv.10) doanh thu ngày của quán đó.',
    ],
    commands: ['/quanli'],
    keywords: ['bảo dưỡng', 'bao duong', 'độ bền', 'do ben', 'tự động', 'hao mòn', 'sửa quán'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_quanli_slots_cost',
    category: 'quanli_street',
    category_label: 'Phố Thương Mại /quanli',
    question: 'Mở đủ 4 Ô Quán ở các Level nào và nâng tối đa 3 trục tốn bao nhiêu Linh Thạch?',
    answer:
      '4 Ô Quán mở ở Lv.5, Lv.20, Lv.45 và Lv.70 với tổng phí 16.500 LT (1.000 / 2.500 / 5.000 / 8.000 LT). Nâng tối đa cả 3 trục Hiệu Suất, Danh Tiếng và Sức Chứa từ Lv.1 lên Lv.10 tốn 54.000 LT mỗi quán.',
    bullets: [
      'Ver 2.5 (Trục C PA A): Sức Chứa giảm hao mòn quán 25%→15%/ngày (-40%), bỏ phí sửa/đổi theo C, +8% Tip & +0.35% VIP, +10% EXP/Bond Pet phụ và +0.35 điểm Hạng mỗi bậc.',
    ],
    commands: ['/quanli'],
    keywords: ['ô quán', 'o quan', '4 ô', 'nâng cấp quán', '54000', 'hiệu suất', 'danh tiếng'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_quanli_souvenirs',
    category: 'quanli_street',
    category_label: 'Phố Thương Mại /quanli',
    question: '5 Quà Lưu Niệm Pet mang về từ Ví Bé có cần gõ lệnh /use để dùng không?',
    answer:
      'Không cần /use! Túi Đặc Sản và Thiệp Khách Quý cộng thẳng quà ngay khi nhận. Trà Sữa Full Topping tự kích hoạt +8% EXP trong 2h; còn Kem Tuyết và Bùa Suối Nước Nóng tự tiêu thụ ở chuyến /explorer, /job hoặc chiếm /linhmach kế tiếp.',
    bullets: [
      'Quà Lưu Niệm rơi 1 lần/ngày khi nạp đủ ngưỡng Ví Bé cho Pet Chính dạo phố.',
    ],
    commands: ['/quanli', '/buff'],
    keywords: ['lưu niệm', 'luu niem', 'ví bé', 'trà sữa', 'kem tuyết', 'bùa suối', 'use'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_uoc_nguyen_overview',
    category: 'newbie_wiki',
    category_label: 'Tân Thủ & Web Wiki',
    question: 'Linh Thụ /uocnguyen 3 nấc (2.000 / 6.000 / 18.000 LT) có tăng lực PvP không và Mưa Hoa 50/50 là gì?',
    answer:
      '/uocnguyen giữ 0% sức mạnh PvP và 0% Đạo Tinh. Mỗi ngày tối đa 5 Dải Lụa (2.000 LT hoặc Phiếu), 3 Hoa Đăng (6.000 LT) và 1 Đèn Thiên Hà (18.000 LT) lấy Phúc Lợi sinh hoạt (tối đa 12h); đủ 50/50 Cây Server mở Mưa Hoa 2h.',
    bullets: [
      'Mưa Hoa Tiên Giới 2h cộng +12% EXP và -15% Trọc Khí toàn server, đồng thời mở nút [Hái Lộc Linh Thụ] (1/ngày cho người đã góp).',
    ],
    commands: ['/uocnguyen', '/updates'],
    keywords: ['uocnguyen', 'ước nguyện', 'mưa hoa', '50/50', 'hái lộc', 'dải lụa', 'hoa đăng', 'phúc lợi'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_uoc_nguyen_shop',
    category: 'newbie_wiki',
    category_label: 'Tân Thủ & Web Wiki',
    question: 'Điểm Phúc Duyên trong /uocnguyen đổi được những vật phẩm nào?',
    answer:
      'Quầy Đổi Phúc Duyên (/uocnguyen) dùng điểm Phúc Duyên đổi 3 Danh hiệu (25 / 60 / 120đ), Đạo Cảnh Linh Thụ (90đ), Khung Hoa Đăng Linh Thụ (140đ • +12% EXP & LT) và 5 thẻ tiện ích tuần (1/tuần: Reset Tam Thú/Bí Cảnh/Giải Đấu, Bùa Đá, Tuyệt Ấn Thạch).',
    bullets: [
      'Phúc Duyên giữ vĩnh viễn không reset theo ngày, chỉ giới hạn mua 1/tuần cho các thẻ tiện ích.',
    ],
    commands: ['/uocnguyen'],
    keywords: ['phúc duyên', 'phuc duyen', 'quầy đổi', 'khung hoa đăng', 'đạo cảnh', 'uocnguyen'],
    featured: false,
    priority: 100,
  },
];
