"use client";

import { useRouter } from "next/navigation";
import { SwitchList } from "@/components/switch-list";
import type { Messages } from "@/lib/i18n";
import type { PrinterSwitches } from "@/lib/label-rules";
import { parsePlaceKey, placeRows, printerRows, salesRows } from "./settings-ui";
import { setPlaceSwitch, setPrinterOn, setSalesVatOn, setSuppliersOn, type PrinterKey } from "./actions";

const PRINTER_KEYS: readonly PrinterKey[] = ["print_a4_on", "print_80_on", "print_58_on"];

/** Super Admin's company switches (Settings → General). The menu follows at once. */
export function CompanySwitches({ suppliersOn, printers, vatOn, places, group, text }: {
  suppliersOn: boolean;
  printers: PrinterSwitches;
  /** VAT on sales (T23). */
  vatOn: boolean;
  places: { id: string; name: string; sellingOn: boolean; vatOn: boolean }[];
  group: string;
  text: Messages["settings"];
}) {
  const router = useRouter();
  return (
    <div className="mt-2">
      <SwitchList
        groups={[
          { title: group, rows: [{ key: "suppliers_on", label: text.suppliersOn, on: suppliersOn, note: text.suppliersOnNote }] },
          { title: text.salesTitle, rows: salesRows(vatOn, text) },
          // One place always sells, and the company's VAT switch is enough.
          ...(places.length > 1 ? [{ title: text.placesTitle, rows: placeRows(places, vatOn, text) }] : []),
          { title: text.printersTitle, rows: printerRows(printers, text) },
        ]}
        onChange={async (key, on) => {
          const place = parsePlaceKey(key);
          const result = key === "suppliers_on" ? await setSuppliersOn(on)
            : key === "sales_vat_on" ? await setSalesVatOn(on)
            : place ? await setPlaceSwitch(place.placeId, place.column, on)
            : PRINTER_KEYS.includes(key as PrinterKey) ? await setPrinterOn(key as PrinterKey, on) : { ok: false };
          if (result.ok) router.refresh();
          return result;
        }}
        failedText={text.failed}
      />
      <p className="mt-3 text-caption text-text-muted">{text.printersNote}</p>
    </div>
  );
}
