import type { Lang } from "./i18n";
import { NEPAL, parseSpot, type Spot } from "./validation/shop";

// Finding a place by name for the branch form's map (T29). Photon searches
// OpenStreetMap's names, so it fits the map; free, no key.

// shortcut: komoot's free server, no promise and slowed down on heavy use (so we ask only on "Find", not while typing); if it gets slow or blocks us, change this address.
const SEARCH = "https://photon.komoot.io/api/";

export type FoundPlace = { name: string; area: string; spot: Spot };

type Photon = {
  features: {
    geometry: { coordinates: number[] };
    properties: { name?: string; street?: string; locality?: string; district?: string; city?: string; countrycode?: string };
  }[];
};

/** Photon's answer as a short list; a place outside Nepal (the box covers some of India) or without a name is left out. */
export function foundPlaces({ features }: Photon): FoundPlace[] {
  return features.flatMap(({ geometry: { coordinates: [lng, lat] }, properties: p }) => {
    const spot = parseSpot(`${lat.toFixed(6)}, ${lng.toFixed(6)}`);
    if (!p.name || !spot || p.countrycode !== "NP") return [];
    const area = [...new Set([p.street, p.locality, p.district, p.city])].filter((part) => part && part !== p.name).join(", ");
    return [{ name: p.name, area, spot }];
  });
}

export async function searchPlaces(words: string, lang: Lang): Promise<FoundPlace[]> {
  const query = new URLSearchParams({
    q: words,
    bbox: [NEPAL.west, NEPAL.south, NEPAL.east, NEPAL.north].join(","),
    limit: "8",
    // "default" gives each place's own name, mostly Nepali.
    lang: lang === "ne" ? "default" : "en",
  });
  const response = await fetch(`${SEARCH}?${query}`, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Place search: ${response.status}`);
  return foundPlaces(await response.json());
}
