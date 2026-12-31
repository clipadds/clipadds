# Clipadds — red edition

Editable local full-stack website for Clipadds. This is an independent copy of the previously published site; it does not change any hosted website or database. It keeps the original Clipadds marketing pages, red visual theme, responsive animations, campaign marketplace, geographic planning map, and both workspaces, and adds the complete campaign → submission → review → ledger → payout workflow with email verification, password reset, notifications and an owner administration panel.

The architecture is unchanged: plain HTML/CSS/JS served by a small Node adapter (`scripts/dev.mjs`) with SQLite (`node:sqlite`), plus a shared Cloudflare-compatible Worker API (`worker/index.js`) and additive SQL migrations. The SQLite path needs no npm dependencies. An optional PostgreSQL driver (`scripts/pg.mjs`) runs the same API against Supabase; it needs `npm install` (the `pg` package).

Brand rename notes:
- All user-facing branding, page titles, copy, notifications, logo/wordmark, generated filenames and package metadata now use **Clipadds**.
- No production domain is configured in this copy. The previous `apagency.in` canonical link and outbound domain links were removed rather than inventing a new domain; add the real Clipadds domain when it is ready.
- The default local database is now `data/clipadds.sqlite`. If an older `data/ap-agency.sqlite` exists and the new file does not, the dev server moves it (with SQLite `-wal`/`-shm` files) on startup so local records are preserved.
- Legacy configuration names (`AP_*` env vars, the old `X-AP-Local-Admin` header and old `ap_session` cookie) are still accepted for compatibility. Applied migration filenames (`0000_ap_core.sql`, `0001_ap_workflows.sql`) are kept unchanged so existing databases recognize them.

## Requirements

Google sign-in setup and delivery notes: [GOOGLE_AUTH.md](GOOGLE_AUTH.md).

- Node.js 22.13 or newer (developed and tested on Node 26; Node 24 LTS is recommended).
- Windows PowerShell (commands below), or any shell with Node.
- Chrome/Edge for manual UI checks. Headless Chrome works too.

## Quick start (PowerShell)

```powershell
node -v
npm ci
npm test
npm run dev
```

Open http://localhost:3000 in Chrome. `npm run dev` watches for file changes; `npm start` runs once. On first start the local server creates `data/clipadds.sqlite` (or moves an existing pre-rename database there) and applies the SQL migrations in `drizzle/`.

Run `npm ci` before development: the shared API uses the Supabase OAuth SDK and international phone validation, including when the database is SQLite. Old browser-local prototype data is not migrated.

### Static-only hosting fallback

If the frontend is deployed without a working API (where `/api/*` returns 404 or is unreachable), `public/local-api.js` takes over automatically. Registration, sign-in, email verification, campaign creation, joining, submissions, reviews, payouts and inquiries then work in the browser with data stored in that browser's `localStorage` (key `clipadds_local_db_v2`). When the real Node/Worker API is available, it is always used instead; the fallback never replaces the server backend in local development or on a full-stack deployment.

### Vercel deployment with Supabase

When this repository is deployed on Vercel with the Supabase integration connected, `api/[...path].js` runs the same `worker/index.js` API as a Vercel serverless function against Supabase Postgres. The function reads the integration's `POSTGRES_URL` (also accepts `POSTGRES_PRISMA_URL`, `POSTGRES_URL_NON_POOLING`, `SUPABASE_DB_URL`, `DATABASE_URL`, or the `POSTGRES_HOST`/`POSTGRES_USER`/`POSTGRES_PASSWORD`/`POSTGRES_DATABASE` parts), applies `drizzle/pg/*.sql` automatically with an advisory lock on first use, and serves `/api/*` for `clipadds.vercel.app`, `www.clipadds.com` and preview deployments.

