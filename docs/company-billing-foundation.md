# Company billing foundation (paid-site activation disabled)

**Superseded pricing architecture:** on 2026-09-29 the user chose independent
₹2,999/month single-site subscriptions and separate renewal dates. The shared
company rules below are historical, not current requirements. See
[the per-site implementation](razorpay-test-entitlements.md). Existing free
sites remain free; new sites require verified individual payments.

**Current boundary (2026-09-29):** the historical rollout notes below precede
the verified hosted Test Mode checkout. Hosted checkout is now enabled on the
separate staging app and genuine signed charge evidence is verified, but
settlement is still disabled there. The new eleventh migration is local-only.
It deliberately does **not** invoke the company-wide cutover described below:
all existing free access is preserved. See
[Test Mode entitlement rules and exact rollout steps](razorpay-test-entitlements.md)
for the reviewed local design, refund suspension and finite invoice periods.

This is a provider-independent foundation, **not a checkout or live verified
payment system**.
Migration `20260926000300_company_billing_draft.sql` was applied to
`constat-staging` after local validation. Its billing tables were verified
empty, and the designated company Super Admin retained access to both test
projects. The draft application was later deployed to the separate staging
app, but checkout and paid-site activation remain disabled there. The local
Test Mode probe later captured one first payment; no live operation occurred.

An initial Razorpay Test Mode checkout probe has since been added in code,
behind two default-off flags, enabled only in the operator's ignored local
environment for this probe. Its code is now deployed to the separate staging
app with both hosted checkout flags explicitly disabled. Read-only provider checks
confirmed one active subscription, quantity 1, paid cycle count 1 and a captured
₹2,999 first payment with a paid invoice. No paid sites or settlement events
were created. Its exact site choice was not durable and will not be backfilled.
The deployed evidence-only backend is documented in
[Razorpay Test Mode backend](razorpay-test-backend.md); it adds immutable links
and signed webhook evidence but does **not** call settlement or activate sites.

The additive ninth migration,
`20260926000400_company_billing_settlement_foundation.sql`, is applied to
`constat-staging`. It adds a privileged event receipt and transaction boundary,
but no browser/server route invokes it. Hosted checkout and paid-site
activation remain disabled.

## Approved product rule

- One company-level monthly subscription and one shared renewal date.
- Every paid active site costs ₹2,999/month, including GST. No trial or site
  cap.
- A Super Admin explicitly chooses the sites to occupy paid slots. Existing
  projects must never be silently deactivated.
- Adding a site mid-cycle would require a clearly disclosed, immediate full
  ₹2,999 payment (no proration). The site activates only after verified payment
  success. The new recurring company total starts on the **existing** renewal
  date, not a separate site billing date. The confirmation must show both the
  immediate charge and next renewal date before the customer pays.
- Cancellation preserves access through the paid-through date. A future
  120-month provider subscription would require a separately reviewed renewal
  flow before its final cycle; this draft does not create one.

The pure pricing calculation and draft UI reflect those amounts. A Super Admin
can request or withdraw an **unpaid** site choice on Projects. The UI clearly
states that the choice takes no payment, activates/deactivates no site, and
does not change existing operational access. It cannot mark a selection paid.
An active subscription and renewal date are not fabricated when absent.

## Local database boundary

`company_billing_accounts` reserves one row per organization for a future
company period. `company_billing_site_selections` binds each requested site to
its existing project and organization. Both have RLS and audit triggers. Only
approved company Super Admins can select their company's rows; the browser has
no direct table mutation grant. The fixed-search-path
`set_company_billing_site_request` RPC checks that the caller is that company's
Super Admin and may change only an unpaid request. Anonymous users cannot
read the tables or execute the RPC. No browser client or browser-executable RPC
can set a paid-through date, paid status, or paid site. Paid selections retain an irreversible
`ever_paid` history marker. The authorized slot count must match the paid
selection count at transaction commit; account and selection changes serialize
on the organization row. A paid-history row and an account cannot be deleted.

The account starts with `enforcement_started_at = NULL`. In that legacy state,
**every existing project keeps its prior access**, even when a draft account or
requested choices exist. The trusted settlement RPC can set an active
paid period, authorized count, matching explicitly chosen paid sites, and the
irreversible enforcement start in one transaction after an externally verified
payment; no application caller or real provider verifier exists yet. The
browser has no grants to do this. Once started, project operational RLS and
private media reads require both a paid selection and a current paid period.
Project metadata remains visible to already authorized members so the Super
Admin can choose sites deliberately; it is not an operational entitlement.
The read-only project-status RPC lets the app show loading, uncovered,
expired, or failed access rather than interpreting denied rows as zero. Billing
choices and related audit history remain separate from operational rows.

Cancellation leaves access through `paid_through`; access expires by database
time without relying on a scheduled job. A `past_due` state denies access.
No existing project is silently deactivated on cutover: the matching-slot
constraint forces explicit paid-site allocation first. These are database
integrity rules, **not evidence of a charge**. The service-role-only function
must be connected only to verified, idempotent provider events and reviewed
before any payment-flow rollout.

Migration 8 deliberately stored **no** provider IDs or payment claims. The
deployed ninth migration adds a receipt with a unique external event ID and
unique captured-payment ID, but no raw provider payload, credential, webhook
secret, or tax breakdown. An event is only an input asserted by a future
trusted server-side verifier, not proof that Razorpay was actually contacted.
Existing browser-local history is preserved, not imported.

## Local trusted settlement boundary

`apply_trusted_company_billing_event` is granted only to `service_role` and is
not called by the app. `anon` and `authenticated` cannot execute it or mutate
the receipt table. Direct `service_role` Data API writes to the billing account,
site selections, and receipts are revoked; the guarded function updates them
atomically under an organization lock. The existing Super Admin draft-choice
RPC remains usable but cannot grant paid access. A failed settlement rolls
back both entitlement changes and its receipt.

