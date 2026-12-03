/**
 * scripts/postgrest_proxy.mjs
 * Lightweight Supabase-compatible /rest/v1/* reverse proxy on Legacy (port 5435)
 * forwarding with keep-alive to PostgREST (127.0.0.1:5436) while enforcing
 * constant-time apikey / Bearer auth against SUPABASE_KEY.
 */
import crypto from 'node:crypto';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import 'dotenv/config';

const PROXY_HOST = process.env.POSTGREST_PROXY_HOST || '0.0.0.0';
const PROXY_PORT = Number(process.env.POSTGREST_PROXY_PORT || 5435);
const UPSTREAM_HOST = process.env.POSTGREST_UPSTREAM_HOST || '127.0.0.1';
const UPSTREAM_PORT = Number(process.env.POSTGREST_UPSTREAM_PORT || 5436);

const keepAliveAgent = new http.Agent({
  keepAlive: true,
  keepAliveMsecs: 30_000,
  maxSockets: 64,
});

export function extractSupabaseBearerOrApiKey(headers = {}) {
  const apiKey = String(headers['apikey'] || '').trim();
  const auth = String(headers['authorization'] || '').trim();
  const bearer = /^Bearer\s+(.+)$/i.test(auth) ? auth.replace(/^Bearer\s+/i, '').trim() : '';
  return { apiKey, bearer };
}

export function isAuthorizedPostgrestRequest(headers = {}, expectedKey = process.env.SUPABASE_KEY || '') {
  const cleanExpected = String(expectedKey || '').trim();
  if (!cleanExpected) return false;
  const expectedBuf = Buffer.from(cleanExpected, 'utf8');
  const { apiKey, bearer } = extractSupabaseBearerOrApiKey(headers);
  const candidates = [apiKey, bearer].filter(Boolean);
  if (candidates.length === 0) return false;
  return candidates.some((cand) => {
    const buf = Buffer.from(cand, 'utf8');
    return buf.length === expectedBuf.length && crypto.timingSafeEqual(buf, expectedBuf);
  });
}

export function rewriteSupabaseRestPath(urlPath = '/') {
  if (urlPath === '/rest/v1' || urlPath === '/rest/v1/') return '/';
  if (urlPath.startsWith('/rest/v1/')) return urlPath.slice('/rest/v1'.length);
  if (urlPath.startsWith('/rest/v1?')) return `/${urlPath.slice('/rest/v1'.length)}`;
  return urlPath;
}

export function createPostgrestProxyServer({
  expectedKey = process.env.SUPABASE_KEY || '',
  upstreamHost = UPSTREAM_HOST,
  upstreamPort = UPSTREAM_PORT,
} = {}) {
  return http.createServer((req, res) => {
    const reqUrl = String(req.url || '/');
    if (req.method === 'GET' && (reqUrl === '/health' || reqUrl === '/_health')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: 'sumi-local-postgrest', uptime: process.uptime() }));
      return;
    }

    if (!isAuthorizedPostgrestRequest(req.headers, expectedKey)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Invalid or missing Supabase apikey / Bearer token' }));
      return;
    }

    const upstreamPath = rewriteSupabaseRestPath(reqUrl);
    const headers = { ...req.headers, host: `${upstreamHost}:${upstreamPort}` };
    // Strip cloud Supabase JWT headers so PostgREST uses db-anon-role = service_role cleanly behind our verified proxy
    delete headers['authorization'];
    delete headers['apikey'];

    const proxyReq = http.request(
      {
        hostname: upstreamHost,
        port: upstreamPort,
        path: upstreamPath,
        method: req.method,
        headers,
        agent: keepAliveAgent,
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );

    proxyReq.on('error', (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: `PostgREST upstream unavailable: ${err.message}` }));
      }
    });

    req.pipe(proxyReq);
  });
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const key = String(process.env.SUPABASE_KEY || '').trim();
  if (!key) {
    console.error('[PostgREST Proxy] FATAL: SUPABASE_KEY is required in .env (fail-closed).');
    process.exit(1);
  }
  const server = createPostgrestProxyServer({ expectedKey: key });
  server.listen(PROXY_PORT, PROXY_HOST, () => {
    console.log(`[PostgREST Proxy] Listening on http://${PROXY_HOST}:${PROXY_PORT} -> http://${UPSTREAM_HOST}:${UPSTREAM_PORT}`);
  });
}
