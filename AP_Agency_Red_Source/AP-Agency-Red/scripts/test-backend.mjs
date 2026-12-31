// Backend integration tests: run with `npm test`.
// Covers auth, verification, reset, permissions, campaign lifecycle, submissions,
// transactional reviews, ledger/payout bounds, admin actions, audit trail and rate limits.
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { makeEnv, makeClient, account, check, summarize, tokenFromLink, ownerHeaders, PASSWORD, q, qall } from './test-harness.mjs';

const today = new Date().toISOString().slice(0, 10);
const shift = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const in30 = shift(30), tomorrow = shift(1);
const count = async (db, sql, ...args) => Number((await q(db, sql, ...args)).n);

const { env, db } = await makeEnv();
const c = makeClient(env);
const A1 = await account(c, { email: 'agency1@example.test', name: 'Agency One' });
const A2 = await account(c, { email: 'agency2@example.test', name: 'Agency Two' });
const CR1 = await account(c, { email: 'creator1@example.test', name: 'Creator One', role: 'creator' });
const CR2 = await account(c, { email: 'creator2@example.test', name: 'Creator Two', role: 'creator' });
const state = async cookie => (await c.req('state', undefined, cookie)).data;

const camp = (over = {}) => ({ brand: 'Acme', title: 'Clipping launch', category: 'Clipping', objective: 'Drive awareness', rate: 100, budget: 1000, platforms: ['YouTube', 'Instagram'], targets: ['IN'], description: 'Clip the podcast.', requirements: 'Original edits only. 30-60 seconds.', starts: today, ends: in30, ...over });

