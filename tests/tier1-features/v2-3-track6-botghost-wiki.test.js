import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import {
  EMOJI_IDS,
  POND_FEED_SHOP_OPTIONS,
  patchCaucaPondTree,
  patchExchangeFishTree,
  patchShopPondFeedsTree,
  assertStrictWave5BGraph,
  buildPatchedWave5BFromInventory,
} from '../../scripts/deploy_v2_3_pond_and_exchange_botghost.mjs';
import { buildCaucaV22Command } from '../../scripts/deploy_v2_2_wave4_botghost.mjs';
import { verifyWikiManifestParity } from '../../scripts/sync_discord_and_wiki.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

function loadBackupInventory() {
  const backupPath = path.join(ROOT, 'tmp', 'botghost_v2_2B_pre_apply_backup.json');
  assert.equal(fs.existsSync(backupPath), true, `Missing BotGhost backup at ${backupPath}`);
  return JSON.parse(fs.readFileSync(backupPath, 'utf8'));
}

test('1. Offline Wave 5B BotGhost patcher (/cauca, /exchange, /shop) validates cleanly & stays idempotent', () => {
  const inventory = loadBackupInventory();
  const plan = buildPatchedWave5BFromInventory(inventory);

  assert.equal(plan.ok, true, `Wave 5B plan errors: ${JSON.stringify(plan.errors)}`);
  assert.equal(plan.errors.length, 0);

  // /cauca checks
  const cc = plan.commands.cauca;
  assert.ok(cc, 'Missing /cauca plan');
  assert.equal(cc.idempotent, true, '/cauca patcher must be idempotent');
  assert.ok(cc.afterCount < 250, `/cauca element count ${cc.afterCount} must be < 250`);
  assert.equal(cc.elements.some((e) => e.id === 'cc_btn_web' || e.id === 'ql_btn_web'), false, '/cauca must not have cc_btn_web/ql_btn_web');

  const ccById = new Map(cc.elements.map((e) => [e.id, e]));
  const pondBtn = ccById.get('cc_btn_pond_hub');
  assert.ok(pondBtn, 'Missing cc_btn_pond_hub on /cauca Row 4');
  assert.equal(String(pondBtn.data?.data?.row), '4');
  assert.equal(String(pondBtn.data?.data?.weight), '2');
  assert.equal(String(ccById.get('cc_btn_sell_all')?.data?.data?.weight), '4');
  assert.equal(String(ccById.get('cc_btn_sell_one')?.data?.data?.weight), '3');
  assert.equal(String(ccById.get('cc_btn_refresh')?.data?.data?.weight), '1');

  const pondHubApi = ccById.get('cc_pond_hub_api');
  assert.equal(pondHubApi?.data?.data?.name, 'cc_pond_hub_res');
  assert.match(String(pondHubApi?.data?.data?.request_options?.url || ''), /\/api\/fishing\/pond\/hub\/\{user_id\}/);
  const pondHubMsg = ccById.get('cc_pond_hub_msg');
  assert.equal(pondHubMsg?.data?.data?.message?.embeds?.[0]?.image?.url, '{cc_pond_hub_res.response.image_url}');

  for (const reqId of [
    'cc_pond_sel_feed',
    'cc_pond_mod_feed',
    'cc_pond_feed_api',
    'cc_pond_btn_stock',
    'cc_pond_mod_stock',
    'cc_pond_stock_api',
    'cc_pond_btn_harvest',
    'cc_pond_harvest_api',
    'cc_pond_btn_unlock',
    'cc_pond_unlock_api',
    'cc_pond_btn_clear',
    'cc_pond_mod_clear',
    'cc_pond_clear_api',
    'cc_pond_btn_ex',
    'cc_pond_ex_api',
    'cc_pond_ex_btn_lt',
    'cc_pond_ex_lt_api',
    'cc_pond_btn_refresh',
    'cc_pond_ref_api',
  ]) {
    assert.ok(ccById.has(reqId), `Missing Pond node ${reqId} in /cauca`);
  }

  // Zero .response.message on non-cc_u* embeds in /cauca
  const ccMainEmbeds = cc.elements.filter(
    (e) => e.type === 'action' && e.data?.data?.type === 'advanced_message' && !String(e.id || '').startsWith('cc_u'),
  );
  assert.equal(JSON.stringify(ccMainEmbeds).includes('.response.message'), false, '/cauca embeds must bind .response.description');

  // /exchange checks
  const ex = plan.commands.exchange;
  assert.ok(ex, 'Missing /exchange plan');
  assert.equal(ex.idempotent, true, '/exchange patcher must be idempotent');
  const exById = new Map(ex.elements.map((e) => [e.id, e]));
  const optHanhDong = exById.get('opt_hanh_dong');
  assert.deepEqual(optHanhDong?.data?.data?.choices, ['list', 'buy', 'fish']);
  assert.ok(exById.has('ex_mode_fish'), 'Missing ex_mode_fish condition child');
  assert.ok(exById.has('ex_btn_fish_hub'), 'Missing Row 2 ex_btn_fish_hub on ex_l_edit');
  assert.equal(String(exById.get('ex_btn_fish_hub')?.data?.data?.row), '2');
  assert.ok(exById.has('ex_fish_hub_api') && exById.has('exf_gate') && exById.has('ex_fish_hub_msg'));
  assert.ok(exById.has('ex_fish_btn_sell_lt') && exById.has('ex_fish_btn_sell_np') && exById.has('ex_fish_btn_sell_one'));
  assert.ok(exById.has('ex_fish_mod_one') && exById.has('ex_fish_one_api'));

  // /shop checks
  const sh = plan.commands.shop;
  assert.ok(sh, 'Missing /shop plan');
  assert.equal(sh.idempotent, true, '/shop patcher must be idempotent');
  const shById = new Map(sh.elements.map((e) => [e.id, e]));
  for (const selId of ['sel_shop_cons', 'sel_shop_cons_2', 'sel_shop_cons_leaf']) {
    const sel = shById.get(selId);
    const opts = sel?.data?.data?.basic_options || [];
    assert.equal(opts.length, 20, `${selId} must have 20 options (17 + 3 fish feeds), got ${opts.length}`);
    assert.ok(opts.length <= 25, `${selId} exceeds Discord 25-option cap`);
    for (const expectedOpt of POND_FEED_SHOP_OPTIONS) {
      const found = opts.find((o) => o.value === expectedOpt.value);
      assert.ok(found, `${selId} missing ${expectedOpt.value}`);
      assert.equal(String(found.emoji_id), EMOJI_IDS[expectedOpt.value], `${selId} wrong emoji_id for ${expectedOpt.value}`);
    }
  }
  for (const msgId of ['msg_shop_cons', 'msg_shop_cons_2', 'shop_cons_leaf_msg']) {
    const embed = shById.get(msgId)?.data?.data?.message?.embeds?.[0];
    assert.ok(embed, `Missing embed on ${msgId}`);
    assert.ok(String(embed.title || '').includes('(20 MÓN)'), `${msgId} title should show (20 MÓN)`);
    assert.ok(String(embed.description || '').includes('Cám Linh Thảo'), `${msgId} missing Cám Linh Thảo`);
    assert.ok(String(embed.description || '').includes('Tiên Tảo Dưỡng Ngư'), `${msgId} missing Tiên Tảo Dưỡng Ngư`);
    assert.ok(String(embed.description || '').includes('Hồng Mông Long Tủy Hoàn'), `${msgId} missing Hồng Mông Long Tủy Hoàn`);
    assert.ok(String(embed.description || '').length <= 4096, `${msgId} description exceeds 4096`);
  }

  // Zero Unicode pictographs across all 3 patched command graphs
  const pictographRe = /(?:\p{Extended_Pictographic}|\uFE0F)/u;
  for (const cmdName of ['cauca', 'exchange', 'shop']) {
    assert.equal(
      pictographRe.test(JSON.stringify(plan.commands[cmdName].elements)),
      false,
      `Unicode pictograph leaked into /${cmdName}`,
    );
  }
});

