import { Clock, CreditCard, ReceiptText, ShoppingBag, TriangleAlert, Wallet } from "lucide-react";
import { StatePill } from "@/components/bill-state";
import Link from "next/link";
import { ItemPictures, ItemSummary, itemName } from "@/components/item-preview";
import { NumberCard } from "@/components/number-card";
import { EmptyState, SplitBar } from "@/components/visual";
import { formatDay, formatDayShort, formatIsoDay, monthLabel, monthStart, type Dates } from "@/lib/dates";
import { fill, type Messages } from "@/lib/i18n";
import { nepalDate } from "@/lib/nepali-date";
import { pickBills, type ShopMoney } from "@/lib/shop-bill-rules";
import type { ShopBill } from "@/lib/shop-bills";
import { rs } from "../../suppliers/supplier-ui";

// What an external shop owes (T37), copying the drawings "A shop's page"
// (laptop and phone) and "After a cancelled bill": four cards, its bills
// (each opens the bill's page) and, beside them, its payments.

type Text = Messages["shopMoney"];
type Preview = { oneSize: string; moreItems: string };

const key = (d: { year: number; month: number; day: number }) => d.year * 10_000 + d.month * 100 + d.day;
const dayKey = (iso: string) => key(nepalDate(new Date(iso)));

export type BillShow = "owing" | "late" | "month";

/** The bills a card shows (`?bills=`), by the same rules its number uses. */
export function shownBills(bills: ShopBill[], show: BillShow | null, dates: Dates): ShopBill[] {
  return pickBills(bills, show, key(monthStart(nepalDate(new Date()), dates.cal)), dayKey);
}

/** Owes (or "We owe this shop"), Late (red only when something is late), Credit left, Bought this month. */
export function MoneyCards({ money, bills, credit, dates, text, hrefs, active }: {
  money: ShopMoney; bills: ShopBill[]; credit: { on: boolean; limit: number | null }; dates: Dates; text: Text;
  /** Each filtering card's address (it drops the filter when that card is on). */
  hrefs: Record<BillShow, string>; active: BillShow | null;
}) {
  const owing = shownBills(bills, "owing", dates);
  const late = shownBills(bills, "late", dates);
  const oldest = Math.max(0, ...late.map((b) => b.lateDays));
  const thisMonth = shownBills(bills, "month", dates);
  // Of its live bills: what is paid, and what is still owed (late or not yet).
  const paid = bills.reduce((sum, b) => sum + (b.state === "cancelled" ? 0 : b.total - b.stillOwed), 0);
  const month = monthLabel(nepalDate(new Date()), dates).replace(/ \d+$/, "");
  // A card filters only when it has bills to show, or is on. (Its note shows, not a hint.)
  const filter = (s: BillShow, count: number) => (count || active === s ? { href: hrefs[s], active: active === s } : {});

  return (
    <section aria-label={text.moneyCards} className="grid w-full grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-4">
      {money.account > 0 ? (
        <NumberCard icon={Wallet} label={text.weOwe} value={rs(money.account)} note={text.weOweNote} tone="blue" />
      ) : (
        <NumberCard icon={ReceiptText} label={text.owes} value={rs(money.owes)}
          note={owing.length === 1 ? text.notPaidOne : fill(text.notPaid, { count: owing.length })} tone="green" {...filter("owing", owing.length)} />
      )}
      {money.late > 0 ? (
        <NumberCard icon={TriangleAlert} label={text.late} value={rs(money.late)}
          note={late.length === 1 ? fill(text.lateOne, { days: oldest }) : fill(text.lateMany, { count: late.length, days: oldest })} tone="red" {...filter("late", late.length)}
          part={money.owes > 0 ? { pct: (money.late / money.owes) * 100, tone: "red" } : undefined} />
      ) : (
        <NumberCard icon={Clock} label={text.late} value={rs(0)} note={text.nothingLate} tone="sage" />
      )}
      {credit.on && credit.limit !== null ? (
        <NumberCard icon={CreditCard} label={text.creditLeft} value={rs(Math.max(credit.limit - money.owes, 0))}
          note={fill(text.limitOf, { amount: rs(credit.limit) })} tone="blue"
          part={credit.limit > 0 ? { pct: (Math.max(credit.limit - money.owes, 0) / credit.limit) * 100, tone: "blue" } : undefined} />
      ) : (
        <NumberCard icon={CreditCard} label={text.creditLeft} value={text.creditOff} note={text.creditOffNote} tone="blue" />
      )}
      <NumberCard icon={ShoppingBag} label={text.boughtMonth} value={rs(thisMonth.reduce((sum, b) => sum + b.total, 0))}
        note={fill(thisMonth.length === 1 ? text.billsInOne : text.billsIn, { count: thisMonth.length, month })} tone="sand" {...filter("month", thisMonth.length)} />
      {paid + money.owes > 0 && (
        <div className="col-span-full rounded-card bg-surface p-4 shadow-card">
          <SplitBar label={text.moneySplit} parts={[
            { label: text.states.paid, value: paid, tone: "green", text: rs(paid) },
            { label: text.notLateYet, value: money.owes - money.late, tone: "orange", text: rs(money.owes - money.late) },
            { label: text.late, value: money.late, tone: "red", text: rs(money.late) },
          ]} />
        </div>
      )}
    </section>
  );
}

