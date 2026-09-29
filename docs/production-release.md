# Release readiness — continuation from `2605cae`

## Boundaries and verified targets

Development started from clean `feature/phase5-daily-work` at `3c146e5`.
The only verified hosted target is **staging**:

- Vercel `constat/constat-staging-app`, project
  `prj_q0psy0SeEwkOAZeQ3ZTcN7P0HEMv`, serving
  `https://constat-staging-app.vercel.app` from this feature branch.
- Supabase `constat-staging`, ref `ckyhjqyswmswewmkwcnb`, fourteen applied
  migrations through `20260930000300_live_billing_boundary.sql`.
- Vercel calls this project's serving slot `production`. That platform label
  does **not** make it ConStat's customer production environment.
- Read-only inspection found the known Vercel team on Hobby with no existing
  cron definitions. `constat.in` and `www.constat.in` exact-alias lookups returned
  404 in this scope. Public DNS has a Vercel-facing configuration, but does not
  establish the owning project/account. No approved customer production
  Vercel project, Supabase project or release branch has been identified.
- Do not change DNS, use staging as production, create production projects,
  enable Live keys or infer that customer production does not exist elsewhere.
  Identify/approve separate production targets as a launch setup task.

## Local release patch

Migration 12, `20260930000100_site_billing_recovery.sql`, is additive and
**applied to disposable localhost and staging**. Historical migrations remain untouched.

- Normal Add Site retains the exact newly saved site through the checkout
  dialog. Quantity is always one; ₹2,999/month includes GST; each site renews
  independently. A browser success message cannot authorize operations.
- Customer management supports existing-subscription retry links, explicit
  active-subscription cancellation at period end and missed-payment recovery.
  A failed renewal grants no extra period. Expiry is enforced by PostgreSQL's
  clock; it does not depend on cron. Refund suspension is monotonic per payment.
- `refund.created`, `refund.processed`, `refund.failed` replace the incorrect
  `payment.refunded` instruction. Fresh refund and payment reads must agree;
  pending/failed events do not invent a refund or restore suspended access.
- API recovery has its own evidence provenance, never fake webhook events.
  Evidence, receipt and finite entitlement commit atomically. The old unlinked
  localhost charge is ineligible. Leased, bounded invoice scans are repeatable.
- The reconciliation endpoint is separately secret-authenticated and disabled
  by default. `vercel.json` prepares one daily Test Mode run at 03:00 UTC;
  Vercel Hobby's timing is approximate. In staging only, `CRON_SECRET` must
  equal the independent `RAZORPAY_TEST_RECONCILE_SECRET`. Neither may reuse an
  API/webhook secret. Production needs more frequent scheduling, adequate queue
  capacity, alerts and an agreed recovery latency; daily is not a production SLA.
- New public policy routes are explicitly pre-release drafts with noindex
  metadata and a shared "not final customer terms" notice, not approved
  customer terms. They invent no legal operator, contact, address, deadline or
  retention period. Parikrithi Infra Projects is a test customer, not an assumed
  ConStat legal operator.
- `production-environment.example` contains empty Live names and off switches.
  The separate Live adapter/ledger is now implemented locally with deployment,
  key, namespace and database-mode guards. All Live flags remain off; it has not
  contacted the provider or been configured for customer production. This is
  not a silent key swap or proof of Live readiness.
- A production-build regression exposed demo initialization reading its saved
  selection before refreshing local access. Refresh now precedes that lookup;
  no browser history is deleted or imported into cloud data.

## Automated evidence

All runs use disposable localhost Supabase, its already compatible Storage
runtime and headless Playwright Chromium. `.env.local` is untouched. Provider
mutation flags are disabled; provider responses in these tests are simulated.

- `npm test`: **196/196, 24 files**, passed.
- `npm run typecheck`, `npm run lint`: passed.
- `node scripts/local-billing-browser.mjs build`: Webpack production build
  passed using explicitly local Supabase values, not staging's `.env.local`.
- `node scripts/local-billing-browser.mjs production-server`, followed by
  `node scripts/local-billing-browser.mjs full`: **28/28** passed. Includes
  company/project isolation, account-switch races, private media, all operations,
  demo preservation, Add Site lock/payment gate and management UI. Management
  browser responses are mocked; SQL tests exercise the real transaction gate.
