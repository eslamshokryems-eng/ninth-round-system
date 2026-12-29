"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import type { CheckInHistoryEntry, Gender, MemberDetail, MembershipType, ProgramType } from "@9thround/reception";
import type { StaffCandidate } from "@9thround/identity";
import { useAuthStore } from "../../../../src/features/auth/store";
import { getReceptionModule } from "../../../../src/lib/composition-root";
import { translateErrorCode } from "../../../../src/lib/translate-error";
import { Button } from "../../../../src/components/ui/button";
import { Card } from "../../../../src/components/ui/card";
import { TextField, TextAreaField } from "../../../../src/components/ui/text-field";
import { DateField, INVALID_DATE } from "../../../../src/components/ui/date-field";
import { formatDate, isIsoDate, todayIso as todayIsoNow } from "../../../../src/lib/dates";
import { SaleTermsFields, initialSaleForm, mainPaymentMethod, summarizeSale } from "../../../../src/features/sale-form/sale-form";
import { SelectField } from "../../../../src/components/ui/select-field";
import { OptionCard } from "../../../../src/components/ui/option-card";
import { QrCodeImage } from "../../../../src/components/ui/qr-code";
import { StaffPicker } from "../../../../src/components/staff-picker";
import { useSelfSeller } from "../../../../src/lib/self-seller";
import { StatusBadge, type StatusTone } from "../../../../src/components/ui/status-badge";
import { CalendarDays, Phone } from "../../../../src/components/ui/icons";
import { deriveMembershipStatus } from "../../../../src/lib/membership-status";
import { FreezePanel } from "../../../../src/features/membership-freeze/freeze-panel";
import { BalancePanel } from "../../../../src/features/sale-form/balance-panel";
import { MemberReferralLine } from "../../../../src/features/referral/member-referral";
import { TransferPanel } from "../../../../src/features/membership-transfer/transfer-panel";
import { bonusLabel } from "@9thround/shared-kernel";
import { GuestPassesPanel } from "../../../../src/features/guests/guest-passes-panel";
import { checkInErrorText } from "../../../../src/features/membership-freeze/check-in-error";

const CAN_DELETE_MEMBER = new Set(["branch_manager", "super_admin"]);
/** Who can take money on this page (renew / add package / upgrade) and see membership prices. Sales employees can too (decision 2026-12-26): each seller enters the receipt for the money they collected, from their own account, and is locked as its seller (useSelfSeller). Coaches keep the read-only view. */
const CAN_MANAGE_PAYMENTS = new Set(["reception", "sales_employee", "branch_manager", "super_admin"]);

const GENDERS: { value: Gender; label: string }[] = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "unspecified", label: "Unspecified" },
];

const PROGRAM_TYPES: { value: ProgramType; label: string }[] = [
  { value: "ninth_round", label: "9th Round" },
  { value: "boxing", label: "Boxing" },
  { value: "kickboxing", label: "Kickboxing" },
  { value: "mma", label: "MMA" },
];

function programLabel(programType: ProgramType | null): string {
  return PROGRAM_TYPES.find((option) => option.value === programType)?.label ?? "—";
}

