'use strict';
/* Clipadds single-page application: marketing routes, auth flows, creator and agency workspaces.
   Loaded after marketing.js, which provides marketingRoutes, geoCountries, marketingNav, marketingFooter,
   faqItems and renderMarketingPage(). */

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const $ = s => document.querySelector(s);
const app = $('#app');
const modalRoot = $('#modal-root');

const icons = {
  home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/>',
  campaign: '<path d="m3 9 15-5v16L3 15zM7 16l2 5h4l-2-4M22 9v6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  video: '<rect x="3" y="5" width="15" height="14" rx="3"/><path d="m18 10 4-2v8l-4-2"/>',
  wallet: '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 7 16 3M16 11h5v5h-5a2.5 2.5 0 0 1 0-5Z"/>',
  chart: '<path d="M3 3v18h18M7 14l4-4 4 3 6-8"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/><circle cx="12" cy="12" r="8"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  play: '<path d="m9 5 11 7-11 7Z" fill="currentColor" stroke="none"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m16-6a4 4 0 0 1 3 4v2"/><circle cx="9.5" cy="7" r="4"/><path d="M17 3a4 4 0 0 1 0 8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M6 18 18 6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  switch: '<path d="M4 8h15l-4-4m4 4-4 4M20 16H5l4-4m-4 4 4 4"/>',
  link: '<path d="M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m0 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2"/>',
  logout: '<path d="M10 17l5-5-5-5m5 5H3m11-8h6v16h-6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 18v3h16v-3"/>',
  instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5h.01"/>',
  youtube: '<rect x="2" y="5" width="20" height="14" rx="4"/><path d="m10 9 6 3-6 3z" fill="currentColor" stroke="none"/>',
  tiktok: '<path d="M14 3v13a5 5 0 1 1-5-5m5-8c0 4 2 6 6 6"/>',
  x: '<path d="m4 4 16 16M20 4 4 20"/>',
  bolt: '<path d="m13 2-9 12h7l-1 8 10-12h-7l1-8Z"/>',
  shield: '<path d="M12 22s8-5 8-12V5l-8-3-8 3v5c0 7 8 12 8 12Z"/><path d="m8 12 3 3 5-6"/>',
  brief: '<rect x="4" y="7" width="16" height="14" rx="2"/><path d="M9 7V4h6v3M4 12h16"/>',
  money: '<path d="M7 4h10M7 8h10M10 4a5 5 0 0 1 0 10H7l10 8"/>',
  edit: '<path d="m4 20 4-1L20 7l-4-4L4 15zM13 6l4 4"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 8-3 8-3 10h18c0-2-3-2-3-10m-7 13h2"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>',
  flag: '<path d="M5 21V4m0 0c5-3 9 3 14 0v10c-5 3-9-3-14 0"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 0 1 5.1.6c0 1.8-2.6 2.2-2.6 4.2M12 17.5h.01"/>',
  chevron: '<path d="m15 18-6-6 6-6"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'
};
const icon = (name, size = 20) => '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (icons[name] || icons.info) + '</svg>';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + Math.round(Number(n) || 0).toLocaleString('en-US');
const number = n => Math.round(Number(n) || 0).toLocaleString('en-US');
const compact = n => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n) || 0);
const formatWhen = v => v ? String(v).slice(0, 16).replace('T', ' ') : '—';

// ---------------------------------------------------------------------------
// State + API
// ---------------------------------------------------------------------------
const defaultState = {
  authenticated: false, profile: { id: '', name: '', email: '', creatorHandle: '', emailVerified: false }, role: 'creator',
  campaigns: [], joined: [], submissions: [], payouts: [], notifications: [], unread: 0,
  wallet: { earned: 0, held: 0, paid: 0, available: 0, pendingPosts: 0, approvedPosts: 0 }
};
let state = structuredClone(defaultState);

let localApiMode = false;
async function api(path, body) {
  if (!localApiMode || !window.ClipaddsLocal) {
    const opts = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    let r;
    try { r = await fetch('/api/' + path, opts); } catch { r = null; }
    if (r) {
      let data, json = false;
      try { data = await r.json(); json = true; } catch { /* static host or non-JSON response */ }
      if (json) {
        if (!r.ok) {
          if (path === 'auth/google/start' && r.status === 401 && data.error === 'Sign in to continue.') throw Error('The backend is running an older version. Restart the local server, then refresh this page.');
          throw Error(data.error || 'Request failed.');
        }
        if (localApiMode) localApiMode = false;
        return data;
      }
      if (![404, 405, 501, 502, 503].includes(r.status)) throw Error('Server is temporarily unavailable.');
    }
  }
  if (path.startsWith('auth/google/')) throw Error('Google sign-in requires the server. Please try again when the connection is restored.');
  if (!window.ClipaddsLocal) throw Error('Server is temporarily unavailable.');
  localApiMode = true;
  return window.ClipaddsLocal.handle(path, body);
}
async function sync() {
  const fresh = await api('state');
  state = Object.assign(structuredClone(defaultState), fresh);
}

let busy = false;
let pendingTemplate = null;
let verifyCallback = null;
let confirmCallback = null;
let preserveModalOnHash = false; // set when navigating and opening a modal in the same turn (e.g. post-registration verification)

async function perform(path, data, { page = null, reload = true, message = 'Saved' } = {}) {
  if (busy) return null;
  busy = true;
  const buttons = [...document.querySelectorAll('form button[type=submit]')];
  buttons.forEach(b => { b.disabled = true; });
  try {
    const result = await api(path, data);
    if (reload) await sync();
    closeModal();
    if (page) {
      const target = page === 'home' ? 'home' : 'app/' + page;
      if (location.hash.slice(1) === target) { route = page; if (page === 'home') landing(); else workspace(); }
      else location.hash = target; // hashchange -> getRoute() re-renders the destination
    } else if (route === 'home') {
      landing();
    } else if (state.authenticated) {
      workspace();
    } else {
      route = 'home';
      if (location.hash.slice(1) !== 'home') location.hash = 'home'; else landing();
    }
    if (message) toast(message);
    return result;
  } catch (e) {
    formError(e.message);
    return null;
  } finally {
    busy = false;
    buttons.forEach(b => { b.disabled = false; });
  }
}

function signed(role = null) {
  if (!state.authenticated) { start(role || undefined); return false; }
  if (role && state.role !== role) { toast('This action requires a ' + role + ' account.'); return false; }
  return true;
}

// ---------------------------------------------------------------------------
// UI primitives
// ---------------------------------------------------------------------------
let route = 'home';
let ui = { search: '', category: 'All', platform: 'All', sort: 'Recommended', submissionFilter: 'All', period: '7', how: 'creator', roleChoice: 'creator' };
let toastTimer, modalReturn;

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3600);
}

const brand = () => '<a class="brand" href="#home" data-go="home"><img src="assets/mark.svg" alt=""><span>Clip<em>adds</em></span></a>';
const button = (label, action, cls = 'primary', extra = '') => '<button type="button" class="btn ' + cls + '" data-action="' + action + '" ' + extra + '>' + label + '</button>';
const platforms = { Instagram: 'instagram', YouTube: 'youtube', TikTok: 'tiktok', X: 'x' };
const platformIcons = p => p.map(x => '<span title="' + esc(x) + '">' + icon(platforms[x], 17) + '</span>').join('');
const status = s => '<span class="status ' + esc(String(s).toLowerCase()) + '">' + esc(s) + '</span>';
const findCampaign = id => state.campaigns.find(c => c.id === id);
const spent = c => Math.min(c.budget, Number(c.spent) || 0);
const earnings = s => s.status === 'Approved' ? (s.reward ?? 0) : 0;
const totalEarnings = () => state.submissions.reduce((a, s) => a + earnings(s), 0);
const approvedViews = () => state.submissions.reduce((a, s) => a + (s.status === 'Approved' ? s.views : 0), 0);
const cover = c => '<div class="camp-image" style="--cc:' + esc(c.color) + '"><span class="tag">' + esc(c.category) + '</span><div class="camp-covertext">' + esc(c.cover) + '</div></div>';

function card(c) {
  const joined = state.joined.includes(c.id);
  const notes = [joined ? 'Joined' : '', c.suspended ? 'Suspended' : (c.status !== 'Active' ? c.status : '')].filter(Boolean).join(' · ');
  return '<button class="campaign-card" data-action="campaign" data-id="' + esc(c.id) + '">' + cover(c) +
    '<div class="camp-content"><div class="camp-brand">' + esc(c.brand) + (notes ? ' · ' + esc(notes) : '') + '</div><h3>' + esc(c.title) + '</h3>' +
    '<div class="camp-meta"><div class="rate">' + money(c.rate) + ' <small>/ 1K views</small></div><div class="platform-icons">' + platformIcons(c.platforms) + '</div></div>' +
    '<div class="progress"><span style="width:' + Math.min(100, spent(c) / c.budget * 100) + '%"></span></div>' +
    '<div class="budget-row"><span><strong>' + money(spent(c)) + '</strong> rewarded</span><span>' + money(c.budget) + ' budget</span></div></div></button>';
}

const chart = (period = '7', vals = null) => {
  const data = vals || (period === '30' ? [18, 44, 29, 52, 43, 60, 51, 75, 63, 86, 80, 95] : [23, 38, 32, 55, 48, 73, 92]);
  return '<div class="chart" aria-label="Illustrative performance bar chart">' + data.map((v, i) => '<div class="bar" title="' + Math.round(v) + '% relative activity" style="--h:' + Math.max(4, v) + '%;animation-delay:' + (i * .045) + 's"></div>').join('') + '</div><div class="chart-labels">' + (period === '30' ? '<span>Week 1</span><span>Week 2</span><span>Week 3</span><span>Week 4</span>' : '<span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span>') + '</div>';
};
const heroCard = (i, title, desc, plat) => '<div class="media-card"><div class="pic" style="background-position:' + i * 50 + '% center"></div><div class="top"><span class="video-badge">' + icon(plat, 13) + '</span><span class="video-badge">0:' + (i === 0 ? '24' : i === 1 ? '32' : '18') + '</span></div><div class="bottom"><div class="play">' + icon('play', 17) + '</div><h3>' + title + '</h3><p>' + desc + '</p></div></div>';

// ---------------------------------------------------------------------------
// Landing page
// ---------------------------------------------------------------------------
// Five concise FAQ entries for the landing page, drawn from the full list in marketing.js.
const landingFaq = [1, 2, 4, 5, 7].map(i => faqItems[i]);

