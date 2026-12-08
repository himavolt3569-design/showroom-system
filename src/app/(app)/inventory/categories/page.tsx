import { Bell, Boxes, Check, Package, ShoppingBag, SlidersHorizontal, Tags, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { loadCategories, tileCategories, type Category } from "@/lib/catalog";
import { messagesFor, type Messages } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { secondaryButton } from "../../settings/staff/staff-ui";
import { AddCategory, CategoryList, CategoryTiles, FindMissingPhotos, type ListedCategory } from "./catalog-ui";

// Product Categories (T8), laid out like the approved mockup, with the
// developer's changes (2026-12-08): the 4 number cards sit at the top and work
// as filters (Total Categories → every category as a photo tile, with search;
// Total Products → the product list), and categories have photos.
// Products arrive with T9 and stock with T13; those parts say so instead of
// showing made-up numbers.

type Text = Messages["catalog"];
type Show = "all" | "products" | undefined;

export default function CategoriesPage({ searchParams }: PageProps<"/inventory/categories">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CategoriesContent searchParams={searchParams} />
    </Suspense>
  );
}

async function CategoriesContent({ searchParams }: Pick<PageProps<"/inventory/categories">, "searchParams">) {
  const [lang, params] = await Promise.all([getLang(), searchParams]);
  const { catalog: text } = messagesFor(lang);
  const show: Show = params.show === "all" || params.show === "products" ? params.show : undefined;
  const [canView, canEdit] = await Promise.all([can("products.view"), can("products.edit")]);

  const header = (actions?: React.ReactNode) => (
    <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-title">{text.title}</h1>
        <p className="text-body-sm text-text-muted">{text.subtitle}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </div>
  );

  if (!canView && !canEdit) {
    return (
      <>
        {header()}
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noAccess}</p>
        </section>
      </>
    );
  }

  const categories = await loadCategories();
  const listed = (list: Category[]): ListedCategory[] =>
    list.map(({ id, name, subCount, productCount, photoUrl }) => ({ id, name, subCount, productCount, photoUrl }));
  const tiles = tileCategories(categories);
  const productTotal = categories.reduce((sum, c) => sum + c.productCount, 0);
  const withoutPhoto = categories.filter((c) => !c.photoUrl).length;

  return (
    <>
      {header(
        <>
          <Link href="/inventory/categories/brands" className={secondaryButton}>
            <Tags size={19} strokeWidth={1.9} aria-hidden="true" />
            {text.brands}
          </Link>
          {canEdit && <AddCategory categories={categories.map(({ id, name }) => ({ id, name }))} text={text} />}
        </>,
      )}

      {/* The number cards: at the top, and the first two filter the page. */}
      <div className="grid grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-4">
        <NumberCard
          icon={Boxes} label={text.totalProducts} value={String(productTotal)} tone="bg-green text-white"
          href={show === "products" ? "/inventory/categories" : "/inventory/categories?show=products"}
          active={show === "products"} hint={show === "products" ? text.showDefault : text.showProducts}
        />
        <NumberCard
          icon={ShoppingBag} label={text.totalCategories} value={String(categories.length)} tone="bg-charcoal text-white"
          href={show === "all" ? "/inventory/categories" : "/inventory/categories?show=all"}
          active={show === "all"} hint={show === "all" ? text.showDefault : text.showAll}
        />
        <NumberCard icon={Package} label={text.stockValue} value="—" note={text.comesWithStock} tone="bg-burnt-orange text-white" />
        <NumberCard icon={Bell} label={text.lowStock} value="—" note={text.comesWithStock} tone="bg-tangerine text-charcoal" dark />
      </div>

      {show === "all" ? (
        <section aria-label={text.showingAll} className="mt-4">
          <CategoryTiles categories={listed(categories)} searchable text={text} />
        </section>
      ) : show === "products" ? (
        <div className="mt-4">
          <ProductList text={text} />
        </div>
      ) : (
        <>
          {tiles.length > 0 ? (
            <div className="mt-4">
              <CategoryTiles categories={listed(tiles)} text={text} />
            </div>
          ) : (
            categories.length > 0 && <p className="mt-4 rounded-card bg-surface p-4 text-body-sm text-text-muted shadow-card">{text.noTiles}</p>
          )}
          {canEdit && withoutPhoto > 0 && <FindMissingPhotos count={withoutPhoto} text={text} />}

          <div className="mt-4 grid items-start gap-4 lg:grid-cols-[335fr_953fr]">
            <section className="rounded-card bg-surface px-4 py-3.5 shadow-card">
              <h2 className="flex items-center gap-2 text-heading">
                <SlidersHorizontal size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
                {text.allTitle}
              </h2>
              <CategoryList categories={listed(categories)} text={text} />
            </section>
            <ProductList text={text} />
          </div>
        </>
      )}
    </>
  );
}

/** The product list card. Empty until products exist (T9, T10). */
function ProductList({ text }: { text: Text }) {
  return (
    <section className="rounded-card bg-surface px-4 py-3.5 shadow-card">
      <h2 className="flex items-center gap-2 text-heading">
        <Package size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
        {text.productList}
      </h2>
      <div className="mt-2.5 overflow-x-auto max-md:hidden">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
              <th className="px-3.5 py-2">{text.colImage}</th>
              <th className="px-2.5 py-2">{text.colProduct}</th>
              <th className="px-2.5 py-2">{text.colCategory}</th>
              <th className="px-2.5 py-2">{text.colStock}</th>
              <th className="px-2.5 py-2">{text.colPrice}</th>
              <th className="px-2.5 py-2">{text.colStatus}</th>
              <th className="px-2.5 py-2">{text.colAction}</th>
            </tr>
          </thead>
        </table>
      </div>
      <p className="mt-3 text-body-sm text-text-muted">{text.noProducts}</p>
    </section>
  );
}

/**
 * The mockup's coloured number cards. With `href`, a card is a filter: tapping
 * it shows that part, tapping it again goes back. The active one gets a ring
 * and a tick (never colour alone).
 */
function NumberCard({ icon: Icon, label, value, note, tone, dark = false, href, active = false, hint }: {
  icon: LucideIcon; label: string; value: string; note?: string; tone: string; dark?: boolean;
  href?: string; active?: boolean; hint?: string;
}) {
  const body = (
    <>
      <span aria-hidden="true" className={`flex size-12 shrink-0 items-center justify-center rounded-card max-sm:hidden md:size-15.5 ${dark ? "bg-charcoal/12" : "bg-white/18"}`}>
        <Icon size={28} strokeWidth={1.9} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-body-sm font-medium md:text-body">{label}</span>
        <span className="block text-[22px] leading-tight font-bold whitespace-nowrap md:text-[24px]">{value}</span>
        {(note || hint) && <span className="block truncate text-caption font-medium opacity-90">{note ?? hint}</span>}
      </span>
      {active && (
        <span aria-hidden="true" className="absolute top-2.5 right-2.5 flex size-6 items-center justify-center rounded-full bg-white text-green">
          <Check size={16} strokeWidth={2.5} />
        </span>
      )}
    </>
  );
  const box = `relative flex min-h-24 min-w-0 items-center gap-3 rounded-card px-3.5 py-3 md:gap-4 md:px-4 ${tone}`;
  if (!href) return <div className={box}>{body}</div>;
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={`${box} transition-[filter] hover:brightness-110 ${active ? "ring-4 ring-green-tint ring-offset-2 ring-offset-ivory" : ""}`}
    >
      {body}
    </Link>
  );
}
