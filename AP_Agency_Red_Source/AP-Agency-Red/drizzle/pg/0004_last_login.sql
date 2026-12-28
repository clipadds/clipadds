-- Persist the last successful sign-in time for owner-admin user listings.
-- Existing accounts keep an empty value until their next sign-in.
ALTER TABLE users ADD COLUMN last_login TEXT NOT NULL DEFAULT '';
