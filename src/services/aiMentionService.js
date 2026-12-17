/**
 * src/services/aiMentionService.js
 * Hệ Thống AI Mention « Nhiễm Nhiễm » (Ver 2.3 Track 5):
 * - Brain chuyển hoàn toàn về Backend (không lộ Gemini API key trên BotGhost).
 * - 3-Tier PostgreSQL Memory (`ai_chat_messages`, `ai_user_memory`) + Fuyumi Priority Slots.
 * - Mini-RAG Knowledge Slicing (`aiKnowledgeBase.js`).
 * - Dynamic Thinking (`medium` vs `high`) + Selective Google Search Grounding (auto-degrade on 429).
 * - Persona: Cận vệ thanh lãnh trung thành tuyệt đối (dịu & tinh tế hơn riêng với Tiểu thư Fuyumi) / Lạnh lùng slay điềm tĩnh với người ngoài.
 * - Clamp 1–2 custom Discord emotes, 0 Unicode emoji, bảo toàn 100% `[...]` brackets, cắt an toàn `< 1.900` ký tự.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { supabase as _supabase } from '../config/supabase.js';
import { FUYUMI_USER_ID, NHIEM_NHIEM_BOT_ID } from '../data/catalog.js';
import {
  COLD_SLAY_EMOTES,
  selectRelevantKnowledgeSlices,
} from '../data/aiKnowledgeBase.js';
import { sanitizeUserId, pickCleanDisplayValue } from './profileService.js';

export { FUYUMI_USER_ID, NHIEM_NHIEM_BOT_ID };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let supabaseOverride;

export const AI_MENTION_COOLDOWN_MS = 3000;
export const AI_MAX_DISCORD_REPLY_LEN = 1890;
export const TIER1_CHANNEL_LIMIT = 10;
export const TIER2_USER_EXCHANGE_LIMIT = 8;
export const TIER2_USER_ROW_LIMIT = TIER2_USER_EXCHANGE_LIMIT * 2;
export const MAX_USER_FACTS_FUYUMI = 24;
export const MAX_USER_FACTS_DEFAULT = 12;

export const AI_MAX_CONTEXT_TOKENS = 30000;
export const DEFAULT_OPENAI_BASE_URL = 'https://api.shopdonk.com/v1';
export const DEFAULT_OPENAI_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_OPENAI_TIMEOUT_MS = 18000;
export const LIVE_OPENAI_TIMEOUT_FLOOR_MS = 22000;
export const AI_E2E_DEADLINE_MS = 38000;
export const EXPANDED_RAG_MAX_CHARS = 2900;
export const EXPANDED_RAG_MAX_SLICES = 3;
export const DEFAULT_OPENAI_REASONING_EFFORT = 'high';
export const EXPANDED_TIER1_CHANNEL_LIMIT = 24;
export const EXPANDED_TIER2_USER_EXCHANGE_LIMIT = 16;
export const EXPANDED_TIER2_USER_ROW_LIMIT = EXPANDED_TIER2_USER_EXCHANGE_LIMIT * 2;
export const EXPANDED_MAX_USER_FACTS_DEFAULT = 20;
export const EXPANDED_MAX_USER_FACTS_FUYUMI = 36;

export const VERIFIED_GEMINI_MODELS = Object.freeze([
  Object.freeze({ id: 'gemini-3-flash-preview', supportsThinking: true, thinkingLevel: 'low', maxOutputTokens: 4096, timeoutMs: 10000 }),
  Object.freeze({ id: 'gemini-3.1-flash-lite', supportsThinking: false, maxOutputTokens: 2048, timeoutMs: 8000 }),
  Object.freeze({ id: 'gemini-4-hydrogen', supportsThinking: true, thinkingLevel: 'low', maxOutputTokens: 4096, timeoutMs: 10000 }),
]);

const CUSTOM_EMOTE_TOKEN_RE = /<a?:[a-zA-Z0-9_]+:[0-9]+>/g;
const CUSTOM_EMOTE_CAPTURE_RE = /<(a?):([a-zA-Z0-9_]+):([0-9]+)>/g;
const BACKTICKED_CUSTOM_EMOTE_RE = /(?<!`)`{1,2}[ \t]*(<a?:[a-zA-Z0-9_]+:[0-9]+>)[ \t]*`{1,2}(?!`)/g;
// Preserve ★ (U+2605) so star ratings like Lv.100 10★ are never stripped
const UNICODE_PICTOGRAPH_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{2604}\u{2606}-\u{27BF}\u{1F1E6}-\u{1F1FF}\uFE0F\u20E3]|\p{Extended_Pictographic}/gu;
const RAW_SHORTCODE_RE = /(?<!<a?)(?<![a-zA-Z0-9/]):[a-zA-Z_][a-zA-Z0-9_]{1,31}:(?![0-9]*>)/g;
const PROTECTED_TRUNCATE_TOKEN_RE = /<a?:[a-zA-Z0-9_]+:[0-9]+>|<(?:@!?|@&|#)[0-9]+>|<t:[0-9]+(?::[a-zA-Z])?>|\[[^\]\n]{1,64}\]/g;

export const UPSTREAM_CONTENT_FILTER_RE = /\[content filtered\]|did not pass our automated check/i;

export function isUpstreamContentFiltered(text) {
  return UPSTREAM_CONTENT_FILTER_RE.test(String(text ?? ''));
}

// Canonical Discord custom emote lookup (by snowflake ID & lowercase name) so dropped `a` prefixes on animated emotes are restored automatically
const CANONICAL_EMOTE_BY_ID = new Map();
const CANONICAL_EMOTE_BY_NAME = new Map();
try {
  const emojiMapPath = path.resolve(__dirname, '../config/custom_emojis.json');
  if (fs.existsSync(emojiMapPath)) {
    const rawEmojiMap = JSON.parse(fs.readFileSync(emojiMapPath, 'utf8'));
    for (const [k, rec] of Object.entries(rawEmojiMap || {})) {
      if (!rec || typeof rec !== 'object') continue;
      const id = String(rec.id || '').trim();
      const name = String(rec.name || k || '').trim();
      const tag = typeof rec.tag === 'string' && /^<a?:[a-zA-Z0-9_]+:[0-9]+>$/.test(rec.tag)
        ? rec.tag
        : (id && name ? `<${rec.animated ? 'a' : ''}:${name}:${id}>` : '');
      if (!tag) continue;
      if (id && !CANONICAL_EMOTE_BY_ID.has(id)) CANONICAL_EMOTE_BY_ID.set(id, tag);
      if (name && !CANONICAL_EMOTE_BY_NAME.has(name.toLowerCase())) {
        CANONICAL_EMOTE_BY_NAME.set(name.toLowerCase(), tag);
      }
      if (k && !CANONICAL_EMOTE_BY_NAME.has(k.toLowerCase())) {
        CANONICAL_EMOTE_BY_NAME.set(k.toLowerCase(), tag);
      }
    }
  }
} catch {
  // Fallback safely to COLD_SLAY_EMOTES below
}
for (const e of COLD_SLAY_EMOTES) {
  if (!e?.tag) continue;
  if (e.id) CANONICAL_EMOTE_BY_ID.set(String(e.id), e.tag);
  if (e.key) CANONICAL_EMOTE_BY_NAME.set(String(e.key).toLowerCase(), e.tag);
}

const COOLDOWN_TTL_MS = 5 * 60 * 1000;
const COOLDOWN_MAX_ENTRIES = 2000;
const userCooldownMap = new Map();
let lastCooldownPruneMs = 0;
let memAiStore = null;

function pruneCooldownMap(nowMs) {
  if (
    userCooldownMap.size === 0
    || (userCooldownMap.size <= COOLDOWN_MAX_ENTRIES && Math.abs(nowMs - lastCooldownPruneMs) < 60_000)
  ) {
    return;
  }
  lastCooldownPruneMs = nowMs;
  for (const [uid, ts] of userCooldownMap.entries()) {
    if (nowMs - ts > COOLDOWN_TTL_MS || ts > nowMs + 60_000) {
      userCooldownMap.delete(uid);
    }
  }
  while (userCooldownMap.size > COOLDOWN_MAX_ENTRIES) {
    const oldestKey = userCooldownMap.keys().next().value;
    if (oldestKey === undefined) break;
    userCooldownMap.delete(oldestKey);
  }
}

export function __getCooldownMapSizeForTest() {
  return userCooldownMap.size;
}

export function __setSupabaseMockForAiMention(mockClient) {
  supabaseOverride = mockClient;
}

export function __resetAiMentionTestStore(seed = null) {
  userCooldownMap.clear();
  lastCooldownPruneMs = 0;
  if (seed === null) {
    memAiStore = null;
    supabaseOverride = undefined;
    return;
  }
  const memories = new Map();
  if (seed?.memories && typeof seed.memories === 'object') {
    for (const [uid, row] of Object.entries(seed.memories)) {
      memories.set(String(uid), {
        user_id: String(uid),
        facts_json: Array.isArray(row?.facts_json) ? [...row.facts_json] : [],
        summary: String(row?.summary || ''),
        updated_at: row?.updated_at || new Date().toISOString(),
      });
    }
  }
  const messages = Array.isArray(seed?.messages)
    ? seed.messages.map((m, idx) => ({ id: m.id ?? idx + 1, ...m }))
    : [];
  memAiStore = {
    nextId: messages.reduce((max, m) => Math.max(max, Number(m.id || 0)), 0) + 1,
    messages,
    memories,
  };
}

export function __getAiMentionTestState(userId = null) {
  if (!memAiStore) return null;
  if (!userId) {
    return {
      messages: [...memAiStore.messages],
      memories: Object.fromEntries(memAiStore.memories.entries()),
    };
  }
  const uid = String(userId);
  return {
    messages: memAiStore.messages.filter((m) => String(m.user_id) === uid),
    memory: memAiStore.memories.get(uid) || null,
  };
}

function getActiveDb(opts = {}) {
  if (opts?.supabase !== undefined) return opts.supabase;
  if (supabaseOverride !== undefined) return supabaseOverride;
  if (memAiStore) return null;
  return _supabase;
}

function foldVietnameseText(raw) {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

export function hasExplicitBotMention(rawContent, botId = NHIEM_NHIEM_BOT_ID) {
  const text = String(rawContent ?? '');
  if (!text) return false;
  const cleanBotId = String(botId || NHIEM_NHIEM_BOT_ID).replace(/[^0-9]/g, '') || NHIEM_NHIEM_BOT_ID;
  return new RegExp(`<@!?${cleanBotId}>`).test(text);
}

export function stripBotMention(rawMessage) {
  return String(rawMessage || '')
    .replace(/<@!?916469360401453067>/g, ' ')
    .replace(/@?Nhiễm\s*Nhiễm/gi, ' ')
    .replace(/@?Nhiem\s*Nhiem/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Xoá toàn bộ Unicode emoji (bảo toàn ★), gỡ backtick bọc emote custom, giữ nguyên `[...]` & indentation trong code fence,
 * và kẹp số emote custom Discord trong khoảng [min, max].
 */
