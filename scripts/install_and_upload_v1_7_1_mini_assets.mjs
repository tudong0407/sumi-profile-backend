/**
 * scripts/install_and_upload_v1_7_1_mini_assets.mjs
 * Thay thế toàn bộ 8 ảnh 1.7.1 hiện tại bằng 8 ảnh tách nền sẵn (SuMi_v1_7_1_Mini_Handoff_0G_Transparent):
 *   1. Xóa & thay 4 Boss Linh Mạch WebP 512x512 trong assets/veins/ (vein_mine_ss, ssp, sss, sssp).
 *   2. Xóa & upload lại 4 icon WebP 768x768 lên Supabase Storage `sumi-static-assets/v1_7_1_mini/`.
 *   3. Xóa & upload lại 8 Discord Application Emojis từ `custom_emojis/*.png` (128x128) qua BotGhost CDP (9222) -> cập nhật src/config/custom_emojis.json.
 */

import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { supabase } from '../src/config/supabase.js';

globalThis.WebSocket = WebSocket;

const BOT_ID = '916469360401453067';
const BUCKET_NAME = 'sumi-static-assets';
const BACKEND_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const TRANSPARENT_DIR = 'D:/Files/Botghost - Nhiem Nhiem/Full AI Gen/SuMi_v1_7_1_Mini_Handoff_0G_Transparent';
const OUTPUT_EMOJI_JSON = path.join(BACKEND_ROOT, 'src', 'config', 'custom_emojis.json');

const ASSETS = [
  { name: 'vein_mine_ss', src: `${TRANSPARENT_DIR}/assets/veins/vein_mine_ss.png`, emojiSrc: `${TRANSPARENT_DIR}/custom_emojis/vein_mine_ss.png`, kind: 'vein', webpDim: 512, q: 90 },
  { name: 'vein_mine_ssp', src: `${TRANSPARENT_DIR}/assets/veins/vein_mine_ssp.png`, emojiSrc: `${TRANSPARENT_DIR}/custom_emojis/vein_mine_ssp.png`, kind: 'vein', webpDim: 512, q: 90 },
  { name: 'vein_mine_sss', src: `${TRANSPARENT_DIR}/assets/veins/vein_mine_sss.png`, emojiSrc: `${TRANSPARENT_DIR}/custom_emojis/vein_mine_sss.png`, kind: 'vein', webpDim: 512, q: 90 },
  { name: 'vein_mine_sssp', src: `${TRANSPARENT_DIR}/assets/veins/vein_mine_sssp.png`, emojiSrc: `${TRANSPARENT_DIR}/custom_emojis/vein_mine_sssp.png`, kind: 'vein', webpDim: 512, q: 90 },
  { name: 'tea_ceremony_pot', src: `${TRANSPARENT_DIR}/assets/shop/tea_ceremony_pot.png`, emojiSrc: `${TRANSPARENT_DIR}/custom_emojis/tea_ceremony_pot.png`, kind: 'external_icon', webpDim: 768, q: 92 },
  { name: 'tea_cup_cheers', src: `${TRANSPARENT_DIR}/assets/shop/tea_cup_cheers.png`, emojiSrc: `${TRANSPARENT_DIR}/custom_emojis/tea_cup_cheers.png`, kind: 'external_icon', webpDim: 768, q: 92 },
  { name: 'spirit_incense_burner', src: `${TRANSPARENT_DIR}/assets/shop/spirit_incense_burner.png`, emojiSrc: `${TRANSPARENT_DIR}/custom_emojis/spirit_incense_burner.png`, kind: 'external_icon', webpDim: 768, q: 92 },
  { name: 'auspicious_hour_bell', src: `${TRANSPARENT_DIR}/assets/shop/auspicious_hour_bell.png`, emojiSrc: `${TRANSPARENT_DIR}/custom_emojis/auspicious_hour_bell.png`, kind: 'external_icon', webpDim: 768, q: 92 },
];

