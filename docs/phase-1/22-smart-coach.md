# 22 — Smart Coach

Smart Coach is the coaching floor's screen: who just checked in, what each member's limits are, what was trained last
time, and a short note after each session. It also gives coaches a shift with a handover, separate from HR attendance.

Built on the production web version (`ui/phase-1-design-system`), before Challenges. Spec: "9TH ROUND – SMART COACH
ASSISTANT v1.1"; Phase 0 audit and the six decisions approved by Eslam on 2026-12-21.

## Decisions applied

1. **Head Coach is a Coach with extra permissions** — no new role. On the Permissions page, give the coach the
   overrides `smart_coach.reports.view`, `smart_coach.shifts.manage`, `smart_coach.notes.manage` (and
   `smart_coach.devices.manage` if they also pair devices).
2. **Coach sidebar**: Smart Coach and My Attendance only. Any other route redirects a coach to `/smart-coach`.
3. **Hidden from coaches** (database-enforced, not just UI): phone, national ID, membership prices, payments,
   revenue. Coaches can no longer read `members`, `memberships`, `membership_alerts` or `membership_payments`; Smart
   Coach reads members only through `sc_*` functions that never return those fields.
4. **Check-in by Reception and Coach.** Reception keeps the QR flow. Coaches check in manually from the member's
   Smart Coach profile, with a confirmation. `check_in_member()` is the only write path: it records operator, source
   (`reception`/`coach`, from the operator's role), time and branch; one check-in per member per operating day (a
   repeat returns the first one as "already checked in"); nobody can update or delete check-ins through the API; every
   check-in is still written to `admin_audit_log`.
5. **Shift ≠ attendance.** Starting or ending a Smart Coach shift never touches `attendance_records`.
6. Built on the current site, before Challenges. Challenges is untouched.

## Data finding (December check-ins)

The system records every check-in it receives: `check_ins` and the audit log match month by month (Aug 85, Sep 104,
Oct 63, Nov 31, Dec 13). The front desk is scanning less, not members training less: December check-ins exist only on
Dec 8, 9 and 11, and the API logs show no check-in attempts at all on Dec 20. Only 38 of 113 active members ever
checked in. Smart Coach therefore never reads a missing check-in as inactivity; visit counts say "recorded visits".

## Routes

| Route | Who | What |
|---|---|---|
| `/smart-coach` | `smart_coach.view` | Live station: today's check-ins (Realtime), KPIs, search, alerts, follow-ups, last handover |
| `/smart-coach/members/[id]` | `smart_coach.view` | Training profile: visits, alerts, notes history, add/correct note, manual check-in |
| `/smart-coach/shift` | `smart_coach.view` | Start shift (receive handover), active shift summary, end shift + handover, sign out |
| `/smart-coach/manage` | `smart_coach.reports.view` | Day overview, force-end shift, close handover, close day, shift history, branch settings |
| `/smart-coach/devices` | `smart_coach.devices.manage` | Register/pair/re-pair/disable coach stations |
| `/attendance` | coach | My Attendance (existing HR clock in/out) |

Branch Managers and Super Admins see Smart Coach in their sidebar under "Coaching".

## Database (migrations 20261221000001–5)

- `000001_smart_coach_check_in_rules` — `smart_coach_branch_settings` (time zone, day start, lock minutes),
  `sc_operating_day()`, `sc_save_branch_settings()`; `check_ins.source`, `check_ins.operating_day`, unique
  `(member_id, operating_day)`; new `check_in_member()`; direct insert/update/delete revoked.
- `000002_coach_data_visibility` — coach excluded from members/memberships/membership_alerts SELECT;
  `reception_dashboard_stats` now runs with the caller's rights and anon lost access (it exposed revenue).
- `000003_smart_coach_core` — permissions, `member_training_alerts`, `member_training_notes`, profile/search/notes/
  alerts functions. Notes are idempotent (`client_request_id`); authors can correct within 24 h, Head Coach any time;
  alerts are resolved, never deleted. All writes audited.
- `000004_smart_coach_shifts_and_stations` — `coach_stations` (token stored as SHA-256 only), shifts (one active per
  coach and per station), handovers, day closures, snapshot/manager functions.
- `000005_check_ins_realtime` — adds `check_ins` to the `supabase_realtime` publication (RLS still applies).

Old check-ins are untouched (`operating_day` null, `source` 'reception'). The 25 historical same-day duplicates stay as
they are; visit counts count days, so they are not double-counted.

## Realtime and offline

The station subscribes to `check_ins` INSERTs for its branch, fetches each card through `sc_get_check_in_card`, reloads
the full snapshot on reconnect and every 60 s, and shows Live / Reconnecting / Offline. Note drafts are kept in the
browser per coach and member; a note is only saved when the network is back (no offline queue).

