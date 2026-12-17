/**
 * scripts/deploy_lendon_v2_botghost.mjs
 *
 * Official SuMi Family `/lendon` v2 BotGhost Builder & Hardened Deployer:
 *   - Streamlined from 7 required options -> 4 required (`loại_đơn`, `name`, `cost`,
 *     `tên_khách_hàng`) + 1 optional (`nhân_viên_phục_vụ`, defaults to invoking staff `{user_id}`).
 *   - Auto-captures origin ticket channel `{channel_id}` (`ld_ticket_ch`) and auto-reads
 *     `{BGVAR_ticket_ma_don_hang}` (`ld_order_code`, fallback `{time_ahead_unix_s_1}`).
 *   - Unified single pipeline across all 3 order types (`Gamepass` / `Robux` / `Cày thuê`)
 *     while routing exact Category (`1487301774867173536`, `1026338555120844860`,
 *     `1513548661165133914`) and exact ETA (`2 giờ — 48 giờ.` vs `2 giờ — 3 ngày...`).
 *   - Hardened against all Reviewer Inherit findings (C1–C4, H1–H3, M1, L1–L3):
 *       1. Removes regular member role `⛓️ Nô lệ ⛓️` (`1026099349689741322`) from `allowed_roles`,
 *          strictly keeping the 8 Staff/Shop/BQT roles matching `/qr` & `/delticket`.
 *       2. Atomic persistent channel state machine via `BGVAR_details_ticket[{ld_ticket_ch}]`
 *          (`{ld_run_nonce}:init|submitted|approved|wip|done`) + native `disableOnUse` on
 *          single-use buttons (`Đang xử lí`, `Đã hoàn thành`, `Đóng Ticket`) to eliminate
 *          all double-click & concurrent retry/approval races.
 *       3. Deterministic `editViaId` edits using saved `ld_init_msg_id` & `ld_confirm_msg_id`
 *          so Message 1 lock and Message 2 retries/approval never depend on grandparent `editId`.
 *       4. Forms V2 native `type: 'text'` + `description: 'Đưa ít nhất 2 mã 2FA trở lên'` +
 *          `minLength: '6'` on required `2fa_code`; `password` `maxLength: '100'`; `ghi_chu_them`
 *          optional (`required: false`, newline-flattened, defaults to `Không có`).
 *       5. Bulletproof 3-step partial 2FA masking (`ABC•••••• (N ký tự)`) on ticket confirmation
 *          card (handles >=4, 2–3, 1-char, and `•`-containing inputs; rejects whitespace-only 2FA),
 *          while delivering full credentials (safely double-backticked) to worker channel
 *          `1528738317204459560` and keeping them intact on completed cards.
 *       6. Correct BotGhost `set_var` `target: { user_id: '{ld_staff_id}' }` on `ticketorders`.
 *       7. 2-minute global cooldown (`120s`) on `Gọi nhân viên hỗ trợ`; all video buttons
 *          converted to native Components V2 `LINK` buttons (`VIDEO_GUIDE_URL`).
 *       8. Dedicated hardened BotGhost CDP deployer (hydrates all canonical `node_options`,
 *          inspects every distinct block type in Builder UI, handles `To check` warnings
 *          transparently, verifies `canSave === true` + LZ cloud audit).
 *
 * Usage:
 *   node scripts/deploy_lendon_v2_botghost.mjs --offline-dry-run
 *   node scripts/deploy_lendon_v2_botghost.mjs --dry-run
 *   node scripts/deploy_lendon_v2_botghost.mjs --apply
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';

import {
  GraphBuilder,
  OWNER_ID,
  FUYUMI_ID,
  cdpEval,
  hydrateCanonicalNodeOptions,
  validateGraph,
  validateRegexSafety,
} from './ga_builder_lib.mjs';
import {
  ensureBuilderMounted20s,
  scanBotGhostInventory,
} from './deploy_v2_6_release_botghost.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const LENDON_GROUP_ID = '1780484036329';
export const FORBIDDEN_MEMBER_ROLE_ID = '1026099349689741322'; // ⛓️ Nô lệ ⛓️
export const STAFF_ORDER_CHANNEL_ID = '1528738317204459560';
export const FEEDBACK_CHANNEL_ID = '1511258315684843560';
export const SUPPORTER_ROLE_ID = '1495111239125438526';
export const STATE_BGVAR_REF = 'details_ticket'; // Existing unused channel-scoped text variable in group 1780484036329
export const VIDEO_GUIDE_URL = 'https://youtu.be/CKl-WLRZvQs?si=KoTlismEA9GmWpn6';

// 100% SuMi Guild & Nhiễm Nhiễm Application Custom Emojis (Zero Unicode pictographs)
export const LD_EMOJI = Object.freeze({
  verified: '<a:pink_verified:1517785671836631231>',
  check: '<:ui_check:1574471868306558976>',
  warn: '<:ui_warn:1574471892511891537>',
  warnAnim: '<a:Warning_1:1517795603843645450>',
  aaWarn: '<a:aawarn:1511576795634204753>',
  noSign: '<a:b_no:1517790506229432330>',
  member: '<:MemberIcon:1511383394590789733>',
  staff: '<:setting_anime:1511385265766273169>',
  orderType: '<:daily_shop_emblem:1573966019691544616>',
  product: '<:package:1511255100637843586>',
  price: '<:ui_coin_gold:1574472345102450699>',
  moneyWave: '<a:r1k_2252_money_wave:1517798206052761700>',
  ticketCode: '<:redticket:1511575728301543545>',
  location: '<:Location:1511576277201457163>',
  roblox: '<:Roblox:1520713324118020179>',
  lock: '<:ui_lock:1574471840653377698>',
  shield: '<:su_shield_def:1573412323543224361>',
  note: '<:ui_clipboard_log:1574472050922225867>',
  retry: '<:ui_refresh:1574471918562844832>',
  youtube: '<:youtube:1512438120589824131>',
  callStaff: '<:ui_announce_horn:1574472210741985413>',
  timer: '<:Timer:1511386670736347136>',
  clock: '<:ui_clock_timer:1574471905568759890>',
  paimonPing: '<a:paimonping:1511418927937228921>',
  blueArrow: '<a:pixel_blue_arrow:1511423407768604713>',
  pinkArrow: '<:33214animatedarrowpink:1510939623717605499>',
  pinkBounceArrow: '<a:PinkRightArrowBounce:1511257951078318100>',
  alertRed: '<:Stud_Alert_Red:1511426362072891592>',
  working: '<:semiworking:1511426911157485698>',
  scubbaCat: '<a:Scubbacat:1517783842977484992>',
  boxCat: '<:BoxCat:1511259889224384533>',
  twinkleStar: '<a:kawaiiTwinkleStar:1511162446507802844>',
  twoHearts: '<a:Twohearts:1511037094078714098>',
  bunnyLove: '<a:BunnyLove:1511260316502327490>',
  flowers: '<a:Flowers:1511260859194933369>',
  gift: '<:DoodleGift:1511261145292472350>',
  sparklyHeart: '<a:sparklyheart:1511037445720768593>',
  cinnamoroll: '<a:CinnamorollStrawberry:1511261707102720150>',
  pinkMoon: '<:PinkMoon1:1511234339650670752>',
  kannaWave: '<:kannawave:1269623555071410209>',
});

const UNICODE_PICTO_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/u;

export const PROCESSING_THUMBNAIL_URL =
  'https://media.discordapp.net/attachments/1510906211145486336/1511237077403177001/columbina_and_sandrone_genshin_impact_drawn_by_yumesaki556__b4febb749a8427169e76ac5623f2e293.png?ex=6a1fb8b4&is=6a1e6734&hm=7456d9d30be5afe33a4637bb492be318a320a606d9c2d85f14c9e22b40b6c8fb&=&format=webp&quality=lossless&width=1420&height=979';
export const DONE_GALLERY_URL =
  'https://cdn.discordapp.com/attachments/1510906211145486336/1511259235336454266/Colum_X_Sandround.png?ex=6a1fcd57&is=6a1e7bd7&hm=22ee4b72028a59e29e831566593f28838134668f6af78ea8eedad87be35fff08&';

export const CATEGORY_IDS = Object.freeze({
  GAMEPASS: '1487301774867173536',
  ROBUX: '1026338555120844860',
  CAY_THUE: '1513548661165133914',
  TICKET_MUA_HANG: '1487302682480738314',
  TICKET_HO_TRO: '1511038561363955863',
});

export const TICKET_CATEGORIES_REGEX =
  '^(1487302682480738314|1511038561363955863|1026338555120844860|1487301774867173536|1513548661165133914)$';
export const SNOWFLAKE_REGEX = '^[0-9]+$';
export const ORDER_CODE_REGEX = '^[0-9A-Za-z_-]+$';
export const NON_WHITESPACE_REGEX = '\\S';
export const NEWLINES_REGEX = '[ \\t]*[\\r\\n]+[ \\t]*';
export const MASK_2FA_LONG_REGEX = '^(...)..*$'; // >= 4 chars -> 9 chars (first 3 + 6 bullets)
export const MASK_2FA_MID_REGEX = '^(.).?.$'; // 2..3 chars -> 7 chars (first 1 + 6 bullets)
export const MASK_2FA_ONE_REGEX = '^.$'; // 1 char -> 6 bullets

export const ETA_GAMEPASS = '2 giờ — 48 giờ.';
export const ETA_ROBUX_CAYTHUE =
  '2 giờ — 3 ngày. (Nếu lâu hoặc đơn đặc biệt sẽ có thông báo lại thời gian cho bạn)';

export const LENDON_ALLOWED_ROLES = Object.freeze([
  Object.freeze({ id: '1468632899971584234', name: '« Huyết Nguyệt Yêu Hồ »', color: 15598215 }),
  Object.freeze({ id: '1495111239125438526', name: '« Supporter »', color: 16735702 }),
  Object.freeze({ id: '1487300505603407942', name: '« Shop »', color: 0 }),
  Object.freeze({ id: '1487172968105640069', name: '.', color: 0 }),
  Object.freeze({ id: '1468649836856344689', name: '« Huyễn Chủ »', color: 54527 }),
  Object.freeze({ id: '1519354498412314785', name: '« Tuyết Nguyệt Yêu Hồ »', color: 11134975 }),
  Object.freeze({ id: '1521913861660344320', name: 'Sêu sêu đẹp', color: 0 }),
  Object.freeze({ id: '1027173664069795921', name: '« Huyền Thiên Hồ Sứ »', color: 77190 }),
]);

export const CONFIRM_STAFF_ROLE_CSV = LENDON_ALLOWED_ROLES.map((r) => r.id).join(',');

export const DEFAULT_LENDON_BACKUP_OUT_PATH = path.join(
  ROOT,
  'tmp',
  'botghost_lendon_v2_pre_apply_backup.json',
);

const CANONICAL_NODE_OPTIONS = Object.freeze({
  advanced_message: {
    title: 'Send or Edit a Message',
    description: 'Send or edit a message with optional buttons and select menus.',
    isActionBlock: false,
  },
  wait_action: {
    title: 'Wait before running another action',
    description: 'Wait before executing another action',
    isActionBlock: false,
  },
  modal: {
    title: 'Send a Form',
    description: 'Send a form or modal and wait for a response',
    isActionBlock: false,
  },
  set_var: {
    title: 'Set Variable',
    description: 'Set the value of a custom variable',
    isActionBlock: false,
  },
  set_unique_variable: {
    title: 'Set a unique variable',
    description: 'Set a unique variable for every execution of this command or event.',
    isActionBlock: false,
  },
  string_manipulation: {
    title: 'Manipulate some text',
    description: 'Manipulate or format text and store the result in a variable',
    isActionBlock: false,
  },
  channel_edit: {
    title: 'Edit a Channel',
    description: 'Edits a channel in the server',
    isActionBlock: false,
  },
  channel_delete: {
    title: 'Delete a Channel',
    description: 'Deletes a channel in the server',
    isActionBlock: false,
  },
  comparison: {
    title: 'Comparison Condition',
    description: 'Run actions based on the difference between two values.',
    isActionBlock: false,
  },
  role: {
    title: 'Role Condition',
    description: 'Check if a user has a role',
    isActionBlock: false,
  },
  permissions: {
    title: 'Permissions Condition',
    description: 'Check if a user has permissions',
    isActionBlock: false,
  },
});

const STATE_EXPR = `{BGVAR_${STATE_BGVAR_REF}[{ld_ticket_ch}]}`;

/**
 * Pure JS replica of our BotGhost string_manipulation 3-step 2FA masking pipeline
 * for offline simulation & unit tests.
 */
export function simulateMask2fa(raw) {
  const trimmed = String(raw ?? '').trim();
  const clean = trimmed.replace(new RegExp(NEWLINES_REGEX, 'g'), ' / ').trim();
  const len = clean.length;
  const step1 = clean.replace(new RegExp(MASK_2FA_LONG_REGEX, 'gs'), '$1••••••');
  const step2 = step1.replace(new RegExp(MASK_2FA_MID_REGEX, 'gs'), '$1••••••');
  const masked = step2.replace(new RegExp(MASK_2FA_ONE_REGEX, 'gs'), '••••••');
  return { clean, len, masked };
}

function makeV2Validation() {
  return {
    isValid: true,
    emptyContainers: [],
    sectionsWithoutAccessories: [],
    emptyActionRows: [],
    sectionsWithoutText: [],
  };
}

/**
 * Helper to add a Components V2 `advanced_message` node AND all its matching
 * `v2_button_<compId>` `advMessageButton` nodes + `components_source` edges.
 */
