import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';

import {
  BACKEND_BASE,
  QR_GROUP_ID,
  SEPAY_WEBHOOK_ID,
  SEPAY_WEBHOOK_NAME,
  SEPAY_SYNC_EVENT_NAME,
  QR_ALLOWED_ROLES,
  buildQrAutoCommand,
  buildSepayQrSyncWebhookEvent,
  buildSepayQrBotGhostPlan,
  verifyPostSaveSepayInventory,
  runLiveDryRunViaCDP,
  applySepayQrViaLiveCDP,
} from '../../scripts/deploy_sepay_qr_botghost.mjs';

import {
  SUMI_GUILD_ID,
  validateGraph,
  validateRegexSafety,
} from '../../scripts/ga_builder_lib.mjs';

import {
  assertStrictBotGhostGraph,
  resolveNodeOptionsFromInventory,
} from '../../scripts/deploy_v2_2_wave5_botghost.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const DEPLOY_SCRIPT_PATH = path.join(ROOT, 'scripts', 'deploy_sepay_qr_botghost.mjs');

const EXPECTED_QR_ALLOWED_ROLES = [
  { id: '1468632899971584234', name: '« Huyết Nguyệt Yêu Hồ »', color: 15598215 },
  { id: '1495111239125438526', name: '« Supporter »', color: 16735702 },
  { id: '1487300505603407942', name: '« Shop »', color: 0 },
  { id: '1487172968105640069', name: '.', color: 0 },
  { id: '1468649836856344689', name: '« Huyễn Chủ »', color: 54527 },
  { id: '1519354498412314785', name: '« Tuyết Nguyệt Yêu Hồ »', color: 11134975 },
  { id: '1521913861660344320', name: 'Sêu sêu đẹp', color: 0 },
  { id: '1027173664069795921', name: '« Huyền Thiên Hồ Sứ »', color: 77190 },
];

function indexGraph(elements) {
  const nodes = new Map();
  const edges = [];
  const outEdges = new Map();
  for (const el of elements) {
    if (el.source && el.target) {
      edges.push(el);
      if (!outEdges.has(el.source)) outEdges.set(el.source, []);
      outEdges.get(el.source).push(el);
    } else {
      nodes.set(el.id, el);
    }
  }
  return { nodes, edges, outEdges };
}

function assertAcyclic(elements, label) {
  const { nodes, outEdges } = indexGraph(elements);
  const state = new Map(); // 0 = unvisited, 1 = visiting, 2 = done
  const dfs = (id) => {
    state.set(id, 1);
    for (const e of outEdges.get(id) || []) {
      const nextState = state.get(e.target) || 0;
      if (nextState === 1) {
        assert.fail(`[${label}] Cycle detected involving edge ${e.source} -> ${e.target}`);
      }
      if (nextState === 0) dfs(e.target);
    }
    state.set(id, 2);
  };
  for (const id of nodes.keys()) {
    if ((state.get(id) || 0) === 0) dfs(id);
  }
}

/**
 * Deterministic BotGhost flow simulator over ReactFlow elements.
 * Executes from `root`, evaluates `comparison` conditions (`equal_to` / `matches_pattern` / `else`),
 * and records every executed `action` node ID in order.
 */
function simulateBotGhostFlow(elements, vars = {}) {
  const { nodes, outEdges } = indexGraph(elements);
  const visitedActions = [];
  const stepLimit = 100;
  let steps = 0;

  const resolveVar = (expr) => {
    if (Object.prototype.hasOwnProperty.call(vars, expr)) {
      return String(vars[expr] ?? '');
    }
    return String(expr ?? '');
  };

  const evaluateCondition = (condNode) => {
    const baseVal = resolveVar(condNode.data?.data?.base_value);
    const childEdges = outEdges.get(condNode.id) || [];
    const childNodes = childEdges.map((e) => nodes.get(e.target)).filter(Boolean);
    let elseNode = null;
    for (const child of childNodes) {
      const cd = child.data?.data;
      if (cd?.type === 'else') {
        elseNode = child;
        continue;
      }
      if (cd?.type === 'equal_to') {
        const cmpVal = String(cd.comparison_value ?? '');
        const matched = cd.ignoreCase
          ? baseVal.toLowerCase() === cmpVal.toLowerCase()
          : baseVal === cmpVal;
        if (matched) return child;
      } else if (cd?.type === 'not') {
        const cmpVal = String(cd.comparison_value ?? '');
        const matched = cd.ignoreCase
          ? baseVal.toLowerCase() !== cmpVal.toLowerCase()
          : baseVal !== cmpVal;
        if (matched) return child;
      } else if (cd?.type === 'matches_pattern') {
        const re = new RegExp(String(cd.comparison_value || '').trim(), cd.ignoreCase ? 'i' : '');
        if (re.test(baseVal)) return child;
      }
    }
    return elseNode;
  };

  let cur = nodes.get('root');
  while (cur) {
    steps += 1;
    assert.ok(steps <= stepLimit, `Flow exceeded ${stepLimit} steps (possible loop)`);

    if (cur.type === 'action') {
      visitedActions.push(cur.id);
    }

    if (cur.type === 'condition') {
      const matchedBranch = evaluateCondition(cur);
      if (!matchedBranch) break;
      const nextEdge = (outEdges.get(matchedBranch.id) || [])[0];
      cur = nextEdge ? nodes.get(nextEdge.target) : null;
      continue;
    }

    const nextEdges = (outEdges.get(cur.id) || []).filter((e) => e.sourceHandle === 'action' || !e.sourceHandle);
    const nextEdge = nextEdges[0];
    cur = nextEdge ? nodes.get(nextEdge.target) : null;
  }

  return visitedActions;
}

