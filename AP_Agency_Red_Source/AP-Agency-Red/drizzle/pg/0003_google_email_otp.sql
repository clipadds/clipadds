ALTER TABLE oauth_flows ADD COLUMN otp_hash TEXT;
ALTER TABLE oauth_flows ADD COLUMN otp_expires INTEGER NOT NULL DEFAULT 0;
ALTER TABLE oauth_flows ADD COLUMN otp_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE oauth_flows ADD COLUMN otp_sent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE oauth_flows ADD COLUMN otp_error TEXT NOT NULL DEFAULT '';
-- In-flight old flows must restart; existing accounts and sessions are untouched.
DELETE FROM oauth_flows;
