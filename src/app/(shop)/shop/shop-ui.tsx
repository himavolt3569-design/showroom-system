import { ChevronRight, CircleCheck, MessageSquareWarning, ReceiptText, RotateCcw, Wallet } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { StatePill } from "@/components/bill-state";
import { EmptyState } from "@/components/visual";
import { formatDay, formatIsoDay, type Dates } from "@/lib/dates";
import { fill, type Messages } from "@/lib/i18n";
import type { MyBill, MyPayment } from "@/lib/my-shop";
import { nepalDate } from "@/lib/nepali-date";
import { rs } from "../../(app)/suppliers/supplier-ui";

// Pieces the shop app's pages share (T58): a card, a bill row, a payment row.

export type ShopText = Messages["shopApp"];
export type MoneyText = Messages["shopMoney"];

export function Card({ title, id, action, children }: { title: string; id: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-card bg-surface p-4 shadow-card md:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={id} className="text-heading">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function SeeAll({ href, text }: { href: string; text: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-0.5 text-body-sm font-semibold text-green hover:underline">
      {text}
      <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
    </Link>
  );
}

const day = (iso: string, dates: Dates) => formatDay(nepalDate(new Date(iso)), dates);

/** One bill: number, date, items, total, its state and what the shop said. Opens the bill. */
export function BillRows({ bills, dates, text, money, empty }: { bills: MyBill[]; dates: Dates; text: ShopText; money: MoneyText; empty: string }) {
  if (bills.length === 0) return <EmptyState icon={ReceiptText}>{empty}</EmptyState>;
  return (
    <ul className="mt-1">
      {bills.map((b) => (
        <li key={b.id} className="border-b border-divider last:border-b-0">
          <Link href={`/shop/bills/${b.id}`} aria-label={fill(money.openBill, { code: b.code })} className="flex items-center gap-3 py-3 hover:bg-surface-muted/50">
            <span aria-hidden="true" className={`flex size-11 shrink-0 items-center justify-center rounded-control ${b.state === "late" ? "bg-danger-bg text-danger" : "bg-card-green-box text-green"}`}>
              <ReceiptText size={22} strokeWidth={1.9} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex justify-between gap-2 text-body font-semibold">
                <span>{b.code}</span>
                <span className={b.cancelled ? "text-text-muted line-through decoration-1" : ""}>{rs(b.total)}</span>
              </span>
              <span className="block text-caption text-text-muted">
                {day(b.createdAt, dates)} · {b.items === 1 ? text.itemsOne : fill(text.items, { count: b.items })}
              </span>
              <span className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="flex flex-wrap items-center gap-1.5">
                  <StatePill bill={b} text={money} />
                  <Answer bill={b} text={text} />
                </span>
                {b.stillOwed > 0 && (
                  <span className="text-body-sm font-semibold">
                    {fill(text.toPay, { amount: rs(b.stillOwed) })}
                    {b.dueOn && b.state !== "late" && <span className="block text-right text-caption font-normal text-text-muted">{fill(money.payBy, { date: formatIsoDay(b.dueOn, dates) })}</span>}
                  </span>
                )}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Answer({ bill, text }: { bill: MyBill; text: ShopText }) {
  if (bill.cancelled) return null;
  if (bill.answer === "received")
    return <span className="inline-flex items-center gap-1 rounded-full bg-good-bg px-2.5 py-0.5 text-caption font-medium text-good"><CircleCheck size={14} strokeWidth={2} aria-hidden="true" />{text.pillReceived}</span>;
  if (bill.answer === "problem")
    return <span className="inline-flex items-center gap-1 rounded-full bg-danger-bg px-2.5 py-0.5 text-caption font-medium text-danger"><MessageSquareWarning size={14} strokeWidth={2} aria-hidden="true" />{text.pillProblem}</span>;
  return <span className="inline-flex items-center rounded-full bg-warning-bg px-2.5 py-0.5 text-caption font-medium text-warning">{text.pillCheck}</span>;
}

/** One payment (or money given back): when, how much, how, and with which bill. */
export function PaymentRows({ payments, dates, text, money, empty }: { payments: MyPayment[]; dates: Dates; text: ShopText; money: MoneyText; empty: string }) {
  if (payments.length === 0) return <EmptyState icon={Wallet}>{empty}</EmptyState>;
  return (
    <ul className="mt-1">
      {payments.map((p) => {
        const back = p.kind === "given_back";
        const Icon = back ? RotateCcw : Wallet;
        return (
          <li key={p.id} className="flex items-center gap-3 border-b border-divider py-3 last:border-b-0">
            <span aria-hidden="true" className={`flex size-11 shrink-0 items-center justify-center rounded-control ${back ? "bg-card-blue-box text-card-blue-ink" : "bg-good-bg text-good"}`}>
              <Icon size={22} strokeWidth={1.9} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex justify-between gap-2 text-body font-semibold">
                <span>{back ? text.givenBack : p.method ? money.methods[p.method] : text.paid}</span>
                <span className={p.cancelled ? "text-text-muted line-through decoration-1" : ""}>{rs(p.amount)}</span>
              </span>
              <span className="block text-caption text-text-muted">
                {formatIsoDay(p.paidOn, dates)}
                {p.billCode && ` · ${fill(money.withBill, { code: p.billCode })}`}
                {p.reference && ` · ${p.reference}`}
              </span>
              {p.cancelled && <span className="block text-caption font-medium text-danger">{money.cancelled}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** A part Super Admin switched off for this login. */
export function NotOn({ text }: { text: ShopText }) {
  return <EmptyState icon={ReceiptText} className="mt-0">{text.notOn}</EmptyState>;
}
