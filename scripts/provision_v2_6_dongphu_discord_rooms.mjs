/**
 * scripts/provision_v2_6_dongphu_discord_rooms.mjs
 *
 * SuMi Ver 2.6 — Discord 8-Room Động Phủ Tiên Khí Provisioner (`--dry-run` default).
 *
 * Builds (and at release time with `--apply`, provisions via BotGhost CDP Discord REST)
 * the Category `› 仙境・ĐỘNG PHỦ TIÊN KHÍ ‹` (`type: 4`) and 8 Voice Channels (`type: 2`)
 * in Guild `1026096141273661450` inheriting exact `v1.4.5` Category `permission_overwrites`:
 *   - `@everyone` (`1026096141273661450`, `type: 0`):
 *       `allow: "0"`, `deny: String(1n << 10n)` (`VIEW_CHANNEL` denied)
 *   - `Cách Ly` (`1474776271883079681`, `type: 0`):
 *       `allow: "0"`, `deny: String((1n << 10n) | (1n << 11n) | (1n << 20n))`
 *       (`VIEW_CHANNEL | SEND_MESSAGES | CONNECT` denied)
 *   - `⛓️ Nô lệ ⛓️` (`1026099349689741322`, `type: 0`):
 *       `allow: String((1n << 10n) | (1n << 11n) | (1n << 20n) | (1n << 21n) | (1n << 25n))`
 *       (`VIEW_CHANNEL | SEND_MESSAGES | CONNECT | SPEAK | USE_VAD`), `deny: "0"`
 *       (`STREAM` `1n << 9n` strictly neutral `0` so Lv.10+ Stream Role controls streaming!)
 *
 * Usage:
 *   node scripts/provision_v2_6_dongphu_discord_rooms.mjs --dry-run
 *   node scripts/provision_v2_6_dongphu_discord_rooms.mjs --apply --out tmp/v2_6_dongphu_rooms.json
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DONG_PHU_CHAMBERS } from '../src/data/v26DongPhuCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const SUMI_GUILD_ID = '1026096141273661450';
export const ROLE_EVERYONE_ID = '1026096141273661450';
export const ROLE_CACH_LY_ID = '1474776271883079681';
export const ROLE_NO_LE_ID = '1026099349689741322';
export const DONG_PHU_CATEGORY_NAME = '› 仙境・ĐỘNG PHỦ TIÊN KHÍ ‹';

// Discord Permission Bit Flags (BigInt)
export const PERM_STREAM = 1n << 9n;         // 512 (MUST remain neutral 0 on Nô lệ!)
export const PERM_VIEW_CHANNEL = 1n << 10n;  // 1024
export const PERM_SEND_MESSAGES = 1n << 11n; // 2048
export const PERM_CONNECT = 1n << 20n;       // 1048576
export const PERM_SPEAK = 1n << 21n;         // 2097152
export const PERM_USE_VAD = 1n << 25n;       // 33554432

export function buildDongPhuPermissionOverwrites() {
  return [
    {
      id: ROLE_EVERYONE_ID,
      type: 0,
      allow: '0',
      deny: String(PERM_VIEW_CHANNEL),
    },
    {
      id: ROLE_CACH_LY_ID,
      type: 0,
      allow: '0',
      deny: String(PERM_VIEW_CHANNEL | PERM_SEND_MESSAGES | PERM_CONNECT),
    },
    {
      id: ROLE_NO_LE_ID,
      type: 0,
      allow: String(
        PERM_VIEW_CHANNEL | PERM_SEND_MESSAGES | PERM_CONNECT | PERM_SPEAK | PERM_USE_VAD,
      ),
      deny: '0',
    },
  ];
}

/**
 * Builds the complete deterministic Discord REST provisioning plan for the
 * Động Phủ Tiên Khí Category (`type: 4`) and 8 Voice Channels (`type: 2`).
 */
export function buildDongPhuDiscordCategoryPayload() {
  const permissionOverwrites = buildDongPhuPermissionOverwrites();

  const category = {
    name: DONG_PHU_CATEGORY_NAME,
    type: 4,
    permission_overwrites: permissionOverwrites,
  };

  const voiceChannels = DONG_PHU_CHAMBERS.map((chamber, index) => ({
    chamber_id: chamber.chamber_id,
    order: index + 1,
    name: chamber.channelName,
    type: 2,
    bitrate: 64000,
    user_limit: 0,
    inherits_category_permissions: true,
    rest_body_template: {
      name: chamber.channelName,
      type: 2,
      parent_id: '<RESOLVED_CATEGORY_ID>',
    },
  }));

  return {
    version: '2.6',
    guild_id: SUMI_GUILD_ID,
    endpoint: `https://discord.com/api/v10/guilds/${SUMI_GUILD_ID}/channels`,
    category,
    voice_channels: voiceChannels,
  };
}

