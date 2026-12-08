/**
 * src/data/v24RoleCatalog.js
 * Single Source of Truth cho 65 Role Quyền Năng SuMi Ver 2.4:
 * - 5 Chí Tôn (supreme) • 8 Thần Thoại (mythic) • 12 Tiên Phẩm (epic) • 16 Linh Phẩm (rare) • 24 Phàm Phẩm (common)
 * - 65 Discord Role Snowflakes thực tế (40 kế thừa + 25 tạo mới)
 * - 65 cặp màu Gradient không trùng lặp, 65 quyền Discord an toàn, 65/65 cấu hình Buff thực chiến
 * - Tuyệt đối 0 ký tự emoji Unicode.
 */

import { em, roleTierEmoji, roleTierEmojiKey, uiEm } from '../config/emojiHelper.js';
import { ROLE_SLUG_BY_ID } from './v24RoleSlugs.js';

export { ROLE_SLUG_BY_ID };

export const ROLE_FARM_LT_CAP_PCT = 75;
export const ROLE_QUANLI_LT_CAP_PCT = 60;
export const ROLE_EXPLORER_LT_CAP_PCT = 60;

export const MAX_ROLE_ACCUMULATED_DAYS = 365;
export const ROLE_OVERFLOW_LT_PER_DAY = Object.freeze({
  common: 0.5,
  rare: 1.2,
  epic: 3.0,
  mythic: 12,
  supreme: 40,
});
export const ROLE_PERM_DUP_REFUND_LT = Object.freeze({
  common: 15,
  rare: 35,
  epic: 180,
  mythic: 600,
  supreme: 2000,
});

/**
 * Chuẩn hóa cộng dồn thời hạn Role với trần 365 ngày (KHÔNG cắt hồi tố với Role hiện có > 365 ngày).
 */
export function computeRoleDurationWithCap({
  existingExpiresAt = null,
  addedDays = 0,
  rarityKey = 'common',
  nowMs = Date.now(),
} = {}) {
  const DAY_MS = 86_400_000;
  const safeAdd = Math.max(0, Number(addedDays) || 0);
  const existingMs = existingExpiresAt ? new Date(existingExpiresAt).getTime() : NaN;
  const hasActiveExisting = Number.isFinite(existingMs) && existingMs > nowMs;
  const remDays = hasActiveExisting ? Math.max(0, (existingMs - nowMs) / DAY_MS) : 0;
  const rate = Number(ROLE_OVERFLOW_LT_PER_DAY[rarityKey] ?? ROLE_OVERFLOW_LT_PER_DAY.common);

  if (remDays >= MAX_ROLE_ACCUMULATED_DAYS) {
    const overflowDays = safeAdd;
    const overflowLt = overflowDays > 0 ? Math.max(1, Math.round(overflowDays * rate)) : 0;
    return {
      expiresAt: new Date(existingMs).toISOString(),
      remDaysBefore: remDays,
      addedEffectiveDays: 0,
      overflowDays,
      overflowLt,
      capped: overflowDays > 0,
      preservedOverCap: true,
    };
  }

  if (remDays + safeAdd > MAX_ROLE_ACCUMULATED_DAYS) {
    const overflowDays = (remDays + safeAdd) - MAX_ROLE_ACCUMULATED_DAYS;
    const overflowLt = Math.max(1, Math.round(overflowDays * rate));
    return {
      expiresAt: new Date(nowMs + MAX_ROLE_ACCUMULATED_DAYS * DAY_MS).toISOString(),
      remDaysBefore: remDays,
      addedEffectiveDays: Math.max(0, MAX_ROLE_ACCUMULATED_DAYS - remDays),
      overflowDays,
      overflowLt,
      capped: true,
      preservedOverCap: false,
    };
  }

  const baseMs = hasActiveExisting ? existingMs : nowMs;
  return {
    expiresAt: new Date(baseMs + safeAdd * DAY_MS).toISOString(),
    remDaysBefore: remDays,
    addedEffectiveDays: safeAdd,
    overflowDays: 0,
    overflowLt: 0,
    capped: false,
    preservedOverCap: false,
  };
}

/**
 * Bảng phân tầng thời hạn riêng cho bậc Chí Tôn (0.03% trong /roll loai:role, bỏ hẳn mốc 7d):
 * 45% 30 Ngày | 30% 60 Ngày | 20% 90 Ngày | 5% Vĩnh Viễn
 */
export const ROLE_SUPREME_DURATION_TIERS = [
  { key: 'permanent', label: 'Vĩnh Viễn', days: null, pct: 5, isPermanent: true },
  { key: '90d', label: '90 Ngày', days: 90, pct: 20, isPermanent: false },
  { key: '60d', label: '60 Ngày', days: 60, pct: 30, isPermanent: false },
  { key: '30d', label: '30 Ngày', days: 30, pct: 45, isPermanent: false },
];

const CHITON_PRICES = { '7d': 5000, '30d': 16000, permanent: 50000 };
const MYTHIC_PRICES = { '7d': 2500, '30d': 8000, permanent: 25000 };
const EPIC_PRICES = { '7d': 1000, '30d': 3200, permanent: 10000 };
const RARE_PRICES = { '7d': 500, '30d': 1600, permanent: 5000 };

const FULL_VIP_PERMS_LABEL =
  'Full Voice (Move/Mute/Deafen/Ưu tiên/Stream HD/Soundboard & Âm ngoại/Tin nhắn thoại), Full Chat/Thread (Ghim, Miễn Slowmode, Tạo bình chọn, Dùng App ngoại, Quản lý/Tạo Thread công khai & kín, Quản lý biệt danh, TTS, Ảnh/Link, Emoji & Sticker ngoại, Đọc lịch sử)';

/**
 * 5 Role Chí Tôn (supreme — hoist: true, 0.03% cố định trong /roll loai:role)
 */
