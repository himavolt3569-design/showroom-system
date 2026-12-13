import { describe, expect, it } from "vitest";
import { checkDocName, checkShop, mapsUrl, parseSpot, sortShops, spotText, type ShopForm } from "./shop";

const shop = (over: Partial<ShopForm> = {}): ShopForm => ({
  kind: "external", name: "Sharma Kirana", contactName: "Hari Sharma", phone: "9841000000",
  address: "", panVat: "", spot: "", note: "", ...over,
});

describe("checkShop", () => {
  it("an external shop needs its owner and phone, a showroom only its name", () => {
    expect(checkShop(shop({ contactName: "", phone: "" }))).toEqual({ ok: false, problems: ["needContact", "needPhone"] });
    expect(checkShop(shop({ kind: "showroom", contactName: "", phone: "" })).ok).toBe(true);
  });

  it("sends every box, tidied, with empty ones as null", () => {
    expect(checkShop(shop({ name: "  Sharma   Kirana ", panVat: "301234567", spot: "27.7172, 85.3240" }))).toEqual({
      ok: true,
      payload: {
        kind: "external", name: "Sharma Kirana", contact_name: "Hari Sharma", phone: "9841000000",
        address: null, pan_vat: "301234567", lat: 27.7172, lng: 85.324, note: null,
      },
    });
  });

  it("names every box that is wrong, and a type that wasn't picked", () => {
    expect(checkShop(shop({ name: "x".repeat(61), phone: "12", address: "x".repeat(201), panVat: "12345", spot: "Baneshwor", note: "x".repeat(301) }))).toEqual({
      ok: false, problems: ["badName", "badPhone", "badAddress", "badPanVat", "badSpot", "badNote"],
    });
    expect(checkShop(shop({ kind: "", contactName: "", phone: "" }))).toEqual({ ok: false, problems: ["badKind"] });
  });
});

describe("parseSpot", () => {
  it("takes the numbers as Google Maps copies them, and only inside Nepal", () => {
    expect(parseSpot(" 27.7172, 85.3240 ")).toEqual({ lat: 27.7172, lng: 85.324 });
    expect(parseSpot("85.3240, 27.7172")).toBeNull(); // the wrong way round
    expect(parseSpot("28.6139, 77.2090")).toBeNull(); // Delhi
    expect(parseSpot("Baneshwor")).toBeNull();
    expect(parseSpot("27.7172")).toBeNull();
  });

  it("reads back what the map puts in the box", () => {
    const spot = { lat: 27.717245, lng: 85.3 };
    expect(parseSpot(spotText(spot))).toEqual(spot);
  });

  it("makes a Google Maps link", () => {
    expect(mapsUrl({ lat: 27.7172, lng: 85.324 })).toBe("https://www.google.com/maps/search/?api=1&query=27.7172,85.324");
  });
});

it("branches that are off come last", () => {
  const list = [{ name: "B", active: false }, { name: "c", active: true }, { name: "A", active: true }];
  expect(sortShops(list).map((s) => s.name)).toEqual(["A", "c", "B"]);
});

describe("checkDocName", () => {
  it("tidies a paper's name, and refuses none or more than 60 letters", () => {
    expect(checkDocName("  PAN   card ")).toBe("PAN card");
    expect(checkDocName("   ")).toBeNull();
    expect(checkDocName("a".repeat(60))).toHaveLength(60);
    expect(checkDocName("a".repeat(61))).toBeNull();
  });
});
