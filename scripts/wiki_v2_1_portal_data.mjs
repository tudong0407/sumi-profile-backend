import * as cat from '../src/data/catalog.js';
import { V14_EXPLORER_MAPS } from '../src/data/v14ExpansionCatalog.js';
import { CHANGELOGS } from '../src/data/changelogs.js';

function stripDiscordTags(text = '') {
  return String(text || '')
    .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function buildPortalDatasets(resolveR2, r2Manifest = {}) {
  const safeR2 = (relPath) => (r2Manifest[relPath] ? resolveR2(relPath) : '');

  // 1. Roles & Cosmetics (Tab 40 Roles Quyền Năng + Tab Khung Viền & Ảnh Nền /frames)
  const roles = (cat.GACHA_ROLE_CATALOG || []).map((r) => {
    const buff = cat.ROLE_BUFF_CONFIG?.[r.role_id] || {};
    return {
      role_id: r.role_id,
      name: stripDiscordTags(r.name || r.role_name || r.role_id),
      rarity_key: r.rarity_key || 'common',
      rarity_label: r.rarity_label || r.rarity || '',
      discord_perms: stripDiscordTags(r.discord_perms || ''),
      chat_exp_pct: Number(buff.chat_exp_pct || 0),
      voice_exp_pct: Number(buff.voice_exp_pct || 0),
      lt_bonus_pct: Number(buff.lt_bonus_pct || 0),
      luck_pct: Number(buff.luck_pct || 0),
      description: stripDiscordTags(r.description || ''),
    };
  });

  const levelMilestones = (cat.LEVEL_ROLE_MILESTONES || []).map((m) => ({
    level: m.level,
    name: stripDiscordTags(m.name || m.role_name || `Lv.${m.level}`),
    perms: stripDiscordTags(cat.LEVEL_ROLE_DISCORD_PERMS?.[m.level] || ''),
  }));

  const frames = (cat.AVATAR_FRAMES || []).map((f) => {
    const fid = f.frame_id;
    const rel = `assets/frames/${fid}.webp`;
    const pngRel = `assets/frames/${fid}.png`;
    return {
      frame_id: fid,
      name: stripDiscordTags(f.name || fid),
      rarity: stripDiscordTags(f.rarity || ''),
      rarity_key: f.rarity_key || 'common',
      price: Number(f.price || 0),
      description: stripDiscordTags(f.description || ''),
      image_url: safeR2(rel) || safeR2(pngRel) || '',
    };
  });

  const rolesCosmeticsData = {
    roles,
    level_milestones: levelMilestones,
    frames,
  };

  // 2. Guides Data (Toàn bộ 10 chuyên mục /wiki + V2.0 + V2.1)
  const explorerMaps = (V14_EXPLORER_MAPS || []).map((m) => ({
    id: m.map_id,
    name: stripDiscordTags(m.name || m.map_id),
    min_level: Number(m.min_level || 1),
    duration_hours: Number(m.duration_hours || 1),
    stamina_cost: Number(m.stamina_cost || 0),
    image_url: safeR2(`assets/maps/${m.map_id}.webp`) || safeR2(`assets/maps/${m.map_id}.jpg`) || '',
  }));

  const guidesData = {
    version: '2.1',
    updated_at: '2026-12-03',
    categories: [
      {
        id: 'overview',
        title: 'Tổng Quan & Lộ Trình Tân Thủ (Lv.1 - Endgame)',
        badge: 'Khởi Đầu',
        summary: 'Lộ trình tu hành từ ngày đầu tiên: tạo hồ sơ tự động qua Chat/Voice, nhận pet Hóa Thạch Nham Nham Thú, điểm danh, quay số và lên đồ.',
        image_url: safeR2('assets/frames/default.webp'),
        steps: [
          { label: 'Bước 1 — Khởi tạo & Nhận thưởng', detail: 'Chat hoặc vào Voice lần đầu để tự tạo hồ sơ Lv.1. Dùng /daily nhận Linh Thạch và /updates nhận quà mở bản.' },
          { label: 'Bước 2 — Quay Trang Bị & Pet', detail: 'Dùng /roll hoặc /autoroll (phụ phí +5%) để tìm Pet, Pháp Bảo (Vũ Khí / Bảo Ngọc / Linh Hồn) và Linh Vực.' },
          { label: 'Bước 3 — Lắp Bộ & So Kèo', detail: 'Dùng /inv để quản lý Bộ 1 / Bộ 2 / Bộ 3, dùng /testbuild để thử kèo giữa các bộ trang bị miễn phí.' },
          { label: 'Bước 4 — Kinh Doanh & Tiến Hóa', detail: 'Mở quán tại /quanli từ Lv.5, trồng linh thảo /farm, luyện đan /alchemy và tiến hóa Chân Thần / Hồn Nguyên tại /tienhoa.' },
        ],
      },
      {
        id: 'realms',
        title: 'Cảnh Giới Tu Luyện & 8 Mốc Level',
        badge: 'realms',
        summary: 'Hệ thống Cảnh Giới từ Luyện Khí đến Chân Thần, mở khóa quyền năng server ở các mốc Lv.5, Lv.15, Lv.25, Lv.35, Lv.45, Lv.60, Lv.80, Lv.100.',
        steps: [
          { label: 'Nguồn EXP chính', detail: 'Chat (23-35 EXP/45s), Voice (85-135 EXP/5p), Điểm Danh /daily, Nhiệm Vụ /quest và Tháp Thí Luyện.' },
          { label: 'Mở Khóa Ô Quán /quanli', detail: 'Đạt các mốc Lv.5, Lv.20, Lv.45, Lv.70 để mở tối đa 4 ô kinh doanh trong Phố Thương Mại Tiên Giới.' },
        ],
      },
      {
        id: 'tienhoa',
        title: 'Điện Tiến Hóa Chân Thần & Hồn Nguyên (/tienhoa)',
        badge: 'Ver 2.1',
        summary: 'Hệ thống tiến hóa 3 bậc (Bản Gốc -> Chân Thần -> Hồn Nguyên) và 6 loại đá tiến hóa với giao diện 4 tab tiếng Việt.',
        image_url: safeR2('assets/items/hon_mong_tien_hoa_tinh.webp') || safeR2('assets/pets/hong_mong_cuu_vy_tien_hon_nguyen.webp'),
        steps: [
          { label: 'Tab 1 — Tiến Hóa Pet (Chân Thần)', detail: 'Yêu cầu Linh Thú Độc Nhất đạt Lv.40 & 8★ + 2 Hồng Mông Tiến Hóa Tinh + gói phí LT (1.000 LT 60% đến 9.000 LT 100%; xịt chỉ mất LT).' },
          { label: 'Tab 2 — Vũ Khí Chân Thần', detail: '30 Vũ Khí Độc Nhất/Chân Thần tiến hóa bằng Chân Thần Binh Tinh (ghép từ Mảnh tại /explorer & Bí Cảnh).' },
          { label: 'Tab 3 — Đột Phá Hồn Nguyên', detail: '30 Thú Nhân & Cửu Vĩ Hồng Hồ đạt Chân Thần Lv.100 (10★) dùng 1 Hồn Nguyên Đạo Tinh + 5 Hồng Mông Tinh mở 31 Kỹ Năng Genesis.' },
          { label: 'Tab 4 — Chế Tạo Đá', detail: 'Ghép 3 Mảnh Tinh Hoa Hỗn Độn + 1 Đồ Thần Thoại thường + 2.500 LT = 1 Hồng Mông Tiến Hóa Tinh.' },
        ],
      },
      {
        id: 'pets',
        title: 'Linh Thú, Thiện Cảm & Ví Tiêu Vặt (/pet)',
        badge: 'pets',
        summary: '231 Linh Thú chia thành 5 hệ Ngũ Hành + Tứ Đại Dị Tố, hệ thống Thiện Cảm, Khẩu Vị 12 Quán và Ví Tiêu Vặt Pet.',
        image_url: safeR2('assets/pets/hong_mong_cuu_vy_tien.webp'),
        steps: [
          { label: 'Nâng Cấp Linh Thú', detail: 'Dùng Linh Quả (/farm) hoặc Đan Dược (/alchemy) để tăng Level (tối đa Lv.100) và Linh Thú Đá/Trùng để tăng Sao (1★ - 10★).' },
          { label: 'Thiện Cảm & Khẩu Vị', detail: 'Mỗi loài Pet có 1 món Chính và danh sách món Yêu Thích tại 12 quán /quanli; giữ thiện cảm cao giúp Pet mang quà về và tránh đình công.' },
        ],
      },
      {
        id: 'equipment',
        title: 'Pháp Bảo, Cường Hóa & Bộ Set (/equip, /enchant)',
        badge: 'equipment',
        summary: '304 Pháp Bảo gồm Vũ Khí, Bảo Ngọc, Linh Hồn; nâng bậc cường hóa D -> C -> B -> A -> S -> SS -> SSS và kích hoạt Bộ Set 2 tầng.',
        steps: [
          { label: '3 Ô Trang Bị Chính', detail: 'Mỗi Linh Thú xuất trận mang tối đa 1 Vũ Khí, 1 Bảo Ngọc và 1 Linh Hồn; đồng bộ tự động vào Bộ 1 / Bộ 2 / Bộ 3.' },
          { label: 'Phân Rã & Tự Động Bán', detail: 'Dùng /dismantle thu hồi Linh Thạch từ đồ dư và /autosell để tự động lọc rác khi quay số.' },
        ],
      },
      {
        id: 'domains',
        title: 'Lãnh Địa: Linh Vực, Thần Thức & Thần Cảnh (/linhvuc)',
        badge: 'domains',
        summary: '204 Lãnh Địa kích hoạt từ Hiệp 2, tiêu hao Linh Năng Lãnh Địa để áp đặt hiệu ứng toàn cục, khắc chế hoặc cộng hưởng cùng Pháp Bảo.',
        steps: [
          { label: '3 Tầng Lãnh Địa', detail: 'Linh Vực (nền tảng), Thần Thức (tinh thần & kháng hiệu ứng) và Thần Cảnh (cảnh giới cao nhất).' },
        ],
      },
      {
        id: 'battle',
        title: 'Chiến Đấu: /battle, /bet, /dungeon, /linhmach & /testbuild',
        badge: 'battle',
        summary: 'Hệ thống chiến đấu theo lượt 1v1 & 3v3, Bí Cảnh 12 Tầng, Đấu Trường Cá Cược, Chiếm Linh Mạch SS-SSS+ và Đấu Thử Bộ Trang Bị.',
        steps: [
          { label: 'Đấu Thử /testbuild (Ver 2.1)', detail: 'So kèo trực tiếp giữa Bộ 1 / Bộ 2 / Bộ 3 của chính bạn theo chế độ 1 Trận (Battle Card + Web Log) hoặc 10 Trận (5 lượt đi trước mỗi bên), miễn phí hoàn toàn.' },
          { label: 'Bí Cảnh 12 Tầng (/dungeon)', detail: 'Chinh phục 12 tầng Bí Cảnh kiếm Mảnh Chân Thần Binh Tinh, Hồng Mông Tinh và Hồn Nguyên Đạo Tinh (Tầng 12).' },
          { label: 'Đấu Trường /bet & Linh Mạch /linhmach', detail: 'Tham gia đấu trường cá cược hoặc chiếm giữ Linh Mạch để thu Linh Thạch thụ động.' },
        ],
      },
      {
        id: 'economy',
        title: 'Kinh Tế: /roll, /autoroll, /farm, /alchemy & Minigame',
        badge: 'economy',
        summary: 'Tối ưu nguồn thu Linh Thạch qua Nông Trại, Luyện Đan, Chợ Quán /quanli, Minigame giải trí và Tự Động Quay Số /autoroll.',
        steps: [
          { label: 'Tự Động Quay Số /autoroll (Ver 2.1)', detail: 'Chọn kho (Pháp Bảo, Pet, Lãnh Địa, Role) và mục tiêu dừng (Tiên Phẩm+, Thần Thoại+, Độc Nhất, Role Vĩnh Viễn). Thu phụ phí tiện ích +5% (0% nếu dùng vé).' },
          { label: 'Nông Trại /farm & Luyện Đan /alchemy', detail: 'Trồng linh thảo thu Linh Quả và nguyên liệu, sau đó luyện thành Đan Dược tăng EXP Pet hoặc tiếp tế cho Phố /quanli.' },
          { label: 'Minigame Giải Trí', detail: 'Thử vận may hàng ngày bằng Linh Thạch với các trò tung xu, tài xỉu hoặc đoán số theo mức cược an toàn.' },
        ],
      },
      {
        id: 'explorer',
        title: 'Thám Hiểm 12 Địa Danh (/explorer)',
        badge: 'explorer',
        summary: 'Cử Linh Thú rảnh đi thám hiểm 12 đại lục để thu Linh Thạch, Mảnh Tinh Hoa Hỗn Độn và Mảnh Chân Thần Binh Tinh.',
        maps: explorerMaps,
        steps: [
          { label: 'Khóa Bộ Trang Bị Khi Thám Hiểm', detail: 'Pet đang đi /explorer sẽ khóa bộ đó; bạn có thể bấm sang Bộ 2 hoặc Bộ 3 trong /inv để tiếp tục chiến đấu bình thường.' },
        ],
      },
      {
        id: 'roles',
        title: '40 Roles Quyền Năng, Gia Tộc (/clan) & Tiên Lữ (/marry)',
        badge: 'roles',
        summary: 'Tích hợp buff Chat EXP, Voice EXP, Luck, Linh Thạch từ Role Quyền Năng, Gia Tộc và Song Tu Tiên Lữ.',
        steps: [
          { label: 'Gia Tộc & Tiên Lữ', detail: 'Gia nhập hoặc lập Gia Tộc từ Lv.20 (/clan) tham gia Clan War 24h; kết đôi Tiên Lữ (/marry) để nhận buff Song Tu.' },
        ],
      },
      {
        id: 'quanli',
        title: 'Phố Thương Mại /quanli & Bảo Dưỡng Quán (Ver 2.1)',
        badge: 'Ver 2.1',
        summary: 'Menu 100% tiếng Việt, hệ thống hao mòn 25%/ngày, phí bảo dưỡng 5% -> 10% theo cấp và mốc thưởng 100% độ bền (+3% LT & +5% Khách Quý).',
        steps: [
          { label: 'Bảo Dưỡng Quán', detail: 'Mỗi ngày quán hao mòn 25% độ bền (đóng băng khi bật Nghỉ Phép). Phí sửa tính 5% (Lv.1) đến 10% (Lv.max) doanh thu ngày của quán.' },
          { label: 'Tự Động Bảo Dưỡng & Thưởng 100%', detail: 'Bật Tự Động Bảo Dưỡng để tự sửa khi độ bền xuống <= 70%. Giữ 100% độ bền nhận +3% LT và +5% tỉ lệ Khách Quý.' },
          { label: 'Nhập Nguyên Liệu Quán (3 Gói 24h)', detail: 'Gói 1 (50 Linh Quả: +15% LT, +15% Danh Tiếng) • Gói 2 (1x Linh Quả Thanh Tâm Đan hoặc 120 Linh Quả: +22% LT, +15% Danh Tiếng, +6.25% VIP) • Gói 3 (1x Hồng Mông Tạo Hóa Đan: +30% LT, +40% Danh Tiếng, +8.75% VIP, bảo đảm >=1 Khách Quý).' },
        ],
      },
    ],
  };

  // 3. Glossary Data (Thuật ngữ & Cơ chế chiến đấu)
  const glossaryData = {
    version: '2.1',
    elements: [
      { id: 'kim', name: 'Kim', group: 'Ngũ Hành', beats: 'Mộc', weak_to: 'Hỏa', note: 'Sát thương sắc bén, xuyên giáp và phản trảm.' },
      { id: 'moc', name: 'Mộc', group: 'Ngũ Hành', beats: 'Thổ', weak_to: 'Kim', note: 'Hồi phục, độc tố và hút sinh lực.' },
      { id: 'thuy', name: 'Thủy', group: 'Ngũ Hành', beats: 'Hỏa', weak_to: 'Thổ', note: 'Khiên băng, khống chế tốc độ và thanh tẩy.' },
      { id: 'hoa', name: 'Hỏa', group: 'Ngũ Hành', beats: 'Kim', weak_to: 'Thủy', note: 'Thiêu đốt (Burn), bạo kích và dồn sát thương.' },
      { id: 'tho', name: 'Thổ', group: 'Ngũ Hành', beats: 'Thủy', weak_to: 'Mộc', note: 'Giáp dày, bất khuất và khiên chống đỡ.' },
      { id: 'phong', name: 'Phong', group: 'Tứ Đại Dị Tố', beats: 'Ưu thế tốc độ & né tránh', weak_to: 'Cân bằng', note: 'Ưu tiên ra đòn trước (First Strike) và đa kích.' },
      { id: 'loi', name: 'Lôi', group: 'Tứ Đại Dị Tố', beats: 'Choáng & xuyên khiên', weak_to: 'Cân bằng', note: 'Sát thương chuẩn và gây Tê Liệt.' },
      { id: 'quang', name: 'Quang', group: 'Tứ Đại Dị Tố', beats: 'Thanh tẩy & Hồi sinh', weak_to: 'Ám', note: 'Miễn nhiễm khống chế, hồi máu và bất tử.' },
      { id: 'am', name: 'Ám', group: 'Tứ Đại Dị Tố', beats: 'Nguyền rủa & Hút linh lực', weak_to: 'Quang', note: 'Giảm hồi máu, mị hoặc và sát thương kết liễu.' },
    ],
    terms: [
      { id: 'hyperbolic_def', category: 'Chỉ Số & Giáp', title: 'Giáp Hyperbolic (K = 10.000)', summary: 'Công thức giảm sát thương tiệm cận theo DEF/(DEF + 10.000), giúp chỉ số DEF cao vẫn có giá trị rõ rệt mà không bị bất tử tuyệt đối.' },
      { id: 'damage_types', category: 'Sát Thương', title: '4 Loại Sát Thương', summary: 'Vật Lý / Nguyên Tố (giảm bởi Giáp & Kháng), Sát Thương Chuẩn (True Damage — bỏ qua Giáp thường, chỉ giảm bởi Kháng Chuẩn), Sát Thương Độc/Thiêu Đốt (DoT) và Sát Thương Phản Đòn.' },
      { id: 'reflect', category: 'Phòng Thủ', title: 'Phản Đòn & Phản Trảm', summary: 'Trả lại một phần sát thương nhận vào về phía kẻ tấn công; có giới hạn an toàn và chịu ảnh hưởng bởi Khiên chuyên biệt.' },
      { id: 'shields', category: 'Khiên & Khắc Chế', title: 'Khiên Chuyên Biệt & 5 Cơ Chế Khắc Chế', summary: 'Bao gồm Khiên Chống DoT, 5 loại Khiên theo hệ, chuyển hóa DEF thành Giảm Sát Thương Khiên, và giới hạn Xuyên Khiên nghịch đảo tối đa 65%.' },
      { id: 'cleanse', category: 'Hiệu Ứng', title: 'Thanh Tẩy (Cleanse) Toàn Diện', summary: 'Xóa sạch toàn bộ 10 trạng thái bất lợi (kể cả Trúng Độc, Giảm Hồi Máu, Giảm SPD, Giảm ST, Giảm Chính Xác) qua hàm chuẩn hóa.' },
      { id: 'cc_charm', category: 'Khống Chế', title: 'CC, Mị Hoặc & Bất Tử', summary: 'Choáng/Đóng Băng làm mất lượt, Mị Hoặc chuyển hướng đòn đánh, Bất Tử giữ 1 HP trong thời gian hiệu lực.' },
      { id: 'dao_ap', category: 'Cảnh Giới', title: 'Đạo Áp & Bộ Set 2 Tầng', summary: 'Áp chế chỉ số khi chênh lệch bậc tiến hóa hoặc kích hoạt đủ trang bị/Lãnh Địa đồng bộ.' },
      { id: 'hon_nguyen_laws', category: 'Hồn Nguyên', title: 'Quy Tắc Hồn Nguyên (Law 1 & Law 2)', summary: 'Law 1 cân bằng nội chiến giữa các thực thể Hồn Nguyên (mirror damping); Law 2 bảo vệ ngưỡng tối thiểu trước các bậc thấp hơn.' },
      { id: 'shop_maintenance', category: 'Phố /quanli', title: 'Độ Bền Quán & Bảo Dưỡng (25%/Ngày)', summary: 'Quán giảm 25% độ bền mỗi ngày (tạm dừng khi Nghỉ Phép). Phí sửa từ 5% đến 10% doanh thu ngày theo cấp. Độ bền 100% cộng +3% LT và +5% Khách Quý.' },
    ],
  };

  // 4. Commands Directory
  const commandsData = {
    version: '2.1',
    commands: [
      { name: '/profile', group: 'Cơ Bản & Hồ Sơ', usage: '/profile [user]', description: 'Xem thẻ hồ sơ Tu Sĩ, Cảnh Giới, Linh Thạch, Khung Avatar và Linh Thú đang xuất trận.', guide: '/guides/#overview' },
      { name: '/rank', group: 'Cơ Bản & Hồ Sơ', usage: '/rank [user]', description: 'Kiểm tra cấp độ, tiến độ EXP lên cấp tiếp theo và vị trí xếp hạng.', guide: '/guides/#realms' },
      { name: '/buff', group: 'Cơ Bản & Hồ Sơ', usage: '/buff', description: 'Xem tổng hợp toàn bộ chỉ số Luck, Chat EXP, Voice EXP và Linh Thạch cộng thêm.', guide: '/guides/#roles' },
      { name: '/daily', group: 'Cơ Bản & Hồ Sơ', usage: '/daily', description: 'Điểm danh nhận Linh Thạch và duy trì chuỗi ngày.', guide: '/guides/#overview' },
      { name: '/updates', group: 'Cơ Bản & Hồ Sơ', usage: '/updates [phien_ban]', description: 'Xem nhật ký cập nhật và nhận gói quà mở bản mới nhất.', guide: '/guides/#changelogs' },
      { name: '/inv', group: 'Linh Thú & Trang Bị', usage: '/inv', description: 'Mở Túi Đồ Tiên Giới, chuyển đổi nhanh giữa Bộ 1 / Bộ 2 / Bộ 3.', guide: '/guides/#equipment' },
      { name: '/info', group: 'Linh Thú & Trang Bị', usage: '/info <ten_hoac_ma>', description: 'Tra cứu chỉ số Linh Thú / Pháp Bảo / Lãnh Địa với nút chuyển Bản Gốc, Chân Thần, Hồn Nguyên.', guide: '/guides/#pets' },
      { name: '/pet', group: 'Linh Thú & Trang Bị', usage: '/pet', description: 'Quản lý Linh Thú, nâng cấp Level/Sao, xem Thiện Cảm và Khẩu Vị quán ăn.', guide: '/guides/#pets' },
      { name: '/tienhoa', group: 'Linh Thú & Trang Bị', usage: '/tienhoa [che_do] [linh_thu] [muc_phi]', description: 'Điện Tiến Hóa Chân Thần & Hồn Nguyên 4 tab tiếng Việt và chế tạo Hồng Mông Tiến Hóa Tinh.', guide: '/guides/#tienhoa' },
      { name: '/equip', group: 'Linh Thú & Trang Bị', usage: '/equip <loai> <ma_hoac_uid>', description: 'Mặc Vũ Khí, Bảo Ngọc, Linh Hồn, Role hoặc Khung Avatar vào bộ hiện tại.', guide: '/guides/#equipment' },
      { name: '/enchant', group: 'Linh Thú & Trang Bị', usage: '/enchant <uid>', description: 'Cường hóa Pháp Bảo lên các bậc D -> SSS.', guide: '/guides/#equipment' },
      { name: '/battle', group: 'Chiến Đấu & Thí Luyện', usage: '/battle <doi_thu>', description: 'Thách đấu PvP 1v1 hoặc đấu máy luyện tập với Battle Card và Web Log 48h.', guide: '/guides/#battle' },
      { name: '/testbuild', group: 'Chiến Đấu & Thí Luyện', usage: '/testbuild [bo_1] [bo_2] [che_do]', description: 'So kèo 2 bộ trang bị của chính bạn (1 Trận hoặc 10 Trận cân bằng lượt đi trước).', guide: '/guides/#battle' },
      { name: '/dungeon', group: 'Chiến Đấu & Thí Luyện', usage: '/dungeon [tang]', description: 'Khiêu chiến Bí Cảnh Cổ Mộ 12 tầng săn Đá Tiến Hóa và Hồn Nguyên Đạo Tinh.', guide: '/guides/#battle' },
      { name: '/bet', group: 'Chiến Đấu & Thí Luyện', usage: '/bet', description: 'Đấu trường cá cược theo phiên.', guide: '/guides/#battle' },
      { name: '/linhmach', group: 'Chiến Đấu & Thí Luyện', usage: '/linhmach', description: 'Tranh đoạt Linh Mạch SS-SSS+ nhận sản lượng Linh Thạch.', guide: '/guides/#battle' },
      { name: '/roll', group: 'Kinh Tế & Phố /quanli', usage: '/roll <loai> [so_luong]', description: 'Quay Gacha Pháp Bảo, Linh Thú, Lãnh Địa hoặc Role Quyền Năng.', guide: '/guides/#economy' },
      { name: '/autoroll', group: 'Kinh Tế & Phố /quanli', usage: '/autoroll <loai> <muc_tieu> [toi_da] [giu_lai_lt]', description: 'Tự động quay số liên tiếp đến khi trúng mục tiêu (+5% phụ phí tiện ích).', guide: '/guides/#economy' },
      { name: '/quanli', group: 'Kinh Tế & Phố /quanli', usage: '/quanli', description: 'Quản lý Phố Thương Mại Tiên Giới 100% tiếng Việt: mở quán, nâng cấp, thu tiền, bảo dưỡng.', guide: '/quanli/' },
      { name: '/farm', group: 'Nông Trại & Thám Hiểm', usage: '/farm', description: 'Trồng trọt, tưới nước và thu hoạch Linh Thảo, Linh Quả.', guide: '/guides/#economy' },
      { name: '/alchemy', group: 'Nông Trại & Thám Hiểm', usage: '/alchemy', description: 'Luyện Đan Dược cho Pet và vật phẩm tiếp tế Phố Thương Mại.', guide: '/guides/#economy' },
      { name: '/explorer', group: 'Nông Trại & Thám Hiểm', usage: '/explorer', description: 'Cử Linh Thú khám phá 12 địa danh kiếm Linh Thạch và mảnh đá tiến hóa.', guide: '/guides/#explorer' },
      { name: '/clan', group: 'Xã Hội & Tra Cứu', usage: '/clan', description: 'Quản lý Gia Tộc, đóng góp và Clan War 24h.', guide: '/guides/#roles' },
      { name: '/marry', group: 'Xã Hội & Tra Cứu', usage: '/marry', description: 'Kết đôi Tiên Lữ Song Tu nhận buff chỉ số & EXP.', guide: '/guides/#roles' },
      { name: '/wiki', group: 'Xã Hội & Tra Cứu', usage: '/wiki', description: 'Mở nhanh 5 cổng tra cứu Web Wiki chính thức tại wiki.thodong.com.', guide: '/' },
    ],
  };

  // 5. Sanitized Changelogs
  const changelogsData = {
    latest_version: '2.1',
    items: (CHANGELOGS || []).map((c) => ({
      version: c.version,
      title: stripDiscordTags(c.title),
      released_at: c.released_at,
      summary: stripDiscordTags(c.summary),
      ack_reward_summary: stripDiscordTags(c.ack_reward_summary || ''),
      sections: [
        ...(c.sections || []),
        ...((c.pages || []).flatMap((p) => p.sections || [])),
      ].map((s) => ({
        heading: stripDiscordTags(s.heading),
        bullets: (s.bullets || []).map((b) => stripDiscordTags(b)),
      })),
    })),
  };

  return {
    guidesData,
    glossaryData,
    commandsData,
    rolesCosmeticsData,
    changelogsData,
  };
}
