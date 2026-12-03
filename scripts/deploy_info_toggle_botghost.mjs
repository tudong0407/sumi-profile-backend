/**
 * scripts/deploy_info_toggle_botghost.mjs
 * Cập nhật lệnh BotGhost /info:
 * - Giữ nguyên toàn bộ luồng tra cứu cũ (item/domain/role/pet không tiến hóa không thay đổi).
 * - Khi pet có thể Tiến Hóa Chân Thần (can_toggle_form === 'true': 40 Pet Độc Nhất + Cửu Vĩ Hồng Hồ):
 *   thêm nút [Đổi Splash (Thường ↔ Tiến Hóa)] cho phép chuyển đổi qua lại 6 lần liên tiếp
 *   ngay trên cùng tin nhắn info_ack (who_can_press: 'user').
 *
 * Usage:
 *   node scripts/deploy_info_toggle_botghost.mjs --dry-run
 *   node scripts/deploy_info_toggle_botghost.mjs --apply
 */

import LZString from 'lz-string';
import { GraphBuilder, GA_GROUP_ID, validateGraph, deployViaCDP } from './ga_builder_lib.mjs';
import { em, emId } from '../src/config/emojiHelper.js';

const BACKEND_BASE = 'https://api.thodong.com';
const AUTHOR_ONLY_MSG = `${em('ui_warn') || '[!]'} Chỉ người dùng lệnh \`/info\` mới có thể bấm nút chuyển dạng này.`;

function emojiByKey(name, fallbackKey = 'su_sparkle') {
  return em(name) || em(fallbackKey) || '';
}

function emojiIdByKey(name, fallbackKey = 'su_sparkle') {
  return emId(name) || emId(fallbackKey) || '';
}

function addApiGet(gb, id, resVar, url, pos) {
  return gb.act(id, 'api_action', {
    name: resVar,
    ephemeral: false,
    request_options: {
      method: 'GET',
      url,
      headers: [],
      params: [],
      body: [],
      rawBody: '',
      contentType: 'application/json',
      options: {
        excludeEmptyFields: true,
        replaceParams: true,
        replaceURL: true,
        replaceHeaders: true,
        replaceBody: true,
        failOnError: false,
      },
    },
    success_handles: false,
  }, pos);
}

function addEmbed(gb, id, { title, description, imageUrl = '', footer = '', target, editId, action_id }, pos) {
  const data = {
    messageType: 'basic',
    useComponentsV2: false,
    target,
    success_handles: false,
    message: {
      content: '',
      embeds: [{
        title,
        description,
        color: '#ec4899',
        timestamp: false,
        author: { name: '', iconURL: '', url: '' },
        footer: footer ? { text: footer, iconURL: '' } : { text: '', iconURL: '' },
        image: { url: imageUrl || '' },
        thumbnail: { url: '' },
        fields: [],
      }],
    },
  };
  if (editId) data.editId = editId;
  if (action_id) data.action_id = action_id;
  return gb.act(id, 'advanced_message', data, pos);
}

