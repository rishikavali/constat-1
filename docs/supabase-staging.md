# ConStat Supabase staging

## Project and deployment boundary

The confirmed staging project is `constat-staging`, reference
`ckyhjqyswmswewmkwcnb`. Linking creates only the ignored local runtime file
`supabase/.temp/project-ref`; it does not authorize a migration push. All four
reviewed migrations through the Phase 5 Daily Work module are deployed to
staging. The locally implemented
`20260925000100_phase5_remaining_operations.sql` migration is **not** applied
to staging. The matching application changes are local-only, not pushed, and
not deployed.

The deployed migration order is:

1. `20260919000100_initial_constat_schema.sql`
2. `20260921000100_auth_workspace.sql`
3. `20260924000100_harden_data_api_privileges.sql`
4. `20260924000200_phase5_daily_work.sql`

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
- Staging grants `authenticated` the reviewed 20 table operations used by the
  workspace, Machinery, and Daily Work clients. The Daily Work portion is the
  eight CRUD operations for `work_activities` and `work_logs`.
- It gives `anon` no application-table access and no onboarding or private
  function execution.
- It preserves explicit server-only `service_role` DML without putting a
  secret or service-role key in application code.
- It removes automatic future table, sequence, and function grants from the
  browser roles. Each future module must opt in through its migration.
- All 23 application tables keep RLS enabled. Grants open an operation; RLS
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

Employee permissions have not been manually tested on staging. No hosted
application deployment or production validation has occurred. This result
verifies the Daily Work slice only; it does not complete the other Phase 5
operational modules.

## Remaining Phase 5 local review boundary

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
These checks do not verify the new migration or app on staging.

Browser-local history remains preserved but is not automatically imported.
The registered `/data` page does not offer the demo's incomplete browser JSON
export as a cloud backup. Staging still has only the four migrations listed
above. No hosted application deployment or production validation has occurred;
staging employee permissions for these new modules have not been manually
tested.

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
