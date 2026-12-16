/**
 * sumi-realm/src/panels/sandboxHarness.js
 * Isolated Multi-Agent Sandbox Controls (ONLY mounts when `?sandbox=1` or `window.__SUMI_REALM_SANDBOX__ === true`):
 * - Per-tab `X-Sandbox-Agent` session isolation (zero cookie collision across 3-6 tabs).
 * - Dual Time-Warp Bar: Per-Agent Action Fast-Forward + Shared World Clock/Season/Stage Fast-Forward.
 * - In-Game Diplomacy & War Board (« Bảng Truyền Âm Liên Thành »).
 * - Zero-Spoiler Blind Icon Survey Mode (`?blind_icons=1`, masks labels & opens unlabelled sprite audit sheets).
 */

import { BIOMES_DATA, RAW_ID_TO_CODEX_ID } from '../mapEngine.js?v=295';
import { CIVIC_FACILITIES } from './citadelPanel.js?v=295';
import { UNITS_DATA } from './marchPanel.js?v=295';
import { REFINED_GOODS_CATALOG } from './tradeDiplomacyPanel.js?v=295';
import { el, makeSpriteThumb, setChildren } from './panelDom.js?v=295';

const SANDBOX_AGENTS = Object.freeze([
  { id: 'ong_1', label: 'Ong 1 • Thương Gia' },
  { id: 'ong_2', label: 'Ong 2 • Bá Chủ' },
  { id: 'ong_3', label: 'Ong 3 • Mê Cung' },
  { id: 'ong_4', label: 'Ong 4 • Thần Thú' },
  { id: 'ong_5', label: 'Ong 5 • Hậu Cần' },
  { id: 'ong_6', label: 'Ong 6 • Khám Phá' },
]);

export function isSandboxModeEnabled() {
  if (typeof window === 'undefined') return false;
  if (window.__SUMI_REALM_SANDBOX__ === true) return true;
  try {
    const params = new URLSearchParams(window.location?.search || '');
    return params.get('sandbox') === '1';
  } catch {
    return false;
  }
}

export function isBlindIconsQueryEnabled() {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location?.search || '');
    return params.get('blind_icons') === '1';
  } catch {
    return false;
  }
}

export function resolveSandboxAgentId() {
  if (typeof window === 'undefined') return 'ong_1';
  try {
    const params = new URLSearchParams(window.location?.search || '');
    const fromQuery = String(params.get('sandbox_agent') || '').trim();
    if (fromQuery) {
      try { window.sessionStorage?.setItem('sumi_sandbox_agent', fromQuery); } catch {}
      return fromQuery;
    }
    const fromStorage = String(window.sessionStorage?.getItem('sumi_sandbox_agent') || '').trim();
    if (fromStorage) return fromStorage;
  } catch {
    // Ignore storage restriction
  }
  return 'ong_1';
}

export function createSandboxFetchWrapper(baseFetch, agentId) {
  const fn = baseFetch || (typeof globalThis !== 'undefined' ? globalThis.fetch : null);
  if (typeof fn !== 'function') return fn;
  return (input, init = {}) => {
    const headers = new Headers(init?.headers || {});
    if (!headers.has('X-Sandbox-Agent')) {
      headers.set('X-Sandbox-Agent', String(agentId || 'ong_1'));
    }
    return fn(input, { ...init, headers });
  };
}

