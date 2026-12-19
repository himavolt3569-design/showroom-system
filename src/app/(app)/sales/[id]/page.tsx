import { CircleCheck, CircleOff, MessageSquareWarning } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { myBag } from "@/lib/agents";
import { loadBillCommission } from "@/lib/agent-money";
import { getCurrentUser } from "@/lib/auth";
import { ShopPapers } from "@/components/shop-papers";
import { formatDay, formatWhen } from "@/lib/dates";
import { parseDay } from "@/lib/expiry";
import { fill, messagesFor, type Messages } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { loadPrinterSwitches } from "@/lib/labels";
import { can } from "@/lib/permissions";
import { isSaleCode, lineText, pctLabel, receiptPrinters } from "@/lib/receipt-rules";
import { loadSale, receiptOf, type SaleLine } from "@/lib/sales";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";
import { Photo } from "../../inventory/products/product-table";
import { qtyText } from "../../inventory/stock/stock-ui";
import { BackLink } from "../../suppliers/supplier-ui";
import { SaleStatus, rs } from "../sale-ui";
import { CancelSale } from "./cancel-sale";
import { PrintAgain } from "./print-again";
import { Title, Person, SplitBar } from "@/components/visual";

// One sale (T23c): its items with the batches they came from, the totals,
// how it was paid, who sold it, its receipt (Print again) and Cancel. Opened
// from the sales list, the counter, or a receipt's QR (`/sales/S0001`).
// Readable by whoever may read the sale (RLS): its seller, "Cancel sales"
// and Super Admin; anyone else gets "not found".
// A shop bill (T36) shows its shop, what it still owes, its "pay by" date
// and who allowed it over the limit, MRP beside each price, and the Bill and
// Delivery Slip instead of the receipt. After Save it opens with ?print=1.

