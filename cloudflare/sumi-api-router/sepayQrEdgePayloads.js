/**
 * cloudflare/sumi-api-router/sepayQrEdgePayloads.js
 *
 * Pure Web-Standard (zero `node:*` dependencies) Discord REST API v10 Components V2
 * & Embed payload builders for SuMi Family SePay Auto-QR on Cloudflare Workers.
 *
 * Security & privacy guarantees:
 *  - Pending QR cards display receiving bank instructions + VietQR Media Gallery (type 12).
 *  - ALL edited post-event cards (paid, amount_mismatch, paid_late, expired) strictly omit
 *    Media Gallery / QR image URLs and mask receiving account numbers to `****XXXX`.
 *  - Channel notices & accounting logs strictly mask account numbers (`****XXXX`) and sanitize
 *    all untrusted text against `@everyone`, `@here`, role/user pings, consecutive backticks,
 *    and single-backtick inline-code breakouts.
 */

export const SUMI_QR_EMOJIS = Object.freeze({
  SETTING: '<:setting_anime:1511385265766273169>',
  MEMBER: '<:MemberIcon:1511383394590789733>',
  BANK: '<:icon_bank:1511383607610966067>',
  CANCEL: '<a:Cancel:1511045582888763483>',
  VERIFIED: '<a:pink_verified:1517785671836631231>',
  TIMER: '<:Timer:1511386670736347136>',
  WARN: '<:ui_warn:1574471892511891537>',
});

const COLOR_PENDING = 0x3b82f6;
const COLOR_PAID = 0x22c55e;
const COLOR_WARN = 0xf59e0b;
const COLOR_DANGER = 0xef4444;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DEFAULT_TTL_MINUTES = 30;

function isValidSnowflake(val) {
  return typeof val === 'string' || typeof val === 'number'
    ? /^\d{17,20}$/.test(String(val).trim())
    : false;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function resolveOrderTtlMinutes(order) {
  let meta = order?.metadata ?? order?.metadata_json;
  if (typeof meta === 'string') {
    try {
      meta = JSON.parse(meta);
    } catch {
      meta = null;
    }
  }
  const raw = Number(meta?.ttl_minutes);
  return Number.isInteger(raw) && raw >= 1 && raw <= 1440 ? raw : DEFAULT_TTL_MINUTES;
}

/**
 * Mask a bank account number to its last 4 digits (`****9943`).
 * Never reveals full account numbers.
 */
export function maskAccountLast4(accountNumber) {
  if (accountNumber === null || accountNumber === undefined) return '****';
  const raw = String(accountNumber).trim();
  if (!raw) return '****';
  const digits = raw.replace(/\D/g, '');
  const source = digits || raw;
  const tail = source.slice(-4);
  return `****${tail}`;
}

/**
 * Format an integer VND amount using deterministic Vietnamese dot grouping (e.g. `100.000 VND`).
 */
export function formatVnd(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '0 VND';
  const intVal = Math.trunc(num);
  const sign = intVal < 0 ? '-' : '';
  const absDigits = String(Math.abs(intVal));
  const grouped = absDigits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}${grouped} VND`;
}

/**
 * Sanitize arbitrary user/bank text before placing into Discord markdown or embeds.
 * Neutralizes `@everyone`, `@here`, role/user mentions, and consecutive backticks.
 */
export function escapeDiscordText(raw, maxLen = 200) {
  if (raw === null || raw === undefined) return '';
  let text = String(raw)
    .replace(/\r\n?/g, '\n')
    // Strip ASCII control characters except newline
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
    .trim();

  if (!text) return '';

  text = text
    .replace(/@everyone/gi, '@\u200beveryone')
    .replace(/@here/gi, '@\u200bhere')
    .replace(/<@&(\d+)>/g, '<@\u200b&$1>')
    .replace(/<@!?(\d+)>/g, '<@\u200b$1>')
    .replace(/`{2,}/g, (match) => match.split('').join('\u200b'));

  if (Number.isInteger(maxLen) && maxLen > 0 && text.length > maxLen) {
    return `${text.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
  }
  return text;
}

/**
 * Sanitize values interpolated inside Discord inline code spans (`...`).
 * Neutralizes even single backticks so untrusted text cannot break out of inline code.
 */
function escapeInlineCode(raw, maxLen = 80) {
  return escapeDiscordText(raw, maxLen).replace(/`/g, "'");
}

