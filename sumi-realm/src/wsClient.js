/**
 * sumi-realm/src/wsClient.js
 * Pure ESM WebSocket client for SumiRealmHubDO (`wss://api.thodong.com/api/realm/ws`).
 *
 * Security & Resilience:
 * - Strictly rejects wildcard `*` or mismatched `user:<otherId>` subscriptions.
 * - Handles ping/pong keepalive, malformed frame safety, and exponential backoff reconnect.
 * - Strictly self-contained for Cloudflare Pages deployment.
 */

export const DEFAULT_WS_API_BASE = 'https://api.thodong.com';
export const FORBIDDEN_WILDCARD_CHANNEL = 'FORBIDDEN_WILDCARD_CHANNEL';

function createChannelError(channel, detail = 'Wildcard or unauthorized channel subscription is forbidden') {
  const err = new Error(`${FORBIDDEN_WILDCARD_CHANNEL}: ${detail} (${String(channel ?? '')})`);
  err.code = FORBIDDEN_WILDCARD_CHANNEL;
  err.channel = String(channel ?? '');
  return err;
}

function validateChannel(rawChannel, expectedUserId = null) {
  const clean = String(rawChannel ?? '').trim();
  if (!clean || clean === '*' || clean.includes('*')) {
    throw createChannelError(rawChannel, 'Wildcard "*" channel is prohibited');
  }
  if (clean.startsWith('user:')) {
    const targetId = clean.slice('user:'.length);
    const expected = expectedUserId ? String(expectedUserId).trim() : '';
    if (!expected || !targetId || targetId !== expected) {
      throw createChannelError(clean, 'Cannot subscribe to unauthorized or foreign user channel');
    }
  }
  return clean;
}

function normalizeChannelInput(channelsInput, userId = null) {
  const list = [];
  if (Array.isArray(channelsInput)) {
    for (const entry of channelsInput) {
      for (const part of String(entry ?? '').split(',')) {
        const trimmed = part.trim();
        if (trimmed) list.push(trimmed);
      }
    }
  } else if (typeof channelsInput === 'string' && channelsInput.trim()) {
    for (const part of channelsInput.split(',')) {
      const trimmed = part.trim();
      if (trimmed) list.push(trimmed);
    }
  } else {
    list.push('global');
    if (userId) {
      list.push(`user:${String(userId).trim()}`);
    }
  }

  const cleanUserId = userId ? String(userId).trim() : null;
  const deduped = [];
  const seen = new Set();
  for (const cand of list) {
    const valid = validateChannel(cand, cleanUserId);
    if (!seen.has(valid)) {
      seen.add(valid);
      deduped.push(valid);
    }
  }
  if (deduped.length === 0) {
    throw createChannelError('', 'At least one valid non-wildcard channel is required');
  }
  return deduped;
}

function resolveWsOrigin(opts = {}) {
  const winBase = typeof globalThis !== 'undefined' && globalThis.window
    ? globalThis.window.__SUMI_REALM_API_BASE__
    : '';
  const raw = String(opts.apiBase ?? winBase ?? DEFAULT_WS_API_BASE).trim() || DEFAULT_WS_API_BASE;
  const parsed = new URL(raw.replace(/\/+$/, ''));
  if (parsed.protocol === 'https:') parsed.protocol = 'wss:';
  else if (parsed.protocol === 'http:') parsed.protocol = 'ws:';
  else if (parsed.protocol !== 'wss:' && parsed.protocol !== 'ws:') {
    throw new Error(`Unsupported WebSocket protocol: ${parsed.protocol}`);
  }
  return parsed.origin;
}

/**
 * Builds the validated WebSocket endpoint URL for SumiRealmHubDO.
 */
export function buildRealmWsUrl(seasonKey = 'default', opts = {}) {
  const cleanSeason = String(seasonKey || 'default').trim().slice(0, 64) || 'default';
  const cleanUserId = opts.userId ? String(opts.userId).trim() : null;
  const channels = normalizeChannelInput(opts.channels, cleanUserId);
  const wsOrigin = resolveWsOrigin(opts);

  const url = new URL(`${wsOrigin}/api/realm/ws`);
  url.searchParams.set('season_id', cleanSeason);
  url.searchParams.set('channel', channels.join(','));
  return url.toString();
}

