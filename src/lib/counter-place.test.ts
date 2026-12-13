import { describe, expect, it } from "vitest";
import { counterPlace } from "./counter-place";

describe("counterPlace", () => {
  const places = [{ id: "company" }, { id: "showroom" }];

  it("opens on the place asked for, then the device's last one, then Company", () => {
    expect(counterPlace(places, "showroom", "company").id).toBe("showroom");
    expect(counterPlace(places, "company", "showroom").id).toBe("company");
    expect(counterPlace(places, undefined, "showroom").id).toBe("showroom");
    expect(counterPlace(places, undefined, undefined).id).toBe("company");
  });

  it("a place that was switched off falls back: asked to remembered, remembered to Company", () => {
    expect(counterPlace(places, "gone", "showroom").id).toBe("showroom");
    expect(counterPlace(places, undefined, "gone").id).toBe("company");
  });
});