function addV2Message(gb, msgId, {
  target,
  accentColor = null,
  ephemeral = false,
  editId = null,
  actionId = null,
  variable = null,
  commandLabel = null,
  successHandles = false,
  blocks = [],
  x = 0,
  y = 0,
}) {
  const cntId = `comp_${msgId}_cnt`;
  const components = [
    {
      id: cntId,
      type: 'container',
      parent_id: null,
      data: { accent_color: accentColor, spoiler: false },
    },
  ];
  const buttonSpecs = [];
  let seq = 0;

  for (const blk of blocks) {
    seq += 1;
    if (blk.type === 'text') {
      components.push({
        id: `comp_${msgId}_txt_${seq}`,
        type: 'text',
        parent_id: cntId,
        data: { content: blk.content, allowed_mentions: [] },
      });
    } else if (blk.type === 'separator') {
      components.push({
        id: `comp_${msgId}_sep_${seq}`,
        type: 'separator',
        parent_id: cntId,
        data: {
          ...(blk.spacing ? { spacing: blk.spacing } : {}),
          ...(blk.divider !== undefined ? { divider: String(blk.divider) } : {}),
        },
      });
    } else if (blk.type === 'media_gallery') {
      components.push({
        id: `comp_${msgId}_gal_${seq}`,
        type: 'media_gallery',
        parent_id: cntId,
        data: {
          items: blk.items.map((u) => ({ url: u, description: '', spoiler: false })),
        },
      });
    } else if (blk.type === 'section_thumb') {
      const secId = `comp_${msgId}_sec_${seq}`;
      components.push({
        id: secId,
        type: 'section',
        parent_id: cntId,
        data: { text_ids: [], accessory: null },
      });
      components.push({
        id: `comp_${msgId}_sectxt_${seq}`,
        type: 'text',
        parent_id: secId,
        data: { content: blk.content, allowed_mentions: [] },
      });
      components.push({
        id: `comp_${msgId}_secthb_${seq}`,
        type: 'thumbnail',
        parent_id: secId,
        data: { url: blk.thumbnailUrl, description: '', spoiler: false },
      });
    } else if (blk.type === 'action_row') {
      const rowId = `comp_${msgId}_row_${seq}`;
      components.push({
        id: rowId,
        type: 'action_row',
        parent_id: cntId,
        data: { components: [] },
      });
      for (const btn of blk.buttons || []) {
        const compId = btn.compId;
        const isLink = String(btn.style || '').toUpperCase() === 'LINK';
        const btnData = {
          label: btn.label,
          style: btn.style,
          v2ComponentId: compId,
          validated: true,
          ...(btn.emoji_id ? { emoji_id: btn.emoji_id } : {}),
          ...(btn.showReplies ? { showReplies: btn.showReplies } : {}),
          ...(isLink ? { URL: btn.url, url: btn.url } : {}),
          ...(btn.disableOnUse
            ? {
                disableOnUse: true,
                disableAfter: String(btn.disableAfter || '1'),
                ...(btn.disableText ? { disableText: btn.disableText } : {}),
              }
            : {}),
          ...(btn.pressLimit
            ? {
                press_limit: true,
                press_limit_total: String(btn.pressLimitTotal || '1'),
                ...(btn.pressLimitMessage ? { press_limit_message: btn.pressLimitMessage } : {}),
              }
            : {}),
          ...(btn.cooldownEnabled
            ? {
                cooldownEnabled: true,
                cooldownType: btn.cooldownType || 'global',
                cooldownDuration: String(btn.cooldownDuration),
                cooldown_message: btn.cooldownMessage || '',
              }
            : {}),
        };
        components.push({
          id: compId,
          type: 'button',
          parent_id: rowId,
          data: {
            node_options: {
              title: 'Button',
              description: 'ComponentsV2 button',
              v2ComponentId: compId,
              v2ParentId: rowId,
            },
            data: btnData,
            __selected: false,
          },
        });
        buttonSpecs.push({
          nodeId: `v2_button_${compId}`,
          compId,
          rowId,
          btnData,
          dx: btn.dx ?? 0,
          dy: btn.dy ?? 170,
        });
      }
    }
  }

  gb._addNode({
    id: msgId,
    type: 'action',
    draggable: true,
    position: { x, y },
    width: 440,
    height: 110,
    data: {
      node_options: { ...CANONICAL_NODE_OPTIONS.advanced_message },
      data: {
        type: 'advanced_message',
        message: { content: '', embeds: [] },
        messageType: 'basic',
        components: [],
        componentsV2Data: {
          version: 2,
          components,
          validation: makeV2Validation(),
        },
        useComponentsV2: true,
        target,
        validated: true,
        linked: true,
        ...(ephemeral ? { ephemeral: true, message_hidden: true, stay_hidden: true } : {}),
        ...(editId ? { editId } : {}),
        ...(actionId ? { action_id: actionId } : {}),
        ...(variable ? { variable } : {}),
        ...(commandLabel ? { command_label: commandLabel } : {}),
        ...(successHandles ? { success_handles: true } : {}),
      },
    },
  });

  const btnIds = {};
  buttonSpecs.forEach((spec, idx) => {
    gb._addNode({
      id: spec.nodeId,
      type: 'advMessageButton',
      draggable: true,
      position: { x: x + (spec.dx || (idx - (buttonSpecs.length - 1) / 2) * 280), y: y + spec.dy },
      width: 240,
      height: 100,
      data: {
        node_options: {
          title: 'Button',
          description: 'ComponentsV2 button',
          v2ComponentId: spec.compId,
          v2ParentId: spec.rowId,
        },
        data: { ...spec.btnData },
        validated: true,
      },
    });
    gb._addEdge({
      source: msgId,
      sourceHandle: 'components_source',
      target: spec.nodeId,
      type: 'step',
      animated: false,
      arrowHeadType: 'arrowclosed',
      id: `reactflow__edge-${msgId}components_source-${spec.nodeId}`,
    });
    btnIds[spec.compId] = spec.nodeId;
  });

  return { msgId, btnIds };
}

function addAction(gb, id, type, data, { x = 0, y = 0 } = {}) {
  const opts = CANONICAL_NODE_OPTIONS[type] || {
    title: type,
    description: type,
    isActionBlock: false,
  };
  return gb._addNode({
    id,
    type: 'action',
    draggable: true,
    position: { x, y },
    width: 340,
    height: 100,
    data: {
      node_options: { ...opts },
      data: {
        type,
        validated: true,
        linked: true,
        ...data,
      },
    },
  });
}

function addCond(gb, id, conditionType, data, { x = 0, y = 0 } = {}) {
  const opts = CANONICAL_NODE_OPTIONS[conditionType] || {
    title: 'Condition',
    description: conditionType,
    isActionBlock: false,
  };
  return gb._addNode({
    id,
    type: 'condition',
    draggable: true,
    position: { x, y },
    width: 350,
    height: 100,
    data: {
      node_options: { ...opts },
      data: {
        type: 'condition',
        condition_type: conditionType,
        multiple: false,
        target: { self: true },
        validated: true,
        linked: true,
        ...data,
      },
    },
  });
}

function addBranch(gb, condId, branchId, condType, data, { x = 0, y = 0 } = {}) {
  gb._addNode({
    id: branchId,
    type: 'conditionChild',
    draggable: true,
    position: { x, y },
    width: 260,
    height: 95,
    data: {
      node_options: { type: condType },
      data: {
        validated: true,
        ...data,
      },
    },
  });
  gb._addEdge({
    source: condId,
    target: branchId,
    type: 'step',
    animated: false,
    arrowHeadType: 'arrowclosed',
    id: `reactflow__edge-${condId}-${branchId}`,
  });
  return branchId;
}

function addUniqueVar(gb, id, reference, value, pos = { x: 0, y: 0 }) {
  return addAction(
    gb,
    id,
    'set_unique_variable',
    { reference, value, success_handles: false },
    pos,
  );
}

function addChannelStateSet(gb, id, stage, pos = { x: 0, y: 0 }) {
  return addAction(
    gb,
    id,
    'set_var',
    {
      reference: STATE_BGVAR_REF,
      value: `{ld_run_nonce}:${stage}`,
      key: '',
      target: { id: '{ld_ticket_ch}' },
      operation: 'unshift',
      text_operation: 'set',
      guild_id: '',
      success_handles: false,
    },
    pos,
  );
}

function addWait(gb, id, seconds = '1', pos = { x: 0, y: 0 }) {
  return addAction(
    gb,
    id,
    'wait_action',
    { seconds: String(seconds), success_handles: false },
    pos,
  );
}

function addModal(gb, id, modalId, pos = { x: 0, y: 0 }) {
  return addAction(
    gb,
    id,
    'modal',
    {
      modal_id: modalId,
      success_handles: false,
      modal_settings: {
        title: 'Thông tin tài khoản Roblox',
        components: [
          {
            type: 'text',
            label: 'Tài khoản (Username)',
            description: 'Tên đăng nhập tài khoản Roblox của bạn',
            variable: 'username',
            maxLength: '30',
            minLength: '',
            placeholder: 'Username là thứ bạn dùng để đăng nhập Roblox.',
            required: true,
            inputStyle: 'SHORT',
            defaultValue: '',
            hidden: '',
          },
          {
            type: 'text',
            label: 'Mật khẩu (Password)',
            description: 'Mật khẩu dùng để đăng nhập Roblox (chỉ gửi riêng cho người cày)',
            variable: 'password',
            maxLength: '100',
            minLength: '',
            placeholder: 'Password bạn dùng để đăng nhập tài khoản Roblox.',
            required: true,
            inputStyle: 'SHORT',
            defaultValue: '',
            hidden: '',
          },
          {
            type: 'text',
            label: 'Mã bảo mật (2FA Code)',
            description: 'Đưa ít nhất 2 mã 2FA trở lên',
            variable: '2fa_code',
            maxLength: '100',
            minLength: '6',
            placeholder: 'Đưa ít nhất 2 mã 2FA trở lên (cách nhau bằng dấu cách hoặc xuống dòng).',
            required: true,
            inputStyle: 'PARAGRAPH',
            defaultValue: '',
            hidden: '',
          },
          {
            type: 'text',
            label: 'Ghi chú thêm (không bắt buộc)',
            description: 'Có thể bỏ trống nếu không có yêu cầu thêm',
            variable: 'ghi_chu_them',
            maxLength: '100',
            minLength: '',
            placeholder: 'Ghi chú thêm cho nhân viên (có thể bỏ trống).',
            required: false,
            inputStyle: 'PARAGRAPH',
            defaultValue: '',
            hidden: '',
          },
        ],
      },
      ephemeral: false,
    },
    pos,
  );
}

function makeVideoLinkButton(compId) {
  return {
    compId,
    label: 'Video hướng dẫn tạo mã',
    style: 'LINK',
    emoji_id: LD_EMOJI.youtube,
    url: VIDEO_GUIDE_URL,
  };
}

/**
 * Adds the normalize, whitespace-2FA guard, 3-step 2FA masking, and note-flattening pipeline
 * right after a Modal submission.
 * Writes unified unique variables `ld_acc_user`, `ld_acc_pass`, `ld_acc_2fa`, `ld_note_final`,
 * and returns local mask/length variable names for that confirmation card.
 */
function addModalNormalizePipeline(gb, prefix, modalId, entryNodeId, invalid2faNodeId, { x = 0, y = 0 }) {
  const id2faFlat = `${prefix}_2fa_flat`;
  const id2faTrim = `${prefix}_2fa_trim`;
  const id2faNonEmptyCond = `${prefix}_2fa_valid_cond`;
  const id2faOk = `${prefix}_2fa_valid_ok`;
  const id2faBad = `${prefix}_2fa_valid_bad`;

  const idUser = `${prefix}_set_user`;
  const idPass = `${prefix}_set_pass`;
  const id2faSet = `${prefix}_set_2fa`;
  const id2faLen = `${prefix}_2fa_len`;
  const id2faM1 = `${prefix}_2fa_m1`;
  const id2faM2 = `${prefix}_2fa_m2`;
  const id2faM3 = `${prefix}_2fa_m3`;

  const idNoteFlat = `${prefix}_note_flat`;
  const idNoteTrim = `${prefix}_note_trim`;
  const idNoteCond = `${prefix}_note_cond`;
  const idNoteHas = `${prefix}_note_has`;
  const idNoteEmpty = `${prefix}_note_empty`;
  const idNoteSet = `${prefix}_set_note`;
  const idNoteDef = `${prefix}_set_note_def`;

  const vFlat = `${prefix}_v_2fa_flat`;
  const vClean = `${prefix}_v_2fa_clean`;
  const vLen = `${prefix}_v_2fa_len`;
  const vM1 = `${prefix}_v_2fa_m1`;
  const vM2 = `${prefix}_v_2fa_m2`;
  const vM3 = `${prefix}_v_2fa_m3`;
  const vNoteFlat = `${prefix}_v_note_flat`;
  const vNoteClean = `${prefix}_v_note_clean`;

  // 1. Trim FIRST, then flatten newlines -> ' / ', then validate 2FA (blocks '   \n  ' turning into '/')
  addAction(
    gb,
    id2faTrim,
    'string_manipulation',
    {
      success_handles: false,
      string: `{${modalId}.2fa_code}`,
      variable: vFlat,
      operation: { type: 'trim' },
    },
    { x, y },
  );
  addAction(
    gb,
    id2faFlat,
    'string_manipulation',
    {
      success_handles: false,
      string: `{${vFlat}}`,
      variable: vClean,
      operation: {
        type: 'regexReplace',
        search: NEWLINES_REGEX,
        replace: ' / ',
        flags: 'g',
      },
    },
    { x, y: y + 110 },
  );
  addCond(gb, id2faNonEmptyCond, 'comparison', { base_value: `{${vClean}}` }, { x, y: y + 220 });
  addBranch(
    gb,
    id2faNonEmptyCond,
    id2faOk,
    'comparison',
    { type: 'matches_pattern', comparison_value: NON_WHITESPACE_REGEX, ignoreCase: false },
    { x, y: y + 340 },
  );
  addBranch(gb, id2faNonEmptyCond, id2faBad, 'comparison', { type: 'else' }, { x: x + 280, y: y + 340 });

  // 2. Store unified credentials + 3-step partial 2FA mask
  addUniqueVar(gb, idUser, 'ld_acc_user', `{${modalId}.username}`, { x, y: y + 460 });
  addUniqueVar(gb, idPass, 'ld_acc_pass', `{${modalId}.password}`, { x, y: y + 570 });
  addUniqueVar(gb, id2faSet, 'ld_acc_2fa', `{${vClean}}`, { x, y: y + 680 });
  addAction(
    gb,
    id2faLen,
    'string_manipulation',
    {
      success_handles: false,
      string: `{${vClean}}`,
      variable: vLen,
      operation: { type: 'length' },
    },
    { x, y: y + 790 },
  );
  addAction(
    gb,
    id2faM1,
    'string_manipulation',
    {
      success_handles: false,
      string: `{${vClean}}`,
      variable: vM1,
      operation: {
        type: 'regexReplace',
        search: MASK_2FA_LONG_REGEX,
        replace: '$1••••••',
        flags: 'gs',
      },
    },
    { x, y: y + 900 },
  );
  addAction(
    gb,
    id2faM2,
    'string_manipulation',
    {
      success_handles: false,
      string: `{${vM1}}`,
      variable: vM2,
      operation: {
        type: 'regexReplace',
        search: MASK_2FA_MID_REGEX,
        replace: '$1••••••',
        flags: 'gs',
      },
    },
    { x, y: y + 1010 },
  );
  addAction(
    gb,
    id2faM3,
    'string_manipulation',
    {
      success_handles: false,
      string: `{${vM2}}`,
      variable: vM3,
      operation: {
        type: 'regexReplace',
        search: MASK_2FA_ONE_REGEX,
        replace: '••••••',
        flags: 'gs',
      },
    },
    { x, y: y + 1120 },
  );

  // 3. Flatten & trim optional ghi_chu_them (blank -> Không có)
  addAction(
    gb,
    idNoteFlat,
    'string_manipulation',
    {
      success_handles: false,
      string: `{${modalId}.ghi_chu_them}`,
      variable: vNoteFlat,
      operation: {
        type: 'regexReplace',
        search: NEWLINES_REGEX,
        replace: ' ',
        flags: 'g',
      },
    },
    { x, y: y + 1230 },
  );
  addAction(
    gb,
    idNoteTrim,
    'string_manipulation',
    {
      success_handles: false,
      string: `{${vNoteFlat}}`,
      variable: vNoteClean,
      operation: { type: 'trim' },
    },
    { x, y: y + 1340 },
  );
  addCond(gb, idNoteCond, 'comparison', { base_value: `{${vNoteClean}}` }, { x, y: y + 1450 });
  addBranch(
    gb,
    idNoteCond,
    idNoteHas,
    'comparison',
    { type: 'matches_pattern', comparison_value: NON_WHITESPACE_REGEX, ignoreCase: false },
    { x: x - 180, y: y + 1570 },
  );
  addBranch(gb, idNoteCond, idNoteEmpty, 'comparison', { type: 'else' }, { x: x + 180, y: y + 1570 });
  addUniqueVar(gb, idNoteSet, 'ld_note_final', `{${vNoteClean}}`, { x: x - 180, y: y + 1690 });
  addUniqueVar(gb, idNoteDef, 'ld_note_final', 'Không có', { x: x + 180, y: y + 1690 });

  gb.chain([entryNodeId, id2faTrim, id2faFlat, id2faNonEmptyCond]);
  gb.link(id2faBad, invalid2faNodeId);
  gb.chain([
    id2faOk,
    idUser,
    idPass,
    id2faSet,
    id2faLen,
    id2faM1,
    id2faM2,
    id2faM3,
    idNoteFlat,
    idNoteTrim,
    idNoteCond,
  ]);
  gb.link(idNoteHas, idNoteSet);
  gb.link(idNoteEmpty, idNoteDef);

  return {
    exitNodes: [idNoteSet, idNoteDef],
    maskVar: vM3,
    lenVar: vLen,
    bottomY: y + 1820,
  };
}