function landing() {
  app.innerHTML = `
  <div class="nav-wrap"><nav class="shell nav">${brand()}
    <div class="nav-links" id="navlinks"><a href="#campaigns" data-section="campaigns">Campaigns</a><a href="#how" data-section="how">How it works</a><a href="#brands" data-section="brands">For brands</a><a href="#faq" data-section="faq">FAQ</a></div>
    <div class="nav-actions">${button('Dashboard', 'dashboard', 'ghost')}${button('Get started', 'start', 'primary')}<button class="icon-btn mobile-menu" aria-label="Open menu" data-action="menu">${icon('menu')}</button></div>
  </nav></div>
  <main>
    <section class="hero"><div class="shell hero-grid">
      <div class="hero-text">
        <div class="eyebrow"><i class="live-dot"></i> The creator economy, reimagined</div>
        <h1>Create impact.<br> <span>Get paid.</span></h1>
        <p>Turn scroll-stopping content into real opportunities. Clipadds connects creators and brands through performance-based campaigns.</p>
        <div class="hero-actions">${button('Start creating', 'creator', 'primary')}${button('Launch a campaign', 'agency', 'outline')}</div>
        <div class="micro">${icon('shield', 16)} Built for short-form creators and ambitious brands</div>
      </div>
      <div>
        <div class="hero-art">
          <div class="orbit"></div><div class="orbit two"></div>
          ${heroCard(0, 'Make it viral', 'Clipping · Instagram', 'instagram')}
          ${heroCard(1, 'Create your way', 'UGC · TikTok', 'tiktok')}
          ${heroCard(2, 'Tell your story', 'Shorts · YouTube', 'youtube')}
          <div class="float-pill pill-earn">${icon('wallet', 26)}<div><small>Example reward</small><strong>+$2,450</strong></div></div>
          <div class="float-pill pill-views">${icon('chart', 24)}<div><small>Example reach</small><strong>24.8K views</strong></div></div>
        </div>
        <div class="hero-foot">Illustrative creator rewards and performance</div>
      </div>
    </div></section>
    <div class="platform-strip"><div class="shell platform-inner"><p>Make content on the platforms you love.</p><div class="platforms">${['Instagram', 'YouTube', 'TikTok', 'X'].map(x => '<span>' + icon(platforms[x], 23) + x + '</span>').join('')}</div></div></div>
    <section class="shell section" id="campaigns">
      <div class="section-heading reveal"><div><div class="eyebrow">Campaign marketplace</div><h2>Find your next opportunity.</h2><p>Explore campaign briefs, choose what fits your style, and earn based on performance. Browse live campaign listings.</p></div>${button('Browse all campaigns', 'browse', 'outline')}</div>
      <div class="campaign-grid reveal">${state.campaigns.filter(c => c.status === 'Active' && !c.suspended).slice(0, 3).map(card).join('') || '<div class="panel" style="grid-column:1/-1"><h3>No active campaigns yet</h3><p>New opportunities will appear here when brands publish campaigns.</p></div>'}</div>
    </section>
    <section class="section how" id="how"><div class="shell">
      <div class="section-heading reveal"><div><div class="eyebrow">How it works</div><h2>From content to reward.</h2><p>One straightforward workflow for creators and brands.</p></div>
        <div class="switch"><button data-action="how" data-id="creator" class="${ui.how === 'creator' ? 'active' : ''}">For creators</button><button data-action="how" data-id="agency" class="${ui.how === 'agency' ? 'active' : ''}">For brands</button></div>
      </div>
      <div class="steps reveal" id="steps">${steps()}</div>
    </div></section>
    <section class="shell section split" id="brands">
      <div class="reveal">
        <div class="eyebrow">For brands &amp; agencies</div>
        <h2>Reach built on <span style="color:var(--accent)">performance.</span></h2>
        <p>Transform your campaign brief into authentic short-form content. Manage creators, submissions, and campaign budgets from one organized workspace.</p>
        <div class="feature-list"><div>${icon('check')} Choose your rate and campaign budget</div><div>${icon('check')} Review links and approve submissions</div><div>${icon('check')} Monitor recorded rewards and campaign spend</div></div>
        ${button('Explore brand workspace', 'agency', 'primary')}
      </div>
      <div class="preview-panel reveal">
        <div class="preview-header"><strong>Campaign performance</strong><span>Example dashboard</span></div>
        <div class="preview-metrics"><div class="preview-metric"><small>Views delivered</small><strong>248K</strong><em>Example performance</em></div><div class="preview-metric"><small>Rewards tracked</small><strong>$24,800</strong><em>Illustrative spend</em></div></div>
        <div class="chart-box"><div class="chart-head"><span>Campaign activity</span><span>Last 7 days</span></div>${chart()}</div>
      </div>
    </section>
    <section class="shell section" style="padding-top:0">
      <div class="calc reveal">
        <div><div class="eyebrow">Earnings calculator</div><h2>What could your content earn?</h2><p>Enter your potential views and campaign rate to calculate an illustrative reward. Actual rewards depend on campaign terms and review.</p></div>
        <div class="calc-controls">
          <div><div class="calc-label"><span>Video views</span><strong id="views-label">50,000</strong></div><input aria-label="Video views" type="range" id="calc-views" min="1000" max="500000" step="1000" value="50000"></div>
          <div><div class="calc-label"><span>Rate per 1,000 views</span><strong id="rate-label">$120</strong></div><input aria-label="Rate per 1000 views" type="range" id="calc-rate" min="50" max="500" step="10" value="120"></div>
          <div class="calc-result"><div><small>Estimated reward</small><strong id="calc-result">$6,000</strong></div>${icon('wallet', 30)}</div>
        </div>
      </div>
    </section>
    <section class="shell section faq-grid" id="faq" style="padding-top:0">
      <div class="reveal"><div class="eyebrow">FAQ</div><h2>Good to know.</h2><p>Answers to the most common questions about getting started. <a class="text-link" href="#faq-page">Read all FAQs</a></p></div>
      <div class="reveal">${landingFaq.map(([q, a]) => '<details><summary>' + esc(q) + '</summary><p>' + esc(a) + '</p></details>').join('')}</div>
    </section>
    <section class="shell section" style="padding-top:0"><div class="cta reveal"><h2>Ready to create<br> something bigger?</h2><p>Discover the Clipadds creator marketplace and try the complete campaign workflow.</p>${button('Get started', 'start', 'primary')}</div></section>
  </main>
  <footer class="footer"><div class="shell">${brand()}<p>© ${new Date().getFullYear()} Clipadds · Platform preview</p><div><a href="#campaigns" data-section="campaigns">Campaigns</a><a href="#faq" data-section="faq">Help</a></div></div></footer>`;
  observe();
  bindCalc();
  decorateLanding();
}

function steps() {
  const a = ui.how === 'creator'
    ? [['search', 'Discover a campaign', 'Explore campaign briefs and choose an opportunity that aligns with your style.'], ['video', 'Create & submit', 'Make a great short-form video, publish it and submit your post link for review.'], ['wallet', 'Track your rewards', 'Follow submission status and see recorded rewards based on approved views.']]
    : [['brief', 'Set up your campaign', 'Define the content brief, platforms, campaign budget and rate per 1,000 views.'], ['users', 'Creators join & post', 'Creators discover your campaign, produce original content and submit their links.'], ['chart', 'Review performance', 'Approve eligible submissions, track recorded rewards and pause or close campaigns.']];
  return a.map(([i, h, p]) => '<div class="step"><div class="step-icon">' + icon(i, 27) + '</div><h3>' + h + '</h3><p>' + p + '</p></div>').join('');
}

let observer;
function observe() {
  if (!('IntersectionObserver' in window)) { document.querySelectorAll('.reveal').forEach(el => el.classList.add('visible')); return; }
  observer?.disconnect();
  observer = new IntersectionObserver(entries => entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('visible'); observer.unobserve(e.target); } }), { threshold: .08 });
  document.querySelectorAll('.reveal').forEach(el => observer.observe(el));
}

function bindCalc() {
  const views = $('#calc-views'), rate = $('#calc-rate');
  if (!views || !rate) return;
  const update = () => {
    const v = Number(views.value), r = Number(rate.value);
    $('#views-label').textContent = number(v);
    $('#rate-label').textContent = money(r);
    $('#calc-result').textContent = money(v / 1000 * r);
  };
  views.addEventListener('input', update);
  rate.addEventListener('input', update);
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------
const navCreator = [['overview', 'home', 'Overview'], ['discover', 'search', 'Discover campaigns'], ['joined', 'campaign', 'My campaigns'], ['submissions', 'video', 'Submissions'], ['earnings', 'wallet', 'Earnings'], ['settings', 'settings', 'Settings']];
const navAgency = [['overview', 'home', 'Overview'], ['manage', 'campaign', 'Manage campaigns'], ['reviews', 'video', 'Review submissions'], ['analytics', 'chart', 'Analytics'], ['settings', 'settings', 'Settings']];
const titles = { overview: 'Overview', discover: 'Discover campaigns', joined: 'My campaigns', submissions: 'Submissions', earnings: 'Earnings', manage: 'Manage campaigns', reviews: 'Review submissions', analytics: 'Analytics', settings: 'Settings' };

function goto(page) {
  if (page === 'home') { location.hash = 'home'; return; }
  location.hash = 'app/' + page;
}

function getRoute() {
  clearInterval(googleOtpTimer);
  const h = location.hash.slice(1);
  if (h === 'google-otp') { route = 'home'; googleOtpPage(); return; }
  if (h === 'google-profile') { route = 'home'; googleProfile(); return; }
  if (h.startsWith('google-')) {
    const messages = {
      'google-cancelled': 'Google sign-in was cancelled. You can try again or use email.',
      'google-expired': 'Your Google sign-in expired. Please start again.',
      'google-link-required': 'Sign in to your existing Clipadds account, then open Settings → Link Google. Use the same email address.',
      'google-error': 'Google sign-in could not be completed. Please try again or use email sign-in.'
    };
    history.replaceState(null, '', '#home'); route = 'home'; landing();
    if (!state.authenticated) start(undefined, 'login');
    toast(messages[h] || messages['google-error']);
    return;
  }
  if (marketingRoutes.includes(h)) { route = 'home'; app.removeAttribute('aria-busy'); renderMarketingPage(h); window.scrollTo({ top: 0, behavior: 'instant' }); return; }
  if (h === 'faq-page') { route = 'home'; renderMarketingPage('faq'); window.scrollTo({ top: 0, behavior: 'instant' }); return; }
  if (h.startsWith('/verify/') || h.startsWith('/reset/')) { renderAuthAction(h); window.scrollTo({ top: 0, behavior: 'instant' }); return; }
  route = h.startsWith('app/') ? h.slice(4) : 'home';
  if (route === 'home') {
    landing();
    if (h && h !== 'home') setTimeout(() => document.getElementById(h)?.scrollIntoView(), 60);
  } else if (!state.authenticated && route !== 'discover') {
    route = 'home';
    history.replaceState(null, '', '#home');
    landing();
    start(undefined, 'login');
  } else {
    const allowed = (state.role === 'creator' ? navCreator : navAgency).map(x => x[0]);
    if (!allowed.includes(route)) { route = 'overview'; history.replaceState(null, '', '#app/overview'); }
    workspace();
  }
  if (route !== 'home') window.scrollTo({ top: 0, behavior: 'instant' });
}

window.addEventListener('hashchange', () => {
  if (preserveModalOnHash) preserveModalOnHash = false; else closeModal();
  ui.search = ''; ui.category = 'All'; ui.platform = 'All'; ui.submissionFilter = 'All';
  getRoute();
});

// ---------------------------------------------------------------------------
// Workspace shell
// ---------------------------------------------------------------------------
function heading(title, subtitle, action = '') {
  return '<div class="dash-heading"><div><h1>' + esc(title) + '</h1><p>' + esc(subtitle) + '</p></div>' + action + '</div>';
}
function metric(title, val, sub, i) {
  return '<div class="metric"><div class="metric-top"><span>' + esc(title) + '</span>' + icon(i, 19) + '</div><div class="metric-value">' + esc(val) + '</div><small>' + esc(sub) + '</small></div>';
}
function empty(title, desc, act = '') {
  return '<div class="empty">' + icon('grid', 28) + '<strong>' + esc(title) + '</strong><p>' + esc(desc) + '</p>' + act + '</div>';
}
function notice(text, cls = '') {
  return '<div class="notice-line ' + cls + '">' + icon('info', 16) + '<span>' + text + '</span></div>';
}

function workspace() {
  if (!state.authenticated && route === 'discover') {
    app.innerHTML = marketingNav() + '<main class="shell msection" style="padding-top:125px;min-height:65vh">' + discovery() + '</main>' + marketingFooter();
    bindPage();
    return;
  }
  const creator = state.role === 'creator', nav = creator ? navCreator : navAgency;
  let collapsed = false;
  try { collapsed = localStorage.getItem('clipadds_side_collapsed') === '1'; } catch { /* storage unavailable */ }
  const initial = (state.profile.name || 'C').trim().slice(0, 1).toUpperCase() || 'C';
  const verifyBanner = state.profile.emailVerified ? '' : '<div class="verify-banner" role="status">' + icon('mail', 18) + '<span><strong>Verify your email address.</strong> You can explore your workspace now, but launching or joining campaigns, submitting posts and requesting payouts need a verified email.</span>' + button('Verify email', 'verifyEmail', 'primary small') + '</div>';
  const bell = '<button class="icon-btn bell-btn" aria-label="Notifications' + (state.unread ? ' (' + state.unread + ' unread)' : '') + '" data-action="notifications">' + icon('bell', 19) + (state.unread ? '<span class="badge">' + state.unread + '</span>' : '') + '</button>';
  // Topbar balance pill: real ledger/workspace values, never illustrative.
  const totalBudget = state.campaigns.reduce((a, c) => a + (Number(c.budget) || 0), 0);
  const balanceValue = creator ? state.wallet.available : Math.max(0, totalBudget - totalEarnings());
  const balanceLabel = creator ? 'Available' : 'Budget left';
  const balanceGo = creator ? 'earnings' : 'manage';
  const pageTitle = titles[route] || 'Overview';
  app.innerHTML = `
  <div class="workspace${collapsed ? ' collapsed' : ''}">
    <aside class="sidebar" id="sidebar">
      <div class="side-brand">${brand()}<button type="button" class="icon-btn side-close" data-action="sidebar" aria-label="Close sidebar">${icon('close', 18)}</button></div>
      <div class="role-box"><span class="role-icon">${icon(creator ? 'video' : 'brief', 18)}</span><div><strong>${creator ? 'Creator workspace' : 'Agency workspace'}</strong><small>Clipadds workspace</small></div></div>
      <div class="side-label">Workspace</div>
      <nav class="side-links" aria-label="Workspace">${nav.map(([r, i, label]) => '<button type="button" class="side-link ' + (route === r ? 'active' : '') + '" data-go="' + r + '" title="' + esc(label) + '"' + (route === r ? ' aria-current="page"' : '') + '>' + icon(i, 19) + '<span class="side-text">' + esc(label) + '</span></button>').join('')}</nav>
      <div class="side-bottom">
        <div class="side-note">${icon('shield', 14)}<span>Manual review · payments not connected</span></div>
        <a class="side-link" href="#faq-page" title="Help centre">${icon('help', 19)}<span class="side-text">Help centre</span></a>
        <a class="side-link" href="#home" title="Back to website">${icon('home', 19)}<span class="side-text">Back to website</span></a>
        <button type="button" class="side-link side-collapse" data-action="collapseSidebar" aria-pressed="${collapsed}" title="${collapsed ? 'Expand sidebar' : 'Collapse sidebar'}">${icon('chevron', 19)}<span class="side-text">Collapse</span></button>
        <button type="button" class="side-link" data-action="logout" title="Sign out">${icon('logout', 19)}<span class="side-text">Sign out</span></button>
        <div class="person"><div class="avatar">${esc(initial)}</div><div><strong>${esc(state.profile.name || 'Member')}</strong><small>${state.profile.emailVerified ? 'Email verified' : 'Email not verified'}</small></div></div>
      </div>
    </aside>
    <main class="main">
      <header class="app-top">
        <div class="app-top-left">
          <button type="button" class="icon-btn mobile-side" data-action="sidebar" aria-label="Open sidebar">${icon('menu')}</button>
          <button type="button" class="app-search" data-action="command" aria-label="Search workspace (Ctrl K)">
            ${icon('search', 18)}<span class="app-search-text">Search</span><kbd>Ctrl K</kbd>
          </button>
          <span class="app-page">${esc(pageTitle)}</span>
        </div>
        <div class="top-actions">
          <button type="button" class="balance-pill" data-go="${balanceGo}" title="${balanceLabel}: ${money(balanceValue)}" aria-label="${balanceLabel}: ${money(balanceValue)}">
            <span class="balance-ico">$</span><span class="balance-copy"><small>${balanceLabel}</small><strong>${money(balanceValue)}</strong></span>
          </button>
          ${bell}
          <button type="button" class="top-avatar" data-go="settings" aria-label="Account settings" title="Account settings">${esc(initial)}</button>
          ${button(icon('plus', 17) + (creator ? 'Submit clip' : 'New campaign'), creator ? 'submit' : 'newCampaign', 'primary')}
        </div>
      </header>
      <div class="workspace-content">
        ${verifyBanner}
        <div id="page">${renderPage()}</div>
      </div>
    </main>
  </div>`;
  bindPage();
}

function renderPage() {
  switch (route) {
    case 'overview': return overview();
    case 'discover': case 'joined': return discovery();
    case 'submissions': case 'reviews': return submissions();
    case 'earnings': return walletPage();
    case 'manage': return manage();
    case 'analytics': return analytics();
    case 'settings': return settings();
    default: return overview();
  }
}

// ---------------------------------------------------------------------------
// Charts + activity
// ---------------------------------------------------------------------------
function dataChart(period) {
  const days = [7, 30, 90].includes(Number(period)) ? Number(period) : 7, now = new Date();
  now.setHours(12, 0, 0, 0);
  const count = days <= 7 ? 7 : 6;
  const bins = Array.from({ length: count }, (_, i) => ({ sum: 0, label: '', i }));
  const width = days <= 7 ? 1 : Math.ceil(days / count);
  for (let i = 0; i < bins.length; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() - (bins.length - 1 - i) * width);
    bins[i].label = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }
  for (const s of state.submissions.filter(x => x.status === 'Approved')) {
    const d = new Date((s.approvedAt || s.created) + 'T12:00:00');
    const ago = Math.floor((now - d) / 86400000);
    if (ago >= 0 && ago < days) {
      const i = bins.length - 1 - Math.floor(ago / width);
      if (bins[i]) bins[i].sum += Number(s.views) || 0;
    }
  }
  const max = Math.max(1, ...bins.map(b => b.sum));
  const total = bins.reduce((a, b) => a + b.sum, 0);
  return '<div class="chart" aria-label="Approved views by date"' + (total ? '' : ' data-empty="true"') + '>' + bins.map(b => '<div class="bar" title="' + esc(b.label) + ': ' + number(b.sum) + ' views" style="--h:' + Math.max(1, b.sum / max * 100) + '%"></div>').join('') + '</div><div class="chart-labels">' + bins.map(b => '<span>' + esc(b.label) + '</span>').join('') + '</div><p class="chart-total">Approved views in this period: <strong>' + number(total) + '</strong></p>';
}

