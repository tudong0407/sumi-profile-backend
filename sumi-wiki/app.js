/* SuMi Codex Ver 2.0 Pro — Pure HTML/CSS Interactive Wiki & /info Inspector */
const STATE = {
  icons: null,
  pets: [],
  equipment: [],
  domains: [],
  quanli: null,
  tastes: [],
  tab: 'pets',
  domKind: '',
  limits: { pets: 36, equipment: 36, domains: 36, tastes: 36 },
  filtered: { pets: [], equipment: [], domains: [], tastes: [] },
  modal: { open: false, kind: null, id: null, form: 'base', frameOverlay: true },
  cmp: { aId: 'hong_mong_cuu_vy_tien', bId: 'bach_de_kiem_ho_quan', aForm: 'hn', bForm: 'hn' },
  fetching: {},
};

const RARITY_ORDER = {
  supreme: 7,
  hon_nguyen: 6,
  evolved_supreme: 5,
  unique_supreme: 4,
  mythic: 3,
  epic: 2,
  rare: 1,
  common: 0,
};

const SVG_FALLBACK_DATA_URI =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="18" fill="#150e28"/><polygon points="60,18 96,39 96,81 60,102 24,81 24,39" fill="none" stroke="#a855f7" stroke-width="3"/><circle cx="60" cy="60" r="14" fill="none" stroke="#fbbf24" stroke-width="2.5"/></svg>'
  );

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normText(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[«»"'`<>@&]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString('vi-VN');
}

function fmtSigned(n) {
  const v = Number(n || 0);
  if (v > 0) return '+' + fmtNum(v);
  if (v < 0) return fmtNum(v);
  return '0';
}

function fmtEnergy(v) {
  if (v === null || v === undefined) return '0';
  return Number(v) >= 999 ? '∞' : String(v);
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 2200);
}

/* ---------- Semantic Keyword Highlighter (Single-Pass, Zero-Lookbehind, XSS-Safe) ---------- */
const KW_RULES = [
  { cls: 'kw-num', re: '(?:&lt;=?|&gt;=?)\\s*\\d+(?:[.,]\\d+)?%(?:\\s*(?:Max|Current)?HP)?' },
  { cls: null, re: '&(?:amp|lt|gt|quot|apos|#\\d+|#x[0-9a-fA-F]+);' },
  {
    cls: 'kw-shield',
    re: '(?:Kháng\\s+(?:ST\\s+Chuẩn|Phản\\s+Đòn|DoT|Khống\\s+Chế|Trừ\\s+Linh\\s+Mạch(?:\\s+Khắc\\s+Vực)?)|Miễn\\s+nhiễm(?:\\s+(?:Choáng|Đóng\\s+Băng|Mị\\s+Hoặc|Câm\\s+Lặng|Khống\\s+Chế|DoT)(?:\\s*\\/\\s*(?:Choáng|Đóng\\s+Băng|Mị\\s+Hoặc|Câm\\s+Lặng))*)?|Giảm\\s+\\d+(?:[.,]\\d+)?%\\s*ST(?:\\s+(?:nhận(?:\\s+vào)?|Chuẩn))?|Khóa\\s+100%\\s*Debuff\\s+Vực(?:\\s+địch)?|Sinh\\s+tồn\\s+tối\\s+thiểu\\s+1\\s+HP)(?![\\p{L}])',
  },
  {
    cls: 'kw-pierce',
    re: '(?:[Xx]uyên\\s+(?:\\d+(?:[.,]\\d+)?%\\s*)?(?:Kháng\\s+Vực(?:\\s+\\d+%)?|DEF\\/Khiên\\/Né|Khiên\\/DEF|Giáp\\/Khiên\\/Né|Khiên\\s+Chắn|Khiên|DEF|Giáp|Kháng|khóa\\s+Bất\\s+Tử(?:\\s+cấp\\s+thấp)?)|[Bb]ỏ\\s+qua\\s+(?:\\d+(?:[.,]\\d+)?%\\s*)?(?:Giảm\\s+ST(?:\\s+địch)?|Khiên(?:\\s+chắn)?|DEF|Giáp|Né(?:\\s+tránh)?)|(?:\\d+(?:[.,]\\d+)?%\\s*(?:MaxHP|CurrentHP|ATK)\\s*)?(?:Sát\\s+Thương\\s+Chuẩn|ST\\s+[Cc]huẩn|ST\\s+Hỗn\\s+Độn)|[Kk]ết\\s+liễu(?:\\s+mục\\s+tiêu)?(?:\\s+&lt;=?\\s*\\d+%\\s*HP)?)(?![\\p{L}])',
  },
  {
    cls: 'kw-reflect',
    re: '(?:[Pp]hản\\s+(?:đòn|lại\\s+\\d+%\\s*(?:sát\\s+thương|ST)(?:\\s+(?:gốc|nhận))?|\\d+%\\s*(?:sát\\s+thương|ST)))(?![\\p{L}])',
  },
  {
    cls: 'kw-cc',
    re: '(?:VÔ\\s+HIỆU\\s+HÓA\\s+100%\\s+Ultimate|CƯỚP\\s+NGUYÊN\\s+VẸN|[Xx]óa\\s+(?:toàn\\s+bộ\\s+)?buff(?:\\s*&amp;\\s*Khiên)?|[Tt]ước\\s+buff(?:\\/khiên)?|[Cc]ấm\\s+Hồi\\s+Máu|[Áá]p\\s+[Cc]hế(?:\\s+Buff\\s+Vực(?:\\s+địch)?)?|Choáng|Đóng\\s+[Bb]ăng|Mị\\s+Hoặc|Câm\\s+Lặng|Tê\\s+Liệt|Khiêu\\s+Khích|Phong\\s+Ấn|Ngưng\\s+thời\\s+gian|Cướp|Khóa(?![\\p{L}]))',
  },
  {
    cls: 'kw-dot',
    re: '(?:[Bb]ào\\s+[Mm]òn\\s+\\d+%\\s*Khiên(?:\\/hiệp)?|[Cc]ắt\\s+(?:thêm\\s+)?\\d+%\\s*(?:Trần\\s+HP|Khiên)|[Rr]út\\s+(?:-?\\d+%?\\s*)?Linh\\s+Mạch|Giảm\\s+\\d+(?:[.,]\\d+)?%\\s*(?:Hồi\\s+Máu|Khiên\\s+Tạo\\s+Mới|ATK|DEF|SPD|Chính\\s+Xác|Tỉ\\s+Lệ\\s+HAX)(?:\\s+địch)?|[Tt]hiêu\\s+[Đđ]ốt|[Tt]rúng\\s+[Đđ]ộc|[Cc]hảy\\s+[Mm]áu|Đạo\\s+Áp|\\bDoT\\b)(?![\\p{L}])',
  },
  {
    cls: 'kw-heal',
    re: '(?:[Hh]ồi\\s+(?:\\d+(?:[.,]\\d+)?%\\s*(?:MaxHP|HP(?:\\s+tối\\s+đa)?)(?:\\/hiệp)?|Máu)|[Hh]út\\s+(?:\\d+(?:[.,]\\d+)?%\\s*(?:ST|lượng\\s+ST)|máu)|[Tt]hanh\\s+[Tt]ẩy|[Gg]iải\\s+trừ\\s+(?:debuff|hiệu\\s+ứng\\s+xấu)|[Tt]ái\\s+tạo)(?![\\p{L}])',
  },
  {
    cls: 'kw-shield',
    re: '(?:(?:\\d+\\s+Vĩ\\s+)?Bất\\s+Tử|Bất\\s+Hoại|Tái\\s+[Ss]inh|Hồi\\s+[Ss]inh|Niết\\s+Bàn|Độ\\s+Dày\\s+Khiên|Khiên\\s+Hỗn\\s+Độn|Khiên\\s+\\d+(?:[.,]\\d+)?%|[Kk]hiên|Hộ\\s+Thuẫn|[Nn]é\\s+[Tt]ránh(?:\\s+tuyệt\\s+đối)?|Kháng(?![\\p{L}]))(?![\\p{L}])',
  },
  {
    cls: 'kw-crit',
    re: '(?:\\+\\d+(?:[.,]\\d+)?%\\s*(?:toàn\\s+chỉ\\s+số|ATK|DEF|SPD|ST(?:\\s+Bạo\\s+Kích)?|Sát\\s+Thương|xác\\s+suất\\s+HAX|Cường\\s+Hóa\\s+(?:Buff|Debuff)\\s+Vực)|Cường\\s+Hóa\\s+(?:Buff|Debuff)\\s+Vực|Sát\\s+Thương\\s+Bạo\\s+Kích|ST\\s+Bạo\\s+Kích|Bạo\\s+[Kk]ích|Chí\\s+Mạng|Liên\\s+[Kk]ích|Liên\\s+Hoàn|Thêm\\s+1\\s+lượt|Tiên\\s+Thủ)(?![\\p{L}])',
  },
  {
    cls: 'kw-num',
    re: '(?:[+-]?\\d+(?:[.,]\\d+)?%(?:\\s*(?:MaxHP|CurrentHP|ATK|DEF|SPD))?|[+-]\\d+\\s+Linh\\s+Mạch|∞\\s*Linh\\s+Mạch|\\bCD\\s*\\d+\\b|\\d+\\s*(?:hiệp|lần\\/trận|Vĩ|h\\b))',
  },
];

const MASTER_KW_RE = new RegExp(
  KW_RULES.map((r, i) => `(?<g${i}>${r.re})`).join('|'),
  'gu'
);

function highlightSkillText(rawText) {
  const escaped = esc(rawText || '');
  if (!escaped) return '';
  return escaped.replace(MASTER_KW_RE, (...args) => {
    const groups = args[args.length - 1];
    for (let i = 0; i < KW_RULES.length; i++) {
      const m = groups[`g${i}`];
      if (m !== undefined) {
        const cls = KW_RULES[i].cls;
        return cls ? `<span class="kw ${cls}">${m}</span>` : m;
      }
    }
    return args[0];
  });
}

/* ---------- Non-Unicode Icon Helpers ---------- */
function inlineElementSvg(name) {
  if (name === 'Hư Không') {
    return '<svg class="pill-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="#818cf8" stroke-width="2"/><circle cx="12" cy="12" r="3.5" fill="#c084fc"/></svg>';
  }
  if (name === 'Không Gian') {
    return '<svg class="pill-svg" viewBox="0 0 24 24" aria-hidden="true"><polygon points="12 3 21 12 12 21 3 12" fill="none" stroke="#818cf8" stroke-width="2"/><circle cx="12" cy="12" r="2.5" fill="#38bdf8"/></svg>';
  }
  if (name === 'Luân Hồi') {
    return '<svg class="pill-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4a8 8 0 1 1-7.2 4.5" fill="none" stroke="#fb7185" stroke-width="2.1" stroke-linecap="round"/><polyline points="4 4 4.8 8.8 9.6 8" fill="none" stroke="#fbbf24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  if (name === 'Huyễn Vực') {
    return '<svg class="pill-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c3 4 5 7 5 10a5 5 0 0 1-10 0c0-3 2-6 5-10z" fill="rgba(192,132,252,0.35)" stroke="#c084fc" stroke-width="1.8"/></svg>';
  }
  return '<svg class="pill-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6" fill="none" stroke="#a855f7" stroke-width="2"/></svg>';
}

function renderElementPill(elName) {
  if (!elName) return '';
  const url = STATE.icons?.elements?.[elName];
  const icon = url
    ? `<img class="pill-ic" src="${esc(url)}" alt="" loading="lazy">`
    : inlineElementSvg(elName);
  return `<span class="pill">${icon}<span>${esc(elName)}</span></span>`;
}

function renderTierPill(rarityKey, labelOverride) {
  const key = rarityKey || 'common';
  const labels = {
    common: 'Phàm Phẩm',
    rare: 'Linh Phẩm',
    epic: 'Tiên Phẩm',
    mythic: 'Thần Thoại',
    unique_supreme: 'Tối Thượng',
    evolved_supreme: 'Chân Thần',
    hon_nguyen: 'Hồn Nguyên',
    supreme: 'Độc Bản Fuyumi',
  };
  const label = labelOverride || labels[key] || 'Phàm Phẩm';
  const url = STATE.icons?.tiers?.[key] || STATE.icons?.tiers?.common;
  const icon = url
    ? `<img class="pill-ic" src="${esc(url)}" alt="" loading="lazy">`
    : '';
  return `<span class="pill rar-${esc(key)}">${icon}<span>${esc(label)}</span></span>`;
}

function renderLtIcon() {
  const url = STATE.icons?.ui?.linh_thach;
  return url ? `<img class="pill-ic" src="${esc(url)}" alt="LT" loading="lazy">` : '';
}

function bindImageFallback(root = document) {
  root.querySelectorAll('img[data-stage-img]').forEach((img) => {
    const stage = img.closest('.card-stage');
    if (img.complete && img.naturalWidth > 0) {
      stage?.classList.remove('is-loading');
    } else {
      img.addEventListener('load', () => stage?.classList.remove('is-loading'), { once: true });
    }
    img.addEventListener(
      'error',
      () => {
        stage?.classList.remove('is-loading');
        if (!img.dataset.fb) {
          img.dataset.fb = '1';
          img.src = SVG_FALLBACK_DATA_URI;
        }
      },
      { once: true }
    );
  });
}

