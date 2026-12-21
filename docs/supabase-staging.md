# ConStat Supabase staging

Use the approved staging HTTPS origin for Auth, the Razorpay Test Mode
`/api/razorpay/test-webhook` endpoint and the [lifecycle worker](site-lifecycle.md).
Restore the [daily reconciliation trigger](razorpay-test-entitlements.md#cloudflare-staging-reconciliation)
separately during Cloudflare staging setup.
For hosted attendance QA, set `PLAYWRIGHT_TEST_BASE_URL` to match the trusted
`EXPO_PUBLIC_CONSTAT_WEBSITE_ORIGIN` used by mobile. Earlier deployment URLs
below are historical evidence only.

## Project and deployment boundary

The confirmed staging project is `constat-staging`, reference
`ckyhjqyswmswewmkwcnb`. Linking creates only the ignored local runtime file
`supabase/.temp/project-ref`; it does not authorize a migration push. The first nine
reviewed migrations through the company-billing settlement foundation were
applied to staging on 2026-09-26. A linked dry run then showed no pending
migration, seed, or custom role. The staging app at that checkpoint was deployed at
`https://constat-staging-app.vercel.app`.
The tenth evidence-only Test Mode backend migration was applied on 2026-09-28,
followed by its app rollout through the existing staging Git integration.
Hosted Test Mode checkout and genuine signed charge delivery were verified on
2026-09-29. The eleventh entitlement migration was then applied and commit
`262f84f` reached Ready on the existing staging app. Independently bound
single-site settlement is enabled only there; all legacy/free access remains
preserved. Customer production and Live Mode were not changed.

The deployed migration order is:

1. `20260919000100_initial_constat_schema.sql`
2. `20260921000100_auth_workspace.sql`
3. `20260924000100_harden_data_api_privileges.sql`
4. `20260924000200_phase5_daily_work.sql`
5. `20260925000100_phase5_remaining_operations.sql`
6. `20260926000100_employee_onboarding.sql`
7. `20260926000200_employee_deactivation.sql`
8. `20260926000300_company_billing_draft.sql`
9. `20260926000400_company_billing_settlement_foundation.sql`
10. `20260928000100_razorpay_test_backend.sql`
11. `20260929000100_razorpay_test_entitlements.sql`
12. `20260930000100_site_billing_recovery.sql`
13. `20260930000200_subscription_replacement.sql`
14. `20260930000300_live_billing_boundary.sql`

Under explicit staging-only approval, migrations 13–14 applied once on
2026-09-29 after the dry run listed exactly those two files and no seeds/roles.
All fourteen versions are recorded, the next dry run is empty, and linked
warning-level schema lint passes. North still has one entitlement and one
settlement receipt; all three free-site flags and project/membership/assignment
fingerprints are unchanged. The pending test site remains uncovered. Database
mode is Test; Live remains disabled. No new checkout or genuine delivery check ran. The owner reports the
three refund events are now selected in the existing Test webhook without changing
its URL/secret; actual delivery remains for the consolidated session. See
[replacement and Live boundary](live-billing-and-replacement.md).

The matching app commit `7223917` reached Ready on the existing staging alias.
An authenticated CLI-triggered `/api/razorpay/test-reconcile` run returned 200
on 2026-09-29; both existing links recorded successful checks. North's one
entitlement/receipt and paid dates, all free access, and the pending site's locked
state remained unchanged. Daily scheduling was enabled at 03:00 UTC at that
checkpoint. The manual run did not verify a scheduled invocation. Live remains off.
See the [rollout evidence and consolidated session](production-release.md).

Always preview the pending migration list with:

```sh
supabase db push --linked --dry-run --skip-vault
```

Do not run a non-dry push without explicit deployment approval. Never run a
remote reset.

## Data API security

Release work based on `3c146e5` adds migration 12,
`20260930000100_site_billing_recovery.sql`, plus customer cancellation/recovery,
correct refund event handling and public draft notices. Migration 12 applied
once on 2026-09-29 after a matching dry run; the final dry run was empty and
remote schema lint passed. North's one entitlement/settlement receipt, all three
free-site flags and project/membership fingerprints were unchanged. No payment
or domain cutover occurred. Release app code `1dde734` reached Ready on the
existing staging alias. Daily reconciliation was subsequently explicitly
approved; only its independent server-only secrets and enable flag were added
to that Vercel project's serving environment for the next deployment. This is
configuration evidence, not proof of a successful cron run or refund delivery.
The known staging team is Hobby; daily catch-up is not a production recovery SLA.
See [release readiness and the final-session plan](production-release.md).

Staging has automatic exposure for new tables disabled. The hardening
migration does not rely on that setting:

- It removes all current application-table privileges from `anon` and
  `authenticated`, including `TRUNCATE`, `REFERENCES`, `TRIGGER`, and
  `MAINTAIN`.
- The first four migrations grant `authenticated` the reviewed 20 table
  operations used by the workspace, Machinery, and Daily Work clients. The
  fifth adds the Phase 5 operational table grants. The sixth migration
  adds only `SELECT` on `employee_invitations` for company Super Admins under
  RLS; its three new RPCs are executable by authenticated users with their own
  database-side authorization checks.
- The seventh migration adds the guarded Employee-deactivation RPC. The eighth
  adds two billing tables with authenticated `SELECT` only, a guarded unpaid
  site-request RPC, and a read-only project-access-status RPC. Browser roles
  cannot set a paid period, mark a site paid, or arm enforcement.
- The ninth adds an RLS-enabled settlement receipt with no browser table grants.
  Only `service_role` may execute its guarded settlement RPC; direct
  `service_role` writes to the billing account, site selections, and receipt
  are revoked. The app does not call the RPC.
- The tenth adds four RLS-protected Test Mode linkage/evidence tables. Browser
  roles have no table or RPC access. The service role has table SELECT only
  and four restricted mutation RPCs with fixed empty search paths. None calls
  settlement or changes existing project access.
- It gives `anon` no application-table access and no onboarding or private
  function execution.
- It preserves only reviewed server-role privileges without putting a secret
  or service-role key in application code.
- It removes automatic future table, sequence, and function grants from the
  browser roles. Each future module must opt in through its migration.
- All 31 deployed application tables keep RLS enabled. Grants open an
  operation; RLS still decides which tenant, project, role, and row can use it.

The complete local pgTAP suite must pass before any later deployment, including
`data_api_grants.test.sql`, `phase2_auth_workspace_rls.test.sql`, and
`phase3_machinery_rls.test.sql`, plus `phase5_daily_work_rls.test.sql` for the
Daily Work boundary.

## Razorpay Test Mode backend rollout

Vercel account `rishikavali`, team `Constat`, project `constat-staging-app` owns
the exact staging alias. Its configured serving branch is
`feature/phase5-daily-work`; Vercel labels this separate staging project's
serving environment `production`, not a customer production deployment.
Backend commit `7cbc383` reached Ready through that Git integration.

`https://constat-staging-app.vercel.app/api/razorpay/test-webhook` returned
HTTP 400 `invalid_signature` for a forged POST without redirecting to login;
GET returned 405. The staging environment contains server-only Test Mode API
credentials, its matching database credential and an independent signing
secret. Public Supabase variables were preserved. Initially only webhook
processing was enabled. A subsequent authorized environment-only redeploy of
`ad579d5` enabled both Test Mode checkout flags and the verified ₹2,999 plan.
The account owner configured the seven documented subscription webhook events
and personally completed one North-only staging checkout.

A post-migration dry run found nothing pending. Read-only checks confirmed
the new evidence tables were empty, no paid sites or settlement events existed,
and billing/project/membership fingerprints were unchanged. The earlier
cookie-only captured Test Mode charge is not adopted or credited. Those were
the initial rollout checks, not the later payment's state. The subsequent
read-only check verified the new exact company/North subscription binding,
active quantity 1, captured ₹2,999, paid invoice, three HTTP-200 signed webhook
receipts and one verified charge row. Paid sites, authorized slots and settlement
events remained zero, with North/South access unchanged.

The authorized migration-11 rollout applied only
`20260929000100_razorpay_test_entitlements.sql`, with no seeds/roles. A final
dry run was empty. The entitlement ledger has RLS; anon/authenticated cannot
execute settlement. Server-only `RAZORPAY_TEST_ENTITLEMENTS_ENABLED` and
`RAZORPAY_TEST_SITE_BILLING_ENABLED` were enabled in the existing staging project.
Public settings and secrets were not changed. North's existing charge was
freshly reconciled through the signed-in app twice: one entitlement and one
settlement receipt, exact paid end `2026-10-28T18:30:00Z`, no new payment.
North/South free access and dashboards remain usable; no company paywall is armed.
A new site named `Staging paid-site test 2026-09-29` was saved through Add Site.
Its dashboard is locked pending payment. No checkout/payment was initiated by
the agent; the user-managed new-site checkout remains pending verification.
See [per-site implementation and evidence](razorpay-test-entitlements.md).

## Phase 5 Daily Work smoke result

A focused authenticated smoke test was completed against `constat-staging`
through the committed application running locally. It used the existing
staging Super Admin and the designated test projects `daily work north` and
`daily work south`.

- Default activities were loaded in `daily work north`.
- An Earthwork log for 12.5 m³ produced one completed dashboard activity and a
  matching Recent work entry.
- `daily work south` did not show the North log. Returning to North and
  refreshing retained it.
- Updating the quantity to 13.5 m³ retained exactly one log.
- Deleting the test log returned the dashboard work-activity total to zero.
- The public `/`, `/login`, and `/signup` checks passed.

At the time of that Daily Work smoke test, Employee permissions had not been
manually tested. Subsequent focused hosted checks used the designated
North-only staging Employee for role and project isolation. No production
validation has occurred. The original
Daily Work result verifies that slice only.

## Remaining Phase 5 earlier local review boundary

The remaining operational modules—Workforce, Custom Tracking, Materials,
Stores, Concrete, Diesel, Accounts, and Issues—are implemented locally with
project-scoped cloud dashboard inputs and private media Storage. Local SQL/RLS
tests passed **219 assertions across 5 files**; focused remaining-operations unit tests passed
**11/11** and full Vitest **76/76**; the focused Phase 5 Chromium test passed **1/1**; and the earlier full
Chromium suite passed **19/19**. A real normalized JPEG upload/read and
cross-project Storage denial were verified on disposable local Supabase. After
the media-policy correction, a focused local Storage API cleanup test passed
**1/1**; the full Chromium suite was not rerun. The new policy denies deletion
of attached photos and another user's unattached upload, while a private
trigger permits the authorized detaching editor to clean up the former photo.
Database first-attachment checks require the existing private upload to belong
to the signed-in actor; local two-user tests rejected forged attachments on
record creation and correction without minting cleanup permission.
Those local checks did not verify the fifth migration or app on staging;
subsequent hosted checks were separate. The sixth Employee-onboarding migration
and its focused hosted flow were verified later.

Browser-local history remains preserved but is not automatically imported.
The registered `/data` page does not offer the demo's incomplete browser JSON
export as a cloud backup. Staging has the nine migrations listed above. No
production validation has occurred. Focused
hosted Employee restrictions and project/media isolation were subsequently
tested with designated staging identities. A separate invitation, confirmed
signup, approval, North-only access, and audited cleanup smoke test also passed.

## Employee deactivation and billing-foundation rollout

Migrations 7 and 8 were applied in order after a linked dry run listed only
those files. Remote migration history records all eight, and a subsequent dry
run found nothing pending. Linked schema lint reported no errors. Read-only
checks confirmed both new billing tables were empty, RLS was enabled on both,
`anon` had no table access, and `authenticated` had no billing-table update
grant. The browser may request an unpaid site choice but cannot charge or
activate it. A read-only check under an approved Super Admin identity for the
designated staging company confirmed North and South project access still
passes; no project or billing record was changed. The later hosted lifecycle
check used a disposable Employee: North-only assignment, deactivation,
refreshed access denial, and membership/assignment audit state were verified.
This does not validate billing or production.

## Billing settlement foundation rollout

The ninth migration was applied after a linked dry run listed only
`20260926000400_company_billing_settlement_foundation.sql`, with no seeds or
custom roles. Linked migration history then listed all nine versions, and a
second dry run found nothing pending. Read-only schema checks found RLS enabled
on all 27 application tables, zero `anon` table grants, and no
`authenticated` table or RPC access to the settlement receipt/function. Direct
`service_role` billing-account, site-selection, and receipt writes are denied;
the guarded settlement RPC is executable only by `service_role` and its
definer functions have fixed empty search paths. The designated North and
South test projects remained covered with no paid cutover, and the settlement
receipt table was empty. No payment was settled or site activated. Provider
verification, UPI authorization, and a hosted payment flow remain untested.

Recreating the compatible local Storage runtime currently requires the
temporary official Supabase CLI beta (`2.118.0-beta.90`, Storage API
`v1.77.5`). Global stable CLI `2.117.0` produced a local Storage
incompatibility. Do not patch Supabase-owned Storage tables or indexes to work
around that local runtime mismatch.

## Auth configuration before staging tests

Database migrations do not configure hosted Auth URLs. Before testing a
deployed staging application:

1. Set the Auth Site URL to the staging application origin.
2. Add the exact `<staging-origin>/auth/callback` URL to the allowed redirects.
3. Configure the deployment with the staging public Supabase URL and
   publishable key only. Never add a secret or service-role key to the browser.
4. Keep email confirmation enabled only if the staging test flow has an
   approved way to receive and follow confirmation mail; otherwise make an
   explicit staging-only decision before testing registration.

Do not push the complete local `supabase/config.toml` to staging. Local Auth,
MFA, pooler, and storage defaults are not a deployment configuration template.

## Local secret and link safety

- `.env.local` and `supabase/.temp/` are ignored by Git.
- `.env.example` contains placeholders only.
- Migration, test, and documentation files must never contain API keys,
  database passwords, access tokens, JWT secrets, or connection strings.
