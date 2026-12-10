"use client";

import { BadgePercent, FileSpreadsheet, FileText, Layers, LayoutGrid, Search, Tag, Tags } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Photo } from "@/app/(app)/inventory/products/product-table";
import { secondaryButton } from "@/app/(app)/settings/staff/staff-ui";
import { NumberCard } from "@/components/number-card";
import { Select } from "@/components/select";
import { formatRs } from "@/lib/format";
import { fill } from "@/lib/i18n";
import {
  dealTexts, filterPriceRows, groupByCategory, priceCards, priceFiltersHref,
  type PriceFilters, type PriceRow,
} from "@/lib/price-list-rules";
import {
  PriceListSheet, discountText, filterLineOf, printPriceList,
  type PriceCompany, type PriceGroup, type PriceListWords,
} from "./price-list-sheet";

// The price list (T19), shared by the logged-in page (/reports/price-list) and
// the public link (/p/price-list/<token>), so it needs no login: everything
// comes in as plain props. Copies the Products page's List view: number cards
// in the soft colours, then one white card with the search and brand along
// the top, the categories down the left, and the table with pictures (laptop)
// or a list with pictures (phone). Category and brand live in the address; the
// typed search answers at once and is written into the address as it changes.

const rs = (paisa: number) => formatRs(paisa / 100);

/** Header buttons side by side on a phone: smaller words, one line. */
export const phoneButton = "whitespace-nowrap max-md:flex-1 max-md:px-3 max-md:text-body-sm";

export function PriceListView({ rows, company, date, words, filters, basePath, downloadHref, actions, notice }: {
  /** Every priced size, sorted by category (the reader's order). */
  rows: PriceRow[];
  company: PriceCompany;
  /** Today: BS with AD beside it. */
  date: string;
  words: PriceListWords;
  filters: PriceFilters;
  /** Where the filters' links point: "/reports/price-list" or "/p/price-list/<token>". */
  basePath: string;
  /** The Excel download, without the filters (they are added here). */
  downloadHref: string;
  /** More header buttons (Share), beside the downloads. */
  actions?: ReactNode;
  /** A line under the header (the public link's state). */
  notice?: ReactNode;
}) {
  const router = useRouter();
  const [query, setQuery] = useState(filters.q);
  // Back and forward change the address: follow it.
  const [seen, setSeen] = useState(filters.q);
  if (seen !== filters.q) {
    setSeen(filters.q);
    setQuery(filters.q);
  }

  const current: PriceFilters = { ...filters, q: query.trim() };
  const shown = filterPriceRows(rows, current);
  const groups = groupByCategory(shown);
  const cards = priceCards(shown);
  const categories = countBy(rows, (r) => r.categoryId, (r) => r.categoryName);
  const brands = countBy(rows, (r) => r.brandId, (r) => r.brandName).sort((a, b) => a.name.localeCompare(b.name));
  const filtered = Boolean(current.category || current.brand || current.q);
  const filterLine = filterLineOf({
    category: categories.find((c) => c.id === current.category)?.name ?? null,
    brand: brands.find((b) => b.id === current.brand)?.name ?? null,
    q: current.q,
  }, words);
  const cleared = priceFiltersHref(current, { category: null, brand: null, q: "" }, basePath);

  function search(value: string) {
    setQuery(value);
    // Into the address without asking the server again (Next.js keeps its router in step).
    window.history.replaceState(null, "", priceFiltersHref(current, { q: value.trim() }, basePath));
  }

  return (
    <>
      <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-title max-md:sr-only">{words.title}</h1>
          <p className="text-body-sm text-text-muted">{words.subtitle} · {date}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 max-md:w-full">
          <button
            type="button"
            disabled={shown.length === 0}
            onClick={() => void printPriceList()}
            title={words.printHint}
            className={`${secondaryButton} ${phoneButton} disabled:cursor-not-allowed disabled:opacity-50`}
          >
            <FileText size={18} strokeWidth={1.9} aria-hidden="true" />
            {words.downloadPdf}
          </button>
          <a href={priceFiltersHref(current, {}, downloadHref)} download className={`${secondaryButton} ${phoneButton}`}>
            <FileSpreadsheet size={18} strokeWidth={1.9} aria-hidden="true" />
            {words.downloadExcel}
          </a>
          {actions}
        </div>
      </div>

      {notice}

      <div className="grid grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-4">
        <NumberCard icon={Tags} label={words.cardItems} value={cards.items.toLocaleString("en-IN")} note={words.cardItemsNote} tone="green" />
        <NumberCard icon={Layers} label={words.cardCategories} value={String(cards.categories)} tone="blue" />
        <NumberCard icon={BadgePercent} label={words.cardDiscounted} value={cards.discounted.toLocaleString("en-IN")} tone="sand" />
        <NumberCard icon={Tag} label={words.cardDeals} value={cards.withDeals.toLocaleString("en-IN")} tone="sage" />
      </div>

      <section aria-labelledby="price-list-title" className="mt-4 flex min-w-0 flex-col rounded-card bg-surface px-3.5 py-3.5 shadow-card md:px-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <h2 id="price-list-title" className="flex items-center gap-2 text-heading md:text-[20px]">
            <Tags size={26} strokeWidth={1.9} aria-hidden="true" className="text-green" />
            {words.listTitle}
          </h2>
          <div className="flex flex-wrap items-center gap-2.5 max-md:w-full">
            <label className="flex h-11 items-center gap-2 rounded-nav border border-divider px-3 max-md:w-full md:h-9.5 md:w-56">
              <Search size={18} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-text-muted" />
              <span className="sr-only">{words.search}</span>
              <input
                type="search"
                placeholder={words.searchPlaceholder}
                value={query}
                maxLength={60}
                onChange={(event) => search(event.target.value)}
                className="min-w-0 flex-1 bg-transparent text-body-sm outline-none"
              />
            </label>
            {brands.length > 0 && (
              <>
                <label htmlFor="price-brand" className="sr-only">{words.brandFilter}</label>
                <div className="max-md:min-w-0 max-md:flex-1 md:w-48">
                  <Select
                    id="price-brand"
                    size="sm"
                    options={[{ value: "", label: words.allBrands }, ...brands.map((b) => ({ value: b.id, label: `${b.name} (${b.count})` }))]}
                    value={current.brand ?? ""}
                    onChange={(brand) => router.push(priceFiltersHref(current, { brand: brand || null }, basePath), { scroll: false })}
                    className="md:h-9.5"
                  />
                </div>
              </>
            )}
          </div>
        </div>

        <div className="mt-3 flex min-w-0 gap-3.5 max-lg:flex-col">
          {rows.length > 0 && <CategoryRail categories={categories} total={rows.length} current={current} basePath={basePath} words={words} />}
          <div className="min-w-0 flex-1">
            {rows.length === 0 ? (
              <p className="rounded-card bg-surface-muted p-4 text-body-sm text-text-muted">{words.noPrices}</p>
            ) : shown.length === 0 ? (
              <div className="rounded-card bg-surface-muted p-4 text-body-sm text-text-muted">
                {words.noMatch}{" "}
                {filtered && (
                  <Link href={cleared} scroll={false} onClick={() => setQuery("")} className="font-semibold text-green hover:underline">
                    {words.clearFilters}
                  </Link>
                )}
              </div>
            ) : (
              <>
                <PriceTable groups={groups} words={words} />
                <PricePhoneList groups={groups} words={words} />
              </>
            )}
          </div>
        </div>
      </section>

      <PriceListSheet groups={groups} company={company} date={date} filterLine={filterLine} words={words} />
    </>
  );
}

