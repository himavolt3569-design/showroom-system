import { fill, type Messages } from "@/lib/i18n";
import type { PrinterSwitches } from "@/lib/label-rules";

/** The three printer rows on Settings → General (T16), A4 first. Used by the switches and the read-only view. */
export function printerRows(printers: PrinterSwitches, text: Messages["settings"]) {
  return [
    { key: "print_a4_on", label: text.printA4, on: printers.a4, note: text.printA4Note },
    { key: "print_80_on", label: text.print80, on: printers.r80, note: text.print80Note },
    { key: "print_58_on", label: text.print58, on: printers.r58, note: text.print58Note },
  ];
}

/** The company's VAT-on-sales row (T23). */
export function salesRows(vatOn: boolean, text: Messages["settings"]) {
  return [{ key: "sales_vat_on", label: text.salesVatOn, on: vatOn, note: text.salesVatOnNote }];
}

export type PlaceSwitch = "selling_on" | "vat_on";
type PlaceInfo = { id: string; name: string; sellingOn: boolean; vatOn: boolean };

/** `place:<id>:selling_on` → the place and the switch, or null. */
export function parsePlaceKey(key: string): { placeId: string; column: PlaceSwitch } | null {
  const match = /^place:([0-9a-f-]{36}):(selling_on|vat_on)$/.exec(key);
  return match ? { placeId: match[1], column: match[2] as PlaceSwitch } : null;
}

/**
 * Each place's switches (T23): "sells at the counter", and "charges VAT" only
 * while the company's VAT on sales is on.
 */
export function placeRows(places: PlaceInfo[], vatOn: boolean, text: Messages["settings"]) {
  return places.flatMap((p) => [
    { key: `place:${p.id}:selling_on`, label: fill(text.placeSelling, { place: p.name }), on: p.sellingOn, note: text.placeSellingNote },
    ...(vatOn ? [{ key: `place:${p.id}:vat_on`, label: fill(text.placeVat, { place: p.name }), on: p.vatOn, note: text.placeVatNote }] : []),
  ]);
}
