// Clipadds API — shared by the local Node adapter (scripts/dev.mjs) and the Cloudflare Worker.
//
// Ground rules:
//  - Every monetary amount is an integer number of USD dollars (matching the existing schema/data).
//  - Rewards are always calculated on the server from campaign rate * eligible views.
//  - Wallet balances come from the append-only ledger_entries table, never from client input.
//  - Payment provider execution is NOT enabled. Payouts move only through audited manual steps.
//  - Email delivery for verification/reset links is NOT enabled. When env.CLIPADDS_DEV_EMAIL_LINKS === '1'
//    (local adapter only), those links are returned in the response instead of being emailed.
//  - Sign-in OTP (env.CLIPADDS_LOGIN_OTP === '1'): login returns a one-time code instead of a session.
//    The code is emailed through Resend (env.RESEND_API_KEY) or Brevo (env.BREVO_API_KEY) when
//    configured; otherwise, with dev links on, it is returned in the response as devOtp.

import { googleAuth } from './google-auth.js';

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers }
});
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

// ---------- crypto helpers ----------
const enc = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const unhex = s => new Uint8Array(s.match(/../g).map(x => parseInt(x, 16)));
const rand = (n = 32) => hex(crypto.getRandomValues(new Uint8Array(n)));
const digest = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
// PBKDF2-SHA256 with 100,000 iterations: the maximum Cloudflare Workers allows for PBKDF2.
async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), { name: 'PBKDF2' }, false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unhex(salt), iterations: 100000, hash: 'SHA-256' }, key, 256));
}
function equals(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ---------- time / id helpers ----------
const day = () => new Date().toISOString().slice(0, 10);
const iso = () => new Date().toISOString();
const now = () => Math.floor(Date.now() / 1000);
const id = p => p + '_' + crypto.randomUUID();

// ---------- validation helpers ----------
const txt = (v, max, min = 1) => {
  if (typeof v !== 'string' || v.trim().length < min || v.trim().length > max) fail(400, 'Check the form fields.');
  return v.trim();
};
const int = (v, min, max) => { if (!Number.isSafeInteger(v) || v < min || v > max) fail(400, 'Invalid number.'); return v; };
const email = v => {
  const s = txt(v, 120).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) fail(400, 'Enter a valid email.');
  return s;
};
const optText = (v, max) => txt(v ?? '', max, 0);
const dateOrNull = v => {
  if (v === undefined || v === null || v === '') return null;
  const ms = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(v + 'T00:00:00Z') : NaN;
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== v) fail(400, 'Enter a valid date (YYYY-MM-DD).');
  return v;
};
const token64 = v => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!/^[a-f0-9]{64}$/.test(s)) fail(400, 'This link is invalid or has expired.');
  return s;
};
const roles = ['creator', 'agency'];
const cats = ['Clipping', 'Logo', 'UGC', 'Music'];
const platforms = ['Instagram', 'YouTube', 'TikTok', 'X'];
const markets = ['US', 'CA', 'BR', 'GB', 'DE', 'FR', 'AE', 'IN', 'SG', 'AU'];
const payoutStatuses = ['Requested', 'Approved', 'Paid', 'Rejected'];
const campaignStatuses = ['Draft', 'Active', 'Paused', 'Closed', 'Archived'];
const campaignTransitions = { Draft: ['Active', 'Archived'], Active: ['Paused', 'Closed'], Paused: ['Active', 'Closed'], Closed: ['Archived'], Archived: [] };
const enumValue = (v, ls) => { if (!ls.includes(v)) fail(400, 'Invalid selection.'); return v; };
const list = (v, ls, min = 0) => {
  if (!Array.isArray(v) || v.length < min || v.length > ls.length || new Set(v).size !== v.length || v.some(x => !ls.includes(x))) fail(400, 'Invalid selection.');
  return JSON.stringify(v);
};
const hosts = { Instagram: ['instagram.com'], YouTube: ['youtube.com', 'youtu.be'], TikTok: ['tiktok.com'], X: ['x.com', 'twitter.com'] };

// ---------- admin-only campaign source videos (Supabase Storage) ----------
// Creators never upload video files. Only the site owner (/api/admin*) can request
// a signed upload URL, and the browser uploads the file straight to Supabase Storage.
const videoTypes = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/x-m4v': 'm4v' };
const VIDEO_MAX_DEFAULT = 200 * 1024 * 1024;
const videoBucket = env => {
  const b = String(env.CLIPADDS_VIDEO_BUCKET || 'campaign-videos').trim();
  if (!/^[a-z0-9][a-z0-9_-]{1,62}$/i.test(b)) fail(503, 'Video storage bucket name is invalid. Check CLIPADDS_VIDEO_BUCKET.');
  return b;
};
const videoMaxBytes = env => {
  const n = Number(env.CLIPADDS_VIDEO_MAX_BYTES);
  return Number.isFinite(n) && n >= 1024 ? Math.min(Math.floor(n), 2 * 1024 * 1024 * 1024) : VIDEO_MAX_DEFAULT;
};
const storageBase = env => {
  const raw = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  let u;
  try { u = new URL(raw); } catch { fail(503, 'Video storage is not configured. Add SUPABASE_SERVICE_ROLE_KEY and SUPABASE_URL in Vercel, then redeploy.'); }
  if (u.protocol !== 'https:' || u.username || u.password) fail(503, 'Video storage requires a valid HTTPS SUPABASE_URL.');
  return raw;
};
const storageKey = env => {
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!key) fail(503, 'Video storage is not configured. Add SUPABASE_SERVICE_ROLE_KEY in Vercel, then redeploy.');
  return key;
};
const videoPublicUrl = (env, path) => {
  if (!path) return '';
  const base = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const bucket = String(env.CLIPADDS_VIDEO_BUCKET || 'campaign-videos').trim();
  if (!/^https:\/\//i.test(base) || !/^[a-z0-9][a-z0-9_-]{1,62}$/i.test(bucket)) return '';
  return base + '/storage/v1/object/public/' + encodeURIComponent(bucket) + '/' + path.split('/').map(encodeURIComponent).join('/');
};
async function storageRequest(url, key, options = {}) {
  try {
    return await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(20000),
      headers: { apikey: key, Authorization: 'Bearer ' + key, ...(options.headers || {}) }
    });
  } catch { fail(502, 'Video storage could not be reached. Try again.'); }
}
async function ensureVideoBucket(env, base, key, bucket) {
  const bucketUrl = base + '/storage/v1/bucket/' + encodeURIComponent(bucket);
  const current = await storageRequest(bucketUrl, key);
  if (current.ok) {
    const info = await getJsonOrNull(current);
    if (info && info.public === false) fail(503, 'The Supabase Storage bucket "' + bucket + '" must be public for campaign source videos.');
    return;
  }
  if (current.status !== 404 && current.status !== 400) fail(502, 'Could not check video storage. Verify SUPABASE_SERVICE_ROLE_KEY and try again.');
  const created = await storageRequest(base + '/storage/v1/bucket', key, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: bucket, name: bucket, public: true })
  });
  if (!created.ok && created.status !== 409) {
    const again = await storageRequest(bucketUrl, key);
    if (!again.ok) fail(502, 'Could not create the "' + bucket + '" video bucket. Check Supabase Storage settings and the service role key.');
    const info = await getJsonOrNull(again);
    if (info && info.public === false) fail(503, 'The Supabase Storage bucket "' + bucket + '" must be public for campaign source videos.');
  }
}
async function getJsonOrNull(response) {
  try { return await response.json(); } catch { return null; }
}
async function createVideoUploadUrl(env, bucket, objectPath) {
  const base = storageBase(env), key = storageKey(env);
  await ensureVideoBucket(env, base, key, bucket);
  const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');
  const sign = await storageRequest(base + '/storage/v1/object/upload/sign/' + encodeURIComponent(bucket) + '/' + encodedPath, key, { method: 'POST' });
  if (!sign.ok) fail(502, 'Could not prepare the video upload. Check the Supabase Storage bucket and service role key.');
  const data = await getJsonOrNull(sign);
  if (!data || typeof data.url !== 'string' || !data.url) fail(502, 'Video storage returned an invalid upload URL.');
  const uploadUrl = /^https?:\/\//i.test(data.url) ? data.url : base + '/storage/v1' + (data.url.startsWith('/') ? data.url : '/' + data.url);
  let token = '';
  try { token = new URL(uploadUrl).searchParams.get('token') || ''; } catch { /* invalid URL handled below */ }
  if (!token) fail(502, 'Video storage returned an invalid upload URL.');
  return { uploadUrl, token, path: objectPath, publicUrl: videoPublicUrl(env, objectPath) };
}
async function deleteVideoObject(env, path) {
  try {
    if (!path) return;
    const base = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const bucket = String(env.CLIPADDS_VIDEO_BUCKET || 'campaign-videos').trim();
    if (!/^https:\/\//i.test(base) || !key || !/^[a-z0-9][a-z0-9_-]{1,62}$/i.test(bucket)) return;
    await fetch(base + '/storage/v1/object/' + encodeURIComponent(bucket), {
      method: 'DELETE',
      signal: AbortSignal.timeout(10000),
      headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: [path] })
    });
  } catch { /* best-effort cleanup; the database remains the source of truth */ }
}

