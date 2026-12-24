/**
 * scripts/deploy_botghost_v3_1_tier1_and_santhu.mjs
 *
 * Official SuMi Ver 3.1 BotGhost V8 Tier-1 Cleanup & `/santhu` Spec + Offline Validator
 *
 * Scope (Review Focus #5 — Strict Protected-Command Guard):
 *  - Delete `8` OFF commands:
 *      `/blackjack`, `/crash`, `/slots`, `/divorce`, `/exp`, `/thaplinhhuong`, `/dothach`, `/pet_role`
 *  - Merge `7` Tier-1 groups (`-11` net ON: delete `13` absorbed children, add `2` new parents
 *    `/giveaway` & `/sticky`, upgrade `5` existing parents `/music`, `/farm`, `/roll`, `/profile`, `/exchange`):
 *      1. `/giveaway_list` + `/giveaway_check` + `/giveaway_end` + `/giveaway_cancel` + `/reroll` -> `/giveaway`
 *      2. `/queue` + `/sound` -> `/music`
 *      3. `/sticky-set` + `/sticky-off` -> `/sticky`
 *      4. `/autofarm` -> button inside `/farm`
 *      5. `/autosell` -> button inside `/roll`
 *      6. `/rank` -> optional view inside `/profile` (preserves 2000x410 card)
 *      7. `/doiqua` -> Phế Tu Vi tab inside `/exchange`
 *  - Deploy `+1` new command:
 *      `/santhu` (`<= 68` elements, 15m shield `error_mode: 'simple'` + `err_expired_15m_msg`,
 *      `editId` in-place edits, `who_can_press: 'user'`, calls all 7 `/api/v31/santhu/*` routes).
 *  - Final Roster: `81 ON - 11 + 1 = 71/100 ON`, `0 OFF`.
 *  - STRICTLY PROTECTED UNTOUCHED (`9` commands — ZERO overlap allowed):
 *      `/qr`, `/lendon`, `/delticket`, `/ticket`, `/getorder`, `/banggia`, `/dongphu`, `/play`, `/giveaway_create`.
 *
 * STRICT HOLD SAFETY:
 *  - Defaults to `--offline-dry-run` (0 live CDP calls, 0 BotGhost mutations).
 *  - Post-save cloud gate requires: `No problems`, `validateSave === true`,
 *    `builderSaveRequired === false`, `setSelected(stringIdOrNull)` only, and LZ-decompressed audit.
 *
 * Usage:
 *   node scripts/deploy_botghost_v3_1_tier1_and_santhu.mjs --offline-dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';

import { getEmojiEntry, elementEmojiKey } from '../src/config/emojiHelper.js';
import {
  SANTHU_ZONE_LIST,
  SANTHU_ALPHA_ACTION_LIST,
  SANTHU_FURNACE_RECIPES,
  SANTHU_ITEMS,
  SANTHU_TIERS,
} from '../src/data/santhuCatalog.js';
import {
  GraphBuilder,
  attachUpdateAckBranch,
  validateGraph,
  validateRegexSafety,
} from './ga_builder_lib.mjs';
import {
  AUTHOR_ONLY_MSG,
  assertStrictBotGhostGraph,
} from './deploy_v2_2_wave5_botghost.mjs';
import {
  patchEditId15mGuard,
  patchErrorHandler15mGuard,
} from './deploy_v3_0_botghost_health_fix.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const BACKEND_BASE = 'https://api.thodong.com';
export const SUMI_GUILD_ID = '1026096141273661450';
export const COMBAT_GROUP_ID = '1797485000002'; // Tu Tiên — Chiến Đấu & Chinh Đồ
export const ECONOMY_GROUP_ID = '1797485000003'; // Tu Tiên — Sinh Hoạt & Kinh Tế
export const PROFILE_GROUP_ID = '1772428218758'; // Tu Tiên — Hồ Sơ & Hệ Thống
export const ADMIN_GROUP_ID = '1780484078903'; // Quản Trị & Tiện Ích
export const GIVEAWAY_GROUP_ID = '1782127263978'; // Giveaway
export const MUSIC_GROUP_ID = '1795060284513'; // Âm Nhạc & ASMR

export const SANTHU_MAX_ELEMENTS = 68;
export const V31_BASELINE_ON_COUNT = 81;
export const V31_BASELINE_OFF_COUNT = 8;
export const V31_EXPECTED_FINAL_ON_COUNT = 71;
export const V31_DISCORD_SLASH_CAP = 100;

export const V31_PROTECTED_COMMANDS = Object.freeze([
  'qr',
  'lendon',
  'delticket',
  'ticket',
  'getorder',
  'banggia',
  'dongphu',
  'play',
  'giveaway_create',
]);

export const V31_DELETE_OFF_COMMANDS = Object.freeze([
  'blackjack',
  'crash',
  'slots',
  'divorce',
  'exp',
  'thaplinhhuong',
  'dothach',
  'pet_role',
]);

export const V31_TIER1_MERGE_GROUPS = Object.freeze([
  Object.freeze({
    id: 'tier1_giveaway',
    parent: 'giveaway',
    existingParent: false,
    groupId: GIVEAWAY_GROUP_ID,
    absorbed: Object.freeze(['giveaway_list', 'giveaway_check', 'giveaway_end', 'giveaway_cancel', 'reroll']),
    preservedUntouched: Object.freeze(['giveaway_create']),
    summary: 'Gộp 5 lệnh quản lý Giveaway (list/check/end/cancel/reroll) vào /giveaway; giữ nguyên /giveaway_create.',
  }),
  Object.freeze({
    id: 'tier1_music',
    parent: 'music',
    existingParent: true,
    groupId: MUSIC_GROUP_ID,
    absorbed: Object.freeze(['queue', 'sound']),
    preservedUntouched: Object.freeze(['play']),
    summary: 'Gộp /queue và /sound vào bảng điều khiển /music; giữ nguyên /play.',
  }),
  Object.freeze({
    id: 'tier1_sticky',
    parent: 'sticky',
    existingParent: false,
    groupId: ADMIN_GROUP_ID,
    absorbed: Object.freeze(['sticky-set', 'sticky-off']),
    preservedUntouched: Object.freeze([]),
    summary: 'Gộp /sticky-set và /sticky-off thành /sticky (bật/tắt tin nhắn ghim).',
  }),
  Object.freeze({
    id: 'tier1_farm',
    parent: 'farm',
    existingParent: true,
    groupId: ECONOMY_GROUP_ID,
    absorbed: Object.freeze(['autofarm']),
    preservedUntouched: Object.freeze([]),
    summary: 'Gộp /autofarm thành nút Auto-Farm ngay trong bảng /farm.',
  }),
  Object.freeze({
    id: 'tier1_roll',
    parent: 'roll',
    existingParent: true,
    groupId: '1773408226263',
    absorbed: Object.freeze(['autosell']),
    preservedUntouched: Object.freeze([]),
    summary: 'Gộp /autosell thành nút Cấu Hình Tự Bán ngay trong /roll.',
  }),
  Object.freeze({
    id: 'tier1_profile',
    parent: 'profile',
    existingParent: true,
    groupId: PROFILE_GROUP_ID,
    absorbed: Object.freeze(['rank']),
    preservedUntouched: Object.freeze([]),
    summary: 'Gộp /rank thành chế độ xem Thẻ Cấp Độ (giữ nguyên canvas 2000x410) trong /profile.',
  }),
  Object.freeze({
    id: 'tier1_exchange',
    parent: 'exchange',
    existingParent: true,
    groupId: ECONOMY_GROUP_ID,
    absorbed: Object.freeze(['doiqua']),
    preservedUntouched: Object.freeze([]),
    summary: 'Gộp /doiqua thành Tab Phế Tu Vi (1.000 EXP -> 100 LT) ngay trong /exchange.',
  }),
]);

export const DEFAULT_V30_BACKUP_CANDIDATES = Object.freeze([
  path.resolve(ROOT, '../sumi-profile-backend/tmp/botghost_v3_0_health_fix_pre_apply_backup.json'),
  path.join(ROOT, 'tmp', 'botghost_v3_0_health_fix_pre_apply_backup.json'),
  path.resolve(ROOT, '../sumi-profile-backend/tmp/botghost_v3_0_pre_release_backup.json'),
]);

function stripUnicodePictographs(raw = '') {
  return String(raw || '')
    .replace(/(\d+)\s*\u2605/g, '$1 Sao')
    .replace(/\u2605/g, 'Sao')
    .replace(/(?:\p{Extended_Pictographic}|\uFE0F)/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function formatViDots(n) {
  return Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function emojiMeta(key, fallbackKey = 'su_sparkle') {
  const entry = getEmojiEntry(key) || getEmojiEntry(fallbackKey) || getEmojiEntry('su_sparkle');
  if (!entry?.id) return null;
  return {
    id: String(entry.id),
    name: String(entry.name || key),
    animated: Boolean(entry.animated),
  };
}

function emojiId(key, fallbackKey = 'su_sparkle') {
  return emojiMeta(key, fallbackKey)?.id || '';
}

function apiAction(gb, id, resVar, method, url, rawBody = '', pos = { x: 0, y: 0 }) {
  const headers = method === 'GET'
    ? [{ key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' }]
    : [
        { key: 'Content-Type', value: 'application/json' },
        { key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' },
      ];

  return gb.act(
    id,
    'api_action',
    {
      name: resVar,
      ephemeral: false,
      request_options: {
        method,
        url,
        headers,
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
          failOnError: false,
        },
      },
      success_handles: false,
    },
    pos,
  );
}

function embedMsg(
  gb,
  id,
  {
    title = '',
    description = '',
    color = '#6366f1',
    thumbnailUrl = '',
    footer = '',
    editId = null,
    actionId = null,
    ephemeral = false,
    messageType = 'basic',
  },
  pos = { x: 0, y: 0 },
) {
  const target = editId ? { editId } : { reply: true };
  const data = {
    messageType,
    useComponentsV2: false,
    target,
    success_handles: false,
    ephemeral,
    message: {
      content: '',
      embeds: [
        {
          title,
          description,
          color,
          url: '',
          thumbnail: { url: thumbnailUrl || '' },
          image: { url: '' },
          footer: { text: footer || '', icon_url: '' },
        },
      ],
    },
    components: [],
    componentsV2Data: null,
    reactions: '',
  };
  if (editId) {
    data.action_id = editId;
  } else if (actionId) {
    data.editId = actionId;
  }
  return gb.act(id, 'advanced_message', data, pos);
}

function btnCfg(label, style = 'PRIMARY', row = '1', weight = '1', emojiKey = 'su_sparkle') {
  const meta = emojiMeta(emojiKey, 'su_sparkle');
  return {
    label: stripUnicodePictographs(label).slice(0, 80),
    style: String(style || 'PRIMARY').toUpperCase(),
    ...(meta ? { emoji: meta, emoji_id: meta.id } : {}),
    row: String(row),
    weight: String(weight),
    orderComponent: true,
    showReplies: 'hide',
    who_can_press: 'user',
    who_can_press_message: AUTHOR_ONLY_MSG,
  };
}

function addSelectMenu(
  gb,
  id,
  parentMsgId,
  {
    placeholder,
    customVariableName,
    basic_options,
    row = '2',
    weight = '1',
  },
  pos = { x: 0, y: 0 },
) {
  gb._addNode({
    id,
    type: 'advMessageSelectMenu',
    draggable: true,
    position: pos,
    width: 280,
    height: 90,
    data: {
      node_options: {},
      data: {
        type: 'adv_select_menu',
        menu_type: 'basic',
        placeholder: stripUnicodePictographs(placeholder || 'Chọn thao tác...').slice(0, 140),
        multiselect: false,
        minOptions: '1',
        maxOptions: '1',
        basic_options: basic_options.map((opt) => ({
          label: stripUnicodePictographs(opt.label).slice(0, 95),
          description: stripUnicodePictographs(opt.description || '').slice(0, 95),
          emoji_id: opt.emoji_id ? String(opt.emoji_id) : '',
          value: String(opt.value).slice(0, 95),
        })),
        type_options: {},
        options: [],
        orderComponent: true,
        row: String(row),
        weight: String(weight),
        showReplies: 'hide',
        who_can_press: 'user',
        who_can_press_message: AUTHOR_ONLY_MSG,
        validated: true,
        customVariableName,
      },
    },
  });
  gb._addEdge({
    source: parentMsgId,
    sourceHandle: 'components_source',
    target: id,
    animated: false,
    arrowHeadType: 'arrowclosed',
    type: 'step',
    id: `reactflow__edge-${parentMsgId}components_source-${id}`,
  });
  return id;
}

/**
 * Builds the official Ver 3.1 `/santhu` BotGhost V8 slash command graph:
 *  - Total elements: 55 (<= 68 budget)
 *  - Calls all 7 `/api/v31/santhu/*` routes (`hub`, `hunt`, `alpha-reply`, `codex`, `furnace`, `lure`, `bounty`)
 *  - Exposes BOTH `normal` (`3.500 LT`) & `elite` (`7.500 LT`) Truy Nã via `st_sel_bounty`
 *  - Binds `{<resVar>.response.thumbnail_url}` on all embed messages
 *  - Uses `editId: 'st_msg_0'` with `messageType: 'basic'` on all interactive updates
 *  - Full 15-minute shield (`error_mode: 'simple'`, `err_expired_15m_msg` on all `editId` error handles)
 *  - Strict author-only interaction guard (`who_can_press: 'user'`)
 */
