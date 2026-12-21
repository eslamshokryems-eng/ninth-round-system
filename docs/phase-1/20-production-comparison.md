# Challenges — test project vs production: comparison pack (Phase 4)

Status 2026-12-17: **offline pack. Nothing in it has been run against any database.** The SQL files passed a static
lint only (each is one read-only `SELECT`; `bash compare.sh lint`). They have **not been executed on PostgreSQL**, so
the first real run may need a small syntax fix: NEEDS VERIFICATION. Production's current state is unknown until the
pack is run with the owner's approval; every production fact in this document is dated and sourced.

Files: `supabase/tests/prod_compare/` (14 SQL scripts, `compare.sh`, `README.md`). Companion to
[`19-production-release-plan.md`](19-production-release-plan.md) (doc 19).

## 1. What the pack answers

| Question | Where answered |
|---|---|
| Which migrations does each database record, and how do they map to `supabase/migrations/`? | script 02 + `compare.sh repo-vs-db` |
| Is the schema (tables, columns, constraints, indexes, triggers, enums, views) the same? | 03, 04, 08, 12 |
| Are the shared functions Reception, Sales and Challenges all use the same? | 05, 06, 07 |
| Are RLS, policies, storage policies, buckets the same? | 09 |
| Who can read, write or execute what (table, column, function grants, default privileges)? | 10, 11 |
| Does the target already hold Challenges, and is it closed to `anon`? | 13 |
| What are the Gate A baseline row counts? | 14 (optional) |

It replaces the "hash comparison" that doc 19 §1 did by hand on 2026-11-11 with a repeatable one.

## 2. Safety model

- Every script is a **single read-only SELECT** (no DDL, no DML, no function creation, no temp tables).
- `compare.sh run` wraps each script in `begin read only; … rollback;` with a 60 s statement timeout, so even a
  mistake in a script cannot write.
- `compare.sh run` refuses to start without `COMPARE_CONFIRM_READ_ONLY=yes`, and refuses the production project
  (`yjuzjvlmyszutuqpwenn`, from doc 19) unless `COMPARE_ALLOW_PRODUCTION=yes` is also set. That second variable is
  the owner's approval switch for production.
- The password is never an argument: use a URL without a password and `PGPASSWORD`. Neither is printed or saved.
- `lint`, `diff` and `repo-vs-db` are offline: they only read saved files.
- Output (`.out/`, git-ignored) holds schema metadata, never row content. Only script 14 returns numbers derived from
  data (row counts), and it is off unless `INCLUDE_ROW_COUNTS=yes`.
- Use a connection that sees the whole catalog (the `postgres` owner role, direct or session-pooler connection).

## 3. The scripts: what each checks, expected output, how to read a difference

Output is tab-separated with a header line. "Expected" is for a database built from the whole repo chain
(`20261222000001`–`000016`) unless stated.

**01 `01_environment.sql`** — server version, time zone, extensions with versions, schemas with owner and ACL.
Informational. Different database names are normal. A different `public` schema owner/ACL, or a missing extension
that the migrations use, matters: it steers default privileges and what the
migrations can create. Note: the test project's `public` schema was dropped and re-created on 2026-12-16 (owner
`pg_database_owner`, grants re-created by hand), so compare this row first.

**02 `02_migration_history.sql`** — `version`, `name`, `statements_md5` for every recorded migration. Needs
`supabase_migrations.schema_migrations` (fails by design on a plain local database). Compare by version + name;
`statements_md5` is informational (the test project was built from comment-stripped copies). Expected: test = 72
rows; production = see §5. Use `compare.sh repo-vs-db <label>` for the classification below.

| `repo-vs-db` class | Meaning | Action |
|---|---|---|
| `EXACT` | same version and name as a repo file | none |
| `RENAMED` | same name, different version (applied from another session or re-timestamped) | record; Gate C decides repair |
| `REPO_ONLY` | in the repo, not recorded | either genuinely not applied (the 16 Challenges ones before release) or applied by hand without a record: check scripts 03–12 for its objects before deciding |
| `DB_ONLY` | recorded, no repo file | find the source before any `db push`; may be a migration that exists only in another worktree/session |
| `VERSION_NAME_CONFLICT` | same version, different name | stop and investigate |

