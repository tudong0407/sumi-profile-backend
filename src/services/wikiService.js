/**
 * src/services/wikiService.js
 * Dữ liệu Cẩm Nang Tu Tiên SuMi Family chuẩn hóa (Ver 2.5 — 10 chuyên mục độc lập + tra cứu chi tiết 304 Pháp Bảo, 230 Linh Thú & 201 Lãnh Địa công khai).
 * Văn phong trang trọng, chuyên nghiệp, chuẩn mực tu tiên.
 * Lưu ý: Không liệt kê hoặc nhắc đến vật phẩm/linh thú/lãnh địa độc quyền cá nhân trên /wiki.
 */

import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;
import {
  EQUIPMENT_CATALOG,
  EQUIPMENT_BY_ID,
  PET_CATALOG,
  PET_BY_TYPE,
  DOMAIN_CATALOG,
  DIVINE_SENSE_CATALOG,
  DIVINE_REALM_CATALOG,
  ALL_PET_EVOLUTIONS,
  FUYUMI_SUPREME_EVOLUTION,
  ALL_EQUIP_EVOLUTIONS,
  SIGNATURE_STAGE_CONFIG,
  SIGNATURE_OFF_OWNER_LABEL,
  normalizeSignatureStage,
  getSignatureRelicAssetPath,
  getSignatureRelicStageStats,
  getSignatureRelicUltimateForStage,
  getSignatureRelicGenesisForStage,
  ALL_V20_HON_NGUYEN_BY_PET,
  upgradeHonNguyenUltimateDef,
  RARITY_TIERS,
  resolveEntityDisplayRarityKey,
  PUBLIC_BASE_URL,
  publicAssetUrl,
  FUYUMI_USER_ID,
  CHITON_ROLES,
  SUPREME_ROLES,
  MULTI_PERK_ROLES,
  SHOP_ROLE_PACKAGES,
  ROLE_BUFF_CONFIG,
} from '../data/catalog.js';
import { V14_EXPLORER_MAPS } from '../data/v14ExpansionCatalog.js';
import {
  DONG_PHU_CONSTANTS,
  DONG_PHU_CHAMBERS,
  DONG_PHU_BY_ID,
  DONG_PHU_POTIONS,
  DONG_PHU_POTION_BY_ID,
} from '../data/v26DongPhuCatalog.js';
import { LATEST_VERSION } from '../data/changelogs.js';
import { getGenesisSkillMeta } from './battleEngine/genesisEngine.js';
import {
  em,
  tierEmoji,
  roleTierEmoji,
  realmEmoji,
  elementEmoji,
  domainElementEmoji,
  itemEmoji,
  petEmoji,
  levelMilestoneEmoji,
} from '../config/emojiHelper.js';

function stripRoleGuillemets(name = '') {
  return String(name || '').replace(/^[«\s]+|[»\s]+$/g, '').trim();
}

function formatRoleBuffCompactForWiki(roleId) {
  const cfg = ROLE_BUFF_CONFIG[roleId] || {};
  const parts = [];
  if (cfg.expPct && cfg.dailyLtPct && cfg.expPct === cfg.dailyLtPct) {
    parts.push(`+${cfg.expPct}% EXP/Daily`);
  } else {
    if (cfg.expPct) parts.push(`+${cfg.expPct}% EXP`);
    if (cfg.dailyLtPct) parts.push(`+${cfg.dailyLtPct}% Daily`);
  }
  if (cfg.farmLtPct) parts.push(`+${cfg.farmLtPct}% Farm`);
  if (cfg.quanliLtPct && cfg.explorerLtPct && cfg.quanliLtPct === cfg.explorerLtPct) {
    parts.push(`+${cfg.quanliLtPct}% QL/Exp`);
  } else {
    if (cfg.quanliLtPct) parts.push(`+${cfg.quanliLtPct}% QL`);
    if (cfg.explorerLtPct) parts.push(`+${cfg.explorerLtPct}% Exp`);
  }
  if (cfg.petPowerPct) parts.push(`+${cfg.petPowerPct}% Pet`);
  if (cfg.shopDiscountPct) parts.push(`-${cfg.shopDiscountPct}% Shop`);
  if (cfg.gachaDiscountPct) parts.push(`-${cfg.gachaDiscountPct}% Roll`);
  return parts.join(', ');
}

function buildInlineRoleList(roleList) {
  return (roleList || [])
    .map((r) => `\`${stripRoleGuillemets(r.name)}\` *(${formatRoleBuffCompactForWiki(r.role_id)})*`)
    .join(' • ');
}

function buildBulletRoleList(roleList) {
  return (roleList || [])
    .map((r) => `• **${r.name}** *(\`${formatRoleBuffCompactForWiki(r.role_id)}\`)*`)
    .join('\n');
}

const WIKI_EPIC_ROLES = MULTI_PERK_ROLES.filter((r) => r.rarity_key === 'epic');
const WIKI_RARE_ROLES = MULTI_PERK_ROLES.filter((r) => r.rarity_key === 'rare');
const WIKI_COMMON_ROLES_PART1 = SHOP_ROLE_PACKAGES.slice(0, 12);
const WIKI_COMMON_ROLES_PART2 = SHOP_ROLE_PACKAGES.slice(12, 24);

export const VALID_CATEGORIES = [
  'overview',
  'realms',
  'battle',
  'equipment',
  'pets',
  'domains',
  'roles',
  'economy',
  'explorer',
  'glossary',
];

const CATEGORY_ALIASES = {
  beginner: 'overview',
  tong_quan: 'overview',
  canh_gioi: 'realms',
  dau_truong: 'battle',
  trang_bi: 'equipment',
  linh_thu: 'pets',
  linh_vuc: 'domains',
  linhvuc: 'domains',
  domain: 'domains',
  domains: 'domains',
  than_thuc: 'domains',
  thanthuc: 'domains',
  than_canh: 'domains',
  thancanh: 'domains',
  linh_vuc_than_thuc: 'domains',
  role: 'roles',
  quyen_nang: 'roles',
  chuc_nang: 'roles',
  discord_role: 'roles',
  quyen: 'roles',
  kinh_te: 'economy',
  nong_trai: 'economy',
  farm: 'economy',
  minigame: 'economy',
  kham_pha: 'explorer',
  ban_do: 'explorer',
  map: 'explorer',
  dai_luc: 'explorer',
  thuat_ngu: 'glossary',
  thuatngu: 'glossary',
  tu_dien: 'glossary',
  tudien: 'glossary',
  terms: 'glossary',
  mechanics: 'glossary',
  glossary: 'glossary',
  glossary_1: 'glossary',
  glossary_2: 'glossary',
  glossary_3: 'glossary',
  glossary_4: 'glossary',
  roles_1: 'roles',
  roles_2: 'roles',
  roles_3: 'roles',
  cauca: 'economy',
  cau_ca: 'economy',
  fishing: 'economy',
  pond: 'economy',
  linh_ngu_tri: 'economy',
  linhngutri: 'economy',
  quanli: 'economy',
  reset: 'economy',
  nhiemvu: 'economy',
  nhiem_vu: 'economy',
  tamthu: 'economy',
  tam_thu: 'economy',
  dongphu: 'economy',
  dong_phu: 'economy',
  thutrieu: 'economy',
  thu_trieu: 'economy',
  tournament: 'battle',
  giaidau: 'battle',
  giai_dau: 'battle',
  ai: 'overview',
  nhiem_nhiem: 'overview',
};

export const WIKI_METADATA = {
  title: 'Cẩm Nang Tu Tiên SuMi Family',
  subtitle: 'Cẩm nang v3.0 • Huyết Tộc Vampire & 15 Huyết Vực Cứu Cực • 294 Linh Thú (74 Hồn Nguyên) • 601 Pháp Bảo (219 Cứu Cực) • 289 Lãnh Địa • /chinhdo & 4 Chế Độ Kinh Tế V3.0',
  version: LATEST_VERSION,
  guild: 'SuMi Family (1026096141273661450)',
  guild_id: '1026096141273661450',
  bot: 'Nhiễm Nhiễm (916469360401453067)',
  bot_id: '916469360401453067',
  owner: 'Fuyumi (757091869183311872)',
  owner_id: FUYUMI_USER_ID,
  theme_color: '#ec4899',
  theme_color_dec: 15485081,
  updated_at: '2026-12-17T00:00:00.000Z',
  total_categories: 10,
};