// ---------- database helpers ----------
const dbp = (env, sql, ...args) => env.DB.prepare(sql).bind(...args);
const one = (env, sql, ...args) => dbp(env, sql, ...args).first();
const all = async (env, sql, ...args) => (await dbp(env, sql, ...args).all()).results;
const run = (env, sql, ...args) => dbp(env, sql, ...args).run();
const batch = (env, statements) => env.DB.batch(statements);
const changed = r => !!r && r.meta && r.meta.changes > 0;
// SQLite: "UNIQUE constraint failed"; Postgres: SQLSTATE 23505.
const isUnique = err => !!err && (err.code === '23505' || /UNIQUE/i.test(String(err)));
const ipOf = req => {
  const forwarded = req.headers.get('x-forwarded-for') || req.headers.get('x-vercel-forwarded-for') || req.headers.get('x-real-ip');
  return (forwarded ? forwarded.split(',')[0].trim() : '') || req.headers.get('CF-Connecting-IP') || 'unknown';
};

async function limit(env, key, max, seconds = 900) {
  const timestamp = now(), hashed = await digest(key);
  // Table-qualified SET columns: Postgres treats unqualified names as ambiguous with "excluded".
  const row = await one(env, `INSERT INTO limits(key,count,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN limits.expires<=? THEN 1 ELSE limits.count+1 END, expires=CASE WHEN limits.expires<=? THEN excluded.expires ELSE limits.expires END RETURNING count`, hashed, timestamp + seconds, timestamp, timestamp);
  if (row.count > max) fail(429, 'Too many attempts. Try again later.');
}

async function body(req) {
  const ct = req.headers.get('content-type') || '';
  if (!ct.startsWith('application/json')) fail(415, 'JSON required.');
  const t = await req.text();
  if (t.length > 20000) fail(413, 'Request too large.');
  try {
    const b = JSON.parse(t);
    if (!b || typeof b !== 'object' || Array.isArray(b)) fail(400, 'Invalid request.');
    return b;
  } catch { fail(400, 'Invalid request.'); }
}

// ---------- sessions & roles ----------
function cookie(token, max = 604800) { return 'clipadds_session=' + token + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + max; }
const tokenFrom = req => {
  const header = req.headers.get('cookie') || '';
  // Accept the pre-rebrand cookie name so sessions created before the rename keep working.
  for (const name of ['clipadds_session', 'ap_session']) {
    const match = header.match(new RegExp('(?:^|;\\s*)' + name + '=([a-f0-9]{64})(?:;|$)'));
    if (match) return match[1];
  }
  return undefined;
};

async function user(req, env, required = true) {
  const t = tokenFrom(req);
  const u = t ? await one(env, "SELECT u.id,u.email,u.name,u.role,u.creator_handle,u.email_verified,u.status FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>? AND u.status='Active'", await digest(t), now()) : null;
  if (!u && required) fail(401, 'Sign in to continue.');
  return u;
}
const need = (u, r) => { if (u.role !== r) fail(403, 'This action is restricted to the ' + r + ' workspace.'); };
const verified = (u, what) => { if (!u.email_verified) fail(403, 'Verify your email address to ' + what + '.'); };

// Site-owner gate for /api/admin*. In the hosted prototype the owner identity header is injected by
// the platform after owner sign-in; locally scripts/dev.mjs injects it only for a valid local admin token.
function owner(req, env) {
  const e = req.headers.get('oai-authenticated-user-email');
  const adminEmail = env.CLIPADDS_ADMIN_EMAIL || env.AP_ADMIN_EMAIL;
  if (!e) fail(401, 'Owner sign-in required.');
  if (!adminEmail || e.toLowerCase() !== adminEmail.toLowerCase()) fail(403, 'Owner access required.');
  return e.toLowerCase();
}

async function session(env, uid) {
  const t = rand();
  await run(env, 'INSERT INTO sessions(token_hash,user_id,expires) VALUES(?,?,?)', await digest(t), uid, now() + 604800);
  await run(env, 'UPDATE users SET last_login=? WHERE id=?', iso(), uid);
  return t;
}

async function issueToken(env, uid, kind, ttlSeconds) {
  const raw = rand();
  await run(env, 'INSERT INTO auth_tokens(token_hash,user_id,kind,expires,used,created) VALUES(?,?,?,?,0,?)', await digest(raw), uid, kind, now() + ttlSeconds, iso());
  return raw;
}
const devEmailLinks = env => (env.CLIPADDS_DEV_EMAIL_LINKS ?? env.AP_DEV_EMAIL_LINKS) === '1';
const devLink = (env, kind, token) => {
  const verifyLink = kind === 'verify' && env.CLIPADDS_SHOW_VERIFY_LINK === '1';
  return devEmailLinks(env) || verifyLink ? '/#/' + kind + '/' + token : null;
};
// Absolute links for emails always use the canonical production origin, except in the explicit
// local adapter mode where localhost links are useful for development.
const publicOrigin = env => env.CLIPADDS_DEV_EMAIL_LINKS === '1' && /^http:\/\/localhost:\d+$/.test(env.CLIPADDS_LOCAL_OAUTH_ORIGIN || '') ? env.CLIPADDS_LOCAL_OAUTH_ORIGIN : 'https://www.clipadds.com';
const linkUrl = (env, kind, token) => publicOrigin(env) + '/#/' + kind + '/' + token;
const htmlEscape = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// ---------- wallet (ledger-derived) ----------
const ledgerSum = `COALESCE(SUM(CASE type WHEN 'reward' THEN amount WHEN 'payout_requested' THEN -amount WHEN 'payout_rejected' THEN amount WHEN 'payout_paid' THEN -amount ELSE 0 END),0)`;
async function walletFor(env, uid) {
  const r = await one(env, `SELECT COALESCE(SUM(CASE WHEN type='reward' THEN amount ELSE 0 END),0) AS earned, COALESCE(SUM(CASE WHEN type='payout_requested' THEN amount ELSE 0 END),0)-COALESCE(SUM(CASE WHEN type='payout_rejected' THEN amount ELSE 0 END),0)-COALESCE(SUM(CASE WHEN type='payout_paid' THEN amount ELSE 0 END),0) AS held, COALESCE(SUM(CASE WHEN type='payout_paid' THEN amount ELSE 0 END),0) AS paid FROM ledger_entries WHERE user_id=?`, uid);
  const earned = Number(r.earned), held = Number(r.held), paid = Number(r.paid);
  return { earned, held, paid, available: Math.max(0, earned - held - paid) };
}

// ---------- state ----------
function campaign(r, env, includeVideo = false) {
  return { ...r, platforms: JSON.parse(r.platforms), targets: JSON.parse(r.targets), cover: r.brand.slice(0, 11), color: '#8a434b', spent: Number(r.spent || 0), suspended: r.moderation === 'Suspended', moderationNote: r.moderation_note || '', sourceVideo: includeVideo ? videoPublicUrl(env, r.source_video || '') : '' };
}
const campSql = `SELECT c.*,COALESCE((SELECT SUM(s.reward) FROM submissions s WHERE s.campaign=c.id AND s.status='Approved'),0) AS spent FROM campaigns c`;