function buildConfirmCardBlocks({
  retryLabel = '',
  confirmCompId,
  retryCompId = null,
  videoCompId,
  maskVar,
  lenVar,
}) {
  const buttons = [
    {
      compId: confirmCompId,
      label: 'Xác nhận từ nhân viên',
      style: 'SUCCESS',
      emoji_id: LD_EMOJI.verified,
      showReplies: 'hide',
    },
  ];
  if (retryCompId) {
    buttons.push({
      compId: retryCompId,
      label: 'Điền lại thông tin',
      style: 'SECONDARY',
      emoji_id: LD_EMOJI.retry,
    });
  }
  buttons.push(makeVideoLinkButton(videoCompId));

  return [
    {
      type: 'text',
      content: `${LD_EMOJI.verified} **XÁC NHẬN ĐƠN HÀNG** ${LD_EMOJI.paimonPing}${retryLabel ? ` ${retryLabel}` : ''}\n`,
    },
    { type: 'separator' },
    {
      type: 'text',
      content:
        `${LD_EMOJI.member} **Khách hàng:** <@{option_tên_khách_hàng}>\n` +
        `${LD_EMOJI.staff} **Nhân viên phục vụ:** <@{ld_staff_id}>\n` +
        `${LD_EMOJI.roblox} **Tài khoản:** \`\` {ld_acc_user} \`\`\n` +
        `${LD_EMOJI.lock} **Mật khẩu:** \`Không hiển thị tại đây\`\n` +
        `${LD_EMOJI.shield} **Mã 2FA:** \`{${maskVar}}\` ({${lenVar}} ký tự — ẩn bớt bảo mật)\n` +
        `${LD_EMOJI.note} **Ghi chú thêm:** {ld_note_final}\n` +
        `${LD_EMOJI.orderType} **Loại đơn:** \`{option_loại_đơn}\`\n` +
        `${LD_EMOJI.product} **Sản phẩm mua:** \`{option_name}\`\n` +
        `${LD_EMOJI.price} **Giá đơn:** \`{option_cost}\`\n` +
        `${LD_EMOJI.ticketCode} **Mã đơn:** \`{ld_order_code}\`\n` +
        `${LD_EMOJI.location} **Ticket:** <#{ld_ticket_ch}>`,
    },
    { type: 'separator' },
    { type: 'action_row', buttons },
  ];
}

function buildStaffOrderBlocks({ header, statusLine, actionButton = null }) {
  const blocks = [
    {
      type: 'text',
      content: `${header} ${LD_EMOJI.paimonPing} <@&${SUPPORTER_ROLE_ID}>\n`,
    },
    { type: 'separator' },
    {
      type: 'text',
      content:
        `${LD_EMOJI.member} **Khách hàng:** <@{option_tên_khách_hàng}>\n` +
        `${LD_EMOJI.roblox} **Tài khoản:** \`\` {ld_acc_user} \`\`\n` +
        `${LD_EMOJI.lock} **Mật khẩu:** \`\` {ld_acc_pass} \`\`\n` +
        `${LD_EMOJI.shield} **Mã 2FA:** \`\` {ld_acc_2fa} \`\``,
    },
    { type: 'separator' },
    {
      type: 'text',
      content:
        `${LD_EMOJI.note} **Ghi chú thêm:** {ld_note_final}\n` +
        `${LD_EMOJI.staff} **Nhân viên phục vụ:** <@{ld_staff_id}> \`{BGVAR_ticketorders[{ld_staff_id}]}\``,
    },
    { type: 'separator' },
    {
      type: 'text',
      content:
        `${LD_EMOJI.orderType} **Loại đơn:** \`{option_loại_đơn}\`\n` +
        `${LD_EMOJI.product} **Sản phẩm mua:** \`{option_name}\`\n` +
        `${LD_EMOJI.price} **Giá đơn:** \`{option_cost}\`\n` +
        `${LD_EMOJI.ticketCode} **Mã đơn:** \`{ld_order_code}\`\n` +
        `${LD_EMOJI.location} **Ticket:** <#{ld_ticket_ch}>`,
    },
    { type: 'separator' },
    { type: 'text', content: statusLine },
  ];
  if (actionButton) {
    blocks.push({ type: 'action_row', buttons: [actionButton] });
  }
  return blocks;
}

