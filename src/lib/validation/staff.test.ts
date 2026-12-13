import { describe, expect, it } from "vitest";
import { checkStaff, isAcceptablePhoto } from "./staff";

describe("checkStaff", () => {
  it("tidies a good entry", () => {
    expect(checkStaff({ fullName: "  Ram   Bahadur ", email: " Ram@Example.COM ", phone: " 9841234567 " })).toEqual({
      ok: true,
      value: { fullName: "Ram Bahadur", email: "ram@example.com", phone: "9841234567" },
    });
  });

  it("treats an empty phone as no phone", () => {
    expect(checkStaff({ fullName: "Sita", email: "sita@example.com", phone: "" })).toMatchObject({ ok: true, value: { phone: null } });
  });

  it("accepts phone numbers written the usual ways", () => {
    for (const phone of ["+977 9841234567", "01-4412345", "984-123-4567"]) {
      expect(checkStaff({ fullName: "Sita", email: "sita@example.com", phone }).ok).toBe(true);
    }
  });

  it("names every problem", () => {
    const result = checkStaff({ fullName: " ", email: "not-an-email", phone: "call me" });
    expect(result).toMatchObject({ ok: false, problems: ["badName", "badEmail", "badPhone"] });
  });

  it("refuses a name over 100 letters", () => {
    expect(checkStaff({ fullName: "a".repeat(101), email: "a@b.co" })).toMatchObject({ ok: false, problems: ["badName"] });
  });
});

describe("isAcceptablePhoto", () => {
  it("takes small JPG, PNG and WebP images only", () => {
    expect(isAcceptablePhoto({ type: "image/webp", size: 40_000 })).toBe(true);
    expect(isAcceptablePhoto({ type: "image/jpeg", size: 600_000 })).toBe(false);
    expect(isAcceptablePhoto({ type: "image/gif", size: 1_000 })).toBe(false);
    expect(isAcceptablePhoto({ type: "image/png", size: 0 })).toBe(false);
    // A branch's paper may be bigger than a photo.
    expect(isAcceptablePhoto({ type: "image/jpeg", size: 600_000 }, 1_000_000)).toBe(true);
  });
});
