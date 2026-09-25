# ConStat Supabase staging

## Project and deployment boundary

The confirmed staging project is `constat-staging`, reference
`ckyhjqyswmswewmkwcnb`. Linking creates only the ignored local runtime file
`supabase/.temp/project-ref`; it does not authorize a migration push. All four
reviewed migrations through the Phase 5 Daily Work module are deployed to
staging.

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