async function state(req, env) {
  const u = await user(req, env, false);
  const googleIdentity = u ? await one(env, 'SELECT avatar_url FROM google_identities WHERE user_id=?', u.id) : null;
  let cs;
  if (u?.role === 'agency') {
    cs = await all(env, campSql + ' WHERE c.owner=? ORDER BY c.created DESC, c.rowid DESC LIMIT 500', u.id);
  } else if (u?.role === 'creator') {
    cs = await all(env, campSql + " WHERE (c.moderation='Normal' AND c.status IN ('Active','Paused','Closed')) OR EXISTS (SELECT 1 FROM joins j WHERE j.campaign_id=c.id AND j.user_id=?) OR EXISTS (SELECT 1 FROM submissions s WHERE s.campaign=c.id AND s.creator_id=?) ORDER BY c.created DESC, c.rowid DESC LIMIT 500", u.id, u.id);
  } else {
    cs = await all(env, campSql + " WHERE c.status='Active' AND c.moderation='Normal' ORDER BY c.created DESC, c.rowid DESC LIMIT 500");
  }
  let ss = [], joined = [], payouts = [], notifications = [];
  let wallet = { earned: 0, held: 0, paid: 0, available: 0, pendingPosts: 0, approvedPosts: 0 };
  if (u) {
    ss = await all(env, `SELECT s.id,s.campaign,s.platform,s.url,s.views,s.status,s.reward,s.created,s.approved_at AS approvedAt,s.review_reason AS reason,s.reviewed_at AS reviewedAt,s.admin_flag AS adminFlag,s.rights_confirmed AS rightsConfirmed,u.name AS creator FROM submissions s JOIN campaigns c ON c.id=s.campaign JOIN users u ON u.id=s.creator_id WHERE ${u.role === 'agency' ? 'c.owner' : 's.creator_id'}=? ORDER BY s.created, s.rowid LIMIT 1000`, u.id);
    notifications = await all(env, 'SELECT id,title,body,link,read,created FROM notifications WHERE user_id=? ORDER BY created DESC, rowid DESC LIMIT 30', u.id);
    if (u.role === 'creator') {
      joined = (await all(env, 'SELECT campaign_id FROM joins WHERE user_id=?', u.id)).map(x => x.campaign_id);
      payouts = await all(env, 'SELECT id,amount,status,created,updated,note,processed_at AS processedAt FROM payouts WHERE user_id=? ORDER BY created, rowid', u.id);
      wallet = await walletFor(env, u.id);
      wallet.pendingPosts = ss.filter(s => s.status === 'Pending').length;
      wallet.approvedPosts = ss.filter(s => s.status === 'Approved').length;
    }
  }
  return {
    authenticated: !!u,
    profile: u ? { id: u.id, name: u.name, email: u.email, creatorHandle: u.creator_handle, emailVerified: !!u.email_verified, googleLinked: !!googleIdentity, avatarUrl: googleIdentity?.avatar_url || '' } : { id: '', name: '', email: '', creatorHandle: '', emailVerified: false },
    role: u?.role || 'creator',
    campaigns: cs.map(c => campaign(c, env, !!u)),
    joined,
    submissions: ss,
    payouts,
    notifications,
    unread: notifications.filter(n => !n.read).length,
    wallet
  };
}

// ---------- authentication flows ----------
async function auth(req, env, path, b) {
  const ip = ipOf(req);
  await limit(env, 'auth-ip:' + ip, 25);
  const e = email(b.email);
  await limit(env, 'auth-email:' + e, 8);
  const pw = typeof b.password === 'string' ? b.password : '';
  if (pw.length > 128 || pw.length < 1) fail(400, 'Enter your password.');
  let uid;
  if (path === 'register') {
    if (pw.length < 12) fail(400, 'Use at least 12 characters for your password.');
    const name = txt(b.name, 60), role = enumValue(b.role, roles), salt = rand(16);
    uid = id('u');
    try {
      await run(env, 'INSERT INTO users(id,email,name,password_hash,salt,role,email_verified,status,created,updated) VALUES(?,?,?,?,?,?,0,?,?,?)', uid, e, name, await passwordHash(pw, salt), salt, role, 'Active', day(), iso());
    } catch (err) {
      if (isUnique(err)) fail(409, 'An account already exists for this email. Sign in instead.');
      throw err;
    }
    const vt = await issueToken(env, uid, 'verify', 86400);
    const link = devLink(env, 'verify', vt);
    const emailed = !devEmailLinks(env) && await sendAccountLinkEmail(env, e, 'verify', linkUrl(env, 'verify', vt));
    return json({ ok: true, verificationRequired: true, ...(emailed ? { verificationEmailSent: true } : {}), ...(link ? { devVerifyLink: link } : {}) }, 200, { 'Set-Cookie': cookie(await session(env, uid)) });
  }
  const u = await one(env, 'SELECT id,email,password_hash,salt,status FROM users WHERE email=?', e);
  const h = await passwordHash(pw, u?.salt || '0'.repeat(32));
  if (!u || !equals(h, u.password_hash)) fail(401, 'Incorrect email or password.');
  if (u.status !== 'Active') fail(403, 'This account is suspended. Contact Clipadds support.');
  if (path === 'login' && env.CLIPADDS_LOGIN_OTP === '1') return json(await issueLoginOtp(env, u));
  uid = u.id;
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(await session(env, uid)) });
}

// ---------- email OTP sign-in verification ----------
const otpCode = () => String(parseInt(rand(4), 16) % 1000000).padStart(6, '0');

// Sends transactional email through Resend or Brevo when an API key is configured.
// Returns false when no provider is configured (the local adapter then shows codes/links in the app).
async function sendEmail(env, to, subject, text, html, failureMessage) {
  const fromRaw = String(env.CLIPADDS_EMAIL_FROM || env.EMAIL_FROM || '').trim();
  if (env.RESEND_API_KEY) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: fromRaw || 'Clipadds <onboarding@resend.dev>', to: [to], subject, text, html })
    });
    if (!r.ok) fail(502, failureMessage);
    return true;
  }
  if (env.BREVO_API_KEY) {
    const m = /^\s*(.*?)\s*<([^>\s]+)>\s*$/.exec(fromRaw);
    const sender = m ? { name: m[1] || 'Clipadds', email: m[2] } : { name: 'Clipadds', email: fromRaw || to };
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender, to: [{ email: to }], subject, textContent: text, htmlContent: html })
    });
    if (!r.ok) fail(502, failureMessage);
    return true;
  }
  return false;
}

async function sendOtpEmail(env, to, code) {
  const subject = 'Your Clipadds verification code';
  const text = 'Your Clipadds verification code is ' + code + '. It expires in 10 minutes.\n\nIf you did not try to sign in, you can ignore this email.';
  const html = '<p>Your Clipadds verification code is:</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">' + code + '</p><p>It expires in 10 minutes. If you did not try to sign in, you can ignore this email.</p>';
  return sendEmail(env, to, subject, text, html, 'Could not send the verification email. Try again later.');
}

async function sendAccountLinkEmail(env, to, kind, link) {
  const verify = kind === 'verify';
  const subject = verify ? 'Verify your Clipadds email address' : 'Reset your Clipadds password';
  const action = verify ? 'Confirm your email address' : 'Reset your password';
  const expires = verify ? '24 hours' : '1 hour';
  const ignore = verify ? 'If you did not create a Clipadds account, you can ignore this email.' : 'If you did not request a password reset, you can ignore this email.';
  const text = action + ' for Clipadds by opening this link:\n\n' + link + '\n\nThis link expires in ' + expires + ' and can be used once.\n\n' + ignore;
  const html = '<p>' + action + ' for Clipadds:</p><p><a href="' + htmlEscape(link) + '">' + htmlEscape(link) + '</a></p><p>This link expires in ' + expires + ' and can be used once.</p><p>' + ignore + '</p>';
  return sendEmail(env, to, subject, text, html, 'Could not send the email. Try again later.');
}

async function issueLoginOtp(env, u) {
  await limit(env, 'login-otp-user:' + u.id, 5, 900);
  const otpId = rand(16), code = otpCode(), t = now();
  await run(env, 'UPDATE login_otps SET used=1 WHERE user_id=? AND used=0', u.id);
  await run(env, 'INSERT INTO login_otps(id,user_id,code_hash,expires,attempts,used,created) VALUES(?,?,?,?,0,0,?)', otpId, u.id, await digest(otpId + ':' + code), t + 600, iso());
  const emailed = await sendOtpEmail(env, u.email, code);
  const devOtp = !emailed && env.CLIPADDS_DEV_EMAIL_LINKS === '1' ? code : null;
  if (!emailed && !devOtp) fail(503, 'Email delivery is not configured, so sign-in codes cannot be sent right now.');
  return { ok: true, otpRequired: true, otpId, expiresIn: 600, ...(devOtp ? { devOtp } : {}) };
}

async function verifyLoginOtp(req, env, b) {
  await limit(env, 'otp-ip:' + ipOf(req), 30, 900);
  const otpId = txt(b.otpId, 80);
  const code = String(b.code ?? '').trim();
  if (!/^\d{6}$/.test(code)) fail(400, 'Enter the 6-digit code from your email.');
  const o = await one(env, 'SELECT id,user_id,code_hash,expires,attempts,used FROM login_otps WHERE id=?', otpId);
  if (!o || o.used || o.expires <= now()) fail(400, 'This sign-in code is invalid or has expired. Sign in again.');
  if (o.attempts >= 5) fail(429, 'Too many incorrect codes. Sign in again to request a new one.');
  if (!equals(await digest(otpId + ':' + code), o.code_hash)) {
    await run(env, 'UPDATE login_otps SET attempts=attempts+1 WHERE id=?', otpId);
    fail(400, 'Incorrect code. Check your email and try again.');
  }
  const r = await run(env, 'UPDATE login_otps SET used=1 WHERE id=? AND used=0', otpId);
  if (!changed(r)) fail(400, 'This sign-in code has already been used.');
  const u = await one(env, 'SELECT id,status FROM users WHERE id=?', o.user_id);
  if (!u || u.status !== 'Active') fail(403, 'This account is suspended. Contact Clipadds support.');
  // Proving control of the mailbox also satisfies the separate email-verification requirement.
  await run(env, 'UPDATE users SET email_verified=1, updated=? WHERE id=? AND email_verified=0', iso(), u.id);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(await session(env, u.id)) });
}