export const CHITON_ROLES = [
  {
    role_id: '1579208334693634285',
    name: '« Hồng Mông Chí Tôn Đế Chủ »',
    rarity: 'Chí Tôn',
    rarity_key: 'supreme',
    perk: `${uiEm('ui_crown_king')} Full VIP • +100% EXP & Daily • +35% Farm • +30% QL/Exp • +40% Pet`,
    prices: { ...CHITON_PRICES },
  },
  {
    role_id: '1579208347947765840',
    name: '« Thái Sơ Vạn Pháp Thần Hoàng »',
    rarity: 'Chí Tôn',
    rarity_key: 'supreme',
    perk: `${em('su_crossed_swords')} Full VIP • +120% EXP • +42% Pet • +25% QL/Exp • -15% /roll`,
    prices: { ...CHITON_PRICES },
  },
  {
    role_id: '1579208367602270432',
    name: '« Chư Thiên Tài Vận Đạo Tổ »',
    rarity: 'Chí Tôn',
    rarity_key: 'supreme',
    perk: `${em('su_linhthach')} Full VIP • +180% Daily • +50% Farm • +45% QL/Exp • -20% Shop • -15% /roll`,
    prices: { ...CHITON_PRICES },
  },
  {
    role_id: '1579208384438079689',
    name: '« Vĩnh Hằng Tinh Không Chúa Tể »',
    rarity: 'Chí Tôn',
    rarity_key: 'supreme',
    perk: `${em('su_realm_star')} Full VIP • +85% EXP • +80% Daily • +42% Pet • +40% QL/Exp`,
    prices: { ...CHITON_PRICES },
  },
  {
    role_id: '1579208396522135797',
    name: '« Cửu Thiên Thần Nông Thánh Đế »',
    rarity: 'Chí Tôn',
    rarity_key: 'supreme',
    perk: `${em('su_sprout')} Full VIP • +95% EXP • +90% Daily • +50% Farm • +35% QL/Exp • +35% Pet`,
    prices: { ...CHITON_PRICES },
  },
];

/**
 * 8 Role Thần Thoại (mythic — hoist: true, 5 đại tu + 3 mới)
 */
export const SUPREME_ROLES = [
  {
    role_id: '1573185998857183253',
    name: '« Cửu Vĩ Thiên Hồ Thần Chủ »',
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    perk: `${em('su_shield_def')} Full Voice/Chat • +75% EXP & Daily • +25% Farm • +28% Pet`,
    prices: { ...MYTHIC_PRICES },
  },
  {
    role_id: '1573186003101941830',
    name: '« Vô Thượng Thiên Các Đế Quân »',
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    perk: `${uiEm('ui_crown_king')} Full Voice/Chat • +65% EXP & Daily • +25% QL/Exp • +24% Pet`,
    prices: { ...MYTHIC_PRICES },
  },
  {
    role_id: '1573186007262695644',
    name: '« Vạn Cổ Bất Diệt Thần Vương »',
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    perk: `${em('su_realm_star')} Voice/Thread VIP • +55% EXP & Daily • +30% Pet`,
    prices: { ...MYTHIC_PRICES },
  },
  {
    role_id: '1573186011478102096',
    name: '« Hỗn Nguyên Kim Khuyết Đạo Quân »',
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    perk: `${em('su_sparkle')} Voice/Thread VIP • +150% Daily • +35% Farm • +25% QL • -15% Shop`,
    prices: { ...MYTHIC_PRICES },
  },
  {
    role_id: '1573186015785521265',
    name: '« Huyết Nguyệt Cửu Vĩ Yêu Hoàng »',
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    perk: `${em('su_sakura')} Voice/Chat VIP • +85% EXP • +25% Pet • +20% Explorer`,
    prices: { ...MYTHIC_PRICES },
  },
  {
    role_id: '1579208407133716674',
    name: '« Thái Hư Trảm Thiên Kiếm Đế »',
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    perk: `${em('su_crossed_swords')} Voice/Chat VIP • +60% EXP • +30% Pet • +28% QL/Exp`,
    prices: { ...MYTHIC_PRICES },
  },
  {
    role_id: '1579208423827046582',
    name: '« Vạn Tượng Linh Điền Thánh Chủ »',
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    perk: `${em('su_sprout')} Voice/Thread VIP • +50% EXP • +60% Daily • +35% Farm • -12% /roll`,
    prices: { ...MYTHIC_PRICES },
  },
  {
    role_id: '1579208436309303366',
    name: '« Tinh Hà Chưởng Ấn Pháp Hoàng »',
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    perk: `${em('su_pin_sigil')} Voice/Thread VIP • +70% EXP • +32% QL/Exp • +22% Pet • -12% Shop`,
    prices: { ...MYTHIC_PRICES },
  },
];

/**
 * 28 Role Đa Năng (16 Linh Phẩm + 12 Tiên Phẩm) nhận qua Gacha Role (/roll loai:role)
 */
