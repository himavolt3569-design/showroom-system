import { ArrowLeftRight, Bell, Boxes, ClipboardCheck, Package, PackageX, X } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { NumberCard } from "@/components/number-card";
import { PlacePicker } from "@/components/place-picker";
import { moneyCard } from "@/lib/format";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { loadMovements, loadPlaces, loadStockPiles, loadStockSummary } from "@/lib/stock";
import { stockAlertOrder } from "@/lib/stock-rules";
import { secondaryButton } from "../../settings/staff/staff-ui";
import { MovementTable, stockValueNote } from "./stock-ui";
import { StockWorkspace, type StockStart } from "./stock-workspace";
import { Title } from "@/components/visual";

// Stock (T13): one place's stock ledger. No mockup has this page, so it copies
// the Expiry page (itself copied from the Inventory mockup): coloured number
// cards that filter, then white cards. Stock in and out with "Move stock";
// reading needs "See stock" or "Move stock". Value is at selling price, or at
// cost for Prem Sir only. Since T23 a place picker (`?place=<id>`) chooses the
// Main warehouse (the default) or the Showroom. Since T41 `?product=<id>`
// narrows the list, its cards and the moves to one product (from the product
// page); an unknown product is ignored. The forms can still pick any size.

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
  const [dates, params] = await Promise.all([getDates(), searchParams]);
  const text = messagesFor(dates.lang).stock;
  const [canView, canMove, canOpen, canPrint, canCount] = await Promise.all([
    can("stock.view"), can("stock.move"), Promise.all([can("products.view"), can("products.edit")]).then(([v, e]) => v || e),
    can("barcodes.print"), can("stock.count"),
  ]);

  if (!canView && !canMove) {
    return (
      <>
        <div className="mt-2 mb-4">
          <Title path="/inventory/stock" className="text-title">{text.title}</Title>
        </div>
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noAccess}</p>
        </section>
      </>
    );
  }

  const places = await loadPlaces();
  const place = places.find((p) => p.id === one(params.place)) ?? places.find((p) => p.isDefault) ?? places[0];
  const asked = UUID.test(one(params.product)) ? one(params.product) : undefined;
  const [summary, piles, askedMoves] = await Promise.all([
    loadStockSummary(place.id), loadStockPiles(place.id), loadMovements(20, place.id, asked),
  ]);
  const { sizes } = summary!;
  // Only a live product counts; otherwise the whole list, as before.
  const only = asked ? sizes.find((s) => s.productId === asked) : undefined;
  const product = only?.productId;
  const mine = <T extends { productId: string }>(rows: T[]) => (product ? rows.filter((r) => r.productId === product) : rows);
  const moves = asked && !product ? await loadMovements(20, place.id) : askedMoves;
  const low = mine(summary!.low);
  const out = mine(summary!.out);

  const show: Show = SHOWS.find((s) => s === params.show) ?? "all";
  // The default place keeps a short address.
  const address = (placeId: string, s: Show, productId: string | null | undefined = product) => {
    const query = new URLSearchParams();
    if (placeId !== places.find((p) => p.isDefault)?.id) query.set("place", placeId);
    if (s !== "all") query.set("show", s);
    if (productId) query.set("product", productId);
    const text = query.toString();
    return text ? `/inventory/stock?${text}` : "/inventory/stock";
  };
  const inStock = mine(sizes).filter((s) => s.onHand > 0);
  const listed = (show === "low" ? low : show === "out" ? out : show === "in" ? inStock : mine(sizes))
    .map((s) => ({ ...s, name: s.productName }))
    .sort(show === "all" ? () => 0 : stockAlertOrder);
  const href = (s: Show) => address(place.id, s === show ? "all" : s);
  const hint = (s: Show) => (show === s ? text.showAllAgain : text.showOnly);

  return (
    <>
      <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Title path="/inventory/stock" className="text-title">{text.title}</Title>
          <p className="text-body-sm text-text-muted">{fill(text.subtitle, { place: place.name })}</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          {places.length > 1 && (
            <PlacePicker
              places={places.map((p) => ({ id: p.id, name: p.name, href: address(p.id, show) }))}
              value={place.id}
              label={text.placeLabel}
            />
          )}
          {places.length > 1 && (
            <Link href="/inventory/transfers" className={secondaryButton}>
              <ArrowLeftRight size={18} strokeWidth={2} aria-hidden="true" />
              {text.transferLink}
            </Link>
          )}
          {canCount && (
            <Link href={`/inventory/counts/new?place=${place.id}`} className={secondaryButton}>
              <ClipboardCheck size={18} strokeWidth={2} aria-hidden="true" />
              {text.countLink}
            </Link>
          )}
        </div>
      </div>

      {only && (
        <p className="mb-3 inline-flex max-w-full items-center gap-1 rounded-full bg-green-tint py-1 pr-1 pl-4 text-body-sm font-semibold text-green">
          <span className="truncate">{fill(text.onlyProduct, { name: only.productName })}</span>
          <Link
            href={address(place.id, show, null)}
            aria-label={text.everyProduct}
            title={text.everyProduct}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-surface"
          >
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </Link>
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-4">
        <NumberCard
          icon={Package} label={text.valueCard} tone="blue"
          value={moneyCard(summary!.value)}
          note={stockValueNote(summary!, text)}
        />
        <NumberCard
          icon={Bell} label={text.lowCard} value={String(low.length)} tone="sage"
          href={href("low")} active={show === "low"} hint={hint("low")}
        />
        <NumberCard
          icon={PackageX} label={text.outCard} value={String(out.length)} tone="sand"
          href={href("out")} active={show === "out"} hint={hint("out")}
        />
        <NumberCard
          icon={Boxes} label={text.inCard} value={String(inStock.length)} tone="green"
          href={href("in")} active={show === "in"} hint={hint("in")}
        />
      </div>

      {sizes.length === 0 ? (
        <section className="mt-4 rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noSizes}</p>
        </section>
      ) : (
        <StockWorkspace
          place={{ id: place.id, sellingOn: place.sellingOn }}
          sizes={sizes} listed={listed} piles={piles} canMove={canMove} canOpen={canOpen} canPrint={canPrint}
          start={canMove ? scanStart(params, sizes) : undefined}
          listTitle={text.listTitle[show]} dates={dates} text={text}
        />
      )}

      <section aria-labelledby="stock-moves" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="stock-moves" className="text-heading">{text.movesTitle}</h2>
        {moves.length === 0 ? (
          <p className="mt-3 text-body-sm text-text-muted">{text.noMoves}</p>
        ) : (
          <MovementTable moves={moves} full canOpen={canOpen} dates={dates} text={text} />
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
