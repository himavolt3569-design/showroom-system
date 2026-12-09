import { ArrowRight, ChevronRight } from "lucide-react";
import Link from "next/link";
import { fill, type Lang, type Messages } from "@/lib/i18n";
import { formatWhen } from "@/lib/nepali-date";
import type { Transfer } from "@/lib/transfers";

// The list of transfer slips (T23). No hooks, so server pages can use it.
// Copies the Purchase page's bill list: a table on a laptop, list cards on a phone.

type Text = Messages["transfers"];

const items = (n: number, text: Text) => (n === 1 ? text.itemOne : fill(text.itemCount, { count: n }));

/** "Main warehouse → Showroom". */
export function Route({ from, to }: { from: string; to: string }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {from}
      <ArrowRight size={15} strokeWidth={2} aria-hidden="true" className="text-text-muted" />
      <span className="sr-only">→</span>
      {to}
    </span>
  );
}

export function TransferTable({ transfers, lang, text }: { transfers: Transfer[]; lang: Lang; text: Text }) {
  return (
    <>
      <div className="mt-2.5 overflow-x-auto max-md:hidden">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
              <th className="px-3.5 py-2">{text.colWhen}</th>
              <th className="px-2.5 py-2">{text.colSlip}</th>
              <th className="px-2.5 py-2">{text.colRoute}</th>
              <th className="px-2.5 py-2 text-right">{text.colItems}</th>
              <th className="px-2.5 py-2 text-right">{text.colQty}</th>
              <th className="px-2.5 py-2">{text.colBy}</th>
            </tr>
          </thead>
          <tbody>
            {transfers.map((t) => (
              <tr key={t.id} className="border-b border-divider text-body-sm last:border-b-0">
                <td className="px-3.5 py-2 whitespace-nowrap">{formatWhen(t.at, lang)}</td>
                <td className="px-2.5 py-2">
                  <Link href={`/inventory/transfers/${t.id}`} className="font-medium hover:text-green hover:underline">{t.code}</Link>
                  {t.note && <span className="block max-w-56 truncate text-caption text-text-muted">{t.note}</span>}
                </td>
                <td className="px-2.5 py-2"><Route from={t.fromName} to={t.toName} /></td>
                <td className="px-2.5 py-2 text-right whitespace-nowrap">{items(t.itemCount, text)}</td>
                <td className="px-2.5 py-2 text-right font-semibold whitespace-nowrap">{t.qtyTotal.toLocaleString("en-IN")}</td>
                <td className="px-2.5 py-2 whitespace-nowrap">{t.byName ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="mt-2 md:hidden">
        {transfers.map((t) => (
          <li key={t.id} className="border-b border-divider last:border-b-0">
            <Link href={`/inventory/transfers/${t.id}`} className="flex min-h-16 items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body-sm font-semibold">{t.code}</span>
                <span className="block text-caption text-text-muted"><Route from={t.fromName} to={t.toName} /></span>
                <span className="block truncate text-caption text-text-muted">
                  {items(t.itemCount, text)} · {formatWhen(t.at, lang)}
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
