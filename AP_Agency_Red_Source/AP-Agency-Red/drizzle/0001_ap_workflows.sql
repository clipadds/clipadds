-- Clipadds workflow expansion.
-- Additive, data-preserving migration for databases that already ran 0000_ap_core.sql.
-- Monetary values remain integer INR rupees for compatibility with the existing local data.
ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'Active';
--> statement-breakpoint
ALTER TABLE users ADD COLUMN updated TEXT;
--> statement-breakpoint
-- Accounts created before verification existed are grandfathered so nobody is locked out.
UPDATE users SET email_verified = 1;
--> statement-breakpoint
CREATE TABLE auth_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK(kind IN ('verify','reset')),
  expires INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX auth_tokens_user_idx ON auth_tokens(user_id, kind);
--> statement-breakpoint
ALTER TABLE campaigns ADD COLUMN objective TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE campaigns ADD COLUMN starts TEXT;
--> statement-breakpoint
ALTER TABLE campaigns ADD COLUMN ends TEXT;
--> statement-breakpoint
ALTER TABLE campaigns ADD COLUMN assets TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE campaigns ADD COLUMN funding TEXT NOT NULL DEFAULT 'unfunded';
--> statement-breakpoint
ALTER TABLE campaigns ADD COLUMN moderation TEXT NOT NULL DEFAULT 'Normal';
--> statement-breakpoint
ALTER TABLE campaigns ADD COLUMN moderation_note TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE campaigns ADD COLUMN updated TEXT;
--> statement-breakpoint
CREATE INDEX campaigns_status_idx ON campaigns(status, created);
--> statement-breakpoint
CREATE INDEX campaigns_owner_idx ON campaigns(owner, created);
--> statement-breakpoint
ALTER TABLE submissions ADD COLUMN rights_confirmed INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE submissions ADD COLUMN review_reason TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE submissions ADD COLUMN reviewed_at TEXT;
--> statement-breakpoint
ALTER TABLE submissions ADD COLUMN reviewed_by TEXT;
--> statement-breakpoint
ALTER TABLE submissions ADD COLUMN admin_flag TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE submissions ADD COLUMN updated TEXT;
--> statement-breakpoint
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
--> statement-breakpoint
CREATE UNIQUE INDEX submission_reviews_submission_idx ON submission_reviews(submission_id);
--> statement-breakpoint
ALTER TABLE payouts ADD COLUMN updated TEXT;
--> statement-breakpoint
ALTER TABLE payouts ADD COLUMN note TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE payouts ADD COLUMN processed_by TEXT;
--> statement-breakpoint
ALTER TABLE payouts ADD COLUMN processed_at TEXT;
--> statement-breakpoint
CREATE INDEX payouts_user_idx ON payouts(user_id, created);
--> statement-breakpoint
CREATE INDEX payouts_status_idx ON payouts(status, created);
--> statement-breakpoint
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
--> statement-breakpoint
-- One reward per submission and at most one hold/release/settlement entry per payout.
CREATE UNIQUE INDEX ledger_entries_ref_idx ON ledger_entries(type, ref_id);
--> statement-breakpoint
CREATE INDEX ledger_entries_user_idx ON ledger_entries(user_id, type);
--> statement-breakpoint
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  read INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX notifications_user_idx ON notifications(user_id, read, created);
--> statement-breakpoint
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX audit_logs_created_idx ON audit_logs(created);
--> statement-breakpoint
CREATE INDEX audit_logs_target_idx ON audit_logs(target_type, target_id);
--> statement-breakpoint
-- Backfill the ledger from records that already exist so no approved reward or requested payout is lost.
INSERT INTO ledger_entries(id, user_id, type, amount, currency, ref_id, note, created)
SELECT 'le_r_' || s.id, s.creator_id, 'reward', s.reward, 'INR', s.id, 'Migrated approved reward', COALESCE(s.approved_at, s.created)
FROM submissions s
WHERE s.status = 'Approved' AND s.reward > 0;
--> statement-breakpoint
INSERT INTO ledger_entries(id, user_id, type, amount, currency, ref_id, note, created)
SELECT 'le_p_' || p.id, p.user_id, 'payout_requested', p.amount, 'INR', p.id, 'Migrated payout request', p.created
FROM payouts p
WHERE p.status = 'Requested' AND p.amount > 0;
