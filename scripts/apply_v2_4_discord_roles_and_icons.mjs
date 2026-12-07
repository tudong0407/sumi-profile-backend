/**
 * scripts/apply_v2_4_discord_roles_and_icons.mjs
 * SuMi Ver 2.4 — Provision 25 New Discord Roles, Patch 65 Tiered Names/Safe Perms/Non-Colliding Gradients,
 * Reorder Contiguously Below Role Quyền Năng Divider, Sync Supabase user_roles.role_name,
 * and Apply 65 Role Icons + App Emojis (--apply-icons <dir>).
 *
 * Usage:
 *   node scripts/apply_v2_4_discord_roles_and_icons.mjs                 (default: --dry-run)
 *   node scripts/apply_v2_4_discord_roles_and_icons.mjs --dry-run
 *   node scripts/apply_v2_4_discord_roles_and_icons.mjs --provision-roles
 *   node scripts/apply_v2_4_discord_roles_and_icons.mjs --apply-icons <dir> [--force]
 */

import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';

globalThis.WebSocket = WebSocket;

const BOT_ID = '916469360401453067';
const GUILD_ID = '1026096141273661450';
const DIVIDER_TOP_ID = '1573185994692239460'; // ✦ ──────・ 𓆩 Role Quyền Năng 𓆪 ・────── ✦
const DIVIDER_COLOR_ID = '1473298013542813777'; // ✦ ──────・ 🫧 Color Roles🫧 ・──── ✦
const HUYEN_THIEN_ID = '1027173664069795921'; // « Huyền Thiên Hồ Sứ »
const AUTOMOD_EXEMPT_IDS = new Set([
  '1487172968105640069',
  '1468649836856344689',
  '1519354498412314785',
  '1521913861660344320',
  '1027173664069795921',
  '1477314328104276170', // Columbina
]);

const BACKUP_PATH =
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\discord_roles_backup_before_v2_4.json';
const MANIFEST_PATH = path.resolve('scripts/v2_4_provisioned_roles.json');
const CUSTOM_EMOJIS_PATH = path.resolve('src/config/custom_emojis.json');
const ROLE_ASSETS_DIR = path.resolve('assets/roles');

const MUTATION_PACE_MS = 1100;
const FETCH_TIMEOUT_MS = 20000;
const EVAL_TIMEOUT_MS = 22000;
const MAX_RETRIES = 2;

export const PERM_BITS = {
  ADD_REACTIONS: 6n,
  PRIORITY_SPEAKER: 8n,
  STREAM: 9n,
  VIEW_CHANNEL: 10n,
  SEND_TTS_MESSAGES: 12n,
  EMBED_LINKS: 14n,
  ATTACH_FILES: 15n,
  READ_MESSAGE_HISTORY: 16n,
  USE_EXTERNAL_EMOJIS: 18n,
  CONNECT: 20n,
  SPEAK: 21n,
  MUTE_MEMBERS: 22n,
  DEAFEN_MEMBERS: 23n,
  MOVE_MEMBERS: 24n,
  USE_VAD: 25n,
  CHANGE_NICKNAME: 26n,
  MANAGE_NICKNAMES: 27n,
  MANAGE_THREADS: 34n,
  CREATE_PUBLIC_THREADS: 35n,
  CREATE_PRIVATE_THREADS: 36n,
  USE_EXTERNAL_STICKERS: 37n,
  SEND_MESSAGES_IN_THREADS: 38n,
  USE_SOUNDBOARD: 42n,
  USE_EXTERNAL_SOUNDS: 45n,
  SEND_VOICE_MESSAGES: 46n,
  SEND_POLLS: 49n,
  USE_EXTERNAL_APPS: 50n,
  PIN_MESSAGES: 51n,
  BYPASS_SLOWMODE: 52n,
};

export const FORBIDDEN_BITS = {
  KICK_MEMBERS: 1n,
  BAN_MEMBERS: 2n,
  ADMINISTRATOR: 3n,
  MANAGE_CHANNELS: 4n,
  MANAGE_GUILD: 5n,
  MANAGE_MESSAGES: 13n,
  MENTION_EVERYONE: 17n,
  MANAGE_ROLES: 28n,
  MANAGE_WEBHOOKS: 29n,
  MODERATE_MEMBERS: 40n,
};

export const FORBIDDEN_MASK = Object.values(FORBIDDEN_BITS).reduce((acc, b) => acc | (1n << b), 0n);

const PERM_MACROS = {
  Move: ['MOVE_MEMBERS'],
  Mute: ['MUTE_MEMBERS'],
  Deafen: ['DEAFEN_MEMBERS'],
  Prio: ['PRIORITY_SPEAKER'],
  Stream: ['STREAM'],
  SB: ['CONNECT', 'SPEAK', 'USE_VAD', 'USE_SOUNDBOARD'],
  ExtSB: ['CONNECT', 'SPEAK', 'USE_VAD', 'USE_SOUNDBOARD', 'USE_EXTERNAL_SOUNDS'],
  VMsg: ['SEND_VOICE_MESSAGES'],
  Slow: ['BYPASS_SLOWMODE'],
  Pin: ['PIN_MESSAGES'],
  Poll: ['SEND_POLLS'],
  ExtApp: ['USE_EXTERNAL_APPS'],
  TTS: ['SEND_TTS_MESSAGES'],
  Nick: ['CHANGE_NICKNAME'],
  ManNick: ['CHANGE_NICKNAME', 'MANAGE_NICKNAMES'],
  PubTh: ['CREATE_PUBLIC_THREADS', 'SEND_MESSAGES_IN_THREADS'],
  PrivTh: ['CREATE_PRIVATE_THREADS', 'SEND_MESSAGES_IN_THREADS'],
  ManTh: ['MANAGE_THREADS', 'CREATE_PUBLIC_THREADS', 'CREATE_PRIVATE_THREADS', 'SEND_MESSAGES_IN_THREADS'],
  Media: ['EMBED_LINKS', 'ATTACH_FILES'],
  Embed: ['EMBED_LINKS'],
  Emo: ['ADD_REACTIONS', 'USE_EXTERNAL_EMOJIS'],
  Stick: ['USE_EXTERNAL_STICKERS'],
  Hist: ['VIEW_CHANNEL', 'READ_MESSAGE_HISTORY'],
};

const FULL_VIP_TOKENS = [
  'Move', 'Mute', 'Deafen', 'Prio', 'Stream', 'SB', 'ExtSB', 'VMsg',
  'Pin', 'Slow', 'Poll', 'ExtApp', 'PubTh', 'PrivTh', 'ManTh', 'ManNick', 'TTS', 'Media', 'Emo', 'Stick', 'Hist',
];
const FULL_VIP_NO_EXTAPP_TOKENS = FULL_VIP_TOKENS.filter((t) => t !== 'ExtApp');

const FULL_VIP_LABEL =
  'Full Voice (Move/Mute/Deafen/Ưu tiên/Stream HD/Soundboard & Âm ngoại/Tin nhắn thoại), Full Chat/Thread (Ghim, Miễn Slowmode, Tạo bình chọn, Dùng App ngoại, Quản lý/Tạo Thread công khai & kín, Quản lý biệt danh, TTS, Ảnh/Link, Emoji & Sticker ngoại, Đọc lịch sử)';

function computePermMask(tokens, bitMap = PERM_BITS) {
  let mask = 0n;
  for (const tok of tokens) {
    const bitNames = PERM_MACROS[tok];
    if (!bitNames) throw new Error(`Unknown perm token: ${tok}`);
    for (const bn of bitNames) {
      if (!(bn in bitMap)) throw new Error(`Unknown perm bit name: ${bn}`);
      mask |= 1n << bitMap[bn];
    }
  }
  return mask;
}

function hexToInt(hex) {
  const clean = String(hex || '').replace(/^#/, '').trim();
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) throw new Error(`Invalid hex color: ${hex}`);
  return parseInt(clean, 16);
}

function intToHex(n) {
  if (n === null || n === undefined) return null;
  return '#' + Number(n).toString(16).padStart(6, '0').toUpperCase();
}

function decodeBitNumbers(permStr) {
  const n = BigInt(permStr || '0');
  const out = [];
  for (let b = 0n; b < 64n; b++) {
    if ((n >> b) & 1n) out.push(Number(b));
  }
  return out;
}