/* ---------- Luminous Blink-Blink Cursor Light-Trail ---------- */
function initCursorLightTrail() {
  const canvas = document.getElementById('fx-cursor-trail');
  const toggleBtn = document.getElementById('fx-toggle-btn');
  if (!canvas) return;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  let enabled = !reduced && !coarse && localStorage.getItem('sumi_wiki_fx') !== '0';

  const syncBtn = () => {
    if (!toggleBtn) return;
    toggleBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    if (reduced || coarse) toggleBtn.classList.add('hidden');
  };
  syncBtn();

  const ctx = canvas.getContext('2d');
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let w = 0;
  let h = 0;
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize, { passive: true });

  const points = [];
  const motes = [];
  const COLORS = ['#f8f5ff', '#c084fc', '#f472b6', '#fde047'];
  let rafId = null;
  let lastX = -999;
  let lastY = -999;

  const drawStar = (x, y, r, alpha, color) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const ox = x + Math.cos(a) * r;
      const oy = y + Math.sin(a) * r;
      const ix = x + Math.cos(a + Math.PI / 4) * (r * 0.34);
      const iy = y + Math.sin(a + Math.PI / 4) * (r * 0.34);
      if (i === 0) ctx.moveTo(ox, oy);
      else ctx.lineTo(ox, oy);
      ctx.lineTo(ix, iy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  const loop = (now) => {
    ctx.clearRect(0, 0, w, h);
    const maxAge = 220;
    while (points.length && now - points[0].t > maxAge) points.shift();

    if (points.length >= 2) {
      for (let i = 1; i < points.length; i++) {
        const p0 = points[i - 1];
        const p1 = points[i];
        const life = 1 - (now - p1.t) / maxAge;
        if (life <= 0) continue;
        const ratio = i / points.length;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = ratio > 0.66 ? '#fde047' : ratio > 0.33 ? '#f472b6' : '#c084fc';
        ctx.globalAlpha = life * 0.42;
        ctx.lineWidth = Math.max(0.4, 2.5 * ratio * life);
        ctx.shadowColor = '#c084fc';
        ctx.shadowBlur = 9;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
        ctx.restore();
      }
    }

    for (let i = motes.length - 1; i >= 0; i--) {
      const m = motes[i];
      const age = now - m.t;
      if (age >= m.ttl) {
        motes.splice(i, 1);
        continue;
      }
      const p = age / m.ttl;
      const fade = 1 - p;
      const blink = 0.35 + 0.65 * Math.abs(Math.sin(now * m.speed + m.phase));
      m.x += m.vx;
      m.y += m.vy;
      drawStar(m.x, m.y, m.r * (0.7 + 0.3 * fade), fade * blink * 0.85, m.color);
    }

    if (points.length > 0 || motes.length > 0) {
      rafId = requestAnimationFrame(loop);
    } else {
      rafId = null;
    }
  };

  const kick = () => {
    if (!rafId && enabled) rafId = requestAnimationFrame(loop);
  };

  window.addEventListener(
    'pointermove',
    (ev) => {
      if (!enabled) return;
      const x = ev.clientX;
      const y = ev.clientY;
      const dx = x - lastX;
      const dy = y - lastY;
      const dist = Math.hypot(dx, dy);
      if (dist < 4) return;
      lastX = x;
      lastY = y;
      const now = performance.now();
      points.push({ x, y, t: now });
      if (points.length > 18) points.shift();
      if (dist >= 7 && motes.length < 28) {
        motes.push({
          x: x + (Math.random() - 0.5) * 10,
          y: y + (Math.random() - 0.5) * 10,
          vx: (Math.random() - 0.5) * 0.45,
          vy: -0.25 - Math.random() * 0.45,
          r: 2.5 + Math.random() * 3.2,
          ttl: 440 + Math.random() * 260,
          t: now,
          speed: 0.014 + Math.random() * 0.012,
          phase: Math.random() * Math.PI * 2,
          color: COLORS[Math.floor(Math.random() * COLORS.length)],
        });
      }
      kick();
    },
    { passive: true }
  );

  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      enabled = !enabled;
      localStorage.setItem('sumi_wiki_fx', enabled ? '1' : '0');
      syncBtn();
      if (!enabled) {
        points.length = 0;
        motes.length = 0;
        ctx.clearRect(0, 0, w, h);
      }
    });
  }
}

/* ---------- Data Loading (Split JSON + Idle Prefetch) ---------- */
function dataBase() {
  return location.pathname.includes('/quanli') ? '../data/' : './data/';
}

function dataVersionQuery() {
  const meta = document.querySelector?.('meta[name="sumi-wiki-v"]');
  return meta?.content ? `?v=${encodeURIComponent(meta.content)}` : '';
}

async function fetchJsonOnce(key, file) {
  if (STATE.fetching[key]) return STATE.fetching[key];
  STATE.fetching[key] = fetch(dataBase() + file + dataVersionQuery()).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status} loading ${file}`);
    return r.json();
  });
  return STATE.fetching[key];
}

async function ensureIcons() {
  if (STATE.icons) return STATE.icons;
  STATE.icons = await fetchJsonOnce('icons', 'meta_icons.json');
  const crest = document.getElementById('brand-crest-slot');
  if (crest && STATE.icons?.ui?.fox_mascot) {
    crest.innerHTML = `<img src="${esc(STATE.icons.ui.fox_mascot)}" alt="SuMi">`;
  }
  return STATE.icons;
}

async function ensurePets() {
  if (STATE.pets.length) return STATE.pets;
  const rows = await fetchJsonOnce('pets', 'pets.json');
  STATE.pets = rows.map((p) => ({
    ...p,
    _blob: normText(
      [
        p.pet_type,
        p.pet_name,
        p.element,
        p.rarity_label,
        p.species_label,
        p.hax_skill,
        p.hax_description,
        p.evo?.evolved_name,
        p.evo?.ultimate?.name,
        p.evo?.ultimate?.desc,
        p.hn?.hon_nguyen_name,
        p.hn?.ultimate?.name,
        p.hn?.ultimate?.desc,
        p.genesis?.name,
        p.genesis?.desc,
      ].join(' ')
    ),
  }));
  return STATE.pets;
}

async function ensureEquipment() {
  if (STATE.equipment.length) return STATE.equipment;
  const rows = await fetchJsonOnce('equipment', 'equipment.json');
  STATE.equipment = rows.map((e) => ({
    ...e,
    _blob: normText(
      [
        e.item_id,
        e.item_name,
        e.slot_label,
        e.element,
        e.rarity_label,
        e.hax_skill,
        e.hax_description,
        e.evo?.evolved_name,
        e.evo?.hax_skill,
        e.evo?.hax_description,
      ].join(' ')
    ),
  }));
  return STATE.equipment;
}

async function ensureDomains() {
  if (STATE.domains.length) return STATE.domains;
  const rows = await fetchJsonOnce('domains', 'domains.json');
  STATE.domains = rows.map((d) => ({
    ...d,
    _blob: normText(
      [
        d.id,
        d.name,
        d.kind_label,
        d.element,
        d.rarity_label,
        d.buff_desc,
        d.debuff_desc,
        d.desc,
        d.dao_ap?.label,
      ].join(' ')
    ),
  }));
  return STATE.domains;
}

async function ensureQuanli() {
  if (STATE.quanli && STATE.tastes.length) return;
  const [ql, ts] = await Promise.all([
    fetchJsonOnce('quanli', 'quanli_shops.json'),
    fetchJsonOnce('tastes', 'pets_tastes.json'),
  ]);
  STATE.quanli = ql;
  STATE.tastes = ts.map((t) => ({
    ...t,
    _blob: normText([t.pet_type, t.pet_name, t.species_label, t.element].join(' ')),
  }));
}

/* ---------- Main Wiki Rendering & Filters ---------- */
function setTab(tabName, updateHash = true) {
  STATE.tab = tabName;
  document.querySelectorAll('.tab-btn').forEach((b) => {
    const active = b.dataset.tab === tabName;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('hidden', p.id !== `panel-${tabName}`);
  });
  if (updateHash && !STATE.modal.open) {
    history.replaceState(null, '', `#${tabName}`);
  }
  if (tabName === 'pets') ensurePets().then(renderPets);
  if (tabName === 'equipment') ensureEquipment().then(renderEquipment);
  if (tabName === 'domains') ensureDomains().then(renderDomains);
  if (tabName === 'compare') ensurePets().then(renderCompareInit);
}

function populateSpeciesFilter() {
  const sel = document.getElementById('pet-species');
  if (!sel || sel.options.length > 1) return;
  const map = new Map();
  STATE.pets.forEach((p) => {
    if (p.species_tag && !map.has(p.species_tag)) {
      map.set(p.species_tag, p.species_label || p.species_tag);
    }
  });
  [...map.entries()]
    .sort((a, b) => a[1].localeCompare(b[1], 'vi'))
    .forEach(([tag, label]) => {
      const opt = document.createElement('option');
      opt.value = tag;
      opt.textContent = label;
      sel.appendChild(opt);
    });
}

function renderSummary(elId, shown, total, grandTotal, chips, onReset) {
  const el = document.getElementById(elId);
  if (!el) return;
  const chipHtml = chips
    .map(
      (c, i) =>
        `<button type="button" class="chip-filter" data-chip-idx="${i}">${esc(c.label)} &times;</button>`
    )
    .join('');
  const resetHtml = chips.length
    ? `<button type="button" class="btn-ghost btn-sm" data-reset-btn="1">Đặt lại bộ lọc</button>`
    : '';
  el.innerHTML = `<span>Hiển thị <strong>${shown}</strong> / <strong>${total}</strong> kết quả (Tổng ${grandTotal})</span><div class="active-chips">${chipHtml}${resetHtml}</div>`;
  el.querySelectorAll('[data-chip-idx]').forEach((btn) => {
    btn.onclick = () => chips[Number(btn.dataset.chipIdx)].clear();
  });
  const rb = el.querySelector('[data-reset-btn]');
  if (rb) rb.onclick = onReset;
}

function renderPager(elId, shown, total, onMore, onAll) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (shown >= total) {
    el.innerHTML = '';
    return;
  }
  const rem = total - shown;
  const nextStep = Math.min(36, rem);
  el.innerHTML = `
    <button type="button" class="btn-ghost" data-more="1">Xem thêm (+${nextStep}) &mdash; còn ${rem}</button>
    <button type="button" class="btn-ghost" data-all="1">Hiển thị tất cả (${total})</button>
  `;
  el.querySelector('[data-more]').onclick = onMore;
  el.querySelector('[data-all]').onclick = onAll;
}

