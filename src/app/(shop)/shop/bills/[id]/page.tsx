import { ChevronLeft, CircleCheck, CircleOff, MessageSquareWarning } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { ShopPapers } from "@/components/shop-papers";
import { formatIsoDay, formatWhen } from "@/lib/dates";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates, getLang } from "@/lib/i18n-server";
import { billQr, loadMyBill, loadPaperCompany, myShopSwitches } from "@/lib/my-shop";
import { isUuid } from "@/lib/staff";
import { rs } from "../../../../(app)/suppliers/supplier-ui";
import { Card } from "../../shop-ui";
import { AnswerBill } from "./answer-bill";

// One of the shop's own bills (T58): its items and money, "I received it" /
// "Something is wrong" (once, final), and both papers to print. Another
// shop's bill, a wrong id or "See bills" off: not found (myshop_bill gives null).

export async function generateMetadata(): Promise<Metadata> {
  return { title: messagesFor(await getLang()).shopApp.tabs.bills };
}

export default function ShopBillPage({ params }: PageProps<"/shop/bills/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ShopBill params={params} />
    </Suspense>
  );
}

async function ShopBill({ params }: Pick<PageProps<"/shop/bills/[id]">, "params">) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [dates, bill, on] = await Promise.all([getDates(), loadMyBill(id), myShopSwitches()]);
  if (!bill) notFound();
  const [company, qrSvg] = await Promise.all([loadPaperCompany(), billQr(bill.sale.code)]);
  const messages = messagesFor(dates.lang);
  const text = messages.shopApp;
  const { sale } = bill;
  const cancelled = sale.cancelledAt !== null;
  const pieces = sale.lines.reduce((sum, l) => sum + l.qty, 0);

  return (
    <div className="flex flex-col gap-4">
      <Link href="/shop/bills" className="inline-flex w-fit items-center gap-1 text-body-sm font-semibold text-green hover:underline">
        <ChevronLeft size={18} strokeWidth={2} aria-hidden="true" />{text.backToBills}
      </Link>

      <Card id="shop-bill" title={fill(text.billTitle, { code: sale.code })}>
        <p className="text-body-sm text-text-muted">{formatWhen(sale.createdAt, dates)}</p>
        {cancelled && (
          <p role="note" className="mt-3 flex gap-2 rounded-control bg-surface-muted p-3 text-body-sm">
            <CircleOff size={20} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-text-muted" />
            <span>{text.cancelledBill}{sale.cancelReason && <span className="block text-text-muted">{sale.cancelReason}</span>}</span>
          </p>
        )}
        <ul className="mt-3">
          {sale.lines.map((l) => (
            <li key={l.itemId} className="flex justify-between gap-3 border-b border-divider py-2.5 text-body-sm last:border-b-0">
              <span className="min-w-0">
                <span className="block font-semibold">{l.productName} · {l.size ?? messages.stock.oneSize}</span>
                <span className="block text-caption text-text-muted">
                  {l.qty} × {rs(l.price)}
                  {l.mrp !== null && ` · ${fill(messages.shopBill.mrp, { amount: rs(l.mrp) })}`}
                </span>
              </span>
              <b className="shrink-0">{rs(l.line)}</b>
            </li>
          ))}
        </ul>
        <dl className="mt-3 grid gap-1.5 text-body">
          <div className="flex justify-between gap-3 text-text-muted"><dt>{pieces === 1 ? text.piecesOne : fill(text.piecesTotal, { count: pieces })}</dt><dd /></div>
          <div className="flex justify-between gap-3 text-heading"><dt>{messages.shopPaper.total}</dt><dd className={cancelled ? "line-through decoration-1" : ""}>{rs(sale.total)}</dd></div>
          {!cancelled && (bill.stillOwed > 0 ? (
            <div className="flex justify-between gap-3 font-semibold">
              <dt>{text.stillToPay}{bill.dueOn && <span className="block text-caption font-normal text-text-muted">{fill(messages.shopMoney.payBy, { date: formatIsoDay(bill.dueOn, dates) })}</span>}</dt>
              <dd>{rs(bill.stillOwed)}</dd>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 font-semibold text-good"><CircleCheck size={18} strokeWidth={2} aria-hidden="true" />{messages.shopSale.paidInFull}</div>
          ))}
        </dl>
      </Card>

      {!cancelled && (
        <Card id="shop-answer" title={text.answerTitle}>
          {bill.answer === "received" ? (
            <p className="mt-2 flex items-start gap-2 rounded-control bg-good-bg p-3 text-body-sm text-good">
              <CircleCheck size={20} strokeWidth={2} aria-hidden="true" className="shrink-0" />
              {fill(text.saidReceived, { date: formatWhen(bill.answeredAt!, dates) })}
            </p>
          ) : bill.answer === "problem" ? (
            <div className="mt-2 flex items-start gap-2 rounded-control bg-danger-bg p-3 text-body-sm text-danger">
              <MessageSquareWarning size={20} strokeWidth={2} aria-hidden="true" className="shrink-0" />
              <span>
                {fill(text.saidWrong, { date: formatWhen(bill.answeredAt!, dates) })}
                <span className="mt-1 block text-charcoal">“{bill.note}”</span>
              </span>
            </div>
          ) : on.answer ? (
            <>
              <p className="mt-1 text-body-sm text-text-muted">{text.answerText}</p>
              <AnswerBill id={sale.id} text={text} />
            </>
          ) : (
            <p className="mt-1 text-body-sm text-text-muted">{text.notOn}</p>
          )}
          {bill.answer && <p className="mt-2 text-caption text-text-muted">{text.answerFinal}</p>}
        </Card>
      )}

      <ShopPapers
        sale={sale}
        company={company}
        qrSvg={qrSvg}
        printFirst={false}
        lang={dates.lang}
        text={{ ...messages.shopPaper, methods: messages.shopBill.methods, oneSize: messages.stock.oneSize, agent: messages.agents }}
        pageText={messages.shopSale}
        narrow
      />
    </div>
  );
}
