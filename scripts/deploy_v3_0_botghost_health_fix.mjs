/**
 * scripts/deploy_v3_0_botghost_health_fix.mjs
 *
 * Official SuMi Ver 3.0 BotGhost Live Health, Security & 15-Minute Error-Guard Patcher:
 *   1. [CRITICAL] `/pet` (`pet_chat_gemini_api` + `pet_chat_save_api`):
 *      - Migrates direct `generativelanguage.googleapis.com?key=AQ.Ab8...` (and `x-goog-api-key`)
 *        to `POST https://api.thodong.com/api/pet/chat/generate` with `x-api-key: {SECRET_BACKEND_KEY}`.
 *      - Zero plaintext Gemini keys anywhere in BotGhost.
 *      - Updates `pet_chat_save_api` to consume `{pet_ai_res.response.text}` & `{pet_ai_res.response.parts.0..7}`.
 *   2. [HIGH] `/battle` (`battle_api`):
 *      - Patches hardcoded `{"options":{"maxTurns":30}}` -> `{"options":{"maxTurns":60}}`
 *        for 60-turn Sudden Death parity.
 *   3. [HIGH] `/tienhoa` (all 6 Tab-1 `*_m_pet` modals + `opt_muc_phi` slash option):
 *      - Aligns `lt_tier` tiers `1000/3000/5000/7000/9000` (`defaultValue: "9000"`)
 *        to live backend tiers `5000/10000/15000/22000/30000` (`defaultValue: "5000"`).
 *   4. [HIGH] `/thuongtra` (`tt_j1_pot_full`):
 *      - Fixes copy-paste variable typo `{tt_j2_res.response.image_url}` -> `{tt_j1_res.response.image_url}`
 *        (20 live `BG_COULD_NOT_SET_EMBED_IMAGE` hits).
 *   5. [HIGH] `/dungeon` (`dg_ack_gate_done_msg` + all 11 `dg_h{0..10}_to_end` -> `dg_end_s{0..10}_msg`):
 *      - Fixes unbound ack placeholder `{dg_ack_gate_ack_res.response.message}` -> `{dg_ack_ack_res.response.message}`.
 *      - Guards every `dg_h*_to_end` else-branch on `{dg_s*.response.thumbnail_url} starts_with "https://"`
 *        before entering `dg_end_s*_msg`, routing upstream 502/503 non-JSON failures to a clean
 *        V2 text-only `dg_door_api_fallback_msg` (0 `BG_PICTURE_LEFT_OUT` crashes).
 *   6. [HIGH] `/explorer` (`ex_btn_ref_claim` + versioned R2 map URL):
 *      - Fixes cross-branch `editId` mismatch by routing `ex_btn_ref_claim` through
 *        `ex_ref_claim_api -> ex_ref_claim_ok -> ex_ref_claim_edit` (`target.editId: "ex_hub_locked_msg"`)
 *        + `ex_ref_claim_info`.
 *      - Replaces unversioned `https://cdn.thodong.com/maps/explorer_world_map_v14.webp` with
 *        the canonical versioned R2 URL from `src/config/r2_manifest.json`.
 *   7. [HIGH] 28+ `*_ack` Cascade Fix + 15-Minute `DISCORD_50027` / `BG_REPLY_TOO_LATE` Guard + `/delticket` Close Limit:
 *      - Enables `success_handles: true` on all `*_ack` / `*_thinking` / loading reply->editId nodes
 *        and moves main flow edges to `sourceHandle: "success_actions"` (0 `error_actions` edges) so failed
 *        acks NEVER waste API calls or cascade into `editId` (`BG_COULD_NOT_FIND_THE_MESSAGE_OR_CHANNEL`).
 *      - Wraps `target.editId` messages with `success_handles: true` + `error_actions -> err_expired_15m_msg`
 *        (ephemeral friendly Vietnamese 15-minute expiry notice with `success_handles: true`, 0 `error_actions`).
 *      - Upgrades `root.data.data` to BotGhost's native `When it fails` (`error_mode: "simple"`,
 *        `error_reply: "friendly"`, `error_ephemeral: true`, `error_stop: true`) and prunes the legacy
 *        double-crashing `error_handler -> err_wait -> err_fallback_msg / action_3_6d1a_9853 / act_error_msg`
 *        subtree (`reply: true`) so expired interactions NEVER trigger duplicate Error Log spam.
 *      - Adds `press_limit: true`, `press_limit_total: "1"`, `press_limit_message` to `/delticket` close button
 *        (`v2_button_comp_1780383085778_qn049rwqt` + mirrored V2 component in `action_7_8f7d_6848`)
 *        and sets `success_handles: true` on leaf `action_30_c6bf_a85a` (`channel_delete`).
 *
 * STRICT SAFETY:
 *   - Defaults to `--dry-run` (100% READ-ONLY against Chrome CDP `9222` Redux state; 0 BotGhost saves/clicks).
 *   - Supports `--offline-dry-run` (against local backup JSON without Chrome CDP).
 *   - `--apply` requires explicit CLI flag and uses hardened `deployItemViaHardenedCDP`
 *     (`setSelected(stringIdOrNull)`, `No problems`, `validateSave === true`, `builderSaveRequired === false`,
 *     LZString Base64 post-save cloud audit).
 *
 * Usage:
 *   node scripts/deploy_v3_0_botghost_health_fix.mjs --dry-run
 *   node scripts/deploy_v3_0_botghost_health_fix.mjs --offline-dry-run
 *   node scripts/deploy_v3_0_botghost_health_fix.mjs --apply
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import LZString from 'lz-string';

import {
  CANONICAL_ADV_MSG_NODE_OPTIONS,
  OFFLINE_ACT_NODE_OPTIONS,
  OFFLINE_COND_NODE_OPTIONS,
  validateGraph,
  validateRegexSafety,
} from './ga_builder_lib.mjs';
import {
  ensureBuilderMounted20s,
  scanBotGhostInventory as scanBotGhostInventoryV26,
  deployItemViaHardenedCDP,
} from './deploy_v2_6_release_botghost.mjs';
import { RETIRED_V27_COMMANDS } from './deploy_v2_7_release_botghost.mjs';

if (!globalThis.WebSocket) {
  globalThis.WebSocket = WebSocket;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const BACKEND_BASE = 'https://api.thodong.com';
export const CDN_BASE = 'https://cdn.thodong.com';
export const R2_MANIFEST_PATH = path.join(ROOT, 'src', 'config', 'r2_manifest.json');
export const UNVERSIONED_EXPLORER_MAP_URL = 'https://cdn.thodong.com/maps/explorer_world_map_v14.webp';
export const DEFAULT_FALLBACK_EXPLORER_MAP_URL =
  'https://cdn.thodong.com/v2/657c3cc2/assets/maps/explorer_world_map_v14.webp';

export const DEFAULT_HEALTH_FIX_BACKUP_OUT_PATH = path.join(
  ROOT,
  'tmp',
  'botghost_v3_0_health_fix_pre_apply_backup.json',
);

export const DEFAULT_OFFLINE_BACKUPS = [
  DEFAULT_HEALTH_FIX_BACKUP_OUT_PATH,
  path.join(ROOT, 'tmp', 'botghost_v3_0_health_fix_live_snapshot.json'),
  path.join(ROOT, 'tmp', 'botghost_v3_0_pre_release_backup.json'),
  path.join(ROOT, 'tmp', 'botghost_lendon_v2_pre_apply_backup.json'),
];

export const WARN_EMOJI = '<:ui_warn:1574471892511891537>';
export const MUSIC_WARN_EMOJI = '<:kitsune_warn:1571059198572109915>';

export const FRIENDLY_ERROR_REPLY_TEXT =
  `${WARN_EMOJI} Lệnh tạm gián đoạn hoặc bảng đã quá hạn 15 phút. Đạo hữu vui lòng gọi lại lệnh mới nhé!`;

export const MUSIC_ERROR_REPLY_TEXT =
  `${MUSIC_WARN_EMOJI} Không thể xử lý lệnh nhạc lúc này hoặc bảng đã quá hạn 15 phút. Mẹo: rút ngắn từ khóa hoặc dán link SoundCloud/Spotify, rồi gọi lại lệnh mới nhé!`;

export const EXPIRED_15M_TITLE = `${WARN_EMOJI} Bảng Lệnh Đã Quá Hạn 15 Phút`;
export const EXPIRED_15M_DESC =
  'Bảng tương tác này đã quá giới hạn 15 phút của Discord hoặc kết nối vừa gián đoạn. Đạo hữu vui lòng gọi lại lệnh mới để tiếp tục nhé!';

export const DUNGEON_FALLBACK_TITLE = `### ${WARN_EMOJI} Kết Nối Bí Cảnh Gián Đoạn`;
export const DUNGEON_FALLBACK_BODY =
  'Máy chủ Bí Cảnh tạm thời bận hoặc mất phản hồi. Tiến trình tầng hiện tại của Đạo hữu vẫn được bảo toàn — vui lòng bấm lại cửa hoặc gọi lại `/dungeon` nhé!';

export const DELTICKET_CLOSE_LIMIT_MSG =
  `${WARN_EMOJI} Ticket này đang được đóng rồi, vui lòng đợi vài giây nhé!`;

export const TIENHOA_LT_TIERS = Object.freeze(['5000', '10000', '15000', '22000', '30000']);
export const TIENHOA_MODAL_LABEL = 'Mức phí LT (5000/10000/15000/22000/30000)';
export const TIENHOA_MODAL_PLACEHOLDER = '5000 (60%) .. 30000 (100%)';
export const TIENHOA_MODAL_DEFAULT = '5000';
export const TIENHOA_OPT_DESC = 'Gói phí LT Tiến Hóa Pet (5000=60% .. 30000=100%)';

// Sacred/untouched commands: never modify SePay /qr or untouched legacy admin commands
export const SKIP_COMMAND_NAMES = new Set([
  'qr',
  'ticket',
  'sticky-set',
  'sticky-off',
  'giveaway_create',
  'warn',
  'delwarn',
  'checkwarn',
  'getorder',
  ...RETIRED_V27_COMMANDS,
]);

// Commands that have pre-existing legacy Unicode in untouched embeds (zero NEW Unicode still enforced)
export const LEGACY_UNICODE_ALLOWED_COMMANDS = new Set(['banggia']);

export const MUSIC_COMMAND_NAMES = new Set(['play', 'music', 'queue', 'sound']);

export const TIER1_EXPLICIT_BUG_COMMANDS = Object.freeze([
  'pet',
  'battle',
  'tienhoa',
  'thuongtra',
  'dungeon',
  'explorer',
  'delticket',
]);

export const TIER2_ERROR_LOG_COMMANDS = Object.freeze([
  'roles',
  'inv',
  'tournament',
  'cauca',
  'phapbao',
  'nhiemvu',
  'thutrieu',
  'linhmach',
  'luyendan',
  'info',
  'top',
  'quanli',
  'exchange',
  'banggia',
]);

const UNICODE_PICTO_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/u;
const PLAINTEXT_GEMINI_KEY_RE =
  /generativelanguage\.googleapis\.com|x-goog-api-key|AQ\.[A-Za-z0-9._-]{15,}|AIza[A-Za-z0-9_-]{20,}/i;

const COMPONENT_NODE_TYPES = new Set([
  'advMessageButton',
  'advMessageSelectMenu',
  'button',
  'selectMenuOption',
]);

function cloneJson(x) {
  return JSON.parse(JSON.stringify(x));
}

export function decompressBotGhostTree(entry) {
  if (Array.isArray(entry?.elements)) return cloneJson(entry.elements);
  if (!entry?.compressed_tree) return null;
  const raw =
    LZString.decompressFromBase64(entry.compressed_tree) ||
    LZString.decompress(entry.compressed_tree) ||
    LZString.decompressFromUTF16(entry.compressed_tree);
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : parsed?.elements || null;
}

export function resolveExplorerMapVersionedUrl(manifestPath = R2_MANIFEST_PATH) {
  try {
    if (manifestPath && fs.existsSync(manifestPath)) {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const files = manifest?.files || manifest?.entries || manifest || {};
      const r2Key = files['assets/maps/explorer_world_map_v14.webp'];
      if (typeof r2Key === 'string' && r2Key.trim()) {
        return `${CDN_BASE}/${r2Key.replace(/^\/+/, '')}`;
      }
    }
  } catch {
    // Fall back to canonical known versioned manifest path
  }
  return DEFAULT_FALLBACK_EXPLORER_MAP_URL;
}

function makeUniqueEdgeId(existingIds, baseId) {
  if (!existingIds.has(baseId)) {
    existingIds.add(baseId);
    return baseId;
  }
  let idx = 2;
  while (existingIds.has(`${baseId}_${idx}`)) idx += 1;
  const next = `${baseId}_${idx}`;
  existingIds.add(next);
  return next;
}

function makeEdge(source, target, { sourceHandle, targetHandle, type = 'custom', existingIds } = {}) {
  const sh = sourceHandle || '';
  const th = targetHandle || '';
  const rawId = `reactflow__edge-${source}${sh}-${target}${th}`;
  const id = existingIds ? makeUniqueEdgeId(existingIds, rawId) : rawId;
  return {
    source,
    target,
    ...(sourceHandle ? { sourceHandle } : {}),
    ...(targetHandle ? { targetHandle } : {}),
    type,
    animated: false,
    arrowHeadType: 'arrowclosed',
    id,
  };
}

function isFlowOutEdge(edge, nodesById) {
  if (!edge || !edge.source || !edge.target) return false;
  if (edge.sourceHandle === 'components_source') return false;
  const targetNode = nodesById.get(edge.target);
  if (targetNode && COMPONENT_NODE_TYPES.has(targetNode.type)) return false;
  return (
    edge.sourceHandle === undefined ||
    edge.sourceHandle === null ||
    edge.sourceHandle === '' ||
    edge.sourceHandle === 'action'
  );
}

function promoteOutFlowEdgesToSuccessHandles(els, nodeId) {
  const nodesById = new Map(els.filter((e) => e && !e.source).map((e) => [e.id, e]));
  const existingEdgeIds = new Set(els.filter((e) => e && e.source && e.target).map((e) => e.id));
  let changed = 0;

  for (const edge of els) {
    if (!edge || edge.source !== nodeId || !edge.target) continue;
    if (!isFlowOutEdge(edge, nodesById)) continue;
    existingEdgeIds.delete(edge.id);
    edge.sourceHandle = 'success_actions';
    const th = edge.targetHandle || '';
    edge.id = makeUniqueEdgeId(
      existingEdgeIds,
      `reactflow__edge-${edge.source}success_actions-${edge.target}${th}`,
    );
    changed += 1;
  }
  return changed;
}

function commandUsesComponentsV2(els) {
  return els.some(
    (e) =>
      e &&
      !e.source &&
      e.type === 'action' &&
      e.data?.data?.type === 'advanced_message' &&
      e.data?.data?.useComponentsV2 === true &&
      e.id !== 'err_fallback_msg' &&
      e.id !== 'err_expired_15m_msg',
  );
}

function buildExpired15mNode(usesV2 = false) {
  const data = usesV2
    ? {
        type: 'advanced_message',
        validated: true,
        linked: true,
        messageType: 'basic',
        useComponentsV2: true,
        ephemeral: true,
        message_hidden: true,
        stay_hidden: true,
        target: { reply: true },
        success_handles: true,
        message: { content: '', embeds: [] },
        components: [],
        componentsV2Data: {
          version: 2,
          components: [
            {
              id: 'comp_v30_err15m_cnt',
              type: 'container',
              parent_id: null,
              data: { accent_color: '#f59e0b', spoiler: false },
            },
            {
              id: 'comp_v30_err15m_hdr',
              type: 'text',
              parent_id: 'comp_v30_err15m_cnt',
              data: {
                content: `### ${EXPIRED_15M_TITLE}`,
                allowed_mentions: [],
              },
            },
            {
              id: 'comp_v30_err15m_sep',
              type: 'separator',
              parent_id: 'comp_v30_err15m_cnt',
              data: { spacing: 'SMALL', divider: 'true' },
            },
            {
              id: 'comp_v30_err15m_body',
              type: 'text',
              parent_id: 'comp_v30_err15m_cnt',
              data: {
                content: EXPIRED_15M_DESC,
                allowed_mentions: [],
              },
            },
          ],
          validation: {
            isValid: true,
            emptyContainers: [],
            sectionsWithoutAccessories: [],
            emptyActionRows: [],
            sectionsWithoutText: [],
          },
        },
        reactions: '',
      }
    : {
        type: 'advanced_message',
        validated: true,
        linked: true,
        messageType: 'basic',
        useComponentsV2: false,
        ephemeral: true,
        message_hidden: true,
        stay_hidden: true,
        target: { reply: true },
        success_handles: true,
        message: {
          content: '',
          embeds: [
            {
              title: EXPIRED_15M_TITLE,
              description: EXPIRED_15M_DESC,
              color: '#f59e0b',
              url: '',
              thumbnail: { url: '' },
              image: { url: '' },
              footer: { text: 'SuMi Family • Bảo Vệ Quá Hạn 15 Phút', icon_url: '' },
            },
          ],
        },
        components: [],
        componentsV2Data: null,
        reactions: '',
      };

  return {
    id: 'err_expired_15m_msg',
    type: 'action',
    draggable: true,
    position: { x: -450, y: 260 },
    width: 430,
    height: 111,
    data: {
      node_options: { ...CANONICAL_ADV_MSG_NODE_OPTIONS },
      data,
    },
  };
}

// ============================================================================
// 1. [CRITICAL] /pet — Remove Plaintext Gemini Key & Migrate to Backend Proxy
// ============================================================================
export function patchPetGeminiProxy(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  let patchedCount = 0;

  const targetUrl = `${BACKEND_BASE}/api/pet/chat/generate`;
  const targetHeaders = [
    { key: 'Content-Type', value: 'application/json' },
    { key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' },
  ];
  const targetGenerateBody = JSON.stringify({
    userId: '{user_id}',
    petId: '{pet_chat_prep.response.pet_id}',
    systemPrompt: '{pet_chat_prep.response.gemini_system_prompt}',
    historyText: '{pet_chat_prep.response.gemini_history_text}',
    userMessage: '{pet_chat_prep.response.user_message}',
    temperature: 0.85,
    maxOutputTokens: 512,
  });
  const targetSaveBody = JSON.stringify({
    userId: '{user_id}',
    userMessage: '{pet_chat_prep.response.user_message}',
    petReply: '{pet_ai_res.response.text}',
    usedAi: true,
    petId: '{pet_chat_prep.response.pet_id}',
    username: '{user_displayName}',
    avatarUrl: '{user_icon}',
    petParts: [
      '{pet_ai_res.response.parts.0}',
      '{pet_ai_res.response.parts.1}',
      '{pet_ai_res.response.parts.2}',
      '{pet_ai_res.response.parts.3}',
      '{pet_ai_res.response.parts.4}',
      '{pet_ai_res.response.parts.5}',
      '{pet_ai_res.response.parts.6}',
      '{pet_ai_res.response.parts.7}',
    ],
  });

  for (const el of els) {
    if (!el || el.source) continue;
    const d = el.data?.data;
    if (el.id === 'pet_chat_gemini_api' && d?.type === 'api_action' && d.request_options) {
      const ro = d.request_options;
      if (ro.url !== targetUrl) {
        ro.url = targetUrl;
        patchedCount += 1;
      }
      if (ro.method !== 'POST') {
        ro.method = 'POST';
        patchedCount += 1;
      }
      if (JSON.stringify(ro.headers || []) !== JSON.stringify(targetHeaders)) {
        ro.headers = cloneJson(targetHeaders);
        patchedCount += 1;
      }
      if (ro.rawBody !== targetGenerateBody) {
        ro.rawBody = targetGenerateBody;
        patchedCount += 1;
      }
      if (el.data?.node_options?.description && /Gemini 3\.5/i.test(el.data.node_options.description)) {
        el.data.node_options.description = 'Call Backend Pet Chat Proxy API';
        patchedCount += 1;
      }
      d.validated = true;
    }

    if (el.id === 'pet_chat_save_api' && d?.type === 'api_action' && d.request_options) {
      const ro = d.request_options;
      if (ro.rawBody !== targetSaveBody) {
        ro.rawBody = targetSaveBody;
        patchedCount += 1;
      }
      d.validated = true;
    }
  }

  return Object.assign(els, { elements: els, patchedCount });
}

// ============================================================================
// 2. [HIGH] /battle — Hardcoded maxTurns: 30 -> 60 (60-Turn Sudden Death)
// ============================================================================
export function patchBattleMaxTurns60(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  let patchedCount = 0;

  for (const el of els) {
    if (!el || el.source) continue;
    const d = el.data?.data;
    if (el.id === 'battle_api' && d?.type === 'api_action' && typeof d.request_options?.rawBody === 'string') {
      const prev = d.request_options.rawBody;
      const next = prev.replace(/"maxTurns"\s*:\s*30\b/g, '"maxTurns":60');
      if (next !== prev) {
        d.request_options.rawBody = next;
        d.validated = true;
        patchedCount += 1;
      }
    }
  }

  return Object.assign(els, { elements: els, patchedCount });
}

// ============================================================================
// 3. [HIGH] /tienhoa — Tab 1 lt_tier Modal & Option Alignment
// ============================================================================
export function patchTienHoaLtTierModals(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  let patchedCount = 0;

  for (const el of els) {
    if (!el || el.source) continue;
    const d = el.data?.data;
    if (!d) continue;

    // All 6 Tab-1 m_pet modals
    if (d.type === 'modal' && /m_pet/i.test(String(el.id || '')) && Array.isArray(d.modal_settings?.components)) {
      for (const comp of d.modal_settings.components) {
        if (!comp || comp.variable !== 'lt_tier') continue;
        if (comp.label !== TIENHOA_MODAL_LABEL) {
          comp.label = TIENHOA_MODAL_LABEL;
          patchedCount += 1;
        }
        if (comp.placeholder !== TIENHOA_MODAL_PLACEHOLDER) {
          comp.placeholder = TIENHOA_MODAL_PLACEHOLDER;
          patchedCount += 1;
        }
        if (String(comp.defaultValue ?? '') !== TIENHOA_MODAL_DEFAULT) {
          comp.defaultValue = TIENHOA_MODAL_DEFAULT;
          patchedCount += 1;
        }
      }
      d.validated = true;
    }

    // Slash option opt_muc_phi (choices 1000/3000/5000/7000/9000 -> 5000/10000/15000/22000/30000)
    if (el.type === 'option' && (el.id === 'opt_muc_phi' || d.name === 'muc_phi')) {
      if (JSON.stringify(d.choices || []) !== JSON.stringify([...TIENHOA_LT_TIERS])) {
        d.choices = [...TIENHOA_LT_TIERS];
        patchedCount += 1;
      }
      if (d.description !== TIENHOA_OPT_DESC) {
        d.description = TIENHOA_OPT_DESC;
        patchedCount += 1;
      }
      d.validated = true;
    }
  }

  return Object.assign(els, { elements: els, patchedCount });
}

// ============================================================================
// 4. [HIGH] /thuongtra — tt_j1_pot_full Variable Typo (20 Live Hits)
// ============================================================================
export function patchThuongTraPotFullTypo(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  let patchedCount = 0;

  for (const el of els) {
    if (!el || el.source || el.id !== 'tt_j1_pot_full') continue;
    const embeds = el.data?.data?.message?.embeds;
    if (!Array.isArray(embeds)) continue;
    for (const emb of embeds) {
      if (emb?.image?.url === '{tt_j2_res.response.image_url}') {
        emb.image.url = '{tt_j1_res.response.image_url}';
        patchedCount += 1;
      }
    }
    el.data.data.validated = true;
  }

  return Object.assign(els, { elements: els, patchedCount });
}

// ============================================================================
// 5. [HIGH] /dungeon — Ack Placeholder + dg_h*_to_end Thumbnail Guard
// ============================================================================
function buildDungeonDoorFallbackMsgNode() {
  return {
    id: 'dg_door_api_fallback_msg',
    type: 'action',
    draggable: true,
    position: { x: 1850, y: 1200 },
    width: 430,
    height: 111,
    data: {
      node_options: { ...CANONICAL_ADV_MSG_NODE_OPTIONS },
      data: {
        type: 'advanced_message',
        validated: true,
        linked: true,
        messageType: 'basic',
        useComponentsV2: true,
        ephemeral: true,
        message_hidden: true,
        stay_hidden: true,
        target: { reply: true },
        success_handles: true,
        message: { content: '', embeds: [] },
        components: [],
        componentsV2Data: {
          version: 2,
          components: [
            {
              id: 'comp_v30_dg_door_fb_cnt',
              type: 'container',
              parent_id: null,
              data: { accent_color: '#f59e0b', spoiler: false },
            },
            {
              id: 'comp_v30_dg_door_fb_hdr',
              type: 'text',
              parent_id: 'comp_v30_dg_door_fb_cnt',
              data: {
                content: DUNGEON_FALLBACK_TITLE,
                allowed_mentions: [],
              },
            },
            {
              id: 'comp_v30_dg_door_fb_sep',
              type: 'separator',
              parent_id: 'comp_v30_dg_door_fb_cnt',
              data: { spacing: 'SMALL', divider: 'true' },
            },
            {
              id: 'comp_v30_dg_door_fb_body',
              type: 'text',
              parent_id: 'comp_v30_dg_door_fb_cnt',
              data: {
                content: DUNGEON_FALLBACK_BODY,
                allowed_mentions: [],
              },
            },
          ],
          validation: {
            isValid: true,
            emptyContainers: [],
            sectionsWithoutAccessories: [],
            emptyActionRows: [],
            sectionsWithoutText: [],
          },
        },
        reactions: '',
      },
    },
  };
}

export function patchDungeonAckAndEndThumbnailGuard(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  let patchedCount = 0;

  // 5a. Fix unbound {dg_ack_gate_ack_res.response.message} -> {dg_ack_ack_res.response.message}
  for (const el of els) {
    if (!el || el.source || el.id !== 'dg_ack_gate_done_msg') continue;
    const walkReplace = (val) => {
      if (typeof val === 'string') {
        const next = val.replace(
          /\{dg_ack_gate_ack_res\.response\./g,
          '{dg_ack_ack_res.response.',
        );
        if (next !== val) patchedCount += 1;
        return next;
      }
      if (Array.isArray(val)) return val.map(walkReplace);
      if (val && typeof val === 'object') {
        for (const k of Object.keys(val)) val[k] = walkReplace(val[k]);
        return val;
      }
      return val;
    };
    walkReplace(el.data?.data);
    if (el.data?.data) el.data.data.validated = true;
  }

  // 5b. Guard all else -> V2 thumbnail branches in /dungeon against unresolved thumbnail_url (BG_PICTURE_LEFT_OUT):
  //     - dg_h{0..10}_to_end -> dg_end_s{0..10}_msg ({dg_s{i}.response.thumbnail_url})
  //     - dg_b_ended         -> dg_ended_init_msg   ({dg_hub.response.thumbnail_url})
  //     - dg_s_end           -> dg_start_end_msg    ({dg_start.response.thumbnail_url})
  const nodesById = new Map(els.filter((e) => e && !e.source).map((e) => [e.id, e]));
  const existingEdgeIds = new Set(els.filter((e) => e && e.source && e.target).map((e) => e.id));
  const fallbackNodeId = 'dg_door_api_fallback_msg';
  let needFallbackNode = false;

  const extraElseTargets = new Map([
    ['dg_b_ended', { target: 'dg_ended_init_msg', baseVar: 'dg_hub', prefix: 'dg_ended_init' }],
    ['dg_s_end', { target: 'dg_start_end_msg', baseVar: 'dg_start', prefix: 'dg_start_end' }],
  ]);

  const edgesSnapshot = els.filter((e) => e && e.source && e.target);
  for (const edge of edgesSnapshot) {
    let endMsgId = null;
    let baseVar = null;
    let prefix = null;

    const m = /^dg_h(\d+)_to_end$/.exec(edge.source);
    if (m && edge.target === `dg_end_s${m[1]}_msg`) {
      endMsgId = `dg_end_s${m[1]}_msg`;
      baseVar = `dg_s${m[1]}`;
      prefix = `dg_end_s${m[1]}`;
    } else if (extraElseTargets.has(edge.source)) {
      const spec = extraElseTargets.get(edge.source);
      if (edge.target === spec.target) {
        endMsgId = spec.target;
        baseVar = spec.baseVar;
        prefix = spec.prefix;
      }
    }
    if (!endMsgId || !baseVar || !prefix) continue;

    const chkId = `${prefix}_img_chk`;
    const okId = `${prefix}_img_ok`;
    const badId = `${prefix}_img_bad`;
    const endNode = nodesById.get(endMsgId);
    const srcNode = nodesById.get(edge.source);
    const baseX = (srcNode?.position?.x ?? endNode?.position?.x ?? 0);
    const baseY = (srcNode?.position?.y ?? ((endNode?.position?.y ?? 200) - 220)) + 130;

    // Rewire edge: <elseBranch>[action] -> <prefix>_img_chk[action]
    existingEdgeIds.delete(edge.id);
    edge.target = chkId;
    edge.sourceHandle = edge.sourceHandle || 'action';
    edge.targetHandle = 'action';
    edge.id = makeUniqueEdgeId(
      existingEdgeIds,
      `reactflow__edge-${edge.source}${edge.sourceHandle}-${chkId}action`,
    );

    if (!nodesById.has(chkId)) {
      const chkNode = {
        id: chkId,
        type: 'condition',
        draggable: true,
        position: { x: baseX, y: baseY },
        width: 340,
        height: 111,
        data: {
          node_options: { ...OFFLINE_COND_NODE_OPTIONS.comparison },
          data: {
            type: 'condition',
            condition_type: 'comparison',
            multiple: false,
            validated: true,
            linked: true,
            base_value: `{${baseVar}.response.thumbnail_url}`,
            target: { self: true },
          },
        },
      };
      els.push(chkNode);
      nodesById.set(chkId, chkNode);
    }

    if (!nodesById.has(okId)) {
      const okNode = {
        id: okId,
        type: 'conditionChild',
        draggable: true,
        position: { x: baseX - 180, y: baseY + 130 },
        width: 320,
        height: 93,
        data: {
          node_options: { type: 'comparison' },
          data: {
            validated: true,
            type: 'starts_with',
            comparison_value: 'https://',
            ignoreCase: true,
            option: '',
            not: false,
          },
        },
      };
      els.push(okNode);
      nodesById.set(okId, okNode);
    }

    if (!nodesById.has(badId)) {
      const badNode = {
        id: badId,
        type: 'conditionChild',
        draggable: true,
        position: { x: baseX + 180, y: baseY + 130 },
        width: 260,
        height: 93,
        data: {
          node_options: { type: 'comparison' },
          data: { type: 'else', validated: true },
        },
      };
      els.push(badNode);
      nodesById.set(badId, badNode);
    }

    els.push(makeEdge(chkId, okId, { type: 'step', existingIds: existingEdgeIds }));
    els.push(makeEdge(chkId, badId, { type: 'step', existingIds: existingEdgeIds }));
    els.push(
      makeEdge(okId, endMsgId, {
        sourceHandle: 'action',
        targetHandle: 'action',
        type: 'custom',
        existingIds: existingEdgeIds,
      }),
    );
    els.push(
      makeEdge(badId, fallbackNodeId, {
        sourceHandle: 'action',
        targetHandle: 'action',
        type: 'custom',
        existingIds: existingEdgeIds,
      }),
    );

    needFallbackNode = true;
    patchedCount += 1;
  }

  if (needFallbackNode && !nodesById.has(fallbackNodeId)) {
    const fbNode = buildDungeonDoorFallbackMsgNode();
    els.push(fbNode);
    nodesById.set(fallbackNodeId, fbNode);
    patchedCount += 1;
  }

  return Object.assign(els, { elements: els, patchedCount });
}

// ============================================================================
// 6. [HIGH] /explorer — Fix ex_btn_ref_claim Cross-Branch editId & Map URL
// ============================================================================
export function patchExplorerClaimBranchAndMapUrl(
  rawElements,
  versionedMapUrl = resolveExplorerMapVersionedUrl(),
) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  let patchedCount = 0;

  // 6a. Replace all unversioned explorer_world_map_v14.webp URLs with manifest versioned URL
  if (versionedMapUrl && versionedMapUrl !== UNVERSIONED_EXPLORER_MAP_URL) {
    const walkMap = (val) => {
      if (typeof val === 'string') {
        if (val.includes(UNVERSIONED_EXPLORER_MAP_URL)) {
          patchedCount += 1;
          return val.split(UNVERSIONED_EXPLORER_MAP_URL).join(versionedMapUrl);
        }
        return val;
      }
      if (Array.isArray(val)) return val.map(walkMap);
      if (val && typeof val === 'object') {
        for (const k of Object.keys(val)) val[k] = walkMap(val[k]);
        return val;
      }
      return val;
    };
    walkMap(els);
  }

  // 6b. Fix ex_btn_ref_claim -> ex_claim_api cross-branch editId mismatch
  //     ex_ref_claim_msg edits "ex_hub_locked_msg" (never sends "ex_hub_claim_msg"),
  //     so ex_btn_ref_claim MUST edit "ex_hub_locked_msg" via its dedicated claim mini-chain!
  const nodesById = new Map(els.filter((e) => e && !e.source).map((e) => [e.id, e]));
  const existingEdgeIds = new Set(els.filter((e) => e && e.source && e.target).map((e) => e.id));
  const oldRefClaimEdge = els.find(
    (e) => e && e.source === 'ex_btn_ref_claim' && e.target === 'ex_claim_api',
  );

  if (oldRefClaimEdge) {
    const btnNode = nodesById.get('ex_btn_ref_claim');
    const baseX = (btnNode?.position?.x ?? 1200) + 20;
    const baseY = (btnNode?.position?.y ?? 1400) + 160;

    // Rewire ex_btn_ref_claim -> ex_ref_claim_api
    existingEdgeIds.delete(oldRefClaimEdge.id);
    oldRefClaimEdge.target = 'ex_ref_claim_api';
    oldRefClaimEdge.sourceHandle = oldRefClaimEdge.sourceHandle || 'action';
    oldRefClaimEdge.targetHandle = 'action';
    oldRefClaimEdge.id = makeUniqueEdgeId(
      existingEdgeIds,
      `reactflow__edge-ex_btn_ref_claim${oldRefClaimEdge.sourceHandle}-ex_ref_claim_apiaction`,
    );

    if (!nodesById.has('ex_ref_claim_api')) {
      const apiNode = {
        id: 'ex_ref_claim_api',
        type: 'action',
        draggable: true,
        position: { x: baseX, y: baseY },
        width: 480,
        height: 111,
        data: {
          node_options: { ...OFFLINE_ACT_NODE_OPTIONS.api_action },
          data: {
            type: 'api_action',
            validated: true,
            linked: true,
            name: 'ex_ref_claim_res',
            ephemeral: false,
            request_options: {
              method: 'POST',
              url: `${BACKEND_BASE}/api/explorer/claim`,
              headers: [
                { key: 'Content-Type', value: 'application/json' },
                { key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' },
              ],
              params: [],
              body: [],
              rawBody: '{"userId":"{user_id}"}',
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
                failOnError: false,
              },
            },
            success_handles: false,
          },
        },
      };
      els.push(apiNode);
      nodesById.set('ex_ref_claim_api', apiNode);
    }

    if (!nodesById.has('ex_ref_claim_ok')) {
      const condNode = {
        id: 'ex_ref_claim_ok',
        type: 'condition',
        draggable: true,
        position: { x: baseX, y: baseY + 150 },
        width: 340,
        height: 111,
        data: {
          node_options: { ...OFFLINE_COND_NODE_OPTIONS.comparison },
          data: {
            type: 'condition',
            condition_type: 'comparison',
            multiple: false,
            validated: true,
            linked: true,
            base_value: '{ex_ref_claim_res.response.success}',
            target: { self: true },
          },
        },
      };
      els.push(condNode);
      nodesById.set('ex_ref_claim_ok', condNode);
    }

    if (!nodesById.has('ex_ref_claim_ok_yes')) {
      const yesNode = {
        id: 'ex_ref_claim_ok_yes',
        type: 'conditionChild',
        draggable: true,
        position: { x: baseX - 200, y: baseY + 290 },
        width: 300,
        height: 93,
        data: {
          node_options: { type: 'comparison' },
          data: {
            validated: true,
            type: 'equal_to',
            comparison_value: 'true',
            ignoreCase: true,
            option: '',
            not: false,
          },
        },
      };
      els.push(yesNode);
      nodesById.set('ex_ref_claim_ok_yes', yesNode);
    }

    if (!nodesById.has('ex_ref_claim_ok_no')) {
      const noNode = {
        id: 'ex_ref_claim_ok_no',
        type: 'conditionChild',
        draggable: true,
        position: { x: baseX + 200, y: baseY + 290 },
        width: 260,
        height: 93,
        data: {
          node_options: { type: 'comparison' },
          data: { type: 'else', validated: true },
        },
      };
      els.push(noNode);
      nodesById.set('ex_ref_claim_ok_no', noNode);
    }

    if (!nodesById.has('ex_ref_claim_edit')) {
      const editNode = {
        id: 'ex_ref_claim_edit',
        type: 'action',
        draggable: true,
        position: { x: baseX - 200, y: baseY + 430 },
        width: 430,
        height: 111,
        data: {
          node_options: { ...CANONICAL_ADV_MSG_NODE_OPTIONS },
          data: {
            type: 'advanced_message',
            validated: true,
            linked: true,
            messageType: 'basic',
            useComponentsV2: false,
            target: { editId: 'ex_hub_locked_msg' },
            action_id: 'ex_hub_locked_msg',
            success_handles: false,
            message: {
              content: '',
              embeds: [
                {
                  title: '{ex_ref_claim_res.response.title}',
                  description: '{ex_ref_claim_res.response.description}',
                  color: '#ec4899',
                  url: '',
                  thumbnail: { url: '' },
                  image: { url: '' },
                  footer: { text: '', icon_url: '' },
                },
              ],
            },
            components: [],
            componentsV2Data: null,
            reactions: '',
          },
        },
      };
      els.push(editNode);
      nodesById.set('ex_ref_claim_edit', editNode);
    }

    if (!nodesById.has('ex_ref_claim_info')) {
      const infoNode = {
        id: 'ex_ref_claim_info',
        type: 'action',
        draggable: true,
        position: { x: baseX + 200, y: baseY + 430 },
        width: 430,
        height: 111,
        data: {
          node_options: { ...CANONICAL_ADV_MSG_NODE_OPTIONS },
          data: {
            type: 'advanced_message',
            validated: true,
            linked: true,
            messageType: 'basic',
            useComponentsV2: false,
            ephemeral: true,
            message_hidden: true,
            stay_hidden: true,
            target: { reply: true },
            success_handles: true,
            message: {
              content: '',
              embeds: [
                {
                  title: '{ex_ref_claim_res.response.title}',
                  description: '{ex_ref_claim_res.response.description}',
                  color: '#f59e0b',
                  url: '',
                  thumbnail: { url: '' },
                  image: { url: '' },
                  footer: { text: '', icon_url: '' },
                },
              ],
            },
            components: [],
            componentsV2Data: null,
            reactions: '',
          },
        },
      };
      els.push(infoNode);
      nodesById.set('ex_ref_claim_info', infoNode);
    }

    els.push(
      makeEdge('ex_ref_claim_api', 'ex_ref_claim_ok', {
        sourceHandle: 'action',
        targetHandle: 'action',
        existingIds: existingEdgeIds,
      }),
    );
    els.push(makeEdge('ex_ref_claim_ok', 'ex_ref_claim_ok_yes', { type: 'step', existingIds: existingEdgeIds }));
    els.push(makeEdge('ex_ref_claim_ok', 'ex_ref_claim_ok_no', { type: 'step', existingIds: existingEdgeIds }));
    els.push(
      makeEdge('ex_ref_claim_ok_yes', 'ex_ref_claim_edit', {
        sourceHandle: 'action',
        targetHandle: 'action',
        existingIds: existingEdgeIds,
      }),
    );
    els.push(
      makeEdge('ex_ref_claim_ok_no', 'ex_ref_claim_info', {
        sourceHandle: 'action',
        targetHandle: 'action',
        existingIds: existingEdgeIds,
      }),
    );

    patchedCount += 1;
  }

  return Object.assign(els, { elements: els, patchedCount });
}

// ============================================================================
// 7a. [HIGH] *_ack (success_handles !== true) -> editId Cascade Guard
// ============================================================================
export function patchAckSuccessHandles(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  const nodesById = new Map(els.filter((e) => e && !e.source).map((e) => [e.id, e]));
  const edges = els.filter((e) => e && e.source && e.target);

  // Collect all editIds actually referenced downstream by target.editId
  const referencedEditIds = new Set();
  for (const node of nodesById.values()) {
    const d = node.data?.data;
    if (d?.type === 'advanced_message' && d?.target?.editId) {
      referencedEditIds.add(String(d.target.editId));
      if (d.action_id) referencedEditIds.add(String(d.action_id));
    }
  }

  let patchedCount = 0;
  const patchedNodeIds = [];

  for (const node of nodesById.values()) {
    const d = node.data?.data;
    if (node.type !== 'action' || d?.type !== 'advanced_message' || d?.target?.reply !== true) {
      continue;
    }
    const myEditId = d.editId ? String(d.editId) : node.id;
    const isEditedDownstream = referencedEditIds.has(myEditId) || referencedEditIds.has(node.id);
    if (!isEditedDownstream) continue;

    const mainFlowEdges = edges.filter((e) => e.source === node.id && isFlowOutEdge(e, nodesById));
    if (mainFlowEdges.length === 0) continue;

    let nodeModified = false;
    if (d.success_handles !== true) {
      d.success_handles = true;
      d.validated = true;
      nodeModified = true;
    }
    const rewired = promoteOutFlowEdgesToSuccessHandles(els, node.id);
    if (nodeModified || rewired > 0) {
      patchedCount += 1;
      patchedNodeIds.push(node.id);
    }
  }

  return Object.assign(els, { elements: els, patchedCount, patchedNodeIds });
}

// ============================================================================
// 7b. [HIGH] 15-Minute DISCORD_50027 Guard on target.editId Message Blocks
// ============================================================================
export function patchEditId15mGuard(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  const nodesById = new Map(els.filter((e) => e && !e.source).map((e) => [e.id, e]));
  const existingEdgeIds = new Set(els.filter((e) => e && e.source && e.target).map((e) => e.id));

  const hasErrorActionsEdge = (nodeId) =>
    els.some((e) => e && e.source === nodeId && e.sourceHandle === 'error_actions');

  let patchedCount = 0;
  const patchedNodeIds = [];
  let needExpiredNode = false;

  for (const node of nodesById.values()) {
    const d = node.data?.data;
    if (node.type !== 'action' || d?.type !== 'advanced_message') continue;
    if (!d?.target?.editId) continue;
    // Skip if already guarded with a custom error_actions edge
    if (d.success_handles === true && hasErrorActionsEdge(node.id)) continue;

    let changed = false;
    if (d.success_handles !== true) {
      d.success_handles = true;
      d.validated = true;
      changed = true;
    }
    const rewired = promoteOutFlowEdgesToSuccessHandles(els, node.id);
    if (rewired > 0) changed = true;

    if (!hasErrorActionsEdge(node.id)) {
      els.push(
        makeEdge(node.id, 'err_expired_15m_msg', {
          sourceHandle: 'error_actions',
          targetHandle: 'action',
          type: 'custom',
          existingIds: existingEdgeIds,
        }),
      );
      needExpiredNode = true;
      changed = true;
    }

    if (changed) {
      patchedCount += 1;
      patchedNodeIds.push(node.id);
    }
  }

  if (needExpiredNode && !nodesById.has('err_expired_15m_msg')) {
    const usesV2 = commandUsesComponentsV2(els);
    const expiredNode = buildExpired15mNode(usesV2);
    els.push(expiredNode);
    nodesById.set('err_expired_15m_msg', expiredNode);
  }

  return Object.assign(els, { elements: els, patchedCount, patchedNodeIds });
}

// ============================================================================
// 7c. [HIGH] Modern BotGhost "When it fails" + Stop-on-Error & Prune Legacy
//            Double-Crashing err_fallback_msg / action_3_6d1a_9853 / act_error_msg
// ============================================================================
export function patchErrorHandler15mGuard(rawElements, cmdName = '') {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  let patchedCount = 0;

  const root = els.find((e) => e && !e.source && (e.id === 'root' || e.type === 'root'));
  if (!root || !root.data?.data) {
    return Object.assign(els, { elements: els, patchedCount: 0, prunedNodes: [] });
  }

  const rd = root.data.data;
  const desiredReplyText = MUSIC_COMMAND_NAMES.has(cmdName)
    ? MUSIC_ERROR_REPLY_TEXT
    : FRIENDLY_ERROR_REPLY_TEXT;

  if (rd.error_mode !== 'simple') {
    rd.error_mode = 'simple';
    patchedCount += 1;
  }
  if (rd.error_reply !== 'friendly') {
    rd.error_reply = 'friendly';
    patchedCount += 1;
  }
  if (rd.error_reply_text !== desiredReplyText) {
    rd.error_reply_text = desiredReplyText;
    patchedCount += 1;
  }
  if (rd.error_ephemeral !== true) {
    rd.error_ephemeral = true;
    patchedCount += 1;
  }
  if (rd.error_stop !== true) {
    rd.error_stop = true;
    patchedCount += 1;
  }

  // Ensure error_handler node exists and has validated: true (keeping handleErrors/errors_in_tree active)
  const errHandlerNode = els.find((e) => e && !e.source && (e.id === 'error_handler' || e.type === 'error'));
  if (errHandlerNode) {
    if (!errHandlerNode.data) errHandlerNode.data = { node_options: { title: 'Error Handler' }, data: {} };
    if (!errHandlerNode.data.data || typeof errHandlerNode.data.data !== 'object') {
      errHandlerNode.data.data = {};
    }
    if (errHandlerNode.data.data.validated !== true) {
      errHandlerNode.data.data.validated = true;
      patchedCount += 1;
    }
  }

  // Find nodes reachable from root (excluding error_handler) so we NEVER prune shared nodes
  const edges = els.filter((e) => e && e.source && e.target);
  const adj = new Map();
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    adj.get(e.source).push(e.target);
  }

  const reachableFromRoot = new Set(['root']);
  const qRoot = ['root'];
  while (qRoot.length) {
    const cur = qRoot.shift();
    for (const nxt of adj.get(cur) || []) {
      if (!reachableFromRoot.has(nxt)) {
        reachableFromRoot.add(nxt);
        qRoot.push(nxt);
      }
    }
  }

  // Collect legacy subtree reachable exclusively from error_handler
  const errHandlerId = errHandlerNode?.id || 'error_handler';
  const errSubtree = new Set();
  const qErr = [...(adj.get(errHandlerId) || [])];
  while (qErr.length) {
    const cur = qErr.shift();
    if (cur === errHandlerId || reachableFromRoot.has(cur) || errSubtree.has(cur)) continue;
    errSubtree.add(cur);
    for (const nxt of adj.get(cur) || []) {
      if (!reachableFromRoot.has(nxt) && !errSubtree.has(nxt)) {
        qErr.push(nxt);
      }
    }
  }

  const prunedNodes = [];
  if (errSubtree.size > 0 || edges.some((e) => e.source === errHandlerId)) {
    const kept = [];
    for (const el of els) {
      if (el && el.source && el.target) {
        if (el.source === errHandlerId || errSubtree.has(el.source) || errSubtree.has(el.target)) {
          patchedCount += 1;
          continue;
        }
        kept.push(el);
      } else if (el && errSubtree.has(el.id)) {
        prunedNodes.push(el.id);
        patchedCount += 1;
      } else {
        kept.push(el);
      }
    }
    els.length = 0;
    els.push(...kept);
  }

  return Object.assign(els, { elements: els, patchedCount, prunedNodes });
}

// ============================================================================
// 7d. [HIGH/LOW] /delticket Close Button press_limit_total: "1" + Leaf Guard
// ============================================================================
export function patchDelticketCloseLimit(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  let patchedCount = 0;

  const targetBtnNodeId = 'v2_button_comp_1780383085778_qn049rwqt';
  const targetV2CompId = 'comp_1780383085778_qn049rwqt';

  for (const el of els) {
    if (!el || el.source) continue;

    // 1. advMessageButton node
    if (el.id === targetBtnNodeId && el.data?.data) {
      const bd = el.data.data;
      if (bd.press_limit !== true) {
        bd.press_limit = true;
        patchedCount += 1;
      }
      if (String(bd.press_limit_total ?? '') !== '1') {
        bd.press_limit_total = '1';
        patchedCount += 1;
      }
      if (bd.press_limit_message !== DELTICKET_CLOSE_LIMIT_MSG) {
        bd.press_limit_message = DELTICKET_CLOSE_LIMIT_MSG;
        patchedCount += 1;
      }
      bd.validated = true;
    }

    // 2. Mirrored ComponentsV2 button inside parent message (action_7_8f7d_6848)
    const v2Comps = el.data?.data?.componentsV2Data?.components;
    if (Array.isArray(v2Comps)) {
      for (const c of v2Comps) {
        if (c && c.id === targetV2CompId && c.data?.data) {
          const cd = c.data.data;
          if (cd.press_limit !== true) {
            cd.press_limit = true;
            patchedCount += 1;
          }
          if (String(cd.press_limit_total ?? '') !== '1') {
            cd.press_limit_total = '1';
            patchedCount += 1;
          }
          if (cd.press_limit_message !== DELTICKET_CLOSE_LIMIT_MSG) {
            cd.press_limit_message = DELTICKET_CLOSE_LIMIT_MSG;
            patchedCount += 1;
          }
          cd.validated = true;
        }
      }
    }

    // 3. Leaf channel_delete (action_30_c6bf_a85a) — enable success_handles so already-deleted channels don't throw DISCORD_10003
    if (el.id === 'action_30_c6bf_a85a' && el.data?.data?.type === 'channel_delete') {
      if (el.data.data.success_handles !== true) {
        el.data.data.success_handles = true;
        el.data.data.validated = true;
        promoteOutFlowEdgesToSuccessHandles(els, el.id);
        patchedCount += 1;
      }
    }
  }

  return Object.assign(els, { elements: els, patchedCount });
}

// ============================================================================
// 8. Combined Per-Command Patcher & Strict BotGhost V8 Validator
// ============================================================================
export function patchSingleCommandForHealthFix(
  cmdName,
  rawElements,
  { explorerMapUrl = resolveExplorerMapVersionedUrl() } = {},
) {
  let els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  const breakdown = {
    petGeminiProxy: 0,
    battleMaxTurns60: 0,
    tienhoaLtTier: 0,
    thuongtraPotFull: 0,
    dungeonAckAndGuard: 0,
    explorerClaimAndMap: 0,
    delticketCloseLimit: 0,
    ackSuccessHandles: 0,
    editId15mGuard: 0,
    errorHandler15mGuard: 0,
  };

  if (cmdName === 'pet') {
    const r = patchPetGeminiProxy(els);
    els = r.elements;
    breakdown.petGeminiProxy = r.patchedCount;
  }
  if (cmdName === 'battle') {
    const r = patchBattleMaxTurns60(els);
    els = r.elements;
    breakdown.battleMaxTurns60 = r.patchedCount;
  }
  if (cmdName === 'tienhoa') {
    const r = patchTienHoaLtTierModals(els);
    els = r.elements;
    breakdown.tienhoaLtTier = r.patchedCount;
  }
  if (cmdName === 'thuongtra') {
    const r = patchThuongTraPotFullTypo(els);
    els = r.elements;
    breakdown.thuongtraPotFull = r.patchedCount;
  }
  if (cmdName === 'dungeon') {
    const r = patchDungeonAckAndEndThumbnailGuard(els);
    els = r.elements;
    breakdown.dungeonAckAndGuard = r.patchedCount;
  }
  if (cmdName === 'explorer') {
    const r = patchExplorerClaimBranchAndMapUrl(els, explorerMapUrl);
    els = r.elements;
    breakdown.explorerClaimAndMap = r.patchedCount;
  }
  if (cmdName === 'delticket') {
    const r = patchDelticketCloseLimit(els);
    els = r.elements;
    breakdown.delticketCloseLimit = r.patchedCount;
  }

  // Universal 3-layer health protection:
  // Layer 1: *_ack (sh !== true) -> editId cascade stop
  const ackRes = patchAckSuccessHandles(els);
  els = ackRes.elements;
  breakdown.ackSuccessHandles = ackRes.patchedCount;

  // Layer 2: target.editId 15-minute DISCORD_50027 guard -> err_expired_15m_msg
  const editRes = patchEditId15mGuard(els);
  els = editRes.elements;
  breakdown.editId15mGuard = editRes.patchedCount;

  // Layer 3: BotGhost native "When it fails" + error_stop: true + prune legacy reply:true err_fallback_msg
  const errRes = patchErrorHandler15mGuard(els, cmdName);
  els = errRes.elements;
  breakdown.errorHandler15mGuard = errRes.patchedCount;

  const totalPatched = Object.values(breakdown).reduce((sum, n) => sum + n, 0);
  return Object.assign(els, {
    elements: els,
    totalPatched,
    breakdown,
    ackPatchedNodeIds: ackRes.patchedNodeIds,
    editIdPatchedNodeIds: editRes.patchedNodeIds,
    prunedErrNodes: errRes.prunedNodes,
  });
}

export function validateHealthFixElements(
  els,
  label,
  { allowLegacyUnicode = false, checkButtonWipe = false } = {},
) {
  const errs = [];
  if (!Array.isArray(els) || els.length === 0) {
    return [`[${label}] elements must be a non-empty array`];
  }

  // 1. Canonical graph validator
  const vgErrs = validateGraph(els);
  if (vgErrs.length) errs.push(`[${label}] validateGraph: ${vgErrs.join('; ')}`);

  // 2. Global security, URL, & Unicode checks
  const jsonStr = JSON.stringify(els);
  if (PLAINTEXT_GEMINI_KEY_RE.test(jsonStr)) {
    errs.push(`[${label}] Contains forbidden plaintext Gemini key / direct Google API URL`);
  }
  if (jsonStr.includes('onrender.com')) {
    errs.push(`[${label}] Contains forbidden onrender.com URL`);
  }
  if (!allowLegacyUnicode && UNICODE_PICTO_RE.test(jsonStr)) {
    errs.push(`[${label}] Contains forbidden raw Unicode pictograph`);
  }

  // For legacy-Unicode commands (e.g. /banggia), still assert ZERO Unicode in root error_reply_text & any new nodes
  if (allowLegacyUnicode) {
    const root = els.find((e) => e && !e.source && e.id === 'root');
    if (UNICODE_PICTO_RE.test(String(root?.data?.data?.error_reply_text || ''))) {
      errs.push(`[${label}] root.error_reply_text contains forbidden raw Unicode pictograph`);
    }
    const newNode = els.find((e) => e && !e.source && e.id === 'err_expired_15m_msg');
    if (newNode && UNICODE_PICTO_RE.test(JSON.stringify(newNode))) {
      errs.push(`[${label}] err_expired_15m_msg contains forbidden raw Unicode pictograph`);
    }
  }

  // 3. Regex safety (<= 500 chars, zero {}, valid new RegExp(s.trim(), 'i'))
  for (const el of els) {
    if (!el || el.source) continue;
    if (el.type === 'conditionChild') {
      const cd = el.data?.data;
      if (cd && (cd.type === 'matches_pattern' || cd.type === 'not_matches_pattern')) {
        const val = String(cd.comparison_value || '');
        if (val.length > 500) errs.push(`[${label}] Regex > 500 chars on ${el.id}`);
        if (/[{}]/.test(val)) errs.push(`[${label}] Brace quantifier on ${el.id}`);
        const rErrs = validateRegexSafety(val);
        if (rErrs.length) errs.push(`[${label}] Unsafe regex on ${el.id}: ${rErrs.join('; ')}`);
        try {
          new RegExp(val.trim(), 'i');
        } catch (reErr) {
          errs.push(`[${label}] Invalid RegExp on ${el.id}: ${reErr?.message || reErr}`);
        }
      }
    }
    if (el.type === 'action' && el.data?.data?.type === 'string_manipulation') {
      const op = el.data.data.operation;
      if (op?.type === 'regexReplace') {
        const pat = String(op.search || '');
        if (/[{}]/.test(pat)) errs.push(`[${label}] Brace quantifier in regexReplace on ${el.id}`);
        try {
          new RegExp(pat.trim(), 'i');
        } catch (reErr) {
          errs.push(`[${label}] Invalid trimmed regexReplace on ${el.id}: ${reErr?.message || reErr}`);
        }
      }
    }
  }

  // 4. BotGhost findDuplicateNamedBlock() parity (unique api_action name & modal_id)
  const seenApiOrModalNames = new Set();
  for (const el of els) {
    if (!el || el.source || el.type !== 'action') continue;
    const d = el.data?.data;
    const title = el.data?.node_options?.title;
    let blockName = null;
    if (title === 'Send an API Request' || d?.type === 'api_action') {
      blockName = d?.name;
    } else if (title === 'Send a Form' || d?.type === 'modal') {
      blockName = d?.modal_id;
    }
    if (typeof blockName === 'string' && blockName.trim() !== '') {
      if (seenApiOrModalNames.has(blockName)) {
        errs.push(`[${label}] Duplicate named block "${blockName}" on ${el.id}`);
      }
      seenApiOrModalNames.add(blockName);
    }
  }

  // 5. BotGhost validateSave() incoming-edge parity: every action & condition must have >= 1 incomer
  const incomerCounts = new Map();
  for (const el of els) {
    if (el && el.source && el.target) {
      incomerCounts.set(el.target, (incomerCounts.get(el.target) || 0) + 1);
    }
  }
  for (const el of els) {
    if (!el || el.source) continue;
    if (el.type === 'action' || el.type === 'condition') {
      if ((incomerCounts.get(el.id) || 0) === 0) {
        errs.push(`[${label}] Unlinked floating ${el.type} block "${el.id}" (0 incoming edges)`);
      }
    }
  }

  // 6. Optional strict button-wipe check
  if (checkButtonWipe) {
    const componentParents = new Set(
      els
        .filter((e) => e && e.source && e.sourceHandle === 'components_source')
        .map((e) => e.source),
    );
    for (const el of els) {
      const d = el?.data?.data;
      if (
        el?.type === 'action' &&
        d?.type === 'advanced_message' &&
        d?.target?.editId &&
        d?.messageType === 'advanced' &&
        !componentParents.has(el.id)
      ) {
        errs.push(
          `[${label}] Button-wipe hazard on ${el.id}: editId uses messageType='advanced' with 0 component children`,
        );
      }
    }
  }

  // 7. Full LZString Base64 roundtrip check
  const compressed = LZString.compressToBase64(jsonStr);
  const decompressed = LZString.decompressFromBase64(compressed);
  if (decompressed !== jsonStr) {
    errs.push(`[${label}] LZString Base64 roundtrip mismatch`);
  }

  return errs;
}

function getCommandPriority(cmdName, hasAckNodes) {
  const t1 = TIER1_EXPLICIT_BUG_COMMANDS.indexOf(cmdName);
  if (t1 >= 0) return t1;
  const t2 = TIER2_ERROR_LOG_COMMANDS.indexOf(cmdName);
  if (t2 >= 0) return 100 + t2;
  if (hasAckNodes) return 200;
  return 300;
}

function hasUnprotectedAckNode(els) {
  const nodesById = new Map(els.filter((e) => e && !e.source).map((e) => [e.id, e]));
  const edges = els.filter((e) => e && e.source && e.target);
  const referencedEditIds = new Set();
  for (const n of nodesById.values()) {
    if (n.data?.data?.type === 'advanced_message' && n.data?.data?.target?.editId) {
      referencedEditIds.add(String(n.data.data.target.editId));
    }
  }
  for (const n of nodesById.values()) {
    const d = n.data?.data;
    if (n.type !== 'action' || d?.type !== 'advanced_message' || d?.target?.reply !== true) continue;
    const isEdited = referencedEditIds.has(String(d.editId || n.id)) || referencedEditIds.has(n.id);
    if (!isEdited || d.success_handles === true) continue;
    if (edges.some((e) => e.source === n.id && isFlowOutEdge(e, nodesById))) return true;
  }
  return false;
}

export function buildV30BotGhostHealthFixPlan(
  inventory,
  {
    scope = 'all',
    only = null,
    explorerMapUrl = resolveExplorerMapVersionedUrl(),
  } = {},
) {
  const slashList = Array.isArray(inventory?.slash) ? inventory.slash : [];
  const onlySet = Array.isArray(only) && only.length > 0 ? new Set(only.map((s) => s.trim())) : null;
  const tier1Set = new Set(TIER1_EXPLICIT_BUG_COMMANDS);
  const tier2Set = new Set(TIER2_ERROR_LOG_COMMANDS);

  const validationErrors = [];
  const candidates = [];

  for (const cmd of slashList) {
    if (!cmd || cmd.enabled === false) continue;
    if (SKIP_COMMAND_NAMES.has(cmd.name)) continue;
    if (onlySet && !onlySet.has(cmd.name)) continue;

    const rawEls = decompressBotGhostTree(cmd);
    if (!Array.isArray(rawEls) || rawEls.length === 0) continue;

    const hasAck = hasUnprotectedAckNode(rawEls);
    const isCore = tier1Set.has(cmd.name) || tier2Set.has(cmd.name) || hasAck;
    if (scope === 'core' && !isCore) continue;

    candidates.push({
      cmd,
      rawEls,
      hasAck,
      priority: getCommandPriority(cmd.name, hasAck),
    });
  }

  candidates.sort((a, b) => a.priority - b.priority || a.cmd.name.localeCompare(b.cmd.name));

  const patchedCommands = [];
  const totals = {
    petGeminiProxy: 0,
    battleMaxTurns60: 0,
    tienhoaLtTier: 0,
    thuongtraPotFull: 0,
    dungeonAckAndGuard: 0,
    explorerClaimAndMap: 0,
    delticketCloseLimit: 0,
    ackSuccessHandles: 0,
    editId15mGuard: 0,
    errorHandler15mGuard: 0,
    ackCommandsFixed: 0,
    editIdCommandsGuarded: 0,
    errorHandlerCommandsUpgraded: 0,
  };

  for (const { cmd, rawEls } of candidates) {
    const pass1 = patchSingleCommandForHealthFix(cmd.name, rawEls, { explorerMapUrl });
    if (pass1.totalPatched === 0) continue;

    // Mandatory 2nd-pass idempotency verification
    const pass2 = patchSingleCommandForHealthFix(cmd.name, pass1.elements, { explorerMapUrl });
    if (pass2.totalPatched !== 0) {
      validationErrors.push(
        `Idempotency check failed on /${cmd.name}: pass 2 still modified ${pass2.totalPatched} fields (${JSON.stringify(pass2.breakdown)})`,
      );
    }

    const allowLegacyUnicode = LEGACY_UNICODE_ALLOWED_COMMANDS.has(cmd.name);
    validationErrors.push(
      ...validateHealthFixElements(pass1.elements, `health-fix:/${cmd.name}`, {
        allowLegacyUnicode,
        checkButtonWipe: false,
      }),
    );

    for (const k of Object.keys(pass1.breakdown)) {
      totals[k] += pass1.breakdown[k];
    }
    if (pass1.breakdown.ackSuccessHandles > 0) totals.ackCommandsFixed += 1;
    if (pass1.breakdown.editId15mGuard > 0) totals.editIdCommandsGuarded += 1;
    if (pass1.breakdown.errorHandler15mGuard > 0) totals.errorHandlerCommandsUpgraded += 1;

    const compressedTree = LZString.compressToBase64(JSON.stringify(pass1.elements));
    patchedCommands.push({
      kind: 'slash',
      name: cmd.name,
      groupId: cmd.groupId ?? null,
      elements: pass1.elements,
      allowCreate: false,
      strictSymbols: false,
      totalPatched: pass1.totalPatched,
      breakdown: pass1.breakdown,
      ackPatchedNodeIds: pass1.ackPatchedNodeIds,
      editIdPatchedNodeIds: pass1.editIdPatchedNodeIds,
      prunedErrNodes: pass1.prunedErrNodes,
      compressedKb: Number((compressedTree.length / 1024).toFixed(2)),
    });
  }

  // Global security check across untouched enabled commands & events too
  const patchedNames = new Set(patchedCommands.map((c) => c.name));
  for (const item of [...slashList, ...(inventory?.event || [])]) {
    if (!item || item.enabled === false) continue;
    if (item.kind !== 'event' && patchedNames.has(item.name)) continue;
    const raw = item.compressed_tree ? LZString.decompressFromBase64(item.compressed_tree) || '' : '';
    if (PLAINTEXT_GEMINI_KEY_RE.test(raw)) {
      validationErrors.push(
        `Unpatched ${item.kind || 'item'}:${item.name} still contains plaintext Gemini key / direct Google URL`,
      );
    }
  }

  return {
    ok: validationErrors.length === 0,
    scope,
    explorerMapUrl,
    patchedCommands,
    validationErrors,
    totals,
    summary: {
      commandsToPatch: patchedCommands.length,
      scope,
      explorerMapUrl,
      totals,
      tier1Explicit: patchedCommands
        .filter((c) => tier1Set.has(c.name))
        .map((c) => ({
          name: c.name,
          elements: c.elements.length,
          compressedKb: c.compressedKb,
          breakdown: c.breakdown,
        })),
      commandNames: patchedCommands.map((c) => c.name),
    },
  };
}

// ============================================================================
// 9. Post-Save Cloud Verification Audit
// ============================================================================
export function verifyPostSaveV30HealthFixInventory(
  postInv,
  { scope = 'all', only = null, explorerMapUrl = resolveExplorerMapVersionedUrl() } = {},
) {
  const recheckPlan = buildV30BotGhostHealthFixPlan(postInv, {
    scope,
    only,
    explorerMapUrl,
  });

  const getDecomp = (name) => {
    const item = (postInv?.slash || []).find((c) => c && c.name === name);
    return item ? decompressBotGhostTree(item) || [] : [];
  };

  const checks = {};
  const onlySet = Array.isArray(only) && only.length > 0 ? new Set(only) : null;
  const shouldCheck = (name) => !onlySet || onlySet.has(name);

  if (shouldCheck('pet')) {
    const els = getDecomp('pet');
    const api = els.find((e) => e.id === 'pet_chat_gemini_api');
    const save = els.find((e) => e.id === 'pet_chat_save_api');
    checks.petNoPlaintextKey = !PLAINTEXT_GEMINI_KEY_RE.test(JSON.stringify(els));
    checks.petUsesProxyUrl = api?.data?.data?.request_options?.url === `${BACKEND_BASE}/api/pet/chat/generate`;
    checks.petUsesSecretHeader = (api?.data?.data?.request_options?.headers || []).some(
      (h) => h.key === 'x-api-key' && h.value === '{SECRET_BACKEND_KEY}',
    );
    checks.petSaveReadsProxyText = String(save?.data?.data?.request_options?.rawBody || '').includes(
      '{pet_ai_res.response.text}',
    );
  }

  if (shouldCheck('battle')) {
    const els = getDecomp('battle');
    const api = els.find((e) => e.id === 'battle_api');
    const body = String(api?.data?.data?.request_options?.rawBody || '');
    checks.battleMaxTurns60 = body.includes('"maxTurns":60') && !body.includes('"maxTurns":30');
  }

  if (shouldCheck('tienhoa')) {
    const els = getDecomp('tienhoa');
    const mPets = els.filter((e) => !e.source && e.data?.data?.type === 'modal' && /m_pet/i.test(e.id));
    checks.tienhoaSixModalsAligned =
      mPets.length === 6 &&
      mPets.every((m) => {
        const lt = (m.data.data.modal_settings?.components || []).find((c) => c.variable === 'lt_tier');
        return lt && lt.label === TIENHOA_MODAL_LABEL && lt.defaultValue === TIENHOA_MODAL_DEFAULT;
      });
    const opt = els.find((e) => e.id === 'opt_muc_phi');
    checks.tienhoaOptionAligned =
      JSON.stringify(opt?.data?.data?.choices || []) === JSON.stringify([...TIENHOA_LT_TIERS]);
  }

  if (shouldCheck('thuongtra')) {
    const els = getDecomp('thuongtra');
    const node = els.find((e) => e.id === 'tt_j1_pot_full');
    checks.thuongtraPotFullFixed =
      node?.data?.data?.message?.embeds?.[0]?.image?.url === '{tt_j1_res.response.image_url}';
  }

  if (shouldCheck('dungeon')) {
    const els = getDecomp('dungeon');
    const ackDone = els.find((e) => e.id === 'dg_ack_gate_done_msg');
    checks.dungeonAckFixed =
      JSON.stringify(ackDone || {}).includes('{dg_ack_ack_res.response.message}') &&
      !JSON.stringify(ackDone || {}).includes('dg_ack_gate_ack_res');
    checks.dungeonEndThumbnailGuarded =
      els.some((e) => e.id === 'dg_door_api_fallback_msg') &&
      !els.some(
        (e) =>
          e.source &&
          ((/^dg_h\d+_to_end$/.test(e.source) && /^dg_end_s\d+_msg$/.test(e.target)) ||
            (e.source === 'dg_b_ended' && e.target === 'dg_ended_init_msg') ||
            (e.source === 'dg_s_end' && e.target === 'dg_start_end_msg')),
      );
  }

  if (shouldCheck('explorer')) {
    const els = getDecomp('explorer');
    const refEdit = els.find((e) => e.id === 'ex_ref_claim_edit');
    checks.explorerRefClaimFixed =
      els.some((e) => e.source === 'ex_btn_ref_claim' && e.target === 'ex_ref_claim_api') &&
      refEdit?.data?.data?.target?.editId === 'ex_hub_locked_msg';
    checks.explorerMapVersioned = !JSON.stringify(els).includes(UNVERSIONED_EXPLORER_MAP_URL);
  }

  if (shouldCheck('delticket')) {
    const els = getDecomp('delticket');
    const btn = els.find((e) => e.id === 'v2_button_comp_1780383085778_qn049rwqt');
    checks.delticketPressLimit1 =
      btn?.data?.data?.press_limit === true && String(btn?.data?.data?.press_limit_total) === '1';
  }

  const allChecksPass = Object.values(checks).every((v) => v === true);
  const summary = {
    ok: recheckPlan.ok && recheckPlan.patchedCommands.length === 0 && allChecksPass,
    remainingCommandsToPatch: recheckPlan.patchedCommands.map((c) => c.name),
    validationErrors: recheckPlan.validationErrors,
    checks,
  };

  if (!summary.ok) {
    throw new Error(`Post-save health-fix verification failed: ${JSON.stringify(summary)}`);
  }
  return summary;
}

// ============================================================================
// 10. Runners: --dry-run (Live CDP Read-Only), --offline-dry-run, --apply
// ============================================================================
export function loadOfflineInventorySnapshot(explicitPath = '') {
  const candidates = explicitPath ? [explicitPath, ...DEFAULT_OFFLINE_BACKUPS] : DEFAULT_OFFLINE_BACKUPS;
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      const raw = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      const inv = raw.slash ? raw : { slash: Object.values(raw.commands || {}), event: [] };
      return { path: candidate, inventory: inv };
    }
  }
  throw new Error(`No offline BotGhost backup snapshot found in: ${candidates.join(', ')}`);
}

export async function runLiveCdpDryRun({
  backupOutPath = DEFAULT_HEALTH_FIX_BACKUP_OUT_PATH,
  scope = 'all',
  only = null,
  deps = {},
} = {}) {
  const scanInventoryFn = deps.scanInventoryFn || scanBotGhostInventoryV26;
  const writeBackupFn =
    deps.writeBackupFn ||
    ((filePath, invData) => {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(invData, null, 2), 'utf8');
    });

  // 100% READ-ONLY Redux scan via Chrome CDP 9222 (does NOT click, navigate, or save!)
  const liveInventory = await scanInventoryFn();
  if (backupOutPath) {
    writeBackupFn(backupOutPath, liveInventory);
  }

  const plan = buildV30BotGhostHealthFixPlan(liveInventory, { scope, only });
  if (!plan.ok) {
    throw new Error(
      `Live CDP --dry-run validation failed (${plan.validationErrors.length} errors): ${plan.validationErrors.slice(0, 10).join(' | ')}`,
    );
  }

  // Simulate post-apply inventory in memory & run full post-save cloud audit assertions
  const patchedByName = new Map(plan.patchedCommands.map((c) => [c.name, c]));
  const simulatedPostInv = {
    ...liveInventory,
    slash: (liveInventory.slash || []).map((c) => {
      const p = patchedByName.get(c.name);
      if (!p) return c;
      return {
        ...c,
        compressed_tree: LZString.compressToBase64(JSON.stringify(p.elements)),
      };
    }),
  };
  const simulatedAudit = verifyPostSaveV30HealthFixInventory(simulatedPostInv, {
    scope,
    only,
    explorerMapUrl: plan.explorerMapUrl,
  });

  return {
    ok: true,
    mode: 'live-cdp-dry-run',
    botId: liveInventory.botId || null,
    botName: liveInventory.botName || null,
    last_save: liveInventory.last_save || null,
    backup_saved_to: backupOutPath,
    validationErrors: plan.validationErrors,
    summary: plan.summary,
    simulatedPostSaveAudit: simulatedAudit,
  };
}

export function runOfflineDryRun({
  backupPath = '',
  scope = 'all',
  only = null,
} = {}) {
  const { path: resolvedPath, inventory } = loadOfflineInventorySnapshot(backupPath);
  const plan = buildV30BotGhostHealthFixPlan(inventory, { scope, only });
  if (!plan.ok) {
    throw new Error(
      `Offline --dry-run validation failed (${plan.validationErrors.length} errors): ${plan.validationErrors.slice(0, 10).join(' | ')}`,
    );
  }

  const patchedByName = new Map(plan.patchedCommands.map((c) => [c.name, c]));
  const simulatedPostInv = {
    ...inventory,
    slash: (inventory.slash || []).map((c) => {
      const p = patchedByName.get(c.name);
      if (!p) return c;
      return {
        ...c,
        compressed_tree: LZString.compressToBase64(JSON.stringify(p.elements)),
      };
    }),
  };
  const simulatedAudit = verifyPostSaveV30HealthFixInventory(simulatedPostInv, {
    scope,
    only,
    explorerMapUrl: plan.explorerMapUrl,
  });

  return {
    ok: true,
    mode: 'offline-dry-run',
    backup_source: resolvedPath,
    validationErrors: plan.validationErrors,
    summary: plan.summary,
    simulatedPostSaveAudit: simulatedAudit,
  };
}

export async function applyV30HealthFixViaLiveCDP({
  backupOutPath = DEFAULT_HEALTH_FIX_BACKUP_OUT_PATH,
  scope = 'all',
  only = null,
  deps = {},
} = {}) {
  const ensureBuilderFn = deps.ensureBuilderMountedFn || ensureBuilderMounted20s;
  const scanInventoryFn = deps.scanInventoryFn || scanBotGhostInventoryV26;
  const deployItemFn = deps.deployItemFn || deployItemViaHardenedCDP;
  const writeBackupFn =
    deps.writeBackupFn ||
    ((filePath, invData) => {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(invData, null, 2), 'utf8');
    });

  await ensureBuilderFn();
  const preInventory = await scanInventoryFn();
  writeBackupFn(backupOutPath, preInventory);

  const plan = buildV30BotGhostHealthFixPlan(preInventory, { scope, only });
  if (!plan.ok) {
    throw new Error(
      `Live --apply plan validation failed: ${plan.validationErrors.slice(0, 10).join(' | ')}`,
    );
  }

  const isLiveCdpRun = !deps.deployItemFn;
  const deployWithRetry = async (item, label) => {
    let res = null;
    let lastErr = null;
    const maxAttempts = isLiveCdpRun ? 3 : 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await ensureBuilderFn();
        res = await deployItemFn(item);
        if (res?.ok) break;
        lastErr = new Error(`Failed saving ${label}: ${JSON.stringify(res)}`);
      } catch (err) {
        lastErr = err;
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 2500 * attempt));
      }
    }
    if (!res?.ok) throw lastErr || new Error(`Failed saving ${label}: ${JSON.stringify(res)}`);
    if (isLiveCdpRun) {
      await new Promise((r) => setTimeout(r, 1000));
    }
    return res;
  };

  const savedCommands = [];
  for (let i = 0; i < plan.patchedCommands.length; i += 1) {
    const cmd = plan.patchedCommands[i];
    console.log(
      `[deploy_v3_0_botghost_health_fix] Applying [${i + 1}/${plan.patchedCommands.length}] /${cmd.name} (${cmd.totalPatched} fixes, ${cmd.compressedKb} KB)...`,
    );
    savedCommands.push(await deployWithRetry(cmd, `slash /${cmd.name}`));
  }

  await ensureBuilderFn();
  const postInventory = await scanInventoryFn();
  const audit = verifyPostSaveV30HealthFixInventory(postInventory, {
    scope,
    only,
    explorerMapUrl: plan.explorerMapUrl,
  });

  return {
    ok: true,
    mode: 'live-cdp-apply',
    backup_saved_to: backupOutPath,
    saved_commands: savedCommands.length,
    summary: plan.summary,
    audit,
  };
}

function parseCliArgs(argv) {
  const args = argv.slice(2);
  const isApply = args.includes('--apply');
  const isOffline = args.includes('--offline-dry-run');
  const scopeIdx = args.indexOf('--scope');
  const scope = scopeIdx >= 0 && args[scopeIdx + 1] ? String(args[scopeIdx + 1]) : 'all';
  const onlyIdx = args.indexOf('--only');
  const only =
    onlyIdx >= 0 && args[onlyIdx + 1]
      ? String(args[onlyIdx + 1])
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : null;
  const backupIdx = args.indexOf('--backup');
  const backupPath = backupIdx >= 0 && args[backupIdx + 1] ? String(args[backupIdx + 1]) : '';
  return { isApply, isOffline, scope, only, backupPath };
}

async function main() {
  const { isApply, isOffline, scope, only, backupPath } = parseCliArgs(process.argv);
  if (isApply) {
    const res = await applyV30HealthFixViaLiveCDP({ scope, only });
    console.log('[deploy_v3_0_botghost_health_fix] LIVE CDP --apply & POST-SAVE AUDIT PASSED:');
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  if (isOffline) {
    const res = runOfflineDryRun({ backupPath, scope, only });
    console.log('[deploy_v3_0_botghost_health_fix] OFFLINE DRY-RUN VALIDATION PASSED:');
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  const res = await runLiveCdpDryRun({ scope, only });
  console.log('[deploy_v3_0_botghost_health_fix] LIVE CDP --dry-run (READ-ONLY) VALIDATION PASSED:');
  console.log(JSON.stringify(res, null, 2));
}

const isDirectCli =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectCli) {
  main().catch((err) => {
    console.error('[deploy_v3_0_botghost_health_fix] FATAL:', err);
    process.exitCode = 1;
  });
}

export {
  ensureBuilderMounted20s,
  scanBotGhostInventoryV26,
  deployItemViaHardenedCDP,
};
