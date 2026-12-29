# 25. Flexible sale form

Migration: `supabase/migrations/20261229000003_flexible_sale_form.sql`. Rollback: `supabase/rollback/flexible_sale_form_rollback.sql`. Tests: `supabase/tests/flexible_sale/sale_tests.sql`.

## What changes for staff

Add Member, Renew, Add Package, Upgrade and Convert lead share one sale block (`apps/web/src/features/sale-form/sale-form.tsx`):

- **Duration:** the package's own days, or 0 to 12 calendar months, plus extra days (none, 1 day, 1 week, 2 weeks or any number up to 366). The end date updates live.
- **Bonus time:** none, 1, 2 or 3 free months, shown as "+1 month" in green on the member page and in the members list.
- **Discount:** an amount in EGP or a percent. The final price updates live; the member page strikes through the original price.
- **Payments:** one or more methods (cash, Visa, Instapay, Vodafone Cash), each with its amount and an optional reference. Paying less than the final price leaves a balance due.
- **Receipt number:** given automatically (`R<branch>-000001`, per branch). Only a super admin can type one by hand, with a reason.
- **Second phone** on Add Member and Convert lead; the main phone is checked live (11 digits, starts with 01) and an existing member with the same number is shown before saving.

Balances: the member page shows "Balance due EGP X" with **Collect**, the members list shows the same badge, and **Payments / Receipts → Balances Due** lists every membership with money due, with Excel export.

## Rules in the database

- Discounts above `max_discount_percent_without_approval` (10% by default) and bonus time above `max_bonus_days_without_approval` (31 days) need a branch manager or super admin. Both live in `branch_sale_settings`, per branch.
- Payments can't add up to more than the final price. `payment_status` is paid, partial or unpaid from the payments.
- Collecting a balance (`collect_membership_balance`) is open to reception, branch manager and super admin, and to a sales employee for memberships they sold. Every sale and every collection is written to `admin_audit_log`.
- The four sale RPCs keep their old behavior when called without the new arguments, so older screens and the existing receipts tests are unchanged.

## Safe defaults chosen

- Only memberships sold with the new form track a balance; older rows never show as due.
- A one-month bonus needs no manager.
- Phones are stored in the local `01xxxxxxxxx` form that existing rows and search already use.
