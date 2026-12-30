# Techoskill — Google Sign-in + 6-digit Email OTP: Handoff / Audit Prompt

Copy everything below the line and paste it into the other project's agent session.

---

## Prompt (copy from here)

You are working on **www.techoskill.com**. I already implemented Google sign-in with a mandatory 6-digit Clipadds-branded email OTP on another project (`clipadds.com`) and I want the same system on Techoskill. Your first job is **NOT to write code blindly** — first **audit the actual Techoskill repo, hosting settings and external dashboards/config**, then tell me clearly:

1. **What is already done / present**
2. **What is partially done or misconfigured**
3. **What is still missing / pending**
4. **The exact next steps in order**, with file paths and commands.

Do not reveal or print any secret values (API keys, DB passwords, tokens, client secrets). Only report whether a variable is present, correct format, and in which environment.

### Target architecture (reference implementation from the Clipadds project)

Canonical domain: **https://www.techoskill.com** (apex `techoskill.com` should 308-redirect to `www`). Never mix apex and `www` in redirects or env URLs.

**Stack used on Clipadds:**
- Hosting/serverless API: **Vercel** (Hobby plan → **max 12 serverless functions**; keep routes consolidated with catch-all dynamic routes)
- Deploy: **GitHub** → Vercel auto-deploy on push to `main`
- Google OAuth: **Supabase Auth** (Google provider, PKCE flow)
- Database: **Supabase PostgreSQL**, migrations in `drizzle/pg/*.sql` applied automatically on first request with advisory lock
- OAuth/OTP orchestration: custom server code (not Supabase OTP)
- Transactional email: **Resend API** (`POST https://api.resend.com/emails`), optional fallback to **Brevo** (`BREVO_API_KEY`)
- Admin panel: `/admin`, owner protected by `CLIPADDS_ADMIN_TOKEN` (min 24 chars) + optional `CLIPADDS_ADMIN_EMAIL`

