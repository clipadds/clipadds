'use strict';
/* Clipadds owner panel.
   - Access is gated by the API: owner identity header (hosted) or local admin token (dev adapter).
   - All mutations are conditional server-side transactions recorded in the append-only audit log.
   - This panel performs no destructive deletes and never handles raw payment credentials. */

const main = document.getElementById('admin-main');
const modalRoot = document.getElementById('admin-modal');

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
const number = n => Math.round(Number(n) || 0).toLocaleString('en-IN');
const when = v => v ? String(v).slice(0, 16).replace('T', ' ') : '—';
const pill = s => '<span class="status ' + esc(String(s).toLowerCase()) + '">' + esc(s) + '</span>';

const isLocal = ['localhost', '127.0.0.1', '::1'].includes(location.hostname);
const STORAGE_KEY = 'clipadds_local_admin_token';
const LEGACY_STORAGE_KEY = 'ap_local_admin_token';
let token = '';
try {
  const legacy = sessionStorage.getItem(LEGACY_STORAGE_KEY);
  token = sessionStorage.getItem(STORAGE_KEY) || legacy || '';
  if (legacy && !sessionStorage.getItem(STORAGE_KEY)) { sessionStorage.setItem(STORAGE_KEY, legacy); sessionStorage.removeItem(LEGACY_STORAGE_KEY); }
} catch { token = ''; }

const LIMIT_OPTIONS = [20, 50, 100];
let view = { section: 'overview', q: '', filters: {}, page: 1, limit: 20 };
let toastTimer;
let lastFocus = null;

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3600);
}

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (token) headers['X-Clipadds-Local-Admin'] = token;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  let r;
  try {
    r = await fetch(path, { method: options.method || 'GET', headers, credentials: 'same-origin', ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}) });
  } catch {
    const e = Error('Could not reach the server. Check that the local server is still running.'); e.code = 0; throw e;
  }
  let data = null;
  try { data = await r.json(); } catch { /* non-JSON error */ }
  if (!r.ok) {
    const e = Error((data && data.error) || 'Request failed (' + r.status + ').');
    e.code = r.status;
    throw e;
  }
  return data;
}

// ---------------------------------------------------------------------------
// Action definitions shown in confirmation modals
// ---------------------------------------------------------------------------
const ACTIONS = {
  'user.suspend': {
    title: 'Suspend account', confirm: 'Suspend account', done: 'Account suspended', danger: true,
    text: 'The account is signed out of every session immediately and cannot sign in until restored. Its campaigns, submissions and ledger records are kept unchanged.',
    fields: [{ name: 'reason', label: 'Reason (recorded in the audit log)', type: 'textarea', required: true, min: 3, max: 500, placeholder: 'Why is this account being suspended?' }]
  },
  'user.restore': {
    title: 'Restore account', confirm: 'Restore account', done: 'Account restored',
    text: 'The account can sign in again. Verification status, campaigns and records are unchanged.',
    fields: [{ name: 'reason', label: 'Reason (recorded in the audit log)', type: 'textarea', required: true, min: 3, max: 500, placeholder: 'Why is this account being restored?' }]
  },
  'campaign.suspend': {
    title: 'Suspend campaign', confirm: 'Suspend campaign', done: 'Campaign suspended', danger: true,
    text: 'Creators can no longer join or submit to this campaign, and new rewards cannot be approved until it is restored. Existing approved rewards and ledger entries are unchanged. The agency owner is notified.',
    fields: [{ name: 'reason', label: 'Reason (shared with the agency owner and written to the audit log)', type: 'textarea', required: true, min: 3, max: 500, placeholder: 'What needs to be checked or corrected?' }]
  },
  'campaign.restore': {
    title: 'Restore campaign', confirm: 'Restore campaign', done: 'Campaign restored',
    text: 'The suspension is lifted. Joining, submissions and reward approvals become available again if the campaign status and dates allow it. The agency owner is notified.',
    fields: [{ name: 'reason', label: 'Reason (shared with the agency owner and written to the audit log)', type: 'textarea', required: true, min: 3, max: 500, placeholder: 'Why is this campaign being restored?' }]
  },
  'submission.flag': {
    title: 'Flag submission', confirm: 'Flag submission', done: 'Submission flagged', danger: true,
    text: 'A flag note is attached to the submission and shown to the campaign owner and administrators. Flagging does not change the submission status or reward; the reviewer still decides whether to approve or reject a pending post.',
    fields: [{ name: 'reason', label: 'Flag note (shared with the agency owner and written to the audit log)', type: 'textarea', required: true, min: 3, max: 500, placeholder: 'What should the reviewer look at?' }]
  },
  'submission.unflag': {
    title: 'Clear submission flag', confirm: 'Clear flag', done: 'Submission flag cleared',
    text: 'The administrative flag note is removed from this submission. This is recorded in the audit log.',
    fields: []
  },
  'payout.approve': {
    title: 'Approve payout request', confirm: 'Approve for manual transfer', done: 'Payout approved for manual transfer',
    text: 'Marks the request as Approved so a manual transfer can be made outside the platform. The amount stays held; the creator is notified that no funds have been sent yet.',
    fields: [{ name: 'note', label: 'Optional note for the creator (not required)', type: 'textarea', required: false, max: 300, placeholder: 'e.g. Verified request; transfer scheduled manually.' }]
  },
  'payout.reject': {
    title: 'Reject payout request', confirm: 'Reject request', done: 'Payout request rejected', danger: true,
    text: 'The request is closed as Rejected, the held amount returns to the creator’s available balance, and the reason is shown to the creator.',
    fields: [{ name: 'reason', label: 'Reason (shared with the creator and written to the audit log)', type: 'textarea', required: true, min: 3, max: 500, placeholder: 'Why is this request being rejected?' }]
  },
  'payout.mark_paid': {
    title: 'Record manual transfer', confirm: 'Mark as paid', done: 'Manual transfer recorded',
    text: 'Only record a transfer you have already completed outside the platform (for example by bank transfer or UPI). This sets the request to Paid in the ledger, notifies the creator, and cannot be undone or repeated.',
    fields: [{ name: 'ref', label: 'Manual transfer reference (5–120 characters)', type: 'text', required: true, min: 5, max: 120, placeholder: 'Bank / UTR / UPI reference' }]
  }
};

