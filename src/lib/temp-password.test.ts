import { describe, expect, it } from "vitest";
import { MIN_PASSWORD_LENGTH, makeTempPassword } from "./temp-password";

describe("makeTempPassword", () => {
  it("makes word-word-1234 passwords that are long enough", () => {
    for (let i = 0; i < 200; i++) {
      const password = makeTempPassword();
      expect(password).toMatch(/^[a-z]+-[a-z]+-\d{4}$/);
      expect(password.length).toBeGreaterThanOrEqual(MIN_PASSWORD_LENGTH);
      const [first, second] = password.split("-");
      expect(first).not.toBe(second);
    }
  });

  it("doesn't repeat itself", () => {
    const seen = new Set(Array.from({ length: 200 }, makeTempPassword));
    expect(seen.size).toBeGreaterThan(195);
  });
});
