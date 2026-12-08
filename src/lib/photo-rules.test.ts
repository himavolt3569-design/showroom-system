import { describe, expect, it } from "vitest";
import { autoPhoto, fitsTile, matchCount, photoQueries, rankPhotos, titleMatchCount, type OnlinePhoto } from "./photo-rules";

const photo = (id: string, title: string, extra: Partial<OnlinePhoto> = {}): OnlinePhoto => ({
  id, title, thumb: `https://example.test/${id}`, creator: "x", license: "cc0", source: "stocksnap",
  url: "https://example.test", width: 3000, height: 2000, tags: [], ...extra,
});

describe("photoQueries", () => {
  it("drops filler words and splits into single words, longest first", () => {
    expect(photoQueries("Food & Snacks Category")).toEqual(["food snacks", "snacks", "food"]);
    expect(photoQueries("Beverages")).toEqual(["beverages"]);
  });
  it("turns common Nepali names into English photo words", () => {
    expect(photoQueries("Chamal")).toEqual(["rice"]);
    expect(photoQueries("चामल")).toEqual(["rice"]);
    expect(photoQueries("Kirana Saman")).toEqual(["grocery saman", "grocery", "saman"]);
    expect(photoQueries("चाउचाउ")).toEqual(["instant noodles"]);
  });
  it("gives nothing for a name with no real words", () => {
    expect(photoQueries("  & Others ")).toEqual([]);
  });
});

describe("matchCount", () => {
  it("matches plural and singular forms in the title or tags", () => {
    expect(matchCount(photo("1", "Noodles Soup"), "noodle")).toBe(1);
    expect(matchCount(photo("1", "Bowl", { tags: ["noodle", "soup"] }), "noodles soup")).toBe(2);
    expect(matchCount(photo("1", "Message Words"), "hand wash")).toBe(0);
    expect(matchCount(photo("1", "Basket Groceries"), "grocery")).toBe(1);
  });
});

describe("titleMatchCount", () => {
  it("only counts words in the title", () => {
    expect(titleMatchCount(photo("1", "Bowl", { tags: ["noodle"] }), "noodles")).toBe(0);
    expect(titleMatchCount(photo("1", "Noodles Soup"), "noodles soup")).toBe(2);
  });
});

describe("fitsTile", () => {
  it("refuses small, very tall or very wide photos", () => {
    expect(fitsTile({ width: 400, height: 300 })).toBe(false);
    expect(fitsTile({ width: 1000, height: 3000 })).toBe(false);
    expect(fitsTile({ width: 6000, height: 1000 })).toBe(false);
    expect(fitsTile({ width: 6000, height: 4000 })).toBe(true);
  });
});

describe("rankPhotos and autoPhoto", () => {
  const found = [
    photo("a", "Guy Man"),
    photo("b", "Basket Groceries", { width: 2000, height: 3000 }),
    photo("c", "Cart Grocery"),
    photo("d", "Grocery shop", { license: "by" }),
    photo("e", "Grocery store", { source: "flickr" }),
    photo("c", "Cart Grocery"),
  ];
  it("puts photos that show the name first, StockSnap before other sources, never non-free licences, no repeats", () => {
    expect(rankPhotos(found, "grocery").map((p) => p.id)).toEqual(["c", "b", "e", "a"]);
    // b is portrait but from StockSnap, so it comes before e (landscape, from Flickr).
  });
  it("picks a photo by itself only when its title says the name, and only a StockSnap photo", () => {
    expect(autoPhoto(found, "grocery")?.id).toBe("c");
    // An old scanned advert from another source: shown in the picker, never picked by itself.
    expect(autoPhoto([photo("ad", "Stationery Co. advert 1939", { source: "flickr" })], "stationery")).toBeUndefined();
    expect(autoPhoto([photo("x", "Message Words")], "hand wash")).toBeUndefined();
    // Tagged "cleaner", but the title shows something else.
    expect(autoPhoto([photo("v", "Robot Vacuum", { tags: ["cleaner", "floor"] })], "cleaner")).toBeUndefined();
    // Every word of a longer name must be in the title.
    expect(autoPhoto([photo("p", "Personal Computer")], "personal care")).toBeUndefined();
    expect(autoPhoto([photo("q", "Personal Care Products")], "personal care")?.id).toBe("q");
  });
  it("ranks a title match above a tag-only match", () => {
    const list = [photo("t", "Desk", { tags: ["stationery"] }), photo("s", "Stationery Flatlay")];
    expect(rankPhotos(list, "stationery").map((p) => p.id)).toEqual(["s", "t"]);
  });
});
