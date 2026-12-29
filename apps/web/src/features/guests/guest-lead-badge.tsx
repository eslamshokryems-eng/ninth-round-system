"use client";

import { useEffect, useState } from "react";
import type { GuestVisit } from "@9thround/reception";
import { getReceptionModule } from "../../lib/composition-root";
import { formatDate } from "../../lib/dates";

/** Sales lead page: "Guest of <host>, visited <date>" (and how many visits) when the lead came from guest check-in. */
export function GuestLeadBadge({ leadId }: { leadId: string }) {
  const [visits, setVisits] = useState<GuestVisit[]>([]);
  useEffect(() => {
    let alive = true;
    void getReceptionModule()
      .guestVisits.listForLead(leadId)
      .then((r) => {
        if (alive && r.isOk) setVisits(r.value);
      });
    return () => {
      alive = false;
    };
  }, [leadId]);
  const last = visits[0];
  if (!last) return null;
  const who = last.hostName ? `Guest of ${last.hostName}` : last.visitType === "free_trial" ? "Free trial" : "Day pass";
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-pill bg-info-soft px-2.5 py-0.5 text-xs font-medium text-info"
      data-testid="guest-lead-badge"
      title={visits.map((v) => `${formatDate(v.visitDay)}${v.hostName ? ` (guest of ${v.hostName})` : ""}`).join("\n")}
    >
      {who}, visited {formatDate(last.visitDay)}
      {visits.length > 1 ? ` · ${visits.length} visits` : ""}
    </span>
  );
}
