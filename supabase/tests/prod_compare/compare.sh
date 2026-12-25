#!/usr/bin/env bash
# READ-ONLY comparison tooling for the Challenges production release (docs/phase-1/20-production-comparison.md).
#
#   bash compare.sh lint                    static check of the SQL files (offline; no database connection)
#   bash compare.sh run <label>             run every script against ONE database, save the output as <label>
#   bash compare.sh diff <labelA> <labelB>  compare two saved outputs (offline)
#   bash compare.sh repo-vs-db <label>      classify saved migration history against supabase/migrations (offline)
#
# Only `run` connects anywhere. It wraps every script in `begin read only; ... rollback;`, refuses to start unless
# the owner confirms in the environment, and refuses the production project unless that is confirmed separately.
# Nothing is written to any database. Outputs go to .out/ (git-ignored) and contain schema metadata, never row content
# (except the optional row COUNTS of script 14).
#
# Connection: PG_COMPARE_URL holds a connection string WITHOUT the password (e.g. postgresql://postgres@HOST:5432/postgres);
# put the password in PGPASSWORD. Neither is printed, logged or saved by this script.
set -u
cd "$(dirname "${BASH_SOURCE[0]}")"
HERE="$(pwd)"
REPO_ROOT="$(cd ../../.. && pwd)"
MIGRATIONS_DIR="$REPO_ROOT/supabase/migrations"
OUT_ROOT="${COMPARE_OUT:-$HERE/.out}"
# Project ref of the production database, as written in docs/phase-1/19-production-release-plan.md (not a secret).
PRODUCTION_REF="yjuzjvlmyszutuqpwenn"

die() { echo "ERROR: $*" >&2; exit 2; }

usage() {
  sed -n '2,13p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
  echo
  echo "Environment for run: PG_COMPARE_URL, PGPASSWORD, COMPARE_CONFIRM_READ_ONLY=yes,"
  echo "  COMPARE_ALLOW_PRODUCTION=yes (only for the production project), INCLUDE_ROW_COUNTS=yes (script 14),"
  echo "  COMPARE_OUT=<dir> (default: $HERE/.out)"
}

