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
project-scoped reads, uploads, and cleanup. Database triggers validate that a
saved photo path belongs to its organization, project, record type, and record.
Uploads that fail during a multi-photo save are cleaned up; failed later
cleanup is queued for scoped retry. The browser never receives a service-role
key. Diesel photos do not create Site Account entries automatically.

## Local verification recorded for this checkpoint

- SQL/RLS: **182 assertions across 5 files passed** on disposable local
  Supabase. This covers grants, roles, tenant/project isolation, attendance
  atomicity, inventory and numbering, Custom Tracking history, and media
  policy access.
- Focused new unit tests: **10/10 passed**.
- Focused Phase 5 Playwright Chromium flow: **1/1 passed**.
- Full Playwright Chromium suite: **19/19 passed**.
- A real normalized JPEG was uploaded, read through authorized private
  Storage access, denied to a different project, and cleaned up locally.

The local Storage runtime was compatible with the temporary official Supabase
CLI beta (`2.118.0-beta.90`, Storage API `v1.77.5`). Recreating local Storage
with global stable CLI `2.117.0` produced a Storage incompatibility. Use the
compatible official beta CLI/runtime for local recreation until a stable
release resolves that mismatch; do not patch Supabase-owned Storage schema.

The full local code gate also passed: Vitest **75/75 across 12 files**,
TypeScript typecheck, ESLint, warning-level local schema lint with no findings,
and the production build using Next.js's supported Webpack fallback. The
default Turbopack build failed in this environment when its CSS worker could
not bind a local port; the Webpack build compiled and generated all routes.
After the Machinery project-scope correction, focused Phase 5 and Machinery
browser regressions each passed 1/1. `git diff --check` passed.

The new migration is **not applied to `constat-staging`**. The application
changes are local-only, not pushed, and not deployed. The recorded browser,
SQL, and build results are local validation, not hosted verification.

## Remaining limits

- Browser-local history needs an explicit, validated import and rollback path.
- The new migration and application require staging review and deployment
  before registered staging users can use these modules.
- Staging employee permissions, media flows, and production behavior remain
  unverified.
- Realtime and offline conflict handling remain outside this cutover.
