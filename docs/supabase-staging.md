# ConStat Supabase staging

## Project and deployment boundary

The confirmed staging project is `constat-staging`, reference
`ckyhjqyswmswewmkwcnb`. Linking creates only the ignored local runtime file
`supabase/.temp/project-ref`; it does not authorize a migration push. The three
reviewed foundation migrations are deployed to staging. The local Phase 5
Daily Work migration is not deployed.

The deployed migration order is:

1. `20260919000100_initial_constat_schema.sql`
2. `20260921000100_auth_workspace.sql`
3. `20260924000100_harden_data_api_privileges.sql`

The only current local-only migration is:

1. `20260924000200_phase5_daily_work.sql`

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
- Staging currently grants `authenticated` only the 12 table operations used
  by the workspace and Machinery clients. The undeployed Daily Work migration
  would add eight reviewed CRUD operations for `work_activities` and
  `work_logs`, bringing the local expected matrix to 20.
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
pending Daily Work migration.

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
