# Payment before customer signup

Pricing plan and value-block Register buttons open `/subscribe`. Ordinary
`/login`, employee `/signup`, and signed-in Projects billing remain available.

## Gates

1. Reserve a normalized email, intended company/site, and prospective UUIDs.
   This creates no Auth account, company, project, or entitlement.
2. Create a single provider subscription with the existing billing-note binding.
   Bind its ID durably before returning the checkout widget options. A provider
   timeout or incomplete binding requires review; never repeat that POST.
3. Independently GET subscription, monthly plan, invoice, and payment. Require
   an INR 299900 captured, unrefunded payment and fully paid monthly invoice,
   exact subscription/site binding, and a current first paid period. A signed
   callback, mandate authorization, failed payment, or pending invoice alone
   cannot unlock signup. Fresh API verification works without waiting for a webhook.
4. `/signup/paid` locks the email to the paid reservation. Only now can the
   backend create the reserved Auth identity, unconfirmed, with server-owned
   registration metadata. Supabase's existing confirmation flow verifies the email.
5. `/subscribe/complete` authenticates the confirmed account and rechecks payment.
   One atomic database RPC creates its company and paid-required site, then calls
   the existing charge recovery/settlement RPC. Replay returns the same workspace.
   Confirmation in a different browser can recover the reservation through the
   confirmed identity's server-owned metadata, without a registration cookie.

Registration tables have RLS enabled and no customer-facing grants or policies.
Only service-role backend RPCs can mutate them, with a fixed empty search path.
The same plan/mode guards used by existing Test/Live billing remain authoritative.
Staging enables Test Mode only. No Live Mode setting is enabled by this change.

## Failure and recovery

- Closing or failing checkout saves a non-financial observation. Resume the same
  created subscription; its UUIDs and email are immutable.
- Payment pending: keep signup and project access locked; poll fresh GET evidence
  or use Check payment status. Do not treat an authorization as a paid month.
- Account creation uncertainty: the durable account-start marker prevents a
  second account creation. Resume confirmation for that exact Auth ID or contact support.
- Confirmation email delivery failure: retain the paid reservation and resend
  confirmation, without another payment or account.
- Lost registration cookie before account creation, uncertain provider binding,
  refunded/expired first period, or conflicting account: contact support. Do not
  automatically create another subscription or rewrite billing notes.
- Signed webhook receipts before claim record observations only. After claim,
  existing invoice/payment deduplication handles late and repeated events.

## Verification

- `npm run typecheck`, `npm run lint`, `npm test`.
- `npm run build -- --webpack`.
- `tests/registration-*.test.ts`: payment, HTTP/Auth, session, and signed webhook gates.
- `supabase/tests/registration_checkout.test.sql`: rollback-only database integration
  test using generated synthetic identities. Exercises actual grants, service-only
  RPCs, duplicate prevention, rejected evidence, email confirmation, atomic claim,
  RLS access, and preservation of existing billing bindings. No provider requests.
- Genuine hosted success still requires an unused controlled email, a Razorpay
  Test Mode payment, customer-entered password, and email confirmation. Synthetic
  fixtures are not evidence of a genuine provider payment or inbox delivery.

The registration migration was applied once to `constat-staging`, version
`20261010130639`. Its file uses the hosted migration version so later migration
deployment does not attempt to create the schema again.