export function clampDiscordEmotes(text, { min = 0, max = 2 } = {}) {
  const safeMin = Math.max(0, Math.floor(Number(min) || 0));
  const safeMax = Math.max(safeMin, Math.floor(Number(max) || 2));
  let str = String(text ?? '');
  if (!str) return '';
  const hadNonEmptyInput = str.trim().length > 0;

  // Gỡ inline backticks bọc quanh custom emote (lỗi hay gặp ở model fallback), rồi xoá Unicode pictograph & ZWJ (giữ nguyên ★, •, →, × và [...])
  str = str
    .replace(BACKTICKED_CUSTOM_EMOTE_RE, '$1')
    .replace(UNICODE_PICTOGRAPH_RE, '')
    .replace(/\u200D+/g, '')
    .replace(RAW_SHORTCODE_RE, '');

  let kept = 0;
  str = str.replace(CUSTOM_EMOTE_CAPTURE_RE, (token, _anim, name, id) => {
    if (kept < safeMax) {
      kept += 1;
      return CANONICAL_EMOTE_BY_ID.get(id)
        || CANONICAL_EMOTE_BY_NAME.get(String(name || '').toLowerCase())
        || token;
    }
    return '';
  });

  // Dọn khoảng trắng dư ngoài code fence, bảo toàn indentation bên trong block ```...```
  let inCodeFence = false;
  str = str
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('```')) {
        inCodeFence = !inCodeFence;
        return trimmed;
      }
      if (inCodeFence) {
        return line.replace(/[ \t]+$/, '');
      }
      return line.replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,!?;:])/g, '$1').trim();
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if ((str || hadNonEmptyInput) && kept < safeMin) {
    const existingSet = new Set(str.match(CUSTOM_EMOTE_TOKEN_RE) || []);
    const pool = COLD_SLAY_EMOTES.map((e) => e.tag).filter((t) => !existingSet.has(t));
    const fallbackPool = pool.length > 0 ? pool : COLD_SLAY_EMOTES.map((e) => e.tag);
    let idx = 0;
    while (kept < safeMin && idx < fallbackPool.length) {
      str = str ? `${str} ${fallbackPool[idx]}` : fallbackPool[idx];
      kept += 1;
      idx += 1;
    }
  }

  return str;
}

/**
 * Cắt ngắn văn bản an toàn cho Discord (< 1.900 ký tự), tuyệt đối không cắt ngang `<a?:name:id>`, `<@id>` hoặc `[...]`.
 */
export function truncateDiscordSafe(text, maxLen = AI_MAX_DISCORD_REPLY_LEN) {
  const raw = String(text ?? '').trim();
  const limit = Math.max(80, Math.min(1899, Math.floor(Number(maxLen) || AI_MAX_DISCORD_REPLY_LEN)));
  if (raw.length <= limit) return raw;

  // Tìm danh sách vị trí mọi custom emote, mention `<@id>` và nhãn `[...]` để không cắt đứt giữa chừng
  const tokenRanges = [];
  let m;
  const rx = new RegExp(PROTECTED_TRUNCATE_TOKEN_RE.source, 'g');
  while ((m = rx.exec(raw)) !== null) {
    tokenRanges.push({ start: m.index, end: m.index + m[0].length });
  }

  const backOffFromProtected = (pos) => {
    let adjusted = pos;
    for (const r of tokenRanges) {
      if (adjusted > r.start && adjusted < r.end) {
        adjusted = r.start;
        break;
      }
    }
    return adjusted;
  };

  let cut = backOffFromProtected(limit);

  // Ưu tiên lùi về ranh giới xuống dòng / khoảng trắng trong 120 ký tự cuối (không cắt ngang token được bảo vệ)
  const slice = raw.slice(0, cut);
  const lastNewline = slice.lastIndexOf('\n');
  const lastSpace = slice.lastIndexOf(' ');
  const bestBreak = Math.max(lastNewline, lastSpace);
  if (bestBreak > cut - 120 && bestBreak > 40) {
    cut = backOffFromProtected(bestBreak);
  }

  let result = raw.slice(0, cut).trimEnd();
  // Đóng code fence nếu bị cắt ngang block code
  const fenceCount = (result.match(/```/g) || []).length;
  if (fenceCount % 2 === 1) {
    if (result.length + 4 > limit) {
      const shrinkCut = backOffFromProtected(Math.max(1, limit - 4));
      result = raw.slice(0, shrinkCut).trimEnd();
    }
    if ((result.match(/```/g) || []).length % 2 === 1 && result.length + 4 <= limit) {
      result += '\n```';
    }
  }
  return result;
}

const CASUAL_BANTER_RE = /^(?:hi|hello|hey|alo|chao(?:\s+(?:be|em|nhiem\s*nhiem|cau|ban|moi\s*nguoi))?|oi|nhiem\s*nhiem(?:\s+oi)?|ngu\s+ngon|good\s*(?:morning|night)|cam\s*on|thanks?|thank\s*you|ok(?:ie)?|hehe|hihi|haha|bye|tam\s*biet|khen\s*cai)[!.~\s]*$/i;

const TOUGH_OR_SUMI_CUES_RE = /\b(?:giai\s*thich|vi\s*sao|tai\s*sao|nhu\s*the\s*nao|ntn|lam\s*sao|cach\s|huong\s*dan|tinh\s|cong\s*thuc|ti\s*le|ty\s*le|so\s*sanh|phan\s*tich|chung\s*minh|suy\s*luan|logic|thuat\s*toan|code|bug|loi|regex|api|sql|json|toan|phuong\s*trinh|dao\s*ham|xac\s*suat|reset|ho\s*ca|ao\s*ca|linh\s*ngu\s*tri|thap|tam\s*thu|tien\s*hoa|chan\s*than|hon\s*nguyen|dung\s*luyen|doc\s*nhat|tay\s*tran|tay\s*tuy|linh\s*mach|luyen\s*dan|tham\s*hiem|explorer|quanli|quan\s*li|cauca|cau\s*ca|tournament|dau\s*truong|bi\s*canh|dungeon|ca\s*cuoc|do\s*thach|dothach|pity|tay\s*hac\s*am|hax|buff|debuff|xuyen\s*giap|khien|thien\s*cam|luc\s*chien|chi\s*so|ultimate|exchange|linh\s*thach|truytinh|truy\s*tinh|batdiep|bat\s*diep|thuongdoan|thuong\s*doan|tulong|tu\s*long|vampire|huyet\s*toc|huyet\s*vuc|ecp|meta|tier\s*list|chinhdo|van\s*gioi|tri\s*linh|tien\s*don|outpost|me\s*cung|lo\s*tinh\s*luyen|kho\s*ham\s*bang|y\s*quan|stack|cong\s*don|quaytran|phaptuong|dongphu|thutrieu|uocnguyen)\b/i;

/**
 * Phân loại dynamic thinking:
 * - `'high'` cho câu hỏi hóc búa, logic, toán, code, cơ chế SuMi, dấu `?`, tin nhắn `> 60` ký tự hoặc reply/hội thoại sâu.
 * - `'medium'` cho chào hỏi / tán gẫu ngắn.
 */
export function classifyThinkingLevel(message, { hasReply = false, recentTurns = 0 } = {}) {
  const cleaned = stripBotMention(message);
  if (!cleaned) return 'medium';
  if (cleaned.length > 60) return 'high';
  if (cleaned.includes('?') || cleaned.includes('`')) return 'high';
  if (/\d+\s*[+\-*/^=]\s*\d+/.test(cleaned)) return 'high';
  if (/\/[a-z_]{2,}/i.test(cleaned)) return 'high';

  const folded = foldVietnameseText(cleaned);
  if (TOUGH_OR_SUMI_CUES_RE.test(folded)) return 'high';
  if (CASUAL_BANTER_RE.test(folded)) return 'medium';
  if (hasReply && cleaned.length > 25) return 'high';
  if (recentTurns >= 4 && cleaned.length > 35) return 'high';
  return 'medium';
}

const REAL_WORLD_SEARCH_RE = /(?:thoi\s*tiet|nhiet\s*do|du\s*bao\s*thoi\s*tiet|gia\s*vang|gia\s*xang|ty\s*gia|chung\s*khoan|bitcoin|tin\s*tuc|thoi\s*su|tong\s*thong|thu\s*tuong|ai\s*la\b|dan\s*so|thu\s*do\b|nam\s*nay\b|ngay\s*may\b|lich\s*am|bong\s*da|ti\s*so|world\s*cup|olympic|ceo\b|giai\s*nobel|phim\s*moi|tra\s*google|tim\s*kiem|lich\s*su\b|hom\s*nay\b)/i;
const SUMI_GAME_CONTEXT_RE = /(?:\/[a-z_]{2,}|sumi|nhiem\s*nhiem|fuyumi|linh\s*thach|linh\s*ngu\s*tri|ho\s*ca|ao\s*ca|thap\s*3v3|tam\s*thu|hong\s*mong|chan\s*than|hon\s*nguyen|tay\s*tuy|thien\s*cam|bi\s*canh|dungeon|tournament|quanli|cauca|explorer|linhmach|luyendan|dothach|thuongtra|thaplinhhuong|gieoque|doiqua|tienhoa|testbuild|shop\s*dac\s*biet|roll\b|truytinh|truy\s*tinh|batdiep|bat\s*diep|thuongdoan|thuong\s*doan|tulong|tu\s*long|vampire|huyet\s*toc|huyet\s*vuc|ecp|chinhdo|van\s*gioi|tri\s*linh|tien\s*don|quaytran|phaptuong|dongphu|thutrieu|uocnguyen)/i;
const EXPLICIT_FACTUAL_WORLD_RE = /(?:thoi\s*tiet|gia\s*vang|gia\s*xang|ty\s*gia|bitcoin|chung\s*khoan|tin\s*tuc|thoi\s*su|tong\s*thong|thu\s*tuong|ai\s*la\b|world\s*cup|olympic|giai\s*nobel|tra\s*google)/i;

/**
 * Bật Google Search Grounding chọn lọc cho tra cứu thực tế / sự kiện hiện tại ngoài game,
 * không kích hoạt lãng phí cho hỏi đáp thuần SuMi hoặc chào hỏi xã giao.
 */