**Critical behaviour that must be preserved:**
- Flow: `Continue with Google` → Supabase OAuth (PKCE) → callback `/api/auth/google/callback` → server exchanges code and verifies Google identity/email → **NO account/session created yet** → server generates a **cryptographically random 6-digit OTP** → stores only the OTP hash with expiry in DB → sends OTP email through Resend/Brevo → user enters OTP on screen → OTP verify succeeds → existing Google user is signed in; new user completes a profile form (name, mobile number, role Creator / Agency-Brand, accept Terms & Privacy) → account + Google identity/link records created atomically → session issued.
- OTP rules: 6 digits, **10 minute expiry**, **max 5 attempts** (atomic), **60 second resend cooldown**, previous code invalidated on resend, hashed at rest, never returned in API responses, no local dev code exposure in production.
- Google OTP is **mandatory for every Google login**, including returning Google users.
- Existing password accounts keep working. Linking Google to an existing email account requires password + original logged-in session + matching Google email + OTP.
- Existing roles (Creator, Agency/Brand), server-side sessions (HttpOnly cookies), rate limiting, CSRF/Origin checks, host checks, suspension checks, and security headers must remain intact.
- New users cannot finish profile creation unless Terms & Privacy URLs are live HTTPS pages returning 200.
- OTP email must come from a verified custom domain sender, e.g. `Techoskill <auth@techoskill.com>` (or `no-reply@techoskill.com`), NOT `onboarding@resend.dev` in production (Resend test sender only delivers to the Resend account owner's email).
- Never show password hashes, salts, OTPs, or session tokens in admin API/UI. Admin Users tab may show name, email, mobile, role, sign-in method (`Google` / `Google + Password` / `Password`), email-verified state, status, joined date, and last login.

**Reference env vars (rename only if Techoskill code already uses different names):**
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY` (public anon key used server-side; no service-role key needed, no secrets in frontend)
- `POSTGRES_URL` (or `SUPABASE_DB_URL` / `DATABASE_URL`; Supabase integration provides `POSTGRES_URL`)
- `RESEND_API_KEY` (or `BREVO_API_KEY`)
- `CLIPADDS_EMAIL_FROM` → for Techoskill should be `Techoskill <auth@techoskill.com>` **without quotes**; if Techoskill code is new, use a neutral name like `EMAIL_FROM`
- `CLIPADDS_TERMS_URL` → `https://www.techoskill.com/terms` (must return real 200 page)
- `CLIPADDS_PRIVACY_URL` → `https://www.techoskill.com/privacy` (must return real 200 page)
- `CLIPADDS_ADMIN_TOKEN` (24+ random chars) and optional `CLIPADDS_ADMIN_EMAIL`
- `CLIPADDS_LOGIN_OTP` (existing password-login OTP setting, if applicable)
- Never set dev flags like `CLIPADDS_DEV_EMAIL_LINKS=1` or `CLIPADDS_SHOW_VERIFY_LINK=1` in a way that leaks codes on production.

**Reference Vercel function layout (11 files, under Hobby limit of 12):**
- `api/[...path].js` (main API catch-all)
- `api/admin/action.js`
- `api/auth/google/[action].js`
- `api/auth/google/otp/index.js`
- `api/auth/google/otp/[action].js`
- `api/campaign/status.js`
- `api/notifications/read.js`
- `api/password/forgot.js`
- `api/password/reset.js`
- `api/verify/confirm.js`
- `api/verify/resend.js`

**External setup that must exist on Clipadds-style implementation:**
1. **Resend**: domain `techoskill.com` added and DNS records (SPF/DKIM/MX) configured at DNS provider, status Verified; sender `Techoskill <auth@techoskill.com>`; API key saved in Vercel Production.
2. **Supabase Auth**: Google provider enabled with Google Client ID/Secret; Site URL `https://www.techoskill.com`; Redirect URLs `https://www.techoskill.com/api/auth/google/callback` and `https://www.techoskill.com/api/auth/google/callback?**`; no `.vercel.app` wildcard redirects.
3. **Google Cloud Console**: OAuth Web Client with Authorized JavaScript origin `https://www.techoskill.com` and Authorized redirect URI `https://<techoskill-supabase-project-ref>.supabase.co/auth/v1/callback`; Google Auth Platform branding with app name `Techoskill`, support email, authorized domain `techoskill.com`, privacy/terms links; scopes `openid`, `email`, `profile`.
4. **Terms & Privacy pages**: real pages at `/terms` and `/privacy` with operator/legal entity, contact email, governing law/jurisdiction, effective date.
5. **Code/branding**: replace any hardcoded `https://www.clipadds.com` origin with `https://www.techoskill.com` or environment-driven config; replace Clipadds email subject/body/branding and policy text/link labels with Techoskill; update Google callback URLs; update admin branding.
6. **Database migrations**: Google identity/profile/oauth flow tables and `users.last_login` (or equivalent) applied on SQLite dev and PostgreSQL via `drizzle/pg/*.sql`.
7. **Verification**: run full local test suites (SQLite + PostgreSQL if available) and production smoke test: `https://www.techoskill.com` → Continue with Google → select account → receive branded 6-digit OTP email → enter OTP → new user profile creation → dashboard → logout/login again still requires OTP → admin `/admin` Users tab shows mobile, sign-in method, last login.

### What I want you to do now

1. Inspect the Techoskill repository: framework, folder structure, existing auth/email/database code, env var names, API routes, and Vercel function count.
2. Check local config files (`.env`, `.env.example`, docs) but **redact all secret values**.
3. Check whether any of the following already exist in the code: Google OAuth flow, OTP generation/verification, Resend/Brevo adapter, email templates, Terms/Privacy pages, admin users listing, DB migrations, canonical domain handling.
4. Check what you can from public signals (e.g. `https://www.techoskill.com/terms`, `/privacy`, redirect apex→www, presence of `/api/auth/google/start` or equivalent) without exposing secrets.
5. Ask me for any dashboard-only details you need (Supabase redirect URLs, Google Cloud OAuth config, Resend domain verification status, Vercel env vars, DNS status) — ask as a short checklist.
6. Then output a status report in this exact format:
   - **DONE** (verified present & working)
   - **PARTIAL / MISCONFIGURED** (what exists but is wrong, e.g. test sender, `.vercel.app` redirect, missing policy page, hardcoded Clipadds origin)
   - **MISSING / PENDING** (what still needs to be built or configured)
   - **ORDERED NEXT STEPS** (numbered, with file paths/commands/env names, no secrets)
   - **BLOCKERS** (anything only I can do in dashboards or legal details I must provide)

Do not commit, push, change env vars, or deploy until you have shown me the audit report and I approve the plan.

## Prompt (copy until here)
