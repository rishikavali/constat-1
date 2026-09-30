# Separate Live adapter and ended-subscription replacement

Development began at staging checkpoint `2605cae`. The owner subsequently
authorized a staging-only rollout. Migrations 13–14 applied once to
`constat-staging` on 2026-09-29; all fourteen versions are recorded and the final
dry run is empty. This does not authorize Live Mode, a `constat.in` change, or a
new payment. `.env.local` is untouched. App deployment and reconciliation
verification are tracked separately in `production-release.md`.

## Ended subscriptions

Migration 13: `20260930000200_subscription_replacement.sql`.

Projects → the paid site's Manage subscription → Replace ended subscription →
review ₹2,999/month including GST → checkout. A new customer authorization is
required. This never cancels/replaces an active, pending, paused or halted mandate
and never offers another purchase for North or another grandfathered free site.

The server independently fetches the bound subscription and monthly plan, all
invoice pages (at most 200 invoices), and each paid invoice's captured payment.
Only `cancelled`, `completed`, or unused `expired` subscriptions qualify; their
provider end timestamp and all invoice periods must have passed. The paid invoice
count must match `paid_count`. Unresolved invoices, missing dates, a future paid
period, ambiguous pagination or a verification older than two minutes block the
operation for review, not an assumed new charge. An expired unused authorization
uses `expire_by`; other terminal states require `ended_at`.

The service-only replacement RPC locks the company, rechecks admin/site/facts and
all stored paid periods, then supersedes the old link and reserves one successor
atomically. A unique current-site index and unique predecessor ensure one
successor. Concurrent/repeated calls return that same reservation. The provider
POST occurs only for its creator; an uncertain POST or binding remains reserved
for operator reconciliation, never automatic retry that could duplicate charges.

Old links, evidence, invoices, audits and entitlements are retained. Late evidence
may reconcile past intervals, but a superseded subscription cannot fund an interval
ending after its replacement timestamp. Distinct payments cannot overlap for the
same site across generations. Creating a replacement grants nothing; its own
captured payment, paid invoice, exact notes and finite period must pass settlement.
The new subscription has its own renewal date. Existing records/free access stay
unchanged. No product-wide paywall is enabled.

## Mode separation

Migration 14: `20260930000300_live_billing_boundary.sql`.

Seven separate `razorpay_live_*` tables hold subscriptions, site bindings, webhook
events, captured charges, entitlement periods, recovery provenance and management.
All have RLS, no anonymous/authenticated table grants and service SELECT only.
Writes use narrow fixed-empty-search-path service-only RPCs. Authenticated users
can read their scoped status and admins can create pending sites, not settle them.
Shared reporting receipts use `live:` payment IDs / `live_charge:` event IDs so
Test receipts cannot collide with Live receipts. The Test ledgers remain intact.

Private `billing_deployment_mode` defaults to **test**. Browser and service roles
cannot read/write its table or execute its private helpers. `billing_runtime_mode`
reveals only the mode. Insert/update triggers reject the wrong ledger's writers.
Operational/Storage RLS reads only the mode's entitlement ledger; it never accepts
Test periods as Live payment. Free-site access and membership rules remain intact.
An owner-only future setup must choose Live on an empty separate production
database; the guard rejects a mode change once either subscription ledger has
history. It is not a defense against an unrestricted database owner.

Live credentials, checkout cookie purpose/path, note prefixes, API routes,
webhook secret and scheduler authentication are separate from Test. Each request
validates an explicit `RAZORPAY_LIVE_ENABLED` opt-in, production deployment label,
named HTTPS Supabase target and `rzp_live_` key. The known staging reference and
enabled Test mutation flags are rejected. All Live flags default off. The browser
flag merely shows UI; it grants no authority, and enabling both UI modes hides
checkout. The normal Add Site RPC uses the database's mode and fails on a failed
mode read instead of falling back.

| Interface | Future Live endpoint | Authority |
| --- | --- | --- |
| Create/retry/replace checkout | `/api/razorpay/live-subscription` | Same-origin company Super Admin plus durable reservation |
| Browser signature confirmation | `/api/razorpay/live-subscription/verify` | Scoped signed cookie; cannot settle |
| Reconcile existing evidence | `/api/razorpay/live-entitlement` | Company Super Admin; fresh verified facts |
| Status/recover/cancel | `/api/razorpay/live-site-management` | Company Super Admin; exact site binding |
| Raw-body signed notifications | `/api/razorpay/live-webhook` | Independent Live HMAC secret |
| Bounded recovery worker | `/api/razorpay/live-reconcile` | Independent scheduler bearer; no Live cron configured |

