"use client";

import {
  bonusLabel,
  saleDiscountAmount,
  saleEndDates,
  salePaymentsTotal,
  type DiscountType,
  type SalePaymentMethod,
  type SaleTerms,
} from "@9thround/shared-kernel";
import { formatDate, isIsoDate } from "../../lib/dates";
import { Button } from "../../components/ui/button";
import { TextField } from "../../components/ui/text-field";
import { SelectField } from "../../components/ui/select-field";

export const SALE_PAYMENT_METHODS: { value: SalePaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "visa", label: "Visa" },
  { value: "instapay", label: "Instapay" },
  { value: "vodafone_cash", label: "Vodafone Cash" },
];

const EXTRA_DAY_PICKS = [0, 1, 7, 14];
const BONUS_PICKS = [0, 1, 2, 3];

export interface SalePaymentRow {
  method: SalePaymentMethod | "";
  /** "" on the only row = the whole final price. */
  amountText: string;
  reference: string;
}

/** The money / time part of a sale: Add Member, Renew, Add Package, Upgrade and Convert lead all use it. */
export interface SaleFormState {
  priceText: string;
  /** "package" = the package's own days; a number = that many calendar months. */
  duration: "package" | number;
  extraDaysText: string;
  bonusMonths: number;
  discountType: DiscountType;
  discountText: string;
  payments: SalePaymentRow[];
  receiptNumber: string;
  receiptReason: string;
}

export function initialSaleForm(priceText = ""): SaleFormState {
  return {
    priceText,
    duration: "package",
    extraDaysText: "0",
    bonusMonths: 0,
    discountType: "amount",
    discountText: "0",
    payments: [{ method: "", amountText: "", reference: "" }],
    receiptNumber: "",
    receiptReason: "",
  };
}

export interface SaleSummary {
  price: number;
  discount: number;
  finalPrice: number;
  paid: number;
  due: number;
  paidEnd: string | null;
  end: string | null;
  bonusDays: number;
  /** null while something is missing; `problem` says what. */
  terms: SaleTerms | null;
  problem: string | null;
}

function num(text: string): number {
  const n = Number(text);
  return Number.isFinite(n) ? n : NaN;
}

/** Live preview with the same arithmetic as public.sale_terms(); the database checks everything again on save. */
export function summarizeSale(state: SaleFormState, startDate: string, presetDays: number | null, isSuperAdmin: boolean): SaleSummary {
  const price = num(state.priceText || "0");
  const discountValue = num(state.discountText || "0");
  const extraDays = num(state.extraDaysText || "0");
  const discount = Number.isFinite(price) && Number.isFinite(discountValue) ? saleDiscountAmount(price, state.discountType, discountValue) : 0;
  const finalPrice = Number.isFinite(price) ? Math.max(0, Math.round((price - discount) * 100) / 100) : 0;
  const onlyRow = state.payments.length === 1;
  const payments = state.payments.map((p) => ({
    method: p.method,
    amount: onlyRow && p.amountText.trim() === "" ? finalPrice : num(p.amountText || "0"),
    reference: p.reference.trim() || null,
  }));
  const valid = payments.filter((p) => p.method !== "" && Number.isFinite(p.amount) && p.amount > 0);
  const paid = salePaymentsTotal(valid.map((p) => ({ method: p.method as SalePaymentMethod, amount: p.amount, reference: p.reference })));
  const due = Math.max(0, Math.round((finalPrice - paid) * 100) / 100);

  const durationMonths = state.duration === "package" ? null : state.duration;
  const dates =
    isIsoDate(startDate) && (presetDays !== null || durationMonths !== null) && Number.isInteger(extraDays) && extraDays >= 0
      ? saleEndDates(startDate, presetDays ?? 0, { durationMonths, extraDays, bonusMonths: state.bonusMonths, bonusDays: 0 })
      : null;

  let problem: string | null = null;
  if (presetDays === null) problem = "Choose a package.";
  else if (!Number.isFinite(price) || price < 0) problem = "Enter the price.";
  else if (!Number.isFinite(discountValue) || discountValue < 0) problem = "The discount can't be negative.";
  else if (state.discountType === "percent" && discountValue > 100) problem = "A percent discount is 0 to 100.";
  else if (discount > price) problem = "The discount is more than the price.";
  else if (!Number.isInteger(extraDays) || extraDays < 0 || extraDays > 366) problem = "Extra days must be 0 to 366.";
  else if (!dates) problem = "Enter a valid start date.";
  else if (payments.some((p) => p.method === "" && Number.isFinite(p.amount) && p.amount > 0)) problem = "Choose how each payment was paid.";
  else if (payments.some((p) => !Number.isFinite(p.amount) || p.amount < 0)) problem = "Check the payment amounts.";
  else if (paid > finalPrice) problem = "The payments are more than the final price.";
  else if (isSuperAdmin && state.receiptNumber.trim() && !state.receiptReason.trim()) problem = "Write why you are typing the receipt number.";

  const terms: SaleTerms | null = problem
    ? null
    : {
        durationMonths,
        extraDays,
        bonusMonths: state.bonusMonths,
        bonusDays: 0,
        discountType: state.discountType,
        discountValue,
        payments: valid.map((p) => ({ method: p.method as SalePaymentMethod, amount: p.amount, reference: p.reference })),
        receiptOverride:
          isSuperAdmin && state.receiptNumber.trim() ? { number: state.receiptNumber.trim(), reason: state.receiptReason.trim() } : null,
      };
  return { price, discount, finalPrice, paid, due, paidEnd: dates?.paidEnd ?? null, end: dates?.end ?? null, bonusDays: dates?.bonusDays ?? 0, terms, problem };
}

