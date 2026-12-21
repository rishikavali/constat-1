# Cloudflare staging

The only target in `wrangler.jsonc` is `constat-staging` on workers.dev.
Use the origin reported by Wrangler. No custom domain or production route
is configured. The Next.js proxy enforces the dashboard sign-in redirect.

## Local Workers preview

Use Node 24 and a checkout without Next.js dotenv files. OpenNext embeds
those files in generated output, including development and test files.
Export the staging project's `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` through the shell or build environment.
Use the publishable key for `ckyhjqyswmswewmkwcnb`. Keep runtime credentials
out of the build. Use ignored `.dev.vars` for local runtime bindings only.

```sh
npm ci
npm run preview:staging
```

Check the login form, the signed-out dashboard redirect and rejection of
unauthenticated billing requests on loopback. Use only an authorized staging identity
for signed-in checks. Never run the disposable E2E fixtures on staging.

## Release from main

The `deploy-staging` job in ConStat QA waits for both CI jobs, checks that the
commit is still the current main tip and records the SHA in the Worker version
message. Configure these GitHub **staging** environment secrets before setting
the repository variable `CONSTAT_STAGING_DEPLOY=true`.

- `STAGING_SUPABASE_PUBLISHABLE_KEY`
- `STAGING_CLOUDFLARE_ACCOUNT_ID`
- `STAGING_CLOUDFLARE_API_TOKEN` scoped to deploy Workers in the staging account

Use one deployment integration. Avoid a parallel Workers Builds trigger.
For a first deployment from a clean main checkout, verify the Wrangler account,
the existing Worker and all schedules first. Run `npm run deploy:staging -- --message "$(git rev-parse HEAD)"`.
Keep `SUPABASE_SERVICE_ROLE_KEY` in the staging Worker's secret bindings for
server-only operations. Verify the deployed version message and the workers.dev
origin, then check sign-in and the dashboard. The mobile API remains the
Supabase Edge Function configured in `mobile/staging.json`.

## Cutover

After the URL works, update the staging Auth Site URL and callback allowlist
as described in [Supabase staging](supabase-staging.md). Retain other approved
redirects. Set `EXPO_PUBLIC_CONSTAT_WEBSITE_ORIGIN` in the EAS preview environment
and the local OTA publisher's environment. Installed apps need a new bundle.

The staging Worker accepts Razorpay Test Mode webhooks and runs daily recovery.
Keep the Test Mode API credentials, plan, webhook signing secret and separate
reconciliation bearer in encrypted runtime bindings. Follow the
[reconciliation checklist](razorpay-test-entitlements.md#cloudflare-staging-reconciliation)
and verify one schedule and an actual scheduled success before relying on it.
The Test webhook URL is
`https://constat-staging.yadavrishik22.workers.dev/api/razorpay/test-webhook`.
Match the Razorpay Test Mode signer to `RAZORPAY_TEST_WEBHOOK_SECRET`.

For [site lifecycle](site-lifecycle.md), verify the linked project, Test Mode,
job owner, database and pending migrations before applying `20261221000000`.
Preserve a paused job until billing is verified. Set the Vault origin to the
exact HTTPS origin. Confirm one job and check the matching HTTP response
for a due run. A successful cron query with no due rows sends no request.