export const WIKI_CATEGORIES = {
  overview: {
    id: 'overview',
    title: `${em('su_wiki_scroll')} Tổng Quan Tu Tiên`,
    icon: em('su_wiki_scroll'),
    description: 'Khởi đầu tu hành, lộ trình hằng ngày & toàn bộ lệnh Tu Tiên SuMi Family (v3.0) — Web Codex: [wiki.thodong.com](https://wiki.thodong.com/) • [Vạn Giới /chinhdo](https://realm.thodong.com/) • [Phố /quanli](https://wiki.thodong.com/quanli/) • [Ngư Phổ /cauca](https://wiki.thodong.com/cauca/).',
    image_url: '',
    pages: [
      {
        page: 1,
        subtitle: 'Trang 1/2 — Khởi Đầu Tân Thủ & Lộ Trình Tu Hành Mỗi Ngày',
        fields: [
          {
            name: `${em('su_sprout')} Khởi Đầu & Tích Lũy Cơ Bản`,
            value: [
              '• **Tạo Hồ Sơ Tự Động:** Chat (`23–35 EXP/45s`) hoặc Voice (`85–135 EXP/5p`) lần đầu tự khởi tạo tu sĩ.',
              '• **Trang Bị Tân Thủ:** Mặc định `Lv.1 • 0 EXP • 0 LT • 1 Slot Role` và Pet **Hóa Thạch Nham Nham Thú** *(120 ATK / 180 DEF / 100 SPD)*.',
              '• **Theo Dõi Tiến Độ:** Dùng `/profile` xem thẻ tu sĩ, `/rank` xem xếp hạng & `/buff` kiểm tra toàn bộ Luck, EXP, LT đang bật.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_sparkle')} Nhịp Tu Hành Hằng Ngày Nên Làm`,
            value: [
              '• **Điểm Danh & Khí Vận:**',
              '\u00A0\u00A0↳ `/daily` *(110–160 LT + chuỗi Luck)* • `/gieoque` *(1 lần/ngày + nút `[Thắp Linh Hương]`)* • `/uocnguyen` *(Linh Thụ Ước Nguyện)*',
              '\u00A0\u00A0↳ `/thuongtra` *(3 điểm/ngày, pha ấm hoặc Ké Chén nhận thêm LT theo % Luck)*',
              '• **Nông Trại, Luyện Đan & Pet:**',
              '\u00A0\u00A0↳ `/farm` *(gieo/tưới `-30p`/thu hoạch)* • `/luyendan` *(6 mẻ/ngày)* • `/pet` *(8 lượt chăm sóc + Quà Đồng Hành)*',
              '• **Chiến Đấu & Khám Phá:** `/nhiemvu` *(7 NV ngày + 5 HĐ tuần + Tháp Đơn 1000 Tầng + Tam Thú F1–F300)* • `/tournament` *(30 Ải Solo/Party)* • `/dungeon` *(Bí Cảnh 12 tầng)* • `/battle` & `/testbuild` • `/party` & `/linhmach` • `/explorer`',
            ].join('\n'),
            inline: false,
          },
        ],
      },
      {
        page: 2,
        subtitle: 'Trang 2/2 — Toàn Bộ Bộ Lệnh SuMi Family (v3.0)',
        fields: [
          {
            name: `${em('su_pin_sigil')} Lệnh Tu Tiên, Chiến Đấu & Kho Đồ`,
            value: [
              '• **Hồ Sơ & Khung:** `/profile` • `/rank` • `/exp` • `/frames` *(Khung/Ảnh Nền)* • `/buff` • `/doiqua` *(đổi EXP → LT)*',
              '• **Chiến Đấu, Chinh Đồ & Lãnh Địa:** `/battle` • `/testbuild` • `/chinhdo` *(Vạn Giới Chinh Đồ 3.0B)* • `/tournament` *(30 Ải)* • `/dungeon` • `/bet` • `/tienhoa` *(5 Tab: Chân Thần, Hồn Nguyên & Dung Luyện Độc Nhất)* • `/phaptuong` • `/linhvuc` • `/party` • `/linhmach` • `/nhiemvu`',
              '• **Gacha, Kho & Cường Hóa:**',
              '\u00A0\u00A0↳ `/roll` • `/autoroll` *(cả Cứu Cực • 10% phí)* • `/quaytran` *(Bể Tổng 881 món)* • `/reroll` • `/autosell` • `/shop` *(8 Quầy)* • `/shop_dacbiet` *(Chủ Nhật)* • `/use`',
              '\u00A0\u00A0↳ `/inv` • `/phapbao` • `/linhthu` • `/upgrade` • `/pet` • `/roles` • `/equip` • `/unequip` • `/enchant` *(Pet/Pháp Bảo/Huyết Vực)* • `/dismantle`',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_linhthach')} Lệnh Kinh Tế, Giải Trí & Tiện Ích Server`,
            value: [
              '• **4 Chế Độ Kinh Tế Ver 3.0 (0% Role %LT):** `/truytinh` *(Lv.1+)* • `/batdiep` *(Lv.1+)* • `/thuongdoan` *(Lv.45+)* • `/tulong` *(Lv.75+)*',
              '• **Kinh Tế & Cộng Đồng:** `/daily` • `/thuongtra` • `/gieoque` *(+Thắp Linh Hương)* • `/uocnguyen` • `/dongphu` • `/thutrieu` • `/job` • `/farm` • `/autofarm` • `/cauca` • `/quanli` • `/exchange` • `/luyendan` • `/explorer`',
              '• **Xã Hội & Bang Hội:** `/tangqua` *(4 Lớp Chống Clone)* • `/marry` *(+Ly Hôn 2 bước)* • `/giatoc` • `/top`',
              '• **Minigame, Tra Cứu & AI:** `/coinflip` • `/bet` • `/thutrieu` • `/wiki` • `/info` • `/updates` • `@Nhiễm Nhiễm`',
              '• **Tiện Ích Server:** `/play` • `/queue` • `/music` • `/sound` • `/giveaway_*` • `/sticky-set` • `/sticky-off`',
            ].join('\n'),
            inline: false,
          },
        ],
      },
    ],
    sections: [
      {
        heading: '1. Khởi Đầu Nhanh',
        content: '• Mặc định Lv.1 • 0 EXP • 0 LT • 1 Slot Role • Pet Hóa Thạch Nham Nham Thú (120 ATK / 180 DEF / 100 SPD).\n• Tích EXP tự động qua Chat (23–35 EXP/45s) & Voice (85–135 EXP/5p).',
      },
      {
        heading: '2. Bộ Lệnh Tu Tiên & Tiện Ích Server (v3.0)',
        content: '• Hồ sơ: /profile, /rank, /exp, /frames, /buff, /doiqua.\n• Chiến đấu, Chinh Đồ & Tiến Hóa: /battle, /testbuild, /chinhdo (Vạn Giới Chinh Đồ 3.0B), /tournament (30 Ải Solo/Party), /dungeon, /bet, /tienhoa (5 Tab + Dung Luyện Độc Nhất), /phaptuong, /linhvuc, /party, /linhmach, /nhiemvu (Tháp 1000 Tầng + Tam Thú F1–F300).\n• Gacha, Pet & Kho: /roll, /autoroll, /quaytran (Bể Tổng 881 món), /reroll, /autosell, /shop, /shop_dacbiet, /use, /gieoque (+Thắp Linh Hương), /inv, /phapbao, /linhthu, /upgrade, /pet, /roles, /equip, /unequip, /enchant, /dismantle.\n• Kinh tế Ver 3.0 & Cộng đồng: /truytinh, /batdiep, /thuongdoan, /tulong, /daily, /thuongtra, /uocnguyen, /dongphu, /thutrieu, /job, /farm, /autofarm, /cauca (Linh Ngư Trì 8 Ô), /quanli, /exchange (+ /exchange fish), /luyendan, /explorer, /tangqua, /marry (+Ly Hôn), /giatoc, /top, /coinflip.\n• Tra cứu, AI & Tiện ích: /wiki, /info, /updates, @Nhiễm Nhiễm • /play, /queue, /music, /sound • /giveaway_create, /giveaway_end, /giveaway_list, /giveaway_cancel, /giveaway_check • /sticky-set, /sticky-off.',
      },
    ],
    fields: [],
    content: 'Hệ thống Tu Tiên SuMi Family v3.0: Huyết Tộc Vampire & 15 Huyết Vực Cứu Cực, 15 Gen-2 Hồn Nguyên, 4 Chế Độ Kinh Tế (/truytinh, /batdiep, /thuongdoan, /tulong), Vạn Giới Chinh Đồ 3.0B (/chinhdo), Đài Quay Trấn Bể Tổng /quaytran (881 món công khai gồm 219 Cứu Cực), 60 hiệp Sudden Death (H51+), @Nhiễm Nhiễm AI Mentor 30k & 294 Linh Thú / 601 Pháp Bảo / 289 Lãnh Địa.',
  },

  realms: {
    id: 'realms',
    title: `${em('su_realm_7_hondondao')} Hệ Thống Cảnh Giới & Thăng Cấp`,
    icon: em('su_realm_7_hondondao'),
    description: '7 Đại Cảnh Giới (Lv.1–100), công thức EXP Chat/Voice & 8 mốc Level Roles.',
    image_url: '',
    pages: [
      {
        page: 1,
        subtitle: 'Trang 1/2 — 7 Đại Cảnh Giới, Slot Role & Công Thức EXP',
        fields: [
          {
            name: `${em('su_mountain')} 7 Đại Cảnh Giới & Số Slot Role Mở Khóa`,
            value: [
              `• ${realmEmoji(1)} **Luyện Khí** *(Lv.1–19)* • **1 Slot Role**`,
              `• ${realmEmoji(20)} **Trúc Cơ** *(Lv.20–39)* • **2 Slot Role** *(mở khóa Lập Gia Tộc)*`,
              `• ${realmEmoji(40)} **Kim Đan** *(Lv.40–59)* • **3 Slot Role**`,
              `• ${realmEmoji(60)} **Nguyên Anh** *(Lv.60–79)* • **4 Slot Role**`,
              `• ${realmEmoji(80)} **Hóa Thần** *(Lv.80–89)* • ${realmEmoji(90)} **Đại Thừa** *(Lv.90–99)* • ${realmEmoji(100)} **Hỗn Độn Chúa Tể** *(Lv.100)* • **5 Slot Role**`,
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_level_up')} Nguồn EXP, Công Thức & Viền/Nền`,
            value: [
              '• **Chat EXP:** `23–35 EXP / tin` *(hồi chiêu 45 giây)*',
              '• **Voice EXP:** `85–135 EXP / 5 phút` *(chấm công mỗi 12 phút)*',
              '• **EXP Lên Cấp:** `78 × Level^1.45` *(tối đa `500.000 EXP` ở Lv.100)*',
              '• **Viền & Ảnh Nền (`/shop`):** `Phàm +2% • Linh +4% • Tiên +7% • Thần Thoại +10%` EXP & LT mỗi món *(tối đa `+20%`, cộng vào `/daily`, `/job`, `/explorer` & Tháp)*',
              '• **Kiểm Tra Nhanh:** Gõ `/buff` để xem toàn bộ tỷ lệ nhân EXP & thu nhập thực nhận.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
      {
        page: 2,
        subtitle: 'Trang 2/2 — 8 Mốc Level Role & Quyền Discord Tự Động',
        fields: [
          {
            name: `${em('su_medal_role')} Mốc Lv.5 → Lv.45`,
            value: [
              `• ${levelMilestoneEmoji(5)} **Lv.5** *(\`+3% EXP\`)*: Gửi ảnh & tệp tin`,
              `• ${levelMilestoneEmoji(10)} **Lv.10** *(\`+5% EXP\`)*: Phát trực tiếp (Stream)`,
              `• ${levelMilestoneEmoji(20)} **Lv.20** *(\`+8% EXP • +5% Daily LT\`)*: Emoji Nitro liên server & Lập Gia Tộc`,
              `• ${levelMilestoneEmoji(35)} **Lv.35** *(\`+12% EXP • +10% Daily LT\`)*: Nhúng liên kết`,
              `• ${levelMilestoneEmoji(45)} **Lv.45** *(\`+15% EXP • +10% Daily LT • +5% Pet\`)*: Sticker liên server`,
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_sparkle')} Mốc Lv.60 → Lv.100 & Đặc Quyền Cao Cấp`,
            value: [
              `• ${levelMilestoneEmoji(60)} **Lv.60** *(\`+20% EXP • +15% Daily LT • +8% Pet\`)*: Gửi Voice Message`,
              `• ${levelMilestoneEmoji(80)} **Lv.80** *(\`+30% EXP • +25% Daily LT • +12% Pet\`)*: Bảng âm thanh (Soundboard)`,
              `• ${levelMilestoneEmoji(100)} **Lv.100 — Hỗn Độn Chúa Tể** *(\`+50% EXP • +50% Daily LT • +20% Pet\`)*: Âm thanh liên server`,
              '• **Đặc Quyền Nâng Cao:** Đổi nick, Thread, Ghim tin, Ưu tiên nói Voice, Mute/Move/Deafen & Buff thực chiến đến từ **65 Role Quyền Năng** (`5` Chí Tôn `0.03%`, `8` Thần Thoại `0.57%`, `12` Tiên `14%`, `16` Linh `25%`, `24` Phàm `60.4%` & `/shop`) — quản lý & Chiết Hạn `2:1` tại `/roles` *(xem mục Roles)*.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
    ],
    sections: [
      {
        heading: '1. Bảy Cảnh Giới & Slot Role',
        content: '• Lv.1–19 Luyện Khí (1 Slot) → Lv.20–39 Trúc Cơ (2 Slot) → Lv.40–59 Kim Đan (3 Slot) → Lv.60–79 Nguyên Anh (4 Slot) → Lv.80–100 Hóa Thần / Đại Thừa / Hỗn Độn Chúa Tể (5 Slot).',
      },
      {
        heading: '2. Nguồn EXP & Mốc Level Role',
        content: '• Chat: 23–35 EXP/tin (45s) • Voice: 85–135 EXP/5p (chấm công 12p) • Công thức: 78 × Level^1.45 (max 500.000 EXP). Dùng /buff xem toàn bộ Luck, EXP & Buff đang kích hoạt.\n• Mốc Level: Lv.5 (+3% EXP), Lv.10 (+5%), Lv.20 (+8% EXP/+5% Daily LT), Lv.35 (+12%/+10%), Lv.45 (+15%/+10%/+5% Pet), Lv.60 (+20%/+15%/+8%), Lv.80 (+30%/+25%/+12%), Lv.100 Hỗn Độn Chúa Tể (+50% EXP/+50% Daily LT/+20% Pet).\n• Lưu ý: EXP từ Role/Cảnh Giới áp dụng cho Chat, Voice & /job; Daily LT áp dụng 100% cho /daily & 25% hiệu lực cho /job. Viền & Ảnh Nền (/shop) áp dụng cho /daily, /job, /explorer & Tháp.',
      },
    ],
    fields: [],
    content: '7 cảnh giới từ Lv.1 đến Lv.100 mở dần tới 5 Slot Role. Chat nhận 23–35 EXP/45s, Voice nhận 85–135 EXP/5p; dùng /buff xem chi tiết toàn bộ buff.',
  },

  battle: {
    id: 'battle',
    title: `${em('su_arena')} Đấu Trường, Ngũ Hành & Linh Vực`,
    icon: em('su_arena'),
    description: 'Ngũ Hành • Tứ Đại Dị Tố, Luật 1v1 /battle, /testbuild, Giải Đấu /tournament 30 Ải, Linh Vực (Hiệp 2+), Buff SET 2 Tầng, Tháp 1000 Tầng, Tam Thú F1–F300 & Linh Mạch.',
    image_url: `${PUBLIC_BASE_URL}/api/wiki/chart/elements.webp?v=2.3`,
    pages: [
      {
        page: 1,
        subtitle: 'Trang 1/3 — Ngũ Hành, Tứ Đại Dị Tố & Luật Đấu Trường 1v1',
        image_url: `${PUBLIC_BASE_URL}/api/wiki/chart/elements.webp?v=2.3`,
        fields: [
          {
            name: `${em('su_element_wheel')} Ngũ Hành Tương Khắc & Tứ Đại Dị Tố`,
            value: [
              `• **Ngũ Hành:** ${elementEmoji('Kim')} Kim → ${elementEmoji('Mộc')} Mộc → ${elementEmoji('Thổ')} Thổ → ${elementEmoji('Thủy')} Thủy → ${elementEmoji('Hỏa')} Hỏa → Kim *(\`+30%\` khi khắc / \`-20%\` khi bị khắc)*`,
              `• **Lôi:** ${elementEmoji('Lôi')} Khắc cả Thủy & Kim *(\`+30%\`)*`,
              `• **Ám <-> Quang:** ${elementEmoji('Ám')} Ám <-> ${elementEmoji('Quang')} Quang khắc chéo hai chiều *(\`+25%\`)*`,
              `• **Hỗn Độn / Hư Không:** ${elementEmoji('Hỗn Độn')} \`×1.20\` sát thương • \`Xuyên 60% DEF\` • \`-15%\` sát thương nhận vào`,
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_crossed_swords')} Luật 1v1 (/battle) & Nhật Ký Trận Đấu Web (6 giờ)`,
            value: [
              '• **Giới hạn ngày:** PvP `15 trận/ngày` • PvE Tự Do `25 trận/ngày` *(`+40–50 LT` thắng / `-5 LT` thua)* • `/testbuild` miễn phí so Bộ `1/2/3`',
              '• **Quy tắc hiệp:** Tối đa `60 hiệp` *(Sudden Death từ **Hiệp 51+**: `-10% MaxHP/hiệp` & đốt `10%` gốc; trần `20` Linh Mạch; hồi chiêu `15 giây`)* • Thứ tự: `Lôi Quang Tốc > Final SPD`',
              '• **Công thức HP:** `(Lv × 1.000) + (Final DEF × 5) + Bonus HP`',
              '• **Hiển thị Log:** Discord hiện các hiệp mốc `1 / 5 / 10 / 15 / 20 & Kết`; bấm **Xem Nhật Ký Trận Đấu** để tua đủ từng hiệp & HP trên web *(lưu `6 giờ`)*.'
            ].join('\n'),
            inline: false,
          },
        ],
      },
      {
        page: 2,
        subtitle: 'Trang 2/3 — Linh Vực (Hiệp 2+), Đạo Áp & Buff SET 2 Tầng',
        image_url: '',
        fields: [
          {
            name: `${em('su_realm_star')} Linh Vực • Thần Thức • Thần Cảnh (Vào Sân Từ Hiệp 2)`,
            value: [
              `• **Vòng Khắc Vực:** ${domainElementEmoji('Kiếm Vực')} Kiếm → ${domainElementEmoji('Huyễn Vực')} Huyễn → ${domainElementEmoji('Trận Vực')} Trận → ${domainElementEmoji('Minh Vực')} Minh → ${domainElementEmoji('Thánh Vực')} Thánh → Kiếm`,
              '\u00A0\u00A0↳ Khi 2 Vực cùng bật: bên khắc mất `1 Mạch/hiệp`, bên bị khắc mất `2 Mạch/hiệp`.',
              '• **Cơ chế Giằng Co:** Khi 2 Vực cùng tồn tại, mỗi bên hưởng Buff Vực sân nhà *(Debuff Vực bị chặn trừ khi có `Xuyên Kháng Vực`)*.',
              '• **Thần Thức & Thần Cảnh:** Thần Thức tăng Linh Mạch, Cường Hóa Buff Vực & Kháng Trừ Mạch; Thần Cảnh tăng Cường Hóa Debuff Vực + Debuff phụ.',
              `• ${em('dao_ap_crest')} **Đạo Áp (\`1–3 hiệp\`):** Đặc quyền của Linh Vực Thần Thoại/Tối Thượng — kích hoạt ở hiệp kế tiếp sau khi đánh vỡ Vực địch.`,
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_sparkle')} Buff SET 2 Tầng (Không Cộng Dồn)`,
            value: [
              '• **Cách tính món SET:** Đếm theo tổng số món **cùng Hệ** đang mặc `(1 Pet + 3 Pháp Bảo + 1 Linh Vực)`.',
              '• **Tầng 1 — Full Hệ Thường:** `4/4` món nhận **`+8%`** • `5/5` món nhận **`+12%`** toàn chỉ số.',
              '• **Tầng 2 — Set Thần Thoại Cùng Hệ:**',
              '\u00A0\u00A0↳ `2 / 3 / 4 / 5` món nhận **`+6% / +12% / +18% / +25%`** toàn chỉ số.',
              '\u00A0\u00A0↳ Mốc **`5/5`** thưởng thêm **`+10% Xuyên DEF`** và **`+1 Linh Mạch`**.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
      {
        page: 3,
        subtitle: 'Trang 3/3 — Phân Biệt Sát Thương Qua Khiên & Tổ Đội Linh Mạch',
        image_url: '',
        fields: [
          {
            name: `${em('su_thunder_hax')} Sát Thương Vào Khiên vs Trừ Thẳng HP`,
            value: [
              '• **Đánh Vào Khiên Trước:** **Sát Thương Thường**, **Bạo Kích (Crit)**, **Sát Thương Kỹ Năng** và **Phản Công Khi Né** đều trừ Khiên trước rồi mới vào HP.',
              '• **Trừ Thẳng HP (Bỏ Qua Khiên & DEF):**',
              '\u00A0\u00A0↳ **Phản Đòn** *(tổng trần `85%`)* • **Nổ Hộ Thuẫn** • **Độc / Thiêu Đốt (DoT trần `28%`)**',
              '\u00A0\u00A0↳ **Hút Sinh Lực định kỳ** • **Mị Hoặc Phản Phệ**',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('vein_mine_sssp', em('vein_mine_sp'))} Tổ Đội Săn Mỏ Linh Mạch (/party & /linhmach)`,
            value: [
              '• **6 Khung Giờ Vàng:** `08:00 • 12:00 • 18:00 • 20:00 • 21:00 • 22:00` — mở **4 mỏ/đợt**.',
              '• **Phân Hạng Mỏ (`F → SSS+`):** Lực Boss `8.4k → 850k` • Thu nhập `6–125 LT/phút` *(`+15%` Clan, mỏ `SSS+` xuất hiện `1%`)*.',
              '• **Cơ Chế Boss & HAX:** Từ `A → SSS+` có **Dư Chấn AoE `35–55%`**; từ `S+` trở lên có HAX chống cấu máu & DoT mạnh.',
              '• **Độ Mệt Mỏi:** Thắng `+25%` *(trần `90%`, tự hồi `-10%/giờ`)* • Bị cướp mỏ hồi `-15%` *(giữ tối thiểu `10%`)* • Vào `/explorer` khi đang giữ mỏ sẽ hủy mỏ nhưng giữ Mệt Mỏi.',
              '• **Đấu Trường `/tournament` (30 Ải Solo & Party `1–3` người):** `2 lượt/ngày` *(thêm qua **Thẻ Chiêu Chiến Vạn Giới**)*, đội hình ảo cô lập `100%`, hồi `100% MaxHP` đầu ải, **`30/30` ải** xuất Battle Card + Web Log `1 giờ` + Ảnh Nháp `1500×750`, trần cứng **`15.000 LT/người/lượt`**.',
              '• **Tháp Đơn & Tam Thú (`/nhiemvu`):** Tháp Đơn `F500+` tăng **`+15% LT`**; Tam Thú `F1–F300` tăng **`+20% LT`**, có nút **`[Tháo Đội Hình]`** & Ảnh Đội Hình `1600×800`.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
    ],
    sections: [
      {
        heading: '1. Ngũ Hành & Dị Tố',
        content: `• Kim → Mộc → Thổ → Thủy → Hỏa → Kim (+30% / -20%).\n• Lôi khắc Thủy & Kim (+30% / -20%); Ám <-> Quang (+25% hai chiều); Hỗn Độn/Hư Không (×1.20 sát thương, Xuyên 60% DEF, -15% ST nhận).`,
      },
      {
        heading: '2. Đấu Trường 1v1, Web Logs 6 giờ, /tournament 30 Ải, Tháp 1000 Tầng & Tam Thú F300',
        content: '• Thứ tự: Lôi Quang Tốc > Final SPD; HP = (Lv × 1.000) + (Final DEF × 5) + Bonus HP; max 60 hiệp (Sudden Death từ Hiệp 51+ cắt -10% MaxHP/hiệp & đốt 10%, trần 20 Linh Mạch).\n• Sát thương thường đánh vào Khiên trước; Bạo kích ×1.75; Sát thương kỹ năng trừ DEF × 0.4 và đánh vào Khiên trước. Sát thương chuẩn trừ thẳng HP, bỏ qua DEF & Khiên (Phản Đòn trần tổng 85%, Nổ Hộ Thuẫn, DoT 28%, Hút Sinh Lực, Mị Hoặc Phản Phệ). Phản Công khi né đòn vẫn đánh vào Khiên trước.\n• Discord hiện Hiệp 1/5/10/15/20 & Kết; bấm Xem Nhật Ký Trận Đấu để xem đủ từng hiệp trên Web (lưu 6 giờ).\n• Linh Vực (/linhvuc) vào trận từ Hiệp 2 (Kiếm → Huyễn → Trận → Minh → Thánh → Kiếm); Thần Thoại có Đạo Áp Cấp 2; 15 Huyết Vực Cứu Cực Vampire có Mode Shock & Khắc Ấn D–S.\n• /tournament: Roguelike 30 Ải (Solo 1v1 & Party 1–3 người), 2 lượt/ngày (thêm bằng Thẻ Chiêu Chiến Vạn Giới), đội hình ảo cô lập 100%, hồi 100% MaxHP đầu mỗi ải, 30/30 ải đều xuất Battle Card + Web Log (1 giờ) + Ảnh Nháp 1500×750, trần cứng 15.000 LT/người/lượt.\n• /nhiemvu: Tháp Đơn 1000 Tầng (F500+ tăng +15% LT; F501–F1000 cố định kèm Soi Thủ Tháp) & Tam Thú Thần Tháp F1–F300 (3v3 / 3vBoss AoE 25–55%, +20% LT, hỗ trợ [Tháo Đội Hình] & Ảnh Đội Hình 1600×800, F300 mở khóa viền Vạn Thú Chí Tôn).\n• /party & /linhmach: Mở 6 khung giờ vàng (08/12/18/20/21/22h), spawn 4 mỏ/đợt (F→SSS+: 8.4k→850k Lực, 6–125 LT/phút, tỉ lệ SSS+ 1%), thắng +25% Mệt Mỏi (trần 90%), bị cướp mỏ hồi -15% (còn 10%), đi /explorer hủy giữ mỏ nhưng giữ Mệt Mỏi.',
      },
    ],
    fields: [],
    content: 'Đấu Trường /battle kết hợp Ngũ Hành, HAX & Linh Vực (Hiệp 2+), cùng Giải Đấu Roguelike /tournament 30 Ải, Tháp Đơn 1000 Tầng & Tam Thú F1–F300. Discord hiện các hiệp mốc 1/5/10/15/20 & Kết; xem từng hiệp chi tiết trên Web Logs (lưu 6 giờ).',
  },

  equipment: {
    id: 'equipment',
    title: `${em('su_crossed_swords')} Trang Bị Loadout (598 Pháp Bảo Công Khai)`,
    icon: em('su_crossed_swords'),
    description: '248 Vũ Khí • 175 Bảo Ngọc • 175 Chiến Hồn công khai (gồm 204 Chuyên Vũ Cứu Cực + 15 Huyết Vực Cứu Cực = 219 Cứu Cực tại /quaytran), 144 Tiến Hóa Chân Thần & Dung Luyện.',
    image_url: '',
    pages: [
      {
        page: 1,
        subtitle: 'Trang 1/2 — 3 Nhóm Pháp Bảo (598 Công Khai: 394 Chuẩn + 204 Chuyên Vũ Cứu Cực)',
        fields: [
          {
            name: `${em('su_shield_def')} 3 Slot Pháp Bảo & Đài Quay Trấn Bể Tổng (/quaytran)`,
            value: [
              `• ${em('su_crossed_swords')} **Vũ Khí (248 món):** Chủ công **ATK • SPD • Crit** & hiệu ứng HAX tấn công *(75 Vũ Khí Chân Thần + 68 Vũ Khí Cứu Cực)*`,
              `• ${em('su_linhthach')} **Bảo Ngọc (175 món):** Chủ thủ **DEF • HP • Khiên** & kháng hiệu ứng *(35 Bảo Ngọc Chân Thần + 68 Bảo Ngọc Cứu Cực)*`,
              `• ${em('su_thunder_hax')} **Chiến Hồn (175 món):** Cộng **chỉ số tổng** & **HAX đa tầng** *(34 Chiến Hồn Chân Thần + 68 Chiến Hồn Cứu Cực)*`,
              '• **Đài Quay Trấn (`/quaytran` — Bể Tổng 881 món):** `219` Cứu Cực công khai (`204` Chuyên Vũ + `15` Huyết Vực Vampire • `0.0065%`, Hard Pity `9.580`, Dạng 1→3, `R1–R5`) cùng `391` Pháp Bảo & `271` Lãnh Địa thường/Thần Thoại.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_gacha_dice')} Tỉ Lệ Rớt /roll (135 LT) & Bảo Hiểm Pity 450`,
            value: [
              `• ${tierEmoji('common')} **Phàm Phẩm:** \`60.40%\` • ${tierEmoji('rare')} **Linh Phẩm:** \`25%\` • ${tierEmoji('epic')} **Tiên Phẩm:** \`14%\``,
              `• ${tierEmoji('mythic')} **Thần Thoại+:** \`0.60%\` *(99 Độc Nhất toàn server + 195 Thần Thoại thường)*`,
              '\u00A0\u00A0↳ Tách cố định `0.015%` Độc Nhất *(không chịu Luck)* + `0.585% × Hệ Số Luck` Thần Thoại thường.',
              '• **Pity Thần Thoại 450:** Chạm `450` lượt `/roll` chắc chắn nổ Thần Thoại+ *(`97.5%` Thường / `2.5%` Độc Nhất)*.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
      {
        page: 2,
        subtitle: 'Trang 2/2 — Khắc Ấn D→S, Tiến Hóa, Dung Luyện Độc Nhất & Quản Lý Kho',
        fields: [
          {
            name: `${tierEmoji('supreme')} Khắc Ấn (/enchant), Rèn Đá & Dung Luyện Độc Nhất`,
            value: [
              '• **Bậc Khắc Ấn (`/enchant`):** `D +0% • C +8% • B +18% • A +32% • S +50%`',
              '\u00A0\u00A0↳ Tỉ lệ gốc `A → S` là **`20%`**, mỗi lần trượt cộng **`+5%` Pity**; dùng **Đá Khắc Ấn Tuyệt Đối** đảm bảo lên **100%**.',
              '• **Xưởng Rèn Đá (`/tienhoa` Tab 4):** Dùng **1 Vũ Khí / Bảo Ngọc / Chiến Hồn Thần Thoại thường** + `3 Mảnh Hỗn Độn` + `10.000 LT` → chế **`1 Hồng Mông Tiến Hóa Tinh`** *(Binh Tinh `8.000 LT`)*.',
              '• **Dung Luyện Độc Nhất (`/tienhoa` Tab 5):** Hiến **`35` phôi Thần Thoại thường** + **`120.000 LT`** → `65%` thành công luyện **`1` Độc Nhất** chưa có chủ *(trượt đốt 10 phôi yếu nhất + CD 3 ngày; CD thành công 14 ngày; Thẻ Tẩy Trần `95.000 LT`, `1/tuần`)*.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_backpack')} Quy Tắc Sở Hữu & Lệnh Kho Đồ`,
            value: [
              '• **Quay Trùng Pháp Bảo:** Tự cộng dồn số lượng và giữ tư chất Khắc Ấn cao nhất giữa các bản.',
              '• **Bộ 1 / 2 / 3 (`/inv`):** Phối 3 bộ trang bị độc lập, đồng bộ hai chiều cùng `/explorer` & `Tam Thú`; hiển thị nhãn **`(Bộ X)`** đồng bộ qua `/inv`, `/phapbao`, `/linhthu`, `/linhvuc` & `/equip`.',
              '• **Quản Lý Nhanh:** `/phapbao` *(xem kho)* • `/equip` *(đeo)* • `/unequip` *(tháo)* • `/autosell` *(tự bán)* • `/dismantle` *(phân giải)*.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
    ],
    sections: [
      {
        heading: '1. 3 Slot Pháp Bảo (598 Công Khai: 394 Chuẩn + 204 Chuyên Vũ Cứu Cực)',
        content: '• Vũ Khí (248): ATK, SPD, CRIT & HAX công • Bảo Ngọc (175): DEF, HP, Khiên & kháng • Chiến Hồn (175): Chỉ số tổng & HAX đa tầng • 144 Pháp Bảo Chân Thần (75 Vũ Khí + 35 Bảo Ngọc + 34 Chiến Hồn) & 219 Cứu Cực công khai tại /quaytran (204 Chuyên Vũ + 15 Huyết Vực Vampire, Dạng 2: 80 TT + 80k LT, Dạng 3: 160 TT + 180k LT, R1–R5).',
      },
      {
        heading: '2. Tỉ Lệ Rớt, Dung Luyện Độc Nhất & Quy Tắc Sở Hữu',
        content: '• Phàm 60.40% • Linh 25% • Tiên 14% • Thần Thoại+ 0.60% (tách cố định 0.015% Độc Nhất miễn nhiễm Luck + 0.585% × Luck Thần Thoại thường, Pity 450 nổ 2.5% Độc Nhất).\n• Quay trùng cộng dồn & giữ tư chất Khắc Ấn cao nhất; hỗ trợ tự bán qua /autosell, xem kho /phapbao, tháo /unequip, nâng D→S qua /enchant, Quay Trấn Bể Tổng /quaytran & Dung Luyện Độc Nhất (35 phôi + 120k LT, 65%, CD 14d) tại /tienhoa Tab 5.',
      },
    ],
    fields: [],
    content: '598 Pháp Bảo công khai (394 chuẩn + 204 Chuyên Vũ Cứu Cực /quaytran), 144 Pháp Bảo Chân Thần (75 Vũ Khí • 35 Bảo Ngọc • 34 Chiến Hồn), hỗ trợ /phapbao, /equip, /unequip, /enchant, /autosell & /tienhoa Tab 5 Dung Luyện Độc Nhất (35 phôi + 120k LT).',
  },

  pets: {
    id: 'pets',
    title: `${em('su_pet_paw')} Linh Thú Tiên Giới (293 Công Khai • 153 Chân Thần • 74 Hồn Nguyên)`,
    icon: em('su_pet_paw'),
    description: '293 Linh Thú công khai (294 tổng gồm Tứ Tộc Thú Nhân • Tinh Linh • Thiên Thần • Huyết Tộc Vampire), Tiến Hóa /tienhoa 5 Tab (74 Hồn Nguyên, Dung Luyện Độc Nhất), Pháp Tướng /phaptuong & Thiện Cảm /pet.',
    image_url: '',
    pages: [
      {
        page: 1,
        subtitle: 'Trang 1/2 — Phẩm Cấp, Tăng Cấp (/upgrade), Tiến Hóa & Pháp Tướng',
        fields: [
          {
            name: `${em('su_pet_paw')} 293 Linh Thú Công Khai & Tăng Cấp (/upgrade)`,
            value: [
              '• **Pet Khởi Đầu:** `Hóa Thạch Nham Nham Thú` *(Phàm • 120 ATK / 180 DEF / 100 SPD)*.',
              '• **Phân Hạng (293 Pet công khai):** Phàm `13` • Linh `13` • Tiên `14` • Thần Thoại `100` • Độc Nhất `153` *(gồm Tứ Tộc Hồn Nguyên: Thú Nhân, Tinh Linh, Thiên Thần/Angel & 5 Huyết Tộc Vampire với luật 6-Cứu-Cực)*.',
              '• **Tăng Trưởng & `/upgrade`:** `Lv.1→100` tăng **`+550%`**, `1★→10★` tăng **`+135%`** *(tổng **`7.85×`** gốc)* — nâng bằng **Linh Thạch**, **Linh Quả (`8 EXP`)**, **Thanh Tâm Đan (`+1.200 EXP`)** hoặc **Hồng Mông Tạo Hóa Đan (`+3.000 EXP`)**.',
              '• **Công Thức Chiến Lực:** `(ATK × 3) + (DEF × 2) + (SPD × 2) + (Lv × 50) + Trang Bị`.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${tierEmoji('evolved_supreme')} Tiến Hóa /tienhoa & Pháp Tướng /phaptuong`,
            value: [
              '• **Chân Thần (`/tienhoa` Tab 1):** `153` Pet Độc Nhất công khai đạt **`Lv.40 & 8★`** + **`2 Hồng Mông`** + `5k–30k LT` mở **Ultimate**.',
              '• **Hồn Nguyên (`/tienhoa` Tab 3):** `74` thực thể Hồn Nguyên (Tứ Tộc: Thú Nhân, Tinh Linh, Thiên Thần & Huyết Tộc Vampire) đạt Chân Thần `Lv.100 (10★)` + **`1 Đạo Tinh` + `5 Hồng Mông` + `60.000 LT`** (`70%`) mở **74 Kỹ Năng Genesis**.',
              '• **Pháp Tướng & Thái Sơ (`/phaptuong`):** Dùng Linh Nguyên tích từ Ví Bé `/quanli` thức tỉnh 1 trong 3 nhánh Hệ (`100%→200%`), chạm `200%` thăng hoa Thái Sơ hợp nhất cả **3/3 nhánh (`300%→400% MAX`)**.',
              '• **Dung Luyện Độc Nhất (`/tienhoa` Tab 5):** Hiến `35` phôi Thần Thoại thường + `120.000 LT` (`65%`, CD `14d`) luyện 1 Độc Nhất chưa có chủ *(trượt đốt 10 phôi yếu nhất + CD 3d; Thẻ Tẩy Trần `95.000 LT`, `1/tuần`)*.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
      {
        page: 2,
        subtitle: 'Trang 2/2 — Thiện Cảm /pet, Tự Chăm & Thu Farm, Quà Đồng Hành & /frames',
        fields: [
          {
            name: `${em('bond_tier_max', em('su_sparkle'))} Thiện Cảm Linh Thú (/pet) & 5 Buff Tuyến Tính`,
            value: [
              '• **5 Thang Bậc:** Phàm `3 Bậc (120đ)` • Linh `5 (1.200đ)` • Tiên `7 (4.200đ)` • Thần Thoại `8 (7.200đ)` • Độc Nhất & Chân Thần `10 Bậc (12.000đ)`',
              '• **5 Buff Tuyến Tính (Trần Bậc 10/10):** **`+40%` Lực Pet** • **`+30%` EXP `/upgrade`** • **`+15%` Sống `/explorer`** • **`+50%` EXP Tu Sĩ** • **`+15%` LT Toàn Nguồn** *(trừ Minigame, `/dismantle`, `/exchange`, `/tangqua`, `/updates`)*',
              '• **Cách Tăng Điểm:** Chăm tay `8 lượt/ngày × +15đ` *(30s)* • Battle `+2đ` *(20/ngày)* • Tháp/Mạch `+3đ` *(15/ngày)* • **Tam Thú Thần Tháp `+2đ` cho cả 3 Pet *(trần 15/ngày)*** • `/explorer` `+10..25đ` • Quà thường trần **`300đ/ngày`**, **Mảnh Hỗn Độn (`+350đ`) & Hồng Mông (`+1.800đ`) không trần** • AI Tâm Tình (`5/ngày` Thần Thoại, `10/ngày` Độc Nhất).',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('bond_gift_box', em('su_gift'))} Tự Chăm & Thu Farm, Quà Đồng Hành & Viền Chân Thần`,
            value: [
              '• **Tự Chăm & Thu Hoạch `/farm` (Bậc 5+):** `25% → 100%` (Chân Thần `10/10`) tự tưới/cho ăn `-30p` **chống héo**, tự thu ô chín & gửi DM khi tắt Auto 24h.',
              '• **Quà Đồng Hành (Bậc 4+):** Pet tự tặng **`100–400 LT`** *(tối đa `12%` TT, `5%` Đá Khắc Ấn Tuyệt Đối, `4%` Mảnh Hỗn Độn, `0.5%` Hồng Mông ở Bậc 10)* tại **`/pet` đầu ngày (`100%`)** & thu **`/farm` (`25%`)**.',
              '• **Viền Chân Thần & Đỉnh Cao (`/frames`):** Tiến Hóa + Bậc `10/10` mở Viền Chân Thần *(`+50% LT Điểm danh/Nghề & +50% EXP Chat/Voice`)*; Tam Thú F300 mở **Vạn Thú Chí Tôn** *(`+52% EXP/+52% LT`)*; hạ Thủy Quái `/cauca` mở **Hải Vương Thùy Điếu** *(`+12% EXP/+12% LT`)*.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
    ],
    sections: [
      {
        heading: '1. Tổng Quan Linh Thú, Tiến Hóa 5 Tab, Hồn Nguyên & Pháp Tướng',
        content: '• Xuất trận /battle & Tam Thú Thần Tháp với Hệ Ngũ Hành, HAX & Khắc Ấn D→S riêng. Tân thủ nhận sẵn Hóa Thạch Nham Nham Thú.\n• /tienhoa (5 Tab): 153 Pet Độc Nhất công khai tiến hóa Chân Thần (5k–30k LT); 74 thực thể Hồn Nguyên (Tứ Tộc: Thú Nhân, Tinh Linh, Thiên Thần & 5 Huyết Tộc Vampire, +60.000 LT, 70%) với 74 Thần Kỹ Genesis; Tab 5 Dung Luyện Độc Nhất (35 phôi + 120.000 LT, 65%, CD 14d).\n• /phaptuong: 30 nhánh Pháp Tướng (100%→200%) & 10 Thái Sơ hợp nhất 3/3 (300%→400% MAX).\n• Công thức Chiến Lực: (ATK × 3) + (DEF × 2) + (SPD × 2) + (Lv × 50) + Trang Bị.',
      },
    ],
    fields: [],
    content: '293 Linh Thú công khai (294 tổng gồm Tứ Tộc Thú Nhân • Tinh Linh • Thiên Thần • Huyết Tộc Vampire): 13 Phàm • 13 Linh • 14 Tiên • 100 Thần Thoại • 153 Độc Nhất hỗ trợ /tienhoa 5 Tab (74 Hồn Nguyên, Dung Luyện Độc Nhất) & /phaptuong.',
  },

  domains: {
    id: 'domains',
    title: `${em('su_realm_star')} Linh Vực • Thần Thức • Thần Cảnh (286 Món Công Khai)`,
    icon: em('su_realm_star'),
    description: '130 Linh Vực • 78 Thần Thức • 78 Thần Cảnh công khai (289 tổng, gồm 15 Huyết Vực Cứu Cực Vampire & 60 Lãnh Địa V3.0), cơ chế Linh Mạch, Khắc Vực & Gacha /roll loai:domain /quaytran.',
    image_url: '',
    pages: [
      {
        page: 1,
        subtitle: 'Trang 1/2 — 3 Slot Lãnh Địa (286 Món Công Khai • Hiệp 2+)',
        fields: [
          {
            name: `${em('su_realm_star')} Linh Vực (130 Món Công Khai) — Nền Tảng Lãnh Địa`,
            value: [
              '• **15 Phàm / Linh / Tiên:** Mở đầu cơ chế Linh Mạch từ Hiệp 2 với buff/debuff cơ bản.',
              '• **54 Thần Thoại Thường & 56 Tối Thượng Độc Nhất:** `6–7 Mạch`, **Xuyên Kháng Vực**, **Áp Chế Buff Vực Địch** & **Đạo Áp Cấp 2 / 2+** *(gồm `30` Linh Vực V3.0 `+20%`)*.',
              '• **5 Huyết Vực Cứu Cực (Vampire — `/quaytran`):** Dạng `1–3`, `R1–R5`, Khắc Ấn `D–S` (`/enchant loai:domain`), bào mạch địch → Mode Shock vĩnh viễn.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('dao_ap_crest')} Thần Thức (78 Món) & Thần Cảnh (78 Món)`,
            value: [
              '• **Thần Thức (78):** `9 Phàm/Linh/Tiên • 42 Thần Thoại • 22 Độc Nhất • 5 Huyết Thức Cứu Cực`',
              '\u00A0\u00A0↳ Cộng **`+1 → +8` Linh Mạch tối đa**, tăng **Cường Hóa Buff Vực** & **Kháng Trừ Linh Mạch Khắc Vực**.',
              '• **Thần Cảnh (78):** `9 Phàm/Linh/Tiên • 42 Thần Thoại • 22 Độc Nhất • 5 Huyết Cảnh Cứu Cực`',
              '\u00A0\u00A0↳ Tăng **Cường Hóa Debuff Vực** & áp thêm **Debuff phụ riêng** *(DoT Thần Cảnh chịu Kháng Độc/Đốt & Bất Tử)*.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
      {
        page: 2,
        subtitle: 'Trang 2/2 — Ngũ Hành Khắc Vực, Gacha, Chế Đá & Dung Luyện Độc Nhất',
        fields: [
          {
            name: `${em('su_element_wheel')} Vòng Khắc Vực 5 Hệ & Cơ Chế Đạo Áp`,
            value: [
              `• **Vòng Khắc Vực:** ${domainElementEmoji('Kiếm Vực')} Kiếm → ${domainElementEmoji('Huyễn Vực')} Huyễn → ${domainElementEmoji('Trận Vực')} Trận → ${domainElementEmoji('Minh Vực')} Minh → ${domainElementEmoji('Thánh Vực')} Thánh → Kiếm`,
              '• **Mất Linh Mạch Khi Đối Đầu:** Bên khắc mất **`1 Mạch/hiệp`**, bên bị khắc mất **`2 Mạch/hiệp`** *(trừ khi kích hoạt Kháng Trừ Mạch)*.',
              '• **Đạo Áp (`1–3 hiệp`):** Chỉ kích hoạt sau khi Vực Thần Thoại/Tối Thượng đánh vỡ Vực đang bật của đối thủ.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_gacha_dice')} Gacha /roll loai:domain, Trang Bị & Dung Luyện Độc Nhất`,
            value: [
              '• **Gacha (`/roll loai:domain`):** `150 LT/lượt` (`1.350/10`) • Phàm `60.40%` • Linh `25%` • Tiên `14%` • Thần Thoại+ `0.60%` *(Pity `450` riêng)*.',
              '• **Trang Bị & Tam Thú:** Dùng `/linhvuc` hoặc `/inv` Bộ `1/2/3` *(Tam Thú Thần Tháp chỉ gắn Vực ở Đội Trưởng Slot #1)*; bấm 3 nút bên dưới để xem thẻ chi tiết.',
              '• **Chế Đá & Dung Luyện Độc Nhất (`/tienhoa` Tab 4 & 5):** Dùng Lãnh Địa Thần Thoại thường dư để rèn `Hồng Mông Tiến Hóa Tinh` hoặc góp vào `35` phôi cửa **Dung Luyện Vạn Bảo**!',
            ].join('\n'),
            inline: false,
          },
        ],
      },
    ],
    sections: [
      {
        heading: '1. Hệ Thống 3 Slot Vực (286 Món Công Khai — Hiệp 2+)',
        content: '• Linh Vực (130 công khai gồm 5 Huyết Vực Cứu Cực Vampire & 30 Linh Vực V3.0): cung cấp Linh Mạch (3→9, trần 20 LM), Buff phe ta, Debuff phe địch, Xuyên Kháng Vực, Áp Chế Buff Vực Địch & Đạo Áp.\n• Thần Thức (78 công khai gồm 5 Huyết Thức Cứu Cực): cộng +1→+8 Linh Mạch tối đa, Cường Hóa Buff Vực & Kháng Trừ Linh Mạch Khắc Vực.\n• Thần Cảnh (78 công khai gồm 5 Huyết Cảnh Cứu Cực): tăng Cường Hóa Debuff Vực + kèm Debuff phụ riêng (DoT Thần Cảnh chịu Kháng Độc/Đốt & Bất Tử).',
      },
      {
        heading: '2. Ngũ Hành Khắc Vực & Lệnh Quản Lý',
        content: '• Vòng Khắc Vực 5 hệ: Kiếm Vực → Huyễn Vực → Trận Vực → Minh Vực → Thánh Vực → Kiếm Vực (bên khắc chỉ mất 1 Mạch/hiệp, bên bị khắc mất 2 Mạch/hiệp).\n• Sở hữu qua /roll loai:domain (150 LT/lượt, 0.60% Thần Thoại+, Pity 450 riêng), /quaytran (Bể Tổng 881 món gồm 15 Huyết Vực Cứu Cực) hoặc /tienhoa Tab 5 Dung Luyện Vạn Bảo, trang bị qua /linhvuc.',
      },
    ],
    fields: [],
    content: '286 món Lãnh Địa công khai (289 tổng gồm Fuyumi: 131 Linh Vực, 79 Thần Thức, 79 Thần Cảnh — gồm 15 Huyết Vực Cứu Cực Vampire), kích hoạt từ Hiệp 2 trong /battle & Đội Trưởng Tam Thú Thần Tháp.',
  },

  roles: {
    id: 'roles',
    title: `${em('su_medal_role')} Role Quyền Năng & Quyền Discord (65 Role + 8 Mốc Cấp)`,
    icon: em('su_medal_role'),
    description: 'Bố cục 3 trang: (1) 5 Chí Tôn • 8 Thần Thoại • 12 Tiên Phẩm, (2) 16 Linh Phẩm • 12 Phàm Phẩm (1–12), (3) 12 Phàm Phẩm (13–24) • 8 Mốc Cấp • Chiết Hạn 2:1 (/roles) & Luật Buff.',
    image_url: '',
    sections: [
      {
        heading: '1. Hệ Thống 65 Role Quyền Năng & 8 Level Roles',
        content: '• Trang 1: 5 Chí Tôn (0.03%, bỏ mốc 7d) + 8 Thần Thoại (0.57%) + 12 Tiên Phẩm (14%).\n• Trang 2: 16 Linh Phẩm (25%) + 12 Phàm Phẩm đầu (1–12 • 60.4% & /shop).\n• Trang 3: 12 Phàm Phẩm cuối (13–24) + 8 Level Roles (Lv.5–100) + Chiết Hạn Đổi Role Cùng Cấp 2:1 (/roles), Hộp Role Chí Tôn 30 Ngày (120 TT/tuần /shop_dacbiet) & Luật Buff/Slot.',
      },
    ],
    pages: [
      {
        page: 1,
        subtitle: 'Trang 1/3 — 5 Chí Tôn (0.03%) • 8 Thần Thoại (0.57%) • 12 Tiên Phẩm (14%)',
        fields: [
          {
            name: `${roleTierEmoji('supreme')} 5 Role Chí Tôn (0.03% cố định • Hoist • Full 18 Quyền VIP An Toàn)`,
            value: [
              buildBulletRoleList(CHITON_ROLES),
              '• **Hộp Role Chí Tôn (30 Ngày):** Mua `120 TT` (`1/tuần`) tại `/shop_dacbiet` Chủ Nhật, mở bằng `/use` nhận `+30 ngày` Role Chí Tôn ưu tiên chưa sở hữu.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${roleTierEmoji('mythic')} 8 Role Thần Thoại (0.57% • Hoist • Quyền VIP)`,
            value: buildBulletRoleList(SUPREME_ROLES),
            inline: false,
          },
          {
            name: `${roleTierEmoji('epic')} 12 Role Tiên Phẩm (14% /roll)`,
            value: `• ${buildInlineRoleList(WIKI_EPIC_ROLES)}`,
            inline: false,
          },
        ],
      },
      {
        page: 2,
        subtitle: 'Trang 2/3 — 16 Linh Phẩm (25%) & 12 Phàm Phẩm (1–12 • 60.4% & /shop)',
        fields: [
          {
            name: `${roleTierEmoji('rare')} 16 Role Linh Phẩm (25% /roll)`,
            value: `• ${buildInlineRoleList(WIKI_RARE_ROLES)}`,
            inline: false,
          },
          {
            name: `${roleTierEmoji('common')} 12 Role Phàm Phẩm Đầu (1–12 • 60.4% /roll & /shop)`,
            value: `• ${buildInlineRoleList(WIKI_COMMON_ROLES_PART1)}`,
            inline: false,
          },
        ],
      },
      {
        page: 3,
        subtitle: 'Trang 3/3 — 12 Phàm Phẩm (13–24) • 8 Mốc Cấp • Chiết Hạn 2:1 (/roles)',
        fields: [
          {
            name: `${roleTierEmoji('common')} 12 Role Phàm Phẩm Cuối (13–24 • 60.4% /roll & /shop)`,
            value: `• ${buildInlineRoleList(WIKI_COMMON_ROLES_PART2)}`,
            inline: false,
          },
          {
            name: `${em('su_level_up')} 8 Mốc Role Cảnh Giới (Lv.5–100) & Trần Buff Thực Chiến`,
            value: [
              '• `Lv.5` Ảnh/File (`+3% EXP`) • `Lv.10` Stream (`+5% EXP`) • `Lv.20` Emoji Nitro & Gia Tộc (`+8% EXP/+5% Daily`) • `Lv.35` Link (`+12%/+10%`)',
              '• `Lv.45` Sticker (`+15%/+10%/+5% Pet`) • `Lv.60` Voice Msg (`+20%/+15%/+8% Pet`) • `Lv.80` Soundboard (`+30%/+25%/+12% Pet`) • `Lv.100` Âm Ngoại (`+50%/+50%/+20% Pet`)',
              '• **Phạm Vi Buff Role (65/65 đều có buff):** `EXP` *(Chat/Voice/`/job`)* • `Daily LT` *(`/daily` 100%, `/job` 25%)* • `Farm LT` *(trần `+75%`, thu hoạch `/farm`; `/exchange` phẳng `500 LT`)* • `Quanli LT` *(trần `+60%`, chốt doanh thu `/quanli`)* • `Explorer LT` *(trần `+60%`)* • `Pet` *(ATK/DEF/SPD)* • `Giảm Giá` *(`-25%` Shop, `-20%` `/roll`)* • Trần tích lũy thời hạn Role: **`365 ngày`** *(dư tự rã LT)*.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_sparkle')} Chiết Hạn Đổi Role Cùng Cấp 2:1 (/roles) & Luật Gacha / Slot`,
            value: [
              '• **Hub `/roles` & Slot:** Mở `1–5 Slot` theo Cảnh Giới, hỗ trợ Đeo/Tháo nhanh và **Chiết Hạn Đổi Role Cùng Cấp `2:1`**.',
              '• **Quy Tắc `2:1`:** Role nguồn phải còn `>= 14 ngày` (không Vĩnh Viễn), Role đích cùng cấp chưa Vĩnh Viễn; tính chuẩn theo mili-giây/giờ *(VD cắt 15d → nhận 7d 12h)*; **Chuyển Hẳn `100%`** tự gỡ Role nguồn và chuyển thẳng sang Role đích ở đúng ô Discord đang đeo.',
              '• **Gacha `/roll loai:role`:** Thường `40% 7d • 30% 30d • 18% 60d • 10% 90d • 2% VV` • Chí Tôn `0.03%` *(bỏ mốc 7d: `45% 30d • 30% 60d • 20% 90d • 5% VV`)* • Hộp Chí Tôn 30 Ngày `120 TT` (`1/tuần`) ở `/shop_dacbiet` mở bằng `/use`. Tra chi tiết từng Role bằng **`/info <tên role>`**.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
    ],
    fields: [],
    content: '65 Role Quyền Năng (5 Chí Tôn, 8 Thần Thoại, 12 Tiên Phẩm, 16 Linh Phẩm, 24 Phàm Phẩm) & 8 Level Roles chia 3 trang rõ ràng, kèm Chiết Hạn 2:1 tại /roles và Hộp Role Chí Tôn 30 Ngày tại /shop_dacbiet.',
  },

  economy: {
    id: 'economy',
    title: `${em('su_linhthach')} Kinh Tế Ver 3.0, /chinhdo, /uocnguyen, /dongphu & Tháp 1000 / Tam Thú`,
    icon: em('su_linhthach'),
    description: '4 Chế Độ Kinh Tế V3.0 (/truytinh, /batdiep, /thuongdoan, /tulong), /chinhdo Vạn Giới, /uocnguyen, /dongphu, /thutrieu, /daily, /cauca, /quanli & Top 2.000/1.400/900 LT.',
    image_url: '',
    pages: [
      {
        page: 1,
        subtitle: 'Trang 1/3 — Điểm Danh, Trà Đạo Quán, Tổng Luck 5 Nguồn & Gacha',
        fields: [
          {
            name: `${em('su_linhthach')} Điểm Danh (/daily) & Trà Đạo Quán (/thuongtra)`,
            value: [
              '• **`/daily` (`110–160 LT` gốc):**',
              '\u00A0\u00A0↳ Cộng `+5% LT` mỗi `10 ngày` chuỗi *(tối đa `+200%`)* & `+2% Luck` mỗi `7 ngày` *(tối đa `+40%`, đứt chuỗi về `0%`)*.',
              '• **`/thuongtra` (`3 Điểm Trà/ngày`):** Pha ấm mới hay bấm **Ké Chén** đều tốn **`-1 điểm`**.',
              '\u00A0\u00A0↳ Pha nhận ngay `200–300 LT`; trong `2 phút` tối đa `2 khách` ké giúp cả 2 nhận thêm `200–300 LT + (%Luck × 5 LT)`.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_sparkle')} Tổng Luck, Gacha 450, Shop Chủ Nhật (1.200 LT = 1 TT) & /uocnguyen`,
            value: [
              '• **5 Nguồn Luck (`/buff`):** `Bùa Linh Lộ` + `/gieoque` *(+nút `[Thắp Linh Hương]`)* + `Chuỗi /daily` + **Giờ Hoàng Đạo (`11h • 17h • 21h` +10%)** + **Linh Thụ `/uocnguyen`** *(3 nấc `2k / 6k / 18k LT`, Mưa Hoa `+12% EXP & -15% Trọc Khí`)*.',
              '• **Gacha (`/roll` & `/autoroll`):** `135 LT` (`1.200/10`) Pet/Pháp Bảo, `150 LT` (`1.350/10`) Lãnh Địa • **`0.60%` Thần Thoại+** (`0.015%` Độc Nhất cố định, **Pity `450`** nổ `2.5%` Độc Nhất); `/autoroll` hỗ trợ **Cứu Cực** (`10%` phí).',
              '• **`/shop`, `/tienhoa` & Shop Chủ Nhật:** **Thẻ Tẩy Trần Dung Luyện** (`95.000 LT`, `1 thẻ/tuần`) • **Thẻ Reset Tháp** (`5k LT / 4k / 2k Chip / 650 TH`, `15/ngày`) • `/shop_dacbiet` *(`1.200 LT = 1 TT` • Đạo Tinh `280 TT` `1/14d` • Hồng Mông `160 TT` • Hộp Role Chí Tôn `120 TT`)*.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
      {
        page: 2,
        subtitle: 'Trang 2/3 — Nhiệm Vụ (+30%), Tháp Đơn 1000 Tầng, Tam Thú F1–F300 & Đua Top',
        fields: [
          {
            name: `${em('su_wiki_scroll')} 7 Nhiệm Vụ Ngày & 5 Hợp Đồng Tuần (/nhiemvu)`,
            value: [
              '• **7 Nhiệm Vụ Ngày:** Thưởng LT tăng **`+30%`**, hoàn thành `7/7` nhận thêm **`+170 LT` + Vé/Đá**.',
              '• **5 Hợp Đồng Tuần:** Mốc thưởng **`450 / 550 / 500 / 650 / 450 LT`** *(5/5 nhận thêm **`+900 LT • +6 Đá • 100% 1 Thẻ Reset Chéo`**)*; Hoạt động Phố `/quanli` tính đủ Thu tiền, Ca Trực, Tiếp Tế, Bảo Dưỡng, Nạp Ví Bé & Tự Động Cấp.',
              '• **Nghề Tu Tiên (`/job`):** Kiếm thêm EXP & LT hằng ngày *(hưởng +EXP & +25% Daily LT từ Role/Cảnh Giới)*.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_tower_boss')} Tháp Đơn 1000 Tầng, Tam Thú F1–F300 & Top Chat/Voice`,
            value: [
              '• **Tháp Đơn 1000 Tầng:** `F500–F599` **`+15% LT`** • `F600–F1000` điều chỉnh **`-10% LT`** • `500/750/1000` tặng Đạo Tinh, `650/900` tặng Tẩy Trần, `F1000` **`Thiên Đạo Vô Cực`** *(Reset Tháp tối đa `15 thẻ/ngày`)*.',
              '• **Tam Thú Thần Tháp (`F1–F300`):** **`+20% LT`**, 3 Linh Thú khác loài + 9 Pháp Bảo *(5 lượt/ngày, reset khi `< F300` bằng **Thẻ Tẩy Tủy Tam Thú**)*, có `[Tháo Đội Hình]` & `Ảnh Đội Hình 1600×800`, `+2` Thiện Cảm cả 3 Pet, `F300` tặng **Hồn Nguyên Đạo Tinh** + viền **`Vạn Thú Chí Tôn`**.',
              '• **Đua Top Ngày (`00:00`) & Ngư Bảng:** `/top bang_xep_hang:chat` & `voice` thưởng **`2.000 / 1.400 / 900 LT`** cho Top 1/2/3; `/top bang_xep_hang:fishing` vinh danh cao thủ `/cauca`.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
      {
        page: 3,
        subtitle: 'Trang 3/3 — Nông Trại, Luyện Đan, Kho Đồ, Minigame & Xã Hội',
        fields: [
          {
            name: `${em('su_sprout')} Nông Trại (/farm), Đổi Quà (/exchange) & Lò Luyện Đan`,
            value: [
              '• **`/farm` & `/exchange`:** `8 ô` (`4 Linh Điền + 4 Linh Các`), tưới/cho ăn **`-30 phút`** chín; `/exchange` đổi gói LT phẳng **`500 LT`**, **`3` mồi câu cá** *(`8 / 12 / 25` Linh Quả)* và **`/exchange fish`** *(cá Ánh Kim `1.5×`, trần `11.500 LT & 120 Ngư Phù/ngày`)*.',
              '• **Tự Động Chăm Farm:** Bật **Thẻ Auto 24h** hoặc đạt **Thiện Cảm `/pet` Bậc `5+`** *(tự chăm `-30p` chống héo & tự thu `25%→100%`)*.',
              '• **Lò Luyện Đan (`/luyendan`):** `6 mẻ/ngày` trên 2 Lò luyện **Linh Quả Thanh Tâm Đan (`+1.200 EXP Pet`)** & **Hồng Mông Tạo Hóa Đan (`+3.000 EXP Pet`)**.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_backpack')} Kho Đồ, Kinh Tế V3.0, Câu Cá & Xã Hội`,
            value: [
              '• **4 Chế Độ V3.0 (0% Role %LT) & `/chinhdo`:** `/truytinh` & `/batdiep` *(Lv.1+)* • `/thuongdoan` *(Lv.45+)* • `/tulong` *(Lv.75+)* • `/chinhdo` *(Vạn Giới 3.0B)*',
              '• **`/shop`, `/frames`, `/use` & `/inv`:** `20` Tiêu Hao + Thẻ Tẩy Trần; `/use` mở **3 Thẻ Reset**; `/inv` Bộ `1/2/3` đồng bộ toàn hệ thống.',
              '• **Câu Cá (`/cauca`) & `/quanli`:** `15` lượt + `2` Ngư Lung *(Chợ Cá `800 LT/d`)*, Linh Ngư Trì 8 Ô; `/quanli` `-5%` (`0.95×`) + `6` Ca Trực Vàng.',
              '• **Xã Hội & Minigame:** `/tangqua` *(10k/ngày • 50k/tuần • 15k/người/tuần • 15% thuế)* • `/coinflip` • `/bet` *(2k Chip, 15%)* • `/dongphu` • `/thutrieu` • `/marry` • `/giatoc`.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
    ],
    sections: [
      {
        heading: '1. Kiếm LT Ver 3.0, 4 Chế Độ Mới, Trà Đạo Quán & Ước Nguyện / Chống Clone',
        content: '• 4 Chế Độ V3.0 (0% Role %LT): /truytinh & /batdiep (Lv.1+, 0 vốn), /thuongdoan (Lv.45+, bảo toàn gốc), /tulong (Lv.75+, bảo toàn gốc) • /chinhdo Vạn Giới Chinh Đồ 3.0B.\n• /daily (110–160 LT) • /thuongtra (3 điểm/ngày, Ké Chén -1 điểm) • /gieoque (+Thắp Linh Hương) • /uocnguyen Linh Thụ Ước Nguyện (3 nấc 2k/6k/18k LT) • /dongphu (22k/7d) • /thutrieu.\n• /roll (135/150 LT, 0.015% Độc Nhất, Pity 450 2.5%), /quaytran Bể Tổng 881 món, /autoroll Cứu Cực (10% phí), /shop (Tẩy Trần 95k LT 1/tuần), /shop_dacbiet Chủ Nhật (1.200 LT = 1 TT, Đạo Tinh 280 TT 1/14d, Hồng Mông 160 TT), /tangqua chống clone (10k/ngày, 50k/tuần, 15k/người/tuần, 15% thuế).',
      },
      {
        heading: '2. Nhiệm Vụ, Tháp 1000 Tầng, Tam Thú F300, Top Ngày, Nông Trại & Câu Cá',
        content: '• /nhiemvu (+30%): Tháp Đơn F500–599 (+15% LT), F600–F1000 (-10% LT), Reset 15 thẻ/ngày (5k LT / 4k / 2k Chip / 650 TH); Tam Thú F1–F300 (+20% LT). Top Chat/Voice ngày thưởng 2.000 / 1.400 / 900 LT. /bet trần 2.000 Chip & 15% thuế.\n• /farm 8 ô • /luyendan 6 mẻ/ngày • /exchange fish (11.500 LT & 120 Ngư Phù/ngày) • /cauca (Chợ Cá 800 LT/ngày, Cám 195/550/1.050 LT) • /quanli (-5% LT).',
      },
    ],
    fields: [],
    content: 'Kinh tế v3.0: 4 chế độ mới (/truytinh, /batdiep, /thuongdoan, /tulong — 0% Role %LT), /chinhdo Vạn Giới 3.0B, /uocnguyen, /dongphu (22k/7d), /thutrieu, /daily, /thuongtra, /cauca (Chợ Cá 800, /exchange fish 11.500 LT), /quanli (-5% LT), /roll 135/150 LT Pity 450, /quaytran Bể Tổng 881 món, Top Chat/Voice 2.000/1.400/900 LT & /updates v3.0.',
  },

  explorer: {
    id: 'explorer',
    title: `${em('explorer_world_map_v14')} Khám Phá Đại Lục & Thuận Hệ Địa Hình (/explorer)`,
    icon: em('explorer_world_map_v14'),
    description: '12 địa danh (3.5k → 112k Lực), giao diện dọc + thanh tiến độ %, đồng bộ Bộ 1/2/3, Thuận Hệ Địa Hình & Bùa Tuyệt Ấn 25%.',
    image_url: `${PUBLIC_BASE_URL}/api/explorer/map.webp?v=1.4`,
    pages: [
      {
        page: 1,
        subtitle: 'Trang 1/2 — Bản Đồ 12 Địa Danh Đại Lục Cửu Châu (3.5k → 112k Lực)',
        image_url: `${PUBLIC_BASE_URL}/api/explorer/map.webp?v=1.4`,
        fields: [
          {
            name: `${em('explorer_world_map_v14')} Vùng Sơ & Trung Cấp (#1 → #6)`,
            value: V14_EXPLORER_MAPS.slice(0, 6).map(
              (m) => `• **#${m.order} ${m.name}** *(${m.difficulty} • ${(m.recommended_power / 1000).toLocaleString('vi-VN')}k • Hệ **${(m.favored_elements || []).join('/')}** • ×${m.reward_multiplier})*`,
            ).join('\n'),
            inline: false,
          },
          {
            name: `${em('su_mountain')} Vùng Cao & Tuyệt Địa (#7 → #12)`,
            value: V14_EXPLORER_MAPS.slice(6, 12).map(
              (m) => `• **#${m.order} ${m.name}** *(${m.difficulty} • ${(m.recommended_power / 1000).toLocaleString('vi-VN')}k • Hệ **${(m.favored_elements || []).join('/')}** • ×${m.reward_multiplier})*`,
            ).join('\n'),
            inline: false,
          },
        ],
      },
      {
        page: 2,
        subtitle: 'Trang 2/2 — Bộ 1/2/3 Độc Lập, Thuận Hệ Địa Hình & Bảng Rơi Đồ',
        image_url: '',
        fields: [
          {
            name: `${em('su_sparkle')} Đồng Bộ Bộ 1/2/3, Thuận Hệ & Quy Tắc Sinh Tử`,
            value: [
              '• **Bộ 1/2/3 & Linh Mạch:** Giao diện dọc có thanh tiến độ `%`; đổi **Bộ 1 / 2 / 3** khóa độc lập với `/inv`. Xuất phát `/explorer` khi đang giữ **Linh Mạch** sẽ **hủy giữ mỏ nhưng giữ Mệt Mỏi**.',
              '• **Thuận Hệ Địa Hình:** Khi **Pet** hoặc **Linh Vực** xuất hành khớp **Hệ Map**, nhận **`+6%` Tỉ Lệ Sống Sót** & **`+10%` Linh Thạch**!',
              '• **Sinh Tử & Nhặt Đồ:** Lực `>=` Map sống `90%→100%`; `<` Map rủi ro tăng dần *(thua `2×` lực = `0%`)*. Pháp Bảo thường rơi chờ người sau nhặt `60%`.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('food_survival_pill')} Bảng Rơi Đồ Mốc 2/3/6/12h & Vật Phẩm Hỗ Trợ`,
            value: [
              '• **Thưởng Rơi Đồ:** `210–315 LT/giờ × hệ số` • **`5%`** *(`25%` với Bùa Tuyệt Ấn — 3 lượt)* **Đá Khắc Ấn Tuyệt Đối** • **`0.5%`** **Mảnh Hỗn Độn** • **`5%`** **Thẻ Auto Farm** • Rớt **3 Thẻ Reset** tại **`6h / 12h`** • **`55%`** `1–2` gói nông trại.',
              `• **Vật Phẩm (/shop & Tiên Trù):** ${em('food_survival_pill')} **Hộ Mệnh Đan** *(180 LT, +8% sống)* • ${em('food_yield_tea')} **Tụ Bảo Trà** *(220 LT, +18% LT)* • ${em('food_speed_fruit')} **Ngự Phong Quả** *(250 LT, -25% giờ)* • **Cá Nướng Hoàng Kim** *(+6% Sống • +12% LT)* • ${em('explorer_revive_elixir')} **Hoàn Hồn Lộ** *(2.500 LT, cứu Pet Độc Nhất)*`,
            ].join('\n'),
            inline: false,
          },
        ],
      },
    ],
    sections: [
      {
        heading: '1. 12 Địa Danh Đại Lục Cửu Châu (Kèm Hệ Địa Hình Thuận Lợi)',
        content: V14_EXPLORER_MAPS.map(
          (m) => `• #${m.order} ${m.name} (${m.difficulty} • ${(m.recommended_power / 1000).toLocaleString('vi-VN')}k • Hệ ${(m.favored_elements || []).join('/')} • ×${m.reward_multiplier})`,
        ).join('\n'),
      },
      {
        heading: '2. Bộ 1/2/3 Độc Lập, Thuận Hệ & Quy Tắc Linh Mạch (v2.3)',
        content: '• Giao diện dọc kèm thanh tiến độ % và nút đổi Bộ 1 / Bộ 2 / Bộ 3 khóa độc lập đồng bộ /inv (không ghi đè chéo bộ khác).\n• Lưu ý Linh Mạch: Vào /explorer khi đang trấn giữ mỏ Linh Mạch sẽ hủy giữ mỏ nhưng vẫn giữ nguyên độ Mệt Mỏi.\n• Thưởng mốc 2/3/6/12h: 210–315 LT/giờ × hệ số + 5% Đá Khắc Ấn Tuyệt Đối (tăng lên 25% khi có Bùa Tuyệt Ấn — 3 lượt) + 0.5% Mảnh Tinh Hoa Hỗn Độn cố định + 5% Thẻ Auto Farm + rớt 3 Thẻ Reset tại mốc 6h/12h + 55% 1–2 gói nông trại.\n• Tiên Trù & Thuận Hệ Địa Hình: Cá Nướng Hoàng Kim (+6% Sống • +12% LT); Pet hoặc Linh Vực khớp Hệ Map nhận +6% Sống Sót & +10% LT.',
      },
    ],
    fields: [],
    content: 'Khám Phá /explorer v2.3 qua 12 địa danh (3.5k → 112k Lực), giao diện dọc + thanh tiến độ %, đồng bộ Bộ 1/2/3 & bảo toàn snapshot khi đổi pet, hủy giữ Linh Mạch giữ Mệt Mỏi, Thuận Hệ Địa Hình, Cá Nướng Hoàng Kim (+6% Sống • +12% LT), 3 Thẻ Reset tại mốc 6h/12h, 5%/25% Đá Tuyệt Ấn & 0.5% Mảnh Hỗn Độn.',
  },

  glossary: {
    id: 'glossary',
    title: `${em('su_wiki_scroll')} Từ Điển Thuật Ngữ Chiến Đấu (4 Trang)`,
    icon: em('su_wiki_scroll'),
    description: 'Chuẩn hóa 1 thuật ngữ = 1 hiệu ứng duy nhất trên toàn bộ Pháp Bảo, Linh Thú, Linh Vực, Thần Thức & Thần Cảnh.',
    image_url: '',
    pages: [
      {
        page: 1,
        subtitle: 'Trang 1/4 — Giáp, 4 Loại Sát Thương, Phản Đòn, Phản Trảm & Hồi Phục',
        fields: [
          {
            name: `${em('su_crossed_swords')} Xuyên DEF vs Giảm DEF & 4 Loại Sát Thương`,
            value: [
              '• **Xuyên DEF** *(trần `72%`, cộng hưởng nhân giảm dần `1 - ∏(1 - p_i)`)*: Chỉ số tự thân khi ra đòn, không gắn Debuff lên địch.',
              '• **Giảm DEF** *(trần `75%`)*: Debuff gắn trực tiếp lên kẻ địch từ kỹ năng, Vực hoặc Thần Cảnh.',
              '• **Giáp hiệu dụng:** `DEF × (1 - Giảm DEF) × (1 - Xuyên DEF)` *(trừ Giảm DEF trước, rồi Xuyên DEF)*.',
              '• **4 Loại Sát Thương:**',
              '\u00A0\u00A0↳ **Thường:** `ATK × 2.0 × (1 - DEF/(DEF + 10.000)) × Ngũ Hành`, qua Khiên trước rồi chịu Giảm ST Nhận *(nhân dồn trần `85%`, luôn lọt `15%`; bị cắt bởi **Xuyên Giảm ST** trần `40%`)*.',
              '\u00A0\u00A0↳ **Crit:** Tỉ lệ `5%→100%`, sát thương `×1.75` *(giảm bởi **Giảm Tỉ Lệ Crit** `60%` & **Giảm ST Crit** `75%`)*.',
              '\u00A0\u00A0↳ **Kỹ Năng:** Đòn phụ / Truy kích / Phản Công Khi Né, trừ `DEF×0.4` & đánh vào Khiên trước.',
              '\u00A0\u00A0↳ **Sát Thương Chuẩn:** Bỏ qua DEF & Khiên, trừ thẳng HP *(giảm bởi Kháng ST Chuẩn trần `65%`)*.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_stats_chart')} ST Trừ Thẳng HP, Phản Đòn, Phản Trảm & Nghịch Đảo`,
            value: [
              '• **Nhóm ST Chuẩn Trừ Thẳng Máu:** **Độc / Thiêu Đốt (DoT)**, **Phản Đòn**, **Nổ Hộ Thuẫn**, **Hút Sinh Lực định kỳ** và **Mị Hoặc Phản Phệ** đều bỏ qua Giáp & Khiên.',
              '• **Phản Đòn** *(tổng trần `85%`)*: Dội `%` sát thương vừa nhận thành ST Chuẩn *(bị giảm bởi Kháng Phản Đòn từ Vực, trần `80%`)*.',
              '• **Phản Trảm:** Đánh trả theo `% ATK` *(trừ `DEF×0.4`, có thể kèm Xuyên DEF)* mỗi khi bị trúng đòn, chịu Kháng Phản Đòn.',
              '• **Hỗn Độn Nghịch Đảo:** Chuyển đòn đánh nhận vào thành **Hồi Máu** và phản lại `50%` sát thương.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_sprout')} Hồi Phục, Hút Máu, Giảm Hồi Máu & Nghịch Chuyển HP`,
            value: [
              '• **Hút Máu (`65%`) & Tăng Hiệu Quả Hồi Máu:** Hồi `%` theo ST gây ra; buff Tăng Hồi Máu cộng trước khi trừ Giảm Hồi.',
              '• **Giảm Hồi Máu** *(debuff trần `85%`, cộng hưởng Vực tối đa `90%`)*: Luôn hồi tối thiểu `10%` lượng gốc và **không giảm Khiên**.',
              '• **Mệt Mỏi Hồi Máu:** Bắt đầu từ **Hiệp 8**, hiệu quả hồi máu giảm dần **`8%/hiệp`**, tối đa **`-50%`**.',
              '• **Cắt Trần HP Tối Đa (`48%`) & Sinh Mệnh Nghịch Chuyển:** Bào mòn giới hạn HP hoặc hoán đổi `% HP` hiện tại giữa 2 bên `1 lần/trận`.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
      {
        page: 2,
        subtitle: 'Trang 2/4 — Hệ Thống Khiên, Hấp Thụ & 5 Cơ Chế Khắc Chế',
        fields: [
          {
            name: `${em('su_shield_def')} Tạo Khiên, Độ Dày & 3 Nguồn Chuyển Thành Khiên`,
            value: [
              '• **Khiên Chắn:** Thanh giáp ảo hấp thụ **Sát Thương Thường / Crit / Kỹ Năng** trước khi trừ vào HP thật.',
              '• **Tăng Độ Dày Khiên** *(trần `+55%`)*: Khuếch đại mọi lượng Khiên phe ta tạo ra.',
              '• **Hấp Thụ ST Nhận Thành Khiên** *(trần `60%`)*: Chuyển `%` sát thương vừa nhận thành Khiên mới.',
              '• **Chuyển ST Gây Ra / Chuyển Độc Thành Khiên** *(trần `60%`)*: Tự dựng thêm Khiên từ lượng ST gây ra hoặc sát thương Độc lên địch.',
              '• **Nổ Hộ Thuẫn** *(trần `40% MaxHP`)*: Khi Khiên bị đánh vỡ sẽ phát nổ Sát Thương Chuẩn phản lại kẻ phá.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_thunder_hax')} 5 Cơ Chế Khắc Chế Khiên Riêng Biệt`,
            value: [
              '• **Xuyên Khiên** *(bậc `40% / 46% / 52%`, trần tổng `65%`)*: Một phần sát thương đánh xuyên thẳng vào HP thật, phần còn lại vẫn đập vào Khiên.',
              '• **Phá Khiên (`×2 / ×2.2 ST lên Khiên`):** Gây gấp `2×` hoặc `2.2×` sát thương lên thanh Khiên địch, có thể kèm ST Chuẩn khi làm vỡ Khiên.',
              '• **Bào Mòn Khiên Mỗi Hiệp** *(trần `58%`)*: Cuối mỗi hiệp tự động gọt bớt `%` lượng Khiên địch đang có.',
              '• **Giảm Khiên Tạo Mới** *(trần `62%`)*: Ép mọi Khiên mới địch dựng lên bị cắt giảm theo `%` này.',
              '• **Cấm / Cướp Khiên:** Chặn hoàn toàn việc tạo Khiên mới hoặc hút trực tiếp Khiên địch chuyển sang cho bản thân.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
      {
        page: 3,
        subtitle: 'Trang 3/4 — Linh Vực, Thần Thức, Thần Cảnh & Đạo Áp',
        fields: [
          {
            name: `${em('su_realm_star')} Linh Mạch, Khắc Vực & Chỉ Số Lãnh Địa`,
            value: [
              '• **Linh Mạch & Khắc Vực:** Linh Vực vào sân từ Hiệp 2. Khi 2 bên cùng bật Vực sẽ trừ Linh Mạch mỗi hiệp; bên bị Khắc Vực mất **2 Mạch/hiệp** thay vì **1 Mạch/hiệp**.',
              '• **Kháng Trừ Linh Mạch Khắc Vực:** Xác suất `%` giữ nguyên không bị mất thêm Linh Mạch khi bị Vực địch khắc hệ.',
              '• **Cường Hóa Buff Vực & Cường Hóa Debuff Vực:** Khuếch đại chỉ số Vực & toàn bộ Debuff phụ từ Thần Cảnh.',
              '• **Kháng Đặc Biệt Lãnh Địa:** `Kháng ST Chuẩn` *(trần `65%`)* • `Kháng Phản Đòn` *(trần `80%`)* • `Kháng Bạo Kích` *(trần `65%`)*.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('dao_ap_crest')} Xuyên Kháng Vực, Áp Chế & Đạo Áp`,
            value: [
              '• **Xuyên Kháng Vực (`56% / 60% / 100%`):** Khi 2 Linh Vực đang giằng co, bình thường Debuff Vực bị chặn; chỉ số này ép một phần (`56%/60%`) hoặc toàn bộ (`100%`) Debuff Vực xuyên thẳng vào địch.',
              '• **Áp Chế Buff Vực Địch (`5% / 100%`):** Trừ trực tiếp hiệu lực Buff Vực phe địch đang nhận.',
              '• **Đạo Áp (`1–3 hiệp`):** Đặc quyền của Linh Vực Thần Thoại/Tối Thượng — chỉ kích hoạt ở hiệp kế tiếp sau khi đánh vỡ Vực địch đang bật *(không kích nếu địch không mang Vực)*, áp thêm Giảm DEF, Bào Mòn Khiên, Giảm Hồi Máu & Cắt Trần HP.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
      {
        page: 4,
        subtitle: 'Trang 4/4 — Choáng (CC), Mị Hoặc, Thanh Tẩy, Kết Liễu, Bất Tử & Bí Cảnh',
        fields: [
          {
            name: `${em('su_sparkle')} Gây Choáng / Đóng Băng, Mị Hoặc & Kháng CC`,
            value: [
              '• **Choáng / Đóng Băng / Tê Liệt / Ru Ngủ:** Làm mục tiêu **mất 1 lượt**. Mỗi món có CC *(Linh Thú, Vũ Khí, Chiến Hồn)* **roll riêng từng món** với trần **`55%/món`** *(món cũ `45%/món`)*, **KHÔNG cộng tổng**; chỉ cần 1 món lọt qua Kháng CC là trúng *(nổ nhiều món cùng 1 đòn vẫn mất `1` lượt)*.',
              '• **Phản Chấn Khống Chế:** Khi bị Choáng, dội ST Chuẩn *(`% MaxHP`, chịu Kháng ST Chuẩn)* ngược lại kẻ gây Choáng.',
              '• **Mị Hoặc / Hỗn Loạn** *(trần `55%–60%`)*: Ép địch **tự đánh bản thân**; riêng **Mị Hoặc Phản Phệ** dù bị kháng vẫn trừ thẳng `10% MaxHP` *(bỏ qua Khiên)* & `-20% ATK` 2 hiệp.',
              '• **Kháng CC (`92%`) vs Miễn 100% CC:** Chặn Choáng, Đóng Băng, Ngủ, Mị Hoặc, Mù *(không chặn Giảm Hồi Máu trừ Pet miễn toàn diện)*.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_shield_def')} Né, Xuyên Né, Mù, Thanh Tẩy, Trả Debuff & Trần Debuff`,
            value: [
              '• **Né Tránh (`65%`) & Xuyên Né (`90%`):** Né hoàn toàn đòn đánh; Phản Công Khi Né đánh trả ST Kỹ Năng *(vào Khiên trước)*; Xuyên Né bỏ qua tới `90%` Né địch.',
              '• **Mù & Giảm Chính Xác (`45%`) / Sượt Đòn (Graze):** Khiến đòn đánh hụt (`Miss`) hoặc **Sượt Đòn** *(`-50% ST`, `0 Crit`, trần `20%`)*.',
              '• **Thanh Tẩy & Phản Chuyển Debuff (`60%`):** Thanh Tẩy xóa tối đa `N` trong **10 Debuff** theo thứ tự `Choáng → Mù → Độc → Đốt → Giảm Hồi → Giảm ATK → Phá Giáp → Giảm SPD → Giảm ST → Giảm Chính Xác`; Phản Chuyển ném 1 hiệu ứng xấu ngược lại kẻ đánh.',
              '• **Trần Debuff & Đoạt Chỉ Số:** `Giảm ATK 65%` • `Giảm SPD 75%` • `Giảm ST Đầu Ra 50%` • `Giảm Tỉ Lệ HAX` *(còn tối thiểu `25%`)* • **Đoạt ATK / Sao Chép Chỉ Số / Chuyển DEF→ATK**.',
            ].join('\n'),
            inline: false,
          },
          {
            name: `${em('su_thunder_hax')} DoT, Kết Liễu, Liên Hoàn, Bất Tử / Tịch Diệt, Ultimate & Bí Cảnh`,
            value: [
              '• **DoT & Kháng:** Độc / Thiêu Đốt cộng dồn đa nguồn tới trần `28% MaxHP/hiệp`; giảm bởi Kháng Độc/Đốt *(trần `95%`)*.',
              '• **Kết Liễu Tức Thì (`65%/nguồn`) & Chặn Kết Liễu:** Khi HP địch dưới ngưỡng *(`20%–25%`)*, mỗi nguồn roll độc lập để hạ gục tức thì *(xuyên Khiên)*; Chặn Kết Liễu vô hiệu hóa `1 lần/trận`.',
              '• **Đi 2 Lượt Liên Hoàn & Đòn Phụ / Truy Kích:** Hành động 2 lượt liền kề hoặc tung thêm đòn kỹ năng phụ sau đòn chính.',
              '• **Bất Tử, Miễn Tử, Tái Sinh & Tịch Diệt:** Bất Tử theo đòn *(mất từng hit)* vs theo hiệp *(miễn 100% mọi đòn, DoT, Phản Đòn, Nổ Khiên trọn hiệp)*; Miễn Tử giữ HP khi chí tử; Tái Sinh hồi sinh; **Tịch Diệt** khóa cả Bất Tử & Hồi Sinh.',
              '• **Khóa HAX • Ultimate (`4–6 hiệp`) • SET & Luật `/dungeon`:** `153` Chân Thần công khai + `144` Pháp Bảo Chân Thần + `74` Hồn Nguyên; SET Thường `4/5 (+8%/+12%)`, Thần Thoại `2→5 (+6→+25%, 5/5 +10% Xuyên DEF & +1 Mạch)`; **Bí Cảnh `/dungeon`** khóa Hax Hồi Máu / Hồi Sinh / Bất Tử & giảm `50%` Khiên.',
            ].join('\n'),
            inline: false,
          },
        ],
      },
    ],
    sections: [
      {
        heading: 'Từ Điển Thuật Ngữ Chiến Đấu SuMi Family (4 Trang)',
        content: 'Trang 1: Giáp, Xuyên DEF vs Giảm DEF, 4 Loại Sát Thương, Xuyên Giảm ST, Phản Đòn, Phản Trảm, Nghịch Đảo, Hút Máu, Giảm Hồi Máu, Cắt Trần HP, Sinh Mệnh Nghịch Chuyển. Trang 2: Tăng Độ Dày Khiên, 3 Nguồn Chuyển Thành Khiên & 5 cơ chế Khắc Chế Khiên. Trang 3: Linh Mạch, Khắc Vực, Cường Hóa Buff/Debuff Vực, Xuyên Kháng Vực, Áp Chế & Đạo Áp. Trang 4: Choáng (roll riêng 55%/món), Phản Chấn CC, Mị Hoặc Phản Phệ, Né/Xuyên Né, Thanh Tẩy 10 Debuff, Kết Liễu, Liên Hoàn, Bất Tử/Tịch Diệt, Ultimate & Luật Bí Cảnh /dungeon.',
      },
    ],
    fields: [],
    content: 'Từ điển chuẩn hóa thuật ngữ chiến đấu SuMi Family (4 trang): 1 thuật ngữ = 1 hiệu ứng duy nhất, bao gồm cơ chế Choáng roll riêng 55%/món, Thanh Tẩy 10 Debuff, Phản Trảm, Kết Liễu & Luật Bí Cảnh.',
  },
};

for (const catKey of Object.keys(WIKI_CATEGORIES)) {
  const cat = WIKI_CATEGORIES[catKey];
  if (Array.isArray(cat.pages) && cat.pages.length > 0 && (!Array.isArray(cat.fields) || cat.fields.length === 0)) {
    cat.fields = cat.pages.flatMap((p) => p.fields || []);
  }
}

/**
 * Tra cứu danh mục Wiki (tất cả 10 chuyên mục hoặc lọc 1 chuyên mục duy nhất, hỗ trợ phân trang)
 */
export function getWikiSubHubList(categoryId, rawSubhub = 'all', page = 1) {
  const cat = String(categoryId || '').trim().toLowerCase();
  const sub = String(rawSubhub || 'all').trim().toLowerCase();
  const pageSize = 15;
  const lt = em('su_linhthach');

  if (cat === 'pets') {
    const publicPets = PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi);
    let filtered = publicPets;
    let heading = 'TẤT CẢ LINH THÚ CÔNG KHAI';
    if (sub === 'unique' || sub === 'kemonomimi') {
      filtered = publicPets.filter((p) => p.is_unique);
      heading = `${filtered.length} TỐI THƯỢNG ĐỘC NHẤT TOÀN SERVER (TIẾN HÓA CHÂN THẦN)`;
    } else if (['mythic', 'epic', 'rare', 'common'].includes(sub)) {
      filtered = publicPets.filter((p) => p.rarity_key === sub && (sub !== 'mythic' || !p.is_unique));
      heading = `PHẨM CHẤT ${(RARITY_TIERS[sub]?.label || sub).toUpperCase()}`;
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    const safePage = Math.min(Math.max(1, Math.floor(Number(page) || 1)), totalPages);
    const slice = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
    const lines = slice.map((p) => {
      const rKey = resolveEntityDisplayRarityKey(p, false);
      return `• ${petEmoji(p.pet_type, p.icon)} \`${p.pet_type}\` **${p.pet_name}** — ${tierEmoji(rKey)} *${p.rarity}* (${elementEmoji(p.element)} ${p.element})`;
    });
    return {
      success: true,
      category: 'pets',
      subhub: sub,
      heading,
      total_items: filtered.length,
      page: safePage,
      total_pages: totalPages,
      prev_page: safePage > 1 ? safePage - 1 : totalPages,
      next_page: safePage < totalPages ? safePage + 1 : 1,
      items: slice,
      embed_flat: {
        title: `${em('su_pet_paw')} CẨM NANG LINH THÚ — ${heading} (${safePage}/${totalPages})`,
        description: [
          `Tổng cộng **${filtered.length}** Linh Thú *(dùng \`/info\` hoặc menu chọn bên dưới để xem chi tiết & chỉ số)*:`,
          '',
          ...lines,
        ].join('\n'),
        color: '#ec4899',
        image_url: '',
      },
    };
  }

  if (cat === 'domains') {
    const pubs = [
      ...DOMAIN_CATALOG.filter((d) => !d.is_exclusive_fuyumi),
      ...DIVINE_SENSE_CATALOG.filter((s) => !s.is_exclusive_fuyumi),
      ...DIVINE_REALM_CATALOG.filter((r) => !r.is_exclusive_fuyumi),
    ];
    let filtered = pubs;
    let heading = 'LINH VỰC • THẦN THỨC • THẦN CẢNH';
    if (['domain', 'sense', 'realm'].includes(sub)) {
      filtered = pubs.filter((x) => x.entity_kind === sub);
      heading = sub === 'domain' ? 'LINH VỰC CHIẾN TRƯỜNG' : sub === 'sense' ? 'THẦN THỨC CẢNH GIỚI' : 'THẦN CẢNH ĐẠO VỰC';
    }
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    const safePage = Math.min(Math.max(1, Math.floor(Number(page) || 1)), totalPages);
    const slice = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
    const lines = slice.map((d) => {
      const rKey = resolveEntityDisplayRarityKey(d, false);
      const kindTag = d.entity_kind === 'domain' ? 'Vực' : d.entity_kind === 'sense' ? 'Thức' : 'Cảnh';
      return `• ${d.icon} \`${d.id}\` **${d.name}** — ${tierEmoji(rKey)} *${d.rarity}* [${kindTag}]`;
    });
    return {
      success: true,
      category: 'domains',
      subhub: sub,
      heading,
      total_items: filtered.length,
      page: safePage,
      total_pages: totalPages,
      prev_page: safePage > 1 ? safePage - 1 : totalPages,
      next_page: safePage < totalPages ? safePage + 1 : 1,
      items: slice,
      embed_flat: {
        title: `${em('su_realm_star')} CẨM NANG LÃNH ĐỊA — ${heading} (${safePage}/${totalPages})`,
        description: [
          `Tổng cộng **${filtered.length}** món *(tỉ lệ \`/roll loai:domain\`: 34% Vực • 33% Thức • 33% Cảnh)* • Đọc giá ${lt}:`,
          '',
          ...lines,
        ].join('\n'),
        color: '#a855f7',
        image_url: '',
      },
    };
  }
  return null;
}

export function getWikiData(categoryId = null, page = 1, subhub = null) {
  if (!categoryId || typeof categoryId !== 'string') {
    return {
      success: true,
      ...WIKI_METADATA,
      categories: VALID_CATEGORIES.map((k) => WIKI_CATEGORIES[k]),
    };
  }

  const raw = categoryId.trim().toLowerCase();
  if (!raw || raw === 'all') {
    return {
      success: true,
      ...WIKI_METADATA,
      categories: VALID_CATEGORIES.map((k) => WIKI_CATEGORIES[k]),
    };
  }

  const resolvedId = Object.prototype.hasOwnProperty.call(CATEGORY_ALIASES, raw)
    ? CATEGORY_ALIASES[raw]
    : raw;

  if ((resolvedId === 'pets' || resolvedId === 'domains') && subhub) {
    const subRes = getWikiSubHubList(resolvedId, subhub, page);
    if (subRes) {
      return {
        ...subRes,
        ...WIKI_METADATA,
        data: WIKI_CATEGORIES[resolvedId],
      };
    }
  }

  if (!VALID_CATEGORIES.includes(resolvedId) || !Object.prototype.hasOwnProperty.call(WIKI_CATEGORIES, resolvedId)) {
    return {
      success: false,
      error: 'Category not found',
      message: `Chuyên mục wiki '${categoryId}' không tồn tại.`,
      valid_categories: VALID_CATEGORIES,
    };
  }

  const catObj = WIKI_CATEGORIES[resolvedId];
  const colorMap = {
    overview: '#ec4899',
    realms: '#a855f7',
    battle: '#f43f5e',
    equipment: '#f59e0b',
    pets: '#ec4899',
    domains: '#a855f7',
    roles: '#a855f7',
    economy: '#10b981',
    explorer: '#10b981',
    glossary: '#38bdf8',
  };

  let requestedPage = Number(page);
  if ((!Number.isFinite(requestedPage) || requestedPage < 1) && /^(glossary|roles)_(\d+)$/.test(raw)) {
    requestedPage = Number(raw.split('_')[1]);
  }
  const hasPages = Array.isArray(catObj.pages) && catObj.pages.length > 0;
  const totalPages = hasPages ? catObj.pages.length : 1;
  const currentPage = hasPages
    ? Math.min(Math.max(1, Math.floor(requestedPage || 1)), totalPages)
    : 1;
  const activePageObj = hasPages ? catObj.pages[currentPage - 1] : null;
  const activeFields = activePageObj ? activePageObj.fields : catObj.fields;
  const activeSubtitle = activePageObj?.subtitle || catObj.description || '';
  const pageImageUrl = activePageObj && Object.prototype.hasOwnProperty.call(activePageObj, 'image_url')
    ? String(activePageObj.image_url || '')
    : (currentPage === 1 ? String(catObj.image_url || '') : '');

  const fieldLines = Array.isArray(activeFields) && activeFields.length > 0
    ? activeFields.map((f) => `**${f.name}**\n${f.value}`).join('\n\n')
    : '';
  let flatDesc = [activeSubtitle ? `*${activeSubtitle}*` : '', fieldLines].filter(Boolean).join('\n\n');
  if (flatDesc.length > 3950) flatDesc = `${flatDesc.slice(0, 3940)}\n…`;

  const prevPage = currentPage > 1 ? currentPage - 1 : totalPages;
  const nextPage = currentPage < totalPages ? currentPage + 1 : 1;

  const flatTitle = hasPages ? `${catObj.title} — Trang ${currentPage}/${totalPages}` : catObj.title;
  const accentColor = colorMap[resolvedId] || '#ec4899';

  const fieldsArr = Array.isArray(activeFields) ? activeFields : [];
  const f1 = fieldsArr[0] || { name: catObj.title, value: catObj.description || catObj.content || '' };
  const restFields = fieldsArr.slice(1);
  const block1 = `### ${f1.name}\n${f1.value}`;
  const block2 = restFields.length > 0
    ? restFields.map((f) => `### ${f.name}\n${f.value}`).join('\n\n')
    : (catObj.description || catObj.content || 'Cẩm nang Tu Tiên SuMi Family');
  const v2Header = `## ${catObj.title}\n-# ${activeSubtitle || catObj.description || 'Cẩm Nang Tu Tiên SuMi Family'}`;
  const v2Footer = `-# Trang ${currentPage}/${totalPages} • Chọn trang bên dưới để đọc tiếp hoặc quay lại Hub /wiki`;

  return {
    success: true,
    ...WIKI_METADATA,
    category: resolvedId,
    page: currentPage,
    total_pages: totalPages,
    prev_page: prevPage,
    next_page: nextPage,
    pages: hasPages ? catObj.pages : undefined,
    data: catObj,
    embed_flat: {
      title: flatTitle,
      description: flatDesc,
      image_url: pageImageUrl,
      color: accentColor,
    },
    v2: {
      header: v2Header,
      block_1: block1,
      block_2: block2,
      footer: v2Footer,
      accent_color: accentColor,
      image_url: pageImageUrl,
      has_image: String(Boolean(pageImageUrl)),
    },
  };
}

/**
 * Trả về danh mục phân nhóm phục vụ Dropdown Trang Bị (3 nhóm), Linh Thú (4 phẩm cấp — 90 Linh Thú tiêu chuẩn) & Linh Vực (60 món công khai)
 */
export function getWikiCatalogSummary() {
  const standardPets = PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi);
  const publicEquipment = EQUIPMENT_CATALOG.filter((i) => !i.is_exclusive_fuyumi);
  const publicDomains = DOMAIN_CATALOG.filter((d) => !d.is_exclusive_fuyumi);
  const publicSenses = DIVINE_SENSE_CATALOG.filter((s) => !s.is_exclusive_fuyumi);
  const publicRealms = DIVINE_REALM_CATALOG.filter((r) => !r.is_exclusive_fuyumi);
  return {
    success: true,
    equipment: {
      weapon: publicEquipment.filter((i) => i.item_type === 'weapon'),
      gem: publicEquipment.filter((i) => i.item_type === 'gem'),
      soul: publicEquipment.filter((i) => i.item_type === 'soul'),
    },
    pets: {
      common: standardPets.filter((p) => p.rarity_key === 'common'),
      rare: standardPets.filter((p) => p.rarity_key === 'rare'),
      epic: standardPets.filter((p) => p.rarity_key === 'epic'),
      mythic: standardPets.filter((p) => p.rarity_key === 'mythic'),
      unique: standardPets.filter((p) => p.is_unique),
    },
    domains: {
      domain: publicDomains.map((d) => ({ id: d.domain_id, name: d.name, rarity: d.rarity, rarity_key: d.rarity_key, element: d.element, is_unique: d.is_unique })),
      sense: publicSenses.map((s) => ({ id: s.sense_id, name: s.name, rarity: s.rarity, rarity_key: s.rarity_key, is_unique: s.is_unique })),
      realm: publicRealms.map((r) => ({ id: r.realm_id, name: r.name, rarity: r.rarity, rarity_key: r.rarity_key, is_unique: r.is_unique })),
    },
    dong_phu: {
      chambers: DONG_PHU_CHAMBERS.map((c) => ({
        id: c.chamber_id,
        chamber_id: c.chamber_id,
        order: c.order,
        name: c.name,
        group: c.group,
        group_label: c.groupLabel,
        rate_first_8h: c.rateFirst8h,
        rate_after_8h: c.rateAfter8h,
        elements: [...c.elements],
      })),
      potions: DONG_PHU_POTIONS.map((p) => ({
        id: p.item_id,
        item_id: p.item_id,
        name: p.name,
        price: p.price,
        daily_limit: p.daily_limit,
        max_stack: p.max_stack,
        rarity: p.rarity,
        rarity_key: p.rarity_key,
      })),
    },
  };
}

const uniqueCardRevisions = new Map();
const mythicOwnerCache = new Map();
const MYTHIC_OWNER_CACHE_TTL_MS = 30_000;
const UNIQUE_OWNERS_MAP_TTL_MS = 60_000;
let uniqueOwnersMapCache = { expiresAt: 0, payload: null };

export function invalidateUniqueOwnersMapCache() {
  uniqueOwnersMapCache = { expiresAt: 0, payload: null };
}

export function __setSupabaseMockForWiki(mockClient) {
  supabase = mockClient || _supabase;
  clearMythicOwnerCache();
  invalidateUniqueOwnersMapCache();
}

export function formatUniqueOwnerTag(owner) {
  if (!owner?.user_id) return 'none';
  return `${owner.user_id}${owner.is_hon_nguyen ? '_hn' : owner.is_evolved ? '_evo' : ''}`;
}

export function invalidateMythicOwnerCache(kind, id) {
  const cleanKind = String(kind || '').trim().toLowerCase();
  const cleanId = String(id || '').trim().toLowerCase();
  if (!cleanKind || !cleanId) return;
  mythicOwnerCache.delete(`${cleanKind}:${cleanId}`);
  invalidateUniqueOwnersMapCache();
}

export function clearMythicOwnerCache() {
  mythicOwnerCache.clear();
  invalidateUniqueOwnersMapCache();
}

export function getUniqueCardRevision(kind, id) {
  const key = `${String(kind || '').trim().toLowerCase()}:${String(id || '').trim().toLowerCase()}`;
  return Number(uniqueCardRevisions.get(key) || 0);
}

export function bumpUniqueCardRevision(kind, id) {
  const cleanKind = String(kind || '').trim().toLowerCase();
  const cleanId = String(id || '').trim().toLowerCase();
  if (!cleanId) return 0;
  const key = `${cleanKind}:${cleanId}`;
  const next = Number(uniqueCardRevisions.get(key) || 0) + 1;
  uniqueCardRevisions.set(key, next);
  mythicOwnerCache.delete(key);
  invalidateUniqueOwnersMapCache();
  return next;
}

const EXCLUSIVE_DOMAIN_ID_SET = new Set(
  [...(DOMAIN_CATALOG || []), ...(DIVINE_SENSE_CATALOG || []), ...(DIVINE_REALM_CATALOG || [])]
    .filter((entry) => entry?.is_exclusive_fuyumi)
    .map((entry) => String(entry.domain_id || entry.sense_id || entry.realm_id || '').toLowerCase())
    .filter(Boolean),
);

function sanitizePublicOwnerUsername(rawName, userId) {
  const cleaned = String(rawName || '')
    .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '')
    .replace(/<@!?\d+>/g, '')
    .replace(/(?:\p{Extended_Pictographic}|\uFE0F)/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (cleaned) return cleaned;
  const tail = String(userId || '').slice(-4) || '0000';
  return `Tu Sĩ #${tail}`;
}

/**
 * Truy vấn bản đồ chủ sở hữu Độc Nhất toàn server cho Web Wiki (`GET /api/wiki/unique-owners`, RAM TTL 60s).
 * Gom 3 truy vấn song song + batch `.in('user_id', ...)` theo chunk 200 để tránh N+1.
 */
export async function getPublicUniqueOwnersMap({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && uniqueOwnersMapCache.payload && uniqueOwnersMapCache.expiresAt > now) {
    return uniqueOwnersMapCache.payload;
  }

  const emptyResult = {
    ok: Boolean(supabase),
    updated_at: new Date(now).toISOString(),
    counts: { pets: 0, equipment: 0, domains: 0, senses: 0, realms: 0 },
    pets: {},
    equipment: {},
    domains: {},
    senses: {},
    realms: {},
  };

  if (!supabase) {
    return emptyResult;
  }

  const [petsRes, equipsRes, domainsRes] = await Promise.all([
    supabase.from('user_pets').select('pet_type, user_id, is_evolved, is_hon_nguyen').eq('is_unique', true),
    supabase.from('user_pet_items').select('item_id, user_id, is_evolved').eq('is_unique', true),
    supabase.from('user_domains').select('entity_kind, entity_id, user_id').eq('is_unique', true),
  ]);

  if (petsRes?.error) throw new Error(petsRes.error.message || 'FAILED_QUERY_UNIQUE_PETS');
  if (equipsRes?.error) throw new Error(equipsRes.error.message || 'FAILED_QUERY_UNIQUE_ITEMS');
  if (domainsRes?.error) throw new Error(domainsRes.error.message || 'FAILED_QUERY_UNIQUE_DOMAINS');

  const petRows = Array.isArray(petsRes?.data) ? petsRes.data : [];
  const equipRows = Array.isArray(equipsRes?.data) ? equipsRes.data : [];
  const domainRows = Array.isArray(domainsRes?.data) ? domainsRes.data : [];

  const uniqueUserIds = Array.from(new Set(
    [...petRows, ...equipRows, ...domainRows]
      .map((r) => String(r?.user_id || '').trim())
      .filter(Boolean),
  ));

  const usernameByUserId = new Map();
  const CHUNK_SIZE = 200;
  for (let i = 0; i < uniqueUserIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueUserIds.slice(i, i + CHUNK_SIZE);
    const { data: userRows, error: userErr } = await supabase
      .from('users')
      .select('user_id, username')
      .in('user_id', chunk);
    if (userErr) throw new Error(userErr.message || 'FAILED_QUERY_UNIQUE_USERS');
    for (const u of (userRows || [])) {
      if (u?.user_id) {
        usernameByUserId.set(String(u.user_id), u.username || '');
      }
    }
  }

  const pets = {};
  for (const row of petRows) {
    const id = String(row?.pet_type || '').trim().toLowerCase();
    const uid = String(row?.user_id || '').trim();
    if (!id || !uid || PET_BY_TYPE?.[id]?.is_exclusive_fuyumi) continue;
    pets[id] = {
      username: sanitizePublicOwnerUsername(usernameByUserId.get(uid), uid),
      is_evolved: Boolean(row.is_evolved),
      is_hon_nguyen: Boolean(row.is_hon_nguyen),
    };
  }

  const equipment = {};
  for (const row of equipRows) {
    const id = String(row?.item_id || '').trim().toLowerCase();
    const uid = String(row?.user_id || '').trim();
    if (!id || !uid || EQUIPMENT_BY_ID?.[id]?.is_exclusive_fuyumi) continue;
    equipment[id] = {
      username: sanitizePublicOwnerUsername(usernameByUserId.get(uid), uid),
      is_evolved: Boolean(row.is_evolved),
    };
  }

  const domains = {};
  const senses = {};
  const realms = {};
  for (const row of domainRows) {
    const kind = String(row?.entity_kind || 'domain').trim().toLowerCase();
    const id = String(row?.entity_id || '').trim().toLowerCase();
    const uid = String(row?.user_id || '').trim();
    if (!id || !uid || EXCLUSIVE_DOMAIN_ID_SET.has(id)) continue;
    const entry = {
      username: sanitizePublicOwnerUsername(usernameByUserId.get(uid), uid),
    };
    if (kind === 'sense') senses[id] = entry;
    else if (kind === 'realm') realms[id] = entry;
    else domains[id] = entry;
  }

  const payload = {
    ok: true,
    updated_at: new Date(now).toISOString(),
    counts: {
      pets: Object.keys(pets).length,
      equipment: Object.keys(equipment).length,
      domains: Object.keys(domains).length,
      senses: Object.keys(senses).length,
      realms: Object.keys(realms).length,
    },
    pets,
    equipment,
    domains,
    senses,
    realms,
  };

  uniqueOwnersMapCache = {
    expiresAt: now + UNIQUE_OWNERS_MAP_TTL_MS,
    payload,
  };
  return payload;
}

export function appendUniqueCacheParams(rawUrl, { owner = null, kind = 'pet', id = '' } = {}) {
  if (!rawUrl) return rawUrl;
  const ownTag = formatUniqueOwnerTag(owner);
  const rev = id ? getUniqueCardRevision(kind, id) : 0;
  const sep = rawUrl.includes('?') ? '&' : '?';
  return `${rawUrl}${sep}own=${encodeURIComponent(ownTag)}${rev > 0 ? `&rev=${rev}` : ''}`;
}

/**
 * Truy vấn chủ sở hữu thực tế từ Supabase cho các Pháp Bảo Thần Thoại Độc Nhất (có RAM TTL 30s)
 */
export async function resolveMythicItemOwner(itemId) {
  const cleanId = String(itemId || '').trim().toLowerCase();
  const cacheKey = `item:${cleanId}`;
  const now = Date.now();
  const cached = mythicOwnerCache.get(cacheKey);
  if (cached && (now - cached.ts) < MYTHIC_OWNER_CACHE_TTL_MS) {
    return cached.value;
  }

  if (supabase) {
    try {
      const { data: ownership } = await supabase
        .from('user_pet_items')
        .select('user_id, is_evolved')
        .eq('item_id', itemId)
        .eq('is_unique', true)
        .limit(1)
        .maybeSingle();

      if (!ownership?.user_id) {
        mythicOwnerCache.set(cacheKey, { value: null, ts: now });
        return null;
      }

      const { data: user } = await supabase
        .from('users')
        .select('user_id, username')
        .eq('user_id', ownership.user_id)
        .maybeSingle();

      const resolved = {
        user_id: ownership.user_id,
        username: user?.username || `Tu Sĩ #${String(ownership.user_id).slice(-4)}`,
        is_evolved: Boolean(ownership.is_evolved),
        is_hon_nguyen: false,
      };
      mythicOwnerCache.set(cacheKey, { value: resolved, ts: now });
      return resolved;
    } catch (err) {
      console.warn(`[WikiService] Failed to query mythic owner for ${itemId}:`, err.message);
      return null;
    }
  }

  // Fallback chỉ khi chạy offline không kết nối Supabase
  if (['weapon_mythic_1', 'gem_mythic_3', 'soul_mythic_1'].includes(itemId)) {
    const fallback = { user_id: FUYUMI_USER_ID, username: `Fuyumi ${em('su_sakura')}`, is_evolved: false, is_hon_nguyen: false };
    mythicOwnerCache.set(cacheKey, { value: fallback, ts: now });
    return fallback;
  }
  mythicOwnerCache.set(cacheKey, { value: null, ts: now });
  return null;
}

/**
 * Tra cứu chi tiết 1 Pháp Bảo Loadout (kèm Chủ Sở Hữu thời gian thực cho 39 món Thần Thoại Độc Nhất)
 */
export async function getWikiItemDetail(itemId, options = {}) {
  if (!itemId || typeof itemId !== 'string') {
    return { success: false, error: 'Item not found', message: 'Thiếu mã trang bị.' };
  }

  const cleanId = itemId.trim().toLowerCase().replace(/\.(png|webp)$/i, '');
  if (!Object.prototype.hasOwnProperty.call(EQUIPMENT_BY_ID, cleanId)) {
    return {
      success: false,
      error: 'Item not found',
      message: `Trang bị '${itemId}' không tồn tại.`,
    };
  }

  const item = EQUIPMENT_BY_ID[cleanId];
  const isFuyumiCaller = String(options.requesterId || '').trim() === FUYUMI_USER_ID;
  if (item.is_exclusive_fuyumi && !isFuyumiCaller) {
    return {
      success: false,
      error: 'Item not found',
      message: `Trang bị '${itemId}' không tồn tại.`,
    };
  }
  const isSignature = Boolean(item.is_signature);
  const rawForm = String(options.form || '').toLowerCase();
  const sigStage = isSignature
    ? normalizeSignatureStage(options.stage ?? (rawForm === 's3' || rawForm === 'hn' ? 3 : rawForm === 's2' || rawForm === 'evo' ? 2 : 1))
    : 0;
  const evoData = !isSignature ? (ALL_EQUIP_EVOLUTIONS[item.item_id] || null) : null;
  const isEvoForm = Boolean(evoData && rawForm === 'evo');
  const sigStageStats = isSignature ? getSignatureRelicStageStats(item, sigStage, false) : null;
  const sigUlt = isSignature && sigStage >= 2 ? getSignatureRelicUltimateForStage(item.item_id, sigStage, false) : null;
  const sigGenesis = isSignature && sigStage >= 3 ? getSignatureRelicGenesisForStage(item.item_id, sigStage, false) : null;

  const dispRarityKey = isSignature ? 'cuu_cuc' : (isEvoForm ? 'evolved_supreme' : item.rarity_key);
  const dispRarity = isSignature
    ? `Cứu Cực (${SIGNATURE_STAGE_CONFIG[sigStage]?.shortLabel || `Dạng ${sigStage}`})`
    : (isEvoForm ? 'Tối Thượng Chân Thần' : item.rarity);
  const dispName = isEvoForm ? evoData.evolved_name : item.item_name;
  const dispAtk = isSignature ? sigStageStats.bonus_atk : (isEvoForm ? Math.round(Number(item.bonus_atk || 0) * Number(evoData.stat_mult?.atk || 1)) : item.bonus_atk);
  const dispDef = isSignature ? sigStageStats.bonus_def : (isEvoForm ? Math.round(Number(item.bonus_def || 0) * Number(evoData.stat_mult?.def || 1)) : item.bonus_def);
  const dispSpd = isSignature ? sigStageStats.bonus_spd : (isEvoForm ? Math.round(Number(item.bonus_spd || 0) * Number(evoData.stat_mult?.spd || 1)) : item.bonus_spd);
  const dispHp = isSignature ? sigStageStats.bonus_hp : (isEvoForm ? Math.round(Number(item.bonus_hp || 0) * Number(evoData.stat_mult?.hp || 1)) : item.bonus_hp);
  // Luôn bảo toàn Nội Tại Gốc (HAX) và đính kèm Ultimate Chân Thần / Trấn Bảo + Thần Kỹ Sáng Thế (Dạng 3)
  const baseHaxSkill = item.hax_skill || null;
  const baseHaxDesc = item.hax_description || null;
  const evoHaxSkill = isSignature
    ? (sigUlt ? sigUlt.name : null)
    : (isEvoForm && evoData ? (evoData.hax_skill || null) : null);
  const evoHaxDesc = isSignature
    ? (sigUlt ? sigUlt.description : null)
    : (isEvoForm && evoData ? (evoData.hax_description || null) : null);
  const dispAssetPath = isSignature
    ? (getSignatureRelicAssetPath(item.item_id, sigStage) || item.file)
    : (isEvoForm && evoData.evo_image_file ? evoData.evo_image_file : (item.file || `items/${item.item_id}.png`));

  const tier = RARITY_TIERS[dispRarityKey] || RARITY_TIERS[item.rarity_key] || RARITY_TIERS.common;
  const slotLabel = item.item_type === 'weapon' ? 'Vũ Khí' : item.item_type === 'gem' ? 'Bảo Ngọc' : 'Chiến Hồn';
  const currentOwner = item.is_unique
    ? (options.preloadedOwner !== undefined ? options.preloadedOwner : await resolveMythicItemOwner(item.item_id))
    : null;

  const statParts = [];
  if (dispAtk) statParts.push(`ATK ${dispAtk > 0 ? '+' : ''}${dispAtk}`);
  if (dispDef) statParts.push(`DEF ${dispDef > 0 ? '+' : ''}${dispDef}`);
  if (dispSpd) statParts.push(`SPD ${dispSpd > 0 ? '+' : ''}${dispSpd}`);
  if (dispHp) statParts.push(`HP +${dispHp.toLocaleString('vi-VN')}`);
  if (item.bonus_crit) statParts.push(`CRIT +${item.bonus_crit}%`);

  const descriptionLines = [
    `• **Mã ID:** \`${item.item_id}\` • **Trang bị:** \`/equip loai:item ma_id:${item.item_id}\``,
  ];
  if (isSignature) {
    descriptionLines.push(`• ${tierEmoji('cuu_cuc')} **Chuyên Vũ Linh Thú:** **${item.owner_pet_name || item.signature_pet_type}** (\`${item.signature_pet_type}\`) • **${SIGNATURE_STAGE_CONFIG[sigStage]?.label || `Dạng ${sigStage}`}**`);
    descriptionLines.push(`\u00A0\u00A0↳ *Đeo khác chủ (**${SIGNATURE_OFF_OWNER_LABEL}**): giữ **100% Chỉ Số & HAX Dạng 1** (khóa Dạng 2/3, Tuyệt Kỹ Trấn, Thần Kỹ Sáng Thế & Set Chuyên Vũ cho đúng chủ nhân).*`);
    descriptionLines.push(`• **Chỉ số (${SIGNATURE_STAGE_CONFIG[sigStage]?.shortLabel}):** ${statParts.join(' • ')}`);
    if (baseHaxSkill || baseHaxDesc) {
      descriptionLines.push(`• **Nội Tại Dạng 1 (HAX):** **${baseHaxSkill || 'Nội Tại Trấn Bảo'}** — *${baseHaxDesc || ''}*`);
    }
    if (sigUlt) {
      descriptionLines.push(`• ${tierEmoji('evolved_supreme')} **Tuyệt Kỹ Trấn Bảo (Dạng ${sigStage}):** **${sigUlt.name}** — *${sigUlt.description}*`);
    }
    if (sigGenesis) {
      descriptionLines.push(`• ${tierEmoji('hon_nguyen')} **Thần Kỹ Sáng Thế (Dạng 3):** **${sigGenesis.name}** — *${sigGenesis.desc}*`);
    }
    descriptionLines.push('• **Tinh Luyện (`R1 → R5`):** Bản trùng tự động hợp nhất (+0% → +25% Chỉ Số, +0% → +4% Crit cho Vũ Khí/Chiến Hồn); trọng số ưu tiên món mới `4:1:0`, khóa rơi `0%` sau **R5**.');
    descriptionLines.push(
      item.is_exclusive_fuyumi
        ? '• **Nguồn & Bảo Vệ:** **ĐỘC QUYỀN FUYUMI** (không quay tại `/roll` hay Đài Quay Trấn) • Tử trận `/explorer` tự quay về túi (giống Pháp Bảo Độc Nhất, tuyệt đối không rơi).'
        : '• **Đài Quay Trấn (Bể Mở):** Chọn **Pet Tâm Nguyện** • Bảo hiểm cứng `9.580` & cận Pity `8.500+` • Ấn Định Mệnh bảo lưu • Tử trận `/explorer` tự quay về túi (giống Pháp Bảo Độc Nhất, tuyệt đối không rơi).',
    );
  } else if (isEvoForm && evoData) {
    descriptionLines.push(`• ${tierEmoji('evolved_supreme')} **Cảnh giới:** **Pháp Bảo Chân Thần** • ${statParts.join(' • ')}`);
    if (baseHaxSkill || baseHaxDesc) {
      descriptionLines.push(`• **Nội Tại Gốc (HAX):** **${baseHaxSkill || 'Nội Tại Gốc'}** — *${baseHaxDesc || ''}*`);
    }
    if (evoHaxSkill) {
      descriptionLines.push(`• ${tierEmoji('evolved_supreme')} **Ultimate Chân Thần:** **${evoHaxSkill}** — *${evoHaxDesc || ''}*`);
    }
  }
  if (item.is_unique && currentOwner) {
    descriptionLines.push(`• ${tierEmoji('supreme')} **Chủ sở hữu:** **${currentOwner.username}** (<@${currentOwner.user_id}>)`);
  }

  const rawImageUrl = isSignature
    ? `${PUBLIC_BASE_URL}/api/wiki/item/${item.item_id}.webp?v=${LATEST_VERSION}-s8&form=s${sigStage}`
    : isEvoForm
      ? `${PUBLIC_BASE_URL}/api/wiki/item/${item.item_id}.webp?v=1.7-s8&form=evo`
      : `${PUBLIC_BASE_URL}/api/wiki/item/${item.item_id}.webp?v=1.7-s8`;
  const imageUrl = item.is_unique
    ? appendUniqueCacheParams(rawImageUrl, { owner: currentOwner, kind: 'item', id: item.item_id })
    : rawImageUrl;

  const itemTitle = `${isSignature ? itemEmoji(item.item_id, item.icon || tierEmoji('cuu_cuc'), isEvoForm, sigStage) : itemEmoji(item.item_id, item.icon, isEvoForm)} ${dispName}`.trim();
  return {
    success: true,
    data: {
      ...item,
      item_name: dispName,
      rarity: dispRarity,
      display_rarity_key: dispRarityKey,
      is_evolved: isEvoForm,
      signature_stage: isSignature ? sigStage : undefined,
      genesis: sigGenesis ? { name: sigGenesis.name, desc: sigGenesis.desc, axis: sigGenesis.axis, id: sigGenesis.id } : null,
      requested_form: isSignature ? `s${sigStage}` : (isEvoForm ? 'evo' : 'base'),
      bonus_atk: dispAtk,
      bonus_def: dispDef,
      bonus_spd: dispSpd,
      bonus_hp: dispHp,
      hax_skill: baseHaxSkill,
      hax_description: baseHaxDesc,
      base_hax_skill: baseHaxSkill,
      base_hax_description: baseHaxDesc,
      evo_hax_skill: evoHaxSkill,
      evo_hax_description: evoHaxDesc,
      evo_data: evoData,
      slot_label: slotLabel,
      current_owner: currentOwner,
      owner_label: item.is_unique
        ? (currentOwner ? currentOwner.username : 'Chưa có chủ sở hữu')
        : null,
      image_url: imageUrl,
      asset_path: dispAssetPath,
    },
    embed: {
      title: itemTitle,
      description: descriptionLines.join('\n'),
      color: tier.color,
      color_dec: tier.colorDec,
      image_url: imageUrl,
      footer: '',
    },
    v2: {
      header: `## ${itemTitle}\n-# ${dispRarity} • ${slotLabel} • Hệ ${item.element}`,
      body: descriptionLines.join('\n'),
      image_url: imageUrl,
      footer: `-# Tra cứu kho Pháp Bảo SuMi Family • Đeo nhanh với /equip`,
    },
  };
}

export async function resolveMythicPetOwner(petType) {
  const cleanType = String(petType || '').trim().toLowerCase();
  const cacheKey = `pet:${cleanType}`;
  const now = Date.now();
  const cached = mythicOwnerCache.get(cacheKey);
  if (cached && (now - cached.ts) < MYTHIC_OWNER_CACHE_TTL_MS) {
    return cached.value;
  }

  if (!supabase) {
    mythicOwnerCache.set(cacheKey, { value: null, ts: now });
    return null;
  }
  try {
    let ownerQuery = supabase
      .from('user_pets')
      .select('user_id, is_evolved, is_hon_nguyen')
      .eq('pet_type', petType);
    if (!PET_BY_TYPE?.[cleanType]?.is_exclusive_fuyumi) {
      ownerQuery = ownerQuery.eq('is_unique', true);
    }
    const { data: ownership } = await ownerQuery
      .limit(1)
      .maybeSingle();

    if (!ownership?.user_id) {
      mythicOwnerCache.set(cacheKey, { value: null, ts: now });
      return null;
    }

    const { data: user } = await supabase
      .from('users')
      .select('user_id, username')
      .eq('user_id', ownership.user_id)
      .maybeSingle();

    const resolved = {
      user_id: ownership.user_id,
      username: user?.username || `Tu Sĩ #${String(ownership.user_id).slice(-4)}`,
      is_evolved: Boolean(ownership.is_evolved),
      is_hon_nguyen: Boolean(ownership.is_hon_nguyen),
    };
    mythicOwnerCache.set(cacheKey, { value: resolved, ts: now });
    return resolved;
  } catch (err) {
    console.warn(`[WikiService] Failed to query mythic pet owner for ${petType}:`, err.message);
    return null;
  }
}

/**
 * Tra cứu chi tiết 1 Linh Thú theo mã pet_type (ẩn pet độc quyền Fuyumi khỏi /wiki)
 */
export async function getWikiPetDetail(petType, options = {}) {
  if (!petType || typeof petType !== 'string') {
    return { success: false, error: 'Pet not found', message: 'Thiếu mã Linh Thú.' };
  }

  const cleanType = petType.trim().toLowerCase().replace(/\.(png|webp)$/i, '');
  const reqForm = String(options.form || '').toLowerCase();
  const rawPet = Object.prototype.hasOwnProperty.call(PET_BY_TYPE, cleanType) ? PET_BY_TYPE[cleanType] : null;
  const allowExclusiveHnCard = Boolean(rawPet?.is_exclusive_fuyumi && reqForm === 'hn' && ALL_V20_HON_NGUYEN_BY_PET[cleanType]);
  if (!rawPet || (rawPet.is_exclusive_fuyumi && !allowExclusiveHnCard)) {
    return {
      success: false,
      error: 'Pet not found',
      message: `Linh Thú '${petType}' không tồn tại.`,
    };
  }

  const pet = rawPet;
  const currentOwner = pet.is_unique
    ? (options.preloadedOwner !== undefined ? options.preloadedOwner : await resolveMythicPetOwner(pet.pet_type))
    : null;
  const evoData = pet.pet_type === 'cuu_vi_hong_ho'
    ? FUYUMI_SUPREME_EVOLUTION
    : (ALL_PET_EVOLUTIONS[pet.pet_type] || null);
  const hnData = ALL_V20_HON_NGUYEN_BY_PET[pet.pet_type] || null;
  const canToggleForm = Boolean(evoData || hnData);
  const isHnForm = Boolean(hnData && reqForm === 'hn');
  const isEvoForm = !isHnForm && Boolean(evoData && reqForm === 'evo');
  const activeForm = isHnForm ? 'hn' : isEvoForm ? 'evo' : 'base';
  const nextForm = isHnForm ? 'base' : isEvoForm ? (hnData ? 'hn' : 'base') : 'evo';

  const dispKey = isHnForm
    ? 'hon_nguyen'
    : (isEvoForm ? 'evolved_supreme' : resolveEntityDisplayRarityKey(pet, false, false));
  const tier = RARITY_TIERS[dispKey] || RARITY_TIERS[pet.rarity_key] || RARITY_TIERS.common;

  const dispAtk = isHnForm
    ? Math.round(Number(pet.base_atk || 0) * Number(evoData?.stat_mult?.atk || 1) * Number(hnData.stat_mult?.atk || 1))
    : isEvoForm
      ? Math.round(Number(pet.base_atk || 0) * Number(evoData?.stat_mult?.atk || 1))
      : pet.base_atk;
  const dispDef = isHnForm
    ? Math.round(Number(pet.base_def || 0) * Number(evoData?.stat_mult?.def || 1) * Number(hnData.stat_mult?.def || 1))
    : isEvoForm
      ? Math.round(Number(pet.base_def || 0) * Number(evoData?.stat_mult?.def || 1))
      : pet.base_def;
  const dispSpd = isHnForm
    ? Math.round(Number(pet.base_spd || 0) * Number(evoData?.stat_mult?.spd || 1) * Number(hnData.stat_mult?.spd || 1))
    : isEvoForm
      ? Math.round(Number(pet.base_spd || 0) * Number(evoData?.stat_mult?.spd || 1))
      : pet.base_spd;
  const dispHp = isHnForm
    ? Math.round(Number(pet.base_hp || 0) * Number(evoData?.stat_mult?.hp || 1) * Number(hnData.hp_mult || 1))
    : isEvoForm
      ? Math.round(Number(pet.base_hp || 0) * Number(evoData?.stat_mult?.hp || 1))
      : pet.base_hp;
  const dispPower = (isEvoForm || isHnForm)
    ? (dispAtk * 3 + dispDef * 2 + dispSpd * 2 + 50)
    : pet.base_power;
  const dispName = isHnForm ? hnData.hon_nguyen_name : (isEvoForm && evoData ? evoData.evolved_name : pet.pet_name);
  const dispRarity = isHnForm ? 'Tối Thượng Hồn Nguyên' : (isEvoForm ? 'Tối Thượng Chân Thần' : pet.rarity);
  const effectiveEvoData = isHnForm && evoData
    ? { ...evoData, ultimate: evoData.ultimate ? upgradeHonNguyenUltimateDef(evoData.ultimate) : null }
    : evoData;
  const genesisMeta = isHnForm
    ? getGenesisSkillMeta({ petType: pet.pet_type, isHonNguyen: true, isEvolved: true })
    : null;

  const evoHint = canToggleForm && !isEvoForm && !isHnForm && evoData
    ? `${tierEmoji('evolved_supreme')} **Tiến Hóa (\`/tienhoa\`):** **${evoData.evolved_name}** *(Bấm nút bên dưới để xem Splash & Ultimate)*`
    : null;

  const ownerMentionLine = pet.is_unique && currentOwner
    ? `${tierEmoji(currentOwner.is_hon_nguyen ? 'hon_nguyen' : 'unique_supreme')} **Chủ sở hữu:** **${currentOwner.username}** (<@${currentOwner.user_id}>)${currentOwner.is_hon_nguyen ? ' • *Đã Đột Phá Hồn Nguyên*' : currentOwner.is_evolved ? ' • *Đã Tiến Hóa Chân Thần*' : ''}`
    : null;

  const descriptionLines = [
    `• **Mã ID:** \`${pet.pet_type}\` • **Xuất trận:** \`/linhthu hanh_dong:active linh_thu:${pet.pet_type}\``,
  ];
  if (genesisMeta) {
    descriptionLines.push(`• ${tierEmoji('hon_nguyen')} **Thần Kỹ Sáng Thế:** **${genesisMeta.name}** — *${genesisMeta.desc}*`);
  }
  if (evoHint) descriptionLines.push(evoHint);
  if (ownerMentionLine) descriptionLines.push(ownerMentionLine);

  const rawImageUrl = canToggleForm
    ? `${PUBLIC_BASE_URL}/api/wiki/pet/${pet.pet_type}.webp?v=2.5&form=${activeForm}`
    : `${PUBLIC_BASE_URL}/api/wiki/pet/${pet.pet_type}.webp?v=2.5`;
  const imageUrl = (pet.is_unique || pet.is_exclusive_fuyumi)
    ? appendUniqueCacheParams(rawImageUrl, { owner: currentOwner, kind: 'pet', id: pet.pet_type })
    : rawImageUrl;

  const petTitle = `${petEmoji(pet.pet_type, pet.icon, isEvoForm || isHnForm, isHnForm)} ${dispName}`.trim();
  return {
    success: true,
    can_toggle_form: String(canToggleForm),
    current_form: activeForm,
    toggle_target_form: nextForm,
    entity_id: pet.pet_type,
    data: {
      ...pet,
      requested_form: activeForm,
      is_evolved: isEvoForm || isHnForm,
      is_hon_nguyen: isHnForm,
      pet_name: dispName,
      rarity: dispRarity,
      display_rarity_key: dispKey,
      base_atk: dispAtk,
      base_def: dispDef,
      base_spd: dispSpd,
      base_hp: dispHp,
      base_power: dispPower,
      image_file: isHnForm
        ? (hnData?.hn_image_file || evoData?.evo_image_file || pet.image_file)
        : (isEvoForm ? (evoData?.evo_image_file || pet.image_file) : pet.image_file),
      current_owner: currentOwner,
      owner_label: pet.is_unique ? (currentOwner ? currentOwner.username : 'Chưa có chủ sở hữu') : null,
      evo_data: effectiveEvoData,
      genesis: genesisMeta,
      image_url: imageUrl,
    },
    embed: {
      title: petTitle,
      description: descriptionLines.join('\n'),
      color: tier.color,
      color_dec: tier.colorDec,
      image_url: imageUrl,
      footer: '',
    },
    v2: {
      header: `## ${petTitle}\n-# ${dispRarity} • Hệ ${pet.element} • ATK ${dispAtk} / DEF ${dispDef} / SPD ${dispSpd}`,
      body: descriptionLines.join('\n'),
      image_url: imageUrl,
      footer: canToggleForm
        ? `-# Bấm nút bên dưới để đổi dạng Thường <-> Tiến Hóa Chân Thần${hnData ? ' <-> Hồn Nguyên' : ''}`
        : `-# Thư Viện Linh Thú SuMi Family • Xuất trận với /linhthu`,
    },
  };
}

/**
 * Truy vấn chủ sở hữu thực tế từ Supabase cho 9 Linh Vực / Thần Thức / Thần Cảnh Độc Nhất công khai
 */
export async function resolveMythicDomainOwner(entityKind, entityId) {
  if (!supabase) return null;
  try {
    const { data: ownership } = await supabase
      .from('user_domains')
      .select('user_id')
      .eq('entity_kind', entityKind)
      .eq('entity_id', entityId)
      .eq('is_unique', true)
      .limit(1)
      .maybeSingle();

    if (!ownership?.user_id) return null;

    const { data: user } = await supabase
      .from('users')
      .select('user_id, username')
      .eq('user_id', ownership.user_id)
      .maybeSingle();

    return {
      user_id: ownership.user_id,
      username: user?.username || `Tu Sĩ #${String(ownership.user_id).slice(-4)}`,
    };
  } catch (err) {
    console.warn(`[WikiService] Failed to query mythic domain owner for ${entityKind}/${entityId}:`, err.message);
    return null;
  }
}

/**
 * Tra cứu chi tiết 1 Linh Vực / Thần Thức / Thần Cảnh (ẩn 3 món độc quyền Fuyumi khỏi /wiki)
 */
export async function getWikiDomainDetail(entityId, options = {}) {
  if (!entityId || typeof entityId !== 'string') {
    return { success: false, error: 'Domain not found', message: 'Thiếu mã Linh Vực / Thần Thức / Thần Cảnh.' };
  }

  const cleanId = entityId.trim().toLowerCase().replace(/\.(png|webp)$/i, '');
  let entityKind = null;
  let item = DOMAIN_CATALOG.find((d) => d.domain_id === cleanId);
  if (item) {
    entityKind = 'domain';
  } else {
    item = DIVINE_SENSE_CATALOG.find((s) => s.sense_id === cleanId);
    if (item) {
      entityKind = 'sense';
    } else {
      item = DIVINE_REALM_CATALOG.find((r) => r.realm_id === cleanId);
      if (item) entityKind = 'realm';
    }
  }

  if (!item || item.is_exclusive_fuyumi) {
    return {
      success: false,
      error: 'Domain not found',
      message: `Linh Vực '${entityId}' không tồn tại.`,
    };
  }

  const tier = RARITY_TIERS[item.rarity_key] || RARITY_TIERS.common;
  const currentOwner = item.is_unique ? await resolveMythicDomainOwner(entityKind, cleanId) : null;
  const ownerLine = item.is_unique
    ? (currentOwner
      ? `${tierEmoji('supreme')} **Độc Nhất Toàn Server** — Chủ sở hữu: **${currentOwner.username}** (<@${currentOwner.user_id}>)`
      : `${tierEmoji('supreme')} **Độc Nhất Toàn Server** — Chưa có chủ sở hữu`)
    : null;

  const isSigDom = Boolean(item.is_signature_domain || item.rarity_key === 'cuu_cuc');
  const rawForm = String(options.form || '').toLowerCase();
  const sigStage = isSigDom
    ? normalizeSignatureStage(options.stage ?? (rawForm === 's3' || rawForm === 'hn' ? 3 : rawForm === 's2' || rawForm === 'evo' ? 2 : 1))
    : 0;
  const sigStageStats = isSigDom ? getSignatureRelicStageStats(item, sigStage, false) : null;
  const sigUlt = isSigDom && sigStage >= 2 ? getSignatureRelicUltimateForStage(cleanId, sigStage, false) : null;
  const sigGenesis = isSigDom && sigStage >= 3 ? getSignatureRelicGenesisForStage(cleanId, sigStage, false) : null;
  const dropRateMap = { common: '60.40%', rare: '25%', epic: '14%', mythic: '0.60%', cuu_cuc: '0.0065%' };
  const dropRate = dropRateMap[item.rarity_key] || '0.60%';
  const kindLabel = entityKind === 'domain' ? 'Linh Vực' : entityKind === 'sense' ? 'Thần Thức' : 'Thần Cảnh';

  const lines = [];
  if (entityKind === 'domain') {
    const piercePct = Math.round((item.enemy_active_debuff_pierce || 0) * 100);
    const suppressPct = Math.round((item.enemy_buff_suppression || 0) * 100);
    lines.push(`${tier.emoji} **${item.rarity}**${isSigDom ? ` *(Dạng ${sigStage}/3 • Tinh Luyện R1–R5 • Khắc Ấn D–S)*` : ''} • ${kindLabel} • ${domainElementEmoji(item.element)} Hệ **${item.element}** • Tỉ lệ rớt **${dropRate}**`);
    if (sigStageStats) {
      const statParts = [
        sigStageStats.bonus_atk ? `ATK +${sigStageStats.bonus_atk}` : null,
        sigStageStats.bonus_def ? `DEF +${sigStageStats.bonus_def}` : null,
        sigStageStats.bonus_spd ? `SPD +${sigStageStats.bonus_spd}` : null,
        sigStageStats.bonus_hp ? `HP +${sigStageStats.bonus_hp}` : null,
        sigStageStats.bonus_crit ? `Crit +${sigStageStats.bonus_crit}%` : null,
      ].filter(Boolean);
      if (statParts.length > 0) lines.push(`${em('su_crossed_swords')} **Chỉ Số Huyết Vực (Dạng ${sigStage}):** ${statParts.join(' • ')}`);
    }
    lines.push(`${em('su_realm_star')} **Linh Mạch gốc:** \`${item.base_energy}\`${piercePct ? ` • **Xuyên Kháng Vực:** \`${piercePct}%\`` : ''}${suppressPct ? ` • **Áp Chế Buff Vực Địch:** \`${suppressPct}%\`` : ''}`);
    lines.push(`${em('su_sparkle')} **Buff Phe Ta:** ${item.buff_desc}`);
    lines.push(`${em('su_crossed_swords')} **Debuff Phe Địch:** ${item.debuff_desc}`);
    if (item.dao_ap) {
      lines.push(`${em('dao_ap_crest')} **Đạo Áp (${item.is_unique || isSigDom ? 'Cấp 2+' : 'Cấp 2'} — ${item.dao_ap.durationTurns} hiệp):** Kích hoạt ở hiệp kế tiếp sau khi đánh vỡ Vực địch — ${item.dao_ap.label}`);
    }
  } else if (entityKind === 'sense') {
    const boostPct = Math.round((item.buff_boost_pct || 0) * 100);
    const resistPct = Math.round((item.clash_resist_chance || 0) * 100);
    lines.push(`${tier.emoji} **${item.rarity}**${isSigDom ? ` *(Dạng ${sigStage}/3 • Tinh Luyện R1–R5 • Khắc Ấn D–S)*` : ''} • ${kindLabel} • Tỉ lệ rớt **${dropRate}**`);
    if (sigStageStats) {
      const statParts = [
        sigStageStats.bonus_atk ? `ATK +${sigStageStats.bonus_atk}` : null,
        sigStageStats.bonus_def ? `DEF +${sigStageStats.bonus_def}` : null,
        sigStageStats.bonus_spd ? `SPD +${sigStageStats.bonus_spd}` : null,
        sigStageStats.bonus_hp ? `HP +${sigStageStats.bonus_hp}` : null,
        sigStageStats.bonus_crit ? `Crit +${sigStageStats.bonus_crit}%` : null,
      ].filter(Boolean);
      if (statParts.length > 0) lines.push(`${em('su_crossed_swords')} **Chỉ Số Huyết Thức (Dạng ${sigStage}):** ${statParts.join(' • ')}`);
    }
    lines.push(`${em('su_realm_star')} **Linh Mạch tối đa:** \`+${item.bonus_energy}\` • **Cường Hóa Buff Vực:** \`+${boostPct}%\` • **Kháng Trừ Linh Mạch Khắc Vực:** \`${resistPct}%\``);
    lines.push(`${em('su_sparkle')} **Hiệu ứng:** ${item.desc}`);
  } else {
    const debuffPct = Math.round((item.debuff_boost_pct || 0) * 100);
    lines.push(`${tier.emoji} **${item.rarity}**${isSigDom ? ` *(Dạng ${sigStage}/3 • Tinh Luyện R1–R5 • Khắc Ấn D–S)*` : ''} • ${kindLabel} • Tỉ lệ rớt **${dropRate}**`);
    if (sigStageStats) {
      const statParts = [
        sigStageStats.bonus_atk ? `ATK +${sigStageStats.bonus_atk}` : null,
        sigStageStats.bonus_def ? `DEF +${sigStageStats.bonus_def}` : null,
        sigStageStats.bonus_spd ? `SPD +${sigStageStats.bonus_spd}` : null,
        sigStageStats.bonus_hp ? `HP +${sigStageStats.bonus_hp}` : null,
        sigStageStats.bonus_crit ? `Crit +${sigStageStats.bonus_crit}%` : null,
      ].filter(Boolean);
      if (statParts.length > 0) lines.push(`${em('su_crossed_swords')} **Chỉ Số Huyết Cảnh (Dạng ${sigStage}):** ${statParts.join(' • ')}`);
    }
    lines.push(`${em('su_thunder_hax')} **Cường Hóa Debuff Vực:** \`+${debuffPct}%\``);
    lines.push(`${em('su_crossed_swords')} **Hiệu ứng:** ${item.desc}`);
  }

  if (isSigDom && sigUlt) {
    lines.push(`${tierEmoji('cuu_cuc')} **Tuyệt Kỹ (Dạng ${sigStage}):** **${sigUlt.name}** — *${sigUlt.description || sigUlt.desc}*`);
  }
  if (isSigDom && (sigGenesis || item.signature_genesis)) {
    const genObj = sigGenesis || item.signature_genesis;
    lines.push(`${tierEmoji('cuu_cuc')} **Thần Kỹ Sáng Thế (Dạng 3):** **${genObj.name}** — *${genObj.desc}*`);
  }

  if (isSigDom) {
    lines.push(`${em('su_gacha_dice')} **Nguồn & Lệnh:** Đài Quay Trấn \`/quaytran\` *(Tâm Nguyện Huyết Tộc **${item.owner_pet_name || item.signature_pet_type}**)* • Không thể phân giải *(khóa bảo vệ 2 chiều)* • Trang bị: \`/linhvuc hanh_dong:equip ma_id:${cleanId}\` • Khắc Ấn: \`/enchant loai:domain\``);
  } else {
    lines.push(`${em('su_gacha_dice')} **Nguồn & Lệnh:** \`/roll loai:domain\` • Trang bị: \`/linhvuc hanh_dong:equip ma_id:${cleanId}\``);
  }
  if (ownerLine) lines.push(ownerLine);

  const imageUrl = isSigDom
    ? publicAssetUrl(getSignatureRelicAssetPath(cleanId, sigStage) || item.file || `assets/domains/${cleanId}_s1.webp`)
    : publicAssetUrl(`assets/domains/${cleanId}.webp`);
  const titlePrefix = entityKind === 'domain'
    ? domainElementEmoji(item.element)
    : entityKind === 'sense'
      ? em('su_realm_star')
      : em('dao_ap_crest');

  const domTitle = `${titlePrefix} ${kindLabel.toUpperCase()}: ${item.name}`.trim();
  return {
    success: true,
    data: {
      ...item,
      entity_kind: entityKind,
      entity_id: cleanId,
      kind_label: kindLabel,
      current_owner: currentOwner,
      owner_label: item.is_unique ? (currentOwner ? currentOwner.username : 'Chưa có chủ sở hữu') : null,
      image_url: imageUrl,
    },
    embed: {
      title: domTitle,
      description: lines.join('\n'),
      color: tier.color,
      color_dec: tier.colorDec,
      image_url: imageUrl,
      footer: '',
    },
    v2: {
      header: `## ${domTitle}\n-# ${item.rarity} • ${kindLabel}`,
      body: lines.join('\n'),
      image_url: imageUrl,
      footer: `-# Thư Viện Lãnh Địa SuMi Family • Trang bị với /linhvuc`,
    },
  };
}

/**
 * Tra cứu chi tiết 1 Động Phủ Tiên Khí (`dp_1_thanh_van..dp_8_thai_hu`) hoặc Linh Dược Động Phủ (`potion_dp_*`)
 */
export function getWikiDongPhuDetail(entityId) {
  if (!entityId || typeof entityId !== 'string') {
    return { success: false, error: 'DONG_PHU_NOT_FOUND', message: 'Thiếu mã Động Phủ hoặc Linh Dược.' };
  }
  const cleanId = entityId.trim().toLowerCase().replace(/\.(png|webp)$/i, '');
  const lt = em('su_linhthach');

  const chamber = DONG_PHU_BY_ID[cleanId] || null;
  if (chamber) {
    const elemText = chamber.elements.map((el) => `${elementEmoji(el)} **${el}**`).join(' • ');
    const imageUrl = publicAssetUrl(chamber.file);
    const title = `${em(chamber.emoji_key)} ĐỘNG PHỦ TIÊN KHÍ #${chamber.order}: ${chamber.name}`;
    const lines = [
      `• **Mã UID:** \`${chamber.chamber_id}\` • **Phân nhóm:** **${chamber.groupLabel}**`,
      `• **Nguyên tố cộng hưởng:** ${elemText} *(Thuận Hệ: **+10% LT** & **-15% tốc độ Trọc Khí**)*`,
      `• **Sản lượng Linh Thạch gốc:** **${chamber.rateFirst8h} LT/giờ** *(0–8h đầu)* → **${chamber.rateAfter8h} LT/giờ** *(sau 8h bế quan)*`,
      `• **Đặc sản rơi mỗi 2h (80p khi Kỳ Ngộ Linh Triều):** ${chamber.specialtySummary}`,
      `• **Chi phí thuê (\`/dongphu\`):** **${DONG_PHU_CONSTANTS.RENT_PRICE_LT.toLocaleString('vi-VN')}** ${lt} / 7 ngày *(tối đa ${DONG_PHU_CONSTANTS.MAX_RENT_ACCUMULATED_DAYS} ngày • Đổi phòng **${DONG_PHU_CONSTANTS.SWITCH_FEE_LT.toLocaleString('vi-VN')}** ${lt})*`,
      `• **Mô tả:** ${chamber.description}`,
    ];
    const color = chamber.group === 'long' ? '#a855f7' : '#10b981';
    return {
      success: true,
      entity_kind: 'dong_phu_chamber',
      entity_id: chamber.chamber_id,
      data: {
        ...chamber,
        image_url: imageUrl,
      },
      embed: {
        title,
        description: lines.join('\n'),
        color,
        image_url: imageUrl,
        footer: '',
      },
      v2: {
        header: `## ${title}\n-# ${chamber.groupLabel}`,
        body: lines.join('\n'),
        image_url: imageUrl,
        footer: '-# Cẩm Nang Động Phủ Tiên Khí SuMi Family • Tọa thiền với /dongphu',
      },
    };
  }

  const potion = DONG_PHU_POTION_BY_ID[cleanId] || null;
  if (potion) {
    const imageUrl = publicAssetUrl(potion.file);
    const title = `${em(potion.item_id)} LINH DƯỢC ĐỘNG PHỦ: ${potion.name}`;
    const lines = [
      `• **Mã UID:** \`${potion.item_id}\` • ${tierEmoji(potion.rarity_key)} **${potion.rarity}**`,
      `• **Giá bán (\`/shop\` Quầy 8 — Linh Dược):** **${potion.price.toLocaleString('vi-VN')}** ${lt}`,
      `• **Hiệu ứng:** ${potion.effect_desc}`,
      `• **Giới hạn:** Mua tối đa **${potion.daily_limit}/ngày** • Tích trữ tối đa **${potion.max_stack}** trong túi`,
      `• **Cách dùng:** \`/use vat_pham:${potion.item_id}\` hoặc kích hoạt trong \`/dongphu\`.`,
    ];
    const color = potion.rarity_key === 'mythic' ? '#f59e0b' : potion.rarity_key === 'epic' ? '#a855f7' : '#38bdf8';
    return {
      success: true,
      entity_kind: 'dong_phu_potion',
      entity_id: potion.item_id,
      data: {
        ...potion,
        image_url: imageUrl,
      },
      embed: {
        title,
        description: lines.join('\n'),
        color,
        image_url: imageUrl,
        footer: '',
      },
      v2: {
        header: `## ${title}\n-# ${potion.rarity} • Quầy 8 Linh Dược`,
        body: lines.join('\n'),
        image_url: imageUrl,
        footer: '-# Cẩm Nang Linh Dược Động Phủ SuMi Family • Dùng nhanh với /use',
      },
    };
  }

  return {
    success: false,
    error: 'DONG_PHU_NOT_FOUND',
    message: `Không tìm thấy Động Phủ hoặc Linh Dược '${entityId}'.`,
  };
}