function renderPets() {
  populateSpeciesFilter();
  const qEl = document.getElementById('pet-q');
  const elEl = document.getElementById('pet-el');
  const rarEl = document.getElementById('pet-rar');
  const evoEl = document.getElementById('pet-evo');
  const spEl = document.getElementById('pet-species');
  const sortEl = document.getElementById('pet-sort');
  const grid = document.getElementById('pet-grid');
  if (!grid) return;

  const qTokens = normText(qEl.value).split(' ').filter(Boolean);
  const el = elEl.value;
  const rar = rarEl.value;
  const evo = evoEl.value;
  const sp = spEl.value;
  const sort = sortEl.value;
  const viewForm = document.getElementById('pet-view-form')?.value || 'hn';

  const rows = STATE.pets
    .filter((p) => {
      if (qTokens.length && !qTokens.every((t) => p._blob.includes(t))) return false;
      if (el && p.element !== el) return false;
      if (rar && p.display_rarity_key !== rar) return false;
      if (evo === 'hn' && !p.hn) return false;
      if (evo === 'evo' && !p.evo) return false;
      if (evo === 'base_only' && p.evo) return false;
      if (evo === 'kemo' && !p.is_kemonomimi) return false;
      if (evo === 'starter' && !p.is_starter) return false;
      if (sp && p.species_tag !== sp) return false;
      return true;
    })
    .sort((a, b) => {
      if (sort === 'rarity') {
        const rd = (RARITY_ORDER[b.display_rarity_key] || 0) - (RARITY_ORDER[a.display_rarity_key] || 0);
        return rd || b.base_power - a.base_power;
      }
      if (sort === 'power') return b.base_power - a.base_power;
      if (sort === 'atk') return b.base_atk - a.base_atk;
      if (sort === 'def') return b.base_def - a.base_def;
      if (sort === 'spd') return b.base_spd - a.base_spd;
      if (sort === 'hp') return b.base_hp - a.base_hp;
      return a.pet_name.localeCompare(b.pet_name, 'vi');
    });

  STATE.filtered.pets = rows;
  const cntEl = document.getElementById('cnt-tab-pets');
  if (cntEl) cntEl.textContent = String(rows.length);

  const chips = [];
  if (qTokens.length) chips.push({ label: `Tìm: "${qEl.value.trim()}"`, clear: () => { qEl.value = ''; renderPets(); } });
  if (el) chips.push({ label: `Hệ: ${el}`, clear: () => { elEl.value = ''; renderPets(); } });
  if (rar) chips.push({ label: `Phẩm: ${rarEl.selectedOptions[0]?.textContent || rar}`, clear: () => { rarEl.value = ''; renderPets(); } });
  if (evo) chips.push({ label: `Cảnh giới: ${evoEl.selectedOptions[0]?.textContent || evo}`, clear: () => { evoEl.value = ''; renderPets(); } });
  if (sp) chips.push({ label: `Loài: ${spEl.selectedOptions[0]?.textContent || sp}`, clear: () => { spEl.value = ''; renderPets(); } });

  const limit = STATE.limits.pets;
  const slice = rows.slice(0, limit);
  renderSummary('pet-summary', slice.length, rows.length, STATE.pets.length, chips, () => {
    qEl.value = '';
    elEl.value = '';
    rarEl.value = '';
    evoEl.value = '';
    spEl.value = '';
    STATE.limits.pets = 36;
    renderPets();
  });

  if (!slice.length) {
    grid.innerHTML = '<div class="empty-state">Không tìm thấy Linh Thú phù hợp bộ lọc hiện tại.</div>';
    renderPager('pet-pager', 0, 0);
    return;
  }

  grid.innerHTML = slice
    .map((p) => {
      const hasHnRing = Boolean(p.hn && p.cosmetics?.outer_ring_url);
      const defaultForm = evo === 'base_only' || viewForm === 'base'
        ? 'base'
        : viewForm === 'evo'
          ? (p.evo ? 'evo' : 'base')
          : (p.hn ? 'hn' : p.evo ? 'evo' : 'base');
      const st = getPetFormStats(p, defaultForm);
      const tightCls = p.pet_type === 'cuu_vi_hong_ho' && defaultForm !== 'hn' ? 'art-tight-fit' : '';
      const ringHtml = hasHnRing
        ? `<img class="hn-outer-ring" src="${esc(p.cosmetics.outer_ring_url)}" alt="" loading="lazy" aria-hidden="true">`
        : '';
      const capHtml = p.evo && p.hn ? '<span class="cap-pill cap-evo">CT</span>' : '';
      const stageTag = p.hn
        ? renderTierPill('hon_nguyen', 'Hồn Nguyên')
        : p.evo
          ? renderTierPill('evolved_supreme', 'Chân Thần')
          : '';
      return `
      <article class="card ${p.hn ? 'card-has-hn' : ''}" data-open-kind="pet" data-open-id="${esc(p.pet_type)}" data-open-form="${defaultForm}" tabindex="0">
        <div class="card-top">
          <div class="card-top-row1">
            <div class="card-top-left">${renderElementPill(p.element)}</div>
            <div class="card-top-right">${capHtml}</div>
          </div>
          <div class="card-top-row2">${renderTierPill(p.display_rarity_key, p.display_rarity_key === 'supreme' ? 'Độc Bản Fuyumi' : p.rarity_label)}${stageTag}</div>
        </div>
        <div class="card-stage is-loading ${hasHnRing ? 'has-hn-ring' : ''}">
          <img class="card-art ${tightCls}" data-stage-img="1" src="${esc(st.img)}" alt="${esc(st.title)}" loading="lazy" decoding="async" width="240" height="240">
          ${ringHtml}
        </div>
        <h3 class="card-title">${esc(st.title)}</h3>
        <div class="card-sub">${esc(p.species_label)}${p.role_label ? ' &bull; ' + esc(p.role_label) : ''}</div>
        <div class="card-stats">
          <div class="mini-stat"><span>ATK</span><strong>${fmtNum(st.atk)}</strong></div>
          <div class="mini-stat"><span>DEF</span><strong>${fmtNum(st.def)}</strong></div>
          <div class="mini-stat"><span>SPD</span><strong>${fmtNum(st.spd)}</strong></div>
          <div class="mini-stat"><span>Lực</span><strong>${fmtNum(st.power)}</strong></div>
        </div>
        <p class="card-hax-line"><strong>HAX:</strong> ${esc(p.hax_skill)}</p>
      </article>`;
    })
    .join('');

  bindImageFallback(grid);
  renderPager(
    'pet-pager',
    slice.length,
    rows.length,
    () => { STATE.limits.pets += 36; renderPets(); },
    () => { STATE.limits.pets = rows.length; renderPets(); }
  );
}

function renderEquipment() {
  const qEl = document.getElementById('eq-q');
  const slotEl = document.getElementById('eq-slot');
  const elEl = document.getElementById('eq-el');
  const rarEl = document.getElementById('eq-rar');
  const evoEl = document.getElementById('eq-evo');
  const sortEl = document.getElementById('eq-sort');
  const grid = document.getElementById('eq-grid');
  if (!grid) return;

  const qTokens = normText(qEl.value).split(' ').filter(Boolean);
  const slot = slotEl.value;
  const el = elEl.value;
  const rar = rarEl.value;
  const evo = evoEl.value;
  const sort = sortEl.value;
  const viewForm = document.getElementById('pet-view-form')?.value || 'hn';

  const rows = STATE.equipment
    .filter((e) => {
      if (qTokens.length && !qTokens.every((t) => e._blob.includes(t))) return false;
      if (slot && e.slot !== slot) return false;
      if (el && e.element !== el) return false;
      if (rar && e.display_rarity_key !== rar) return false;
      if (evo === 'evo' && !e.evo) return false;
      return true;
    })
    .sort((a, b) => {
      if (sort === 'rarity') {
        const rd = (RARITY_ORDER[b.display_rarity_key] || 0) - (RARITY_ORDER[a.display_rarity_key] || 0);
        return rd || (b.bonus_atk + b.bonus_def + b.bonus_spd) - (a.bonus_atk + a.bonus_def + a.bonus_spd);
      }
      if (sort === 'atk') return b.bonus_atk - a.bonus_atk;
      if (sort === 'def') return b.bonus_def - a.bonus_def;
      if (sort === 'spd') return b.bonus_spd - a.bonus_spd;
      if (sort === 'hp') return b.bonus_hp - a.bonus_hp;
      if (sort === 'crit') return b.bonus_crit - a.bonus_crit;
      return a.item_name.localeCompare(b.item_name, 'vi');
    });

  STATE.filtered.equipment = rows;
  const cntEl = document.getElementById('cnt-tab-equipment');
  if (cntEl) cntEl.textContent = String(rows.length);

  const chips = [];
  if (qTokens.length) chips.push({ label: `Tìm: "${qEl.value.trim()}"`, clear: () => { qEl.value = ''; renderEquipment(); } });
  if (slot) chips.push({ label: `Ô: ${slotEl.selectedOptions[0]?.textContent}`, clear: () => { slotEl.value = ''; renderEquipment(); } });
  if (el) chips.push({ label: `Hệ: ${el}`, clear: () => { elEl.value = ''; renderEquipment(); } });
  if (rar) chips.push({ label: `Phẩm: ${rarEl.selectedOptions[0]?.textContent}`, clear: () => { rarEl.value = ''; renderEquipment(); } });
  if (evo) chips.push({ label: 'Có Chân Thần', clear: () => { evoEl.value = ''; renderEquipment(); } });

  const limit = STATE.limits.equipment;
  const slice = rows.slice(0, limit);
  renderSummary('eq-summary', slice.length, rows.length, STATE.equipment.length, chips, () => {
    qEl.value = '';
    slotEl.value = '';
    elEl.value = '';
    rarEl.value = '';
    evoEl.value = '';
    STATE.limits.equipment = 36;
    renderEquipment();
  });

  if (!slice.length) {
    grid.innerHTML = '<div class="empty-state">Không tìm thấy Pháp Bảo phù hợp bộ lọc hiện tại.</div>';
    renderPager('eq-pager', 0, 0);
    return;
  }

  grid.innerHTML = slice
    .map((e) => {
      const stats = [];
      if (e.bonus_atk) stats.push(`<div class="mini-stat"><span>ATK</span><strong>${fmtSigned(e.bonus_atk)}</strong></div>`);
      if (e.bonus_def) stats.push(`<div class="mini-stat"><span>DEF</span><strong>${fmtSigned(e.bonus_def)}</strong></div>`);
      if (e.bonus_spd) {
        stats.push(`<div class="mini-stat"><span>SPD</span><strong class="${e.bonus_spd < 0 ? 'neg-stat' : ''}">${fmtSigned(e.bonus_spd)}</strong></div>`);
      }
      if (e.bonus_hp) stats.push(`<div class="mini-stat"><span>HP</span><strong>${fmtSigned(e.bonus_hp)}</strong></div>`);
      if (e.bonus_crit) stats.push(`<div class="mini-stat"><span>CRIT</span><strong>+${e.bonus_crit}%</strong></div>`);

      return `
      <article class="card" data-open-kind="equip" data-open-id="${esc(e.item_id)}" tabindex="0">
        <div class="card-top">
          <div class="card-top-row1">
            <div class="card-top-left">${renderElementPill(e.element)}</div>
            <div class="card-top-right">${e.evo ? '<span class="cap-pill cap-evo">CT</span>' : ''}</div>
          </div>
          <div class="card-top-row2">${renderTierPill(e.display_rarity_key, e.rarity_label)}</div>
        </div>
        <div class="card-stage is-loading">
          <img class="card-art" data-stage-img="1" src="${esc(e.image_url)}" alt="${esc(e.item_name)}" loading="lazy" decoding="async" width="240" height="240">
        </div>
        <h3 class="card-title">${esc(e.item_name)}</h3>
        <div class="card-sub">${esc(e.slot_label)}</div>
        <div class="card-stats">${stats.slice(0, 4).join('')}</div>
        <p class="card-hax-line"><strong>${esc(e.hax_skill || 'Nội tại')}:</strong> ${esc(e.hax_description)}</p>
      </article>`;
    })
    .join('');

  bindImageFallback(grid);
  renderPager(
    'eq-pager',
    slice.length,
    rows.length,
    () => { STATE.limits.equipment += 36; renderEquipment(); },
    () => { STATE.limits.equipment = rows.length; renderEquipment(); }
  );
}

function renderDomains() {
  const qEl = document.getElementById('dom-q');
  const elEl = document.getElementById('dom-el');
  const rarEl = document.getElementById('dom-rar');
  const featEl = document.getElementById('dom-feat');
  const sortEl = document.getElementById('dom-sort');
  const grid = document.getElementById('dom-grid');
  if (!grid) return;

  const qTokens = normText(qEl.value).split(' ').filter(Boolean);
  const kind = STATE.domKind;
  const el = elEl.value;
  const rar = rarEl.value;
  const feat = featEl.value;
  const sort = sortEl.value;
  const viewForm = document.getElementById('pet-view-form')?.value || 'hn';

  const rows = STATE.domains
    .filter((d) => {
      if (kind && d.kind !== kind) return false;
      if (qTokens.length && !qTokens.every((t) => d._blob.includes(t))) return false;
      if (el && d.element !== el) return false;
      if (rar && d.display_rarity_key !== rar) return false;
      if (feat === 'dao_ap' && !d.dao_ap) return false;
      if (feat === 'pierce' && !d.enemy_active_debuff_pierce) return false;
      if (feat === 'suppress' && !d.enemy_buff_suppression) return false;
      return true;
    })
    .sort((a, b) => {
      if (sort === 'rarity') return (RARITY_ORDER[b.display_rarity_key] || 0) - (RARITY_ORDER[a.display_rarity_key] || 0);
      if (sort === 'energy') return (b.base_energy || b.bonus_energy || 0) - (a.base_energy || a.bonus_energy || 0);
      return a.name.localeCompare(b.name, 'vi');
    });

  STATE.filtered.domains = rows;
  const cntEl = document.getElementById('cnt-tab-domains');
  if (cntEl) cntEl.textContent = String(rows.length);

  const chips = [];
  if (kind) chips.push({ label: `Loại: ${kind === 'domain' ? 'Linh Vực' : kind === 'sense' ? 'Thần Thức' : 'Thần Cảnh'}`, clear: () => { STATE.domKind = ''; syncKindPills(); renderDomains(); } });
  if (qTokens.length) chips.push({ label: `Tìm: "${qEl.value.trim()}"`, clear: () => { qEl.value = ''; renderDomains(); } });
  if (el) chips.push({ label: `Hệ Vực: ${el}`, clear: () => { elEl.value = ''; renderDomains(); } });
  if (rar) chips.push({ label: `Phẩm: ${rarEl.selectedOptions[0]?.textContent}`, clear: () => { rarEl.value = ''; renderDomains(); } });
  if (feat) chips.push({ label: featEl.selectedOptions[0]?.textContent, clear: () => { featEl.value = ''; renderDomains(); } });

  const limit = STATE.limits.domains;
  const slice = rows.slice(0, limit);
  renderSummary('dom-summary', slice.length, rows.length, STATE.domains.length, chips, () => {
    STATE.domKind = '';
    syncKindPills();
    qEl.value = '';
    elEl.value = '';
    rarEl.value = '';
    featEl.value = '';
    STATE.limits.domains = 36;
    renderDomains();
  });

  if (!slice.length) {
    grid.innerHTML = '<div class="empty-state">Không tìm thấy Linh Vực / Thần Thức / Thần Cảnh phù hợp.</div>';
    renderPager('dom-pager', 0, 0);
    return;
  }

  grid.innerHTML = slice
    .map((d) => {
      const lm = d.kind === 'domain'
        ? `LM ${fmtEnergy(d.base_energy)}`
        : d.bonus_energy
          ? `+${fmtEnergy(d.bonus_energy)} LM`
          : d.debuff_boost_pct
            ? `+${Math.round(d.debuff_boost_pct * 100)}% Debuff`
            : '';
      const summaryLine = d.kind === 'domain'
        ? (d.buff_desc || d.debuff_desc || '')
        : (d.desc || '');
      return `
      <article class="card" data-open-kind="domain" data-open-id="${esc(d.id)}" tabindex="0">
        <div class="card-top">
          <div class="card-top-row1">
            <div class="card-top-left">${d.element ? renderElementPill(d.element) : `<span class="pill">${esc(d.kind_label)}</span>`}</div>
            <div class="card-top-right">${lm ? `<span class="cap-pill cap-evo">${esc(lm)}</span>` : ''}</div>
          </div>
          <div class="card-top-row2">${renderTierPill(d.display_rarity_key, d.display_rarity_key === 'supreme' ? 'Độc Bản Fuyumi' : d.rarity_label)}</div>
        </div>
        <div class="card-stage is-loading">
          <img class="card-art" data-stage-img="1" src="${esc(d.image_url)}" alt="${esc(d.name)}" loading="lazy" decoding="async" width="240" height="240">
        </div>
        <h3 class="card-title">${esc(d.name)}</h3>
        <div class="card-sub">${esc(d.kind_label)}${d.dao_ap ? ' &bull; Có Đạo Áp' : ''}</div>
        <p class="card-dom-line">${esc(summaryLine)}</p>
      </article>`;
    })
    .join('');

  bindImageFallback(grid);
  renderPager(
    'dom-pager',
    slice.length,
    rows.length,
    () => { STATE.limits.domains += 36; renderDomains(); },
    () => { STATE.limits.domains = rows.length; renderDomains(); }
  );
}