async function resendLoginOtp(req, env, b) {
  await limit(env, 'otp-ip:' + ipOf(req), 30, 900);
  const o = await one(env, 'SELECT o.id,o.used,o.expires,u.id AS user_id,u.email,u.status FROM login_otps o JOIN users u ON u.id=o.user_id WHERE o.id=?', txt(b.otpId, 80));
  if (!o || o.used || o.expires <= now()) fail(400, 'This sign-in code has expired. Sign in again.');
  if (o.status !== 'Active') fail(403, 'This account is suspended. Contact Clipadds support.');
  return json(await issueLoginOtp(env, { id: o.user_id, email: o.email }));
}

async function confirmVerify(env, b) {
  const th = await digest(token64(b.token)), t = now(), ts = iso();
  const results = await batch(env, [
    dbp(env, "UPDATE users SET email_verified=1, updated=? WHERE email_verified=0 AND id=(SELECT user_id FROM auth_tokens WHERE token_hash=? AND kind='verify' AND used=0 AND expires>?)", ts, th, t),
    dbp(env, "UPDATE auth_tokens SET used=1 WHERE token_hash=? AND kind='verify'", th)
  ]);
  if (!changed(results[0])) fail(400, 'This verification link is invalid, already used, or expired.');
  return { ok: true };
}

async function resendVerify(env, u) {
  if (u.email_verified) fail(400, 'Your email address is already verified.');
  await limit(env, 'verify-user:' + u.id, 5, 3600);
  await run(env, "UPDATE auth_tokens SET used=1 WHERE user_id=? AND kind='verify' AND used=0", u.id);
  const token = await issueToken(env, u.id, 'verify', 86400);
  const link = devLink(env, 'verify', token);
  const emailed = !devEmailLinks(env) && await sendAccountLinkEmail(env, u.email, 'verify', linkUrl(env, 'verify', token));
  return { ok: true, verificationRequired: true, ...(emailed ? { verificationEmailSent: true } : {}), ...(link ? { devVerifyLink: link } : {}) };
}

async function forgotPassword(req, env, b) {
  await limit(env, 'auth-ip:' + ipOf(req), 25);
  const e = email(b.email);
  await limit(env, 'forgot-email:' + e, 5, 3600);
  const u = await one(env, "SELECT id,email FROM users WHERE email=? AND status='Active'", e);
  let link = null;
  if (u) {
    await run(env, "UPDATE auth_tokens SET used=1 WHERE user_id=? AND kind='reset' AND used=0", u.id);
    const token = await issueToken(env, u.id, 'reset', 3600);
    link = devLink(env, 'reset', token);
    if (!devEmailLinks(env)) {
      try {
        await sendAccountLinkEmail(env, u.email, 'reset', linkUrl(env, 'reset', token));
      } catch {
        // Keep the forgot-password response identical for existing and unknown accounts even if
        // the email provider fails, so the endpoint cannot be used to enumerate accounts.
      }
    }
  }
  // Same response whether or not the account exists, so the endpoint cannot enumerate emails.
  return { ok: true, message: 'If an account exists for that email, a password reset link has been emailed to it.', ...(link ? { devResetLink: link } : {}) };
}

async function resetPassword(req, env, b) {
  await limit(env, 'reset-ip:' + ipOf(req), 20);
  const th = await digest(token64(b.token)), t = now(), ts = iso();
  const pw = typeof b.password === 'string' ? b.password : '';
  if (pw.length < 12 || pw.length > 128) fail(400, 'Use at least 12 characters for your password.');
  const salt = rand(16), hash = await passwordHash(pw, salt);
  const results = await batch(env, [
    dbp(env, "UPDATE users SET password_hash=?, salt=?, email_verified=1, updated=? WHERE id=(SELECT user_id FROM auth_tokens WHERE token_hash=? AND kind='reset' AND used=0 AND expires>?)", hash, salt, ts, th, t),
    dbp(env, "UPDATE auth_tokens SET used=1 WHERE kind='reset' AND user_id=(SELECT user_id FROM auth_tokens WHERE token_hash=?)", th),
    dbp(env, 'DELETE FROM sessions WHERE user_id=(SELECT user_id FROM auth_tokens WHERE token_hash=?)', th)
  ]);
  if (!changed(results[0])) fail(400, 'This reset link is invalid, already used, or expired.');
  return { ok: true };
}

// ---------- campaigns ----------
async function saveCampaign(env, u, b) {
  need(u, 'agency');
  verified(u, 'launch or manage campaigns');
  const brand = txt(b.brand, 40), title = txt(b.title, 70), category = enumValue(b.category, cats);
  const objective = optText(b.objective, 160);
  const rate = int(b.rate, 1, 100000), budget = int(b.budget, rate, 100000000);
  const ps = list(b.platforms, platforms, 1), ts = list(b.targets || [], markets);
  const desc = txt(b.description, 1000), rules = txt(b.requirements, 1000);
  const starts = dateOrNull(b.starts), ends = dateOrNull(b.ends);
  if (starts && ends && starts > ends) fail(400, 'The end date must be on or after the start date.');
  const stamp = iso();
  if (b.id) {
    const cid = txt(b.id, 70);
    // Brand/agency accounts cannot provide or change source material: the legacy `assets`
    // column is left untouched and only Clipadds admin source-video uploads are exposed.
    const r = await run(env, `UPDATE campaigns SET brand=?,title=?,category=?,objective=?,rate=?,budget=?,platforms=?,targets=?,description=?,requirements=?,starts=?,ends=?,updated=? WHERE id=? AND owner=? AND status<>'Archived' AND ?>=COALESCE((SELECT SUM(reward) FROM submissions WHERE campaign=? AND status='Approved'),0)`, brand, title, category, objective, rate, budget, ps, ts, desc, rules, starts, ends, stamp, cid, u.id, budget, cid);
    if (!changed(r)) fail(403, 'Campaign not available, archived, or the budget is below rewards already recorded.');
    return;
  }
  const requested = b.mode ?? b.status;
  if (requested != null && !['Draft', 'Active'].includes(requested)) fail(400, 'Invalid campaign status.');
  const status = requested === 'Draft' ? 'Draft' : 'Active';
  if (status === 'Active' && ends && ends < day()) fail(400, 'The end date cannot be in the past for a published campaign. Save it as a draft instead.');
  await run(env, 'INSERT INTO campaigns(id,owner,brand,title,category,objective,rate,budget,platforms,targets,description,requirements,assets,starts,ends,status,funding,moderation,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', id('c'), u.id, brand, title, category, objective, rate, budget, ps, ts, desc, rules, '', starts, ends, status, 'unfunded', 'Normal', day(), stamp);
}

async function setCampaignStatus(env, u, b) {
  need(u, 'agency');
  verified(u, 'launch or manage campaigns');
  const cid = txt(b.id, 70), next = enumValue(b.status, campaignStatuses);
  const c = await one(env, 'SELECT id,status,moderation,ends FROM campaigns WHERE id=? AND owner=?', cid, u.id);
  if (!c) fail(404, 'Campaign not found.');
  if (!(campaignTransitions[c.status] || []).includes(next)) fail(409, 'A ' + c.status.toLowerCase() + ' campaign cannot be moved to ' + next.toLowerCase() + '.');
  if (next === 'Active' && c.moderation === 'Suspended') fail(409, 'This campaign is suspended by Clipadds administration and cannot be published.');
  if (next === 'Active' && c.ends && c.ends < day()) fail(409, 'Extend the end date before publishing; this campaign has already ended.');
  const r = await run(env, 'UPDATE campaigns SET status=?, updated=? WHERE id=? AND owner=? AND status=?', next, iso(), cid, u.id, c.status);
  if (!changed(r)) fail(409, 'The campaign status changed. Refresh and try again.');
}

function normalizePostUrl(raw, platform) {
  let link;
  try { link = new URL(txt(raw, 1500)); } catch { fail(400, 'Enter a valid post URL.'); }
  if (link.protocol !== 'https:' || link.username || link.password || !hosts[platform].some(h => link.hostname === h || link.hostname.endsWith('.' + h))) fail(400, 'Use a secure link from the selected platform.');
  link.hash = '';
  if (platform !== 'YouTube') link.search = '';
  return link.href;
}

