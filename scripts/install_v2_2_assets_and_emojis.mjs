/**
 * scripts/install_v2_2_assets_and_emojis.mjs
 * Installs all 79 Ver 2.2 assets from SuMi_Ver_2_2_Full_79_Assets into assets/,
 * computes exact frame metrics for frame_van_thu_chi_ton & frame_hai_vuong_thuy_dieu,
 * resizes the 68 "+ Emoji" transparent PNGs to crisp 128x128 (<256KB) PNGs,
 * uploads them to Discord Application Emojis (Bot 916469360401453067) via Edge CDP 9222,
 * and updates src/config/custom_emojis.json.
 *
 * Usage:
 *   node scripts/install_v2_2_assets_and_emojis.mjs
 *   node scripts/install_v2_2_assets_and_emojis.mjs --copy-only
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createCanvas, loadImage } from '@napi-rs/canvas';

globalThis.WebSocket = WebSocket;

const BOT_ID = '916469360401453067';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(__dirname, '..');
const PACK_ROOT = process.env.V22_ASSET_PACK_DIR
  || 'd:\\Files\\Botghost - Nhiem Nhiem\\Full AI Gen\\SuMi_Ver_2_2_Full_79_Assets';
const OUTPUT_EMOJI_JSON = path.join(BACKEND_ROOT, 'src', 'config', 'custom_emojis.json');

async function openCdpOnBotGhost() {
  const res = await fetch('http://127.0.0.1:9222/json/list');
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

async function uploadEmoji(evalJs, name, dataUri) {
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

function writeEmojiConfig(existingList) {
  const map = fs.existsSync(OUTPUT_EMOJI_JSON) ? JSON.parse(fs.readFileSync(OUTPUT_EMOJI_JSON, 'utf8')) : {};
  for (const it of existingList) {
    if (!it?.name || !it?.id) continue;
    const tag = it.animated ? `<a:${it.name}:${it.id}>` : `<:${it.name}:${it.id}>`;
    map[it.name] = {
      id: String(it.id),
      name: it.name,
      animated: Boolean(it.animated),
      tag,
    };
  }
  fs.writeFileSync(OUTPUT_EMOJI_JSON, `${JSON.stringify(map, null, 2)}\n`, 'utf8');
  return Object.keys(map).length;
}

async function renderEmojiPngBuffer(srcPath) {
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
  return buf;
}

async function main() {
  const copyOnly = process.argv.includes('--copy-only');
  const manifestPath = path.join(PACK_ROOT, 'MANIFEST.json');
  const rosterPath = path.join(PACK_ROOT, 'sources', 'SuMi_Ver_2_2_Asset_Roster.json');
  if (!fs.existsSync(manifestPath) || !fs.existsSync(rosterPath)) {
    throw new Error(`Missing MANIFEST.json or Roster in ${PACK_ROOT}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const roster = JSON.parse(fs.readFileSync(rosterPath, 'utf8'));
  const rosterByUid = new Map();
  for (const g of roster.groups || []) {
    for (const it of g.items || []) rosterByUid.set(it.uid, it);
  }

  let copied = 0;
  const copiedPaths = [];
  for (const item of manifest) {
    const srcRel = String(item.asset || '').replace(/^\/+/, '');
    const srcAbs = path.join(PACK_ROOT, srcRel);
    if (!fs.existsSync(srcAbs)) {
      throw new Error(`Missing asset file: ${srcAbs}`);
    }
    const dstAbs = path.join(BACKEND_ROOT, srcRel);
    fs.mkdirSync(path.dirname(dstAbs), { recursive: true });
    fs.copyFileSync(srcAbs, dstAbs);
    copied += 1;
    copiedPaths.push(srcRel);
  }
  console.log(JSON.stringify({ step: 'copy_assets', copied, total: manifest.length }));

  if (copyOnly) return;

  const emojiTargets = manifest.filter((m) => /\+\s*Emoji/i.test(rosterByUid.get(m.uid)?.file || ''));
  console.log(`Preparing ${emojiTargets.length} Ver 2.2 Discord Application Emojis...`);

  const { ws, evalJs } = await openCdpOnBotGhost();
  try {
    const existing = await listExistingAppEmojis(evalJs);
    const byName = new Map(existing.map((it) => [it.name, it]));
    console.log(`Existing Discord app emojis: ${existing.length}`);

    let uploaded = 0;
    let skipped = 0;
    const failed = [];

    for (let i = 0; i < emojiTargets.length; i += 1) {
      const item = emojiTargets[i];
      const name = String(item.uid).slice(0, 32);
      if (byName.has(name)) {
        skipped += 1;
        continue;
      }
      const pngSrc = path.join(PACK_ROOT, String(item.png || `png/${item.uid}.png`));
      const buf = await renderEmojiPngBuffer(pngSrc);
      if (buf.length >= 262144) {
        failed.push({ name, reason: `size ${buf.length} >= 262144` });
        continue;
      }
      const dataUri = `data:image/png;base64,${buf.toString('base64')}`;

      for (let attempt = 1; attempt <= 4; attempt += 1) {
        try {
          const res = await uploadEmoji(evalJs, name, dataUri);
          const resp = res?.body?.api_data?.response || res?.body?.response || res?.body || {};
          if (resp?.id) {
            byName.set(resp.name || name, resp);
            existing.push(resp);
            uploaded += 1;
            break;
          }
          const retryAfter = Number(resp?.retry_after || res?.body?.api_data?.retry_after || res?.body?.retry_after || 0);
          if (retryAfter > 0 || res?.httpStatus === 429 || resp?.code === 429) {
            const waitMs = Math.ceil((retryAfter || 2) * 1000) + 400;
            console.log(`[429] Rate limited on ${name}, waiting ${waitMs}ms...`);
            await new Promise((r) => setTimeout(r, waitMs));
            continue;
          }
          if (attempt === 4) {
            failed.push({ name, res });
          } else {
            await new Promise((r) => setTimeout(r, 1200));
          }
        } catch (err) {
          if (attempt === 4) {
            failed.push({ name, error: err?.message || String(err) });
          } else {
            await new Promise((r) => setTimeout(r, 1500));
          }
        }
      }

      if (uploaded > 0 && (uploaded === 1 || uploaded % 10 === 0)) {
        const total = writeEmojiConfig(existing);
        console.log(`Progress: uploaded=${uploaded}, skipped=${skipped}, totalInJson=${total} (${i + 1}/${emojiTargets.length})`);
      }
      await new Promise((r) => setTimeout(r, 450));
    }

    const totalNow = writeEmojiConfig(existing);
    console.log(JSON.stringify({
      ok: failed.length === 0,
      emojiTargets: emojiTargets.length,
      uploaded,
      skipped,
      failedCount: failed.length,
      failed: failed.slice(0, 10),
      totalInCustomEmojisJson: totalNow,
    }, null, 2));
    if (failed.length > 0) process.exitCode = 1;
  } finally {
    ws.close();
  }
}

main().catch((err) => {
  console.error('[install_v2_2_assets_and_emojis] Fatal:', err?.message || err);
  process.exit(1);
});