export function buildInfoCommandTree(toggleHops = 3) {
  const gb = new GraphBuilder();
  gb.rootSlash('info', 'Tra cứu trực tiếp Linh Thú, Pháp Bảo, Lãnh Địa, Role, Hạt Giống hoặc Mã UID', { ephemeral: false });
  gb.errorHandlerWait('err_wait');
  gb.option('ma_id', 'string', 'Nhập Mã UID hoặc tên vật phẩm / linh thú / role / lãnh địa', { required: true, x: 420, y: 0 });

  addEmbed(gb, 'info_ack', {
    title: `${emojiByKey('su_wiki_scroll')} Đang tra cứu Bách Khoa Tu Tiên...`,
    description: 'Đang tìm thông số, HAX và nguồn gốc của `{option_ma_id}`...',
    target: { reply: true },
    editId: 'info_ack',
  }, { x: 0, y: 180 });
  gb.link('root', 'info_ack');

  addApiGet(gb, 'info_api', 'info_res', `${BACKEND_BASE}/api/info/{encode_text[{option_ma_id}]}?requesterId={user_id}`, { x: 0, y: 360 });
  gb.link('info_ack', 'info_api');

  const hasImg = gb.cmp('info_has_img', '{info_res.response.image_url}', '^https://', 'matches_pattern', { ignoreCase: true }, { x: 0, y: 540 });
  gb.link('info_api', hasImg.condId);

  // Branch NO image
  addEmbed(gb, 'info_edit_noimg', {
    title: '{info_res.response.title}',
    description: '{info_res.response.description}',
    imageUrl: '',
    footer: '{info_res.response.footer}',
    target: { editId: 'info_ack' },
    action_id: 'info_ack',
  }, { x: 460, y: 740 });
  gb.link(hasImg.no, 'info_edit_noimg');

  // Branch HAS image -> Lane 1: has_hon_nguyen (3 direct buttons) -> Lane 2: has_evo (2 direct buttons) -> Lane 3: plain image
  const hasHn = gb.cmp('info_has_hn', '{info_res.response.has_hon_nguyen}', 'true', 'equal_to', { ignoreCase: true }, { x: -240, y: 740 });
  gb.link(hasImg.yes, hasHn.condId);

  const hasEvo = gb.cmp('info_has_evo', '{info_res.response.has_evo}', 'true', 'equal_to', { ignoreCase: true }, { x: 100, y: 920 });
  gb.link(hasHn.no, hasEvo.condId);

  addEmbed(gb, 'info_edit_img', {
    title: '{info_res.response.title}',
    description: '{info_res.response.description}',
    imageUrl: '{info_res.response.image_url}',
    footer: '{info_res.response.footer}',
    target: { editId: 'info_ack' },
    action_id: 'info_ack',
  }, { x: 360, y: 1100 });
  gb.link(hasEvo.no, 'info_edit_img');

  const baseEmojiId = emojiIdByKey('su_pet_paw', 'su_sparkle');
  const evoEmojiId = emojiIdByKey('su_tier_toithuong', 'su_sparkle');
  const hnEmojiId = emojiIdByKey('su_tier_honnguyen', 'su_tier_toithuong');

  const FORM_META = {
    base: { form: 'base', label: 'Bản Gốc', style: 'SECONDARY', emojiId: baseEmojiId },
    evo: { form: 'evo', label: 'Chân Thần', style: 'PRIMARY', emojiId: evoEmojiId },
    hn: { form: 'hn', label: 'Hồn Nguyên', style: 'DANGER', emojiId: hnEmojiId },
  };

  const addFormButtonHop = (parentMsgId, branchTag, formKey, rowIdx, weightIdx, pos) => {
    const fd = FORM_META[formKey];
    const btnId = `btn_info_${branchTag}`;
    const apiId = `api_info_${branchTag}`;
    const resVar = `info_${branchTag}_res`;
    const msgId = `msg_info_${branchTag}`;

    gb.advBtn(btnId, parentMsgId, {
      label: fd.label,
      style: fd.style,
      ...(fd.emojiId ? { emoji_id: fd.emojiId } : {}),
      orderComponent: true,
      row: String(rowIdx),
      weight: String(weightIdx),
      showReplies: 'hide',
      who_can_press: 'user',
      who_can_press_message: AUTHOR_ONLY_MSG,
    }, { x: pos.x, y: pos.y });

    addApiGet(
      gb,
      apiId,
      resVar,
      `${BACKEND_BASE}/api/info/{info_res.response.entity_id}?requesterId={user_id}&form=${fd.form}`,
      { x: pos.x, y: pos.y + 110 },
    );
    gb.link(btnId, apiId);

    addEmbed(gb, msgId, {
      title: `{${resVar}.response.title}`,
      description: `{${resVar}.response.description}`,
      imageUrl: `{${resVar}.response.image_url}`,
      footer: `{${resVar}.response.footer}`,
      target: { editId: 'info_ack' },
      action_id: 'info_ack',
    }, { x: pos.x, y: pos.y + 230 });
    gb.link(apiId, msgId);
    return msgId;
  };

  // Lane 1: Hồn Nguyên Pets (has_hon_nguyen === 'true') -> 3 direct buttons on Hop 0, 2 alternate buttons on Hop 1
  addEmbed(gb, 'info_hn_0', {
    title: '{info_res.response.title}',
    description: '{info_res.response.description}',
    imageUrl: '{info_res.response.image_url}',
    footer: '{info_res.response.footer}',
    target: { editId: 'info_ack' },
    action_id: 'info_ack',
  }, { x: -960, y: 1100 });
  gb.link(hasHn.yes, 'info_hn_0');

  const hnForms = ['base', 'evo', 'hn'];
  hnForms.forEach((f1, i1) => {
    const x1 = -1320 + i1 * 360;
    const msg1 = addFormButtonHop('info_hn_0', `hn_1_${f1}`, f1, 1, i1 + 1, { x: x1, y: 1260 });
    const altForms = hnForms.filter((f) => f !== f1);
    altForms.forEach((f2, i2) => {
      const x2 = x1 + (i2 === 0 ? -90 : 90);
      addFormButtonHop(msg1, `hn_2_${f1}_${f2}`, f2, 1, i2 + 1, { x: x2, y: 1620 });
    });
  });

  // Lane 2: Chân Thần-only Pets & 30 Evo Weapons (has_evo === 'true') -> 2 direct buttons on Hop 0, alternating Hops 2..4
  addEmbed(gb, 'info_evo_0', {
    title: '{info_res.response.title}',
    description: '{info_res.response.description}',
    imageUrl: '{info_res.response.image_url}',
    footer: '{info_res.response.footer}',
    target: { editId: 'info_ack' },
    action_id: 'info_ack',
  }, { x: -80, y: 1100 });
  gb.link(hasEvo.yes, 'info_evo_0');

  ['base', 'evo'].forEach((f1, idx) => {
    const xPos = idx === 0 ? -240 : 80;
    let curMsg = addFormButtonHop('info_evo_0', `evo_1_${f1}`, f1, 1, idx + 1, { x: xPos, y: 1260 });
    let nextForm = f1 === 'base' ? 'evo' : 'base';
    for (let hop = 2; hop <= Math.max(2, toggleHops); hop += 1) {
      curMsg = addFormButtonHop(curMsg, `evo_${hop}_${f1}_${nextForm}`, nextForm, 1, 1, { x: xPos, y: 1260 + (hop - 1) * 360 });
      nextForm = nextForm === 'base' ? 'evo' : 'base';
    }
  });

  return gb.elements();
}

