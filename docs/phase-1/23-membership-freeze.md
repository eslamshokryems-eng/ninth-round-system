# 23. Membership freeze

Built 2026-12-29 (prompt 1 of the gym-app comparison list). Branch `feat/membership-freeze`.

## What staff see
- **Member page → Freeze card**: balance ("X of Y days left · N of M freezes used"), a **Freeze** button (start date,
  days with 7 / 14 / 30 quick picks, reason, live "New end date"), the running freeze with **End freeze today** and
  **End freeze and check in**, a scheduled freeze with **Cancel scheduled freeze**, and the freeze history.
- **Members list**: status **Frozen until dd/mm/yyyy**, a snowflake with the freeze days left, and a **Frozen** status filter
  (also in Export to Excel).
- **Memberships page**: each package shows its freeze allowance; a super admin can edit it (applies to new sales).
- **Check-in** (scan, dashboard box, members list, member page, Smart Coach): a frozen member is refused with the day
  they are back.

## Rules
| Who | Freeze within allowance | Above allowance / past start / past end | Change allowance |
|---|---|---|---|
| reception | yes (own branch) | no | no |
| branch_manager, super_admin | yes | yes, reason required | yes |
| sales_employee, coach | read only | no | no |

- Freezing moves the end date forward by the planned days at once. Ending early takes the unused days back:
  end date = original end + days actually frozen.
- One running or scheduled freeze per membership. A scheduled freeze can be cancelled before it starts.
- The allowance is copied from the package when the membership is sold (`membership_types.freeze_days_allowed /
  freeze_times_allowed`, default 0 = every freeze needs a manager until a super admin sets the packages).
- Expiry alerts skip a membership frozen today; freezing removes unacknowledged "expiring" alerts so they come back
  for the new end date. The Expiring page hides memberships frozen today.
- All writes go through `freeze_membership`, `unfreeze_membership`, `cancel_membership_freeze`,
  `set_membership_freeze_allowance` and are written to the audit log.

## Database
Migration `supabase/migrations/20261229000001_membership_freeze.sql`, rollback
`supabase/rollback/membership_freeze_rollback.sql`, tests `supabase/tests/membership_freeze/freeze_tests.sql`
(local PostgreSQL only).
