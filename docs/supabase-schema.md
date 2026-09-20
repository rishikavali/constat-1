# ConStat Supabase schema — Phase 1

## Scope and source of truth

This design is based on the implemented browser-local application as of browser database version `3` and auth database version `1`. Phase 1 adds an unapplied SQL migration, RLS design, before/after audit history, and hand-maintained TypeScript database types with foreign-key relationship metadata. It does **not** replace `Repository`, `AuthRepository`, localStorage, JSON import/export, current login/signup, demo accounts, UI queries, or any route.

The current browser stores are:

- `constat.database.v1`: operational `Database` object, currently schema version `3`.
- `constat.accounts.v1`: local users, project memberships, and access requests, schema version `1`.
- `constat.session.v1`: the current local user ID.
- `constat.workspace.v1`: selected company/project preference.
- `constat.purchase-requests.v1`: purchase/payment-presentation records. This is intentionally excluded from the Supabase schema in this phase.

The SQL migration is `supabase/migrations/20260919000100_initial_constat_schema.sql`. It has not been applied locally or remotely, so it remains safe to amend this single initial migration rather than create a duplicate remediation migration. It uses PostgreSQL’s standard `gen_random_uuid()` on the Supabase-supported PostgreSQL version and does not assume that `pgcrypto` was installed into a particular extension schema.

## Current browser-local entities and proposed tables

The application uses arbitrary string IDs today. The proposed database uses UUIDs, so a later import must build a deterministic old-ID-to-UUID map before inserting related rows.

| Current entity | Important implemented fields and behaviour | Proposed table |
| --- | --- | --- |
| `companies` | `id`, name, timestamps; owns projects | `organizations` |
| local `users` | full name, email, username, password hash, global role/status, approval metadata | Supabase `auth.users` plus `profiles` and `organization_memberships` |
| `projects` | company, name, site name, location, description, start date, status, next account number | `projects` |
| local `memberships` | employee-to-project assignment, granted time/by, active/revoked | `project_memberships` |
| local `requests` | employee project-access request, message, pending/approved/rejected, resolver | `project_access_requests` |
| `machines` | name, Excavator/Concrete Mixer/Tractor, identification, Active/Maintenance/Inactive | `machines` |
| `diesel` | project machine, date, litres, price/litre, meter reading, required meter photo, bill photo, legacy missing-bill marker, notes | `diesel_logs` |
| `employees` | technical employee name, designation, code, Active/Inactive | `technical_employees` |
| `attendance` | one Present/Absent entry per technical employee/date, notes | `technical_attendance` |
| `labour` | one labour count per project/date, notes | `labour_attendance` |
| `transactions` | Steel/Cement/Coarse Aggregate/Fine Aggregate, Received/Consumed, quantity/date, supplier/reference/vehicle, steel consumption area, legacy-area marker, notes | `material_transactions` |
| `storeItems` | reusable item master, category/specification, owned quantity/unit, Active/Inactive, notes | `store_items` |
| `storeUsage` | one usage record per item/date, Yes/No, optional quantity/team/work area/notes; usage does not reduce ownership | `store_usage` |
| `workActivities` | project activity master, optional default unit, Active/Inactive | `work_activities` |
| `workLogs` | activity/date, location, optional measured quantity/unit, description, Started/Ongoing/Completed, notes | `work_logs` |
| `accountCategories` | unique project category name, Active/Inactive | `account_categories` |
| `accounts` | immutable project entry number, date, Expense/Receipt, category, description, amount, payment mode, party, reference/photo/notes | `account_entries` |
| `issues` | date/time, type/title/description, severity/status, optional machine/store item, location/reporter/photo, resolution/date | `site_issues` |
| `concrete` | date, positive m³ quantity, consumption area, grade, pour location, notes | `concrete_consumption` |
| `customTrackingDefinitions` | project name/description, number/text/yes-no/date type, optional numeric unit, dashboard flag for active numeric definitions, Active/Inactive | `custom_tracking_definitions` |
| `customTrackingEntries` | one typed value per definition/date; editable history | `custom_tracking_entries` |

`inventory` and all dashboard statistics are derived, not stored application entities. Material availability is received minus consumed. The migration maintains a private material-balance row solely as a concurrency guard; because it is outside the exposed `public` schema, it is intentionally absent from the public Supabase TypeScript table types. Diesel cost is litres multiplied by price/litre. Custom numeric dashboard metrics are sums over the selected date range.

