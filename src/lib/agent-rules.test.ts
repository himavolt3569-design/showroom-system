import { describe, expect, it } from "vitest";
import { bagLeft } from "./agent-rules";

describe("bagLeft", () => {
  it("takes the bill's pieces from the bag", () => {
    expect(bagLeft(20, 10)).toBe(10);
  });
  it("is 0 when the bill takes all of it", () => {
    expect(bagLeft(4, 4)).toBe(0);
  });
  it("never goes below 0", () => {
    expect(bagLeft(3, 5)).toBe(0);
  });
});
