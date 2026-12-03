import { domainError, err, ok } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import type { ExpensesManagementRepository } from "../domain/expenses-management-repository";
import type {
  ExpenseAttachment, ExpenseCategoryItem, ExpenseFilters, ExpenseInput, ExpenseRecord, ExpenseStatus, ExpenseSummary,
  ExpensePaidFrom, ExpensePaymentMethod, LabelTotal, NewAttachment,
} from "../domain/expenses-management";

const BUCKET = "expense-attachments";
const SELECT = `id, expense_number, branch_id, category_id, expense_date, description, amount, payment_method, paid_from, vendor_name, notes,
  status, attachment_path, attachment_name, attachment_type, created_at, updated_at, approved_at, paid_at, rejected_at, rejection_reason,
  cancelled_at, cancel_reason, cancelled_from_status,
  branch:branches (name), category_ref:expense_categories (name),
  creator:profiles!expenses_created_by_fkey (full_name), approver:profiles!expenses_approved_by_fkey (full_name),
  payer:profiles!expenses_paid_by_fkey (full_name), rejecter:profiles!expenses_rejected_by_fkey (full_name),
  canceller:profiles!expenses_cancelled_by_fkey (full_name)`;

type Named = { name?: string | null; full_name?: string | null } | null;
interface Row {
  id: string; expense_number: string; branch_id: string; category_id: string; expense_date: string; description: string | null;
  amount: number | string; payment_method: string; paid_from: string | null; vendor_name: string | null; notes: string | null;
  status: string; attachment_path: string | null; attachment_name: string | null; attachment_type: string | null;
  created_at: string; updated_at: string; approved_at: string | null; paid_at: string | null; rejected_at: string | null;
  rejection_reason: string | null; cancelled_at: string | null; cancel_reason: string | null; cancelled_from_status: string | null;
  branch?: Named; category_ref?: Named; creator?: Named; approver?: Named; payer?: Named; rejecter?: Named; canceller?: Named;
}

function toRecord(r: Row): ExpenseRecord {
  return {
    id: r.id, expenseNumber: r.expense_number, branchId: r.branch_id, branchName: r.branch?.name ?? null,
    categoryId: r.category_id, categoryName: r.category_ref?.name ?? "—", expenseDate: r.expense_date,
    description: r.description ?? "", amount: Number(r.amount), paymentMethod: r.payment_method as ExpensePaymentMethod,
    paidFrom: (r.paid_from ?? "cash_drawer") as ExpensePaidFrom, vendorName: r.vendor_name, notes: r.notes,
    status: r.status as ExpenseStatus,
    attachment: r.attachment_path ? { path: r.attachment_path, name: r.attachment_name, type: r.attachment_type } : null,
    createdByName: r.creator?.full_name ?? null, createdAt: r.created_at, updatedAt: r.updated_at,
    approvedByName: r.approver?.full_name ?? null, approvedAt: r.approved_at,
    paidByName: r.payer?.full_name ?? null, paidAt: r.paid_at,
    rejectedByName: r.rejecter?.full_name ?? null, rejectedAt: r.rejected_at, rejectionReason: r.rejection_reason,
    cancelledByName: r.canceller?.full_name ?? null, cancelledAt: r.cancelled_at, cancelReason: r.cancel_reason,
    cancelledFromStatus: (r.cancelled_from_status as ExpenseStatus | null) ?? null,
  };
}

const num = (v: unknown) => Number(v ?? 0);
const labels = (v: unknown): LabelTotal[] =>
  Array.isArray(v) ? v.map((x: { label: string; total: unknown; count?: unknown }) => ({ label: x.label, total: num(x.total), count: num(x.count) })) : [];

/** Maps a database error to a stable code the UI translates; the database message is kept for unexpected cases. */
function fail(error: { message: string; code?: string }, fallback: string) {
  const m = error.message;
  const code = error.code === "42501" || /permission|another branch/i.test(m) ? "EXPENSE_FORBIDDEN"
    : error.code === "55000" || /Only pending|Cannot (pay|approve|reject|cancel|attach)/.test(m) ? "EXPENSE_WRONG_STATUS"
    : error.code === "40001" || /changed by someone/.test(m) ? "EXPENSE_STALE"
    : error.code === "23505" ? "EXPENSE_CATEGORY_DUPLICATE"
    : fallback;
  return err(domainError(code, m));
}