async function submitPost(env, u, b) {
  need(u, 'creator');
  verified(u, 'submit posts');
  const cid = txt(b.campaign, 70), d = day();
  const c = await one(env, 'SELECT c.* FROM campaigns c JOIN joins j ON j.campaign_id=c.id WHERE j.user_id=? AND c.id=?', u.id, cid);
  if (!c) fail(403, 'Join the campaign before submitting a post.');
  if (c.status !== 'Active' || c.moderation !== 'Normal') fail(409, 'This campaign is not accepting submissions right now.');
  if ((c.starts && c.starts > d) || (c.ends && c.ends < d)) fail(409, 'This campaign is outside its active date window.');
  if (b.rights !== true) fail(400, 'Confirm that you own the post and have the rights required by the campaign brief.');
  const p = enumValue(b.platform, JSON.parse(c.platforms));
  const views = int(b.views, 0, 1000000000);
  const href = normalizePostUrl(b.url, p);
  const stamp = iso();
  try {
    await run(env, 'INSERT INTO submissions(id,campaign,creator_id,platform,url,views,status,reward,rights_confirmed,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?)', id('s'), cid, u.id, p, href, views, 'Pending', 0, 1, d, stamp);
  } catch (err) {
    if (isUnique(err)) fail(409, 'This post has already been submitted.');
    throw err;
  }
}

// ---------- reviews (transactional + idempotent) ----------
async function reviewSubmission(env, u, b) {
  need(u, 'agency');
  const sid = txt(b.id, 70), decision = enumValue(b.status, ['Approved', 'Rejected']), stamp = iso();
  if (decision === 'Rejected') {
    const reason = txt(b.reason ?? '', 500, 3);
    const results = await batch(env, [
      dbp(env, "UPDATE submissions SET status='Rejected', review_reason=?, reviewed_at=?, reviewed_by=?, updated=? WHERE id=? AND status='Pending' AND campaign IN (SELECT id FROM campaigns WHERE owner=? AND status<>'Archived')", reason, stamp, u.id, stamp, sid, u.id),
      dbp(env, "INSERT INTO submission_reviews(id,submission_id,reviewer_id,decision,views,reward,reason,created) SELECT ?, s.id, ?, 'Rejected', 0, 0, ?, ? FROM submissions s WHERE s.id=? AND s.status='Rejected' AND s.reviewed_at=? AND s.reviewed_by=? AND NOT EXISTS (SELECT 1 FROM submission_reviews r WHERE r.submission_id=s.id)", id('sr'), u.id, reason, stamp, sid, stamp, u.id),
      dbp(env, "INSERT INTO notifications(id,user_id,title,body,link,read,created) SELECT ?, s.creator_id, 'Submission not approved', ?, '#app/submissions', 0, ? FROM submissions s WHERE s.id=? AND s.status='Rejected' AND s.reviewed_at=? AND s.reviewed_by=?", id('n'), 'Reason: ' + reason, stamp, sid, stamp, u.id)
    ]);
    if (!changed(results[0])) fail(409, 'Submission is unavailable, already reviewed, or belongs to another agency.');
    return;
  }
  const v = int(b.views, 0, 1000000000);
  const note = optText(b.reason, 500);
  const info = await one(env, 'SELECT c.rate, c.title, c.moderation, c.status, s.status AS submission_status FROM submissions s JOIN campaigns c ON c.id=s.campaign WHERE s.id=? AND c.owner=?', sid, u.id);
  if (!info || info.submission_status !== 'Pending') fail(409, 'This submission has already been reviewed or is not available.');
  if (info.moderation !== 'Normal') fail(409, 'This campaign is suspended by Clipadds administration. It cannot record new rewards until restored.');
  if (info.status === 'Archived') fail(409, 'This campaign is archived and cannot record new rewards.');
  const reward = Math.round(v * info.rate / 1000);
  const results = await batch(env, [
    // The UPDATE is the single gate: pending only, owned campaign, not suspended/archived, and within budget.
    dbp(env, `UPDATE submissions SET views=?, reward=CAST(ROUND(?*(SELECT rate FROM campaigns WHERE id=submissions.campaign)/1000.0) AS INTEGER), status='Approved', approved_at=?, reviewed_at=?, reviewed_by=?, review_reason=?, updated=? WHERE id=? AND status='Pending' AND EXISTS (SELECT 1 FROM campaigns c WHERE c.id=submissions.campaign AND c.owner=? AND c.status<>'Archived' AND c.moderation='Normal' AND CAST(ROUND(?*c.rate/1000.0) AS INTEGER)+COALESCE((SELECT SUM(s.reward) FROM submissions s WHERE s.campaign=c.id AND s.status='Approved'),0)<=c.budget)`, v, v, day(), stamp, u.id, note, stamp, sid, u.id, v),
    dbp(env, "INSERT INTO submission_reviews(id,submission_id,reviewer_id,decision,views,reward,reason,created) SELECT ?, s.id, ?, 'Approved', s.views, s.reward, ?, ? FROM submissions s WHERE s.id=? AND s.status='Approved' AND s.reviewed_at=? AND s.reviewed_by=? AND s.reward=? AND NOT EXISTS (SELECT 1 FROM submission_reviews r WHERE r.submission_id=s.id)", id('sr'), u.id, note, stamp, sid, stamp, u.id, reward),
    dbp(env, "INSERT INTO ledger_entries(id,user_id,type,amount,currency,ref_id,note,created) SELECT ?, s.creator_id, 'reward', s.reward, 'USD', s.id, 'Approved reward', ? FROM submissions s WHERE s.id=? AND s.status='Approved' AND s.reviewed_at=? AND s.reviewed_by=? AND s.reward=? AND s.reward>0 AND NOT EXISTS (SELECT 1 FROM ledger_entries l WHERE l.type='reward' AND l.ref_id=s.id)", id('le'), stamp, sid, stamp, u.id, reward),
    dbp(env, "INSERT INTO notifications(id,user_id,title,body,link,read,created) SELECT ?, s.creator_id, 'Submission approved', ?, '#app/earnings', 0, ? FROM submissions s WHERE s.id=? AND s.status='Approved' AND s.reviewed_at=? AND s.reviewed_by=? AND s.reward=?", id('n'), 'Eligible views recorded: ' + v + '. Reward recorded: $' + reward + '.', stamp, sid, stamp, u.id, reward)
  ]);
  if (!changed(results[0])) fail(409, 'This submission could not be approved. It may have already been reviewed, belong to another agency, sit in a suspended or archived campaign, or exceed the remaining campaign budget.');
}

// ---------- payouts (creator requests; ledger-backed holds) ----------
async function requestPayout(env, u, b) {
  need(u, 'creator');
  verified(u, 'request payouts');
  const amount = int(b.amount, 1, 100000000), pid = id('CL'), d = day(), stamp = iso();
  const results = await batch(env, [
    dbp(env, `INSERT INTO payouts(id,user_id,amount,status,created,updated) SELECT ?,?,?,'Requested',?,? WHERE ?<=COALESCE((SELECT ${ledgerSum} FROM ledger_entries WHERE user_id=?),0)`, pid, u.id, amount, d, stamp, amount, u.id),
    dbp(env, "INSERT INTO ledger_entries(id,user_id,type,amount,currency,ref_id,note,created) SELECT ?, p.user_id, 'payout_requested', p.amount, 'USD', p.id, 'Payout requested', ? FROM payouts p WHERE p.id=? AND NOT EXISTS (SELECT 1 FROM ledger_entries l WHERE l.type='payout_requested' AND l.ref_id=p.id)", id('le'), stamp, pid)
  ]);
  if (!changed(results[0])) fail(409, 'Requested amount exceeds your recorded available balance.');
}

