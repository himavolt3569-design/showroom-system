import { Bell, Boxes, Package, PackageX } from "lucide-react";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { NumberCard } from "@/components/number-card";
import { moneyCard } from "@/lib/format";
import { fill, messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { loadDefaultLocationName, loadMovements, loadStockPiles, loadStockSummary } from "@/lib/stock";
import { stockAlertOrder } from "@/lib/stock-rules";
import { MovementTable, stockValueNote } from "./stock-ui";
import { StockWorkspace, type StockStart } from "./stock-workspace";

// Stock (T13): the Main warehouse's stock ledger. No mockup has this page, so
// it copies the Expiry page (itself copied from the Inventory mockup): coloured
// number cards that filter, then white cards. Stock in and out with "Move
// stock"; reading needs "See stock" or "Move stock". Value is at selling price,
// or at cost for Prem Sir only.

type Show = "all" | "low" | "out" | "in";
const SHOWS: readonly Show[] = ["low", "out", "in"];

export default function StockPage({ searchParams }: PageProps<"/inventory/stock">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <StockContent searchParams={searchParams} />
    </Suspense>
  );
}

async function StockContent({ searchParams }: Pick<PageProps<"/inventory/stock">, "searchParams">) {
  const [lang, params] = await Promise.all([getLang(), searchParams]);
  const text = messagesFor(lang).stock;
  const [canView, canMove, canOpen, canPrint] = await Promise.all([
    can("stock.view"), can("stock.move"), Promise.all([can("products.view"), can("products.edit")]).then(([v, e]) => v || e),
    can("barcodes.print"),
  ]);

  if (!canView && !canMove) {
    return (
      <>
        <div className="mt-2 mb-4">
          <h1 className="text-title">{text.title}</h1>
        </div>
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noAccess}</p>
        </section>
      </>
    );
  }

  const [summary, piles, moves, place] = await Promise.all([
    loadStockSummary(), loadStockPiles(), loadMovements(20), loadDefaultLocationName(),
  ]);
  const { sizes, low, out } = summary!;

  const show: Show = SHOWS.find((s) => s === params.show) ?? "all";
  const inStock = sizes.filter((s) => s.onHand > 0);
  const listed = (show === "low" ? low : show === "out" ? out : show === "in" ? inStock : sizes)
    .map((s) => ({ ...s, name: s.productName }))
    .sort(show === "all" ? () => 0 : stockAlertOrder);
  const href = (s: Show) => (s === show ? "/inventory/stock" : `/inventory/stock?show=${s}`);
  const hint = (s: Show) => (show === s ? text.showAllAgain : text.showOnly);

  return (
    <>
      <div className="mt-2 mb-4">
        <h1 className="text-title">{text.title}</h1>
        <p className="text-body-sm text-text-muted">{fill(text.subtitle, { place: place ?? "—" })}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-4">
        <NumberCard
          icon={Package} label={text.valueCard} tone="bg-charcoal text-white"
          value={moneyCard(summary!.value)}
          note={stockValueNote(summary!, text)}
        />
        <NumberCard
          icon={Bell} label={text.lowCard} value={String(low.length)} tone="bg-tangerine text-charcoal" dark
          href={href("low")} active={show === "low"} hint={hint("low")}
        />
        <NumberCard
          icon={PackageX} label={text.outCard} value={String(out.length)} tone="bg-burnt-orange text-white"
          href={href("out")} active={show === "out"} hint={hint("out")}
        />
        <NumberCard
          icon={Boxes} label={text.inCard} value={String(inStock.length)} tone="bg-green text-white"
          href={href("in")} active={show === "in"} hint={hint("in")}
        />
      </div>

      {sizes.length === 0 ? (
        <section className="mt-4 rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noSizes}</p>
        </section>
      ) : (
        <StockWorkspace
          sizes={sizes} listed={listed} piles={piles} canMove={canMove} canOpen={canOpen} canPrint={canPrint}
          start={canMove ? scanStart(params, sizes) : undefined}
          listTitle={text.listTitle[show]} lang={lang} text={text}
        />
      )}

      <section aria-labelledby="stock-moves" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="stock-moves" className="text-heading">{text.movesTitle}</h2>
        {moves.length === 0 ? (
          <p className="mt-3 text-body-sm text-text-muted">{text.noMoves}</p>
        ) : (
          <MovementTable moves={moves} full canOpen={canOpen} lang={lang} text={text} />
        )}
      </section>
    </>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** ?move=in|out&size=<id>&batch=<id> (from a scan card, T17): where the Stock in / Stock out form starts. */
function scanStart(params: Awaited<PageProps<"/inventory/stock">["searchParams"]>, sizes: { variantId: string }[]): StockStart | undefined {
  const kind = one(params.move);
  const variantId = one(params.size);
  const batchId = one(params.batch);
  if ((kind !== "in" && kind !== "out") || !sizes.some((s) => s.variantId === variantId)) return undefined;
  return { kind, variantId, ...(UUID.test(batchId) ? { batchId } : {}) };
}