function chartPanel() {
  const periods = [['7', '7D'], ['30', '30D'], ['90', 'All']];
  const active = String(ui.period);
  return '<div class="panel chart-panel"><div class="panel-head"><div><h2>Views over engagement</h2><p>Approved views recorded across your workspace</p></div>' +
    '<div class="seg" role="group" aria-label="Chart period">' + periods.map(([v, l]) => '<button type="button" data-action="period" data-days="' + v + '" class="' + (active === v ? 'active' : '') + '" aria-pressed="' + (active === v) + '">' + l + '</button>').join('') + '</div></div>' +
    '<div class="legend-row"><span class="legend-dot"></span><span>Views</span></div>' +
    '<div id="performance-chart">' + dataChart(ui.period) + '</div></div>';
}

// Platform distribution from approved submissions (views per platform).
function platformPanel() {
  const list = ['Instagram', 'YouTube', 'TikTok', 'X'];
  const approved = state.submissions.filter(s => s.status === 'Approved');
  const rows = list.map(p => ({ p, views: approved.filter(s => s.platform === p).reduce((a, s) => a + (Number(s.views) || 0), 0) }));
  const total = rows.reduce((a, r) => a + r.views, 0);
  return '<div class="panel dist-panel"><div class="panel-title"><div><h2>Platform distribution</h2><p>Approved views by platform</p></div></div>' +
    '<div class="dist-list">' + rows.map(r => {
      const pct = total ? Math.round(r.views / total * 100) : 0;
      return '<div class="dist-row"><span class="dist-ico ' + r.p.toLowerCase() + '">' + icon(platforms[r.p], 16) + '</span>' +
        '<div class="dist-main"><div class="dist-top"><strong>' + esc(r.p) + '</strong><span class="dist-pct">' + pct + '%</span></div>' +
        '<small>' + number(r.views) + ' approved view' + (r.views === 1 ? '' : 's') + '</small>' +
        '<div class="dist-track"><i style="width:' + pct + '%"></i></div></div></div>';
    }).join('') + '</div>' +
    (total ? '' : '<p class="dist-empty">No approved views yet. Percentages update after an agency approves a submission.</p>') + '</div>';
}

// Ledger-derived earnings summary (creator) or budget summary (agency).
function earningsPanel() {
  if (state.role === 'creator') {
    const w = state.wallet;
    return '<div class="panel earn-panel"><div class="panel-title"><div><h2>Earned amount</h2><p>Recorded rewards from approved submissions</p></div>' +
      '<button type="button" class="btn ghost small" data-go="earnings">Details</button></div>' +
      '<div class="earn-amount">' + money(w.earned) + '</div>' +
      '<div class="earn-grid"><div><small>Available</small><strong>' + money(w.available) + '</strong></div><div><small>Awaiting transfer</small><strong>' + money(w.held) + '</strong></div><div><small>Paid</small><strong>' + money(w.paid) + '</strong></div></div>' +
      '<div class="earn-actions">' + button(icon('wallet', 15) + ' Request payout', 'payout', 'primary small', w.available <= 0 ? 'disabled' : '') + '<button type="button" class="btn ghost small" data-go="earnings">View earnings</button></div>' +
      '<p class="earn-note">Payments are not connected. “Paid” means an administrator recorded a completed manual transfer.</p></div>';
  }
  const totalBudget = state.campaigns.reduce((a, c) => a + (Number(c.budget) || 0), 0);
  const earned = totalEarnings();
  const remaining = Math.max(0, totalBudget - earned);
  const pct = totalBudget ? Math.min(100, Math.round(earned / totalBudget * 100)) : 0;
  const approved = state.submissions.filter(s => s.status === 'Approved').length;
  return '<div class="panel earn-panel"><div class="panel-title"><div><h2>Rewards recorded</h2><p>Across your campaign budgets</p></div>' +
    '<button type="button" class="btn ghost small" data-go="analytics">Analytics</button></div>' +
    '<div class="earn-amount">' + money(earned) + '</div>' +
    '<div class="earn-grid"><div><small>Total budget</small><strong>' + money(totalBudget) + '</strong></div><div><small>Remaining</small><strong>' + money(remaining) + '</strong></div><div><small>Approved posts</small><strong>' + number(approved) + '</strong></div></div>' +
    '<div class="progress earn-progress" role="img" aria-label="' + pct + '% of total campaign budget recorded as rewards"><span style="width:' + pct + '%"></span></div>' +
    '<div class="earn-actions">' + button(icon('plus', 15) + ' New campaign', 'newCampaign', 'primary small') + '<button type="button" class="btn ghost small" data-go="manage">Manage campaigns</button></div>' +
    '<p class="earn-note">Rewards are records only. Campaigns are unfunded and payment processing is not connected.</p></div>';
}

