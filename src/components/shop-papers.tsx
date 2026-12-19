"use client";

import { Printer as PrinterIcon } from "lucide-react";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { primaryButton, secondaryButton } from "@/app/(app)/settings/staff/staff-ui";
import { formatDay } from "@/lib/dates";
import { parseDay } from "@/lib/expiry";
import { fill, type Lang, type Messages } from "@/lib/i18n";
import { nepalDate } from "@/lib/nepali-date";
import { amount } from "@/lib/receipt-rules";
import type { Company, SaleDetail } from "@/lib/sales";

// A shop bill's two papers (T36), as drawn (PaperBill.dc.html and
// PaperSlip.dc.html in the selling-to-shops drawings): A4, black only, BS
// dates. The Bill has MRP, the shop's price and the money; the Delivery Slip
// has pieces only, never a price. Long bills flow over several pages: the
// column names repeat (a real <thead>), and no row or signature box is cut.
// An agent's bill (T47) says "Agent: <name> · <phone>" where "Goods taken by"
// was, on both papers, and the Bill's company box is "For the company (agent)".

export type ShopPaperText = Messages["shopPaper"] & {
  methods: Messages["shopBill"]["methods"]; oneSize: string; agent: Pick<Messages["agents"], "agentOf" | "paperSign">;
};
type Kind = "bill" | "slip";
type Sale = SaleDetail & { shop: NonNullable<SaleDetail["shop"]> };

const ink = "#111111";
const soft = "#444444";
const cell: React.CSSProperties = { padding: "2.4mm 2mm", borderBottom: "1px solid #999999", fontSize: "3.7mm", lineHeight: 1.4, textAlign: "left", verticalAlign: "top" };
const head: React.CSSProperties = { ...cell, borderTop: `1px solid ${ink}`, borderBottom: `1px solid ${ink}`, fontWeight: 600 };
const right: React.CSSProperties = { textAlign: "right", whiteSpace: "nowrap" };
const keep: React.CSSProperties = { breakInside: "avoid" };
const pair: React.CSSProperties = { display: "flex", justifyContent: "space-between", gap: "3mm" };

/** "2,160.00": papers always show paisa, so the columns line up. */
const money = (paisa: number) => {
  const text = amount(paisa);
  return text.includes(".") ? text : `${text}.00`;
};
const bsDay = (iso: string, lang: Lang) => formatDay(nepalDate(new Date(iso)), { lang, cal: "bs" });