// ---------------------------------------------------------------------------
// Section configuration: columns, filters and row actions
// ---------------------------------------------------------------------------
const CAMPAIGN_STATUSES = ['Draft', 'Active', 'Paused', 'Closed', 'Archived'];

function actionButton(label, action, id, cls = 'outline') {
  return '<button type="button" class="btn ' + cls + ' small" data-a="action" data-action="' + esc(action) + '" data-id="' + esc(id) + '">' + esc(label) + '</button>';
}

const SECTIONS = {
  users: {
    title: 'Users', singular: 'user',
    filters: [{ key: 'status', label: 'Status', options: ['Active', 'Suspended'] }, { key: 'role', label: 'Role', options: ['creator', 'agency'] }],
    columns: [
      ['name', 'Name', r => '<strong>' + esc(r.name) + '</strong><br><small class="admin-detail">' + esc(r.id) + '</small>'],
      ['email', 'Email'],
      ['role', 'Role', r => esc(r.role)],
      ['emailVerified', 'Email', r => r.emailVerified ? pill('Verified') : pill('Unverified')],
      ['status', 'Account', r => pill(r.status)],
      ['created', 'Joined', r => esc(when(r.created))],
      ['actions', 'Actions', r => r.status === 'Active' ? actionButton('Suspend', 'user.suspend', r.id, 'danger') : actionButton('Restore', 'user.restore', r.id)]
    ]
  },
  campaigns: {
    title: 'Campaigns', singular: 'campaign',
    filters: [{ key: 'status', label: 'Status', options: CAMPAIGN_STATUSES }, { key: 'moderation', label: 'Moderation', options: ['Normal', 'Suspended'] }],
    columns: [
      ['title', 'Campaign', r => '<strong>' + esc(r.title) + '</strong><br><small class="admin-detail">' + esc(r.brand) + ' · ' + esc(r.category) + ' · ' + esc(r.id) + '</small>' + (r.moderation === 'Suspended' && r.moderationNote ? '<br><small class="reason-note flagged">Admin: ' + esc(r.moderationNote) + '</small>' : '')],
      ['ownerEmail', 'Agency owner', r => esc(r.ownerEmail)],
      ['rate', 'Rate / 1K', r => esc(money(r.rate))],
      ['budget', 'Budget / recorded', r => esc(money(r.budget)) + '<br><small class="admin-detail">' + esc(money(r.spent)) + ' recorded</small>'],
      ['status', 'Status', r => pill(r.status) + (r.moderation === 'Suspended' ? ' ' + pill('Suspended') : '') + '<br><small class="admin-detail">' + esc(r.funding === 'unfunded' ? 'Unfunded test campaign' : r.funding) + '</small>'],
      ['created', 'Created', r => esc(when(r.created))],
      ['actions', 'Actions', r => r.moderation === 'Suspended' ? actionButton('Restore', 'campaign.restore', r.id) : actionButton('Suspend', 'campaign.suspend', r.id, 'danger')]
    ]
  },
  submissions: {
    title: 'Submissions', singular: 'submission',
    filters: [{ key: 'status', label: 'Status', options: ['Pending', 'Approved', 'Rejected'] }, { key: 'flagged', label: 'Flag', options: [{ value: '1', label: 'Flagged only' }] }],
    columns: [
      ['url', 'Submission', r => '<strong>' + esc(r.campaignTitle) + '</strong><br><a href="' + esc(r.url) + '" target="_blank" rel="noopener noreferrer">View post</a> · ' + esc(r.platform) + '<br><small class="admin-detail">' + esc(r.creatorEmail) + ' · ' + esc(r.id) + '</small>' + (r.adminFlag ? '<br><small class="reason-note flagged">Admin flag: ' + esc(r.adminFlag) + '</small>' : '')],
      ['views', 'Views', r => esc(number(r.views))],
      ['reward', 'Reward', r => esc(money(r.reward))],
      ['status', 'Status', r => pill(r.status) + (r.reason ? '<br><small class="reason-note">' + esc(r.reason) + '</small>' : '')],
      ['created', 'Submitted / reviewed', r => esc(when(r.created)) + (r.reviewedAt ? '<br><small class="admin-detail">Reviewed ' + esc(when(r.reviewedAt)) + '</small>' : '')],
      ['actions', 'Actions', r => r.adminFlag ? actionButton('Clear flag', 'submission.unflag', r.id) : actionButton('Flag', 'submission.flag', r.id, 'danger')]
    ]
  },
  payouts: {
    title: 'Payout requests', singular: 'payout',
    filters: [{ key: 'status', label: 'Status', options: ['Requested', 'Approved', 'Paid', 'Rejected'] }],
    columns: [
      ['id', 'Reference', r => '<strong>' + esc(r.id) + '</strong><br><small class="admin-detail">' + esc(r.creatorEmail) + '</small>'],
      ['amount', 'Amount', r => '<strong>' + esc(money(r.amount)) + '</strong>'],
      ['status', 'Status', r => pill(r.status) + '<br><small class="admin-detail">' + esc(r.processedBy ? 'Processed by ' + r.processedBy : 'Not processed yet') + '</small>'],
      ['note', 'Note / manual transfer reference', r => '<span class="cell-note">' + esc(r.note || '—') + '</span>'],
      ['created', 'Requested', r => esc(when(r.created))],
      ['processedAt', 'Processed', r => esc(when(r.processedAt || r.updated))],
      ['actions', 'Actions', r => {
        let out = '';
        if (r.status === 'Requested') out += actionButton('Approve', 'payout.approve', r.id) + ' ' + actionButton('Reject', 'payout.reject', r.id, 'danger');
        if (r.status === 'Approved') out += actionButton('Mark paid', 'payout.mark_paid', r.id, 'primary') + ' ' + actionButton('Reject', 'payout.reject', r.id, 'danger');
        return out || '<span class="admin-detail">Closed record</span>';
      }]
    ]
  },
  inquiries: {
    title: 'Contact inquiries', singular: 'inquiry',
    filters: [{ key: 'type', label: 'Format', options: ['Clipping', 'Logo', 'UGC', 'Music', 'Not sure yet'] }],
    columns: [
      ['name', 'From', r => '<strong>' + esc(r.name) + '</strong><br><small class="admin-detail">' + esc(r.email) + '</small>'],
      ['brand', 'Brand / company', r => esc(r.brand || '—')],
      ['type', 'Format', r => esc(r.type)],
      ['budget', 'Estimated budget', r => r.budget == null ? '—' : esc(money(r.budget))],
      ['message', 'Message', r => '<span class="cell-note" style="max-width:420px;color:#d7d2d2">' + esc(r.message) + '</span>'],
      ['created', 'Received', r => esc(when(r.created))]
    ]
  },
  audit: {
    title: 'Audit log', singular: 'audit entry', readOnly: true,
    filters: [],
    columns: [
      ['created', 'When', r => esc(when(r.created))],
      ['actor', 'Owner', r => esc(r.actor)],
      ['action', 'Action', r => '<strong>' + esc(r.action) + '</strong>'],
      ['target', 'Target', r => '<span class="admin-detail">' + esc(r.targetType) + '</span><br><small class="admin-detail">' + esc(r.targetId) + '</small>'],
      ['detail', 'Detail', r => '<span class="cell-note" style="max-width:420px;color:#d7d2d2">' + esc(r.detail) + '</span>']
    ]
  }
};