const isCli = process.argv[1] && process.argv[1].endsWith('deploy_info_toggle_botghost.mjs');
if (isCli) {
  const apply = process.argv.includes('--apply');
  const els = buildInfoCommandTree(3);
  const errs = validateGraph(els);
  if (errs.length) {
    console.error('[OFFLINE VALIDATION FAILED]', errs);
    process.exit(1);
  }
  // Enforce <= 500 regex chars & valid RegExp(p.trim(), 'i') & zero curly braces in patterns
  for (const el of els) {
    if (el.type === 'conditionChild' && el.data?.data?.type === 'matches_pattern') {
      const p = String(el.data.data.comparison_value || '');
      if (p.length > 500 || /[{}]/.test(p)) throw new Error(`Invalid matches_pattern in ${el.id}: ${p}`);
      new RegExp(p.trim(), 'i');
    }
  }
  const comp = LZString.compressToBase64(JSON.stringify(els));
  console.log(`[info_toggle] Validated ${els.length} elements cleanly (compressed ${(comp.length / 1024).toFixed(1)} KB).`);

  if (!apply) {
    console.log('[DRY-RUN] Pass --apply to deploy /info onto live BotGhost via CDP 9222.');
    process.exit(0);
  }

  const res = await deployViaCDP({
    groupId: GA_GROUP_ID,
    mode: 'command',
    name: 'info',
    elements: els,
    enabled: true,
  });
  console.log('[DEPLOY /info RESULT]', res);
  if (!res?.ok) process.exit(1);
}