function activity() {
  return '<div class="panel"><div class="panel-title"><div><h2>Recent activity</h2><p>Latest submissions</p></div>' + button('View all', state.role === 'creator' ? 'showSubmissions' : 'showReviews', 'ghost small') + '</div>' +
    (state.submissions.length
      ? [...state.submissions].reverse().slice(0, 4).map(s => '<div class="activity-row"><div class="activity-icon">' + icon(s.status === 'Approved' ? 'check' : s.status === 'Pending' ? 'clock' : 'close', 17) + '</div><div><h4>' + esc(findCampaign(s.campaign)?.title || 'Campaign') + '</h4><p>' + esc(s.platform) + ' · ' + esc(s.status) + (s.status === 'Rejected' && s.reason ? ' · ' + esc(s.reason) : '') + '</p></div><strong>' + (s.status === 'Approved' ? money(earnings(s)) : status(s.status)) + '</strong></div>').join('')
      : '<p style="color:var(--muted)">No submissions yet.</p>') + '</div>';
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------
function overview() {
  const creator = state.role === 'creator';
  const first = (state.profile.name || (creator ? 'Creator' : 'there')).trim().split(' ')[0];
  const handle = String(state.profile.creatorHandle || '').trim().replace(/^@+/, '');
  const greeting = creator ? (handle ? 'Hello, @' + handle : 'Hello, ' + first) : 'Hello, ' + first;
  const views = approvedViews();
  const pending = state.submissions.filter(s => s.status === 'Pending').length;
  const totalBudget = state.campaigns.reduce((a, c) => a + (Number(c.budget) || 0), 0);
  const approvedTotal = totalEarnings();
  const metrics = creator
    ? metric('Clips submitted', number(state.submissions.length), pending + ' pending review', 'video') + metric('Total views generated', compact(views), 'Approved views · manually reviewed', 'eye') + metric('Total earnings', money(state.wallet.earned), 'Recorded rewards · not yet paid out', 'wallet')
    : metric('Campaigns', number(state.campaigns.length), 'Your campaigns', 'campaign') + metric('Total views generated', compact(views), 'Approved by your reviewers', 'eye') + metric('Rewards recorded', money(approvedTotal), 'Against ' + money(totalBudget) + ' total budget', 'wallet') + metric('Budget remaining', money(Math.max(0, totalBudget - approvedTotal)), 'Across campaign budgets', 'chart');
  const shown = state.campaigns.filter(c => creator ? (c.status === 'Active' && !c.suspended) : true).slice(0, 3);
  const secondary = creator
    ? '<button type="button" class="btn outline small" data-action="browse">' + icon('search', 15) + 'Explore campaigns</button>'
    : '<button type="button" class="btn outline small" data-go="analytics">' + icon('chart', 15) + 'Open analytics</button>';
  return '<div class="ov-head"><div><span class="ov-eyebrow">' + (creator ? 'Creator overview' : 'Agency overview') + '</span><h1>' + esc(greeting) + '</h1><p>' + (creator ? 'Here’s how your clips are performing. Views and rewards are confirmed by agency review.' : 'Here’s what’s happening across your campaigns and submissions.') + '</p></div><div class="ov-actions">' + secondary + '</div></div>' +
    '<p class="ov-note">' + icon('info', 14) + '<span>Manual review workflow · payments are not connected · rewards and payouts are recorded only.</span></p>' +
    '<div class="metrics' + (creator ? ' metrics-3' : '') + '">' + metrics + '</div>' +
    '<div class="dashboard-grid">' + chartPanel() + platformPanel() + '</div>' +
    '<div class="dashboard-grid even">' + activity() + earningsPanel() + '</div>' +
    '<div class="subhead section-subhead"><h2>' + (creator ? 'Explore campaigns' : 'Campaign portfolio') + '</h2>' + button('View all', creator ? 'browse' : 'showManage', 'ghost small') + '</div>' +
    (shown.length ? '<div class="campaign-grid">' + shown.map(card).join('') + '</div>' : empty(creator ? 'No active campaigns yet' : 'No campaigns yet', creator ? 'New opportunities will appear here when brands publish campaigns.' : 'Create your first campaign to start receiving submissions.', creator ? '' : button('New campaign', 'newCampaign', 'primary')));
}

// ---------------------------------------------------------------------------
// Marketplace / discovery
// ---------------------------------------------------------------------------
function discovery() {
  return heading(route === 'joined' ? 'My campaigns' : 'Discover campaigns', route === 'joined' ? 'Campaigns you have joined. Open one to submit a post or review the brief.' : 'Find your next creative opportunity and join a campaign.', route === 'joined' ? button('Discover more', 'browse', 'outline') : '') +
    '<div class="filter-tabs" role="group" aria-label="Category">' + ['All', 'Clipping', 'Logo', 'UGC', 'Music'].map(c => '<button data-action="category" data-id="' + c + '" class="' + (ui.category === c ? 'active' : '') + '" aria-pressed="' + (ui.category === c) + '">' + c + '</button>').join('') + '</div>' +
    '<div class="filters"><div class="search-box">' + icon('search', 18) + '<input type="search" id="campaign-search" placeholder="Search campaigns…" value="' + esc(ui.search) + '" aria-label="Search campaigns"></div>' +
    '<select id="platform-filter" aria-label="Platform"><option value="All" ' + (ui.platform === 'All' ? 'selected' : '') + '>All platforms</option>' + Object.keys(platforms).map(p => '<option ' + (ui.platform === p ? 'selected' : '') + '>' + p + '</option>').join('') + '</select>' +
    '<select id="sort-filter" aria-label="Sort campaigns">' + ['Recommended', 'Highest rate', 'Largest budget', 'Newest'].map(s => '<option ' + (ui.sort === s ? 'selected' : '') + '>' + s + '</option>').join('') + '</select></div>' +
    '<div id="campaign-results">' + campaignResults() + '</div>';
}

function campaignResults() {
  const joinedView = route === 'joined';
  const cs = state.campaigns.filter(c => (joinedView ? state.joined.includes(c.id) : (c.status === 'Active' && !c.suspended)) && (ui.category === 'All' || c.category === ui.category) && (ui.platform === 'All' || c.platforms.includes(ui.platform)) && (c.title + ' ' + c.brand + ' ' + c.description).toLowerCase().includes(ui.search.toLowerCase()));
  if (ui.sort === 'Highest rate') cs.sort((a, b) => b.rate - a.rate);
  if (ui.sort === 'Largest budget') cs.sort((a, b) => b.budget - a.budget);
  if (ui.sort === 'Newest') cs.sort((a, b) => b.created.localeCompare(a.created));
  if (!cs.length) return joinedView ? empty('No joined campaigns', 'Join an active campaign from the marketplace to see it here.', button('Discover campaigns', 'browse', 'primary')) : empty('No campaigns found', 'Try a different search or filter.', button('Clear filters', 'clearFilters', 'outline'));
  return '<div class="campaign-grid">' + cs.map(card).join('') + '</div>';
}

// ---------------------------------------------------------------------------
// Submissions (creator) and reviews (agency)
// ---------------------------------------------------------------------------
const urlLink = s => s.url ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">View post</a>' : 'Sample post';

function submissions() {
  const agency = route === 'reviews';
  const ss = state.submissions.filter(s => ui.submissionFilter === 'All' || s.status === ui.submissionFilter).slice().reverse();
  const tabs = ['All', 'Pending', 'Approved', 'Rejected'].map(s => '<button data-action="filterSubmission" data-id="' + s + '" class="' + (ui.submissionFilter === s ? 'active' : '') + '" aria-pressed="' + (ui.submissionFilter === s) + '">' + s + '</button>').join('');
  const rows = ss.map(s => {
    const note = s.reason ? '<br><small class="reason-note">' + esc(s.reason) + '</small>' : '';
    const flag = agency && s.adminFlag ? '<br><small class="reason-note flagged">Admin flag: ' + esc(s.adminFlag) + '</small>' : '';
    return '<tr><td><strong>' + esc(findCampaign(s.campaign)?.title || 'Unknown campaign') + '</strong>' + (agency ? '<br><small style="color:var(--muted)">' + esc(s.creator) + '</small>' : '') + '</td><td>' + icon(platforms[s.platform] || 'link', 16) + ' ' + esc(s.platform) + '</td><td>' + urlLink(s) + '</td><td>' + number(s.views) + '</td><td>' + status(s.status) + note + flag + '</td><td>' + money(earnings(s)) + '</td><td>' + (agency ? (s.status === 'Pending' ? button('Review', 'review', 'primary small', 'data-id="' + s.id + '"') : button('Details', 'review', 'outline small', 'data-id="' + s.id + '"')) : esc(s.created)) + '</td></tr>';
  }).join('');
  return heading(agency ? 'Review submissions' : 'My submissions', agency ? 'Review submitted links, record eligible views and approve or reject with a reason.' : 'Track your submitted clip links, views and reward status.', agency ? button(icon('download', 17) + 'Export CSV', 'exportSubmissions', 'outline') : button(icon('plus', 17) + 'Submit clip', 'submit', 'primary')) +
    '<div class="filter-tabs" role="group" aria-label="Status">' + tabs + '</div>' +
    (ss.length
      ? '<div class="table-wrap"><table><thead><tr><th>Campaign</th><th>Platform</th><th>Video</th><th>Views</th><th>Status</th><th>Reward</th><th>' + (agency ? 'Review' : 'Submitted') + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      : empty(agency ? 'No submissions to review' : 'No submissions', agency ? 'No submissions match this filter.' : 'No submissions match this filter. Join a campaign, publish a clip and submit its public link for review.', agency ? '' : button('Submit a clip', 'submit', 'primary')));
}

// ---------------------------------------------------------------------------
// Earnings
// ---------------------------------------------------------------------------
function walletPage() {
  const w = state.wallet;
  const payoutRows = state.payouts.slice().reverse().map(p => '<tr><td><strong>' + esc(p.id) + '</strong></td><td>' + money(p.amount) + '</td><td>' + esc(p.created) + '</td><td>' + status(p.status) + '</td><td><span class="cell-note">' + esc(p.note || '—') + '</span></td><td>' + esc(formatWhen(p.processedAt || p.updated)) + '</td></tr>').join('');
  return heading('Earnings', 'Recorded rewards, payout requests and transfer status.') +
    '<div class="wallet"><div><small>Available to request</small><strong>' + money(w.available) + '</strong><small>Recorded rewards ' + money(w.earned) + ' · Awaiting transfer ' + money(w.held) + ' · Paid ' + money(w.paid) + '</small></div>' + button('Request payout', 'payout', 'primary', w.available <= 0 ? 'disabled' : '') + '</div>' +
    '<div class="metrics">' +
      metric('Approved rewards', money(w.earned), 'Total recorded from approvals', 'wallet') +
      metric('Awaiting transfer', money(w.held), 'Requested or approved requests', 'clock') +
      metric('Paid', money(w.paid), 'Manual transfers recorded', 'check') +
      metric('Available', money(w.available), 'Rewards minus holds and paid', 'money') +
    '</div>' +
    notice('Payment processing is not connected. Rewards and payout requests are records only; a payout is marked “Paid” only after an administrator records a completed manual transfer.') +
    '<div class="subhead" style="margin-top:22px"><h2>Payout history</h2></div>' +
    (state.payouts.length
      ? '<div class="table-wrap"><table><thead><tr><th>Reference</th><th>Amount</th><th>Requested</th><th>Status</th><th>Note / transfer reference</th><th>Updated</th></tr></thead><tbody>' + payoutRows + '</tbody></table></div>'
      : empty('No payout requests', 'Your payout requests and their review status will appear here.'));
}

// ---------------------------------------------------------------------------
// Agency: manage campaigns
// ---------------------------------------------------------------------------
function campaignActions(c) {
  const id = 'data-id="' + esc(c.id) + '"';
  const set = (label, status, cls) => '<button type="button" class="btn ' + cls + ' small" data-action="campaignStatus" data-status="' + status + '" ' + id + '>' + label + '</button>';
  let html = '';
  if (c.status === 'Draft') html += c.suspended ? set('Publish', 'Active', 'outline') + ' ' : set('Publish', 'Active', 'primary');
  if (c.status === 'Active') html += set('Pause', 'Paused', 'outline');
  if (c.status === 'Paused') html += set('Resume', 'Active', c.suspended ? 'outline' : 'primary');
  if (c.status === 'Active' || c.status === 'Paused') html += set('Close', 'Closed', 'outline');
  if (c.status === 'Closed') html += set('Archive', 'Archived', 'outline');
  if (c.status === 'Draft') html += set('Archive', 'Archived', 'outline');
  if (c.status !== 'Archived') html += '<button type="button" class="btn outline small" data-action="editCampaign" ' + id + '>' + icon('edit', 14) + 'Edit</button>';
  return html || '<span style="color:var(--muted);font-size:12px">Read-only</span>';
}

function manage() {
  const rows = state.campaigns.map(c => {
    const suspendedNote = c.suspended ? '<br><small class="reason-note flagged">Admin: ' + esc(c.moderationNote || 'Suspended') + '</small>' : '';
    return '<tr><td><strong>' + esc(c.title) + '</strong><br><small style="color:var(--muted)">' + esc(c.brand) + '</small></td><td>' + esc(c.category) + '</td><td>' + money(c.rate) + '</td><td>' + money(c.budget) + '</td><td>' + money(spent(c)) + '</td><td>' + status(c.suspended ? 'Suspended' : c.status) + suspendedNote + '</td><td class="action-cell">' + campaignActions(c) + '</td></tr>';
  }).join('');
  return heading('Manage campaigns', 'Create campaign briefs, move them through draft → published → closed → archived, and control visibility.', button(icon('plus', 17) + 'New campaign', 'newCampaign', 'primary')) +
    (state.campaigns.length
      ? '<div class="table-wrap"><table><thead><tr><th>Campaign</th><th>Category</th><th>Rate / 1K</th><th>Budget</th><th>Rewarded</th><th>Status</th><th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      : empty('Create your first campaign', 'Your campaigns will appear here. Campaigns are unfunded records until a payment provider is connected.', button('New campaign', 'newCampaign', 'primary')));
}

// ---------------------------------------------------------------------------
// Agency: analytics
// ---------------------------------------------------------------------------
function analytics() {
  const approved = state.submissions.filter(s => s.status === 'Approved');
  return heading('Campaign analytics', 'Review the results recorded in your agency workspace.', button(icon('download', 17) + 'Export CSV', 'exportSubmissions', 'outline')) +
    '<div class="metrics">' +
      metric('Approved views', number(approved.reduce((r, s) => r + s.views, 0)), 'All campaigns', 'eye') +
      metric('Rewards recorded', money(totalEarnings()), 'Based on reviewed views', 'wallet') +
      metric('Total submissions', String(state.submissions.length), 'All statuses', 'video') +
      metric('Approval rate', state.submissions.length ? Math.round(approved.length / state.submissions.length * 100) + '%' : '0%', 'Approved / total', 'check') +
    '</div>' +
    '<div class="dashboard-grid">' + chartPanel() + '<div class="panel"><div class="panel-title"><h2>Rewards by campaign</h2></div>' +
    (state.campaigns.length ? state.campaigns.map(c => { const s = approved.filter(x => x.campaign === c.id).reduce((sum, x) => sum + earnings(x), 0); return '<div style="margin-bottom:17px"><div class="budget-row" style="margin:0 0 7px"><strong>' + esc(c.brand) + ' · ' + esc(c.title) + '</strong><span>' + money(s) + ' / ' + money(c.budget) + '</span></div><div class="progress"><span style="width:' + Math.min(100, s / Math.max(1, c.budget) * 100) + '%"></span></div></div>'; }).join('') : '<p style="color:var(--muted)">No campaigns yet.</p>') +
    '</div></div>';
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
function settings() {
  const verified = state.profile.emailVerified;
  return heading('Settings', 'Manage your Clipadds account.') +
    '<div class="panel" style="max-width:700px"><form id="profile-form" class="form-stack">' +
      '<div class="form-group"><label for="profile-name">Display name</label><input class="field" name="name" id="profile-name" required maxlength="60" autocomplete="name" value="' + esc(state.profile.name) + '"></div>' +
      '<div class="form-group"><label for="profile-email">Email address</label><input class="field" id="profile-email" type="email" readonly value="' + esc(state.profile.email) + '"><div class="verify-row">' + status(verified ? 'Approved' : 'Pending') + '<span>' + (verified ? 'Email verified' : 'Email not verified — verify it to launch or join campaigns, submit posts and request payouts.') + '</span>' + (verified ? '' : button('Verify email', 'verifyEmail', 'outline small')) + '</div></div>' +
      '<div class="form-group"><label for="profile-handle">Creator handle (optional)</label><input class="field" name="handle" id="profile-handle" maxlength="80" value="' + esc(state.profile.creatorHandle) + '"></div>' +
      '<div id="form-error" class="error" role="alert"></div><button class="btn primary" type="submit">Save changes</button>' +
    '</form><div class="google-settings">' + (state.profile.googleLinked ? '<strong>' + icon('check', 18) + ' Google account linked</strong>' : googleButton('Link Google', 'googleLink') + '<small>Confirm your current password and choose the Google account with the same email.</small>') + '</div></div>';
}

function bindPage() {
  $('#campaign-search')?.addEventListener('input', e => { ui.search = e.target.value; $('#campaign-results').innerHTML = campaignResults(); });
  $('#platform-filter')?.addEventListener('change', e => { ui.platform = e.target.value; $('#campaign-results').innerHTML = campaignResults(); });
  $('#sort-filter')?.addEventListener('change', e => { ui.sort = e.target.value; $('#campaign-results').innerHTML = campaignResults(); });
  $('#period')?.addEventListener('change', e => { ui.period = e.target.value; $('#performance-chart').innerHTML = dataChart(ui.period); });
  $('#profile-form')?.addEventListener('submit', e => {
    e.preventDefault();
    const f = new FormData(e.target);
    perform('profile', { name: f.get('name'), handle: f.get('handle') }, { message: 'Profile updated' });
  });
}

// ---------------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------------
function openModal(title, desc, body) {
  modalReturn = document.activeElement;
  confirmCallback = null;
  modalRoot.innerHTML = '<div class="modal-overlay" data-action="overlay"><div class="modal" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><div class="modal-header"><div><h2>' + esc(title) + '</h2>' + (desc ? '<p>' + esc(desc) + '</p>' : '') + '</div><button class="icon-btn" aria-label="Close dialog" data-action="close">' + icon('close') + '</button></div>' + body + '</div></div>';
  document.body.style.overflow = 'hidden';
  setTimeout(() => modalRoot.querySelector('input:not([disabled]),select,textarea,.modal-header button')?.focus(), 20);
}
function closeModal() {
  if (modalRoot.innerHTML) {
    modalRoot.innerHTML = '';
    document.body.style.overflow = '';
    confirmCallback = null;
    modalReturn?.focus?.();
    modalReturn = null;
  }
}
function formError(message) {
  const el = $('#form-error');
  if (el) el.textContent = message; else toast(message);
}
function confirmModal(title, text, action, label = 'Confirm') {
  openModal(title, '', '<p class="modal-text">' + esc(text) + '</p><div class="form-actions"><button type="button" class="btn outline" data-action="close">Cancel</button><button type="button" class="btn danger" data-action="confirmYes">' + esc(label) + '</button></div>');
  confirmCallback = action; // openModal resets the callback, so assign it afterwards
}
const linkBox = (href, label, note) => '<div class="dev-link-box"><strong>' + esc(label) + '</strong><span>' + esc(note) + '</span><a class="btn outline small" href="' + esc(href) + '">Open link</a></div>';

// ---------------------------------------------------------------------------
// Authentication: register / sign in / forgot / verification / reset
// ---------------------------------------------------------------------------
function googleButton(label = 'Continue with Google', action = 'googleStart') {
  // Google's four-color G, kept on a neutral surface at its original aspect ratio.
  return '<button type="button" class="btn google-button fullwidth" data-action="' + action + '"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59C10.05 27.14 9.77 25.6 9.77 24s.28-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24s.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg><span>' + label + '</span></button>';
}

async function beginGoogle(btn, payload = {}) {
  if (busy) return;
  busy = true; btn.disabled = true; btn.classList.add('is-loading');
  btn.setAttribute('aria-busy', 'true');
  try {
    const result = await api('auth/google/start', payload);
    const target = new URL(result.url);
    if (target.protocol !== 'https:') throw Error('Invalid sign-in configuration.');
    location.assign(target.href);
  } catch (error) {
    formError(error.message);
    busy = false; btn.disabled = false; btn.classList.remove('is-loading'); btn.removeAttribute('aria-busy');
  }
}

window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  busy = false;
  document.querySelectorAll('.is-loading').forEach(btn => {
    btn.disabled = false; btn.classList.remove('is-loading'); btn.removeAttribute('aria-busy');
  });
});

function googleLinkModal() {
  openModal('Link your Google account', 'Confirm your Clipadds password, then choose Google with the same email address.',
    '<form id="google-link-form" class="form-stack"><label for="google-password">Current password</label><input class="field" id="google-password" type="password" autocomplete="current-password" required maxlength="128"><div id="form-error" class="error" role="alert"></div><button class="btn primary" type="submit">Confirm &amp; link Google</button></form>');
  $('#google-link-form').onsubmit = e => { e.preventDefault(); beginGoogle(e.target.querySelector('button'), { link: true, password: $('#google-password').value }); };
}

let googleOtpTimer = null;
async function googleOtpPage() {
  if (location.hash !== '#google-otp') return;
  clearInterval(googleOtpTimer);
  app.innerHTML = '<div class="auth-page"><section class="auth-card panel" aria-busy="true">Loading email verification…</section></div>';
  try {
    const status = await api('auth/google/otp');
    if (location.hash !== '#google-otp') return;
    if (status.redirect === '#google-profile') { location.hash = status.redirect; return; }
    app.innerHTML = '<div class="auth-page"><section class="auth-card panel google-profile">' + brand() +
      '<h1>Check your email</h1><p class="modal-text">' + (status.error ? 'Verify your Google email to continue.' : 'We sent a 6-digit verification code to') + ' <strong>' + esc(status.email) + '</strong>.</p>' +
      '<form id="google-otp-form" class="form-stack"><div class="form-group"><label for="google-otp-code">6-digit verification code</label><input class="field google-otp-input" id="google-otp-code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" minlength="6" maxlength="6" required placeholder="000000"><small>The code expires in 10 minutes. Check your spam folder too.</small></div>' +
      '<div id="form-error" class="error" role="alert">' + esc(status.error || '') + '</div><button class="btn primary fullwidth" type="submit">Verify &amp; continue</button><button class="btn outline fullwidth" id="google-resend" type="button">Resend code</button><a class="btn ghost" href="#home">Back to sign in</a></form></section></div>';
    const form = $('#google-otp-form'), resend = $('#google-resend');
    const allowedAt = Date.now() + status.resendAfter * 1000;
    const countdown = () => {
      const left = Math.max(0, Math.ceil((allowedAt - Date.now()) / 1000));
      resend.disabled = left > 0 || busy;
      resend.textContent = left ? 'Resend code in ' + left + 's' : 'Resend code';
      if (!left && !busy) clearInterval(googleOtpTimer);
    };
    countdown(); googleOtpTimer = setInterval(countdown, 1000);
    $('#google-otp-code').focus();
    form.onsubmit = async e => {
      e.preventDefault(); if (busy) return;
      const code = String(new FormData(form).get('code') || '').trim();
      if (!/^\d{6}$/.test(code)) return formError('Enter the 6-digit code sent to your email.');
      const btn = form.querySelector('button[type=submit]'); busy = true; btn.disabled = true; btn.textContent = 'Verifying…';
      try {
        const result = await api('auth/google/otp/verify', { code });
        await sync();
        clearInterval(googleOtpTimer);
        location.hash = result.redirect;
      } catch (error) { formError(error.message); }
      finally { busy = false; btn.disabled = false; btn.textContent = 'Verify & continue'; }
    };
    resend.onclick = async () => {
      if (busy || Date.now() < allowedAt) return;
      busy = true; resend.disabled = true; resend.textContent = 'Sending…';
      try { await api('auth/google/otp/resend', {}); busy = false; await googleOtpPage(); }
      catch (error) { busy = false; formError(error.message); countdown(); }
      finally { busy = false; }
    };
  } catch (error) {
    app.innerHTML = '<div class="auth-page"><section class="auth-card panel"><h1>Unable to verify</h1><p class="modal-text">' + esc(error.message) + '</p><a class="btn primary" href="#home">Back to sign in</a></section></div>';
  }
}

async function googleProfile() {
  app.innerHTML = '<div class="auth-page"><section class="auth-card panel" aria-busy="true">Loading your Google profile…</section></div>';
  try {
    const profile = await api('auth/google/profile');
    if (location.hash !== '#google-profile') return;
    app.innerHTML = '<div class="auth-page"><section class="auth-card panel google-profile">' + brand() +
      '<h1>Complete your profile</h1><p class="modal-text">One final step to your Clipadds workspace.</p>' +
      (profile.avatar ? '<img class="google-avatar" src="' + esc(profile.avatar) + '" alt="Your Google profile picture" referrerpolicy="no-referrer">' : '') +
      '<form id="google-profile-form" class="form-stack"><div class="form-group"><label for="google-name">Full name</label><input class="field" id="google-name" name="name" autocomplete="name" required maxlength="60" value="' + esc(profile.name) + '"></div>' +
      '<div class="form-group"><label for="google-email">Verified email</label><input class="field" id="google-email" type="email" readonly value="' + esc(profile.email) + '"><small>This address is verified by Google.</small></div>' +
      '<div class="form-group"><label for="google-mobile">Mobile number with country code</label><input class="field" id="google-mobile" name="mobile" type="tel" autocomplete="tel" placeholder="+919876543210" required maxlength="16"><small>Include + and your country code, without spaces.</small></div>' +
      '<div class="form-group"><label for="google-role">Account type</label><select class="field" id="google-role" name="role" required><option value="">Choose your account type</option><option value="creator">Creator</option><option value="agency">Agency / Brand</option></select></div>' +
      '<label class="google-consent"><input name="terms" type="checkbox" required><span>I agree to the <a href="' + esc(profile.termsUrl) + '" target="_blank" rel="noopener noreferrer">Terms &amp; Conditions</a>.</span></label>' +
      '<label class="google-consent"><input name="privacy" type="checkbox" required><span>I agree to the <a href="' + esc(profile.privacyUrl) + '" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</span></label>' +
      '<div id="form-error" class="error" role="alert"></div><button class="btn primary fullwidth" type="submit">Create my workspace</button><a class="btn ghost" href="#home">Back to home</a></form></section></div>';
    $('#google-profile-form').onsubmit = async e => {
      e.preventDefault(); if (busy) return;
      const f = new FormData(e.target), mobile = String(f.get('mobile') || '').trim();
      if (!/^\+[1-9]\d{7,14}$/.test(mobile)) return formError('Enter a valid mobile number with country code, for example +919876543210.');
      const btn = e.target.querySelector('button'); busy = true; btn.disabled = true; btn.textContent = 'Creating your workspace…';
      try {
        const result = await api('auth/google/complete', { name: f.get('name'), mobile, role: f.get('role'), terms: f.has('terms'), privacy: f.has('privacy') });
        await sync(); location.hash = result.redirect;
      } catch (error) { formError(error.message); }
      finally { busy = false; btn.disabled = false; btn.textContent = 'Create my workspace'; }
    };
  } catch (error) {
    app.innerHTML = '<div class="auth-page"><section class="auth-card panel"><h1>Unable to continue</h1><p class="modal-text">' + esc(error.message) + '</p><a class="btn primary" href="#home">Back to sign in</a></section></div>';
  }
}

function start(role = undefined, view = 'register') {
  if (view === true) view = 'login';
  if (state.authenticated) { goto('overview'); return; }
  if (view === 'forgot') return forgotModal();
  ui.roleChoice = role || ui.roleChoice || 'creator';
  const login = view === 'login';
  const roleChooser = login ? '' :
    '<div class="role-choice" role="group" aria-label="Account type">' +
      '<button type="button" data-action="chooseRole" data-id="creator" class="' + (ui.roleChoice === 'creator' ? 'selected' : '') + '" aria-pressed="' + (ui.roleChoice === 'creator') + '">' + icon('video', 28) + '<strong>I’m a creator</strong><small>Discover campaigns, submit content, track rewards.</small></button>' +
      '<button type="button" data-action="chooseRole" data-id="agency" class="' + (ui.roleChoice === 'agency' ? 'selected' : '') + '" aria-pressed="' + (ui.roleChoice === 'agency') + '">' + icon('brief', 28) + '<strong>I’m a brand / agency</strong><small>Launch campaigns, review content, record rewards.</small></button>' +
    '</div>';
  const body = googleButton() + '<div class="auth-divider"><span>OR</span></div>' + roleChooser +
    '<form id="start-form" class="form-stack" novalidate>' +
      (login ? '' : '<div class="form-group"><label for="start-name">Your name</label><input class="field" name="name" id="start-name" required maxlength="60" autocomplete="name"></div>') +
      '<div class="form-group"><label for="start-email">Email address</label><input class="field" id="start-email" name="email" required type="email" maxlength="120" autocomplete="email" placeholder="you@example.com"></div>' +
      '<div class="form-group"><label for="start-pw">Password</label><input class="field" name="password" type="password" id="start-pw" required ' + (login ? '' : 'minlength="12"') + ' maxlength="128" autocomplete="' + (login ? 'current-password' : 'new-password') + '">' +
        (login ? '' : '<small>Use at least 12 characters. You can sign in right away; verify your email to launch or join campaigns, submit posts and request payouts.</small>') + '</div>' +
      '<div id="form-error" class="error" role="alert"></div>' +
      '<button class="btn primary fullwidth" type="submit">' + (login ? 'Sign in' : 'Create account') + '</button>' +
      (login ? '<button class="btn ghost fullwidth" data-action="forgotView" type="button">Forgot your password?</button>' : '') +
      '<button class="btn outline fullwidth" data-action="' + (login ? 'registerView' : 'loginView') + '" type="button">' + (login ? 'New here? Create an account' : 'Already have an account? Sign in') + '</button>' +
    '</form>';
  openModal(login ? 'Sign in to Clipadds' : 'Create your Clipadds account', login ? 'Access your creator or agency workspace.' : 'Choose your account type. No ChatGPT account is needed.', body);
  $('#start-form').onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.target), b = e.target.querySelector('button[type=submit]');
    const payload = { email: String(f.get('email') || '').trim(), password: String(f.get('password') || '') };
    if (!login) { payload.name = String(f.get('name') || '').trim(); payload.role = ui.roleChoice; }
    if (!login && payload.name.length < 1) return formError('Enter your name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) return formError('Enter a valid email address.');
    if (login && !payload.password) return formError('Enter your password.');
    if (!login && payload.password.length < 12) return formError('Use at least 12 characters for your password.');
    busy = true; b.disabled = true;
    try {
      const res = await api(login ? 'login' : 'register', payload);
      if (login && res.otpRequired) { otpModal(res, payload); return; }
      await sync();
      const showVerify = !login && (res.devVerifyLink || res.verificationEmailSent);
      // The hashchange handler normally closes open modals; keep the post-registration
      // verification modal open across the navigation to the workspace.
      const target = 'app/overview';
      if (showVerify && location.hash.slice(1) !== target) preserveModalOnHash = true;
      closeModal();
      goto('overview');
      if (route === 'overview') workspace();
      toast('Welcome, ' + state.profile.name);
      if (showVerify) verifyModal(res.devVerifyLink || null, afterAuth, !!res.verificationEmailSent);
      else afterAuth();
    } catch (err) { formError(err.message); }
    finally { busy = false; b.disabled = false; }
  };
}

