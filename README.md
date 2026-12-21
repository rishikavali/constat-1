# ConStat — Construction Operations Tracker

A V1 beta built with Next.js App Router, TypeScript, Supabase Auth/PostgreSQL, React Hook Form, Zod, Lucide, and Recharts. Registered accounts, companies, memberships and projects use Supabase with Row Level Security. Registered operational modules use Supabase; demo accounts remain browser-local. Fourteen migrations are applied to `constat-staging`, and the separate staging app has independent ₹2,999/month Test Mode site subscriptions. New sites stay locked until verified settlement. Existing free access is preserved.

## Run locally

```sh
npm ci
npm run dev
```

Open http://localhost:3000. If occupied: `npm run dev -- --port 3001`.

## Cloudflare staging

See [the staging Worker setup](docs/cloudflare-staging.md) for the local Workers preview, deployments from main and payment job checks.

## Verification

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

The end-to-end suite expects a running local server at port 3000 and Playwright Chromium. Cloud tests must point both the application and test client at disposable local Supabase; never run them against staging. At the Phase 5 local review checkpoint, SQL/RLS tests passed **219 assertions across 5 files**, focused remaining-operations unit tests **11/11**, focused Phase 5 Chromium **1/1**, and the earlier full Chromium suite **19/19**. A focused private-media Storage API cleanup test passed **1/1**, including the two-user first-attachment forgery regression; the full Chromium suite was not rerun for that change. Full Vitest passed **76/76**, TypeScript and ESLint passed, local schema lint found no errors, and the production build passed with `npm run build -- --webpack` before this media-only correction. The default Turbopack build hit a local port-binding panic. A real private JPEG upload/read and cross-project denial were also verified locally. Recreating compatible local Storage currently requires the temporary official Supabase CLI beta/runtime; global stable CLI `2.117.0` produced a local Storage incompatibility.

## Pages

- `/`: public construction landing page
- `/login`, `/signup`: Supabase email/password account workflows plus the explicit local demo login
- `/onboarding/company`: atomic first-company setup or verified-email Employee invitation claim
- `/buy`: ₹25,999 setup summary and low-friction request form
- `/buy/payment`: clearly labeled demo card, OTP and receipt flow
- `/dashboard`: authorized project dashboard, date filters, operational summaries and charts, material stock
- `/users`: Super Admin approvals, employees, site grants/revocations and requests
- `/purchase-requests`: retired URL that redirects to the dashboard
- `/my-sites`: assigned sites, available site names and access requests
- `/diesel`: diesel entry, required meter photo, filtering and machine summaries
- `/machinery`: project machinery registry
- `/employees`: technical employee registry
- `/attendance`: daily bulk technical attendance, historical viewing and clear-day action
- `/labour`: one labour headcount per project and date
- `/materials`: receipts and consumption transactions
- `/inventory`: calculated received, consumed and available stock by material
- `/projects`: company and project management and selection
- `/work`, `/stores`, `/accounts`, `/issues`, `/custom-tracking`: daily work, stores, costs, site issues, and site-specific metrics
- `/steel`, `/concrete`: material consumption views
- `/data`: site reports and exports, plus browser backup, sample data and reset for demo Super Admins

## Data architecture

`src/lib/models.ts` holds typed models and centralized Zod schemas. Demo records use `src/lib/repository.ts` and its browser `StorageAdapter`. Registered operational routes read and write Supabase through `src/components/store.tsx` and module-specific clients; PostgreSQL RLS and constraints enforce access and integrity. The store exposes only cloud rows for the selected organization and project to registered routes. Failed cloud reads show an error and retry, never browser records or a confirmed zero.

All operational views are scoped by project ID. The demo repository preserves its existing deletion and import behavior. Registered project records are protected by tenant and project foreign keys, RLS, audit triggers, and history-safe deletion rules. Technical employees with attendance history are deactivated rather than hard-deleted; whole-day attendance saves are atomic.