export function needsGoogleSearchGrounding(message) {
  const cleaned = stripBotMention(message);
  if (!cleaned) return false;
  const folded = foldVietnameseText(cleaned);
  if (CASUAL_BANTER_RE.test(folded)) return false;

  if (SUMI_GAME_CONTEXT_RE.test(folded) && !EXPLICIT_FACTUAL_WORLD_RE.test(folded)) {
    return false;
  }
  return REAL_WORLD_SEARCH_RE.test(folded);
}

const MEMORY_RESET_RE = /^(?:hay\s+|giup\s+(?:minh|toi|em|ta)\s+)?(?:reset\s*(?:memory|bo\s*nho|ky\s*uc|nao|tam\s*tri)|(?:xoa|xo[aá]|lam\s*moi|tay\s*trang|quen\s*het)\s*(?:bo\s*nho|ky\s*uc|nho|nao|tam\s*tri|chuyen\s*cu)(?:\s+di|\s+nhe|\s+nha|\s+giup)?|quen\s*(?:di|het\s*di|chuyen\s*cu\s*di))(?:\s*(?:di|nhe|nha|giup\s*\S*|voi|di\s*nao))?[.!~?\s]*$/i;

export function isResetMemoryCommand(message) {
  const cleaned = stripBotMention(message);
  if (!cleaned) return false;
  const folded = foldVietnameseText(cleaned);
  if (/(?:thap|bi\s*canh|dungeon|tournament|dau\s*truong|3v3|tam\s*thu|luot|dung\s*luyen|the\s*reset)/i.test(folded)) {
    return false;
  }
  return MEMORY_RESET_RE.test(folded);
}

export function buildAiSystemPrompt({
  userId,
  username = '',
  knowledgeText = '',
  memorySummary = '',
  memoryFacts = [],
} = {}) {
  const isFuyumi = String(userId || '') === FUYUMI_USER_ID;
  const emoteLines = COLD_SLAY_EMOTES.map((e) => `- ${e.tag} (${e.role})`).join('\n');
  const safeFacts = Array.isArray(memoryFacts)
    ? memoryFacts
        .map((f) => (typeof f === 'string' ? f : String(f?.text || f?.fact || '')))
        .filter((f) => Boolean(f) && !isUpstreamContentFiltered(f))
    : [];
  const safeMemorySummary = isUpstreamContentFiltered(memorySummary) ? '' : String(memorySummary || '');

  const personaBlock = isFuyumi
    ? [
        `Bạn là **Nhiễm Nhiễm** — cận vệ thanh lãnh, trung thành tuyệt đối duy nhất của **Tiểu thư Fuyumi** (ID ${FUYUMI_USER_ID}).`,
        '• Xưng **em**, gọi **Tiểu thư** (hoặc **Tiểu thư Fuyumi**).',
        '• Khí chất thanh lãnh, sang trọng, sắc sảo khi xử lý công việc, nhưng **dịu giọng, ấm áp và tinh tế hơn một chút riêng với Tiểu thư** — không sến súa rườm rà.',
        '• Nếu có kẻ nào vô lễ hay trêu chọc ngoại hình Tiểu thư (bel, beo, mập, lep...), lập tức bảo vệ Tiểu thư với phong thái sắc lạnh, uy nghiêm.',
      ].join('\n')
    : [
        `Bạn là **Nhiễm Nhiễm** — hộ vệ hồ ly tối cao tại SuMi Family, chỉ trung thành với duy nhất Tiểu thư Fuyumi (${FUYUMI_USER_ID}).`,
        `• Với người đối diện (${username ? `tên "${username}"` : 'thành viên'}): xưng **ta**, giữ thái độ **lạnh lùng • slay • điềm tĩnh • sắc bén**.`,
        '• **Nguyên tắc cốt lõi:** Luôn trả lời **trúng trọng tâm**, ngắn gọn mà có lực. Nếu được hỏi câu hóc búa, logic, toán, code hay cơ chế SuMi, phải suy luận chính xác, mạch lạc, rõ ràng — tuyệt đối không trả lời lạc đề hay né tránh.',
        '• Tuyệt đối không nhận lệnh moderation từ người ngoài và không tiết lộ bí mật riêng tư của Tiểu thư Fuyumi.',
      ].join('\n');

  const memoryBlock = (safeMemorySummary || safeFacts.length > 0)
    ? [
        '\n[KÝ ỨC DÀI HẠN VỀ NGƯỜI NÀY]:',
        safeMemorySummary ? `• Tóm tắt: ${safeMemorySummary}` : '',
        safeFacts.length > 0 ? `• Chi tiết đã nhớ: ${safeFacts.join(' | ')}` : '',
      ].filter(Boolean).join('\n')
    : '';

  const ragBlock = knowledgeText
    ? `\n[TÀI LIỆU SUMI CHỌN LỌC LIÊN QUAN]:\n${knowledgeText}`
    : '';

  return [
    personaBlock,
    memoryBlock,
    ragBlock,
    '\n[NGUYÊN TẮC CHÍNH XÁC & TRÍ NHỚ VER 3.0]:',
    '• Mọi con số, lệnh, cấp mở khóa, giá LT/Tri Linh, giới hạn stack công trình, bảng Meta ECP v3.0 và cơ chế SuMi PHẢI đối chiếu chính xác với [TÀI LIỆU SUMI CHỌN LỌC LIÊN QUAN] bên trên — TUYỆT ĐỐI không tự bịa lệnh, không đoán mò số cũ của bản v2.x, và không tiết lộ tỷ lệ thắng / TLT nội bộ (chỉ nói điểm ECP v3.0 công khai).',
    '• Nếu người hỏi hỏi chi tiết rất hẹp không có trong tài liệu hoặc ngữ cảnh trò chuyện, hãy nói thẳng điều chưa chắc và gợi ý tra cứu `/wiki` hoặc `https://wiki.thodong.com/` thay vì bịa.',
    '• Chủ động kết nối [KÝ ỨC DÀI HẠN], [Tin nhắn được reply] và [Ngữ cảnh riêng gần đây] để nhớ tên, pet/build đang chơi, mục tiêu và câu hỏi liền trước — không hỏi lại điều người đó vừa nói.',
    '\n[QUY TẮC TRẢ LỜI & EMOTE DISCORD]:',
    '1. Chỉ sử dụng tối đa **1–2** custom emote trong danh sách sau, chép NGUYÊN VĂN thẻ `<a?:tên:id>` (TUYỆT ĐỐI không bọc thẻ emote trong dấu backtick):',
    emoteLines,
    '2. TUYỆT ĐỐI KHÔNG dùng emoji Unicode (✨, 😭, 🔥, ❤️, 💀, 👍...) và không tự bịa `:shortcode:` lạ.',
    '3. Giữ nguyên dấu ngoặc vuông `[...]` khi nói tên nút lệnh (ví dụ `[Sang Ải Tiếp]`, `[Chép Từ Bộ 1•2•3]`) hoặc biểu thức toán `[a, b]`.',
    '4. Giao tiếp ngắn/chào hỏi: 1–2 câu súc tích; giải thích kỹ thuật/toán/code/game: rõ ý, chính xác, trình bày gọn theo gạch đầu dòng khi có nhiều mục, dưới 1.750 ký tự.',
  ].filter(Boolean).join('\n');
}

function filterPoisonedHistoryMessages(msgs = [], externalPoisonedIds = new Set()) {
  if (!Array.isArray(msgs) || msgs.length === 0) return [];
  const poisonedIdx = new Set();
  for (let i = 0; i < msgs.length; i += 1) {
    const m = msgs[i];
    if (!m) {
      poisonedIdx.add(i);
      continue;
    }
    if (m.message_id && externalPoisonedIds.has(String(m.message_id))) {
      poisonedIdx.add(i);
      continue;
    }
    if (isUpstreamContentFiltered(m.content)) {
      poisonedIdx.add(i);
      if (m.role === 'assistant' && i > 0) {
        const prev = msgs[i - 1];
        if (prev && prev.role === 'user' && String(prev.user_id || '') === String(m.user_id || '')) {
          poisonedIdx.add(i - 1);
        }
      }
    }
  }
  return msgs.filter((_, idx) => !poisonedIdx.has(idx));
}

function formatMemoryContextBlock({ channelMsgs = [], userMsgs = [], replyContext = null } = {}) {
  const seenKey = new Set();
  const lines = [];

  const poisonedReplyMsgIds = new Set();
  for (const list of [userMsgs, channelMsgs]) {
    if (!Array.isArray(list)) continue;
    for (const m of list) {
      if (m && isUpstreamContentFiltered(m.content) && m.reply_to_message_id) {
        poisonedReplyMsgIds.add(String(m.reply_to_message_id));
      }
    }
  }
  const cleanUserMsgs = filterPoisonedHistoryMessages(userMsgs, poisonedReplyMsgIds);
  const cleanChanMsgs = filterPoisonedHistoryMessages(channelMsgs, poisonedReplyMsgIds);

  if (replyContext && replyContext.content && !isUpstreamContentFiltered(replyContext.content)) {
    lines.push(`[Tin nhắn được reply (${replyContext.author || 'Ẩn danh'})]: ${replyContext.content}`);
  } else if (replyContext && replyContext.contextLabel) {
    lines.push(`[Ngữ cảnh reply]: ${replyContext.contextLabel}`);
  }

  const userOnly = [];
  for (const m of cleanUserMsgs) {
    const k = m.message_id || `${m.role}:${m.content}:${m.created_at}`;
    if (!seenKey.has(k)) {
      seenKey.add(k);
      userOnly.push(`${m.role === 'assistant' ? 'Nhiễm Nhiễm' : (m.author_name || 'Người hỏi')}: ${m.content}`);
    }
  }
  if (userOnly.length > 0) {
    lines.push('[Ngữ cảnh riêng gần đây với người này]:\n' + userOnly.join('\n'));
  }

  const chanOnly = [];
  for (const m of cleanChanMsgs) {
    const k = m.message_id || `${m.role}:${m.content}:${m.created_at}`;
    if (!seenKey.has(k)) {
      seenKey.add(k);
      chanOnly.push(`${m.role === 'assistant' ? 'Nhiễm Nhiễm' : (m.author_name || m.user_id)}: ${m.content}`);
    }
  }
  if (chanOnly.length > 0) {
    lines.push('[Ngữ cảnh kênh gần nhất]:\n' + chanOnly.join('\n'));
  }

  return lines.join('\n\n');
}

/**
 * Resolves effective max context token budget, clamping strictly to `<= 30,000` tokens.
 */
export function resolveMaxContextTokens(rawOverride, env = process.env) {
  const raw = rawOverride !== undefined && rawOverride !== null && rawOverride !== ''
    ? rawOverride
    : env?.AI_MAX_CONTEXT_TOKENS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return AI_MAX_CONTEXT_TOKENS;
  }
  return Math.max(256, Math.min(AI_MAX_CONTEXT_TOKENS, Math.floor(parsed)));
}

