'use strict';
/* Browser-local fallback API for static deployments (for example a Vercel static host
   without the Node/Worker API). When /api/* is unavailable, app.js sends requests here
   and accounts/campaigns are stored in this browser's localStorage. When a real API is
   reachable, this file is never used. */

(function () {
  const DB_KEY = 'clipadds_local_db_v2';
  const SESSION_KEY = 'clipadds_local_session_v2';
  const cats = ['Clipping', 'Logo', 'UGC', 'Music'];
  const roles = ['creator', 'agency'];
  const platforms = ['Instagram', 'YouTube', 'TikTok', 'X'];
  const markets = ['US', 'CA', 'BR', 'GB', 'DE', 'FR', 'AE', 'IN', 'SG', 'AU'];
  const campaignStatuses = ['Draft', 'Active', 'Paused', 'Closed', 'Archived'];
  const campaignTransitions = { Draft: ['Active', 'Archived'], Active: ['Paused', 'Closed'], Paused: ['Active', 'Closed'], Closed: ['Archived'], Archived: [] };
  const hosts = { Instagram: ['instagram.com'], YouTube: ['youtube.com', 'youtu.be'], TikTok: ['tiktok.com'], X: ['x.com', 'twitter.com'] };

  const day = () => new Date().toISOString().slice(0, 10);
  const iso = () => new Date().toISOString();
  const now = () => Math.floor(Date.now() / 1000);
  const uid = p => p + '_' + (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : Date.now().toString(36) + '_' + Math.random().toString(36).slice(2));
  const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };

  function randHex(bytes = 32) {
    const arr = new Uint8Array(bytes);
    if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(arr);
    else for (let i = 0; i < bytes; i++) arr[i] = Math.floor(Math.random() * 256);
    return Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
  }

  async function passwordHash(password, salt) {
    const input = salt + ':' + password;
    if (globalThis.crypto?.subtle) {
      const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
      return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
    }
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) h = Math.imul(h ^ input.charCodeAt(i), 16777619) >>> 0;
    return h.toString(16).padStart(8, '0') + input.length.toString(16);
  }

  const empty = () => ({ users: [], sessions: [], authTokens: [], campaigns: [], joins: [], submissions: [], payouts: [], ledgerEntries: [], notifications: [], inquiries: [] });
  let memoryDb = null;
  let memorySession = '';

  function load() {
    try {
      const raw = window.localStorage.getItem(DB_KEY);
      if (!raw) return memoryDb || empty();
      const parsed = JSON.parse(raw);
      const db = Object.assign(empty(), parsed || {});
      memoryDb = db;
      return db;
    } catch {
      return memoryDb || empty();
    }
  }
  function save(db) {
    memoryDb = db;
    try { window.localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch { /* storage unavailable: keep memory copy */ }
  }
  function getToken() {
    try { return window.localStorage.getItem(SESSION_KEY) || memorySession || ''; } catch { return memorySession || ''; }
  }
  function setToken(token) {
    memorySession = token || '';
    try {
      if (token) window.localStorage.setItem(SESSION_KEY, token);
      else window.localStorage.removeItem(SESSION_KEY);
    } catch { /* ignore */ }
  }

  // ---------- validation ----------
  const txt = (v, max, min = 1) => {
    if (typeof v !== 'string' || v.trim().length < min || v.trim().length > max) fail(400, 'Check the form fields.');
    return v.trim();
  };
  const optText = (v, max) => txt(v ?? '', max, 0);
  const int = (v, min, max) => { if (!Number.isSafeInteger(v) || v < min || v > max) fail(400, 'Invalid number.'); return v; };
  const email = v => {
    const s = txt(v, 120).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) fail(400, 'Enter a valid email.');
    return s;
  };
  const enumValue = (v, ls) => { if (!ls.includes(v)) fail(400, 'Invalid selection.'); return v; };
  const list = (v, ls, min = 0) => {
    if (!Array.isArray(v) || v.length < min || v.length > ls.length || new Set(v).size !== v.length || v.some(x => !ls.includes(x))) fail(400, 'Invalid selection.');
    return [...v];
  };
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

  // ---------- sessions & tokens ----------
  function currentUser(db, required = true) {
    const token = getToken();
    const s = token ? db.sessions.find(x => x.token === token && x.expires > now()) : null;
    const u = s ? db.users.find(x => x.id === s.userId && x.status === 'Active') : null;
    if (!u && required) fail(401, 'Sign in to continue.');
    return u || null;
  }
  function newSession(db, user) {
    const token = randHex(32);
    db.sessions.push({ token, userId: user.id, expires: now() + 604800 });
    setToken(token);
    return token;
  }
  function issueToken(db, userId, kind, ttlSeconds) {
    const token = randHex(32);
    db.authTokens.push({ token, userId, kind, expires: now() + ttlSeconds, used: false, created: iso() });
    return token;
  }
  const need = (u, role) => { if (u.role !== role) fail(403, 'This action is restricted to the ' + role + ' workspace.'); };
  const verified = (u, what) => { if (!u.email_verified) fail(403, 'Verify your email address to ' + what + '.'); };
  const publicUser = u => ({ id: u.id, email: u.email, name: u.name, role: u.role, creatorHandle: u.creator_handle, emailVerified: !!u.email_verified });

  // ---------- wallet / budgets ----------
  const spentFor = (db, campaignId) => db.submissions
    .filter(s => s.campaign === campaignId && s.status === 'Approved')
    .reduce((a, s) => a + (Number(s.reward) || 0), 0);

  function walletFor(db, userId) {
    const mine = db.ledgerEntries.filter(e => e.user_id === userId);
    const sum = type => mine.filter(e => e.type === type).reduce((a, e) => a + (Number(e.amount) || 0), 0);
    const earned = sum('reward');
    const held = sum('payout_requested') - sum('payout_rejected') - sum('payout_paid');
    const paid = sum('payout_paid');
    return { earned, held, paid, available: Math.max(0, earned - held - paid) };
  }

  function campaignOut(db, c) {
    return {
      ...c,
      platforms: [...c.platforms],
      targets: [...c.targets],
      cover: c.brand.slice(0, 11),
      color: '#8a434b',
      spent: spentFor(db, c.id),
      suspended: c.moderation === 'Suspended',
      moderationNote: c.moderation_note || ''
    };
  }

  function buildState(db) {
    const u = currentUser(db, false);
    let cs;
    if (u?.role === 'agency') {
      cs = db.campaigns.filter(c => c.owner === u.id);
    } else if (u?.role === 'creator') {
      cs = db.campaigns.filter(c => (c.moderation === 'Normal' && ['Active', 'Paused', 'Closed'].includes(c.status))
        || db.joins.some(j => j.userId === u.id && j.campaignId === c.id)
        || db.submissions.some(s => s.creator_id === u.id && s.campaign === c.id));
    } else {
      cs = db.campaigns.filter(c => c.status === 'Active' && c.moderation === 'Normal');
    }
    cs = cs.slice().sort((a, b) => String(b.created).localeCompare(String(a.created))).slice(0, 500).map(c => campaignOut(db, c));

    let submissions = [], joined = [], payouts = [], notifications = [];
    let wallet = { earned: 0, held: 0, paid: 0, available: 0, pendingPosts: 0, approvedPosts: 0 };
    if (u) {
      const ownedCampaignIds = new Set(db.campaigns.filter(c => c.owner === u.id).map(c => c.id));
      const mine = u.role === 'agency'
        ? db.submissions.filter(s => ownedCampaignIds.has(s.campaign))
        : db.submissions.filter(s => s.creator_id === u.id);
      submissions = mine.slice().sort((a, b) => String(a.created).localeCompare(String(b.created))).slice(0, 1000).map(s => {
        const creator = db.users.find(x => x.id === s.creator_id);
        return {
          id: s.id, campaign: s.campaign, platform: s.platform, url: s.url, views: s.views, status: s.status,
          reward: s.reward, created: s.created, approvedAt: s.approved_at || null, reason: s.review_reason || '',
          reviewedAt: s.reviewed_at || null, adminFlag: s.admin_flag || '', rightsConfirmed: s.rights_confirmed,
          creator: creator ? creator.name : ''
        };
      });
      notifications = db.notifications.filter(n => n.user_id === u.id).slice().reverse().slice(0, 30)
        .map(n => ({ id: n.id, title: n.title, body: n.body, link: n.link, read: !!n.read, created: n.created }));
      if (u.role === 'creator') {
        joined = db.joins.filter(j => j.userId === u.id).map(j => j.campaignId);
        payouts = db.payouts.filter(p => p.user_id === u.id).map(p => ({
          id: p.id, amount: p.amount, status: p.status, created: p.created, updated: p.updated,
          note: p.note || '', processedAt: p.processed_at || null
        }));
        wallet = Object.assign(walletFor(db, u.id), {
          pendingPosts: mine.filter(s => s.status === 'Pending').length,
          approvedPosts: mine.filter(s => s.status === 'Approved').length
        });
      }
    }
    return {
      authenticated: !!u,
      profile: u ? publicUser(u) : { id: '', name: '', email: '', creatorHandle: '', emailVerified: false },
      role: u?.role || 'creator',
      campaigns: cs,
      joined,
      submissions,
      payouts,
      notifications,
      unread: notifications.filter(n => !n.read).length,
      wallet
    };
  }

  function normalizePostUrl(raw, platform) {
    let link;
    try { link = new URL(txt(raw, 1500)); } catch { fail(400, 'Enter a valid post URL.'); }
    if (link.protocol !== 'https:' || link.username || link.password || !hosts[platform].some(h => link.hostname === h || link.hostname.endsWith('.' + h))) fail(400, 'Use a secure link from the selected platform.');
    link.hash = '';
    if (platform !== 'YouTube') link.search = '';
    return link.href;
  }

  // ---------- handlers ----------
  async function authRegister(db, b) {
    const e = email(b.email), pw = typeof b.password === 'string' ? b.password : '';
    if (pw.length < 12) fail(400, 'Use at least 12 characters for your password.');
    if (pw.length > 128) fail(400, 'Enter your password.');
    const name = txt(b.name, 60), role = enumValue(b.role, roles);
    if (db.users.some(u => u.email === e)) fail(409, 'An account already exists for this email. Sign in instead.');
    const salt = randHex(16), stamp = iso();
    const user = {
      id: uid('u'), email: e, name, creator_handle: '', role,
      password_hash: await passwordHash(pw, salt), salt,
      email_verified: false, status: 'Active', created: day(), updated: stamp
    };
    db.users.push(user);
    const vt = issueToken(db, user.id, 'verify', 86400);
    newSession(db, user);
    save(db);
    return { ok: true, verificationRequired: true, devVerifyLink: '/#/verify/' + vt };
  }

  async function authLogin(db, b) {
    const e = email(b.email), pw = typeof b.password === 'string' ? b.password : '';
    if (pw.length < 1 || pw.length > 128) fail(400, 'Enter your password.');
    const u = db.users.find(x => x.email === e);
    const salt = u ? u.salt : '0'.repeat(32);
    const h = await passwordHash(pw, salt);
    if (!u || u.password_hash !== h) fail(401, 'Incorrect email or password.');
    if (u.status !== 'Active') fail(403, 'This account is suspended. Contact Clipadds support.');
    newSession(db, u);
    save(db);
    return { ok: true };
  }

  function confirmVerify(db, b) {
    const token = token64(b.token);
    const t = now();
    const entry = db.authTokens.find(x => x.token === token && x.kind === 'verify' && !x.used && x.expires > t);
    if (!entry) fail(400, 'This verification link is invalid, already used, or expired.');
    const u = db.users.find(x => x.id === entry.userId);
    if (u) { u.email_verified = true; u.updated = iso(); }
    entry.used = true;
    save(db);
    return { ok: true };
  }

  function forgotPassword(db, b) {
    const e = email(b.email);
    const u = db.users.find(x => x.email === e && x.status === 'Active');
    let link = null;
    if (u) {
      db.authTokens.filter(x => x.userId === u.id && x.kind === 'reset' && !x.used).forEach(x => { x.used = true; });
      link = '/#/reset/' + issueToken(db, u.id, 'reset', 3600);
      save(db);
    }
    return { ok: true, message: 'If an account exists for that email, a password reset link has been emailed to it.', ...(link ? { devResetLink: link } : {}) };
  }

  async function resetPassword(db, b) {
    const token = token64(b.token);
    const pw = typeof b.password === 'string' ? b.password : '';
    if (pw.length < 12 || pw.length > 128) fail(400, 'Use at least 12 characters for your password.');
    const entry = db.authTokens.find(x => x.token === token && x.kind === 'reset' && !x.used && x.expires > now());
    if (!entry) fail(400, 'This reset link is invalid, already used, or expired.');
    const u = db.users.find(x => x.id === entry.userId);
    if (!u) fail(400, 'This reset link is invalid, already used, or expired.');
    const salt = randHex(16);
    u.salt = salt;
    u.password_hash = await passwordHash(pw, salt);
    u.email_verified = true;
    u.updated = iso();
    db.authTokens.filter(x => x.userId === u.id && x.kind === 'reset').forEach(x => { x.used = true; });
    db.sessions = db.sessions.filter(s => s.userId !== u.id);
    if (memorySession) {
      const mine = db.sessions.find(s => s.token === memorySession);
      if (!mine) setToken('');
    }
    save(db);
    return { ok: true };
  }

  function resendVerify(db, u) {
    if (u.email_verified) fail(400, 'Your email address is already verified.');
    db.authTokens.filter(x => x.userId === u.id && x.kind === 'verify' && !x.used).forEach(x => { x.used = true; });
    const token = issueToken(db, u.id, 'verify', 86400);
    save(db);
    return { ok: true, verificationRequired: true, devVerifyLink: '/#/verify/' + token };
  }

  function saveCampaign(db, u, b) {
    need(u, 'agency');
    verified(u, 'launch or manage campaigns');
    const brand = txt(b.brand, 40), title = txt(b.title, 70), category = enumValue(b.category, cats);
    const objective = optText(b.objective, 160);
    const rate = int(b.rate, 1, 100000), budget = int(b.budget, rate, 100000000);
    const ps = list(b.platforms, platforms, 1), ts = list(b.targets || [], markets);
    const description = txt(b.description, 1000), requirements = txt(b.requirements, 1000);
    const starts = dateOrNull(b.starts), ends = dateOrNull(b.ends);
    if (starts && ends && starts > ends) fail(400, 'The end date must be on or after the start date.');
    const stamp = iso();
    if (b.id) {
      const cid = txt(b.id, 70);
      const c = db.campaigns.find(x => x.id === cid && x.owner === u.id && x.status !== 'Archived');
      if (!c) fail(403, 'Campaign not available, archived, or the budget is below rewards already recorded.');
      if (budget < spentFor(db, cid)) fail(403, 'Campaign not available, archived, or the budget is below rewards already recorded.');
      // Brand/agency accounts cannot provide or change source material.
      Object.assign(c, { brand, title, category, objective, rate, budget, platforms: ps, targets: ts, description, requirements, starts, ends, updated: stamp });
      save(db);
      return;
    }
    const requested = b.mode ?? b.status;
    if (requested != null && !['Draft', 'Active'].includes(requested)) fail(400, 'Invalid campaign status.');
    const status = requested === 'Draft' ? 'Draft' : 'Active';
    if (status === 'Active' && ends && ends < day()) fail(400, 'The end date cannot be in the past for a published campaign. Save it as a draft instead.');
    db.campaigns.push({
      id: uid('c'), owner: u.id, brand, title, category, objective, rate, budget,
      platforms: ps, targets: ts, description, requirements, assets: '', starts, ends,
      status, funding: 'unfunded', moderation: 'Normal', moderation_note: '',
      created: day(), updated: stamp
    });
    save(db);
  }

  function setCampaignStatus(db, u, b) {
    need(u, 'agency');
    verified(u, 'launch or manage campaigns');
    const cid = txt(b.id, 70), next = enumValue(b.status, campaignStatuses);
    const c = db.campaigns.find(x => x.id === cid && x.owner === u.id);
    if (!c) fail(404, 'Campaign not found.');
    if (!(campaignTransitions[c.status] || []).includes(next)) fail(409, 'A ' + c.status.toLowerCase() + ' campaign cannot be moved to ' + next.toLowerCase() + '.');
    if (next === 'Active' && c.moderation === 'Suspended') fail(409, 'This campaign is suspended by Clipadds administration and cannot be published.');
    if (next === 'Active' && c.ends && c.ends < day()) fail(409, 'Extend the end date before publishing; this campaign has already ended.');
    c.status = next;
    c.updated = iso();
    save(db);
  }

  function submitPost(db, u, b) {
    need(u, 'creator');
    verified(u, 'submit posts');
    const cid = txt(b.campaign, 70), d = day();
    const c = db.campaigns.find(x => x.id === cid && db.joins.some(j => j.userId === u.id && j.campaignId === x.id));
    if (!c) fail(403, 'Join the campaign before submitting a post.');
    if (c.status !== 'Active' || c.moderation !== 'Normal') fail(409, 'This campaign is not accepting submissions right now.');
    if ((c.starts && c.starts > d) || (c.ends && c.ends < d)) fail(409, 'This campaign is outside its active date window.');
    if (b.rights !== true) fail(400, 'Confirm that you own the post and have the rights required by the campaign brief.');
    const p = enumValue(b.platform, c.platforms);
    const views = int(b.views, 0, 1000000000);
    const href = normalizePostUrl(b.url, p);
    if (db.submissions.some(s => s.url === href)) fail(409, 'This post has already been submitted.');
    db.submissions.push({
      id: uid('s'), campaign: cid, creator_id: u.id, platform: p, url: href, views,
      status: 'Pending', reward: 0, rights_confirmed: 1, review_reason: '', reviewed_at: null,
      reviewed_by: null, admin_flag: '', approved_at: null, created: d, updated: iso()
    });
    save(db);
  }

  function reviewSubmission(db, u, b) {
    need(u, 'agency');
    const sid = txt(b.id, 70), decision = enumValue(b.status, ['Approved', 'Rejected']), stamp = iso();
    const s = db.submissions.find(x => x.id === sid);
    const c = s ? db.campaigns.find(x => x.id === s.campaign && x.owner === u.id) : null;
    if (!s || !c) fail(409, 'Submission is unavailable, already reviewed, or belongs to another agency.');
    if (decision === 'Rejected') {
      const reason = txt(b.reason ?? '', 500, 3);
      if (s.status !== 'Pending' || c.status === 'Archived') fail(409, 'Submission is unavailable, already reviewed, or belongs to another agency.');
      s.status = 'Rejected';
      s.review_reason = reason;
      s.reviewed_at = stamp;
      s.reviewed_by = u.id;
      s.updated = stamp;
      db.notifications.push({ id: uid('n'), user_id: s.creator_id, title: 'Submission not approved', body: 'Reason: ' + reason, link: '#app/submissions', read: 0, created: stamp });
      save(db);
      return;
    }
    const v = int(b.views, 0, 1000000000);
    const note = optText(b.reason, 500);
    if (s.status !== 'Pending') fail(409, 'This submission has already been reviewed or is not available.');
    if (c.moderation !== 'Normal') fail(409, 'This campaign is suspended by Clipadds administration. It cannot record new rewards until restored.');
    if (c.status === 'Archived') fail(409, 'This campaign is archived and cannot record new rewards.');
    const reward = Math.round(v * c.rate / 1000);
    if (reward + spentFor(db, c.id) > c.budget) fail(409, 'This submission could not be approved. It may have already been reviewed, belong to another agency, sit in a suspended or archived campaign, or exceed the remaining campaign budget.');
    s.views = v;
    s.reward = reward;
    s.status = 'Approved';
    s.approved_at = day();
    s.reviewed_at = stamp;
    s.reviewed_by = u.id;
    s.review_reason = note;
    s.updated = stamp;
    if (reward > 0) {
      db.ledgerEntries.push({ id: uid('le'), user_id: s.creator_id, type: 'reward', amount: reward, currency: 'USD', ref_id: s.id, note: 'Approved reward', created: stamp });
    }
    db.notifications.push({ id: uid('n'), user_id: s.creator_id, title: 'Submission approved', body: 'Eligible views recorded: ' + v + '. Reward recorded: $' + reward + '.', link: '#app/earnings', read: 0, created: stamp });
    save(db);
  }

  function requestPayout(db, u, b) {
    need(u, 'creator');
    verified(u, 'request payouts');
    const amount = int(b.amount, 1, 100000000), stamp = iso();
    const available = walletFor(db, u.id).available;
    if (amount > available) fail(409, 'Requested amount exceeds your recorded available balance.');
    const pid = uid('CL');
    db.payouts.push({ id: pid, user_id: u.id, amount, status: 'Requested', created: day(), updated: stamp, note: '', processed_by: '', processed_at: null });
    db.ledgerEntries.push({ id: uid('le'), user_id: u.id, type: 'payout_requested', amount, currency: 'USD', ref_id: pid, note: 'Payout requested', created: stamp });
    save(db);
  }

  async function handle(path, body = {}) {
    const db = load();
    body = body && typeof body === 'object' ? body : {};
    switch (path) {
      case 'state': return buildState(db);
      case 'register': return authRegister(db, body);
      case 'login': return authLogin(db, body);
      case 'logout': {
        const token = getToken();
        if (token) db.sessions = db.sessions.filter(s => s.token !== token);
        setToken('');
        save(db);
        return { ok: true };
      }
      case 'verify/confirm': return confirmVerify(db, body);
      case 'password/forgot': return forgotPassword(db, body);
      case 'password/reset': return resetPassword(db, body);
      case 'inquiry': {
        db.inquiries.push({
          id: uid('i'), name: txt(body.name, 80), email: email(body.email), brand: optText(body.brand, 80),
          type: enumValue(body.type, [...cats, 'Not sure yet']),
          budget: body.budget === '' || body.budget == null ? null : int(Number(body.budget), 0, 100000000),
          message: txt(body.message, 1500), created: day()
        });
        save(db);
        return { ok: true };
      }
    }

    const u = currentUser(db, true);
    switch (path) {
      case 'profile': {
        u.name = txt(body.name, 60);
        u.creator_handle = optText(body.handle, 80);
        u.updated = iso();
        save(db);
        return { ok: true };
      }
      case 'verify/resend': return resendVerify(db, u);
      case 'notifications/read': {
        if (body.id) {
          const n = db.notifications.find(x => x.id === txt(body.id, 80) && x.user_id === u.id);
          if (n) n.read = 1;
        } else {
          db.notifications.filter(n => n.user_id === u.id).forEach(n => { n.read = 1; });
        }
        save(db);
        return { ok: true };
      }
      case 'campaign': saveCampaign(db, u, body); return { ok: true };
      case 'campaign/status': setCampaignStatus(db, u, body); return { ok: true };
      case 'toggle': {
        need(u, 'agency');
        verified(u, 'launch or manage campaigns');
        const c = db.campaigns.find(x => x.id === txt(body.id, 70) && x.owner === u.id && ['Active', 'Paused'].includes(x.status) && x.moderation === 'Normal');
        if (!c) fail(404, 'Campaign not found or not open for pausing/resuming.');
        c.status = c.status === 'Active' ? 'Paused' : 'Active';
        c.updated = iso();
        save(db);
        return { ok: true };
      }
      case 'join': {
        need(u, 'creator');
        verified(u, 'join campaigns');
        const cid = txt(body.id, 70), d = day();
        const c = db.campaigns.find(x => x.id === cid && x.status === 'Active' && x.moderation === 'Normal'
          && (!x.starts || x.starts <= d) && (!x.ends || x.ends >= d));
        if (!c && !db.joins.some(j => j.userId === u.id && j.campaignId === cid)) fail(404, 'Campaign is not open for new creators.');
        if (!db.joins.some(j => j.userId === u.id && j.campaignId === cid)) db.joins.push({ userId: u.id, campaignId: cid });
        save(db);
        return { ok: true };
      }
      case 'leave': {
        need(u, 'creator');
        const cid = txt(body.id, 70);
        db.joins = db.joins.filter(j => !(j.userId === u.id && j.campaignId === cid));
        save(db);
        return { ok: true };
      }
      case 'submit': submitPost(db, u, body); return { ok: true };
      case 'review': reviewSubmission(db, u, body); return { ok: true };
      case 'payout': requestPayout(db, u, body); return { ok: true };
      default: fail(404, 'Not found.');
    }
  }

  window.ClipaddsLocal = { handle, reset: () => { memoryDb = empty(); memorySession = ''; try { window.localStorage.removeItem(DB_KEY); window.localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ } } };
})();