export function buildBlindIconSurveyGroups() {
  const biomeItems = BIOMES_DATA.map((b, idx) => ({
    code: `B${String(idx).padStart(2, '0')}`,
    codexId: b.codexId,
  }));
  const rawEntries = Object.entries(RAW_ID_TO_CODEX_ID).map(([, codexId], idx) => ({
    code: `R${String(idx + 1).padStart(2, '0')}`,
    codexId,
  }));
  const refinedSample = REFINED_GOODS_CATALOG.slice(0, 20).map((g, idx) => ({
    code: `G${String(idx + 1).padStart(2, '0')}`,
    codexId: g.codexId,
  }));
  const unitItems = [
    ...UNITS_DATA.map((u, idx) => ({ code: `U${String(idx + 1).padStart(2, '0')}`, codexId: u.codexId })),
    { code: 'U10', codexId: 'vg_unit_xe_tho' },
    { code: 'U11', codexId: 'vg_unit_linh_chu' },
  ];
  const buildingItems = [
    { code: 'C01', codexId: 'vg_bld_thanh_lv1' },
    { code: 'C02', codexId: 'vg_bld_thanh_lv4' },
    { code: 'C03', codexId: 'vg_bld_thanh_lv8' },
    { code: 'C04', codexId: 'vg_bld_thanh_thuong' },
    ...CIVIC_FACILITIES.map((f, idx) => ({
      code: `C${String(idx + 5).padStart(2, '0')}`,
      codexId: f.codexId,
    })),
  ];
  const worldFxItems = [
    { code: 'E01', codexId: 'vg_npc_son_tac' },
    { code: 'E02', codexId: 'vg_npc_hai_tac' },
    { code: 'E03', codexId: 'vg_npc_mao_hiem_gia' },
    { code: 'E04', codexId: 'vg_mob_thu_hoang' },
    { code: 'E05', codexId: 'vg_boss_ma_toc' },
    { code: 'E06', codexId: 'vg_mark_dai_anh_linh' },
    { code: 'E07', codexId: 'vg_mark_lac_duong' },
    { code: 'E08', codexId: 'vg_bld_me_cung_gate' },
    { code: 'E09', codexId: 'vg_bld_vong_hoi_sinh' },
  ];

  return [
    { id: 'biomes', title: 'Nhóm 1 • Địa Hình & Đế Đô (B00–B20)', items: biomeItems },
    { id: 'raw', title: 'Nhóm 2 • Tài Nguyên Thô (R01–R22)', items: rawEntries },
    { id: 'refined', title: 'Nhóm 3 • Đặc Sản Tinh Luyện Mẫu (G01–G20)', items: refinedSample },
    { id: 'units', title: 'Nhóm 4 • Binh Chủng & Vận Tải (U01–U11)', items: unitItems },
    { id: 'buildings', title: 'Nhóm 5 • Công Trình & Nông Trại Thành (C01–C19)', items: buildingItems },
    { id: 'entities', title: 'Nhóm 6 • Quái Vật, Mê Cung & Dấu Ấn (E01–E09)', items: worldFxItems },
  ];
}

