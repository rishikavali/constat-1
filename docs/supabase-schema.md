# ConStat Supabase schema — Phase 1

## Scope and source of truth

This design is based on the implemented browser-local application as of browser database version `3` and auth database version `1`. Phase 1 added the core SQL schema, RLS design and before/after audit history. During Phase 2, both migrations were executed against a fresh local Supabase database and the TypeScript database types were generated from that applied schema. Authenticated Machinery and Daily Work are Supabase-backed on staging. The remaining Phase 5 operational modules and dependent dashboard views are now Supabase-backed in the local application only. Registered `/data` no longer offers an incomplete browser JSON export; demo JSON tools remain local.

The browser stores retained alongside the authenticated cutover are:

- `constat.database.v1`: operational `Database` object, currently schema version `3`. Its operational arrays remain authoritative only for demo mode; authenticated operational routes ignore historical local rows.
- `constat.accounts.v1`: local demo users, project memberships, and access requests, schema version `1`.
- `constat.session.v1`: the current local demo user ID.
- `constat.workspace.v1`: selected company/project preference.
- `constat.purchase-requests.v1`: purchase/payment-presentation records. This is intentionally excluded from the Supabase schema in this phase.

The Phase 1 SQL migration is `supabase/migrations/20260919000100_initial_constat_schema.sql`. Phase 2 adds `supabase/migrations/20260921000100_auth_workspace.sql` without rewriting Phase 1. The additive `supabase/migrations/20260924000100_harden_data_api_privileges.sql` rebuilds the Data API grants around connected workflows. Phase 5 adds `supabase/migrations/20260924000200_phase5_daily_work.sql` and `supabase/migrations/20260925000100_phase5_remaining_operations.sql`. The sixth migration, `supabase/migrations/20260926000100_employee_onboarding.sql`, adds Employee invitations and approval. The seventh and eighth migrations add Employee deactivation and the company-billing draft. The ninth, `supabase/migrations/20260926000400_company_billing_settlement_foundation.sql`, adds a service-role-only settlement boundary. Migrations 10 and 11 add signed Test Mode evidence and independent single-site entitlements; all eleven are on `constat-staging` (current details below). The schema uses PostgreSQL’s standard `gen_random_uuid()` on the Supabase-supported PostgreSQL version and does not assume that `pgcrypto` was installed into a particular extension schema.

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

`profiles.id` is a foreign key to `auth.users.id`. Email and password credentials remain in Supabase Auth; `profiles` stores only application profile fields. The schema permits memberships in more than one organization, but the new self-service Employee invitation claim intentionally requires that the account have no existing company membership:

- An approved `super_admin` organization membership grants access to every project in that organization.
- An approved `employee` organization membership is necessary but not sufficient for project data. The employee also needs an active `project_membership`.
- Project access requests preserve the current pending/approved/rejected workflow.
- Operational access additionally requires the organization itself to be active. An inactive organization exposes no projects or operational records. Its approved Super Admin may still read and update the organization row and manage memberships so the contractor account can be safely restored.

The browser app currently treats a Super Admin as global across all local companies. During a later import, that user must receive a Super Admin membership in each imported organization. Employees must receive an organization membership for every organization containing an assigned project, plus their current project memberships.

Organization provisioning/bootstrap is not exposed through an ordinary authenticated RLS insert policy. The existing guarded RPC creates the organization and first Super Admin membership atomically. The local Employee-onboarding RPC requires a confirmed email matching an unexpired, company-issued code; it creates only a pending Employee membership, then a separate company Super Admin RPC approves it and assigns active same-company projects atomically. Both the invite claim and company creation use the same per-user transaction lock, so they cannot race into two memberships. A serialized membership trigger prevents the last approved Super Admin from being deleted, demoted, or moved to a non-approved state, including under concurrent requests. See [Employee onboarding](employee-onboarding.md).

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
| Profile | Super Admin | Self and members of active administered orgs | Auth trigger/idempotent RPC only | Own profile only | No | No |
| Profile | Employee | Self | Auth trigger/idempotent RPC only | Own profile only | No | No |
| Organization membership | Super Admin | Organization members | Pending Employee creation via verified invite only | Approve pending Employee through guarded RPC; existing administrative protections remain | Yes, except last approved Super Admin | Only when unreferenced and not the last approved Super Admin |
| Organization membership | Employee | Own membership | No | No | No | No |
| Employee invitation | Super Admin | Own active company | Via guarded email-bound RPC | Expiry/acceptance through guarded RPCs only | No | No browser grant |
| Employee invitation | Employee | No direct table access | Claim matching code via guarded RPC | No | No | No |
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