`src/lib/statistics.ts` derives all totals from records. Diesel total cost and material units are derived rather than stored redundantly. Multi-day attendance and workforce totals are person-days, explicitly labeled. Attendance percentage is present / marked employees; unmarked employees remain visible. Dashboard material stock is current stock across all dates and is labeled independently of the activity date filter. Stock checks enforce total recorded balance, not an accounting ledger of historical running balances.

`src/lib/format.ts` uses local calendar `YYYY-MM-DD` dates with noon parsing to avoid UTC day shifts, and Indian rupee/number formatting.

## Local storage and photos

The demo database is a versioned JSON document under `constat.database.v1` in localStorage. It survives refresh but belongs to this browser and origin. Tabs listen for storage changes. Existing browser-local history is preserved but not automatically imported into registered cloud projects. The registered `/data` page does not present browser JSON as a complete cloud backup.

`src/lib/images.ts` accepts JPEG, PNG, or WebP up to 25 MB, resizes to a maximum dimension of 1200 pixels, and encodes compressed JPEG. Demo images remain in browser JSON backups. Registered diesel, account, and issue photos use private, project-scoped Supabase Storage; the bucket and its policies are on staging. A separate staging application is deployed; production validation has not occurred.

## Sample data and reset

`src/lib/seed.ts` is the single demo-data source. It seeds one company and project, three machines, six employees, seven days of activity, and four materials. Dates are relative to the day the sample loads. Demo meter images are clearly labeled illustrations. Sample data is loaded only when the database key has never been initialized. An intentional reset persists an empty database and stays empty after refresh.

Open Settings → Data Management to export reports for the selected site. The report selector follows your record-view permissions. Demo Super Admins can also download a browser JSON backup, import it, load sample data, or reset. Replacements require confirmation.

## Supabase runtime boundary

Supabase owns registered identity, company/project access, and—within the current local Phase 5 work—every registered operational route and dependent dashboard view. Demo accounts continue to use the isolated browser repository. Historical browser records remain preserved but are not uploaded or used as cloud fallback. Realtime collaboration and offline conflict handling remain deferred. See [Phase 2 architecture](docs/supabase-phase2.md), [Phase 5 Daily Work](docs/supabase-phase5-daily-work.md), [remaining Phase 5 operations](docs/supabase-phase5-remaining-operations.md), and the [database schema](docs/supabase-schema.md).

## Deployment status

All fourteen migrations through `20260930000300_live_billing_boundary.sql` are on `constat-staging`. The separate staging app is deployed and hosted Employee onboarding, North-only access, and deactivation were checked with a disposable account. On 2026-09-29, North's durable quantity-1 subscription, captured ₹2,999, paid invoice and signed charge evidence were freshly verified and settled once. A repeated reconciliation left exactly one bounded entitlement and settlement receipt, without another payment. North and South remain free-access sites. One newly created staging test site is pending and its dashboard is locked; its checkout is deferred until the consolidated final session. The earlier localhost payment lacked a durable site selection and is not credited. See [the evidence backend](docs/razorpay-test-backend.md) and [per-site rules, results and limits](docs/razorpay-test-entitlements.md). Real renewals, failed renewals, cancellation/refund delivery and UPI recurrence are not end-to-end verified. Customer production projects and the owner of the `constat.in` mapping have not been established; staging must not be repurposed as production. Live billing remains disabled. Browser-local history requires a separate import plan; the demo JSON backup is not a cloud migration tool.

The release patch adds customer subscription management and independently verified missed-webhook recovery in migration 12, applied to disposable localhost and `constat-staging`. Migrations 13–14 and the [separate disabled Live adapter / ended-subscription replacement](docs/live-billing-and-replacement.md) are also applied to both; Live remains off. No Live payment or new real checkout was made during this work. The application rollout and scheduler verification are tracked separately in the release record. Policy pages are clearly labeled drafts; legal operator/contact/refund/retention details are unresolved. See [release readiness, exact validation evidence and the one final-session plan](docs/production-release.md). Test payment history must never be reused as Live billing by replacing keys or switching the database mode.

