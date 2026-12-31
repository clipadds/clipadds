import { createClient } from '@supabase/supabase-js';
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';

// Supabase tokens exist only in request-local memory. Clipadds remains the session authority.
export function googleAuth(h) {
  const { one, run, batch, dbp, digest, rand, now, iso, id, fail, json, user, passwordHash, equals, session, cookie, limit, ipOf, txt, email, isUnique, sendOtpEmail } = h;
  // Vercel serves the production site on www and redirects the apex domain there.
  const origin = 'https://www.clipadds.com';
  const originFor = env => env.CLIPADDS_DEV_EMAIL_LINKS === '1' && /^http:\/\/localhost:\d+$/.test(env.CLIPADDS_LOCAL_OAUTH_ORIGIN || '') ? env.CLIPADDS_LOCAL_OAUTH_ORIGIN : origin;
  const flowCookie = (value, age = 600) => 'clipadds_oauth=' + value + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + age;
  const flowToken = req => {
    const raw = /(?:^|;\s*)clipadds_oauth=([a-f0-9]{64})(?:;|$)/.exec(req.headers.get('cookie') || '')?.[1];
    if (!raw) fail(401, 'Your Google sign-in expired. Please start again.');
    return raw;
  };
  const flowHash = req => digest(flowToken(req));
  function client(env, values = {}) {
    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) fail(503, 'Google sign-in is not configured yet. Please use email sign-in.');
    const url = new URL(env.SUPABASE_URL);
    if (url.protocol !== 'https:') fail(503, 'Google sign-in configuration is invalid.');
    if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) fail(503, 'SUPABASE_URL must be the project base URL, for example https://YOUR_PROJECT.supabase.co, without /rest/v1 or /auth/v1.');
    const storage = {
      getItem: key => values[key] ?? null,
      setItem: (key, value) => { values[key] = value; },
      removeItem: key => { delete values[key]; }
    };
    return createClient(url.href, env.SUPABASE_ANON_KEY, { global: {
      fetch: (input, init = {}) => fetch(input, { ...init, signal: AbortSignal.timeout(10000) })
    }, auth: {
      flowType: 'pkce', storageKey: 'clipadds-google', storage,
      persistSession: true, autoRefreshToken: false, detectSessionInUrl: false
    } });
  }
  function redirect(path, sessionCookie, base = origin) {
    const headers = new Headers({ Location: base + '/' + path, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    headers.append('Set-Cookie', flowCookie('', 0));
    if (sessionCookie) headers.append('Set-Cookie', sessionCookie);
    return new Response(null, { status: 303, headers });
  }
  const dashboard = role => role === 'agency' ? '#app/manage' : '#app/overview';
  function policies(env) {
    const checked = (value, fallback) => {
      const candidate = typeof value === 'string' && value.trim() ? value.trim() : fallback;
      try { const u = new URL(candidate); if (u.protocol === 'https:' && !u.username && !u.password) return u.href; } catch { /* invalid configuration */ }
      fail(503, 'Profile registration is temporarily unavailable. Please contact Clipadds support.');
    };
    // The legal pages are part of the app (served at /terms and /privacy), so Google profile
    // completion works without extra env vars; explicit URLs still override the defaults.
    return { termsUrl: checked(env.CLIPADDS_TERMS_URL, origin + '/terms'), privacyUrl: checked(env.CLIPADDS_PRIVACY_URL, origin + '/privacy') };
  }
  async function pending(req, env) {
    const hash = await flowHash(req);
    const flow = await one(env, "SELECT * FROM oauth_flows WHERE token_hash=? AND phase='profile' AND expires>?", hash, now());
    if (!flow) fail(401, 'Your Google sign-in expired. Please start again.');
    return { hash, identity: JSON.parse(flow.identity) };
  }
  async function start(req, env, b) {
    const base = originFor(env);
    if (new URL(req.url).origin !== base) fail(400, 'Please use ' + base + ' to sign in with Google.');
    // Server setup failures are not user authentication attempts.
    const values = {}, supabase = client(env, values);
    if (!(env.RESEND_API_KEY || env.BREVO_API_KEY) || !(env.CLIPADDS_EMAIL_FROM || env.EMAIL_FROM)) fail(503, 'Email OTP delivery is not configured. Add an email provider API key and verified sender address on the server.');
    await limit(env, 'google-start:' + ipOf(req), 10, 900);
    let linkUser = null;
    if (b.link === true) {
      linkUser = await user(req, env);
      await limit(env, 'google-link-user:' + linkUser.id, 5, 900);
      const record = await one(env, 'SELECT password_hash,salt FROM users WHERE id=?', linkUser.id);
      const pw = typeof b.password === 'string' ? b.password : '';
      if (!pw || pw.length > 128 || !equals(await passwordHash(pw, record.salt), record.password_hash)) fail(401, 'Enter your current Clipadds password to link Google.');
    }
    const { data, error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: base + '/api/auth/google/callback', skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } } });
    if (error || !data.url) fail(502, 'Google sign-in is unavailable. Please try again.');
    const token = rand();
    await run(env, 'DELETE FROM oauth_flows WHERE expires<=?', now());
    await run(env, 'INSERT INTO oauth_flows(token_hash,storage,link_user_id,phase,expires) VALUES(?,?,?,?,?)', await digest(token), JSON.stringify(values), linkUser?.id || null, 'started', now() + 600);
    return json({ url: data.url }, 200, { 'Set-Cookie': flowCookie(token) });
  }
  async function finish(req, env, url) {
    let hash;
    const base = originFor(env);
    try {
      if (url.origin !== base) return redirect('#google-error', null, base);
      hash = await flowHash(req);
      const flow = await one(env, "UPDATE oauth_flows SET phase='exchanging' WHERE token_hash=? AND phase='started' AND expires>? RETURNING *", hash, now());
      if (!flow) return redirect('#google-expired', null, base);
      if (url.searchParams.has('error')) { await run(env, 'DELETE FROM oauth_flows WHERE token_hash=?', hash); return redirect('#google-cancelled', null, base); }
      const code = url.searchParams.get('code');
      if (!code || code.length > 2048) fail(400, 'Invalid Google callback.');
      const supabase = client(env, JSON.parse(flow.storage));
      const exchanged = await supabase.auth.exchangeCodeForSession(code);
      if (exchanged.error || !exchanged.data.session) fail(401, 'Google sign-in failed.');
      // getUser performs an authenticated server request; never trust decoded frontend metadata.
      const verified = await supabase.auth.getUser(exchanged.data.session.access_token);
      const su = verified.data.user;
      const gi = su?.identities?.find(x => x.provider === 'google');
      const gd = gi?.identity_data;
      // Release the temporary Supabase session; only the existing Clipadds cookie persists.
      await supabase.auth.signOut({ scope: 'local' });
      if (verified.error || !su?.email_confirmed_at || !gd?.sub || gd.email_verified !== true || !gd.email) fail(401, 'Google email is not verified.');
      const identity = { subject: String(gd.sub), supabaseId: su.id, email: email(gd.email), name: String(gd.full_name || gd.name || '').slice(0, 60), avatar: /^https:\/\//.test(gd.avatar_url || gd.picture || '') ? String(gd.avatar_url || gd.picture).slice(0, 2048) : '' };
      await run(env, "UPDATE oauth_flows SET storage='{}',identity=?,phase='otp',expires=? WHERE token_hash=?", JSON.stringify(identity), now() + 1800, hash);
      await sendCode(req, env, hash, identity);
      // Neither a profile nor a Clipadds session is created before email OTP verification.
      return new Response(null, { status: 303, headers: { Location: base + '/#google-otp', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Set-Cookie': flowCookie(flowToken(req), 1800) } });
    } catch {
      if (hash) await run(env, 'DELETE FROM oauth_flows WHERE token_hash=?', hash);
      return redirect('#google-error', null, base);
    }
  }
  async function signedIn(env, hash, account) {
    await run(env, 'DELETE FROM oauth_flows WHERE token_hash=?', hash);
    const response = json({ ok: true, redirect: dashboard(account.role) }, 200, { 'Set-Cookie': cookie(await session(env, account.id)) });
    response.headers.append('Set-Cookie', flowCookie('', 0));
    return response;
  }
  async function authorize(req, env, flow, hash, identity) {
      const linked = await one(env, 'SELECT u.* FROM google_identities g JOIN users u ON u.id=g.user_id WHERE g.subject=? AND g.supabase_user_id=?', identity.subject, identity.supabaseId);
      if (linked) {
        if (linked.status !== 'Active') fail(403, 'Account unavailable.');
        if (flow.link_user_id) {
          const current = await user(req, env, false);
          if (flow.link_user_id !== linked.id || current?.id !== linked.id) {
            await run(env, 'DELETE FROM oauth_flows WHERE token_hash=?', hash);
            fail(409, 'Sign in to your existing Clipadds account and link Google in Settings.');
          }
        }
        return signedIn(env, hash, linked);
      }
      const existing = await one(env, 'SELECT id,email,role,status FROM users WHERE lower(email)=?', identity.email);
      if (existing) {
        const current = await user(req, env, false);
        if (!flow.link_user_id || current?.id !== existing.id || flow.link_user_id !== existing.id || existing.status !== 'Active') {
          await run(env, 'DELETE FROM oauth_flows WHERE token_hash=?', hash);
          fail(409, 'This email already has a Clipadds account. Sign in with your password, then use Settings → Link Google.');
        }
        await batch(env, [
          dbp(env, 'INSERT INTO google_identities(subject,supabase_user_id,user_id,email,avatar_url,created) VALUES(?,?,?,?,?,?)', identity.subject, identity.supabaseId, existing.id, identity.email, identity.avatar, iso()),
          dbp(env, 'UPDATE users SET email_verified=1,updated=? WHERE id=?', iso(), existing.id),
          dbp(env, 'DELETE FROM oauth_flows WHERE token_hash=?', hash)
        ]);
        return signedIn(env, hash, existing);
      }
      if (flow.link_user_id) { await run(env, 'DELETE FROM oauth_flows WHERE token_hash=?', hash); fail(409, 'Choose Google with the same email as your Clipadds account.'); }
      await run(env, "UPDATE oauth_flows SET storage='{}',identity=?,phase='profile' WHERE token_hash=?", JSON.stringify(identity), hash);
      return json({ ok: true, redirect: '#google-profile' });
  }

  async function sendCode(req, env, hash, identity) {
    await limit(env, 'google-otp-send:' + hash, 1, 60);
    await limit(env, 'google-otp-email:' + identity.email, 5, 3600);
    const claimed = await one(env, "UPDATE oauth_flows SET phase='sending',otp_hash=NULL,otp_expires=0,otp_sent=?,otp_error='' WHERE token_hash=? AND phase='otp' AND expires>? RETURNING token_hash", now(), hash, now());
    if (!claimed) fail(409, 'A code is already being sent, or this sign-in has expired.');
    // Rejection sampling avoids modulo bias in the six-digit code.
    let n; do { n = crypto.getRandomValues(new Uint32Array(1))[0]; } while (n >= 4294000000);
    const code = String(n % 1000000).padStart(6, '0');
    try {
      if (!await sendOtpEmail(env, identity.email, code)) throw Error('Email unavailable');
      await run(env, "UPDATE oauth_flows SET phase='otp',otp_hash=?,otp_expires=?,otp_attempts=0 WHERE token_hash=? AND phase='sending'", await digest(flowToken(req) + ':google-otp:' + code), now() + 600, hash);
      return true;
    } catch {
      await run(env, "UPDATE oauth_flows SET phase='otp',otp_error=? WHERE token_hash=? AND phase='sending'", 'We could not send your code. Please try resending after one minute. If this continues, contact Clipadds support.', hash);
      return false;
    }
  }
  async function otpStatus(req, env) {
    const hash = await flowHash(req);
    const flow = await one(env, 'SELECT * FROM oauth_flows WHERE token_hash=? AND expires>?', hash, now());
    if (!flow || !['otp', 'sending', 'profile'].includes(flow.phase)) fail(401, 'Your Google sign-in expired. Please start again.');
    if (flow.phase === 'profile') return json({ redirect: '#google-profile' });
    return json({ email: JSON.parse(flow.identity).email, expiresIn: Math.max(0, flow.otp_expires - now()), resendAfter: Math.max(0, flow.otp_sent + 60 - now()), error: flow.otp_error, sending: flow.phase === 'sending' });
  }
  async function resendOtp(req, env) {
    await limit(env, 'google-otp-resend-ip:' + ipOf(req), 10, 900);
    const hash = await flowHash(req);
    const flow = await one(env, "SELECT * FROM oauth_flows WHERE token_hash=? AND phase='otp' AND expires>?", hash, now());
    if (!flow) fail(401, 'Your Google sign-in expired. Please start again.');
    if (flow.otp_sent + 60 > now()) fail(429, 'Please wait one minute before requesting another code.');
    if (!await sendCode(req, env, hash, JSON.parse(flow.identity))) fail(502, 'We could not send your code. Please try again later.');
    return otpStatus(req, env);
  }
  async function verifyOtp(req, env, b) {
    await limit(env, 'google-otp-verify-ip:' + ipOf(req), 30, 900);
    const hash = await flowHash(req), code = String(b.code || '').trim();
    if (!/^\d{6}$/.test(code)) fail(400, 'Enter the 6-digit code sent to your email.');
    // Atomic attempt reservation and claim prevent concurrent requests exceeding the cap.
    const flow = await one(env, "UPDATE oauth_flows SET otp_attempts=otp_attempts+1 WHERE token_hash=? AND phase='otp' AND expires>? AND otp_expires>? AND otp_hash IS NOT NULL AND otp_attempts<5 RETURNING *", hash, now(), now());
    if (!flow) fail(400, 'This code expired, was already used, or has reached its attempt limit. Request a new code.');
    const codeHash = await digest(flowToken(req) + ':google-otp:' + code);
    if (!equals(codeHash, flow.otp_hash)) fail(400, 'Incorrect code. Please check your email and try again.');
    const claimed = await one(env, "UPDATE oauth_flows SET phase='verified',otp_hash=NULL WHERE token_hash=? AND phase='otp' AND otp_hash=? AND otp_attempts<=5 AND otp_expires>? AND expires>? RETURNING *", hash, codeHash, now(), now());
    if (!claimed) fail(400, 'This code can no longer be used. Please start again.');
    try { return await authorize(req, env, claimed, hash, JSON.parse(claimed.identity)); }
    catch (error) { await run(env, 'DELETE FROM oauth_flows WHERE token_hash=?', hash); throw error; }
  }
  async function complete(req, env, b) {
    policies(env);
    await limit(env, 'google-complete:' + ipOf(req), 20, 900);
    const { hash, identity: i } = await pending(req, env);
    const name = txt(b.name, 60), mobile = txt(b.mobile, 16);
    if (!/^\+[1-9]\d{7,14}$/.test(mobile) || !parsePhoneNumberFromString(mobile)?.isValid()) fail(400, 'Enter a valid mobile number with country code, for example +919876543210.');
    if (!['creator', 'agency'].includes(b.role)) fail(400, 'Choose Creator or Agency / Brand.');
    if (b.terms !== true || b.privacy !== true) fail(400, 'Accept both the Terms & Conditions and Privacy Policy to continue.');
    if (await one(env, 'SELECT id FROM users WHERE lower(email)=?', i.email)) fail(409, 'An account with this email exists. Sign in with your password and link Google in Settings.');
    // Claim once before the transaction; a failed transaction requires restarting OAuth.
    const claimed = await one(env, "DELETE FROM oauth_flows WHERE token_hash=? AND phase='profile' AND expires>? RETURNING token_hash", hash, now());
    if (!claimed) fail(401, 'Your Google sign-in expired. Please start again.');
    const uid = id('u'), salt = rand(16), stamp = iso();
    try {
      await batch(env, [
        dbp(env, 'INSERT INTO users(id,email,name,password_hash,salt,role,email_verified,status,created,updated) VALUES(?,?,?,?,?,?,1,?,?,?)', uid, i.email, name, await passwordHash(rand(), salt), salt, b.role, 'Active', stamp.slice(0, 10), stamp),
        dbp(env, 'INSERT INTO google_identities(subject,supabase_user_id,user_id,email,avatar_url,created) VALUES(?,?,?,?,?,?)', i.subject, i.supabaseId, uid, i.email, i.avatar, stamp),
        dbp(env, 'INSERT INTO google_profiles(user_id,mobile,terms_accepted,privacy_accepted,policy_version) VALUES(?,?,?,?,?)', uid, mobile, stamp, stamp, '2027-01')
      ]);
    } catch (error) {
      if (isUnique(error)) fail(409, 'This account already exists. Please sign in again.');
      throw error;
    }
    const response = json({ ok: true, redirect: dashboard(b.role) }, 200, { 'Set-Cookie': cookie(await session(env, uid)) });
    response.headers.append('Set-Cookie', flowCookie('', 0));
    return response;
  }
  async function cancel(req, env, response) {
    try { await run(env, 'DELETE FROM oauth_flows WHERE token_hash=?', await flowHash(req)); } catch (e) { if (e.status !== 401) throw e; }
    response.headers.append('Set-Cookie', flowCookie('', 0));
    return response;
  }
  return { start, finish, complete, cancel, otpStatus, resendOtp, verifyOtp, profile: async (req, env) => { const { identity } = await pending(req, env); return json({ name: identity.name, email: identity.email, avatar: identity.avatar, ...policies(env) }); } };
}