function syncKindPills() {
  document.querySelectorAll('#dom-kind-pills .kind-pill').forEach((b) => {
    b.classList.toggle('active', b.dataset.kind === STATE.domKind);
  });
}

/* ---------- 2-Column /info Detail Modal ---------- */
function getPetFormStats(pet, form) {
  if (form === 'hn' && pet.hn) {
    return {
      title: pet.hn.hon_nguyen_name,
      sub: `Bản Gốc: ${pet.pet_name}`,
      rarityKey: 'hon_nguyen',
      rarityLabel: 'Tối Thượng Hồn Nguyên',
      img: pet.hn.image_url,
      atk: pet.hn.atk,
      def: pet.hn.def,
      spd: pet.hn.spd,
      hp: pet.hn.hp,
      power: pet.hn.power,
      ultimate: pet.hn.ultimate,
      frameUrl: pet.cosmetics?.hn_frame_url || pet.cosmetics?.bond_frame_url || null,
    };
  }
  if (form === 'evo' && pet.evo) {
    return {
      title: pet.evo.evolved_name,
      sub: `Bản Gốc: ${pet.pet_name}`,
      rarityKey: pet.is_exclusive_fuyumi ? 'supreme' : 'evolved_supreme',
      rarityLabel: pet.is_exclusive_fuyumi ? 'Tối Thượng Thần Thoại' : 'Tối Thượng Chân Thần',
      img: pet.evo.image_url,
      atk: pet.evo.atk,
      def: pet.evo.def,
      spd: pet.evo.spd,
      hp: pet.evo.hp,
      power: pet.evo.power,
      ultimate: pet.evo.ultimate,
      frameUrl: pet.cosmetics?.bond_frame_url || null,
    };
  }
  return {
    title: pet.pet_name,
    sub: pet.archetype || pet.species_label || '',
    rarityKey: pet.display_rarity_key,
    rarityLabel: pet.rarity_label,
    img: pet.image_url,
    atk: pet.base_atk,
    def: pet.base_def,
    spd: pet.base_spd,
    hp: pet.base_hp,
    power: pet.base_power,
    ultimate: null,
    frameUrl: null,
  };
}

function statBarPct(val, maxCeil, isSupreme) {
  if (isSupreme || val > 10000) return 100;
  return Math.max(4, Math.min(100, Math.round((val / maxCeil) * 100)));
}

function openZoom(url, title) {
  const zm = document.getElementById('hd-zoom-modal');
  const zi = document.getElementById('zoom-img');
  const zt = document.getElementById('zoom-title');
  if (!zm || !zi) return;
  zi.src = url;
  zt.textContent = title || 'Ảnh Độ Nét Cao';
  zm.classList.remove('hidden');
}

function closeZoom() {
  document.getElementById('hd-zoom-modal')?.classList.add('hidden');
}

function buildCosmeticsHtml(pet) {
  const c = pet.cosmetics;
  if (!c) return '';
  const cards = [];
  if (c.bond_frame_url) {
    cards.push(`
      <button type="button" class="cos-card" data-zoom-url="${esc(c.bond_frame_url)}" data-zoom-title="Viền Avatar Chân Thần — ${esc(pet.pet_name)}">
        <div class="cos-thumb">
          <img class="cos-mini-avatar" src="${esc(pet.evo?.image_url || pet.image_url)}" alt="">
          <img class="cos-mini-ring" src="${esc(c.bond_frame_url)}" alt="Viền Chân Thần">
        </div>
        <span class="cos-label">Viền Avatar Chân Thần</span>
      </button>`);
  }
  if (c.hn_frame_url) {
    cards.push(`
      <button type="button" class="cos-card" data-zoom-url="${esc(c.hn_frame_url)}" data-zoom-title="Viền Avatar Hồn Nguyên — ${esc(pet.pet_name)}">
        <div class="cos-thumb">
          <img class="cos-mini-avatar" src="${esc(pet.hn?.image_url || pet.image_url)}" alt="">
          <img class="cos-mini-ring" src="${esc(c.hn_frame_url)}" alt="Viền Hồn Nguyên">
        </div>
        <span class="cos-label">Viền Avatar Hồn Nguyên</span>
      </button>`);
  }
  if (c.hn_icon_url) {
    cards.push(`
      <button type="button" class="cos-card" data-zoom-url="${esc(c.hn_icon_url)}" data-zoom-title="Icon Hồn Nguyên — ${esc(pet.pet_name)}">
        <div class="cos-thumb">
          <img src="${esc(c.hn_icon_url)}" alt="Icon Hồn Nguyên">
        </div>
        <span class="cos-label">Icon Hồn Nguyên</span>
      </button>`);
  }
  if (c.hn_border_url) {
    cards.push(`
      <button type="button" class="cos-card is-wide" data-zoom-url="${esc(c.hn_border_url)}" data-zoom-title="Viền Trận Đấu Hồn Nguyên — ${esc(pet.pet_name)}">
        <div class="cos-thumb">
          <img src="${esc(c.hn_border_url)}" alt="Viền Trận Đấu">
        </div>
        <span class="cos-label">Viền Trận Đấu Hồn Nguyên (2000×1000)</span>
      </button>`);
  }
  if (c.hn_bg_url) {
    cards.push(`
      <button type="button" class="cos-card is-wide" data-zoom-url="${esc(c.hn_bg_url)}" data-zoom-title="Background Hồ Sơ Hồn Nguyên — ${esc(pet.pet_name)}">
        <div class="cos-thumb is-cover">
          <img src="${esc(c.hn_bg_url)}" alt="Background Hồn Nguyên">
        </div>
        <span class="cos-label">Background Hồ Sơ Hồn Nguyên</span>
      </button>`);
  }
  if (!cards.length) return '';
  return `
    <div class="sec-block">
      <div class="sec-title"><span>Bộ Ngoại Trang Độc Quyền (Bấm xem HD)</span><span>${cards.length} món</span></div>
      <div class="cosmetic-grid">${cards.join('')}</div>
    </div>`;
}

function renderPetModal(pet, form) {
  const safeForm =
    form === 'hn' && pet.hn ? 'hn' : form === 'evo' && pet.evo ? 'evo' : 'base';
  STATE.modal.form = safeForm;
  const st = getPetFormStats(pet, safeForm);

  // Preload sibling splashes for instant zero-flicker form toggle
  [pet.image_url, pet.evo?.image_url, pet.hn?.image_url].filter(Boolean).forEach((u) => {
    const im = new Image();
    im.src = u;
  });

  const statMax = safeForm === 'hn' ? 1650 : safeForm === 'evo' ? 1150 : 850;
  const hpMax = safeForm === 'hn' ? 8800 : safeForm === 'evo' ? 6800 : 5000;
  const pwrMax = statMax * 7 + 50;
  const isSup = pet.is_exclusive_fuyumi;

  const delta = (cur, base) =>
    cur > base ? `<span class="stat-delta">(+${fmtNum(cur - base)})</span>` : '';

  const formButtons = [];
  if (pet.evo || pet.hn) {
    formButtons.push(
      `<button type="button" class="form-btn ${safeForm === 'base' ? 'active' : ''}" data-form="base">${renderTierPill(pet.display_rarity_key, 'Bản Gốc')}</button>`
    );
    if (pet.evo) {
      formButtons.push(
        `<button type="button" class="form-btn ${safeForm === 'evo' ? 'active' : ''}" data-form="evo">${renderTierPill('evolved_supreme', 'Chân Thần')}</button>`
      );
    }
    if (pet.hn) {
      formButtons.push(
        `<button type="button" class="form-btn ${safeForm === 'hn' ? 'active' : ''}" data-form="hn">${renderTierPill('hon_nguyen', 'Hồn Nguyên')}</button>`
      );
    }
  }

  const showFrame = Boolean(STATE.modal.frameOverlay && st.frameUrl);
  const bgLayer = pet.cosmetics?.hn_bg_url
    ? `<img class="modal-stage-bg ${safeForm === 'hn' ? 'is-hn-active' : ''}" src="${esc(pet.cosmetics.hn_bg_url)}" alt="">`
    : '';
  const frameLayer = showFrame
    ? `<img class="modal-stage-frame" src="${esc(st.frameUrl)}" alt="Khung Viền">`
    : '';
  const frameToggleBtn = st.frameUrl
    ? `<button type="button" class="stage-btn" id="toggle-stage-frame">Khung Viền: ${showFrame ? 'Bật' : 'Tắt'}</button>`
    : '<span></span>';

  let ultHtml = '';
  if (st.ultimate) {
    ultHtml = `
      <div class="sec-block">
        <div class="sec-title">
          <span>Tuyệt Kỹ Ultimate ${safeForm === 'hn' ? '(Hồn Nguyên Cường Hóa)' : '(Chân Thần)'}</span>
          <span>CD ${st.ultimate.cooldownTurns} hiệp</span>
        </div>
        <div class="skill-box is-ult">
          <div class="skill-name">${esc(st.ultimate.name)}</div>
          ${st.ultimate.trigger_label ? `<div class="skill-meta">Điều kiện: ${esc(st.ultimate.trigger_label)}</div>` : ''}
          <p class="skill-desc">${highlightSkillText(st.ultimate.desc)}</p>
        </div>
      </div>`;
  } else if (pet.evo?.ultimate) {
    ultHtml = `
      <div class="sec-block">
        <div class="sec-title"><span>Tuyệt Kỹ Ultimate</span><span>Mở khóa ở Chân Thần</span></div>
        <div class="skill-box is-ult">
          <div class="skill-name">${esc(pet.evo.ultimate.name)}</div>
          <p class="skill-desc">Bấm nút <strong>Chân Thần</strong> (phím 2) bên trái để xem chỉ số, Splash Art và hiệu ứng chi tiết Tuyệt Kỹ.</p>
        </div>
      </div>`;
  }

  const genHtml = pet.genesis
    ? `
      <div class="sec-block">
        <div class="sec-title"><span>Thần Kỹ Sáng Thế (Genesis Divine)</span><span>${safeForm === 'hn' ? 'Đã Khai Mở' : 'Mở khóa ở Hồn Nguyên'}</span></div>
        <div class="skill-box is-genesis">
          <div class="skill-name">${esc(pet.genesis.name)}</div>
          <p class="skill-desc">${highlightSkillText(pet.genesis.desc)}</p>
        </div>
      </div>`
    : '';

  const recWeapons = STATE.equipment
    .filter((e) => e.element === pet.element && e.slot === 'weapon' && (e.display_rarity_key === 'unique_supreme' || e.display_rarity_key === 'mythic'))
    .slice(0, 3);
  const recHtml = recWeapons.length
    ? `
      <div class="sec-block">
        <div class="sec-title"><span>Pháp Bảo Đồng Hệ Gợi Ý</span><span>Hệ ${esc(pet.element)}</span></div>
        <div class="chip-link-row">
          ${recWeapons.map((w) => `<button type="button" class="chip-link" data-jump-equip="${esc(w.item_id)}"><img src="${esc(w.image_url)}" alt=""><span>${esc(w.item_name)}</span></button>`).join('')}
        </div>
      </div>`
    : '';

  const shopName = (sid) => STATE.quanli?.shops?.find((s) => s.shop_id === sid)?.name || sid;
  const tastesHtml = pet.tastes
    ? `
      <div class="sec-block">
        <div class="sec-title"><span>Khẩu Vị Phố Thương Nghiệp (/quanli)</span><span>${esc(pet.species_label)}</span></div>
        <p class="skill-desc">
          ${pet.tastes.staple_shop ? `<strong>Quán ruột:</strong> ${esc(shopName(pet.tastes.staple_shop))}<br>` : ''}
          <strong>Ưa thích:</strong> ${esc((pet.tastes.favorite_shops || []).map(shopName).join(' • ') || 'Không có')}<br>
          <strong>Kỵ:</strong> ${esc((pet.tastes.hated_shops || []).map(shopName).join(' • ') || 'Không có')}
        </p>
      </div>`
    : '';

  const disHtml = pet.dismantle_lt?.can_dismantle
    ? `${pet.dismantle_lt.shop ? `Mua Shop: <strong>${fmtNum(pet.dismantle_lt.shop)} LT</strong> • ` : ''}Gacha: <strong>${fmtNum(pet.dismantle_lt.gacha)} LT</strong>`
    : 'Không thể phân rã (Độc Bản)';

  document.getElementById('modal-crumb').textContent = `Linh Thú • /info ${pet.pet_type}`;
  document.getElementById('modal-body').innerHTML = `
    <div class="modal-left">
      <div class="modal-stage ${showFrame ? 'frame-on' : ''}">
        ${bgLayer}
        <div class="modal-stage-scrim"></div>
        <div class="stage-top-badges">
          ${renderElementPill(pet.element)}
          ${pet.is_unique ? '<span class="pill rar-unique_supreme">Độc Nhất</span>' : ''}
        </div>
        <img class="modal-stage-art ${pet.pet_type === 'cuu_vi_hong_ho' && safeForm !== 'hn' ? 'art-tight-fit' : ''}" src="${esc(st.img)}" alt="${esc(st.title)}">
        ${frameLayer}
        <div class="stage-bottom-bar">
          ${frameToggleBtn}
          <button type="button" class="stage-btn" id="open-stage-zoom">Phóng HD</button>
        </div>
      </div>
      ${formButtons.length ? `<div class="form-switcher-label">Chọn dạng tiến hóa (Phím 1 / 2 / 3)</div><div class="form-switcher">${formButtons.join('')}</div>` : ''}
      <button type="button" class="cmd-copy-btn" data-copy-cmd="/info ${esc(pet.pet_type)}">
        <span>/info ${esc(pet.pet_type)}</span>
        <span>Sao chép lệnh</span>
      </button>
    </div>
    <div class="modal-right">
      <div>
        <div class="modal-badges">
          ${renderTierPill(st.rarityKey, st.rarityLabel)}
          ${renderElementPill(pet.element)}
          <span class="pill">${esc(pet.species_label)}</span>
          <span class="pill">UID: <code>${esc(pet.pet_type)}</code></span>
        </div>
        <h2 class="modal-title" id="modal-entity-title">${esc(st.title)}</h2>
        ${st.sub ? `<div class="modal-subtitle">${esc(st.sub)}</div>` : ''}
      </div>

      <div class="sec-block">
        <div class="sec-title"><span>Chỉ Số Cơ Bản (Lv.1 • 1 Sao)</span><span>${isSup ? 'Tối Thượng ∞' : ''}</span></div>
        <div class="stat-grid">
          <div class="stat-tile">
            <div class="stat-head"><span>ATK (Tấn Công)</span><strong class="stat-val">${fmtNum(st.atk)}${delta(st.atk, pet.base_atk)}</strong></div>
            <div class="stat-bar"><div class="stat-bar-fill ${isSup ? 'is-supreme' : ''}" style="width:${statBarPct(st.atk, statMax, isSup)}%"></div></div>
          </div>
          <div class="stat-tile">
            <div class="stat-head"><span>DEF (Phòng Thủ)</span><strong class="stat-val">${fmtNum(st.def)}${delta(st.def, pet.base_def)}</strong></div>
            <div class="stat-bar"><div class="stat-bar-fill ${isSup ? 'is-supreme' : ''}" style="width:${statBarPct(st.def, statMax, isSup)}%"></div></div>
          </div>
          <div class="stat-tile">
            <div class="stat-head"><span>SPD (Tốc Độ)</span><strong class="stat-val">${fmtNum(st.spd)}${delta(st.spd, pet.base_spd)}</strong></div>
            <div class="stat-bar"><div class="stat-bar-fill ${isSup ? 'is-supreme' : ''}" style="width:${statBarPct(st.spd, statMax, isSup)}%"></div></div>
          </div>
          <div class="stat-tile">
            <div class="stat-head"><span>HP (Sinh Lực)</span><strong class="stat-val">${fmtNum(st.hp)}${delta(st.hp, pet.base_hp)}</strong></div>
            <div class="stat-bar"><div class="stat-bar-fill ${isSup ? 'is-supreme' : ''}" style="width:${statBarPct(st.hp, hpMax, isSup)}%"></div></div>
          </div>
          <div class="stat-tile full-span">
            <div class="stat-head"><span>Tổng Lực Chiến</span><strong class="stat-val">${fmtNum(st.power)}${delta(st.power, pet.base_power)}</strong></div>
            <div class="stat-bar"><div class="stat-bar-fill ${isSup ? 'is-supreme' : ''}" style="width:${statBarPct(st.power, pwrMax, isSup)}%"></div></div>
          </div>
        </div>
      </div>

      <div class="sec-block">
        <div class="sec-title"><span>Kỹ Năng Nội Tại (HAX)</span></div>
        <div class="skill-box">
          <div class="skill-name">${esc(pet.hax_skill)}</div>
          <p class="skill-desc">${highlightSkillText(pet.hax_description)}</p>
        </div>
      </div>

      ${ultHtml}
      ${genHtml}
      ${buildCosmeticsHtml(pet)}
      ${recHtml}
      ${tastesHtml}

      <div class="sec-block">
        <div class="sec-title"><span>Nguồn Sở Hữu &amp; Phân Rã (/dismantle)</span>${renderLtIcon()}</div>
        <p class="skill-desc">
          <strong>Nguồn:</strong> ${esc(pet.source_text)}<br>
          <strong>Thu hồi:</strong> ${disHtml}
        </p>
      </div>
    </div>
  `;

  document.querySelectorAll('#modal-body [data-form]').forEach((btn) => {
    btn.onclick = () => openModal('pet', pet.pet_type, btn.dataset.form);
  });
  document.getElementById('toggle-stage-frame')?.addEventListener('click', () => {
    STATE.modal.frameOverlay = !STATE.modal.frameOverlay;
    renderPetModal(pet, safeForm);
  });
  document.getElementById('open-stage-zoom')?.addEventListener('click', () => openZoom(st.img, st.title));
  document.querySelectorAll('#modal-body [data-zoom-url]').forEach((btn) => {
    btn.onclick = () => openZoom(btn.dataset.zoomUrl, btn.dataset.zoomTitle);
  });
  document.querySelectorAll('#modal-body [data-jump-equip]').forEach((btn) => {
    btn.onclick = () => openModal('equip', btn.dataset.jumpEquip, 'base');
  });
  bindCopyButtons();
}

