import type { Messages } from "@/lib/i18n";
import type { PrinterSwitches } from "@/lib/label-rules";

/** The three printer rows on Settings → General (T16), A4 first. Used by the switches and the read-only view. */
export function printerRows(printers: PrinterSwitches, text: Messages["settings"]) {
  return [
    { key: "print_a4_on", label: text.printA4, on: printers.a4, note: text.printA4Note },
    { key: "print_80_on", label: text.print80, on: printers.r80, note: text.print80Note },
    { key: "print_58_on", label: text.print58, on: printers.r58, note: text.print58Note },
  ];
}
