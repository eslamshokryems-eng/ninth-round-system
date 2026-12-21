import { ok } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { DashboardRepository } from "../domain/dashboard-repository";
import type { DashboardStats } from "../domain/dashboard-stats";
import type { RegistrationRepository } from "../domain/registration-repository";
import type { RegisterMembershipInput, RegisterMembershipOutput } from "../domain/registration";
import type { MemberSearchRepository } from "../domain/member-search-repository";
import type { MemberExportRow, MemberSearchResult } from "../domain/member-search-result";
import type { RenewalRepository } from "../domain/renewal-repository";
import type { RenewMembershipInput, RenewMembershipOutput } from "../domain/renewal";
import type { AdditionalMembershipRepository } from "../domain/additional-membership-repository";
import type { SellAdditionalMembershipInput, SellAdditionalMembershipOutput } from "../domain/additional-membership";
import type { MemberDetailRepository } from "../domain/member-detail-repository";
import type { MemberDetail } from "../domain/member-detail";
import type { UpdateMemberRepository } from "../domain/update-member-repository";
import type { UpdateMemberInput } from "../domain/update-member";
import type { DeleteMemberRepository } from "../domain/delete-member-repository";
import type { CheckInRepository } from "../domain/check-in-repository";
import type { CheckInHistoryEntry, CheckInMemberOutput, RecentCheckInEntry, TodayCheckInEntry } from "../domain/check-in";
import type { MemberPhotoRepository } from "../domain/member-photo-repository";
import type { UploadMemberPhotoInput, UploadMemberPhotoOutput } from "../domain/member-photo";
import type { ExpenseRepository } from "../domain/expense-repository";
import type { Expense, RecordExpenseInput } from "../domain/expense";
import type { EquipmentSaleRepository } from "../domain/equipment-sale-repository";
import type { EquipmentSale, RecordEquipmentSaleInput } from "../domain/equipment-sale";
import type { PerformanceReportRepository } from "../domain/performance-report-repository";
import type {
  PerformanceReportInput,
  PerformanceRow,
  SalesByProgramEntry,
  SalesDailyTrendPoint,
  SalesTransaction,
  SalesTransactionsInput,
} from "../domain/performance-report";
import type { PerformanceTargetRepository } from "../domain/performance-target-repository";
import type {
  CreatePerformanceTargetInput,
  ListPerformanceTargetsInput,
  PerformanceTarget,
  UpdatePerformanceTargetInput,
} from "../domain/performance-target";

export function buildDashboardStats(overrides: Partial<DashboardStats> = {}): DashboardStats {
  return {
    activeMembers: 0,
    newMembersToday: 0,
    expiringToday: 0,
    expiringThisWeek: 0,
    expiredMemberships: 0,
    dailyRevenue: 0,
    monthlyRevenue: 0,
    ...overrides,
  };
}

export class FakeDashboardRepository implements DashboardRepository {
  constructor(private result: Result<DashboardStats>) {}

  async getStats(): Promise<Result<DashboardStats>> {
    return this.result;
  }
}

export function fakeDashboardRepository(stats: Partial<DashboardStats> = {}): FakeDashboardRepository {
  return new FakeDashboardRepository(ok(buildDashboardStats(stats)));
}

export function buildRegisterMembershipInput(
  overrides: Partial<RegisterMembershipInput> = {},
): RegisterMembershipInput {
  return {
    branchId: "branch-1",
    fullName: "Ahmed Test",
    phone: "+201000000001",
    gender: "male",
    dateOfBirth: "1995-01-01",
    nationalId: null,
    membershipTypeId: "type-1",
    receiptNumber: "RCPT-0001",
    price: 500,
    discount: 0,
    startDate: "2026-08-06",
    paymentMethod: "cash",
    notes: null,
    address: null,
    emergencyContactName: null,
    emergencyContactPhone: null,
    photoUrl: null,
    coachId: null,
    sessionCount: null,
    programType: null,
    soldBy: "staff-1",
    ...overrides,
  };
}

export class FakeRegistrationRepository implements RegistrationRepository {
  public lastInput: RegisterMembershipInput | null = null;
  constructor(private result: Result<RegisterMembershipOutput>) {}

  async register(input: RegisterMembershipInput): Promise<Result<RegisterMembershipOutput>> {
    this.lastInput = input;
    return this.result;
  }
}