function renderEquipModal(eq, form) {
  const safeForm = form === 'evo' && eq.evo ? 'evo' : 'base';
  STATE.modal.form = safeForm;
  const isEvo = safeForm === 'evo';
  const name = isEvo ? eq.evo.evolved_name : eq.item_name;
  const img = isEvo ? eq.evo.image_url : eq.image_url;
  const atk = isEvo ? eq.evo.bonus_atk : eq.bonus_atk;
  const def = isEvo ? eq.evo.bonus_def : eq.bonus_def;
  const spd = isEvo ? eq.evo.bonus_spd : eq.bonus_spd;
  const hp = isEvo ? eq.evo.bonus_hp : eq.bonus_hp;
  const crit = isEvo ? eq.evo.bonus_crit : eq.bonus_crit;
  const haxName = (isEvo ? eq.evo.hax_skill : eq.hax_skill) || 'Hiệu Ứng Nội Tại';
  const haxDesc = isEvo ? eq.evo.hax_description : eq.hax_description;

  const tiles = [];
  const addTile = (label, cur, base, suffix = '') => {
    if (!cur && !base) return;
    const d = cur > base ? `<span class="stat-delta">(+${fmtNum(cur - base)}${suffix})</span>` : '';
    tiles.push(`<div class="stat-tile"><div class="stat-head"><span>${label}</span><strong class="stat-val ${cur < 0 ? 'neg-stat' : ''}">${fmtSigned(cur)}${suffix}${d}</strong></div></div>`);
  };
  addTile('ATK Cộng Thêm', atk, eq.bonus_atk);
  addTile('DEF Cộng Thêm', def, eq.bonus_def);
  addTile('SPD Cộng Thêm', spd, eq.bonus_spd);
  addTile('HP Cộng Thêm', hp, eq.bonus_hp);
  addTile('Bạo Kích (CRIT)', crit, eq.bonus_crit, '%');

  document.getElementById('modal-crumb').textContent = `Pháp Bảo • /info ${eq.item_id}`;
  document.getElementById('modal-body').innerHTML = `
    <div class="modal-left">
      <div class="modal-stage">
        <div class="modal-stage-scrim"></div>
        <div class="stage-top-badges">
          ${renderElementPill(eq.element)}
          ${eq.is_unique ? '<span class="pill rar-unique_supreme">Độc Nhất</span>' : ''}
        </div>
        <img class="modal-stage-art" src="${esc(img)}" alt="${esc(name)}">
        <div class="stage-bottom-bar"><span></span><button type="button" class="stage-btn" id="open-stage-zoom">Phóng HD</button></div>
      </div>
      ${eq.evo ? `
        <div class="form-switcher-label">Chọn dạng Pháp Bảo (Phím 1 / 2)</div>
        <div class="form-switcher">
          <button type="button" class="form-btn ${!isEvo ? 'active' : ''}" data-form="base">${renderTierPill(eq.display_rarity_key, 'Bản Gốc')}</button>
          <button type="button" class="form-btn ${isEvo ? 'active' : ''}" data-form="evo">${renderTierPill('evolved_supreme', 'Chân Thần')}</button>
        </div>` : ''}
      <button type="button" class="cmd-copy-btn" data-copy-cmd="/info ${esc(eq.item_id)}">
        <span>/info ${esc(eq.item_id)}</span>
        <span>Sao chép lệnh</span>
      </button>
    </div>
    <div class="modal-right">
      <div>
        <div class="modal-badges">
          ${renderTierPill(isEvo ? 'evolved_supreme' : eq.display_rarity_key, isEvo ? 'Tối Thượng Chân Thần' : eq.rarity_label)}
          ${eq.element ? renderElementPill(eq.element) : ''}
          <span class="pill">${esc(eq.slot_label)}</span>
          <span class="pill">UID: <code>${esc(eq.item_id)}</code></span>
        </div>
        <h2 class="modal-title" id="modal-entity-title">${esc(name)}</h2>
        ${isEvo ? `<div class="modal-subtitle">Bản Gốc: ${esc(eq.item_name)}</div>` : ''}
      </div>

      <div class="sec-block">
        <div class="sec-title"><span>Chỉ Số Trang Bị</span></div>
        <div class="stat-grid">${tiles.join('') || '<div class="stat-tile">Không cộng chỉ số thô</div>'}</div>
      </div>

      <div class="sec-block">
        <div class="sec-title"><span>Hiệu Ứng Nội Tại (HAX)</span></div>
        <div class="skill-box ${isEvo ? 'is-ult' : ''}">
          <div class="skill-name">${esc(haxName)}</div>
          <p class="skill-desc">${highlightSkillText(haxDesc)}</p>
        </div>
      </div>

      <div class="sec-block">
        <div class="sec-title"><span>Nguồn Sở Hữu &amp; Phân Rã (/dismantle)</span>${renderLtIcon()}</div>
        <p class="skill-desc">
          <strong>Nguồn:</strong> ${esc(eq.source_text)}<br>
          <strong>Thu hồi:</strong> ${eq.dismantle_lt.shop ? `Mua Shop: <strong>${fmtNum(eq.dismantle_lt.shop)} LT</strong> • ` : ''}Gacha: <strong>${fmtNum(eq.dismantle_lt.gacha)} LT</strong>
        </p>
      </div>
    </div>
  `;
  document.querySelectorAll('#modal-body [data-form]').forEach((btn) => {
    btn.onclick = () => openModal('equip', eq.item_id, btn.dataset.form);
  });
  document.getElementById('open-stage-zoom')?.addEventListener('click', () => openZoom(img, name));
  bindCopyButtons();
}