The first simulated paid event requires explicitly requested sites, exactly
₹2,999 captured per selected site, an equal authorized next monthly amount,
and a valid monthly paid period before irreversible enforcement starts. A
mid-cycle addition requires the full immediate ₹2,999 per added site and the
verified higher recurring amount; it activates only those requested sites and
does not move the existing company renewal date. A renewal must match the
current shared period and full site count. Duplicate event IDs return their
recorded outcome without repeating changes; a reused payment ID cannot be
credited again. A later paid renewal received first remains inert until its
predecessor settles. A cancellation for a later cycle is deferred until that
cycle becomes current. Stale failures cannot undo newer paid cycles. Events that
cannot safely reconcile are retained without granting access. The database
clock closes access at paid-through expiry; a failed expired renewal is marked
past due, while cancellation retains access through the already paid period.
Projects and historical operational rows are never deleted or silently
deactivated by these transitions.

Local pgTAP exercises the real project RLS gate and transaction boundaries
using simulated verified-provider facts under the test `service_role`. It does
**not** establish a real payment, mandate, webhook signature, provider-company
subscription binding, or settlement reconciliation. A production adapter must
authenticate provider events, verify captured funds, currency, subscription
identity, company intent, authorized higher mandate (including UPI), cycle
dates, and event uniqueness before calling the RPC. No such adapter is wired.

## Provider authorization blocker

Razorpay's [Update a Subscription API](https://razorpay.com/docs/api/payments/subscriptions/update-subscription/)
supports a plan/quantity change scheduled now or at cycle end, but its
documented failure response says a subscription cannot be updated when its
payment mode is UPI. A separate one-time site-addition charge does **not**
authorize a higher future UPI mandate. Therefore the requested exact behavior
cannot safely be implemented by assuming an existing UPI subscription can be
increased. No UPI mandate or webhook flow has been tested with provider test
credentials in this task.

On 2026-09-26, the ignored local Test Mode Key ID and Secret were present and
the Key ID had the test-mode prefix. Read-only Razorpay API probes with that
pair returned HTTP 200 for the general payments endpoint, but HTTP 401
`Unauthorized` for both the plans and subscriptions endpoints. No plan,
subscription, mandate, payment, order, or customer was created. These results
show that the key pair works for the general API but do **not** establish why
subscription endpoints are unavailable; account enablement or API permission
must be checked with Razorpay. The UPI amount-increase and renewal-anchor
questions therefore remain empirically untested.
The later authorized read-only retry still returned HTTP 401 from both
`/v1/plans` and `/v1/subscriptions`; it created no provider objects.

On 2026-09-28, the authorized Test Mode setup returned HTTP 200 from the plan
list. No monthly INR 299900-paise plan matched, so one was created (HTTP 200)
and fetched by ID to confirm its amount, currency and monthly interval (HTTP
200). No subscription or payment was created by that setup. The operator's
ignored local environment now holds the verified plan ID and enables both
checkout flags; existing Supabase settings and keys were preserved. The
earlier small-value plan was not reused. The user subsequently completed the
Test Mode checkout; separate GET checks verified the ₹2,999 capture. This does
not prove renewal, webhook delivery or increased UPI mandates.

Before mid-cycle additions or paid-site activation, test an explicit customer-authorized
replacement company mandate/subscription for the higher total while retaining
the existing renewal date. Verify with Razorpay in test mode that card and UPI
customers can complete the replacement, that the original mandate is retired
only after replacement authorization, and that the immediate one-time charge
cannot produce double billing. If the provider cannot preserve the exact
renewal anchor, seek a supported provider design and an explicit product
decision before collecting the addition payment. Do not create separate
renewal dates or silently activate a site as a workaround.

## Release prerequisites

The eventual checkout needs server-only provider credentials, an independent
webhook secret and reachable endpoint, signature verification, idempotent
payment/event processing, renewal and failed-payment handling, and a reviewed
trusted transaction to arm and update the database-enforced site entitlements. Confirm the
amount and next shared renewal date before authorization. Reconcile provider
state before granting a paid slot, and preserve existing projects during
cutover. This setup changes only the ignored local plan ID and checkout
flags, not Supabase settings. A separate Test Mode webhook secret and HTTPS
endpoint are now configured on the staging backend, but the Razorpay Dashboard
webhook and real delivery remain pending. Settlement, renewals and an actual
UPI AutoPay authorization flow still require separate verification.

## Durable Test Mode backend (staging, evidence only)

The Projects button remains a Test Mode-only, initial-company checkout. New
attempts now reserve an immutable company/admin/site snapshot in PostgreSQL
before contacting the provider. One company reservation prevents competing
subscription creation. Uncertain provider POSTs or failed bindings stop for
operator reconciliation rather than automatically trying again. Cookies alone
cannot identify or credit the previous checkout.

The new tenth migration adds four RLS-protected, backend-only evidence tables
and narrow service-role RPCs. The raw-body signed webhook route records event
IDs and independently verifies the subscription, plan, captured payment and
paid invoice before storing charge evidence. Duplicate and out-of-order events
cannot duplicate charges or overwrite newer period evidence. No new route
calls the settlement RPC, updates paid sites or changes project access.

The tenth migration is applied to `constat-staging`, and backend commit
`7cbc383` reached Ready on `constat-staging-app`. The server-only database
credential and independent webhook secret are configured only on that staging
app. Its exact webhook endpoint rejects invalid signatures. Both hosted
checkout flags remain false; no paid-state or existing project-access change
occurred. Razorpay Dashboard webhook setup is the next manual step, not another
payment. See
[the complete setup gate, retry semantics and local test evidence](razorpay-test-backend.md).
