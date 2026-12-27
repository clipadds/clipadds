// Node/Vercel adapter for the Cloudflare-style Worker API in worker/index.js.
// Converts a Node IncomingMessage into a Web Request, invokes the shared worker,
// and writes the Web Response back to the Node response. Also bridges the
// hosted owner token header when CLIPADDS_ADMIN_TOKEN is configured.
import { timingSafeEqual } from 'node:crypto';
import worker from './index.js';

export const ADMIN_TOKEN_HEADERS = ['x-clipadds-local-admin', 'x-ap-local-admin', 'x-clipadds-admin-token'];

function validToken(value, expected) {
  const a = Buffer.from(typeof value === 'string' ? value : '');
  const b = Buffer.from(expected || '');
  return b.length >= 24 && a.length === b.length && timingSafeEqual(a, b);
}

function requestUrl(req) {
  const header = name => {
    const value = req.headers[name];
    return Array.isArray(value) ? value[0] : value;
  };
  const host = String(header('x-forwarded-host') || header('host') || 'localhost').split(',')[0].trim();
  const proto = String(header('x-forwarded-proto') || '').split(',')[0].trim() || (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');
  return new URL(req.url || '/', proto + '://' + host);
}

async function readRequestBody(req) {
  // Vercel's Node runtime may parse JSON bodies before the function runs.
  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) return req.body.length ? req.body : undefined;
    if (req.body instanceof Uint8Array) return req.body.length ? Buffer.from(req.body) : undefined;
    if (typeof req.body === 'string') return req.body || undefined;
    return JSON.stringify(req.body);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > 25000) {
      const error = new Error('Request too large.');
      error.status = 413;
      throw error;
    }
    chunks.push(buf);
  }
  const body = Buffer.concat(chunks);
  return body.length ? body : undefined;
}

function buildHeaders(req, adminToken, adminEmail) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers || {})) {
    if (value == null) continue;
    const lower = key.toLowerCase();
    if (lower.startsWith('oai-authenticated-') || ADMIN_TOKEN_HEADERS.includes(lower)) continue;
    headers.set(lower, Array.isArray(value) ? value.join(', ') : String(value));
  }
  if (adminToken && ADMIN_TOKEN_HEADERS.some(name => validToken(req.headers?.[name], adminToken))) {
    headers.set('oai-authenticated-user-email', adminEmail || 'owner@clipadds.local');
  }
  return headers;
}

async function sendResponse(res, response) {
  res.statusCode = response.status;
  for (const [key, value] of response.headers) {
    if (key.toLowerCase() === 'set-cookie') continue;
    res.setHeader(key, value);
  }
  const cookies = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : (response.headers.get('set-cookie') ? [response.headers.get('set-cookie')] : []);
  if (cookies.length) res.setHeader('set-cookie', cookies);
  const body = Buffer.from(await response.arrayBuffer());
  res.end(body);
}

export function createNodeHandler({ getEnv, adminToken = '', adminEmail = '', fetchHandler = worker.fetch } = {}) {
  return async function handler(req, res) {
    try {
      const method = req.method || 'GET';
      const url = requestUrl(req);
      const headers = buildHeaders(req, adminToken, adminEmail);
      const body = ['GET', 'HEAD'].includes(method) ? undefined : await readRequestBody(req);
      const request = new Request(url, { method, headers, ...(body === undefined ? {} : { body }) });
      const env = await getEnv(request);
      const response = await fetchHandler(request, env);
      await sendResponse(res, response);
    } catch (error) {
      console.error('Clipadds serverless error:', error.message);
      if (res.headersSent) { try { res.end(); } catch { /* ignore */ } return; }
      const status = error.status || 500;
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ error: error.status ? error.message : 'Something went wrong. Please try again.', debug: String(error.message).slice(0, 400) }));
    }
  };
}