- `node scripts/test-billing-sql.mjs --all`: **482 assertions in eleven files**
  passed in rollback-only transactions, both with migration 12 injected and
  after its local apply. Retired
  aggregate functions are tested for execution denial on current schemas; their
  older scenarios remain version-guarded, not re-enabled to make tests pass.
- `supabase migration up --local`: applied only migration 12 successfully after
  verifying the localhost API and eleven local migration versions. No reset.
  `supabase db lint --local --level warning`: passed on all twelve applied local
  migrations with no warnings/errors.
- Earlier runs are not hidden: the development full browser run had 21 passes/
  seven failures (Next HMR exception, obsolete fixture location/port). The first
  production run had 23 passes/five demo-selection failures; fixed above.
  The final production run had no failed tests. Intentionally injected request
  failures are expected and asserted; they are not provider payment failures.

No genuine new payment, renewal failure, cancellation, refund or scheduled
recovery execution was tested on Razorpay during this development checkpoint.

### Local continuation from `2605cae`

Migrations 13–14 implement terminal replacement and a separately guarded Live
ledger/adapter. They were subsequently applied to staging under explicit rollout
approval; see the checkpoint below. No environment or domain was changed.
See [the detailed rules](live-billing-and-replacement.md). The owner reports that
the three refund events are selected in the existing Test webhook; genuine
delivery verification remains deferred to the consolidated session.

- `npm test`: **222/222 in 26 files**, passed. Includes mocked Live transport,
  wrong-mode/target/key denial, cookie/notes separation, forged signature and
  replacement invoice/binding/replay coverage. No provider calls were made.
- `node scripts/test-billing-sql.mjs --all`: **564 assertions / 13 suites**,
  passed in rollback-only local transactions both with migrations 13–14 injected
  and after their local application.
  Actual RLS/transaction tests cover grants, isolated ledgers, atomic evidence,
  renewals/cancellation/refunds, preserved free access and historical replacement.
- `supabase migration up --local`: applied only migrations 13 and 14 after
  loopback API, local Unix Docker and the prior twelve versions were verified.
  `supabase db lint --local --level warning`: passed, no schema errors.
- `npm run typecheck`, `npm run lint`, `git diff --check`: passed.
- `node scripts/local-billing-browser.mjs build`: Webpack production build passed
  with explicit local Supabase and all provider mutations/Live flags disabled.
- Focused Chromium billing tests: **2/2** passed, including explicit replacement
  confirmation, exact predecessor/site payload, cancelled checkout remaining
  locked and default-off Live endpoints. The provider is mocked.
- `node scripts/local-billing-browser.mjs full`: **28/28** passed against the
  isolated production build, including operational/media/company/project and
  account-switch regressions. No unexpected errors were reported by the billing
  test's console/page/HTTP-5xx checks. Existing deliberately injected failure
  scenarios remain synthetic and asserted; no genuine provider failure was tested.

### Staging SQL rollout

Release code checkpoint: `671a7dc`. Linked ref/name matched staging; eleven
prior migrations were applied and the dry run listed only migration 12, with
no seeds/roles. `supabase db push --linked --skip-vault` applied it once.
History now has twelve migrations; the new dry run is empty and linked warning-
level schema lint passes. Read-only before/after checks show one North period,
one settlement receipt, three grandfathered free sites and identical project/
membership fingerprints. Seven settlement/recovery functions retain fixed empty
search paths, service execution and no anonymous/authenticated execution.
Both new tables have RLS enabled, no anon/authenticated privileges and only
SELECT for service_role; mutation is restricted to the reviewed RPCs.
After the policy clarification, typecheck, ESLint and the local Webpack build
passed again. All four draft routes returned HTTP 200 with the explicit draft
notice and `noindex, nofollow`; the disabled reconciliation route returned 404.

App code `1dde734` reached Ready at the existing staging alias. Public landing,
pricing and all four draft notices returned 200; invalid webhook signatures
returned 400 before provider/database processing. No checkout was requested.

