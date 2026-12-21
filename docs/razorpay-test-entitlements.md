# Independent site subscriptions — Test Mode

## Approved rule (2026-09-29)

The user explicitly replaced shared company billing with **one ₹2,999/month
subscription per paid site**, including GST. Every subscription has quantity 1,
one immutable company/site binding and its own invoice/renewal dates. No trial.
Existing free sites keep free access permanently; paying for North does not
convert North or South into paid-only sites. New Add Site projects require a
verified entitlement before operational access.

Migration: `20260929000100_razorpay_test_entitlements.sql` (11).
Historical migrations 1–10 are unedited. See the rollout record below for what
actually reached staging and what remains unverified.

The release-development patch adds migration 12,
`20260930000100_site_billing_recovery.sql`. Its SQL is **applied to staging**;
the application/scheduler rollout is tracked separately. No new hosted payment, cancellation, refund or entitlement
was made during this work. See [release readiness](production-release.md).

## Add Site and retry

Super Admin → Projects → Add Site → enter details → Save site and continue →
the site's Test Razorpay checkout. Creation is an idempotent UUID-bound RPC.
A failed response can be retried with the same request ID. No operational
record or site permission is created by checkout success.

The pending site is visible as metadata, but PostgreSQL denies operational
reads/writes and private media until covered. New authenticated INSERTs must
set `requires_payment=true`; a client cannot create a new free site or later
downgrade a paid site's immutable payment mode. Existing rows were grandfathered
with false. Privileged maintenance/test fixtures are not a browser bypass.

A database company lock and unique single-site reservation prevent competing
subscriptions. Dismissing or failing Checkout leaves the site pending; retry
reuses the exact subscription while it is still in `created` state. A provider
POST timeout or uncertain binding **never** triggers another POST. Such a
reservation needs operator reconciliation, not automatic deletion/recreation.
Already authenticated/active/pending/expired/cancelled subscriptions are not
replaced or charged again by Add Site. Manage subscription offers the verified
provider-hosted payment-resolution link for pending/halted subscriptions, when
available. No new mandate or subscription is silently created. Terminal
subscription replacement is implemented in migration 13, with
fresh terminal/invoice verification, an explicit new authorization, atomic one-
successor reservation and cross-generation period protection. Its SQL is on
staging; app rollout is tracked separately, and a real replacement payment
has not been tested. See
[the replacement rules and disabled Live boundary](live-billing-and-replacement.md).
Cookies are per subscription so parallel checkouts cannot overwrite each other.

The earlier cookie-only localhost charge is never adopted. North's existing
durable subscription `sub_Thjtmq5blZIZgu` is permanently North-only and must be
reconciled, never purchased again. Add Site rejects new checkout for free sites.

## Trust and transaction boundary

Signed webhook verification uses raw bytes and the independent webhook secret.
Fresh Test Mode GETs independently validate subscription/plan/company/actor/site
digest, quantity 1, INR 299900, captured payment, paid invoice, zero due, matching
payment/invoice/subscription IDs, and the invoice's exact bounded dates.
Authorization alone, subscription status, or a browser success response grants
nothing. Facts are whitelisted; no raw payload/card/contact/credential is saved.

`settle_razorpay_test_charge` is service-role-only with fixed empty search_path.
It requires durable charge evidence and either a verified signed
subscription.charged receipt or, with migration 12, a separately identified
fresh API-recovery receipt. Recovery never manufactures a signed event.
One transaction writes the finite entitlement, unique payment settlement
receipt and exactly that site's paid selection. A failure rolls everything back.
The database lock serializes competing settlement calls. Duplicate/reordered
events do not multiply slots or add duration relative to arrival time.

The new ledger has RLS, no anon/authenticated grants and service-role SELECT
only; mutations are through the narrow RPC. The earlier aggregate settlement
RPC is no longer executable by service_role. Company-wide access enforcement is
not invoked or updated. Company billing account counters/periods are historical
draft fields, not the source of truth for the independent subscriptions.

## Real access gate and lifecycle

`private.billing_project_covered` is the gate used by operational and Storage
RLS. For new paid sites it requires an exact unrefunded invoice interval covering
the database clock. Free sites remain covered. Membership/project isolation
still applies separately. `project_test_entitlement_status` returns only the
caller's accessible project's bounded status and one effective slot or zero.