export function buildSanthuV31Command() {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'santhu',
    'Săn Thú 24/7 — 10 Khu Nguyên Tố, Địa Mạch 4h, Đồ Giám Ma Thú, Alpha Đột Kích & Lò Hồn Tinh',
    { ephemeral: false },
  );

  const hubApi = apiAction(
    gb,
    'st_hub_api',
    'st_hub_res',
    'GET',
    `${BACKEND_BASE}/api/v31/santhu/hub/{user_id}?bg=1&username={user_displayName}`,
    '',
    { x: 0, y: 180 },
  );
  gb.link('root', hubApi);

  // First-Command Update Ack Gate (`needs_update_ack == true` -> `/api/update/ack?bg=1`)
  const ackNoBranch = attachUpdateAckBranch(gb, 'st_ack', hubApi, 'st_hub_res', {
    ephemeral: false,
    ackUrl: `${BACKEND_BASE}/api/update/ack?bg=1`,
    who_can_press: 'user',
    who_can_press_message: AUTHOR_ONLY_MSG,
    x: 0,
    y: 340,
  });

  for (const node of gb.nodes) {
    if (node.id === 'st_ack_gate_msg' && node.data?.data?.message?.embeds?.[0]) {
      node.data.data.message.embeds[0].thumbnail = { url: '{st_hub_res.response.thumbnail_url}' };
    }
    if (node.id === 'st_ack_gate_btn' && node.data?.data) {
      node.data.data.label = 'Đã đọc Cập Nhật Ver 3.1 & Nhận Quà Noel!';
    }
    if (node.id === 'st_ack_gate_done_msg' && node.data?.data?.message?.embeds?.[0]) {
      node.data.data.message.embeds[0].title = 'ĐÃ XÁC NHẬN CẬP NHẬT SUMI VER 3.1';
      node.data.data.message.embeds[0].thumbnail = { url: '{st_ack_ack_res.response.thumbnail_url}' };
    }
  }

  const mainMsg = embedMsg(
    gb,
    'st_msg_0',
    {
      title: '{st_hub_res.response.title}',
      description: '{st_hub_res.response.description}',
      color: '#6366f1',
      thumbnailUrl: '{st_hub_res.response.thumbnail_url}',
      footer: '{st_hub_res.response.footer}',
      actionId: 'st_msg_0',
      messageType: 'advanced',
    },
    { x: 300, y: 540 },
  );
  gb.link(ackNoBranch, mainMsg);

  const attachBtnBranch = ({
    btnId,
    apiId,
    resVar,
    msgId,
    label,
    style,
    row,
    weight,
    emojiKey,
    method,
    url,
    rawBody = '',
    color = '#6366f1',
    useEdit = true,
    ephemeral = false,
    x = 0,
  }) => {
    const btn = gb.advBtn(btnId, mainMsg, btnCfg(label, style, row, weight, emojiKey), { x, y: 580 });
    const api = apiAction(gb, apiId, resVar, method, url, rawBody, { x, y: 740 });
    const msg = embedMsg(
      gb,
      msgId,
      {
        title: `{${resVar}.response.title}`,
        description: `{${resVar}.response.description}`,
        color,
        thumbnailUrl: `{${resVar}.response.thumbnail_url}`,
        footer: `{${resVar}.response.footer}`,
        editId: useEdit ? mainMsg : null,
        ephemeral: !useEdit || ephemeral,
        messageType: 'basic',
      },
      { x, y: 900 },
    );
    gb.chain([btn, api, msg]);
  };

  // Row 1 (3 quick action buttons): Săn Ngay, Đồ Giám Ma Thú (read-only ephemeral), Hương Dụ
  attachBtnBranch({
    btnId: 'st_btn_hunt',
    apiId: 'st_api_hunt',
    resVar: 'st_res_hunt',
    msgId: 'st_msg_hunt',
    label: 'Săn Ngay',
    style: 'PRIMARY',
    row: '1',
    weight: '1',
    emojiKey: 'su_sword_atk',
    method: 'POST',
    url: `${BACKEND_BASE}/api/v31/santhu/hunt?bg=1`,
    rawBody: JSON.stringify({ userId: '{user_id}' }),
    color: '#6366f1',
    x: -900,
  });

  attachBtnBranch({
    btnId: 'st_btn_codex',
    apiId: 'st_api_codex',
    resVar: 'st_res_codex',
    msgId: 'st_msg_codex',
    label: 'Đồ Giám Ma Thú',
    style: 'SECONDARY',
    row: '1',
    weight: '2',
    emojiKey: 'ui_clipboard_log',
    method: 'GET',
    url: `${BACKEND_BASE}/api/v31/santhu/codex/{user_id}?bg=1`,
    color: '#8b5cf6',
    useEdit: false,
    ephemeral: true,
    x: -600,
  });

  attachBtnBranch({
    btnId: 'st_btn_lure',
    apiId: 'st_api_lure',
    resVar: 'st_res_lure',
    msgId: 'st_msg_lure',
    label: 'Hương Dụ (1.500 LT)',
    style: 'SUCCESS',
    row: '1',
    weight: '3',
    emojiKey: 'su_sparkle',
    method: 'POST',
    url: `${BACKEND_BASE}/api/v31/santhu/lure?bg=1`,
    rawBody: JSON.stringify({ userId: '{user_id}' }),
    color: '#10b981',
    x: -300,
  });

  // Row 2: Select Menu — 3 Difficulty Tiers + 10 Elemental Zones -> POST /api/v31/santhu/hunt
  const tierOptions = [1, 2, 3].map((t) => {
    const cfg = SANTHU_TIERS[t];
    return {
      label: `${cfg.name} (${cfg.baseLt} LT nền)`,
      description: `Khuyến nghị CP ${formatViDots(cfg.recommendedCp)} • +${cfg.baseMht} Ma Hồn Tinh`,
      emoji_id: emojiId('su_linhthach', 'su_sparkle'),
      value: `tier:${t}`,
    };
  });
  const zoneOptions = SANTHU_ZONE_LIST.map((z) => ({
    label: `${z.name} (${z.elementLabel})`,
    description: `Săn Ma Thú hệ ${z.elementLabel} — tự động cộng điểm Đồ Giám`,
    emoji_id: emojiId(z.alphaBoss?.emojiKey || '', elementEmojiKey(z.elementLabel)),
    value: z.key,
  }));
  const selZoneTier = addSelectMenu(
    gb,
    'st_sel_zone',
    mainMsg,
    {
      placeholder: 'Chọn Tầng Khó (T1–T3) hoặc 10 Khu Nguyên Tố để Săn...',
      customVariableName: 'st_zone_val',
      basic_options: [...tierOptions, ...zoneOptions],
      row: '2',
      weight: '1',
    },
    { x: 0, y: 580 },
  );
  const zoneTierApi = apiAction(
    gb,
    'st_api_zone',
    'st_res_zone',
    'POST',
    `${BACKEND_BASE}/api/v31/santhu/hunt?bg=1`,
    JSON.stringify({ userId: '{user_id}', selection: '{st_zone_val}' }),
    { x: 0, y: 740 },
  );
  const zoneTierMsg = embedMsg(
    gb,
    'st_msg_zone',
    {
      title: '{st_res_zone.response.title}',
      description: '{st_res_zone.response.description}',
      color: '#6366f1',
      thumbnailUrl: '{st_res_zone.response.thumbnail_url}',
      footer: '{st_res_zone.response.footer}',
      editId: mainMsg,
      messageType: 'basic',
    },
    { x: 0, y: 900 },
  );
  gb.chain([selZoneTier, zoneTierApi, zoneTierMsg]);

  // Row 3: Select Menu — Lệnh Truy Nã (Normal 3.500 LT & Elite 7.500 LT) -> POST /api/v31/santhu/bounty
  const bountyOptions = Object.values(SANTHU_ITEMS.santhu_bounty.tiers).map((bt) => ({
    label: `${bt.name} (${formatViDots(bt.costLt)} LT)`,
    description: `Hạ ${bt.targetKills} Ma Thú${bt.targetAlpha > 0 ? ` + ${bt.targetAlpha} Alpha` : ''} • +${bt.rewardMht} MHT & +${bt.rewardCodexPoints} điểm Đồ Giám`,
    emoji_id: emojiId('santhu_bounty', 'su_shield_def'),
    value: bt.id,
  }));
  const selBounty = addSelectMenu(
    gb,
    'st_sel_bounty',
    mainMsg,
    {
      placeholder: 'Nhận Lệnh Truy Nã (Thường 3.500 LT / Tinh Anh 7.500 LT)...',
      customVariableName: 'st_bounty_val',
      basic_options: bountyOptions,
      row: '3',
      weight: '1',
    },
    { x: 300, y: 580 },
  );
  const bountyApi = apiAction(
    gb,
    'st_api_bounty',
    'st_res_bounty',
    'POST',
    `${BACKEND_BASE}/api/v31/santhu/bounty?bg=1`,
    JSON.stringify({ userId: '{user_id}', tier: '{st_bounty_val}' }),
    { x: 300, y: 740 },
  );
  const bountyMsg = embedMsg(
    gb,
    'st_msg_bounty',
    {
      title: '{st_res_bounty.response.title}',
      description: '{st_res_bounty.response.description}',
      color: '#d97706',
      thumbnailUrl: '{st_res_bounty.response.thumbnail_url}',
      footer: '{st_res_bounty.response.footer}',
      editId: mainMsg,
      messageType: 'basic',
    },
    { x: 300, y: 900 },
  );
  gb.chain([selBounty, bountyApi, bountyMsg]);

  // Row 4: Select Menu — Alpha Đột Kích Anti-Macro Counter -> POST /api/v31/santhu/alpha-reply
  const alphaOptions = SANTHU_ALPHA_ACTION_LIST.map((a) => ({
    label: `Alpha: ${a.label}`,
    description: a.omenText || `Khắc chế chiêu thức Alpha Đột Kích bằng ${a.label}`,
    emoji_id: emojiId('su_sword_atk', 'su_sparkle'),
    value: a.id,
  }));
  const selAlpha = addSelectMenu(
    gb,
    'st_sel_alpha',
    mainMsg,
    {
      placeholder: 'Phản Ứng Alpha Đột Kích (Phá Chiêu / Phản Kích / Né Tránh)...',
      customVariableName: 'st_alpha_val',
      basic_options: alphaOptions,
      row: '4',
      weight: '1',
    },
    { x: 600, y: 580 },
  );
  const alphaApi = apiAction(
    gb,
    'st_api_alpha',
    'st_res_alpha',
    'POST',
    `${BACKEND_BASE}/api/v31/santhu/alpha-reply?bg=1`,
    JSON.stringify({ userId: '{user_id}', action: '{st_alpha_val}' }),
    { x: 600, y: 740 },
  );
  const alphaMsg = embedMsg(
    gb,
    'st_msg_alpha',
    {
      title: '{st_res_alpha.response.title}',
      description: '{st_res_alpha.response.description}',
      color: '#10b981',
      thumbnailUrl: '{st_res_alpha.response.thumbnail_url}',
      footer: '{st_res_alpha.response.footer}',
      editId: mainMsg,
      messageType: 'basic',
    },
    { x: 600, y: 900 },
  );
  gb.chain([selAlpha, alphaApi, alphaMsg]);

  // Row 5: Select Menu — Lò Hồn Tinh Exchange -> POST /api/v31/santhu/furnace
  const furnaceOptions = Object.values(SANTHU_FURNACE_RECIPES).map((r) => ({
    label: `${r.name} (${r.costMht} MHT)`,
    description: `Giới hạn ${r.weeklyCap}/tuần • Không hỗ trợ Linh Nguyên HN`,
    emoji_id: emojiId(r.emojiKey || 'su_sparkle', 'su_sparkle'),
    value: r.id,
  }));
  const selFurnace = addSelectMenu(
    gb,
    'st_sel_furnace',
    mainMsg,
    {
      placeholder: 'Lò Hồn Tinh — Đổi Ma Hồn Tinh (Reset Tháp / Linh Nguyên / Vé)...',
      customVariableName: 'st_furnace_val',
      basic_options: furnaceOptions,
      row: '5',
      weight: '1',
    },
    { x: 900, y: 580 },
  );
  const furnaceApi = apiAction(
    gb,
    'st_api_furnace',
    'st_res_furnace',
    'POST',
    `${BACKEND_BASE}/api/v31/santhu/furnace?bg=1`,
    JSON.stringify({ userId: '{user_id}', recipeId: '{st_furnace_val}', qty: 1 }),
    { x: 900, y: 740 },
  );
  const furnaceMsg = embedMsg(
    gb,
    'st_msg_furnace',
    {
      title: '{st_res_furnace.response.title}',
      description: '{st_res_furnace.response.description}',
      color: '#10b981',
      thumbnailUrl: '{st_res_furnace.response.thumbnail_url}',
      footer: '{st_res_furnace.response.footer}',
      editId: mainMsg,
      messageType: 'basic',
    },
    { x: 900, y: 900 },
  );
  gb.chain([selFurnace, furnaceApi, furnaceMsg]);

  // Apply BotGhost V8 15-minute DISCORD_50027 shield + native root simple error guard
  let els = gb.elements();
  els = patchEditId15mGuard(els).elements;
  els = patchErrorHandler15mGuard(els, 'santhu').elements;

  return {
    name: 'santhu',
    kind: 'slash',
    groupId: COMBAT_GROUP_ID,
    enabled: true,
    elements: els,
  };
}