The separate purchase-request store contains company/contact details, project count, setup amount, demo payment state/reference, and sales status. It is payment/pricing-related and is deliberately not represented by a table in this phase.

## Tenancy, ownership, and relationships

An existing `company` becomes an `organization`, which is the contractor tenant boundary. Every project belongs to exactly one organization. Every project-scoped table carries both `organization_id` and `project_id`, with composite foreign keys proving that the project and referenced master records belong to the same organization/project.

`profiles.id` is a foreign key to `auth.users.id`. Email and password credentials remain in Supabase Auth; `profiles` stores only application profile fields. A user may have memberships in more than one organization:

- An approved `super_admin` organization membership grants access to every project in that organization.
- An approved `employee` organization membership is necessary but not sufficient for project data. The employee also needs an active `project_membership`.
- Project access requests preserve the current pending/approved/rejected workflow.
- Operational access additionally requires the organization itself to be active. An inactive organization exposes no projects or operational records. Its approved Super Admin may still read and update the organization row and manage memberships so the contractor account can be safely restored.

The browser app currently treats a Super Admin as global across all local companies. During a later import, that user must receive a Super Admin membership in each imported organization. Employees must receive an organization membership for every organization containing an assigned project, plus their current project memberships.

Organization provisioning/bootstrap is intentionally not exposed through an ordinary authenticated RLS insert policy. A later trusted onboarding workflow must create the organization and first Super Admin membership atomically. A serialized membership trigger prevents the last approved Super Admin from being deleted, demoted, or moved to a non-approved state, including under concurrent requests.

## Integrity and historical safeguards

The migration enforces the implemented validation rules where practical:

- UUID primary keys and foreign keys exist on every entity.
- Project-scoped foreign keys prevent cross-project machines, employees, store items, activity types, account categories, issues, and Custom Tracking definitions.
- Project and organization identity columns are immutable after insert. Corrections can change record content, but cannot move an existing record, assignment, membership, or access request into another tenant or project.
- Required strings, lengths, positive numeric bounds, enum values, valid dates, and state-dependent fields have checks.
- Technical attendance is unique per employee/date; labour attendance is unique per project/date; store usage is unique per item/date.
- Material transactions update a private derived balance row atomically. The row-level UPSERT serializes simultaneous changes for the same project/material and rejects any insert, correction, or deletion that would make stock negative.
- Store usage locks its referenced inventory item before validation, so a simultaneous owned-quantity change cannot race the usage check. Usage cannot exceed owned quantity, and owned quantity cannot be reduced below the largest recorded use.
- Work quantities require a unit; unmeasured work remains valid.
- Account entry numbers are unique per project, allocated under a project-row lock, preserved on edit, and never reused because `next_account_number` advances independently of deletes. Any number supplied by an ordinary authenticated insert is ignored; a trusted browser-data import may preserve a mapped historical number.
- Issue resolution dates are set when resolved, cleared when reopened, and cannot predate the issue.
- Referenced machines, technical employees, store items, work activities, account categories, and Custom Tracking definitions use restrictive deletion. Deactivation is the safe path for referenced configuration.
- Ordinary clients cannot hard-delete organizations or projects. Deactivation/status change is the safe path, and retained audit rows also use restrictive ownership references. This is intentionally safer than the browser repository’s explicit destructive company/project cascade.
- The browser repository currently deletes a technical employee’s attendance when the employee is deleted. The database design instead restricts that deletion and expects the employee to be marked inactive, preserving attendance history.

### Custom Tracking

Custom Tracking uses typed database columns rather than storing every value as a string:

- `number_value`, `text_value`, `boolean_value`, or `date_value`; exactly one must be present.
- The value column must match the definition type.
- Numeric values remain within the implemented ±1 trillion range; text is non-empty and at most 2,000 characters.
- Units and dashboard display are allowed only for numeric definitions.
- Only active numeric definitions may appear on the dashboard.
- Definition names are case-insensitively unique within a project.
- Entries are unique by project, definition, and date.
- New entries are rejected for inactive definitions, while corrections to existing entries remain allowed.
- Ordinary clients cannot hard-delete Custom Tracking entries; employees may still correct them by update.
- The first recorded entry permanently marks its definition as having history. That marker cannot be cleared, so even a later trusted deletion of an entry cannot make the definition deletable.
- A definition with recorded history cannot be deleted and must be deactivated instead.
- Definition type and unit cannot change after an entry exists.
- Deactivation retains every entry and disables dashboard display.

The future importer must convert the current string `value` into the matching typed column and convert `Yes`/`No` to boolean.

## Permission matrix

