#!/usr/bin/env bash
# LOCAL ONLY. Throw-away DB (all migrations except the unapplied refund ones) + Sales fixtures + sample expenses + the
# Export to Excel sample data, mail sink, gateway, web app, then the Export to Excel browser test. Needs python3.13 with
# openpyxl and LibreOffice (soffice) to open the downloaded files.
set -u; ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"; DB="${LOCAL_DB:-ninth_excel_export}"; RUN="${RUN_DIR:-/tmp/excel-export-run}"; mkdir -p "$RUN"; chmod 755 "$RUN"
SUBSET="$RUN/migrations"; rm -rf "$SUBSET"; mkdir -p "$SUBSET"
for f in "$ROOT"/supabase/migrations/*.sql; do b=$(basename "$f"); case "$b" in 20261118*|20261119*|20261120*|20261121*|20261122*) ;; *) ln -sf "$f" "$SUBSET/$b";; esac; done
pkill -f gateway.mjs 2>/dev/null; pkill -f mail-sink.mjs 2>/dev/null; pkill -f "next dev" 2>/dev/null; sleep 1
su postgres -c "psql -q -d postgres -c 'drop database if exists $DB'"
MIGRATIONS_DIR="$SUBSET" LOCAL_DB="$DB" bash "$ROOT/tools/local-dev-stack/apply.sh" > "$RUN/apply.log" 2>&1 || { echo "database build failed"; tail -5 "$RUN/apply.log"; exit 1; }
for s in sales_crm/prodshape_lead_assignment_trigger.sql sales_crm/browser_setup.sql expenses/prototype_seed.sql excel_export/excel_seed.sql; do
  su postgres -c "psql -q -v ON_ERROR_STOP=1 -d $DB" < "$ROOT/supabase/tests/$s" > "$RUN/seed.log" 2>&1 || { echo "seed $s failed"; tail -5 "$RUN/seed.log"; exit 1; }
done
(setsid nohup node "$ROOT/tools/local-dev-stack/mail-sink.mjs" > "$RUN/sink.log" 2>&1 < /dev/null &)
(LOCAL_DB="$DB" setsid nohup node "$ROOT/tools/local-dev-stack/gateway.mjs" > "$RUN/gw.log" 2>&1 < /dev/null &)
(cd "$ROOT/apps/web" && TZ=Africa/Cairo setsid nohup npx next dev -p 3000 > "$RUN/web.log" 2>&1 < /dev/null &)
for i in $(seq 1 120); do curl -s -o /dev/null http://127.0.0.1:3000/login && break; sleep 1; done
SHOTS_DIR="${SHOTS_DIR:-$RUN/shots}"; mkdir -p "$SHOTS_DIR"
TZ=Africa/Cairo SHOTS_DIR="$SHOTS_DIR" LOCAL_DB="$DB" node "$ROOT/tools/local-dev-stack/browser/excel-export.mjs"; RC=$?
pkill -f gateway.mjs 2>/dev/null; pkill -f mail-sink.mjs 2>/dev/null; pkill -f "next dev" 2>/dev/null
[ "${KEEP_DB:-0}" = 1 ] || su postgres -c "psql -q -d postgres -c 'drop database if exists $DB'" 2>/dev/null
exit $RC
