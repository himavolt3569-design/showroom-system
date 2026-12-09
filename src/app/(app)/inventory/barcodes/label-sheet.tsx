import type { CSSProperties } from "react";
import { code128Bars } from "@/lib/code128";
import { parseDay } from "@/lib/expiry";
import { formatRs } from "@/lib/format";
import type { Lang, Messages } from "@/lib/i18n";
import { A4_SHEET, ROLLS, labelPrices, pagesOf, type Printer } from "@/lib/label-rules";
import type { LabelItem } from "@/lib/labels";
import { adToBs, formatBs } from "@/lib/nepali-date";

// The labels themselves (T16), sized in millimetres so they print true: an A4
// sheet of 65 stickers (5 × 13, 38.1 × 21.2 mm), or one label a row on a 58mm
// or 80mm roll. Black on white only. The same drawing is the on-screen preview
// (scaled) and the printout.

type Text = Messages["barcodes"];

/** Code 128 as SVG, with the 10-module quiet zone each side that scanners need. */
export function BarcodeSvg({ code, heightMm }: { code: string; heightMm: number }) {
  const { bars, modules } = code128Bars(code);
  return (
    <svg
      viewBox={`0 0 ${modules + 20} 10`}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      role="img"
      aria-label={code}
      style={{ display: "block", width: "100%", height: `${heightMm}mm` }}
    >
      {bars.map((b) => <rect key={b.x} x={b.x + 10} y={0} width={b.w} height={10} fill="#000" />)}
    </svg>
  );
}

const sizeText = (item: LabelItem, text: Text) => item.size ?? text.oneSize;

function expiryText(item: LabelItem, lang: Lang, text: Text): string | null {
  const day = item.expiresOn ? parseDay(item.expiresOn) : null;
  return day ? text.exp.replace("{date}", formatBs(adToBs(day), lang)) : null;
}

const rs = (paisa: number) => formatRs(paisa / 100);

/** One label's content. `big` for rolls (more room), small for A4 stickers. */
function LabelBody({ item, big, lang, text }: { item: LabelItem; big: boolean; lang: Lang; text: Text }) {
  const { price, mrp } = labelPrices(item.price, item.mrp);
  const expiry = expiryText(item, lang, text);
  const line = (pt: number, extra: CSSProperties = {}): CSSProperties => ({
    fontSize: `${pt}pt`, lineHeight: 1.15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", ...extra,
  });
  return (
    <>
      <div style={line(big ? 10 : 6.5, { fontWeight: 700, ...(big ? { whiteSpace: "normal" } : {}) })}>{item.productName}</div>
      <div style={{ ...line(big ? 9 : 6), display: "flex", gap: "1.2mm", alignItems: "baseline" }}>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{sizeText(item, text)}</span>
        {price !== null && <span style={{ fontWeight: 700 }}>{rs(price)}</span>}
        {mrp !== null && (
          <span style={{ textDecoration: "line-through" }}>
            <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{text.mrp} </span>
            {rs(mrp)}
          </span>
        )}
      </div>
      <div style={{ margin: big ? "1.2mm 0 0.6mm" : "0.5mm 0 0.2mm" }}>
        <BarcodeSvg code={item.code} heightMm={big ? 12 : 7.6} />
      </div>
      <div style={{ ...line(big ? 8.5 : 6), display: "flex", justifyContent: expiry ? "space-between" : "center", gap: "1mm" }}>
        <span style={{ letterSpacing: "0.04em" }}>{item.code}</span>
        {expiry && <span>{expiry}</span>}
      </div>
    </>
  );
}

const ink: CSSProperties = { color: "#000", background: "#fff", fontFamily: "var(--font-poppins), sans-serif" };

/** Every A4 sheet: 65 stickers each, the last sheet partly used. */
export function A4Sheets({ labels, lang, text, firstOnly = false }: { labels: readonly LabelItem[]; lang: Lang; text: Text; firstOnly?: boolean }) {
  const s = A4_SHEET;
  const pages = pagesOf(labels, s.cols * s.rows);
  return (
    <>
      {(firstOnly ? pages.slice(0, 1) : pages).map((page, p) => (
        <div
          key={p}
          className="label-page"
          style={{ ...ink, position: "relative", width: "210mm", height: "297mm", overflow: "hidden", breakAfter: p < pages.length - 1 ? "page" : "auto" }}
        >
          {page.map((item, i) => {
            const col = i % s.cols;
            const row = Math.floor(i / s.cols);
            return (
              <div
                key={i}
                style={{
                  position: "absolute", boxSizing: "border-box", overflow: "hidden",
                  left: `${s.left + col * (s.labelW + s.gapX)}mm`, top: `${s.top + row * s.labelH}mm`,
                  width: `${s.labelW}mm`, height: `${s.labelH}mm`, padding: "1.1mm 1.6mm",
                }}
              >
                <LabelBody item={item} big={false} lang={lang} text={text} />
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}

/** Labels one under another on a roll, each as tall as its content. */
export function RollLabels({ labels, width, lang, text }: { labels: readonly LabelItem[]; width: keyof typeof ROLLS; lang: Lang; text: Text }) {
  const roll = ROLLS[width];
  return (
    <div style={{ ...ink, width: `${roll.width}mm`, padding: `0 ${(roll.width - roll.printable) / 2}mm` }}>
      {labels.map((item, i) => (
        <div key={i} style={{ breakInside: "avoid", padding: "2.5mm 0", borderBottom: "0.3mm dashed #000" }}>
          <LabelBody item={item} big lang={lang} text={text} />
        </div>
      ))}
    </div>
  );
}

/**
 * The page settings for the printout: A4 with no margins. A roll has no fixed
 * length, so it keeps the printer's own paper and only drops the margins.
 */
export function pageStyle(printer: Printer): string {
  return printer === "a4" ? "@page { size: A4 portrait; margin: 0; }" : "@page { margin: 0; }";
}
