-- Clipadds rebrand: update copy of system-generated campaign moderation notifications.
-- User-entered content (campaign briefs, inquiries, profile names) is intentionally not rewritten.
UPDATE notifications
SET title = replace(title, 'AP Agency', 'Clipadds'),
    body = replace(body, 'AP Agency', 'Clipadds')
WHERE title IN ('Campaign suspended by AP Agency', 'Campaign restored by AP Agency');
