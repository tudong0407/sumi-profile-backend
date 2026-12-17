import test from 'node:test';
import assert from 'node:assert/strict';
import LZString from 'lz-string';

import {
  buildLendonV2Command,
  validateLendonV2Graph,
  verifyPostSaveLendonInventory,
  simulateMask2fa,
  LENDON_GROUP_ID,
  LENDON_ALLOWED_ROLES,
  FORBIDDEN_MEMBER_ROLE_ID,
  STAFF_ORDER_CHANNEL_ID,
  STATE_BGVAR_REF,
  CATEGORY_IDS,
  VIDEO_GUIDE_URL,
  ETA_GAMEPASS,
  ETA_ROBUX_CAYTHUE,
} from '../../scripts/deploy_lendon_v2_botghost.mjs';

/**
 * Faithful BotGhost React Flow DAG simulator:
 * - `set_unique_variable` / `string_manipulation` / `modal` outputs are SNAPSHOT-ISOLATED
 *   per rendered message button (mirroring BotGhost's real per-interaction execution context).
 * - ONLY `bgVars` (`set_var` / `{BGVAR_...}`) are shared across concurrent/sibling interactions!
 * - Enforces native `press_limit` per rendered message button instance (R1-C2).
 * - Enforces Discord interaction acknowledgment (`reply: true`, `editId`, or `modal`) on EVERY
 *   interactive button click (R1-C3 / R1-M2).
 * - Enforces BotGhost `set_var` target schema (`user_id` for dynamic user IDs, `variable` ONLY
 *   for slash `{option_*}`, `id` for channel variables).
 */