function afterAuth() {
  if (pendingTemplate && state.role === 'agency') {
    const draft = pendingTemplate;
    pendingTemplate = null;
    openCampaignTemplate(draft);
  }
}

function forgotModal() {
  openModal('Reset your password', 'Enter your account email and we will send a single-use reset link.', `
    <form id="forgot-form" class="form-stack" novalidate>
      <div class="form-group"><label for="forgot-email">Email address</label><input class="field" id="forgot-email" name="email" type="email" required maxlength="120" autocomplete="email" placeholder="you@example.com"></div>
      <div id="forgot-result" aria-live="polite"></div>
      <div class="error" id="form-error" role="alert"></div>
      <button class="btn primary fullwidth" type="submit">Send reset link</button>
      <button class="btn outline fullwidth" type="button" data-action="loginView">Back to sign in</button>
    </form>`);
  $('#forgot-form').onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    const email = String(new FormData(e.target).get('email') || '').trim();
    const b = e.target.querySelector('button[type=submit]');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return formError('Enter a valid email address.');
    busy = true; b.disabled = true; $('#form-error').textContent = '';
    try {
      const res = await api('password/forgot', { email });
      const note = 'Email delivery is not connected in this environment, so the link is shown here instead of being emailed. It expires in one hour and works once.';
      $('#forgot-result').innerHTML = res.devResetLink
        ? '<p class="success-note">' + icon('check', 18) + ' Reset link created for this local environment.</p>' + linkBox(res.devResetLink, 'Local development reset link', note)
        : '<p class="success-note">' + icon('check', 18) + ' ' + esc(res.message || 'If an account exists for that email, a password reset link has been emailed to it.') + '</p>';
    } catch (err) { formError(err.message); }
    finally { busy = false; b.disabled = false; }
  };
}