/**
 * Validates the complete Ver 3.1 Tier-1 + `/santhu` cutover specification:
 *  - Exact 8 OFF deletions
 *  - Exact 7 Tier-1 merges (-11 net ON)
 *  - +1 `/santhu` -> final 71/100 ON
 *  - ZERO overlap with the 9 protected commands across deletions, absorbed children, and edited/new parents
 */
export function validateV31CutoverSpec(overrides = {}) {
  const protectedList = overrides.protectedCommands || V31_PROTECTED_COMMANDS;
  const deleteOffList = overrides.deleteOffCommands || V31_DELETE_OFF_COMMANDS;
  const mergeGroups = overrides.mergeGroups || V31_TIER1_MERGE_GROUPS;
  const baselineOnCount = Number(overrides.baselineOnCount ?? V31_BASELINE_ON_COUNT);
  const newCommands = overrides.newCommands || ['santhu'];

  const errors = [];
  const protectedSet = new Set(protectedList);
  const overlappingProtected = new Set();

  if (protectedList.length !== 9) {
    errors.push(`Expected 9 protected commands, got ${protectedList.length}`);
  }
  if (deleteOffList.length !== 8) {
    errors.push(`Expected 8 OFF deletions, got ${deleteOffList.length}`);
  }
  if (mergeGroups.length !== 7) {
    errors.push(`Expected 7 Tier-1 merge groups, got ${mergeGroups.length}`);
  }

  for (const name of deleteOffList) {
    if (protectedSet.has(name)) {
      overlappingProtected.add(name);
      errors.push(`Protected command '/${name}' cannot appear in OFF deletions`);
    }
  }

  const allAbsorbed = [];
  let newMergedParents = 0;
  for (const grp of mergeGroups) {
    if (protectedSet.has(grp.parent)) {
      overlappingProtected.add(grp.parent);
      errors.push(`Protected command '/${grp.parent}' cannot be overwritten as a merge parent`);
    }
    if (!grp.existingParent) {
      newMergedParents += 1;
    }
    for (const child of grp.absorbed || []) {
      allAbsorbed.push(child);
      if (protectedSet.has(child)) {
        overlappingProtected.add(child);
        errors.push(`Protected command '/${child}' cannot be absorbed/deleted in merge '${grp.id}'`);
      }
    }
  }

  for (const added of newCommands) {
    if (protectedSet.has(added)) {
      overlappingProtected.add(added);
      errors.push(`Protected command '/${added}' cannot be replaced as a new command`);
    }
  }

  const uniqueAbsorbed = new Set(allAbsorbed);
  if (uniqueAbsorbed.size !== allAbsorbed.length) {
    errors.push('Duplicate absorbed command detected across Tier-1 merge groups');
  }

  const tier1NetOnDelta = newMergedParents - allAbsorbed.length;
  if (tier1NetOnDelta !== -11) {
    errors.push(`Expected Tier-1 net ON delta = -11, got ${tier1NetOnDelta}`);
  }

  const finalOnCount = baselineOnCount + tier1NetOnDelta + newCommands.length;
  if (finalOnCount !== V31_EXPECTED_FINAL_ON_COUNT) {
    errors.push(`Expected final ON count = ${V31_EXPECTED_FINAL_ON_COUNT}/100, got ${finalOnCount}/100`);
  }
  if (finalOnCount > V31_DISCORD_SLASH_CAP) {
    errors.push(`Final ON count ${finalOnCount} exceeds Discord 100-command cap`);
  }

  return {
    ok: errors.length === 0,
    errors,
    protectedCount: protectedList.length,
    protectedOverlapCount: overlappingProtected.size,
    overlappingProtected: [...overlappingProtected],
    deletedOffCount: deleteOffList.length,
    mergeGroupCount: mergeGroups.length,
    absorbedChildCount: allAbsorbed.length,
    newMergedParentCount: newMergedParents,
    tier1NetOnDelta,
    addedNewCount: newCommands.length,
    baselineOnCount,
    finalOnCount,
  };
}

