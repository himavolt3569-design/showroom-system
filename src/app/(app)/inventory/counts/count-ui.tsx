import { Ban, ChevronRight, CircleCheck, CircleOff, Clock, ScanBarcode } from "lucide-react";
import Link from "next/link";
import { ItemPictures } from "@/components/item-preview";
import { diffText, diffValue, type CountStatus } from "@/lib/count-rules";
import type { CountLine, MissingPile, StockCount } from "@/lib/counts";
import { formatDay, formatWhen, type Dates } from "@/lib/dates";
import { parseDay } from "@/lib/expiry";
import { fill, type Messages } from "@/lib/i18n";
import { Photo } from "../products/product-table";
import { qtyText } from "../stock/stock-ui";
import { rs } from "../../suppliers/supplier-ui";

// Bits of the Stock count pages (T18). No hooks, so server pages can use them.
// No mockup has a count page: the list copies the Write-offs list (pictures
// and "name · size × qty" in each row), the review copies the sale page's
// item table.

type Text = Messages["counts"];
type StockText = Messages["stock"];

/** "Counting", "Waiting", "Approved", "Refused" or "Cancelled", with an icon (never colour alone). */
export function CountStatusBadge({ status, text }: { status: CountStatus; text: Text }) {
  const [Icon, tone] = {
    open: [ScanBarcode, "bg-card-blue-box text-card-blue-ink"],
    waiting: [Clock, "bg-warning-bg text-warning"],
    approved: [CircleCheck, "bg-good-bg text-good"],
    refused: [CircleOff, "bg-danger-bg text-danger"],
    cancelled: [Ban, "bg-surface-muted text-text-muted"],
  }[status] as [typeof Clock, string];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-caption whitespace-nowrap ${tone}`}>
      <Icon size={14} strokeWidth={2} aria-hidden="true" />
      {text.statuses[status]}
    </span>
  );
}

/** "Harpic · 500ml" (or "One size"). */
export const itemName = (l: { productName: string; size: string | null }, text: Text) => `${l.productName} · ${l.size ?? text.oneSize}`;

/** "Batch L1 · expires 23 Dec 2026", "Batch L1" or "No batch". */
export function batchText(l: { batchNo: string | null; expiresOn: string | null }, text: Text, dates: Dates): string {
  if (!l.batchNo) return text.noBatch;
  const day = l.expiresOn ? parseDay(l.expiresOn) : null;
  return day ? fill(text.batchExpires, { batch: l.batchNo, date: formatDay(day, dates) }) : fill(text.batch, { batch: l.batchNo });
}

/** "Showroom · Cleaners", or the place alone for a count of everything. */
export const whereText = (c: Pick<StockCount, "placeName" | "categoryName">) => (c.categoryName ? `${c.placeName} · ${c.categoryName}` : c.placeName);

/** The list's Result: "All match", "2 differ · +5 / −3"; nothing while it is still being counted (the count is blind). */
export function resultText(c: StockCount, text: Text): string | null {
  if (c.status === "open" || c.status === "cancelled" || c.lines === 0) return null;
  if (c.differences === 0) return text.resultMatch;
  const differ = c.differences === 1 ? text.resultOne : fill(text.resultMany, { count: c.differences });
  return `${differ} · ${fill(text.resultPieces, { extra: c.extra.toLocaleString("en-IN"), missing: c.missing.toLocaleString("en-IN") })}`;
}

/** Pictures and "Harpic · 500ml × 12", "+4 more" under it. */
function CountedItems({ c, text }: { c: StockCount; text: Text }) {
  if (c.lines === 0) return <span className="text-text-muted">{text.nothingCounted}</span>;
  const first = c.preview[0];
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <ItemPictures items={c.preview} />
      <span className="min-w-0">
        <span className="block max-w-64 truncate font-medium">{itemName(first, text)} × {first.qty.toLocaleString("en-IN")}</span>
        {c.lines > 1 && <span className="block text-caption text-text-muted">{fill(text.moreItems, { count: c.lines - 1 })}</span>}
      </span>
    </span>
  );
}

/** The list of counts. `value` (Prem Sir only) adds the difference at cost of counts that were sent. */
export function CountTable({ rows, value, dates, text }: {
  rows: StockCount[]; value: ((c: StockCount) => number | null) | null; dates: Dates; text: Text;
}) {
  const valueText = (c: StockCount) => {
    if (!value || c.status === "open" || c.status === "cancelled") return null;
    const v = value(c);
    return v === null || v === 0 ? null : `${v > 0 ? "+" : "−"}${rs(Math.abs(v))}`;
  };
  return (
    <>
      <div className="mt-2.5 overflow-x-auto max-md:hidden">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
              <th className="px-3.5 py-2">{text.colStarted}</th>
              <th className="px-2.5 py-2">{text.colCount}</th>
              <th className="px-2.5 py-2">{text.colItems}</th>
              <th className="px-2.5 py-2">{text.colResult}</th>
              <th className="px-2.5 py-2">{text.colStatus}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className={`border-b border-divider text-body-sm last:border-b-0 ${c.status === "refused" || c.status === "cancelled" ? "text-text-muted" : ""}`}>
                <td className="px-3.5 py-2 whitespace-nowrap">
                  {formatWhen(c.startedAt, dates)}
                  <span className="block text-caption text-text-muted">{c.startedByName ?? "—"}</span>
                </td>
                <td className="px-2.5 py-2">
                  <Link href={`/inventory/counts/${c.id}`} className="font-medium hover:text-green hover:underline">{c.code}</Link>
                  <span className="block text-caption text-text-muted">{whereText(c)}</span>
                </td>
                <td className="px-2.5 py-2"><CountedItems c={c} text={text} /></td>
                <td className="px-2.5 py-2 whitespace-nowrap">
                  {resultText(c, text) ?? <span className="text-text-muted">—</span>}
                  {valueText(c) && <span className="block text-caption font-semibold">{valueText(c)}</span>}
                </td>
                <td className="px-2.5 py-2"><CountStatusBadge status={c.status} text={text} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="mt-2 md:hidden">
        {rows.map((c) => (
          <li key={c.id} className="border-b border-divider last:border-b-0">
            <Link href={`/inventory/counts/${c.id}`} className="flex min-h-16 items-center gap-3 py-2.5">
              {c.preview.length > 0 ? <ItemPictures items={c.preview} size="size-11" shown={1} /> : <Photo url={null} size="size-11" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body-sm font-semibold">{c.code} · {whereText(c)}</span>
                <span className="block truncate text-caption">
                  {c.lines === 0 ? text.nothingCounted : `${itemName(c.preview[0], text)} × ${c.preview[0].qty.toLocaleString("en-IN")}${c.lines > 1 ? ` ${fill(text.moreItems, { count: c.lines - 1 })}` : ""}`}
                </span>
                <span className="block truncate text-caption text-text-muted">{c.startedByName ?? "—"} · {formatWhen(c.startedAt, dates)}</span>
                <span className="mt-1 flex flex-wrap items-center gap-2">
                  <CountStatusBadge status={c.status} text={text} />
                  {resultText(c, text) && <span className="text-caption">{resultText(c, text)}</span>}
                  {valueText(c) && <span className="text-body-sm font-semibold">{valueText(c)}</span>}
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

/** "+2" in green, "−3" in red, "0" plain; with a word for screen readers (never colour alone). */
export function DiffCell({ n }: { n: number }) {
  const tone = n > 0 ? "text-good" : n < 0 ? "text-danger" : "text-text-muted";
  return <span className={`font-semibold whitespace-nowrap ${tone}`}>{diffText(n)}</span>;
}

/** Counted vs the books for each line, differences first. `costs` (Prem Sir only) adds the value at cost. */
export function ReviewTable({ lines, costs, dates, text, stock }: {
  lines: CountLine[]; costs: ReadonlyMap<string, number | null> | null; dates: Dates; text: Text; stock: StockText;
}) {
  const valueText = (l: CountLine) => {
    if (!costs || l.difference === 0) return "—";
    const v = diffValue(l, costs);
    return v === null ? "—" : `${v > 0 ? "+" : "−"}${rs(Math.abs(v))}`;
  };
  return (
    <>
      <div className="mt-2.5 overflow-x-auto max-md:hidden">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
              <th className="px-3.5 py-2">{text.colItem}</th>
              <th className="px-2.5 py-2">{text.colBatch}</th>
              <th className="px-2.5 py-2 text-right">{text.colCounted}</th>
              <th className="px-2.5 py-2 text-right">{text.colBooks}</th>
              <th className="px-2.5 py-2 text-right">{text.colDiff}</th>
              {costs && <th className="px-2.5 py-2 text-right">{text.colValue}</th>}
              <th className="px-2.5 py-2">{text.colBy}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id} className="border-b border-divider text-body-sm last:border-b-0">
                <td className="px-3.5 py-2">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Photo url={l.photoUrl} size="size-9" contain />
                    <span className="min-w-0">
                      <span className="block max-w-64 truncate">{itemName(l, text)}</span>
                      <span className="block text-caption text-text-muted">{l.batchCode ?? l.variantCode}</span>
                    </span>
                  </span>
                </td>
                <td className="px-2.5 py-2">{batchText(l, text, dates)}</td>
                <td className="px-2.5 py-2 text-right font-semibold whitespace-nowrap">{qtyText(l.counted, l.unit, stock)}</td>
                <td className="px-2.5 py-2 text-right whitespace-nowrap">{qtyText(l.system, l.unit, stock)}</td>
                <td className="px-2.5 py-2 text-right">
                  <DiffCell n={l.difference} />
                  {l.adjusted && <span className="block text-caption text-good">{text.corrected}</span>}
                </td>
                {costs && <td className="px-2.5 py-2 text-right whitespace-nowrap">{valueText(l)}</td>}
                <td className="px-2.5 py-2">
                  {l.countedByName ?? "—"}
                  <span className="block text-caption text-text-muted">{formatWhen(l.countedAt, dates)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="mt-2 md:hidden">
        {lines.map((l) => (
          <li key={l.id} className="flex items-center gap-3 border-b border-divider py-2.5 last:border-b-0">
            <Photo url={l.photoUrl} size="size-11" contain />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body-sm font-semibold">{itemName(l, text)}</span>
              <span className="block truncate text-caption text-text-muted">{batchText(l, text, dates)}</span>
              <span className="block truncate text-caption">
                {text.colCounted} {qtyText(l.counted, l.unit, stock)} · {text.colBooks} {qtyText(l.system, l.unit, stock)}
              </span>
              <span className="block truncate text-caption text-text-muted">{l.countedByName ?? "—"} · {formatWhen(l.countedAt, dates)}</span>
            </span>
            <span className="text-right">
              <DiffCell n={l.difference} />
              {costs && l.difference !== 0 && <span className="block text-caption">{valueText(l)}</span>}
              {l.adjusted && <span className="block text-caption text-good">{text.corrected}</span>}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Piles with stock at the place that weren't counted: left as they are. */
export function MissingList({ piles, place, dates, text, stock }: {
  piles: MissingPile[]; place: string; dates: Dates; text: Text; stock: StockText;
}) {
  return (
    <section aria-labelledby="count-missing" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <h2 id="count-missing" className="text-heading">{text.missingTitle}</h2>
      {piles.length === 0 ? (
        <p className="mt-1 text-body-sm text-text-muted">{text.missingNone}</p>
      ) : (
        <>
          <p className="mt-1 text-body-sm text-text-muted">{fill(text.missingText, { place })}</p>
          <ul className="mt-2 grid grid-cols-1 gap-x-6 md:grid-cols-2">
            {piles.map((p) => (
              <li key={`${p.variantId}|${p.batchId ?? "none"}`} className="flex items-center gap-3 border-b border-divider py-2">
                <Photo url={p.photoUrl} size="size-9" contain />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body-sm">{itemName(p, text)}</span>
                  <span className="block truncate text-caption text-text-muted">{batchText(p, text, dates)}</span>
                </span>
                <span className="text-body-sm whitespace-nowrap">{qtyText(p.qty, p.unit, stock)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
