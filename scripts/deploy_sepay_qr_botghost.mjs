/**
 * scripts/deploy_sepay_qr_botghost.mjs
 *
 * Official SuMi Family SePay Auto-QR BotGhost Deployer:
 *   1. `/qr` (`buildQrAutoCommand()`):
 *      - Preserves existing `QR_GROUP_ID` (`1780484036329`) and all 8 `QR_ALLOWED_ROLES`.
 *      - Ephemeral slash command with `so_tien` (required), `channel` (optional), `ghi_chu` (optional).
 *      - Calls `POST /api/sepay/orders?bg=1` (`jsonSafeVariables: true`, `{SECRET_SEPAY_EDGE_KEY}`).
 *      - Sends Components V2 VietQR card to target channel via Discord REST
 *        (`jsonSafeVariables: false`, `Authorization: Bot {TOKEN_SECRET}`, raw JSON body).
 *      - Verifies numeric snowflake `{qr_send.response.id}` (`^[0-9]+$`), immediately binds
 *        `(channel_id, message_id)` via `PATCH /api/sepay/orders/{order_code}/message?bg=1`
 *        on Cloudflare Edge (zero needless Wait 1s on the 3s Discord interaction path),
 *        verifies `{qr_bind.response.ok} == "true"` (with 1x Wait 1s retry + explicit staff
 *        warning if bind fails so no orphaned QR card is ever falsely confirmed), and replies
 *        ephemerally to staff.
 *   2. `SePay QR Sync` (`buildSepayQrSyncWebhookEvent()`):
 *      - Verified live BotGhost webhook event schema:
 *        `type: 'webhookExecuted'`, `webhookId: 'v9tnaip4tvv6dbqhpx6sm'`, `guild_id: '1026096141273661450'`.
 *      - Claims pending outbox job via `POST /api/sepay/discord-jobs/claim?bg=1` with `{event_job_id}`.
 *      - Executes Discord REST `PATCH` edit -> `Wait 1s` -> verifies `{sp_edit.response.id}` (`^[0-9]+$`).
 *        If edit fails, checks `{sp_edit.response.code}`:
 *        - Permanent message/form errors `^(10008|50005|50035)$`: proceeds to notice/accounting/ack
 *          so customer & accounting alerts are never lost.
 *        - Permanent channel/access/archived-thread errors `^(10003|10004|50001|50013|50024|50083)$`:
 *          skips dead-channel notice and routes straight to accounting log (or immediate ack `ok:true`
 *          for `expired` with 0 retries).
 *        - Transient failures route immediately to `sp_ack_fail_api` (`{"ok":false,"error":"DISCORD_EDIT_FAILED:{sp_edit.response.code}"}`).
 *      - Otherwise continues: `POST` channel notice -> `Wait 1s` -> verifies `{sp_notice.response.id}`
 *        (with 1x transient retry unless permanent channel/form error) -> `POST` accounting log
 *        -> `Wait 1s` -> verifies `{sp_acct.response.id}` (`^[0-9]+$`).
 *      - If accounting log fails, ALWAYS routes to `sp_ack_acct_fail_api` with
 *        `{"ok":false,"error":"DISCORD_ACCT_LOG_FAILED:{sp_acct.response.code}","accounting_only_retry":true}`
 *        so Cloudflare DO strips edit/notice payloads and safely retries ONLY `#thanh-toan`
 *        with zero risk of duplicating origin-channel edits or pings.
 *      - Otherwise executes `sp_ack_api` (`{"ok":true}`) and verifies `{sp_ack.response.ok} == "true"`
 *        (with 1x Wait 2s retry `sp_ack_retry_api` to prevent 90s stale-claim duplicate delivery).
 *
 * Usage:
 *   node scripts/deploy_sepay_qr_botghost.mjs --offline-dry-run
 *   node scripts/deploy_sepay_qr_botghost.mjs --dry-run
 *   node scripts/deploy_sepay_qr_botghost.mjs --apply
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';

import {
  GraphBuilder,
  SUMI_GUILD_ID,
  cdpEval,
  validateGraph,
  validateRegexSafety,
} from './ga_builder_lib.mjs';
import {
  assertStrictBotGhostGraph,
  resolveNodeOptionsFromInventory,
} from './deploy_v2_2_wave5_botghost.mjs';
import {
  ensureBuilderMounted20s,
  scanBotGhostInventory,
  deployItemViaHardenedCDP,
} from './deploy_v2_6_release_botghost.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const BACKEND_BASE = 'https://api.thodong.com';
export const QR_GROUP_ID = '1780484036329';
export const SEPAY_WEBHOOK_ID = 'v9tnaip4tvv6dbqhpx6sm';
export const SEPAY_WEBHOOK_NAME = 'SePay';
export const SEPAY_SYNC_EVENT_NAME = 'SePay QR Sync';

export const QR_ALLOWED_ROLES = Object.freeze([
  Object.freeze({ id: '1468632899971584234', name: '« Huyết Nguyệt Yêu Hồ »', color: 15598215 }),
  Object.freeze({ id: '1495111239125438526', name: '« Supporter »', color: 16735702 }),
  Object.freeze({ id: '1487300505603407942', name: '« Shop »', color: 0 }),
  Object.freeze({ id: '1487172968105640069', name: '.', color: 0 }),
  Object.freeze({ id: '1468649836856344689', name: '« Huyễn Chủ »', color: 54527 }),
  Object.freeze({ id: '1519354498412314785', name: '« Tuyết Nguyệt Yêu Hồ »', color: 11134975 }),
  Object.freeze({ id: '1521913861660344320', name: 'Sêu sêu đẹp', color: 0 }),
  Object.freeze({ id: '1027173664069795921', name: '« Huyền Thiên Hồ Sứ »', color: 77190 }),
]);

export const DEFAULT_SEPAY_BACKUP_OUT_PATH = path.join(
  ROOT,
  'tmp',
  'botghost_sepay_qr_pre_apply_backup.json',
);

const DEFAULT_OFFLINE_BACKUPS = [
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_8_pre_release_backup.json',
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_7_pre_release_backup.json',
  path.join(ROOT, 'tmp', 'botghost_sepay_qr_pre_apply_backup.json'),
];

const CDP_TIMEOUT_MS = 22000;
const UNICODE_PICTO_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/gu;
const SNOWFLAKE_DIGITS_REGEX = '^[0-9]+$';
const DISCORD_PERMANENT_MSG_ERR_REGEX = '^(10008|50005|50035)$';
const DISCORD_PERMANENT_CH_ERR_REGEX = '^(10003|10004|50001|50013|50024|50083)$';
const DISCORD_PERMANENT_NOTICE_ERR_REGEX = '^(10003|10004|50001|50013|50024|50083|50035)$';

function stripUnicodePictographs(raw = '') {
  return String(raw || '')
    .replace(UNICODE_PICTO_RE, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function stampValidatedAllNodes(elements) {
  for (const el of elements) {
    if (!el || el.source) continue;
    if (!el.data || typeof el.data !== 'object') el.data = {};
    el.data.validated = true;
    if (!el.data.data || typeof el.data.data !== 'object') el.data.data = {};
    el.data.data.validated = true;
  }
  return elements;
}

function sanitizeResolvedNodeOptions(elements) {
  return elements.map((el) => {
    if (!el || el.source || !el.data?.node_options) return el;
    const opts = el.data.node_options;
    const nextOpts = { ...opts };
    if (typeof nextOpts.title === 'string') {
      nextOpts.title = stripUnicodePictographs(nextOpts.title) || nextOpts.title;
    }
    if (typeof nextOpts.description === 'string') {
      nextOpts.description = stripUnicodePictographs(nextOpts.description);
    }
    return {
      ...el,
      data: {
        ...el.data,
        node_options: nextOpts,
      },
    };
  });
}

function apiAction(
  gb,
  id,
  resVar,
  method,
  url,
  rawBody = '',
  pos = { x: 0, y: 0 },
  {
    headers = null,
    jsonSafeVariables = true,
    replaceURL = true,
    replaceBody = true,
    failOnError = false,
  } = {},
) {
  const resolvedHeaders = headers || [
    { key: 'Content-Type', value: 'application/json' },
    { key: 'x-api-key', value: '{SECRET_SEPAY_EDGE_KEY}' },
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
        headers: resolvedHeaders,
        params: [],
        body: [],
        rawBody,
        contentType: 'application/json',
        options: {
          excludeEmptyFields: true,
          replaceParams: true,
          replaceURL: Boolean(replaceURL),
          replaceHeaders: true,
          replaceBody: Boolean(replaceBody),
          jsonSafeVariables: Boolean(jsonSafeVariables),
          bodyMode: 'raw',
          contentType: 'application/json',
          failOnError: Boolean(failOnError),
        },
      },
      success_handles: false,
    },
    pos,
  );
}

function discordRestAction(gb, id, resVar, method, url, rawBody, pos = { x: 0, y: 0 }) {
  return apiAction(gb, id, resVar, method, url, rawBody, pos, {
    headers: [
      { key: 'Content-Type', value: 'application/json' },
      { key: 'Authorization', value: 'Bot {TOKEN_SECRET}' },
    ],
    jsonSafeVariables: false,
    replaceURL: true,
    replaceBody: true,
    failOnError: false,
  });
}

function waitSeconds(gb, id, seconds = '1', pos = { x: 0, y: 0 }) {
  return gb.act(
    id,
    'wait_action',
    {
      seconds: String(seconds),
      unit: 'seconds',
      success_handles: false,
    },
    pos,
  );
}

function waitOneSecond(gb, id, pos = { x: 0, y: 0 }) {
  return waitSeconds(gb, id, '1', pos);
}

function ephemeralReplyMsg(gb, id, content, pos = { x: 0, y: 0 }) {
  return gb.act(
    id,
    'advanced_message',
    {
      messageType: 'basic',
      useComponentsV2: false,
      target: { reply: true },
      ephemeral: true,
      message_hidden: true,
      stay_hidden: true,
      success_handles: false,
      message: {
        content,
        embeds: [],
      },
      components: [],
      componentsV2Data: null,
      reactions: '',
    },
    pos,
  );
}

// ============================================================================
// 1. `/qr` — SePay Dynamic VietQR Slash Command
// ============================================================================
export function buildQrAutoCommand() {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'qr',
    'Tạo mã QR chuyển khoản tự động (hạn 30p, hỗ trợ 10k/500k/1m)',
    { ephemeral: true },
  );

  const rootNode = gb.nodes.find((n) => n.id === 'root');
  if (rootNode?.data?.data) {
    rootNode.data.data.handleErrors = true;
    rootNode.data.data.permissions = {
      allowed_roles: QR_ALLOWED_ROLES.map((r) => ({ ...r })),
      banned_roles: [],
      banned_channels: [],
      banned_users: [],
      required_permissions: [],
    };
  }

  gb.errorHandlerWait('err_wait', { useComponentsV2: false, attachFallback: true });
  const errWaitNode = gb.nodes.find((n) => n.id === 'err_wait');
  if (errWaitNode?.data?.data) {
    errWaitNode.data.data.unit = 'seconds';
  }

  // Slash options: so_tien (required), channel (optional), ghi_chu (optional)
  gb.option(
    'so_tien',
    'string',
    'Nhập số tiền VND (VD: 10k, 20k, 500k, 1m, 1m5, 1tr2, 50000)',
    { required: true, x: 420, y: -120 },
  );
  gb.option(
    'channel',
    'channel',
    'Kênh gửi mã QR (bỏ trống để gửi ngay tại kênh hiện tại)',
    { required: false, x: 420, y: 0 },
  );
  gb.option(
    'ghi_chu',
    'string',
    'Ghi chú đơn hàng hoặc tên khách (không bắt buộc)',
    { required: false, x: 420, y: 120 },
  );

  // Step 1: Create SePay QR order on backend (template JSON -> jsonSafeVariables: true)
  const ordApi = apiAction(
    gb,
    'qr_ord_api',
    'qr_ord',
    'POST',
    `${BACKEND_BASE}/api/sepay/orders?bg=1`,
    '{"so_tien":"{option_so_tien}","channel_id":"{channel_id}","option_channel":"{option_channel}","guild_id":"{server_id}","staff_id":"{user_id}","staff_name":"{user_displayName}","note":"{option_ghi_chu}"}',
    { x: 0, y: 240 },
    { jsonSafeVariables: true, failOnError: false },
  );
  gb.link('root', ordApi);

  // Step 2: Check `{qr_ord.response.ok} == "true"`
  const condOk = gb.cmp(
    'qr_cond_ok',
    '{qr_ord.response.ok}',
    'true',
    'equal_to',
    { ignoreCase: true },
    { x: 0, y: 420 },
  );
  gb.link(ordApi, condOk.condId);

  // No branch: ephemeral error reply with backend message + examples
  const errMsg = ephemeralReplyMsg(
    gb,
    'qr_err_msg',
    '<:ui_warn:1574471892511891537> {qr_ord.response.message}\n• **Ví dụ hợp lệ:** `10k`, `20k`, `500k`, `1m`, `1m5`, `1tr2`, `50.000`.',
    { x: 260, y: 740 },
  );
  gb.link(condOk.no, errMsg);

  // Yes branch (a): Post Components V2 VietQR card to target channel (raw JSON -> jsonSafeVariables: false)
  const sendApi = discordRestAction(
    gb,
    'qr_send_api',
    'qr_send',
    'POST',
    'https://discord.com/api/v10/channels/{qr_ord.response.target_channel_id}/messages',
    '{qr_ord.response.discord_message_payload_json}',
    { x: -180, y: 740 },
  );
  gb.link(condOk.yes, sendApi);

  // Yes branch (b): Verify Discord returned numeric message snowflake `^[0-9]+$` (zero `{}` braces)
  const condSent = gb.cmp(
    'qr_cond_sent',
    '{qr_send.response.id}',
    SNOWFLAKE_DIGITS_REGEX,
    'matches_pattern',
    { ignoreCase: false },
    { x: -180, y: 920 },
  );
  gb.link(sendApi, condSent.condId);

  // Send failed branch: ephemeral permission / channel-type guidance with exact Discord error code
  const sendErrMsg = ephemeralReplyMsg(
    gb,
    'qr_send_err_msg',
    '<:ui_warn:1574471892511891537> Không thể gửi thẻ QR đơn `{qr_ord.response.order_code}` vào kênh <#{qr_ord.response.target_channel_id}> (Mã lỗi Discord: `{qr_send.response.code}`). Vui lòng kiểm tra quyền gửi tin nhắn / loại kênh đích rồi thử lại.',
    { x: 80, y: 1240 },
  );
  gb.link(condSent.no, sendErrMsg);

  // Send succeeded branch: bind message immediately on Cloudflare Edge -> verify bind ok (1x retry on transient error) -> ephemeral reply
  // (No Wait 1s on happy path: qr_bind_api targets Cloudflare api.thodong.com, not Discord REST, saving 1,000ms on the 3s slash interaction path.)
  const bindApi = apiAction(
    gb,
    'qr_bind_api',
    'qr_bind',
    'PATCH',
    `${BACKEND_BASE}/api/sepay/orders/{qr_ord.response.order_code}/message?bg=1`,
    '{"channel_id":"{qr_send.response.channel_id}","message_id":"{qr_send.response.id}"}',
    { x: -360, y: 1240 },
    { jsonSafeVariables: true, replaceURL: true, failOnError: false },
  );
  const condBindOk = gb.cmp(
    'qr_cond_bind_ok',
    '{qr_bind.response.ok}',
    'true',
    'equal_to',
    { ignoreCase: true },
    { x: -360, y: 1420 },
  );
  gb.chain([condSent.yes, bindApi, condBindOk.condId]);

  const bindWait1s = waitOneSecond(gb, 'qr_bind_wait_1s', { x: -120, y: 1740 });
  const bindRetryApi = apiAction(
    gb,
    'qr_bind_retry_api',
    'qr_bind_retry',
    'PATCH',
    `${BACKEND_BASE}/api/sepay/orders/{qr_ord.response.order_code}/message?bg=1`,
    '{"channel_id":"{qr_send.response.channel_id}","message_id":"{qr_send.response.id}"}',
    { x: -120, y: 1920 },
    { jsonSafeVariables: true, replaceURL: true, failOnError: false },
  );
  const condBindRetryOk = gb.cmp(
    'qr_cond_bind_retry_ok',
    '{qr_bind_retry.response.ok}',
    'true',
    'equal_to',
    { ignoreCase: true },
    { x: -120, y: 2100 },
  );
  gb.chain([condBindOk.no, bindWait1s, bindRetryApi, condBindRetryOk.condId]);

  const doneMsg = ephemeralReplyMsg(
    gb,
    'qr_done_msg',
    '<a:pink_verified:1517785671836631231> Đã tạo mã QR đơn `{qr_ord.response.order_code}` ({qr_ord.response.amount_formatted}) tại <#{qr_send.response.channel_id}> • Hết hạn <t:{qr_ord.response.expires_at_unix}:R>.',
    { x: -520, y: 2420 },
  );
  gb.link(condBindOk.yes, doneMsg);
  gb.link(condBindRetryOk.yes, doneMsg);

  const bindErrMsg = ephemeralReplyMsg(
    gb,
    'qr_bind_err_msg',
    '<:ui_warn:1574471892511891537> Đã gửi thẻ QR đơn `{qr_ord.response.order_code}` tại <#{qr_send.response.channel_id}> nhưng **lỗi liên kết tự động với hệ thống**. Vui lòng **xóa thẻ QR vừa gửi** rồi chạy lại `/qr` để tránh đơn không tự gỡ khi thanh toán/hết hạn!',
    { x: 120, y: 2420 },
  );
  gb.link(condBindRetryOk.no, bindErrMsg);

  const elements = stampValidatedAllNodes(gb.elements());
  return {
    name: 'qr',
    kind: 'command',
    groupId: QR_GROUP_ID,
    enabled: true,
    elements,
  };
}

// ============================================================================
// 2. `SePay QR Sync` — Verified `webhookExecuted` Custom Event
// ============================================================================
export function buildSepayQrSyncWebhookEvent() {
  const gb = new GraphBuilder();
  gb.rootEvent(SEPAY_SYNC_EVENT_NAME, 'webhookExecuted', {
    guild_id: SUMI_GUILD_ID,
    webhookId: SEPAY_WEBHOOK_ID,
  });
  gb.errorHandlerWait('err_wait', { attachFallback: false });
  const errWaitNode = gb.nodes.find((n) => n.id === 'err_wait');
  if (errWaitNode?.data?.data) {
    errWaitNode.data.data.unit = 'seconds';
  }

  // Step 1: Claim outbox job from backend using `{event_job_id}` from BotGhost webhook variables
  const claimApi = apiAction(
    gb,
    'sp_claim_api',
    'sync_job',
    'POST',
    `${BACKEND_BASE}/api/sepay/discord-jobs/claim?bg=1`,
    '{"job_id":"{event_job_id}"}',
    { x: 0, y: 240 },
    { jsonSafeVariables: true, failOnError: false },
  );
  gb.link('root', claimApi);

  // Step 2: Check `{sync_job.response.has_job} == "true"`
  const condHasJob = gb.cmp(
    'sp_cond_has_job',
    '{sync_job.response.has_job}',
    'true',
    'equal_to',
    { ignoreCase: true },
    { x: 0, y: 420 },
  );
  gb.link(claimApi, condHasJob.condId);

  // Step 3a: Conditional Discord QR Card Edit (`PATCH`)
  const condEdit = gb.cmp(
    'sp_cond_edit',
    '{sync_job.response.has_edit}',
    'true',
    'equal_to',
    { ignoreCase: true },
    { x: -180, y: 740 },
  );
  gb.link(condHasJob.yes, condEdit.condId);

  const editApi = discordRestAction(
    gb,
    'sp_edit_api',
    'sp_edit',
    'PATCH',
    'https://discord.com/api/v10/channels/{sync_job.response.channel_id}/messages/{sync_job.response.message_id}',
    '{sync_job.response.edit_payload_json}',
    { x: -420, y: 1060 },
  );
  const waitAfterEdit = waitOneSecond(gb, 'sp_wait_after_edit', { x: -420, y: 1240 });
  const condEditOk = gb.cmp(
    'sp_cond_edit_ok',
    '{sp_edit.response.id}',
    SNOWFLAKE_DIGITS_REGEX,
    'matches_pattern',
    { ignoreCase: false },
    { x: -420, y: 1420 },
  );
  gb.chain([condEdit.yes, editApi, waitAfterEdit, condEditOk.condId]);

  // If Discord PATCH edit failed: check permanent Discord error codes before retrying:
  // - 10008/50005/50035 (deleted/uneditable message, channel still writable): proceed to channel notice + accounting log.
  // - 10003/10004/50001/50013/50024/50083 (deleted/archived/inaccessible channel): skip dead-channel notice and jump straight to accounting log (or immediate ack ok:true for expired, zero retries).
  // - Transient errors (5xx/429/network): immediately ack ok:false with Discord code so Cloudflare DO retries cleanly.
  const condEditDeleted = gb.cmp(
    'sp_cond_edit_deleted',
    '{sp_edit.response.code}',
    DISCORD_PERMANENT_MSG_ERR_REGEX,
    'matches_pattern',
    { ignoreCase: false },
    { x: -660, y: 1740 },
  );
  gb.link(condEditOk.no, condEditDeleted.condId);

  const condEditChDeleted = gb.cmp(
    'sp_cond_edit_ch_deleted',
    '{sp_edit.response.code}',
    DISCORD_PERMANENT_CH_ERR_REGEX,
    'matches_pattern',
    { ignoreCase: false },
    { x: -860, y: 2060 },
  );
  gb.link(condEditDeleted.no, condEditChDeleted.condId);

  const ackFailApi = apiAction(
    gb,
    'sp_ack_fail_api',
    'sp_ack_fail',
    'POST',
    `${BACKEND_BASE}/api/sepay/discord-jobs/{sync_job.response.job_id}/ack?bg=1`,
    '{"ok":false,"error":"DISCORD_EDIT_FAILED:{sp_edit.response.code}"}',
    { x: -1080, y: 2380 },
    { jsonSafeVariables: true, replaceURL: true, failOnError: false },
  );
  gb.link(condEditChDeleted.no, ackFailApi);

  // Step 3b: Converging Channel Notice (`POST`, with 1x transient retry unless permanent channel/form error)
  const condNotice = gb.cmp(
    'sp_cond_notice',
    '{sync_job.response.has_channel_notice}',
    'true',
    'equal_to',
    { ignoreCase: true },
    { x: 0, y: 2060 },
  );
  gb.link(condEditOk.yes, condNotice.condId);
  gb.link(condEditDeleted.yes, condNotice.condId);
  gb.link(condEdit.no, condNotice.condId);

  const noticeApi = discordRestAction(
    gb,
    'sp_notice_api',
    'sp_notice',
    'POST',
    'https://discord.com/api/v10/channels/{sync_job.response.channel_id}/messages',
    '{sync_job.response.channel_notice_payload_json}',
    { x: -240, y: 2380 },
  );
  const waitAfterNotice = waitOneSecond(gb, 'sp_wait_after_notice', { x: -240, y: 2560 });
  const condNoticeOk = gb.cmp(
    'sp_cond_notice_ok',
    '{sp_notice.response.id}',
    SNOWFLAKE_DIGITS_REGEX,
    'matches_pattern',
    { ignoreCase: false },
    { x: -240, y: 2740 },
  );
  gb.chain([condNotice.yes, noticeApi, waitAfterNotice, condNoticeOk.condId]);

  const condNoticePerm = gb.cmp(
    'sp_cond_notice_perm',
    '{sp_notice.response.code}',
    DISCORD_PERMANENT_NOTICE_ERR_REGEX,
    'matches_pattern',
    { ignoreCase: false },
    { x: -480, y: 3060 },
  );
  gb.link(condNoticeOk.no, condNoticePerm.condId);

  const waitNoticeRetry = waitOneSecond(gb, 'sp_wait_notice_retry', { x: -720, y: 3380 });
  const noticeRetryApi = discordRestAction(
    gb,
    'sp_notice_retry_api',
    'sp_notice_retry',
    'POST',
    'https://discord.com/api/v10/channels/{sync_job.response.channel_id}/messages',
    '{sync_job.response.channel_notice_payload_json}',
    { x: -720, y: 3560 },
  );
  const waitAfterNoticeRetry = waitOneSecond(gb, 'sp_wait_after_notice_retry', { x: -720, y: 3740 });
  gb.chain([condNoticePerm.no, waitNoticeRetry, noticeRetryApi, waitAfterNoticeRetry]);

  // Step 3c: Converging Accounting Log (`POST`)
  const condAcct = gb.cmp(
    'sp_cond_acct',
    '{sync_job.response.has_accounting_log}',
    'true',
    'equal_to',
    { ignoreCase: true },
    { x: 0, y: 3960 },
  );
  gb.link(condNoticeOk.yes, condAcct.condId);
  gb.link(condNoticePerm.yes, condAcct.condId);
  gb.link(waitAfterNoticeRetry, condAcct.condId);
  gb.link(condNotice.no, condAcct.condId);
  gb.link(condEditChDeleted.yes, condAcct.condId);

  const acctApi = discordRestAction(
    gb,
    'sp_acct_api',
    'sp_acct',
    'POST',
    'https://discord.com/api/v10/channels/{sync_job.response.accounting_channel_id}/messages',
    '{sync_job.response.accounting_payload_json}',
    { x: -240, y: 4280 },
  );
  const waitAfterAcct = waitOneSecond(gb, 'sp_wait_after_acct', { x: -240, y: 4460 });
  const condAcctOk = gb.cmp(
    'sp_cond_acct_ok',
    '{sp_acct.response.id}',
    SNOWFLAKE_DIGITS_REGEX,
    'matches_pattern',
    { ignoreCase: false },
    { x: -240, y: 4640 },
  );
  gb.chain([condAcct.yes, acctApi, waitAfterAcct, condAcctOk.condId]);

  // Whenever #thanh-toan accounting POST fails (429/5xx/network), ALWAYS ack ok:false with
  // accounting_only_retry:true so Cloudflare DO strips edit/notice payloads on this outbox row
  // and safely retries ONLY #thanh-toan with exponential backoff (zero duplicate channel pings/edits!).
  const ackAcctFailApi = apiAction(
    gb,
    'sp_ack_acct_fail_api',
    'sp_ack_acct_fail',
    'POST',
    `${BACKEND_BASE}/api/sepay/discord-jobs/{sync_job.response.job_id}/ack?bg=1`,
    '{"ok":false,"error":"DISCORD_ACCT_LOG_FAILED:{sp_acct.response.code}","accounting_only_retry":true}',
    { x: -640, y: 4960 },
    { jsonSafeVariables: true, replaceURL: true, failOnError: false },
  );
  gb.link(condAcctOk.no, ackAcctFailApi);

  // Step 3d: Converging Success Ack (`POST /api/sepay/discord-jobs/{job_id}/ack?bg=1`, with 1x Wait 2s retry to prevent 90s stale-claim duplicates)
  const ackApi = apiAction(
    gb,
    'sp_ack_api',
    'sp_ack',
    'POST',
    `${BACKEND_BASE}/api/sepay/discord-jobs/{sync_job.response.job_id}/ack?bg=1`,
    '{"ok":true}',
    { x: 0, y: 4960 },
    { jsonSafeVariables: true, replaceURL: true, failOnError: false },
  );
  gb.link(condAcctOk.yes, ackApi);
  gb.link(condAcct.no, ackApi);

  const condAckOk = gb.cmp(
    'sp_cond_ack_ok',
    '{sp_ack.response.ok}',
    'true',
    'equal_to',
    { ignoreCase: true },
    { x: 0, y: 5140 },
  );
  gb.link(ackApi, condAckOk.condId);

  const waitAckRetry = waitSeconds(gb, 'sp_wait_ack_retry', '2', { x: 240, y: 5460 });
  const ackRetryApi = apiAction(
    gb,
    'sp_ack_retry_api',
    'sp_ack_retry',
    'POST',
    `${BACKEND_BASE}/api/sepay/discord-jobs/{sync_job.response.job_id}/ack?bg=1`,
    '{"ok":true}',
    { x: 240, y: 5640 },
    { jsonSafeVariables: true, replaceURL: true, failOnError: false },
  );
  gb.chain([condAckOk.no, waitAckRetry, ackRetryApi]);

  const elements = stampValidatedAllNodes(gb.elements());
  return {
    name: SEPAY_SYNC_EVENT_NAME,
    kind: 'event',
    event_type: 'webhookExecuted',
    webhookId: SEPAY_WEBHOOK_ID,
    guild_id: SUMI_GUILD_ID,
    groupId: QR_GROUP_ID,
    enabled: true,
    elements,
  };
}

// ============================================================================
// 3. Offline Validation, Plan Builder & Post-Save Cloud Audit
// ============================================================================
function decompressBotGhostTree(entry) {
  if (Array.isArray(entry?.elements)) return entry.elements;
  if (!entry?.compressed_tree) return null;
  const raw = LZString.decompressFromBase64(entry.compressed_tree);
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : parsed?.elements || null;
}

export function loadOfflineInventorySnapshot() {
  for (const candidate of DEFAULT_OFFLINE_BACKUPS) {
    if (fs.existsSync(candidate)) {
      try {
        const raw = JSON.parse(fs.readFileSync(candidate, 'utf8'));
        const inv = raw.slash ? raw : { slash: Object.values(raw.commands || {}), event: [], custom: [] };
        return { path: candidate, inventory: inv };
      } catch {
        // Try next backup candidate
      }
    }
  }
  return { path: null, inventory: { slash: [], event: [], custom: [] } };
}

function validateGraphStrict(els, label) {
  const errs = [];
  const vgErrs = validateGraph(els);
  if (vgErrs.length) errs.push(`[${label}] validateGraph: ${vgErrs.join('; ')}`);

  for (const el of els) {
    if (!el || el.source) continue;
    if (el.data?.validated !== true || el.data?.data?.validated !== true) {
      errs.push(`[${label}] Node ${el.id} missing validated: true`);
    }
    if (el.type === 'conditionChild') {
      const cd = el.data?.data;
      if (cd && (cd.type === 'matches_pattern' || cd.type === 'not_matches_pattern')) {
        const rErrs = validateRegexSafety(cd.comparison_value);
        if (rErrs.length) errs.push(`[${label}] Regex error on ${el.id}: ${rErrs.join('; ')}`);
      }
    }
  }

  let comp = '';
  try {
    const strict = assertStrictBotGhostGraph({ elements: els }, label);
    comp = strict.comp;
  } catch (e) {
    errs.push(e?.message || String(e));
  }
  return { errs, comp };
}

export function buildSepayQrBotGhostPlan(inventory = null) {
  const resolvedInv = inventory || loadOfflineInventorySnapshot().inventory || { slash: [], event: [], custom: [] };
  const validationErrors = [];

  const qrRaw = buildQrAutoCommand();
  const syncRaw = buildSepayQrSyncWebhookEvent();

  const qrResolved = stampValidatedAllNodes(
    sanitizeResolvedNodeOptions(resolveNodeOptionsFromInventory(qrRaw.elements, resolvedInv)),
  );
  const syncResolved = stampValidatedAllNodes(
    sanitizeResolvedNodeOptions(resolveNodeOptionsFromInventory(syncRaw.elements, resolvedInv)),
  );

  const qrCheck = validateGraphStrict(qrResolved, '/qr (SePay Auto-QR)');
  const syncCheck = validateGraphStrict(syncResolved, `${SEPAY_SYNC_EVENT_NAME} (webhookExecuted)`);
  validationErrors.push(...qrCheck.errs, ...syncCheck.errs);

  const existingQr = (resolvedInv.slash || []).find((c) => c?.name === 'qr');
  const existingSync = (resolvedInv.event || []).find((e) => e?.name === SEPAY_SYNC_EVENT_NAME);

  const qrItem = {
    ...qrRaw,
    groupId: existingQr?.groupId || QR_GROUP_ID,
    elements: qrResolved,
    allowCreate: true,
    strictSymbols: true,
    compressedKb: Number((qrCheck.comp.length / 1024).toFixed(2)),
    reason: existingQr ? 'upgrade-qr-sepay-auto' : 'create-qr-sepay-auto',
  };

  const syncItem = {
    ...syncRaw,
    groupId: existingSync?.groupId || QR_GROUP_ID,
    elements: syncResolved,
    allowCreate: true,
    strictSymbols: true,
    compressedKb: Number((syncCheck.comp.length / 1024).toFixed(2)),
    reason: existingSync ? 'update-sepay-qr-sync-webhook' : 'create-sepay-qr-sync-webhook',
  };

  return {
    ok: validationErrors.length === 0,
    qrItem,
    syncItem,
    validationErrors,
    summary: {
      qr: {
        name: qrItem.name,
        kind: qrItem.kind,
        groupId: qrItem.groupId,
        elements: qrItem.elements.length,
        compressedKb: qrItem.compressedKb,
        allowedRolesCount: QR_ALLOWED_ROLES.length,
        reason: qrItem.reason,
      },
      syncEvent: {
        name: syncItem.name,
        kind: syncItem.kind,
        event_type: syncItem.event_type,
        webhookId: syncItem.webhookId,
        guild_id: syncItem.guild_id,
        groupId: syncItem.groupId,
        elements: syncItem.elements.length,
        compressedKb: syncItem.compressedKb,
        reason: syncItem.reason,
      },
    },
  };
}

export function verifyPostSaveSepayInventory(postInv) {
  const qrEntry = (postInv?.slash || []).find((c) => c?.name === 'qr');
  const syncEntry = (postInv?.event || []).find((e) => e?.name === SEPAY_SYNC_EVENT_NAME);

  const qrEls = qrEntry ? decompressBotGhostTree(qrEntry) : null;
  const syncEls = syncEntry ? decompressBotGhostTree(syncEntry) : null;

  if (!Array.isArray(qrEls) || qrEls.length === 0) {
    throw new Error('Post-save audit failed: /qr missing or failed LZ decompressFromBase64');
  }
  if (!Array.isArray(syncEls) || syncEls.length === 0) {
    throw new Error(`Post-save audit failed: "${SEPAY_SYNC_EVENT_NAME}" missing or failed LZ decompressFromBase64`);
  }

  const qrVal = validateGraphStrict(qrEls, 'post-audit:/qr');
  const syncVal = validateGraphStrict(syncEls, `post-audit:${SEPAY_SYNC_EVENT_NAME}`);
  if (qrVal.errs.length || syncVal.errs.length) {
    throw new Error(
      `Post-save LZ graph audit failed: ${[...qrVal.errs, ...syncVal.errs].join(' | ')}`,
    );
  }

  const qrRoot = qrEls.find((e) => e.id === 'root');
  const qrRoles = qrRoot?.data?.data?.permissions?.allowed_roles || [];
  const expectedRoleIds = new Set(QR_ALLOWED_ROLES.map((r) => r.id));
  const actualRoleIds = new Set(qrRoles.map((r) => String(r?.id || '')).filter(Boolean));
  for (const id of expectedRoleIds) {
    if (!actualRoleIds.has(id)) {
      throw new Error(`Post-save audit failed: /qr missing preserved allowed_role ${id}`);
    }
  }
  if (actualRoleIds.size !== expectedRoleIds.size || qrRoles.length !== expectedRoleIds.size) {
    const extraRoles = qrRoles
      .map((r) => String(r?.id || r?.name || 'unknown'))
      .filter((id) => !expectedRoleIds.has(id));
    throw new Error(
      `Post-save audit failed: /qr allowed_roles must match exact ${expectedRoleIds.size} roles (got ${qrRoles.length}; unexpected: ${extraRoles.join(', ') || 'duplicate/empty'})`,
    );
  }

  const qrOpts = new Map(
    qrEls.filter((e) => e.type === 'option').map((e) => [e.data?.data?.name, e.data?.data]),
  );
  if (
    qrOpts.get('so_tien')?.required !== true ||
    qrOpts.get('channel')?.required !== false ||
    qrOpts.get('ghi_chu')?.required !== false
  ) {
    throw new Error('Post-save audit failed: /qr slash options mismatch (expected so_tien required, channel & ghi_chu optional)');
  }

  const qrSendNode = qrEls.find((e) => e.id === 'qr_send_api');
  if (qrSendNode?.data?.data?.request_options?.options?.jsonSafeVariables !== false) {
    throw new Error('Post-save audit failed: qr_send_api must keep jsonSafeVariables === false');
  }
  const qrWaitNode = qrEls.find((e) => e.id === 'qr_wait_1s');
  if (qrWaitNode) {
    throw new Error('Post-save audit failed: /qr must NOT include blocking qr_wait_1s before qr_bind_api / qr_done_msg');
  }
  const qrBindNode = qrEls.find((e) => e.id === 'qr_bind_api');
  if (!qrBindNode || qrBindNode?.data?.data?.type !== 'api_action') {
    throw new Error('Post-save audit failed: /qr missing qr_bind_api');
  }
  const qrBindRetryNode = qrEls.find((e) => e.id === 'qr_bind_retry_api');
  const qrBindErrNode = qrEls.find((e) => e.id === 'qr_bind_err_msg');
  if (!qrBindRetryNode || !qrBindErrNode) {
    throw new Error('Post-save audit failed: /qr missing qr_bind_retry_api or qr_bind_err_msg guard');
  }

  const syncRoot = syncEls.find((e) => e.id === 'root');
  const syncEventType = syncRoot?.data?.data?.type || null;
  const syncWebhookId = syncRoot?.data?.data?.webhookId || null;
  const syncGuildId = syncRoot?.data?.data?.guild_id || null;
  if (syncEventType !== 'webhookExecuted' || syncWebhookId !== SEPAY_WEBHOOK_ID || syncGuildId !== SUMI_GUILD_ID) {
    throw new Error(
      `Post-save audit failed: SePay QR Sync root mismatch (type=${syncEventType}, webhookId=${syncWebhookId}, guild_id=${syncGuildId})`,
    );
  }

  for (const rawNodeId of ['sp_edit_api', 'sp_notice_api', 'sp_notice_retry_api', 'sp_acct_api']) {
    const node = syncEls.find((e) => e.id === rawNodeId);
    if (node?.data?.data?.request_options?.options?.jsonSafeVariables !== false) {
      throw new Error(`Post-save audit failed: ${rawNodeId} must keep jsonSafeVariables === false`);
    }
  }
  for (const waitId of ['sp_wait_after_edit', 'sp_wait_after_notice', 'sp_wait_notice_retry', 'sp_wait_after_notice_retry', 'sp_wait_after_acct']) {
    const w = syncEls.find((e) => e.id === waitId);
    if (w?.data?.data?.type !== 'wait_action' || String(w?.data?.data?.seconds) !== '1') {
      throw new Error(`Post-save audit failed: missing 1s Wait block ${waitId}`);
    }
  }
  const ackRetryWait = syncEls.find((e) => e.id === 'sp_wait_ack_retry');
  if (ackRetryWait?.data?.data?.type !== 'wait_action' || String(ackRetryWait?.data?.data?.seconds) !== '2') {
    throw new Error('Post-save audit failed: missing 2s Wait block sp_wait_ack_retry');
  }
  const ackRetryApiNode = syncEls.find((e) => e.id === 'sp_ack_retry_api');
  if (!ackRetryApiNode || !String(ackRetryApiNode?.data?.data?.request_options?.rawBody || '').includes('"ok":true')) {
    throw new Error('Post-save audit failed: SePay QR Sync missing sp_ack_retry_api');
  }
  const ackFailNode = syncEls.find((e) => e.id === 'sp_ack_fail_api');
  if (!ackFailNode || !String(ackFailNode?.data?.data?.request_options?.rawBody || '').includes('"ok":false')) {
    throw new Error('Post-save audit failed: SePay QR Sync missing sp_ack_fail_api retry ack');
  }
  const editDeletedYes = syncEls.find((e) => e.id === 'sp_cond_edit_deleted_yes');
  if (
    editDeletedYes?.data?.data?.type !== 'matches_pattern'
    || String(editDeletedYes?.data?.data?.comparison_value) !== DISCORD_PERMANENT_MSG_ERR_REGEX
  ) {
    throw new Error('Post-save audit failed: SePay QR Sync missing sp_cond_edit_deleted permanent message-error regex guard');
  }
  const editChDeletedYes = syncEls.find((e) => e.id === 'sp_cond_edit_ch_deleted_yes');
  if (
    editChDeletedYes?.data?.data?.type !== 'matches_pattern'
    || String(editChDeletedYes?.data?.data?.comparison_value) !== DISCORD_PERMANENT_CH_ERR_REGEX
  ) {
    throw new Error('Post-save audit failed: SePay QR Sync missing sp_cond_edit_ch_deleted permanent channel-error regex guard');
  }
  const ackAcctFailNode = syncEls.find((e) => e.id === 'sp_ack_acct_fail_api');
  if (
    !ackAcctFailNode
    || !String(ackAcctFailNode?.data?.data?.request_options?.rawBody || '').includes('"DISCORD_ACCT_LOG_FAILED:')
    || !String(ackAcctFailNode?.data?.data?.request_options?.rawBody || '').includes('"accounting_only_retry":true')
  ) {
    throw new Error('Post-save audit failed: SePay QR Sync missing sp_ack_acct_fail_api accounting_only_retry ack');
  }

  let webhooksEnabled = null;
  let hasSepayWebhook = null;
  if (postInv?.webhooks && typeof postInv.webhooks === 'object') {
    webhooksEnabled = postInv.webhooks.enabled === true;
    const whList = Array.isArray(postInv.webhooks.webhooks) ? postInv.webhooks.webhooks : [];
    hasSepayWebhook = whList.some((w) => w && w.id === SEPAY_WEBHOOK_ID);
    if (!webhooksEnabled || !hasSepayWebhook) {
      throw new Error(
        `Post-save audit failed: BotGhost webhooks module not enabled or missing ${SEPAY_WEBHOOK_ID} (enabled=${webhooksEnabled}, hasSepayWebhook=${hasSepayWebhook})`,
      );
    }
  }

  return {
    qrElements: qrEls.length,
    qrGroupId: qrEntry.groupId || null,
    qrRolesCount: qrRoles.length,
    syncElements: syncEls.length,
    syncEventType,
    syncWebhookId,
    syncGuildId,
    webhooksEnabled,
    hasSepayWebhook,
  };
}

// ============================================================================
// 4. Hardened Live CDP Webhook Inspection, Module Enablement & Deployer
//    (STRICT: NEVER prints or returns webhook keys/tokens/secrets!)
// ============================================================================
export async function inspectLiveWebhooksViaCDP() {
  const raw = await cdpEval(
    `(() => {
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
      const wh = store.getState().data?.bot?.commands?.webhooks || {};
      let listKey = 'webhooks';
      let containerKind = 'array';
      let containerVal = [];
      for (const k of ['webhooks', 'hooks', 'items', 'events']) {
        if (Array.isArray(wh[k])) {
          listKey = k;
          containerKind = 'array';
          containerVal = wh[k];
          break;
        }
        if (wh[k] && typeof wh[k] === 'object') {
          listKey = k;
          containerKind = 'object';
          containerVal = wh[k];
          break;
        }
      }
      const normalized = containerKind === 'array'
        ? containerVal.map(w => ({ id: w?.id || null, name: w?.name || null }))
        : Object.entries(containerVal).map(([k, w]) => ({ id: w?.id || k, name: w?.name || null }));
      return JSON.stringify({
        enabled: wh.enabled === true,
        listKey,
        containerKind,
        webhookCount: normalized.length,
        hasSepayWebhook: normalized.some(w => w && w.id === ${JSON.stringify(SEPAY_WEBHOOK_ID)}),
        webhooks: normalized,
      });
    })()`,
    CDP_TIMEOUT_MS,
  );
  return JSON.parse(raw);
}

export async function ensureSepayWebhookModuleEnabledViaCDP({
  id = SEPAY_WEBHOOK_ID,
  name = SEPAY_WEBHOOK_NAME,
} = {}) {
  const payloadJson = JSON.stringify({ id, name });
  const browserFn = (specStr) => {
    const spec = JSON.parse(specStr);
    const rootEl = document.getElementById('root') || document.body;
    const rk = Object.keys(rootEl).find(
      (k) => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'),
    );
    if (!rk) return { ok: false, error: 'No react root' };
    const q = [rootEl[rk]];
    const seen = new Set();
    let store = null;
    let cb = null;
    while (q.length) {
      const n = q.shift();
      if (!n || seen.has(n)) continue;
      seen.add(n);
      if (!store && (n.memoizedProps?.store?.getState || n.stateNode?.getState)) {
        store = n.memoizedProps?.store || n.stateNode;
      }
      if (
        !cb &&
        n.stateNode &&
        typeof n.stateNode.validateSave === 'function' &&
        typeof n.stateNode.buildCommand === 'function'
      ) {
        cb = n.stateNode;
      }
      if (store && cb) break;
      if (n.child) q.push(n.child);
      if (n.sibling) q.push(n.sibling);
    }
    if (!store) return { ok: false, error: 'Missing Redux store' };

    const curMod = store.getState().data?.bot?.commands?.webhooks || { enabled: false, webhooks: [] };
    let listKey = 'webhooks';
    let containerKind = 'array';
    for (const k of ['webhooks', 'hooks', 'items', 'events']) {
      if (Array.isArray(curMod[k])) {
        listKey = k;
        containerKind = 'array';
        break;
      }
      if (curMod[k] && typeof curMod[k] === 'object') {
        listKey = k;
        containerKind = 'object';
        break;
      }
    }

    let nextContainer;
    if (containerKind === 'object') {
      nextContainer = { ...curMod[listKey] };
      const existingEntry = Object.entries(nextContainer).find(
        ([k, v]) => k === spec.id || (v && v.id === spec.id),
      );
      if (existingEntry) {
        const [ek, ev] = existingEntry;
        nextContainer[ek] = {
          ...(ev && typeof ev === 'object' ? ev : {}),
          id: spec.id,
          name: (ev && ev.name) || spec.name,
        };
      } else {
        nextContainer[spec.id] = { id: spec.id, name: spec.name };
      }
    } else {
      const nextList = Array.isArray(curMod[listKey])
        ? curMod[listKey].map((item) => (item && typeof item === 'object' ? { ...item } : item))
        : [];
      const idx = nextList.findIndex((w) => w && w.id === spec.id);
      if (idx >= 0) {
        nextList[idx] = { ...nextList[idx], id: spec.id, name: nextList[idx].name || spec.name };
      } else {
        nextList.push({ id: spec.id, name: spec.name });
      }
      nextContainer = nextList;
    }

    const nextMod = { ...curMod, enabled: true, [listKey]: nextContainer };
    if (cb?.props?.setBotModule) {
      cb.props.setBotModule({ module: 'webhooks', module_data: nextMod });
    } else {
      store.dispatch({
        type: 'SET_BOT_MODULE',
        payload: { module: 'webhooks', module_data: nextMod },
      });
    }

    const postWh = store.getState().data?.bot?.commands?.webhooks || {};
    const postContainer = postWh[listKey];
    const postList = Array.isArray(postContainer)
      ? postContainer
      : (postContainer && typeof postContainer === 'object' ? Object.entries(postContainer).map(([k, v]) => ({ id: v?.id || k, name: v?.name || null })) : []);
    const hasSepayWebhook = postList.some((w) => w && w.id === spec.id);
    return {
      ok: postWh.enabled === true && hasSepayWebhook,
      enabled: postWh.enabled === true,
      hasSepayWebhook,
      webhookCount: postList.length,
    };
  };

  const expr = `(${browserFn.toString()})(${JSON.stringify(payloadJson)})`;
  const res = await cdpEval(expr, CDP_TIMEOUT_MS);
  if (!res?.ok) {
    throw new Error(`Failed enabling BotGhost webhooks module: ${JSON.stringify(res)}`);
  }
  return res;
}

export async function scanSepayInventoryViaCDP() {
  const inv = await scanBotGhostInventory();
  const webhooks = await inspectLiveWebhooksViaCDP();
  return {
    ...inv,
    webhooks,
  };
}

export function runOfflineDryRunValidation(inventoryOverride = null) {
  const snap = inventoryOverride
    ? { path: null, inventory: inventoryOverride }
    : loadOfflineInventorySnapshot();
  const plan = buildSepayQrBotGhostPlan(snap.inventory);
  if (!plan.ok) {
    throw new Error(`SePay BotGhost offline validation failed: ${plan.validationErrors.join(' | ')}`);
  }
  return {
    ok: true,
    mode: 'offline-dry-run',
    backup_source: snap.path,
    validationErrors: plan.validationErrors,
    summary: plan.summary,
  };
}

export async function runLiveDryRunViaCDP({ deps = {} } = {}) {
  const ensureBuilderFn = deps.ensureBuilderMountedFn || ensureBuilderMounted20s;
  const scanInventoryFn = deps.scanInventoryFn || scanSepayInventoryViaCDP;

  await ensureBuilderFn();
  const liveInventory = await scanInventoryFn();
  const plan = buildSepayQrBotGhostPlan(liveInventory);
  if (!plan.ok) {
    throw new Error(`SePay BotGhost live --dry-run validation failed: ${plan.validationErrors.join(' | ')}`);
  }
  const existingQr = (liveInventory.slash || []).find((c) => c?.name === 'qr');
  const existingSync = (liveInventory.event || []).find((e) => e?.name === SEPAY_SYNC_EVENT_NAME);

  return {
    ok: true,
    mode: 'live-cdp-dry-run',
    botId: liveInventory.botId || null,
    last_save: liveInventory.last_save || null,
    liveQrFound: Boolean(existingQr),
    liveQrGroupId: existingQr?.groupId || null,
    liveSyncFound: Boolean(existingSync),
    webhooks: liveInventory.webhooks || null,
    summary: plan.summary,
  };
}

export async function applySepayQrViaLiveCDP({
  backupOutPath = DEFAULT_SEPAY_BACKUP_OUT_PATH,
  deps = {},
} = {}) {
  const ensureBuilderFn = deps.ensureBuilderMountedFn || ensureBuilderMounted20s;
  const scanInventoryFn = deps.scanInventoryFn || scanSepayInventoryViaCDP;
  const enableWebhookModuleFn = deps.enableWebhookModuleFn || ensureSepayWebhookModuleEnabledViaCDP;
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

  const plan = buildSepayQrBotGhostPlan(preInventory);
  if (!plan.ok) {
    throw new Error(`SePay BotGhost live plan validation failed: ${plan.validationErrors.join(' | ')}`);
  }

  let webhookModuleState = await enableWebhookModuleFn({
    id: SEPAY_WEBHOOK_ID,
    name: SEPAY_WEBHOOK_NAME,
  });

  const isLiveCdpRun = !deps.deployItemFn;
  const maxAttempts = Number.isInteger(deps.maxAttempts) && deps.maxAttempts >= 1
    ? deps.maxAttempts
    : (isLiveCdpRun ? 3 : 1);
  const retryDelayBaseMs = Number.isFinite(deps.retryDelayMs) && deps.retryDelayMs >= 0
    ? deps.retryDelayMs
    : (isLiveCdpRun ? 2500 : 0);

  const deployWithRetry = async (item, label, { ensureWebhookEnabled = false } = {}) => {
    let res = null;
    let lastErr = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await ensureBuilderFn();
        if (ensureWebhookEnabled || attempt > 1) {
          webhookModuleState = await enableWebhookModuleFn({
            id: SEPAY_WEBHOOK_ID,
            name: SEPAY_WEBHOOK_NAME,
          });
        }
        res = await deployItemFn(item);
        if (res?.ok) break;
        lastErr = new Error(`Failed saving ${label}: ${JSON.stringify(res)}`);
      } catch (err) {
        lastErr = err;
      }
      if (attempt < maxAttempts && retryDelayBaseMs > 0) {
        await new Promise((r) => setTimeout(r, retryDelayBaseMs * attempt));
      }
    }
    if (!res?.ok) throw lastErr || new Error(`Failed saving ${label}: ${JSON.stringify(res)}`);
    if (isLiveCdpRun) {
      await new Promise((r) => setTimeout(r, 750));
    }
    return res;
  };

  const savedQr = await deployWithRetry(plan.qrItem, 'command /qr');
  const savedSync = await deployWithRetry(plan.syncItem, `event ${SEPAY_SYNC_EVENT_NAME}`, {
    ensureWebhookEnabled: true,
  });

  await ensureBuilderFn();
  const postInventory = await scanInventoryFn();
  const audit = verifyPostSaveSepayInventory(postInventory);

  return {
    ok: true,
    mode: 'live-cdp-apply',
    backup_saved_to: backupOutPath,
    webhooks: {
      enabled: Boolean(webhookModuleState?.enabled),
      hasSepayWebhook: Boolean(webhookModuleState?.hasSepayWebhook),
      webhookCount: Number(webhookModuleState?.webhookCount || 0),
    },
    saved_qr: {
      ok: savedQr.ok,
      name: savedQr.name,
      probText: savedQr.probText,
      canSave: savedQr.canSave,
      builderSaveRequired: savedQr.builderSaveRequired,
      decompressedCount: savedQr.decompressedCount,
    },
    saved_sync: {
      ok: savedSync.ok,
      name: savedSync.name,
      probText: savedSync.probText,
      canSave: savedSync.canSave,
      builderSaveRequired: savedSync.builderSaveRequired,
      decompressedCount: savedSync.decompressedCount,
    },
    audit,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const isApply = args.includes('--apply');
  const isLiveDryRun = args.includes('--dry-run');
  const hasExplicitOffline = args.includes('--offline-dry-run');
  const activeModes = [isApply, isLiveDryRun, hasExplicitOffline].filter(Boolean).length;

  if (activeModes > 1) {
    throw new Error('Conflicting CLI flags: pass only one of --offline-dry-run, --dry-run, or --apply');
  }

  if (isApply) {
    const result = await applySepayQrViaLiveCDP();
    console.log('[deploy_sepay_qr_botghost] LIVE CDP --apply PASSED:');
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (isLiveDryRun) {
    const result = await runLiveDryRunViaCDP();
    console.log('[deploy_sepay_qr_botghost] LIVE CDP --dry-run PASSED:');
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const result = runOfflineDryRunValidation();
  console.log('[deploy_sepay_qr_botghost] OFFLINE DRY-RUN VALIDATION PASSED:');
  console.log(JSON.stringify(result, null, 2));
}

const isDirectCli = (() => {
  if (!process.argv[1]) return false;
  const argPath = path.resolve(process.argv[1]);
  const selfPath = path.resolve(__filename);
  return process.platform === 'win32'
    ? argPath.toLowerCase() === selfPath.toLowerCase()
    : argPath === selfPath;
})();

if (isDirectCli) {
  main().catch((err) => {
    console.error('[deploy_sepay_qr_botghost] FATAL:', err?.message || err);
    process.exitCode = 1;
  });
}