export const MULTI_PERK_ROLES = [
  // 16 Role Linh Phẩm (rare — 8 đại tu + 8 mới)
  {
    role_id: '1573577773279219763',
    name: '« Tuyệt Ảnh Song Kiếm Sư »',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    perk: `${em('su_thunder_hax')} Ghim & Miễn Slowmode • +10% EXP • +8% Pet`,
    prices: { ...RARE_PRICES },
  },
  {
    role_id: '1573577776454434899',
    name: '« Thiên Biến Huyễn Ảnh Tôn Giả »',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    perk: `${em('su_sparkle')} Đổi Nick & Emoji/Sticker • +14% EXP • +10% Farm`,
    prices: { ...RARE_PRICES },
  },
  {
    role_id: '1573577779621138542',
    name: '« Lôi Vũ Chấp Kích Hộ Pháp »',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    perk: `${uiEm('ui_voice_mic')} Move & Ưu Tiên Voice • +10% Pet • +10% Explorer`,
    prices: { ...RARE_PRICES },
  },
  {
    role_id: '1573577782380728410',
    name: '« Hàn Ngọc Lưu Ly Tiên Tử »',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    perk: `${uiEm('ui_speaker_sound')} Stream HD & Âm Ngoại • +15% Daily • +12% Farm`,
    prices: { ...RARE_PRICES },
  },
  {
    role_id: '1573577786218651688',
    name: '« Tàng Thư Mật Các Trưởng Lão »',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    perk: `${uiEm('ui_chat_bubble')} Thread Kín/Mở & Lịch Sử • +15% EXP • +10% QL`,
    prices: { ...RARE_PRICES },
  },
  {
    role_id: '1573577788965781504',
    name: '« Tụ Bảo Kim Thiềm Đạo Nhân »',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    perk: `${em('su_linhthach')} Emoji/Media/Poll • +25% Daily • +14% Farm • -5% Shop`,
    prices: { ...RARE_PRICES },
  },
  {
    role_id: '1573577794091225108',
    name: '« Phá Trận Chiến Hồn Thống Lĩnh »',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    perk: `${em('su_crossed_swords')} Media & Miễn Slowmode • +12% Pet • +8% EXP`,
    prices: { ...RARE_PRICES },
  },
  {
    role_id: '1573577796742152314',
    name: '« Cửu Khúc Thiên Âm Cầm Sư »',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    perk: `${uiEm('ui_music_note')} Ưu Tiên Voice & Âm Ngoại • +15% EXP • +10% Daily`,
    prices: { ...RARE_PRICES },
  },
  {
    role_id: '1579208527082295307',
    name: '« Linh Điền Chưởng Quản Sứ »',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    perk: `${em('su_sprout')} Media/Emoji/Thread Mở • +15% Farm • +10% Daily`,
    prices: { ...RARE_PRICES },
  },
  {
    role_id: '1579208544857755698',
    name: '« Phong Hành Thám Bảo Liệp Sư »',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    perk: `${uiEm('ui_compass_dir')} Slowmode/Lịch Sử/Thread Kín • +14% QL/Exp • +8% Pet`,
    prices: { ...RARE_PRICES },
  },
  {
    role_id: '1579208560011903006',
    name: '« Huyễn Ngữ Phán Quyết Quan »',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    perk: `${em('su_pin_sigil')} Poll, Ghim & TTS • +12% EXP • +12% QL`,
    prices: { ...RARE_PRICES },
  },
  {
    role_id: '1579208574805090355',
    name: '« Tinh Vũ Truyền Ảnh Đạo Sư »',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    perk: `${em('su_sparkle')} Stream HD, Media & App Ngoại • +14% EXP • +10% Explorer`,
    prices: { ...RARE_PRICES },
  },
  {
    role_id: '1579208592144207922',
    name: '« Trấn Hồn Tĩnh Âm Giám Sát »',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    perk: `${uiEm('ui_mute_voice')} Mute, Ưu Tiên & Voice Msg • +11% Pet • +10% Daily`,
    prices: { ...RARE_PRICES },
  },
  {
    role_id: '1579208601409556660',
    name: '« Vạn Quán Thương Lộ Hành Giả »',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    perk: `${uiEm('ui_coin_gold')} Nick/Emoji/Thread/Poll • +14% QL/Exp • -5% /roll`,
    prices: { ...RARE_PRICES },
  },
  {
    role_id: '1579208617553559623',
    name: '« Bích Lạc Linh Thảo Dược Sư »',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    perk: `${em('su_sprout')} Sticker/Emoji & Slowmode • +15% Farm • +10% EXP`,
    prices: { ...RARE_PRICES },
  },
  {
    role_id: '1579208630522089522',
    name: '« Huyền Giáp Hộ Vệ Thống Quân »',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    perk: `${em('su_shield_def')} Deafen, Ưu Tiên & Lịch Sử • +12% Pet • +10% Farm`,
    prices: { ...RARE_PRICES },
  },
  // 12 Role Tiên Phẩm (epic — 6 đại tu + 6 mới)
  {
    role_id: '1573577799539892314',
    name: '« Cửu Tiêu Lôi Đình Bá Chủ »',
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    perk: `${uiEm('ui_wind_spd')} Move/Mute/Ưu Tiên & Slowmode • +24% EXP • +14% Pet`,
    prices: { ...EPIC_PRICES },
  },
  {
    role_id: '1573577805286080523',
    name: '« Thái Hư Tuyệt Ảnh Chân Quân »',
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    perk: `${em('su_pin_sigil')} Quản Lý Nick/Thread Kín & Ghim • +25% Daily • +20% QL/Exp`,
    prices: { ...EPIC_PRICES },
  },
  {
    role_id: '1573577808867762186',
    name: '« Thiên Kim Vạn Bảo Các Chủ »',
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    perk: `${uiEm('ui_coin_gold')} +35% Daily • +22% Farm • -10% Shop & /roll`,
    prices: { ...EPIC_PRICES },
  },
  {
    role_id: '1573577811786993756',
    name: '« Bát Hoang Phá Quân Chiến Thần »',
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    perk: `${em('su_el_hoa')} Stream/Ưu Tiên/Ghim/Poll • +22% EXP • +20% Pet`,
    prices: { ...EPIC_PRICES },
  },
  {
    role_id: '1573577814437789797',
    name: '« Khuynh Thế Hồng Trần Tiên Quân »',
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    perk: `${em('su_sakura')} Stream/Âm Ngoại/Emoji/Media • +28% EXP • +15% Pet`,
    prices: { ...EPIC_PRICES },
  },
  {
    role_id: '1573577816690401401',
    name: '« Tinh Hà Trấn Giới Pháp Vương »',
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    perk: `${em('su_realm_star')} Move/Mute/Deafen & Ghim • +28% EXP • +16% QL/Exp`,
    prices: { ...EPIC_PRICES },
  },
  {
    role_id: '1579208448602677419',
    name: '« Dược Vương Thần Nông Các Chủ »',
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    perk: `${em('su_sprout')} Media/Emoji/Thread/Poll • +24% Farm • +20% Daily • +15% EXP`,
    prices: { ...EPIC_PRICES },
  },
  {
    role_id: '1579208466482864228',
    name: '« U Minh Mật Viện Tư Mệnh »',
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    perk: `${em('su_wiki_scroll')} Thread Kín/Lịch Sử/Ghim/Nick • +22% QL/Exp • +16% Pet`,
    prices: { ...EPIC_PRICES },
  },
  {
    role_id: '1579208476398190624',
    name: '« Thiên Âm Huyễn Nhạc Thánh Sư »',
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    perk: `${uiEm('ui_music_note')} Stream/Ưu Tiên/Âm Ngoại/App • +26% EXP • +18% Farm`,
    prices: { ...EPIC_PRICES },
  },
  {
    role_id: '1579208491770454036',
    name: '« Huyết Sát Tu La Chiến Tướng »',
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    perk: `${em('su_crossed_swords')} Move/Ưu Tiên/Slowmode/Media • +20% Pet • +18% QL/Exp`,
    prices: { ...EPIC_PRICES },
  },
  {
    role_id: '1579208507356348476',
    name: '« Kim Ngọc Thương Hội Đại Chưởng Quỹ »',
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    perk: `${em('su_linhthach')} Ghim/Poll/Thread/App • +22% QL/Exp • +20% Farm • -8% Shop`,
    prices: { ...EPIC_PRICES },
  },
  {
    role_id: '1579208518148427826',
    name: '« Thanh Vân Tuần Thiên Kiếm Tôn »',
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    perk: `${em('su_thunder_hax')} Move/Stream/Slowmode/Thread • +24% EXP • +16% Pet • -8% /roll`,
    prices: { ...EPIC_PRICES },
  },
];