function assertBotGhostStandards(spec, label) {
  const els = spec.elements;
  assert.ok(Array.isArray(els) && els.length > 0, `${label} must return non-empty elements`);

  // 1. validateGraph & assertStrictBotGhostGraph (both raw and resolved)
  assert.deepEqual(validateGraph(els), [], `${label} validateGraph must return 0 errors`);
  const strictRaw = assertStrictBotGhostGraph(spec, label);
  assert.ok(strictRaw.comp.length > 0);

  const resolvedEls = resolveNodeOptionsFromInventory(els, { slash: [], event: [], custom: [] });
  assert.deepEqual(validateGraph(resolvedEls), [], `${label} resolved validateGraph must return 0 errors`);
  assertStrictBotGhostGraph({ ...spec, elements: resolvedEls }, `${label}:resolved`);

  // 2. Acyclic DAG
  assertAcyclic(els, label);

  // 3. Every single non-edge node has validated: true (both data.validated & data.data.validated)
  const nodes = els.filter((e) => !e.source);
  for (const n of nodes) {
    assert.equal(n.data?.validated, true, `${label} node ${n.id} must have data.validated === true`);
    assert.equal(n.data?.data?.validated, true, `${label} node ${n.id} must have data.data.validated === true`);
  }

  // 4. Every matches_pattern / not_matches_pattern regex <= 500 chars, zero { or }, valid trimmed RegExp
  for (const n of nodes) {
    if (n.type === 'conditionChild') {
      const cd = n.data?.data;
      if (cd && (cd.type === 'matches_pattern' || cd.type === 'not_matches_pattern')) {
        const pattern = String(cd.comparison_value ?? '');
        assert.ok(pattern.length > 0 && pattern.length <= 500, `${label} regex ${n.id} length out of bounds`);
        assert.equal(/[{}]/.test(pattern), false, `${label} regex ${n.id} must have zero { or } braces`);
        assert.deepEqual(validateRegexSafety(pattern), [], `${label} regex ${n.id} failed validateRegexSafety`);
        assert.doesNotThrow(() => new RegExp(pattern.trim(), 'i'));
      }
    }
  }

  // 5. Security: ZERO hardcoded secrets/tokens in headers or serialized graph
  for (const n of nodes) {
    if (n.type === 'action' && n.data?.data?.type === 'api_action') {
      const req = n.data.data.request_options;
      for (const h of req.headers || []) {
        const k = String(h.key || '').toLowerCase();
        if (k === 'x-api-key') {
          assert.equal(h.value, '{SECRET_SEPAY_EDGE_KEY}', `${label} ${n.id} must use {SECRET_SEPAY_EDGE_KEY}`);
        }
        if (k === 'authorization') {
          assert.equal(h.value, 'Bot {TOKEN_SECRET}', `${label} ${n.id} must use Bot {TOKEN_SECRET}`);
        }
      }
    }
  }
}

test('Task 4 exports match verified live BotGhost constants and deep-frozen 8 QR_ALLOWED_ROLES', () => {
  assert.equal(BACKEND_BASE, 'https://api.thodong.com');
  assert.equal(QR_GROUP_ID, '1780484036329');
  assert.equal(SEPAY_WEBHOOK_ID, 'v9tnaip4tvv6dbqhpx6sm');
  assert.equal(SEPAY_WEBHOOK_NAME, 'SePay');
  assert.equal(SEPAY_SYNC_EVENT_NAME, 'SePay QR Sync');

  assert.equal(Object.isFrozen(QR_ALLOWED_ROLES), true, 'QR_ALLOWED_ROLES array must be frozen');
  assert.equal(QR_ALLOWED_ROLES.length, 8);
  assert.deepEqual(QR_ALLOWED_ROLES, EXPECTED_QR_ALLOWED_ROLES);
  for (const role of QR_ALLOWED_ROLES) {
    assert.equal(Object.isFrozen(role), true, `Role ${role.id} must be deep-frozen`);
  }
});

