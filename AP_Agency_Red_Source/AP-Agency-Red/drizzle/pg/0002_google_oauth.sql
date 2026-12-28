-- Additive: existing users and their application records remain unchanged.
CREATE TABLE google_identities (
  subject TEXT PRIMARY KEY,
  supabase_user_id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  email TEXT NOT NULL,
  avatar_url TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL
);
CREATE TABLE google_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  mobile TEXT NOT NULL,
  terms_accepted TEXT NOT NULL,
  privacy_accepted TEXT NOT NULL,
  policy_version TEXT NOT NULL
);
CREATE TABLE oauth_flows (
  token_hash TEXT PRIMARY KEY,
  storage TEXT NOT NULL,
  link_user_id TEXT REFERENCES users(id),
  identity TEXT,
  phase TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX oauth_flows_expiry_idx ON oauth_flows(expires);
ALTER TABLE google_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE google_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_flows ENABLE ROW LEVEL SECURITY;