/**
 * 24 Role Phàm Phẩm (common — 21 đại tu + 3 mới) bán tại /shop (khít 1 menu 24 dòng) & Gacha 60.4%
 */
export const SHOP_ROLE_PACKAGES = [
  {
    role_id: '1573186019858317422',
    name: '« Thanh Âm Linh Hồ Sứ »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_sparkle')} Ưu Tiên Voice & Âm Ngoại • +6% EXP`,
    prices: { '7d': 220, '30d': 700, permanent: 2200 },
  },
  {
    role_id: '1573186024048173076',
    name: '« Ngự Phong Dẫn Lộ Giả »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_arena')} Di Chuyển Voice • +4% Pet`,
    prices: { '7d': 350, '30d': 1100, permanent: 3500 },
  },
  {
    role_id: '1573186028196462613',
    name: '« Chấn Lôi Truyền Âm Giả »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_thunder_hax')} Ưu Tiên Nói Voice • +4% Pet`,
    prices: { '7d': 200, '30d': 650, permanent: 2000 },
  },
  {
    role_id: '1573186032289980416',
    name: '« Tịch Mặc Cấm Ngôn Sư »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_shield_def')} Tắt Mic Voice • +5% Pet`,
    prices: { '7d': 350, '30d': 1100, permanent: 3500 },
  },
  {
    role_id: '1573186036585201726',
    name: '« Tuyệt Thính Hộ Đạo Nhân »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_shield_def')} Tắt Tai Nghe Voice • +5% Pet`,
    prices: { '7d': 350, '30d': 1100, permanent: 3500 },
  },
  {
    role_id: '1573186040716468316',
    name: '« Thiên Diện Dịch Danh Khách »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('title_rename_card')} Tự Đổi Biệt Danh • +5% EXP`,
    prices: { '7d': 180, '30d': 600, permanent: 1800 },
  },
  {
    role_id: '1573186045468614687',
    name: '« Chấp Danh Khắc Ấn Quan »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('title_rename_card')} Quản Lý Biệt Danh • +6% QL`,
    prices: { '7d': 320, '30d': 1000, permanent: 3200 },
  },
  {
    role_id: '1573186049289756712',
    name: '« Tật Phong Bộ Pháp Khách »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_thunder_hax')} Miễn Chờ Chat Chậm • +5% Explorer`,
    prices: { '7d': 150, '30d': 500, permanent: 1500 },
  },
  {
    role_id: '1573186053500833802',
    name: '« Đan Thanh Họa Ảnh Sư »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_sakura')} Nhúng Link & Ảnh/File • +6% Farm`,
    prices: { '7d': 150, '30d': 500, permanent: 1500 },
  },
  {
    role_id: '1573186057778888745',
    name: '« Bách Biến Huyễn Phù Sư »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_sparkle')} Emoji Ngoại Server • +6% EXP`,
    prices: { '7d': 200, '30d': 650, permanent: 2000 },
  },
  {
    role_id: '1573186061860077568',
    name: '« Linh Ấn Triện Khắc Sư »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_realm_star')} Sticker Ngoại Server • +6% Farm`,
    prices: { '7d': 150, '30d': 500, permanent: 1500 },
  },
  {
    role_id: '1573186066134073394',
    name: '« Khai Mạch Lập Đàn Sứ »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_wiki_scroll')} Tạo Thread Công Khai • +5% EXP`,
    prices: { '7d': 120, '30d': 400, permanent: 1200 },
  },
  {
    role_id: '1573186070206742578',
    name: '« Ám Các Thủ Mật Nhân »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_wiki_scroll')} Tạo Thread Kín • +6% Explorer`,
    prices: { '7d': 140, '30d': 450, permanent: 1400 },
  },
  {
    role_id: '1573186074153324608',
    name: '« Định Quyển Trấn Thư Quan »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_pin_sigil')} Ghim Tin Nhắn • +6% QL`,
    prices: { '7d': 220, '30d': 720, permanent: 2200 },
  },
  {
    role_id: '1573186078402158776',
    name: '« Linh Cầm Diễn Tấu Giả »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_medal_role')} Dùng Bảng Âm Thanh • +5% EXP`,
    prices: { '7d': 150, '30d': 500, permanent: 1500 },
  },
  {
    role_id: '1573186082768560198',
    name: '« Vạn Giới Truyền Thanh Sứ »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_medal_role')} Âm Ngoại Server • +6% Daily`,
    prices: { '7d': 180, '30d': 600, permanent: 1800 },
  },
  {
    role_id: '1573186087088554085',
    name: '« Tụ Linh Ngưng Thần Khách »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_level_up')} Tin Nhắn Thoại • +15% EXP`,
    prices: { '7d': 400, '30d': 1200, permanent: 4000 },
  },
  {
    role_id: '1573186091094245416',
    name: '« Chiêu Tài Tiến Bảo Khách »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_linhthach')} Tạo Bình Chọn • +20% Daily • +8% Farm`,
    prices: { '7d': 450, '30d': 1400, permanent: 4500 },
  },
  {
    role_id: '1573186095120908329',
    name: '« Vân Du Huyễn Kính Khách »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_sparkle')} Stream Video HD 1080p • +6% EXP`,
    prices: { '7d': 160, '30d': 520, permanent: 1600 },
  },
  {
    role_id: '1573186099663343747',
    name: '« Lăng Phong Truyền Ngữ Khách »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_crossed_swords')} Gửi Tin Nhắn TTS • +4% Pet`,
    prices: { '7d': 150, '30d': 500, permanent: 1500 },
  },
  {
    role_id: '1573186103664574524',
    name: '« Thiên Nhãn Truy Cổ Sư »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_wiki_scroll')} Đọc Lịch Sử Lưu Trữ • +6% Explorer`,
    prices: { '7d': 180, '30d': 600, permanent: 1800 },
  },
  {
    role_id: '1579208643272777830',
    name: '« Thần Nông Linh Thảo Đồ »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_sprout')} App Ngoại & Voice Msg • +10% Farm`,
    prices: { '7d': 300, '30d': 950, permanent: 3000 },
  },
  {
    role_id: '1579208654614306816',
    name: '« Phố Thị Hành Thương Khách »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${uiEm('ui_coin_gold')} Poll & Thread Mở • +8% QL/Exp`,
    prices: { '7d': 280, '30d': 900, permanent: 2800 },
  },
  {
    role_id: '1579208665762898020',
    name: '« Thiết Huyết Luyện Thể Đồ »',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    perk: `${em('su_crossed_swords')} Voice Msg & Embed Link • +6% Pet`,
    prices: { '7d': 320, '30d': 1000, permanent: 3200 },
  },
];