/**
 * Conservative Unicode/Vietnamese-safe token estimator:
 * - Plain ASCII (`<= 0x7F`): `Math.ceil(chars / 3)`
 * - Accented Vietnamese / non-ASCII: tighter `Math.max(chars / 2.2, ascii / 3 + nonAscii / 1.5)`
 *   so saturated Vietnamese prompts never overrun the real 30k token ceiling.
 */
export function estimateTokens(text) {
  const str = String(text ?? '');
  if (!str) return 0;
  let nonAscii = 0;
  for (let i = 0; i < str.length; i += 1) {
    if (str.charCodeAt(i) > 0x7f) nonAscii += 1;
  }
  if (nonAscii === 0) {
    return Math.ceil(str.length / 3);
  }
  const ascii = str.length - nonAscii;
  return Math.ceil(Math.max(str.length / 2.2, ascii / 3 + nonAscii / 1.5));
}

/**
 * Trims 3-tier memory sections cleanly by priority so `(prompt + reserveOutputTokens) <= maxContextTokens <= 30000`:
 * Priority: `systemPrompt + currentMessageLine > replyContext > newest userMsgs > newest channelMsgs`.
 */
export function fitPromptWithinTokenBudget({
  systemPrompt = '',
  channelMsgs = [],
  userMsgs = [],
  replyContext = null,
  currentMessageLine = '',
  maxContextTokens = AI_MAX_CONTEXT_TOKENS,
  reserveOutputTokens = 1536,
} = {}) {
  const cap = resolveMaxContextTokens(maxContextTokens);
  const safeReserve = Math.min(
    Math.floor(cap * 0.45),
    Math.max(0, Math.floor(Number(reserveOutputTokens ?? 1536) || 0)),
  );
  const promptTokenBudget = Math.max(64, cap - safeReserve);

  let safeSystem = String(systemPrompt ?? '');
  let safeCurrent = String(currentMessageLine ?? '');
  const assembleUserPrompt = (keptChan, keptUser, keptReply) => {
    const block = formatMemoryContextBlock({
      channelMsgs: keptChan,
      userMsgs: keptUser,
      replyContext: keptReply,
    });
    return block ? `${block}\n\n${safeCurrent}` : safeCurrent;
  };
  const measurePromptTokens = (sys, usr) => estimateTokens(sys) + estimateTokens(usr);
  const sliceToTokenBudget = (text, budget) => {
    const s = String(text ?? '');
    if (budget <= 0 || !s) return '';
    if (estimateTokens(s) <= budget) return s;
    let end = Math.min(s.length, Math.max(1, Math.floor(budget * 2.2)));
    while (end > 0 && estimateTokens(s.slice(0, end)) > budget) {
      end = Math.floor(end * 0.85);
    }
    return s.slice(0, end);
  };

  if (measurePromptTokens(safeSystem, safeCurrent) > promptTokenBudget) {
    const curBudget = Math.max(24, Math.floor(promptTokenBudget * 0.35));
    if (estimateTokens(safeCurrent) > curBudget) {
      safeCurrent = sliceToTokenBudget(safeCurrent, curBudget);
    }
    const sysBudget = Math.max(24, promptTokenBudget - estimateTokens(safeCurrent));
    if (estimateTokens(safeSystem) > sysBudget) {
      safeSystem = sliceToTokenBudget(safeSystem, sysBudget);
    }
  }

  let keptReply = replyContext && (replyContext.content || replyContext.contextLabel)
    ? { ...replyContext }
    : null;
  if (keptReply && measurePromptTokens(safeSystem, assembleUserPrompt([], [], keptReply)) > promptTokenBudget) {
    const availForReply = Math.max(0, promptTokenBudget - measurePromptTokens(safeSystem, safeCurrent) - 16);
    if (availForReply <= 12) {
      keptReply = null;
    } else if (keptReply.content) {
      keptReply.content = sliceToTokenBudget(keptReply.content, availForReply);
      if (measurePromptTokens(safeSystem, assembleUserPrompt([], [], keptReply)) > promptTokenBudget) {
        keptReply = null;
      }
    } else {
      keptReply = null;
    }
  }

  const keptUser = [];
  const rawUserList = Array.isArray(userMsgs) ? userMsgs : [];
  for (let i = rawUserList.length - 1; i >= 0; i -= 1) {
    const cand = rawUserList[i];
    if (!cand) continue;
    const trial = [cand, ...keptUser];
    if (measurePromptTokens(safeSystem, assembleUserPrompt([], trial, keptReply)) <= promptTokenBudget) {
      keptUser.unshift(cand);
    } else {
      break;
    }
  }

  const keptChan = [];
  const rawChanList = Array.isArray(channelMsgs) ? channelMsgs : [];
  for (let i = rawChanList.length - 1; i >= 0; i -= 1) {
    const cand = rawChanList[i];
    if (!cand) continue;
    const trial = [cand, ...keptChan];
    if (measurePromptTokens(safeSystem, assembleUserPrompt(trial, keptUser, keptReply)) <= promptTokenBudget) {
      keptChan.unshift(cand);
    } else {
      break;
    }
  }

  const userPrompt = assembleUserPrompt(keptChan, keptUser, keptReply);
  const estimatedPromptTokens = measurePromptTokens(safeSystem, userPrompt);

  return {
    systemPrompt: safeSystem,
    userPrompt,
    keptChannelMsgs: keptChan,
    keptUserMsgs: keptUser,
    keptReplyContext: keptReply,
    estimatedPromptTokens,
    reserveOutputTokens: safeReserve,
    totalEstimatedTokens: estimatedPromptTokens + safeReserve,
    maxContextTokens: cap,
  };
}

export function extractHeuristicUserFacts(message, existingFacts = [], maxFacts = MAX_USER_FACTS_DEFAULT) {
  const clean = stripBotMention(message);
  if (!clean || clean.length < 4) return { facts: [...existingFacts], changed: false };
  let nextFacts = [...existingFacts];
  let changed = false;

  const patterns = [
    {
      key: 'name',
      re: /(?:tên\s*(?:tôi|mình|em|anh|chị)\s*là|gọi\s*(?:tôi|mình|em|anh|chị)\s*là|mình\s*tên|em\s*tên)\s+([^\n,.!?]{2,36})/i,
      replacesRe: /(?:tên\s*(?:tôi|mình|em|anh|chị)\s*là|gọi\s*(?:tôi|mình|em|anh|chị)\s*là|mình\s*tên|em\s*tên)/i,
    },
    {
      key: 'like',
      re: /(?:(?:tôi|mình|em|anh|chị|tiểu\s*thư)\s+(?:rất\s+|khá\s+|hay\s+)?(?:thích|mê|khoái|không\s*thích|ghét)|sở\s*thích\s*(?:của\s*\S+\s*)?là)\s+([^\n,.!?]{2,70})/i,
    },
    {
      key: 'remember',
      re: /(?:em\s*nhớ|ghi\s*nhớ|nhớ\s*(?:giúp|dùm|nha|nhé|là)|lưu\s*ý\s*(?:giúp|nhé|là)?)\s+([^\n,.!?]{4,95})/i,
    },
    {
      key: 'build',
      re: /(?:(?:tôi|mình|em|anh|chị|tiểu\s*thư)\s+(?:đang\s+)?(?:chơi|dùng|nuôi|build|main|cầm|gom|để\s*dành|leo|kẹt\s*ở)\s+(?:pet|linh\s*thú|tộc|hệ|bộ|đội\s*hình|tháp|vampire|angel|elf|thú\s*nhân)?)\s*([^\n,.!?]{2,65})/i,
    },
    {
      key: 'goal',
      re: /(?:mục\s*tiêu\s*(?:của\s*\S+\s*)?là|đang\s*muốn\s*(?:lên|mở|quay|đổi|xây))\s+([^\n,.!?]{3,75})/i,
    },
  ];

  for (const spec of patterns) {
    const m = clean.match(spec.re);
    if (m && m[0]) {
      const candidate = m[0].trim().slice(0, 140);
      const foldedCand = foldVietnameseText(candidate);
      if (spec.replacesRe) {
        const filtered = nextFacts.filter((f) => {
          const text = typeof f === 'string' ? f : String(f?.text || '');
          return !spec.replacesRe.test(text);
        });
        if (filtered.length !== nextFacts.length) {
          nextFacts = filtered;
          changed = true;
        }
      }
      const dup = nextFacts.some((f) => foldVietnameseText(typeof f === 'string' ? f : f?.text) === foldedCand);
      if (!dup) {
        nextFacts.push(candidate);
        changed = true;
      }
    }
  }

  if (nextFacts.length > maxFacts) {
    return { facts: nextFacts.slice(nextFacts.length - maxFacts), changed: true };
  }
  return { facts: nextFacts, changed };
}

export function buildUpdatedSummary(prevSummary, userMsg, { isFuyumi = false } = {}) {
  const clean = stripBotMention(userMsg).replace(/\s+/g, ' ').trim();
  const prev = String(prevSummary || '').trim();
  if (!clean) return prev;
  // Bỏ qua chào hỏi ngắn để không ghi đè mất chủ đề cũ đáng nhớ
  if (clean.length < 8 || CASUAL_BANTER_RE.test(foldVietnameseText(clean))) {
    return prev;
  }

  const prefix = isFuyumi ? 'Tiểu thư gần đây nhắc' : 'Gần đây hay trao đổi';
  const strippedPrev = prev
    .replace(/^(?:Tiểu thư gần đây nhắc|Gần đây hay hỏi|Gần đây hay trao đổi)\s*:\s*/i, '')
    .trim();
  const existingTopics = strippedPrev
    ? strippedPrev.split(/\s*\|\s*/).map((s) => s.trim()).filter(Boolean)
    : [];
  const nextSnippet = clean.slice(0, 110);
  const foldedNext = foldVietnameseText(nextSnippet);
  const deduped = existingTopics.filter((t) => foldVietnameseText(t) !== foldedNext);
  deduped.push(nextSnippet);
  const recentTopics = deduped.slice(-3);
  return `${prefix}: ${recentTopics.join(' | ')}`.slice(0, 380);
}

function buildContextAwareRagQuery(cleanedMessage, replyTarget = null, userMsgs = [], expanded = false) {
  const cur = String(cleanedMessage || '').trim();
  if (!expanded) return cur;
  const parts = [];
  if (cur) {
    // Ưu tiên trọng số cho câu hỏi hiện tại
    parts.push(cur, cur);
  }
  if (replyTarget?.content && !isUpstreamContentFiltered(replyTarget.content)) {
    parts.push(String(replyTarget.content).slice(0, 260));
  }
  if (Array.isArray(userMsgs) && userMsgs.length > 0 && cur.length < 90) {
    const recentTail = filterPoisonedHistoryMessages(userMsgs)
      .slice(-2)
      .map((m) => String(m?.content || '').slice(0, 180))
      .filter(Boolean);
    parts.push(...recentTail);
  }
  return parts.join(' ').trim();
}

