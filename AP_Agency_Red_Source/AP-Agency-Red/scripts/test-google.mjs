// Installed Supabase SDK + real SQLite/Postgres; only provider/email HTTP is mocked.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import worker from '../worker/index.js';
import { makeEnv, makeClient, check, summarize, account, PASSWORD, q } from './test-harness.mjs';

const { env, db } = await makeEnv();
Object.assign(env, { SUPABASE_URL: 'https://oauth-test.supabase.co', SUPABASE_ANON_KEY: 'test-public-key', RESEND_API_KEY: 'test-email-key', CLIPADDS_EMAIL_FROM: 'Clipadds <auth@example.test>', CLIPADDS_TERMS_URL: 'https://www.clipadds.com/terms', CLIPADDS_PRIVACY_URL: 'https://www.clipadds.com/privacy' });
const origin = 'https://www.clipadds.com', c = makeClient(env, origin);
const codes = new Map(), tokens = new Map(), outbox = new Map();
const originalFetch = globalThis.fetch;
const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const hash = value => createHash('sha256').update(value).digest('hex');
let revoked = 0, providerUnavailable = false, emailUnavailable = false;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (url.origin === 'https://api.resend.com' && url.pathname === '/emails') {
    if (emailUnavailable) return response({ message: 'Email unavailable' }, 503);
    const body = JSON.parse(init.body);
    assert.equal(body.from, env.CLIPADDS_EMAIL_FROM);
    outbox.set(body.to[0], /code is (\d{6})/.exec(body.text)[1]);
    return response({ id: crypto.randomUUID() });
  }
  assert.equal(url.origin, env.SUPABASE_URL);
  if (providerUnavailable) return response({ message: 'Provider unavailable' }, 503);
  if (url.pathname === '/auth/v1/token') {
    const body = JSON.parse(init.body), issued = codes.get(body.auth_code);
    if (!issued || createHash('sha256').update(body.code_verifier).digest('base64url') !== issued.challenge) return response({ message: 'Invalid PKCE verifier' }, 400);
    codes.delete(body.auth_code);
    const access = 'access-' + crypto.randomUUID(); tokens.set(access, issued.user);
    return response({ access_token: access, refresh_token: 'server-only-refresh', token_type: 'bearer', expires_in: 3600, user: issued.user });
  }
  if (url.pathname === '/auth/v1/user') {
    const u = tokens.get((new Headers(init.headers).get('authorization') || '').replace('Bearer ', ''));
    return u ? response(u) : response({ message: 'Invalid access token' }, 401);
  }
  if (url.pathname === '/auth/v1/logout') { revoked++; return new Response(null, { status: 204 }); }
  throw Error('Unexpected Supabase request: ' + url.pathname);
};
const identity = email => ({
  id: 'supabase-' + email, aud: 'authenticated', role: 'authenticated', email,
  email_confirmed_at: new Date().toISOString(), created_at: new Date().toISOString(),
  app_metadata: { provider: 'google', providers: ['google'] }, user_metadata: {},
  identities: [{ provider: 'google', identity_data: { sub: 'google-' + email, email, email_verified: true, full_name: 'Google User', picture: 'https://example.com/avatar.png' } }]
});
async function start(payload = {}, sessionCookie = '') {
  const r = await c.post('auth/google/start', payload, sessionCookie);
  assert.match(r.setCookie, /HttpOnly; Secure; SameSite=Lax/);
  const url = new URL(r.data.url);
  assert.equal(url.searchParams.get('provider'), 'google');
  assert.equal(url.searchParams.get('code_challenge_method'), 's256');
  assert.ok(url.searchParams.get('redirect_to').startsWith(origin + '/api/auth/google/callback'));
  return { cookie: r.cookie, hash: hash(r.cookie.split('=')[1]), challenge: url.searchParams.get('code_challenge') };
}
async function callback(flow, u, sessionCookie = '') {
  const code = crypto.randomUUID(); codes.set(code, { challenge: flow.challenge, user: u });
  return worker.fetch(new Request(origin + '/api/auth/google/callback?code=' + code, { headers: { cookie: flow.cookie + (sessionCookie ? '; ' + sessionCookie : '') } }), env);
}
async function begin(email, payload = {}, sessionCookie = '') {
  const flow = await start(payload, sessionCookie), r = await callback(flow, identity(email), sessionCookie);
  assert.equal(r.headers.get('location'), origin + '/#google-otp');
  assert.equal(r.headers.getSetCookie().some(x => x.startsWith('clipadds_session=')), false);
  return flow;
}
const verify = (flow, email, sessionCookie = '', status = 200, code = outbox.get(email)) => c.post('auth/google/otp/verify', { code }, flow.cookie + (sessionCookie ? '; ' + sessionCookie : ''), status);
const completion = { name: 'New Google User', mobile: '+919876543210', role: 'creator', terms: true, privacy: true };
async function cooldown(flow) {
  await env.DB.prepare('UPDATE oauth_flows SET otp_sent=0 WHERE token_hash=?').bind(flow.hash).run();
  await env.DB.prepare('UPDATE limits SET expires=0 WHERE key=?').bind(hash('google-otp-send:' + flow.hash)).run();
}
try {
  await check('Google → real email adapter → OTP → creator onboarding; no account/session before OTP', async () => {
    const email = 'new-creator@example.test', flow = await begin(email);
    assert.match(outbox.get(email), /^\d{6}$/);
    assert.equal((await q(db, 'SELECT COUNT(*) AS n FROM users WHERE email=?', email)).n, 0);
    const status = await c.req('auth/google/otp', undefined, flow.cookie);
    assert.equal(status.data.email, email); assert.equal('devOtp' in status.data, false);
    assert.equal(JSON.stringify(status.data).includes(outbox.get(email)), false);
    assert.equal((await q(db, 'SELECT storage FROM oauth_flows WHERE token_hash=?', flow.hash)).storage, '{}');
    await c.post('auth/google/complete', completion, flow.cookie, 401);
    assert.equal((await c.req('auth/google/profile', undefined, flow.cookie)).status, 401);
    await c.post('payout', { amount: 1 }, flow.cookie, 401);
    const wrong = outbox.get(email) === '000000' ? '111111' : '000000';
    await verify(flow, email, '', 400, wrong);
    const verified = await verify(flow, email);
    assert.equal(verified.cookie, ''); assert.equal(verified.data.redirect, '#google-profile');
    const profile = await c.req('auth/google/profile', undefined, flow.cookie);
    assert.equal(profile.data.name, 'Google User'); assert.equal(profile.data.email, email);
    await c.post('auth/google/complete', { ...completion, mobile: '+123456789' }, flow.cookie, 400);
    await c.post('auth/google/complete', { ...completion, role: 'admin' }, flow.cookie, 400);
    await c.post('auth/google/complete', { ...completion, terms: false }, flow.cookie, 400);
    await c.post('auth/google/complete', { ...completion, privacy: false }, flow.cookie, 400);
    const created = await c.post('auth/google/complete', { ...completion, email: 'spoof@example.test' }, flow.cookie);
    assert.equal(created.data.redirect, '#app/overview');
    for (let i = 0; i < 2; i++) {
      const state = (await c.req('state', undefined, created.cookie)).data;
      assert.equal(state.authenticated, true); assert.equal(state.profile.email, email);
      assert.equal(state.profile.emailVerified, true); assert.equal(state.role, 'creator');
    }
    await c.post('admin/action', { action: 'user.suspend', id: 'x' }, created.cookie, 401);
    await c.post('logout', {}, created.cookie);
    assert.equal((await c.req('state', undefined, created.cookie)).data.authenticated, false);
    assert.ok((await q(db, 'SELECT * FROM google_profiles')).terms_accepted);
    await verify(flow, email, '', 400);
  });
  await check('agency onboarding and existing Google login both require OTP; sessions expire normally', async () => {
    const email = 'new-agency@example.test', flow = await begin(email);
    await verify(flow, email);
    const created = await c.post('auth/google/complete', { ...completion, role: 'agency' }, flow.cookie);
    assert.equal(created.data.redirect, '#app/manage');
    const next = await begin(email);
    assert.equal((await c.req('state', undefined, next.cookie)).data.authenticated, false);
    const login = await verify(next, email);
    assert.equal(login.data.redirect, '#app/manage'); assert.ok(login.cookie);
    assert.equal((await q(db, 'SELECT COUNT(*) AS n FROM users WHERE email=?', email)).n, 1);
    const adminUsers = (await c.req('admin?section=users&q=' + encodeURIComponent(email), undefined, '', { 'oai-authenticated-user-email': 'owner@example.com' })).data;
    assert.equal(adminUsers.items.length, 1);
    assert.equal(adminUsers.items[0].mobile, '+919876543210');
    assert.equal(adminUsers.items[0].signInMethod, 'Google');
    assert.match(String(adminUsers.items[0].lastLogin), /^\d{4}-\d{2}-\d{2}T/);
    await env.DB.prepare('UPDATE sessions SET expires=0 WHERE token_hash=?').bind(hash(login.cookie.split('=')[1])).run();
    assert.equal((await c.req('state', undefined, login.cookie)).data.authenticated, false);
  });
  await check('existing email linking still requires password + original session + matching Google + OTP', async () => {
    const email = 'password-user@example.test', existing = await account(c, { email, role: 'agency' });
    const collision = await begin(email);
    await verify(collision, email, '', 409);
    await c.post('auth/google/start', { link: true, password: PASSWORD }, '', 401);
    await c.post('auth/google/start', { link: true, password: 'wrong' }, existing.cookie, 401);
    const wrong = await begin('different@example.test', { link: true, password: PASSWORD }, existing.cookie);
    await verify(wrong, 'different@example.test', existing.cookie, 409);
    const link = await begin(email, { link: true, password: PASSWORD }, existing.cookie);
    const linked = await verify(link, email, existing.cookie);
    assert.equal(linked.data.redirect, '#app/manage'); assert.ok(linked.cookie);
    assert.equal((await q(db, 'SELECT COUNT(*) AS n FROM users WHERE email=?', email)).n, 1);
    assert.ok((await c.post('login', { email, password: PASSWORD })).cookie);
    const linkedAdmin = (await c.req('admin?section=users&q=' + encodeURIComponent(email), undefined, '', { 'oai-authenticated-user-email': 'owner@example.com' })).data;
    assert.equal(linkedAdmin.items[0].signInMethod, 'Google + Password');
    assert.equal(linkedAdmin.items[0].mobile, '');
  });
  await check('OTP attempt cap is atomic, expired codes fail, resend cooldown/invalidation and email limits hold', async () => {
    const email = 'limited@example.test', flow = await begin(email);
    const code = outbox.get(email), wrong = code === '000000' ? '111111' : '000000';
    const results = await Promise.all(Array.from({ length: 8 }, () => c.req('auth/google/otp/verify', { code: wrong }, flow.cookie)));
    assert.ok(results.every(x => x.status === 400));
    assert.equal((await q(db, 'SELECT otp_attempts FROM oauth_flows WHERE token_hash=?', flow.hash)).otp_attempts, 5);
    await verify(flow, email, '', 400);
    await c.post('auth/google/otp/resend', {}, flow.cookie, 429);
    await cooldown(flow); await c.post('auth/google/otp/resend', {}, flow.cookie);
    const newCode = outbox.get(email);
    if (newCode !== code) await verify(flow, email, '', 400, code);
    await env.DB.prepare('UPDATE oauth_flows SET otp_expires=0 WHERE token_hash=?').bind(flow.hash).run();
    await verify(flow, email, '', 400);
    for (let i = 0; i < 3; i++) { await cooldown(flow); await c.post('auth/google/otp/resend', {}, flow.cookie); }
    await cooldown(flow); await c.post('auth/google/otp/resend', {}, flow.cookie, 429);
  });
  await check('parallel OTP verification and duplicate profile completion each succeed only once', async () => {
    const email = 'race@example.test', flow = await begin(email), code = outbox.get(email);
    const attempts = await Promise.all([c.req('auth/google/otp/verify', { code }, flow.cookie), c.req('auth/google/otp/verify', { code }, flow.cookie)]);
    assert.equal(attempts.filter(x => x.status === 200).length, 1);
    const completions = await Promise.all([c.req('auth/google/complete', completion, flow.cookie), c.req('auth/google/complete', completion, flow.cookie)]);
    assert.equal(completions.filter(x => x.status === 200).length, 1);
    assert.equal((await q(db, 'SELECT COUNT(*) AS n FROM users WHERE email=?', email)).n, 1);
  });
  await check('PKCE/callback cancellation, missing binding, swapped code, replay and unverified identities fail closed', async () => {
    const f = await start();
    const cancelled = await worker.fetch(new Request(origin + '/api/auth/google/callback?error=access_denied', { headers: { cookie: f.cookie } }), env);
    assert.equal(cancelled.headers.get('location'), origin + '/#google-cancelled');
    const missing = await callback({ ...await start(), cookie: '' }, identity('missing@example.test'));
    assert.equal(missing.headers.get('location'), origin + '/#google-error');
    const a = await start(), b = await start();
    assert.equal((await callback({ cookie: a.cookie, challenge: b.challenge }, identity('swap@example.test'))).headers.get('location'), origin + '/#google-error');
    const used = await begin('replay@example.test');
    assert.equal((await callback(used, identity('replay@example.test'))).headers.get('location'), origin + '/#google-expired');
    const invalid = identity('unverified@example.test'); invalid.identities[0].identity_data.email_verified = false;
    assert.equal((await callback(await start(), invalid)).headers.get('location'), origin + '/#google-error');
  });
  await check('suspension, expired flows, logout cancellation, CSRF and host checks remain enforced', async () => {
    await c.post('auth/google/start', {}, '', 403, { origin: 'https://evil.example' });
    await makeClient(env, 'https://preview.vercel.app').post('auth/google/start', {}, '', 400);
    const flow = await begin('suspended@example.test'); await verify(flow, 'suspended@example.test');
    await c.post('auth/google/complete', completion, flow.cookie);
    const next = await begin('suspended@example.test');
    await env.DB.prepare("UPDATE users SET status='Suspended' WHERE email=?").bind('suspended@example.test').run();
    await verify(next, 'suspended@example.test', '', 403);
    const expired = await begin('expire@example.test');
    await env.DB.prepare('UPDATE oauth_flows SET expires=0 WHERE token_hash=?').bind(expired.hash).run();
    await verify(expired, 'expire@example.test', '', 400);
    const abandoned = await begin('abandoned@example.test'); await c.post('logout', {}, abandoned.cookie);
    await verify(abandoned, 'abandoned@example.test', '', 400);
  });
  await check('provider/email configuration and delivery failures cannot bypass OTP; no local dev code exposure', async () => {
    const key = env.SUPABASE_ANON_KEY; env.SUPABASE_ANON_KEY = '';
    await c.post('auth/google/start', {}, '', 503); env.SUPABASE_ANON_KEY = key;
    const emailKey = env.RESEND_API_KEY; env.RESEND_API_KEY = '';
    await c.post('auth/google/start', {}, '', 503); env.RESEND_API_KEY = emailKey;
    const flow = await start(); providerUnavailable = true;
    assert.equal((await callback(flow, identity('provider-down@example.test'))).headers.get('location'), origin + '/#google-error');
    providerUnavailable = false;
    emailUnavailable = true; const failedMail = await begin('mail-down@example.test');
    emailUnavailable = false;
    const status = (await c.req('auth/google/otp', undefined, failedMail.cookie)).data;
    assert.match(status.error, /could not send/); assert.equal('devOtp' in status, false);
    await verify(failedMail, 'mail-down@example.test', '', 400, '123456');
    await cooldown(failedMail); await c.post('auth/google/otp/resend', {}, failedMail.cookie);
    await verify(failedMail, 'mail-down@example.test');
    assert.ok(revoked > 0);
  });
  await check('explicit local adapter origin supports localhost without changing production callback', async () => {
    env.CLIPADDS_LOCAL_OAUTH_ORIGIN = 'http://localhost:3123';
    const local = makeClient(env, 'http://localhost:3123');
    const result = await local.post('auth/google/start', {});
    assert.ok(new URL(result.data.url).searchParams.get('redirect_to').startsWith('http://localhost:3123/api/auth/google/callback'));
    delete env.CLIPADDS_LOCAL_OAUTH_ORIGIN;
    await start();
  });
  await check('missing configuration does not consume login attempts; configured sign-in remains rate-limited', async () => {
    const headers = { 'CF-Connecting-IP': 'setup-retry-test' };
    const key = env.SUPABASE_ANON_KEY;
    env.SUPABASE_ANON_KEY = '';
    for (let i = 0; i < 12; i++) await c.post('auth/google/start', {}, '', 503, headers);
    assert.ok((await q(db, 'SELECT count FROM limits WHERE key=?', hash('google-start:setup-retry-test'))) == null);
    env.SUPABASE_ANON_KEY = key;
    for (let i = 0; i < 10; i++) await c.post('auth/google/start', {}, '', 200, headers);
    await c.post('auth/google/start', {}, '', 429, headers);
  });
} finally { globalThis.fetch = originalFetch; }
summarize('Google + email OTP integration (mock provider HTTP)');
process.exit(process.exitCode || 0);