// ---------------------------------------------------------------------------
// Shell, unlock screen and overview
// ---------------------------------------------------------------------------
const TABS = [['overview', 'Overview'], ['users', 'Users'], ['campaigns', 'Campaigns'], ['submissions', 'Submissions'], ['payouts', 'Payouts'], ['inquiries', 'Inquiries'], ['audit', 'Audit log']];

function header(active) {
  return '<div class="admin-bar">' +
      '<a class="brand" href="/"><img src="/assets/mark.svg" alt=""><span>Clip<em>adds</em></span></a>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
        (token ? '<button type="button" class="btn ghost small" data-a="lock">Lock panel</button>' : '') +
        '<a class="btn outline small" href="/">Back to website</a>' +
      '</div>' +
    '</div>' +
    '<div class="dash-heading" style="margin-top:26px"><div><h1>Owner administration</h1><p>Private site-owner workspace · every administrative action is appended to the audit log</p></div></div>' +
    '<div class="filter-tabs admin-tabs" role="tablist" aria-label="Administration sections">' +
      TABS.map(([s, label]) => '<button type="button" role="tab" aria-selected="' + (active === s) + '" data-a="tab" data-section="' + s + '" class="' + (active === s ? 'active' : '') + '">' + label + '</button>').join('') +
    '</div>';
}