/** The shop's bills, newest first: a table on a laptop, rows on a phone. */
export function BillList({ bills, dates, text, preview }: { bills: ShopBill[]; dates: Dates; text: Text; preview: Preview }) {
  const day = (iso: string) => formatDayShort(nepalDate(new Date(iso)), dates);
  const payBy = (b: ShopBill) => (b.stillOwed > 0 ? fill(text.payBy, { date: formatIsoDay(b.dueOn, dates).replace(/ \d+$/, "") }) : null);
  const href = (b: ShopBill) => `/sales/${b.code}`;

  return (
    <section aria-labelledby="shop-bills" className="rounded-card bg-surface p-4 shadow-card md:p-5">
      <h2 id="shop-bills" className="text-heading">{text.bills}</h2>
      {bills.length === 0 ? (
        <EmptyState icon={ReceiptText}>{text.noBills}</EmptyState>
      ) : (
        <>
          <div className="mt-2.5 overflow-x-auto max-md:hidden">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
                  <th className="px-3.5 py-2">{text.colBill}</th>
                  <th className="px-2.5 py-2">{text.colItems}</th>
                  <th className="px-2.5 py-2 text-right">{text.colTotal}</th>
                  <th className="px-2.5 py-2 text-right">{text.colOwes}</th>
                  <th className="px-2.5 py-2">{text.colState}</th>
                </tr>
              </thead>
              <tbody>
                {bills.map((b) => (
                  <tr key={b.id} className="border-b border-divider text-body-sm last:border-b-0">
                    <td className="px-3.5 py-2">
                      <Link href={href(b)} className="font-semibold text-green hover:underline">{b.code}</Link>
                      <span className="block text-caption text-text-muted">{day(b.createdAt)}</span>
                    </td>
                    <td className="px-2.5 py-2"><ItemSummary items={b.items} text={preview} fallback="—" pictures={2} nameClass="max-w-52" /></td>
                    <td className={`px-2.5 py-2 text-right whitespace-nowrap ${b.state === "cancelled" ? "text-text-muted line-through decoration-1" : ""}`}>{rs(b.total)}</td>
                    <td className="px-2.5 py-2 text-right font-semibold whitespace-nowrap">{b.stillOwed > 0 ? rs(b.stillOwed) : "—"}</td>
                    <td className="px-2.5 py-2">
                      <StatePill bill={b} text={text} />
                      {payBy(b) && <span className="mt-0.5 block text-caption text-text-muted">{payBy(b)}</span>}
                      {b.cancelReason && <span className="mt-0.5 block max-w-48 truncate text-caption text-text-muted" title={b.cancelReason}>{b.cancelReason}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="mt-1 md:hidden">
            {bills.map((b) => (
              <li key={b.id} className="border-b border-divider last:border-b-0">
                <Link href={href(b)} aria-label={fill(text.openBill, { code: b.code })} className="flex items-start gap-3 py-3">
                  <ItemPictures items={b.items} shown={2} />
                  <span className="min-w-0 flex-1">
                    <span className="flex justify-between gap-2 text-body-sm font-semibold">
                      <span>{b.code}</span>
                      <span className={b.state === "cancelled" ? "text-text-muted line-through decoration-1" : ""}>{rs(b.total)}</span>
                    </span>
                    <span className="block truncate text-caption text-text-muted">
                      {b.items[0] ? itemName(b.items[0], preview) : "—"}
                      {b.items.length > 1 ? ` ${fill(preview.moreItems, { count: b.items.length - 1 })}` : ""}
                    </span>
                    <span className="block text-caption text-text-muted">{formatDay(nepalDate(new Date(b.createdAt)), dates)}</span>
                    {b.cancelReason && <span className="block truncate text-caption text-text-muted">{b.cancelReason}</span>}
                    <span className="mt-1.5 flex items-center justify-between gap-2">
                      <StatePill bill={b} text={text} />
                      {b.stillOwed > 0 && <span className="text-body-sm font-semibold">{fill(text.owesAmount, { amount: rs(b.stillOwed) })}</span>}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
