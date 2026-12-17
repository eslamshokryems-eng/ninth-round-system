#!/usr/bin/env bash
# LOCAL ONLY. Member privacy checks for Challenges: a member reads and writes only their own data, the
# leaderboards show display name, result and points only, and the public anon key reaches nothing.
# Builds a throwaway database from the REAL migrations + demo seed (tools/local-dev-stack/apply.sh), runs
# 10_member_privacy.sql and 20_member_photos_storage.sql, compares every CONFIRM line with the expected value, then
# drops the database. (STOP_BEFORE=<version prefix> is passed through to apply.sh: with STOP_BEFORE=20261216000017 the
# photo policy migration is not applied, which shows the P-checks failing against the old policy — a negative control.)
# Never connects to Supabase or any remote database.
#
# Usage: bash supabase/tests/member_privacy/run.sh
set -u
cd "$(dirname "${BASH_SOURCE[0]}")"
HERE="$(pwd)"
DB="${SCRATCH_DB:-member_privacy_harness}"
LOG_DIR="$HERE/.run-logs"; mkdir -p "$LOG_DIR"; rm -f "$LOG_DIR"/*.log
if [ -z "${PSQL_SUPERUSER+x}" ]; then
  if [ "$(id -u)" = "0" ] && id postgres >/dev/null 2>&1; then PSQL_SUPERUSER="su postgres -c"; else PSQL_SUPERUSER=""; fi
fi
psql_run() { if [ -n "$PSQL_SUPERUSER" ]; then eval "$PSQL_SUPERUSER \"psql $*\""; else eval "psql $*"; fi; }
cleanup() { psql_run "-q -d postgres -c 'drop database if exists $DB'" >/dev/null 2>&1; }
trap cleanup EXIT

echo "=== Building $DB from the real migrations ==="
LOCAL_DB="$DB" bash "$HERE/../../../tools/local-dev-stack/apply.sh" > "$LOG_DIR/apply.log" 2>&1 \
  || { echo "FAIL: database build failed — see $LOG_DIR/apply.log"; exit 1; }
psql_run "-d $DB -f $HERE/10_member_privacy.sql" > "$LOG_DIR/checks.log" 2>&1
# Member photo storage checks (20261216000017). Own session, own fixtures; output appended to the same log.
psql_run "-d $DB -f $HERE/20_member_photos_storage.sql" >> "$LOG_DIR/checks.log" 2>&1

PASS=0; FAIL=0
expect() {
  if grep -qxF "CONFIRM: $1= $2" "$LOG_DIR/checks.log"; then echo "  PASS: $1"; PASS=$((PASS+1));
  else echo "  FAIL: $1 (expected: $2; got: $(grep -F "CONFIRM: $1=" "$LOG_DIR/checks.log" | sed 's/.*= //'))"; FAIL=$((FAIL+1)); fi
}
expect "(1) participations of other members visible" "0"
expect "(1b) own participation visible" "1"
expect "(2) another member's PENDING result visible" "0"
expect "(3) other members' points ledger rows visible" "0"
expect "(4) other members' result reviews visible" "0"
expect "(4b) private review note readable" "0"
expect "(5) other profiles visible" "0"
expect "(6) gym member records visible (not own)" "0"
expect "(6b) memberships visible (not own)" "0"
expect "(6c) payments visible" "0"
expect "(7) leaderboard rows (approved only)" "2 names=Privacy Ali,Privacy Mona"
expect "(7b) season leaderboard" "Privacy Ali:100,Privacy Mona:90"
expect "(8) leaderboard columns with contact/membership/payment data" "0"
expect "(8b) display names table columns" "profile_id,display_name,created_at,updated_at"
expect "(9) direct insert of a result" "ERR 42501"
expect "(9b) direct update of another member's result" "ERR 42501"
expect "(9c) direct delete of another member's points" "ERR 42501"
expect "(9d) rename another member directly" "ERR 42501"
expect "(9e) truncate the leaderboard results" "ERR 42501"
expect "(10) member submits a result for themselves" "ERR P0001"
expect "(10b) member approves the pending result of another member" "ERR P0001"
expect "(10c) member designates a coach" "ERR P0001"
expect "(10d) member changes the competition status" "ERR P0001"
expect "(11) member sets their own display name" "OK"
expect "(11b) names after that call" "Ali Renamed,Privacy Mona"
expect "(11c) data intact after member write attempts" "results=3 B_value=90 ledger=2 C_status=pending challenge=active"
expect "(12) anon reads the leaderboard" "ERR 42501"
expect "(12b) anon reads results" "ERR 42501"
expect "(12c) anon calls submit_challenge_result" "ERR 42501"
expect "(12d) anon calls set_challenge_display_name" "ERR 42501"
expect "(13) coach sees all three participants" "3"
expect "(13b) coach sees the pending result" "1"
expect "(13c) manager approves the pending result" "OK"
expect "(13d) pending result after manager approval" "approved"
# --- member photo storage (20_member_photos_storage.sql, migration 20261216000017) ---
expect "(P1) member reads member photos" "0"
expect "(P2) anon reads member photos" "0"
expect "(P3) coach reads member photos" "0"
expect "(P4) nutritionist reads member photos" "0"
expect "(P5) deactivated reception reads member photos" "0"
expect "(P6) reception branch 1 reads" "1 b1=1 b2=0"
expect "(P7) reception branch 2 reads" "1 b1=0 b2=1"
expect "(P8) sales branch 1 reads" "1 b1=1 b2=0"
expect "(P9) branch manager branch 1 reads" "1 b1=1 b2=0"
expect "(P10) super admin reads" "4 b1=1 b2=1"
expect "(P11) reception branch 1 reads photos whose path has no branch id" "0"
expect "(P11b) super admin reads photos whose path has no branch id" "2"
expect "(P12) member reads expense attachments" "0"
expect "(P12b) branch manager reads expense attachments (policy untouched)" "1"
expect "(P13) reception branch 1 uploads into its own branch folder" "OK"
expect "(P13b) reception branch 1 reads back after uploading" "2 b1=2 b2=0"
expect "(P14) reception branch 1 uploads into branch 2 folder (RETURNING)" "ERR 42501"
expect "(P15) member uploads a photo" "ERR 42501"
expect "(P16) super admin uploads into any branch folder" "OK"
expect "(P17) member-photos policy commands" "INSERT,SELECT,UPDATE"
expect "(P17b) SELECT policy is branch-scoped and no longer any-profile" "true"
expect "(P17c) INSERT and UPDATE role lists unchanged (include sales_employee, exclude coach)" "true"
grep -q 'ERROR:' "$LOG_DIR/checks.log" && grep -v 'CONFIRM' "$LOG_DIR/checks.log" | grep 'ERROR:' | head -3 && { echo "  FAIL: unexpected SQL error in setup"; FAIL=$((FAIL+1)); }
echo
echo "RESULT: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