The scheduler's environment update initially required explicit approval for
ongoing provider reads and entitlement updates; no write ran before that
approval. After the owner approved daily staging reconciliation, Vercel's
supported `env add` configured only `RAZORPAY_TEST_RECONCILE_SECRET`,
`CRON_SECRET` and `RAZORPAY_TEST_RECONCILE_ENABLED` in this staging project's
serving environment. The two independent matching secrets are server-only and
stored as sensitive values; no existing credential changed. The initial bulk
API attempt failed without creating variables. Subsequent deployments of this
reviewed branch use these settings. A configured daily schedule is not proof of
a successful scheduled run or genuine refund delivery.

## Remaining engineering/release gates

### Authorized migrations 13–14 checkpoint (2026-09-29)

Reviewed application commit: `8ed3325840fa3196bdc602bc70140afca498d3ce`.
The 48-file patch was checked for unrelated changes and configured credential
values; none were found. Before deploying the app, the linked project identity,
twelve applied versions and exact two-file dry run were reconfirmed. The normal
`supabase db push --linked --skip-vault` applied both files once, with no seeds or
roles. History now contains fourteen versions, the final dry run is empty and
`supabase db lint --linked --level warning` reports no errors.

Read-only checks confirmed mode `test`, seven new Live tables with RLS, zero
client table grants, service SELECT-only table privileges, fixed empty search
paths and no client settlement/recovery/replacement execution. Live ledgers are
empty. Project, membership, assignment, free-access and paid-period fingerprints
are unchanged. North retains one entitlement and one receipt; South remains
free, and the pending test site has zero entitlements and is uncovered. Full
Vitest (222/222), typecheck, ESLint and diff checks passed again before commit.
App/documentation commit `72239177a6e936b44a5e3bc6497de7e035e654df` then
reached Ready through the existing feature-branch Git integration. The exact
staging alias resolves to that project's deployment. Landing, login and pricing
returned 200; Projects redirected to login preserving its destination. Invalid
Test webhook signatures returned 400, unauthenticated reconciliation returned
401, and the disabled Live webhook/reconciliation endpoints returned 404.

The installed authenticated Vercel CLI supports `crons run`; dashboard sign-in
was unnecessary. On 2026-09-29 at 13:13:59 UTC, this exact command triggered the
existing job without reading or changing its secret:

```sh
vercel crons run /api/razorpay/test-reconcile --project prj_q0psy0SeEwkOAZeQ3ZTcN7P0HEMv --scope constat
```

The hosted request returned HTTP 200. Both existing subscription management rows
recorded `ok` with no active lease. North still has exactly one entitlement and
one receipt, with the identical paid-period fingerprint. All three free sites,
project/membership/assignment fingerprints and the pending site's locked state
are unchanged. The job remains enabled daily at `0 3 * * *`; no Live environment
variables or Live cron are configured. No unexpected 5xx responses appeared in
the inspected rollout requests. This proves a manually triggered authenticated
run, not that a later scheduled invocation has already occurred.

This final rollout record is documentation-only; verify its resulting Git SHA
reaches Ready at the same alias before handing off the session.

### Outstanding gates

1. Migrations 1–14 and reviewed app code are on the confirmed staging target;
   free sites and North evidence are preserved. Daily reconciliation is configured
   and an authenticated manual run succeeded. Ongoing scheduled execution,
   alerts and recovery capacity still need operational observation.
2. The owner configured the three refund events in the existing **Test Mode**
   webhook. Observe genuine delivery in the consolidated session; do not replace
   its secret, use Live Mode or mistake synthetic events for proof.
3. Verify supported provider cancellation/retry behavior, real signed refund
   delivery, recurrent payments (including UPI), and recovery after a missed
   delivery. Uncertain subscription-create/cancel POSTs require operator review;
   they cannot safely be retried blindly. Terminal replacement is implemented
   with real checkout verification still deferred. Existing paid records remain
   preserved. Migrations 13–14 and the matching app are on staging. Keep database
   mode Test and all Live switches off.
4. Identify/approve separate production projects and release branch. Validate
   the disabled separate Live adapter against approved production configuration
   before activation; never import Test entitlements.
   Regenerate database types from an applied schema; rehearse backup/restore,
   secret rotation, email delivery, monitoring, rate limits and recovery capacity.
5. Approve business/policy facts below. Only then plan a production cutover with
   a migration preflight, known rollback plan and explicit domain/Live approval.

## One consolidated final validation session — not started

Do not ask the user to complete the saved pending checkout until development
and staging setup gates are ready. Then:

1. Run the full local unit/SQL/browser/build/diff gate at the release SHA; record
   injected failures separately. Verify real company/project/Employee boundaries
   and hosted auth/account switching without using unrelated customer records.
2. Preserve North's existing subscription `sub_Thjtmq5blZIZgu` and South's free
   access. Never charge North again or reuse its payment for another site.
3. Manually sign in as the designated staging Super Admin, resume only the saved
   `Staging paid-site test 2026-09-29` checkout and let the user complete it.
   Correlate its exact company/site, quantity-one plan, captured ₹2,999, paid
   invoice and genuine signed delivery. Verify one finite entitlement and no
   premature access before independent verification; repeat reconciliation to
   prove no extra slot or extended period.
4. Continue the following single validation checklist only with explicit Test
   Mode authorization for the disposable paid fixture, never North or South:

   | Scenario | Required evidence |
   | --- | --- |
   | Add Site / retry / activation | Correct saved site, quantity one, ₹2,999 including GST; dismissal stays locked; retry uses the same subscription; captured payment plus paid invoice and signed evidence creates exactly one bounded period. |
   | Renewal / missed delivery | Provider-supported Test renewal and genuine webhook; exact new invoice interval only; reconciliation is idempotent and can recover independently verified evidence. Do not disable the shared webhook to manufacture a missed delivery. |
   | Failure / expiry | Failed or pending invoice grants no period; existing paid time remains valid only to its end; database access closes at expiry. Clock-controlled local SQL evidence remains distinct from observing real hosted expiry. |
   | Cancellation | Customer cycle-end request recorded once; no premature access loss; genuine terminal event does not extend access or erase records. |
   | Refund | Owner-authorized Test refund only; genuine `refund.created` / `refund.processed` / `refund.failed` handling and fresh provider amounts; confirmed partial/full refund suspends only the affected period, not free sites. |
   | Replacement | Active/future-paid subscription is rejected; after all actual prior periods end, explicit new authorization produces one successor, no reused payment and no overlapping entitlement. |
   | UPI | Inspect whether this merchant's Test checkout actually offers a recurring UPI mandate, then record authorization and supported renewal/failure evidence. A card result or mocked UPI event is not proof of UPI recurrence. Never switch to Live to fill a Test gap. |

Razorpay's [Test Subscriptions guide](https://razorpay.com/docs/payments/subscriptions/test/)
describes Dashboard renewal success/failure controls and a three-day validity
limit for Test card tokens. Inspect the actual Test controls before using them;
do not assume every payment method exposes the same simulation. No bank-level
UPI behavior is proven by Test Mode alone.

This is one coordinated test session, not a promise that one checkout can prove
every lifecycle transition immediately. A monthly paid period may prevent genuine
expiry/replacement verification in that sitting. Do not shorten the plan, change
database timestamps, refund North, or label simulated events as genuine evidence
to bypass this. Record unavailable/timing-bound checks as pending, and fix any
failure before production.

**Owner's first session action:** manually sign in to the staging Projects page
and, when the session begins, use **Test Razorpay checkout** only for the already
saved **Staging paid-site test 2026-09-29**. Confirm Test Mode, that exact site and
₹2,999/month including GST before completing it privately. Do not create another
site or pay North/South. If recurring UPI is unavailable, report that rather than
using Live Mode. Further refund/cancellation/renewal actions require the session's
explicit disposable-fixture confirmation; none were executed in this rollout.

## One owner checklist for final pre-launch review

Confirm legal operator name/address and applicable GST/invoicing details; public
support/privacy contact; refund eligibility, deadlines and processing policy;
record/photo/audit retention and deletion/export commitments; final terms and
dispute details. These are unresolved facts, not engineering defaults. Request
them together at pre-launch review, not through repeated development prompts.

## Official references

- [Razorpay refund events](https://razorpay.com/docs/webhooks/refunds/)
- [Cycle-end cancellation and unsupported states](https://razorpay.com/docs/api/payments/subscriptions/cancel-subscription/)
- [Payment retries and payment-method limitations](https://razorpay.com/docs/payments/subscriptions/payment-retries/)
- [Invoice fetch/pagination](https://razorpay.com/docs/api/payments/subscriptions/fetch-invoices/)
- [Vercel cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing)
- [Vercel cron authentication](https://vercel.com/docs/cron-jobs/manage-cron-jobs)