export function fakeRegistrationRepository(
  output: Partial<RegisterMembershipOutput> = {},
): FakeRegistrationRepository {
  return new FakeRegistrationRepository(
    ok({
      memberId: "member-1",
      membershipId: "membership-1",
      membershipNumber: "9R-000001",
      memberQrCode: "qr-code-1",
      ...output,
    }),
  );
}

export class FakeMemberSearchRepository implements MemberSearchRepository {
  public byQrCode = new Map<string, MemberSearchResult>();

  constructor(private result: Result<MemberSearchResult[]>) {}

  async search(): Promise<Result<MemberSearchResult[]>> {
    return this.result;
  }

  async list(): Promise<Result<MemberSearchResult[]>> {
    return this.result;
  }

  async findByQrCode(qrCode: string): Promise<Result<MemberSearchResult | null>> {
    return ok(this.byQrCode.get(qrCode) ?? null);
  }

  async listForExport(): Promise<Result<MemberExportRow[]>> {
    if (this.result.isErr) return this.result;
    return ok(this.result.value.map((m) => ({ ...m, gender: null, branchName: null, membershipTypeName: null, membershipStartDate: null })));
  }
}

export function fakeMemberSearchRepository(results: MemberSearchResult[] = []): FakeMemberSearchRepository {
  return new FakeMemberSearchRepository(ok(results));
}

export function buildRenewMembershipInput(overrides: Partial<RenewMembershipInput> = {}): RenewMembershipInput {
  return {
    memberId: "member-1",
    membershipTypeId: "type-1",
    receiptNumber: "RCPT-0002",
    price: 500,
    discount: 0,
    paymentMethod: "cash",
    notes: null,
    coachId: null,
    sessionCount: null,
    programType: null,
    soldBy: "staff-1",
    ...overrides,
  };
}

export class FakeRenewalRepository implements RenewalRepository {
  public lastInput: RenewMembershipInput | null = null;
  constructor(private result: Result<RenewMembershipOutput>) {}

  async renew(input: RenewMembershipInput): Promise<Result<RenewMembershipOutput>> {
    this.lastInput = input;
    return this.result;
  }
}

export function fakeRenewalRepository(output: Partial<RenewMembershipOutput> = {}): FakeRenewalRepository {
  return new FakeRenewalRepository(
    ok({
      membershipId: "membership-2",
      membershipNumber: "9R-000002",
      startDate: "2026-08-06",
      endDate: "2026-09-05",
      ...output,
    }),
  );
}

export function buildSellAdditionalMembershipInput(
  overrides: Partial<SellAdditionalMembershipInput> = {},
): SellAdditionalMembershipInput {
  return {
    memberId: "member-1",
    membershipTypeId: "type-pt",
    receiptNumber: "RCPT-0003",
    price: 1200,
    discount: 0,
    startDate: "2026-09-15",
    paymentMethod: "cash",
    notes: null,
    coachId: null,
    sessionCount: null,
    programType: null,
    soldBy: "staff-1",
    ...overrides,
  };
}

export class FakeAdditionalMembershipRepository implements AdditionalMembershipRepository {
  public lastInput: SellAdditionalMembershipInput | null = null;
  constructor(private result: Result<SellAdditionalMembershipOutput>) {}

  async sell(input: SellAdditionalMembershipInput): Promise<Result<SellAdditionalMembershipOutput>> {
    this.lastInput = input;
    return this.result;
  }
}

export function fakeAdditionalMembershipRepository(
  output: Partial<SellAdditionalMembershipOutput> = {},
): FakeAdditionalMembershipRepository {
  return new FakeAdditionalMembershipRepository(
    ok({
      membershipId: "membership-3",
      membershipNumber: "9R-000003",
      startDate: "2026-09-15",
      endDate: "2026-10-15",
      ...output,
    }),
  );
}

export function buildMemberDetail(overrides: Partial<MemberDetail> = {}): MemberDetail {
  return {
    memberId: "member-1",
    memberCode: "01",
    qrCode: "qr-code-1",
    photoUrl: null,
    fullName: "Ahmed Test",
    phone: "+201000000001",
    email: null,
    gender: "male",
    dateOfBirth: "1995-01-01",
    nationalId: null,
    emergencyContactName: null,
    emergencyContactPhone: null,
    address: null,
    notes: null,
    membershipHistory: [],
    ...overrides,
  };
}

