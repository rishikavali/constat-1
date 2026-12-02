# Local expense concurrency checks

The SQL regression uses two authorized writers and exercises fresh and existing definition state. The UI check sends one save from Chromium and one from native Mobile in Expo Go. It measures the overlap at the local Supabase relay, drops Mobile’s successful response after commit, and verifies that retry adds zero rows.

Run from this checkout with Docker, Supabase CLI, and Python 3. For the UI check, install the locked Website and Mobile dependencies and Playwright Chromium. Use a dedicated iOS simulator with compatible Expo Go and set `EXPENSE_QA_AXE` to the local AXe executable if it differs from `/private/tmp/constat-native-qa/tools/axe/axe`.

On a checkout that contains both apps, the runner uses that checkout for both. On separate worktrees, set the app roots from this repository’s root as shown below. The runner archives Website’s HEAD, uses the Mobile checkout for the native bundle, and applies this repository’s allocator migration to a new local stack.

```bash
export EXPENSE_QA_WEBSITE_ROOT="$PWD/../Website"
export EXPENSE_QA_MOBILE_ROOT="$PWD/../Mobile"

bash scripts/expense-concurrency/run.sh --sql

xcrun simctl list devices available
EXPENSE_QA_SIMULATOR=YOUR_QA_SIMULATOR_UDID bash scripts/expense-concurrency/run.sh --ui
```

Use a simulator photo library containing only QA media. The runner imports the synthetic JPEG fixture and selects the first thumbnail by default. If the picker orders it differently, set `EXPENSE_QA_PHOTO_X` and `EXPENSE_QA_PHOTO_Y` to the fixture’s coordinates in points.

The runner prints a private evidence directory and tears down its uniquely named stack. `migration-manifest.sha256` records the exact applied inputs. `sql-regression.jsonl` records the six SQL cases, and `evidence.jsonl` and the screenshots record the UI checks. Keep the app ports free for this run. Existing development databases stay outside the runner’s cleanup.

Verified locally with two writers. Hosted staging, Website lost-response recovery, and higher concurrency remain unverified.