function loadBaselineRoster(backupPathOverride = null) {
  const candidates = backupPathOverride
    ? [backupPathOverride, ...DEFAULT_V30_BACKUP_CANDIDATES]
    : [...DEFAULT_V30_BACKUP_CANDIDATES];

  for (const candidatePath of candidates) {
    if (candidatePath && fs.existsSync(candidatePath)) {
      const parsed = JSON.parse(fs.readFileSync(candidatePath, 'utf8'));
      const slash = parsed.slash || parsed.commands?.slash || [];
      if (Array.isArray(slash) && slash.length >= 80) {
        return {
          source: candidatePath,
          slash: slash.map((c) => ({ name: String(c.name), enabled: c.enabled !== false })),
        };
      }
    }
  }

  // Deterministic canonical 89-command fallback (81 ON + 8 OFF) when local backup is absent
  const slash = [];
  for (const name of V31_DELETE_OFF_COMMANDS) {
    slash.push({ name, enabled: false });
  }
  const fixedOn = new Set([
    ...V31_PROTECTED_COMMANDS,
    ...V31_TIER1_MERGE_GROUPS.filter((g) => g.existingParent).map((g) => g.parent),
    ...V31_TIER1_MERGE_GROUPS.flatMap((g) => g.absorbed),
  ]);
  for (const name of fixedOn) {
    slash.push({ name, enabled: true });
  }
  let idx = 1;
  while (slash.filter((c) => c.enabled).length < V31_BASELINE_ON_COUNT) {
    slash.push({ name: `existing_cmd_${idx}`, enabled: true });
    idx += 1;
  }
  return { source: 'synthetic-v30-baseline', slash };
}

