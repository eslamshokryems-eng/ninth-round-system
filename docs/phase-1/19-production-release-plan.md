# Challenges — production release plan (NOT executed)

> **Update 2026-12-15 — ported onto the live branch.** Branch `claude/challenges-on-live` puts the Challenges
> work on top of `ui/phase-1-design-system` (the branch production deploys from since late November). The
> Challenges migrations are renumbered `20261222000001`–`20261222000016` (`000016` was added later the same
> day by the member security review below), same order, so they run after the
> Sales, Reminders and Expenses migrations production already has. Everything below that names the old
> `202611xx` numbers refers to these renumbered files.
>
> **Production's 2026-12-10 hardening is now in the repo** (added 2026-12-15 from production's migration history,
> checksums of all three match production exactly): `20261210133458_profiles_authorization_hardening` (R1),
> `20261210152640_null_safe_admin_authorization` (R1b), `20261210171912_restrict_anon_function_grants` (R1c).
> Reconciled with Challenges: `20261222000005` no longer redefines `protect_privileged_profile_columns()` (its old
> version would have re-opened the branch-manager escalation R1 closed). `is_admin()`/`is_super_admin()` keep R1b's
> NULL-safety and add the explicit service-role clause and pinned search_path. The audit-log and
> `prepare_staff_deletion` grants set by Challenges are the same as R1b/R1c, so they change nothing on production.
>
> **Rollback script rewritten** to restore production's current definitions (R1b helpers, `is_branch_staff`, the
> lead-assignment guard) and nothing else. Tested: after rollback every public function, grant and RLS policy equals a
> database built without the Challenges migrations.
>
> **Member security review (2026-12-15), step 2 of the agreed rollout.** New migration
> `20261222000016_challenges_least_privilege` takes `anon` off every Challenges table, view and RPC and leaves
> `authenticated` with SELECT only on tables/views (all writes already go through guarded SECURITY DEFINER RPCs).
> New suite `supabase/tests/member_privacy/run.sh` (34 checks): a member sees only their own participation, results,
> points and reviews, no other profile, gym record, membership or payment; the leaderboards show display name,
> result, rank and points only; every direct write and every staff RPC is refused; anon reaches nothing; coach and
> manager paths still work. Before the new migration no data could leak or change either (RLS and the RPC guards held),
> but anon could still query the views and call the RPCs, and table write grants were open; the migration closes that
> second layer, in line with R1c.
>
> Local checks on the ported branch (2026-12-15, local PostgreSQL 16 with the Supabase shim): all migrations
> apply in order; Challenges harness 282/282, identity 23/23 (now applies R1 first), audit-log permissions 31/31,
> device verification 70/70; acceptance test 59 confirmations. Reception/Sales before/after is now IDENTICAL
> (69/69): the fixes that doc 18 listed as differences are already in production through R1/R1b/R1c. The regression
> scenario does not cover the newer Sales Workspace, Reminders or Expenses flows.
>
> **Trial run on the real test project (2026-12-16, `9th-round-challenges`, `qpfbkgooaroknmhkylsu`; production not
> touched).** The test project was wiped (schema `public`, auth users, migration history) and rebuilt from the repo:
> the 56 pre-Challenges migrations up to `20261210171912` (the same set production has), then Challenges
> `20261222000001`–`000016` one at a time, each recorded under its repo version (72 in total). Smoke checks after
> `000005` (shared guards: anon/unknown user false, service_role true, `prepare_staff_deletion` service-role only)
> and `000009` (`log_audit_event_as` service_role only, `log_audit_event` authenticated only) passed. Between `000001`
> and `000015` anon could still execute Challenges functions through Supabase's default grants; `000016` closes it
> (0 Challenges functions and 0 Challenges tables/views reachable by anon afterwards). Demo cast reseeded from
> `tools/cloud-demo/seed_cloud_demo.template.sql`: 16 users (1 super admin, 1 manager, 2 coaches, 12 members),
> 12 display names, 3 challenges open for registration. Verification ran through SQL on the real project, each
> suite inside one transaction rolled back at the end (no test data left behind):
> member privacy **34/34** matching the local expected values; Reception/Sales scenario **69/69 behaviour-identical**
> to the local baseline. The only differing lines are the super admin's global counts (branches, audit rows), which
> include the demo cast. Not yet done: the browser walk-through of `/my-challenges` as member, coach and manager
> (owner, via `tools/cloud-demo/start-cloud.sh`), and the 752-line acceptance test (not yet adapted for the cloud).