/**
 * Format a Date / ISO string / timestamp in Vietnam time: `HH:mm:ss DD/MM/YYYY (UTC+7)`.
 */
export function formatVietnamTimeLabel(dateOrIso) {
  if (dateOrIso === null || dateOrIso === undefined || dateOrIso === '') return '—';
  const ms = dateOrIso instanceof Date
    ? dateOrIso.getTime()
    : (typeof dateOrIso === 'number' ? dateOrIso : Date.parse(String(dateOrIso)));
  if (!Number.isFinite(ms)) return '—';

  const vn = new Date(ms + VN_OFFSET_MS);
  const hh = pad2(vn.getUTCHours());
  const mm = pad2(vn.getUTCMinutes());
  const ss = pad2(vn.getUTCSeconds());
  const dd = pad2(vn.getUTCDate());
  const mo = pad2(vn.getUTCMonth() + 1);
  const yyyy = vn.getUTCFullYear();
  return `${hh}:${mm}:${ss} ${dd}/${mo}/${yyyy} (UTC+7)`;
}

function buildDeltaSummary(receivedAmount, expectedAmount) {
  const diff = Math.trunc(Number(receivedAmount || 0)) - Math.trunc(Number(expectedAmount || 0));
  if (diff === 0) return 'Khớp chính xác';
  if (diff < 0) return `Thiếu ${formatVnd(Math.abs(diff))}`;
  return `Dư ${formatVnd(diff)}`;
}

/**
 * Discord REST API v10 Components V2 payload for a newly created pending QR order.
 */
export function buildPendingQrMessagePayload(order = {}) {
  const ttlMinutes = resolveOrderTtlMinutes(order);
  const bankCode = escapeDiscordText(order.bank_code || 'MBBank', 60);
  const accountNumber = escapeInlineCode(order.account_number || '', 40);
  const accountName = escapeDiscordText(order.account_name || 'Lê Văn Kiệt', 80);
  const orderCode = escapeInlineCode(order.order_code || '', 40);
  const note = escapeDiscordText(order.note || '', 200);
  const expiresMs = Date.parse(order.expires_at);
  const expiresUnix = Number.isFinite(expiresMs)
    ? Math.floor(expiresMs / 1000)
    : Math.floor(Date.now() / 1000) + ttlMinutes * 60;

  const infoLines = [
    `## ${SUMI_QR_EMOJIS.SETTING} THÔNG TIN CHUYỂN KHOẢN TỰ ĐỘNG`,
    `• **Ngân hàng:** ${SUMI_QR_EMOJIS.BANK} ${bankCode}`,
    `• **Số tài khoản:** \`${accountNumber}\``,
    `• **Chủ tài khoản:** ${SUMI_QR_EMOJIS.MEMBER} ${accountName}`,
    `• **Số tiền chính xác:** **${formatVnd(order.expected_amount)}**`,
    `• **Nội dung chuyển khoản:** \`${orderCode}\``,
    `• **Hiệu lực mã QR:** ${SUMI_QR_EMOJIS.TIMER} Hết hạn <t:${expiresUnix}:R> (\`${formatVietnamTimeLabel(order.expires_at)}\`)`,
  ];

  if (note) {
    infoLines.push(`• **Ghi chú:** ${note}`);
  }
  if (isValidSnowflake(order.staff_id)) {
    infoLines.push(`• **Nhân viên tạo đơn:** <@${String(order.staff_id).trim()}>`);
  }

  const containerChildren = [
    {
      type: 10,
      content: infoLines.join('\n'),
    },
    {
      type: 14,
      divider: true,
      spacing: 1,
    },
    {
      type: 12,
      items: [
        {
          media: {
            url: String(order.qr_url || ''),
          },
          description: `VietQR ${orderCode}`,
        },
      ],
    },
    {
      type: 14,
      divider: true,
      spacing: 1,
    },
    {
      type: 10,
      content:
        `${SUMI_QR_EMOJIS.WARN} **Lưu ý quan trọng:** Vui lòng chuyển **đúng số tiền** và **giữ nguyên nội dung \`${orderCode}\`**. ` +
        `Hệ thống SePay tự động xác nhận ngay khi tiền về tài khoản (hiệu lực ${ttlMinutes} phút).`,
    },
  ];

  return {
    flags: 32768,
    allowed_mentions: { parse: [] },
    components: [
      {
        type: 17,
        accent_color: COLOR_PENDING,
        components: containerChildren,
      },
    ],
  };
}