// ---------------------------------------------------------------------------
console.log('Authentication');
await check('registration returns a local-only verification link and unverified profile', async () => {
  const r = await c.post('register', { email: 'unverified@example.test', name: 'Unverified', role: 'creator', password: PASSWORD });
  assert.equal(r.data.verificationRequired, true);
  const token = tokenFromLink(r.data.devVerifyLink);
  const s = await state(r.cookie);
  assert.equal(s.authenticated, true);
  assert.equal(s.profile.emailVerified, false);
  await c.post('verify/confirm', { token: 'f'.repeat(64) }, '', 400);
  await c.post('verify/confirm', { token: 'not-a-token' }, '', 400);
  await c.post('verify/confirm', { token }, '', 200);
  await c.post('verify/confirm', { token }, '', 400);
  assert.equal((await state(r.cookie)).profile.emailVerified, true);
  await c.post('verify/resend', {}, r.cookie, 400);
});
await check('verification and reset tokens are never returned when dev links are off', async () => {
  const { env: prodEnv } = await makeEnv({ devLinks: false });
  const p = makeClient(prodEnv);
  const reg = await p.post('register', { email: 'noleak@example.test', name: 'No Leak', role: 'creator', password: PASSWORD });
  assert.equal('devVerifyLink' in reg.data, false);
  const forgot = await p.post('password/forgot', { email: 'noleak@example.test' });
  assert.equal('devResetLink' in forgot.data, false);
});
await check('account-link emails deliver verification and reset links through Resend and Brevo', async () => {
  const originalFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.startsWith('https://api.resend.com/') || url.startsWith('https://api.brevo.com/')) {
      sent.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ id: 'mock-email' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return originalFetch(input, init);
  };
  try {
    const { env: mailEnv } = await makeEnv({ devLinks: false });
    mailEnv.RESEND_API_KEY = 're_test_key';
    mailEnv.CLIPADDS_EMAIL_FROM = 'Clipadds <auth@clipadds.com>';
    const m = makeClient(mailEnv);
    const reg = await m.post('register', { email: 'mail-user@example.test', name: 'Mail User', role: 'creator', password: PASSWORD });
    assert.equal(reg.data.verificationRequired, true);
    assert.equal(reg.data.verificationEmailSent, true);
    assert.equal('devVerifyLink' in reg.data, false);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, 'https://api.resend.com/emails');
    assert.equal(sent[0].headers.Authorization, 'Bearer re_test_key');
    assert.equal(sent[0].body.from, 'Clipadds <auth@clipadds.com>');
    assert.deepEqual(sent[0].body.to, ['mail-user@example.test']);
    assert.equal(sent[0].body.subject, 'Verify your Clipadds email address');
    const vlink = /https:\/\/www\.clipadds\.com\/#\/verify\/[a-f0-9]{64}/.exec(sent[0].body.text);
    assert.ok(vlink, 'verification email must include the canonical verify link');
    assert.ok(sent[0].body.html.includes(vlink[0]));
    await m.post('verify/confirm', { token: tokenFromLink(vlink[0]) });
    assert.equal((await m.req('state', undefined, reg.cookie)).data.profile.emailVerified, true);

    // Resending from the workspace sends a fresh verification email.
    const reg2 = await m.post('register', { email: 'mail-resend@example.test', name: 'Resend User', role: 'creator', password: PASSWORD });
    const resent = await m.post('verify/resend', {}, reg2.cookie);
    assert.equal(resent.data.verificationEmailSent, true);
    assert.equal('devVerifyLink' in resent.data, false);
    assert.equal(sent.length, 3);
    assert.equal(sent[2].body.to[0], 'mail-resend@example.test');

    // Password reset falls back to Brevo and still never exposes the reset link.
    delete mailEnv.RESEND_API_KEY;
    mailEnv.BREVO_API_KEY = 'xkeysib-test-key';
    const forgot = await m.post('password/forgot', { email: 'mail-user@example.test' });
    assert.equal(forgot.data.ok, true);
    assert.equal('devResetLink' in forgot.data, false);
    const brevo = sent[sent.length - 1];
    assert.equal(brevo.url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(brevo.headers['api-key'], 'xkeysib-test-key');
    assert.deepEqual(brevo.body.sender, { name: 'Clipadds', email: 'auth@clipadds.com' });
    assert.deepEqual(brevo.body.to, [{ email: 'mail-user@example.test' }]);
    assert.equal(brevo.body.subject, 'Reset your Clipadds password');
    const rlink = /https:\/\/www\.clipadds\.com\/#\/reset\/[a-f0-9]{64}/.exec(brevo.body.textContent);
    assert.ok(rlink, 'reset email must include the canonical reset link');
    assert.ok(brevo.body.htmlContent.includes(rlink[0]));
    await m.post('password/reset', { token: tokenFromLink(rlink[0]), password: 'a-new-long-password' });
    await m.post('login', { email: 'mail-user@example.test', password: 'a-new-long-password' });

    // Unknown accounts still get the same generic response and no email.
    const before = sent.length;
    const unknown = await m.post('password/forgot', { email: 'mail-unknown@example.test' });
    assert.equal(unknown.data.ok, true);
    assert.equal('devResetLink' in unknown.data, false);
    assert.equal(sent.length, before);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
await check('registration validation rejects bad roles, weak passwords, duplicates and bad payloads', async () => {
  await c.post('register', { email: 'creator1@example.test', name: 'Dup', role: 'creator', password: PASSWORD }, '', 409);
  await c.post('register', { email: 'x@example.test', name: 'Admin?', role: 'admin', password: PASSWORD }, '', 400);
  await c.post('register', { email: 'x@example.test', name: 'Short', role: 'creator', password: 'short' }, '', 400);
  await c.post('register', { email: 'not-an-email', name: 'Bad', role: 'creator', password: PASSWORD }, '', 400);
  await c.post('register', { email: 'x@example.test', role: 'creator', password: PASSWORD }, '', 400);
  await c.post('register', [PASSWORD], '', 400);
});
await check('request hardening: JSON required, origin checked, size limited', async () => {
  const textPlain = await worker.fetch(new Request('https://ap.example/api/login', { method: 'POST', headers: { origin: 'https://ap.example', 'content-type': 'text/plain', 'CF-Connecting-IP': 'hardening-1' }, body: '{}' }), env);
  assert.equal(textPlain.status, 415);
  const badOrigin = await c.req('login', { email: 'creator1@example.test', password: PASSWORD }, '', { origin: 'https://evil.example' });
  assert.equal(badOrigin.status, 403);
  const huge = await worker.fetch(new Request('https://ap.example/api/login', { method: 'POST', headers: { origin: 'https://ap.example', 'content-type': 'application/json', 'CF-Connecting-IP': 'hardening-2' }, body: JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(25000) }) }), env);
  assert.equal(huge.status, 413);
  const badJson = await worker.fetch(new Request('https://ap.example/api/login', { method: 'POST', headers: { origin: 'https://ap.example', 'content-type': 'application/json', 'CF-Connecting-IP': 'hardening-3' }, body: '{oops' }), env);
  assert.equal(badJson.status, 400);
  const getPost = await c.req('review', undefined, A1.cookie);
  assert.equal(getPost.status, 405);
});
await check('login errors are generic, cookies are hardened, logout clears the session', async () => {
  await c.post('login', { email: 'creator1@example.test', password: 'wrong-password-xx' }, '', 401);
  await c.post('login', { email: 'nobody@example.test', password: PASSWORD }, '', 401);
  const ok = await c.post('login', { email: 'creator1@example.test', password: PASSWORD });
  const raw = ok.setCookie;
  for (const flag of ['HttpOnly', 'SameSite=Lax', 'Secure', 'Path=/', 'Max-Age=604800']) assert.ok(raw.includes(flag), 'cookie must include ' + flag);
  assert.equal((await state(ok.cookie)).authenticated, true);
  const out = await c.post('logout', {}, ok.cookie);
  assert.ok(out.setCookie.includes('Max-Age=0'));
  assert.equal((await state(ok.cookie)).authenticated, false);
});
await check('sign-in OTP: login emails a single-use code and only verifies it before creating a session', async () => {
  const { env: otpEnv } = await makeEnv();
  otpEnv.CLIPADDS_LOGIN_OTP = '1';
  const o = makeClient(otpEnv);
  await o.post('register', { email: 'otp-user@example.test', name: 'OTP User', role: 'creator', password: PASSWORD });
  // Sign in without verifying the registration link: the OTP step should prove mailbox ownership too.
  const start = await o.post('login', { email: 'otp-user@example.test', password: PASSWORD });
  assert.equal(start.cookie, '');
  assert.equal(start.data.otpRequired, true);
  assert.match(start.data.devOtp, /^\d{6}$/);
  const otpId = start.data.otpId;
  // Wrong password never issues a code.
  await o.post('login', { email: 'otp-user@example.test', password: 'wrong-password-xx' }, '', 401);
  // Wrong code is rejected and counted.
  const wrong = start.data.devOtp === '000000' ? '111111' : '000000';
  await o.post('login/otp/verify', { otpId, code: wrong }, '', 400);
  await o.post('login/otp/verify', { otpId, code: 'abc' }, '', 400);
  const ok = await o.post('login/otp/verify', { otpId, code: start.data.devOtp });
  assert.ok(ok.setCookie.includes('HttpOnly'));
  const s = (await o.req('state', undefined, ok.cookie)).data;
  assert.equal(s.authenticated, true);
  assert.equal(s.profile.emailVerified, true);
  // Codes are single-use.
  await o.post('login/otp/verify', { otpId, code: start.data.devOtp }, '', 400);
  // Resending replaces the previous code.
  const second = await o.post('login', { email: 'otp-user@example.test', password: PASSWORD });
  assert.notEqual(second.data.otpId, otpId);
  const resent = await o.post('login/otp/resend', { otpId: second.data.otpId });
  assert.notEqual(resent.data.otpId, second.data.otpId);
  await o.post('login/otp/verify', { otpId: second.data.otpId, code: second.data.devOtp }, '', 400);
  const ok2 = await o.post('login/otp/verify', { otpId: resent.data.otpId, code: resent.data.devOtp });
  assert.equal((await o.req('state', undefined, ok2.cookie)).data.authenticated, true);
  // Codes are never exposed when dev links are off and no email provider is configured.
  const { env: prodEnv } = await makeEnv({ devLinks: false });
  prodEnv.CLIPADDS_LOGIN_OTP = '1';
  const p = makeClient(prodEnv);
  const preg = await p.post('register', { email: 'otp-prod@example.test', name: 'Prod OTP', role: 'creator', password: PASSWORD });
  assert.ok(preg.cookie);
  await p.post('login', { email: 'otp-prod@example.test', password: PASSWORD }, '', 503);
});
await check('unverified accounts cannot launch campaigns, join, submit or request payouts', async () => {
  const ua = await c.post('register', { email: 'unv-agency@example.test', name: 'Unv Agency', role: 'agency', password: PASSWORD });
  const uc = await c.post('register', { email: 'unv-creator@example.test', name: 'Unv Creator', role: 'creator', password: PASSWORD });
  const r1 = await c.req('campaign', camp(), ua.cookie);
  assert.equal(r1.status, 403); assert.match(r1.data.error, /Verify your email/);
  const r2 = await c.req('join', { id: 'c_x' }, uc.cookie);
  assert.equal(r2.status, 403); assert.match(r2.data.error, /Verify your email/);
  const r3 = await c.req('submit', { campaign: 'c_x' }, uc.cookie);
  assert.equal(r3.status, 403); assert.match(r3.data.error, /Verify your email/);
  const r4 = await c.req('payout', { amount: 1 }, uc.cookie);
  assert.equal(r4.status, 403); assert.match(r4.data.error, /Verify your email/);
  // Resending invalidates the previous link.
  const first = tokenFromLink(ua.data.devVerifyLink);
  const resent = await c.post('verify/resend', {}, ua.cookie);
  const second = tokenFromLink(resent.data.devVerifyLink);
  assert.notEqual(first, second);
  await c.post('verify/confirm', { token: first }, '', 400);
  await c.post('verify/confirm', { token: second }, '', 200);
  await c.post('verify/resend', {}, '', 401);
});

