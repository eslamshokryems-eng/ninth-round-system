# 27. Check-in traffic

Migration: `supabase/migrations/20261229000005_check_in_analytics.sql` (read-only functions). Rollback: `supabase/rollback/check_in_analytics_rollback.sql`. Tests: `supabase/tests/check_in_analytics/analytics_tests.sql`.

## What staff see

Check-in History gets a **Traffic** tab:

- Three numbers: busiest day (count and date), daily average, quietest day. Days in the future are not counted.
- A heatmap, Saturday to Friday down the side and hours across, darker for more check-ins. Tap a square to see who came.
- A week strip with arrows, and below it the week's check-ins grouped by day: name, program, time and who checked them in. Members and Guests tabs.
- Filters: date range, program, and a branch switch for super admins. Excel export (by day, by hour and every check-in).

## Rules

- All days and hours are Cairo time: a check-in at 00:30 on Tuesday is Tuesday, even though it is Monday 22:30 in UTC.
- A program filter keeps member check-ins whose membership on that day is of that program. Guests have no program, so they drop out.
- Branch manager: own branch, up to a year at a time. Super admin: any branch, one at a time. Reception: own branch, this week only. Coach and sales employee: no access. The functions run as the caller (security invoker), so row security still applies.
- 90 days on one branch with about 9,000 check-ins runs well under 2 seconds locally (test T14).

## Known gap left as it was

The existing History tab still filters by UTC dates (`listByDateRange`), so a check-in between midnight and 02:00 Cairo time can show on the previous day there. The Traffic tab does not have this problem. Changing History is a separate fix.