function renderDomainModal(dom) {
  STATE.modal.form = 'base';
  const statTiles = [];
  if (dom.base_energy !== null) statTiles.push(`<div class="stat-tile"><div class="stat-head"><span>Linh Mạch Gốc</span><strong class="stat-val">${fmtEnergy(dom.base_energy)}</strong></div></div>`);
  if (dom.bonus_energy) statTiles.push(`<div class="stat-tile"><div class="stat-head"><span>Gia Tăng Linh Mạch</span><strong class="stat-val">+${fmtEnergy(dom.bonus_energy)}</strong></div></div>`);
  if (dom.buff_boost_pct) statTiles.push(`<div class="stat-tile"><div class="stat-head"><span>Cường Hóa Buff Vực</span><strong class="stat-val">+${Math.round(dom.buff_boost_pct * 100)}%</strong></div></div>`);
  if (dom.debuff_boost_pct) statTiles.push(`<div class="stat-tile"><div class="stat-head"><span>Cường Hóa Debuff Vực</span><strong class="stat-val">+${Math.round(dom.debuff_boost_pct * 100)}%</strong></div></div>`);
  if (dom.clash_resist_chance) statTiles.push(`<div class="stat-tile"><div class="stat-head"><span>Kháng Khắc Vực</span><strong class="stat-val">${Math.round(dom.clash_resist_chance * 100)}%</strong></div></div>`);
  if (dom.enemy_active_debuff_pierce) statTiles.push(`<div class="stat-tile"><div class="stat-head"><span>Xuyên Kháng Vực</span><strong class="stat-val">${Math.round(dom.enemy_active_debuff_pierce * 100)}%</strong></div></div>`);

  document.getElementById('modal-crumb').textContent = `${dom.kind_label} • /info ${dom.id}`;
  document.getElementById('modal-body').innerHTML = `
    <div class="modal-left">
      <div class="modal-stage">
        <div class="modal-stage-scrim"></div>
        <div class="stage-top-badges">
          ${dom.element ? renderElementPill(dom.element) : `<span class="pill">${esc(dom.kind_label)}</span>`}
          ${dom.is_unique ? '<span class="pill rar-unique_supreme">Độc Nhất</span>' : ''}
        </div>
        <img class="modal-stage-art" src="${esc(dom.image_url)}" alt="${esc(dom.name)}">
        <div class="stage-bottom-bar"><span></span><button type="button" class="stage-btn" id="open-stage-zoom">Phóng HD</button></div>
      </div>
      <button type="button" class="cmd-copy-btn" data-copy-cmd="/info ${esc(dom.id)}">
        <span>/info ${esc(dom.id)}</span>
        <span>Sao chép lệnh</span>
      </button>
    </div>
    <div class="modal-right">
      <div>
        <div class="modal-badges">
          ${renderTierPill(dom.display_rarity_key, dom.rarity_label)}
          ${dom.element ? renderElementPill(dom.element) : `<span class="pill">${esc(dom.kind_label)}</span>`}
          <span class="pill">UID: <code>${esc(dom.id)}</code></span>
        </div>
        <h2 class="modal-title" id="modal-entity-title">${esc(dom.name)}</h2>
        ${dom.matching_pet_elements?.length ? `<div class="modal-subtitle">Đồng hệ Linh Thú: ${esc(dom.matching_pet_elements.join(', '))}</div>` : ''}
      </div>

      ${statTiles.length ? `<div class="sec-block"><div class="sec-title"><span>Thông Số Lãnh Địa</span></div><div class="stat-grid">${statTiles.join('')}</div></div>` : ''}
      ${dom.buff_desc ? `<div class="sec-block"><div class="sec-title"><span>Buff Phe Mình</span></div><div class="skill-box is-buff"><p class="skill-desc">${highlightSkillText(dom.buff_desc)}</p></div></div>` : ''}
      ${dom.debuff_desc ? `<div class="sec-block"><div class="sec-title"><span>Debuff Phe Địch</span></div><div class="skill-box is-debuff"><p class="skill-desc">${highlightSkillText(dom.debuff_desc)}</p></div></div>` : ''}
      ${dom.desc ? `<div class="sec-block"><div class="sec-title"><span>Hiệu Ứng ${esc(dom.kind_label)}</span></div><div class="skill-box is-buff"><p class="skill-desc">${highlightSkillText(dom.desc)}</p></div></div>` : ''}
      ${dom.dao_ap ? `<div class="sec-block"><div class="sec-title"><span>Debuff Cấp 2 — Đạo Áp</span><span>${dom.dao_ap.duration_turns} hiệp</span></div><div class="skill-box is-ult"><p class="skill-desc">${highlightSkillText(dom.dao_ap.label)}</p></div></div>` : ''}

      <div class="sec-block">
        <div class="sec-title"><span>Nguồn Sở Hữu &amp; Phân Rã (/dismantle)</span>${renderLtIcon()}</div>
        <p class="skill-desc">
          <strong>Nguồn:</strong> ${esc(dom.source_text)}<br>
          <strong>Thu hồi:</strong> ${dom.dismantle_lt ? `<strong>${fmtNum(dom.dismantle_lt)} LT</strong>` : 'Không thể phân rã (Độc Bản)'}
        </p>
      </div>
    </div>
  `;
  document.getElementById('open-stage-zoom')?.addEventListener('click', () => openZoom(dom.image_url, dom.name));
  bindCopyButtons();
}

function bindCopyButtons() {
  document.querySelectorAll('[data-copy-cmd]').forEach((btn) => {
    btn.onclick = () => {
      navigator.clipboard?.writeText(btn.dataset.copyCmd);
      showToast(`Đã sao chép: ${btn.dataset.copyCmd}`);
    };
  });
}

async function openModal(kind, id, form = 'base') {
  await ensureIcons();
  if (kind === 'pet') await ensurePets();
  if (kind === 'equip') await ensureEquipment();
  if (kind === 'domain') await ensureDomains();

  STATE.modal.open = true;
  STATE.modal.kind = kind;
  STATE.modal.id = id;
  STATE.modal.form = form;

  const backdrop = document.getElementById('info-modal');
  backdrop.classList.remove('hidden');

  if (kind === 'pet') {
    const pet = STATE.pets.find((p) => p.pet_type === id);
    if (!pet) return closeModal();
    if (!STATE.quanli) fetchJsonOnce('quanli', 'quanli_shops.json').then((q) => { STATE.quanli = q; if (STATE.modal.open && STATE.modal.id === id) renderPetModal(pet, form); }).catch(() => {});
    if (!STATE.equipment.length) ensureEquipment().then(() => { if (STATE.modal.open && STATE.modal.id === id) renderPetModal(pet, form); }).catch(() => {});
    renderPetModal(pet, form);
  } else if (kind === 'equip') {
    const eq = STATE.equipment.find((e) => e.item_id === id);
    if (!eq) return closeModal();
    renderEquipModal(eq, form);
  } else if (kind === 'domain') {
    const dom = STATE.domains.find((d) => d.id === id);
    if (!dom) return closeModal();
    renderDomainModal(dom);
  }

  const hashForm = STATE.modal.form && STATE.modal.form !== 'base' ? `&form=${STATE.modal.form}` : '';
  history.replaceState(null, '', `#${kind}=${encodeURIComponent(id)}${hashForm}`);
}

function closeModal() {
  STATE.modal.open = false;
  document.getElementById('info-modal')?.classList.add('hidden');
  closeZoom();
  history.replaceState(null, '', `#${STATE.tab}`);
}

function stepModal(dir) {
  if (!STATE.modal.open) return;
  const k = STATE.modal.kind;
  const list = k === 'pet' ? (STATE.filtered.pets.length ? STATE.filtered.pets : STATE.pets)
    : k === 'equip' ? (STATE.filtered.equipment.length ? STATE.filtered.equipment : STATE.equipment)
    : (STATE.filtered.domains.length ? STATE.filtered.domains : STATE.domains);
  const keyFn = k === 'pet' ? (x) => x.pet_type : k === 'equip' ? (x) => x.item_id : (x) => x.id;
  const idx = list.findIndex((x) => keyFn(x) === STATE.modal.id);
  if (idx < 0 || !list.length) return;
  const next = list[(idx + dir + list.length) % list.length];
  openModal(k, keyFn(next), 'base');
}

/* ---------- Compare Tab ---------- */
function renderCompareInit() {
  const aSel = document.getElementById('cmpA');
  const bSel = document.getElementById('cmpB');
  const aSearch = document.getElementById('cmpA-search');
  const bSearch = document.getElementById('cmpB-search');
  if (!aSel || !bSel) return;

  const fill = (sel, query, curVal) => {
    const toks = normText(query).split(' ').filter(Boolean);
    const items = STATE.pets.filter((p) => !toks.length || toks.every((t) => p._blob.includes(t)));
    sel.innerHTML = items.map((p) => `<option value="${esc(p.pet_type)}">${esc(p.pet_name)} (${esc(p.element)})</option>`).join('');
    if (items.some((p) => p.pet_type === curVal)) sel.value = curVal;
    else if (items[0]) sel.value = items[0].pet_type;
  };

  if (!aSel.options.length) {
    fill(aSel, '', STATE.cmp.aId);
    fill(bSel, '', STATE.cmp.bId);
    const pickBest = (id) => { const p = STATE.pets.find((x) => x.pet_type === id); return p?.hn ? 'hn' : p?.evo ? 'evo' : 'base'; };
    aSearch.oninput = () => { fill(aSel, aSearch.value, aSel.value); STATE.cmp.aId = aSel.value; STATE.cmp.aForm = pickBest(aSel.value); renderCompareBoard(); };
    bSearch.oninput = () => { fill(bSel, bSearch.value, bSel.value); STATE.cmp.bId = bSel.value; STATE.cmp.bForm = pickBest(bSel.value); renderCompareBoard(); };
    aSel.onchange = () => { STATE.cmp.aId = aSel.value; STATE.cmp.aForm = pickBest(aSel.value); renderCompareBoard(); };
    bSel.onchange = () => { STATE.cmp.bId = bSel.value; STATE.cmp.bForm = pickBest(bSel.value); renderCompareBoard(); };
    document.getElementById('cmp-swap').onclick = () => {
      [STATE.cmp.aId, STATE.cmp.bId] = [STATE.cmp.bId, STATE.cmp.aId];
      [STATE.cmp.aForm, STATE.cmp.bForm] = [STATE.cmp.bForm, STATE.cmp.aForm];
      fill(aSel, aSearch.value, STATE.cmp.aId);
      fill(bSel, bSearch.value, STATE.cmp.bId);
      renderCompareBoard();
    };
  }
  renderCompareBoard();
}

function renderCompareBoard() {
  const out = document.getElementById('cmp-out');
  if (!out) return;
  const pa = STATE.pets.find((p) => p.pet_type === STATE.cmp.aId) || STATE.pets[0];
  const pb = STATE.pets.find((p) => p.pet_type === STATE.cmp.bId) || STATE.pets[1];
  if (!pa || !pb) return;

  const sa = getPetFormStats(pa, STATE.cmp.aForm);
  const sb = getPetFormStats(pb, STATE.cmp.bForm);

  const renderFormRow = (elId, pet, curForm, side) => {
    const el = document.getElementById(elId);
    if (!el) return;
    const forms = [['base', 'Bản Gốc']];
    if (pet.evo) forms.push(['evo', 'Chân Thần']);
    if (pet.hn) forms.push(['hn', 'Hồn Nguyên']);
    el.innerHTML = forms
      .map(([f, lbl]) => `<button type="button" class="kind-pill ${curForm === f ? 'active' : ''}" data-side="${side}" data-f="${f}">${lbl}</button>`)
      .join('');
    el.querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        if (side === 'a') STATE.cmp.aForm = b.dataset.f;
        else STATE.cmp.bForm = b.dataset.f;
        renderCompareBoard();
      };
    });
  };
  renderFormRow('cmpA-forms', pa, STATE.cmp.aForm, 'a');
  renderFormRow('cmpB-forms', pb, STATE.cmp.bForm, 'b');

  const diffTag = (v1, v2) => {
    const d = v1 - v2;
    if (!d) return '';
    return d > 0 ? `<span class="cmp-delta-pos">(+${fmtNum(d)})</span>` : `<span class="cmp-delta-neg">(${fmtNum(d)})</span>`;
  };

  const cardSide = (pet, st, other, form) => `
    <div class="sec-block">
      <div class="card-top">
        <div class="card-top-left">${renderElementPill(pet.element)}${renderTierPill(st.rarityKey, st.rarityLabel)}</div>
        <button type="button" class="btn-ghost btn-sm" data-open-kind="pet" data-open-id="${esc(pet.pet_type)}" data-open-form="${form}">Mở /info</button>
      </div>
      <div class="card-stage ${pet.hn && pet.cosmetics?.outer_ring_url ? 'has-hn-ring' : ''}" style="max-width:260px;margin:0 auto 12px">
        <img class="card-art ${pet.pet_type === 'cuu_vi_hong_ho' && form !== 'hn' ? 'art-tight-fit' : ''}" src="${esc(st.img)}" alt="${esc(st.title)}">
        ${pet.hn && pet.cosmetics?.outer_ring_url ? `<img class="hn-outer-ring" src="${esc(pet.cosmetics.outer_ring_url)}" alt="">` : ''}
      </div>
      <h3 class="card-title" style="text-align:center;font-size:19px">${esc(st.title)}</h3>
      <div class="stat-grid" style="margin:12px 0">
        <div class="stat-tile"><div class="stat-head"><span>ATK</span><strong class="stat-val">${fmtNum(st.atk)} ${diffTag(st.atk, other.atk)}</strong></div></div>
        <div class="stat-tile"><div class="stat-head"><span>DEF</span><strong class="stat-val">${fmtNum(st.def)} ${diffTag(st.def, other.def)}</strong></div></div>
        <div class="stat-tile"><div class="stat-head"><span>SPD</span><strong class="stat-val">${fmtNum(st.spd)} ${diffTag(st.spd, other.spd)}</strong></div></div>
        <div class="stat-tile"><div class="stat-head"><span>HP</span><strong class="stat-val">${fmtNum(st.hp)} ${diffTag(st.hp, other.hp)}</strong></div></div>
        <div class="stat-tile full-span"><div class="stat-head"><span>Lực Chiến</span><strong class="stat-val">${fmtNum(st.power)} ${diffTag(st.power, other.power)}</strong></div></div>
      </div>
      <div class="skill-box" style="margin-bottom:10px"><div class="skill-name">HAX: ${esc(pet.hax_skill)}</div><p class="skill-desc">${highlightSkillText(pet.hax_description)}</p></div>
      ${st.ultimate ? `<div class="skill-box is-ult" style="margin-bottom:10px"><div class="skill-name">Ultimate: ${esc(st.ultimate.name)}</div><p class="skill-desc">${highlightSkillText(st.ultimate.desc)}</p></div>` : ''}
      ${pet.genesis ? `<div class="skill-box is-genesis"><div class="skill-name">Genesis: ${esc(pet.genesis.name)}</div><p class="skill-desc">${highlightSkillText(pet.genesis.desc)}</p></div>` : ''}
    </div>`;

  out.innerHTML = cardSide(pa, sa, sb, STATE.cmp.aForm) + cardSide(pb, sb, sa, STATE.cmp.bForm);
}

