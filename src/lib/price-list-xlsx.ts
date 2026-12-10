import "server-only";
import writeExcelFile from "write-excel-file/node";
import type { Messages } from "./i18n";
import type { PublicPriceList } from "./price-list";
import {
  excelRows, filterPriceRows, priceListFileName, priceListToday, readPriceFilters, type PriceRow,
} from "./price-list-rules";

// The price list as an Excel file (T19), for both downloads: the logged-in
// one (/reports/price-list/download) and the public link's
// (/p/price-list/<token>/download). Rupees are numbers with 2 decimals, so a
// shop can sort and add them up. Never cost, stock, supplier or commission:
// PriceRow has none.

type Head = Parameters<typeof excelRows>[1];

/** The .xlsx file's bytes. */
export async function priceListXlsx(rows: readonly PriceRow[], head: Head): Promise<Buffer> {
  return writeExcelFile(excelRows(rows, head), {
    sheet: head.title.slice(0, 31),
    columns: [{ width: 18 }, { width: 30 }, { width: 12 }, { width: 14 }, { width: 12 }, { width: 12 }, { width: 13 }, { width: 12 }, { width: 28 }],
  }).toBuffer();
}

/**
 * The download answer: the rows the address's filters pick, in the chosen
 * language, named price-list-<BS date>.xlsx. Never kept by a browser or a
 * CDN, so a switched-off link can't be downloaded from a stored copy.
 */
export async function priceListDownload({ rows, company, words, lang, params }: {
  rows: readonly PriceRow[];
  company: PublicPriceList["company"];
  words: Messages["priceList"];
  lang: "en" | "ne";
  params: URLSearchParams;
}): Promise<Response> {
  const today = priceListToday(new Date(), lang);
  const shown = filterPriceRows(rows, readPriceFilters(Object.fromEntries(params)));
  const file = await priceListXlsx(shown, {
    company: company.name ?? "PasalPal",
    title: words.title,
    date: today.text,
    columns: [
      words.xlsCategory, words.colProduct, words.xlsSize, words.colCode, words.xlsMrp,
      words.xlsPrice, words.xlsDiscount, words.xlsDiscountPct, words.colDeals,
    ],
    dealWord: words.dealFor,
    oneSize: words.oneSize,
  });
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${priceListFileName(today.bs, "xlsx")}"`,
      "Cache-Control": "no-store",
    },
  });
}