**03 `03_tables_columns.sql`** — every column of every public base table: type, nullability, default, length,
precision, identity. Sorted by name, not by position. A difference in a table both sides should share (members,
memberships, payments, leads, profiles, …) is a **blocker** for Gate B until explained. Tables that exist only on
the test side are expected to be the Challenges tables (10: `challenges`, `challenge_seasons`, `challenge_settings`,
`challenge_eligibility_rules`, `challenge_participants`, `challenge_results`, `challenge_result_reviews`,
`challenge_points_ledger`, `challenge_branches`, `challenge_display_names`) plus `device_verification_codes` columns
`succeeded`, `attempts_completed` if production lacks them (migration `000014`).

**04 `04_constraints_indexes_triggers.sql`** — constraints (`pg_get_constraintdef`), indexes (`pg_indexes.indexdef`)
and non-internal triggers (`pg_get_triggerdef`) in `public`. Same rule as 03. Expected extras on the target:
Challenges constraints/indexes, and the three `trg_audit_challenge_result_*` triggers from `000015`.

**05 `05_functions.sql`** — every non-extension public function: arguments, result, DEFINER/INVOKER, volatility,
`config` (the pinned `search_path`), owner, `body_md5_ws` and `body_md5_nocomment`. Compare `body_md5_nocomment`
(the test project's functions lack comment-only lines). Expected differences: Challenges-only functions; the shared
functions that Challenges redefines (§4). Anything else differing is drift.

**06 `06_shared_functions.sql`** — 29 named shared functions (auth helpers, audit-log writers, staff management,
membership and sales RPCs). Lists names that are **missing** (`<MISSING>`), all overloads, and who may `EXECUTE`
each (`execute_grantees`, NULL ACL expanded to the default which includes `PUBLIC`). This is the shared-function
drift check. Expected after the release: `log_audit_event_as` → `service_role`; `log_audit_event` →
`authenticated,service_role` (no `PUBLIC`/`anon`); `prepare_staff_deletion` → `service_role`
(migrations `20261210152640`, `20261210171912`, `20261222000009`). `is_service_role` is `<MISSING>` on production
until the release.

**07 `07_shared_function_bodies.sql`** — drill-down for 06. One normalised line per source line of each shared
function (whitespace collapsed, blank and whole-line `--` lines dropped). Run `diff` on two saved outputs to see
the exact statement that differs. Large output; use it only for functions whose hash differs.

**08 `08_views.sql`** — views and their columns, `reloptions` (e.g. `security_invoker`), owner, definition hash.
Expected on the target: `challenge_leaderboard`, `challenge_season_leaderboard_overall`,
`challenge_season_leaderboard_by_branch`, created with `security_invoker=false` on purpose. Any other view differing
is drift.

**09 `09_rls_and_policies.sql`** — RLS enabled/forced per public table, every policy in `public` and `storage`
(command, roles, USING/WITH CHECK text), and storage buckets. Doc 19 §1 found all 52 policied tables identical on
2026-11-11; a difference now means production changed after that. Expected on the target: the Challenges policies;
no policy removal elsewhere. The test project's storage policies were dropped and re-created from the migrations,
so expect to review the `storage.objects` rows by hand.

**10 `10_table_and_column_grants.sql`** — what `PUBLIC`, `anon`, `authenticated`, `service_role` hold on public
tables/views/sequences, plus column-level grants. Expected for Challenges relations after `000016`: no `anon` row;
`authenticated` = `SELECT` only. A shared table where the target has **more** than production is a security
regression; fewer is a possible functional break (staff or device routes use `service_role`).

**11 `11_function_grants_and_default_privileges.sql`** — `EXECUTE` per public function for the four roles, and
`ALTER DEFAULT PRIVILEGES` entries. The most likely true test-vs-production difference is the default privileges,
because the test project's were re-created by hand. If production's defaults hand `anon`/`authenticated` more than
the test project's, new Challenges objects behave differently there before `000016` runs; `000016` is written to
fix that explicitly, so apply the chain as a whole.

**12 `12_enums.sql`** — enum labels in sort order. Expected on the target: `challenge_scope` =
`BRANCH,GLOBAL,MULTI_BRANCH` (`000001` creates `BRANCH,ALL_BRANCHES`; `000003` renames the second and adds the
third; derived from the migration files, not yet observed); `user_role`, `program_type`, `membership_status`
equal on both sides.

**13 `13_challenges_presence_and_exposure.sql`** — counts only. Test project, observed 2026-12-16 (this session's
query, not in an earlier report): `challenge_tables_and_views` = 13 (10 tables + 3 views), `anon_reachable_*` = 0.
Production before release: expected 0 for the `challenge_*` rows and `has_is_service_role` = false (doc 19 §0;
NEEDS VERIFICATION). After release: the same as the test project. `anon_reachable_challenge_functions`,
`anon_reachable_challenge_relations`, `authenticated_writable_challenge_relations` must all be 0.

**14 `14_gate_a_row_counts.sql`** — optional Gate A baseline: counts of `members, memberships,
membership_payments, check_ins, profiles, leads, admin_audit_log`. Run it on production immediately before the
release and again after; any decrease is a rollback trigger. Counts reflect the connecting role's visibility.

## 4. Differences that are expected (class A) or already known (class B)

**A — expected, no action**
1. Challenges objects present only on the target (scripts 03, 04, 05, 08, 09, 10, 11, 12, 13).
2. Shared functions the release redefines: `is_admin`, `is_super_admin`, `is_branch_staff`,
   `enforce_lead_assignment_rules`, plus the new `is_service_role` (the four are exactly what
   `supabase/rollback/challenges_shared_functions_rollback.sql` restores). `body_md5_nocomment` differs by design.
3. `statements_md5` in script 02; database name; extension patch versions.
4. Test data: not visible to these scripts (no row content), except script 14.

**B — known drift, pre-dates Challenges (doc 19 §1; decide separately, do not fix inside the release)**
1. `delete_receipt`: production has the simple `20260926` version; the repo chain and the deployed code expect the
   `20260927` "full undo". Script 06/07.
2. `get_sales_transactions` differs (not yet diffed). Script 06/07.
3. Old overloads of `register_membership`, `renew_membership`, `sell_additional_membership` (without `p_sold_by`)
   exist next to the new ones. Script 06.
4. Migration history: `20260913000001` / `20260914000001` recorded as `20261111004051` / `20261111004124`;
   `20260917000001`, `20260917000002`, `20260920000002`, `20260922000001` (device tables), `20261020000001`
   (lead guard) applied by hand and unrecorded. Script 02 + `repo-vs-db`.
5. Observed in the 2026-12-16 session (read-only, **not in any repo document**; NEEDS VERIFICATION): Sales
   migrations recorded under other versions (e.g. `20261115053707` for the repo's `20261123000001`
   `sales_rls_performance`; `20261117150941` for `sales_workspace`) and a recorded `20261115203053 website_trial_lead`
   with no matching repo file.

**C — anything else.** A difference in a shared table, policy, grant, enum or function that is not in A or B is
**unexplained: stop**, find its source, and do not proceed to Gate B/C until it is classified.

## 5. How to run it (three recipes)

Prerequisites: `psql` 14+ on the machine that runs it; for production, a connection that the owner has approved.

```bash
cd supabase/tests/prod_compare
bash compare.sh lint                       # offline, always first

# Recipe 1 — test project vs production (production run needs the owner's separate approval)
export PGPASSWORD=...                      # typed locally; never pasted into chat
PG_COMPARE_URL='postgresql://postgres@<test-host>:5432/postgres'  COMPARE_CONFIRM_READ_ONLY=yes \
  bash compare.sh run test
PG_COMPARE_URL='postgresql://postgres@<prod-host>:5432/postgres'  COMPARE_CONFIRM_READ_ONLY=yes \
  COMPARE_ALLOW_PRODUCTION=yes INCLUDE_ROW_COUNTS=yes  bash compare.sh run production
bash compare.sh repo-vs-db test            # expected: 72 EXACT, nothing else
bash compare.sh repo-vs-db production      # classify per §3/§4
bash compare.sh diff test production       # then read diff-test-vs-production/*.diff

# Recipe 2 — what the repo itself produces (no Supabase at all; throwaway local database)
STOP_BEFORE=20261222 SKIP_SEED=1 LOCAL_DB=ninth_cmp_baseline bash tools/local-dev-stack/apply.sh
PG_COMPARE_URL='postgresql://postgres@127.0.0.1:5432/ninth_cmp_baseline' COMPARE_CONFIRM_READ_ONLY=yes \
  bash compare.sh run repo-baseline        # 02 fails here by design (no supabase_migrations table)
bash compare.sh diff repo-baseline production
```

Recipe 2 answers "does production equal what the repo's pre-Challenges chain builds", which is the premise of
Gate B. It needs the local shim roles (`anon`, `authenticated`, `service_role`); adapt the connection string to how
your local PostgreSQL authenticates. Run it as a user who may execute `apply.sh` (see its header).

Order of reading: 02 → 13 → 06 → 11/10 → 09 → 03/04/12 → 05/08, then 07 for any hash that differs.

## 6. Mapping to the gates in doc 19

| Gate | Input from this pack |
|---|---|
| A — backup & baseline | script 14 before and after; script 02 output saved with the dump; a record of which role/URL was used |
| B — rehearsal on an exact replica | After restoring production's schema dump into staging, run recipe 1 with `staging` vs `production`: **only class A rows are acceptable** before applying the Challenges chain. The staging project is currently a repo-built database, not a replica. |
| C — reconcile history | `repo-vs-db production` gives the repair list; mark a migration applied only after scripts 03–12 confirm its objects exist. Do not mark `20260927000001` applied until its function is applied (doc 19 Gate C). |
| D — approval | Owner reads class B/C results; any class C blocks. |

## 7. Backup and recovery requirements (Gate A) — PROPOSED, from doc 19

- Schema dump and data-only dump (`supabase db dump`, then `--data-only`), stored off the working machine, before any
  production change. Record row counts with script 14 at the same moment.
- Doc 19 finding 7: no point-in-time recovery on the free plan (as of 2026-11-11; NEEDS VERIFICATION of the current
  plan). The hand-taken dump is then the only restore path.
- Restore rehearsal: restore the schema dump into the staging project once, before release day, and time it.
- Rollback pieces that exist: Vercel instant rollback (application); `supabase/rollback/challenges_shared_functions_rollback.sql`
  (shared functions; re-test after `000016`, see doc 19 §4); the Gate A dump (last resort).

## 8. Environment variables and Vercel (names only; nothing here touches Vercel)

| Variable | Needed for | Last documented state (doc 19 finding 5, 2026-11-11) | Current |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | web app | set for production **and** preview (both → live database) | NEEDS VERIFICATION |
| `SUPABASE_SERVICE_ROLE_KEY` | staff and device routes | set for production **and** preview | NEEDS VERIFICATION |
| `DEVICE_VERIFICATION_PEPPER` (≥ 32 chars) | device verification; routes fail closed without it | present for both (value not read) | NEEDS VERIFICATION |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | emailing device codes | production only | NEEDS VERIFICATION |
| `RESEND_API_URL` | local mail sink only; ignored in production builds | not mentioned in doc 19 | local only |

Repo-side facts (read from files): `apps/web/vercel.json` disables deployments for `release/sales-b-local` and
`claude/challenges-on-live`; `apps/site/vercel.json` also disables `claude/challenges-on-live`. Which branch
production deploys from, and whether Preview still points at the production database, are **not** in the repo and
need the owner's approval for a read-only look at Vercel (names only, never values).

## 9. Limits of this pack

Not compared: table contents, `auth` schema contents and settings, storage objects, extension internals, sequences'
current values, scheduled jobs, Realtime publications, Edge Functions, comments on objects, roles other than the
four named, platform settings (plan, PITR, pooler). Outputs depend on the session's `search_path` (use the default)
and role. Function-body comparison ignores whitespace and `--` comments only; any other change is a real difference.

## 10. Needs separate approval (not part of this pack)

1. Running any script against **production** (and against the test project, unless you pre-approve it).
2. Read-only look at Vercel (production branch, Preview variables by name).
3. `supabase db dump`, `supabase migration repair`, applying any migration, resetting the staging project.
4. Fixing class B drift (`delete_receipt`, `get_sales_transactions`, old overloads) — a separate decision (doc 19 §5.4).
5. Rebasing/merging `b5d1179` from `ui/phase-1-design-system`, any push, PR or deploy.
