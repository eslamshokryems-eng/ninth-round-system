import type { Result } from "@9thround/shared-kernel";
import type {
  ExpenseAttachment, ExpenseCategoryItem, ExpenseFilters, ExpenseInput, ExpenseRecord, ExpenseSummary, NewAttachment,
} from "./expenses-management";

export interface ExpensesManagementRepository {
  list(filters: ExpenseFilters): Promise<Result<ExpenseRecord[]>>;
  /** Every expense matching the filters (no 1,000-row cap), read in pages; used by Export to Excel. */
  listAll(filters: ExpenseFilters): Promise<Result<ExpenseRecord[]>>;
  get(id: string): Promise<Result<ExpenseRecord>>;
  create(input: ExpenseInput & { attachment: ExpenseAttachment | null; markPaid: boolean }): Promise<Result<ExpenseRecord>>;
  update(id: string, expectedUpdatedAt: string, input: ExpenseInput): Promise<Result<ExpenseRecord>>;
  approve(id: string): Promise<Result<ExpenseRecord>>;
  reject(id: string, reason: string): Promise<Result<ExpenseRecord>>;
  markPaid(id: string): Promise<Result<ExpenseRecord>>;
  cancel(id: string, reason: string): Promise<Result<ExpenseRecord>>;
  uploadAttachment(branchId: string, file: NewAttachment): Promise<Result<ExpenseAttachment>>;
  setAttachment(id: string, attachment: ExpenseAttachment | null): Promise<Result<ExpenseRecord>>;
  attachmentUrl(path: string): Promise<Result<string>>;
  listCategories(includeInactive: boolean): Promise<Result<ExpenseCategoryItem[]>>;
  saveCategory(id: string | null, name: string, sortOrder: number | null): Promise<Result<ExpenseCategoryItem>>;
  setCategoryActive(id: string, active: boolean): Promise<Result<ExpenseCategoryItem>>;
  summary(branchId: string, from: string, to: string): Promise<Result<ExpenseSummary>>;
  listBranches(): Promise<Result<{ id: string; name: string }[]>>;
}
