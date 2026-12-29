import { describe, expect, it } from "vitest";
import { WHATSAPP_TEMPLATES, fillTemplate, firstName, whatsappLink } from "./member-contact";

describe("member contact", () => {
  it("fills the template placeholders", () => {
    const text = WHATSAPP_TEMPLATES.find((t) => t.key === "expiring_soon")?.text ?? "";
    expect(fillTemplate(text, { fullName: "Mona  Ali Hassan", endDate: "2027-01-31", branch: "Zayed" }, (d) => `[${d}]`)).toBe(
      "Hi Mona, your 9th Round membership ends on [2027-01-31]. Renew now and keep your rhythm. See you at Zayed!",
    );
    expect(firstName("  Omar ")).toBe("Omar");
    expect(fillTemplate("Hi {first_name} at {branch}", { fullName: "Omar", endDate: null, branch: null })).toBe("Hi Omar at");
  });

  it("builds a wa.me link only for Egyptian mobiles", () => {
    expect(whatsappLink("010 1234 5678", "Hi & bye")).toBe("https://wa.me/201012345678?text=Hi%20%26%20bye");
    expect(whatsappLink("12345", "x")).toBeNull();
  });
});
