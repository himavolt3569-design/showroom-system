import { CircleAlert, CircleCheck, PackageX } from "lucide-react";
import Link from "next/link";
import { Photo } from "../products/product-table";
import { formatWhen, type Dates } from "@/lib/dates";
import { fill, type Messages } from "@/lib/i18n";
import type { Unit } from "@/lib/product-rules";
import type { Movement, StockSummary } from "@/lib/stock";
import type { StockState } from "@/lib/stock-rules";
import { Person } from "@/components/visual";

// Bits shared by the Stock page and the Products page (T13). No hooks, so
// both server and browser components can use them.

type Text = Messages["stock"];

/** "1 bottle", "24 bottles", "3 kg". */
export function qtyText(qty: number, unit: Unit, text: Text): string {
  return `${qty.toLocaleString("en-IN")} ${Math.abs(qty) === 1 ? text.unitOne[unit] : text.unitMany[unit]}`;
}

/** The Stock Value card's note: how it is valued, or how many sizes it leaves out. */
export function stockValueNote(stock: Pick<StockSummary, "atCost" | "unpriced">, text: Text): string {
  if (stock.unpriced) return fill(stock.atCost ? text.unpricedCost : text.unpriced, { count: stock.unpriced });
  return stock.atCost ? text.atCost : text.atPrice;
}

/** Out of stock / Low stock / In stock, with an icon (never colour alone). */
export function StockBadge({ state, text }: { state: StockState; text: Text }) {
  const look = {
    out: { Icon: PackageX, label: text.stateOut, tone: "bg-danger-bg text-danger" },
    low: { Icon: CircleAlert, label: text.stateLow, tone: "bg-warning-bg text-warning" },
    ok: { Icon: CircleCheck, label: text.stateOk, tone: "bg-good-bg text-good" },
  }[state];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-caption whitespace-nowrap ${look.tone}`}>
      <look.Icon size={14} strokeWidth={2} aria-hidden="true" />
      {look.label}
    </span>
  );
}

/**
 * "Stock in", "Stock out · Sold", "Purchase · PB0003", "Purchase cancelled · PB0003",
 * "Transfer · TR0001 · To Showroom", "Transfer · TR0001 · From Main warehouse", "Sale · S0001"
 * or "Sale cancelled · S0001" (T23c: a cancel puts the stock back).
 */
export function kindText(m: Pick<Movement, "kind" | "reason" | "qty" | "billCode" | "transferCode" | "otherPlace" | "saleCode" | "writeOffCode" | "countCode">, text: Text): string {
  if (m.kind === "write_off") return `${text.kinds.write_off}${m.writeOffCode ? ` · ${m.writeOffCode}` : ""}`;
  if (m.kind === "adjust") return `${text.kinds.adjust}${m.countCode ? ` · ${m.countCode}` : ""}`;
  if (m.kind === "sale") return `${m.qty > 0 ? text.saleCancelled : text.kinds.sale}${m.saleCode ? ` · ${m.saleCode}` : ""}`;
  if (m.kind === "purchase") return `${m.qty < 0 ? text.purchaseCancelled : text.kinds.purchase}${m.billCode ? ` · ${m.billCode}` : ""}`;
  if (m.kind === "transfer") {
    const where = m.otherPlace ? ` · ${fill(m.qty < 0 ? text.transferTo : text.transferFrom, { place: m.otherPlace })}` : "";
    return `${text.kinds.transfer}${m.transferCode ? ` · ${m.transferCode}` : ""}${where}`;
  }
  return m.reason ? `${text.kinds[m.kind]} · ${text.reasonShort[m.reason]}` : text.kinds[m.kind];
}

/**
 * The mockup's "Recent Stock Movements" table: when, product, type, signed
 * quantity (green in, red out) and the place. `full` adds batch, note and who.
 */
export function MovementTable({ moves, full = false, canOpen, dates, text }: {
  moves: Movement[]; full?: boolean; canOpen: boolean; dates: Dates; text: Text;
}) {
  const name = (m: Movement) => `${m.productName}${m.size ? ` ${m.size}` : ""}`;
  const qty = (m: Movement) => (
    <span className={`font-semibold whitespace-nowrap ${m.qty > 0 ? "text-good" : "text-danger"}`}>
      {m.qty > 0 ? "+" : "−"}
      {qtyText(Math.abs(m.qty), m.unit, text)}
    </span>
  );
  const product = (m: Movement) =>
    canOpen ? (
      <Link href={`/inventory/products/${m.productId}`} className="font-medium hover:text-green hover:underline">{name(m)}</Link>
    ) : (
      <span className="font-medium">{name(m)}</span>
    );
  return (
    <>
      <div className={`mt-2 overflow-x-auto ${full ? "max-md:hidden" : ""}`}>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-surface-muted text-[12.5px] font-semibold whitespace-nowrap">
              <th className="px-2.5 py-2">{text.colWhen}</th>
              <th className="px-2.5 py-2">{text.colProduct}</th>
              <th className="px-2.5 py-2">{text.colType}</th>
              <th className="px-2.5 py-2 text-right">{text.colQty}</th>
              {full && <th className="px-2.5 py-2">{text.colBatch}</th>}
              <th className="px-2.5 py-2">{full ? text.colBy : text.colPlace}</th>
            </tr>
          </thead>
          <tbody>
            {moves.map((m) => (
              <tr key={m.id} className="border-t border-divider text-[13px] align-top">
                <td className="px-2.5 py-1.5 whitespace-nowrap">{formatWhen(m.at, dates)}</td>
                <td className={`px-2.5 py-1.5 ${full ? "" : "whitespace-nowrap"}`}>
                  <span className="flex items-center gap-2.5">
                    <Photo url={m.photoUrl} size={full ? "size-9" : "size-8"} contain />
                    <span>
                      {product(m)}
                      {full && m.note && <span className="block text-caption text-text-muted">{m.note}</span>}
                    </span>
                  </span>
                </td>
                <td className="px-2.5 py-1.5 whitespace-nowrap">{full || m.kind === "purchase" || m.kind === "transfer" || m.kind === "sale" || m.kind === "write_off" || m.kind === "adjust" ? kindText(m, text) : text.kinds[m.kind]}</td>
                <td className="px-2.5 py-1.5 text-right">{qty(m)}</td>
                {full && <td className="px-2.5 py-1.5">{m.batchNo ?? "—"}</td>}
                <td className="px-2.5 py-1.5 whitespace-nowrap">{full ? (m.byName ? <Person name={m.byName} /> : "—") : m.locationName}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {full && (
        <ul className="mt-2 md:hidden">
          {moves.map((m) => (
            <li key={m.id} className="flex items-start gap-3 border-b border-divider py-2.5 last:border-b-0">
              <Photo url={m.photoUrl} size="size-10" contain />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body-sm">{product(m)}</span>
                <span className="block text-caption text-text-muted">
                  {kindText(m, text)}
                  {m.batchNo && ` · ${m.batchNo}`}
                </span>
                {m.note && <span className="block text-caption text-text-muted">{m.note}</span>}
                <span className="block text-caption text-text-muted">
                  {formatWhen(m.at, dates)}
                  {m.byName && ` · ${m.byName}`}
                </span>
              </span>
              <span className="text-body-sm">{qty(m)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