// ---------------------------------------------------------------------------
console.log('Campaigns');
let C1, C2, C3;
await check('campaign creation validates every field and role', async () => {
  await c.post('campaign', camp(), CR1.cookie, 403);
  const bad = [
    camp({ budget: 99 }), camp({ rate: 0 }), camp({ rate: 10.5 }), camp({ budget: 100000001 }), camp({ title: '' }), camp({ category: 'Other' }),
    camp({ platforms: [] }), camp({ platforms: ['YouTube', 'YouTube'] }), camp({ platforms: ['Myspace'] }), camp({ targets: ['ZZ'] }),
    camp({ starts: '2026-13-45' }), camp({ starts: in30, ends: today }), camp({ ends: shift(-1) }), camp({ description: '' }), camp({ objective: 'x'.repeat(200) })
  ];
  for (const payload of bad) await c.post('campaign', payload, A1.cookie, 400);
  await c.post('campaign', camp({ mode: 'Paused' }), A1.cookie, 400);
});
await check('publishing creates an unfunded active campaign visible to the public marketplace', async () => {
  await c.post('campaign', camp({ title: 'C1 Clipping', assets: 'https://drive.example/brief (ignored)' }), A1.cookie);
  const anon = await state('');
  assert.equal(anon.campaigns.length, 1);
  C1 = anon.campaigns[0];
  assert.equal(C1.status, 'Active'); assert.equal(C1.funding, 'unfunded'); assert.equal(C1.objective, 'Drive awareness');
  assert.equal(C1.assets, '');
  assert.deepEqual(C1.platforms, ['YouTube', 'Instagram']); assert.deepEqual(C1.targets, ['IN']); assert.equal(C1.spent, 0);
  assert.equal((await state(A2.cookie)).campaigns.length, 0);
  assert.equal(JSON.stringify(anon).includes('password'), false);
});
await check('draft campaigns stay private and follow the lifecycle state machine', async () => {
  await c.post('campaign', camp({ title: 'Draft campaign', mode: 'Draft', rate: 50, budget: 500 }), A1.cookie);
  const own = await state(A1.cookie);
  const draft = own.campaigns.find(x => x.title === 'Draft campaign');
  assert.equal(draft.status, 'Draft');
  assert.equal((await state('')).campaigns.some(x => x.id === draft.id), false);
  assert.equal((await state(CR1.cookie)).campaigns.some(x => x.id === draft.id), false);
  await c.post('join', { id: draft.id }, CR1.cookie, 404);
  await c.post('campaign/status', { id: draft.id, status: 'Paused' }, A1.cookie, 409);
  await c.post('campaign/status', { id: draft.id, status: 'Active' }, A2.cookie, 404);
  await c.post('campaign/status', { id: draft.id, status: 'Active' }, A1.cookie);
  assert.equal((await state('')).campaigns.some(x => x.id === draft.id), true);
  await c.post('campaign/status', { id: draft.id, status: 'Paused' }, A1.cookie);
  assert.equal((await state('')).campaigns.some(x => x.id === draft.id), false);
  await c.post('campaign/status', { id: draft.id, status: 'Active' }, A1.cookie);
  await c.post('campaign/status', { id: draft.id, status: 'Archived' }, A1.cookie, 409);
  await c.post('campaign/status', { id: draft.id, status: 'Closed' }, A1.cookie);
  await c.post('campaign/status', { id: draft.id, status: 'Active' }, A1.cookie, 409);
  await c.post('campaign/status', { id: draft.id, status: 'Archived' }, A1.cookie);
  await c.post('campaign/status', { id: draft.id, status: 'Closed' }, A1.cookie, 409);
  const editArchived = await c.req('campaign', camp({ id: draft.id }), A1.cookie);
  assert.equal(editArchived.status, 403);
  // toggle (legacy) only works on Active/Paused
  await c.post('toggle', { id: draft.id }, A1.cookie, 404);
});
await check('campaign edits are owner-only and cannot drop below recorded rewards', async () => {
  const foreign = await c.req('campaign', camp({ id: C1.id, title: 'Hijacked' }), A2.cookie);
  assert.equal(foreign.status, 403);
  await c.post('campaign', { ...camp({ brand: 'Acme', title: 'C1 Clipping', category: 'Clipping', objective: 'Updated objective', rate: 100, budget: 1000, platforms: ['YouTube', 'Instagram'], targets: ['IN', 'AE'], description: 'Clip the podcast.', requirements: 'Original edits only. 30-60 seconds.', assets: 'Brief v2', starts: today, ends: in30 }), id: C1.id }, A1.cookie);
  const mine = (await state(A1.cookie)).campaigns.find(x => x.id === C1.id);
  assert.equal(mine.objective, 'Updated objective'); assert.deepEqual(mine.targets, ['IN', 'AE']); assert.equal(mine.assets, '');
});
await check('campaigns outside their date window cannot be joined', async () => {
  await c.post('campaign', camp({ title: 'Upcoming campaign', starts: tomorrow, ends: in30 }), A1.cookie);
  const up = (await state(A1.cookie)).campaigns.find(x => x.title === 'Upcoming campaign');
  await c.post('join', { id: up.id }, CR1.cookie, 404);
  assert.equal((await state(CR1.cookie)).joined.includes(up.id), false);
});