// Sign-in OTP step: the password was accepted, now confirm the 6-digit code sent to the email.
// On localhost without an email provider configured, the API returns the code as devOtp and it
// is shown in the dialog (email delivery is not connected) so the flow can be tested offline.
function otpModal(data, credentials) {
  let otp = data;
  const devNote = otp.devOtp
    ? '<div class="dev-link-box"><strong>Local development code</strong><span>Email delivery is not connected here, so the code is shown in the app instead of being emailed.</span><span style="font-size:24px;font-weight:700;letter-spacing:6px">' + esc(otp.devOtp) + '</span></div>'
    : '';
  const intro = otp.devOtp
    ? '<p class="modal-text">Verify <strong>' + esc(credentials.email) + '</strong> with the 6-digit code below. It expires in 10 minutes.</p>'
    : '<p class="modal-text">We sent a 6-digit verification code to <strong>' + esc(credentials.email) + '</strong>. It expires in 10 minutes.</p>';
  const body = intro + devNote +
    '<form id="otp-form" class="form-stack" novalidate>' +
      '<div class="form-group"><label for="otp-code">6-digit verification code</label><input class="field" id="otp-code" name="code" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="one-time-code" required placeholder="123456"></div>' +
      '<div id="form-error" class="error" role="alert"></div>' +
      '<button class="btn primary fullwidth" type="submit">Verify &amp; sign in</button>' +
      '<button class="btn ghost fullwidth" type="button" data-otp="resend">Resend code</button>' +
      '<button class="btn outline fullwidth" type="button" data-action="loginView">Use a different account</button>' +
    '</form>';
  openModal('Verify your sign-in', 'Email verification protects campaign budgets and creator rewards.', body);
  const form = $('#otp-form');
  form.onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    const code = String(new FormData(form).get('code') || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(code)) return formError('Enter the 6-digit code from your email.');
    busy = true; const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      await api('login/otp/verify', { otpId: otp.otpId, code });
      await sync();
      closeModal();
      goto('overview');
      if (route === 'overview') workspace();
      toast('Welcome, ' + state.profile.name);
      afterAuth();
    } catch (err) { formError(err.message); }
    finally { busy = false; btn.disabled = false; }
  };
  form.querySelector('[data-otp="resend"]').onclick = async () => {
    if (busy) return;
    busy = true;
    try {
      const fresh = await api('login/otp/resend', { otpId: otp.otpId });
      busy = false;
      otpModal(fresh, credentials);
      toast('A new code was sent to your email');
    } catch (err) { formError(err.message); }
    finally { busy = false; }
  };
}

let verifyLink = null;
function verifyModal(link, onClose, emailed) {
  verifyLink = link || null;
  verifyCallback = onClose || null;
  const note = 'Email delivery is not connected in this environment, so the single-use verification link is shown here instead of being emailed. It expires in 24 hours.';
  const content = link
    ? linkBox(link, 'Verification link', note)
    : emailed
      ? notice('We sent a verification link to <strong>' + esc(state.profile.email) + '</strong>. Open it to verify your email. It expires in 24 hours and can be used once. If you do not see it, check your spam folder or resend the email.')
      : notice('Email delivery is not connected in this environment, so the link could not be sent automatically. Email delivery is a later stage; an administrator can still assist with verification.');
  const body = '<p class="modal-text">Confirm the email address for <strong>' + esc(state.profile.email) + '</strong> to unlock campaigns, submissions and payouts.</p>' + content +
    '<div class="form-actions">' +
      '<button type="button" class="btn outline" data-action="verifyLater">Later</button>' +
      (link ? '<button type="button" class="btn primary" data-action="verifyNow">Verify email now</button>' : '') +
      (!link && emailed ? '<button type="button" class="btn primary" data-action="verifyEmail">Resend email</button>' : '') +
      (link ? '<a class="btn ghost" href="' + esc(link) + '">Open verification link</a>' : '') +
    '</div>';
  openModal('Verify your email address', 'Verification protects campaign budgets and creator rewards.', body);
}

function renderAuthAction(h) {
  const parts = h.slice(1).split('/');
  const kind = parts[0], token = parts[1] || '';
  route = 'home';
  const shell = inner => { app.innerHTML = '<div class="auth-page"><div class="auth-card panel">' + brand() + inner + '</div></div>'; };
  if (!/^[a-f0-9]{64}$/.test(token)) {
    shell('<h1>Link not valid</h1><p class="modal-text">This link is incomplete or malformed. Request a new one from the sign-in dialog.</p><a class="btn primary" href="#home" data-go="home">Back to home</a>');
    return;
  }
  if (kind === 'verify') {
    shell('<h1>Verifying your email…</h1><p class="modal-text" id="auth-status">One moment.</p>');
    (async () => {
      try {
        await api('verify/confirm', { token });
        try { await sync(); } catch { /* ignore */ }
        shell('<h1>Email verified</h1><p class="modal-text">Your email address is verified. Campaign, submission and payout actions are now unlocked for this account.</p><div class="form-actions" style="justify-content:flex-start">' + (state.authenticated ? button('Go to dashboard', 'dashboard', 'primary') : '<a class="btn primary" href="#home" data-go="home">Back to home</a>') + '</div>');
        toast('Email verified');
      } catch (e) {
        shell('<h1>Link not valid</h1><p class="modal-text">' + esc(e.message) + '</p><p class="modal-text">Sign in and choose “Verify email” to send a fresh link.</p><div class="form-actions" style="justify-content:flex-start"><a class="btn primary" href="#home" data-go="home">Back to home</a>' + (state.authenticated ? '' : button('Sign in', 'dashboard', 'outline')) + '</div>');
      }
    })();
    return;
  }
  if (kind === 'reset') {
    shell('<h1>Choose a new password</h1><p class="modal-text">Use at least 12 characters. Resetting signs out every existing session for this account.</p><form id="reset-form" class="form-stack" novalidate><div class="form-group"><label for="reset-pw">New password</label><input class="field" id="reset-pw" name="password" type="password" required minlength="12" maxlength="128" autocomplete="new-password"></div><div class="form-group"><label for="reset-pw2">Confirm new password</label><input class="field" id="reset-pw2" name="confirm" type="password" required minlength="12" maxlength="128" autocomplete="new-password"></div><div class="error" id="reset-error" role="alert"></div><button class="btn primary" type="submit">Reset password</button></form>');
    $('#reset-form').onsubmit = async e => {
      e.preventDefault();
      if (busy) return;
      const f = new FormData(e.target), pw = String(f.get('password') || ''), pw2 = String(f.get('confirm') || '');
      const err = $('#reset-error');
      err.textContent = '';
      if (pw.length < 12) { err.textContent = 'Use at least 12 characters.'; return; }
      if (pw !== pw2) { err.textContent = 'The passwords do not match.'; return; }
      busy = true; const b = e.target.querySelector('button[type=submit]'); b.disabled = true;
      try {
        await api('password/reset', { token, password: pw });
        try { await sync(); } catch { /* ignore */ }
        shell('<h1>Password updated</h1><p class="modal-text">Your password has been changed and previous sessions were signed out. Sign in with your new password.</p><div class="form-actions" style="justify-content:flex-start">' + button('Sign in', 'dashboard', 'primary') + '<a class="btn outline" href="#home" data-go="home">Back to home</a></div>');
        toast('Password updated');
      } catch (ex) { err.textContent = ex.message; }
      finally { busy = false; b.disabled = false; }
    };
    return;
  }
  shell('<h1>Page not found</h1><p class="modal-text">This link is not recognised.</p><a class="btn primary" href="#home" data-go="home">Back to home</a>');
}

// ---------------------------------------------------------------------------
// Campaign modal + wizard
// ---------------------------------------------------------------------------
const windowState = c => {
  const d = new Date().toISOString().slice(0, 10);
  return { started: !c.starts || c.starts <= d, ended: !!c.ends && c.ends < d };
};
const canJoin = c => c.status === 'Active' && !c.suspended && windowState(c).started && !windowState(c).ended;
const marketNames = ids => ids?.length ? ids.map(id => geoCountries.find(g => g.id === id)?.name || id).join(', ') : 'All markets';

function showCampaign(id) {
  const c = findCampaign(id);
  if (!c) return;
  const mine = state.authenticated && state.role === 'agency' && c.owner === state.profile.id;
  const joined = state.joined.includes(id);
  const win = windowState(c);
  const open = canJoin(c);
  let actions = '';
  if (mine) actions = button('Edit campaign', 'editCampaign', 'outline', 'data-id="' + esc(id) + '"');
  else if (joined) actions = (open ? button('Submit clip', 'submit', 'primary', 'data-id="' + esc(id) + '"') : '') + button('Leave campaign', 'leave', 'outline', 'data-id="' + esc(id) + '"');
  else actions = button('Join campaign', 'join', 'primary', 'data-id="' + esc(id) + '" ' + (open ? '' : 'disabled'));
  const reason = c.suspended ? 'Suspended by Clipadds administration' + (c.moderationNote ? ': ' + c.moderationNote : '') : c.status !== 'Active' ? 'This campaign is ' + c.status.toLowerCase() + ' and not accepting new creators' : !win.started ? 'This campaign starts on ' + c.starts : win.ended ? 'This campaign ended on ' + c.ends : '';
  openModal(c.title, c.brand + ' · ' + c.category, cover(c) +
    '<div class="modal-stats"><div><small>Reward per 1,000 views</small><strong style="color:var(--accent)">' + money(c.rate) + '</strong></div><div><small>Campaign budget</small><strong>' + money(c.budget) + '</strong></div></div>' +
    '<div class="progress"><span style="width:' + Math.min(100, spent(c) / c.budget * 100) + '%"></span></div>' +
    '<div class="budget-row"><span>' + money(spent(c)) + ' rewarded</span><span>' + status(c.suspended ? 'Suspended' : c.status) + '</span></div>' +
    (reason ? notice(esc(reason), 'warn-line') : '') +
    (c.sourceVideo ? '<div class="modal-info"><strong>Source video (uploaded by Clipadds admin)</strong><video controls preload="metadata" playsinline src="' + esc(c.sourceVideo) + '" style="width:100%;max-height:360px;border-radius:12px;background:#000;display:block;margin:8px 0 6px"></video><small>Only the Clipadds admin can upload source videos. Create your clip from this source, publish it on the selected platform and submit its public clip link.</small></div>' : '') +
    '<div class="modal-info">' +
      (c.objective ? '<strong>Objective</strong><br>' + esc(c.objective) + '<br><br>' : '') +
      '<strong>Campaign brief</strong><br>' + esc(c.description) + '<br><br>' +
      '<strong>Creator rules</strong><br>' + esc(c.requirements) + '<br><br>' +
      '<strong>Platforms</strong><br>' + esc(c.platforms.join(', ')) + '<br><br>' +
      '<strong>Target markets</strong><br>' + esc(marketNames(c.targets)) + '<br><br>' +
      '<strong>Campaign window</strong><br>' + esc(c.starts || 'No start date') + ' → ' + esc(c.ends || 'No end date') + '<br><br>' +
      (c.sourceVideo ? '' : '<strong>Source material</strong><br>No source video uploaded by Clipadds admin yet. Follow the brief and use only content you have rights to.<br><br>') +
      '<strong>Funding</strong><br>' + (c.funding === 'unfunded' ? 'Unfunded test campaign · rewards are recorded only and no funds are held. Payment processing is not connected.' : esc(c.funding)) +
    '</div>' +
    (mine ? notice('Share the brief with creators. Review submissions to record eligible views and rewards.') : '') +
    '<div class="form-actions">' + actions + '</div>');
}

function openCampaignTemplate({ category = 'Clipping', targets = [], rate = null, budget = null, title = '', description = '', mode = null } = {}) {
  if (!state.authenticated) { pendingTemplate = { category, targets, rate, budget, title, description, mode }; start('agency'); return; }
  if (state.role !== 'agency') { toast('Create campaigns using an agency account.'); return; }
  campaignForm();
  const el = $('#camp-category'); if (el) el.value = category;
  const r = $('#camp-rate'); if (rate && r) r.value = rate;
  const b = $('#camp-budget'); if (budget && b) b.value = budget;
  if (title) $('#camp-title').value = title;
  if (description) $('#camp-desc').value = description;
  const sel = $('#camp-targets');
  if (sel && targets.length) [...sel.options].forEach(o => { o.selected = targets.includes(o.value); });
  if (mode === 'Draft') { const s = $('#camp-title'); s?.focus(); toast('Prefilled as a draft — choose “Save as draft” to keep it private.'); }
}