/**
 * Discord REST API v10 Components V2 payload for editing the original QR message
 * after a state transition (`paid`, `amount_mismatch`, `paid_late`, `expired`).
 * Strictly omits Media Gallery / QR image URL and masks account number to `****XXXX`.
 */
export function buildEditedOrderMessagePayload(order = {}, eventMeta = {}) {
  const ttlMinutes = resolveOrderTtlMinutes(order);
  const eventType = String(eventMeta.event_type || eventMeta.outcome || order.status || 'expired')
    .trim()
    .toLowerCase();
  const orderCode = escapeInlineCode(order.order_code || '', 40);
  const bankCode = escapeDiscordText(eventMeta.gateway || order.bank_code || 'MBBank', 60);
  const maskedAccount = escapeInlineCode(maskAccountLast4(eventMeta.account_number || order.account_number), 20);
  const expectedAmount = Number(order.expected_amount || 0);
  const receivedAmount = Number(eventMeta.transfer_amount ?? order.paid_amount ?? expectedAmount);
  const refCode = escapeInlineCode(eventMeta.reference_code || order.reference_code || '—', 80) || '—';
  const note = escapeDiscordText(order.note || '', 200);
  const txTime = eventMeta.transaction_date_utc || order.paid_at || eventMeta.occurred_at || new Date().toISOString();
  const staffMention = isValidSnowflake(order.staff_id) ? `<@${String(order.staff_id).trim()}>` : 'Staff';

  let accentColor = COLOR_DANGER;
  let headerLines = [];
  let footerText = '';

  if (eventType === 'paid') {
    accentColor = COLOR_PAID;
    headerLines = [
      `## ${SUMI_QR_EMOJIS.VERIFIED} ✅ ĐÃ THANH TOÁN THÀNH CÔNG`,
      `• **Mã đơn:** \`${orderCode}\``,
      `• **Số tiền đã nhận:** **${formatVnd(receivedAmount)}**`,
      `• **Tài khoản nhận:** ${SUMI_QR_EMOJIS.BANK} ${bankCode} (\`${maskedAccount}\`)`,
      `• **Mã tham chiếu:** \`${refCode}\``,
      `• **Thời gian nhận:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)}`,
    ];
    if (note) headerLines.push(`• **Ghi chú:** ${note}`);
    headerLines.push(`• **Nhân viên phụ trách:** ${SUMI_QR_EMOJIS.MEMBER} ${staffMention}`);
    footerText = 'Mã QR đã được gỡ bỏ tự động sau khi xác nhận thanh toán thành công.';
  } else if (eventType === 'amount_mismatch') {
    accentColor = COLOR_WARN;
    const deltaText = buildDeltaSummary(receivedAmount, expectedAmount);
    headerLines = [
      `## ${SUMI_QR_EMOJIS.WARN} ⚠️ NHẬN LỆCH SỐ TIỀN — CẦN KIỂM TRA`,
      `• **Mã đơn:** \`${orderCode}\``,
      `• **Số tiền yêu cầu:** **${formatVnd(expectedAmount)}**`,
      `• **Số tiền thực nhận:** **${formatVnd(receivedAmount)}** (${deltaText})`,
      `• **Tài khoản nhận:** ${SUMI_QR_EMOJIS.BANK} ${bankCode} (\`${maskedAccount}\`)`,
      `• **Mã tham chiếu:** \`${refCode}\``,
      `• **Thời gian nhận:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)}`,
    ];
    if (note) headerLines.push(`• **Ghi chú:** ${note}`);
    headerLines.push(`• **Nhân viên phụ trách:** ${SUMI_QR_EMOJIS.MEMBER} ${staffMention}`);
    footerText = 'Đơn không tự động duyệt do lệch số tiền. Mã QR đã được gỡ bỏ — vui lòng chờ Staff đối soát.';
  } else if (eventType === 'paid_late') {
    accentColor = COLOR_WARN;
    headerLines = [
      `## ${SUMI_QR_EMOJIS.WARN} ⚠️ THANH TOÁN TRỄ (SAU ${ttlMinutes} PHÚT) — CẦN XỬ LÝ TAY`,
      `• **Mã đơn:** \`${orderCode}\``,
      `• **Số tiền thực nhận:** **${formatVnd(receivedAmount)}** (Yêu cầu: ${formatVnd(expectedAmount)})`,
      `• **Tài khoản nhận:** ${SUMI_QR_EMOJIS.BANK} ${bankCode} (\`${maskedAccount}\`)`,
      `• **Hạn mã QR:** ${formatVietnamTimeLabel(order.expires_at)}`,
      `• **Thời gian tiền về:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)}`,
      `• **Mã tham chiếu:** \`${refCode}\``,
    ];
    if (note) headerLines.push(`• **Ghi chú:** ${note}`);
    headerLines.push(`• **Nhân viên phụ trách:** ${SUMI_QR_EMOJIS.MEMBER} ${staffMention}`);
    footerText = `Giao dịch đến sau khi mã QR hết hạn ${ttlMinutes} phút nên không tự động xác nhận. Vui lòng chờ Staff xử lý tay.`;
  } else {
    accentColor = COLOR_DANGER;
    headerLines = [
      `## ${SUMI_QR_EMOJIS.CANCEL} ⏰ MÃ QR ĐÃ HẾT HẠN (${ttlMinutes} PHÚT)`,
      `• **Mã đơn:** \`${orderCode}\``,
      `• **Số tiền đơn:** **${formatVnd(expectedAmount)}**`,
      `• **Thời điểm hết hạn:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(order.expires_at)}`,
    ];
    if (note) headerLines.push(`• **Ghi chú:** ${note}`);
    headerLines.push(`• **Nhân viên tạo đơn:** ${SUMI_QR_EMOJIS.MEMBER} ${staffMention}`);
    footerText = 'Mã QR này đã hết hiệu lực và được gỡ bỏ. Vui lòng yêu cầu Staff tạo lệnh `/qr` mới trước khi chuyển khoản.';
  }

  return {
    flags: 32768,
    allowed_mentions: { parse: [] },
    components: [
      {
        type: 17,
        accent_color: accentColor,
        components: [
          {
            type: 10,
            content: headerLines.join('\n'),
          },
          {
            type: 14,
            divider: true,
            spacing: 1,
          },
          {
            type: 10,
            content: footerText,
          },
        ],
      },
    ],
  };
}

