/**
 * src/services/battleEngine/webBattleLogHtml.js
 * Trình phát Nhật Ký Trận Đấu Web tương tác theo từng hiệp (6 giờ TTL • On-Demand Render):
 * - Dùng chung cho cả /battle (1v1), Tháp Thí Luyện và /linhmach (Tổ Đội).
 * - Chỉ kích hoạt render toàn bộ khung hình các hiệp khi người dùng mở trang Web Logs (POST renderAllUrl).
 * - Hỗ trợ quay lại / tiến tới từng hiệp, tự phát, thanh máu giảm chi tiết, và CHỈ hiển thị diễn biến của đúng hiệp đang chọn.
 */

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function stripDiscordTagsToHtml(text) {
  let s = escapeHtml(text);
  s = s.replace(/&lt;(a?):([a-zA-Z0-9_]+):([0-9]{15,22})&gt;/g, (_, anim, name, id) => {
    const ext = anim === 'a' ? 'gif' : 'png';
    return `<img class="d-emoji" src="https://cdn.discordapp.com/emojis/${id}.${ext}?size=48&quality=lossless" alt=":${name}:" title=":${name}:">`;
  });
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  return s;
}

export function renderExpiredBattleLogHtml(cleanId, isTeam = false) {
  const cmdHint = isTeam ? '<code>/linhmach</code>' : '<code>/battle</code> hoặc <code>/nhiemvu</code>';
  const titleLabel = isTeam ? 'Nhật Ký Chiến Báo Linh Mạch' : 'Nhật Ký Trận Đấu';
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titleLabel} Đã Hết Hạn</title>
<style>body{background:#0f0a1c;color:#f5e9ff;font-family:'Be Vietnam Pro','Segoe UI',system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px}.card{max-width:560px;background:#1a1230;border:1px solid #ec489955;border-radius:16px;padding:28px;text-align:center;box-shadow:0 12px 40px #0008}h1{color:#f472b6;font-size:1.3rem;margin-top:0}code{background:rgba(255,255,255,.08);padding:2px 6px;border-radius:5px;color:#fde047}</style></head>
<body><div class="card"><h1>📜 ${titleLabel} Đã Quá Hạn Lưu Trữ</h1><p>Mã trận <code>${escapeHtml(cleanId)}</code> đã quá thời hạn lưu trữ hoặc không tồn tại.</p><p>Hãy dùng ${cmdHint} trên Discord SuMi Family để mở trận đấu mới nhé!</p></div></body></html>`;
}

function safeJsonForHtml(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

function renderEquipmentRowsHtml(equipment = []) {
  if (!Array.isArray(equipment) || equipment.length === 0) return '';
  const rowsHtml = equipment.map((eq) => {
    const slotLabel = escapeHtml(eq.slotLabel || 'Pháp Bảo');
    const rawSlot = String(eq.slotLabel || '').toLowerCase();
    const slotCls = rawSlot.includes('vũ') ? 'slot-weapon' : rawSlot.includes('ngọc') ? 'slot-gem' : 'slot-soul';
    if (!eq.name) {
      return `<div class="equip-row equip-empty"><div class="equip-head"><span class="slot-pill ${slotCls}">${slotLabel}</span><span class="muted">Chưa trang bị</span></div></div>`;
    }
    const iconHtml = eq.iconTag ? stripDiscordTagsToHtml(eq.iconTag) + ' ' : '';
    const gradeHtml = eq.grade ? `<span class="grade-pill">Bậc ${escapeHtml(String(eq.grade).toUpperCase())}</span>` : '';
    const isSig = Boolean(eq.isSignature);
    const sigStage = isSig ? Math.max(1, Math.min(3, Number(eq.sigStage || 1))) : 0;
    const sigRowCls = isSig ? ` equip-sig equip-sig-s${sigStage}` : '';
    const sigPillHtml = isSig
      ? `<span class="sig-pill sig-s${sigStage}">${escapeHtml(eq.sigBadge || `Cứu Cực • Dạng ${sigStage}`)}</span>`
      : '';
    const hasExtraLayer = Boolean(eq.evoHaxName || eq.sigUltName || eq.sigGenesisName);
    const haxHead = eq.haxName
      ? `<div class="equip-hax-title"><span class="hax-tag">[${hasExtraLayer ? `Nội Tại Gốc: ${escapeHtml(eq.haxName)}` : escapeHtml(eq.haxName)}]</span></div>`
      : '';
    const haxDesc = eq.haxDesc ? escapeHtml(eq.haxDesc) : 'Cộng chỉ số nền';
    const evoHaxBlock = eq.evoHaxName
      ? `<div class="equip-hax equip-evo-hax" style="margin-top:6px;padding-top:6px;border-top:1px dashed rgba(244,114,182,.35)"><div class="equip-hax-title"><span class="hax-tag" style="color:#fda4af">[Ultimate Chân Thần: ${escapeHtml(eq.evoHaxName)}]</span></div>${eq.evoHaxDesc ? `<div class="equip-hax-desc">${escapeHtml(eq.evoHaxDesc)}</div>` : ''}</div>`
      : '';
    const sigUltBlock = eq.sigUltName
      ? `<div class="equip-hax equip-sig-ult"><div class="equip-hax-title"><span class="hax-tag sig-ult-tag">[Tuyệt Kỹ Trấn Bảo (Dạng ${sigStage || 2}): ${escapeHtml(eq.sigUltName)}]</span></div>${eq.sigUltDesc ? `<div class="equip-hax-desc">${escapeHtml(eq.sigUltDesc)}</div>` : ''}</div>`
      : '';
    const sigGenBlock = eq.sigGenesisName
      ? `<div class="equip-hax equip-sig-gen"><div class="equip-hax-title"><span class="hax-tag sig-gen-tag">[Thần Kỹ Sáng Thế (Dạng 3): ${escapeHtml(eq.sigGenesisName)}]</span></div>${eq.sigGenesisDesc ? `<div class="equip-hax-desc">${escapeHtml(eq.sigGenesisDesc)}</div>` : ''}</div>`
      : '';
    return `<div class="equip-row${sigRowCls}">
      <div class="equip-head"><span class="slot-pill ${slotCls}">${slotLabel}</span><span class="equip-name">${iconHtml}${escapeHtml(eq.name)}</span>${gradeHtml}${sigPillHtml}</div>
      <div class="equip-hax">${haxHead}<div class="equip-hax-desc">${haxDesc}</div></div>${evoHaxBlock}${sigUltBlock}${sigGenBlock}
    </div>`;
  }).join('');
  return `<div class="section-card equip-section-card"><div class="section-label equip-sec-label">⚔️ Pháp Bảo &amp; HAX Trang Bị</div><div class="equip-list">${rowsHtml}</div></div>`;
}

function renderDomainCardHtml(dom) {
  if (!dom || !dom.name) {
    return `<div class="section-card domain-card"><div class="section-label">🌌 Linh Vực</div><div class="muted">Chưa khai mở Linh Vực</div></div>`;
  }
  const iconHtml = dom.iconTag ? stripDiscordTagsToHtml(dom.iconTag) + ' ' : '';
  const elIconHtml = dom.elementTag ? stripDiscordTagsToHtml(dom.elementTag) + ' ' : '';
  const subRows = [];
  if (dom.buffDesc) {
    subRows.push(`<div class="dom-sub dom-sub-buff"><div class="dom-key dom-buff">Buff Vực</div><div class="dom-sub-desc">${escapeHtml(dom.buffDesc)}</div></div>`);
  }
  if (dom.debuffDesc) {
    subRows.push(`<div class="dom-sub dom-sub-debuff"><div class="dom-key dom-debuff">Debuff Vực</div><div class="dom-sub-desc">${escapeHtml(dom.debuffDesc)}</div></div>`);
  }
  if (dom.daoApLabel) {
    subRows.push(`<div class="dom-sub dom-sub-daoap"><div class="dom-key dom-daoap">Đạo Áp</div><div class="dom-sub-desc">${escapeHtml(dom.daoApLabel)}</div></div>`);
  }
  if (dom.sense?.name) {
    const sIcon = dom.sense.iconTag ? stripDiscordTagsToHtml(dom.sense.iconTag) + ' ' : '';
    const sDesc = dom.sense.desc ? `<div class="dom-sub-desc">${escapeHtml(dom.sense.desc)}</div>` : '';
    subRows.push(`<div class="dom-sub dom-sub-sense"><div class="dom-key dom-sense">Thần Thức • ${sIcon}<strong>${escapeHtml(dom.sense.name)}</strong></div>${sDesc}</div>`);
  }
  if (dom.realm?.name) {
    const rIcon = dom.realm.iconTag ? stripDiscordTagsToHtml(dom.realm.iconTag) + ' ' : '';
    const rDesc = dom.realm.desc ? `<div class="dom-sub-desc">${escapeHtml(dom.realm.desc)}</div>` : '';
    subRows.push(`<div class="dom-sub dom-sub-realm"><div class="dom-key dom-realm">Thần Cảnh • ${rIcon}<strong>${escapeHtml(dom.realm.name)}</strong></div>${rDesc}</div>`);
  }
  return `<div class="section-card domain-card">
    <div class="section-label">🌌 Linh Vực &amp; Đạo Phối</div>
    <div class="dom-title">${iconHtml}<strong>${escapeHtml(dom.name)}</strong> <span class="dom-meta">(${elIconHtml}${escapeHtml(dom.element || '')}${dom.energyLabel ? ` • ${escapeHtml(dom.energyLabel)}` : ''})</span></div>
    ${subRows.length ? `<div class="dom-sub-list">${subRows.join('')}</div>` : ''}
  </div>`;
}

function renderUnitCardHtml(u, sideCls) {
  const petIcon = u.petIconTag ? stripDiscordTagsToHtml(u.petIconTag) + ' ' : '';
  const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');
  const roleTag = u.roleBadge ? `<span class="role-badge">${escapeHtml(u.roleBadge)}</span>` : '';
  const fatTag = Number(u.fatiguePct || 0) > 0 ? `<span class="fatigue-pill">Mệt -${Number(u.fatiguePct)}%</span>` : '';
  const petHaxHtml = u.petHax?.name
    ? `<div class="section-card hax-card"><div class="section-label">⚡ HAX Linh Thú</div><div class="hax-body"><div class="hax-title"><strong>${escapeHtml(u.petHax.name)}</strong></div>${u.petHax.desc ? `<div class="hax-desc">${escapeHtml(u.petHax.desc)}</div>` : ''}</div></div>`
    : '';
  const ultHtml = u.ultimate?.name
    ? `<div class="section-card" style="border-color:rgba(244,63,94,.45)"><div class="section-label" style="color:#fda4af">🔥 Skill Ultimate Chân Thần${u.ultimate.triggerCount > 0 ? ` (Đã kích ${u.ultimate.triggerCount} lần)` : ''}</div><div class="hax-body"><div class="hax-title"><strong>${escapeHtml(u.ultimate.name)}</strong></div>${u.ultimate.desc ? `<div class="hax-desc">${escapeHtml(u.ultimate.desc)}</div>` : ''}</div></div>`
    : '';
  const genesisHtml = u.genesisSkill?.name
    ? `<div class="section-card genesis-card"><div class="section-label" style="color:#fde047">🌌 Thần Kỹ Sáng Thế (Hồn Nguyên)</div><div class="hax-body"><div class="hax-title" style="color:#fef08a"><strong>${escapeHtml(u.genesisSkill.name)}</strong></div>${u.genesisSkill.desc ? `<div class="hax-desc">${escapeHtml(u.genesisSkill.desc)}</div>` : ''}</div></div>`
    : '';
  const phapTuongHtml = (() => {
    const pt = u.phapTuong;
    if (!pt) return '';
    if (!pt.active) {
      return `<div class="section-card phaptuong-card"><div class="section-label" style="color:#67e8f9">☯️ Pháp Tướng</div><div class="muted">Chưa thức tỉnh Pháp Tướng</div></div>`;
    }
    const ptIcon = pt.iconTag ? `${stripDiscordTagsToHtml(pt.iconTag)} ` : '';
    const ptCls = pt.isThaiSo ? 'phaptuong-card phaptuong-thaiso' : 'phaptuong-card';
    const ptLabel = pt.isThaiSo
      ? `☯️ Thái Sơ Pháp Tướng (Hợp Nhất 3/3) • ${Number(pt.powerPct || 300)}%`
      : `☯️ Pháp Tướng Thức Tỉnh • ${Number(pt.powerPct || 100)}%`;
    const branchesHtml = Array.isArray(pt.branches) && pt.branches.length
      ? `<div class="pt-branch-list">${pt.branches.map((br) => `<div class="pt-branch-item">• <strong>${escapeHtml(br.name)} (${escapeHtml(br.scaleLabel)}):</strong> ${escapeHtml(br.desc)}</div>`).join('')}</div>`
      : '';
    return `<div class="section-card ${ptCls}"><div class="section-label" style="color:${pt.isThaiSo ? '#fef08a' : '#67e8f9'}">${ptLabel}</div><div class="hax-body"><div class="hax-title" style="color:${pt.isThaiSo ? '#fef9c3' : '#bae6fd'}">${ptIcon}<strong>${escapeHtml(pt.title || 'Pháp Tướng')}</strong></div>${branchesHtml}</div></div>`;
  })();
  const domainHtml = u.showDomain !== false ? renderDomainCardHtml(u.domain) : '';
  return `<div class="unit-block ${sideCls}">
    <div class="unit-head">
      <div class="unit-player">${roleTag}<strong>${escapeHtml(u.playerName || 'Tu Sĩ')}</strong>${fatTag}</div>
      <div class="unit-pet">${petIcon}<strong>${escapeHtml(u.petName || 'Linh Thú')}</strong></div>
      ${u.metaLine ? `<div class="unit-meta">${escapeHtml(u.metaLine)}</div>` : ''}
    </div>
    <div class="stat-pills">
      <div class="stat-pill"><span>ATK</span><strong>${fmt(u.stats?.atk)}</strong></div>
      <div class="stat-pill"><span>DEF</span><strong>${fmt(u.stats?.def)}</strong></div>
      <div class="stat-pill"><span>SPD</span><strong>${fmt(u.stats?.spd)}</strong></div>
      <div class="stat-pill"><span>HP</span><strong>${fmt(u.stats?.hp)}</strong></div>
    </div>
    ${petHaxHtml}
    ${ultHtml}
    ${genesisHtml}
    ${phapTuongHtml}
    ${u.setBonus?.active ? `<div class="section-card" style="border-color:rgba(250,204,21,.45);color:#fde68a">✨ <strong>Buff SET:</strong> ${escapeHtml(u.setBonus.badgeText)}</div>` : ''}
    ${domainHtml}
    ${renderEquipmentRowsHtml(u.equipment)}
  </div>`;
}

function renderStructuredRosterHtml(roster) {
  if (!roster || (!Array.isArray(roster.leftUnits) && !Array.isArray(roster.rightUnits))) return '';
  const leftUnits = Array.isArray(roster.leftUnits) ? roster.leftUnits : [];
  const rightUnits = Array.isArray(roster.rightUnits) ? roster.rightUnits : [];
  const openingEvents = Array.isArray(roster.openingEvents) ? roster.openingEvents : [];

  const openingHtml = (roster.matchupNote || openingEvents.length)
    ? `<div class="roster-opening-box">
      ${roster.matchupNote ? `<div class="matchup-line">☯️ <strong>Tương khắc:</strong> <span>${escapeHtml(roster.matchupNote)}</span></div>` : ''}
      ${openingEvents.length ? `<div class="opening-title">⚡ Khai Trận HAX &amp; Đấu Linh Vực</div><div class="opening-list">${openingEvents.map((ev) => `<div class="opening-item">${stripDiscordTagsToHtml(ev)}</div>`).join('')}</div>` : ''}
    </div>`
    : '';

  return `<div class="roster-grid-2col">
    <div class="roster-col side-a">
      <div class="roster-side-head side-a">⚔️ ${escapeHtml(roster.leftTitle || 'Phe Công')}</div>
      ${leftUnits.map((u) => renderUnitCardHtml(u, 'side-a')).join('')}
    </div>
    <div class="roster-divider" aria-hidden="true"></div>
    <div class="roster-col side-b">
      <div class="roster-side-head side-b">🛡️ ${escapeHtml(roster.rightTitle || 'Phe Thủ')}</div>
      ${rightUnits.map((u) => renderUnitCardHtml(u, 'side-b')).join('')}
    </div>
  </div>${openingHtml}`;
}

const SAFE_KEY_RE = /[^a-z0-9_]/gi;

function sanitizeClassKey(val, fallback = 'attack') {
  const cleaned = String(val || '').replace(SAFE_KEY_RE, '').toLowerCase();
  return cleaned || fallback;
}

function convertStructuredEventToHtml(ev) {
  if (!ev || typeof ev !== 'object') return null;
  const phase = sanitizeClassKey(ev.phase, 'attack');
  const seqNum = Number.isFinite(Number(ev.seq)) ? Number(ev.seq) : 0;
  const turnNum = Number.isFinite(Number(ev.turn)) ? Number(ev.turn) : 0;
  const rawSteps = Array.isArray(ev.subSteps) ? ev.subSteps : [];
  const subSteps = rawSteps
    .filter((st) => st && st.text)
    .map((st) => ({
      kind: sanitizeClassKey(st.kind, 'pre_attack'),
      label: escapeHtml(st.label || 'Hiệu Ứng'),
      textHtml: stripDiscordTagsToHtml(st.text),
    }));
  return {
    seq: seqNum,
    turn: turnNum,
    phase,
    phaseLabel: escapeHtml(ev.phaseLabel || 'Diễn Biến'),
    actorHtml: ev.actor ? stripDiscordTagsToHtml(ev.actor) : '',
    targetHtml: ev.target ? stripDiscordTagsToHtml(ev.target) : '',
    headlineHtml: stripDiscordTagsToHtml(ev.headline || ''),
    hpTextHtml: ev.hpText ? stripDiscordTagsToHtml(ev.hpText) : '',
    ko: Boolean(ev.ko),
    subSteps,
  };
}

export function renderInteractiveBattleLogPage({
  battleId,
  title,
  subtitle = '',
  totalTurns = 1,
  createdAtMs = null,
  expiresAtMs = null,
  renderAllUrl,
  turnImageTemplate,
  snapshots = [],
  rosterHtmlLines = [],
  rosterStructured = null,
  winnerSummaryHtml = '',
  themeAccent = '#ec4899',
} = {}) {
  const formattedSnaps = (snapshots || []).map((s) => ({
    ...s,
    hpBars: Array.isArray(s.hpBars)
      ? s.hpBars.map((b) => ({
          ...b,
          side: b?.side === 'B' ? 'B' : 'A',
          label: escapeHtml(b?.label ?? ''),
        }))
      : [],
    turnOrder: Array.isArray(s.turnOrder) && s.turnOrder.length > 0
      ? s.turnOrder.map((u) => ({
          name: escapeHtml(u?.name ?? ''),
          petName: escapeHtml(u?.petName ?? ''),
          side: u?.side === 'B' ? 'B' : 'A',
          spd: Number.isFinite(Number(u?.spd)) ? Number(u.spd) : 0,
        }))
      : null,
    structuredEvents: Array.isArray(s.structuredEvents) && s.structuredEvents.length > 0
      ? s.structuredEvents.map(convertStructuredEventToHtml).filter(Boolean)
      : null,
    eventsHtml: (s.events || []).map((line) => stripDiscordTagsToHtml(line)),
  }));

  const nowMs = Date.now();
  const hasExpires = expiresAtMs !== null && expiresAtMs !== undefined && Number.isFinite(Number(expiresAtMs));
  const hasCreated = createdAtMs !== null && createdAtMs !== undefined && Number.isFinite(Number(createdAtMs));
  const totalDurationMs = hasExpires && hasCreated
    ? Math.max(0, Number(expiresAtMs) - Number(createdAtMs))
    : null;
  const remMs = hasExpires ? Math.max(0, Number(expiresAtMs) - nowMs) : (totalDurationMs ?? 6 * 3600 * 1000);
  const remHours = Math.floor(remMs / 3600000);
  const remMins = Math.floor((remMs % 3600000) / 60000);
  let durLabel = '';
  if (totalDurationMs && totalDurationMs > 0) {
    const durHours = Math.round(totalDurationMs / 3600000);
    durLabel = durHours >= 1
      ? ` (tối đa ${durHours} giờ)`
      : ` (tối đa ${Math.max(1, Math.round(totalDurationMs / 60000))} phút)`;
  }
  const ttlText = `Lưu trữ Web: còn ${remHours}g ${remMins}p${durLabel}`;

  const clientState = {
    battleId,
    totalTurns: Math.max(1, Number(totalTurns) || 1),
    renderAllUrl,
    turnImageTemplate,
    snapshots: formattedSnaps,
  };

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)} • #${escapeHtml(battleId)}</title>
  <style>
    :root { color-scheme: dark; --accent: ${escapeHtml(themeAccent)}; }
    * { box-sizing: border-box; }
    body {
      background: radial-gradient(circle at top, #23133d 0%, #0b0716 75%);
      color: #f3e8ff;
      font-family: 'Be Vietnam Pro', 'Segoe UI', system-ui, -apple-system, sans-serif;
      margin: 0;
      padding: 18px 12px 44px;
      line-height: 1.55;
    }
    .container {
      max-width: 1020px;
      margin: 0 auto;
      background: rgba(20, 14, 38, 0.94);
      border: 1px solid rgba(236, 72, 153, 0.38);
      border-radius: 18px;
      padding: 20px 22px;
      box-shadow: 0 18px 50px rgba(0, 0, 0, 0.72);
    }
    .header-bar {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      border-bottom: 1px solid rgba(236, 72, 153, 0.25);
      padding-bottom: 12px;
      margin-bottom: 14px;
    }
    h1 { font-size: 1.22rem; margin: 0; color: #f9a8d4; }
    .sub-txt { font-size: 0.85rem; color: #cbd5e1; margin-top: 4px; }
    .meta-badges { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .badge {
      background: rgba(236, 72, 153, 0.16);
      border: 1px solid rgba(244, 114, 182, 0.42);
      color: #fbcfe8;
      padding: 4px 11px;
      border-radius: 999px;
      font-size: 0.82rem;
      font-weight: 600;
    }
    .ttl-badge {
      background: rgba(56, 189, 248, 0.12);
      border-color: rgba(56, 189, 248, 0.35);
      color: #bae6fd;
    }
    .render-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      background: rgba(15, 23, 42, 0.75);
      border: 1px solid rgba(148, 163, 184, 0.25);
      border-radius: 12px;
      padding: 8px 14px;
      margin-bottom: 14px;
      font-size: 0.88rem;
    }
    .stage-wrap {
      position: relative;
      text-align: center;
      background: #090512;
      border-radius: 14px;
      border: 1px solid rgba(251, 191, 36, 0.32);
      overflow: hidden;
      min-height: 260px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .stage-wrap img {
      display: block;
      width: 100%;
      height: auto;
      max-height: 600px;
      object-fit: contain;
    }
    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 8px;
      margin: 14px 0 10px;
    }
    .btn {
      background: rgba(51, 65, 85, 0.72);
      border: 1px solid rgba(148, 163, 184, 0.35);
      color: #f8fafc;
      padding: 8px 13px;
      border-radius: 10px;
      font-size: 0.88rem;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s ease;
      font-family: inherit;
    }
    .btn:hover:not(:disabled) {
      background: rgba(236, 72, 153, 0.32);
      border-color: rgba(244, 114, 182, 0.65);
    }
    .btn:disabled { opacity: 0.4; cursor: not-allowed; }
    .btn-primary {
      background: linear-gradient(135deg, #db2777, #9333ea);
      border-color: rgba(244, 114, 182, 0.7);
    }
    select.turn-select {
      background: #1e1535;
      color: #f8fafc;
      border: 1px solid rgba(236, 72, 153, 0.45);
      border-radius: 10px;
      padding: 8px 12px;
      font-size: 0.88rem;
      font-weight: 600;
      font-family: inherit;
    }
    .turn-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      justify-content: center;
      margin-bottom: 14px;
    }
    .pill {
      background: rgba(30, 41, 59, 0.75);
      border: 1px solid rgba(148, 163, 184, 0.25);
      color: #cbd5e1;
      border-radius: 8px;
      padding: 4px 9px;
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
    }
    .pill.active {
      background: rgba(236, 72, 153, 0.34);
      border-color: #f472b6;
      color: #ffffff;
    }
    .hp-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 10px;
      margin-bottom: 14px;
    }
    .hp-card {
      background: rgba(15, 11, 28, 0.85);
      border: 1px solid rgba(148, 163, 184, 0.22);
      border-radius: 12px;
      padding: 10px 12px;
    }
    .hp-card.side-a { border-left: 3px solid #ec4899; }
    .hp-card.side-b { border-left: 3px solid #38bdf8; }
    .hp-top {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
      margin-bottom: 6px;
      font-size: 0.88rem;
    }
    .hp-name { font-weight: 700; color: #f8fafc; }
    .hp-delta { font-size: 0.8rem; font-weight: 700; }
    .hp-delta.dmg { color: #fda4af; }
    .hp-delta.heal { color: #6ee7b7; }
    .hp-delta.zero { color: #94a3b8; }
    .bar-track {
      width: 100%;
      height: 12px;
      background: rgba(30, 41, 59, 0.9);
      border-radius: 999px;
      overflow: hidden;
      margin-bottom: 5px;
    }
    .bar-fill {
      height: 100%;
      background: linear-gradient(90deg, #ec4899, #f472b6);
      border-radius: 999px;
      transition: width 0.22s ease;
    }
    .hp-card.side-b .bar-fill {
      background: linear-gradient(90deg, #0284c7, #38bdf8);
    }
    .hp-nums { font-size: 0.78rem; color: #cbd5e1; display: flex; justify-content: space-between; }
    .turn-log-panel {
      background: rgba(14, 10, 26, 0.88);
      border: 1px solid rgba(236, 72, 153, 0.35);
      border-radius: 14px;
      padding: 14px 16px;
      margin-bottom: 14px;
    }
    .turn-log-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 8px;
      padding-bottom: 6px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.18);
      font-weight: 700;
      color: #fde047;
    }
    .log-item {
      padding: 6px 10px;
      margin: 5px 0;
      background: rgba(255, 255, 255, 0.03);
      border-left: 3px solid #ec4899;
      border-radius: 6px;
      font-size: 0.92rem;
      word-break: break-word;
    }
    .turn-order-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      margin-bottom: 10px;
      padding: 7px 10px;
      background: rgba(15, 23, 42, 0.62);
      border: 1px solid rgba(148, 163, 184, 0.2);
      border-radius: 10px;
      font-size: 0.8rem;
    }
    .turn-order-title {
      font-weight: 700;
      color: #cbd5e1;
      margin-right: 4px;
    }
    .turn-order-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 999px;
      font-weight: 600;
      background: rgba(236, 72, 153, 0.14);
      border: 1px solid rgba(236, 72, 153, 0.35);
      color: #fbcfe8;
    }
    .turn-order-chip.side-b {
      background: rgba(56, 189, 248, 0.14);
      border-color: rgba(56, 189, 248, 0.35);
      color: #bae6fd;
    }
    .turn-order-spd {
      font-size: 0.72rem;
      color: #fde68a;
    }
    .chrono-toolbar {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 10px;
    }
    .chrono-filters {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .chrono-filter-pill {
      background: rgba(30, 41, 59, 0.78);
      border: 1px solid rgba(148, 163, 184, 0.28);
      color: #cbd5e1;
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 0.77rem;
      font-weight: 600;
      cursor: pointer;
      font-family: inherit;
    }
    .chrono-filter-pill.active {
      background: rgba(236, 72, 153, 0.28);
      border-color: #f472b6;
      color: #ffffff;
    }
    .chrono-toggle-btn {
      background: rgba(30, 41, 59, 0.72);
      border: 1px solid rgba(148, 163, 184, 0.3);
      color: #e2e8f0;
      border-radius: 8px;
      padding: 4px 10px;
      font-size: 0.77rem;
      font-weight: 600;
      cursor: pointer;
      font-family: inherit;
    }
    .chrono-timeline {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .chrono-step {
      position: relative;
      padding: 9px 12px;
      background: rgba(255, 255, 255, 0.032);
      border: 1px solid rgba(148, 163, 184, 0.16);
      border-left: 4px solid #f472b6;
      border-radius: 10px;
      word-break: break-word;
    }
    .chrono-step.phase-opening { border-left-color: #a855f7; }
    .chrono-step.phase-domain { border-left-color: #818cf8; }
    .chrono-step.phase-turn_start { border-left-color: #2dd4bf; }
    .chrono-step.phase-attack { border-left-color: #f472b6; }
    .chrono-step.phase-counter { border-left-color: #fb923c; }
    .chrono-step.phase-extra_strike { border-left-color: #facc15; }
    .chrono-step.phase-ultimate { border-left-color: #f43f5e; background: rgba(244, 63, 94, 0.06); }
    .chrono-step.phase-aoe { border-left-color: #e879f9; }
    .chrono-step.phase-turn_end { border-left-color: #38bdf8; }
    .chrono-step.phase-lethal { border-left-color: #34d399; background: rgba(16, 185, 129, 0.06); }
    .chrono-step-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .chrono-step-main {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 7px;
      min-width: 0;
      flex: 1 1 280px;
    }
    .chrono-seq {
      font-size: 0.74rem;
      font-weight: 800;
      color: #94a3b8;
      font-variant-numeric: tabular-nums;
    }
    .chrono-phase-badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 800;
      letter-spacing: 0.02em;
      background: rgba(244, 114, 182, 0.18);
      border: 1px solid rgba(244, 114, 182, 0.42);
      color: #fbcfe8;
      white-space: nowrap;
    }
    .chrono-phase-badge.badge-opening { background: rgba(168, 85, 247, 0.2); border-color: rgba(168, 85, 247, 0.48); color: #e9d5ff; }
    .chrono-phase-badge.badge-domain { background: rgba(129, 140, 248, 0.2); border-color: rgba(129, 140, 248, 0.48); color: #c7d2fe; }
    .chrono-phase-badge.badge-turn_start { background: rgba(45, 212, 191, 0.18); border-color: rgba(45, 212, 191, 0.44); color: #99f6e4; }
    .chrono-phase-badge.badge-attack { background: rgba(244, 114, 182, 0.2); border-color: rgba(244, 114, 182, 0.45); color: #fbcfe8; }
    .chrono-phase-badge.badge-counter { background: rgba(251, 146, 60, 0.2); border-color: rgba(251, 146, 60, 0.48); color: #fed7aa; }
    .chrono-phase-badge.badge-extra_strike { background: rgba(250, 204, 21, 0.18); border-color: rgba(250, 204, 21, 0.45); color: #fef08a; }
    .chrono-phase-badge.badge-ultimate { background: rgba(244, 63, 94, 0.24); border-color: rgba(244, 63, 94, 0.52); color: #fecdd3; }
    .chrono-phase-badge.badge-aoe { background: rgba(232, 121, 249, 0.2); border-color: rgba(232, 121, 249, 0.46); color: #f5d0fe; }
    .chrono-phase-badge.badge-turn_end { background: rgba(56, 189, 248, 0.2); border-color: rgba(56, 189, 248, 0.45); color: #bae6fd; }
    .chrono-phase-badge.badge-lethal { background: rgba(52, 211, 153, 0.22); border-color: rgba(52, 211, 153, 0.5); color: #a7f3d0; }
    .chrono-headline {
      font-size: 0.91rem;
      color: #f8fafc;
    }
    .chrono-ko-badge {
      background: rgba(239, 68, 68, 0.24);
      border: 1px solid rgba(248, 113, 113, 0.55);
      color: #fecaca;
      border-radius: 6px;
      padding: 1px 6px;
      font-size: 0.71rem;
      font-weight: 800;
    }
    .chrono-hp-pill {
      font-size: 0.75rem;
      color: #cbd5e1;
      background: rgba(15, 23, 42, 0.72);
      border: 1px solid rgba(148, 163, 184, 0.24);
      border-radius: 999px;
      padding: 2px 9px;
      white-space: nowrap;
    }
    .chrono-substeps {
      margin: 7px 0 0 0;
      padding: 6px 0 0 18px;
      border-top: 1px dashed rgba(148, 163, 184, 0.2);
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 0.83rem;
      color: #e2e8f0;
    }
    .chrono-substep {
      line-height: 1.45;
    }
    .substep-tag {
      display: inline-block;
      font-size: 0.71rem;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 5px;
      margin-right: 6px;
      background: rgba(148, 163, 184, 0.16);
      color: #cbd5e1;
    }
    .substep-pre_attack .substep-tag { background: rgba(168, 85, 247, 0.2); color: #e9d5ff; }
    .substep-on_hit .substep-tag { background: rgba(245, 158, 11, 0.2); color: #fde68a; }
    .substep-defense .substep-tag { background: rgba(59, 130, 246, 0.2); color: #bfdbfe; }
    .substep-shield .substep-tag { background: rgba(56, 189, 248, 0.2); color: #bae6fd; }
    .substep-sustain .substep-tag { background: rgba(16, 185, 129, 0.2); color: #a7f3d0; }
    .substep-reflect .substep-tag { background: rgba(251, 146, 60, 0.22); color: #fed7aa; }
    .substep-post_damage .substep-tag { background: rgba(232, 121, 249, 0.2); color: #f5d0fe; }
    .substep-lethal .substep-tag { background: rgba(52, 211, 153, 0.24); color: #a7f3d0; }
    .chrono-empty {
      padding: 10px 12px;
      color: #94a3b8;
      font-size: 0.85rem;
      font-style: italic;
    }
    .winner-box {
      background: rgba(16, 185, 129, 0.12);
      border: 1px solid rgba(16, 185, 129, 0.38);
      border-radius: 12px;
      padding: 10px 14px;
      margin-bottom: 12px;
      font-size: 0.92rem;
    }
    details.roster-details {
      background: rgba(15, 23, 42, 0.58);
      border: 1px solid rgba(148, 163, 184, 0.24);
      border-radius: 14px;
      padding: 12px 16px;
      font-size: 0.87rem;
    }
    details.roster-details summary { cursor: pointer; font-weight: 700; color: #f1f5f9; padding: 2px 0; }
    .roster-grid-2col {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 1px minmax(0, 1fr);
      gap: 18px;
      margin-top: 14px;
      align-items: start;
    }
    .roster-divider {
      background: linear-gradient(180deg, rgba(236, 72, 153, 0.5), rgba(148, 163, 184, 0.25), rgba(56, 189, 248, 0.5));
      align-self: stretch;
      min-height: 100%;
    }
    .roster-side-head {
      font-size: 0.96rem;
      font-weight: 800;
      padding-bottom: 8px;
      margin-bottom: 12px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.2);
    }
    .roster-side-head.side-a { color: #f9a8d4; border-bottom-color: rgba(236, 72, 153, 0.4); }
    .roster-side-head.side-b { color: #7dd3fc; border-bottom-color: rgba(56, 189, 248, 0.4); }
    .unit-block { margin-bottom: 16px; }
    .unit-block:last-child { margin-bottom: 0; }
    .unit-head { margin-bottom: 10px; }
    .unit-player { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 0.94rem; color: #f8fafc; margin-bottom: 3px; }
    .unit-pet { font-size: 0.95rem; color: #fde68a; margin-bottom: 2px; }
    .unit-meta { font-size: 0.8rem; color: #94a3b8; }
    .role-badge {
      background: rgba(251, 191, 36, 0.16);
      border: 1px solid rgba(251, 191, 36, 0.42);
      color: #fde68a;
      font-size: 0.72rem;
      font-weight: 700;
      padding: 1px 7px;
      border-radius: 999px;
    }
    .fatigue-pill {
      background: rgba(244, 63, 94, 0.16);
      border: 1px solid rgba(244, 63, 94, 0.42);
      color: #fda4af;
      font-size: 0.72rem;
      font-weight: 700;
      padding: 1px 7px;
      border-radius: 999px;
    }
    .stat-pills {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 6px;
      margin-bottom: 10px;
    }
    .stat-pill {
      background: rgba(15, 11, 28, 0.88);
      border: 1px solid rgba(148, 163, 184, 0.2);
      border-radius: 8px;
      padding: 5px 6px;
      text-align: center;
    }
    .stat-pill span { display: block; font-size: 0.68rem; color: #94a3b8; font-weight: 700; letter-spacing: 0.03em; }
    .stat-pill strong { display: block; font-size: 0.84rem; color: #fde047; }
    .section-card {
      background: rgba(15, 11, 28, 0.76);
      border: 1px solid rgba(148, 163, 184, 0.2);
      border-radius: 10px;
      padding: 9px 11px;
      margin-top: 10px;
    }
    .section-card.domain-card { border-color: rgba(168, 85, 247, 0.36); }
    .section-card.hax-card { border-color: rgba(236, 72, 153, 0.3); }
    .section-card.genesis-card {
      background: linear-gradient(135deg, rgba(127, 29, 29, 0.38), rgba(120, 53, 15, 0.30) 55%, rgba(76, 5, 25, 0.42));
      border-color: rgba(251, 191, 36, 0.62);
      box-shadow: 0 0 12px rgba(245, 158, 11, 0.14);
    }
    .section-card.phaptuong-card {
      background: linear-gradient(135deg, rgba(14, 116, 144, 0.20), rgba(49, 46, 129, 0.24));
      border-color: rgba(103, 232, 249, 0.44);
    }
    .section-card.phaptuong-thaiso {
      background: linear-gradient(135deg, rgba(109, 40, 217, 0.36), rgba(190, 24, 93, 0.28) 45%, rgba(14, 116, 144, 0.34));
      border-color: rgba(254, 240, 138, 0.72);
      box-shadow: 0 0 14px rgba(103, 232, 249, 0.22);
    }
    .pt-branch-list { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }
    .pt-branch-item { font-size: 0.81rem; color: #e2e8f0; line-height: 1.46; }
    .equip-row.equip-sig-s1 {
      background: linear-gradient(135deg, rgba(153, 27, 27, 0.24), rgba(180, 83, 9, 0.18));
      border-color: rgba(251, 191, 36, 0.55);
    }
    .equip-row.equip-sig-s2 {
      background: linear-gradient(135deg, rgba(109, 40, 217, 0.26), rgba(190, 24, 93, 0.22) 55%, rgba(180, 83, 9, 0.18));
      border-color: rgba(244, 114, 182, 0.65);
    }
    .equip-row.equip-sig-s3 {
      background: linear-gradient(135deg, rgba(109, 40, 217, 0.32), rgba(190, 24, 93, 0.26) 40%, rgba(14, 116, 144, 0.26) 75%, rgba(202, 138, 4, 0.24));
      border-color: rgba(254, 249, 195, 0.78);
      box-shadow: 0 0 12px rgba(103, 232, 249, 0.22);
    }
    .sig-pill {
      font-size: 0.71rem;
      font-weight: 800;
      padding: 1px 7px;
      border-radius: 6px;
      border: 1px solid rgba(251, 191, 36, 0.65);
    }
    .sig-pill.sig-s1 { background: linear-gradient(135deg, rgba(153, 27, 27, 0.85), rgba(180, 83, 9, 0.80)); color: #fef3c7; border-color: rgba(253, 224, 71, 0.82); }
    .sig-pill.sig-s2 { background: linear-gradient(135deg, rgba(109, 40, 217, 0.86), rgba(190, 24, 93, 0.82)); color: #fef08a; border-color: rgba(244, 114, 182, 0.88); }
    .sig-pill.sig-s3 { background: linear-gradient(135deg, rgba(109, 40, 217, 0.90), rgba(190, 24, 93, 0.84) 40%, rgba(14, 116, 144, 0.84) 75%, rgba(202, 138, 4, 0.88)); color: #fef9c3; border-color: rgba(254, 249, 195, 0.94); }
    .equip-sig-ult { margin-top: 6px; padding-top: 6px; border-top: 1px dashed rgba(244, 114, 182, 0.42); }
    .equip-sig-gen { margin-top: 6px; padding-top: 6px; border-top: 1px dashed rgba(103, 232, 249, 0.45); }
    .sig-ult-tag { background: rgba(190, 24, 93, 0.26); border-color: rgba(244, 114, 182, 0.55); color: #fbcfe8; }
    .sig-gen-tag { background: rgba(14, 116, 144, 0.28); border-color: rgba(254, 240, 138, 0.62); color: #fef08a; }
    .section-label {
      font-size: 0.74rem;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #cbd5e1;
      margin-bottom: 5px;
    }
    .hax-body { font-size: 0.85rem; color: #f8fafc; line-height: 1.5; }
    .hax-title { color: #fde68a; margin-bottom: 3px; }
    .hax-desc { color: #cbd5e1; font-size: 0.82rem; line-height: 1.5; }
    .sub-desc { color: #cbd5e1; font-weight: 400; }
    .dom-title { font-size: 0.88rem; color: #f8fafc; line-height: 1.45; }
    .dom-meta { color: #c4b5fd; font-size: 0.8rem; }
    .dom-sub-list { display: flex; flex-direction: column; gap: 7px; margin-top: 9px; padding-top: 8px; border-top: 1px dashed rgba(148, 163, 184, 0.22); }
    .dom-sub {
      font-size: 0.82rem;
      color: #e2e8f0;
      line-height: 1.48;
      background: rgba(255, 255, 255, 0.035);
      border-left: 3px solid rgba(148, 163, 184, 0.45);
      border-radius: 7px;
      padding: 6px 9px;
    }
    .dom-sub-buff { border-left-color: #34d399; }
    .dom-sub-debuff { border-left-color: #fb7185; }
    .dom-sub-daoap { border-left-color: #fbbf24; }
    .dom-sub-sense { border-left-color: #60a5fa; }
    .dom-sub-realm { border-left-color: #c084fc; }
    .dom-sub-desc { color: #cbd5e1; margin-top: 2px; }
    .dom-key { font-weight: 700; font-size: 0.78rem; margin-bottom: 2px; }
    .dom-buff { color: #6ee7b7; }
    .dom-debuff { color: #fda4af; }
    .dom-daoap { color: #fbbf24; }
    .dom-sense { color: #93c5fd; }
    .dom-realm { color: #d8b4fe; }
    .equip-section-card { border-color: rgba(56, 189, 248, 0.28); }
    .equip-sec-label { color: #bae6fd; margin-bottom: 8px; }
    .equip-list { display: flex; flex-direction: column; gap: 8px; }
    .equip-row {
      background: rgba(255, 255, 255, 0.035);
      border: 1px solid rgba(148, 163, 184, 0.2);
      border-radius: 9px;
      padding: 8px 10px;
    }
    .equip-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 5px; }
    .equip-empty .equip-head { margin-bottom: 0; }
    .slot-pill {
      background: rgba(148, 163, 184, 0.16);
      color: #cbd5e1;
      font-size: 0.71rem;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 6px;
    }
    .slot-weapon { background: rgba(244, 63, 94, 0.18); color: #fda4af; border: 1px solid rgba(244, 63, 94, 0.35); }
    .slot-gem { background: rgba(56, 189, 248, 0.18); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.35); }
    .slot-soul { background: rgba(168, 85, 247, 0.18); color: #d8b4fe; border: 1px solid rgba(168, 85, 247, 0.35); }
    .equip-name { font-weight: 700; color: #f8fafc; font-size: 0.86rem; }
    .grade-pill {
      background: rgba(234, 179, 8, 0.16);
      border: 1px solid rgba(234, 179, 8, 0.35);
      color: #fde047;
      font-size: 0.71rem;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 6px;
    }
    .equip-hax {
      font-size: 0.82rem;
      color: #cbd5e1;
      line-height: 1.48;
      margin-top: 5px;
      padding-top: 5px;
      border-top: 1px dashed rgba(148, 163, 184, 0.2);
    }
    .equip-hax-title { margin-bottom: 2px; }
    .equip-hax-desc { color: #cbd5e1; }
    .hax-tag {
      display: inline-block;
      background: rgba(236, 72, 153, 0.15);
      border: 1px solid rgba(236, 72, 153, 0.35);
      color: #f9a8d4;
      font-weight: 700;
      font-size: 0.76rem;
      padding: 1px 6px;
      border-radius: 5px;
    }
    .muted { color: #94a3b8; font-style: italic; font-size: 0.82rem; }
    .roster-opening-box {
      margin-top: 16px;
      padding-top: 12px;
      border-top: 1px solid rgba(148, 163, 184, 0.24);
    }
    .matchup-line { margin-bottom: 10px; font-size: 0.88rem; color: #fde68a; }
    .opening-title { font-size: 0.84rem; font-weight: 800; color: #f9a8d4; margin-bottom: 6px; }
    .opening-list { display: flex; flex-direction: column; gap: 5px; }
    .opening-item {
      background: rgba(255, 255, 255, 0.03);
      border-left: 3px solid rgba(168, 85, 247, 0.6);
      border-radius: 6px;
      padding: 5px 9px;
      font-size: 0.83rem;
      color: #e2e8f0;
    }
    @media (max-width: 780px) {
      .roster-grid-2col { grid-template-columns: 1fr; gap: 14px; }
      .roster-divider { height: 1px; min-height: 1px; width: 100%; background: linear-gradient(90deg, rgba(236, 72, 153, 0.5), rgba(56, 189, 248, 0.5)); }
      .stat-pills { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    .d-emoji { width: 1.15em; height: 1.15em; vertical-align: -0.2em; object-fit: contain; }
    code { background: rgba(255,255,255,0.08); padding: 1px 5px; border-radius: 5px; color: #fde68a; }
    a { color: #93c5fd; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header-bar">
      <div>
        <h1>⚔️ ${escapeHtml(title)}</h1>
        ${subtitle ? `<div class="sub-txt">${escapeHtml(subtitle)}</div>` : ''}
      </div>
      <div class="meta-badges">
        <span class="badge">${Number(totalTurns)} Hiệp • #${escapeHtml(battleId)}</span>
        <span class="badge ttl-badge">⏳ ${escapeHtml(ttlText)}</span>
      </div>
    </div>

    <div class="render-bar">
      <span id="renderStatus">⏳ Đang kết xuất đầy đủ từng hiệp theo yêu cầu...</span>
      <button id="retryRenderBtn" class="btn" type="button" style="display:none;padding:4px 10px;font-size:0.8rem">🔄 Tải lại</button>
    </div>

    <div class="stage-wrap">
      <img id="turnCanvasImg" src="" alt="Khung hình hiệp đấu">
    </div>

    <div class="controls">
      <button id="btnFirst" class="btn" type="button">⏮ Đầu</button>
      <button id="btnPrev" class="btn" type="button">◀ Lượt Trước</button>
      <select id="turnSelect" class="turn-select"></select>
      <button id="btnPlay" class="btn btn-primary" type="button">▶ Tự Phát</button>
      <button id="btnNext" class="btn" type="button">Lượt Sau ▶</button>
      <button id="btnLast" class="btn" type="button">Cuối ⏭</button>
    </div>

    <div id="turnPills" class="turn-pills"></div>

    <div id="hpGrid" class="hp-grid"></div>

    <div class="turn-log-panel">
      <div class="turn-log-header">
        <span id="turnLogTitle">📜 Diễn Biến Hiệp</span>
        <span id="domainInfo" style="font-size:0.82rem;color:#fbcfe8"></span>
      </div>
      <div id="turnOrderBar" class="turn-order-bar" style="display:none"></div>
      <div id="chronoToolbar" class="chrono-toolbar" style="display:none">
        <div id="chronoFilters" class="chrono-filters">
          <button type="button" class="chrono-filter-pill active" data-phase="all">Tất cả</button>
          <button type="button" class="chrono-filter-pill" data-phase="domain">Linh Vực</button>
          <button type="button" class="chrono-filter-pill" data-phase="turn_start">Đầu Lượt</button>
          <button type="button" class="chrono-filter-pill" data-phase="attack">Công Kích</button>
          <button type="button" class="chrono-filter-pill" data-phase="ultimate">Tuyệt Kỹ</button>
          <button type="button" class="chrono-filter-pill" data-phase="turn_end">Cuối Hiệp</button>
        </div>
        <button id="toggleSubstepsBtn" type="button" class="chrono-toggle-btn">Thu gọn bước con</button>
      </div>
      <div id="turnLogEvents"></div>
    </div>

    ${winnerSummaryHtml ? `<div class="winner-box">${winnerSummaryHtml}</div>` : ''}

    ${(rosterStructured || rosterHtmlLines.length) ? `
    <details class="roster-details">
      <summary>📋 Xem chỉ số, Linh Vực &amp; Trang bị đầy đủ 2 phe</summary>
      ${rosterStructured ? renderStructuredRosterHtml(rosterStructured) : `<div style="margin-top:8px">${rosterHtmlLines.map((l) => `<div>${stripDiscordTagsToHtml(l)}</div>`).join('')}</div>`}
    </details>` : ''}
  </div>

  <script>
    const DATA = ${safeJsonForHtml(clientState)};
    const snapshots = Array.isArray(DATA.snapshots) ? DATA.snapshots : [];
    const maxIdx = Math.max(0, snapshots.length - 1);
    let currentIdx = 0;
    let playTimer = null;
    let activePhaseFilter = 'all';
    let substepsCollapsed = false;

    const imgEl = document.getElementById('turnCanvasImg');
    const selectEl = document.getElementById('turnSelect');
    const pillsEl = document.getElementById('turnPills');
    const hpGridEl = document.getElementById('hpGrid');
    const logTitleEl = document.getElementById('turnLogTitle');
    const logEventsEl = document.getElementById('turnLogEvents');
    const turnOrderBarEl = document.getElementById('turnOrderBar');
    const chronoToolbarEl = document.getElementById('chronoToolbar');
    const chronoFiltersEl = document.getElementById('chronoFilters');
    const toggleSubstepsBtn = document.getElementById('toggleSubstepsBtn');
    const domainInfoEl = document.getElementById('domainInfo');
    const statusEl = document.getElementById('renderStatus');
    const retryBtn = document.getElementById('retryRenderBtn');

    function safeKey(val, fallback) {
      const s = String(val || '').replace(/[^a-z0-9_]/gi, '').toLowerCase();
      return s || (fallback || 'attack');
    }

    function turnUrl(turnNum) {
      return String(DATA.turnImageTemplate || '').replace('{turn}', String(turnNum));
    }

    function fmtNum(n) {
      const num = Number(n);
      return Number.isFinite(num) ? num.toLocaleString('vi-VN') : '0';
    }

    function matchesPhaseFilter(evPhase, filter) {
      if (filter === 'all') return true;
      if (filter === 'attack') {
        return evPhase === 'attack' || evPhase === 'counter' || evPhase === 'extra_strike' || evPhase === 'aoe';
      }
      if (filter === 'turn_end') {
        return evPhase === 'turn_end' || evPhase === 'lethal';
      }
      return evPhase === filter;
    }

    function renderTurnOrder(snap) {
      const order = Array.isArray(snap.turnOrder) ? snap.turnOrder : [];
      if (!order.length) {
        turnOrderBarEl.style.display = 'none';
        turnOrderBarEl.innerHTML = '';
        return;
      }
      turnOrderBarEl.style.display = 'flex';
      turnOrderBarEl.innerHTML = '<span class="turn-order-title">Thứ tự ra đòn:</span>'
        + order.map((u, idx) => {
          const sideCls = u.side === 'B' ? 'side-b' : 'side-a';
          const label = u.name || u.petName || 'Đấu Thủ';
          return '<span class="turn-order-chip ' + sideCls + '">#' + (idx + 1) + ' ' + label
            + '<span class="turn-order-spd">(' + fmtNum(u.spd) + ' SPD)</span></span>';
        }).join('');
    }

    function renderChronoEvents(snap) {
      const structured = Array.isArray(snap.structuredEvents) && snap.structuredEvents.length > 0
        ? snap.structuredEvents
        : null;
      if (!structured) {
        chronoToolbarEl.style.display = 'none';
        const evs = Array.isArray(snap.eventsHtml) ? snap.eventsHtml : [];
        logEventsEl.innerHTML = evs.length
          ? evs.map((h) => '<div class="log-item">' + h + '</div>').join('')
          : '<div class="log-item" style="color:#94a3b8">Hiệp này không phát sinh diễn biến thêm.</div>';
        return;
      }

      chronoToolbarEl.style.display = 'flex';
      const filtered = structured.filter((ev) => matchesPhaseFilter(safeKey(ev.phase, 'attack'), activePhaseFilter));
      if (!filtered.length) {
        logEventsEl.innerHTML = '<div class="chrono-timeline"><div class="chrono-empty">Không có diễn biến thuộc pha này trong hiệp hiện tại.</div></div>';
        return;
      }

      const cardsHtml = filtered.map((ev) => {
        const pKey = safeKey(ev.phase, 'attack');
        const seqNum = Number.isFinite(Number(ev.seq)) ? Number(ev.seq) : 0;
        const koHtml = ev.ko ? '<span class="chrono-ko-badge">HẠ GỤC</span>' : '';
        const hpHtml = ev.hpTextHtml ? '<span class="chrono-hp-pill">' + ev.hpTextHtml + '</span>' : '';
        const steps = Array.isArray(ev.subSteps) ? ev.subSteps : [];
        let subHtml = '';
        if (!substepsCollapsed && steps.length > 0) {
          subHtml = '<ol class="chrono-substeps">' + steps.map((st) => {
            const kKey = safeKey(st.kind, 'pre_attack');
            return '<li class="chrono-substep substep-' + kKey + '">'
              + '<span class="substep-tag">' + (st.label || 'Hiệu Ứng') + '</span>'
              + '<span class="substep-text">' + (st.textHtml || '') + '</span>'
              + '</li>';
          }).join('') + '</ol>';
        }
        return '<div class="chrono-step phase-' + pKey + '">'
          + '<div class="chrono-step-head">'
          + '<div class="chrono-step-main">'
          + '<span class="chrono-seq">#' + seqNum + '</span>'
          + '<span class="chrono-phase-badge badge-' + pKey + '">' + (ev.phaseLabel || 'Diễn Biến') + '</span>'
          + '<span class="chrono-headline">' + (ev.headlineHtml || '') + '</span>'
          + koHtml
          + '</div>'
          + hpHtml
          + '</div>'
          + subHtml
          + '</div>';
      }).join('');

      logEventsEl.innerHTML = '<div class="chrono-timeline">' + cardsHtml + '</div>';
    }

    function buildTurnPicker() {
      selectEl.innerHTML = '';
      pillsEl.innerHTML = '';
      snapshots.forEach((s, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = s.turn === 0 ? 'Khai Trận (H0)' : ('Hiệp ' + s.turn + ' / ' + DATA.totalTurns + (s.isFinal ? ' • Kết Thúc' : ''));
        selectEl.appendChild(opt);

        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'pill';
        pill.textContent = s.turn === 0 ? 'H0' : ('H' + s.turn);
        pill.addEventListener('click', () => { stopAutoPlay(); renderTurnView(idx); });
        pillsEl.appendChild(pill);
      });
    }

    function renderHpCards(snap) {
      const bars = Array.isArray(snap.hpBars) ? snap.hpBars : [];
      hpGridEl.innerHTML = bars.map((b) => {
        const maxHp = Math.max(1, Number(b.maxHp || 1));
        const curHp = Math.max(0, Number(b.hp || 0));
        const prevHp = b.prevHp !== undefined ? Number(b.prevHp) : curHp;
        const diff = curHp - prevHp;
        const pct = Math.max(0, Math.min(100, Math.round((curHp / maxHp) * 100)));
        const deltaCls = diff < 0 ? 'dmg' : diff > 0 ? 'heal' : 'zero';
        const deltaTxt = diff < 0 ? (fmtNum(diff) + ' HP') : diff > 0 ? ('+' + fmtNum(diff) + ' HP') : 'Không đổi';
        const shTxt = Number(b.shield || 0) > 0 ? ('Khiên: ' + fmtNum(b.shield)) : '';
        return '<div class="hp-card ' + (b.side === 'B' ? 'side-b' : 'side-a') + '">'
          + '<div class="hp-top"><span class="hp-name">' + (b.side === 'B' ? '🛡️ ' : '⚔️ ') + b.label + '</span>'
          + '<span class="hp-delta ' + deltaCls + '">' + deltaTxt + '</span></div>'
          + '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%"></div></div>'
          + '<div class="hp-nums"><span>HP: ' + fmtNum(curHp) + ' / ' + fmtNum(maxHp) + ' (' + pct + '%)</span><span>' + shTxt + '</span></div>'
          + '</div>';
      }).join('');
    }

    function renderTurnView(idx) {
      if (!snapshots.length) return;
      currentIdx = Math.max(0, Math.min(maxIdx, idx));
      const snap = snapshots[currentIdx];

      imgEl.src = turnUrl(snap.turn);
      selectEl.value = String(currentIdx);
      Array.from(pillsEl.children).forEach((el, pIdx) => {
        el.classList.toggle('active', pIdx === currentIdx);
      });

      document.getElementById('btnFirst').disabled = currentIdx === 0;
      document.getElementById('btnPrev').disabled = currentIdx === 0;
      document.getElementById('btnNext').disabled = currentIdx === maxIdx;
      document.getElementById('btnLast').disabled = currentIdx === maxIdx;

      renderHpCards(snap);
      renderTurnOrder(snap);

      logTitleEl.textContent = snap.turn === 0
        ? '🚩 Khai Trận (Hiệp 0 — Trạng Thái Ban Đầu)'
        : ('⚔️ Diễn Biến Độc Lập Của Hiệp ' + snap.turn + ' / ' + DATA.totalTurns);
      domainInfoEl.textContent = snap.domainLabel || '';

      renderChronoEvents(snap);
    }

    if (chronoFiltersEl) {
      chronoFiltersEl.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('.chrono-filter-pill') : null;
        if (!btn) return;
        activePhaseFilter = btn.getAttribute('data-phase') || 'all';
        Array.from(chronoFiltersEl.querySelectorAll('.chrono-filter-pill')).forEach((el) => {
          el.classList.toggle('active', el === btn);
        });
        if (snapshots[currentIdx]) renderChronoEvents(snapshots[currentIdx]);
      });
    }
    if (toggleSubstepsBtn) {
      toggleSubstepsBtn.addEventListener('click', () => {
        substepsCollapsed = !substepsCollapsed;
        toggleSubstepsBtn.textContent = substepsCollapsed ? 'Mở rộng bước con' : 'Thu gọn bước con';
        if (snapshots[currentIdx]) renderChronoEvents(snapshots[currentIdx]);
      });
    }

    function stopAutoPlay() {
      if (playTimer) {
        clearInterval(playTimer);
        playTimer = null;
        document.getElementById('btnPlay').textContent = '▶ Tự Phát';
      }
    }

    document.getElementById('btnFirst').addEventListener('click', () => { stopAutoPlay(); renderTurnView(0); });
    document.getElementById('btnPrev').addEventListener('click', () => { stopAutoPlay(); renderTurnView(currentIdx - 1); });
    document.getElementById('btnNext').addEventListener('click', () => { stopAutoPlay(); renderTurnView(currentIdx + 1); });
    document.getElementById('btnLast').addEventListener('click', () => { stopAutoPlay(); renderTurnView(maxIdx); });
    selectEl.addEventListener('change', (e) => { stopAutoPlay(); renderTurnView(Number(e.target.value) || 0); });
    document.getElementById('btnPlay').addEventListener('click', () => {
      if (playTimer) { stopAutoPlay(); return; }
      if (currentIdx >= maxIdx) renderTurnView(0);
      document.getElementById('btnPlay').textContent = '⏸ Tạm Dừng';
      playTimer = setInterval(() => {
        if (currentIdx >= maxIdx) { stopAutoPlay(); return; }
        renderTurnView(currentIdx + 1);
      }, 1300);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { stopAutoPlay(); renderTurnView(currentIdx - 1); }
      else if (e.key === 'ArrowRight') { stopAutoPlay(); renderTurnView(currentIdx + 1); }
    });

    async function requestOnDemandRenderAll() {
      retryBtn.style.display = 'none';
      statusEl.textContent = '⏳ Người xem đã mở Web Logs — đang kết xuất toàn bộ ' + snapshots.length + ' khung hình từng hiệp...';
      try {
        const res = await fetch(DATA.renderAllUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
        const json = await res.json();
        if (res.ok && json.success) {
          statusEl.textContent = '✅ Đã kết xuất đầy đủ ' + (json.rendered_count || snapshots.length) + '/' + snapshots.length + ' khung hình! Hãy dùng nút bên dưới để tua từng hiệp.';
        } else {
          statusEl.textContent = '⚠️ Có khung hình chưa xong, ảnh sẽ tự render ngay khi bạn chọn hiệp.';
          retryBtn.style.display = 'inline-block';
        }
      } catch (err) {
        statusEl.textContent = '⚠️ Lỗi kết nối render toàn bộ, chuyển sang chế độ render trực tiếp theo từng lượt.';
        retryBtn.style.display = 'inline-block';
      }
    }
    retryBtn.addEventListener('click', requestOnDemandRenderAll);

    buildTurnPicker();
    renderTurnView(0);
    requestOnDemandRenderAll();
  </script>
</body>
</html>`;
}

