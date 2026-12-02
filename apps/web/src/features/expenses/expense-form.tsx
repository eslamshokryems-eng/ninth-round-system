"use client";

import { useEffect, useState } from "react";
import {
  ATTACHMENT_TYPES, EXPENSE_PAYMENT_METHODS, PAID_FROM_LABEL, paidFromFor, validateExpenseInput,
  type ExpenseCategoryItem, type ExpenseInput, type ExpensePaymentMethod,
} from "@9thround/reception";
import { getReceptionModule } from "../../lib/composition-root";
import { isIsoDate, todayIso } from "../../lib/dates";
import { Button } from "../../components/ui/button";
import { DateField } from "../../components/ui/date-field";
import { OptionCard } from "../../components/ui/option-card";
import { SelectField } from "../../components/ui/select-field";
import { TextAreaField, TextField } from "../../components/ui/text-field";

export interface ExpenseFormValues extends ExpenseInput { attachment: File | null; markPaid: boolean }

export interface ExpenseFormProps {
  branchId: string;
  initial?: Partial<ExpenseInput> & { categoryName?: string };
  allowAttachment: boolean;
  allowMarkPaid: boolean;
  submitLabel: string;
  busy: boolean;
  error: string | null;
  onSubmit: (values: ExpenseFormValues) => void;
  onCancel: () => void;
}

/** One form for "new" and "edit". Validation mirrors the database (which checks everything again). */
export function ExpenseForm({ branchId, initial, allowAttachment, allowMarkPaid, submitLabel, busy, error, onSubmit, onCancel }: ExpenseFormProps) {
  const [categories, setCategories] = useState<ExpenseCategoryItem[]>([]);
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? "");
  const [expenseDate, setExpenseDate] = useState(initial?.expenseDate ?? todayIso());
  const [amountText, setAmountText] = useState(initial?.amount != null ? String(initial.amount) : "");
  const [method, setMethod] = useState<ExpensePaymentMethod | null>(initial?.paymentMethod ?? null);
  const [description, setDescription] = useState(initial?.description ?? "");
  const [vendor, setVendor] = useState(initial?.vendorName ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [markPaid, setMarkPaid] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    void getReceptionModule().expenses.listCategories(false).then((r) => r.isOk && setCategories(r.value));
  }, []);

  function submit() {
    const values: ExpenseFormValues = {
      branchId, categoryId, expenseDate, description, amount: Number(amountText), paymentMethod: method as ExpensePaymentMethod,
      vendorName: vendor, notes, attachment: file, markPaid,
    };
    const problem = !isIsoDate(expenseDate) ? "Enter the expense date." : validateExpenseInput(values);
    if (problem) { setLocalError(problem); return; }
    if (file && !(ATTACHMENT_TYPES as readonly string[]).includes(file.type)) { setLocalError("Attach a JPG, PNG, WEBP image or a PDF."); return; }
    setLocalError(null);
    onSubmit(values);
  }

  const shownError = localError ?? error;
  const inactiveCurrent = initial?.categoryId && !categories.some((c) => c.id === initial.categoryId) && categories.length > 0;
  return (
    <div className="space-y-5" data-testid="expense-form">
      <div className="grid gap-4 sm:grid-cols-2">
        <DateField label="Expense Date" testId="expense-date" required value={expenseDate} onChange={setExpenseDate}
          quickPicks={[{ label: "Today", value: todayIso() }]} />
        <SelectField label="Category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">Select a category…</option>
          {inactiveCurrent ? <option value={initial?.categoryId}>{initial?.categoryName ?? "Current category"} (inactive)</option> : null}
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </SelectField>
        <TextField label="Description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Electricity bill — November" />
        <TextField label="Amount (EGP)" type="number" inputMode="decimal" min={0} step="0.01" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
        <TextField label="Recipient / Vendor (optional)" value={vendor} onChange={(e) => setVendor(e.target.value)} />
      </div>
      <div>
        <p className="mb-2 text-xs font-medium text-muted">Payment Method</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {EXPENSE_PAYMENT_METHODS.map((m) => <OptionCard key={m.value} label={m.label} isSelected={method === m.value} onClick={() => setMethod(m.value)} />)}
        </div>
        <p className="mt-2 text-sm text-muted" data-testid="paid-from">
          Paid from: <span className="font-medium text-ink">{method ? PAID_FROM_LABEL[paidFromFor(method)] : "—"}</span>
          <span className="ml-1 text-xs">(follows the payment method)</span>
        </p>
      </div>
      <TextAreaField label="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
      {allowAttachment ? (
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted">Invoice / Receipt (optional — JPG, PNG, WEBP or PDF, up to 10 MB)</span>
          <input type="file" aria-label="Invoice or receipt" accept={ATTACHMENT_TYPES.join(",")} onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-sm text-muted file:mr-3 file:rounded-pill file:border-0 file:bg-white/10 file:px-4 file:py-2 file:text-ink" />
        </label>
      ) : null}
      {allowMarkPaid ? (
        <label className="flex items-start gap-2 text-sm text-ink">
          <input type="checkbox" className="mt-1" checked={markPaid} onChange={(e) => setMarkPaid(e.target.checked)} />
          <span>Already paid — record as <b>Paid</b> now (skips the approval step; you have approval rights). Otherwise it is saved as <b>Pending</b>.</span>
        </label>
      ) : null}
      {shownError ? <p className="text-sm text-red-400" role="alert">{shownError}</p> : null}
      <div className="flex gap-3">
        <Button onClick={submit} isLoading={busy} disabled={busy}>{submitLabel}</Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>Cancel</Button>
      </div>
    </div>
  );
}
