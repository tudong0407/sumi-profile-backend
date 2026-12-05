/**
 * scripts/fix_consumable_cutouts_and_emojis.mjs
 *
 * 1. Installs the visually-verified 512x512 RGBA transparent WebP cutouts
 *    (alpha === 0 on all 4 corners) into their existing assets/ locations:
 *      - assets/items/{food_survival_pill,food_yield_tea,food_speed_fruit,explorer_revive_elixir,enchant_stone_absolute}.webp
 *      - assets/shop/{food_survival_pill,food_yield_tea,food_speed_fruit,explorer_revive_elixir,enchant_stone_absolute}.webp
 *      - assets/alchemy/{pill_ess_1,pill_ess_2}.webp
 *      - assets/shop/{potion_luck_minor,potion_luck_major,potion_luck_supreme}.webp
 * 2. Replaces ONLY the 7 opaque Discord Application Emojis (Bot 916469360401453067)
 *    via Edge CDP (127.0.0.1:9222) using /api/dashboard/test_api_action:
 *      DELETE old emoji -> 1.2s pace -> POST new 128x128 RGBA PNG -> 1.2s pace
 * 3. Updates ONLY those 7 entries in src/config/custom_emojis.json.
 * 4. Verifies all 7 new Discord CDN emoji URLs return HTTP 200 OK with
 *    cornerAlphas === [0, 0, 0, 0].
 *
 * Usage:
 *   node scripts/fix_consumable_cutouts_and_emojis.mjs [--source-dir <dir>]
 *   node scripts/fix_consumable_cutouts_and_emojis.mjs --install-only [--source-dir <dir>]
 *   node scripts/fix_consumable_cutouts_and_emojis.mjs --upload-only
 *   node scripts/fix_consumable_cutouts_and_emojis.mjs --verify-only
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createCanvas, loadImage } from '@napi-rs/canvas';

globalThis.WebSocket = WebSocket;

const BOT_ID = '916469360401453067';
const CDP_URL = 'http://127.0.0.1:9222/json/list';
const PACE_MS = 1200;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(__dirname, '..');
const PREVIEW_DIR = path.join(BACKEND_ROOT, 'tmp', 'cutout_preview');
const EMOJI_JSON_PATH = path.join(BACKEND_ROOT, 'src', 'config', 'custom_emojis.json');

const LOCAL_ASSET_TARGETS = [
  { id: 'food_survival_pill', dests: ['assets/items/food_survival_pill.webp', 'assets/shop/food_survival_pill.webp'] },
  { id: 'food_yield_tea', dests: ['assets/items/food_yield_tea.webp', 'assets/shop/food_yield_tea.webp'] },
  { id: 'food_speed_fruit', dests: ['assets/items/food_speed_fruit.webp', 'assets/shop/food_speed_fruit.webp'] },
  { id: 'explorer_revive_elixir', dests: ['assets/items/explorer_revive_elixir.webp', 'assets/shop/explorer_revive_elixir.webp'] },
  { id: 'enchant_stone_absolute', dests: ['assets/items/enchant_stone_absolute.webp', 'assets/shop/enchant_stone_absolute.webp'] },
  { id: 'pill_ess_1', dests: ['assets/alchemy/pill_ess_1.webp'] },
  { id: 'pill_ess_2', dests: ['assets/alchemy/pill_ess_2.webp'] },
  { id: 'potion_luck_minor', dests: ['assets/shop/potion_luck_minor.webp'] },
  { id: 'potion_luck_major', dests: ['assets/shop/potion_luck_major.webp'] },
  { id: 'potion_luck_supreme', dests: ['assets/shop/potion_luck_supreme.webp'] },
];

const DISCORD_EMOJI_TARGETS = [
  { id: 'food_survival_pill', expectedOldId: '1573965871087485050', assetRel: 'assets/items/food_survival_pill.webp' },
  { id: 'food_yield_tea', expectedOldId: '1573965883770933279', assetRel: 'assets/items/food_yield_tea.webp' },
  { id: 'food_speed_fruit', expectedOldId: '1573965895422705744', assetRel: 'assets/items/food_speed_fruit.webp' },
  { id: 'explorer_revive_elixir', expectedOldId: '1573965904960688160', assetRel: 'assets/items/explorer_revive_elixir.webp' },
  { id: 'enchant_stone_absolute', expectedOldId: '1573965916776046642', assetRel: 'assets/items/enchant_stone_absolute.webp' },
  { id: 'pill_ess_1', expectedOldId: '1575068934372069426', assetRel: 'assets/alchemy/pill_ess_1.webp' },
  { id: 'pill_ess_2', expectedOldId: '1575068949819953252', assetRel: 'assets/alchemy/pill_ess_2.webp' },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function inspectAlphaMetricsFromBuffer(buf) {
  const img = await loadImage(buf);
  const w = img.width;
  const h = img.height;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const alphaAt = (x, y) => data[(y * w + x) * 4 + 3];
  let borderMaxAlpha = 0;
  for (let x = 0; x < w; x += 1) {
    borderMaxAlpha = Math.max(borderMaxAlpha, alphaAt(x, 0), alphaAt(x, h - 1));
  }
  for (let y = 0; y < h; y += 1) {
    borderMaxAlpha = Math.max(borderMaxAlpha, alphaAt(0, y), alphaAt(w - 1, y));
  }
  return {
    width: w,
    height: h,
    cornerAlphas: [
      alphaAt(0, 0),
      alphaAt(w - 1, 0),
      alphaAt(0, h - 1),
      alphaAt(w - 1, h - 1),
    ],
    borderMaxAlpha,
  };
}

async function renderEmojiPng128(srcPath) {
  const img = await loadImage(srcPath);
  const size = 128;
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  const scale = Math.min(size / img.width, size / img.height);
  const dw = Math.round(img.width * scale);
  const dh = Math.round(img.height * scale);
  const dx = Math.floor((size - dw) / 2);
  const dy = Math.floor((size - dh) / 2);
  ctx.drawImage(img, dx, dy, dw, dh);
  let buf = canvas.toBuffer('image/png');
  if (buf.length >= 262144) {
    const c96 = createCanvas(96, 96);
    const ctx96 = c96.getContext('2d');
    ctx96.drawImage(canvas, 0, 0, 96, 96);
    buf = c96.toBuffer('image/png');
  }
  const metrics = await inspectAlphaMetricsFromBuffer(buf);
  if (!metrics.cornerAlphas.every((a) => a === 0) || metrics.borderMaxAlpha !== 0) {
    throw new Error(`Refusing to upload non-transparent emoji for ${srcPath}: cornerAlphas=${JSON.stringify(metrics.cornerAlphas)}, borderMaxAlpha=${metrics.borderMaxAlpha}`);
  }
  return { buf, ...metrics };
}

async function verifyLocalCutouts() {
  const report = [];
  let allOk = true;
  for (const entry of LOCAL_ASSET_TARGETS) {
    const hashes = new Set();
    for (const rel of entry.dests) {
      const dstAbs = path.join(BACKEND_ROOT, rel);
      const exists = fs.existsSync(dstAbs);
      if (!exists) {
        allOk = false;
        report.push({ id: entry.id, path: rel, exists: false, ok: false });
        continue;
      }
      const buf = fs.readFileSync(dstAbs);
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);
      hashes.add(sha256);
      const metrics = await inspectAlphaMetricsFromBuffer(buf);
      const ok = metrics.width === 512
        && metrics.height === 512
        && metrics.cornerAlphas.every((a) => a === 0)
        && metrics.borderMaxAlpha === 0;
      if (!ok) allOk = false;
      report.push({
        id: entry.id,
        path: rel,
        bytes: buf.length,
        sha256,
        size: `${metrics.width}x${metrics.height}`,
        cornerAlphas: metrics.cornerAlphas,
        borderMaxAlpha: metrics.borderMaxAlpha,
        ok,
      });
    }
    if (hashes.size > 1) {
      allOk = false;
      for (const row of report.filter((r) => r.id === entry.id)) {
        row.ok = false;
        row.parityMismatch = true;
      }
    }
  }
  console.log(JSON.stringify({ step: 'verify_local_cutouts', count: report.length, allOk, report }, null, 2));
  return { allOk, report };
}

async function installLocalCutouts(explicitSourceDir = null) {
  const sourceDir = explicitSourceDir ? path.resolve(explicitSourceDir) : PREVIEW_DIR;
  if (!fs.existsSync(sourceDir)) {
    if (explicitSourceDir) {
      throw new Error(`Specified --source-dir does not exist: ${sourceDir}`);
    }
    // No preview staging directory present; validate that all 15 installed assets are already clean 512x512 RGBA cutouts.
    const verified = await verifyLocalCutouts();
    if (!verified.allOk) {
      throw new Error(`Missing staging dir (${sourceDir}) and one or more installed local WebP assets failed transparency verification.`);
    }
    return;
  }

  const installed = [];
  for (const entry of LOCAL_ASSET_TARGETS) {
    const srcAbs = path.join(sourceDir, `${entry.id}.webp`);
    if (!fs.existsSync(srcAbs)) {
      throw new Error(`Missing approved cutout preview: ${srcAbs}`);
    }
    const buf = fs.readFileSync(srcAbs);
    const metrics = await inspectAlphaMetricsFromBuffer(buf);
    if (metrics.width !== 512 || metrics.height !== 512) {
      throw new Error(`${entry.id}.webp must be 512x512, got ${metrics.width}x${metrics.height}`);
    }
    if (!metrics.cornerAlphas.every((a) => a === 0) || metrics.borderMaxAlpha !== 0) {
      throw new Error(`${entry.id}.webp border/corners not transparent: corners=${JSON.stringify(metrics.cornerAlphas)}, borderMax=${metrics.borderMaxAlpha}`);
    }
    for (const rel of entry.dests) {
      const dstAbs = path.join(BACKEND_ROOT, rel);
      if (!fs.existsSync(dstAbs)) {
        throw new Error(`Expected existing target file missing: ${dstAbs}`);
      }
      fs.writeFileSync(dstAbs, buf);
      installed.push({ id: entry.id, path: rel, bytes: buf.length, cornerAlphas: metrics.cornerAlphas, borderMaxAlpha: metrics.borderMaxAlpha });
    }
  }
  console.log(JSON.stringify({ step: 'install_local_cutouts', count: installed.length, installed }, null, 2));
}

async function openCdpOnBotGhost() {
  const res = await fetch(CDP_URL);
  const tabs = await res.json();
  const tab = tabs.find((t) => String(t.url || '').includes('botghost.com/dashboard'))
    || tabs.find((t) => String(t.url || '').includes('botghost.com'));
  if (!tab?.webSocketDebuggerUrl) {
    throw new Error('Could not find open BotGhost tab on Edge CDP 9222.');
  }
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('CDP WS timeout')), 10000);
    ws.on('open', () => { clearTimeout(t); resolve(); });
    ws.on('error', (e) => { clearTimeout(t); reject(e); });
  });
  let seq = 1;
  const sendCdp = (method, params = {}, timeoutMs = 45000) => {
    const id = seq++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        ws.off('message', handler);
        reject(new Error(`CDP ${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      const handler = (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.id === id) {
          clearTimeout(timer);
          ws.off('message', handler);
          if (msg.error) reject(new Error(JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      };
      ws.on('message', handler);
      ws.send(JSON.stringify({ id, method, params }));
    });
  };
  await sendCdp('Page.bringToFront').catch(() => {});
  const evalJs = async (expression, timeoutMs = 45000) => {
    const r = await sendCdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, timeoutMs);
    if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r?.result?.value;
  };
  return { ws, evalJs };
}

async function listExistingAppEmojis(evalJs) {
  const out = await evalJs(`(async () => {
    const r = await fetch('/api/dashboard/test_api_action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bot_id: '${BOT_ID}',
        request_options: {
          method: 'GET',
          url: 'https://discord.com/api/v10/applications/${BOT_ID}/emojis',
          headers: [
            { key: 'Authorization', value: 'Bot {TOKEN_SECRET}' },
            { key: 'Content-Type', value: 'application/json' }
          ]
        }
      })
    });
    return await r.json();
  })()`);
  const items = out?.api_data?.response?.items || out?.response?.items || out?.items || [];
  if (!Array.isArray(items)) {
    throw new Error(`Unexpected list emojis response: ${JSON.stringify(out).slice(0, 300)}`);
  }
  return items;
}

async function deleteAppEmoji(evalJs, emojiId) {
  const payload = JSON.stringify({
    bot_id: BOT_ID,
    request_options: {
      method: 'DELETE',
      url: `https://discord.com/api/v10/applications/${BOT_ID}/emojis/${emojiId}`,
      headers: [
        { key: 'Authorization', value: 'Bot {TOKEN_SECRET}' },
        { key: 'Content-Type', value: 'application/json' },
      ],
    },
  });
  return evalJs(`(async () => {
    const r = await fetch('/api/dashboard/test_api_action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: ${JSON.stringify(payload)}
    });
    const j = await r.json().catch(() => ({}));
    return {
      httpStatus: r.status,
      apiStatus: j?.api_data?.status,
      body: j,
    };
  })()`);
}

async function uploadAppEmoji(evalJs, name, dataUri) {
  const payload = JSON.stringify({
    bot_id: BOT_ID,
    request_options: {
      method: 'POST',
      url: `https://discord.com/api/v10/applications/${BOT_ID}/emojis`,
      headers: [
        { key: 'Authorization', value: 'Bot {TOKEN_SECRET}' },
        { key: 'Content-Type', value: 'application/json' },
      ],
      body: [
        { key: 'name', value: name },
        { key: 'image', value: dataUri },
      ],
      contentType: 'application/json',
      options: {
        bodyMode: 'form',
        contentType: 'application/json',
        replaceHeaders: true,
        replaceBody: true,
      },
    },
  });
  return evalJs(`(async () => {
    const r = await fetch('/api/dashboard/test_api_action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: ${JSON.stringify(payload)}
    });
    const j = await r.json().catch(() => ({}));
    return {
      httpStatus: r.status,
      apiStatus: j?.api_data?.status,
      body: j,
    };
  })()`);
}

function updateOnlyTargetKeysInJson(updatedEntries) {
  const map = JSON.parse(fs.readFileSync(EMOJI_JSON_PATH, 'utf8'));
  for (const u of updatedEntries) {
    map[u.name] = {
      id: String(u.newId),
      name: u.name,
      animated: false,
      tag: `<:${u.name}:${u.newId}>`,
    };
  }
  const tmpPath = `${EMOJI_JSON_PATH}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(map, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, EMOJI_JSON_PATH);
}

async function replace7DiscordEmojis() {
  const { ws, evalJs } = await openCdpOnBotGhost();
  const updated = [];
  try {
    const existing = await listExistingAppEmojis(evalJs);
    console.log(`Found ${existing.length} live Discord Application Emojis for bot ${BOT_ID}`);

    for (const target of DISCORD_EMOJI_TARGETS) {
      const assetAbs = path.join(BACKEND_ROOT, target.assetRel);
      const { buf, width, height, cornerAlphas } = await renderEmojiPng128(assetAbs);
      if (buf.length >= 262144) {
        throw new Error(`${target.id} PNG exceeds 256KB: ${buf.length} bytes`);
      }
      const dataUri = `data:image/png;base64,${buf.toString('base64')}`;
      const liveMatches = existing.filter((it) => it.name === target.id && it.id);
      const oldId = liveMatches[0]?.id ? String(liveMatches[0].id) : target.expectedOldId;

      if (liveMatches.length > 0) {
        for (const match of liveMatches) {
          const delId = String(match.id);
          for (let attempt = 1; attempt <= 4; attempt += 1) {
            const delRes = await deleteAppEmoji(evalJs, delId);
            const apiStatus = Number(delRes?.apiStatus || delRes?.body?.api_data?.status || 0);
            if (apiStatus === 204 || apiStatus === 200 || apiStatus === 404) {
              console.log(`DELETED ${target.id} (oldId=${delId}, status=${apiStatus})`);
              break;
            }
            const retryAfter = Number(delRes?.body?.api_data?.response?.retry_after || 2);
            if (apiStatus === 429 || delRes?.httpStatus === 429) {
              const waitMs = Math.ceil(retryAfter * 1000) + 500;
              console.log(`[429] DELETE ${target.id} rate limited, waiting ${waitMs}ms...`);
              await sleep(waitMs);
              continue;
            }
            if (attempt === 4) {
              throw new Error(`Failed to DELETE ${target.id} (${delId}): ${JSON.stringify(delRes)}`);
            }
            await sleep(1500);
          }
          await sleep(PACE_MS);
        }
      } else {
        console.log(`NOTE: ${target.id} not currently present in live app emojis, proceeding directly to POST.`);
      }

      let newEmoji = null;
      for (let attempt = 1; attempt <= 4; attempt += 1) {
        const upRes = await uploadAppEmoji(evalJs, target.id, dataUri);
        const resp = upRes?.body?.api_data?.response || upRes?.body?.response || upRes?.body || {};
        if (resp?.id) {
          newEmoji = resp;
          console.log(`UPLOADED ${target.id}: ${oldId} -> ${resp.id} (${width}x${height}, ${buf.length} bytes, corners=${JSON.stringify(cornerAlphas)})`);
          break;
        }
        const retryAfter = Number(resp?.retry_after || upRes?.body?.api_data?.retry_after || 2);
        if (retryAfter > 0 && (upRes?.httpStatus === 429 || Number(upRes?.apiStatus) === 429 || resp?.code === 429)) {
          const waitMs = Math.ceil(retryAfter * 1000) + 500;
          console.log(`[429] POST ${target.id} rate limited, waiting ${waitMs}ms...`);
          await sleep(waitMs);
          continue;
        }
        if (attempt === 4) {
          throw new Error(`Failed to POST ${target.id}: ${JSON.stringify(upRes)}`);
        }
        await sleep(1500);
      }

      const entry = {
        name: target.id,
        oldId,
        newId: String(newEmoji.id),
        tag: `<:${target.id}:${newEmoji.id}>`,
        pngBytes: buf.length,
      };
      updated.push(entry);
      // Persist incrementally after each successful replacement so state never drifts on partial failure
      updateOnlyTargetKeysInJson([entry]);
      await sleep(PACE_MS);
    }
  } finally {
    ws.close();
  }
  console.log(JSON.stringify({ step: 'replace_7_discord_emojis', count: updated.length, updated }, null, 2));
  return updated;
}

async function verifyCdnEmojis() {
  const map = JSON.parse(fs.readFileSync(EMOJI_JSON_PATH, 'utf8'));
  const report = [];
  let allOk = true;
  for (const target of DISCORD_EMOJI_TARGETS) {
    const entry = map[target.id];
    if (!entry?.id) {
      throw new Error(`Missing ${target.id} in custom_emojis.json`);
    }
    const url = `https://cdn.discordapp.com/emojis/${entry.id}.png?size=128`;
    const res = await fetch(url);
    const status = res.status;
    let width = 0;
    let height = 0;
    let cornerAlphas = null;
    let borderMaxAlpha = null;
    if (status === 200) {
      const buf = Buffer.from(await res.arrayBuffer());
      const metrics = await inspectAlphaMetricsFromBuffer(buf);
      width = metrics.width;
      height = metrics.height;
      cornerAlphas = metrics.cornerAlphas;
      borderMaxAlpha = metrics.borderMaxAlpha;
    }
    const transparent = Array.isArray(cornerAlphas) && cornerAlphas.every((a) => a === 0) && borderMaxAlpha === 0;
    const expectedTag = `<:${target.id}:${entry.id}>`;
    const jsonValid = entry.name === target.id && entry.animated === false && entry.tag === expectedTag;
    const changed = String(entry.id) !== target.expectedOldId;
    const sizeOk = width === 128 && height === 128;
    const ok = status === 200 && sizeOk && transparent && changed && jsonValid;
    if (!ok) allOk = false;
    report.push({
      name: target.id,
      oldId: target.expectedOldId,
      newId: String(entry.id),
      tag: entry.tag,
      jsonValid,
      url,
      httpStatus: status,
      size: `${width}x${height}`,
      cornerAlphas,
      borderMaxAlpha,
      ok,
    });
  }
  console.log(JSON.stringify({ step: 'verify_cdn_emojis', allOk, report }, null, 2));
  if (!allOk) {
    process.exitCode = 1;
  }
  return { allOk, report };
}

async function main() {
  const argv = process.argv.slice(2);
  const args = new Set(argv);
  const srcIdx = argv.indexOf('--source-dir');
  const explicitSourceDir = srcIdx >= 0 ? (argv[srcIdx + 1] || null) : null;
  if (srcIdx >= 0 && !explicitSourceDir) {
    throw new Error('--source-dir requires a directory path argument');
  }
  const installOnly = args.has('--install-only');
  const uploadOnly = args.has('--upload-only');
  const verifyOnly = args.has('--verify-only');

  if (verifyOnly) {
    const localRes = await verifyLocalCutouts();
    const cdnRes = await verifyCdnEmojis();
    if (!localRes.allOk || !cdnRes.allOk) {
      process.exitCode = 1;
    }
    return;
  }
  if (!uploadOnly) {
    await installLocalCutouts(explicitSourceDir);
  }
  if (installOnly) return;

  await replace7DiscordEmojis();
  await sleep(1500);
  await verifyCdnEmojis();
}

main().catch((err) => {
  console.error('[fix_consumable_cutouts_and_emojis] Fatal:', err?.message || err);
  process.exit(1);
});