The Live adapter uses the same tested pure evidence validators, cancellation and
recovery logic, but its own provider credentials, backend store and RPCs. Each
verified renewal contributes only its exact 27–32-day invoice interval. Pending,
halted, failure and cancellation do not extend access; cancellation retains paid
time. Confirmed partial/full refunds monotonically suspend that payment's period
pending review. A later independent unrefunded renewal can cover its own interval.
Database time enforces expiry even if a cron/webhook is missed.

## Configuration and release boundaries

`production-environment.example` lists the exact empty server-only names and off
switches. Only public Supabase configuration and the public checkout visibility
flag belong in browser configuration. The publishable Razorpay key ID is returned
only with an authorized checkout; API/webhook/scheduler/backend secrets are never
returned. A future production release needs an approved separate target, its
own monthly INR 299900-paise Live plan, credentials, independent webhook secret,
recovery scheduling/alerts and explicit approval. None were configured here.

Owner reports that the existing Test webhook now selects `refund.created`,
`refund.processed`, `refund.failed` in addition to its subscription events. This
is configuration evidence, **not** proof of genuine refund delivery. No new
checkout or provider write ran during development. Keep those checks for the
consolidated session in `production-release.md`.

## Evidence and limitations

Unit tests cover ended/future/unresolved invoice history, exact replacement
binding, replay, uncertain creation, mode/key/target/cookie separation, forged
Live signatures and default-off ingress. Fetch is mocked: no Live provider call.
Local SQL tests exercise actual service grants, RLS, atomic recovery rollback,
bounded renewals, cancellation, monotonic refund suspension, replacement
idempotency and cross-generation overlap guards. For the Live fixture only, the
database owner temporarily bypasses the mode-change guard inside a rollback-only
test transaction (existing local Test fixtures are preserved); actual billing
guards and RLS remain enabled. This is not a production activation procedure.
Browser coverage uses localhost, simulated checkout and real local database
access checks; it is not evidence of bank/UPI processing.

Uncertain provider creation/cancellation still requires operator investigation.
Replacement refuses incomplete or over-200-invoice histories rather than guessing.
Recurring UPI behavior, genuine webhook/refund delivery, provider timing and a
terminal replacement checkout remain consolidated-session checks. Multi-connection
database contention/load, generated type regeneration, queue capacity/alerts,
backup/restore rehearsal and approved business notices remain production gates.
Handwritten database types must be regenerated from the approved applied schema.

Official field reference: [Razorpay subscription entity and operations](https://github.com/razorpay/razorpay-node/blob/master/documents/subscription.md).

## Focused local paid-through verification — 2026-09-30

No application or migration change was needed for the reviewed expiry,
cycle-end cancellation and same-site successor rules. The following new tests
passed without rerunning the previously passing broad suites:

- `node scripts/test-billing-sql.mjs supabase/tests/site_paid_period_boundaries.test.sql`
  — **173 assertions passed**, all rolled back; local migration inventory unchanged.
- `npm test -- tests/razorpay-period-boundaries.test.ts`
  — **6 tests passed**, provider GET responses simulated.

The SQL test uses the existing disposable `supabase_db_constat-1` container. It
instruments clock reads in the installed Test settlement/replacement/access
functions only within one rollback-only transaction, preserving their other
logic and actual RLS. It restores and checks the original function definitions
before rollback. No clock override is added to runtime code or hosted schemas.

At one microsecond before, exactly at, and one microsecond after the paid end,
the actual access RPC, authenticated operational SELECT/INSERT and effective
slot count are checked for Super Admin and assigned Employee. Coverage is a
half-open interval: `period_start <= now() < period_end`. Without a verified
renewal, operations are denied exactly at the end, without waiting for cron or
a cancellation webhook. An independently verified contiguous renewal covers
its own interval; duplicate settlement adds no time or slots. Accepted cycle-end
cancellation preserves the current paid interval but grants no next interval.
Expiry preserves records and grandfathered free-site access.

The test also reserves exactly one same-site successor at the verified terminal
boundary, proves reservation alone grants no access, then settles only that
successor's own captured-payment/paid-invoice evidence. Replay grants no extra
entitlement, and a late predecessor renewal cannot fund a competing interval.
The renewed and successor periods both expire at their own exact end. Unit tests
check the server's terminal/invoice validation at millisecond boundaries,
including a later paid renewal when provider subscription dates lag behind it.

These are **local controlled-clock results**, not observations of real hosted
time passing or a new replacement checkout. Genuine staging cycle-end
cancellation, elapsed expiry and replacement remain separately gated on owner
approval, the actual paid-through time and terminal provider evidence. No hosted
cancellation, date change, payment or subscription creation was performed for
this focused check. The UI may refresh its displayed status on its existing
60-second/focus/visibility checks; database authorization uses database time on
each new request rather than trusting that displayed status.