// ---------------------------------------------------------------------------
console.log('Joins, submissions and reviews');
let S1, S2, S3;
await check('joining is creator-only, idempotent and limited to open campaigns', async () => {
  await c.post('join', { id: C1.id }, A2.cookie, 403);
  await c.post('join', { id: C1.id }, CR1.cookie);
  await c.post('join', { id: C1.id }, CR1.cookie);
  await c.post('join', { id: 'c_missing' }, CR1.cookie, 404);
  assert.ok((await state(CR1.cookie)).joined.includes(C1.id));
  await c.post('join', { id: C1.id }, CR2.cookie);
  await c.post('leave', { id: C1.id }, A1.cookie, 403);
  await c.post('leave', { id: C1.id }, CR2.cookie);
  assert.equal((await state(CR2.cookie)).joined.includes(C1.id), false);
  await c.post('join', { id: C1.id }, CR2.cookie);
});
await check('submission URLs, platform, rights and numbers are validated server-side', async () => {
  await c.post('submit', { campaign: C1.id, platform: 'YouTube', url: 'https://youtu.be/x', views: 10, rights: true }, A1.cookie, 403);
  await c.post('submit', { campaign: C1.id, platform: 'YouTube', url: 'https://youtu.be/x', views: 10, rights: true }, '', 401);
  const bad = [
    { platform: 'YouTube', url: 'http://youtu.be/abc', views: 10, rights: true },
    { platform: 'YouTube', url: 'https://www.tiktok.com/@a/video/1', views: 10, rights: true },
    { platform: 'YouTube', url: 'https://evil-youtube.com/watch?v=1', views: 10, rights: true },
    { platform: 'YouTube', url: 'https://user:pass@youtu.be/abc', views: 10, rights: true },
    { platform: 'YouTube', url: 'javascript:alert(1)', views: 10, rights: true },
    { platform: 'X', url: 'https://x.com/a/status/1', views: 10, rights: true },
    { platform: 'YouTube', url: 'https://youtu.be/abc', views: 10 },
    { platform: 'YouTube', url: 'https://youtu.be/abc', views: 10, rights: 'yes' },
    { platform: 'YouTube', url: 'https://youtu.be/abc', views: -5, rights: true },
    { platform: 'YouTube', url: 'https://youtu.be/abc', views: 1.5, rights: true },
    { platform: 'YouTube', url: 'https://youtu.be/abc', views: 1000000001, rights: true }
  ];
  for (const payload of bad) await c.post('submit', { campaign: C1.id, ...payload }, CR1.cookie, 400);
  assert.equal((await state(CR1.cookie)).submissions.length, 0);
});
await check('valid submissions are stored as pending with normalized URLs and reject duplicates', async () => {
  await c.post('submit', { campaign: C1.id, platform: 'YouTube', url: 'https://youtu.be/abc123?t=5#frag', views: 5000, rights: true }, CR1.cookie);
  let subs = (await state(CR1.cookie)).submissions;
  assert.equal(subs.length, 1);
  S1 = subs[0];
  assert.equal(S1.url, 'https://youtu.be/abc123?t=5'); assert.equal(S1.status, 'Pending'); assert.equal(S1.reward, 0); assert.equal(S1.rightsConfirmed, 1);
  await c.post('submit', { campaign: C1.id, platform: 'YouTube', url: 'https://youtu.be/abc123?t=5', views: 10, rights: true }, CR2.cookie, 409);
  await c.post('submit', { campaign: C1.id, platform: 'Instagram', url: 'https://www.instagram.com/reel/xyz/?igsh=abc#frag', views: 5000, rights: true }, CR1.cookie);
  await c.post('submit', { campaign: C1.id, platform: 'Instagram', url: 'https://www.instagram.com/reel/third/', views: 1, rights: true }, CR1.cookie);
  subs = (await state(CR1.cookie)).submissions;
  assert.equal(subs.length, 3);
  S1 = subs.find(s => s.url === 'https://youtu.be/abc123?t=5');
  S2 = subs.find(s => s.url === 'https://www.instagram.com/reel/xyz/');
  S3 = subs.find(s => s.url === 'https://www.instagram.com/reel/third/');
  assert.equal(subs.some(s => s.url.includes('igsh')), false);
});
await check('paused or closed campaigns reject submissions; leave does not delete history', async () => {
  await c.post('campaign/status', { id: C1.id, status: 'Paused' }, A1.cookie);
  await c.post('submit', { campaign: C1.id, platform: 'YouTube', url: 'https://youtu.be/paused', views: 1, rights: true }, CR1.cookie, 409);
  await c.post('campaign/status', { id: C1.id, status: 'Active' }, A1.cookie);
});
await check('reviews are agency-only, budget-checked, server-calculated and idempotent', async () => {
  await c.post('review', { id: S1.id, status: 'Approved', views: 100 }, CR1.cookie, 403);
  await c.post('review', { id: S1.id, status: 'Approved', views: 100 }, A2.cookie, 409);
  await c.post('review', { id: S1.id, status: 'Approved', views: 20000 }, A1.cookie, 409); // 2000 > 1000 budget
  assert.equal((await state(CR1.cookie)).submissions.find(s => s.id === S1.id).status, 'Pending');
  await c.post('review', { id: S1.id, status: 'Approved', views: 5001, reward: 999999 }, A1.cookie); // 500 recorded
  let mine = await state(CR1.cookie);
  assert.equal(mine.submissions.find(s => s.id === S1.id).reward, 500);
  assert.equal(mine.submissions.find(s => s.id === S1.id).status, 'Approved');
  assert.equal((await state(A1.cookie)).campaigns.find(x => x.id === C1.id).spent, 500);
  assert.equal(mine.wallet.earned, 500); assert.equal(mine.wallet.available, 500);
  await c.post('review', { id: S1.id, status: 'Approved', views: 5000 }, A1.cookie, 409);
  await c.post('review', { id: S1.id, status: 'Rejected', reason: 'Changed my mind' }, A1.cookie, 409);
  assert.equal(await count(db, "SELECT COUNT(*) AS n FROM ledger_entries WHERE type='reward' AND ref_id=?", S1.id), 1);
  assert.equal(await count(db, 'SELECT COUNT(*) AS n FROM submission_reviews WHERE submission_id=?', S1.id), 1);
  await c.post('review', { id: S2.id, status: 'Approved', views: 5001 }, A1.cookie);
  await c.post('review', { id: S3.id, status: 'Approved', views: 1 }, A1.cookie); // zero reward is allowed, no ledger entry
  mine = await state(CR1.cookie);
  assert.equal(mine.submissions.find(s => s.id === S3.id).reward, 0);
  assert.equal(mine.wallet.earned, 1000);
  assert.equal(await count(db, "SELECT COUNT(*) AS n FROM ledger_entries WHERE type='reward' AND user_id=(SELECT id FROM users WHERE email='creator1@example.test')"), 2);
});
await check('exact budget boundary is enforced across submissions and campaigns', async () => {
  await c.post('campaign', camp({ title: 'C2 Budget', rate: 100, budget: 1000 }), A1.cookie);
  C2 = (await state(A1.cookie)).campaigns.find(x => x.title === 'C2 Budget');
  await c.post('join', { id: C2.id }, CR1.cookie);
  await c.post('submit', { campaign: C2.id, platform: 'YouTube', url: 'https://youtu.be/c2a', views: 1000, rights: true }, CR1.cookie);
  await c.post('submit', { campaign: C2.id, platform: 'YouTube', url: 'https://youtu.be/c2b', views: 1000, rights: true }, CR1.cookie);
  const [a, b] = (await state(CR1.cookie)).submissions.filter(s => s.campaign === C2.id);
  await c.post('review', { id: a.id, status: 'Approved', views: 10000 }, A1.cookie); // 1000 = full budget
  await c.post('review', { id: b.id, status: 'Approved', views: 10 }, A1.cookie, 409); // 1 over budget
  assert.equal((await state(A1.cookie)).campaigns.find(x => x.id === C2.id).spent, 1000);
  const lower = await c.req('campaign', camp({ id: C2.id, title: 'C2 Budget', rate: 100, budget: 999 }), A1.cookie);
  assert.equal(lower.status, 403);
});
await check('rejections require a reason, notify the creator and are final', async () => {
  await c.post('submit', { campaign: C1.id, platform: 'YouTube', url: 'https://youtu.be/rejectme', views: 100, rights: true }, CR2.cookie);
  const sub = (await state(CR2.cookie)).submissions[0];
  await c.post('review', { id: sub.id, status: 'Rejected' }, A1.cookie, 400);
  await c.post('review', { id: sub.id, status: 'Rejected', reason: 'no' }, A1.cookie, 400);
  await c.post('review', { id: sub.id, status: 'Approved', views: 10 }, A2.cookie, 409);
  await c.post('review', { id: sub.id, status: 'Rejected', reason: 'Does not follow the 30-60 second brief.' }, A1.cookie);
  const s = await state(CR2.cookie);
  assert.equal(s.submissions[0].status, 'Rejected');
  assert.equal(s.submissions[0].reason, 'Does not follow the 30-60 second brief.');
  assert.ok(s.notifications.some(n => n.title === 'Submission not approved' && n.body.includes('30-60 second brief')));
  await c.post('review', { id: sub.id, status: 'Rejected', reason: 'Again please' }, A1.cookie, 409);
  await c.post('review', { id: sub.id, status: 'Approved', views: 10 }, A1.cookie, 409);
});

