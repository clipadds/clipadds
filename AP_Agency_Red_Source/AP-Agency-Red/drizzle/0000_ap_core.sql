CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL, salt TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('creator','agency')), creator_handle TEXT NOT NULL DEFAULT '', created TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX sessions_user_idx ON sessions(user_id);
--> statement-breakpoint
CREATE TABLE campaigns (id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), brand TEXT NOT NULL, title TEXT NOT NULL, category TEXT NOT NULL, rate INTEGER NOT NULL CHECK(rate>0), budget INTEGER NOT NULL CHECK(budget>=rate), platforms TEXT NOT NULL, targets TEXT NOT NULL, description TEXT NOT NULL, requirements TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Active', created TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE joins (user_id TEXT NOT NULL REFERENCES users(id), campaign_id TEXT NOT NULL REFERENCES campaigns(id), PRIMARY KEY(user_id,campaign_id));
--> statement-breakpoint
CREATE TABLE submissions (id TEXT PRIMARY KEY, campaign TEXT NOT NULL REFERENCES campaigns(id), creator_id TEXT NOT NULL REFERENCES users(id), platform TEXT NOT NULL, url TEXT NOT NULL UNIQUE, views INTEGER NOT NULL CHECK(views>=0), status TEXT NOT NULL DEFAULT 'Pending', reward INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, approved_at TEXT);
--> statement-breakpoint
CREATE INDEX submissions_campaign_idx ON submissions(campaign,status);
--> statement-breakpoint
CREATE INDEX submissions_creator_idx ON submissions(creator_id,status);
--> statement-breakpoint
CREATE TABLE payouts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), amount INTEGER NOT NULL CHECK(amount>0), status TEXT NOT NULL DEFAULT 'Requested', created TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE inquiries (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, brand TEXT NOT NULL, type TEXT NOT NULL, budget INTEGER, message TEXT NOT NULL, created TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