function campaignForm(id) {
  if (!signed('agency')) return;
  const c = id ? findCampaign(id) : null;
  if (c && c.status === 'Archived') { toast('Archived campaigns are read-only.'); return; }
  const p = (k, d = '') => esc(c ? (c[k] ?? d) : d);
  const selector = c ? 'Edit' : null;
  const body = `
  <form id="campaign-form" class="form-stack" novalidate>
    <div class="form-grid">
      <div class="form-group"><label for="camp-brand">Brand name</label><input class="field" name="brand" id="camp-brand" required maxlength="40" value="${p('brand')}" placeholder="Your brand"></div>
      <div class="form-group"><label for="camp-category">Category</label><select id="camp-category" name="category">${['Clipping', 'Logo', 'UGC', 'Music'].map(s => '<option ' + (s === c?.category ? 'selected' : '') + '>' + s + '</option>').join('')}</select></div>
      <div class="form-group full"><label for="camp-title">Campaign title</label><input class="field" id="camp-title" name="title" required maxlength="70" value="${p('title')}" placeholder="Create something unforgettable"></div>
      <div class="form-group full"><label for="camp-objective">Objective <span class="optional">(optional)</span></label><input class="field" id="camp-objective" name="objective" maxlength="160" value="${p('objective')}" placeholder="What should this campaign achieve?"></div>
      <div class="form-group"><label for="camp-rate">Reward / 1K views ($)</label><input class="field" id="camp-rate" name="rate" type="number" min="1" max="100000" step="1" required value="${p('rate')}" placeholder="120"></div>
      <div class="form-group"><label for="camp-budget">Total budget ($)</label><input class="field" id="camp-budget" name="budget" type="number" min="1" max="100000000" step="1" required value="${p('budget')}" placeholder="50000"></div>
      <div class="form-group"><label for="camp-starts">Start date <span class="optional">(optional)</span></label><input class="field" id="camp-starts" name="starts" type="date" value="${p('starts')}"></div>
      <div class="form-group"><label for="camp-ends">End date <span class="optional">(optional)</span></label><input class="field" id="camp-ends" name="ends" type="date" value="${p('ends')}"></div>
      <div class="form-group full"><label>Allowed platforms</label><div class="check-row">${Object.keys(platforms).map(x => '<label><input type="checkbox" name="platforms" value="' + x + '" ' + ((c?.platforms || ['Instagram', 'YouTube']).includes(x) ? 'checked' : '') + '>' + x + '</label>').join('')}</div></div>
      <div class="form-group full"><label for="camp-targets">Target markets <span class="optional">(optional · hold Ctrl or Command to select several)</span></label><select class="target-select" id="camp-targets" name="targets" multiple size="4">${geoCountries.map(g => '<option value="' + g.id + '" ' + ((c?.targets || []).includes(g.id) ? 'selected' : '') + '>' + esc(g.flag + ' ' + g.name) + '</option>').join('')}</select><small>Leave empty for no geographic restriction. Targeting is checked during manual review; geographic view verification is not connected.</small></div>
      <div class="form-group full"><label for="camp-desc">Campaign brief</label><textarea id="camp-desc" name="description" maxlength="1000" required placeholder="Describe the content you want…">${p('description')}</textarea></div>
      <div class="form-group full"><label for="camp-req">Creator rules and requirements</label><textarea id="camp-req" name="requirements" maxlength="1000" required placeholder="Length, format, rights, disclosure and eligibility requirements…">${p('requirements')}</textarea></div>
    </div>
    <div class="modal-info">Campaigns are created as <strong>unfunded</strong> records. Approving a submission records a reward against the campaign budget, but no funds are collected or transferred because payment processing is not connected.</div>
    <div class="error" id="form-error" role="alert"></div>
    <div class="form-actions">
      ${c ? '<button class="btn primary" type="submit">Save changes</button>' : '<button class="btn outline" type="submit" name="intent" value="draft">Save as draft</button><button class="btn primary" type="submit" name="intent" value="publish">Publish campaign</button>'}
    </div>
  </form>`;
  openModal(c ? 'Edit campaign' : 'Create a campaign', 'Define the offer and content guidelines for creators.', body);
  $('#campaign-form').onsubmit = e => {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.target), ps = f.getAll('platforms');
    const rate = Number(f.get('rate')), budget = Number(f.get('budget'));
    const intent = e.submitter?.value === 'draft' ? 'Draft' : 'Active';
    const vals = {
      brand: String(f.get('brand') || '').trim(), title: String(f.get('title') || '').trim(), category: String(f.get('category') || ''),
      objective: String(f.get('objective') || '').trim(), rate, budget, platforms: ps, targets: f.getAll('targets'),
      description: String(f.get('description') || '').trim(), requirements: String(f.get('requirements') || '').trim(),
      starts: String(f.get('starts') || ''), ends: String(f.get('ends') || '')
    };
    if (!vals.brand || !vals.title || !vals.description || !vals.requirements) return formError('Complete the brand, title, brief and creator rules.');
    if (!ps.length) return formError('Select at least one platform.');
    if (!Number.isInteger(rate) || rate < 1 || rate > 100000) return formError('Enter a whole-number reward rate between $1 and $100,000.');
    if (!Number.isInteger(budget) || budget < rate) return formError('Budget must be a whole number at least equal to the reward rate.');
    if (c && budget < spent(c)) return formError('Budget cannot be lower than rewards already recorded (' + money(spent(c)) + ').');
    if (vals.starts && vals.ends && vals.starts > vals.ends) return formError('The end date must be on or after the start date.');
    if (!c && intent === 'Active' && vals.ends && vals.ends < new Date().toISOString().slice(0, 10)) return formError('The end date cannot be in the past for a published campaign. Save it as a draft instead.');
    perform('campaign', c ? { ...vals, id: c.id } : { ...vals, mode: intent }, { page: 'manage', message: c ? 'Campaign updated' : intent === 'Draft' ? 'Draft saved' : 'Campaign published' });
  };
}

// ---------------------------------------------------------------------------
// Creator: submit post
// ---------------------------------------------------------------------------
function submitModal(id) {
  if (!signed('creator')) return;
  if (!state.profile.emailVerified) { toast('Verify your email address before submitting posts.'); verifyEmail(); return; }
  const cs = state.campaigns.filter(c => state.joined.includes(c.id) && canJoin(c));
  if (!cs.length) { openModal('Submit your clip', 'Join an active campaign before submitting a clip link.', button('Discover campaigns', 'browse', 'primary')); return; }
  const chosen = cs.find(c => c.id === id) || cs[0];
  const brief = c => 'Brief: ' + c.description + ' · Rules: ' + c.requirements + ' · Target markets: ' + marketNames(c.targets);
  openModal('Submit a clip', 'Add your published clip link and enter its current views for manual review. Only Clipadds admin can upload source videos; creators submit a public clip link.', `
    <form id="submit-form" class="form-stack" novalidate>
      <div class="form-group"><label for="sub-campaign">Campaign</label><select name="campaign" id="sub-campaign" required>${cs.map(c => '<option value="' + esc(c.id) + '" ' + (c.id === chosen.id ? 'selected' : '') + '>' + esc(c.title) + '</option>').join('')}</select><small id="sub-brief">${esc(brief(chosen))}</small></div>
      <div class="form-group"><label for="sub-platform">Platform</label><select name="platform" id="sub-platform"></select></div>
      <div class="form-group"><label for="sub-url">Public clip URL</label><input class="field" name="url" id="sub-url" type="url" required placeholder="https://www.instagram.com/reel/…" autocomplete="off"><small>Use the public HTTPS link to your published clip on the selected platform. Each post can be submitted once. Video files cannot be uploaded by creators.</small></div>
      <div class="form-group"><label for="sub-views">Current views (manual)</label><input class="field" name="views" id="sub-views" type="number" min="0" max="1000000000" step="1" required placeholder="1000"><small>Views are not verified automatically. The agency enters the eligible view count during review.</small></div>
      <label class="check-single"><input type="checkbox" name="rights" id="sub-rights" required> I own this post and have the rights and permissions required by the campaign brief, including any music, footage or brand material used.</label>
      <div class="error" id="form-error" role="alert"></div>
      <button class="btn primary" type="submit">Submit clip link for review</button>
    </form>`);
  const populate = () => { const c = findCampaign($('#sub-campaign').value); if (!c) return; $('#sub-platform').innerHTML = c.platforms.map(x => '<option>' + esc(x) + '</option>').join(''); $('#sub-brief').textContent = brief(c); };
  populate();
  $('#sub-campaign').onchange = populate;
  $('#submit-form').onsubmit = e => {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.target);
    let url;
    try { url = new URL(String(f.get('url'))); } catch { return formError('Enter a valid public post link.'); }
    if (url.protocol !== 'https:') return formError('Use a secure HTTPS post URL.');
    const p = String(f.get('platform'));
    const domains = { Instagram: ['instagram.com'], YouTube: ['youtube.com', 'youtu.be'], TikTok: ['tiktok.com'], X: ['x.com', 'twitter.com'] };
    if (!domains[p]?.some(d => url.hostname === d || url.hostname.endsWith('.' + d))) return formError('The URL must belong to the selected platform.');
    url.hash = '';
    if (p !== 'YouTube') url.search = '';
    if (state.submissions.some(s => s.url === url.href)) return formError('This post has already been submitted.');
    const views = Number(f.get('views'));
    if (!Number.isInteger(views) || views < 0) return formError('Enter the current view count as a whole number.');
    if (!$('#sub-rights').checked) return formError('Confirm that you own the post and have the required rights.');
    perform('submit', { campaign: String(f.get('campaign')), platform: p, url: url.href, views, rights: true }, { page: 'submissions', message: 'Post submitted for review' });
  };
}

// ---------------------------------------------------------------------------
// Agency: review submission
// ---------------------------------------------------------------------------
function review(id) {
  const s = state.submissions.find(x => x.id === id), c = s && findCampaign(s.campaign);
  if (!s || !c) return;
  const pending = s.status === 'Pending';
  const remaining = Math.max(0, c.budget - spent(c));
  const rewardFor = v => Math.round((Number(v) || 0) * c.rate / 1000);
  openModal('Review submission', c.title + ' · ' + s.creator, `
    <div class="modal-info">
      <strong>Platform:</strong> ${esc(s.platform)}<br><strong>Post:</strong> ${urlLink(s)}<br><strong>Submitted:</strong> ${esc(s.created)}<br><strong>Status:</strong> ${status(s.status)}<br>
      <strong>Target markets:</strong> ${esc(marketNames(c.targets))}<br><strong>Reported views:</strong> ${number(s.views)}
      ${s.adminFlag ? '<br><strong style="color:#ffb3a6">Clipadds admin flag:</strong> ' + esc(s.adminFlag) : ''}
      ${!pending && s.reviewedAt ? '<br><strong>Reviewed:</strong> ' + esc(formatWhen(s.reviewedAt)) : ''}
    </div>
    <form id="review-form" class="form-stack" novalidate>
      <div class="form-group"><label for="review-views">Eligible view count (manual)</label><input class="field" name="views" id="review-views" type="number" min="0" max="1000000000" step="1" required value="${Number(s.views) || 0}" ${pending ? '' : 'disabled'}><small>Check the post, brief and target markets before entering eligible views. Automated view and location verification is not connected.</small></div>
      <div class="modal-info"><strong>Calculated reward</strong><br><span id="review-reward" style="font-size:24px;color:var(--accent);font-weight:800">${money(pending ? rewardFor(s.views) : earnings(s))}</span><br><small>Rate ${money(c.rate)} per 1,000 views · Remaining budget ${money(remaining)} of ${money(c.budget)}</small></div>
      ${pending ? '<div class="form-group"><label for="review-reason">Review note / rejection reason</label><textarea id="review-reason" name="reason" maxlength="500" placeholder="Required when rejecting: tell the creator what was wrong and what to fix."></textarea></div>' : (s.reason ? '<div class="modal-info"><strong>Review note / reason</strong><br>' + esc(s.reason) + '</div>' : '')}
      <div class="error" id="form-error" role="alert"></div>
      ${pending ? '<div class="form-actions"><button type="button" class="btn danger" data-action="reject" data-id="' + esc(s.id) + '">Reject</button><button class="btn primary" type="submit">Approve &amp; record reward</button></div>' : ''}
    </form>`);
  if (!pending) return;
  const views = $('#review-views'), out = $('#review-reward');
  views.oninput = () => { out.textContent = money(rewardFor(views.value)); };
  $('#review-form').onsubmit = e => {
    e.preventDefault();
    if (busy) return;
    const v = Number(views.value), r = rewardFor(v);
    if (!Number.isInteger(v) || v < 0) return formError('Enter a valid whole number of views.');
    if (r > remaining) return formError('This reward (' + money(r) + ') would exceed the remaining campaign budget (' + money(remaining) + ').');
    perform('review', { id: s.id, views: v, status: 'Approved', reason: String($('#review-reason')?.value || '').trim() }, { message: 'Submission approved; reward recorded' });
  };
}

// ---------------------------------------------------------------------------
// Creator: payout request
// ---------------------------------------------------------------------------
function payout() {
  if (!signed('creator')) return;
  if (!state.profile.emailVerified) { toast('Verify your email address before requesting a payout.'); verifyEmail(); return; }
  const avail = state.wallet.available;
  if (avail <= 0) { toast('No recorded rewards are available to request.'); return; }
  openModal('Request payout', 'Record a request for manual review and transfer.', `
    <div class="modal-info">Available balance: <strong>${money(avail)}</strong><br><small>Requesting moves this amount into “Awaiting transfer” until an administrator approves, rejects or records the manual transfer. No bank details are collected here and no money moves automatically.</small></div>
    <form id="payout-form" class="form-stack" novalidate>
      <div class="form-group"><label for="amount">Amount ($)</label><input class="field" id="amount" name="amount" type="number" min="1" max="${avail}" step="1" required value="${avail}"></div>
      <div class="error" id="form-error" role="alert"></div>
      <button type="submit" class="btn primary">Record request</button>
    </form>`);
  $('#payout-form').onsubmit = e => {
    e.preventDefault();
    if (busy) return;
    const amount = Number(new FormData(e.target).get('amount'));
    if (!Number.isInteger(amount) || amount < 1 || amount > avail) return formError('Enter a whole-number amount within your available balance.');
    perform('payout', { amount }, { message: 'Payout request recorded. No funds transferred.' });
  };
}