export const SHOP_ROLE_BY_ID = Object.fromEntries(SHOP_ROLE_PACKAGES.map((r) => [r.role_id, r]));

/**
 * Quyền Discord thực tế (an toàn, 0 bit Admin/Mod) của toàn bộ 65 Role Quyền Năng
 */
export const ROLE_DISCORD_PERMS_BY_ID = {
  // 5 Chí Tôn
  '1579208334693634285': FULL_VIP_PERMS_LABEL,
  '1579208347947765840': FULL_VIP_PERMS_LABEL,
  '1579208367602270432': FULL_VIP_PERMS_LABEL,
  '1579208384438079689': FULL_VIP_PERMS_LABEL,
  '1579208396522135797': FULL_VIP_PERMS_LABEL,
  // 8 Thần Thoại
  '1573185998857183253': FULL_VIP_PERMS_LABEL,
  '1573186003101941830': 'Full Voice (Move/Mute/Deafen/Ưu tiên/Stream HD/Soundboard & Âm ngoại/Tin nhắn thoại), Full Chat/Thread (Ghim, Miễn Slowmode, Tạo bình chọn, Quản lý/Tạo Thread công khai & kín, Quản lý biệt danh, TTS, Ảnh/Link, Emoji & Sticker ngoại, Đọc lịch sử)',
  '1573186007262695644': 'Voice (Move/Mute/Deafen/Ưu tiên/Stream HD), Chat/Thread (Ghim, Miễn Slowmode, Quản lý/Tạo Thread công khai & kín, Quản lý biệt danh, Ảnh/Link, Emoji & Sticker ngoại)',
  '1573186011478102096': 'Voice (Move/Ưu tiên/Stream HD), Chat/Thread (Tạo bình chọn, Ghim, Miễn Slowmode, Tạo Thread công khai & kín, Quản lý biệt danh, Ảnh/Link, Emoji & Sticker ngoại)',
  '1573186015785521265': 'Voice (Move/Mute/Stream HD/Soundboard & Âm ngoại), Chat/Thread (Ghim, Miễn Slowmode, Tạo Thread công khai & kín, Đổi biệt danh, Ảnh/Link, Emoji & Sticker ngoại)',
  '1579208407133716674': 'Voice (Move/Mute/Deafen/Ưu tiên/Stream HD), Chat (Miễn Slowmode, Ghim, Tạo bình chọn, Dùng App ngoại, Ảnh/Link, Emoji & Sticker ngoại)',
  '1579208423827046582': 'Voice (Ưu tiên/Stream HD/Soundboard & Âm ngoại/Tin nhắn thoại), Chat/Thread (Ghim, Miễn Slowmode, Quản lý Thread, Tạo bình chọn, Ảnh/Link, Emoji & Sticker ngoại)',
  '1579208436309303366': 'Voice (Move/Mute/Ưu tiên/Stream HD), Chat/Thread (Dùng App ngoại, Quản lý biệt danh, Quản lý Thread, Ghim, Miễn Slowmode, Tạo bình chọn, Đọc lịch sử)',
  // 12 Tiên Phẩm
  '1573577799539892314': 'Di Chuyển & Tắt Mic Voice (Move/Mute), Ưu Tiên Nói, Miễn Slowmode, Tin Nhắn Thoại',
  '1573577805286080523': 'Đổi & Quản Lý Biệt Danh, Ghim Tin Nhắn, Tạo & Quản Lý Thread Kín, Đọc Lịch Sử',
  '1573577808867762186': 'Nhúng Link & Gửi Ảnh/File, Emoji & Sticker Ngoại, Tạo Bình Chọn, Dùng App Ngoại',
  '1573577811786993756': 'Stream Video HD, Ưu Tiên Nói Voice, Ghim Tin Nhắn, Miễn Slowmode, Tạo Bình Chọn',
  '1573577814437789797': 'Stream HD, Soundboard & Âm Ngoại, Tin Nhắn Thoại, Ảnh/Link, Emoji & Sticker Ngoại',
  '1573577816690401401': 'Di Chuyển/Tắt Mic/Tắt Tai Nghe Voice (Move/Mute/Deafen), Ghim Tin Nhắn, Tạo Thread Công Khai',
  '1579208448602677419': 'Ảnh/Link, Emoji & Sticker Ngoại, Tạo Thread Công Khai, Tạo Bình Chọn, Miễn Slowmode',
  '1579208466482864228': 'Tạo & Quản Lý Thread Kín, Đọc Lịch Sử, Ghim Tin Nhắn, Quản Lý Biệt Danh, Tin Nhắn Thoại',
  '1579208476398190624': 'Stream HD, Ưu Tiên Nói, Soundboard & Âm Ngoại, Tin Nhắn Thoại, Dùng App Ngoại, Emoji Ngoại',
  '1579208491770454036': 'Di Chuyển & Ưu Tiên Nói Voice, Miễn Slowmode, Ảnh/Link, Emoji & Sticker Ngoại',
  '1579208507356348476': 'Ghim Tin Nhắn, Tạo Bình Chọn, Tạo Thread Công Khai, Dùng App Ngoại, Đổi Biệt Danh, Ảnh/Link',
  '1579208518148427826': 'Di Chuyển Voice, Stream HD, Miễn Slowmode, Ghim Tin Nhắn, Tạo Thread Kín, Đọc Lịch Sử',
  // 16 Linh Phẩm
  '1573577773279219763': 'Ghim Tin Nhắn (Pin), Miễn Chờ Chat Chậm (Bypass Slowmode)',
  '1573577776454434899': 'Tự Đổi Biệt Danh, Dùng Emoji & Sticker Ngoại Server',
  '1573577779621138542': 'Di Chuyển Thành Viên Voice (Move), Ưu Tiên Nói Voice',
  '1573577782380728410': 'Stream Video HD, Dùng Soundboard & Âm Thanh Ngoại Server',
  '1573577786218651688': 'Tạo Thread Công Khai & Kín, Đọc Lịch Sử Kênh Lưu Trữ',
  '1573577788965781504': 'Emoji Ngoại Server, Ảnh/Link (Embed/Attach), Tạo Bình Chọn (Poll)',
  '1573577794091225108': 'Nhúng Link & Gửi Ảnh/File, Miễn Chờ Chat Chậm (Bypass Slowmode)',
  '1573577796742152314': 'Ưu Tiên Nói Voice, Soundboard & Âm Ngoại Server, Tin Nhắn Thoại',
  '1579208527082295307': 'Ảnh/Link (Embed/Attach), Emoji Ngoại Server, Tạo Thread Công Khai',
  '1579208544857755698': 'Miễn Slowmode, Đọc Lịch Sử Lưu Trữ, Tạo Thread Kín',
  '1579208560011903006': 'Tạo Bình Chọn (Poll), Ghim Tin Nhắn (Pin), Gửi Tin Nhắn Giọng Nói TTS',
  '1579208574805090355': 'Stream Video HD, Ảnh/Link (Embed/Attach), Dùng App Ngoại',
  '1579208592144207922': 'Tắt Mic Voice (Mute), Ưu Tiên Nói Voice, Tin Nhắn Thoại',
  '1579208601409556660': 'Tự Đổi Biệt Danh, Emoji Ngoại, Tạo Thread Công Khai, Tạo Bình Chọn',
  '1579208617553559623': 'Sticker & Emoji Ngoại Server, Miễn Chờ Chat Chậm (Bypass Slowmode)',
  '1579208630522089522': 'Tắt Tai Nghe Voice (Deafen), Ưu Tiên Nói Voice, Đọc Lịch Sử Lưu Trữ',
  // 24 Phàm Phẩm
  '1573186019858317422': 'Ưu Tiên Nói Voice, Dùng Soundboard & Âm Thanh Ngoại Server',
  '1573186024048173076': 'Di Chuyển Thành Viên Voice (Move)',
  '1573186028196462613': 'Ưu Tiên Nói Voice (Priority Speaker)',
  '1573186032289980416': 'Tắt Mic Thành Viên Voice (Mute Members)',
  '1573186036585201726': 'Tắt Tai Nghe Thành Viên Voice (Deafen Members)',
  '1573186040716468316': 'Tự Đổi Biệt Danh (Change Nickname)',
  '1573186045468614687': 'Tự Đổi & Quản Lý Biệt Danh Khác (Manage Nicknames)',
  '1573186049289756712': 'Miễn Chờ Chat Chậm (Bypass Slowmode)',
  '1573186053500833802': 'Nhúng Link & Gửi Ảnh/File (Embed Links, Attach Files)',
  '1573186057778888745': 'Thả Biểu Cảm & Dùng Emoji Ngoại Server',
  '1573186061860077568': 'Dùng Sticker Ngoại Server',
  '1573186066134073394': 'Tạo & Nhắn Trong Thread Công Khai',
  '1573186070206742578': 'Tạo & Nhắn Trong Thread Kín',
  '1573186074153324608': 'Ghim Tin Nhắn (Pin Messages)',
  '1573186078402158776': 'Dùng Bảng Âm Thanh (Soundboard)',
  '1573186082768560198': 'Dùng Soundboard & Âm Thanh Ngoại Server',
  '1573186087088554085': 'Gửi Tin Nhắn Thoại (Voice Messages)',
  '1573186091094245416': 'Tạo Bình Chọn (Send Polls)',
  '1573186095120908329': 'Phát Trực Tiếp Video HD 1080p (Stream)',
  '1573186099663343747': 'Gửi Tin Nhắn Giọng Nói TTS (Send TTS)',
  '1573186103664574524': 'Xem Kênh & Đọc Lịch Sử Kênh Lưu Trữ',
  '1579208643272777830': 'Dùng App Ngoại (External Apps), Gửi Tin Nhắn Thoại (Voice Messages)',
  '1579208654614306816': 'Tạo Bình Chọn (Send Polls), Tạo & Nhắn Trong Thread Công Khai',
  '1579208665762898020': 'Gửi Tin Nhắn Thoại (Voice Messages), Nhúng Liên Kết (Embed Links)',
};

