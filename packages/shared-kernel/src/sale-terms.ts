/**
 * Sale terms of the flexible sale form (supabase/migrations/20261229000003_flexible_sale_form.sql): duration in months
 * + extra days, bonus time, amount or percent discount, split payments, and a super admin's typed receipt number.
 * Shared by Reception (register / renew / add package / upgrade) and Sales (convert a lead). The database computes and
 * checks everything again; these helpers only drive the live preview, with the same arithmetic.
 */
export type SalePaymentMethod = "cash" | "visa" | "instapay" | "vodafone_cash";
export type DiscountType = "amount" | "percent";

export interface SalePayment {
  method: SalePaymentMethod;
  amount: number;
  reference: string | null;
}

export interface SaleTerms {
  /** null = the package's own number of days. */
  durationMonths: number | null;
  extraDays: number;
  bonusMonths: number;
  bonusDays: number;
  discountType: DiscountType;
  discountValue: number;
  payments: SalePayment[];
  /** Super admin only: keep a hand-typed receipt number (with a reason) instead of the automatic one. */
  receiptOverride: { number: string; reason: string } | null;
}

function parts(iso: string): [number, number, number] {
  const [y = 0, m = 1, d = 1] = iso.split("-").map(Number);
  return [y, m, d];
}

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDaysIsoUtc(iso: string, days: number): string {
  const [y, m, d] = parts(iso);
  return toIso(new Date(Date.UTC(y, m - 1, d + days)));
}

/** Calendar months, like PostgreSQL's date + interval 'n months' (Jan 31 + 1 month = Feb 28). */
export function addMonthsIso(iso: string, months: number): string {
  const [y, m, d] = parts(iso);
  const targetMonth = m - 1 + months;
  const lastDay = new Date(Date.UTC(y, targetMonth + 1, 0)).getUTCDate();
  return toIso(new Date(Date.UTC(y, targetMonth, Math.min(d, lastDay))));
}

export function daysBetween(fromIso: string, toIsoDate: string): number {
  const [y1, m1, d1] = parts(fromIso);
  const [y2, m2, d2] = parts(toIsoDate);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/** Same as public.sale_terms(): paid end, end with bonus, bonus days. */
export function saleEndDates(
  startIso: string,
  presetDays: number,
  terms: Pick<SaleTerms, "durationMonths" | "extraDays" | "bonusMonths" | "bonusDays">,
): { paidEnd: string; end: string; bonusDays: number } {
  const paidEnd =
    terms.durationMonths === null
      ? addDaysIsoUtc(startIso, presetDays + terms.extraDays)
      : addDaysIsoUtc(addMonthsIso(startIso, terms.durationMonths), terms.extraDays);
  const end = addDaysIsoUtc(addMonthsIso(paidEnd, terms.bonusMonths), terms.bonusDays);
  return { paidEnd, end, bonusDays: daysBetween(paidEnd, end) };
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** The discount in EGP, as the database stores it (percent rounded to 2 decimals). */
export function saleDiscountAmount(price: number, type: DiscountType, value: number): number {
  if (!Number.isFinite(price) || !Number.isFinite(value) || value <= 0) return 0;
  return type === "percent" ? round2((price * value) / 100) : round2(value);
}

export function salePaymentsTotal(payments: SalePayment[]): number {
  return round2(payments.reduce((sum, p) => sum + (Number.isFinite(p.amount) ? p.amount : 0), 0));
}

export type SalePaymentStatus = "paid" | "partial" | "unpaid";

export function salePaymentStatus(paid: number, finalPrice: number): SalePaymentStatus {
  if (paid >= finalPrice) return "paid";
  if (paid > 0) return "partial";
  return "unpaid";
}

/** "+1 month" for 28-31 days, "+2 months" for 59-62, "+3 months" for 89-92, else "+N days". */
export function bonusLabel(bonusDays: number): string | null {
  if (!bonusDays) return null;
  for (const months of [1, 2, 3, 6, 12]) {
    const low = months * 28 + Math.floor(months / 2);
    const high = months * 31;
    if (bonusDays >= low && bonusDays <= high) return `+${months} month${months === 1 ? "" : "s"}`;
  }
  return `+${bonusDays} day${bonusDays === 1 ? "" : "s"}`;
}

/** The optional RPC arguments for a sale made with the flexible form (all four sale RPCs take the same names). */
export function saleTermsRpcArgs(terms: SaleTerms | null | undefined): Record<string, unknown> {
  if (!terms) return {};
  return {
    p_payments: terms.payments.map((p) => ({ method: p.method, amount: round2(p.amount), reference: p.reference?.trim() || null })),
    p_duration_months: terms.durationMonths,
    p_extra_days: terms.extraDays,
    p_bonus_months: terms.bonusMonths,
    p_bonus_days: terms.bonusDays,
    p_discount_type: terms.discountType,
    p_discount_value: round2(terms.discountValue),
    p_receipt_reason: terms.receiptOverride?.reason ?? null,
  };
}

/** The receipt number to send: the super admin's typed one, else empty (the database assigns one). */
export function saleReceiptNumber(terms: SaleTerms | null | undefined, legacyTyped: string): string {
  if (!terms) return legacyTyped.trim();
  return terms.receiptOverride?.number.trim() ?? "";
}
