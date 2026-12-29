# 29. Transfer a membership

Migration: `supabase/migrations/20261229000007_membership_transfer.sql`. Rollback: `supabase/rollback/membership_transfer_rollback.sql`. Tests: `supabase/tests/membership_transfer/transfer_tests.sql`.

## What staff see

- **Member page → Transfer membership** (branch manager, super admin) or **Request a transfer** (reception, sales). The preview shows the days left, the receiver's start and end date, the fee, and what is not carried (freeze days, guest passes). The receiver is an existing member of the branch or a new member (name, mobile, gender). A reason is required.
- A request waits on the member page until a branch manager or super admin approves it (with the fee and how it was paid) or rejects it.
- **Members list**: the status shows "Transferred" with a link to the receiver, and a Transferred chip.
- **Membership Types page**: branch transfer settings (allowed, minimum days left, standard fee).

## Rules

- Days left = end date minus today (or minus the start date for a membership that hasn't started). The receiver's membership starts today and ends today + days left, so 40 days left gives exactly 40 days. Free bonus days stay out unless "Include bonus days" is ticked.
- The old membership ends today with status "transferred", so it no longer checks in.
- The receiver gets the same package and program. Freeze and guest-pass allowances start at 0.
- The fee is the new membership's price, paid in full now (one or more methods, automatic receipt number), so it shows on Payments / Receipts and in the day's totals. A fee of 0 makes no receipt.
- Not allowed: a frozen membership (end or cancel the freeze first), fewer days than the branch minimum, a receiver who already has an active membership, transferring to yourself, or a branch with transfers turned off.
- Defaults when a branch has no settings: allowed, 14 days minimum, fee 0.
- Audit: `membership_transfer_request`, `membership_transfer` (with the old and new end dates, receiver, fee and receipt), `membership_transfer_reject`, `membership_transfer_settings`.

## Rollback note

PostgreSQL can't remove an enum value, so the rollback keeps `transferred` in `membership_status` and turns any transferred memberships into `cancelled`. Everything else is dropped.
