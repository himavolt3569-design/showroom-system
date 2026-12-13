// Checks for the Branch form (T28). The database has the same rules
// (supabase/migrations/*_shops.sql). The form sends text as typed; checkShop()
// turns it into what save_shop() takes.

export type ShopKind = "showroom" | "external";
export type ShopForm = { kind: string; name: string; contactName: string; phone: string; address: string; panVat: string; spot: string; note: string };
export type ShopProblem =
  | "badKind" | "badName" | "badContact" | "needContact" | "badPhone" | "needPhone" | "badAddress" | "badPanVat" | "badSpot" | "badNote";
/** Every box, always: save_shop() empties one that is left out. */
export type ShopPayload = {
  kind: ShopKind; name: string; contact_name: string | null; phone: string | null; address: string | null;
  pan_vat: string | null; lat: number | null; lng: number | null; note: string | null;
};
export type Spot = { lat: number; lng: number };

/** The box a map spot must be in; the database checks the same numbers. */
export const NEPAL = { south: 26, north: 31, west: 80, east: 89 };

// Same as suppliers: digits, spaces and dashes, an optional +.
const PHONE = /^\+?[0-9][0-9 -]{5,18}[0-9]$/;
// Nepal's PAN and VAT numbers are 9 digits.
const PAN_VAT = /^[0-9]{9}$/;
const SPOT = /^(\d{1,2}(?:\.\d+)?)\s*,\s*(\d{1,2}(?:\.\d+)?)$/;

/** The most live papers a branch has; the database checks it too. */
export const MAX_PAPERS = 10;
/** A paper may be bigger than a photo, to stay readable. Just under Next's 1 MB for a whole form (and the bucket's 1 MB). */
export const MAX_PAPER_BYTES = 1_000_000;

const tidy = (text: string) => text.trim().replace(/\s+/g, " ");

/** "27.7172, 85.3240", as Google Maps copies it. Null outside Nepal, so numbers the wrong way round are refused. */
export function parseSpot(text: string): Spot | null {
  const found = SPOT.exec(text.trim());
  if (!found) return null;
  const [lat, lng] = [Number(found[1]), Number(found[2])];
  return lat >= NEPAL.south && lat <= NEPAL.north && lng >= NEPAL.west && lng <= NEPAL.east ? { lat, lng } : null;
}

/** The way the form's box shows a spot; parseSpot() reads it back. */
export const spotText = ({ lat, lng }: Spot): string => `${lat}, ${lng}`;

export const mapsUrl = ({ lat, lng }: Spot): string => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

/** An external shop needs its owner and phone (its login later); a showroom only its name. */
export function checkShop(form: ShopForm): { ok: true; payload: ShopPayload } | { ok: false; problems: ShopProblem[] } {
  const kind = form.kind === "showroom" || form.kind === "external" ? form.kind : null;
  const name = tidy(form.name);
  const contact = tidy(form.contactName);
  const phone = form.phone.trim();
  const address = tidy(form.address);
  const panVat = form.panVat.trim();
  const spot = parseSpot(form.spot);
  const note = tidy(form.note);

  const problems: ShopProblem[] = [];
  if (!kind) problems.push("badKind");
  if (!name || name.length > 60) problems.push("badName");
  if (contact.length > 100) problems.push("badContact");
  else if (!contact && kind === "external") problems.push("needContact");
  if (phone && !PHONE.test(phone)) problems.push("badPhone");
  else if (!phone && kind === "external") problems.push("needPhone");
  if (address.length > 200) problems.push("badAddress");
  if (panVat && !PAN_VAT.test(panVat)) problems.push("badPanVat");
  if (form.spot.trim() && !spot) problems.push("badSpot");
  if (note.length > 300) problems.push("badNote");

  if (!kind || problems.length) return { ok: false, problems };
  return {
    ok: true,
    payload: {
      kind, name, contact_name: contact || null, phone: phone || null, address: address || null,
      pan_vat: panVat || null, lat: spot?.lat ?? null, lng: spot?.lng ?? null, note: note || null,
    },
  };
}

/** A paper's name, tidied; null when empty or over 60 letters. */
export function checkDocName(text: string): string | null {
  const name = tidy(text);
  return name && name.length <= 60 ? name : null;
}

/** On first, then A to Z. */
export function sortShops<T extends { name: string; active: boolean }>(shops: T[]): T[] {
  return [...shops].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
}
