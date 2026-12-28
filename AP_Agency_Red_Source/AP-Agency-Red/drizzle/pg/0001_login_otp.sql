-- Email OTP verification step for sign-in (CLIPADDS_LOGIN_OTP=1).
-- Only the hash of the 6-digit code is stored; codes expire, are single-use and are attempt-limited.
CREATE TABLE login_otps (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  code_hash TEXT NOT NULL,
  expires INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL
);
CREATE INDEX login_otps_user_idx ON login_otps(user_id, used);
ALTER TABLE login_otps ENABLE ROW LEVEL SECURITY;