export class FakeMemberDetailRepository implements MemberDetailRepository {
  public lastMemberId: string | null = null;
  constructor(private result: Result<MemberDetail>) {}

  async getById(memberId: string): Promise<Result<MemberDetail>> {
    this.lastMemberId = memberId;
    return this.result;
  }
}

export function fakeMemberDetailRepository(overrides: Partial<MemberDetail> = {}): FakeMemberDetailRepository {
  return new FakeMemberDetailRepository(ok(buildMemberDetail(overrides)));
}

export function buildUpdateMemberInput(overrides: Partial<UpdateMemberInput> = {}): UpdateMemberInput {
  return {
    memberId: "member-1",
    fullName: "Ahmed Test",
    phone: "+201000000001",
    email: null,
    gender: "male",
    dateOfBirth: "1995-01-01",
    nationalId: null,
    emergencyContactName: null,
    emergencyContactPhone: null,
    address: null,
    notes: null,
    ...overrides,
  };
}

export class FakeUpdateMemberRepository implements UpdateMemberRepository {
  public lastInput: UpdateMemberInput | null = null;
  constructor(private result: Result<void> = ok(undefined)) {}

  async update(input: UpdateMemberInput): Promise<Result<void>> {
    this.lastInput = input;
    return this.result;
  }
}

export class FakeDeleteMemberRepository implements DeleteMemberRepository {
  public lastMemberId: string | null = null;
  constructor(private result: Result<void> = ok(undefined)) {}

  async delete(memberId: string): Promise<Result<void>> {
    this.lastMemberId = memberId;
    return this.result;
  }
}

export function fakeDeleteMemberRepository(result: Result<void> = ok(undefined)): FakeDeleteMemberRepository {
  return new FakeDeleteMemberRepository(result);
}

export class FakeCheckInRepository implements CheckInRepository {
  public lastMemberId: string | null = null;
  public history: CheckInHistoryEntry[] = [];
  public recent: RecentCheckInEntry[] = [];
  public today: TodayCheckInEntry[] = [];
  constructor(private result: Result<CheckInMemberOutput>) {}

  async checkIn(memberId: string): Promise<Result<CheckInMemberOutput>> {
    this.lastMemberId = memberId;
    return this.result;
  }

  async listByMember(memberId: string): Promise<Result<CheckInHistoryEntry[]>> {
    this.lastMemberId = memberId;
    return ok(this.history);
  }

  async listRecent(): Promise<Result<RecentCheckInEntry[]>> {
    return ok(this.recent);
  }

  async listToday(): Promise<Result<TodayCheckInEntry[]>> {
    return ok(this.today);
  }

  async listByDateRange(): Promise<Result<RecentCheckInEntry[]>> {
    return ok(this.recent);
  }
}

export function fakeCheckInRepository(overrides: Partial<CheckInMemberOutput> = {}): FakeCheckInRepository {
  return new FakeCheckInRepository(
    ok({
      checkInId: "check-in-1",
      checkedInAt: "2026-08-06T10:00:00.000Z",
      alreadyCheckedIn: false,
      ...overrides,
    }),
  );
}

export function buildUploadMemberPhotoInput(
  overrides: Partial<UploadMemberPhotoInput> = {},
): UploadMemberPhotoInput {
  return {
    branchId: "branch-1",
    data: new ArrayBuffer(4),
    contentType: "image/jpeg",
    fileExtension: "jpg",
    ...overrides,
  };
}

export class FakeMemberPhotoRepository implements MemberPhotoRepository {
  public lastInput: UploadMemberPhotoInput | null = null;
  constructor(private result: Result<UploadMemberPhotoOutput>) {}

  async upload(input: UploadMemberPhotoInput): Promise<Result<UploadMemberPhotoOutput>> {
    this.lastInput = input;
    return this.result;
  }
}

export function fakeMemberPhotoRepository(
  overrides: Partial<UploadMemberPhotoOutput> = {},
): FakeMemberPhotoRepository {
  return new FakeMemberPhotoRepository(
    ok({
      path: "branch-1/some-photo.jpg",
      signedUrl: "https://example.supabase.co/storage/v1/object/sign/member-photos/branch-1/some-photo.jpg?token=abc",
      ...overrides,
    }),
  );
}

