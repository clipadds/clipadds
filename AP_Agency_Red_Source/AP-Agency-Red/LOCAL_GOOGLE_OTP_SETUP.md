# Local Google → six-digit email OTP setup

## What was fixed

The screenshot's `Sign in to continue.` was reproduced against an old Node process on port **3123**. It was serving updated frontend files but still had the old backend API loaded in memory. That process was restarted in watch mode with its existing database (`%LOCALAPPDATA%\Temp\opencode\otp-smoke.sqlite`). The current backend now recognizes the Google routes.

The Google path is now:

1. Continue with Google → select your Google account.
2. The server verifies Google identity and sends a **six-digit email OTP** to that same address.
3. Enter the code on the Clipadds verification screen.
4. Existing linked account: sign in to its dashboard. New account: finish the required profile (name, mobile, creator/agency, consent), then create the account and sign in.

The OTP has a ten-minute expiry, five attempts, a sixty-second resend cooldown, and per-email send limits. It is not returned by the API or shown in the app, even on localhost. Account creation/login cannot skip this verification. Existing password accounts must still use the explicit Settings → Link Google flow.

## Configure `.env` locally

From `AP_Agency_Red_Source/AP-Agency-Red`:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Fill these settings **in that file**, not in chat or frontend JavaScript:

```dotenv
PORT=3123
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_ANON_KEY=YOUR_PROJECT_PUBLIC_ANON_KEY

# Choose ONE email service; leave the other key empty.
RESEND_API_KEY=YOUR_RESEND_KEY
BREVO_API_KEY=
CLIPADDS_EMAIL_FROM="Clipadds <auth@YOUR_VERIFIED_DOMAIN>"

CLIPADDS_TERMS_URL=https://YOUR_PUBLISHED_TERMS_URL
CLIPADDS_PRIVACY_URL=https://YOUR_PUBLISHED_PRIVACY_URL
```

All of these were missing from the local configuration when checked. The server correctly reports that Google sign-in is not configured until the Supabase settings are provided; after that it validates the email-service settings. Legal document URLs are required for new-user profile completion.

For Resend, verify a sending domain and set the sender to an address on it. Resend's testing sender has recipient restrictions and is not suitable for arbitrary users. For Brevo, configure a verified sender and complete the provider's sending requirements. Provider free tiers may be used within their current limits. A working Google provider alone does **not** deliver this additional Clipadds OTP.

The earlier local test server used a temporary database. To continue using those same local test accounts on a manual restart, retain that `CLIPADDS_DB_PATH`; otherwise the project's normal default is `data/clipadds.sqlite`. Do not delete either database.

## Supabase and Google Cloud

1. Enable Google in Supabase Authentication providers and enter your Google Web OAuth client ID/secret there.
2. In Google Cloud, the authorized redirect URI is the **Supabase provider callback** shown in its dashboard, normally `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback`.
3. Keep the Supabase production Site URL set to `https://www.clipadds.com` (Vercel redirects `clipadds.com` there).
4. Add these Supabase allowed application redirect URLs:
   - `https://www.clipadds.com/api/auth/google/callback`
   - `http://localhost:3123/api/auth/google/callback`
   - If the SDK's `__supabase_flow_id` query is rejected by your redirect matcher, also add the corresponding narrowly scoped `.../callback?**` entries.
5. Open **`http://localhost:3123`**, not `127.0.0.1`, so the callback and browser cookie use the same host. The local adapter supplies this origin; production continues using HTTPS `clipadds.com` and never reads the local override from Vercel environment variables.
6. If Google Cloud's consent app is in Testing, add the Google addresses you intend to test with as test users.

## Restart after entering settings

Stop the local server with Ctrl+C, then run:

```powershell
npm ci
npm run dev
```

The `.env` file is loaded at startup; changing it requires a restart even when JavaScript watch mode is enabled. Refresh the browser, choose Google, and check the real mailbox/spam folder for the code. Do not share your API keys or OTP in chat.

For production, set the equivalent environment variables in Vercel and deploy the latest code/migrations. PostgreSQL adds `drizzle/pg/0003_google_email_otp.sql`; local startup adds `drizzle/0005_google_email_otp.sql`. These migrations invalidate only pending OAuth handshakes; existing accounts and application sessions remain intact.

## Verified and still pending

- 55 main checks and 9 PostgreSQL Google+OTP checks passed, using mocked external provider/email responses and real database/API code.
- Confirmed the old localhost 401 has been replaced by the correct explicit missing-configuration response.
- Browser-tested the six-digit input, incorrect-code message and resend cooldown with mock responses. OTP layout has no horizontal overflow at 375, 768 and 1280px.
- Real Google consent and actual inbox delivery require the configuration above and were not tested without your credentials.