test('buildQrAutoCommand() produces valid /qr slash graph preserving 8 roles, options, raw/safe JSON modes, Wait 1s pacing, and all 3 execution paths', () => {
  const cmd = buildQrAutoCommand();
  assert.equal(cmd.name, 'qr');
  assert.equal(cmd.kind, 'command');
  assert.equal(cmd.groupId, QR_GROUP_ID);
  assert.equal(cmd.enabled, true);

  assertBotGhostStandards(cmd, '/qr');

  const { nodes } = indexGraph(cmd.elements);
  const root = nodes.get('root');
  assert.equal(root.data.title, 'qr');
  assert.equal(root.data.description, 'Tạo mã QR chuyển khoản tự động (hạn 30p, hỗ trợ 10k/500k/1m)');
  assert.equal(root.data.data.ephemeral, true);
  assert.deepEqual(root.data.data.permissions, {
    allowed_roles: EXPECTED_QR_ALLOWED_ROLES,
    banned_roles: [],
    banned_channels: [],
    banned_users: [],
    required_permissions: [],
  });

  // Options: so_tien (required), channel (optional), ghi_chu (optional)
  const opts = [...nodes.values()].filter((n) => n.type === 'option');
  assert.equal(opts.length, 3);
  const byName = new Map(opts.map((o) => [o.data.data.name, o.data.data]));
  assert.equal(byName.get('so_tien')?.type, 'string');
  assert.equal(byName.get('so_tien')?.required, true);
  assert.equal(byName.get('channel')?.type, 'channel');
  assert.equal(byName.get('channel')?.required, false);
  assert.equal(byName.get('ghi_chu')?.type, 'string');
  assert.equal(byName.get('ghi_chu')?.required, false);

  // API action 1: qr_ord_api (template JSON -> jsonSafeVariables: true)
  const ordApi = nodes.get('qr_ord_api');
  assert.ok(ordApi);
  assert.equal(ordApi.data.data.name, 'qr_ord');
  assert.equal(ordApi.data.data.request_options.method, 'POST');
  assert.equal(ordApi.data.data.request_options.url, 'https://api.thodong.com/api/sepay/orders?bg=1');
  assert.equal(ordApi.data.data.request_options.options.jsonSafeVariables, true);
  assert.equal(ordApi.data.data.request_options.options.replaceBody, true);
  assert.equal(ordApi.data.data.request_options.options.bodyMode, 'raw');
  assert.equal(ordApi.data.data.request_options.options.contentType, 'application/json');
  assert.equal(ordApi.data.data.request_options.options.failOnError, false);
  assert.deepEqual(JSON.parse(ordApi.data.data.request_options.rawBody), {
    so_tien: '{option_so_tien}',
    channel_id: '{channel_id}',
    option_channel: '{option_channel}',
    guild_id: '{server_id}',
    staff_id: '{user_id}',
    staff_name: '{user_displayName}',
    note: '{option_ghi_chu}',
  });

  // API action 2: qr_send_api (pre-built raw JSON -> jsonSafeVariables: false!)
  const sendApi = nodes.get('qr_send_api');
  assert.ok(sendApi);
  assert.equal(sendApi.data.data.name, 'qr_send');
  assert.equal(sendApi.data.data.request_options.method, 'POST');
  assert.equal(
    sendApi.data.data.request_options.url,
    'https://discord.com/api/v10/channels/{qr_ord.response.target_channel_id}/messages',
  );
  assert.equal(sendApi.data.data.request_options.options.jsonSafeVariables, false);
  assert.equal(sendApi.data.data.request_options.options.replaceURL, true);
  assert.equal(sendApi.data.data.request_options.options.replaceBody, true);
  assert.equal(sendApi.data.data.request_options.options.bodyMode, 'raw');
  assert.equal(sendApi.data.data.request_options.options.contentType, 'application/json');
  assert.equal(sendApi.data.data.request_options.options.failOnError, false);
  assert.equal(sendApi.data.data.request_options.rawBody, '{qr_ord.response.discord_message_payload_json}');

  // Wait 1s before qr_bind_api
  const waitNode = nodes.get('qr_wait_1s');
  assert.ok(waitNode);
  assert.equal(waitNode.data.data.type, 'wait_action');
  assert.equal(waitNode.data.data.seconds, '1');
  assert.equal(waitNode.data.data.unit, 'seconds');

  // API action 3: qr_bind_api (template JSON -> jsonSafeVariables: true)
  const bindApi = nodes.get('qr_bind_api');
  assert.ok(bindApi);
  assert.equal(bindApi.data.data.name, 'qr_bind');
  assert.equal(bindApi.data.data.request_options.method, 'PATCH');
  assert.equal(
    bindApi.data.data.request_options.url,
    'https://api.thodong.com/api/sepay/orders/{qr_ord.response.order_code}/message?bg=1',
  );
  assert.equal(bindApi.data.data.request_options.options.jsonSafeVariables, true);
  assert.equal(bindApi.data.data.request_options.options.replaceURL, true);
  assert.equal(bindApi.data.data.request_options.options.replaceBody, true);
  assert.equal(bindApi.data.data.request_options.options.failOnError, false);
  assert.deepEqual(JSON.parse(bindApi.data.data.request_options.rawBody), {
    channel_id: '{qr_send.response.channel_id}',
    message_id: '{qr_send.response.id}',
  });

  // Condition qr_cond_sent checks ^[0-9]+$ with zero {} braces
  const condSentYes = nodes.get('qr_cond_sent_yes');
  assert.ok(condSentYes);
  assert.equal(condSentYes.data.data.type, 'matches_pattern');
  assert.equal(condSentYes.data.data.comparison_value, '^[0-9]+$');

  // Ephemeral replies
  const errMsg = nodes.get('qr_err_msg');
  assert.equal(errMsg.data.data.ephemeral, true);
  assert.ok(errMsg.data.data.message.content.includes('{qr_ord.response.message}'));

  const sendErrMsg = nodes.get('qr_send_err_msg');
  assert.equal(sendErrMsg.data.data.ephemeral, true);
  assert.ok(sendErrMsg.data.data.message.content.includes('<#{qr_ord.response.target_channel_id}>'));

  const doneMsg = nodes.get('qr_done_msg');
  assert.equal(doneMsg.data.data.ephemeral, true);
  const doneContent = doneMsg.data.data.message.content;
  assert.ok(doneContent.includes('<a:pink_verified:1517785671836631231>'));
  assert.ok(doneContent.includes('{qr_ord.response.order_code}'));
  assert.ok(doneContent.includes('{qr_ord.response.amount_formatted}'));
  assert.ok(doneContent.includes('<#{qr_send.response.channel_id}>'));
  assert.ok(doneContent.includes('<t:{qr_ord.response.expires_at_unix}:R>'));

  // Behavioral simulation across all 3 runtime branches
  assert.deepEqual(
    simulateBotGhostFlow(cmd.elements, { '{qr_ord.response.ok}': 'false' }),
    ['qr_ord_api', 'qr_err_msg'],
  );
  assert.deepEqual(
    simulateBotGhostFlow(cmd.elements, {
      '{qr_ord.response.ok}': 'true',
      '{qr_send.response.id}': '',
    }),
    ['qr_ord_api', 'qr_send_api', 'qr_send_err_msg'],
  );
  assert.deepEqual(
    simulateBotGhostFlow(cmd.elements, {
      '{qr_ord.response.ok}': 'true',
      '{qr_send.response.id}': '1582000000000000001',
    }),
    ['qr_ord_api', 'qr_send_api', 'qr_wait_1s', 'qr_bind_api', 'qr_done_msg'],
  );
});

