import { domainError, err } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { ExpensesManagementRepository } from "../domain/expenses-management-repository";
import {
  ATTACHMENT_MAX_BYTES, ATTACHMENT_TYPES, EXPENSE_PAYMENT_METHODS,
  type ExpenseAttachment, type ExpenseCategoryItem, type ExpenseFilters, type ExpenseInput, type ExpenseRecord,
  type ExpenseSummary, type NewAttachment,
} from "../domain/expenses-management";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const sizeOf = (d: Blob | ArrayBuffer) => ("size" in d ? d.size : d.byteLength);

/** Cheap, obvious checks before the network; the database functions enforce the same rules (and permissions) again. */
export function validateExpenseInput(i: ExpenseInput): string | null {
  if (!i.branchId) return "Choose a branch.";
  if (!i.categoryId) return "Choose a category.";
  if (!DATE.test(i.expenseDate)) return "Enter the expense date.";
  if (!i.description.trim()) return "Write a short description.";
  if (!Number.isFinite(i.amount) || i.amount <= 0) return "Amount must be greater than 0.";
  if (Math.round(i.amount * 100) !== i.amount * 100) return "Amount can have at most 2 decimals.";
  if (!EXPENSE_PAYMENT_METHODS.some((m) => m.value === i.paymentMethod)) return "Choose a payment method.";
  return null;
}

export function validateAttachment(f: NewAttachment): string | null {
  if (!(ATTACHMENT_TYPES as readonly string[]).includes(f.contentType)) return "Attach a JPG, PNG, WEBP image or a PDF.";
  if (sizeOf(f.data) > ATTACHMENT_MAX_BYTES) return "The file is larger than 10 MB.";
  if (sizeOf(f.data) === 0) return "The file is empty.";
  return null;
}

const invalid = (message: string) => err(domainError("EXPENSE_INVALID", message));

export class ExpensesManagement {
  constructor(private readonly repo: ExpensesManagementRepository) {}

  list(filters: ExpenseFilters): Promise<Result<ExpenseRecord[]>> { return this.repo.list(filters); }
  listAll(filters: ExpenseFilters): Promise<Result<ExpenseRecord[]>> { return this.repo.listAll(filters); }
  get(id: string): Promise<Result<ExpenseRecord>> { return this.repo.get(id); }

  async create(input: ExpenseInput, options: { attachment?: NewAttachment | null; markPaid?: boolean } = {}): Promise<Result<ExpenseRecord>> {
    const problem = validateExpenseInput(input);
    if (problem) return invalid(problem);
    let attachment: ExpenseAttachment | null = null;
    if (options.attachment) {
      const fileProblem = validateAttachment(options.attachment);
      if (fileProblem) return invalid(fileProblem);
      const uploaded = await this.repo.uploadAttachment(input.branchId, options.attachment);
      if (uploaded.isErr) return uploaded;
      attachment = uploaded.value;
    }
    return this.repo.create({ ...normalize(input), attachment, markPaid: options.markPaid === true });
  }

  update(id: string, expectedUpdatedAt: string, input: ExpenseInput): Promise<Result<ExpenseRecord>> {
    const problem = validateExpenseInput(input);
    if (problem) return Promise.resolve(invalid(problem));
    return this.repo.update(id, expectedUpdatedAt, normalize(input));
  }

  approve(id: string) { return this.repo.approve(id); }
  markPaid(id: string) { return this.repo.markPaid(id); }
  reject(id: string, reason: string) {
    return reason.trim().length < 3 ? Promise.resolve(invalid("Write the reason for rejecting this expense.")) : this.repo.reject(id, reason.trim());
  }
  cancel(id: string, reason: string) {
    return reason.trim().length < 3 ? Promise.resolve(invalid("Write the reason for cancelling this expense.")) : this.repo.cancel(id, reason.trim());
  }

  async replaceAttachment(expense: Pick<ExpenseRecord, "id" | "branchId">, file: NewAttachment): Promise<Result<ExpenseRecord>> {
    const fileProblem = validateAttachment(file);
    if (fileProblem) return invalid(fileProblem);
    const uploaded = await this.repo.uploadAttachment(expense.branchId, file);
    if (uploaded.isErr) return uploaded;
    return this.repo.setAttachment(expense.id, uploaded.value);
  }
  attachmentUrl(path: string) { return this.repo.attachmentUrl(path); }

  listCategories(includeInactive = false): Promise<Result<ExpenseCategoryItem[]>> { return this.repo.listCategories(includeInactive); }
  saveCategory(id: string | null, name: string, sortOrder: number | null = null) {
    return name.trim() ? this.repo.saveCategory(id, name.trim(), sortOrder) : Promise.resolve(invalid("Enter a category name."));
  }
  setCategoryActive(id: string, active: boolean) { return this.repo.setCategoryActive(id, active); }

  summary(branchId: string, from: string, to: string): Promise<Result<ExpenseSummary>> {
    if (!DATE.test(from) || !DATE.test(to) || to < from) return Promise.resolve(invalid("Choose a valid date range."));
    return this.repo.summary(branchId, from, to);
  }
  listBranches() { return this.repo.listBranches(); }
}

function normalize(i: ExpenseInput): ExpenseInput {
  return { ...i, description: i.description.trim(), vendorName: i.vendorName?.trim() || null, notes: i.notes?.trim() || null };
}