“Operational entries” means diesel, technical attendance, labour attendance, material transactions, store usage, work logs, account entries, issues, and concrete consumption. Custom Tracking is listed separately because its entries cannot be hard-deleted. “Master/configuration” means machines, technical employees, store items, work activities, account categories, and Custom Tracking definitions.

| Record type | Role | Select | Insert | Update/correct | Deactivate | Delete |
| --- | --- | --- | --- | --- | --- | --- |
| Organization | Super Admin | Active organizations; inactive organizations they administer | Trusted bootstrap only | Yes, including deactivate/reactivate | Yes | No ordinary-client hard delete |
| Organization | Employee | Own approved organization while it is active | No | No | No | No |
| Profile | Super Admin | Self and members of active administered orgs | Self profile only | Own profile only | No | No |
| Profile | Employee | Self | Self profile only | Own profile only | No | No |
| Organization membership | Super Admin | Organization members | Yes | Approve/change role/status | Yes, except last approved Super Admin | Only when unreferenced and not the last approved Super Admin |
| Organization membership | Employee | Own membership | No | No | No | No |
| Project | Super Admin | All projects in active organization | Yes | Yes | Via project status | No ordinary-client hard delete |
| Project | Employee | Assigned projects only | No | No | No | No |
| Project membership | Super Admin | Organization-wide | Assign | Yes | Revoke assignment | Yes |
| Project membership | Employee | Own assignment while organization is active | No | No | No | No |
| Project access request | Super Admin | Organization-wide | No | Approve or reject pending requests; this does not create membership | No | No |
| Project access request | Employee | Own requests while organization is active | Pending self-request only | No | No | No |
| Master/configuration | Super Admin | Organization projects | Yes | Yes | Yes where status exists | Only when unreferenced |
| Master/configuration | Employee | Assigned projects | No | No | No | No |
| Operational entries | Super Admin | Organization projects | Yes | Yes | N/A | Yes |
| Operational entries | Employee | Assigned projects | Yes | Yes | N/A | Yes |
| Custom Tracking definitions | Super Admin | Organization projects | Yes | Yes, except locked type/unit | Yes | Only if never used |
| Custom Tracking definitions | Employee | Assigned projects, including inactive definitions needed to understand history | No | No | No | No |
| Custom Tracking entries | Super Admin | Organization projects | Active definitions only | Yes, including inactive-history corrections | N/A | No |
| Custom Tracking entries | Employee | Assigned projects | Active definitions only | Yes, including inactive-history corrections | N/A | No |
| Audit events | Super Admin | Own active organizations | No | No | No | No |
| Audit events | Employee | No | No | No | No | No |

RLS is enabled on every public application table. Policy helpers live in the non-exposed `private` schema, use `SECURITY DEFINER` with an empty fixed `search_path`, and use schema-qualified references to bypass recursive membership/project policy evaluation safely. Only the minimum helpers required by RLS are executable by `authenticated`; trigger and integrity functions are not. The former public `project_belongs_to_organization()` relationship oracle was removed. Access requests instead use a caller-aware private helper that returns true only for an approved member of the active stated organization. The client does not contain or reference a service-role key.

New access requests must be for `auth.uid()`, pending, and unresolved. A transition trigger permits one pending-to-approved/rejected decision, stamps the authenticated resolver and time, and preserves the original request identity/message. Resolving a request does not create or activate a project membership; assignment remains a separate Super-Admin-controlled operation.

## Audit coverage

All mutable domain tables contain `created_at`, `updated_at`, `created_by`, and `updated_by` where applicable. Triggers preserve creation metadata and set the current authenticated user as the last editor.

`audit_events` is append-only to ordinary clients. Security-definer triggers cover organizations, profiles, projects, organization/project memberships, access requests, project master data, operational entries, and Custom Tracking. Each event records organization when applicable, project when applicable, table, record ID, action, actor UUID, transaction ID, time, changed column names, and redacted before/after JSON. Inserts have only `after_data`, updates have both payloads, and deletes have only `before_data`. The actor UUID is retained even if the corresponding Auth user is later removed.

Credential/token field names are defensively removed from audit payloads. Embedded meter, bill, account, and issue photos are not copied into the audit table; the payload stores only presence flags while `changed_fields` still shows that the media column changed. No Supabase Auth credential table is audited.

Audit rows use restrictive organization/project foreign keys. Profiles that already have organization memberships produce one audit event per related organization; a profile created before its first membership produces a retained organization-neutral event that ordinary clients cannot select. Ordinary clients have no audit insert, update, or delete table privilege and no matching mutation policy.

