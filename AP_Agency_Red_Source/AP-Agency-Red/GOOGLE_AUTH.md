# Clipadds Google authentication — integration and deployment

**Updated flow (28 December 2026): Google account selection → real email with a six-digit code → OTP verification → new-user profile completion/account creation, or existing-user login.** See [LOCAL_GOOGLE_OTP_SETUP.md](LOCAL_GOOGLE_OTP_SETUP.md) for the localhost setup. Email delivery must be configured; Google OTP is never displayed as a development code.

## 1. Architecture analysis

The existing app is a plain HTML/CSS/JavaScript SPA (`public/app.js`), with hash-based routes and shared `worker/index.js` APIs. Vercel forwards API requests through `worker/vercel-api.js` and `worker/vercel.js`. Local development uses `scripts/dev.mjs`.

Supabase previously served as PostgreSQL only. Password authentication uses salted PBKDF2, the existing login OTP feature, and random application sessions. Only session hashes are stored in `sessions`; the browser receives `clipadds_session` with HttpOnly, Secure and SameSite=Lax. Sessions last seven days and are validated against active users on each protected request. Logout deletes the session. Creator/agency permissions and email-verification checks protect campaigns, submissions, rewards and payouts.

Admin is **not a selectable user role**. The existing owner-token/platform-header gate remains separate. Google never converts an email match into admin access; existing owners continue using `/admin` and their configured owner credentials.

### Added flow

1. Login and registration contain the four-color Google button and an OR divider.
2. `POST /api/auth/google/start` validates same-origin CSRF, rate limits and the canonical production origin. The server calls Supabase `signInWithOAuth({ provider: 'google' })` with PKCE.
3. A random HttpOnly cookie binds the browser to a short-lived `oauth_flows` row. PKCE storage is server-side. Only the hash of the binding cookie is stored.
4. Google returns through Supabase to `https://www.clipadds.com/api/auth/google/callback`. The callback atomically claims the flow, exchanges the authorization code and calls Supabase `getUser` with the resulting access token. It requires a verified Google identity/email.
5. The temporary Supabase session is signed out locally through the SDK. Access/refresh/provider tokens are never sent to the browser or persisted in the application database. Clipadds remains the only application session authority; Supabase token expiration does not extend a Clipadds session.
6. The verified Google email receives a six-digit OTP through Resend or Brevo. The browser goes to `/#google-otp`. The code expires after ten minutes, permits at most five attempts, and has a sixty-second resend cooldown plus a five-email/hour limit per email. Only a digest bound to the secret browser-flow cookie is stored; neither API responses nor local development pages reveal the OTP. Failed email delivery cannot create an account or session.
7. After OTP verification, known Google identities receive the normal Clipadds session. Creators go to `/#app/overview`; agencies go to `/#app/manage`. New identities receive **no application session** until `/#google-profile` is completed. Name, Google-verified read-only email, international mobile number, creator/agency role and separate terms/privacy consent are required. Phone validation uses `libphonenumber-js/max`; phone ownership is not SMS-verified.
8. Profile completion atomically creates the existing `users` record, a unique Google identity association and consent/mobile records. Its password is a random unknown value hashed using the existing password mechanism. The Google OTP gate is mandatory regardless of the existing `CLIPADDS_LOGIN_OTP` password-login setting.

### Safe linking

An email match alone never links accounts. An existing user must sign in normally (including OTP when enabled), open **Settings → Link Google**, re-enter their current Clipadds password, complete Google authentication using the same email, and enter the email OTP. The original application session must still be valid when verifying the OTP. Unique Google subject, Supabase user ID and application user ID constraints prevent multiple/conflicting bindings. Existing user roles and records are retained. No merge/delete/overwrite operation is performed.

### Security boundaries

- Fixed HTTPS production callback and fixed internal dashboard destinations; caller-supplied redirect URLs are ignored. The loopback-bound local adapter explicitly allows its own localhost callback, never passed by the Vercel adapter.
- Browser-bound PKCE flow, ten-minute OAuth/code expiry, thirty-minute post-callback onboarding window, single-use callbacks/OTP/onboarding claims, and atomic OTP attempt counting.
- Same-origin checks on POST, per-IP and account linking rate limits, HttpOnly cookies and no frontend token storage.
- OAuth endpoints fail closed if the backend is unavailable; the browser-local demo fallback cannot authenticate Google users.
- New tables have PostgreSQL RLS enabled with no public policies, matching the existing server-owned database access model.
- Suspended accounts cannot receive a Google session. Existing protected API guards remain in force.
- Logout revokes the current Clipadds session and any pending Google flow. Google/Supabase global logout across devices is not requested.

## 2. Files

New:

