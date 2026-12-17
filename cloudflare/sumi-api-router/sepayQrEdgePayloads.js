/**
 * cloudflare/sumi-api-router/sepayQrEdgePayloads.js
 *
 * Pure Web-Standard (zero `node:*` dependencies) Discord REST API v10 Components V2
 * payload builders (`flags: 32768`, `type: 17` Container) for SuMi Family SePay Auto-QR.
 *
 * Security & privacy guarantees:
 *  - Pending QR cards display receiving bank details in copyable codeblocks + VietQR
 *    Media Gallery (`type: 12`, no ALT description overlay blocking the QR finder corner).
 *  - ALL post-event cards (edited QR, origin channel notice, accounting log) use unified
 *    Components V2 (`flags: 32768`), strictly omit QR image URLs, omit single-account
 *    bank/reference clutter, avoid duplicate Unicode emojis alongside SuMi custom emojis,
 *    and sanitize all untrusted text against `@everyone`, `@here`, mentions, and backticks.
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

function stripLoneSurrogates(str) {
  let out = '';
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += s[i] + s[i + 1];
        i += 1;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      continue;
    }
    out += s[i];
  }
  return out;
}

/**
 * Sanitize arbitrary user/bank text before placing into Discord markdown.
 * Neutralizes `@everyone`, `@here`, role/user mentions, lone UTF-16 surrogates, and consecutive backticks.
 */
export function escapeDiscordText(raw, maxLen = 200) {
  if (raw === null || raw === undefined) return '';
  let text = stripLoneSurrogates(String(raw))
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
    return `${stripLoneSurrogates(text.slice(0, Math.max(1, maxLen - 1))).trimEnd()}…`;
  }
  return text;
}

/**
 * Sanitize single-line Discord subtext (`-# ...`) so embedded newlines cannot break out of subtext styling.
 */