test('2. buildCaucaV22Command() generator matches Wave 5B Pond Hub spec cleanly (< 250 els, zero cc_btn_web)', () => {
  const cmd = buildCaucaV22Command();
  assert.equal(cmd.name, 'cauca');
  assert.ok(cmd.elements.length < 250, `Generator /cauca element count ${cmd.elements.length} must be < 250`);
  assert.equal(cmd.elements.some((e) => e.id === 'cc_btn_web'), false);
  assert.ok(cmd.elements.some((e) => e.id === 'cc_btn_pond_hub' && String(e.data?.data?.row) === '4'));

  const secondPass = patchCaucaPondTree(cmd.elements);
  assert.equal(secondPass.changed, false, 'Generated /cauca must already include identical Wave 5B Pond Hub');

  const val = assertStrictWave5BGraph(cmd.elements, 'generator:cauca');
  assert.equal(val.ok, true, `Generator validation errors: ${JSON.stringify(val.errors)}`);
});

test('3. Web Wiki /cauca/, fishing.json, commands.json & R2 Manifest Parity pass cleanly without premature sync:assets', () => {
  const buildScriptSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'build_sumi_wiki.mjs'), 'utf8');
  assert.ok(
    buildScriptSrc.includes("'assets/cdn_webp/banner_fish_pond.webp'"),
    "build_sumi_wiki.mjs must reference 'assets/cdn_webp/banner_fish_pond.webp' cleanly via resolveR2",
  );
  assert.match(
    buildScriptSrc,
    /resolveR2\(\s*['"]assets\/cdn_webp\/banner_fish_pond\.webp['"]/,
    'banner_fish_pond.webp must go through resolveR2()',
  );

  const fishingJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'sumi-wiki', 'data', 'fishing.json'), 'utf8'));
  assert.ok(fishingJson.pond, 'fishing.json missing pond object');
  assert.equal(fishingJson.pond.max_slots, 8);
  assert.equal(fishingJson.pond.starter_free_slots, 2);
  assert.equal(fishingJson.pond.min_level, 10);
  assert.ok(fishingJson.pond.banner_url.startsWith('https://cdn.thodong.com/'), 'pond banner_url must be resolved R2 CDN URL');
  assert.equal(fishingJson.pond.slot_unlocks.length, 8);
  assert.equal(fishingJson.pond.feeds.length, 3);
  assert.deepEqual(
    fishingJson.pond.feeds.map((f) => ({ id: f.item_id, price: f.price_lt })),
    [
      { id: 'fish_feed_basic', price: 165 },
      { id: 'fish_feed_spirit', price: 475 },
      { id: 'fish_feed_mythic', price: 950 },
    ],
  );
  assert.equal(fishingJson.pond.acclimation.initial_pct, 40);
  assert.equal(fishingJson.pond.acclimation.recover_pct_per_day, 30);
  assert.equal(fishingJson.pond.starvation.grace_hours, 48);
  assert.equal(fishingJson.pond.starvation.decay_pct_per_day, 25);
  assert.equal(fishingJson.pond.starvation.has_vacation_mode, false);
  assert.equal(fishingJson.pond.exchange.daily_lt_hard_cap, 17800);
  assert.equal(fishingJson.pond.exchange.daily_np_hard_cap, 120);
  assert.equal(fishingJson.pond.exchange.lt_sell_mult, 1.65);
  assert.ok(fishingJson.pond.exchange.price_preview.length >= 5);

  const caucaHtml = fs.readFileSync(path.join(ROOT, 'sumi-wiki', 'cauca', 'index.html'), 'utf8');
  assert.ok(caucaHtml.includes('id="cauca-pond-section"'), '/cauca/index.html missing #cauca-pond-section');
  assert.ok(caucaHtml.includes('id="cauca-pond"'), '/cauca/index.html missing #cauca-pond');
  assert.ok(caucaHtml.includes('Linh Ngư Trì'), '/cauca/index.html missing Linh Ngư Trì title');
  assert.ok(caucaHtml.includes('/exchange fish'), '/cauca/index.html missing /exchange fish');

  const commandsJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'sumi-wiki', 'data', 'commands.json'), 'utf8'));
  const quanliCmd = commandsJson.commands.find((c) => c.id === 'quanli');
  const caucaCmd = commandsJson.commands.find((c) => c.id === 'cauca');
  const exchangeCmd = commandsJson.commands.find((c) => c.id === 'exchange');
  const shopCmd = commandsJson.commands.find((c) => c.id === 'shop');

  assert.equal(quanliCmd.components.some((c) => c.label.includes('Web Wiki /quanli')), false, '/quanli still has stale Web Wiki link button');
  assert.equal(caucaCmd.components.some((c) => c.label.includes('Web Ngư Phổ /cauca')), false, '/cauca still has stale Web Ngư Phổ link button');
  assert.ok(caucaCmd.components.some((c) => c.label.includes('Hồ Nuôi Cá (8 Ô)')), '/cauca commands.json missing Pond Hub');
  assert.equal(caucaCmd.modals_storage.modal_inputs.length, 6);
  assert.match(exchangeCmd.params.find((p) => p.name === 'hanh_dong')?.desc || '', /\bfish\b/);
  assert.match(JSON.stringify(exchangeCmd), /17\.800 LT/);
  assert.match(JSON.stringify(exchangeCmd), /120 Ngư Phù/);
  assert.match(JSON.stringify(shopCmd), /20 Vật Phẩm Tiêu Hao/);
  assert.match(JSON.stringify(shopCmd), /Cám Linh Thảo 165 LT/);

  const r2Manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'config', 'r2_manifest.json'), 'utf8'));
  const parity = verifyWikiManifestParity(r2Manifest);
  assert.equal(parity.ok, true, `Wiki R2 parity mismatches: ${JSON.stringify(parity.mismatches.slice(0, 5))}`);
});

