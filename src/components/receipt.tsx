"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { pageStyle } from "@/app/(app)/inventory/barcodes/label-sheet";
import { formatWhen } from "@/lib/dates";
import type { Lang, Messages } from "@/lib/i18n";
import type { Printer } from "@/lib/label-rules";
import { amount, fiscalYearAt, lineText, pctLabel, type ReceiptData } from "@/lib/receipt-rules";

// The printed receipt (T23c). Copies the approved brand board's receipt
// (project/BrandBoard.dc.html in the mockups canvas; the client's own design
// docs/designs/WhatsApp Image 2026-12-04 at 21.02.30.jpeg, bottom right):
// logo, company name, address, Tel, Bill No, Date, lines "1 x 120   120",
// Subtotal, Discount, Total, "Thank you! Visit Again..." and a QR. Only the
// logo and font differ, and it is black only (roll printers print one
// colour). Added from the developer's answers: PAN, fiscal year, VAT inside,
// how it was paid, change, seller and customer.
// Sized in millimetres so it prints true on 58mm and 80mm rolls and on A4.

export type ReceiptText = Messages["sales"]["receipt"] & { methods: Messages["pos"]["methods"]; oneSize: string };

const SIZES: Record<Printer, { width: number; pad: number; font: number }> = {
  "58": { width: 58, pad: 5, font: 10.5 },
  "80": { width: 80, pad: 4, font: 12.5 },
  a4: { width: 110, pad: 6, font: 14 },
};

const ink: React.CSSProperties = { color: "#000", background: "#fff", fontFamily: "var(--font-poppins), Poppins, sans-serif" };
const rule: React.CSSProperties = { borderTop: "1.5px dashed #000", margin: "0.7em 0" };
const pair: React.CSSProperties = { display: "flex", justifyContent: "space-between", gap: "0.6em" };

