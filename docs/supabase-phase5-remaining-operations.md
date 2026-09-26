# ConStat Phase 5: remaining operations (local review)

Daily Work was the first Phase 5 module. Workforce, Custom Tracking,
Materials, Costs and Diesel, Reports / Issues, and their dashboard views are
now implemented locally for registered accounts. The original roadmap remains
six phases; Phase 4 real-world testing is deferred. This local implementation
does not mean a staging or production cutover has occurred.

## Runtime source of truth

| Registered route | Cloud source |
| --- | --- |
| `/machinery` | `machines` |
| `/work` | `work_activities`, `work_logs` |
| `/employees`, `/attendance`, `/labour` | `technical_employees`, `technical_attendance`, `labour_attendance` |
| `/custom-tracking` | `custom_tracking_definitions`, `custom_tracking_entries` |
| `/materials`, `/inventory`, `/steel` | `material_transactions` and derived stock |
| `/stores`, `/concrete` | `store_items`, `store_usage`, `concrete_consumption` |
| `/diesel`, `/accounts` | `diesel_logs`, `account_categories`, `account_entries`; Diesel also reads cloud `machines` |
| `/issues` | `site_issues`; related machines and store items come from the same selected cloud project |
| `/dashboard` | Project-scoped cloud data from the domains above and Daily Work; each domain loads and fails independently |
| `/data` | A cloud-data notice; incomplete browser JSON export/import and reset actions are unavailable |

Registered operational reads and writes use Supabase exclusively. The store
replaces every browser-local operational array with cloud rows scoped to the
selected organization and project. On a project switch, the old rows are
ineligible immediately, and late responses are rejected. A failed read shows
an error and retry instead of a confirmed-empty table or dashboard zero.
Dashboard domains remain independent so a failed domain does not hide
successful summaries. Demo accounts retain the browser-local repository and
JSON backup tools.

Browser-local history remains preserved in its existing storage namespace.
It is not automatically imported, merged, deleted, or used as a fallback for
registered accounts. Historical import and reconciliation need a separate
design and approval.

## Database and media boundary

`20260925000100_phase5_remaining_operations.sql` is a forward-only local
migration. It leaves the four migrations already on staging unchanged. It
adds Data API grants only for the newly connected operational tables:

- `SELECT`, `INSERT`, `UPDATE`, `DELETE` on technical employees, labour,
  material transactions, store items and usage, concrete, account categories
  and entries, diesel logs, issues, and Custom Tracking definitions;
- `SELECT`, `DELETE` on technical attendance, with atomic whole-day saves
  handled by the authorized `save_technical_attendance_day` RPC;
- `SELECT`, `INSERT`, `UPDATE` on Custom Tracking entries, retaining history
  without ordinary-client hard deletion; and
- execution of the authorized attendance-save and default-account-category
  initializer RPCs by `authenticated` only.

`anon` retains no application-table or private function access. Existing RLS,
tenant/project foreign keys, audit triggers, immutable scope, stock balance,
account numbering, and historical deletion restrictions remain active.
Super Admins configure master records; assigned employees can manage permitted
operational entries, including the existing delete and Clear day actions.

The migration creates the private `constat-private-media` Storage bucket for
normalized JPEGs, with a 1 MiB object limit. Storage policies authorize
project-scoped reads and uploads. A photo cannot be deleted while any diesel,
account, or issue record still references its path. Once unattached, the
uploader may clean up their own object; another project member cannot delete
that user's unrelated upload. On creation or photo correction, a newly
attached path must identify an existing object in this private bucket owned by
the signed-in uploader. This is checked by a database trigger, not a client-
supplied uploader ID. An unchanged photo remains valid when another authorized
user edits other fields. When an authorized user replaces a photo or
deletes its record, a private, non-client-readable trigger grants that actor
cleanup permission for the detached Storage object ID and path. A replacement
upload at the same path cannot inherit that permission. This also lets an employee finish
cleanup after editing a record whose photo was uploaded by another user.
Photo-path validation runs when the photo or record ID changes, so changing an
ID cannot strand an old-ID path. Failed uploads and later cleanup failures are
queued for scoped browser retry. Storage may return no API error even when RLS
deleted zero objects; the client clears only paths returned as actually deleted.
The private cleanup authorizations remain available for that actor's later
retry. Their eventual retention/pruning needs
a separate reconciliation design. The browser never receives a service-role
key. Diesel photos do not create Site Account entries automatically.

## Local verification recorded for this checkpoint

- SQL/RLS: **219 assertions across 5 files passed** on disposable local
  Supabase. This covers grants, roles, tenant/project isolation, attendance
  atomicity, inventory and numbering, Custom Tracking history, and media
  policy access, including attached-photo denial, first-attachment ownership
  for issues, diesel and accounts, and cross-user cleanup.
- Focused private Storage API cleanup test: **1/1 passed** using local
  authenticated clients and a real JPEG upload. It verified attached-photo
  denial, rejection of another user's unattached upload on issue creation or
  correction without granting cleanup access, project isolation, reused-path
  protection, and cleanup after an authorized editor detached or deleted the
  legitimately attached record.
- Focused remaining-operations unit tests: **11/11 passed**, including
  partial and RLS-denied cleanup responses.
- Focused Phase 5 Playwright Chromium flow: **1/1 passed**.
- Earlier full Playwright Chromium suite: **19/19 passed**; it was not rerun
  after the focused media-policy correction.
- A real normalized JPEG was uploaded, read through authorized private
  Storage access, denied to a different project, and cleaned up locally.

The local Storage runtime was compatible with the temporary official Supabase
CLI beta (`2.118.0-beta.90`, Storage API `v1.77.5`). Recreating local Storage
with global stable CLI `2.117.0` produced a Storage incompatibility. Use the
compatible official beta CLI/runtime for local recreation until a stable
release resolves that mismatch; do not patch Supabase-owned Storage schema.

The full local code gate also passed: Vitest **76/76 across 12 files**,
TypeScript typecheck, ESLint, warning-level local schema lint with no findings,
and the production build using Next.js's supported Webpack fallback. The
default Turbopack build failed in this environment when its CSS worker could
not bind a local port; the Webpack build compiled and generated all routes.
After the Machinery project-scope correction, focused Phase 5 and Machinery
browser regressions each passed 1/1. `git diff --check` passed.

At this earlier local checkpoint the fifth migration was pending. It has
since been applied to `constat-staging`, followed by migrations 6–8. The
application changes have not been pushed or deployed. The recorded browser,
SQL, and build results in this section are local validation, not hosted
verification; later focused hosted checks are documented in
[staging status](supabase-staging.md).

## Remaining limits

- Browser-local history needs an explicit, validated import and rollback path.
- The application still requires deployment before hosted users can use the
  newly committed module code from a hosted app origin.
- Later focused staging Employee and media checks passed with designated test
  identities; production behavior remains unverified.
- Private cleanup authorizations are not pruned automatically; future media
  reconciliation and retention work should address stale authorization rows.
- Realtime and offline conflict handling remain outside this cutover.