| Evidence/state | Result |
| --- | --- |
| First verified captured, unrefunded payment and paid invoice | Only its bound site's interval becomes effective. |
| Later verified renewal | A separate exact interval; no increase in site count. |
| Duplicate or out-of-order delivery | Same payment receipt/period; no extra time or site. |
| Failed payment, pending, halted, paused | No new interval. Previously paid time is retained. |
| Cancellation or completion | Paid interval remains valid through its end. |
| Expiry | Database clock denies new paid-site operational access; records retained. |
| Confirmed partial/full refund | That payment's interval suspended pending review; stale unrefunded reads cannot restore it. |
| Future invoice or gap | No early access or bridging of unpaid gaps. |
| Overlapping distinct invoices or unsupported period | Reconciliation required; no guessed dates. |

Only exact invoice UTC billing_start/end with a supported 27–32-day monthly
duration are accepted. No indefinite fallback. A refund cannot invalidate an
independent later unrefunded renewal. There is no refund-review override or
refund-issuance action. Existing free access survives all these lifecycle states.

Manage subscription exposes an explicit, confirmed end-of-period cancellation
request for an active subscription. The server verifies company/actor/site
binding, serializes a single request, and sends only `cancel_at_cycle_end:true`.
A timeout/uncertain response remains visible for review; it never triggers an
automatic second POST or falls back to immediate cancellation. Unsupported
states require support. Cancellation does not alter invoice periods or records.
Never cancel North for this rollout.

## Server flags and evidence reconciliation

`RAZORPAY_TEST_ENTITLEMENTS_ENABLED` and
`RAZORPAY_TEST_SITE_BILLING_ENABLED` must both be explicitly enabled on the
separate staging project. The reviewed monthly plan and rzp_test credentials
remain server-side. With per-site mode disabled, the optional single-subscription
allowlist remains available for limited reconciliation. Live keys are rejected.

`POST /api/razorpay/test-entitlement` requires same-origin and a server-verified
company Super Admin, plus `organizationId` and exactly one of `paymentId` or
`projectId`. The Projects page's **Check payment evidence** uses the latter;
the server resolves only that company's exact site's durable charge. It
re-fetches evidence and calls the atomic RPC.
It neither creates a payment nor relies on browser-reported success. Repeating
it is safe. Webhook retries recover after evidence commit but settlement failure.
Renewals settle automatically on verified subscription.charged deliveries.
Refund delivery uses `refund.created`, `refund.processed`, and `refund.failed`,
as specified by Razorpay's [current refund events](https://razorpay.com/docs/webhooks/refunds/).
The previous `payment.refunded` instruction was incorrect and is superseded.
The seven original subscription events remain required. Each refund is fetched
independently and bound to its exact payment; only confirmed refunded amounts
suspend access. A processed refund whose payment snapshot still lags returns a
retryable error. Failed/pending refunds cannot restore a previously suspended
period. Genuine refund delivery is not yet verified.

## Missed-webhook recovery and management (migration 12)

`POST /api/razorpay/test-site-management` requires a server-verified company
Super Admin and same-origin request. It accepts only company, project and one
of status/recover/cancel. It resolves the durable subscription internally.
Recovery issues only provider GETs: subscription, plan, subscription invoices,
individual paid invoice and captured payment. It independently repeats the full
binding, amount, date and refund verification. A failed/unpaid invoice grants
nothing. No caller can supply a subscription, amount or payment fact.

`recover_razorpay_test_charge` inserts evidence, separate recovery provenance and
the settlement in one transaction. A mismatch rolls back all three. Company
locks, unique receipts and monotonic refunds make retries/order safe. Existing
free sites remain free. The old unlinked localhost checkout cannot be recovered.

The service-only management table stores cancellation actor/state and bounded
invoice-scan progress. Each check handles at most ten invoices, including old
payments to detect missed refunds. A three-minute UUID lease fences the cursor;
partial failure repeats the page safely. Expired leases permit crash recovery.

Both new tables have RLS and no browser privileges. Service role has SELECT
only, with mutations through fixed-empty-search-path RPCs. Audit snapshots
record material management changes and recovery insertions; cancellation actor
is in the record, while service-driven audit actor IDs may be null. No raw
provider payload, contact, instrument, signature or secret is stored.

### Cloudflare staging reconciliation

