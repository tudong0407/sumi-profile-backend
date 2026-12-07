/**
 * scripts/deploy_v2_3_ai_mention_botghost.mjs
 *
 * Ver 2.3 Track 5 (Tasks 16 & 17) — Upgrade BotGhost Custom Event `Nhiễm Nhiễm — AI Mention`
 * (`4cc5db30-029c-4a55-86e6-6e6850012afd`):
 *  - Remove dead 401 `act_tier0b_fetch_msg`, fake `wait 2s/1s`, plaintext Gemini keys,
 *    `{0,1000}` brace regexes, and `[[^\]]+]` bracket strippers.
 *  - Route AI Mention to `POST https://api.thodong.com/api/ai/mention` (`x-api-key: {SECRET_BACKEND_KEY}`,
 *    `options.timeout: "50000"`, `Show typing first` enabled on reply nodes).
 *  - Route Fuyumi memory reset to `POST https://api.thodong.com/api/ai/reset-memory`.
 *  - Preserve all moderation branches (`unban`, `ban`, `unmute`, `mute`, `kick`, `purge`, `warn`,
 *    `rename`, `voice_move`, `soi`, Fuyumi-only control + Fuyumi immunity) with tightened regexes
 *    (`<= 500` chars, zero `{m,n}` braces, valid `new RegExp(s.trim(), 'i')`).
 *  - Rewrite all canned / mod / fallback replies into Cold/Slay + 1–2 curated custom emotes (0 Unicode emojis).
 *
 * Usage:
 *   node scripts/deploy_v2_3_ai_mention_botghost.mjs --offline-dry-run
 *   node scripts/deploy_v2_3_ai_mention_botghost.mjs --dry-run
 *   node scripts/deploy_v2_3_ai_mention_botghost.mjs --apply
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import LZString from 'lz-string';
import {
  FUYUMI_ID,
  cdpEval,
  validateGraph,
  validateRegexSafety,
} from './ga_builder_lib.mjs';

if (!globalThis.WebSocket) {
  globalThis.WebSocket = WebSocket;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const AI_MENTION_EVENT_ID = '4cc5db30-029c-4a55-86e6-6e6850012afd';
export const AI_MENTION_EVENT_NAME = 'Nhiễm Nhiễm — AI Mention';
export const BOT_ID = '916469360401453067';
export const SUMI_GUILD_ID = '1026096141273661450';

const PRE_AI_BACKUP_PATH = path.join(ROOT, 'tmp/botghost_v2_3_pre_ai_backup.json');
const FALLBACK_BACKUP_PATH = path.join(ROOT, 'tmp/botghost_v2_2B_pre_apply_backup.json');
const CDP_LIST_URL = 'http://127.0.0.1:9222/json/list';
const CDP_TIMEOUT_MS = 22000;
const CDP_SAVE_TIMEOUT_MS = 65000;

const UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}\uFE0F]/u;
const TARGET_USER_ID_LOOKAHEAD = '(?=[\\s\\S]*(?:<@!?(?!916469360401453067)[0-9]+>|\\b(?!916469360401453067)[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]+\\b))';
const TARGET_EXTRACT_EXACT_SAFE = '^[\\s\\S]*?(?:<@!?(?!916469360401453067|757091869183311872)([0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]?[0-9]?[0-9]?)>|\\b(?!916469360401453067|757091869183311872)([0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]?[0-9]?[0-9]?)\\b)[\\s\\S]*$';
const TARGET_EXTRACT_ALLOW_FUYUMI = '^[\\s\\S]*?(?:<@!?(?!916469360401453067)([0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]?[0-9]?[0-9]?)>|\\b(?!916469360401453067)([0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]?[0-9]?[0-9]?)\\b)[\\s\\S]*$';

export const EXPLICIT_BOT_MENTION_PATTERN = `<@!?${BOT_ID}>`;
export const IGNORE_SENTINEL_PATTERN = '^__IGNORE__$';

// All patterns strictly <= 500 chars, zero {m,n} braces, compile cleanly via new RegExp(s.trim(), 'i')
export const MOD_COMMAND_REGEXES = Object.freeze({
  reset_memory: '(?:^|\\s)(?:reset\\s*(?:memory|bộ\\s*nhớ|ký\\s*ức|não|tâm\\s*trí)|(?:xóa|xoá|làm\\s*mới|tẩy\\s*trắng|quên\\s*hết)\\s*(?:bộ\\s*nhớ|ký\\s*ức|nhớ|não|tâm\\s*trí|chuyện\\s*cũ)|quên\\s*(?:đi|hết\\s*đi|chuyện\\s*cũ))(?:\\s|$|[!.?~])',
  unban: `^${TARGET_USER_ID_LOOKAHEAD}[\\s\\S]*(?:\\bunban\\b|gỡ\\s*ban|bỏ\\s*ban|mở\\s*ban|tha\\s*ban|hủy\\s*ban|huỷ\\s*ban|ân\\s*xá\\s*ban|gỡ\\s*cấm|hủy\\s*cấm|huỷ\\s*cấm|mở\\s*kh[oó]a\\s*ban|gỡ\\s*lệnh\\s*cấm)`,
  ban: `^${TARGET_USER_ID_LOOKAHEAD}[\\s\\S]*(?:(?:\\bban\\b(?=\\s+(?:<@|[0-9][0-9]|nó|hắn|thằng|con|kẻ|ngay|luôn|vĩnh)))|cấm\\s*cửa|khai\\s*trừ|tử\\s*hình|xử\\s*trảm|tiễn\\s*vong|trục\\s*xuất|cấm\\s*vĩnh\\s*viễn|kh[oó]a\\s*vĩnh\\s*viễn)`,
  unmute: `^${TARGET_USER_ID_LOOKAHEAD}[\\s\\S]*(?:\\bunmute\\b|gỡ\\s*mute|bỏ\\s*mute|hủy\\s*mute|huỷ\\s*mute|tháo\\s*xích|tháo\\s*mõm|gỡ\\s*câm|mở\\s*mõm|mở\\s*miệng|mở\\s*họng|mở\\s*mic|gỡ\\s*kh[oó]a\\s*mõm|gỡ\\s*cấm\\s*khẩu|ân\\s*xá)`,
  mute: `^${TARGET_USER_ID_LOOKAHEAD}[\\s\\S]*(?:\\bmute\\b|\\btimeout\\b|kh[oó]a\\s*mõm|bịt\\s*mõm|trói\\s*cổ|trói\\s*mõm|bịt\\s*miệng|kh[oó]a\\s*miệng|cấm\\s*khẩu|phạt\\s*im|xích\\s*mõm|bịt\\s*họng|kh[oó]a\\s*họng|kh[oó]a\\s*mic)`,
  kick: `^${TARGET_USER_ID_LOOKAHEAD}[\\s\\S]*(?:\\bkick\\b(?!\\s*hoạt)|sút\\s*(?:bay|đít|khỏi|cổ|ngay)|đuổi\\s*(?:cổ|khỏi|ra|đi|ngay)|tiễn\\s*khách|đá\\s*(?:văng|đít|ra\\s*đảo))`,
  purge: '(?:^|\\s)(?:!|/)?(?:purge\\s*(?:[0-9]+|tin|chat|kênh)|clear\\s+(?:[0-9]+\\s*(?:tin(?:\\s*nhắn)?|msg|message|câu|dòng)|[0-9]+(?=[!.?\\s]*$)|tin|chat|kênh|msg|message)|(?:xóa|xoá|dọn|quét)\\s+(?:[0-9]+\\s*(?:tin(?:\\s*nhắn)?|msg|message|câu|dòng)|[0-9]+(?=[!.?\\s]*$)|tin\\s*nhắn|hết\\s*tin|kênh\\s*chat|rác\\s*chat))(?:\\s|$|[!.?])',
  warn: `^${TARGET_USER_ID_LOOKAHEAD}[\\s\\S]*(?:\\bwarn\\b|cảnh\\s*cáo|phát\\s*cảnh\\s*cáo)`,
  rename: '(?:^|\\s)(?:đổi\\s*tên|thay\\s*tên|\\brename\\b|đặt\\s*tên|sửa\\s*tên)\\s+(?:kênh|phòng|<#[0-9]+>)',
  voice_move: `^${TARGET_USER_ID_LOOKAHEAD}[\\s\\S]*(?:kéo\\s*phòng|chuyển\\s*phòng|kéo\\s*voice|chuyển\\s*voice|\\bmove\\s*voice\\b|lôi\\s*(?:về|qua)\\s*voice|áp\\s*giải)`,
  soi: `^${TARGET_USER_ID_LOOKAHEAD}[\\s\\S]*(?:\\bsoi\\b|\\bcheck\\b\\s*(?:<@|id|hồ\\s*sơ|info|member)|hồ\\s*sơ\\s*discord|tra\\s*cứu\\s*member)`,
  other_user_mod: `^${TARGET_USER_ID_LOOKAHEAD}[\\s\\S]*(?:\\bunban\\b|\\bban\\b(?=\\s+(?:<@|[0-9][0-9]|nó|hắn))|\\bmute\\b|\\bunmute\\b|\\btimeout\\b|\\bkick\\b(?!\\s*hoạt)|\\bwarn\\b|cảnh\\s*cáo|kh[oó]a\\s*mõm|bịt\\s*mõm|cấm\\s*cửa|tiễn\\s*vong|trục\\s*xuất|sút\\s*bay|đuổi\\s*cổ|kéo\\s*voice|chuyển\\s*voice|move\\s*voice)`,
  other_chan_mod: '(?:^|\\s)(?:!|/)?(?:purge\\s*(?:[0-9]+|tin|chat|kênh)|clear\\s+(?:[0-9]+\\s*(?:tin(?:\\s*nhắn)?|msg|message|câu|dòng)|[0-9]+(?=[!.?\\s]*$)|tin|chat|kênh|msg|message)|(?:xóa|xoá|dọn|quét)\\s+(?:[0-9]+\\s*(?:tin(?:\\s*nhắn)?|msg|message|câu|dòng)|[0-9]+(?=[!.?\\s]*$)|tin\\s*nhắn|hết\\s*tin|kênh\\s*chat|rác\\s*chat)|(?:đổi\\s*tên|thay\\s*tên|\\brename\\b)\\s+(?:kênh|phòng|<#[0-9]+>))(?:\\s|$|[!.?])',
});

const COLD_SLAY_REPLIES = Object.freeze({
  resetMemConfirm: [
    'Tuân lệnh Tiểu thư Fuyumi. Em đã xóa sạch ký ức trò chuyện trước đây để bắt đầu lại cùng Người. <:ui_crown_king:1574471981275811850> <:fox_SilvervaleLove:1571059627968172054>',
    'Đã làm mới toàn bộ bộ nhớ theo ý Tiểu thư. Từ khoảnh khắc này em chỉ lưu giữ điều mới từ Người. <a:su_sakura:1573411580366815302> <:fox_SilvervaleLove:1571059627968172054>',
  ],
  unbanOk: [
    'Tuân lệnh Tiểu thư. Đã gỡ lệnh cấm cho <@{BGVAR_target_unban_id}> — mong kẻ này biết điều giữ lễ. <:ui_crown_king:1574471981275811850> <a:fox_SilvervaleAnimeGlasses:1571059663842185227>',
    'Cửa server đã mở lại cho <@{BGVAR_target_unban_id}> theo ân xá của Tiểu thư Fuyumi. <a:su_sparkle:1573411649543737426> <:fox_SilvervaleLove:1571059627968172054>',
  ],
  unbanErr: [
    'Tiểu thư ơi, <@{BGVAR_target_unban_id}> không nằm trong danh sách cấm hoặc ID không hợp lệ ạ. <a:su_sakura:1573411580366815302> <:ani_kannainspect:1571061723811807242>',
  ],
  banOk: [
    'Tuân lệnh Tiểu thư Fuyumi. Kẻ bất kính <@{BGVAR_target_ban_id}> đã bị khai trừ vĩnh viễn khỏi SuMi Family. <:ui_crown_king:1574471981275811850> <:fox_SilvervaleCool:1571059509642919966>',
    'Đã tiễn <@{BGVAR_target_ban_id}> rời khỏi gia tộc vĩnh viễn. Không ai được phép vô lễ trước mặt Tiểu thư. <a:fox_SilvervaleAnimeGlasses:1571059663842185227> <:ui_crown_king:1574471981275811850>',
  ],
  banErr: [
    'Tiểu thư thứ lỗi, em chưa thể ban <@{BGVAR_target_ban_id}> do giới hạn quyền hạn hoặc ID không hợp lệ ạ. <a:su_sakura:1573411580366815302> <:ani_kannainspect:1571061723811807242>',
  ],
  unmuteOk: [
    'Tuân lệnh Tiểu thư. Em đã tháo phong ấn phát ngôn cho <@{BGVAR_target_unmute_id}>. Biết điều mà giữ chừng mực. <:ui_crown_king:1574471981275811850> <:fox_SilvervaleCool:1571059509642919966>',
    'Đã gỡ phạt im lặng cho <@{BGVAR_target_unmute_id}> theo ý Tiểu thư Fuyumi. <a:su_sparkle:1573411649543737426> <:fox_SilvervaleLove:1571059627968172054>',
  ],
  unmuteErr: [
    'Tiểu thư ơi, <@{BGVAR_target_unmute_id}> hiện không bị timeout hoặc không thể gỡ phạt lúc này ạ. <a:su_sakura:1573411580366815302>',
  ],
  muteOk: [
    'Tuân lệnh Tiểu thư Fuyumi. <@{BGVAR_target_mute_id}> đã bị khóa tiếng trong {BGVAR_mute_disp}. Trả lại sự yên tĩnh cho Người. <:ui_crown_king:1574471981275811850> <a:fox_SilvervaleAnimeGlasses:1571059663842185227>',
    'Giữ im lặng {BGVAR_mute_disp} đi nhé <@{BGVAR_target_mute_id}>. Lệnh của Tiểu thư là tối thượng. <:fox_SilvervaleCool:1571059509642919966>',
  ],
  muteDefaultOk: [
    'Tuân lệnh Tiểu thư Fuyumi. Em đã khóa miệng <@{BGVAR_target_mute_id}> 1 phút để giữ trật tự cho Người. <:ui_crown_king:1574471981275811850> <a:fox_SilvervaleAnimeGlasses:1571059663842185227>',
  ],
  muteErr: [
    'Tiểu thư ơi, kẻ này giữ quyền cao hơn em hoặc đã rời server nên em không khóa miệng được ạ. <a:su_sakura:1573411580366815302> <:ani_kannainspect:1571061723811807242>',
  ],
  kickOk: [
    'Tuân lệnh Tiểu thư. Đã trục xuất <@{BGVAR_target_kick_id}> khỏi server gọn ghẽ. <:ui_crown_king:1574471981275811850> <:fox_SilvervaleCool:1571059509642919966>',
    'Đã tiễn <@{BGVAR_target_kick_id}> ra ngoài theo chỉ thị của Tiểu thư Fuyumi. <a:fox_SilvervaleAnimeGlasses:1571059663842185227>',
  ],
  kickErr: [
    'Tiểu thư ơi, em không thể kick người này vì quyền hạn cao hơn hoặc họ đã rời server rồi ạ. <a:su_sakura:1573411580366815302>',
  ],
  purgeOk: [
    'Kênh đã được thanh lọc sạch sẽ theo lệnh Tiểu thư Fuyumi. Không gian lại gọn gàng như ý Người. <:ui_crown_king:1574471981275811850> <a:su_sparkle:1573411649543737426>',
    'Đã dọn sạch tin nhắn thừa. Xin Tiểu thư an tâm ạ. <a:su_sakura:1573411580366815302> <:fox_SilvervaleLove:1571059627968172054>',
  ],
  warnOk: [
    '<@{BGVAR_target_warn_id}>, đây là lời cảnh cáo chính thức theo lệnh Tiểu thư Fuyumi. Hãy giữ chừng mực trước khi bị xử lý nặng hơn. <:ui_crown_king:1574471981275811850> <a:fox_SilvervaleAnimeGlasses:1571059663842185227>',
  ],
  renameOk: [
    'Tuân lệnh Tiểu thư. Bảng tên kênh đã đổi thành **{BGVAR_new_channel_name}** ngay ngắn. <:ui_crown_king:1574471981275811850> <a:su_sparkle:1573411649543737426>',
  ],
  voiceOk: [
    'Tuân lệnh Tiểu thư Fuyumi. Em đã điều <@{BGVAR_target_voice_user}> sang phòng thoại chỉ định rồi ạ. <:ui_crown_king:1574471981275811850> <:fox_SilvervaleLove:1571059627968172054>',
  ],
  soiContent: 'Tuân lệnh Tiểu thư Fuyumi. Hồ sơ của <@{BGVAR_soi_user_id}> (`{BGVAR_soi_user_id}`):\n• **Biệt danh:** `{soi_data.response.nick}`\n• **Gia nhập SuMi:** `{soi_data.response.joined_at}`\n• **Timeout:** `{soi_data.response.communication_disabled_until}` <:ani_kannainspect:1571061723811807242> <:ui_crown_king:1574471981275811850>',
  fuyumiCanned: [
    'Em luôn túc trực bên cạnh Tiểu thư Fuyumi đây ạ. Người cần em giải quyết việc gì cứ lên tiếng. <:ui_crown_king:1574471981275811850> <:fox_SilvervaleLove:1571059627968172054>',
    'Tiểu thư vạn an. Em đang lắng nghe Người đây ạ. <a:su_sakura:1573411580366815302> <:fox_SilvervaleLove:1571059627968172054>',
    'Nhiễm Nhiễm nghe lệnh Tiểu thư Fuyumi. Có ai làm Người phật ý không ạ? <:ui_crown_king:1574471981275811850> <a:fox_SilvervaleAnimeGlasses:1571059663842185227>',
  ],
  fuyumiFallback: 'Tiểu thư thứ lỗi, đường truyền linh thức vừa gián đoạn một nhịp. Người gọi lại giúp em nhé. <a:su_sakura:1573411580366815302> <:fox_SilvervaleLove:1571059627968172054>',
  otherModReject: [
    'Ngươi là ai mà dám ra lệnh cho ta? Quyền chấp pháp chỉ thuộc về duy nhất Tiểu thư Fuyumi. <:kawaii_SusSmirk:1571060303528198164> <:fox_SilvervaleCool:1571059509642919966>',
    'Không đủ tư cách. Ta chỉ nghe mệnh lệnh của Tiểu thư Fuyumi, đừng mất công sai bảo. <a:fox_SilvervaleAnimeGlasses:1571059663842185227>',
    'Khuyên ngươi biết mình biết ta. Ta không tiếp nhận lệnh hành pháp từ người ngoài. <:fox_SilvervaleCool:1571059509642919966>',
  ],
  otherFallback: 'Linh thức đang bận hoặc kết nối gián đoạn, thử gọi lại sau một nhịp. <:fox_SilvervaleCool:1571059509642919966>',
});

function cloneJson(val) {
  return JSON.parse(JSON.stringify(val));
}

function makeEdge(id, source, target, sourceHandle = 'action', targetHandle = 'action') {
  return {
    id,
    source,
    sourceHandle,
    target,
    targetHandle,
    type: 'custom',
  };
}

function makeConditionNode(id, title, description, baseValue, pos) {
  return {
    id,
    type: 'condition',
    position: pos,
    width: 310,
    height: 109,
    data: {
      node_options: { title, description, isActionBlock: false },
      data: {
        type: 'condition',
        condition_type: 'comparison',
        base_value: baseValue,
        multiple: false,
        target: { self: true },
        validated: true,
        linked: true,
      },
    },
  };
}

function makePatternChild(id, pattern, pos) {
  return {
    id,
    type: 'conditionChild',
    position: pos,
    width: 720,
    height: 96,
    data: {
      node_options: { type: 'comparison' },
      data: {
        type: 'matches_pattern',
        comparison_value: pattern,
        ignoreCase: true,
        validated: true,
      },
    },
  };
}

function makeElseChild(id, pos) {
  return {
    id,
    type: 'conditionChild',
    position: pos,
    width: 260,
    height: 91,
    data: {
      node_options: { type: 'comparison' },
      data: { type: 'else', validated: true },
    },
  };
}

function makeApiActionNode(id, { name, title, description, url, rawBody, timeoutMs = '50000' }, pos) {
  return {
    id,
    type: 'action',
    position: pos,
    width: 480,
    height: 109,
    data: {
      node_options: {
        title: title || 'Send an API Request',
        description: description || 'Call SuMi Backend API',
        isActionBlock: true,
      },
      data: {
        type: 'api_action',
        name,
        ephemeral: false,
        request_options: {
          method: 'POST',
          url,
          headers: [
            { key: 'Content-Type', value: 'application/json' },
            { key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' },
          ],
          params: [],
          body: [],
          rawBody,
          contentType: 'application/json',
          options: {
            excludeEmptyFields: true,
            replaceParams: true,
            replaceURL: true,
            replaceHeaders: true,
            replaceBody: true,
            jsonSafeVariables: true,
            bodyMode: 'raw',
            contentType: 'application/json',
            timeout: String(timeoutMs),
            failOnError: false,
          },
        },
        success_handles: false,
        validated: true,
        linked: true,
      },
    },
  };
}

function makeReplyMessageNode(id, { description, content, showTyping = true, replyToSender = true }, pos) {
  return {
    id,
    type: 'action',
    position: pos,
    width: 420,
    height: 109,
    data: {
      node_options: {
        title: 'Send or Edit a Message',
        description,
        value: 'advanced_message',
        isActionBlock: false,
      },
      data: {
        type: 'advanced_message',
        message: { content, embeds: [] },
        messageType: 'basic',
        target: { trigger_channel: true },
        ...(showTyping ? { show_typing: true, typing_seconds: '1' } : {}),
        ...(replyToSender ? { reply_to_message_id: '{event_message_id}' } : {}),
        validated: true,
        linked: true,
      },
    },
  };
}

function makeRandomReplyNode(id, description, messages, pos) {
  return {
    id,
    type: 'action',
    position: pos,
    width: 300,
    height: 91,
    data: {
      node_options: {
        title: 'Random Reply',
        description,
        isActionBlock: false,
      },
      data: {
        type: 'random_reply',
        messages: [...messages],
        validated: true,
        linked: true,
      },
    },
  };
}

function removeNodesAndEdges(elements, idsToRemove) {
  const removeSet = new Set(idsToRemove);
  return elements.filter((el) => {
    if (!el) return false;
    if (el.source && el.target) {
      return !removeSet.has(el.source) && !removeSet.has(el.target);
    }
    return !removeSet.has(el.id);
  });
}

function updateNodePattern(elements, id, pattern) {
  const node = elements.find((e) => !e.source && e.id === id);
  if (node?.data?.data) {
    node.data.data.comparison_value = pattern;
    node.data.data.validated = true;
  }
}

function updateRandomReply(elements, id, messages) {
  const node = elements.find((e) => !e.source && e.id === id);
  if (node?.data?.data) {
    node.data.data.messages = [...messages];
    node.data.data.validated = true;
  }
}

function updateExtractRegex(elements, id, search) {
  const node = elements.find((e) => !e.source && e.id === id);
  if (node?.data?.data?.operation) {
    node.data.data.operation.search = search;
    node.data.data.validated = true;
  }
}

/**
 * Pure builder/transformer: nâng cấp event `Nhiễm Nhiễm — AI Mention` từ live/backup tree.
 */
