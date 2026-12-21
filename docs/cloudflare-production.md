# Private Cloudflare production preparation

Use `main` for both environments. Pushes continue through ConStat QA to
`constat-staging`. Only **Prepare private Cloudflare production** has a
production deploy step. It requires a manual dispatch on current main, a
successful push run including `deploy-staging`, and the same SHA serving 100%
of staging traffic. It rechecks main immediately before deployment.

The production config uses OpenNext directly, without the staging scheduler.
The pinned Worker is `constat-production`. A replacement ID requires review.
Keep workers.dev, previews, custom domains, routes, scheduled jobs and both
payment modes disabled. This workflow refuses public targets. It cannot be
used to perform cutover or to deploy after attaching a domain.

## Settings and release gates

Use GitHub environment `cloudflare-production`, restricted to branch `main`.
Leave the old Vercel environments and the staging credentials alone.

| Setting | Location and purpose |
| --- | --- |
| `PRODUCTION_CLOUDFLARE_ACCOUNT_ID`, `PRODUCTION_CLOUDFLARE_ZONE_ID` | Environment secrets identifying the account and the zone used for read-only route checks |
| `PRODUCTION_CLOUDFLARE_API_TOKEN` | Environment secret. Cloudflare **Specified Workers → constat-production → Editor** only. Allow read access to Workers Routes for the exact `constat.in` zone for the attachment check. No route or DNS writes. |
| `PRODUCTION_SUPABASE_PROJECT_REF` | Environment variable. Set only after the project and schema review below. Derives the exact `https://<ref>.supabase.co` build and runtime URL and the runtime `CONSTAT_LIVE_SUPABASE_PROJECT_REF`. |
| `PRODUCTION_SUPABASE_PUBLISHABLE_KEY` | Environment secret mapped to the public build input `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. The build checks it against the project's Auth settings. |
| `SUPABASE_SERVICE_ROLE_KEY` | Encrypted runtime secret on the production Worker only. Use the selected project's key. Never provide it to the build. |

The public build also sets `NEXT_PUBLIC_SUPABASE_URL` and sets both
`NEXT_PUBLIC_RAZORPAY_LIVE_CHECKOUT_ENABLED` and
`NEXT_PUBLIC_RAZORPAY_TEST_CHECKOUT_ENABLED` to `false`.
`wrangler.production.jsonc` sets `CONSTAT_DEPLOYMENT_ENV=production` and all
server billing switches to `false`. The complete billing inventory is in
[production-environment.example](production-environment.example). Do not
supply Test Mode keys, webhook secrets, bearers or the staging Vault token.

1. The approved Mumbai project is `constat-production` (`uubyyzruuggdcaoybzqt`).
   Check ref, organization,
   region, health, backups and Auth settings. From its SQL editor use the
   following read-only inventory. Run the last two queries only if the
   corresponding objects exist. Compare version numbers with the filenames
   in `supabase/migrations`. Keep the checkout linked to staging.
   ```sql
   select current_database(), current_user,
          to_regclass('supabase_migrations.schema_migrations'),
          to_regclass('private.billing_deployment_mode'), to_regclass('cron.job');
   select version from supabase_migrations.schema_migrations order by version;
   select mode from private.billing_deployment_mode;
   select jobid, jobname, schedule, active from cron.job;
   ```
   The [production baseline](#production-database-baseline) replaces the
   staging-specific steps for initial setup. Verify RLS, Storage, service RPCs,
   absence of staging jobs and the empty Live ledger before billing.
   Never convert an existing Test ledger or reuse a staging database.
2. Verify the dedicated credentials above. A fresh, versionless Worker
   needs its own service binding before the app can deploy. Keep it private
   during provisioning. Confirm no Test Mode secrets or scheduled triggers.
3. From a clean checkout with Node 24, run `npm ci`, then
   `npm run build:production -- --smoke` in a disposable directory for a
   compilation check without a project. It uses a reserved invalid origin and
   a placeholder public key. It creates no release marker. Use
   `npx --no-install wrangler deploy --config wrangler.production.jsonc --minify --dry-run`
   only for local packaging checks. Never upload this output.
4. After all prerequisites pass, dispatch the manual workflow from main.
   Check the production version message, bound project and disabled jobs.
   If a private preview is required, configure and verify a restrictive Access
   policy before allowing any workers.dev traffic in a separate reviewed step.
   Confirm anonymous access is denied before using an authorized production
   account to test login, dashboard, sign-out and recovery. Never expose a
   preview for convenience.

## Production database baseline

The initial production ledger contains 104 versions through `20261221000000`.
The historical files in `supabase/migrations` remain the staging source.
To reproduce the reviewed production SQL offline, run
`node scripts/production-baseline.mjs /path/to/new-directory` outside the
output directory. The script verifies the original history digest and writes
only SQL under the new directory. It does not contact either project.

The same version numbers keep future migration ordering consistent. Seven
filenames explicitly label production variants. These remove inherited table
maintenance permissions, block all seven Test tables from their creation,
lock the deployment to the Live ledger, preserve the site completion routines
without staging secrets and deny lifecycle authorization. The final version
checks isolation and grants instead of installing a cron. The ledger name
selects the data partition only. Both app payment modes stay disabled.

For reproduction, use a fresh isolated Supabase Postgres 17 instance with
automatic Data API DML grants disabled. Check all role grants, policies and
the absence of schedules, users, objects and payment rows. The hosted
`ensure_rls` DDL event trigger is not an RPC. Do not disable it.

For future production changes, compare the exact new versions against this
baseline and rehearse in isolation. Use a separate CLI work directory with
seeds off. Confirm the project name, region, host and ref immediately before
each write. With CLI 2.117.0 the dry run is
`supabase db push --linked --project-ref uubyyzruuggdcaoybzqt --skip-vault --dry-run`.
Never include roles or seeds. If the plan differs, stop and inspect the
remote ledger. After any failure compare the applied versions before
rehearsing and dry-running only the outstanding changes. Never repair or
replay historical versions just to align their names with staging.

## Cutover requires separate authorization

1. First verify the **automatic** staging event scheduled for 22 December
   2026 at 03:00 UTC (08:30 IST). In Cloudflare Worker logs filter to
   `constat-staging`, the scheduled event type and `0 3 * * *`. Match
   `Staging reconciliation`, the scheduled timestamp, zero failures and the
   Supabase reconciliation receipts. An on-demand RPC is insufficient.
2. Recheck authoritative nameservers, all current A/AAAA/CNAME records, TTLs,
   proxy state, custom domains, Workers Routes, redirects and the actual
   serving Worker and version for both names. Save a private export of this
   baseline, the previous Auth allowlist and any Live webhook settings.
   Resolve any discrepancy with the owner before release. The preparation
   inventory found no apex or www address, Worker attachment or redirect in
   the visible zone. Do not assume an empty zone is the intended baseline.
3. Confirm the private production checks, rollback target and approved
   canonical hostname. Assuming the apex is canonical, add production Auth
   redirects for `https://constat.in/auth/callback` and its exact query
   variants `?next=/onboarding/company`, `?next=/subscribe/complete` and
   `?next=/reset-password`. Preserve other approved callbacks. Check custom
   email templates, SMTP and any OAuth provider callback configuration.