export class SupabaseExpensesManagementRepository implements ExpensesManagementRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  private async reload(id: string): Promise<Result<ExpenseRecord>> { return this.get(id); }

  private filtered(f: ExpenseFilters) {
    let q = this.client.from("expenses").select(SELECT).eq("branch_id", f.branchId);
    if (f.from) q = q.gte("expense_date", f.from);
    if (f.to) q = q.lte("expense_date", f.to);
    if (f.status) q = q.eq("status", f.status);
    if (f.categoryId) q = q.eq("category_id", f.categoryId);
    if (f.paymentMethod) q = q.eq("payment_method", f.paymentMethod);
    return q.order("expense_date", { ascending: false }).order("created_at", { ascending: false }).order("id", { ascending: true });
  }

  private static searched(rows: ExpenseRecord[], search: string | null | undefined): ExpenseRecord[] {
    const s = search?.trim().toLowerCase();
    return s ? rows.filter((r) => [r.expenseNumber, r.description, r.vendorName ?? "", r.notes ?? ""].some((t) => t.toLowerCase().includes(s))) : rows;
  }

  async list(f: ExpenseFilters): Promise<Result<ExpenseRecord[]>> {
    const { data, error } = await this.filtered(f).limit(1000);
    if (error) return fail(error, "LIST_EXPENSES_FAILED");
    return ok(SupabaseExpensesManagementRepository.searched((data as unknown as Row[]).map(toRecord), f.search));
  }

  async listAll(f: ExpenseFilters): Promise<Result<ExpenseRecord[]>> {
    const PAGE = 1000;
    const all: ExpenseRecord[] = [];
    for (let fromRow = 0; ; fromRow += PAGE) {
      const { data, error } = await this.filtered(f).range(fromRow, fromRow + PAGE - 1);
      if (error) return fail(error, "LIST_EXPENSES_FAILED");
      const rows = data as unknown as Row[];
      all.push(...rows.map(toRecord));
      if (rows.length < PAGE) break;
    }
    return ok(SupabaseExpensesManagementRepository.searched(all, f.search));
  }

  async get(id: string): Promise<Result<ExpenseRecord>> {
    const { data, error } = await this.client.from("expenses").select(SELECT).eq("id", id).maybeSingle();
    if (error) return fail(error, "GET_EXPENSE_FAILED");
    if (!data) return err(domainError("EXPENSE_NOT_FOUND", "Expense not found."));
    return ok(toRecord(data as unknown as Row));
  }

  private async rpcThenReload(fn: string, args: Record<string, unknown>, fallback: string): Promise<Result<ExpenseRecord>> {
    const { data, error } = await this.client.rpc(fn as never, args as never);
    if (error) return fail(error, fallback);
    const id = (Array.isArray(data) ? data[0]?.id : (data as { id?: string } | null)?.id) as string | undefined;
    if (!id) return err(domainError(fallback, "No expense returned."));
    return this.reload(id);
  }

  create(i: ExpenseInput & { attachment: ExpenseAttachment | null; markPaid: boolean }) {
    return this.rpcThenReload("create_expense", {
      p_branch_id: i.branchId, p_category_id: i.categoryId, p_expense_date: i.expenseDate, p_description: i.description,
      p_amount: i.amount, p_payment_method: i.paymentMethod, p_vendor_name: i.vendorName, p_notes: i.notes,
      p_attachment_path: i.attachment?.path ?? null, p_attachment_name: i.attachment?.name ?? null,
      p_attachment_type: i.attachment?.type ?? null, p_mark_paid: i.markPaid,
    }, "CREATE_EXPENSE_FAILED");
  }

  update(id: string, expectedUpdatedAt: string, i: ExpenseInput) {
    return this.rpcThenReload("update_expense", {
      p_expense_id: id, p_expected_updated_at: expectedUpdatedAt, p_category_id: i.categoryId, p_expense_date: i.expenseDate,
      p_description: i.description, p_amount: i.amount, p_payment_method: i.paymentMethod, p_vendor_name: i.vendorName,
      p_notes: i.notes, p_branch_id: i.branchId,
    }, "UPDATE_EXPENSE_FAILED");
  }

  approve(id: string) { return this.rpcThenReload("approve_expense", { p_expense_id: id }, "APPROVE_EXPENSE_FAILED"); }
  reject(id: string, reason: string) { return this.rpcThenReload("reject_expense", { p_expense_id: id, p_reason: reason }, "REJECT_EXPENSE_FAILED"); }
  markPaid(id: string) { return this.rpcThenReload("mark_expense_paid", { p_expense_id: id }, "PAY_EXPENSE_FAILED"); }
  cancel(id: string, reason: string) { return this.rpcThenReload("cancel_expense", { p_expense_id: id, p_reason: reason }, "CANCEL_EXPENSE_FAILED"); }
  setAttachment(id: string, a: ExpenseAttachment | null) {
    return this.rpcThenReload("set_expense_attachment", { p_expense_id: id, p_path: a?.path ?? null, p_name: a?.name ?? null, p_type: a?.type ?? null },
      "ATTACH_EXPENSE_FAILED");
  }

  async uploadAttachment(branchId: string, file: NewAttachment): Promise<Result<ExpenseAttachment>> {
    const ext = (file.fileName.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
    const path = `${branchId}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
    const { error } = await this.client.storage.from(BUCKET).upload(path, file.data, { contentType: file.contentType, upsert: false });
    if (error) return err(domainError("EXPENSE_ATTACHMENT_UPLOAD_FAILED", error.message));
    return ok({ path, name: file.fileName.slice(0, 200), type: file.contentType });
  }

  async attachmentUrl(path: string): Promise<Result<string>> {
    const { data, error } = await this.client.storage.from(BUCKET).createSignedUrl(path, 300);
    if (error || !data) return err(domainError("EXPENSE_ATTACHMENT_URL_FAILED", error?.message ?? "No URL."));
    return ok(data.signedUrl);
  }

  async listCategories(includeInactive: boolean): Promise<Result<ExpenseCategoryItem[]>> {
    let q = this.client.from("expense_categories").select("id, name, is_active, sort_order");
    if (!includeInactive) q = q.eq("is_active", true);
    const { data, error } = await q.order("sort_order", { ascending: true }).order("name", { ascending: true });
    if (error) return fail(error, "LIST_EXPENSE_CATEGORIES_FAILED");
    return ok((data as { id: string; name: string; is_active: boolean; sort_order: number }[])
      .map((c) => ({ id: c.id, name: c.name, isActive: c.is_active, sortOrder: c.sort_order })));
  }

  private async categoryRpc(fn: string, args: Record<string, unknown>): Promise<Result<ExpenseCategoryItem>> {
    const { data, error } = await this.client.rpc(fn as never, args as never);
    if (error) return fail(error, "SAVE_EXPENSE_CATEGORY_FAILED");
    const c = (Array.isArray(data) ? data[0] : data) as { id: string; name: string; is_active: boolean; sort_order: number };
    return ok({ id: c.id, name: c.name, isActive: c.is_active, sortOrder: c.sort_order });
  }
  saveCategory(id: string | null, name: string, sortOrder: number | null) {
    return this.categoryRpc("save_expense_category", { p_id: id, p_name: name, p_sort_order: sortOrder });
  }
  setCategoryActive(id: string, active: boolean) { return this.categoryRpc("set_expense_category_active", { p_id: id, p_active: active }); }

  async summary(branchId: string, from: string, to: string): Promise<Result<ExpenseSummary>> {
    const { data, error } = await this.client.rpc("expense_summary" as never, { p_branch_id: branchId, p_from: from, p_to: to } as never);
    if (error) return fail(error, "EXPENSE_SUMMARY_FAILED");
    const s = data as Record<string, unknown>;
    const visible = s.revenue_visible === true;
    return ok({
      paidTotal: num(s.paid_total), paidCount: num(s.paid_count), pendingTotal: num(s.pending_total), pendingCount: num(s.pending_count),
      approvedTotal: num(s.approved_total), approvedCount: num(s.approved_count), rejectedCount: num(s.rejected_count),
      cancelledCount: num(s.cancelled_count), byCategory: labels(s.by_category), byMethod: labels(s.by_method), byPaidFrom: labels(s.by_paid_from),
      daily: ((s.daily as { date: string; total: unknown }[]) ?? []).map((d) => ({ date: d.date, total: num(d.total) })),
      weekly: ((s.weekly as { week_start: string; total: unknown }[]) ?? []).map((d) => ({ weekStart: d.week_start, total: num(d.total) })),
      monthly: ((s.monthly as { month: string; total: unknown }[]) ?? []).map((d) => ({ month: d.month, total: num(d.total) })),
      revenueVisible: visible,
      membershipRevenue: visible ? num(s.membership_revenue) : null, otherSalesRevenue: visible ? num(s.other_sales_revenue) : null,
      revenueTotal: visible ? num(s.revenue_total) : null, netOperating: visible ? num(s.net_operating) : null,
      revenueByMethod: visible ? labels(s.revenue_by_method) : [],
      monthlyRevenue: visible ? ((s.monthly_revenue as { month: string; total: unknown }[]) ?? []).map((d) => ({ month: d.month, total: num(d.total) })) : [],
    });
  }

  async listBranches(): Promise<Result<{ id: string; name: string }[]>> {
    const { data, error } = await this.client.from("branches").select("id, name").order("name", { ascending: true });
    if (error) return err(domainError("LIST_BRANCHES_FAILED", error.message));
    return ok(data as { id: string; name: string }[]);
  }
}