export function buildRecordExpenseInput(overrides: Partial<RecordExpenseInput> = {}): RecordExpenseInput {
  return {
    branchId: "branch-1",
    category: "utilities",
    description: null,
    amount: 1500,
    expenseDate: "2026-08-06",
    paymentMethod: "cash",
    receiptReference: null,
    notes: null,
    ...overrides,
  };
}

export class FakeExpenseRepository implements ExpenseRepository {
  public lastInput: RecordExpenseInput | null = null;
  constructor(private result: Result<Expense> = ok(buildExpense())) {}

  async record(input: RecordExpenseInput): Promise<Result<Expense>> {
    this.lastInput = input;
    return this.result;
  }

  async list(): Promise<Result<Expense[]>> {
    return ok([]);
  }
}

export function buildExpense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: "expense-1",
    category: "utilities",
    description: null,
    amount: 1500,
    expenseDate: "2026-08-06",
    paymentMethod: "cash",
    receiptReference: null,
    notes: null,
    createdAt: "2026-08-06T10:00:00.000Z",
    ...overrides,
  };
}

export function fakeExpenseRepository(overrides: Partial<Expense> = {}): FakeExpenseRepository {
  return new FakeExpenseRepository(ok(buildExpense(overrides)));
}

export function buildRecordEquipmentSaleInput(
  overrides: Partial<RecordEquipmentSaleInput> = {},
): RecordEquipmentSaleInput {
  return {
    branchId: "branch-1",
    itemName: "Boxing Gloves",
    quantity: 1,
    unitPrice: 350,
    paymentMethod: "cash",
    buyerName: null,
    buyerPhone: null,
    notes: null,
    ...overrides,
  };
}

export class FakeEquipmentSaleRepository implements EquipmentSaleRepository {
  public lastInput: RecordEquipmentSaleInput | null = null;
  constructor(private result: Result<EquipmentSale> = ok(buildEquipmentSale())) {}

  async record(input: RecordEquipmentSaleInput): Promise<Result<EquipmentSale>> {
    this.lastInput = input;
    return this.result;
  }

  async list(): Promise<Result<EquipmentSale[]>> {
    return ok([]);
  }
}

export function buildEquipmentSale(overrides: Partial<EquipmentSale> = {}): EquipmentSale {
  return {
    id: "sale-1",
    itemName: "Boxing Gloves",
    quantity: 1,
    unitPrice: 350,
    totalPrice: 350,
    paymentMethod: "cash",
    buyerName: null,
    buyerPhone: null,
    notes: null,
    createdAt: "2026-08-06T10:00:00.000Z",
    ...overrides,
  };
}

export function fakeEquipmentSaleRepository(overrides: Partial<EquipmentSale> = {}): FakeEquipmentSaleRepository {
  return new FakeEquipmentSaleRepository(ok(buildEquipmentSale(overrides)));
}

export function buildPerformanceRow(overrides: Partial<PerformanceRow> = {}): PerformanceRow {
  return {
    staffId: "staff-1",
    staffName: "Sara Ahmed",
    transactionCount: 3,
    grossRevenue: 3000,
    discountTotal: 200,
    netRevenue: 2800,
    collectedRevenue: 2800,
    ...overrides,
  };
}

export function buildSalesDailyTrendPoint(overrides: Partial<SalesDailyTrendPoint> = {}): SalesDailyTrendPoint {
  return { date: "2026-09-01", collectedRevenue: 1000, ...overrides };
}

export function buildSalesByProgramEntry(overrides: Partial<SalesByProgramEntry> = {}): SalesByProgramEntry {
  return { programType: "boxing", membershipCount: 3, collectedRevenue: 3000, ...overrides };
}

export function buildSalesTransaction(overrides: Partial<SalesTransaction> = {}): SalesTransaction {
  return {
    paymentId: "payment-1",
    paymentDate: "2026-09-01",
    memberFullName: "Omar Khaled",
    membershipNumber: "M-0001",
    programType: "boxing",
    price: 1000,
    discount: 0,
    finalPrice: 1000,
    collectedAmount: 1000,
    receiptNumber: "R-0001",
    ...overrides,
  };
}