check_label() {
  [[ "${1:-}" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || die "label must be lowercase letters, digits, '-' or '_' (e.g. test, production, repo-baseline)"
}

cmd_lint() {
  local f body stmts bad=0 total=0
  for f in "$HERE"/[0-9][0-9]_*.sql; do
    total=$((total + 1))
    # Drop whole-line comments first, then string literals, then trailing comments.
    body="$(grep -vE '^[[:space:]]*--' "$f" | sed -E "s/'[^']*'//g; s/--.*\$//")"
    if printf '%s\n' "$body" | grep -qiwE 'insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|vacuum|reindex|cluster|call|do|set|reset|begin|commit|rollback|listen|notify|lock|refresh|import|analyze'; then
      echo "  FAIL: $(basename "$f"): contains a keyword that is not allowed in a read-only script:"
      printf '%s\n' "$body" | grep -niwE 'insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|vacuum|reindex|cluster|call|do|set|reset|begin|commit|rollback|listen|notify|lock|refresh|import|analyze' | head -3
      bad=$((bad + 1)); continue
    fi
    stmts="$(printf '%s\n' "$body" | tr -cd ';' | wc -c | tr -d ' ')"
    if [ "$stmts" != "1" ]; then
      echo "  FAIL: $(basename "$f"): expected exactly one statement, found $stmts"
      bad=$((bad + 1)); continue
    fi
    if ! printf '%s\n' "$body" | grep -qiE '^[[:space:]]*(select|with)\b'; then
      echo "  FAIL: $(basename "$f"): must start with SELECT or WITH"
      bad=$((bad + 1)); continue
    fi
    echo "  OK:   $(basename "$f")"
  done
  [ "$total" -gt 0 ] || die "no scripts found"
  if [ "$bad" -gt 0 ]; then echo "LINT FAILED: $bad of $total scripts"; return 1; fi
  echo "LINT OK: $total scripts are single read-only SELECT statements"
}

cmd_run() {
  local label="${1:-}" f name out dir failed=0
  check_label "$label"
  [ -n "${PG_COMPARE_URL:-}" ] || die "set PG_COMPARE_URL (connection string without the password) and PGPASSWORD"
  [ "${COMPARE_CONFIRM_READ_ONLY:-}" = "yes" ] || die "set COMPARE_CONFIRM_READ_ONLY=yes to confirm you want to run read-only queries against the database in PG_COMPARE_URL"
  case "$PG_COMPARE_URL" in
    *"$PRODUCTION_REF"*)
      [ "${COMPARE_ALLOW_PRODUCTION:-}" = "yes" ] || die "PG_COMPARE_URL points at the PRODUCTION project. This needs the owner's separate approval; then also set COMPARE_ALLOW_PRODUCTION=yes"
      ;;
  esac
  command -v psql >/dev/null 2>&1 || die "psql not found"
  cmd_lint >/dev/null || die "lint failed; refusing to connect"
  dir="$OUT_ROOT/$label"
  mkdir -p "$dir"
  for f in "$HERE"/[0-9][0-9]_*.sql; do
    name="$(basename "$f" .sql)"
    if [ "$name" = "14_gate_a_row_counts" ] && [ "${INCLUDE_ROW_COUNTS:-}" != "yes" ]; then
      echo "  skip: $name (row counts are off unless INCLUDE_ROW_COUNTS=yes)"
      rm -f "$dir/$name.tsv" "$dir/$name.err"
      continue
    fi
    out="$dir/$name.tsv"
    if { echo 'begin read only;'; echo "set local statement_timeout = '60s';"; cat "$f"; echo 'rollback;'; } \
      | PGAPPNAME=ninth-round-compare PGCONNECT_TIMEOUT=15 \
        psql "$PG_COMPARE_URL" -X -q -A -F $'\t' -v ON_ERROR_STOP=1 --pset=footer=off > "$out" 2> "$dir/$name.err"; then
      echo "  ok:   $name ($(( $(wc -l < "$out") )) lines)"
      [ -s "$dir/$name.err" ] || rm -f "$dir/$name.err"
    else
      echo "  FAIL: $name (see $dir/$name.err)"
      failed=$((failed + 1))
    fi
  done
  {
    echo "label=$label"
    echo "utc=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo "repo_head=$(git -C "$REPO_ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)"
    echo "row_counts=${INCLUDE_ROW_COUNTS:-no}"
  } > "$dir/meta.txt"
  echo "saved: $dir"
  [ "$failed" -eq 0 ] || { echo "$failed script(s) failed; a script that needs a Supabase-only object (e.g. 02 on a plain local database) fails there by design"; return 1; }
}

cmd_diff() {
  local a="${1:-}" b="${2:-}" fa fb name n diffdir different=0
  check_label "$a"; check_label "$b"
  [ -d "$OUT_ROOT/$a" ] || die "no saved output for '$a' in $OUT_ROOT"
  [ -d "$OUT_ROOT/$b" ] || die "no saved output for '$b' in $OUT_ROOT"
  diffdir="$OUT_ROOT/diff-$a-vs-$b"
  rm -rf "$diffdir"; mkdir -p "$diffdir"
  for fa in "$OUT_ROOT/$a"/[0-9][0-9]_*.tsv; do
    [ -e "$fa" ] || continue
    name="$(basename "$fa")"
    fb="$OUT_ROOT/$b/$name"
    if [ ! -f "$fb" ]; then printf '%-58s only in %s\n' "$name" "$a"; different=1; continue; fi
    if cmp -s "$fa" "$fb"; then
      printf '%-58s IDENTICAL\n' "$name"
    else
      n="$(diff "$fa" "$fb" | grep -c '^[<>]')"
      diff -u "$fa" "$fb" > "$diffdir/${name%.tsv}.diff"
      printf '%-58s DIFFERENT (%s changed lines) -> %s\n' "$name" "$n" "diff-$a-vs-$b/${name%.tsv}.diff"
      different=1
    fi
  done
  for fb in "$OUT_ROOT/$b"/[0-9][0-9]_*.tsv; do
    [ -e "$fb" ] || continue
    name="$(basename "$fb")"
    [ -f "$OUT_ROOT/$a/$name" ] || { printf '%-58s only in %s\n' "$name" "$b"; different=1; }
  done
  echo "diffs saved in: $diffdir   (lines starting with '-' are $a, '+' are $b)"
  return "$different"
}

cmd_repo_vs_db() {
  local label="${1:-}" hist repo_tsv db_tsv f b
  check_label "$label"
  hist="$OUT_ROOT/$label/02_migration_history.tsv"
  [ -f "$hist" ] || die "missing $hist (run script 02 for '$label' first)"
  repo_tsv="$(mktemp)"; db_tsv="$(mktemp)"
  for f in "$MIGRATIONS_DIR"/*.sql; do
    b="$(basename "$f" .sql)"
    printf '%s\t%s\n' "${b%%_*}" "${b#*_}"
  done | sort > "$repo_tsv"
  tail -n +2 "$hist" | cut -f1,2 | sort > "$db_tsv"
  echo "repo migrations: $(wc -l < "$repo_tsv" | tr -d ' ')    recorded in '$label': $(wc -l < "$db_tsv" | tr -d ' ')"
  awk -F'\t' '
    FNR == NR { rv[$2] = $1; rn[$1] = $2; next }
    { dv[$2] = $1; dn[$1] = $2 }
    END {
      exact = 0
      for (n in rv) {
        if (n in dv) {
          if (rv[n] == dv[n]) exact++
          else print "RENAMED\trepo=" rv[n] "\tdb=" dv[n] "\t" n
        } else if (rv[n] in dn) {
          print "VERSION_NAME_CONFLICT\t" rv[n] "\trepo=" n "\tdb=" dn[rv[n]]
        } else {
          print "REPO_ONLY\t" rv[n] "\t" n
        }
      }
      for (n in dv) {
        if (!(n in rv) && !(dv[n] in rn)) print "DB_ONLY\t" dv[n] "\t" n
      }
      print "EXACT\t" exact "\t(same version and same name)"
    }' "$repo_tsv" "$db_tsv" | sort
  rm -f "$repo_tsv" "$db_tsv"
}

case "${1:-help}" in
  lint) cmd_lint ;;
  run) shift; cmd_run "${1:-}" ;;
  diff) shift; cmd_diff "${1:-}" "${2:-}" ;;
  repo-vs-db) shift; cmd_repo_vs_db "${1:-}" ;;
  help|-h|--help) usage ;;
  *) usage; exit 2 ;;
esac
