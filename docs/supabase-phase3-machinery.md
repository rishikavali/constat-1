# ConStat Supabase Phase 3: Machinery

Phase 3 moves the Machinery screen for authenticated accounts from the
browser-local repository to the existing `public.machines` table. It is the
first permanent operational workflow backed by Supabase.

## Runtime boundary

- Authenticated Supabase accounts list, create, edit and delete machinery
  through the typed browser Supabase client. Queries are always constrained by
  the currently selected `organization_id` and `project_id`; PostgreSQL RLS is
  the security boundary.
- The application maps the established browser labels to the Phase 1 enums:
  Excavator/Concrete Mixer/Tractor and Active/Maintenance/Inactive.
- The browser-local Machinery collection is neither uploaded nor deleted. The
  authenticated Machinery screen does not read it, so it is not a fallback or
  source of truth. This avoids silently treating old device data as permanent
  company data.
- Demo accounts continue to use the unchanged browser-local `RecordsPage` and
  demo repository. Demo credentials do not create a Supabase session and demo
  machinery never enters `public.machines`.
- Workforce, diesel, materials, costs, daily work, issues and Custom Tracking
  remain browser-local. Until those workflows migrate, their local selectors
  do not consume Supabase machinery.

## Permissions and history

No Machinery schema migration was required. The verified Phase 1 schema
already provides the required contract, and the later additive Data API
hardening migration grants exactly `SELECT`, `INSERT`, `UPDATE`, and `DELETE`
on `public.machines` to authenticated users:

- `machines_select` calls `private.can_access_project(project_id)`, allowing an
  approved Super Admin to read company projects and an approved employee to
  read only actively assigned projects.
- `machines_insert_admin`, `machines_update_admin` and
  `machines_delete_admin` call `private.is_project_admin(project_id)`. This
  matches the existing application rule that Machinery is protected master
  data and only Super Admins may configure it.
- The composite `(organization_id, project_id)` foreign key proves the project
  belongs to the supplied organization. A trigger makes both scope columns
  immutable after insert.
- Diesel and site-issue foreign keys restrict deletion of referenced machines.
  Such machines can be retained with `status = 'inactive'`.
- Audit-field and audit-event triggers identify the creator/last editor and
  retain before/after data for machinery inserts, updates and deletes.

## User experience

The authenticated Machinery screen preserves the existing table, filters,
details, form fields and status labels. It adds an explicit loading state,
retryable load errors, server-save progress, duplicate-submit protection,
read-only employee guidance, and an actionable message when historical
references prevent deletion. Project changes remount and reload the screen, so
records from the previous project are not retained in UI state.

## Verification

`supabase/tests/data_api_grants.test.sql` proves that Machinery is the only
operational table currently reachable through the authenticated Data API.
`supabase/tests/phase3_machinery_rls.test.sql` exercises anonymous denial,
company and project isolation, employee read-only access, Super Admin CRUD,
scope-payload manipulation, validation, history-safe deletion and audit
coverage. `tests/machinery.test.ts` verifies the exact model/database mapping
and error translation. Playwright covers the authenticated end-to-end workflow,
persistence, project switching, validation, duplicate-submit protection and
the unchanged demo path.
