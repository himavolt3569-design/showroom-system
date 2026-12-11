import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { ItemPictures, ItemSummary, itemName } from "@/components/item-preview";
import type { Dates } from "@/lib/dates";
import { fill, type Messages } from "@/lib/i18n";
import type { Bill } from "@/lib/purchases";
import { BillStatus, dayLabel, rs } from "../suppliers/supplier-ui";

// The list of purchase bills (T15): on the Purchase page and on a supplier's
// page (without the supplier column). No hooks, so server pages can use it.

type Text = Messages["purchase"];

const items = (n: number, text: Text) => (n === 1 ? text.itemOne : fill(text.itemCount, { count: n }));

export function BillTable({ bills, showSupplier = true, dates, text }: { bills: Bill[]; showSupplier?: boolean; dates: Dates; text: Text }) {
  return (
    <>
      <div className="mt-2.5 overflow-x-auto max-md:hidden">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
              <th className="px-3.5 py-2">{text.colDate}</th>
              <th className="px-2.5 py-2">{text.colBill}</th>
              {showSupplier && <th className="px-2.5 py-2">{text.colSupplier}</th>}
              <th className="px-2.5 py-2">{text.colItems}</th>
              <th className="px-2.5 py-2 text-right">{text.colTotal}</th>
              <th className="px-2.5 py-2">{text.colStatus}</th>
            </tr>
          </thead>
          <tbody>
            {bills.map((b) => (
              <tr key={b.id} className={`border-b border-divider text-body-sm last:border-b-0 ${b.cancelledAt ? "text-text-muted" : ""}`}>
                <td className="px-3.5 py-2 whitespace-nowrap">{dayLabel(b.billDate, dates)}</td>
                <td className="px-2.5 py-2">
                  <Link href={`/purchase/${b.id}`} className="font-medium hover:text-green hover:underline">{b.code}</Link>
                  <span className="block text-caption text-text-muted">{b.billNo}</span>
                </td>
                {showSupplier && (
                  <td className="px-2.5 py-2">
                    <Link href={`/suppliers/${b.supplierId}`} className="hover:text-green hover:underline">{b.supplierName}</Link>
                  </td>
                )}
                <td className="px-2.5 py-2"><ItemSummary items={b.items} text={text} fallback={items(b.itemCount, text)} /></td>
                <td className={`px-2.5 py-2 text-right font-semibold whitespace-nowrap ${b.cancelledAt ? "line-through decoration-1" : ""}`}>{rs(b.total)}</td>
                <td className="px-2.5 py-2"><BillStatus cancelled={Boolean(b.cancelledAt)} text={text} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="mt-2 md:hidden">
        {bills.map((b) => (
          <li key={b.id} className="border-b border-divider last:border-b-0">
            <Link href={`/purchase/${b.id}`} className="flex min-h-16 items-center gap-3 py-2.5">
              <ItemPictures items={b.items} size="size-11" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body-sm font-semibold">
                  {b.code}
                  {showSupplier && ` · ${b.supplierName}`}
                </span>
                {b.items[0] && (
                  <span className="block truncate text-caption">
                    {itemName(b.items[0], text)}
                    {b.items.length > 1 && ` ${fill(text.moreItems, { count: b.items.length - 1 })}`}
                  </span>
                )}
                <span className="block truncate text-caption text-text-muted">{b.billNo} · {dayLabel(b.billDate, dates)}</span>
                <span className="mt-1 flex flex-wrap items-center gap-2">
                  <span className={`text-body-sm font-semibold ${b.cancelledAt ? "text-text-muted line-through decoration-1" : ""}`}>{rs(b.total)}</span>
                  <BillStatus cancelled={Boolean(b.cancelledAt)} text={text} />
                </span>
              </span>
              <ChevronRight size={18} strokeWidth={1.9} aria-hidden="true" className="text-text-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
