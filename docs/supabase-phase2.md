# ConStat Supabase Phase 2

Phase 2 connected identity and workspace access to Supabase while deliberately
leaving operational site records in browser storage. Phase 3 subsequently
moved authenticated Machinery records to Supabase; the remaining Phase 2
boundary is:

- Supabase Auth owns email/password credentials, sessions and refresh tokens.
- `profiles`, `organizations`, `organization_memberships`, `projects` and
  `project_memberships` own server-enforced identity and access.
- The existing operational `Repository` continues to own diesel, people,
  materials, work, accounts, issues and custom tracking in the browser.
- Authenticated Machinery now uses `public.machines`; demo Machinery continues
  to use the isolated browser repository.
- Browser operational storage is namespaced by authenticated user ID so a
  registered user is not shown another signed-in account's local workspace.
  This is a usability safeguard, not a server security boundary.

## Migration and profile provisioning

`supabase/migrations/20260921000100_auth_workspace.sql` is additive to the
verified Phase 1 migration. It creates an `auth.users` trigger that inserts the
small public profile required by ConStat (`full_name` and `username`). Username
metadata is validated and a UUID-derived fallback prevents a duplicate or
invalid username from breaking registration. `ensure_my_profile()` provides an
idempotent repair path for authenticated users created before the trigger.

Direct authenticated profile inserts are revoked. Passwords, email
verification data and session tokens remain in Supabase Auth and are not copied
to `public.profiles`.

## Company onboarding

`create_organization_with_owner(text)` creates the organization and its first
approved `super_admin` membership in one database transaction. It takes a
transaction advisory lock scoped to the authenticated user, rejects users who
already have any organization membership, and cannot be called by `anon`.
This uses the Phase 1 `membership_role`; Phase 2 does not add another role
system.

The application sends a signed-in user with no approved membership to
`/onboarding/company`. An approved organization Super Admin can create projects
through the normal `projects` insert policy. Employees see only projects with
an active project membership. Project selection is stored in a per-user browser
preference and revalidated against the current RLS-filtered project list on
every workspace refresh.

## Session protection

`src/proxy.ts` and `src/lib/supabase/proxy.ts` refresh Supabase cookies with
`auth.getClaims()` before rendering. Public routes stay public; all application
routes require either a verified Supabase session or the explicit local demo
cookie. Client guards handle the second-stage company-onboarding and role
redirects. Database RLS remains the authority for private reads and writes;
neither the proxy nor client redirects are treated as authorization.

Email confirmation redirects to `/auth/callback`, which safely exchanges a
PKCE code or verifies a token hash, writes the refreshed cookie response, and
continues to company onboarding. Redirect targets are restricted to local
absolute paths.

No service-role key is referenced by application code.

## Data API grants

`20260924000100_harden_data_api_privileges.sql` is an additive hardening
migration. It does not change the Phase 2 schema or policies. It revokes all
browser-role table privileges and grants only the reads and writes used by the
current workspace and Machinery clients. Organization creation remains behind
`create_organization_with_owner(text)`; profile repair remains behind
`ensure_my_profile()`.

Future tables, sequences and functions receive no automatic `anon` or
`authenticated` grant. A later module migration must opt into its exact Data
API operations while retaining RLS. The server-only `service_role` is not used
by ConStat browser code.

## Local demo isolation

The two published test accounts remain a local demo so the landing-page demo
continues to work without production accounts. Their credentials come only from
`src/lib/auth-seed.ts`; they are not inserted into Supabase by a migration or
seed. A successful local credential check sets a short-lived, same-site,
HTTP-only `constat-demo` cookie through `/auth/demo`. This cookie grants access
only to browser sample data and grants no Supabase database access.

Database seeding is disabled in `supabase/config.toml`, and there is
intentionally no `supabase/seed.sql` containing demo credentials.

## Current limitations

- Operational records other than authenticated Machinery remain local, do not
  sync between devices and are not protected by PostgreSQL RLS yet.
- Phase 2 can assign projects to approved organization employees already in the
  database, but does not yet implement invitations or membership approval UI.
- Project editing/deactivation and organization settings are deferred; project
  creation and selection are the supported Phase 2 vertical slice.
- Purchase requests remain part of the local demo and are not exposed in a
  registered Supabase workspace.
- JSON import/reset is disabled for registered workspaces until a tenant-safe
  operational migration exists. Export of the current visible local records
  remains available.
- Billing, payments, media storage, realtime updates and operational-data
  migration are not part of this phase.

## Local validation

Use only an unlinked local Supabase project:

```sh
supabase db reset --local
supabase test db
supabase gen types typescript --local
npm run typecheck
npm run lint
npm test
npm run build
```

`supabase/tests/data_api_grants.test.sql` proves the exact browser privilege
matrix and all-table RLS coverage. `supabase/tests/phase2_auth_workspace_rls.test.sql` covers anonymous denial,
automatic/idempotent profile provisioning, atomic owner onboarding, company and
project isolation, Super Admin project creation, employee project scoping and
self-elevation resistance. The generated database definition is
`src/lib/supabase/database.types.ts`.

Do not link the local CLI or run `db push` as part of this workflow.
