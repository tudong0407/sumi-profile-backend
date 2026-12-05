/**
 * scripts/install_and_upload_v1_9_assets.mjs
 * Upload 20 ảnh WebP Ver 1.9 lên Supabase Storage (`sumi-static-assets/v1_9/<name>.webp`)
 * và 16 Discord Application Emojis (`discord_emoji/<name>.png`) qua BotGhost CDP (9222),
 * đồng thời cập nhật `src/config/custom_emojis.json`.
 */

import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { supabase } from '../src/config/supabase.js';

globalThis.WebSocket = WebSocket;

const BOT_ID = '916469360401453067';
const BUCKET_NAME = 'sumi-static-assets';
const BACKEND_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const SOURCE_DIR = 'D:/Files/Botghost - Nhiem Nhiem/Full AI Gen/SuMi_Ver_1_9_Transparent';
const OUTPUT_EMOJI_JSON = path.join(BACKEND_ROOT, 'src', 'config', 'custom_emojis.json');

const WEBP_NAMES = [
  'unique_selector_card',
  'pet_bond_card',
  'bet_chip',
  'dark_hand_curse',
  'dungeon_portal',
  'dungeon_chest_buff',
  'dungeon_trap',
  'dungeon_miniboss_sigil',
  'dungeon_merchant_npc',
  'dg_miniboss_1',
  'dg_miniboss_2',
  'dg_miniboss_3',
  'dg_miniboss_4',
  'dg_boss_1',
  'dg_boss_2',
  'dg_boss_3',
  'banner_bet_arena',
  'banner_dungeon_hall',
  'banner_use_vault',
  'banner_autofarm_garden',
];

const EMOJI_NAMES = [
  'unique_selector_card',
  'pet_bond_card',
  'bet_chip',
  'dark_hand_curse',
  'dungeon_portal',
  'dungeon_chest_buff',
  'dungeon_trap',
  'dungeon_miniboss_sigil',
  'dungeon_merchant_npc',
  'dg_miniboss_1',
  'dg_miniboss_2',
  'dg_miniboss_3',
  'dg_miniboss_4',
  'dg_boss_1',
  'dg_boss_2',
  'dg_boss_3',
];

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
  if (!supabase) throw new Error('Supabase client not initialized');

  const externalUrls = {};
  for (const name of WEBP_NAMES) {
    const webpPath = path.join(SOURCE_DIR, 'assets', 'cdn_webp', `${name}.webp`);
    if (!fs.existsSync(webpPath)) throw new Error(`Missing WebP: ${webpPath}`);
    const webpBuf = fs.readFileSync(webpPath);
    const storagePath = `v1_9/${name}.webp`;
    const { error: upErr } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(storagePath, webpBuf, { contentType: 'image/webp', upsert: true });
    if (upErr) throw new Error(`Supabase Storage upload ${name} failed: ${upErr.message}`);
    const { data: pubData } = supabase.storage.from(BUCKET_NAME).getPublicUrl(storagePath);
    externalUrls[name] = pubData.publicUrl;
    console.log(`[CDN WEBP] ${name}.webp (${(webpBuf.length / 1024).toFixed(1)} KB) -> ${pubData.publicUrl}`);
  }

  const emojiMap = JSON.parse(fs.readFileSync(OUTPUT_EMOJI_JSON, 'utf8'));
  const { ws, evalJs } = await openCdpOnBotGhost();
  try {
    const existingItems = await listExistingAppEmojis(evalJs);
    const existingByName = new Map(existingItems.map((it) => [String(it.name), it]));
    for (const name of EMOJI_NAMES) {
      const pngPath = path.join(SOURCE_DIR, 'discord_emoji', `${name}.png`);
      if (!fs.existsSync(pngPath)) throw new Error(`Missing emoji PNG: ${pngPath}`);
      const pngBuf = fs.readFileSync(pngPath);
      const prev = existingByName.get(name);
      const dataUri = `data:image/png;base64,${pngBuf.toString('base64')}`;
      const created = await uploadOrReplaceEmojiViaProxy(evalJs, prev?.id || null, name, dataUri);
      emojiMap[name] = {
        id: created.id,
        name: created.name,
        animated: Boolean(created.animated),
        tag: created.animated ? `<a:${created.name}:${created.id}>` : `<:${created.name}:${created.id}>`,
      };
      console.log(`[DISCORD EMOJI] ${name} -> ${emojiMap[name].tag} (${(pngBuf.length / 1024).toFixed(1)} KB)`);
      await new Promise((r) => setTimeout(r, 950));
    }
    fs.writeFileSync(OUTPUT_EMOJI_JSON, JSON.stringify(emojiMap, null, 2), 'utf8');
    console.log(`[DONE] Total custom_emojis.json entries: ${Object.keys(emojiMap).length}`);
  } finally {
    ws.close();
  }
}

main().catch((err) => {
  console.error('[install_and_upload_v1_9_assets] FAILED:', err);
  process.exit(1);
});