// ---------------------------------------------------------------------------
// Notifications + email verification actions
// ---------------------------------------------------------------------------
function notificationsModal() {
  const items = state.notifications;
  const body = items.length
    ? items.map(n => '<div class="activity-row' + (n.read ? '' : ' unread') + '"><div class="activity-icon">' + icon(n.read ? 'bell' : 'mail', 17) + '</div><div><h4>' + esc(n.title) + '</h4><p>' + esc(n.body) + '</p><small>' + esc(formatWhen(n.created)) + '</small></div>' +
        (n.read ? '' : '<button type="button" class="icon-btn" aria-label="Mark “' + esc(n.title) + '” as read" title="Mark as read" data-action="readNotification" data-id="' + esc(n.id) + '">' + icon('check', 16) + '</button>') + '</div>').join('') +
        (state.unread ? '<div class="form-actions"><button type="button" class="btn outline" data-action="readNotifications">Mark all as read</button></div>' : '')
    : '<p style="color:var(--muted)">You’re all caught up. Updates about submissions, campaigns and payouts will appear here.</p>';
  openModal('Notifications', state.unread ? state.unread + ' unread update' + (state.unread === 1 ? '' : 's') : 'Your latest workspace updates', body);
}

// ---------------------------------------------------------------------------
// Global workspace search (Ctrl/Cmd + K)
// ---------------------------------------------------------------------------
function commandResults(q) {
  const query = String(q || '').trim().toLowerCase();
  const match = (...parts) => !query || parts.join(' ').toLowerCase().includes(query);
  const pages = (state.role === 'creator' ? navCreator : navAgency)
    .filter(([r, , label]) => match(label, r))
    .map(([r, i, label]) => ({ r, i, label }));
  const campaigns = state.campaigns.filter(c => match(c.title, c.brand, c.category)).slice(0, query ? 6 : 3);
  const submissionPage = state.role === 'creator' ? 'submissions' : 'reviews';
  const subs = state.submissions.filter(s => {
    const c = findCampaign(s.campaign);
    return match(s.url || '', s.platform, s.status, c?.title || '', c?.brand || '');
  }).slice(0, query ? 6 : 3);
  let html = '';
  if (pages.length) {
    html += '<div class="command-group">Pages</div>' + pages.map(p =>
      '<button type="button" class="command-item" data-go="' + p.r + '"><span class="ci-ico">' + icon(p.i, 16) + '</span><span><strong>' + esc(p.label) + '</strong></span></button>').join('');
  }
  if (campaigns.length) {
    html += '<div class="command-group">' + (query ? 'Campaigns' : 'Recent campaigns') + '</div>' + campaigns.map(c =>
      '<button type="button" class="command-item" data-action="campaign" data-id="' + esc(c.id) + '"><span class="ci-ico">' + icon('campaign', 16) + '</span><span><strong>' + esc(c.title) + '</strong><small>' + esc(c.brand) + ' · ' + esc(c.status) + (c.suspended ? ' · Suspended' : '') + '</small></span></button>').join('');
  }
  if (subs.length) {
    html += '<div class="command-group">' + (query ? 'Submissions' : 'Recent submissions') + '</div>' + subs.map(s => {
      const c = findCampaign(s.campaign);
      return '<button type="button" class="command-item" data-go="' + submissionPage + '"><span class="ci-ico">' + icon(platforms[s.platform] || 'video', 16) + '</span><span><strong>' + esc(c?.title || 'Campaign') + '</strong><small>' + esc(s.platform) + ' · ' + esc(s.status) + ' · ' + number(s.views) + ' views</small></span></button>';
    }).join('');
  }
  if (!html) html = '<div class="command-empty">No pages, campaigns or submissions match “' + esc(String(q || '').trim()) + '”.</div>';
  return html;
}

function openCommand() {
  if (!state.authenticated) return;
  openModal('Search workspace', 'Jump to a page, campaign or submission. Press Esc to close.', `
    <div class="search-box command-search">${icon('search', 18)}<input id="command-input" type="search" placeholder="Search pages, campaigns, submissions…" autocomplete="off" maxlength="80" aria-label="Search workspace"></div>
    <div id="command-results" class="command-results" role="listbox" aria-label="Search results"></div>
    <p class="command-hint">Tip: press <kbd>Ctrl</kbd> + <kbd>K</kbd> in the workspace to open search. Enter opens the first result.</p>`);
  const input = $('#command-input');
  if (!input) return;
  const update = () => { const box = $('#command-results'); if (box) box.innerHTML = commandResults(input.value); };
  input.oninput = update;
  input.onkeydown = e => {
    if (e.key === 'Enter') { e.preventDefault(); $('#command-results [data-go],#command-results [data-action]')?.click(); }
  };
  update();
  setTimeout(() => input.focus(), 20);
}

async function verifyEmail() {
  if (!state.authenticated) { start(undefined, 'login'); return; }
  if (state.profile.emailVerified) { toast('Your email address is already verified.'); return; }
  const cb = verifyCallback;
  try {
    const res = await api('verify/resend', {});
    verifyModal(res.devVerifyLink || null, cb, !!res.verificationEmailSent);
  } catch (e) { toast(e.message); }
}

async function verifyNow() {
  if (busy || !verifyLink) return;
  busy = true;
  const btn = modalRoot.querySelector('[data-action="verifyNow"]');
  if (btn) btn.disabled = true;
  try {
    await api('verify/confirm', { token: verifyLink.split('/').pop() });
    await sync();
    const cb = verifyCallback; verifyCallback = null;
    verifyLink = null;
    closeModal();
    if (route !== 'home' && state.authenticated) workspace(); else getRoute();
    toast('Email verified');
    cb?.();
  } catch (e) { formError(e.message); if (btn) btn.disabled = false; }
  finally { busy = false; }
}

// ---------------------------------------------------------------------------
// CSV export (authorized campaign records for the signed-in agency)
// ---------------------------------------------------------------------------
function exportCsv() {
  const rows = [['Campaign', 'Creator', 'Platform', 'Video URL', 'Views', 'Status', 'Reward USD', 'Submitted', 'Review note'],
    ...state.submissions.map(s => [findCampaign(s.campaign)?.title, s.creator, s.platform, s.url, s.views, s.status, earnings(s), s.created, s.reason || ''])];
  const csv = rows.map(r => r.map(v => '"' + String(v ?? '').replace(/^[=+@-]/, "'$&").replace(/"/g, '""') + '"').join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'clipadds-submissions.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('CSV exported');
}

// ---------------------------------------------------------------------------
// Global event handlers
// ---------------------------------------------------------------------------
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action],[data-go],[data-section]');
  if (!el) return;
  if (el.dataset.go) {
    e.preventDefault(); closeModal(); goto(el.dataset.go);
    if (el.dataset.go === route) { if (route === 'home') getRoute(); else workspace(); }
    return;
  }
  if (el.dataset.section) { e.preventDefault(); $('#navlinks')?.classList.remove('open'); document.getElementById(el.dataset.section)?.scrollIntoView({ behavior: 'smooth' }); return; }
  const id = el.dataset.id;
  switch (el.dataset.action) {
    case 'overlay': if (e.target === el) closeModal(); break;
    case 'close': closeModal(); break;
    case 'menu': $('#navlinks')?.classList.toggle('open'); break;
    case 'sidebar': $('#sidebar')?.classList.toggle('open'); break;
    case 'googleStart': beginGoogle(el); break;
    case 'googleLink': googleLinkModal(); break;
    case 'start': start(); break;
    case 'creator': start('creator'); break;
    case 'agency': start('agency'); break;
    case 'chooseRole':
      ui.roleChoice = id;
      document.querySelectorAll('.role-choice button').forEach(b => { const on = b.dataset.id === id; b.classList.toggle('selected', on); b.setAttribute('aria-pressed', String(on)); });
      break;
    case 'dashboard': if (state.authenticated) { closeModal(); goto('overview'); } else start(undefined, 'login'); break;
    case 'loginView': start(ui.roleChoice, 'login'); break;
    case 'registerView': start(ui.roleChoice, 'register'); break;
    case 'forgotView': start(undefined, 'forgot'); break;
    case 'logout': perform('logout', {}, { page: 'home', message: 'Signed out' }); break;
    case 'how': ui.how = id; document.querySelectorAll('.switch button').forEach(b => b.classList.toggle('active', b.dataset.id === id)); $('#steps').innerHTML = steps(); break;
    case 'browse':
      closeModal();
      if (state.role === 'agency' && state.authenticated) { toast('Join and submit campaigns using a creator account.'); break; }
      if (route === 'discover') workspace(); else goto('discover');
      break;
    case 'campaign': showCampaign(id); break;
    case 'join': if (signed('creator')) { if (!state.profile.emailVerified) { toast('Verify your email address before joining campaigns.'); verifyEmail(); break; } perform('join', { id }, { page: 'joined', message: 'Campaign joined' }); } break;
    case 'leave': if (signed('creator')) perform('leave', { id }, { message: 'Campaign removed from your list' }); break;
    case 'category': ui.category = id; workspace(); break;
    case 'clearFilters': ui.search = ''; ui.category = 'All'; ui.platform = 'All'; ui.sort = 'Recommended'; workspace(); break;
    case 'filterSubmission': ui.submissionFilter = id; workspace(); break;
    case 'submit': closeModal(); submitModal(id); break;
    case 'newCampaign': campaignForm(); break;
    case 'editCampaign': closeModal(); campaignForm(id); break;
    case 'campaignStatus': {
      if (!signed('agency')) break;
      const c = findCampaign(id);
      if (!c) break;
      const next = el.dataset.status;
      if (next === 'Active' && c.suspended) { toast('This campaign is suspended by Clipadds administration and cannot be published.'); break; }
      if (next === 'Closed') { confirmModal('Close campaign?', '“' + c.title + '” will stop accepting joins and submissions. You can still review submissions that are already pending.', () => perform('campaign/status', { id, status: next }, { message: 'Campaign closed' }), 'Close campaign'); break; }
      if (next === 'Archived') { confirmModal('Archive campaign?', '“' + c.title + '” becomes read-only. Pending submissions can no longer be approved or rejected and the campaign cannot be reopened.', () => perform('campaign/status', { id, status: next }, { message: 'Campaign archived' }), 'Archive campaign'); break; }
      perform('campaign/status', { id, status: next }, { message: next === 'Active' ? (c.status === 'Draft' ? 'Campaign published' : 'Campaign resumed') : 'Campaign paused' });
      break;
    }
    case 'confirmYes': { const fn = confirmCallback; confirmCallback = null; closeModal(); fn?.(); break; }
    case 'review': if (signed('agency')) review(id); break;
    case 'reject': {
      if (!signed('agency')) break;
      const reason = String($('#review-reason')?.value || '').trim();
      if (reason.length < 3) { formError('Add a short rejection reason (at least 3 characters) so the creator knows what to fix.'); $('#review-reason')?.focus(); break; }
      perform('review', { id, status: 'Rejected', reason }, { message: 'Submission rejected; the creator can see the reason' });
      break;
    }
    case 'payout': payout(); break;
    case 'period':
      if (!['7', '30', '90'].includes(String(el.dataset.days))) break;
      ui.period = String(el.dataset.days);
      workspace();
      break;
    case 'command': openCommand(); break;
    case 'collapseSidebar': {
      const ws = $('.workspace');
      if (!ws) break;
      const next = !ws.classList.contains('collapsed');
      ws.classList.toggle('collapsed', next);
      try { localStorage.setItem('clipadds_side_collapsed', next ? '1' : '0'); } catch { /* storage unavailable */ }
      el.setAttribute('aria-pressed', String(next));
      el.title = next ? 'Expand sidebar' : 'Collapse sidebar';
      break;
    }
    case 'showManage': goto('manage'); break;
    case 'showReviews': goto('reviews'); break;
    case 'showSubmissions': goto('submissions'); break;
    case 'exportSubmissions': exportCsv(); break;
    case 'notifications': notificationsModal(); break;
    case 'readNotifications':
      try { await api('notifications/read', {}); await sync(); if (route === 'home') landing(); else workspace(); notificationsModal(); toast('Notifications marked as read'); } catch (err) { toast(err.message); }
      break;
    case 'readNotification':
      try { await api('notifications/read', { id }); await sync(); if (route === 'home') landing(); else workspace(); notificationsModal(); } catch (err) { toast(err.message); }
      break;
    case 'verifyEmail': verifyEmail(); break;
    case 'verifyNow': verifyNow(); break;
    case 'verifyLater': { const cb = verifyCallback; verifyCallback = null; closeModal(); cb?.(); break; }
  }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeModal(); $('#sidebar')?.classList.remove('open'); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && state.authenticated && route !== 'home' && !modalRoot.innerHTML) {
    e.preventDefault();
    openCommand();
  }
  if (e.key === 'Tab' && modalRoot.innerHTML) {
    const focusable = [...modalRoot.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href]')];
    if (focusable.length) {
      if (e.shiftKey && document.activeElement === focusable[0]) { e.preventDefault(); focusable.at(-1).focus(); }
      else if (!e.shiftKey && document.activeElement === focusable.at(-1)) { e.preventDefault(); focusable[0].focus(); }
    }
  }
});

sync().catch(() => toast('Unable to load current campaigns. Please refresh.')).finally(getRoute);
