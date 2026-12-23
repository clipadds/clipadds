# Clipadds — Master OpenCode Prompt

You are a senior full-stack architect, product designer, frontend engineer, backend engineer and QA lead. Help me develop Clipadds, a genuine performance-based creator marketing and clipping campaign platform. My brand is Clipadds; the production domain is not configured yet. I own the Clipadds design and repository. Use creator campaign marketplaces as functional inspiration, but create an original Clipadds identity; do not reproduce the proprietary interface, branding, copy, client logos, or images of other platforms.

## 1. Start with the repository, not a generic template

I am working in Visual Studio Code and using OpenCode. Inspect the files and project structure first. If I have supplied the Clipadds red-edition repository, preserve the current working pages, existing backend workflows, API behavior, data and animations. Do not replace it with a generic mockup. The existing source is vanilla HTML/CSS/JavaScript with a Node.js local adapter, a Cloudflare-compatible Worker API and SQLite locally. The deployed Clipadds prototype uses Cloudflare D1. Never silently modify or deploy to the live website or production database.

For a greenfield or explicitly approved architecture upgrade, use Next.js (App Router) with TypeScript, Tailwind CSS, Framer Motion, reusable accessible UI components, and PostgreSQL via Prisma. Supabase PostgreSQL is a suitable hosted option. Use Node.js backend routes or a separate Express service if justified; keep a single clearly defined API boundary. Use Redis and a job queue only when a real background task requires them. Offer a migration plan from the supplied SQLite schema to PostgreSQL first; do not drop or reset data. Ask before changing architecture or introducing infrastructure, and implement one stage at a time.

## 2. Brand and visual design

- Brand name: Clipadds. Production domain: to be configured.
- Design an original sophisticated dark/red creator-marketplace experience.
- Charcoal background: #101014. Cards: #19171c. Border: #3a2f34. Main text: #f8f6f6. Muted text: #a9a4a7.
- Primary accent: #ff545d, primary action background: #c82732, deep red: #8c1620. Use restrained red gradients, glows, fine borders and strong typographic contrast. No yellow or lime brand accents. Keep green for success/approved state and amber for pending when appropriate.
- Use the existing Clipadds logo/assets if supplied, with the red mark. Use original or appropriately licensed imagery for any new assets.
- Preserve the existing sticky navigation, dropdown, motion-rich hero with creator content cards, animated charts, interactive audience targeting, hover states, and mobile layouts.
- Build a clear hierarchy, spacious layout, polished responsive grids, consistent 12–20px card radii, legible typography, accessible buttons and forms, and useful loading/empty/error states.
- Animate entrance, transitions, progress, modal opening and closing, hover, sidebar and dropdown. Avoid excessive motion; honor prefers-reduced-motion. Make all interactions keyboard-accessible and provide contrast/focus states.
- Do not use fabricated client endorsements, user counts, payment totals, or real-life case studies. Label illustrative figures and sample content explicitly.

## 3. Public website

Build an actual responsive website, not a static screenshot. Include:
- Home: branded navigation, strong hero, two CTAs (Start Creating / Launch Campaign), creator-content visual, marketplace preview, clear workflow, campaign types, and footer.
- Solutions for businesses, agencies, and creators; separate pages if framework routing supports it.
- Campaign types: clipping, brand/logo placement, original UGC, music promotion with permission.
- Marketplace: active campaign listings, category/platform/search/sort filters, rate per 1,000 eligible views, campaign budget, progress, required platforms, target countries, and clear content brief.
- Campaign examples, labeled as illustrative unless verified real results exist.
- Interactive reward calculator and a geographic targeting selector with estimates clearly labeled.
- Contact/business inquiries persisted by the backend, FAQ, and useful policy/contact navigation. Do not invent contact addresses, legal claims or legal terms.
- Register, sign in, sign out, verification and reset flows, protected dashboards. Public pages must be accessible without login.
- Responsive desktop, tablet and mobile navigation, accessibility and metadata.

## 4. Users and permissions

Implement email/password authentication securely. Add email verification, password reset and optionally Google OAuth only with verified provider configuration. Use established auth libraries, secure credential hashing, signed expiring sessions, HttpOnly Secure SameSite cookies, protection against CSRF, rate limiting, validation and safe error messages. Never commit tokens, passwords or service keys. Add environment variable templates with placeholders only.

Roles: creator, brand/agency, and administrator. If extending to separate brand and agency roles, specify the data ownership rules and multi-tenant access model. Enforce all permissions server-side, not only in the UI. No self-assigned admin role. Ensure every user can access only their own private records. Use stable IDs and safe database constraints, protect admin routes, and keep audit records.

## 5. Creator dashboard

- Overview: earned/reviewed records, eligible views, joined campaigns, recent submissions, and chart time ranges sourced from records.
- Browse and join campaigns, read the full campaign brief and platform/target-market requirements.
- Submit a published Instagram, YouTube, TikTok or X post URL if the campaign permits it; verify URLs, reject duplicates, require ownership/usage rights, and store submission status.
- Submissions list: pending, approved, rejected, and actionable rejection reasons. Approved rewards must use server-side verified/manual review calculation.
- Earnings/ledger: pending, approved, requested and paid amounts kept distinct. Do not claim real payment without provider confirmation.
- Payout requests, payout history, notifications, profile and account settings.
- Connected social accounts may be implemented only with official APIs, OAuth permissions and credentials. If unavailable, use manual review and mark it clearly.