// ---------- administrator (site owner) actions ----------
async function adminAction(req, env, b) {
  const actor = owner(req, env);
  const action = txt(b.action, 40), tid = txt(b.id, 70), reason = optText(b.reason, 500), ref = optText(b.ref, 120), stamp = iso();
  const requireReason = () => { if (reason.length < 3) fail(400, 'Enter a reason of at least 3 characters.'); };

  if (action === 'campaign.suspend') {
    requireReason();
    const results = await batch(env, [
      dbp(env, "UPDATE campaigns SET moderation='Suspended', moderation_note=?, updated=? WHERE id=? AND moderation<>'Suspended'", reason, stamp, tid),
      dbp(env, "INSERT INTO audit_logs(id,actor,action,target_type,target_id,detail,created) SELECT ?,?,'campaign.suspend','campaign',c.id,?,? FROM campaigns c WHERE c.id=? AND c.moderation='Suspended' AND c.updated=?", id('a'), actor, 'Reason: ' + reason, stamp, tid, stamp),
      dbp(env, "INSERT INTO notifications(id,user_id,title,body,link,read,created) SELECT ?, c.owner, 'Campaign suspended by Clipadds', ?, '#app/manage', 0, ? FROM campaigns c WHERE c.id=? AND c.moderation='Suspended' AND c.updated=?", id('n'), 'Joins, submissions and reward approvals are blocked until restored. Reason: ' + reason, stamp, tid, stamp)
    ]);
    if (!changed(results[0])) fail(409, 'Campaign not found or already suspended.');
    return { ok: true };
  }
  if (action === 'campaign.restore') {
    requireReason();
    const results = await batch(env, [
      dbp(env, "UPDATE campaigns SET moderation='Normal', moderation_note='', updated=? WHERE id=? AND moderation='Suspended'", stamp, tid),
      dbp(env, "INSERT INTO audit_logs(id,actor,action,target_type,target_id,detail,created) SELECT ?,?,'campaign.restore','campaign',c.id,?,? FROM campaigns c WHERE c.id=? AND c.moderation='Normal' AND c.updated=?", id('a'), actor, 'Reason: ' + reason, stamp, tid, stamp),
      dbp(env, "INSERT INTO notifications(id,user_id,title,body,link,read,created) SELECT ?, c.owner, 'Campaign restored by Clipadds', ?, '#app/manage', 0, ? FROM campaigns c WHERE c.id=? AND c.moderation='Normal' AND c.updated=?", id('n'), 'Reason: ' + reason, stamp, tid, stamp)
    ]);
    if (!changed(results[0])) fail(409, 'Campaign not found or not suspended.');
    return { ok: true };
  }
  if (action === 'submission.flag' || action === 'submission.unflag') {
    const flag = action === 'submission.flag';
    if (flag) requireReason();
    const value = flag ? reason : '';
    const results = await batch(env, [
      dbp(env, 'UPDATE submissions SET admin_flag=?, updated=? WHERE id=? AND admin_flag<>?', value, stamp, tid, value),
      dbp(env, "INSERT INTO audit_logs(id,actor,action,target_type,target_id,detail,created) SELECT ?,?,?,'submission',s.id,?,? FROM submissions s WHERE s.id=? AND s.admin_flag=? AND s.updated=?", id('a'), actor, action, flag ? 'Reason: ' + reason : 'Flag cleared', stamp, tid, value, stamp)
    ]);
    if (!changed(results[0])) fail(409, flag ? 'Submission not found or already flagged.' : 'Submission not found or not flagged.');
    return { ok: true };
  }
  if (action === 'user.suspend') {
    requireReason();
    const results = await batch(env, [
      dbp(env, "UPDATE users SET status='Suspended', updated=? WHERE id=? AND status='Active'", stamp, tid),
      dbp(env, 'DELETE FROM sessions WHERE user_id=?', tid),
      dbp(env, "DELETE FROM auth_tokens WHERE user_id=? AND used=0", tid),
      dbp(env, "INSERT INTO audit_logs(id,actor,action,target_type,target_id,detail,created) SELECT ?,?,'user.suspend','user',u.id,?,? FROM users u WHERE u.id=? AND u.status='Suspended' AND u.updated=?", id('a'), actor, 'Reason: ' + reason, stamp, tid, stamp)
    ]);
    if (!changed(results[0])) fail(409, 'Account not found or already suspended.');
    return { ok: true };
  }
  if (action === 'user.restore') {
    requireReason();
    const results = await batch(env, [
      dbp(env, "UPDATE users SET status='Active', updated=? WHERE id=? AND status='Suspended'", stamp, tid),
      dbp(env, "INSERT INTO audit_logs(id,actor,action,target_type,target_id,detail,created) SELECT ?,?,'user.restore','user',u.id,?,? FROM users u WHERE u.id=? AND u.status='Active' AND u.updated=?", id('a'), actor, 'Reason: ' + reason, stamp, tid, stamp)
    ]);
    if (!changed(results[0])) fail(409, 'Account not found or not suspended.');
    return { ok: true };
  }
  if (action === 'payout.approve') {
    const note = optText(b.note ?? b.reason, 300);
    const results = await batch(env, [
      dbp(env, "UPDATE payouts SET status='Approved', updated=?, processed_by=?, processed_at=?, note=CASE WHEN ?<>'' THEN ? ELSE note END WHERE id=? AND status='Requested'", stamp, actor, stamp, note, note, tid),
      dbp(env, "INSERT INTO audit_logs(id,actor,action,target_type,target_id,detail,created) SELECT ?,?,'payout.approve','payout',p.id,'Approved for manual transfer' || CASE WHEN ?<>'' THEN ' · ' || ? ELSE '' END,? FROM payouts p WHERE p.id=? AND p.status='Approved' AND p.updated=? AND p.processed_at=?", id('a'), actor, note, note, stamp, tid, stamp, stamp),
      dbp(env, "INSERT INTO notifications(id,user_id,title,body,link,read,created) SELECT ?, p.user_id, 'Payout request approved', 'Your payout request was approved for manual transfer. No funds have been sent yet.', '#app/earnings', 0, ? FROM payouts p WHERE p.id=? AND p.status='Approved' AND p.updated=? AND p.processed_at=?", id('n'), stamp, tid, stamp, stamp)
    ]);
    if (!changed(results[0])) fail(409, 'Payout request not found or not in Requested status.');
    return { ok: true };
  }
  if (action === 'payout.reject') {
    requireReason();
    const results = await batch(env, [
      dbp(env, "UPDATE payouts SET status='Rejected', note=?, updated=?, processed_by=?, processed_at=? WHERE id=? AND status IN ('Requested','Approved')", reason, stamp, actor, stamp, tid),
      dbp(env, "INSERT INTO ledger_entries(id,user_id,type,amount,currency,ref_id,note,created) SELECT ?, p.user_id, 'payout_rejected', p.amount, 'USD', p.id, ?, ? FROM payouts p WHERE p.id=? AND p.status='Rejected' AND p.processed_at=? AND p.processed_by=? AND NOT EXISTS (SELECT 1 FROM ledger_entries l WHERE l.type='payout_rejected' AND l.ref_id=p.id)", id('le'), 'Payout request rejected', stamp, tid, stamp, actor),
      dbp(env, "INSERT INTO audit_logs(id,actor,action,target_type,target_id,detail,created) SELECT ?,?,'payout.reject','payout',p.id,?,? FROM payouts p WHERE p.id=? AND p.status='Rejected' AND p.processed_at=? AND p.processed_by=?", id('a'), actor, 'Reason: ' + reason, stamp, tid, stamp, actor),
      dbp(env, "INSERT INTO notifications(id,user_id,title,body,link,read,created) SELECT ?, p.user_id, 'Payout request rejected', ?, '#app/earnings', 0, ? FROM payouts p WHERE p.id=? AND p.status='Rejected' AND p.processed_at=? AND p.processed_by=?", id('n'), 'Reason: ' + reason + '. The held amount is available again.', stamp, tid, stamp, actor)
    ]);
    if (!changed(results[0])) fail(409, 'Payout request not found or already completed/rejected.');
    return { ok: true };
  }
  if (action === 'payout.mark_paid') {
    if (ref.length < 5) fail(400, 'Enter the manual transfer reference (at least 5 characters).');
    const results = await batch(env, [
      dbp(env, "UPDATE payouts SET status='Paid', note=CASE WHEN note<>'' THEN note || ' · Transfer ref: ' || ? ELSE 'Transfer ref: ' || ? END, updated=?, processed_by=?, processed_at=? WHERE id=? AND status='Approved'", ref, ref, stamp, actor, stamp, tid),
      dbp(env, "INSERT INTO ledger_entries(id,user_id,type,amount,currency,ref_id,note,created) SELECT ?, p.user_id, 'payout_paid', p.amount, 'USD', p.id, ?, ? FROM payouts p WHERE p.id=? AND p.status='Paid' AND p.processed_at=? AND p.processed_by=? AND NOT EXISTS (SELECT 1 FROM ledger_entries l WHERE l.type='payout_paid' AND l.ref_id=p.id)", id('le'), 'Manual transfer ref: ' + ref, stamp, tid, stamp, actor),
      dbp(env, "INSERT INTO audit_logs(id,actor,action,target_type,target_id,detail,created) SELECT ?,?,'payout.mark_paid','payout',p.id,?,? FROM payouts p WHERE p.id=? AND p.status='Paid' AND p.processed_at=? AND p.processed_by=?", id('a'), actor, 'Manual transfer recorded. Reference: ' + ref, stamp, tid, stamp, actor),
      dbp(env, "INSERT INTO notifications(id,user_id,title,body,link,read,created) SELECT ?, p.user_id, 'Payout marked as paid', ?, '#app/earnings', 0, ? FROM payouts p WHERE p.id=? AND p.status='Paid' AND p.processed_at=? AND p.processed_by=?", id('n'), 'A manual transfer was recorded as completed. Transfer reference: ' + ref + '.', stamp, tid, stamp, actor)
    ]);
    if (!changed(results[0])) fail(409, 'Only an approved payout request can be marked as paid.');
    return { ok: true };
  }
  if (action === 'campaign.video_upload_url') {
    const c = await one(env, 'SELECT id FROM campaigns WHERE id=?', tid);
    if (!c) fail(404, 'Campaign not found.');
    if (!/^[A-Za-z0-9_-]+$/.test(tid)) fail(400, 'Invalid campaign id.');
    const ct = String(b.contentType || '').split(';')[0].trim().toLowerCase();
    const ext = videoTypes[ct];
    if (!ext) fail(400, 'Choose an MP4, WebM, MOV or M4V video file.');
    const max = videoMaxBytes(env);
    const size = Number(b.size);
    if (!Number.isSafeInteger(size) || size < 1 || size > max) fail(400, 'The video must be ' + Math.round(max / (1024 * 1024)) + ' MB or smaller.');
    const bucket = videoBucket(env);
    const objectPath = 'c/' + tid + '/' + rand(16) + '.' + ext;
    const signed = await createVideoUploadUrl(env, bucket, objectPath);
    return { ok: true, bucket, maxBytes: max, apikey: String(env.SUPABASE_ANON_KEY || '').trim(), ...signed };
  }
  if (action === 'campaign.video_confirm') {
    const path = typeof b.path === 'string' ? b.path.trim() : '';
    const expected = new RegExp('^c/' + tid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/[a-f0-9]{32}\\.(?:mp4|webm|mov|m4v)$');
    if (!expected.test(path)) fail(400, 'Invalid video upload path.');
    const c = await one(env, 'SELECT id, source_video FROM campaigns WHERE id=?', tid);
    if (!c) fail(404, 'Campaign not found.');
    const results = await batch(env, [
      dbp(env, 'UPDATE campaigns SET source_video=?, updated=? WHERE id=?', path, stamp, tid),
      dbp(env, "INSERT INTO audit_logs(id,actor,action,target_type,target_id,detail,created) SELECT ?,?,'campaign.video_attach','campaign',c.id,?,? FROM campaigns c WHERE c.id=? AND c.source_video=? AND c.updated=?", id('a'), actor, 'Source video uploaded: ' + path, stamp, tid, path, stamp)
    ]);
    if (!changed(results[0])) fail(404, 'Campaign not found.');
    if (c.source_video && c.source_video !== path) await deleteVideoObject(env, c.source_video);
    return { ok: true, sourceVideoUrl: videoPublicUrl(env, path) };
  }
  if (action === 'campaign.video_remove') {
    const c = await one(env, 'SELECT id, source_video FROM campaigns WHERE id=?', tid);
    if (!c) fail(404, 'Campaign not found.');
    if (!c.source_video) fail(409, 'This campaign has no source video.');
    const results = await batch(env, [
      dbp(env, "UPDATE campaigns SET source_video='', updated=? WHERE id=? AND source_video<>''", stamp, tid),
      dbp(env, "INSERT INTO audit_logs(id,actor,action,target_type,target_id,detail,created) SELECT ?,?,'campaign.video_remove','campaign',c.id,?,? FROM campaigns c WHERE c.id=? AND c.source_video='' AND c.updated=?", id('a'), actor, 'Source video removed', stamp, tid, stamp)
    ]);
    if (!changed(results[0])) fail(409, 'This campaign has no source video.');
    await deleteVideoObject(env, c.source_video);
    return { ok: true };
  }
  fail(400, 'Unknown admin action.');
}

// ---------- admin listings (search, filter, pagination) ----------
const adminSections = {
  users: {
    from: 'users t LEFT JOIN google_identities gi ON gi.user_id=t.id LEFT JOIN google_profiles gp ON gp.user_id=t.id',
    select: "t.id, t.name, t.email, t.role, t.email_verified AS emailVerified, t.status, t.created, t.updated, COALESCE(gp.mobile, '') AS mobile, CASE WHEN gp.user_id IS NOT NULL THEN 'Google' WHEN gi.user_id IS NOT NULL THEN 'Google + Password' ELSE 'Password' END AS signInMethod, gi.created AS googleLinkedAt, t.last_login AS lastLogin",
    search: "(t.name || ' ' || t.email || ' ' || COALESCE(gp.mobile, ''))", filters: { status: ['Active', 'Suspended'], role: ['creator', 'agency'] }, order: 't.created DESC, t.rowid DESC'
  },
  campaigns: {
    from: 'campaigns t JOIN users u ON u.id = t.owner',
    select: "t.id, t.brand, t.title, t.category, t.status, t.moderation, t.moderation_note AS moderationNote, t.budget, t.rate, t.funding, t.source_video AS sourceVideo, u.email AS ownerEmail, (SELECT COALESCE(SUM(s.reward),0) FROM submissions s WHERE s.campaign=t.id AND s.status='Approved') AS spent, t.created, t.updated",
    search: "(t.title || ' ' || t.brand || ' ' || u.email)", filters: { status: campaignStatuses, moderation: ['Normal', 'Suspended'] }, order: 't.created DESC, t.rowid DESC'
  },
  submissions: {
    from: 'submissions t JOIN users u ON u.id = t.creator_id JOIN campaigns c ON c.id = t.campaign',
    select: "t.id, t.campaign, c.title AS campaignTitle, t.platform, t.url, t.views, t.reward, t.status, t.review_reason AS reason, t.admin_flag AS adminFlag, t.created, t.reviewed_at AS reviewedAt, u.email AS creatorEmail, t.creator_id AS creatorId",
    search: "(t.url || ' ' || u.email || ' ' || c.title)", filters: { status: ['Pending', 'Approved', 'Rejected'], flagged: ['1'] }, order: 't.created DESC, t.rowid DESC'
  },
  payouts: {
    from: 'payouts t JOIN users u ON u.id = t.user_id',
    select: 't.id, t.user_id AS userId, u.email AS creatorEmail, t.amount, t.status, t.note, t.created, t.updated, t.processed_at AS processedAt, t.processed_by AS processedBy',
    search: "(t.id || ' ' || u.email)", filters: { status: payoutStatuses }, order: 't.created DESC, t.rowid DESC'
  },
  inquiries: {
    from: 'inquiries t', select: 't.id, t.name, t.email, t.brand, t.type, t.budget, t.message, t.created',
    search: "(t.name || ' ' || t.email || ' ' || t.brand || ' ' || t.message)", filters: { type: [...cats, 'Not sure yet'] }, order: 't.created DESC, t.rowid DESC'
  },
  audit: {
    from: 'audit_logs t', select: 't.id, t.actor, t.action, t.target_type AS targetType, t.target_id AS targetId, t.detail, t.created',
    search: "(t.actor || ' ' || t.action || ' ' || t.target_id || ' ' || t.detail)", filters: {}, order: 't.created DESC, t.rowid DESC'
  }
};

async function adminList(env, url) {
  const section = url.searchParams.get('section');
  if (!section) {
    // Legacy combined response (no query parameters), kept for compatibility with older admin clients.
    const [users, campaigns, submissions, payouts, inquiries] = await Promise.all([
      all(env, 'SELECT name,email,role,created FROM users ORDER BY created DESC, rowid DESC LIMIT 500'),
      all(env, 'SELECT c.brand,c.title,c.status,c.budget,u.email AS owner_email FROM campaigns c JOIN users u ON u.id=c.owner ORDER BY c.created DESC LIMIT 500'),
      all(env, 'SELECT s.url,s.views,s.reward,s.status,u.email AS creator_email FROM submissions s JOIN users u ON u.id=s.creator_id ORDER BY s.created DESC LIMIT 500'),
      all(env, 'SELECT p.amount,p.status,p.created,u.email FROM payouts p JOIN users u ON u.id=p.user_id ORDER BY p.created DESC LIMIT 500'),
      all(env, 'SELECT * FROM inquiries ORDER BY created DESC, rowid DESC LIMIT 500')
    ]);
    return { users, campaigns, submissions, payouts, inquiries };
  }
  if (section === 'overview') {
    const q = async sql => Number((await one(env, sql))?.n || 0);
    return {
      section,
      stats: {
        users: await q('SELECT COUNT(*) AS n FROM users'), creators: await q("SELECT COUNT(*) AS n FROM users WHERE role='creator'"), agencies: await q("SELECT COUNT(*) AS n FROM users WHERE role='agency'"),
        suspendedUsers: await q("SELECT COUNT(*) AS n FROM users WHERE status='Suspended'"),
        campaigns: await q('SELECT COUNT(*) AS n FROM campaigns'), activeCampaigns: await q("SELECT COUNT(*) AS n FROM campaigns WHERE status='Active' AND moderation='Normal'"), suspendedCampaigns: await q("SELECT COUNT(*) AS n FROM campaigns WHERE moderation='Suspended'"),
        submissions: await q('SELECT COUNT(*) AS n FROM submissions'), pendingSubmissions: await q("SELECT COUNT(*) AS n FROM submissions WHERE status='Pending'"), flaggedSubmissions: await q("SELECT COUNT(*) AS n FROM submissions WHERE admin_flag<>''"),
        payouts: await q('SELECT COUNT(*) AS n FROM payouts'), openPayouts: await q("SELECT COUNT(*) AS n FROM payouts WHERE status IN ('Requested','Approved')"), paidPayouts: await q("SELECT COUNT(*) AS n FROM payouts WHERE status='Paid'"),
        inquiries: await q('SELECT COUNT(*) AS n FROM inquiries'), auditEntries: await q('SELECT COUNT(*) AS n FROM audit_logs'),
        recordedRewards: await q("SELECT COALESCE(SUM(amount),0) AS n FROM ledger_entries WHERE type='reward'"), paidAmount: await q("SELECT COALESCE(SUM(amount),0) AS n FROM ledger_entries WHERE type='payout_paid'"),
        campaignBudgets: await q('SELECT COALESCE(SUM(budget),0) AS n FROM campaigns')
      }
    };
  }
  const cfg = adminSections[section];
  if (!cfg) fail(400, 'Unknown admin section.');
  const page = Math.min(100000, Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1));
  const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '20', 10) || 20));
  const where = [], args = [];
  const text = (url.searchParams.get('q') || '').trim().slice(0, 80).toLowerCase();
  if (text) { where.push('instr(lower(' + cfg.search + '), ?) > 0'); args.push(text); }
  for (const [key, allowed] of Object.entries(cfg.filters)) {
    const value = url.searchParams.get(key);
    if (value === null || value === '') continue;
    enumValue(value, allowed);
    if (key === 'flagged' && section === 'submissions') {
      where.push("t.admin_flag<>''");
    } else {
      where.push('t.' + key + '=?');
      args.push(value);
    }
  }
  const clause = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const total = Number((await one(env, 'SELECT COUNT(*) AS n FROM ' + cfg.from + clause, ...args))?.n || 0);
  const items = await all(env, 'SELECT ' + cfg.select + ' FROM ' + cfg.from + clause + ' ORDER BY ' + cfg.order + ' LIMIT ? OFFSET ?', ...args, limit, (page - 1) * limit);
  if (section === 'campaigns') for (const item of items) item.sourceVideoUrl = videoPublicUrl(env, item.sourceVideo || '');
  return { section, items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
}

