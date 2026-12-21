# ConStat mobile · Field recording

The app uses Expo SDK 58 and React Native for one TypeScript project with native iOS and Android controls. Expo Go includes the device date picker and secure storage used in this stage. The mobile project has its own package lock, TypeScript project and development server.

The separate mobile API signs in with ConStat’s existing Supabase Auth. It uses the user’s identity and the current site and metric grants on every request. It reuses the website’s daily activity calculations, site tracking definitions, attendance roster and transactional attendance save. The phone stores a mobile-only session token in Keychain or Keystore. The API saves the Supabase session in an encrypted, owner-only store under `mobile/server/.session-state/` and uses Supabase to refresh it. The seven-day mobile session limit also applies after a restart. Keep this directory between restarts. To use a different private directory, set `MOBILE_SESSION_DIR` to its absolute path.

Every role starts on On site. Quick Record offers recording for the daily metrics shown there, subject to the selected date and site access. Registers opens the site’s permitted destinations directly, with an optional group filter and search. Activity registers open to All dates with server-backed search, pagination, and optional date filters. Use the site selector to switch sites and Account for preferences and sign-out. It supports standard and configured attendance, machinery meter readings, diesel fills, material movements, daily expenses, Work Sheet quantities, store usage, issue follow-up, Work Diary and custom activities. The forms and corrections retain the fields and units saved with each record. Work Sheet shows an individual entry’s rate and value only with the separate permission.

Machine, employee, store and custom register lists support reference and selection. Expense bills and diary photos use their existing private storage. Master list changes, tracking setup and cumulative valuations stay on the website.

## Combined recording QA

Use the separate Employee account in `.env.qa-recording.json`. If the file does not exist, run the seed on the local QA stack after applying the machine-picker migration below.

~~~sh
cd /private/tmp/constat-mobile/mobile
MOBILE_QA_STACK_DIR=/private/tmp/constat-access-db npm run qa:seed -- --recording
~~~

**Mobile Recording QA North** has editable recording forms and a separate work-rate grant set to off. **Mobile Recording QA South** has saved view-only records. The seed creates a separate company and preserves the earlier QA accounts and records. Run the app with the commands below and enter the Employee credentials directly in Expo Go.

1. At North, open Registers. Save a configured attendance mark and enter a shift. Record 100 → 108 h on QA Excavator and 1,200 → 1,320 km on QA Site Tractor. Save 57 L at ₹103/L with a meter reading in Diesel Log.
2. Receive 12 tonnes of Steel and consume 4 tonnes. Try QA Fasteners in pieces and QA Cement in sacks. Save an expense with a photo or PDF bill and reopen it. Record 12 m³ of the QA excavation item in Work Sheet.
3. Mark QA Plate Compactor used. Report an issue with an assignee and due date, then resolve it with a note. Save a Work Diary note with a photo. Complete QA Equipment Inspection through a linked machine, a check result and a measurement in mm.
4. Reopen a saved entry and correct it. Switch to South and inspect its read-only store usage and issues. At North, disconnect before saving a fresh entry. Reconnect and retry the same draft, then confirm a single saved row.

## Machinery and diesel QA

Apply the mobile machine-picker migration to the disposable local Supabase workspace. When that workspace uses a separate copy of the migrations, copy the mobile migration there before running the local update.

~~~sh
cd /private/tmp/constat-mobile
cp -n supabase/migrations/20261125142300_mobile_machine_picker.sql \
  /private/tmp/constat-access-db/supabase/migrations/
supabase migration up --local --workdir /private/tmp/constat-access-db
cd mobile
MOBILE_QA_STACK_DIR=/private/tmp/constat-access-db npm run qa:seed -- --machinery
~~~

The seed creates separate disposable accounts in the ignored owner-only file `.env.qa-machinery.json`. Reuse those accounts if the file already exists. Sign in with its Employee credentials. At **Mobile Machinery QA North**, open **Registers → Machinery → Machinery Usage**. Choose today and record **QA Excavator** from 100 to 108 h. Its prior closing reading is shown separately. Record **QA Site Tractor** from 1,200 to 1,320 km, then confirm both amounts on **On site**. In **Diesel Log**, record 57 L at ₹103/L with a meter reading and a note. Reopen the saved ₹5,871 fill and correct it to 58 L. The corrected total is ₹5,974.

Switch to **Mobile Machinery QA South** and open its own saved entries. Both registers are view-only for that Employee. To test a failed save, return to North and turn off Wi-Fi before saving a new diesel draft. Reconnect and retry with the same draft.

## Test on an iPhone and Android phone

Use disposable local accounts and a Mac or PC with Docker, the Supabase CLI and Node 22.13 or later. This workspace’s existing QA stack is at `/private/tmp/constat-access-db`. For another machine, use a separate local Supabase workspace with this repository’s migrations.