Hosted notes:
- Set `CLIPADDS_ADMIN_EMAIL` and a random `CLIPADDS_ADMIN_TOKEN` (at least 24 characters) in Vercel to unlock `/admin` with the token form. `/admin` is rewritten to `/admin.html`; the Users tab shows mobile number, sign-in method (Google / Google + Password / Password) and last login, without ever returning password hashes, salts or session tokens. Owner actions are still audited in Postgres.
- **Transactional email:** sign-in OTP codes, email-verification links (24 h) and password-reset links (1 h) are emailed through Resend or Brevo when `RESEND_API_KEY` or `BREVO_API_KEY` and `CLIPADDS_EMAIL_FROM` are configured. Email links use the canonical `https://www.clipadds.com` origin. Verify your sender domain in Resend/Brevo before launch. If no provider is configured, the hosted API can still return the single-use verification link after sign-up/resend when `CLIPADDS_SHOW_VERIFY_LINK=1` (default for backward compatibility; password-reset links are never returned). With email configured, `CLIPADDS_SHOW_VERIFY_LINK` defaults to `0` so verification links are only delivered by email (set it explicitly to `0` as well). Never set `CLIPADDS_DEV_EMAIL_LINKS=1` on a public deployment.
- **Admin-only campaign source videos:** brands/agencies cannot upload or attach source video/material in campaign create/edit, and creators cannot upload video files; creators only submit a published public clip URL from the campaign's Submit clip flow. The site owner can upload, replace or remove a campaign's source video from **Admin → Campaigns**. Uploads go directly from the admin browser to Supabase Storage using a short-lived signed upload URL issued only to the owner; set `SUPABASE_SERVICE_ROLE_KEY` in Vercel Production (server-only, never in frontend/Git). The server auto-creates a public bucket named `campaign-videos` on first upload if missing (override with `CLIPADDS_VIDEO_BUCKET`; max size via `CLIPADDS_VIDEO_MAX_BYTES`, default 200 MB). Creators see the source video inside the campaign details and submit only the public clip link. Redeploy after adding the env var.
- If the database is not configured, `/api/*` returns a JSON 503 error instead of silently using browser-local storage.

### Supabase (PostgreSQL) database

The API can run against a Supabase project instead of the local SQLite file. Supabase is used as the Postgres database only: the app keeps its own auth, sessions and pages, and the local SQLite default stays available.

1. In Supabase, create a project (Free plan is enough). Open **Project Settings → Connect** and copy the **Session pooler** connection string (port `5432`), not the direct `db.<ref>.supabase.co` host — direct is IPv6-only on the free plan.
2. Install the one runtime dependency: `npm install` (installs `pg`).
3. Copy `.env.example` to `.env` and fill in:

   ```
   DB_DRIVER=supabase
   SUPABASE_DB_URL=postgresql://postgres.<ref>:<password>@<region>.pooler.supabase.com:5432/postgres
   ```

   `.env` is loaded automatically by `scripts/dev.mjs` and is gitignored. `DATABASE_URL` is accepted as a fallback name.
4. Apply the schema: `npm run db:migrate` (runs `drizzle/pg/*.sql`, tracked in `_migrations`). `npm run dev` also applies pending migrations on startup. On Vercel the API applies the same migration automatically on first request.
5. Start the server: `npm run dev` (or `npm run dev:supabase`). The startup log prints `Database: Supabase Postgres at <host>`.

Notes:

- The API SQL is portable; `scripts/pg.mjs` implements the D1-style `prepare/bind/first/all/run/batch` interface on `pg` and rewrites the small SQLite dialect subset (`?` placeholders, `rowid` → `seq`, `instr` → `strpos`, `INSERT OR IGNORE`).
- `batch()` runs inside one transaction on a single pooled client, so the same budget, approval and payout guards remain atomic.
- Row Level Security is enabled on every table with no policies: the server connects as the project owner and works normally, while the public anon key can read or write nothing. Add policies only if you later query these tables from `supabase-js`.
- Data in SQLite is separate from Supabase. There is no automatic copy; re-register test accounts or export/import if you need existing local rows.
- `npm run test:pg` runs the full 33-check backend suite against Postgres using PGlite (Postgres compiled to WASM, offline) — the same tests as `npm test`, on the other driver.
- `npm run test:vercel` runs the Vercel/Node serverless adapter suite against PGlite (URL/header conversion, cookies, inquiry storage, verify-link mode and owner token bridging).
- The local server still binds `127.0.0.1` and rejects other `Host` headers. For a public deployment, use Vercel with the Supabase integration (`api/[...path].js`) or host `scripts/dev.mjs` behind a proper reverse proxy; the Cloudflare Worker path still targets D1.

