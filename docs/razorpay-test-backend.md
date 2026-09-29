# Razorpay Test Mode backend — evidence only

The one-company reservation described below is the historical migration-10
boundary. Migration 11 replaces it with exactly one reservation
per site and service-only settlement; see [current per-site rules](razorpay-test-entitlements.md).

Deployment history: `ad579d5` was evidence-only. Commit `262f84f` and migration
11 reached the existing staging app/database on 2026-09-29. The explicitly
enabled [Test Mode entitlement flow](razorpay-test-entitlements.md) now settles
verified single-site evidence. The migration-10 description below is historical;
it must not be mistaken for the current per-site access boundary.

Local release development adds migration 12 for separately attributed API
recovery and customer management; its SQL is applied to staging, while the app
rollout and scheduler status are tracked in the release record. Current refund event
names are `refund.created`, `refund.processed`, and `refund.failed` (not
`payment.refunded`). See [release readiness](production-release.md) for the
remaining staging configuration and consolidated final validation session.

## Boundary and actual evidence

The earlier cookie-only checkout produced one active Test Mode subscription,
quantity 1, paid cycle count 1, with an INR 299900-paise captured payment and
paid invoice. A read-only staging check found no paid sites, paid slots,
billing account, or settlement events. This is a real provider Test Mode
capture, not live money, and does not prove renewals or UPI mandate changes.
Its exact selected sites were **not** durably recorded. Do not backfill,
adopt, settle, or grant access for it, even if a cookie, note or webhook exists.

The tenth migration, `20260928000100_razorpay_test_backend.sql`, was applied
to `constat-staging` on 2026-09-28. Backend commit `7cbc383` reached Ready on
the existing `constat-staging-app` Vercel project through its
`feature/phase5-daily-work` Git integration. The serving URL is
`https://constat-staging-app.vercel.app`; Vercel labels this separate staging
project's serving environment `production`. No customer production app was
touched. No provider object, payment or entitlement was created by this rollout.
`.env.local` and existing public Supabase settings were not changed.

## Durable checkout

- `razorpay_test_subscriptions`: one reservation per company; records the
  initiating approved Super Admin, immutable exact project UUID array,
  monthly INR 299900-paise plan, site quantity, expected monthly total, creation
  time, and finally the provider subscription ID and link time.
- `razorpay_test_subscription_sites`: relational snapshot with composite
  company/project foreign keys. Referenced company, profile and projects cannot
  be deleted while this history exists.
- Reservation locks the company row, like the existing site-choice RPC. Only
  its first caller receives `created: true`. Repeated requests, including a
  different browser, reuse the original reservation. Other users, changed site
  choices or plans cannot repurpose it. This step supports initial checkout
  only, not plan replacement or mid-cycle additions.
- Provider notes carry reservation, company, actor and a digest of the exact
  sorted site IDs. A successful create response is checked, then linked in the
  database **before** Checkout identifiers are returned to the browser.
- A timed-out provider POST, interrupted server or failed database bind leaves
  a blocked reservation. There is no automatic lease expiry, recreation, or
  second POST. An operator must inspect provider state before any future
  reconciliation tooling is authorized. Do not delete the reservation to retry.
- Cookies remain only a convenience for the immediate Checkout signature
  response. They cannot supply a missing durable binding. The earlier checkout
  explicitly fails verification/adoption. No pre-existing provider subscription
  is discovered or adopted from notes automatically.

## Webhook and charge verification

`POST /api/razorpay/test-webhook` is the only new sessionless path. It is
disabled by default and verifies the HMAC-SHA256 signature over the original
raw bytes using `RAZORPAY_TEST_WEBHOOK_SECRET`. That secret must be separate
from the API secret. Body size is limited to 1 MiB. Forged requests are rejected
before database or provider access. API credentials must have a Test Mode key
ID. Live keys are rejected.

`razorpay_test_webhook_events` stores the unique `x-razorpay-event-id`, SHA-256
body digest, kind, provider subscription ID, event/receipt times and processing
result. It does **not** retain raw payloads, card data, contacts, signatures,
tokens or secrets. Reusing an event ID with different content fails. Raw
webhook bodies and provider exception bodies must never be logged.

For `subscription.charged`, the backend independently GETs the subscription,
plan, payment and invoice using Test Mode credentials. It verifies the stored
company/actor/site-digest notes, subscription ID, plan, quantity, monthly INR
unit amount, exact captured amount, zero refund, invoice/payment/subscription
cross-references, paid invoice, zero amount due, one matching plan line, and
invoice billing period. A nominal authorization cannot become a monthly charge.

Only then does a single RPC atomically insert `razorpay_test_charges` and finish
the event. Payment IDs and invoice IDs are unique; a period cannot have two
different receipts. Different event IDs for the same payment cannot double
count. Older valid billing periods remain separate evidence; no last-arrival
subscription status can overwrite a newer period. Authenticated/activated,
pending/halted, cancelled/completed and paused/resumed events are observations,
not paid entitlements. Unsupported event types are recorded as ignored.

Outcomes:

- `verified`, `observed`, `ignored`, `rejected`: return HTTP 200; duplicates are
  acknowledged without reprocessing. Rejected facts require operator review.
- `received`: provider/DB transport failure or capture/invoice not yet visible
  returns HTTP 503 so delivery can retry. No charge is recorded prematurely.