1. From the root of the mobile worktree, install dependencies.

   ~~~sh
   npm ci
   npm --prefix mobile ci
   cd mobile
   MOBILE_QA_STACK_DIR=/private/tmp/constat-access-db npm run qa:seed
   ~~~

   If the QA accounts file already exists, reuse those accounts. The seed command creates a QA Super Admin, Employee and Co-admin. It writes their sign-in details to the ignored file `mobile/.env.qa-accounts.json` with owner-only permissions, and creates `mobile/.env.api.local` if it is missing. Read the file on your own machine and enter the credentials only in the app or local website. The Employee can record at Mobile QA North, can view saved attendance at Mobile QA South and can view a completed site at Mobile QA History. The Co-admin has view-only attendance at North.

2. Connect the computer and phones to the same trusted Wi-Fi. Find the computer’s LAN address. From `mobile/`, run the API, replacing `192.168.1.42` with that address.

   ~~~sh
   MOBILE_API_HOST=192.168.1.42 MOBILE_LAN_QA=1 npm run api
   ~~~

   In a second terminal in `mobile/`, start Metro with the same address.

   ~~~sh
   EXPO_PUBLIC_CONSTAT_API_URL=http://192.168.1.42:4784 npm start -- --go --lan --clear
   ~~~

   This HTTP mode is for local disposable QA. For an HTTPS server, set `MOBILE_TLS_CERT` and `MOBILE_TLS_KEY` on the API and configure the app with its trusted HTTPS URL.

3. On **iPhone**, install the SDK 58-compatible Expo Go and scan Metro’s QR code with Camera. Open the result in Expo Go and allow local network access if prompted. On **Android**, install the SDK 58-compatible Expo Go, tap **Scan QR code** and scan the same code. Both devices must be able to reach the computer’s app and API ports.

4. Sign in as the QA Employee. On site should open first. Switch to **Mobile QA North**, then open **Daily Attendance** from On site or **Registers → Workforce**. Pick today or yesterday, mark both employees, add a note and save. Reopen the date and check the saved marks. To exercise retry, disconnect the phone’s Wi-Fi before saving, then reconnect and retry in the same editing screen. Switch to **Mobile QA South** and **Mobile QA History** to check the distinct saved sheets and read-only states. Relaunch the app and confirm it remembers the last accessible site. Sign out and repeat with the Co-admin and Super Admin to compare their access.

5. To see the same marks on the website, run the web checkout locally against the same QA stack. From `mobile/`, in a third terminal:

   ~~~sh
   set -a
   . ./.env.api.local
   set +a
   cd ..
   NEXT_PUBLIC_SUPABASE_URL="$MOBILE_SUPABASE_URL" \
     NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$MOBILE_SUPABASE_PUBLISHABLE_KEY" \
     NEXT_PUBLIC_RAZORPAY_TEST_CHECKOUT_ENABLED=false \
     NEXT_PUBLIC_RAZORPAY_LIVE_CHECKOUT_ENABLED=false \
     ./node_modules/.bin/next dev --hostname 127.0.0.1 --port 3013
   ~~~

   Open `http://127.0.0.1:3013/login`, sign in with the same QA Employee and open Daily Attendance for the saved date at Mobile QA North.

## Restart the mobile API

Press **Ctrl+C** in the API terminal. Start it again from `mobile/` with the same address and env file. For the Mac at `192.168.0.8`:

~~~sh
cd /private/tmp/constat-mobile/mobile
MOBILE_API_HOST=192.168.0.8 MOBILE_LAN_QA=1 npm run api
~~~

Keep the Expo terminal running. If you signed in before this change, sign in once with your existing QA account to create a saved session.

1. With the API still running, close Expo Go completely and open ConStat again. On site and the last accessible site should reopen.
2. With the app still signed in, stop and start just the API using the command above. Open ConStat again, or tap **Try again** if the app was open while the API was down. Your sign-in should recover.
3. Select **Account → Sign out** while connected and reopen ConStat. It should ask you to sign in.

## Verification commands

From `mobile/`:

~~~sh
npm run typecheck
npx expo install --check
npx expo export --platform all
MOBILE_QA_STACK_DIR=/private/tmp/constat-access-db \
  MOBILE_QA_WEB_URL=http://127.0.0.1:3013 \
  npm run test:integration
~~~

The integration tests generate separate local fixtures. They cover the mobile API’s three roles, restricted routes, site isolation, read-only history, attendance saves, machinery units, diesel corrections, and retries after a save response is lost. A separate test relaunches a client with its saved mobile token, then starts a new API process on the same port and checks token refresh, revocation and logout. With the local web URL set, the tests also sign in through the website to check the saved attendance, usage and diesel records.

## Native simulator and emulator QA