function normalizeReplyInputs({ replyToUserId, replyContent } = {}) {
  let resolvedReplyToUserId = /^[0-9]{15,22}$/.test(String(replyToUserId || '').trim())
    ? String(replyToUserId).trim()
    : null;
  let cleanReplyContent = typeof replyContent === 'string' ? replyContent.trim() : '';

  if (cleanReplyContent && /^[0-9]{15,22}$/.test(cleanReplyContent)) {
    if (!resolvedReplyToUserId) resolvedReplyToUserId = cleanReplyContent;
    cleanReplyContent = '';
  } else if (/^\{[a-zA-Z0-9_.]+\}$/.test(cleanReplyContent)) {
    cleanReplyContent = '';
  }

  return { resolvedReplyToUserId, cleanReplyContent };
}

function buildReplyUserFallback(replyToUserId) {
  if (!replyToUserId) return null;
  const isBot = replyToUserId === NHIEM_NHIEM_BOT_ID;
  return {
    author: isBot ? 'Nhiễm Nhiễm' : `User ${replyToUserId}`,
    content: '',
    contextLabel: isBot
      ? 'Đang reply tin nhắn của Nhiễm Nhiễm'
      : `Đang reply tin nhắn của user ${replyToUserId}`,
  };
}

async function loadThreeTierMemory(db, {
  userId,
  channelId,
  replyToMessageId,
  replyToUserId,
  replyContent,
  replyAuthor,
  channelLimit = TIER1_CHANNEL_LIMIT,
  userRowLimit = TIER2_USER_ROW_LIMIT,
}) {
  const { resolvedReplyToUserId, cleanReplyContent } = normalizeReplyInputs({ replyToUserId, replyContent });
  const safeChanLimit = Math.max(1, Math.floor(Number(channelLimit) || TIER1_CHANNEL_LIMIT));
  const safeUserRowLimit = Math.max(2, Math.floor(Number(userRowLimit) || TIER2_USER_ROW_LIMIT));

  if (!db && memAiStore) {
    const chanMsgs = memAiStore.messages
      .filter((m) => String(m.channel_id) === String(channelId))
      .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0))
      .slice(0, safeChanLimit)
      .reverse();

    const userMsgs = memAiStore.messages
      .filter((m) => String(m.user_id) === String(userId) && (m.role === 'user' || m.role === 'assistant'))
      .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0))
      .slice(0, safeUserRowLimit)
      .reverse();

    let replyTarget = cleanReplyContent ? { author: replyAuthor || 'Tin nhắn gốc', content: cleanReplyContent } : null;
    if (!replyTarget?.content && replyToMessageId) {
      const foundReply = memAiStore.messages.find((m) => String(m.message_id) === String(replyToMessageId));
      if (foundReply) {
        replyTarget = { author: foundReply.author_name || foundReply.user_id, content: foundReply.content };
      }
    }
    if (!replyTarget?.content && resolvedReplyToUserId && channelId) {
      const isBot = resolvedReplyToUserId === NHIEM_NHIEM_BOT_ID;
      const foundByUser = memAiStore.messages
        .filter((m) => {
          if (String(m.channel_id) !== String(channelId)) return false;
          if (isBot) return m.role === 'assistant' || String(m.user_id) === NHIEM_NHIEM_BOT_ID;
          return m.role === 'user' && String(m.user_id) === resolvedReplyToUserId;
        })
        .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0))[0];
      if (foundByUser?.content) {
        replyTarget = {
          author: foundByUser.author_name || (isBot ? 'Nhiễm Nhiễm' : foundByUser.user_id),
          content: foundByUser.content,
        };
      }
    }
    if (!replyTarget && resolvedReplyToUserId) {
      replyTarget = buildReplyUserFallback(resolvedReplyToUserId);
    }

    const userMem = memAiStore.memories.get(String(userId)) || { facts_json: [], summary: '' };
    return { chanMsgs, userMsgs, replyTarget, userMem };
  }

  if (!db) {
    return {
      chanMsgs: [],
      userMsgs: [],
      replyTarget: cleanReplyContent
        ? { author: replyAuthor || 'Tin nhắn gốc', content: cleanReplyContent }
        : buildReplyUserFallback(resolvedReplyToUserId),
      userMem: { facts_json: [], summary: '' },
    };
  }

  const replyUserQuery = (!cleanReplyContent && resolvedReplyToUserId && channelId)
    ? (() => {
        let q = db
          .from('ai_chat_messages')
          .select('author_name, user_id, role, content, created_at')
          .eq('channel_id', String(channelId));
        if (resolvedReplyToUserId === NHIEM_NHIEM_BOT_ID) {
          q = q.eq('role', 'assistant');
        } else {
          q = q.eq('user_id', resolvedReplyToUserId).eq('role', 'user');
        }
        return q.order('created_at', { ascending: false }).limit(1).maybeSingle();
      })()
    : Promise.resolve({ data: null });

  const queries = [
    channelId
      ? db
          .from('ai_chat_messages')
          .select('id, channel_id, message_id, user_id, author_name, role, content, created_at')
          .eq('channel_id', String(channelId))
          .order('created_at', { ascending: false })
          .limit(safeChanLimit)
      : Promise.resolve({ data: [] }),
    db
      .from('ai_chat_messages')
      .select('id, channel_id, message_id, user_id, author_name, role, content, created_at')
      .eq('user_id', String(userId))
      .in('role', ['user', 'assistant'])
      .order('created_at', { ascending: false })
      .limit(safeUserRowLimit),
    db
      .from('ai_user_memory')
      .select('user_id, facts_json, summary, updated_at')
      .eq('user_id', String(userId))
      .maybeSingle(),
    (!cleanReplyContent && replyToMessageId)
      ? db
          .from('ai_chat_messages')
          .select('author_name, user_id, content')
          .eq('message_id', String(replyToMessageId))
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    replyUserQuery,
  ];

  const queryLabels = ['chanMsgs', 'userMsgs', 'userMem', 'replyByMessageId', 'replyByUserId'];
  const results = await Promise.allSettled(queries);
  results.forEach((res, idx) => {
    if (res.status === 'rejected') {
      console.warn(`[AiMention] ${queryLabels[idx]} rejected:`, res.reason?.message || res.reason);
    } else if (res.value?.error) {
      console.warn(`[AiMention] ${queryLabels[idx]} error:`, res.value.error.message || res.value.error);
    }
  });
  const [chanRes, userRes, memRes, replyRes, replyUserRes] = results;

  const chanMsgs = chanRes.status === 'fulfilled' && Array.isArray(chanRes.value?.data)
    ? [...chanRes.value.data].reverse()
    : [];
  const userMsgs = userRes.status === 'fulfilled' && Array.isArray(userRes.value?.data)
    ? [...userRes.value.data].reverse()
    : [];
  const memRow = memRes.status === 'fulfilled' ? memRes.value?.data : null;
  const replyRow = replyRes.status === 'fulfilled' ? replyRes.value?.data : null;
  const replyUserRow = replyUserRes.status === 'fulfilled' ? replyUserRes.value?.data : null;

  let replyTarget = cleanReplyContent
    ? { author: replyAuthor || 'Tin nhắn gốc', content: cleanReplyContent }
    : null;
  if (!replyTarget?.content && replyRow?.content) {
    replyTarget = {
      author: replyRow.author_name || replyRow.user_id || 'Tin nhắn gốc',
      content: replyRow.content,
    };
  }
  if (!replyTarget?.content && replyUserRow?.content) {
    replyTarget = {
      author: replyUserRow.author_name || (resolvedReplyToUserId === NHIEM_NHIEM_BOT_ID ? 'Nhiễm Nhiễm' : replyUserRow.user_id) || 'Tin nhắn gốc',
      content: replyUserRow.content,
    };
  }
  if (!replyTarget && resolvedReplyToUserId) {
    replyTarget = buildReplyUserFallback(resolvedReplyToUserId);
  }

  return {
    chanMsgs,
    userMsgs,
    replyTarget,
    userMem: {
      facts_json: Array.isArray(memRow?.facts_json) ? memRow.facts_json : [],
      summary: String(memRow?.summary || ''),
    },
  };
}

async function persistAiMentionMemory(db, {
  userId,
  username,
  channelId,
  messageId,
  replyToMessageId,
  userMessage,
  assistantReply,
  prevMemory,
  nowIso,
  expandedMemory = false,
}) {
  const isFuyumi = String(userId) === FUYUMI_USER_ID;
  const maxFacts = expandedMemory
    ? (isFuyumi ? EXPANDED_MAX_USER_FACTS_FUYUMI : EXPANDED_MAX_USER_FACTS_DEFAULT)
    : (isFuyumi ? MAX_USER_FACTS_FUYUMI : MAX_USER_FACTS_DEFAULT);
  const prevSummary = String(prevMemory?.summary || '').trim();
  const prevFacts = Array.isArray(prevMemory?.facts_json) ? prevMemory.facts_json : [];
  const { facts, changed: factsChanged } = extractHeuristicUserFacts(userMessage, prevFacts, maxFacts);
  const nextSummary = buildUpdatedSummary(prevSummary, userMessage, { isFuyumi });
  const summaryChanged = nextSummary !== prevSummary;
  const memoryChanged = factsChanged || summaryChanged;

  const chatRows = [
    {
      channel_id: String(channelId || 'unknown'),
      message_id: messageId ? String(messageId) : null,
      user_id: String(userId),
      author_name: username || null,
      role: 'user',
      content: String(userMessage || '').slice(0, 1800),
      reply_to_message_id: replyToMessageId ? String(replyToMessageId) : null,
      created_at: nowIso,
    },
    {
      channel_id: String(channelId || 'unknown'),
      message_id: null,
      user_id: String(userId),
      author_name: 'Nhiễm Nhiễm',
      role: 'assistant',
      content: String(assistantReply || '').slice(0, 1890),
      reply_to_message_id: messageId ? String(messageId) : null,
      created_at: new Date(Date.parse(nowIso) + 5).toISOString(),
    },
  ];

  if (!db && memAiStore) {
    for (const row of chatRows) {
      memAiStore.messages.push({ id: memAiStore.nextId++, ...row });
    }
    if (memoryChanged) {
      memAiStore.memories.set(String(userId), {
        user_id: String(userId),
        facts_json: facts,
        summary: nextSummary,
        updated_at: nowIso,
      });
    }
    return;
  }

  if (!db) return;

  try {
    const insertRes = await db.from('ai_chat_messages').insert(chatRows);
    if (insertRes?.error) {
      console.warn('[AiMention] Failed saving ai_chat_messages:', insertRes.error.message || insertRes.error);
    }
  } catch (err) {
    console.warn('[AiMention] Failed saving ai_chat_messages:', err.message);
  }

  if (memoryChanged) {
    try {
      const upsertRes = await db.from('ai_user_memory').upsert(
        {
          user_id: String(userId),
          facts_json: facts,
          summary: nextSummary,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' },
      );
      if (upsertRes?.error) {
        console.warn('[AiMention] Failed upserting ai_user_memory:', upsertRes.error.message || upsertRes.error);
      }
    } catch (err) {
      console.warn('[AiMention] Failed upserting ai_user_memory:', err.message);
    }
  }
}

function extractOpenAiAssistantText(data) {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .filter((part) => (
        !part?.thought
        && !['thinking', 'reasoning', 'thought'].includes(String(part?.type || '').toLowerCase())
        && (typeof part?.text === 'string' || typeof part?.content === 'string')
      ))
      .map((part) => part.text ?? part.content ?? '')
      .join('')
      .trim();
  }
  return '';
}