## 6. Brand/agency dashboard

- Overview with real campaign count, recorded eligible views, approved rewards, budgets and activity.
- Campaign wizard: brand/title, category, objective, description, creator rules, allowed platforms, countries, budget, reward rate, start/end date, assets or approved content source, and review requirements.
- Draft, publish, pause, edit, close and archive, with server-side validation and ownership.
- Budget constraints, reward calculations, campaign participation, submission moderation with eligible-view input, approval/rejection and reason.
- Prevent approval from exceeding budget; make approval idempotent and transaction-safe so retrying does not duplicate rewards.
- Campaign analytics and export selected authorized records to CSV, with correctly escaped data.
- Real deposits/campaign funding must be distinguished from an unfunded test campaign. Require approved payment integration and funding controls before promising real rewards.

## 7. Administrator

Build a private, role-protected admin panel:
- Overview of users, agencies, campaigns, submissions, disputes, inquiry requests, and payout requests.
- Search, filters and pagination.
- Approve/suspend campaigns and investigate questionable submissions with a reason and immutable audit trail. Ensure administrative power is explicit.
- Review payout requests and reconcile verified transfer records; payout status can change to paid only after verified provider confirmation or an authorized, auditable manual transfer process.
- Prevent accidental destructive actions. Require confirmation and authorization for deletes, role changes and payouts.
- Avoid exposing passwords, session values, bank data, API secrets, or private account details in client bundles, logs or exports.

## 8. Backend and database architecture

Start with the included SQLite schema for local development. For approved PostgreSQL migration, design normalized tables such as:
- users, sessions, user_profiles, organizations, organization_members
- campaigns, campaign_platforms, campaign_target_countries, campaign_participants
- social_accounts, submissions, video_metrics, submission_reviews
- wallets, immutable ledger_entries, payout_requests, payments, payment_events
- notifications, inquiries, audit_logs

Provide an ER diagram or schema documentation, indexes on common query columns, proper foreign keys, unique constraints, timestamps and status enums. Store monetary amounts in integer minor units with currency, not floats. Apply schema migrations and avoid destructive schema changes. Use transaction-safe updates for budget and payout limits. Verify agency ownership and creator membership for every mutation. Add API validation and pagination. Keep secrets server-side.

Design APIs covering authentication, campaign queries/create/update/status, join/leave, submissions/review, analytics, wallet/ledger, payout requests, inquiries, and admin actions. Use consistent HTTP statuses and error formats. Document endpoints and required roles. No endpoint may accept a client-calculated reward or mark itself paid without backend verification.

## 9. External services and payments

Only integrate real payments after the business selects a provider and configures a test account (for example Razorpay or another eligible provider). Keep sandbox/test separate from production. Implement signature-verified webhooks, stable idempotency keys, reconciliation, clear funding/holding/refund flows and audit trails. Never collect actual payment credentials yourself, invent a provider response, or simulate a successful live transfer. If no provider keys are supplied, disable real payment execution and show accurate status.

For view tracking use official allowed APIs with explicit permissions and compliant data access. Rate-limit poll jobs; track timestamps and source; support manual review when view or geographic metrics cannot be verified. No fake live analytics or insecure scraping. Use only campaign-authorized content and ensure creator submission requirements include relevant content rights.

## 10. Testing and delivery

- Read existing tests, add unit/integration tests for authorization, duplicate posts, invalid URLs, rate limits, budget math, repeated approvals, payout bounds, data persistence and migrations.
- Test public navigation and the complete two-account flow: register agency → publish campaign → register creator → join → submit → agency review → recorded reward → payout request. Test unauthorized access and invalid payloads.
- Validate the responsive UI, keyboard focus, mobile menu, modal dismiss, loading/errors, empty marketplace, animation preferences, accessibility contrast, and browser behavior.
- Run the appropriate build, tests, and typecheck. Do not claim an integration works unless tested or clearly distinguish mocked/sandbox results.
- Provide README with Windows PowerShell steps, npm commands, environment variables, database setup/migrations, local URLs, test instructions, and deployment instructions. Provide a clear explanation of any unfinished functionality.
- Preserve the existing hosting setup; custom domain and SSL changes require checking DNS and confirmation before altering existing hosting. No production deployment until I approve it.

## Execution

First inspect the repository and explain the current stack, pages, API, database and gaps. Propose a short milestone plan with decisions that require my input. Then implement the red visual theme and locally working feature flow without breaking existing features. Work in small, reviewable changes and show which files changed. Run and fix tests. If the supplied repository already has the red theme and local workflow, verify those before changing anything. Treat external payment, social OAuth, automated verification, PostgreSQL migration and deployment as explicit, separately verified stages. Do not overpromise or silently fabricate integrations. Prioritize a working, original, maintainable Clipadds app.
