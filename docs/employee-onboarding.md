# Employee onboarding

This flow extends the existing Supabase Auth and company/project membership model. Its sixth migration, `20260926000100_employee_onboarding.sql`, was applied to `constat-staging` on 2026-09-26. The application code has **not** been pushed or deployed. The browser uses only the public Supabase client. No service-role key or direct membership write is available to it.

## Steps for a company Super Admin

1. Create at least one project in the company.
2. Open **User Management**, select the intended company, enter the Employee's exact email address, and choose **Create invitation**. The displayed one-time code is bound to that email and expires seven days after issuance. Repeating the action before expiry returns the same code rather than creating another pending invitation.
3. Share the code privately with the intended Employee. ConStat does **not** send an invitation email or automatically provision an Auth account.
4. After the Employee has claimed the code, choose **Refresh requests** in User Management. Open their pending request, select one or more active projects in this company, then choose **Approve and assign**. Approval and all selected project memberships commit as one database transaction. Do not approve until the Employee and selected projects are correct.

## Steps for the invited Employee

1. Open **Register** and create an account using the exact invited email. Follow the Supabase email-confirmation link if the Auth project requires confirmation, then sign in. Do not create a new company.
2. On **Join or create a company**, enter the invitation code and choose **Request Employee access**. The account must have a confirmed email matching the code. This creates a *pending* Employee company membership and no project access.
3. Wait for the Super Admin to approve and assign projects. Choose **Check access again** to refresh. Once approved, ConStat opens the dashboard. After signing out and back in, only assigned projects remain available.

An account with any existing company membership cannot claim an invitation into another company. An Employee cannot issue invitations, approve requests, write company memberships directly, or assign themselves a project. Company and project isolation is enforced by database RLS and transaction authorization, not only by hidden UI controls.

## Database and audit boundary

`employee_invitations` has RLS and only an authenticated Super Admin of the active company may select its rows. Its only browser table grant is `SELECT`; anonymous users have none. Three narrowly scoped `SECURITY DEFINER` RPCs (fixed empty `search_path`) issue invitations, claim them for a confirmed matching Auth email, and atomically approve a pending Employee with active same-company projects. The claim uses the same per-user advisory transaction lock as company creation to prevent a race into owner access. The issuing Admin, claiming Employee, and approving Admin are retained in existing before/after audit events on invitations and memberships. Ordinary clients cannot mutate audit history.

The app has no invitation revocation, automated invitation-email delivery, resend UI, or self-service request without a code. An unused code expires after seven days; the Super Admin can issue a new one then. The single-company claim limit is deliberate for this first version. The later Employee-deactivation migration adds an atomic Super Admin action that inactivates an approved Employee membership and revokes its active project assignments while preserving records and audit history. That migration is applied to staging, but its hosted deactivation action remains untested without a specifically designated disposable Employee. No new role has been introduced.

## Auth and release configuration

Local Supabase currently disables signup email confirmation for browser tests; the SQL suite separately proves an unconfirmed Auth identity cannot claim a code. Hosted `constat-staging` delivered a real signup-confirmation email during the focused smoke test. Its local-test Site URL and `/auth/callback` allowlist worked for that test. The Admin must share the invitation code privately; no invitation SMTP or privileged browser key is needed. Production Auth URLs, mail delivery, and application deployment remain separately unverified.

The local pgTAP suite covers duplicate/expired invitations, verified-email matching, cross-company denial, atomic one-project approval, self-elevation denial, and audit attribution. The focused local Chromium test covers signup through first Employee sign-in and North-only project visibility. In the separate hosted smoke test, a fresh staging-only account confirmed its email, claimed one invitation, was approved through the app with North only, and opened North after refresh while South was absent from its selector. Read-only checks confirmed one approved company membership, one North assignment, no South assignment, and correctly attributed invitation, claim, approval, and assignment audit events. The North assignment was then revoked through the app; the Auth account, approved company membership, inactive assignment, accepted invitation, and audit records remain. A later focused hosted check denied North-only Employee reads of a South issue and its private photo. Production behavior remains untested.