// 65 Ver 2.4 Role Specs in exact descending hierarchy order (#01..#65)
export const V24_ROLE_SPECS = [
  // ================= A. 5 CHÍ TÔN (supreme, hoist: true) =================
  { index: 1, key: 'v24_role_supreme_1', legacy_role_id: null, slug: 'role_icon_01_hong_mong_chi_ton', name: '« Hồng Mông Chí Tôn Đế Chủ »', rarity: 'Chí Tôn', rarity_key: 'supreme', hoist: true, primary_hex: '#FF1744', secondary_hex: '#FFE57F', perm_tokens: FULL_VIP_TOKENS, discord_perms_label: FULL_VIP_LABEL },
  { index: 2, key: 'v24_role_supreme_2', legacy_role_id: null, slug: 'role_icon_02_thai_so_van_phap', name: '« Thái Sơ Vạn Pháp Thần Hoàng »', rarity: 'Chí Tôn', rarity_key: 'supreme', hoist: true, primary_hex: '#00F5D4', secondary_hex: '#FF2CF7', perm_tokens: FULL_VIP_TOKENS, discord_perms_label: FULL_VIP_LABEL },
  { index: 3, key: 'v24_role_supreme_3', legacy_role_id: null, slug: 'role_icon_03_chu_thien_tai_van', name: '« Chư Thiên Tài Vận Đạo Tổ »', rarity: 'Chí Tôn', rarity_key: 'supreme', hoist: true, primary_hex: '#FFB700', secondary_hex: '#FF3D00', perm_tokens: FULL_VIP_TOKENS, discord_perms_label: FULL_VIP_LABEL },
  { index: 4, key: 'v24_role_supreme_4', legacy_role_id: null, slug: 'role_icon_04_vinh_hang_tinh_khong', name: '« Vĩnh Hằng Tinh Không Chúa Tể »', rarity: 'Chí Tôn', rarity_key: 'supreme', hoist: true, primary_hex: '#7C4DFF', secondary_hex: '#18FFFF', perm_tokens: FULL_VIP_TOKENS, discord_perms_label: FULL_VIP_LABEL },
  { index: 5, key: 'v24_role_supreme_5', legacy_role_id: null, slug: 'role_icon_05_cuu_thien_than_nong', name: '« Cửu Thiên Thần Nông Thánh Đế »', rarity: 'Chí Tôn', rarity_key: 'supreme', hoist: true, primary_hex: '#00E676', secondary_hex: '#FFD54F', perm_tokens: FULL_VIP_TOKENS, discord_perms_label: FULL_VIP_LABEL },

  // ================= B. 8 THẦN THOẠI (mythic, hoist: true) =================
  { index: 6, key: '1573185998857183253', legacy_role_id: '1573185998857183253', slug: 'role_icon_06_cuu_vi_thien_ho', name: '« Cửu Vĩ Thiên Hồ Thần Chủ »', rarity: 'Thần Thoại', rarity_key: 'mythic', hoist: true, primary_hex: '#FF2A85', secondary_hex: '#FFE066', perm_tokens: FULL_VIP_TOKENS, discord_perms_label: FULL_VIP_LABEL },
  { index: 7, key: '1573186003101941830', legacy_role_id: '1573186003101941830', slug: 'role_icon_07_vo_thuong_thien_cac', name: '« Vô Thượng Thiên Các Đế Quân »', rarity: 'Thần Thoại', rarity_key: 'mythic', hoist: true, primary_hex: '#06D6A0', secondary_hex: '#9B5DE5', perm_tokens: FULL_VIP_NO_EXTAPP_TOKENS, discord_perms_label: 'Full Voice (Move/Mute/Deafen/Ưu tiên/Stream HD/Soundboard & Âm ngoại/Tin nhắn thoại), Full Chat/Thread (Ghim, Miễn Slowmode, Tạo bình chọn, Quản lý/Tạo Thread công khai & kín, Quản lý biệt danh, TTS, Ảnh/Link, Emoji & Sticker ngoại, Đọc lịch sử)' },
  { index: 8, key: '1573186007262695644', legacy_role_id: '1573186007262695644', slug: 'role_icon_08_van_co_bat_diet', name: '« Vạn Cổ Bất Diệt Thần Vương »', rarity: 'Thần Thoại', rarity_key: 'mythic', hoist: true, primary_hex: '#FFD166', secondary_hex: '#E63946', perm_tokens: ['Move', 'Mute', 'Deafen', 'Prio', 'Stream', 'Pin', 'Slow', 'ManTh', 'ManNick', 'Media', 'Emo', 'Stick'], discord_perms_label: 'Voice (Move/Mute/Deafen/Ưu tiên/Stream HD), Chat/Thread (Ghim, Miễn Slowmode, Quản lý/Tạo Thread công khai & kín, Quản lý biệt danh, Ảnh/Link, Emoji & Sticker ngoại)' },
  { index: 9, key: '1573186011478102096', legacy_role_id: '1573186011478102096', slug: 'role_icon_09_hon_nguyen_kim_khuyet', name: '« Hỗn Nguyên Kim Khuyết Đạo Quân »', rarity: 'Thần Thoại', rarity_key: 'mythic', hoist: true, primary_hex: '#FFF3B0', secondary_hex: '#00BBF9', perm_tokens: ['Move', 'Prio', 'Stream', 'Poll', 'Pin', 'Slow', 'PubTh', 'PrivTh', 'ManNick', 'Media', 'Emo', 'Stick'], discord_perms_label: 'Voice (Move/Ưu tiên/Stream HD), Chat/Thread (Tạo bình chọn, Ghim, Miễn Slowmode, Tạo Thread công khai & kín, Quản lý biệt danh, Ảnh/Link, Emoji & Sticker ngoại)' },
  { index: 10, key: '1573186015785521265', legacy_role_id: '1573186015785521265', slug: 'role_icon_10_huyet_nguyet_yeu_hoang', name: '« Huyết Nguyệt Cửu Vĩ Yêu Hoàng »', rarity: 'Thần Thoại', rarity_key: 'mythic', hoist: true, primary_hex: '#FF006E', secondary_hex: '#8338EC', perm_tokens: ['Move', 'Mute', 'Stream', 'SB', 'ExtSB', 'Pin', 'Slow', 'PubTh', 'PrivTh', 'Nick', 'Media', 'Emo', 'Stick'], discord_perms_label: 'Voice (Move/Mute/Stream HD/Soundboard & Âm ngoại), Chat/Thread (Ghim, Miễn Slowmode, Tạo Thread công khai & kín, Đổi biệt danh, Ảnh/Link, Emoji & Sticker ngoại)' },
  { index: 11, key: 'v24_role_mythic_6', legacy_role_id: null, slug: 'role_icon_11_thai_hu_kiem_de', name: '« Thái Hư Trảm Thiên Kiếm Đế »', rarity: 'Thần Thoại', rarity_key: 'mythic', hoist: true, primary_hex: '#FF477E', secondary_hex: '#4CC9F0', perm_tokens: ['Move', 'Mute', 'Deafen', 'Prio', 'Stream', 'Slow', 'Pin', 'Poll', 'ExtApp', 'Media', 'Emo', 'Stick'], discord_perms_label: 'Voice (Move/Mute/Deafen/Ưu tiên/Stream HD), Chat (Miễn Slowmode, Ghim, Tạo bình chọn, Dùng App ngoại, Ảnh/Link, Emoji & Sticker ngoại)' },
  { index: 12, key: 'v24_role_mythic_7', legacy_role_id: null, slug: 'role_icon_12_van_tuong_linh_dien', name: '« Vạn Tượng Linh Điền Thánh Chủ »', rarity: 'Thần Thoại', rarity_key: 'mythic', hoist: true, primary_hex: '#52B788', secondary_hex: '#F7B801', perm_tokens: ['Prio', 'Stream', 'SB', 'ExtSB', 'VMsg', 'Pin', 'Slow', 'ManTh', 'Poll', 'Media', 'Emo', 'Stick'], discord_perms_label: 'Voice (Ưu tiên/Stream HD/Soundboard & Âm ngoại/Tin nhắn thoại), Chat/Thread (Ghim, Miễn Slowmode, Quản lý Thread, Tạo bình chọn, Ảnh/Link, Emoji & Sticker ngoại)' },
  { index: 13, key: 'v24_role_mythic_8', legacy_role_id: null, slug: 'role_icon_13_tinh_ha_chuong_an', name: '« Tinh Hà Chưởng Ấn Pháp Hoàng »', rarity: 'Thần Thoại', rarity_key: 'mythic', hoist: true, primary_hex: '#C77DFF', secondary_hex: '#FF9E00', perm_tokens: ['Move', 'Mute', 'Prio', 'Stream', 'ExtApp', 'ManNick', 'ManTh', 'Pin', 'Slow', 'Poll', 'Hist'], discord_perms_label: 'Voice (Move/Mute/Ưu tiên/Stream HD), Chat/Thread (Dùng App ngoại, Quản lý biệt danh, Quản lý Thread, Ghim, Miễn Slowmode, Tạo bình chọn, Đọc lịch sử)' },

  // ================= C. 12 TIÊN PHẨM (epic, hoist: false) =================
  { index: 14, key: '1573577799539892314', legacy_role_id: '1573577799539892314', slug: 'role_icon_14_cuu_tieu_loi_dinh', name: '« Cửu Tiêu Lôi Đình Bá Chủ »', rarity: 'Tiên Phẩm', rarity_key: 'epic', hoist: false, primary_hex: '#00E5FF', secondary_hex: '#7C3AED', perm_tokens: ['Move', 'Mute', 'Prio', 'Slow', 'VMsg'], discord_perms_label: 'Di Chuyển & Tắt Mic Voice (Move/Mute), Ưu Tiên Nói, Miễn Slowmode, Tin Nhắn Thoại' },
  { index: 15, key: '1573577805286080523', legacy_role_id: '1573577805286080523', slug: 'role_icon_15_thai_hu_tuyet_anh', name: '« Thái Hư Tuyệt Ảnh Chân Quân »', rarity: 'Tiên Phẩm', rarity_key: 'epic', hoist: false, primary_hex: '#2563EB', secondary_hex: '#EC4899', perm_tokens: ['ManNick', 'Nick', 'Pin', 'PrivTh', 'ManTh', 'Hist'], discord_perms_label: 'Đổi & Quản Lý Biệt Danh, Ghim Tin Nhắn, Tạo & Quản Lý Thread Kín, Đọc Lịch Sử' },
  { index: 16, key: '1573577808867762186', legacy_role_id: '1573577808867762186', slug: 'role_icon_16_thien_kim_van_bao', name: '« Thiên Kim Vạn Bảo Các Chủ »', rarity: 'Tiên Phẩm', rarity_key: 'epic', hoist: false, primary_hex: '#FFD700', secondary_hex: '#FF4D6D', perm_tokens: ['Media', 'Emo', 'Stick', 'Poll', 'ExtApp'], discord_perms_label: 'Nhúng Link & Gửi Ảnh/File, Emoji & Sticker Ngoại, Tạo Bình Chọn, Dùng App Ngoại' },
  { index: 17, key: '1573577811786993756', legacy_role_id: '1573577811786993756', slug: 'role_icon_17_bat_hoang_chien_than', name: '« Bát Hoang Phá Quân Chiến Thần »', rarity: 'Tiên Phẩm', rarity_key: 'epic', hoist: false, primary_hex: '#FF2E4C', secondary_hex: '#FFB703', perm_tokens: ['Stream', 'Prio', 'Pin', 'Slow', 'Poll'], discord_perms_label: 'Stream Video HD, Ưu Tiên Nói Voice, Ghim Tin Nhắn, Miễn Slowmode, Tạo Bình Chọn' },
  { index: 18, key: '1573577814437789797', legacy_role_id: '1573577814437789797', slug: 'role_icon_18_khuynh_the_hong_tran', name: '« Khuynh Thế Hồng Trần Tiên Quân »', rarity: 'Tiên Phẩm', rarity_key: 'epic', hoist: false, primary_hex: '#FF5CA8', secondary_hex: '#38BDF8', perm_tokens: ['Stream', 'SB', 'ExtSB', 'VMsg', 'Emo', 'Stick', 'Media'], discord_perms_label: 'Stream HD, Soundboard & Âm Ngoại, Tin Nhắn Thoại, Ảnh/Link, Emoji & Sticker Ngoại' },
  { index: 19, key: '1573577816690401401', legacy_role_id: '1573577816690401401', slug: 'role_icon_19_tinh_ha_phap_vuong', name: '« Tinh Hà Trấn Giới Pháp Vương »', rarity: 'Tiên Phẩm', rarity_key: 'epic', hoist: false, primary_hex: '#9333EA', secondary_hex: '#14B8A6', perm_tokens: ['Move', 'Mute', 'Deafen', 'Pin', 'PubTh'], discord_perms_label: 'Di Chuyển/Tắt Mic/Tắt Tai Nghe Voice (Move/Mute/Deafen), Ghim Tin Nhắn, Tạo Thread Công Khai' },
  { index: 20, key: 'v24_role_epic_7', legacy_role_id: null, slug: 'role_icon_20_duoc_vuong_than_nong', name: '« Dược Vương Thần Nông Các Chủ »', rarity: 'Tiên Phẩm', rarity_key: 'epic', hoist: false, primary_hex: '#2EC4B6', secondary_hex: '#CBF3F0', perm_tokens: ['Media', 'Emo', 'Stick', 'PubTh', 'Poll', 'Slow'], discord_perms_label: 'Ảnh/Link, Emoji & Sticker Ngoại, Tạo Thread Công Khai, Tạo Bình Chọn, Miễn Slowmode' },
  { index: 21, key: 'v24_role_epic_8', legacy_role_id: null, slug: 'role_icon_21_u_minh_tu_menh', name: '« U Minh Mật Viện Tư Mệnh »', rarity: 'Tiên Phẩm', rarity_key: 'epic', hoist: false, primary_hex: '#7209B7', secondary_hex: '#F72585', perm_tokens: ['PrivTh', 'ManTh', 'Hist', 'Pin', 'ManNick', 'VMsg'], discord_perms_label: 'Tạo & Quản Lý Thread Kín, Đọc Lịch Sử, Ghim Tin Nhắn, Quản Lý Biệt Danh, Tin Nhắn Thoại' },
  { index: 22, key: 'v24_role_epic_9', legacy_role_id: null, slug: 'role_icon_22_thien_am_thanh_su', name: '« Thiên Âm Huyễn Nhạc Thánh Sư »', rarity: 'Tiên Phẩm', rarity_key: 'epic', hoist: false, primary_hex: '#4361EE', secondary_hex: '#4CC9F0', perm_tokens: ['Stream', 'Prio', 'SB', 'ExtSB', 'VMsg', 'ExtApp', 'Emo'], discord_perms_label: 'Stream HD, Ưu Tiên Nói, Soundboard & Âm Ngoại, Tin Nhắn Thoại, Dùng App Ngoại, Emoji Ngoại' },
  { index: 23, key: 'v24_role_epic_10', legacy_role_id: null, slug: 'role_icon_23_huyet_sat_tu_la', name: '« Huyết Sát Tu La Chiến Tướng »', rarity: 'Tiên Phẩm', rarity_key: 'epic', hoist: false, primary_hex: '#D90429', secondary_hex: '#EF8354', perm_tokens: ['Move', 'Prio', 'Slow', 'Media', 'Emo', 'Stick'], discord_perms_label: 'Di Chuyển & Ưu Tiên Nói Voice, Miễn Slowmode, Ảnh/Link, Emoji & Sticker Ngoại' },
  { index: 24, key: 'v24_role_epic_11', legacy_role_id: null, slug: 'role_icon_24_kim_ngoc_chuong_quy', name: '« Kim Ngọc Thương Hội Đại Chưởng Quỹ »', rarity: 'Tiên Phẩm', rarity_key: 'epic', hoist: false, primary_hex: '#F48C06', secondary_hex: '#FFBA08', perm_tokens: ['Pin', 'Poll', 'PubTh', 'ExtApp', 'Nick', 'Media'], discord_perms_label: 'Ghim Tin Nhắn, Tạo Bình Chọn, Tạo Thread Công Khai, Dùng App Ngoại, Đổi Biệt Danh, Ảnh/Link' },
  { index: 25, key: 'v24_role_epic_12', legacy_role_id: null, slug: 'role_icon_25_thanh_van_kiem_ton', name: '« Thanh Vân Tuần Thiên Kiếm Tôn »', rarity: 'Tiên Phẩm', rarity_key: 'epic', hoist: false, primary_hex: '#00B4D8', secondary_hex: '#90E0EF', perm_tokens: ['Move', 'Stream', 'Slow', 'Pin', 'PrivTh', 'Hist'], discord_perms_label: 'Di Chuyển Voice, Stream HD, Miễn Slowmode, Ghim Tin Nhắn, Tạo Thread Kín, Đọc Lịch Sử' },

  // ================= D. 16 LINH PHẨM (rare, hoist: false) =================
  { index: 26, key: '1573577773279219763', legacy_role_id: '1573577773279219763', slug: 'role_icon_26_tuyet_anh_song_kiem', name: '« Tuyệt Ảnh Song Kiếm Sư »', rarity: 'Linh Phẩm', rarity_key: 'rare', hoist: false, primary_hex: '#4EA8DE', secondary_hex: '#72EFDD', perm_tokens: ['Pin', 'Slow'], discord_perms_label: 'Ghim Tin Nhắn (Pin), Miễn Chờ Chat Chậm (Bypass Slowmode)' },
  { index: 27, key: '1573577776454434899', legacy_role_id: '1573577776454434899', slug: 'role_icon_27_thien_bien_huyen_anh', name: '« Thiên Biến Huyễn Ảnh Tôn Giả »', rarity: 'Linh Phẩm', rarity_key: 'rare', hoist: false, primary_hex: '#9D7FEA', secondary_hex: '#C3B1F7', perm_tokens: ['Nick', 'Emo', 'Stick'], discord_perms_label: 'Tự Đổi Biệt Danh, Dùng Emoji & Sticker Ngoại Server' },
  { index: 28, key: '1573577779621138542', legacy_role_id: '1573577779621138542', slug: 'role_icon_28_loi_vu_ho_phap', name: '« Lôi Vũ Chấp Kích Hộ Pháp »', rarity: 'Linh Phẩm', rarity_key: 'rare', hoist: false, primary_hex: '#5390D9', secondary_hex: '#80FFDB', perm_tokens: ['Move', 'Prio'], discord_perms_label: 'Di Chuyển Thành Viên Voice (Move), Ưu Tiên Nói Voice' },
  { index: 29, key: '1573577782380728410', legacy_role_id: '1573577782380728410', slug: 'role_icon_29_han_ngoc_tien_tu', name: '« Hàn Ngọc Lưu Ly Tiên Tử »', rarity: 'Linh Phẩm', rarity_key: 'rare', hoist: false, primary_hex: '#38A3A5', secondary_hex: '#80ED99', perm_tokens: ['Stream', 'SB', 'ExtSB'], discord_perms_label: 'Stream Video HD, Dùng Soundboard & Âm Thanh Ngoại Server' },
  { index: 30, key: '1573577786218651688', legacy_role_id: '1573577786218651688', slug: 'role_icon_30_tang_thu_truong_lao', name: '« Tàng Thư Mật Các Trưởng Lão »', rarity: 'Linh Phẩm', rarity_key: 'rare', hoist: false, primary_hex: '#6C63FF', secondary_hex: '#9FA8DA', perm_tokens: ['PubTh', 'PrivTh', 'Hist'], discord_perms_label: 'Tạo Thread Công Khai & Kín, Đọc Lịch Sử Kênh Lưu Trữ' },
  { index: 31, key: '1573577788965781504', legacy_role_id: '1573577788965781504', slug: 'role_icon_31_tu_bao_kim_thiem', name: '« Tụ Bảo Kim Thiềm Đạo Nhân »', rarity: 'Linh Phẩm', rarity_key: 'rare', hoist: false, primary_hex: '#E9A820', secondary_hex: '#F6D365', perm_tokens: ['Emo', 'Media', 'Poll'], discord_perms_label: 'Emoji Ngoại Server, Ảnh/Link (Embed/Attach), Tạo Bình Chọn (Poll)' },
  { index: 32, key: '1573577794091225108', legacy_role_id: '1573577794091225108', slug: 'role_icon_32_pha_tran_thong_linh', name: '« Phá Trận Chiến Hồn Thống Lĩnh »', rarity: 'Linh Phẩm', rarity_key: 'rare', hoist: false, primary_hex: '#E06C88', secondary_hex: '#F4A2B8', perm_tokens: ['Media', 'Slow'], discord_perms_label: 'Nhúng Link & Gửi Ảnh/File, Miễn Chờ Chat Chậm (Bypass Slowmode)' },
  { index: 33, key: '1573577796742152314', legacy_role_id: '1573577796742152314', slug: 'role_icon_33_cuu_khuc_cam_su', name: '« Cửu Khúc Thiên Âm Cầm Sư »', rarity: 'Linh Phẩm', rarity_key: 'rare', hoist: false, primary_hex: '#2FA88A', secondary_hex: '#6EE7B7', perm_tokens: ['Prio', 'SB', 'ExtSB', 'VMsg'], discord_perms_label: 'Ưu Tiên Nói Voice, Soundboard & Âm Ngoại Server, Tin Nhắn Thoại' },
  { index: 34, key: 'v24_role_rare_9', legacy_role_id: null, slug: 'role_icon_34_linh_dien_chuong_quan', name: '« Linh Điền Chưởng Quản Sứ »', rarity: 'Linh Phẩm', rarity_key: 'rare', hoist: false, primary_hex: '#4D9078', secondary_hex: '#7BC9A6', perm_tokens: ['Media', 'Emo', 'PubTh'], discord_perms_label: 'Ảnh/Link (Embed/Attach), Emoji Ngoại Server, Tạo Thread Công Khai' },
  { index: 35, key: 'v24_role_rare_10', legacy_role_id: null, slug: 'role_icon_35_phong_hanh_liep_su', name: '« Phong Hành Thám Bảo Liệp Sư »', rarity: 'Linh Phẩm', rarity_key: 'rare', hoist: false, primary_hex: '#5C7AEA', secondary_hex: '#9BA9FF', perm_tokens: ['Slow', 'Hist', 'PrivTh'], discord_perms_label: 'Miễn Slowmode, Đọc Lịch Sử Lưu Trữ, Tạo Thread Kín' },
  { index: 36, key: 'v24_role_rare_11', legacy_role_id: null, slug: 'role_icon_36_huyen_ngu_phan_quyet', name: '« Huyễn Ngữ Phán Quyết Quan »', rarity: 'Linh Phẩm', rarity_key: 'rare', hoist: false, primary_hex: '#8E6CEF', secondary_hex: '#B89CFF', perm_tokens: ['Poll', 'Pin', 'TTS'], discord_perms_label: 'Tạo Bình Chọn (Poll), Ghim Tin Nhắn (Pin), Gửi Tin Nhắn Giọng Nói TTS' },
  { index: 37, key: 'v24_role_rare_12', legacy_role_id: null, slug: 'role_icon_37_tinh_vu_truyen_anh', name: '« Tinh Vũ Truyền Ảnh Đạo Sư »', rarity: 'Linh Phẩm', rarity_key: 'rare', hoist: false, primary_hex: '#3A86FF', secondary_hex: '#7CC6FE', perm_tokens: ['Stream', 'Media', 'ExtApp'], discord_perms_label: 'Stream Video HD, Ảnh/Link (Embed/Attach), Dùng App Ngoại' },
  { index: 38, key: 'v24_role_rare_13', legacy_role_id: null, slug: 'role_icon_38_tran_hon_giam_sat', name: '« Trấn Hồn Tĩnh Âm Giám Sát »', rarity: 'Linh Phẩm', rarity_key: 'rare', hoist: false, primary_hex: '#5E60CE', secondary_hex: '#8E94F2', perm_tokens: ['Mute', 'Prio', 'VMsg'], discord_perms_label: 'Tắt Mic Voice (Mute), Ưu Tiên Nói Voice, Tin Nhắn Thoại' },
  { index: 39, key: 'v24_role_rare_14', legacy_role_id: null, slug: 'role_icon_39_van_quan_hanh_gia', name: '« Vạn Quán Thương Lộ Hành Giả »', rarity: 'Linh Phẩm', rarity_key: 'rare', hoist: false, primary_hex: '#D49B35', secondary_hex: '#F2C572', perm_tokens: ['Nick', 'Emo', 'PubTh', 'Poll'], discord_perms_label: 'Tự Đổi Biệt Danh, Emoji Ngoại, Tạo Thread Công Khai, Tạo Bình Chọn' },
  { index: 40, key: 'v24_role_rare_15', legacy_role_id: null, slug: 'role_icon_40_bich_lac_duoc_su', name: '« Bích Lạc Linh Thảo Dược Sư »', rarity: 'Linh Phẩm', rarity_key: 'rare', hoist: false, primary_hex: '#43AA8B', secondary_hex: '#90BE6D', perm_tokens: ['Stick', 'Emo', 'Slow'], discord_perms_label: 'Sticker & Emoji Ngoại Server, Miễn Chờ Chat Chậm (Bypass Slowmode)' },
  { index: 41, key: 'v24_role_rare_16', legacy_role_id: null, slug: 'role_icon_41_huyen_giap_thong_quan', name: '« Huyền Giáp Hộ Vệ Thống Quân »', rarity: 'Linh Phẩm', rarity_key: 'rare', hoist: false, primary_hex: '#487EB0', secondary_hex: '#7FAFD9', perm_tokens: ['Deafen', 'Prio', 'Hist'], discord_perms_label: 'Tắt Tai Nghe Voice (Deafen), Ưu Tiên Nói Voice, Đọc Lịch Sử Lưu Trữ' },

  // ================= E. 24 PHÀM PHẨM (common, hoist: false) =================
  { index: 42, key: '1573186019858317422', legacy_role_id: '1573186019858317422', slug: 'role_icon_42_thanh_am_linh_ho', name: '« Thanh Âm Linh Hồ Sứ »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#6C8594', secondary_hex: '#88A0AE', perm_tokens: ['Prio', 'SB', 'ExtSB'], discord_perms_label: 'Ưu Tiên Nói Voice, Dùng Soundboard & Âm Thanh Ngoại Server' },
  { index: 43, key: '1573186024048173076', legacy_role_id: '1573186024048173076', slug: 'role_icon_43_ngu_phong_dan_lo', name: '« Ngự Phong Dẫn Lộ Giả »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#6E8898', secondary_hex: '#8AA3B2', perm_tokens: ['Move'], discord_perms_label: 'Di Chuyển Thành Viên Voice (Move)' },
  { index: 44, key: '1573186028196462613', legacy_role_id: '1573186028196462613', slug: 'role_icon_44_chan_loi_truyen_am', name: '« Chấn Lôi Truyền Âm Giả »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#708B9C', secondary_hex: '#8CA6B6', perm_tokens: ['Prio'], discord_perms_label: 'Ưu Tiên Nói Voice (Priority Speaker)' },
  { index: 45, key: '1573186032289980416', legacy_role_id: '1573186032289980416', slug: 'role_icon_45_tich_mac_cam_ngon', name: '« Tịch Mặc Cấm Ngôn Sư »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#6A8290', secondary_hex: '#869EAC', perm_tokens: ['Mute'], discord_perms_label: 'Tắt Mic Thành Viên Voice (Mute Members)' },
  { index: 46, key: '1573186036585201726', legacy_role_id: '1573186036585201726', slug: 'role_icon_46_tuyet_thinh_ho_dao', name: '« Tuyệt Thính Hộ Đạo Nhân »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#687F8C', secondary_hex: '#849AA7', perm_tokens: ['Deafen'], discord_perms_label: 'Tắt Tai Nghe Thành Viên Voice (Deafen Members)' },
  { index: 47, key: '1573186040716468316', legacy_role_id: '1573186040716468316', slug: 'role_icon_47_thien_dien_dich_danh', name: '« Thiên Diện Dịch Danh Khách »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#738699', secondary_hex: '#8F9FB2', perm_tokens: ['Nick'], discord_perms_label: 'Tự Đổi Biệt Danh (Change Nickname)' },
  { index: 48, key: '1573186045468614687', legacy_role_id: '1573186045468614687', slug: 'role_icon_48_chap_danh_khac_an', name: '« Chấp Danh Khắc Ấn Quan »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#75899D', secondary_hex: '#91A3B6', perm_tokens: ['ManNick'], discord_perms_label: 'Tự Đổi & Quản Lý Biệt Danh Khác (Manage Nicknames)' },
  { index: 49, key: '1573186049289756712', legacy_role_id: '1573186049289756712', slug: 'role_icon_49_tat_phong_bo_phap', name: '« Tật Phong Bộ Pháp Khách »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#6B8A8E', secondary_hex: '#87A5A9', perm_tokens: ['Slow'], discord_perms_label: 'Miễn Chờ Chat Chậm (Bypass Slowmode)' },
  { index: 50, key: '1573186053500833802', legacy_role_id: '1573186053500833802', slug: 'role_icon_50_dan_thanh_hoa_anh', name: '« Đan Thanh Họa Ảnh Sư »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#6D8D91', secondary_hex: '#89A8AC', perm_tokens: ['Media'], discord_perms_label: 'Nhúng Link & Gửi Ảnh/File (Embed Links, Attach Files)' },
  { index: 51, key: '1573186057778888745', legacy_role_id: '1573186057778888745', slug: 'role_icon_51_bach_bien_huyen_phu', name: '« Bách Biến Huyễn Phù Sư »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#6F9094', secondary_hex: '#8BABAF', perm_tokens: ['Emo'], discord_perms_label: 'Thả Biểu Cảm & Dùng Emoji Ngoại Server' },
  { index: 52, key: '1573186061860077568', legacy_role_id: '1573186061860077568', slug: 'role_icon_52_linh_an_trien_khac', name: '« Linh Ấn Triện Khắc Sư »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#719297', secondary_hex: '#8DAEB2', perm_tokens: ['Stick'], discord_perms_label: 'Dùng Sticker Ngoại Server' },
  { index: 53, key: '1573186066134073394', legacy_role_id: '1573186066134073394', slug: 'role_icon_53_khai_mach_lap_dan', name: '« Khai Mạch Lập Đàn Sứ »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#698B86', secondary_hex: '#85A6A1', perm_tokens: ['PubTh'], discord_perms_label: 'Tạo & Nhắn Trong Thread Công Khai' },
  { index: 54, key: '1573186070206742578', legacy_role_id: '1573186070206742578', slug: 'role_icon_54_am_cac_thu_mat', name: '« Ám Các Thủ Mật Nhân »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#6B8E89', secondary_hex: '#87A9A4', perm_tokens: ['PrivTh'], discord_perms_label: 'Tạo & Nhắn Trong Thread Kín' },
  { index: 55, key: '1573186074153324608', legacy_role_id: '1573186074153324608', slug: 'role_icon_55_dinh_quyen_tran_thu', name: '« Định Quyển Trấn Thư Quan »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#768396', secondary_hex: '#929EB0', perm_tokens: ['Pin'], discord_perms_label: 'Ghim Tin Nhắn (Pin Messages)' },
  { index: 56, key: '1573186078402158776', legacy_role_id: '1573186078402158776', slug: 'role_icon_56_linh_cam_dien_tau', name: '« Linh Cầm Diễn Tấu Giả »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#78869A', secondary_hex: '#94A1B4', perm_tokens: ['SB'], discord_perms_label: 'Dùng Bảng Âm Thanh (Soundboard)' },
  { index: 57, key: '1573186082768560198', legacy_role_id: '1573186082768560198', slug: 'role_icon_57_van_gioi_truyen_thanh', name: '« Vạn Giới Truyền Thanh Sứ »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#7A899E', secondary_hex: '#96A4B8', perm_tokens: ['SB', 'ExtSB'], discord_perms_label: 'Dùng Soundboard & Âm Thanh Ngoại Server' },
  { index: 58, key: '1573186087088554085', legacy_role_id: '1573186087088554085', slug: 'role_icon_58_tu_linh_ngung_than', name: '« Tụ Linh Ngưng Thần Khách »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#678F82', secondary_hex: '#83AA9D', perm_tokens: ['VMsg'], discord_perms_label: 'Gửi Tin Nhắn Thoại (Voice Messages)' },
  { index: 59, key: '1573186091094245416', legacy_role_id: '1573186091094245416', slug: 'role_icon_59_chieu_tai_tien_bao', name: '« Chiêu Tài Tiến Bảo Khách »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#7E8B78', secondary_hex: '#99A693', perm_tokens: ['Poll'], discord_perms_label: 'Tạo Bình Chọn (Send Polls)' },
  { index: 60, key: '1573186095120908329', legacy_role_id: '1573186095120908329', slug: 'role_icon_60_van_du_huyen_kinh', name: '« Vân Du Huyễn Kính Khách »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#6E839B', secondary_hex: '#8A9EB5', perm_tokens: ['Stream'], discord_perms_label: 'Phát Trực Tiếp Video HD 1080p (Stream)' },
  { index: 61, key: '1573186099663343747', legacy_role_id: '1573186099663343747', slug: 'role_icon_61_lang_phong_truyen_ngu', name: '« Lăng Phong Truyền Ngữ Khách »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#728093', secondary_hex: '#8E9BAE', perm_tokens: ['TTS'], discord_perms_label: 'Gửi Tin Nhắn Giọng Nói TTS (Send TTS)' },
  { index: 62, key: '1573186103664574524', legacy_role_id: '1573186103664574524', slug: 'role_icon_62_thien_nhan_truy_co', name: '« Thiên Nhãn Truy Cổ Sư »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#748497', secondary_hex: '#909FB1', perm_tokens: ['Hist'], discord_perms_label: 'Xem Kênh & Đọc Lịch Sử Kênh Lưu Trữ' },
  { index: 63, key: 'v24_role_common_22', legacy_role_id: null, slug: 'role_icon_63_than_nong_thao_do', name: '« Thần Nông Linh Thảo Đồ »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#658C7E', secondary_hex: '#81A799', perm_tokens: ['ExtApp', 'VMsg'], discord_perms_label: 'Dùng App Ngoại (External Apps), Gửi Tin Nhắn Thoại (Voice Messages)' },
  { index: 64, key: 'v24_role_common_23', legacy_role_id: null, slug: 'role_icon_64_pho_thi_hanh_thuong', name: '« Phố Thị Hành Thương Khách »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#7B887C', secondary_hex: '#96A397', perm_tokens: ['Poll', 'PubTh'], discord_perms_label: 'Tạo Bình Chọn (Send Polls), Tạo & Nhắn Trong Thread Công Khai' },
  { index: 65, key: 'v24_role_common_24', legacy_role_id: null, slug: 'role_icon_65_thiet_huyet_luyen_the', name: '« Thiết Huyết Luyện Thể Đồ »', rarity: 'Phàm Phẩm', rarity_key: 'common', hoist: false, primary_hex: '#79818E', secondary_hex: '#959CA8', perm_tokens: ['VMsg', 'Embed'], discord_perms_label: 'Gửi Tin Nhắn Thoại (Voice Messages), Nhúng Liên Kết (Embed Links)' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function validateSpecsStatic(specs, bitMap = PERM_BITS) {
  if (specs.length !== 65) {
    throw new Error(`Expected exactly 65 role specs, got ${specs.length}`);
  }
  const legacyCount = specs.filter((s) => s.legacy_role_id).length;
  const newCount = specs.filter((s) => !s.legacy_role_id).length;
  if (legacyCount !== 40 || newCount !== 25) {
    throw new Error(`Expected 40 legacy + 25 new roles, got ${legacyCount} legacy + ${newCount} new`);
  }

  const seenPairs = new Map();
  const seenNames = new Set();
  const seenSlugs = new Set();
  const seenKeys = new Set();
  const computed = [];

  for (const spec of specs) {
    if (seenNames.has(spec.name)) throw new Error(`Duplicate role name: ${spec.name}`);
    seenNames.add(spec.name);
    if (seenSlugs.has(spec.slug)) throw new Error(`Duplicate role slug: ${spec.slug}`);
    seenSlugs.add(spec.slug);
    if (seenKeys.has(spec.key)) throw new Error(`Duplicate role key: ${spec.key}`);
    seenKeys.add(spec.key);
    if (spec.legacy_role_id && AUTOMOD_EXEMPT_IDS.has(spec.legacy_role_id)) {
      throw new Error(`Safety violation: forbidden Automod/Authority role ID ${spec.legacy_role_id}`);
    }

    const mask = computePermMask(spec.perm_tokens, bitMap);
    if ((mask & FORBIDDEN_MASK) !== 0n) {
      const badBits = Object.entries(FORBIDDEN_BITS)
        .filter(([, b]) => (mask & (1n << b)) !== 0n)
        .map(([k]) => k);
      throw new Error(`FORBIDDEN PERMISSION DETECTED on #${spec.index} ${spec.name}: ${badBits.join(', ')}`);
    }

    const pInt = hexToInt(spec.primary_hex);
    const sInt = hexToInt(spec.secondary_hex);
    const pairKey = `${pInt}:${sInt}`;
    if (seenPairs.has(pairKey)) {
      throw new Error(`Duplicate gradient hex pair ${spec.primary_hex}->${spec.secondary_hex} between #${seenPairs.get(pairKey)} and #${spec.index}`);
    }
    seenPairs.set(pairKey, spec.index);

    const expectedHoist = spec.index <= 13;
    if (spec.hoist !== expectedHoist) {
      throw new Error(`Hoist mismatch on #${spec.index} ${spec.name}: expected ${expectedHoist}, got ${spec.hoist}`);
    }

    computed.push({
      ...spec,
      primary_int: pInt,
      secondary_int: sInt,
      permissions: mask.toString(),
    });
  }
  return computed;
}

function decodeAndVerifyLiveBits(liveRoles) {
  const byId = new Map(liveRoles.map((r) => [String(r.id), r]));
  const bitMap = { ...PERM_BITS };

  const probes = [
    { roleId: '1573186074153324608', flag: 'PIN_MESSAGES', expectedBit: 51n },
    { roleId: '1573186049289756712', flag: 'BYPASS_SLOWMODE', expectedBit: 52n },
    { roleId: '1573186078402158776', flag: 'USE_SOUNDBOARD', expectedBit: 42n },
    { roleId: '1573186082768560198', flag: 'USE_EXTERNAL_SOUNDS', expectedBit: 45n },
    { roleId: '1573186066134073394', flag: 'CREATE_PUBLIC_THREADS', expectedBit: 35n },
    { roleId: '1573186070206742578', flag: 'CREATE_PRIVATE_THREADS', expectedBit: 36n },
    { roleId: '1573186057778888745', flag: 'USE_EXTERNAL_EMOJIS', expectedBit: 18n },
    { roleId: '1573186053500833802', flag: 'ATTACH_FILES', expectedBit: 15n },
    { roleId: '1573186045468614687', flag: 'MANAGE_NICKNAMES', expectedBit: 27n },
    { roleId: '1573186103664574524', flag: 'READ_MESSAGE_HISTORY', expectedBit: 16n },
  ];

  const verified = [];
  for (const p of probes) {
    const role = byId.get(p.roleId);
    if (!role) throw new Error(`Missing probe role ${p.roleId} for ${p.flag}`);
    const mask = BigInt(role.permissions || '0');
    const hasExpected = ((mask >> p.expectedBit) & 1n) === 1n;
    if (!hasExpected) {
      throw new Error(
        `Bit verification failed for ${p.flag}: live role ${p.roleId} (${role.name}) has bits [${decodeBitNumbers(role.permissions).join(',')}], expected bit ${p.expectedBit}`
      );
    }
    bitMap[p.flag] = p.expectedBit;
    verified.push(`${p.flag}=1<<${p.expectedBit}`);
  }

  // Also verify SEND_VOICE_MESSAGES (46), SEND_POLLS (49), USE_EXTERNAL_APPS (50) exist on Huyền Thiên Hồ Sứ
  const htRole = byId.get(HUYEN_THIEN_ID);
  if (htRole) {
    const htMask = BigInt(htRole.permissions || '0');
    for (const [name, bit] of [['SEND_VOICE_MESSAGES', 46n], ['SEND_POLLS', 49n], ['USE_EXTERNAL_APPS', 50n]]) {
      if (((htMask >> bit) & 1n) !== 1n) {
        throw new Error(`Bit verification failed: ${name} (1<<${bit}) not present on Huyền Thiên Hồ Sứ`);
      }
      verified.push(`${name}=1<<${bit}`);
    }
  }
  return { bitMap, verified };
}

function checkGuildColorCollisions(computedSpecs, liveRoles, powerRoleIdSet) {
  const nonPowerPairs = new Map();
  for (const r of liveRoles) {
    if (powerRoleIdSet.has(String(r.id))) continue;
    const p = r.colors?.primary_color ?? r.color ?? 0;
    const s = r.colors?.secondary_color ?? null;
    if (!p && !s) continue;
    const key = `${p}:${s}`;
    nonPowerPairs.set(key, `${r.id} (${r.name})`);
  }

  const collisions = [];
  for (const spec of computedSpecs) {
    const pairKey = `${spec.primary_int}:${spec.secondary_int}`;
    if (nonPowerPairs.has(pairKey)) {
      collisions.push(`#${spec.index} ${spec.name} (${spec.primary_hex}->${spec.secondary_hex}) collides with ${nonPowerPairs.get(pairKey)}`);
    }
  }
  return collisions;
}

async function openCdpOnBotGhost() {
  const res = await fetch('http://127.0.0.1:9222/json/list', { signal: AbortSignal.timeout(8000) });
  const tabs = await res.json();
  let tab =
    tabs.find((t) => String(t.url || '').includes('botghost.com/dashboard')) ||
    tabs.find((t) => String(t.url || '').includes('botghost.com'));
  let openedNewTab = false;
  if (!tab?.webSocketDebuggerUrl) {
    const targetUrl = 'https://dashboard.botghost.com/dashboard/customcommands';
    const createRes = await fetch(
      `http://127.0.0.1:9222/json/new?${encodeURIComponent(targetUrl)}`,
      { method: 'PUT', signal: AbortSignal.timeout(10000) }
    );
    tab = await createRes.json();
    openedNewTab = true;
    console.log(`[CDP] Opened background BotGhost tab (${tab?.id || 'unknown'}) without stealing focus.`);
  }
  if (!tab?.webSocketDebuggerUrl) {
    throw new Error('Could not find or open BotGhost tab on Edge CDP 127.0.0.1:9222.');
  }

  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('CDP WS connect timeout (10s)')), 10000);
    ws.on('open', () => { clearTimeout(t); resolve(); });
    ws.on('error', (e) => { clearTimeout(t); reject(e); });
  });

  let seq = 1;
  const sendCdp = (method, params = {}, timeoutMs = EVAL_TIMEOUT_MS) => new Promise((resolve, reject) => {
    const id = seq++;
    const timer = setTimeout(() => {
      ws.off('message', handler);
      reject(new Error(`CDP ${method} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    const handler = (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.id === id) {
          clearTimeout(timer);
          ws.off('message', handler);
          if (msg.error) reject(new Error(JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch {
        // Ignore non-JSON frames
      }
    };
    ws.on('message', handler);
    ws.send(JSON.stringify({ id, method, params }));
  });

  // Wake background tab safely (NEVER call Page.bringToFront)
  await sendCdp('Emulation.setFocusEmulationEnabled', { enabled: true }, 10000);

  const evalJs = async (expression, timeoutMs = EVAL_TIMEOUT_MS) => {
    const result = await sendCdp(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      timeoutMs
    );
    if (result?.exceptionDetails) {
      throw new Error(`CDP Runtime.evaluate exception: ${JSON.stringify(result.exceptionDetails)}`);
    }
    return result?.result?.value;
  };

  if (openedNewTab) {
    let hydrated = false;
    for (let i = 0; i < 25; i++) {
      await sleep(1000);
      const state = await evalJs(`(() => {
        const rootEl = document.getElementById('root') || document.body;
        const rk = rootEl && Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
        if (!rk) return { ready: false, url: location.href };
        const q = [rootEl[rk]], seen = new Set();
        while (q.length) {
          const n = q.shift();
          if (!n || seen.has(n)) continue;
          seen.add(n);
          const st = n.memoizedProps?.store || (typeof n.stateNode?.getState === 'function' ? n.stateNode : null);
          if (st) {
            const botId = st.getState()?.data?.bot?.id || null;
            return { ready: Boolean(botId), botId, url: location.href };
          }
          if (n.child) q.push(n.child);
          if (n.sibling) q.push(n.sibling);
        }
        return { ready: false, url: location.href };
      })()`, 10000).catch(() => ({ ready: false }));
      if (state?.ready) {
        hydrated = true;
        console.log(`[CDP] BotGhost dashboard hydrated (botId=${state.botId}, url=${state.url}).`);
        break;
      }
    }
    if (!hydrated) {
      throw new Error('Timed out waiting for newly opened BotGhost dashboard tab to hydrate.');
    }
  }

  const discordProxy = async (method, apiPath, bodyObj = null, { allowApiError = false } = {}) => {
    if (apiPath === `/guilds/${GUILD_ID}` && method === 'GET') {
      throw new Error('ANTI-HANG GUARD: NEVER call GET /guilds/1026096141273661450!');
    }
    const headers = [{ key: 'Authorization', value: 'Bot {TOKEN_SECRET}' }];
    if (bodyObj !== null) headers.push({ key: 'Content-Type', value: 'application/json' });

    const reqOpts = {
      method,
      url: `https://discord.com/api/v10${apiPath}`,
      headers,
      params: [],
      body: [],
      options: {
        excludeEmptyFields: true,
        replaceHeaders: true,
        ...(bodyObj !== null
          ? { replaceBody: true, bodyMode: 'raw', contentType: 'application/json', failOnError: false }
          : { failOnError: false }),
      },
    };
    if (bodyObj !== null) {
      reqOpts.rawBody = JSON.stringify(bodyObj);
      reqOpts.contentType = 'application/json';
    }
    const payload = JSON.stringify({ bot_id: BOT_ID, request_options: reqOpts });

    let lastErr = null;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const expr = `(async () => {
          const r = await fetch('/api/dashboard/test_api_action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: ${JSON.stringify(payload)},
            signal: AbortSignal.timeout(${FETCH_TIMEOUT_MS})
          });
          const j = await r.json().catch(() => ({}));
          return {
            httpStatus: r.status,
            apiStatus: j?.api_data?.status ?? null,
            response: j?.api_data?.response ?? null,
            rawError: j?.error ?? null
          };
        })()`;
        const out = await evalJs(expr, EVAL_TIMEOUT_MS);

        if (out?.apiStatus === 429 || out?.httpStatus === 429) {
          const retryAfterSec = Number(out?.response?.retry_after || 2);
          const waitMs = Math.ceil((retryAfterSec + 0.5) * 1000);
          console.log(`  [429] Rate limited on ${method} ${apiPath}, waiting ${waitMs}ms (attempt ${attempt + 1}/${MAX_RETRIES + 1})...`);
          if (attempt < MAX_RETRIES) {
            await sleep(waitMs);
            continue;
          }
        }

        if (!out || (out.httpStatus >= 500 && attempt < MAX_RETRIES)) {
          lastErr = new Error(`Proxy HTTP ${out?.httpStatus} on ${method} ${apiPath}`);
          await sleep(1500);
          continue;
        }

        if (!allowApiError && (out.httpStatus >= 400 || (out.apiStatus && out.apiStatus >= 400))) {
          throw new Error(`Discord API error on ${method} ${apiPath}: http=${out.httpStatus} api=${out.apiStatus} resp=${JSON.stringify(out.response)}`);
        }
        return out;
      } catch (err) {
        lastErr = err;
        const isTimeout = /timeout|aborted/i.test(String(err?.message || err));
        if (isTimeout && attempt < MAX_RETRIES) {
          console.log(`  [RETRY] Timeout on ${method} ${apiPath} (attempt ${attempt + 1}/${MAX_RETRIES + 1}), retrying...`);
          await sleep(1500);
          continue;
        }
        throw err;
      }
    }
    throw lastErr || new Error(`Exhausted retries for ${method} ${apiPath}`);
  };

  return { ws, sendCdp, evalJs, discordProxy };
}

function buildManifestEntries(computedSpecs, resolvedIdByKey) {
  return computedSpecs.map((s) => ({
    index: s.index,
    key: s.key,
    role_id: String(resolvedIdByKey.get(s.key)),
    slug: s.slug,
    name: s.name,
    rarity: s.rarity,
    rarity_key: s.rarity_key,
    hoist: s.hoist,
    primary_hex: s.primary_hex,
    secondary_hex: s.secondary_hex,
    permissions: s.permissions,
    discord_perms_label: s.discord_perms_label,
  }));
}

async function runDryRun() {
  console.log('=== SuMi Ver 2.4 Discord Roles — DRY-RUN ===');
  const { ws, discordProxy } = await openCdpOnBotGhost();
  try {
    const rolesRes = await discordProxy('GET', `/guilds/${GUILD_ID}/roles`);
    const liveRoles = rolesRes?.response;
    if (!Array.isArray(liveRoles)) {
      throw new Error(`Failed to fetch guild roles: ${JSON.stringify(rolesRes)}`);
    }
    console.log(`[LIVE] Connected to Guild ${GUILD_ID} via BotGhost CDP: ${liveRoles.length} live roles.`);

    const { bitMap, verified } = decodeAndVerifyLiveBits(liveRoles);
    console.log(`[BITS] Verified ${verified.length} live permission flags: ${verified.join(', ')}`);

    const computed = validateSpecsStatic(V24_ROLE_SPECS, bitMap);
    console.log(`[SPECS] Validated 65 roles (5 Chí Tôn, 8 Thần Thoại, 12 Tiên Phẩm, 16 Linh Phẩm, 24 Phàm Phẩm) — 0 forbidden bits, 0 internal hex duplicates.`);

    const divTop = liveRoles.find((r) => r.id === DIVIDER_TOP_ID);
    const divBot = liveRoles.find((r) => r.id === DIVIDER_COLOR_ID);
    const htRole = liveRoles.find((r) => r.id === HUYEN_THIEN_ID);
    if (!divTop || !divBot || !htRole) {
      throw new Error('Missing expected anchor dividers or Huyền Thiên Hồ Sứ!');
    }
    console.log(`[ANCHORS] Huyền Thiên=${htRole.position} | Role Quyền Năng Divider=${divTop.position} | Color Roles Divider=${divBot.position}`);

    const legacyIds = new Set(computed.filter((s) => s.legacy_role_id).map((s) => s.legacy_role_id));
    const liveById = new Map(liveRoles.map((r) => [String(r.id), r]));
    const liveByName = new Map(liveRoles.map((r) => [String(r.name), r]));

    let missingLegacy = 0;
    let existingNewByName = 0;
    const powerIds = new Set(legacyIds);
    for (const s of computed) {
      if (s.legacy_role_id) {
        const lr = liveById.get(s.legacy_role_id);
        if (!lr) {
          console.error(`  [MISSING LEGACY] #${s.index} ${s.legacy_role_id} ${s.name}`);
          missingLegacy++;
        } else if (lr.position >= divTop.position || lr.position <= divBot.position) {
          throw new Error(`Safety abort: legacy role ${lr.id} (${lr.name}) at pos=${lr.position} is outside (${divBot.position}, ${divTop.position})`);
        }
      } else {
        const byName = liveByName.get(s.name);
        if (byName) {
          existingNewByName++;
          powerIds.add(String(byName.id));
        }
      }
    }
    if (missingLegacy > 0) throw new Error(`${missingLegacy} legacy roles missing on server!`);

    const collisions = checkGuildColorCollisions(computed, liveRoles, powerIds);
    if (collisions.length > 0) {
      throw new Error(`Color collisions detected:\n  ${collisions.join('\n  ')}`);
    }
    console.log(`[COLORS] 0 duplicate (primary_color, secondary_color) pairs across all ${liveRoles.length - powerIds.size} non-power roles + 65 power roles.`);
    console.log(`[PLAN] 40 legacy roles to patch + ${25 - existingNewByName} new roles to create (${existingNewByName} already exist by exact name) -> projected total ${liveRoles.length + (25 - existingNewByName)}/250.`);

    for (const s of computed) {
      const tag = s.legacy_role_id ? `PATCH ${s.legacy_role_id}` : (liveByName.has(s.name) ? `REUSE ${liveByName.get(s.name).id}` : 'CREATE NEW');
      console.log(
        `  #${String(s.index).padStart(2, '0')} [${s.rarity_key.padEnd(7)}] ${tag.padEnd(25)} | hoist=${String(s.hoist).padEnd(5)} | ${s.primary_hex}->${s.secondary_hex} | mask=${s.permissions} | ${s.name}`
      );
    }
    console.log('\n[DRY-RUN OK] Zero mutations made. Pass --provision-roles to execute live.');
  } finally {
    try { ws.close(); } catch {}
  }
}

async function runProvisionRoles() {
  console.log('=== SuMi Ver 2.4 Discord Roles — LIVE PROVISION & PATCH ===');
  const { ws, discordProxy } = await openCdpOnBotGhost();
  try {
    // 1. Read live guild roles & backup BEFORE any mutation
    const rolesRes = await discordProxy('GET', `/guilds/${GUILD_ID}/roles`);
    const liveRoles = rolesRes?.response;
    if (!Array.isArray(liveRoles)) {
      throw new Error(`Failed to fetch guild roles: ${JSON.stringify(rolesRes)}`);
    }
    console.log(`[1/6] Fetched ${liveRoles.length} live guild roles.`);

    fs.mkdirSync(path.dirname(BACKUP_PATH), { recursive: true });
    let backupRoles = null;
    if (!fs.existsSync(BACKUP_PATH)) {
      backupRoles = [...liveRoles].sort((a, b) => b.position - a.position);
      fs.writeFileSync(
        BACKUP_PATH,
        JSON.stringify({
          created_at: new Date().toISOString(),
          guild_id: GUILD_ID,
          total_roles: liveRoles.length,
          roles: backupRoles,
        }, null, 2),
        'utf8'
      );
      console.log(`[1/6] Backup saved to ${BACKUP_PATH}`);
    } else {
      const existingBackup = JSON.parse(fs.readFileSync(BACKUP_PATH, 'utf8'));
      backupRoles = existingBackup?.roles || [...liveRoles].sort((a, b) => b.position - a.position);
      console.log(`[1/6] Preserving existing pre-change backup at ${BACKUP_PATH} (${backupRoles.length} roles).`);
    }

    // 2. Decode live bits, validate all 65 specs & safety locks
    const { bitMap, verified } = decodeAndVerifyLiveBits(liveRoles);
    console.log(`[2/6] Verified live permission bits (${verified.length}): ${verified.join(', ')}`);
    const computed = validateSpecsStatic(V24_ROLE_SPECS, bitMap);

    const divTopBefore = liveRoles.find((r) => r.id === DIVIDER_TOP_ID);
    const divBotBefore = liveRoles.find((r) => r.id === DIVIDER_COLOR_ID);
    if (!divTopBefore || !divBotBefore) {
      throw new Error(`Missing anchor dividers (${DIVIDER_TOP_ID} / ${DIVIDER_COLOR_ID})`);
    }

    const liveById = new Map(liveRoles.map((r) => [String(r.id), r]));
    const liveByName = new Map(liveRoles.map((r) => [String(r.name), r]));
    const resolvedIdByKey = new Map();

    // Verify all 40 legacy roles exist and sit strictly below DIVIDER_TOP_ID
    for (const s of computed) {
      if (s.legacy_role_id) {
        const lr = liveById.get(s.legacy_role_id);
        if (!lr) throw new Error(`Legacy role ${s.legacy_role_id} (${s.name}) not found on Discord!`);
        if (lr.position >= divTopBefore.position) {
          throw new Error(`Safety abort: legacy role ${lr.id} at pos=${lr.position} is at/above Role Quyền Năng divider (${divTopBefore.position})`);
        }
        resolvedIdByKey.set(s.key, lr.id);
      }
    }

    // Check pre-mutation color collisions against non-power roles
    const initialPowerIds = new Set(resolvedIdByKey.values());
    for (const s of computed) {
      if (!s.legacy_role_id && liveByName.has(s.name)) {
        const existingNew = liveByName.get(s.name);
        if (existingNew.position >= divTopBefore.position) {
          throw new Error(`Safety abort: role named "${s.name}" exists ABOVE divider at pos=${existingNew.position}`);
        }
        initialPowerIds.add(String(existingNew.id));
      }
    }
    const preCollisions = checkGuildColorCollisions(computed, liveRoles, initialPowerIds);
    if (preCollisions.length > 0) {
      throw new Error(`Color collisions detected before mutation:\n  ${preCollisions.join('\n  ')}`);
    }
    console.log(`[2/6] Safety locks PASSED (0 forbidden bits, 0 color collisions, 40 legacy roles verified).`);

    // 3. Create 25 new roles (idempotent by exact Ver 2.4 name)
    const newSpecs = computed.filter((s) => !s.legacy_role_id);
    let createdCount = 0;
    let reusedCount = 0;
    for (let i = 0; i < newSpecs.length; i++) {
      const s = newSpecs[i];
      const existing = liveByName.get(s.name);
      if (existing) {
        resolvedIdByKey.set(s.key, String(existing.id));
        reusedCount++;
        console.log(`  [CREATE ${i + 1}/${newSpecs.length}] REUSE existing id=${existing.id} for #${s.index} ${s.name}`);
        continue;
      }
      const createBody = {
        name: s.name,
        permissions: s.permissions,
        color: s.primary_int,
        colors: {
          primary_color: s.primary_int,
          secondary_color: s.secondary_int,
          tertiary_color: null,
        },
        hoist: s.hoist,
        mentionable: false,
      };
      const out = await discordProxy('POST', `/guilds/${GUILD_ID}/roles`, createBody);
      const createdId = out?.response?.id;
      if (!createdId) {
        throw new Error(`POST /roles did not return an id for #${s.index} ${s.name}: ${JSON.stringify(out)}`);
      }
      resolvedIdByKey.set(s.key, String(createdId));
      createdCount++;
      console.log(`  [CREATE ${i + 1}/${newSpecs.length}] CREATED id=${createdId} for #${s.index} ${s.name} (${s.primary_hex}->${s.secondary_hex})`);
      await sleep(MUTATION_PACE_MS);
    }
    console.log(`[3/6] New roles ready: created=${createdCount}, reused=${reusedCount}.`);

    // 4. Patch all 65 roles with exact Ver 2.4 name, safe permissions, hoist & 2-color gradient (skip if already identical)
    let patchedCount = 0;
    let skippedIdentical = 0;
    for (let i = 0; i < computed.length; i++) {
      const s = computed[i];
      const roleId = resolvedIdByKey.get(s.key);
      if (!roleId) throw new Error(`Missing resolved role_id for #${s.index} ${s.key}`);
      if (AUTOMOD_EXEMPT_IDS.has(roleId) || roleId === DIVIDER_TOP_ID || roleId === DIVIDER_COLOR_ID) {
        throw new Error(`Safety abort: attempted to patch protected role ${roleId}`);
      }
      const cur = liveById.get(roleId);
      const alreadyExact =
        cur &&
        cur.name === s.name &&
        String(cur.permissions) === String(s.permissions) &&
        Boolean(cur.hoist) === Boolean(s.hoist) &&
        Number(cur.colors?.primary_color ?? cur.color) === s.primary_int &&
        Number(cur.colors?.secondary_color ?? -1) === s.secondary_int;
      if (alreadyExact) {
        skippedIdentical++;
        continue;
      }
      const patchBody = {
        name: s.name,
        permissions: s.permissions,
        color: s.primary_int,
        colors: {
          primary_color: s.primary_int,
          secondary_color: s.secondary_int,
          tertiary_color: null,
        },
        hoist: s.hoist,
      };
      const out = await discordProxy('PATCH', `/guilds/${GUILD_ID}/roles/${roleId}`, patchBody);
      const returnedColors = out?.response?.colors;
      patchedCount++;
      console.log(
        `  [PATCH ${String(i + 1).padStart(2, '0')}/65] id=${roleId} #${String(s.index).padStart(2, '0')} ${s.name} | hoist=${out?.response?.hoist} | colors=${intToHex(returnedColors?.primary_color)}->${intToHex(returnedColors?.secondary_color)}`
      );
      await sleep(MUTATION_PACE_MS);
    }
    console.log(`[4/6] Patch phase complete: patched=${patchedCount}, alreadyExact=${skippedIdentical} (65/65 verified).`);

    // 5. Reorder all 65 Role Quyền Năng contiguously below DIVIDER_TOP_ID and above DIVIDER_COLOR_ID
    // Preserve exact original relative order of all non-power roles from DIVIDER_COLOR_ID down to pos 1 (from backup).
    const postPatchRes = await discordProxy('GET', `/guilds/${GUILD_ID}/roles`);
    const postPatchRoles = postPatchRes?.response;
    if (!Array.isArray(postPatchRoles)) {
      throw new Error(`Failed post-patch GET /roles: ${JSON.stringify(postPatchRes)}`);
    }
    const divTopMid = postPatchRoles.find((r) => r.id === DIVIDER_TOP_ID);
    const divBotMid = postPatchRoles.find((r) => r.id === DIVIDER_COLOR_ID);
    if (!divTopMid || !divBotMid) throw new Error('Anchor dividers disappeared after patch!');

    const allPowerIdSet = new Set(computed.map((s) => resolvedIdByKey.get(s.key)));
    const backupOrderIdx = new Map(backupRoles.map((r, idx) => [String(r.id), idx]));

    // Every non-power role strictly below DIVIDER_TOP_ID and above @everyone (id !== GUILD_ID)
    const belowNonPower = postPatchRoles
      .filter((r) => r.id !== GUILD_ID && r.position < divTopMid.position && !allPowerIdSet.has(String(r.id)))
      .sort((a, b) => {
        const ia = backupOrderIdx.has(String(a.id)) ? backupOrderIdx.get(String(a.id)) : 9999;
        const ib = backupOrderIdx.has(String(b.id)) ? backupOrderIdx.get(String(b.id)) : 9999;
        return ia - ib || b.position - a.position;
      });

    if (belowNonPower[0]?.id !== DIVIDER_COLOR_ID) {
      throw new Error(`Expected Color Roles divider (${DIVIDER_COLOR_ID}) at top of non-power block, found ${belowNonPower[0]?.id} (${belowNonPower[0]?.name})`);
    }

    const orderedBelowTopIds = [
      ...computed.map((s) => resolvedIdByKey.get(s.key)),
      ...belowNonPower.map((r) => String(r.id)),
    ];
    const totalMovable = orderedBelowTopIds.length; // 65 + 90 = 155
    const reorderPayload = orderedBelowTopIds.map((id, idx) => ({
      id,
      position: totalMovable - idx, // 155 down to 1 (strictly below DIVIDER_TOP_ID=156)
    }));
    console.log(
      `[5/6] Reordering ${totalMovable} roles strictly below divider (${DIVIDER_TOP_ID} pos=${divTopMid.position}): 65 Role Quyền Năng (${totalMovable}..${totalMovable - 64}) + ${belowNonPower.length} preserved Color/Lower roles (${belowNonPower.length}..1)...`
    );
    await discordProxy('PATCH', `/guilds/${GUILD_ID}/roles`, reorderPayload);
    await sleep(1500);

    // Verify order with fresh read-only GET /roles
    let verifyRes = await discordProxy('GET', `/guilds/${GUILD_ID}/roles`);
    let finalRoles = verifyRes?.response;
    if (!Array.isArray(finalRoles)) throw new Error('Failed final GET /roles');

    const checkContiguousOrder = (rolesArr) => {
      const sorted = [...rolesArr].sort((a, b) => b.position - a.position);
      const dTop = sorted.find((r) => r.id === DIVIDER_TOP_ID);
      const dBot = sorted.find((r) => r.id === DIVIDER_COLOR_ID);
      const between = sorted.filter((r) => r.position < dTop.position && r.position > dBot.position);
      const expectedIds = computed.map((s) => resolvedIdByKey.get(s.key));
      const actualIds = between.map((r) => r.id);
      const exactMatch =
        actualIds.length === 65 && expectedIds.every((id, idx) => actualIds[idx] === id);
      return { exactMatch, dTop, dBot, between, sorted };
    };

    let orderCheck = checkContiguousOrder(finalRoles);
    if (!orderCheck.exactMatch) {
      throw new Error(
        `Order verification FAILED! Between dividers (${orderCheck.dTop.position}..${orderCheck.dBot.position}) found ${orderCheck.between.length} roles instead of exact 65 in #01..#65 order.`
      );
    }

    // Final Full Integrity Verification
    const finalPowerIds = new Set(computed.map((s) => resolvedIdByKey.get(s.key)));
    const finalById = new Map(finalRoles.map((r) => [String(r.id), r]));
    let forbiddenHits = 0;
    const allColorPairs = new Map();
    const dupColorPairs = [];

    for (const r of finalRoles) {
      if (finalPowerIds.has(r.id)) {
        const mask = BigInt(r.permissions || '0');
        if ((mask & FORBIDDEN_MASK) !== 0n) forbiddenHits++;
      }
      const p = r.colors?.primary_color ?? r.color ?? 0;
      const s = r.colors?.secondary_color ?? null;
      if (p || s) {
        const key = `${p}:${s}`;
        // Check uniqueness across all 65 power roles + against non-power roles
        if (finalPowerIds.has(r.id)) {
          if (allColorPairs.has(key)) {
            dupColorPairs.push(`${r.id} (${r.name}) vs ${allColorPairs.get(key)} [${intToHex(p)}->${intToHex(s)}]`);
          }
          allColorPairs.set(key, `${r.id} (${r.name})`);
        }
      }
    }
    const finalNonPowerCollisions = checkGuildColorCollisions(computed, finalRoles, finalPowerIds);
    const allColorIssues = [...dupColorPairs, ...finalNonPowerCollisions];

    const htFinal = finalById.get(HUYEN_THIEN_ID);
    const colFinal = finalById.get('1477314328104276170');
    console.log(
      `[5/6] VERIFIED LIVE: total=${finalRoles.length}/250 | dividerTop=${orderCheck.dTop.position} | powerRoles=${orderCheck.between.length} (${orderCheck.between[0].position}..${orderCheck.between[64].position}) | colorDivider=${orderCheck.dBot.position} | HuyềnThiên=${htFinal?.position} | Columbina=${colFinal?.position} | forbiddenBits=${forbiddenHits} | colorCollisions=${allColorIssues.length}`
    );

    if (finalRoles.length !== 177) {
      throw new Error(`Expected 177 total live roles, got ${finalRoles.length}`);
    }
    if (forbiddenHits !== 0) {
      throw new Error(`Forbidden permission bits detected on ${forbiddenHits} power roles!`);
    }
    if (allColorIssues.length > 0) {
      throw new Error(`Color collisions detected: ${allColorIssues.join('; ')}`);
    }

    // Write manifest scripts/v2_4_provisioned_roles.json
    const manifestEntries = buildManifestEntries(computed, resolvedIdByKey);
    const manifestDoc = {
      version: '2.4',
      guild_id: GUILD_ID,
      provisioned_at: new Date().toISOString(),
      total_guild_roles: finalRoles.length,
      anchors: {
        huyen_thien_pos: htFinal?.position ?? null,
        columbina_pos: colFinal?.position ?? null,
        divider_top_id: DIVIDER_TOP_ID,
        divider_top_pos: orderCheck.dTop.position,
        divider_color_id: DIVIDER_COLOR_ID,
        divider_color_pos: orderCheck.dBot.position,
      },
      roles: manifestEntries,
    };
    fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifestDoc, null, 2), 'utf8');
    console.log(`[5/6] Wrote 65-role manifest to ${MANIFEST_PATH}`);

    // 6. Sync public.user_roles.role_name in Supabase for the 40 legacy role IDs
    console.log('[6/6] Syncing public.user_roles.role_name in Supabase for 40 legacy role IDs...');
    const { supabase, refreshDbControlState } = await import('../src/config/supabase.js');
    if (typeof refreshDbControlState === 'function') {
      await refreshDbControlState(true).catch(() => null);
    }
    let totalRowsUpdated = 0;
    const legacyEntries = manifestEntries.filter((e) => /^\d+$/.test(e.key));
    for (const entry of legacyEntries) {
      const { error, count } = await supabase
        .from('user_roles')
        .update({ role_name: entry.name }, { count: 'exact' })
        .eq('role_id', entry.role_id);
      if (error) {
        throw new Error(`Supabase user_roles update failed for ${entry.role_id} (${entry.name}): ${error.message}`);
      }
      totalRowsUpdated += Number(count || 0);
    }
    console.log(`[6/6] Supabase sync COMPLETE: updated ${totalRowsUpdated} user_roles rows across ${legacyEntries.length} legacy role IDs.`);
  } finally {
    try { ws.close(); } catch {}
  }
}