## Expanded V1 modules

The local beta includes `/stores` (owned equipment and daily usage), `/work` (activity types and work logs), `/accounts` (expenses, receipts and configurable categories), `/issues` (reporting and resolution), `/steel` (a filtered view of the shared material ledger), and `/concrete` (consumption by area). They support project-scoped creation, viewing, and correction; deletion follows each record's history safeguards. Dashboard operation totals and breakdowns come from these records.

- **Stores:** marking equipment used does not reduce owned quantity. One usage record per item/date; quantities cannot exceed ownership. Referenced items can be deactivated but not deleted. Reducing ownership below an existing recorded usage quantity is rejected.
- **Steel:** new consumption requires Foundation, Structural, or Super Structural. Entries share the material transaction collection and reduce its stock.
- **Accounts:** `SITE-0001`-style numbers are generated per project. A persisted project counter prevents reusing deleted numbers. Accounts are entered independently; recording diesel or a material receipt does not automatically add an account entry or double-count expenses.
- **Issues:** resolution dates are set when resolved, and cleared when reopened. Related machines/items must belong to the project.
- **Work:** quantities are optional; measured totals are grouped by activity and unit to avoid adding unlike units. The demo seeds defaults. Registered project administrators can load Earthwork, Blasting, and account-category defaults from their configuration tabs or create their own.
- **Roles:** derive from the selected organization membership. Supabase RLS enforces company and project access; approved employees receive only assigned projects, while Super Admins can configure their organization. The current local Phase 5 implementation uses that boundary for all registered operational records.

### Saved-data compatibility

The browser JSON database schema is version 3; the product remains V1 beta. The existing storage key is retained. `src/lib/migrations.ts` reads earlier backups and saved data without deleting records. Historical diesel entries without a bill are marked as missing, and historical steel consumption without an area is marked unclassified. Editing those records requires completing the newly required fields. No historical photo or area is invented. Browser history is not automatically imported into Supabase.

A shared `PhotoUpload` component compresses meter photos, diesel bills, optional account receipts, and optional issue photos. Both meter and bill photos are required for new diesel entries. Demo backups include their stored images; registered photos use private project-scoped Storage in the local Phase 5 implementation. `src/lib/seed.ts` remains the only sample-data source, with clearly labeled meter and receipt illustrations.

## Login and account testing

| Role        | Email / username                   | Password     |
| ----------- | ---------------------------------- | ------------ |
| Super Admin | admin@constat.in / superadmin      | Admin@123    |
| Employee    | employee@constat.in / siteemployee | Employee@123 |

The two listed accounts open the isolated local demo and never create Supabase users. A registered account uses email/password Supabase Auth. A new account may create a company and become its Super Admin, or claim an email-bound Employee invitation after confirmation. The Super Admin approves the pending Employee and assigns active company projects together in User Management. See [Employee onboarding](docs/employee-onboarding.md) for the local flow and release boundary.

Registered credentials and sessions remain in Supabase Auth; company and project access is enforced by PostgreSQL RLS. The local demo accounts, memberships and requests still use `constat.accounts.v1` and `constat.session.v1`. The local Phase 5 implementation stores all registered operational records in Supabase. Earlier browser-local history remains in its prior namespace without automatic import or cloud fallback.

Legacy purchase intent submissions remain stored separately under `constat.purchase-requests.v1`. `/buy` records the customer's essential contact details, then `/buy/payment` runs a clearly labeled card and OTP simulation before storing only the safe payment status and generated reference. Card number, CVV and OTP are never persisted or exported. The old Purchase Requests inbox is retired; visiting its URL redirects to the dashboard. This demo does not charge money, send email/SMS or send data across devices.

Public crane/building asset notes: [ATTRIBUTION.md](public/images/landing/ATTRIBUTION.md). Animation respects reduced motion.