/**
 * 65 cặp màu Gradient Discord phân tầng không đụng độ toàn server
 */
export const ROLE_COLOR_PALETTE_BY_ID = {
  // 5 Chí Tôn (hoist: true)
  '1579208334693634285': { primary: '#FF1744', secondary: '#FFE57F', hoist: true },
  '1579208347947765840': { primary: '#00F5D4', secondary: '#FF2CF7', hoist: true },
  '1579208367602270432': { primary: '#FFB700', secondary: '#FF3D00', hoist: true },
  '1579208384438079689': { primary: '#7C4DFF', secondary: '#18FFFF', hoist: true },
  '1579208396522135797': { primary: '#00E676', secondary: '#FFD54F', hoist: true },
  // 8 Thần Thoại (hoist: true)
  '1573185998857183253': { primary: '#FF2A85', secondary: '#FFE066', hoist: true },
  '1573186003101941830': { primary: '#06D6A0', secondary: '#9B5DE5', hoist: true },
  '1573186007262695644': { primary: '#FFD166', secondary: '#E63946', hoist: true },
  '1573186011478102096': { primary: '#FFF3B0', secondary: '#00BBF9', hoist: true },
  '1573186015785521265': { primary: '#FF006E', secondary: '#8338EC', hoist: true },
  '1579208407133716674': { primary: '#FF477E', secondary: '#4CC9F0', hoist: true },
  '1579208423827046582': { primary: '#52B788', secondary: '#F7B801', hoist: true },
  '1579208436309303366': { primary: '#C77DFF', secondary: '#FF9E00', hoist: true },
  // 12 Tiên Phẩm (hoist: false)
  '1573577799539892314': { primary: '#00E5FF', secondary: '#7C3AED', hoist: false },
  '1573577805286080523': { primary: '#2563EB', secondary: '#EC4899', hoist: false },
  '1573577808867762186': { primary: '#FFD700', secondary: '#FF4D6D', hoist: false },
  '1573577811786993756': { primary: '#FF2E4C', secondary: '#FFB703', hoist: false },
  '1573577814437789797': { primary: '#FF5CA8', secondary: '#38BDF8', hoist: false },
  '1573577816690401401': { primary: '#9333EA', secondary: '#14B8A6', hoist: false },
  '1579208448602677419': { primary: '#2EC4B6', secondary: '#CBF3F0', hoist: false },
  '1579208466482864228': { primary: '#7209B7', secondary: '#F72585', hoist: false },
  '1579208476398190624': { primary: '#4361EE', secondary: '#4CC9F0', hoist: false },
  '1579208491770454036': { primary: '#D90429', secondary: '#EF8354', hoist: false },
  '1579208507356348476': { primary: '#F48C06', secondary: '#FFBA08', hoist: false },
  '1579208518148427826': { primary: '#00B4D8', secondary: '#90E0EF', hoist: false },
  // 16 Linh Phẩm (hoist: false)
  '1573577773279219763': { primary: '#4EA8DE', secondary: '#72EFDD', hoist: false },
  '1573577776454434899': { primary: '#9D7FEA', secondary: '#C3B1F7', hoist: false },
  '1573577779621138542': { primary: '#5390D9', secondary: '#80FFDB', hoist: false },
  '1573577782380728410': { primary: '#38A3A5', secondary: '#80ED99', hoist: false },
  '1573577786218651688': { primary: '#6C63FF', secondary: '#9FA8DA', hoist: false },
  '1573577788965781504': { primary: '#E9A820', secondary: '#F6D365', hoist: false },
  '1573577794091225108': { primary: '#E06C88', secondary: '#F4A2B8', hoist: false },
  '1573577796742152314': { primary: '#2FA88A', secondary: '#6EE7B7', hoist: false },
  '1579208527082295307': { primary: '#4D9078', secondary: '#7BC9A6', hoist: false },
  '1579208544857755698': { primary: '#5C7AEA', secondary: '#9BA9FF', hoist: false },
  '1579208560011903006': { primary: '#8E6CEF', secondary: '#B89CFF', hoist: false },
  '1579208574805090355': { primary: '#3A86FF', secondary: '#7CC6FE', hoist: false },
  '1579208592144207922': { primary: '#5E60CE', secondary: '#8E94F2', hoist: false },
  '1579208601409556660': { primary: '#D49B35', secondary: '#F2C572', hoist: false },
  '1579208617553559623': { primary: '#43AA8B', secondary: '#90BE6D', hoist: false },
  '1579208630522089522': { primary: '#487EB0', secondary: '#7FAFD9', hoist: false },
  // 24 Phàm Phẩm (hoist: false)
  '1573186019858317422': { primary: '#6C8594', secondary: '#88A0AE', hoist: false },
  '1573186024048173076': { primary: '#6E8898', secondary: '#8AA3B2', hoist: false },
  '1573186028196462613': { primary: '#708B9C', secondary: '#8CA6B6', hoist: false },
  '1573186032289980416': { primary: '#6A8290', secondary: '#869EAC', hoist: false },
  '1573186036585201726': { primary: '#687F8C', secondary: '#849AA7', hoist: false },
  '1573186040716468316': { primary: '#738699', secondary: '#8F9FB2', hoist: false },
  '1573186045468614687': { primary: '#75899D', secondary: '#91A3B6', hoist: false },
  '1573186049289756712': { primary: '#6B8A8E', secondary: '#87A5A9', hoist: false },
  '1573186053500833802': { primary: '#6D8D91', secondary: '#89A8AC', hoist: false },
  '1573186057778888745': { primary: '#6F9094', secondary: '#8BABAF', hoist: false },
  '1573186061860077568': { primary: '#719297', secondary: '#8DAEB2', hoist: false },
  '1573186066134073394': { primary: '#698B86', secondary: '#85A6A1', hoist: false },
  '1573186070206742578': { primary: '#6B8E89', secondary: '#87A9A4', hoist: false },
  '1573186074153324608': { primary: '#768396', secondary: '#929EB0', hoist: false },
  '1573186078402158776': { primary: '#78869A', secondary: '#94A1B4', hoist: false },
  '1573186082768560198': { primary: '#7A899E', secondary: '#96A4B8', hoist: false },
  '1573186087088554085': { primary: '#678F82', secondary: '#83AA9D', hoist: false },
  '1573186091094245416': { primary: '#7E8B78', secondary: '#99A693', hoist: false },
  '1573186095120908329': { primary: '#6E839B', secondary: '#8A9EB5', hoist: false },
  '1573186099663343747': { primary: '#728093', secondary: '#8E9BAE', hoist: false },
  '1573186103664574524': { primary: '#748497', secondary: '#909FB1', hoist: false },
  '1579208643272777830': { primary: '#658C7E', secondary: '#81A799', hoist: false },
  '1579208654614306816': { primary: '#7B887C', secondary: '#96A397', hoist: false },
  '1579208665762898020': { primary: '#79818E', secondary: '#959CA8', hoist: false },
};