4. With approval, move only the exact apex and www mappings. For a zone with
   no existing origin, add both Worker Custom Domains to `constat-production`
   and let Cloudflare manage DNS and TLS. If mappings exist, use the reviewed
   reassignment plan for those names and preserve unrelated records. Verify
   certificates, then redirect www to the canonical HTTPS apex preserving
   path and query. Test with a temporary redirect before making it permanent.
   Set production Supabase Auth Site URL to `https://constat.in`. Check DNS,
   TLS, redirects, signed-out access, sign-in, dashboard and email callbacks.
5. Keep billing disabled unless separately approved. Before enabling it,
   verify the Live plan, key pair, webhook signer and independent reconciliation
   bearer from the production template. `RAZORPAY_LIVE_ENTITLEMENT_SUBSCRIPTION_ID`
   is needed only for restricted single-subscription verification. In Razorpay
   Live Mode approve the canonical website and point a separately signed
   webhook at `https://constat.in/api/razorpay/live-webhook`. Configure the
   subscription events authenticated, activated, charged, pending, halted,
   paused, resumed, cancelled and completed, plus refund.created,
   refund.processed and refund.failed. Verify signed delivery before opening
   checkout. Live recovery needs its own authenticated
   `GET /api/razorpay/live-reconcile` schedule. No production scheduler is
   installed here. Keep the Test webhook and staging cron unchanged.

## Rollback

1. Freeze releases and new checkout. If Live billing was enabled, pause the
   new scheduler, restore prior Live webhook routing and preserve receipts
   for reconciliation. Do not reverse payments or erase database history.
2. Restore the recorded prior Worker version and exact hostname assignments.
   Remove only new domain bindings and redirect rules, then restore the prior
   records, proxy flags, TTLs and redirect rules from the export. If a name
   previously had no mapping, restore that absence. Do not repoint to staging.
3. Restore the prior production Auth Site URL and allowlist, then verify
   DNS, TLS, redirects, sign-in, dashboard and billing delivery against the
   baseline. Retain the failed private version for diagnosis. A Worker
   rollback does not roll back migrations.
