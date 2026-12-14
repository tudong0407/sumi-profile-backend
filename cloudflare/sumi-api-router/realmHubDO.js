/**
 * cloudflare/sumi-api-router/realmHubDO.js
 * Pure-JS WebSocket Hibernation & SQLite event hub for SuMi Ver 2.8 (« Vạn Giới Chinh Đồ »).
 *
 * Pre-Flight Ruling 1:
 * - Zero top-level `cloudflare:workers` import so pure Node `node --test` imports work directly.
 * - Export `createRealmHubEngine(storageSql, ctxCallbacks)` and `export class SumiRealmHubDO`.
 */

import { isAllowedWikiCorsOrigin } from './routerCore.js';

const MAX_RETAINED_EVENTS = 500;
const MAX_RETAINED_CLIENT_EVENTS = 100;
const MAX_CHANNELS_PER_SOCKET = 32;
const MAX_CLIENT_WS_BYTES = 16_384;
const SAFE_CLIENT_EVENT_TYPES = new Set([
  'client_ping',
  'client_chat',
  'client_event',
  'march_ping',
]);

function readHeaderCaseInsensitive(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') {
    return String(headers.get(name) || '').trim();
  }
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (String(k).toLowerCase() === lower) {
      return Array.isArray(v) ? String(v[0] || '').trim() : String(v ?? '').trim();
    }
  }
  return '';
}

function sanitizeChannelKey(raw, fallback = 'global') {
  const s = String(raw || '').trim().slice(0, 128);
  return s || fallback;
}

function validateChannelSubscription(rawChannel, userId) {
  const clean = sanitizeChannelKey(rawChannel, '');
  if (!clean || clean === '*' || clean.includes('*')) {
    return { ok: false, code: 'FORBIDDEN_CHANNEL', channel: clean || '*' };
  }
  const cleanUserId = String(userId || '').trim();
  if (clean.startsWith('user:')) {
    const targetUserId = clean.slice('user:'.length);
    if (!cleanUserId || !targetUserId || targetUserId !== cleanUserId) {
      return { ok: false, code: 'FORBIDDEN_CHANNEL', channel: clean };
    }
  }
  if (clean.startsWith('alliance:') && !cleanUserId) {
    return { ok: false, code: 'FORBIDDEN_CHANNEL', channel: clean };
  }
  return { ok: true, channel: clean };
}

function parseInitialChannels(url, userId = null) {
  const channels = new Set();
  const rejected = [];
  const addChannel = (raw) => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return;
    const check = validateChannelSubscription(trimmed, userId);
    if (!check.ok) {
      rejected.push(check.channel);
      return;
    }
    channels.add(check.channel);
  };
  const addCsv = (raw) => {
    for (const part of String(raw || '').split(',')) {
      addChannel(part);
    }
  };
  addCsv(url.searchParams.get('channel'));
  addCsv(url.searchParams.get('channels'));
  const seasonId = String(url.searchParams.get('season_id') || '').trim().slice(0, 64);
  if (seasonId) {
    addChannel(`season:${seasonId}`);
  }
  if (channels.size === 0 && rejected.length === 0) {
    channels.add('global');
  }
  return {
    channels: [...channels].slice(0, MAX_CHANNELS_PER_SOCKET),
    rejected,
  };
}

function getRawMessageByteLength(message) {
  if (typeof message === 'string') {
    return new TextEncoder().encode(message).byteLength;
  }
  if (message instanceof ArrayBuffer || ArrayBuffer.isView(message)) {
    return message.byteLength;
  }
  return new TextEncoder().encode(String(message ?? '')).byteLength;
}

function decodeWsMessage(message) {
  if (typeof message === 'string') return message;
  if (message instanceof ArrayBuffer || ArrayBuffer.isView(message)) {
    return new TextDecoder().decode(message);
  }
  return String(message ?? '');
}

