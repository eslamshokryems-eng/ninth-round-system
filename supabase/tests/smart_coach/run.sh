#!/usr/bin/env bash
# LOCAL-ONLY regression harness for Smart Coach (migrations 20261221000001..5).
#
# Builds a throwaway database from every real migration in supabase/migrations (through
# tools/local-dev-stack/apply.sh, no demo seed), seeds a small two-branch cast, then runs the assertions in
# 20_tests.sql as real `authenticated` sessions (request.jwt.claims), so RLS, grants and SECURITY DEFINER checks are
# exercised exactly as the API would. Never connects to Supabase.
#
# Usage: bash supabase/tests/smart_coach/run.sh
set -u
cd "$(dirname "${BASH_SOURCE[0]}")"
HERE="$(pwd)"
DB="${SMART_COACH_DB:-smart_coach_harness}"
LOG_DIR="$HERE/.run-logs"
mkdir -p "$LOG_DIR"

if [ -z "${PSQL_SUPERUSER+x}" ]; then
  if [ "$(id -u)" = "0" ] && id postgres >/dev/null 2>&1; then PSQL_SUPERUSER="su postgres -c"; else PSQL_SUPERUSER=""; fi
fi
run_file() {
  if [ -n "$PSQL_SUPERUSER" ]; then eval "$PSQL_SUPERUSER \"psql -X -q -d $DB -f $1\"" > "$2" 2>&1
  else psql -X -q -d "$DB" -f "$1" > "$2" 2>&1; fi
}

echo "=== Building $DB from the real migrations ==="
LOCAL_DB="$DB" SKIP_SEED=1 bash "$HERE/../../../tools/local-dev-stack/apply.sh" > "$LOG_DIR/build.log" 2>&1 \
  || { echo "BUILD FAILED — see $LOG_DIR/build.log"; tail -20 "$LOG_DIR/build.log"; exit 1; }
grep -q "FAILED\|FAIL " "$LOG_DIR/build.log" && { echo "BUILD FAILED"; grep -n "FAIL" "$LOG_DIR/build.log" | head; exit 1; }

echo "=== Seed ==="
run_file "$HERE/10_seed.sql" "$LOG_DIR/seed.log"
grep -qi "ERROR:" "$LOG_DIR/seed.log" && { echo "SEED FAILED"; grep -i "ERROR:" "$LOG_DIR/seed.log" | head; exit 1; }

echo "=== Tests ==="
run_file "$HERE/20_tests.sql" "$LOG_DIR/tests.log"
run_file "$HERE/30_quick_actions.sql" "$LOG_DIR/tests_r2.log"
cat "$LOG_DIR/tests_r2.log" >> "$LOG_DIR/tests.log"
grep -o "\(PASS\|FAIL\) .*" "$LOG_DIR/tests.log"

echo "=== Concurrency: two devices check the same member in at the same moment ==="
cat > "$LOG_DIR/race.sql" <<'SQL'
begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
select pg_sleep(0.2);
select * from public.check_in_member('20000000-0000-4000-8000-000000000003');
commit;
SQL
for i in 1 2 3 4; do run_file "$LOG_DIR/race.sql" "$LOG_DIR/race_$i.log" & done
wait
race_rows=$(eval "${PSQL_SUPERUSER:-sh -c} \"psql -X -At -d $DB -c \\\"select count(*) from public.check_ins where member_id = '20000000-0000-4000-8000-000000000003'\\\"\"")
if [ "$race_rows" = "1" ] && ! grep -qi "ERROR:" "$LOG_DIR"/race_*.log; then
  echo "PASS four simultaneous check-ins for one member write exactly one row" | tee -a "$LOG_DIR/tests.log"
else
  echo "FAIL concurrent check-ins wrote $race_rows rows" | tee -a "$LOG_DIR/tests.log"; grep -i "ERROR:" "$LOG_DIR"/race_*.log | head -3
fi
pass=$(grep -c "PASS " "$LOG_DIR/tests.log")
fail=$(grep -c "FAIL " "$LOG_DIR/tests.log")
errors=$(grep -c "ERROR:" "$LOG_DIR/tests.log")
echo "=== $pass passed, $fail failed, $errors unexpected SQL errors ==="
[ "$errors" -gt 0 ] && grep -n "ERROR:" "$LOG_DIR/tests.log" | head -10
[ "$fail" -eq 0 ] && [ "$errors" -eq 0 ]
