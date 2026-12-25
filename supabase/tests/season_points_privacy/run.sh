#!/usr/bin/env bash
# LOCAL ONLY. Who may read season points, before and after 20261222000022_season_points_private.sql, and after its
# rollback. Builds a throwaway database from the real migrations before that one (tools/local-dev-stack/apply.sh), runs
# 10_checks.sql, applies the migration, runs them again, rolls back, runs them again, drops the database.
# The first run is the control: it must show the leak, or the second run would prove nothing.
# Never connects to Supabase or any remote database.
#
# Usage: bash supabase/tests/season_points_privacy/run.sh
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DB="${SCRATCH_DB:-season_points_harness}"
VERSION=20261222000022
MIGRATION="$HERE/../../migrations/${VERSION}_season_points_private.sql"
ROLLBACK="$HERE/../../rollback/season_points_private_rollback.sql"
LOG_DIR="$HERE/.run-logs"; mkdir -p "$LOG_DIR"
if [ -z "${PSQL_SUPERUSER+x}" ]; then
  if [ "$(id -u)" = "0" ] && id postgres >/dev/null 2>&1; then PSQL_SUPERUSER="su postgres -c"; else PSQL_SUPERUSER=""; fi
fi
psql_run() { if [ -n "$PSQL_SUPERUSER" ]; then eval "$PSQL_SUPERUSER \"psql $*\""; else eval "psql $*"; fi; }
cleanup() { psql_run "-q -d postgres -c 'drop database if exists $DB'" >/dev/null 2>&1; }
trap cleanup EXIT

LOCAL_DB="$DB" STOP_BEFORE="$VERSION" bash "$HERE/../../../tools/local-dev-stack/apply.sh" > "$LOG_DIR/apply.log" 2>&1 \
  || { echo "FAIL: database build failed, see $LOG_DIR/apply.log"; exit 1; }
psql_run "-d $DB -f $HERE/10_checks.sql" > "$LOG_DIR/before.log" 2>&1
psql_run "-v ON_ERROR_STOP=1 -d $DB -f $MIGRATION" > "$LOG_DIR/migration.log" 2>&1 \
  || { echo "FAIL: the migration does not apply, see $LOG_DIR/migration.log"; exit 1; }
psql_run "-d $DB -f $HERE/10_checks.sql" > "$LOG_DIR/after.log" 2>&1
# Twice: running the migration again (a retry) must not fail either.
psql_run "-v ON_ERROR_STOP=1 -d $DB -f $MIGRATION" >> "$LOG_DIR/migration.log" 2>&1 || { echo "FAIL: the migration cannot be repeated"; exit 1; }
psql_run "-v ON_ERROR_STOP=1 -d $DB -f $ROLLBACK" > "$LOG_DIR/rollback.log" 2>&1 \
  || { echo "FAIL: the rollback does not apply, see $LOG_DIR/rollback.log"; exit 1; }
psql_run "-d $DB -f $HERE/10_checks.sql" > "$LOG_DIR/rolledback.log" 2>&1

PASS=0; FAIL=0
report() { if [ "$2" = "$3" ]; then echo "  PASS: $1"; PASS=$((PASS+1)); else echo "  FAIL: $1 (expected: $2; got: $3)"; FAIL=$((FAIL+1)); fi; }
expect() { report "$1: $2" "$3" "$(grep -F "CONFIRM: $2= " "$LOG_DIR/$1.log" | sed 's/^[^=]*= //')"; }
lines() { grep -F "CONFIRM: $2, " "$LOG_DIR/$1.log"; }

ALL="PointsB:1:100 PointsA:2:90 PointsC:2:90"          # name:rank:points
ALL_BRANCH="PointsA:1:90 PointsB:1:100 PointsC:1:90"   # A and C share branch 1, B is alone in branch 2

echo "=== Before the migration (control) ==="
expect before "member A, overall" "$ALL"
expect before "member A, by branch" "$ALL_BRANCH"
echo "=== After the migration ==="
expect after "member A, overall" "PointsB:1:hidden PointsA:2:90 PointsC:2:hidden"
expect after "member A, by branch" "PointsA:1:90 PointsB:1:hidden PointsC:1:hidden"
expect after "member A, rows found by filtering on points" 1
expect after "member A, by branch, rows found by filtering on points" 1
expect after "member A, highest total and sum of totals" "90 90"
expect after "member A, by branch, highest total and sum of totals" "90 90"
expect after "member A, points rows of others" 0
expect after "member B, overall" "PointsB:1:100 PointsA:2:hidden PointsC:2:hidden"
expect after "member B, by branch" "PointsA:1:hidden PointsB:1:100 PointsC:1:hidden"
for role in coach nutritionist reception sales_employee branch_manager super_admin; do
  expect after "$role, overall" "$ALL"
  expect after "$role, by branch" "$ALL_BRANCH"
  report "$role reads the same as before" "$(lines before "$role")" "$(lines after "$role")"
done
expect after "deactivated member, overall" none
expect after "deactivated member, by branch" none
expect after "not signed in, overall" "ERR 42501"
expect after "not signed in, by branch" "ERR 42501"
expect after "signed-in role without an account, overall" none
report "columns, types, options and grants are unchanged (2 views)" "2 $(grep '^SHAPE:' "$LOG_DIR/before.log")" "$(grep -c '^SHAPE:' "$LOG_DIR/after.log") $(grep '^SHAPE:' "$LOG_DIR/after.log")"
echo "=== After the rollback ==="
expect rolledback "member A, overall" "$ALL"
report "everything reads as it did before the migration" "$(grep -E '^(CONFIRM|SHAPE):' "$LOG_DIR/before.log")" "$(grep -E '^(CONFIRM|SHAPE):' "$LOG_DIR/rolledback.log")"

echo "SEASON POINTS: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
