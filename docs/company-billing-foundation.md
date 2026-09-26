# Company billing foundation (checkout disabled)

This is a provider-independent foundation, **not a checkout or verified
payment system**.
Migration `20260926000300_company_billing_draft.sql` was applied to
`constat-staging` after local validation. Its billing tables were verified
empty, and the designated company Super Admin retained access to both test
projects. Application code has not been pushed or deployed for this work. No
Razorpay charge, subscription, webhook, or live-mode operation has been made
or tested.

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
read the tables or execute the RPC. No client or RPC can set a paid-through
date, paid status, or paid site. Paid selections retain an irreversible
`ever_paid` history marker. The authorized slot count must match the paid
selection count at transaction commit; account and selection changes serialize
on the organization row. A paid-history row and an account cannot be deleted.

The account starts with `enforcement_started_at = NULL`. In that legacy state,
**every existing project keeps its prior access**, even when a draft account or
requested choices exist. Only a future trusted server-side payment workflow
may set an active paid period, authorized count, matching explicitly chosen
paid sites, and the irreversible enforcement start in one transaction. The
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
integrity rules, **not evidence of a charge**. Service-role mutation of paid
state is a future trust boundary that must be connected only to verified,
idempotent provider events and reviewed before any hosted rollout.

This draft deliberately stores **no** provider IDs, webhook events, payment
claims, or tax breakdown. The DB access gate is dormant for legacy companies;
it must not be armed or treated as evidence of payment without a verified
provider flow. Existing browser-local history is preserved, not imported.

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

Before checkout or activation, test an explicit customer-authorized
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
cutover. Current ignored `.env.local` is not changed by this foundation.
Ask the account owner to confirm Razorpay Subscriptions and UPI AutoPay test
access first. A separate Test Mode webhook secret and publicly reachable HTTPS
test endpoint are needed when an actual subscription/UPI authorization flow is
ready to be exercised; neither is needed to diagnose the present read-only
HTTP 401 responses.