test('buildSepayQrSyncWebhookEvent() uses verified webhookExecuted schema, Wait 1s pacing, raw JSON mode, and routes failed Discord edits to ack ok:false', () => {
  const ev = buildSepayQrSyncWebhookEvent();
  assert.equal(ev.name, SEPAY_SYNC_EVENT_NAME);
  assert.equal(ev.kind, 'event');
  assert.equal(ev.event_type, 'webhookExecuted');
  assert.equal(ev.webhookId, SEPAY_WEBHOOK_ID);
  assert.equal(ev.guild_id, SUMI_GUILD_ID);
  assert.equal(ev.groupId, QR_GROUP_ID);
  assert.equal(ev.enabled, true);

  assertBotGhostStandards(ev, SEPAY_SYNC_EVENT_NAME);

  const { nodes } = indexGraph(ev.elements);
  const root = nodes.get('root');
  assert.equal(root.data.event, true);
  assert.equal(root.data.data.type, 'webhookExecuted');
  assert.equal(root.data.data.webhookId, SEPAY_WEBHOOK_ID);
  assert.equal(root.data.data.guild_id, SUMI_GUILD_ID);

  // Claim API passes {event_job_id}
  const claimApi = nodes.get('sp_claim_api');
  assert.equal(claimApi.data.data.name, 'sync_job');
  assert.equal(claimApi.data.data.request_options.method, 'POST');
  assert.equal(claimApi.data.data.request_options.url, 'https://api.thodong.com/api/sepay/discord-jobs/claim?bg=1');
  assert.equal(claimApi.data.data.request_options.options.jsonSafeVariables, true);
  assert.deepEqual(JSON.parse(claimApi.data.data.request_options.rawBody), {
    job_id: '{event_job_id}',
  });

  // All 3 Discord REST calls use Bot {TOKEN_SECRET} and jsonSafeVariables: false
  const editApi = nodes.get('sp_edit_api');
  assert.equal(editApi.data.data.name, 'sp_edit');
  assert.equal(editApi.data.data.request_options.method, 'PATCH');
  assert.equal(
    editApi.data.data.request_options.url,
    'https://discord.com/api/v10/channels/{sync_job.response.channel_id}/messages/{sync_job.response.message_id}',
  );
  assert.equal(editApi.data.data.request_options.options.jsonSafeVariables, false);
  assert.equal(editApi.data.data.request_options.options.replaceURL, true);
  assert.equal(editApi.data.data.request_options.options.replaceBody, true);
  assert.equal(editApi.data.data.request_options.rawBody, '{sync_job.response.edit_payload_json}');

  const noticeApi = nodes.get('sp_notice_api');
  assert.equal(noticeApi.data.data.name, 'sp_notice');
  assert.equal(noticeApi.data.data.request_options.method, 'POST');
  assert.equal(
    noticeApi.data.data.request_options.url,
    'https://discord.com/api/v10/channels/{sync_job.response.channel_id}/messages',
  );
  assert.equal(noticeApi.data.data.request_options.options.jsonSafeVariables, false);
  assert.equal(noticeApi.data.data.request_options.rawBody, '{sync_job.response.channel_notice_payload_json}');

  const acctApi = nodes.get('sp_acct_api');
  assert.equal(acctApi.data.data.name, 'sp_acct');
  assert.equal(acctApi.data.data.request_options.method, 'POST');
  assert.equal(
    acctApi.data.data.request_options.url,
    'https://discord.com/api/v10/channels/{sync_job.response.accounting_channel_id}/messages',
  );
  assert.equal(acctApi.data.data.request_options.options.jsonSafeVariables, false);
  assert.equal(acctApi.data.data.request_options.rawBody, '{sync_job.response.accounting_payload_json}');

  // Mandatory 1s wait blocks between consecutive Discord REST calls & ack
  for (const waitId of ['sp_wait_after_edit', 'sp_wait_after_notice', 'sp_wait_after_acct']) {
    const w = nodes.get(waitId);
    assert.ok(w, `Missing Wait 1s node ${waitId}`);
    assert.equal(w.data.data.type, 'wait_action');
    assert.equal(w.data.data.seconds, '1');
    assert.equal(w.data.data.unit, 'seconds');
  }

  // Edit verification, 10008 deleted-message guard, accounting-only retry guard, & ack nodes (unique names!)
  const editOkYes = nodes.get('sp_cond_edit_ok_yes');
  assert.equal(editOkYes.data.data.type, 'matches_pattern');
  assert.equal(editOkYes.data.data.comparison_value, '^[0-9]+$');

  const editDeletedYes = nodes.get('sp_cond_edit_deleted_yes');
  assert.ok(editDeletedYes);
  assert.equal(editDeletedYes.data.data.type, 'equal_to');
  assert.equal(editDeletedYes.data.data.comparison_value, '10008');

  const acctOkYes = nodes.get('sp_cond_acct_ok_yes');
  assert.ok(acctOkYes);
  assert.equal(acctOkYes.data.data.type, 'matches_pattern');
  assert.equal(acctOkYes.data.data.comparison_value, '^[0-9]+$');

  const acctNoEditYes = nodes.get('sp_cond_acct_no_edit_yes');
  assert.ok(acctNoEditYes);
  assert.equal(acctNoEditYes.data.data.type, 'not');
  assert.equal(acctNoEditYes.data.data.comparison_value, 'true');

  const acctNoNoticeYes = nodes.get('sp_cond_acct_no_notice_yes');
  assert.ok(acctNoNoticeYes);
  assert.equal(acctNoNoticeYes.data.data.type, 'not');
  assert.equal(acctNoNoticeYes.data.data.comparison_value, 'true');

  const ackOk = nodes.get('sp_ack_api');
  assert.equal(ackOk.data.data.name, 'sp_ack');
  assert.equal(ackOk.data.data.request_options.url, 'https://api.thodong.com/api/sepay/discord-jobs/{sync_job.response.job_id}/ack?bg=1');
  assert.equal(ackOk.data.data.request_options.options.jsonSafeVariables, true);
  assert.deepEqual(JSON.parse(ackOk.data.data.request_options.rawBody), { ok: true });

  const ackFail = nodes.get('sp_ack_fail_api');
  assert.equal(ackFail.data.data.name, 'sp_ack_fail');
  assert.equal(ackFail.data.data.request_options.url, 'https://api.thodong.com/api/sepay/discord-jobs/{sync_job.response.job_id}/ack?bg=1');
  assert.equal(ackFail.data.data.request_options.options.jsonSafeVariables, true);
  assert.deepEqual(JSON.parse(ackFail.data.data.request_options.rawBody), {
    ok: false,
    error: 'DISCORD_EDIT_FAILED',
  });

  const ackAcctFail = nodes.get('sp_ack_acct_fail_api');
  assert.ok(ackAcctFail);
  assert.equal(ackAcctFail.data.data.name, 'sp_ack_acct_fail');
  assert.equal(ackAcctFail.data.data.request_options.url, 'https://api.thodong.com/api/sepay/discord-jobs/{sync_job.response.job_id}/ack?bg=1');
  assert.equal(ackAcctFail.data.data.request_options.options.jsonSafeVariables, true);
  assert.deepEqual(JSON.parse(ackAcctFail.data.data.request_options.rawBody), {
    ok: false,
    error: 'DISCORD_ACCT_LOG_FAILED',
  });

  // Behavioral simulation across all runtime DAG paths
  // 1. No pending job
  assert.deepEqual(
    simulateBotGhostFlow(ev.elements, { '{sync_job.response.has_job}': 'false' }),
    ['sp_claim_api'],
  );

  // 2. Full paid job (edit OK + channel notice + accounting log OK + ack ok:true)
  assert.deepEqual(
    simulateBotGhostFlow(ev.elements, {
      '{sync_job.response.has_job}': 'true',
      '{sync_job.response.has_edit}': 'true',
      '{sp_edit.response.id}': '1582000000000000099',
      '{sync_job.response.has_channel_notice}': 'true',
      '{sync_job.response.has_accounting_log}': 'true',
      '{sp_acct.response.id}': '1582000000000000101',
    }),
    [
      'sp_claim_api',
      'sp_edit_api',
      'sp_wait_after_edit',
      'sp_notice_api',
      'sp_wait_after_notice',
      'sp_acct_api',
      'sp_wait_after_acct',
      'sp_ack_api',
    ],
  );

  // 3. Expired job (edit-only, no notice, no accounting log)
  assert.deepEqual(
    simulateBotGhostFlow(ev.elements, {
      '{sync_job.response.has_job}': 'true',
      '{sync_job.response.has_edit}': 'true',
      '{sp_edit.response.id}': '1582000000000000099',
      '{sync_job.response.has_channel_notice}': 'false',
      '{sync_job.response.has_accounting_log}': 'false',
    }),
    ['sp_claim_api', 'sp_edit_api', 'sp_wait_after_edit', 'sp_ack_api'],
  );

  // 4. Duplicate payment job (accounting log only OK, no edit, no notice)
  assert.deepEqual(
    simulateBotGhostFlow(ev.elements, {
      '{sync_job.response.has_job}': 'true',
      '{sync_job.response.has_edit}': 'false',
      '{sync_job.response.has_channel_notice}': 'false',
      '{sync_job.response.has_accounting_log}': 'true',
      '{sp_acct.response.id}': '1582000000000000102',
    }),
    ['sp_claim_api', 'sp_acct_api', 'sp_wait_after_acct', 'sp_ack_api'],
  );

  // 5. Transient Discord edit failure (e.g. 500) -> MUST ack ok:false for retry and NOT send notice/accounting!
  assert.deepEqual(
    simulateBotGhostFlow(ev.elements, {
      '{sync_job.response.has_job}': 'true',
      '{sync_job.response.has_edit}': 'true',
      '{sp_edit.response.id}': '{sp_edit.response.id}',
      '{sp_edit.response.code}': '500',
      '{sync_job.response.has_channel_notice}': 'true',
      '{sync_job.response.has_accounting_log}': 'true',
    }),
    ['sp_claim_api', 'sp_edit_api', 'sp_wait_after_edit', 'sp_ack_fail_api'],
  );

  // 6. I7c: Permanent Discord 404 code 10008 (Unknown Message — Staff deleted QR card) -> STILL sends notice + accounting + ack ok:true!
  assert.deepEqual(
    simulateBotGhostFlow(ev.elements, {
      '{sync_job.response.has_job}': 'true',
      '{sync_job.response.has_edit}': 'true',
      '{sp_edit.response.id}': '',
      '{sp_edit.response.code}': '10008',
      '{sync_job.response.has_channel_notice}': 'true',
      '{sync_job.response.has_accounting_log}': 'true',
      '{sp_acct.response.id}': '1582000000000000103',
    }),
    [
      'sp_claim_api',
      'sp_edit_api',
      'sp_wait_after_edit',
      'sp_notice_api',
      'sp_wait_after_notice',
      'sp_acct_api',
      'sp_wait_after_acct',
      'sp_ack_api',
    ],
  );

  // 7. I7c: Accounting-only job (duplicate_payment) fails -> routes to sp_ack_acct_fail_api (ok:false) for clean retry!
  assert.deepEqual(
    simulateBotGhostFlow(ev.elements, {
      '{sync_job.response.has_job}': 'true',
      '{sync_job.response.has_edit}': 'false',
      '{sync_job.response.has_channel_notice}': 'false',
      '{sync_job.response.has_accounting_log}': 'true',
      '{sp_acct.response.id}': '',
    }),
    ['sp_claim_api', 'sp_acct_api', 'sp_wait_after_acct', 'sp_ack_acct_fail_api'],
  );

  // 8. I7c: Accounting fails AFTER notice/edit already ran -> completes via sp_ack_api (ok:true) so customer pings are NEVER duplicated!
  assert.deepEqual(
    simulateBotGhostFlow(ev.elements, {
      '{sync_job.response.has_job}': 'true',
      '{sync_job.response.has_edit}': 'false',
      '{sync_job.response.has_channel_notice}': 'true',
      '{sync_job.response.has_accounting_log}': 'true',
      '{sp_acct.response.id}': '',
    }),
    ['sp_claim_api', 'sp_notice_api', 'sp_wait_after_notice', 'sp_acct_api', 'sp_wait_after_acct', 'sp_ack_api'],
  );
  assert.deepEqual(
    simulateBotGhostFlow(ev.elements, {
      '{sync_job.response.has_job}': 'true',
      '{sync_job.response.has_edit}': 'true',
      '{sp_edit.response.id}': '1582000000000000099',
      '{sync_job.response.has_channel_notice}': 'true',
      '{sync_job.response.has_accounting_log}': 'true',
      '{sp_acct.response.id}': '',
    }),
    [
      'sp_claim_api',
      'sp_edit_api',
      'sp_wait_after_edit',
      'sp_notice_api',
      'sp_wait_after_notice',
      'sp_acct_api',
      'sp_wait_after_acct',
      'sp_ack_api',
    ],
  );
});

