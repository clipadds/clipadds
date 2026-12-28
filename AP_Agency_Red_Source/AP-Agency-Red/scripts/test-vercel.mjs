// Integration test for the Vercel/Node serverless adapter using PGlite (offline Postgres).
// Exercises header/URL conversion, cookies, verify-link mode, inquiry storage and owner-token bridging.
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { createPgliteBinding, migratePg } from './pg.mjs';
import { createNodeHandler } from '../worker/vercel.js';
import { PASSWORD, tokenFromLink } from './test-harness.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const pglite = new PGlite();
await migratePg(pglite, resolve(root, 'drizzle', 'pg'), { log: false });
const env = {
  DB: createPgliteBinding(pglite),
  CLIPADDS_ADMIN_EMAIL: 'owner@clipadds.local',
  CLIPADDS_SHOW_VERIFY_LINK: '1',
  CLIPADDS_DEV_EMAIL_LINKS: '0'
};
const adminToken = 'v'.repeat(48);
const handler = createNodeHandler({ getEnv: async () => env, adminToken, adminEmail: 'owner@clipadds.local' });

function request({ method = 'GET', path = '/api/state', headers = {}, body, stream = false } = {}) {
  const low = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const bytes = body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))];
  const req = Readable.from(bytes);
  req.method = method;
  req.url = path;
  req.headers = low;
  if (body !== undefined && !stream) req.body = typeof body === 'string' ? body : body;
  return req;
}

function response() {
  return {
    statusCode: 200, headers: {}, headersSent: false, chunks: [], finished: false,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    getHeader(name) { return this.headers[name.toLowerCase()]; },
    end(chunk) { if (chunk) this.chunks.push(Buffer.from(chunk)); this.headersSent = true; this.finished = true; }
  };
}

async function call(options) {
  const req = request(options);
  const res = response();
  await handler(req, res);
  const text = Buffer.concat(res.chunks).toString('utf8');
  let data = null;
  try { data = JSON.parse(text); } catch { /* non-JSON */ }
  const cookies = res.headers['set-cookie'];
  const setCookie = Array.isArray(cookies) ? cookies[0] : cookies;
  return { status: res.statusCode, data, text, headers: res.headers, setCookie, cookie: setCookie ? setCookie.split(';')[0] : '' };
}

const baseHeaders = { host: 'clipadds.vercel.app', 'x-forwarded-proto': 'https', origin: 'https://clipadds.vercel.app' };

let r = await call({ path: '/api/state', headers: baseHeaders });
assert.equal(r.status, 200);
assert.equal(r.data.authenticated, false);
assert.deepEqual(r.data.campaigns, []);

r = await call({
  method: 'POST', path: '/api/inquiry', headers: { ...baseHeaders, 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.10, 10.0.0.1' },
  body: { name: 'Vercel Tester', email: 'vercel-test@example.test', brand: 'Clipadds', type: 'Clipping', budget: 2500, message: 'Inquiry through the Vercel adapter' }
});
assert.equal(r.status, 200, r.text);
assert.deepEqual(r.data, { ok: true });
const stored = await pglite.query('SELECT name,email,budget FROM inquiries');
assert.equal(stored.rows.length, 1);
assert.equal(stored.rows[0].email, 'vercel-test@example.test');
assert.equal(Number(stored.rows[0].budget), 2500);

r = await call({
  method: 'POST', path: '/api/register', headers: { ...baseHeaders, 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.11' },
  body: { email: 'vercel-agency@example.test', name: 'Vercel Agency', role: 'agency', password: PASSWORD }
});
assert.equal(r.status, 200, r.text);
assert.equal(r.data.verificationRequired, true);
assert.match(r.setCookie, /HttpOnly/);
assert.match(r.setCookie, /Secure/);
assert.match(r.setCookie, /SameSite=Lax/);
const verifyToken = tokenFromLink(r.data.devVerifyLink);
const agencyCookie = r.cookie;

r = await call({ path: '/api/state', headers: { ...baseHeaders, cookie: agencyCookie } });
assert.equal(r.data.authenticated, true);
assert.equal(r.data.profile.emailVerified, false);

r = await call({
  method: 'POST', path: '/api/verify/confirm', headers: { ...baseHeaders, 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.11', cookie: agencyCookie },
  body: JSON.stringify({ token: verifyToken }), stream: true
});
assert.equal(r.status, 200, r.text);

r = await call({ path: '/api/state', headers: { ...baseHeaders, cookie: agencyCookie } });
assert.equal(r.data.profile.emailVerified, true);

r = await call({
  method: 'POST', path: '/api/password/forgot', headers: { ...baseHeaders, 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.12' },
  body: { email: 'vercel-agency@example.test' }
});
assert.equal(r.status, 200, r.text);
assert.equal('devResetLink' in r.data, false, 'hosted verify-link mode must never expose password reset links');

r = await call({ path: '/api/admin?section=overview', headers: { ...baseHeaders, 'oai-authenticated-user-email': 'owner@clipadds.local' } });
assert.equal(r.status, 401);
r = await call({ path: '/api/admin?section=overview', headers: { ...baseHeaders, 'x-clipadds-local-admin': 'x'.repeat(48) } });
assert.equal(r.status, 401);
r = await call({ path: '/api/admin?section=overview', headers: { ...baseHeaders, 'x-clipadds-local-admin': adminToken } });
assert.equal(r.status, 200, r.text);
assert.equal(r.data.stats.users, 1);
assert.equal(r.data.stats.inquiries, 1);

// Vercel Hobby creates one function per file under api/ and allows at most 12 per deployment.
const apiRoot = resolve(root, 'api');
const functionFiles = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = resolve(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (/\.(?:js|mjs|ts)$/.test(name) && !name.startsWith('_') && !name.startsWith('.')) functionFiles.push(full.slice(apiRoot.length + 1).replaceAll('\\', '/'));
  }
})(apiRoot);
assert.ok(functionFiles.length <= 12, `Vercel Hobby allows 12 functions per deployment, found ${functionFiles.length}: ${functionFiles.join(', ')}`);
const apiRoute = file => new RegExp('^' + file.replace(/\.(?:js|mjs|ts)$/, '').replace(/\/index$/, '').replace(/\[([^\]]+)\]/g, '([^/]+)') + '$');
for (const route of ['auth/google/start', 'auth/google/callback', 'auth/google/complete', 'auth/google/profile', 'auth/google/otp', 'auth/google/otp/verify', 'auth/google/otp/resend', 'admin/action', 'campaign/status', 'notifications/read', 'password/forgot', 'password/reset', 'verify/confirm', 'verify/resend']) {
  assert.ok(functionFiles.some(file => apiRoute(file).test(route)), `No Vercel function maps /api/${route}`);
}

console.log(`Vercel adapter tests passed (8 checks, ${functionFiles.length} serverless functions)`);
