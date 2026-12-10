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
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DONG_PHU_CHAMBERS } from '../src/data/v26DongPhuCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const SUMI_GUILD_ID = '1026096141273661450';
export const DEFAULT_DONG_PHU_CHANNELS_CONFIG_PATH = path.join(
  ROOT,
  'src/config/dong_phu_channels.json',
);
export const DEFAULT_BOTGHOST_BOT_ID = '916469360401453067';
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

/**
 * Builds the exact BotGhost authenticated backend proxy payload (`POST /api/dashboard/test_api_action`)
 * using `Authorization: Bot {TOKEN_SECRET}` so browser CORS never blocks Discord REST calls.
 */
export function buildBotGhostTestApiActionPayload({
  botId = DEFAULT_BOTGHOST_BOT_ID,
  method = 'GET',
  url,
  body = null,
} = {}) {
  const upperMethod = String(method || 'GET').toUpperCase();
  const cleanUrl = String(url || '');
  if (!cleanUrl) {
    throw new Error('buildBotGhostTestApiActionPayload requires a non-empty url');
  }
  if (
    upperMethod === 'GET' &&
    /\/guilds\/1026096141273661450\/?$/.test(cleanUrl)
  ) {
    throw new Error('ANTI-HANG GUARD: NEVER call GET /guilds/1026096141273661450!');
  }

  const hasBody = body !== null && body !== undefined;
  const headers = [{ key: 'Authorization', value: 'Bot {TOKEN_SECRET}' }];
  if (hasBody) {
    headers.push({ key: 'Content-Type', value: 'application/json' });
  }

  const requestOptions = {
    method: upperMethod,
    url: cleanUrl,
    headers,
    params: [],
    body: [],
    ...(hasBody
      ? {
          rawBody: typeof body === 'string' ? body : JSON.stringify(body),
          contentType: 'application/json',
        }
      : {}),
    options: {
      excludeEmptyFields: true,
      replaceHeaders: true,
      replaceURL: true,
      ...(hasBody
        ? {
            replaceBody: true,
            bodyMode: 'raw',
            contentType: 'application/json',
            failOnError: false,
          }
        : { failOnError: false }),
    },
  };

  return {
    bot_id: String(botId || DEFAULT_BOTGHOST_BOT_ID),
    request_options: requestOptions,
  };
}

/**
 * Applies the Động Phủ Discord Category + 8 Voice Channels provisioning plan idempotently.
 * - If `opts.discordBotToken` (or `process.env.DISCORD_BOT_TOKEN`) is set, calls Discord REST directly from Node.
 * - Otherwise, evaluates against BotGhost's authenticated `/api/dashboard/test_api_action` proxy via 2-arg `cdpEval(expr, 60000)`.
 */
export function resolveProvisionOutputPaths({
  isApply = false,
  outPath = '',
  configOutPath,
} = {}) {
  if (!isApply) {
    return {
      outPath: outPath || '',
      configOutPath: '',
    };
  }
  const resolvedConfigOut =
    configOutPath === undefined
      ? DEFAULT_DONG_PHU_CHANNELS_CONFIG_PATH
      : configOutPath || '';
  return {
    outPath: outPath || '',
    configOutPath: resolvedConfigOut,
  };
}

