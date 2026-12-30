-- Admin-only source/reference video attached to a campaign (Supabase Storage object path).
ALTER TABLE campaigns ADD COLUMN source_video TEXT NOT NULL DEFAULT '';
