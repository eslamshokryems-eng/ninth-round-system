# 28. Members list power-ups

Migration: `supabase/migrations/20261229000006_members_list_power_ups.sql`. Rollback: `supabase/rollback/members_list_power_ups_rollback.sql`. Tests: `supabase/tests/members_list/members_list_tests.sql`.

## What staff see

- **Chips with counts** above the table: All, Active, Expiring Soon, Expired, Frozen, Balance due, No membership. Each count is worked out with the same filter function and the same rows as the table, so it always equals the rows the chip shows. The list now loads every member (it used to stop at 200), so the counts cover the whole branch.
- **Each row**: Check In (same rules and messages as the scan screen, with the member's name in the success message), Renew, WhatsApp, the price paid with the original price struck through, and badges for bonus time, freeze days left and balance due.
- **Select rows**, or "Select all N in this filter", then:
  - **WhatsApp**: pick a template (Expiring soon, We miss you, Offer, Custom) with {first_name}, {end_date} and {branch}. The queue shows one member at a time: Open WhatsApp opens wa.me with the text filled in, "Sent, next" records it and moves on, Skip moves on without recording. 200 members per queue at most.
  - **Notify**: an in-app notification to the selected members who have the app. It shows "Will reach N of M; the rest have no app" before sending.
- **Saved segments**: "Save this view" keeps the chip, dates and search under a name; "Open a saved segment" brings it back.

## Rules

- Bulk WhatsApp and Notify: branch manager, super admin and sales employee, own branch. Reception: single-row WhatsApp only (the database refuses a queue's batch id from reception). Coaches: no messaging and no access to the log.
- Every WhatsApp send is one row in `member_contact_log` and one `member_contact` audit entry; a member who came from a lead also gets a "whatsapp" activity on that lead. Notify writes one row per member reached and one `notify_members` audit entry with the counts.
- Segments are private to their owner; the branch manager of the branch and super admins can see and delete them.

## Not built yet

Phone push delivery. The system has push tokens but the `notifications-send` Edge Function is still only a contract, so Notify writes to the app's notification list (`public.notifications`) and members see it when they open the app. When that function is built, these rows can be sent on as push messages.