Status: **plan only. Nothing in this document has been applied to production.**
Evidence date: 2026-11-11. Everything under "Findings" was gathered with read-only calls
(migration list, catalog queries on functions/policies/columns — no business rows were read).
**Production may have changed since then.** Re-verify every production fact below with the comparison pack in
[`20-production-comparison.md`](20-production-comparison.md) (`supabase/tests/prod_compare/`, offline, not yet run).

## 0. Where things stand

| Item | State |
|---|---|
| Live web app (`app.9throundegypt.com`, Vercel `ninth-round-system-web`) | Running commit `527f705` (pre-Challenges). Staff device sign-in works (confirmed by the owner after the 2026-11-11 redeploy). |
| Live database (Supabase `9th-round-dev`, `yjuzjvlmyszutuqpwenn`) | 38 migrations recorded, **no Challenges objects**, no `is_service_role`, no device-hardening functions. Six migrations were applied on 2026-11-11 from another session. **Stale (evidence 2026-11-11).** A read-only check on 2026-12-16 saw 49 recorded migrations (the last three are the 2026-12-10 hardening) and no Challenges objects; that observation is not documented elsewhere. NEEDS VERIFICATION with doc 20. |
| Isolated staging (Supabase `9th-round-challenges`, `qpfbkgooaroknmhkylsu`) | Rebuilt 2026-12-16: all 72 repo migrations (56 production-equivalent + 16 Challenges), demo cast seeded (see trial-run note above). Earlier: all 63 migrations applied, demo cast seeded. Real Auth, PostgREST, RLS, device verification, designation, submit and reject were exercised against it. |
| Production branch `claude/9th-round-platform-architecture-1id262` | At merge commit `1536ee9` (contains Challenges). **Any push to it redeploys Challenges to production.** |

## 1. Findings that shape the plan

1. **RLS is identical.** All 52 tables with policies have exactly the policies the repo's pre-Challenges migrations
   produce (hash comparison of every policy; written when the Challenges set was still numbered `20261105…`, then `20261216…`, now `20261222…` after Smart Coach). The shared helper functions
   (`is_admin`, `is_super_admin`, `is_branch_staff`, `auth_role`, `log_audit_event(_as)`,
   `protect_privileged_profile_columns`, `enforce_lead_assignment_rules`, …) are byte-identical
   (whitespace-normalised) to the repo. So the before/after Reception-Sales comparison in
   `docs/phase-1/18-reception-sales-regression.md` is a faithful model of production.
2. **Migration history does not match reality.** Objects from `20260917000001`, `20260917000002`,
   `20260920000002`, `20260922000001` (device tables), `20261020000001` (lead guard) exist in production but
   are **not recorded**; they were applied by hand. `20260913000001` and `20260914000001` were applied today but are
   recorded as `20261111004051` / `20261111004124`. A plain `supabase db push` on production would try to
   re-run the unrecorded ones. **Never run `db push` unfiltered against production.**
3. **Two functions differ from the repo** (both predate Challenges):
   `delete_receipt` is the simple `20260926` version, not the `20260927` "full undo" version the deployed code
   expects; `get_sales_transactions` differs (to be diffed). Old overloads of `register_membership`,
   `renew_membership` and `sell_additional_membership` (without `p_sold_by`) still exist next to the new ones.
   These are existing drift, not caused by Challenges; they need their own decision.
4. **Production grants:** `EXECUTE` on the audit/auth helpers is open to PUBLIC, anon, authenticated and service_role.
   Migration `20261222000009` closes `log_audit_event_as` (anon/authenticated) and `log_audit_event` (anon). Verified on staging:
   the staff and device routes (service role) keep working.
5. **Vercel Preview shares the production database.** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   and `SUPABASE_SERVICE_ROLE_KEY` are set for both `production` and `preview`. Every preview build (including
   branch pushes) talks to the live database. `DEVICE_VERIFICATION_PEPPER` is set for both (present, value not read);
   `RESEND_API_KEY` / `RESEND_FROM_EMAIL` are production-only, so a preview cannot email device codes.
6. **Staging proved a real defect the local stack hid** (fixed, `5899eb4` on this branch, formerly `ed4c547`): the coach list was empty for a
   super admin on a GLOBAL competition. Also a migration defect (enum value used in the same transaction, `55P04`),
   fixed by `20261222000003`. Lesson: real-infrastructure rehearsal is required, not optional.
7. **No point-in-time recovery on the free plan.** A logical backup taken by hand is the only restore path.

## 2. Gates (every one must pass before the next phase)