export default function MemberDetailPage() {
  const params = useParams<{ memberId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const memberId = params.memberId;
  const role = useAuthStore((state) => state.role);

  const [detail, setDetail] = useState<MemberDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [gender, setGender] = useState<Gender | "">("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [nationalId, setNationalId] = useState("");
  const [emergencyContactName, setEmergencyContactName] = useState("");
  const [emergencyContactPhone, setEmergencyContactPhone] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const [isQrVisible, setIsQrVisible] = useState(false);
  const [checkInFeedback, setCheckInFeedback] = useState<{ text: string; isError: boolean } | null>(null);
  const [freezeNotice, setFreezeNotice] = useState<string | null>(null);
  const [isCheckingIn, setIsCheckingIn] = useState(false);

  const [checkInHistory, setCheckInHistory] = useState<CheckInHistoryEntry[]>([]);
  const [isLoadingCheckInHistory, setIsLoadingCheckInHistory] = useState(true);

  const [isRenewOpen, setIsRenewOpen] = useState(searchParams.get("action") === "renew");
  const [membershipTypes, setMembershipTypes] = useState<MembershipType[]>([]);
  const [renewTypeId, setRenewTypeId] = useState<string | null>(null);
  const [renewSale, setRenewSale] = useState(() => initialSaleForm());
  /** "" = not edited yet -> the field shows (and submits) the automatic start date. */
  const [renewStartDate, setRenewStartDate] = useState<string | null>(null);
  const [renewError, setRenewError] = useState<string | null>(null);
  const [isRenewing, setIsRenewing] = useState(false);
  const [renewSuccess, setRenewSuccess] = useState<string | null>(null);

  const [renewWantsCoach, setRenewWantsCoach] = useState(false);
  const [renewCoach, setRenewCoach] = useState<StaffCandidate | null>(null);
  const [renewSessionCountText, setRenewSessionCountText] = useState("");
  const [renewProgramType, setRenewProgramType] = useState<ProgramType | null>(null);
  const selfSeller = useSelfSeller();
  const [pickedRenewSalesPerson, setRenewSalesPerson] = useState<StaffCandidate | null>(null);
  const renewSalesPerson = selfSeller ?? pickedRenewSalesPerson;

  const [isAddPackageOpen, setIsAddPackageOpen] = useState(false);
  const [addPackageTypeId, setAddPackageTypeId] = useState<string | null>(null);
  const [addPackageSale, setAddPackageSale] = useState(() => initialSaleForm());
  const [addPackageStartDate, setAddPackageStartDate] = useState(() => todayIsoNow());
  const [addPackageError, setAddPackageError] = useState<string | null>(null);
  const [isAddingPackage, setIsAddingPackage] = useState(false);
  const [addPackageSuccess, setAddPackageSuccess] = useState<string | null>(null);

  const [addPackageWantsCoach, setAddPackageWantsCoach] = useState(false);
  const [addPackageCoach, setAddPackageCoach] = useState<StaffCandidate | null>(null);
  const [addPackageSessionCountText, setAddPackageSessionCountText] = useState("");
  const [addPackageProgramType, setAddPackageProgramType] = useState<ProgramType | null>(null);
  const [pickedAddPackageSalesPerson, setAddPackageSalesPerson] = useState<StaffCandidate | null>(null);
  const addPackageSalesPerson = selfSeller ?? pickedAddPackageSalesPerson;

  // Upgrade Membership — a separate workflow from Renew/Add Package (see
  // docs on the investigation this feature followed from): moves the
  // member to a higher-duration package, reusing renewMembership.execute()
  // exactly as Renew does (same close-old/insert-new/record-payment
  // transaction), just with a different membershipTypeId and a
  // notes breadcrumb. Two steps (form -> confirm) per the approved design.
  const [upgradeStep, setUpgradeStep] = useState<"closed" | "form" | "confirm">("closed");
  const [upgradeTypeId, setUpgradeTypeId] = useState<string | null>(null);
  const [upgradeSale, setUpgradeSale] = useState(() => initialSaleForm());
  const [upgradeStartDate, setUpgradeStartDate] = useState<string | null>(null);
  const [pickedUpgradeSalesPerson, setUpgradeSalesPerson] = useState<StaffCandidate | null>(null);
  const upgradeSalesPerson = selfSeller ?? pickedUpgradeSalesPerson;
  const [upgradeError, setUpgradeError] = useState<string | null>(null);
  const [isUpgrading, setIsUpgrading] = useState(false);
  const [upgradeSuccess, setUpgradeSuccess] = useState<string | null>(null);

  const [isEditingCoach, setIsEditingCoach] = useState(false);
  const [coachPick, setCoachPick] = useState<StaffCandidate | null>(null);
  const [coachSessionCountText, setCoachSessionCountText] = useState("");
  const [coachProgramType, setCoachProgramType] = useState<ProgramType | null>(null);
  const [coachError, setCoachError] = useState<string | null>(null);
  const [isSavingCoach, setIsSavingCoach] = useState(false);

  const loadDetail = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    const result = await getReceptionModule().getMemberDetail.execute(memberId);
    setIsLoading(false);
    if (result.isErr) {
      setLoadError(translateErrorCode(result.error.code));
      return;
    }
    const value = result.value;
    setDetail(value);
    setFullName(value.fullName);
    setPhone(value.phone);
    setEmail(value.email ?? "");
    setGender(value.gender ?? "");
    setDateOfBirth(value.dateOfBirth ?? "");
    setNationalId(value.nationalId ?? "");
    setEmergencyContactName(value.emergencyContactName ?? "");
    setEmergencyContactPhone(value.emergencyContactPhone ?? "");
    setAddress(value.address ?? "");
    setNotes(value.notes ?? "");
  }, [memberId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const loadCheckInHistory = useCallback(async () => {
    setIsLoadingCheckInHistory(true);
    const result = await getReceptionModule().listCheckInsForMember.execute(memberId);
    setIsLoadingCheckInHistory(false);
    if (result.isOk) setCheckInHistory(result.value);
  }, [memberId]);

  useEffect(() => {
    void loadCheckInHistory();
  }, [loadCheckInHistory]);

  useEffect(() => {
    void (async () => {
      // includeUpgradeOnly: the Upgrade list needs Upgrade-only packages (e.g. "2 months"); Renew / Add Package use
      // standardMembershipTypes below, which hides them.
      const result = await getReceptionModule().listMembershipTypes.execute({ includeUpgradeOnly: true });
      if (result.isOk) setMembershipTypes(result.value);
    })();
  }, []);

  async function handleSave() {
    setErrorMessage(null);
    setSavedAt(null);
    setIsSaving(true);

    const result = await getReceptionModule().updateMember.execute({
      memberId,
      fullName: fullName.trim(),
      phone: phone.trim(),
      email: email.trim() || null,
      gender: gender || null,
      dateOfBirth: isIsoDate(dateOfBirth) ? dateOfBirth : null,
      nationalId: nationalId.trim() || null,
      emergencyContactName: emergencyContactName.trim() || null,
      emergencyContactPhone: emergencyContactPhone.trim() || null,
      address: address.trim() || null,
      notes: notes.trim() || null,
    });

    setIsSaving(false);

    if (result.isErr) {
      setErrorMessage(translateErrorCode(result.error.code));
      return;
    }
    setSavedAt(Date.now());
  }

  async function handleCheckIn() {
    setCheckInFeedback(null);
    setIsCheckingIn(true);
    const result = await getReceptionModule().checkInMember.execute(memberId);
    setIsCheckingIn(false);
    if (result.isErr) {
      setCheckInFeedback({ text: checkInErrorText(result.error), isError: true });
      return;
    }
    setCheckInFeedback({ text: result.value.alreadyCheckedIn ? "Already checked in today." : "Checked in.", isError: false });
    void loadCheckInHistory();
  }

  async function handleRenew() {
    if (!renewTypeId || !renewSalesPerson || !renewSummary.terms) return;
    setRenewError(null);
    setIsRenewing(true);

    const result = await getReceptionModule().renewMembership.execute({
      memberId,
      membershipTypeId: renewTypeId,
      receiptNumber: "",
      price: renewSummary.price,
      discount: renewSummary.discount,
      paymentMethod: mainPaymentMethod(renewSummary.terms),
      terms: renewSummary.terms,
      notes: null,
      coachId: renewWantsCoach ? (renewCoach?.profileId ?? null) : null,
      sessionCount: renewWantsCoach && renewSessionCountText.trim() ? Number(renewSessionCountText) : null,
      programType: renewProgramType,
      soldBy: renewSalesPerson.profileId,
      startDate: renewStartIso,
    });

    setIsRenewing(false);

    if (result.isErr) {
      setRenewError(translateErrorCode(result.error.code));
      return;
    }

    setRenewSuccess(`Renewed — new membership ${result.value.membershipNumber}, valid until ${formatDate(result.value.endDate)}.`);
    setIsRenewOpen(false);
    setRenewStartDate(null);
    setRenewSale(initialSaleForm());
    setRenewWantsCoach(false);
    setRenewCoach(null);
    setRenewSessionCountText("");
    setRenewProgramType(null);
    setRenewSalesPerson(null);
    void loadDetail();
  }

  /**
   * Sells a new, concurrent membership (e.g. a Personal Training package)
   * alongside whatever the member already has active — unlike Renew, this
   * never touches their existing membership(s). See
   * supabase/migrations/20260915000001.
   */
  async function handleAddPackage() {
    if (!addPackageTypeId || !addPackageSalesPerson || !addPackageSummary.terms) return;
    setAddPackageError(null);
    setIsAddingPackage(true);

    const result = await getReceptionModule().sellAdditionalMembership.execute({
      memberId,
      membershipTypeId: addPackageTypeId,
      receiptNumber: "",
      price: addPackageSummary.price,
      discount: addPackageSummary.discount,
      startDate: addPackageStartDate,
      paymentMethod: mainPaymentMethod(addPackageSummary.terms),
      terms: addPackageSummary.terms,
      notes: null,
      coachId: addPackageWantsCoach ? (addPackageCoach?.profileId ?? null) : null,
      sessionCount: addPackageWantsCoach && addPackageSessionCountText.trim() ? Number(addPackageSessionCountText) : null,
      programType: addPackageProgramType,
      soldBy: addPackageSalesPerson.profileId,
    });

    setIsAddingPackage(false);

    if (result.isErr) {
      setAddPackageError(translateErrorCode(result.error.code));
      return;
    }

    setAddPackageSuccess(`Added — new membership ${result.value.membershipNumber}, valid until ${formatDate(result.value.endDate)}.`);
    setIsAddPackageOpen(false);
    setAddPackageTypeId(null);
    setAddPackageSale(initialSaleForm());
    setAddPackageWantsCoach(false);
    setAddPackageCoach(null);
    setAddPackageSessionCountText("");
    setAddPackageProgramType(null);
    setAddPackageSalesPerson(null);
    void loadDetail();
  }

  const activeMembership = detail?.membershipHistory.find((m) => m.status === "active") ?? null;
  // Display only: the same Active / Expiring Soon / Expired rule the Members list uses.
  const headerStatus: { label: string; tone: StatusTone } | null = detail
    ? (() => {
        const d = deriveMembershipStatus(activeMembership ? activeMembership.status : null, activeMembership?.endDate ?? null);
        const tone: StatusTone = d.text === "Active" ? "success" : d.text === "Expiring Soon" ? "warning" : d.text === "Expired" ? "danger" : "neutral";
        return { label: d.text, tone };
      })()
    : null;

  // "Higher package" = greater duration_days, matched against membership_types
  // by name (membership_types.name is unique) since MembershipHistoryEntry
  // only carries the type's name, not its id — avoids touching the domain
  // type/repository just to expose an id. membershipTypes is already
  // filtered to is_active by listMembershipTypes.execute(), so inactive
  // types are excluded automatically.
  const currentMembershipType = activeMembership
    ? (membershipTypes.find((t) => t.name === activeMembership.membershipTypeName) ?? null)
    : null;
  /** Renew and Add Package never offer Upgrade-only packages. */
  const standardMembershipTypes = membershipTypes.filter((t) => !t.upgradeOnly);
  const eligibleUpgradeTypes = currentMembershipType
    ? membershipTypes.filter((t) => t.durationDays > currentMembershipType.durationDays)
    : [];
  const selectedUpgradeType = membershipTypes.find((t) => t.id === upgradeTypeId) ?? null;

  // Start / end dates for Renew and Upgrade. Pure calendar-date arithmetic on YYYY-MM-DD strings (no time-zone
  // conversion). The start date is editable (any date); untouched, it is renew_membership()'s own rule:
  // greatest(current active end date, today). End = start + the package's duration_days, as on the server.
  const todayIso = todayIsoNow();
  const autoStartIso = activeMembership && activeMembership.endDate > todayIso ? activeMembership.endDate : todayIso;
  // null = not touched -> the automatic date; otherwise what the DateField reported ("YYYY-MM-DD", "" or "invalid")
  const renewStartIso = renewStartDate ?? autoStartIso;
  const upgradeStartIso = upgradeStartDate ?? autoStartIso;
  const renewType = standardMembershipTypes.find((t) => t.id === renewTypeId) ?? null;
  const startQuickPicks = [
    { label: "Today", value: todayIso },
    ...(autoStartIso !== todayIso ? [{ label: "After current end", value: autoStartIso }] : []),
  ];
  const isSuperAdmin = role === "super_admin";
  const addPackageType = standardMembershipTypes.find((t) => t.id === addPackageTypeId) ?? null;
  const renewSummary = summarizeSale(renewSale, renewStartIso, renewType?.durationDays ?? null, isSuperAdmin);
  const addPackageSummary = summarizeSale(addPackageSale, addPackageStartDate, addPackageType?.durationDays ?? null, isSuperAdmin);
  const upgradeSummary = summarizeSale(upgradeSale, upgradeStartIso, selectedUpgradeType?.durationDays ?? null, isSuperAdmin);
  /** Preview only — same arithmetic as renew_membership()/sale_terms() with the chosen start date and terms. */
  function computeUpgradeNewExpiry(): string | null {
    if (!activeMembership || !selectedUpgradeType) return null;
    return upgradeSummary.end;
  }

  /**
   * Upgrade Membership — reuses renewMembership.execute() (the exact same
   * use case / RPC Renew already calls) with the higher-duration type's id;
   * renew_membership() already does everything an upgrade needs (close the
   * current active row, insert the new one, record the payment) — no new
   * server-side logic. Coach/session/program carry over unchanged from the
   * current membership (an upgrade changes duration, not coach assignment).
   * `notes` gets an auto-filled breadcrumb since there's no dedicated
   * upgrade-audit table — see the read-only investigation this followed.
   */
  async function handleUpgrade() {
    if (isUpgrading) return;
    if (!activeMembership || !upgradeTypeId || !upgradeSalesPerson || !selectedUpgradeType || !upgradeSummary.terms) return;
    setUpgradeError(null);
    setIsUpgrading(true);

    const result = await getReceptionModule().renewMembership.execute({
      memberId,
      membershipTypeId: upgradeTypeId,
      receiptNumber: "",
      price: upgradeSummary.price,
      discount: upgradeSummary.discount,
      paymentMethod: mainPaymentMethod(upgradeSummary.terms),
      terms: upgradeSummary.terms,
      notes: `Upgraded from ${currentMembershipType?.name ?? activeMembership.membershipTypeName} to ${selectedUpgradeType.name}`,
      coachId: activeMembership.coachId,
      sessionCount: activeMembership.sessionCount,
      programType: activeMembership.programType,
      soldBy: upgradeSalesPerson.profileId,
      startDate: upgradeStartIso,
    });

    setIsUpgrading(false);

    if (result.isErr) {
      setUpgradeError(translateErrorCode(result.error.code));
      return;
    }

    setUpgradeSuccess(
      `Upgraded to ${selectedUpgradeType.name} — new membership ${result.value.membershipNumber}, valid until ${formatDate(result.value.endDate)}.`,
    );
    setUpgradeStep("closed");
    setUpgradeTypeId(null);
    setUpgradeSale(initialSaleForm());
    setUpgradeStartDate(null);
    setUpgradeSalesPerson(null);
    void loadDetail();
  }

  function startEditCoach() {
    if (!activeMembership) return;
    setCoachPick(
      activeMembership.coachId
        ? { profileId: activeMembership.coachId, fullName: activeMembership.coachFullName, role: "coach", branchId: null, isActive: true }
        : null,
    );
    setCoachSessionCountText(activeMembership.sessionCount ? String(activeMembership.sessionCount) : "");
    setCoachProgramType(activeMembership.programType);
    setCoachError(null);
    setIsEditingCoach(true);
  }

  async function handleSaveCoach() {
    if (!activeMembership) return;
    setCoachError(null);
    setIsSavingCoach(true);

    const result = await getReceptionModule().assignMembershipCoach.execute({
      membershipId: activeMembership.membershipId,
      coachId: coachPick?.profileId ?? null,
      sessionCount: coachPick && coachSessionCountText.trim() ? Number(coachSessionCountText) : null,
      programType: coachProgramType,
    });

    setIsSavingCoach(false);

    if (result.isErr) {
      setCoachError(translateErrorCode(result.error.code));
      return;
    }
    setIsEditingCoach(false);
    void loadDetail();
  }

  async function handleDelete() {
    setDeleteError(null);
    setIsDeleting(true);

    const result = await getReceptionModule().deleteMember.execute(memberId);

    setIsDeleting(false);

    if (result.isErr) {
      setDeleteError(translateErrorCode(result.error.code));
      return;
    }

    router.replace("/members");
  }

  if (isLoading) {
    return <p className="text-muted">Loading…</p>;
  }

  if (loadError || !detail) {
    return <p className="text-danger">{loadError ?? "Something went wrong."}</p>;
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Card className="space-y-5">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-16 w-16 flex-shrink-0 items-center justify-center overflow-hidden rounded-pill bg-ink text-white ring-4 ring-subtle">
            {detail.photoUrl ? (
              // Plain <img>, not next/image: a signed Supabase Storage URL isn't a domain we can pre-register with next/image.
              <img src={detail.photoUrl} alt={detail.fullName} className="h-16 w-16 object-cover" />
            ) : (
              <span className="text-lg font-semibold" aria-hidden="true">
                {detail.fullName.trim().split(/\s+/).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join("")}
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="break-words text-2xl font-semibold tracking-tight text-ink">{detail.fullName}</h1>
              {headerStatus ? <StatusBadge label={headerStatus.label} tone={headerStatus.tone} /> : null}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-13 text-ink-2">
              <span className="font-medium tabular-nums">{detail.memberCode}</span>
              {detail.phone ? <span className="inline-flex items-center gap-1.5"><Phone className="h-3.5 w-3.5 text-muted" aria-hidden="true" />{detail.phone}</span> : null}
              {activeMembership ? (
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                  {activeMembership.membershipTypeName} · until {formatDate(activeMembership.endDate)}
                </span>
              ) : null}
            </div>
            <div className="mt-2">
              <MemberReferralLine detail={detail} canEdit={!!role && role !== "coach"} onSaved={() => void loadDetail()} />
            </div>
          </div>
        </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <Button onClick={() => void handleCheckIn()} disabled={isCheckingIn}>
          {isCheckingIn ? "Checking in…" : "Check In"}
        </Button>
        <Button variant="secondary" onClick={() => setIsQrVisible((visible) => !visible)}>
          {isQrVisible ? "Hide QR Code" : "Show QR Code"}
        </Button>
        {role && CAN_MANAGE_PAYMENTS.has(role) ? (
          <Button variant="secondary" onClick={() => setIsRenewOpen((open) => !open)}>
            {isRenewOpen ? "Cancel Renewal" : "Renew Membership"}
          </Button>
        ) : null}
        {role && CAN_MANAGE_PAYMENTS.has(role) ? (
          <Button variant="secondary" onClick={() => setIsAddPackageOpen((open) => !open)}>
            {isAddPackageOpen ? "Cancel" : "+ Add Package"}
          </Button>
        ) : null}
        {role && CAN_MANAGE_PAYMENTS.has(role) && activeMembership ? (
          <Button
            variant="secondary"
            className="!border-brand !text-brand hover:!bg-brand/10"
            onClick={() => setUpgradeStep((step) => (step === "closed" ? "form" : "closed"))}
          >
            {upgradeStep === "closed" ? "Upgrade Membership" : "Cancel Upgrade"}
          </Button>
        ) : null}
        {checkInFeedback ? (
          <span className={checkInFeedback.isError ? "text-sm text-danger" : "text-sm text-gold"}>
            {checkInFeedback.text}
          </span>
        ) : null}
        {role && CAN_DELETE_MEMBER.has(role) ? (
          <Button variant="danger" className="sm:ml-auto" onClick={() => setIsDeleteConfirmOpen((open) => !open)}>
            Delete Member
          </Button>
        ) : null}
      </div>
      </Card>

      {freezeNotice ? <p className="text-sm text-gold" data-testid="freeze-notice">{freezeNotice}</p> : null}

      {role && CAN_MANAGE_PAYMENTS.has(role) ? (
        <BalancePanel memberId={memberId} canCollect onChanged={() => void loadDetail()} />
      ) : null}

      {activeMembership && role && role !== "coach" ? (
        <TransferPanel
          key={activeMembership.membershipId}
          memberId={memberId}
          membership={activeMembership}
          role={role}
          onDone={(notice) => {
            setFreezeNotice(notice);
            void loadDetail();
          }}
        />
      ) : null}

      {activeMembership && role && role !== "coach" ? (
        <FreezePanel
          memberId={memberId}
          membership={activeMembership}
          role={role}
          onChanged={(notice) => {
            setFreezeNotice(notice);
            void loadDetail();
          }}
          onCheckIn={handleCheckIn}
        />
      ) : null}

      {role && role !== "coach" ? (
        <GuestPassesPanel
          memberId={memberId}
          membership={activeMembership}
          role={role}
          onChanged={(notice) => {
            setFreezeNotice(notice);
            void loadDetail();
          }}
        />
      ) : null}

      {isDeleteConfirmOpen ? (
        <Card className="space-y-3 border-danger/40">
          <p className="text-sm font-semibold text-danger">
            Permanently delete {detail.fullName} ({detail.memberCode})?
          </p>
          <p className="text-sm text-muted">
            This erases the member, all their memberships, payment records, and check-in history. This cannot be
            undone.
          </p>
          {deleteError ? <p className="text-sm text-danger">{deleteError}</p> : null}
          <div className="flex gap-3">
            <Button variant="danger" onClick={() => void handleDelete()} isLoading={isDeleting}>
              Yes, Delete Permanently
            </Button>
            <Button variant="secondary" type="button" onClick={() => setIsDeleteConfirmOpen(false)} disabled={isDeleting}>
              Cancel
            </Button>
          </div>
        </Card>
      ) : null}

      {isQrVisible ? (
        <Card className="flex flex-col items-center gap-2">
          <QrCodeImage value={detail.qrCode} />
          <p className="text-xs text-muted">This code identifies the member for Check-In.</p>
        </Card>
      ) : null}

      {renewSuccess ? <p className="text-sm text-gold">{renewSuccess}</p> : null}

      {isRenewOpen ? (
        <Card className="space-y-4">
          <h2 className="text-sm font-semibold text-ink">Renew Membership</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {standardMembershipTypes.map((type) => (
              <OptionCard
                key={type.id}
                label={type.name}
                isSelected={renewTypeId === type.id}
                onClick={() => {
                  setRenewTypeId(type.id);
                  if (!renewSale.priceText && type.price > 0) setRenewSale((c) => ({ ...c, priceText: String(type.price) }));
                }}
              />
            ))}
          </div>
          <DateField
            label="Start Date" testId="renew-start" required value={renewStartIso} onChange={setRenewStartDate}
            quickPicks={startQuickPicks}
          />
          <SaleTermsFields
            state={renewSale}
            onChange={setRenewSale}
            startDate={renewStartIso}
            presetDays={renewType?.durationDays ?? null}
            isSuperAdmin={isSuperAdmin}
            testId="renew"
          />
          <div>
            <p className="mb-2 text-xs font-medium text-muted">Program</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {PROGRAM_TYPES.map((option) => (
                <OptionCard
                  key={option.value}
                  label={option.label}
                  isSelected={renewProgramType === option.value}
                  onClick={() => setRenewProgramType((current) => (current === option.value ? null : option.value))}
                />
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium text-ink">
            <input
              type="checkbox"
              checked={renewWantsCoach}
              onChange={(e) => {
                setRenewWantsCoach(e.target.checked);
                if (!e.target.checked) {
                  setRenewCoach(null);
                  setRenewSessionCountText("");
                }
              }}
              className="h-4 w-4 accent-gold"
            />
            Assign a Coach
          </label>
          {renewWantsCoach ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <StaffPicker selected={renewCoach} onSelect={setRenewCoach} roleFilter="coach" label="Coach" />
              </div>
              <TextField
                label="Number of Sessions"
                type="number"
                min={1}
                value={renewSessionCountText}
                onChange={(e) => setRenewSessionCountText(e.target.value)}
              />
            </div>
          ) : null}
          <StaffPicker selected={renewSalesPerson} onSelect={setRenewSalesPerson} label="Sold By" locked={selfSeller !== null} />
          {renewError ? <p className="text-sm text-danger">{renewError}</p> : null}
          <Button
            onClick={() => void handleRenew()}
            isLoading={isRenewing}
            disabled={!renewTypeId || !renewSalesPerson || !renewSummary.terms || !isIsoDate(renewStartIso)}
          >
            Confirm Renewal
          </Button>
        </Card>
      ) : null}

      {addPackageSuccess ? <p className="text-sm text-gold">{addPackageSuccess}</p> : null}

      {isAddPackageOpen ? (
        <Card className="space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-ink">Add Package</h2>
            <p className="text-sm text-muted">
              Sells a new membership (e.g. Personal Training) alongside whatever this member already has active — it
              doesn&apos;t replace or expire their existing membership.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {standardMembershipTypes.map((type) => (
              <OptionCard
                key={type.id}
                label={type.name}
                isSelected={addPackageTypeId === type.id}
                onClick={() => {
                  setAddPackageTypeId(type.id);
                  if (!addPackageSale.priceText && type.price > 0) setAddPackageSale((c) => ({ ...c, priceText: String(type.price) }));
                }}
              />
            ))}
          </div>
          <DateField
            label="Start Date" testId="add-package-start" required value={addPackageStartDate} onChange={setAddPackageStartDate}
            quickPicks={[{ label: "Today", value: todayIso }]}
          />
          <SaleTermsFields
            state={addPackageSale}
            onChange={setAddPackageSale}
            startDate={addPackageStartDate}
            presetDays={addPackageType?.durationDays ?? null}
            isSuperAdmin={isSuperAdmin}
            testId="add-package"
          />
          <div>
            <p className="mb-2 text-xs font-medium text-muted">Program</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {PROGRAM_TYPES.map((option) => (
                <OptionCard
                  key={option.value}
                  label={option.label}
                  isSelected={addPackageProgramType === option.value}
                  onClick={() =>
                    setAddPackageProgramType((current) => (current === option.value ? null : option.value))
                  }
                />
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium text-ink">
            <input
              type="checkbox"
              checked={addPackageWantsCoach}
              onChange={(e) => {
                setAddPackageWantsCoach(e.target.checked);
                if (!e.target.checked) {
                  setAddPackageCoach(null);
                  setAddPackageSessionCountText("");
                }
              }}
              className="h-4 w-4 accent-gold"
            />
            Assign a Coach
          </label>
          {addPackageWantsCoach ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <StaffPicker selected={addPackageCoach} onSelect={setAddPackageCoach} roleFilter="coach" label="Coach" />
              </div>
              <TextField
                label="Number of Sessions"
                type="number"
                min={1}
                value={addPackageSessionCountText}
                onChange={(e) => setAddPackageSessionCountText(e.target.value)}
              />
            </div>
          ) : null}
          <StaffPicker selected={addPackageSalesPerson} onSelect={setAddPackageSalesPerson} label="Sold By" locked={selfSeller !== null} />
          {addPackageError ? <p className="text-sm text-danger">{addPackageError}</p> : null}
          <Button
            onClick={() => void handleAddPackage()}
            isLoading={isAddingPackage}
            disabled={!addPackageTypeId || !addPackageSalesPerson || !addPackageSummary.terms || !isIsoDate(addPackageStartDate)}
          >
            Confirm
          </Button>
        </Card>
      ) : null}

      {upgradeSuccess ? <p className="text-sm text-gold">{upgradeSuccess}</p> : null}

      {upgradeStep === "form" && activeMembership ? (
        <Card className="space-y-4 border-brand/30">
          <div>
            <h2 className="text-sm font-semibold text-brand">Upgrade Membership</h2>
            <p className="text-sm text-muted">
              Move this member to a higher membership package. Remaining time on their current package carries over
              to the new expiry date — this is a separate action from Renew and does not affect it.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted">Current Package</p>
              <p className="mt-1 text-sm font-medium text-ink">
                {currentMembershipType?.name ?? activeMembership.membershipTypeName}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted">Current Expiry</p>
              <p className="mt-1 text-sm font-medium text-ink">{formatDate(activeMembership.endDate)}</p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted">Status</p>
              <p className="mt-1 text-sm font-medium capitalize text-gold">{activeMembership.status}</p>
            </div>
          </div>

          {eligibleUpgradeTypes.length === 0 ? (
            <p className="text-sm text-muted">
              No upgrade options available. The member is already on the highest available package.
            </p>
          ) : (
            <>
              <div>
                <p className="mb-2 text-xs font-medium text-muted">Upgrade To</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {eligibleUpgradeTypes.map((type) => (
                    <OptionCard
                      key={type.id}
                      label={type.name}
                      isSelected={upgradeTypeId === type.id}
                      onClick={() => {
                        setUpgradeTypeId(type.id);
                        if (type.price > 0) setUpgradeSale((c) => ({ ...c, priceText: String(type.price) }));
                      }}
                    />
                  ))}
                </div>
              </div>

              {selectedUpgradeType ? (
                <>
                  <div className="grid gap-3 rounded-lg border border-line bg-surface-subtle p-4 sm:grid-cols-3">
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide text-muted">Current Package Price</p>
                      <p className="mt-1 text-lg font-semibold text-ink">
                        {activeMembership.finalPrice.toLocaleString()} EGP
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide text-muted">New Package Price</p>
                      <p className="mt-1 text-lg font-semibold text-ink">
                        {upgradeSummary.finalPrice.toLocaleString()} EGP
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide text-muted">Upgrade Difference</p>
                      <p className="mt-1 text-lg font-semibold text-brand">
                        {(upgradeSummary.finalPrice - activeMembership.finalPrice).toLocaleString()} EGP
                      </p>
                    </div>
                  </div>
                  <p className="text-sm text-muted">
                    New Expiry: <span className="font-medium text-ink">{formatDate(computeUpgradeNewExpiry())}</span>
                  </p>
                </>
              ) : null}

              <DateField
                label="Start Date" testId="upgrade-start" required value={upgradeStartIso} onChange={setUpgradeStartDate}
                quickPicks={startQuickPicks}
              />
              <SaleTermsFields
                state={upgradeSale}
                onChange={setUpgradeSale}
                startDate={upgradeStartIso}
                presetDays={selectedUpgradeType?.durationDays ?? null}
                isSuperAdmin={isSuperAdmin}
                testId="upgrade"
              />
              <StaffPicker selected={upgradeSalesPerson} onSelect={setUpgradeSalesPerson} label="Sold By" locked={selfSeller !== null} />

              {upgradeError ? <p className="text-sm text-danger">{upgradeError}</p> : null}

              <div className="flex gap-3">
                <Button variant="secondary" type="button" onClick={() => setUpgradeStep("closed")}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={() => setUpgradeStep("confirm")}
                  disabled={!upgradeTypeId || !upgradeSalesPerson || !upgradeSummary.terms || !isIsoDate(upgradeStartIso)}
                >
                  Continue
                </Button>
              </div>
            </>
          )}
        </Card>
      ) : null}

      {upgradeStep === "confirm" && activeMembership && selectedUpgradeType ? (
        <Card className="space-y-4 border-brand/40">
          <h2 className="text-sm font-semibold text-brand">Confirm Membership Upgrade</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted">Member</p>
              <p className="mt-1 text-sm font-medium text-ink">{detail.fullName}</p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted">Current → New</p>
              <p className="mt-1 text-sm font-medium text-ink">
                {currentMembershipType?.name ?? activeMembership.membershipTypeName} → {selectedUpgradeType.name}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted">Current Expiry</p>
              <p className="mt-1 text-sm font-medium text-ink">{formatDate(activeMembership.endDate)}</p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted">New Start → New Expiry</p>
              <p className="mt-1 text-sm font-medium text-ink">{formatDate(upgradeStartIso)} → {formatDate(computeUpgradeNewExpiry())}</p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">Upgrade Difference</p>
              <p className="mt-1 text-lg font-semibold text-brand">
                {(upgradeSummary.finalPrice - activeMembership.finalPrice).toLocaleString()} EGP
              </p>
            </div>
          </div>
          <p className="text-sm text-muted">This action will upgrade the member&apos;s membership.</p>
          {upgradeError ? <p className="text-sm text-danger">{upgradeError}</p> : null}
          <div className="flex gap-3">
            <Button variant="secondary" type="button" onClick={() => setUpgradeStep("form")} disabled={isUpgrading}>
              Back
            </Button>
            <Button
              type="button"
              className="!bg-brand !text-white hover:!bg-brand-hover"
              onClick={() => void handleUpgrade()}
              isLoading={isUpgrading}
              disabled={isUpgrading}
            >
              Confirm Upgrade
            </Button>
          </div>
        </Card>
      ) : null}

      <Card className="space-y-4">
        <h2 className="text-sm font-semibold text-ink">Member Details</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          <TextField label="Mobile Number" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <TextField label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <SelectField label="Gender" value={gender} onChange={(e) => setGender(e.target.value as Gender)}>
            <option value="">—</option>
            {GENDERS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectField>
          <DateField label="Date of Birth" testId="dob" value={dateOfBirth} onChange={setDateOfBirth} />
          <TextField label="National ID" value={nationalId} onChange={(e) => setNationalId(e.target.value)} />
          <TextField label="Emergency Contact Name" value={emergencyContactName} onChange={(e) => setEmergencyContactName(e.target.value)} />
          <TextField label="Emergency Contact Phone" value={emergencyContactPhone} onChange={(e) => setEmergencyContactPhone(e.target.value)} />
          <TextField label="Address" value={address} onChange={(e) => setAddress(e.target.value)} className="sm:col-span-2" />
          <TextAreaField label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} className="sm:col-span-2" />
        </div>
        {errorMessage ? <p className="text-sm text-danger">{errorMessage}</p> : null}
        {savedAt ? <p className="text-sm text-gold">Changes saved.</p> : null}
        <Button onClick={() => void handleSave()} isLoading={isSaving} disabled={!fullName.trim() || !phone.trim() || dateOfBirth === INVALID_DATE}>
          Save
        </Button>
      </Card>

      {activeMembership ? (
        <Card className="space-y-3">
          <h2 className="text-sm font-semibold text-ink">Program &amp; Coach</h2>
          {isEditingCoach ? (
            <div className="space-y-3">
              <div>
                <p className="mb-2 text-xs font-medium text-muted">Program</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {PROGRAM_TYPES.map((option) => (
                    <OptionCard
                      key={option.value}
                      label={option.label}
                      isSelected={coachProgramType === option.value}
                      onClick={() => setCoachProgramType((current) => (current === option.value ? null : option.value))}
                    />
                  ))}
                </div>
              </div>
              <StaffPicker selected={coachPick} onSelect={setCoachPick} roleFilter="coach" label="Coach" />
              {coachPick ? (
                <TextField
                  label="Number of Sessions"
                  type="number"
                  min={1}
                  value={coachSessionCountText}
                  onChange={(e) => setCoachSessionCountText(e.target.value)}
                />
              ) : null}
              {coachError ? <p className="text-sm text-danger">{coachError}</p> : null}
              <div className="flex gap-3">
                <Button onClick={() => void handleSaveCoach()} isLoading={isSavingCoach}>
                  Save
                </Button>
                <Button variant="secondary" onClick={() => setIsEditingCoach(false)} disabled={isSavingCoach}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <p className="text-sm text-ink">
                {programLabel(activeMembership.programType)}
                {" — "}
                {activeMembership.coachFullName
                  ? `${activeMembership.coachFullName}${
                      activeMembership.sessionCount ? ` (${activeMembership.sessionCount} sessions)` : ""
                    }`
                  : <span className="text-muted">No coach assigned to the current membership.</span>}
              </p>
              <Button variant="secondary" onClick={startEditCoach}>
                {activeMembership.coachFullName ? "Change" : "Assign"}
              </Button>
            </div>
          )}
        </Card>
      ) : null}

      <Card>
        <h2 className="mb-4 text-sm font-semibold text-ink">Membership History</h2>
        {detail.membershipHistory.length === 0 ? (
          <p className="text-sm text-muted">No membership history yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="ui-table w-full text-left text-sm">
              <thead className="text-xs uppercase text-muted">
                <tr>
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2 pr-4">Program</th>
                  <th className="py-2 pr-4">Number</th>
                  <th className="py-2 pr-4">Period</th>
                  {role && CAN_MANAGE_PAYMENTS.has(role) ? <th className="py-2 pr-4">Price</th> : null}
                  <th className="py-2 pr-4">Payment</th>
                  <th className="py-2 pr-4">Coach</th>
                  <th className="py-2 pr-4">Status</th>
                </tr>
              </thead>
              <tbody>
                {detail.membershipHistory.map((entry) => (
                  <tr key={entry.membershipId} className="border-t border-line">
                    <td className="py-2 pr-4">{entry.membershipTypeName}</td>
                    <td className="py-2 pr-4 text-muted">{programLabel(entry.programType)}</td>
                    <td className="py-2 pr-4 text-muted">{entry.membershipNumber}</td>
                    <td className="py-2 pr-4 text-muted">
                      {formatDate(entry.startDate)} → {formatDate(entry.endDate)}
                      {entry.transferredToMemberId ? (
                        <Link href={`/members/${entry.transferredToMemberId}`} className="ml-1 text-xs font-medium text-brand hover:text-brand-hover">
                          Transferred → receiver
                        </Link>
                      ) : null}
                      {entry.transferredFromMembershipId ? <span className="ml-1 text-xs text-muted">(received by transfer)</span> : null}
                      {bonusLabel(entry.bonusDays ?? 0) ? (
                        <span className="ml-1 text-xs font-medium text-success">{bonusLabel(entry.bonusDays ?? 0)}</span>
                      ) : null}
                    </td>
                    {role && CAN_MANAGE_PAYMENTS.has(role) ? (
                      <td className="py-2 pr-4 tabular-nums text-ink">
                        {entry.discount > 0 ? (
                          <span className="mr-1 text-xs text-muted line-through">{entry.price.toLocaleString()}</span>
                        ) : null}
                        {entry.finalPrice.toLocaleString()} EGP
                      </td>
                    ) : null}
                    <td className="py-2 pr-4 text-muted capitalize">{entry.paymentMethod.replace("_", " ")}</td>
                    <td className="py-2 pr-4 text-muted">
                      {entry.coachFullName
                        ? `${entry.coachFullName}${entry.sessionCount ? ` (${entry.sessionCount} sessions)` : ""}`
                        : "—"}
                    </td>
                    <td
                      className={`py-2 pr-4 font-medium ${
                        entry.status === "active" ? "text-gold" : entry.status === "expired" ? "text-danger" : "text-muted"
                      }`}
                    >
                      {entry.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">Attendance</h2>
          <p className="text-sm text-muted">
            Total visits: <span className="font-semibold text-ink">{checkInHistory.length}</span>
          </p>
        </div>
        {isLoadingCheckInHistory ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : checkInHistory.length === 0 ? (
          <p className="text-sm text-muted">No check-ins yet.</p>
        ) : (
          <div className="max-h-80 overflow-y-auto overflow-x-auto">
            <table className="ui-table w-full text-left text-sm">
              <thead className="sticky top-0 bg-surface text-xs uppercase text-muted">
                <tr>
                  <th className="py-2 pr-4">Date</th>
                  <th className="py-2 pr-4">Time</th>
                  <th className="py-2 pr-4">Checked In By</th>
                </tr>
              </thead>
              <tbody>
                {checkInHistory.map((entry) => (
                  <tr key={entry.checkInId} className="border-t border-line">
                    <td className="py-2 pr-4 text-ink">{formatDate(`${entry.checkedInAt.getFullYear()}-${String(entry.checkedInAt.getMonth() + 1).padStart(2, "0")}-${String(entry.checkedInAt.getDate()).padStart(2, "0")}`)}</td>
                    <td className="py-2 pr-4 text-muted">{entry.checkedInAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</td>
                    <td className="py-2 pr-4 text-muted">{entry.checkedInByName ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
