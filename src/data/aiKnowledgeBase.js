/**
 * src/data/aiKnowledgeBase.js
 * Mini-RAG Knowledge Base (Ver 2.2 / Ver 2.3) & Cold/Slay Curated Custom Emotes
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
    '• Web Wiki chính thức: https://wiki.thodong.com/ (Codex, /guides/, /glossary/, /commands/ 70 lệnh, /quanli/, /cauca/, và /me/ đăng nhập Discord OAuth2 chỉ đọc). Tiểu thư Fuyumi là chủ nhân tối cao sở hữu Cửu Vĩ Hồng Hồ (Hồng Mông Đế Nữ).',
  ].join('\n'),

  combat: [
    '[CHIẾN ĐẤU, TRANG BỊ & TIẾN HÓA] (/battle, /party, /testbuild, /inv, /equip, /unequip, /enchant, /tienhoa):',
    '• Dùng chung 3 Loadout độc lập (Bộ 1 / Bộ 2 / Bộ 3) giữa /inv và /explorer; /testbuild so kèo 1 trận (Card+Log) hoặc 10 trận miễn phí.',
    '• Meta chiến đấu: Giáp Hyperbolic DEF (K=10.000), Hỗn Độn/Hư Không xuyên 60% Giáp, Khiên Chuyên Biệt chống DoT, Mệt Mỏi Hồi Máu từ hiệp 8, Lướt (Graze 50% ST), Thanh Tẩy đủ 10 Debuff.',
    '• /tienhoa 5 tab: (1) Pet Chân Thần (Lv.40 & 8★ + 2 Hồng Mông Tiến Hóa Tinh + 1k–9k LT = 60%–100%, thất bại giữ nguyên Hồng Mông); (2) Vũ Khí Chân Thần (Ấn B+ + 2 Chân Thần Binh Tinh + 6k LT); (3) Hồn Nguyên (Lv.100 10★ Bậc 9 + 1 Hồn Nguyên Đạo Tinh + 5 Hồng Mông Tinh + 15k LT = 70%); (4) Chế Đá; (5) Độc Bản Luyện Đỉnh (20 phôi Thần Thoại thường + 25.000 LT, hồi chiêu 7 ngày).',
  ].join('\n'),

  tower: [
    '[THÁP ĐƠN F1–F1000 & TAM THÚ THẦN THÁP 3v3 F1–F300] (/nhiemvu):',
    '• Tháp Đơn (5 lượt/ngày, reset bằng Thẻ Reset Tháp): Ver 2.3 tăng +15% LT từ F500 trở lên (F501–F1000 xoay vòng 10 Hệ thủ tháp cố định có xem trước khắc hệ). Mốc F500/750/1000 thưởng Hồn Nguyên Đạo Tinh; F650/900 thưởng Thẻ Tẩy Trần Dung Luyện; F1000 mở danh hiệu Thiên Đạo Vô Cực.',
    '• Tam Thú Thần Tháp 3v3 (F1–F300, 5 lượt/ngày): xuất trận 3 Linh Thú khác loài + 9 Pháp Bảo + Lãnh Địa riêng (có nút [Tháo Đội Hình]). Ver 2.3 tăng +20% LT toàn tháp 3v3; thắng cộng +2đ Thiện Cảm cả đội; F300 mở khung Vạn Thú Chí Tôn (+52% EXP & +52% LT). Dùng Thẻ Tẩy Tủy Tam Thú (/use) để reset thêm +5 lượt (tối đa 1 lần/ngày).',
  ].join('\n'),

  tournament: [
    '[ĐẤU TRƯỜNG ROGUELIKE ĐỘI HÌNH ẢO 30 ẢI] (/tournament):',
    '• Chinh phục 30 Ải (6 Chương × 5 Ải), Solo 1p hoặc Party 2–3p, 2 lượt/ngày; cô lập 100% (tourn_) khỏi túi đồ thật. Ver 2.3 hoàn thiện 30/30 Battle Cards + Deck Canvas trực quan.',
    '• Đầu mỗi ải hồi 100% MaxHP; mỗi chương có 1 lần Đổi Lại Thẻ; hạn chọn thẻ 90s (AFK >=5 lần tự chọn liên tiếp bị đóng băng thưởng). Trùm xuất hiện ở ải 5, 10, 15, 20, 25, 30 kèm Battle Card & Web Log.',
    '• Tổng kết nhận tối đa trần cứng 15.000 LT/người/lượt (sau mọi buff), Mảnh Hỗn Độn, Mảnh Chân Thần Binh. Dùng Thẻ Chiêu Chiến Vạn Giới (Lv.25+, tối đa 1/ngày & 2/tuần) để thêm lượt.',
  ].join('\n'),

  cauca_pond: [
    '[CÂU CÁ TIÊN HỒ THÙY ĐIẾU & LINH NGƯ TRÌ] (/cauca, /exchange fish):',
    '• /cauca gồm 7 Ngư Trường (Lv.1–100), 40 loài cá (28 hồ + 12 đặc sản 4 Mùa), 6 bậc Cần Câu, 4 Mồi, 2 Ngư Lung 6h, 6 Thủy Quái Hải Vương (rơi khung Hải Vương +12% EXP/LT), 5 món Tiên Trù, Bể Thủy Cung 6 ô (+1%/ô EXP, Luck, Quán; 0% PvP). Chợ Cá trần cứng 1.200 LT/ngày (dư chuyển thành Ngư Phù).',
    '• Linh Ngư Trì (Ao nuôi cá 8 ô — Ver 2.3): mặc định 2 ô, mở tối đa 8 ô nuôi cá sinh lợi; 3 gói thức ăn gồm 165 / 475 / 950 LT; quá 48h không cho ăn bị trừ -25%/ngày dẫn tới chết cá (>48h -25%/d).',
    '• /exchange fish: đổi tài nguyên từ cá nhận tối đa 17.8k LT (17.800 LT) & 120 NP (Ngư Phù) theo ngày/mốc quy đổi.',
  ].join('\n'),

  quanli: [
    '[PHỐ THƯƠNG MẠI TIÊN GIỚI /QUANLI]:',
    '• Mở tối đa 4 ô quán (Lv.5/20/45/70) từ 12 Quán theo 4 Mùa (7 ngày/mùa), nâng 3 trục Hiệu Suất / Danh Tiếng / Sức Chứa và xếp Pet dự bị làm Nhân Viên theo 231 khẩu vị.',
    '• Bảo Dưỡng Quán: hao mòn 25% độ bền/ngày (đóng băng khi Nghỉ Phép), giữ 100% độ bền thưởng +3% LT & +5% Khách Quý. Ca Trực Vàng (6 ca/ngày, hồi 30p): Đứng Bếp Điều Vị (+30% LT/h), Tiếp Đón Khách Quý (+20đ Thiện Cảm), Quảng Bá Lễ Hội (15 Linh Quả, +35% Khách & +10% VIP).',
    '• Ví Tiêu Vặt & Độ Khó Chịu chỉ tính Pet Chính (+34%/ngày khi 0 LT; 30k LT Quỹ Khóa V2.0 tiêu trước ví nạp, cấm rút về ví chính).',
  ].join('\n'),

  farm_alchemy_vein: [
    '[NÔNG TRẠI, LUYỆN ĐAN, THÁM HIỂM, LINH MẠCH & PET] (/farm, /autofarm, /luyendan, /explorer, /linhmach, /pet):',
    '• /farm & /autofarm: trồng nhanh toàn bộ ô trống & tự mua/gieo lại dưới Thẻ Tự Động 24h; Pet bậc 5–10 tự chăm, tưới (-30p) và thu hoạch.',
    '• /luyendan: tối đa 2 Lò (Lò #2 mở Lv.45 hoặc 2.500 LT), 6 mẻ/ngày, 6 công thức (4 LT + 2 Tinh Hoa); quá ân hạn cháy đan 30 LT + nổ khóa 4h (sửa nhanh 300 LT).',
    '• /explorer: 12 Địa danh (10k–1M lực, 2/3/6/12h); Pet Độc Nhất thất bại chuyển injured (hồi sinh bằng Cửu Chuyển Hoàn Hồn Lộ).',
    '• /linhmach: 6 Giờ Vàng (08/12/18/20/21/22h UTC+7), 4 Mỏ F→SSS+; chiếm +25% Mệt Mỏi (trần 90%, hồi -10%/h; bị cướp hồi -15%). /pet: 6 chăm sóc (+15đ, 8/ngày) & 5 thang bậc (max +40% Lực Pet, +50% EXP, +15% LT).',
  ].join('\n'),

  economy_reset_drop: [
    '[KINH TẾ, GACHA, BÍ CẢNH & 3 THẺ RESET VER 2.3] (/daily, /roll, /dothach, /bet, /dungeon, /use):',
    '• /daily thưởng LT + Luck theo chuỗi; /thuongtra 3 Điểm/ngày; Giờ Hoàng Đạo (11/17/21h) +10% Luck; /roll 80 LT (Đồ/Pet) & 90 LT (Linh Vực), Pity 350, Tay Hắc Ám chống spam <3s; /bet phiên 3p+30s, cược 50–5.000 Chip, trần 5k/ngày.',
    '• /dungeon (12 tầng, 2 lượt/ngày, 1.000–4.000 LT): cấm hồi máu/hồi sinh/bất tử, khiên giảm 50%.',
    '• Ver 2.3 — 3 Thẻ Reset (/use, stack tối đa 10): Thẻ Tẩy Tủy Tam Thú (reset +5 lượt 3v3, 1/ngày), Thẻ Khai Mở Bí Cảnh (reset +1 lượt /dungeon, 1/ngày), Thẻ Chiêu Chiến Vạn Giới (reset +1 lượt /tournament, Lv.25+, 1/ngày & 2/tuần) — rớt chéo từ 10 chế độ, 0% tự rớt ở mode cùng loại.',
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
  ],
  quanli: [
    { kw: 'quanli', w: 6 },
    { kw: 'quan li', w: 4 },
    { kw: 'pho thuong mai', w: 5 },
    { kw: 'ca truc', w: 5 },
    { kw: 'bao duong', w: 5 },
    { kw: 'vi tieu vat', w: 5 },
    { kw: 'vi be', w: 5 },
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