test('applySepayQrViaLiveCDP (mocked DI) backs up first, enables webhooks, deploys both graphs, runs LZ cloud audit, and leaks zero secrets', async () => {
  const steps = [];
  const planPreview = buildSepayQrBotGhostPlan({ slash: [], event: [], custom: [] });
  assert.equal(planPreview.ok, true);

  const mockSecretKey = 'bg_live_secret_webhook_token_DO_NOT_LOG_999';
  const savedStore = {
    slash: [],
    event: [],
    custom: [],
    webhooks: {
      enabled: false,
      webhooks: [{ id: SEPAY_WEBHOOK_ID, name: SEPAY_WEBHOOK_NAME, key: mockSecretKey }],
    },
  };

  let backupPayload = null;
  const result = await applySepayQrViaLiveCDP({
    backupOutPath: 'C:\\mock\\sepay_backup.json',
    deps: {
      ensureBuilderMountedFn: async () => {
        steps.push('ensureBuilder');
        return { hasStore: true, hasCb: true };
      },
      scanInventoryFn: async () => {
        steps.push('scanInventory');
        return {
          botId: '916469360401453067',
          last_save: Date.now(),
          slash: savedStore.slash,
          event: savedStore.event,
          custom: savedStore.custom,
          webhooks: {
            enabled: savedStore.webhooks.enabled,
            webhookCount: savedStore.webhooks.webhooks.length,
            hasSepayWebhook: savedStore.webhooks.webhooks.some((w) => w.id === SEPAY_WEBHOOK_ID),
            webhooks: savedStore.webhooks.webhooks.map((w) => ({ id: w.id, name: w.name })),
          },
        };
      },
      writeBackupFn: (filePath, inv) => {
        steps.push(`writeBackup:${filePath}`);
        backupPayload = inv;
      },
      enableWebhookModuleFn: async (spec) => {
        steps.push(`enableWebhooks:${spec.id}`);
        savedStore.webhooks.enabled = true;
        return { ok: true, enabled: true, hasSepayWebhook: true, webhookCount: 1 };
      },
      deployItemFn: async (item) => {
        steps.push(`deploy:${item.kind}:${item.name}`);
        const compressed_tree = LZString.compressToBase64(JSON.stringify(item.elements));
        const entry = {
          name: item.name,
          groupId: item.groupId,
          enabled: true,
          compressed_tree,
        };
        if (item.kind === 'event') {
          savedStore.event = [entry];
        } else {
          savedStore.slash = [entry];
        }
        return {
          ok: true,
          kind: item.kind,
          name: item.name,
          probText: 'No problems',
          canSave: true,
          builderSaveRequired: false,
          decompressedCount: item.elements.length,
        };
      },
    },
  });

  assert.equal(result.ok, true);
  assert.equal(result.mode, 'live-cdp-apply');
  assert.ok(backupPayload, 'Pre-apply backup must be written');
  assert.equal(steps.indexOf('writeBackup:C:\\mock\\sepay_backup.json') < steps.indexOf(`enableWebhooks:${SEPAY_WEBHOOK_ID}`), true);
  assert.equal(steps.indexOf(`enableWebhooks:${SEPAY_WEBHOOK_ID}`) < steps.indexOf('deploy:command:qr'), true);
  assert.equal(steps.indexOf('deploy:command:qr') < steps.indexOf(`deploy:event:${SEPAY_SYNC_EVENT_NAME}`), true);
  assert.equal(result.audit.qrRolesCount, 8);
  assert.equal(result.audit.syncEventType, 'webhookExecuted');
  assert.equal(result.audit.syncWebhookId, SEPAY_WEBHOOK_ID);
  assert.equal(result.audit.webhooksEnabled, true);
  assert.equal(JSON.stringify(result).includes(mockSecretKey), false, 'Must NEVER leak webhook secret into output');

  // Post-save audit rejects disabled webhooks
  assert.throws(
    () =>
      verifyPostSaveSepayInventory({
        slash: savedStore.slash,
        event: savedStore.event,
        webhooks: { enabled: false, webhooks: [{ id: SEPAY_WEBHOOK_ID, name: SEPAY_WEBHOOK_NAME }] },
      }),
    /webhooks/i,
  );

  // I7a: Post-save audit rejects stray extra allowed_roles (e.g. @everyone) alongside the 8 expected roles
  const tamperedQrEls = JSON.parse(LZString.decompressFromBase64(savedStore.slash[0].compressed_tree));
  const tamperedRoot = tamperedQrEls.find((e) => e.id === 'root');
  tamperedRoot.data.data.permissions.allowed_roles.push({ id: 'everyone', name: '@everyone' });
  assert.throws(
    () =>
      verifyPostSaveSepayInventory({
        slash: [{ ...savedStore.slash[0], compressed_tree: LZString.compressToBase64(JSON.stringify(tamperedQrEls)) }],
        event: savedStore.event,
        webhooks: { enabled: true, webhooks: [{ id: SEPAY_WEBHOOK_ID, name: SEPAY_WEBHOOK_NAME }] },
      }),
    /allowed_roles/i,
  );
});

