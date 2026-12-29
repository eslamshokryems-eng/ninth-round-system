# 24. Guest passes and guest check-in

Built 2026-12-29 (prompt 2 of the gym-app comparison list). Branch `feat/guest-passes`, on top of the freeze branch.

## What staff see
- **Scan Check-In → Guest tab**: Member's guest / Free trial / Paid day pass, host search, guest name and mobile (live
  "x/11" check), one button **Check in guest**. Success shows the host's passes left and who follows up.
- **Member page → Guest passes**: "used X of Y", the guests this member brought and whether each joined. Managers can
  change the total.
- **Dashboard → Recent Check-Ins**: Members / Guests tabs with today's counts.
- **Sales lead page**: badge "Guest of <host>, visited <date>".
- **Reports → Guests**: visits and unique guests per month, conversion to members, top hosts, Excel export.
- **Memberships page**: guest passes per package (super admin).

## Rules
- Reception, branch manager, super admin check guests in at their own branch. Coaches see today's guests; sales see
  the visits on leads assigned to them.
- A member's guest uses exactly one pass from an active, not frozen membership. A phone of a member with an active
  membership is refused. One free trial per phone per 90 days, across branches (per-branch setting in
  `guest_branch_settings`).
- Every guest becomes (or reopens) a lead in the same transaction: source `referral` for invites (with
  `referred_by_member_id`), `walk_in` otherwise, a `visit` activity, and a follow-up due today. Owner: the open lead's
  salesperson, else the host's seller, else the branch salesperson with the fewest open leads, else unassigned.
- Converting the lead keeps guest visit → lead → member, which the report uses.

## Database
Migration `20261229000002_guest_passes.sql`, rollback `supabase/rollback/guest_passes_rollback.sql`, tests
`supabase/tests/guest_passes/guest_tests.sql`.
