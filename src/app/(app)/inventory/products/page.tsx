import { Bell, Boxes, ChartColumn, Clock, LayoutGrid, Package, Plus, RefreshCw, Tag, Trophy, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { NumberCard } from "@/components/number-card";
import { loadBrands, loadCategories, loadSubCategories, type Category } from "@/lib/catalog";
import { fill, messagesFor, type Messages } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { filterProducts, filtersHref, isFiltered, readFilters, type ProductFilters } from "@/lib/product-filters";
import { moneyCard } from "@/lib/format";
import { listed, loadProducts } from "@/lib/products";
import { loadMovements, loadStockSummary, type StockSize, type StockSummary } from "@/lib/stock";
import { stockAlertOrder } from "@/lib/stock-rules";
import { MovementTable, qtyText, stockValueNote } from "../stock/stock-ui";
import { Photo } from "./product-table";
import { ProductBrowser } from "./product-browser";
import { Title } from "@/components/visual";

// Products (T9, T10), laid out like the approved Inventory mockup: 4 number
// cards; the "Inventory Management" card (categories on the left, product
// photo cards or the list on the right) beside Stock Alerts and Top Selling;
// then the stock chart, Recent Stock Movements and the PasalPal banner.
// Stock comes from the warehouse ledger (T13), for people who may see stock;
// sales parts (T23) say when they come, never made-up numbers.

type Text = Messages["products"];

export default function ProductsPage({ searchParams }: PageProps<"/inventory/products">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ProductsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ProductsContent({ searchParams }: Pick<PageProps<"/inventory/products">, "searchParams">) {
  const [dates, params] = await Promise.all([getDates(), searchParams]);
  const messages = messagesFor(dates.lang);
  const text = messages.products;
  const catalog = messages.catalog;
  const [canView, canEdit] = await Promise.all([can("products.view"), can("products.edit")]);

  const header = (
    <div className="mt-2 mb-4">
      <Title path="/inventory/products" className="text-title">{text.title}</Title>
      <p className="text-body-sm text-text-muted">{text.subtitle}</p>
    </div>
  );

  if (!canView && !canEdit) {
    return (
      <>
        {header}
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noAccess}</p>
        </section>
      </>
    );
  }

  const filters = readFilters(params);
  const [products, categories, subCategories, brands, stock] = await Promise.all([
    loadProducts(), loadCategories(), loadSubCategories(), loadBrands(), loadStockSummary(),
  ]);
  const moves = stock ? await loadMovements(4) : [];
  const all = listed(products, stock ? new Map(stock.sizes.map((z) => [z.variantId, z.onHand])) : null);
  const stockText = messages.stock;
  const shown = filterProducts(all, filters);
  const filtered = isFiltered(filters);
  const sizeTotal = products.reduce((sum, p) => sum + p.sizes.length, 0);
  const unpriced = all.filter((p) => p.low === null).length;
  const category = categories.find((c) => c.id === filters.category) ?? null;
  // Sub-categories of the chosen category that have products (loadSubCategories doesn't count them).
  const subCounts = new Map<string, number>();
  for (const p of all) if (p.subCategoryId) subCounts.set(p.subCategoryId, (subCounts.get(p.subCategoryId) ?? 0) + 1);
  const subs = subCategories
    .filter((s) => s.categoryId === filters.category && subCounts.has(s.id))
    .map((s) => ({ ...s, productCount: subCounts.get(s.id)! }));

  return (
    <>
      {header}

      <div className="grid grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-4">
        <NumberCard
          icon={Boxes} label={catalog.totalProducts} value={String(all.length)} tone="green"
          note={filtered ? undefined : fill(text.sizesTotal, { count: sizeTotal })}
          href={filtered ? filtersHref(filters, { category: null, brand: null, noPrice: false }) : undefined}
          hint={text.showAllAgain}
        />
        <NumberCard
          icon={Package} label={catalog.stockValue} value={stock ? moneyCard(stock.value) : "—"} tone="blue"
          note={stock ? stockValueNote(stock, messages.stock) : text.noStockAccess}
          href={stock ? "/inventory/stock" : undefined}
        />
        <NumberCard
          icon={Tag} label={text.noPriceCard} value={String(unpriced)} tone="sand"
          note={unpriced === 0 ? text.allPriced : undefined}
          href={unpriced > 0 || filters.noPrice ? filtersHref(filters, { noPrice: !filters.noPrice }) : undefined}
          active={filters.noPrice} hint={filters.noPrice ? text.showAllAgain : text.showNoPrice}
        />
        <NumberCard
          icon={Bell} label={catalog.lowStock} value={stock ? String(stock.low.length + stock.out.length) : "—"} tone="sage"
          note={stock ? (stock.out.length ? fill(text.outNote, { count: stock.out.length }) : undefined) : text.noStockAccess}
          href={stock ? `/inventory/stock?show=${stock.low.length || !stock.out.length ? "low" : "out"}` : undefined}
          hint={text.openStock}
        />
      </div>

      <div className="mt-4 grid items-start gap-3.5 xl:grid-cols-[1030fr_320fr]">
        <ProductBrowser
          products={shown}
          filters={filters}
          brands={brands.filter((b) => b.productCount > 0).map((b) => ({ value: b.id, label: `${b.name} (${b.productCount})` }))}
          canEdit={canEdit}
          filtered={filtered}
          rail={<CategoryRail categories={categories} total={all.length} filters={filters} text={text} />}
          chips={
            category && subs.length > 0 ? (
              <nav aria-label={fill(text.subsOf, { name: category.name })} className="mb-2.5 flex gap-1.5 overflow-x-auto pb-0.5">
                <Chip href={filtersHref(filters, { sub: null })} on={!filters.sub}>{text.allSubs}</Chip>
                {subs.map((s) => (
                  <Chip key={s.id} href={filtersHref(filters, { sub: s.id })} on={filters.sub === s.id}>
                    {s.name} <span className={filters.sub === s.id ? "" : "text-text-muted"}>{s.productCount}</span>
                  </Chip>
                ))}
              </nav>
            ) : null
          }
          text={text}
          catalog={catalog}
        />
        <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-1">
          {stock ? (
            <StockAlerts stock={stock} text={text} stockText={stockText} />
          ) : (
            <SoonCard icon={Bell} title={text.stockAlerts} viewAll="/inventory/stock" text={text} badge={text.noStockAccess}>
              {text.stockAlertsSoon}
            </SoonCard>
          )}
          <SoonCard icon={Trophy} title={text.topSelling} viewAll="/reports" text={text} badge={text.comesWithSales}>
            {text.topSellingSoon}
          </SoonCard>
        </div>
      </div>

      <div className="mt-3.5 grid gap-3.5 md:grid-cols-2 xl:grid-cols-[440fr_540fr_348fr]">
        {stock ? (
          <StockOverview stock={stock} text={text} />
        ) : (
          <SoonCard
            icon={ChartColumn} title={text.stockOverview} text={text} badge={text.noStockAccess}
            legend={[{ label: text.inStock, dot: "bg-green" }, { label: text.lowStock, dot: "bg-tangerine" }]}
          >
            {text.stockOverviewSoon}
          </SoonCard>
        )}
        {stock ? (
          <section aria-label={text.movements} className="min-w-0 rounded-card bg-surface px-4 py-3.5 shadow-card">
            <CardHead icon={RefreshCw} title={text.movements} viewAll="/inventory/stock" text={text} />
            {moves.length === 0 ? (
              <p className="mt-2.5 text-body-sm text-text-muted">{text.noMoves}</p>
            ) : (
              <MovementTable moves={moves} canOpen dates={dates} text={stockText} />
            )}
          </section>
        ) : (
          <SoonCard
            icon={RefreshCw} title={text.movements} viewAll="/inventory/stock" text={text} badge={text.noStockAccess}
            columns={[text.colWhen, catalog.colProduct, text.colType, text.colQty, text.colBranch]}
          >
            {text.movementsSoon}
          </SoonCard>
        )}
        <Promo text={text} />
      </div>

      {/* Phone: the round orange ＋ above the bottom tabs (DESIGN-SYSTEM.md section 8). */}
      {canEdit && (
        <Link
          href="/inventory/products/new"
          aria-label={text.add}
          className="fixed right-4 bottom-20 z-20 flex size-14 items-center justify-center rounded-full bg-tangerine text-charcoal shadow-sheet md:hidden"
        >
          <Plus size={28} strokeWidth={2.2} aria-hidden="true" />
        </Link>
      )}
    </>
  );
}

/**
 * The mockup's category list: "All Products" and every category with its
 * product count, busiest first. A column on a laptop, a sideways-scrolling row
 * on a phone or tablet.
 */
function CategoryRail({ categories, total, filters, text }: { categories: Category[]; total: number; filters: ProductFilters; text: Text }) {
  const sorted = [...categories].sort((a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name));
  const item = (on: boolean) =>
    `flex shrink-0 items-center gap-2.5 rounded-nav px-3 whitespace-nowrap max-lg:h-10 max-lg:border ${
      on ? "bg-green font-semibold text-white max-lg:border-green" : "font-medium text-charcoal hover:bg-green-tint max-lg:border-divider"
    }`;
  return (
    <nav
      aria-label={text.categoriesNav}
      className="flex gap-1.5 overflow-x-auto pb-1 max-lg:-mx-0.5 max-lg:px-0.5 lg:max-h-[29rem] lg:w-49 lg:shrink-0 lg:flex-col lg:gap-0.5 lg:overflow-y-auto lg:border-r lg:border-divider lg:pr-3"
    >
      <Link
        href={filtersHref(filters, { category: null })}
        scroll={false}
        aria-current={!filters.category ? "true" : undefined}
        className={`${item(!filters.category)} text-body-sm lg:h-10 lg:text-[14.5px]`}
      >
        <LayoutGrid size={20} strokeWidth={1.9} aria-hidden="true" />
        <span className="lg:flex-1">{text.allProducts}</span>({total})
      </Link>
      {sorted.map((c, index) => {
        const on = filters.category === c.id;
        return (
          <Link
            key={c.id}
            href={filtersHref(filters, { category: c.id })}
            scroll={false}
            aria-current={on ? "true" : undefined}
            className={`${item(on)} text-body-sm lg:h-9`}
          >
            <RailIcon url={c.photoUrl} orange={index % 2 === 1} />
            <span className="min-w-0 truncate lg:flex-1">{c.name}</span>
            <span className={on ? "" : "text-text-muted"}>{c.productCount}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** The category's photo, small, or a tag in the mockup's green or orange tint. */
function RailIcon({ url, orange }: { url: string | null; orange: boolean }) {
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" loading="lazy" decoding="async" className="size-6.5 shrink-0 rounded-[7px] bg-green-tint object-cover" />;
  }
  return (
    <span aria-hidden="true" className={`flex size-6.5 shrink-0 items-center justify-center rounded-[7px] ${orange ? "bg-tangerine-tint text-burnt-orange" : "bg-green-tint text-green"}`}>
      <Tag size={16} strokeWidth={1.9} />
    </span>
  );
}

function Chip({ href, on, children }: { href: string; on: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={on ? "true" : undefined}
      className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-body-sm font-medium whitespace-nowrap ${
        on ? "border-green bg-green text-white" : "border-divider text-charcoal hover:bg-green-tint"
      }`}
    >
      {children}
    </Link>
  );
}

/**
 * A mockup card whose numbers need stock or sales: its title, "View All",
 * a badge saying when it comes, and one sentence. `legend` and `columns` keep
 * the chart's key and the table's headings, so the card looks as it will.
 */
/** A card's title row: icon and title, and "View All →". */
function CardHead({ icon: Icon, title, viewAll, text, children }: { icon: LucideIcon; title: string; viewAll?: string; text: Text; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-body font-semibold">
        <Icon size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
        {title}
      </h2>
      {viewAll && (
        <Link href={viewAll} className="text-[13px] font-medium whitespace-nowrap text-green hover:underline">
          {text.viewAll} →
        </Link>
      )}
      {children}
    </div>
  );
}

/** The mockup's Stock Alerts: the sizes out of stock or lowest, with "Only N left". */
function StockAlerts({ stock, text, stockText }: { stock: StockSummary; text: Text; stockText: Messages["stock"] }) {
  const alerts = [...stock.out, ...stock.low].map((z) => ({ ...z, name: z.productName })).sort(stockAlertOrder).slice(0, 4);
  return (
    <section aria-label={text.stockAlerts} className="min-w-0 rounded-card bg-surface px-4 py-3.5 shadow-card">
      <CardHead icon={Bell} title={text.stockAlerts} viewAll="/inventory/stock?show=low" text={text} />
      {alerts.length === 0 ? (
        <p className="mt-2.5 text-body-sm text-text-muted">{stock.sizes.length ? text.noAlerts : text.noStockYet}</p>
      ) : (
        <ul className="mt-2">
          {alerts.map((z) => (
            <li key={z.variantId} className="flex items-center gap-3 border-t border-divider py-1.5">
              <Photo url={z.photoUrl} size="size-9.5" contain />
              <span className="min-w-0">
                <Link href={`/inventory/products/${z.productId}`} className="block truncate text-[14.5px] font-medium hover:text-green hover:underline">
                  {sizeLabel(z)}
                </Link>
                <span className={`block text-[13px] font-medium ${z.state === "out" ? "text-danger" : "text-warning"}`}>
                  {z.state === "out" ? text.outOfStock : fill(text.onlyLeft, { qty: qtyText(z.onHand, z.unit, stockText) })}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const sizeLabel = (z: StockSize) => (z.size ? `${z.productName} ${z.size}` : z.productName);

/**
 * The mockup's Inventory Stock Overview: for the 5 categories with the most
 * stock, units in sizes that are fine (green) and in sizes that are low (orange).
 */
function StockOverview({ stock, text }: { stock: StockSummary; text: Text }) {
  const byCategory = new Map<string, { name: string; ok: number; low: number }>();
  for (const z of stock.sizes) {
    if (z.onHand <= 0) continue;
    const row = byCategory.get(z.categoryId) ?? { name: z.categoryName, ok: 0, low: 0 };
    if (z.state === "low") row.low += z.onHand;
    else row.ok += z.onHand;
    byCategory.set(z.categoryId, row);
  }
  const rows = [...byCategory.values()].sort((a, b) => b.ok + b.low - (a.ok + a.low)).slice(0, 5);
  const top = niceMax(Math.max(0, ...rows.flatMap((r) => [r.ok, r.low])));
  const x0 = 36, x1 = 402, y0 = 10, y1 = 104;
  const y = (v: number) => y1 - (v / top) * (y1 - y0);
  const slot = (x1 - x0) / Math.max(rows.length, 1);
  return (
    <section aria-label={text.stockOverview} className="min-w-0 rounded-card bg-surface px-4 py-3.5 shadow-card">
      <CardHead icon={ChartColumn} title={text.stockOverview} text={text}>
        <div className="flex gap-3.5 text-caption">
          <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-full bg-green" />{text.inStock}</span>
          <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-full bg-tangerine" />{text.lowStock}</span>
        </div>
      </CardHead>
      {rows.length === 0 ? (
        <p className="mt-2.5 text-body-sm text-text-muted">{text.noStockYet}</p>
      ) : (
        <svg viewBox="0 0 410 130" role="img" aria-label={text.chartLabel} className="mt-2 block h-auto w-full">
          <title>{rows.map((r) => `${r.name}: ${text.inStock} ${r.ok}, ${text.lowStock} ${r.low}`).join("; ")}</title>
          {[0, 1, 2, 3].map((i) => {
            const v = (top / 3) * i;
            return (
              <g key={i}>
                <line x1={x0} x2={x1} y1={y(v)} y2={y(v)} className="stroke-divider" />
                <text x={x0 - 6} y={y(v) + 4} fontSize="13" textAnchor="end" className="fill-text-muted">{Math.round(v).toLocaleString("en-IN")}</text>
              </g>
            );
          })}
          {rows.map((r, i) => {
            const mid = x0 + slot * i + slot / 2;
            return (
              <g key={r.name}>
                <text x={mid} y={124} fontSize="13" textAnchor="middle" className="fill-charcoal">{r.name.length > 14 ? `${r.name.slice(0, 13)}…` : r.name}</text>
                {r.ok > 0 && <rect x={mid - 20} y={y(r.ok)} width={18} height={y1 - y(r.ok)} rx={5} className="fill-green" />}
                {r.low > 0 && <rect x={mid + 2} y={y(r.low)} width={18} height={y1 - y(r.low)} rx={5} className="fill-tangerine" />}
              </g>
            );
          })}
        </svg>
      )}
    </section>
  );
}

/** A round top for the chart's scale: 3 equal steps of 1, 2 or 5 × 10ⁿ. */
function niceMax(value: number): number {
  if (value <= 0) return 3;
  const step = value / 3;
  const power = 10 ** Math.floor(Math.log10(step));
  const nice = [1, 2, 5, 10].find((m) => m * power >= step)! * power;
  return Math.max(3, nice * 3);
}

function SoonCard({ icon: Icon, title, viewAll, badge, legend, columns, text, children }: {
  icon: LucideIcon; title: string; viewAll?: string; badge: string; text: Text; children: ReactNode;
  legend?: { label: string; dot: string }[]; columns?: string[];
}) {
  return (
    <section className="min-w-0 rounded-card bg-surface px-4 py-3.5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-body font-semibold">
          <Icon size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
          {title}
        </h2>
        {viewAll && (
          <Link href={viewAll} className="text-[13px] font-medium whitespace-nowrap text-green hover:underline">
            {text.viewAll} →
          </Link>
        )}
        {legend && (
          <div className="flex gap-3.5 text-caption">
            {legend.map((l) => (
              <span key={l.label} className="flex items-center gap-1.5">
                <span aria-hidden="true" className={`size-2.5 rounded-full ${l.dot}`} />
                {l.label}
              </span>
            ))}
          </div>
        )}
      </div>
      {columns && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-surface-muted text-[12.5px] font-semibold whitespace-nowrap">
                {columns.map((c) => <th key={c} className="px-2.5 py-2">{c}</th>)}
              </tr>
            </thead>
          </table>
        </div>
      )}
      <div className="mt-2.5">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-info-bg px-3 py-0.5 text-caption text-info">
          <Clock size={14} strokeWidth={2} aria-hidden="true" />
          {badge}
        </span>
        <p className="mt-2 text-body-sm text-text-muted">{children}</p>
      </div>
    </section>
  );
}

/** The mockup's green "Grow Your Business with PasalPal" banner; Learn More opens the guide. */
function Promo({ text }: { text: Text }) {
  return (
    <div className="relative min-h-44 overflow-hidden rounded-card bg-green text-white md:col-span-2 xl:col-span-1">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/mark.webp" alt="" loading="lazy" className="absolute top-1/2 -right-6 h-[115%] -translate-y-1/2 opacity-25" />
      <div aria-hidden="true" className="absolute inset-0 bg-linear-to-r from-green from-45% to-green/0" />
      <div className="relative flex h-full max-w-[70%] flex-col justify-center px-5.5 py-4">
        <p className="text-[22px] leading-7 font-bold">{text.promoTitle}</p>
        <p className="mt-1 text-[13px] text-on-green-muted">{text.promoText}</p>
        <Link href="/guide" className="mt-3 inline-flex h-9 items-center gap-1.5 self-start rounded-full bg-white px-4.5 text-body-sm font-semibold text-green hover:bg-green-tint">
          {text.learnMore} →
        </Link>
      </div>
    </div>
  );
}