const google = googleAuth({ one, run, batch, dbp, digest, rand, now, iso, id, fail, json, user, passwordHash, equals, session, cookie, limit, ipOf, txt, email, isUnique, sendOtpEmail });

// ---------- API router ----------
async function api(req, env, url) {
  const path = url.pathname.slice(5);
  if (req.method === 'GET') {
    if (path === 'auth/google/callback') return google.finish(req, env, url);
    if (path === 'auth/google/profile') return google.profile(req, env);
    if (path === 'auth/google/otp') return google.otpStatus(req, env);
    if (path === 'state') return json(await state(req, env));
    if (path === 'admin') { owner(req, env); return json(await adminList(env, url)); }
    fail(405, 'Method not allowed.');
  }
  if (req.method !== 'POST') fail(405, 'Method not allowed.');
  if (req.headers.get('origin') !== url.origin) fail(403, 'Request origin not allowed.');
  const b = await body(req);

  if (path === 'auth/google/start') return google.start(req, env, b);
  if (path === 'auth/google/complete') return google.complete(req, env, b);
  if (path === 'auth/google/otp/verify') return google.verifyOtp(req, env, b);
  if (path === 'auth/google/otp/resend') return google.resendOtp(req, env);

  if (path === 'register' || path === 'login') return auth(req, env, path, b);
  if (path === 'login/otp/verify') return verifyLoginOtp(req, env, b);
  if (path === 'login/otp/resend') return resendLoginOtp(req, env, b);
  if (path === 'logout') {
    const t = tokenFrom(req);
    if (t) await run(env, 'DELETE FROM sessions WHERE token_hash=?', await digest(t));
    return google.cancel(req, env, json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) }));
  }
  if (path === 'inquiry') {
    await limit(env, 'inquiry-ip:' + ipOf(req), 10, 3600);
    await run(env, 'INSERT INTO inquiries(id,name,email,brand,type,budget,message,created) VALUES(?,?,?,?,?,?,?,?)', id('i'), txt(b.name, 80), email(b.email), optText(b.brand, 80), enumValue(b.type, [...cats, 'Not sure yet']), b.budget === '' || b.budget == null ? null : int(Number(b.budget), 0, 100000000), txt(b.message, 1500), day());
    return json({ ok: true });
  }
  if (path === 'verify/confirm') { await limit(env, 'verify-ip:' + ipOf(req), 20, 900); return json(await confirmVerify(env, b)); }
  if (path === 'password/forgot') return json(await forgotPassword(req, env, b));
  if (path === 'password/reset') return json(await resetPassword(req, env, b));
  if (path === 'admin/action') return json(await adminAction(req, env, b));

  const u = await user(req, env);
  await limit(env, 'write:' + u.id, 150, 60);

  if (path === 'profile') {
    await run(env, 'UPDATE users SET name=?, creator_handle=?, updated=? WHERE id=?', txt(b.name, 60), optText(b.handle, 80), iso(), u.id);
  } else if (path === 'verify/resend') {
    return json(await resendVerify(env, u));
  } else if (path === 'notifications/read') {
    if (b.id) await run(env, 'UPDATE notifications SET read=1 WHERE id=? AND user_id=?', txt(b.id, 80), u.id);
    else await run(env, 'UPDATE notifications SET read=1 WHERE user_id=? AND read=0', u.id);
  } else if (path === 'campaign') {
    await saveCampaign(env, u, b);
  } else if (path === 'campaign/status') {
    await setCampaignStatus(env, u, b);
  } else if (path === 'toggle') {
    need(u, 'agency'); verified(u, 'launch or manage campaigns');
    const r = await run(env, "UPDATE campaigns SET status=CASE status WHEN 'Active' THEN 'Paused' ELSE 'Active' END, updated=? WHERE id=? AND owner=? AND status IN ('Active','Paused') AND moderation='Normal'", iso(), txt(b.id, 70), u.id);
    if (!changed(r)) fail(404, 'Campaign not found or not open for pausing/resuming.');
  } else if (path === 'join') {
    need(u, 'creator'); verified(u, 'join campaigns');
    const cid = txt(b.id, 70), d = day();
    const r = await run(env, "INSERT OR IGNORE INTO joins(user_id,campaign_id) SELECT ?,id FROM campaigns WHERE id=? AND status='Active' AND moderation='Normal' AND (starts IS NULL OR starts<=?) AND (ends IS NULL OR ends>=?)", u.id, cid, d, d);
    if (!changed(r) && !(await one(env, 'SELECT 1 AS x FROM joins WHERE user_id=? AND campaign_id=?', u.id, cid))) fail(404, 'Campaign is not open for new creators.');
  } else if (path === 'leave') {
    need(u, 'creator');
    await run(env, 'DELETE FROM joins WHERE user_id=? AND campaign_id=?', u.id, txt(b.id, 70));
  } else if (path === 'submit') {
    await submitPost(env, u, b);
  } else if (path === 'review') {
    await reviewSubmission(env, u, b);
  } else if (path === 'payout') {
    await requestPayout(env, u, b);
  } else {
    fail(404, 'Not found.');
  }
  return json({ ok: true });
}