export function buildLendonV2Command() {
  const gb = new GraphBuilder();

  // ── 1. Root & 5 Options (4 required + 1 optional) ──
  gb.rootSlash('lendon', 'Lên đơn nhanh gọn (Gamepass / Robux / Cày thuê)', {
    ephemeral: false,
    allow_dms: false,
    hide_without_permissions: false,
  });
  const rootNode = gb.nodes.find((n) => n.id === 'root');
  rootNode.data.data.permissions = {
    allowed_roles: LENDON_ALLOWED_ROLES.map((r) => ({ ...r })),
    banned_roles: [],
    banned_channels: [],
    banned_users: [],
    required_permissions: [],
  };

  gb.option('loại_đơn', 'string', 'Chọn loại đơn (tự động chuyển Category & ETA).', {
    required: true,
    choices: ['Gamepass', 'Robux', 'Cày thuê'],
    x: 420,
    y: -140,
  });
  gb.option('name', 'string', 'Tên dịch vụ (Ghi rõ để nhân viên cày biết đơn gì mà làm).', {
    required: true,
    choices: [],
    x: 420,
    y: -40,
  });
  gb.option('cost', 'string', 'Tổng đơn này bao nhiêu tiền? (VD: 20k, 40k).', {
    required: true,
    x: 420,
    y: 60,
  });
  gb.option('tên_khách_hàng', 'user', 'Tag khách hàng của đơn này.', {
    required: true,
    x: 420,
    y: 160,
  });
  gb.option('nhân_viên_phục_vụ', 'user', 'Tùy chọn: Tag nhân viên phục vụ (bỏ trống = tự lấy bạn).', {
    required: false,
    x: 420,
    y: 260,
  });

  // Neutral shop-branded ephemeral V2 Error Handler (L2)
  gb.errorHandlerWait('err_wait', { useComponentsV2: true, attachFallback: false });
  addV2Message(gb, 'err_fallback_msg', {
    target: { reply: true },
    ephemeral: true,
    accentColor: '#ef4444',
    blocks: [
      { type: 'text', content: '### <:ui_warn:1574471892511891537> Hệ Thống Tạm Gián Đoạn' },
      { type: 'separator', spacing: 'SMALL', divider: true },
      {
        type: 'text',
        content:
          'Hệ thống lên đơn đang tạm gián đoạn kết nối hoặc thao tác quá nhanh. Vui lòng thử lại sau vài giây nhé!\n-# Chi tiết: {error_reason} ({error_block})',
      },
    ],
    x: -450,
    y: 380,
  });
  gb.link('err_wait', 'err_fallback_msg');

  // ── 2. Root Auto-Context & Persistent Channel State Init ──
  addUniqueVar(gb, 'ld_init_ticket_ch', 'ld_ticket_ch', '{channel_id}', { x: 0, y: 240 });
  addUniqueVar(gb, 'ld_init_nonce', 'ld_run_nonce', '{time_now_unix}', { x: 0, y: 350 });
  addChannelStateSet(gb, 'ld_init_state_var', 'init', { x: 0, y: 460 });

  // Validate loại_đơn + set ETA
  addCond(gb, 'ld_eta_cond', 'comparison', { base_value: '{option_loại_đơn}' }, { x: 0, y: 580 });
  addBranch(
    gb,
    'ld_eta_cond',
    'ld_eta_gp',
    'comparison',
    { type: 'equal_to', comparison_value: 'Gamepass', ignoreCase: false },
    { x: -320, y: 700 },
  );
  addBranch(
    gb,
    'ld_eta_cond',
    'ld_eta_rb',
    'comparison',
    { type: 'equal_to', comparison_value: 'Robux', ignoreCase: false },
    { x: 0, y: 700 },
  );
  addBranch(
    gb,
    'ld_eta_cond',
    'ld_eta_ct',
    'comparison',
    { type: 'equal_to', comparison_value: 'Cày thuê', ignoreCase: false },
    { x: 320, y: 700 },
  );
  addBranch(gb, 'ld_eta_cond', 'ld_eta_bad', 'comparison', { type: 'else' }, { x: 640, y: 700 });

  addUniqueVar(gb, 'ld_set_eta_gp', 'ld_eta', ETA_GAMEPASS, { x: -320, y: 820 });
  addUniqueVar(gb, 'ld_set_eta_rb', 'ld_eta', ETA_ROBUX_CAYTHUE, { x: 0, y: 820 });
  addUniqueVar(gb, 'ld_set_eta_ct', 'ld_eta', ETA_ROBUX_CAYTHUE, { x: 320, y: 820 });
  addV2Message(gb, 'act_ld_bad_order_type', {
    target: { reply: true },
    ephemeral: true,
    accentColor: '#ef4444',
    blocks: [{ type: 'text', content: '<:ui_warn:1574471892511891537> **Loại đơn không hợp lệ!**' }],
    x: 640,
    y: 820,
  });

  // Resolve staff ID (optional option_nhân_viên_phục_vụ -> fallback {user_id})
  addCond(
    gb,
    'ld_staff_cond',
    'comparison',
    { base_value: '{option_nhân_viên_phục_vụ}' },
    { x: 0, y: 960 },
  );
  addBranch(
    gb,
    'ld_staff_cond',
    'ld_staff_has_opt',
    'comparison',
    { type: 'matches_pattern', comparison_value: SNOWFLAKE_REGEX, ignoreCase: false },
    { x: -200, y: 1080 },
  );
  addBranch(gb, 'ld_staff_cond', 'ld_staff_use_self', 'comparison', { type: 'else' }, { x: 200, y: 1080 });
  addUniqueVar(gb, 'ld_set_staff_opt', 'ld_staff_id', '{option_nhân_viên_phục_vụ}', { x: -200, y: 1200 });
  addUniqueVar(gb, 'ld_set_staff_self', 'ld_staff_id', '{user_id}', { x: 200, y: 1200 });

  // Resolve order code (auto {BGVAR_ticket_ma_don_hang} -> fallback {time_ahead_unix_s_1})
  addCond(
    gb,
    'ld_code_cond',
    'comparison',
    { base_value: '{BGVAR_ticket_ma_don_hang}' },
    { x: 0, y: 1340 },
  );
  addBranch(
    gb,
    'ld_code_cond',
    'ld_code_from_tkt',
    'comparison',
    { type: 'matches_pattern', comparison_value: ORDER_CODE_REGEX, ignoreCase: false },
    { x: -200, y: 1460 },
  );
  addBranch(gb, 'ld_code_cond', 'ld_code_fallback', 'comparison', { type: 'else' }, { x: 200, y: 1460 });
  addUniqueVar(gb, 'ld_set_code_tkt', 'ld_order_code', '{BGVAR_ticket_ma_don_hang}', { x: -200, y: 1580 });
  addUniqueVar(gb, 'ld_set_code_gen', 'ld_order_code', '{time_ahead_unix_s_1}', { x: 200, y: 1580 });

  gb.chain(['root', 'ld_init_ticket_ch', 'ld_init_nonce', 'ld_init_state_var', 'ld_eta_cond']);
  gb.link('ld_eta_gp', 'ld_set_eta_gp');
  gb.link('ld_eta_rb', 'ld_set_eta_rb');
  gb.link('ld_eta_ct', 'ld_set_eta_ct');
  gb.link('ld_eta_bad', 'act_ld_bad_order_type');
  gb.link('ld_set_eta_gp', 'ld_staff_cond');
  gb.link('ld_set_eta_rb', 'ld_staff_cond');
  gb.link('ld_set_eta_ct', 'ld_staff_cond');
  gb.link('ld_staff_has_opt', 'ld_set_staff_opt');
  gb.link('ld_staff_use_self', 'ld_set_staff_self');
  gb.link('ld_set_staff_opt', 'ld_code_cond');
  gb.link('ld_set_staff_self', 'ld_code_cond');
  gb.link('ld_code_from_tkt', 'ld_set_code_tkt');
  gb.link('ld_code_fallback', 'ld_set_code_gen');

  // ── 3. Message 1: Initial Order Confirmation Card (`act_init_card`, saves `ld_init_msg_id`) ──
  const initMsg = addV2Message(gb, 'act_init_card', {
    target: { reply: true },
    variable: 'ld_init_msg_id',
    editId: 'ld_init_card_edit',
    commandLabel: 'XÁC NHẬN THÔNG TIN + GỬI ACC',
    blocks: [
      {
        type: 'text',
        content:
          `${LD_EMOJI.verified} **XÁC NHẬN THÔNG TIN ĐƠN HÀNG** ${LD_EMOJI.verified}\n`,
      },
      { type: 'separator', spacing: 'LARGE' },
      {
        type: 'text',
        content:
          `${LD_EMOJI.member} **Khách hàng:** <@{option_tên_khách_hàng}>\n` +
          `${LD_EMOJI.staff} **Nhân viên phục vụ:** <@{ld_staff_id}>\n` +
          `${LD_EMOJI.orderType} **Loại đơn:** \`{option_loại_đơn}\`\n` +
          `${LD_EMOJI.product} **Sản phẩm mua:** \`{option_name}\`\n` +
          `${LD_EMOJI.price} **Giá đơn:** \`{option_cost}\`\n` +
          `${LD_EMOJI.ticketCode} **Mã đơn:** \`{ld_order_code}\`\n` +
          `${LD_EMOJI.location} **Ticket:** <#{ld_ticket_ch}>`,
      },
      { type: 'separator' },
      {
        type: 'text',
        content:
          `${LD_EMOJI.blueArrow} *Khách hàng sau khi xác nhận đúng thông tin thì ấn nút gửi tài khoản ở bên dưới:*`,
      },
      {
        type: 'action_row',
        buttons: [
          {
            compId: 'comp_ld_init_btn_acc',
            label: 'Gửi tài khoản',
            style: 'PRIMARY',
            emoji_id: LD_EMOJI.roblox,
            dx: -160,
          },
          {
            ...makeVideoLinkButton('comp_ld_init_btn_vid'),
            dx: 160,
          },
        ],
      },
      {
        type: 'text',
        content:
          `${LD_EMOJI.aaWarn} Để đảm bảo an toàn, khách hàng **KHÔNG** đưa bất kì thông tin tài khoản nào cho nhân viên trong ticket. **CHỈ ĐƯA** thông qua nút ở trên.`,
      },
    ],
    x: 0,
    y: 1740,
  });
  gb.link('ld_set_code_tkt', 'act_init_card');
  gb.link('ld_set_code_gen', 'act_init_card');

  // Shared ephemeral warnings
  addV2Message(gb, 'act_ld_cust_only_deny', {
    target: { reply: true },
    ephemeral: true,
    accentColor: '#ef4444',
    blocks: [
      {
        type: 'text',
        content:
          '<:ui_warn:1574471892511891537> Chỉ khách hàng (<@{option_tên_khách_hàng}>) mới có thể bấm nút này để gửi thông tin tài khoản!',
      },
    ],
    x: 680,
    y: 2100,
  });

  addV2Message(gb, 'act_ld_already_submitted_deny', {
    target: { reply: true },
    ephemeral: true,
    accentColor: '#f59e0b',
    blocks: [
      {
        type: 'text',
        content:
          '<:ui_warn:1574471892511891537> Thông tin tài khoản đã được gửi rồi! Nếu cần sửa lại, vui lòng bấm nút **Điền lại thông tin** ở bảng xác nhận bên dưới nhé.',
      },
    ],
    x: 680,
    y: 2260,
  });

  addV2Message(gb, 'act_ld_invalid_2fa_deny', {
    target: { reply: true },
    ephemeral: true,
    accentColor: '#ef4444',
    blocks: [
      {
        type: 'text',
        content:
          '<:ui_warn:1574471892511891537> Mã bảo mật 2FA không được để trống! Vui lòng bấm lại nút và đưa ít nhất **2 mã 2FA trở lên** nhé.',
      },
    ],
    x: 680,
    y: 2420,
  });

  addV2Message(gb, 'act_ld_already_approved_deny', {
    target: { reply: true },
    ephemeral: true,
    accentColor: '#f59e0b',
    blocks: [
      {
        type: 'text',
        content:
          '<:ui_warn:1574471892511891537> Đơn hàng này đã được nhân viên xác nhận và đẩy đi xử lý rồi! Nếu cần cập nhật lại tài khoản, vui lòng bấm nút **Gọi nhân viên hỗ trợ** nhé.',
      },
    ],
    x: 1020,
    y: 2600,
  });

  // ── 4. Attempt 1: Customer clicks `Gửi tài khoản` -> Customer Check -> Persistent State == init -> Modal 1 -> Post-Submit State Check -> Normalize -> Set submitted -> Msg 2 + Lock Msg 1 ──
  addCond(gb, 'ld_m1_cust_cond', 'comparison', { base_value: '{user_id}' }, { x: -160, y: 2050 });
  addBranch(
    gb,
    'ld_m1_cust_cond',
    'ld_m1_cust_ok',
    'comparison',
    { type: 'equal_to', comparison_value: '{option_tên_khách_hàng}', ignoreCase: false },
    { x: -160, y: 2170 },
  );
  addBranch(gb, 'ld_m1_cust_cond', 'ld_m1_cust_no', 'comparison', { type: 'else' }, { x: 240, y: 2170 });
  gb.link(initMsg.btnIds.comp_ld_init_btn_acc, 'ld_m1_cust_cond');
  gb.link('ld_m1_cust_no', 'act_ld_cust_only_deny');

  // Pre-modal atomic state check (blocks double-click on Gửi tài khoản)
  addCond(gb, 'ld_m1_pre_state_cond', 'comparison', { base_value: STATE_EXPR }, { x: -160, y: 2290 });
  addBranch(
    gb,
    'ld_m1_pre_state_cond',
    'ld_m1_pre_state_ok',
    'comparison',
    { type: 'equal_to', comparison_value: '{ld_run_nonce}:init', ignoreCase: false },
    { x: -160, y: 2410 },
  );
  addBranch(gb, 'ld_m1_pre_state_cond', 'ld_m1_pre_state_dup', 'comparison', { type: 'else' }, { x: 240, y: 2410 });
  gb.link('ld_m1_cust_ok', 'ld_m1_pre_state_cond');
  gb.link('ld_m1_pre_state_dup', 'act_ld_already_submitted_deny');

  addModal(gb, 'act_modal_1', 'lendon-acc', { x: -160, y: 2530 });
  gb.link('ld_m1_pre_state_ok', 'act_modal_1');

  // Post-modal atomic state check (blocks race where customer opened 2 modals before lock)
  addCond(gb, 'ld_m1_post_state_cond', 'comparison', { base_value: STATE_EXPR }, { x: -160, y: 2650 });
  addBranch(
    gb,
    'ld_m1_post_state_cond',
    'ld_m1_post_state_ok',
    'comparison',
    { type: 'equal_to', comparison_value: '{ld_run_nonce}:init', ignoreCase: false },
    { x: -160, y: 2770 },
  );
  addBranch(gb, 'ld_m1_post_state_cond', 'ld_m1_post_state_dup', 'comparison', { type: 'else' }, { x: 240, y: 2770 });
  gb.link('act_modal_1', 'ld_m1_post_state_cond');
  gb.link('ld_m1_post_state_dup', 'act_ld_already_submitted_deny');

  const norm1 = addModalNormalizePipeline(
    gb,
    'ld_m1',
    'lendon-acc',
    'ld_m1_post_state_ok',
    'act_ld_invalid_2fa_deny',
    { x: -160, y: 2890 },
  );

  // Atomically mark channel state = submitted BEFORE posting confirm card
  addChannelStateSet(gb, 'ld_mark_submitted', 'submitted', { x: -160, y: norm1.bottomY });
  for (const ex of norm1.exitNodes) gb.link(ex, 'ld_mark_submitted');

  // Message 2: Confirmation card in ticket (saves `ld_confirm_msg_id` for deterministic editViaId!)
  const confirmMsg1 = addV2Message(gb, 'act_confirm_card', {
    target: { reply: true },
    variable: 'ld_confirm_msg_id',
    accentColor: '#ff1a6b',
    editId: 'ld_confirm_card_1',
    commandLabel: 'Xác nhận đơn hàng (Lần 1)',
    blocks: buildConfirmCardBlocks({
      confirmCompId: 'comp_ld_cf_btn_1',
      retryCompId: 'comp_ld_rt_btn_1',
      videoCompId: 'comp_ld_vid_cf_1',
      maskVar: norm1.maskVar,
      lenVar: norm1.lenVar,
    }),
    x: -160,
    y: norm1.bottomY + 130,
  });
  gb.link('ld_mark_submitted', 'act_confirm_card');

  // Lock Message 1 immediately via editViaId (removes `Gửi tài khoản`)
  addV2Message(gb, 'act_init_card_locked', {
    target: {
      editViaId: true,
      channel_id: '{ld_ticket_ch}',
      message_id: '{ld_init_msg_id}',
      keep_components: false,
    },
    accentColor: '#22c55e',
    commandLabel: 'Khóa nút Gửi tài khoản',
    blocks: [
      {
        type: 'text',
        content:
          `${LD_EMOJI.verified} **THÔNG TIN ĐƠN HÀNG (ĐÃ GỬI TÀI KHOẢN)** ${LD_EMOJI.verified}\n`,
      },
      { type: 'separator', spacing: 'LARGE' },
      {
        type: 'text',
        content:
          `${LD_EMOJI.member} **Khách hàng:** <@{option_tên_khách_hàng}>\n` +
          `${LD_EMOJI.staff} **Nhân viên phục vụ:** <@{ld_staff_id}>\n` +
          `${LD_EMOJI.orderType} **Loại đơn:** \`{option_loại_đơn}\`\n` +
          `${LD_EMOJI.product} **Sản phẩm mua:** \`{option_name}\`\n` +
          `${LD_EMOJI.price} **Giá đơn:** \`{option_cost}\`\n` +
          `${LD_EMOJI.ticketCode} **Mã đơn:** \`{ld_order_code}\`\n` +
          `${LD_EMOJI.location} **Ticket:** <#{ld_ticket_ch}>`,
      },
      { type: 'separator' },
      {
        type: 'text',
        content:
          `${LD_EMOJI.check} *Khách hàng đã gửi thông tin tài khoản. Vui lòng kiểm tra bảng xác nhận bên dưới!*`,
      },
      {
        type: 'action_row',
        buttons: [makeVideoLinkButton('comp_ld_init_locked_vid')],
      },
    ],
    x: -660,
    y: norm1.bottomY + 260,
  });
  gb.link('act_confirm_card', 'act_init_card_locked');

  // ── 5. Attempt 2 (Retry 1): Customer clicks `Điền lại thông tin` -> Check Customer + Persistent State == submitted -> Modal 2 -> Edit Msg 2 via editViaId ──
  const r1X = 560;
  const r1Y = norm1.bottomY + 420;
  addCond(gb, 'ld_r1_cust_cond', 'comparison', { base_value: '{user_id}' }, { x: r1X, y: r1Y });
  addBranch(
    gb,
    'ld_r1_cust_cond',
    'ld_r1_cust_ok',
    'comparison',
    { type: 'equal_to', comparison_value: '{option_tên_khách_hàng}', ignoreCase: false },
    { x: r1X, y: r1Y + 120 },
  );
  addBranch(gb, 'ld_r1_cust_cond', 'ld_r1_cust_no', 'comparison', { type: 'else' }, { x: r1X + 260, y: r1Y + 120 });
  gb.link(confirmMsg1.btnIds.comp_ld_rt_btn_1, 'ld_r1_cust_cond');
  gb.link('ld_r1_cust_no', 'act_ld_cust_only_deny');

  addCond(gb, 'ld_r1_state_cond', 'comparison', { base_value: STATE_EXPR }, { x: r1X, y: r1Y + 240 });
  addBranch(
    gb,
    'ld_r1_state_cond',
    'ld_r1_state_ok',
    'comparison',
    { type: 'equal_to', comparison_value: '{ld_run_nonce}:submitted', ignoreCase: false },
    { x: r1X, y: r1Y + 360 },
  );
  addBranch(gb, 'ld_r1_state_cond', 'ld_r1_state_no', 'comparison', { type: 'else' }, { x: r1X + 260, y: r1Y + 360 });
  gb.link('ld_r1_cust_ok', 'ld_r1_state_cond');
  gb.link('ld_r1_state_no', 'act_ld_already_approved_deny');

  addModal(gb, 'act_modal_2', 'lendon-acc-retry', { x: r1X, y: r1Y + 480 });
  gb.link('ld_r1_state_ok', 'act_modal_2');

  // Post-modal atomic state check (blocks race where staff approved while customer typed Modal 2)
  addCond(gb, 'ld_r1_post_state_cond', 'comparison', { base_value: STATE_EXPR }, { x: r1X, y: r1Y + 600 });
  addBranch(
    gb,
    'ld_r1_post_state_cond',
    'ld_r1_post_state_ok',
    'comparison',
    { type: 'equal_to', comparison_value: '{ld_run_nonce}:submitted', ignoreCase: false },
    { x: r1X, y: r1Y + 720 },
  );
  addBranch(gb, 'ld_r1_post_state_cond', 'ld_r1_post_state_no', 'comparison', { type: 'else' }, { x: r1X + 260, y: r1Y + 720 });
  gb.link('act_modal_2', 'ld_r1_post_state_cond');
  gb.link('ld_r1_post_state_no', 'act_ld_already_approved_deny');

  const norm2 = addModalNormalizePipeline(
    gb,
    'ld_m2',
    'lendon-acc-retry',
    'ld_r1_post_state_ok',
    'act_ld_invalid_2fa_deny',
    { x: r1X, y: r1Y + 840 },
  );

  addV2Message(gb, 'act_retry1_ack', {
    target: { reply: true },
    ephemeral: true,
    accentColor: '#22c55e',
    blocks: [
      {
        type: 'text',
        content:
          `${LD_EMOJI.verified} Đã cập nhật lại thông tin tài khoản vào bảng xác nhận!`,
      },
    ],
    x: r1X,
    y: norm2.bottomY,
  });
  for (const ex of norm2.exitNodes) gb.link(ex, 'act_retry1_ack');

  addWait(gb, 'ld_wait_edit_r1', '1', { x: r1X, y: norm2.bottomY + 130 });
  const confirmMsg2 = addV2Message(gb, 'act_confirm_card_r1', {
    target: {
      editViaId: true,
      channel_id: '{ld_ticket_ch}',
      message_id: '{ld_confirm_msg_id}',
      keep_components: false,
    },
    accentColor: '#ff1a6b',
    commandLabel: 'Xác nhận đơn hàng (Sửa lần 1)',
    blocks: buildConfirmCardBlocks({
      retryLabel: '*(Đã cập nhật lại)*',
      confirmCompId: 'comp_ld_cf_btn_2',
      retryCompId: 'comp_ld_rt_btn_2',
      videoCompId: 'comp_ld_vid_cf_2',
      maskVar: norm2.maskVar,
      lenVar: norm2.lenVar,
    }),
    x: r1X,
    y: norm2.bottomY + 260,
  });
  gb.chain(['act_retry1_ack', 'ld_wait_edit_r1', 'act_confirm_card_r1']);

  // ── 6. Attempt 3 (Retry 2 — Final Retry): Modal 3 -> Edit Msg 2 via editViaId ──
  const r2X = 1220;
  const r2Y = norm2.bottomY + 560;
  addCond(gb, 'ld_r2_cust_cond', 'comparison', { base_value: '{user_id}' }, { x: r2X, y: r2Y });
  addBranch(
    gb,
    'ld_r2_cust_cond',
    'ld_r2_cust_ok',
    'comparison',
    { type: 'equal_to', comparison_value: '{option_tên_khách_hàng}', ignoreCase: false },
    { x: r2X, y: r2Y + 120 },
  );
  addBranch(gb, 'ld_r2_cust_cond', 'ld_r2_cust_no', 'comparison', { type: 'else' }, { x: r2X + 260, y: r2Y + 120 });
  gb.link(confirmMsg2.btnIds.comp_ld_rt_btn_2, 'ld_r2_cust_cond');
  gb.link('ld_r2_cust_no', 'act_ld_cust_only_deny');

  addCond(gb, 'ld_r2_state_cond', 'comparison', { base_value: STATE_EXPR }, { x: r2X, y: r2Y + 240 });
  addBranch(
    gb,
    'ld_r2_state_cond',
    'ld_r2_state_ok',
    'comparison',
    { type: 'equal_to', comparison_value: '{ld_run_nonce}:submitted', ignoreCase: false },
    { x: r2X, y: r2Y + 360 },
  );
  addBranch(gb, 'ld_r2_state_cond', 'ld_r2_state_no', 'comparison', { type: 'else' }, { x: r2X + 260, y: r2Y + 360 });
  gb.link('ld_r2_cust_ok', 'ld_r2_state_cond');
  gb.link('ld_r2_state_no', 'act_ld_already_approved_deny');

  addModal(gb, 'act_modal_3', 'lendon-acc-retry2', { x: r2X, y: r2Y + 480 });
  gb.link('ld_r2_state_ok', 'act_modal_3');

  addCond(gb, 'ld_r2_post_state_cond', 'comparison', { base_value: STATE_EXPR }, { x: r2X, y: r2Y + 600 });
  addBranch(
    gb,
    'ld_r2_post_state_cond',
    'ld_r2_post_state_ok',
    'comparison',
    { type: 'equal_to', comparison_value: '{ld_run_nonce}:submitted', ignoreCase: false },
    { x: r2X, y: r2Y + 720 },
  );
  addBranch(gb, 'ld_r2_post_state_cond', 'ld_r2_post_state_no', 'comparison', { type: 'else' }, { x: r2X + 260, y: r2Y + 720 });
  gb.link('act_modal_3', 'ld_r2_post_state_cond');
  gb.link('ld_r2_post_state_no', 'act_ld_already_approved_deny');

  const norm3 = addModalNormalizePipeline(
    gb,
    'ld_m3',
    'lendon-acc-retry2',
    'ld_r2_post_state_ok',
    'act_ld_invalid_2fa_deny',
    { x: r2X, y: r2Y + 840 },
  );

  addV2Message(gb, 'act_retry2_ack', {
    target: { reply: true },
    ephemeral: true,
    accentColor: '#22c55e',
    blocks: [
      {
        type: 'text',
        content:
          `${LD_EMOJI.verified} Đã cập nhật lại thông tin tài khoản vào bảng xác nhận!`,
      },
    ],
    x: r2X,
    y: norm3.bottomY,
  });
  for (const ex of norm3.exitNodes) gb.link(ex, 'act_retry2_ack');

  addWait(gb, 'ld_wait_edit_r2', '1', { x: r2X, y: norm3.bottomY + 130 });
  const confirmMsg3 = addV2Message(gb, 'act_confirm_card_r2', {
    target: {
      editViaId: true,
      channel_id: '{ld_ticket_ch}',
      message_id: '{ld_confirm_msg_id}',
      keep_components: false,
    },
    accentColor: '#ff1a6b',
    commandLabel: 'Xác nhận đơn hàng (Sửa lần 2)',
    blocks: buildConfirmCardBlocks({
      retryLabel: '*(Đã cập nhật lại lần 2)*',
      confirmCompId: 'comp_ld_cf_btn_3',
      retryCompId: null,
      videoCompId: 'comp_ld_vid_cf_3',
      maskVar: norm3.maskVar,
      lenVar: norm3.lenVar,
    }),
    x: r2X,
    y: norm3.bottomY + 260,
  });
  gb.chain(['act_retry2_ack', 'ld_wait_edit_r2', 'act_confirm_card_r2']);

  // ── 7. Unified Staff Confirmation Gate (`ld_cf_uid`) — Shared by all 3 Confirmation buttons ──
  const cfX = -160;
  const cfY = norm3.bottomY + 520;
  addCond(gb, 'ld_cf_uid', 'comparison', { base_value: '{user_id}' }, { x: cfX, y: cfY });
  addBranch(
    gb,
    'ld_cf_uid',
    'ld_cf_fuy',
    'comparison',
    { type: 'equal_to', comparison_value: FUYUMI_ID, ignoreCase: false },
    { x: cfX - 320, y: cfY + 120 },
  );
  addBranch(
    gb,
    'ld_cf_uid',
    'ld_cf_own',
    'comparison',
    { type: 'equal_to', comparison_value: OWNER_ID, ignoreCase: false },
    { x: cfX - 80, y: cfY + 120 },
  );
  addBranch(gb, 'ld_cf_uid', 'ld_cf_uelse', 'comparison', { type: 'else' }, { x: cfX + 200, y: cfY + 120 });

  gb.link(confirmMsg1.btnIds.comp_ld_cf_btn_1, 'ld_cf_uid');
  gb.link(confirmMsg2.btnIds.comp_ld_cf_btn_2, 'ld_cf_uid');
  gb.link(confirmMsg3.btnIds.comp_ld_cf_btn_3, 'ld_cf_uid');

  addCond(gb, 'ld_cf_perm', 'permissions', {}, { x: cfX + 200, y: cfY + 240 });
  addBranch(
    gb,
    'ld_cf_perm',
    'ld_cf_adm',
    'permissions',
    { type: 'has_one', permissions: ['ADMINISTRATOR'] },
    { x: cfX + 60, y: cfY + 360 },
  );
  addBranch(gb, 'ld_cf_perm', 'ld_cf_pelse', 'permissions', { type: 'else' }, { x: cfX + 340, y: cfY + 360 });
  gb.link('ld_cf_uelse', 'ld_cf_perm');

  addCond(gb, 'ld_cf_role', 'role', {}, { x: cfX + 340, y: cfY + 480 });
  addBranch(
    gb,
    'ld_cf_role',
    'ld_cf_role_ok',
    'role',
    {
      id: CONFIRM_STAFF_ROLE_CSV,
      name: 'Staff & Shop',
      option: 'channel',
      not: false,
      any_of: true,
      all_of: false,
    },
    { x: cfX + 200, y: cfY + 600 },
  );
  addBranch(gb, 'ld_cf_role', 'ld_cf_role_no', 'role', { type: 'else' }, { x: cfX + 520, y: cfY + 600 });
  gb.link('ld_cf_pelse', 'ld_cf_role');

  addV2Message(gb, 'act_ld_cf_deny', {
    target: { reply: true },
    ephemeral: true,
    blocks: [
      {
        type: 'text',
        content:
          'Bạn không có quyền để sử dụng chức năng này. Đây là button cho nhân viên xác nhận! <:kannawave:1269623555071410209>\n',
      },
    ],
    x: cfX + 520,
    y: cfY + 720,
  });
  gb.link('ld_cf_role_no', 'act_ld_cf_deny');

  // Persistent atomic double-click guard (`BGVAR_details_ticket == {ld_run_nonce}:submitted`)
  const gateY = cfY + 740;
  addCond(gb, 'ld_cf_dup_cond', 'comparison', { base_value: STATE_EXPR }, { x: cfX - 80, y: gateY });
  addBranch(
    gb,
    'ld_cf_dup_cond',
    'ld_cf_dup_ok',
    'comparison',
    { type: 'equal_to', comparison_value: '{ld_run_nonce}:submitted', ignoreCase: false },
    { x: cfX - 80, y: gateY + 120 },
  );
  addBranch(gb, 'ld_cf_dup_cond', 'ld_cf_dup_yes', 'comparison', { type: 'else' }, { x: cfX + 240, y: gateY + 120 });

  gb.link('ld_cf_fuy', 'ld_cf_dup_cond');
  gb.link('ld_cf_own', 'ld_cf_dup_cond');
  gb.link('ld_cf_adm', 'ld_cf_dup_cond');
  gb.link('ld_cf_role_ok', 'ld_cf_dup_cond');
  gb.link('ld_cf_dup_yes', 'act_ld_already_approved_deny');

  // Atomically mark channel state = approved (pre-approval in-ticket mutex complete)
  addChannelStateSet(gb, 'ld_mark_approved', 'approved', { x: cfX - 80, y: gateY + 240 });
  gb.link('ld_cf_dup_ok', 'ld_mark_approved');

  // R1-C3 FIX: Explicit ephemeral interaction ack (since act_processing_edit uses editViaId REST PATCH)
  addV2Message(gb, 'act_cf_approved_ack', {
    target: { reply: true },
    ephemeral: true,
    accentColor: '#22c55e',
    commandLabel: 'Phản hồi xác nhận đơn (Ephemeral)',
    blocks: [
      {
        type: 'text',
        content:
          `${LD_EMOJI.verified} Đã xác nhận đơn hàng & đẩy sang kênh cày thành công!`,
      },
    ],
    x: cfX - 80,
    y: gateY + 350,
  });
  gb.link('ld_mark_approved', 'act_cf_approved_ack');

  // ── 8. Edit Ticket Confirmation Card -> Processing Card via editViaId (2m Cooldown Call Staff + Video Link) ──
  const procY = gateY + 480;
  const procMsg = addV2Message(gb, 'act_processing_edit', {
    target: {
      editViaId: true,
      channel_id: '{ld_ticket_ch}',
      message_id: '{ld_confirm_msg_id}',
      keep_components: false,
    },
    commandLabel: 'Đơn đang tiến hành xử lý (Ticket)',
    blocks: [
      {
        type: 'section_thumb',
        content:
          `### **Đơn hàng của bạn đang được tiến hành xử lý!**\n` +
          `${LD_EMOJI.timer} *Thời gian hoàn thành dự kiến:* {ld_eta}\n`,
        thumbnailUrl: PROCESSING_THUMBNAIL_URL,
      },
      { type: 'separator', spacing: 'SMALL', divider: false },
      {
        type: 'text',
        content:
          `### ${LD_EMOJI.warnAnim} LƯU Ý QUAN TRỌNG KHI CHỜ DUYỆT\n\n` +
          '*   **Đối với đơn LOGIN ACC:**\n' +
          `> Nếu bạn cung cấp **SAI TÀI KHOẢN, MẬT KHẨU hoặc mã 2FA** ${LD_EMOJI.pinkArrow} Đơn hàng sẽ bị **DELAY**. Vui lòng cập nhật và gửi lại đầy đủ thông tin chính xác cho bên mình qua nút gọi nhân viên.\n` +
          '*   **Quy định về thái độ & Hoàn tiền:**\n' +
          `> ${LD_EMOJI.noSign} **HỐI ĐƠN / PING NHÂN VIÊN NHIỀU** = Tự động **DELAY** đơn hàng.\n` +
          `> ${LD_EMOJI.moneyWave} Yêu cầu hủy đơn/hoàn tiền (Refund) trước 48h = **Trừ 50% giá trị đơn hàng**.`,
      },
      { type: 'separator', spacing: 'LARGE' },
      {
        type: 'action_row',
        buttons: [
          {
            ...makeVideoLinkButton('comp_ld_proc_vid'),
            dx: -460,
            dy: 170,
          },
          {
            compId: 'comp_ld_proc_call_staff',
            label: 'Gọi nhân viên hỗ trợ',
            style: 'PRIMARY',
            emoji_id: LD_EMOJI.callStaff,
            showReplies: 'show',
            cooldownEnabled: true,
            cooldownType: 'global',
            cooldownDuration: '120',
            cooldownMessage:
              `${LD_EMOJI.clock} Bạn vừa gọi nhân viên hỗ trợ rồi! Vui lòng đợi {cooldown_ends} rồi hãy thử lại nhé.`,
            dx: -160,
            dy: 170,
          },
        ],
      },
    ],
    x: cfX - 80,
    y: procY,
  });
  gb.link('act_cf_approved_ack', 'act_processing_edit');

  // Call staff button handler (2m cooldown configured natively on button)
  addV2Message(gb, 'act_call_staff_reply', {
    target: { reply: true },
    blocks: [
      {
        type: 'text',
        content:
          `${LD_EMOJI.pinkMoon}  {user_displayName} đã gọi nhân viên <@&${SUPPORTER_ROLE_ID}>. Vui lòng đợi!`,
      },
    ],
    x: cfX - 420,
    y: procY + 310,
  });
  gb.link(procMsg.btnIds.comp_ld_proc_call_staff, 'act_call_staff_reply');

  // ── 9. Wait 1s -> Send Order Card to Worker Channel (1528738317204459560) ──
  // R1-C2 & R1-C3 FIX: Decoupled from ticket channel BGVAR so multiple orders in one ticket
  // work independently; native server-side press_limit=1 + linear editId gives instant UPDATE_MESSAGE ack!
  addWait(gb, 'ld_wait_before_staff_card', '1', { x: cfX + 180, y: procY + 170 });
  const staffNewMsg = addV2Message(gb, 'act_staff_order_new', {
    target: { id: STAFF_ORDER_CHANNEL_ID },
    accentColor: '#ff1a6b',
    editId: 'ld_staff_card_1',
    commandLabel: 'Đơn mới -> Kênh cày (Chờ xử lí)',
    blocks: buildStaffOrderBlocks({
      header: ' **CÓ ĐƠN HÀNG MỚI TỪ KHÁCH HÀNG**',
      statusLine: 'Trạng thái đơn hàng: **Chờ xử lí**',
      actionButton: {
        compId: 'comp_ld_staff_btn_wip',
        label: 'Đang xử lí',
        style: 'SECONDARY',
        emoji_id: LD_EMOJI.alertRed,
        pressLimit: true,
        pressLimitTotal: '1',
        pressLimitMessage: `${LD_EMOJI.warn} Đơn hàng này đã có nhân viên bấm nhận xử lí rồi!`,
        dx: 0,
        dy: 170,
      },
    }),
    x: cfX + 180,
    y: procY + 310,
  });
  gb.chain(['act_processing_edit', 'ld_wait_before_staff_card', 'act_staff_order_new']);

  // ── 10. Wait 1s -> Guarded Category Move + Rename Ticket Channel (Exact 3 Categories) ──
  const mvX = cfX + 760;
  const mvY = procY + 310;
  addWait(gb, 'ld_wait_before_move_cat', '1', { x: mvX, y: mvY });
  addCond(
    gb,
    'ld_move_cat_guard',
    'comparison',
    { base_value: '{channel_parent_id}' },
    { x: mvX, y: mvY + 120 },
  );
  addBranch(
    gb,
    'ld_move_cat_guard',
    'ld_move_cat_ok',
    'comparison',
    { type: 'matches_pattern', comparison_value: TICKET_CATEGORIES_REGEX, ignoreCase: false },
    { x: mvX, y: mvY + 240 },
  );
  addBranch(gb, 'ld_move_cat_guard', 'ld_move_cat_skip', 'comparison', { type: 'else' }, { x: mvX + 340, y: mvY + 240 });

  addCond(
    gb,
    'ld_move_type_cond',
    'comparison',
    { base_value: '{option_loại_đơn}' },
    { x: mvX, y: mvY + 360 },
  );
  addBranch(
    gb,
    'ld_move_type_cond',
    'ld_move_gp_br',
    'comparison',
    { type: 'equal_to', comparison_value: 'Gamepass', ignoreCase: false },
    { x: mvX - 280, y: mvY + 480 },
  );
  addBranch(
    gb,
    'ld_move_type_cond',
    'ld_move_rb_br',
    'comparison',
    { type: 'equal_to', comparison_value: 'Robux', ignoreCase: false },
    { x: mvX, y: mvY + 480 },
  );
  addBranch(
    gb,
    'ld_move_type_cond',
    'ld_move_ct_br',
    'comparison',
    { type: 'equal_to', comparison_value: 'Cày thuê', ignoreCase: false },
    { x: mvX + 280, y: mvY + 480 },
  );

  for (const [actId, brId, parentCat, dx] of [
    ['act_move_cat_gp', 'ld_move_gp_br', CATEGORY_IDS.GAMEPASS, -280],
    ['act_move_cat_rb', 'ld_move_rb_br', CATEGORY_IDS.ROBUX, 0],
    ['act_move_cat_ct', 'ld_move_ct_br', CATEGORY_IDS.CAY_THUE, 280],
  ]) {
    addAction(
      gb,
      actId,
      'channel_edit',
      {
        name: '{option_loại_đơn}-{option_name}',
        topic: '',
        permissions: [],
        parent: parentCat,
        guild_id: '',
        reason: '',
        nsfw: false,
        userLimit: 0,
        rateLimitPerUser: 0,
        target: { self: true },
      },
      { x: mvX + dx, y: mvY + 600 },
    );
    gb.link(brId, actId);
  }
  gb.chain(['act_staff_order_new', 'ld_wait_before_move_cat', 'ld_move_cat_guard']);
  gb.link('ld_move_cat_ok', 'ld_move_type_cond');

  // ── 11. Worker Clicks `Đang xử lí` (press_limit=1) -> Edit Staff Card (linear editId) + Notify Ticket ──
  const wipY = procY + 620;
  const staffWipMsg = addV2Message(gb, 'act_staff_order_wip', {
    target: { editId: 'ld_staff_card_1' },
    actionId: 'act_staff_order_new',
    editId: 'ld_staff_card_2',
    accentColor: '#ffae1a',
    commandLabel: 'Đơn đang xử lí (Kênh cày)',
    blocks: buildStaffOrderBlocks({
      header: ' **CÓ ĐƠN HÀNG MỚI TỪ KHÁCH HÀNG**',
      statusLine: 'Trạng thái đơn hàng: **Đang xử lí bởi {user}** <:semiworking:1511426911157485698>',
      actionButton: {
        compId: 'comp_ld_staff_btn_done',
        label: 'Đã hoàn thành ',
        style: 'SUCCESS',
        emoji_id: LD_EMOJI.verified,
        pressLimit: true,
        pressLimitTotal: '1',
        pressLimitMessage: `${LD_EMOJI.warn} Đơn hàng này đã được bấm hoàn thành rồi!`,
        dx: 0,
        dy: 170,
      },
    }),
    x: cfX + 180,
    y: wipY,
  });
  addWait(gb, 'ld_wait_before_wip_notice', '1', { x: cfX - 240, y: wipY + 150 });
  addV2Message(gb, 'act_ticket_wip_notice', {
    target: { id: '{ld_ticket_ch}' },
    commandLabel: 'Báo khách đơn đang xử lí',
    blocks: [
      {
        type: 'text',
        content:
          '## <a:Scubbacat:1517783842977484992><@{option_tên_khách_hàng}> Đơn của bạn đã được nhân viên tiếp đơn xử lí!\n' +
          '<a:Warning_1:1517795603843645450> Nếu là **đơn cày thuê** thì vui lòng **không** vô account lúc thông báo này gửi đi nhé.',
      },
    ],
    x: cfX - 240,
    y: wipY + 290,
  });
  gb.chain([
    staffNewMsg.btnIds.comp_ld_staff_btn_wip,
    'act_staff_order_wip',
    'ld_wait_before_wip_notice',
    'act_ticket_wip_notice',
  ]);

  // ── 12. Worker Clicks `Đã hoàn thành` (press_limit=1) -> Edit Staff Card (linear editId) -> +1 Orders (user_id) -> Reset Ticket Flag -> DM -> Ticket Done ──
  const doneY = wipY + 340;
  // Keep full acc info on completed order card per user requirement 2b
  addV2Message(gb, 'act_staff_order_done', {
    target: { editId: 'ld_staff_card_2' },
    actionId: 'act_staff_order_wip',
    editId: 'ld_staff_card_done',
    accentColor: '#1aff3c',
    commandLabel: 'Đơn đã hoàn thành (Kênh cày)',
    blocks: buildStaffOrderBlocks({
      header: ' **ĐƠN HÀNG ĐÃ HOÀN THÀNH**',
      statusLine: `Trạng thái đơn hàng: **Đã hoàn thành bởi {user}** ${LD_EMOJI.verified}`,
      actionButton: null,
    }),
    x: cfX + 180,
    y: doneY,
  });

  // C3 FIX: User-ID target (`user_id: '{ld_staff_id}'`), NOT slash option `variable`!
  addAction(
    gb,
    'act_inc_ticketorders',
    'set_var',
    {
      reference: 'ticketorders',
      value: '{solve_equation[{BGVAR_ticketorders[{ld_staff_id}]}+1]}',
      target: { user_id: '{ld_staff_id}' },
      operation: 'unshift',
      guild_id: '',
      command_label: '+ điểm đơn',
    },
    { x: cfX + 180, y: doneY + 490 },
  );
  addAction(
    gb,
    'act_reset_has_ticket',
    'set_var',
    {
      reference: 'has_ticket_muahang',
      value: 'false',
      target: { variable: '{option_tên_khách_hàng}' },
      operation: 'unshift',
      guild_id: '',
    },
    { x: cfX + 180, y: doneY + 610 },
  );
  addWait(gb, 'ld_wait_before_dm', '1', { x: cfX + 180, y: doneY + 730 });

  addV2Message(gb, 'act_dm_done', {
    target: { dm_option: '{option_tên_khách_hàng}' },
    commandLabel: 'dm_done_đơn',
    successHandles: true,
    blocks: [
      {
        type: 'text',
        content:
          '## <:BoxCat:1511259889224384533> ĐƠN HÀNG ĐÃ HOÀN THÀNH\n' +
          '<a:kawaiiTwinkleStar:1511162446507802844> Đơn hàng của bạn đã được hoàn thành thành công!\n',
      },
      { type: 'separator', spacing: 'SMALL' },
      {
        type: 'text',
        content:
          `${LD_EMOJI.note} Thông Tin Chi Tiết Đơn Hàng\n\n` +
          `${LD_EMOJI.staff} **Nhân viên phục vụ:** <@{ld_staff_id}>\n\n` +
          `${LD_EMOJI.working} **Nhân viên làm đơn**: {user} \n\n` +
          `${LD_EMOJI.product} **Chi tiết đơn hàng**: \`{option_name}\`\n\n` +
          `${LD_EMOJI.member} **Khách hàng:** <@{option_tên_khách_hàng}>\n`,
      },
      { type: 'separator', spacing: 'LARGE' },
      {
        type: 'text',
        content:
          '<a:Twohearts:1511037094078714098> Lời Cảm Ơn từ Sốp\n' +
          'Cảm ơn bạn rất nhiều vì đã tin tưởng và ủng hộ chúng mình! <a:BunnyLove:1511260316502327490>\n' +
          'Đừng quên dành ra vài giây để lại 1 legit (đánh giá uy tín) cho sốp tại kênh phản hồi nhéee:\n' +
          `<a:PinkRightArrowBounce:1511257951078318100> <#${FEEDBACK_CHANNEL_ID}>`,
      },
      { type: 'separator', spacing: 'SMALL' },
    ],
    x: cfX + 180,
    y: doneY + 860,
  });

  addWait(gb, 'ld_wait_before_tkt_done', '1', { x: cfX + 180, y: doneY + 1010 });
  const tktDoneMsg = addV2Message(gb, 'act_ticket_done', {
    target: { id: '{ld_ticket_ch}' },
    commandLabel: 'Thông báo hoàn thành trong Ticket',
    blocks: [
      {
        type: 'text',
        content:
          '## <:BoxCat:1511259889224384533> ĐƠN HÀNG ĐÃ HOÀN THÀNH\n' +
          '<a:kawaiiTwinkleStar:1511162446507802844> Đơn hàng của bạn đã được hoàn thành thành công!\n',
      },
      { type: 'separator', spacing: 'SMALL' },
      { type: 'media_gallery', items: [DONE_GALLERY_URL] },
      {
        type: 'text',
        content:
          `${LD_EMOJI.note} Thông Tin Chi Tiết Đơn Hàng\n\n` +
          `${LD_EMOJI.staff} **Nhân viên phục vụ:** <@{ld_staff_id}>\n\n` +
          `${LD_EMOJI.working} **Nhân viên làm đơn**: {user} \n\n` +
          `${LD_EMOJI.product} **Chi tiết đơn hàng**: \`{option_name}\`\n\n` +
          `${LD_EMOJI.member} **Khách hàng:** <@{option_tên_khách_hàng}>\n`,
      },
      { type: 'separator', spacing: 'LARGE' },
      {
        type: 'text',
        content:
          '<a:Twohearts:1511037094078714098> Lời Cảm Ơn từ Sốp\n' +
          'Cảm ơn bạn rất nhiều vì đã tin tưởng và ủng hộ chúng mình! <a:BunnyLove:1511260316502327490>\n' +
          'Đừng quên dành ra vài giây để lại 1 legit (đánh giá uy tín) cho sốp tại kênh phản hồi nhéee:\n' +
          `<a:PinkRightArrowBounce:1511257951078318100> <#${FEEDBACK_CHANNEL_ID}>`,
      },
      { type: 'separator', spacing: 'SMALL' },
      {
        type: 'text',
        content:
          '<a:Flowers:1511260859194933369> Sau khi feedback và không còn gì thắc mắc bạn có thể đóng ticket bằng nút bên dưới. ',
      },
      {
        type: 'action_row',
        buttons: [
          {
            compId: 'comp_ld_btn_close_tkt',
            label: 'Đóng Ticket ',
            style: 'DANGER',
            emoji_id: '<:DoodleGift:1511261145292472350>',
            disableOnUse: true,
            disableAfter: '1',
            disableText: 'Đang đóng...',
            dx: 0,
            dy: 170,
          },
        ],
      },
    ],
    x: cfX + 180,
    y: doneY + 1150,
  });

  gb.chain([
    staffWipMsg.btnIds.comp_ld_staff_btn_done,
    'act_staff_order_done',
    'act_inc_ticketorders',
    'act_reset_has_ticket',
    'ld_wait_before_dm',
    'act_dm_done',
  ]);
  gb.link('act_dm_done', 'ld_wait_before_tkt_done', 'success_actions', 'action');
  gb.link('act_dm_done', 'ld_wait_before_tkt_done', 'error_actions', 'action');
  gb.link('ld_wait_before_tkt_done', 'act_ticket_done');

  // ── 13. Close Ticket Button -> Category Guard -> Reply -> Wait 2s -> Delete Channel ──
  const clY = doneY + 1450;
  addCond(
    gb,
    'ld_close_cat_cond',
    'comparison',
    { base_value: '{channel_parent_id}' },
    { x: cfX + 180, y: clY },
  );
  addBranch(
    gb,
    'ld_close_cat_cond',
    'ld_close_cat_yes',
    'comparison',
    { type: 'matches_pattern', comparison_value: TICKET_CATEGORIES_REGEX, ignoreCase: false },
    { x: cfX, y: clY + 120 },
  );
  addBranch(gb, 'ld_close_cat_cond', 'ld_close_cat_else', 'comparison', { type: 'else' }, { x: cfX + 380, y: clY + 120 });

  addV2Message(gb, 'act_close_reply', {
    target: { reply: true },
    accentColor: '#FF3131',
    blocks: [
      {
        type: 'text',
        content:
          '<a:sparklyheart:1511037445720768593> Cảm ơn bạn đã mua hàng! \nTicket sẽ được đóng trong giây lát!! <a:CinnamorollStrawberry:1511261707102720150>',
      },
    ],
    x: cfX,
    y: clY + 240,
  });
  addWait(gb, 'act_close_wait', '2', { x: cfX, y: clY + 370 });
  addAction(
    gb,
    'act_close_delete',
    'channel_delete',
    { target: { id: '{channel_id}', id_variable: true }, success_handles: false },
    { x: cfX, y: clY + 490 },
  );
  addV2Message(gb, 'act_ld_close_cat_deny', {
    target: { reply: true },
    ephemeral: true,
    accentColor: '#ef4444',
    blocks: [
      {
        type: 'text',
        content: '<:ui_warn:1574471892511891537> **Chỉ được phép xóa các kênh thuộc danh mục Ticket!**',
      },
    ],
    x: cfX + 380,
    y: clY + 240,
  });

  gb.link(tktDoneMsg.btnIds.comp_ld_btn_close_tkt, 'ld_close_cat_cond');
  gb.chain(['ld_close_cat_yes', 'act_close_reply', 'act_close_wait', 'act_close_delete']);
  gb.link('ld_close_cat_else', 'act_ld_close_cat_deny');

  // C2 FIX: Hydrate all canonical `node_options` (zero __OPT_TYPE__ / __ACT_OPT__ / __COND_OPT__ placeholders)
  const elements = hydrateCanonicalNodeOptions(gb.elements());
  for (const el of elements) {
    if (!el || el.source) continue;
    if (!el.data) el.data = {};
    el.data.validated = true;
    if (el.data.data && typeof el.data.data === 'object') {
      el.data.data.validated = true;
    }
  }

  return {
    kind: 'slash',
    mode: 'command',
    name: 'lendon',
    description: 'Lên đơn nhanh gọn (Gamepass / Robux / Cày thuê)',
    groupId: LENDON_GROUP_ID,
    elements,
  };
}