function makeDiscordEmojiName(slug) {
  if (slug.length <= 32) return slug;
  const shortened = slug.replace(/^role_icon_/, 'ri_');
  return shortened.slice(0, 32);
}

function findIconFileInFlatDir(dir, entry) {
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir);
  const idxPad = String(entry.index).padStart(2, '0');
  const exactCandidates = [
    `${entry.slug}.png`,
    `${entry.slug}.webp`,
    `${entry.slug}.jpg`,
    `${entry.slug}.jpeg`,
  ];
  for (const cand of exactCandidates) {
    const found = files.find((f) => f.toLowerCase() === cand.toLowerCase());
    if (found) return path.join(dir, found);
  }
  const prefixMatch = files.find((f) =>
    new RegExp(`^role_icon_${idxPad}_.*\\.(png|webp|jpe?g)$`, 'i').test(f)
  );
  return prefixMatch ? path.join(dir, prefixMatch) : null;
}

function findIconFilesForRole(dir, entry) {
  const dir512 = path.join(dir, 'png_512');
  const dir1024 = path.join(dir, 'png_1024');
  const dir128 = path.join(dir, 'emoji_128');
  const file512 = findIconFileInFlatDir(dir512, entry);
  const file1024 = findIconFileInFlatDir(dir1024, entry);
  const fileFlat = findIconFileInFlatDir(dir, entry);
  const file128 = findIconFileInFlatDir(dir128, entry);
  const webpSrcPath = file512 || file1024 || fileFlat || file128 || null;
  const pngSrcPath = file1024 || file512 || fileFlat || file128 || null;
  return { webpSrcPath, pngSrcPath, isCurated512: Boolean(file512) };
}

