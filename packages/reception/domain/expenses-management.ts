/** Expenses Management (migration 20261202000001). Money out = expenses with status "paid" only. */
export type ExpenseStatus = "pending" | "approved" | "paid" | "rejected" | "cancelled";
export type ExpensePaymentMethod = "cash" | "card" | "bank_transfer" | "instapay" | "vodafone_cash";
export type ExpensePaidFrom = "cash_drawer" | "bank_account" | "mobile_wallet";

export const EXPENSE_PAYMENT_METHODS: { value: ExpensePaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "instapay", label: "InstaPay" },
  { value: "vodafone_cash", label: "Vodafone Cash" },
];
export const PAID_FROM_LABEL: Record<ExpensePaidFrom, string> = {
  cash_drawer: "Branch cash drawer",
  bank_account: "Bank account",
  mobile_wallet: "Mobile wallet",
};
/** Same rule as public.expense_paid_from(): "Paid from" always follows the payment method. */
export function paidFromFor(method: ExpensePaymentMethod): ExpensePaidFrom {
  if (method === "cash") return "cash_drawer";
  if (method === "card" || method === "bank_transfer") return "bank_account";
  return "mobile_wallet";
}

export interface ExpenseCategoryItem {
  id: string;
  name: string;
  isActive: boolean;
  sortOrder: number;
}

export interface ExpenseAttachment {
  path: string;
  name: string | null;
  type: string | null;
}

export interface ExpenseRecord {
  id: string;
  expenseNumber: string;
  branchId: string;
  branchName: string | null;
  categoryId: string;
  categoryName: string;
  expenseDate: string;
  description: string;
  amount: number;
  paymentMethod: ExpensePaymentMethod;
  paidFrom: ExpensePaidFrom;
  vendorName: string | null;
  notes: string | null;
  status: ExpenseStatus;
  attachment: ExpenseAttachment | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  approvedByName: string | null;
  approvedAt: string | null;
  paidByName: string | null;
  paidAt: string | null;
  rejectedByName: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  cancelledByName: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  cancelledFromStatus: ExpenseStatus | null;
}

export interface ExpenseFilters {
  branchId: string;
  from?: string | null;
  to?: string | null;
  status?: ExpenseStatus | null;
  categoryId?: string | null;
  paymentMethod?: ExpensePaymentMethod | null;
  search?: string | null;
}

export interface ExpenseInput {
  branchId: string;
  categoryId: string;
  expenseDate: string;
  description: string;
  amount: number;
  paymentMethod: ExpensePaymentMethod;
  vendorName: string | null;
  notes: string | null;
}

export interface NewAttachment {
  fileName: string;
  contentType: string;
  data: Blob | ArrayBuffer;
}

export interface LabelTotal { label: string; total: number; count?: number }
export interface ExpenseSummary {
  paidTotal: number;
  paidCount: number;
  pendingTotal: number;
  pendingCount: number;
  approvedTotal: number;
  approvedCount: number;
  rejectedCount: number;
  cancelledCount: number;
  byCategory: LabelTotal[];
  byMethod: LabelTotal[];
  byPaidFrom: LabelTotal[];
  daily: { date: string; total: number }[];
  weekly: { weekStart: string; total: number }[];
  monthly: { month: string; total: number }[];
  revenueVisible: boolean;
  membershipRevenue: number | null;
  otherSalesRevenue: number | null;
  revenueTotal: number | null;
  netOperating: number | null;
  revenueByMethod: LabelTotal[];
  monthlyRevenue: { month: string; total: number }[];
}

export const ATTACHMENT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
