# 26. Where every member came from

Migration: `supabase/migrations/20261229000004_member_referral_source.sql`. Rollback: `supabase/rollback/member_referral_source_rollback.sql`. Tests: `supabase/tests/referral_source/referral_tests.sql`.

## What changes for staff

- **Add Member** asks "How did you hear about us?" and won't save without an answer. Social media asks "Which platform?" (Facebook, Instagram, TikTok, YouTube, Google); a friend asks "Which member?" with a member search (optional, since not every friend is a member).
- **Convert lead** asks nothing: the member keeps the lead's source (Facebook lead = social media / Facebook, referral = friend, phone = phone call, ...). A lead that came from a guest visit becomes "Guest visit", with the host as the referring member.
- **Member page** shows a "Source" line. Staff of the branch (not coaches) can add or correct it; older members show "Unknown" until someone does.
- **Reports → Members by source**: per source and per month, new members, memberships sold, sold value (sum of final prices), average price, money collected and renewals after the first membership. Filters: date range, program, and (super admin) all branches. Excel export.

## Numbers

- **Collected** uses the same rows and dates as Payments / Receipts (payments by payment date), so its total matches that page for the same branch and period.
- **Sold value** is the sum of final prices of memberships sold in the period. With split payments and balances due it can be higher than Collected.
- **New members** are members whose first membership was sold in the period; **renewal rate** is how many of them have bought another membership since.

## Who sees what

- Branch manager: own branch. Super admin: one branch or all. Sales employee: their own sales only (Reports shows them this tab only). Reception and coaches: no access.
- Every source write (Add Member, lead conversion, edit) goes to `admin_audit_log` as `member_referral_source`, with the old and new value.

## How it is built

`register_membership` keeps its previous body, moved unchanged to `ninth_private.register_membership_core` (not reachable from the API). The new `public.register_membership` checks the source, calls the core and writes the source in the same transaction. `convert_lead_to_member` calls the core directly; a trigger on `leads.converted_member_id` copies the lead's source.
