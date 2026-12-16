/**
 * src/services/sepayQrDiscordPayloads.js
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

/**
 * Sanitize arbitrary user/bank text before placing into Discord markdown.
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
    return `${text.slice(0, Math.max(1, maxLen - 1)).trimEnd()}â€¦`;
  }
  return text;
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
  if (dateOrIso === null || dateOrIso === undefined || dateOrIso === '') return 'â€”';
  const ms = dateOrIso instanceof Date
    ? dateOrIso.getTime()
    : (typeof dateOrIso === 'number' ? dateOrIso : Date.parse(String(dateOrIso)));
  if (!Number.isFinite(ms)) return 'â€”';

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
  if (diff === 0) return 'Khá»›p chÃ­nh xÃ¡c';
  if (diff < 0) return `Thiáº¿u ${formatVnd(Math.abs(diff))}`;
  return `DÆ° ${formatVnd(diff)}`;
}

/**
 * Discord REST API v10 Components V2 payload for a newly created pending QR order.
 * Compact layout with fenced codeblock boxes for 1-tap copy, clean QR without ALT overlay,
 * ultra-short transfer warning, and subtle subtext footer (`-#`).
 */
export function buildPendingQrMessagePayload(order = {}) {
  const ttlMinutes = resolveOrderTtlMinutes(order);
  const bankCode = escapeDiscordText(order.bank_code || 'MBBank', 60);
  const accountNameBox = escapeCodeBlock(order.account_name || 'LÃª VÄƒn Kiá»‡t', 80);
  const accountNumberBox = escapeCodeBlock(order.account_number || '', 40);
  const orderCodeBox = escapeCodeBlock(order.order_code || '', 40);
  const note = escapeDiscordText(order.note || '', 200);
  const expiresMs = Date.parse(order.expires_at);
  const expiresUnix = Number.isFinite(expiresMs)
    ? Math.floor(expiresMs / 1000)
    : Math.floor(Date.now() / 1000) + ttlMinutes * 60;
  const staffSuffix = isValidSnowflake(order.staff_id)
    ? ` â€¢ Táº¡o bá»Ÿi <@${String(order.staff_id).trim()}>`
    : '';

  const infoLines = [
    `## ${SUMI_QR_EMOJIS.SETTING} CHUYá»‚N KHOáº¢N Tá»° Äá»˜NG`,
    `${SUMI_QR_EMOJIS.BANK} **NgÃ¢n hÃ ng:** ${bankCode}`,
    `**Chá»§ tÃ i khoáº£n:**\n\`\`\`\n${accountNameBox}\n\`\`\``,
    `**Sá»‘ tÃ i khoáº£n:**\n\`\`\`\n${accountNumberBox}\n\`\`\``,
    `**Sá»‘ tiá»n:**\n\`\`\`\n${formatVnd(order.expected_amount)}\n\`\`\``,
    `**Ná»™i dung chuyá»ƒn khoáº£n:**\n\`\`\`\n${orderCodeBox}\n\`\`\``,
  ];

  const footerLines = [
    `${SUMI_QR_EMOJIS.WARN} Vui lÃ²ng chuyá»ƒn **Ä‘Ãºng sá»‘ tiá»n** vÃ  **giá»¯ nguyÃªn ná»™i dung**.`,
    `-# ${SUMI_QR_EMOJIS.TIMER} Háº¿t háº¡n <t:${expiresUnix}:R> (${formatVietnamTimeLabel(order.expires_at)})${staffSuffix}`,
  ];
  if (note) {
    footerLines.push(`-# Ghi chÃº: ${note}`);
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
  const note = escapeDiscordText(order.note || '', 200);
  const txTime = eventMeta.transaction_date_utc || order.paid_at || eventMeta.occurred_at || new Date().toISOString();
  const staffMention = isValidSnowflake(order.staff_id) ? `<@${String(order.staff_id).trim()}>` : 'Staff';

  let accentColor = COLOR_DANGER;
  let headerLines = [];
  const footerLines = [];

  if (eventType === 'paid') {
    accentColor = COLOR_PAID;
    headerLines = [
      `## ${SUMI_QR_EMOJIS.VERIFIED} ÄÃƒ THANH TOÃN THÃ€NH CÃ”NG`,
      `â€¢ **MÃ£ Ä‘Æ¡n:** \`${orderCode}\``,
      `â€¢ **Sá»‘ tiá»n Ä‘Ã£ nháº­n:** **${formatVnd(receivedAmount)}**`,
      `â€¢ **Thá»i gian:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)}`,
    ];
    footerLines.push(`-# MÃ£ QR Ä‘Ã£ Ä‘Æ°á»£c gá»¡ bá» tá»± Ä‘á»™ng â€¢ Phá»¥ trÃ¡ch: ${staffMention}`);
  } else if (eventType === 'amount_mismatch') {
    accentColor = COLOR_WARN;
    const deltaText = buildDeltaSummary(receivedAmount, expectedAmount);
    headerLines = [
      `## ${SUMI_QR_EMOJIS.WARN} NHáº¬N Lá»†CH Sá» TIá»€N â€” Cáº¦N KIá»‚M TRA`,
      `â€¢ **MÃ£ Ä‘Æ¡n:** \`${orderCode}\``,
      `â€¢ **YÃªu cáº§u:** **${formatVnd(expectedAmount)}**`,
      `â€¢ **Thá»±c nháº­n:** **${formatVnd(receivedAmount)}** (${deltaText})`,
      `â€¢ **Thá»i gian:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)}`,
    ];
    footerLines.push(`-# KhÃ´ng tá»± duyá»‡t do lá»‡ch sá»‘ tiá»n â€¢ MÃ£ QR Ä‘Ã£ gá»¡ â€¢ Phá»¥ trÃ¡ch: ${staffMention}`);
  } else if (eventType === 'paid_late') {
    accentColor = COLOR_WARN;
    headerLines = [
      `## ${SUMI_QR_EMOJIS.WARN} THANH TOÃN TRá»„ (SAU ${ttlMinutes} PHÃšT)`,
      `â€¢ **MÃ£ Ä‘Æ¡n:** \`${orderCode}\``,
      `â€¢ **Thá»±c nháº­n:** **${formatVnd(receivedAmount)}** (YÃªu cáº§u: ${formatVnd(expectedAmount)})`,
      `â€¢ **Háº¡n QR:** ${formatVietnamTimeLabel(order.expires_at)}`,
      `â€¢ **Tiá»n vá»:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)}`,
    ];
    footerLines.push(`-# Giao dá»‹ch Ä‘áº¿n sau khi QR háº¿t háº¡n ${ttlMinutes} phÃºt â€” vui lÃ²ng chá» Staff xá»­ lÃ½ â€¢ Phá»¥ trÃ¡ch: ${staffMention}`);
  } else {
    accentColor = COLOR_DANGER;
    headerLines = [
      `## ${SUMI_QR_EMOJIS.CANCEL} MÃƒ QR ÄÃƒ Háº¾T Háº N (${ttlMinutes} PHÃšT)`,
      `â€¢ **MÃ£ Ä‘Æ¡n:** \`${orderCode}\``,
      `â€¢ **Sá»‘ tiá»n:** **${formatVnd(expectedAmount)}**`,
      `â€¢ **Háº¿t háº¡n lÃºc:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(order.expires_at)}`,
    ];
    footerLines.push(`-# MÃ£ QR Ä‘Ã£ háº¿t hiá»‡u lá»±c vÃ  Ä‘Æ°á»£c gá»¡ bá» â€” hÃ£y táº¡o lá»‡nh \`/qr\` má»›i â€¢ Táº¡o bá»Ÿi ${staffMention}`);
  }

  if (note) {
    footerLines.push(`-# Ghi chÃº: ${note}`);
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
      `### ${SUMI_QR_EMOJIS.VERIFIED} XÃ¡c nháº­n thanh toÃ¡n tá»± Ä‘á»™ng`,
      `${staffMention} ÄÆ¡n \`${orderCode}\` Ä‘Ã£ nháº­n Ä‘á»§ **${formatVnd(receivedAmount)}**!`,
      `-# ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)} â€¢ SePay Auto-QR`,
    ];
  } else if (eventType === 'amount_mismatch') {
    accentColor = COLOR_WARN;
    const deltaText = buildDeltaSummary(receivedAmount, expectedAmount);
    bodyLines = [
      `### ${SUMI_QR_EMOJIS.WARN} Nháº­n lá»‡ch sá»‘ tiá»n â€” Cáº§n Staff kiá»ƒm tra`,
      `${staffMention} ÄÆ¡n \`${orderCode}\` nháº­n **${formatVnd(receivedAmount)}** / yÃªu cáº§u **${formatVnd(expectedAmount)}** (${deltaText}).`,
      `-# ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)} â€¢ SePay Auto-QR`,
    ];
  } else {
    accentColor = COLOR_WARN;
    bodyLines = [
      `### ${SUMI_QR_EMOJIS.WARN} Thanh toÃ¡n trá»… (sau ${ttlMinutes} phÃºt) â€” Cáº§n xá»­ lÃ½ tay`,
      `${staffMention} ÄÆ¡n \`${orderCode}\` nháº­n **${formatVnd(receivedAmount)}** sau khi QR háº¿t háº¡n (háº¡n ${formatVietnamTimeLabel(order.expires_at)}).`,
      `-# ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)} â€¢ SePay Auto-QR`,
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
  const sepayTxId = escapeInlineCode(eventMeta.sepay_tx_id || order.sepay_tx_id || 'â€”', 40) || 'â€”';
  const note = escapeDiscordText(order.note || '', 200);
  const txTime = eventMeta.transaction_date_utc || order.paid_at || new Date().toISOString();
  const originChannel = isValidSnowflake(order.channel_id)
    ? `<#${String(order.channel_id).trim()}>`
    : `\`${escapeInlineCode(order.channel_id || 'â€”', 40)}\``;
  const staffMention = isValidSnowflake(order.staff_id) ? `<@${String(order.staff_id).trim()}>` : 'Staff';

  const metaByEvent = {
    paid: {
      color: COLOR_PAID,
      title: `### ${SUMI_QR_EMOJIS.VERIFIED} [ÄÃƒ THANH TOÃN] Äá»‘i soÃ¡t SePay`,
      badge: 'ThÃ nh cÃ´ng (Khá»›p 100%)',
    },
    amount_mismatch: {
      color: COLOR_WARN,
      title: `### ${SUMI_QR_EMOJIS.WARN} [Lá»†CH Sá» TIá»€N] Cáº£nh bÃ¡o Ä‘á»‘i soÃ¡t SePay`,
      badge: `Lá»‡ch sá»‘ tiá»n (${buildDeltaSummary(receivedAmount, expectedAmount)})`,
    },
    paid_late: {
      color: COLOR_WARN,
      title: `### ${SUMI_QR_EMOJIS.WARN} [THANH TOÃN TRá»„] Cáº£nh bÃ¡o Ä‘á»‘i soÃ¡t SePay`,
      badge: `Trá»… sau ${ttlMinutes} phÃºt (ChÆ°a tá»± duyá»‡t)`,
    },
    duplicate_payment: {
      color: COLOR_DANGER,
      title: `### ${SUMI_QR_EMOJIS.CANCEL} [CHUYá»‚N KHOáº¢N TRÃ™NG] Cáº£nh bÃ¡o Ä‘á»‘i soÃ¡t SePay`,
      badge: 'Giao dá»‹ch trÃ¹ng trÃªn Ä‘Æ¡n Ä‘Ã£ thanh toÃ¡n',
    },
  };

  const visual = metaByEvent[eventType];
  const lines = [
    visual.title,
    `â€¢ **Káº¿t quáº£:** ${visual.badge}`,
    `â€¢ **MÃ£ Ä‘Æ¡n:** \`${orderCode}\``,
    `â€¢ **Thá»±c nháº­n:** **${formatVnd(receivedAmount)}** (YÃªu cáº§u: ${formatVnd(expectedAmount)})`,
    `â€¢ **MÃ£ GD SePay:** \`${sepayTxId}\``,
    `â€¢ **Thá»i gian:** ${SUMI_QR_EMOJIS.TIMER} ${formatVietnamTimeLabel(txTime)}`,
    `â€¢ **KÃªnh táº¡o Ä‘Æ¡n:** ${originChannel}`,
  ];

  const footerLines = [
    `-# SuMi Accounting â€¢ Phá»¥ trÃ¡ch: ${staffMention}`,
  ];
  if (note) {
    footerLines.push(`-# Ghi chÃº: ${note}`);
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
