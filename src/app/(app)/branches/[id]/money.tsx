import { CircleCheck, CircleX, Clock, CreditCard, HandCoins, ReceiptText, ShoppingBag, TriangleAlert, Wallet } from "lucide-react";
import Link from "next/link";
import { ItemPictures, ItemSummary, itemName } from "@/components/item-preview";
import { NumberCard } from "@/components/number-card";
import { formatDay, formatDayShort, formatIsoDay, monthLabel, monthStart, type Dates } from "@/lib/dates";
import { fill, type Messages } from "@/lib/i18n";
import { nepalDate } from "@/lib/nepali-date";
import type { BillState, ShopMoney } from "@/lib/shop-bill-rules";
import type { ShopBill } from "@/lib/shop-bills";
import { rs } from "../../suppliers/supplier-ui";

// What an external shop owes (T37), copying the drawings "A shop's page"
// (laptop and phone) and "After a cancelled bill": four cards, its bills
// (each opens the bill's page) and, beside them, its payments.

type Text = Messages["shopMoney"];
type Preview = { oneSize: string; moreItems: string };

const key = (d: { year: number; month: number; day: number }) => d.year * 10_000 + d.month * 100 + d.day;

/** Owes (or "We owe this shop"), Late (red only when something is late), Credit left, Bought this month. */
export function MoneyCards({ money, bills, credit, dates, text }: {
  money: ShopMoney; bills: ShopBill[]; credit: { on: boolean; limit: number | null }; dates: Dates; text: Text;
}) {
  const owing = bills.filter((b) => b.stillOwed > 0);
  const late = bills.filter((b) => b.lateDays > 0);
  const oldest = Math.max(0, ...late.map((b) => b.lateDays));
  const today = nepalDate(new Date());
  const from = key(monthStart(today, dates.cal));
  const thisMonth = bills.filter((b) => b.state !== "cancelled" && key(nepalDate(new Date(b.createdAt))) >= from);
  const month = monthLabel(today, dates).replace(/ \d+$/, "");

  return (
    <section aria-label={text.moneyCards} className="grid w-full grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-4">
      {money.account > 0 ? (
        <NumberCard icon={Wallet} label={text.weOwe} value={rs(money.account)} note={text.weOweNote} tone="blue" />
      ) : (
        <NumberCard icon={ReceiptText} label={text.owes} value={rs(money.owes)}
          note={owing.length === 1 ? text.notPaidOne : fill(text.notPaid, { count: owing.length })} tone="green" />
      )}
      {money.late > 0 ? (
        <NumberCard icon={TriangleAlert} label={text.late} value={rs(money.late)}
          note={late.length === 1 ? fill(text.lateOne, { days: oldest }) : fill(text.lateMany, { count: late.length, days: oldest })} tone="red" />
      ) : (
        <NumberCard icon={Clock} label={text.late} value={rs(0)} note={text.nothingLate} tone="sage" />
      )}
      {credit.on && credit.limit !== null ? (
        <NumberCard icon={CreditCard} label={text.creditLeft} value={rs(Math.max(credit.limit - money.owes, 0))}
          note={fill(text.limitOf, { amount: rs(credit.limit) })} tone="blue" />
      ) : (
        <NumberCard icon={CreditCard} label={text.creditLeft} value={text.creditOff} note={text.creditOffNote} tone="blue" />
      )}
      <NumberCard icon={ShoppingBag} label={text.boughtMonth} value={rs(thisMonth.reduce((sum, b) => sum + b.total, 0))}
        note={fill(thisMonth.length === 1 ? text.billsInOne : text.billsIn, { count: thisMonth.length, month })} tone="sand" />
    </section>
  );
}

const STATE_LOOK: Record<BillState, { icon: typeof CircleCheck; look: string }> = {
  paid: { icon: CircleCheck, look: "bg-good-bg text-good" },
  part: { icon: HandCoins, look: "bg-surface-muted text-charcoal" },
  baki: { icon: Clock, look: "bg-surface-muted text-charcoal" },
  late: { icon: TriangleAlert, look: "bg-danger-bg text-danger" },
  cancelled: { icon: CircleX, look: "bg-surface-muted text-text-muted" },
};

function StatePill({ bill, text }: { bill: ShopBill; text: Text }) {
  const { icon: Icon, look } = STATE_LOOK[bill.state];
  const label = bill.state === "late" ? fill(text.daysLate, { days: bill.lateDays }) : text.states[bill.state];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-caption font-medium whitespace-nowrap ${look}`}>
      <Icon size={14} strokeWidth={2} aria-hidden="true" />
      {label}
    </span>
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
        <p className="mt-3 text-body-sm text-text-muted">{text.noBills}</p>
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