### Environment variables (local adapter)

`scripts/dev.mjs` loads `.env` from the project root when present (Node 20.12+), then reads process environment variables. `.env.example` documents the available names.

| Variable | Purpose |
| --- | --- |
| `PORT` | Local port (default `3000`). The server binds `127.0.0.1` only and rejects other `Host` headers. |
| `DB_DRIVER` | `sqlite` (default) or `supabase` / `postgres` to use Supabase Postgres. |
| `SUPABASE_DB_URL` | Supabase Postgres connection string (Session pooler, port 5432). `DATABASE_URL` is accepted as a fallback. |
| `CLIPADDS_DB_PATH` | Optional path to the SQLite database file (default `data/clipadds.sqlite`). |
| `CLIPADDS_LOCAL_ADMIN_TOKEN` | Optional owner-panel token, at least 24 characters. A valid token supplied as `X-Clipadds-Local-Admin` becomes the owner identity on `/api/admin*` requests only. |
| `CLIPADDS_DEV_EMAIL_LINKS` | Forced to `1` by `scripts/dev.mjs`. Makes the API return verification/reset links to the local app and skips account-link emails. Never set this on a public deployment. |
| `CLIPADDS_ADMIN_EMAIL` | Hosted setting: owner email used for the owner gate. The local adapter uses `local-owner@example.invalid`; Vercel defaults to `owner@clipadds.local` when unset. |
| `CLIPADDS_ADMIN_TOKEN` | Hosted Vercel owner token (at least 24 characters). Sent by `/admin` as `X-Clipadds-Local-Admin` and exchanged by the serverless adapter for the owner identity on `/api/admin*` requests only. |
| `POSTGRES_URL` | Set automatically by the Vercel Supabase integration (pooled Postgres connection). The serverless API also accepts `POSTGRES_PRISMA_URL`, `POSTGRES_URL_NON_POOLING`, `SUPABASE_DB_URL` or `DATABASE_URL`. |
| `CLIPADDS_SHOW_VERIFY_LINK` | Hosted Vercel setting. Defaults to `0` when `RESEND_API_KEY` or `BREVO_API_KEY` is configured (verification links go only by email) and `1` otherwise as a no-provider fallback that returns the single-use verification link after sign-up/resend. Set to `0` explicitly in production with email configured. Never affects password-reset links. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase key used by admin-only campaign source video uploads to Supabase Storage. Required for video upload; never expose it in frontend files or Git. |
| `CLIPADDS_VIDEO_BUCKET` | Optional Supabase Storage bucket name for campaign source videos (default `campaign-videos`). The bucket is created as public on first admin upload if missing. |
| `CLIPADDS_VIDEO_MAX_BYTES` | Optional maximum source video size in bytes (default `209715200` = 200 MB; capped at 2 GB). |

Legacy names (`AP_DB_PATH`, `AP_LOCAL_ADMIN_TOKEN`, `AP_DEV_EMAIL_LINKS`, `AP_ADMIN_EMAIL`) are still read for compatibility with older setups.

PowerShell examples:

```powershell
$env:PORT = "3100"
$env:CLIPADDS_DB_PATH = "C:\temp\clipadds-test.sqlite"
$env:CLIPADDS_LOCAL_ADMIN_TOKEN = (node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))")
npm run dev
```

## Test the full workflow locally