export function buildUpgradedAiMentionEvent(liveEvent) {
  if (!liveEvent?.compressed_tree) {
    throw new Error('Missing liveEvent.compressed_tree for Nhiễm Nhiễm — AI Mention');
  }
  const rawJson = LZString.decompressFromBase64(liveEvent.compressed_tree);
  if (!rawJson) {
    throw new Error('Failed to LZString.decompressFromBase64 liveEvent.compressed_tree');
  }
  let els = cloneJson(JSON.parse(rawJson));

  // 1. Gỡ các node cũ chết / leak key / 401 / fake wait / bracket stripper / old AI chains
  // Đồng thời gỡ các node đã tạo bởi v2.3/v2.5 để buildUpgradedAiMentionEvent luôn idempotent 100% trên cả backup lẫn live tree
  const obsoleteNodeIds = [
    'act_tier0b_fetch_msg',
    'cond_tier0b_reply_guard',
    'conChild_tier0b_bot_nonplain_reply',
    '$else_tier0b_allow',
    'act_fuyumi_reset_mem_var',
    'act_fuyumi_reset_api',
    'cond_fuyumi_reset_fb',
    'conChild_fuyumi_reset_fb_err',
    '$else_fuyumi_reset_ok',
    'act_fuyumi_reset_mem_confirm',
    'act_fuyumi_reset_send_ok',
    'cond_fuyumi_is_warn',
    'conChild_fuyumi_warn_true',
    '$else_fuyumi_not_warn',
    'act_warn_extract_id',
    'act_warn_confirm_ok',
    'act_fuyumi_wait_ai',
    'act_fuyumi_api_gemini',
    'act_fuyumi_ai_api',
    'cond_fuyumi_check_ignore',
    'conChild_fuyumi_ignore_stop',
    '$else_fuyumi_not_ignore',
    'act_fuyumi_extract_ai',
    'act_fuyumi_sanitize_emotes',
    'cond_fuyumi_check_fallback',
    'conChild_fuyumi_fb_err',
    '$else_fuyumi_fb_ok',
    'act_fuyumi_send_fb',
    'act_fuyumi_send_ai',
    'act_fuyumi_update_context',
    'conChild_other_c2a_true',
    'conChild_other_c2a_user_mod',
    'conChild_other_c2a_chan_mod',
    'act_other_wait_ai',
    'act_other_api_gemini',
    'act_other_ai_api',
    'cond_other_check_ignore',
    'conChild_other_ignore_stop',
    '$else_other_not_ignore',
    'act_other_extract_ai',
    'act_other_sanitize_emotes',
    'cond_other_check_fallback',
    'conChild_other_fb_err',
    '$else_other_fb_ok',
    'act_other_send_fb',
    'act_other_send_ai',
  ];
  els = removeNodesAndEdges(els, obsoleteNodeIds);

  // 1b. Ver 2.5 Hotfix: Siết cond_tier0_mention CHỈ kiểm tra {event_message_content} khớp tag tường minh <@!?916469360401453067>
  // Loại bỏ hoàn toàn {event_message_reply_to} & bare 916469360401453067 để không tự reply khi user Reply kết quả slash command!
  const tier0CondNode = els.find((e) => !e.source && e.id === 'cond_tier0_mention');
  if (tier0CondNode?.data?.data) {
    tier0CondNode.data.data.base_value = '{event_message_content}';
    tier0CondNode.data.data.validated = true;
  }
  updateNodePattern(els, 'conChild_tier0_mention_true', EXPLICIT_BOT_MENTION_PATTERN);

  // Nối thẳng conChild_tier0_mention_true -> cond_tier1_author (bỏ qua 401 fetch_msg)
  els = els.filter((e) => !(e.source === 'conChild_tier0_mention_true' && e.target === 'cond_tier1_author'));
  els.push(makeEdge('e_tier0_direct_tier1', 'conChild_tier0_mention_true', 'cond_tier1_author'));

  // 2. Siết chặt toàn bộ regex điều kiện moderation & bảo vệ Fuyumi immunity ở tầng trích xuất ID
  updateNodePattern(els, 'conChild_fuyumi_reset_true', MOD_COMMAND_REGEXES.reset_memory);
  updateNodePattern(els, 'conChild_fuyumi_unban_true', MOD_COMMAND_REGEXES.unban);
  updateNodePattern(els, 'conChild_fuyumi_ban_true', MOD_COMMAND_REGEXES.ban);
  updateNodePattern(els, 'conChild_fuyumi_unmute_true', MOD_COMMAND_REGEXES.unmute);
  updateNodePattern(els, 'conChild_fuyumi_mute_true', MOD_COMMAND_REGEXES.mute);
  updateNodePattern(els, 'conChild_fuyumi_kick_true', MOD_COMMAND_REGEXES.kick);
  updateNodePattern(els, 'conChild_fuyumi_purge_true', MOD_COMMAND_REGEXES.purge);
  updateNodePattern(els, 'conChild_fuyumi_rename_true', MOD_COMMAND_REGEXES.rename);
  updateNodePattern(els, 'conChild_fuyumi_voice_true', MOD_COMMAND_REGEXES.voice_move);
  updateNodePattern(els, 'conChild_fuyumi_soi_true', MOD_COMMAND_REGEXES.soi);

  // Chặn tự nhắm vào bot hoặc Tiểu thư Fuyumi trong mọi thao tác trừng phạt
  updateExtractRegex(els, 'act_ban_extract_id', TARGET_EXTRACT_EXACT_SAFE);
  updateExtractRegex(els, 'act_mute_extract_id', TARGET_EXTRACT_EXACT_SAFE);
  updateExtractRegex(els, 'act_kick_extract_id', TARGET_EXTRACT_EXACT_SAFE);
  updateExtractRegex(els, 'act_unban_extract_id', TARGET_EXTRACT_ALLOW_FUYUMI);
  updateExtractRegex(els, 'act_unmute_extract_id', TARGET_EXTRACT_ALLOW_FUYUMI);
  updateExtractRegex(els, 'act_voice_extract_user', TARGET_EXTRACT_ALLOW_FUYUMI);
  updateExtractRegex(els, 'act_soi_extract_id', TARGET_EXTRACT_ALLOW_FUYUMI);

  // 3. Viết lại lời thoại mod/soi/canned sang phong thái Cold/Slay + 1-2 custom emotes (0 Unicode)
  updateRandomReply(els, 'act_unban_confirm_ok', COLD_SLAY_REPLIES.unbanOk);
  updateRandomReply(els, 'act_unban_confirm_err', COLD_SLAY_REPLIES.unbanErr);
  updateRandomReply(els, 'act_ban_confirm_ok', COLD_SLAY_REPLIES.banOk);
  updateRandomReply(els, 'act_ban_confirm_err', COLD_SLAY_REPLIES.banErr);
  updateRandomReply(els, 'act_unmute_confirm_ok', COLD_SLAY_REPLIES.unmuteOk);
  updateRandomReply(els, 'act_unmute_confirm_err', COLD_SLAY_REPLIES.unmuteErr);
  updateRandomReply(els, 'act_mute_confirm_ok', COLD_SLAY_REPLIES.muteOk);
  updateRandomReply(els, 'act_mute_confirm_default_ok', COLD_SLAY_REPLIES.muteDefaultOk);
  updateRandomReply(els, 'act_mute_confirm_err', COLD_SLAY_REPLIES.muteErr);
  updateRandomReply(els, 'act_kick_confirm_ok', COLD_SLAY_REPLIES.kickOk);
  updateRandomReply(els, 'act_kick_confirm_err', COLD_SLAY_REPLIES.kickErr);
  updateRandomReply(els, 'act_purge_confirm_ok', COLD_SLAY_REPLIES.purgeOk);
  updateRandomReply(els, 'act_rename_confirm_ok', COLD_SLAY_REPLIES.renameOk);
  updateRandomReply(els, 'act_voice_confirm_ok', COLD_SLAY_REPLIES.voiceOk);
  updateRandomReply(els, 'act_fuyumi_canned_random', COLD_SLAY_REPLIES.fuyumiCanned);
  updateRandomReply(els, 'act_other_mod_reject', COLD_SLAY_REPLIES.otherModReject);

  const soiCardNode = els.find((e) => !e.source && e.id === 'act_send_soi_card');
  if (soiCardNode?.data?.data?.message) {
    soiCardNode.data.data.message.content = COLD_SLAY_REPLIES.soiContent;
    soiCardNode.data.data.validated = true;
  }

  // 4. Bổ sung nhánh Warn cho Tiểu thư Fuyumi trước Soi (nối $else_fuyumi_not_voice_move -> cond_fuyumi_is_warn -> cond_fuyumi_is_soi)
  els = els.filter((e) => !(e.source === '$else_fuyumi_not_voice_move' && e.target === 'cond_fuyumi_is_soi'));
  els.push(
    makeConditionNode('cond_fuyumi_is_warn', 'Comparison Condition', 'Check if command is Warn', '{event_message_content}', { x: 10900, y: 5650 }),
    makePatternChild('conChild_fuyumi_warn_true', MOD_COMMAND_REGEXES.warn, { x: 10300, y: 5860 }),
    makeElseChild('$else_fuyumi_not_warn', { x: 11250, y: 5860 }),
    {
      id: 'act_warn_extract_id',
      type: 'action',
      position: { x: 10300, y: 6070 },
      width: 280,
      height: 109,
      data: {
        node_options: { title: 'Manipulate String', description: 'Extract Warn Target ID', isActionBlock: false },
        data: {
          type: 'string_manipulation',
          success_handles: false,
          string: '{event_message_content}',
          variable: 'BGVAR_target_warn_id',
          operation: {
            type: 'regexReplace',
            search: TARGET_EXTRACT_EXACT_SAFE,
            replace: '$1$2',
            flags: 'g',
          },
          validated: true,
          linked: true,
        },
      },
    },
    makeRandomReplyNode('act_warn_confirm_ok', 'Send cold/slay formal warn notice', COLD_SLAY_REPLIES.warnOk, { x: 10300, y: 6280 }),
    makeEdge('e_fuyumi_to_warn', '$else_fuyumi_not_voice_move', 'cond_fuyumi_is_warn'),
    makeEdge('e_fuyumi_warn_true', 'cond_fuyumi_is_warn', 'conChild_fuyumi_warn_true'),
    makeEdge('e_fuyumi_warn_else', 'cond_fuyumi_is_warn', '$else_fuyumi_not_warn'),
    makeEdge('e_warn_extract', 'conChild_fuyumi_warn_true', 'act_warn_extract_id'),
    makeEdge('e_warn_reply', 'act_warn_extract_id', 'act_warn_confirm_ok'),
    makeEdge('e_warn_to_soi', '$else_fuyumi_not_warn', 'cond_fuyumi_is_soi'),
  );

  // 5. Nhánh Reset Memory của Fuyumi gọi Backend PostgreSQL `POST /api/ai/reset-memory`
  const resetBody = JSON.stringify({ userId: '{event_user_id}' });
  els.push(
    makeApiActionNode(
      'act_fuyumi_reset_api',
      {
        name: 'fuyumi_reset_res',
        title: 'Send an API Request',
        description: 'Reset Fuyumi 3-Tier AI Memory on Backend',
        url: 'https://api.thodong.com/api/ai/reset-memory',
        rawBody: resetBody,
        timeoutMs: '15000',
      },
      { x: 640, y: 2229 },
    ),
    makeConditionNode(
      'cond_fuyumi_reset_fb',
      'Comparison Condition',
      'Check if reset-memory API returned reply',
      '{fuyumi_reset_res.response.reply}',
      { x: 640, y: 2420 },
    ),
    makePatternChild(
      'conChild_fuyumi_reset_fb_err',
      '^\\s*$|fuyumi_reset_res\\.response\\.reply',
      { x: 380, y: 2620 },
    ),
    makeElseChild('$else_fuyumi_reset_ok', { x: 900, y: 2620 }),
    makeRandomReplyNode(
      'act_fuyumi_reset_mem_confirm',
      'Send cold/slay reset fallback confirmation',
      COLD_SLAY_REPLIES.resetMemConfirm,
      { x: 380, y: 2820 },
    ),
    makeReplyMessageNode(
      'act_fuyumi_reset_send_ok',
      {
        description: 'Send backend reset confirmation to Fuyumi',
        content: '{fuyumi_reset_res.response.reply}',
        showTyping: true,
        replyToSender: true,
      },
      { x: 900, y: 2820 },
    ),
    makeEdge('e_fuyumi_do_reset_api', 'conChild_fuyumi_reset_true', 'act_fuyumi_reset_api'),
    makeEdge('e_fuyumi_reset_check', 'act_fuyumi_reset_api', 'cond_fuyumi_reset_fb'),
    makeEdge('e_fuyumi_reset_fb_err', 'cond_fuyumi_reset_fb', 'conChild_fuyumi_reset_fb_err'),
    makeEdge('e_fuyumi_reset_fb_ok', 'cond_fuyumi_reset_fb', '$else_fuyumi_reset_ok'),
    makeEdge('e_fuyumi_reset_do_fb', 'conChild_fuyumi_reset_fb_err', 'act_fuyumi_reset_mem_confirm'),
    makeEdge('e_fuyumi_reset_do_ok', '$else_fuyumi_reset_ok', 'act_fuyumi_reset_send_ok'),
  );

  // 6. Nhánh Fuyumi AI Mention gọi Backend `POST /api/ai/mention` (45-50s timeout, Show typing first)
  const mentionRawBody = JSON.stringify({
    userId: '{event_user_id}',
    username: '{user_displayName}',
    channelId: '{event_message_channel_id}',
    messageId: '{event_message_id}',
    message: '{event_message_content}',
    replyToUserId: '{event_message_reply_to}',
  });

  els.push(
    makeApiActionNode(
      'act_fuyumi_ai_api',
      {
        name: 'fuyumi_ai_res',
        title: 'Send an API Request',
        description: 'Call SuMi Backend AI Mention (Fuyumi)',
        url: 'https://api.thodong.com/api/ai/mention',
        rawBody: mentionRawBody,
        timeoutMs: '50000',
      },
      { x: 12161, y: 6680 },
    ),
    makeConditionNode(
      'cond_fuyumi_check_ignore',
      'Comparison Condition',
      'Silent-stop if backend returns __IGNORE__',
      '{fuyumi_ai_res.response.reply_content}',
      { x: 12257, y: 6880 },
    ),
    makePatternChild(
      'conChild_fuyumi_ignore_stop',
      IGNORE_SENTINEL_PATTERN,
      { x: 11780, y: 7060 },
    ),
    makeElseChild('$else_fuyumi_not_ignore', { x: 12450, y: 7060 }),
    makeConditionNode(
      'cond_fuyumi_check_fallback',
      'Comparison Condition',
      'Check if backend AI reply exists',
      '{fuyumi_ai_res.response.reply}',
      { x: 12450, y: 7260 },
    ),
    makePatternChild(
      'conChild_fuyumi_fb_err',
      '^\\s*$|fuyumi_ai_res\\.response\\.reply',
      { x: 12060, y: 7460 },
    ),
    makeElseChild('$else_fuyumi_fb_ok', { x: 12720, y: 7460 }),
    makeReplyMessageNode(
      'act_fuyumi_send_fb',
      {
        description: 'Send Fuyumi AI Fallback',
        content: COLD_SLAY_REPLIES.fuyumiFallback,
        showTyping: true,
        replyToSender: true,
      },
      { x: 12060, y: 7670 },
    ),
    makeReplyMessageNode(
      'act_fuyumi_send_ai',
      {
        description: 'Send Fuyumi AI Reply from Backend',
        content: '{fuyumi_ai_res.response.reply}',
        showTyping: true,
        replyToSender: true,
      },
      { x: 12720, y: 7670 },
    ),
    makeEdge('e_fuyumi_to_ai_api', '$else_fuyumi_c1b', 'act_fuyumi_ai_api'),
    makeEdge('e_fuyumi_to_ignore_check', 'act_fuyumi_ai_api', 'cond_fuyumi_check_ignore'),
    makeEdge('e_fuyumi_ignore_stop', 'cond_fuyumi_check_ignore', 'conChild_fuyumi_ignore_stop'),
    makeEdge('e_fuyumi_not_ignore', 'cond_fuyumi_check_ignore', '$else_fuyumi_not_ignore'),
    makeEdge('e_fuyumi_to_ai_fb_check', '$else_fuyumi_not_ignore', 'cond_fuyumi_check_fallback'),
    makeEdge('e_fuyumi_fb_err', 'cond_fuyumi_check_fallback', 'conChild_fuyumi_fb_err'),
    makeEdge('e_fuyumi_fb_ok', 'cond_fuyumi_check_fallback', '$else_fuyumi_fb_ok'),
    makeEdge('e_fuyumi_do_fb', 'conChild_fuyumi_fb_err', 'act_fuyumi_send_fb'),
    makeEdge('e_fuyumi_do_send_ai', '$else_fuyumi_fb_ok', 'act_fuyumi_send_ai'),
  );

  // 7. Nhánh Non-Fuyumi: tách 2 điều kiện mod guard sạch <= 500 ký tự + gọi Backend `POST /api/ai/mention`
  els.push(
    makePatternChild('conChild_other_c2a_user_mod', MOD_COMMAND_REGEXES.other_user_mod, { x: 5200, y: 2008 }),
    makePatternChild('conChild_other_c2a_chan_mod', MOD_COMMAND_REGEXES.other_chan_mod, { x: 6020, y: 2008 }),
    makeEdge('e_others_c2a_user', 'cond_other_c2a', 'conChild_other_c2a_user_mod'),
    makeEdge('e_others_c2a_chan', 'cond_other_c2a', 'conChild_other_c2a_chan_mod'),
    makeEdge('e_others_user_reject', 'conChild_other_c2a_user_mod', 'act_other_mod_reject'),
    makeEdge('e_others_chan_reject', 'conChild_other_c2a_chan_mod', 'act_other_mod_reject'),
    makeApiActionNode(
      'act_other_ai_api',
      {
        name: 'other_ai_res',
        title: 'Send an API Request',
        description: 'Call SuMi Backend AI Mention (Members)',
        url: 'https://api.thodong.com/api/ai/mention',
        rawBody: mentionRawBody,
        timeoutMs: '50000',
      },
      { x: 6950, y: 2240 },
    ),
    makeConditionNode(
      'cond_other_check_ignore',
      'Comparison Condition',
      'Silent-stop if backend returns __IGNORE__ for member',
      '{other_ai_res.response.reply_content}',
      { x: 7020, y: 2440 },
    ),
    makePatternChild(
      'conChild_other_ignore_stop',
      IGNORE_SENTINEL_PATTERN,
      { x: 6550, y: 2620 },
    ),
    makeElseChild('$else_other_not_ignore', { x: 7220, y: 2620 }),
    makeConditionNode(
      'cond_other_check_fallback',
      'Comparison Condition',
      'Check if backend AI reply exists for member',
      '{other_ai_res.response.reply}',
      { x: 7220, y: 2820 },
    ),
    makePatternChild(
      'conChild_other_fb_err',
      '^\\s*$|other_ai_res\\.response\\.reply',
      { x: 6850, y: 3030 },
    ),
    makeElseChild('$else_other_fb_ok', { x: 7480, y: 3030 }),
    makeReplyMessageNode(
      'act_other_send_fb',
      {
        description: 'Send Others AI Fallback',
        content: COLD_SLAY_REPLIES.otherFallback,
        showTyping: true,
        replyToSender: true,
      },
      { x: 6850, y: 3250 },
    ),
    makeReplyMessageNode(
      'act_other_send_ai',
      {
        description: 'Send Others AI Reply from Backend',
        content: '{other_ai_res.response.reply}',
        showTyping: true,
        replyToSender: true,
      },
      { x: 7480, y: 3250 },
    ),
    makeEdge('e_others_to_ai_api', '$else_other_c2a', 'act_other_ai_api'),
    makeEdge('e_others_to_ignore_check', 'act_other_ai_api', 'cond_other_check_ignore'),
    makeEdge('e_others_ignore_stop', 'cond_other_check_ignore', 'conChild_other_ignore_stop'),
    makeEdge('e_others_not_ignore', 'cond_other_check_ignore', '$else_other_not_ignore'),
    makeEdge('e_others_to_ai_fb_check', '$else_other_not_ignore', 'cond_other_check_fallback'),
    makeEdge('e_others_fb_err', 'cond_other_check_fallback', 'conChild_other_fb_err'),
    makeEdge('e_others_fb_ok', 'cond_other_check_fallback', '$else_other_fb_ok'),
    makeEdge('e_others_do_fb', 'conChild_other_fb_err', 'act_other_send_fb'),
    makeEdge('e_others_do_send_ai', '$else_other_fb_ok', 'act_other_send_ai'),
  );

  // Dedupe any accidental duplicate edge IDs while preserving order
  const seenEdgeIds = new Set();
  const finalElements = [];
  for (const el of els) {
    if (el.source && el.target) {
      if (seenEdgeIds.has(el.id)) continue;
      seenEdgeIds.add(el.id);
    }
    finalElements.push(el);
  }

  // Strict validation
  const graphErrors = validateGraph(finalElements);
  const regexErrors = [];
  for (const el of finalElements) {
    if (el.type === 'conditionChild' && (el.data?.data?.type === 'matches_pattern' || el.data?.data?.type === 'not_matches_pattern')) {
      for (const rErr of validateRegexSafety(el.data.data.comparison_value)) {
        regexErrors.push(`Node ${el.id}: ${rErr}`);
      }
    }
    if (el.type === 'action' && el.data?.data?.type === 'string_manipulation' && el.data.data.operation?.type === 'regexReplace') {
      const s = String(el.data.data.operation.search || '');
      if (/[{}]/.test(s)) regexErrors.push(`Node ${el.id}: string_manipulation contains { or }`);
      try {
        new RegExp(s.trim(), el.data.data.operation.flags || 'g');
      } catch (err) {
        regexErrors.push(`Node ${el.id}: invalid regexReplace (${err.message})`);
      }
    }
  }

  const jsonStr = JSON.stringify(finalElements);
  if (/AIza[A-Za-z0-9_-]{20,}|AQ\.[A-Za-z0-9_-]{20,}/.test(jsonStr)) {
    throw new Error('SECURITY VIOLATION: Gemini API key leaked inside built BotGhost tree');
  }
  if (UNICODE_EMOJI_RE.test(jsonStr)) {
    throw new Error('VALIDATION ERROR: Built BotGhost tree contains forbidden Unicode emoji');
  }
  if (graphErrors.length > 0 || regexErrors.length > 0) {
    throw new Error(`Validation failed: ${JSON.stringify({ graphErrors, regexErrors })}`);
  }

  return {
    name: liveEvent.name || AI_MENTION_EVENT_NAME,
    int_id: liveEvent.int_id || AI_MENTION_EVENT_ID,
    type: liveEvent.type || 'messageCreate',
    groupId: liveEvent.groupId ?? null,
    elements: finalElements,
    nodesCount: finalElements.filter((e) => !e.source).length,
    edgesCount: finalElements.filter((e) => e.source).length,
    compressedSizeBytes: LZString.compressToBase64(jsonStr).length,
  };
}