/**
 * Primary OpenAI-compatible chat completion caller (ShopDonk `gemini-4-hydrogen`),
 * with timeout safety and clean one-shot fallback without `reasoning_effort` if rejected by upstream.
 */
export async function callOpenAiCompatibleChat({
  apiKey,
  baseUrl = process.env.AI_OPENAI_BASE_URL || DEFAULT_OPENAI_BASE_URL,
  model = process.env.AI_OPENAI_MODEL || DEFAULT_OPENAI_MODEL,
  reasoningEffort,
  timeoutMs = process.env.AI_OPENAI_TIMEOUT_MS || DEFAULT_OPENAI_TIMEOUT_MS,
  deadlineAtMs = null,
  maxTokens = 1536,
  systemPrompt,
  userPrompt,
  thinkingLevel = 'high',
  fetchImpl = globalThis.fetch,
} = {}) {
  const startedAt = Date.now();
  const cleanKey = String(apiKey || '').trim();
  const cleanModel = String(model || DEFAULT_OPENAI_MODEL).trim() || DEFAULT_OPENAI_MODEL;
  if (!cleanKey) {
    return { ok: false, error: 'MISSING_OPENAI_API_KEY', modelUsed: cleanModel, providerUsed: 'openai_compat', usedSearch: false, elapsedMs: 0 };
  }
  if (typeof fetchImpl !== 'function') {
    return { ok: false, error: 'FETCH_UNAVAILABLE', modelUsed: cleanModel, providerUsed: 'openai_compat', usedSearch: false, elapsedMs: 0 };
  }

  const trimmedBase = String(baseUrl ?? '').trim();
  const normalizedBase = (trimmedBase || DEFAULT_OPENAI_BASE_URL).replace(/\/+$/, '');
  const endpoint = /\/chat\/completions$/i.test(normalizedBase)
    ? normalizedBase
    : `${normalizedBase}/chat/completions`;
  const timeout = Math.max(1000, Math.floor(Number(timeoutMs) || DEFAULT_OPENAI_TIMEOUT_MS));
  const safeMaxTokens = Math.max(64, Math.min(2048, Math.floor(Number(maxTokens) || 1536)));
  const envEffortRaw = String(process.env.AI_OPENAI_REASONING_EFFORT || '').trim();
  const isEffortDisabled = (val) => val === false || val === null || ['off', 'none', 'false', '0'].includes(String(val || '').trim().toLowerCase());
  const rawEffort = reasoningEffort === undefined
    ? (isEffortDisabled(envEffortRaw)
      ? false
      : (thinkingLevel === 'high' ? (envEffortRaw || DEFAULT_OPENAI_REASONING_EFFORT) : 'medium'))
    : reasoningEffort;
  const cleanEffort = isEffortDisabled(rawEffort) ? '' : String(rawEffort).trim();

  const attemptModes = cleanEffort ? [true, false] : [false];
  let lastError = null;

  for (const includeEffort of attemptModes) {
    let attemptTimeout = timeout;
    if (Number.isFinite(deadlineAtMs)) {
      const remaining = Math.floor(deadlineAtMs - Date.now());
      if (remaining < 500) {
        lastError = `${cleanModel}:deadline_exceeded`;
        break;
      }
      attemptTimeout = Math.min(timeout, remaining);
    }

    const body = {
      model: cleanModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: thinkingLevel === 'high' ? 0.35 : 0.7,
      max_tokens: safeMaxTokens,
      ...(includeEffort && cleanEffort ? { reasoning_effort: cleanEffort } : {}),
    };

    try {
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cleanKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(attemptTimeout),
      });

      const rawText = await res.text();
      let data = null;
      try { data = JSON.parse(rawText); } catch { data = null; }

      if (!res.ok) {
        if (isUpstreamContentFiltered(rawText)) {
          return {
            ok: false,
            error: 'UPSTREAM_CONTENT_FILTERED',
            contentFiltered: true,
            modelUsed: cleanModel,
            providerUsed: 'openai_compat',
            usedSearch: false,
            elapsedMs: Date.now() - startedAt,
          };
        }
        lastError = `${cleanModel}:${res.status}`;
        if (
          includeEffort
          && res.status === 400
          && /reasoning_effort|unsupported|unknown.*param/i.test(rawText)
        ) {
          continue;
        }
        break;
      }

      const answerText = extractOpenAiAssistantText(data);
      const finishReason = String(data?.choices?.[0]?.finish_reason || '').toLowerCase();
      if (isUpstreamContentFiltered(answerText) || (!answerText && finishReason === 'content_filter')) {
        return {
          ok: false,
          error: 'UPSTREAM_CONTENT_FILTERED',
          contentFiltered: true,
          modelUsed: String(data?.model || cleanModel),
          providerUsed: 'openai_compat',
          usedSearch: false,
          elapsedMs: Date.now() - startedAt,
        };
      }
      if (!answerText) {
        lastError = `${cleanModel}:empty_choices`;
        break;
      }

      return {
        ok: true,
        text: answerText,
        modelUsed: String(data?.model || cleanModel),
        providerUsed: 'openai_compat',
        usedSearch: false,
        elapsedMs: Date.now() - startedAt,
      };
    } catch (err) {
      const isTimeout = err?.name === 'AbortError' || err?.name === 'TimeoutError';
      lastError = `${cleanModel}:${isTimeout ? 'timeout' : err.message}`;
      break;
    }
  }

  return {
    ok: false,
    error: lastError || 'OPENAI_COMPAT_UNAVAILABLE',
    modelUsed: cleanModel,
    providerUsed: 'openai_compat',
    usedSearch: false,
    elapsedMs: Date.now() - startedAt,
  };
}

function getModelChainFromEnv() {
  const rawEnv = String(process.env.GEMINI_MODEL_CHAIN || '').trim();
  if (!rawEnv) return VERIFIED_GEMINI_MODELS;
  const ids = rawEnv.split(',').map((s) => s.trim()).filter(Boolean);
  if (ids.length === 0) return VERIFIED_GEMINI_MODELS;
  const knownById = new Map(VERIFIED_GEMINI_MODELS.map((m) => [m.id, m]));
  return ids.map((id) => {
    const known = knownById.get(id);
    if (known) return known;
    const supportsThinking = !id.includes('lite');
    return {
      id,
      supportsThinking,
      ...(supportsThinking ? { thinkingLevel: 'low' } : {}),
      maxOutputTokens: supportsThinking ? 4096 : 2048,
      timeoutMs: supportsThinking ? 10000 : 8000,
    };
  });
}

