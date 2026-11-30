import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { supabase } from '../src/config/supabase.js';

globalThis.WebSocket = WebSocket;

const BOT_ID = '916469360401453067';
const BUCKET_NAME = 'sumi-static-assets';
const OUT_BASE = 'D:/Files/Botghost - Nhiem Nhiem/Full AI Gen/SuMi_Ver_1_9_Transparent';
const BACKEND_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const OUTPUT_EMOJI_JSON = path.join(BACKEND_ROOT, 'src', 'config', 'custom_emojis.json');

async function openCdpOnBotGhost() {
  const res = await fetch('http://127.0.0.1:9222/json/list');
  const targets = await res.json();
  const target = targets.find((t) => String(t.url || '').includes('botghost.com'));
  if (!target) throw new Error('BotGhost tab not found on CDP 9222');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  let seq = 1;
  const evalJs = (expression) =>
    new Promise((resolve, reject) => {
      const id = seq++;
      const onMsg = (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.id !== id) return;
        ws.off('message', onMsg);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result?.result?.value);
      };
      ws.on('message', onMsg);
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    });
  return { ws, evalJs };
}

async function main() {
  const webpOut = path.join(OUT_BASE, 'assets', 'cdn_webp', 'dg_miniboss_4.webp');
  const emojiOut = path.join(OUT_BASE, 'discord_emoji', 'dg_miniboss_4.png');
  const webpBuf = fs.readFileSync(webpOut);
  const emojiBuf = fs.readFileSync(emojiOut);

  if (!supabase) throw new Error('Supabase client missing');
  const { error: upErr } = await supabase.storage.from(BUCKET_NAME).upload('v1_9/dg_miniboss_4.webp', webpBuf, { contentType: 'image/webp', upsert: true });
  if (upErr) throw upErr;
  console.log('Re-uploaded v1_9/dg_miniboss_4.webp to Supabase Storage OK');

  const emojiMap = JSON.parse(fs.readFileSync(OUTPUT_EMOJI_JSON, 'utf8'));
  const prevId = emojiMap.dg_miniboss_4?.id || null;
  const { ws, evalJs } = await openCdpOnBotGhost();
  try {
    if (prevId) {
      const delPayload = JSON.stringify({
        bot_id: BOT_ID,
        request_options: {
          method: 'DELETE',
          url: `https://discord.com/api/v10/applications/${BOT_ID}/emojis/${prevId}`,
          headers: [{ key: 'Authorization', value: 'Bot {TOKEN_SECRET}' }],
          options: { replaceHeaders: true },
        },
      });
      await evalJs(`fetch('/api/dashboard/test_api_action', { method: 'POST', headers: {'Content-Type':'application/json'}, body: ${JSON.stringify(delPayload)} }).then(r=>r.json())`);
    }
    const dataUri = `data:image/png;base64,${emojiBuf.toString('base64')}`;
    const createPayload = JSON.stringify({
      bot_id: BOT_ID,
      request_options: {
        method: 'POST',
        url: `https://discord.com/api/v10/applications/${BOT_ID}/emojis`,
        headers: [
          { key: 'Authorization', value: 'Bot {TOKEN_SECRET}' },
          { key: 'Content-Type', value: 'application/json' },
        ],
        body: [
          { key: 'name', value: 'dg_miniboss_4' },
          { key: 'image', value: dataUri },
        ],
        contentType: 'application/json',
        options: { bodyMode: 'form', contentType: 'application/json', replaceHeaders: true, replaceBody: true },
      },
    });
    const res = await evalJs(`fetch('/api/dashboard/test_api_action', { method: 'POST', headers: {'Content-Type':'application/json'}, body: ${JSON.stringify(createPayload)} }).then(r=>r.json())`);
    const created = res?.api_data?.response;
    if (!created?.id) throw new Error(`Emoji replace failed: ${JSON.stringify(res)}`);
    emojiMap.dg_miniboss_4 = {
      id: created.id,
      name: created.name,
      animated: Boolean(created.animated),
      tag: `<:${created.name}:${created.id}>`,
    };
    fs.writeFileSync(OUTPUT_EMOJI_JSON, JSON.stringify(emojiMap, null, 2), 'utf8');
    console.log('Replaced Discord App Emoji dg_miniboss_4 ->', emojiMap.dg_miniboss_4.tag);
  } finally {
    ws.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
