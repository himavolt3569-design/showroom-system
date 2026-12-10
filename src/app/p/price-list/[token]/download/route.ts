import type { NextRequest } from "next/server";
import { langOf, messagesFor } from "@/lib/i18n";
import { loadPublicPriceList } from "@/lib/price-list";
import { priceListDownload } from "@/lib/price-list-xlsx";

// GET /p/price-list/<token>/download?category&brand&q&lang → the public
// link's price list as price-list-<BS date>.xlsx (T19). No login. While the
// link is switched off, replaced or wrong: 404 with the same words as the
// page, and nothing kept by a browser or CDN.

export async function GET(request: NextRequest, ctx: RouteContext<"/p/price-list/[token]/download">) {
  const { token } = await ctx.params;
  const params = request.nextUrl.searchParams;
  const lang = langOf(params.get("lang"));
  const words = messagesFor(lang).priceList;

  const list = await loadPublicPriceList(token);
  if (!list) {
    return new Response(words.goneTitle, {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  return priceListDownload({ rows: list.rows, company: list.company, words, lang, params });
}
