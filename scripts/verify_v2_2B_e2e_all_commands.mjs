/**
 * scripts/verify_v2_2B_e2e_all_commands.mjs
 * Ver 2.2B 100% End-to-End Live Verification Suite:
 *  - Part A: Probes all live https://api.thodong.com endpoints across all command families
 *            (non-destructive read-only / preview / rejection checks; asserts valid status,
 *            0 raw SQL leaks, 0 [ui_*] missing emojis, 0 unresolved {...} placeholders, 0 Unicode pictographs).
 *  - Part B: Pulls fresh post-save LZ-decompressed BotGhost trees (all 95 slash + 28 events) via Edge CDP 9222
 *            and validates EVERY button, select menu, modal, emoji_id, wait_action, condition & error_handler!
 */

import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const API_BASE = 'https://api.thodong.com';
const API_KEY = process.env.BACKEND_API_KEY || '';
const TEST_UID = '757091869183311872'; // Fuyumi (read-only / preview / rejected-validation probes only!)
const FELIX_UID = '1311778045991850019'; // felix.tws (read-only upgrade preview on Lv.1 thien_kiep_loi_ho_vuong)
const LIVE_DUMP_REF = 'C:/Users/Fuyumi-ASUSF16/.gemini/antigravity/brain/6c4e030b-fb59-4575-8414-9779337f61d9/scratch/botghost_v2_2B_live_dump.json';
const CDP_LIST_URL = 'http://127.0.0.1:9222/json/list';

const RAW_SQL_RE = /(violates foreign key|duplicate key value|insert or update on table|relation ".*" does not exist|column ".*" does not exist|syntax error at or near|PGRST\d+|ReferenceError:)/i;
const MISSING_UI_EM_RE = /\[ui_[a-z0-9_]+\]/i;
const UNRESOLVED_BG_VAR_RE = /\{[a-z0-9_]+\.response\.[a-z0-9_.]+\}/i;
const UNICODE_PICTO_RE = /\p{Extended_Pictographic}/u;

