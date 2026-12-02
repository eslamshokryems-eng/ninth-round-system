# Expenses Management

Migration: `supabase/migrations/20261202000001_expenses_management.sql`
Rollback: `supabase/rollback/expenses_management_rollback.sql` (it refuses to run once any expense or attachment exists)
Tests: `supabase/tests/expenses/expenses_run.sh` (database, 49 checks), `supabase/tests/expenses/browser_run.sh` (browser, 24 checks)

## What it adds

- A sidebar entry, **Expenses**, with three tabs:
  - **Expenses:** list, filters, search and export.
  - **Reports:** totals by category, method, paid-from, day, week and month, plus Revenue vs Expenses vs Net.
  - **Categories:** Super Admin only.
- Expense pages to create (`/expenses/new`), view (`/expenses/{id}`) and edit, and to approve, reject, mark paid, and cancel or void.
- An invoice or receipt can be attached (JPEG, PNG, WebP or PDF, up to 10 MB). Attachments are stored in the private bucket `expense-attachments` and opened through 5-minute signed links.

## Lifecycle

```
pending ──approve──▶ approved ──mark paid──▶ paid
   │                    │                     │
   ├──reject──▶ rejected│                     │
   └──cancel───┴────────┴──cancel (void)──────┘──▶ cancelled
```

- **Pending, Approved, Rejected and Cancelled are never money out.** Only **Paid** counts.
- **Edits are allowed only while Pending.** The edit is refused if someone else changed the expense first (optimistic check).
- **Cancelling needs a reason.** Cancelling a Paid expense is a *void*. It is recorded in `cancelled_from_status = 'paid'` and the expense stops counting.
- **Nothing is ever deleted.** A trigger blocks DELETE for everyone, and API UPDATE and DELETE are revoked. Every change goes through security-definer RPCs.
- **Payment happens exactly once.** Each transition locks the row (`FOR UPDATE`) and re-checks the status, so a double-click or a second tab is refused.
- **"Already paid" option.** Someone who holds both `expenses.create` and `expenses.approve` can record an expense as Paid in one step.

## Money: cashbox and ledger

- Production has **no cashbox or ledger table**, so this module does not create a second source of truth.
- **"Paid from" is derived from the payment method:**

| Method | Paid from |
|---|---|
| Cash | Cash drawer |
| Card, Bank Transfer | Bank account |
| InstaPay, Vodafone Cash | Mobile wallet |

- `expense_summary(branch, from, to)` is the single place where expense totals are calculated.
- **Revenue uses the existing definitions:** `membership_payments` by `payment_date`, plus `other_sales` by Cairo date.
- **Net operating balance** = Revenue − Paid expenses. Revenue and Net are returned only to users who hold `reports.view`.
- **Not changed:** revenue reports, refund or accounting logic, and membership calculations.

## Permissions

| Key | Super Admin | Branch Manager | Reception / Sales / Coach |
|---|---|---|---|
| expenses.view | ✔ | ✔ (own branch) | ✘ unless granted |
| expenses.create | ✔ | ✔ | ✘ unless granted |
| expenses.edit | ✔ | ✔ | ✘ |
| expenses.approve (approve, reject, mark paid) | ✔ | ✔ | ✘ |
| expenses.cancel | ✔ | ✔ | ✘ |
| expenses.manage_categories | ✔ | ✘ | ✘ |

- Permissions are granted per user through the existing overrides (`user_permission_overrides`).
- Every check also requires `is_branch_staff(branch)`, so a manager never sees or changes another branch's expenses.

## Audit

Every action is written to `admin_audit_log`:

- **Workflow actions:** `expense_created`, `expense_edited` (with `metadata.changed`: amount, category, branch, method and so on), `expense_approved`, `expense_rejected`, `expense_paid`, `expense_cancelled`.
- **Attachments and categories:** `expense_attachment_set`, `expense_category_saved`, `expense_category_activated` / `deactivated`.

## Compatibility

- **Old mobile app:** it inserts expenses directly. Those inserts are still accepted but are always forced to **Pending** and audited:
  - The legacy `category` value is mapped to a category.
  - `visa` is stored as `card`.
- **Categories:** the 10 defaults are seeded. Deactivating a category hides it from new expenses only; old records keep their category.