function createFaithfulBotGhostRuntime(elements, initialCtx) {
  const nodes = new Map(elements.filter((e) => e && !e.source).map((n) => [n.id, n]));
  const edges = elements.filter((e) => e && e.source);
  const outEdges = new Map();
  for (const e of edges) {
    if (!outEdges.has(e.source)) outEdges.set(e.source, []);
    outEdges.get(e.source).push(e);
  }

  const rootVars = { ...(initialCtx.vars || {}) };
  const bgVars = initialCtx.sharedBgVars || { ...(initialCtx.bgVars || {}) };
  const buttonInstances = new Map(); // btnNodeId -> { snap, msgId, pressCount, btnData }
  const messagesById = new Map();
  const messagesByEditId = new Map();
  const log = [];
  let msgSeq = initialCtx.msgSeqStart || 10000;
  let openModals = [];

  const resolveStr = (vars, str) => {
    if (typeof str !== 'string') return '';
    let cur = str;
    for (let pass = 0; pass < 5; pass += 1) {
      const next = cur.replace(/\{([^{}]+)\}/g, (full, key) => {
        if (key.startsWith('BGVAR_ticketorders[')) {
          const inner = key.slice('BGVAR_ticketorders['.length, -1);
          return String(bgVars[`ticketorders:${inner}`] ?? '0');
        }
        if (key.startsWith(`BGVAR_${STATE_BGVAR_REF}[`)) {
          const inner = key.slice(`BGVAR_${STATE_BGVAR_REF}[`.length, -1);
          return String(bgVars[`${STATE_BGVAR_REF}:${inner}`] ?? 'none');
        }
        if (key === 'BGVAR_ticket_ma_don_hang') {
          return String(bgVars.ticket_ma_don_hang ?? '');
        }
        if (key.startsWith('solve_equation[')) {
          const expr = key.slice('solve_equation['.length, -1);
          const m = expr.match(/^(\d+)\+(\d+)$/);
          return m ? String(Number(m[1]) + Number(m[2])) : expr;
        }
        if (Object.prototype.hasOwnProperty.call(vars, key)) {
          return String(vars[key] ?? '');
        }
        return full;
      });
      if (next === cur) break;
      cur = next;
    }
    return cur;
  };

  const renderV2Text = (vars, v2Data) =>
    (v2Data?.components || [])
      .filter((c) => c.type === 'text')
      .map((c) => resolveStr(vars, c.data?.content || ''))
      .join('\n---\n');

  const execWithVars = (startNodeId, varsSnapshot, ctx = {}) => {
    const vars = { ...varsSnapshot };
    if (ctx.userId !== undefined) vars.user_id = ctx.userId;
    if (ctx.userMention !== undefined) vars.user = ctx.userMention;
    if (ctx.channelId !== undefined) vars.channel_id = ctx.channelId;
    if (ctx.channelParentId !== undefined) vars.channel_parent_id = ctx.channelParentId;

    const actorPerms = new Set(ctx.permissions || []);
    const actorRoles = new Set(ctx.roles || []);
    const dmFails = Boolean(ctx.dmFails);
    let interactionAcked = false;

    const step = (nodeId) => {
      const n = nodes.get(nodeId);
      if (!n) return;
      const d = n.data?.data || {};

      if (n.type === 'root' || n.type === 'advMessageButton' || n.type === 'conditionChild') {
        const nexts = (outEdges.get(nodeId) || []).filter((e) => e.sourceHandle !== 'components_source');
        for (const e of nexts) step(e.target);
        return;
      }

      if (n.type === 'condition') {
        const branches = (outEdges.get(nodeId) || []).map((e) => nodes.get(e.target)).filter(Boolean);
        let matched = null;
        let elseBr = null;
        for (const br of branches) {
          const bd = br.data?.data || {};
          if (bd.type === 'else') {
            elseBr = br;
            continue;
          }
          if (d.condition_type === 'comparison') {
            const base = resolveStr(vars, d.base_value || '');
            const cmp = resolveStr(vars, bd.comparison_value || '');
            if (bd.type === 'equal_to' && base === cmp) {
              matched = br;
              break;
            }
            if (bd.type === 'matches_pattern') {
              const rx = new RegExp(cmp.trim(), bd.ignoreCase ? 'i' : '');
              if (rx.test(base)) {
                matched = br;
                break;
              }
            }
          } else if (d.condition_type === 'permissions') {
            if (bd.type === 'has_one' && (bd.permissions || []).some((p) => actorPerms.has(p))) {
              matched = br;
              break;
            }
          } else if (d.condition_type === 'role') {
            const ids = String(bd.id || '').split(',').filter(Boolean);
            if (bd.any_of && ids.some((id) => actorRoles.has(id))) {
              matched = br;
              break;
            }
          }
        }
        const chosen = matched || elseBr;
        if (chosen) step(chosen.id);
        return;
      }

      if (n.type === 'action') {
        if (d.type === 'set_unique_variable') {
          vars[d.reference] = resolveStr(vars, d.value);
          log.push({ type: 'set_unique_variable', id: nodeId, ref: d.reference, value: vars[d.reference] });
        } else if (d.type === 'string_manipulation') {
          const input = resolveStr(vars, d.string);
          let out = input;
          if (d.operation?.type === 'trim') out = input.trim();
          else if (d.operation?.type === 'length') out = String(input.length);
          else if (d.operation?.type === 'regexReplace') {
            out = input.replace(new RegExp(d.operation.search, d.operation.flags || 'g'), d.operation.replace || '');
          }
          vars[d.variable] = out;
        } else if (d.type === 'modal') {
          interactionAcked = true;
          openModals.push({ nodeId, modalId: d.modal_id, varsSnapshot: { ...vars } });
          log.push({ type: 'modal_open', id: nodeId, modalId: d.modal_id });
          return;
        } else if (d.type === 'advanced_message') {
          const resolvedTarget = {};
          for (const [k, v] of Object.entries(d.target || {})) {
            resolvedTarget[k] = typeof v === 'string' ? resolveStr(vars, v) : v;
          }
          if (resolvedTarget.reply === true || Boolean(resolvedTarget.editId)) {
            interactionAcked = true;
          }
          let msgId;
          if (resolvedTarget.editViaId) {
            msgId = resolvedTarget.message_id;
            assert.ok(messagesById.has(msgId), `editViaId on ${nodeId} targeted unknown message_id "${msgId}"`);
          } else if (resolvedTarget.editId) {
            msgId = messagesByEditId.get(resolvedTarget.editId);
            assert.ok(msgId, `editId on ${nodeId} targeted unknown editId "${resolvedTarget.editId}"`);
          } else {
            msgSeq += 1;
            msgId = `msg_${msgSeq}`;
          }
          if (d.editId) {
            messagesByEditId.set(d.editId, msgId);
          }
          if (d.variable) {
            vars[d.variable] = msgId;
          }
          const buttons = (d.componentsV2Data?.components || [])
            .filter((c) => c.type === 'button')
            .map((c) => ({ id: c.id, label: c.data?.data?.label, style: c.data?.data?.style, data: c.data?.data || {} }));
          for (const b of buttons) {
            buttonInstances.set(`v2_button_${b.id}`, {
              snap: { ...vars },
              msgId,
              pressCount: 0,
              btnData: b.data,
            });
          }
          const entry = {
            type: 'message',
            id: nodeId,
            msgId,
            ephemeral: Boolean(d.ephemeral),
            target: resolvedTarget,
            text: renderV2Text(vars, d.componentsV2Data),
            buttons: buttons.map(({ id, label, style }) => ({ id, label, style })),
          };
          messagesById.set(msgId, entry);
          log.push(entry);
          if (d.success_handles) {
            const handle = dmFails ? 'error_actions' : 'success_actions';
            for (const e of (outEdges.get(nodeId) || []).filter((x) => x.sourceHandle === handle)) {
              step(e.target);
            }
            return;
          }
        } else if (d.type === 'set_var') {
          let tgtKey = '';
          if (d.target?.user_id !== undefined) {
            tgtKey = resolveStr(vars, d.target.user_id);
          } else if (d.target?.variable !== undefined) {
            assert.match(
              String(d.target.variable),
              /^\{option_/,
              `set_var ${nodeId} uses target.variable with non-option value: ${d.target.variable}`,
            );
            tgtKey = resolveStr(vars, d.target.variable);
          } else if (d.target?.id !== undefined) {
            tgtKey = resolveStr(vars, d.target.id);
          }
          const val = resolveStr(vars, d.value);
          bgVars[`${d.reference}:${tgtKey}`] = val;
          log.push({ type: 'set_var', id: nodeId, ref: d.reference, target: tgtKey, value: val });
        } else if (d.type === 'channel_edit') {
          log.push({
            type: 'channel_edit',
            id: nodeId,
            name: resolveStr(vars, d.name),
            parent: d.parent,
            channelId: vars.channel_id,
          });
        } else if (d.type === 'channel_delete') {
          log.push({
            type: 'channel_delete',
            id: nodeId,
            channelId: resolveStr(vars, d.target?.id || ''),
          });
        } else if (d.type === 'wait_action') {
          log.push({ type: 'wait', id: nodeId, seconds: d.seconds });
        }

        const nexts = (outEdges.get(nodeId) || []).filter((e) => e.sourceHandle !== 'components_source');
        for (const e of nexts) step(e.target);
      }
    };

    step(startNodeId);
    return { vars, interactionAcked };
  };

  const runSlash = () => {
    const out = execWithVars('root', rootVars);
    assert.equal(out.interactionAcked, true, 'Slash command /lendon failed to acknowledge interaction');
    return out;
  };

  const clickButton = (btnNodeId, ctx = {}) => {
    const inst = buttonInstances.get(btnNodeId);
    assert.ok(inst, `Button ${btnNodeId} was never rendered`);
    if (inst.btnData.press_limit === true) {
      const cap = Number(inst.btnData.press_limit_total || 0);
      if (cap > 0 && inst.pressCount >= cap) {
        log.push({ type: 'press_limit_blocked', id: btnNodeId, msgId: inst.msgId });
        return { vars: inst.snap, interactionAcked: true, blockedByPressLimit: true };
      }
    }
    inst.pressCount += 1;
    const out = execWithVars(btnNodeId, inst.snap, ctx);
    assert.equal(
      out.interactionAcked,
      true,
      `Button ${btnNodeId} did NOT acknowledge Discord interaction (missing reply:true, editId, or modal)!`,
    );
    return out;
  };

  const submitModal = (modalIndex, fields, ctx = {}) => {
    const m = openModals[modalIndex];
    assert.ok(m, `No open modal at index ${modalIndex}`);
    openModals.splice(modalIndex, 1);
    const nextVars = { ...m.varsSnapshot };
    for (const [k, v] of Object.entries(fields)) {
      nextVars[`${m.modalId}.${k}`] = v;
    }
    const nexts = (outEdges.get(m.nodeId) || []).filter((e) => e.sourceHandle !== 'components_source');
    let anyAck = false;
    for (const e of nexts) {
      const out = execWithVars(e.target, nextVars, ctx);
      if (out.interactionAcked) anyAck = true;
    }
    assert.equal(anyAck, true, `Modal ${m.modalId} submit did NOT acknowledge Discord interaction!`);
  };

  return { bgVars, log, messagesById, runSlash, clickButton, submitModal, getOpenModals: () => openModals };
}

test('1. /lendon v2 passes all strict Reviewer checks (hydrated options, user_id set_var, editViaId + linear editId, press_limit, Forms V2, LZ roundtrip)', () => {
  const cmd = buildLendonV2Command();
  assert.equal(cmd.kind, 'slash');
  const res = validateLendonV2Graph(cmd);
  assert.equal(res.ok, true, `Validation errors: ${res.errors.join(' | ')}`);
  assert.equal(cmd.groupId, LENDON_GROUP_ID);
  assert.equal(res.stats.options, 5);
  assert.equal(res.stats.modals, 3);
  assert.equal(res.stats.linkButtons, 6);

  // Post-save LZ audit simulation (must enforce groupId and options.length === 5!)
  const comp = LZString.compressToBase64(JSON.stringify(cmd.elements));
  const audit = verifyPostSaveLendonInventory({
    slash: [
      {
        name: 'lendon',
        groupId: LENDON_GROUP_ID,
        enabled: true,
        options: [{}, {}, {}, {}, {}],
        compressed_tree: comp,
      },
    ],
  });
  assert.equal(audit.ok, true);
  assert.equal(audit.optionsCount, 5);

  assert.throws(
    () =>
      verifyPostSaveLendonInventory({
        slash: [{ name: 'lendon', groupId: 'wrong_group', enabled: true, options: [{}, {}, {}, {}, {}], compressed_tree: comp }],
      }),
    /groupId mismatch/,
  );

  const root = cmd.elements.find((e) => e.id === 'root');
  const roleIds = root.data.data.permissions.allowed_roles.map((r) => r.id);
  assert.equal(roleIds.includes(FORBIDDEN_MEMBER_ROLE_ID), false);
  assert.equal(roleIds.length, LENDON_ALLOWED_ROLES.length);
});

test('2. 3-step 2FA partial masking hides full code across multi-line, short, 1-char, and bullet-containing inputs (H3)', () => {
  const multi = simulateMask2fa('ABCD12345\nEFGH67890');
  assert.equal(multi.clean, 'ABCD12345 / EFGH67890');
  assert.equal(multi.len, 21);
  assert.equal(multi.masked, 'ABC••••••');

  assert.equal(simulateMask2fa('  123456  ').masked, '123••••••');
  assert.equal(simulateMask2fa('WXYZ').masked, 'WXY••••••');
  assert.equal(simulateMask2fa('987').masked, '9••••••');
  assert.equal(simulateMask2fa('AB').masked, 'A••••••');
  assert.equal(simulateMask2fa('5').masked, '••••••');
  assert.equal(simulateMask2fa('•12').masked, '•••••••');
  assert.equal(simulateMask2fa('1•2').masked, '1••••••');
  assert.equal(simulateMask2fa('   \n   ').len, 0);
});

test('3. Gamepass full happy path with faithful isolated snapshots & strict interaction ack checks', () => {
  const cmd = buildLendonV2Command();
  const rt = createFaithfulBotGhostRuntime(cmd.elements, {
    vars: {
      option_loại_đơn: 'Gamepass',
      option_name: 'Perm Kitsune',
      option_cost: '200k',
      option_tên_khách_hàng: '111111111111111111',
      option_nhân_viên_phục_vụ: '',
      user_id: '222222222222222222',
      channel_id: '999000111222333444',
      channel_parent_id: CATEGORY_IDS.TICKET_MUA_HANG,
      time_now_unix: '1799000001',
      time_ahead_unix_s_1: '1799999999',
    },
    bgVars: {
      ticket_ma_don_hang: '1797440001',
      'ticketorders:222222222222222222': '12',
    },
  });

  rt.runSlash();
  assert.equal(rt.bgVars[`${STATE_BGVAR_REF}:999000111222333444`], '1799000001:init');
  const initMsg = rt.log.find((x) => x.id === 'act_init_card');
  assert.ok(initMsg);

  // Non-customer blocked
  rt.clickButton('v2_button_comp_ld_init_btn_acc', { userId: '222222222222222222' });
  assert.equal(rt.getOpenModals().length, 0);

  // Whitespace-only 2FA rejected cleanly without leaving init state
  rt.clickButton('v2_button_comp_ld_init_btn_acc', { userId: '111111111111111111' });
  rt.submitModal(
    0,
    { username: 'RobloxHero', password: 'Pass`WithBacktick', '2fa_code': '   \n  ', ghi_chu_them: '' },
    { userId: '111111111111111111' },
  );
  assert.ok(rt.log.some((x) => x.id === 'act_ld_invalid_2fa_deny' && x.ephemeral));
  assert.equal(rt.bgVars[`${STATE_BGVAR_REF}:999000111222333444`], '1799000001:init');

  // Double-click Gửi tài khoản race
  rt.clickButton('v2_button_comp_ld_init_btn_acc', { userId: '111111111111111111' });
  rt.clickButton('v2_button_comp_ld_init_btn_acc', { userId: '111111111111111111' });
  rt.submitModal(
    0,
    { username: 'RobloxHero', password: 'Pass`WithBacktick', '2fa_code': 'CODE11111\nCODE22222', ghi_chu_them: '   ' },
    { userId: '111111111111111111' },
  );
  rt.submitModal(
    0,
    { username: 'DupUser', password: 'Dup', '2fa_code': 'DUP111111', ghi_chu_them: '' },
    { userId: '111111111111111111' },
  );
  assert.equal(rt.log.filter((x) => x.id === 'act_confirm_card').length, 1);

  const confirmMsg = rt.log.find((x) => x.id === 'act_confirm_card');
  assert.match(confirmMsg.text, /`COD••••••` \(21 ký tự/);
  assert.match(confirmMsg.text, /Ghi chú thêm:\*\* Không có/);
  assert.equal(confirmMsg.text.includes('Pass`WithBacktick'), false);
  assert.equal(confirmMsg.text.includes('CODE22222'), false);

  // Staff approves -> ephemeral ack + editViaId processing card + worker card + category move
  rt.clickButton('v2_button_comp_ld_cf_btn_1', {
    userId: '222222222222222222',
    roles: ['1495111239125438526'],
    channelId: '999000111222333444',
    channelParentId: CATEGORY_IDS.TICKET_MUA_HANG,
  });
  assert.ok(rt.log.some((x) => x.id === 'act_cf_approved_ack' && x.ephemeral));
  assert.equal(rt.log.find((x) => x.id === 'act_processing_edit').target.message_id, confirmMsg.msgId);

  // Double-click confirm blocked by persistent BGVAR
  rt.clickButton('v2_button_comp_ld_cf_btn_1', {
    userId: '222222222222222222',
    roles: ['1495111239125438526'],
    channelId: '999000111222333444',
  });
  assert.equal(rt.log.filter((x) => x.id === 'act_staff_order_new').length, 1);

  // Worker clicks Đang xử lí twice -> 1st edits via linear editId, 2nd blocked by press_limit=1!
  rt.clickButton('v2_button_comp_ld_staff_btn_wip', {
    userId: '333333333333333333',
    userMention: '<@333333333333333333>',
    channelId: STAFF_ORDER_CHANNEL_ID,
  });
  const dupWip = rt.clickButton('v2_button_comp_ld_staff_btn_wip', {
    userId: '333333333333333333',
    channelId: STAFF_ORDER_CHANNEL_ID,
  });
  assert.equal(dupWip.blockedByPressLimit, true);
  assert.equal(rt.log.filter((x) => x.id === 'act_ticket_wip_notice').length, 1);

  // Worker clicks Đã hoàn thành twice (with DM failing!) -> +1 orders EXACTLY ONCE via user_id target!
  rt.clickButton('v2_button_comp_ld_staff_btn_done', {
    userId: '333333333333333333',
    userMention: '<@333333333333333333>',
    channelId: STAFF_ORDER_CHANNEL_ID,
    dmFails: true,
  });
  const dupDone = rt.clickButton('v2_button_comp_ld_staff_btn_done', {
    userId: '333333333333333333',
    channelId: STAFF_ORDER_CHANNEL_ID,
  });
  assert.equal(dupDone.blockedByPressLimit, true);
  assert.equal(rt.bgVars['ticketorders:222222222222222222'], '13');
  assert.equal(rt.bgVars['has_ticket_muahang:111111111111111111'], 'false');

  const staffDone = rt.log.find((x) => x.id === 'act_staff_order_done');
  assert.match(staffDone.text, /`` Pass`WithBacktick ``/);
  assert.match(staffDone.text, /`` CODE11111 \/ CODE22222 ``/);

  // Close ticket inside ticket category
  rt.clickButton('v2_button_comp_ld_btn_close_tkt', {
    userId: '111111111111111111',
    channelId: '999000111222333444',
    channelParentId: CATEGORY_IDS.GAMEPASS,
  });
  assert.equal(rt.log.find((x) => x.type === 'channel_delete')?.channelId, '999000111222333444');
});

test('4. Multi-hop Retry 1 -> Retry 2 -> Staff Confirm edits exact confirm message via editViaId and propagates multi-line note + Cày thuê category', () => {
  const cmd = buildLendonV2Command();
  const rt = createFaithfulBotGhostRuntime(cmd.elements, {
    vars: {
      option_loại_đơn: 'Cày thuê',
      option_name: 'CDK + Soul Guitar',
      option_cost: '150k',
      option_tên_khách_hàng: '111111111111111111',
      option_nhân_viên_phục_vụ: '444444444444444444',
      user_id: '222222222222222222',
      channel_id: '888000111222333444',
      channel_parent_id: CATEGORY_IDS.TICKET_MUA_HANG,
      time_now_unix: '1799000002',
      time_ahead_unix_s_1: '1799111222',
    },
    bgVars: { ticket_ma_don_hang: '' },
  });

  rt.runSlash();
  rt.clickButton('v2_button_comp_ld_init_btn_acc', { userId: '111111111111111111' });
  rt.submitModal(0, { username: 'Try1', password: 'P1', '2fa_code': '111111 222222', ghi_chu_them: 'Old' }, { userId: '111111111111111111' });
  const origConfirmId = rt.log.find((x) => x.id === 'act_confirm_card').msgId;

  rt.clickButton('v2_button_comp_ld_rt_btn_1', { userId: '111111111111111111' });
  rt.submitModal(0, { username: 'Try2', password: 'P2', '2fa_code': '333333 444444', ghi_chu_them: 'Line 1\nLine 2' }, { userId: '111111111111111111' });
  assert.equal(rt.log.find((x) => x.id === 'act_confirm_card_r1').target.message_id, origConfirmId);

  rt.clickButton('v2_button_comp_ld_rt_btn_2', { userId: '111111111111111111' });
  rt.submitModal(
    0,
    { username: 'FinalAcc', password: 'FinalPass', '2fa_code': 'GOOD11111\nGOOD22222', ghi_chu_them: '  Dong 1\nDong 2  ' },
    { userId: '111111111111111111' },
  );
  const r2Card = rt.log.find((x) => x.id === 'act_confirm_card_r2');
  assert.equal(r2Card.target.message_id, origConfirmId);
  assert.match(r2Card.text, /Dong 1 Dong 2/);

  rt.clickButton('v2_button_comp_ld_cf_btn_3', {
    userId: '222222222222222222',
    roles: ['1487300505603407942'],
    channelId: '888000111222333444',
    channelParentId: CATEGORY_IDS.TICKET_MUA_HANG,
  });
  assert.equal(rt.log.find((x) => x.id === 'act_processing_edit').target.message_id, origConfirmId);
  assert.equal(rt.log.find((x) => x.type === 'channel_edit')?.parent, CATEGORY_IDS.CAY_THUE);
  const staffNew = rt.log.find((x) => x.id === 'act_staff_order_new');
  assert.match(staffNew.text, /`` FinalAcc ``/);
  assert.match(staffNew.text, /`` GOOD11111 \/ GOOD22222 ``/);
});

test('5. Faithful snapshot race test: customer opens Retry Modal -> staff approves -> stale Retry submit blocked by persistent BGVAR', () => {
  const cmd = buildLendonV2Command();
  const rt = createFaithfulBotGhostRuntime(cmd.elements, {
    vars: {
      option_loại_đơn: 'Robux',
      option_name: '1000 Robux',
      option_cost: '120k',
      option_tên_khách_hàng: '111111111111111111',
      option_nhân_viên_phục_vụ: '',
      user_id: '222222222222222222',
      channel_id: '777000111222333444',
      channel_parent_id: CATEGORY_IDS.TICKET_MUA_HANG,
      time_now_unix: '1799000003',
      time_ahead_unix_s_1: '1799222333',
    },
    bgVars: { ticket_ma_don_hang: '1799222333' },
  });

  rt.runSlash();
  rt.clickButton('v2_button_comp_ld_init_btn_acc', { userId: '111111111111111111' });
  rt.submitModal(0, { username: 'U1', password: 'P1', '2fa_code': 'AAAA1111 BBBB2222', ghi_chu_them: '' }, { userId: '111111111111111111' });

  rt.clickButton('v2_button_comp_ld_rt_btn_1', { userId: '111111111111111111' });
  rt.clickButton('v2_button_comp_ld_cf_btn_1', {
    userId: '757091869183311872',
    channelId: '777000111222333444',
    channelParentId: CATEGORY_IDS.TICKET_MUA_HANG,
  });
  assert.equal(rt.log.find((x) => x.type === 'channel_edit')?.parent, CATEGORY_IDS.ROBUX);

  rt.submitModal(0, { username: 'LateUser', password: 'LatePass', '2fa_code': 'CCCC3333 DDDD4444', ghi_chu_them: '' }, { userId: '111111111111111111' });
  assert.equal(rt.log.some((x) => x.id === 'act_confirm_card_r1'), false);
  assert.ok(rt.log.some((x) => x.id === 'act_ld_already_approved_deny'));
});

test('6. Non-ticket category guard protects #staff-only from channel_edit and channel_delete + LINK buttons verified', () => {
  const cmd = buildLendonV2Command();
  const rt = createFaithfulBotGhostRuntime(cmd.elements, {
    vars: {
      option_loại_đơn: 'Gamepass',
      option_name: 'SmokeTest',
      option_cost: '10k',
      option_tên_khách_hàng: '757091869183311872',
      option_nhân_viên_phục_vụ: '',
      user_id: '757091869183311872',
      channel_id: '1466390891399876668',
      channel_parent_id: '1466390800000000000',
      time_now_unix: '1799000004',
      time_ahead_unix_s_1: '1799333444',
    },
    bgVars: { ticket_ma_don_hang: '' },
  });

  rt.runSlash();
  rt.clickButton('v2_button_comp_ld_init_btn_acc', { userId: '757091869183311872' });
  rt.submitModal(0, { username: 'SmokeAcc', password: 'SmokePass', '2fa_code': '11112222 33334444', ghi_chu_them: '' }, { userId: '757091869183311872' });
  rt.clickButton('v2_button_comp_ld_cf_btn_1', {
    userId: '757091869183311872',
    channelId: '1466390891399876668',
    channelParentId: '1466390800000000000',
  });
  assert.equal(rt.log.some((x) => x.type === 'channel_edit'), false);

  rt.clickButton('v2_button_comp_ld_staff_btn_wip', { userId: '757091869183311872', channelId: STAFF_ORDER_CHANNEL_ID });
  rt.clickButton('v2_button_comp_ld_staff_btn_done', { userId: '757091869183311872', channelId: STAFF_ORDER_CHANNEL_ID });
  rt.clickButton('v2_button_comp_ld_btn_close_tkt', {
    userId: '757091869183311872',
    channelId: '1466390891399876668',
    channelParentId: '1466390800000000000',
  });
  assert.equal(rt.log.some((x) => x.type === 'channel_delete'), false);
  assert.ok(rt.log.some((x) => x.id === 'act_ld_close_cat_deny' && x.ephemeral));

  const linkBtns = cmd.elements.filter(
    (e) => !e.source && e.type === 'advMessageButton' && e.data?.data?.style === 'LINK',
  );
  assert.ok(linkBtns.length >= 5);
  for (const b of linkBtns) {
    assert.equal(b.data.data.URL, VIDEO_GUIDE_URL);
    assert.equal(b.data.data.url, VIDEO_GUIDE_URL);
  }
});

test('7. Multi-order same ticket channel (R1-C2): running /lendon #2 does NOT brick approved Order #1 in worker channel', () => {
  const cmd = buildLendonV2Command();
  const sharedBgVars = {
    ticket_ma_don_hang: '1797449999',
    'ticketorders:222222222222222222': '5',
  };

  // Order #1 in ticket channel 555000111222333444
  const order1 = createFaithfulBotGhostRuntime(cmd.elements, {
    sharedBgVars,
    msgSeqStart: 10000,
    vars: {
      option_loại_đơn: 'Gamepass',
      option_name: 'Perm Dough',
      option_cost: '180k',
      option_tên_khách_hàng: '111111111111111111',
      option_nhân_viên_phục_vụ: '',
      user_id: '222222222222222222',
      channel_id: '555000111222333444',
      channel_parent_id: CATEGORY_IDS.TICKET_MUA_HANG,
      time_now_unix: '1799000101',
      time_ahead_unix_s_1: '1799000102',
    },
  });
  order1.runSlash();
  order1.clickButton('v2_button_comp_ld_init_btn_acc', { userId: '111111111111111111' });
  order1.submitModal(0, { username: 'Cust1', password: 'Pw1', '2fa_code': 'AAA111 BBB222', ghi_chu_them: '' }, { userId: '111111111111111111' });
  order1.clickButton('v2_button_comp_ld_cf_btn_1', {
    userId: '222222222222222222',
    roles: ['1495111239125438526'],
    channelId: '555000111222333444',
    channelParentId: CATEGORY_IDS.TICKET_MUA_HANG,
  });
  assert.equal(sharedBgVars[`${STATE_BGVAR_REF}:555000111222333444`], '1799000101:approved');

  // Now BEFORE a worker picks up Order #1, staff runs /lendon #2 in the SAME ticket channel!
  const order2 = createFaithfulBotGhostRuntime(cmd.elements, {
    sharedBgVars,
    msgSeqStart: 20000,
    vars: {
      option_loại_đơn: 'Robux',
      option_name: '500 Robux',
      option_cost: '70k',
      option_tên_khách_hàng: '111111111111111111',
      option_nhân_viên_phục_vụ: '',
      user_id: '222222222222222222',
      channel_id: '555000111222333444',
      channel_parent_id: CATEGORY_IDS.GAMEPASS,
      time_now_unix: '1799000202',
      time_ahead_unix_s_1: '1799000203',
    },
  });
  order2.runSlash();
  assert.equal(sharedBgVars[`${STATE_BGVAR_REF}:555000111222333444`], '1799000202:init');

  // Worker picks up & completes Order #1 in worker channel -> MUST succeed cleanly without being bricked!
  order1.clickButton('v2_button_comp_ld_staff_btn_wip', {
    userId: '333333333333333333',
    userMention: '<@333333333333333333>',
    channelId: STAFF_ORDER_CHANNEL_ID,
  });
  assert.equal(order1.log.filter((x) => x.id === 'act_ticket_wip_notice').length, 1);

  order1.clickButton('v2_button_comp_ld_staff_btn_done', {
    userId: '333333333333333333',
    userMention: '<@333333333333333333>',
    channelId: STAFF_ORDER_CHANNEL_ID,
  });
  assert.equal(sharedBgVars['ticketorders:222222222222222222'], '6');
  assert.equal(order1.log.filter((x) => x.id === 'act_ticket_done').length, 1);

  // Order #2 also proceeds cleanly!
  order2.clickButton('v2_button_comp_ld_init_btn_acc', { userId: '111111111111111111' });
  order2.submitModal(0, { username: 'Cust1', password: 'Pw1', '2fa_code': 'CCC333 DDD444', ghi_chu_them: '' }, { userId: '111111111111111111' });
  order2.clickButton('v2_button_comp_ld_cf_btn_1', {
    userId: '222222222222222222',
    roles: ['1495111239125438526'],
    channelId: '555000111222333444',
    channelParentId: CATEGORY_IDS.GAMEPASS,
  });
  order2.clickButton('v2_button_comp_ld_staff_btn_wip', { userId: '333333333333333333', channelId: STAFF_ORDER_CHANNEL_ID });
  order2.clickButton('v2_button_comp_ld_staff_btn_done', { userId: '333333333333333333', channelId: STAFF_ORDER_CHANNEL_ID });
  assert.equal(sharedBgVars['ticketorders:222222222222222222'], '7');
});
