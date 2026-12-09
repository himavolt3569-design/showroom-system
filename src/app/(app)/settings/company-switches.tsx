"use client";

import { useRouter } from "next/navigation";
import { SwitchList } from "@/components/switch-list";
import type { Messages } from "@/lib/i18n";
import type { PrinterSwitches } from "@/lib/label-rules";
import { printerRows } from "./settings-ui";
import { setPrinterOn, setSuppliersOn, type PrinterKey } from "./actions";

const PRINTER_KEYS: readonly PrinterKey[] = ["print_a4_on", "print_80_on", "print_58_on"];

/** Super Admin's company switches (Settings → General). The menu follows at once. */
export function CompanySwitches({ suppliersOn, printers, group, text }: {
  suppliersOn: boolean; printers: PrinterSwitches; group: string; text: Messages["settings"];
}) {
  const router = useRouter();
  return (
    <div className="mt-2">
      <SwitchList
        groups={[
          { title: group, rows: [{ key: "suppliers_on", label: text.suppliersOn, on: suppliersOn, note: text.suppliersOnNote }] },
          { title: text.printersTitle, rows: printerRows(printers, text) },
        ]}
        onChange={async (key, on) => {
          const result = key === "suppliers_on"
            ? await setSuppliersOn(on)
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