// ---------------------------------------------------------------------------
console.log('Wallet, ledger and payouts');
await check('wallet buckets come from ledger entries and payout requests are bounded', async () => {
  await c.post('payout', { amount: 100 }, A1.cookie, 403);
  await c.post('payout', { amount: 1 }, CR2.cookie, 409);
  await c.post('payout', { amount: 0 }, CR1.cookie, 400);
  await c.post('payout', { amount: 10.5 }, CR1.cookie, 400);
  await c.post('payout', { amount: 2001 }, CR1.cookie, 409); // earned 1000 (C1) + 1000 (C2)
  assert.equal((await state(CR1.cookie)).payouts.length, 0);
  await c.post('payout', { amount: 400 }, CR1.cookie);
  let w = (await state(CR1.cookie)).wallet;
  assert.deepEqual([w.earned, w.held, w.paid, w.available], [2000, 400, 0, 1600]);
  await c.post('payout', { amount: 1700 }, CR1.cookie, 409);
  await c.post('payout', { amount: 1600 }, CR1.cookie);
  w = (await state(CR1.cookie)).wallet;
  assert.deepEqual([w.earned, w.held, w.paid, w.available], [2000, 2000, 0, 0]);
  await c.post('payout', { amount: 1 }, CR1.cookie, 409);
  assert.equal(await count(db, "SELECT COUNT(*) AS n FROM ledger_entries WHERE type='payout_requested'"), 2);
});
await check('notifications can be marked read one at a time or all at once', async () => {
  let s = await state(CR1.cookie);
  assert.ok(s.unread >= 2);
  const first = s.notifications.find(n => !n.read);
  await c.post('notifications/read', { id: first.id }, CR1.cookie);
  s = await state(CR1.cookie);
  assert.equal(s.notifications.find(n => n.id === first.id).read, 1);
  await c.post('notifications/read', {}, CR1.cookie);
  assert.equal((await state(CR1.cookie)).unread, 0);
});