export default function SalePage({ params, searchParams }: PageProps<"/sales/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SaleContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function SaleContent({ params, searchParams }: Pick<PageProps<"/sales/[id]">, "params" | "searchParams">) {
  // An agent never cancels, whatever his switches say (T47; cancel_sale() refuses him too).
  // myBag() after can(): the login check comes first, as everywhere.
  const [{ id }, query, dates, canCancel] = await Promise.all([
    params, searchParams, getDates(), can("sales.cancel").then(async (yes) => yes && !(await myBag())),
  ]);
  const messages = messagesFor(dates.lang);
  const text = messages.sales;
  const code = decodeURIComponent(id).toUpperCase();
  const by = isUuid(id) ? { id } : isSaleCode(code) ? { code } : null;
  if (!by) notFound();

  const sale = await loadSale(by);
  if (!sale) notFound();
  // Commission only on an agent's bill (T51); agent_bills() shows it to him and to "See agent money".
  const [receipt, printers, commission, me, shopSays] = await Promise.all([
    receiptOf(sale, messages.stock.oneSize), loadPrinterSwitches(),
    sale.shop?.agent ? loadBillCommission(sale.id) : null, getCurrentUser(),
    sale.shop ? loadShopAnswer(sale.id) : null,
  ]);
  const cancelled = sale.cancelledAt !== null;
  const shop = sale.shop;
  const shopText = messages.shopSale;

  const sizeName = (l: SaleLine) => `${l.productName} · ${l.size ?? messages.stock.oneSize}`;
  // Each batch the line was sold from, on its own line: "B12 · Exp 19 Jan 2027 (3)".
  const batchText = (l: SaleLine) =>
    l.batches.length === 0
      ? "—"
      : l.batches.map((b, i) => {
        const day = b.expiresOn ? parseDay(b.expiresOn) : null;
        const name = b.batchNo ?? text.noBatch;
        const shown = day ? fill(text.batchExp, { batch: name, date: formatDay(day, dates) }) : name;
        return <span key={i} className="block">{l.batches.length > 1 ? `${shown} (${b.qty})` : shown}</span>;
      });
  const priceText = (l: SaleLine) => {
    const { qtyPrice, setNote } = lineText(l.qty, l.parts);
    return setNote ? `${qtyPrice} (${setNote})` : qtyPrice;
  };
  const notes = (l: SaleLine) => (
    <>
      {l.typedPrice !== null && <span className="block text-caption text-text-muted">{fill(text.typedFrom, { price: rs(l.price) })}</span>}
      {l.expiredReason && <span className="block text-caption text-danger">{fill(text.expiredSold, { reason: l.expiredReason })}</span>}
      {l.mrp !== null && <span className="block text-caption text-text-muted">{fill(messages.shopBill.mrp, { amount: rs(l.mrp) })}</span>}
    </>
  );

  return (
    <>
      <BackLink href="/sales/bills" text={text.back} />
      <div className="mt-1 mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <Title path="/sales" className="text-title">{fill(text.saleTitle, { code: sale.code })}</Title>
          <p className="text-body-sm text-text-muted">
            {shop && (
              <>
                <Link href={`/branches/${shop.id}`} className="font-semibold text-green hover:underline">{sale.customerName}</Link>
                {" · "}
              </>
            )}
            {fill(text.soldAt, { place: sale.placeName, when: formatWhen(sale.createdAt, dates) })}
          </p>
        </div>
        {shop && !cancelled && shop.stillOwed !== null ? <ShopStatus owed={shop.stillOwed} late={shop.lateDays > 0} text={shopText} /> : <SaleStatus cancelled={cancelled} text={text} />}
      </div>

      {cancelled && (
        <section role="note" className="mb-4 flex gap-2.5 rounded-card bg-surface-muted p-4 text-body-sm">
          <CircleOff size={20} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0 text-text-muted" />
          <span>
            <span className="block font-semibold">{text.cancelledBanner}</span>
            <span className="block text-text-muted">{fill(text.cancelledBy, { name: sale.cancelledByName ?? "—", when: formatWhen(sale.cancelledAt!, dates) })}</span>
            {sale.cancelReason && <span className="block text-text-muted">{fill(text.reasonWas, { reason: sale.cancelReason })}</span>}
          </span>
        </section>
      )}

      {shopSays && (
        <section role="note" className={`mb-4 flex gap-2.5 rounded-card p-4 text-body-sm ${shopSays.answer === "received" ? "bg-good-bg text-good" : "bg-danger-bg text-danger"}`}>
          {shopSays.answer === "received"
            ? <CircleCheck size={20} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0" />
            : <MessageSquareWarning size={20} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0" />}
          <span>
            <span className="block font-semibold">
              {fill(shopSays.answer === "received" ? shopText.shopReceived : shopText.shopProblem, { date: formatWhen(shopSays.answered_at, dates) })}
            </span>
            {shopSays.note && <span className="block text-charcoal">“{shopSays.note}”</span>}
          </span>
        </section>
      )}

      <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0">
          <section aria-labelledby="sale-items" className="rounded-card bg-surface p-4 shadow-card md:p-5">
            <h2 id="sale-items" className="text-heading">{text.itemsTitle}</h2>

            <div className="mt-2.5 overflow-x-auto max-md:hidden">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
                    <th className="px-3.5 py-2">{text.colProduct}</th>
                    <th className="px-2.5 py-2">{text.colBatch}</th>
                    <th className="px-2.5 py-2 text-right">{text.colQty}</th>
                    <th className="px-2.5 py-2">{text.colPrice}</th>
                    <th className="px-2.5 py-2 text-right">{text.colLine}</th>
                  </tr>
                </thead>
                <tbody>
                  {sale.lines.map((l) => (
                    <tr key={l.itemId} className="border-b border-divider text-body-sm last:border-b-0">
                      <td className="px-3.5 py-2">
                        <span className="flex items-center gap-3">
                          <Photo url={l.photoUrl} size="size-10" contain />
                          <span>
                            {l.productId ? (
                              <Link href={`/inventory/products/${l.productId}`} className="font-medium hover:text-green hover:underline">{sizeName(l)}</Link>
                            ) : (
                              <span className="font-medium">{sizeName(l)}</span>
                            )}
                            <span className="block text-caption text-text-muted">{l.variantCode}</span>
                            {notes(l)}
                          </span>
                        </span>
                      </td>
                      <td className="px-2.5 py-2">{batchText(l)}</td>
                      <td className="px-2.5 py-2 text-right whitespace-nowrap">{qtyText(l.qty, l.unit, messages.stock)}</td>
                      <td className="px-2.5 py-2">{priceText(l)}</td>
                      <td className="px-2.5 py-2 text-right font-semibold whitespace-nowrap">{rs(l.line)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="mt-2 md:hidden">
              {sale.lines.map((l) => (
                <li key={l.itemId} className="border-b border-divider py-2.5 last:border-b-0">
                  <span className="flex items-center gap-3">
                    <Photo url={l.photoUrl} size="size-10" contain />
                    <span className="text-body-sm font-semibold">{sizeName(l)}</span>
                  </span>
                  <span className="block text-caption text-text-muted">{text.colBatch}:{" "}{batchText(l)}</span>
                  {notes(l)}
                  <span className="mt-1 flex justify-between gap-3 text-body-sm">
                    <span>{priceText(l)}</span>
                    <span className="font-semibold">{rs(l.line)}</span>
                  </span>
                </li>
              ))}
            </ul>

            <dl className="mt-4 ml-auto grid max-w-sm gap-2 rounded-card bg-surface-muted p-4 text-body-sm">
              <div className="flex justify-between gap-3"><dt className="text-text-muted">{text.subtotal}</dt><dd>{rs(sale.subtotal)}</dd></div>
              {sale.discount > 0 && (
                <div className="flex justify-between gap-3">
                  <dt className="text-text-muted">{sale.discountPct !== null ? fill(text.discountPct, { pct: pctLabel(sale.discountPct) }) : text.discount}</dt>
                  <dd>− {rs(sale.discount)}</dd>
                </div>
              )}
              <div className={`flex justify-between gap-3 border-t border-divider pt-2 text-body font-semibold ${cancelled ? "text-text-muted line-through decoration-1" : ""}`}>
                <dt>{text.total}</dt>
                <dd>{rs(sale.total)}</dd>
              </div>
              {sale.vatCharged && <div className="flex justify-between gap-3"><dt className="text-text-muted">{text.vatInside}</dt><dd>{rs(sale.vat)}</dd></div>}
            </dl>
          </section>

          {shop ? (
            <section aria-labelledby="sale-money" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
              <h2 id="sale-money" className="text-heading">{shopText.moneyTitle}</h2>
              <dl className="mt-2 grid max-w-md gap-2 text-body-sm">
                {shop.fromAccount > 0 && <div className="flex justify-between gap-3"><dt className="text-text-muted">{messages.shopPaper.fromAccount}</dt><dd>{rs(shop.fromAccount)}</dd></div>}
                {shop.paidNow.map((p) => (
                  <div key={p.method} className="flex justify-between gap-3">
                    <dt className="text-text-muted">{messages.shopPaper.paidNow} · {messages.shopBill.methods[p.method]}</dt>
                    <dd className="font-semibold">{rs(p.amount)}</dd>
                  </div>
                ))}
                <div className="flex justify-between gap-3"><dt className="text-text-muted">{shopText.bakiThen}</dt><dd className="font-semibold">{rs(shop.bakiThen)}</dd></div>
                {shop.bakiThen > 0 && parseDay(shop.dueOn) && (
                  <div className="flex justify-between gap-3"><dt className="text-text-muted">{messages.shopPaper.payBy}</dt><dd>{formatDay(parseDay(shop.dueOn)!, dates)}</dd></div>
                )}
                {!cancelled && shop.stillOwed !== null && (
                  <div className="flex justify-between gap-3 border-t border-divider pt-2 text-body font-semibold">
                    <dt>{shopText.stillOwed}</dt>
                    <dd className={`text-right ${shop.lateDays > 0 ? "text-danger" : ""}`}>
                      {shop.stillOwed > 0 ? rs(shop.stillOwed) : shopText.paidInFull}
                      {shop.lateDays > 0 && <span className="block text-caption">{fill(shopText.lateDays, { days: shop.lateDays })}</span>}
                    </dd>
                  </div>
                )}
                {shop.agent && <div className="flex justify-between gap-3"><dt className="text-text-muted">{messages.agents.pickerLabel}</dt><dd className="text-right font-semibold"><Person name={shop.agent.name} /></dd></div>}
                {shop.deliveredBy && <div className="flex justify-between gap-3"><dt className="text-text-muted">{shopText.deliveredBy}</dt><dd className="text-right">{shop.deliveredBy}</dd></div>}
              </dl>
              {shop.allowedByName && <p className="mt-3 text-body-sm font-semibold text-warning">{fill(shopText.allowedBy, { name: shop.allowedByName })}</p>}
              {sale.note && <p className="mt-3 text-body-sm"><span className="text-text-muted">{text.note}: </span>{sale.note}</p>}
              <p className="mt-3 text-caption text-text-muted">{shopText.laterNote}</p>
              <p className="mt-1 text-caption text-text-muted">{fill(text.soldBy, { name: sale.sellerName ?? "—", when: formatWhen(sale.createdAt, dates) })}</p>
            </section>
          ) : (
          <section aria-labelledby="sale-payment" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
            <h2 id="sale-payment" className="text-heading">{text.paymentTitle}</h2>
            <dl className="mt-2 grid max-w-md gap-2 text-body-sm">
              {sale.payments.map((p) => (
                <div key={p.method} className="flex justify-between gap-3"><dt className="text-text-muted">{messages.pos.methods[p.method]}</dt><dd className="font-semibold">{rs(p.amount)}</dd></div>
              ))}
              {sale.cashReceived !== null && (
                <>
                  <div className="flex justify-between gap-3"><dt className="text-text-muted">{text.cashReceived}</dt><dd>{rs(sale.cashReceived)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-text-muted">{text.change}</dt><dd>{rs(sale.change)}</dd></div>
                </>
              )}
              <div className="flex justify-between gap-3 border-t border-divider pt-2">
                <dt className="text-text-muted">{text.customer}</dt>
                <dd className="text-right">{sale.customerName || sale.customerPhone ? [sale.customerName, sale.customerPhone].filter(Boolean).join(" · ") : text.walkIn}</dd>
              </div>
            </dl>
            {sale.note && <p className="mt-3 text-body-sm"><span className="text-text-muted">{text.note}: </span>{sale.note}</p>}
            <p className="mt-3 text-caption text-text-muted">{fill(text.soldBy, { name: sale.sellerName ?? "—", when: formatWhen(sale.createdAt, dates) })}</p>
          </section>
          )}

          {commission && shop?.agent && (
            <CommissionCard
              commission={commission} lines={sale.lines} total={sale.total} owed={shop.stillOwed}
              name={sale.soldBy === me.id ? null : shop.agent.name} oneSize={messages.stock.oneSize} text={messages.agentMoney}
            />
          )}

          {!cancelled && canCancel && <CancelSale id={sale.id} text={shop ? { ...text, cancelText: shopText.cancelText } : text} />}
        </div>

        {shop ? (
          <ShopPapers
            sale={{ ...sale, shop }}
            company={receipt.company}
            qrSvg={receipt.qrSvg}
            printFirst={query.print === "1"}
            lang={dates.lang}
            text={{ ...messages.shopPaper, methods: messages.shopBill.methods, oneSize: messages.stock.oneSize, agent: messages.agents }}
            pageText={shopText}
          />
        ) : (
        <PrintAgain
          data={receipt}
          printers={receiptPrinters(printers)}
          lang={dates.lang}
          text={text}
          receiptText={{ ...text.receipt, methods: messages.pos.methods, oneSize: messages.stock.oneSize }}
        />
        )}
      </div>
    </>
  );
}

/** What the shop's login said about this bill (T58), read as the person (RLS: whoever sees shops' money). */
async function loadShopAnswer(saleId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("shop_bill_answers").select("answer, note, answered_at").eq("sale_id", saleId)
    .maybeSingle<{ answer: "received" | "problem"; note: string | null; answered_at: string }>();
  if (error) throw new Error(`Couldn't read the shop's answer: ${error.message}`);
  return data;
}

/** A live shop bill's state: paid, owes, or late (past its "pay by" date). */
function ShopStatus({ owed, late, text }: { owed: number; late: boolean; text: Messages["shopSale"] }) {
  const [label, tone] = owed === 0 ? [text.statusPaid, "bg-good-bg text-good"]
    : late ? [text.statusLate, "bg-danger-bg text-danger"]
    : [fill(text.statusOwes, { amount: rs(owed) }), "bg-warning-bg text-warning"];
  return <span className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-caption whitespace-nowrap ${tone}`}>{label}</span>;
}

/** An agent's bill (T51, drawing "2 · A bill's page"): his commission, the part earned so far and each line's. Never on the papers. */
function CommissionCard({ commission, lines, total, owed, name, oneSize, text }: {
  commission: NonNullable<Awaited<ReturnType<typeof loadBillCommission>>>; lines: SaleLine[]; total: number; owed: number | null;
  name: string | null; oneSize: string; text: Messages["agentMoney"];
}) {
  const left = commission.commission - commission.earned;
  return (
    <section aria-labelledby="sale-commission" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="sale-commission" className="text-heading">{name ? fill(text.commissionOf, { name }) : text.commissionMine}</h2>
        <b className="text-heading">{commission.commission > 0 ? rs(commission.commission) : text.noCommission}</b>
      </div>
      {commission.commission > 0 && (
        <div className="mt-3">
          <SplitBar parts={[
            { label: text.earned, value: commission.earned, tone: "green", text: rs(commission.earned) },
            { label: text.toCome, value: left, tone: "grey", text: rs(left) },
          ]} />
          <p className="mt-2 text-body-sm text-text-muted">
            {owed !== null
              ? fill(text.earnedLine, { earned: rs(commission.earned), paid: rs(total - owed), total: rs(total) })
              : fill(text.earnedShort, { earned: rs(commission.earned) })}
          </p>
        </div>
      )}
      <ul className="mt-3 grid gap-1.5 text-body-sm">
        {lines.map((l) => {
          const c = commission.lines.get(l.itemId) ?? 0;
          return (
            <li key={l.itemId} className="flex justify-between gap-3 border-b border-divider pb-1.5 last:border-b-0">
              <span className="min-w-0">
                {l.productName} · {l.size ?? oneSize} × {l.qty}
                {c === 0 && l.mrp === null && <span className="text-text-muted"> · {text.noMrp}</span>}
              </span>
              <b className={`shrink-0 ${c === 0 ? "font-medium text-text-muted" : ""}`}>{c > 0 ? rs(c) : text.noCommission}</b>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-caption text-text-muted">{text.fixedNote}</p>
    </section>
  );
}