## Tests

- `bash supabase/tests/smart_coach/run.sh` — 83 passed (local Postgres built from every migration), including a 4-way
  concurrent check-in race that writes exactly one row.
- Existing SQL suites on the new schema: sales CRM 123/123, reminders 89/89, expenses all pass.
- Rollback rehearsed: schema after rollback matches pre-migration (except anon on the revenue view, deliberately not
  restored); migrations re-apply cleanly.
- `pnpm typecheck` 15/15, `pnpm test` 249 passed, `next build` passes; lint clean on all new files (the 17 existing
  errors in `public/sw.js` and `command-menu.tsx` are unchanged).
- Production, inside a transaction that was rolled back: reception check-in and same-day repeat, coach manual
  check-in (source = coach), direct insert/update/delete refused, sales refused, coach reads 0 members/memberships/
  payments, profile contains no phone/ID/price, notes/alerts/shift/handover work, manager overview refused for a plain
  coach, audit rows written, `attendance_records` unchanged. Dashboard numbers identical for reception, sales, branch
  manager and super admin before and after.

## Deployment

1. Migrations 20261221000001–5 are applied to production (2026-12-21), one at a time, each in its own transaction,
   recorded in `supabase_migrations.schema_migrations` under the file versions. Never `supabase db push`.
2. Merge this branch into `ui/phase-1-design-system`; Vercel deploys it.
3. On the floor computer: sign in as a Branch Manager → Smart Coach → Coach stations → Register & pair this device.
4. Give the Head Coach the overrides in decision 1.

The current production frontend keeps working on the new database (verified): its coach screen only uses My
Attendance, and its scan page reads only the columns it already used.

## Rollback

`supabase/rollback/smart_coach_rollback.sql` — refuses to run if Smart Coach data exists; restores the old
`check_in_member()`, grants and policies in reverse order. Revert the frontend by redeploying the previous commit.

## Known limitations

- No offline submission queue (drafts only).
- Browser tests (Playwright) could not run in this environment.
- Phone search is available to non-coach roles only.
- The reception scanning gap is a process issue; Smart Coach shows it but cannot fix it.

## Round 2 — fewer steps on the floor (2026-12-21)

Eslam picked three of six proposals after using the live station.

1. **Card brief.** Each check-in card shows one line: member since, visit count, last training focus, plus the alert
   chips. `sc_check_in_card` now returns `member_since` (first membership start, or registration date).
2. **One-tap note.** Every card without today's note has focus chips and **Save note** / **Same as last time**. A coach
   sets **Today's workout** once on the station (`sc_set_daily_focus`, table `smart_coach_daily_focus`); it
   pre-selects the chips on every card. The note goes through the existing `sc_add_note` (idempotent).
3. **Handover that can't be missed.**
   - Bug fixed: a shift started without a paired station made a handover that nobody was asked to receive. Production
     example on Dec 21: handover `cf9d4466` stayed pending while the next coach started a shift. `sc_start_shift`
     now applies the same rule to station-less handovers (`sc_pending_handover_for`).
   - The station shows every waiting handover with one button: **Received** (already on shift, `sc_receive_handover`)
     or **Received, start my shift**.
   - A coach is never asked to receive their own handover.
   - Ending a shift with nothing open (no member without a note, no follow-up) is one tap.

Migration `20261221000006_smart_coach_quick_actions.sql` (additive). Rollback:
`supabase/rollback/smart_coach_quick_actions_rollback.sql` — rehearsed: schema identical to before, re-apply clean.

Tests: SQL harness 105/105 (22 new), `pnpm typecheck` 15/15, `pnpm test` 251 passed, `next build` passes, lint clean
on changed files.

## Round 3: voice notes

The coach can speak a training note instead of typing it. A **Speak note** mic button sits on the post-session note,
the correction drawer and the quick note on each check-in card. The words are added to the note field (Egyptian
Arabic, `ar-EG`), where the coach checks them, edits if needed, and saves as usual.

- Uses the browser's built-in speech recognition (Web Speech API): Chrome on the floor computer, Safari on iPad.
  No new service, no cost, no database change.
- Nothing is recorded or stored. Only the text the coach saves is kept, through the same note use cases. In Chrome,
  the browser itself sends the audio to Google's speech service to turn it into text.
- The first use asks for microphone permission once per device. Listening stops on Stop, after a pause, or after 90
  seconds at most.
- Where the browser has no speech recognition (e.g. Firefox), the note shows a short line saying so and suggesting the
  keyboard's own mic; the card's quick note simply shows no mic.
- Errors (mic blocked, no mic, no internet, nothing heard) show one plain line under the button.
- Logic: `packages/coaching/domain/voice-note.ts` (tested); UI: `apps/web/src/features/smart-coach/voice-note.tsx`.