function attachSocketListeners(socket, handlers) {
  if (typeof socket.addEventListener === 'function') {
    for (const [ev, fn] of Object.entries(handlers)) {
      socket.addEventListener(ev, fn);
    }
    return () => {
      if (typeof socket.removeEventListener === 'function') {
        for (const [ev, fn] of Object.entries(handlers)) {
          socket.removeEventListener(ev, fn);
        }
      }
    };
  }
  socket.onopen = handlers.open;
  socket.onmessage = handlers.message;
  socket.onerror = handlers.error;
  socket.onclose = handlers.close;
  return () => {
    socket.onopen = null;
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = null;
  };
}

/**
 * Connects to SumiRealmHubDO with keepalive ping/pong, safe JSON decoding,
 * channel subscription helpers, and bounded exponential backoff reconnection.
 */
export function connectRealmHubWs(seasonKey = 'default', onEvent = () => {}, opts = {}) {
  const WsCtor = opts.WebSocketImpl || (typeof globalThis !== 'undefined' ? globalThis.WebSocket : null);
  if (typeof WsCtor !== 'function') {
    throw new Error('WebSocket implementation is unavailable');
  }

  const setTimeoutFn = opts.setTimeoutImpl || globalThis.setTimeout.bind(globalThis);
  const clearTimeoutFn = opts.clearTimeoutImpl || globalThis.clearTimeout.bind(globalThis);
  const setIntervalFn = opts.setIntervalImpl || globalThis.setInterval.bind(globalThis);
  const clearIntervalFn = opts.clearIntervalImpl || globalThis.clearInterval.bind(globalThis);

  const cleanUserId = opts.userId ? String(opts.userId).trim() : null;
  const activeChannels = new Set(normalizeChannelInput(opts.channels, cleanUserId));
  const baseDelayMs = Math.max(100, Number(opts.baseDelayMs ?? 1000));
  const maxDelayMs = Math.max(baseDelayMs, Number(opts.maxDelayMs ?? 30_000));
  const pingIntervalMs = Number(opts.pingIntervalMs ?? 25_000);
  const maxReconnectAttempts = opts.maxReconnectAttempts ?? Infinity;

  let socket = null;
  let detachListeners = null;
  let pingTimer = null;
  let reconnectTimer = null;
  let reconnectAttempt = 0;
  let closedByClient = false;
  let status = 'connecting';
  let lastPongAt = null;
  let lastError = null;
  let currentUrl = buildRealmWsUrl(seasonKey, { ...opts, channels: [...activeChannels] });

  function emitStatus(nextStatus, meta = {}) {
    status = nextStatus;
    if (typeof opts.onStatusChange === 'function') {
      try {
        opts.onStatusChange(nextStatus, {
          ...meta,
          readyState: socket ? socket.readyState : 3,
          reconnectAttempt,
          channels: [...activeChannels],
        });
      } catch {
        // Ignore observer callback failures
      }
    }
  }

  function clearTimers() {
    if (pingTimer !== null) {
      clearIntervalFn(pingTimer);
      pingTimer = null;
    }
    if (reconnectTimer !== null) {
      clearTimeoutFn(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function sendJson(payload) {
    if (closedByClient || !socket || socket.readyState !== 1) return false;
    try {
      socket.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  function openSocket() {
    if (closedByClient) return;
    const handshakeChannels = new Set(activeChannels);
    currentUrl = buildRealmWsUrl(seasonKey, { ...opts, channels: [...handshakeChannels] });
    emitStatus(reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

    socket = new WsCtor(currentUrl);
    detachListeners = attachSocketListeners(socket, {
      open: () => {
        if (closedByClient) return;
        reconnectAttempt = 0;
        lastError = null;
        const pendingSubscribe = [...activeChannels].filter((ch) => !handshakeChannels.has(ch));
        if (pendingSubscribe.length > 0) {
          sendJson({ type: 'subscribe', channels: pendingSubscribe });
        }
        const pendingUnsubscribe = [...handshakeChannels].filter((ch) => !activeChannels.has(ch));
        if (pendingUnsubscribe.length > 0) {
          sendJson({ type: 'unsubscribe', channels: pendingUnsubscribe });
        }
        emitStatus('open');
        if (pingIntervalMs > 0) {
          if (pingTimer !== null) clearIntervalFn(pingTimer);
          pingTimer = setIntervalFn(() => {
            sendJson({ type: 'ping', ts: Date.now() });
          }, pingIntervalMs);
          if (typeof pingTimer?.unref === 'function') pingTimer.unref();
        }
      },
      message: (evt) => {
        if (closedByClient) return;
        const raw = typeof evt === 'string' ? evt : evt?.data;
        if (typeof raw !== 'string') return;
        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch {
          return;
        }
        if (!parsed || typeof parsed !== 'object') return;
        if (parsed.type === 'pong') {
          lastPongAt = Number(parsed.ts || Date.now());
          if (typeof opts.onPong === 'function') opts.onPong(parsed);
          return;
        }
        if (parsed.type === 'ping') {
          sendJson({ type: 'pong', ts: Date.now() });
          return;
        }
        try {
          onEvent(parsed);
        } catch {
          // Keep socket alive if consumer throws
        }
      },
      error: (err) => {
        lastError = err ? String(err.message || err.type || 'WS_ERROR') : 'WS_ERROR';
        if (typeof opts.onError === 'function') {
          try {
            opts.onError(err);
          } catch {
            // Ignore consumer error listener failures
          }
        }
      },
      close: (evt) => {
        if (pingTimer !== null) {
          clearIntervalFn(pingTimer);
          pingTimer = null;
        }
        if (detachListeners) {
          detachListeners();
          detachListeners = null;
        }
        if (closedByClient) {
          emitStatus('closed', { code: evt?.code ?? 1000 });
          return;
        }
        if (reconnectAttempt >= maxReconnectAttempts) {
          emitStatus('closed', { code: evt?.code ?? 1006, exhausted: true });
          return;
        }
        const delayMs = Math.min(maxDelayMs, baseDelayMs * (2 ** reconnectAttempt));
        reconnectAttempt += 1;
        emitStatus('reconnecting', { delayMs, attempt: reconnectAttempt });
        reconnectTimer = setTimeoutFn(() => {
          reconnectTimer = null;
          openSocket();
        }, delayMs);
        if (typeof reconnectTimer?.unref === 'function') reconnectTimer.unref();
      },
    });
  }

  openSocket();

  return {
    send(payload) {
      return sendJson(payload);
    },
    ping() {
      return sendJson({ type: 'ping', ts: Date.now() });
    },
    subscribe(channelOrList) {
      const additions = normalizeChannelInput(channelOrList, cleanUserId);
      for (const ch of additions) activeChannels.add(ch);
      sendJson({ type: 'subscribe', channels: additions });
      return { ok: true, channels: [...activeChannels] };
    },
    unsubscribe(channelOrList) {
      const removals = Array.isArray(channelOrList)
        ? channelOrList.map((c) => String(c || '').trim()).filter(Boolean)
        : String(channelOrList || '').split(',').map((c) => c.trim()).filter(Boolean);
      for (const ch of removals) activeChannels.delete(ch);
      if (activeChannels.size === 0) activeChannels.add('global');
      sendJson({ type: 'unsubscribe', channels: removals });
      return { ok: true, channels: [...activeChannels] };
    },
    close(code = 1000, reason = 'Client closed') {
      if (closedByClient) return;
      closedByClient = true;
      clearTimers();
      if (detachListeners) {
        detachListeners();
        detachListeners = null;
      }
      if (socket && socket.readyState !== 3 && typeof socket.close === 'function') {
        try {
          socket.close(code, reason);
        } catch {
          // Ignore close errors
        }
      }
      emitStatus('closed', { code });
    },
    getState() {
      return {
        status,
        readyState: socket ? socket.readyState : 3,
        seasonKey: String(seasonKey || 'default'),
        url: currentUrl,
        channels: [...activeChannels],
        reconnectAttempt,
        lastPongAt,
        lastError,
        closed: closedByClient,
      };
    },
  };
}