1. Open http://localhost:3000 and choose **Get started**. Register an **agency** account with a test email such as `agency@example.test` and a password of at least 12 characters.
2. New accounts are unverified. In local development the app shows a single-use **verification link** immediately after sign-up (and from **Verify email** or Settings if dismissed). Click **Verify email now** or open the link. Locally the link looks like `/#/verify/<token>`.
3. In the agency workspace choose **New campaign**. Fill in the objective, dates, platforms, target markets, budget, rate per 1,000 views, brief and creator rules. Brands/agencies cannot upload or attach source video/material — source videos are uploaded only by the Clipadds admin from the owner panel. **Save as draft** keeps it private; **Publish campaign** makes it active. Campaigns are labelled as unfunded test campaigns because payments are not connected.
4. Sign out. Register a separate **creator** account with another test email and verify it.
5. In **Discover campaigns** open the campaign and join it. Open **My campaigns** (or the campaign) and submit a public HTTPS post URL on a platform the campaign allows. Enter a manual view count and tick the rights confirmation checkbox. Each normalized post URL can be submitted only once.
6. Sign back in as the agency. Open **Review submissions**, enter the eligible views and approve (the server calculates the reward against the campaign budget) or reject with a reason of 3–500 characters. Approvals are transactional and budget-guarded; repeat approvals are rejected.
7. Sign in as the creator to see the reason for any rejection, notifications, and the ledger-derived wallet buckets: **Approved rewards**, **Awaiting transfer**, **Paid**, **Available**. Request a payout within the available balance.
8. Open the owner panel (below) to approve, reject or mark the payout as paid with a manual transfer reference, and to suspend/restore campaigns or accounts, flag submissions and review the audit trail.
9. Restart the server to confirm records persist in the local database.

Use only test accounts and demo links. Do not enter customer data. No real money moves: rewards and payouts are records only.

### Local owner panel (`/admin`)

Generate a random local token, start the server with it, and open http://localhost:3000/admin:

```powershell
$env:CLIPADDS_LOCAL_ADMIN_TOKEN = (node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))")
Write-Output $env:CLIPADDS_LOCAL_ADMIN_TOKEN
npm run dev
```

Paste the token into the unlock form. It is stored in `sessionStorage` for that browser tab only and sent as `X-Clipadds-Local-Admin`. Never share or commit the token, and do not expose the local port to the internet. On a hosted deployment the owner identity comes from the platform sign-in header instead, and the Worker requires `CLIPADDS_ADMIN_EMAIL` to match. The legacy `X-AP-Local-Admin` header and `AP_LOCAL_ADMIN_TOKEN` variable are still accepted for older local setups.

Owner panel features:

- **Overview** counts (users, campaigns, pending/flagged submissions, payouts, ledger totals, audit entries) — all from real database rows.
- **Users, Campaigns, Submissions, Payouts, Inquiries, Audit log** tables with search, filters and pagination. Passwords, salts and session tokens are never returned.
- **Campaigns:** suspend/restore (reason required). Suspended campaigns are hidden from the marketplace and block joins, submissions and reward approvals until restored. Agency owners are notified.
- **Submissions:** flag/unflag with a note visible to the agency reviewer. Flagging does not alter the status or reward.
- **Users:** suspend/restore (reason required). Suspension deletes sessions and unused tokens immediately and blocks sign-in until restored.
- **Payout requests:** approve (Requested → Approved), reject (Requested/Approved → Rejected, releasing the hold) and mark paid (Approved → Paid, requiring a 5–120 character manual transfer reference). Marking paid records a manual transfer completed outside the platform; no payment provider is connected.
- **Audit log:** every administrative action appends an entry with the owner identity, action, target and reason/note. There are no destructive delete actions and audits cannot be edited from the panel.

### Password reset and verification routes

- Forgot password in the sign-in dialog creates a single-use reset link (1 hour). With Resend/Brevo configured the link is emailed; locally (`CLIPADDS_DEV_EMAIL_LINKS=1`) it is shown in the dialog (`/#/reset/<token>`). The response is identical for unknown emails. Resetting the password signs out every existing session and also marks the email verified.
- Verification links expire after 24 hours; **Verify email** creates a fresh link, invalidates earlier ones and emails it when a provider is configured.

## Files