function showUnlock(message) {
  token = '';
  try { sessionStorage.removeItem(STORAGE_KEY); sessionStorage.removeItem(LEGACY_STORAGE_KEY); } catch { /* ignore */ }
  closeModal();
  if (!isLocal) {
    main.innerHTML = '<div class="panel admin-unlock"><h2>Owner sign-in required</h2>' +
      '<p>Only the verified site owner can access administration. ' + (message ? esc(message) : 'Sign in with the owner account to continue.') + '</p>' +
      '<a class="btn primary" target="_top" href="/signin-with-chatgpt?return_to=%2Fadmin">Sign in as owner</a></div>';
    return;
  }
  main.innerHTML = '<div class="panel admin-unlock"><h2>Local owner access</h2>' +
    '<p>Enter the local admin token from the terminal where the dev server is running (<code>CLIPADDS_LOCAL_ADMIN_TOKEN</code>). ' + (message ? esc(message) : 'The token must be at least 24 characters.') + '</p>' +
    '<form id="owner-form" class="form-stack">' +
      '<div class="form-group"><label for="owner-token">Local admin token</label><input class="field" id="owner-token" type="password" autocomplete="off" required minlength="24" placeholder="Paste the local admin token"></div>' +
      '<div class="error" id="owner-error" role="alert"></div>' +
      '<button class="btn primary" type="submit">Unlock owner panel</button>' +
    '</form>' +
    '<p class="admin-detail" style="margin-top:14px">The token is stored for this browser tab only and sent as the <code>X-Clipadds-Local-Admin</code> header. The local adapter exchanges a valid token for the owner identity on <code>/api/admin*</code> requests; this flow is not used on the hosted site.</p></div>';
  const form = document.getElementById('owner-form');
  form.onsubmit = e => {
    e.preventDefault();
    const value = document.getElementById('owner-token').value.trim();
    if (value.length < 24) { document.getElementById('owner-error').textContent = 'The local admin token must be at least 24 characters.'; return; }
    token = value;
    try { sessionStorage.setItem(STORAGE_KEY, token); sessionStorage.removeItem(LEGACY_STORAGE_KEY); } catch { /* ignore */ }
    load();
  };
  setTimeout(() => document.getElementById('owner-token')?.focus(), 20);
}

