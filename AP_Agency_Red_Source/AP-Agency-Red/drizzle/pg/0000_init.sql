-- Clipadds schema for Supabase / PostgreSQL.
-- This is the final state of drizzle/0000_ap_core.sql + 0001_ap_workflows.sql
-- (0002 only rewrote existing notification rows, so a fresh database needs nothing).
--
-- Differences from the SQLite schema, all internal:
--   * Every table the API orders by SQLite rowid has a BIGSERIAL "seq" column.
--     scripts/pg.mjs rewrites rowid -> seq and strips seq from returned rows.
--   * Integer booleans (email_verified, rights_confirmed, used, read) stay INTEGER
--     so the existing API comparisons (email_verified=1) keep working.
--   * Row Level Security is enabled with no policies. The server connects as the
--     project owner (postgres), which bypasses RLS; the public anon key can read
--     nothing. Add policies only if you later query these tables with supabase-js.
--
-- Apply with: npm run db:migrate   (tracks files in _migrations)

CREATE TABLE users (
  seq BIGSERIAL,
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('creator','agency')),
  creator_handle TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL,
  email_verified INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Active',
  updated TEXT
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires INTEGER NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE campaigns (
  seq BIGSERIAL,
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES users(id),
  brand TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  rate INTEGER NOT NULL CHECK(rate>0),
  budget INTEGER NOT NULL CHECK(budget>=rate),
  platforms TEXT NOT NULL,
  targets TEXT NOT NULL,
  description TEXT NOT NULL,
  requirements TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Active',
  created TEXT NOT NULL,
  objective TEXT NOT NULL DEFAULT '',
  starts TEXT,
  ends TEXT,
  assets TEXT NOT NULL DEFAULT '',
  funding TEXT NOT NULL DEFAULT 'unfunded',
  moderation TEXT NOT NULL DEFAULT 'Normal',
  moderation_note TEXT NOT NULL DEFAULT '',
  updated TEXT
);
CREATE INDEX campaigns_status_idx ON campaigns(status, created);
CREATE INDEX campaigns_owner_idx ON campaigns(owner, created);

CREATE TABLE joins (
  user_id TEXT NOT NULL REFERENCES users(id),
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  PRIMARY KEY(user_id, campaign_id)
);

CREATE TABLE submissions (
  seq BIGSERIAL,
  id TEXT PRIMARY KEY,
  campaign TEXT NOT NULL REFERENCES campaigns(id),
  creator_id TEXT NOT NULL REFERENCES users(id),
  platform TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  views INTEGER NOT NULL CHECK(views>=0),
  status TEXT NOT NULL DEFAULT 'Pending',
  reward INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL,
  approved_at TEXT,
  rights_confirmed INTEGER NOT NULL DEFAULT 1,
  review_reason TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT,
  reviewed_by TEXT,
  admin_flag TEXT NOT NULL DEFAULT '',
  updated TEXT
);
CREATE INDEX submissions_campaign_idx ON submissions(campaign, status);
CREATE INDEX submissions_creator_idx ON submissions(creator_id, status);

CREATE TABLE payouts (
  seq BIGSERIAL,
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  amount INTEGER NOT NULL CHECK(amount>0),
  status TEXT NOT NULL DEFAULT 'Requested',
  created TEXT NOT NULL,
  updated TEXT,
  note TEXT NOT NULL DEFAULT '',
  processed_by TEXT,
  processed_at TEXT
);
CREATE INDEX payouts_user_idx ON payouts(user_id, created);
CREATE INDEX payouts_status_idx ON payouts(status, created);

CREATE TABLE inquiries (
  seq BIGSERIAL,
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  brand TEXT NOT NULL,
  type TEXT NOT NULL,
  budget INTEGER,
  message TEXT NOT NULL,
  created TEXT NOT NULL
);

CREATE TABLE limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires INTEGER NOT NULL
);

CREATE TABLE auth_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK(kind IN ('verify','reset')),
  expires INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL
);
CREATE INDEX auth_tokens_user_idx ON auth_tokens(user_id, kind);

CREATE TABLE submission_reviews (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES submissions(id),
  reviewer_id TEXT NOT NULL REFERENCES users(id),
  decision TEXT NOT NULL CHECK(decision IN ('Approved','Rejected')),
  views INTEGER NOT NULL DEFAULT 0,
  reward INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL
);
CREATE UNIQUE INDEX submission_reviews_submission_idx ON submission_reviews(submission_id);

CREATE TABLE ledger_entries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK(type IN ('reward','payout_requested','payout_rejected','payout_paid')),
  amount INTEGER NOT NULL CHECK(amount > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  ref_id TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL
);
CREATE UNIQUE INDEX ledger_entries_ref_idx ON ledger_entries(type, ref_id);
CREATE INDEX ledger_entries_user_idx ON ledger_entries(user_id, type);

CREATE TABLE notifications (
  seq BIGSERIAL,
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  read INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL
);
CREATE INDEX notifications_user_idx ON notifications(user_id, read, created);

CREATE TABLE audit_logs (
  seq BIGSERIAL,
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL
);
CREATE INDEX audit_logs_created_idx ON audit_logs(created);
CREATE INDEX audit_logs_target_idx ON audit_logs(target_type, target_id);

-- Deny-by-default for the public API keys. The server role bypasses RLS.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE joins ENABLE ROW LEVEL SECURITY;
ALTER TABLE submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
