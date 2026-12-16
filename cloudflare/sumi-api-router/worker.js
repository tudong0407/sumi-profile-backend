import { DurableObject } from 'cloudflare:workers';
import {
  NODES,
  DB_HEALTH_SOURCES,
  MODE_CHAINS,
  DB_SOURCE_CHAINS,
  REALM_ORIGIN,
  isRealmPath,
  isSepayPath,
  isSepayWebhookPath,
  SEPAY_DO_SINGLETON_NAME,
  SEPAY_MAX_WEBHOOK_BYTES,
  buildHomeOnlyChain,
  buildRealmChain,
  isHeavyHomeRoute,
  resolveRouteChain,
  parseJsonObjectBody,
  createDefaultControlState,
  createControlStateEngine,
  createInMemoryControlState,
  probeDbSource,
  handleRouterRequest,
  buildInternalRouterErrorResponse,
} from './routerCore.js';
import {
  SumiRealmHubDO as SumiRealmHubCore,
  createRealmHubEngine,
} from './realmHubDO.js';
import {
  SumiSepayQrDO as SumiSepayQrCore,
} from './sepayQrDO.js';

export {
  NODES,
  DB_HEALTH_SOURCES,
  MODE_CHAINS,
  DB_SOURCE_CHAINS,
  REALM_ORIGIN,
  isRealmPath,
  isSepayPath,
  isSepayWebhookPath,
  SEPAY_DO_SINGLETON_NAME,
  SEPAY_MAX_WEBHOOK_BYTES,
  buildHomeOnlyChain,
  buildRealmChain,
  isHeavyHomeRoute,
  resolveRouteChain,
  parseJsonObjectBody,
  createDefaultControlState,
  createControlStateEngine,
  createInMemoryControlState,
  createRealmHubEngine,
  SumiSepayQrCore,
  probeDbSource,
  handleRouterRequest,
  buildInternalRouterErrorResponse,
};

export class SumiControlDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS control_state (
          id TEXT PRIMARY KEY,
          json_val TEXT NOT NULL
        )
      `);
    });

    const sqlStorage = {
      get: async (id) => {
        const rows = this.ctx.storage.sql
          .exec('SELECT json_val FROM control_state WHERE id = ?', id)
          .toArray();
        if (!rows.length) return null;
        try {
          return JSON.parse(rows[0].json_val);
        } catch {
          return null;
        }
      },
      put: async (id, val) => {
        this.ctx.storage.sql.exec(
          `INSERT INTO control_state (id, json_val) VALUES (?, ?)
           ON CONFLICT(id) DO UPDATE SET json_val = excluded.json_val`,
          id,
          JSON.stringify(val),
        );
      },
    };

    this.engine = createControlStateEngine(sqlStorage);
  }

  async getDbState() {
    return this.engine.getDbState();
  }

  async getRoutingMode() {
    return this.engine.getRoutingMode();
  }

  async setRoutingMode(mode) {
    return this.engine.setRoutingMode(mode);
  }

  async setMode(payload) {
    return this.engine.setMode(payload);
  }

  async reportFailover(payload) {
    return this.engine.reportFailover(payload);
  }

  async acquireLock(payload) {
    return this.engine.acquireLock(payload);
  }

  async releaseLock(payload) {
    return this.engine.releaseLock(payload);
  }

  async updateWatermarks(payload) {
    return this.engine.updateWatermarks(payload);
  }

  async applyDbAction(action, payload) {
    return this.engine.applyDbAction(action, payload);
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/db-state') {
      return Response.json(await this.getDbState());
    }
    if (request.method === 'GET' && url.pathname === '/routing-mode') {
      return Response.json(await this.getRoutingMode());
    }
    if (request.method === 'POST' && url.pathname === '/routing-mode') {
      const parsed = await parseJsonObjectBody(request);
      if (!parsed.ok) {
        return Response.json({ ok: false, error: parsed.error }, { status: 400 });
      }
      const res = await this.setRoutingMode(parsed.body.mode);
      return Response.json(res, { status: res.ok ? 200 : 400 });
    }
    if (request.method === 'POST' && url.pathname === '/db-action') {
      const parsed = await parseJsonObjectBody(request);
      if (!parsed.ok) {
        return Response.json({ ok: false, error: parsed.error }, { status: 400 });
      }
      const rawPayload = parsed.body.payload;
      const actionPayload = rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)
        ? rawPayload
        : (rawPayload === undefined ? parsed.body : {});
      const res = await this.applyDbAction(parsed.body.action, actionPayload);
      return Response.json(res, { status: res.status || (res.ok ? 200 : 400) });
    }
    return new Response('Not Found', { status: 404 });
  }
}

export class SumiRealmHubDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.core = new SumiRealmHubCore(ctx, env);
  }

  async fetch(request) {
    return this.core.fetch(request);
  }

  async webSocketMessage(ws, message) {
    return this.core.webSocketMessage(ws, message);
  }

  async webSocketClose(ws, code, reason, wasClean) {
    return this.core.webSocketClose(ws, code, reason, wasClean);
  }

  async webSocketError(ws, error) {
    return this.core.webSocketError(ws, error);
  }

  async broadcastRealmEvent(channelKey, payload) {
    return this.core.broadcastRealmEvent(channelKey, payload);
  }
}

export class SumiSepayQrDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.core = new SumiSepayQrCore(ctx, env);
  }

  async fetch(request) {
    return this.core.fetch(request);
  }

  async alarm() {
    return this.core.alarm();
  }

  async getHealthStats() {
    return this.core.getHealthStats();
  }
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await handleRouterRequest(request, env, ctx);
    } catch (err) {
      console.error(JSON.stringify({
        event: 'sumi_api_router_error',
        path: (() => { try { return new URL(request.url).pathname; } catch { return ''; } })(),
        error: err instanceof Error ? err.message : String(err),
      }));
      return buildInternalRouterErrorResponse(request, err);
    }
  },
};