The native runner installs a compatible Expo Go binary on a dedicated device and opens ConStat from the local Metro URL. It uses a new disposable QA company for each run and the same recording API as the app. The runner leaves the existing LAN API, Metro, and saved QA records available. It reuses the selected local Supabase stack and an already booted ConStat QA device. When it needs to start Supabase, shutdown keeps the project’s data volumes.

~~~sh
cd /private/tmp/constat-mobile/mobile
npm run qa:native -- --platform android --smoke
npm run qa:native -- --platform android
npm run qa:native -- --platform android --case retry
npm run qa:native -- --platform ios --doctor
npm run qa:native -- --platform ios
npm run qa:native -- --platform ios --case everyday
npm run qa:native -- --platform android --case everyday
~~~

The smoke run covers login, the Registers tab, a filtered ledger and its detail sheet, restarting the app, and switching to a view-only site. The full run adds native date controls and keyboard behavior, saves and corrections, a simulated lost save reply, and role restrictions. Android also selects a generated PDF through Files and verifies it on a saved expense. Screenshots, JUnit reports, and logs go to the private directory printed as `Native QA artifacts`. Use `--case form-context` to check that register search and draft values survive returning from a form or cancelling a site switch.

The `everyday` case records, reopens, and corrects standard and configured attendance, material movements, work quantities, Stores usage, issues, diary notes, a linked-list activity, and an expense with a PDF. It uses the existing local fixtures, including the configured Cement unit `sacks`. Choose `standard-attendance`, `configured-attendance`, `materials`, `work-and-stores`, `issues-and-diary`, or `custom-activity` for an isolated run. Use `material-receipt` to check the configured-unit receipt on its own. Repeat `--case` to run multiple focused checks with one fixture.

The iOS PDF flow uses AXe for the remote Files view and Maestro for ConStat. The runner signs and installs a temporary local file-sharing fixture on the QA simulator, then removes it when the run ends. It looks for AXe in the native QA tools directory or at the executable path set by `CONSTAT_AXE_BIN`. A focused `--case ios-attachment` requires the tool. Other iOS recording checks can run without it.

Local tool setup for this Mac lives under `/private/tmp/constat-native-qa`. The runner accepts `CONSTAT_NATIVE_QA_HOME`, `JAVA_HOME`, `ANDROID_HOME`, `CONSTAT_QA_AVD_HOME`, and `CONSTAT_MAESTRO_BIN` for other installs. Android uses the dedicated `ConStat_Native_QA` AVD. Its local setup uses Android 15, an ARM64 system image, and the Pixel 7 profile. iOS uses the dedicated `ConStat Native QA` simulator and requires full Xcode with an installed iOS runtime. AutoFill is disabled on that QA simulator so the system does not ask to store disposable test passwords. Set `MOBILE_QA_STACK_DIR` to the local fixture stack if it differs from `/private/tmp/constat-access-db`. The stack must already have the mobile branch’s migrations. `CONSTAT_QA_METRO_PORT` selects an unused port if the default QA port, 8097, is occupied.

Run one device at a time and let each run clean up before starting the next. The runner starts its Android emulator with two cores and 2 GB of guest RAM. Metro and the staging bundle exporter each use up to two workers. For keyboard checks on a smaller iPhone, use `CONSTAT_QA_SIMULATOR='ConStat Form QA Small'` with an existing simulator of that name. The local API integration suite exercises the current website’s versioned attendance save and clear RPCs, so use a local stack with those staging migrations.

Maestro’s local MCP integration is registered on this Mac as `constat-maestro`. It can inspect a running virtual device and run a flow. Use the runner for test sequences that need disposable sign-ins, service startup, or the save retry fixture.

## Standalone staging

The standalone app uses the dedicated `constat-mobile` Edge Function on ConStat’s existing Supabase staging project. The app bundles its JavaScript and assets and uses the HTTPS URL in `staging.json`. The public website has its own deployment. Set `EXPO_PUBLIC_CONSTAT_WEBSITE_ORIGIN` to its approved staging HTTPS origin in EAS preview and export it in the shell before local builds or `npm run update:staging`. The publisher bundles locally with dotenv disabled. Without a valid origin, password recovery and management links stay hidden.

Before the first function deployment, apply the SQL under `hosting/supabase/migrations` to the staging database. Set `MOBILE_SESSION_KEY` as a Function secret using 32 randomly generated bytes encoded as 64 hex characters. Keep the same secret across redeployments. The function stores encrypted Auth session state in the private `constat_mobile` Postgres schema and uses each signed-in user’s verified access token for normal record access. The handset stores only the opaque mobile session token in Secure Store. Do not put the encryption key or any server credentials in an `EXPO_PUBLIC_` variable.

Run these commands from the mobile directory using the existing staging Supabase CLI access. The command deploys only the dedicated mobile function.

