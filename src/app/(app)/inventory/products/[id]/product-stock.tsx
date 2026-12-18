import { ChevronRight, History } from "lucide-react";
import Link from "next/link";
import { formatWhen, type Dates } from "@/lib/dates";
import { fill, type Messages } from "@/lib/i18n";
import type { Movement } from "@/lib/stock";
import { kindText, qtyText } from "../../stock/stock-ui";
import { EmptyState } from "@/components/visual";

// One product's stock (T41), on its read-only page, only for people who may
// see stock: how much is at each place (each opens the Stock page for that
// place and this product), and its latest moves, each opening its slip.

/** The page a move came from: its sale, purchase bill, transfer, write-off or count. */
function slipHref(m: Movement): string | null {
  if (m.saleId) return `/sales/${m.saleId}`;
  if (m.billId) return `/purchase/${m.billId}`;
  if (m.transferId) return `/inventory/transfers/${m.transferId}`;
  if (m.writeOffId) return `/inventory/write-offs/${m.writeOffId}`;
  if (m.countId) return `/inventory/counts/${m.countId}`;
  return null;
}

export function ProductStock({ productId, places, moves, dates, text, stockText }: {
  productId: string;
  places: { id: string; name: string; onHand: number }[];
  moves: Movement[];
  dates: Dates;
  text: Messages["products"];
  stockText: Messages["stock"];
}) {
  const total = places.reduce((sum, p) => sum + p.onHand, 0);
  const n = (qty: number) => qty.toLocaleString("en-IN");
  return (
    <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
      <section aria-labelledby="places-title" className="rounded-card bg-surface p-5 shadow-card">
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h2 id="places-title" className="text-heading">{text.placesTitle}</h2>
          <p className="text-body-sm font-semibold">{fill(text.placesTotal, { qty: n(total) })}</p>
        </div>
        <ul className="mt-2">
          {places.map((p) => (
            <li key={p.id} className="border-b border-divider last:border-b-0">
              <Link
                href={`/inventory/stock?place=${p.id}&product=${productId}`}
                className="flex min-h-11 items-center gap-3 py-2 text-body hover:text-green"
              >
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                <span className={`font-semibold ${p.onHand < 0 ? "text-danger" : ""}`}>{n(p.onHand)}</span>
                <ChevronRight size={18} strokeWidth={2} aria-hidden="true" className="shrink-0 text-text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="moves-title" className="rounded-card bg-surface p-5 shadow-card">
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h2 id="moves-title" className="text-heading">{text.productMovesTitle}</h2>
          {moves.length > 0 && (
            <Link href={`/inventory/stock?product=${productId}`} className="inline-flex min-h-11 items-center gap-1 text-body-sm font-semibold text-green hover:underline">
              {text.seeAllMoves}
              <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
            </Link>
          )}
        </div>
        {moves.length === 0 ? (
          <EmptyState icon={History}>{text.noProductMoves}</EmptyState>
        ) : (
          <ul className="mt-1">
            {moves.map((m) => {
              const href = slipHref(m);
              const kind = kindText(m, stockText);
              return (
                <li key={m.id} className="flex min-h-11 items-center gap-3 border-b border-divider py-2 last:border-b-0">
                  <span className="min-w-0 flex-1">
                    {href ? (
                      <Link href={href} className="block truncate text-body-sm font-medium text-green hover:underline">{kind}</Link>
                    ) : (
                      <span className="block truncate text-body-sm font-medium">{kind}</span>
                    )}
                    <span className="block truncate text-caption text-text-muted">
                      {formatWhen(m.at, dates)} · {m.locationName}{m.size ? ` · ${m.size}` : ""}
                    </span>
                  </span>
                  <span className={`text-body-sm font-semibold whitespace-nowrap ${m.qty > 0 ? "text-good" : "text-danger"}`}>
                    {m.qty > 0 ? "+" : "−"}
                    {qtyText(Math.abs(m.qty), m.unit, stockText)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
