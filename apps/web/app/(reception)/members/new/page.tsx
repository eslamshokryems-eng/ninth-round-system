"use client";

import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import Link from "next/link";
import { egMobileProgress, referralProblem, type Gender, type MembershipType, type ProgramType } from "@9thround/reception";
import { EMPTY_REFERRAL, ReferralFields, toMemberReferral } from "../../../../src/features/referral/referral-fields";
import type { StaffCandidate } from "@9thround/identity";
import { useAuthStore } from "../../../../src/features/auth/store";
import { getReceptionModule } from "../../../../src/lib/composition-root";
import { translateErrorCode } from "../../../../src/lib/translate-error";
import { Button } from "../../../../src/components/ui/button";
import { Card } from "../../../../src/components/ui/card";
import { TextField, TextAreaField } from "../../../../src/components/ui/text-field";
import { DateField, INVALID_DATE } from "../../../../src/components/ui/date-field";
import { isIsoDate, todayIso } from "../../../../src/lib/dates";
import { SaleTermsFields, initialSaleForm, mainPaymentMethod, summarizeSale } from "../../../../src/features/sale-form/sale-form";
import { OptionCard } from "../../../../src/components/ui/option-card";
import { QrCodeImage } from "../../../../src/components/ui/qr-code";
import { StaffPicker } from "../../../../src/components/staff-picker";
import { useSelfSeller } from "../../../../src/lib/self-seller";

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


interface SuccessState {
  membershipNumber: string;
  qrCode: string;
}

/** Add Member (Phase 6) — the first operational Reception workflow: create a member, their first membership, and its payment record together via register_membership(). */
/** Coaches don't register members (no pricing on their screens). Sales employees do (decision 2026-12-26): every seller enters the receipt for the money they collected, from their own account, and is recorded as its seller. Same defense-in-depth gate as HR; the nav link follows the same rule (reception-sidebar.tsx). */
const CANNOT_ADD_MEMBER = new Set(["coach"]);