/**
 * Exhaustive offline validation of `/lendon` v2 graph (including all Reviewer checks).
 */
export function validateLendonV2Graph(cmdOrElements) {
  const els = Array.isArray(cmdOrElements) ? cmdOrElements : cmdOrElements?.elements || [];
  const errors = [];

  // 1. Base BotGhost graph validation
  for (const err of validateGraph(els)) {
    errors.push(`validateGraph: ${err}`);
  }

  const nodes = els.filter((e) => e && !e.source);
  const edges = els.filter((e) => e && e.source);
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  // 1b. Zero unhydrated placeholder node_options (C2)
  for (const n of nodes) {
    const opts = n.data?.node_options;
    if (opts && ('__OPT_TYPE__' in opts || '__ACT_OPT__' in opts || '__COND_OPT__' in opts || '__LIVE_ERR__' in opts)) {
      errors.push(`Unhydrated node_options placeholder on ${n.id}: ${JSON.stringify(opts)}`);
    }
    if (n.type === 'option' && (!opts || typeof opts.title !== 'string' || !opts.title.trim())) {
      errors.push(`Option ${n.id} missing valid node_options.title`);
    }
  }

  // 2. Strict DAG acyclicity
  const adj = new Map();
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    adj.get(e.source).push(e.target);
  }
  const color = new Map();
  const dfsCycle = (u) => {
    color.set(u, 1);
    for (const v of adj.get(u) || []) {
      const c = color.get(v) || 0;
      if (c === 1) {
        errors.push(`Cycle detected involving edge ${u} -> ${v}`);
        return;
      }
      if (c === 0) dfsCycle(v);
    }
    color.set(u, 2);
  };
  for (const n of nodes) {
    if (!color.has(n.id)) dfsCycle(n.id);
  }

  // 3. Root permissions (exact 8 Staff/Shop/BQT roles, zero Nô lệ role)
  const root = nodeMap.get('root');
  if (!root) {
    errors.push('Missing root node');
  } else {
    const roles = root.data?.data?.permissions?.allowed_roles || [];
    const roleIds = roles.map((r) => String(r.id));
    if (roleIds.includes(FORBIDDEN_MEMBER_ROLE_ID)) {
      errors.push(`Forbidden member role ${FORBIDDEN_MEMBER_ROLE_ID} present in allowed_roles`);
    }
    const expectedIds = LENDON_ALLOWED_ROLES.map((r) => r.id).sort();
    const actualIds = [...roleIds].sort();
    if (JSON.stringify(actualIds) !== JSON.stringify(expectedIds)) {
      errors.push(`allowed_roles mismatch: got ${actualIds.join(',')} expected ${expectedIds.join(',')}`);
    }
  }

  // 4. Options check (4 required + 1 optional, zero id_channel_ticket / mã_đơn)
  const optNodes = nodes.filter((n) => n.type === 'option').map((n) => n.data?.data);
  const optMap = new Map(optNodes.map((o) => [o?.name, o]));
  for (const reqName of ['loại_đơn', 'name', 'cost', 'tên_khách_hàng']) {
    if (!optMap.get(reqName)?.required) errors.push(`Option ${reqName} must exist and be required=true`);
  }
  if (!optMap.has('nhân_viên_phục_vụ') || optMap.get('nhân_viên_phục_vụ').required !== false) {
    errors.push('Option nhân_viên_phục_vụ must exist and be required=false');
  }
  for (const removedName of ['id_channel_ticket', 'mã_đơn']) {
    if (optMap.has(removedName)) errors.push(`Removed option ${removedName} must not exist`);
  }
  if (optNodes.length !== 5) {
    errors.push(`Expected exactly 5 options, got ${optNodes.length}`);
  }

  // 5. Unique modal_ids + exact Forms V2 field requirements (H3, L1)
  const modals = nodes.filter((n) => n.type === 'action' && n.data?.data?.type === 'modal');
  const modalIds = new Set();
  for (const m of modals) {
    const md = m.data.data;
    if (!md.modal_id) errors.push(`Modal ${m.id} missing modal_id`);
    if (modalIds.has(md.modal_id)) errors.push(`Duplicate modal_id: ${md.modal_id}`);
    modalIds.add(md.modal_id);
    const fields = md.modal_settings?.components || [];
    const fPass = fields.find((f) => f.variable === 'password');
    const f2fa = fields.find((f) => f.variable === '2fa_code');
    const fNote = fields.find((f) => f.variable === 'ghi_chu_them');
    if (!fPass || Number(fPass.maxLength) < 100) errors.push(`Modal ${m.id} password maxLength should be >= 100`);
    if (!f2fa || f2fa.required !== true || f2fa.type !== 'text') errors.push(`Modal ${m.id} 2fa_code must be required text field`);
    if (!f2fa || String(f2fa.description || '').trim() !== 'Đưa ít nhất 2 mã 2FA trở lên') {
      errors.push(`Modal ${m.id} 2fa_code description must be "Đưa ít nhất 2 mã 2FA trở lên"`);
    }
    if (!f2fa || Number(f2fa.minLength) < 6) errors.push(`Modal ${m.id} 2fa_code minLength must be >= 6`);
    if (!fNote || fNote.required !== false) errors.push(`Modal ${m.id} ghi_chu_them must be required=false`);
  }
  if (modals.length < 2) {
    errors.push(`Expected >= 2 modals (initial + retry), got ${modals.length}`);
  }

  // 6. C3 check: act_inc_ticketorders MUST target `{ user_id: '{ld_staff_id}' }`
  const incOrd = nodeMap.get('act_inc_ticketorders');
  if (!incOrd || incOrd.data?.data?.target?.user_id !== '{ld_staff_id}' || 'variable' in (incOrd.data?.data?.target || {})) {
    errors.push('act_inc_ticketorders must use target: { user_id: "{ld_staff_id}" } (not target.variable)');
  }

  // 6b. C4 + R1-C2 check: persistent BGVAR state machine scoped strictly to pre-approval in-ticket stages
  const stateSets = nodes
    .filter((n) => n.type === 'action' && n.data?.data?.type === 'set_var' && n.data.data.reference === STATE_BGVAR_REF)
    .map((n) => n.data.data.value);
  for (const stage of ['init', 'submitted', 'approved']) {
    if (!stateSets.includes(`{ld_run_nonce}:${stage}`)) {
      errors.push(`Missing persistent BGVAR state transition for pre-approval stage "${stage}"`);
    }
  }
  for (const forbiddenStage of ['wip', 'done']) {
    if (stateSets.includes(`{ld_run_nonce}:${forbiddenStage}`)) {
      errors.push(`Worker stage "${forbiddenStage}" must NOT depend on shared ticket BGVAR (R1-C2)`);
    }
  }

  // 7. Regex safety on all conditionChild AND string_manipulation regexReplace nodes
  for (const n of nodes) {
    if (n.type === 'conditionChild') {
      const cd = n.data?.data;
      if (cd && (cd.type === 'matches_pattern' || cd.type === 'not_matches_pattern')) {
        const rErrs = validateRegexSafety(cd.comparison_value);
        for (const re of rErrs) errors.push(`Regex on ${n.id}: ${re}`);
      }
    }
    if (n.type === 'action' && n.data?.data?.type === 'string_manipulation') {
      const op = n.data.data.operation;
      if (op?.type === 'regexReplace') {
        const rErrs = validateRegexSafety(op.search);
        for (const re of rErrs) errors.push(`regexReplace on ${n.id}: ${re}`);
      }
    }
  }

  // 8. Components V2 button parity, LINK button URLs, 120s cooldown, editViaId integrity, <= 40 comps
  const v2Msgs = nodes.filter(
    (n) => n.type === 'action' && n.data?.data?.type === 'advanced_message' && n.data.data.useComponentsV2,
  );
  let linkBtnCount = 0;
  let callStaffCdFound = false;

  for (const m of v2Msgs) {
    const md = m.data.data;
    const comps = md.componentsV2Data?.components || [];
    if (comps.length > 40) errors.push(`V2 msg ${m.id} exceeds 40 components (${comps.length})`);
    for (const c of comps) {
      if (c.type !== 'button') continue;
      const expectedNodeId = `v2_button_${c.id}`;
      const btnNode = nodeMap.get(expectedNodeId);
      if (!btnNode || btnNode.type !== 'advMessageButton') {
        errors.push(`Missing advMessageButton node ${expectedNodeId} for V2 msg ${m.id}`);
        continue;
      }
      const hasCompEdge = edges.some(
        (e) => e.source === m.id && e.sourceHandle === 'components_source' && e.target === expectedNodeId,
      );
      if (!hasCompEdge) {
        errors.push(`Missing components_source edge ${m.id} -> ${expectedNodeId}`);
      }
      const bd = btnNode.data?.data || {};
      const outEdges = edges.filter((e) => e.source === expectedNodeId);
      if (String(bd.style || '').toUpperCase() === 'LINK') {
        linkBtnCount += 1;
        if (!/^https:\/\/\S+$/i.test(String(bd.URL || '')) || bd.URL !== bd.url) {
          errors.push(`LINK button ${expectedNodeId} missing valid https URL/url`);
        }
        if (outEdges.length > 0) {
          errors.push(`LINK button ${expectedNodeId} must have 0 outgoing edges, got ${outEdges.length}`);
        }
      } else if (outEdges.length === 0) {
        errors.push(`Interactive button ${expectedNodeId} has 0 outgoing edges`);
      }
      if (c.id === 'comp_ld_proc_call_staff') {
        if (
          bd.cooldownEnabled === true &&
          (bd.cooldownType === 'global' || bd.cooldownType === 'user') &&
          String(bd.cooldownDuration) === '120'
        ) {
          callStaffCdFound = true;
        } else {
          errors.push(`Call staff button ${expectedNodeId} missing 120s cooldown config`);
        }
      }
      if (['comp_ld_staff_btn_wip', 'comp_ld_staff_btn_done'].includes(c.id)) {
        if (bd.press_limit !== true || String(bd.press_limit_total) !== '1') {
          errors.push(`Worker button ${expectedNodeId} must set press_limit=true, press_limit_total="1"`);
        }
        if (bd.disableOnUse === true) {
          errors.push(`Worker button ${expectedNodeId} must NOT set disableOnUse (conflicts with card edit)`);
        }
      }
      if (c.id === 'comp_ld_btn_close_tkt') {
        if (bd.disableOnUse !== true || String(bd.disableAfter) !== '1') {
          errors.push(`Close Ticket button ${expectedNodeId} must set disableOnUse=true, disableAfter="1"`);
        }
      }
    }
  }
  if (linkBtnCount < 5) {
    errors.push(`Expected >= 5 LINK video buttons across cards, got ${linkBtnCount}`);
  }
  if (!callStaffCdFound) {
    errors.push('Missing Call Staff button with 120s cooldown');
  }

  // 9. H1 + R1-C3 check: deterministic editViaId on ticket multi-hop edits, linear editId on worker edits, & ack on staff confirm
  for (const [id, msgVar] of [
    ['act_init_card_locked', '{ld_init_msg_id}'],
    ['act_confirm_card_r1', '{ld_confirm_msg_id}'],
    ['act_confirm_card_r2', '{ld_confirm_msg_id}'],
    ['act_processing_edit', '{ld_confirm_msg_id}'],
  ]) {
    const m = nodeMap.get(id);
    if (!m || m.data?.data?.target?.editViaId !== true || m.data?.data?.target?.message_id !== msgVar) {
      errors.push(`Ticket edit message ${id} must use deterministic editViaId targeting ${msgVar}`);
    }
  }
  if (!nodeMap.get('act_cf_approved_ack')?.data?.data?.target?.reply) {
    errors.push('Missing ephemeral interaction ack act_cf_approved_ack for staff confirm button (R1-C3)');
  }
  if (nodeMap.get('act_staff_order_wip')?.data?.data?.target?.editId !== 'ld_staff_card_1') {
    errors.push('act_staff_order_wip must use linear target.editId "ld_staff_card_1"');
  }
  if (nodeMap.get('act_staff_order_done')?.data?.data?.target?.editId !== 'ld_staff_card_2') {
    errors.push('act_staff_order_done must use linear target.editId "ld_staff_card_2"');
  }

  // 10. 2FA privacy check: Ticket confirmation cards MUST ONLY show masked 2FA, NEVER raw 2FA or password!
  for (const [cfId, maskVar, lenVar] of [
    ['act_confirm_card', 'ld_m1_v_2fa_m3', 'ld_m1_v_2fa_len'],
    ['act_confirm_card_r1', 'ld_m2_v_2fa_m3', 'ld_m2_v_2fa_len'],
    ['act_confirm_card_r2', 'ld_m3_v_2fa_m3', 'ld_m3_v_2fa_len'],
  ]) {
    const m = nodeMap.get(cfId);
    if (!m) {
      errors.push(`Missing confirmation card ${cfId}`);
      continue;
    }
    const str = JSON.stringify(m.data.data.componentsV2Data);
    if (!str.includes(`{${maskVar}}`) || !str.includes(`{${lenVar}}`)) {
      errors.push(`Confirm card ${cfId} must render {${maskVar}} and {${lenVar}}`);
    }
    if (str.includes('{ld_acc_2fa}') || str.includes('{ld_acc_pass}') || /\.2fa_code\}|\.password\}/.test(str)) {
      errors.push(`SECURITY LEAK: Confirm card ${cfId} exposes raw 2FA or password!`);
    }
  }

  // 11. Worker cards MUST keep full acc + full 2FA + clickable ticket channel across all 3 states
  for (const stId of ['act_staff_order_new', 'act_staff_order_wip', 'act_staff_order_done']) {
    const m = nodeMap.get(stId);
    if (!m) {
      errors.push(`Missing worker card ${stId}`);
      continue;
    }
    const str = JSON.stringify(m.data.data.componentsV2Data);
    for (const token of ['{ld_acc_user}', '{ld_acc_pass}', '{ld_acc_2fa}', '<#{ld_ticket_ch}>', '{ld_order_code}']) {
      if (!str.includes(token)) {
        errors.push(`Worker card ${stId} missing ${token}`);
      }
    }
  }

  // 12. Category routing check (all 3 categories present)
  const chEdits = nodes.filter((n) => n.type === 'action' && n.data?.data?.type === 'channel_edit');
  const editParents = new Set(chEdits.map((n) => n.data.data.parent));
  for (const [k, catId] of [
    ['GAMEPASS', CATEGORY_IDS.GAMEPASS],
    ['ROBUX', CATEGORY_IDS.ROBUX],
    ['CAY_THUE', CATEGORY_IDS.CAY_THUE],
  ]) {
    if (!editParents.has(catId)) errors.push(`Missing channel_edit for ${k} category ${catId}`);
  }

  // 13. Zero Unicode pictograph emojis in any message/button (100% SuMi custom emojis!)
  for (const n of nodes) {
    if (n.type === 'advMessageButton' || (n.type === 'action' && n.data?.data?.type === 'advanced_message')) {
      const s = JSON.stringify(n.data?.data || {});
      if (UNICODE_PICTO_RE.test(s)) {
        errors.push(`Unicode pictograph emoji found in ${n.id} (must use SuMi custom emojis only)`);
      }
    }
  }

  // 14. LZString roundtrip check
  const rawJson = JSON.stringify(els);
  const comp = LZString.compressToBase64(rawJson);
  const decomp = JSON.parse(LZString.decompressFromBase64(comp));
  if (!Array.isArray(decomp) || decomp.length !== els.length) {
    errors.push('LZString roundtrip length mismatch');
  }

  return {
    ok: errors.length === 0,
    errors,
    stats: {
      totalElements: els.length,
      nodes: nodes.length,
      edges: edges.length,
      options: optNodes.length,
      modals: modals.length,
      linkButtons: linkBtnCount,
      compressedBytes: comp.length,
    },
  };
}

