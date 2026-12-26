#!/usr/bin/env bash
# LOCAL ONLY. Throw-away DB with every migration + demo seed + Sales fixtures, then the Sales-enter-receipts SQL tests and
# browser check. Same stack as the other *_run.sh scripts. Writes apps/web/.env.local for the local gateway only if absent.
set -u; ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"; DB="${LOCAL_DB:-ninth_sales_receipts}"; RUN="${RUN_DIR:-/tmp/sales-receipts-run}"; mkdir -p "$RUN"; chmod 755 "$RUN"
SUBSET="$RUN/migrations"; rm -rf "$SUBSET"; mkdir -p "$SUBSET"
for f in "$ROOT"/supabase/migrations/*.sql; do b=$(basename "$f"); case "$b" in 20261118*|20261119*|20261120*|20261121*|20261122*) ;; *) ln -sf "$f" "$SUBSET/$b";; esac; done
pkill -f gateway.mjs 2>/dev/null; pkill -f mail-sink.mjs 2>/dev/null; pkill -f "next dev" 2>/dev/null; sleep 1
su postgres -c "psql -q -d postgres -c 'drop database if exists $DB'"
MIGRATIONS_DIR="$SUBSET" LOCAL_DB="$DB" bash "$ROOT/tools/local-dev-stack/apply.sh" > "$RUN/apply.log" 2>&1 || { echo "database build failed — see $RUN/apply.log"; tail -5 "$RUN/apply.log"; exit 1; }
su postgres -c "psql -q -v ON_ERROR_STOP=1 -d $DB" < "$ROOT/supabase/tests/sales_crm/prodshape_lead_assignment_trigger.sql" || exit 1
su postgres -c "psql -q -v ON_ERROR_STOP=1 -d $DB" < "$ROOT/supabase/tests/sales_crm/browser_setup.sql" | grep -E "ERROR"
echo "--- SQL tests"; su postgres -c "psql -q -d $DB" < "$ROOT/supabase/tests/sales_receipts/sales_receipts_tests.sql" 2>&1 | grep -E "PASS|FAIL|ERROR"
ENVF="$ROOT/apps/web/.env.local"
if [ ! -f "$ENVF" ]; then
  node -e 'const c=require("crypto");const s="local-dev-only-not-a-secret";const b=(x)=>Buffer.from(x).toString("base64url");const j=(p)=>{const h=b(JSON.stringify({alg:"HS256",typ:"JWT"})),d=b(JSON.stringify(p));return h+"."+d+"."+c.createHmac("sha256",s).update(h+"."+d).digest("base64url")};console.log("NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321\nNEXT_PUBLIC_SUPABASE_ANON_KEY="+j({role:"anon",iss:"ninth-round-local-gateway"})+"\nSUPABASE_SERVICE_ROLE_KEY="+j({role:"service_role",iss:"ninth-round-local-gateway"}))' > "$ENVF"; CREATED_ENV=1
fi
(setsid nohup node "$ROOT/tools/local-dev-stack/mail-sink.mjs" > "$RUN/sink.log" 2>&1 < /dev/null &)
(LOCAL_DB="$DB" setsid nohup node "$ROOT/tools/local-dev-stack/gateway.mjs" > "$RUN/gw.log" 2>&1 < /dev/null &)
(cd "$ROOT/apps/web" && TZ=Africa/Cairo setsid nohup npx next dev -p 3000 > "$RUN/web.log" 2>&1 < /dev/null &)
for i in $(seq 1 120); do curl -s -o /dev/null http://127.0.0.1:3000/login && break; sleep 1; done
SHOTS_DIR="${SHOTS_DIR:-$RUN/shots}"; mkdir -p "$SHOTS_DIR"
echo "--- browser"; TZ=Africa/Cairo SHOTS_DIR="$SHOTS_DIR" LOCAL_DB="$DB" node "$ROOT/tools/local-dev-stack/browser/sales-enter-receipts.mjs"; RC=$?
pkill -f gateway.mjs 2>/dev/null; pkill -f mail-sink.mjs 2>/dev/null; pkill -f "next dev" 2>/dev/null
[ "${CREATED_ENV:-0}" = 1 ] && rm -f "$ENVF"
[ "${KEEP_DB:-0}" = 1 ] || su postgres -c "psql -q -d postgres -c 'drop database if exists $DB'" 2>/dev/null
exit $RC
