#!/usr/bin/env bash
# LOCAL ONLY. Throw-away DB + Sales fixtures, mail sink, gateway, web app (from APP_ROOT, default: this checkout),
# then the UI crawl. MODE=nav against another checkout records that version's per-role menus for comparison.
set -u; TOOLS="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"; APP_ROOT="${APP_ROOT:-$TOOLS}"
DB="${LOCAL_DB:-ninth_ui_crawl}"; RUN="${RUN_DIR:-/tmp/ui-crawl-run}"; mkdir -p "$RUN"; chmod 755 "$RUN"
SUBSET="$RUN/migrations"; rm -rf "$SUBSET"; mkdir -p "$SUBSET"
for f in "$APP_ROOT"/supabase/migrations/*.sql; do b=$(basename "$f"); case "$b" in 20261118*|20261119*|20261120*|20261121*|20261122*) ;; *) ln -sf "$f" "$SUBSET/$b";; esac; done
pkill -f gateway.mjs 2>/dev/null; pkill -f mail-sink.mjs 2>/dev/null; pkill -f "next dev" 2>/dev/null; sleep 1
su postgres -c "psql -q -d postgres -c 'drop database if exists $DB'"
MIGRATIONS_DIR="$SUBSET" LOCAL_DB="$DB" bash "$TOOLS/tools/local-dev-stack/apply.sh" > "$RUN/apply.log" 2>&1 || { echo "database build failed"; tail -5 "$RUN/apply.log"; exit 1; }
su postgres -c "psql -q -v ON_ERROR_STOP=1 -d $DB" < "$TOOLS/supabase/tests/sales_crm/prodshape_lead_assignment_trigger.sql" || exit 1
su postgres -c "psql -q -v ON_ERROR_STOP=1 -d $DB" < "$TOOLS/supabase/tests/sales_crm/browser_setup.sql" | grep -E "ERROR"
(setsid nohup node "$TOOLS/tools/local-dev-stack/mail-sink.mjs" > "$RUN/sink.log" 2>&1 < /dev/null &)
(LOCAL_DB="$DB" setsid nohup node "$TOOLS/tools/local-dev-stack/gateway.mjs" > "$RUN/gw.log" 2>&1 < /dev/null &)
(cd "$APP_ROOT/apps/web" && TZ=Africa/Cairo setsid nohup npx next dev -p 3000 > "$RUN/web.log" 2>&1 < /dev/null &)
for i in $(seq 1 120); do curl -s -o /dev/null http://127.0.0.1:3000/login && break; sleep 1; done
SHOTS_DIR="${SHOTS_DIR:-$RUN/shots}"; mkdir -p "$SHOTS_DIR"
TZ=Africa/Cairo SHOTS_DIR="$SHOTS_DIR" LOCAL_DB="$DB" NAV_OUT="${NAV_OUT:-$RUN/nav.json}" node "$TOOLS/tools/local-dev-stack/browser/ui-crawl.mjs"; RC=$?
pkill -f gateway.mjs 2>/dev/null; pkill -f mail-sink.mjs 2>/dev/null; pkill -f "next dev" 2>/dev/null
su postgres -c "psql -q -d postgres -c 'drop database if exists $DB'" 2>/dev/null
exit $RC
