// Finding a fitting free photo for a category name (T8). No server-only
// imports, so it can be unit-tested. The search itself is in photo-search.ts.

/** A free photo found online (Openverse). */
export type OnlinePhoto = {
  id: string;
  /** Small copy (600px wide), served by Openverse. */
  thumb: string;
  title: string;
  creator: string;
  /** "cc0" or "pdm" (public domain): free to use, no credit needed. */
  license: string;
  source: string;
  /** The photo's page on the source site. */
  url: string;
  width: number;
  height: number;
  tags: string[];
};

/** Licences we accept: no conditions at all. */
export const FREE_LICENSES = ["cc0", "pdm"] as const;

/**
 * Common shop words in Nepali (and Nepali typed in English letters) → the
 * English words photo sites understand. Kept small and obvious; the photo
 * picker covers the rest.
 */
const WORDS: Record<string, string> = {
  kirana: "grocery", किराना: "grocery",
  chamal: "rice", चामल: "rice",
  dal: "lentils", दाल: "lentils",
  tel: "cooking oil", तेल: "cooking oil",
  sabun: "soap", साबुन: "soap",
  masala: "spices", मसला: "spices",
  chiya: "tea", चिया: "tea",
  chini: "sugar", चिनी: "sugar",
  nun: "salt", नुन: "salt",
  atta: "flour", आटा: "flour", maida: "flour", मैदा: "flour",
  chauchau: "instant noodles", चाउचाउ: "instant noodles",
  biskut: "biscuits", बिस्कुट: "biscuits",
  agarbatti: "incense sticks", अगरबत्ती: "incense sticks",
  ghiu: "ghee", घिउ: "ghee",
  dudh: "milk", दूध: "milk",
  dahi: "yogurt", दही: "yogurt",
  tarkari: "vegetables", तरकारी: "vegetables",
  phalphul: "fruits", फलफूल: "fruits",
  anda: "eggs", अण्डा: "eggs",
  luga: "clothes", लुगा: "clothes", kapada: "clothes", कपडा: "clothes",
  jutta: "shoes", जुत्ता: "shoes",
  chappal: "sandals", चप्पल: "sandals",
  bhanda: "kitchen utensils", भाँडा: "kitchen utensils",
  khelauna: "toys", खेलौना: "toys",
  kitab: "books", किताब: "books",
  kalam: "pens", कलम: "pens",
  aushadhi: "medicine", औषधि: "medicine",
  sarsafai: "cleaning", सरसफाइ: "cleaning",
  peya: "beverages", पेय: "beverages",
  mithai: "sweets", मिठाई: "sweets",
  namkin: "snacks", नमकिन: "snacks",
  bijuli: "electrical", बिजुली: "electrical",
};

/** Words that say nothing about what a photo should show. */
const STOP = new Set([
  "category", "categories", "item", "items", "product", "products", "goods", "other", "others", "misc",
  "and", "or", "of", "for", "the", "a", "an", "all", "new", "वर्ग", "सामान", "अन्य", "र",
]);

function words(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .split(" ")
    .filter((w) => w && !STOP.has(w))
    .map((w) => WORDS[w] ?? w);
}

/**
 * What to search for, best first (at most 3): the whole name in English photo
 * words, then its single words, longest first. "Food & Snacks Category" →
 * ["food snacks", "snacks", "food"]; "Chamal" → ["rice"].
 */
export function photoQueries(name: string): string[] {
  const list = words(name);
  if (!list.length) return [];
  const queries = [list.join(" ")];
  if (list.length > 1) {
    for (const w of [...new Set(list)].sort((a, b) => b.length - a.length)) {
      if (!queries.includes(w)) queries.push(w);
    }
  }
  return queries.slice(0, 3);
}

/** "noodles" matches "noodle", "boxes" "box", "grocery" "groceries". */
function stem(word: string): string {
  return word.length > 4 ? word.replace(/(ies|es|s|y)$/, "") : word;
}

function queryWords(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

/** How many of the query's words the photo's title and tags mention. */
export function matchCount(photo: Pick<OnlinePhoto, "title" | "tags">, query: string): number {
  const text = `${photo.title} ${photo.tags.join(" ")}`.toLowerCase();
  return queryWords(query).filter((w) => text.includes(stem(w))).length;
}

/** How many of the query's words the photo's title itself says (tags are often loose). */
export function titleMatchCount(photo: Pick<OnlinePhoto, "title">, query: string): number {
  const title = photo.title.toLowerCase();
  return queryWords(query).filter((w) => title.includes(stem(w))).length;
}

/** A photo that will look right on a tile: big enough, not too tall or too wide. */
export function fitsTile(photo: Pick<OnlinePhoto, "width" | "height">): boolean {
  if (!photo.width || !photo.height || photo.width < 500) return false;
  const ratio = photo.width / photo.height;
  return ratio >= 0.6 && ratio <= 2.5;
}

/**
 * Best photos first: those whose title, then tags, mention the query's words;
 * StockSnap (clean stock photos) and landscape shots (tiles are wide) next. Only free
 * licences, only ones that fit a tile.
 */
export function rankPhotos(photos: OnlinePhoto[], query: string): OnlinePhoto[] {
  const score = (p: OnlinePhoto) => {
    const ratio = p.width / p.height;
    return titleMatchCount(p, query) * 6 + matchCount(p, query) * 3 + (ratio >= 1.2 && ratio <= 1.8 ? 2 : 0) + (p.source === "stocksnap" ? 3 : 0);
  };
  const seen = new Set<string>();
  return photos
    .filter((p) => (FREE_LICENSES as readonly string[]).includes(p.license) && fitsTile(p))
    .filter((p) => !seen.has(p.id) && seen.add(p.id))
    .map((p, index) => ({ p, s: score(p), index }))
    .sort((a, b) => b.s - a.s || a.index - b.index)
    .map(({ p }) => p);
}

/**
 * The photo to give a new category by itself, or none. Only one whose title
 * says every word of the query ("Basket Groceries" for "grocery"); tags alone
 * aren't enough ("Robot Vacuum" is tagged "cleaner"). No photo is better than
 * a wrong one: the picker is there for the rest.
 */
export function autoPhoto(photos: OnlinePhoto[], query: string): OnlinePhoto | undefined {
  const all = queryWords(query).length;
  // Only clean, modern stock photos by itself; other public-domain sources are
  // often old scanned adverts. They still show in the picker.
  return rankPhotos(photos, query).find((p) => all > 0 && p.source === "stocksnap" && titleMatchCount(p, query) === all);
}
