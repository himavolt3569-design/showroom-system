import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { defaultCount, printersOn } from "@/lib/label-rules";
import { loadLabelItems, loadPrinterSwitches, type LabelItem } from "@/lib/labels";
import { can } from "@/lib/permissions";
import { canPurchase, loadBill } from "@/lib/purchases";
import { primaryButton } from "../../settings/staff/staff-ui";
import { LabelWorkspace } from "./label-workspace";
import { Title } from "@/components/visual";

// Barcode labels (T16). No mockup has this page, so it copies the Stock page:
// number cards, then white cards. Needs "Print barcodes". Items can arrive
// chosen from the address: ?code=P0001-1-B1 (a batch's "Print label"),
// ?size=<size id> (a Stock row) or ?bill=<bill id> (a purchase bill: counts
// are the quantities bought).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default function BarcodesPage({ searchParams }: PageProps<"/inventory/barcodes">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <BarcodesContent searchParams={searchParams} />
    </Suspense>
  );
}

async function BarcodesContent({ searchParams }: Pick<PageProps<"/inventory/barcodes">, "searchParams">) {
  const [lang, params, allowed] = await Promise.all([getLang(), searchParams, can("barcodes.print")]);
  const text = messagesFor(lang).barcodes;
  const header = (
    <div className="mt-2 mb-4">
      <Title path="/inventory/barcodes" className="text-title">{text.title}</Title>
      <p className="text-body-sm text-text-muted">{text.subtitle}</p>
    </div>
  );

  if (!allowed) {
    return (
      <>
        {header}
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noAccess}</p>
        </section>
      </>
    );
  }

  const [items, switches, me] = await Promise.all([loadLabelItems(), loadPrinterSwitches(), getCurrentUser()]);
  const printers = printersOn(switches);

  if (printers.length === 0) {
    const isAdmin = me.role === "super_admin";
    return (
      <>
        {header}
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body font-medium">{text.noPrinters}</p>
          <p className="mt-1 text-body-sm text-text-muted">{isAdmin ? text.noPrintersAdmin : text.noPrintersStaff}</p>
          {isAdmin && <Link href="/settings" className={`${primaryButton} mt-4`}>{text.openSettings}</Link>}
        </section>
      </>
    );
  }

  const { start, billCode } = await startingItems(items, params);

  return (
    <>
      {header}
      {items.length === 0 ? (
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noItems}</p>
        </section>
      ) : (
        <LabelWorkspace items={items} printers={printers} start={start} billCode={billCode} lang={lang} text={text} />
      )}
    </>
  );
}

type Params = Awaited<PageProps<"/inventory/barcodes">["searchParams"]>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Items chosen from the address, with their starting counts. */
async function startingItems(items: LabelItem[], params: Params): Promise<{ start: { code: string; count: number }[]; billCode: string | null }> {
  const code = one(params.code);
  if (code) {
    const item = items.find((i) => i.code === code);
    return { start: item ? [{ code: item.code, count: defaultCount(item.onHand) }] : [], billCode: null };
  }

  const size = one(params.size);
  if (UUID.test(size)) {
    const ofSize = items.filter((i) => i.variantId === size);
    const stocked = ofSize.filter((i) => i.onHand > 0);
    return { start: (stocked.length ? stocked : ofSize).map((i) => ({ code: i.code, count: defaultCount(i.onHand) })), billCode: null };
  }

  const billId = one(params.bill);
  if (UUID.test(billId) && (await canPurchase())) {
    const found = await loadBill(billId);
    if (!found || found.bill.cancelledAt) return { start: [], billCode: null };
    const counts = new Map<string, number>();
    for (const line of found.lines) {
      const lineCode = line.batchCode ?? line.variantCode;
      if (items.some((i) => i.code === lineCode)) counts.set(lineCode, (counts.get(lineCode) ?? 0) + line.qty);
    }
    return { start: [...counts].map(([c, count]) => ({ code: c, count: defaultCount(count) })), billCode: found.bill.code };
  }

  return { start: [], billCode: null };
}
