# ConStat Supabase staging

## Project and deployment boundary

The confirmed staging project is `constat-staging`, reference
`ckyhjqyswmswewmkwcnb`. Linking creates only the ignored local runtime file
`supabase/.temp/project-ref`; it does not authorize a migration push. The five
reviewed migrations through the Phase 5 remaining-operations module were
reported applied to staging before this Employee-onboarding task. The new
`20260926000100_employee_onboarding.sql` migration is **local only** and was
not applied to staging. Its matching application changes are not pushed or
deployed. This task did not re-query or modify staging.

The deployed migration order is:

1. `20260919000100_initial_constat_schema.sql`
2. `20260921000100_auth_workspace.sql`
3. `20260924000100_harden_data_api_privileges.sql`
4. `20260924000200_phase5_daily_work.sql`
5. `20260925000100_phase5_remaining_operations.sql`

Always preview the pending migration list with:

```sh
supabase db push --linked --dry-run --skip-vault
```

Do not run a non-dry push without explicit deployment approval. Never run a
remote reset.

## Data API security

Staging has automatic exposure for new tables disabled. The hardening
migration does not rely on that setting:

- It removes all current application-table privileges from `anon` and
  `authenticated`, including `TRUNCATE`, `REFERENCES`, `TRIGGER`, and
  `MAINTAIN`.
- The first four migrations grant `authenticated` the reviewed 20 table
  operations used by the workspace, Machinery, and Daily Work clients. The
  fifth adds the Phase 5 operational table grants. The sixth local migration
  adds only `SELECT` on `employee_invitations` for company Super Admins under
  RLS; its three new RPCs are executable by authenticated users with their own
  database-side authorization checks.
- It gives `anon` no application-table access and no onboarding or private
  function execution.
- It preserves explicit server-only `service_role` DML without putting a
  secret or service-role key in application code.
- It removes automatic future table, sequence, and function grants from the
  browser roles. Each future module must opt in through its migration.
- All 23 deployed application tables keep RLS enabled. The local sixth table
  also has RLS. Grants open an operation; RLS
  still decides which tenant, project, role, and row can use it.

The complete local pgTAP suite must pass before any later deployment, including
`data_api_grants.test.sql`, `phase2_auth_workspace_rls.test.sql`, and
`phase3_machinery_rls.test.sql`, plus `phase5_daily_work_rls.test.sql` for the
Daily Work boundary.

## Phase 5 Daily Work smoke result

A focused authenticated smoke test was completed against `constat-staging`
through the committed application running locally. It used the existing
staging Super Admin and the designated test projects `daily work north` and
`daily work south`.

- Default activities were loaded in `daily work north`.
- An Earthwork log for 12.5 m³ produced one completed dashboard activity and a
  matching Recent work entry.
- `daily work south` did not show the North log. Returning to North and
  refreshing retained it.
- Updating the quantity to 13.5 m³ retained exactly one log.
- Deleting the test log returned the dashboard work-activity total to zero.
- The public `/`, `/login`, and `/signup` checks passed.

At the time of that Daily Work smoke test, Employee permissions had not been
manually tested. Subsequent focused hosted checks used the designated
North-only staging Employee for role and project isolation. No hosted
application deployment or production validation has occurred. The original
Daily Work result verifies that slice only.

## Remaining Phase 5 earlier local review boundary

The remaining operational modules—Workforce, Custom Tracking, Materials,
Stores, Concrete, Diesel, Accounts, and Issues—are implemented locally with
project-scoped cloud dashboard inputs and private media Storage. Local SQL/RLS
tests passed **219 assertions across 5 files**; focused remaining-operations unit tests passed
**11/11** and full Vitest **76/76**; the focused Phase 5 Chromium test passed **1/1**; and the earlier full
Chromium suite passed **19/19**. A real normalized JPEG upload/read and
cross-project Storage denial were verified on disposable local Supabase. After
the media-policy correction, a focused local Storage API cleanup test passed
**1/1**; the full Chromium suite was not rerun. The new policy denies deletion
of attached photos and another user's unattached upload, while a private
trigger permits the authorized detaching editor to clean up the former photo.
Database first-attachment checks require the existing private upload to belong
to the signed-in actor; local two-user tests rejected forged attachments on
record creation and correction without minting cleanup permission.
Those local checks did not verify the fifth migration or app on staging;
subsequent hosted checks were separate. They do not verify the local sixth
Employee-onboarding migration.

Browser-local history remains preserved but is not automatically imported.
The registered `/data` page does not offer the demo's incomplete browser JSON
export as a cloud backup. Staging has the five migrations listed above, not
the local sixth migration. No hosted application deployment or production
validation has occurred. Focused hosted Employee restrictions and project/media
isolation were subsequently tested with designated staging identities; the
new in-app invitation/approval flow has not been hosted-tested.

Recreating the compatible local Storage runtime currently requires the
temporary official Supabase CLI beta (`2.118.0-beta.90`, Storage API
`v1.77.5`). Global stable CLI `2.117.0` produced a local Storage
incompatibility. Do not patch Supabase-owned Storage tables or indexes to work
around that local runtime mismatch.

## Auth configuration before staging tests

Database migrations do not configure hosted Auth URLs. Before testing a
deployed staging application:

1. Set the Auth Site URL to the staging application origin.
2. Add the exact `<staging-origin>/auth/callback` URL to the allowed redirects.
3. Configure the deployment with the staging public Supabase URL and
   publishable key only. Never add a secret or service-role key to the browser.
4. Keep email confirmation enabled only if the staging test flow has an
   approved way to receive and follow confirmation mail; otherwise make an
   explicit staging-only decision before testing registration.

Do not push the complete local `supabase/config.toml` to staging. Local Auth,
MFA, pooler, and storage defaults are not a deployment configuration template.

## Local secret and link safety

- `.env.local` and `supabase/.temp/` are ignored by Git.
- `.env.example` contains placeholders only.
- Migration, test, and documentation files must never contain API keys,
  database passwords, access tokens, JWT secrets, or connection strings.