This is materially useful database history, but it is not claimed as an external immutable forensic archive: database owners/service roles remain privileged, historical browser records may lack a reliable creator identity, and external archival/retention controls are deferred.

## Browser schema/version mapping

The future data migration sequence should be:

1. Parse and validate the operational backup through the current `migrateDatabase`/`databaseSchema` path so v1 gains legacy bill/steel markers and empty v2 operations collections, and v2 gains empty Custom Tracking collections (v3).
2. Create UUID mappings for every current arbitrary string ID.
3. Map companies to organizations and projects to their mapped organization.
4. Create Supabase Auth users through an approved auth onboarding flow; never copy local password hashes directly into public tables.
5. Create profiles, organization memberships, project memberships, and access requests using mapped user/project IDs.
6. Insert masters before entries, then operational records in foreign-key order. Replay material transactions in their original date/creation order so the atomic balance guard validates the same stock history users recorded in the browser.
7. Convert empty optional strings to `NULL`, title-case browser enums to database enum values, `Yes`/`No` to booleans, and Custom Tracking strings to typed values.
8. Preserve original `createdAt`/`updatedAt`; creator/updater remain `NULL` when the browser data cannot prove an actor.
9. Validate per-project counts, material inventory, account counters, Custom Tracking totals, and sample dashboard aggregates before cutover.

The existing JSON export/import code is intentionally unchanged in Phase 1 and continues to round-trip browser schema v3.

## Media handling

The current browser database embeds meter, bill, account, and issue images as data URLs up to 450,000 characters. Matching text columns exist so the schema maps the current fields, but a production migration should upload media to private Supabase Storage and store object references instead of retaining base64 payloads. No storage bucket or storage policy is created in this phase.

## Validation plan for the migration and policies

The Supabase CLI is not installed in this repository, and there is no approved local Supabase database. Therefore the SQL was not applied or remotely linted. Before Phase 2, use an approved disposable local project to:

1. Apply the migration independently to two empty disposable local databases, once per database.
2. Generate TypeScript types and compare them with `src/lib/supabase/database.types.ts`.
3. Create two active organizations, two admins, and employees with assigned/unassigned projects; assert cross-organization and unassigned-project reads/writes return no rows.
4. Deactivate an organization and assert project/operational/master/access-request access stops, while its retained Super Admin can reactivate the organization.
5. Concurrently attempt to demote/delete the final two approved Super Admins and assert at least one remains.
6. Assert employees can insert only pending unresolved self-requests; only an active-organization Super Admin can resolve one; resolution does not create project membership.
7. Exercise every Super Admin master/configuration policy and every Employee operational-entry policy. Assert employees cannot mutate projects, memberships, masters, definitions, or audit events.
8. Test all cross-project foreign keys, immutable tenant/project identity columns, uniqueness rules, account numbering, store quantity checks, issue resolution behavior, and restrictive deletes.
9. Run simultaneous material receipts/consumption/corrections and assert the private atomic balance always equals the transaction sum and never becomes negative.
10. Test Custom Tracking typed values, one value/date, inactive inserts, inactive corrections, blocked client deletion, permanent definition history locks, and dashboard numeric sums.
11. Confirm redacted before/after audit events are created for tenancy and domain mutations and cannot be inserted, changed, or deleted by authenticated clients.

## Deliberately deferred

- Replacing `Repository`, `AuthRepository`, StoreProvider, localStorage, current login/signup, demo credentials, UI queries, forms, routes, or dashboard calculations.
- Applying this migration to any local or remote Supabase project.
- Organization bootstrap, invitations, Supabase Auth signup/approval, session refresh proxy/middleware, and password migration.
- A minimal project-directory RPC for requesting access without exposing unassigned project details.
- Browser-data upload/cutover, dual-write, reconciliation, rollback, and JSON-backup compatibility with server data.
- Private Storage buckets and signed media access.
- Realtime, offline conflict handling, device sync, and production observability.
- Purchase requests, subscriptions, payment processing, pricing tables, and checkout.
- External immutable audit-log archival and formal retention policy.

## Recommended next phase

Phase 2 should first validate this migration in an approved disposable local Supabase environment, run the critical RLS/concurrency scenarios above, and regenerate the hand-maintained database types. Only after that verification should Phase 2 implement trusted organization/auth onboarding and connect one low-risk read path behind an explicit migration/cutover plan; the browser repository should remain the active source until reconciliation and rollback are proven.
