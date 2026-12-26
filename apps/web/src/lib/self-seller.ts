import type { StaffCandidate } from "@9thround/identity";
import { useAuthStore } from "../features/auth/store";

/**
 * A Sales employee who enters a receipt is always its seller: "Sold By" is locked to their own account, so nobody can
 * credit a sale to someone else (or take someone else's credit) from a sales login. The database enforces the same
 * rule (supabase/migrations/20261226000001_sales_enter_receipts.sql), this only makes the form show it.
 * Returns null for every other role, which keeps the normal "Sold By" picker.
 */
export function useSelfSeller(): StaffCandidate | null {
  const role = useAuthStore((state) => state.role);
  const profileId = useAuthStore((state) => state.profileId);
  const fullName = useAuthStore((state) => state.fullName);
  const branchId = useAuthStore((state) => state.branchId);
  if (role !== "sales_employee" || !profileId) return null;
  return { profileId, fullName, role, branchId, isActive: true };
}