export function verifyPostSaveLendonInventory(postInventory) {
  const slash = postInventory?.slash || [];
  const cmd = slash.find((c) => c?.name === 'lendon');
  if (!cmd) throw new Error('Post-save audit: /lendon not found in inventory');
  if (!cmd.compressed_tree) throw new Error('Post-save audit: /lendon missing compressed_tree');
  if (cmd.groupId !== LENDON_GROUP_ID) {
    throw new Error(`Post-save audit: /lendon groupId mismatch (${cmd.groupId} !== ${LENDON_GROUP_ID})`);
  }
  if (Array.isArray(cmd.options) && cmd.options.length !== 5) {
    throw new Error(`Post-save audit: /lendon expected 5 options, got ${cmd.options.length}`);
  }
  const decomp = JSON.parse(LZString.decompressFromBase64(cmd.compressed_tree));
  const val = validateLendonV2Graph(decomp);
  if (!val.ok) {
    throw new Error(`Post-save LZ audit failed: ${val.errors.join(' | ')}`);
  }
  return {
    ok: true,
    name: cmd.name,
    groupId: cmd.groupId,
    enabled: cmd.enabled !== false,
    optionsCount: Array.isArray(cmd.options) ? cmd.options.length : val.stats.options,
    stats: val.stats,
  };
}

