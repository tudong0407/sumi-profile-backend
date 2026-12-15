/**
 * src/services/battleEngine/battleLogFormatter.js
 * Bo chuan hoa & thu thap dien bien tran dau theo dung thu tu kich hoat thoi gian thuc
 * (Chronological Activation-Order Collector) cho ca 1v1, 3v3/3vBoss va Web Battle Logs.
 *
 * Quy tac:
 * - Zero raw Windows Unicode pictographs (chi dung text sach + custom Discord emoji neu co).
 * - Khong long italic `*(...)*` ben trong `*(...)*`, khong lap `*(khien chan X)*`.
 * - Thu tu pha bat bien: opening -> domain -> turn_start -> attack -> counter -> extra_strike -> ultimate -> aoe -> turn_end -> lethal.
 */

export const CHRONO_PHASES = Object.freeze({
  opening: { key: 'opening', order: 1, label: 'Khai Trận' },
  domain: { key: 'domain', order: 2, label: 'Linh Vực' },
  turn_start: { key: 'turn_start', order: 3, label: 'Đầu Lượt' },
  attack: { key: 'attack', order: 4, label: 'Công Kích' },
  counter: { key: 'counter', order: 5, label: 'Phản Công' },
  extra_strike: { key: 'extra_strike', order: 6, label: 'Liên Kích' },
  ultimate: { key: 'ultimate', order: 7, label: 'Tuyệt Kỹ' },
  aoe: { key: 'aoe', order: 8, label: 'Dư Chấn AoE' },
  turn_end: { key: 'turn_end', order: 9, label: 'Cuối Hiệp' },
  lethal: { key: 'lethal', order: 10, label: 'Bất Tử' },
});

export const SUBSTEP_LABELS = Object.freeze({
  pre_attack: 'Nội Tại',
  on_hit: 'Trúng Đòn',
  defense: 'Phòng Thủ',
  shield: 'Khiên',
  sustain: 'Hồi Phục',
  reflect: 'Phản Đòn',
  post_damage: 'Hậu Đòn',
  lethal: 'Bất Tử',
});

const BOLD_OPEN_SENTINEL = '\u0001BO\u0001';
const BOLD_CLOSE_SENTINEL = '\u0001BC\u0001';

/**
 * Lam sach inline markdown de khong bao gio tao ra italic long nhau `*(... *(...)* ...)*`.
 * Giu nguyen `**bold**` va custom Discord emojis `<:name:id>` / `<a:name:id>`.
 */
export function cleanInlineMarkdown(str) {
  if (str === null || str === undefined) return '';
  let s = String(str).trim();
  if (!s) return '';

  // Go bo lop boc `*(...)*` ben trong ghi chu thanh `(...)` sach se
  let prev;
  do {
    prev = s;
    s = s.replace(/\*\(([^()]*)\)\*/g, '($1)');
  } while (s !== prev);

  // Bao ve `**bold**`, go `*italic*` don le, roi khoi phuc `**bold**`
  s = s.replace(/\*\*([\s\S]+?)\*\*/g, `${BOLD_OPEN_SENTINEL}$1${BOLD_CLOSE_SENTINEL}`);
  s = s.replace(/\*([^*\n]+?)\*/g, '$1');
  s = s.replaceAll(BOLD_OPEN_SENTINEL, '**').replaceAll(BOLD_CLOSE_SENTINEL, '**');

  // Xoa dau sao mo coi neu con sot lai (tru `**`)
  s = s.replace(/^\*+\s*|\s*\*+$/g, (m) => (m.includes('**') ? m : ''));
  return s.replace(/\s{2,}/g, ' ').trim();
}

/**
 * Loai bo ghi chu `khiên chặn X` bi trung lap va khử các mục trống/trùng liên tiếp.
 */
