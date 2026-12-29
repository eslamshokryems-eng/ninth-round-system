import { normalizeEgMobile } from "./guest-visit";

/** WhatsApp templates for the members list queue. {first_name}, {end_date} and {branch} are filled per member. */
export const WHATSAPP_TEMPLATES: { key: string; label: string; text: string }[] = [
  {
    key: "expiring_soon",
    label: "Expiring soon",
    text: "Hi {first_name}, your 9th Round membership ends on {end_date}. Renew now and keep your rhythm. See you at {branch}!",
  },
  {
    key: "we_miss_you",
    label: "We miss you",
    text: "Hi {first_name}, we miss you at 9th Round {branch}! Come back this week and we'll get you back on track.",
  },
  {
    key: "offer",
    label: "Offer",
    text: "Hi {first_name}, we have an offer for you at 9th Round {branch}. Reply here and we'll send you the details.",
  },
  { key: "custom", label: "Custom", text: "" },
];

export const BULK_LIMIT = 200;

export interface TemplateValues {
  fullName: string;
  endDate: string | null;
  branch: string | null;
}

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? "";
}

/** Fills {first_name}, {end_date}, {branch}; a value that is missing becomes an empty string. */
export function fillTemplate(text: string, v: TemplateValues, formatDate: (iso: string) => string = (iso) => iso): string {
  return text
    .replace(/\{first_name\}/g, firstName(v.fullName))
    .replace(/\{end_date\}/g, v.endDate ? formatDate(v.endDate) : "")
    .replace(/\{branch\}/g, v.branch ?? "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** https://wa.me link with the text filled in; null when the phone is not an Egyptian mobile number. */
export function whatsappLink(phone: string, text: string): string | null {
  const e164 = normalizeEgMobile(phone);
  if (!e164) return null;
  return `https://wa.me/${e164.replace("+", "")}?text=${encodeURIComponent(text)}`;
}

export interface SavedMemberSegment {
  id: string;
  name: string;
  filters: Record<string, unknown>;
  ownerId: string;
  createdAt: string;
}