async function loadCleanedCanvas(imagePath) {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const img = await loadImage(fs.readFileSync(imagePath));
  const w = img.width;
  const h = img.height;

  const srcCanvas = createCanvas(w, h);
  const srcCtx = srcCanvas.getContext('2d');
  srcCtx.drawImage(img, 0, 0, w, h);
  const imgData = srcCtx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // Check if corners are opaque near-white (common for AI icons generated on #FFFFFF)
  const corners = [0, (w - 1) * 4, ((h - 1) * w) * 4, ((h - 1) * w + (w - 1)) * 4];
  const isCornerWhite = corners.every((idx) =>
    data[idx + 3] > 240 && data[idx] >= 242 && data[idx + 1] >= 242 && data[idx + 2] >= 242
  );

  if (isCornerWhite) {
    // Flood-fill outer white background to transparent
    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let qHead = 0;
    let qTail = 0;
    const isNearWhite = (pIdx) => {
      const o = pIdx * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2], a = data[o + 3];
      return a < 10 || (r >= 240 && g >= 240 && b >= 240 && Math.max(r, g, b) - Math.min(r, g, b) <= 18);
    };
    const enqueue = (x, y) => {
      const p = y * w + x;
      if (visited[p] || !isNearWhite(p)) return;
      visited[p] = 1;
      queue[qTail++] = p;
    };
    for (let x = 0; x < w; x++) { enqueue(x, 0); enqueue(x, h - 1); }
    for (let y = 0; y < h; y++) { enqueue(0, y); enqueue(w - 1, y); }
    while (qHead < qTail) {
      const p = queue[qHead++];
      data[p * 4 + 3] = 0;
      const x = p % w;
      const y = (p - x) / w;
      if (x > 0) enqueue(x - 1, y);
      if (x < w - 1) enqueue(x + 1, y);
      if (y > 0) enqueue(x, y - 1);
      if (y < h - 1) enqueue(x, y + 1);
    }
  }

  // Clamp tiny residual alpha <= 2 to 0 and compute tight bounding box
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (data[o + 3] <= 2) {
        data[o + 3] = 0;
      } else {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  srcCtx.putImageData(imgData, 0, 0);

  if (maxX < minX || maxY < minY) {
    throw new Error(`Image ${imagePath} became completely transparent after normalization`);
  }
  const cornersClean = corners.every((idx) => data[idx + 3] === 0);
  return { createCanvas, srcCanvas, w, h, minX, minY, cropW: maxX - minX + 1, cropH: maxY - minY + 1, cornersClean };
}