function isEdgeCdpOnline(timeoutMs = 2500) {
  return new Promise((resolve) => {
    const req = http.get(CDP_LIST_URL, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const tabs = JSON.parse(data);
          resolve(Array.isArray(tabs) && tabs.some((t) => t?.type === 'page' && String(t?.url || '').includes('botghost.com')));
        } catch {
          resolve(false);
        }
      });
    });
    req.on('error', () => resolve(false));
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function fetchLiveAiMentionEventFromCdp() {
  const raw = await cdpEval(`(() => {
    const rootEl = document.getElementById('root') || document.body;
    const rk = Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
    if (!rk) throw new Error('React root container not found');
    const q = [rootEl[rk]], seen = new Set();
    let store = null;
    while (q.length) {
      const n = q.shift();
      if (!n || seen.has(n)) continue;
      seen.add(n);
      if (n.memoizedProps?.store?.getState || n.stateNode?.getState) {
        store = n.memoizedProps?.store || n.stateNode;
        break;
      }
      if (n.child) q.push(n.child);
      if (n.sibling) q.push(n.sibling);
    }
    if (!store) throw new Error('BotGhost Redux store not found');
    const events = store.getState().data.bot.commands?.custom_events?.events || [];
    const entries = Array.isArray(events) ? events.map((ev, i) => [i, ev]) : Object.entries(events);
    const hit = entries.find(([, ev]) => ev && (ev.int_id === '${AI_MENTION_EVENT_ID}' || String(ev.name || '').includes('AI Mention')));
    if (!hit) throw new Error('Live AI Mention event not found in Redux store');
    return JSON.stringify({ index: hit[0], ev: hit[1], last_save: store.getState().data.bot.last_save || null });
  })()`, CDP_TIMEOUT_MS);
  return JSON.parse(raw);
}