// Static assets are served by Cloudflare's ASSETS binding in the hosted deployment and by
// scripts/dev.mjs locally.
const assetResponse = (path) => {
  const a = ASSETS[path];
  if (!a) return new Response('Not found', { status: 404 });
  const [type, data] = a;
  return new Response(Uint8Array.from(atob(data), c => c.charCodeAt(0)), { headers: { 'Content-Type': type, 'Cache-Control': path === '/index.html' ? 'no-cache' : 'public, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'SAMEORIGIN' } });
};

export default {
  async fetch(req, env) {
    try {
      const url = new URL(req.url);
      if (url.pathname.startsWith('/api/')) return await api(req, env, url);
      if (!['GET', 'HEAD'].includes(req.method)) return new Response('Method not allowed', { status: 405 });
      const pageRoutes = { '/': '/index.html', '/admin': '/admin.html', '/terms': '/terms.html', '/privacy': '/privacy.html' };
      return assetResponse(pageRoutes[url.pathname] || url.pathname);
    } catch (e) {
      if (!e.status) console.error('Clipadds request error:', String(e.message));
      const diagnostic = !e.status && req.headers.get('oai-authenticated-user-email') ? { diagnostic: String(e.message), code: e.code || '' } : {};
      return json({ error: e.status ? e.message : 'Something went wrong. Please try again.', ...diagnostic }, e.status || 500);
    }
  }
};