/**
 * Discord REST API v10 message payload for notifying the origin `/qr` channel.
 * Returns `null` for `expired` and `duplicate_payment`.
 */
export function buildChannelNoticePayload(order = {}, eventMeta = {}) {
  const eventType = String(eventMeta.event_type || eventMeta.outcome || '').trim().toLowerCase();
  if (eventType === 'expired' || eventType === 'duplicate_payment') {
    return null;
  }
  if (!['paid', 'amount_mismatch', 'paid_late'].includes(eventType)) {
    return null;
  }

  const ttlMinutes = resolveOrderTtlMinutes(order);
  const orderCode = escapeInlineCode(order.order_code || '', 40);
  const expectedAmount = Number(order.expected_amount || 0);
  const receivedAmount = Number(eventMeta.transfer_amount ?? order.paid_amount ?? expectedAmount);
  const refCode = escapeInlineCode(eventMeta.reference_code || order.reference_code || '—', 80) || '—';
  const maskedAccount = escapeInlineCode(maskAccountLast4(eventMeta.account_number || order.account_number), 20);
  const bankCode = escapeDiscordText(eventMeta.gateway || order.bank_code || 'MBBank', 60);
  const txTime = eventMeta.transaction_date_utc || order.paid_at || new Date().toISOString();
  const hasStaff = isValidSnowflake(order.staff_id);
  const staffId = hasStaff ? String(order.staff_id).trim() : null;
  const staffMention = staffId ? `<@${staffId}>` : 'Staff';

  let content = '';
  let title = '';
  let color = COLOR_PAID;
  let lines = [];

  if (eventType === 'paid') {
    color = COLOR_PAID;
    content = `${SUMI_QR_EMOJIS.VERIFIED} ${staffMention} Đơn \`${orderCode}\` đã nhận đủ **${formatVnd(receivedAmount)}**!`;
    title = '✅ Xác nhận thanh toán tự động';
    lines = [
      `• **Mã đơn:** \`${orderCode}\``,
      `• **Số tiền đã nhận:** **${formatVnd(receivedAmount)}**`,
      `• **Tài khoản nhận:** ${SUMI_QR_EMOJIS.BANK} ${bankCode} (\`${maskedAccount}\`)`,
      `• **Mã tham chiếu:** \`${refCode}\``,
      `• **Thời gian nhận:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)}`,
    ];
  } else if (eventType === 'amount_mismatch') {
    color = COLOR_WARN;
    const deltaText = buildDeltaSummary(receivedAmount, expectedAmount);
    content = `${SUMI_QR_EMOJIS.WARN} ${staffMention} Cảnh báo lệch số tiền đơn \`${orderCode}\` (${deltaText})!`;
    title = '⚠️ Nhận lệch số tiền — Cần Staff kiểm tra';
    lines = [
      `• **Mã đơn:** \`${orderCode}\``,
      `• **Số tiền yêu cầu:** ${formatVnd(expectedAmount)}`,
      `• **Số tiền thực nhận:** **${formatVnd(receivedAmount)}** (${deltaText})`,
      `• **Tài khoản nhận:** ${SUMI_QR_EMOJIS.BANK} ${bankCode} (\`${maskedAccount}\`)`,
      `• **Mã tham chiếu:** \`${refCode}\``,
      `• **Thời gian nhận:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)}`,
    ];
  } else {
    color = COLOR_WARN;
    content = `${SUMI_QR_EMOJIS.WARN} ${staffMention} Đơn \`${orderCode}\` có giao dịch trễ sau ${ttlMinutes} phút — cần xử lý tay!`;
    title = `⚠️ Thanh toán trễ (sau ${ttlMinutes} phút) — Cần xử lý tay`;
    lines = [
      `• **Mã đơn:** \`${orderCode}\``,
      `• **Số tiền thực nhận:** **${formatVnd(receivedAmount)}** (Yêu cầu: ${formatVnd(expectedAmount)})`,
      `• **Tài khoản nhận:** ${SUMI_QR_EMOJIS.BANK} ${bankCode} (\`${maskedAccount}\`)`,
      `• **Hạn mã QR:** ${formatVietnamTimeLabel(order.expires_at)}`,
      `• **Thời gian tiền về:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)}`,
      `• **Mã tham chiếu:** \`${refCode}\``,
    ];
  }

  return {
    content,
    allowed_mentions: {
      parse: [],
      users: staffId ? [staffId] : [],
    },
    embeds: [
      {
        title,
        color,
        description: lines.join('\n'),
        timestamp: Number.isFinite(Date.parse(txTime)) ? new Date(txTime).toISOString() : new Date().toISOString(),
        footer: {
          text: `SePay Auto-QR • ${orderCode}`,
        },
      },
    ],
  };
}

