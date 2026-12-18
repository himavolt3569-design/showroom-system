import { ChevronRight, CircleCheck, CircleOff } from "lucide-react";
import Link from "next/link";
import { StatePill } from "@/components/bill-state";
import { ItemPictures, ItemSummary, itemName } from "@/components/item-preview";
import { formatWhen, type Dates } from "@/lib/dates";
import { formatRs } from "@/lib/format";
import { fill, type Messages } from "@/lib/i18n";
import type { SaleRow } from "@/lib/sales";
import { Person } from "@/components/visual";

// The sales list (T23c), copying the Purchase list: date, bill number, place,
// the items (pictures, "name · size × qty", "+2 more": the developer's rule),
// total, how it was paid, who sold it and its status. A shop bill (T38) shows
// the shop under its number and its state (Part paid, Baki, late…) for those
// who may see shops' money. No hooks, so server pages can use it.

type Text = Messages["sales"];

export const rs = (paisa: number) => formatRs(paisa / 100);

export function SaleStatus({ cancelled, text }: { cancelled: boolean; text: Text }) {
  const [Icon, label, tone] = cancelled
    ? [CircleOff, text.statusCancelled, "bg-surface-muted text-text-muted"]
    : [CircleCheck, text.statusPaid, "bg-good-bg text-good"];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-caption whitespace-nowrap ${tone}`}>
      <Icon size={14} strokeWidth={2} aria-hidden="true" />
      {label}
    </span>
  );
}

const paidBy = (s: SaleRow, methods: Messages["pos"]["methods"]) =>
  s.methods.length > 1 ? `${methods.mixed} (${s.methods.map((m) => methods[m]).join(", ")})` : (s.methods.map((m) => methods[m]).join("") || "—");

/** A shop bill's state when known, else Paid or Cancelled. */
export function BillStatus({ sale, text, stateText }: { sale: SaleRow; text: Text; stateText: Messages["shopMoney"] }) {
  return sale.state ? <StatePill bill={{ state: sale.state, lateDays: sale.lateDays }} text={stateText} /> : <SaleStatus cancelled={sale.cancelled} text={text} />;
}

export function SaleTable({ sales, showPlace, showAgent = false, agentText, dates, text, methods, stateText }: {
  sales: SaleRow[]; showPlace: boolean;
  /** A shop bill's agent (T47), for the office; "—" for the office's own bills. */
  showAgent?: boolean; agentText?: Pick<Messages["agents"], "pickerLabel" | "agentOf">;
  dates: Dates; text: Text; methods: Messages["pos"]["methods"]; stateText: Messages["shopMoney"];
}) {
  const items = (n: number) => (n === 1 ? text.itemOne : fill(text.itemCount, { count: n }));
  return (
    <>
      <div className="mt-2.5 overflow-x-auto max-md:hidden">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
              <th className="px-3.5 py-2">{text.colDate}</th>
              <th className="px-2.5 py-2">{text.colBill}</th>
              {showPlace && <th className="px-2.5 py-2">{text.colPlace}</th>}
              <th className="px-2.5 py-2">{text.colItems}</th>
              {showAgent && <th className="px-2.5 py-2">{agentText?.pickerLabel}</th>}
              <th className="px-2.5 py-2 text-right">{text.colTotal}</th>
              <th className="px-2.5 py-2">{text.colPaid}</th>
              <th className="px-2.5 py-2">{text.colSeller}</th>
              <th className="px-2.5 py-2">{text.colStatus}</th>
            </tr>
          </thead>
          <tbody>
            {sales.map((s) => (
              <tr key={s.id} className={`border-b border-divider text-body-sm last:border-b-0 ${s.cancelled ? "text-text-muted" : ""}`}>
                <td className="px-3.5 py-2 whitespace-nowrap">{formatWhen(s.createdAt, dates)}</td>
                <td className="px-2.5 py-2">
                  <Link href={`/sales/${s.id}`} className="font-medium hover:text-green hover:underline">{s.code}</Link>
                  {s.customerName && <span className="block max-w-32 truncate text-caption text-text-muted">{s.customerName}</span>}
                </td>
                {showPlace && <td className="px-2.5 py-2 whitespace-nowrap">{s.placeName}</td>}
                <td className="px-2.5 py-2"><ItemSummary items={s.items} text={text} fallback={items(s.items.length)} /></td>
                {showAgent && <td className={`px-2.5 py-2 whitespace-nowrap ${s.agentName ? "font-semibold" : ""}`}>{s.shopId ? (s.agentName ? <Person name={s.agentName} /> : "—") : ""}</td>}
                <td className={`px-2.5 py-2 text-right font-semibold whitespace-nowrap ${s.cancelled ? "line-through decoration-1" : ""}`}>{rs(s.total)}</td>
                <td className="px-2.5 py-2">{paidBy(s, methods)}</td>
                <td className="px-2.5 py-2 whitespace-nowrap">{s.seller ?? "—"}</td>
                <td className="px-2.5 py-2"><BillStatus sale={s} text={text} stateText={stateText} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="mt-2 md:hidden">
        {sales.map((s) => (
          <li key={s.id} className="border-b border-divider last:border-b-0">
            <Link href={`/sales/${s.id}`} className="flex min-h-16 items-center gap-3 py-2.5">
              <ItemPictures items={s.items} size="size-11" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body-sm font-semibold">
                  {s.code}
                  {s.shopId && s.customerName && ` · ${s.customerName}`}
                  {showPlace && ` · ${s.placeName}`}
                </span>
                {s.items[0] && (
                  <span className="block truncate text-caption">
                    {itemName(s.items[0], text)}
                    {s.items.length > 1 && ` ${fill(text.moreItems, { count: s.items.length - 1 })}`}
                  </span>
                )}
                <span className="block truncate text-caption text-text-muted">
                  {formatWhen(s.createdAt, dates)}{s.methods.length > 0 && ` · ${paidBy(s, methods)}`}{s.seller && ` · ${s.seller}`}
                </span>
                {showAgent && s.agentName && agentText && (
                  <span className="block truncate text-caption font-semibold">{fill(agentText.agentOf, { name: s.agentName })}</span>
                )}
                <span className="mt-1 flex flex-wrap items-center gap-2">
                  <span className={`text-body-sm font-semibold ${s.cancelled ? "text-text-muted line-through decoration-1" : ""}`}>{rs(s.total)}</span>
                  <BillStatus sale={s} text={text} stateText={stateText} />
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