async function normalizeRoleIconBuffers(srcSpec) {
  const webpSrcPath = typeof srcSpec === 'string' ? srcSpec : srcSpec.webpSrcPath;
  const pngSrcPath = typeof srcSpec === 'string' ? srcSpec : (srcSpec.pngSrcPath || srcSpec.webpSrcPath);
  const isCurated512 = typeof srcSpec === 'object' && Boolean(srcSpec.isCurated512);

  const renderSquare = (info, dim, fillRatio) => {
    const outCanvas = info.createCanvas(dim, dim);
    const outCtx = outCanvas.getContext('2d');
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    const maxTarget = Math.round(dim * fillRatio);
    const scale = Math.min(maxTarget / info.cropW, maxTarget / info.cropH);
    const drawW = Math.max(1, Math.round(info.cropW * scale));
    const drawH = Math.max(1, Math.round(info.cropH * scale));
    const dx = Math.round((dim - drawW) / 2);
    const dy = Math.round((dim - drawH) / 2);
    outCtx.drawImage(info.srcCanvas, info.minX, info.minY, info.cropW, info.cropH, dx, dy, drawW, drawH);
    return outCanvas;
  };

  const webpInfo = await loadCleanedCanvas(webpSrcPath);
  const webpCanvas = (isCurated512 && webpInfo.w === 512 && webpInfo.h === 512 && webpInfo.cornersClean)
    ? webpInfo.srcCanvas
    : renderSquare(webpInfo, 512, 0.84);
  const webpBuf = await webpCanvas.encode('webp', 92);

  const pngInfo = pngSrcPath === webpSrcPath ? webpInfo : await loadCleanedCanvas(pngSrcPath);
  let pngDim = 128;
  let pngBuf = await renderSquare(pngInfo, pngDim, 0.86).encode('png');
  if (pngBuf.length > 250 * 1024) {
    pngDim = 96;
    pngBuf = await renderSquare(pngInfo, pngDim, 0.86).encode('png');
  }

  return { webpBuf, pngBuf };
}

