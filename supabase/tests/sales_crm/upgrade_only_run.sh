#!/usr/bin/env bash
# LOCAL ONLY. Throw-away DB with every migration (incl. 20261128000001_upgrade_only_membership_type) + the browser fixtures,
# then the Upgrade-only package browser test. Same stack as browser_run.sh.
set -u; ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"; DB="${LOCAL_DB:-ninth_upgrade_only}"; RUN="${RUN_DIR:-/tmp/upgrade-only-run}"; mkdir -p "$RUN"
SUBSET="$RUN/migrations"; rm -rf "$SUBSET"; mkdir -p "$SUBSET"
for f in "$ROOT"/supabase/migrations/*.sql; do b=$(basename "$f"); case "$b" in 20261118*|20261119*|20261120*|20261121*|20261122*) ;; *) ln -sf "$f" "$SUBSET/$b";; esac; done
pkill -f gateway.mjs 2>/dev/null; pkill -f mail-sink.mjs 2>/dev/null; pkill -f "next dev" 2>/dev/null; sleep 1
su postgres -c "psql -q -d postgres -c 'drop database if exists $DB'"
MIGRATIONS_DIR="$SUBSET" LOCAL_DB="$DB" bash "$ROOT/tools/local-dev-stack/apply.sh" > "$RUN/apply.log" 2>&1 || { echo "database build failed — see $RUN/apply.log"; tail -5 "$RUN/apply.log"; exit 1; }
su postgres -c "psql -q -v ON_ERROR_STOP=1 -d $DB" < "$ROOT/supabase/tests/sales_crm/prodshape_lead_assignment_trigger.sql" || exit 1
su postgres -c "psql -q -v ON_ERROR_STOP=1 -d $DB" < "$ROOT/supabase/tests/sales_crm/browser_setup.sql" | grep -E "ERROR"
(setsid nohup node "$ROOT/tools/local-dev-stack/mail-sink.mjs" > "$RUN/sink.log" 2>&1 < /dev/null &)
(LOCAL_DB="$DB" setsid nohup node "$ROOT/tools/local-dev-stack/gateway.mjs" > "$RUN/gw.log" 2>&1 < /dev/null &)
(cd "$ROOT/apps/web" && TZ=Africa/Cairo setsid nohup npx next dev -p 3000 > "$RUN/web.log" 2>&1 < /dev/null &)
for i in $(seq 1 90); do curl -s -o /dev/null http://127.0.0.1:3000/login && break; sleep 1; done
SHOTS_DIR="${SHOTS_DIR:-$RUN/shots}"; mkdir -p "$SHOTS_DIR"
TZ=Africa/Cairo SHOTS_DIR="$SHOTS_DIR" LOCAL_DB="$DB" node "$ROOT/tools/local-dev-stack/browser/upgrade-only-package.mjs"; RC=$?
TZ=Africa/Cairo SHOTS_DIR="$SHOTS_DIR" LOCAL_DB="$DB" node "$ROOT/tools/local-dev-stack/browser/manual-start-date.mjs"; RC2=$?; [ "$RC" = 0 ] && RC=$RC2
TZ=Africa/Cairo SHOTS_DIR="$SHOTS_DIR" LOCAL_DB="$DB" node "$ROOT/tools/local-dev-stack/browser/dates-everywhere.mjs"; RC3=$?; [ "$RC" = 0 ] && RC=$RC3
pkill -f gateway.mjs 2>/dev/null; pkill -f mail-sink.mjs 2>/dev/null; pkill -f "next dev" 2>/dev/null
[ "${KEEP_DB:-0}" = 1 ] || su postgres -c "psql -q -d postgres -c 'drop database if exists $DB'" 2>/dev/null
exit $RC