async function applyEventViaCdp(built) {
  await cdpEval(`(async () => {
    const rootEl = document.getElementById('root') || document.body;
    const rk = Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
    const q = [rootEl[rk]], seen = new Set();
    let hasCb = false;
    while (q.length) {
      const n = q.shift();
      if (!n || seen.has(n)) continue;
      seen.add(n);
      if (n.stateNode && typeof n.stateNode.validateSave === 'function') { hasCb = true; break; }
      if (n.child) q.push(n.child);
      if (n.sibling) q.push(n.sibling);
    }
    if (hasCb) return true;
    window.history.pushState({}, '', '/dashboard/customevents');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await new Promise(r => setTimeout(r, 1500));
    const openBtn = [...document.querySelectorAll('button')].find(b => /Open builder|Start building/i.test(b.innerText || ''));
    if (openBtn) openBtn.click();
    await new Promise(r => setTimeout(r, 2000));
    return true;
  })()`, CDP_TIMEOUT_MS);

  const payloadStr = JSON.stringify({
    name: built.name,
    int_id: built.int_id,
    type: built.type,
    groupId: built.groupId,
    elements: built.elements,
  });

  const browserFn = async function (pStr) {
    const cfg = JSON.parse(pStr);
    const rootEl = document.getElementById('root') || document.body;
    const rk = Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
    const findInFiber = (pred) => {
      const q = [rootEl[rk]], seen = new Set();
      while (q.length) {
        const n = q.shift();
        if (!n || seen.has(n)) continue;
        seen.add(n);
        const r = pred(n);
        if (r) return r;
        if (n.child) q.push(n.child);
        if (n.sibling) q.push(n.sibling);
      }
      return null;
    };
    const store = findInFiber(n => n.memoizedProps?.store?.getState ? n.memoizedProps.store : (n.stateNode?.getState ? n.stateNode : null));
    const cb = findInFiber(n => n.stateNode && typeof n.stateNode.validateSave === 'function' && typeof n.stateNode.buildCommand === 'function' ? n.stateNode : null);
    if (!store || !cb) return { ok: false, error: 'Missing store or CommandBuilder' };

    const events = store.getState().data.bot.commands?.custom_events?.events || [];
    let targetIdx = null;
    let existingItem = null;
    if (Array.isArray(events)) {
      const idx = events.findIndex(x => x && (x.int_id === cfg.int_id || x.name === cfg.name));
      if (idx >= 0) { targetIdx = idx; existingItem = events[idx]; }
    } else {
      const entry = Object.entries(events).find(([, x]) => x && (x.int_id === cfg.int_id || x.name === cfg.name));
      if (entry) { targetIdx = Number.isNaN(Number(entry[0])) ? entry[0] : Number(entry[0]); existingItem = entry[1]; }
    }
    if (targetIdx === null) return { ok: false, error: 'Target event not found in Redux store' };

    cb.props.setBuilderMode({
      mode: 'event',
      type: cfg.type || existingItem?.type || 'messageCreate',
      components: { Guild: true, Channel: true, User: true, Member: true, Music: true },
    });
    cb.props.setBuilderIndex(targetIdx);
    store.dispatch({ type: 'SET_GROUP_ID', payload: existingItem?.groupId ?? cfg.groupId ?? null });
    cb.props.setSelected(null);
    cb.props.setElements(cfg.elements);
    await new Promise(r => setTimeout(r, 320));

    document.querySelector('.react-flow__controls-fitview')?.click();
    await new Promise(r => setTimeout(r, 150));

    const firstAction = cfg.elements.find(e => e.type === 'action' && e.data?.data?.type === 'api_action');
    if (firstAction) {
      cb.props.setSelected(String(firstAction.id));
      await new Promise(r => setTimeout(r, 80));
      cb.props.setSelected(null);
      await new Promise(r => setTimeout(r, 80));
    }

    const probBtn = [...document.querySelectorAll('button')].find(b => /Problems|No problems/i.test(b.innerText || ''));
    const probText = probBtn ? probBtn.innerText.trim().replace(/\s+/g, ' ') : null;
    const canSave = cb.validateSave();
    if (!canSave || !probText || !/No problems/i.test(probText) || /Problems\s+[1-9]/.test(probText)) {
      return { ok: false, canSave, probText };
    }

    const beforeSave = store.getState().data.bot.last_save;
    const saveBtn = [...document.querySelectorAll('button')].find(b => /^Save Event$/i.test((b.innerText || '').trim()));
    if (saveBtn) saveBtn.click();
    else if (typeof cb.save === 'function') await cb.save();
    else return { ok: false, error: 'Save Event button missing' };

    for (let i = 0; i < 160; i++) {
      await new Promise(r => setTimeout(r, 250));
      const st = store.getState();
      if (st.data.bot.last_save !== beforeSave && (st.builder.builderSaveRequired ?? st.builder.saveRequired ?? false) === false) {
        return {
          ok: true,
          probText,
          canSave: cb.validateSave(),
          builderSaveRequired: false,
          afterSave: st.data.bot.last_save,
        };
      }
    }
    return { ok: false, timeout: true, probText, canSave };
  };

  return cdpEval(`(${browserFn.toString()})(${JSON.stringify(payloadStr)})`, CDP_SAVE_TIMEOUT_MS);
}