export default function AddMemberPage() {
  const branchId = useAuthStore((state) => state.branchId);
  const role = useAuthStore((state) => state.role);

  const [previewNumber, setPreviewNumber] = useState<string | null>(null);
  const [membershipTypes, setMembershipTypes] = useState<MembershipType[]>([]);

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [phone2, setPhone2] = useState("");
  const [phoneTakenBy, setPhoneTakenBy] = useState<string | null>(null);
  const [referral, setReferral] = useState(EMPTY_REFERRAL);
  const [gender, setGender] = useState<Gender | null>(null);
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [nationalId, setNationalId] = useState("");
  const [address, setAddress] = useState("");
  const [emergencyContactName, setEmergencyContactName] = useState("");
  const [emergencyContactPhone, setEmergencyContactPhone] = useState("");

  const [membershipTypeId, setMembershipTypeId] = useState<string | null>(null);
  const [sale, setSale] = useState(() => initialSaleForm());
  const [startDate, setStartDate] = useState(todayIso());
  const [notes, setNotes] = useState("");

  const [wantsCoach, setWantsCoach] = useState(false);
  const [coach, setCoach] = useState<StaffCandidate | null>(null);
  const [sessionCountText, setSessionCountText] = useState("");
  const [programType, setProgramType] = useState<ProgramType | null>(null);
  const [pickedSalesPerson, setSalesPerson] = useState<StaffCandidate | null>(null);
  const selfSeller = useSelfSeller();
  const salesPerson = selfSeller ?? pickedSalesPerson;

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [success, setSuccess] = useState<SuccessState | null>(null);

  useEffect(() => {
    void (async () => {
      const result = await getReceptionModule().listMembershipTypes.execute();
      if (result.isOk) setMembershipTypes(result.value);
    })();
  }, []);

  useEffect(() => {
    void (async () => {
      const result = await getReceptionModule().getNextMembershipNumber.execute();
      if (result.isOk) setPreviewNumber(result.value);
    })();
  }, []);

  useEffect(() => {
    if (!photoFile) {
      setPhotoPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setPhotoPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  // Live check of the mobile number: an existing member with the same number is shown before saving.
  const phoneCheck = egMobileProgress(phone);
  const phone2Check = egMobileProgress(phone2);
  useEffect(() => {
    setPhoneTakenBy(null);
    if (!phoneCheck.isValid) return;
    const digits = phone.replace(/\D/g, "").slice(-10);
    const timer = setTimeout(() => {
      void (async () => {
        const result = await getReceptionModule().searchMembers.execute({ query: phone.trim() });
        if (!result.isOk) return;
        const match = result.value.find((m) => (m.phone ?? "").replace(/\D/g, "").endsWith(digits));
        setPhoneTakenBy(match ? `${match.fullName} (${match.memberCode})` : null);
      })();
    }, 400);
    return () => clearTimeout(timer);
  }, [phone, phoneCheck.isValid]);

  function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    setPhotoFile(event.target.files?.[0] ?? null);
  }

  const selectedType = membershipTypes.find((type) => type.id === membershipTypeId) ?? null;

  function selectType(type: MembershipType) {
    setMembershipTypeId(type.id);
    if (!sale.priceText && type.price > 0) setSale((current) => ({ ...current, priceText: String(type.price) }));
  }

  const isSuperAdmin = role === "super_admin";
  const summary = useMemo(
    () => summarizeSale(sale, startDate, selectedType?.durationDays ?? null, isSuperAdmin),
    [sale, startDate, selectedType, isSuperAdmin],
  );

  const isFormComplete =
    fullName.trim().length > 0 &&
    phoneCheck.isValid &&
    (phone2.trim() === "" || phone2Check.isValid) &&
    membershipTypeId !== null &&
    summary.terms !== null &&
    referralProblem(toMemberReferral(referral)) === null &&
    salesPerson !== null &&
    isIsoDate(startDate) &&
    dateOfBirth !== INVALID_DATE;

  async function handleSave() {
    if (!branchId || !membershipTypeId || !salesPerson || !summary.terms) return;

    setErrorMessage(null);
    setErrorDetail(null);
    setIsSaving(true);

    let photoUrl: string | null = null;
    if (photoFile) {
      const data = await photoFile.arrayBuffer();
      const extension = photoFile.name.split(".").pop() || "jpg";
      const uploadResult = await getReceptionModule().uploadMemberPhoto.execute({
        branchId,
        data,
        contentType: photoFile.type || "image/jpeg",
        fileExtension: extension,
      });
      if (uploadResult.isErr) {
        setIsSaving(false);
        // Diagnostic only — never shown in the UI. translateErrorCode()
        // intentionally hides raw error text from end users; this console
        // line is the only place the real cause of a failed save is visible.
        console.error("[Add Member] photo upload failed:", uploadResult.error.code, uploadResult.error.message);
        setErrorMessage(translateErrorCode(uploadResult.error.code));
        setErrorDetail(`${uploadResult.error.code}: ${uploadResult.error.message}`);
        return;
      }
      photoUrl = uploadResult.value.signedUrl;
    }

    const result = await getReceptionModule().registerMembership.execute({
      branchId,
      fullName: fullName.trim(),
      phone: phone.trim(),
      gender,
      dateOfBirth: isIsoDate(dateOfBirth) ? dateOfBirth : null,
      nationalId: nationalId.trim() || null,
      membershipTypeId,
      receiptNumber: "",
      price: summary.price,
      discount: summary.discount,
      startDate,
      paymentMethod: mainPaymentMethod(summary.terms),
      terms: summary.terms,
      phone2: phone2.trim() || null,
      referral: toMemberReferral(referral),
      notes: notes.trim() || null,
      address: address.trim() || null,
      emergencyContactName: emergencyContactName.trim() || null,
      emergencyContactPhone: emergencyContactPhone.trim() || null,
      photoUrl,
      coachId: wantsCoach ? (coach?.profileId ?? null) : null,
      sessionCount: wantsCoach && sessionCountText.trim() ? Number(sessionCountText) : null,
      programType,
      soldBy: salesPerson.profileId,
    });

    setIsSaving(false);

    if (result.isErr) {
      // Diagnostic only — never shown in the UI, see the note above.
      console.error("[Add Member] register_membership failed:", result.error.code, result.error.message);
      setErrorMessage(translateErrorCode(result.error.code));
      setErrorDetail(`${result.error.code}: ${result.error.message}`);
      return;
    }

    setSuccess({ membershipNumber: result.value.membershipNumber, qrCode: result.value.memberQrCode });
  }

  if (role && CANNOT_ADD_MEMBER.has(role)) {
    return (
      <div className="mx-auto max-w-2xl">
        <Card>
          <p className="text-ink">Add Member is not available for your account.</p>
        </Card>
      </div>
    );
  }

  if (success) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 text-center">
        <h1 className="text-2xl font-semibold text-ink">Membership Created</h1>
        <p className="text-lg text-ink">{success.membershipNumber}</p>
        <p className="text-sm text-muted">{fullName}&apos;s membership is active.</p>
        <QrCodeImage value={success.qrCode} />
        <p className="text-xs text-muted">This code identifies the member for Check-In.</p>
        <div className="flex gap-3">
          <Link href="/dashboard">
            <Button>Back to Dashboard</Button>
          </Link>
          <Button variant="secondary" onClick={() => window.location.reload()}>
            Add Another Member
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold text-ink">Add Member</h1>

      <Card className="flex items-center justify-between">
        <span className="text-sm text-muted">Membership Number</span>
        <span className="text-lg font-semibold tabular-nums text-ink">{previewNumber ?? "Loading…"}</span>
      </Card>

      <Card className="space-y-4">
        <h2 className="text-sm font-semibold text-ink">Photo</h2>
        <div className="flex items-center gap-4">
          <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-subtle">
            {photoPreviewUrl ? (
              // Plain <img>, not next/image: a local blob: URL isn't something next/image can optimize.
              <img src={photoPreviewUrl} alt="Selected" className="h-20 w-20 object-cover" />
            ) : (
              <span className="text-xs text-muted">No Photo</span>
            )}
          </div>
          <input
            type="file"
            accept="image/*"
            onChange={handlePhotoChange}
            className="ui-file"
          />
        </div>
      </Card>

      <Card className="space-y-4">
        <h2 className="text-sm font-semibold text-ink">Member Details</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          <TextField
            label="Mobile Number"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            hint={phone.trim() ? (phoneCheck.isValid ? "Valid number" : `${phoneCheck.typed}/11 digits`) : "01xxxxxxxxx"}
            {...(phoneTakenBy ? { error: `Already registered: ${phoneTakenBy}` } : {})}
          />
          <TextField
            label="Second Mobile (optional)"
            inputMode="tel"
            value={phone2}
            onChange={(e) => setPhone2(e.target.value)}
            {...(phone2.trim() && !phone2Check.isValid ? { error: `${phone2Check.typed}/11 digits` } : {})}
          />
          <DateField label="Date of Birth" testId="dob" value={dateOfBirth} onChange={setDateOfBirth} />
          <TextField label="National ID" value={nationalId} onChange={(e) => setNationalId(e.target.value)} />
          <TextField label="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
          <TextField label="Emergency Contact Name" value={emergencyContactName} onChange={(e) => setEmergencyContactName(e.target.value)} />
          <TextField label="Emergency Contact Phone" value={emergencyContactPhone} onChange={(e) => setEmergencyContactPhone(e.target.value)} />
        </div>
        <ReferralFields value={referral} onChange={setReferral} />
        <div>
          <p className="mb-2 text-xs font-medium text-muted">Gender</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {GENDERS.map((option) => (
              <OptionCard
                key={option.value}
                label={option.label}
                isSelected={gender === option.value}
                onClick={() => setGender(option.value)}
              />
            ))}
          </div>
        </div>
      </Card>

      <Card className="space-y-4">
        <h2 className="text-sm font-semibold text-ink">Membership Information</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {membershipTypes.map((type) => (
            <OptionCard key={type.id} label={type.name} isSelected={membershipTypeId === type.id} onClick={() => selectType(type)} />
          ))}
        </div>
        <DateField
          label="Start Date" testId="start-date" required value={startDate} onChange={setStartDate}
          quickPicks={[{ label: "Today", value: todayIso() }]}
        />
        <SaleTermsFields
          state={sale}
          onChange={setSale}
          startDate={startDate}
          presetDays={selectedType?.durationDays ?? null}
          isSuperAdmin={isSuperAdmin}
          testId="add-member"
        />
      </Card>

      <Card className="space-y-4">
        <h2 className="text-sm font-semibold text-ink">Program</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {PROGRAM_TYPES.map((option) => (
            <OptionCard
              key={option.value}
              label={option.label}
              isSelected={programType === option.value}
              onClick={() => setProgramType((current) => (current === option.value ? null : option.value))}
            />
          ))}
        </div>
      </Card>

      <Card className="space-y-4">
        <h2 className="text-sm font-semibold text-ink">Sales Person</h2>
        <StaffPicker selected={salesPerson} onSelect={setSalesPerson} label="Sold By" locked={selfSeller !== null} />
      </Card>

      <Card className="space-y-4">
        <label className="flex items-center gap-2 text-sm font-semibold text-ink">
          <input
            type="checkbox"
            checked={wantsCoach}
            onChange={(e) => {
              setWantsCoach(e.target.checked);
              if (!e.target.checked) {
                setCoach(null);
                setSessionCountText("");
              }
            }}
            className="h-4 w-4 accent-gold"
          />
          Assign a Coach
        </label>
        {wantsCoach ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <StaffPicker selected={coach} onSelect={setCoach} roleFilter="coach" label="Coach" />
            </div>
            <TextField
              label="Number of Sessions"
              type="number"
              min={1}
              value={sessionCountText}
              onChange={(e) => setSessionCountText(e.target.value)}
            />
          </div>
        ) : null}
      </Card>

      <Card className="space-y-4">
        <h2 className="text-sm font-semibold text-ink">Notes</h2>
        <TextAreaField label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Card>

      {errorMessage ? <p className="text-sm text-danger">{errorMessage}</p> : null}
      {/*
        Temporary diagnostic aid: shows the real backend error code/message
        so a screenshot of this page alone is enough to debug a failed save
        (no DevTools needed). Small and clearly separate from the message
        above so it doesn't read as a second user-facing error. Remove once
        the current production Add Member issue is confirmed resolved.
      */}
      {errorDetail ? <p className="font-mono text-xs text-muted">{errorDetail}</p> : null}

      <div className="flex gap-3">
        <Button onClick={() => void handleSave()} isLoading={isSaving} disabled={!isFormComplete}>
          Save Membership
        </Button>
        <Link href="/members">
          <Button variant="secondary" type="button">
            Cancel
          </Button>
        </Link>
      </div>
    </div>
  );
}
