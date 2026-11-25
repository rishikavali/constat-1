# ConStat mobile · Attendance foundation

The app uses Expo SDK 58 and React Native for one TypeScript project with native iOS and Android controls. Expo Go includes the device date picker and secure storage used in this stage. The mobile project has its own package lock, TypeScript project and development server.

The separate mobile API signs in with ConStat’s existing Supabase Auth. It uses the user’s identity and the current site and metric grants on every request. It reuses the website’s daily activity calculations, site tracking definitions, attendance roster and transactional attendance save. The phone stores a mobile-only session token in Keychain or Keystore. The prototype API keeps sessions in memory for up to seven days. Restarting the API requires signing in again.

On site, Records and Account are the same for every role. Records shows individual permitted metrics grouped by their site configuration. Attendance supports day sheets, notes, configured extra fields, historical field snapshots and read-only days. Machines, employee lists, store items and permitted custom registers are available for reference. Other recording forms will follow. Attendance templates that replaced the standard fields can be reviewed on the phone and edited on the website. The Work Diary section shows saved text and its attachment count.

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
   EXPO_PUBLIC_CONSTAT_API_URL=http://192.168.1.42:4784 npm start -- --go --lan
   ~~~

   This HTTP mode is for local disposable QA. For an HTTPS server, set `MOBILE_TLS_CERT` and `MOBILE_TLS_KEY` on the API and configure the app with its trusted HTTPS URL.

3. On **iPhone**, install the SDK 58-compatible Expo Go and scan Metro’s QR code with Camera. Open the result in Expo Go and allow local network access if prompted. On **Android**, install the SDK 58-compatible Expo Go, tap **Scan QR code** and scan the same code. Both devices must be able to reach the computer’s app and API ports.

4. Sign in as the QA Employee. On site should open first. Switch to **Mobile QA North**, then open **Daily Attendance** from On site or Records. Pick today or yesterday, mark both employees, add a note and save. Reopen the date and check the saved marks. To exercise retry, disconnect the phone’s Wi-Fi before saving, then reconnect and retry in the same editing screen. Switch to **Mobile QA South** and **Mobile QA History** to check the distinct saved sheets and read-only states. Relaunch the app and confirm it remembers the last accessible site. Sign out and repeat with the Co-admin and Super Admin to compare their access.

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

The integration test generates its own local fixtures. It checks the mobile API with all three roles, restricted routes, site isolation, read-only history, whole-day saves, replay without duplicated marks, and revocation. With the local web URL set, it also signs in through the website and opens the saved day sheet.