The [staging Worker](cloudflare-staging.md) includes a scheduled handler.
Its trigger is disabled pending verification of the Test Mode settings.
The separate Supabase lifecycle job only expires paused sites. Check the old
host, GitHub Actions, Supabase Cron and existing Worker schedules for another
caller before enabling a single trigger.

1. After verifying the settings below, set `triggers.crons` in
   `wrangler.jsonc` to `["0 3 * * *"]` (daily at 03:00 UTC). The handler sends
   `GET /api/razorpay/test-reconcile` through `WORKER_SELF_REFERENCE`. Its
   internal hostname is only a request identifier for the service binding.
2. Send `Authorization: Bearer <RAZORPAY_TEST_RECONCILE_SECRET>` with the same
   dedicated server-side secret (at least 32 characters) on both ends. The
   handler does not read `CRON_SECRET`. Never use a webhook or API key here.
3. Set `RAZORPAY_TEST_RECONCILE_ENABLED`, `RAZORPAY_TEST_ENTITLEMENTS_ENABLED`
   and `RAZORPAY_TEST_SITE_BILLING_ENABLED` to `true` on the staging server.
   Verify the Test Mode keys, site plan and staging Supabase backend credentials.
4. Confirm a scheduled HTTP 200 with `failed: 0` and monitor subsequent runs.
   Each invocation checks up to three due links. An authenticated manual
   request alone does not verify scheduling.

Production needs an adequately frequent scheduler, capacity/latency monitoring,
alerts for persistent errors and uncertain cancellations/reservations.

## Validation and limitations

The focused local SQL suite tests actual RLS, pending-site creation, forged free
site attempts, company/role boundaries, retry reservation, exact payment/site
binding, transaction rollback, duplicate/reordered periods, cancellation,
expiry, refunds and preserved records/free access. Browser tests use an isolated
localhost server and disposable local Supabase; simulated provider responses
and synthetic SQL evidence are never called real payments.

Historical company-draft SQL tests describe the superseded shared-renewal
product and are not proof of this new flow. The company-draft browser test is
updated to two independent pending sites and fail-closed retry; the focused
per-site suite covers settlement and access. Genuine recurring UPI renewals,
provider failure recovery, cancellation/refund delivery and multi-connection
concurrency still need provider/integration verification. The recovery worker
is implemented; daily staging scheduling is approved and configured, but no
successful scheduled run is claimed. Provider POST uncertainty still needs
operator reconciliation; the implemented terminal-replacement workflow still
needs its genuine Test Mode checkout in the final session. No refund-miss alerting
has been configured.
No customer production/live billing readiness is claimed.

## Staging rollout record

2026-09-29: exact Vercel project `constat-staging-app`, its existing Git branch
and alias, and linked `constat-staging` were checked. Ten prior migrations were
present; the dry run listed only migration 11, no seeds/roles. No aggregate
enforced account or multi-site checkout existed. Migration 11 applied once;
the final dry run was empty. Ledger RLS and service-only settlement privileges
were verified. No entitlement was created by the migration itself.

Commit `262f84f` reached Ready through the existing staging Git integration.
Only the two new server flags were added; credentials/public settings and
`.env.local` were untouched. The Super Admin's **Check payment evidence**
freshly reconciled North's already captured charge. Repeating it left exactly
one entitlement/settlement receipt and one existing provider subscription.
Its supported period ends `2026-10-28T18:30:00Z` (29 October 00:00 IST).
North and South retain free access, both dashboards loaded, and no company-wide
paywall was armed. No new provider charge was made by this verification.

One new `Staging paid-site test 2026-09-29` site was saved through Add Site.
The app shows pending/locked and denies its operations dashboard. The user
will complete that site's checkout only in the consolidated final session,
after the remaining release gates. Its real captured payment,
signed webhook, paid invoice and independent access period are **not yet
verified**. Do not describe the new-site hosted flow as end-to-end PASS yet.

Local checks: 93/93 focused transactional SQL/RLS assertions, 169/169 Vitest
tests (22 files), 2/2 focused Chromium tests, typecheck, ESLint, schema lint,
Webpack production build and diff whitespace check passed. One Next development
server message said “destination stream closed early” during pricing navigation;
the settlement browser test recorded no page/console errors or HTTP 5xx.
The other browser test intentionally injected one 503 for fail-closed retry.
The entire historical operational browser/SQL suites were not rerun; their
new-project fixtures predate paid-only creation and require deliberate fixture
adaptation before a full regression gate. No real renewal or refund was issued.