async function runApplyIcons(iconDir) {
  const resolvedDir = path.resolve(iconDir);
  if (!fs.existsSync(resolvedDir)) {
    throw new Error(`Icon directory does not exist: ${resolvedDir}`);
  }
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error(`Provisioned manifest not found at ${MANIFEST_PATH}. Run --provision-roles first.`);
  }
  const forceUpload = process.argv.includes('--force');
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const entries = manifest.roles || [];
  if (entries.length !== 65) {
    throw new Error(`Expected 65 roles in manifest, found ${entries.length}`);
  }

  fs.mkdirSync(ROLE_ASSETS_DIR, { recursive: true });
  const customEmojis = fs.existsSync(CUSTOM_EMOJIS_PATH)
    ? JSON.parse(fs.readFileSync(CUSTOM_EMOJIS_PATH, 'utf8'))
    : {};

  console.log(`=== SuMi Ver 2.4 Apply Role Icons & App Emojis (${resolvedDir}) ===`);
  const { ws, discordProxy } = await openCdpOnBotGhost();
  try {
    // List existing Discord App Emojis once
    const appEmojisRes = await discordProxy('GET', `/applications/${BOT_ID}/emojis`);
    const existingAppEmojis = new Map(
      (appEmojisRes?.response?.items || []).map((e) => [String(e.name), e])
    );
    console.log(`[EMOJI] Loaded ${existingAppEmojis.size} existing Discord App Emojis.`);

    let roleIconSupported = true;
    let processed = 0;
    let skippedMissing = 0;
    let roleIconsUpdated = 0;
    let emojisUploaded = 0;

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const srcSpec = findIconFilesForRole(resolvedDir, entry);
      if (!srcSpec.webpSrcPath) {
        console.log(`  [SKIP ${String(i + 1).padStart(2, '0')}/65] Missing file for ${entry.slug}`);
        skippedMissing++;
        continue;
      }

      const { webpBuf, pngBuf } = await normalizeRoleIconBuffers(srcSpec);
      const outWebpPath = path.join(ROLE_ASSETS_DIR, `${entry.slug}.webp`);
      fs.writeFileSync(outWebpPath, webpBuf);
      const dataUri = `data:image/png;base64,${pngBuf.toString('base64')}`;

      // 1. Patch Discord Role Icon (gracefully skip if server Boost < Level 2 -> HTTP 403)
      let roleIconStatus = 'skipped_boost';
      if (roleIconSupported) {
        const patchOut = await discordProxy(
          'PATCH',
          `/guilds/${GUILD_ID}/roles/${entry.role_id}`,
          { icon: dataUri },
          { allowApiError: true }
        );
        const errText = JSON.stringify(patchOut?.response || '');
        const isBoostLock = patchOut?.apiStatus === 403
          || patchOut?.response?.code === 50101
          || (patchOut?.response?.code === 50035 && /ROLE_ICONS|boost|premium/i.test(errText));
        if (isBoostLock) {
          console.log(`  [WARN] Discord rejected role.icon (${patchOut.apiStatus}: ${errText}). Skipping remaining role.icon uploads (Boost < 2), continuing WebP + App Emoji upload.`);
          roleIconSupported = false;
          roleIconStatus = 'boost_locked';
        } else if (patchOut?.apiStatus >= 400 || patchOut?.httpStatus >= 400) {
          throw new Error(`Failed to patch role.icon for ${entry.role_id}: ${JSON.stringify(patchOut)}`);
        } else {
          roleIconsUpdated++;
          roleIconStatus = 'ok';
        }
        await sleep(MUTATION_PACE_MS);
      }

      // 2. Upload / Update Discord App Emoji
      const emojiName = makeDiscordEmojiName(entry.slug);
      const existingEmoji = existingAppEmojis.get(emojiName);
      let emojiId = existingEmoji?.id || null;

      if (existingEmoji && forceUpload) {
        await discordProxy('DELETE', `/applications/${BOT_ID}/emojis/${existingEmoji.id}`, null, { allowApiError: true });
        await sleep(600);
        emojiId = null;
      }

      if (!emojiId) {
        const emOut = await discordProxy('POST', `/applications/${BOT_ID}/emojis`, {
          name: emojiName,
          image: dataUri,
        });
        emojiId = emOut?.response?.id;
        if (!emojiId) {
          throw new Error(`Failed to upload App Emoji ${emojiName}: ${JSON.stringify(emOut)}`);
        }
        existingAppEmojis.set(emojiName, emOut.response);
        emojisUploaded++;
        await sleep(MUTATION_PACE_MS);
      }

      customEmojis[entry.slug] = {
        id: String(emojiId),
        name: emojiName,
        animated: false,
        tag: `<:${emojiName}:${emojiId}>`,
      };
      processed++;
      console.log(
        `  [ICON ${String(i + 1).padStart(2, '0')}/65] ${entry.slug} | webp=${Math.round(webpBuf.length / 1024)}KB | png=${Math.round(pngBuf.length / 1024)}KB | role.icon=${roleIconStatus} | emoji=<:${emojiName}:${emojiId}>`
      );
    }

    fs.writeFileSync(CUSTOM_EMOJIS_PATH, JSON.stringify(customEmojis, null, 2) + '\n', 'utf8');
    console.log(
      `\n[APPLY-ICONS DONE] processed=${processed}/65, skippedMissing=${skippedMissing}, roleIconsUpdated=${roleIconsUpdated}, emojisUploaded=${emojisUploaded}, custom_emojis_total=${Object.keys(customEmojis).length}`
    );
  } finally {
    try { ws.close(); } catch {}
  }
}

async function main() {
  const args = process.argv.slice(2);
  const applyIdx = args.indexOf('--apply-icons');
  if (applyIdx !== -1) {
    const dir = args[applyIdx + 1];
    if (!dir) throw new Error('Usage: --apply-icons <dir>');
    await runApplyIcons(dir);
  } else if (args.includes('--provision-roles')) {
    await runProvisionRoles();
  } else {
    await runDryRun();
  }
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase().endsWith('apply_v2_4_discord_roles_and_icons.mjs');

if (isDirectRun) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[apply_v2_4_discord_roles_and_icons] FAILED:', err);
      process.exit(1);
    });
}