/**
 * 65/65 Cấu hình Buff thực chiến Ver 2.4 (0 role 0% buff)
 * - Roles ghi "/quanli & /explorer" đặt cả quanliLtPct và explorerLtPct
 * - Roles chỉ ghi "/quanli" chỉ đặt quanliLtPct; chỉ ghi "/explorer" chỉ đặt explorerLtPct
 */
export const ROLE_BUFF_CONFIG = {
  // 5 Chí Tôn (supreme)
  '1579208334693634285': { expPct: 100, dailyLtPct: 100, farmLtPct: 35, quanliLtPct: 30, explorerLtPct: 30, petPowerPct: 40 },
  '1579208347947765840': { expPct: 120, petPowerPct: 42, quanliLtPct: 25, explorerLtPct: 25, gachaDiscountPct: 15 },
  '1579208367602270432': { dailyLtPct: 180, farmLtPct: 50, quanliLtPct: 45, explorerLtPct: 45, shopDiscountPct: 20, gachaDiscountPct: 15 },
  '1579208384438079689': { expPct: 85, dailyLtPct: 80, petPowerPct: 42, quanliLtPct: 40, explorerLtPct: 40 },
  '1579208396522135797': { expPct: 95, dailyLtPct: 90, farmLtPct: 50, quanliLtPct: 35, explorerLtPct: 35, petPowerPct: 35 },
  // 8 Thần Thoại (mythic)
  '1573185998857183253': { expPct: 75, dailyLtPct: 75, farmLtPct: 25, petPowerPct: 28 },
  '1573186003101941830': { expPct: 65, dailyLtPct: 65, quanliLtPct: 25, explorerLtPct: 25, petPowerPct: 24 },
  '1573186007262695644': { expPct: 55, dailyLtPct: 55, petPowerPct: 30 },
  '1573186011478102096': { dailyLtPct: 150, farmLtPct: 35, quanliLtPct: 25, shopDiscountPct: 15 },
  '1573186015785521265': { expPct: 85, petPowerPct: 25, explorerLtPct: 20 },
  '1579208407133716674': { expPct: 60, petPowerPct: 30, quanliLtPct: 28, explorerLtPct: 28 },
  '1579208423827046582': { expPct: 50, dailyLtPct: 60, farmLtPct: 35, gachaDiscountPct: 12 },
  '1579208436309303366': { expPct: 70, quanliLtPct: 32, explorerLtPct: 32, petPowerPct: 22, shopDiscountPct: 12 },
  // 12 Tiên Phẩm (epic)
  '1573577799539892314': { expPct: 24, petPowerPct: 14 },
  '1573577805286080523': { dailyLtPct: 25, quanliLtPct: 20, explorerLtPct: 20 },
  '1573577808867762186': { dailyLtPct: 35, farmLtPct: 22, shopDiscountPct: 10, gachaDiscountPct: 10 },
  '1573577811786993756': { expPct: 22, petPowerPct: 20 },
  '1573577814437789797': { expPct: 28, petPowerPct: 15 },
  '1573577816690401401': { expPct: 28, quanliLtPct: 16, explorerLtPct: 16 },
  '1579208448602677419': { farmLtPct: 24, dailyLtPct: 20, expPct: 15 },
  '1579208466482864228': { quanliLtPct: 22, explorerLtPct: 22, petPowerPct: 16 },
  '1579208476398190624': { expPct: 26, farmLtPct: 18 },
  '1579208491770454036': { petPowerPct: 20, quanliLtPct: 18, explorerLtPct: 18 },
  '1579208507356348476': { quanliLtPct: 22, explorerLtPct: 22, farmLtPct: 20, shopDiscountPct: 8 },
  '1579208518148427826': { expPct: 24, petPowerPct: 16, gachaDiscountPct: 8 },
  // 16 Linh Phẩm (rare)
  '1573577773279219763': { expPct: 10, petPowerPct: 8 },
  '1573577776454434899': { expPct: 14, farmLtPct: 10 },
  '1573577779621138542': { petPowerPct: 10, explorerLtPct: 10 },
  '1573577782380728410': { dailyLtPct: 15, farmLtPct: 12 },
  '1573577786218651688': { expPct: 15, quanliLtPct: 10 },
  '1573577788965781504': { dailyLtPct: 25, farmLtPct: 14, shopDiscountPct: 5 },
  '1573577794091225108': { petPowerPct: 12, expPct: 8 },
  '1573577796742152314': { expPct: 15, dailyLtPct: 10 },
  '1579208527082295307': { farmLtPct: 15, dailyLtPct: 10 },
  '1579208544857755698': { quanliLtPct: 14, explorerLtPct: 14, petPowerPct: 8 },
  '1579208560011903006': { expPct: 12, quanliLtPct: 12 },
  '1579208574805090355': { expPct: 14, explorerLtPct: 10 },
  '1579208592144207922': { petPowerPct: 11, dailyLtPct: 10 },
  '1579208601409556660': { quanliLtPct: 14, explorerLtPct: 14, gachaDiscountPct: 5 },
  '1579208617553559623': { farmLtPct: 15, expPct: 10 },
  '1579208630522089522': { petPowerPct: 12, farmLtPct: 10 },
  // 24 Phàm Phẩm (common)
  '1573186019858317422': { expPct: 6 },
  '1573186024048173076': { petPowerPct: 4 },
  '1573186028196462613': { petPowerPct: 4 },
  '1573186032289980416': { petPowerPct: 5 },
  '1573186036585201726': { petPowerPct: 5 },
  '1573186040716468316': { expPct: 5 },
  '1573186045468614687': { quanliLtPct: 6 },
  '1573186049289756712': { explorerLtPct: 5 },
  '1573186053500833802': { farmLtPct: 6 },
  '1573186057778888745': { expPct: 6 },
  '1573186061860077568': { farmLtPct: 6 },
  '1573186066134073394': { expPct: 5 },
  '1573186070206742578': { explorerLtPct: 6 },
  '1573186074153324608': { quanliLtPct: 6 },
  '1573186078402158776': { expPct: 5 },
  '1573186082768560198': { dailyLtPct: 6 },
  '1573186087088554085': { expPct: 15 },
  '1573186091094245416': { dailyLtPct: 20, farmLtPct: 8 },
  '1573186095120908329': { expPct: 6 },
  '1573186099663343747': { petPowerPct: 4 },
  '1573186103664574524': { explorerLtPct: 6 },
  '1579208643272777830': { farmLtPct: 10 },
  '1579208654614306816': { quanliLtPct: 8, explorerLtPct: 8 },
  '1579208665762898020': { petPowerPct: 6 },
};

export const GACHA_ROLE_CATALOG = [
  ...SHOP_ROLE_PACKAGES,
  ...MULTI_PERK_ROLES,
  ...SUPREME_ROLES,
  ...CHITON_ROLES,
].map((r) => ({
  ...r,
  slug: ROLE_SLUG_BY_ID[r.role_id] || '',
  color_palette: ROLE_COLOR_PALETTE_BY_ID[r.role_id] || null,
  discord_perms: ROLE_DISCORD_PERMS_BY_ID[r.role_id] || 'Quyền hạn Role theo cấu hình server',
  tier_icon: roleTierEmoji(r.rarity_key),
  tier_emoji_key: roleTierEmojiKey(r.rarity_key),
}));

export const ROLE_BY_ID = Object.fromEntries(GACHA_ROLE_CATALOG.map((r) => [r.role_id, r]));