function createInMemoryHubSql() {
  const events = [];
  const clientEvents = [];
  let nextId = 1;
  let nextClientId = 1;
  return {
    events,
    clientEvents,
    exec(sql, ...params) {
      const normalized = String(sql || '').trim();
      if (/^CREATE\s+(TABLE|INDEX)/i.test(normalized)) {
        return { toArray: () => [], one: () => null };
      }
      if (/^INSERT\s+INTO\s+realm_hub_client_events/i.test(normalized)) {
        const [channel_key, event_type, payload_json, created_at] = params;
        const row = {
          id: nextClientId++,
          channel_key,
          event_type,
          payload_json,
          created_at,
        };
        clientEvents.push(row);
        return { toArray: () => [{ id: row.id }], one: () => ({ id: row.id }) };
      }
      if (/^INSERT\s+INTO\s+realm_hub_events/i.test(normalized)) {
        const [channel_key, event_type, payload_json, created_at] = params;
        const row = {
          id: nextId++,
          channel_key,
          event_type,
          payload_json,
          created_at,
        };
        events.push(row);
        return { toArray: () => [{ id: row.id }], one: () => ({ id: row.id }) };
      }
      if (/^SELECT\s+last_insert_rowid/i.test(normalized)) {
        const lastId = events.length > 0 ? events[events.length - 1].id : 0;
        return { toArray: () => [{ id: lastId }], one: () => ({ id: lastId }) };
      }
      if (/^DELETE\s+FROM\s+realm_hub_client_events/i.test(normalized)) {
        const keep = Math.max(0, Number(params[0] ?? MAX_RETAINED_CLIENT_EVENTS));
        if (clientEvents.length > keep) {
          clientEvents.splice(0, clientEvents.length - keep);
        }
        return { toArray: () => [], one: () => null };
      }
      if (/^DELETE\s+FROM\s+realm_hub_events/i.test(normalized)) {
        const keep = Math.max(0, Number(params[0] ?? MAX_RETAINED_EVENTS));
        if (events.length > keep) {
          events.splice(0, events.length - keep);
        }
        return { toArray: () => [], one: () => null };
      }
      if (/^SELECT\s+COUNT\(\*\)/i.test(normalized)) {
        const list = /FROM\s+realm_hub_client_events/i.test(normalized) ? clientEvents : events;
        return { toArray: () => [{ count: list.length }], one: () => ({ count: list.length }) };
      }
      if (/^SELECT\s+/i.test(normalized) && /FROM\s+realm_hub_(?:client_)?events/i.test(normalized)) {
        const source = /FROM\s+realm_hub_client_events/i.test(normalized) ? clientEvents : events;
        let rows = [...source];
        let paramIdx = 0;
        if (/channel_key\s*=\s*\?/i.test(normalized)) {
          const ch = params[paramIdx++];
          rows = rows.filter((r) => r.channel_key === ch);
        }
        if (/id\s*>\s*\?/i.test(normalized)) {
          const afterId = Number(params[paramIdx++] || 0);
          rows = rows.filter((r) => r.id > afterId);
        }
        if (/LIMIT\s+\?/i.test(normalized)) {
          const lim = Math.max(1, Number(params[paramIdx] || 50));
          rows = rows.slice(0, lim);
        }
        return { toArray: () => rows, one: () => rows[0] || null };
      }
      return { toArray: () => [], one: () => null };
    },
  };
}