function renderOverview(stats) {
  const cards = [
    ['Users', number(stats.users), number(stats.creators) + ' creators · ' + number(stats.agencies) + ' agencies · ' + number(stats.suspendedUsers) + ' suspended'],
    ['Campaigns', number(stats.campaigns), number(stats.activeCampaigns) + ' active · ' + number(stats.suspendedCampaigns) + ' suspended'],
    ['Submissions', number(stats.submissions), number(stats.pendingSubmissions) + ' pending · ' + number(stats.flaggedSubmissions) + ' flagged'],
    ['Payout requests', number(stats.payouts), number(stats.openPayouts) + ' open · ' + number(stats.paidPayouts) + ' paid'],
    ['Recorded rewards (ledger)', money(stats.recordedRewards), 'Reward entries from approved submissions'],
    ['Manual payouts recorded', money(stats.paidAmount), 'Paid entries from recorded transfers'],
    ['Campaign budgets', money(stats.campaignBudgets), 'Sum of campaign budget limits'],
    ['Inquiries', number(stats.inquiries), 'Stored for follow-up'],
    ['Audit entries', number(stats.auditEntries), 'Append-only administrative log']
  ];
  main.innerHTML = header('overview') +
    '<div class="demo-notice">Payment processing and email delivery are not connected. “Paid” only reflects manual transfers recorded by the owner. This panel has no delete actions; suspend, restore, flag and payout decisions are reversible where the workflow allows and always logged.</div>' +
    '<div class="metrics admin-metrics">' + cards.map(([title, value, sub]) => '<div class="metric"><div class="metric-top"><span>' + esc(title) + '</span></div><div class="metric-value">' + esc(value) + '</div><small>' + esc(sub) + '</small></div>').join('') + '</div>' +
    '<div class="panel"><div class="panel-title"><div><h2>Start reviewing</h2><p>Open a section to search, filter and act on records.</p></div></div>' +
    '<div class="admin-actions">' +
      '<button type="button" class="btn outline small" data-a="shortcut" data-section="payouts">Payout requests</button>' +
      '<button type="button" class="btn outline small" data-a="shortcut" data-section="campaigns" data-filter-key="moderation" data-filter-value="Suspended">Suspended campaigns</button>' +
      '<button type="button" class="btn outline small" data-a="shortcut" data-section="submissions" data-filter-key="flagged" data-filter-value="1">Flagged submissions</button>' +
      '<button type="button" class="btn outline small" data-a="shortcut" data-section="users" data-filter-key="status" data-filter-value="Suspended">Suspended accounts</button>' +
      '<button type="button" class="btn outline small" data-a="shortcut" data-section="audit">Audit log</button>' +
    '</div></div>';
}

// ---------------------------------------------------------------------------
// Section listing
// ---------------------------------------------------------------------------
function filterSelects(cfg) {
  return cfg.filters.map(f => {
    const value = view.filters[f.key] || '';
    const opts = f.options.map(o => typeof o === 'string' ? { value: o, label: o } : o);
    return '<select name="' + esc(f.key) + '" aria-label="Filter by ' + esc(f.label) + '"><option value="">All ' + esc(f.label.toLowerCase()) + '</option>' +
      opts.map(o => '<option value="' + esc(o.value) + '"' + (value === o.value ? ' selected' : '') + '>' + esc(o.label) + '</option>').join('') + '</select>';
  }).join('');
}

