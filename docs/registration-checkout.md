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
   registration metadata. Auth sets this metadata after the initial insert.
   The deferred guard reads the final user row before commit. A rejected signup
   also rolls back the profile and actor-history triggers. Email confirmation
   happens in a separate transaction.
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
- If account creation fails, resume the original paid reservation. After a fresh
  payment check, signup retries the reserved Auth ID or recovers that same user
  if creation already succeeded. No additional subscription is needed.
- Confirmation email delivery failure: retain the paid reservation and resend
  confirmation, without another payment or account.
- On staging, **Already paid? Resume signup** sends a single-use link to the
  original email for a verified checkout. The Worker uses the sending-only
  `RESEND_API_KEY` for `auth.constat.in`. The URL is pinned to the staging
  origin. Only a digest is stored. The newest link expires after 15 minutes,
  with one request per minute and four per hour per checkout. Open the link
  signed out and select **Continue signup**. A GET never consumes a link.
- A signed checkout session or redeemed link returns to setup, confirmation
  resend, or login. Confirmed users complete the original claim and load the
  original site. Access always requires a matching confirmed Auth identity.
- A deleted Auth identity for an unclaimed signup needs a new inbox link.
  Redemption reserves a fresh Auth UUID only if the deleted actor has no
  workspace to transfer. Payment notes, original actor and deletion history
  remain immutable. The old cookie cannot create the replacement identity.
- Contact support for conflicting ownership, a deleted claimed account, an
  uncertain provider binding, or a refunded or expired first period. Never
  start a replacement payment or rewrite billing notes during recovery.
- Signed webhook receipts before claim record observations only. After claim,
  existing invoice/payment deduplication handles late and repeated events.

## Verification

- `npm run typecheck`, `npm run lint`, `npm test`.
- `npm run build -- --webpack`.
- `tests/registration-*.test.ts`: payment, HTTP/Auth, session, and signed webhook gates.
- `npm run test:e2e -- tests/e2e/registration-auth.spec.ts --workers=1` uses
  disposable local Supabase with `auth.email.enable_confirmations = true` and
  the local environment variables from CI. Only payment evidence is simulated.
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

## Staging signup guard

Migration `20261220183000` from `ba21df9` is installed on `constat-staging`.
The enabled `auth_users_require_registration_evidence` constraint runs after
insert and is initially deferred. It reads the completed row by ID before
checking registration evidence. The post-deployment dry run was empty.

For a recovery check, use a disposable local checkout that failed before
the migration. Resume with the same reserved user ID and payment. Two concurrent
claims must produce one site, one charge and one entitlement. The staging
reservation was checked read-only and left for its owner to resume.