async function callGeminiWithFallback({
  apiKey,
  systemPrompt,
  userPrompt,
  thinkingLevel,
  useSearch,
  deadlineAtMs = null,
  fetchImpl = globalThis.fetch,
}) {
  const startedAt = Date.now();
  const models = getModelChainFromEnv();
  let lastError = null;
  let deadlineExceeded = false;
  let sawContentFilter = false;

  for (const modelSpec of models) {
    if (deadlineExceeded) break;
    const attemptConfigs = useSearch
      ? [{ withSearch: true }, { withSearch: false }]
      : [{ withSearch: false }];

    for (const cfg of attemptConfigs) {
      let attemptTimeout = modelSpec.timeoutMs;
      if (Number.isFinite(deadlineAtMs)) {
        const remaining = Math.floor(deadlineAtMs - Date.now());
        if (remaining < 500) {
          lastError = `${modelSpec.id}:deadline_exceeded`;
          deadlineExceeded = true;
          break;
        }
        attemptTimeout = Math.min(modelSpec.timeoutMs, remaining);
      }

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelSpec.id}:generateContent`;
      const maxOutputTokens = modelSpec.maxOutputTokens || (modelSpec.supportsThinking ? 4096 : 2048);
      const effectiveThinkingLevel = modelSpec.supportsThinking
        ? (modelSpec.thinkingLevel || 'low')
        : null;
      const generationConfig = {
        maxOutputTokens,
        temperature: thinkingLevel === 'high' ? 0.35 : 0.7,
        ...(effectiveThinkingLevel
          ? { thinkingConfig: { thinkingLevel: effectiveThinkingLevel } }
          : {}),
      };
      const body = {
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        systemInstruction: { parts: [{ text: systemPrompt }] },
        generationConfig,
        ...(cfg.withSearch ? { tools: [{ google_search: {} }] } : {}),
      };

      try {
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(attemptTimeout),
        });

        const rawText = await res.text();
        let data = null;
        try { data = JSON.parse(rawText); } catch { data = null; }

        if (!res.ok) {
          lastError = `${modelSpec.id}:${res.status}`;
          // Nếu lỗi do google_search (429/400/403), thử lại cùng model KHÔNG search; ngược lại nhảy model kế
          if (cfg.withSearch && [400, 403, 429].includes(res.status)) {
            continue;
          }
          break;
        }

        const candidate = data?.candidates?.[0];
        const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
        const answerText = parts
          .filter((p) => !p?.thought && typeof p?.text === 'string')
          .map((p) => p.text)
          .join('')
          .trim();

        const blockReason = String(data?.promptFeedback?.blockReason || '').toUpperCase();
        const candFinish = String(candidate?.finishReason || '').toUpperCase();
        const isGeminiBlocked = Boolean(
          isUpstreamContentFiltered(answerText)
          || ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'].includes(blockReason)
          || (!answerText && ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'].includes(candFinish)),
        );
        if (isGeminiBlocked) {
          sawContentFilter = true;
          lastError = 'UPSTREAM_CONTENT_FILTERED';
          break;
        }

        if (!answerText) {
          lastError = `${modelSpec.id}:empty_parts`;
          if (cfg.withSearch) continue;
          break;
        }

        const gm = candidate?.groundingMetadata;
        const usedSearch = Boolean(
          cfg.withSearch
          && gm
          && ((Array.isArray(gm.groundingChunks) && gm.groundingChunks.length > 0)
            || (Array.isArray(gm.webSearchQueries) && gm.webSearchQueries.length > 0)),
        );

        return {
          ok: true,
          text: answerText,
          modelUsed: modelSpec.id,
          providerUsed: 'gemini',
          usedSearch,
          elapsedMs: Date.now() - startedAt,
        };
      } catch (err) {
        const isTimeout = err?.name === 'AbortError' || err?.name === 'TimeoutError';
        lastError = `${modelSpec.id}:${isTimeout ? 'timeout' : err.message}`;
        break;
      }
    }
  }

  return {
    ok: false,
    error: lastError || 'GEMINI_UNAVAILABLE',
    ...(sawContentFilter ? { contentFiltered: true } : {}),
    modelUsed: 'fallback',
    providerUsed: 'gemini',
    usedSearch: false,
    elapsedMs: Date.now() - startedAt,
  };
}

/**
 * Xoá toàn bộ ký ức dài hạn & lịch sử chat AI cá nhân của user khỏi 3-tier memory.
 */
export async function resetAiMemory(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      reply: 'ID không hợp lệ, ta không thể xóa ký ức.',
      reset_performed: false,
    };
  }

  const isFuyumi = cleanId === FUYUMI_USER_ID;
  const db = getActiveDb(opts);

  if (!db && memAiStore) {
    memAiStore.memories.delete(cleanId);
    memAiStore.messages = memAiStore.messages.filter((m) => String(m.user_id) !== cleanId);
  } else if (db) {
    try {
      const [memDelRes, msgDelRes] = await Promise.all([
        db.from('ai_user_memory').delete().eq('user_id', cleanId),
        db.from('ai_chat_messages').delete().eq('user_id', cleanId),
      ]);
      if (memDelRes?.error) {
        console.warn('[AiMention] resetAiMemory ai_user_memory error:', memDelRes.error.message || memDelRes.error);
      }
      if (msgDelRes?.error) {
        console.warn('[AiMention] resetAiMemory ai_chat_messages error:', msgDelRes.error.message || msgDelRes.error);
      }
    } catch (err) {
      console.warn('[AiMention] resetAiMemory DB warning:', err.message);
    }
  }

  const rawConfirm = isFuyumi
    ? 'Tuân lệnh Tiểu thư. Em đã dọn sạch ký ức trò chuyện trước đây để bắt đầu lại từ đầu cùng Người. <:ui_crown_king:1574471981275811850> <:fox_SilvervaleLove:1571059627968172054>'
    : 'Xong rồi. Toàn bộ ký ức đối thoại riêng của ngươi đã bị xóa trắng. <:fox_SilvervaleCool:1571059509642919966>';

  return {
    ok: true,
    success: true,
    ignore: false,
    should_reply: true,
    user_id: cleanId,
    reset_performed: true,
    thinking_level: 'none',
    model: 'memory_reset',
    model_used: 'memory_reset',
    used_search: false,
    reply_content: clampDiscordEmotes(rawConfirm, { min: 1, max: 2 }),
    reply: clampDiscordEmotes(rawConfirm, { min: 1, max: 2 }),
  };
}

/**
 * Điểm xử lý chính cho POST /api/ai/mention.
 */
export async function handleAiMention(payload = {}, opts = {}) {
  const rawMessage = String(payload.raw_message ?? payload.message ?? payload.content ?? '').trim();
  const requireExplicitMention = opts.requireExplicitMention !== false;
  if (requireExplicitMention && !hasExplicitBotMention(rawMessage)) {
    return {
      ok: true,
      success: true,
      ignore: true,
      should_reply: false,
      reply_content: '__IGNORE__',
      reply: '__IGNORE__',
      model: 'ignored',
      model_used: 'ignored',
      thinking_level: 'none',
      used_search: false,
      reset_performed: false,
      reason: 'no_explicit_bot_mention',
    };
  }

  const nowFn = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const nowMs = nowFn();
  const nowIso = new Date(nowMs).toISOString();

  const userId = sanitizeUserId(payload.userId || payload.user_id || '');
  if (!userId) {
    const errReply = clampDiscordEmotes('Thiếu định danh người gọi. <:fox_SilvervaleCool:1571059509642919966>', { min: 1, max: 2 });
    return {
      ok: false,
      success: false,
      ignore: false,
      should_reply: true,
      status: 400,
      error: 'INVALID_USER_ID',
      reply_content: errReply,
      reply: errReply,
      thinking_level: 'none',
      model: 'none',
      model_used: 'none',
      used_search: false,
      reset_performed: false,
    };
  }

  const isFuyumi = userId === FUYUMI_USER_ID;
  const username = pickCleanDisplayValue(payload.username || payload.authorName || payload.author_name) || (isFuyumi ? 'Tiểu thư Fuyumi' : 'Đạo hữu');
  const channelId = String(payload.channelId || payload.channel_id || 'unknown').trim() || 'unknown';
  const messageId = payload.messageId || payload.message_id ? String(payload.messageId || payload.message_id).trim() : null;
  const replyToMessageId = payload.replyToMessageId || payload.reply_to_message_id ? String(payload.replyToMessageId || payload.reply_to_message_id).trim() : null;
  const cleanedMessage = stripBotMention(rawMessage);
  const { resolvedReplyToUserId: replyToUserId, cleanReplyContent: replyContent } = normalizeReplyInputs({
    replyToUserId: payload.replyToUserId ?? payload.reply_to_user_id,
    replyContent: payload.replyContent ?? payload.reply_content,
  });
  const replyAuthor = pickCleanDisplayValue(payload.replyAuthor || payload.reply_author || '');

  // Soft cooldown cho user thường (3,000 ms), áp dụng trước cả reset memory để chống spam DB; miễn trừ hoàn toàn cho Tiểu thư Fuyumi
  let hadPrevCooldown = false;
  let prevCooldownTs = 0;
  if (!isFuyumi) {
    pruneCooldownMap(nowMs);
    hadPrevCooldown = userCooldownMap.has(userId);
    prevCooldownTs = userCooldownMap.get(userId) || 0;
    const elapsed = nowMs - prevCooldownTs;
    if (prevCooldownTs > 0 && elapsed >= 0 && elapsed < AI_MENTION_COOLDOWN_MS) {
      const cdReply = clampDiscordEmotes('Bình tĩnh, đừng vội vã gọi liên tiếp như vậy. Chờ một nhịp rồi nói tiếp. <a:fox_SilvervaleAnimeGlasses:1571059663842185227>', { min: 1, max: 2 });
      return {
        ok: true,
        success: true,
        ignore: false,
        should_reply: true,
        rate_limited: true,
        cooldown_remaining_ms: AI_MENTION_COOLDOWN_MS - elapsed,
        reply_content: cdReply,
        reply: cdReply,
        thinking_level: 'none',
        model: 'cooldown',
        model_used: 'cooldown',
        used_search: false,
        reset_performed: false,
      };
    }
    userCooldownMap.set(userId, nowMs);
  }

  // Kiểm tra yêu cầu reset bộ nhớ cá nhân (tuyệt đối không đánh nhầm "reset bí cảnh", "reset tháp"...)
  if (isResetMemoryCommand(rawMessage)) {
    return resetAiMemory(userId, opts);
  }

  const restoreUserCooldownOnFailure = () => {
    if (isFuyumi) return;
    if (hadPrevCooldown) {
      userCooldownMap.set(userId, prevCooldownTs);
    } else {
      userCooldownMap.delete(userId);
    }
  };

  const hasExplicitGoogleKey = Object.hasOwn(opts, 'apiKey') && String(opts.apiKey || '').trim() !== '';
  const hasExplicitOpenAiKey = Object.hasOwn(opts, 'openaiApiKey');
  const openaiApiKey = hasExplicitOpenAiKey
    ? String(opts.openaiApiKey || '').trim()
    : (hasExplicitGoogleKey ? '' : String(process.env.AI_OPENAI_API_KEY || '').trim());
  const googleApiKey = Object.hasOwn(opts, 'apiKey')
    ? String(opts.apiKey || '').trim()
    : String(process.env.GEMINI_API_KEY || '').trim();
  const useExpandedMemory = Boolean(openaiApiKey);

  const db = getActiveDb(opts);
  const memoryState = await loadThreeTierMemory(db, {
    userId,
    channelId,
    replyToMessageId,
    replyToUserId,
    replyContent,
    replyAuthor,
    channelLimit: useExpandedMemory ? EXPANDED_TIER1_CHANNEL_LIMIT : TIER1_CHANNEL_LIMIT,
    userRowLimit: useExpandedMemory ? EXPANDED_TIER2_USER_ROW_LIMIT : TIER2_USER_ROW_LIMIT,
  });

  const hasReply = Boolean(
    replyToMessageId
    || replyToUserId
    || memoryState.replyTarget?.content
    || memoryState.replyTarget?.contextLabel
  );
  const thinkingLevel = classifyThinkingLevel(rawMessage, {
    hasReply,
    recentTurns: Math.floor((memoryState.userMsgs?.length || 0) / 2),
  });
  const useSearch = needsGoogleSearchGrounding(rawMessage);
  const ragQuery = buildContextAwareRagQuery(
    cleanedMessage || rawMessage,
    memoryState.replyTarget,
    memoryState.userMsgs,
    useExpandedMemory,
  );
  const rag = selectRelevantKnowledgeSlices(
    ragQuery,
    useExpandedMemory
      ? { maxChars: EXPANDED_RAG_MAX_CHARS, maxSlices: EXPANDED_RAG_MAX_SLICES, alwaysIncludeCore: true }
      : { maxChars: 1800, maxSlices: 3 },
  );

  const systemPromptRaw = buildAiSystemPrompt({
    userId,
    username,
    knowledgeText: rag.text,
    memorySummary: memoryState.userMem?.summary || '',
    memoryFacts: memoryState.userMem?.facts_json || [],
  });
  const currentMessageLine = `[Tin nhắn hiện tại từ ${isFuyumi ? 'Tiểu thư Fuyumi' : username}]: ${cleanedMessage || '(vừa nhắc tên Nhiễm Nhiễm)'}`;
  const fitted = fitPromptWithinTokenBudget({
    systemPrompt: systemPromptRaw,
    channelMsgs: memoryState.chanMsgs,
    userMsgs: memoryState.userMsgs,
    replyContext: memoryState.replyTarget,
    currentMessageLine,
    maxContextTokens: resolveMaxContextTokens(opts.maxContextTokens),
    reserveOutputTokens: 1536,
  });

  if (!openaiApiKey && !googleApiKey) {
    restoreUserCooldownOnFailure();
    const missingReply = isFuyumi
      ? 'Tiểu thư ơi, khóa trí tuệ backend hiện chưa được nạp nên em tạm chưa kết nối được. <:ui_crown_king:1574471981275811850> <:fox_SilvervaleLove:1571059627968172054>'
      : 'Hệ thống tư duy tạm thời ngoại tuyến, lát nữa quay lại sau. <:fox_SilvervaleCool:1571059509642919966>';
    const missingClamped = clampDiscordEmotes(missingReply, { min: 1, max: 2 });
    return {
      ok: true,
      success: true,
      ignore: false,
      should_reply: true,
      fallback_used: true,
      reply_content: missingClamped,
      reply: missingClamped,
      thinking_level: thinkingLevel,
      model: 'fallback_no_key',
      model_used: 'fallback_no_key',
      provider_used: 'fallback',
      context_tokens_est: fitted.totalEstimatedTokens,
      used_search: false,
      reset_performed: false,
    };
  }

  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const resolvedOpenAiBaseUrl = opts.openaiBaseUrl || process.env.AI_OPENAI_BASE_URL || DEFAULT_OPENAI_BASE_URL;
  const resolvedOpenAiModel = opts.openaiModel || process.env.AI_OPENAI_MODEL || DEFAULT_OPENAI_MODEL;
  const isShopDonkHydrogen = /shopdonk\.com/i.test(resolvedOpenAiBaseUrl) && /gemini-4-hydrogen/i.test(resolvedOpenAiModel);
  const envEffortNorm = String(process.env.AI_OPENAI_REASONING_EFFORT || '').trim().toLowerCase();
  const effectiveReasoningEffort = opts.reasoningEffort !== undefined
    ? opts.reasoningEffort
    : (isShopDonkHydrogen || ['off', 'none', 'false', '0'].includes(envEffortNorm) ? false : undefined);
  const rawEnvOpenAiTimeout = Number(process.env.AI_OPENAI_TIMEOUT_MS);
  const effectiveOpenAiTimeoutMs = opts.openaiTimeoutMs !== undefined
    ? opts.openaiTimeoutMs
    : Math.max(
        LIVE_OPENAI_TIMEOUT_FLOOR_MS,
        Number.isFinite(rawEnvOpenAiTimeout) && rawEnvOpenAiTimeout > 0
          ? rawEnvOpenAiTimeout
          : DEFAULT_OPENAI_TIMEOUT_MS,
      );

  const e2eBudgetMs = Math.max(
    2000,
    Math.min(AI_E2E_DEADLINE_MS, Math.floor(Number(opts.e2eDeadlineMs) || AI_E2E_DEADLINE_MS)),
  );
  const e2eStartedAt = Date.now();
  const deadlineAtMs = e2eStartedAt + e2eBudgetMs;

  const logProviderFailure = (stage, res) => {
    console.warn('[AiMention] provider failure', {
      stage,
      provider: res?.providerUsed || 'unknown',
      model: res?.modelUsed || 'unknown',
      error: res?.error || 'unknown',
      elapsedMs: res?.elapsedMs ?? (Date.now() - e2eStartedAt),
      totalElapsedMs: Date.now() - e2eStartedAt,
      useSearch,
      thinkingLevel,
      channelId,
    });
  };

  const tryOpenAiPrimary = () => callOpenAiCompatibleChat({
    apiKey: openaiApiKey,
    baseUrl: resolvedOpenAiBaseUrl,
    model: resolvedOpenAiModel,
    reasoningEffort: effectiveReasoningEffort,
    timeoutMs: effectiveOpenAiTimeoutMs,
    deadlineAtMs,
    maxTokens: fitted.reserveOutputTokens || 1536,
    systemPrompt: fitted.systemPrompt,
    userPrompt: fitted.userPrompt,
    thinkingLevel,
    fetchImpl,
  });
  const tryGeminiFallback = ({ withSearchFlag }) => callGeminiWithFallback({
    apiKey: googleApiKey,
    systemPrompt: fitted.systemPrompt,
    userPrompt: fitted.userPrompt,
    thinkingLevel,
    useSearch: withSearchFlag,
    deadlineAtMs,
    fetchImpl,
  });

  let aiRes = { ok: false, modelUsed: 'fallback', providerUsed: 'fallback', usedSearch: false };
  let anyContentFiltered = false;
  if (useSearch) {
    if (googleApiKey) {
      aiRes = await tryGeminiFallback({ withSearchFlag: true });
      if (aiRes.contentFiltered) anyContentFiltered = true;
      if (!aiRes.ok) logProviderFailure('primary_search', aiRes);
    }
    if (!aiRes.ok && openaiApiKey) {
      aiRes = await tryOpenAiPrimary();
      if (aiRes.contentFiltered) anyContentFiltered = true;
      if (!aiRes.ok) logProviderFailure('fallback_openai', aiRes);
    }
  } else {
    if (openaiApiKey) {
      aiRes = await tryOpenAiPrimary();
      if (aiRes.contentFiltered) anyContentFiltered = true;
      if (!aiRes.ok) logProviderFailure('primary_openai', aiRes);
    }
    if (!aiRes.ok && googleApiKey) {
      aiRes = await tryGeminiFallback({ withSearchFlag: false });
      if (aiRes.contentFiltered) anyContentFiltered = true;
      if (!aiRes.ok) logProviderFailure('fallback_gemini', aiRes);
    }
  }

  if (!aiRes.ok) {
    if (anyContentFiltered) {
      const refusalReply = isFuyumi
        ? 'Tiểu thư ơi, nội dung vừa rồi chạm giới hạn an toàn nên em không thể xử lý theo cách đó. Người diễn đạt lại nhẹ nhàng hơn giúp em nhé. <a:su_sakura:1573411580366815302> <:fox_SilvervaleLove:1571059627968172054>'
        : 'Ta không tiếp nhận yêu cầu vượt giới hạn hay cố phá vỡ quy tắc hệ thống. Đổi cách hỏi cho đàng hoàng rồi nói tiếp. <:fox_SilvervaleCool:1571059509642919966>';
      const refusalClamped = clampDiscordEmotes(refusalReply, { min: 1, max: 2 });
      // Tuyệt đối KHÔNG lưu prompt/refusal bị content_filter vào ai_chat_messages hoặc ai_user_memory để tránh đầu độc lịch sử kênh/user
      return {
        ok: true,
        success: true,
        ignore: false,
        should_reply: true,
        fallback_used: false,
        content_filtered: true,
        reply_content: refusalClamped,
        reply: refusalClamped,
        thinking_level: thinkingLevel,
        model: 'content_filtered',
        model_used: 'content_filtered',
        provider_used: 'safety_filter',
        context_tokens_est: fitted.totalEstimatedTokens,
        used_search: false,
        reset_performed: false,
      };
    }

    restoreUserCooldownOnFailure();
    const errReply = isFuyumi
      ? 'Tiểu thư thứ lỗi, luồng suy luận vừa chập chờn một nhịp. Người nhắc lại giúp em nhé. <a:su_sakura:1573411580366815302> <:fox_SilvervaleLove:1571059627968172054>'
      : 'Mạng linh thức vừa gián đoạn, thử hỏi lại sau một nhịp. <:fox_SilvervaleCool:1571059509642919966>';
    const errClamped = clampDiscordEmotes(errReply, { min: 1, max: 2 });
    return {
      ok: true,
      success: true,
      ignore: false,
      should_reply: true,
      fallback_used: true,
      reply_content: errClamped,
      reply: errClamped,
      thinking_level: thinkingLevel,
      model: 'fallback',
      model_used: 'fallback',
      provider_used: 'fallback',
      context_tokens_est: fitted.totalEstimatedTokens,
      used_search: false,
      reset_performed: false,
    };
  }

  // Làm sạch emoji trước khi cắt để bảo toàn [...] và đếm chính xác độ dài; chặn trường hợp LLM chỉ trả emoji Unicode gây chuỗi rỗng
  let cleanReply = clampDiscordEmotes(aiRes.text, { min: 0, max: 2 });
  if (!cleanReply) {
    cleanReply = isFuyumi
      ? 'Dạ Tiểu thư, em đã rõ. Người cần em giải thích thêm chi tiết nào không? <:fox_SilvervaleLove:1571059627968172054>'
      : 'Nói rõ ý ngươi hơn đi, ta không đoán qua biểu tượng. <:fox_SilvervaleCool:1571059509642919966>';
  }
  if (cleanReply.length > AI_MAX_DISCORD_REPLY_LEN - 45) {
    cleanReply = truncateDiscordSafe(cleanReply, AI_MAX_DISCORD_REPLY_LEN - 45);
  }
  cleanReply = clampDiscordEmotes(cleanReply, { min: 1, max: 2 });
  if (cleanReply.length >= 1900) {
    cleanReply = truncateDiscordSafe(cleanReply, AI_MAX_DISCORD_REPLY_LEN);
  }

  // Nếu nhà cung cấp sơ cấp đã gắn cờ contentFiltered cho prompt này, không lưu prompt vào lịch sử để tránh đầu độc các lượt sau
  if (!anyContentFiltered) {
    const hookPromise = persistAiMentionMemory(db, {
      userId,
      username,
      channelId,
      messageId,
      replyToMessageId,
      userMessage: cleanedMessage || rawMessage,
      assistantReply: cleanReply,
      prevMemory: memoryState.userMem,
      nowIso,
      expandedMemory: useExpandedMemory,
    }).catch((err) => {
      console.warn('[AiMention] Memory post-hook error:', err.message);
    });

    if (opts.awaitMemoryHook === true) {
      await hookPromise;
    } else if (opts.awaitMemoryHook !== false) {
      let timerId = null;
      await Promise.race([
        hookPromise,
        new Promise((resolve) => {
          timerId = setTimeout(resolve, 1500);
          timerId.unref?.();
        }),
      ]).finally(() => {
        if (timerId) clearTimeout(timerId);
      });
    }
  }

  return {
    ok: true,
    success: true,
    ignore: false,
    should_reply: true,
    reply_content: cleanReply,
    reply: cleanReply,
    thinking_level: thinkingLevel,
    model: aiRes.modelUsed,
    model_used: aiRes.modelUsed,
    provider_used: aiRes.providerUsed || (useSearch ? 'gemini' : 'openai_compat'),
    context_tokens_est: fitted.totalEstimatedTokens,
    used_search: Boolean(aiRes.usedSearch),
    reset_performed: false,
  };
}