type Counted = { id: string; name: string; count: number };

/** Each id once, in the order first seen, with how many rows have it. */
function countBy(rows: readonly PriceRow[], idOf: (r: PriceRow) => string | null, nameOf: (r: PriceRow) => string | null): Counted[] {
  const found = new Map<string, Counted>();
  for (const r of rows) {
    const id = idOf(r);
    if (!id) continue;
    const seen = found.get(id);
    if (seen) seen.count += 1;
    else found.set(id, { id, name: nameOf(r) ?? "", count: 1 });
  }
  return [...found.values()];
}

/** The Products page's category list: a column on a laptop, a sideways row on a phone. */
function CategoryRail({ categories, total, current, basePath, words }: {
  categories: Counted[]; total: number; current: PriceFilters; basePath: string; words: PriceListWords;
}) {
  const item = (on: boolean) =>
    `flex shrink-0 items-center gap-2.5 rounded-nav px-3 whitespace-nowrap max-lg:h-10 max-lg:border ${
      on ? "bg-green font-semibold text-white max-lg:border-green" : "font-medium text-charcoal hover:bg-green-tint max-lg:border-divider"
    }`;
  return (
    <nav
      aria-label={words.categoriesNav}
      className="flex gap-1.5 overflow-x-auto pb-1 max-lg:-mx-0.5 max-lg:px-0.5 lg:max-h-[34rem] lg:w-49 lg:shrink-0 lg:flex-col lg:gap-0.5 lg:overflow-y-auto lg:border-r lg:border-divider lg:pr-3"
    >
      <Link
        href={priceFiltersHref(current, { category: null }, basePath)}
        scroll={false}
        aria-current={!current.category ? "true" : undefined}
        className={`${item(!current.category)} text-body-sm lg:h-10 lg:text-[14.5px]`}
      >
        <LayoutGrid size={20} strokeWidth={1.9} aria-hidden="true" className="shrink-0" />
        <span className="lg:flex-1">{words.allCategories}</span>({total})
      </Link>
      {categories.map((c, index) => {
        const on = current.category === c.id;
        return (
          <Link
            key={c.id}
            href={priceFiltersHref(current, { category: c.id }, basePath)}
            scroll={false}
            aria-current={on ? "true" : undefined}
            className={`${item(on)} text-body-sm lg:h-9`}
          >
            <span aria-hidden="true" className={`flex size-6.5 shrink-0 items-center justify-center rounded-[7px] ${index % 2 ? "bg-tangerine-tint text-burnt-orange" : "bg-green-tint text-green"}`}>
              <Tag size={16} strokeWidth={1.9} />
            </span>
            <span className="min-w-0 truncate lg:flex-1">{c.name}</span>
            <span className={on ? "" : "text-text-muted"}>{c.count}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** Laptop and tablet: the Products page's table, with a heading row per category. */
function PriceTable({ groups, words }: { groups: PriceGroup[]; words: PriceListWords }) {
  return (
    <div className="overflow-x-auto max-md:hidden">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
            <th className="px-3.5 py-2">{words.colImage}</th>
            <th className="px-2.5 py-2">{words.colProduct}</th>
            <th className="px-2.5 py-2">{words.colCode}</th>
            <th className="px-2.5 py-2 text-right">{words.colMrp}</th>
            <th className="px-2.5 py-2 text-right">{words.colPrice}</th>
            <th className="px-2.5 py-2 text-right">{words.colDiscount}</th>
            <th className="px-2.5 py-2">{words.colDeals}</th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.categoryId}>
            <tr className="border-b border-divider">
              <th colSpan={7} scope="colgroup" className="px-3.5 pt-4 pb-1.5 text-left text-body font-semibold text-green">
                {g.categoryName} <span className="text-caption font-normal text-text-muted">({g.rows.length})</span>
              </th>
            </tr>
            {g.rows.map((r) => {
              const deals = dealTexts(r.qtyPrices, { for: words.dealFor });
              return (
                <tr key={r.variantId} className="border-b border-divider text-body-sm last:border-b-0">
                  <td className="px-3.5 py-2"><Photo url={r.photoUrl} size="size-10" /></td>
                  <td className="px-2.5 py-2">
                    <span className="font-medium">{r.productName}</span>
                    <span className="block text-caption text-text-muted">
                      {r.size ?? words.oneSize}
                      {r.brandName && ` · ${r.brandName}`}
                    </span>
                  </td>
                  <td className="px-2.5 py-2 whitespace-nowrap text-text-muted">{r.variantCode}</td>
                  <td className="px-2.5 py-2 text-right whitespace-nowrap">{rs(r.mrp)}</td>
                  <td className="px-2.5 py-2 text-right font-semibold whitespace-nowrap">{rs(r.price)}</td>
                  <td className="px-2.5 py-2 text-right whitespace-nowrap text-good">{discountText(r)}</td>
                  <td className="px-2.5 py-2">
                    {deals.map((d) => <span key={d} className="block whitespace-nowrap">{d}</span>)}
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

/** Phone: the Products page's list with pictures, under category headings. */
function PricePhoneList({ groups, words }: { groups: PriceGroup[]; words: PriceListWords }) {
  return (
    <div className="md:hidden">
      {groups.map((g) => (
        <section key={g.categoryId} aria-label={g.categoryName} className="mt-2">
          <h3 className="border-b border-divider pt-2 pb-1.5 text-body-sm font-semibold text-green">
            {g.categoryName} <span className="text-caption font-normal text-text-muted">({g.rows.length})</span>
          </h3>
          <ul>
            {g.rows.map((r) => {
              const discount = discountText(r);
              const deals = dealTexts(r.qtyPrices, { for: words.dealFor });
              return (
                <li key={r.variantId} className="flex min-h-16 items-center gap-3 border-b border-divider py-2.5 last:border-b-0">
                  <Photo url={r.photoUrl} size="size-11" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body-sm font-semibold">{r.productName} · {r.size ?? words.oneSize}</span>
                    <span className="block truncate text-caption text-text-muted">
                      {r.variantCode}
                      {r.brandName && ` · ${r.brandName}`}
                    </span>
                    <span className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                      <span className="text-body-sm font-semibold">{rs(r.price)}</span>
                      <span className="text-caption text-text-muted">{fill(words.mrpIs, { price: rs(r.mrp) })}</span>
                      {discount && <span className="text-caption font-medium text-good">{fill(words.discountIs, { amount: discount })}</span>}
                    </span>
                    {deals.length > 0 && <span className="block text-caption text-green">{deals.join(", ")}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