### Data API grant boundary

RLS policies describe the row-level contract for the complete schema, but a
table is reachable from the browser only when it also has an explicit Data API
grant. The first four migrations establish this baseline matrix:

| Table | Authenticated table privileges | Current use |
| --- | --- | --- |
| `profiles` | `SELECT` | Load the signed-in profile and visible member names |
| `organizations` | `SELECT` | Load organizations visible through RLS |
| `organization_memberships` | `SELECT` | Resolve company role and visible members |
| `projects` | `SELECT`, `INSERT` | Load accessible projects and let a Super Admin create one |
| `project_memberships` | `SELECT`, `INSERT`, `UPDATE` | Load and change employee project assignments |
| `machines` | `SELECT`, `INSERT`, `UPDATE`, `DELETE` | Complete authenticated Machinery workflow |
| `work_activities` | `SELECT`, `INSERT`, `UPDATE`, `DELETE` | Read project activities; RLS limits configuration to Super Admins |
| `work_logs` | `SELECT`, `INSERT`, `UPDATE`, `DELETE` | Complete authenticated Daily Work entry workflow |

The fifth migration adds `SELECT`, `INSERT`, `UPDATE`, and
`DELETE` for technical employees, labour, material transactions, store items
and usage, concrete, account categories and entries, diesel logs, issues, and
Custom Tracking definitions. Technical attendance receives `SELECT` and
`DELETE`; the authorized whole-day save RPC performs atomic inserts and
updates. Custom Tracking entries receive `SELECT`, `INSERT`, and `UPDATE`,
without hard-delete access. The attendance-save and account-category
initializer RPCs are executable by `authenticated` only. The sixth migration
adds the `employee_invitations` table with `SELECT` for authenticated company
Super Admins under RLS; it grants no browser insert, update or delete on that
table. Only authenticated users may execute the three guarded invitation,
claim and approval RPCs. No ordinary client receives direct membership insert
or update privileges from this migration.

`anon` has no application-table privilege. The existing owner/profile RPCs,
the guarded Daily Work initializer, the two Phase 5 operational RPCs, and the
three local Employee-onboarding RPCs,
and six private RLS helpers retain explicit `authenticated` execution; other
private functions are not directly executable. `service_role` receives
explicit ordinary DML access for server-only administration and is never used
by client code.

The hardening migration revokes all current table privileges from `anon` and
`authenticated` before applying this matrix. It also revokes automatic future
table, sequence, and function grants for those browser roles. Every future
Supabase-backed module must grant only the operations introduced by its own
migration. Supabase-managed internal roles and `service_role` defaults are not
revoked. RLS remains required even for a table with an explicit grant.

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

Demo browser data embeds meter, bill, account, and issue images as data URLs up to 450,000 characters. The fifth migration creates the private `constat-private-media` bucket for registered records, limited to normalized JPEG objects of at most 1 MiB. Storage RLS restricts reads and uploads to accessible projects. A newly attached photo on record creation or correction must be an existing object in that bucket owned by the authenticated uploader; unchanged photos remain valid during another authorized user's edits. Storage RLS denies deletion while any operational row references the path. An unattached object is removable by its uploader or by the authorized user whose record edit/deletion detached it; the latter permission is bound to the Storage object ID and path in a private trigger-written authorization, not a client grant. A later upload reusing the path cannot inherit it, and another user's unrelated unattached upload remains protected. Record-ID updates also revalidate photo paths. Failed uploads are cleaned up, with scoped retry for later cleanup failures; authorization rows are retained pending a future pruning design. Browser-local history photos are not uploaded automatically. The bucket and policies were reported deployed to staging in the prior Phase 5 migration release; this Employee-onboarding task did not re-test them.

## Local migration and policy validation

Nine migrations apply to a fresh disposable local Supabase database. The complete local pgTAP suite passed **381 assertions across nine files**, and local schema lint found no errors. `supabase/tests/data_api_grants.test.sql` verifies anonymous denial, minimum grants, and RLS on all **27** application tables. The settlement tests exercise the actual operational RLS gate, amount and recurring-authorization checks, idempotency, out-of-order renewal, cancellation, failure, expiry, and rollback of rejected events using simulated provider facts. All nine migrations are on staging; the simulated settlement tests ran locally, not against hosted payment records. The database TypeScript definitions include manually written additions and should be regenerated from an applied schema before production.

The broader Phase 1 integrity cases—organization deactivation, concurrent final-admin protection, request transitions, material balance concurrency, Custom Tracking history, and audit redaction—remain documented in the original Phase 1 verification history and should stay in the regression plan whenever the schema changes.