export function runOfflineDryRun(opts = {}) {
  const errors = [];

  // 1. Validate cutover specification & protected guard
  const specCheck = validateV31CutoverSpec();
  if (!specCheck.ok) {
    errors.push(...specCheck.errors);
  }

  // 2. Build & strictly validate `/santhu` BotGhost V8 graph
  const santhuCmd = buildSanthuV31Command();
  if (santhuCmd.elements.length > SANTHU_MAX_ELEMENTS) {
    errors.push(`/santhu element count ${santhuCmd.elements.length} exceeds ${SANTHU_MAX_ELEMENTS}`);
  }
  const graphErrs = validateGraph(santhuCmd.elements);
  if (graphErrs.length > 0) {
    errors.push(...graphErrs.map((e) => `/santhu graph error: ${e}`));
  }
  try {
    assertStrictBotGhostGraph(santhuCmd, '/santhu');
  } catch (err) {
    errors.push(err?.message || String(err));
  }

  // Verify regex safety rules on any regex nodes (<=500 chars, zero {m,n}, valid RegExp(s.trim(),'i'))
  for (const el of santhuCmd.elements) {
    const cd = el?.data?.data;
    if (el?.type === 'conditionChild' && cd && (cd.type === 'matches_pattern' || cd.type === 'not_matches_pattern')) {
      const rErrs = validateRegexSafety(cd.comparison_value);
      if (rErrs.length > 0) {
        errors.push(...rErrs.map((e) => `/santhu regex(${el.id}): ${e}`));
      }
    }
  }

  // Verify LZString Base64 round-trip parity
  const serialized = JSON.stringify(santhuCmd.elements);
  const compressed = LZString.compressToBase64(serialized);
  const decompressed = JSON.parse(LZString.decompressFromBase64(compressed));
  const lzRoundTripOk = Array.isArray(decompressed) && decompressed.length === santhuCmd.elements.length;
  if (!lzRoundTripOk) {
    errors.push('/santhu LZString round-trip failed');
  }

  // 3. Simulate cutover against baseline roster (read-only!)
  const baseline = loadBaselineRoster(opts.backupPath || null);
  const rosterMap = new Map(baseline.slash.map((c) => [c.name, { ...c }]));
  const baselineOnCount = [...rosterMap.values()].filter((c) => c.enabled).length;
  const baselineOffCount = [...rosterMap.values()].filter((c) => !c.enabled).length;

  for (const offName of V31_DELETE_OFF_COMMANDS) {
    rosterMap.delete(offName);
  }
  for (const grp of V31_TIER1_MERGE_GROUPS) {
    for (const child of grp.absorbed) {
      rosterMap.delete(child);
    }
    rosterMap.set(grp.parent, { name: grp.parent, enabled: true });
  }
  rosterMap.set(santhuCmd.name, { name: santhuCmd.name, enabled: true });

  const finalOnCount = [...rosterMap.values()].filter((c) => c.enabled).length;
  const finalOffCount = [...rosterMap.values()].filter((c) => !c.enabled).length;

  let protectedIntactCount = 0;
  for (const pName of V31_PROTECTED_COMMANDS) {
    const entry = rosterMap.get(pName);
    if (entry && entry.enabled === true) {
      protectedIntactCount += 1;
    } else {
      errors.push(`Protected command '/${pName}' missing or disabled in simulated post-cutover roster`);
    }
  }

  if (finalOnCount !== V31_EXPECTED_FINAL_ON_COUNT) {
    errors.push(`Simulated final ON count = ${finalOnCount}, expected ${V31_EXPECTED_FINAL_ON_COUNT}`);
  }
  if (finalOffCount !== 0) {
    errors.push(`Simulated final OFF count = ${finalOffCount}, expected 0`);
  }

  return {
    ok: errors.length === 0,
    mode: 'offline-dry-run',
    liveMutations: 0,
    baselineSource: baseline.source,
    specCheck,
    roster: {
      baselineOnCount,
      baselineOffCount,
      deletedOffCount: V31_DELETE_OFF_COMMANDS.length,
      tier1NetOnDelta: specCheck.tier1NetOnDelta,
      addedSanthuCount: 1,
      finalOnCount,
      finalOffCount,
      protectedIntactCount,
      protectedTotal: V31_PROTECTED_COMMANDS.length,
    },
    santhu: {
      name: santhuCmd.name,
      elementCount: santhuCmd.elements.length,
      maxElements: SANTHU_MAX_ELEMENTS,
      compressedKb: Number((compressed.length / 1024).toFixed(2)),
      lzRoundTripOk,
      has15mShield: santhuCmd.elements.some((e) => e && !e.source && e.id === 'err_expired_15m_msg'),
    },
    errors,
  };
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--apply')) {
    throw new Error(
      'LIVE --apply is intentionally disabled until Ver 3.1 release gate (47/47 Codex assets QA-approved & explicit operator cutover). Use --offline-dry-run.',
    );
  }
  const report = runOfflineDryRun();
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  main().catch((err) => {
    console.error('[deploy_botghost_v3_1_tier1_and_santhu] Error:', err?.message || err);
    process.exitCode = 1;
  });
}