export function dedupeNoteList(notes = [], absorbedByShield = 0) {
  if (!Array.isArray(notes) || notes.length === 0) return [];
  const seen = new Set();
  const out = [];
  const hasMainShield = Number(absorbedByShield || 0) > 0;
  const standaloneShieldRe = /^\(?\s*khiên chặn\s+[\d.,]+\s*\)?$/i;

  for (const raw of notes) {
    const cleaned = cleanInlineMarkdown(raw);
    if (!cleaned) continue;
    if (hasMainShield && standaloneShieldRe.test(cleaned)) continue;
    if (seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out;
}

/**
 * Suy luan loai sub-step tu noi dung text ma van giu nguyen thu tu kich hoat.
 */
export function inferSubStepKind(text, defaultKind = 'pre_attack') {
  const raw = String(text || '');
  if (/Bất Tử|Hồi Sinh|Kim Thân Hộ Mệnh|Niết Bàn|Sinh Mệnh Nghịch Chuyển|Miễn Nhiễm.*Chí Tử/i.test(raw)) {
    return 'lethal';
  }
  if (/Nổ Hộ Thuẫn|Vỡ Khiên|^khiên chặn\b/i.test(raw)) {
    return 'shield';
  }
  if (/Phản Đòn|Phản Trảm|Kim Thân Miễn Nhiễm Phản/i.test(raw)) {
    return 'reflect';
  }
  if (/Hút Máu|^Hút \+|Hồi Đòn Đánh|Hồi Máu|^Hồi \+|Tái Tạo|Hồi Phục|Thanh Tẩy|Giải Trừ/i.test(raw)) {
    return 'sustain';
  }
  if (/Giảm ST|Hộ Giáp|Kháng|Né|Miễn Nhiễm/i.test(raw)) {
    return 'defense';
  }
  if (/Độc|Thiêu Đốt|Choáng|Đóng Băng|Mù|Mị Hoặc|Giảm Công|Giảm Thủ|Giảm Tốc|Giảm Hồi|Khóa/i.test(raw)) {
    return 'on_hit';
  }
  return SUBSTEP_LABELS[defaultKind] ? defaultKind : 'pre_attack';
}

/**
 * Chuyen danh sach tag phang (hoac chuoi phan tach boi ` • `) thanh mang subSteps co thu tu.
 */
export function splitFlatTagsToSubSteps(tags, defaultKind = 'pre_attack') {
  const rawList = Array.isArray(tags)
    ? tags
    : (typeof tags === 'string' && tags.trim() ? tags.split(/\s+•\s+/) : []);
  const out = [];
  const seen = new Set();
  for (const item of rawList) {
    const text = cleanInlineMarkdown(item);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    const kind = inferSubStepKind(text, defaultKind);
    out.push({
      kind,
      label: SUBSTEP_LABELS[kind] || SUBSTEP_LABELS.pre_attack,
      text,
    });
  }
  return out;
}

function normalizeSubSteps(subSteps = []) {
  if (!Array.isArray(subSteps) || subSteps.length === 0) return [];
  const out = [];
  const seen = new Set();
  for (const step of subSteps) {
    if (!step) continue;
    const rawText = typeof step === 'string' ? step : step.text;
    const text = cleanInlineMarkdown(rawText);
    if (!text) continue;
    const rawKind = typeof step === 'string' ? inferSubStepKind(text) : (step.kind || inferSubStepKind(text));
    const kind = SUBSTEP_LABELS[rawKind] ? rawKind : 'pre_attack';
    const label = typeof step === 'object' && step.label
      ? String(step.label).trim()
      : (SUBSTEP_LABELS[kind] || SUBSTEP_LABELS.pre_attack);
    const dedupeKey = `${kind}:${text}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    out.push({ kind, label, text });
  }
  return out;
}

function resolvePhaseMeta(phase) {
  const key = String(phase || 'attack').trim();
  if (CHRONO_PHASES[key]) return CHRONO_PHASES[key];
  if (key === 'skip' || key === 'stun') return CHRONO_PHASES.turn_start;
  if (key === 'hax_turn_end' || key === 'genesis_phase') return CHRONO_PHASES.turn_end;
  return { key, order: 99, label: 'Diễn Biến' };
}

/**
 * Tao bo thu thap dien bien theo dung thu tu kich hoat cho 1 hiep dau.
 */
export function createTurnChronoCollector(turnNumber = 0) {
  const turn = Number(turnNumber || 0);
  const entries = [];
  const discordMeta = [];
  let seq = 0;

  const push = ({
    phase = 'attack',
    actor = '',
    target = '',
    headline = '',
    subSteps = [],
    hpText = '',
    ko = false,
    rawDiscordLine = null,
    compactDiscordLine = null,
  } = {}) => {
    const cleanHeadline = cleanInlineMarkdown(headline);
    const normalizedSteps = normalizeSubSteps(subSteps);
    if (!cleanHeadline && normalizedSteps.length === 0 && !rawDiscordLine) {
      return null;
    }

    seq += 1;
    const phaseMeta = resolvePhaseMeta(phase);
    const entry = {
      seq,
      turn,
      phase: phaseMeta.key,
      phaseLabel: phaseMeta.label,
      actor: String(actor || '').trim(),
      target: String(target || '').trim(),
      headline: cleanHeadline,
      subSteps: normalizedSteps,
      hpText: cleanInlineMarkdown(hpText),
      ko: Boolean(ko),
    };
    entries.push(entry);
    discordMeta.push({
      rawDiscordLine: rawDiscordLine ? String(rawDiscordLine) : null,
      compactDiscordLine: compactDiscordLine ? String(compactDiscordLine) : null,
    });
    return entry;
  };

  const getEntries = () => entries.slice();

  const toDiscordLines = ({ compact = false, includeTurnPrefix = false } = {}) => {
    const lines = [];
    for (let i = 0; i < entries.length; i += 1) {
      const e = entries[i];
      const meta = discordMeta[i];
      const customLine = compact ? (meta.compactDiscordLine || meta.rawDiscordLine) : meta.rawDiscordLine;
      if (customLine) {
        if (includeTurnPrefix && turn > 0 && !customLine.includes(`**H${turn}**`) && !customLine.includes(`**Hiệp ${turn}**`)) {
          lines.push(customLine.replace(/^(\s*•\s*)/, `$1**H${turn}** `));
        } else {
          lines.push(customLine);
        }
        continue;
      }

      const turnPrefix = includeTurnPrefix && turn > 0 ? `**H${turn}** ` : '';
      const phaseTag = `[${e.phaseLabel}]`;
      const koTag = e.ko ? ' — **HẠ GỤC!**' : '';
      const subText = e.subSteps.length > 0
        ? (compact
          ? ` *(${e.subSteps.map((s) => s.text).join(' • ')})*`
          : ` *(${e.subSteps.map((s) => `${s.label}: ${s.text}`).join(' • ')})*`)
        : '';
      const hpPart = e.hpText ? ` *(${e.hpText})*` : '';
      lines.push(`• ${turnPrefix}**${phaseTag}** ${e.headline}${subText}${koTag}${hpPart}`);
    }
    return lines;
  };

  return {
    push,
    getEntries,
    toDiscordLines,
  };
}