function escapeSubtextLine(raw, maxLen = 200) {
  return escapeDiscordText(raw, maxLen).replace(/\n+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

/**
 * Sanitize values interpolated inside Discord inline code spans (`...`).
 * Neutralizes even single backticks and newlines so untrusted text cannot break out.
 */
function escapeInlineCode(raw, maxLen = 80) {
  return escapeDiscordText(raw, maxLen).replace(/\n+/g, ' ').replace(/`/g, "'");
}

/**
 * Sanitize values placed inside single-line fenced codeblocks (` ```\n...\n``` `).
 */
function escapeCodeBlock(raw, maxLen = 80) {
  return escapeDiscordText(raw, maxLen).replace(/\n+/g, ' ').replace(/`/g, "'");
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
 * Compact layout with fenced codeblock boxes for 1-tap copy, clean QR without ALT overlay,
 * ultra-short transfer warning, and subtle subtext footer (`-#`).
 */
export function buildPendingQrMessagePayload(order = {}) {
  const ttlMinutes = resolveOrderTtlMinutes(order);
  const bankCode = escapeDiscordText(order.bank_code || 'MBBank', 60);
  const accountNameBox = escapeCodeBlock(order.account_name || 'Lê Văn Kiệt', 80);
  const accountNumberBox = escapeCodeBlock(order.account_number || '', 40);
  const orderCodeBox = escapeCodeBlock(order.order_code || '', 40);
  const note = escapeSubtextLine(order.note || '', 200);
  const expiresMs = Date.parse(order.expires_at);
  const expiresUnix = Number.isFinite(expiresMs)
    ? Math.floor(expiresMs / 1000)
    : Math.floor(Date.now() / 1000) + ttlMinutes * 60;
  const staffSuffix = isValidSnowflake(order.staff_id)
    ? ` • Tạo bởi <@${String(order.staff_id).trim()}>`
    : '';

  const infoLines = [
    `## ${SUMI_QR_EMOJIS.SETTING} CHUYỂN KHOẢN TỰ ĐỘNG`,
    `${SUMI_QR_EMOJIS.BANK} **Ngân hàng:** ${bankCode}`,
    `**Chủ tài khoản:**\n\`\`\`\n${accountNameBox}\n\`\`\``,
    `**Số tài khoản:**\n\`\`\`\n${accountNumberBox}\n\`\`\``,
    `**Số tiền:**\n\`\`\`\n${formatVnd(order.expected_amount)}\n\`\`\``,
    `**Nội dung chuyển khoản:**\n\`\`\`\n${orderCodeBox}\n\`\`\``,
  ];

  const footerLines = [
    `${SUMI_QR_EMOJIS.WARN} Vui lòng chuyển **đúng số tiền** và **giữ nguyên nội dung**.`,
    `-# ${SUMI_QR_EMOJIS.TIMER} Hết hạn <t:${expiresUnix}:R> (${formatVietnamTimeLabel(order.expires_at)})${staffSuffix}`,
  ];
  if (note) {
    footerLines.push(`-# Ghi chú: ${note}`);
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
      content: footerLines.join('\n'),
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
 * Strictly omits Media Gallery / QR image URL, receiving account, and reference code.
 */
export function buildEditedOrderMessagePayload(order = {}, eventMeta = {}) {
  const ttlMinutes = resolveOrderTtlMinutes(order);
  const eventType = String(eventMeta.event_type || eventMeta.outcome || order.status || 'expired')
    .trim()
    .toLowerCase();
  const orderCode = escapeInlineCode(order.order_code || '', 40);
  const expectedAmount = Number(order.expected_amount || 0);
  const receivedAmount = Number(eventMeta.transfer_amount ?? order.paid_amount ?? expectedAmount);
  const note = escapeSubtextLine(order.note || '', 200);
  const txTime = eventMeta.transaction_date_utc || order.paid_at || eventMeta.occurred_at || new Date().toISOString();
  const staffMention = isValidSnowflake(order.staff_id) ? `<@${String(order.staff_id).trim()}>` : 'Staff';

  let accentColor = COLOR_DANGER;
  let headerLines = [];
  const footerLines = [];

  if (eventType === 'paid') {
    accentColor = COLOR_PAID;
    headerLines = [
      `## ${SUMI_QR_EMOJIS.VERIFIED} ĐÃ THANH TOÁN THÀNH CÔNG`,
      `• **Mã đơn:** \`${orderCode}\``,
      `• **Số tiền đã nhận:** **${formatVnd(receivedAmount)}**`,
      `• **Thời gian:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)}`,
    ];
    footerLines.push(`-# Mã QR đã được gỡ bỏ tự động • Phụ trách: ${staffMention}`);
  } else if (eventType === 'amount_mismatch') {
    accentColor = COLOR_WARN;
    const deltaText = buildDeltaSummary(receivedAmount, expectedAmount);
    headerLines = [
      `## ${SUMI_QR_EMOJIS.WARN} NHẬN LỆCH SỐ TIỀN — CẦN KIỂM TRA`,
      `• **Mã đơn:** \`${orderCode}\``,
      `• **Yêu cầu:** **${formatVnd(expectedAmount)}**`,
      `• **Thực nhận:** **${formatVnd(receivedAmount)}** (${deltaText})`,
      `• **Thời gian:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)}`,
    ];
    footerLines.push(`-# Không tự duyệt do lệch số tiền • Mã QR đã gỡ • Phụ trách: ${staffMention}`);
  } else if (eventType === 'paid_late') {
    accentColor = COLOR_WARN;
    headerLines = [
      `## ${SUMI_QR_EMOJIS.WARN} THANH TOÁN TRỄ (SAU ${ttlMinutes} PHÚT)`,
      `• **Mã đơn:** \`${orderCode}\``,
      `• **Thực nhận:** **${formatVnd(receivedAmount)}** (Yêu cầu: ${formatVnd(expectedAmount)})`,
      `• **Hạn QR:** ${formatVietnamTimeLabel(order.expires_at)}`,
      `• **Tiền về:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)}`,
    ];
    footerLines.push(`-# Giao dịch đến sau khi QR hết hạn ${ttlMinutes} phút — vui lòng chờ Staff xử lý • Phụ trách: ${staffMention}`);
  } else {
    accentColor = COLOR_DANGER;
    headerLines = [
      `## ${SUMI_QR_EMOJIS.CANCEL} MÃ QR ĐÃ HẾT HẠN (${ttlMinutes} PHÚT)`,
      `• **Mã đơn:** \`${orderCode}\``,
      `• **Số tiền:** **${formatVnd(expectedAmount)}**`,
      `• **Hết hạn lúc:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(order.expires_at)}`,
    ];
    footerLines.push(`-# Mã QR đã hết hiệu lực và được gỡ bỏ — hãy tạo lệnh \`/qr\` mới • Tạo bởi ${staffMention}`);
  }

  if (note) {
    footerLines.push(`-# Ghi chú: ${note}`);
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
            content: footerLines.join('\n'),
          },
        ],
      },
    ],
  };
}

/**
 * Discord REST API v10 Components V2 payload for notifying the origin `/qr` channel.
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
  const txTime = eventMeta.transaction_date_utc || order.paid_at || new Date().toISOString();
  const hasStaff = isValidSnowflake(order.staff_id);
  const staffId = hasStaff ? String(order.staff_id).trim() : null;
  const staffMention = staffId ? `<@${staffId}>` : 'Staff';

  let accentColor = COLOR_PAID;
  let bodyLines = [];

  if (eventType === 'paid') {
    accentColor = COLOR_PAID;
    bodyLines = [
      `### ${SUMI_QR_EMOJIS.VERIFIED} Xác nhận thanh toán tự động`,
      `${staffMention} Đơn \`${orderCode}\` đã nhận đủ **${formatVnd(receivedAmount)}**!`,
      `-# ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)} • SePay Auto-QR`,
    ];
  } else if (eventType === 'amount_mismatch') {
    accentColor = COLOR_WARN;
    const deltaText = buildDeltaSummary(receivedAmount, expectedAmount);
    bodyLines = [
      `### ${SUMI_QR_EMOJIS.WARN} Nhận lệch số tiền — Cần Staff kiểm tra`,
      `${staffMention} Đơn \`${orderCode}\` nhận **${formatVnd(receivedAmount)}** / yêu cầu **${formatVnd(expectedAmount)}** (${deltaText}).`,
      `-# ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)} • SePay Auto-QR`,
    ];
  } else {
    accentColor = COLOR_WARN;
    bodyLines = [
      `### ${SUMI_QR_EMOJIS.WARN} Thanh toán trễ (sau ${ttlMinutes} phút) — Cần xử lý tay`,
      `${staffMention} Đơn \`${orderCode}\` nhận **${formatVnd(receivedAmount)}** sau khi QR hết hạn (hạn ${formatVietnamTimeLabel(order.expires_at)}).`,
      `-# ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)} • SePay Auto-QR`,
    ];
  }

  return {
    flags: 32768,
    allowed_mentions: {
      parse: [],
      users: staffId ? [staffId] : [],
    },
    components: [
      {
        type: 17,
        accent_color: accentColor,
        components: [
          {
            type: 10,
            content: bodyLines.join('\n'),
          },
        ],
      },
    ],
  };
}

/**
 * Discord REST API v10 Components V2 payload for the accounting reconciliation channel (`1528273401938972744`).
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
  const sepayTxId = escapeInlineCode(eventMeta.sepay_tx_id || order.sepay_tx_id || '—', 40) || '—';
  const note = escapeSubtextLine(order.note || '', 200);
  const txTime = eventMeta.transaction_date_utc || order.paid_at || new Date().toISOString();
  const originChannel = isValidSnowflake(order.channel_id)
    ? `<#${String(order.channel_id).trim()}>`
    : `\`${escapeInlineCode(order.channel_id || '—', 40)}\``;
  const staffMention = isValidSnowflake(order.staff_id) ? `<@${String(order.staff_id).trim()}>` : 'Staff';

  const metaByEvent = {
    paid: {
      color: COLOR_PAID,
      title: `### ${SUMI_QR_EMOJIS.VERIFIED} [ĐÃ THANH TOÁN] Đối soát SePay`,
      badge: 'Thành công (Khớp 100%)',
    },
    amount_mismatch: {
      color: COLOR_WARN,
      title: `### ${SUMI_QR_EMOJIS.WARN} [LỆCH SỐ TIỀN] Cảnh báo đối soát SePay`,
      badge: `Lệch số tiền (${buildDeltaSummary(receivedAmount, expectedAmount)})`,
    },
    paid_late: {
      color: COLOR_WARN,
      title: `### ${SUMI_QR_EMOJIS.WARN} [THANH TOÁN TRỄ] Cảnh báo đối soát SePay`,
      badge: `Trễ sau ${ttlMinutes} phút (Chưa tự duyệt)`,
    },
    duplicate_payment: {
      color: COLOR_DANGER,
      title: `### ${SUMI_QR_EMOJIS.CANCEL} [CHUYỂN KHOẢN TRÙNG] Cảnh báo đối soát SePay`,
      badge: 'Giao dịch trùng trên đơn đã thanh toán',
    },
  };

  const visual = metaByEvent[eventType];
  const lines = [
    visual.title,
    `• **Kết quả:** ${visual.badge}`,
    `• **Mã đơn:** \`${orderCode}\``,
    `• **Thực nhận:** **${formatVnd(receivedAmount)}** (Yêu cầu: ${formatVnd(expectedAmount)})`,
    `• **Mã GD SePay:** \`${sepayTxId}\``,
    `• **Thời gian:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)}`,
    `• **Kênh tạo đơn:** ${originChannel}`,
  ];

  const footerLines = [
    `-# SuMi Accounting • Phụ trách: ${staffMention}`,
  ];
  if (note) {
    footerLines.push(`-# Ghi chú: ${note}`);
  }

  return {
    flags: 32768,
    allowed_mentions: { parse: [] },
    components: [
      {
        type: 17,
        accent_color: visual.color,
        components: [
          {
            type: 10,
            content: lines.join('\n'),
          },
          {
            type: 14,
            divider: true,
            spacing: 1,
          },
          {
            type: 10,
            content: footerLines.join('\n'),
          },
        ],
      },
    ],
  };
}
