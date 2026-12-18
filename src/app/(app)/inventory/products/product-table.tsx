"use client";

import { ChevronRight, CircleCheck, Clock, ImageOff, Package, Pencil, Search, SearchX } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { nameKey } from "@/lib/catalog-rules";
import { formatRs } from "@/lib/format";
import { fill, type Messages } from "@/lib/i18n";
import { paisaToRs } from "@/lib/product-rules";
import type { ListedProduct } from "@/lib/products";
import { EmptyState } from "@/components/visual";

// The Product List (T9), with the mockup's columns and each product's photo.
// On the Products page (T10) it is the "List" view, searched from the card's
// header (`query`); on the Categories page it has its own search box. Stock
// (T13) is all sizes on hand at the warehouse; "—" for people who can't see stock.


type Text = Messages["catalog"];

export function priceText(p: ListedProduct, text: Text): string {
  if (p.low === null || p.high === null) return text.noPrice;
  return p.low === p.high ? formatRs(paisaToRs(p.low)) : `${formatRs(paisaToRs(p.low))} – ${formatRs(paisaToRs(p.high))}`;
}

export function Status({ p, text }: { p: ListedProduct; text: Text }) {
  const priced = p.low !== null;
  const Icon = priced ? CircleCheck : Clock;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-caption whitespace-nowrap ${priced ? "bg-good-bg text-good" : "bg-warning-bg text-warning"}`}>
      <Icon size={14} strokeWidth={2} aria-hidden="true" />
      {priced ? text.priced : text.noPrice}
    </span>
  );
}

/** `contain`: the whole photo on white (the grid's cards), instead of a filled square. */
export function Photo({ url, size, contain = false }: { url: string | null; size: string; contain?: boolean }) {
  if (url) {
    // Our own small public file (≤800px WebP); a plain lazy img is enough.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" loading="lazy" decoding="async" className={`${size} shrink-0 rounded-control ${contain ? "bg-surface object-contain" : "bg-green-tint object-cover"}`} />;
  }
  return (
    <span aria-hidden="true" className={`${size} flex shrink-0 items-center justify-center rounded-control bg-green-tint text-green`}>
      <ImageOff size={18} strokeWidth={1.5} />
    </span>
  );
}

/** Products whose name, code or brand has the typed text. */
export function searchProducts(products: ListedProduct[], query: string): ListedProduct[] {
  const key = nameKey(query);
  return key ? products.filter((p) => [p.name, p.code, p.brandName ?? ""].some((v) => nameKey(v).includes(key))) : products;
}

export function ProductTable({ products, text, searchLabel, query: outside }: {
  products: ListedProduct[]; text: Text; searchLabel: string;
  /** The search text when the box is somewhere else on the page. */
  query?: string;
}) {
  const [own, setOwn] = useState("");
  const shown = searchProducts(products, outside ?? own);

  return (
    <>
      {products.length > 0 && outside === undefined && (
        <div className="mt-2.5 flex h-10 max-w-md items-center gap-2 rounded-full border border-divider px-3">
          <Search size={18} strokeWidth={1.9} aria-hidden="true" className="text-text-muted" />
          <input
            type="search"
            aria-label={searchLabel}
            placeholder={searchLabel}
            value={own}
            onChange={(event) => setOwn(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-body-sm outline-none"
          />
        </div>
      )}

      {products.length === 0 ? (
        <EmptyState icon={Package}>{text.noProducts}</EmptyState>
      ) : shown.length === 0 ? (
        <EmptyState icon={SearchX}>{text.noProductMatch}</EmptyState>
      ) : (
        <>
          {/* Laptop and tablet: the mockup's table. */}
          <div className="mt-2.5 overflow-x-auto max-md:hidden">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
                  <th className="px-3.5 py-2">{text.colImage}</th>
                  <th className="px-2.5 py-2">{text.colProduct}</th>
                  <th className="px-2.5 py-2">{text.colCategory}</th>
                  <th className="px-2.5 py-2 text-right">{text.colStock}</th>
                  <th className="px-2.5 py-2 text-right">{text.colPrice}</th>
                  <th className="px-2.5 py-2">{text.colStatus}</th>
                  <th className="px-2.5 py-2">{text.colAction}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => (
                  <tr key={p.id} className="border-b border-divider text-body-sm last:border-b-0">
                    <td className="px-3.5 py-2"><Photo url={p.photoUrl} size="size-10" /></td>
                    <td className="px-2.5 py-2">
                      <Link href={`/inventory/products/${p.id}`} className="font-medium hover:text-green hover:underline">{p.name}</Link>
                      <span className="block text-caption text-text-muted">
                        {p.code}
                        {p.brandName && ` · ${p.brandName}`}
                        {" · "}
                        {p.sizeCount === 1 ? text.oneSize : fill(text.sizesCount, { count: p.sizeCount })}
                      </span>
                    </td>
                    <td className="px-2.5 py-2">{p.categoryName}</td>
                    <td className="px-2.5 py-2 text-right">
                      {p.stock === null ? (
                        <span className="text-text-muted">—</span>
                      ) : (
                        <span className={`font-semibold ${p.stock > 0 ? "" : "text-danger"}`}>{p.stock.toLocaleString("en-IN")}</span>
                      )}
                    </td>
                    <td className="px-2.5 py-2 text-right whitespace-nowrap">{priceText(p, text)}</td>
                    <td className="px-2.5 py-2"><Status p={p} text={text} /></td>
                    <td className="px-2.5 py-2">
                      <Link
                        href={`/inventory/products/${p.id}`}
                        aria-label={fill(text.edit, { name: p.name })}
                        title={fill(text.edit, { name: p.name })}
                        className="flex size-9 items-center justify-center rounded-control text-green hover:bg-green-tint"
                      >
                        <Pencil size={17} strokeWidth={1.9} aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone: list cards (DESIGN-SYSTEM.md section 8). */}
          <ul className="mt-2 md:hidden">
            {shown.map((p) => (
              <li key={p.id} className="border-b border-divider last:border-b-0">
                <Link href={`/inventory/products/${p.id}`} className="flex min-h-16 items-center gap-3 py-2.5">
                  <Photo url={p.photoUrl} size="size-11" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body-sm font-semibold">{p.name}</span>
                    <span className="block truncate text-caption text-text-muted">
                      {p.code} · {p.categoryName}
                      {p.stock !== null && ` · ${text.colStock}: ${p.stock.toLocaleString("en-IN")}`}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-2">
                      <span className="text-body-sm font-medium">{priceText(p, text)}</span>
                      {p.low === null && <Status p={p} text={text} />}
                    </span>
                  </span>
                  <ChevronRight size={18} strokeWidth={1.9} aria-hidden="true" className="text-text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