~~~sh
npm run api:bundle-staging
supabase functions deploy constat-mobile \
  --project-ref ckyhjqyswmswewmkwcnb --workdir dist/hosting --use-api --no-verify-jwt
~~~

For attendance concurrency, apply `supabase/migrations/20261126082525_mobile_attendance_concurrency.sql` to staging before deploying the function, then publish the staging OTA. Older mobile clients can read attendance and receive an update-required response when saving. Website saves, single-mark corrections and clear-day actions advance the same database revision. Protecting a stale website submission itself requires the website to send the revision in a later release.

This function checks the app’s opaque bearer token for protected routes. Its Supabase gateway JWT check is disabled because the bearer token is not a Supabase JWT. The hosted bundle omits the local SQLite store and QA fault injection code.

For startup authorization failures that reach Auth or the membership lookup, search the staging function logs for `mobile.startup_auth_failure`. Match the event’s `correlationId` to the failed response’s `X-Constat-Request-Id` when the response is available. Use each stage’s `requestId`, when present, to find the corresponding Auth or Data API gateway event. The diagnostic includes the latest HTTP outcome per stage, timings, attempt counts, and allowlisted error codes and reasons. Token intervals are relative to the function’s clock. An issuer match or timing interval alone cannot tell you why the upstream service rejected a token. A missing refresh stage means startup made no refresh request. Ordinary successful requests and sessions rejected before reaching an upstream service do not emit this event.

The EAS profiles are `staging-apk` for an installable Android APK, `staging-simulator` for an iOS simulator build, and `staging-testflight` for a signed iPhone archive. To build locally, prebuild in a clean checkout with `CONSTAT_APP_VARIANT=staging` and `EXPO_PUBLIC_CONSTAT_API_URL` set to the URL in `staging.json`. Build the native Release configuration in Gradle or Xcode. Use the same private staging key to sign Android updates. Build for the iOS Simulator with `CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=-` so Xcode embeds the simulator’s Keychain entitlement. TestFlight requires an Apple Developer team authorized to sign `com.constat.field.staging`.

The native QA runner can install an already-built APK or iOS simulator `.app` and test it directly, with Metro stopped. Use a private JSON fixture file with an `android` and/or `ios` entry. Each entry has a disposable `constat-mobile-staging-…@example.test` account (`email`, `password`) and the IDs of its writable `north` and view-only `south` staging sites. Enable Work Diary and Site Issues. Seed one South issue titled “QA South fence check”. Leave today or yesterday free in the North Work Diary. Use only a sample JPEG, which the runner makes available in both Photos and Files.

~~~sh
CONSTAT_STAGING_NATIVE_QA_FILE=/path/to/private/fixtures.json \
CONSTAT_STAGING_QA_PHOTO=/path/to/sample.jpg \
  npm run qa:native -- --platform android --standalone /path/to/ConStat-Staging.apk
~~~

Use `--platform ios` and the path to the simulator `.app` for the iOS run. It uses AXe for the iOS system pickers. Both runs verify the thumbnails before saving and reopen both attachments in ConStat.

### Staging over-the-air updates

The ConStat Expo project uses only the `staging` update channel. That channel is embedded in the native config, so local Xcode and Gradle Release builds use the same channel as the EAS staging profiles. The fingerprint runtime policy only serves updates compatible with each platform’s native build. When regenerating native folders in a separate build directory, retain the tracked mobile `.gitignore` after prebuild so the fingerprint matches the checkout used to publish.

From the mobile checkout, typecheck and publish JavaScript, UI or asset changes with the signed-in Expo account.

~~~sh
npm run typecheck
npm run update:staging -- "Describe the change"
~~~

The publisher exports both platforms with automatic dotenv loading disabled and the exact API URL from `staging.json`. It checks the bundles before publishing and reports the resulting update IDs. Release with new native dependencies or native configuration by building and installing a new binary. An OTA update cannot renew the iPhone’s Personal Team provisioning.

At launch, the app opens from its embedded or cached bundle without waiting for a network response. It downloads an available update in the background and uses it the next time the app is fully closed and reopened. The app does not schedule a JavaScript reload while a form is open.

To roll back, find the last good update group for each affected runtime in the EAS staging channel. In a terminal with `CONSTAT_APP_VARIANT=staging` and `EXPO_PUBLIC_CONSTAT_API_URL` set to the URL in `staging.json`, republish that group to staging. Use the matching platform for each group.

~~~sh
npx eas-cli@27.11.0 update:republish --group <known-good-group> --destination-channel staging --platform ios --message "Restore staging" --non-interactive
~~~

When the right restore point is the binary’s embedded bundle, use `update:roll-back-to-embedded --channel staging --platform <platform> --runtime-version <installed-runtime>`. Verify the update or embedded rollback on the target device after a subsequent cold launch.