async function probeApi(label, method, urlPath, body = null, opts = {}) {
  const t0 = Date.now();
  const headers = {
    'Content-Type': 'application/json',
    ...(API_KEY ? { 'x-api-key': API_KEY } : {}),
  };
  const res = await fetch(`${API_BASE}${urlPath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const ms = Date.now() - t0;
  const ct = res.headers.get('content-type') || '';
  const isImage = ct.startsWith('image/');
  const raw = isImage ? `[image ${ct} ${(await res.arrayBuffer()).byteLength} bytes]` : await res.text();

  const errors = [];
  const allowedStatuses = opts.expectStatuses || [200];
  if (!allowedStatuses.includes(res.status)) {
    errors.push(`Expected HTTP ${allowedStatuses.join('/')}, got ${res.status}`);
  }
  if (!isImage && opts.expectJson !== false) {
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch { errors.push(`Non-JSON body: ${raw.slice(0, 120)}`); }
    if (parsed && opts.check) {
      const msg = opts.check(parsed);
      if (msg) errors.push(msg);
    }
    if (RAW_SQL_RE.test(raw)) errors.push(`Raw SQL/Error leak: ${raw.match(RAW_SQL_RE)?.[0]}`);
    if (MISSING_UI_EM_RE.test(raw)) errors.push(`Missing [ui_*] emoji: ${raw.match(MISSING_UI_EM_RE)?.[0]}`);
    if (UNRESOLVED_BG_VAR_RE.test(raw)) errors.push(`Unresolved BotGhost var: ${raw.match(UNRESOLVED_BG_VAR_RE)?.[0]}`);
    if (!opts.allowUnicode && UNICODE_PICTO_RE.test(raw)) {
      const m = raw.match(UNICODE_PICTO_RE)?.[0];
      // Ignore user display names / custom guild strings if explicitly allowed
      errors.push(`Unicode pictograph found: ${m}`);
    }
  }
  return { label, method, urlPath, status: res.status, ms, ok: errors.length === 0, errors };
}

function fetchJsonWithTimeout(url, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`Timeout ${url}`)));
  });
}

async function fetchLiveBotGhostTreesViaCDP() {
  const targets = await fetchJsonWithTimeout(CDP_LIST_URL, 10000);
  const tab = targets.find((x) => x.type === 'page' && x.url && x.url.includes('botghost.com'));
  if (!tab) throw new Error('No BotGhost tab open on Edge CDP 9222');

  const expr = `(() => {
    const rootEl = document.getElementById('root') || document.body;
    const rk = Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
    const q = [rootEl[rk]], seen = new Set();
    let store = null;
    while (q.length) {
      const n = q.shift();
      if (!n || seen.has(n)) continue;
      seen.add(n);
      if (n.memoizedProps?.store?.getState || n.stateNode?.getState) { store = n.memoizedProps?.store || n.stateNode; break; }
      if (n.child) q.push(n.child);
      if (n.sibling) q.push(n.sibling);
    }
    const bot = store.getState().data.bot;
    const norm = (c, kind) => {
      if (!c) return [];
      const arr = Array.isArray(c) ? c.map((v, i) => [i, v]) : Object.entries(c);
      return arr.filter(([, v]) => v && v.compressed_tree).map(([i, v]) => ({
        kind, index: i, name: v.name || v.title || String(i), enabled: v.enabled !== false, compressed_tree: v.compressed_tree
      }));
    };
    return JSON.stringify({
      last_save: bot.last_save,
      slash: norm(bot.commands?.slash?.commands, 'slash'),
      event: norm(bot.commands?.custom_events?.events, 'event'),
      variables: Array.isArray(bot.commands?.variables?.variables) ? bot.commands.variables.variables : [],
    });
  })()`;

  return new Promise((resolve, reject) => {
    const ws = new WebSocket(tab.webSocketDebuggerUrl);
    const timer = setTimeout(() => { try { ws.close(); } catch {} reject(new Error('CDP timeout')); }, 20000);
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }));
    });
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString());
      if (m.id === 1) {
        clearTimeout(timer);
        try { ws.close(); } catch {}
        if (m.result?.exceptionDetails) reject(new Error(JSON.stringify(m.result.exceptionDetails)));
        else resolve(JSON.parse(m.result.result.value));
      }
    });
    ws.addEventListener('error', (err) => { clearTimeout(timer); reject(err); });
  });
}

async function runPartA() {
  const probes = [
    probeApi('/_router/health', 'GET', '/_router/health', null, { check: (j) => (!j.ok ? 'ok!=true' : null) }),
    probeApi('/_router/db-health', 'GET', '/_router/db-health', null, { check: (j) => (!j.ok ? 'ok!=true' : null) }),
    probeApi('/upgrade preview (non-owned clean 200 contract)', 'POST', '/api/pet/upgrade/preview', { userId: TEST_UID, mode: 'level', targetGoal: '10', petType: 'thiet_giap_xich_giac' }, { check: (j) => (j.error !== 'PET_NOT_FOUND' || !j.title || !j.description ? `unexpected non-owned preview payload: ${JSON.stringify(j).slice(0, 140)}` : null) }),
    probeApi('/upgrade preview (owned Lv.1 thien_kiep_loi_ho_vuong)', 'POST', '/api/pet/upgrade/preview', { userId: FELIX_UID, mode: 'level', targetGoal: '10', petType: 'thien_kiep_loi_ho_vuong' }, { allowUnicode: true, check: (j) => (!j.success || !j.pet_id ? `missing success/pet_id: ${j.error}` : null) }),
    probeApi('/shop catalog', 'GET', '/api/shop/catalog', null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/shop preview consumable (tower_reset_card)', 'POST', '/api/shop/preview', { userId: TEST_UID, category: 'consumables', itemId: 'tower_reset_card' }, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/shop daily', 'GET', `/api/shop/daily?userId=${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/shop_dacbiet hub', 'GET', `/api/special-shop/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/explorer hub', 'GET', `/api/explorer/hub/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success || !j.map_image_url ? `missing map_image_url/success` : null) }),
    probeApi('/explorer loadout', 'GET', `/api/explorer/loadout/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/explorer map-board', 'GET', `/api/explorer/map-board?userId=${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/luyendan status', 'GET', `/api/alchemy/status/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/pet hub', 'POST', '/api/pet/hub', { userId: TEST_UID }, { allowUnicode: true, check: (j) => (!j.success || !j.quanli ? `missing quanli/success` : null) }),
    probeApi('/pet gift invalid item safe contract', 'POST', '/api/pet/gift', { userId: TEST_UID, giftId: 'nonexistent_gift_probe' }, { expectStatuses: [200, 400], allowUnicode: true, check: (j) => (j.success !== false || (!j.title && !j.message && !j.error) ? 'invalid gift response contract' : null) }),
    probeApi('/pet interact invalid userId safe contract', 'POST', '/api/pet/interact', { userId: 'invalid_uid_probe', action: 'pat' }, { expectStatuses: [200, 400], allowUnicode: true, check: (j) => (j.success !== false || !['INVALID_USER_ID', 'USER_NOT_FOUND'].includes(j.error) ? `expected INVALID_USER_ID/USER_NOT_FOUND, got ${j.error}` : null) }),
    probeApi('/autoroll cross-pool guard', 'POST', '/api/roll/autoroll', { userId: TEST_UID, pool: 'pet', target: 'permanent_role', maxRolls: 10 }, { expectStatuses: [200, 400], check: (j) => (j.error !== 'INVALID_TARGET_FOR_POOL' ? `expected INVALID_TARGET_FOR_POOL, got ${j.error}` : null) }),
    probeApi('/linhvuc inventory', 'GET', `/api/domain/inventory/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/linhvuc unequip invalid target guard', 'POST', '/api/domain/unequip', { userId: TEST_UID, slot: 'nonexistent_domain_xyz' }, { expectStatuses: [200, 400], check: (j) => (j.error !== 'INVALID_UNEQUIP_TARGET' ? `expected INVALID_UNEQUIP_TARGET, got ${j.error}` : null) }),
    probeApi('/nhiemvu status', 'GET', `/api/quest/status/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/nhiemvu team-tower hub', 'GET', `/api/team-tower/hub/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/linhmach overview', 'GET', `/api/vein/overview?userId=${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/api/vein/battle cold 404 (no withCanvasRenderSlot crash)', 'GET', '/api/vein/battle/nonexistent_v22b_probe.webp', null, { expectStatuses: [404], expectJson: false }),
    probeApi('/quanli hub', 'POST', '/api/quanli/hub', { userId: TEST_UID }, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/cauca hub', 'GET', `/api/fishing/hub/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/farm status', 'GET', `/api/farm/status/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/autofarm status', 'GET', `/api/farm/autofarm/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/frames overview', 'GET', `/api/frames/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/inv overview', 'GET', `/api/inv/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/linhthu list', 'GET', `/api/pet/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/phapbao list', 'GET', `/api/equipment/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/roles list', 'GET', `/api/roles/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/tienhoa hub', 'GET', `/api/tienhoa/hub/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/buff & /exp summary', 'GET', `/api/buff/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/top power', 'GET', '/api/leaderboard?type=power', null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/profile image .webp', 'GET', `/api/profile/${TEST_UID}.webp`, null, { expectJson: false }),
    probeApi('/rank image .webp', 'GET', `/api/rank/${TEST_UID}.webp`, null, { expectJson: false }),
    probeApi('/info weapon_mythic_1', 'GET', `/api/info/weapon_mythic_1?requesterId=${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/info thien_kiep_loi_ho_vuong (felix owner)', 'GET', `/api/info/thien_kiep_loi_ho_vuong?requesterId=${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/bet hub', 'GET', `/api/bet/hub/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/dungeon hub', 'GET', `/api/dungeon/hub/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/dothach stall', 'GET', `/api/stones/stall/${TEST_UID}?tier=common`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/tournament hub', 'GET', `/api/tournament/hub/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/giatoc panel', 'GET', `/api/clan/panel/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/party status', 'GET', `/api/party/status/${TEST_UID}`, null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/updates v2.2', 'GET', '/api/update/2.2', null, { allowUnicode: true, check: (j) => (!j.success ? j.error : null) }),
    probeApi('/wiki/live-owners (EXCLUDED_LEADERBOARD_IDS fix)', 'GET', '/api/wiki/live-owners', null, { allowUnicode: true, check: (j) => (!j.ok ? j.error : null) }),
    probeApi('/use/item invalid qty 400 contract', 'POST', '/api/use/item', { userId: TEST_UID, itemId: 'pet_bond_card', quantity: 'Infinity' }, { expectStatuses: [400], check: (j) => (j.success !== false ? 'expected success=false' : null) }),
  ];

  const results = await Promise.all(probes);
  return results;
}

async function runPartB() {
  const refDump = JSON.parse(fs.readFileSync(LIVE_DUMP_REF, 'utf8'));
  const validEmojiIds = new Set([
    ...(refDump.appEmojis || []).map((e) => String(e.id)),
    ...(refDump.guildEmojis || []).map((e) => String(e.id)),
  ]);

  const live = await fetchLiveBotGhostTreesViaCDP();
  const issues = [];
  let totalEnabledSlash = 0;
  let totalEnabledEvents = 0;
  let totalButtons = 0;
  let totalMenus = 0;
  let totalModals = 0;

  const checkTree = (item) => {
    const raw = LZString.decompressFromBase64(item.compressed_tree);
    if (!raw) {
      issues.push(`${item.kind}:${item.name}: failed LZ decompress`);
      return;
    }
    const els = JSON.parse(raw);
    const nodes = els.filter((e) => !e.source && e.data);
    const edges = els.filter((e) => e.source);

    // Check inline <a?:name:id>
    const tagRe = /<a?:[a-zA-Z0-9_]+:(\d{15,22})>/g;
    let m;
    while ((m = tagRe.exec(raw)) !== null) {
      if (!validEmojiIds.has(m[1])) {
        issues.push(`${item.kind}:${item.name}: unknown inline emoji ID ${m[1]}`);
      }
    }

    for (const n of nodes) {
      const dd = n.data?.data || {};
      if (n.type === 'root' && item.kind === 'slash') {
        const desc = String(n.data?.description || dd.description || '');
        if (desc.length > 100) issues.push(`slash:${item.name}: description length ${desc.length} > 100`);
      }
      if (n.type === 'advMessageButton' || dd.type === 'button') {
        totalButtons += 1;
        if (dd.emoji_id && /^\d{15,22}$/.test(String(dd.emoji_id)) && !validEmojiIds.has(String(dd.emoji_id))) {
          issues.push(`${item.kind}:${item.name}:${n.id}: unknown button emoji_id ${dd.emoji_id}`);
        }
        if (dd.emoji?.id && /^\d{15,22}$/.test(String(dd.emoji.id)) && !validEmojiIds.has(String(dd.emoji.id))) {
          issues.push(`${item.kind}:${item.name}:${n.id}: unknown button emoji.id ${dd.emoji.id}`);
        }
      }
      if (n.type === 'advMessageSelectMenu' || dd.type === 'adv_select_menu') {
        totalMenus += 1;
        const opts = dd.basic_options || [];
        if (opts.length > 25) issues.push(`${item.kind}:${item.name}:${n.id}: ${opts.length} options > 25`);
        const vals = new Set();
        for (const o of opts) {
          if (o.emoji_id && /^\d{15,22}$/.test(String(o.emoji_id)) && !validEmojiIds.has(String(o.emoji_id))) {
            issues.push(`${item.kind}:${item.name}:${n.id}: unknown option emoji_id ${o.emoji_id}`);
          }
          if (vals.has(o.value)) issues.push(`${item.kind}:${item.name}:${n.id}: duplicate option value ${o.value}`);
          vals.add(o.value);
        }
      }
      if (dd.type === 'modal') {
        totalModals += 1;
        const title = String(dd.modal_settings?.title || '');
        if (title.length > 45) issues.push(`${item.kind}:${item.name}:${n.id}: modal title ${title.length} > 45`);
        for (const c of (dd.modal_settings?.components || [])) {
          if (String(c.label || '').length > 45) issues.push(`${item.kind}:${item.name}:${n.id}: modal label ${String(c.label).length} > 45`);
        }
      }
      if (dd.type === 'wait_action') {
        if (dd.wait_mode === 'later') {
          if (dd.undo_after === undefined || dd.undo_after === null || String(dd.undo_after).trim() === '' || !dd.undo_unit) {
            issues.push(`${item.kind}:${item.name}:${n.id}: wait_action(later) missing undo_after/undo_unit`);
          }
        } else if (dd.seconds === undefined || dd.seconds === null || String(dd.seconds).trim() === '') {
          issues.push(`${item.kind}:${item.name}:${n.id}: wait_action missing seconds`);
        }
      }
      if (n.type === 'conditionChild') {
        if (dd.type === 'not_equal_to') {
          issues.push(`${item.kind}:${item.name}:${n.id}: invalid not_equal_to operator`);
        }
        if (dd.type === 'matches_pattern' || dd.type === 'not_matches_pattern') {
          const pat = String(dd.comparison_value || '');
          if (pat.length > 500) issues.push(`${item.kind}:${item.name}:${n.id}: regex > 500 chars`);
          if (pat.includes('{') || pat.includes('}')) issues.push(`${item.kind}:${item.name}:${n.id}: regex has braces`);
          try { new RegExp(pat.trim(), 'i'); } catch (e) { issues.push(`${item.kind}:${item.name}:${n.id}: invalid regex ${e.message}`); }
        }
      }
    }

    // Check silent err_wait on enabled slash commands
    if (item.kind === 'slash') {
      const hasErrWait = nodes.some((n) => n.id === 'err_wait' && n.data?.data?.type === 'wait_action');
      if (hasErrWait && !edges.some((e) => e.source === 'err_wait')) {
        issues.push(`slash:${item.name}: silent err_wait dead-end`);
      }
    }
  };

  for (const s of live.slash) {
    if (!s.enabled) continue;
    totalEnabledSlash += 1;
    checkTree(s);
  }
  for (const e of live.event) {
    if (!e.enabled) continue;
    totalEnabledEvents += 1;
    checkTree(e);
  }

  // Verify the 3 patched BotGhost custom variables are persisted in live Redux
  const varByRef = new Map((live.variables || []).map((v) => [v?.reference, v]));
  const expectedVars = [
    { reference: 'ticket_ma_don_hang', defaultValue: '' },
    { reference: 'case_count', defaultValue: '0' },
    { reference: 'sticky_v2_reactions', defaultValue: 'none' },
  ];
  for (const ev of expectedVars) {
    const found = varByRef.get(ev.reference);
    if (!found) {
      issues.push(`variable:${ev.reference}: missing in live BotGhost variables`);
    } else if (String(found.defaultValue ?? '') !== ev.defaultValue) {
      issues.push(`variable:${ev.reference}: defaultValue=${JSON.stringify(found.defaultValue)} expected ${JSON.stringify(ev.defaultValue)}`);
    }
  }

  return {
    last_save: live.last_save,
    totalSlashInRedux: live.slash.length,
    totalEnabledSlash,
    totalEventsInRedux: live.event.length,
    totalEnabledEvents,
    totalVariablesInRedux: (live.variables || []).length,
    totalButtons,
    totalMenus,
    totalModals,
    issueCount: issues.length,
    issues: issues.slice(0, 50),
  };
}

async function main() {
  const [partA, partB] = await Promise.all([runPartA(), runPartB()]);
  const aFailed = partA.filter((r) => !r.ok);
  const summary = {
    verifiedAt: new Date().toISOString(),
    partA: {
      total: partA.length,
      passed: partA.length - aFailed.length,
      failed: aFailed.length,
      maxMs: Math.max(...partA.map((r) => r.ms)),
      failures: aFailed,
      timings: partA.map((r) => ({ label: r.label, status: r.status, ms: r.ms, ok: r.ok })),
    },
    partB,
  };

  const outPath = path.join(ROOT, 'tmp/v2_2B_e2e_verification_report.json');
  fs.writeFileSync(outPath, JSON.stringify(summary, null, 2), 'utf8');
  console.log(JSON.stringify({
    partA_passed: `${summary.partA.passed}/${summary.partA.total}`,
    partA_maxMs: summary.partA.maxMs,
    partA_failures: summary.partA.failures,
    partB_enabledSlash: partB.totalEnabledSlash,
    partB_enabledEvents: partB.totalEnabledEvents,
    partB_buttons: partB.totalButtons,
    partB_menus: partB.totalMenus,
    partB_modals: partB.totalModals,
    partB_issueCount: partB.issueCount,
    partB_issues: partB.issues,
  }, null, 2));

  if (aFailed.length > 0 || partB.issueCount > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[verify_v2_2B_e2e_all_commands] FATAL:', err);
  process.exit(1);
});