**Gate A — backup & baseline** (owner's machine, Supabase CLI):
`supabase db dump` (schema) and `supabase db dump --data-only`, stored off-machine; record row counts of
`members, memberships, membership_payments, check_ins, profiles, leads, admin_audit_log`.

**Gate B — rehearsal on an exact replica.** Reset the staging project to production's actual schema
(restore the schema dump), then apply only the Challenges chain, in order, as single transactions:
`20261222000001 … 20261222000016` (16 files, incl. `20261222000003` and the least-privilege migration `000016`).
First run the comparison pack (doc 20, recipe 1) to prove the replica equals production: only class A differences
are acceptable. Then run: the Reception/Sales before/after harness (adapted to run through SQL on the staging
project; done once on the repo-built test project on 2026-12-16, 69/69), the Challenges acceptance test (not yet
adapted for the cloud), and the browser run of all four roles. Pass criteria: Reception/Sales identical (69/69; the 11
differences listed in doc 18 are already in production through R1/R1b/R1c, see the 2026-12-15 update); every other
check identical.

**Gate C — reconcile history without DDL.** `supabase migration repair` on production, metadata only:
mark `applied` the unrecorded migrations whose objects were verified present; revert the two today-timestamps and mark
`20260913000001` / `20260914000001` applied. Do **not** mark `20260927000001` applied until its function is actually applied
(separate, small, separately approved change).

**Gate D — approval.** Explicit owner approval, a quiet window (Egypt early morning), the owner reachable.

## 3. Execution order (after all gates)

1. **Database first, application second.** The pre-Challenges code ignores new objects, so applying the DB first is safe;
   the reverse order is what broke staff sign-in on 2026-11-11.
2. Apply the Challenges chain one migration at a time. **Pause after `20261222000005` and after `20261222000009`** (these redefine shared
   helpers/grants) and run read-only smoke checks plus one real staff sign-in from a new device.
3. Confirm `DEVICE_VERIFICATION_PEPPER` exists for production (names only; never print values).
4. Deploy the application from the production branch. Keep the previous production deployment as the instant-rollback target
   (on the Hobby plan Vercel only rolls back to the immediately previous deployment, which is the right one here).
5. Verify: staff sign-in from a new device (Reception, Sales, Coach, Manager, Super Admin), member sign-in, the
   Competitions screens, and Reception/Sales read-only smoke. Create **no** test data in production without approval.
6. Monitor Vercel runtime errors and Supabase auth/edge logs for 24 h.

## 4. Rollback

* **Application:** Vercel instant rollback to the previous production deployment (no DB change).
* **Database (shared objects only):** `supabase/rollback/challenges_shared_functions_rollback.sql` restores the
  production definitions of the four shared functions it redefines (`is_super_admin`, `is_admin`, `is_branch_staff`,
  `enforce_lead_assignment_rules`); it changes no grants, because the Challenges migrations set the same grants
  production already has (R1b/R1c). **Tested** locally on 2026-12-15 on the repo chain of that date: rollback run,
  function definitions, grants and policies identical to a database built without the Challenges migrations (the
  first version of this test, 2026-11-11, used 63 migrations). **Re-tested 2026-12-18 on the full 73-migration chain**
  (incl. `000016`, `000017`): identical apart from the functions the chain adds and production's
  `enforce_lead_assignment_rules`; `000017` needs the one-statement rollback in its own header (see
  `docs/handover-2026-12-18.md` §3). Challenges tables/functions are isolated and may stay in place; the old code does
  not call them.
* **Last resort:** restore from the Gate A dump.
* **Triggers for rollback:** any 5xx on `/api/auth/device/*`, any staff sign-in failure, any unexplained change in
  Reception/Sales behaviour, runtime-error spike.

## 5. Decisions needed from the owner

1. Approve Gate B (rehearsal on the staging project, reset to production's schema). Needs the dump from Gate A.
2. Who runs production DB steps: the owner with the CLI, or Claude through the Supabase tool **per step with explicit approval**.
3. Fix or ignore the Preview-uses-production-database setting (recommended: give preview branch-scoped variables that point at staging).
4. Whether to fix the pre-existing drift (`delete_receipt` full-undo, `get_sales_transactions`, old overloads) in the same window or separately.
5. Release window.

## 6. Known limitations

Not built: per-IP rate limiting, more than one recipient for device codes, Supabase MFA (the device gate is a UI gate,
not a data boundary). The browser runs on staging used the real Supabase Auth/PostgREST, but not Realtime or Storage (not used
by Challenges). The two pre-existing function differences are unresolved.
