#!/usr/bin/env bash
set -euo pipefail
umask 077
harness=$(cd "$(dirname "$0")" && pwd -P)
repo=$(cd "$harness/../.." && pwd -P)
website=$(cd "${EXPENSE_QA_WEBSITE_ROOT:-$repo}" && pwd -P)
mobile_default=$repo
if [[ ! -d "$repo/mobile" ]]; then mobile_default="$repo/../Mobile"; fi
mobile=$(cd "${EXPENSE_QA_MOBILE_ROOT:-$mobile_default}" && pwd -P)
mode=${1:---ui}
if [[ $# -gt 1 || ( "$mode" != --sql && "$mode" != --ui ) ]]; then
  printf 'Usage: bash %s [--ui|--sql]\n' "$0" >&2
  exit 2
fi
if [[ "$mode" == --ui ]]; then
  : "${EXPENSE_QA_SIMULATOR:?Set EXPENSE_QA_SIMULATOR to a dedicated iOS simulator with Expo Go installed}"
  export EXPENSE_QA_SIMULATOR
fi
export SUPABASE_TELEMETRY_DISABLED=1

for port in 3016 4796 57321 57322 57324 57331 57332 8098; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null; then
    printf 'Required QA port %s is already in use.\n' "$port" >&2
    exit 1
  fi
done

run=$(mktemp -d /private/tmp/constat-expense-concurrency.XXXXXX)
suffix=$(basename "$run" | awk -F. '{print tolower($NF)}')
project=constat-expense-$suffix
printf 'Evidence directory: %s\n' "$run"

status() {
  for worktree in "$website" "$mobile"; do
    printf '\n%s\n' "$worktree"
    GIT_OPTIONAL_LOCKS=0 git -C "$worktree" status --porcelain=v2 --branch --untracked-files=all
  done
  git -C "$website" stash list --format='%H' | shasum -a 256
}
status > "$run/worktrees-before.txt"

cleanup() {
  if [[ -n ${metro_pid:-} ]]; then kill "$metro_pid" 2>/dev/null || true; fi
  if [[ -n ${booted_here:-} ]]; then xcrun simctl shutdown "$EXPENSE_QA_SIMULATOR" || true; fi
  if [[ -n ${stack_started:-} ]]; then
    supabase stop --project-id "$project" --workdir "$run/stack" --no-backup > "$run/supabase-stop.log" 2>&1 || true
  fi
  if [[ -f "$run/supabase-start.private.log" ]]; then
    awk '/Applying migration / {print}' "$run/supabase-start.private.log" > "$run/migrations-applied.txt"
    if [[ -n ${stack_ready:-} ]]; then rm -f "$run/supabase-start.private.log"; fi
  fi
  rm -f "$run/stack.private.json"
  find "$run" -maxdepth 2 -type f \( -name session.key -o -name 'sessions.sqlite*' \) -delete
  status > "$run/worktrees-after.txt"
}
trap cleanup EXIT

mkdir -p "$run/stack"
git -C "$website" archive HEAD supabase/config.toml supabase/migrations | tar -x -C "$run/stack"
picker=20261125142300_mobile_machine_picker.sql
if [[ ! -f "$run/stack/supabase/migrations/$picker" ]]; then
  git -C "$mobile" show "HEAD:supabase/migrations/$picker" > "$run/stack/supabase/migrations/$picker"
fi
cp "$repo/supabase/migrations/20261202122438_isolate_account_entry_number_counter.sql" "$run/stack/supabase/migrations/"
python3 - "$run" "$project" <<'PY'
from pathlib import Path
import re
import sys

supabase = Path(sys.argv[1]) / 'stack' / 'supabase'
config = supabase / 'config.toml'
text = config.read_text().replace('project_id = "constat-1"', f'project_id = "{sys.argv[2]}"')
text = re.sub(r'(?m)^(port|shadow_port) = 543(\d\d)$', r'\1 = 573\2', text)
text = re.sub(r'(?m)^(\[(?:analytics|edge_runtime|realtime|studio|storage\.vector)\]\nenabled = )true', r'\1false', text)
config.write_text(text)
# This migration begins with LOCK TABLE. Supply an explicit transaction for the local runner.
migration = supabase / 'migrations' / '20261127104622_retire_earlier_daily_work.sql'
sql = migration.read_text()
if not sql.lstrip().lower().startswith('begin;'):
    migration.write_text('begin;\n' + sql + '\ncommit;\n')
PY
(cd "$run/stack/supabase/migrations" && LC_ALL=C shasum -a 256 ./*.sql) > "$run/migration-manifest.sha256"

stack_started=1
supabase start --workdir "$run/stack" --exclude realtime,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor > "$run/supabase-start.private.log" 2>&1
stack_ready=1
if [[ "$mode" == --sql ]]; then
  python3 "$repo/supabase/tests/concurrent_expense_writes.py" "supabase_db_$project" --repeats 3 | tee "$run/sql-regression.jsonl"
  exit 0
fi

mkdir -p "$run/website"
git -C "$website" archive HEAD | tar -x -C "$run/website"
ln -s "$website/node_modules" "$run/website/node_modules"
supabase status --workdir "$run/stack" --output json > "$run/stack.private.json" 2> "$run/status.stderr"
if ! xcrun simctl list devices booted | grep -Fq "$EXPENSE_QA_SIMULATOR"; then
  xcrun simctl boot "$EXPENSE_QA_SIMULATOR"
  booted_here=1
fi
xcrun simctl bootstatus "$EXPENSE_QA_SIMULATOR" -b
xcrun simctl get_app_container "$EXPENSE_QA_SIMULATOR" host.exp.Exponent >/dev/null
cp "$run/website/tests/fixtures/attachment-valid.jpg" "$run/synthetic-bill.jpg"
xcrun simctl addmedia "$EXPENSE_QA_SIMULATOR" "$run/synthetic-bill.jpg"

(
  cd "$mobile/mobile"
  export EXPO_PUBLIC_CONSTAT_API_URL=http://127.0.0.1:4796 REACT_NATIVE_PACKAGER_HOSTNAME=127.0.0.1
  export EXPO_NO_DOTENV=1 EXPO_NO_DEV_MENU=1 EXPO_NO_TELEMETRY=1 EXPO_OFFLINE=1 CI=1
  exec node_modules/.bin/expo start --go --localhost --port 8098 --max-workers 2
) > "$run/metro.log" 2>&1 &
metro_pid=$!
for attempt in {1..60}; do
  if curl -fsS http://127.0.0.1:8098/status >/dev/null 2>&1; then break; fi
  kill -0 "$metro_pid"
  sleep 1
done
curl -fsS http://127.0.0.1:8098/status >/dev/null
"$mobile/mobile/node_modules/.bin/tsx" --tsconfig "$mobile/mobile/server/tsconfig.json" "$harness/test.cts" "$run" "$website" "$mobile"