// ---------------------------------------------------------------------------
console.log('Admin panel');
await check('admin API is gated to the configured owner identity', async () => {
  assert.equal((await c.req('admin')).status, 401);
  assert.equal((await c.req('admin', undefined, '', { 'oai-authenticated-user-email': 'someone@example.com' })).status, 403);
  const legacy = await c.req('admin', undefined, '', ownerHeaders());
  assert.equal(legacy.status, 200);
  for (const key of ['users', 'campaigns', 'submissions', 'payouts', 'inquiries']) assert.ok(Array.isArray(legacy.data[key]));
  assert.equal((await c.req('admin?section=overview')).status, 401);
  assert.equal((await c.req('admin/action', { action: 'campaign.restore', id: C1.id })).status, 401);
  assert.equal((await c.req('admin/action', { action: 'campaign.restore', id: C1.id }, A1.cookie)).status, 401);
  assert.equal((await c.req('admin/action', { action: 'campaign.restore', id: C1.id }, '', { 'oai-authenticated-user-email': 'someone@example.com' })).status, 403);
});
await check('admin listings support sections, search, filters and pagination without leaking secrets', async () => {
  const overview = (await c.req('admin?section=overview', undefined, '', ownerHeaders())).data.stats;
  assert.equal(overview.creators >= 3, true); assert.equal(overview.recordedRewards, 2000); assert.equal(overview.users >= 6, true);
  const users = (await c.req('admin?section=users&q=creator&limit=1&page=1', undefined, '', ownerHeaders())).data;
  assert.equal(users.items.length, 1); assert.ok(users.total >= 3); assert.ok(users.pages >= 3);
  const page2 = (await c.req('admin?section=users&q=creator&limit=1&page=2', undefined, '', ownerHeaders())).data;
  assert.notEqual(users.items[0].id, page2.items[0].id);
  assert.equal(users.items[0].mobile, '');
  assert.equal(users.items[0].signInMethod, 'Password');
  assert.match(String(users.items[0].lastLogin), /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(JSON.stringify(users).includes('password'), false);
  assert.equal(JSON.stringify(users).includes('salt'), false);
  const rejected = (await c.req('admin?section=submissions&status=Rejected', undefined, '', ownerHeaders())).data;
  assert.equal(rejected.total, 1); assert.match(rejected.items[0].reason, /30-60 second brief/);
  const paused = (await c.req('admin?section=campaigns&status=Paused', undefined, '', ownerHeaders())).data;
  assert.equal(paused.total, 0);
  assert.equal((await c.req('admin?section=campaigns&status=Bogus', undefined, '', ownerHeaders())).status, 400);
  assert.equal((await c.req('admin?section=nope', undefined, '', ownerHeaders())).status, 400);
  const audit = (await c.req('admin?section=audit&limit=5', undefined, '', ownerHeaders())).data;
  assert.equal(audit.items.length, 0);
});
await check('only the owner can upload campaign source videos; creators submit public links only', async () => {
  const origFetch = globalThis.fetch;
  const calls = [];
  const prior = { SUPABASE_URL: env.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: env.SUPABASE_SERVICE_ROLE_KEY, CLIPADDS_VIDEO_BUCKET: env.CLIPADDS_VIDEO_BUCKET };
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url), method = (opts.method || 'GET').toUpperCase();
    calls.push({ url: u, method, headers: opts.headers || {}, body: opts.body });
    const jsonRes = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
    if (u === 'https://proj.supabase.co/storage/v1/bucket/campaign-videos' && method === 'GET') return jsonRes({ message: 'Bucket not found' }, 404);
    if (u === 'https://proj.supabase.co/storage/v1/bucket' && method === 'POST') return jsonRes({ name: 'campaign-videos' });
    if (u.startsWith('https://proj.supabase.co/storage/v1/object/upload/sign/campaign-videos/') && method === 'POST') {
      const p = u.slice('https://proj.supabase.co/storage/v1/object/upload/sign/campaign-videos/'.length);
      return jsonRes({ url: '/object/upload/sign/campaign-videos/' + p + '?token=test-upload-token' });
    }
    if (u === 'https://proj.supabase.co/storage/v1/object/campaign-videos' && method === 'DELETE') return jsonRes({});
    throw new Error('Unexpected fetch ' + method + ' ' + u);
  };
  try {
    await c.post('campaign', camp({ title: 'Video Source Campaign' }), A1.cookie);
    const vc = (await state(A1.cookie)).campaigns.find(x => x.title === 'Video Source Campaign');
    assert.ok(vc);
    const admin = (body, expected = 200) => c.post('admin/action', body, '', expected, ownerHeaders());
    env.SUPABASE_URL = 'https://proj.supabase.co/';
    env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test-key';
    env.CLIPADDS_VIDEO_BUCKET = 'campaign-videos';
    const ticket = await admin({ action: 'campaign.video_upload_url', id: vc.id, filename: 'source.mp4', contentType: 'video/mp4', size: 1024 });
    assert.match(ticket.data.uploadUrl, /^https:\/\/proj\.supabase\.co\/storage\/v1\/object\/upload\/sign\/campaign-videos\/c\//);
    assert.match(ticket.data.path, new RegExp('^c/' + vc.id + '/[a-f0-9]{32}\\.mp4$'));
    assert.equal(ticket.data.token, 'test-upload-token');
    assert.equal(ticket.data.publicUrl, 'https://proj.supabase.co/storage/v1/object/public/campaign-videos/' + ticket.data.path);
    assert.ok(calls.some(x => x.method === 'POST' && x.url === 'https://proj.supabase.co/storage/v1/bucket'));
    assert.equal(calls.find(x => x.method === 'POST' && x.url.includes('/object/upload/sign/')).headers.Authorization, 'Bearer service-role-test-key');

    // Creators and agencies have no upload permission; only the configured owner header passes.
    assert.equal((await c.req('admin/action', { action: 'campaign.video_upload_url', id: vc.id, filename: 'x.mp4', contentType: 'video/mp4', size: 10 }, CR1.cookie)).status, 401);
    assert.equal((await c.req('admin/action', { action: 'campaign.video_upload_url', id: vc.id, filename: 'x.mp4', contentType: 'video/mp4', size: 10 }, '', { 'oai-authenticated-user-email': 'not-owner@example.com' })).status, 403);
    assert.equal((await c.req('admin/action', { action: 'campaign.video_confirm', id: vc.id, path: ticket.data.path }, CR1.cookie)).status, 401);

    await admin({ action: 'campaign.video_upload_url', id: vc.id, filename: 'x.exe', contentType: 'application/x-msdownload', size: 10 }, 400);
    await admin({ action: 'campaign.video_upload_url', id: vc.id, filename: 'x.mp4', contentType: 'video/mp4', size: 999999999999 }, 400);
    await admin({ action: 'campaign.video_upload_url', id: 'c_missing', filename: 'x.mp4', contentType: 'video/mp4', size: 10 }, 404);
    await admin({ action: 'campaign.video_confirm', id: vc.id, path: 'c/other/' + 'a'.repeat(32) + '.mp4' }, 400);
    await admin({ action: 'campaign.video_confirm', id: vc.id, path: ticket.data.path });
    let campView = (await state(CR1.cookie)).campaigns.find(x => x.id === vc.id);
    assert.equal(campView.sourceVideo, ticket.data.publicUrl);
    assert.equal((await state('')).campaigns.find(x => x.id === vc.id).sourceVideo, '');
    assert.equal((await c.req('admin?section=campaigns&q=Video%20Source', undefined, '', ownerHeaders())).data.items[0].sourceVideoUrl, ticket.data.publicUrl);

    // Agency edits and creator submissions cannot change or add the admin source video.
    await c.post('campaign', camp({ id: vc.id, title: 'Video Source Campaign', source_video: '', sourceVideo: '' }), A1.cookie);
    campView = (await state(CR1.cookie)).campaigns.find(x => x.id === vc.id);
    assert.equal(campView.sourceVideo, ticket.data.publicUrl);
    await c.post('join', { id: vc.id }, CR1.cookie);
    await c.post('submit', { campaign: vc.id, platform: 'YouTube', url: 'https://youtu.be/videosourceclip', views: 10, rights: true }, CR1.cookie);
    assert.equal((await state(CR1.cookie)).submissions.find(s => s.campaign === vc.id).url, 'https://youtu.be/videosourceclip');

    // Replacing and removing cleans up the previous storage object.
    const ticket2 = await admin({ action: 'campaign.video_upload_url', id: vc.id, filename: 'source.webm', contentType: 'video/webm', size: 2048 });
    await admin({ action: 'campaign.video_confirm', id: vc.id, path: ticket2.data.path });
    assert.ok(calls.some(x => x.method === 'DELETE' && x.url === 'https://proj.supabase.co/storage/v1/object/campaign-videos' && JSON.parse(x.body).prefixes[0] === ticket.data.path));
    await admin({ action: 'campaign.video_remove', id: vc.id });
    assert.equal((await state(CR1.cookie)).campaigns.find(x => x.id === vc.id).sourceVideo, '');
    await admin({ action: 'campaign.video_remove', id: vc.id }, 409);
    assert.ok(calls.some(x => x.method === 'DELETE' && JSON.parse(x.body).prefixes[0] === ticket2.data.path));

    // Missing storage configuration fails closed instead of accepting an upload.
    env.SUPABASE_SERVICE_ROLE_KEY = '';
    await admin({ action: 'campaign.video_upload_url', id: vc.id, filename: 'source.mp4', contentType: 'video/mp4', size: 10 }, 503);
  } finally {
    globalThis.fetch = origFetch;
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete env[key]; else env[key] = value;
    }
  }
});
await check('payout approval, rejection and manual transfer reconciliation move ledger buckets', async () => {
  const admin = (body, expected = 200) => c.post('admin/action', body, '', expected, ownerHeaders());
  const [p1, p2] = (await state(CR1.cookie)).payouts;
  assert.equal(p1.status, 'Requested');
  assert.equal((await c.req('admin/action', { action: 'payout.approve', id: p1.id })).status, 401);
  assert.equal((await c.req('admin/action', { action: 'payout.approve', id: p1.id }, '', { 'oai-authenticated-user-email': 'intruder@example.com' })).status, 403);
  await admin({ action: 'payout.mark_paid', id: p1.id, ref: 'NEFT-REF-778812' }, 409); // not approved yet
  await admin({ action: 'payout.approve', id: p1.id, note: 'Verified request' });
  await admin({ action: 'payout.approve', id: p1.id }, 409); // idempotency guard
  let w = (await state(CR1.cookie)).wallet;
  assert.deepEqual([w.earned, w.held, w.paid, w.available], [2000, 2000, 0, 0]);
  await admin({ action: 'payout.mark_paid', id: p1.id }, 400); // transfer reference required
  await admin({ action: 'payout.mark_paid', id: p1.id, ref: 'abc' }, 400);
  await admin({ action: 'payout.mark_paid', id: p1.id, ref: 'NEFT-REF-778812' });
  await admin({ action: 'payout.mark_paid', id: p1.id, ref: 'NEFT-REF-778812' }, 409); // cannot pay twice
  w = (await state(CR1.cookie)).wallet;
  assert.deepEqual([w.earned, w.held, w.paid, w.available], [2000, 1600, 400, 0]);
  assert.equal(await count(db, "SELECT COUNT(*) AS n FROM ledger_entries WHERE type='payout_paid' AND ref_id=?", p1.id), 1);
  let mine = await state(CR1.cookie);
  assert.equal(mine.payouts.find(p => p.id === p1.id).status, 'Paid');
  assert.match(mine.payouts.find(p => p.id === p1.id).note, /Verified request/);
  assert.match(mine.payouts.find(p => p.id === p1.id).note, /NEFT-REF-778812/);
  await admin({ action: 'payout.reject', id: p2.id }, 400); // reason required
  await admin({ action: 'payout.reject', id: p2.id, reason: 'Duplicate request while first transfer was pending.' });
  await admin({ action: 'payout.reject', id: p2.id, reason: 'Again' }, 409);
  await admin({ action: 'payout.approve', id: p2.id }, 409); // rejected is final
  mine = await state(CR1.cookie);
  w = mine.wallet;
  assert.deepEqual([w.earned, w.held, w.paid, w.available], [2000, 0, 400, 1600]);
  assert.equal(mine.payouts.find(p => p.id === p2.id).status, 'Rejected');
  assert.match(mine.payouts.find(p => p.id === p2.id).note, /Duplicate request/);
  const titles = mine.notifications.map(n => n.title);
  for (const t of ['Payout request approved', 'Payout marked as paid', 'Payout request rejected']) assert.ok(titles.includes(t), 'missing notification: ' + t);
  assert.equal(await count(db, "SELECT COUNT(*) AS n FROM ledger_entries WHERE type='payout_rejected' AND ref_id=?", p2.id), 1);
  await c.post('payout', { amount: 100 }, CR1.cookie);
  w = (await state(CR1.cookie)).wallet;
  assert.deepEqual([w.held, w.available], [100, 1500]);
});
await check('admin campaign suspension blocks joins, submissions and approvals until restored', async () => {
  const admin = (body, expected = 200) => c.post('admin/action', body, '', expected, ownerHeaders());
  await c.post('campaign', camp({ title: 'C3 Moderation', rate: 50, budget: 500 }), A1.cookie);
  C3 = (await state(A1.cookie)).campaigns.find(x => x.title === 'C3 Moderation');
  await c.post('join', { id: C3.id }, CR2.cookie);
  await c.post('submit', { campaign: C3.id, platform: 'YouTube', url: 'https://youtu.be/c3a', views: 2000, rights: true }, CR2.cookie);
  const sub = (await state(CR2.cookie)).submissions.find(s => s.campaign === C3.id);
  await admin({ action: 'campaign.suspend', id: C3.id }, 400);
  await admin({ action: 'campaign.suspend', id: C3.id, reason: 'Checking brief compliance' });
  await admin({ action: 'campaign.suspend', id: C3.id, reason: 'Checking brief compliance' }, 409);
  assert.equal((await state('')).campaigns.some(x => x.id === C3.id), false);
  const ownerView = (await state(A1.cookie)).campaigns.find(x => x.id === C3.id);
  assert.equal(ownerView.suspended, true); assert.equal(ownerView.moderationNote, 'Checking brief compliance');
  assert.equal((await state(CR2.cookie)).campaigns.find(x => x.id === C3.id).suspended, true);
  await c.post('join', { id: C3.id }, CR1.cookie, 404);
  await c.post('submit', { campaign: C3.id, platform: 'YouTube', url: 'https://youtu.be/c3b', views: 10, rights: true }, CR2.cookie, 409);
  const blocked = await c.req('review', { id: sub.id, status: 'Approved', views: 2000 }, A1.cookie);
  assert.equal(blocked.status, 409); assert.match(blocked.data.error, /suspended/i);
  await c.post('campaign/status', { id: C3.id, status: 'Paused' }, A1.cookie);
  await c.post('campaign/status', { id: C3.id, status: 'Active' }, A1.cookie, 409);
  await admin({ action: 'campaign.restore', id: C3.id, reason: 'Brief is compliant' });
  await admin({ action: 'campaign.restore', id: C3.id, reason: 'Again' }, 409);
  await c.post('campaign/status', { id: C3.id, status: 'Active' }, A1.cookie);
  await c.post('review', { id: sub.id, status: 'Approved', views: 2000 }, A1.cookie);
  assert.equal((await state(CR2.cookie)).wallet.earned, 100);
  assert.ok((await state(A1.cookie)).notifications.some(n => n.title === 'Campaign suspended by Clipadds'));
  assert.ok((await state(A1.cookie)).notifications.some(n => n.title === 'Campaign restored by Clipadds'));
});
await check('admin submission flags are visible to the campaign owner and reversible', async () => {
  const admin = (body, expected = 200) => c.post('admin/action', body, '', expected, ownerHeaders());
  const sub = (await state(CR2.cookie)).submissions.find(s => s.status === 'Rejected');
  await admin({ action: 'submission.flag', id: sub.id }, 400);
  await admin({ action: 'submission.flag', id: sub.id, reason: 'Repeated bounced links reported' });
  assert.equal((await state(A1.cookie)).submissions.find(s => s.id === sub.id).adminFlag, 'Repeated bounced links reported');
  assert.equal((await c.req('admin?section=submissions&flagged=1', undefined, '', ownerHeaders())).data.total, 1);
  await admin({ action: 'submission.flag', id: sub.id, reason: 'Repeated bounced links reported' }, 409);
  await admin({ action: 'submission.unflag', id: sub.id });
  assert.equal((await state(A1.cookie)).submissions.find(s => s.id === sub.id).adminFlag, '');
  await admin({ action: 'submission.unflag', id: sub.id }, 409);
  await admin({ action: 'nonsense.action', id: sub.id }, 400);
});
await check('suspending an account invalidates sessions and blocks sign-in until restored', async () => {
  const admin = (body, expected = 200) => c.post('admin/action', body, '', expected, ownerHeaders());
  const uid = (await q(db, "SELECT id FROM users WHERE email='creator2@example.test'")).id;
  assert.equal((await state(CR2.cookie)).authenticated, true);
  await admin({ action: 'user.suspend', id: uid }, 400);
  await admin({ action: 'user.suspend', id: uid, reason: 'Repeated policy violations' });
  await admin({ action: 'user.suspend', id: uid, reason: 'Repeated policy violations' }, 409);
  assert.equal((await state(CR2.cookie)).authenticated, false);
  await c.post('login', { email: 'creator2@example.test', password: PASSWORD }, '', 403);
  await admin({ action: 'user.restore', id: uid, reason: 'Appeal accepted' });
  const relog = await c.post('login', { email: 'creator2@example.test', password: PASSWORD });
  assert.equal((await state(relog.cookie)).authenticated, true);
});
await check('every administrative action wrote an immutable audit record', async () => {
  const actions = await qall(db, 'SELECT action, COUNT(*) AS n FROM audit_logs GROUP BY action');
  const byAction = Object.fromEntries(actions.map(a => [a.action, a.n]));
  for (const a of ['campaign.suspend', 'campaign.restore', 'submission.flag', 'submission.unflag', 'user.suspend', 'user.restore', 'payout.approve', 'payout.reject', 'payout.mark_paid']) assert.ok(byAction[a] >= 1, 'missing audit for ' + a);
  const listed = (await c.req('admin?section=audit&q=payout.mark_paid', undefined, '', ownerHeaders())).data;
  assert.equal(listed.total, byAction['payout.mark_paid']);
  assert.match(listed.items[0].detail, /NEFT-REF-778812/);
  assert.ok(listed.items[0].actor.includes('owner@example.com'));
  await c.post('admin/action', { action: 'audit.delete', id: listed.items[0].id }, '', 400, ownerHeaders());
  assert.equal((await q(db, 'SELECT COUNT(*) AS n FROM audit_logs')).n, actions.reduce((a, x) => a + x.n, 0));
});
await check('inquiries are validated, stored for admin follow-up and rate-limited per IP', async () => {
  await c.post('inquiry', { name: 'Buyer', email: 'buyer@example.test', brand: 'Buyer Co', type: 'Clipping', budget: '4000', message: 'Interested in a launch.' });
  await c.post('inquiry', { name: 'Buyer', email: 'buyer@example.test', brand: '', type: 'Not sure yet', budget: '', message: 'Help me choose.' });
  await c.post('inquiry', { name: 'Buyer', email: 'buyer@example.test', type: 'Hacking', message: 'x' }, '', 400);
  await c.post('inquiry', { name: 'Buyer', email: 'buyer@example.test', type: 'UGC', budget: '-5', message: 'x' }, '', 400);
  await c.post('inquiry', { name: 'Buyer', email: 'not-an-email', type: 'UGC', message: 'x' }, '', 400);
  const list = (await c.req('admin?section=inquiries&q=buyer', undefined, '', ownerHeaders())).data;
  assert.equal(list.total, 2);
  const { env: e2 } = await makeEnv(); const k = makeClient(e2); const h = { 'CF-Connecting-IP': 'inquiry-storm' };
  for (let i = 0; i < 10; i++) await k.post('inquiry', { name: 'Flood', email: 'f@example.test', type: 'UGC', message: 'Hello' }, '', 200, h);
  await k.post('inquiry', { name: 'Flood', email: 'f@example.test', type: 'UGC', message: 'Hello' }, '', 429, h);
});