test('I7b: applySepayQrViaLiveCDP re-enables webhook module before saving syncItem and on every retry after reload', async () => {
  const events = [];
  let syncAttempts = 0;
  const savedStore = {
    slash: [],
    event: [],
    custom: [],
    webhooks: {
      enabled: false,
      webhooks: [{ id: SEPAY_WEBHOOK_ID, name: SEPAY_WEBHOOK_NAME }],
    },
  };

  const res = await applySepayQrViaLiveCDP({
    backupOutPath: 'C:\\mock\\sepay_retry_backup.json',
    deps: {
      maxAttempts: 3,
      retryDelayMs: 0,
      ensureBuilderMountedFn: async () => ({ hasStore: true, hasCb: true }),
      scanInventoryFn: async () => ({
        botId: '916469360401453067',
        last_save: Date.now(),
        slash: savedStore.slash,
        event: savedStore.event,
        custom: savedStore.custom,
        webhooks: {
          enabled: savedStore.webhooks.enabled,
          webhookCount: savedStore.webhooks.webhooks.length,
          hasSepayWebhook: true,
          webhooks: savedStore.webhooks.webhooks,
        },
      }),
      writeBackupFn: () => {},
      enableWebhookModuleFn: async (spec) => {
        events.push(`enableWebhooks:${spec.id}`);
        savedStore.webhooks.enabled = true;
        return { ok: true, enabled: true, hasSepayWebhook: true, webhookCount: 1 };
      },
      deployItemFn: async (item) => {
        events.push(`deploy:${item.kind}:${item.name}`);
        if (item.kind === 'command') {
          // Simulate /qr save or page reload dropping webhooks.enabled back to false!
          savedStore.webhooks.enabled = false;
          savedStore.slash = [
            {
              name: item.name,
              groupId: item.groupId,
              enabled: true,
              compressed_tree: LZString.compressToBase64(JSON.stringify(item.elements)),
            },
          ];
          return { ok: true, kind: item.kind, name: item.name, probText: 'No problems', canSave: true, builderSaveRequired: false, decompressedCount: item.elements.length };
        }
        syncAttempts += 1;
        // Verify webhook module was re-enabled BEFORE this syncItem attempt!
        assert.equal(savedStore.webhooks.enabled, true, `webhooks.enabled must be true on sync attempt #${syncAttempts}`);
        if (syncAttempts === 1) {
          // Simulate attempt 1 failure + page reload resetting webhooks.enabled to false
          savedStore.webhooks.enabled = false;
          return { ok: false, error: 'SIMULATED_TRANSIENT_SAVE_ERR' };
        }
        savedStore.event = [
          {
            name: item.name,
            groupId: item.groupId,
            enabled: true,
            compressed_tree: LZString.compressToBase64(JSON.stringify(item.elements)),
          },
        ];
        return { ok: true, kind: item.kind, name: item.name, probText: 'No problems', canSave: true, builderSaveRequired: false, decompressedCount: item.elements.length };
      },
    },
  });

  assert.equal(res.ok, true);
  assert.equal(syncAttempts, 2);
  assert.equal(res.audit.webhooksEnabled, true);
  // Expect 3 enableWebhooks calls: (1) initial before /qr, (2) before sync attempt 1, (3) before sync retry attempt 2
  assert.deepEqual(events, [
    `enableWebhooks:${SEPAY_WEBHOOK_ID}`,
    'deploy:command:qr',
    `enableWebhooks:${SEPAY_WEBHOOK_ID}`,
    `deploy:event:${SEPAY_SYNC_EVENT_NAME}`,
    `enableWebhooks:${SEPAY_WEBHOOK_ID}`,
    `deploy:event:${SEPAY_SYNC_EVENT_NAME}`,
  ]);
});