- `worker/google-auth.js` — server-side PKCE, identity validation, linking and onboarding.
- `api/auth/google/[action].js`, `api/auth/google/otp/[action].js`, `api/auth/google/otp/index.js` — Vercel entry points for start/callback/profile/complete and OTP status/verify/resend. Dynamic routes keep the project within Vercel Hobby's limit of 12 functions per deployment (11 total).
- `drizzle/0004_google_oauth.sql` — SQLite migration.
- `drizzle/pg/0002_google_oauth.sql` — PostgreSQL migration including RLS.
- `scripts/test-google.mjs` — provider-boundary integration tests against SQLite or PostgreSQL.
- `drizzle/0005_google_email_otp.sql`, `drizzle/pg/0003_google_email_otp.sql` — pending-flow OTP fields.
- `LOCAL_GOOGLE_OTP_SETUP.md` — development configuration and troubleshooting.
- `GOOGLE_AUTH.md` — this delivery guide.

Modified for Google authentication:

- `worker/index.js` — routes, linked-profile metadata and pending-flow logout cleanup.
- `worker/vercel-api.js` — server environment settings.
- `scripts/dev.mjs` — environment settings and correct multiple Set-Cookie forwarding.
- `public/app.js` — buttons, profile page, linking UI, callback errors and fail-closed Google API requests.
- `public/style.css` — scoped responsive auth styles.
- `package.json`, `package-lock.json` — Supabase SDK, phone validator and test command.
- `scripts/test-migrations.mjs` — additive migration count.
- `.env.example`, `README.md` — setup instructions.

The worktree already contained the earlier OTP implementation and its migrations/test changes. Those changes are preserved and should be reviewed together when committing.

## 3. Required SQL migrations

The complete, executable production SQL is in **`drizzle/pg/0002_google_oauth.sql`**. It creates:

- `google_identities(subject PRIMARY KEY, supabase_user_id UNIQUE, user_id UNIQUE REFERENCES users, email, avatar_url, created)`.
- `google_profiles(user_id PRIMARY KEY REFERENCES users, mobile, terms_accepted, privacy_accepted, policy_version)`.
- `oauth_flows(token_hash PRIMARY KEY, storage, link_user_id REFERENCES users, identity, phase, expires)` plus an expiry index.
- RLS on all three tables, without granting anon/authenticated clients access.

No existing table is dropped or rebuilt. Existing users, campaigns, joins, submissions, ledgers, payouts, sessions and admin records are preserved. Local SQLite uses the equivalent `drizzle/0004_google_oauth.sql`.

Also apply **`drizzle/pg/0003_google_email_otp.sql`** (SQLite: `drizzle/0005_google_email_otp.sql`). It adds OTP hash/expiry/attempt/send/error fields and invalidates old in-flight OAuth handshakes so they cannot skip the newly required OTP. Existing users and application sessions are preserved.

Use the existing migration runner, which tracks filenames and executes migrations transactionally. Vercel also runs pending PostgreSQL migrations on first API use with an advisory lock. Avoid manually running the SQL and then running the migration runner without recording the migration; the runner would attempt the same CREATE statements again.

```powershell
npm ci
npm run db:migrate
```

This command uses the configured Supabase database connection. Review pending migrations first; it also applies previously unapplied OTP migrations. No production migration was executed during this implementation.

## 4. Environment variables (names only)

Required Vercel production variables:

| Name | Purpose |
| --- | --- |
| `SUPABASE_URL` | HTTPS URL of the same Supabase project used for Google Auth. |
| `SUPABASE_ANON_KEY` | That project's public anon key, used by the server SDK. |
| `POSTGRES_URL` **or** `SUPABASE_DB_URL` | Existing server-only PostgreSQL connection; existing supported alternatives still work. |
| `CLIPADDS_TERMS_URL` | Published HTTPS Terms & Conditions document. |
| `CLIPADDS_PRIVACY_URL` | Published HTTPS Privacy Policy document. |
| `RESEND_API_KEY` **or** `BREVO_API_KEY` | Required transactional email provider for Google OTP. |
| `CLIPADDS_EMAIL_FROM` | Required verified sender address for Google OTP. |

Retain existing password-login/admin settings (`CLIPADDS_LOGIN_OTP`, `CLIPADDS_ADMIN_EMAIL`, `CLIPADDS_ADMIN_TOKEN`). Google OTP uses the shared email provider, but is always required even when password-login OTP is disabled.

**Google Client Secret is entered only in Supabase's Google provider configuration.** Neither it nor `SUPABASE_SERVICE_ROLE_KEY` is needed by this implementation. Never put private database credentials, email keys or owner tokens in frontend files, public-prefixed variables, Git or chat. Do not enable `CLIPADDS_DEV_EMAIL_LINKS` on production.

The existing Rules & data notice explicitly says it is not formal Terms or a Privacy Policy. Publish the actual documents and configure the two URLs; new Google profile registration fails closed until those settings exist. Consent timestamps and policy version `2026-12` are stored. Update the version when materially changing those documents.

## 5. Google Cloud and Supabase configuration