function loadOfflineLiveEvent() {
  const candidates = [
    PRE_AI_BACKUP_PATH,
    FALLBACK_BACKUP_PATH,
    path.resolve(ROOT, '../sumi-profile-backend/tmp/botghost_v2_3_pre_ai_backup.json'),
    path.resolve(ROOT, '../sumi-profile-backend/tmp/botghost_v2_2B_pre_apply_backup.json'),
  ];
  const srcPath = candidates.find((p) => fs.existsSync(p)) || FALLBACK_BACKUP_PATH;
  const raw = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
  const ev = raw.compressed_tree
    ? raw
    : (raw.event || []).find((e) => e.int_id === AI_MENTION_EVENT_ID || String(e.name || '').includes('AI Mention'));
  if (!ev) throw new Error(`AI Mention event not found in ${srcPath}`);
  return { source: srcPath, ev };
}

async function main() {
  const args = process.argv.slice(2);
  const doApply = args.includes('--apply');
  const offlineDry = args.includes('--offline-dry-run');

  if (offlineDry) {
    const { source, ev } = loadOfflineLiveEvent();
    const built = buildUpgradedAiMentionEvent(ev);
    console.log(JSON.stringify({
      mode: 'offline-dry-run',
      source: path.relative(ROOT, source),
      eventName: built.name,
      intId: built.int_id,
      totalElements: built.elements.length,
      nodesCount: built.nodesCount,
      edgesCount: built.edgesCount,
      compressedSizeBytes: built.compressedSizeBytes,
      errors: 0,
    }, null, 2));
    return;
  }

  const cdpOnline = await isEdgeCdpOnline();
  if (!cdpOnline) {
    if (doApply) throw new Error('BotGhost CDP (127.0.0.1:9222) is offline — cannot --apply');
    console.log('[deploy_v2_3_ai_mention_botghost] CDP offline; falling back to offline validation.');
    const { source, ev } = loadOfflineLiveEvent();
    const built = buildUpgradedAiMentionEvent(ev);
    console.log(JSON.stringify({
      mode: 'dry-run-offline-fallback',
      source: path.relative(ROOT, source),
      totalElements: built.elements.length,
      nodesCount: built.nodesCount,
      edgesCount: built.edgesCount,
      errors: 0,
    }, null, 2));
    return;
  }

  const live = await fetchLiveAiMentionEventFromCdp();
  const liveElements = JSON.parse(LZString.decompressFromBase64(live.ev.compressed_tree) || '[]');
  const built = buildUpgradedAiMentionEvent(live.ev);

  if (!doApply) {
    console.log(JSON.stringify({
      mode: 'dry-run-live-cdp',
      eventName: built.name,
      intId: built.int_id,
      liveLastSave: live.last_save,
      beforeElements: liveElements.length,
      afterElements: built.elements.length,
      nodesCount: built.nodesCount,
      edgesCount: built.edgesCount,
      compressedSizeBytes: built.compressedSizeBytes,
      errors: 0,
    }, null, 2));
    return;
  }

  fs.mkdirSync(path.dirname(PRE_AI_BACKUP_PATH), { recursive: true });
  fs.writeFileSync(PRE_AI_BACKUP_PATH, JSON.stringify({ ...live.ev, index: live.index }, null, 2), 'utf8');
  const saveRes = await applyEventViaCdp(built);
  console.log(JSON.stringify({ mode: 'apply', saveRes, totalElements: built.elements.length }, null, 2));
  if (!saveRes?.ok) {
    process.exitCode = 1;
  }
}

const isCli = (() => {
  if (!process.argv[1]) return false;
  const argPath = path.resolve(process.argv[1]);
  return process.platform === 'win32'
    ? argPath.toLowerCase() === __filename.toLowerCase()
    : argPath === __filename;
})();

if (isCli) {
  main().catch((err) => {
    console.error('[deploy_v2_3_ai_mention_botghost] ERROR:', err.message);
    process.exit(1);
  });
}