export async function applyDongPhuDiscordProvision(plan, opts = {}) {
  const {
    outPath = '',
    configOutPath = '',
    discordBotToken = process.env.DISCORD_BOT_TOKEN || '',
    cdpEvalFn = null,
    fetchImpl = globalThis.fetch,
    sleepFn = (ms) => new Promise((r) => setTimeout(r, ms)),
    cdpTimeoutMs = 60000,
    mutationPaceMs = 1100,
  } = opts;

  let discordReq;

  if (discordBotToken) {
    if (typeof fetchImpl !== 'function') {
      throw new Error('fetchImpl is required for direct DISCORD_BOT_TOKEN provisioning');
    }
    discordReq = async (method, url, body = null) => {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const hasBody = body !== null && body !== undefined;
        const res = await fetchImpl(url, {
          method,
          headers: {
            Authorization: `Bot ${discordBotToken}`,
            ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
          },
          body: hasBody ? JSON.stringify(body) : undefined,
        });
        if (res.status === 429) {
          const retryData = await res.json().catch(() => ({}));
          const waitMs = Math.ceil((Number(retryData?.retry_after || 1.5) + 0.35) * 1000);
          await sleepFn(waitMs);
          continue;
        }
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(`Discord API ${res.status} on ${method} ${url}: ${JSON.stringify(data)}`);
        }
        return data;
      }
      throw new Error(`Exceeded Discord API retry budget on ${method} ${url}`);
    };
  } else if (cdpEvalFn) {
    const botProbeExpr = `(() => {
      const rootEl = document.getElementById('root') || document.body;
      const rk = rootEl && Object.keys(rootEl).find((k) => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
      if (!rk) return { ready: false, botId: null, url: location.href };
      const q = [rootEl[rk]];
      const seen = new Set();
      while (q.length) {
        const n = q.shift();
        if (!n || seen.has(n)) continue;
        seen.add(n);
        const store = n.memoizedProps?.store || (typeof n.stateNode?.getState === 'function' ? n.stateNode : null);
        if (store && typeof store.getState === 'function') {
          const botId = store.getState()?.data?.bot?.id || null;
          return { ready: Boolean(botId), botId: botId ? String(botId) : null, url: location.href };
        }
        if (n.child) q.push(n.child);
        if (n.sibling) q.push(n.sibling);
      }
      return { ready: false, botId: null, url: location.href };
    })()`;

    // Strictly 2-argument call signature: cdpEval(expr, timeoutMs)
    const botInfo = await cdpEvalFn(botProbeExpr, cdpTimeoutMs);
    if (!botInfo?.ready || !botInfo?.botId) {
      throw new Error(
        `BotGhost Redux store not hydrated on open dashboard tab: ${JSON.stringify(botInfo)}`,
      );
    }
    const botId = String(botInfo.botId);

    discordReq = async (method, url, body = null) => {
      const proxyPayload = buildBotGhostTestApiActionPayload({
        botId,
        method,
        url,
        body,
      });
      const serializedBody = JSON.stringify(proxyPayload);

      for (let attempt = 0; attempt < 4; attempt += 1) {
        const proxyExpr = `(async () => {
          const r = await fetch('/api/dashboard/test_api_action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: ${JSON.stringify(serializedBody)},
            signal: AbortSignal.timeout(25000)
          });
          const j = await r.json().catch(() => ({}));
          return {
            httpStatus: r.status,
            apiStatus: j?.api_data?.status ?? null,
            response: j?.api_data?.response ?? null,
            rawError: j?.error ?? null
          };
        })()`;

        // Strictly 2-argument call signature: cdpEval(expr, timeoutMs)
        const out = await cdpEvalFn(proxyExpr, cdpTimeoutMs);

        if (out?.apiStatus === 429 || out?.httpStatus === 429) {
          const retryAfterSec = Number(out?.response?.retry_after || 1.5);
          const waitMs = Math.ceil((retryAfterSec + 0.4) * 1000);
          await sleepFn(waitMs);
          continue;
        }

        if (
          !out ||
          out.httpStatus >= 400 ||
          (out.apiStatus !== null && out.apiStatus >= 400)
        ) {
          throw new Error(
            `BotGhost Discord proxy error on ${method} ${url}: http=${out?.httpStatus} api=${out?.apiStatus} resp=${JSON.stringify(out?.response ?? out?.rawError)}`,
          );
        }
        return out.response;
      }
      throw new Error(`Exceeded BotGhost Discord proxy retry budget on ${method} ${url}`);
    };
  } else {
    const { default: WebSocket } = await import('ws');
    const [verRes, tabsRes] = await Promise.all([
      fetchImpl('http://127.0.0.1:9222/json/version'),
      fetchImpl('http://127.0.0.1:9222/json/list'),
    ]);
    const ver = await verRes.json().catch(() => ({}));
    const tabs = await tabsRes.json();
    const bgTab = (tabs || []).find(
      (t) => t?.type === 'page' && String(t?.url || '').includes('botghost.com'),
    );
    if (!bgTab?.webSocketDebuggerUrl) {
      throw new Error('BotGhost tab not found on Edge CDP 127.0.0.1:9222');
    }

    const botProbeExpr = `(() => {
      const rootEl = document.getElementById('root') || document.body;
      const rk = rootEl && Object.keys(rootEl).find((k) => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
      if (!rk) return { ready: false, botId: null, url: location.href };
      const q = [rootEl[rk]];
      const seen = new Set();
      while (q.length) {
        const n = q.shift();
        if (!n || seen.has(n)) continue;
        seen.add(n);
        const store = n.memoizedProps?.store || (typeof n.stateNode?.getState === 'function' ? n.stateNode : null);
        if (store && typeof store.getState === 'function') {
          const botId = store.getState()?.data?.bot?.id || null;
          return { ready: Boolean(botId), botId: botId ? String(botId) : null, url: location.href };
        }
        if (n.child) q.push(n.child);
        if (n.sibling) q.push(n.sibling);
      }
      return { ready: false, botId: null, url: location.href };
    })()`;

    const ws = new WebSocket(bgTab.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error('CDP WS connect timeout')), 10000);
      ws.on('open', () => {
        clearTimeout(timer);
        res();
      });
      ws.on('error', (err) => {
        clearTimeout(timer);
        rej(err);
      });
    });

    const cdpCall = (id, method, params = {}) =>
      new Promise((res, rej) => {
        const timer = setTimeout(() => {
          ws.off('message', onMsg);
          rej(new Error(`CDP ${method} timeout`));
        }, Math.min(15000, cdpTimeoutMs));
        const onMsg = (raw) => {
          try {
            const m = JSON.parse(raw.toString());
            if (m.id !== id) return;
            clearTimeout(timer);
            ws.off('message', onMsg);
            if (m.error) rej(new Error(JSON.stringify(m.error)));
            else res(m.result);
          } catch {
            // ignore non-json frames
          }
        };
        ws.on('message', onMsg);
        ws.send(JSON.stringify({ id, method, params }));
      });

    let botInfo = null;
    let cookieHeader = '';
    try {
      const evalRes = await cdpCall(1, 'Runtime.evaluate', {
        expression: botProbeExpr,
        awaitPromise: false,
        returnByValue: true,
      });
      botInfo = evalRes?.result?.value || null;
      const ckRes = await cdpCall(2, 'Network.getCookies', {
        urls: ['https://dashboard.botghost.com'],
      });
      const cookies = Array.isArray(ckRes?.cookies) ? ckRes.cookies : [];
      cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    } finally {
      try {
        ws.close();
      } catch {
        // ignore close errors
      }
    }

    if (!botInfo?.ready || !botInfo?.botId) {
      throw new Error(
        `BotGhost Redux store not hydrated on open dashboard tab: ${JSON.stringify(botInfo)}`,
      );
    }
    if (!cookieHeader) {
      throw new Error('BotGhost session cookies not found via Edge CDP Network.getCookies');
    }
    const botId = String(botInfo.botId);
    const userAgent = String(ver?.['User-Agent'] || 'Mozilla/5.0');

    discordReq = async (method, url, body = null) => {
      const proxyPayload = buildBotGhostTestApiActionPayload({
        botId,
        method,
        url,
        body,
      });
      const serializedBody = JSON.stringify(proxyPayload);

      for (let attempt = 0; attempt < 4; attempt += 1) {
        const r = await fetchImpl('https://dashboard.botghost.com/api/dashboard/test_api_action', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: cookieHeader,
            Origin: 'https://dashboard.botghost.com',
            Referer: 'https://dashboard.botghost.com/dashboard/customcommands',
            'User-Agent': userAgent,
          },
          body: serializedBody,
          signal: AbortSignal.timeout(25000),
        });
        const j = await r.json().catch(() => ({}));
        const out = {
          httpStatus: r.status,
          apiStatus: j?.api_data?.status ?? null,
          response: j?.api_data?.response ?? null,
          rawError: j?.error ?? null,
        };

        if (out?.apiStatus === 429 || out?.httpStatus === 429) {
          const retryAfterSec = Number(out?.response?.retry_after || 1.5);
          const waitMs = Math.ceil((retryAfterSec + 0.4) * 1000);
          await sleepFn(waitMs);
          continue;
        }

        if (
          !out ||
          out.httpStatus >= 400 ||
          (out.apiStatus !== null && out.apiStatus >= 400)
        ) {
          throw new Error(
            `BotGhost Discord proxy error on ${method} ${url}: http=${out?.httpStatus} api=${out?.apiStatus} resp=${JSON.stringify(out?.response ?? out?.rawError)}`,
          );
        }
        return out.response;
      }
      throw new Error(`Exceeded BotGhost Discord proxy retry budget on ${method} ${url}`);
    };
  }

  const existing = await discordReq('GET', plan.endpoint);
  if (!Array.isArray(existing)) {
    throw new Error(`Expected guild channels array from GET ${plan.endpoint}, got: ${JSON.stringify(existing)}`);
  }

  let cat = existing.find((c) => c && c.type === 4 && c.name === plan.category.name);
  if (!cat) {
    cat = await discordReq('POST', plan.endpoint, plan.category);
    await sleepFn(mutationPaceMs);
  }

  const channelMap = {};
  const createdChannels = [];
  for (const chSpec of plan.voice_channels) {
    let found = existing.find(
      (c) => c && c.type === 2 && c.parent_id === cat.id && c.name === chSpec.name,
    );
    if (!found) {
      found = await discordReq('POST', plan.endpoint, {
        name: chSpec.name,
        type: 2,
        parent_id: cat.id,
      });
      await sleepFn(mutationPaceMs);
    }
    channelMap[chSpec.chamber_id] = found.id;
    createdChannels.push({
      chamber_id: chSpec.chamber_id,
      channel_id: found.id,
      name: found.name,
      parent_id: cat.id,
    });
  }

  const result = {
    guild_id: plan.guild_id,
    category_id: cat.id,
    category_name: cat.name,
    channel_map: channelMap,
    channels: createdChannels,
  };

  const trackedPayload = {
    guild_id: plan.guild_id,
    category_id: cat.id,
    channel_map: channelMap,
    channels: createdChannels,
  };

  let resolvedConfigAbs = '';
  if (configOutPath) {
    resolvedConfigAbs = path.isAbsolute(configOutPath)
      ? configOutPath
      : path.join(ROOT, configOutPath);
    fs.mkdirSync(path.dirname(resolvedConfigAbs), { recursive: true });
    fs.writeFileSync(resolvedConfigAbs, `${JSON.stringify(trackedPayload, null, 2)}\n`, 'utf8');
  }

  if (outPath) {
    const absOut = path.isAbsolute(outPath) ? outPath : path.join(ROOT, outPath);
    if (path.resolve(absOut) !== (resolvedConfigAbs ? path.resolve(resolvedConfigAbs) : '')) {
      fs.mkdirSync(path.dirname(absOut), { recursive: true });
      fs.writeFileSync(absOut, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
    }
  }
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  const isApply = args.includes('--apply');
  const outIdx = args.indexOf('--out');
  const outPath = outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : '';
  const cfgIdx = args.indexOf('--config-out');
  const rawConfigOut = cfgIdx >= 0 && args[cfgIdx + 1] ? args[cfgIdx + 1] : undefined;

  const plan = buildDongPhuDiscordCategoryPayload();
  const resolvedOutputs = resolveProvisionOutputPaths({
    isApply,
    outPath,
    configOutPath: rawConfigOut,
  });

  if (!isApply) {
    if (resolvedOutputs.outPath) {
      const absDryOut = path.isAbsolute(resolvedOutputs.outPath)
        ? resolvedOutputs.outPath
        : path.join(ROOT, resolvedOutputs.outPath);
      fs.mkdirSync(path.dirname(absDryOut), { recursive: true });
      fs.writeFileSync(absDryOut, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
    }
    console.log('[provision_v2_6_dongphu_discord_rooms] Mode: --dry-run (0 Discord/CDP calls)');
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  const applied = await applyDongPhuDiscordProvision(plan, {
    outPath: resolvedOutputs.outPath,
    configOutPath: resolvedOutputs.configOutPath,
  });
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