/** The largest payment's method, for the old single-method column (the database does the same). */
export function mainPaymentMethod(terms: SaleTerms | null): SalePaymentMethod {
  const top = [...(terms?.payments ?? [])].sort((a, b) => b.amount - a.amount)[0];
  return top?.method ?? "cash";
}

export interface SaleTermsFieldsProps {
  state: SaleFormState;
  onChange: (next: SaleFormState) => void;
  startDate: string;
  /** The chosen package's days (null = no package yet). */
  presetDays: number | null;
  isSuperAdmin: boolean;
  testId?: string;
}

const money = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP`;

export function SaleTermsFields({ state, onChange, startDate, presetDays, isSuperAdmin, testId = "sale" }: SaleTermsFieldsProps) {
  const s = summarizeSale(state, startDate, presetDays, isSuperAdmin);
  const set = (patch: Partial<SaleFormState>) => onChange({ ...state, ...patch });
  const setPayment = (i: number, patch: Partial<SalePaymentRow>) =>
    set({ payments: state.payments.map((p, j) => (j === i ? { ...p, ...patch } : p)) });

  return (
    <div className="space-y-4" data-testid={`${testId}-terms`}>
      <div>
        <p className="mb-2 text-xs font-medium text-muted">Duration</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label="Months"
            value={state.duration === "package" ? "package" : String(state.duration)}
            onChange={(e) => set({ duration: e.target.value === "package" ? "package" : Number(e.target.value) })}
          >
            <option value="package">{presetDays !== null ? `Package length (${presetDays} days)` : "Package length"}</option>
            {[0, 1, 2, 3, 4, 5, 6, 9, 12].map((m) => (
              <option key={m} value={m}>
                {m} month{m === 1 ? "" : "s"}
              </option>
            ))}
          </SelectField>
          <div className="space-y-2">
            <TextField label="Extra days" type="number" min={0} max={366} value={state.extraDaysText} onChange={(e) => set({ extraDaysText: e.target.value })} />
            <div className="flex flex-wrap gap-2">
              {EXTRA_DAY_PICKS.map((d) => (
                <Button key={d} type="button" size="sm" variant={state.extraDaysText === String(d) ? "primary" : "secondary"} onClick={() => set({ extraDaysText: String(d) })}>
                  {d === 0 ? "None" : d === 1 ? "1 day" : d === 7 ? "1 week" : "2 weeks"}
                </Button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div>
        <p className="mb-2 text-xs font-medium text-muted">Free bonus time</p>
        <div className="flex flex-wrap gap-2">
          {BONUS_PICKS.map((m) => (
            <Button key={m} type="button" size="sm" variant={state.bonusMonths === m ? "primary" : "secondary"} onClick={() => set({ bonusMonths: m })}>
              {m === 0 ? "None" : `${m} month${m === 1 ? "" : "s"}`}
            </Button>
          ))}
        </div>
      </div>

      {s.end ? (
        <p className="text-sm text-muted" data-testid={`${testId}-end`}>
          Ends <span className="font-medium text-ink">{formatDate(s.end)}</span>
          {s.bonusDays > 0 ? (
            <>
              {" "}
              (paid until {formatDate(s.paidEnd)}, <span className="text-success">{bonusLabel(s.bonusDays)} free</span>)
            </>
          ) : null}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Price (EGP)" type="number" min={0} value={state.priceText} onChange={(e) => set({ priceText: e.target.value })} />
        <SelectField label="Discount type" value={state.discountType} onChange={(e) => set({ discountType: e.target.value as DiscountType })}>
          <option value="amount">Amount (EGP)</option>
          <option value="percent">Percent (%)</option>
        </SelectField>
        <TextField
          label={state.discountType === "percent" ? "Discount %" : "Discount (EGP)"}
          type="number"
          min={0}
          value={state.discountText}
          onChange={(e) => set({ discountText: e.target.value })}
        />
      </div>

      <div className="flex items-center justify-between rounded-lg bg-subtle px-4 py-3">
        <span className="text-sm text-muted">Final price</span>
        <span className="text-lg font-semibold tabular-nums text-ink" data-testid={`${testId}-final`}>
          {s.discount > 0 ? <span className="mr-2 text-sm font-normal text-muted line-through">{money(s.price)}</span> : null}
          {money(s.finalPrice)}
        </span>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium text-muted">Payments</p>
        {state.payments.map((p, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
            <SelectField label={`Method ${i + 1}`} value={p.method} onChange={(e) => setPayment(i, { method: e.target.value as SalePaymentMethod })}>
              <option value="">Choose…</option>
              {SALE_PAYMENT_METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Amount (EGP)"
              type="number"
              min={0}
              placeholder={state.payments.length === 1 ? String(s.finalPrice) : ""}
              value={p.amountText}
              onChange={(e) => setPayment(i, { amountText: e.target.value })}
            />
            <TextField label="Reference (optional)" value={p.reference} onChange={(e) => setPayment(i, { reference: e.target.value })} />
            <div className="self-end">
              {state.payments.length > 1 ? (
                <Button type="button" size="sm" variant="ghost" onClick={() => set({ payments: state.payments.filter((_, j) => j !== i) })}>
                  Remove
                </Button>
              ) : null}
            </div>
          </div>
        ))}
        {state.payments.length < 6 ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() =>
              set({
                payments: [
                  ...state.payments.map((p) => (state.payments.length === 1 && p.amountText.trim() === "" ? { ...p, amountText: String(s.finalPrice) } : p)),
                  { method: "", amountText: "", reference: "" },
                ],
              })
            }
          >
            + Add payment method
          </Button>
        ) : null}
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm" data-testid={`${testId}-due`}>
          <span className="text-muted">
            Paid now: <span className="font-medium text-ink">{money(s.paid)}</span>
          </span>
          <span className={s.due > 0 ? "font-medium text-warning" : "text-muted"}>
            {s.due > 0 ? `Balance due: ${money(s.due)}` : "Fully paid"}
          </span>
        </div>
      </div>

      {isSuperAdmin ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label="Receipt number (leave empty for automatic)"
            value={state.receiptNumber}
            onChange={(e) => set({ receiptNumber: e.target.value })}
          />
          {state.receiptNumber.trim() ? (
            <TextField label="Why type it by hand?" value={state.receiptReason} onChange={(e) => set({ receiptReason: e.target.value })} />
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-muted">The receipt number is given automatically when you save.</p>
      )}

      {s.problem ? <p className="text-xs text-muted">{s.problem}</p> : null}
    </div>
  );
}