/**
 * Render trang Web Soi Full HAX & Trang Bị trước trận (KHÔNG có kết quả/lịch sử hiệp đấu).
 * Dùng cho /bet (phiên đang mở cược) và /dungeon (Tầng 12 Boss).
 */
export function renderPreBattleLoadoutPage({
  title = 'Soi Trang Bị & HAX Trước Trận',
  subtitle = '',
  badgeText = 'Chế Độ Soi HAX (Chưa Đánh)',
  statusBanner = 'Bảng soi trước thông số, Pet HAX, Pháp Bảo và Lãnh Địa. Kết quả trận đấu được bảo mật hoàn toàn!',
  previewImageUrl = '',
  rosterStructured = null,
  countdownSec = null,
  themeAccent = '#8b5cf6',
} = {}) {
  const hasCountdown = Number.isFinite(Number(countdownSec)) && Number(countdownSec) > 0;
  const initSec = hasCountdown ? Math.max(0, Math.floor(Number(countdownSec))) : 0;
  const rosterHtml = renderStructuredRosterHtml(rosterStructured);

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: dark; --accent: ${escapeHtml(themeAccent)}; }
    * { box-sizing: border-box; }
    body {
      background: radial-gradient(circle at top, #23133d 0%, #0b0716 75%);
      color: #f3e8ff;
      font-family: 'Be Vietnam Pro', 'Segoe UI', system-ui, -apple-system, sans-serif;
      margin: 0;
      padding: 18px 12px 44px;
      line-height: 1.55;
    }
    .container {
      max-width: 1020px;
      margin: 0 auto;
      background: rgba(20, 14, 38, 0.94);
      border: 1px solid rgba(139, 92, 246, 0.42);
      border-radius: 18px;
      padding: 20px 22px;
      box-shadow: 0 18px 50px rgba(0, 0, 0, 0.72);
    }
    .header-bar {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      border-bottom: 1px solid rgba(139, 92, 246, 0.28);
      padding-bottom: 12px;
      margin-bottom: 14px;
    }
    h1 { font-size: 1.22rem; margin: 0; color: #f9a8d4; }
    .sub-txt { font-size: 0.85rem; color: #cbd5e1; margin-top: 4px; }
    .meta-badges { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .badge {
      background: rgba(139, 92, 246, 0.18);
      border: 1px solid rgba(167, 139, 250, 0.45);
      color: #ede9fe;
      padding: 4px 11px;
      border-radius: 999px;
      font-size: 0.82rem;
      font-weight: 600;
    }
    .ttl-badge {
      background: rgba(56, 189, 248, 0.12);
      border-color: rgba(56, 189, 248, 0.35);
      color: #bae6fd;
    }
    .render-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: rgba(15, 23, 42, 0.78);
      border: 1px solid rgba(148, 163, 184, 0.25);
      border-radius: 12px;
      padding: 10px 14px;
      margin-bottom: 14px;
      font-size: 0.88rem;
      color: #e2e8f0;
    }
    .reload-btn {
      background: linear-gradient(135deg, #8b5cf6, #ec4899);
      color: #fff;
      border: none;
      border-radius: 8px;
      padding: 6px 12px;
      font-size: 0.82rem;
      font-weight: 700;
      cursor: pointer;
    }
    .stage-wrap {
      position: relative;
      text-align: center;
      background: #090512;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 14px;
      padding: 8px;
      margin-bottom: 14px;
    }
    .stage-wrap img {
      max-width: 100%;
      height: auto;
      border-radius: 10px;
      display: block;
      margin: 0 auto;
    }
    details.roster-details {
      background: rgba(15, 23, 42, 0.58);
      border: 1px solid rgba(148, 163, 184, 0.24);
      border-radius: 14px;
      padding: 12px 16px;
      font-size: 0.87rem;
    }
    details.roster-details summary { cursor: pointer; font-weight: 700; color: #f1f5f9; padding: 2px 0; }
    .roster-grid-2col {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 2px minmax(0, 1fr);
      gap: 16px;
      margin-top: 12px;
      align-items: start;
    }
    .roster-divider {
      width: 2px;
      min-height: 100%;
      background: linear-gradient(180deg, rgba(236, 72, 153, 0.55), rgba(56, 189, 248, 0.55));
      border-radius: 2px;
    }
    .roster-col {
      background: rgba(12, 9, 24, 0.7);
      border: 1px solid rgba(148, 163, 184, 0.2);
      border-radius: 12px;
      padding: 12px;
    }
    .roster-col.side-a { border-color: rgba(236, 72, 153, 0.35); }
    .roster-col.side-b { border-color: rgba(56, 189, 248, 0.35); }
    .roster-side-head { font-weight: 800; font-size: 0.96rem; margin-bottom: 10px; padding-bottom: 6px; border-bottom: 1px solid rgba(148, 163, 184, 0.2); }
    .roster-side-head.side-a { color: #f9a8d4; }
    .roster-side-head.side-b { color: #7dd3fc; }
    .unit-block { margin-bottom: 16px; }
    .unit-block:last-child { margin-bottom: 0; }
    .unit-head { margin-bottom: 10px; }
    .unit-player { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 0.94rem; color: #f8fafc; margin-bottom: 3px; }
    .unit-pet { font-size: 0.95rem; color: #fde68a; margin-bottom: 2px; }
    .unit-meta { font-size: 0.8rem; color: #94a3b8; }
    .role-badge {
      background: rgba(251, 191, 36, 0.16);
      border: 1px solid rgba(251, 191, 36, 0.42);
      color: #fde68a;
      font-size: 0.72rem;
      font-weight: 700;
      padding: 1px 7px;
      border-radius: 999px;
    }
    .fatigue-pill {
      background: rgba(244, 63, 94, 0.16);
      border: 1px solid rgba(244, 63, 94, 0.42);
      color: #fda4af;
      font-size: 0.72rem;
      font-weight: 700;
      padding: 1px 7px;
      border-radius: 999px;
    }
    .stat-pills { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; margin-bottom: 10px; }
    .stat-pill {
      background: rgba(15, 11, 28, 0.88);
      border: 1px solid rgba(148, 163, 184, 0.2);
      border-radius: 8px;
      padding: 5px 6px;
      text-align: center;
    }
    .stat-pill span { display: block; font-size: 0.68rem; color: #94a3b8; font-weight: 700; letter-spacing: 0.03em; }
    .stat-pill strong { display: block; font-size: 0.84rem; color: #fde047; }
    .section-card {
      background: rgba(15, 11, 28, 0.76);
      border: 1px solid rgba(148, 163, 184, 0.2);
      border-radius: 10px;
      padding: 9px 11px;
      margin-top: 10px;
    }
    .section-card.domain-card { border-color: rgba(168, 85, 247, 0.36); }
    .section-card.hax-card { border-color: rgba(236, 72, 153, 0.3); }
    .section-card.genesis-card {
      background: linear-gradient(135deg, rgba(127, 29, 29, 0.38), rgba(120, 53, 15, 0.30) 55%, rgba(76, 5, 25, 0.42));
      border-color: rgba(251, 191, 36, 0.62);
      box-shadow: 0 0 12px rgba(245, 158, 11, 0.14);
    }
    .section-card.phaptuong-card {
      background: linear-gradient(135deg, rgba(14, 116, 144, 0.20), rgba(49, 46, 129, 0.24));
      border-color: rgba(103, 232, 249, 0.44);
    }
    .section-card.phaptuong-thaiso {
      background: linear-gradient(135deg, rgba(109, 40, 217, 0.36), rgba(190, 24, 93, 0.28) 45%, rgba(14, 116, 144, 0.34));
      border-color: rgba(254, 240, 138, 0.72);
      box-shadow: 0 0 14px rgba(103, 232, 249, 0.22);
    }
    .pt-branch-list { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }
    .pt-branch-item { font-size: 0.81rem; color: #e2e8f0; line-height: 1.46; }
    .equip-row.equip-sig-s1 {
      background: linear-gradient(135deg, rgba(153, 27, 27, 0.24), rgba(180, 83, 9, 0.18));
      border-color: rgba(251, 191, 36, 0.55);
    }
    .equip-row.equip-sig-s2 {
      background: linear-gradient(135deg, rgba(109, 40, 217, 0.26), rgba(190, 24, 93, 0.22) 55%, rgba(180, 83, 9, 0.18));
      border-color: rgba(244, 114, 182, 0.65);
    }
    .equip-row.equip-sig-s3 {
      background: linear-gradient(135deg, rgba(109, 40, 217, 0.32), rgba(190, 24, 93, 0.26) 40%, rgba(14, 116, 144, 0.26) 75%, rgba(202, 138, 4, 0.24));
      border-color: rgba(254, 249, 195, 0.78);
      box-shadow: 0 0 12px rgba(103, 232, 249, 0.22);
    }
    .sig-pill {
      font-size: 0.71rem;
      font-weight: 800;
      padding: 1px 7px;
      border-radius: 6px;
      border: 1px solid rgba(251, 191, 36, 0.65);
    }
    .sig-pill.sig-s1 { background: linear-gradient(135deg, rgba(153, 27, 27, 0.85), rgba(180, 83, 9, 0.80)); color: #fef3c7; border-color: rgba(253, 224, 71, 0.82); }
    .sig-pill.sig-s2 { background: linear-gradient(135deg, rgba(109, 40, 217, 0.86), rgba(190, 24, 93, 0.82)); color: #fef08a; border-color: rgba(244, 114, 182, 0.88); }
    .sig-pill.sig-s3 { background: linear-gradient(135deg, rgba(109, 40, 217, 0.90), rgba(190, 24, 93, 0.84) 40%, rgba(14, 116, 144, 0.84) 75%, rgba(202, 138, 4, 0.88)); color: #fef9c3; border-color: rgba(254, 249, 195, 0.94); }
    .equip-sig-ult { margin-top: 6px; padding-top: 6px; border-top: 1px dashed rgba(244, 114, 182, 0.42); }
    .equip-sig-gen { margin-top: 6px; padding-top: 6px; border-top: 1px dashed rgba(103, 232, 249, 0.45); }
    .sig-ult-tag { background: rgba(190, 24, 93, 0.26); border-color: rgba(244, 114, 182, 0.55); color: #fbcfe8; }
    .sig-gen-tag { background: rgba(14, 116, 144, 0.28); border-color: rgba(254, 240, 138, 0.62); color: #fef08a; }
    .section-label { font-size: 0.74rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em; color: #cbd5e1; margin-bottom: 5px; }
    .hax-body { font-size: 0.85rem; color: #f8fafc; line-height: 1.5; }
    .hax-title { color: #fde68a; margin-bottom: 3px; }
    .hax-desc { color: #cbd5e1; font-size: 0.82rem; line-height: 1.5; }
    .sub-desc { color: #cbd5e1; font-weight: 400; }
    .dom-title { font-size: 0.88rem; color: #f8fafc; line-height: 1.45; }
    .dom-meta { color: #c4b5fd; font-size: 0.8rem; }
    .dom-sub-list { display: flex; flex-direction: column; gap: 7px; margin-top: 9px; padding-top: 8px; border-top: 1px dashed rgba(148, 163, 184, 0.22); }
    .dom-sub {
      font-size: 0.82rem;
      color: #e2e8f0;
      line-height: 1.48;
      background: rgba(255, 255, 255, 0.035);
      border-left: 3px solid rgba(148, 163, 184, 0.45);
      border-radius: 7px;
      padding: 6px 9px;
    }
    .dom-sub-buff { border-left-color: #34d399; }
    .dom-sub-debuff { border-left-color: #fb7185; }
    .dom-sub-daoap { border-left-color: #fbbf24; }
    .dom-sub-sense { border-left-color: #60a5fa; }
    .dom-sub-realm { border-left-color: #c084fc; }
    .dom-sub-desc { color: #cbd5e1; margin-top: 2px; }
    .dom-key { font-weight: 700; font-size: 0.78rem; margin-bottom: 2px; }
    .dom-buff { color: #6ee7b7; }
    .dom-debuff { color: #fda4af; }
    .dom-daoap { color: #fbbf24; }
    .dom-sense { color: #93c5fd; }
    .dom-realm { color: #d8b4fe; }
    .equip-section-card { border-color: rgba(56, 189, 248, 0.28); }
    .equip-sec-label { color: #bae6fd; margin-bottom: 8px; }
    .equip-list { display: flex; flex-direction: column; gap: 8px; }
    .equip-row {
      background: rgba(255, 255, 255, 0.035);
      border: 1px solid rgba(148, 163, 184, 0.2);
      border-radius: 9px;
      padding: 8px 10px;
    }
    .equip-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 5px; }
    .equip-empty .equip-head { margin-bottom: 0; }
    .slot-pill {
      background: rgba(148, 163, 184, 0.16);
      color: #cbd5e1;
      font-size: 0.71rem;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 6px;
    }
    .slot-weapon { background: rgba(244, 63, 94, 0.18); color: #fda4af; border: 1px solid rgba(244, 63, 94, 0.35); }
    .slot-gem { background: rgba(56, 189, 248, 0.18); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.35); }
    .slot-soul { background: rgba(168, 85, 247, 0.18); color: #d8b4fe; border: 1px solid rgba(168, 85, 247, 0.35); }
    .equip-name { font-weight: 700; color: #f8fafc; font-size: 0.86rem; }
    .grade-pill {
      background: rgba(234, 179, 8, 0.16);
      border: 1px solid rgba(234, 179, 8, 0.35);
      color: #fde047;
      font-size: 0.71rem;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 6px;
    }
    .equip-hax {
      font-size: 0.82rem;
      color: #cbd5e1;
      line-height: 1.48;
      margin-top: 5px;
      padding-top: 5px;
      border-top: 1px dashed rgba(148, 163, 184, 0.2);
    }
    .equip-hax-title { margin-bottom: 2px; }
    .equip-hax-desc { color: #cbd5e1; }
    .hax-tag {
      display: inline-block;
      background: rgba(236, 72, 153, 0.15);
      border: 1px solid rgba(236, 72, 153, 0.35);
      color: #f9a8d4;
      font-weight: 700;
      font-size: 0.76rem;
      padding: 1px 6px;
      border-radius: 5px;
    }
    .muted { color: #94a3b8; font-style: italic; font-size: 0.82rem; }
    .roster-opening-box { margin-top: 14px; padding-top: 12px; border-top: 1px solid rgba(148, 163, 184, 0.24); }
    .matchup-line { margin-bottom: 10px; font-size: 0.88rem; color: #fde68a; }
    .opening-title { font-size: 0.84rem; font-weight: 800; color: #f9a8d4; margin-bottom: 6px; }
    .opening-list { display: flex; flex-direction: column; gap: 5px; }
    .opening-item { background: rgba(255, 255, 255, 0.03); border-left: 3px solid rgba(168, 85, 247, 0.6); border-radius: 6px; padding: 5px 9px; font-size: 0.83rem; color: #e2e8f0; }
    @media (max-width: 780px) {
      .roster-grid-2col { grid-template-columns: 1fr; gap: 14px; }
      .roster-divider { height: 1px; min-height: 1px; width: 100%; background: linear-gradient(90deg, rgba(236, 72, 153, 0.5), rgba(56, 189, 248, 0.5)); }
      .stat-pills { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    .d-emoji { width: 1.15em; height: 1.15em; vertical-align: -0.2em; object-fit: contain; }
    code { background: rgba(255,255,255,0.08); padding: 1px 5px; border-radius: 5px; color: #fde68a; }
    a { color: #93c5fd; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header-bar">
      <div>
        <h1>🔍 ${escapeHtml(title)}</h1>
        ${subtitle ? `<div class="sub-txt">${escapeHtml(subtitle)}</div>` : ''}
      </div>
      <div class="meta-badges">
        <span class="badge">${escapeHtml(badgeText)}</span>
        ${hasCountdown ? `<span class="badge ttl-badge" id="bet-countdown">Mở kết quả sau: ${initSec}s</span>` : ''}
      </div>
    </div>

    <div class="render-bar">
      <span>🛡️ ${escapeHtml(statusBanner)}</span>
      <button type="button" class="reload-btn" onclick="location.reload()">↻ Tải Lại</button>
    </div>

    ${previewImageUrl ? `<div class="stage-wrap"><img src="${escapeHtml(previewImageUrl)}" alt="Preview Loadout"></div>` : ''}

    <details class="roster-details" open>
      <summary>📋 Bảng Soi Full Chỉ Số, Pet HAX, Pháp Bảo &amp; Lãnh Địa</summary>
      ${rosterHtml || '<div class="sub-txt" style="margin-top:8px;">Chưa có dữ liệu đội hình.</div>'}
    </details>
  </div>
  ${hasCountdown ? `<script>
    (function () {
      let rem = ${initSec};
      const el = document.getElementById('bet-countdown');
      if (!el) return;
      const timer = setInterval(function () {
        rem = Math.max(0, rem - 1);
        if (rem <= 0) {
          clearInterval(timer);
          el.textContent = 'Đã đóng sổ! Bấm Tải Lại để xem kết quả';
        } else {
          el.textContent = 'Mở kết quả sau: ' + rem + 's';
        }
      }, 1000);
    })();
  </script>` : ''}
</body>
</html>`;
}