1. In Google Cloud, select/create the project and configure the Google Auth Platform consent screen: Clipadds branding, support email, verified domain `clipadds.com`, published privacy and terms URLs. Request only standard identity scopes (`openid`, `email`, `profile`). Use test users while the consent app is in Testing; publish for production when ready.
2. Create a **Web application** OAuth client.
3. Authorized JavaScript origin: `https://www.clipadds.com` (this server flow does not use Google Identity Services directly).
4. Authorized redirect URI: **`https://<SUPABASE_PROJECT_REF>.supabase.co/auth/v1/callback`**. Copy the exact provider callback shown by Supabase; a configured custom Supabase Auth domain changes it. This is the Google → Supabase redirect, not the Clipadds callback.
5. In Supabase → Authentication → Sign In / Providers → Google, enable Google and enter the client ID and client secret from step 2. Keep nonce checks enabled and do not enable acceptance of users without verified email.
6. In Supabase → Authentication → URL Configuration:
   - Site URL: **`https://www.clipadds.com`**.
   - Allowed redirect URL: **`https://www.clipadds.com/api/auth/google/callback`**.
   - The installed SDK may append its PKCE `__supabase_flow_id` query parameter to `redirect_to`. Also allow the narrowly scoped query variant **`https://www.clipadds.com/api/auth/google/callback?**`** if required by the project's redirect matcher. Do not use a domain-wide wildcard.
7. Enable Google signups in Supabase if new users should register. Ensure Google/email is the intended provider setup; application roles are never copied from Supabase metadata.
8. In Vercel, attach `clipadds.com` and `www.clipadds.com`. Production currently redirects the apex domain to `www.clipadds.com`, so `www.clipadds.com` is the canonical Google OAuth origin. Test production from `https://www.clipadds.com`; preview deployments cannot initiate this production flow. Local testing uses the loopback adapter and its separately allowlisted callback, detailed in the local setup guide.

Application callback: **`GET https://www.clipadds.com/api/auth/google/callback`**.
Onboarding page: **`https://www.clipadds.com/#google-profile`**.

## 6. Testing and limitations

Automated tests use the installed Supabase SDK, real application APIs and real SQLite/PGlite databases. Only external Supabase HTTP responses are mocked; PKCE verifier/challenge matching is checked by the mock provider.

Covered: new creator and agency, verified profile retrieval, onboarding access gate, invalid international phone, missing consent, administrator role rejection, creator/agency redirection, refresh-equivalent state reads, session expiry, logout, explicit linking with password/session proof, email collision rejection, matching Google identity, repeat login without duplicate users, single-use callback/onboarding, concurrent completion, cancellation, missing binding, swapped PKCE, invalid Google identity, suspended users, CSRF, production-host restriction and missing provider configuration. Existing password/OTP and campaign/payout/admin regression suites are retained.

Commands:

Recorded results after mandatory Google OTP: `npm test` **55 checks passed** (32 backend, 4 migrations, 3 HTTP, 7 Vercel, 9 Google+OTP); Google+OTP integration with `TEST_DRIVER=pg` **9 passed**. PostgreSQL backend regression previously passed 32 checks. The new tests cover email failure, absence of dev OTP exposure, OTP expiry, atomic attempt limits, resend throttling, replay, concurrent verification/completion, mandatory OTP for returning Google accounts, and explicit local callback configuration.

```powershell
npm test
npm run test:pg
$env:TEST_DRIVER='pg'
npm run test:google
Remove-Item Env:TEST_DRIVER
```

Browser checks: login and registration display the original four-color G, OR divider and existing forms. Registration and profile-completion components were measured at 375, 768 and 1280 CSS-pixel widths without horizontal overflow; touch targets exceed 44px. Profile UI was rendered with a mock profile response to verify required fields, read-only email and role choices. This is responsive component testing, not physical-device testing.

**Not live-tested:** actual Google consent, production Supabase delivery/code exchange, live production DB, Google Cloud configuration and Vercel deployment. No connected service credentials/project access were available. Complete a real new-creator, new-agency and existing-account-linking smoke test on `https://www.clipadds.com` after configuration. Do not treat mocked provider tests as proof that dashboard settings are already configured.

Account recovery remains the existing implementation. Google-only users can continue signing in via Google; password recovery depends on the pre-existing reset-email setup. No new SMS verification or additional agency onboarding fields were introduced because the current workflow does not require them.

## 7. GitHub and Vercel delivery

1. Review the worktree, including previously pending OTP changes. Keep secrets and database files out of the commit.
2. Create a feature branch and commit the listed source/migration/config-example/test/docs files (including both package files); push the branch to `https://github.com/clipadds/clipadds` and open a PR. Merge after review and passing checks. No push or production deployment was performed here.
3. Vercel project root should remain `AP_Agency_Red_Source/AP-Agency-Red` for this repository layout, with the existing static `public` output and Node API functions. Use Node 24 LTS and the lockfile install (`npm ci`); preserve existing framework/build settings.
4. Configure Production environment variables and the Supabase/Google settings above. Check the database target before running migrations. Keep the existing Vercel `drizzle/pg/**` includeFiles rule so new migration files ship with the function.
5. Deploy the merged branch. Existing Vercel auto-deploy integration can handle this, or use the existing deployment workflow. Redeploy after changing environment variables.
6. Verify canonical HTTPS redirects, Google consent and callback, creator/agency onboarding and redirect, existing-account linking, refresh, logout, email/password/OTP and existing owner admin access. Confirm no auth tokens appear in localStorage or URLs after the callback redirect.

The feature needs configuration, not a replacement authentication system. The SQL and routes are ready for the existing migration/deployment pipeline.