```
Clipadds/
  public/
    index.html           App shell (theme-color, script order)
    app.js               SPA: landing, auth, verification, workspaces, campaign wizard, reviews, earnings, notifications
    local-api.js         Browser-local fallback API used only when /api/* is unavailable on a static host
    marketing.js         Marketing pages, geo planning map, FAQ and platform rules pages
    style.css            Theme, animations, dashboard and new workflow/admin styles
    marketing.css        Marketing page, solutions, format and geo styles
    admin.html           Owner admin shell (noindex)
    admin.js             Owner panel: tabs, search/filter/pagination, action modals
    assets/              Original Clipadds imagery and red brand mark
  worker/
    index.js             Shared API (Cloudflare Worker compatible; local adapter calls fetch)
  api/
    [...path].js         Vercel serverless catch-all for single-segment /api/* routes
    verify|password|...  Explicit Vercel routes for nested API paths (verify/confirm, admin/action, ...)
    auth/google/[action].js, auth/google/otp/[action].js, auth/google/otp/index.js
                         Dynamic routes keep Google auth within Vercel Hobby's 12-function limit
  worker/vercel.js       Node/Vercel Request/Response adapter and owner token bridge
  worker/vercel-api.js   Shared Vercel entry point (Supabase Postgres pool + auto migrations)
  vercel.json            Vercel function includeFiles (Postgres migrations) and /admin rewrite
  drizzle/
    0000_ap_core.sql     Original core schema
    0001_ap_workflows.sql Additive migration: verification, token, moderation, ledger, notifications, audit, backfills
    0002_clipadds_brand.sql Updates old system-generated notification copy from AP Agency to Clipadds (leaves user content unchanged)
    pg/0000_init.sql     Full PostgreSQL schema for Supabase (final state of 0000–0002)
  scripts/
    dev.mjs              Local Node server + static files + owner token bridge
    db.mjs               SQLite binding, transactional batch, migration runner, database opener
    test-harness.mjs     Shared test helpers
    test-backend.mjs     API workflow, auth, permissions, ledger, admin, rate-limit tests
    test-migrations.mjs  0000 → 0001 → 0002 upgrade with legacy data, ledger constraints, brand notification migration, restart persistence
    test-http.mjs        HTTP smoke test against the real local adapter
    test-pg.mjs          Runs the backend suite against PostgreSQL (PGlite)
    pg.mjs               PostgreSQL binding, SQL dialect translation, migration runner
    migrate-pg.mjs       Applies drizzle/pg/*.sql to the Supabase database in .env
  package.json
  .env.example           Environment template (.env is loaded automatically when present; gitignored)
  MASTER_PROMPT.md
  README.md
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the local server on `127.0.0.1:3000` with `--watch` (uses SQLite unless `DB_DRIVER=supabase`). |
| `npm run dev:supabase` | Same server; intended for `.env` with `DB_DRIVER=supabase`. |
| `npm start` | Start the local server once. |
| `npm run db:migrate` | Apply `drizzle/pg/*.sql` to the Supabase database in `.env`. |
| `npm test` | Run all three SQLite test suites: backend API, migrations/persistence, HTTP smoke. |
| `npm run test:pg` | Run the full backend suite against PostgreSQL (offline PGlite, no project needed). |
| `npm run test:vercel` | Run the Vercel serverless adapter tests against PGlite (also part of `npm test`). |
| `npm run test:backend` | Isolated in-memory API integration tests (33 checks). |
| `npm run test:migrations` | Legacy 0000 database upgraded in place, brand notification migration, ledger constraints, file persistence. |
| `npm run test:http` | Spawns `scripts/dev.mjs` on a temp database and exercises real HTTP, cookies and the admin token bridge. |

The frontend is plain browser JavaScript and is syntax-checked with `node --check public/app.js public/admin.js public/marketing.js` (run each file separately). UI flows were exercised in headless Chrome during development.

## API summary

All API responses are JSON; errors use `{ "error": "message" }` with an appropriate status. `POST` requests require `Content-Type: application/json`, a same-origin `Origin` header, and bodies under 20 KB. Session cookies are `HttpOnly; Secure; SameSite=Lax`, removed for localhost by the dev adapter only.

| Method & path | Access | Purpose |
| --- | --- | --- |
| `GET /api/state` | Public | Visible campaigns, and for the signed-in user: profile, submissions, notifications, creator wallet/payouts/joins. |
| `POST /api/register`, `/api/login`, `/api/logout` | Public / session | Auth with PBKDF2-SHA-256 (100,000 iterations), 256-bit random session tokens stored hashed with a 7-day expiry. |
| `POST /api/verify/confirm`, `/api/verify/resend` | Public / session | One-time email verification (24 h expiry). |
| `POST /api/password/forgot`, `/api/password/reset` | Public | Single-use reset link (1 h); reset kills all sessions. Forgot never reveals whether an account exists. |
| `POST /api/profile`, `/api/notifications/read` | Session | Update display name/handle; mark one or all notifications read. |
| `POST /api/campaign` | Verified agency | Create (`mode: "Draft"` or default `"Active"`) or edit own non-archived campaign. Edits cannot drop the budget below recorded rewards. |
| `POST /api/campaign/status` | Verified agency | Lifecycle: Draft → Active/Archived; Active → Paused/Closed; Paused → Active/Closed; Closed → Archived. |
| `POST /api/toggle` | Verified agency | Legacy Active ↔ Paused shortcut; refused for suspended campaigns. |
| `POST /api/join`, `/api/leave`, `/api/submit` | Verified creator | Join open in-window campaigns; submit a normalized HTTPS post URL with rights confirmation and manual views. |
| `POST /api/review` | Agency | Approve (server-calculated reward, budget-checked) or reject (reason 3–500 chars) a pending submission, transactionally with ledger/review/notification writes. |
| `POST /api/payout` | Verified creator | Request a payout up to the ledger-derived available balance; records a hold. |
| `POST /api/inquiry` | Public (rate-limited) | Store a contact inquiry for owner follow-up. |
| `GET /api/admin` | Owner | No `section` → legacy combined lists. `?section=overview|users|campaigns|submissions|payouts|inquiries|audit&q=&status=&…&page=&limit=` → paginated section data. |
| `POST /api/admin/action` | Owner | `campaign.suspend`, `campaign.restore`, `campaign.video_upload_url`, `campaign.video_confirm`, `campaign.video_remove`, `submission.flag`, `submission.unflag`, `user.suspend`, `user.restore`, `payout.approve`, `payout.reject`, `payout.mark_paid`. Each is a conditional batch with an audit entry. |

Rate limits (stored in `limits`, keyed by SHA-256 hashes): sign-up/sign-in 25 per IP per 15 min and 8 per email per 15 min; verification confirm 20 per IP per 15 min; resend 5 per user per hour; forgot 5 per email per hour; reset 20 per IP per 15 min; inquiries 10 per IP per hour; authenticated writes 150 per user per minute.

## Data model, ledger and migrations

- `drizzle/0000_ap_core.sql` is unchanged. `drizzle/0001_ap_workflows.sql` is additive:
  - `users.email_verified` (existing accounts are grandfathered as verified), `users.status`, `users.updated`.
  - `auth_tokens` for verification/reset tokens (hashed, single-use, expiring).
  - Campaign fields: `objective`, `starts`, `ends`, `assets` (legacy column, no longer writable by brands/agencies), `funding` (default `unfunded`), `moderation`, `moderation_note`, `updated`.
  - Submission fields: `rights_confirmed`, `review_reason`, `reviewed_at`, `reviewed_by`, `admin_flag`, `updated`; `submission_reviews` table with one review per submission.
  - Payout fields: `updated`, `note`, `processed_by`, `processed_at`.
  - `ledger_entries`: append-only entries of type `reward`, `payout_requested`, `payout_rejected`, `payout_paid`, unique on `(type, ref_id)`. The migration backfills `reward` entries from existing Approved submissions (reward > 0) and `payout_requested` entries from existing Requested/Approved/Paid payouts.
  - `notifications` and `audit_logs`.
- `drizzle/0006_last_login.sql` adds `users.last_login`; `drizzle/0007_campaign_source_video.sql` adds `campaigns.source_video` (the admin-uploaded Supabase Storage object path). PostgreSQL equivalents are in `drizzle/pg/`.
- `drizzle/0002_clipadds_brand.sql` rewrites only the two old system-generated campaign moderation notification titles (and their bodies) from AP Agency to Clipadds. User-entered records are not rewritten.
- Wallet math (derived from the ledger, never from request input):
  - `earned` = sum of rewards
  - `held` = requested − rejected − paid
  - `paid` = sum of paid
  - `available` = earned − held − paid
- Approvals, payout requests and admin actions use `env.DB.batch([...])` with conditional `INSERT … SELECT … WHERE …` statements so the guard and the write commit atomically (no double approval, no double payout, no over-budget reward, no duplicate ledger entry).
- Multi-statement batches run inside `BEGIN IMMEDIATE … COMMIT` (with rollback on error) in the local adapter. Applied migrations are tracked in `_local_migrations`.
- Amounts remain integer USD dollars. Existing `created` columns that used `YYYY-MM-DD` are kept; new timestamps are ISO-8601 strings.
- The local SQLite file, the Supabase Postgres database and a hosted Cloudflare D1 database are separate stores. Nothing in this repository connects to or modifies a live site or anyone else's production data.

## Limitations and later stages (not implemented here)

- **Email delivery:** transactional emails (login OTP, verification and password-reset links) use Resend or Brevo when `RESEND_API_KEY` or `BREVO_API_KEY` and `CLIPADDS_EMAIL_FROM` are set. Local development returns verification/reset links through `CLIPADDS_DEV_EMAIL_LINKS=1` without emailing; without a provider the hosted API falls back to exposing the verification link when `CLIPADDS_SHOW_VERIFY_LINK=1` and never exposes reset links. Configure a verified sender/domain and set `CLIPADDS_SHOW_VERIFY_LINK=0` for production.
- **Payments:** no payment processor, card collection, funding flow or automated payout is connected. Campaigns are unfunded records. Payouts are manual: Requested → Approved → Paid (with a recorded transfer reference) or Rejected.
- **Social platforms:** no OAuth or API verification. Views, eligible views and geography are entered manually and reviewed by the agency; the geo map and landing/sample figures are labelled illustrative. Platform URLs are validated by HTTPS scheme and domain allow-list, and normalized (fragment removed; query removed except for YouTube).
- **Database/deployment:** SQLite and Supabase Postgres are both supported by the Node adapter, and the Vercel serverless adapter (`api/[...path].js`) runs the same API against Supabase Postgres. The Cloudflare Worker path still targets D1. The local server is for development only; it validates the `Host` header, binds `127.0.0.1`, and strips `Secure` from cookies solely for localhost. A production deployment still needs real email delivery, payment-provider webhooks, and a security/legal review.
- **Admin identity:** owner access stays tied to the platform-injected owner email header (`CLIPADDS_ADMIN_EMAIL`) or an admin token (`CLIPADDS_ADMIN_TOKEN` hosted / `CLIPADDS_LOCAL_ADMIN_TOKEN` local) exchanged by the server adapter. There is no self-assigned admin role, and no admin endpoint deletes records or changes user roles.
- **Legal pages:** formal Terms & Conditions (`/terms`) and Privacy Policy (`/privacy`) are served from `public/terms.html` and `public/privacy.html`, operated by Clipadds (Ap Agency) with contact `support@clipadds.com`, governed by the laws of India, effective 1 January 2027. The in-app "Rules & data notice" page is plain-language product documentation and links to them. Have qualified counsel review the documents and update the operator/contact details if they change. Google profile completion links to `https://www.clipadds.com/terms` and `https://www.clipadds.com/privacy` by default; `CLIPADDS_TERMS_URL` and `CLIPADDS_PRIVACY_URL` are optional overrides.
- **Open decisions:** which payment/payout provider (if any) to integrate, whether social OAuth/view verification will be added, and the PostgreSQL cutover plan. Each should be confirmed before implementation; none are presumed here.
