import { domainError, err, ok } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import { saleReceiptNumber, saleTermsRpcArgs } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import { rpcError } from "./rpc-error";
import type { RegistrationRepository } from "../domain/registration-repository";
import type { RegisterMembershipInput, RegisterMembershipOutput } from "../domain/registration";

/** Postgres unique_violation — see supabase/migrations/20260806000003 for which columns this can mean. */
const UNIQUE_VIOLATION = "23505";
/**
 * Postgres insufficient_privilege — raised when a row-level-security
 * policy's WITH CHECK rejects the insert. For register_membership() this
 * means the calling account failed is_branch_staff()/auth_role() (e.g. the
 * account was deactivated via Manage Staff, or its branch doesn't match).
 * Previously fell through to the generic REGISTRATION_FAILED message with
 * no way for Reception to know why — this gives them an actionable next
 * step instead of a dead end.
 */
const INSUFFICIENT_PRIVILEGE = "42501";

export class SupabaseRegistrationRepository implements RegistrationRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  async register(input: RegisterMembershipInput): Promise<Result<RegisterMembershipOutput>> {
    const { data, error } = await this.client
      .rpc("register_membership", {
        p_branch_id: input.branchId,
        p_full_name: input.fullName,
        p_phone: input.phone,
        p_gender: input.gender,
        p_date_of_birth: input.dateOfBirth,
        p_national_id: input.nationalId,
        p_membership_type_id: input.membershipTypeId,
        p_receipt_number: saleReceiptNumber(input.terms, input.receiptNumber),
        p_price: input.price,
        p_discount: input.discount,
        p_start_date: input.startDate,
        p_payment_method: input.paymentMethod,
        p_notes: input.notes,
        p_address: input.address,
        p_emergency_contact_name: input.emergencyContactName,
        p_emergency_contact_phone: input.emergencyContactPhone,
        p_photo_url: input.photoUrl,
        p_coach_id: input.coachId,
        p_session_count: input.sessionCount,
        p_program_type: input.programType,
        p_sold_by: input.soldBy,
        ...saleTermsRpcArgs(input.terms),
        ...(input.terms ? { p_phone_2: input.phone2 ?? null } : {}),
        ...(input.referral
          ? {
              p_referral_source: input.referral.source,
              p_referral_detail: input.referral.detail?.trim() || null,
              p_referred_by_member_id: input.referral.referredByMemberId,
            }
          : {}),
      } as never)
      .single();

    if (error) {
      // Flexible sale form rules raise "CODE: text" (DISCOUNT_NEEDS_APPROVAL, PAYMENTS_ABOVE_PRICE, INVALID_PHONE, ...).
      if (/^[A-Z][A-Z_]{2,}:/.test(error.message)) return err(rpcError(error.message, "REGISTRATION_FAILED"));
      if (error.code === UNIQUE_VIOLATION && error.message.includes("uq_members_phone")) {
        return err(domainError("PHONE_ALREADY_REGISTERED", "This phone number is already registered."));
      }
      if (error.code === UNIQUE_VIOLATION && error.message.includes("uq_memberships_receipt_number")) {
        return err(domainError("RECEIPT_NUMBER_TAKEN", "This receipt number has already been used."));
      }
      if (error.code === INSUFFICIENT_PRIVILEGE) {
        return err(
          domainError(
            "NOT_AUTHORIZED_FOR_BRANCH",
            "Your account is not authorized to register members for this branch right now.",
          ),
        );
      }
      return err(domainError("REGISTRATION_FAILED", error.message));
    }

    // supabase-js's generic inference for a TABLE-returning RPC's .single()
    // result doesn't narrow cleanly against a hand-authored Database type
    // (no issue against a real `supabase gen types` output) — the runtime
    // shape is exactly Fn['Returns'][number], asserted explicitly here.
    const row = data as {
      member_id: string;
      membership_id: string;
      membership_number: string;
      member_qr_code: string;
    };
    return ok({
      memberId: row.member_id,
      membershipId: row.membership_id,
      membershipNumber: row.membership_number,
      memberQrCode: row.member_qr_code,
    });
  }
}