/**
 * Dedicated hardened BotGhost CDP deployer for `/lendon` v2 (Fixes C1, H2, R1-C1, R1-M1):
 *   - Dispatches `SET_GROUP_ID` and sets full `{ Guild, Channel, User, Member, Interaction }` builder mode
 *   - Supports Unicode shop emojis without triggering Tu Tiên `UNICODE_PICTO_RE` false positives
 *   - Sweeps representative nodes across ALL distinct block types through BotGhost's Inspector
 *   - Checks `cb.validateSave()`, reads `[data-testid="command-builder-problems"]` (accepting
 *     `No problems`, logging any `To check` soft warnings, strictly blocking on `Problems`)
 *   - Persists to BotGhost cloud, waits for `last_save` + `builderSaveRequired === false`,
 *     then decompresses persisted cloud `compressed_tree` via `validateLendonV2Graph()`.
 */
export async function deployLendonCommandViaCDP(cmd) {
  const preVal = validateLendonV2Graph(cmd);
  if (!preVal.ok) {
    throw new Error(`Pre-inject validation failed: ${preVal.errors.join(' | ')}`);
  }

  const probeIds = [
    'opt_loại_đơn',
    'opt_nhân_viên_phục_vụ',
    'err_fallback_msg',
    'ld_init_state_var',
    'act_init_card',
    'v2_button_comp_ld_init_btn_vid',
    'act_modal_1',
    'ld_m1_2fa_m1',
    'act_confirm_card',
    'act_confirm_card_r1',
    'ld_cf_perm',
    'ld_cf_role',
    'act_cf_approved_ack',
    'act_processing_edit',
    'v2_button_comp_ld_proc_call_staff',
    'act_staff_order_new',
    'v2_button_comp_ld_staff_btn_wip',
    'act_staff_order_wip',
    'act_staff_order_done',
    'act_inc_ticketorders',
    'act_ticket_wip_notice',
    'act_move_cat_gp',
    'act_close_delete',
  ];

  const injectRes = await cdpEval(
    `(async () => {
      const rootEl = document.getElementById('root');
      const rk = Object.keys(rootEl || {}).find((k) => k.startsWith('__reactContainer$'));
      if (!rk) return { ok: false, error: 'NO_REACT_ROOT' };
      let store = null;
      let cb = null;
      const seen = new Set();
      const q = [rootEl[rk]];
      while (q.length) {
        const cur = q.shift();
        if (!cur || seen.has(cur)) continue;
        seen.add(cur);
        if (!store && cur.memoizedProps?.store?.getState) store = cur.memoizedProps.store;
        if (!cb && cur.stateNode && typeof cur.stateNode.validateSave === 'function' && typeof cur.stateNode.buildCommand === 'function') {
          cb = cur.stateNode;
        }
        if (cur.child) q.push(cur.child);
        if (cur.sibling) q.push(cur.sibling);
      }
      if (!store || !cb) return { ok: false, error: 'MISSING_STORE_OR_CB', hasStore: !!store, hasCb: !!cb };

      const st0 = store.getState();
      const slash = st0.data?.bot?.commands?.slash?.commands || [];
      const idx = slash.findIndex((c) => c?.name === 'lendon');
      if (idx < 0) return { ok: false, error: 'LENDON_NOT_FOUND_IN_SLASH' };

      const els = ${JSON.stringify(cmd.elements)};
      const probeIds = ${JSON.stringify(probeIds)};
      const targetGroupId = ${JSON.stringify(cmd.groupId)};
      const beforeLastSave = st0.data?.bot?.last_save || null;

      cb.props.setBuilderMode({ mode: 'command', components: { Guild: true, Channel: true, User: true, Member: true, Interaction: true } });
      cb.props.setBuilderIndex(idx);
      store.dispatch({ type: 'SET_GROUP_ID', payload: targetGroupId });
      cb.props.setSelected(null);
      cb.props.setElements(els);
      await new Promise((r) => setTimeout(r, 350));

      // Sweep representative block types through Inspector so BotGhost's per-block React validators execute
      const inspectorInvalid = [];
      for (const pid of probeIds) {
        cb.props.setSelected(pid);
        await new Promise((r) => setTimeout(r, 90));
        const curEls = store.getState().builder?.elements || [];
        const node = curEls.find((x) => x && x.id === pid);
        if (!node || node.data?.data?.validated === false) {
          inspectorInvalid.push({ id: pid, validated: node?.data?.data?.validated ?? null });
        }
      }
      cb.props.setSelected(null);
      await new Promise((r) => setTimeout(r, 250));

      try { document.querySelector('.react-flow__controls-fitview')?.click(); } catch {}
      const canSave = Boolean(cb.validateSave());

      const probBtn =
        document.querySelector('[data-testid="command-builder-problems"]') ||
        [...document.querySelectorAll('button')].find((b) => /No problems|Problems|To check/i.test(b.innerText || ''));
      const probText = probBtn ? String(probBtn.innerText || '').trim().replace(/\\s+/g, ' ') : 'UNKNOWN';
      const hasBlockingProblems = /^\\d*\\s*Problems\\b|\\bProblems\\b/i.test(probText) && !/No problems/i.test(probText);

      if (!canSave || hasBlockingProblems || inspectorInvalid.length > 0) {
        return {
          ok: false,
          error: 'BUILDER_VALIDATION_FAILED',
          canSave,
          probText,
          inspectorInvalid,
        };
      }

      // Trigger save via CommandBuilder
      let saveReturned = null;
      try {
        saveReturned = await cb.save();
      } catch (e) {
        return { ok: false, error: 'CB_SAVE_THREW: ' + String(e?.message || e), canSave, probText };
      }

      // Poll for persisted last_save update & builderSaveRequired === false
      let afterLastSave = store.getState().data?.bot?.last_save || null;
      let saveReq = store.getState().builder?.builderSaveRequired;
      const deadline = Date.now() + 28000;
      while (Date.now() < deadline) {
        const s = store.getState();
        afterLastSave = s.data?.bot?.last_save || null;
        saveReq = s.builder?.builderSaveRequired;
        if (afterLastSave && afterLastSave !== beforeLastSave && saveReq === false) break;
        await new Promise((r) => setTimeout(r, 350));
      }

      const finalCmd = (store.getState().data?.bot?.commands?.slash?.commands || []).find((c) => c?.name === 'lendon');
      return {
        ok: Boolean(finalCmd?.compressed_tree) && saveReq === false && afterLastSave !== beforeLastSave,
        name: 'lendon',
        canSave,
        probText,
        inspectorChecked: probeIds.length,
        beforeLastSave,
        afterLastSave,
        builderSaveRequired: saveReq,
        saveReturned: saveReturned === undefined ? 'void' : Boolean(saveReturned),
        optionsSaved: (finalCmd?.options || []).map((o) => ({ name: o.name, type: o.type, required: o.required })),
        groupId: finalCmd?.groupId || null,
        enabled: finalCmd?.enabled !== false,
        compressed_tree: finalCmd?.compressed_tree || null,
      };
    })()`,
    55000,
  );

  if (!injectRes?.ok) {
    throw new Error(`Hardened /lendon CDP save failed: ${JSON.stringify(injectRes)}`);
  }

  const decomp = JSON.parse(LZString.decompressFromBase64(injectRes.compressed_tree));
  const postVal = validateLendonV2Graph(decomp);
  if (!postVal.ok) {
    throw new Error(`Post-save decompressed cloud audit failed: ${postVal.errors.join(' | ')}`);
  }

  return {
    ok: true,
    name: injectRes.name,
    canSave: injectRes.canSave,
    probText: injectRes.probText,
    inspectorChecked: injectRes.inspectorChecked,
    beforeLastSave: injectRes.beforeLastSave,
    afterLastSave: injectRes.afterLastSave,
    builderSaveRequired: injectRes.builderSaveRequired,
    optionsSaved: injectRes.optionsSaved,
    groupId: injectRes.groupId,
    enabled: injectRes.enabled,
    decompressedCount: decomp.length,
    stats: postVal.stats,
  };
}