export function mountSandboxHarness(opts = {}) {
  if (typeof document === 'undefined' || !isSandboxModeEnabled()) {
    return { destroy() {} };
  }

  const agentId = opts.agentId || resolveSandboxAgentId();
  const fetchImpl = opts.fetchImpl || createSandboxFetchWrapper(globalThis.fetch, agentId);
  const apiBase = String(opts.apiBase || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/+$/, '');
  const showToast = typeof opts.showToast === 'function' ? opts.showToast : () => {};
  const refreshLiveState = typeof opts.refreshLiveState === 'function' ? opts.refreshLiveState : async () => {};

  let blindMode = isBlindIconsQueryEnabled();
  let blindModalOpen = false;
  let boardOpen = false;
  let barCollapsed = false;
  let boardMessages = [];
  let busy = false;
  let destroyed = false;

  const root = el('div', { className: 'sandbox-harness-root', id: 'sandboxHarnessRoot' });
  const barEl = el('div', { className: 'sandbox-warp-bar hairline-ring elevation-ambient', role: 'region', ariaLabel: 'Thanh điều khiển Sandbox thử nghiệm' });
  const boardDrawerEl = el('div', { className: 'sandbox-board-drawer hairline-ring elevation-ambient', id: 'sandboxBoardDrawer', hidden: true });
  const blindModalEl = el('div', {
    className: 'modal-slot-backdrop blind-icon-backdrop',
    id: 'sandboxBlindIconModal',
    role: 'dialog',
    ariaModal: 'true',
    ariaLabel: 'Bảng Khảo Sát Nhận Diện Icon Mù',
    hidden: true,
  });

  // Render boardDrawer ABOVE barEl so opening Truyền Âm never shifts the bar upward
  root.appendChild(boardDrawerEl);
  root.appendChild(barEl);
  document.body.appendChild(root);
  document.body.appendChild(blindModalEl);
  document.body.classList?.add('has-sandbox-bar');

  const onBlindBackdropClick = (ev) => {
    if (ev.target === blindModalEl) {
      blindModalOpen = false;
      renderBlindModal();
    }
  };
  const onSandboxEsc = (ev) => {
    if (ev.key === 'Escape' && blindModalOpen) {
      blindModalOpen = false;
      renderBlindModal();
    }
  };
  blindModalEl.addEventListener('click', onBlindBackdropClick);
  document.addEventListener?.('keydown', onSandboxEsc);

  function syncBlindBodyClass() {
    document.body.classList?.toggle('is-blind-icon-audit', blindMode);
  }
  syncBlindBodyClass();

  async function callSandboxPost(path, body = {}) {
    if (busy) return null;
    busy = true;
    renderBar();
    try {
      const res = await fetchImpl(`${apiBase}${path}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        showToast(data.message || data.error || 'Lỗi thao tác Sandbox.', 'danger');
        return null;
      }
      if (data.message) showToast(data.message, 'jade');
      await refreshLiveState();
      return data;
    } catch (err) {
      showToast(err?.message || 'Không kết nối được máy chủ Sandbox.', 'danger');
      return null;
    } finally {
      busy = false;
      if (!destroyed) renderBar();
    }
  }

  async function loadBoard() {
    try {
      const res = await fetchImpl(`${apiBase}/api/realm/sandbox/board`, {
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (Array.isArray(data.messages)) {
        boardMessages = data.messages;
        renderBoard();
      }
    } catch {
      // Ignore transient poll errors
    }
  }

  function renderBlindModal() {
    blindModalEl.hidden = !blindModalOpen;
    if (!blindModalOpen) {
      blindModalEl.replaceChildren();
      return;
    }
    const groups = buildBlindIconSurveyGroups();
    const card = el(
      'div',
      { className: 'modal-card blind-icon-modal hairline-ring elevation-ambient' },
      el(
        'div',
        { className: 'modal-head' },
        el(
          'div',
          { className: 'modal-head-copy' },
          el('span', { className: 'eyebrow', text: 'ZERO-SPOILER ICON AUDIT • KHÔNG NHÃN CHỮ' }),
          el('h2', { className: 'modal-title', text: 'Bảng Khảo Sát Nhận Diện Icon Mù' }),
        ),
        el('button', {
          type: 'button',
          className: 'icon-btn modal-close-btn',
          ariaLabel: 'Đóng bảng khảo sát icon mù',
          text: '×',
          onClick: () => {
            blindModalOpen = false;
            renderBlindModal();
          },
        }),
      ),
      el(
        'div',
        { className: 'blind-icon-scroll' },
        ...groups.map((grp) => el(
          'section',
          { className: 'blind-icon-group' },
          el('h3', { className: 'insp-section-title', text: grp.title }),
          el(
            'div',
            { className: 'blind-icon-grid' },
            ...grp.items.map((item) => el(
              'div',
              { className: 'blind-icon-cell', dataset: { blindCode: item.code } },
              el(
                'div',
                { className: 'blind-icon-pair' },
                makeSpriteThumb(item.codexId, item.code, { size: 48 }),
                makeSpriteThumb(item.codexId, item.code, { size: 24 }),
              ),
              el('span', { className: 'blind-icon-code tnum', text: item.code }),
            )),
          ),
        )),
      ),
    );
    setChildren(blindModalEl, card);
  }

  let boardInputVal = '';
  function renderBoard() {
    boardDrawerEl.hidden = !boardOpen;
    if (!boardOpen) {
      boardDrawerEl.replaceChildren();
      return;
    }
    const charCounter = el('span', {
      className: 'sandbox-char-counter tnum',
      text: `${boardInputVal.length} / 280`,
    });
    const sendMessageNow = async () => {
      const text = boardInputVal.trim().slice(0, 280);
      if (!text) return;
      boardInputVal = '';
      await callSandboxPost('/api/realm/sandbox/board', { text });
      await loadBoard();
    };
    const inputEl = el('input', {
      type: 'text',
      className: 'panel-input',
      maxlength: '280',
      value: boardInputVal,
      placeholder: 'Gửi tin rao thương, lập minh, tuyên chiến...',
      ariaLabel: 'Nội dung truyền âm liên thành',
      onInput: (ev) => {
        boardInputVal = String(ev.target.value || '').slice(0, 280);
        charCounter.textContent = `${boardInputVal.length} / 280`;
      },
      onKeydown: (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault?.();
          sendMessageNow();
        }
      },
    });
    const sendBtn = el('button', {
      type: 'button',
      className: 'panel-btn panel-btn--gold panel-btn--sm',
      dataset: { action: 'sandbox-board-send' },
      text: 'Gửi',
      onClick: sendMessageNow,
    });
    const refreshBtn = el('button', {
      type: 'button',
      className: 'entity-mini-btn',
      text: 'Làm Mới',
      onClick: () => loadBoard(),
    });
    const closeBtn = el('button', {
      type: 'button',
      className: 'icon-btn',
      ariaLabel: 'Đóng bảng truyền âm',
      text: '×',
      onClick: () => {
        boardOpen = false;
        renderBoard();
      },
    });

    const msgNodes = boardMessages.length > 0
      ? boardMessages.map((m) => el(
          'div',
          { className: 'sandbox-board-msg' },
          el('div', { className: 'sandbox-board-msg-head' },
            el('strong', { text: m.senderName || m.senderId || 'Lãnh Chúa' }),
            el('span', { className: 'tnum', text: m.stageLabel || '' }),
          ),
          el('p', { text: m.text || '' }),
        ))
      : [el('p', { className: 'ctrl-hint', text: 'Chưa có tin truyền âm nào giữa 6 Lãnh Chúa.' })];

    const listEl = el('div', { className: 'sandbox-board-list' }, ...msgNodes);
    setChildren(
      boardDrawerEl,
      el('div', { className: 'sandbox-board-head' },
        el('strong', { text: 'Bảng Truyền Âm Liên Thành (Sandbox)' }),
        el('div', { className: 'queue-row-actions' }, refreshBtn, closeBtn),
      ),
      listEl,
      el('div', { className: 'sandbox-board-form' }, inputEl, sendBtn),
      el('div', { className: 'sandbox-board-foot' }, charCounter),
    );
    // Auto-scroll to latest message
    listEl.scrollTop = listEl.scrollHeight || 99999;
  }

  function makeWarpBtn(label, actionKey, onClick, toneClass = '') {
    return el('button', {
      type: 'button',
      className: `sandbox-btn${toneClass ? ` ${toneClass}` : ''}`,
      disabled: busy,
      dataset: { sandboxAction: actionKey },
      text: label,
      onClick,
    });
  }

  function renderBar() {
    if (destroyed) return;
    const agentMeta = SANDBOX_AGENTS.find((a) => a.id === agentId) || { id: agentId, label: agentId };
    barEl.classList.toggle('is-collapsed', barCollapsed);
    if (barCollapsed) {
      setChildren(
        barEl,
        el('span', { className: 'sandbox-pill-tag tnum', text: `SANDBOX • ${agentMeta.label}` }),
        makeWarpBtn('Mở Sandbox', 'toggle-collapse', () => {
          barCollapsed = false;
          renderBar();
        }, 'sandbox-btn--gold'),
        makeWarpBtn('Truyền Âm', 'toggle-board', () => {
          boardOpen = !boardOpen;
          renderBoard();
          if (boardOpen) loadBoard();
        }, boardOpen ? 'sandbox-btn--gold' : ''),
      );
      return;
    }
    setChildren(
      barEl,
      el('span', { className: 'sandbox-pill-tag tnum', text: `SANDBOX • ${agentMeta.label}` }),
      makeWarpBtn('Thu gọn', 'toggle-collapse', () => {
        barCollapsed = true;
        renderBar();
      }),
      el('span', { className: 'sandbox-grp-label', text: 'Tua Mình:' }),
      makeWarpBtn('+5p', 'self-5m', () => callSandboxPost('/api/realm/sandbox/warp-self', { minutes: 5 })),
      makeWarpBtn('+30p', 'self-30m', () => callSandboxPost('/api/realm/sandbox/warp-self', { minutes: 30 })),
      makeWarpBtn('+2g', 'self-2h', () => callSandboxPost('/api/realm/sandbox/warp-self', { minutes: 120 })),
      makeWarpBtn('Xong Ngay', 'self-finish', () => callSandboxPost('/api/realm/sandbox/warp-self', { finishAll: true }), 'sandbox-btn--jade'),
      makeWarpBtn('Xóa CD/Khiên', 'self-clear-cd', () => callSandboxPost('/api/realm/sandbox/warp-self', { clearCooldowns: true, clearShield: true })),
      el('span', { className: 'tools-sep', ariaHidden: 'true' }),
      el('span', { className: 'sandbox-grp-label', text: 'Thế Giới:' }),
      makeWarpBtn('Ngày/Đêm', 'world-daynight', () => callSandboxPost('/api/realm/sandbox/warp-world', { toggleDayNight: true })),
      makeWarpBtn('Đổi Mùa', 'world-season', () => callSandboxPost('/api/realm/sandbox/warp-world', { nextSeason: true })),
      makeWarpBtn('S1', 'world-s1', () => callSandboxPost('/api/realm/sandbox/warp-world', { setStage: 1 })),
      makeWarpBtn('S2', 'world-s2', () => callSandboxPost('/api/realm/sandbox/warp-world', { setStage: 2 })),
      makeWarpBtn('S3', 'world-s3', () => callSandboxPost('/api/realm/sandbox/warp-world', { setStage: 3 })),
      makeWarpBtn('S4', 'world-s4', () => callSandboxPost('/api/realm/sandbox/warp-world', { setStage: 4 }), 'sandbox-btn--gold'),
      makeWarpBtn('+7 Ngày', 'world-7d', () => callSandboxPost('/api/realm/sandbox/warp-world', { addDays: 7 })),
      el('span', { className: 'tools-sep', ariaHidden: 'true' }),
      makeWarpBtn(blindMode ? 'Mù Icon: BẬT' : 'Mù Icon: TẮT', 'toggle-blind', () => {
        blindMode = !blindMode;
        syncBlindBodyClass();
        renderBar();
      }, blindMode ? 'sandbox-btn--danger' : ''),
      makeWarpBtn('Bảng Icon Mù', 'open-blind-sheet', () => {
        blindModalOpen = !blindModalOpen;
        renderBlindModal();
      }),
      makeWarpBtn('Truyền Âm', 'toggle-board', () => {
        boardOpen = !boardOpen;
        renderBoard();
        if (boardOpen) loadBoard();
      }, boardOpen ? 'sandbox-btn--gold' : ''),
    );
  }

  renderBar();

  return {
    agentId,
    setBlindMode(next) {
      blindMode = Boolean(next);
      syncBlindBodyClass();
      renderBar();
    },
    openBlindSheet() {
      blindModalOpen = true;
      renderBlindModal();
    },
    destroy() {
      destroyed = true;
      blindModalEl.removeEventListener('click', onBlindBackdropClick);
      document.removeEventListener?.('keydown', onSandboxEsc);
      document.body.classList?.remove('is-blind-icon-audit');
      document.body.classList?.remove('has-sandbox-bar');
      root.remove?.();
      blindModalEl.remove?.();
    },
  };
}
