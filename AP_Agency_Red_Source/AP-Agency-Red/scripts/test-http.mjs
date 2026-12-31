// HTTP smoke test for the local Node adapter: static files, cookies, API, and the local admin gate.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, summarize, tokenFromLink, PASSWORD } from './test-harness.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = 3199;
const origin = 'http://127.0.0.1:' + port;
const dir = await mkdtemp(join(tmpdir(), 'clipadds-http-'));
const adminToken = randomBytes(24).toString('hex');
const child = spawn(process.execPath, ['--experimental-sqlite', 'scripts/dev.mjs'], {
  cwd: root,
  env: { ...process.env, PORT: String(port), CLIPADDS_DB_PATH: join(dir, 'http.sqlite'), CLIPADDS_LOCAL_ADMIN_TOKEN: adminToken },
  stdio: ['ignore', 'pipe', 'pipe']
});
let serverOutput = '';
child.stdout.on('data', d => { serverOutput += d; });
child.stderr.on('data', d => { serverOutput += d; });

async function waitForServer() {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(origin + '/api/state'); if (r.ok) return; } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('Local server did not start:\n' + serverOutput);
}

async function api(path, { method = 'GET', body, cookie = '', headers = {} } = {}) {
  const h = { origin, ...headers };
  if (body !== undefined) h['content-type'] = 'application/json';
  if (cookie) h.cookie = cookie;
  const r = await fetch(origin + '/api/' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null; try { data = await r.json(); } catch { /* ignore */ }
  const setCookie = r.headers.get('set-cookie');
  return { status: r.status, data, cookie: setCookie ? setCookie.split(';')[0] : '', setCookie };
}

try {
  await waitForServer();
  console.log('Local HTTP adapter');
  await check('serves the app shell, styles, scripts, assets and the admin page', async () => {
    for (const path of ['/', '/index.html', '/style.css', '/marketing.css', '/app.js', '/marketing.js', '/local-api.js', '/admin', '/admin.js', '/terms', '/terms.html', '/privacy', '/privacy.html', '/legal.css', '/assets/mark.svg', '/assets/creators.webp', '/assets/formats.webp']) {
      const r = await fetch(origin + path);
      assert.equal(r.status, 200, path + ' should return 200');
    }
    const home = await fetch(origin + '/');
    const homeHtml = await home.text();
    assert.match(homeHtml, /Clipadds/);
    assert.doesNotMatch(homeHtml, /AP Agency|apagency/i);
    for (const path of ['/app.js', '/marketing.js', '/admin.js', '/admin']) {
      const text = await (await fetch(origin + path)).text();
      assert.doesNotMatch(text, /AP Agency|apagency/i, path + ' must not contain the old brand');
    }
    const terms = await (await fetch(origin + '/terms')).text();
    assert.match(terms, /Terms &amp; Conditions/);
    assert.match(terms, /Clipadds \(Ap Agency\)/);
    assert.match(terms, /support@clipadds\.com/);
    assert.match(terms, /Governing law:<\/strong> India/);
    assert.match(terms, /1 January 2027/);
    const privacy = await (await fetch(origin + '/privacy')).text();
    assert.match(privacy, /Privacy Policy/);
    assert.match(privacy, /Clipadds \(Ap Agency\)/);
    assert.match(privacy, /href="\/terms"/);
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(home.headers.get('x-frame-options'), 'DENY');
    assert.equal((await fetch(origin + '/%2e%2e%2fpackage.json')).status, 404);
    assert.equal((await fetch(origin + '/missing.html')).status, 404);
  });
  await check('runs the register → verify → campaign flow over real HTTP with a local (non-Secure) cookie', async () => {
    const reg = await api('register', { method: 'POST', body: { email: 'http-agency@example.test', name: 'HTTP Agency', role: 'agency', password: PASSWORD } });
    assert.equal(reg.status, 200, JSON.stringify(reg.data));
    assert.match(reg.setCookie, /HttpOnly/); assert.match(reg.setCookie, /SameSite=Lax/); assert.match(reg.setCookie, /Path=\//);
    assert.equal(reg.setCookie.includes('Secure'), false, 'local adapter strips Secure for localhost');
    const token = tokenFromLink(reg.data.devVerifyLink);
    assert.equal((await api('verify/confirm', { method: 'POST', body: { token } })).status, 200);
    const created = await api('campaign', { method: 'POST', cookie: reg.cookie, body: { brand: 'HTTP', title: 'HTTP campaign', category: 'Clipping', rate: 100, budget: 1000, platforms: ['YouTube'], targets: ['IN'], description: 'Brief', requirements: 'Rules', objective: 'Test', starts: '', ends: '' } });
    assert.equal(created.status, 200, JSON.stringify(created.data));
    const anon = await api('state');
    assert.equal(anon.data.campaigns.length, 1);
    assert.equal(anon.data.campaigns[0].title, 'HTTP campaign');
  });
  await check('local admin token unlocks owner-only endpoints; requests without it are rejected', async () => {
    assert.equal((await api('admin?section=overview')).status, 401);
    assert.equal((await api('admin?section=overview', { headers: { 'X-Clipadds-Local-Admin': 'wrong-token' } })).status, 401);
    const ok = await api('admin?section=overview', { headers: { 'X-Clipadds-Local-Admin': adminToken } });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.equal(ok.data.stats.campaigns, 1);
    const legacy = await api('admin', { headers: { 'X-Clipadds-Local-Admin': adminToken } });
    assert.equal(legacy.status, 200);
    assert.equal(legacy.data.campaigns.length, 1);
    const anon = await api('state');
    const cid = anon.data.campaigns[0].id;
    assert.equal((await api('admin/action', { method: 'POST', body: { action: 'campaign.suspend', id: cid, reason: 'HTTP test hold' } })).status, 401);
    const susp = await api('admin/action', { method: 'POST', headers: { 'X-Clipadds-Local-Admin': adminToken }, body: { action: 'campaign.suspend', id: cid, reason: 'HTTP test hold' } });
    assert.equal(susp.status, 200, JSON.stringify(susp.data));
    assert.equal((await api('state')).data.campaigns.length, 0);
    const audit = await api('admin?section=audit', { headers: { 'X-Clipadds-Local-Admin': adminToken } });
    assert.equal(audit.data.items.length, 1);
    assert.equal(audit.data.items[0].action, 'campaign.suspend');
  });
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  child.kill();
  await new Promise(r => setTimeout(r, 300));
  await rm(dir, { recursive: true, force: true });
}
summarize('HTTP tests');
