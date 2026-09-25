# ConStat Supabase Phase 5: Daily Work

Daily Work is the first controlled module within the original Phase 5
operational migration. The original ConStat Supabase roadmap still contains
six phases. Phase 4 real-world testing is intentionally deferred, not marked
complete, while this isolated Phase 5 module is verified locally and through a
focused staging smoke test. No expanded or replacement roadmap is introduced
here.

## Runtime boundary

- Authenticated Supabase accounts read and write work activity definitions and
  work logs through `public.work_activities` and `public.work_logs`.
- Every browser query and mutation includes the selected organization and
  project. PostgreSQL constraints and RLS remain authoritative if a caller
  manipulates those identifiers.
- Authenticated dashboard statistics, work totals and recent-work lists receive
  only the selected project's cloud activities and logs. Browser-local work
  arrays are replaced at the selector boundary rather than combined, so local
  and cloud work cannot be double-counted.
- A project change immediately makes the previous project's cloud state
  ineligible for display. A request generation check also prevents a late
  response for the old project from replacing the new selection.
- A cloud load or save failure is shown as an error with retry. It never falls
  back to browser records and never dual-writes.
- Demo accounts continue through the unchanged browser-local Daily Work
  implementation. They do not create a Supabase session or read cloud work.
- Existing browser-local work history is preserved unchanged. It is not
  uploaded, merged, deleted or silently displayed to an authenticated account.
  Historical import and reconciliation remain deferred.

This was the first Phase 5 cutover. The remaining operational modules have
since been implemented and verified locally; their migration has not been
applied to staging. See `docs/supabase-phase5-remaining-operations.md` for
the current local boundary.

## Migration and permissions

`supabase/migrations/20260924000200_phase5_daily_work.sql` is additive. It does
not recreate either existing table or rewrite a verified historical migration.
It grants `authenticated` exactly:

| Table | Grants | RLS result |
| --- | --- | --- |
| `work_activities` | `SELECT`, `INSERT`, `UPDATE`, `DELETE` | Assigned employees can read; approved Super Admins can configure only their organization projects |
| `work_logs` | `SELECT`, `INSERT`, `UPDATE`, `DELETE` | Approved Super Admins and actively assigned employees can operate only in accessible projects |

`anon` receives no table privileges. The hardened default-privilege policy is
unchanged. The existing immutable-scope trigger prevents organization/project
reassignment, composite foreign keys prevent cross-project activity use, and
audit triggers retain actor, time and before/after information.

Referenced activities cannot be hard-deleted because `work_logs` uses a
restrictive foreign key. They can be marked inactive so old work remains
readable while new entries only offer active activity definitions. Unreferenced
activities can be deleted.

## Default activities

`public.initialize_default_work_activities(uuid)` adds Earthwork (`m³`) and
Blasting to one project. It is:

- atomic, because both defaults are inserted in one statement;
- idempotent, because the existing case-insensitive project/name unique index
  handles retries with `ON CONFLICT DO NOTHING`;
- separate from account-category setup;
- guarded by `private.is_project_admin()`;
- a `SECURITY DEFINER` function with an empty fixed `search_path`; and
- executable only by `authenticated`, with `public` and `anon` explicitly
  revoked.

## User experience

The authenticated screen retains Work log and Activity types tabs. It provides
explicit loading, empty, retryable failure, validation and save-progress states.
Submission controls are disabled while a request is active, and an equivalent
existing work entry is rejected in the current project before insertion.

Super Admins can create, edit, deactivate and delete unused activities. Both
approved roles can create, inspect, correct and delete work logs in accessible
projects. Dates, activity selection, positive quantities, units for measured
work, descriptions, statuses and field lengths are validated in the form and
again by PostgreSQL.

## Verification boundary

The Phase 5 pgTAP suite covers anonymous denial, the exact Data API grants,
company/project isolation, role restrictions, activity and work-log mutation,
identifier manipulation, validation, default idempotency, referenced deletion,
deactivation and audit events. Unit tests cover row/model mapping and expected
database error translation. Playwright exercises the cloud workflow against a
fresh disposable local Supabase stack and keeps its service credential only in
the test process.

All four reviewed migrations, including
`20260924000200_phase5_daily_work.sql`, are deployed to `constat-staging`.

The authenticated staging smoke test used the existing staging Super Admin and
the designated test projects `daily work north` and `daily work south`:

- Default activities were loaded in `daily work north`.
- An Earthwork log for 12.5 m³ appeared as one completed work activity on the
  dashboard and appeared under Recent work.
- Switching to `daily work south` hid the North log. Switching back to North
  and refreshing preserved it.
- Correcting the quantity to 13.5 m³ left exactly one work log.
- Deleting that test log returned the dashboard to zero work activities.
- The public `/`, `/login`, and `/signup` checks passed without reported
  browser-console or server errors.

Employee permissions have not been manually tested on staging. The database
test suite covers the employee policy boundary, but that does not replace a
hosted employee smoke test. No hosted application deployment or production
validation has occurred. This staging verification covers Daily Work only;
the other Phase 5 modules are implemented locally but are not on staging.

## Deferred

- Importing or reconciling browser-local Daily Work history.
- A user-facing rollback/cutover assistant.
- Realtime subscriptions and offline conflict resolution.
- Applying and verifying the locally implemented remaining Phase 5 modules on
  staging.
- Manual staging verification with a designated employee account.
- Hosted application deployment and production validation.