/* ---------- /quanli/ Page ---------- */
function getCurrentVnSeasonId() {
  const epoch = Date.UTC(2026, 0, 5, 0, 0, 0);
  const nowVn = Date.now() + 7 * 3600 * 1000;
  const weekIdx = Math.max(0, Math.floor((nowVn - epoch) / (7 * 86400 * 1000)));
  return ['spring', 'summer', 'autumn', 'winter'][weekIdx % 4];
}

function renderQuanli() {
  const { shops, seasons, ranks } = STATE.quanli;
  const shopNameMap = Object.fromEntries(shops.map((s) => [s.shop_id, s]));

  // 1. Seasons
  let activeSeasonId = getCurrentVnSeasonId();
  const sTabs = document.getElementById('ql-season-tabs');
  const sBanner = document.getElementById('ql-season-banner');
  const drawSeason = () => {
    const se = seasons.find((x) => x.season_id === activeSeasonId) || seasons[0];
    sTabs.innerHTML = seasons
      .map((x) => `<button type="button" class="kind-pill ${x.season_id === se.season_id ? 'active' : ''}" data-se="${esc(x.season_id)}">${esc(x.short_name)}</button>`)
      .join('');
    sTabs.querySelectorAll('button').forEach((b) => {
      b.onclick = () => { activeSeasonId = b.dataset.se; drawSeason(); };
    });
    const hotShops = [...shops].sort((a, b) => (b.seasons?.[se.season_id] || 1) - (a.seasons?.[se.season_id] || 1)).slice(0, 4);
    sBanner.innerHTML = `
      <div class="season-banner-card">
        <img class="season-banner-img" src="${esc(se.banner_url)}" alt="${esc(se.name)}">
        <div class="season-banner-overlay">
          <h3 style="margin:0 0 6px;font-family:var(--font-display)">${esc(se.name)}</h3>
          <p style="margin:0 0 10px;color:var(--text-secondary);font-size:13.5px">${esc(se.desc)}</p>
          <div class="chip-link-row">
            ${hotShops.map((sh) => `<span class="chip-link"><img src="${esc(sh.icon_url)}" alt=""><span>${esc(sh.name)} (${sh.seasons[se.season_id]}x)</span></span>`).join('')}
          </div>
        </div>
      </div>`;
  };
  drawSeason();

  // 2. 12 Shops
  const shopsEl = document.getElementById('ql-shops');
  shopsEl.innerHTML = shops
    .map((s) => `
      <article class="card">
        <div class="shop-head">
          <img class="shop-icon" src="${esc(s.icon_url)}" alt="${esc(s.name)}" loading="lazy">
          <div>
            <h3 class="card-title" style="margin:0">${esc(s.name)}</h3>
            <span class="pill rar-mythic" style="margin-top:4px">${esc(s.vip_affinity_label)}</span>
          </div>
        </div>
        <div class="season-heat">
          ${['spring', 'summer', 'autumn', 'winter'].map((k, idx) => {
            const m = s.seasons?.[k] || 1;
            const cls = m >= 1.15 ? 'is-hot' : m <= 0.9 ? 'is-cold' : '';
            return `<div class="heat-cell ${cls}"><div>${['Xuân', 'Hạ', 'Thu', 'Đông'][idx]}</div><strong>${m.toFixed(2)}x</strong></div>`;
          }).join('')}
        </div>
        <div class="shop-desc-group">
          <p class="card-dom-line"><strong style="color:#34d399">Thuận:</strong> ${esc(s.strong_desc)}</p>
          <p class="card-dom-line"><strong style="color:#fb7185">Kỵ:</strong> ${esc(s.weak_desc)}</p>
        </div>
        <button type="button" class="btn-ghost btn-sm shop-cta-btn" data-filter-shop="${esc(s.shop_id)}">Xem khách ưa quán này</button>
      </article>`)
    .join('');

  // 3. 5 Ranks
  document.getElementById('ql-ranks').innerHTML = ranks
    .map((rk) => {
      const p = rk.probs || {};
      const segs = [
        ['#94a3b8', p.common],
        ['#38bdf8', p.rare],
        ['#a855f7', p.epic],
        ['#fbbf24', p.mythic],
        ['#f43f5e', p.unique_supreme],
        ['#ec4899', (p.kemo_vip || 0) + (p.hon_nguyen_vip || 0)],
      ].filter((x) => x[1] > 0);
      return `
      <article class="card">
        <div class="rank-head">
          <img class="rank-crest" src="${esc(rk.icon_url)}" alt="${esc(rk.name)}" loading="lazy">
          <div>
            <h3 class="card-title" style="margin:0">${esc(rk.name)}</h3>
            <div class="card-sub" style="margin:2px 0 0">Tổng cấp ≥ ${rk.min_sum} • Danh tiếng ≥ ${rk.min_rep}</div>
          </div>
        </div>
        <div class="prob-bar">${segs.map(([col, pct]) => `<div style="width:${pct}%;background:${col}" title="${pct}%"></div>`).join('')}</div>
        <p class="card-dom-line"><strong>Thưởng cấp:</strong> ${esc(rk.bonus_desc)} • VIP Thú Nhân/HN: <strong>${(p.kemo_vip || 0) + (p.hon_nguyen_vip || 0)}%</strong>${rk.fuyumi_cameo_pct ? ` • Cameo Fuyumi: <strong>${rk.fuyumi_cameo_pct}%</strong>` : ''}</p>
      </article>`;
    })
    .join('');

  // 4. 231 Pet Tastes
  const tQ = document.getElementById('ql-taste-q');
  const tShop = document.getElementById('ql-taste-shop');
  const tSp = document.getElementById('ql-taste-species');
  shops.forEach((s) => tShop.insertAdjacentHTML('beforeend', `<option value="${esc(s.shop_id)}">${esc(s.name)}</option>`));
  Object.entries(STATE.quanli.species_labels || {}).forEach(([k, v]) => tSp.insertAdjacentHTML('beforeend', `<option value="${esc(k)}">${esc(v)}</option>`));

  const drawTastes = () => {
    const qToks = normText(tQ.value).split(' ').filter(Boolean);
    const shF = tShop.value;
    const spF = tSp.value;
    const rows = STATE.tastes.filter((t) => {
      const shopSearch = [...(t.favorite_shops || []), t.staple_shop].filter(Boolean).map((id) => normText(shopNameMap[id]?.name || '')).join(' ');
      if (qToks.length && !qToks.every((tok) => (t._blob + ' ' + shopSearch).includes(tok))) return false;
      if (shF && t.staple_shop !== shF && !(t.favorite_shops || []).includes(shF)) return false;
      if (spF && t.species_tag !== spF) return false;
      return true;
    });
    const slice = rows.slice(0, STATE.limits.tastes);
    renderSummary('ql-taste-summary', slice.length, rows.length, STATE.tastes.length, [], () => {});
    const out = document.getElementById('ql-taste-out');
    out.innerHTML = slice
      .map((t) => `
      <article class="card">
        <div class="card-top">
          <div class="card-top-left">${renderElementPill(t.element)}${renderTierPill(t.display_rarity_key, t.rarity_label)}</div>
        </div>
        <div class="shop-head" style="margin-top:4px">
          <img class="shop-icon" src="${esc(t.image_url)}" alt="${esc(t.pet_name)}" loading="lazy">
          <div>
            <h4 class="card-title" style="margin:0">${esc(t.pet_name)}</h4>
            <div class="card-sub" style="margin:2px 0 0">${esc(t.species_label)}</div>
          </div>
        </div>
        ${t.staple_shop ? `<p class="card-dom-line"><strong style="color:#fbbf24">Quán ruột:</strong> ${esc(shopNameMap[t.staple_shop]?.name || t.staple_shop)}</p>` : ''}
        <p class="card-dom-line"><strong style="color:#34d399">Ưa thích:</strong> ${esc((t.favorite_shops || []).map((id) => shopNameMap[id]?.short_name || id).join(', ') || 'Không có')}</p>
        <p class="card-dom-line"><strong style="color:#fb7185">Kỵ:</strong> ${esc((t.hated_shops || []).map((id) => shopNameMap[id]?.short_name || id).join(', ') || 'Không có')}</p>
      </article>`)
      .join('');
    renderPager(
      'ql-taste-pager',
      slice.length,
      rows.length,
      () => { STATE.limits.tastes += 36; drawTastes(); },
      () => { STATE.limits.tastes = rows.length; drawTastes(); }
    );
  };
  tQ.oninput = () => { STATE.limits.tastes = 36; drawTastes(); };
  tShop.onchange = () => { STATE.limits.tastes = 36; drawTastes(); };
  tSp.onchange = () => { STATE.limits.tastes = 36; drawTastes(); };
  shopsEl.querySelectorAll('[data-filter-shop]').forEach((b) => {
    b.onclick = () => {
      tShop.value = b.dataset.filterShop;
      STATE.limits.tastes = 36;
      drawTastes();
      document.getElementById('ql-taste-section')?.scrollIntoView({ behavior: 'smooth' });
    };
  });
  drawTastes();

  // 5. Exact Ver 2.0 ROI Calculator
  const eco = STATE.quanli.economy;
  const multSel = document.getElementById('roi-mult');
  const multEntries = [
    ['Phàm Phẩm (1.00x)', 1.0, false],
    ['Linh Phẩm (1.15x)', 1.15, false],
    ['Tiên Phẩm (1.32x)', 1.32, false],
    ['Thần Thoại (1.55x)', 1.55, false],
    ['Tối Thượng Độc Nhất (1.85x)', 1.85, false],
    ['Thú Nhân Độc Nhất (2.00x)', 2.0, false],
    ['Chân Thần (2.15x)', 2.15, false],
    ['Chân Thần Thú Nhân (2.32x)', 2.32, false],
    ['Hồn Nguyên (2.45x)', 2.45, true],
    ['Hồn Nguyên Thú Nhân (2.65x)', 2.65, true],
  ];
  multSel.innerHTML = multEntries.map(([lbl, v, isHn], idx) => `<option value="${v}" data-hn="${isHn ? '1' : '0'}" ${idx === 6 ? 'selected' : ''}>${lbl}</option>`).join('');
  const rkSel = document.getElementById('roi-rank');
  rkSel.innerHTML = ranks.map((r, i) => `<option value="${1 + i * 0.05}">${esc(r.name)}</option>`).join('');

  const calcRoi = () => {
    const E = Number(document.getElementById('roi-e').value || 5);
    const R = Number(document.getElementById('roi-r').value || 5);
    const C = Number(document.getElementById('roi-c').value || 5);
    document.getElementById('roi-e-val').textContent = E;
    document.getElementById('roi-r-val').textContent = R;
    document.getElementById('roi-c-val').textContent = C;

    const slots = Number(document.getElementById('roi-slots').value || 4);
    const petMult = Number(multSel.value || 2.15);
    const isHn = multSel.selectedOptions[0]?.dataset?.hn === '1';
    const rankMult = Number(rkSel.value || 1);
    const seasonMult = Number(document.getElementById('roi-season').value || 1);

    const visitors = 12 + (4 * (E - 1)) / 9;
    const avgTicket = 92.4 + (73.205 * (R - 1)) / 9;
    const lvBonus = 1 + 0.25 * ((E + R + C - 3) / 27);
    const perShopDay = visitors * avgTicket * lvBonus * petMult * rankMult * seasonMult;
    const totalDay = Math.round(perShopDay * slots);
    const totalWeek = totalDay * 7;
    const capHours = Math.round((8 + (16 * (C - 1)) / 9) * (isHn ? 1.5 : 1) * 10) / 10;

    const slotCost = (eco.slot_unlocks || []).slice(0, slots).reduce((a, b) => a + Number(b?.cost_lt ?? b ?? 0), 0);
    const axisCost = (lv) => (eco.upgrade_step_costs || []).slice(0, Math.max(0, lv - 1)).reduce((a, b) => a + Number(b || 0), 0);
    const totalInvest = slotCost + slots * (axisCost(E) + axisCost(R) + axisCost(C));
    const paybackDays = totalDay > 0 ? Math.ceil(totalInvest / totalDay) : 0;

    document.getElementById('roi-out').innerHTML = `
      <div class="roi-kpi"><span>Thu nhập / ngày (${slots} quán)</span><strong>${renderLtIcon()}${fmtNum(totalDay)} LT</strong></div>
      <div class="roi-kpi"><span>Thu nhập / tuần</span><strong>${renderLtIcon()}${fmtNum(totalWeek)} LT</strong></div>
      <div class="roi-kpi"><span>Giới hạn tích trữ</span><strong>${capHours} giờ</strong></div>
      <div class="roi-kpi"><span>Tổng vốn mở &amp; nâng cấp</span><strong>${renderLtIcon()}${fmtNum(totalInvest)} LT</strong></div>
      <div class="roi-kpi"><span>Thời gian hoàn vốn (ROI)</span><strong>${paybackDays} ngày</strong></div>
    `;
  };
  ['roi-e', 'roi-r', 'roi-c', 'roi-slots', 'roi-mult', 'roi-rank', 'roi-season'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', calcRoi);
    document.getElementById(id)?.addEventListener('change', calcRoi);
  });
  calcRoi();
}

