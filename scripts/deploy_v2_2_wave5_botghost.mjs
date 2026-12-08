/**
 * scripts/deploy_v2_2_wave5_botghost.mjs
 * Trien khai SuMi Ver 2.3 /tournament (31-layer converging DAG) & Ver 2.2 /updates + hotfix len BotGhost:
 *   1. /tournament (`buildTournamentV22Command`, <= 1800 elements, 0 cycles, 0 duplicate API names):
 *      - Separated Idle vs Active Hub (`tn_hub_active_cond` checks `has_active_run == true`, NO `tn_btn_wiki`)
 *      - `L0` (`tn_start_msg`) + `L1..L30` (`tn_adv_api_L1..L30` with unique `tn_adv_res_L1..L30`)
 *      - All 31 layers converge cleanly via `set_unique_variable` into single shared `tn_deck_api` (w/ ephemeral `tn_dk_u`),
 *        `tn_cash_api`, `tn_ref_api`, `tn_adv_err_msg`, and `tn_finish_msg`
 *      - Left-to-right `weight` ordering (3 > 2 > 1), guarded `'Xem Nhật Ký Trận Đấu'` LINK buttons (`^https://`),
 *        zero `1h`/`6h` duration labels, and strict `who_can_press` policies (`everyone` vs `user`).
 *   2. /updates (`buildUpdatesV22Command`):
 *      - Synced for Ver `2.2` (`GET /api/update`, `[Xác Nhận Đã Đọc & Nhận Quà v2.2]` -> `POST /api/update/ack`)
 *   3. Hotfix `patchInvAndLuyendanWhoCanPress(rawTree)`:
 *      - Safely sets `who_can_press: 'user'` on unlocked interactive buttons/menus in `/inv` and `/luyendan`
 *        during `--apply` without altering any node IDs, links, edges, or positions.
 *
 * Usage:
 *   node scripts/deploy_v2_2_wave5_botghost.mjs --dry-run
 *   node scripts/deploy_v2_2_wave5_botghost.mjs [--only=tournament|updates|hotfix] --apply
 */
import WebSocket from 'ws';
globalThis.WebSocket = WebSocket;

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';
import {
  GraphBuilder,
  GA_GROUP_ID,
  validateGraph,
  validateRegexSafety,
  attachUpdateAckBranch,
} from './ga_builder_lib.mjs';
import { em, emId } from '../src/config/emojiHelper.js';

const CDP_TIMEOUT_MS = 20000;
const CDP_SAVE_TIMEOUT_MS = 55000;
const CDP_LIST_URL = 'http://127.0.0.1:9222/json/list';
const BACKUP_REL_PATH = 'tmp/botghost_v2_2_wave5_pre_backup.json';

const BACKEND_BASE = 'https://api.thodong.com';
const CDN_BASE = 'https://cdn.thodong.com';
const PROFILE_GROUP_ID = '1782127263978';
export const AUTHOR_ONLY_MSG = `${em('ui_warn') || '[!]'} Chỉ người dùng lệnh mới được thao tác trên bảng này! Hãy tự gọi lệnh của bạn nhé.`;
export const ACK_BTN_V22_LABEL = 'Xác Nhận Đã Đọc & Nhận Quà v2.5';
export const ACK_BTN_V23_LABEL = ACK_BTN_V22_LABEL;
export const ACK_BTN_V24_LABEL = ACK_BTN_V22_LABEL;
export const ACK_BTN_V25_LABEL = ACK_BTN_V22_LABEL;

const CUSTOM_EMOJIS_RAW = JSON.parse(
  fs.readFileSync(new URL('../src/config/custom_emojis.json', import.meta.url), 'utf8'),
);
const R2_MANIFEST_RAW = JSON.parse(
  fs.readFileSync(new URL('../src/config/r2_manifest.json', import.meta.url), 'utf8'),
);

function cdnAsset(relPath) {
  const clean = String(relPath || '').replace(/^\/+/, '');
  const key = R2_MANIFEST_RAW[clean];
  return key ? `${CDN_BASE}/${key}` : `${CDN_BASE}/${clean}`;
}

export const TOURNAMENT_BANNER_URL = cdnAsset('assets/cdn_webp/banner_tournament_arena.webp');
export const TOURNAMENT_CREST_URL = cdnAsset('assets/cdn_webp/tourn_crest_emblem.webp');
export const TOURNAMENT_CHEST_URL = cdnAsset('assets/cdn_webp/tourn_grand_chest.webp');

function uidId(name, fallbackKey = 'su_sparkle') {
  return CUSTOM_EMOJIS_RAW[name]?.id || CUSTOM_EMOJIS_RAW[fallbackKey]?.id || emId(fallbackKey) || '';
}

const STYLE_ALIAS = {
  '1': 'PRIMARY',
  '2': 'SECONDARY',
  '3': 'SUCCESS',
  '4': 'DANGER',
  '5': 'LINK',
};