test('4. Wiki VM renderCaucaPage() renders Section 7 #cauca-pond cleanly with zero undefined/NaN or broken empty img tags', async () => {
  const appCode = fs.readFileSync(path.join(ROOT, 'sumi-wiki', 'app.js'), 'utf8');
  const fishingJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'sumi-wiki', 'data', 'fishing.json'), 'utf8'));

  const ids = [
    'cauca-hero', 'cauca-tools', 'cauca-grounds', 'cauca-rods', 'cauca-baits',
    'fish-summary', 'fish-grid', 'cauca-bosses', 'cauca-aquarium', 'cauca-dishes', 'cauca-pond',
  ];
  const makeNode = (id) => ({
    id,
    innerHTML: '',
    value: '',
    textContent: '',
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {} },
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener() {},
  });
  const nodes = new Map(ids.map((id) => [id, makeNode(id)]));
  const sandbox = {
    console,
    URLSearchParams,
    encodeURIComponent,
    decodeURIComponent,
    fetch: async (url) => {
      const s = String(url || '');
      if (s.includes('fishing.json')) return { ok: true, status: 200, json: async () => fishingJson };
      if (s.includes('meta_icons.json')) return { ok: true, status: 200, json: async () => ({ ui: {}, tiers: {} }) };
      return { ok: true, status: 200, json: async () => ({ authenticated: false, configured: false }) };
    },
    location: { pathname: '/cauca/', search: '', href: 'https://wiki.thodong.com/cauca/' },
    history: { replaceState() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: {
      body: { dataset: { portalPage: 'cauca' } },
      getElementById: (id) => nodes.get(id) || null,
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener() {},
    },
    window: null,
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(
    `${appCode}\nglobalThis.__wave5bTest = { STATE, renderCaucaPage };`,
    ctx,
  );
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 20));
  ctx.__wave5bTest.STATE.icons = { ui: {}, tiers: {} };
  ctx.__wave5bTest.STATE.fishing = fishingJson;
  ctx.__wave5bTest.renderCaucaPage(fishingJson);

  const pondHtml = nodes.get('cauca-pond').innerHTML;
  assert.ok(pondHtml.includes('Cám Linh Thảo'), 'Missing Cám Linh Thảo in rendered #cauca-pond');
  assert.ok(pondHtml.includes('Tiên Tảo Dưỡng Ngư'), 'Missing Tiên Tảo Dưỡng Ngư in rendered #cauca-pond');
  assert.ok(pondHtml.includes('Hồng Mông Long Tủy Hoàn'), 'Missing Hồng Mông Long Tủy Hoàn in rendered #cauca-pond');
  assert.ok(pondHtml.includes('165 LT') && pondHtml.includes('475 LT') && pondHtml.includes('950 LT'));
  assert.ok(pondHtml.includes('17.800 LT') && pondHtml.includes('120 Ngư Phù'));
  assert.ok(pondHtml.includes('Ô #1') && pondHtml.includes('Ô #8'));
  assert.equal(/undefined|NaN/.test(pondHtml), false, 'Rendered #cauca-pond must not contain undefined or NaN');
  assert.equal(/src=""/.test(pondHtml), false, 'Rendered #cauca-pond must never emit empty src="" attributes');
});