export function ShopPaper({ kind, sale, company, qrSvg, copy, lang, text }: {
  kind: Kind; sale: Sale; company: Company; qrSvg: string; copy: boolean; lang: Lang; text: ShopPaperText;
}) {
  const shop = sale.shop;
  const bill = kind === "bill";
  const pieces = sale.lines.reduce((sum, l) => sum + l.qty, 0);
  const due = parseDay(shop.dueOn);
  const mark = sale.cancelledAt ? text.cancelledMark : copy ? text.copyMark : null;
  const sign = bill ? [shop.agent ? text.agent.paperSign : text.forCompany, text.forShop] : [text.givenBy, text.receivedBy];
  const agentLine = shop.agent && fill(text.agent.agentOf, { name: [shop.agent.name, shop.agent.phone].filter(Boolean).join(" · ") });
  const takenLine = agentLine || (shop.deliveredBy && fill(text.deliveredBy, { name: shop.deliveredBy }));
  const total = { ...cell, fontWeight: 700, borderBottom: `1px solid ${ink}` };

  return (
    <article
      data-paper={kind}
      style={{ color: ink, background: "#fff", fontFamily: "var(--font-poppins), Poppins, sans-serif", fontSize: "3.7mm", lineHeight: 1.55, display: "flex", flexDirection: "column", gap: "6mm" }}
    >
      <header style={{ ...pair, gap: "6mm" }}>
        <div>
          <div style={{ fontSize: "5.8mm", lineHeight: 1.35, fontWeight: 700 }}>{company.name ?? "PasalPal"}</div>
          {company.address && <div>{company.address}</div>}
          {(company.phone || company.pan) && (
            <div>{[company.phone && `${text.phone}: ${company.phone}`, company.pan && `${text.pan}: ${company.pan}`].filter(Boolean).join(" · ")}</div>
          )}
        </div>
        <div style={{ textAlign: "right" }}>
          {mark && (
            <div style={{ display: "inline-block", border: `1.5px solid ${ink}`, padding: "0.5mm 3mm", fontWeight: 700, letterSpacing: "0.15em", marginBottom: "1.5mm" }}>{mark}</div>
          )}
          <h1 style={{ margin: 0, fontSize: "6.9mm", lineHeight: 1.25, fontWeight: 700 }}>{bill ? text.bill : text.slip}</h1>
          <div><b style={{ fontWeight: 600 }}>{fill(bill ? text.billNo : text.forBill, { code: sale.code })}</b></div>
          <div>{bsDay(sale.createdAt, lang)}</div>
        </div>
      </header>

      <div style={{ ...pair, gap: "6mm", border: `1px solid ${ink}`, borderRadius: "2mm", padding: "3mm 3.7mm" }}>
        <div>
          <b style={{ fontWeight: 600 }}>{fill(text.to, { name: sale.customerName ?? "—" })}</b>
          <div>{[shop.owner, sale.customerPhone].filter(Boolean).join(" · ")}</div>
        </div>
        <div style={{ textAlign: "right" }}>
          {shop.address && <div>{shop.address}</div>}
          {shop.pan && <div>{text.pan}: {shop.pan}</div>}
        </div>
      </div>

      {/* thead repeats on each printed page. No tfoot: the browser would repeat the totals too. */}
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th scope="col" style={{ ...head, width: bill ? "7%" : "10%" }}>{text.colNo}</th>
            <th scope="col" style={head}>{text.colItem}</th>
            {bill && <th scope="col" style={{ ...head, ...right, width: "12%" }}>{text.colMrp}</th>}
            {bill && <th scope="col" style={{ ...head, ...right, width: "16%" }}>{text.colPrice}</th>}
            <th scope="col" style={{ ...head, ...right, width: bill ? "11%" : "25%" }}>{text.colPieces}</th>
            {bill && <th scope="col" style={{ ...head, ...right, width: "16%" }}>{text.colTotal}</th>}
          </tr>
        </thead>
        <tbody>
          {sale.lines.map((l, i) => (
            <tr key={l.itemId} style={keep}>
              <td style={cell}>{i + 1}</td>
              <td style={cell}>{`${l.productName} · ${l.size ?? text.oneSize}`}</td>
              {bill && <td style={{ ...cell, ...right }}>{l.mrp === null ? "—" : money(l.mrp)}</td>}
              {bill && <td style={{ ...cell, ...right }}>{money(l.price)}</td>}
              <td style={{ ...cell, ...right }}>{l.qty}</td>
              {bill && <td style={{ ...cell, ...right }}>{money(l.line)}</td>}
            </tr>
          ))}
          <tr style={keep}>
            <td style={total} />
            <td style={total}>{bill ? text.total : text.totalPieces}</td>
            {bill && <td style={total} />}
            {bill && <td style={total} />}
            <td style={{ ...total, ...right }}>{pieces}</td>
            {bill && <td style={{ ...total, ...right }}>{money(sale.total)}</td>}
          </tr>
        </tbody>
      </table>

      {bill ? (
        <div style={{ ...pair, gap: "8mm", ...keep }}>
          <div>
            {shop.paidNow.length > 0 && <div>{fill(text.paidBy, { ways: shop.paidNow.map((p) => text.methods[p.method]).join(", ") })}</div>}
            {takenLine && <div>{takenLine}</div>}
          </div>
          <div style={{ width: "77mm", display: "flex", flexDirection: "column", gap: "1.5mm" }}>
            {shop.fromAccount > 0 && <div style={pair}><span>{text.fromAccount}</span><span style={right}>{money(shop.fromAccount)}</span></div>}
            <div style={pair}><span>{text.paidNow}</span><span style={right}>{money(shop.paidNow.reduce((t, p) => t + p.amount, 0))}</span></div>
            <div style={{ ...pair, fontSize: "4.2mm", fontWeight: 700 }}><span>{text.baki}</span><span style={right}>{money(shop.bakiThen)}</span></div>
            {shop.bakiThen > 0 && due && <div style={pair}><span>{text.payBy}</span><span style={right}>{formatDay(due, { lang, cal: "bs" })}</span></div>}
          </div>
        </div>
      ) : (
        <div style={keep}>
          {takenLine && <div>{takenLine}</div>}
          <div>{text.countFirst}</div>
        </div>
      )}

      {/* The signatures and the footer stay together, never cut across two pages. */}
      <div data-sign style={{ ...keep, marginTop: "14mm", display: "flex", flexDirection: "column", gap: "6mm" }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          {sign.map((who) => (
            <div key={who} style={{ width: "64mm", borderTop: `1px solid ${ink}`, paddingTop: "2mm", textAlign: "center", lineHeight: 1.4 }}>
              {who}
              <br />
              <span style={{ fontSize: "3.2mm", color: soft }}>{text.signHint}</span>
            </div>
          ))}
        </div>
        <footer style={{ ...pair, alignItems: "flex-end", fontSize: "3.2mm", lineHeight: 1.3, color: soft }}>
          <span>{fill(text.madeBy, { name: sale.sellerName ?? "—" })}</span>
          <span style={{ display: "flex", flexDirection: "column", alignItems: "center", color: ink }}>
            <span
              role="img"
              aria-label={`${text.qrLabel} ${sale.code}`}
              style={{ display: "block", width: "18mm", height: "18mm" }}
              // Made on the server by the qrcode package from the bill number alone.
              dangerouslySetInnerHTML={{ __html: qrSvg }}
            />
            {sale.code}
          </span>
        </footer>
      </div>
    </article>
  );
}

const noChange = () => () => {};
type Job = { papers: Kind[]; copy: boolean; round: number };

/**
 * The papers on one bill's page: Print bill and Print delivery slip (one
 * each, marked COPY), and a preview of both. `printFirst` (after Save, the
 * address has ?print=1) prints 2 Bills and 2 Slips at once, not marked COPY,
 * and takes `print` out of the address so a reload doesn't print again.
 * While printing, the papers are put in <body> as #shop-print (globals.css).
 */
export function ShopPapers({ sale, company, qrSvg, printFirst, lang, text, pageText, narrow = false }: {
  sale: Sale; company: Company; qrSvg: string; printFirst: boolean; lang: Lang; text: ShopPaperText; pageText: Messages["shopSale"];
  /** In a narrow column (the shop's app, T58): the two papers one under the other at every width. */
  narrow?: boolean;
}) {
  const id = useId();
  const inBrowser = useSyncExternalStore(noChange, () => true, () => false);
  // Ctrl+P prints the Bill once, as a copy.
  const [job, setJob] = useState<Job>(() =>
    printFirst ? { papers: ["bill", "bill", "slip", "slip"], copy: false, round: 1 } : { papers: ["bill"], copy: true, round: 0 },
  );

  useEffect(() => {
    if (!printFirst) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("print");
    window.history.replaceState(null, "", url.pathname + url.search);
  }, [printFirst]);

  useEffect(() => {
    if (job.round === 0) return;
    let gone = false;
    // The font must be in before the print window draws the papers.
    void document.fonts.ready.then(() => {
      if (!gone) window.print();
    });
    return () => {
      gone = true;
    };
  }, [job]);

  const print = (kind: Kind) => setJob((j) => ({ papers: [kind], copy: true, round: j.round + 1 }));
  const props = { sale, company, qrSvg, lang, text };

  return (
    <section aria-labelledby={`${id}-title`} className="min-w-0 rounded-card bg-surface p-4 shadow-card md:p-5">
      <h2 id={`${id}-title`} className="text-heading">{pageText.papersTitle}</h2>
      <div className="mt-3 flex flex-wrap gap-2.5">
        <button type="button" onClick={() => print("bill")} className={primaryButton}>
          <PrinterIcon size={18} strokeWidth={1.9} aria-hidden="true" />
          {pageText.printBill}
        </button>
        <button type="button" onClick={() => print("slip")} className={secondaryButton}>
          <PrinterIcon size={18} strokeWidth={1.9} aria-hidden="true" />
          {pageText.printSlip}
        </button>
      </div>
      <p className="mt-2 text-caption text-text-muted">{pageText.copyNote}</p>

      {/* A4 shown small; side by side when the card is wide (below the 2xl two-column page). */}
      <div className={`mt-4 grid justify-items-center gap-3 rounded-card bg-surface-muted p-3 ${narrow ? "" : "xl:grid-cols-2 2xl:grid-cols-1"}`}>
        {(["bill", "slip"] as const).map((kind) => (
          <div key={kind} aria-label={kind === "bill" ? text.bill : text.slip} role="group" className={`w-fit overflow-hidden bg-white shadow-card [zoom:0.42] max-[400px]:[zoom:0.36] ${narrow ? "md:[zoom:0.55]" : "xl:[zoom:0.55] 2xl:[zoom:0.42]"}`}>
            <div style={{ width: "186mm", padding: "12mm" }}>
              <ShopPaper kind={kind} copy {...props} />
            </div>
          </div>
        ))}
      </div>

      {inBrowser &&
        createPortal(
          <div id="shop-print">
            <style>{"@page { size: A4; margin: 12mm; }"}</style>
            {job.papers.map((kind, i) => (
              <div key={`${job.round}-${i}`} style={i > 0 ? { breakBefore: "page" } : undefined}>
                <ShopPaper kind={kind} copy={job.copy} {...props} />
              </div>
            ))}
          </div>,
          document.body,
        )}
    </section>
  );
}