export function Receipt({ data, printer, copy = false, lang, text }: {
  data: ReceiptData; printer: Printer; copy?: boolean; lang: Lang; text: ReceiptText;
}) {
  const size = SIZES[printer];
  const name = data.company.name ?? "PasalPal";
  return (
    <div
      className="receipt"
      style={{
        ...ink,
        width: `${size.width}mm`,
        padding: `${printer === "a4" ? 12 : 3}mm ${size.pad}mm 4mm`,
        boxSizing: "border-box",
        fontSize: `${size.font}px`,
        lineHeight: 1.35,
        margin: printer === "a4" ? "0 auto" : undefined,
      }}
    >
      {(copy || data.cancelled) && (
        <p style={{ textAlign: "center", fontWeight: 700, letterSpacing: "0.15em", border: "1.5px solid #000", padding: "0.15em 0", marginBottom: "0.6em" }}>
          {data.cancelled ? text.cancelledMark : text.copyMark}
        </p>
      )}
      <div style={{ textAlign: "center" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.35em" }}>
          {/* A plain img: it must be loaded before the print window opens. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/mark.webp" alt="" style={{ height: "2.3em", width: "auto", filter: "grayscale(1) contrast(1.4)" }} />
          <span aria-hidden="true" style={{ fontSize: "1.9em", fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1 }}>pasalpal</span>
        </div>
        <p style={{ fontSize: "1.12em", fontWeight: 700, marginTop: "0.45em" }}>{name}</p>
        {data.company.address && <p>{data.company.address}</p>}
        {data.company.phone && <p>{text.tel}: {data.company.phone}</p>}
        {data.company.pan && <p>{text.pan}: {data.company.pan}</p>}
      </div>

      <div style={rule} />
      <p>{text.billNo}: {data.code}</p>
      {/* A printed bill is always BS, whoever prints it (T21). */}
      <p>{text.date}: {formatWhen(data.createdAt, { lang, cal: "bs" })}</p>
      <p>{text.fiscalYear}: {fiscalYearAt(data.createdAt)} · {data.place}</p>
      <div style={rule} />

      <div style={{ display: "grid", gridTemplateColumns: "1fr auto auto", columnGap: "0.6em", rowGap: "0.25em" }}>
        {data.lines.map((l, i) => {
          const { qtyPrice, setNote } = lineText(l.qty, l.parts);
          return (
            <div key={i} style={{ display: "contents" }}>
              <span style={{ overflowWrap: "anywhere" }}>
                {l.name}
                {setNote && <span style={{ display: "block", fontSize: "0.85em" }}>({setNote})</span>}
              </span>
              <span style={{ whiteSpace: "nowrap" }}>{qtyPrice}</span>
              <span style={{ whiteSpace: "nowrap", textAlign: "right" }}>{amount(l.line)}</span>
            </div>
          );
        })}
      </div>

      <div style={rule} />
      <div style={pair}><span>{text.subtotal}</span><span>{amount(data.subtotal)}</span></div>
      <div style={pair}>
        <span>{data.discountPct !== null ? `${text.discount} (${pctLabel(data.discountPct)})` : text.discount}</span>
        <span>{amount(data.discount)}</span>
      </div>
      <div style={{ ...pair, fontSize: "1.2em", fontWeight: 700, marginTop: "0.4em" }}>
        <span>{text.total}</span>
        <span>{text.rs} {amount(data.total)}</span>
      </div>
      {data.vatCharged && <div style={pair}><span>{text.vatInside}</span><span>{amount(data.vat)}</span></div>}

      <div style={rule} />
      {data.payments.map((p) => (
        <div key={p.method} style={pair}><span>{data.payments.length > 1 ? text.methods[p.method] : `${text.paidBy}: ${text.methods[p.method]}`}</span><span>{amount(p.amount)}</span></div>
      ))}
      {data.cashReceived !== null && <div style={pair}><span>{text.cashReceived}</span><span>{amount(data.cashReceived)}</span></div>}
      {data.cashReceived !== null && <div style={{ ...pair, fontWeight: 700 }}><span>{text.change}</span><span>{amount(data.change)}</span></div>}
      {data.seller && <p style={{ marginTop: "0.4em" }}>{text.soldBy}: {data.seller}</p>}
      {(data.customerName || data.customerPhone) && (
        <p>{text.customer}: {[data.customerName, data.customerPhone].filter(Boolean).join(" · ")}</p>
      )}

      <p style={{ textAlign: "center", fontSize: "1.08em", fontWeight: 600, marginTop: "0.8em" }}>
        {text.thanks}
        <br />
        {text.visitAgain}
      </p>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: "0.6em" }}>
        <span
          role="img"
          aria-label={`${text.qrLabel} ${data.code}`}
          style={{ display: "block", width: printer === "58" ? "20mm" : "24mm", height: printer === "58" ? "20mm" : "24mm" }}
          // The QR is an SVG made on the server by the qrcode package from the bill number alone.
          dangerouslySetInnerHTML={{ __html: data.qrSvg }}
        />
        <span style={{ fontSize: "0.85em", marginTop: "0.2em" }}>{data.code}</span>
      </div>
    </div>
  );
}

const noChange = () => () => {};

/**
 * While printing, only the receipt is on the page: it is put in <body> as
 * #receipt-print (globals.css hides everything else in print). `printNow`
 * changes each time the receipt should print at once: the print window opens
 * as soon as its pictures are loaded (the counter after Sell; Print again).
 */
export function ReceiptPrint({ data, printer, copy = false, printNow, lang, text }: {
  data: ReceiptData; printer: Printer; copy?: boolean; printNow: number; lang: Lang; text: ReceiptText;
}) {
  const box = useRef<HTMLDivElement>(null);
  // Only in the browser: the portal needs <body>.
  const inBrowser = useSyncExternalStore(noChange, () => true, () => false);
  useEffect(() => {
    if (printNow === 0) return;
    let gone = false;
    const images = [...(box.current?.querySelectorAll("img") ?? [])];
    void Promise.all(images.map((img) => (img.complete ? null : img.decode().catch(() => null)))).then(() => {
      if (!gone) window.print();
    });
    return () => {
      gone = true;
    };
  }, [printNow]);

  if (!inBrowser) return null;
  return createPortal(
    <div id="receipt-print" ref={box}>
      <style>{pageStyle(printer)}</style>
      <Receipt data={data} printer={printer} copy={copy} lang={lang} text={text} />
    </div>,
    document.body,
  );
}