- `unlinked`: no durable provider binding; retain only the event and return 503
  for a possible race with the link commit. The old checkout remains unlinked;
  retries never reconstruct its selection. Retries are provider-bounded; inspect
  stranded events and reservations manually. No background replay worker exists.

This ledger is **not** `company_billing_verified_events`. No route or RPC in
this step calls `apply_trusted_company_billing_event`, changes paid allocations,
sets a paid period, or enables enforcement. Cancellation, expiry, refunds and
renewals do not alter access in this step. Existing legacy-access semantics
remain intact. An explicit later reviewed settlement/cutover is still needed.

## Database security

All four tables have RLS and no anon/authenticated table grants or policies.
The backend service role has SELECT only; mutations use four narrowly scoped,
fixed-empty-search-path SECURITY DEFINER RPCs. Ordinary clients cannot execute
them. Reservation independently checks the approved Super Admin and active
company; the actor comes from server-verified Auth, never a posted user ID.
The three remaining RPCs accept only service-role callers. Unique constraints,
row locks, foreign keys and transaction rollback protect history and dedupe.
The existing operational table grants and RLS are unchanged.

`SUPABASE_SERVICE_ROLE_KEY` is a **server-only** credential for the same Supabase
target. It is used in a separate client with session persistence and refresh
disabled, never the browser client or cookie client. The service key is powerful
and must remain private; this code exposes no arbitrary database/settlement RPC
endpoint. Types were written from the migration and need regeneration from an
applied schema before a production release.

## Staging checkout and webhook evidence (2026-09-29)

The staging server now has its matching `SUPABASE_SERVICE_ROLE_KEY`, Test Mode
API credentials, and an independently generated `RAZORPAY_TEST_WEBHOOK_SECRET`.
They are server-only Vercel variables, not browser variables or Git content.
`RAZORPAY_TEST_WEBHOOK_ENABLED`, `RAZORPAY_TEST_CHECKOUT_ENABLED` and
`NEXT_PUBLIC_RAZORPAY_TEST_CHECKOUT_ENABLED` were enabled on the separately
authorized staging deployment. The account owner configured its webhook.
At that initial evidence-only stage paid-site activation was absent. The later
migration-11 rollout is recorded in the per-site document. Local checkout requires its own matching
backend credential; never copy staging credentials into a different environment.

The existing webhook in the **Test Mode** dashboard points to
`https://constat-staging-app.vercel.app/api/razorpay/test-webhook`, subscribed to
`subscription.charged`, `subscription.authenticated`, `subscription.activated`,
`subscription.pending`, `subscription.halted`, `subscription.cancelled` and
`subscription.completed`, with the separate secret matching the staging server.
Never paste the secret into chat or Git. Read-only checks after the user's new
North-only staging checkout confirmed: active subscription, quantity/paid count
1, correct ₹2,999 monthly plan, captured unrefunded payment, paid invoice with
zero due, and matching immutable company/site notes. Three webhook POSTs returned
HTTP 200; authenticated/activated receipts were observed and charged was verified
with one persisted charge. Paid sites, authorized slots and settlement events
were all zero; North/South legacy access was unchanged. This new durable checkout
is distinct from the earlier unlinked localhost payment. No further payment is
needed to review settlement. Refund delivery and recurring renewals are untested.

See Razorpay's [raw-body validation, duplicate and ordering rules](https://razorpay.com/docs/webhooks/validate-test/)
and [subscription events](https://razorpay.com/docs/webhooks/subscriptions/).

## Verification

- Focused route/helper tests use mocked provider GET/POST responses; never keys
  from `.env.local`. They cover raw-body forgery, duplicate requests, lost-cookie
  reuse, uncertain creation, missing durable links, company/site/amount mismatch,
  authorization vs capture, retries, duplicate and reversed event delivery.
- `supabase/tests/razorpay_test_backend.test.sql` exercises actual PostgreSQL
  reservations, immutable linkage, permissions, transaction rollback, receipt
  dedupe and ordering. It confirms the paid-state tables remain untouched.
- All ten SQL/RLS suites ran against the existing disposable local Docker
  PostgreSQL Unix socket with this migration inside each rollback-only
  transaction: **435 assertions passed**, including **54 new backend assertions**.
  No reset or persistent local migration/data change was needed.
- Full Vitest: **134/134 tests passed across 20 files**. Typecheck, ESLint,
  `npm run build -- --webpack`, and `git diff --check` passed. A known-value
  secret scan found no environment credentials in the changed source files.
- Staging rollout: all ten migrations recorded; a linked dry run has no pending
  migrations, seeds or roles. All four new tables have RLS, no browser grants,
  service-role SELECT only, and the four mutation RPCs deny browser execution
  and use fixed empty search paths. The hosted endpoint rejected an invalid
  signature with HTTP 400 `invalid_signature` and no auth redirect; GET returned
  405. Aggregate checks showed zero reservations, webhook events, charge evidence,
  paid sites and settlement events. Billing, project and membership fingerprints
  matched the pre-rollout state.
- Genuine signed delivery was subsequently verified on 2026-09-29 as described
  above. Restart recovery across a provider POST and simultaneous database
  sessions remain deployment/reconciliation checks;
  the route concurrency test and database lock/idempotency tests are local.
- A captured first payment in the earlier probe does not verify renewal failure,
  cancellation, webhook delivery, higher UPI mandates or the shared-renewal-date
  mid-cycle ₹2,999 addition rule. Those remain separate gates before settlement.
