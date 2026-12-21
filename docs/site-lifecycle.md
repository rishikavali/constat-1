# Complete / Renew lifecycle

Completion uses Razorpay's immediate `pause_at: now`, not irreversible cycle-end cancellation. It records an audited, site-specific hold and makes the site read-only before calling the provider. A failed or uncertain pause is shown as pending; it is never reported as confirmed.

Before the existing paid expiry, Renew uses `resume_at: now`. Provider identity, start/end, paid count and next charge must match the original cycle before the site is reopened. No payment evidence or dates are written by this flow. Old cancellation receipts retain their existing behavior because cancelled subscriptions cannot be resumed.

A paused completed site cannot be charged. The staging Supabase Cron job runs every minute and ends due, still-completed paused subscriptions through `POST /api/sites/lifecycle-expiry`. The endpoint validates the Vault worker secret through a service-only RPC and refuses non-Test Mode work.

Migration `20261221000000` updates `constat-staging-site-lifecycle` in place or creates it on a fresh database. Run it as the original job owner with full visibility of `cron.job`. It stops if another owner or database has the same job name. Verify one row with the expected owner, database, active state and schedule (`* * * * *`).

Set Vault entry `constat_staging_website_origin` to the approved staging HTTPS origin (lowercase DNS hostname, no path, port or trailing slash). The job reads Vault on each run and skips dispatch without a matching origin and 64-character `constat_lifecycle_worker` token. Verify the destination after rollout.

Operations have durable dispatch IDs and completion generations. There is no expiring lease that could allow an old request to cancel a resumed subscription. Definite provider rejection permits retry. An uncertain request is reconciled by GET without sending the mutation again. Persistent uncertainty requires provider review, while the site remains read-only. A delayed worker must match the current generation, completed status and phase. It cannot claim a resuming/reopened site.

After expiry, ending the paused subscription enables the existing replacement-subscription checkout. It preserves the site, verifies all previous invoices/periods, rejects existing future coverage, and does not backdate the new cycle. Only independently verified paid evidence grants access. The existing shared database guards continue to enforce completed/expired read-only behavior and historical viewing permissions.

## Legacy Test Mode refund evidence

The historical refund-review timestamp is retained as evidence, not used as a blanket Test Mode access denial. A Test Mode paid period remains eligible while its verified cumulative refunded amount is less than the captured charge. A fully refunded payment cannot fund access, and stale/repeated provider events cannot reduce the stored refund amount. Live Mode refund rules are unchanged. There is no customer refund action.

Coverage, subscription status, completion validation and reconciliation share this rule. Current time must still fall within the original verified period; future periods are not advanced. Completion, employee permissions and company/site isolation still apply. Existing affected sites are corrected by these shared reads, without editing their payment, refund or subscription records.

## Verification

- `tests/site-subscription-hold.test.ts`: provider mocks, unchanged schedule, rejection/timeout, duplicate operations and expiry boundaries.
- `supabase/tests/resumable_site_completion.test.sql`: one rollback-only transaction on the named disposable fixture; generation, operation, RLS, completion writes and billing evidence preservation. Provider confirmations are mocked. Run the whole file in one connection with failure rollback.
- Existing renewal, cancellation-access, checkout/replacement and access-refresh regression tests remain applicable.
- Actual Razorpay Test Mode pause/resume was verified on 16 Oct 2026 for disposable subscription `sub_ToaCsOglwddy4b`: one captured ₹2,999 payment; pause removed charge_at; resume restored it; current period and paid_count stayed unchanged. This is not proof of a future scheduled charge or post-expiry provider cancellation.
