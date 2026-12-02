#!/usr/bin/env bash
# LOCAL ONLY. Throw-away DB (all migrations except the unapplied refund ones) + browser fixtures, then:
# 1) expenses_tests.sql  2) two concurrent "mark paid" on the same expense  3) rollback refusal + clean rollback/re-apply.
set -u; ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"; DB="${LOCAL_DB:-expenses_test}"; RUN="${RUN_DIR:-/tmp/expenses-run}"; P="${PGPORT:-5433}"
rm -rf "$RUN"; mkdir -p "$RUN/m"; chmod 755 "$RUN"
for f in "$ROOT"/supabase/migrations/*.sql; do b=$(basename "$f"); case "$b" in 20261118*|20261119*|20261120*|20261121*|20261122*) ;; *) ln -sf "$f" "$RUN/m/$b";; esac; done
PSQL() { su postgres -c "psql -q -p $P -d $DB $*"; }
su postgres -c "psql -q -p $P -d postgres -c 'drop database if exists $DB'"
MIGRATIONS_DIR="$RUN/m" LOCAL_DB="$DB" PGPORT="$P" bash "$ROOT/tools/local-dev-stack/apply.sh" > "$RUN/apply.log" 2>&1 || { echo "build failed"; tail -5 "$RUN/apply.log"; exit 1; }
PSQL "-v ON_ERROR_STOP=1" < "$ROOT/supabase/tests/sales_crm/prodshape_lead_assignment_trigger.sql" || exit 1
PSQL "-v ON_ERROR_STOP=1" < "$ROOT/supabase/tests/sales_crm/browser_setup.sql" | grep ERROR
PSQL "" < "$ROOT/supabase/tests/expenses/expenses_tests.sql" 2>&1 | grep -E "PASS|FAIL|ERROR" | tee "$RUN/results.txt"

# concurrency: two sessions pay the same approved expense at the same time -> exactly one succeeds
MGR="select set_config('request.jwt.claims','{\"role\":\"authenticated\",\"sub\":\"aaaa0001-0000-4000-8000-000000000001\"}',false); set role authenticated;"
EID=$(PSQL "-At" <<SQL | tail -1
$MGR
select id from public.create_expense('11111111-1111-1111-1111-111111111111', (select id from public.expense_categories where name='Equipment'), date '2026-11-25', 'Race test', 999, 'cash');
SQL
)
PSQL "-At" <<SQL >/dev/null
$MGR
select public.approve_expense('$EID');
SQL
for i in 1 2 3; do
  ( PSQL "-At" <<SQL > "$RUN/pay$i.txt" 2>&1
$MGR
begin; select status from public.mark_expense_paid('$EID'); select pg_sleep(1.5); commit;
SQL
  ) &
done; wait
OK=$(grep -l "^paid$" "$RUN"/pay*.txt | wc -l); REF=$(grep -l "Cannot pay an expense that is paid" "$RUN"/pay*.txt | wc -l)
AUD=$(PSQL "-At -c \"select count(*) from admin_audit_log where action='expense_paid' and target_id='$EID'\"")
[ "$OK" = 1 ] && [ "$REF" = 2 ] && [ "$AUD" = 1 ] && echo "PASS  X46 3 simultaneous 'mark paid' on one expense: exactly 1 succeeds, 2 refused, 1 audit entry" \
  || echo "FAIL  X46 concurrency: ok=$OK refused=$REF audit=$AUD"

# rollback: refused while expenses exist; on an empty table it restores the original rules, and the migration re-applies
OUT=$(PSQL "-v ON_ERROR_STOP=1" < "$ROOT/supabase/rollback/expenses_management_rollback.sql" 2>&1)
echo "$OUT" | grep -q "Rollback refused" && echo "PASS  X47 rollback refuses while expense rows exist (no history lost)" || echo "FAIL  X47 rollback did not refuse: $OUT"
su postgres -c "psql -q -p $P -d postgres -c 'drop database if exists ${DB}_rb'"
MIGRATIONS_DIR="$RUN/m" LOCAL_DB="${DB}_rb" PGPORT="$P" bash "$ROOT/tools/local-dev-stack/apply.sh" > "$RUN/apply_rb.log" 2>&1 || { echo "rb build failed"; exit 1; }
su postgres -c "psql -q -v ON_ERROR_STOP=1 -p $P -d ${DB}_rb" < "$ROOT/supabase/rollback/expenses_management_rollback.sql" > "$RUN/rb.log" 2>&1
RB=$(su postgres -c "psql -At -p $P -d ${DB}_rb -c \"select (select count(*) from pg_policies where tablename='expenses') || '/' || (select string_agg(policyname, ',' order by policyname) from pg_policies where tablename='expenses' and policyname like 'reception%') || '/' || (select count(*) from information_schema.columns where table_name='expenses') || '/' || (select data_type from information_schema.columns where table_name='expenses' and column_name='payment_method') || '/' || (select count(*) from permissions where key like 'expenses.%')\"")
[ "$RB" = "3/reception/branch_manager/sales insert expenses,reception/branch_manager/sales update expenses/12/USER-DEFINED/0" ] \
  && echo "PASS  X48 rollback on an empty table restores the original 3 policies, 12 columns, enum payment method, no expense permissions" || echo "FAIL  X48 rollback state: $RB"
su postgres -c "psql -q -v ON_ERROR_STOP=1 -p $P -d ${DB}_rb" < "$ROOT/supabase/migrations/20261202000001_expenses_management.sql" > "$RUN/reapply.log" 2>&1 \
  && echo "PASS  X49 migration re-applies cleanly after rollback" || { echo "FAIL  X49 re-apply"; tail -3 "$RUN/reapply.log"; }
su postgres -c "psql -q -p $P -d postgres -c 'drop database if exists ${DB}_rb'"
[ "${KEEP_DB:-0}" = 1 ] || su postgres -c "psql -q -p $P -d postgres -c 'drop database if exists $DB'"