function apiAction(gb, id, resVar, method, url, rawBody = '', pos = { x: 0, y: 0 }) {
  return gb.act(id, 'api_action', {
    name: resVar,
    ephemeral: false,
    request_options: {
      method,
      url,
      headers: method === 'GET'
        ? [{ key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' }]
        : [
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
        failOnError: false,
      },
    },
    success_handles: false,
  }, pos);
}

function setUniqueVar(gb, id, reference, value, pos = { x: 0, y: 0 }) {
  return gb.act(id, 'set_unique_variable', {
    reference,
    value,
    success_handles: false,
  }, pos);
}

function embedMsg(
  gb,
  id,
  {
    title = '',
    description = '',
    color = '#f59e0b',
    imageUrl = '',
    thumbnailUrl = '',
    footer = '',
    editId = null,
    actionId = null,
    ephemeral = false,
  },
  pos = { x: 0, y: 0 },
) {
  const data = {
    messageType: 'basic',
    useComponentsV2: false,
    target: editId ? { editId } : { reply: true },
    success_handles: false,
    ephemeral,
    message: {
      content: '',
      embeds: [{
        title,
        description,
        color,
        url: '',
        thumbnail: { url: thumbnailUrl || '' },
        image: { url: imageUrl || '' },
        footer: { text: footer || '', icon_url: '' },
      }],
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

function btnCfg(
  label,
  style = 'PRIMARY',
  _customId = '',
  row = '1',
  weight = '1',
  showReplies = 'hide',
  whoCanPress = 'user',
  emojiKey = 'su_sparkle',
) {
  const eid = uidId(emojiKey);
  const rawStyle = String(style || 'PRIMARY').trim().toUpperCase();
  const resolvedStyle = STYLE_ALIAS[rawStyle] || rawStyle || 'PRIMARY';
  return {
    label,
    style: resolvedStyle,
    emoji: eid
      ? { id: eid, name: emojiKey, animated: Boolean(CUSTOM_EMOJIS_RAW[emojiKey]?.animated) }
      : undefined,
    emoji_id: eid || undefined,
    row: String(row),
    weight: String(weight),
    orderComponent: true,
    showReplies,
    ...(whoCanPress ? { who_can_press: whoCanPress } : {}),
    ...(whoCanPress === 'user' ? { who_can_press_message: AUTHOR_ONLY_MSG } : {}),
  };
}

function addSelectMenu(gb, id, parentMsgId, {
  placeholder,
  customVariableName,
  basic_options,
  row = '1',
  weight = '1',
  showReplies = 'hide',
  who_can_press = 'user',
  who_can_press_message = AUTHOR_ONLY_MSG,
}, { x = 0, y = 0 } = {}) {
  gb._addNode({
    id,
    type: 'advMessageSelectMenu',
    draggable: true,
    position: { x, y },
    width: 280,
    height: 90,
    data: {
      node_options: {},
      data: {
        type: 'adv_select_menu',
        menu_type: 'basic',
        placeholder: String(placeholder || 'Chọn thao tác...').slice(0, 140),
        multiselect: false,
        minOptions: '1',
        maxOptions: '1',
        basic_options: basic_options.map((opt) => ({
          label: String(opt.label).slice(0, 95),
          description: String(opt.description || '').slice(0, 95),
          emoji_id: opt.emoji_id ? String(opt.emoji_id) : '',
          value: String(opt.value).slice(0, 95),
        })),
        type_options: {},
        options: [],
        orderComponent: true,
        row: String(row),
        weight: String(weight),
        showReplies,
        ...(who_can_press ? { who_can_press, who_can_press_message } : {}),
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

function attachUpdateAckV22(gb, prefix, sourceNodeId, resVarName, opts = {}) {
  const whoCanPress = opts.who_can_press || 'user';
  const noBranchId = attachUpdateAckBranch(gb, prefix, sourceNodeId, resVarName, {
    ...opts,
    who_can_press: whoCanPress,
  });
  for (const n of gb.nodes) {
    if (n.id === `${prefix}_gate_btn` && n.data?.data) {
      n.data.data.label = ACK_BTN_V22_LABEL;
      n.data.data.who_can_press = whoCanPress;
      if (whoCanPress === 'user') {
        n.data.data.who_can_press_message = AUTHOR_ONLY_MSG;
      } else {
        delete n.data.data.who_can_press_message;
      }
    }
    if (n.id === `${prefix}_gate_done_msg` && n.data?.data?.message?.embeds?.[0]) {
      n.data.data.message.embeds[0].title = `${em('su_sparkle')} ĐÃ XÁC NHẬN CẬP NHẬT v2.5 (+4.000 LT + 15 TT)`;
    }
  }
  return noBranchId;
}

// ============================================================================
// 1. /tournament — Đấu Trường Roguelike Đội Hình Ảo 30 Ải (31-Layer Converging DAG)
// ============================================================================
export function buildTournamentV22Command() {
  const gb = new GraphBuilder();
  const root = gb.rootSlash(
    'tournament',
    'Đấu Trường Vạn Giới (/tournament) — Roguelike 30 Ải Solo & Party 1–3 người (trần 15.000 LT)',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  const attachLinkBtn = (btnId, parentMsgId, urlExpr, row = '2', weight = '1', pos = { x: 0, y: 0 }) => {
    const starEid = uidId('su_realm_star');
    gb.advBtn(btnId, parentMsgId, {
      label: 'Xem Nhật Ký Trận Đấu',
      style: 'LINK',
      URL: urlExpr,
      ...(starEid
        ? { emoji: { id: starEid, name: 'su_realm_star', animated: Boolean(CUSTOM_EMOJIS_RAW.su_realm_star?.animated) }, emoji_id: starEid }
        : {}),
      row: String(row),
      weight: String(weight),
      orderComponent: true,
    }, pos);
    const linkNode = gb.nodes.find((n) => n.id === btnId);
    if (linkNode?.data?.data) {
      delete linkNode.data.data.showReplies;
      delete linkNode.data.data.who_can_press;
      delete linkNode.data.data.who_can_press_message;
    }
    return btnId;
  };

  // --- Shared Terminals & Converging Action Clusters ---
  // 1. Shared Advance Error Message (converged via set_unique_variable from L1..L30)
  const advErrMsg = embedMsg(gb, 'tn_adv_err_msg', {
    title: '{tn_adv_err_title}',
    description: '{tn_adv_err_desc}',
    color: '#ef4444',
    ephemeral: true,
  }, { x: 1800, y: 1800 });

  // 2. Shared Finish Flow (converged via set_unique_variable from L1..L30)
  const finishWeblogCond = gb.cmp(
    'tn_finish_weblog_cond',
    '{tn_fin_weblog}',
    '^https://',
    'matches_pattern',
    { ignoreCase: true },
    { x: 2400, y: 1800 },
  );
  const finishMsg = embedMsg(gb, 'tn_finish_msg', {
    title: '{tn_fin_title}',
    description: '{tn_fin_desc}',
    thumbnailUrl: TOURNAMENT_CHEST_URL,
    imageUrl: '{tn_fin_img}',
    color: '#eab308',
    ephemeral: false,
  }, { x: 2240, y: 2000 });
  gb.link(finishWeblogCond.yes, finishMsg);
  attachLinkBtn('tn_btn_finish_weblog', finishMsg, '{tn_fin_weblog}', '1', '1', { x: 2240, y: 2160 });

  const finishNologMsg = embedMsg(gb, 'tn_finish_nolog_msg', {
    title: '{tn_fin_title}',
    description: '{tn_fin_desc}',
    thumbnailUrl: TOURNAMENT_CHEST_URL,
    imageUrl: '{tn_fin_img}',
    color: '#eab308',
    ephemeral: false,
  }, { x: 2560, y: 2000 });
  gb.link(finishWeblogCond.no, finishNologMsg);

  // 3. Shared Deck Cluster (POST /api/tournament/deck + Ephemeral tn_dk_u + Picks + Reroll)
  const deckApi = apiAction(
    gb,
    'tn_deck_api',
    'tn_deck_res',
    'POST',
    `${BACKEND_BASE}/api/tournament/deck`,
    JSON.stringify({
      userId: '{user_id}',
      username: '{user_displayName}',
    }),
    { x: -1600, y: 1200 },
  );
  const deckGateOk = attachUpdateAckV22(gb, 'tn_dk_u', deckApi, 'tn_deck_res', {
    ephemeral: true,
    who_can_press: 'everyone',
    x: -1600,
    y: 1380,
  });
  const cDeckOk = gb.cmp('tn_deck_ok', '{tn_deck_res.response.success}', 'true', 'equal_to', { ignoreCase: true }, { x: -1600, y: 1580 });
  gb.link(deckGateOk, cDeckOk.condId);

  const deckEphMsg = embedMsg(gb, 'tn_deck_eph_msg', {
    title: '{tn_deck_res.response.title}',
    description: '{tn_deck_res.response.description}',
    imageUrl: '{tn_deck_res.response.image_url}',
    color: '#8b5cf6',
    ephemeral: true,
  }, { x: -1800, y: 1760 });
  gb.link(cDeckOk.yes, deckEphMsg);

  const deckErrMsg = embedMsg(gb, 'tn_deck_err_msg', {
    title: '{tn_deck_res.response.title}',
    description: '{tn_deck_res.response.description}',
    color: '#ef4444',
    ephemeral: true,
  }, { x: -1360, y: 1760 });
  gb.link(cDeckOk.no, deckErrMsg);

  // Higher weight = further LEFT in BotGhost sort (`Chọn #1` = 3 > `Chọn #2` = 2 > `Chọn #3` = 1)
  const PICK_CARDS = [
    { slot: 0, num: 1, weight: '3', label: 'Chọn #1', emoji: 'tourn_card_weapon', dx: -260 },
    { slot: 1, num: 2, weight: '2', label: 'Chọn #2', emoji: 'tourn_card_blessing', dx: 0 },
    { slot: 2, num: 3, weight: '1', label: 'Chọn #3', emoji: 'tourn_card_ascension', dx: 260 },
  ];

  const pickApis = [];
  for (const pc of PICK_CARDS) {
    const bx = -1800 + pc.dx;
    const bPick = gb.advBtn(
      `tn_dk_b_p${pc.num}`,
      deckEphMsg,
      btnCfg(pc.label, 'PRIMARY', '', '1', pc.weight, 'hide', 'everyone', pc.emoji),
      { x: bx, y: 1940 },
    );
    const aPick = apiAction(
      gb,
      `tn_dk_api_p${pc.num}`,
      `tn_dk_res_p${pc.num}`,
      'POST',
      `${BACKEND_BASE}/api/tournament/pick`,
      JSON.stringify({
        userId: '{user_id}',
        username: '{user_displayName}',
        choiceIndex: pc.slot,
        cardIndex: pc.slot,
        pickIndex: pc.slot,
        slot: pc.num,
      }),
      { x: bx, y: 2100 },
    );
    const cPickOk = gb.cmp(`cmp_ok_tn_dk_msg_p${pc.num}`, `{tn_dk_res_p${pc.num}.response.success}`, 'true', 'equal_to', { ignoreCase: true }, { x: bx, y: 2260 });
    const mPickOk = embedMsg(gb, `tn_dk_msg_p${pc.num}`, {
      title: `{tn_dk_res_p${pc.num}.response.title}`,
      description: `{tn_dk_res_p${pc.num}.response.description}`,
      imageUrl: `{tn_dk_res_p${pc.num}.response.image_url}`,
      color: '#10b981',
      ephemeral: true,
    }, { x: bx - 90, y: 2440 });
    const mPickErr = embedMsg(gb, `tn_dk_msg_p${pc.num}_err_br`, {
      title: `{tn_dk_res_p${pc.num}.response.title}`,
      description: `{tn_dk_res_p${pc.num}.response.description}`,
      color: '#ef4444',
      ephemeral: true,
    }, { x: bx + 90, y: 2440 });
    gb.chain([bPick, aPick, cPickOk.condId]);
    gb.link(cPickOk.yes, mPickOk);
    gb.link(cPickOk.no, mPickErr);
    pickApis[pc.num] = aPick;
  }

  // Reroll Button on Deck -> POST /api/tournament/reroll -> Reroll Deck -> shared pick APIs
  const bReroll = gb.advBtn(
    'tn_btn_reroll',
    deckEphMsg,
    btnCfg('Đổi Lại Thẻ (1/Chương)', 'SECONDARY', '', '2', '1', 'hide', 'everyone', 'su_gacha_dice'),
    { x: -1200, y: 1940 },
  );
  const rerollApi = apiAction(
    gb,
    'tn_reroll_api',
    'tn_reroll_res',
    'POST',
    `${BACKEND_BASE}/api/tournament/reroll`,
    JSON.stringify({
      userId: '{user_id}',
      username: '{user_displayName}',
    }),
    { x: -1200, y: 2100 },
  );
  const cRerollOk = gb.cmp('tn_reroll_ok', '{tn_reroll_res.response.success}', 'true', 'equal_to', { ignoreCase: true }, { x: -1200, y: 2260 });
  gb.chain([bReroll, rerollApi, cRerollOk.condId]);

  const rerollDeckMsg = embedMsg(gb, 'tn_reroll_deck_msg', {
    title: '{tn_reroll_res.response.title}',
    description: '{tn_reroll_res.response.description}',
    imageUrl: '{tn_reroll_res.response.image_url}',
    color: '#a855f7',
    ephemeral: true,
  }, { x: -1340, y: 2440 });
  gb.link(cRerollOk.yes, rerollDeckMsg);

  for (const pc of PICK_CARDS) {
    const bRrPick = gb.advBtn(
      `tn_rr_b_p${pc.num}`,
      rerollDeckMsg,
      btnCfg(pc.label, 'PRIMARY', '', '1', pc.weight, 'hide', 'everyone', pc.emoji),
      { x: -1340 + pc.dx, y: 2600 },
    );
    gb.link(bRrPick, pickApis[pc.num]);
  }

  const rerollErrMsg = embedMsg(gb, 'tn_reroll_err_msg', {
    title: '{tn_reroll_res.response.title}',
    description: '{tn_reroll_res.response.description}',
    color: '#ef4444',
    ephemeral: true,
  }, { x: -1020, y: 2440 });
  gb.link(cRerollOk.no, rerollErrMsg);

  // 4. Shared Cashout Cluster (POST /api/tournament/cashout)
  const cashApi = apiAction(
    gb,
    'tn_cash_api',
    'tn_cash_res',
    'POST',
    `${BACKEND_BASE}/api/tournament/cashout`,
    JSON.stringify({
      userId: '{user_id}',
      username: '{user_displayName}',
    }),
    { x: -640, y: 1200 },
  );
  const cCashOk = gb.cmp('tn_cash_ok', '{tn_cash_res.response.success}', 'true', 'equal_to', { ignoreCase: true }, { x: -640, y: 1380 });
  gb.link(cashApi, cCashOk.condId);

  const cashSumMsg = embedMsg(gb, 'tn_cash_sum_msg', {
    title: '{tn_cash_res.response.title}',
    description: '{tn_cash_res.response.description}',
    thumbnailUrl: TOURNAMENT_CHEST_URL,
    imageUrl: '{tn_cash_res.response.image_url}',
    color: '#eab308',
    ephemeral: false,
  }, { x: -780, y: 1560 });
  gb.link(cCashOk.yes, cashSumMsg);

  const cashErrMsg = embedMsg(gb, 'tn_cash_err_msg', {
    title: '{tn_cash_res.response.title}',
    description: '{tn_cash_res.response.description}',
    color: '#ef4444',
    ephemeral: true,
  }, { x: -500, y: 1560 });
  gb.link(cCashOk.no, cashErrMsg);

  // 5. Shared Refresh Hub Cluster (GET /api/tournament/hub/{user_id}?username=...&avatar=...)
  const refApi = apiAction(
    gb,
    'tn_ref_api',
    'tn_ref_res',
    'GET',
    `${BACKEND_BASE}/api/tournament/hub/{user_id}?username={encode_text[{user_displayName}]}&avatar={encode_text[{user_icon}]}`,
    '',
    { x: -180, y: 1200 },
  );
  const cRefOk = gb.cmp('cmp_ok_tn_ref_msg', '{tn_ref_res.response.success}', 'true', 'equal_to', { ignoreCase: true }, { x: -180, y: 1380 });
  gb.link(refApi, cRefOk.condId);

  const refMsg = embedMsg(gb, 'tn_ref_msg', {
    title: '{tn_ref_res.response.title}',
    description: '{tn_ref_res.response.description}',
    thumbnailUrl: TOURNAMENT_CREST_URL,
    imageUrl: '{tn_ref_res.response.image_url}',
    color: '#f59e0b',
    ephemeral: true,
  }, { x: -300, y: 1560 });
  gb.link(cRefOk.yes, refMsg);

  const refErrMsg = embedMsg(gb, 'tn_ref_err_msg', {
    title: '{tn_ref_res.response.title}',
    description: '{tn_ref_res.response.description}',
    thumbnailUrl: TOURNAMENT_CREST_URL,
    color: '#ef4444',
    ephemeral: true,
  }, { x: -40, y: 1560 });
  gb.link(cRefOk.no, refErrMsg);

  // 6. Shared No-Log Fallback Message (clean fallback when web_log_url is empty; NO LINK button & NO cycle!)
  const stageNologMsg = embedMsg(gb, 'tn_stage_nolog_msg', {
    title: `${em('tourn_crest_emblem', em('su_arena'))} SẢNH ĐẤU TRƯỜNG VẠN GIỚI — ĐÃ LƯU TIẾN TRÌNH`,
    description: '• Kết quả trận đấu đã được lưu an toàn!\n• Hãy bấm **Làm Mới Sảnh**, **Bốc 3 Thẻ Cơ Duyên**, **Dừng Giải Chốt Quà** hoặc gõ lại `/tournament` để tiếp tục ải kế tiếp.',
    thumbnailUrl: TOURNAMENT_CREST_URL,
    imageUrl: TOURNAMENT_BANNER_URL,
    color: '#0ea5e9',
    ephemeral: false,
  }, { x: 1800, y: 1400 });
  const nologBtnDeck = gb.advBtn('tn_nolog_btn_deck', stageNologMsg, btnCfg('Bốc 3 Thẻ Cơ Duyên', 'SUCCESS', '', '1', '3', 'hide', 'everyone', 'tourn_card_blessing'), { x: 1620, y: 1560 });
  const nologBtnCash = gb.advBtn('tn_nolog_btn_cash', stageNologMsg, btnCfg('Dừng Giải Chốt Quà', 'DANGER', '', '1', '1', 'hide', 'user', 'tourn_grand_chest'), { x: 1800, y: 1560 });
  const nologBtnRef = gb.advBtn('tn_nolog_btn_ref', stageNologMsg, btnCfg('Làm Mới Sảnh', 'SECONDARY', '', '2', '2', 'hide', 'everyone', 'su_sparkle'), { x: 1980, y: 1560 });
  gb.link(nologBtnDeck, deckApi);
  gb.link(nologBtnCash, cashApi);
  gb.link(nologBtnRef, refApi);

  // Helper: attach standard Stage Row 1 (weights 3 > 2 > 1) & Row 2 (Làm Mới 2 > LINK 1)
  const attachStageButtons = (parentMsgId, prefix, nextAdvApiId, weblogUrlExpr = null, baseX = 0, baseY = 0) => {
    const bDeck = gb.advBtn(
      `${prefix}_btn_deck`,
      parentMsgId,
      btnCfg('Bốc 3 Thẻ Cơ Duyên', 'SUCCESS', '', '1', '3', 'hide', 'everyone', 'tourn_card_blessing'),
      { x: baseX - 240, y: baseY },
    );
    const bAdv = gb.advBtn(
      `${prefix}_btn_adv`,
      parentMsgId,
      btnCfg('Sang Ải Tiếp', 'PRIMARY', '', '1', '2', 'hide', 'user', 'su_crossed_swords'),
      { x: baseX - 80, y: baseY },
    );
    const bCash = gb.advBtn(
      `${prefix}_btn_cash`,
      parentMsgId,
      btnCfg('Dừng Giải Chốt Quà', 'DANGER', '', '1', '1', 'hide', 'user', 'tourn_grand_chest'),
      { x: baseX + 80, y: baseY },
    );
    const bRef = gb.advBtn(
      `${prefix}_btn_ref`,
      parentMsgId,
      btnCfg('Làm Mới Sảnh', 'SECONDARY', '', '2', '2', 'hide', 'everyone', 'su_sparkle'),
      { x: baseX + 240, y: baseY },
    );
    gb.link(bDeck, deckApi);
    gb.link(bAdv, nextAdvApiId);
    gb.link(bCash, cashApi);
    gb.link(bRef, refApi);
    if (weblogUrlExpr) {
      attachLinkBtn(`${prefix}_btn_weblog`, parentMsgId, weblogUrlExpr, '2', '1', { x: baseX + 400, y: baseY });
    }
  };

  // --- Pre-create all 30 Advance API Nodes (`tn_adv_api_L1..L30`) ---
  const advApiNodes = [];
  for (let k = 1; k <= 30; k += 1) {
    const xCol = 400 + (k - 1) * 440;
    advApiNodes[k] = apiAction(
      gb,
      `tn_adv_api_L${k}`,
      `tn_adv_res_L${k}`,
      'POST',
      `${BACKEND_BASE}/api/tournament/advance`,
      JSON.stringify({
        userId: '{user_id}',
        username: '{user_displayName}',
        avatarUrl: '{user_icon}',
      }),
      { x: xCol, y: 1200 },
    );
  }

  // --- Wire 30 Advance Layers (`L1..L30`) ---
  for (let k = 1; k <= 30; k += 1) {
    const xCol = 400 + (k - 1) * 440;
    const resVar = `tn_adv_res_L${k}`;
    const cAdvOk = gb.cmp(`tn_adv_ok_L${k}`, `{${resVar}.response.success}`, 'true', 'equal_to', { ignoreCase: true }, { x: xCol, y: 1360 });
    gb.link(advApiNodes[k], cAdvOk.condId);

    // Advance Error -> set_unique_variable -> shared tn_adv_err_msg
    const svErrTitle = setUniqueVar(gb, `tn_sv_err_title_L${k}`, 'tn_adv_err_title', `{${resVar}.response.title}`, { x: xCol + 140, y: 1520 });
    const svErrDesc = setUniqueVar(gb, `tn_sv_err_desc_L${k}`, 'tn_adv_err_desc', `{${resVar}.response.description}`, { x: xCol + 140, y: 1640 });
    gb.chain([cAdvOk.no, svErrTitle, svErrDesc, advErrMsg]);

    // Finish Set-Unique-Variable Chain (shared for L1..L29 wipes and L30 completion)
    const svFinTitle = setUniqueVar(gb, `tn_sv_fin_title_L${k}`, 'tn_fin_title', `{${resVar}.response.title}`, { x: xCol - 140, y: 1700 });
    const svFinDesc = setUniqueVar(gb, `tn_sv_fin_desc_L${k}`, 'tn_fin_desc', `{${resVar}.response.description}`, { x: xCol - 140, y: 1800 });
    const svFinImg = setUniqueVar(gb, `tn_sv_fin_img_L${k}`, 'tn_fin_img', `{${resVar}.response.image_url}`, { x: xCol - 140, y: 1900 });
    const svFinLog = setUniqueVar(gb, `tn_sv_fin_weblog_L${k}`, 'tn_fin_weblog', `{${resVar}.response.web_log_url}`, { x: xCol - 140, y: 2000 });
    gb.chain([svFinTitle, svFinDesc, svFinImg, svFinLog, finishWeblogCond.condId]);

    if (k === 30) {
      gb.link(cAdvOk.yes, svFinTitle);
      continue;
    }

    const cFinish = gb.cmp(`tn_adv_fin_L${k}`, `{${resVar}.response.run_finished}`, 'true', 'equal_to', { ignoreCase: true }, { x: xCol, y: 1540 });
    gb.link(cAdvOk.yes, cFinish.condId);
    gb.link(cFinish.yes, svFinTitle);

    const cWebLog = gb.cmp(`tn_adv_log_L${k}`, `{${resVar}.response.web_log_url}`, '^https://', 'matches_pattern', { ignoreCase: true }, { x: xCol, y: 1740 });
    gb.link(cFinish.no, cWebLog.condId);

    const stgMsg = embedMsg(gb, `tn_stage_msg_L${k}`, {
      title: `{${resVar}.response.title}`,
      description: `{${resVar}.response.description}`,
      thumbnailUrl: TOURNAMENT_CREST_URL,
      imageUrl: `{${resVar}.response.image_url}`,
      color: '#0ea5e9',
      ephemeral: false,
    }, { x: xCol, y: 1960 });
    gb.link(cWebLog.yes, stgMsg);
    gb.link(cWebLog.no, stageNologMsg);

    attachStageButtons(stgMsg, `tn_L${k}`, advApiNodes[k + 1], `{${resVar}.response.web_log_url}`, xCol, 2140);
  }

  // --- Root -> Hub API -> Update Gate -> Hub OK -> Separated Idle vs Active Hub ---
  const hubApi = apiAction(
    gb,
    'tn_hub_api',
    'tn_hub_res',
    'GET',
    `${BACKEND_BASE}/api/tournament/hub/{user_id}?username={encode_text[{user_displayName}]}&avatar={encode_text[{user_icon}]}`,
    '',
    { x: 0, y: 180 },
  );
  gb.link(root, hubApi);

  const hubGateOk = attachUpdateAckV22(gb, 'tn_u', hubApi, 'tn_hub_res', { x: 0, y: 340 });

  const cHubOk = gb.cmp('cmp_ok_tn_hub_msg', '{tn_hub_res.response.success}', 'true', 'equal_to', { ignoreCase: true }, { x: 0, y: 520 });
  gb.link(hubGateOk, cHubOk.condId);

  const hubErrMsg = embedMsg(gb, 'tn_hub_err_msg', {
    title: '{tn_hub_res.response.title}',
    description: '{tn_hub_res.response.description}',
    thumbnailUrl: TOURNAMENT_CREST_URL,
    color: '#ef4444',
    ephemeral: false,
  }, { x: 360, y: 680 });
  gb.link(cHubOk.no, hubErrMsg);

  const cHubActive = gb.cmp('tn_hub_active_cond', '{tn_hub_res.response.has_active_run}', 'true', 'equal_to', { ignoreCase: true }, { x: -240, y: 680 });
  gb.link(cHubOk.yes, cHubActive.condId);

  // Branch A: Idle Hub (NO active run -> ONLY [Khai Mở Giải Đấu (Solo / Party)])
  const hubIdleMsg = embedMsg(gb, 'tn_hub_idle_msg', {
    title: '{tn_hub_res.response.title}',
    description: '{tn_hub_res.response.description}',
    color: '#f59e0b',
    thumbnailUrl: TOURNAMENT_CREST_URL,
    imageUrl: '{tn_hub_res.response.image_url}',
    ephemeral: false,
  }, { x: -660, y: 840 });
  gb.link(cHubActive.no, hubIdleMsg);

  const bStart = gb.advBtn(
    'tn_btn_start',
    hubIdleMsg,
    btnCfg('Khai Mở Giải Đấu (Solo / Party)', 'PRIMARY', '', '1', '1', 'hide', 'user', 'tourn_crest_emblem'),
    { x: -660, y: 980 },
  );
  const startApi = apiAction(
    gb,
    'tn_start_api',
    'tn_start_res',
    'POST',
    `${BACKEND_BASE}/api/tournament/start`,
    JSON.stringify({
      userId: '{user_id}',
      username: '{user_displayName}',
      avatarUrl: '{user_icon}',
    }),
    { x: -660, y: 1120 },
  );
  const cStartOk = gb.cmp('tn_start_ok', '{tn_start_res.response.success}', 'true', 'equal_to', { ignoreCase: true }, { x: -660, y: 1260 });
  gb.chain([bStart, startApi, cStartOk.condId]);

  // L0 (`tn_start_msg`): newly opened run -> stage buttons converge to shared clusters + `tn_adv_api_L1`
  const startMsg = embedMsg(gb, 'tn_start_msg', {
    title: '{tn_start_res.response.title}',
    description: '{tn_start_res.response.description}',
    color: '#10b981',
    thumbnailUrl: TOURNAMENT_CREST_URL,
    imageUrl: '{tn_start_res.response.image_url}',
    ephemeral: false,
  }, { x: -860, y: 1440 });
  gb.link(cStartOk.yes, startMsg);
  attachStageButtons(startMsg, 'tn_L0', advApiNodes[1], null, -860, 1600);

  const startErrMsg = embedMsg(gb, 'tn_start_err_msg', {
    title: '{tn_start_res.response.title}',
    description: '{tn_start_res.response.description}',
    color: '#ef4444',
    ephemeral: true,
  }, { x: -460, y: 1440 });
  gb.link(cStartOk.no, startErrMsg);

  // Branch B: Active Hub (`has_active_run === true` -> 4 combat/deck buttons, NO Khai Mở, NO tn_btn_wiki, NO LINK)
  const hubActiveMsg = embedMsg(gb, 'tn_hub_active_msg', {
    title: '{tn_hub_res.response.title}',
    description: '{tn_hub_res.response.description}',
    color: '#f59e0b',
    thumbnailUrl: TOURNAMENT_CREST_URL,
    imageUrl: '{tn_hub_res.response.image_url}',
    ephemeral: false,
  }, { x: 180, y: 840 });
  gb.link(cHubActive.yes, hubActiveMsg);

  const bHubDeck = gb.advBtn(
    'tn_btn_deck',
    hubActiveMsg,
    btnCfg('Bốc 3 Thẻ Cơ Duyên', 'SUCCESS', '', '1', '3', 'hide', 'everyone', 'tourn_card_blessing'),
    { x: -20, y: 980 },
  );
  const bHubAdv = gb.advBtn(
    'tn_btn_advance',
    hubActiveMsg,
    btnCfg('Sang Ải Tiếp', 'PRIMARY', '', '1', '2', 'hide', 'user', 'su_crossed_swords'),
    { x: 140, y: 980 },
  );
  const bHubCash = gb.advBtn(
    'tn_btn_cashout',
    hubActiveMsg,
    btnCfg('Dừng Giải Chốt Quà', 'DANGER', '', '1', '1', 'hide', 'user', 'tourn_grand_chest'),
    { x: 300, y: 980 },
  );
  const bHubRef = gb.advBtn(
    'tn_btn_refresh',
    hubActiveMsg,
    btnCfg('Làm Mới Sảnh', 'SECONDARY', '', '2', '2', 'hide', 'everyone', 'su_sparkle'),
    { x: 460, y: 980 },
  );
  gb.link(bHubDeck, deckApi);
  gb.link(bHubAdv, advApiNodes[1]);
  gb.link(bHubCash, cashApi);
  gb.link(bHubRef, refApi);

  return {
    name: 'tournament',
    kind: 'slash',
    groupId: PROFILE_GROUP_ID,
    enabled: true,
    elements: gb.elements(),
  };
}

function multiModalAct(gb, id, modalId, title, fields, pos = { x: 0, y: 0 }) {
  return gb.act(id, 'modal', {
    modal_id: modalId,
    modal_settings: {
      title: String(title).slice(0, 45),
      components: fields.map((f) => ({
        label: String(f.label).slice(0, 45),
        variable: f.variable,
        maxLength: String(f.maxLength || '64'),
        minLength: String(f.minLength || '0'),
        placeholder: String(f.placeholder || '').slice(0, 100),
        required: Boolean(f.required),
        inputStyle: 'SHORT',
        defaultValue: String(f.defaultValue ?? ''),
        hidden: '',
      })),
    },
    ephemeral: false,
    validated: true,
    linked: true,
  }, pos);
}

// ============================================================================
// 2. /updates — Synced for Ver 2.5 (`GET /api/update` & `POST /api/update/ack`)
// ============================================================================
export function buildUpdatesV22Command() {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'updates',
    'Xem bản cập nhật mới nhất (v2.5 — 10 Pet Mới, 123 Trấn R1-R5 & Pháp Tướng • +4.000 LT + 15 TT)',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  const updsApi = apiAction(gb, 'upds_api', 'upds_res', 'GET', `${BACKEND_BASE}/api/update?page=1`, '', { x: 0, y: 180 });
  gb.link('root', updsApi);

  const mainMsg = embedMsg(gb, 'upds_msg_0', {
    title: '{upds_res.response.title}',
    description: '{upds_res.response.description}',
    color: '#f59e0b',
    actionId: 'upds_msg_0',
  }, { x: 0, y: 360 });
  gb.link(updsApi, mainMsg);

  // Row 1: [Xác Nhận Đã Đọc & Nhận Quà v2.5] + [Trang 1/3] + [Trang 2/3] + [Trang 3/3] + [Mở Web Wiki SuMi]
  const bClaim = gb.advBtn(
    'btn_upds_claim_1',
    mainMsg,
    btnCfg(ACK_BTN_V25_LABEL, 'SUCCESS', '', '1', '1', 'show', 'user', 'su_linhthach'),
    { x: -600, y: 560 },
  );
  const claimApi = apiAction(
    gb,
    'upds_claim_api',
    'upds_claim_res',
    'POST',
    `${BACKEND_BASE}/api/update/ack`,
    JSON.stringify({
      userId: '{user_id}',
      username: '{user_displayName}',
      avatarUrl: '{user_icon}',
    }),
    { x: -600, y: 720 },
  );
  const claimMsg = embedMsg(gb, 'upds_claim_msg', {
    title: `${em('su_level_up')} QUÀ CẬP NHẬT v2.5`,
    description: '{upds_claim_res.response.message}',
    color: '#10b981',
  }, { x: -600, y: 880 });
  gb.chain([bClaim, claimApi, claimMsg]);

  const bP1 = gb.advBtn(
    'btn_upds_p1',
    mainMsg,
    btnCfg('Trang 1/3', 'SECONDARY', '', '1', '2', 'hide', 'user', 'bait_huyet_long'),
    { x: -300, y: 560 },
  );
  const p1Api = apiAction(gb, 'upds_p1_api', 'upds_p1_res', 'GET', `${BACKEND_BASE}/api/update?version=2.5&page=1`, '', { x: -300, y: 720 });
  const p1Msg = embedMsg(gb, 'upds_p1_msg', {
    title: '{upds_p1_res.response.title}',
    description: '{upds_p1_res.response.description}',
    color: '#f59e0b',
    editId: 'upds_msg_0',
  }, { x: -300, y: 880 });
  gb.chain([bP1, p1Api, p1Msg]);

  const bP2 = gb.advBtn(
    'btn_upds_p2',
    mainMsg,
    btnCfg('Trang 2/3', 'SECONDARY', '', '1', '3', 'hide', 'user', 'cuu_vi_hong_ho_hn'),
    { x: 0, y: 560 },
  );
  const p2Api = apiAction(gb, 'upds_p2_api', 'upds_p2_res', 'GET', `${BACKEND_BASE}/api/update?version=2.5&page=2`, '', { x: 0, y: 720 });
  const p2Msg = embedMsg(gb, 'upds_p2_msg', {
    title: '{upds_p2_res.response.title}',
    description: '{upds_p2_res.response.description}',
    color: '#f59e0b',
    editId: 'upds_msg_0',
  }, { x: 0, y: 880 });
  gb.chain([bP2, p2Api, p2Msg]);

  const bP3 = gb.advBtn(
    'btn_upds_p3',
    mainMsg,
    btnCfg('Trang 3/3', 'SECONDARY', '', '1', '4', 'hide', 'user', 'su_realm_star'),
    { x: 300, y: 560 },
  );
  const p3Api = apiAction(gb, 'upds_p3_api', 'upds_p3_res', 'GET', `${BACKEND_BASE}/api/update?version=2.5&page=3`, '', { x: 300, y: 720 });
  const p3Msg = embedMsg(gb, 'upds_p3_msg', {
    title: '{upds_p3_res.response.title}',
    description: '{upds_p3_res.response.description}',
    color: '#f59e0b',
    editId: 'upds_msg_0',
  }, { x: 300, y: 880 });
  gb.chain([bP3, p3Api, p3Msg]);

  const wikiEmoji = uidId('su_wiki_scroll');
  const attachWikiLink = (parentId, btnId, row, weight, x, y) => {
    gb.advBtn(btnId, parentId, {
      label: 'Mở Web Wiki SuMi',
      style: 'LINK',
      URL: 'https://wiki.thodong.com/',
      ...(wikiEmoji
        ? { emoji: { id: wikiEmoji, name: 'su_wiki_scroll', animated: Boolean(CUSTOM_EMOJIS_RAW.su_wiki_scroll?.animated) }, emoji_id: wikiEmoji }
        : {}),
      row: String(row),
      weight: String(weight),
      orderComponent: true,
    }, { x, y });
    const linkNode = gb.nodes.find((n) => n.id === btnId);
    if (linkNode?.data?.data) {
      delete linkNode.data.data.showReplies;
    }
  };
  attachWikiLink(mainMsg, 'upds_btn_wiki_0', '1', '5', 600, 560);

  // Row 2: Version History Select Menu (v2.5 .. v1.1 — 19 versions)
  const verOpts = [
    { label: 'Phiên bản v2.5 (Mới nhất • +4.000 LT + 15 TT)', description: '10 Pet Mới, 123 Trấn Cứu Cực R1-R5, Pháp Tướng Thái Sơ, 25 Ngọc CT & +4 Thẻ Reset', emoji_id: uidId('cuu_vi_hong_ho_hn', 'su_sparkle'), value: '2.5' },
    { label: 'Phiên bản v2.4 (+2.000 LT)', description: '65 Role Quyền Năng + 65 Icon, Buff Farm/Quán/Exp, 5 Chí Tôn & Đổi Ngày 2:1', emoji_id: uidId('role_icon_01_hong_mong_chi_ton', 'su_sparkle'), value: '2.4' },
    { label: 'Phiên bản v2.3 (+2.000 LT + 3 Cám)', description: 'Linh Ngư Trì 8 Ô, 3 Thẻ Reset, AI Mention 3 Tầng, /tournament 30/30 Card & Wiki', emoji_id: uidId('fish_feed_basic', 'su_sparkle'), value: '2.3' },
    { label: 'Phiên bản v2.2 (+1.500 LT)', description: 'Giải Đấu /tournament 30 Ải, /cauca 40 Cá, Tháp F1000, Tam Thú F300 & Wiki /me', emoji_id: uidId('tourn_crest_emblem', 'su_sparkle'), value: '2.2' },
    { label: 'Phiên bản v2.1 (+1.500 LT)', description: '/tienhoa & /quanli Việt hóa, Bảo Dưỡng Quán, /testbuild, /autoroll & Wiki', emoji_id: uidId('evo_crystal', 'su_sparkle'), value: '2.1' },
    { label: 'Phiên bản v2.0 (Đại Cập Nhật)', description: 'Khai Nguyên Hồn Nguyên, Phố Thương Mại /quanli 12 Quán & Vũ Khí Chân Thần', emoji_id: uidId('su_realm_star', 'su_sparkle'), value: '2.0' },
    { label: 'Phiên bản v1.9 (+1.500 LT)', description: 'Cá Cược /bet, Bí Cảnh /dungeon 12 Tầng, /use, /autofarm & Tay Hắc Ám', emoji_id: uidId('dungeon_portal', 'su_sparkle'), value: '1.9' },
    { label: 'Phiên bản v1.8 (+1.500 LT)', description: 'Thiện Cảm /pet + AI Chat, Tự Thu Farm, 41 Viền Chân Thần & /upgrade', emoji_id: uidId('pet_act_hug', 'su_sparkle'), value: '1.8' },
    { label: 'Phiên bản v1.7.1 (+800 LT)', description: '/linhmach 4 mỏ SS..SSS+, /daily x2, /thuongtra & /thaplinhhuong', emoji_id: uidId('tea_ceremony_pot', 'su_sparkle'), value: '1.7.1' },
    { label: 'Phiên bản v1.7 (Đại Cập Nhật)', description: 'Tiến Hóa Chân Thần (/tienhoa), +260 món & /shop_dacbiet Chủ Nhật', emoji_id: uidId('su_tier_toithuong', 'su_sparkle'), value: '1.7' },
    { label: 'Phiên bản v1.6.1 (+1.500 LT)', description: 'Lò Luyện Đan /luyendan 6 mẻ/ngày, /farm 8 ô & /inv 3 Loadouts', emoji_id: uidId('su_el_hoa', 'su_sparkle'), value: '1.6.1' },
    { label: 'Phiên bản v1.6 (+1.000 LT)', description: 'Đổ Thạch (/dothach), Gieo Quẻ (/gieoque), Luck Potion & /nhiemvu', emoji_id: uidId('su_sparkle'), value: '1.6' },
    { label: 'Phiên bản v1.5.2 (+500 LT)', description: 'Chuẩn hóa thuật ngữ chiến đấu, /wiki Linh Vực & /farm DM', emoji_id: uidId('su_wiki_scroll'), value: '1.5.2' },
    { label: 'Phiên bản v1.5 (Big Update)', description: 'Cân bằng PvE, +550% Pet, Khắc Ấn D->S, Buff SET & Pity 350', emoji_id: uidId('su_sparkle'), value: '1.5' },
    { label: 'Phiên bản v1.4.7 (+800 LT)', description: '/autosell, Tháp 500 tầng, Web Battle Logs & cân bằng', emoji_id: uidId('su_gacha_dice'), value: '1.4.7' },
    { label: 'Phiên bản v1.4 (+800 LT)', description: 'Đạo Áp, Shop Ngày, Chiếm Đoạt Linh Mạch & /explorer 12 Map', emoji_id: uidId('su_crossed_swords'), value: '1.4' },
    { label: 'Phiên bản v1.3 (+800 LT)', description: 'Linh Vực, 50 Pet, 100 Pháp Bảo, Nông Trại /farm & /exchange', emoji_id: uidId('su_thunder_hax'), value: '1.3' },
    { label: 'Phiên bản v1.2 (+800 LT)', description: 'Khắc Ấn D->S, 6 Việc Làm /job, Tháp Thí Luyện & Túi Đồ /inv', emoji_id: uidId('su_enchant_anvil'), value: '1.2' },
    { label: 'Phiên bản v1.1 (+800 LT)', description: 'Kích hoạt HAX Engine, PvE Tự Do, /info, /phapbao & /linhthu', emoji_id: uidId('su_wiki_scroll'), value: '1.1' },
  ];

  const histSel = addSelectMenu(gb, 'sel_upds_ver', mainMsg, {
    placeholder: 'Xem lại lịch sử các phiên bản (v2.5 .. v1.1)...',
    customVariableName: 'sel_upds_ver',
    basic_options: verOpts,
    row: '2',
    weight: '1',
    showReplies: 'hide',
    who_can_press: 'user',
  }, { x: 740, y: 560 });

  const histApi = apiAction(gb, 'upds_hist_api', 'upds_hres', 'GET', `${BACKEND_BASE}/api/update?version={sel_upds_ver}&page=1`, '', { x: 740, y: 720 });
  const histMsg = embedMsg(gb, 'upds_hist_msg', {
    title: '{upds_hres.response.title}',
    description: '{upds_hres.response.description}',
    color: '#a855f7',
    editId: 'upds_msg_0',
  }, { x: 740, y: 880 });
  gb.chain([histSel, histApi, histMsg]);

  return {
    name: 'updates',
    kind: 'slash',
    groupId: PROFILE_GROUP_ID,
    enabled: true,
    elements: gb.elements(),
  };
}

// ============================================================================
// 2B. /quaytran — Đài Quay Trấn Bể Mở (120 Trấn Công Khai R1-R5 & Thức Tỉnh)
// ============================================================================
export function buildQuayTranV25Command() {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'quaytran',
    'Đài Quay Trấn Bể Mở — Cứu Cực Trấn Bảo R1-R5, Pet Tâm Nguyện & Thức Tỉnh 3 Dạng',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  const hubApi = apiAction(
    gb,
    'qt_hub_api',
    'qt_hub_res',
    'GET',
    `${BACKEND_BASE}/api/signature-gacha/hub/{user_id}?bg=1`,
    '',
    { x: 0, y: 180 },
  );
  gb.link('root', hubApi);

  const okBranch = attachUpdateAckV22(gb, 'qt_ack', hubApi, 'qt_hub_res', { x: 0, y: 360 });

  const hubMsg = embedMsg(gb, 'qt_hub_msg', {
    title: '{qt_hub_res.response.title}',
    description: '{qt_hub_res.response.description}',
    color: '#f59e0b',
    actionId: 'qt_hub_msg',
  }, { x: 0, y: 560 });
  gb.link(okBranch, hubMsg);

  // Row 1: [Chọn Pet Tâm Nguyện] + [Quay 1x] + [Quay 10x]
  const bWish = gb.advBtn(
    'qt_btn_wish',
    hubMsg,
    btnCfg('Chọn Pet Tâm Nguyện', 'PRIMARY', '', '1', '1', 'hide', 'user', 'su_sparkle'),
    { x: -900, y: 760 },
  );
  const mWish = multiModalAct(gb, 'qt_m_wish', 'qt_m_wish', 'Chọn Pet Tâm Nguyện (40 Pet Công Khai)', [
    { label: 'Mã Pet Tâm Nguyện (pet_type)', variable: 'pet_type', placeholder: 'VD: kim_si_dai_bang_co, vinh_da_huyet_tinh_elf...', required: true },
  ], { x: -900, y: 920 });
  const aWish = apiAction(
    gb,
    'qt_a_wish',
    'qt_r_wish',
    'POST',
    `${BACKEND_BASE}/api/signature-gacha/wishlist?bg=1`,
    JSON.stringify({ userId: '{user_id}', petType: '{qt_m_wish.pet_type}' }),
    { x: -900, y: 1080 },
  );
  const oWish = embedMsg(gb, 'qt_o_wish', {
    title: '{qt_r_wish.response.title}',
    description: '{qt_r_wish.response.description}',
    color: '#10b981',
    ephemeral: true,
  }, { x: -900, y: 1240 });
  gb.chain([bWish, mWish, aWish, oWish]);

  const bRoll1 = gb.advBtn(
    'qt_btn_r1',
    hubMsg,
    btnCfg('Quay 1x (1 Vé / 116 LT)', 'SUCCESS', '', '1', '2', 'show', 'user', 've_cau_tran'),
    { x: -600, y: 760 },
  );
  const aRoll1 = apiAction(
    gb,
    'qt_a_r1',
    'qt_r_r1',
    'POST',
    `${BACKEND_BASE}/api/signature-gacha/roll?bg=1`,
    JSON.stringify({ userId: '{user_id}', count: 1, payWith: 'auto' }),
    { x: -600, y: 920 },
  );
  const oRoll1 = embedMsg(gb, 'qt_o_r1', {
    title: '{qt_r_r1.response.title}',
    description: '{qt_r_r1.response.description}',
    color: '#f59e0b',
    ephemeral: false,
  }, { x: -600, y: 1080 });
  gb.chain([bRoll1, aRoll1, oRoll1]);

  const bRoll10 = gb.advBtn(
    'qt_btn_r10',
    hubMsg,
    btnCfg('Quay 10x (9 Vé / 1.044 LT)', 'SUCCESS', '', '1', '3', 'show', 'user', 've_cau_tran'),
    { x: -300, y: 760 },
  );
  const aRoll10 = apiAction(
    gb,
    'qt_a_r10',
    'qt_r_r10',
    'POST',
    `${BACKEND_BASE}/api/signature-gacha/roll?bg=1`,
    JSON.stringify({ userId: '{user_id}', count: 10, payWith: 'auto' }),
    { x: -300, y: 920 },
  );
  const oRoll10 = embedMsg(gb, 'qt_o_r10', {
    title: '{qt_r_r10.response.title}',
    description: '{qt_r_r10.response.description}',
    color: '#f59e0b',
    ephemeral: false,
  }, { x: -300, y: 1080 });
  gb.chain([bRoll10, aRoll10, oRoll10]);

  // Row 2: [Đổi 2 TT -> 15 Vé] + [Mua 15 Vé (1.740 LT)] + [Thức Tỉnh Trấn Dạng 2/3] + [Làm Mới]
  const bBuyTt = gb.advBtn(
    'qt_btn_tt',
    hubMsg,
    btnCfg('Đổi 2 TT -> 15 Vé', 'SECONDARY', '', '2', '1', 'hide', 'user', 'red_gold_crystal'),
    { x: 0, y: 760 },
  );
  const aBuyTt = apiAction(
    gb,
    'qt_a_tt',
    'qt_r_tt',
    'POST',
    `${BACKEND_BASE}/api/signature-gacha/buy-tickets?bg=1`,
    JSON.stringify({ userId: '{user_id}', method: 'tt', bundles: 1 }),
    { x: 0, y: 920 },
  );
  const oBuyTt = embedMsg(gb, 'qt_o_tt', {
    title: '{qt_r_tt.response.title}',
    description: '{qt_r_tt.response.description}',
    color: '#10b981',
    ephemeral: true,
  }, { x: 0, y: 1080 });
  gb.chain([bBuyTt, aBuyTt, oBuyTt]);

  const bBuyLt = gb.advBtn(
    'qt_btn_lt',
    hubMsg,
    btnCfg('Mua 15 Vé (1.740 LT)', 'SECONDARY', '', '2', '2', 'hide', 'user', 'su_linhthach'),
    { x: 300, y: 760 },
  );
  const aBuyLt = apiAction(
    gb,
    'qt_a_lt',
    'qt_r_lt',
    'POST',
    `${BACKEND_BASE}/api/signature-gacha/buy-tickets?bg=1`,
    JSON.stringify({ userId: '{user_id}', method: 'lt', tickets: 15 }),
    { x: 300, y: 920 },
  );
  const oBuyLt = embedMsg(gb, 'qt_o_lt', {
    title: '{qt_r_lt.response.title}',
    description: '{qt_r_lt.response.description}',
    color: '#10b981',
    ephemeral: true,
  }, { x: 300, y: 1080 });
  gb.chain([bBuyLt, aBuyLt, oBuyLt]);

  const bAwaken = gb.advBtn(
    'qt_btn_awk',
    hubMsg,
    btnCfg('Thức Tỉnh Trấn Dạng 2/3', 'PRIMARY', '', '2', '3', 'hide', 'user', 'su_realm_star'),
    { x: 600, y: 760 },
  );
  const mAwaken = multiModalAct(gb, 'qt_m_awk', 'qt_m_awk', 'Thức Tỉnh Trấn Bảo (20 TT D2 / 40 TT D3)', [
    { label: 'Mã Trấn Bảo (item_id)', variable: 'item_id', placeholder: 'VD: sig_weapon_kim_si_dai_bang_co', required: true },
  ], { x: 600, y: 920 });
  const aAwaken = apiAction(
    gb,
    'qt_a_awk',
    'qt_r_awk',
    'POST',
    `${BACKEND_BASE}/api/signature-relic/awaken?bg=1`,
    JSON.stringify({ userId: '{user_id}', itemId: '{qt_m_awk.item_id}' }),
    { x: 600, y: 1080 },
  );
  const oAwaken = embedMsg(gb, 'qt_o_awk', {
    title: '{qt_r_awk.response.title}',
    description: '{qt_r_awk.response.description}',
    color: '#a855f7',
    ephemeral: false,
  }, { x: 600, y: 1240 });
  gb.chain([bAwaken, mAwaken, aAwaken, oAwaken]);

  const bRefresh = gb.advBtn(
    'qt_btn_ref',
    hubMsg,
    btnCfg('Làm Mới', 'SECONDARY', '', '2', '4', 'hide', 'user', 'su_sparkle'),
    { x: 900, y: 760 },
  );
  const aRefresh = apiAction(
    gb,
    'qt_a_ref',
    'qt_r_ref',
    'GET',
    `${BACKEND_BASE}/api/signature-gacha/hub/{user_id}?bg=1`,
    '',
    { x: 900, y: 920 },
  );
  const oRefresh = embedMsg(gb, 'qt_o_ref', {
    title: '{qt_r_ref.response.title}',
    description: '{qt_r_ref.response.description}',
    color: '#f59e0b',
    editId: 'qt_hub_msg',
  }, { x: 900, y: 1080 });
  gb.chain([bRefresh, aRefresh, oRefresh]);

  return {
    name: 'quaytran',
    kind: 'slash',
    groupId: PROFILE_GROUP_ID,
    enabled: true,
    elements: gb.elements(),
  };
}

// ============================================================================
// 2C. /phaptuong — Pháp Tướng Thức Tỉnh, 7 Linh Nguyên & Thăng Hoa Thái Sơ
// ============================================================================
export function buildPhapTuongV25Command() {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'phaptuong',
    'Pháp Tướng Thức Tỉnh, Tích Lũy & Tinh Luyện 7 Linh Nguyên, Thăng Hoa Thái Sơ',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  const hubApi = apiAction(
    gb,
    'pt_hub_api',
    'pt_hub_res',
    'GET',
    `${BACKEND_BASE}/api/phap-tuong/hub/{user_id}?bg=1`,
    '',
    { x: 0, y: 180 },
  );
  gb.link('root', hubApi);

  const okBranch = attachUpdateAckV22(gb, 'pt_ack', hubApi, 'pt_hub_res', { x: 0, y: 360 });

  const hubMsg = embedMsg(gb, 'pt_hub_msg', {
    title: '{pt_hub_res.response.title}',
    description: '{pt_hub_res.response.description}',
    color: '#a855f7',
    actionId: 'pt_hub_msg',
  }, { x: 0, y: 560 });
  gb.link(okBranch, hubMsg);

  // Row 1: [Tích Lũy Linh Nguyên] + [Tinh Luyện 5:1 / 25:1] + [Thức Tỉnh Pháp Tướng]
  const bAccrue = gb.advBtn(
    'pt_btn_acc',
    hubMsg,
    btnCfg('Tích Lũy Linh Nguyên', 'SUCCESS', '', '1', '1', 'hide', 'user', 'linh_nguyen_hon_nguyen'),
    { x: -750, y: 760 },
  );
  const aAccrue = apiAction(
    gb,
    'pt_a_acc',
    'pt_r_acc',
    'POST',
    `${BACKEND_BASE}/api/phap-tuong/accrue?bg=1`,
    JSON.stringify({ userId: '{user_id}' }),
    { x: -750, y: 920 },
  );
  const oAccrue = embedMsg(gb, 'pt_o_acc', {
    title: '{pt_r_acc.response.title}',
    description: '{pt_r_acc.response.description}',
    color: '#10b981',
    ephemeral: true,
  }, { x: -750, y: 1080 });
  gb.chain([bAccrue, aAccrue, oAccrue]);

  const bSynth = gb.advBtn(
    'pt_btn_syn',
    hubMsg,
    btnCfg('Tinh Luyện 5:1 / 25:1', 'SECONDARY', '', '1', '2', 'hide', 'user', 'linh_nguyen_chan_than'),
    { x: -450, y: 760 },
  );
  const mSynth = multiModalAct(gb, 'pt_m_syn', 'pt_m_syn', 'Tinh Luyện Linh Nguyên (5:1 hoặc 25:1)', [
    { label: 'Bậc nguồn (pham/linh/tien/than_thoai/doc_nhat)', variable: 'from_tier', placeholder: 'VD: than_thoai', required: true },
    { label: 'Bậc đích (không ghép lên hon_nguyen)', variable: 'to_tier', placeholder: 'VD: doc_nhat hoặc chan_than', required: true },
    { label: 'Số lượng muốn ghép (1..500)', variable: 'qty', placeholder: '1', required: false, defaultValue: '1' },
  ], { x: -450, y: 920 });
  const aSynth = apiAction(
    gb,
    'pt_a_syn',
    'pt_r_syn',
    'POST',
    `${BACKEND_BASE}/api/phap-tuong/synthesize?bg=1`,
    JSON.stringify({
      userId: '{user_id}',
      from: '{pt_m_syn.from_tier}',
      to: '{pt_m_syn.to_tier}',
      quantity: '{pt_m_syn.qty}',
    }),
    { x: -450, y: 1080 },
  );
  const oSynth = embedMsg(gb, 'pt_o_syn', {
    title: '{pt_r_syn.response.title}',
    description: '{pt_r_syn.response.description}',
    color: '#10b981',
    ephemeral: true,
  }, { x: -450, y: 1240 });
  gb.chain([bSynth, mSynth, aSynth, oSynth]);

  const bAwaken = gb.advBtn(
    'pt_btn_awk',
    hubMsg,
    btnCfg('Thức Tỉnh Pháp Tướng', 'PRIMARY', '', '1', '3', 'hide', 'user', 'su_realm_star'),
    { x: -150, y: 760 },
  );
  const mAwaken = multiModalAct(gb, 'pt_m_awk', 'pt_m_awk', 'Thức Tỉnh Pháp Tướng (Khóa Nhánh b1/b2/b3)', [
    { label: 'ID Linh Thú (pet_id số nguyên)', variable: 'pet_id', placeholder: 'VD: 4896 (xem trong /linhthu)', required: true },
    { label: 'Nhánh Pháp Tướng (b1 / b2 / b3)', variable: 'branch_key', placeholder: 'b1, b2 hoặc b3', required: true, defaultValue: 'b1' },
  ], { x: -150, y: 920 });
  const aAwaken = apiAction(
    gb,
    'pt_a_awk',
    'pt_r_awk',
    'POST',
    `${BACKEND_BASE}/api/phap-tuong/awaken?bg=1`,
    JSON.stringify({
      userId: '{user_id}',
      petId: '{pt_m_awk.pet_id}',
      branchKey: '{pt_m_awk.branch_key}',
    }),
    { x: -150, y: 1080 },
  );
  const oAwaken = embedMsg(gb, 'pt_o_awk', {
    title: '{pt_r_awk.response.title}',
    description: '{pt_r_awk.response.description}',
    color: '#a855f7',
    ephemeral: false,
  }, { x: -150, y: 1240 });
  gb.chain([bAwaken, mAwaken, aAwaken, oAwaken]);

  // Row 2: [Cường Hóa +10%] + [Thăng Hoa Thái Sơ] + [Làm Mới]
  const bUpgrade = gb.advBtn(
    'pt_btn_upg',
    hubMsg,
    btnCfg('Cường Hóa +10%', 'PRIMARY', '', '2', '1', 'hide', 'user', 'su_level_up'),
    { x: 150, y: 760 },
  );
  const mUpgrade = multiModalAct(gb, 'pt_m_upg', 'pt_m_upg', 'Cường Hóa Pháp Tướng / Thái Sơ (+10%)', [
    { label: 'ID Linh Thú (pet_id số nguyên)', variable: 'pet_id', placeholder: 'VD: 4896', required: true },
  ], { x: 150, y: 920 });
  const aUpgrade = apiAction(
    gb,
    'pt_a_upg',
    'pt_r_upg',
    'POST',
    `${BACKEND_BASE}/api/phap-tuong/upgrade?bg=1`,
    JSON.stringify({ userId: '{user_id}', petId: '{pt_m_upg.pet_id}' }),
    { x: 150, y: 1080 },
  );
  const oUpgrade = embedMsg(gb, 'pt_o_upg', {
    title: '{pt_r_upg.response.title}',
    description: '{pt_r_upg.response.description}',
    color: '#10b981',
    ephemeral: false,
  }, { x: 150, y: 1240 });
  gb.chain([bUpgrade, mUpgrade, aUpgrade, oUpgrade]);

  const bThaiSo = gb.advBtn(
    'pt_btn_ts',
    hubMsg,
    btnCfg('Thăng Hoa Thái Sơ', 'DANGER', '', '2', '2', 'hide', 'user', 'su_tier_toithuong'),
    { x: 450, y: 760 },
  );
  const mThaiSo = multiModalAct(gb, 'pt_m_ts', 'pt_m_ts', 'Thăng Hoa Thái Sơ Pháp Tướng (3/3 Nhánh)', [
    { label: 'ID Linh Thú mục tiêu (pet_id)', variable: 'pet_id', placeholder: 'VD: 4896', required: true },
    { label: 'ID Pet phôi (cách nhau dấu phẩy)', variable: 'fodder_ids', placeholder: 'VD: 4910, 4911 (chặn Pet 1-of-1 & đang dùng)', required: true },
  ], { x: 450, y: 920 });
  const aThaiSo = apiAction(
    gb,
    'pt_a_ts',
    'pt_r_ts',
    'POST',
    `${BACKEND_BASE}/api/phap-tuong/ascend-thai-so?bg=1`,
    JSON.stringify({
      userId: '{user_id}',
      petId: '{pt_m_ts.pet_id}',
      fodderPetIds: '{pt_m_ts.fodder_ids}',
    }),
    { x: 450, y: 1080 },
  );
  const oThaiSo = embedMsg(gb, 'pt_o_ts', {
    title: '{pt_r_ts.response.title}',
    description: '{pt_r_ts.response.description}',
    color: '#f59e0b',
    ephemeral: false,
  }, { x: 450, y: 1240 });
  gb.chain([bThaiSo, mThaiSo, aThaiSo, oThaiSo]);

  const bRefresh = gb.advBtn(
    'pt_btn_ref',
    hubMsg,
    btnCfg('Làm Mới', 'SECONDARY', '', '2', '3', 'hide', 'user', 'su_sparkle'),
    { x: 750, y: 760 },
  );
  const aRefresh = apiAction(
    gb,
    'pt_a_ref',
    'pt_r_ref',
    'GET',
    `${BACKEND_BASE}/api/phap-tuong/hub/{user_id}?bg=1`,
    '',
    { x: 750, y: 920 },
  );
  const oRefresh = embedMsg(gb, 'pt_o_ref', {
    title: '{pt_r_ref.response.title}',
    description: '{pt_r_ref.response.description}',
    color: '#a855f7',
    editId: 'pt_hub_msg',
  }, { x: 750, y: 1080 });
  gb.chain([bRefresh, aRefresh, oRefresh]);

  return {
    name: 'phaptuong',
    kind: 'slash',
    groupId: PROFILE_GROUP_ID,
    enabled: true,
    elements: gb.elements(),
  };
}

// ============================================================================
// 3. Hotfix Helper: Safely lock `/inv` & `/luyendan` interactive components
// ============================================================================
export function patchInvAndLuyendanWhoCanPress(rawTree) {
  let parsed;
  if (Array.isArray(rawTree)) {
    parsed = JSON.parse(JSON.stringify(rawTree));
  } else if (typeof rawTree === 'string') {
    const trimmed = rawTree.trim();
    if (trimmed.startsWith('[')) {
      parsed = JSON.parse(trimmed);
    } else {
      const decompressed = LZString.decompressFromBase64(trimmed);
      if (!decompressed) {
        throw new Error('Failed to decompress BotGhost compressed_tree in patchInvAndLuyendanWhoCanPress');
      }
      parsed = JSON.parse(decompressed);
    }
  } else {
    throw new Error('patchInvAndLuyendanWhoCanPress expects an elements array or compressed_tree string');
  }

  let patchedCount = 0;
  const isLinkButton = (d) => {
    if (!d || typeof d !== 'object') return false;
    const st = String(d.style || '').trim().toUpperCase();
    return st === 'LINK' || st === '5' || Boolean(d.URL || d.url);
  };
  const isUnlocked = (d) => {
    const cur = String(d?.who_can_press || '').trim().toLowerCase();
    return !cur || cur === 'everyone' || cur === 'any';
  };

  for (const el of parsed) {
    if (!el || typeof el !== 'object') continue;
    if (el.type === 'advMessageButton' && el.data?.data) {
      const d = el.data.data;
      if (!isLinkButton(d) && isUnlocked(d)) {
        d.who_can_press = 'user';
        d.who_can_press_message = d.who_can_press_message || AUTHOR_ONLY_MSG;
        d.validated = true;
        patchedCount += 1;
      }
    } else if (el.type === 'advMessageSelectMenu' && el.data?.data) {
      const d = el.data.data;
      if (isUnlocked(d)) {
        d.who_can_press = 'user';
        d.who_can_press_message = d.who_can_press_message || AUTHOR_ONLY_MSG;
        d.validated = true;
        patchedCount += 1;
      }
    } else if (
      el.type === 'action'
      && el.data?.data?.type === 'advanced_message'
      && el.data.data.useComponentsV2
      && Array.isArray(el.data.data.componentsV2Data?.components)
    ) {
      const walkV2 = (list) => {
        for (const comp of list) {
          if (!comp || typeof comp !== 'object') continue;
          if ((comp.type === 2 || comp.type === 'button') && !isLinkButton(comp) && isUnlocked(comp)) {
            comp.who_can_press = 'user';
            comp.who_can_press_message = comp.who_can_press_message || AUTHOR_ONLY_MSG;
            patchedCount += 1;
          } else if ((comp.type === 3 || comp.type === 'select_menu' || comp.type === 'adv_select_menu') && isUnlocked(comp)) {
            comp.who_can_press = 'user';
            comp.who_can_press_message = comp.who_can_press_message || AUTHOR_ONLY_MSG;
            patchedCount += 1;
          }
          if (comp.accessory && typeof comp.accessory === 'object') {
            walkV2([comp.accessory]);
          }
          if (Array.isArray(comp.components)) walkV2(comp.components);
        }
      };
      walkV2(el.data.data.componentsV2Data.components);
    }
  }

  const compressed = LZString.compressToBase64(JSON.stringify(parsed));
  Object.defineProperty(parsed, 'elements', { value: parsed, enumerable: false });
  Object.defineProperty(parsed, 'patchedCount', { value: patchedCount, enumerable: false });
  Object.defineProperty(parsed, 'compressed_tree', { value: compressed, enumerable: false });
  return parsed;
}

// ============================================================================
// Hardened CDP Transport & Offline/Post-Save Graph Audit
// ============================================================================
function fetchJsonWithTimeout(url, timeoutMs = CDP_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode && res.statusCode >= 400) {
          reject(new Error(`HTTP ${res.statusCode} fetching ${url}`));
          return;
        }
        try {
          resolve(JSON.parse(data));
        } catch (err) {
          reject(new Error(`Invalid JSON from ${url}: ${err.message}`));
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`HTTP timeout fetching ${url} after ${timeoutMs}ms`));
    });
  });
}

async function cdpEval20s(expr, timeoutMs = CDP_TIMEOUT_MS) {
  const targets = await fetchJsonWithTimeout(CDP_LIST_URL, timeoutMs);
  const tab = targets.find((x) => x.type === 'page' && x.url && x.url.includes('dashboard.botghost.com'))
    || targets.find((x) => x.type === 'page' && x.url && x.url.includes('botghost.com'));
  if (!tab) throw new Error('No BotGhost tab found on Edge CDP 9222');

  return new Promise((resolve, reject) => {
    const ws = new WebSocket(tab.webSocketDebuggerUrl);
    let settled = false;
    const finish = (fn, arg) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch {}
      fn(arg);
    };

    const timer = setTimeout(() => {
      finish(reject, new Error(`CDP WebSocket timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ id: 998, method: 'Emulation.setFocusEmulationEnabled', params: { enabled: true } }));
      ws.send(JSON.stringify({ id: 999, method: 'Page.bringToFront', params: {} }));
      ws.send(JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: { expression: expr, awaitPromise: true, returnByValue: true },
      }));
    });

    ws.addEventListener('message', (ev) => {
      const rawData = typeof ev.data === 'string' ? ev.data : ev.data.toString();
      let msg;
      try { msg = JSON.parse(rawData); } catch { return; }
      if (msg.id === 1) {
        if (msg.result?.exceptionDetails) {
          finish(reject, new Error('CDP Exception: ' + JSON.stringify(msg.result.exceptionDetails)));
        } else {
          finish(resolve, msg.result?.result?.value);
        }
      }
    });

    ws.addEventListener('error', (err) => finish(reject, err));
  });
}

async function ensureBuilderMounted20s() {
  const probeExpr = `(() => {
    const rootEl = document.getElementById('root') || document.body;
    const rk = Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
    if (!rk) return { hasStore: false, hasCb: false, url: location.href };
    const q = [rootEl[rk]], seen = new Set();
    let store = null, cb = null;
    while (q.length) {
      const n = q.shift();
      if (!n || seen.has(n)) continue;
      seen.add(n);
      if (!store && (n.memoizedProps?.store?.getState || n.stateNode?.getState)) store = n.memoizedProps?.store || n.stateNode;
      if (!cb && n.stateNode && typeof n.stateNode.validateSave === 'function' && typeof n.stateNode.buildCommand === 'function') cb = n.stateNode;
      if (store && cb) break;
      if (n.child) q.push(n.child);
      if (n.sibling) q.push(n.sibling);
    }
    return { hasStore: !!store, hasCb: !!cb, url: location.href };
  })()`;

  const check = await cdpEval20s(probeExpr, CDP_TIMEOUT_MS);
  if (check?.hasStore && check?.hasCb) return check;

  await cdpEval20s(`(async () => {
    window.history.pushState({}, '', '/dashboard/customcommands');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await new Promise(r => setTimeout(r, 1500));
    for (let i = 0; i < 15; i++) {
      const openBtn = [...document.querySelectorAll('button')].find(b => /Open builder|Start building|Build a new command|New Command/i.test(b.innerText || ''));
      if (openBtn) {
        openBtn.click();
        return { clickedOpenBuilder: true };
      }
      await new Promise(r => setTimeout(r, 400));
    }
    return { clickedOpenBuilder: false, url: location.href };
  })()`, CDP_TIMEOUT_MS);

  await new Promise((r) => setTimeout(r, 2000));
  const after = await cdpEval20s(probeExpr, CDP_TIMEOUT_MS);
  if (!after?.hasStore || !after?.hasCb) {
    throw new Error(`CommandBuilder not mounted on BotGhost tab: ${JSON.stringify(after)}`);
  }
  return after;
}

async function scanBotGhostInventory() {
  const raw = await cdpEval20s(`(() => {
    const rootEl = document.getElementById('root') || document.body;
    const rk = Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
    if (!rk) throw new Error('React root container not found on BotGhost tab');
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
    const bot = store.getState().data.bot;
    const normalizeList = (container, kind) => {
      if (!container) return [];
      const entries = Array.isArray(container)
        ? container.map((item, idx) => [idx, item])
        : Object.entries(container).map(([k, item]) => [Number.isNaN(Number(k)) ? k : Number(k), item]);
      return entries
        .filter(([, item]) => item && typeof item === 'object' && item.compressed_tree)
        .map(([index, item]) => ({
          kind,
          index,
          id: item.id || null,
          int_id: item.int_id || null,
          name: item.name || item.title || String(index),
          groupId: item.groupId || null,
          enabled: item.enabled !== false,
          compressed_tree: item.compressed_tree,
        }));
    };
    return JSON.stringify({
      exportedAt: new Date().toISOString(),
      botId: bot.id || null,
      botName: bot.name || null,
      last_save: bot.last_save || null,
      slash: normalizeList(bot.commands?.slash?.commands, 'slash'),
      custom: normalizeList(bot.commands?.custom_commands?.commands, 'custom'),
      event: normalizeList(bot.commands?.custom_events?.events, 'event'),
    });
  })()`, CDP_TIMEOUT_MS);

  return JSON.parse(raw);
}

export function resolveNodeOptionsFromInventory(elements, inventory) {
  const actMap = {
    wait_action: { title: 'Wait before running another action', description: 'Wait before running another action', isActionBlock: true },
    set_unique_variable: { title: 'Set a unique variable', description: 'Set a unique variable for every execution of this command or event.', isActionBlock: false },
    advanced_message: { title: 'Send or Edit a Message', description: 'Send or edit a message', isActionBlock: false },
    api_action: { title: 'Send an API Request', description: 'Send an API Request', isActionBlock: true },
    modal: { title: 'Show a Modal', description: 'Show a modal to the user', isActionBlock: false },
    role_add: { title: 'Add Roles', description: 'Adds one or more roles to a user', isActionBlock: false },
    role_remove: { title: 'Remove Roles', description: 'Removes one or more roles from a user', isActionBlock: false },
    loop: { title: 'Run a Loop', description: 'Run blocks again and again: a set number of times, for each item or member, or while something is true', isActionBlock: false },
  };
  const condMap = {
    comparison: { title: 'Compare values', description: 'Compare two values', isActionBlock: false },
  };
  const optMap = {
    string: { title: 'Text', description: 'A text option', isActionBlock: false },
    int: { title: 'Number', description: 'A number option', isActionBlock: false },
    user: { title: 'User', description: 'Select a member from the server', isActionBlock: false },
    channel: { title: 'Channel', description: 'Select a channel from the server', isActionBlock: false },
    role: { title: 'Role', description: 'Select a role from the server', isActionBlock: false },
    boolean: { title: 'Choice', description: 'A True or False option', isActionBlock: false },
    attachment: { title: 'Attachment', description: 'An attachment option', isActionBlock: false },
  };
  let liveErrOpts = { title: 'Error Handler', description: 'Handle errors that occur during the command execution' };

  for (const item of [...(inventory.slash || []), ...(inventory.event || []), ...(inventory.custom || [])]) {
    const raw = LZString.decompressFromBase64(item.compressed_tree);
    if (!raw) continue;
    let els;
    try { els = JSON.parse(raw); } catch { continue; }
    for (const el of els) {
      if (el.type === 'error' && el.data?.node_options?.title) liveErrOpts = el.data.node_options;
      if (el.type === 'action' && el.data?.data?.type && el.data?.node_options?.title) {
        const t = el.data.data.type;
        actMap[`${t}:${el.data.node_options.title}`] = el.data.node_options;
        if (!actMap[t] || el.data.node_options.title !== 'Delete Variable') actMap[t] = el.data.node_options;
      }
      if (el.type === 'condition' && el.data?.data?.condition_type && el.data?.node_options?.title) {
        condMap[el.data.data.condition_type] = el.data.node_options;
      }
      if (el.type === 'option' && el.data?.data?.type && el.data?.node_options?.title) {
        optMap[el.data.data.type] = el.data.node_options;
      }
    }
  }

  const missingOpts = [];
  const resolvedEls = elements.map((el) => {
    const copy = JSON.parse(JSON.stringify(el));
    if (copy.data?.node_options?.__LIVE_ERR__) {
      copy.data.node_options = JSON.parse(JSON.stringify(liveErrOpts));
    } else if (copy.data?.node_options?.__ACT_OPT__) {
      const k = copy.data.node_options.__ACT_OPT__;
      if (!actMap[k]) missingOpts.push(`act:${k}`);
      else copy.data.node_options = JSON.parse(JSON.stringify(actMap[k]));
    } else if (copy.data?.node_options?.__COND_OPT__) {
      const k = copy.data.node_options.__COND_OPT__;
      if (!condMap[k]) missingOpts.push(`cond:${k}`);
      else copy.data.node_options = JSON.parse(JSON.stringify(condMap[k]));
    } else if (copy.data?.node_options?.__OPT_TYPE__) {
      const t = copy.data.node_options.__OPT_TYPE__;
      if (!optMap[t]) missingOpts.push(`opt:${t}`);
      else copy.data.node_options = JSON.parse(JSON.stringify(optMap[t]));
    }
    return copy;
  });
  if (missingOpts.length) {
    throw new Error(`Missing node_options during live resolution: ${missingOpts.join(', ')}`);
  }
  return resolvedEls;
}

async function deployCommandViaHardenedCDP({ groupId = PROFILE_GROUP_ID, name, elements, inventory, skipOptionResolution = false }) {
  const resolvedEls = skipOptionResolution ? elements : resolveNodeOptionsFromInventory(elements, inventory);
  const payloadJson = JSON.stringify({ kind: 'slash', name, groupId, elements: resolvedEls });

  const browserFn = async function (payloadStr) {
    const cfg = JSON.parse(payloadStr);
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
    if (!store || !cb) return { ok: false, error: 'Missing store or CommandBuilder instance', url: location.href };

    const st0 = store.getState();
    const list = st0.data.bot.commands.slash?.commands || [];
    let targetIdx = null;
    if (Array.isArray(list)) {
      const found = list.findIndex(x => x && x.name === cfg.name);
      targetIdx = found >= 0 ? found : null;
    } else if (list && typeof list === 'object') {
      const foundEntry = Object.entries(list).find(([, x]) => x && x.name === cfg.name);
      if (foundEntry) {
        const [k] = foundEntry;
        targetIdx = Number.isNaN(Number(k)) ? k : Number(k);
      }
    }

    cb.props.setBuilderMode({
      mode: 'command',
      components: { Guild: true, Channel: true, User: true, Member: true, Interaction: true },
    });
    cb.props.setBuilderIndex(targetIdx);
    store.dispatch({ type: 'SET_GROUP_ID', payload: cfg.groupId ?? null });
    cb.props.setSelected(null);
    cb.props.setElements(cfg.elements);
    await new Promise(r => setTimeout(r, 350));

    const fitBtn = document.querySelector('.react-flow__controls-fitview');
    if (fitBtn) fitBtn.click();
    await new Promise(r => setTimeout(r, 150));

    const firstTestNode = cfg.elements.find(e => e.type === 'action' || e.type === 'condition');
    if (firstTestNode) {
      cb.props.setSelected(String(firstTestNode.id));
      await new Promise(r => setTimeout(r, 80));
      cb.props.setSelected(null);
      await new Promise(r => setTimeout(r, 80));
    }

    const probBtn = [...document.querySelectorAll('button')].find(b => /Problems|No problems/i.test(b.innerText || ''));
    const probText = probBtn ? probBtn.innerText.trim().replace(/\s+/g, ' ') : null;
    const canSave = cb.validateSave();

    if (!canSave || !probText || !/No problems/i.test(probText) || /Problems\s+[1-9]/.test(probText)) {
      if (probBtn && /Problems\s+[1-9]/.test(probText || '')) probBtn.click();
      await new Promise(r => setTimeout(r, 200));
      const stBad = store.getState();
      const invalidNodes = (stBad.builder.elements || [])
        .filter(e => e.data?.data && e.data.data.validated === false)
        .map(e => ({ id: e.id, type: e.data.data.type }));
      return { ok: false, blocked: true, canSave, probText, invalidNodes, name: cfg.name };
    }

    const beforeSave = store.getState().data.bot.last_save;
    const saveBtnRe = /^Save Command$/i;
    let saveBtn = null;
    for (let w = 0; w < 15; w++) {
      saveBtn = [...document.querySelectorAll('button')].find(b => saveBtnRe.test((b.innerText || '').trim()));
      if (saveBtn) break;
      await new Promise(r => setTimeout(r, 200));
    }
    if (saveBtn) {
      await new Promise(r => setTimeout(r, 250));
      saveBtn.click();
    } else if (typeof cb.save === 'function') {
      await cb.save();
    } else {
      return { ok: false, error: 'Save button not found', name: cfg.name, canSave, probText };
    }

    const findSaveErrorToast = () => {
      const nodes = [...document.querySelectorAll('[role="alert"], [role="dialog"], .Toastify__toast, [class*="toast"], [class*="alert"], [class*="notification"]')];
      for (const el of nodes) {
        const txt = (el.innerText || '').trim();
        if (/save\s*failed|failed\s*to\s*save|unauthorized|forbidden|permission\s*denied|error\s*saving|someone\s*saved\s*this\s*bot/i.test(txt)) {
          return txt.slice(0, 300);
        }
      }
      return null;
    };

    for (let i = 0; i < 180; i++) {
      await new Promise(r => setTimeout(r, 250));
      const errToast = findSaveErrorToast();
      if (errToast) {
        return {
          ok: false,
          saveFailed: true,
          toastText: errToast,
          name: cfg.name,
          probText,
          canSave,
          beforeSave,
          afterSave: store.getState().data.bot.last_save,
        };
      }
      const st = store.getState();
      if (i === 48 && st.data.bot.last_save === beforeSave) {
        if (typeof cb.save === 'function') {
          try { cb.save(); } catch {}
        } else {
          const retryBtn = [...document.querySelectorAll('button')].find(b => saveBtnRe.test((b.innerText || '').trim()) && !b.disabled);
          if (retryBtn) retryBtn.click();
        }
      }
      if (st.data.bot.last_save !== beforeSave) {
        let saveRequired = st.builder.builderSaveRequired ?? st.builder.saveRequired ?? false;
        for (let settle = 0; settle < 8 && saveRequired !== false; settle++) {
          await new Promise(r => setTimeout(r, 250));
          const stSettle = store.getState();
          saveRequired = stSettle.builder.builderSaveRequired ?? stSettle.builder.saveRequired ?? false;
        }
        const stDone = store.getState();
        const postProbBtn = [...document.querySelectorAll('button')].find(b => /Problems|No problems/i.test(b.innerText || ''));
        const postProbText = postProbBtn ? postProbBtn.innerText.trim().replace(/\s+/g, ' ') : probText;
        const postList = stDone.data.bot.commands.slash?.commands || [];
        const saved = Array.isArray(postList)
          ? postList.find(x => x && x.name === cfg.name)
          : Object.values(postList || {}).find(x => x && x.name === cfg.name);
        return {
          ok: Boolean(saved?.compressed_tree) && (stDone.builder.builderSaveRequired ?? stDone.builder.saveRequired ?? false) === false,
          name: cfg.name,
          probText: postProbText,
          canSave: cb.validateSave(),
          builderSaveRequired: stDone.builder.builderSaveRequired ?? stDone.builder.saveRequired ?? false,
          beforeSave,
          afterSave: stDone.data.bot.last_save,
          compressed_tree: saved?.compressed_tree || null,
          inputCount: cfg.elements.length,
        };
      }
    }

    const stEnd = store.getState();
    return {
      ok: false,
      timeout: true,
      name: cfg.name,
      probText,
      canSave,
      beforeSave,
      afterSave: stEnd.data.bot.last_save,
      builderSaveRequired: stEnd.builder.builderSaveRequired ?? stEnd.builder.saveRequired ?? null,
    };
  };

  const expr = `(${browserFn.toString()})(${JSON.stringify(payloadJson)})`;
  const res = await cdpEval20s(expr, CDP_SAVE_TIMEOUT_MS);
  if (!res?.ok || !res.compressed_tree) {
    throw new Error(`CDP save verification failed for /${name}: ${JSON.stringify({ ...res, compressed_tree: Boolean(res?.compressed_tree) })}`);
  }
  if (res.canSave !== true || res.builderSaveRequired !== false || !/No problems/i.test(res.probText || '')) {
    throw new Error(`UI post-save assertion failed for /${name}: ${JSON.stringify({ canSave: res.canSave, builderSaveRequired: res.builderSaveRequired, probText: res.probText })}`);
  }

  const decompressedJson = LZString.decompressFromBase64(res.compressed_tree);
  if (!decompressedJson) {
    throw new Error(`Post-save LZString decompress failed for /${name}`);
  }
  const decompressedEls = JSON.parse(decompressedJson);
  const { els: verifiedEls } = assertStrictBotGhostGraph(decompressedEls, `saved:/${name}`);

  return {
    ok: true,
    name: res.name,
    probText: res.probText,
    canSave: res.canSave,
    builderSaveRequired: res.builderSaveRequired,
    beforeSave: res.beforeSave,
    afterSave: res.afterSave,
    inputCount: res.inputCount,
    decompressedCount: verifiedEls.length,
  };
}

export function assertStrictBotGhostGraph(cmd, label) {
  const els = cmd.elements || cmd;
  const errs = validateGraph(els);
  if (errs.length) {
    throw new Error(`[OFFLINE VALIDATION FAILED: ${label}] ${JSON.stringify(errs)}`);
  }

  const jsonStr = JSON.stringify(els);
  if (jsonStr.includes('onrender.com')) {
    throw new Error(`[${label}] Contains forbidden onrender.com URL`);
  }
  if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/u.test(jsonStr)) {
    throw new Error(`[${label}] Contains forbidden Unicode pictograph emoji`);
  }

  const apiNames = els
    .filter((e) => e.type === 'action' && e.data?.data?.type === 'api_action')
    .map((e) => e.data.data.name);
  if (new Set(apiNames).size !== apiNames.length) {
    throw new Error(`[${label}] Duplicate api_action name detected`);
  }

  for (const el of els) {
    if (el.type === 'action' && el.data?.data?.type === 'advanced_message' && el.data.data.useComponentsV2 && el.data.data.componentsV2Data) {
      const cLen = (el.data.data.componentsV2Data.components || []).length;
      if (cLen > 40) throw new Error(`[${label}] Node ${el.id} exceeds 40 ComponentsV2 (${cLen})`);
    }
    if (el.type === 'conditionChild') {
      const cd = el.data?.data;
      if (cd && (cd.type === 'matches_pattern' || cd.type === 'not_matches_pattern')) {
        const rErrs = validateRegexSafety(cd.comparison_value);
        if (rErrs.length) throw new Error(`[${label}] Regex error on ${el.id}: ${rErrs.join('; ')}`);
      }
    }
  }

  if ((cmd.name === 'tournament' || label.includes('/tournament')) && els.length > 1800) {
    throw new Error(`[${label}] Exceeds 1800-element budget (${els.length} > 1800)`);
  }

  const comp = LZString.compressToBase64(jsonStr);
  const decomp = JSON.parse(LZString.decompressFromBase64(comp));
  if (!Array.isArray(decomp) || decomp.length !== els.length) {
    throw new Error(`[${label}] LZString roundtrip count mismatch`);
  }

  return { els, comp };
}

function findLocalBackupForDryRun() {
  const candidates = [
    path.resolve(process.cwd(), BACKUP_REL_PATH),
    path.resolve(process.cwd(), 'tmp/botghost_v2_2_pre_sweep_backup.json'),
    path.resolve(process.cwd(), '../../tmp/botghost_v2_2_pre_sweep_backup.json'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        return JSON.parse(fs.readFileSync(p, 'utf8'));
      } catch {}
    }
  }
  return null;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const dryRun = process.argv.includes('--dry-run') || !apply;
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.slice('--only='.length).trim().toLowerCase() : 'all';

  const builders = {
    tournament: buildTournamentV22Command,
    updates: buildUpdatesV22Command,
  };

  const rawTargets = only === 'all'
    ? ['tournament', 'updates', 'hotfix']
    : only.split(',').map((s) => s.trim()).filter(Boolean);

  let preInventory = null;
  if (!dryRun) {
    await ensureBuilderMounted20s();
    preInventory = await scanBotGhostInventory();
    const backupPath = path.resolve(process.cwd(), BACKUP_REL_PATH);
    if (!fs.existsSync(backupPath) || process.argv.includes('--refresh-backup')) {
      fs.mkdirSync(path.dirname(backupPath), { recursive: true });
      fs.writeFileSync(backupPath, JSON.stringify(preInventory, null, 2), 'utf8');
      console.log(`[v2.2 wave5 backup] Saved pre-deploy compressed_tree backup to ${backupPath}`);
    }
  } else {
    preInventory = findLocalBackupForDryRun();
  }

  for (const key of rawTargets) {
    if (key === 'hotfix' || key === 'hotfix_who_can_press') {
      if (preInventory?.slash) {
        for (const cmdName of ['inv', 'luyendan']) {
          const existing = preInventory.slash.find((x) => x && x.name === cmdName);
          if (!existing?.compressed_tree) {
            throw new Error(`Missing /${cmdName} in BotGhost inventory for who_can_press hotfix`);
          }
          const patched = patchInvAndLuyendanWhoCanPress(existing.compressed_tree);
          const { els, comp } = assertStrictBotGhostGraph(patched, `hotfix:/${cmdName}`);
          console.log(`[v2.2 wave5 hotfix /${cmdName}] Patched ${patched.patchedCount} unlocked components across ${els.length} elements (compressed ${(comp.length / 1024).toFixed(1)} KB, dryRun=${dryRun}).`);
          if (!dryRun && patched.patchedCount > 0) {
            await ensureBuilderMounted20s();
            const res = await deployCommandViaHardenedCDP({
              groupId: existing.groupId || GA_GROUP_ID,
              name: cmdName,
              elements: els,
              inventory: preInventory,
              skipOptionResolution: true,
            });
            console.log(`[DEPLOY HOTFIX /${cmdName} RESULT]`, res);
            if (!res?.ok) process.exit(1);
          }
        }
      } else {
        // Synthetic dry-run smoke check when no local snapshot file is present
        const synth = patchInvAndLuyendanWhoCanPress([
          { id: 'root', type: 'root', data: { title: 'inv', data: { command_type: 'slash', validated: true } } },
          { id: 'b1', type: 'advMessageButton', data: { node_options: {}, data: { type: 'button', style: 'PRIMARY', label: 'Bộ 1', validated: true } } },
        ]);
        if (synth.patchedCount !== 1 || synth[1].data.data.who_can_press !== 'user') {
          throw new Error('Synthetic patchInvAndLuyendanWhoCanPress check failed');
        }
        console.log('[v2.2 wave5 hotfix] Verified patchInvAndLuyendanWhoCanPress synthetic check (dryRun=true).');
      }
      continue;
    }

    const fn = builders[key];
    if (!fn) throw new Error(`Unknown --only target: ${key}`);
    const cmd = fn();
    const { els, comp } = assertStrictBotGhostGraph(cmd, `/${cmd.name}`);
    console.log(`[v2.2 wave5 ${key}] Validated ${els.length} elements cleanly (compressed ${(comp.length / 1024).toFixed(1)} KB, dryRun=${dryRun}).`);

    if (!dryRun) {
      await ensureBuilderMounted20s();
      const res = await deployCommandViaHardenedCDP({
        groupId: cmd.groupId || GA_GROUP_ID,
        name: cmd.name,
        elements: els,
        inventory: preInventory,
      });
      console.log(`[DEPLOY /${cmd.name} RESULT]`, res);
      if (!res?.ok) process.exit(1);
    }
  }
}

const isCli = (() => {
  if (!process.argv[1]) return false;
  const argPath = path.resolve(process.argv[1]);
  const selfPath = fileURLToPath(import.meta.url);
  return process.platform === 'win32'
    ? argPath.toLowerCase() === selfPath.toLowerCase()
    : argPath === selfPath;
})();
if (isCli) {
  main().catch((err) => {
    console.error('[deploy_v2_2_wave5_botghost ERROR]', err);
    process.exit(1);
  });
}