function fetchJsonHttp(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('error', reject);
  });
}

async function applyProvisionViaBotGhostCdp(plan, outPath) {
  const { default: WebSocket } = await import('ws');
  const { cdpEval } = await import('./ga_builder_lib.mjs');
  if (!globalThis.WebSocket) globalThis.WebSocket = WebSocket;

  const targets = await fetchJsonHttp('http://127.0.0.1:9222/json/list');
  const bgPage = (targets || []).find(
    (t) => t.type === 'page' && /botghost\.com\/dashboard/i.test(t.url || ''),
  );
  if (!bgPage?.webSocketDebuggerUrl) {
    throw new Error('Could not find open BotGhost dashboard tab on CDP port 9222.');
  }

  const expr = `
    (async () => {
      const plan = ${JSON.stringify(plan)};
      const findToken = () => {
        const state = window.__NEXT_DATA__ || {};
        for (const k of Object.keys(localStorage)) {
          const v = localStorage.getItem(k) || '';
          if (v.includes('bot_token')) {
            try { const p = JSON.parse(v); if (p.bot_token) return p.bot_token; } catch {}
          }
        }
        const el = [...document.querySelectorAll('*')].find((n) => n._reactRootContainer || Object.keys(n).some((k) => k.startsWith('__reactContainer')));
        return window.__BG_BOT_TOKEN__ || null;
      };
      const botToken = findToken();
      if (!botToken) {
        throw new Error('Bot token not exposed in page context; inject window.__BG_BOT_TOKEN__ or run from authenticated session.');
      }
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const discordReq = async (method, url, body) => {
        for (let attempt = 0; attempt < 4; attempt += 1) {
          const res = await fetch(url, {
            method,
            headers: {
              'Authorization': 'Bot ' + botToken,
              'Content-Type': 'application/json',
            },
            body: body ? JSON.stringify(body) : undefined,
          });
          if (res.status === 429) {
            const retryData = await res.json().catch(() => ({}));
            const waitMs = Math.ceil((Number(retryData.retry_after || 1.5) + 0.25) * 1000);
            await sleep(waitMs);
            continue;
          }
          const data = await res.json();
          if (!res.ok) {
            throw new Error('Discord API ' + res.status + ': ' + JSON.stringify(data));
          }
          return data;
        }
        throw new Error('Exceeded Discord API retry budget');
      };

      const existing = await discordReq('GET', plan.endpoint);
      let cat = existing.find((c) => c.type === 4 && c.name === plan.category.name);
      if (!cat) {
        cat = await discordReq('POST', plan.endpoint, plan.category);
        await sleep(1100);
      }

      const channelMap = {};
      const createdChannels = [];
      for (const chSpec of plan.voice_channels) {
        let found = existing.find(
          (c) => c.type === 2 && c.parent_id === cat.id && c.name === chSpec.name,
        );
        if (!found) {
          found = await discordReq('POST', plan.endpoint, {
            name: chSpec.name,
            type: 2,
            parent_id: cat.id,
          });
          await sleep(1100);
        }
        channelMap[chSpec.chamber_id] = found.id;
        createdChannels.push({
          chamber_id: chSpec.chamber_id,
          channel_id: found.id,
          name: found.name,
          parent_id: cat.id,
        });
      }

      return {
        guild_id: plan.guild_id,
        category_id: cat.id,
        category_name: cat.name,
        channel_map: channelMap,
        channels: createdChannels,
      };
    })()
  `;

  const result = await cdpEval(bgPage.webSocketDebuggerUrl, expr, 60000);
  if (outPath) {
    const absOut = path.isAbsolute(outPath) ? outPath : path.join(ROOT, outPath);
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    fs.writeFileSync(absOut, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  }
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  const isApply = args.includes('--apply');
  const outIdx = args.indexOf('--out');
  const outPath = outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : '';

  const plan = buildDongPhuDiscordCategoryPayload();

  if (!isApply) {
    console.log('[provision_v2_6_dongphu_discord_rooms] Mode: --dry-run (0 Discord/CDP calls)');
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  const applied = await applyProvisionViaBotGhostCdp(plan, outPath);
  console.log('[provision_v2_6_dongphu_discord_rooms] Mode: --apply COMPLETE');
  console.log(JSON.stringify(applied, null, 2));
}

const isDirectCli =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectCli) {
  main().catch((err) => {
    console.error('[provision_v2_6_dongphu_discord_rooms] FATAL:', err);
    process.exitCode = 1;
  });
}