test('runLiveDryRunViaCDP (mocked DI) inspects live /qr + webhooks read-only and CLI rejects conflicting mode flags', async () => {
  const dryRes = await runLiveDryRunViaCDP({
    deps: {
      ensureBuilderMountedFn: async () => ({ hasStore: true, hasCb: true }),
      scanInventoryFn: async () => ({
        botId: '916469360401453067',
        last_save: 1797400000000,
        slash: [{ name: 'qr', groupId: QR_GROUP_ID, compressed_tree: '' }],
        event: [],
        custom: [],
        webhooks: {
          enabled: false,
          listKey: 'webhooks',
          webhookCount: 1,
          hasSepayWebhook: true,
          webhooks: [{ id: SEPAY_WEBHOOK_ID, name: SEPAY_WEBHOOK_NAME }],
        },
      }),
    },
  });
  assert.equal(dryRes.ok, true);
  assert.equal(dryRes.mode, 'live-cdp-dry-run');
  assert.equal(dryRes.liveQrFound, true);
  assert.equal(dryRes.liveQrGroupId, QR_GROUP_ID);
  assert.equal(dryRes.liveSyncFound, false);
  assert.equal(dryRes.webhooks.hasSepayWebhook, true);

  assert.throws(
    () =>
      execFileSync(process.execPath, [DEPLOY_SCRIPT_PATH, '--apply', '--offline-dry-run'], {
        cwd: ROOT,
        encoding: 'utf8',
        stdio: 'pipe',
        timeout: 15000,
      }),
    /Conflicting CLI flags/i,
  );
});

test('CLI subprocess `node scripts/deploy_sepay_qr_botghost.mjs --offline-dry-run` exits 0 with valid summary JSON', () => {
  const stdout = execFileSync(process.execPath, [DEPLOY_SCRIPT_PATH, '--offline-dry-run'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 15000,
  });
  const jsonStart = stdout.indexOf('{');
  assert.ok(jsonStart >= 0, `Expected JSON output from CLI, got: ${stdout}`);
  const parsed = JSON.parse(stdout.slice(jsonStart));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.mode, 'offline-dry-run');
  assert.equal(parsed.summary.qr.name, 'qr');
  assert.equal(parsed.summary.qr.allowedRolesCount, 8);
  assert.equal(parsed.summary.syncEvent.name, SEPAY_SYNC_EVENT_NAME);
  assert.equal(parsed.summary.syncEvent.event_type, 'webhookExecuted');
  assert.equal(parsed.summary.syncEvent.webhookId, SEPAY_WEBHOOK_ID);
});
