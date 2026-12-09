"use client";

import { useRouter } from "next/navigation";
import { SwitchList } from "@/components/switch-list";
import type { Messages } from "@/lib/i18n";
import { setSuppliersOn } from "./actions";

/** Super Admin's company switches (Settings → General). The menu follows at once. */
export function CompanySwitches({ suppliersOn, group, text }: { suppliersOn: boolean; group: string; text: Messages["settings"] }) {
  const router = useRouter();
  return (
    <div className="mt-2">
      <SwitchList
        groups={[{ title: group, rows: [{ key: "suppliers_on", label: text.suppliersOn, on: suppliersOn, note: text.suppliersOnNote }] }]}
        onChange={async (_key, on) => {
          const result = await setSuppliersOn(on);
          if (result.ok) router.refresh();
          return result;
        }}
        failedText={text.failed}
      />
    </div>
  );
}
