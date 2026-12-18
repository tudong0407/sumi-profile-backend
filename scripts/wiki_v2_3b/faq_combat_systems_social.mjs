/**
 * scripts/wiki_v2_3b/faq_combat_systems_social.mjs
 * 45 câu hỏi thường gặp (FAQ) về Bộ Đồ, Gacha, Chiến Đấu, Sinh Hoạt & Xã Hội SuMi Wiki Ver 2.3B:
 * - 5 nhóm: loadouts_gear (10), gacha_luck (10), combat_modes (14), life_skills (6), social_ai (5)
 * - Schema thống nhất: id, category, category_label, question, answer (<= 55 từ), bullets, commands, keywords, featured, priority.
 * - Tuyệt đối không dùng emoji Unicode, không từ khóa dev nội bộ, không chuỗi legacy/cấm.
 */

export const FAQ_COMBAT_SYSTEMS_SOCIAL = [
  // =========================================================================
  // 1. loadouts_gear (10 FAQs)
  // =========================================================================
  {
    id: 'faq_loadout_switch',
    category: 'loadouts_gear',
    category_label: 'Bộ Đồ & Cường Hóa',
    question: 'Đổi Bộ trang bị 1/2/3 (/inv), nhãn (Đang trang bị: Bộ X) và nút [Tháo Đội Hình] dùng thế nào?',
    answer:
      'Mở /inv bấm Bộ 1, Bộ 2 hoặc Bộ 3 để lưu độc lập 1 Pet, 3 Pháp Bảo và 1 Lãnh Địa. Nhãn (Đang trang bị: Bộ X) đồng bộ trên /inv, /phapbao, /linhthu, /linhvuc, /equip. Nếu đồ kẹt ở Tam Thú 3v3, vào /nhiemvu bấm [Tháo Đội Hình].',
    bullets: [
      'Chuyển Bộ trong /inv không làm xáo trộn trang bị của hai Bộ còn lại.',
      'Nút [Tháo Đội Hình] gỡ sạch đồ khóa 3v3 mà vẫn giữ nguyên tầng đã leo.',
    ],
    commands: ['/inv', '/equip', '/nhiemvu', '/phapbao', '/linhthu', '/linhvuc'],
    keywords: ['đổi bộ', 'doi bo', 'bộ 1', 'bộ 2', 'bộ 3', 'loadout', 'đang trang bị', 'tháo đội hình', 'thao doi hinh', '/inv'],
    featured: true,
    priority: 8,
  },
  {
    id: 'faq_loadout_explorer_lock',
    category: 'loadouts_gear',
    category_label: 'Bộ Đồ & Cường Hóa',
    question: 'Pet đang đi /explorer khóa đồ thì đánh Tháp hoặc PvP thế nào?',
    answer:
      'Khi Linh Thú đi /explorer, bộ trang bị gắn cùng sẽ bị khóa tạm thời. Bạn chỉ cần mở /inv chuyển sang Bộ 2 hoặc Bộ 3, hoặc vào /linhthu lắp một Linh Thú rảnh khác để đánh Tháp và /battle bình thường.',
    bullets: [
      'Nên chuẩn bị sẵn đội hình dự phòng ở Bộ 2 để không gián đoạn leo Tháp.',
      'Nhận thưởng thám hiểm xong là toàn bộ đồ gắn kèm tự động mở khóa.',
    ],
    commands: ['/explorer', '/inv', '/linhthu', '/battle'],
    keywords: ['explorer', 'khóa đồ', 'khoa do', 'dự phòng', 'leo tháp', 'pvp', '/linhthu'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_loadout_badge',
    category: 'loadouts_gear',
    category_label: 'Bộ Đồ & Cường Hóa',
    question: 'Dòng (Đang trang bị: Bộ X) trên /inv, /phapbao, /linhthu, /linhvuc, /equip nghĩa là gì?',
    answer:
      'Nhãn (Đang trang bị: Bộ X) cho biết món đồ hoặc Linh Thú đó đang nằm trong Bộ 1, Bộ 2 hay Bộ 3. Nhờ vậy bạn nhận ra ngay đồ gắn ở bộ khác trước khi tháo, phân rã hoặc đổi trang bị.',
    bullets: [
      'Một món vẫn hiển thị nhãn Bộ 2 ngay cả khi bạn đang bật Bộ 1.',
      'Đồ đang gắn trên bất kỳ Bộ nào đều được khóa bảo vệ, không thể phân rã nhầm.',
    ],
    commands: ['/inv', '/phapbao', '/linhthu', '/linhvuc', '/equip'],
    keywords: ['đang trang bị', 'dang trang bi', 'bộ x', 'phapbao', 'linhvuc', 'equip', 'nhãn bộ'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_pet_upgrade_lv',
    category: 'loadouts_gear',
    category_label: 'Bộ Đồ & Cường Hóa',
    question: 'Nâng Level Pet (1->100, +550% chỉ số gốc) có những cách nào và buff EXP chủ nhân có cộng cho Pet không?',
    answer:
      'Dùng /upgrade nâng Pet lên Lv.100 (+550% chỉ số gốc) qua 4 nguồn: Linh Thạch, Linh Quả từ /farm và 2 Đan Tinh Hoa từ /luyendan. Buff EXP của chủ nhân không cộng cho Pet; chỉ Thiện Cảm /pet mới tăng % EXP Pet.',
    bullets: [
      'Cấp Pet không tự tăng theo EXP chat hay voice của chủ nhân.',
      'Nuôi Thiện Cảm cao ở /pet (tối đa +30% EXP /upgrade) giúp tiết kiệm nguyên liệu.',
    ],
    commands: ['/upgrade', '/farm', '/luyendan', '/pet'],
    keywords: ['level pet', 'nâng cấp pet', 'upgrade', 'linh quả', 'tinh hoa', 'thiện cảm', 'exp pet'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_pet_upgrade_star',
    category: 'loadouts_gear',
    category_label: 'Bộ Đồ & Cường Hóa',
    question: 'Nâng Sao Pet (1->10 Sao, +15%/sao) tốn gì ở /upgrade?',
    answer:
      'Mỗi bậc nâng Sao từ 1 lên tối đa 10 Sao (+15% chỉ số mỗi sao) trong /upgrade tiêu hao đúng s Đá Sao và s * 200 Linh Thạch (với s là số Sao hiện tại, ví dụ từ 1 lên 2 Sao tốn 1 Đá Sao và 200 LT).',
    bullets: [
      'Kiểm tra số Tinh Thạch Nâng Sao trong /inv trước khi bấm nâng.',
      'Đạt Lv.40 và 8 Sao là điều kiện bắt buộc để Pet Độc Nhất tiến hóa Chân Thần.',
    ],
    commands: ['/upgrade', '/inv'],
    keywords: ['nâng sao', 'nang sao', 'đá sao', 'da sao', 'upgrade', '10 sao', 'chân thần'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_enchant_ds',
    category: 'loadouts_gear',
    category_label: 'Bộ Đồ & Cường Hóa',
    question: 'Khắc Ấn /enchant D->S (0 / +8 / +18 / +32 / +50%) xịt có tụt bậc không?',
    answer:
      'Khắc Ấn bậc D->S (0% / +8% / +18% / +32% / +50%) cho Linh Thú và Pháp Bảo hoàn toàn không tụt bậc hay mất đồ khi xịt. Mỗi lần khắc trượt cộng thêm +5% tỉ lệ bảo hiểm cho lần đập kế tiếp.',
    bullets: [
      'Điểm bảo hiểm cộng dồn liên tục cho tới khi lên bậc thành công.',
      'Cả Linh Thú lẫn 3 loại Pháp Bảo đều áp dụng chung cơ chế này.',
    ],
    commands: ['/enchant'],
    keywords: ['khắc ấn', 'khac an', 'enchant', 'tụt bậc', 'bảo hiểm', 'đá ấn', 'hạng s', '+50%'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_enchant_absolute',
    category: 'loadouts_gear',
    category_label: 'Bộ Đồ & Cường Hóa',
    question: 'Thiên Đạo Tuyệt Ấn Thạch dùng lúc nào lời nhất?',
    answer:
      'Thiên Đạo Tuyệt Ấn Thạch giúp Khắc Ấn thành công 100% và miễn phí hoàn toàn Linh Thạch. Vì bậc A lên S có tỉ lệ gốc 20% (+5% mỗi lần trượt) và tốn 8 Đá Ấn kèm 500 LT, hãy giữ đá này đập thẳng A -> S.',
    bullets: [
      'Chọn loai_da:tuyet_doi trong lệnh /enchant để dùng Thiên Đạo Tuyệt Ấn Thạch.',
      'Tránh dùng cho bậc thấp như D->C hay C->B để không lãng phí.',
    ],
    commands: ['/enchant'],
    keywords: ['tuyệt ấn thạch', 'tuyet an thach', 'enchant', 'đập s', 'miễn phí', 'a->s', 'khắc ấn 100'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_dismantle_safe',
    category: 'loadouts_gear',
    category_label: 'Bộ Đồ & Cường Hóa',
    question: 'Dùng /dismantle all_dup có sợ xóa nhầm đồ Thần Thoại, Độc Nhất hay đồ đang mặc không?',
    answer:
      'Lệnh /dismantle all_dup tự khóa Thần Thoại và Độc Nhất, luôn giữ 1 bản gốc mỗi loại và hoàn 100% Ví Bé. Hệ thống cũng chặn rã đồ đang mặc, đồ khóa ở Tam Thú 3v3, /explorer, Pet làm tại /quanli và Pet cuối cùng.',
    bullets: [
      'Chỉ các bản trùng dư từ Tiên Phẩm trở xuống mới bị phân rã; bậc Chí Tôn & Thần Thoại được khóa bảo vệ.',
      'Linh Thạch thu hồi và Ví Bé Pet được cộng thẳng về tài khoản.',
    ],
    commands: ['/dismantle'],
    keywords: ['dismantle', 'all_dup', 'xóa nhầm', 'xoa nham', 'thần thoại', 'ví bé', 'phân rã'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_autosell_inherit',
    category: 'loadouts_gear',
    category_label: 'Bộ Đồ & Cường Hóa',
    question: 'Bật /autosell có làm mất món mới chưa có hay mất bậc Khắc Ấn cao không?',
    answer:
      'Yên tâm bật /autosell: hệ thống tự khóa Thần Thoại trở lên, giữ món mới nếu bật tùy chọn giữ món mới, và tự kế thừa bậc Khắc Ấn cao hơn sang bản giữ lại trước khi bán bản trùng.',
    bullets: [
      'Tùy chỉnh bật tắt riêng cho từng bậc Phàm Phẩm, Linh Phẩm và Tiên Phẩm.',
      'Đồ trùng quy đổi thẳng sang Linh Thạch ngay khi quay /roll hoặc /autoroll.',
    ],
    commands: ['/autosell', '/roll', '/autoroll'],
    keywords: ['autosell', 'tự bán', 'món mới', 'kế thừa', 'khắc ấn', 'lọc rác'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_set_bonus_domain',
    category: 'loadouts_gear',
    category_label: 'Bộ Đồ & Cường Hóa',
    question: 'Phối Bộ Set và Lãnh Địa Hiệp 2+ hoạt động như thế nào?',
    answer:
      'Đeo Pháp Bảo cùng Lãnh Địa đồng hệ trong đội hình sẽ tự kích hoạt Set Bonus tăng mạnh chỉ số và hiệu ứng. Riêng Lãnh Địa (Linh Vực, Thần Thức, Thần Cảnh) bật từ Hiệp 2 và tiêu hao Linh Mạch mỗi hiệp.',
    bullets: [
      'Tra cứu chi tiết hệ khớp và Linh Mạch bằng lệnh /info <ma_id>.',
      'Trong Tam Thú 3v3, chỉ Lãnh Địa gắn trên Đội Trưởng #1 phát huy tác dụng.',
    ],
    commands: ['/linhvuc', '/info', '/equip'],
    keywords: ['bộ set', 'bo set', 'lãnh địa', 'lanh dia', 'linh vực', 'hiệp 2', 'set bonus'],
    featured: false,
    priority: 100,
  },

  // =========================================================================
  // 2. gacha_luck (10 FAQs)
  // =========================================================================
  {
    id: 'faq_pity_350',
    category: 'gacha_luck',
    category_label: 'Gacha, Luck & Shop',
    question: 'Bảo hiểm Pity 450 của /roll tính chung hay riêng từng kho?',
    answer:
      'Bảo hiểm Pity 450 của /roll tính riêng cho từng kho Linh Thú, Pháp Bảo và Lãnh Địa (không áp dụng cho kho Role). Chạm mốc 450 lượt chưa ra đồ đỉnh sẽ chắc chắn nổ Thần Thoại (2.5% cơ hội ra Độc Nhất).',
    bullets: [
      'Quay kho nào chỉ tích bộ đếm bảo hiểm cho riêng kho đó.',
      'Nổ Thần Thoại hoặc Độc Nhất sớm hơn sẽ đặt lại bộ đếm kho đó về 0.',
    ],
    commands: ['/roll', '/autoroll'],
    keywords: ['pity 450', 'pity 350', 'pity', 'roll', 'bảo hiểm', 'thần thoại', 'độc nhất', 'kho gacha'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_unique_003_luck',
    category: 'gacha_luck',
    category_label: 'Gacha, Luck & Shop',
    question: 'Dồn nhiều Luck có tăng tỉ lệ quay ra Độc Nhất (0.015%) không?',
    answer:
      'Không! Tỉ lệ gốc 0.015% của vật phẩm Độc Nhất là cố định và miễn nhiễm mọi buff Luck (Pet ưu tiên Tối Thượng thường trước nhánh Hồn Nguyên 15%). Dù vậy, dồn nhiều Luck vẫn tăng rõ rệt tỉ lệ ra Tiên Phẩm, Thần Thoại thường khi /roll và /thuongtra.',
    bullets: [
      'Có thể tự đúc Độc Nhất chưa có chủ qua Tab 5 /tienhoa; riêng 5 Role Chí Tôn (0.03%, bỏ mốc 7d) có thêm Hộp 30 Ngày 120 TT ở /shop_dacbiet.',
      'Xem tổng Luck trước khi xả vé bằng lệnh /buff.',
    ],
    commands: ['/roll', '/buff', '/tienhoa'],
    keywords: ['0.015%', 'độc nhất', 'doc nhat', 'luck', 'khí vận', 'tiên phẩm', 'roll'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_dark_hand',
    category: 'gacha_luck',
    category_label: 'Gacha, Luck & Shop',
    question: 'Tay Hắc Ám khi /roll là gì và làm sao không mất lượt?',
    answer:
      'Tay Hắc Ám xuất hiện khi bạn bấm /roll dồn dập nhanh hơn 3.5 giây, chặn tạm lượt quay. Hãy bấm ngay nút đỏ trong 7 giây để giữ trọn vật phẩm; chờ trên 3.5 giây mỗi lượt hoặc dùng /autoroll sẽ không gặp.',
    bullets: [
      'Quá 7 giây không bấm xác nhận sẽ bị Tay Hắc Ám thu hồi chi phí lượt quay đó.',
      'Dùng /autoroll giúp quay liên tục tự động mà không vướng Tay Hắc Ám.',
    ],
    commands: ['/roll', '/autoroll'],
    keywords: ['tay hắc ám', 'tay hac am', 'roll', '3.5s', '7s', 'nút đỏ', 'autoroll'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_autoroll_fee',
    category: 'gacha_luck',
    category_label: 'Gacha, Luck & Shop',
    question: '/autoroll thu phí +10% thế nào, hỗ trợ Đài Quay Trấn không và khi nào được 0% phí?',
    answer:
      'Khi dùng Linh Thạch chạy /autoroll, hệ thống thu +10% phụ phí tiện ích so với quay tay (0% nếu bật Dùng Vé Quay). Ver 2.7 hỗ trợ thêm bể loai:signature với muc_tieu:cuu_cuc để tự quay Đài Quay Trấn /quaytran.',
    bullets: [
      'Hỗ trợ cài ngưỡng dừng ở Tiên Phẩm+, Thần Thoại+, Độc Nhất, Role Vĩnh Viễn hoặc Cứu Cực (/quaytran).',
      'Phiên tự dừng ngay khi đạt mục tiêu hoặc hết Vé và Linh Thạch.',
    ],
    commands: ['/autoroll', '/quaytran'],
    keywords: ['autoroll', 'phụ phí', 'phu phi', '10%', '0%', 'vé quay', 'tự động quay', 'signature', 'cuu_cuc'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_6_luck_sources',
    category: 'gacha_luck',
    category_label: 'Gacha, Luck & Shop',
    question: 'Làm sao tăng Khí Vận (Luck) và xem tổng Luck ở đâu?',
    answer:
      'Gõ /buff xem tổng Luck hiện tại. Có 6 nguồn chính: Lọ Linh Lộ, /gieoque, nút [Thắp Linh Hương] trong /gieoque (+5% đến +15%), chuỗi /daily (tối đa +40%), Giờ Hoàng Đạo (+10%) và Bể Thủy Cung /cauca (tối đa +6%).',
    bullets: [
      '65 Role Quyền Năng cộng buff EXP, Daily LT, Farm/Quanli/Explorer LT, Lực Pet và Giảm Giá Shop/Roll.',
      'Gom nhiều nguồn Luck cùng lúc giúp tối ưu lượt xả vé lớn.',
    ],
    commands: ['/buff', '/gieoque', '/daily', '/cauca'],
    keywords: ['khí vận', 'khi van', 'tổng luck', 'luck', 'buff', 'linh lộ', 'thủy cung'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_golden_hours',
    category: 'gacha_luck',
    category_label: 'Gacha, Luck & Shop',
    question: 'Giờ Hoàng Đạo mấy giờ và có tác dụng gì?',
    answer:
      'Giờ Hoàng Đạo diễn ra cố định 3 khung mỗi ngày: 11:00, 17:00 và 21:00 (UTC+7). Toàn server nhận +10% Luck đồng thời kích hoạt Triều Cường /cauca (+15% cân nặng cá và x1.5 tỉ lệ gặp Hải Vương).',
    bullets: [
      'Cộng dồn được với Linh Lộ, Thắp Linh Hương, chuỗi /daily và Bể Thủy Cung.',
      'Rất thích hợp để pha trà /thuongtra, xả vé /roll hoặc thả câu.',
    ],
    commands: ['/buff', '/cauca', '/thuongtra', '/roll'],
    keywords: ['giờ hoàng đạo', 'gio hoang dao', '11h', '17h', '21h', 'triều cường', '+10% luck'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_gieoque_huong',
    category: 'gacha_luck',
    category_label: 'Gacha, Luck & Shop',
    question: 'Rút phải quẻ Hung ở /gieoque giải hạn được không và nút Thắp Linh Hương nằm ở đâu?',
    answer:
      'Nếu /gieoque ra quẻ Hung, bấm Cầu An Giải Hạn giá 250 LT (1 lần/ngày) để rút lại quẻ mới. Lệnh thắp hương cũ đã gộp thành nút [Thắp Linh Hương] ngay trong /gieoque (600–800 LT, tăng +5% đến +15% Luck cả ngày).',
    bullets: [
      'Lượt gieo quẻ và thắp hương làm mới lúc 00:00 UTC+7 mỗi ngày.',
      'Quẻ tốt còn hỗ trợ tăng tỉ lệ ra Thượng Phẩm và Đan Vân khi /luyendan.',
    ],
    commands: ['/gieoque'],
    keywords: ['gieoque', 'quẻ hung', 'que hung', 'giải hạn', 'thắp linh hương', '250 lt', 'thắp hương'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_angel_relics_off_owner',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: '5 Thiên Thần (Angel) mới Ver 2.7 và Set Thiên Sứ Vạn Tương khi đeo khác chủ mạnh ra sao?',
    answer:
      '5 Thiên Thần Độc Nhất sở hữu tốc độ 690–770 SPD và 15 món Cứu Cực riêng. Khi gắn cho bất kỳ Pet khác chủ, Trấn Thiên Thần giữ 1.14x Chỉ Số Dạng 1 (nhân R1–R5) và đủ 2 hoặc 3 món kích Set +8% SPD & +6% Toàn Chỉ Số.',
    bullets: [
      'Dạng 2/3, Tuyệt Kỹ và Thần Kỹ Sáng Thế của mỗi Trấn Thiên Thần vẫn khóa cho đúng Thiên Thần sở hữu.',
      'Có thể lọc riêng nhóm Thiên Thần / Angel ngay trên Từ Điển Linh Thú Web Wiki.',
    ],
    commands: ['/quaytran', '/inv', '/info'],
    keywords: ['thiên thần', 'angel', 'thiên sứ vạn tương', '1.14x', 'khác chủ', 'set 2/3', 'spd'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_thuongtra_tips',
    category: 'gacha_luck',
    category_label: 'Gacha, Luck & Shop',
    question: '/thuongtra mỗi ngày mấy lượt và mẹo kiếm nhiều LT nhất?',
    answer:
      'Mỗi ngày bạn có 3 Điểm dùng chung cho cả Pha Trà và Ké Chén ở /thuongtra. Mỗi ấm mở 2 phút cho tối đa 2 khách uống ké, nên mẹo lời nhất là pha lúc đông người và đúng Giờ Hoàng Đạo.',
    bullets: [
      'Chủ ấm nhận thưởng thêm mỗi khi có khách ghé uống ké đủ 2 lượt.',
      'Luck càng cao thưởng càng lớn theo công thức cộng thêm %Luck x 5 LT.',
    ],
    commands: ['/thuongtra'],
    keywords: ['thuongtra', 'thưởng trà', 'pha trà', 'ké chén', '3 điểm', '2 phút'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_shop_dacbiet',
    category: 'gacha_luck',
    category_label: 'Gacha, Luck & Shop',
    question: '/shop_dacbiet mở khi nào và đổi Xích Kim Tinh Thạch (TT) ra sao?',
    answer:
      '/shop_dacbiet chỉ mở vào Chủ Nhật hàng tuần từ 08:00 đến 24:00 (UTC+7). Bạn đổi một chiều từ Linh Thạch sang Xích Kim Tinh Thạch (TT) với tỉ giá 1.200 LT = 1 TT, tối thiểu 5 TT/lần và trần 200 TT/tuần.',
    bullets: [
      'Tinh Thạch đã đổi không thể chuyển ngược lại thành LT; có Hộp Role Chí Tôn 30 Ngày (120 TT), Hồng Mông Tinh (160 TT) và Thẻ Chọn (55 TT • 1.2% Độc Nhất).',
      'Riêng Hồn Nguyên Đạo Tinh (280 TT, 1/14 ngày) yêu cầu Lv.80+ và >=1 Pet Chân Thần.',
    ],
    commands: ['/shop_dacbiet'],
    keywords: ['shop_dacbiet', 'shop đặc biệt', 'chủ nhật', 'tinh thạch', '1200 lt', '200 tt', 'quy đổi'],
    featured: false,
    priority: 100,
  },

  // =========================================================================
  // 3. combat_modes (14 FAQs)
  // =========================================================================
  {
    id: 'faq_battle_limits',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: '/battle giới hạn bao nhiêu trận/ngày và xem lại chi tiết trận đấu ở đâu?',
    answer:
      'Lệnh /battle cho nhận Linh Thạch tối đa 15 trận PvP và 25 trận PvE mỗi ngày, hồi chiêu 15 giây giữa các trận. Sau trận, bấm nút Web Battle Log dưới ảnh kết quả để xem từng hiệp trong vòng 6 giờ.',
    bullets: [
      'Đánh quá giới hạn vẫn phân thắng bại nhưng không cộng thêm Linh Thạch.',
      'Web Battle Log 6 giờ cũng áp dụng cho /testbuild, Tháp và /linhmach.',
    ],
    commands: ['/battle'],
    keywords: ['battle', '15 pvp', '25 pve', 'web log', '6 giờ', 'hồi chiêu'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_testbuild_free',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'So kèo giữa Bộ 1 / Bộ 2 / Bộ 3 miễn phí bằng lệnh nào?',
    answer:
      'Dùng /testbuild để cho Bộ 1, Bộ 2 và Bộ 3 của chính bạn đấu thử với chi phí 0 LT. Chọn đấu 1 trận (có Battle Card + Web Log 6 giờ) hoặc mô phỏng 10 trận chia đều lượt đi trước.',
    bullets: [
      'Không tốn lượt PvP/PvE ngày và không ảnh hưởng Thiện Cảm Pet.',
      'Rất tiện để thử Set Bonus và tốc độ trước khi leo Tháp hoặc PvP.',
    ],
    commands: ['/testbuild', '/inv'],
    keywords: ['testbuild', 'so kèo', 'so keo', 'miễn phí', '10 trận', 'đấu thử', '0 lt'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_solo_tower',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'Tháp Thí Luyện Đơn F1-F1000 mỗi ngày mấy lượt và dùng Thẻ Reset Tháp tối đa bao nhiêu?',
    answer:
      'Tháp Thí Luyện Đơn (F1–F1000) có 5 lượt/ngày, hồi lượt bằng Thẻ Reset Tháp (tối đa 15 thẻ/ngày). F500–F599 tăng +15% LT, F600–F1000 giảm nhẹ -10% LT, mở Soi Thủ Tháp 10 Hệ trong /nhiemvu và Cố Vấn /me/.',
    bullets: [
      'Thẻ Reset Tháp giá 5.000 LT (/shop), 4.000 LT (/shop_ngay), 2.000 Chip (/bet) hoặc 650 Tinh Hoa (/exchange).',
      'Qua F1000 mở danh hiệu Thiên Đạo Vô Cực và thưởng Hồn Nguyên Đạo Tinh.',
    ],
    commands: ['/nhiemvu'],
    keywords: ['tháp đơn', 'thap don', 'f1000', '5 lượt', 'thủ tháp', 'cố vấn', 'f500+'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_team_tower_rules',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'Tam Thú Thần Tháp 3v3 (F1-F300) xếp đội sao và Cộng Hưởng thế nào?',
    answer:
      'Tam Thú Thần Tháp (F1–F300) cần 3 Pet khác loài, 9 Pháp Bảo khác mã và 1 Lãnh Địa ở Đội Trưởng #1 để kích Cộng Hưởng. Có 5 lượt/ngày, thưởng tăng +20% LT, qua F300 mở Đạo Tinh và Viền +52%.',
    bullets: [
      'Mỗi trận cộng +2 Thiện Cảm cho cả 3 Pet ra sân (tối đa 15đ/ngày).',
      'Boss tầng tròn chục có kỹ năng Dư Chấn AoE đánh lan cả 3 vị trí.',
    ],
    commands: ['/nhiemvu'],
    keywords: ['tam thú', 'tam thu', 'tháp 3v3', 'f300', 'cộng hưởng', 'đội trưởng', 'viền +52%'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_team_tower_unequip',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'Pet hoặc Pháp Bảo bị khóa trong Tháp 3v3 thì gỡ nhanh ở đâu?',
    answer:
      'Vào /nhiemvu, mở mục Tam Thú Thần Tháp rồi bấm nút [Tháo Đội Hình]. Thao tác này mở khóa ngay toàn bộ Pet, Pháp Bảo và Lãnh Địa đang kẹt mà vẫn giữ nguyên 100% tầng đã leo và lượt ngày.',
    bullets: [
      'Gỡ xong bạn thoải mái mang đồ đi nâng cấp, phân rã hoặc đánh chế độ khác.',
      'Khi leo tiếp chỉ cần chọn lại đội 3 Pet và 9 Pháp Bảo mới.',
    ],
    commands: ['/nhiemvu'],
    keywords: ['tháo đội hình', 'thao doi hinh', 'nhiemvu', 'khóa 3v3', 'gỡ pet', 'tam thú', 'mở khóa'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_dungeon_rules',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'Vì sao vào Bí Cảnh /dungeon không hồi máu được và Khiên bị yếu đi?',
    answer:
      'Bí Cảnh /dungeon cấm 100% Hồi Máu, Hồi Sinh và Bất Tử từ mọi kỹ năng hay Pháp Bảo, đồng thời giảm 50% hiệu lực Khiên. Nguồn hồi máu duy nhất là nhận 15–25% HP qua các cửa Rương Buff.',
    bullets: [
      'Ưu tiên đội hình sát thương dồn nhanh thay vì lối đánh kéo dài.',
      'Canh lượng HP hiện có trước khi chọn phòng Tinh Anh ở tầng sâu.',
    ],
    commands: ['/dungeon'],
    keywords: ['dungeon', 'bí cảnh', 'bi canh', 'hồi máu', 'giảm khiên', 'rương buff', '50%'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_dungeon_retreat',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'Trong /dungeon, Rút Lui khác Tử Trận thế nào và tại sao né Tinh Anh bị ít LT?',
    answer:
      'Rút Lui giữ 100% LT và đá đã nhặt, còn Tử Trận chỉ giữ 50% LT và 100% đá. Nếu không hạ Tinh Anh nào, bạn bị khóa trần thụ động 2.000 LT; hạ Tinh Anh mở trần tối đa 4.000 LT và >=3 Tinh Anh mở tỉ lệ Đạo Tinh F12.',
    bullets: [
      'HP quá thấp trước Boss tầng sâu nên Rút Lui để giữ trọn 100% LT.',
      'Cần hạ >=3 Tinh Anh trong chuyến để đủ điều kiện rớt Hồn Nguyên Đạo Tinh tại F12.',
    ],
    commands: ['/dungeon'],
    keywords: ['rút lui', 'rut lui', 'tử trận', 'tinh anh', 'tiểu boss', '2000 lt', '4000 lt', 'tầng 12'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_tournament_virtual',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'Đồ bốc trong /tournament có mang về kho thật không và đánh qua 00:00 có sao không?',
    answer:
      'Đội hình trong /tournament là 100% ảo, tách biệt hoàn toàn và không ghi vào kho thật. Lượt ngày trừ ngay khi chia 3 Pet đầu trận nên một phiên mở trước 00:00 đánh xuyên nửa đêm không làm mất lượt hôm sau.',
    bullets: [
      'Mỗi ngày có 2 lượt chơi Solo hoặc tổ đội /party 1–3 người.',
      'Đầu mỗi ải mới toàn đội hồi 100% MaxHP và hồi sinh đồng đội đã gục.',
    ],
    commands: ['/tournament', '/party'],
    keywords: ['tournament', 'đấu trường', 'đội ảo', 'kho thật', 'nửa đêm', '2 lượt', '00:00'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_tournament_afk_90s',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'Luật 90 giây chọn thẻ, chống AFK và chiến báo /tournament ra sao?',
    answer:
      'Mỗi ải có 90 giây chọn thẻ trên Ảnh Nháp 1500x750 và 1 lần đổi thẻ/Chương. Để tự chọn liên tiếp >=5 ải sẽ đóng băng thưởng chống AFK. Trần thưởng 15.000 LT/người/lượt; đủ 30/30 ải có Battle Card & Web Log 1 giờ.',
    bullets: [
      'Cả 30/30 ải đều xuất ảnh Battle Card kèm Web Battle Log lưu 1 giờ.',
      'Chủ động bấm chọn thẻ trong 90 giây để tránh dính cờ tự chọn AFK.',
    ],
    commands: ['/tournament'],
    keywords: ['90 giây', 'chống afk', 'đóng băng', '15000 lt', '30/30', 'chiến báo', 'web log 1 giờ'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_reset_cards_3',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: '3 Thẻ Reset mới Ver 2.3 kiếm ở đâu, luật 0% tự rơi và cách dùng /use ra sao?',
    answer:
      '3 Thẻ Reset (Tam Thú, Bí Cảnh, Đấu Trường — trần túi 10, không bán /shop) rớt chéo từ 10 chế độ với 0% tự rơi ở mode cùng loại, và chắc chắn 100% ở 5/5 Hợp Đồng Tuần /nhiemvu. Kích hoạt bằng /use (< F300 với 3v3, Lv.25+ với Đấu Trường).',
    bullets: [
      'Giới hạn dùng: Tam Thú 1/ngày (< F300), Bí Cảnh 1/ngày, Đấu Trường 1/ngày & 2/tuần (Lv.25+).',
      'Cần đã dùng lượt ngày và không còn phiên đấu đang mở trước khi bấm /use.',
    ],
    commands: ['/use', '/nhiemvu'],
    keywords: ['3 thẻ reset', 'the reset', 'thẻ reset ver 2.3', 'rớt chéo', 'rot cheo', 'self-drop', 'f300', '/use', 'max 10'],
    featured: true,
    priority: 6,
  },
  {
    id: 'faq_reset_cross_drop',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'Vì sao đi Tháp 3v3 không rơi Thẻ Reset 3v3 và điều kiện dùng từng thẻ là gì?',
    answer:
      'Luật 0% tự rơi chặn việc cày vòng lặp tại chính chế độ đó. Khi dùng /use, phải đã dùng lượt ngày và không còn trận đang mở; 3v3 (< F300) và Bí Cảnh giới hạn 1/ngày, còn Đấu Trường cần Lv.25+ (1/ngày & 2/tuần).',
    bullets: [
      'Muốn săn Thẻ Reset cho chế độ nào, hãy đi các chế độ còn lại hoặc Hợp Đồng Tuần.',
      'Hoàn tất hoặc thoát phiên đấu đang dở trước khi kích hoạt thẻ bằng /use.',
    ],
    commands: ['/use', '/nhiemvu', '/dungeon', '/tournament'],
    keywords: ['tự rơi', 'tu roi', '0% self drop', 'điều kiện reset', 'lv25', 'f300', '2/tuần'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_linhmach_hours',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'Linh Mạch /linhmach mở mấy giờ và đi cùng /party hoặc Gia Tộc lợi gì?',
    answer:
      'Linh Mạch /linhmach mở 6 khung Giờ Vàng mỗi ngày: 08:00, 12:00, 18:00, 20:00, 21:00 và 22:00 (UTC+7). Khi đi cùng /party chung Gia Tộc giữ mỏ, cả đội được cộng thêm +15% LT nộp thẳng vào Ngân Khố Tộc.',
    bullets: [
      'Mỗi đợt xuất hiện ngẫu nhiên 4 Linh Mạch từ hạng F đến SSS+.',
      'Linh Thạch khai thác chia đều theo số thành viên trong đội đang giữ mỏ.',
    ],
    commands: ['/linhmach', '/party', '/giatoc'],
    keywords: ['linhmach', 'linh mạch', 'giờ vàng', 'party', 'gia tộc', 'ngân khố', '+15% lt'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_linhmach_fatigue',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'Chỉ số Mệt Mỏi /linhmach là gì và làm sao giảm nhanh?',
    answer:
      'Mỗi lần chiếm Linh Mạch thành công tăng +25% Mệt Mỏi (trần 90%), làm đội yếu đi khi tranh mỏ tiếp. Mệt Mỏi tự hồi -10%/giờ, giảm -15% khi bị cướp mỏ, giảm -20% khi ăn Canh Hải Sâm Tuyết Liên; đi /explorer tự rời mỏ.',
    bullets: [
      'Tránh chiếm liên tiếp nhiều đợt khi Mệt Mỏi đã cao.',
      'Nấu Canh Hải Sâm Tuyết Liên tại Tiên Trù trong /cauca rồi dùng qua /use.',
    ],
    commands: ['/linhmach', '/use', '/cauca'],
    keywords: ['mệt mỏi', 'met moi', '+25%', '90%', 'hải sâm', 'rời mỏ', 'linhmach'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_bet_chips',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'Cá cược /bet mỗi ván mấy phút, giới hạn bao nhiêu và rút Chip tốn phí không?',
    answer:
      'Mỗi phiên /bet dài 3 phút 30 giây (3 phút đặt cược + 30 giây đấu). Mức cược 50–2.000 Chip, trần lời tối đa 5.000 Chip/ngày; nạp LT sang Chip tỉ lệ 1:1, rút Chip về LT chịu 15% phí.',
    bullets: [
      'Chuỗi thắng liên tiếp cộng thêm phần trăm thưởng trên giá trị kèo.',
      'Chip thắng có thể đổi vật phẩm tại Quầy Đổi Chip trong /bet (gồm Thẻ Reset Tháp 2.000 Chip, 2/ngày).',
    ],
    commands: ['/bet'],
    keywords: ['bet', 'cá cược', 'ca cuoc', 'chip', '3p30s', '2000 chip', 'phí 15%', '1:1'],
    featured: false,
    priority: 100,
  },

  // =========================================================================
  // 4. life_skills (6 FAQs)
  // =========================================================================
  {
    id: 'faq_farm_slots',
    category: 'life_skills',
    category_label: 'Nông Trại, Luyện Đan & Explorer',
    question: 'Mở đủ 8 ô /farm ở đâu và tưới nước đúng giờ có lợi gì?',
    answer:
      'Bạn khởi đầu với 4 ô /farm và mở thêm tối đa thành 8 ô tại /exchange giá 300 Linh Quả/ô. Tưới đúng hạn rút ngắn -30 phút mỗi lần; quên tưới quá hạn cây héo, trừ khi có Thẻ Bảo Vệ tự cứu +2 giờ.',
    bullets: [
      'Tổng 8 ô chia đều 4 ô Linh Điền trồng thảo dược và 4 ô Linh Thú Các.',
      'Thẻ Bảo Vệ Cây & Trứng tự kích hoạt ngầm trong túi (<5p), KHÔNG dùng /use.',
    ],
    commands: ['/farm', '/exchange'],
    keywords: ['farm', 'nông trại', '8 ô', 'exchange', 'linh quả', 'tưới nước', 'thẻ bảo vệ'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_autofarm_vs_card',
    category: 'life_skills',
    category_label: 'Nông Trại, Luyện Đan & Explorer',
    question: '/autofarm, Thẻ Tự Động Farm 24h và Pet tự chăm vườn khác nhau sao?',
    answer:
      'Thẻ Tự Động Thu/Tưới 24h (/use) tự tưới và tự thu hoạch đúng lúc. Lệnh /autofarm tự mua hạt giống hoặc trứng gieo lại khi Thẻ 24h còn hạn. Không bật thẻ thì Pet Thiện Cảm Bậc 5+ có tỉ lệ tự chăm hộ nhưng không tự gieo.',
    bullets: [
      'Giữ đủ Linh Thạch trong ví nếu muốn /autofarm tự động mua giống.',
      'Kết hợp Thẻ 24h cùng /autofarm giúp nông trại chạy liên tục cả ngày.',
    ],
    commands: ['/autofarm', '/farm', '/use'],
    keywords: ['autofarm', 'thẻ 24h', 'chăm vườn', 'tự gieo', 'bậc 5+', 'farm_auto_card'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_alchemy_explode',
    category: 'life_skills',
    category_label: 'Nông Trại, Luyện Đan & Explorer',
    question: 'Chống nổ lò /luyendan và hồi sinh Pet Độc Nhất Trọng Thương /explorer thế nào?',
    answer:
      'Quá hạn thu đan, lò /luyendan nổ khóa 4h (sửa nhanh 300 LT); giữ Thẻ Bảo Vệ Đan trong túi để tự cứu +2h khi còn <5p (KHÔNG /use). Pet Độc Nhất Trọng Thương ở /explorer hồi sinh bằng Cửu Chuyển Hoàn Hồn Lộ (2.500 LT /shop, dùng trong /explorer).',
    bullets: [
      'Lò #2 /luyendan mở miễn phí ở Lv.45 hoặc tốn 2.500 LT; nổ 1 lò vẫn nấu được lò kia.',
      'Cả Thẻ Bảo Vệ Đan lẫn Cửu Chuyển Hoàn Hồn Lộ đều KHÔNG kích hoạt qua /use.',
    ],
    commands: ['/luyendan', '/explorer', '/shop'],
    keywords: ['nổ lò', 'no lo', 'luyendan', 'bảo vệ đan', 'alchemy_protect_card', 'trọng thương', 'trong thuong', 'hồi sinh pet', 'explorer_revive_elixir', 'hoàn hồn lộ'],
    featured: true,
    priority: 7,
  },
  {
    id: 'faq_alchemy_dan_van',
    category: 'life_skills',
    category_label: 'Nông Trại, Luyện Đan & Explorer',
    question: 'Làm sao dễ nổ Thượng Phẩm và Đan Vân khi luyện đan?',
    answer:
      'Để tăng mạnh cơ hội ra Thượng Phẩm và Đan Vân tại /luyendan, hãy nâng cấp Lò từ Lv.1 lên Lv.5, canh ngày rút quẻ tốt tại /gieoque và dùng Ngư Linh Châu (/use) cộng +15% phẩm cao cho mẻ thu kế tiếp.',
    bullets: [
      'Ngư Linh Châu chế tại Tiên Trù trong /cauca (1 Cá Thần Thoại/Vương Giả + 20 NP).',
      'Đan Vân tăng mạnh Linh Thạch và phần thưởng khi thu lò.',
    ],
    commands: ['/luyendan', '/gieoque', '/use', '/cauca'],
    keywords: ['đan vân', 'dan van', 'thượng phẩm', 'ngư linh châu', '+15%', 'nâng lò', 'luyendan'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_explorer_survival',
    category: 'life_skills',
    category_label: 'Nông Trại, Luyện Đan & Explorer',
    question: 'Tỉ lệ sống sót /explorer tính thế nào và khi nào chắc chắn tử nạn?',
    answer:
      'Lực chiến đội hình lớn hơn hoặc bằng mức map đạt 90–100% sống; Thuận Hệ cộng +6% sống và +10% LT. Nếu lực chiến chỉ từ 50% yêu cầu trở xuống, tỉ lệ sống về 0% và Hộ Mệnh Linh Đan cũng không cứu được.',
    bullets: [
      'Luôn đối chiếu Lực Chiến khuyến nghị và Hệ thuận trước khi xuất phát.',
      'Mang Cá Nướng Hoàng Kim (/cauca) ở bước chọn thức ăn /explorer để tăng +6% sống & +12% LT.',
    ],
    commands: ['/explorer', '/cauca'],
    keywords: ['explorer', 'sống sót', 'song sot', 'thuận hệ', '50%', 'hộ mệnh', 'lực chiến'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_explorer_injured_loot',
    category: 'life_skills',
    category_label: 'Nông Trại, Luyện Đan & Explorer',
    question: 'Pet chết hoặc Trọng Thương ở /explorer có mất đồ không và làm sao nhặt đồ rơi?',
    answer:
      'Pet thường chết mất vĩnh viễn và rớt đồ không Độc Nhất; Pet Độc Nhất chỉ Trọng Thương, cứu bằng Cửu Chuyển Hoàn Hồn Lộ. Đồ Độc Nhất và Lãnh Địa an toàn 100%. Đi lại đúng map có icon đồ rơi mốc giờ >= chuyến rớt có 60% nhặt lại.',
    bullets: [
      'Lưu ý: /explorer chỉ rơi Mảnh Tinh Hoa Hỗn Độn (0.5%) và Tuyệt Ấn Thạch (5%/25%), 0% Mảnh Chân Thần Binh.',
      'Không gửi Pet thường quá yếu đi map cao để tránh mất cả Pet lẫn trang bị.',
    ],
    commands: ['/explorer'],
    keywords: ['trọng thương', 'rớt đồ', 'rot do', 'nhặt đồ', 'hoàn hồn', '60%', 'explorer'],
    featured: false,
    priority: 100,
  },

  // =========================================================================
  // 5. social_ai (5 FAQs)
  // =========================================================================
  {
    id: 'faq_pet_bond_frame',
    category: 'social_ai',
    category_label: 'Xã Hội & AI @Nhiễm Nhiễm',
    question: 'Tặng quà /pet tối đa bao nhiêu/ngày và làm sao mở Viền Chân Thần Bậc 10?',
    answer:
      'Bạn được tương tác /pet 8 lượt/ngày và tặng quà thường tối đa 300 điểm/ngày (riêng Thẻ Thiện Cảm +250, Mảnh Hỗn Độn +350 và Hồng Mông Tiến Hóa Tinh +1.800 không trần). Pet Độc Nhất đã Tiến Hóa đạt Bậc 10 tự mở Viền Chân Thần.',
    bullets: [
      'Đưa Pet Chính đi chơi quán Hợp Khẩu Vị ở /quanli cũng tăng thêm Thiện Cảm.',
      'Lên Bậc cao tăng % EXP Pet, lực chiến và mở Quà Đồng Hành mỗi ngày (Bậc 4+).',
    ],
    commands: ['/pet', '/frames'],
    keywords: ['pet', 'thiện cảm', 'thien cam', '8 lượt', '300đ', 'bậc 10', 'viền chân thần'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_marry_upgrade',
    category: 'social_ai',
    category_label: 'Xã Hội & AI @Nhiễm Nhiễm',
    question: 'Nâng nhẫn cưới /marry có bị reset ngày cưới không và nút [Ly Hôn] hoạt động ra sao?',
    answer:
      'Nâng cấp nhẫn cưới trong /marry giữ nguyên 100% ngày cưới và chuỗi kỷ niệm của hai người. Nếu muốn chia tay, mở /marry -> nút [Ly Hôn] (xác nhận 2 bước); khi đồng ý, nhẫn bị hủy và toàn bộ buff Song Tu bị thu hồi.',
    bullets: [
      '4 cấp nhẫn cưới cộng từ +5% đến +20% EXP và Chiến Lực đôi trên /profile.',
      'Lệnh ly hôn cũ đã được gộp gọn thành nút [Ly Hôn] ngay trong /marry.',
    ],
    commands: ['/marry'],
    keywords: ['marry', 'kết hôn', 'nâng nhẫn', 'ngày cưới', 'ly hôn', 'song tu', 'nhẫn cưới'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_giatoc_war',
    category: 'social_ai',
    category_label: 'Xã Hội & AI @Nhiễm Nhiễm',
    question: 'Điều kiện lập Gia Tộc /giatoc và luật Gia Tộc Chiến 24h là gì?',
    answer:
      'Cần Lv.20 và 1.000 LT để lập Gia Tộc ở /giatoc, còn gia nhập không yêu cầu cấp. Trong Gia Tộc Chiến 24 giờ, bên nhiều điểm hơn ăn x2 quỹ cược kèm +5.000 EXP Tộc; nếu hòa sẽ hoàn tiền.',
    bullets: [
      'Đi chung /party với người cùng Tộc ở /linhmach nhận thêm +15% LT vào Ngân Khố.',
      'Nâng cấp Gia Tộc Lv.1–10 tăng tối đa +20% EXP và Daily LT cho toàn thành viên.',
    ],
    commands: ['/giatoc', '/linhmach'],
    keywords: ['giatoc', 'gia tộc', 'lv20', '1000 lt', 'tộc chiến', 'clan war', '24h'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_tangqua_doiqua',
    category: 'social_ai',
    category_label: 'Xã Hội & AI @Nhiễm Nhiễm',
    question: 'Quy tắc gửi /tangqua (chống clone 4 lớp) và đổi EXP lấy LT bằng /doiqua ra sao?',
    answer:
      'Lệnh /tangqua yêu cầu Lv.30+ (Discord >= 30d, Bot >= 14d, hoạt động <= 7d), gửi/nhận trần 10.000 LT/ngày, nhận 50.000 LT/tuần, cặp 15.000 LT/tuần, thuế 15% và khóa chuyển tiếp 24h. Còn /doiqua đổi 1.000 EXP = 100 LT.',
    bullets: [
      'Gửi Vé Quay (Pet/Pháp Bảo) hoặc Đá Sao miễn thuế 0% tối đa 5 lần/ngày; /doiqua có thể tụt Level & slot Role.',
      'Vé Khai Mở Linh Vực và các vật phẩm đặc biệt bị khóa cấm /tangqua.',
    ],
    commands: ['/tangqua', '/doiqua'],
    keywords: ['tangqua', 'doiqua', 'tặng quà', 'đổi quà', 'thuế 15%', 'lv30', 'chống clone', '10000 lt'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_ai_mention',
    category: 'social_ai',
    category_label: 'Xã Hội & AI @Nhiễm Nhiễm',
    question: 'Tag @Nhiễm Nhiễm hỏi được gì, sao trả lời lạnh lùng và cách xóa ký ức AI?',
    answer:
      'Tag @Nhiễm Nhiễm hoặc Reply tin nhắn (CD 3 giây) để hỏi mọi cơ chế Ver 2.7, tính toán hoặc tra Google. Bé giữ phong thái thanh lãnh slay với mọi người và dịu dàng với Tiểu thư Fuyumi; gõ "@Nhiễm Nhiễm xóa ký ức" để đặt lại trí nhớ riêng.',
    bullets: [
      'Hỏi được từ cách phối đồ, tỉ lệ quay số tới luật mọi chế độ Ver 2.7.',
      'Lệnh xóa ký ức chỉ làm mới hội thoại AI cá nhân, không đụng dữ liệu game.',
    ],
    commands: ['@Nhiễm Nhiễm'],
    keywords: ['nhiễm nhiễm', 'nhiem nhiem', 'ai mention', 'xóa ký ức', 'xoa ky uc', 'thanh lãnh', 'tra google'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_quaytran_open_pool',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'Đài Quay Trấn /quaytran hoạt động thế nào, đổi Vé ra sao và Pity 8.500/9.580 là gì?',
    answer:
      'Đài Quay Trấn mở 219 Trấn công khai (73 Pet). Chọn 1/73 Pet Tâm Nguyện, đổi 3 TT = 15 Vé (không giới hạn ngày) hoặc trả 225 LT/Vé (10x = 9 Vé / 2.000 LT, 15 Vé = 3.375 LT, tối đa 15 Vé/ngày bằng LT). Tỉ lệ 0.0065% miễn Luck; cận trần 8.500–9.580 chắc chắn trúng Tâm Nguyện.',
    bullets: [
      'Nổ sớm < 8.500: 40% đúng Tâm Nguyện, 60% lệch bể công khai và tích 1/1 Ấn Định Mệnh.',
      'Chặn quay tự động (0 mất Vé/LT) nếu Pet Tâm Nguyện đã đạt 3/3 R5 MAX.',
    ],
    commands: ['/quaytran', '/autoroll'],
    keywords: ['quaytran', 'đài quay trấn', 'dai quay tran', 'tâm nguyện', 'tam nguyen', 'vé cầu trấn', '9580', '8500'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_quaytran_refine_offowner',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'Trùng Trấn Bảo có bị dư không, phí Thức Tỉnh Dạng 2/3 và đeo khác chủ thế nào?',
    answer:
      'Trọng số 4:1:0 ưu tiên món thiếu; trúng trùng tự Tinh Luyện R1–R5 (1.00x–1.25x, tối đa +4% Crit, quantity=1). Thức Tỉnh Dạng 2 tốn 80 TT + 80.000 LT, Dạng 3 tốn 160 TT + 180.000 LT; đeo khác chủ giữ Dạng 1 (Trấn Angel được 1.14x & Set 2/3).',
    bullets: [
      'Trấn thường đeo khác chủ giữ 100% Dạng 1; 15 Trấn Thiên Thần nhận 1.14x chỉ số Dạng 1 + Set 2/3 (+8% SPD & +6% Toàn Chỉ Số).',
      'Tử trận tại /explorer tự trả Trấn Bảo về túi (0% rơi ra bản đồ).',
    ],
    commands: ['/quaytran', '/inv', '/explorer'],
    keywords: ['tinh luyện', 'tinh luyen', 'r1', 'r5', 'khác chủ', 'khac chu', 'thức tỉnh trấn', '80 tt', '160 tt', 'cứu cực'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_phaptuong_linh_nguyen',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'Linh Nguyên 7 bậc kiếm ở đâu và vì sao không ghép được Linh Nguyên Hồn Nguyên?',
    answer:
      'Tích Linh Nguyên hàng ngày trong /phaptuong từ Ví Pet (0% Khó Chịu, giữ ví >= 10 phút, chốt sổ UTC+7). Bậc thấp ghép 5:1 (+1) hoặc 25:1 (+2) tối đa lên Chân Thần; riêng Hồn Nguyên bị khóa cứng, chỉ tích từ Pet Hồn Nguyên.',
    bullets: [
      'Giữ Ví Pet tối thiểu 10 phút chống vòng lặp nạp-rút 0% thuế.',
      'Đổi Pet chính sát 23:59 không vượt được chốt sổ ngày UTC+7.',
    ],
    commands: ['/phaptuong', '/quanli'],
    keywords: ['linh nguyên', 'linh nguyen', 'phaptuong', 'ví pet', '10 phút', 'khóa cứng', '5:1', '25:1'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_phaptuong_thai_so',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'Pháp Tướng Thức Tỉnh và Thái Sơ Pháp Tướng 300%–400% khác nhau thế nào?',
    answer:
      'Thức Tỉnh chọn 1 trong 3 nhánh nguyên tố (khóa cố định, cường hóa 10 bậc từ 100% lên 200%). Khi đạt 200% và đủ Linh Nguyên, Đá cùng Pet phôi hợp lệ, Thăng Hoa Thái Sơ hợp nhất cả 3/3 nhánh lên 300%–400% MAX.',
    bullets: [
      'Linh Thú 1-of-1 Độc Nhất/Chân Thần/Hồn Nguyên không bao giờ phải hiến bản thể 1-of-1.',
      'Pet phôi tự hoàn 100% Ví Pet (0% thuế) và tự tháo trang bị trước khi tiêu hao.',
    ],
    commands: ['/phaptuong'],
    keywords: ['pháp tướng', 'phap tuong', 'thái sơ', 'thai so', '300%', '400%', '3/3 nhánh', 'thăng hoa'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_dongphu_overview',
    category: 'life_skills',
    category_label: 'Nông Trại, Luyện Đan & Explorer',
    question: 'Động Phủ Tiên Khí /dongphu thuê thế nào, két chứa bao nhiêu và đổi phòng có mất hạn không?',
    answer:
      'Lệnh /dongphu mở 8 kênh thoại Động Phủ song song với giá 22.000 LT / 7 ngày (tích tối đa 28 ngày; đổi phòng phí 4.000 LT giữ nguyên 100% hạn dư). Treo Voice tích Tụ Bảo Bồn (270->140 hoặc 130->260 LT/h, trần 16.000 LT & 30 đặc sản, ân hạn 15 phút).',
    bullets: [
      'Cộng hưởng thêm từ Hợp Hệ Pet (+10% LT, -15% Trọc Khí), Đồng Đạo (+3..+12% LT), Giờ Linh Triều (1.25x) và Sổ Ấu Linh (+5% LT).',
      'Truyền Công Đồng Đạo cùng phòng xả -10% Trọc Khí cho bạn và thưởng +50 LT + 15 Thiện Cảm cho người truyền.',
    ],
    commands: ['/dongphu', '/shop'],
    keywords: ['dongphu', 'động phủ', '22000 lt', 'tụ bảo bồn', 'đổi phòng', 'linh triều', 'truyền công'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_dongphu_troc_khi',
    category: 'life_skills',
    category_label: 'Nông Trại, Luyện Đan & Explorer',
    question: 'Thanh Trọc Khí trong /dongphu chạm 100% bị phạt gì và dùng Linh Dược nào hóa giải?',
    answer:
      'Thanh Trọc Khí đầy trong 3–12 giờ tùy bậc Pet Chính đang rảnh (rời Voice tự xả -20%/giờ). Chạm 100% bị Tẩu Hỏa Nhập Ma: cháy -25% két LT chưa thu, -15% Luck 2 giờ và khóa 30 phút. Hóa giải bằng 6 Linh Dược Tab 8 /shop qua /use.',
    bullets: [
      'Hộ Mạch Linh Dịch (1.400 LT) chặn trước 1 lần nổ và hạ Trọc Khí về 75%.',
      'Cửu Chuyển Định Thần Đan (2.200 LT) xả sạch 100% Trọc Khí và gỡ ngay Phản Phệ lẫn khóa 30 phút.',
    ],
    commands: ['/dongphu', '/shop', '/use'],
    keywords: ['trọc khí', 'troc khi', 'tẩu hỏa nhập ma', 'linh dược', 'hộ mạch', 'định thần đan'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_dongphu_explorer_split',
    category: 'life_skills',
    category_label: 'Nông Trại, Luyện Đan & Explorer',
    question: 'Linh Thú Chính đang đi thám hiểm /explorer có hộ pháp cho /dongphu hay bị phạt Khó Chịu không?',
    answer:
      'Hệ thống tách cứng Pet đang đi thám hiểm /explorer khỏi hộ pháp Động Phủ. Khi Pet chính đang đi /explorer, Động Phủ tính tốc độ Trọc Khí theo mốc không có Pet (3 giờ), đổi lại nếu chủ nhân nổ 100% Trọc Khí thì Pet không bị cộng Khó Chịu.',
    bullets: [
      'Ngay khi chuyến /explorer hoàn tất và Pet rảnh trở lại, mốc hộ pháp 4h–12h tự động khôi phục.',
      'Bạn vẫn tự do thuê phòng, treo Voice và thu hoạch Tụ Bảo Bồn bình thường trong lúc Pet đi thám hiểm.',
    ],
    commands: ['/dongphu', '/explorer'],
    keywords: ['tách cứng pet', 'explorer', 'động phủ', 'khó chịu', 'hộ pháp', '3 giờ'],
    featured: false,
    priority: 100,
  },
  {
    id: 'faq_thutrieu_4_modes',
    category: 'combat_modes',
    category_label: 'Chiến Đấu, Tháp & Giải Đấu',
    question: 'Tổ hợp 4 Minigame /thutrieu chơi được mấy lượt/ngày và liên thông /dongphu thế nào?',
    answer:
      'Lệnh /thutrieu gồm 4 minigame dùng chung 10 lượt/ngày (Cooldown 90 phút, tính vào Nhiệm Vụ Minigame): Thú Triều Sinh Tồn (320–600 LT/wave + BXH Tuần), Ấp Linh Đản (16 Ấu Linh, đủ sổ +5% LT Động Phủ), Vân Du Tầm Bảo và Hộ Đạo Trấn Mạch.',
    bullets: [
      'Mỗi lượt hoàn tất tự động xả -18% Trọc Khí, tăng +10% LT Động Phủ trong 2 giờ và cộng +12 Thiện Cảm.',
      'Ấp Linh Đản còn có cơ hội rớt Đá Sao, Đá Khắc Ấn, Vé Cầu Trấn và Linh Nguyên Độc Nhất / Chân Thần.',
    ],
    commands: ['/thutrieu', '/dongphu'],
    keywords: ['thutrieu', 'thú triều', 'ấp trứng', 'linh đản', 'sổ ấu linh', 'vân du', 'hộ đạo', 'bxh tuần'],
    featured: false,
    priority: 100,
  },
];
