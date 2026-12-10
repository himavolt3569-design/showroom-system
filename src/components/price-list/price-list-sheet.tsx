"use client";

import type { CSSProperties } from "react";
import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { formatRs } from "@/lib/format";
import { fill, type Messages } from "@/lib/i18n";
import { dealTexts, discountOf, type PriceRow } from "@/lib/price-list-rules";

// The price list on A4 paper (T19), for "Download PDF": the browser's print
// window, "Save as PDF". Copies the receipt's company header (logo, name,
// address, Tel) and prints black on white, sized in millimetres. It sits in
// <body> as #price-list-print; globals.css hides everything else in print.
// Column heads repeat on each page and a row never splits across pages.

export type PriceListWords = Messages["priceList"];
export type PriceCompany = { name: string | null; address: string | null; phone: string | null };
export type PriceGroup = { categoryId: string; categoryName: string; rows: PriceRow[] };

const ink: CSSProperties = { color: "#000", background: "#fff", fontFamily: "var(--font-poppins), Poppins, sans-serif" };
const cell: CSSProperties = { padding: "1.2mm 1.6mm", borderBottom: "0.2mm solid #999", verticalAlign: "middle", textAlign: "left" };
const money: CSSProperties = { ...cell, textAlign: "right", whiteSpace: "nowrap" };
const PICTURE = "12mm";

const rs = (paisa: number) => formatRs(paisa / 100);

/** "Rs 20 (6.7%)", or "" when there is no discount. */
export function discountText(row: Pick<PriceRow, "mrp" | "price">): string {
  const d = discountOf(row.mrp, row.price);
  return d ? `${rs(d.paisa)} (${d.pct}%)` : "";
}

function SheetPicture({ url }: { url: string | null }) {
  const box: CSSProperties = { display: "block", width: PICTURE, height: PICTURE };
  if (!url) return <span style={{ ...box, border: "0.2mm solid #ccc", borderRadius: "1mm" }} />;
  // A plain img, lazy so the hidden sheet costs no data until someone prints:
  // printPriceList (and Ctrl+P's beforeprint) switch it to eager and wait for it.
  // eslint-disable-next-line @next/next/no-img-element
  return <img loading="lazy" src={url} alt="" style={{ ...box, objectFit: "contain" }} />;
}

/** The sheet itself. */
export function PriceSheet({ groups, company, date, filterLine, words }: {
  groups: readonly PriceGroup[]; company: PriceCompany; date: string; filterLine: string | null; words: PriceListWords;
}) {
  const columns = [words.colImage, words.colProduct, words.colCode, words.colMrp, words.colPrice, words.colDiscount, words.colDeals];
  return (
    <div style={{ ...ink, fontSize: "9.5pt", lineHeight: 1.3 }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.35em" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/mark.webp" alt="" style={{ height: "2.3em", width: "auto", filter: "grayscale(1) contrast(1.4)" }} />
          <span aria-hidden="true" style={{ fontSize: "1.9em", fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1 }}>pasalpal</span>
        </div>
        <p style={{ fontSize: "1.3em", fontWeight: 700, marginTop: "0.4em" }}>{company.name ?? "PasalPal"}</p>
        {company.address && <p>{company.address}</p>}
        {company.phone && <p>{words.tel}: {company.phone}</p>}
        <p style={{ fontSize: "1.5em", fontWeight: 700, marginTop: "0.5em" }}>{words.title}</p>
        <p>{date}</p>
        {filterLine && <p>{filterLine}</p>}
      </div>

      <table style={{ width: "100%", borderCollapse: "collapse", marginTop: "4mm" }}>
        <thead style={{ display: "table-header-group" }}>
          <tr>
            {columns.map((c, i) => (
              <th key={c} style={{ ...(i >= 3 && i <= 5 ? money : cell), borderBottom: "0.4mm solid #000", fontWeight: 700 }}>{c}</th>
            ))}
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.categoryId}>
            <tr style={{ breakInside: "avoid", breakAfter: "avoid" }}>
              <th colSpan={columns.length} scope="colgroup" style={{ ...cell, fontSize: "1.15em", fontWeight: 700, paddingTop: "3mm", borderBottom: "0.3mm solid #000" }}>
                {g.categoryName}
              </th>
            </tr>
            {g.rows.map((r) => {
              const deals = dealTexts(r.qtyPrices, { for: words.dealFor });
              return (
                <tr key={r.variantId} style={{ breakInside: "avoid" }}>
                  <td style={{ ...cell, width: PICTURE }}><SheetPicture url={r.photoUrl} /></td>
                  <td style={{ ...cell, overflowWrap: "anywhere" }}>
                    <span style={{ fontWeight: 600 }}>{r.productName}</span> · {r.size ?? words.oneSize}
                  </td>
                  <td style={{ ...cell, whiteSpace: "nowrap" }}>{r.variantCode}</td>
                  <td style={money}>{rs(r.mrp)}</td>
                  <td style={{ ...money, fontWeight: 700 }}>{rs(r.price)}</td>
                  <td style={money}>{discountText(r)}</td>
                  <td style={cell}>
                    {deals.map((d) => <span key={d} style={{ display: "block", whiteSpace: "nowrap" }}>{d}</span>)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}

const noChange = () => () => {};

/**
 * The sheet in <body> as #price-list-print, with A4 and 12 mm margins. It
 * stays on the page (hidden on screen) so Ctrl+P prints it too. Its product
 * pictures wait until someone prints (a phone visitor who never prints
 * downloads none of them); a cold Ctrl+P may print without them.
 */
export function PriceListSheet({ groups, company, date, filterLine, words }: {
  groups: readonly PriceGroup[]; company: PriceCompany; date: string; filterLine: string | null; words: PriceListWords;
}) {
  // Only in the browser: the portal needs <body>.
  const inBrowser = useSyncExternalStore(noChange, () => true, () => false);
  useEffect(() => {
    const load = () => void loadSheetPictures();
    window.addEventListener("beforeprint", load);
    return () => window.removeEventListener("beforeprint", load);
  }, []);
  if (!inBrowser) return null;
  return createPortal(
    <div id="price-list-print">
      <style>{"@page { size: A4; margin: 12mm; }"}</style>
      <PriceSheet groups={groups} company={company} date={date} filterLine={filterLine} words={words} />
    </div>,
    document.body,
  );
}

/** "Category: Tea · Search: “green”" for the top of the sheet, or null with no filters. */
export function filterLineOf(parts: { category: string | null; brand: string | null; q: string }, words: PriceListWords): string | null {
  const bits = [
    parts.category && fill(words.filterCategory, { name: parts.category }),
    parts.brand && fill(words.filterBrand, { name: parts.brand }),
    parts.q && fill(words.filterSearch, { q: parts.q }),
  ].filter(Boolean);
  return bits.length ? bits.join(" · ") : null;
}

/** Starts the sheet's lazy pictures loading, and resolves once each has loaded (or failed). */
function loadSheetPictures(): Promise<unknown> {
  const images = [...document.querySelectorAll<HTMLImageElement>("#price-list-print img")];
  for (const img of images) img.loading = "eager";
  return Promise.all(images.map((img) => (img.complete ? null : img.decode().catch(() => null))));
}

/** Opens the print window once the sheet's pictures are loaded. */
export async function printPriceList(): Promise<void> {
  await loadSheetPictures();
  window.print();
}