async function renderTransparentWebp(srcPath, targetDim, paddingRatio = 0.02, quality = 90) {
  const img = await loadImage(fs.readFileSync(srcPath));
  const w = img.width;
  const h = img.height;
  const work = createCanvas(w, h);
  const wCtx = work.getContext('2d');
  wCtx.drawImage(img, 0, 0);
  const data = wCtx.getImageData(0, 0, w, h).data;

  // Tight bounding box on existing alpha channel (images are already pre-cut transparent)
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (data[(y * w + x) * 4 + 3] > 8) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    minX = 0; minY = 0; maxX = w - 1; maxY = h - 1;
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const out = createCanvas(targetDim, targetDim);
  const oCtx = out.getContext('2d');
  oCtx.imageSmoothingEnabled = true;
  oCtx.imageSmoothingQuality = 'high';
  const usable = targetDim * (1 - paddingRatio * 2);
  const scale = Math.min(usable / cropW, usable / cropH);
  const dw = Math.round(cropW * scale);
  const dh = Math.round(cropH * scale);
  const dx = Math.floor((targetDim - dw) / 2);
  const dy = Math.floor((targetDim - dh) / 2);
  oCtx.drawImage(work, minX, minY, cropW, cropH, dx, dy, dw, dh);
  return out.toBuffer('image/webp', quality);
}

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
    const j = await r.json().catch(() => ({}));
    return { httpStatus: r.status, apiStatus: j?.api_data?.status, items: j?.api_data?.response?.items || [] };
  })()`);
  return out?.items || [];
}

async function uploadOrReplaceEmojiViaProxy(evalJs, existingId, name, dataUri) {
  if (existingId) {
    await evalJs(`(async () => {
      await fetch('/api/dashboard/test_api_action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bot_id: '${BOT_ID}',
          request_options: {
            method: 'DELETE',
            url: 'https://discord.com/api/v10/applications/${BOT_ID}/emojis/${existingId}',
            headers: [
              { key: 'Authorization', value: 'Bot {TOKEN_SECRET}' },
              { key: 'Content-Type', value: 'application/json' }
            ]
          }
        })
      });
    })()`);
    await new Promise((r) => setTimeout(r, 750));
  }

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

  const res = await evalJs(`(async () => {
    const r = await fetch('/api/dashboard/test_api_action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: ${JSON.stringify(payload)}
    });
    const j = await r.json().catch(() => ({}));
    return {
      httpStatus: r.status,
      apiStatus: j?.api_data?.status,
      response: j?.api_data?.response,
    };
  })()`);
  if (!res?.response?.id) {
    throw new Error(`Upload failed for ${name}: ${JSON.stringify(res)}`);
  }
  return res.response;
}

async function main() {
  const veinsDir = path.join(BACKEND_ROOT, 'assets', 'veins');
  await fs.promises.mkdir(veinsDir, { recursive: true });

  // 1) Delete old local vein_mine_{ss,ssp,sss,sssp}.webp & old Supabase v1_7_1_mini/* objects, then replace cleanly
  const oldStoragePaths = ASSETS.filter((a) => a.kind === 'external_icon').map((a) => `v1_7_1_mini/${a.name}.webp`);
  await supabase.storage.from(BUCKET_NAME).remove(oldStoragePaths).catch(() => {});

  const externalUrls = {};
  const emojiBuffers = {};

  for (const asset of ASSETS) {
    const webpBuf = await renderTransparentWebp(asset.src, asset.webpDim, 0.02, asset.q);

    if (asset.kind === 'vein') {
      const outPath = path.join(veinsDir, `${asset.name}.webp`);
      if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
      await fs.promises.writeFile(outPath, webpBuf);
      console.log(`[VEIN WEBP] ${asset.name}.webp (${(webpBuf.length / 1024).toFixed(1)} KB) -> assets/veins/`);
    } else {
      const storagePath = `v1_7_1_mini/${asset.name}.webp`;
      const { error: upErr } = await supabase.storage
        .from(BUCKET_NAME)
        .upload(storagePath, webpBuf, { contentType: 'image/webp', upsert: true });
      if (upErr) throw new Error(`Supabase Storage upload ${asset.name} failed: ${upErr.message}`);
      const { data: pubData } = supabase.storage.from(BUCKET_NAME).getPublicUrl(storagePath);
      externalUrls[asset.name] = pubData.publicUrl;
      console.log(`[SUPABASE CDN WEBP] ${asset.name}.webp (${(webpBuf.length / 1024).toFixed(1)} KB) -> ${pubData.publicUrl}`);
    }

    emojiBuffers[asset.name] = fs.readFileSync(asset.emojiSrc);
  }

  // 2) Replace all 8 Discord Application Emojis cleanly via BotGhost CDP (9222)
  const emojiMap = JSON.parse(fs.readFileSync(OUTPUT_EMOJI_JSON, 'utf8'));
  const { ws, evalJs } = await openCdpOnBotGhost();
  try {
    const existingItems = await listExistingAppEmojis(evalJs);
    const existingByName = new Map(existingItems.map((it) => [String(it.name), it]));
    for (const asset of ASSETS) {
      const prev = existingByName.get(asset.name);
      const dataUri = `data:image/png;base64,${emojiBuffers[asset.name].toString('base64')}`;
      const created = await uploadOrReplaceEmojiViaProxy(evalJs, prev?.id || null, asset.name, dataUri);
      emojiMap[asset.name] = {
        id: created.id,
        name: created.name,
        animated: Boolean(created.animated),
        tag: created.animated ? `<a:${created.name}:${created.id}>` : `<:${created.name}:${created.id}>`,
      };
      console.log(`[DISCORD EMOJI] ${asset.name} -> ${emojiMap[asset.name].tag} (${(emojiBuffers[asset.name].length / 1024).toFixed(1)} KB)`);
      await new Promise((r) => setTimeout(r, 950));
    }
    fs.writeFileSync(OUTPUT_EMOJI_JSON, JSON.stringify(emojiMap, null, 2), 'utf8');
  } finally {
    ws.close();
  }

  console.log('\n[EXTERNAL CDN URLS]:', JSON.stringify(externalUrls, null, 2));
}

main().catch((err) => {
  console.error('[install_and_upload_v1_7_1_mini_assets] FAILED:', err);
  process.exit(1);
});