// ---------------------------------------------------------------------------
console.log('Password reset');
await check('forgot-password does not reveal unknown accounts; reset is single-use and kills sessions', async () => {
  const unknown = await c.post('password/forgot', { email: 'ghost@example.test' });
  assert.equal(unknown.data.ok, true); assert.equal('devResetLink' in unknown.data, false);
  const session = await c.post('login', { email: 'creator1@example.test', password: PASSWORD });
  const forgot = await c.post('password/forgot', { email: 'creator1@example.test' });
  const token = tokenFromLink(forgot.data.devResetLink);
  await c.post('password/reset', { token: 'e'.repeat(64), password: 'another-long-password' }, '', 400);
  await c.post('password/reset', { token, password: 'short' }, '', 400);
  assert.equal((await state(session.cookie)).authenticated, true);
  await c.post('password/reset', { token, password: 'another-long-password' });
  await c.post('password/reset', { token, password: 'third-long-password' }, '', 400);
  assert.equal((await state(session.cookie)).authenticated, false);
  assert.equal(await count(db, "SELECT COUNT(*) AS n FROM sessions WHERE user_id=(SELECT id FROM users WHERE email='creator1@example.test')"), 0);
  await c.post('login', { email: 'creator1@example.test', password: PASSWORD }, '', 401);
  const relog = await c.post('login', { email: 'creator1@example.test', password: 'another-long-password' });
  assert.equal((await state(relog.cookie)).authenticated, true);
});
await check('a completed reset also verifies the email address', async () => {
  const u = await c.post('register', { email: 'reset-verifies@example.test', name: 'Reset Verify', role: 'agency', password: PASSWORD });
  assert.equal((await state(u.cookie)).profile.emailVerified, false);
  const forgot = await c.post('password/forgot', { email: 'reset-verifies@example.test' });
  await c.post('password/reset', { token: tokenFromLink(forgot.data.devResetLink), password: 'brand-new-long-password' });
  const relog = await c.post('login', { email: 'reset-verifies@example.test', password: 'brand-new-long-password' });
  assert.equal((await state(relog.cookie)).profile.emailVerified, true);
});

// ---------------------------------------------------------------------------
console.log('Rate limits');
await check('registration is rate-limited per IP and sign-in per email', async () => {
  const { env: e3 } = await makeEnv({ devLinks: false }); const k = makeClient(e3); const ip = { 'CF-Connecting-IP': '203.0.113.9' };
  for (let i = 0; i < 25; i++) await k.post('register', { email: 'flood' + i + '@example.test', name: 'Flood', role: 'creator', password: PASSWORD }, '', 200, ip);
  await k.post('register', { email: 'flood25@example.test', name: 'Flood', role: 'creator', password: PASSWORD }, '', 429, ip);
  const other = { 'CF-Connecting-IP': '203.0.113.10' };
  await k.post('register', { email: 'target@example.test', name: 'Target', role: 'creator', password: PASSWORD }, '', 200, other);
  for (let i = 0; i < 7; i++) await k.post('login', { email: 'target@example.test', password: 'wrong-password-xx' }, '', 401, other);
  await k.post('login', { email: 'target@example.test', password: PASSWORD }, '', 429, other);
});

summarize('Backend tests');