/* ---------- Hash Routing & Event Wiring ---------- */
function handleHashRoute() {
  const h = location.hash.replace(/^#/, '');
  if (!h) {
    setTab('pets', false);
    return;
  }
  const params = new URLSearchParams(h);
  if (params.has('pet')) {
    setTab('pets', false);
    openModal('pet', params.get('pet'), params.get('form') || 'base');
    return;
  }
  if (params.has('equip')) {
    setTab('equipment', false);
    openModal('equip', params.get('equip'), params.get('form') || 'base');
    return;
  }
  if (params.has('domain')) {
    setTab('domains', false);
    openModal('domain', params.get('domain'), 'base');
    return;
  }
  if (['pets', 'equipment', 'domains', 'compare'].includes(h)) {
    setTab(h, false);
  }
}

async function boot() {
  initCursorLightTrail();
  await ensureIcons();

  if (document.getElementById('quanli-app')) {
    await ensureQuanli();
    renderQuanli();
    return;
  }

  // Wire Main Wiki events
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.onclick = () => setTab(b.dataset.tab);
  });
  document.querySelectorAll('[data-jump-tab]').forEach((b) => {
    b.onclick = () => setTab(b.dataset.jumpTab);
  });

  const debounced = (fn) => {
    let t;
    return () => {
      clearTimeout(t);
      t = setTimeout(fn, 90);
    };
  };

  document.getElementById('pet-q')?.addEventListener('input', debounced(() => { STATE.limits.pets = 36; renderPets(); }));
  ['pet-el', 'pet-rar', 'pet-evo', 'pet-species', 'pet-sort', 'pet-view-form'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => { STATE.limits.pets = 36; renderPets(); });
  });

  document.getElementById('eq-q')?.addEventListener('input', debounced(() => { STATE.limits.equipment = 36; renderEquipment(); }));
  ['eq-slot', 'eq-el', 'eq-rar', 'eq-evo', 'eq-sort'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => { STATE.limits.equipment = 36; renderEquipment(); });
  });

  document.getElementById('dom-q')?.addEventListener('input', debounced(() => { STATE.limits.domains = 36; renderDomains(); }));
  ['dom-el', 'dom-rar', 'dom-feat', 'dom-sort'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => { STATE.limits.domains = 36; renderDomains(); });
  });
  document.querySelectorAll('#dom-kind-pills .kind-pill').forEach((b) => {
    b.onclick = () => { STATE.domKind = b.dataset.kind; syncKindPills(); STATE.limits.domains = 36; renderDomains(); };
  });

  // Delegated card click / keyboard open
  document.addEventListener('click', (ev) => {
    const card = ev.target.closest('[data-open-kind]');
    if (card) {
      openModal(card.dataset.openKind, card.dataset.openId, card.dataset.openForm || 'base');
    }
  });
  document.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      const inputId = STATE.tab === 'equipment' ? 'eq-q' : STATE.tab === 'domains' ? 'dom-q' : STATE.tab === 'compare' ? 'cmpA-search' : 'pet-q';
      document.getElementById(inputId)?.focus();
      return;
    }
    if (ev.key === 'Escape') {
      const zm = document.getElementById('hd-zoom-modal');
      if (zm && !zm.classList.contains('hidden')) closeZoom();
      else if (STATE.modal.open) closeModal();
      return;
    }
    if (!STATE.modal.open) return;
    if (ev.key === 'ArrowLeft') stepModal(-1);
    else if (ev.key === 'ArrowRight') stepModal(1);
    else if (ev.key.toLowerCase() === 'z') {
      document.getElementById('open-stage-zoom')?.click();
    } else if (['1', '2', '3'].includes(ev.key)) {
      const formMap = { 1: 'base', 2: 'evo', 3: 'hn' };
      const btn = document.querySelector(`#modal-body [data-form="${formMap[ev.key]}"]`);
      btn?.click();
    }
  });

  document.getElementById('modal-close')?.addEventListener('click', closeModal);
  document.getElementById('modal-prev')?.addEventListener('click', () => stepModal(-1));
  document.getElementById('modal-next')?.addEventListener('click', () => stepModal(1));
  document.getElementById('modal-share')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(location.href);
    showToast('Đã sao chép liên kết trực tiếp!');
  });
  document.getElementById('info-modal')?.addEventListener('click', (ev) => {
    if (ev.target.id === 'info-modal') closeModal();
  });
  document.getElementById('zoom-close')?.addEventListener('click', closeZoom);
  document.getElementById('hd-zoom-modal')?.addEventListener('click', (ev) => {
    if (ev.target.id === 'hd-zoom-modal') closeZoom();
  });

  await ensurePets();
  handleHashRoute();

  // Idle-prefetch remaining split JSONs for instant tab switching
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 350));
  idle(() => {
    ensureEquipment().catch(() => {});
    ensureDomains().catch(() => {});
    fetchJsonOnce('quanli', 'quanli_shops.json').then((q) => { STATE.quanli = q; }).catch(() => {});
  });
}

async function bootPortalExtras() {
  const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const page = document.body?.dataset?.portalPage || '';
  const dataBase = page ? '../data' : './data';
  const loadJson = async (name) => {
    const res = await fetch(`${dataBase}/${name}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };

  // Codex Tabs: Roles & Frames on index.html
  const rolesGrid = document.getElementById('roles-grid');
  const framesGrid = document.getElementById('frames-grid');
  if (rolesGrid || framesGrid) {
    let rcData = null;
    const ensureRc = async () => {
      if (!rcData) rcData = await loadJson('roles_cosmetics.json');
      return rcData;
    };
    const renderRoles = async () => {
      if (!rolesGrid) return;
      const data = await ensureRc();
      const q = (document.getElementById('roles-q')?.value || '').trim().toLowerCase();
      const items = (data.roles || []).filter((r) => !q || `${r.name} ${r.discord_perms} ${r.description}`.toLowerCase().includes(q));
      rolesGrid.innerHTML = items.map((r) => `
        <article class="portal-card">
          <div class="portal-card-head"><h3>${esc(r.name)}</h3><span class="portal-badge">${esc(r.rarity_label || r.rarity_key)}</span></div>
          <p class="portal-muted">${esc(r.discord_perms)}</p>
          <div class="portal-tags">
            ${r.chat_exp_pct ? `<span>Chat EXP +${r.chat_exp_pct}%</span>` : ''}
            ${r.voice_exp_pct ? `<span>Voice EXP +${r.voice_exp_pct}%</span>` : ''}
            ${r.lt_bonus_pct ? `<span>LT +${r.lt_bonus_pct}%</span>` : ''}
            ${r.luck_pct ? `<span>Luck +${r.luck_pct}%</span>` : ''}
          </div>
        </article>`).join('') || '<p class="portal-muted">Không tìm thấy Role phù hợp.</p>';
    };
    const renderFrames = async () => {
      if (!framesGrid) return;
      const data = await ensureRc();
      const q = (document.getElementById('frames-q')?.value || '').trim().toLowerCase();
      const items = (data.frames || []).filter((f) => !q || `${f.name} ${f.rarity} ${f.description}`.toLowerCase().includes(q));
      framesGrid.innerHTML = items.map((f) => `
        <article class="codex-card">
          <div class="card-art">${f.image_url ? `<img src="${esc(f.image_url)}" alt="${esc(f.name)}" loading="lazy">` : '<div class="portal-placeholder">Frame</div>'}</div>
          <div class="card-body">
            <h3 class="card-title">${esc(f.name)}</h3>
            <p class="card-sub">${esc(f.rarity)} ${f.price ? `• ${Number(f.price).toLocaleString('vi-VN')} LT` : ''}</p>
            <p class="portal-muted">${esc(f.description)}</p>
          </div>
        </article>`).join('') || '<p class="portal-muted">Không tìm thấy Khung phù hợp.</p>';
    };
    document.querySelectorAll('.tab-btn[data-tab="roles"]').forEach((b) => b.addEventListener('click', renderRoles));
    document.querySelectorAll('.tab-btn[data-tab="frames"]').forEach((b) => b.addEventListener('click', renderFrames));
    document.getElementById('roles-q')?.addEventListener('input', renderRoles);
    document.getElementById('frames-q')?.addEventListener('input', renderFrames);
  }

  if (page === 'guides') {
    const [guides, changelogs] = await Promise.all([loadJson('guides.json'), loadJson('changelogs.json')]);
    const root = document.getElementById('guides-root');
    if (root) {
      root.innerHTML = (guides.categories || []).map((c) => `
        <article class="portal-card" id="${esc(c.id)}">
          <div class="portal-card-head"><h2>${esc(c.title)}</h2><span class="portal-badge">${esc(c.badge)}</span></div>
          <p>${esc(c.summary)}</p>
          ${c.image_url ? `<img class="portal-guide-img" src="${esc(c.image_url)}" alt="${esc(c.title)}" loading="lazy">` : ''}
          ${(c.steps || []).length ? `<div class="portal-steps">${c.steps.map((s) => `<div class="portal-step"><strong>${esc(s.label)}</strong><p>${esc(s.detail)}</p></div>`).join('')}</div>` : ''}
          ${(c.maps || []).length ? `<div class="portal-grid">${c.maps.map((m) => `<div class="portal-mini-card">${m.image_url ? `<img src="${esc(m.image_url)}" alt="${esc(m.name)}" loading="lazy">` : ''}<strong>${esc(m.name)}</strong><span>Lv.${m.min_level}+ • ${m.duration_hours}h</span></div>`).join('')}</div>` : ''}
        </article>`).join('');
    }
    const clRoot = document.getElementById('changelogs-root');
    if (clRoot) {
      clRoot.innerHTML = (changelogs.items || []).map((cl) => `
        <article class="portal-card">
          <div class="portal-card-head"><h3>v${esc(cl.version)} — ${esc(cl.title)}</h3><span class="portal-badge">${esc(cl.released_at)}</span></div>
          <p>${esc(cl.summary)}</p>
          ${cl.ack_reward_summary ? `<p class="portal-tags"><span>Quà /updates: ${esc(cl.ack_reward_summary)}</span></p>` : ''}
        </article>`).join('');
    }
  } else if (page === 'glossary') {
    const glossary = await loadJson('glossary.json');
    const elRoot = document.getElementById('elements-root');
    if (elRoot) {
      elRoot.innerHTML = (glossary.elements || []).map((e) => `
        <article class="portal-card">
          <div class="portal-card-head"><h3>${esc(e.name)}</h3><span class="portal-badge">${esc(e.group)}</span></div>
          <p><strong>Khắc chế:</strong> ${esc(e.beats)} • <strong>Yếu trước:</strong> ${esc(e.weak_to)}</p>
          <p class="portal-muted">${esc(e.note)}</p>
        </article>`).join('');
    }
    const gRoot = document.getElementById('glossary-root');
    const renderTerms = () => {
      if (!gRoot) return;
      const q = (document.getElementById('glossary-search')?.value || '').trim().toLowerCase();
      const list = (glossary.terms || []).filter((t) => !q || `${t.title} ${t.category} ${t.summary}`.toLowerCase().includes(q));
      gRoot.innerHTML = list.map((t) => `
        <article class="portal-card" id="${esc(t.id)}">
          <div class="portal-card-head"><h3>${esc(t.title)}</h3><span class="portal-badge">${esc(t.category)}</span></div>
          <p>${esc(t.summary)}</p>
        </article>`).join('') || '<p class="portal-muted">Không tìm thấy thuật ngữ phù hợp.</p>';
    };
    document.getElementById('glossary-search')?.addEventListener('input', renderTerms);
    renderTerms();
  } else if (page === 'commands') {
    const cmdData = await loadJson('commands.json');
    const cmds = cmdData.commands || [];
    const sel = document.getElementById('commands-group');
    if (sel) {
      const groups = [...new Set(cmds.map((c) => c.group))];
      groups.forEach((g) => {
        const opt = document.createElement('option');
        opt.value = g;
        opt.textContent = g;
        sel.appendChild(opt);
      });
    }
    const cRoot = document.getElementById('commands-root');
    const renderCmds = () => {
      if (!cRoot) return;
      const q = (document.getElementById('commands-search')?.value || '').trim().toLowerCase();
      const g = sel?.value || '';
      const list = cmds.filter((c) => (!g || c.group === g) && (!q || `${c.name} ${c.usage} ${c.description}`.toLowerCase().includes(q)));
      cRoot.innerHTML = list.map((c) => `
        <article class="portal-card">
          <div class="portal-card-head"><h3><code>${esc(c.name)}</code></h3><span class="portal-badge">${esc(c.group)}</span></div>
          <p class="portal-code-row"><code>${esc(c.usage)}</code> <button type="button" class="btn-ghost btn-sm portal-copy-btn" data-copy="${esc(c.usage)}">Sao chép</button></p>
          <p>${esc(c.description)}</p>
          <a class="portal-link" href="..${esc(c.guide)}">Xem hướng dẫn chi tiết</a>
        </article>`).join('') || '<p class="portal-muted">Không tìm thấy lệnh phù hợp.</p>';
      cRoot.querySelectorAll('.portal-copy-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          navigator.clipboard?.writeText(btn.dataset.copy || '');
          btn.textContent = 'Đã chép';
          setTimeout(() => { btn.textContent = 'Sao chép'; }, 1200);
        });
      });
    };
    document.getElementById('commands-search')?.addEventListener('input', renderCmds);
    sel?.addEventListener('change', renderCmds);
    renderCmds();
  }
}

boot();
bootPortalExtras().catch(() => {});
