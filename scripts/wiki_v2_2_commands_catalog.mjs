/**
 * scripts/wiki_v2_2_commands_catalog.mjs
 * Danh bạ đầy đủ 66 lệnh Discord thực tế của SuMi Family (Ver 2.2)
 * Phục vụ trang /commands/ kèm Modal/Bottom-Sheet 6 khối chi tiết (#cmd=<id>).
 * TUYỆT ĐỐI KHÔNG chứa Unicode Emoji ([\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]), KHÔNG tiết lộ 45%/55%.
 */

export function buildCommandsCatalog() {
  const commands = [
    // =========================================================================
    // 1. CƠ BẢN & HỒ SƠ (8)
    // =========================================================================
    {
      id: 'profile',
      name: '/profile',
      group: 'Cơ Bản & Hồ Sơ',
      usage: '/profile [user]',
      description: 'Xuất thẻ ảnh hồ sơ Tu Sĩ HD (1500x750 WebP): Cảnh Giới, EXP, Linh Thạch, Khung Avatar, Ảnh Nền, Roles Quyền Năng, Linh Thú xuất trận, Thiện Cảm và 3 Pháp Bảo + Lãnh Địa.',
      guide: '/guides/#overview',
      kpi: {
        cooldown: 'Không khóa (Cache Proxy 30s)',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Mọi Tu Sĩ (tự khởi tạo khi Chat/Voice)',
      },
      params: [
        { name: 'user', type: 'Người dùng (User)', required: false, desc: 'Bỏ trống để xem thẻ của bản thân; chọn người khác để soi hồ sơ.' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_pets', 'public.user_pet_items', 'public.user_domains', 'public.user_roles', 'public.user_quanli_profiles'],
        ram_cache: 'profileCardCache (LRU RAM + bucket cache 30s trên Discord Proxy)',
      },
      pitfalls: [
        'Khung & Ảnh Nền vừa đổi bằng /equip hoặc /frames cần tối đa ~30 giây để Discord Proxy làm mới ảnh.',
        'Lệnh không bị chặn bởi cổng Update Ack Gate nên dùng được ngay khi chưa xác nhận /updates.',
      ],
      related: ['rank', 'buff', 'frames', 'inv'],
    },
    {
      id: 'rank',
      name: '/rank',
      group: 'Cơ Bản & Hồ Sơ',
      usage: '/rank [user]',
      description: 'Hiển thị thẻ tiến độ Cảnh Giới Tu Tiên (2000x410), thanh EXP lên cấp hiện tại (78 x Level^1.45) và cấp độ mở khóa Slot Role tiếp theo.',
      guide: '/guides/#realms',
      kpi: {
        cooldown: 'Không khóa (Cache Proxy 30s)',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Mọi Tu Sĩ',
      },
      params: [
        { name: 'user', type: 'Người dùng (User)', required: false, desc: 'Tu sĩ cần kiểm tra cấp độ và tiến độ EXP (mặc định: bản thân).' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_roles'],
        ram_cache: 'rankCardCache (LRU RAM theo userId + exp bucket)',
      },
      pitfalls: [
        'Mốc Lv.100 (Hỗn Độn Chúa Tể) khóa trần ở 500.000 EXP; EXP dư vẫn có thể đổi sang Linh Thạch qua /doiqua.',
      ],
      related: ['profile', 'buff', 'doiqua', 'top'],
    },
    {
      id: 'buff',
      name: '/buff',
      group: 'Cơ Bản & Hồ Sơ',
      usage: '/buff [user]',
      description: 'Bảng tổng hợp 4 nhóm Buff sống: Tổng Luck 5 nguồn (Gieo Quẻ, Linh Hương, Bùa Luck, Daily Streak, Giờ Hoàng Đạo), % EXP Chat/Voice/Nghề, % LT toàn nguồn, Giảm giá Shop/Roll và Buff Explorer/Farm.',
      guide: '/guides/#roles',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Mọi Tu Sĩ',
      },
      params: [
        { name: 'user', type: 'Người dùng (User)', required: false, desc: 'Thành viên muốn xem chi tiết các chỉ số Buff đang bật (mặc định: chính bạn).' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_roles', 'public.user_luck_buffs', 'public.user_daily_fortunes', 'public.user_pets', 'public.clans'],
        ram_cache: 'Tính trực tiếp realtime theo Giờ Hoàng Đạo UTC+7 & Bùa đang còn lượt',
      },
      pitfalls: [
        'Lệnh /exp cũ đã được gộp hoàn toàn vào /buff; hãy dùng /buff để kiểm tra số lượt Bùa Luck và hạn Giờ Hoàng Đạo.',
        'Buff % LT toàn nguồn từ Thiện Cảm Pet không áp dụng cho Minigame, /dismantle, /exchange, /tangqua và /updates.',
      ],
      related: ['gieoque', 'thaplinhhuong', 'roles', 'pet'],
    },
    {
      id: 'daily',
      name: '/daily',
      group: 'Cơ Bản & Hồ Sơ',
      usage: '/daily',
      description: 'Điểm danh tu tiên hằng ngày (reset 00:00 UTC+7): nhận 110-160 LT gốc, cộng dồn chuỗi 10 ngày (+5% LT, tối đa +200%) và chuỗi 7 ngày (+2% Luck, tối đa +40%) kèm hệ số Role/Khung/Thiện Cảm.',
      guide: '/guides/#overview',
      kpi: {
        cooldown: 'Reset 00:00 UTC+7 mỗi ngày',
        daily_limit: '1 lần / ngày',
        cost_tax: 'Miễn phí',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_quests', 'public.user_roles', 'public.user_pets'],
        ram_cache: 'withGlobalUserLock(userId) chống điểm danh trùng',
      },
      pitfalls: [
        'Bỏ lỡ 1 ngày sẽ đứt chuỗi và đưa % Luck chuỗi về 0%.',
        'Đeo Khung Chân Thần / Hồn Nguyên và Role Tài Vận trước khi bấm /daily để tối ưu lượng LT nhận.',
      ],
      related: ['job', 'gieoque', 'thuongtra', 'buff'],
    },
    {
      id: 'job',
      name: '/job',
      group: 'Cơ Bản & Hồ Sơ',
      usage: '/job [nghe]',
      description: 'Làm việc vặt Tông Môn (6 nghề: Quét Sân, Rửa Bát, Tưới Cây, Giao Trà Sữa, Câu Cá, Tuần Tra) kiếm Linh Thạch & EXP Tu Sĩ. Bỏ trống để mở bảng trạng thái & Dropdown chọn nghề.',
      guide: '/guides/#economy',
      kpi: {
        cooldown: '60 phút / ca (1 giờ)',
        daily_limit: '8 ca / ngày (reset 00:00 UTC+7)',
        cost_tax: 'Miễn phí',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'nghe', type: 'Chuỗi (Choices)', required: false, desc: 'quet_san, rua_bat, tuoi_cay, giao_trasua, cau_ca, tuan_tra. Bỏ trống để mở bảng chọn.' },
      ],
      components: [
        { label: 'Chọn Nghề Làm Ngay', kind: 'select', style: 'select', permission: 'Chỉ người gọi lệnh', desc: 'Dropdown 6 công việc Tông Môn hiển thị tiền công, EXP và thời gian hồi.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_quests', 'public.user_pets'],
        ram_cache: 'withGlobalUserLock(userId)',
      },
      pitfalls: [
        'Dùng Quà Lưu Niệm Kem Tuyết Thanh Mát từ /quanli giúp +10% sản lượng /job kế tiếp.',
      ],
      related: ['daily', 'farm', 'quanli', 'nhiemvu'],
    },
    {
      id: 'updates',
      name: '/updates',
      group: 'Cơ Bản & Hồ Sơ',
      usage: '/updates [phien_ban]',
      description: 'Xem nhật ký cập nhật các phiên bản SuMi Family, lật từng trang chi tiết tính năng và bấm nhận Gói Quà Mở Bản (Linh Thạch, Tinh Thạch, Đan Dược, Quỹ Ví Bé).',
      guide: '/guides/#changelogs',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Nhận quà 1 lần / phiên bản',
        cost_tax: 'Miễn phí',
        requirement: 'Mọi Tu Sĩ',
      },
      params: [
        { name: 'phien_ban', type: 'Chuỗi (Choices)', required: false, desc: 'Chọn mã phiên bản muốn xem lại (mặc định: phiên bản mới nhất).' },
      ],
      components: [
        { label: 'Xác Nhận Phiên Bản (+Quà)', kind: 'button', style: 'success', permission: 'Chỉ người gọi lệnh', desc: 'Nhận trọn bộ quà mở bản và mở khóa cổng Update Ack Gate cho các lệnh gameplay.' },
        { label: 'Trang Trước / Trang Sau', kind: 'button', style: 'secondary', permission: 'Chỉ người gọi lệnh', desc: 'Chuyển trang trong các bản cập nhật lớn chia nhiều phần.' },
        { label: 'Chọn Phiên Bản Lịch Sử', kind: 'select', style: 'select', permission: 'Chỉ người gọi lệnh', desc: 'Xem nhanh nhật ký các bản v1.1 -> v2.2.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_inventory', 'public.user_quanli_profiles'],
        ram_cache: 'CAS trên users.last_seen_update_version chống nhận quà đúp',
      },
      pitfalls: [
        'Khi ra bản mới, các lệnh gameplay sẽ hiện nút Xác Nhận Cập Nhật trước 1 lần để đảm bảo bạn không bỏ lỡ quà.',
      ],
      related: ['wiki', 'profile', 'daily'],
    },
    {
      id: 'wiki',
      name: '/wiki',
      group: 'Cơ Bản & Hồ Sơ',
      usage: '/wiki',
      description: 'Mở cổng liên kết 6 chuyên trang Web Wiki chính thức tại wiki.thodong.com (Từ Điển Codex, Cẩm Nang, Thuật Ngữ, Danh Bạ Lệnh, Phố /quanli và Tiên Phủ /me).',
      guide: '/guides/#overview',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Mọi Tu Sĩ',
      },
      params: [],
      components: [
        { label: 'Từ Điển Codex', kind: 'link', style: 'link', permission: 'Ai cũng bấm được', desc: 'Mở https://wiki.thodong.com/ trên trình duyệt.' },
        { label: 'Hướng Dẫn Chơi', kind: 'link', style: 'link', permission: 'Ai cũng bấm được', desc: 'Mở https://wiki.thodong.com/guides/.' },
        { label: 'Thuật Ngữ & Chiến Đấu', kind: 'link', style: 'link', permission: 'Ai cũng bấm được', desc: 'Mở https://wiki.thodong.com/glossary/.' },
        { label: 'Danh Bạ Lệnh', kind: 'link', style: 'link', permission: 'Ai cũng bấm được', desc: 'Mở https://wiki.thodong.com/commands/.' },
        { label: 'Phố /quanli', kind: 'link', style: 'link', permission: 'Ai cũng bấm được', desc: 'Mở https://wiki.thodong.com/quanli/.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['Dữ liệu tĩnh JSON đồng bộ R2 & Cloudflare Pages'],
        ram_cache: 'Edge CDN cache + cache-busting ?v=<dataHash>',
      },
      pitfalls: [
        'Từ Ver 2.1, toàn bộ thư viện ảnh 231 Pet / 304 Pháp Bảo / 204 Lãnh Địa đã chuyển sang Web Wiki cho nhẹ và nét hơn.',
      ],
      related: ['info', 'updates', 'quanli'],
    },
    {
      id: 'top',
      name: '/top',
      group: 'Cơ Bản & Hồ Sơ',
      usage: '/top [bang_xep_hang]',
      description: 'Xem Bảng Xếp Hạng toàn server SuMi Family theo 5 hạng mục: Cảnh Giới (Cấp/EXP), Tổng Lực Chiến, Phú Hộ Linh Thạch, Cặp Đôi Tiên Lữ và Đấu Trường Tuần.',
      guide: '/guides/#realms',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Mọi Tu Sĩ',
      },
      params: [
        { name: 'bang_xep_hang', type: 'Chuỗi (Choices)', required: false, desc: 'level (Cấp), power (Lực Chiến), linh_thach (Tài Phú), marry (Tiên Lữ), bet (Cá Cược).' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_pets', 'public.clans'],
        ram_cache: 'Tự động tổng kết Top 10 Lực Chiến tuần vào 19:00 Chủ Nhật UTC+7',
      },
      pitfalls: [
        'Tài khoản có danh hiệu Độc Bản riêng không làm méo bảng xếp hạng công khai của người chơi thường.',
      ],
      related: ['profile', 'rank', 'giatoc', 'marry'],
    },

    // =========================================================================
    // 2. LINH THÚ & TRANG BỊ (17)
    // =========================================================================
    {
      id: 'inv',
      name: '/inv',
      group: 'Linh Thú & Trang Bị',
      usage: '/inv',
      description: 'Mở Túi Đồ Tiên Giới 2x3 hiển thị Pet, Pháp Bảo, Lãnh Địa, Roles, Tiêu Hao và chuyển 1 chạm giữa Bộ 1 / Bộ 2 / Bộ 3 tự động lưu.',
      guide: '/guides/#equipment',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [],
      components: [
        { label: 'Bộ 1 / Bộ 2 / Bộ 3', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Chuyển nhanh giữa 3 bộ Loadout (Pet + 3 Pháp Bảo + 3 Lãnh Địa), tự động đồng bộ.' },
        { label: 'Tab Linh Thú / Pháp Bảo / Vật Phẩm / Roles', kind: 'button', style: 'secondary', permission: 'Chỉ người gọi lệnh', desc: 'Xem chi tiết từng ngăn túi đồ ngay trong cùng 1 tin nhắn.' },
        { label: 'Trang Trước / Trang Sau', kind: 'button', style: 'secondary', permission: 'Chỉ người gọi lệnh', desc: 'Lật trang khi kho vượt quá 15 món.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_loadouts', 'public.user_pets', 'public.user_pet_items', 'public.user_domains', 'public.user_inventory', 'public.user_roles'],
        ram_cache: 'inventoryCache (tự động invalidate sau khi đổi Bộ, tách đồ, cường hóa)',
      },
      pitfalls: [
        'Nếu một Bộ đang có Pet/đồ đi /explorer thì Bộ đó bị khóa; hãy chuyển sang Bộ 2 hoặc Bộ 3 để đánh /battle và leo Tháp bình thường.',
      ],
      related: ['linhthu', 'phapbao', 'linhvuc', 'testbuild'],
    },
    {
      id: 'info',
      name: '/info',
      group: 'Linh Thú & Trang Bị',
      usage: '/info <ten_hoac_ma>',
      description: 'Tra cứu trực tiếp thẻ ảnh & chỉ số gốc của Linh Thú, Pháp Bảo, Lãnh Địa, Role hoặc Vật Phẩm theo Tên, Mã ID hoặc Emoji; có nút chuyển form Bản Gốc / Chân Thần / Hồn Nguyên.',
      guide: '/guides/#pets',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Mọi Tu Sĩ',
      },
      params: [
        { name: 'ten_hoac_ma', type: 'Chuỗi', required: true, desc: 'Tên tiếng Việt, mã ID (vd: cuu_thien_loi_phuong, weapon_mythic_1) hoặc tag Emoji.' },
      ],
      components: [
        { label: 'Bản Gốc', kind: 'button', style: 'secondary', permission: 'Chỉ người gọi lệnh', desc: 'Hiển thị ảnh & chỉ số dạng gốc của Linh Thú / Vũ Khí.' },
        { label: 'Chân Thần', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Xem Splash Art Chân Thần và kỹ năng Ultimate (40/91 Pet & 30 Vũ Khí).' },
        { label: 'Hồn Nguyên', kind: 'button', style: 'danger', permission: 'Chỉ người gọi lệnh', desc: 'Xem dạng tối cao Hồn Nguyên (31 Pet) kèm Thần Kỹ Sáng Thế Genesis.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.user_pets', 'public.user_pet_items', 'public.user_domains'],
        ram_cache: 'staticAssetCacheService (RAM LRU cho thẻ ảnh /info & owner revision)',
      },
      pitfalls: [
        'Với đồ Độc Nhất toàn server, thẻ /info còn hiển thị tên chủ nhân đang sở hữu thực tế.',
      ],
      related: ['wiki', 'tienhoa', 'equip', 'linhthu'],
    },
    {
      id: 'pet',
      name: '/pet',
      group: 'Linh Thú & Trang Bị',
      usage: '/pet',
      description: 'Mở Hub Thiện Cảm & Tâm Tình AI với Linh Thú Chính: 6 hành động chăm sóc, Tặng Quà nâng bậc (tới 10/10), Trò Chuyện AI Gemini và xem 5 Buff tuyến tính đang kích hoạt.',
      guide: '/guides/#pets',
      kpi: {
        cooldown: 'Chăm tay: 30 giây / lần',
        daily_limit: 'Chăm tay: 8 lần/ngày • Quà thường: 300đ/ngày • AI Chat: 5-10 lượt/ngày',
        cost_tax: 'Miễn phí (tặng quà tiêu hao vật phẩm trong túi)',
        requirement: 'Đã xác nhận /updates & đang có Linh Thú',
      },
      params: [],
      components: [
        { label: 'Xoa Đầu / Ôm Ấp / Cho Ăn / Chải Lông / Chơi Đùa / Ngủ Cùng', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Tăng +15đ Thiện Cảm mỗi lượt (Bậc 4+ lượt đầu ngày rơi Quà Đồng Hành).' },
        { label: 'Trò Chuyện', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Mở Modal nhập lời nhắn để AI Gemini hoặc kho 2.800 câu thoại đáp lại.' },
        { label: 'Tặng Quà', kind: 'button', style: 'success', permission: 'Chỉ người gọi lệnh', desc: 'Mở menu chọn 6 loại quà (Linh Quả, Đan Tinh Hoa, TT, Mảnh Hỗn Độn, Hồng Mông).' },
      ],
      modals_storage: {
        modal_inputs: [
          { field: 'Lời nhắn gửi đến Linh Thú', format: 'Chuỗi 1-300 ký tự', desc: 'Nội dung tâm sự để AI phản hồi theo tính cách & chủng loài Pet.' },
          { field: 'Số lượng muốn tặng', format: 'Số nguyên >= 1', desc: 'Nhập số lượng quà tặng sau khi chọn từ Dropdown.' },
        ],
        db_tables: ['public.user_pets', 'public.user_inventory', 'public.pet_chat_history'],
        ram_cache: 'withGlobalUserLock(userId); AI history tỉa nền 10 lượt gần nhất',
      },
      pitfalls: [
        'Mảnh Tinh Hoa Hỗn Độn (+350đ) và Hồng Mông Tiến Hóa Tinh (+1.800đ) KHÔNG bị giới hạn trần 300đ/ngày.',
        'Muốn chọn Role quản lý bằng Pet cũ, dùng lệnh /pet_role (đã tách riêng khỏi /pet từ Ver 1.8).',
      ],
      related: ['upgrade', 'tienhoa', 'frames', 'pet_role'],
    },
    {
      id: 'linhthu',
      name: '/linhthu',
      group: 'Linh Thú & Trang Bị',
      usage: '/linhthu [hanh_dong] [linh_thu] [trang]',
      description: 'Quản lý kho Linh Thú sở hữu: xem danh sách kèm thanh EXP Lv.1-100, phẩm cấp, Sao, Khắc Ấn và đổi nhanh Linh Thú xuất trận vào Bộ Loadout hiện tại.',
      guide: '/guides/#pets',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'hanh_dong', type: 'Chuỗi (Choices)', required: false, desc: 'list (Xem kho, mặc định) hoặc active (Xuất trận ngay).' },
        { name: 'linh_thu', type: 'Chuỗi', required: false, desc: 'Mã pet_type, UID số #ID hoặc tên Linh Thú muốn xuất trận.' },
        { name: 'trang', type: 'Số nguyên', required: false, desc: 'Số trang mở nhanh (mặc định: 1).' },
      ],
      components: [
        { label: 'Trang Trước / Trang Sau', kind: 'button', style: 'secondary', permission: 'Chỉ người gọi lệnh', desc: 'Lật trang xem toàn bộ Linh Thú trong kho.' },
        { label: 'Chọn Xuất Trận', kind: 'select', style: 'select', permission: 'Chỉ người gọi lệnh', desc: 'Đổi Pet Chính đang xuất trận trên Bộ hiện tại.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.user_pets', 'public.user_loadouts', 'public.user_shops'],
        ram_cache: 'Đổi Pet Chính tự động chốt sổ /quanli trước để chống lách hệ số Pet',
      },
      pitfalls: [
        'Từ Ver 1.8, chức năng nâng Cấp (Lv) và Sao đã chuyển sang /upgrade.',
        'Pet đang đi /explorer hoặc đang đứng Nhân Viên /quanli phải hoàn tất/rút về trước khi đổi chéo vào slot xung đột.',
      ],
      related: ['upgrade', 'pet', 'inv', 'tienhoa'],
    },
    {
      id: 'phapbao',
      name: '/phapbao',
      group: 'Linh Thú & Trang Bị',
      usage: '/phapbao [o_trang_bi] [sap_xep] [trang]',
      description: 'Xem toàn bộ Kho Pháp Bảo sở hữu (Vũ Khí, Bảo Ngọc, Chiến Hồn) đầy đủ trang bị 1/2/3+, hỗ trợ lọc theo Ô Trang Bị và sắp xếp theo Phẩm Chất / Khắc Ấn.',
      guide: '/guides/#equipment',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'o_trang_bi', type: 'Chuỗi (Choices)', required: false, desc: 'all, weapon (Vũ Khí), gem (Bảo Ngọc), soul (Chiến Hồn).' },
        { name: 'sap_xep', type: 'Chuỗi (Choices)', required: false, desc: 'rarity (Phẩm chất) hoặc enchant (Bậc Khắc Ấn).' },
        { name: 'trang', type: 'Số nguyên', required: false, desc: 'Số trang muốn xem (mặc định: 1).' },
      ],
      components: [
        { label: 'Lọc Vũ Khí / Bảo Ngọc / Chiến Hồn', kind: 'button', style: 'secondary', permission: 'Chỉ người gọi lệnh', desc: 'Chuyển nhanh bộ lọc từng ô trang bị và xem trang trước/sau.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.user_pet_items', 'public.user_loadouts'],
        ram_cache: 'inventoryCache',
      },
      pitfalls: [
        'Quay trùng cùng mã Pháp Bảo sẽ tự cộng số lượng và kế thừa bậc Khắc Ấn cao nhất.',
      ],
      related: ['equip', 'unequip', 'enchant', 'dismantle'],
    },
    {
      id: 'linhvuc',
      name: '/linhvuc',
      group: 'Linh Thú & Trang Bị',
      usage: '/linhvuc [hanh_dong] [tab] [ma_id]',
      description: 'Quản lý kho và trang bị 3 tầng Lãnh Địa (Linh Vực, Thần Thức, Thần Cảnh — kích hoạt từ Hiệp 2 trong chiến đấu). Hỗ trợ lọc từng loại, phân trang và mặc/tháo nhanh.',
      guide: '/guides/#domains',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'hanh_dong', type: 'Chuỗi (Choices)', required: false, desc: 'view (mặc định), equip, unequip, dismantle.' },
        { name: 'tab', type: 'Chuỗi (Choices)', required: false, desc: 'overview, domain (Linh Vực), sense (Thần Thức), realm (Thần Cảnh).' },
        { name: 'ma_id', type: 'Chuỗi', required: false, desc: 'Mã UID Lãnh Địa để trang bị/phân rã hoặc tên slot khi tháo (domain/sense/realm/all).' },
      ],
      components: [
        { label: 'Linh Vực / Thần Thức / Thần Cảnh', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Chuyển tab lọc theo từng tầng Lãnh Địa và phân trang.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.user_domains', 'public.user_loadouts'],
        ram_cache: 'withGlobalUserLock(userId) khi equip/dismantle',
      },
      pitfalls: [
        'Hãy chọn Linh Vực có hệ khớp với Pet chính hoặc Bộ Set để hưởng trọn hiệu ứng và Đạo Áp.',
      ],
      related: ['roll', 'equip', 'inv', 'battle'],
    },
    {
      id: 'roles',
      name: '/roles',
      group: 'Linh Thú & Trang Bị',
      usage: '/roles [loc] [sap_xep] [trang]',
      description: 'Xem danh sách toàn bộ Role Quyền Năng đang sở hữu (không rút gọn), lọc theo trạng thái Đang Đeo / Chưa Đeo / Vĩnh Viễn / Có Thời Hạn và số Slot Role đang mở.',
      guide: '/guides/#roles',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'loc', type: 'Chuỗi (Choices)', required: false, desc: 'all, equipped, unequipped, permanent, timed.' },
        { name: 'sap_xep', type: 'Chuỗi (Choices)', required: false, desc: 'equipped_desc, rarity_desc, expiry_asc.' },
        { name: 'trang', type: 'Số nguyên', required: false, desc: 'Số trang muốn xem (1, 2, 3...).' },
      ],
      components: [
        { label: 'Bộ Lọc Role & Chuyển Trang', kind: 'select', style: 'select', permission: 'Chỉ người gọi lệnh', desc: 'Lọc nhanh đang đeo / vĩnh viễn / tạm thời ngay trên bảng.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.user_roles', 'public.users'],
        ram_cache: 'Tự dọn Role hết hạn theo lịch nền',
      },
      pitfalls: [
        'Số Slot Role mở tối đa 5 ô theo Cảnh Giới (Lv.1/20/40/60/80). Nếu dùng /doiqua làm tụt cấp dưới mốc, Role slot vượt trần sẽ tự động bị tháo.',
      ],
      related: ['equip', 'unequip', 'buff', 'roll'],
    },
    {
      id: 'frames',
      name: '/frames',
      group: 'Linh Thú & Trang Bị',
      usage: '/frames [loai] [sap_xep] [trang]',
      description: 'Xem kho Khung Avatar & Ảnh Nền ĐÃ SỞ HỮU (tách riêng 2 tab, sắp xếp hạng Cao->Thấp), kèm nút Trang Bị Bằng ID và Xem Trước Viền Chân Thần Bậc 10.',
      guide: '/guides/#realms',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'loai', type: 'Chuỗi (Choices)', required: false, desc: 'frames (Khung Viền) hoặc backgrounds (Ảnh Nền).' },
        { name: 'sap_xep', type: 'Chuỗi (Choices)', required: false, desc: 'rarity_desc (Cao -> Thấp) hoặc rarity_asc (Thấp -> Cao).' },
        { name: 'trang', type: 'Chuỗi', required: false, desc: 'Số trang (mặc định: 1).' },
      ],
      components: [
        { label: 'Bộ Lọc Khung / Ảnh Nền & Hạng', kind: 'select', style: 'select', permission: 'Chỉ người gọi lệnh', desc: 'Chuyển tức thì giữa Khung Viền và Ảnh Nền theo thứ tự hạng.' },
        { label: 'Trang Trước / Trang Sau', kind: 'button', style: 'secondary', permission: 'Chỉ người gọi lệnh', desc: 'Chuyển trang danh sách đã sở hữu.' },
        { label: 'Trang Bị Bằng ID', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Mở Modal dán nhanh mã khung/nền để gọi /api/equip.' },
        { label: 'Xem Viền Bậc 10', kind: 'button', style: 'success', permission: 'Chỉ người gọi lệnh', desc: 'Mở Modal nhập tên Pet / UID để xem trước Khung Chân Thần Bậc 10.' },
      ],
      modals_storage: {
        modal_inputs: [
          { field: 'Dán Mã ID (từ bảng /frames)', format: 'ID hợp lệ (vd: jade_lotus, bg_15...)', desc: 'Trang bị thẳng Khung Avatar hoặc Ảnh Nền vào hồ sơ.' },
          { field: 'Tên Pet, mã pet_type hoặc UID Pet', format: 'Chuỗi 1-100 ký tự', desc: 'Xem trước ảnh ghép Avatar + Viền Chân Thần Bậc 10 của loài Pet đó.' },
        ],
        db_tables: ['public.user_frames', 'public.user_backgrounds', 'public.users'],
        ram_cache: 'framePreviewCache (LRU RAM)',
      },
      pitfalls: [
        'Khung Chân Thần (+50% EXP & Daily LT) chỉ mở vĩnh viễn khi Pet tiến hóa Chân Thần VÀ đạt Thiện Cảm Bậc 10/10.',
      ],
      related: ['equip', 'profile', 'pet', 'tienhoa'],
    },
    {
      id: 'upgrade',
      name: '/upgrade',
      group: 'Linh Thú & Trang Bị',
      usage: '/upgrade [loai] [muc_tieu] [linh_thu]',
      description: 'Nâng cấp Level Linh Thú (Lv.1 -> Lv.100) bằng 4 phương án (Linh Thạch, Linh Quả 8 EXP, Thanh Tâm Đan +1.200 EXP, Hồng Mông Tạo Hóa Đan +3.000 EXP) hoặc Đột Phá Sao (1 Sao -> 10 Sao).',
      guide: '/guides/#pets',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'LT giảm theo % thanh EXP sẵn có; hoặc tốn Linh Quả / Đan / Tinh Thạch Sao',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'loai', type: 'Chuỗi (Choices)', required: false, desc: 'level (Nâng Cấp) hoặc star (Đột Phá Sao).' },
        { name: 'muc_tieu', type: 'Số nguyên', required: false, desc: 'Cấp hoặc Sao mục tiêu muốn đạt tới (mặc định +1 bậc).' },
        { name: 'linh_thu', type: 'Chuỗi', required: false, desc: 'Tên hoặc mã ID Linh Thú (bỏ trống = Pet Chính đang xuất trận).' },
      ],
      components: [
        { label: 'Nâng Bằng LT / Linh Quả / Thanh Tâm Đan / Tạo Hóa Đan', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: '4 nút phương án nâng Level mở Modal nhập số cấp/lượng.' },
        { label: 'Đột Phá Sao', kind: 'button', style: 'success', permission: 'Chỉ người gọi lệnh', desc: 'Mở Modal chọn số Sao mục tiêu (dùng Tinh Thạch Nâng Sao).' },
      ],
      modals_storage: {
        modal_inputs: [
          { field: 'Số Cấp hoặc Số lượng vật phẩm', format: 'Số nguyên dương', desc: 'Nhập mục tiêu muốn nâng cho Linh Thú.' },
        ],
        db_tables: ['public.user_pets', 'public.users', 'public.user_inventory'],
        ram_cache: 'withGlobalUserLock(userId); tính % EXP Thiện Cảm tăng tốc',
      },
      pitfalls: [
        'Buff +EXP từ Role/Cảnh Giới chỉ áp dụng cho Tu Sĩ, KHÔNG cộng vào EXP nâng Pet; riêng Thiện Cảm Pet cộng tới +30% EXP cho /upgrade.',
      ],
      related: ['pet', 'linhthu', 'luyendan', 'tienhoa'],
    },
    {
      id: 'tienhoa',
      name: '/tienhoa',
      group: 'Linh Thú & Trang Bị',
      usage: '/tienhoa [che_do] [linh_thu] [muc_phi]',
      description: 'Điện Tiến Hóa Chân Thần & Đột Phá Hồn Nguyên 4 tab tiếng Việt: (1) Tiến Hóa Pet (Lv.40 & 8 Sao + 2 Hồng Mông Tinh), (2) Vũ Khí Chân Thần, (3) Đột Phá Hồn Nguyên (31 Pet), (4) Chế Tạo Hồng Mông Tinh.',
      guide: '/guides/#tienhoa',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Pet: 2 Hồng Mông + 1.000-9.000 LT (60%-100%); Hồn Nguyên: 1 Đạo Tinh + 5 Hồng Mông',
        requirement: 'Đã xác nhận /updates; Chân Thần cần Lv.40 + 8 Sao; Hồn Nguyên cần Lv.100 + 10 Sao + Bậc 9',
      },
      params: [
        { name: 'che_do', type: 'Chuỗi (Choices)', required: false, desc: 'xem (Mở Hub 4 Tab, mặc định), tienhoa (Nhanh Pet), chetao (Nhanh Đá).' },
        { name: 'linh_thu', type: 'Chuỗi', required: false, desc: 'Mã/UID Linh Thú hoặc Đồ Thần Thoại thường làm phôi chế đá.' },
        { name: 'muc_phi', type: 'Chuỗi (Choices)', required: false, desc: 'Gói phí LT Tiến Hóa Pet: 1000, 3000, 5000, 7000, 9000 (mặc định 9000 = 100%).' },
      ],
      components: [
        { label: 'Tiến Hóa Pet / Vũ Khí Chân Thần / Đột Phá Hồn Nguyên / Chế Tạo Đá', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: '4 Tab điều hướng tiếng Việt rõ ràng, hiển thị đủ 6 loại đá.' },
        { label: 'Xác Nhận Rèn / Đột Phá', kind: 'button', style: 'danger', permission: 'Chỉ người gọi lệnh', desc: 'Xác nhận 2 bước trước khi hiến phôi Thần Thoại hoặc đột phá.' },
      ],
      modals_storage: {
        modal_inputs: [
          { field: 'Mã/Tên Linh Thú hoặc Vũ Khí', format: 'Chuỗi ID / Tên / #UID', desc: 'Chọn thực thể mục tiêu muốn tiến hóa hoặc hiến chế.' },
        ],
        db_tables: ['public.user_pets', 'public.user_pet_items', 'public.user_domains', 'public.user_inventory', 'public.users'],
        ram_cache: 'withGlobalUserLock(userId); kiểm tra khóa bận /explorer trước khi hiến phôi',
      },
      pitfalls: [
        'Nếu chọn gói phí < 9.000 LT và bị xịt khi Tiến Hóa Pet, bạn CHỈ mất LT, không mất 2 Hồng Mông Tiến Hóa Tinh.',
        'Đồ đang đi /explorer không thể dùng làm phôi chế đá.',
      ],
      related: ['upgrade', 'pet', 'dungeon', 'info'],
    },
    {
      id: 'equip',
      name: '/equip',
      group: 'Linh Thú & Trang Bị',
      usage: '/equip <ma_id>',
      description: 'Trang bị nhanh 1 chạm bằng đúng 1 tham số: tự động nhận diện Pháp Bảo, Role Quyền Năng, Ảnh Nền, Khung Avatar, Danh Hiệu (title:Ten Moi) hoặc Đan/Thuốc tiêu hao.',
      guide: '/guides/#equipment',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Đã xác nhận /updates & đang sở hữu món đồ',
      },
      params: [
        { name: 'ma_id', type: 'Chuỗi', required: true, desc: 'Mã UID, tag Emoji, Role ID hoặc Tên món (đổi danh hiệu: title:Tên Mới).' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_pet_items', 'public.user_roles', 'public.user_frames', 'public.user_backgrounds', 'public.user_loadouts'],
        ram_cache: 'withGlobalUserLock(userId); wait 1s đồng bộ Role Discord qua role_add',
      },
      pitfalls: [
        'Lệnh /equip chỉ nhận đúng 1 tham số ma_id; muốn dùng nhiều thẻ tiêu hao cùng lúc hãy ưu tiên lệnh /use.',
        'Khung Chân Thần (frame_bond_*) giữ nguyên tiền tố frame_, copy đúng ID từ /frames.',
      ],
      related: ['unequip', 'frames', 'phapbao', 'use'],
    },
    {
      id: 'unequip',
      name: '/unequip',
      group: 'Linh Thú & Trang Bị',
      usage: '/unequip <loai> <ma_id>',
      description: 'Tháo Pháp Bảo (weapon/gem/soul), Role Quyền Năng, Ảnh Nền hoặc Khung Avatar hiện đang đeo trên Bộ Loadout / Hồ sơ về trạng thái mặc định.',
      guide: '/guides/#equipment',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'loai', type: 'Chuỗi (Choices)', required: true, desc: 'item (Pháp Bảo), role (Role Quyền Năng), background (Ảnh Nền), frame (Khung).' },
        { name: 'ma_id', type: 'Chuỗi', required: true, desc: 'Mã ID món cần tháo hoặc tên slot (vd: weapon, gem, soul, default).' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_pet_items', 'public.user_roles', 'public.user_loadouts'],
        ram_cache: 'withGlobalUserLock(userId); đồng bộ gỡ Role Discord',
      },
      pitfalls: [
        'Tháo Pháp Bảo đang gắn trên Bộ bận /explorer sẽ bị chặn đến khi chuyến thám hiểm kết thúc.',
      ],
      related: ['equip', 'inv', 'phapbao', 'roles'],
    },
    {
      id: 'enchant',
      name: '/enchant',
      group: 'Linh Thú & Trang Bị',
      usage: '/enchant <loai> <muc_tieu>',
      description: 'Cường hóa Khắc Ấn bậc D -> S (D -> C -> B -> A -> S; +0% / +8% / +18% / +32% / +50% toàn chỉ số) cho cả Linh Thú và Pháp Bảo bằng Đá Khắc Ấn + LT (hoặc Tuyệt Ấn Thạch 100%).',
      guide: '/guides/#equipment',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Đá Khắc Ấn + Linh Thạch theo bậc (hoặc 1 Tuyệt Ấn Thạch, 0 LT)',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'loai', type: 'Chuỗi (Choices)', required: true, desc: 'pet (Linh Thú) hoặc item (Pháp Bảo).' },
        { name: 'muc_tieu', type: 'Chuỗi', required: true, desc: 'Mã ID, Emoji hoặc tên (vd: active, weapon, hoa_thach_nham_nham).' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.user_pets', 'public.user_pet_items', 'public.user_inventory', 'public.users'],
        ram_cache: 'withGlobalUserLock(userId); cộng dồn +5% Pity mỗi lần trượt và không tụt bậc',
      },
      pitfalls: [
        'Khắc Ấn tối đa là bậc S (+50%) áp dụng cho cả Linh Thú & Pháp Bảo; thất bại KHÔNG bao giờ bị tụt bậc.',
        'Nên giữ Thiên Đạo Tuyệt Ấn Thạch (0.5% rơi /explorer) để đập phát cuối A -> S 100%.',
      ],
      related: ['phapbao', 'linhthu', 'explorer', 'exchange'],
    },
    {
      id: 'dismantle',
      name: '/dismantle',
      group: 'Linh Thú & Trang Bị',
      usage: '/dismantle <ma_id> [loai]',
      description: 'Phân rã Role, Pháp Bảo hoặc Linh Thú dư để thu hồi Linh Thạch (20%-25% giá Shop hoặc theo bậc Gacha). Hỗ trợ nhiều ID cách nhau dấu phẩy, all_dup, all_common/rare/epic.',
      guide: '/guides/#equipment',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí (thu hồi LT; hoàn 100% Ví Bé nếu phân rã Pet có wallet_lt)',
        requirement: 'Đã xác nhận /updates; không phân rã đồ đang xuất trận/thám hiểm',
      },
      params: [
        { name: 'ma_id', type: 'Chuỗi', required: true, desc: 'Mã ID, Emoji, id1,id2, all_dup (chỉ bản trùng), all_common, all_rare, all_epic hoặc Slot #1-5.' },
        { name: 'loai', type: 'Chuỗi (Choices)', required: false, desc: 'role, item hoặc pet (bỏ trống tự nhận diện).' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.user_pets', 'public.user_pet_items', 'public.user_roles', 'public.user_loadouts', 'public.users'],
        ram_cache: 'withGlobalUserLock(userId); tự dọn stale ID trong user_loadouts & invalidate cache',
      },
      pitfalls: [
        '/dismantle all_dup tự động khóa bảo vệ Pet từ bậc Thần Thoại trở lên và Pet/đồ đang bận /explorer hoặc làm Nhân Viên /quanli.',
      ],
      related: ['autosell', 'inv', 'phapbao', 'linhthu'],
    },
    {
      id: 'autosell',
      name: '/autosell',
      group: 'Linh Thú & Trang Bị',
      usage: '/autosell',
      description: 'Cấu hình bộ lọc Tự Động Bán đồ Phàm Phẩm / Linh Phẩm / Tiên Phẩm ngay khi quay /roll (luôn khóa bảo vệ an toàn 100% Thần Thoại & Độc Nhất).',
      guide: '/guides/#equipment',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [],
      components: [
        { label: 'Bật/Tắt Tự Bán Phàm / Linh / Tiên Phẩm', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Bấm bật hoặc tắt từng ngưỡng phẩm chất tự động thanh lý khi /roll.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users'],
        ram_cache: 'users.autosell_config JSONB',
      },
      pitfalls: [
        'Lệnh /autoroll có tùy chọn tu_ban_rac để ghi đè tạm thời cấu hình /autosell trong riêng phiên quay đó.',
      ],
      related: ['roll', 'autoroll', 'dismantle'],
    },
    {
      id: 'use',
      name: '/use',
      group: 'Linh Thú & Trang Bị',
      usage: '/use [vat_pham] [nhom] [so_luong]',
      description: 'Sử dụng trực tiếp các vật phẩm tiêu hao: Thẻ Triệu Hồi Độc Nhất, Thẻ Chọn Thần Thoại, Thẻ Thiện Cảm Linh Thú (+250đ), Đan/Thuốc tăng lực, Thẻ Reset Tháp và Thẻ Auto Farm.',
      guide: '/guides/#economy',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Thẻ Thiện Cảm: 1 thẻ/ngày',
        cost_tax: 'Tiêu hao vật phẩm trong túi',
        requirement: 'Đã xác nhận /updates & có vật phẩm trong túi',
      },
      params: [
        { name: 'vat_pham', type: 'Chuỗi', required: false, desc: 'Mã item_id hoặc tên thẻ (vd: unique_selector_card, pet_bond_card). Bỏ trống để xem túi đồ khả dụng.' },
        { name: 'nhom', type: 'Chuỗi (Choices)', required: false, desc: 'pet, weapon, gem, soul, domain, sense, realm (chỉ dùng cho Thẻ Độc Nhất / Thẻ Chọn Thần Thoại).' },
        { name: 'so_luong', type: 'Chuỗi', required: false, desc: 'Số lượng muốn dùng (mặc định: 1).' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.user_inventory', 'public.user_pets', 'public.user_pet_items', 'public.user_domains', 'public.users'],
        ram_cache: 'withGlobalUserLock(userId); có fallback retry 23505 nếu trúng Độc Nhất vừa có chủ',
      },
      pitfalls: [
        'Bỏ trống vat_pham sẽ mở giao diện xem toàn bộ vật phẩm tiêu hao đang có trong kho.',
      ],
      related: ['equip', 'shop_dacbiet', 'bet', 'pet'],
    },
    {
      id: 'pet_role',
      name: '/pet_role',
      group: 'Linh Thú & Trang Bị',
      usage: '/pet_role [thao_tac] [role_id]',
      description: 'Lệnh quản lý Role Discord gắn kèm đặc quyền (tách riêng từ /pet cũ ở Ver 1.8 để nhường tên /pet cho Hub Thiện Cảm Linh Thú).',
      guide: '/guides/#roles',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Thành viên đủ điều kiện Role server',
      },
      params: [
        { name: 'thao_tac', type: 'Chuỗi', required: false, desc: 'Xem hoặc chọn Role chức năng được cấp phép.' },
        { name: 'role_id', type: 'Chuỗi', required: false, desc: 'ID hoặc tên Role muốn kích hoạt/thu hồi.' },
      ],
      components: [
        { label: 'Chọn Role Kích Hoạt', kind: 'select', style: 'select', permission: 'Chỉ người gọi lệnh', desc: 'Cấp hoặc gỡ Role tương ứng trên Discord.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_roles'],
        ram_cache: 'role_add / role_remove qua BotGhost',
      },
      pitfalls: [
        'Đừng nhầm /pet_role với /pet (chăm sóc Linh Thú) hay /roles (40 Role Quyền Năng Gacha).',
      ],
      related: ['pet', 'roles', 'equip'],
    },

    // =========================================================================
    // 3. CHIẾN ĐẤU & THÍ LUYỆN (7)
    // =========================================================================
    {
      id: 'battle',
      name: '/battle',
      group: 'Chiến Đấu & Thí Luyện',
      usage: '/battle [doi_thu]',
      description: 'Thách đấu PvP 1v1 với Đạo Hữu khác (thưởng thắng 40-50 LT, người bị đánh thua không mất LT) hoặc bỏ trống để đấu PvE Tự Do (+10/-5 LT). Xuất thẻ ảnh Final + Web Battle Log lưu 6 giờ.',
      guide: '/guides/#battle',
      kpi: {
        cooldown: '15 giây / trận',
        daily_limit: 'PvP: 15 trận/ngày • PvE Tự Do: 25 trận/ngày',
        cost_tax: 'PvP: người thách đấu thua -5 LT; PvE: +10/-5 LT',
        requirement: 'Đã xác nhận /updates; Pet Chính không bị Đình Công (100%)',
      },
      params: [
        { name: 'doi_thu', type: 'Người dùng (User)', required: false, desc: 'Chọn Đạo Hữu để PvP; bỏ trống để đấu máy PvE Tự Do.' },
      ],
      components: [
        { label: 'Xem Nhật Ký Trận Đấu', kind: 'link', style: 'link', permission: 'Ai cũng bấm được', desc: 'Mở trang Web Battle Log xem chi tiết toàn bộ 30 hiệp, DoT, Khiên & Ultimate (lưu 6 giờ).' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_pets', 'public.user_pet_items', 'public.user_domains', 'public.battle_logs'],
        ram_cache: 'battleLogStore (RAM LRU + Supabase TTL 6 giờ) & pre-rendered Final WebP buffer',
      },
      pitfalls: [
        'Nhật ký trận đấu Web Battle Log chỉ lưu trữ trong vòng 6 giờ trước khi tự động hết hạn.',
        'Nếu Pet Chính chạm 100% Khó Chịu (Đình Công), cần vào /quanli dùng Bồi Thường Khẩn trước khi đánh.',
      ],
      related: ['testbuild', 'linhmach', 'nhiemvu', 'dungeon'],
    },
    {
      id: 'testbuild',
      name: '/testbuild',
      group: 'Chiến Đấu & Thí Luyện',
      usage: '/testbuild [bo_1] [bo_2] [che_do]',
      description: 'Đấu thử miễn phí so kèo trực tiếp giữa Bộ 1 / Bộ 2 / Bộ 3 của chính bạn theo chế độ 1 Trận (kèm Battle Card + Web Log 6 giờ) hoặc 10 Trận (cân bằng 5 lượt đi trước mỗi bên).',
      guide: '/guides/#battle',
      kpi: {
        cooldown: '10 giây',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí (0 LT, không tính Thiện Cảm/Nhiệm Vụ)',
        requirement: 'Đã xác nhận /updates & có ít nhất 2 Bộ Loadout hợp lệ',
      },
      params: [
        { name: 'bo_1', type: 'Chuỗi (Choices)', required: false, desc: 'Chọn Bộ thứ nhất: 1 (Bộ 1), 2 (Bộ 2), 3 (Bộ 3). Mặc định Bộ 1.' },
        { name: 'bo_2', type: 'Chuỗi (Choices)', required: false, desc: 'Chọn Bộ thứ hai: 1, 2, 3. Mặc định Bộ 2.' },
        { name: 'che_do', type: 'Chuỗi (Choices)', required: false, desc: 'single (1 Trận Battle Card + Web Log) hoặc series10 (10 Trận thống kê winrate).' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.user_loadouts', 'public.user_pets', 'public.user_pet_items', 'public.user_domains'],
        ram_cache: 'cooldown Map 10s + battleLogStore (6 giờ) khi chọn 1 Trận',
      },
      pitfalls: [
        'Không dùng cho 2 Bộ chọn trùng nhau (vd Bộ 1 vs Bộ 1).',
      ],
      related: ['inv', 'battle', 'equip', 'linhvuc'],
    },
    {
      id: 'dungeon',
      name: '/dungeon',
      group: 'Chiến Đấu & Thí Luyện',
      usage: '/dungeon',
      description: 'Chinh phục Bí Cảnh Cổ Mộ 12 Tầng: đọc manh mối thần thức chọn 1 trong 3 cánh cửa ở tầng 1-11 (Rương Buff, Tinh Anh, Lữ Khách, Bẫy Độc) và hạ Trùm Cuối Tầng 12 kiếm Hồn Nguyên Đạo Tinh & Đá Tiến Hóa.',
      guide: '/guides/#battle',
      kpi: {
        cooldown: 'Không khóa giữa các bước',
        daily_limit: '2 lượt vào Bí Cảnh / ngày (reset 00:00 UTC+7)',
        cost_tax: 'Miễn phí (thắng giữ 100%, rút lui giữ 100%, thua giữ 50% LT & 100% Đá)',
        requirement: 'Đã xác nhận /updates; Pet Chính không Đình Công (100%)',
      },
      params: [],
      components: [
        { label: 'Tiến Vào Bí Cảnh', kind: 'button', style: 'success', permission: 'Chỉ người gọi lệnh', desc: 'Khởi tạo lượt chạy Tầng 1/12 với snapshot chỉ số Bộ đang mặc.' },
        { label: 'Cửa 1 / Cửa 2 / Cửa 3', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: '1-click chọn cánh cửa theo manh mối thần thức.' },
        { label: 'Khiêu Chiến Trùm Cuối', kind: 'button', style: 'danger', permission: 'Chỉ người gọi lệnh', desc: 'Đối đầu Boss Tầng 12 (kèm link Soi Full HAX Trùm Cuối trên Web).' },
        { label: 'Rút Lui (Giữ 100%)', kind: 'button', style: 'secondary', permission: 'Chỉ người gọi lệnh', desc: 'Thoát an toàn giữ nguyên 100% LT & vật phẩm đã nhặt.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.dungeon_runs', 'public.users', 'public.user_inventory'],
        ram_cache: '_playerProfileCache (3 phút) + Edge Image Cache boss-preview',
      },
      pitfalls: [
        'Lệnh /dungeon có 0 tham số Slash — gõ thẳng /dungeon để mở màn hình.',
        'Luật Bí Cảnh vô hiệu hóa toàn bộ Hax Hồi Máu / Hồi Sinh / Bất Tử và giảm 50% Khiên; máu mang xuyên suốt 12 tầng.',
      ],
      related: ['battle', 'nhiemvu', 'tienhoa', 'inv'],
    },
    {
      id: 'bet',
      name: '/bet',
      group: 'Chiến Đấu & Thí Luyện',
      usage: '/bet [cua] [so_chip]',
      description: 'Đấu Trường Cá Cược Huyền Vũ theo phiên tự động (3 phút mở cược + 30s công bố): đổi LT <-> Chip, soi full HAX 2 đội hình trước trận, cược Cửa A / Cửa B và đổi đồ tại Quầy Chip (-10%).',
      guide: '/guides/#battle',
      kpi: {
        cooldown: 'Chu kỳ 3 phút 30 giây / phiên; khóa cược 30s cuối',
        daily_limit: 'Trần thắng tối đa 5.000 Chip / ngày',
        cost_tax: 'Đổi LT->Chip 1:1; rút Chip->LT thuế 5%; cược 50-5.000 Chip/phiên',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'cua', type: 'Chuỗi (Choices)', required: false, desc: 'Đặt cược nhanh Cửa A hoặc B (bỏ trống để mở Hub).' },
        { name: 'so_chip', type: 'Chuỗi', required: false, desc: 'Số Chip cược nhanh trong khoảng 50-5.000.' },
      ],
      components: [
        { label: 'Đổi LT -> Chip / Rút Chip -> LT', kind: 'button', style: 'success', permission: 'Chỉ người gọi lệnh', desc: 'Mở Modal quy đổi LT <-> Chip.' },
        { label: 'Cược Cửa A / Cửa B', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Mở Modal nhập số Chip cược 50-5.000 cho cửa đã chọn.' },
        { label: 'Lịch Sử Cược / Làm Mới Phiên', kind: 'button', style: 'secondary', permission: 'Chỉ người gọi lệnh', desc: 'Xem 8 phiên cược gần nhất, BXH Tuần và cập nhật thẻ trận.' },
        { label: 'Quầy Đổi Chip (-10% & Thẻ Thiện Cảm)', kind: 'select', style: 'select', permission: 'Chỉ người gọi lệnh', desc: 'Đổi Thẻ Thiện Cảm, Đá Sao, Đá Khắc Ấn, Vé Gacha, Thẻ Reset Tháp rẻ hơn 10%.' },
      ],
      modals_storage: {
        modal_inputs: [
          { field: 'Số LT / Chip muốn quy đổi', format: 'Số nguyên >= 10', desc: 'Đổi LT sang Chip hoặc rút Chip về ví chính.' },
          { field: 'Số Chip đặt Cửa A/B', format: 'Số nguyên 50-5.000', desc: 'Đặt cược vào đội hình A hoặc B.' },
          { field: 'Số lượng vật phẩm Quầy Chip', format: 'Số nguyên 1-10', desc: 'Mua vật phẩm giảm giá 10% bằng Chip.' },
        ],
        db_tables: ['public.bet_rounds', 'public.bet_wagers', 'public.bet_shop_purchases', 'public.users', 'public.user_inventory'],
        ram_cache: 'startBetEpochPrewarmer (15s trước phiên mới) + _betCardBufferCache + Edge Image Cache',
      },
      pitfalls: [
        'Không thể rút Chip thành LT trong 30 giây khóa sổ hoặc đặt ngược 2 cửa để lạm dụng chuỗi thắng.',
      ],
      related: ['battle', 'use', 'shop', 'top'],
    },
    {
      id: 'linhmach',
      name: '/linhmach',
      group: 'Chiến Đấu & Thí Luyện',
      usage: '/linhmach',
      description: 'Tranh đoạt 4 Mỏ Linh Mạch (cấp F -> SSS+, 8.4k -> 850k Lực, 6-125 LT/phút) trong 6 Khung Giờ Vàng (08/12/18/20/21/22h UTC+7) cùng Tổ Đội /party 1-3 người.',
      guide: '/guides/#battle',
      kpi: {
        cooldown: 'Theo khung Giờ Vàng; Mệt Mỏi hồi -10%/giờ',
        daily_limit: 'Mệt Mỏi trần 90% (+25% mỗi lần thắng chiếm mỏ)',
        cost_tax: 'Miễn phí (+15% sản lượng nếu có Gia Tộc)',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [],
      components: [
        { label: 'Chiếm Mỏ #1 .. #4', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Khiêu chiến Boss hoặc chủ mỏ hiện tại ở ô Linh Mạch tương ứng.' },
        { label: 'Xem Nhật Ký Trận Đấu', kind: 'button', style: 'secondary', permission: 'Chỉ người gọi lệnh', desc: 'Mở chiến báo tổ đội 3v3 chi tiết (Web Log lưu 6 giờ).' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.spirit_veins', 'public.parties', 'public.party_members', 'public.users', 'public.battle_logs'],
        ram_cache: 'withVeinLock + battleLogStore (TTL 6 giờ)',
      },
      pitfalls: [
        'Đưa đội hình đi /explorer khi đang giữ mỏ sẽ tự động hủy giữ mỏ (vẫn giữ nguyên độ Mệt Mỏi).',
        'Khi bị đội khác cướp mỏ, bạn được hồi -15% Mệt Mỏi (tối thiểu còn 10%).',
      ],
      related: ['party', 'battle', 'giatoc', 'explorer'],
    },
    {
      id: 'nhiemvu',
      name: '/nhiemvu',
      group: 'Chiến Đấu & Thí Luyện',
      usage: '/nhiemvu [hanh_dong]',
      description: 'Bảng Nhiệm Vụ Ngày (7 nhiệm vụ • thưởng tổng 7/7: +170 LT + Vé/Đá), Hợp Đồng Tuần (4 hợp đồng) và Tháp Thí Luyện Đơn PvE (500 tầng v2.1, đang mở rộng lên F1000).',
      guide: '/guides/#battle',
      kpi: {
        cooldown: 'Leo Tháp: 6 giây / tầng',
        daily_limit: 'Tháp: 5 lượt miễn phí/ngày (hồi thêm bằng Thẻ Reset Tháp)',
        cost_tax: 'Miễn phí',
        requirement: 'Đã xác nhận /updates; Pet Chính không Đình Công (100%)',
      },
      params: [
        { name: 'hanh_dong', type: 'Chuỗi (Choices)', required: false, desc: 'Xem bảng (mặc định), nhận thưởng Ngày/Tuần, hoặc leo Tháp ngay.' },
      ],
      components: [
        { label: 'Nhận Thưởng Ngày / Nhận Thưởng Tuần', kind: 'button', style: 'success', permission: 'Chỉ người gọi lệnh', desc: 'Lĩnh thưởng ngay khi đủ tiến độ 7/7 ngày hoặc 4/4 tuần.' },
        { label: 'Tháp Thí Luyện / Leo Tháp Tiếp', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Chuyển tab Tháp và khiêu chiến tầng hiện tại.' },
        { label: 'Hồi Lượt Tháp', kind: 'button', style: 'secondary', permission: 'Chỉ người gọi lệnh', desc: 'Dùng 1 Thẻ Reset Lượt Tháp để cộng thêm lượt leo.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.user_quests', 'public.users', 'public.user_inventory', 'public.battle_logs'],
        ram_cache: 'withGlobalUserLock(userId) + battleLogStore (6 giờ)',
      },
      pitfalls: [
        'Cố gắng hoàn thành đủ mốc 50/100/250/500 tầng để nhận Mảnh Hỗn Độn, Hồng Mông Tiến Hóa Tinh và Hồn Nguyên Đạo Tinh.',
      ],
      related: ['dungeon', 'battle', 'daily', 'tienhoa'],
    },
    {
      id: 'party',
      name: '/party',
      group: 'Chiến Đấu & Thí Luyện',
      usage: '/party [moi_dong_doi] [duoi_hoac_chuyen]',
      description: 'Lập và quản lý Tổ Đội tối đa 3 người (tăng +5% đến +10% Cộng Hưởng Tổ Đội) để tham gia Chiếm Đoạt Linh Mạch (/linhmach).',
      guide: '/guides/#battle',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'moi_dong_doi', type: 'Người dùng (User)', required: false, desc: 'Chọn Đạo Hữu để gửi lời mời vào Tổ Đội ngay.' },
        { name: 'duoi_hoac_chuyen', type: 'Người dùng (User)', required: false, desc: 'Chọn thành viên trong đội để Chuyển Đội Trưởng hoặc Đuổi.' },
      ],
      components: [
        { label: 'Chấp Nhận / Từ Chối Lời Mời', kind: 'button', style: 'success', permission: 'Ai cũng bấm được', desc: 'Người được mời bấm xác nhận gia nhập Tổ Đội (tối đa 3 thành viên).' },
        { label: 'Rời Đội / Giải Tán / Chuyển Trưởng / Kick', kind: 'button', style: 'danger', permission: 'Chỉ người gọi lệnh', desc: 'Quản lý thành viên ngay trên bảng trạng thái.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.parties', 'public.party_members', 'public.party_invites'],
        ram_cache: 'In-memory party invite state',
      },
      pitfalls: [
        'Cả 3 thành viên cần mở sẵn Pet Chính không Đình Công để không bị kẹt khi đánh Mỏ Linh Mạch.',
      ],
      related: ['linhmach', 'giatoc', 'battle'],
    },

    // =========================================================================
    // 4. KINH TẾ & PHỐ /QUANLI (9)
    // =========================================================================
    {
      id: 'roll',
      name: '/roll',
      group: 'Kinh Tế & Phố /quanli',
      usage: '/roll <loai> [so_luot] [dung_ve]',
      description: 'Quay Gacha 4 bể độc lập: Pháp Bảo / Linh Thú / Role (80 LT/lượt • 720 LT/10 lượt) hoặc Lãnh Địa (90 LT/lượt • 810 LT/10 lượt). Có Pity 350 lượt và cơ chế Tay Hắc Ám chống spam < 3.5s.',
      guide: '/guides/#economy',
      kpi: {
        cooldown: 'Spam < 3.5 giây kích hoạt Tay Hắc Ám (bấm nút đỏ trong 7s)',
        daily_limit: 'Không giới hạn',
        cost_tax: '80 LT (720/10) hoặc 90 LT (810/10); 0 LT nếu dùng Vé Gacha',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'loai', type: 'Chuỗi (Choices)', required: true, desc: 'equipment (Pháp Bảo), pet (Linh Thú), domain (Lãnh Địa), role (Role Quyền Năng).' },
        { name: 'so_luot', type: 'Chuỗi (Choices)', required: false, desc: '1 (mặc định) hoặc 10 (tiết kiệm 10%).' },
        { name: 'dung_ve', type: 'Boolean', required: false, desc: 'true để ưu tiên tiêu Vé Gacha trong túi thay cho LT.' },
      ],
      components: [
        { label: 'Đẩy Lùi Tay Hắc Ám (7s)!', kind: 'button', style: 'danger', permission: 'Chỉ người gọi lệnh', desc: 'Chỉ xuất hiện khi spam quay quá nhanh: bấm trong 7s để giữ lại vật phẩm vừa quay!' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_pets', 'public.user_pet_items', 'public.user_domains', 'public.user_roles', 'public.user_inventory'],
        ram_cache: 'withGlobalUserLock(userId) + rollSpamTracker + darkHandClaimCache (15s TTL)',
      },
      pitfalls: [
        'Bể Role Quyền Năng không có Pity 350; bể Pháp Bảo, Linh Thú, Lãnh Địa mỗi bể có bộ đếm Pity 350 riêng.',
        'Nếu kích hoạt Tay Hắc Ám mà không bấm nút đỏ kịp trong 7 giây, món đồ sẽ bị thu hồi và chịu phạt.',
      ],
      related: ['autoroll', 'autosell', 'dothach', 'buff'],
    },
    {
      id: 'autoroll',
      name: '/autoroll',
      group: 'Kinh Tế & Phố /quanli',
      usage: '/autoroll <loai> <muc_tieu> [toi_da] [giu_lai_lt] [tu_ban_rac] [dung_ve]',
      description: 'Tự động quay gộp server-side liên tiếp cho tới khi trúng mục tiêu (Tiên Phẩm+, Thần Thoại+, Độc Nhất, Role Vĩnh Viễn) hoặc chạm ngưỡng LT giữ lại. Thu phụ phí tiện ích +5% (0% nếu dùng vé).',
      guide: '/guides/#economy',
      kpi: {
        cooldown: '15 giây / phiên Auto-Roll',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Giá Gacha x 1.05 (+5% phụ phí tiện ích; 0% nếu dùng Vé)',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'loai', type: 'Chuỗi (Choices)', required: true, desc: 'equipment, pet, domain, role.' },
        { name: 'muc_tieu', type: 'Chuỗi (Choices)', required: true, desc: 'epic (Tiên Phẩm+), mythic (Thần Thoại+), unique (Độc Nhất), permanent_role (Role Vĩnh Viễn).' },
        { name: 'toi_da', type: 'Chuỗi (Choices)', required: false, desc: 'Số lượt tối đa: 100, 350 (mặc định), 500, 1000.' },
        { name: 'giu_lai_lt', type: 'Chuỗi', required: false, desc: 'Số Linh Thạch tối thiểu muốn giữ lại trong ví (mặc định: 0).' },
        { name: 'tu_ban_rac', type: 'Chuỗi (Choices)', required: false, desc: 'default, common_rare, common_rare_epic.' },
        { name: 'dung_ve', type: 'Chuỗi (Choices)', required: false, desc: 'false (mặc định) hoặc true (dùng Vé miễn phí 0% phụ phí).' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_pets', 'public.user_pet_items', 'public.user_domains', 'public.user_roles', 'public.user_inventory'],
        ram_cache: 'withGlobalUserLock(userId) + autoRollCooldownMap (15s)',
      },
      pitfalls: [
        'Tự động dừng ngay nếu toàn bộ đồ Độc Nhất trong bể mục tiêu đã có chủ hết.',
        'Luôn điền giu_lai_lt nếu không muốn đốt sạch ví Linh Thạch.',
      ],
      related: ['roll', 'autosell', 'dismantle'],
    },
    {
      id: 'quanli',
      name: '/quanli',
      group: 'Kinh Tế & Phố /quanli',
      usage: '/quanli',
      description: 'Trung tâm Phố Thương Nghiệp Tiên Giới 100% tiếng Việt: mở tới 4 ô trong 12 Quán theo 4 Mùa (7 ngày/mùa), nâng cấp 3 trục E/R/C (18.000 LT/trục = 54.000 LT/quán), Bảo Dưỡng 5 bậc, Tiếp Tế 24h, Xếp Nhân Viên, Sổ Khách Quý và Ví Tiêu Vặt Pet.',
      guide: '/quanli/',
      kpi: {
        cooldown: 'Không khóa (tích lũy offline theo giờ thực UTC+7)',
        daily_limit: 'Thu tiền bất kỳ lúc nào; Rút khẩn Ví Bé: 1 lần/tuần',
        cost_tax: 'Mở 4 ô: 1k/2.5k/5k/8k LT; Rút khẩn Ví Bé: 5% thuế',
        requirement: 'Đạt Lv.5 để mở Ô Quán #1 (Lv.20/#2, Lv.45/#3, Lv.70/#4)',
      },
      params: [],
      components: [
        { label: 'Menu 12 Thao Tác Phố / Bảo Dưỡng / Ví Bé', kind: 'select', style: 'select', permission: 'Chỉ người gọi lệnh', desc: 'Bảo dưỡng, Tự động bảo dưỡng, Nâng cấp, Đổi loại quán, Nhập hàng, Xếp/Rút Pet, Xoa dịu, Nạp/Rút Ví Bé, Tiêu vặt tự động, Nhật ký mua sắm.' },
        { label: 'Thu Doanh Thu', kind: 'button', style: 'success', permission: 'Chỉ người gọi lệnh', desc: 'Thu toàn bộ Linh Thạch tích lũy đang nằm trong 1-4 quán về ví chính.' },
        { label: 'Mở Khóa Ô Quán', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Mở thêm ô quán mới khi đủ mốc Level (5/20/45/70) và LT.' },
        { label: 'Nghỉ Phép Quán', kind: 'button', style: 'secondary', permission: 'Chỉ người gọi lệnh', desc: 'Đóng băng 100% hao mòn độ bền 25%/ngày khi bận việc.' },
        { label: 'Sổ Khách Quý', kind: 'button', style: 'secondary', permission: 'Chỉ người gọi lệnh', desc: 'Xem tiến độ 31 Khách Quý + Danh hiệu (+2%..+10% Rep) + 3 Viền Thương Hội.' },
        { label: 'Web Wiki /quanli', kind: 'link', style: 'link', permission: 'Ai cũng bấm được', desc: 'Mở trang https://wiki.thodong.com/quanli/ xem mùa live, khẩu vị 231 Pet và tính ROI.' },
      ],
      modals_storage: {
        modal_inputs: [
          { field: 'Số thứ tự quán (1-4) & Trục / Loại quán / Gói', format: 'Số 1-4 và tên tiếng Việt', desc: 'Điền qua Pop-up Form cho Nâng Cấp, Đổi Loại Quán, Tiếp Tế, Xếp Nhân Viên.' },
          { field: 'Số Linh Thạch Nạp / Rút Ví Bé', format: 'Số nguyên dương', desc: 'Trong 10p đầu hoàn trả miễn phí đúng phần grace_free_lt vừa nạp; rút khẩn giữ lại min 1 ngày tiêu vặt.' },
        ],
        db_tables: ['public.user_quanli_profiles', 'public.user_shops', 'public.user_shop_staff', 'public.user_pets', 'public.users'],
        ram_cache: 'withGlobalUserLock(userId); settle đồng bộ Promise.all trước khi đổi Pet Chính',
      },
      pitfalls: [
        'Luôn giữ độ bền 100% (hoặc bật Tự Động Bảo Dưỡng <= 70%) để ăn trọn thưởng +3% LT và +5% VIP.',
        'Trong 10 phút đầu sau khi nạp Ví Bé, chỉ hoàn trả miễn phí đúng phần grace_free_lt vừa nạp — số dư cũ vẫn phải đợi 24h & thuế 5%.',
      ],
      related: ['farm', 'luyendan', 'pet', 'linhthu'],
    },
    {
      id: 'shop',
      name: '/shop',
      group: 'Kinh Tế & Phố /quanli',
      usage: '/shop [danh_muc]',
      description: 'Cửa hàng Tiên Bảo Các: mua Nhẫn Cưới, Pet Phàm/Linh, Pháp Bảo Phàm/Linh, Role Phàm, Khung Viền, Ảnh Nền, Bùa Luck/Tiêu Hao, Quà Khám Phá và ghé Shop Ngày (-15% đến -40%, reset 00:00).',
      guide: '/guides/#economy',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Shop Ngày đổi danh mục mỗi 00:00 UTC+7',
        cost_tax: 'Giảm giá nếu đeo Role Tài Thần / Kim Tiền (-5% đến -15%)',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'danh_muc', type: 'Chuỗi (Choices)', required: false, desc: 'Mở nhanh danh mục cửa hàng (rings, pets, equipment, roles, consumables, backgrounds, frames).' },
      ],
      components: [
        { label: 'Dropdown Chọn Sản Phẩm Từng Quầy', kind: 'select', style: 'select', permission: 'Chỉ người gọi lệnh', desc: 'Chọn món đồ để xem trước ảnh, chỉ số và giá sau giảm giá Role.' },
        { label: 'Mua Ngay (Hỗ trợ Modal Số Lượng tới 50x)', kind: 'button', style: 'success', permission: 'Chỉ người gọi lệnh', desc: 'Mỗi thẻ preview gắn message_id riêng chống mua nhầm món.' },
        { label: 'Shop Ngày (-40%)', kind: 'button', style: 'success', permission: 'Chỉ người gọi lệnh', desc: 'Mở 10 gian hàng ngẫu nhiên trong ngày giảm 15%-40%.' },
      ],
      modals_storage: {
        modal_inputs: [
          { field: 'Số lượng muốn mua (1-50)', format: 'Số nguyên 1-50', desc: 'Mua sỉ tiêu hao, đan dược hoặc vật phẩm khám phá nhanh.' },
        ],
        db_tables: ['public.users', 'public.user_inventory', 'public.user_pets', 'public.user_pet_items', 'public.user_frames', 'public.user_backgrounds'],
        ram_cache: 'withGlobalUserLock(userId) + previewByMessageId',
      },
      pitfalls: [
        'Đồ Thần Thoại mua giảm giá từ Shop Ngày được đánh dấu nguồn daily_shop (giới hạn mục đích chuyển hóa đặc biệt).',
      ],
      related: ['shop_dacbiet', 'exchange', 'frames', 'dothach'],
    },
    {
      id: 'shop_dacbiet',
      name: '/shop_dacbiet',
      group: 'Kinh Tế & Phố /quanli',
      usage: '/shop_dacbiet [thao_tac] [so_luong_tt] [nhom_the]',
      description: 'Shop Đặc Biệt Chủ Nhật (mở cửa 08:00-24:00 UTC+7): quy đổi 750 LT = 1 Xích Kim Tinh Thạch (TT, tối đa 200 TT/tuần) để mua Hồng Mông Tinh, Hồn Nguyên Đạo Tinh (180 TT, Lv.80+, 14 ngày), Thẻ Chọn Thần Thoại và Khung Đặc Biệt.',
      guide: '/guides/#tienhoa',
      kpi: {
        cooldown: 'Chỉ mở Chủ Nhật 08:00-24:00 UTC+7',
        daily_limit: 'Đổi tối đa 200 TT/tuần; từng món có giới hạn tuần/14 ngày/vĩnh viễn',
        cost_tax: '750 LT = 1 TT (tối thiểu 5 TT/lần đổi)',
        requirement: 'Đã xác nhận /updates; Hồn Nguyên Đạo Tinh yêu cầu Lv.80+',
      },
      params: [
        { name: 'thao_tac', type: 'Chuỗi (Choices)', required: false, desc: 'xem (mở Hub, mặc định), doi_tt (đổi LT->TT), mo_the (mở Thẻ Chọn Thần Thoại).' },
        { name: 'so_luong_tt', type: 'Số nguyên', required: false, desc: 'Số TT muốn đổi (5-200) khi chọn thao_tac:doi_tt.' },
        { name: 'nhom_the', type: 'Chuỗi (Choices)', required: false, desc: 'pet, weapon, gem, soul, domain, sense, realm khi mở Thẻ Chọn Thần Thoại.' },
      ],
      components: [
        { label: 'Chọn 1 trong 13 Vật Phẩm Shop Đặc Biệt', kind: 'select', style: 'select', permission: 'Chỉ người gọi lệnh', desc: 'Mua ngay vật phẩm hiếm bằng Xích Kim Tinh Thạch (TT).' },
        { label: 'Đổi 10 TT / 50 TT / 100 TT', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: '3 nút quy đổi nhanh LT sang TT trong tích tắc.' },
        { label: 'Mở Thẻ Chọn Thần Thoại (7 Nhóm)', kind: 'select', style: 'select', permission: 'Chỉ người gọi lệnh', desc: 'Chọn 1/7 nhóm để nhận Thần Thoại thường (ưu tiên món chưa sở hữu).' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_inventory', 'public.shop_weekly_claims', 'public.v20_pity_claims'],
        ram_cache: 'withGlobalUserLock(userId)',
      },
      pitfalls: [
        'Cửa hàng đóng hoàn toàn ngoài khung giờ 08:00-24:00 Chủ Nhật UTC+7.',
      ],
      related: ['shop', 'tienhoa', 'use', 'dungeon'],
    },
    {
      id: 'doiqua',
      name: '/doiqua',
      group: 'Kinh Tế & Phố /quanli',
      usage: '/doiqua <so_exp>',
      description: 'Phế Tu Vi Đổi Linh Bảo: chuyển đổi EXP tích lũy sang Linh Thạch theo tỷ lệ 1.000 EXP = 100 Linh Thạch (cho phép tụt Level nếu tiêu quá mốc EXP cấp hiện tại).',
      guide: '/guides/#realms',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: '1.000 EXP -> 100 LT (cho phép tụt cấp & thu hồi Slot Role nếu dưới mốc)',
        requirement: 'Đã xác nhận /updates & có ít nhất 1.000 EXP',
      },
      params: [
        { name: 'so_exp', type: 'Số nguyên', required: true, desc: 'Số EXP muốn phế — bắt buộc là bội số nguyên dương của 1.000 (vd: 1000, 5000).' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_roles'],
        ram_cache: 'withGlobalUserLock(userId); tự gỡ Role slot > max_role_slots khi tụt cấp',
      },
      pitfalls: [
        'Tụt cấp dưới các mốc Lv.20/40/60/80 sẽ tự động tháo Role ở slot vượt giới hạn và thu hồi Role Discord tương ứng!',
      ],
      related: ['rank', 'roles', 'profile'],
    },
    {
      id: 'tangqua',
      name: '/tangqua',
      group: 'Kinh Tế & Phố /quanli',
      usage: '/tangqua <nguoi_nhan> <loai_qua> <so_luong>',
      description: 'Tặng Linh Thạch (tối thiểu 1 LT thuế 5%) hoặc Vé Gacha / Đá Sao cho Đạo Hữu khác. Có trần gửi theo cấp bậc và trần NHẬN mỗi ngày theo người nhận để chống dồn tài nguyên clone.',
      guide: '/guides/#economy',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Gửi: 5.000 LT/ngày mỗi 10 cấp & 5 món/ngày • Nhận: trần 15.000 LT & 5 món/ngày',
        cost_tax: 'Thuế 5% LT (tối thiểu 1 LT)',
        requirement: 'Tu Sĩ đạt Lv.10+ & đã xác nhận /updates',
      },
      params: [
        { name: 'nguoi_nhan', type: 'Người dùng (User)', required: true, desc: 'Đạo Hữu nhận quà (không thể tự tặng chính mình hoặc bot).' },
        { name: 'loai_qua', type: 'Chuỗi (Choices)', required: true, desc: 'linh_thach, gacha_ticket_equip, gacha_ticket_pet, pet_star_stone.' },
        { name: 'so_luong', type: 'Số nguyên', required: true, desc: 'Số lượng LT hoặc vật phẩm muốn tặng (> 0).' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_inventory', 'public.gift_logs'],
        ram_cache: 'withGlobalUserLock([senderId, receiverId]) theo thứ tự tăng dần chống deadlock',
      },
      pitfalls: [
        'Mỗi người nhận chỉ nhận tối đa 15.000 LT/ngày và 5 món/ngày dù nhận từ nhiều tài khoản khác nhau.',
      ],
      related: ['daily', 'marry', 'giatoc', 'shop'],
    },
    {
      id: 'dothach',
      name: '/dothach',
      group: 'Kinh Tế & Phố /quanli',
      usage: '/dothach [phan_khuc]',
      description: 'Phường Đổ Thạch Tiên Giới (tách biệt hoàn toàn với Pity 350 của /roll): chọn 4 sạp Phàm / Linh / Tiên / Thần Thoại (20 loài Nguyên Thạch), đọc 105 manh mối mơ hồ để Soi Đá và Thiết Thạch săn Hộp Cực Phẩm.',
      guide: '/guides/#economy',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Phí cắt đá theo sạp (Phàm -> Thần Thoại)',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'phan_khuc', type: 'Chuỗi (Choices)', required: false, desc: 'Chọn nhanh sạp đá: Phàm, Linh, Tiên hoặc Thần Thoại.' },
      ],
      components: [
        { label: 'Soi Đá #1 .. #4', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Đọc vân đá & manh mối thần thức của từng viên Nguyên Thạch trong lô.' },
        { label: 'Thiết Thạch', kind: 'button', style: 'success', permission: 'Chỉ người gọi lệnh', desc: 'Cắt mở viên đá đang chọn để nhận Đá Khắc Ấn, Pháp Bảo hoặc Hộp Thần Thoại Cực Phẩm.' },
        { label: 'Đổi Lô Mới / Quay Lại Sạp Đá', kind: 'button', style: 'secondary', permission: 'Chỉ người gọi lệnh', desc: 'Làm mới 4 viên đá khác trong sạp.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_inventory', 'public.user_pet_items'],
        ram_cache: 'withGlobalUserLock(userId) + lot cache theo user; hưởng buff Luck từ Bùa/Gieo Quẻ/Linh Hương',
      },
      pitfalls: [
        'Bùa Luck Potion và /gieoque CŨNG tăng vận khí khi cắt đá /dothach, nhưng không cộng điểm Pity 350.',
      ],
      related: ['roll', 'gieoque', 'thaplinhhuong', 'shop'],
    },
    {
      id: 'exchange',
      name: '/exchange',
      group: 'Kinh Tế & Phố /quanli',
      usage: '/exchange [hanh_dong] [ma_qua] [so_luong]',
      description: 'Quy đổi Linh Quả thu hoạch từ /farm lấy Linh Thạch, Đá Khắc Ấn, Tinh Thạch Sao, Vé Gacha và Mở Khóa Ô Canh Tác (#5 -> #8, 300 Linh Quả/ô). Hỗ trợ Modal nhập số lượng tới 50x.',
      guide: '/guides/#economy',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Mở ô Farm tối đa 4 lần (tổng 8 ô)',
        cost_tax: 'Thanh toán bằng Linh Quả (farm_essence)',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'hanh_dong', type: 'Chuỗi (Choices)', required: false, desc: 'list (Xem bảng quy đổi, mặc định) hoặc buy (Đổi ngay).' },
        { name: 'ma_qua', type: 'Chuỗi (Choices)', required: false, desc: 'Mã vật phẩm quy đổi (vd: farm_slot_unlock, enchant_stone, gacha_ticket_equip...).' },
        { name: 'so_luong', type: 'Số nguyên', required: false, desc: 'Số lượng muốn đổi (mặc định: 1).' },
      ],
      components: [
        { label: 'Chọn Quà Quy Đổi', kind: 'select', style: 'select', permission: 'Chỉ người gọi lệnh', desc: 'Mở Modal nhập số lượng (1-50) để quy đổi tức thì.' },
      ],
      modals_storage: {
        modal_inputs: [
          { field: 'Số lượng muốn đổi (1-50)', format: 'Số nguyên 1-50', desc: 'Quy đổi nhiều phần quà Linh Quả cùng lúc.' },
        ],
        db_tables: ['public.users', 'public.user_inventory', 'public.user_farm_plots'],
        ram_cache: 'withGlobalUserLock(userId)',
      },
      pitfalls: [
        'Ưu tiên mở đủ 8 ô Nông Trại (300 Linh Quả/ô) trước khi đổi sang vật phẩm tiêu hao.',
      ],
      related: ['farm', 'autofarm', 'luyendan', 'shop'],
    },

    // =========================================================================
    // 5. NÔNG TRẠI & THÁM HIỂM (7)
    // =========================================================================
    {
      id: 'farm',
      name: '/farm',
      group: 'Nông Trại & Thám Hiểm',
      usage: '/farm [hanh_dong] [hat_giong]',
      description: 'Nông Trại 8 Ô tách rành mạch 4 Linh Điền (trồng thảo dược) & 4 Linh Các (ấp trứng Linh Thú): gieo trồng nhanh toàn bộ ô trống, tưới nước/cho ăn (-30p chín & DM nhắc), thu hoạch và dọn ô héo.',
      guide: '/guides/#economy',
      kpi: {
        cooldown: 'Không khóa (chu kỳ sinh trưởng 6h / 12h / 24h)',
        daily_limit: 'Không giới hạn lượt gieo; tối đa 8 ô song song',
        cost_tax: 'Mua hạt giống/trứng bằng LT (88-825 LT)',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [
        { name: 'hanh_dong', type: 'Chuỗi (Choices)', required: false, desc: 'status (mặc định), plant, care, harvest, clear.' },
        { name: 'hat_giong', type: 'Chuỗi (Choices)', required: false, desc: 'Chọn hạt giống Linh Điền hoặc trứng Linh Các khi chọn plant.' },
      ],
      components: [
        { label: 'Tưới / Cho Ăn', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Chăm sóc toàn bộ ô đến hạn và rút ngắn -30 phút thời gian chín.' },
        { label: 'Thu Hoạch', kind: 'button', style: 'success', permission: 'Chỉ người gọi lệnh', desc: 'Thu hoạch toàn bộ ô đã chín nhận Linh Thạch, Linh Quả và Quà Đồng Hành.' },
        { label: 'Dọn Ô Héo', kind: 'button', style: 'secondary', permission: 'Chỉ người gọi lệnh', desc: 'Dọn sạch ô bị héo để trồng vụ mới.' },
        { label: 'Trồng Nhanh Toàn Bộ Ô Trống', kind: 'select', style: 'select', permission: 'Chỉ người gọi lệnh', desc: 'Chọn 1 loại hạt/trứng để tự động gieo kín toàn bộ ô trống.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.user_farm_plots', 'public.users', 'public.user_inventory'],
        ram_cache: 'Timer nền gửi DM nhắc tưới & cảnh báo héo trước 1h/30p/15p + Tự Chăm từ Pet Bậc 5+',
      },
      pitfalls: [
        'Bật Thẻ Tự Động Chăm Farm 24h kết hợp /autofarm để Pet & hệ thống tự chăm + tự gieo lại không lo héo.',
      ],
      related: ['autofarm', 'exchange', 'luyendan', 'pet'],
    },
    {
      id: 'autofarm',
      name: '/autofarm',
      group: 'Nông Trại & Thám Hiểm',
      usage: '/autofarm [trang_thai] [hat_giong] [trung]',
      description: 'Cấu hình Tự Động Gieo Lại hạt giống Linh Điền và trứng Linh Các ngay sau khi thu hoạch trong lúc đang bật Thẻ Tự Động Chăm Farm 24h.',
      guide: '/guides/#economy',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Tự trừ LT mua hạt/trứng mỗi lần gieo lại (khi đủ ví)',
        requirement: 'Đã xác nhận /updates & đang bật Thẻ Tự Động Chăm Farm 24h',
      },
      params: [
        { name: 'trang_thai', type: 'Chuỗi (Choices)', required: false, desc: 'true (Bật) hoặc false (Tắt). Bỏ trống để xem cấu hình hiện tại.' },
        { name: 'hat_giong', type: 'Chuỗi (Choices)', required: false, desc: 'Hạt giống Linh Điền mặc định để tự mua & gieo lại.' },
        { name: 'trung', type: 'Chuỗi (Choices)', required: false, desc: 'Trứng Linh Các mặc định để tự mua & ấp lại.' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_farm_plots'],
        ram_cache: 'Kích hoạt tự động trong vòng lặp nền farmService',
      },
      pitfalls: [
        'Tính năng tự gieo lại chỉ chạy khi Thẻ Auto Farm 24h (farm_auto_card) còn hạn và ví đủ LT mua giống.',
      ],
      related: ['farm', 'exchange', 'use'],
    },
    {
      id: 'luyendan',
      name: '/luyendan',
      group: 'Nông Trại & Thám Hiểm',
      usage: '/luyendan',
      description: 'Lò Luyện Đan Tiên Giới với 2 Lò song song (Lò #2 mở miễn phí tại Lv.45 hoặc 2.500 LT) và 5 cấp Lò: nấu 6 công thức đan dược (48-120 phút), chế Thanh Tâm Đan & Tạo Hóa Đan tiếp tế /quanli & nâng cấp Pet.',
      guide: '/guides/#economy',
      kpi: {
        cooldown: 'Thời gian nấu 48-120 phút (giảm 5%-20% theo Cấp Lò)',
        daily_limit: 'Tối đa 6 mẻ / ngày',
        cost_tax: 'Vốn 14-84 LT (hoặc 28-56 Linh Quả); Sửa Lò nổ 300 LT',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [],
      components: [
        { label: 'Chọn Công Thức Lò #1 / Lò #2', kind: 'select', style: 'select', permission: 'Chỉ người gọi lệnh', desc: 'Dropdown riêng cho từng Lò chọn 1 trong 6 công thức đan.' },
        { label: 'Thu Đan / Bật Hộ Lò / Nâng Cấp Lò / Sửa Lò', kind: 'button', style: 'success', permission: 'Chỉ người gọi lệnh', desc: 'Thu hoạch đan chín trước khi hết ân hạn, bật Bùa Bảo Vệ hoặc nâng cấp Lò Lv.1->5.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.user_alchemy_profiles', 'public.user_alchemy_furnaces', 'public.users', 'public.user_inventory'],
        ram_cache: 'Timer nền DM báo chín & cảnh báo trước nổ 10 phút',
      },
      pitfalls: [
        'Quá thời gian ân hạn (20p-60p tùy cấp Lò) sẽ cháy thành phế đan (30 LT) và khóa nổ Lò 4 giờ (hoặc sửa nhanh 300 LT).',
        'Mọi thao tác luyện mẻ và Bảo Vệ Lò Đan đều thực hiện trực tiếp qua giao diện tương tác /luyendan.',
      ],
      related: ['farm', 'upgrade', 'quanli', 'exchange'],
    },
    {
      id: 'explorer',
      name: '/explorer',
      group: 'Nông Trại & Thám Hiểm',
      usage: '/explorer',
      description: 'Cử Linh Thú đi Thám Hiểm 12 Địa Danh Đại Lục Cửu Châu (3.5k -> 112k Lực, mốc 2/3/6/12h): kiếm LT mỗi giờ, gói nông trại, 0.5% Mảnh Hỗn Độn, Đá Khắc Ấn Tuyệt Đối và nhặt đồ rơi 60%.',
      guide: '/guides/#explorer',
      kpi: {
        cooldown: 'Theo chuyến 2 / 3 / 6 / 12 giờ (-25% giờ với Ngự Phong Quả)',
        daily_limit: '1 chuyến đang hoạt động tại 1 thời điểm',
        cost_tax: 'Miễn phí xuất phát; Hoàn Hồn Lộ 2.500 LT nếu Pet Độc Nhất trọng thương',
        requirement: 'Đã xác nhận /updates; Pet được chọn không Đình Công (100%)',
      },
      params: [],
      components: [
        { label: 'Xuất Phát Khám Phá', kind: 'button', style: 'success', permission: 'Chỉ người gọi lệnh', desc: 'Luồng 3 bước chọn Thời gian (2/3/6/12h) -> Bản đồ (12 map) -> Thức ăn.' },
        { label: 'Chỉnh Loadout / Bộ 1•2•3', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Đổi nhanh Bộ đội hình xuất hành đồng bộ với /inv.' },
        { label: 'Nhận Quà / Tiến Độ', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Xem thanh tiến độ % hoặc thu chiến lợi phẩm khi hoàn tất.' },
        { label: 'Hồi Sinh Pet Độc Nhất', kind: 'button', style: 'danger', permission: 'Chỉ người gọi lệnh', desc: 'Chỉ hiện khi có Pet Độc Nhất bị trọng thương (tốn Hoàn Hồn Lộ).' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.explorer_expeditions', 'public.explorer_salvage_pool', 'public.user_loadouts', 'public.user_pets', 'public.user_inventory'],
        ram_cache: 'reconcileOrphanExploringPets + khóa tài sản đang thám hiểm không cho phân rã/hiến tế',
      },
      pitfalls: [
        'Khớp hệ Pet hoặc Linh Vực với Hệ Địa Hình Map giúp cộng thêm +6% Tỉ Lệ Sống Sót & +10% LT.',
        'Đi /explorer khi đang giữ mỏ /linhmach sẽ hủy giữ mỏ ngay lập tức (vẫn giữ Mệt Mỏi).',
      ],
      related: ['inv', 'linhmach', 'enchant', 'shop'],
    },
    {
      id: 'gieoque',
      name: '/gieoque',
      group: 'Nông Trại & Thám Hiểm',
      usage: '/gieoque',
      description: 'Gieo Quẻ Đầu Ngày (1 lần/ngày theo UTC+7): lắc ống xăm nhận 1 trong 6 bậc Khí Vận (Đại Hung -> Đại Cát) kèm thơ ứng nghiệm, ảnh hưởng % EXP, % LT & % Luck cả ngày. Hỗ trợ Cầu An Giải Hạn (250 LT) nếu dính Hung/Đại Hung.',
      guide: '/guides/#overview',
      kpi: {
        cooldown: 'Reset 00:00 UTC+7 mỗi ngày',
        daily_limit: '1 lần miễn phí / ngày (+1 lần Cầu An 250 LT nếu quẻ Hung)',
        cost_tax: 'Miễn phí (Cầu An Giải Hạn: 250 LT)',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [],
      components: [
        { label: 'Cầu An Giải Hạn (250 LT)', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Chỉ kích hoạt khi gieo trúng quẻ Hung / Đại Hung để gieo lại quẻ tốt hơn.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.user_daily_fortunes', 'public.users'],
        ram_cache: 'Đồng bộ thẳng vào Tổng Luck 5 nguồn (/buff)',
      },
      pitfalls: [
        'Buff Khí Vận hết hạn vào 24:00 UTC+7 cùng ngày; nên gieo quẻ trước khi đi /daily, /roll hoặc /dothach.',
      ],
      related: ['thaplinhhuong', 'buff', 'daily', 'dothach'],
    },
    {
      id: 'thaplinhhuong',
      name: '/thaplinhhuong',
      group: 'Nông Trại & Thám Hiểm',
      usage: '/thaplinhhuong',
      description: 'Thắp Linh Hương tại Đạo Quán (chi phí 600-800 LT tùy mức buff nhận được) để nhận thêm +5% đến +15% Luck cộng dồn cho /roll và /dothach đến hết 24:00 UTC+7 trong ngày.',
      guide: '/guides/#overview',
      kpi: {
        cooldown: 'Reset 00:00 UTC+7 mỗi ngày',
        daily_limit: '1 lần / ngày',
        cost_tax: '600-800 LT',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.user_luck_buffs', 'public.users'],
        ram_cache: 'Đồng bộ vào computeTotalLuck (/buff)',
      },
      pitfalls: [
        'Hiệu lực tự kết thúc lúc 24:00 UTC+7; không thắp đè nhiều lần trong cùng 1 ngày.',
      ],
      related: ['gieoque', 'buff', 'roll', 'dothach'],
    },
    {
      id: 'thuongtra',
      name: '/thuongtra',
      group: 'Nông Trại & Thám Hiểm',
      usage: '/thuongtra',
      description: 'Pha ấm trà miễn phí tại Trà Đạo Quán (3 Điểm Thưởng Trà/ngày — pha ấm hoặc Ké Chén đều trừ 1 điểm): chủ ấm nhận 200-300 LT và mời tối đa 2 khách bấm Ké Chén trong 2 phút để cả đôi bên cùng nhận thêm 200-300 LT + (%Luck x 5 LT).',
      guide: '/guides/#overview',
      kpi: {
        cooldown: 'Mỗi ấm mở 2 phút nhận tối đa 2 khách',
        daily_limit: '3 Điểm Thưởng Trà / ngày (reset 00:00 UTC+7)',
        cost_tax: 'Miễn phí',
        requirement: 'Đã xác nhận /updates mới nhất',
      },
      params: [],
      components: [
        { label: 'Ké Chén (+LT & Luck)', kind: 'button', style: 'success', permission: 'Ai cũng bấm được', desc: 'Tối đa 2 khách bấm trong 2 phút để cùng nhận thưởng (chủ ấm không tự ké ấm mình).' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.tea_sessions', 'public.user_tea_daily', 'public.users'],
        ram_cache: 'Phiên trà tự hết hạn sau 2 phút',
      },
      pitfalls: [
        'Cả Pha Ấm và Ké Chén đều tiêu tốn 1 Điểm Thưởng Trà trong hạn mức 3 điểm/ngày.',
      ],
      related: ['daily', 'gieoque', 'buff'],
    },

    // =========================================================================
    // 6. XÃ HỘI & GIA TỘC (3)
    // =========================================================================
    {
      id: 'giatoc',
      name: '/giatoc',
      group: 'Xã Hội & Gia Tộc',
      usage: '/giatoc [hanh_dong] [ten_hoac_ma] [so_luong]',
      description: 'Trung Tâm Gia Tộc Lv.1-10: lập tộc (Lv.20+), xin vào tộc, cống hiến quỹ, duyệt đơn ứng viên, nâng cấp Gia Tộc, kích hoạt Gia Tộc Chiến 24h và xem Top Gia Tộc trực quan qua nút bấm & Dropdown.',
      guide: '/guides/#roles',
      kpi: {
        cooldown: 'Gia Tộc Chiến 24h / trận',
        daily_limit: 'Không giới hạn thao tác quản lý',
        cost_tax: 'Lập tộc & nâng cấp trừ LT / quỹ tộc',
        requirement: 'Lập tộc cần Lv.20+; gia nhập tộc mở cho mọi Tu Sĩ',
      },
      params: [
        { name: 'hanh_dong', type: 'Chuỗi (Choices)', required: false, desc: 'overview (mở Hub, mặc định), create, donate, join, war_declare.' },
        { name: 'ten_hoac_ma', type: 'Chuỗi', required: false, desc: 'Tên hoặc Mã Gia Tộc khi lập, xin vào hoặc gửi chiến thư.' },
        { name: 'so_luong', type: 'Số nguyên', required: false, desc: 'Số Linh Thạch cống hiến hoặc đặt cược Bang Chiến.' },
      ],
      components: [
        { label: 'Duyệt Đơn / Thành Viên / Nâng Cấp Tộc', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Tộc trưởng/Phó duyệt ứng viên #1-#15, Kick/Nhường quyền hoặc nâng cấp Tộc.' },
        { label: 'Chiến Sự 24H / Top Gia Tộc', kind: 'button', style: 'danger', permission: 'Chỉ người gọi lệnh', desc: 'Theo dõi Bang Chiến đang diễn ra và BXH Gia Tộc server.' },
        { label: 'Chọn Ứng Viên / Thành Viên (#1 -> #15)', kind: 'select', style: 'select', permission: 'Chỉ người gọi lệnh', desc: 'Dropdown chọn thành viên để duyệt hoặc quản lý tại chỗ.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.clans', 'public.clan_members', 'public.clan_requests', 'public.clan_wars', 'public.users'],
        ram_cache: 'Đồng bộ EXP & sản lượng Linh Mạch +15%',
      },
      pitfalls: [
        'Mọi thao tác Bang Chiến, cống hiến và quản lý thành viên đều thực hiện trực tiếp qua menu /giatoc.',
        'Cần đạt mốc Cảnh Giới Trúc Cơ (Lv.20) mới được tự lập Gia Tộc mới.',
      ],
      related: ['linhmach', 'party', 'top', 'tangqua'],
    },
    {
      id: 'marry',
      name: '/marry',
      group: 'Xã Hội & Gia Tộc',
      usage: '/marry <hanh_dong> [nguoi_thuong] [nhan]',
      description: 'Hệ thống Tiên Lữ Song Tu: gửi lời cầu hôn bằng 4 cấp Nhẫn Cưới (+5% đến +20% Buff cặp đôi EXP & chỉ số), xem nhật ký kỷ niệm ngày cưới và nâng cấp Nhẫn Cưới.',
      guide: '/guides/#roles',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Yêu cầu sở hữu Nhẫn Cưới tương ứng từ /shop',
        requirement: 'Cả 2 người đều đang độc thân & đã xác nhận /updates',
      },
      params: [
        { name: 'hanh_dong', type: 'Chuỗi (Choices)', required: true, desc: 'propose (Cầu hôn), status (Xem thông tin Tiên Lữ), upgrade_ring (Nâng cấp Nhẫn).' },
        { name: 'nguoi_thuong', type: 'Người dùng (User)', required: false, desc: 'Người bạn muốn cầu hôn khi chọn thao tác propose.' },
        { name: 'nhan', type: 'Chuỗi (Choices)', required: false, desc: 'Loại Nhẫn Cưới dùng cầu hôn hoặc nâng cấp.' },
      ],
      components: [
        { label: 'Đồng Ý / Từ Chối Cầu Hôn', kind: 'button', style: 'success', permission: 'Ai cũng bấm được', desc: 'Chỉ người được cầu hôn mới xác nhận thành công lời cầu hôn.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.marry_proposals', 'public.user_inventory'],
        ram_cache: 'withGlobalUserLock([proposerId, targetId])',
      },
      pitfalls: [
        'Nhẫn Cưới cần mua trước trong /shop (danh mục Nhẫn Cưới).',
      ],
      related: ['divorce', 'shop', 'buff', 'top'],
    },
    {
      id: 'divorce',
      name: '/divorce',
      group: 'Xã Hội & Gia Tộc',
      usage: '/divorce',
      description: 'Chấm dứt quan hệ Tiên Lữ hiện tại (thu hồi trạng thái Nhẫn Cưới và gỡ buff Song Tu của cả hai bên).',
      guide: '/guides/#roles',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí (thu hồi Nhẫn & buff cặp đôi)',
        requirement: 'Đang trong quan hệ Tiên Lữ (/marry)',
      },
      params: [],
      components: [
        { label: 'Xác Nhận Ly Hôn', kind: 'button', style: 'danger', permission: 'Chỉ người gọi lệnh', desc: 'Xác nhận dứt khoát trước khi xóa liên kết Tiên Lữ.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users'],
        ram_cache: 'withGlobalUserLock([userId, partnerId])',
      },
      pitfalls: [
        'Ly hôn sẽ xóa ngay buff Song Tu Tiên Lữ và không hoàn lại Nhẫn Cưới đã dùng.',
      ],
      related: ['marry', 'buff', 'profile'],
    },

    // =========================================================================
    // 7. MINIGAMES (4 — TUYỆT ĐỐI KHÔNG TIẾT LỘ 45%/55% & KHÔNG TÀI XỈU/ĐOÁN SỐ)
    // =========================================================================
    {
      id: 'coinflip',
      name: '/coinflip',
      group: 'Minigames',
      usage: '/coinflip <cuoc> <mat>',
      description: 'Tung Đồng Xu Tiên Giới chọn mặt Ngửa (Tiên Ấn) hoặc Úp (Liên Ấn) với tỷ lệ trả thưởng 1:2 bằng Linh Thạch.',
      guide: '/guides/#economy',
      kpi: {
        cooldown: '5 giây / ván',
        daily_limit: 'Không giới hạn (tính tiến độ Nhiệm Vụ Minigame)',
        cost_tax: 'Mức cược 10 - 10.000 LT/ván',
        requirement: 'Đã xác nhận /updates & đủ số dư LT',
      },
      params: [
        { name: 'cuoc', type: 'Số nguyên', required: true, desc: 'Số Linh Thạch đặt cược (10 - 10.000 LT).' },
        { name: 'mat', type: 'Chuỗi (Choices)', required: true, desc: 'heads (Ngửa / Tiên Ấn) hoặc tails (Úp / Liên Ấn).' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_quests'],
        ram_cache: 'withGlobalUserLock(userId) + lastPlayMap (5s)',
      },
      pitfalls: [
        'Thưởng % LT từ Role/Thiện Cảm không cộng vào tiền thắng Minigame.',
      ],
      related: ['slots', 'blackjack', 'crash', 'bet'],
    },
    {
      id: 'slots',
      name: '/slots',
      group: 'Minigames',
      usage: '/slots <cuoc>',
      description: 'Quay Máy Tứ Bảo 4 Ô Tiên Giới (Cửu Vĩ Kim Hồ, Cực Phẩm Linh Thạch, Tiên Kiếm, Kim Đan, Huyết Liên, Cổ Phù) dừng từng ô từ trái sang phải, thưởng tối đa 1:5.',
      guide: '/guides/#economy',
      kpi: {
        cooldown: '5 giây / ván',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Mức cược 10 - 10.000 LT/ván',
        requirement: 'Đã xác nhận /updates & đủ số dư LT',
      },
      params: [
        { name: 'cuoc', type: 'Số nguyên', required: true, desc: 'Số Linh Thạch đặt cược (10 - 10.000 LT).' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_quests'],
        ram_cache: 'withGlobalUserLock(userId) + lastPlayMap (5s)',
      },
      pitfalls: [
        'Hãy chờ tin nhắn quay xong đủ 4 ô trước khi bấm lệnh mới để tránh đụng hồi chiêu 5 giây.',
      ],
      related: ['coinflip', 'blackjack', 'crash'],
    },
    {
      id: 'blackjack',
      name: '/blackjack',
      group: 'Minigames',
      usage: '/blackjack <cuoc>',
      description: 'Xì Dách Tiên Giới 21 Điểm đấu trực tiếp với Nhà Cái bằng bộ bài 4 chất: hỗ trợ Rút Bài, Dừng và Gấp Đôi (Double Down) ngay trên nút bấm tại chỗ.',
      guide: '/guides/#economy',
      kpi: {
        cooldown: '5 giây sau khi kết thúc ván',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Mức cược 10 - 10.000 LT/ván (Gấp Đôi tốn thêm 1x cược)',
        requirement: 'Đã xác nhận /updates & đủ số dư LT',
      },
      params: [
        { name: 'cuoc', type: 'Số nguyên', required: true, desc: 'Số Linh Thạch đặt cược ban đầu (10 - 10.000 LT).' },
      ],
      components: [
        { label: 'Rút Bài', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Rút thêm 1 lá bài (không vượt quá 21 điểm).' },
        { label: 'Dừng', kind: 'button', style: 'secondary', permission: 'Chỉ người gọi lệnh', desc: 'Giữ nguyên tổng điểm hiện tại và mở bài Nhà Cái.' },
        { label: 'Gấp Đôi', kind: 'button', style: 'success', permission: 'Chỉ người gọi lệnh', desc: 'Nhân đôi tiền cược, rút đúng 1 lá cuối và xét thắng thua.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_quests'],
        ram_cache: 'activeBlackjackSessions (15 phút TTL) chống ghi đè trừ cược đôi',
      },
      pitfalls: [
        'Nếu gọi /blackjack mới khi ván cũ chưa kết thúc, bot sẽ trả lại phiên đang chơi thay vì mở ván mới.',
      ],
      related: ['coinflip', 'slots', 'crash'],
    },
    {
      id: 'crash',
      name: '/crash',
      group: 'Minigames',
      usage: '/crash <cuoc> [muc_rut]',
      description: 'Phi Kiếm Độ Kiếp theo thang 7 bậc (1.00x -> 1.35x -> 1.75x -> 2.00x -> 2.60x -> 3.50x -> 5.00x): bấm Bay Tiếp để leo hệ số hoặc Chốt Lời trước khi Lôi Kiếp đánh nổ.',
      guide: '/guides/#economy',
      kpi: {
        cooldown: '5 giây sau khi kết thúc ván',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Mức cược 10 - 10.000 LT/ván',
        requirement: 'Đã xác nhận /updates & đủ số dư LT',
      },
      params: [
        { name: 'cuoc', type: 'Số nguyên', required: true, desc: 'Số Linh Thạch đặt cược (10 - 10.000 LT).' },
        { name: 'muc_rut', type: 'Chuỗi', required: false, desc: 'Hệ số tự động chốt lời (vd: 1.75, 2.0) — bỏ trống để tự bấm bay từng bước.' },
      ],
      components: [
        { label: 'Bay Tiếp', kind: 'button', style: 'primary', permission: 'Chỉ người gọi lệnh', desc: 'Thử thách bậc Lôi Kiếp cao hơn để nhân hệ số thưởng.' },
        { label: 'Chốt Lời', kind: 'button', style: 'success', permission: 'Chỉ người gọi lệnh', desc: 'Thu hồi toàn bộ tiền thưởng theo hệ số hiện tại.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['public.users', 'public.user_quests'],
        ram_cache: 'activeCrashSessions (15 phút TTL) chống mở phiên đè',
      },
      pitfalls: [
        'Bỏ dở giữa ván rồi gọi /crash mới sẽ khôi phục lại đúng phiên đang bay hiện tại.',
      ],
      related: ['coinflip', 'slots', 'blackjack'],
    },

    // =========================================================================
    // 8. ÂM NHẠC & TIỆN ÍCH SERVER (11)
    // =========================================================================
    {
      id: 'play',
      name: '/play',
      group: 'Âm Nhạc & Tiện Ích Server',
      usage: '/play <bai_hat>',
      description: 'Phát nhạc qua hệ thống Lavalink trong kênh Voice đang ngồi (hỗ trợ tên bài hát hoặc link YouTube/Spotify); tự động rời phòng sau 2 phút hết nhạc hoặc 30s phòng trống.',
      guide: '/guides/#overview',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Đang ngồi trong kênh Voice; ưu tiên Fuyumi > Caller = Staff > Others',
      },
      params: [
        { name: 'bai_hat', type: 'Chuỗi', required: true, desc: 'Tên bài hát, từ khóa tìm kiếm hoặc đường dẫn URL hợp lệ.' },
      ],
      components: [
        { label: 'Tạm Dừng / Tiếp Tục / Bỏ Qua / Dừng', kind: 'button', style: 'secondary', permission: 'Fuyumi > Caller = Staff > Others', desc: 'Bộ điều khiển trình phát ngay trên thẻ nhạc.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['BotGhost Lavalink Voice State'],
        ram_cache: 'Music player session & track queue trong Lavalink node',
      },
      pitfalls: [
        'Hãy vào kênh thoại trước khi gõ /play để Nhiễm Nhiễm tự động kết nối.',
      ],
      related: ['music', 'queue', 'sound'],
    },
    {
      id: 'music',
      name: '/music',
      group: 'Âm Nhạc & Tiện Ích Server',
      usage: '/music [thao_tac]',
      description: 'Bảng điều khiển trình phát nhạc hiện tại: Tạm dừng, Phát tiếp, Bỏ qua bài (Skip), Lặp lại (Loop), Chỉnh âm lượng và Dừng phát.',
      guide: '/guides/#overview',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Đang có phiên nhạc hoạt động trong Voice',
      },
      params: [
        { name: 'thao_tac', type: 'Chuỗi (Choices)', required: false, desc: 'pause, resume, skip, stop, loop, nowplaying.' },
      ],
      components: [
        { label: 'Tạm Dừng / Phát Tiếp / Bỏ Qua / Lặp / Dừng', kind: 'button', style: 'primary', permission: 'Fuyumi > Caller = Staff > Others', desc: 'Điều khiển nhanh bài hát đang phát.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['BotGhost Lavalink Voice State'],
        ram_cache: 'Lavalink player state',
      },
      pitfalls: [
        'Chỉ người gọi bài, Staff hoặc Fuyumi mới có quyền Skip/Stop khi đang có người nghe khác.',
      ],
      related: ['play', 'queue', 'sound'],
    },
    {
      id: 'queue',
      name: '/queue',
      group: 'Âm Nhạc & Tiện Ích Server',
      usage: '/queue [trang]',
      description: 'Xem toàn bộ danh sách hàng chờ bài hát đang xếp hàng trong trình phát nhạc, thời lượng từng bài và người yêu cầu.',
      guide: '/guides/#overview',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Đang có phiên nhạc hoạt động',
      },
      params: [
        { name: 'trang', type: 'Số nguyên', required: false, desc: 'Số trang hàng chờ muốn xem (mặc định: 1).' },
      ],
      components: [
        { label: 'Trang Trước / Trang Sau / Xáo Trộn', kind: 'button', style: 'secondary', permission: 'Ai cũng bấm được', desc: 'Điều hướng danh sách chờ nhiều bài.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['BotGhost Lavalink Voice State'],
        ram_cache: 'In-memory track queue',
      },
      pitfalls: [
        'Hàng chờ tự động xóa nếu bot rời kênh Voice do phòng trống quá 30 giây.',
      ],
      related: ['play', 'music', 'sound'],
    },
    {
      id: 'sound',
      name: '/sound',
      group: 'Âm Nhạc & Tiện Ích Server',
      usage: '/sound [preset]',
      description: 'Bật nhanh các cấu hình âm thanh (Equalizer / Sound Filter) cho Lavalink, nổi bật với Preset ASMR (volume 85% + 8D Audio, tắt Bassboost) và chế độ cân bằng chuẩn.',
      guide: '/guides/#overview',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Đang ngồi cùng kênh Voice với bot phát nhạc',
      },
      params: [
        { name: 'preset', type: 'Chuỗi (Choices)', required: false, desc: 'normal (Chuẩn), asmr (85% vol + 8D Audio), bassboost, nightcore.' },
      ],
      components: [
        { label: 'Chọn Preset Âm Thanh', kind: 'select', style: 'select', permission: 'Fuyumi > Caller = Staff > Others', desc: 'Áp dụng bộ lọc âm thanh ngay lập tức lên bài đang phát.' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['BotGhost Lavalink Filter State'],
        ram_cache: 'Lavalink filter settings',
      },
      pitfalls: [
        'Preset ASMR tự động đặt âm lượng về 85% và tắt Bassboost để bảo vệ tai nghe.',
      ],
      related: ['play', 'music', 'queue'],
    },
    {
      id: 'giveaway_create',
      name: '/giveaway_create',
      group: 'Âm Nhạc & Tiện Ích Server',
      usage: '/giveaway_create <phan_thuong> <thoi_gian> [so_giai] [yeu_cau]',
      description: 'Tạo phiên Giveaway V2 theo thời gian thực với sharded participant pool, hệ số nhân trọng số theo Role, chống Cách Ly / Locked XP và thu hồi vé nếu xóa/sửa tin nhắn điều kiện.',
      guide: '/guides/#roles',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Giới hạn theo sharded object_array BotGhost',
        cost_tax: 'Miễn phí',
        requirement: 'Quyền Ban Quản Trị / Staff tổ chức Giveaway',
      },
      params: [
        { name: 'phan_thuong', type: 'Chuỗi', required: true, desc: 'Tên phần quà Giveaway hiển thị trên thẻ.' },
        { name: 'thoi_gian', type: 'Chuỗi', required: true, desc: 'Thời lượng chạy (vd: 30m, 2h, 1d).' },
        { name: 'so_giai', type: 'Số nguyên', required: false, desc: 'Số lượng người thắng giải (mặc định: 1).' },
        { name: 'yeu_cau', type: 'Chuỗi', required: false, desc: 'Điều kiện Role, Level hoặc tin nhắn yêu cầu nếu có.' },
      ],
      components: [
        { label: 'Tham Gia Giveaway', kind: 'button', style: 'primary', permission: 'Ai cũng bấm được', desc: 'Ghi danh vào shard pool kèm trọng số Role (chặn tài khoản Cách Ly).' },
      ],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['BotGhost Custom Variables (BGVAR_ga_v2_sK object_array)'],
        ram_cache: 'Tách Listener + Worker qua Trigger Custom Event, quay thưởng Draw-time Rejection Sampling',
      },
      pitfalls: [
        'Xóa hoặc sửa tin nhắn thỏa điều kiện REQ sẽ tự động bị thu hồi vé tham gia.',
      ],
      related: ['giveaway_end', 'giveaway_list', 'giveaway_cancel', 'giveaway_check'],
    },
    {
      id: 'giveaway_end',
      name: '/giveaway_end',
      group: 'Âm Nhạc & Tiện Ích Server',
      usage: '/giveaway_end <message_id>',
      description: 'Kết thúc sớm một phiên Giveaway V2 đang chạy và quay thưởng chọn ngay người thắng hợp lệ theo trọng số.',
      guide: '/guides/#roles',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Staff / Người tạo Giveaway',
      },
      params: [
        { name: 'message_id', type: 'Chuỗi', required: true, desc: 'ID tin nhắn của phiên Giveaway cần kết thúc ngay.' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['BotGhost Custom Variables (BGVAR_ga_v2_*)'],
        ram_cache: 'Worker Trigger quay kết quả',
      },
      pitfalls: [
        'Kiểm tra đúng message_id trong kênh đang chạy Giveaway hoặc tra bằng /giveaway_list.',
      ],
      related: ['giveaway_create', 'giveaway_list', 'giveaway_cancel', 'giveaway_check'],
    },
    {
      id: 'giveaway_list',
      name: '/giveaway_list',
      group: 'Âm Nhạc & Tiện Ích Server',
      usage: '/giveaway_list',
      description: 'Liệt kê toàn bộ các phiên Giveaway V2 đang hoạt động trên server kèm số người tham gia, tổng trọng số và thời gian đếm ngược còn lại.',
      guide: '/guides/#roles',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Thành viên / Staff server',
      },
      params: [],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['BotGhost Custom Variables (BGVAR_ga_v2_*)'],
        ram_cache: 'Đọc danh sách shard hiện hành',
      },
      pitfalls: [
        'Dùng để lấy nhanh message_id trước khi chạy /giveaway_end hoặc /giveaway_cancel.',
      ],
      related: ['giveaway_create', 'giveaway_end', 'giveaway_check'],
    },
    {
      id: 'giveaway_cancel',
      name: '/giveaway_cancel',
      group: 'Âm Nhạc & Tiện Ích Server',
      usage: '/giveaway_cancel <message_id>',
      description: 'Hủy bỏ phiên Giveaway đang chạy mà KHÔNG quay thưởng và dọn sạch biến shard lưu trữ tương ứng.',
      guide: '/guides/#roles',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Staff / Người tạo Giveaway',
      },
      params: [
        { name: 'message_id', type: 'Chuỗi', required: true, desc: 'ID tin nhắn Giveaway cần hủy bỏ.' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['BotGhost Custom Variables (BGVAR_ga_v2_*)'],
        ram_cache: 'Xóa trạng thái phiên khỏi shard',
      },
      pitfalls: [
        'Hành động hủy không thể hoàn tác và không chọn người thắng.',
      ],
      related: ['giveaway_create', 'giveaway_list', 'giveaway_end'],
    },
    {
      id: 'giveaway_check',
      name: '/giveaway_check',
      group: 'Âm Nhạc & Tiện Ích Server',
      usage: '/giveaway_check <message_id> [user]',
      description: 'Kiểm tra trạng thái vé tham gia, số trọng số (weight) và điều kiện hợp lệ (REQ / Cách Ly) của bản thân hoặc thành viên trong một phiên Giveaway.',
      guide: '/guides/#roles',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Mọi thành viên (không khóa sau ADMINISTRATOR)',
      },
      params: [
        { name: 'message_id', type: 'Chuỗi', required: true, desc: 'ID tin nhắn Giveaway muốn kiểm tra.' },
        { name: 'user', type: 'Người dùng (User)', required: false, desc: 'Thành viên cần kiểm tra (bỏ trống để kiểm tra chính mình).' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['BotGhost Custom Variables (BGVAR_ga_v2_*)'],
        ram_cache: 'Đọc thông tin participant từ shard tương ứng',
      },
      pitfalls: [
        'Trả lời dạng Ephemeral riêng tư để không làm trôi kênh chat.',
      ],
      related: ['giveaway_create', 'giveaway_list'],
    },
    {
      id: 'sticky-set',
      name: '/sticky-set',
      group: 'Âm Nhạc & Tiện Ích Server',
      usage: '/sticky-set <noi_dung>',
      description: 'Ghim tin nhắn Sticky tự động gửi lại xuống cuối kênh mỗi khi có tin nhắn mới trôi qua, giúp giữ nội quy hoặc thông báo quan trọng luôn ở tầm mắt.',
      guide: '/guides/#overview',
      kpi: {
        cooldown: 'Pacing rest tự động chống spam rate limit',
        daily_limit: '1 tin nhắn Sticky / kênh',
        cost_tax: 'Miễn phí',
        requirement: 'Ban Quản Trị / Staff có quyền Quản Lý Tin Nhắn',
      },
      params: [
        { name: 'noi_dung', type: 'Chuỗi', required: true, desc: 'Nội dung tin nhắn Sticky muốn ghim cố định ở cuối kênh.' },
      ],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['BotGhost Sticky Channel Variables'],
        ram_cache: 'Theo dõi message_id sticky cũ để xóa trước khi gửi lại',
      },
      pitfalls: [
        'Luôn dùng /sticky-off để tắt gọn khi không cần ghim nữa, tránh tự xóa/gửi lại trong kênh.',
      ],
      related: ['sticky-off', 'wiki'],
    },
    {
      id: 'sticky-off',
      name: '/sticky-off',
      group: 'Âm Nhạc & Tiện Ích Server',
      usage: '/sticky-off',
      description: 'Tắt và gỡ bỏ tin nhắn Sticky đang hoạt động tại kênh hiện tại.',
      guide: '/guides/#overview',
      kpi: {
        cooldown: 'Không khóa',
        daily_limit: 'Không giới hạn',
        cost_tax: 'Miễn phí',
        requirement: 'Ban Quản Trị / Staff có quyền Quản Lý Tin Nhắn',
      },
      params: [],
      components: [],
      modals_storage: {
        modal_inputs: [],
        db_tables: ['BotGhost Sticky Channel Variables'],
        ram_cache: 'Xóa trạng thái sticky khỏi kênh hiện tại',
      },
      pitfalls: [
        'Phải gọi lệnh trực tiếp bên trong kênh đang bật Sticky.',
      ],
      related: ['sticky-set', 'wiki'],
    },
  ];

  return {
    version: '2.2',
    total: commands.length,
    commands,
  };
}