function renderSection(d) {
  const cfg = SECTIONS[d.section];
  if (!cfg) return;
  const rows = d.items.map(item => '<tr>' + cfg.columns.map(([key, , render]) => '<td>' + (render ? render(item) : esc(item[key] ?? '—')) + '</td>').join('') + '</tr>').join('');
  const from = d.total === 0 ? 0 : (d.page - 1) * d.limit + 1;
  const to = Math.min(d.total, d.page * d.limit);
  main.innerHTML = header(d.section) +
    '<div class="panel">' +
      '<div class="panel-title"><div><h2>' + esc(cfg.title) + '</h2><p>' + esc(number(d.total)) + ' record' + (d.total === 1 ? '' : 's') + (d.section === 'audit' ? ' · read-only, newest first' : '') + '</p></div>' +
        (d.section === 'users' ? '<span class="admin-detail">Passwords, salts and session tokens are never returned by the API.</span>' : '') +
      '</div>' +
      '<form class="admin-filters" id="admin-filters" role="search">' +
        '<div class="search-box"><input type="search" name="q" id="admin-q" placeholder="Search ' + esc(cfg.title.toLowerCase()) + '…" aria-label="Search ' + esc(cfg.title.toLowerCase()) + '" maxlength="80" value="' + esc(view.q) + '"></div>' +
        filterSelects(cfg) +
        '<select name="limit" id="admin-limit" aria-label="Rows per page">' + LIMIT_OPTIONS.map(n => '<option value="' + n + '"' + (d.limit === n ? ' selected' : '') + '>' + n + ' per page</option>').join('') + '</select>' +
        '<button class="btn primary small" type="submit">Search</button>' +
        '<button class="btn ghost small" type="button" data-a="clear-filters">Clear</button>' +
      '</form>' +
      (d.items.length
        ? '<div class="table-wrap"><table class="admin-table"><thead><tr>' + cfg.columns.map(([, label]) => '<th>' + esc(label) + '</th>').join('') + '</tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<div class="empty"><strong>No matching records</strong><p>' + esc(d.total ? 'No records on this page.' : 'Nothing matches the current search or filters.') + '</p></div>') +
      '<div class="pager">' +
        '<span>Showing ' + number(from) + '–' + number(to) + ' of ' + number(d.total) + '</span>' +
        '<div>' +
          '<button type="button" class="btn outline small" data-a="page" data-page="' + (d.page - 1) + '"' + (d.page <= 1 ? ' disabled' : '') + '>Previous</button>' +
          '<span>Page ' + d.page + ' of ' + d.pages + '</span>' +
          '<button type="button" class="btn outline small" data-a="page" data-page="' + (d.page + 1) + '"' + (d.page >= d.pages ? ' disabled' : '') + '>Next</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  const form = document.getElementById('admin-filters');
  if (form) form.onsubmit = e => {
    e.preventDefault();
    const f = new FormData(form);
    view.q = String(f.get('q') || '').trim();
    view.filters = {};
    for (const flt of cfg.filters) {
      const val = String(f.get(flt.key) || '');
      if (val) view.filters[flt.key] = val;
    }
    view.limit = Number(f.get('limit')) || view.limit;
    view.page = 1;
    load();
  };
}

// ---------------------------------------------------------------------------
// Load + navigation
// ---------------------------------------------------------------------------
async function load() {
  try {
    if (view.section === 'overview') {
      const d = await request('/api/admin?section=overview');
      renderOverview(d.stats);
      return;
    }
    const cfg = SECTIONS[view.section];
    const params = new URLSearchParams({ section: view.section, page: String(view.page), limit: String(view.limit) });
    if (view.q) params.set('q', view.q);
    for (const flt of cfg.filters) {
      const val = view.filters[flt.key];
      if (val) params.set(flt.key, val);
    }
    const d = await request('/api/admin?' + params.toString());
    renderSection(d);
  } catch (e) {
    if (e.code === 401) { showUnlock(e.message); return; }
    main.innerHTML = header(view.section) + '<div class="panel"><div class="panel-title"><div><h2>Could not load this section</h2><p>' + esc(e.message) + '</p></div></div><button type="button" class="btn primary" data-a="retry">Try again</button></div>';
  }
}

function switchSection(section, filters = {}) {
  view = { section, q: '', filters, page: 1, limit: view.limit || 20 };
  load();
}

// ---------------------------------------------------------------------------
// Confirmation / action modal
// ---------------------------------------------------------------------------
function closeModal() {
  if (!modalRoot.innerHTML) return;
  modalRoot.innerHTML = '';
  document.body.style.overflow = '';
  lastFocus?.focus?.();
  lastFocus = null;
}

