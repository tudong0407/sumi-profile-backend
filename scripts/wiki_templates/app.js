/* SuMi Codex Ver 2.7 — Pure HTML/CSS Interactive Wiki, Smart Search, 5-Tab Guides Hub, Commands Quick-Start, /quanli Parity, Unique Owners & /me */
const API_BASE = 'https://api.thodong.com';

const STATE = {
  icons: null,
  pets: [],
  equipment: [],
  domains: [],
  phapTuong: null,
  quanli: null,
  tastes: [],
  fishing: null,
  metaV30: null,
  metaFilters: { form: 'hon_nguyen', faction: '', element: '', onlyNew: false, sort: 'rank', q: '', allQ: '', allFaction: '', allExpanded: false },
  metaRenderedRows: [],
  _modalWired: false,
  tab: 'pets',
  domKind: '',
  petSpeciesPill: '',
  uniqueOwners: null,
  limits: { pets: 36, equipment: 36, domains: 36, tastes: 36, fish: 40 },
  filtered: { pets: [], equipment: [], domains: [], tastes: [], fish: [] },
  modal: { open: false, kind: null, id: null, form: 'base', frameOverlay: true, sigRefine: 1 },
  cmp: { aId: 'hong_mong_cuu_vy_tien', bId: 'bach_de_kiem_ho_quan', aForm: 'hn', bForm: 'hn' },
  fetching: {},
  auth: null,
  me: null,
  meError: null,
  ownFilter: '',
  fishOwnFilter: '',
  commands: [],
  filteredCmds: [],
  cmdModal: { open: false, id: null },
  qlLiveMeta: null,
  qlCountdownTimer: null,
  qlRefreshedAtZero: false,
  userPickedSeasonManually: false,
  meTab: 'farm',
  guidesHub: { tab: 'all', q: '', faqCat: '', itemGroup: '' },
  _globalSearchWired: false,
  portalRefreshers: {},
};

const RARITY_ORDER = {
  cuu_cuc: 8,
  supreme: 7,
  hon_nguyen: 6,
  evolved_supreme: 5,
  sovereign: 5,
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

function formatTitleNoOrphan(str) {
  return String(str ?? '')
    .replace(/«\s+/g, '«\u00A0')
    .replace(/\s+»/g, '\u00A0»');
}

function stripDiscordTags(text) {
  return String(text ?? '')
    .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function renderInlineMd(rawText) {
  let html = esc(rawText || '');
  if (!html) return '';
  const codeTokens = [];
  html = html.replace(/`([^`]+)`/g, (_, inner) => {
    const idx = codeTokens.length;
    codeTokens.push(`<code>${inner}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });
  html = html
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/\n/g, '<br>');
  html = html.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codeTokens[Number(i)] || '');
  return html;
}

async function copyTextSafe(text) {
  const value = String(text ?? '');
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

function getRelativeReturnTo() {
  const qs = new URLSearchParams(location.search || '');
  qs.delete('auth_error');
  const searchStr = qs.toString();
  return `${location.pathname || '/'}${searchStr ? `?${searchStr}` : ''}${location.hash || ''}`;
}

function syncOwnFilterSelect() {
  const sel = document.getElementById('codex-own-filter');
  if (sel) sel.value = STATE.ownFilter || '';
}

function makeDebounced(fn, wait = 90) {
  let t;
  return () => {
    clearTimeout(t);
    t = setTimeout(fn, wait);
  };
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

/* ---------- Smart 1–2 Word Search Engine (< 1ms Client-Side) ---------- */
const COMPOUND_SPLIT_MAP = {
  cauca: ['cau', 'ca'],
  tienhoa: ['tien', 'hoa'],
  nhiemvu: ['nhiem', 'vu'],
  luyendan: ['luyen', 'dan'],
  quanli: ['quan', 'li'],
  quanly: ['quan', 'li'],
  dacbiet: ['dac', 'biet'],
  testbuild: ['test', 'build'],
  autoroll: ['auto', 'roll'],
  autofarm: ['auto', 'farm'],
  autosell: ['auto', 'sell'],
  uocnguyen: ['uoc', 'nguyen'],
  thienthan: ['thien', 'than'],
  phucduyen: ['phuc', 'duyen'],
  giatoc: ['gia', 'toc'],
  linhmach: ['linh', 'mach'],
  linhvuc: ['linh', 'vuc'],
  phapbao: ['phap', 'bao'],
  linhthu: ['linh', 'thu'],
  tangqua: ['tang', 'qua'],
  doiqua: ['doi', 'qua'],
  thuongtra: ['thuong', 'tra'],
  gieoque: ['gieo', 'que'],
  quaytran: ['quay', 'tran'],
  phaptuong: ['phap', 'tuong'],
  linhnguyen: ['linh', 'nguyen'],
  cuucuc: ['cuu', 'cuc'],
  chuyenvu: ['chuyen', 'vu'],
};

const COMPOUND_JOIN_MAP = new Map();
for (const [joined, parts] of Object.entries(COMPOUND_SPLIT_MAP)) {
  if (joined === 'quanly') continue;
  COMPOUND_JOIN_MAP.set(parts.join(' '), joined);
}
COMPOUND_JOIN_MAP.set('quan ly', 'quanli');

const SMART_STOPWORDS = new Set([
  'lam', 'sao', 'nhu', 'nao', 'the', 'o', 'dau', 'cach', 'la', 'gi',
  'de', 'co', 'duoc', 'bi', 'cho', 'voi', 'cua', 'bao', 'nhieu',
]);

const SMART_SYNONYM_RULES = [
  // 4-word & 3-word multi-word disambiguation rules (matched first)
  {
    phrase: ['uoc', 'nguyen'],
    tokens: ['uocnguyen', 'wish_silk_ribbon', 'phuc', 'duyen', 'hoa', 'dang', 'linh', 'thu'],
    phrases: ['uoc nguyen', 'phuc duyen', 'cay uoc nguyen'],
    ids: ['uocnguyen', 'wish_silk_ribbon'],
  },
  {
    phrase: ['phuc', 'duyen'],
    tokens: ['uocnguyen', 'phuc', 'duyen', 'wish_silk_ribbon', 'mua', 'hoa'],
    phrases: ['phuc duyen', 'uoc nguyen'],
    ids: ['uocnguyen', 'wish_silk_ribbon'],
  },
  {
    phrase: ['thien', 'than'],
    tokens: ['thien', 'than', 'angel', 'quaytran', 'van', 'tuong', '1.14'],
    phrases: ['thien than', 'thien su van tuong'],
    ids: ['quaytran'],
  },
  {
    phrase: ['cuu', 'cuc'],
    tokens: ['cuu', 'cuc', 'chuyen', 'vu', 'quaytran', 've_cau_tran', 'tinh', 'luyen', 'r1', 'r5'],
    phrases: ['cuu cuc', 'chuyen vu', 'dai quay tran'],
    ids: ['quaytran', 've_cau_tran'],
  },
  {
    phrase: ['quay', 'tran'],
    tokens: ['quaytran', 'cuu', 'cuc', 'chuyen', 'vu', 've_cau_tran', 'tam', 'nguyen'],
    phrases: ['quay tran', 'dai quay tran'],
    ids: ['quaytran', 've_cau_tran'],
  },
  {
    phrase: ['phap', 'tuong'],
    tokens: ['phaptuong', 'thai', 'so', 'linh', 'nguyen', 'b1', 'b2', 'b3', '400%'],
    phrases: ['phap tuong', 'thai so'],
    ids: ['phaptuong'],
  },
  {
    phrase: ['thai', 'so'],
    tokens: ['phaptuong', 'thai', 'so', 'linh', 'nguyen', '3/3', '400%'],
    phrases: ['thai so', 'phap tuong'],
    ids: ['phaptuong'],
  },
  {
    phrase: ['linh', 'nguyen'],
    tokens: ['phaptuong', 'linh', 'nguyen', 'vi', 'be', 'quanli', 'tinh', 'luyen'],
    phrases: ['linh nguyen', 'phap tuong'],
    ids: ['phaptuong'],
  },
  {
    phrase: ['hoat', 'dong', 'thuong', 'mai'],
    tokens: ['quanli', 'nhiemvu', 'hop', 'dong', 'tuan', 'thu', 'tien', 'ca', 'truc', 'tiep', 'te', 'bao', 'duong', 'vi', 'be'],
    phrases: ['hoat dong thuong mai', 'thuong mai'],
    ids: ['quanli', 'nhiemvu'],
  },
  {
    phrase: ['nang', 'cap', 'can'],
    tokens: ['cauca', 'nang', 'cap', 'can', 'cau', 'ngu', 'cu', 'cac', 'ngu', 'phu', 'vay', 'hai', 'vuong'],
    phrases: ['nang can', 'can cau'],
    ids: ['cauca'],
  },
  {
    phrase: ['linh', 'ngu', 'tri'],
    tokens: ['linh', 'ngu', 'tri', 'ho', 'nuoi', 'ca', '8', 'o', 'cauca', 'fish_feed_basic', 'fish_feed_spirit', 'fish_feed_mythic'],
    phrases: ['linh ngu tri', 'nuoi ca'],
    ids: ['cauca'],
  },
  {
    phrase: ['thao', 'doi', 'hinh'],
    tokens: ['loadout', 'inv', 'bo', 'trang', 'bi', 'nhiemvu', 'thao', 'doi', 'hinh'],
    phrases: ['thao doi hinh', 'bo trang bi'],
    ids: ['inv', 'nhiemvu'],
  },
  {
    phrase: ['tay', 'hac', 'am'],
    tokens: ['roll', 'tay', 'hac', 'am', '3.5s', '7s', 'spam'],
    phrases: ['tay hac am'],
    ids: ['roll'],
  },
  {
    phrase: ['shop', 'chu', 'nhat'],
    tokens: ['shop_dacbiet', 'chu', 'nhat', 'xich', 'kim', 'tinh', 'thach'],
    phrases: ['shop dac biet', 'chu nhat'],
    ids: ['shop_dacbiet', 'currency_red_gold_crystal'],
  },
  {
    phrase: ['shop', 'dac', 'biet'],
    tokens: ['shop_dacbiet', 'chu', 'nhat', 'xich', 'kim', 'tinh', 'thach'],
    phrases: ['shop dac biet', 'chu nhat'],
    ids: ['shop_dacbiet', 'currency_red_gold_crystal'],
  },
  // 2-word multi-word rules (including locked disambiguation rules)
  {
    phrase: ['thien', 'cam'],
    tokens: ['affection', 'thien', 'cam', 'pet', 'tang', 'qua', 'pet_bond_card'],
    phrases: ['thien cam'],
    ids: ['pet_bond_card', 'pet'],
    requireAny: ['thien cam', 'affection', 'pet_bond_card'],
  },
  {
    phrase: ['bi', 'canh'],
    tokens: ['dungeon', 'bi', 'canh', 'tang', 'tinh', 'anh', 'dungeon_reset_card'],
    phrases: ['bi canh'],
    ids: ['dungeon', 'dungeon_reset_card'],
    requireAny: ['canh', 'dungeon', 'dungeon_reset_card'],
  },
  {
    phrase: ['thuong', 'mai'],
    tokens: ['quanli', 'nhiemvu', 'hop', 'dong', 'tuan', 'thu', 'tien', 'ca', 'truc', 'tiep', 'te', 'bao', 'duong', 'vi', 'be'],
    phrases: ['hoat dong thuong mai', 'thuong mai'],
    ids: ['quanli', 'nhiemvu'],
  },
  {
    phrase: ['nang', 'can'],
    tokens: ['cauca', 'nang', 'cap', 'can', 'cau', 'ngu', 'cu', 'cac', 'ngu', 'phu', 'vay', 'hai', 'vuong'],
    phrases: ['nang can', 'can cau'],
    ids: ['cauca'],
  },
  {
    phrase: ['can', 'cau'],
    tokens: ['cauca', 'nang', 'cap', 'can', 'cau', 'ngu', 'cu', 'cac', 'ngu', 'phu', 'vay', 'hai', 'vuong'],
    phrases: ['nang can', 'can cau'],
    ids: ['cauca'],
  },
  {
    phrase: ['hon', 'nguyen'],
    tokens: ['hon_nguyen_dao_tinh', 'hon', 'nguyen', 'dao', 'tinh', 'tienhoa'],
    phrases: ['hon nguyen', 'hon nguyen dao tinh'],
    ids: ['hon_nguyen_dao_tinh', 'tienhoa'],
  },
  {
    phrase: ['hong', 'mong'],
    tokens: ['evo_crystal', 'hong', 'mong', 'tien', 'hoa', 'tinh', 'tienhoa'],
    phrases: ['hong mong', 'hong mong tien hoa tinh'],
    ids: ['evo_crystal', 'tienhoa'],
  },
  {
    phrase: ['binh', 'tinh'],
    tokens: ['chan_than_binh_tinh', 'chan_than_binh_manh', 'vu', 'khi', 'chan', 'than', 'f510'],
    phrases: ['chan than binh tinh', 'binh tinh'],
    ids: ['chan_than_binh_tinh', 'chan_than_binh_manh'],
  },
  {
    phrase: ['nuoi', 'ca'],
    tokens: ['linh', 'ngu', 'tri', 'ho', 'nuoi', 'ca', '8', 'o', 'cauca', 'fish_feed_basic', 'fish_feed_spirit', 'fish_feed_mythic'],
    phrases: ['nuoi ca', 'linh ngu tri'],
    ids: ['cauca'],
  },
  {
    phrase: ['ho', 'ca'],
    tokens: ['linh', 'ngu', 'tri', 'ho', 'nuoi', 'ca', '8', 'o', 'cauca', 'fish_feed_basic', 'fish_feed_spirit', 'fish_feed_mythic'],
    phrases: ['ho nuoi ca', 'linh ngu tri'],
    ids: ['cauca'],
  },
  {
    phrase: ['chet', 'ca'],
    tokens: ['linh', 'ngu', 'tri', '48h', 'bo', 'doi', 'thuan', 'hoa', 'chet', 'cam'],
    phrases: ['bo doi', 'linh ngu tri', 'chet ca'],
    ids: ['cauca'],
  },
  {
    phrase: ['bo', 'doi'],
    tokens: ['linh', 'ngu', 'tri', '48h', 'bo', 'doi', 'thuan', 'hoa', 'chet', 'cam'],
    phrases: ['bo doi', 'linh ngu tri'],
    ids: ['cauca'],
  },
  {
    phrase: ['the', 'reset'],
    tokens: ['team_tower_reset_card', 'dungeon_reset_card', 'tournament_reset_card', 'tower_reset_card', 'unique_forge_reset_card', 'reset', 'use'],
    phrases: ['the reset'],
    ids: ['team_tower_reset_card', 'dungeon_reset_card', 'tournament_reset_card', 'tower_reset_card', 'unique_forge_reset_card'],
    requireAny: ['reset', 'tay tuy', 'khai mo', 'chieu chien', 'tay tran'],
  },
  {
    phrase: ['no', 'lo'],
    tokens: ['luyendan', 'alchemy_protect_card', 'no', 'lo', 'bao', 've', 'dan', '2h'],
    phrases: ['no lo', 'luyen dan'],
    ids: ['alchemy_protect_card', 'luyendan'],
    requireAny: ['no lo', 'luyendan', 'luyen dan', 'alchemy_protect_card', 'bao ve dan'],
  },
  {
    phrase: ['bi', 'thuong'],
    tokens: ['explorer_revive_elixir', 'cuu', 'chuyen', 'hoan', 'hon', 'lo', 'explorer', 'hoi', 'sinh', 'trong', 'thuong'],
    phrases: ['trong thuong', 'bi thuong', 'hoi sinh'],
    ids: ['explorer_revive_elixir', 'explorer'],
    requireAny: ['thuong', 'hoi sinh', 'explorer_revive_elixir', 'hoan hon', 'explorer'],
  },
  {
    phrase: ['trong', 'thuong'],
    tokens: ['explorer_revive_elixir', 'cuu', 'chuyen', 'hoan', 'hon', 'lo', 'explorer', 'hoi', 'sinh', 'trong', 'thuong'],
    phrases: ['trong thuong', 'hoi sinh'],
    ids: ['explorer_revive_elixir', 'explorer'],
    requireAny: ['thuong', 'hoi sinh', 'explorer_revive_elixir', 'hoan hon', 'explorer'],
  },
  {
    phrase: ['bo', '1'],
    tokens: ['loadout', 'inv', 'bo', 'trang', 'bi', 'nhiemvu', 'thao', 'doi', 'hinh'],
    phrases: ['bo 1', '1 2 3', 'bo trang bi'],
    ids: ['inv', 'testbuild'],
    requireAny: ['bo 1', 'bo 2', 'bo 3', '1 2 3', 'loadout', 'trang bi', 'doi hinh', 'inv'],
  },
  {
    phrase: ['bo', '2'],
    tokens: ['loadout', 'inv', 'bo', 'trang', 'bi', 'nhiemvu', 'thao', 'doi', 'hinh'],
    phrases: ['bo 2', '1 2 3', 'bo trang bi'],
    ids: ['inv', 'testbuild'],
    requireAny: ['bo 1', 'bo 2', 'bo 3', '1 2 3', 'loadout', 'trang bi', 'doi hinh', 'inv'],
  },
  {
    phrase: ['bo', '3'],
    tokens: ['loadout', 'inv', 'bo', 'trang', 'bi', 'nhiemvu', 'thao', 'doi', 'hinh'],
    phrases: ['bo 3', '1 2 3', 'bo trang bi'],
    ids: ['inv', 'testbuild'],
    requireAny: ['bo 1', 'bo 2', 'bo 3', '1 2 3', 'loadout', 'trang bi', 'doi hinh', 'inv'],
  },
  {
    phrase: ['shop', 'dacbiet'],
    tokens: ['shop_dacbiet', 'chu', 'nhat', 'xich', 'kim', 'tinh', 'thach'],
    phrases: ['shop dac biet', 'chu nhat'],
    ids: ['shop_dacbiet', 'currency_red_gold_crystal'],
  },
  {
    phrase: ['vi', 'be'],
    tokens: ['quanli', 'vi', 'be', '30000', 'tay', 'tran', 'khoa'],
    phrases: ['vi be'],
    ids: ['quanli'],
  },
  {
    phrase: ['quy', 'khoa'],
    tokens: ['quanli', 'vi', 'be', '30000', 'tay', 'tran', 'khoa'],
    phrases: ['quy khoa', 'vi be'],
    ids: ['quanli'],
  },
  {
    phrase: ['tay', 'tran'],
    tokens: ['unique_forge_reset_card', 'tay', 'tran', 'tienhoa', '30000'],
    phrases: ['tay tran'],
    ids: ['unique_forge_reset_card', 'tienhoa'],
  },
  // 1-word slang & abbreviation rules (ONLY execute on unconsumed tokens)
  {
    phrase: ['hn'],
    tokens: ['hon_nguyen_dao_tinh', 'hon', 'nguyen', 'dao', 'tinh'],
    phrases: ['hon nguyen dao tinh', 'hon nguyen'],
    ids: ['hon_nguyen_dao_tinh'],
  },
  {
    phrase: ['hm'],
    tokens: ['evo_crystal', 'hong', 'mong', 'tien', 'hoa', 'tinh'],
    phrases: ['hong mong tien hoa tinh', 'hong mong'],
    ids: ['evo_crystal'],
  },
  {
    phrase: ['bt'],
    tokens: ['chan_than_binh_tinh', 'chan_than_binh_manh', 'binh', 'tinh'],
    phrases: ['chan than binh tinh', 'binh tinh'],
    ids: ['chan_than_binh_tinh', 'chan_than_binh_manh'],
  },
  {
    phrase: ['tt'],
    tokens: ['currency_red_gold_crystal', 'xich', 'kim', 'tinh', 'thach', 'shop_dacbiet'],
    phrases: ['xich kim tinh thach', 'shop dac biet'],
    ids: ['currency_red_gold_crystal', 'shop_dacbiet'],
  },
  {
    phrase: ['np'],
    tokens: ['currency_ngu_phu', 'ngu', 'phu', 'cauca', 'exchange'],
    phrases: ['ngu phu'],
    ids: ['currency_ngu_phu', 'cauca'],
  },
  {
    phrase: ['lq'],
    tokens: ['currency_farm_essence', 'linh', 'qua', 'farm', 'exchange'],
    phrases: ['linh qua'],
    ids: ['currency_farm_essence', 'farm'],
  },
  {
    phrase: ['lt'],
    tokens: ['currency_linh_thach', 'linh', 'thach'],
    phrases: ['linh thach'],
    ids: ['currency_linh_thach'],
  },
  {
    phrase: ['can'],
    tokens: ['can', 'cau', 'nang', 'cap', 'ngu', 'cu', 'cac', 'cauca'],
    phrases: ['nang can', 'can cau'],
    ids: ['cauca'],
  },
  {
    phrase: ['cam'],
    tokens: ['fish_feed_basic', 'fish_feed_spirit', 'fish_feed_mythic', 'cam', 'ca', 'linh', 'ngu', 'tri'],
    phrases: ['cam linh thao', 'cam ca', 'linh ngu tri'],
    ids: ['fish_feed_basic', 'fish_feed_spirit', 'fish_feed_mythic'],
  },
  {
    phrase: ['dan'],
    tokens: ['luyendan', 'pill_ess_1', 'pill_ess_2', 'alchemy_protect_card'],
    phrases: ['luyen dan'],
    ids: ['luyendan', 'pill_ess_1', 'pill_ess_2', 'alchemy_protect_card'],
  },
  {
    phrase: ['thap'],
    tokens: ['nhiemvu', 'thap', 'don', 'tam', 'thu', 'f500', 'f300'],
    phrases: ['thap don', 'tam thu'],
    ids: ['nhiemvu', 'tower_reset_card', 'team_tower_reset_card'],
  },
  {
    phrase: ['pity'],
    tokens: ['roll', 'pity', '350', 'enchant', 'dungeon'],
    phrases: ['pity 350'],
    ids: ['roll', 'enchant'],
  },
].sort((a, b) => b.phrase.length - a.phrase.length);

function normSearch(str) {
  let s = String(str ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
  // Normalize compact k-numbers (17.8k / 17,8k / 30k -> 17800 / 30000)
  s = s.replace(/\b(\d+)[.,](\d+)k\b/g, (_, a, b) => String(Math.round(Number(`${a}.${b}`) * 1000)));
  s = s.replace(/\b(\d+)k\b/g, (_, a) => String(Number(a) * 1000));
  // Strip thousand dots in numbers (17.800 -> 17800, 30.000 -> 30000) without touching 3.5s / 0.03 / 2.3
  s = s.replace(/\b(\d{1,3}(?:\.\d{3})+)\b/g, (m) => m.replace(/\./g, ''));
  // Canonicalize quan ly <-> quan li
  s = s.replace(/\bquanly\b/g, 'quanli').replace(/\bquan\s+ly\b/g, 'quan li');
  // Replace separators with spaces
  s = s.replace(/[\/_\-:()[\],;?!•→—–«»"'`<>@&|+]+/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

function tokenizeSearchWords(normStr) {
  if (!normStr) return [];
  const base = normStr.split(' ').filter(Boolean);
  const out = [];
  const seen = new Set();
  const push = (t) => {
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  };
  for (let i = 0; i < base.length; i++) {
    const tk = base[i];
    push(tk);
    const split = COMPOUND_SPLIT_MAP[tk];
    if (split) {
      for (const p of split) push(p);
    }
    if (i + 1 < base.length) {
      const joined2 = COMPOUND_JOIN_MAP.get(`${tk} ${base[i + 1]}`);
      if (joined2) push(joined2);
    }
    if (i + 2 < base.length) {
      const joined3 = COMPOUND_JOIN_MAP.get(`${tk} ${base[i + 1]} ${base[i + 2]}`);
      if (joined3) push(joined3);
    }
  }
  return out;
}

function levenshtein1(a, b) {
  if (!a || !b) return false;
  const la = a.length;
  const lb = b.length;
  if (la < 4 || lb < 4) return false;
  if (a === b) return true;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  if (la === lb) {
    if (i + 1 < la && a.charCodeAt(i) === b.charCodeAt(i + 1) && a.charCodeAt(i + 1) === b.charCodeAt(i)) {
      return a.slice(i + 2) === b.slice(i + 2);
    }
    return a.slice(i + 1) === b.slice(i + 1);
  }
  if (la > lb) return a.slice(i + 1) === b.slice(i);
  return a.slice(i) === b.slice(i + 1);
}

function dice3Gram(a, b) {
  if (!a || !b) return 0;
  const la = a.length;
  const lb = b.length;
  if (la < 4 || lb < 4) return 0;
  if (a === b) return 1;
  const na = la - 2;
  const nb = lb - 2;
  let inter = 0;
  let usedMask = 0;
  for (let i = 0; i < na; i++) {
    const c0 = a.charCodeAt(i);
    const c1 = a.charCodeAt(i + 1);
    const c2 = a.charCodeAt(i + 2);
    for (let j = 0; j < nb; j++) {
      if (j < 31 && (usedMask & (1 << j))) continue;
      if (b.charCodeAt(j) === c0 && b.charCodeAt(j + 1) === c1 && b.charCodeAt(j + 2) === c2) {
        inter += 1;
        if (j < 31) usedMask |= (1 << j);
        break;
      }
    }
  }
  return (2 * inter) / (na + nb);
}

const COMPOUND_KEYS_FOR_TYPO = Object.keys(COMPOUND_SPLIT_MAP).filter((k) => k.length >= 5 && k !== 'quanly');

function expandSmartQuery(rawQuery) {
  const raw = String(rawQuery ?? '').trim();
  const rawIdClean = raw.toLowerCase().replace(/^[/ @]+/, '').trim();
  const norm = normSearch(raw);
  if (!norm) {
    return {
      raw,
      rawIdClean,
      norm: '',
      coreTokens: [],
      corePhrases: [],
      expandedTokens: [],
      expandedPhrases: [],
      expandedIds: [],
      requireAnyGroups: [],
      hadExpansion: false,
    };
  }

  const rawTokens = norm.split(' ').filter(Boolean);
  const consumed = new Array(rawTokens.length).fill(false);
  const coreTokens = [];
  const coreSeen = new Set();
  const corePhrases = [];
  const expandedTokens = [];
  const expandedSeen = new Set();
  const expandedPhrases = [];
  const expandedIds = [];
  const requireAnyGroups = [];
  let hadExpansion = false;

  const addCore = (t) => {
    if (t && !coreSeen.has(t)) {
      coreSeen.add(t);
      coreTokens.push(t);
    }
  };
  const addExp = (t) => {
    if (t && !expandedSeen.has(t)) {
      expandedSeen.add(t);
      expandedTokens.push(t);
    }
  };

  // Greedy longest-phrase match first on token array (zero naive substring replace)
  for (const rule of SMART_SYNONYM_RULES) {
    const pLen = rule.phrase.length;
    if (pLen > rawTokens.length) continue;
    for (let i = 0; i <= rawTokens.length - pLen; i++) {
      let ok = true;
      for (let j = 0; j < pLen; j++) {
        if (consumed[i + j] || rawTokens[i + j] !== rule.phrase[j]) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (let j = 0; j < pLen; j++) {
        consumed[i + j] = true;
        addCore(rawTokens[i + j]);
      }
      if (pLen >= 2) corePhrases.push(rule.phrase.join(' '));
      hadExpansion = true;
      for (const tk of rule.tokens || []) addExp(tk);
      for (const ph of rule.phrases || []) {
        if (!expandedPhrases.includes(ph)) expandedPhrases.push(ph);
      }
      for (const rid of rule.ids || []) {
        if (!expandedIds.includes(rid)) expandedIds.push(rid);
      }
      if (rule.requireAny?.length) {
        requireAnyGroups.push(rule.requireAny);
      }
    }
  }

  // Filter Vietnamese question stopwords ONLY among unconsumed tokens when non-stopword remains
  const unconsumed = [];
  for (let i = 0; i < rawTokens.length; i++) {
    if (!consumed[i]) unconsumed.push(rawTokens[i]);
  }
  const hasMeaningful = coreTokens.length > 0 || unconsumed.some((t) => !SMART_STOPWORDS.has(t));
  for (const tk of unconsumed) {
    if (hasMeaningful && SMART_STOPWORDS.has(tk)) continue;
    addCore(tk);
    // Symmetric compound expansion on unconsumed tokens
    const split = COMPOUND_SPLIT_MAP[tk];
    if (split) {
      for (const part of split) addExp(part);
      expandedPhrases.push(split.join(' '));
    } else if (tk.length >= 5) {
      // Fast 1-edit typo check against known compound slash commands (e.g. tinehoa -> tienhoa, luyendna -> luyendan)
      for (const ck of COMPOUND_KEYS_FOR_TYPO) {
        if (levenshtein1(tk, ck)) {
          hadExpansion = true;
          addExp(ck);
          if (!expandedIds.includes(ck)) expandedIds.push(ck);
          for (const part of COMPOUND_SPLIT_MAP[ck] || []) addExp(part);
          expandedPhrases.push((COMPOUND_SPLIT_MAP[ck] || []).join(' '));
          break;
        }
      }
    }
  }

  // Adjacent compound join on coreTokens (e.g. "tien hoa" -> also match "tienhoa")
  for (let i = 0; i + 1 < coreTokens.length; i++) {
    const j2 = COMPOUND_JOIN_MAP.get(`${coreTokens[i]} ${coreTokens[i + 1]}`);
    if (j2) {
      addExp(j2);
      if (!expandedIds.includes(j2)) expandedIds.push(j2);
    }
    if (i + 2 < coreTokens.length) {
      const j3 = COMPOUND_JOIN_MAP.get(`${coreTokens[i]} ${coreTokens[i + 1]} ${coreTokens[i + 2]}`);
      if (j3) {
        addExp(j3);
        if (!expandedIds.includes(j3)) expandedIds.push(j3);
      }
    }
  }

  // Deduplicate expandedTokens against coreTokens
  const filteredExpanded = expandedTokens.filter((t) => !coreSeen.has(t));

  return {
    raw,
    rawLower: raw.toLowerCase(),
    rawIdClean,
    norm,
    normPad: ` ${norm} `,
    coreTokens,
    corePhrases,
    corePhrasesPad: corePhrases.map((p) => ` ${p} `),
    expandedTokens: filteredExpanded,
    expandedPhrases,
    expandedPhrasesPad: expandedPhrases.map((p) => ` ${p} `),
    expandedIds,
    requireAnyGroups: requireAnyGroups.map((grp) => grp.map((m) => ({ raw: m, pad: ` ${m} ` }))),
    hadExpansion,
  };
}

const GUIDES_SEARCH_CACHE = {
  guidesRef: null,
  cmdsRef: null,
  glossaryRef: null,
  docs: [],
};

function makeIndexedDoc({ kind, id, title, commands = [], keywords = [], body = '', featured = false, priority = 100, raw }) {
  const idLower = String(id || '').toLowerCase();
  const titleNorm = normSearch(title);
  const titleArr = tokenizeSearchWords(titleNorm);
  const titleSet = new Set(titleArr);

  const cmdIds = new Set();
  const cmdStrs = [];
  for (const c of commands || []) {
    const rawC = String(c || '').trim().toLowerCase();
    if (!rawC) continue;
    cmdStrs.push(rawC);
    const cleaned = rawC.replace(/^[/ @]+/, '').split(/\s+/)[0];
    if (cleaned) cmdIds.add(cleaned);
  }
  const cmdNorm = normSearch(cmdStrs.join(' '));
  const cmdArr = tokenizeSearchWords(cmdNorm);
  const cmdSet = new Set(cmdArr);

  const kwNorm = normSearch([...(keywords || []), idLower].join(' '));
  const kwArr = tokenizeSearchWords(kwNorm);
  const kwSet = new Set(kwArr);

  const bodyNorm = normSearch(body);
  const bodyArr = tokenizeSearchWords(bodyNorm);
  const bodySet = new Set(bodyArr);

  const fuzzyTitleSet = new Set();
  for (const t of titleArr) if (t.length >= 4) fuzzyTitleSet.add(t);
  for (const t of cmdArr) if (t.length >= 4) fuzzyTitleSet.add(t);
  if (idLower.length >= 4) fuzzyTitleSet.add(idLower);

  const fuzzyKwSet = new Set();
  for (const t of kwArr) if (t.length >= 4) fuzzyKwSet.add(t);

  const allText = `${idLower} ${titleNorm} ${cmdNorm} ${kwNorm} ${bodyNorm}`;
  const rawLower = `${String(title || '').toLowerCase()} ${String(body || '').toLowerCase()}`;

  return {
    kind,
    id: String(id || ''),
    idLower,
    title: String(title || ''),
    titleLower: String(title || '').toLowerCase(),
    rawLower,
    titleNorm,
    titlePad: ` ${titleNorm} `,
    titleArr,
    titleSet,
    cmdIds,
    cmdNorm,
    cmdArr,
    cmdSet,
    kwNorm,
    kwPad: ` ${kwNorm} `,
    kwArr,
    kwSet,
    bodyNorm,
    bodyPad: ` ${bodyNorm} `,
    bodySet,
    fuzzyPoolTitleCmd: [...fuzzyTitleSet],
    fuzzyPoolKw: [...fuzzyKwSet],
    allText,
    allPad: ` ${allText} `,
    featured: Boolean(featured),
    priority: Number(priority || 100),
    raw,
  };
}

function buildGuidesSearchIndex(datasets = {}) {
  const guidesData = datasets.guidesData || datasets.guides || {};
  const commandsData = datasets.commandsData || datasets.commands || {};
  const glossaryData = datasets.glossaryData || datasets.glossary || {};

  if (
    GUIDES_SEARCH_CACHE.guidesRef === guidesData
    && GUIDES_SEARCH_CACHE.cmdsRef === commandsData
    && GUIDES_SEARCH_CACHE.glossaryRef === glossaryData
    && GUIDES_SEARCH_CACHE.docs.length > 0
  ) {
    return GUIDES_SEARCH_CACHE.docs;
  }

  const docs = [];
  for (const f of guidesData.faqs || []) {
    docs.push(makeIndexedDoc({
      kind: 'faqs',
      id: f.id,
      title: f.question,
      commands: f.commands || [],
      keywords: [...(f.keywords || []), f.category_label || '', f.category || ''],
      body: `${f.answer || ''} ${(f.bullets || []).join(' ')}`,
      featured: Boolean(f.featured),
      priority: Number(f.priority || 100),
      raw: f,
    }));
  }
  for (const it of guidesData.items_guide || []) {
    docs.push(makeIndexedDoc({
      kind: 'items',
      id: it.id,
      title: it.name,
      commands: it.copy_cmd ? [it.copy_cmd] : [],
      keywords: [...(it.keywords || []), it.group_label || '', it.rarity_label || ''],
      body: `${it.effect || ''} ${it.source || ''} ${it.how_to_use || ''} ${it.limit_tag || ''}`,
      raw: it,
    }));
  }
  const cmdList = Array.isArray(commandsData) ? commandsData : (commandsData.commands || []);
  for (const c of cmdList) {
    docs.push(makeIndexedDoc({
      kind: 'commands',
      id: c.id,
      title: c.name,
      commands: [c.name, c.usage || ''],
      keywords: [c.id, c.group || '', c.name],
      body: `${c.description || ''} ${(c.quick_steps || []).join(' ')} ${(c.pitfalls || []).join(' ')}`,
      raw: c,
    }));
  }
  for (const g of guidesData.categories || []) {
    docs.push(makeIndexedDoc({
      kind: 'guides',
      id: g.id,
      title: g.title,
      commands: [],
      keywords: [g.id, g.badge || ''],
      body: `${g.summary || ''} ${(g.steps || []).map((s) => `${s.label} ${s.detail}`).join(' ')}`,
      raw: g,
    }));
  }
  const termList = Array.isArray(glossaryData) ? glossaryData : (glossaryData.terms || []);
  for (const t of termList) {
    docs.push(makeIndexedDoc({
      kind: 'glossary',
      id: t.id,
      title: t.title,
      commands: [],
      keywords: [t.id, t.category || ''],
      body: t.summary || '',
      raw: t,
    }));
  }

  GUIDES_SEARCH_CACHE.guidesRef = guidesData;
  GUIDES_SEARCH_CACHE.cmdsRef = commandsData;
  GUIDES_SEARCH_CACHE.glossaryRef = glossaryData;
  GUIDES_SEARCH_CACHE.docs = docs;
  return docs;
}

function scoreSmartSearchDoc(doc, parsedQuery) {
  if (!doc || !parsedQuery || !parsedQuery.norm) return 0;

  // Disambiguation guard: block ambiguous homonym-only matches (e.g. "thiện cảm" vs "cám", "bí cảnh" vs "bị"/"cần")
  for (const reqGroup of parsedQuery.requireAnyGroups || []) {
    let ok = false;
    for (const m of reqGroup) {
      if (doc.idLower === m.raw || doc.allPad.includes(m.pad)) {
        ok = true;
        break;
      }
    }
    if (!ok) return 0;
  }

  let score = 0;
  let coreHits = 0;
  const coreTokens = parsedQuery.coreTokens || [];
  const isMultiWord = coreTokens.length >= 2 || parsedQuery.norm.includes(' ');

  // Tier 1: Exact id or slash-command match (+140)
  if (parsedQuery.rawIdClean && (doc.idLower === parsedQuery.rawIdClean || doc.cmdIds.has(parsedQuery.rawIdClean))) {
    score += 140;
    coreHits += 1;
  }
  // Exact synonym-expanded ID match (+130)
  for (const eid of parsedQuery.expandedIds || []) {
    if (doc.idLower === eid || (doc.kind === 'commands' && doc.cmdIds.has(eid))) {
      score += 130;
      break;
    }
  }

  // Tier 2: Exact whole-word normalized query phrase match in title (+110 for multi-word phrase or exact title)
  if (parsedQuery.norm.length >= 2 && (isMultiWord ? doc.titlePad.includes(parsedQuery.normPad) : doc.titleNorm === parsedQuery.norm)) {
    score += 110;
  }
  // Tier 3: Exact whole-word phrase match in keywords (+95 for multi-word phrase)
  if (isMultiWord && parsedQuery.norm.length >= 2 && doc.kwPad.includes(parsedQuery.normPad)) {
    score += 95;
  }

  // Matched multi-word core phrases (whole-word boundaries)
  const corePads = parsedQuery.corePhrasesPad || [];
  for (let i = 0; i < corePads.length; i++) {
    const phPad = corePads[i];
    if (phPad === parsedQuery.normPad) continue;
    if (doc.titlePad.includes(phPad)) score += 85;
    else if (doc.kwPad.includes(phPad)) score += 70;
    else if (doc.bodyPad.includes(phPad)) score += 32;
  }

  // Synonym-expanded phrases (e.g. "hn" -> "hon nguyen dao tinh", "hm" -> "hong mong tien hoa tinh")
  for (const phPad of parsedQuery.expandedPhrasesPad || []) {
    if (doc.titlePad.includes(phPad)) score += 55;
    else if (doc.kwPad.includes(phPad)) score += 45;
    else if (doc.bodyPad.includes(phPad)) score += 18;
  }

  // Exact Vietnamese diacritic match bonus when user typed accents (distinguishes "cám" vs "cảm", "cần" vs "cán")
  const rawLowerQ = parsedQuery.rawLower || parsedQuery.raw.toLowerCase();
  if (rawLowerQ.length >= 2 && rawLowerQ !== parsedQuery.norm) {
    if (doc.titleLower.includes(rawLowerQ)) score += 42;
    else if (doc.rawLower.includes(rawLowerQ)) score += 20;
  }

  // Tiers 4–7: Per core token scoring
  for (const tk of coreTokens) {
    let matchedThis = false;
    if (doc.titleSet.has(tk) || doc.cmdSet.has(tk)) {
      score += 36;
      matchedThis = true;
    } else if (tk.length >= 4 && (doc.titleArr.some((w) => w.startsWith(tk)) || doc.cmdArr.some((w) => w.startsWith(tk)))) {
      score += 20;
      matchedThis = true;
    }

    if (doc.kwSet.has(tk)) {
      score += 28;
      matchedThis = true;
    } else if (!matchedThis && tk.length >= 4 && doc.kwArr.some((w) => w.startsWith(tk))) {
      score += 14;
      matchedThis = true;
    }

    if (doc.bodySet.has(tk)) {
      score += 12;
      matchedThis = true;
    }

    // Tier 7: Fast Damerau-Levenshtein <= 1 or 3-gram Dice >= 0.52 typo fallback (tokens >= 4 chars)
    if (!matchedThis && tk.length >= 4) {
      const tkLen = tk.length;
      const allowDice = tkLen >= 5;
      const c0 = tk.charCodeAt(0);
      const c1 = tk.charCodeAt(1);
      let fuzzyTitle = false;
      for (const cand of doc.fuzzyPoolTitleCmd) {
        const diff = Math.abs(tkLen - cand.length);
        if (diff > 2) continue;
        const b0 = cand.charCodeAt(0);
        const b1 = cand.charCodeAt(1);
        const nearHead = c0 === b0 || c1 === b1 || c0 === b1 || c1 === b0;
        if (diff <= 1 && nearHead && levenshtein1(tk, cand)) {
          fuzzyTitle = true;
          break;
        }
        if (allowDice && nearHead && dice3Gram(tk, cand) >= 0.52) {
          fuzzyTitle = true;
          break;
        }
      }
      if (fuzzyTitle) {
        score += 18;
        matchedThis = true;
      } else {
        for (const cand of doc.fuzzyPoolKw) {
          const diff = Math.abs(tkLen - cand.length);
          if (diff > 2) continue;
          const b0 = cand.charCodeAt(0);
          const b1 = cand.charCodeAt(1);
          const nearHead = c0 === b0 || c1 === b1 || c0 === b1 || c1 === b0;
          if (diff <= 1 && nearHead && levenshtein1(tk, cand)) {
            score += 12;
            matchedThis = true;
            break;
          }
          if (allowDice && nearHead && dice3Gram(tk, cand) >= 0.52) {
            score += 12;
            matchedThis = true;
            break;
          }
        }
      }
    }

    if (matchedThis) coreHits += 1;
  }

  // Multi-token full coverage bonus
  if (coreTokens.length >= 2 && coreHits >= coreTokens.length) {
    score += 28;
  }

  // Synonym-expanded tokens (0.55x weight)
  for (const etk of parsedQuery.expandedTokens || []) {
    if (doc.idLower === etk || doc.titleSet.has(etk) || doc.cmdSet.has(etk)) {
      score += 16;
    } else if (doc.kwSet.has(etk)) {
      score += 12;
    } else if (doc.bodySet.has(etk)) {
      score += 6;
    }
  }

  if (score <= 0) return 0;

  // Small tie-break boost (+4) for Top 8 featured FAQs
  if (doc.featured) {
    score += 4 + Math.max(0, (9 - doc.priority) * 0.25);
  }

  return score;
}

function searchGuidesHub(rawQuery, datasets, options = {}) {
  const parsed = expandSmartQuery(rawQuery);
  const groups = { faqs: [], items: [], commands: [], guides: [], glossary: [] };
  if (!parsed.norm) {
    return { query: parsed.raw, expanded: parsed, total: 0, groups, topAll: [] };
  }

  const docs = buildGuidesSearchIndex(datasets);
  const minScore = Number(options.minScore ?? 10);
  const allHits = [];

  for (const doc of docs) {
    const sc = scoreSmartSearchDoc(doc, parsed);
    if (sc < minScore) continue;
    const hit = { kind: doc.kind, id: doc.id, score: sc, item: doc.raw };
    groups[doc.kind].push(hit);
    allHits.push(hit);
  }

  const cmp = (a, b) => b.score - a.score || (a.item?.priority ?? 100) - (b.item?.priority ?? 100);
  for (const k of Object.keys(groups)) groups[k].sort(cmp);
  allHits.sort(cmp);

  return {
    query: parsed.raw,
    expanded: parsed,
    total: allHits.length,
    groups,
    topAll: allHits.slice(0, Number(options.limitAll || 20)),
  };
}

function highlightSearchTerms(text, rawQuery) {
  const str = String(text ?? '');
  if (!str) return '';
  const qNorm = normSearch(rawQuery);
  if (!qNorm) return esc(str);

  const parsed = expandSmartQuery(rawQuery);
  const termSet = new Set();
  if (qNorm.length >= 2) termSet.add(qNorm);
  for (const ph of parsed.corePhrases || []) {
    if (ph.length >= 2) termSet.add(ph);
  }
  for (const tk of parsed.coreTokens || []) {
    if (tk.length >= 2) termSet.add(tk);
  }
  const terms = [...termSet].sort((a, b) => b.length - a.length);
  if (!terms.length) return esc(str);

  let folded = '';
  const spans = [];
  let idx = 0;
  while (idx < str.length) {
    const chStart = idx;
    const cp = str.codePointAt(idx);
    idx += cp > 0xffff ? 2 : 1;
    while (idx < str.length) {
      const nextCode = str.charCodeAt(idx);
      if (nextCode >= 0x0300 && nextCode <= 0x036f) idx += 1;
      else break;
    }
    const cluster = str.slice(chStart, idx);
    const base = cluster
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd');
    if (!base) continue;
    for (let j = 0; j < base.length; j++) {
      folded += base[j];
      spans.push({ start: chStart, end: idx });
    }
  }
  if (!folded) return esc(str);

  const rawRanges = [];
  const isWordChar = (c) => /[a-z0-9]/.test(c || '');
  for (const term of terms) {
    let pos = 0;
    while (pos <= folded.length - term.length) {
      const hit = folded.indexOf(term, pos);
      if (hit < 0) break;
      const before = hit > 0 ? folded[hit - 1] : '';
      const after = hit + term.length < folded.length ? folded[hit + term.length] : '';
      const allowPrefixOnly = !term.includes(' ') && term.length >= 5 && before !== '/';
      const boundaryOk = allowPrefixOnly
        ? !isWordChar(before)
        : (!isWordChar(before) && !isWordChar(after));
      if (boundaryOk) {
        rawRanges.push([spans[hit].start, spans[hit + term.length - 1].end]);
        pos = hit + term.length;
      } else {
        pos = hit + 1;
      }
    }
  }
  if (!rawRanges.length) return esc(str);

  rawRanges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged = [];
  for (const [s, e] of rawRanges) {
    if (!merged.length || s >= merged[merged.length - 1][1]) {
      merged.push([s, e]);
    } else if (e > merged[merged.length - 1][1]) {
      merged[merged.length - 1][1] = e;
    }
  }

  let out = '';
  let cursor = 0;
  for (const [s, e] of merged) {
    if (s > cursor) out += esc(str.slice(cursor, s));
    out += `<mark class="search-hl">${esc(str.slice(s, e))}</mark>`;
    cursor = e;
  }
  if (cursor < str.length) out += esc(str.slice(cursor));
  return out;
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
    sovereign: 'Vương Giả',
    evolved_supreme: 'Chân Thần',
    hon_nguyen: 'Hồn Nguyên',
    supreme: 'Độc Bản Fuyumi',
  };
  const label = labelOverride || labels[key] || 'Phàm Phẩm';
  const tierKeyForIcon = key === 'sovereign' ? 'unique_supreme' : key;
  const url = STATE.icons?.tiers?.[tierKeyForIcon] || STATE.icons?.tiers?.common;
  const icon = url
    ? `<img class="pill-ic" src="${esc(url)}" alt="" loading="lazy">`
    : '';
  return `<span class="pill rar-${esc(key === 'sovereign' ? 'unique_supreme' : key)}">${icon}<span>${esc(label)}</span></span>`;
}

function renderLtIcon() {
  const url = STATE.icons?.ui?.linh_thach;
  return url ? `<img class="pill-ic" src="${esc(url)}" alt="LT" loading="lazy">` : '';
}

function bindImageFallback(root = document) {
  root.querySelectorAll('img[data-stage-img]').forEach((img) => {
    const stage = img.closest('.card-stage');
    const clearLoading = () => stage?.classList.remove('is-loading');
    if (img.complete && img.naturalWidth > 0) {
      clearLoading();
    } else {
      img.addEventListener('load', clearLoading, { once: true });
      if (typeof img.decode === 'function') {
        img.decode().then(clearLoading).catch(() => {});
      }
    }
    img.addEventListener(
      'error',
      () => {
        clearLoading();
        if (!img.dataset.fb) {
          img.dataset.fb = '1';
          img.src = SVG_FALLBACK_DATA_URI;
        }
      },
      { once: true }
    );
  });
  root.querySelectorAll('.meta-splash-img, .meta-hn-crest, .meta-relic-ic-box img, .meta-all-splash, .meta-champ-splash').forEach((img) => {
    if (img.dataset.retryBound) return;
    img.dataset.retryBound = '1';
    img.addEventListener('error', () => {
      const tries = Number(img.dataset.retryCount || 0);
      const rawSrc = img.dataset.origSrc || img.getAttribute('src') || '';
      if (!img.dataset.origSrc && rawSrc) img.dataset.origSrc = rawSrc;
      if (tries < 2 && rawSrc.startsWith('http')) {
        img.dataset.retryCount = String(tries + 1);
        const delayMs = 650 * (tries + 1) + Math.floor(Math.random() * 850);
        setTimeout(() => {
          const sep = rawSrc.includes('?') ? '&' : '?';
          img.src = `${rawSrc}${sep}_r=${tries + 1}`;
        }, delayMs);
      }
    });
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
  return (document.body?.dataset?.portalPage || location.pathname.includes('/quanli') || location.pathname.includes('/cauca') || location.pathname.includes('/me'))
    ? '../data/'
    : './data/';
}

function getOwnedFishMap() {
  const cFish = STATE.me?.codex?.owned?.fish;
  const fDex = STATE.me?.fishing?.dex_map;
  if (cFish && Object.keys(cFish).length > 0) return cFish;
  if (fDex && Object.keys(fDex).length > 0) return fDex;
  return cFish || fDex || null;
}

function getOwnBadge(kind, item) {
  const ownedMap = STATE.me?.codex?.owned;
  if (kind === 'fish') {
    const fishMap = getOwnedFishMap();
    if (!fishMap && !STATE.me?.ok) return null;
    const entry = fishMap?.[item.fish_id];
    if (entry?.owned) {
      const kg = Number(entry.best_weight_kg || 0);
      return {
        owned: true,
        label: kg > 0 ? `[Đã Câu • ${kg.toFixed(2)}kg]` : '[Đã Câu]',
        cls: 'own-yes',
      };
    }
    return { owned: false, label: '[Chưa Câu]', cls: 'own-no' };
  }
  if (!ownedMap) return null;
  if (kind === 'pet') {
    const entry = ownedMap.pets?.[item.pet_type];
    if (entry?.is_hon_nguyen) return { owned: true, label: '[Hồn Nguyên]', cls: 'own-hn' };
    if (entry?.is_evolved) return { owned: true, label: '[Chân Thần]', cls: 'own-evo' };
    if (entry?.owned) return { owned: true, label: '[Đã Sở Hữu]', cls: 'own-yes' };
    return { owned: false, label: '[Chưa Có]', cls: 'own-no' };
  }
  if (kind === 'equip') {
    const entry = ownedMap.equipment?.[item.item_id];
    if (entry?.is_evolved) return { owned: true, label: '[Chân Thần]', cls: 'own-evo' };
    if (entry?.owned) return { owned: true, label: '[Đã Sở Hữu]', cls: 'own-yes' };
    return { owned: false, label: '[Chưa Có]', cls: 'own-no' };
  }
  if (kind === 'domain') {
    const entry = ownedMap.domains?.[item.id];
    return entry?.owned
      ? { owned: true, label: '[Đã Sở Hữu]', cls: 'own-yes' }
      : { owned: false, label: '[Chưa Có]', cls: 'own-no' };
  }
  if (kind === 'role') {
    const owned = Array.isArray(ownedMap.roles) && ownedMap.roles.includes(item.role_id);
    return owned
      ? { owned: true, label: '[Đã Sở Hữu]', cls: 'own-yes' }
      : { owned: false, label: '[Chưa Có]', cls: 'own-no' };
  }
  if (kind === 'frame') {
    const owned = Array.isArray(ownedMap.frames) && ownedMap.frames.includes(item.frame_id);
    return owned
      ? { owned: true, label: '[Đã Sở Hữu]', cls: 'own-yes' }
      : { owned: false, label: '[Chưa Có]', cls: 'own-no' };
  }
  return null;
}

function matchesOwnFilter(kind, item) {
  if (!STATE.ownFilter || !STATE.me?.codex?.owned) return true;
  const b = getOwnBadge(kind, item);
  if (!b) return true;
  return STATE.ownFilter === 'owned' ? b.owned : !b.owned;
}

function renderOwnBadgeHtml(kind, item) {
  const b = getOwnBadge(kind, item);
  if (!b) return '';
  return `<div class="own-badges-row"><span class="own-pill ${b.cls}">${esc(b.label)}</span></div>`;
}

function getUniqueOwner(kind, item) {
  if (!item?.is_unique || !STATE.uniqueOwners?.ok) return null;
  if (kind === 'pet') {
    return STATE.uniqueOwners.pets?.[String(item.pet_type || '').toLowerCase()] || null;
  }
  if (kind === 'equip') {
    return STATE.uniqueOwners.equipment?.[String(item.item_id || '').toLowerCase()] || null;
  }
  if (kind === 'domain') {
    const dk = item.kind === 'sense' ? 'senses' : item.kind === 'realm' ? 'realms' : 'domains';
    return STATE.uniqueOwners[dk]?.[String(item.id || '').toLowerCase()] || null;
  }
  return null;
}

function renderUniqueOwnerBadgeHtml(kind, item) {
  if (!item?.is_unique) return '';
  const owner = getUniqueOwner(kind, item);
  if (owner?.username) {
    return `<div class="unique-owner-row"><span class="unique-owner-pill is-claimed" title="Chủ sở hữu Độc Nhất toàn server">Chủ: <strong>${esc(owner.username)}</strong></span></div>`;
  }
  if (STATE.uniqueOwners?.ok) {
    return '<div class="unique-owner-row"><span class="unique-owner-pill is-free">Chưa có chủ</span></div>';
  }
  return '';
}

function renderCardMetaBadgesHtml(kind, item, { reserveSlot = false } = {}) {
  const parts = [];
  const own = getOwnBadge(kind, item);
  if (own) {
    parts.push(`<span class="own-pill ${own.cls}">${esc(own.label)}</span>`);
  }
  if (item?.is_unique) {
    const owner = getUniqueOwner(kind, item);
    if (owner?.username) {
      parts.push(`<span class="unique-owner-pill is-claimed" title="Chủ sở hữu Độc Nhất toàn server">Chủ: <strong>${esc(owner.username)}</strong></span>`);
    } else if (STATE.uniqueOwners?.ok) {
      parts.push('<span class="unique-owner-pill is-free">Chưa có chủ</span>');
    }
  }
  if (parts.length) {
    return `<div class="card-meta-badges">${parts.join('')}</div>`;
  }
  return reserveSlot ? '<div class="card-meta-badges is-empty" aria-hidden="true"></div>' : '';
}

function renderModalUniqueOwnerBoxHtml(kind, item) {
  if (!item?.is_unique) return '';
  const owner = getUniqueOwner(kind, item);
  if (owner?.username) {
    return `
      <div class="sec-block">
        <div class="sec-title"><span>Chủ Sở Hữu Độc Nhất Toàn Server</span><span>Độc Bản 1/1</span></div>
        <div class="modal-unique-owner-box is-claimed">
          <span>Chủ sở hữu hiện tại:</span>
          <strong>${esc(owner.username)}</strong>
        </div>
      </div>`;
  }
  return `
    <div class="sec-block">
      <div class="sec-title"><span>Chủ Sở Hữu Độc Nhất Toàn Server</span><span>Bể Quay Mở</span></div>
      <div class="modal-unique-owner-box is-free">
        <span>Chưa có chủ sở hữu &mdash; Có thể quay ra toàn server</span>
      </div>
    </div>`;
}

function matchesItemSearch(qTokens, item, kind) {
  if (!qTokens.length) return true;
  const ownerName = normText(getUniqueOwner(kind, item)?.username || '');
  return qTokens.every((t) => item._blob.includes(t) || (ownerName && ownerName.includes(t)));
}

async function ensureUniqueOwners(force = false) {
  if (!force && STATE.fetching.uniqueOwners) return STATE.fetching.uniqueOwners;
  const p = fetch(`${API_BASE}/api/wiki/unique-owners`, { method: 'GET' })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data && data.ok) {
        STATE.uniqueOwners = data;
        if (STATE.tab === 'pets' && STATE.pets.length) renderPets();
        if (STATE.tab === 'equipment' && STATE.equipment.length) renderEquipment();
        if (STATE.tab === 'domains' && STATE.domains.length) renderDomains();
        if (STATE.modal.open) {
          if (STATE.modal.kind === 'pet') {
            const pet = STATE.pets.find((x) => x.pet_type === STATE.modal.id);
            if (pet) renderPetModal(pet, STATE.modal.form);
          } else if (STATE.modal.kind === 'equip') {
            const eq = STATE.equipment.find((x) => x.item_id === STATE.modal.id);
            if (eq) renderEquipModal(eq, STATE.modal.form);
          } else if (STATE.modal.kind === 'domain') {
            const dom = STATE.domains.find((x) => x.id === STATE.modal.id);
            if (dom) renderDomainModal(dom);
          }
        }
      }
      return STATE.uniqueOwners;
    })
    .catch(() => STATE.uniqueOwners);
  STATE.fetching.uniqueOwners = p;
  return p;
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
        p.is_vampire ? 'huyet toc vampire mat do huyet vuc cuu cuc 6 cuu cuc' : '',
        p.is_angel ? 'thien than angel thien su van tuong' : '',
        p.is_elf ? 'tinh linh elf nu hoang' : '',
        p.hn ? 'hon nguyen toi thuong hon nguyen' : '',
        p.evo ? 'chan than toi thuong chan than' : '',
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
        e.owner_pet_name,
        e.owner_pet_id,
        e.ultimate_s2?.name,
        e.ultimate_s2?.desc || e.ultimate_s2?.description,
        e.ultimate_s3?.name,
        e.ultimate_s3?.desc || e.ultimate_s3?.description,
        e.genesis_s3?.name,
        e.genesis_s3?.desc,
        e.is_signature ? 'cuu cuc chuyen vu quay tran tran bao' : '',
      ].join(' ')
    ),
  }));
  return STATE.equipment;
}

async function ensurePhapTuong() {
  if (STATE.phapTuong) return STATE.phapTuong;
  const data = await fetchJsonOnce('phapTuong', 'phap_tuong.json');
  STATE.phapTuong = data;
  return data;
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
        d.owner_pet_name,
        d.owner_pet_id,
        d.source_label,
        d.is_signature_domain ? 'cuu cuc huyet vuc vampire quaytran 6 cuu cuc' : '',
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

async function ensureFishing() {
  if (STATE.fishing) return STATE.fishing;
  const data = await fetchJsonOnce('fishing', 'fishing.json');
  data.fish = (data.fish || []).map((f) => ({
    ...f,
    _blob: normText(
      [
        f.fish_id,
        f.name,
        f.ground_name,
        f.season_label,
        f.rarity_label,
        f.preferred_tension_label,
        (f.taste_labels || []).join(' '),
        f.desc,
      ].join(' ')
    ),
  }));
  STATE.fishing = data;
  return STATE.fishing;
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
  if (tabName === 'phaptuong') ensurePhapTuong().then(renderPhapTuong);
  if (tabName === 'domains') ensureDomains().then(renderDomains);
  if (tabName === 'compare') ensurePets().then(renderCompareInit);
  if (tabName === 'roles') STATE.portalRefreshers.roles?.();
  if (tabName === 'frames') STATE.portalRefreshers.frames?.();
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

function getPetApexTierOrder(p) {
  if (!p) return 0;
  if (p.display_rarity_key === 'supreme' || p.is_exclusive_fuyumi) return 8;
  if (p.hn) return 7;
  if (p.evo && p.display_rarity_key === 'unique_supreme') return 6;
  if (p.evo) return 5;
  return RARITY_ORDER[p.display_rarity_key] || 0;
}

function resolvePetActiveCardForm(p, evoFilter, viewForm, rarFilter = '') {
  if (evoFilter === 'base_only') return 'base';
  if (evoFilter === 'hn' || rarFilter === 'hon_nguyen') return p.hn ? 'hn' : (p.evo ? 'evo' : 'base');
  if (evoFilter === 'evo' || rarFilter === 'evolved_supreme') {
    if (viewForm === 'hn' && p.hn) return 'hn';
    return p.evo ? 'evo' : 'base';
  }
  if (viewForm === 'base') return 'base';
  if (viewForm === 'evo') return p.evo ? 'evo' : 'base';
  return p.hn ? 'hn' : (p.evo ? 'evo' : 'base');
}

function getPetSpeciesMeta(p) {
  if (p?.is_vampire) return { key: 'vampire', cls: 'is-vampire', label: 'Vampire' };
  if (p?.is_angel) return { key: 'angel', cls: 'is-angel', label: 'Angel' };
  if (p?.is_elf) return { key: 'elf', cls: 'is-elf', label: 'Elf' };
  if (p?.is_kemonomimi) return { key: 'kemo', cls: 'is-kemo', label: 'Thú Nhân' };
  return { key: 'beast', cls: 'is-beast', label: p?.species_label || 'Linh Thú' };
}

function syncPetSpeciesPills() {
  document.querySelectorAll('#pet-species-pills .kind-pill').forEach((b) => {
    b.classList.toggle('active', b.dataset.species === STATE.petSpeciesPill);
  });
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
  const spPill = STATE.petSpeciesPill;
  const sort = sortEl.value;
  const viewForm = document.getElementById('pet-view-form')?.value || 'hn';

  const rows = STATE.pets
    .filter((p) => {
      if (!matchesItemSearch(qTokens, p, 'pet')) return false;
      if (el && p.element !== el) return false;
      if (rar === 'hon_nguyen') {
        if (!p.hn) return false;
      } else if (rar === 'evolved_supreme') {
        if (!p.evo) return false;
      } else if (rar && p.display_rarity_key !== rar) {
        return false;
      }
      if (evo === 'hn' && !p.hn) return false;
      if (evo === 'evo' && !p.evo) return false;
      if (evo === 'base_only' && p.evo) return false;
      if (evo === 'vampire' && !p.is_vampire) return false;
      if (evo === 'kemo' && (!p.is_kemonomimi || p.is_elf || p.is_angel || p.is_vampire)) return false;
      if (evo === 'elf' && !p.is_elf) return false;
      if (evo === 'angel' && !p.is_angel) return false;
      if (evo === 'starter' && !p.is_starter) return false;
      if (spPill === 'vampire' && !p.is_vampire) return false;
      if (spPill === 'kemo' && (!p.is_kemonomimi || p.is_elf || p.is_angel || p.is_vampire)) return false;
      if (spPill === 'elf' && !p.is_elf) return false;
      if (spPill === 'angel' && !p.is_angel) return false;
      if (spPill === 'beast' && (p.is_kemonomimi || p.is_elf || p.is_angel || p.is_vampire)) return false;
      if (sp && p.species_tag !== sp) return false;
      if (!matchesOwnFilter('pet', p)) return false;
      return true;
    })
    .sort((a, b) => {
      const stA = getPetFormStats(a, resolvePetActiveCardForm(a, evo, viewForm, rar));
      const stB = getPetFormStats(b, resolvePetActiveCardForm(b, evo, viewForm, rar));
      if (sort === 'rarity') {
        const rd = getPetApexTierOrder(b) - getPetApexTierOrder(a);
        return rd || (stB.power - stA.power);
      }
      if (sort === 'ecp') {
        const eA = Number(a.ecp_v30 || 0);
        const eB = Number(b.ecp_v30 || 0);
        return (eB - eA) || (getPetApexTierOrder(b) - getPetApexTierOrder(a)) || (stB.power - stA.power);
      }
      if (sort === 'power') return (stB.power - stA.power) || (getPetApexTierOrder(b) - getPetApexTierOrder(a));
      if (sort === 'atk') return (stB.atk - stA.atk) || (getPetApexTierOrder(b) - getPetApexTierOrder(a));
      if (sort === 'def') return (stB.def - stA.def) || (getPetApexTierOrder(b) - getPetApexTierOrder(a));
      if (sort === 'spd') return (stB.spd - stA.spd) || (getPetApexTierOrder(b) - getPetApexTierOrder(a));
      if (sort === 'hp') return (stB.hp - stA.hp) || (getPetApexTierOrder(b) - getPetApexTierOrder(a));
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
  if (spPill) {
    const spLabelMap = { vampire: 'Huyết Tộc / Vampire', kemo: 'Thú Nhân / Kemonomimi', elf: 'Tinh Linh / Elf', angel: 'Thiên Thần / Angel', beast: 'Thuần Linh Thú' };
    chips.push({ label: `Nhóm loài: ${spLabelMap[spPill] || spPill}`, clear: () => { STATE.petSpeciesPill = ''; syncPetSpeciesPills(); renderPets(); } });
  }
  if (sp) chips.push({ label: `Loài: ${spEl.selectedOptions[0]?.textContent || sp}`, clear: () => { spEl.value = ''; renderPets(); } });
  if (STATE.ownFilter && STATE.me?.codex?.owned) {
    chips.push({
      label: STATE.ownFilter === 'owned' ? 'Sở hữu: Đã sở hữu' : 'Sở hữu: Chưa sở hữu',
      clear: () => { STATE.ownFilter = ''; syncOwnFilterSelect(); renderPets(); },
    });
  }

  const limit = STATE.limits.pets;
  const slice = rows.slice(0, limit);
  renderSummary('pet-summary', slice.length, rows.length, STATE.pets.length, chips, () => {
    qEl.value = '';
    elEl.value = '';
    rarEl.value = '';
    evoEl.value = '';
    STATE.petSpeciesPill = '';
    syncPetSpeciesPills();
    spEl.value = '';
    STATE.ownFilter = '';
    syncOwnFilterSelect();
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
      const defaultForm = resolvePetActiveCardForm(p, evo, viewForm, rar);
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
      const spMeta = getPetSpeciesMeta(p);
      return `
      <article class="card ${p.hn ? 'card-has-hn' : ''}" data-open-kind="pet" data-open-id="${esc(p.pet_type)}" data-open-form="${defaultForm}" tabindex="0">
        <div class="card-top">
          <div class="card-top-row1">
            <div class="card-top-left">${renderElementPill(p.element)}</div>
            <div class="card-top-right"><span class="species-pill ${spMeta.cls}">${esc(spMeta.label)}</span>${capHtml}</div>
          </div>
          <div class="card-top-row2">${renderTierPill(p.display_rarity_key, p.display_rarity_key === 'supreme' ? 'Độc Bản' : p.rarity_label)}${stageTag}</div>
        </div>
        <div class="card-stage is-loading ${hasHnRing ? 'has-hn-ring' : ''}">
          <img class="card-art ${tightCls}" data-stage-img="1" src="${esc(st.img)}" alt="${esc(st.title)}" loading="lazy" decoding="async" width="240" height="240">
          ${ringHtml}
        </div>
        <h3 class="card-title">${esc(formatTitleNoOrphan(st.title))}</h3>
        <div class="card-sub">${esc(p.species_label)}${p.role_label ? ' &bull; ' + esc(p.role_label) : ''}</div>
        ${renderCardMetaBadgesHtml('pet', p, { reserveSlot: true })}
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
      if (!matchesItemSearch(qTokens, e, 'equip')) return false;
      if (slot && e.slot !== slot) return false;
      if (el && e.element !== el) return false;
      if (rar && e.display_rarity_key !== rar) return false;
      if (evo === 'evo' && !e.evo) return false;
      if (evo === 'sig' && !e.is_signature) return false;
      if (!matchesOwnFilter('equip', e)) return false;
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
  if (evo) chips.push({ label: evo === 'sig' ? 'Chuyên Vũ Cứu Cực' : 'Có Chân Thần', clear: () => { evoEl.value = ''; renderEquipment(); } });
  if (STATE.ownFilter && STATE.me?.codex?.owned) {
    chips.push({
      label: STATE.ownFilter === 'owned' ? 'Sở hữu: Đã sở hữu' : 'Sở hữu: Chưa sở hữu',
      clear: () => { STATE.ownFilter = ''; syncOwnFilterSelect(); renderEquipment(); },
    });
  }

  const limit = STATE.limits.equipment;
  const slice = rows.slice(0, limit);
  renderSummary('eq-summary', slice.length, rows.length, STATE.equipment.length, chips, () => {
    qEl.value = '';
    slotEl.value = '';
    elEl.value = '';
    rarEl.value = '';
    evoEl.value = '';
    STATE.ownFilter = '';
    syncOwnFilterSelect();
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

      const isSig = Boolean(e.is_signature);
      const cardCap = isSig
        ? '<span class="cap-pill cap-hn">3 DẠNG • R1–R5</span>'
        : (e.evo ? '<span class="cap-pill cap-evo">CT</span>' : '');
      const cardSub = isSig && e.owner_pet_name
        ? `${esc(e.slot_label)} &bull; Chuyên Vũ ${esc(e.owner_pet_name)}`
        : esc(e.slot_label);

      return `
      <article class="card ${isSig ? 'card-has-hn' : ''}" data-open-kind="equip" data-open-id="${esc(e.item_id)}" data-open-form="${isSig ? 's1' : 'base'}" tabindex="0">
        <div class="card-top">
          <div class="card-top-row1">
            <div class="card-top-left">${renderElementPill(e.element)}</div>
            <div class="card-top-right">${cardCap}</div>
          </div>
          <div class="card-top-row2">${renderTierPill(isSig ? 'cuu_cuc_s3' : e.display_rarity_key, e.rarity_label)}</div>
        </div>
        <div class="card-stage is-loading">
          <img class="card-art" data-stage-img="1" src="${esc(e.image_url)}" alt="${esc(e.item_name)}" loading="lazy" decoding="async" width="240" height="240">
        </div>
        <h3 class="card-title">${esc(formatTitleNoOrphan(e.item_name))}</h3>
        <div class="card-sub">${cardSub}</div>
        ${renderCardMetaBadgesHtml('equip', e)}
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

function renderPhapTuong() {
  const data = STATE.phapTuong;
  const grid = document.getElementById('pt-grid');
  const tsGrid = document.getElementById('pt-thai-so-grid');
  const lnStrip = document.getElementById('pt-linh-nguyen-strip');
  if (!data || !grid) return;

  const qEl = document.getElementById('pt-q');
  const elEl = document.getElementById('pt-el');
  const realmEl = document.getElementById('pt-realm');
  const qTokens = normText(qEl?.value || '').split(' ').filter(Boolean);
  const elFilter = elEl?.value || '';
  const realmKey = realmEl?.value || 'hon_nguyen';

  if (lnStrip && !lnStrip.dataset.rendered) {
    lnStrip.dataset.rendered = '1';
    lnStrip.innerHTML = (data.linh_nguyen || []).map((ln) => `
      <div class="pt-ln-chip" title="${esc(ln.description)}">
        <img src="${esc(ln.image_url)}" alt="${esc(ln.name_vi)}" width="28" height="28" loading="lazy">
        <div class="pt-ln-info">
          <strong>${esc(ln.rarity)}</strong>
          <span>${ln.can_craft_from_lower ? 'Ghép 5:1 / 25:1' : (ln.tier_key === 'hon_nguyen' ? 'Khóa Cứng' : '~1.000 LT')}</span>
        </div>
      </div>`).join('');
  }

  const showThaiSo = realmKey === 'thai_so';
  if (tsGrid) tsGrid.classList.toggle('hidden', !showThaiSo);
  grid.classList.toggle('hidden', showThaiSo);

  if (showThaiSo && tsGrid) {
    const rows = (data.thai_so_icons || []).filter((ts) => {
      if (elFilter && ts.element !== elFilter) return false;
      if (qTokens.length) {
        const blob = normText(`${ts.name_vi} ${ts.element} ${ts.rarity} thai so 3/3 400%`);
        if (!qTokens.every((t) => blob.includes(t))) return false;
      }
      return true;
    });
    const chips = [];
    if (qTokens.length) chips.push({ label: `Tìm: "${qEl.value.trim()}"`, clear: () => { qEl.value = ''; renderPhapTuong(); } });
    if (elFilter) chips.push({ label: `Hệ: ${elFilter}`, clear: () => { elEl.value = ''; renderPhapTuong(); } });
    renderSummary('pt-summary', rows.length, rows.length, (data.thai_so_icons || []).length, chips, () => {
      if (qEl) qEl.value = '';
      if (elEl) elEl.value = '';
      if (realmEl) realmEl.value = 'hon_nguyen';
      renderPhapTuong();
    });
    tsGrid.innerHTML = rows.map((ts) => {
      const elBranches = (data.branches || []).filter((b) => b.element_slug === ts.element_slug);
      return `
      <article class="card card-has-hn">
        <div class="card-top">
          <div class="card-top-row1">
            <div class="card-top-left">${renderElementPill(ts.element)}</div>
            <div class="card-top-right"><span class="cap-pill cap-hn">3/3 • 400% MAX</span></div>
          </div>
          <div class="card-top-row2">${renderTierPill('cuu_cuc_s3', ts.rarity)}</div>
        </div>
        <div class="card-stage">
          <img class="card-art" data-stage-img="1" src="${esc(ts.image_url)}" alt="${esc(ts.name_vi)}" width="240" height="240">
        </div>
        <h3 class="card-title">Thái Sơ • ${esc(ts.element)}</h3>
        <div class="card-sub">Hợp Nhất 3/3 Nhánh • 300% → 400%</div>
        <div class="card-stats">
          ${elBranches.map((b) => `<div class="mini-stat"><span>${esc(b.branch_key.toUpperCase())}</span><strong>+${Math.round(b.base_rate * 400 * 3)}%</strong></div>`).join('')}
        </div>
        <p class="card-hax-line">${esc(elBranches.map((b) => b.name_vi).join(' + '))}</p>
      </article>`;
    }).join('') || '<div class="empty-state">Không tìm thấy Thái Sơ Pháp Tướng phù hợp.</div>';
    bindImageFallback(tsGrid);
    return;
  }

  const realmLabelMap = {
    hon_nguyen: 'Hồn Nguyên (×3.0)',
    chan_than: 'Chân Thần (×2.45)',
    doc_nhat: 'Độc Nhất (×2.0)',
    than_thoai: 'Thần Thoại (×1.65)',
  };
  const realmMultMap = {
    hon_nguyen: 3.0,
    chan_than: 2.45,
    doc_nhat: 2.0,
    than_thoai: 1.65,
  };
  const tierMult = realmMultMap[realmKey] || 3.0;
  const rows = (data.branches || []).filter((b) => {
    if (elFilter && b.element !== elFilter) return false;
    if (qTokens.length) {
      const blob = normText(`${b.name_vi} ${b.element} ${b.branch_key} ${b.description_vi} ${b.mechanic_key}`);
      if (!qTokens.every((t) => blob.includes(t))) return false;
    }
    return true;
  });
  const cntEl = document.getElementById('cnt-tab-phaptuong');
  if (cntEl) cntEl.textContent = String(rows.length);

  const chips = [];
  if (qTokens.length) chips.push({ label: `Tìm: "${qEl.value.trim()}"`, clear: () => { qEl.value = ''; renderPhapTuong(); } });
  if (elFilter) chips.push({ label: `Hệ: ${elFilter}`, clear: () => { elEl.value = ''; renderPhapTuong(); } });
  renderSummary('pt-summary', rows.length, rows.length, (data.branches || []).length, chips, () => {
    if (qEl) qEl.value = '';
    if (elEl) elEl.value = '';
    renderPhapTuong();
  });

  grid.innerHTML = rows.map((b) => {
    const imgUrl = b.realm_icons?.[realmKey] || b.realm_icons?.hon_nguyen || '';
    const pct100 = +(b.base_rate * 100 * tierMult).toFixed(1);
    const pct200 = +(b.base_rate * 200 * tierMult).toFixed(1);
    const pct400 = +(b.base_rate * 400 * tierMult).toFixed(1);
    return `
    <article class="card">
      <div class="card-top">
        <div class="card-top-row1">
          <div class="card-top-left">${renderElementPill(b.element)}</div>
          <div class="card-top-right"><span class="cap-pill cap-evo">Nhánh ${esc(b.branch_key.toUpperCase())}</span></div>
        </div>
        <div class="card-top-row2">${renderTierPill(realmKey === 'hon_nguyen' ? 'hon_nguyen' : realmKey === 'chan_than' ? 'evolved_supreme' : realmKey === 'doc_nhat' ? 'unique_supreme' : 'mythic', realmLabelMap[realmKey] || realmKey)}</div>
      </div>
      <div class="card-stage">
        <img class="card-art" data-stage-img="1" src="${esc(imgUrl)}" alt="${esc(b.name_vi)}" width="240" height="240">
      </div>
      <h3 class="card-title">${esc(b.name_vi)}</h3>
      <div class="card-sub">Hệ ${esc(b.element)} &bull; Nhánh ${esc(b.branch_key)}</div>
      <div class="card-stats">
        <div class="mini-stat"><span>100%</span><strong>+${pct100}%</strong></div>
        <div class="mini-stat"><span>200%</span><strong>+${pct200}%</strong></div>
        <div class="mini-stat"><span>Thái Sơ</span><strong>+${pct400}%</strong></div>
      </div>
      <p class="card-hax-line">${esc(b.description_vi)}</p>
    </article>`;
  }).join('') || '<div class="empty-state">Không tìm thấy nhánh Pháp Tướng phù hợp.</div>';
  bindImageFallback(grid);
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
      if (!matchesItemSearch(qTokens, d, 'domain')) return false;
      if (el && d.element !== el) return false;
      if (rar && d.display_rarity_key !== rar) return false;
      if (feat === 'dao_ap' && !d.dao_ap) return false;
      if (feat === 'pierce' && !d.enemy_active_debuff_pierce) return false;
      if (feat === 'suppress' && !d.enemy_buff_suppression) return false;
      if (!matchesOwnFilter('domain', d)) return false;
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
  if (STATE.ownFilter && STATE.me?.codex?.owned) {
    chips.push({
      label: STATE.ownFilter === 'owned' ? 'Sở hữu: Đã sở hữu' : 'Sở hữu: Chưa sở hữu',
      clear: () => { STATE.ownFilter = ''; syncOwnFilterSelect(); renderDomains(); },
    });
  }

  const limit = STATE.limits.domains;
  const slice = rows.slice(0, limit);
  renderSummary('dom-summary', slice.length, rows.length, STATE.domains.length, chips, () => {
    STATE.domKind = '';
    syncKindPills();
    qEl.value = '';
    elEl.value = '';
    rarEl.value = '';
    featEl.value = '';
    STATE.ownFilter = '';
    syncOwnFilterSelect();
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
      const isSigDom = Boolean(d.is_signature_domain);
      const cardCapDom = isSigDom
        ? '<span class="cap-pill cap-hn">3 DẠNG • R1–R5</span>'
        : (lm ? `<span class="cap-pill cap-evo">${esc(lm)}</span>` : '');
      const domSub = isSigDom && d.owner_pet_name
        ? `${esc(d.kind_label)} &bull; Huyết Vực ${esc(d.owner_pet_name)}`
        : `${esc(d.kind_label)}${d.dao_ap ? ' &bull; Có Đạo Áp' : ''}`;
      return `
      <article class="card ${isSigDom ? 'card-has-hn' : ''}" data-open-kind="domain" data-open-id="${esc(d.id)}" tabindex="0">
        <div class="card-top">
          <div class="card-top-row1">
            <div class="card-top-left">${d.element ? renderElementPill(d.element) : `<span class="pill">${esc(d.kind_label)}</span>`}</div>
            <div class="card-top-right">${cardCapDom}</div>
          </div>
          <div class="card-top-row2">${renderTierPill(isSigDom ? 'cuu_cuc_s3' : d.display_rarity_key, d.display_rarity_key === 'supreme' ? 'Độc Bản Fuyumi' : d.rarity_label)}</div>
        </div>
        <div class="card-stage is-loading">
          <img class="card-art" data-stage-img="1" src="${esc(d.image_url)}" alt="${esc(d.name)}" loading="lazy" decoding="async" width="240" height="240">
        </div>
        <h3 class="card-title">${esc(formatTitleNoOrphan(d.name))}</h3>
        <div class="card-sub">${domSub}</div>
        ${renderCardMetaBadgesHtml('domain', d)}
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
        <div class="sec-title"><span>THẦN KỸ SÁNG THẾ (GENESIS DIVINE)</span><span>${safeForm === 'hn' ? 'Đã Khai Mở' : 'Mở khóa ở Hồn Nguyên'}</span></div>
        <div class="skill-box is-genesis${safeForm === 'hn' ? ' is-genesis-active' : ''}">
          <div class="skill-name">${esc(pet.genesis.name)}</div>
          <p class="skill-desc">${highlightSkillText(pet.genesis.desc)}</p>
        </div>
      </div>`
    : '';
  const hnCrestUrl = safeForm === 'hn' ? (pet.hon_nguyen_icon_url || pet.hn?.hon_nguyen_icon_url || '') : '';
  const hnCrestHtml = hnCrestUrl
    ? `<button type="button" class="hn-portrait-crest-btn" data-zoom-url="${esc(hnCrestUrl)}" data-zoom-title="Huy Hiệu Chân Dung Hồn Nguyên — ${esc(st.title)}" aria-label="Phóng to Huy Hiệu Hồn Nguyên ${esc(st.title)}"><img src="${esc(hnCrestUrl)}" alt="Huy hiệu Hồn Nguyên ${esc(st.title)}" width="54" height="54"></button>`
    : '';

  const sigRelics = STATE.equipment
    .filter((e) => e.is_signature && e.owner_pet_id === pet.pet_type)
    .sort((a, b) => ({ weapon: 0, gem: 1, soul: 2 }[a.slot] ?? 9) - ({ weapon: 0, gem: 1, soul: 2 }[b.slot] ?? 9));
  const sigDomainsFromState = STATE.domains
    .filter((d) => d.is_signature_domain && d.owner_pet_id === pet.pet_type)
    .sort((a, b) => ({ domain: 0, sense: 1, realm: 2 }[a.kind] ?? 9) - ({ domain: 0, sense: 1, realm: 2 }[b.kind] ?? 9));
  const sigDomains = sigDomainsFromState.length
    ? sigDomainsFromState
    : (Array.isArray(pet.signature_domains) ? pet.signature_domains : []);
  const hasAngelSig = Boolean(pet.is_angel || sigRelics.some((r) => r.is_angel_universal_relic));
  const angelSigNote = hasAngelSig
    ? `<div class="sig-awakening-strip"><strong>Đặc Quyền Thiên Sứ Vạn Tương:</strong> Đeo Khác Chủ trên 15 Trấn Angel nhận <strong>1.14&times;</strong> Chỉ Số Dạng 1 (nhân Tinh Luyện R1&ndash;R5) + 100% HAX; mặc 2 hoặc 3 món Angel kích hoạt <strong>Set 2/3 (+8% SPD &amp; +6% Toàn Chỉ Số)</strong>.</div>`
    : '';
  const sigRelicsHtml = sigRelics.length
    ? `
      <div class="sec-block">
        <div class="sec-title"><span>Bộ 3 Trấn Bảo Cứu Cực Chuyên Vũ (Bấm xem chi tiết)</span><span>/quaytran &bull; 3 Dạng &bull; R1–R5</span></div>
        <div class="cosmetic-grid sig-showcase-grid">
          ${sigRelics.map((r) => `
            <button type="button" class="cos-card sig-showcase-card" data-jump-equip="${esc(r.item_id)}" data-jump-form="s3" aria-label="Xem ${esc(r.slot_label)} ${esc(r.item_name)}">
              <span class="pill rar-cuu_cuc_s3 sig-slot-pill">${esc(r.slot_label)} &bull; Dạng 3</span>
              <div class="cos-thumb sig-thumb">
                <img src="${esc(r.stage_images?.[3] || r.image_url)}" alt="${esc(r.item_name)}">
              </div>
              <span class="cos-label sig-card-name">${esc(r.item_name)}</span>
              ${r.hax_skill ? `<span class="sig-card-sub">${esc(r.hax_skill)}</span>` : ''}
            </button>`).join('')}
        </div>
        <div class="sig-awakening-strip">
          <strong>Phí Thức Tỉnh Chuyên Vũ:</strong> Dạng 2 (Chân Thần+): <strong>80 TT + 80.000 LT</strong> &bull; Dạng 3 (Hồn Nguyên): <strong>160 TT + 180.000 LT</strong>
        </div>
        ${angelSigNote}
      </div>`
    : (sigDomains.length
      ? `
      <div class="sec-block">
        <div class="sec-title"><span>Bộ 3 Huyết Vực Cứu Cực Chuyên Vực (3/3 &bull; Bấm xem chi tiết)</span><span>/quaytran &bull; 3 Dạng &bull; R1–R5</span></div>
        <div class="cosmetic-grid sig-showcase-grid">
          ${sigDomains.map((d) => `
            <button type="button" class="cos-card sig-showcase-card" data-jump-domain="${esc(d.id)}" aria-label="Xem ${esc(d.kind_label)} ${esc(d.name)}">
              <span class="pill rar-cuu_cuc_s3 sig-slot-pill">${esc(d.kind_label)} &bull; Dạng 3</span>
              <div class="cos-thumb sig-thumb">
                <img src="${esc(d.stage_images?.[3] || d.image_url)}" alt="${esc(d.name)}">
              </div>
              <span class="cos-label sig-card-name">${esc(d.name)}</span>
              ${d.element ? `<span class="sig-card-sub">${esc(d.element)}</span>` : ''}
            </button>`).join('')}
        </div>
        <div class="sig-awakening-strip">
          <strong>Luật 6-Cứu-Cực Huyết Tộc (Vampire):</strong> Đeo đủ <strong>3/3 Huyết Vực Cứu Cực</strong> giữ <strong>100%</strong> sức mạnh (Dạng 1&ndash;3, Tinh Luyện R1&ndash;R5 &amp; Khắc Ấn D&ndash;S); khi mặc kèm 3 Pháp Bảo Cứu Cực hưởng <strong>70%</strong> chỉ số &amp; HAX Bậc 1 (0% Set Pháp Bảo).
        </div>
      </div>`
      : '');

  const recWeapons = STATE.equipment
    .filter((e) => !e.is_signature && e.element === pet.element && e.slot === 'weapon' && (e.display_rarity_key === 'unique_supreme' || e.display_rarity_key === 'mythic'))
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
        <div class="modal-title-row">
          ${hnCrestHtml}
          <div class="modal-title-col">
            <h2 class="modal-title" id="modal-entity-title">${esc(formatTitleNoOrphan(st.title))}</h2>
            ${st.sub ? `<div class="modal-subtitle">${esc(st.sub)}</div>` : ''}
          </div>
        </div>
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
          ${Number(pet.ecp_v30) > 0 ? `
          <div class="stat-tile full-span stat-tile-ecp">
            <div class="stat-head">
              <span>Sức Mạnh ECP v3.0 (Lv.100 10 sao • Hồn Nguyên)</span>
              <strong class="stat-val num-mono">${fmtNum(pet.ecp_v30)} ECP${pet.meta_v30_rank ? ` • Top #${pet.meta_v30_rank}` : ''}</strong>
            </div>
            <div class="stat-bar"><div class="stat-bar-fill is-ecp" style="width:${Math.max(8, Math.min(100, Math.round((pet.ecp_v30 / 205000) * 100)))}%"></div></div>
          </div>` : ''}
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
      ${sigRelicsHtml}
      ${renderModalUniqueOwnerBoxHtml('pet', pet)}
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
    btn.onclick = () => {
      const targetEq = STATE.equipment.find((e) => e.item_id === btn.dataset.jumpEquip);
      const nextForm = btn.dataset.jumpForm || (targetEq?.is_signature ? 's3' : 'base');
      openModal('equip', btn.dataset.jumpEquip, nextForm);
    };
  });
  document.querySelectorAll('#modal-body [data-jump-domain]').forEach((btn) => {
    btn.onclick = () => openModal('domain', btn.dataset.jumpDomain, 'base');
  });
  bindCopyButtons();
}

function renderEquipModal(eq, form) {
  const isSig = Boolean(eq.is_signature);
  if (isSig) {
    const stageNum = form === 's3' || form === 'hn' ? 3 : (form === 's2' || form === 'evo' ? 2 : 1);
    const safeForm = `s${stageNum}`;
    STATE.modal.form = safeForm;
    const refine = Math.max(1, Math.min(5, Number(STATE.modal.sigRefine || 1)));
    const refineCfg = eq.refinement_config?.[refine] || { statMult: 1 + 0.06 * (refine - 1), critBonus: refine - 1 };
    const refineMult = Number(refineCfg.statMult || 1);
    const baseSt = eq.stage_stats?.[1] || {
      bonus_atk: eq.bonus_atk,
      bonus_def: eq.bonus_def,
      bonus_spd: eq.bonus_spd,
      bonus_hp: eq.bonus_hp,
      bonus_crit: eq.bonus_crit,
    };
    const curRaw = eq.stage_stats?.[stageNum] || baseSt;
    const baseAtk = Number(baseSt.bonus_atk ?? baseSt.atk ?? eq.bonus_atk ?? 0);
    const baseDef = Number(baseSt.bonus_def ?? baseSt.def ?? eq.bonus_def ?? 0);
    const baseSpd = Number(baseSt.bonus_spd ?? baseSt.spd ?? eq.bonus_spd ?? 0);
    const baseHp = Number(baseSt.bonus_hp ?? baseSt.hp ?? eq.bonus_hp ?? 0);
    const baseCrit = Number(baseSt.bonus_crit ?? baseSt.crit ?? eq.bonus_crit ?? 0);
    const atk = Math.round(Number(curRaw.bonus_atk ?? curRaw.atk ?? baseAtk) * refineMult);
    const def = Math.round(Number(curRaw.bonus_def ?? curRaw.def ?? baseDef) * refineMult);
    const spd = Math.round(Number(curRaw.bonus_spd ?? curRaw.spd ?? baseSpd) * refineMult);
    const hp = Math.round(Number(curRaw.bonus_hp ?? curRaw.hp ?? baseHp) * refineMult);
    const rawStageCrit = Number(curRaw.bonus_crit ?? curRaw.crit ?? baseCrit);
    const crit = baseCrit > 0 ? Number((rawStageCrit + Number(refineCfg.critBonus || 0)).toFixed(2)) : 0;
    const img = eq.stage_images?.[stageNum] || eq.image_url;
    const stageTitle = stageNum === 3 ? 'Dạng 3 • Sáng Thế' : stageNum === 2 ? 'Dạng 2 • Thức Tỉnh' : 'Dạng 1 • Sơ Khởi';
    const tierCls = `cuu_cuc_s${stageNum}`;

    const tiles = [];
    const addTile = (label, cur, base, suffix = '') => {
      if (!cur && !base) return;
      const d = cur > base ? `<span class="stat-delta">(+${fmtNum(cur - base)}${suffix})</span>` : '';
      tiles.push(`<div class="stat-tile"><div class="stat-head"><span>${label}</span><strong class="stat-val">${fmtSigned(cur)}${suffix}${d}</strong></div></div>`);
    };
    addTile('ATK Cộng Thêm', atk, baseAtk);
    addTile('DEF Cộng Thêm', def, baseDef);
    addTile('SPD Cộng Thêm', spd, baseSpd);
    addTile('HP Cộng Thêm', hp, baseHp);
    addTile('Bạo Kích (CRIT)', crit, baseCrit, '%');

    const ultObj = stageNum >= 3 ? (eq.ultimate_s3 || eq.ultimate_s2) : eq.ultimate_s2;
    const ultDesc = ultObj ? (ultObj.desc || ultObj.description || '') : '';
    const ultCd = ultObj ? (ultObj.cooldownTurns || (stageNum >= 3 ? 2 : 3)) : 3;
    const ultHtml = ultObj
      ? `
      <div class="sec-block">
        <div class="sec-title"><span>Tuyệt Kỹ Chuyên Vũ (${stageNum >= 3 ? 'Dạng 3 Cường Hóa' : 'Dạng 2+'})</span><span>CD ${ultCd} HIỆP &bull; ${stageNum >= 2 ? 'Đã Khai Mở' : 'Mở khóa ở Dạng 2'}</span></div>
        <div class="skill-box is-ult">
          <div class="skill-name">${esc(ultObj.name || 'Tuyệt Kỹ Chuyên Vũ')}</div>
          <p class="skill-desc">${highlightSkillText(ultDesc || 'Khai mở khi nâng Trấn Bảo lên Dạng 2 & Dạng 3 cho đúng Chủ Nhân.')}</p>
        </div>
      </div>`
      : '';

    const genHtml = eq.genesis_s3
      ? `
      <div class="sec-block">
        <div class="sec-title"><span>THẦN KỸ SÁNG THẾ CHUYÊN VŨ (DẠNG 3)</span><span>${stageNum >= 3 ? 'Đã Khai Mở' : 'Mở khóa ở Dạng 3'}</span></div>
        <div class="skill-box is-genesis${stageNum >= 3 ? ' is-genesis-active' : ''}">
          <div class="skill-name">${esc(eq.genesis_s3.name || 'Thần Kỹ Sáng Thế')}</div>
          <p class="skill-desc">${highlightSkillText(eq.genesis_s3.desc || '')}</p>
        </div>
      </div>`
      : '';

    const s2Cfg = eq.stage_configs?.[2] || { ttCost: 80, ltCost: 80000 };
    const s3Cfg = eq.stage_configs?.[3] || { ttCost: 160, ltCost: 180000 };
    const s2CostStr = `${fmtNum(s2Cfg.ttCost || 80)} TT + ${fmtNum(s2Cfg.ltCost || 80000)} LT`;
    const s3CostStr = `${fmtNum(s3Cfg.ttCost || 160)} TT + ${fmtNum(s3Cfg.ltCost || 180000)} LT`;
    const angelBadgeHtml = eq.is_angel_universal_relic
      ? '<span class="species-pill is-angel">Thiên Sứ Vạn Tương &bull; 1.14&times; Khác Chủ</span>'
      : '';
    const ownerHtml = eq.owner_pet_id
      ? `
      <div class="sec-block">
        <div class="sec-title"><span>Chủ Nhân Đích Thực &amp; Quy Tắc Bộ Chuyên Vũ</span><span>Set 2/3 &amp; 3/3</span></div>
        <div class="chip-link-row" style="margin-bottom:8px">
          <button type="button" class="chip-link" data-jump-pet="${esc(eq.owner_pet_id)}"><span>Xem Chủ Nhân: ${esc(eq.owner_pet_name || eq.owner_pet_id)}</span></button>
        </div>
        <p class="skill-desc">
          <strong>Set Chuyên Vũ:</strong> ${esc(eq.set_bonus_text || '1/3: +15% Chỉ Số (+10–20% Cộng Hưởng) • 2/3: +28% Chỉ Số, +12% Xuyên DEF, +1 Linh Mạch • 3/3: +45% Chỉ Số, +20% Xuyên DEF, +15% ST Kỹ Năng, +2 Linh Mạch & Đồng Kích 3 Trấn.')}<br>
          <strong>Khác Chủ:</strong> ${esc(eq.off_owner_rule || 'Giữ 100% Chỉ Số & HAX Dạng 1 (+ Tinh Luyện R1–R5).')}
        </p>
        <div class="sig-awakening-strip">
          <strong>Chi phí Thức Tỉnh Chuyên Vũ:</strong> Dạng 2 (Chân Thần+): <strong>${s2CostStr}</strong> &bull; Dạng 3 (Hồn Nguyên): <strong>${s3CostStr}</strong>
        </div>
      </div>`
      : '';

    document.getElementById('modal-crumb').textContent = `Chuyên Vũ Cứu Cực • /info ${eq.item_id}`;
    document.getElementById('modal-body').innerHTML = `
      <div class="modal-left">
        <div class="modal-stage">
          <div class="modal-stage-scrim"></div>
          <div class="stage-top-badges">
            ${renderElementPill(eq.element)}
            <span class="pill ${tierCls}">Cứu Cực • R${refine}</span>
          </div>
          <img class="modal-stage-art" src="${esc(img)}" alt="${esc(eq.item_name)} (${stageTitle})">
          <div class="stage-bottom-bar"><span></span><button type="button" class="stage-btn" id="open-stage-zoom">Phóng HD</button></div>
        </div>
        <div class="form-switcher-label">Chọn Dạng Chuyên Vũ (Phím 1 / 2 / 3)</div>
        <div class="form-switcher">
          <button type="button" class="form-btn ${stageNum === 1 ? 'active' : ''}" data-form="s1">${renderTierPill('cuu_cuc_s1', 'Dạng 1')}</button>
          <button type="button" class="form-btn ${stageNum === 2 ? 'active' : ''}" data-form="s2">${renderTierPill('cuu_cuc_s2', 'Dạng 2')}</button>
          <button type="button" class="form-btn ${stageNum === 3 ? 'active' : ''}" data-form="s3">${renderTierPill('cuu_cuc_s3', 'Dạng 3')}</button>
        </div>
        <div class="form-switcher-label">Tinh Luyện Chuyên Vũ (+6% Chỉ số / bậc)</div>
        <div class="sig-refine-bar" role="group" aria-label="Chọn bậc Tinh Luyện R1 đến R5">
          ${[1, 2, 3, 4, 5].map((r) => `<button type="button" class="sig-refine-btn ${r === refine ? 'active' : ''}" data-sig-refine="${r}">R${r}</button>`).join('')}
        </div>
        <button type="button" class="cmd-copy-btn" data-copy-cmd="/info ${esc(eq.item_id)}">
          <span>/info ${esc(eq.item_id)}</span>
          <span>Sao chép lệnh</span>
        </button>
      </div>
      <div class="modal-right">
        <div>
          <div class="modal-badges">
            ${renderTierPill(tierCls, `Cứu Cực • ${stageTitle}`)}
            ${eq.element ? renderElementPill(eq.element) : ''}
            ${angelBadgeHtml}
            <span class="pill">${esc(eq.slot_label)}</span>
            <span class="pill">UID: <code>${esc(eq.item_id)}</code></span>
          </div>
          <h2 class="modal-title" id="modal-entity-title">${esc(formatTitleNoOrphan(eq.item_name))}</h2>
          ${eq.owner_pet_name ? `<div class="modal-subtitle">Chuyên Vũ của ${esc(eq.owner_pet_name)} &bull; Tinh Luyện R${refine} (+${Math.round((refineMult - 1) * 100)}%)</div>` : ''}
        </div>

        <div class="sec-block">
          <div class="sec-title"><span>Chỉ Số Trang Bị (${stageTitle} • R${refine})</span></div>
          <div class="stat-grid">${tiles.join('') || '<div class="stat-tile">Không cộng chỉ số thô</div>'}</div>
        </div>

        <div class="sec-block">
          <div class="sec-title"><span>Hiệu Ứng Nội Tại (HAX Chuyên Vũ)</span><span>${stageNum === 3 ? 'Dạng 3 (+18% Hiệu Lực HAX)' : stageNum === 2 ? 'Dạng 2 (+9% Hiệu Lực HAX)' : 'Dạng 1 &bull; Gốc'}</span></div>
          <div class="skill-box">
            <div class="skill-name">${esc(eq.hax_skill || 'Nội Tại Chuyên Vũ')}</div>
            <p class="skill-desc">${highlightSkillText(eq.hax_description || '')}</p>
          </div>
        </div>

        ${ultHtml}
        ${genHtml}
        ${ownerHtml}
        ${renderModalUniqueOwnerBoxHtml('equip', eq)}

        <div class="sec-block">
          <div class="sec-title"><span>Nguồn Sở Hữu &amp; Bảo Toàn</span></div>
          <p class="skill-desc">
            <strong>Nguồn:</strong> ${esc(eq.source_text)}<br>
            <strong>Phân rã:</strong> Không thể phân rã (Chuyên Vũ Cứu Cực &mdash; Bảo toàn 100% khi đi <code>/explorer</code>)
          </p>
        </div>
      </div>
    `;
    document.querySelectorAll('#modal-body [data-form]').forEach((btn) => {
      btn.onclick = () => openModal('equip', eq.item_id, btn.dataset.form);
    });
    document.querySelectorAll('#modal-body [data-sig-refine]').forEach((btn) => {
      btn.onclick = () => {
        STATE.modal.sigRefine = Number(btn.dataset.sigRefine || 1);
        renderEquipModal(eq, safeForm);
      };
    });
    document.querySelectorAll('#modal-body [data-jump-pet]').forEach((btn) => {
      btn.onclick = () => openModal('pet', btn.dataset.jumpPet, 'hn');
    });
    document.getElementById('open-stage-zoom')?.addEventListener('click', () => openZoom(img, `${eq.item_name} (${stageTitle})`));
    bindCopyButtons();
    return;
  }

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
  const baseHaxName = eq.hax_skill || 'Hiệu Ứng Nội Tại';
  const baseHaxDesc = eq.hax_description || 'Cường hóa trực tiếp chỉ số chiến đấu cho Linh Thú xuất trận.';
  let evoUltHtml = '';
  if (eq.evo) {
    if (isEvo) {
      evoUltHtml = `
      <div class="sec-block">
        <div class="sec-title"><span>Ultimate Chân Thần</span><span>Đã Khai Mở</span></div>
        <div class="skill-box is-ult">
          <div class="skill-name">${esc(eq.evo.hax_skill || 'Ultimate Chân Thần')}</div>
          <p class="skill-desc">${highlightSkillText(eq.evo.hax_description || '')}</p>
        </div>
      </div>`;
    } else {
      evoUltHtml = `
      <div class="sec-block">
        <div class="sec-title"><span>Ultimate Chân Thần</span><span>Mở khóa ở Chân Thần</span></div>
        <div class="skill-box is-ult">
          <div class="skill-name">${esc(eq.evo.hax_skill || 'Ultimate Chân Thần')}</div>
          <p class="skill-desc">Bấm nút <strong>Chân Thần</strong> (phím 2) bên trái để xem chỉ số, ảnh Chân Thần và chi tiết Ultimate.</p>
        </div>
      </div>`;
    }
  }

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
        <h2 class="modal-title" id="modal-entity-title">${esc(formatTitleNoOrphan(name))}</h2>
        ${isEvo ? `<div class="modal-subtitle">Bản Gốc: ${esc(eq.item_name)}</div>` : ''}
      </div>

      <div class="sec-block">
        <div class="sec-title"><span>Chỉ Số Trang Bị</span></div>
        <div class="stat-grid">${tiles.join('') || '<div class="stat-tile">Không cộng chỉ số thô</div>'}</div>
      </div>

      <div class="sec-block">
        <div class="sec-title"><span>Hiệu Ứng Nội Tại (HAX)</span></div>
        <div class="skill-box">
          <div class="skill-name">${esc(baseHaxName)}</div>
          <p class="skill-desc">${highlightSkillText(baseHaxDesc)}</p>
        </div>
      </div>

      ${evoUltHtml}
      ${renderModalUniqueOwnerBoxHtml('equip', eq)}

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
        <h2 class="modal-title" id="modal-entity-title">${esc(formatTitleNoOrphan(dom.name))}</h2>
        ${dom.matching_pet_elements?.length ? `<div class="modal-subtitle">Đồng hệ Linh Thú: ${esc(dom.matching_pet_elements.join(', '))}</div>` : ''}
      </div>

      ${statTiles.length ? `<div class="sec-block"><div class="sec-title"><span>Thông Số Lãnh Địa</span></div><div class="stat-grid">${statTiles.join('')}</div></div>` : ''}
      ${dom.buff_desc ? `<div class="sec-block"><div class="sec-title"><span>Buff Phe Mình</span></div><div class="skill-box is-buff"><p class="skill-desc">${highlightSkillText(dom.buff_desc)}</p></div></div>` : ''}
      ${dom.debuff_desc ? `<div class="sec-block"><div class="sec-title"><span>Debuff Phe Địch</span></div><div class="skill-box is-debuff"><p class="skill-desc">${highlightSkillText(dom.debuff_desc)}</p></div></div>` : ''}
      ${dom.desc ? `<div class="sec-block"><div class="sec-title"><span>Hiệu Ứng ${esc(dom.kind_label)}</span></div><div class="skill-box is-buff"><p class="skill-desc">${highlightSkillText(dom.desc)}</p></div></div>` : ''}
      ${dom.dao_ap ? `<div class="sec-block"><div class="sec-title"><span>Debuff Cấp 2 — Đạo Áp</span><span>${dom.dao_ap.duration_turns} hiệp</span></div><div class="skill-box is-ult"><p class="skill-desc">${highlightSkillText(dom.dao_ap.label)}</p></div></div>` : ''}
      ${dom.is_signature_domain && dom.owner_pet_id ? `
      <div class="sec-block">
        <div class="sec-title"><span>Chủ Nhân Huyết Tộc &amp; Luật 6-Cứu-Cực</span><span>3 Dạng &bull; R1–R5 &bull; Khắc Ấn D–S</span></div>
        <div class="chip-link-row" style="margin-bottom:8px">
          <button type="button" class="chip-link" data-jump-pet="${esc(dom.owner_pet_id)}"><span>Xem Chủ Nhân: ${esc(dom.owner_pet_name || dom.owner_pet_id)}</span></button>
        </div>
        <p class="skill-desc"><strong>Đài Quay Trấn (/quaytran):</strong> Thuộc nhóm 15 Huyết Vực Cứu Cực chuyên biệt cho Tộc Vampire; hỗ trợ Thức Tỉnh Dạng 1–3, Tinh Luyện R1–R5 &amp; Khắc Ấn D–S (không thể phân rã).</p>
      </div>` : ''}
      ${renderModalUniqueOwnerBoxHtml('domain', dom)}

      <div class="sec-block">
        <div class="sec-title"><span>Nguồn Sở Hữu &amp; Phân Rã (/dismantle)</span>${renderLtIcon()}</div>
        <p class="skill-desc">
          <strong>Nguồn:</strong> ${esc(dom.source_text)}<br>
          <strong>Thu hồi:</strong> ${dom.dismantle_lt ? `<strong>${fmtNum(dom.dismantle_lt)} LT</strong>` : (dom.is_signature_domain ? 'Không thể phân rã (Huyết Vực Cứu Cực)' : 'Không thể phân rã (Độc Bản)')}
        </p>
      </div>
    </div>
  `;
  document.querySelectorAll('#modal-body [data-jump-pet]').forEach((btn) => {
    btn.onclick = () => openModal('pet', btn.dataset.jumpPet, 'hn');
  });
  document.getElementById('open-stage-zoom')?.addEventListener('click', () => openZoom(dom.image_url, dom.name));
  bindCopyButtons();
}

function bindCopyButtons() {
  document.querySelectorAll('[data-copy-cmd]').forEach((btn) => {
    btn.onclick = async () => {
      await copyTextSafe(btn.dataset.copyCmd);
      showToast(`Đã sao chép: ${btn.dataset.copyCmd}`);
    };
  });
}

function isMetaPortalPage() {
  return (document.body?.dataset?.portalPage || '') === 'meta' || Boolean(document.getElementById('meta-v30-app'));
}

function wireDetailModalEvents() {
  if (STATE._modalWired) return;
  STATE._modalWired = true;

  document.addEventListener('click', (ev) => {
    const trigger = ev.target.closest('[data-open-kind]');
    if (!trigger) return;
    if (trigger.tagName === 'A' && (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0)) return;
    ev.preventDefault();
    openModal(trigger.dataset.openKind, trigger.dataset.openId, trigger.dataset.openForm || 'base');
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      const zm = document.getElementById('hd-zoom-modal');
      if (zm && !zm.classList.contains('hidden')) closeZoom();
      else if (STATE.modal.open) closeModal();
      return;
    }
    if (!STATE.modal.open) return;
    if (ev.target?.closest?.('input, select, textarea')) return;
    if (ev.key === 'ArrowLeft') stepModal(-1);
    else if (ev.key === 'ArrowRight') stepModal(1);
    else if (ev.key.toLowerCase() === 'z') {
      document.getElementById('open-stage-zoom')?.click();
    } else if (['1', '2', '3'].includes(ev.key)) {
      const sigMap = { 1: 's1', 2: 's2', 3: 's3' };
      const formMap = { 1: 'base', 2: 'evo', 3: 'hn' };
      const btn = document.querySelector(`#modal-body [data-form="${sigMap[ev.key]}"]`)
        || document.querySelector(`#modal-body [data-form="${formMap[ev.key]}"]`);
      btn?.click();
    }
  });

  document.getElementById('modal-close')?.addEventListener('click', closeModal);
  document.getElementById('modal-prev')?.addEventListener('click', () => stepModal(-1));
  document.getElementById('modal-next')?.addEventListener('click', () => stepModal(1));
  document.getElementById('modal-share')?.addEventListener('click', async () => {
    await copyTextSafe(location.href);
    showToast('Đã sao chép liên kết trực tiếp!');
  });
  document.getElementById('info-modal')?.addEventListener('click', (ev) => {
    if (ev.target.id === 'info-modal') closeModal();
  });
  document.getElementById('zoom-close')?.addEventListener('click', closeZoom);
  document.getElementById('hd-zoom-modal')?.addEventListener('click', (ev) => {
    if (ev.target.id === 'hd-zoom-modal') closeZoom();
  });
}

async function openModal(kind, id, form = 'base') {
  const backdrop = document.getElementById('info-modal');
  if (!backdrop) return;
  await ensureIcons();
  if (kind === 'pet') await ensurePets();
  if (kind === 'equip') await ensureEquipment();
  if (kind === 'domain') await ensureDomains();

  STATE.modal.open = true;
  STATE.modal.kind = kind;
  STATE.modal.id = id;
  STATE.modal.form = form;

  backdrop.classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  if (kind === 'pet') {
    const pet = STATE.pets.find((p) => p.pet_type === id);
    if (!pet) return closeModal();
    if (!STATE.quanli) fetchJsonOnce('quanli', 'quanli_shops.json').then((q) => { STATE.quanli = q; if (STATE.modal.open && STATE.modal.id === id) renderPetModal(pet, form); }).catch(() => {});
    if (pet.hn && !STATE.equipment.length) {
      await ensureEquipment().catch(() => {});
    } else if (!STATE.equipment.length) {
      ensureEquipment().then(() => { if (STATE.modal.open && STATE.modal.id === id) renderPetModal(pet, form); }).catch(() => {});
    }
    if (pet.is_vampire && !STATE.domains.length) {
      await ensureDomains().catch(() => {});
    }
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
  document.body.style.overflow = '';
  document.getElementById('info-modal')?.classList.add('hidden');
  closeZoom();
  if (isMetaPortalPage()) {
    history.replaceState(null, '', `${location.pathname}${location.search}`);
  } else {
    history.replaceState(null, '', `#${STATE.tab}`);
  }
}

function stepModal(dir) {
  if (!STATE.modal.open) return;
  const k = STATE.modal.kind;
  if (isMetaPortalPage() && k === 'pet' && STATE.metaRenderedRows.length) {
    const idx = STATE.metaRenderedRows.findIndex((x) => x.pet_type === STATE.modal.id);
    if (idx >= 0) {
      const next = STATE.metaRenderedRows[(idx + dir + STATE.metaRenderedRows.length) % STATE.metaRenderedRows.length];
      openModal('pet', next.pet_type, next.form_key || 'hn');
      return;
    }
  }
  const list = k === 'pet' ? (STATE.filtered.pets.length ? STATE.filtered.pets : STATE.pets)
    : k === 'equip' ? (STATE.filtered.equipment.length ? STATE.filtered.equipment : STATE.equipment)
    : (STATE.filtered.domains.length ? STATE.filtered.domains : STATE.domains);
  const keyFn = k === 'pet' ? (x) => x.pet_type : k === 'equip' ? (x) => x.item_id : (x) => x.id;
  const idx = list.findIndex((x) => keyFn(x) === STATE.modal.id);
  if (idx < 0 || !list.length) return;
  const next = list[(idx + dir + list.length) % list.length];
  openModal(k, keyFn(next), isMetaPortalPage() && k === 'pet' ? 'hn' : 'base');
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
function getQuanliWeekKeyClient(nowMs = Date.now()) {
  const vnDate = new Date(nowMs + 7 * 3600000);
  const day = vnDate.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(Date.UTC(vnDate.getUTCFullYear(), vnDate.getUTCMonth(), vnDate.getUTCDate() + diffToMonday));
  const y = monday.getUTCFullYear();
  const m = String(monday.getUTCMonth() + 1).padStart(2, '0');
  const d = String(monday.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getCurrentVnSeasonId(nowMs = Date.now()) {
  const [y, m, d] = getQuanliWeekKeyClient(nowMs).split('-').map(Number);
  const mondayEpochWeeks = Math.floor(Date.UTC(y, m - 1, d) / (7 * 86400000));
  const order = ['spring', 'summer', 'autumn', 'winter'];
  return order[((mondayEpochWeeks % 4) + 4) % 4];
}

function getNextMondayMsClient(nowMs = Date.now()) {
  const [y, m, d] = getQuanliWeekKeyClient(nowMs).split('-').map(Number);
  return Date.UTC(y, m - 1, d) - 7 * 3600000 + 7 * 86400000;
}

function getCurrentWeeklyTrendClient(trends = [], nowMs = Date.now()) {
  if (!Array.isArray(trends) || !trends.length) return null;
  const [y, m, d] = getQuanliWeekKeyClient(nowMs).split('-').map(Number);
  const weeks = Math.floor(Date.UTC(y, m - 1, d) / (7 * 86400000));
  const idx = ((weeks + 1) % trends.length + trends.length) % trends.length;
  return trends[idx];
}

function fmtCountdownMs(ms) {
  const secTotal = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const days = Math.floor(secTotal / 86400);
  const hrs = Math.floor((secTotal % 86400) / 3600);
  const mins = Math.floor((secTotal % 3600) / 60);
  const secs = secTotal % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return `${days} ngày ${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

function renderQuanli() {
  const {
    shops,
    seasons,
    ranks,
    economy = {},
    merchant_titles: topTitles,
    frames: topFrames,
    souvenirs: topSouvenirs,
    weekly_trends: topTrends,
    maintenance_tiers: topMaintTiers,
    maintenance_rules: topMaintRules,
  } = STATE.quanli;
  const shopNameMap = Object.fromEntries(shops.map((s) => [s.shop_id, s]));
  const maintenanceTiers = topMaintTiers || economy.maintenance_tiers || [];
  const maintenanceRules = topMaintRules || economy.maintenance_rules || {};
  const walletRules = economy.pet_wallet_rules || {};
  const merchantTitles = topTitles || economy.merchant_titles || [];
  const merchantFrames = topFrames || STATE.quanli.merchant_frames || [];
  const souvenirs = topSouvenirs || economy.souvenirs || [];
  const weeklyTrends = topTrends || economy.weekly_trends || [];
  const activeShifts = STATE.quanli.active_shifts || economy.active_shifts || null;

  // 1. Unified Illustrated Season Hero Card (Live Season + Countdown + Weekly Trend + 4-Season Tabs)
  let userPickedSeasonManually = false;
  STATE.userPickedSeasonManually = false;
  let activeSeasonId = getCurrentVnSeasonId();
  const sTabs = document.getElementById('ql-season-tabs');
  const sBanner = document.getElementById('ql-season-banner');

  const resolveLiveSeasonId = (liveMeta = null) => {
    const rawOv = liveMeta?.season_override;
    if (rawOv && rawOv !== 'auto' && seasons.some((x) => x.season_id === rawOv)) {
      return rawOv;
    }
    if (liveMeta?.season?.season_id && seasons.some((x) => x.season_id === liveMeta.season.season_id)) {
      return liveMeta.season.season_id;
    }
    return getCurrentVnSeasonId();
  };

  const drawSeasonHero = (liveMeta = STATE.qlLiveMeta) => {
    const liveSeasonId = resolveLiveSeasonId(liveMeta);
    if (!userPickedSeasonManually) {
      activeSeasonId = liveSeasonId;
    }
    const se = seasons.find((x) => x.season_id === activeSeasonId) || seasons[0];
    const liveSeasonObj = seasons.find((x) => x.season_id === liveSeasonId) || seasons[0];
    const trendObj = liveMeta?.weekly_hot_trend
      || getCurrentWeeklyTrendClient(weeklyTrends)
      || weeklyTrends[0];
    const weekKey = liveMeta?.week_key || getQuanliWeekKeyClient();
    const rawCd = Number(liveMeta?.countdown_ms);
    const deadlineMs = Number.isFinite(rawCd) && rawCd >= 0
      ? Date.now() + rawCd
      : (Number(liveMeta?.next_monday_ms) || getNextMondayMsClient());
    const rawOv = liveMeta?.season_override;
    const override = (rawOv && rawOv !== 'auto') ? rawOv : null;
    const boostedNames = (trendObj?.boosted_shops || [])
      .map((id) => shopNameMap[id]?.short_name || shopNameMap[id]?.name || id)
      .join(', ');
    const isViewingLiveSeason = se.season_id === liveSeasonId;

    if (sTabs) {
      sTabs.innerHTML = seasons
        .map((x) => {
          const isCurLive = x.season_id === liveSeasonId;
          return `<button type="button" class="kind-pill ${x.season_id === se.season_id ? 'active' : ''}" data-se="${esc(x.season_id)}">${esc(x.short_name)}${isCurLive ? '<span class="ql-cur-season-pill">Mùa Hiện Tại</span>' : ''}</button>`;
        })
        .join('');
      sTabs.querySelectorAll('button').forEach((b) => {
        b.onclick = () => {
          userPickedSeasonManually = true;
          STATE.userPickedSeasonManually = true;
          activeSeasonId = b.dataset.se;
          drawSeasonHero(STATE.qlLiveMeta);
        };
      });
    }

    const hotShops = [...shops]
      .sort((a, b) => (b.seasons?.[se.season_id] || 1) - (a.seasons?.[se.season_id] || 1))
      .slice(0, 4);

    if (sBanner) {
      sBanner.innerHTML = `
        <div class="season-banner-card is-unified-hero" data-active-season="${esc(se.season_id)}" data-live-season="${esc(liveSeasonId)}">
          <div class="season-banner-media">
            <img class="season-banner-img" src="${esc(se.banner_url)}" alt="${esc(se.name)}">
            <div class="season-hero-float-badges">
              ${isViewingLiveSeason
                ? '<span class="ql-hero-gold-badge">Mùa Hiện Tại &bull; Đang diễn ra</span>'
                : `<span class="ql-live-badge">Đang tra cứu: ${esc(se.short_name)} (Mùa hiện tại: ${esc(liveSeasonObj?.short_name || liveSeasonId)})</span>`}
              <span class="ql-live-badge ${override ? 'is-override' : ''}">${override ? 'Đang kích hoạt Season Override (Admin)' : `Chu kỳ Tuần ISO ${esc(weekKey)} (UTC+7)`}</span>
            </div>
          </div>
          <div class="season-banner-overlay">
            <div class="season-hero-head">
              <div>
                <h3 style="margin:0 0 6px;font-family:var(--font-display)">${esc(se.name)}</h3>
                <p style="margin:0;color:var(--text-secondary);font-size:13.5px">${esc(se.desc)}</p>
              </div>
              <div class="ql-live-box ql-live-countdown-box">
                <span>Đổi mùa &amp; Xu hướng tuần sau</span>
                <strong class="ql-countdown" id="ql-live-countdown">${esc(fmtCountdownMs(deadlineMs - Date.now()))}</strong>
              </div>
            </div>
            <div class="season-hero-trend-strip">
              <div>
                <strong>Xu Hướng Tuần Hiện Tại: ${esc(trendObj?.name || 'Đang cập nhật')}</strong>
                <div style="font-size:13px;color:var(--text-secondary)">+18% LT &bull; +10% Khách &bull; +3% VIP cho: <strong style="color:#fde68a">${esc(boostedNames || 'Chợ Phố')}</strong></div>
              </div>
              <span class="pill rar-mythic"><span>Đỉnh Mùa ${esc(se.short_name)}</span></span>
            </div>
            <div class="chip-link-row">
              ${hotShops.map((sh) => `<span class="chip-link"><img src="${esc(sh.icon_url)}" alt=""><span>${esc(sh.name)} (${Number(sh.seasons?.[se.season_id] || 1).toFixed(2)}x)</span></span>`).join('')}
            </div>
          </div>
        </div>`;
    }

    if (STATE.qlCountdownTimer) clearInterval(STATE.qlCountdownTimer);
    STATE.qlCountdownTimer = setInterval(() => {
      const cdEl = document.getElementById('ql-live-countdown');
      if (!cdEl) {
        clearInterval(STATE.qlCountdownTimer);
        return;
      }
      const rem = deadlineMs - Date.now();
      cdEl.textContent = fmtCountdownMs(rem);
      if (rem <= 0 && !STATE.qlRefreshedAtZero) {
        STATE.qlRefreshedAtZero = true;
        fetch(`${API_BASE}/api/quanli/live-meta`)
          .then((r) => (r.ok ? r.json() : null))
          .then((fresh) => {
            if (!fresh?.ok) return;
            STATE.qlLiveMeta = fresh;
            drawSeasonHero(fresh);
          })
          .catch(() => {});
      }
    }, 1000);
  };
  drawSeasonHero(null);

  // 1B. « Ca Trực Vàng Chủ Quán » (6 Ca/Ngày • 30p CD) & Tiên Trù /cauca Synergy
  const shiftsEl = document.getElementById('ql-active-shifts');
  if (shiftsEl && activeShifts) {
    const shiftRows = activeShifts.shifts || [];
    shiftsEl.innerHTML = `
      <p class="portal-muted" style="margin-top:0">Mỗi ngày Chủ Quán có tối đa <strong>${activeShifts.max_shifts_per_day || 6} Ca Trực Vàng</strong> (hồi chiêu <strong>${activeShifts.cooldown_minutes || 30} phút</strong>/ca, khóa phiên chống tải lại gian lận) ngay tại hàng nút dưới cùng của lệnh <code>/quanli</code>:</p>
      <div class="ql-shifts-grid">
        ${shiftRows.map((sh) => `
          <div class="ql-shift-card">
            <div class="ql-shift-head">
              ${sh.icon_url ? `<img class="ql-shift-icon" src="${esc(sh.icon_url)}" alt="${esc(sh.name)}" loading="lazy">` : ''}
              <div>
                <strong style="display:block;font-size:15px">${esc(sh.name)}</strong>
                <span style="font-size:12px;color:#fde68a">${esc(sh.cost_label || '')}</span>
              </div>
            </div>
            <p class="portal-muted" style="margin:0;font-size:13px">${esc(sh.effect_summary || '')}</p>
          </div>
        `).join('')}
      </div>
      <div class="ql-synergy-callout">
        ${activeShifts.synergy_dish_url ? `<img src="${esc(activeShifts.synergy_dish_url)}" alt="Hộp Tiếp Tế Tiên Ngư 24h" loading="lazy">` : ''}
        <div>
          <strong style="color:#fde68a">Liên Thông Tiên Trù <a class="portal-link" href="../cauca/">/cauca</a> &rarr; Phố Thương Mại /quanli:</strong>
          <div style="font-size:13px;color:var(--text-secondary);margin-top:3px">${esc(activeShifts.synergy_summary || '')}</div>
        </div>
      </div>
    `;
  }

  // 0A. Maintenance 5-Tier Table & Pet Wallet 10p Free Refund Rules
  const maintEl = document.getElementById('ql-maintenance-table');
  if (maintEl) {
    const shieldMaxLv = Math.max(1, (maintenanceRules.newbie_shield_max_level || 15) - 1);
    maintEl.innerHTML = `
      <ul class="portal-list" style="margin-bottom:12px">
        <li><strong>Hao mòn tự nhiên:</strong> Mỗi ngày quán giảm <strong>${maintenanceRules.decay_pct_per_day || 25}% độ bền</strong> (đóng băng hoàn toàn khi bật <strong>Nghỉ Phép Quán</strong>).</li>
        <li><strong>Phí bảo dưỡng theo cấp:</strong> Tăng dần từ <strong>${maintenanceRules.fee_min_pct || 5}%</strong> (Cấp 1) lên <strong>${maintenanceRules.fee_max_pct || 10}%</strong> (Cấp tối đa) doanh thu ngày, nhân tỷ lệ hư hao.</li>
        <li><strong>Tự Động Bảo Dưỡng:</strong> Tự sửa ngay khi độ bền xuống ngưỡng <strong>&lt; ${maintenanceRules.auto_trigger_pct || 70}%</strong>.</li>
        <li><strong>Bảo vệ Tân Thủ (Lv.1 - Lv.${shieldMaxLv}):</strong> Mức Bất Mãn tối đa được kìm ở <strong>${maintenanceRules.newbie_shield_cap_discontent || 50} điểm</strong> để tránh đình công sớm.</li>
      </ul>
      <div class="cmd-table-wrap">
        <table class="cmd-table">
          <thead>
            <tr><th>Bậc Độ Bền</th><th>Khoảng %</th><th>Hiệu Ứng LT / VIP</th><th>Phạt Danh Tiếng</th><th>Ghi Chú</th></tr>
          </thead>
          <tbody>
            ${maintenanceTiers.map((t) => `
              <tr>
                <td><strong>${esc(t.label)}</strong></td>
                <td><code>${esc(t.range)}</code></td>
                <td>${t.lt_bonus_pct || t.vip_bonus_pct ? `+${t.lt_bonus_pct}% LT, +${t.vip_bonus_pct}% VIP` : 'Không đổi'}</td>
                <td>${t.rep_penalty_pct ? `<span class="cmd-req-yes">-${t.rep_penalty_pct}% Rep</span>` : '0%'}</td>
                <td>${esc(t.note)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    `;
  }
  const walletEl = document.getElementById('ql-wallet-rules');
  if (walletEl) {
    walletEl.innerHTML = `
      <div class="ql-wallet-box">
        <strong>Quy Tắc Ví Tiêu Vặt Pet &amp; 10 Phút Hoàn Trả Miễn Phí (grace_free_lt)</strong>
        <ul class="portal-list" style="margin-top:6px">
          <li><strong>Hoàn trả ân hạn (${walletRules.grace_window_minutes || 10} phút):</strong> ${esc(walletRules.grace_free_lt_rule || 'Trong 10 phút đầu sau khi nạp, được rút hoàn trả 100% phần grace_free_lt miễn phí.')}</li>
          <li><strong>Rút khẩn cấp sau ${walletRules.grace_window_minutes || 10} phút:</strong> ${esc(walletRules.summary || 'Giới hạn 1 lần/7 ngày, phí 5%, giữ tối thiểu 1 ngày ngân sách và chờ đủ 24 giờ sau lần nạp gần nhất.')}</li>
        </ul>
      </div>
    `;
  }

  // 0C. 4 Slot Unlocks & 54.000 LT Upgrade Costs
  const costsEl = document.getElementById('ql-costs-grid');
  if (costsEl) {
    const slotsHtml = `
      <article class="portal-card">
        <div class="portal-card-head"><h3>Mở Khóa 4 Ô Quán Kinh Doanh</h3><span class="portal-badge">16.500 LT Tổng 4 Ô</span></div>
        <div class="cmd-table-wrap">
          <table class="cmd-table">
            <thead><tr><th>Ô Quán</th><th>Yêu Cầu Level</th><th>Phí Mở Khóa</th></tr></thead>
            <tbody>
              ${(economy.slot_unlocks || []).map((s) => `
                <tr><td><strong>${esc(s.label)}</strong></td><td>Lv.${s.min_level}+</td><td><strong>${fmtNum(s.cost_lt)} LT</strong></td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </article>`;
    const steps = economy.upgrade_step_costs || [];
    const perAxis = economy.per_axis_total_lt || steps.reduce((a, b) => a + Number(b || 0), 0);
    const perShop = economy.per_shop_max_upgrade_lt || perAxis * 3;
    const upgradeHtml = `
      <article class="portal-card">
        <div class="portal-card-head"><h3>Chi Phí Nâng Trục E / R / C (Lv.1 &rarr; Lv.10)</h3><span class="portal-badge">${fmtNum(perShop)} LT / quán</span></div>
        <p class="portal-muted">Mỗi trục (Hiệu Suất E, Danh Tiếng R, Sức Chứa C) tốn tổng <strong>${fmtNum(perAxis)} LT</strong> (Lv.1 đến Lv.10); tối đa 3 trục = <strong>${fmtNum(perShop)} LT / quán</strong>.</p>
        <div class="cmd-table-wrap">
          <table class="cmd-table">
            <thead><tr><th>Cấp Bậc</th><th>Phí Nâng (LT)</th></tr></thead>
            <tbody>
              ${steps.map((cost, idx) => `<tr><td>Lv.${idx + 1} &rarr; Lv.${idx + 2}</td><td><strong>${fmtNum(cost)} LT</strong></td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </article>`;
    costsEl.innerHTML = `<div class="ql-costs-grid">${slotsHtml}${upgradeHtml}</div>`;
  }

  // Live API check for /api/quanli/live-meta (graceful offline fallback)
  fetch(`${API_BASE}/api/quanli/live-meta`)
    .then((r) => (r.ok ? r.json() : null))
    .then((live) => {
      if (!live?.ok) return;
      STATE.qlLiveMeta = live;
      drawSeasonHero(live);
    })
    .catch(() => {});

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
            <div class="card-sub" style="margin:2px 0 0">Tổng cấp &gt;= ${rk.min_sum} &bull; Danh tiếng &gt;= ${rk.min_rep}</div>
          </div>
        </div>
        <div class="prob-bar">${segs.map(([col, pct]) => `<div style="width:${pct}%;background:${col}" title="${pct}%"></div>`).join('')}</div>
        <p class="card-dom-line"><strong>Thưởng cấp trục (E/R/C):</strong> ${esc(rk.bonus_desc)} &bull; VIP Thú Nhân/HN: <strong>${(p.kemo_vip || 0) + (p.hon_nguyen_vip || 0)}%</strong>${rk.fuyumi_cameo_pct ? ` &bull; Cameo Fuyumi: <strong>${rk.fuyumi_cameo_pct}%</strong>` : ''}</p>
      </article>`;
    })
    .join('');

  // 3B. Merchant Titles & 3 Merchant Frames
  const tfEl = document.getElementById('ql-titles-frames');
  if (tfEl) {
    const titlesCard = `
      <article class="portal-card">
        <div class="portal-card-head"><h3>4 Danh Hiệu Thương Nhân</h3><span class="portal-badge">+2% đến +10% Rep</span></div>
        <div class="portal-stack">
          ${merchantTitles.map((mt) => `
            <div class="portal-step">
              <strong>${esc(mt.name)} (+${mt.dt_bonus_pct}% Danh Tiếng)</strong>
              <p>${esc(mt.desc)}</p>
            </div>`).join('')}
        </div>
      </article>`;
    const framesCard = `
      <article class="portal-card">
        <div class="portal-card-head"><h3>3 Viền Thương Hội (Sổ Khách Quý)</h3><span class="portal-badge">${merchantFrames.length} Khung</span></div>
        <div class="portal-stack">
          ${merchantFrames.map((fr) => `
            <div class="portal-step ql-frame-card">
              ${(fr.url || fr.image_url) ? `<img class="ql-frame-thumb" src="${esc(fr.url || fr.image_url)}" alt="${esc(fr.name)}" loading="lazy">` : ''}
              <div>
                <strong>${esc(fr.name)}</strong>
                <p>${esc(fr.buff_label || fr.description || '')}${fr.guestbook_milestone ? ` &bull; Mốc ${fr.guestbook_milestone} Khách Quý` : ''}</p>
              </div>
            </div>`).join('')}
        </div>
      </article>`;
    tfEl.innerHTML = `<div class="ql-titles-frames-wrap">${titlesCard}${framesCard}</div>`;
  }

  // 3C. 5 Souvenirs
  const svEl = document.getElementById('ql-souvenirs');
  if (svEl) {
    svEl.innerHTML = souvenirs.map((sv) => `
      <article class="portal-card ql-souvenir-card">
        ${sv.icon_url ? `<img class="ql-souvenir-icon" src="${esc(sv.icon_url)}" alt="${esc(sv.name)}" loading="lazy">` : ''}
        <div>
          <div class="portal-card-head"><h3>${esc(sv.name)}</h3><span class="portal-badge">Trọng số ${sv.weight}%</span></div>
          <p class="portal-muted" style="margin-top:4px">${esc(sv.desc)}</p>
        </div>
      </article>`).join('');
  }

  // 4. 231 Pet Tastes
  const tQ = document.getElementById('ql-taste-q');
  const tShop = document.getElementById('ql-taste-shop');
  const tSp = document.getElementById('ql-taste-species');
  if (tShop && tShop.options.length <= 1) {
    shops.forEach((s) => tShop.insertAdjacentHTML('beforeend', `<option value="${esc(s.shop_id)}">${esc(s.name)}</option>`));
  }
  if (tSp && tSp.options.length <= 1) {
    Object.entries(STATE.quanli.species_labels || {}).forEach(([k, v]) => tSp.insertAdjacentHTML('beforeend', `<option value="${esc(k)}">${esc(v)}</option>`));
  }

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
    const chips = [];
    if (qToks.length) chips.push({ label: `Tìm: "${tQ.value.trim()}"`, clear: () => { tQ.value = ''; STATE.limits.tastes = 36; drawTastes(); } });
    if (shF) chips.push({ label: `Quán: ${shopNameMap[shF]?.name || shF}`, clear: () => { tShop.value = ''; STATE.limits.tastes = 36; drawTastes(); } });
    if (spF) chips.push({ label: `Loài: ${tSp.selectedOptions[0]?.textContent || spF}`, clear: () => { tSp.value = ''; STATE.limits.tastes = 36; drawTastes(); } });
    const slice = rows.slice(0, STATE.limits.tastes);
    renderSummary('ql-taste-summary', slice.length, rows.length, STATE.tastes.length, chips, () => {
      tQ.value = '';
      tShop.value = '';
      tSp.value = '';
      STATE.limits.tastes = 36;
      drawTastes();
    });
    const out = document.getElementById('ql-taste-out');
    out.innerHTML = slice.length
      ? slice
          .map((t) => `
          <article class="card">
            <div class="card-top">
              <div class="card-top-left">${renderElementPill(t.element)}${renderTierPill(t.display_rarity_key, t.rarity_label)}</div>
            </div>
            <div class="shop-head" style="margin-top:4px">
              <img class="shop-icon" data-stage-img="1" src="${esc(t.image_url)}" alt="${esc(t.pet_name)}" loading="lazy">
              <div>
                <h4 class="card-title" style="margin:0">${esc(t.pet_name)}</h4>
                <div class="card-sub" style="margin:2px 0 0">${esc(t.species_label)}</div>
              </div>
            </div>
            ${t.staple_shop ? `<p class="card-dom-line"><strong style="color:#fbbf24">Quán ruột:</strong> ${esc(shopNameMap[t.staple_shop]?.name || t.staple_shop)}</p>` : ''}
            <p class="card-dom-line"><strong style="color:#34d399">Ưa thích:</strong> ${esc((t.favorite_shops || []).map((id) => shopNameMap[id]?.short_name || id).join(', ') || 'Không có')}</p>
            <p class="card-dom-line"><strong style="color:#fb7185">Kỵ:</strong> ${esc((t.hated_shops || []).map((id) => shopNameMap[id]?.short_name || id).join(', ') || 'Không có')}</p>
          </article>`)
          .join('')
      : '<div class="empty-state">Không tìm thấy Linh Thú phù hợp bộ lọc khẩu vị.</div>';
    bindImageFallback(out);
    renderPager(
      'ql-taste-pager',
      slice.length,
      rows.length,
      () => { STATE.limits.tastes += 36; drawTastes(); },
      () => { STATE.limits.tastes = rows.length; drawTastes(); }
    );
  };
  tQ.oninput = makeDebounced(() => { STATE.limits.tastes = 36; drawTastes(); });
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

  // 5. Exact Ver 2.2 ROI Calculator (NO fake rankMult)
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
  rkSel.innerHTML = ranks.map((r) => `<option value="${r.rank}">${esc(r.name)}</option>`).join('');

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
    const selectedRankNum = Number(rkSel.value || 1);
    const selectedRank = ranks.find((r) => Number(r.rank) === selectedRankNum) || ranks[0];
    const seasonMult = Number(document.getElementById('roi-season').value || 1);

    const visitors = 12 + (4 * (E - 1)) / 9;
    const avgTicket = 92.4 + (73.205 * (R - 1)) / 9;
    const lvBonus = 1 + 0.25 * ((E + R + C - 3) / 27);
    const perShopDay = visitors * avgTicket * lvBonus * petMult * seasonMult;
    const totalDay = Math.round(perShopDay * slots);
    const totalWeek = totalDay * 7;
    const capHours = Math.round((8 + (16 * (C - 1)) / 9) * (isHn ? 1.5 : 1) * 10) / 10;

    // Ver 2.5 Option A — Sức Chứa (C: 1..10)
    const dailyDecayPct = Number((25 - (10 * (C - 1)) / 9).toFixed(2));
    const decayReductionPct = Math.round(((25 - dailyDecayPct) / 25) * 100);
    const capVipTipPct = (C - 1) * 8;
    const capVipSpawnPct = Number(((C - 1) * 0.35).toFixed(2));
    const capStaffTrainingPct = (C - 1) * 10;
    const capRankBonus = Number(((C - 1) * 0.35).toFixed(2));
    const rankScore = Number((E + R + capRankBonus).toFixed(2));

    const slotCost = (economy.slot_unlocks || []).slice(0, slots).reduce((a, b) => a + Number(b?.cost_lt ?? b ?? 0), 0);
    const axisCost = (lv) => (economy.upgrade_step_costs || []).slice(0, Math.max(0, lv - 1)).reduce((a, b) => a + Number(b || 0), 0);
    const totalInvest = slotCost + slots * (axisCost(E) + axisCost(R) + axisCost(C));
    const paybackDays = totalDay > 0 ? Math.ceil(totalInvest / totalDay) : 0;

    document.getElementById('roi-out').innerHTML = `
      <div class="roi-kpi"><span>Thu nhập / ngày (${slots} quán)</span><strong>${renderLtIcon()}${fmtNum(totalDay)} LT</strong></div>
      <div class="roi-kpi"><span>Thu nhập / tuần</span><strong>${renderLtIcon()}${fmtNum(totalWeek)} LT</strong></div>
      <div class="roi-kpi"><span>Giới hạn tích trữ</span><strong>${capHours} giờ</strong></div>
      <div class="roi-kpi"><span>Tổng vốn mở &amp; nâng cấp</span><strong>${renderLtIcon()}${fmtNum(totalInvest)} LT</strong></div>
      <div class="roi-kpi"><span>Thời gian hoàn vốn (ROI)</span><strong>${paybackDays} ngày</strong></div>
      <div class="roi-kpi is-cap-opt"><span>Hao mòn quán / ngày (PA A)</span><strong>${dailyDecayPct}%/ngày${decayReductionPct > 0 ? ` (-${decayReductionPct}%)` : ''}</strong></div>
      <div class="roi-kpi is-cap-opt"><span>Tip VIP &amp; Tỉ lệ VIP (Trục C)</span><strong>+${capVipTipPct}% Tip &bull; +${capVipSpawnPct}% VIP</strong></div>
      <div class="roi-kpi is-cap-opt"><span>EXP / Thiện Cảm Pet phụ</span><strong>+${capStaffTrainingPct}%</strong></div>
      <div class="roi-kpi is-cap-opt"><span>Điểm Hạng Quán (E+R+0.35×(C-1))</span><strong>${rankScore} (+${capRankBonus} từ C)</strong></div>
      <div class="roi-kpi is-cap-opt"><span>Phí Bảo Trì &amp; Đổi Quán (Trục C)</span><strong>0 phụ phí theo C</strong></div>
    `;

    const rkNoteEl = document.getElementById('roi-rank-note');
    if (rkNoteEl && selectedRank) {
      const p = selectedRank.probs || {};
      const vipPct = Number(((p.kemo_vip || 0) + (p.hon_nguyen_vip || 0)).toFixed(2));
      const effectiveVipPct = Number((vipPct + capVipSpawnPct).toFixed(2));
      rkNoteEl.innerHTML = `<strong>${esc(selectedRank.name)} (Ver 2.5 PA A):</strong> Tỉ lệ Khách Quý gốc <strong>${vipPct}%</strong> + Sức Chứa C=${C} (<strong>+${capVipSpawnPct}%</strong>) = <strong>${effectiveVipPct}%</strong>${selectedRank.fuyumi_cameo_pct ? `, Cameo Tiểu Thư Fuyumi: <strong>${selectedRank.fuyumi_cameo_pct}%</strong>` : ''}; phí bảo trì &amp; cải tạo/đổi quán chỉ tính theo <strong>E &amp; R</strong> (không bị đội giá khi nâng Sức Chứa C).`;
    }
  };
  ['roi-e', 'roi-r', 'roi-c', 'roi-slots', 'roi-mult', 'roi-rank', 'roi-season'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', calcRoi);
    document.getElementById(id)?.addEventListener('change', calcRoi);
  });
  calcRoi();
}

/* ---------- /cauca/ Page (Tiên Hồ Thùy Điếu) ---------- */
function getClientFishingGoldenStatus(goldenHours = [11, 17, 21]) {
  const vnNow = new Date(Date.now() + 7 * 3600000);
  const h = vnNow.getUTCHours();
  const m = vnNow.getUTCMinutes();
  const isActive = goldenHours.includes(h);
  const nextH = goldenHours.find((x) => x > h) ?? goldenHours[0];
  return {
    isActive,
    hour: h,
    remainMin: isActive ? Math.max(1, 60 - m) : 0,
    nextLabel: `${String(nextH).padStart(2, '0')}:00${nextH > h ? ' hôm nay' : ' ngày mai'}`,
  };
}

function renderCaucaPage() {
  const fData = STATE.fishing;
  if (!fData) return;

  const rules = fData.rules || {};
  const golden = getClientFishingGoldenStatus(rules.golden_hours_vn || [11, 17, 21]);
  const heroEl = document.getElementById('cauca-hero');
  if (heroEl) {
    heroEl.innerHTML = `
      <div class="fishing-hero-card">
        <img class="fishing-hero-img" src="${esc(fData.banner_url)}" alt="Tiên Hồ Thùy Điếu /cauca">
        <div class="fishing-hero-overlay">
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
            <span class="ql-hero-gold-badge">Tiên Hồ Thùy Điếu &bull; /cauca (Ver 2.5)</span>
            <span class="ql-live-badge ${golden.isActive ? 'is-override' : ''}">
              ${golden.isActive
                ? `Đang Triều Cường Giờ Hoàng Đạo (${String(golden.hour).padStart(2, '0')}h UTC+7 • còn ${golden.remainMin}p): +15% Cân Nặng & x1.5 Thủy Quái`
                : `Khung Triều Cường: 11h • 17h • 21h UTC+7 (Kế tiếp: ${esc(golden.nextLabel)})`}
            </span>
          </div>
          <h1 style="margin:4px 0 0;font-family:var(--font-display)">Hệ Sinh Thái Câu Cá, Hải Vương &amp; Tiên Trù</h1>
          <p style="margin:0;color:var(--text-secondary);font-size:14px">Khám phá 7 Ngư Trường theo Cảnh Giới, sưu tập trọn bộ Ngư Phổ 40 loài cá (28 loài cố định + 12 đặc sản 4 Mùa khớp Phố <a class="portal-link" href="../quanli/">/quanli</a>), khắc lực căng 2 bước, chinh phục 6 Thủy Quái Hải Vương an toàn và chế biến 5 món Tiên Trù.</p>
          <div class="fishing-kpi-row">
            <div class="fishing-kpi-box"><span>Lượt Câu Chủ Động</span><strong>${rules.daily_casts || 15} lượt / ngày (+15–25% kg khi khắc chuẩn)</strong></div>
            <div class="fishing-kpi-box"><span>Ngư Lung Tự Động</span><strong>${rules.daily_traps || 2} lồng / ngày (${rules.trap_duration_hours || 6} giờ / lồng)</strong></div>
            <div class="fishing-kpi-box"><span>Trần Cứng Chợ Cá</span><strong>${fmtNum(rules.market_lt_hard_cap || 1200)} LT / ngày (Sau mọi buff)</strong></div>
            <div class="fishing-kpi-box"><span>Bể Thủy Cung (6 Ô)</span><strong>+6% EXP &bull; +6% Luck &bull; +6% Hải Sản (0% PvP)</strong></div>
          </div>
          <p class="portal-muted" style="margin:0;font-size:12.5px">${esc(rules.market_overflow_rule || '')}</p>
        </div>
      </div>
    `;
  }

  // 1. 7 Grounds
  const groundsEl = document.getElementById('cauca-grounds');
  if (groundsEl) {
    groundsEl.innerHTML = (fData.grounds || []).map((g) => `
      <article class="portal-card">
        <div class="ground-card-head">
          <h3>Hồ ${g.order}: ${esc(g.name)}</h3>
          ${renderElementPill(g.element)}
        </div>
        <div class="portal-tags ground-card-tags">
          <span>Yêu cầu: Lv.${g.min_level}+</span>
          <span>Cần Câu: Bậc ${g.min_rod_tier}+</span>
          <span>Cá bản địa: ${g.resident_fish_count} loài</span>
          ${g.boss_name ? `<span>Hải Vương: ${esc(g.boss_name)} (${g.base_boss_chance_pct}%)</span>` : '<span>Hồ An Toàn Tân Thủ</span>'}
        </div>
        <p class="portal-muted ground-card-desc">${esc(g.desc)}</p>
      </article>
    `).join('');
  }

  // 2. Tools, 6 Rods & 4 Baits
  const toolsEl = document.getElementById('cauca-tools');
  if (toolsEl && fData.tools) {
    const toolItems = [fData.tools.ngu_lung, fData.tools.ngu_phu, fData.frame_reward && {
      name: `Khung Danh Giá: ${fData.frame_reward.name}`,
      desc: `Rớt trực tiếp 2.5% khi chiến thắng Thủy Quái Hải Vương (${fData.frame_reward.buff_label}).`,
      image_url: fData.frame_reward.image_url,
    }].filter(Boolean);
    toolsEl.innerHTML = toolItems.map((t) => `
      <article class="portal-card fishing-gear-card">
        <img class="fishing-gear-icon" src="${esc(t.image_url)}" alt="${esc(t.name)}" loading="lazy">
        <div>
          <strong style="display:block;font-size:15px">${esc(t.name)}</strong>
          <p class="portal-muted" style="margin:4px 0 0;font-size:13px">${esc(t.desc)}</p>
        </div>
      </article>
    `).join('');
  }

  const rodsEl = document.getElementById('cauca-rods');
  if (rodsEl) {
    rodsEl.innerHTML = (fData.rods || []).map((r) => {
      const costText = r.cost_ngu_phu === 0 && r.cost_boss_scales === 0
        ? 'Tặng miễn phí khởi đầu'
        : `${fmtNum(r.cost_ngu_phu)} Ngư Phù${r.cost_boss_scales ? ` + ${r.cost_boss_scales} Vảy Hải Vương` : ''}`;
      return `
        <article class="portal-card fishing-gear-card">
          <img class="fishing-gear-icon" src="${esc(r.image_url)}" alt="${esc(r.name)}" loading="lazy">
          <div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
              <strong>Bậc ${r.tier}: ${esc(r.name)}</strong>
              ${renderTierPill(r.rarity_key, r.rarity_label)}
            </div>
            <div class="portal-tags" style="margin:5px 0">
              <span>Chi phí: ${esc(costText)}</span>
              <span>+${r.weight_bonus_pct}% Cân nặng</span>
              <span>+${r.rare_bonus_pct}% Cá hiếm</span>
              <span>+${r.boss_power_bonus_pct}% Uy áp Boss</span>
            </div>
            <p class="portal-muted" style="margin:0;font-size:12.5px">${esc(r.desc)}</p>
          </div>
        </article>`;
    }).join('');
  }

  const baitsEl = document.getElementById('cauca-baits');
  if (baitsEl) {
    baitsEl.innerHTML = (fData.baits || []).map((b) => {
      const costParts = [];
      if (b.is_free) costParts.push(`Miễn phí ${b.daily_free_casts || 15} lượt/ngày`);
      if (b.cost_ngu_phu) costParts.push(`${fmtNum(b.cost_ngu_phu)} Ngư Phù`);
      if (b.cost_farm_essence) costParts.push(`hoặc ${fmtNum(b.cost_farm_essence)} Linh Quả /farm`);
      return `
        <article class="portal-card fishing-gear-card">
          <img class="fishing-gear-icon" src="${esc(b.image_url)}" alt="${esc(b.name)}" loading="lazy">
          <div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
              <strong>${esc(b.name)}</strong>
              ${renderTierPill(b.rarity_key, b.rarity_label)}
            </div>
            <div class="portal-tags" style="margin:5px 0">
              <span>${esc(costParts.join(' '))}</span>
              ${b.daily_buy_limit ? `<span>Giới hạn: ${b.daily_buy_limit}/ngày</span>` : ''}
              ${b.rare_bonus_pct ? `<span>+${b.rare_bonus_pct}% Cá hiếm</span>` : ''}
              ${b.weight_bonus_pct ? `<span>+${b.weight_bonus_pct}% Cân nặng</span>` : ''}
              ${b.boss_chance_max_pct ? `<span>Dụ Hải Vương: ${b.boss_chance_min_pct}–${b.boss_chance_max_pct}%</span>` : ''}
            </div>
            <p class="portal-muted" style="margin:0;font-size:12.5px">${esc(b.desc)}</p>
          </div>
        </article>`;
    }).join('');
  }

  // 3. 40-Fish Searchable / Filterable Ngư Phổ
  const qInput = document.getElementById('fish-q');
  const gSel = document.getElementById('fish-ground');
  const rSel = document.getElementById('fish-rar');
  const tSel = document.getElementById('fish-tension');
  const fishGrid = document.getElementById('fish-grid');

  const syncFishOwnPills = () => {
    const pillsRoot = document.getElementById('fish-own-pills');
    if (!pillsRoot) return;
    pillsRoot.querySelectorAll('[data-fish-own]').forEach((btn) => {
      const active = (btn.dataset.fishOwn || '') === (STATE.fishOwnFilter || '');
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  };

  const renderCaucaMeDexBar = (onFilterChange) => {
    const dexSection = document.getElementById('cauca-dex-section');
    let dexBar = document.getElementById('cauca-dex-progress');
    if (!dexBar && dexSection) {
      dexBar = document.createElement('div');
      dexBar.id = 'cauca-dex-progress';
      if (typeof dexSection.insertBefore === 'function') {
        const filterBar = dexSection.querySelector?.('.filter-bar') || document.getElementById('fish-summary');
        if (filterBar && filterBar.parentNode === dexSection) {
          dexSection.insertBefore(dexBar, filterBar);
        } else {
          dexSection.appendChild(dexBar);
        }
      } else {
        dexSection.appendChild(dexBar);
      }
    }
    if (!dexBar) return;
    if (!STATE.me?.ok) {
      dexBar.innerHTML = '';
      return;
    }
    const allFish = STATE.fishing?.fish || [];
    const ownedFishMap = getOwnedFishMap() || {};
    const fishStat = STATE.me?.codex?.index_stats?.fish || null;
    const totalRaw = Number(fishStat?.total ?? STATE.me?.fishing?.dex_total ?? allFish.length ?? 40);
    const totalCount = Number.isFinite(totalRaw) ? Math.max(0, totalRaw) : allFish.length;
    const ownedRaw = Number(
      fishStat?.owned
        ?? STATE.me?.fishing?.dex_owned
        ?? allFish.filter((f) => Boolean(ownedFishMap[f.fish_id]?.owned)).length,
    );
    const ownedCount = Number.isFinite(ownedRaw) ? Math.max(0, ownedRaw) : 0;
    const missingCount = Math.max(0, totalCount - ownedCount);
    const pctRaw = Number(
      fishStat?.pct
        ?? STATE.me?.fishing?.dex_pct
        ?? (totalCount > 0 ? Number(((ownedCount / totalCount) * 100).toFixed(2)) : 0),
    );
    const pct = Number.isFinite(pctRaw) ? Math.min(100, Math.max(0, pctRaw)) : 0;
    const curFilter = STATE.fishOwnFilter || '';
    dexBar.innerHTML = `
      <div class="codex-index-bar" style="margin:0 0 14px">
        <div class="codex-index-head">
          <div>
            <span class="codex-index-title">Tiến Độ Ngư Phổ Cá Nhân</span>
            <span class="codex-index-sub" style="margin-left:8px">${ownedCount}/${totalCount} loài (${pct}%)</span>
          </div>
          <div class="kind-pills" id="fish-own-pills" style="margin-bottom:0" role="group" aria-label="Lọc Ngư Phổ theo trạng thái câu">
            <button type="button" class="kind-pill${curFilter === '' ? ' active' : ''}" data-fish-own="" aria-pressed="${curFilter === '' ? 'true' : 'false'}">Tất cả (${totalCount})</button>
            <button type="button" class="kind-pill${curFilter === 'owned' ? ' active' : ''}" data-fish-own="owned" aria-pressed="${curFilter === 'owned' ? 'true' : 'false'}">Đã Câu (${ownedCount})</button>
            <button type="button" class="kind-pill${curFilter === 'missing' ? ' active' : ''}" data-fish-own="missing" aria-pressed="${curFilter === 'missing' ? 'true' : 'false'}">Chưa Câu (${missingCount})</button>
          </div>
        </div>
        <div class="codex-progress-track"><div class="codex-progress-fill" style="width:${pct}%"></div></div>
      </div>
    `;
    dexBar.querySelectorAll('[data-fish-own]').forEach((btn) => {
      btn.onclick = () => {
        STATE.fishOwnFilter = btn.dataset.fishOwn || '';
        syncFishOwnPills();
        onFilterChange();
      };
    });
  };

  const drawFishDex = () => {
    if (!fishGrid) return;
    const allFish = STATE.fishing?.fish || [];
    const ownedFishMap = getOwnedFishMap() || {};
    const qTokens = normText(qInput?.value || '').split(' ').filter(Boolean);
    const gVal = gSel?.value || '';
    const rVal = rSel?.value || '';
    const tVal = tSel?.value || '';
    const ownVal = STATE.me?.ok ? (STATE.fishOwnFilter || '') : '';

    const rows = allFish.filter((f) => {
      if (qTokens.length && !qTokens.every((tk) => f._blob.includes(tk))) return false;
      if (gVal) {
        if (gVal.startsWith('season:')) {
          if (f.season_id !== gVal.slice(7)) return false;
        } else if (f.ground_id !== gVal) {
          return false;
        }
      }
      if (rVal && f.rarity_key !== rVal) return false;
      if (tVal && f.preferred_tension !== tVal) return false;
      if (ownVal) {
        const isOwned = Boolean(ownedFishMap[f.fish_id]?.owned);
        if (ownVal === 'owned' && !isOwned) return false;
        if (ownVal === 'missing' && isOwned) return false;
      }
      return true;
    });

    const chips = [];
    if (qTokens.length) chips.push({ label: `Tìm: "${qInput.value.trim()}"`, clear: () => { qInput.value = ''; drawFishDex(); } });
    if (gVal) chips.push({ label: gSel.selectedOptions[0]?.textContent || gVal, clear: () => { gSel.value = ''; drawFishDex(); } });
    if (rVal) chips.push({ label: rSel.selectedOptions[0]?.textContent || rVal, clear: () => { rSel.value = ''; drawFishDex(); } });
    if (tVal) chips.push({ label: `Nhịp: ${tSel.selectedOptions[0]?.textContent || tVal}`, clear: () => { tSel.value = ''; drawFishDex(); } });
    if (ownVal) {
      chips.push({
        label: ownVal === 'owned' ? 'Ngư Phổ: Đã Câu' : 'Ngư Phổ: Chưa Câu',
        clear: () => { STATE.fishOwnFilter = ''; syncFishOwnPills(); drawFishDex(); },
      });
    }

    renderSummary('fish-summary', rows.length, rows.length, allFish.length, chips, () => {
      if (qInput) qInput.value = '';
      if (gSel) gSel.value = '';
      if (rSel) rSel.value = '';
      if (tSel) tSel.value = '';
      STATE.fishOwnFilter = '';
      syncFishOwnPills();
      drawFishDex();
    });

    if (!rows.length) {
      fishGrid.innerHTML = '<div class="empty-state">Không tìm thấy loài cá phù hợp bộ lọc hiện tại.</div>';
      return;
    }

    fishGrid.innerHTML = rows.map((f) => {
      const originLabel = f.is_seasonal
        ? `Đặc Sản ${f.season_label || f.season_id}`
        : `Hồ ${f.ground_order || ''}: ${f.ground_name || f.ground_id}`;
      return `
        <article class="card" data-zoom-fish="${esc(f.image_url)}" data-zoom-title="${esc(f.name)}">
          <div class="card-top">
            <div class="card-top-row1">
              <div class="card-top-left"><span class="pill"><span>${esc(originLabel)}</span></span></div>
              <div class="card-top-right"><span class="cap-pill cap-evo">${esc(f.preferred_tension_label)}</span></div>
            </div>
            <div class="card-top-row2">${renderTierPill(f.rarity_key, f.rarity_label)}</div>
          </div>
          <div class="card-stage is-loading">
            <img class="card-art" data-stage-img="1" src="${esc(f.image_url)}" alt="${esc(f.name)}" loading="lazy" decoding="async" width="240" height="240">
          </div>
          <h3 class="card-title">${esc(f.name)}</h3>
          <div class="card-sub"><code>${esc(f.fish_id)}</code></div>
          ${renderOwnBadgeHtml('fish', f)}
          <div class="card-stats">
            <div class="mini-stat"><span>Cân nặng</span><strong>${f.min_kg}–${f.max_kg}kg</strong></div>
            <div class="mini-stat"><span>Giá gốc</span><strong>${fmtNum(f.base_lt)} LT</strong></div>
            <div class="mini-stat"><span>Ngư Phù</span><strong>+${fmtNum(f.base_ngu_phu)}</strong></div>
          </div>
          <p class="card-dom-line">${esc(f.desc)}</p>
        </article>`;
    }).join('');

    bindImageFallback(fishGrid);
    fishGrid.querySelectorAll('[data-zoom-fish]').forEach((card) => {
      card.onclick = () => openZoom(card.dataset.zoomFish, card.dataset.zoomTitle);
    });
  };

  if (qInput && !qInput.dataset.wired) {
    qInput.dataset.wired = '1';
    qInput.addEventListener('input', makeDebounced(drawFishDex));
    gSel?.addEventListener('change', drawFishDex);
    rSel?.addEventListener('change', drawFishDex);
    tSel?.addEventListener('change', drawFishDex);
    document.getElementById('zoom-close')?.addEventListener('click', closeZoom);
    document.getElementById('hd-zoom-modal')?.addEventListener('click', (ev) => {
      if (ev.target.id === 'hd-zoom-modal') closeZoom();
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') closeZoom();
    });
  }
  STATE.portalRefreshers.caucaDex = () => {
    renderCaucaMeDexBar(drawFishDex);
    drawFishDex();
  };
  STATE.portalRefreshers.caucaDex();

  // 4. 6 Sea Bosses
  const bossesEl = document.getElementById('cauca-bosses');
  if (bossesEl) {
    bossesEl.innerHTML = (fData.sea_bosses || []).map((b) => `
      <article class="portal-card">
        <div class="boss-card-head">
          <h3>#${b.order}. ${esc(b.name)}</h3>
          ${renderElementPill(b.element)}
        </div>
        <div class="card-stage boss-card-stage is-loading" data-boss-zoom="${esc(b.image_url)}" data-boss-title="${esc(b.name)}">
          <img class="card-art" data-stage-img="1" src="${esc(b.image_url)}" alt="${esc(b.name)}" loading="lazy" width="260" height="260">
        </div>
        <div class="portal-tags boss-card-tags">
          <span>Ngự trị: ${esc(b.ground_name)}</span>
          <span>Lv.${b.level} &bull; ${b.star} Sao [${esc(b.enchant_grade)}]</span>
          <span>HAX: ${esc(b.hax_skill)}</span>
          <span>Thất bại An Toàn 100%</span>
        </div>
        <p class="portal-muted" style="margin:0"><strong>Chiến lợi phẩm:</strong> ${b.golden_fish_name ? `Cá Hoàng Kim: <strong>${esc(b.golden_fish_name)}</strong> &bull; ` : ''}+${b.scale_drop} Vảy Hải Vương &bull; +${fmtNum(b.ngu_phu_bonus)} Ngư Phù &bull; <strong>${b.reset_card_chance_pct ?? 0.6}%</strong> Thẻ Tẩy Trần Dung Luyện &bull; <strong>${b.frame_chance_pct ?? 2.5}%</strong> Khung Hải Vương Thùy Điếu.</p>
        <p class="portal-muted boss-card-desc">${esc(b.desc)}</p>
      </article>
    `).join('');
    bindImageFallback(bossesEl);
    bossesEl.querySelectorAll('[data-boss-zoom]').forEach((st) => {
      st.onclick = () => openZoom(st.dataset.bossZoom, st.dataset.bossTitle);
    });
  }

  // 5. Aquarium + 5 Tiên Trù Dishes
  const aqEl = document.getElementById('cauca-aquarium');
  if (aqEl && fData.aquarium) {
    const aq = fData.aquarium;
    aqEl.innerHTML = `
      <div class="portal-card">
        <div class="portal-card-head">
          <h3>Bể Thủy Cung Tiên Phủ (${aq.max_slots} Ô Trưng Bày)</h3>
          <span class="portal-badge">Trần Cứng +6% Kinh Tế &bull; 0% Chỉ Số PvP</span>
        </div>
        <p class="portal-muted" style="margin:6px 0 0">${esc(aq.summary)}</p>
      </div>
    `;
  }

  const dishesEl = document.getElementById('cauca-dishes');
  if (dishesEl) {
    dishesEl.innerHTML = (fData.dishes || []).map((d) => `
      <article class="portal-card fishing-gear-card">
        <img class="fishing-gear-icon" src="${esc(d.image_url)}" alt="${esc(d.name)}" loading="lazy">
        <div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
            <strong>${esc(d.name)}</strong>
            ${renderTierPill(d.rarity_key, d.rarity_label)}
          </div>
          <div class="portal-tags" style="margin:5px 0">
            <span>Công thức: ${esc(d.recipe?.label || '')}</span>
            <span>Tối đa túi: x${d.max_stack || 20}</span>
          </div>
          <p class="portal-muted" style="margin:0;font-size:12.5px">${esc(d.desc)}</p>
        </div>
      </article>
    `).join('');
  }

  // 7. Hồ Nuôi Cá « Linh Ngư Trì » (8 Ô) & /exchange fish
  const pondEl = document.getElementById('cauca-pond');
  if (pondEl && fData.pond) {
    const pond = fData.pond;
    const ex = pond.exchange || {};
    const fmtInt = (n) => Number(n || 0).toLocaleString('vi-VN');
    const makeFeedSvg = (rarKey) => `<svg class="fishing-gear-icon pond-feed-svg pond-feed-${esc(rarKey || 'common')}" viewBox="0 0 48 48" fill="none" aria-hidden="true"><rect x="6" y="6" width="36" height="36" rx="10" stroke="currentColor" stroke-opacity="0.28" stroke-width="1.5"/><path d="M24 13c5.5 0 10 4.5 10 10s-4.5 11-10 11-10-5.5-10-11 4.5-10 10-10Z" stroke="currentColor" stroke-width="2"/><circle cx="20.5" cy="22" r="2" fill="currentColor"/><circle cx="27" cy="25.5" r="1.6" fill="currentColor"/><circle cx="24" cy="18.5" r="1.4" fill="currentColor"/></svg>`;

    const slotRows = (pond.slot_unlocks || []).map((s) => {
      const ltCost = s.is_starter_free ? 'Miễn phí' : `${fmtInt(s.cost_lt)} LT`;
      const npCost = s.is_starter_free ? '0' : fmtInt(s.cost_np);
      const scaleCost = Number(s.cost_scales || 0) > 0 ? `${fmtInt(s.cost_scales)} Vảy Hải Vương` : '—';
      return `
        <tr>
          <td class="pond-nowrap"><strong>Ô #${s.slot_index}</strong></td>
          <td class="pond-nowrap">Lv.${s.req_level}</td>
          <td class="pond-nowrap">${s.req_catches}+ cá đã câu</td>
          <td class="pond-num">${ltCost}</td>
          <td class="pond-num">${npCost}</td>
          <td class="pond-nowrap">${scaleCost}</td>
        </tr>
      `;
    }).join('');

    const feedCards = (pond.feeds || []).map((feed) => {
      const iconHtml = feed.image_url
        ? `<img class="fishing-gear-icon" src="${esc(feed.image_url)}" alt="${esc(feed.name)}" loading="lazy">`
        : makeFeedSvg(feed.rarity_key);
      return `
        <article class="portal-card fishing-gear-card">
          ${iconHtml}
          <div>
            <div class="pond-card-top">
              <strong>${esc(feed.name)}</strong>
              ${renderTierPill(feed.rarity_key, feed.rarity)}
            </div>
            <div class="portal-tags" style="margin:6px 0">
              <span>${fmtInt(feed.price_lt)} LT / túi</span>
              <span>+${feed.hours_per_bag}h (max ${feed.max_hours_per_slot}h)</span>
              <span>Túi max ${feed.max_stack}</span>
            </div>
            <p class="portal-muted pond-card-desc">${esc(feed.desc)}</p>
          </div>
        </article>
      `;
    }).join('');

    const priceRows = (ex.price_preview || []).map((row) => `
      <tr>
        <td class="pond-nowrap"><strong>${esc(row.name)}</strong></td>
        <td class="pond-nowrap">${renderTierPill(row.rarity_key, row.rarity)}</td>
        <td class="pond-num">${fmtInt(row.base_lt)} LT</td>
        <td class="pond-num"><strong>${fmtInt(row.unit_lt)} LT</strong></td>
        <td class="pond-num">${fmtInt(row.shimmer_lt)} LT</td>
        <td class="pond-num">${fmtInt(row.unit_np)} Ngư Phù</td>
        <td class="pond-num">${Number(row.offspring_per_day).toFixed(1)} con/ngày</td>
      </tr>
    `).join('');

    pondEl.innerHTML = `
      <div class="fishing-hero-card pond-hero-wrap">
        <img class="fishing-hero-img" src="${esc(pond.banner_url)}" alt="${esc(pond.title || 'Hồ Nuôi Cá Linh Ngư Trì')}" loading="lazy">
        <div class="fishing-hero-overlay">
          <div class="portal-tags" style="margin-bottom:8px">
            <span class="portal-badge">${pond.max_slots} Ô Nuôi Linh Ngư Trì</span>
            <span class="portal-badge">Miễn phí Ô #1–2 từ Lv.${pond.min_level}</span>
            <span class="portal-badge">Hiệu chuẩn ${esc(pond.net_income_range_label)}</span>
          </div>
          <p class="portal-muted" style="margin:0;color:var(--text)">Mỗi ô nuôi <strong>${pond.broodstock_per_slot} cá thường cùng loài</strong> và tích trữ tối đa <strong>${pond.max_offspring_per_slot} cá con</strong>. Cá con thu hoạch chuyển vào <code>pond_harvest_json</code>, bán qua <code>${esc(ex.command || '/exchange fish')}</code> (trần <strong>${fmtInt(ex.daily_lt_hard_cap)} LT</strong> &amp; <strong>${fmtInt(ex.daily_np_hard_cap)} Ngư Phù/ngày</strong>).</p>
        </div>
      </div>

      <div class="portal-grid grid-cols-3 pond-rules-grid">
        <article class="portal-card">
          <div class="portal-card-head">
            <h3>Thuần Hóa &amp; Mùa Vụ</h3>
            <span class="portal-badge">40% &rarr; 70% &rarr; 100%</span>
          </div>
          <p class="portal-muted pond-card-desc">${esc(pond.acclimation?.summary || '')} Khớp mùa <code>/quanli</code> cộng thêm <strong>+${pond.season_match_bonus_pct}%</strong> tốc độ sinh sản.</p>
        </article>
        <article class="portal-card">
          <div class="portal-card-head">
            <h3>Bỏ Đói &amp; Tử Vong</h3>
            <span class="portal-badge">Không có Nghỉ Phép</span>
          </div>
          <p class="portal-muted pond-card-desc">${esc(pond.starvation?.summary || '')}</p>
        </article>
        <article class="portal-card">
          <div class="portal-card-head">
            <h3>Cô Lập Kho Tuyệt Đối</h3>
            <span class="portal-badge">pond_harvest_json</span>
          </div>
          <p class="portal-muted pond-card-desc">${esc(pond.isolation_summary || '')}</p>
        </article>
      </div>

      <h3 class="pond-subhead">Ba Bậc Thức Ăn Hồ Cá (/shop &rarr; Vật Phẩm Tiêu Hao)</h3>
      <div class="portal-grid grid-cols-3 pond-feeds-grid">
        ${feedCards}
      </div>

      <h3 class="pond-subhead">Lộ Trình Mở Khóa 8 Ô Hồ Nuôi</h3>
      <div class="cmd-table-wrap">
        <table class="cmd-table">
          <thead>
            <tr>
              <th>Ô Hồ</th>
              <th>Cảnh Giới</th>
              <th>Điều Kiện</th>
              <th>Chi Phí LT</th>
              <th>Ngư Phù</th>
              <th>Nguyên Liệu Đặc Biệt</th>
            </tr>
          </thead>
          <tbody>${slotRows}</tbody>
        </table>
      </div>

      <h3 class="pond-subhead">Bảng Thu Mua Cá Nuôi ${esc(ex.command || '/exchange fish')} (${ex.lt_sell_mult}x base_lt &bull; Trần ${fmtInt(ex.daily_lt_hard_cap)} LT &amp; ${fmtInt(ex.daily_np_hard_cap)} Ngư Phù/ngày)</h3>
      <div class="cmd-table-wrap">
        <table class="cmd-table">
          <thead>
            <tr>
              <th>Loài Cá Tiêu Biểu</th>
              <th>Phẩm Chất</th>
              <th>Giá Gốc /cauca</th>
              <th>Bán Thường (${ex.lt_sell_mult}x)</th>
              <th>Ánh Kim (x${ex.shimmer_mult})</th>
              <th>Đổi Ngư Phù</th>
              <th>Sinh Sản Gốc</th>
            </tr>
          </thead>
          <tbody>${priceRows}</tbody>
        </table>
      </div>
    `;
  }
}

/* ---------- Discord OAuth2 Auth, Codex % Index & /me/ Dashboard ---------- */
function getMeHref() {
  return (document.body?.dataset?.portalPage || location.pathname.includes('/quanli') || location.pathname.includes('/cauca') || location.pathname.includes('/me'))
    ? '../me/'
    : './me/';
}

function getDiscordAvatarUrl(discordUser) {
  if (!discordUser) return '';
  if (discordUser.avatar_url) return discordUser.avatar_url;
  if (discordUser.avatar && discordUser.id) {
    return `https://cdn.discordapp.com/avatars/${discordUser.id}/${discordUser.avatar}.png?size=128`;
  }
  return SVG_FALLBACK_DATA_URI;
}

const FRIENDLY_CONSUMABLE_NAMES = {
  gacha_ticket_equip: 'Vé Rèn Pháp Bảo',
  gacha_ticket_pet: 'Vé Triệu Hồi Linh Thú',
  gacha_ticket_domain: 'Vé Khai Mở Linh Vực',
  pet_star_stone: 'Tinh Thạch Nâng Sao',
  tower_reset_card: 'Thẻ Reset Lượt Đi Tháp',
  enchant_stone: 'Đá Khắc Ấn',
  title_rename_card: 'Thẻ Đổi Danh Hiệu Tu Tiên',
  food_survival_pill: 'Hộ Mệnh Linh Đan',
  food_yield_tea: 'Tụ Bảo Tiên Trà',
  food_speed_fruit: 'Ngự Phong Tốc Quả',
  explorer_revive_elixir: 'Cửu Chuyển Hoàn Hồn Lộ',
  potion_luck_minor: 'Tiểu Vận Linh Lộ',
  potion_luck_major: 'Thiên Cơ Thụy Lộ',
  potion_luck_supreme: 'Hồng Mông Khí Vận Dịch',
  farm_protect_card: 'Thẻ Bảo Vệ Cây & Trứng',
  alchemy_protect_card: 'Thẻ Bảo Vệ Đan',
  enchant_stone_absolute: 'Thiên Đạo Tuyệt Ấn Thạch',
  pill_ess_1: 'Linh Quả Thanh Tâm Đan',
  pill_ess_2: 'Hồng Mông Tạo Hóa Đan',
  frame_unlock_token: 'Lệnh Bài Khung Viền Độc Bản',
  farm_auto_card: 'Thẻ Tự Động Thu/Tưới',
  farm_growth_med: 'Thuốc Tăng Trưởng',
  farm_yield_starch: 'Tinh Bột Tăng Sản Lượng',
  chaos_essence_shard: 'Mảnh Tinh Hoa Hỗn Độn',
  evo_crystal: 'Hồng Mông Tiến Hóa Tinh',
  mythic_selector_card: 'Thẻ Chọn Thần Thoại',
  abs_enchant_charm: 'Bùa Khắc Ấn Tuyệt Đối',
  unique_selector_card: 'Thẻ Triệu Hồi Độc Nhất',
  pet_bond_card: 'Thẻ Thiện Cảm Linh Thú',
  hon_nguyen_dao_tinh: 'Hồn Nguyên Đạo Tinh',
  chan_than_binh_tinh: 'Chân Thần Binh Tinh',
  chan_than_binh_manh: 'Mảnh Chân Thần Binh Tinh',
  unique_forge_reset_card: 'Thẻ Tẩy Trần Dung Luyện',
  team_tower_reset_card: 'Thẻ Tẩy Tủy Tam Thú',
  dungeon_reset_card: 'Thẻ Khai Mở Bí Cảnh',
  tournament_reset_card: 'Thẻ Chiêu Chiến Vạn Giới',
  ring_common: 'Thanh Ngọc Đồng Tâm Giới',
  ring_rare: 'Lưu Ly Bích Hải Giới',
  ring_epic: 'Tử Tiêu Phượng Hoàng Giới',
  ring_mythic: 'Cửu Vĩ Vĩnh Kết Thần Giới',
  dish_tien_ngu_supply_box: 'Hộp Tiếp Tế Tiên Ngư 24h',
  dish_linh_ngu_sashimi: 'Đĩa Sashimi Linh Ngư',
  dish_hoang_kim_ca_nuong: 'Cá Nướng Hoàng Kim',
  dish_tuyet_lien_hai_sam: 'Canh Hải Sâm Tuyết Liên',
  item_ngu_linh_chau: 'Ngư Linh Châu',
  bait_linh_thao: 'Mồi Trùn Linh Thảo',
  bait_ngu_sac: 'Mồi Linh Quả Ngũ Sắc',
  bait_dan_huong: 'Mồi Đan Hương Tinh Hoa',
  bait_huyet_long: 'Mồi Huyết Long Nhử Quái',
  fish_feed_basic: 'Cám Linh Thảo',
  fish_feed_spirit: 'Tiên Tảo Dưỡng Ngư',
  fish_feed_mythic: 'Hồng Mông Long Tủy Hoàn',
};

function prettifySlug(rawId) {
  return String(rawId || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function resolveFriendlyPetName(petType, fallback = null) {
  if (!petType) return fallback || 'Chưa rõ';
  const hit = STATE.pets?.find((p) => p.pet_type === petType);
  return hit?.pet_name || fallback || prettifySlug(petType);
}

function resolveFriendlyItemName(itemId) {
  if (!itemId) return 'Chưa trang bị';
  if (FRIENDLY_CONSUMABLE_NAMES[itemId]) return FRIENDLY_CONSUMABLE_NAMES[itemId];
  const eq = STATE.equipment?.find((e) => e.item_id === itemId);
  if (eq?.item_name) return eq.item_name;
  return prettifySlug(itemId);
}

function resolveFriendlyDomainName(entityId) {
  if (!entityId) return '';
  const dom = STATE.domains?.find((d) => d.id === entityId);
  return dom?.name || prettifySlug(entityId);
}

function renderAuthSlot() {
  const slot = document.getElementById('wiki-auth-slot');
  if (!slot) return;
  const loginUrl = `${API_BASE}/api/auth/discord/login?return_to=${encodeURIComponent(getRelativeReturnTo())}`;
  const user = STATE.auth?.authenticated ? STATE.auth.user : null;
  if (!user) {
    if (STATE.auth && STATE.auth.configured === false) {
      slot.innerHTML = `<a class="btn-ghost btn-sm" href="${esc(getMeHref())}?auth_error=not_configured" title="Cổng Discord OAuth2 đang chờ cấu hình Secrets">Tiên Phủ (/me)</a>`;
      return;
    }
    slot.innerHTML = `<a class="btn-primary btn-sm" href="${esc(loginUrl)}">Đăng nhập Discord</a>`;
    return;
  }
  const lv = STATE.me?.profile?.level;
  const displayName = user.global_name || user.display_name || user.username || 'Tu Sĩ';
  slot.innerHTML = `
    <a class="auth-user-pill" href="${esc(getMeHref())}" title="Mở Tiên Phủ Cá Nhân (/me)">
      <img class="auth-avatar" src="${esc(getDiscordAvatarUrl(user))}" alt="${esc(displayName)}">
      <span class="auth-user-name">${esc(displayName)}</span>
      ${lv ? `<span class="auth-user-lv">Lv.${lv}</span>` : ''}
    </a>
    <button type="button" id="wiki-logout-btn" class="btn-ghost btn-sm">Đăng xuất</button>
  `;
  document.getElementById('wiki-logout-btn')?.addEventListener('click', async () => {
    try {
      await fetch(`${API_BASE}/api/auth/discord/logout`, {
        method: 'POST',
        credentials: 'include',
      });
    } catch {}
    STATE.auth = { ok: true, configured: STATE.auth?.configured ?? true, authenticated: false, user: null };
    STATE.me = null;
    STATE.meError = null;
    STATE.ownFilter = '';
    STATE.fishOwnFilter = '';
    renderAuthSlot();
    renderCodexIndexBar();
    refreshActiveCodexTab();
    if (document.body?.dataset?.portalPage === 'me') renderMePage();
    else if (document.body?.dataset?.portalPage === 'cauca') {
      if (STATE.portalRefreshers.caucaDex) STATE.portalRefreshers.caucaDex();
      else renderCaucaPage();
    }
    showToast('Đã đăng xuất phiên Discord.');
  });
}

function refreshActiveCodexTab() {
  if (document.body?.dataset?.portalPage) return;
  if (STATE.tab === 'pets' && STATE.pets.length) renderPets();
  else if (STATE.tab === 'equipment' && STATE.equipment.length) renderEquipment();
  else if (STATE.tab === 'domains' && STATE.domains.length) renderDomains();
  else if (STATE.tab === 'roles') STATE.portalRefreshers.roles?.();
  else if (STATE.tab === 'frames') STATE.portalRefreshers.frames?.();
}

function renderCodexIndexBar() {
  const bar = document.getElementById('codex-index-bar');
  if (!bar) return;
  const stats = STATE.me?.codex?.index_stats;
  if (!stats) {
    bar.classList.add('hidden');
    bar.innerHTML = '';
    return;
  }
  bar.classList.remove('hidden');
  const cards = [
    { key: 'overall', label: 'Tổng Codex' },
    { key: 'pets', label: 'Linh Thú' },
    { key: 'equipment', label: 'Pháp Bảo' },
    { key: 'domains', label: 'Lãnh Địa' },
    { key: 'frames', label: 'Khung Viền' },
    { key: 'roles', label: 'Roles' },
    ...(stats.fish ? [{ key: 'fish', label: 'Ngư Phổ' }] : []),
  ];
  bar.innerHTML = `
    <div class="codex-index-head">
      <div>
        <div class="codex-index-title">Tiến Độ Sưu Tập Codex Cá Nhân (${stats.overall?.pct ?? 0}%)</div>
        <div class="codex-index-sub">Đồng bộ tự động từ Discord &bull; Chỉ đọc (Read-Only)</div>
      </div>
      <div class="codex-own-control">
        <label for="codex-own-filter">Lọc sở hữu:</label>
        <select id="codex-own-filter" class="codex-own-select">
          <option value="" ${STATE.ownFilter === '' ? 'selected' : ''}>Tất cả</option>
          <option value="owned" ${STATE.ownFilter === 'owned' ? 'selected' : ''}>Đã sở hữu</option>
          <option value="missing" ${STATE.ownFilter === 'missing' ? 'selected' : ''}>Chưa sở hữu</option>
        </select>
        <a class="btn-ghost btn-sm" href="./me/">Mở Tiên Phủ (/me)</a>
      </div>
    </div>
    <div class="codex-index-grid">
      ${cards.map((c) => {
        const s = stats[c.key] || { owned: 0, total: 0, pct: 0 };
        return `
          <div class="codex-index-pill">
            <div class="codex-index-row"><span>${esc(c.label)}</span><strong>${s.owned}/${s.total} (${s.pct}%)</strong></div>
            <div class="codex-progress-track"><div class="codex-progress-fill" style="width:${Math.min(100, Number(s.pct || 0))}%"></div></div>
          </div>`;
      }).join('')}
    </div>
  `;
  document.getElementById('codex-own-filter')?.addEventListener('change', (ev) => {
    STATE.ownFilter = ev.target.value || '';
    STATE.limits.pets = 36;
    STATE.limits.equipment = 36;
    STATE.limits.domains = 36;
    refreshActiveCodexTab();
  });
}

async function initWikiAuth() {
  renderAuthSlot();
  STATE.meError = null;
  try {
    const sRes = await fetch(`${API_BASE}/api/auth/discord/session`, { credentials: 'include' });
    if (!sRes.ok) {
      STATE.auth = { ok: false, configured: true, authenticated: false, user: null, error: `HTTP_${sRes.status}` };
    } else {
      const sData = await sRes.json();
      STATE.auth = sData;
      if (sData?.authenticated) {
        const mRes = await fetch(`${API_BASE}/api/wiki/me`, { credentials: 'include' });
        let mData = null;
        try { mData = await mRes.json(); } catch {}
        if (mRes.ok && mData?.ok) {
          STATE.me = mData;
          STATE.meError = null;
          if (document.body?.dataset?.portalPage === 'me') {
            Promise.allSettled([ensurePets(), ensureEquipment(), ensureDomains(), ensureFishing()]).then(() => {
              if (document.body?.dataset?.portalPage === 'me' && STATE.me?.ok) renderMePage();
            });
          } else if (document.body?.dataset?.portalPage === 'cauca' && STATE.fishing) {
            if (STATE.portalRefreshers.caucaDex) STATE.portalRefreshers.caucaDex();
            else renderCaucaPage();
          }
        } else {
          STATE.me = null;
          STATE.meError = mData?.error || `HTTP_${mRes.status}`;
        }
      }
    }
  } catch (err) {
    STATE.auth = STATE.auth || { ok: false, configured: true, authenticated: false, user: null };
    if (STATE.auth?.authenticated) {
      STATE.meError = err?.message || 'NETWORK_ERROR';
    }
  }
  renderAuthSlot();
  renderCodexIndexBar();
  refreshActiveCodexTab();
}

function fmtRemainMs(ms) {
  const raw = Number(ms);
  const n = Number.isFinite(raw) ? Math.max(0, raw) : 0;
  if (n <= 0) return 'Sẵn sàng';
  if (n < 60_000) return `${Math.max(1, Math.ceil(n / 1000))} giây`;
  const totalSec = Math.floor(n / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  return h > 0 ? `${h}g ${m}p` : `${m} phút`;
}

function renderMePage() {
  const noticeEl = document.getElementById('me-auth-notice');
  const root = document.getElementById('me-root');
  if (!root) return;

  const qs = new URLSearchParams(location.search);
  const authErr = qs.get('auth_error');
  if (noticeEl) {
    if (authErr) {
      const errMap = {
        access_denied: 'Bạn đã hủy cấp quyền đăng nhập Discord.',
        invalid_state: 'Phiên xác thực OAuth đã hết hạn hoặc không hợp lệ. Vui lòng thử lại.',
        not_configured: 'Cổng Discord OAuth2 đang chờ nạp khóa xác thực Worker Secrets trên Cloudflare.',
        oauth_not_configured: 'Cổng Discord OAuth2 đang chờ nạp khóa xác thực Worker Secrets trên Cloudflare.',
        token_exchange_failed: 'Không thể trao đổi mã đăng nhập Discord. Vui lòng thử lại sau.',
        user_fetch_failed: 'Không thể tải thông tin tài khoản Discord sau khi xác thực. Vui lòng đăng nhập lại.',
        oauth_error: 'Phiên xác thực Discord OAuth2 gặp sự cố. Vui lòng thử lại sau.',
      };
      noticeEl.innerHTML = `<div class="me-auth-notice"><strong>Thông báo đăng nhập Discord (${esc(authErr)}):</strong> ${esc(errMap[authErr] || 'Không thể hoàn tất đăng nhập Discord.')}</div>`;
    } else {
      noticeEl.innerHTML = '';
    }
  }

  const loginUrl = `${API_BASE}/api/auth/discord/login?return_to=${encodeURIComponent(getRelativeReturnTo())}`;
  if (STATE.auth?.configured === false) {
    root.innerHTML = `
      <section class="me-login-card">
        <span class="me-readonly-badge">Chế Độ Chỉ Đọc (Read-Only)</span>
        <h2 style="margin:4px 0;font-family:var(--font-display)">Cổng Đăng Nhập Discord Đang Bảo Trì / Chờ Cấu Hình</h2>
        <p class="portal-muted">Cloudflare Worker Secrets cho Discord OAuth2 hiện chưa được kích hoạt. Vui lòng quay lại sau hoặc tiếp tục tra cứu Từ Điển Codex, Cẩm Nang và Phố /quanli.</p>
        <a class="btn-ghost" href="../">Quay về Từ Điển Codex</a>
      </section>
    `;
    return;
  }

  if (STATE.auth?.authenticated && !STATE.me?.ok) {
    root.innerHTML = `
      <section class="me-login-card">
        <span class="me-readonly-badge">Đồng Bộ Thất Bại</span>
        <h2 style="margin:4px 0;font-family:var(--font-display)">Không Thể Tải Dữ Liệu Tiên Phủ Cá Nhân</h2>
        <p class="portal-muted">Đã xác thực phiên Discord nhưng API <code>/api/wiki/me</code> tạm thời không phản hồi${STATE.meError ? ` (Mã: <code>${esc(STATE.meError)}</code>)` : ''}. Vui lòng thử tải lại.</p>
        <div class="header-actions" style="justify-content:center;flex-wrap:wrap">
          <button type="button" id="me-retry-btn" class="btn-primary">Thử tải lại</button>
          <a class="btn-ghost" href="${esc(loginUrl)}">Đăng nhập lại</a>
        </div>
      </section>
    `;
    document.getElementById('me-retry-btn')?.addEventListener('click', async () => {
      root.innerHTML = '<div class="portal-loading">Đang thử kết nối lại Tiên Phủ Cá Nhân...</div>';
      await initWikiAuth();
      renderMePage();
    });
    return;
  }

  if (!STATE.auth?.authenticated || !STATE.me?.ok) {
    root.innerHTML = `
      <section class="me-login-card">
        <span class="me-readonly-badge">Chế Độ Chỉ Đọc (Read-Only)</span>
        <h2 style="margin:4px 0;font-family:var(--font-display)">Đăng Nhập Discord Để Mở Tiên Phủ Cá Nhân</h2>
        <p class="portal-muted">Theo dõi đồng bộ toàn bộ Nông Trại 8 ô, Lò Luyện Đan, Chuyến Thám Hiểm, Phố Thương Mại /quanli, Bộ Trang Bị 1/2/3, % Index Codex và Cố Vấn Tháp Thí Luyện. Mọi thao tác tiêu hao Linh Thạch vẫn thực hiện trực tiếp qua lệnh slash trên Discord.</p>
        <a class="btn-primary" href="${esc(loginUrl)}">Đăng nhập bằng Discord</a>
      </section>
    `;
    return;
  }

  const me = STATE.me;
  const p = me.profile || {};
  const dc = me.discord || STATE.auth.user || {};
  const alerts = me.alerts || [];
  const activePet = p.active_pet;
  const tabs = [
    { key: 'farm', label: 'Nông Trại' },
    { key: 'explorer', label: 'Thám Hiểm' },
    { key: 'alchemy', label: 'Luyện Đan' },
    { key: 'quanli', label: 'Phố /quanli' },
    { key: 'fishing', label: 'Câu Cá (/cauca)' },
    { key: 'tournament', label: 'Giải Đấu (/tournament)' },
    { key: 'inventory', label: 'Túi Đồ & Bộ' },
    { key: 'codex', label: '% Index Codex' },
    { key: 'tower', label: 'Cố Vấn Tháp' },
  ];

  const renderTabBody = () => {
    const t = STATE.meTab;
    if (t === 'farm') {
      const farm = me.farm || {};
      const plots = farm.plots || [];
      const FARM_STATUS_LABELS = {
        empty: 'Trống',
        growing: 'Đang trồng',
        needs_care: 'Cần chăm sóc',
        ready: 'Sẵn sàng thu',
        mature: 'Sẵn sàng thu',
        wilted: 'Đã héo',
      };
      const stClass = (st) => {
        if (st === 'ready' || st === 'mature') return 'me-st-ready';
        if (st === 'wilted') return 'me-st-danger';
        if (st === 'needs_care') return 'me-st-warn';
        return 'me-st-muted';
      };
      return `
        <article class="portal-card">
          <div class="portal-card-head">
            <h3>Trạng Thái Nông Trại (/farm)</h3>
            <span class="portal-badge">${farm.auto_farm_active ? 'Auto-Farm Đang Bật' : 'Chế Độ Thủ Công'}</span>
          </div>
          <p class="portal-muted">Tổng: ${farm.summary?.total_plots || plots.length} ô &bull; Sẵn sàng thu: ${farm.summary?.ready || 0} &bull; Cần chăm sóc: ${farm.summary?.needs_care || 0} &bull; Héo: ${farm.summary?.wilted || 0} &bull; Trống: ${farm.summary?.empty || 0}</p>
          ${plots.length ? `<div class="me-grid-plots">
            ${plots.map((pl) => {
              const effStatus = pl.needs_care ? 'needs_care' : (pl.computed_status || pl.status || 'empty');
              const statusLabel = FARM_STATUS_LABELS[effStatus] || effStatus;
              const cleanSummary = stripDiscordTags(pl.summary || '');
              const rewardBits = [];
              if (pl.reward_lt) rewardBits.push(`+${fmtNum(pl.reward_lt)} LT`);
              if (pl.reward_essence) rewardBits.push(`+${fmtNum(pl.reward_essence)} Linh Quả`);
              const descLine = cleanSummary || (effStatus === 'empty'
                ? 'Chưa gieo hạt/trứng — dùng /farm để trồng mới.'
                : effStatus === 'needs_care'
                  ? 'Cần tưới nước / cho ăn ngay.'
                  : effStatus === 'wilted'
                    ? 'Ô trồng đã héo, dùng /farm để dọn ô.'
                    : effStatus === 'ready' || effStatus === 'mature'
                      ? 'Đã chín muồi, sẵn sàng thu hoạch!'
                      : 'Đang sinh trưởng');
              return `
              <div class="portal-step">
                <div class="portal-card-head"><strong>Ô #${pl.slot_index} (${esc(pl.plot_label || pl.plot_type || 'Đất')})</strong><span class="me-status-tag ${stClass(effStatus)}">${esc(statusLabel)}</span></div>
                <p style="margin:6px 0 3px"><strong>${esc(pl.seed_name || 'Ô trống')}</strong></p>
                <p class="portal-muted">${esc(descLine)}${rewardBits.length ? ` (${esc(rewardBits.join(' • '))})` : ''}</p>
              </div>`;
            }).join('')}
          </div>` : '<div class="me-empty-notice">Bạn chưa mở ô Nông Trại nào — gõ <code>/farm</code> trên Discord để nhận 4 ô đầu tiên và bắt đầu gieo trồng!</div>'}
        </article>`;
    }
    if (t === 'explorer') {
      const exp = me.explorer || {};
      const list = exp.active_expeditions || [];
      return `
        <article class="portal-card">
          <div class="portal-card-head"><h3>Thám Hiểm Địa Danh (/explorer)</h3><span class="portal-badge">${list.length} chuyến đang chạy</span></div>
          ${list.length ? `<div class="portal-grid">
            ${list.map((ex) => {
              const petLabel = ex.pet_name || resolveFriendlyPetName(ex.pet_type, 'Pet');
              const powerText = (ex.pet_power || ex.map_power)
                ? ` &bull; Lực: ${fmtNum(ex.pet_power || 0)} / ${fmtNum(ex.map_power || 0)}`
                : '';
              return `
              <div class="portal-step">
                <div class="portal-card-head"><strong>${esc(ex.map_name || ex.map_id)}</strong><span class="me-status-tag ${ex.completed ? 'me-st-ready' : 'me-st-warn'}">${ex.completed ? 'Hoàn thành' : `${ex.progress_pct || 0}%`}</span></div>
                <p class="portal-muted">Linh Thú: ${esc(petLabel)}${powerText} &bull; Thời lượng: ${ex.duration_hours || 0}h &bull; Còn: ${esc(fmtRemainMs(ex.remaining_ms))}</p>
                <div class="codex-progress-track" style="margin-top:6px"><div class="codex-progress-fill" style="width:${Math.min(100, Number(ex.progress_pct || 0))}%"></div></div>
              </div>`;
            }).join('')}
          </div>` : '<p class="portal-muted">Hiện chưa có Linh Thú nào đang đi /explorer.</p>'}
        </article>`;
    }
    if (t === 'alchemy') {
      const alc = me.alchemy || {};
      const furnaces = alc.furnaces || [];
      const ALC_STATUS_LABELS = {
        idle: 'Trống',
        brewing: 'Đang luyện',
        ready: 'Đã chín',
        burned: 'Cháy phế đan',
        exploded: 'Nổ lò',
      };
      return `
        <article class="portal-card">
          <div class="portal-card-head"><h3>Lò Luyện Đan (/luyendan)</h3><span class="portal-badge">Lò Lv.${alc.furnace_level || 1} &bull; ${alc.slot2_unlocked ? 'Đã mở Lò 2' : '1 Lò'}</span></div>
          <p class="portal-muted">Hôm nay đã luyện: <strong>${alc.batches_today || 0}</strong> mẻ &bull; Tổng hoàn tất: <strong>${alc.total_batches_completed || 0}</strong></p>
          <div class="portal-grid">
            ${furnaces.map((fn) => {
              const st = fn.computed_status || fn.status || 'idle';
              const tagCls = fn.nearing_explode || st === 'exploded' || st === 'burned'
                ? 'me-st-danger'
                : st === 'ready'
                  ? 'me-st-ready'
                  : st === 'brewing'
                    ? 'me-st-warn'
                    : 'me-st-muted';
              const tagText = fn.nearing_explode
                ? `Sắp nổ (${fmtRemainMs(fn.ms_to_explode)})`
                : (ALC_STATUS_LABELS[st] || st);
              const detailParts = [];
              if (st === 'brewing') {
                detailParts.push(`Hoàn thành trong: ${fmtRemainMs(fn.ms_to_ready)}`);
                if (fn.ms_to_explode != null) detailParts.push(`Nổ lò sau: ${fmtRemainMs(fn.ms_to_explode)}`);
              } else if (st === 'ready') {
                detailParts.push('Đã chín — vào /luyendan thu đan ngay');
                if (fn.ms_to_explode != null) detailParts.push(`Cháy sau: ${fmtRemainMs(fn.ms_to_explode)}`);
              } else if (st === 'exploded') {
                const repMs = fn.ms_to_repair != null
                  ? fn.ms_to_repair
                  : (fn.repair_until ? Math.max(0, new Date(fn.repair_until).getTime() - Date.now()) : 0);
                detailParts.push(`Đang khóa nổ: còn ${fmtRemainMs(repMs)} (hoặc sửa 300 LT)`);
              } else if (st === 'burned') {
                detailParts.push('Cháy thành phế đan (30 LT) — cần dọn lò tại /luyendan');
              } else {
                detailParts.push('Sẵn sàng chọn công thức luyện mẻ mới');
              }
              if (st === 'brewing' || st === 'ready' || fn.nearing_explode) {
                detailParts.push(fn.protected_this_cycle ? 'Đã bật Hộ Lò' : 'Chưa bật Hộ Lò');
              }
              return `
              <div class="portal-step">
                <div class="portal-card-head"><strong>Lò #${fn.slot_index}</strong><span class="me-status-tag ${tagCls}">${esc(tagText)}</span></div>
                <p style="margin:6px 0 3px"><strong>${esc(fn.recipe_name || 'Lò trống')}</strong></p>
                <p class="portal-muted">${esc(detailParts.join(' • '))}</p>
              </div>`;
            }).join('') || '<p class="portal-muted">Chưa có dữ liệu lò luyện đan.</p>'}
          </div>
        </article>`;
    }
    if (t === 'quanli') {
      const ql = me.quanli || {};
      const shops = ql.shops || [];
      const gb = ql.guestbook_summary || {};
      const gbMet = gb.unique_count ?? gb.unique_met ?? 0;
      const gbTotal = gb.total_guestbook_slots ?? gb.total ?? 32;
      const ash = ql.active_shifts || {};
      const genMs = me.generated_at ? new Date(me.generated_at).getTime() : NaN;
      const nowMs = Number.isFinite(genMs) ? genMs : Date.now();
      const isFutureIso = (iso) => {
        if (!iso) return false;
        const ts = new Date(iso).getTime();
        return Number.isFinite(ts) && ts > nowMs;
      };
      const remainSuffix = (iso) => {
        if (!iso) return '';
        const rem = new Date(iso).getTime() - nowMs;
        return Number.isFinite(rem) && rem > 0 ? ` • còn ${fmtRemainMs(rem)}` : '';
      };
      const posNumOr = (val, fallback) => {
        const n = Number(val);
        return Number.isFinite(n) && n > 0 ? n : fallback;
      };
      const shiftBuffBadges = [];
      if (posNumOr(ash.boost_lt_pct, 0) > 0 || isFutureIso(ash.active_boost_until)) {
        const ltPct = posNumOr(ash.boost_lt_pct, 30);
        shiftBuffBadges.push(`<span class="me-status-tag me-st-warn">Đứng Bếp: +${ltPct}% LT/h${esc(remainSuffix(ash.active_boost_until))}</span>`);
      }
      if (posNumOr(ash.boost_visitors_pct, 0) > 0 || posNumOr(ash.boost_vip_pct, 0) > 0 || isFutureIso(ash.active_promo_until)) {
        const visPct = posNumOr(ash.boost_visitors_pct, 35);
        const vipPct = posNumOr(ash.boost_vip_pct, 10);
        shiftBuffBadges.push(`<span class="me-status-tag me-st-warn">Quảng Bá Lễ Hội: +${visPct}% Khách &amp; +${vipPct}% VIP${esc(remainSuffix(ash.active_promo_until))}</span>`);
      }
      if (Boolean(ash.guestbook_2x_active) || isFutureIso(ash.active_guestbook_2x_until)) {
        shiftBuffBadges.push(`<span class="me-status-tag me-st-ready">Tiếp Đón Khách Quý: 2x Sổ Khách Quý${esc(remainSuffix(ash.active_guestbook_2x_until))}</span>`);
      }
      if (Boolean(ash.sea_supply_active || ash.seafood_supply_active) || isFutureIso(ash.sea_supply_until)) {
        shiftBuffBadges.push(`<span class="me-status-tag me-st-ready">Hộp Tiếp Tế Tiên Ngư 24h: +25% LT &amp; +25% VIP${esc(remainSuffix(ash.sea_supply_until))}</span>`);
      }
      const shiftStatus = ash.cooldown_remaining_ms > 0
        ? `Hồi chiêu còn ${fmtRemainMs(ash.cooldown_remaining_ms)}`
        : (ash.shifts_remaining > 0 ? `Sẵn sàng (${ash.shifts_remaining}/${ash.max_shifts || 6} ca còn lại)` : 'Đã hết ca hôm nay');
      return `
        <article class="portal-card">
          <div class="portal-card-head">
            <h3>Phố Thương Mại (/quanli)</h3>
            <span class="portal-badge">${ql.vacation_mode ? 'Đang Nghỉ Phép (Đóng Băng Hao Mòn)' : 'Đang Kinh Doanh'}</span>
          </div>
          <p class="portal-muted">Điểm Thương Hội: <strong>${fmtNum(ql.merchant_score || 0)}</strong> &bull; Ví Bé: <strong>${fmtNum(ql.pet_wallet_lt || 0)} LT</strong> (Ân hạn 10p: <strong>${fmtNum(ql.grace_free_lt || 0)} LT</strong>) &bull; Quỹ Ví Pet Khóa: <strong>${fmtNum(ql.locked_pet_wallet_lt || 0)} LT</strong> &bull; Sổ Khách Quý: <strong>${gbMet}/${gbTotal}</strong>${gb.permanent_rep_bonus_pct ? ` (+${gb.permanent_rep_bonus_pct}% Rep)` : ''}</p>
          <p class="portal-muted">Ca Trực Vàng hôm nay: <strong>${ash.shifts_used || 0}/${ash.max_shifts || 6}</strong> (${esc(shiftStatus)})</p>
          ${shiftBuffBadges.length ? `<div class="own-badges-row" style="margin:6px 0 10px">${shiftBuffBadges.join('')}</div>` : ''}
          <div class="portal-grid">
            ${shops.map((sh) => {
              const supplyLine = sh.supply_active
                ? ` &bull; Tiếp tế Gói ${sh.supply_tier}`
                : sh.supply_expired
                  ? ' &bull; Hết hạn Tiếp Tế'
                  : '';
              const recentList = Array.isArray(sh.recent_visits) ? sh.recent_visits.slice(0, 3) : [];
              const recentNames = recentList.map((rv) => {
                const nm = rv.pet_name || rv.visitor_username || resolveFriendlyPetName(rv.pet_type, 'Khách');
                return rv.tip_lt ? `${nm} (+${fmtNum(rv.tip_lt)} LT)` : nm;
              }).join(', ');
              return `
              <div class="portal-step">
                <div class="portal-card-head"><strong>Ô #${sh.slot_index}: ${esc(sh.shop_name)}</strong><span class="portal-badge">${esc(sh.rank_name || '')}</span></div>
                <p class="portal-muted">Cấp E${sh.eff_level}/R${sh.rep_level}/C${sh.cap_level} &bull; Độ bền: <strong>${Math.round(sh.condition_pct ?? 100)}%</strong></p>
                <p class="portal-muted">Chờ thu: <strong>${fmtNum(sh.projected_stored_lt || 0)} LT</strong> (${sh.cap_fill_pct || 0}% / ${sh.cap_hours || 8}h)${supplyLine}</p>
                ${(sh.staff || []).length ? `<p class="portal-muted">Nhân viên: ${esc(sh.staff.map((st) => st.pet_name || resolveFriendlyPetName(st.pet_type)).join(', '))}</p>` : ''}
                ${recentList.length ? `<p class="portal-muted">Khách gần đây (${sh.recent_visits.length}): ${esc(recentNames)}</p>` : ''}
              </div>`;
            }).join('') || '<p class="portal-muted">Bạn chưa mở ô quán nào trong /quanli.</p>'}
          </div>
        </article>`;
    }
    if (t === 'fishing') {
      const fs = me.fishing || {};
      const aq = fs.aquarium || { active_slots: 0, max_slots: 6, slots: [], buffs: {} };
      const aqBuffs = aq.buffs || {};
      const traps = Array.isArray(fs.active_traps) ? fs.active_traps : [];
      const fishImgMap = new Map((STATE.fishing?.fish || []).map((f) => [f.fish_id, f.image_url]));
      const slotCells = Array.from({ length: aq.max_slots || 6 }, (_, idx) => {
        const sl = (aq.slots || []).find((x) => Number(x?.slot_index) === idx + 1) || (aq.slots || [])[idx] || null;
        const isOcc = Boolean(sl && (sl.occupied || sl.fish_id));
        const fishImg = isOcc ? (sl.image_url || fishImgMap.get(sl.fish_id) || '') : '';
        const fishLabel = isOcc ? (sl.fish_name || sl.fish_id || 'Linh Ngư') : 'Đang trống';
        return `
          <div class="aquarium-slot${isOcc ? ' is-filled' : ''}">
            ${fishImg ? `<img src="${esc(fishImg)}" alt="${esc(fishLabel)}" loading="lazy">` : ''}
            <div style="min-width:0">
              <div style="font-size:11.5px;color:var(--text-secondary)">Ô Thủy Cung #${idx + 1}</div>
              <strong style="display:block;margin:4px 0;overflow-wrap:anywhere">${esc(fishLabel)}</strong>
              <div style="font-size:12px;color:${isOcc ? '#fde68a' : 'var(--text-muted)'}">${isOcc ? '+1% EXP • +1% Luck • +1% Hải Sản' : 'Thả cá tại /cauca'}</div>
            </div>
          </div>`;
      });
      const pond = fs.pond || null;
      const pondMaxSlots = Number(pond?.max_slots || 8);
      const pondUnlocked = Number(pond?.unlocked_slots || 0);
      const pondMaxOffspring = Number(pond?.max_offspring_per_slot || 6);
      const pondSlots = Array.isArray(pond?.slots) ? pond.slots : [];
      const POND_STATUS_META = {
        locked: { label: 'Chưa mở', cls: 'me-st-muted' },
        empty: { label: 'Ô trống', cls: 'me-st-muted' },
        died: { label: 'Cá tử vong', cls: 'me-st-danger' },
        breeding: { label: 'Đang sinh sản', cls: 'me-st-ready' },
        full: { label: 'Đầy cá con (Thu!)', cls: 'me-st-ready' },
        starving: { label: 'Đang đói', cls: 'me-st-warn' },
        starving_critical: { label: 'Nguy kịch (>=48h đói)', cls: 'me-st-danger' },
      };
      const pondCells = Array.from({ length: pondMaxSlots }, (_, idx) => {
        const slotIdx = idx + 1;
        const sl = pondSlots.find((x) => Number(x?.slot_index) === slotIdx)
          || (pondSlots[idx]?.slot_index == null ? pondSlots[idx] : null)
          || {
            slot_index: slotIdx,
            unlocked: slotIdx <= pondUnlocked,
            status: slotIdx <= pondUnlocked ? 'empty' : 'locked',
          };
        const stKey = sl.status || (sl.unlocked ? (sl.fish_id ? 'breeding' : 'empty') : 'locked');
        const stMeta = POND_STATUS_META[stKey] || { label: stKey, cls: 'me-st-muted' };
        const isActiveSlot = Boolean(sl.unlocked && sl.fish_id && Number(sl.broodstock_qty || 0) > 0 && stKey !== 'died');
        const fishImg = isActiveSlot ? (fishImgMap.get(sl.fish_id) || '') : '';
        const offTotal = Number(sl.offspring_qty || 0);
        const offShimmer = Math.min(offTotal, Number(sl.shimmer_offspring_qty || 0));
        const starvedH = Number(sl.starved_hours || 0);
        const feedH = Number(sl.feed_hours_remaining || 0);
        const acclimPct = Math.round(Number(sl.acclimation_pct || 0));
        const feedLabel = sl.feed_name || (sl.feed_id ? resolveFriendlyItemName(sl.feed_id) : 'Cám hồ');
        let bodyHtml = '';
        if (stKey === 'locked') {
          bodyHtml = '<p class="portal-muted pond-slot-meta">Mở khóa tại <code>/cauca</code> &rarr; Hồ Nuôi Cá.</p>';
        } else if (stKey === 'empty') {
          bodyHtml = '<p class="portal-muted pond-slot-meta">Ô trống — thả 2 cá giống cùng loài tại <code>/cauca</code>.</p>';
        } else if (stKey === 'died') {
          const deadName = sl.last_death?.fish_name ? ` (${esc(sl.last_death.fish_name)})` : '';
          bodyHtml = `<p class="pond-slot-warn">Cá tử vong do bỏ đói quá 48h${deadName}. Vào <code>/cauca</code> để dọn ô và thả giống mới.</p>`;
        } else {
          bodyHtml = `
            <div class="pond-slot-fish">
              ${fishImg ? `<img class="pond-slot-thumb" src="${esc(fishImg)}" alt="${esc(sl.fish_name || sl.fish_id)}" loading="lazy">` : ''}
              <div class="pond-slot-fish-info">
                <strong class="pond-slot-name">${esc(sl.fish_name || sl.fish_id || 'Linh Ngư')}</strong>
                <div class="pond-slot-badges">
                  ${sl.rarity_label ? `<span class="portal-badge">${esc(sl.rarity_label)}</span>` : ''}
                  ${sl.seasonal_match ? '<span class="me-status-tag me-st-ready">Khớp Mùa +15%</span>' : ''}
                </div>
              </div>
            </div>
            <p class="portal-muted pond-slot-meta">
              Cá giống: <strong>${Number(sl.broodstock_qty || 0)}</strong> &bull;
              Cá con: <strong>${offTotal}/${pondMaxOffspring}</strong>${offShimmer > 0 ? ` (<strong class="pond-shimmer-text">${offShimmer} Ánh Kim</strong>)` : ''}
            </p>
            <p class="portal-muted pond-slot-meta">
              Thuần hóa: <strong>${acclimPct}%</strong> &bull;
              ${starvedH > 0
                ? `<span class="pond-starve-badge">Đang đói ${starvedH.toFixed(1)}h / 48h</span>`
                : `Thức ăn: <strong>${esc(feedLabel)}</strong> (${feedH.toFixed(1)}h)`}
            </p>`;
        }
        return `
          <div class="pond-slot-card is-${esc(stKey)}" data-pond-slot="${slotIdx}" data-pond-status="${esc(stKey)}">
            <div class="portal-card-head">
              <strong>Ô #${slotIdx}</strong>
              <span class="me-status-tag ${stMeta.cls}">${esc(stMeta.label)}</span>
            </div>
            ${bodyHtml}
          </div>`;
      });
      const pondTotalOffspring = Number(pond?.total_offspring || 0);
      const pondTotalShimmer = Math.min(pondTotalOffspring, Number(pond?.total_shimmer || 0));
      const pondHarvestQty = Number(pond?.harvest_bag_qty || 0);
      const pondHarvestShimmer = Math.min(pondHarvestQty, Number(pond?.harvest_bag_shimmer_qty || 0));
      return `
        <article class="portal-card">
          <div class="portal-card-head">
            <h3>Tiên Hồ Thùy Điếu (/cauca)</h3>
            <span class="portal-badge">Cần Bậc ${fs.rod_tier || 1}/6: ${esc(fs.rod_name || 'Thanh Trúc Linh Điếu')}</span>
          </div>
          <p class="portal-muted">
            Ngư Trường: <strong>${esc(fs.selected_ground_name || 'Nguyệt Ảnh Linh Trì')}</strong> &bull;
            Lượt quăng hôm nay: <strong>${fs.casts_used || 0}/${fs.max_casts || 15}</strong> &bull;
            Ngư Lung hôm nay: <strong>${fs.traps_used || 0}/${fs.max_traps || 2}</strong> &bull;
            Chợ Cá hôm nay: <strong>${fmtNum(fs.market_lt_today || 0)}/${fmtNum(fs.market_lt_cap || 1200)} LT</strong>
          </p>
          <p class="portal-muted">
            Ngư Phù: <strong>${fmtNum(fs.ngu_phu || 0)}</strong> &bull;
            Vảy Hải Vương: <strong>${fmtNum(fs.sea_boss_scales || 0)}</strong> &bull;
            Tổng cá câu được: <strong>${fmtNum(fs.total_catches || 0)}</strong> &bull;
            Hải Vương hạ gục: <strong>${fmtNum(fs.total_boss_kills || 0)}</strong> &bull;
            Kỷ lục cá nhân: <strong>${Number(fs.best_weight_kg || 0).toFixed(2)} kg</strong> &bull;
            Ngư Phổ: <strong>${fs.dex_owned || 0}/${fs.dex_total || 40} (${fs.dex_pct || 0}%)</strong>
          </p>
          ${traps.length ? `<div class="portal-tags" style="margin:8px 0">${traps.map((tr) => `<span>Ngư Lung #${tr.slot}: ${tr.ready ? 'Đã đầy cá (Thu ngay!)' : `Còn ${fmtRemainMs(tr.remaining_ms)}`}</span>`).join('')}</div>` : ''}
          <div style="margin-top:12px">
            <div class="portal-card-head" style="margin-bottom:8px">
              <strong>Bể Thủy Cung (${aq.active_slots || 0}/${aq.max_slots || 6} Ô)</strong>
              <span class="portal-badge">+${aqBuffs.exp_pct || 0}% EXP &bull; +${aqBuffs.luck_pct || 0}% Luck &bull; +${aqBuffs.seafood_shop_pct || 0}% Hải Sản &bull; 0% PvP</span>
            </div>
            <div class="aquarium-grid">${slotCells.join('')}</div>
          </div>
          <section class="me-pond-section" aria-label="Hồ Nuôi Cá Linh Ngư Trì 8 Ô">
            <div class="portal-card-head" style="margin-bottom:8px">
              <strong>Linh Ngư Trì (${pondUnlocked}/${pondMaxSlots} Ô mở &bull; ${Number(pond?.active_slots || 0)} đang nuôi)</strong>
              <span class="portal-badge">${esc(pond?.season_name || 'Chu kỳ mùa /quanli')}</span>
            </div>
            <div class="me-pond-summary">
              <div class="me-pond-kpi"><span>Cá giống / Cá con</span><strong>${fmtNum(pond?.total_broodstock || 0)} giống &bull; ${fmtNum(pondTotalOffspring)} con${pondTotalShimmer > 0 ? ` (${fmtNum(pondTotalShimmer)} Ánh Kim)` : ''}</strong></div>
              <div class="me-pond-kpi"><span>Kho thu hoạch (/exchange fish)</span><strong>${fmtNum(pondHarvestQty)} con${pondHarvestShimmer > 0 ? ` (${fmtNum(pondHarvestShimmer)} Ánh Kim)` : ''}</strong></div>
              <div class="me-pond-kpi"><span>Trần bán LT hôm nay</span><strong>${fmtNum(pond?.daily_lt_earned || 0)} / ${fmtNum(pond?.daily_lt_cap || 17800)} LT</strong></div>
              <div class="me-pond-kpi"><span>Trần đổi Ngư Phù hôm nay</span><strong>${fmtNum(pond?.daily_np_earned || 0)} / ${fmtNum(pond?.daily_np_cap || 120)} NP</strong></div>
            </div>
            <div class="pond-slots-grid">${pondCells.join('')}</div>
          </section>
          <div style="margin-top:12px">
            <a class="portal-link" href="../cauca/">Mở Cẩm Nang &amp; Ngư Phổ 40 Loài (/cauca) &rarr;</a>
          </div>
        </article>`;
    }
    if (t === 'tournament') {
      const tn = me.tournament || {};
      const ar = tn.active_run || null;
      const runsUsed = Number(tn.runs_used || 0);
      const runsMax = Number(tn.runs_max || tn.max_runs || 2);
      const bestStage = Number(tn.best_stage || 0);
      const maxStage = Number(tn.max_stage || 30);
      const activeStage = ar ? Number(ar.current_stage ?? tn.active_run_stage ?? 0) : null;
      const partyLabel = ar
        ? (Number(ar.party_size || 1) > 1 ? `Party ${ar.party_size} người` : 'Solo 1v1')
        : 'Chưa mở phiên';
      return `
        <article class="portal-card">
          <div class="portal-card-head">
            <h3>Vạn Giới Thí Luyện (/tournament — 30 Ải)</h3>
            <span class="portal-badge">Hôm nay: ${runsUsed}/${runsMax} lượt &bull; Kỷ lục: Ải ${bestStage}/${maxStage}</span>
          </div>
          <p class="portal-muted">
            Lượt tham gia hôm nay: <strong>${runsUsed}/${runsMax}</strong> (Còn <strong>${Math.max(0, runsMax - runsUsed)}</strong> lượt) &bull;
            Ải cao nhất đạt được: <strong>${bestStage}/${maxStage}</strong> &bull;
            Thẻ Reset: Ngày <strong>${Number(tn.resets_used_today || 0)}/${Number(tn.resets_max_daily || 1)}</strong> &bull; Tuần <strong>${Number(tn.weekly_resets_used || 0)}/${Number(tn.weekly_resets_max || 2)}</strong> &bull;
            Trần thưởng cứng: <strong>${fmtNum(tn.lt_cap_per_run || 15000)} LT / người / lượt</strong> &bull;
            Chế độ: <strong>100% Đội Hình Ảo Cô Lập</strong>
          </p>
          ${ar ? `
            <div class="portal-step" style="margin-top:10px;border-color:rgba(245,158,11,0.4)">
              <div class="portal-card-head">
                <strong>Phiên Đang Diễn Ra: Ải ${activeStage}/${maxStage} (${esc(partyLabel)})</strong>
                <span class="me-status-tag me-st-ready">${esc(ar.status || 'active')}</span>
              </div>
              <p class="portal-muted" style="margin:6px 0 0">
                Linh Thú ảo đã chọn: <strong>${esc(ar.picked_pet_name || ar.picked_pet_type || 'Đang chọn 1/3 Pet khởi đầu')}</strong> &bull;
                Tổng sát thương tích lũy: <strong>${fmtNum(ar.total_damage_dealt || 0)}</strong>
                ${ar.deadline_remaining_ms != null && ar.deadline_remaining_ms > 0 ? ` &bull; Hạn chọn thẻ: <strong>${esc(fmtRemainMs(ar.deadline_remaining_ms))}</strong>` : ''}
                ${ar.frozen_reward_stage != null ? ` &bull; <strong style="color:#fca5a5">Đóng băng thưởng AFK tại Ải ${ar.frozen_reward_stage}</strong>` : ''}
              </p>
            </div>
          ` : '<p class="portal-muted" style="margin-top:8px">Hiện không có phiên giải đấu nào đang dở — gõ <code>/tournament</code> trên Discord để khai mở chuyến chinh phục 30 Ải!</p>'}
          <div style="margin-top:12px">
            <a class="portal-link" href="../guides/#tournament">Mở Cẩm Nang 30 Ải &amp; 6 Chương Vạn Giới Thí Luyện (/tournament) &rarr;</a>
          </div>
        </article>`;
    }
    if (t === 'inventory') {
      const loadouts = Array.isArray(p.loadouts) ? p.loadouts : [];
      const activeSlot = Number(p.active_loadout_slot || 1);
      const curLoadout = loadouts.find((l) => Number(l.slot_index) === activeSlot) || loadouts[0] || {};
      const inv = p.inventory_summary || {};
      const invEntries = Object.entries(inv).filter(([, qty]) => Number(qty) > 0);
      const domainSummary = [curLoadout.domain_id, curLoadout.sense_id, curLoadout.realm_id]
        .filter(Boolean)
        .map(resolveFriendlyDomainName)
        .join(' • ') || 'Chưa trang bị';
      return `
        <article class="portal-card">
          <div class="portal-card-head"><h3>Túi Đồ &amp; Bộ Trang Bị 1 / 2 / 3</h3><span class="portal-badge">Đang dùng Bộ ${activeSlot}</span></div>
          <p class="portal-muted">Linh Thú xuất trận: <strong>${esc(activePet ? resolveFriendlyPetName(activePet.pet_type, activePet.pet_name) : 'Chưa chọn')}</strong>${activePet ? ` (Lv.${activePet.level}, ${activePet.star || 1} Sao, Thiện cảm Bậc ${activePet.affection_tier || 0})` : ''} &bull; Linh Quả: <strong>${fmtNum(p.farm_essence || 0)}</strong> &bull; Xích Kim Tinh Thạch (TT): <strong>${fmtNum(p.red_gold_crystals || 0)}</strong></p>
          <div class="portal-grid">
            <div class="portal-step"><strong>Vũ Khí (Bộ ${activeSlot})</strong><p>${esc(resolveFriendlyItemName(curLoadout.weapon_id))}</p></div>
            <div class="portal-step"><strong>Bảo Ngọc (Bộ ${activeSlot})</strong><p>${esc(resolveFriendlyItemName(curLoadout.gem_id))}</p></div>
            <div class="portal-step"><strong>Linh Hồn (Bộ ${activeSlot})</strong><p>${esc(resolveFriendlyItemName(curLoadout.soul_id))}</p></div>
            <div class="portal-step"><strong>Lãnh Địa / Thần Thức / Thần Cảnh</strong><p>${esc(domainSummary)}</p></div>
          </div>
          ${loadouts.length ? `<div class="portal-tags" style="margin-top:8px">${loadouts.map((ld) => {
            const parts = [ld.weapon_id, ld.gem_id, ld.soul_id].filter(Boolean).map(resolveFriendlyItemName);
            return `<span>Bộ ${ld.slot_index}: ${esc(parts.join(' / ') || 'Trống')}</span>`;
          }).join('')}</div>` : ''}
          ${invEntries.length ? `<div class="portal-tags" style="margin-top:8px">${invEntries.slice(0, 18).map(([id, qty]) => `<span>${esc(resolveFriendlyItemName(id))}: x${fmtNum(qty)}</span>`).join('')}</div>` : '<p class="portal-muted" style="margin-top:8px">Chưa ghi nhận vật phẩm tiêu hao trong túi.</p>'}
        </article>`;
    }
    if (t === 'codex') {
      const stats = me.codex?.index_stats || {};
      const rows = [
        { k: 'overall', label: 'Tổng Codex', href: '../' },
        { k: 'pets', label: 'Linh Thú', href: '../#pets' },
        { k: 'equipment', label: 'Pháp Bảo', href: '../#equipment' },
        { k: 'domains', label: 'Lãnh Địa', href: '../#domains' },
        { k: 'frames', label: 'Khung Viền', href: '../#frames' },
        { k: 'roles', label: 'Roles Quyền Năng', href: '../#roles' },
        { k: 'fish', label: 'Ngư Phổ (/cauca)', href: '../cauca/#cauca-dex-section' },
      ];
      return `
        <article class="portal-card">
          <div class="portal-card-head"><h3>% Index Codex Cá Nhân</h3><a class="portal-link" href="../">Mở Codex &amp; Lọc Sở Hữu</a></div>
          <div class="codex-index-grid">
            ${rows.map((r) => {
              const s = stats[r.k] || { owned: 0, total: 0, pct: 0 };
              return `
                <a class="codex-index-pill" style="text-decoration:none" href="${esc(r.href)}">
                  <div class="codex-index-row"><span>${esc(r.label)}</span><strong>${s.owned}/${s.total} (${s.pct}%)</strong></div>
                  <div class="codex-progress-track"><div class="codex-progress-fill" style="width:${Math.min(100, Number(s.pct || 0))}%"></div></div>
                </a>`;
            }).join('')}
          </div>
        </article>`;
    }
    const tt = me.team_tower || {};
    const dg = me.dungeon || {};
    const tn = me.tournament || {};
    const ttFloor = Number(tt.floor || 0);
    const ttMaxFloor = Number(tt.max_floor || 300);
    const ttAttUsed = Number(tt.attempts_used || 0);
    const ttAttMax = Number(tt.attempts_max || 5);
    const ttAttRem = tt.attempts_remaining != null ? Number(tt.attempts_remaining) : Math.max(0, ttAttMax - ttAttUsed);
    const dgUsed = Number(dg.runs_used || 0);
    const dgMax = Number(dg.runs_max || 2);
    const dgRem = dg.runs_remaining != null ? Number(dg.runs_remaining) : Math.max(0, dgMax - dgUsed);
    const tnUsed = Number(tn.runs_used || 0);
    const tnMax = Number(tn.runs_max || tn.max_runs || 2);
    const tnRem = tn.runs_remaining != null ? Number(tn.runs_remaining) : Math.max(0, tnMax - tnUsed);
    const resetProgressCard = `
      <article class="portal-card me-reset-progress-card">
        <div class="portal-card-head">
          <h3>Tháp Đội 3v3 &amp; Lượt Reset Hôm Nay</h3>
          <span class="portal-badge">3 Chế Độ &bull; 3 Thẻ Reset</span>
        </div>
        <div class="me-progress-grid">
          <div class="portal-step me-progress-tile">
            <div class="portal-card-head">
              <strong>Tam Thú Thần Tháp 3v3</strong>
              <span class="portal-badge">Tầng ${ttFloor}/${ttMaxFloor}</span>
            </div>
            <p class="portal-muted">Lượt hôm nay: <strong>${ttAttUsed}/${ttAttMax}</strong> (còn ${ttAttRem}) &bull; Đội hình: <strong>${Number(tt.lineup_pet_count || 0)}/3</strong> Pet</p>
            <p class="portal-muted">Thẻ Tẩy Tủy Tam Thú: <strong>${Number(tt.resets_used_today || 0)}/${Number(tt.resets_max_daily || 1)}</strong>/ngày &bull; Phá đảo: <strong>${fmtNum(tt.total_clears || 0)}</strong> lần</p>
          </div>
          <div class="portal-step me-progress-tile">
            <div class="portal-card-head">
              <strong>Bí Cảnh 12 Tầng (/dungeon)</strong>
              <span class="portal-badge">${dgUsed}/${dgMax} lượt</span>
            </div>
            <p class="portal-muted">Lượt còn lại hôm nay: <strong>${dgRem}</strong>${Number(dg.bonus_runs_today || 0) > 0 ? ` (+${Number(dg.bonus_runs_today)} thưởng)` : ''}</p>
            <p class="portal-muted">Thẻ Khai Mở Bí Cảnh: <strong>${Number(dg.resets_used_today || 0)}/${Number(dg.resets_max_daily || 1)}</strong>/ngày</p>
          </div>
          <div class="portal-step me-progress-tile">
            <div class="portal-card-head">
              <strong>Vạn Giới Thí Luyện (/tournament)</strong>
              <span class="portal-badge">Ải ${Number(tn.best_stage || 0)}/${Number(tn.max_stage || 30)}</span>
            </div>
            <p class="portal-muted">Lượt hôm nay: <strong>${tnUsed}/${tnMax}</strong> (còn ${tnRem})</p>
            <p class="portal-muted">Thẻ Chiêu Chiến: Ngày <strong>${Number(tn.resets_used_today || 0)}/${Number(tn.resets_max_daily || 1)}</strong> &bull; Tuần <strong>${Number(tn.weekly_resets_used || 0)}/${Number(tn.weekly_resets_max || 2)}</strong></p>
          </div>
        </div>
      </article>`;
    const advisor = me.tower_advisor || {};
    const archetypes = advisor.all_archetypes || advisor.archetypes || [];
    const nfp = advisor.next_floor_preview || null;
    const nfr = advisor.next_floor_recommended || null;
    const bindGuillemets = (txt) => String(txt || '')
      .replace(/«\s+/g, '«\u00A0')
      .replace(/\s+»/g, '\u00A0»')
      .replace(/\s+\[/g, '\u00A0[');
    const fmtPetRec = (x) => bindGuillemets(typeof x === 'string' ? x : (x?.pet_name || x?.pet_type || '--'));
    const fmtItemRec = (x) => bindGuillemets(typeof x === 'string' ? x : (x ? `${x.item_name || x.item_id}${x.enchant_grade ? ` [${x.enchant_grade}]` : ''}` : '--'));
    const fmtDomRec = (x) => bindGuillemets(typeof x === 'string' ? x : (x?.name || x?.entity_id || '--'));
    const fmtSenseRealmRec = (rec) => {
      const parts = [fmtDomRec(rec?.sense), fmtDomRec(rec?.realm)].filter((v) => v && v !== '--');
      return parts.length ? parts.join(' / ') : '--';
    };
    const renderRecCells = (rec, isHero = false) => `
      <div class="me-rec-grid${isHero ? ' me-rec-grid--hero' : ''}">
        <div class="me-rec-cell"><span>${isHero ? 'Linh Thú Gợi Ý' : 'Linh Thú'}</span><strong>${esc(fmtPetRec(rec.pet))}</strong></div>
        <div class="me-rec-cell"><span>${isHero ? 'Vũ Khí Gợi Ý' : 'Vũ Khí'}</span><strong>${esc(fmtItemRec(rec.weapon))}</strong></div>
        <div class="me-rec-cell"><span>${isHero ? 'Bảo Ngọc Gợi Ý' : 'Bảo Ngọc'}</span><strong>${esc(fmtItemRec(rec.gem))}</strong></div>
        <div class="me-rec-cell"><span>${isHero ? 'Linh Hồn Gợi Ý' : 'Linh Hồn'}</span><strong>${esc(fmtItemRec(rec.soul))}</strong></div>
        <div class="me-rec-cell"><span>${isHero ? 'Lãnh Địa Gợi Ý' : 'Lãnh Địa'}</span><strong>${esc(fmtDomRec(rec.domain))}</strong></div>
        <div class="me-rec-cell"><span>Thần Thức / Cảnh</span><strong>${esc(fmtSenseRealmRec(rec))}</strong></div>
      </div>`;
    const nextFloorBlock = nfp
      ? `
        <div class="portal-step me-next-floor-card">
          <div class="portal-card-head">
            <strong>Soi Thủ Tháp Kế Tiếp: Tầng ${esc(String(nfp.floor))} ${nfp.band_label || nfp.band_short_label ? `[${esc(nfp.band_label || nfp.band_short_label)}]` : ''}</strong>
            <div class="me-advisor-badges">
              <span class="portal-badge">${esc(nfp.archetype_name || 'Boss Cố Định')}${nfp.target_power_fmt ? ` &bull; ~${esc(nfp.target_power_fmt)} Lực` : ''}</span>
              ${nfr?.readiness_label ? `<span class="me-status-tag ${nfr.readiness_label.startsWith('Áp đảo') || nfr.readiness_label.startsWith('Khả thi') ? 'me-st-ready' : 'me-st-warn'}">${esc(nfr.readiness_label)}</span>` : ''}
            </div>
          </div>
          ${nfp.threat ? `<p class="me-threat-line">${esc(nfp.threat)}</p>` : ''}
          <p class="portal-muted me-boss-meta-line">
            <span>Thủ tháp: <strong class="me-hl-rose">${esc(bindGuillemets(nfp.pet_name || '--'))}</strong>${nfp.element ? ` (Hệ ${esc(nfp.element)})` : ''}</span>
            ${nfp.weapon_name ? `<span class="me-meta-sep">&bull;</span><span>Vũ khí: <strong class="me-hl-gold">${esc(bindGuillemets(nfp.weapon_name))}</strong></span>` : ''}
            ${nfp.domain_name ? `<span class="me-meta-sep">&bull;</span><span>Vực: <strong class="me-hl-cyan">${esc(bindGuillemets(nfp.domain_name))}</strong></span>` : ''}
          </p>
          ${nfp.counter_tip ? `<p class="me-tactic-line">Mẹo khắc chế: ${esc(nfp.counter_tip)}</p>` : ''}
          ${nfr ? `
            ${(nfr.set_bonus_label || nfr.element_matchup_label) ? `
              <div class="me-synergy-row">
                ${nfr.set_bonus_label ? `<span class="me-synergy-pill">Đội hình đề xuất: ${esc(nfr.set_bonus_label)}</span>` : ''}
                ${nfr.element_matchup_label ? `<span class="me-synergy-pill is-matchup">${esc(nfr.element_matchup_label)}</span>` : ''}
                ${nfr.has_busy_fallback ? '<span class="me-synergy-pill is-warn">Lưu ý: 1 món đang bận /explorer</span>' : ''}
              </div>
            ` : ''}
            ${renderRecCells(nfr, true)}
          ` : ''}
        </div>
      `
      : '';
    return `
      <div class="portal-stack">
        ${resetProgressCard}
        <article class="portal-card">
          <div class="portal-card-head"><h3>Cố Vấn Tháp Thí Luyện (${esc(advisor.floor_range || 'F501-F1000')})</h3><span class="portal-badge">${archetypes.length} Hệ Boss / Archetype</span></div>
          ${nextFloorBlock}
          <div class="me-archetypes-grid">
            ${archetypes.map((ar) => {
              const rec = ar.recommended || {};
              const setPill = rec.set_bonus_pct > 0
                ? `<span class="me-status-tag me-st-ready">Set +${Number(rec.set_bonus_pct)}%</span>`
                : '<span class="portal-badge">Tối Ưu Lực</span>';
              return `
                <div class="portal-step me-arch-card">
                  <div class="portal-card-head">
                    <strong>${esc(ar.name)}</strong>
                    ${setPill}
                  </div>
                  <p class="me-threat-line">${esc(ar.threat || 'Chiến Thuật')}</p>
                  <p class="portal-muted me-counter-line">Khắc chế: <strong class="me-hl-jade">${esc((ar.counter_elements || []).join(', '))}</strong>${(ar.avoid_elements || []).length ? ` <span class="me-meta-sep">&bull;</span> Tránh: <strong class="me-hl-rose">${esc(ar.avoid_elements.join(', '))}</strong>` : ''}</p>
                  <p class="me-tactic-line">${esc(ar.tactic_note || '')}</p>
                  ${renderRecCells(rec, false)}
                </div>`;
            }).join('')}
          </div>
        </article>
      </div>`;
  };

  const displayName = dc.global_name || dc.display_name || dc.username || p.username || 'Tu Sĩ';
  const brandNewBanner = p.exists === false
    ? '<div class="me-empty-notice">Tài khoản Discord của bạn chưa khởi tạo hồ sơ Tu Sĩ trên SuMi Family — hãy nhắn tin, vào kênh Voice hoặc gõ <code>/profile</code> trong server Discord để tạo nhân vật Lv.1!</div>'
    : '';
  const tnTop = me.tournament || {};
  const ttTop = me.team_tower || null;
  const ttSummaryBit = ttTop ? ` &bull; Tam Thú 3v3: Tầng ${fmtNum(ttTop.floor || 0)}/${fmtNum(ttTop.max_floor || 300)}` : '';
  const tnSummaryBit = ` &bull; Giải Đấu: ${Number(tnTop.runs_used || 0)}/${Number(tnTop.runs_max || 2)} lượt (Đỉnh ${Number(tnTop.best_stage || 0)}/${Number(tnTop.max_stage || 30)}${tnTop.active_run ? `, Đang Ải ${Number(tnTop.active_run.current_stage ?? tnTop.active_run_stage ?? 0)}/30` : ''})`;
  const activePetName = activePet ? resolveFriendlyPetName(activePet.pet_type, activePet.pet_name) : '';
  const activePetHnIcon = activePet?.is_hon_nguyen ? (activePet.hon_nguyen_icon_url || '') : '';
  const activePetBadgeHtml = activePet
    ? `<div class="me-active-pet-chip ${activePet.is_hon_nguyen ? 'is-hn' : ''}">
        ${activePetHnIcon
          ? `<button type="button" class="hn-portrait-crest-btn is-sm" data-zoom-url="${esc(activePetHnIcon)}" data-zoom-title="Huy Hiệu Chân Dung Hồn Nguyên — ${esc(activePetName)}" aria-label="Phóng to Huy Hiệu Hồn Nguyên ${esc(activePetName)}"><img src="${esc(activePetHnIcon)}" alt="${esc(activePetName)}" width="40" height="40"></button>`
          : ''}
        <div class="me-active-pet-meta">
          <span>Linh Thú Xuất Trận${activePet.is_hon_nguyen ? ' &bull; Hồn Nguyên' : activePet.is_evolved ? ' &bull; Chân Thần' : ''}</span>
          <strong>${esc(activePetName)} <small>Lv.${activePet.level || 1} &bull; ${activePet.star || 1} Sao</small></strong>
        </div>
      </div>`
    : '';
  root.innerHTML = `
    <section class="me-profile-card">
      <div class="me-profile-id">
        <img class="me-avatar-lg" src="${esc(getDiscordAvatarUrl(dc))}" alt="${esc(displayName)}">
        <div>
          <span class="me-readonly-badge">Chỉ Đọc &bull; Đồng Bộ Discord</span>
          <h2 style="margin:6px 0 2px;font-family:var(--font-display)">${esc(displayName)}</h2>
          <p class="portal-muted">Bộ ${p.active_loadout_slot || 1} &bull; Tháp Đơn: Tầng ${fmtNum(p.tower_floor || 0)}${ttSummaryBit} &bull; Lực Chiến: ${fmtNum(p.power_score || 0)}${tnSummaryBit}</p>
          ${activePetBadgeHtml}
        </div>
      </div>
      <div class="me-profile-stats">
        <div class="me-stat-box"><span>Cấp Độ &amp; EXP</span><strong>Lv.${p.level || 1} (${fmtNum(p.exp || 0)})</strong></div>
        <div class="me-stat-box"><span>Linh Thạch</span><strong>${fmtNum(p.linh_thach || 0)} LT</strong></div>
        <div class="me-stat-box"><span>Điểm Codex</span><strong>${me.codex?.index_stats?.overall?.pct || 0}%</strong></div>
      </div>
    </section>

    ${brandNewBanner}
    ${alerts.length ? `<section class="me-alerts-row">${alerts.map((al) => `<div class="me-alert-pill sev-${esc(al.level || al.severity || 'warn')}"><strong>${esc(al.title || al.system || 'Nhắc nhở')}:</strong> ${esc(al.detail || al.message || '')}</div>`).join('')}</section>` : ''}

    <div class="me-tab-bar" role="tablist" aria-label="Bảng điều khiển Tiên Phủ">
      ${tabs.map((tb) => `<button type="button" role="tab" aria-selected="${STATE.meTab === tb.key ? 'true' : 'false'}" class="me-tab-btn ${STATE.meTab === tb.key ? 'active' : ''}" data-me-tab="${esc(tb.key)}">${esc(tb.label)}</button>`).join('')}
    </div>

    <div id="me-tab-panel" role="tabpanel">${renderTabBody()}</div>
  `;

  root.querySelectorAll('[data-zoom-url]').forEach((btn) => {
    btn.onclick = () => openZoom(btn.dataset.zoomUrl, btn.dataset.zoomTitle);
  });
  if (!STATE._meZoomBound) {
    STATE._meZoomBound = true;
    document.getElementById('zoom-close')?.addEventListener('click', closeZoom);
    document.getElementById('hd-zoom-modal')?.addEventListener('click', (ev) => {
      if (ev.target.id === 'hd-zoom-modal') closeZoom();
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') closeZoom();
    });
  }

  root.querySelectorAll('[data-me-tab]').forEach((btn) => {
    btn.onclick = () => {
      STATE.meTab = btn.dataset.meTab;
      root.querySelectorAll('[data-me-tab]').forEach((b) => {
        const isActive = b.dataset.meTab === STATE.meTab;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
      const panelEl = document.getElementById('me-tab-panel');
      if (panelEl) panelEl.innerHTML = renderTabBody();
    };
  });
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
  if (['pets', 'equipment', 'phaptuong', 'domains', 'compare', 'roles', 'frames'].includes(h)) {
    setTab(h, false);
  } else {
    setTab('pets', false);
  }
}

function focusActiveSearchInput() {
  const page = document.body?.dataset?.portalPage || '';
  if (page === 'me') {
    location.href = '../guides/#focus-search';
    return;
  }
  const inputId = page === 'guides'
    ? 'guides-smart-search'
    : page === 'commands'
      ? 'commands-search'
      : page === 'glossary'
        ? 'glossary-search'
        : page === 'quanli'
          ? 'ql-taste-q'
          : page === 'cauca'
            ? 'fish-q'
            : STATE.tab === 'equipment'
              ? 'eq-q'
              : STATE.tab === 'phaptuong'
                ? 'pt-q'
                : STATE.tab === 'domains'
                  ? 'dom-q'
                : STATE.tab === 'compare'
                  ? 'cmpA-search'
                  : STATE.tab === 'roles'
                    ? 'roles-q'
                    : STATE.tab === 'frames'
                      ? 'frames-q'
                      : 'pet-q';
  const el = document.getElementById(inputId);
  if (el) {
    el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    el.focus();
    el.select?.();
  }
}

function wireGlobalQuickSearch() {
  if (STATE._globalSearchWired) return;
  STATE._globalSearchWired = true;
  document.getElementById('quick-search-btn')?.addEventListener('click', focusActiveSearchInput);
  document.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && String(ev.key || '').toLowerCase() === 'k') {
      ev.preventDefault();
      focusActiveSearchInput();
    }
  });
}

async function ensureMetaV30() {
  if (STATE.metaV30) return STATE.metaV30;
  STATE.metaV30 = await fetchJsonOnce('meta_v30', 'meta_v30.json');
  return STATE.metaV30;
}

function fmtCompactStat(n) {
  const v = Number(n || 0);
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(3)}M`;
  if (v >= 10_000) return `${(v / 1_000).toFixed(1)}k`;
  return fmtNum(v);
}

function renderMetaEcpBar(ecp, maxEcp) {
  const pct = Math.max(8, Math.min(100, Math.round((Number(ecp || 0) / Math.max(1, Number(maxEcp || 205000))) * 100)));
  return `<div class="meta-ecp-bar" aria-hidden="true"><span style="width:${pct}%"></span></div>`;
}

function renderMetaFactionIconSvg(factionKey) {
  switch (factionKey) {
    case 'angel':
      return '<svg class="meta-fac-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.2 4.5L19 9l-3.6 3.2L16.5 17 12 14.6 7.5 17l1.1-4.8L5 9l4.8-1.5L12 3z"/></svg>';
    case 'vampire':
      return '<svg class="meta-fac-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c-2.8 4.4-6 7.7-6 11.4a6 6 0 0 0 12 0C18 10.7 14.8 7.4 12 3z"/></svg>';
    case 'kemo':
      return '<svg class="meta-fac-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 11L7 4l4 4h2l4-4 2 7-2 7-5 3-5-3-2-7z"/></svg>';
    case 'elf':
      return '<svg class="meta-fac-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 4C11 4 5 10 5 18c0 .7.1 1.3.2 2 8 0 14-6 14-14 0-.7-.1-1.3-.2-2zM9 15l6-6"/></svg>';
    default:
      return '<svg class="meta-fac-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="8.5" r="2"/><circle cx="16" cy="8.5" r="2"/><circle cx="5.5" cy="13.5" r="1.8"/><circle cx="18.5" cy="13.5" r="1.8"/><path d="M12 11.5c-2.5 0-4.5 2-4.5 4.2 0 1.6 1.2 2.8 2.8 2.8h3.4c1.6 0 2.8-1.2 2.8-2.8 0-2.2-2-4.2-4.5-4.2z"/></svg>';
  }
}

function renderMetaFactionChip(factionKey, label) {
  return `<span class="meta-faction-chip is-${esc(factionKey)}">${renderMetaFactionIconSvg(factionKey)}<span>${esc(label)}</span></span>`;
}

function renderMetaSplashThumbHtml(r, sizeCls = '') {
  const splashSrc = r.splash_url || r.image_url || r.hn_icon_url || '';
  const displayName = r.display_name || r.hon_nguyen_name || r.pet_name || '';
  const isHn = r.form_key === 'hn' || Boolean(r.medallion_url);
  const crestHtml = isHn && r.medallion_url
    ? `<img class="meta-hn-crest" src="${esc(r.medallion_url)}" alt="" loading="lazy" decoding="async" aria-hidden="true">`
    : '';
  return `
    <button type="button" class="meta-splash-thumb ${sizeCls} ${isHn ? 'is-hn' : (r.form_key === 'evo' ? 'is-evo' : 'is-base')}" data-zoom-url="${esc(splashSrc)}" data-zoom-title="${esc(displayName)}" aria-label="Phóng to ảnh Splash ${esc(displayName)}">
      <img class="meta-splash-img" src="${esc(splashSrc)}" alt="${esc(displayName)}" loading="lazy" decoding="async">
      ${crestHtml}
    </button>`;
}

function renderMetaRelicIconsHtml(relicIcons = []) {
  if (!Array.isArray(relicIcons) || !relicIcons.length) return '';
  return `<div class="meta-relic-strip" aria-label="Bộ 3 Trấn Bảo / Huyết Vực">${relicIcons.map((ic) => {
    const canOpen = Boolean(ic.id && ic.kind);
    const openAttrs = canOpen
      ? `data-open-kind="${esc(ic.kind)}" data-open-id="${esc(ic.id)}" data-open-form="${esc(ic.form || 's3')}"`
      : '';
    return canOpen
      ? `<button type="button" class="meta-relic-ic-box is-clickable" ${openAttrs} title="Xem chi tiết ${esc(ic.name || '')}" aria-label="Xem chi tiết ${esc(ic.name || '')}">
          <img src="${esc(ic.icon_url || '')}" alt="${esc(ic.name || '')}" loading="lazy" decoding="async">
        </button>`
      : `<span class="meta-relic-ic-box" title="${esc(ic.name || '')}">
          <img src="${esc(ic.icon_url || '')}" alt="${esc(ic.name || '')}" loading="lazy" decoding="async">
        </span>`;
  }).join('')}</div>`;
}

function renderMetaKingRelicsHtml(relicIcons = []) {
  if (!Array.isArray(relicIcons) || !relicIcons.length) return '';
  return `
    <div class="meta-king-relics" aria-label="Bộ 3 Chuyên Vũ Cứu Cực">
      <div class="meta-king-relics-head">
        <span>Bộ 3 Chuyên Vũ Cứu Cực</span>
        <small>Bấm để xem chi tiết</small>
      </div>
      <div class="meta-king-relics-grid">
        ${relicIcons.map((ic) => {
          const canOpen = Boolean(ic.id && ic.kind);
          const openAttrs = canOpen
            ? `data-open-kind="${esc(ic.kind)}" data-open-id="${esc(ic.id)}" data-open-form="${esc(ic.form || 's3')}"`
            : '';
          return `
            <button type="button" class="meta-king-relic-card" ${openAttrs} title="${esc(ic.name || '')}">
              <span class="meta-king-relic-thumb">
                <img src="${esc(ic.icon_url || '')}" alt="${esc(ic.name || '')}" loading="lazy" decoding="async">
              </span>
              <span class="meta-king-relic-slot">${esc(ic.slot_label || 'Cứu Cực')}</span>
              <strong class="meta-king-relic-name">${esc(ic.name || '')}</strong>
            </button>`;
        }).join('')}
      </div>
    </div>`;
}

function getMetaActiveTierlistRows(data, formKey) {
  const hnList = data.tierlists?.hon_nguyen || data.top20 || [];
  if (formKey === 'hon_nguyen') return hnList;
  const evoList = data.tierlists?.chan_than || [];
  if (formKey === 'chan_than') return evoList;
  const baseList = data.tierlists?.base || [];
  if (formKey === 'base') return baseList;

  // 'all_peak': full 293 public pets, each at its highest available form with matching splash & icons
  const seen = new Set();
  const combined = [];
  for (const r of hnList) {
    seen.add(r.pet_type);
    combined.push({ ...r, rank: combined.length + 1 });
  }
  for (const r of evoList) {
    if (seen.has(r.pet_type)) continue;
    seen.add(r.pet_type);
    combined.push({ ...r, rank: combined.length + 1 });
  }
  for (const r of baseList) {
    if (seen.has(r.pet_type)) continue;
    seen.add(r.pet_type);
    combined.push({ ...r, rank: combined.length + 1 });
  }
  return combined;
}

function syncMetaFormIcons() {
  document.querySelectorAll('#meta-form-pills [data-tier-ic]').forEach((slot) => {
    const tKey = slot.dataset.tierIc || 'hon_nguyen';
    const url = STATE.icons?.tiers?.[tKey] || STATE.icons?.tiers?.mythic || '';
    if (url) {
      slot.innerHTML = `<img src="${esc(url)}" alt="" loading="lazy" decoding="async">`;
    }
  });
}

function syncMetaFactionPillCounts(allFormRows) {
  const counts = { '': allFormRows.length, angel: 0, vampire: 0, kemo: 0, elf: 0, beast: 0 };
  for (const r of allFormRows) {
    if (counts[r.faction] !== undefined) counts[r.faction] += 1;
  }
  const labels = {
    '': 'Tất cả',
    angel: 'Angel',
    vampire: 'Vampire',
    kemo: 'Thú Nhân',
    elf: 'Elf',
    beast: 'Linh Thú',
  };
  document.querySelectorAll('#meta-faction-pills .kind-pill').forEach((btn) => {
    const k = btn.dataset.metaFaction || '';
    const n = counts[k] || 0;
    const svg = k ? renderMetaFactionIconSvg(k) : '';
    btn.innerHTML = `${svg}<span>${esc(labels[k] || k)} (${n})</span>`;
    btn.classList.toggle('hidden', Boolean(k && n === 0));
  });
}

function getMetaTierDividers(formKey, allFormRows) {
  if (formKey === 'hon_nguyen') {
    return {
      1: { key: 'apex_sovereign', title: 'TOP 1', sub: 'Sơ Nguyên Thiên Sứ • Đỉnh cao bảng xếp hạng Ver 3.0' },
      2: { key: 'top5_quartet', title: 'TOP 2 – 5', sub: 'Tứ Tộc thế hệ mới Ver 3.0' },
      6: { key: 'top12_apex', title: 'TOP 6 – 12', sub: 'Nhóm dẫn đầu Tứ Tộc' },
      13: { key: 'top20_elite', title: 'TOP 13 – 20', sub: 'Tinh anh Top 20 đối xứng 4 tộc' },
      21: { key: 'tier_s', title: 'TOP 21 – 42', sub: 'Hồn Nguyên chủ lực xếp theo ECP v3.0' },
      43: { key: 'tier_a', title: `TOP 43 – ${allFormRows.length}`, sub: 'Hồn Nguyên tiêu chuẩn' },
    };
  }
  if (formKey === 'chan_than') {
    return {
      1: { key: 'apex_sovereign', title: 'TOP 1 – 15', sub: 'Chân Thần đỉnh phong (Lv.100 10 sao)' },
      16: { key: 'top12_apex', title: 'TOP 16 – 45', sub: 'Chân Thần chủ lực' },
      46: { key: 'tier_s', title: 'TOP 46 – 95', sub: 'Chân Thần tiêu chuẩn' },
      96: { key: 'tier_a', title: `TOP 96 – ${allFormRows.length}`, sub: 'Chân Thần cơ bản' },
    };
  }
  if (formKey === 'base') {
    return {
      1: { key: 'apex_sovereign', title: 'TOP 1 – 20', sub: 'Bản Gốc Độc Nhất đỉnh phong' },
      21: { key: 'top5_quartet', title: 'TOP 21 – 60', sub: 'Tối Thượng & Thần Thoại Độc Nhất' },
      61: { key: 'top12_apex', title: 'TOP 61 – 130', sub: 'Thần Thoại & Sử Thi cao' },
      131: { key: 'tier_s', title: 'TOP 131 – 210', sub: 'Sử Thi & Hiếm' },
      211: { key: 'tier_a', title: `TOP 211 – ${allFormRows.length}`, sub: 'Phàm Phẩm & Khởi Điểm' },
    };
  }
  // all_peak
  const firstEvoIdx = allFormRows.findIndex((r) => r.form_key === 'evo');
  const firstBaseIdx = allFormRows.findIndex((r) => r.form_key === 'base');
  const map = {
    1: { key: 'apex_sovereign', title: 'TOP 1', sub: 'Hồn Nguyên dẫn đầu toàn bảng' },
    2: { key: 'top5_quartet', title: 'TOP 2 – 5', sub: 'Tứ Tộc mới Ver 3.0' },
    6: { key: 'top12_apex', title: 'TOP 6 – 12', sub: 'Nhóm đỉnh phong Tứ Tộc' },
    13: { key: 'top20_elite', title: 'TOP 13 – 20', sub: 'Tinh anh Top 20' },
    21: { key: 'tier_s', title: 'TOP 21 – 73', sub: 'Hồn Nguyên còn lại' },
  };
  if (firstEvoIdx > 0) {
    map[firstEvoIdx + 1] = {
      key: 'tier_a',
      title: `CHÂN THẦN (#${firstEvoIdx + 1} – #${firstBaseIdx > 0 ? firstBaseIdx : allFormRows.length})`,
      sub: 'Linh Thú đỉnh cảnh giới Chân Thần',
    };
  }
  if (firstBaseIdx > 0) {
    map[firstBaseIdx + 1] = {
      key: 'tier_b',
      title: `BẢN GỐC (#${firstBaseIdx + 1} – #${allFormRows.length})`,
      sub: 'Linh Thú cảnh giới Bản Gốc',
    };
  }
  return map;
}

function renderMetaV30Top20List() {
  const data = STATE.metaV30;
  const root = document.getElementById('meta-top20-root');
  const summaryEl = document.getElementById('meta-top20-summary');
  const noteEl = document.getElementById('meta-tierlist-note');
  if (!data || !root) return;

  const f = STATE.metaFilters;
  const formKey = f.form || 'hon_nguyen';
  const allFormRows = getMetaActiveTierlistRows(data, formKey);
  syncMetaFactionPillCounts(allFormRows);

  const formNotes = {
    hon_nguyen: `Đang hiển thị toàn bộ ${allFormRows.length} Linh Thú Hồn Nguyên công khai kèm ảnh Splash Hồn Nguyên, huy hiệu tròn, 3 Trấn Bảo / Huyết Vực và điểm ECP v3.0.`,
    chan_than: `Đang hiển thị toàn bộ ${allFormRows.length} Linh Thú Chân Thần công khai kèm ảnh Splash Chân Thần, Tuyệt Kỹ và điểm ECP v3.0 (Lv.100 10 sao).`,
    base: `Đang hiển thị toàn bộ ${allFormRows.length} Linh Thú Bản Gốc công khai kèm ảnh Splash Bản Gốc, Phẩm Chất và điểm ECP v3.0 (Lv.100 10 sao).`,
    all_peak: `Đang xếp toàn bộ ${allFormRows.length} Linh Thú công khai ở cảnh giới đỉnh cao nhất của từng bé (Hồn Nguyên -> Chân Thần -> Bản Gốc) với ảnh Splash tương ứng.`,
  };
  if (noteEl) noteEl.textContent = formNotes[formKey] || formNotes.hon_nguyen;

  const qNorm = normText(f.q || '');
  const qTokens = qNorm ? qNorm.split(' ').filter(Boolean) : [];

  let rows = allFormRows.filter((r) => {
    if (f.faction && r.faction !== f.faction) return false;
    if (f.element && r.element !== f.element) return false;
    if (f.onlyNew && !r.is_new_v30) return false;
    if (qTokens.length) {
      const hay = normText(`${r.pet_name} ${r.display_name || ''} ${r.hon_nguyen_name || ''} ${r.pet_type} ${r.element} ${r.faction_label} ${r.faction_name_vi || ''} ${r.hax_skill || ''} ${r.genesis_name || ''} ${r.set_kind || ''} ${r.rarity_label || ''}`);
      if (!qTokens.every((t) => hay.includes(t))) return false;
    }
    return true;
  });

  if (f.sort === 'ecp') {
    rows = [...rows].sort((a, b) => (b.ecp - a.ecp) || (a.rank - b.rank));
  } else if (f.sort === 'atk' || f.sort === 'def' || f.sort === 'spd' || f.sort === 'hp') {
    const statKey = f.sort;
    rows = [...rows].sort((a, b) => (Number(b.stats_lv100?.[statKey] || 0) - Number(a.stats_lv100?.[statKey] || 0)) || (a.rank - b.rank));
  } else {
    rows = [...rows].sort((a, b) => a.rank - b.rank);
  }

  const formNames = {
    hon_nguyen: 'Hồn Nguyên',
    chan_than: 'Chân Thần',
    base: 'Bản Gốc',
    all_peak: 'Toàn Bộ Đỉnh Cao',
  };
  const sortLabels = {
    rank: 'theo Hạng Tier List',
    ecp: 'theo điểm ECP cao -> thấp',
    atk: 'theo ATK cao -> thấp',
    def: 'theo DEF cao -> thấp',
    spd: 'theo SPD cao -> thấp',
    hp: 'theo HP cao -> thấp',
  };
  if (summaryEl) {
    summaryEl.textContent = `Hiển thị đầy đủ ${rows.length} / ${allFormRows.length} Linh Thú [${formNames[formKey] || 'Hồn Nguyên'}] (${sortLabels[f.sort] || sortLabels.rank}).`;
  }

  if (!rows.length) {
    root.innerHTML = `
      <div class="meta-empty-state">
        <p>Không tìm thấy Linh Thú phù hợp với bộ lọc hiện tại trong Tier List ${esc(formNames[formKey] || '')}.</p>
        <button type="button" class="btn-ghost btn-sm" id="meta-reset-filters-btn">Đặt lại bộ lọc</button>
      </div>`;
    document.getElementById('meta-reset-filters-btn')?.addEventListener('click', () => {
      STATE.metaFilters.faction = '';
      STATE.metaFilters.element = '';
      STATE.metaFilters.onlyNew = false;
      STATE.metaFilters.q = '';
      const qInp = document.getElementById('meta-search-input');
      const newChk = document.getElementById('meta-only-new');
      const elSel = document.getElementById('meta-element-filter');
      if (qInp) qInp.value = '';
      if (newChk) newChk.checked = false;
      if (elSel) elSel.value = '';
      document.querySelectorAll('#meta-faction-pills .kind-pill').forEach((b) => {
        const isAll = !b.dataset.metaFaction;
        b.classList.toggle('active', isAll);
        b.setAttribute('aria-pressed', isAll ? 'true' : 'false');
      });
      renderMetaV30Top20List();
    });
    return;
  }

  STATE.metaRenderedRows = rows;
  const maxEcp = Number(data.max_ecp_by_form?.[formKey] || data.max_public_ecp || 205000);
  const showDividers = f.sort === 'rank' && !f.faction && !f.element && !f.onlyNew && !qTokens.length;
  const dividerLabels = getMetaTierDividers(formKey, allFormRows);

  const tableRowsHtml = rows.map((r) => {
    const divInfo = showDividers ? dividerLabels[r.rank] : null;
    const dividerRow = divInfo
      ? `<tr class="meta-tier-divider meta-tier-${divInfo.key}"><td colspan="6"><div class="meta-tier-divider-inner"><span class="meta-tier-band-pill num-mono">${esc(divInfo.title)}</span><span class="meta-tier-band-line" aria-hidden="true"></span><span class="meta-tier-band-sub">${esc(divInfo.sub)}</span></div></td></tr>`
      : '';
    const displayTitle = r.display_name || r.hon_nguyen_name || r.pet_name;
    const subTitle = displayTitle !== r.pet_name ? r.pet_name : '';
    const genBadge = r.is_new_v30
      ? `<span class="meta-gen-pill is-new">${esc(r.gen_label)}</span>`
      : (r.form_key === 'hn' ? `<span class="meta-gen-pill is-g1">${esc(r.gen_label)}</span>` : '');
    const tierPillHtml = renderTierPill(r.tier_icon_key || 'hon_nguyen', r.rarity_label || 'Hồn Nguyên');
    const rankCls = r.rank === 1 ? 'is-r1' : (r.rank <= 5 ? 'is-r5' : (r.rank <= 20 ? 'is-r20' : 'is-std'));
    const openForm = r.form_key || 'hn';
    const codexHref = `#pet=${encodeURIComponent(r.pet_type)}&amp;form=${encodeURIComponent(openForm)}`;
    const relicStrip = renderMetaRelicIconsHtml(r.relic_icons);

    return `${dividerRow}
      <tr class="meta-row meta-row-${esc(r.faction)} ${r.rank === 1 ? 'is-king-row' : ''}">
        <td class="meta-col-rank">
          <span class="meta-rank-badge ${rankCls} num-mono">#${r.rank}</span>
        </td>
        <td class="meta-col-pet">
          <div class="meta-pet-cell">
            ${renderMetaSplashThumbHtml(r)}
            <div class="meta-pet-info">
              <a class="meta-pet-hn-link" href="${codexHref}" data-open-kind="pet" data-open-id="${esc(r.pet_type)}" data-open-form="${esc(openForm)}">${esc(displayTitle)}</a>
              <div class="meta-pet-sub">
                ${tierPillHtml}
                <span class="meta-pet-base-name">${esc(subTitle)}</span>
                <span class="meta-gen-slot">${genBadge}</span>
              </div>
            </div>
          </div>
        </td>
        <td class="meta-col-faction">
          ${renderMetaFactionChip(r.faction, r.faction_label)}
          <div class="meta-el-pill-wrap">${renderElementPill(r.element)}</div>
        </td>
        <td class="meta-col-ecp">
          <div class="meta-ecp-cell">
            <strong class="meta-ecp-num num-mono">${fmtNum(r.ecp)}</strong>
            <span class="meta-ecp-unit">ECP</span>
          </div>
          ${renderMetaEcpBar(r.ecp, maxEcp)}
        </td>
        <td class="meta-col-stats">
          <div class="meta-stats-grid num-mono">
            <span><em>ATK</em><strong>${fmtCompactStat(r.stats_lv100?.atk)}</strong></span>
            <span><em>DEF</em><strong>${fmtCompactStat(r.stats_lv100?.def)}</strong></span>
            <span><em>SPD</em><strong>${fmtCompactStat(r.stats_lv100?.spd)}</strong></span>
            <span><em>HP</em><strong>${fmtCompactStat(r.stats_lv100?.hp)}</strong></span>
          </div>
        </td>
        <td class="meta-col-kit">
          <div class="meta-kit-top">
            ${relicStrip}
            <div class="meta-kit-set">${esc(r.set_kind || '')}</div>
          </div>
          <div class="meta-kit-skill">${esc(r.hax_skill || '')}</div>
        </td>
      </tr>`;
  }).join('');

  const mobileCardsHtml = rows.map((r) => {
    const divInfo = showDividers ? dividerLabels[r.rank] : null;
    const divCard = divInfo
      ? `<div class="meta-mobile-divider meta-tier-${divInfo.key}"><strong>${esc(divInfo.title)}</strong><span>${esc(divInfo.sub)}</span></div>`
      : '';
    const displayTitle = r.display_name || r.hon_nguyen_name || r.pet_name;
    const rankCls = r.rank === 1 ? 'is-r1' : (r.rank <= 5 ? 'is-r5' : (r.rank <= 20 ? 'is-r20' : 'is-std'));
    const genBadge = r.is_new_v30
      ? `<span class="meta-gen-pill is-new">${esc(r.gen_label)}</span>`
      : '';
    const openForm = r.form_key || 'hn';
    const codexHref = `#pet=${encodeURIComponent(r.pet_type)}&amp;form=${encodeURIComponent(openForm)}`;
    const relicStrip = renderMetaRelicIconsHtml(r.relic_icons);
    return `${divCard}
      <article class="meta-mcard meta-mcard-${esc(r.faction)} ${r.rank === 1 ? 'is-king-card' : ''}">
        <div class="meta-mcard-head">
          <span class="meta-rank-badge ${rankCls} num-mono">#${r.rank}</span>
          ${renderMetaSplashThumbHtml(r, 'is-sm')}
          <div class="meta-pet-info">
            <a class="meta-pet-hn-link" href="${codexHref}" data-open-kind="pet" data-open-id="${esc(r.pet_type)}" data-open-form="${esc(openForm)}">${esc(displayTitle)}</a>
            <div class="meta-pet-sub">
              ${renderTierPill(r.tier_icon_key || 'hon_nguyen', r.rarity_label || 'Hồn Nguyên')}
              ${renderMetaFactionChip(r.faction, r.faction_label)}
              ${renderElementPill(r.element)}
              ${genBadge}
            </div>
          </div>
        </div>
        <div class="meta-mcard-ecp">
          <div class="meta-mcard-ecp-head">
            <span>Sức Mạnh ECP v3.0</span>
            <strong class="num-mono">${fmtNum(r.ecp)} ECP</strong>
          </div>
          ${renderMetaEcpBar(r.ecp, maxEcp)}
        </div>
        <div class="meta-stats-grid num-mono">
          <span><em>ATK</em><strong>${fmtCompactStat(r.stats_lv100?.atk)}</strong></span>
          <span><em>DEF</em><strong>${fmtCompactStat(r.stats_lv100?.def)}</strong></span>
          <span><em>SPD</em><strong>${fmtCompactStat(r.stats_lv100?.spd)}</strong></span>
          <span><em>HP</em><strong>${fmtCompactStat(r.stats_lv100?.hp)}</strong></span>
        </div>
        <div class="meta-mcard-foot">
          <div class="meta-mcard-foot-left">
            ${relicStrip}
            <span>${esc(r.hax_skill || r.set_kind || '')}</span>
          </div>
          <a class="meta-codex-link" href="${codexHref}" data-open-kind="pet" data-open-id="${esc(r.pet_type)}" data-open-form="${esc(openForm)}">Xem Chi Tiết</a>
        </div>
      </article>`;
  }).join('');

  const colPetLabel = formKey === 'hon_nguyen'
    ? 'Linh Thú Hồn Nguyên (Splash & Huy Hiệu)'
    : formKey === 'chan_than'
      ? 'Linh Thú Chân Thần (Splash)'
      : formKey === 'base'
        ? 'Linh Thú Bản Gốc (Splash)'
        : 'Linh Thú & Cảnh Giới Đỉnh Cao';

  const colStatsLabel = formKey === 'hon_nguyen'
    ? 'Lv.100 10 sao (Full Trấn)'
    : 'Lv.100 10 sao';

  root.innerHTML = `
    <div class="meta-table-wrap">
      <table class="meta-table">
        <thead>
          <tr>
            <th scope="col">Hạng</th>
            <th scope="col">${esc(colPetLabel)}</th>
            <th scope="col">Tộc &amp; Hệ</th>
            <th scope="col">Sức Mạnh ECP</th>
            <th scope="col">${esc(colStatsLabel)}</th>
            <th scope="col">Trấn Bảo &amp; HAX</th>
          </tr>
        </thead>
        <tbody>${tableRowsHtml}</tbody>
      </table>
    </div>
    <div class="meta-mobile-cards">${mobileCardsHtml}</div>`;

  bindImageFallback(root);
  root.querySelectorAll('[data-zoom-url]').forEach((btn) => {
    btn.addEventListener('click', () => openZoom(btn.dataset.zoomUrl, btn.dataset.zoomTitle));
  });
}

function renderMetaAllEcpDirectory() {
  const data = STATE.metaV30;
  const root = document.getElementById('meta-all-ecp-root');
  const toggleBtn = document.getElementById('meta-all-toggle-btn');
  if (!data || !root) return;

  const f = STATE.metaFilters;
  const hasFilter = Boolean((f.allQ || '').trim() || f.allFaction);
  const show = f.allExpanded || hasFilter;
  root.classList.toggle('hidden', !show);
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-expanded', show ? 'true' : 'false');
    toggleBtn.textContent = show
      ? 'Thu gọn lưới ảnh ECP'
      : `Mở lưới ảnh đầy đủ (${(data.all_hon_nguyen_ecp || []).length} Pet)`;
  }
  if (!show) return;

  const qTokens = normText(f.allQ || '').split(' ').filter(Boolean);
  const rows = (data.all_hon_nguyen_ecp || []).filter((r) => {
    if (f.allFaction && r.faction !== f.allFaction) return false;
    if (qTokens.length) {
      const hay = normText(`${r.pet_name} ${r.hon_nguyen_name} ${r.pet_type} ${r.element} ${r.faction_label}`);
      if (!qTokens.every((t) => hay.includes(t))) return false;
    }
    return true;
  });

  if (!rows.length) {
    root.innerHTML = `<div class="meta-empty-state"><p>Không có Hồn Nguyên nào khớp bộ lọc tra cứu ECP.</p></div>`;
    return;
  }

  const maxEcp = Number(data.max_public_ecp || 205000);
  root.innerHTML = `
    <div class="meta-all-grid">
      ${rows.map((r, idx) => `
        <a class="meta-all-card" href="#pet=${encodeURIComponent(r.pet_type)}&amp;form=hn" data-open-kind="pet" data-open-id="${esc(r.pet_type)}" data-open-form="hn">
          <div class="meta-all-card-top">
            <span class="meta-all-idx num-mono">#${idx + 1}</span>
            <div class="meta-all-splash-box">
              <img class="meta-all-splash" src="${esc(r.splash_url || r.image_url || r.hn_icon_url || '')}" alt="${esc(r.pet_name)}" loading="lazy" decoding="async">
              ${r.hn_icon_url ? `<img class="meta-hn-crest is-mini" src="${esc(r.hn_icon_url)}" alt="" loading="lazy" decoding="async" aria-hidden="true">` : ''}
            </div>
            <div class="meta-all-copy">
              <strong>${esc(r.hon_nguyen_name)}</strong>
              <div class="meta-all-badges">
                ${renderMetaFactionChip(r.faction, r.faction_label)}
                ${renderElementPill(r.element)}
              </div>
            </div>
          </div>
          <div class="meta-all-ecp-row">
            <span class="meta-all-ecp-val num-mono">${fmtNum(r.ecp)} ECP</span>
            ${r.meta_rank ? `<span class="meta-rank-badge is-r20 num-mono">Top #${r.meta_rank}</span>` : (r.is_new_v30 ? `<span class="meta-gen-pill is-new">${esc(r.gen_label)}</span>` : '')}
          </div>
          ${renderMetaEcpBar(r.ecp, maxEcp)}
        </a>`).join('')}
    </div>`;
  bindImageFallback(root);
}

function renderMetaV30Page() {
  const data = STATE.metaV30;
  if (!data) return;

  syncMetaFormIcons();

  const bentoEl = document.getElementById('meta-apex-bento');
  const king = (data.top20 || [])[0];
  if (bentoEl && king) {
    const factionCardsHtml = (data.factions || []).map((fc) => `
      <article class="meta-faction-card is-${esc(fc.key)}">
        <div class="meta-faction-head">
          <div>
            ${renderMetaFactionChip(fc.key, fc.short_label)}
            <h3>${esc(fc.name_vi)}</h3>
          </div>
          <div class="meta-faction-ecp">
            <span>ECP TB Top 20</span>
            <strong class="num-mono">${fmtNum(fc.mean_ecp_top20)}</strong>
          </div>
        </div>
        <div class="meta-faction-counts num-mono">
          <span><em>Top 5</em><strong>${fc.top5_count}</strong></span>
          <span><em>Top 12</em><strong>${fc.top12_count}</strong></span>
          <span><em>Top 20</em><strong>${fc.top20_count}</strong></span>
        </div>
        <p class="meta-faction-desc">${esc(fc.identity_vi)}</p>
        <div class="meta-faction-rule">${esc(fc.signature_rule_vi)}</div>
        ${fc.champion ? `
        <div class="meta-faction-champ">
          <div class="meta-champ-art">
            <img class="meta-champ-splash" src="${esc(fc.champion.image_url || fc.champion.hn_icon_url)}" alt="${esc(fc.champion.pet_name)}" loading="lazy" decoding="async">
            ${fc.champion.hn_icon_url ? `<img class="meta-hn-crest is-mini" src="${esc(fc.champion.hn_icon_url)}" alt="" loading="lazy" decoding="async" aria-hidden="true">` : ''}
          </div>
          <div class="meta-faction-champ-info">
            <small>Dẫn đầu tộc (#${fc.champion.rank})${fc.champion.element ? ` • Hệ ${esc(fc.champion.element)}` : ''}</small>
            <a href="#pet=${encodeURIComponent(fc.champion.pet_type)}&amp;form=hn" data-open-kind="pet" data-open-id="${esc(fc.champion.pet_type)}" data-open-form="hn">${esc(fc.champion.hon_nguyen_name)}</a>
          </div>
          <strong class="num-mono">${fmtNum(fc.champion.ecp)}</strong>
        </div>` : ''}
      </article>`).join('');

    bentoEl.innerHTML = `
      <article class="meta-king-spotlight">
        <div class="meta-king-badge-row">
          <span class="meta-rank-badge is-r1 num-mono">#1</span>
          ${renderTierPill('hon_nguyen', 'Hồn Nguyên')}
          ${renderElementPill(king.element)}
          <span class="meta-gen-pill is-new">${esc(king.gen_label)}</span>
        </div>
        <button type="button" class="meta-king-portrait" data-zoom-url="${esc(king.image_url)}" data-zoom-title="${esc(king.hon_nguyen_name)}" aria-label="Phóng to ảnh ${esc(king.hon_nguyen_name)}">
          <img src="${esc(king.image_url)}" alt="${esc(king.hon_nguyen_name)}">
        </button>
        <div class="meta-king-body">
          <h3><a class="meta-king-title-link" href="#pet=${encodeURIComponent(king.pet_type)}&amp;form=hn" data-open-kind="pet" data-open-id="${esc(king.pet_type)}" data-open-form="hn">${esc(king.hon_nguyen_name)}</a></h3>
          <p class="meta-king-sub">${esc(king.pet_name)} • ${esc(king.faction_name_vi)}</p>
          <div class="meta-king-ecp-box">
            <span>Sức Mạnh ECP v3.0</span>
            <strong class="num-mono">${fmtNum(king.ecp)} ECP</strong>
          </div>
          <div class="meta-stats-grid num-mono">
            <span><em>ATK</em><strong>${fmtCompactStat(king.stats_lv100?.atk)}</strong></span>
            <span><em>DEF</em><strong>${fmtCompactStat(king.stats_lv100?.def)}</strong></span>
            <span><em>SPD</em><strong>${fmtCompactStat(king.stats_lv100?.spd)}</strong></span>
            <span><em>HP</em><strong>${fmtCompactStat(king.stats_lv100?.hp)}</strong></span>
          </div>
          ${renderMetaKingRelicsHtml(king.relic_icons)}
          <p class="meta-king-kit"><strong>${esc(king.hax_skill)}</strong> — ${esc(king.genesis_name)}</p>
          <a class="btn-ghost btn-sm meta-king-cta no-print" href="#pet=${encodeURIComponent(king.pet_type)}&amp;form=hn" data-open-kind="pet" data-open-id="${esc(king.pet_type)}" data-open-form="hn">Xem Hồ Sơ Chi Tiết</a>
        </div>
      </article>
      <div class="meta-factions-grid">${factionCardsHtml}</div>`;

    bindImageFallback(bentoEl);
    bentoEl.querySelectorAll('[data-zoom-url]').forEach((btn) => {
      btn.addEventListener('click', () => openZoom(btn.dataset.zoomUrl, btn.dataset.zoomTitle));
    });
  }

  const sovEl = document.getElementById('meta-sovereign-note');
  if (sovEl) {
    sovEl.classList.add('hidden');
    sovEl.innerHTML = '';
  }

  const pillarsEl = document.getElementById('meta-pillars-root');
  if (pillarsEl) {
    pillarsEl.innerHTML = (data.pillars || []).map((pl) => `
      <article class="meta-pillar-card">
        <div class="meta-pillar-head">
          <span class="meta-pillar-code num-mono">${esc(pl.code)}</span>
          <span class="meta-pillar-badge">${esc(pl.badge)}</span>
        </div>
        <h3>${esc(pl.title)}</h3>
        <p class="meta-pillar-sum">${esc(pl.summary)}</p>
        <ul class="meta-pillar-list">
          ${(pl.points || []).map((pt) => `<li>${esc(pt)}</li>`).join('')}
        </ul>
      </article>`).join('');
  }

  // Wire Tier List Form Switcher (Hồn Nguyên / Chân Thần / Bản Gốc / Toàn Bộ Đỉnh Cao)
  document.querySelectorAll('#meta-form-pills .meta-form-btn').forEach((btn) => {
    btn.onclick = () => {
      STATE.metaFilters.form = btn.dataset.metaForm || 'hon_nguyen';
      document.querySelectorAll('#meta-form-pills .meta-form-btn').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      renderMetaV30Top20List();
    };
  });

  // Wire Faction Pills
  document.querySelectorAll('#meta-faction-pills .kind-pill').forEach((btn) => {
    btn.onclick = () => {
      STATE.metaFilters.faction = btn.dataset.metaFaction || '';
      document.querySelectorAll('#meta-faction-pills .kind-pill').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      renderMetaV30Top20List();
    };
  });
  const elSel = document.getElementById('meta-element-filter');
  if (elSel) {
    elSel.onchange = () => {
      STATE.metaFilters.element = elSel.value || '';
      renderMetaV30Top20List();
    };
  }
  const newChk = document.getElementById('meta-only-new');
  if (newChk) {
    newChk.onchange = () => {
      STATE.metaFilters.onlyNew = Boolean(newChk.checked);
      renderMetaV30Top20List();
    };
  }
  const sortSel = document.getElementById('meta-sort-mode');
  if (sortSel) {
    sortSel.onchange = () => {
      STATE.metaFilters.sort = sortSel.value || 'rank';
      renderMetaV30Top20List();
    };
  }
  const qInp = document.getElementById('meta-search-input');
  if (qInp) {
    let t = null;
    qInp.oninput = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        STATE.metaFilters.q = qInp.value || '';
        renderMetaV30Top20List();
      }, 90);
    };
  }
  const allQ = document.getElementById('meta-all-search');
  if (allQ) {
    let t = null;
    allQ.oninput = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        STATE.metaFilters.allQ = allQ.value || '';
        renderMetaAllEcpDirectory();
      }, 90);
    };
  }
  const allFac = document.getElementById('meta-all-faction');
  if (allFac) {
    allFac.onchange = () => {
      STATE.metaFilters.allFaction = allFac.value || '';
      renderMetaAllEcpDirectory();
    };
  }
  const allBtn = document.getElementById('meta-all-toggle-btn');
  if (allBtn) {
    allBtn.onclick = () => {
      STATE.metaFilters.allExpanded = !STATE.metaFilters.allExpanded;
      renderMetaAllEcpDirectory();
    };
  }
  const printBtn = document.getElementById('meta-print-btn');
  if (printBtn) {
    printBtn.onclick = () => window.print();
  }
  document.getElementById('zoom-close')?.addEventListener('click', closeZoom);
  document.getElementById('hd-zoom-modal')?.addEventListener('click', (e) => {
    if (e.target?.id === 'hd-zoom-modal') closeZoom();
  });

  renderMetaV30Top20List();
  renderMetaAllEcpDirectory();
}

async function boot() {
  initCursorLightTrail();
  wireGlobalQuickSearch();
  await ensureIcons();

  const portalPage = document.body?.dataset?.portalPage || '';
  if (portalPage === 'meta' || document.getElementById('meta-v30-app')) {
    initWikiAuth();
    wireDetailModalEvents();
    await ensureMetaV30();
    renderMetaV30Page();
    const idleMeta = window.requestIdleCallback || ((fn) => setTimeout(fn, 250));
    idleMeta(() => {
      ensurePets().catch(() => {});
      ensureEquipment().catch(() => {});
      ensureDomains().catch(() => {});
      ensureUniqueOwners().catch(() => {});
      fetchJsonOnce('quanli', 'quanli_shops.json').then((q) => { STATE.quanli = q; }).catch(() => {});
    });
    return;
  }
  if (portalPage === 'me') {
    await initWikiAuth();
    renderMePage();
    return;
  }
  if (portalPage === 'quanli' || document.getElementById('quanli-app')) {
    initWikiAuth();
    await ensureQuanli();
    renderQuanli();
    return;
  }
  if (portalPage === 'cauca' || document.getElementById('cauca-app')) {
    initWikiAuth();
    await ensureFishing();
    renderCaucaPage();
    return;
  }
  if (portalPage) {
    initWikiAuth();
    return;
  }

  initWikiAuth();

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
  document.querySelectorAll('#pet-species-pills .kind-pill').forEach((b) => {
    b.onclick = () => {
      STATE.petSpeciesPill = b.dataset.species || '';
      syncPetSpeciesPills();
      STATE.limits.pets = 36;
      renderPets();
    };
  });

  document.getElementById('eq-q')?.addEventListener('input', debounced(() => { STATE.limits.equipment = 36; renderEquipment(); }));
  ['eq-slot', 'eq-el', 'eq-rar', 'eq-evo', 'eq-sort'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => { STATE.limits.equipment = 36; renderEquipment(); });
  });

  document.getElementById('pt-q')?.addEventListener('input', debounced(() => renderPhapTuong()));
  ['pt-el', 'pt-realm'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => renderPhapTuong());
  });

  document.getElementById('dom-q')?.addEventListener('input', debounced(() => { STATE.limits.domains = 36; renderDomains(); }));
  ['dom-el', 'dom-rar', 'dom-feat', 'dom-sort'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => { STATE.limits.domains = 36; renderDomains(); });
  });
  document.querySelectorAll('#dom-kind-pills .kind-pill').forEach((b) => {
    b.onclick = () => { STATE.domKind = b.dataset.kind; syncKindPills(); STATE.limits.domains = 36; renderDomains(); };
  });

  wireDetailModalEvents();

  await ensurePets();
  ensureUniqueOwners().catch(() => {});
  window.addEventListener('hashchange', handleHashRoute);
  handleHashRoute();

  // Idle-prefetch remaining split JSONs for instant tab switching
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 350));
  idle(() => {
    ensureEquipment().catch(() => {});
    ensurePhapTuong().catch(() => {});
    ensureDomains().catch(() => {});
    fetchJsonOnce('quanli', 'quanli_shops.json').then((q) => { STATE.quanli = q; }).catch(() => {});
  });
}

async function bootPortalExtras() {
  const page = document.body?.dataset?.portalPage || '';
  const loadJson = async (name) => {
    const res = await fetch(`${dataBase()}${name}${dataVersionQuery()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };

  // Codex Tabs: Roles & Frames on index.html
  const rolesGrid = document.getElementById('roles-grid');
  const framesGrid = document.getElementById('frames-grid');
  if (rolesGrid || framesGrid) {
    const ensureRc = () => fetchJsonOnce('roles_cosmetics', 'roles_cosmetics.json');
    const safeRoleHex = (v, fb) => (/^#[0-9a-fA-F]{6}$/.test(String(v || '').trim()) ? String(v).trim() : fb);
    const ROLE_RARITY_LABELS = {
      supreme: 'Chí Tôn',
      mythic: 'Thần Thoại',
      epic: 'Tiên Phẩm',
      rare: 'Linh Phẩm',
      common: 'Phàm Phẩm',
    };
    const renderRoles = async () => {
      if (!rolesGrid) return;
      const data = await ensureRc();
      const qInput = document.getElementById('roles-q');
      const rarSel = document.getElementById('roles-rar');
      const allRoles = data.roles || [];
      const cntRolesEl = document.getElementById('cnt-tab-roles');
      if (cntRolesEl) cntRolesEl.textContent = String(allRoles.length);
      const q = normText(qInput?.value || '');
      const rar = String(rarSel?.value || '').trim();
      const items = allRoles.filter((r) => {
        if (rar && String(r.rarity_key || '') !== rar) return false;
        if (q && !normText(`${r.name} ${r.rarity_label || r.rarity} ${r.discord_perms} ${r.buff_text || ''} ${r.description}`).includes(q)) return false;
        if (!matchesOwnFilter('role', r)) return false;
        return true;
      });
      const chips = [];
      if (rar) {
        chips.push({
          label: `Phẩm cấp: ${ROLE_RARITY_LABELS[rar] || rar}`,
          clear: () => { if (rarSel) rarSel.value = ''; renderRoles(); },
        });
      }
      if (q) chips.push({ label: `Tìm: "${qInput.value.trim()}"`, clear: () => { qInput.value = ''; renderRoles(); } });
      if (STATE.ownFilter && STATE.me?.codex?.owned) {
        chips.push({
          label: STATE.ownFilter === 'owned' ? 'Sở hữu: Đã sở hữu' : 'Sở hữu: Chưa sở hữu',
          clear: () => { STATE.ownFilter = ''; syncOwnFilterSelect(); renderRoles(); },
        });
      }
      renderSummary('roles-summary', items.length, items.length, allRoles.length, chips, () => {
        if (qInput) qInput.value = '';
        if (rarSel) rarSel.value = '';
        STATE.ownFilter = '';
        syncOwnFilterSelect();
        renderRoles();
      });
      rolesGrid.innerHTML = items.map((r) => {
        const c1 = safeRoleHex(r.primary_hex, '#6C8594');
        const c2 = safeRoleHex(r.secondary_hex, '#88A0AE');
        const rk = esc(r.rarity_key || 'common');
        const tags = [];
        if (r.exp_pct) tags.push(`<span>EXP +${r.exp_pct}%</span>`);
        if (r.daily_lt_pct) tags.push(`<span>Daily LT +${r.daily_lt_pct}%</span>`);
        if (r.farm_lt_pct) tags.push(`<span>Farm LT +${r.farm_lt_pct}%</span>`);
        if (r.quanli_lt_pct && r.explorer_lt_pct && r.quanli_lt_pct === r.explorer_lt_pct) {
          tags.push(`<span>Quán/Thám Hiểm +${r.quanli_lt_pct}%</span>`);
        } else {
          if (r.quanli_lt_pct) tags.push(`<span>Quán /quanli +${r.quanli_lt_pct}%</span>`);
          if (r.explorer_lt_pct) tags.push(`<span>Thám Hiểm +${r.explorer_lt_pct}%</span>`);
        }
        if (r.pet_power_pct) tags.push(`<span>Chiến Lực Pet +${r.pet_power_pct}%</span>`);
        if (r.shop_discount_pct) tags.push(`<span>Shop -${r.shop_discount_pct}%</span>`);
        if (r.gacha_discount_pct) tags.push(`<span>/roll -${r.gacha_discount_pct}%</span>`);
        const iconBtn = r.icon_url
          ? `<button type="button" class="role-icon-btn" data-zoom-url="${esc(r.icon_url)}" data-zoom-title="Biểu tượng Role — ${esc(r.name)}" aria-label="Phóng to biểu tượng ${esc(r.name)}"><img class="role-card-icon" src="${esc(r.icon_url)}" alt="${esc(r.name)}" width="48" height="48" loading="lazy"></button>`
          : '';
        return `
        <article class="portal-card role-card" data-role-rarity="${rk}">
          <div class="role-gradient-bar" aria-hidden="true" style="--role-c1:${c1};--role-c2:${c2}"></div>
          <div class="portal-card-head role-card-head">
            <div class="role-head-main">${iconBtn}<h3>${esc(r.name)}</h3></div>
            <span class="portal-badge role-tier-${rk}">${esc(r.rarity_label || r.rarity || r.rarity_key)}</span>
          </div>
          <div class="role-swatch-row">
            <span class="role-swatch-pill"><i class="role-swatch-dot" aria-hidden="true" style="--role-c1:${c1};--role-c2:${c2}"></i>${esc(c1)} → ${esc(c2)}</span>
            ${r.hoist ? '<span class="role-hoist-pill">Hoist Đỉnh Bảng</span>' : ''}
            ${renderOwnBadgeHtml('role', r)}
          </div>
          <p class="portal-muted">${esc(r.discord_perms)}</p>
          <div class="portal-tags">${tags.join('')}</div>
        </article>`;
      }).join('') || '<p class="portal-muted">Không tìm thấy Role phù hợp.</p>';
      rolesGrid.querySelectorAll('[data-zoom-url]').forEach((btn) => {
        btn.onclick = () => openZoom(btn.dataset.zoomUrl, btn.dataset.zoomTitle);
      });
      bindImageFallback(rolesGrid);
    };
    const renderFrames = async () => {
      if (!framesGrid) return;
      const data = await ensureRc();
      const qInput = document.getElementById('frames-q');
      const allFrames = data.frames || [];
      const q = normText(qInput?.value || '');
      const items = allFrames.filter((f) => {
        if (q && !normText(`${f.name} ${f.rarity} ${f.description}`).includes(q)) return false;
        if (!matchesOwnFilter('frame', f)) return false;
        return true;
      });
      const chips = [];
      if (q) chips.push({ label: `Tìm: "${qInput.value.trim()}"`, clear: () => { qInput.value = ''; renderFrames(); } });
      if (STATE.ownFilter && STATE.me?.codex?.owned) {
        chips.push({
          label: STATE.ownFilter === 'owned' ? 'Sở hữu: Đã sở hữu' : 'Sở hữu: Chưa sở hữu',
          clear: () => { STATE.ownFilter = ''; syncOwnFilterSelect(); renderFrames(); },
        });
      }
      renderSummary('frames-summary', items.length, items.length, allFrames.length, chips, () => {
        if (qInput) qInput.value = '';
        STATE.ownFilter = '';
        syncOwnFilterSelect();
        renderFrames();
      });
      framesGrid.innerHTML = items.map((f) => `
        <article class="card">
          <div class="card-stage ${f.image_url ? 'is-loading' : ''}">${f.image_url ? `<img class="card-art" data-stage-img="1" src="${esc(f.image_url)}" alt="${esc(f.name)}" loading="lazy">` : '<div class="portal-placeholder">Khung Cảnh Giới</div>'}</div>
          <h3 class="card-title">${esc(f.name)}</h3>
          <div class="card-sub">${esc(f.rarity)} ${f.price ? `&bull; ${fmtNum(f.price)} LT` : ''}</div>
          ${renderOwnBadgeHtml('frame', f)}
          <p class="portal-muted">${esc(f.description)}</p>
        </article>`).join('') || '<p class="portal-muted">Không tìm thấy Khung phù hợp.</p>';
      bindImageFallback(framesGrid);
    };
    STATE.portalRefreshers.roles = renderRoles;
    STATE.portalRefreshers.frames = renderFrames;
    document.getElementById('roles-q')?.addEventListener('input', makeDebounced(renderRoles));
    document.getElementById('roles-rar')?.addEventListener('change', renderRoles);
    document.getElementById('frames-q')?.addEventListener('input', makeDebounced(renderFrames));
    if (STATE.tab === 'roles') renderRoles();
    if (STATE.tab === 'frames') renderFrames();
  }

  if (page === 'guides') {
    const [guidesRes, clRes, cmdRes, glosRes] = await Promise.allSettled([
      fetchJsonOnce('guides', 'guides.json'),
      fetchJsonOnce('changelogs', 'changelogs.json'),
      fetchJsonOnce('commands', 'commands.json'),
      fetchJsonOnce('glossary', 'glossary.json'),
      ensureIcons(),
    ]);
    if (guidesRes.status !== 'fulfilled') {
      throw guidesRes.reason || new Error('Không thể tải guides.json');
    }
    const guides = guidesRes.value || {};
    const changelogs = clRes.status === 'fulfilled' ? (clRes.value || {}) : { items: [] };
    const commandsData = cmdRes.status === 'fulfilled' ? (cmdRes.value || {}) : { commands: [] };
    const glossaryData = glosRes.status === 'fulfilled' ? (glosRes.value || {}) : { terms: [] };
    const datasets = { guidesData: guides, commandsData, glossaryData };

    const allFaqs = guides.faqs || [];
    const faqCategories = guides.faq_categories || [];
    const allItems = guides.items_guide || [];
    const itemGroups = guides.item_groups || [];
    const allCategories = guides.categories || [];
    const roadmapStages = guides.roadmap_stages || [];
    const questMatrix = guides.quest_matrix || null;

    const badgeFaq = document.getElementById('badge-gtab-faq');
    if (badgeFaq) badgeFaq.textContent = String(allFaqs.length);
    const badgeItems = document.getElementById('badge-gtab-items');
    if (badgeItems) badgeItems.textContent = String(allItems.length);
    const badgeRoadmap = document.getElementById('badge-gtab-roadmap');
    if (badgeRoadmap) badgeRoadmap.textContent = String(allCategories.length);

    const clRoot = document.getElementById('changelogs-root');
    if (clRoot) {
      clRoot.innerHTML = (changelogs.items || []).map((cl, idx) => `
        <details class="portal-card cl-item" ${idx === 0 ? 'open' : ''}>
          <summary class="cl-summary-toggle">
            <div class="portal-card-head"><h3>v${esc(cl.version)} &mdash; ${esc(cl.title)}</h3><span class="portal-badge">${esc(cl.released_at)}</span></div>
            <p class="portal-muted">${renderInlineMd(cl.summary)}</p>
          </summary>
          ${cl.ack_reward_summary ? `<div class="cl-ack">Quà /updates: ${renderInlineMd(cl.ack_reward_summary)}</div>` : ''}
          ${(cl.sections || []).length ? `<div class="cl-sections">${cl.sections.map((sec) => `
            <div class="cl-sec">
              <h4>${esc(sec.heading)}</h4>
              <ul class="cl-bullets">${(sec.bullets || []).map((b) => `<li>${renderInlineMd(b)}</li>`).join('')}</ul>
            </div>`).join('')}</div>` : ''}
        </details>`).join('');
    }

    const root = document.getElementById('guides-root');
    const clSection = document.getElementById('changelogs');
    const searchInput = document.getElementById('guides-smart-search');
    const searchClear = document.getElementById('guides-search-clear');
    const searchMeta = document.getElementById('guides-search-meta');
    const starterChipsWrap = document.getElementById('guides-starter-chips');
    const tabsWrap = document.getElementById('guides-tabs');

    const FEATURED_ITEM_IDS = [
      'hon_nguyen_dao_tinh',
      'evo_crystal',
      'chan_than_binh_tinh',
      'wish_silk_ribbon',
      'team_tower_reset_card',
      'fish_feed_mythic',
      'alchemy_protect_card',
    ];
    const STARTER_SUGGESTIONS = [
      'ước nguyện', 'thiên thần', 'nâng cần', 'hồn nguyên', 'hồng mông',
      'thương mại', 'nuôi cá', 'chết cá', 'thẻ reset', 'nổ lò',
    ];

    const renderRoadmapStepperHtml = () => {
      if (!roadmapStages.length) return '';
      return `
        <div class="roadmap-stepper">
          ${roadmapStages.map((st) => `
            <article class="portal-card roadmap-stage-card" data-stage="${esc(st.id)}">
              <div class="roadmap-stage-badge">${esc(st.stage)}</div>
              <h3 class="roadmap-stage-title">${esc(st.title)}</h3>
              <p class="portal-muted roadmap-stage-desc">${esc(st.summary)}</p>
            </article>`).join('')}
        </div>`;
    };

    const renderQuestMatrixHtml = () => {
      if (!questMatrix) return '';
      return `
        <article class="portal-card quest-matrix-strip">
          <div class="portal-card-head">
            <h3>Ma Trận Nhiệm Vụ (/nhiemvu)</h3>
            <span class="portal-badge">${questMatrix.daily_total || 7} Ngày &bull; ${questMatrix.weekly_total || 5} Hợp Đồng Tuần</span>
          </div>
          <div class="quest-matrix-kpis">
            <div class="quest-matrix-kpi"><span>Nhiệm Vụ Ngày (${questMatrix.daily_fixed || 2} cố định + ${questMatrix.daily_rotating || 5}/${questMatrix.daily_pool_size || 11} xoay vòng)</span><strong>+${fmtNum(questMatrix.daily_bonus_lt || 170)} LT + Vé/Đá</strong></div>
            <div class="quest-matrix-kpi"><span>Hợp Đồng Tuần (Đủ ${questMatrix.weekly_total || 5}/${questMatrix.weekly_total || 5})</span><strong>+${fmtNum(questMatrix.weekly_bonus_lt || 900)} LT + ${questMatrix.weekly_bonus_stones || 6} Đá Khắc Ấn</strong></div>
          </div>
          <p class="portal-muted" style="margin:8px 0 0">${esc(questMatrix.summary)}</p>
        </article>`;
    };

    const renderFaqCardHtml = (f, { open = false, q = '' } = {}) => {
      const qHtml = q ? highlightSearchTerms(f.question, q) : esc(f.question);
      const ansHtml = q ? highlightSearchTerms(f.answer, q) : esc(f.answer);
      const bulletsHtml = (f.bullets || []).length
        ? `<ul class="faq-bullets">${f.bullets.map((b) => `<li>${q ? highlightSearchTerms(b, q) : esc(b)}</li>`).join('')}</ul>`
        : '';
      const cmdBtns = (f.commands || []).slice(0, 4).map((cmd) => (
        `<button type="button" class="btn-ghost btn-sm faq-cmd-btn" data-copy-cmd="${esc(cmd)}">Sao chép ${esc(cmd)}</button>`
      )).join('');
      return `
        <details class="portal-card faq-card" id="faq-${esc(f.id)}"${open ? ' open' : ''}>
          <summary class="faq-summary">
            <div class="faq-summary-main">
              <span class="faq-question">${qHtml}</span>
              <span class="portal-badge faq-cat-pill">${esc(f.category_label || f.category)}</span>
            </div>
          </summary>
          <div class="faq-body">
            <p class="faq-answer"><strong>Đáp nhanh:</strong> ${ansHtml}</p>
            ${bulletsHtml}
            <div class="faq-actions">
              ${cmdBtns}
              <button type="button" class="btn-ghost btn-sm faq-link-btn" data-copy-hash="#faq=${esc(f.id)}">Chép link #</button>
            </div>
          </div>
        </details>`;
    };

    const renderItemGuideCardHtml = (it, { q = '' } = {}) => {
      const nameHtml = q ? highlightSearchTerms(it.name, q) : esc(it.name);
      const effectHtml = q ? highlightSearchTerms(it.effect, q) : esc(it.effect);
      const sourceHtml = q ? highlightSearchTerms(it.source, q) : esc(it.source);
      const useHtml = q ? highlightSearchTerms(it.how_to_use, q) : esc(it.how_to_use);
      return `
        <article class="portal-card item-guide-card" id="item-${esc(it.id)}">
          <div class="item-guide-head">
            <img class="item-guide-icon" src="${esc(it.image_url)}" alt="${esc(it.name)}" width="52" height="52" loading="lazy">
            <div class="item-guide-title-wrap">
              <h3 class="item-guide-name">${nameHtml}</h3>
              <div class="item-guide-pills">
                ${renderTierPill(it.rarity_key, it.rarity_label)}
                <span class="portal-badge">${esc(it.group_label || it.group)}</span>
              </div>
            </div>
          </div>
          <div class="item-guide-lines">
            <p class="item-guide-line"><strong>Tác dụng:</strong> ${effectHtml}</p>
            <p class="item-guide-line"><strong>Cách kiếm:</strong> ${sourceHtml}</p>
            <p class="item-guide-line"><strong>Cách dùng &amp; Trần:</strong> ${useHtml}${it.limit_tag ? ` <span class="item-limit-tag">${esc(it.limit_tag)}</span>` : ''}</p>
          </div>
          <div class="item-guide-actions">
            ${it.copy_cmd ? `<button type="button" class="btn-ghost btn-sm" data-copy-cmd="${esc(it.copy_cmd)}">Sao chép lệnh</button>` : ''}
            <button type="button" class="btn-ghost btn-sm" data-copy-hash="#item=${esc(it.id)}">Chép link #</button>
          </div>
        </article>`;
    };

    const renderGuideCatCardHtml = (c, { q = '' } = {}) => {
      const imgUrl = c.image_url || '';
      const isWideBanner = /banner_/i.test(imgUrl);
      const steps = c.steps || [];
      const chapters = c.chapters || [];
      const maps = c.maps || [];
      const titleHtml = q ? highlightSearchTerms(c.title, q) : esc(c.title);
      const summaryHtml = q ? highlightSearchTerms(c.summary, q) : esc(c.summary);
      const headAndSummary = `<div class="portal-card-head"><h2>${titleHtml}</h2><span class="portal-badge">${esc(c.badge)}</span></div><p class="guide-summary">${summaryHtml}</p>`;
      const topHtml = imgUrl && !isWideBanner
        ? `<div class="guide-split-head"><div class="guide-split-copy">${headAndSummary}</div><div class="guide-square-stage"><img src="${esc(imgUrl)}" alt="${esc(c.title)}" loading="lazy"></div></div>`
        : `${headAndSummary}${isWideBanner ? `<div class="guide-banner-wrap"><img class="guide-banner-img" src="${esc(imgUrl)}" alt="${esc(c.title)}" loading="lazy"></div>` : ''}`;
      return `
        <article class="portal-card" id="${esc(c.id)}">
          ${topHtml}
          ${steps.length ? `<div class="portal-steps${steps.length === 5 ? ' is-steps-5' : ''}">${steps.map((s) => `<div class="portal-step"><strong>${q ? highlightSearchTerms(s.label, q) : esc(s.label)}</strong><p>${q ? highlightSearchTerms(s.detail, q) : esc(s.detail)}</p></div>`).join('')}</div>` : ''}
          ${chapters.length ? `<div class="portal-grid grid-cols-3" style="margin-top:12px">${chapters.map((ch) => `<div class="portal-step"><div class="portal-card-head"><strong>${esc(ch.title)}</strong><span class="portal-badge">${esc(ch.stage_range)}</span></div><p class="portal-muted" style="margin:4px 0 0">${esc(ch.summary)}</p></div>`).join('')}</div>` : ''}
          ${maps.length ? `<div class="portal-grid">${maps.map((m) => `<div class="portal-mini-card">${m.image_url ? `<img src="${esc(m.image_url)}" alt="${esc(m.name)}" loading="lazy">` : ''}<strong>${esc(m.name)}</strong><span>Lv.${m.min_level}+ &bull; ${m.duration_hours}h</span></div>`).join('')}</div>` : ''}
        </article>`;
    };

    const syncGuidesTabsUi = () => {
      if (!tabsWrap) return;
      tabsWrap.querySelectorAll('[data-gtab]').forEach((btn) => {
        const active = btn.dataset.gtab === STATE.guidesHub.tab;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    };

    const wireGuidesActions = () => {
      if (!root) return;
      root.querySelectorAll('[data-copy-cmd]').forEach((btn) => {
        btn.onclick = async (ev) => {
          ev.stopPropagation();
          await copyTextSafe(btn.dataset.copyCmd || '');
          showToast(`Đã sao chép: ${btn.dataset.copyCmd}`);
        };
      });
      root.querySelectorAll('[data-copy-hash]').forEach((btn) => {
        btn.onclick = async (ev) => {
          ev.stopPropagation();
          const hashStr = btn.dataset.copyHash || '';
          const fullUrl = `${location.origin || ''}${location.pathname || '/guides/'}${hashStr}`;
          await copyTextSafe(fullUrl);
          showToast('Đã sao chép liên kết trực tiếp!');
        };
      });
      root.querySelectorAll('[data-switch-gtab]').forEach((btn) => {
        btn.onclick = () => {
          STATE.guidesHub.tab = btn.dataset.switchGtab || 'all';
          syncGuidesTabsUi();
          renderGuidesHub();
        };
      });
      root.querySelectorAll('[data-faq-cat]').forEach((btn) => {
        btn.onclick = () => {
          STATE.guidesHub.faqCat = btn.dataset.faqCat || '';
          renderGuidesHub();
        };
      });
      root.querySelectorAll('[data-item-group]').forEach((btn) => {
        btn.onclick = () => {
          STATE.guidesHub.itemGroup = btn.dataset.itemGroup || '';
          renderGuidesHub();
        };
      });
      root.querySelectorAll('[data-jump-guide]').forEach((btn) => {
        btn.onclick = () => {
          const gid = btn.dataset.jumpGuide || '';
          STATE.guidesHub.tab = 'roadmap';
          STATE.guidesHub.q = '';
          if (searchInput) searchInput.value = '';
          searchClear?.classList.add('hidden');
          syncGuidesTabsUi();
          renderGuidesHub();
          const targetEl = document.getElementById(gid);
          if (targetEl) requestAnimationFrame(() => targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' }));
        };
      });
      root.querySelectorAll('[data-q]').forEach((btn) => {
        btn.onclick = () => applyStarterQuery(btn.dataset.q || '');
      });
    };

    const renderGuidesHub = ({ openFaqId = '' } = {}) => {
      if (!root) return;
      const tab = STATE.guidesHub.tab || 'all';
      const q = String(STATE.guidesHub.q || '').trim();
      const hasQ = q.length > 0;
      if (searchClear) searchClear.classList.toggle('hidden', !hasQ);

      if (tab === 'updates') {
        root.classList.add('hidden');
        clSection?.classList.remove('hidden');
        if (searchMeta) {
          searchMeta.innerHTML = `Đang xem <strong>Nhật Ký Cập Nhật (/updates)</strong> (${(changelogs.items || []).length} phiên bản).`;
        }
        return;
      }

      root.classList.remove('hidden');
      if (clSection) {
        clSection.classList.toggle('hidden', !(tab === 'all' && !hasQ));
      }

      if (tab === 'all') {
        if (!hasQ) {
          const hotFaqs = allFaqs
            .filter((f) => f.featured)
            .sort((a, b) => Number(a.priority || 100) - Number(b.priority || 100));
          const itemById = new Map(allItems.map((it) => [it.id, it]));
          const featuredItems = FEATURED_ITEM_IDS.map((id) => itemById.get(id)).filter(Boolean);
          if (searchMeta) {
            searchMeta.innerHTML = `Sẵn sàng tìm nhanh 1–2 chữ trong <strong>${allFaqs.length}</strong> FAQ &bull; <strong>${allItems.length}</strong> HDSD Đồ &bull; <strong>${(commandsData.commands || []).length}</strong> Lệnh &bull; <strong>${allCategories.length}</strong> Cẩm Nang &bull; <strong>${(glossaryData.terms || []).length}</strong> Thuật Ngữ.`;
          }
          root.innerHTML = `
            <section class="guides-hub-section">
              <div class="guides-sec-head">
                <h2>Lộ Trình 4 Giai Đoạn (Lv.1 &rarr; Lv.100)</h2>
                <button type="button" class="btn-ghost btn-sm" data-switch-gtab="roadmap">Xem đủ ${allCategories.length} Cẩm Nang &rarr;</button>
              </div>
              ${renderRoadmapStepperHtml()}
            </section>
            <section class="guides-hub-section">
              <div class="guides-sec-head">
                <h2>Top ${hotFaqs.length} Hỏi Đáp Nóng Nhất</h2>
                <button type="button" class="btn-ghost btn-sm" data-switch-gtab="faq">Xem đủ ${allFaqs.length} FAQ &rarr;</button>
              </div>
              <div class="faq-stack">
                ${hotFaqs.map((f) => renderFaqCardHtml(f, { open: false })).join('')}
              </div>
            </section>
            <section class="guides-hub-section">
              <div class="guides-sec-head">
                <h2>Nhóm Đá, Thẻ &amp; Cám Trọng Tâm</h2>
                <button type="button" class="btn-ghost btn-sm" data-switch-gtab="items">Xem đủ ${allItems.length} HDSD Đồ &rarr;</button>
              </div>
              <div class="items-guide-grid">
                ${featuredItems.map((it) => renderItemGuideCardHtml(it)).join('')}
              </div>
            </section>`;
          wireGuidesActions();
          return;
        }

        const res = searchGuidesHub(q, datasets);
        const gFaqs = res.groups.faqs;
        const gItems = res.groups.items;
        const gCmds = res.groups.commands;
        const gGuides = res.groups.guides;
        const gGlos = res.groups.glossary;
        if (searchMeta) {
          searchMeta.innerHTML = `Tìm thấy <strong>${res.total}</strong> kết quả cho &ldquo;${esc(q)}&rdquo; (${gFaqs.length} FAQ &bull; ${gItems.length} HDSD Đồ &bull; ${gCmds.length} Lệnh &bull; ${gGuides.length} Cẩm Nang &bull; ${gGlos.length} Thuật Ngữ).`;
        }
        if (res.total === 0) {
          root.innerHTML = `
            <div class="portal-card guides-empty-search">
              <h3>Chưa tìm thấy mục khớp &ldquo;${esc(q)}&rdquo;</h3>
              <p class="portal-muted">Thử gõ ngắn 1–2 chữ hoặc bấm một từ khóa gợi ý bên dưới:</p>
              <div class="starter-chips">
                ${STARTER_SUGGESTIONS.map((sq) => `<button type="button" class="starter-chip" data-q="${esc(sq)}">${esc(sq)}</button>`).join('')}
              </div>
            </div>`;
          wireGuidesActions();
          return;
        }
        const sections = [];
        if (gFaqs.length) {
          sections.push(`
            <section class="guides-hub-section">
              <div class="guides-sec-head">
                <h2>Hỏi Đáp FAQ (${gFaqs.length})</h2>
                <button type="button" class="btn-ghost btn-sm" data-switch-gtab="faq">Lọc theo nhóm FAQ &rarr;</button>
              </div>
              <div class="faq-stack">
                ${gFaqs.slice(0, 12).map((h, idx) => renderFaqCardHtml(h.item, { open: idx < 5, q })).join('')}
              </div>
            </section>`);
        }
        if (gItems.length) {
          sections.push(`
            <section class="guides-hub-section">
              <div class="guides-sec-head">
                <h2>HDSD Đồ &amp; Tiền Tệ (${gItems.length})</h2>
                <button type="button" class="btn-ghost btn-sm" data-switch-gtab="items">Xem tất cả đồ &rarr;</button>
              </div>
              <div class="items-guide-grid">
                ${gItems.slice(0, 12).map((h) => renderItemGuideCardHtml(h.item, { q })).join('')}
              </div>
            </section>`);
        }
        if (gCmds.length) {
          sections.push(`
            <section class="guides-hub-section">
              <div class="guides-sec-head">
                <h2>Danh Bạ Lệnh Discord (${gCmds.length})</h2>
                <a class="btn-ghost btn-sm" href="../commands/">Mở đủ ${(commandsData.commands || []).length} lệnh &rarr;</a>
              </div>
              <div class="search-cmd-grid">
                ${gCmds.slice(0, 8).map((h) => {
                  const c = h.item;
                  const firstStep = (c.quick_steps || [])[0] || '';
                  return `
                    <a class="portal-card search-cmd-card" href="../commands/#cmd=${esc(c.id)}">
                      <div class="portal-card-head">
                        <h3><code>${highlightSearchTerms(c.name, q)}</code></h3>
                        <span class="portal-badge">${esc(c.group)}</span>
                      </div>
                      <p class="portal-muted">${highlightSearchTerms(c.description, q)}</p>
                      ${firstStep ? `<p class="search-cmd-step">${highlightSearchTerms(firstStep, q)}</p>` : ''}
                    </a>`;
                }).join('')}
              </div>
            </section>`);
        }
        if (gGuides.length) {
          sections.push(`
            <section class="guides-hub-section">
              <div class="guides-sec-head"><h2>Cẩm Nang Lộ Trình (${gGuides.length})</h2></div>
              <div class="search-guide-grid">
                ${gGuides.slice(0, 6).map((h) => {
                  const g = h.item;
                  return `
                    <article class="portal-card search-guide-card">
                      <div class="portal-card-head">
                        <h3>${highlightSearchTerms(g.title, q)}</h3>
                        <span class="portal-badge">${esc(g.badge)}</span>
                      </div>
                      <p class="portal-muted">${highlightSearchTerms(g.summary, q)}</p>
                      <button type="button" class="btn-ghost btn-sm" data-jump-guide="${esc(g.id)}">Mở mục #${esc(g.id)} &rarr;</button>
                    </article>`;
                }).join('')}
              </div>
            </section>`);
        }
        if (gGlos.length) {
          sections.push(`
            <section class="guides-hub-section">
              <div class="guides-sec-head"><h2>Thuật Ngữ Chiến Đấu (${gGlos.length})</h2></div>
              <div class="search-guide-grid">
                ${gGlos.slice(0, 6).map((h) => {
                  const g = h.item;
                  return `
                    <a class="portal-card search-cmd-card" href="../glossary/#${esc(g.id)}">
                      <div class="portal-card-head">
                        <h3>${highlightSearchTerms(g.title, q)}</h3>
                        <span class="portal-badge">${esc(g.category)}</span>
                      </div>
                      <p class="portal-muted">${highlightSearchTerms(g.summary, q)}</p>
                    </a>`;
                }).join('')}
              </div>
            </section>`);
        }
        root.innerHTML = sections.join('');
        wireGuidesActions();
        return;
      }

      if (tab === 'faq') {
        const activeCat = STATE.guidesHub.faqCat || '';
        const baseList = hasQ
          ? searchGuidesHub(q, datasets).groups.faqs.map((h) => h.item)
          : allFaqs;
        const filtered = activeCat ? baseList.filter((f) => f.category === activeCat) : baseList;
        if (searchMeta) {
          searchMeta.innerHTML = hasQ
            ? `Hỏi Đáp FAQ: tìm thấy <strong>${filtered.length}</strong> câu cho &ldquo;${esc(q)}&rdquo;.`
            : `Hiển thị <strong>${filtered.length}</strong> / <strong>${allFaqs.length}</strong> câu Hỏi Đáp FAQ.`;
        }
        const chipBar = `
          <div class="filter-chip-bar" role="group" aria-label="Lọc nhóm FAQ">
            <button type="button" class="filter-chip${!activeCat ? ' active' : ''}" data-faq-cat="">Tất cả (${allFaqs.length})</button>
            ${faqCategories.map((cat) => `<button type="button" class="filter-chip${activeCat === cat.key ? ' active' : ''}" data-faq-cat="${esc(cat.key)}">${esc(cat.label)} (${cat.count})</button>`).join('')}
          </div>`;
        const listHtml = filtered.length
          ? `<div class="faq-stack">${filtered.map((f, idx) => renderFaqCardHtml(f, { open: (hasQ && idx < 5) || f.id === openFaqId, q })).join('')}</div>`
          : `<div class="portal-card guides-empty-search"><p class="portal-muted">Không có câu hỏi nào khớp bộ lọc hiện tại.</p></div>`;
        root.innerHTML = chipBar + listHtml;
        wireGuidesActions();
        return;
      }

      if (tab === 'items') {
        const activeGrp = STATE.guidesHub.itemGroup || '';
        const baseList = hasQ
          ? searchGuidesHub(q, datasets).groups.items.map((h) => h.item)
          : allItems;
        const filtered = activeGrp ? baseList.filter((it) => it.group === activeGrp) : baseList;
        if (searchMeta) {
          searchMeta.innerHTML = hasQ
            ? `HDSD Đồ &amp; Tiền Tệ: tìm thấy <strong>${filtered.length}</strong> vật phẩm cho &ldquo;${esc(q)}&rdquo;.`
            : `Hiển thị <strong>${filtered.length}</strong> / <strong>${allItems.length}</strong> Vật Phẩm &amp; Tiền Tệ.`;
        }
        const chipBar = `
          <div class="filter-chip-bar" role="group" aria-label="Lọc nhóm vật phẩm">
            <button type="button" class="filter-chip${!activeGrp ? ' active' : ''}" data-item-group="">Tất cả (${allItems.length})</button>
            ${itemGroups.map((gr) => `<button type="button" class="filter-chip${activeGrp === gr.key ? ' active' : ''}" data-item-group="${esc(gr.key)}">${esc(gr.label)} (${gr.count})</button>`).join('')}
          </div>`;
        const listHtml = filtered.length
          ? `<div class="items-guide-grid">${filtered.map((it) => renderItemGuideCardHtml(it, { q })).join('')}</div>`
          : `<div class="portal-card guides-empty-search"><p class="portal-muted">Không có vật phẩm nào khớp bộ lọc hiện tại.</p></div>`;
        root.innerHTML = chipBar + listHtml;
        wireGuidesActions();
        return;
      }

      // tab === 'roadmap'
      const catList = hasQ
        ? searchGuidesHub(q, datasets).groups.guides.map((h) => h.item)
        : allCategories;
      if (searchMeta) {
        searchMeta.innerHTML = hasQ
          ? `Cẩm Nang Lộ Trình: tìm thấy <strong>${catList.length}</strong> chuyên mục cho &ldquo;${esc(q)}&rdquo;.`
          : `Lộ trình 4 giai đoạn, Ma trận Nhiệm vụ và <strong>${allCategories.length}</strong> chuyên mục hệ thống.`;
      }
      root.innerHTML = `
        ${!hasQ ? renderRoadmapStepperHtml() : ''}
        ${!hasQ ? renderQuestMatrixHtml() : ''}
        ${catList.length ? catList.map((c) => renderGuideCatCardHtml(c, { q })).join('') : '<div class="portal-card guides-empty-search"><p class="portal-muted">Không tìm thấy chuyên mục cẩm nang phù hợp.</p></div>'}
      `;
      wireGuidesActions();
    };

    const applyStarterQuery = (qText) => {
      STATE.guidesHub.q = String(qText || '').trim();
      STATE.guidesHub.tab = 'all';
      if (searchInput) searchInput.value = STATE.guidesHub.q;
      syncGuidesTabsUi();
      renderGuidesHub();
      searchInput?.focus();
    };

    if (tabsWrap) {
      tabsWrap.querySelectorAll('[data-gtab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          STATE.guidesHub.tab = btn.dataset.gtab || 'all';
          syncGuidesTabsUi();
          renderGuidesHub();
        });
      });
    }
    if (starterChipsWrap) {
      starterChipsWrap.querySelectorAll('[data-q]').forEach((chip) => {
        chip.addEventListener('click', () => applyStarterQuery(chip.dataset.q || ''));
      });
    }
    if (searchInput) {
      searchInput.addEventListener('input', makeDebounced(() => {
        STATE.guidesHub.q = searchInput.value.trim();
        if (STATE.guidesHub.q && STATE.guidesHub.tab === 'updates') {
          STATE.guidesHub.tab = 'all';
          syncGuidesTabsUi();
        }
        renderGuidesHub();
      }, 40));
    }
    if (searchClear) {
      searchClear.addEventListener('click', () => {
        STATE.guidesHub.q = '';
        if (searchInput) searchInput.value = '';
        renderGuidesHub();
        searchInput?.focus();
      });
    }

    const safeDecode = (s) => {
      try { return decodeURIComponent(s); } catch { return s; }
    };
    const categoryIds = new Set(allCategories.map((c) => c.id));
    const applyGuidesHash = () => {
      const rawHash = String(location.hash || '').replace(/^#/, '');
      if (!rawHash) {
        syncGuidesTabsUi();
        renderGuidesHub();
        return;
      }
      if (rawHash === 'focus-search') {
        syncGuidesTabsUi();
        renderGuidesHub();
        requestAnimationFrame(() => {
          searchInput?.focus();
          searchInput?.select?.();
        });
        return;
      }
      if (rawHash === 'changelogs') {
        STATE.guidesHub.tab = 'updates';
        syncGuidesTabsUi();
        renderGuidesHub();
        requestAnimationFrame(() => clSection?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
        return;
      }
      if (rawHash.startsWith('faq=')) {
        const fid = safeDecode(rawHash.slice(4));
        STATE.guidesHub.tab = 'faq';
        STATE.guidesHub.faqCat = '';
        STATE.guidesHub.q = '';
        if (searchInput) searchInput.value = '';
        syncGuidesTabsUi();
        renderGuidesHub({ openFaqId: fid });
        const el = document.getElementById(`faq-${fid}`);
        if (el) {
          el.setAttribute('open', '');
          el.classList.add('is-anchor-flash');
          requestAnimationFrame(() => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
        }
        return;
      }
      if (rawHash.startsWith('item=')) {
        const iid = safeDecode(rawHash.slice(5));
        STATE.guidesHub.tab = 'items';
        STATE.guidesHub.itemGroup = '';
        STATE.guidesHub.q = '';
        if (searchInput) searchInput.value = '';
        syncGuidesTabsUi();
        renderGuidesHub();
        const el = document.getElementById(`item-${iid}`);
        if (el) {
          el.classList.add('is-anchor-flash');
          requestAnimationFrame(() => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
        }
        return;
      }
      if (rawHash.startsWith('q=')) {
        const qVal = safeDecode(rawHash.slice(2));
        applyStarterQuery(qVal);
        return;
      }
      if (rawHash.startsWith('tab=')) {
        const tabKey = safeDecode(rawHash.slice(4));
        if (['all', 'faq', 'items', 'roadmap', 'updates'].includes(tabKey)) {
          STATE.guidesHub.tab = tabKey;
        }
        syncGuidesTabsUi();
        renderGuidesHub();
        return;
      }
      const targetId = safeDecode(rawHash);
      if (categoryIds.has(targetId)) {
        STATE.guidesHub.tab = 'roadmap';
        STATE.guidesHub.q = '';
        if (searchInput) searchInput.value = '';
        syncGuidesTabsUi();
        renderGuidesHub();
        const el = document.getElementById(targetId);
        if (el) requestAnimationFrame(() => el.scrollIntoView({ behavior: 'auto', block: 'start' }));
        return;
      }
      syncGuidesTabsUi();
      renderGuidesHub();
    };

    window.addEventListener('hashchange', applyGuidesHash);
    applyGuidesHash();
  } else if (page === 'glossary') {
    const glossary = await loadJson('glossary.json');
    const elRoot = document.getElementById('elements-root');
    if (elRoot) {
      elRoot.innerHTML = (glossary.elements || []).map((e) => `
        <article class="portal-card">
          <div class="portal-card-head"><h3>${esc(e.name)}</h3><span class="portal-badge">${esc(e.group)}</span></div>
          <p><strong>Khắc chế:</strong> ${esc(e.beats)} &bull; <strong>Yếu trước:</strong> ${esc(e.weak_to)}</p>
          <p class="portal-muted">${esc(e.note)}</p>
        </article>`).join('');
    }
    const gRoot = document.getElementById('glossary-root');
    const renderTerms = () => {
      if (!gRoot) return;
      const q = normText(document.getElementById('glossary-search')?.value || '');
      const list = (glossary.terms || []).filter((t) => !q || normText(`${t.title} ${t.category} ${t.summary}`).includes(q));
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
    STATE.commands = cmds;
    const cmdById = Object.fromEntries(cmds.map((c) => [c.id, c]));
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

    const modalEl = document.getElementById('cmd-modal');
    let cmdLastFocus = null;
    const closeCmdModal = (clearHash = true) => {
      const wasOpen = STATE.cmdModal.open;
      STATE.cmdModal.open = false;
      STATE.cmdModal.id = null;
      document.body.style.overflow = '';
      modalEl?.classList.add('hidden');
      if (clearHash && location.hash.startsWith('#cmd=')) {
        history.replaceState(null, '', location.pathname + location.search);
      }
      if (wasOpen && cmdLastFocus && typeof cmdLastFocus.focus === 'function') {
        try { cmdLastFocus.focus(); } catch {}
      }
      cmdLastFocus = null;
    };

    const openCmdModal = (cmdId, pushHash = true) => {
      const c = cmdById[cmdId];
      if (!c || !modalEl) return;
      if (!STATE.cmdModal.open) {
        cmdLastFocus = document.activeElement;
      }
      STATE.cmdModal.open = true;
      STATE.cmdModal.id = c.id;
      if (pushHash) {
        history.replaceState(null, '', `#cmd=${encodeURIComponent(c.id)}`);
      }
      document.getElementById('cmd-modal-group').textContent = c.group || '';
      document.getElementById('cmd-modal-title').textContent = c.name || '';
      document.getElementById('cmd-modal-usage').textContent = c.usage || c.name || '';

      const kpi = c.kpi || {};
      const quickSteps = Array.isArray(c.quick_steps) ? c.quick_steps.filter(Boolean) : [];
      const params = c.params || [];
      const comps = c.components || [];
      const ms = c.modals_storage || {};
      const modalInputs = ms.modal_inputs || [];
      const pitfalls = c.pitfalls || [];
      const related = (c.related || []).map((rid) => cmdById[rid]).filter(Boolean);

      const kpiNum = 1;
      const paramsNum = 2;
      const compsNum = 3;
      const modalNum = modalInputs.length ? 4 : null;
      const pitfallsNum = modalInputs.length ? 5 : 4;
      const relatedNum = modalInputs.length ? 6 : 5;

      const bodyEl = document.getElementById('cmd-modal-body');
      bodyEl.innerHTML = `
        ${quickSteps.length ? `
        <section class="cmd-block cmd-quickstart">
          <h3 class="cmd-block-title">Cách Chơi &amp; Thao Tác Nhanh</h3>
          <ol class="cmd-quickstart-list">
            ${quickSteps.map((step) => `<li>${esc(step)}</li>`).join('')}
          </ol>
        </section>` : ''}

        <p class="cmd-desc-lead">${esc(c.description)}</p>

        <section class="cmd-block">
          <h3 class="cmd-block-title">${kpiNum}. Tóm Tắt Thông Số (KPI)</h3>
          <div class="cmd-kpi-grid">
            <div class="cmd-kpi-cell"><span>Thời Gian Hồi (Cooldown)</span><strong>${esc(kpi.cooldown || 'Tức thì')}</strong></div>
            <div class="cmd-kpi-cell"><span>Giới Hạn / Ngày</span><strong>${esc(kpi.daily_limit || 'Không giới hạn')}</strong></div>
            <div class="cmd-kpi-cell"><span>Chi Phí / Thuế</span><strong>${esc(kpi.cost_tax || 'Miễn phí')}</strong></div>
            <div class="cmd-kpi-cell"><span>Yêu Cầu Mở Khóa</span><strong>${esc(kpi.requirement || 'Mọi Tu Sĩ')}</strong></div>
          </div>
        </section>

        <section class="cmd-block">
          <h3 class="cmd-block-title">${paramsNum}. Tham Số Đầu Vào (${params.length})</h3>
          ${params.length ? `
            <div class="cmd-table-wrap">
              <table class="cmd-table">
                <thead><tr><th>Tên</th><th>Kiểu</th><th>Bắt Buộc</th><th>Mô Tả</th></tr></thead>
                <tbody>
                  ${params.map((pm) => `
                    <tr>
                      <td><code>${esc(pm.name)}</code></td>
                      <td>${esc(pm.type)}</td>
                      <td>${pm.required ? '<span class="cmd-req-yes">Bắt buộc</span>' : '<span class="cmd-req-no">Tùy chọn</span>'}</td>
                      <td>${esc(pm.desc)}</td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>` : '<p class="portal-muted">Lệnh mở giao diện tương tác trực tiếp (0 tham số slash).</p>'}
        </section>

        <section class="cmd-block">
          <h3 class="cmd-block-title">${compsNum}. Nút Bấm &amp; Menu Discord (${comps.length})</h3>
          ${comps.length ? `<div class="dc-pills-list">
            ${comps.map((cp) => `
              <div class="dc-comp-row">
                <div class="dc-comp-left">
                  <span class="dc-pill dc-pill-${esc(cp.style || 'secondary')}">${esc(cp.label)}</span>
                  ${cp.permission ? `<span class="dc-perm-tag">${esc(cp.permission)}</span>` : ''}
                </div>
                <div class="dc-comp-desc">${esc(cp.desc)}</div>
              </div>`).join('')}
          </div>` : '<p class="portal-muted">Phản hồi Embed trực tiếp, không có nút điều khiển phụ.</p>'}
        </section>

        ${modalNum ? `
        <section class="cmd-block">
          <h3 class="cmd-block-title">${modalNum}. Hộp Thoại Nhập Liệu (Modal)</h3>
          <div class="cmd-table-wrap">
            <table class="cmd-table">
              <thead><tr><th>Trường Modal</th><th>Định Dạng</th><th>Mô Tả</th></tr></thead>
              <tbody>${modalInputs.map((mi) => `<tr><td><strong>${esc(mi.field)}</strong></td><td><code>${esc(mi.format)}</code></td><td>${esc(mi.desc)}</td></tr>`).join('')}</tbody>
            </table>
          </div>
        </section>` : ''}

        <section class="cmd-block">
          <h3 class="cmd-block-title">${pitfallsNum}. Lưu Ý &amp; Lỗi Thường Gặp</h3>
          <ul class="cmd-pitfalls">
            ${pitfalls.map((pf) => `<li>${esc(pf)}</li>`).join('') || '<li>Tuân thủ đúng cooldown lệnh trước khi gọi lại.</li>'}
          </ul>
        </section>

        <section class="cmd-block">
          <h3 class="cmd-block-title">${relatedNum}. Lệnh Liên Quan &amp; Cẩm Nang</h3>
          <div class="cmd-related-row">
            ${related.map((rc) => `<button type="button" class="cmd-rel-chip" data-jump-cmd="${esc(rc.id)}">${esc(rc.name)}</button>`).join('')}
            ${c.guide ? `<a class="portal-link" href="..${esc(c.guide)}">Mở Cẩm Nang Chi Tiết</a>` : ''}
          </div>
        </section>
      `;

      bodyEl.scrollTop = 0;
      bodyEl.querySelectorAll('[data-jump-cmd]').forEach((chip) => {
        chip.onclick = () => openCmdModal(chip.dataset.jumpCmd, true);
      });
      modalEl.classList.remove('hidden');
      document.body.style.overflow = 'hidden';
      document.getElementById('cmd-close-btn')?.focus();
    };

    const stepCmdModal = (delta) => {
      const list = STATE.filteredCmds.length ? STATE.filteredCmds : STATE.commands;
      if (!list.length) return;
      const curIdx = list.findIndex((x) => x.id === STATE.cmdModal.id);
      const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + list.length) % list.length;
      openCmdModal(list[nextIdx].id, true);
    };

    document.getElementById('cmd-prev-btn')?.addEventListener('click', () => stepCmdModal(-1));
    document.getElementById('cmd-next-btn')?.addEventListener('click', () => stepCmdModal(1));
    document.getElementById('cmd-close-btn')?.addEventListener('click', () => closeCmdModal(true));
    document.getElementById('cmd-copy-btn')?.addEventListener('click', async () => {
      const c = cmdById[STATE.cmdModal.id];
      await copyTextSafe(c?.usage || c?.name || '');
      showToast('Đã sao chép cú pháp lệnh!');
    });
    document.getElementById('cmd-share-btn')?.addEventListener('click', async () => {
      await copyTextSafe(location.href);
      showToast('Đã sao chép liên kết #cmd!');
    });
    modalEl?.addEventListener('click', (ev) => {
      if (ev.target === modalEl) closeCmdModal(true);
    });
    document.addEventListener('keydown', (ev) => {
      if (!STATE.cmdModal.open) return;
      if (ev.key === 'Escape') {
        closeCmdModal(true);
        return;
      }
      if (ev.key === 'Tab') {
        const focusables = [...modalEl.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el) => el.offsetParent !== null);
        if (focusables.length) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (ev.shiftKey && (document.activeElement === first || !modalEl.contains(document.activeElement))) {
            ev.preventDefault();
            last.focus();
          } else if (!ev.shiftKey && (document.activeElement === last || !modalEl.contains(document.activeElement))) {
            ev.preventDefault();
            first.focus();
          }
        }
        return;
      }
      if (ev.target?.closest?.('input, select, textarea')) return;
      if (ev.key === 'ArrowLeft') stepCmdModal(-1);
      else if (ev.key === 'ArrowRight') stepCmdModal(1);
    });

    const cRoot = document.getElementById('commands-root');
    const summaryEl = document.getElementById('commands-summary');
    const renderCmds = () => {
      if (!cRoot) return;
      const q = normText(document.getElementById('commands-search')?.value || '');
      const g = sel?.value || '';
      const list = cmds.filter((c) => (!g || c.group === g) && (!q || normText(`${c.id} ${c.name} ${c.usage} ${c.description} ${c.group} ${(c.quick_steps || []).join(' ')}`).includes(q)));
      STATE.filteredCmds = list;
      if (summaryEl) {
        summaryEl.innerHTML = `<span>Hiển thị <strong>${list.length}</strong> / <strong>${cmds.length}</strong> lệnh Discord (nhấn thẻ để mở Cách Chơi Nhanh &amp; chi tiết)</span>`;
      }
      cRoot.innerHTML = list.map((c) => `
        <article class="portal-card cmd-card" data-cmd-id="${esc(c.id)}" tabindex="0" role="button" aria-label="Xem chi tiết lệnh ${esc(c.name)}">
          <div class="portal-card-head"><h3><code>${esc(c.name)}</code></h3><span class="portal-badge">${esc(c.group)}</span></div>
          <p class="portal-code-row"><code>${esc(c.usage)}</code> <button type="button" class="btn-ghost btn-sm portal-copy-btn" data-copy="${esc(c.usage)}">Sao chép</button></p>
          <p>${esc(c.description)}</p>
          <div class="cmd-card-foot">
            <span class="cmd-card-hint">Xem Cách Chơi Nhanh (${(c.params || []).length} tham số &bull; ${(c.components || []).length} nút)</span>
            ${c.guide ? `<a class="portal-link" href="..${esc(c.guide)}">Cẩm nang</a>` : ''}
          </div>
        </article>`).join('') || '<p class="portal-muted">Không tìm thấy lệnh phù hợp.</p>';

      cRoot.querySelectorAll('.portal-copy-btn').forEach((btn) => {
        btn.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          await copyTextSafe(btn.dataset.copy || '');
          btn.textContent = 'Đã chép';
          setTimeout(() => { btn.textContent = 'Sao chép'; }, 1200);
        });
      });
      cRoot.querySelectorAll('.portal-link').forEach((a) => {
        a.addEventListener('click', (ev) => ev.stopPropagation());
      });
      cRoot.querySelectorAll('.cmd-card').forEach((card) => {
        card.addEventListener('click', () => openCmdModal(card.dataset.cmdId, true));
        card.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            openCmdModal(card.dataset.cmdId, true);
          }
        });
      });
    };

    const syncHashCmd = () => {
      const m = location.hash.match(/^#cmd=([a-zA-Z0-9_-]+)$/);
      if (m && cmdById[m[1]]) openCmdModal(m[1], false);
      else if (STATE.cmdModal.open) closeCmdModal(false);
    };
    window.addEventListener('hashchange', syncHashCmd);
    document.getElementById('commands-search')?.addEventListener('input', renderCmds);
    sel?.addEventListener('change', renderCmds);
    renderCmds();
    syncHashCmd();
  }
}

boot();
bootPortalExtras().catch((err) => {
  const notice = `<div class="portal-error-box"><strong>Không thể tải dữ liệu trang:</strong> ${esc(err?.message || 'Vui lòng tải lại trang.')}</div>`;
  for (const id of ['guides-root', 'glossary-root', 'commands-root', 'roles-grid', 'frames-grid']) {
    const el = document.getElementById(id);
    if (el && (!el.innerHTML.trim() || el.querySelector('.portal-loading'))) {
      el.innerHTML = notice;
    }
  }
});
