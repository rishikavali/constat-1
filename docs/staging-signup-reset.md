# Staging signup recovery and reset

Use **Continue signup** on [staging](https://constat-staging.yadavrishik22.workers.dev/subscribe) first. Open the single-use email link in a signed-out window within 15 minutes. Resume an unpaid checkout, finish setup, resend confirmation or sign in to the existing site. A deleted login with a claimed site requires review. Deleting Auth alone never releases the address.

## Preview before any change

Run from the repository root in a private terminal with the Supabase CLI signed in as a project administrator. Keep customer data out of logs, tickets and screenshots. The CLI checks the linked project and explicitly targets `ckyhjqyswmswewmkwcnb`. The private database functions also require the postgres role, Test Mode and the staging Vault origin.

```sh
npm run staging:signup -- preview tester@example.test
```

Review the normalized email, current or deleted account ID, memberships, checkout, subscription, original invoice and payment, company, site, member and admin counts and only-admin flag. Null site IDs indicate proposed details. The billing status comes from the last saved evidence. Compare IDs with Razorpay **Test Mode** and inspect the current mandate, invoices, captured payments and paid-through date. Stop on mismatches, shared resources, missing bindings, active sites or an orphaned workspace. A missing Auth user and no open checkout need no reset.

## Close only with explicit approval

1. Present the preview and exact proposed effects to the owner. Record separate approval for each cancellation, deletion or site change by ID. Release approval grants none of these. The CLI cannot cancel, refund, delete, transfer ownership or change a site.
2. For an approved cancellation use the existing Test Mode cancellation flow for that exact subscription. Wait for the terminal state and every paid period to end. Preserve invoices, payments, charge records, provider links, Auth history and audit entries. A pending cancellation or closed checkout window is insufficient.
3. For a separately approved Auth deletion verify the user ID again and use Supabase Auth administration for that single ID. Never remove the only admin from a workspace. Resolve ownership, active sites and dependencies separately before retrying. A claimed signup requires a completed, unshared site with its historical billing records intact. Repeat the preview after each change.
4. For an intentionally closed, eligible test signup, supply the matching `RAZORPAY_TEST_KEY_ID` and `RAZORPAY_TEST_KEY_SECRET` from a private secret manager to the operator process. Keep them out of command arguments and files. Run the command below, review the fresh preview and enter the approval reference and the exact displayed release phrase. The tool checks Razorpay using GET requests only and refuses incomplete or stale history.

```sh
npm run staging:signup -- release tester@example.test
npm run staging:signup -- preview tester@example.test
```

Confirm there is no current checkout or login and the prior release count increased. If interrupted, preview before retrying. The release transaction archives the original checkout, invalidates recovery links and records the snapshot, terminal evidence and approval reference in `private.staging_signup_releases`. The next signup receives new IDs and no old workspace access. Leave that signup to the tester.