function openAction(action, id) {
  const cfg = ACTIONS[action];
  if (!cfg) return;
  lastFocus = document.activeElement;
  const fields = cfg.fields.map(f => {
    const attrs = 'name="' + esc(f.name) + '" id="action-' + esc(f.name) + '" maxlength="' + f.max + '"' + (f.required ? ' required' : '') + ' placeholder="' + esc(f.placeholder || '') + '"';
    return '<div class="form-group"><label for="action-' + esc(f.name) + '">' + esc(f.label) + '</label>' +
      (f.type === 'textarea' ? '<textarea ' + attrs + '></textarea>' : '<input class="field" type="text" ' + attrs + ' autocomplete="off">') + '</div>';
  }).join('');
  modalRoot.innerHTML = '<div class="modal-overlay" data-a="overlay"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="action-title">' +
    '<div class="modal-header"><div><h2 id="action-title">' + esc(cfg.title) + '</h2><p>Target ID: ' + esc(id) + '</p></div><button type="button" class="icon-btn" aria-label="Close dialog" data-a="modal-close">✕</button></div>' +
    '<div class="modal-info">' + esc(cfg.text) + '</div>' +
    '<form id="action-form" class="form-stack" novalidate>' +
      fields +
      '<div class="error" id="action-error" role="alert"></div>' +
      '<div class="form-actions"><button type="button" class="btn outline" data-a="modal-close">Cancel</button><button type="submit" class="btn ' + (cfg.danger ? 'danger' : 'primary') + '">' + esc(cfg.confirm) + '</button></div>' +
    '</form></div></div>';
  document.body.style.overflow = 'hidden';
  const form = document.getElementById('action-form');
  const submit = form.querySelector('button[type=submit]');
  form.onsubmit = async e => {
    e.preventDefault();
    if (submit.disabled) return;
    const err = document.getElementById('action-error');
    err.textContent = '';
    const f = new FormData(form);
    const payload = { action, id };
    for (const fld of cfg.fields) {
      const raw = String(f.get(fld.name) || '').trim();
      if (fld.required && raw.length < (fld.min || 1)) { err.textContent = fld.label.split(' (')[0] + ' must be at least ' + (fld.min || 1) + ' characters.'; form.querySelector('#action-' + fld.name)?.focus(); return; }
      if (raw) payload[fld.name] = raw;
    }
    submit.disabled = true;
    try {
      await request('/api/admin/action', { method: 'POST', body: payload });
      closeModal();
      toast((cfg.done || cfg.title) + ' · recorded in the audit log');
      await load();
    } catch (ex) {
      if (ex.code === 401) { showUnlock(ex.message); return; }
      err.textContent = ex.message;
      submit.disabled = false;
    }
  };
  setTimeout(() => modalRoot.querySelector('input,textarea')?.focus(), 20);
}

// ---------------------------------------------------------------------------
// Event handling
// ---------------------------------------------------------------------------
document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]');
  if (!el) return;
  const kind = el.dataset.a;
  if (kind === 'overlay') { if (e.target === el) closeModal(); return; }
  if (kind === 'modal-close') { closeModal(); return; }
  if (kind === 'tab') { closeModal(); switchSection(el.dataset.section); return; }
  if (kind === 'shortcut') {
    closeModal();
    const key = el.dataset.filterKey, value = el.dataset.filterValue;
    switchSection(el.dataset.section, key && value ? { [key]: value } : {});
    return;
  }
  if (kind === 'lock') { showUnlock(''); return; }
  if (kind === 'retry') { load(); return; }
  if (kind === 'clear-filters') { view.q = ''; view.filters = {}; view.page = 1; load(); return; }
  if (kind === 'page') {
    const page = Number(el.dataset.page);
    if (Number.isInteger(page) && page >= 1) { view.page = page; load().then(() => window.scrollTo({ top: 0, behavior: 'smooth' })); }
    return;
  }
  if (kind === 'action') openAction(el.dataset.action, el.dataset.id);
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeModal();
  if (e.key === 'Tab' && modalRoot.innerHTML) {
    const focusable = [...modalRoot.querySelectorAll('button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),a[href]')];
    if (!focusable.length) return;
    if (e.shiftKey && document.activeElement === focusable[0]) { e.preventDefault(); focusable.at(-1).focus(); }
    else if (!e.shiftKey && document.activeElement === focusable.at(-1)) { e.preventDefault(); focusable[0].focus(); }
  }
});

// Boot: with no token on localhost show the unlock form; otherwise try the API (hosted platform may inject the owner header).
if (isLocal && !token) showUnlock(''); else load();
