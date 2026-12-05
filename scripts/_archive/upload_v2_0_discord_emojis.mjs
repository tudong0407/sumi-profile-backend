/**
 * scripts/upload_v2_0_discord_emojis.mjs
 * Uploads all 296 Ver 2.0 PNG emojis from Ver2_0_Codex_Art_Pack/output/emojis/
 * to Discord Application Emojis (Bot 916469360401453067) via BotGhost Edge CDP (9222),
 * skipping already uploaded names and updating src/config/custom_emojis.json.
 */

import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';

globalThis.WebSocket = WebSocket;

const BOT_ID = '916469360401453067';
const BACKEND_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const EMOJI_SRC_DIR = path.resolve(BACKEND_ROOT, '..', 'Ver2_0_Codex_Art_Pack', 'output', 'emojis');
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
  if (!Array.isArray(items) || items.length === 0) {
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

async function main() {
  if (!fs.existsSync(EMOJI_SRC_DIR)) {
    throw new Error(`Missing emoji source dir: ${EMOJI_SRC_DIR}`);
  }
  const files = fs.readdirSync(EMOJI_SRC_DIR)
    .filter((f) => f.toLowerCase().endsWith('.png'))
    .sort();
  console.log(`Found ${files.length} PNG emojis in ${EMOJI_SRC_DIR}`);

  const { ws, evalJs } = await openCdpOnBotGhost();
  try {
    let existing = await listExistingAppEmojis(evalJs);
    const byName = new Map(existing.map((it) => [it.name, it]));
    console.log(`Existing Discord app emojis: ${existing.length}`);

    let uploaded = 0;
    let skipped = 0;
    const failed = [];

    for (let i = 0; i < files.length; i += 1) {
      const f = files[i];
      const name = path.basename(f, '.png').slice(0, 32);
      const fp = path.join(EMOJI_SRC_DIR, f);
      const buf = fs.readFileSync(fp);
      if (buf.length >= 262144) {
        failed.push({ name, reason: `size ${buf.length} >= 262144` });
        continue;
      }
      if (byName.has(name)) {
        skipped += 1;
        continue;
      }

      const dataUri = `data:image/png;base64,${buf.toString('base64')}`;
      let done = false;
      for (let attempt = 1; attempt <= 4; attempt += 1) {
        try {
          const res = await uploadEmoji(evalJs, name, dataUri);
          const resp = res?.body?.api_data?.response || res?.body?.response || res?.body || {};
          if (resp?.id) {
            byName.set(resp.name || name, resp);
            existing.push(resp);
            uploaded += 1;
            done = true;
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

      if (uploaded > 0 && uploaded % 10 === 0) {
        const total = writeEmojiConfig(existing);
        console.log(`Progress: uploaded=${uploaded}, skipped=${skipped}, totalInJson=${total} (${i + 1}/${files.length})`);
      } else if (uploaded === 1) {
        console.log(`First upload OK: ${name}`);
      }
      await new Promise((r) => setTimeout(r, 500));
    }

    const totalNow = writeEmojiConfig(existing);
    console.log(JSON.stringify({
      ok: failed.length === 0,
      sourceFiles: files.length,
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
  console.error('[upload_v2_0_discord_emojis] Fatal:', err?.message || err);
  process.exit(1);
});