export class FakePerformanceReportRepository implements PerformanceReportRepository {
  public lastSalesInput: PerformanceReportInput | null = null;
  public lastCoachInput: PerformanceReportInput | null = null;
  public lastDailyTrendInput: PerformanceReportInput | null = null;
  public lastByProgramInput: PerformanceReportInput | null = null;
  public lastTransactionsInput: SalesTransactionsInput | null = null;
  constructor(
    private result: Result<PerformanceRow[]> = ok([buildPerformanceRow()]),
    private dailyTrendResult: Result<SalesDailyTrendPoint[]> = ok([buildSalesDailyTrendPoint()]),
    private byProgramResult: Result<SalesByProgramEntry[]> = ok([buildSalesByProgramEntry()]),
    private transactionsResult: Result<SalesTransaction[]> = ok([buildSalesTransaction()]),
  ) {}

  async getSalesPerformance(input: PerformanceReportInput): Promise<Result<PerformanceRow[]>> {
    this.lastSalesInput = input;
    return this.result;
  }

  async getCoachPerformance(input: PerformanceReportInput): Promise<Result<PerformanceRow[]>> {
    this.lastCoachInput = input;
    return this.result;
  }

  async getSalesDailyTrend(input: PerformanceReportInput): Promise<Result<SalesDailyTrendPoint[]>> {
    this.lastDailyTrendInput = input;
    return this.dailyTrendResult;
  }

  async getSalesByProgram(input: PerformanceReportInput): Promise<Result<SalesByProgramEntry[]>> {
    this.lastByProgramInput = input;
    return this.byProgramResult;
  }

  async getSalesTransactions(input: SalesTransactionsInput): Promise<Result<SalesTransaction[]>> {
    this.lastTransactionsInput = input;
    return this.transactionsResult;
  }
}

export function fakePerformanceReportRepository(
  result: Result<PerformanceRow[]> = ok([buildPerformanceRow()]),
  dailyTrendResult: Result<SalesDailyTrendPoint[]> = ok([buildSalesDailyTrendPoint()]),
  byProgramResult: Result<SalesByProgramEntry[]> = ok([buildSalesByProgramEntry()]),
  transactionsResult: Result<SalesTransaction[]> = ok([buildSalesTransaction()]),
): FakePerformanceReportRepository {
  return new FakePerformanceReportRepository(result, dailyTrendResult, byProgramResult, transactionsResult);
}

export function buildPerformanceTarget(overrides: Partial<PerformanceTarget> = {}): PerformanceTarget {
  return {
    id: "target-1",
    staffId: "staff-1",
    staffName: "Sara Ahmed",
    branchId: "branch-1",
    category: "sales",
    periodType: "monthly",
    periodStart: "2026-09-01",
    periodEnd: "2026-09-30",
    targetAmount: 10000,
    notes: null,
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    ...overrides,
  };
}

export class FakePerformanceTargetRepository implements PerformanceTargetRepository {
  public lastListInput: ListPerformanceTargetsInput | null = null;
  public lastCreateInput: CreatePerformanceTargetInput | null = null;
  public lastUpdateInput: UpdatePerformanceTargetInput | null = null;
  public lastRemovedId: string | null = null;
  constructor(
    private listResult: Result<PerformanceTarget[]> = ok([buildPerformanceTarget()]),
    private writeResult: Result<PerformanceTarget> = ok(buildPerformanceTarget()),
    private removeResult: Result<void> = ok(undefined),
  ) {}

  async list(input: ListPerformanceTargetsInput): Promise<Result<PerformanceTarget[]>> {
    this.lastListInput = input;
    return this.listResult;
  }

  async create(input: CreatePerformanceTargetInput): Promise<Result<PerformanceTarget>> {
    this.lastCreateInput = input;
    return this.writeResult;
  }

  async update(input: UpdatePerformanceTargetInput): Promise<Result<PerformanceTarget>> {
    this.lastUpdateInput = input;
    return this.writeResult;
  }

  async remove(id: string): Promise<Result<void>> {
    this.lastRemovedId = id;
    return this.removeResult;
  }
}

export function fakePerformanceTargetRepository(
  listResult: Result<PerformanceTarget[]> = ok([buildPerformanceTarget()]),
  writeResult: Result<PerformanceTarget> = ok(buildPerformanceTarget()),
  removeResult: Result<void> = ok(undefined),
): FakePerformanceTargetRepository {
  return new FakePerformanceTargetRepository(listResult, writeResult, removeResult);
}