## Phase 3 Machinery cutover

Authenticated accounts now use `public.machines` as the authoritative
Machinery source. The client explicitly filters by the selected organization
and project, while RLS remains authoritative. The old browser collection is not
uploaded, removed or used as fallback. Demo accounts retain the original local
workflow and isolated demo namespace. No schema migration was needed because
the Phase 1 table, policies, foreign keys, immutability trigger and audit
triggers already matched the implemented permission and history rules.

## Phase 5 Daily Work cutover

The original roadmap still has six phases. Phase 4 real-world testing is
deferred, not completed. Daily Work is the first module within Phase 5.
Authenticated accounts use `work_activities` and `work_logs` exclusively;
demo accounts retain the local workflow. Existing browser history remains
unchanged but is not uploaded, merged or used as fallback. The selected
project's cloud rows replace local work arrays at the application selector
boundary, so dashboard totals and recent-work lists cannot double-count them.
See `docs/supabase-phase5-daily-work.md` for the complete runtime and permission
boundary and focused staging smoke-test record. Subsequent focused hosted
Employee restrictions and North/South isolation checks were performed with
designated staging test identities; the separate staging app is deployed,
but no production validation has occurred. Daily Work was the first module within
Phase 5. The remaining operational modules are implemented locally; see
`docs/supabase-phase5-remaining-operations.md`.

## Phase 5 remaining operations

The fifth migration opens only the required Data API operations, adds the
atomic technical-attendance and account-category RPCs, and creates private
project-scoped media Storage. The local client uses Supabase exclusively for
Workforce, Custom Tracking, Materials, Stores, Concrete, Diesel, Accounts and
Issues. Dashboard domains distinguish loading, failed, and confirmed-empty
cloud results independently, with retry. On project switching, previous rows
are hidden before replacement requests finish. Demo mode retains local data.
Browser-local history is preserved without automatic import or cloud fallback.
The first twelve migrations are applied to staging. Migrations 13–14 are local
only; see the mode-separation and replacement section below. The staging application
includes migration 12's recovery/management code; scheduler verification is
tracked in the release record. Existing free projects keep their access; new paid
sites use the per-site verified-period gate described below.

## Deliberately deferred

- Customer-production deployment and validation. The separate staging app,
  Employee onboarding and disposable-Employee deactivation were already tested.
- A minimal project-directory RPC for requesting access without exposing unassigned project details.
- Browser-data upload/cutover, dual-write, reconciliation, rollback, and JSON-backup compatibility with server data.
- Historical media import, orphan reconciliation beyond browser retry, and
  production media verification.
- Realtime, offline conflict handling, device sync, and production observability.
- Purchase requests and Live Mode activation. A separate disabled Live adapter
  and ledger are implemented locally; real Live operation is not verified or
  enabled. Test Mode per-site checkout and
  settlement exist; the new-site hosted payment/access check, real renewal,
  cancellation/refund delivery and recovery need the verification described in
  [per-site billing](razorpay-test-entitlements.md). No browser may mark a site
  paid. Existing free sites remain free; new paid sites require a verified
  current interval through operational/Storage RLS.
- External immutable audit-log archival and formal retention policy.

## Recommended next phase

### Evidence-only Test Mode backend (tenth migration)

`20260928000100_razorpay_test_backend.sql` adds four backend-only RLS tables:
`razorpay_test_subscriptions` (immutable company/admin/site snapshot and unique
provider binding), `razorpay_test_subscription_sites` (project-scoped foreign
keys), `razorpay_test_webhook_events` (sanitized event ID/hash and processing
result), and `razorpay_test_charges` (independently verified captured invoices).
No browser grants or new row access are introduced. Service-role SELECT and
four fixed-search-path mutation RPCs are the only new privileges. This does not
settle company billing, activate sites, backfill the earlier probe, or change
any existing RLS access gate. All first nine migrations remain unchanged; the
tenth was applied to `constat-staging` on 2026-09-28. Its backend is deployed
to the separate staging app. On 2026-09-29, both hosted Test Mode checkout flags
were enabled and the user's North checkout produced verified signed charge
evidence. Migration 11 subsequently added per-site settlement. See
[backend boundary and evidence](razorpay-test-backend.md).

### Test Mode site entitlements (eleventh migration, staging applied)

