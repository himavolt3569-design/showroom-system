import { ChevronRight, CircleCheck, CircleOff, Clock, Undo2 } from "lucide-react";
import Link from "next/link";
import { formatDay, formatWhen, type Dates } from "@/lib/dates";
import { parseDay } from "@/lib/expiry";
import type { Messages } from "@/lib/i18n";
import type { WriteOffStatus } from "@/lib/write-off-rules";
import type { WriteOff } from "@/lib/write-offs";
import { Photo } from "../products/product-table";
import { qtyText } from "../stock/stock-ui";
import { rs } from "../../suppliers/supplier-ui";

// Bits of the Write-offs pages (T14). No hooks, so server pages can use them.
// The list copies the Purchase list: picture, "name · size × qty", a status.

type Text = Messages["writeOffs"];
type StockText = Messages["stock"];

/** "Waiting", "Approved", "Refused" or "Withdrawn", with an icon (never colour alone). */
export function WriteOffStatus({ status, text }: { status: WriteOffStatus; text: Text }) {
  const [Icon, tone] = {
    pending: [Clock, "bg-warning-bg text-warning"],
    approved: [CircleCheck, "bg-good-bg text-good"],
    refused: [CircleOff, "bg-danger-bg text-danger"],
    withdrawn: [Undo2, "bg-surface-muted text-text-muted"],
  }[status] as [typeof Clock, string];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-caption whitespace-nowrap ${tone}`}>
      <Icon size={14} strokeWidth={2} aria-hidden="true" />
      {text.statuses[status]}
    </span>
  );
}

/** "adfg · 30 ml × 12 ml" */
export const itemLine = (w: Pick<WriteOff, "productName" | "size" | "qty" | "unit">, text: Text, stock: StockText) =>
  `${w.productName} · ${w.size ?? text.oneSize} × ${qtyText(w.qty, w.unit, stock)}`;

/** "Batch LOR1 · 23 Dec 2026", or "No batch". */
export function batchLine(w: Pick<WriteOff, "batchNo" | "expiresOn">, text: Text, dates: Dates): string {
  if (!w.batchNo) return text.noBatch;
  const day = w.expiresOn ? parseDay(w.expiresOn) : null;
  return `${text.batch} ${w.batchNo}${day ? ` · ${formatDay(day, dates)}` : ""}`;
}

/** The list of write-offs. `loss` (Prem Sir only) adds a Loss column: paisa, or null with no cost. */
export function WriteOffTable({ rows, loss, dates, text, stock }: {
  rows: WriteOff[]; loss: ((w: WriteOff) => number | null) | null; dates: Dates; text: Text; stock: StockText;
}) {
  const lossText = (w: WriteOff) => {
    if (!loss || w.status !== "approved") return "—";
    const value = loss(w);
    return value === null ? "—" : rs(value);
  };
  return (
    <>
      <div className="mt-2.5 overflow-x-auto max-md:hidden">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
              <th className="px-3.5 py-2">{text.colDate}</th>
              <th className="px-2.5 py-2">{text.colWriteOff}</th>
              <th className="px-2.5 py-2">{text.colItem}</th>
              <th className="px-2.5 py-2">{text.colReason}</th>
              {loss && <th className="px-2.5 py-2 text-right">{text.colLoss}</th>}
              <th className="px-2.5 py-2">{text.colStatus}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.id} className={`border-b border-divider text-body-sm last:border-b-0 ${w.status === "refused" || w.status === "withdrawn" ? "text-text-muted" : ""}`}>
                <td className="px-3.5 py-2 whitespace-nowrap">
                  {formatWhen(w.requestedAt, dates)}
                  <span className="block text-caption text-text-muted">{w.requestedByName ?? "—"}</span>
                </td>
                <td className="px-2.5 py-2">
                  <Link href={`/inventory/write-offs/${w.id}`} className="font-medium hover:text-green hover:underline">{w.code}</Link>
                  <span className="block text-caption text-text-muted">{w.placeName}</span>
                </td>
                <td className="px-2.5 py-2">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Photo url={w.pictureUrl} size="size-9" contain />
                    <span className="min-w-0">
                      <span className="block max-w-64 truncate">{w.productName} · {w.size ?? text.oneSize}</span>
                      <span className="block text-caption text-text-muted">
                        <span className="font-semibold text-charcoal">{qtyText(w.qty, w.unit, stock)}</span> · {batchLine(w, text, dates)}
                      </span>
                    </span>
                  </span>
                </td>
                <td className="px-2.5 py-2">
                  {text.reasons[w.reason]}
                  {w.note && <span className="block max-w-48 truncate text-caption text-text-muted">{w.note}</span>}
                </td>
                {loss && <td className="px-2.5 py-2 text-right font-semibold whitespace-nowrap">{lossText(w)}</td>}
                <td className="px-2.5 py-2"><WriteOffStatus status={w.status} text={text} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="mt-2 md:hidden">
        {rows.map((w) => (
          <li key={w.id} className="border-b border-divider last:border-b-0">
            <Link href={`/inventory/write-offs/${w.id}`} className="flex min-h-16 items-center gap-3 py-2.5">
              <Photo url={w.pictureUrl} size="size-11" contain />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body-sm font-semibold">{w.code} · {text.reasons[w.reason]}</span>
                <span className="block truncate text-caption">{itemLine(w, text, stock)}</span>
                <span className="block truncate text-caption text-text-muted">{w.placeName} · {formatWhen(w.requestedAt, dates)}</span>
                <span className="mt-1 flex flex-wrap items-center gap-2">
                  <WriteOffStatus status={w.status} text={text} />
                  {loss && w.status === "approved" && <span className="text-body-sm font-semibold">{lossText(w)}</span>}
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