function createInMemoryWebSocketPair() {
  const makeSide = () => {
    let attachment = null;
    const listeners = new Map();
    const sock = {
      readyState: 1,
      _peer: null,
      send(data) {
        if (this.readyState !== 1) return;
        const peer = this._peer;
        if (peer && peer.readyState === 1) {
          peer._emit('message', { data });
        }
      },
      close(code = 1000, reason = '') {
        if (this.readyState >= 2) return;
        this.readyState = 3;
        this._emit('close', { code, reason, wasClean: true });
        if (this._peer && this._peer.readyState < 2) {
          this._peer.readyState = 3;
          this._peer._emit('close', { code, reason, wasClean: true });
        }
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      _emit(type, evt) {
        for (const fn of listeners.get(type) || []) {
          try {
            fn(evt);
          } catch {
            // Ignore listener errors in fallback socket shim
          }
        }
      },
      serializeAttachment(val) {
        attachment = JSON.parse(JSON.stringify(val));
      },
      deserializeAttachment() {
        return attachment ? JSON.parse(JSON.stringify(attachment)) : null;
      },
    };
    return sock;
  };
  const client = makeSide();
  const server = makeSide();
  client._peer = server;
  server._peer = client;
  return [client, server];
}

function normalizePairResult(rawPair) {
  if (Array.isArray(rawPair) && rawPair.length >= 2) {
    return [rawPair[0], rawPair[1]];
  }
  if (rawPair && typeof rawPair === 'object') {
    if (rawPair[0] && rawPair[1]) return [rawPair[0], rawPair[1]];
    if (rawPair.client && rawPair.server) return [rawPair.client, rawPair.server];
  }
  return createInMemoryWebSocketPair();
}

function buildWebSocketUpgradeResponse(clientSocket) {
  try {
    return new Response(null, { status: 101, webSocket: clientSocket });
  } catch {
    // Node undici Response throws RangeError for status < 200; return a compatible 101 descriptor for pure-Node tests
    return {
      ok: true,
      status: 101,
      statusText: 'Switching Protocols',
      webSocket: clientSocket,
      headers: new Headers({ Upgrade: 'websocket', Connection: 'Upgrade' }),
      json: async () => ({ ok: true, status: 101 }),
      text: async () => '',
      body: null,
    };
  }
}

function normalizeCloseCode(code) {
  const n = Number(code);
  if (!Number.isInteger(n)) return 1000;
  if (n === 1000 || (n >= 3000 && n <= 4999)) return n;
  return 1000;
}

/**
 * Creates a pure-JS Durable Object engine for Realm WebSocket Hibernation & SQLite event persistence.
 */
export function createRealmHubEngine(storageSql, ctxCallbacks = {}) {
  const nowFn = typeof ctxCallbacks.now === 'function' ? ctxCallbacks.now : () => Date.now();
  const maxRetainedEvents = Math.max(10, Number(ctxCallbacks.maxRetainedEvents || MAX_RETAINED_EVENTS));
  const maxRetainedClientEvents = Math.max(10, Number(ctxCallbacks.maxRetainedClientEvents || MAX_RETAINED_CLIENT_EVENTS));
  const maxClientWsBytes = Math.max(256, Number(ctxCallbacks.maxClientWsBytes || MAX_CLIENT_WS_BYTES));
  const requireOrigin = Boolean(ctxCallbacks.requireOrigin);

  const hasHighLevelAdapter = Boolean(
    storageSql && typeof storageSql.appendEvent === 'function' && typeof storageSql.listEvents === 'function',
  );
  const rawSql = hasHighLevelAdapter
    ? null
    : (storageSql && typeof storageSql.exec === 'function' ? storageSql : createInMemoryHubSql());

  let schemaInitialized = false;
  function ensureSchema() {
    if (schemaInitialized || hasHighLevelAdapter) return;
    rawSql.exec(`
      CREATE TABLE IF NOT EXISTS realm_hub_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        channel_key TEXT NOT NULL,
        event_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )
    `);
    rawSql.exec(`
      CREATE INDEX IF NOT EXISTS idx_realm_hub_events_channel_id
        ON realm_hub_events (channel_key, id)
    `);
    rawSql.exec(`
      CREATE TABLE IF NOT EXISTS realm_hub_client_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        channel_key TEXT NOT NULL,
        event_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )
    `);
    rawSql.exec(`
      CREATE INDEX IF NOT EXISTS idx_realm_hub_client_events_channel_id
        ON realm_hub_client_events (channel_key, id)
    `);
    schemaInitialized = true;
  }

  function insertBoundedEvent(tableName, maxRows, channelKey, eventType, payloadJson, createdAt) {
    ensureSchema();
    let insertedId = null;
    try {
      const cursor = rawSql.exec(
        `INSERT INTO ${tableName} (channel_key, event_type, payload_json, created_at)
         VALUES (?, ?, ?, ?)
         RETURNING id`,
        channelKey,
        eventType,
        payloadJson,
        createdAt,
      );
      const rows = typeof cursor?.toArray === 'function' ? cursor.toArray() : [];
      if (rows[0]?.id !== undefined) {
        insertedId = Number(rows[0].id);
      }
    } catch {
      rawSql.exec(
        `INSERT INTO ${tableName} (channel_key, event_type, payload_json, created_at)
         VALUES (?, ?, ?, ?)`,
        channelKey,
        eventType,
        payloadJson,
        createdAt,
      );
    }
    if (insertedId === null || !Number.isFinite(insertedId)) {
      const row = rawSql.exec('SELECT last_insert_rowid() AS id')?.toArray?.()?.[0];
      insertedId = Number(row?.id || 1);
    }
    rawSql.exec(
      `DELETE FROM ${tableName}
       WHERE id NOT IN (SELECT id FROM ${tableName} ORDER BY id DESC LIMIT ?)`,
      maxRows,
    );
    return insertedId;
  }

  function appendEvent(channelKey, eventType, payloadJson, createdAt) {
    if (hasHighLevelAdapter) {
      return storageSql.appendEvent(channelKey, eventType, payloadJson, createdAt);
    }
    return insertBoundedEvent(
      'realm_hub_events',
      maxRetainedEvents,
      channelKey,
      eventType,
      payloadJson,
      createdAt,
    );
  }

  function appendClientEvent(channelKey, eventType, payloadJson, createdAt) {
    if (hasHighLevelAdapter) {
      if (typeof storageSql.appendClientEvent === 'function') {
        return storageSql.appendClientEvent(channelKey, eventType, payloadJson, createdAt);
      }
      return nowFn();
    }
    // Client frames go ONLY to isolated `realm_hub_client_events` so they never evict server `realm_hub_events`
    return insertBoundedEvent(
      'realm_hub_client_events',
      maxRetainedClientEvents,
      channelKey,
      eventType,
      payloadJson,
      createdAt,
    );
  }

  function listEvents(channelKey = null, afterId = 0, limit = 50) {
    if (hasHighLevelAdapter) {
      return storageSql.listEvents(channelKey, afterId, limit);
    }
    ensureSchema();
    const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 50)));
    const safeAfter = Math.max(0, Math.floor(Number(afterId) || 0));
    const cursor = channelKey
      ? rawSql.exec(
          `SELECT id, channel_key, event_type, payload_json, created_at
           FROM realm_hub_events
           WHERE channel_key = ? AND id > ?
           ORDER BY id ASC
           LIMIT ?`,
          channelKey,
          safeAfter,
          safeLimit,
        )
      : rawSql.exec(
          `SELECT id, channel_key, event_type, payload_json, created_at
           FROM realm_hub_events
           WHERE id > ?
           ORDER BY id ASC
           LIMIT ?`,
          safeAfter,
          safeLimit,
        );
    return typeof cursor?.toArray === 'function' ? cursor.toArray() : [];
  }

  function countEvents() {
    if (hasHighLevelAdapter && typeof storageSql.countEvents === 'function') {
      return storageSql.countEvents();
    }
    if (hasHighLevelAdapter) {
      return storageSql.listEvents(null, 0, maxRetainedEvents).length;
    }
    ensureSchema();
    const rows = rawSql.exec('SELECT COUNT(*) AS count FROM realm_hub_events')?.toArray?.() || [];
    return Number(rows[0]?.count || 0);
  }

  const fallbackSockets = new Set();
  const attachmentFallback = new WeakMap();

  function getAttachment(ws) {
    if (ws && typeof ws.deserializeAttachment === 'function') {
      try {
        const val = ws.deserializeAttachment();
        if (val && typeof val === 'object') return val;
      } catch {
        // Fallback below
      }
    }
    return attachmentFallback.get(ws) || null;
  }

  function setAttachment(ws, meta) {
    attachmentFallback.set(ws, meta);
    if (ws && typeof ws.serializeAttachment === 'function') {
      try {
        ws.serializeAttachment(meta);
      } catch {
        // Ignore mock serialize failures when fallback WeakMap holds state
      }
    }
  }

  function acceptSocket(ws, tags) {
    if (typeof ctxCallbacks.acceptWebSocket === 'function') {
      ctxCallbacks.acceptWebSocket(ws, tags);
      return;
    }
    fallbackSockets.add(ws);
  }

  function getSockets(tag = undefined) {
    if (typeof ctxCallbacks.getWebSockets === 'function') {
      const list = tag !== undefined ? ctxCallbacks.getWebSockets(tag) : ctxCallbacks.getWebSockets();
      return Array.isArray(list) ? list : [];
    }
    return [...fallbackSockets].filter((s) => s && (s.readyState === undefined || s.readyState === 1));
  }

  function createPair() {
    if (typeof ctxCallbacks.createWebSocketPair === 'function') {
      return normalizePairResult(ctxCallbacks.createWebSocketPair());
    }
    if (typeof globalThis.WebSocketPair !== 'undefined') {
      return normalizePairResult(new globalThis.WebSocketPair());
    }
    return createInMemoryWebSocketPair();
  }

  function safeSend(ws, data) {
    if (!ws || typeof ws.send !== 'function') return false;
    if (ws.readyState !== undefined && ws.readyState !== 1) return false;
    try {
      ws.send(typeof data === 'string' ? data : JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }

  function fanOutToSubscribers(cleanChannel, serializedEnvelope) {
    let deliveredCount = 0;
    for (const ws of getSockets()) {
      const att = getAttachment(ws);
      const channels = Array.isArray(att?.channels) && att.channels.length > 0
        ? att.channels
        : ['global'];
      if (!channels.includes(cleanChannel)) {
        continue;
      }
      if (safeSend(ws, serializedEnvelope)) {
        deliveredCount += 1;
      }
    }
    return deliveredCount;
  }

  async function broadcastRealmEvent(channelKey, payload = {}) {
    const cleanChannel = sanitizeChannelKey(channelKey, 'global');
    if (!cleanChannel || cleanChannel === '*' || cleanChannel.includes('*')) {
      return { ok: false, error: 'FORBIDDEN_CHANNEL', channel: cleanChannel || '*' };
    }
    const cleanPayload = payload && typeof payload === 'object' ? { ...payload } : { value: payload };
    const eventType = String(cleanPayload.type || cleanPayload.event || 'realm_event').trim().slice(0, 64) || 'realm_event';
    const ts = nowFn();
    const id = appendEvent(cleanChannel, eventType, JSON.stringify(cleanPayload), ts);

    const envelope = JSON.stringify({
      id,
      channelKey: cleanChannel,
      type: eventType,
      source: 'server',
      payload: cleanPayload,
      ts,
    });

    const deliveredCount = fanOutToSubscribers(cleanChannel, envelope);

    return {
      ok: true,
      id,
      channelKey: cleanChannel,
      type: eventType,
      source: 'server',
      deliveredCount,
      ts,
    };
  }

  async function webSocketMessage(ws, message) {
    if (getRawMessageByteLength(message) > maxClientWsBytes) {
      safeSend(ws, { type: 'error', code: 'PAYLOAD_TOO_LARGE', maxBytes: maxClientWsBytes });
      return { ok: false, error: 'PAYLOAD_TOO_LARGE' };
    }

    const raw = decodeWsMessage(message).trim();
    if (!raw) return { ok: false, error: 'EMPTY_MESSAGE' };

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      safeSend(ws, { type: 'error', code: 'INVALID_JSON', error: 'INVALID_JSON' });
      return { ok: false, error: 'INVALID_JSON' };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      safeSend(ws, { type: 'error', code: 'INVALID_MESSAGE_OBJECT', error: 'INVALID_MESSAGE_OBJECT' });
      return { ok: false, error: 'INVALID_MESSAGE_OBJECT' };
    }

    const msgType = String(parsed.type || '').trim();
    const currentAtt = getAttachment(ws) || { channels: ['global'] };
    const existingChannels = Array.isArray(currentAtt.channels) && currentAtt.channels.length > 0
      ? currentAtt.channels.filter((c) => validateChannelSubscription(c, currentAtt.userId).ok)
      : ['global'];
    const safeExisting = existingChannels.length > 0 ? [...existingChannels] : ['global'];

    if (msgType === 'ping') {
      const ts = nowFn();
      safeSend(ws, { type: 'pong', ts });
      return { ok: true, type: 'pong', ts };
    }

    if (msgType === 'subscribe') {
      const rawRequested = [
        ...(Array.isArray(parsed.channels) ? parsed.channels : []),
        ...(parsed.channel !== undefined && parsed.channel !== null ? [parsed.channel] : []),
        ...(parsed.channelKey !== undefined && parsed.channelKey !== null ? [parsed.channelKey] : []),
      ];
      const validRequested = [];
      for (const cand of rawRequested) {
        const trimmed = String(cand || '').trim();
        if (!trimmed) continue;
        const check = validateChannelSubscription(trimmed, currentAtt.userId);
        if (!check.ok) {
          safeSend(ws, { type: 'error', code: 'FORBIDDEN_CHANNEL', channel: check.channel });
          return { ok: false, error: 'FORBIDDEN_CHANNEL', channel: check.channel };
        }
        validRequested.push(check.channel);
      }
      const merged = [...new Set([...safeExisting, ...validRequested])].slice(0, MAX_CHANNELS_PER_SOCKET);
      setAttachment(ws, { ...currentAtt, channels: merged });
      safeSend(ws, { type: 'subscribed', channels: merged });
      return { ok: true, type: 'subscribed', channels: merged };
    }

    if (msgType === 'unsubscribe') {
      const removeSet = new Set(
        [
          ...(Array.isArray(parsed.channels) ? parsed.channels : []),
          ...(parsed.channel ? [parsed.channel] : []),
          ...(parsed.channelKey ? [parsed.channelKey] : []),
        ]
          .map((c) => sanitizeChannelKey(c, ''))
          .filter(Boolean),
      );
      const remaining = safeExisting.filter((c) => !removeSet.has(c));
      const nextChannels = remaining.length > 0 ? remaining : ['global'];
      setAttachment(ws, { ...currentAtt, channels: nextChannels });
      safeSend(ws, { type: 'unsubscribed', channels: nextChannels });
      return { ok: true, type: 'unsubscribed', channels: nextChannels };
    }

    const targetChannel = sanitizeChannelKey(
      parsed.channelKey || parsed.channel || safeExisting[0] || 'global',
    );
    const channelCheck = validateChannelSubscription(targetChannel, currentAtt.userId);
    if (!channelCheck.ok || !safeExisting.includes(channelCheck.channel)) {
      const errChannel = channelCheck.ok ? channelCheck.channel : channelCheck.channel;
      safeSend(ws, { type: 'error', code: 'FORBIDDEN_CHANNEL', channel: errChannel });
      return { ok: false, error: 'FORBIDDEN_CHANNEL', channel: errChannel };
    }

    const safeClientType = SAFE_CLIENT_EVENT_TYPES.has(msgType) ? msgType : 'client_event';
    const basePayload = parsed.payload && typeof parsed.payload === 'object' && !Array.isArray(parsed.payload)
      ? { ...parsed.payload }
      : { ...parsed };
    if (msgType && safeClientType === 'client_event' && msgType !== 'client_event') {
      basePayload.requestedType = msgType.slice(0, 64);
    }
    basePayload.type = safeClientType;
    basePayload.origin = 'client';
    basePayload.source = 'client';
    if (currentAtt.userId) {
      basePayload.senderUserId = currentAtt.userId;
    } else {
      delete basePayload.senderUserId;
    }

    const ts = nowFn();
    const id = appendClientEvent(
      channelCheck.channel,
      safeClientType,
      JSON.stringify(basePayload),
      ts,
    );
    const envelope = JSON.stringify({
      id,
      channelKey: channelCheck.channel,
      type: safeClientType,
      source: 'client',
      payload: basePayload,
      ts,
    });
    const deliveredCount = fanOutToSubscribers(channelCheck.channel, envelope);

    return {
      ok: true,
      id,
      channelKey: channelCheck.channel,
      type: safeClientType,
      source: 'client',
      deliveredCount,
      ts,
    };
  }

  async function webSocketClose(ws, code = 1000, reason = '', _wasClean = true) {
    fallbackSockets.delete(ws);
    if (ws && ws.readyState !== 3 && typeof ws.close === 'function') {
      try {
        ws.close(normalizeCloseCode(code), String(reason || '').slice(0, 120));
      } catch {
        // Ignore already-closed socket errors
      }
    }
  }

  async function webSocketError(ws, _error) {
    fallbackSockets.delete(ws);
    if (ws && ws.readyState !== 3 && typeof ws.close === 'function') {
      try {
        ws.close(1011, 'WebSocket error');
      } catch {
        // Ignore close errors on broken sockets
      }
    }
  }

  async function fetch(request) {
    const hasOrigin = request.headers.has('Origin');
    const origin = readHeaderCaseInsensitive(request.headers, 'Origin');
    if ((hasOrigin || requireOrigin) && !isAllowedWikiCorsOrigin(origin)) {
      return new Response(JSON.stringify({ ok: false, error: 'FORBIDDEN_ORIGIN' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }

    const url = new URL(request.url);
    const upgradeHeader = readHeaderCaseInsensitive(request.headers, 'Upgrade').toLowerCase();
    if (
      request.method === 'GET'
      && upgradeHeader === 'websocket'
      && (url.pathname === '/' || url.pathname === '/ws' || url.pathname.toLowerCase() === '/api/realm/ws')
    ) {
      if (!isAllowedWikiCorsOrigin(origin)) {
        return new Response(JSON.stringify({ ok: false, error: 'FORBIDDEN_ORIGIN' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        });
      }
      const userId = readHeaderCaseInsensitive(request.headers, 'x-sumi-wiki-user-id') || null;
      const { channels, rejected } = parseInitialChannels(url, userId);
      if (rejected.length > 0) {
        return new Response(
          JSON.stringify({ ok: false, error: 'FORBIDDEN_CHANNEL', channels: rejected }),
          {
            status: 403,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
          },
        );
      }
      const tags = [];
      if (userId) tags.push(`user:${userId}`.slice(0, 256));
      for (const ch of channels.slice(0, 4)) {
        tags.push(`ch:${ch}`.slice(0, 256));
      }
      const [clientWs, serverWs] = createPair();
      acceptSocket(serverWs, tags);
      setAttachment(serverWs, {
        userId,
        origin: origin || null,
        channels,
        connectedAt: nowFn(),
      });
      return buildWebSocketUpgradeResponse(clientWs);
    }

    if (request.method === 'POST' && url.pathname === '/broadcast') {
      let body = null;
      try {
        body = await request.json();
      } catch {
        return new Response(JSON.stringify({ ok: false, error: 'INVALID_JSON_BODY' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return new Response(JSON.stringify({ ok: false, error: 'INVALID_JSON_BODY' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const channelKey = body.channelKey || body.channel || 'global';
      const payload = body.payload !== undefined ? body.payload : body;
      const res = await broadcastRealmEvent(channelKey, payload);
      return new Response(JSON.stringify(res), {
        status: res.ok ? 200 : 403,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }

    if (request.method === 'GET' && url.pathname === '/events') {
      const channelKey = url.searchParams.get('channel') || url.searchParams.get('channelKey') || null;
      const afterId = Number(url.searchParams.get('afterId') || 0);
      const limit = Number(url.searchParams.get('limit') || 50);
      return new Response(
        JSON.stringify({ ok: true, events: listEvents(channelKey, afterId, limit) }),
        { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } },
      );
    }

    if (request.method === 'GET' && (url.pathname === '/stats' || url.pathname === '/health')) {
      return new Response(
        JSON.stringify({
          ok: true,
          connectedSockets: getSockets().length,
          persistedEvents: countEvents(),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } },
      );
    }

    return new Response('Not Found', { status: 404 });
  }

  return {
    ensureSchema,
    appendEvent,
    appendClientEvent,
    listEvents,
    countEvents,
    fetch,
    webSocketMessage,
    webSocketClose,
    webSocketError,
    broadcastRealmEvent,
  };
}

/**
 * Pure-JS Durable Object class wrapped by `worker.js` `SumiRealmHubDO extends DurableObject`.
 */
export class SumiRealmHubDO {
  constructor(ctx = {}, env = {}) {
    this.ctx = ctx;
    this.env = env;

    const sql = ctx?.storage?.sql || createInMemoryHubSql();
    const callbacks = {
      acceptWebSocket: typeof ctx?.acceptWebSocket === 'function'
        ? (ws, tags) => ctx.acceptWebSocket(ws, tags)
        : undefined,
      getWebSockets: typeof ctx?.getWebSockets === 'function'
        ? (tag) => (tag !== undefined ? ctx.getWebSockets(tag) : ctx.getWebSockets())
        : undefined,
      createWebSocketPair: typeof env?.__WEBSOCKET_PAIR === 'function'
        ? () => env.__WEBSOCKET_PAIR()
        : undefined,
    };

    this.engine = createRealmHubEngine(sql, callbacks);
    if (typeof ctx?.blockConcurrencyWhile === 'function') {
      ctx.blockConcurrencyWhile(async () => {
        this.engine.ensureSchema();
      });
    } else {
      this.engine.ensureSchema();
    }
  }

  async fetch(request) {
    return this.engine.fetch(request);
  }

  async webSocketMessage(ws, message) {
    return this.engine.webSocketMessage(ws, message);
  }

  async webSocketClose(ws, code, reason, wasClean) {
    return this.engine.webSocketClose(ws, code, reason, wasClean);
  }

  async webSocketError(ws, error) {
    return this.engine.webSocketError(ws, error);
  }

  async broadcastRealmEvent(channelKey, payload) {
    return this.engine.broadcastRealmEvent(channelKey, payload);
  }
}