/**
 * Discord REST API v10 message payload for the accounting reconciliation channel (`1528273401938972744`).
 * Returns `null` for `expired`.
 */
export function buildAccountingLogPayload(order = {}, eventMeta = {}) {
  const eventType = String(eventMeta.event_type || eventMeta.outcome || '').trim().toLowerCase();
  if (eventType === 'expired') {
    return null;
  }
  if (!['paid', 'amount_mismatch', 'paid_late', 'duplicate_payment'].includes(eventType)) {
    return null;
  }

  const ttlMinutes = resolveOrderTtlMinutes(order);
  const orderCode = escapeInlineCode(order.order_code || '', 40);
  const expectedAmount = Number(order.expected_amount || 0);
  const receivedAmount = Number(eventMeta.transfer_amount ?? order.paid_amount ?? expectedAmount);
  const refCode = escapeInlineCode(eventMeta.reference_code || order.reference_code || '—', 80) || '—';
  const sepayTxId = escapeInlineCode(eventMeta.sepay_tx_id || order.sepay_tx_id || '—', 40) || '—';
  const maskedAccount = escapeInlineCode(maskAccountLast4(eventMeta.account_number || order.account_number), 20);
  const gateway = escapeDiscordText(eventMeta.gateway || order.bank_code || 'MBBank', 60);
  const note = escapeDiscordText(order.note || '', 200);
  const txTime = eventMeta.transaction_date_utc || order.paid_at || new Date().toISOString();
  const originChannel = isValidSnowflake(order.channel_id)
    ? `<#${String(order.channel_id).trim()}>`
    : `\`${escapeInlineCode(order.channel_id || '—', 40)}\``;
  const staffMention = isValidSnowflake(order.staff_id) ? `<@${String(order.staff_id).trim()}>` : 'Staff';

  const metaByEvent = {
    paid: {
      color: COLOR_PAID,
      title: `${SUMI_QR_EMOJIS.VERIFIED} [ĐÃ THANH TOÁN] Đối soát SePay Auto-QR`,
      badge: '✅ Thành công (Khớp 100%)',
    },
    amount_mismatch: {
      color: COLOR_WARN,
      title: `${SUMI_QR_EMOJIS.WARN} [LỆCH SỐ TIỀN] Cảnh báo đối soát SePay`,
      badge: `⚠️ Lệch số tiền (${buildDeltaSummary(receivedAmount, expectedAmount)})`,
    },
    paid_late: {
      color: COLOR_WARN,
      title: `${SUMI_QR_EMOJIS.WARN} [THANH TOÁN TRỄ] Cảnh báo đối soát SePay`,
      badge: `⚠️ Trễ sau ${ttlMinutes} phút (Chưa tự duyệt)`,
    },
    duplicate_payment: {
      color: COLOR_DANGER,
      title: `${SUMI_QR_EMOJIS.CANCEL} [CHUYỂN KHOẢN TRÙNG] Cảnh báo đối soát SePay`,
      badge: '🚨 Giao dịch trùng trên đơn đã thanh toán',
    },
  };

  const visual = metaByEvent[eventType];
  const lines = [
    `• **Kết quả đối soát:** ${visual.badge}`,
    `• **Mã đơn:** \`${orderCode}\``,
    `• **Số tiền thực nhận:** **${formatVnd(receivedAmount)}**`,
    `• **Số tiền yêu cầu:** ${formatVnd(expectedAmount)}`,
    `• **Ngân hàng / Tài khoản:** ${SUMI_QR_EMOJIS.BANK} ${gateway} (\`${maskedAccount}\`)`,
    `• **Mã tham chiếu:** \`${refCode}\``,
    `• **Mã GD SePay:** \`${sepayTxId}\``,
    `• **Thời gian giao dịch:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)}`,
    `• **Kênh tạo đơn:** ${originChannel}`,
    `• **Nhân viên phụ trách:** ${SUMI_QR_EMOJIS.MEMBER} ${staffMention}`,
  ];
  if (note) {
    lines.push(`• **Ghi chú đơn:** ${note}`);
  }

  return {
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: visual.title,
        color: visual.color,
        description: lines.join('\n'),
        timestamp: Number.isFinite(Date.parse(txTime)) ? new Date(txTime).toISOString() : new Date().toISOString(),
        footer: {
          text: `SuMi Accounting • ${orderCode} • ${maskedAccount}`,
        },
      },
    ],
  };
}