`20260929000100_razorpay_test_entitlements.sql` adds the backend-only RLS ledger
`razorpay_test_entitlement_periods`, composite charge/link/company foreign keys,
audited finite invoice intervals and monotonic refund-review state. The new
service-only `settle_razorpay_test_charge` atomically writes a payment receipt,
paid selections and bounded single-site periods only after durable signed evidence
and fresh provider checks agree. `project_test_entitlement_status` reveals only
an already-authorized project's effective paid status and bounded period.
Each checkout has exactly one immutable site, quantity 1, and its own billing
period. The company-unique reservation constraint becomes a site-unique index;
the old aggregate reservation and cutover writers are no longer browser/server
workflows. Existing projects retain `requires_payment=false`; ordinary clients
can only create new `requires_payment=true` projects and cannot change that
mode. `create_pending_paid_site` is idempotent and Super-Admin-only.
The existing operational/Storage RLS gate now requires a finite unrefunded paid
interval for these new sites. Legacy/free sites remain accessible. Company-wide
period/counter drafts are not the per-site source of truth. No data backfill or
migration-time settlement occurs.
This migration was applied to staging on 2026-09-29; app commit `262f84f` reached
Ready. North's already captured payment was reconciled idempotently. New-site
hosted checkout/access verification still needs the user's Test Mode payment.
See [complete rules, limitations and rollout](razorpay-test-entitlements.md).

The shared-renewal/increased-quantity model is superseded by independent
single-site subscriptions. Before customer production billing, review the server-side payment and
entitlement migration separately. Historical browser data needs a separate
import and rollback plan.

### Recovery and customer management (twelfth migration, staging applied)

`20260930000100_site_billing_recovery.sql` adds
`razorpay_test_api_recoveries` and `razorpay_test_subscription_management`.
Both have RLS, no anonymous/authenticated grants, service-role SELECT only,
UUID audit identities and restrictive company/link foreign keys. Recovery
receipts are separate from signed webhook receipts. `first_event_id` on a charge
is nullable only to represent that distinct provenance.

The service-only recovery RPC inserts charge evidence and its recovery receipt,
then settles in the same transaction; binding/amount/period failures roll back
everything. Existing settlement gains only an alternative trusted provenance
check and retains its monotonic refunds, company lock and exact-site periods.
There is no migration-time settlement or change to existing free access.

Service-only cancellation request/finish RPCs retain the verified Super Admin
actor and uncertain outcomes without a duplicate provider POST. Reconciliation
claim/finish RPCs provide expiring UUID-fenced leases and bounded page cursors;
the due-work RPC yields at most three active-company subscriptions. Every new
SECURITY DEFINER has a fixed empty search path and denies browser execution.
Audit snapshots contain management/recovery facts, not provider secrets; system
actions can have a null audit actor. See the [per-site rules](razorpay-test-entitlements.md).

### Replacement and isolated Live ledger (migrations 13–14, local only)

`20260930000200_subscription_replacement.sql` adds terminal verification,
`superseded_at` and a unique predecessor FK to the Test subscription link. A
partial unique index permits only one current reservation per site. Company-
locked service-only replacement validates fresh ended-provider facts and refuses
unexpired stored periods. It retains old links/entries and audits link changes.
The period trigger rejects cross-generation overlaps and a superseded mandate
funding new time. There is no migration-time payment or access change.

`20260930000300_live_billing_boundary.sql` adds seven separately keyed Live tables:
`razorpay_live_subscriptions`, `razorpay_live_subscription_sites`,
`razorpay_live_webhook_events`, `razorpay_live_charges`,
`razorpay_live_entitlement_periods`, `razorpay_live_api_recoveries`, and
`razorpay_live_subscription_management`. All have RLS, no anon/authenticated table
privileges and service SELECT only. Mutation/recovery RPCs are fixed-path and
service-only; `create_pending_live_paid_site` is an authenticated admin-authorized
RPC and `project_live_entitlement_status` is caller/project-scoped. Browser
success still cannot mutate entitlements. Audit coverage includes subscriptions,
periods, management and recovery; system audit actors may be null, with admin
attribution retained in links and cancellation/replacement facts.

Private `billing_deployment_mode` is owner-managed, defaults Test, and has no
browser/service privileges. Ledger write triggers reject mode confusion.
Operational/Storage RLS chooses only the matching mode's ledger while retaining
free-site access and project membership restrictions. An owner mode-change guard
refuses databases with payment history; staging must never be converted to Live.
`billing_runtime_mode` returns only the mode to authenticated/server callers.
The handwritten Test/Live types include the new columns, nullable history and
FK relationships; regenerate them from an approved applied schema before launch.
Both migrations have only been applied locally. See
[complete rules and limits](live-billing-and-replacement.md).
