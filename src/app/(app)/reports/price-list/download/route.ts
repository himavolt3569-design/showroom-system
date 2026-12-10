import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { loadPriceList } from "@/lib/price-list";
import { priceListDownload } from "@/lib/price-list-xlsx";
import { loadCompany } from "@/lib/sales";

// GET /reports/price-list/download?category&brand&q → the price list as
// price-list-<BS date>.xlsx (T19), with the same filters as the page.
// The proxy sends someone logged out to the login page first; this checks the
// login again (getCurrentUser) and refuses without "See and download the
// price list" (403).

export async function GET(request: NextRequest) {
  await getCurrentUser();
  const lang = await getLang();
  if (!(await can("pricelist.view"))) {
    return new Response(messagesFor(lang).priceList.noPermission, {
      status: 403,
      headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const [rows, company] = await Promise.all([loadPriceList(), loadCompany()]);
  return priceListDownload({
    rows,
    company: { name: company.name, address: company.address, phone: company.phone },
    words: messagesFor(lang).priceList,
    lang,
    params: request.nextUrl.searchParams,
  });
}