export async function runOfflineDryRun() {
  const cmd = buildLendonV2Command();
  const val = validateLendonV2Graph(cmd);
  if (!val.ok) {
    throw new Error(`/lendon v2 offline validation failed: ${val.errors.join(' | ')}`);
  }
  return {
    ok: true,
    mode: 'offline-dry-run',
    stats: val.stats,
  };
}

export async function runLiveDryRunViaCDP() {
  await ensureBuilderMounted20s();
  const inv = await scanBotGhostInventory();
  const cmd = buildLendonV2Command();
  const val = validateLendonV2Graph(cmd);
  if (!val.ok) {
    throw new Error(`/lendon v2 validation failed: ${val.errors.join(' | ')}`);
  }
  const existing = (inv.slash || []).find((c) => c?.name === 'lendon');
  return {
    ok: true,
    mode: 'live-cdp-dry-run',
    botId: inv.botId || null,
    last_save: inv.last_save || null,
    liveFound: Boolean(existing),
    liveGroupId: existing?.groupId || null,
    stats: val.stats,
  };
}

export async function applyLendonV2ViaLiveCDP({ backupOutPath = DEFAULT_LENDON_BACKUP_OUT_PATH } = {}) {
  await ensureBuilderMounted20s();
  const preInventory = await scanBotGhostInventory();
  fs.mkdirSync(path.dirname(backupOutPath), { recursive: true });
  fs.writeFileSync(backupOutPath, JSON.stringify(preInventory, null, 2), 'utf8');

  const cmd = buildLendonV2Command();
  const val = validateLendonV2Graph(cmd);
  if (!val.ok) {
    throw new Error(`/lendon v2 pre-apply validation failed: ${val.errors.join(' | ')}`);
  }

  let saved = null;
  let lastErr = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await ensureBuilderMounted20s();
      saved = await deployLendonCommandViaCDP(cmd);
      if (saved?.ok) break;
      lastErr = new Error(`Failed saving /lendon: ${JSON.stringify(saved)}`);
    } catch (err) {
      lastErr = err;
    }
    if (attempt < 2) await new Promise((r) => setTimeout(r, 2500));
  }
  if (!saved?.ok) throw lastErr || new Error('Failed saving /lendon');

  await new Promise((r) => setTimeout(r, 1000));
  await ensureBuilderMounted20s();
  const postInventory = await scanBotGhostInventory();
  const audit = verifyPostSaveLendonInventory(postInventory);

  return {
    ok: true,
    mode: 'live-cdp-apply',
    backup_saved_to: backupOutPath,
    saved,
    audit,
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--apply')) {
    const res = await applyLendonV2ViaLiveCDP();
    console.log('[deploy_lendon_v2_botghost] LIVE CDP --apply PASSED:');
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  if (args.includes('--dry-run')) {
    const res = await runLiveDryRunViaCDP();
    console.log('[deploy_lendon_v2_botghost] LIVE CDP --dry-run PASSED:');
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  const res = await runOfflineDryRun();
  console.log('[deploy_lendon_v2_botghost] OFFLINE DRY-RUN PASSED:');
  console.log(JSON.stringify(res, null, 2));
}

const isDirectCli = (() => {
  if (!process.argv[1]) return false;
  const a = path.resolve(process.argv[1]);
  const s = path.resolve(__filename);
  return process.platform === 'win32' ? a.toLowerCase() === s.toLowerCase() : a === s;
})();

if (isDirectCli) {
  main().catch((err) => {
    console.error('[deploy_lendon_v2_botghost] FATAL:', err?.message || err);
    process.exitCode = 1;
  });
}
