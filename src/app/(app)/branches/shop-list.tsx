"use client";

import { ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { nameKey } from "@/lib/catalog-rules";
import { fill, type Messages } from "@/lib/i18n";
import type { Shop } from "@/lib/shops";
import { SupplierPhoto } from "../suppliers/supplier-ui";
import { KindLabel, ShopStatus } from "./shop-ui";

// The Branches page's list (T28), searched here in the browser. A table on a
// laptop, rows on a phone, as the Suppliers page.

// T29 opens the branch's own page instead.
const shopHref = (id: string) => `/branches/${id}/edit`;

export function ShopList({ shops, title, empty, text }: { shops: Shop[]; title: string; empty: string; text: Messages["branches"] }) {
  const [query, setQuery] = useState("");
  const key = nameKey(query);
  const shown = key ? shops.filter((s) => [s.name, s.contactName ?? "", s.phone ?? ""].some((v) => nameKey(v).includes(key))) : shops;

  return (
    <section aria-labelledby="shop-list" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="shop-list" className="text-heading">{title}</h2>
        {shops.length > 0 && (
          <div className="flex h-10 w-full items-center gap-2 rounded-full border border-divider px-3 sm:w-72">
            <Search size={18} strokeWidth={1.9} aria-hidden="true" className="text-text-muted" />
            <input type="search" aria-label={text.search} placeholder={text.search} value={query}
              onChange={(e) => setQuery(e.target.value)} className="min-w-0 flex-1 bg-transparent text-body-sm outline-none" />
          </div>
        )}
      </div>

      {shown.length === 0 ? (
        <p className="mt-3 text-body-sm text-text-muted">{shops.length === 0 ? empty : text.noMatch}</p>
      ) : (
        <>
          <div className="mt-2.5 overflow-x-auto max-md:hidden">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
                  <th className="px-3.5 py-2">{text.colName}</th>
                  <th className="px-2.5 py-2">{text.colKind}</th>
                  <th className="px-2.5 py-2">{text.colContact}</th>
                  <th className="px-2.5 py-2">{text.colPhone}</th>
                  <th className="px-2.5 py-2">{text.colStatus}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s) => (
                  <tr key={s.id} className="border-b border-divider text-body-sm last:border-b-0">
                    <td className="px-3.5 py-2">
                      <span className="flex items-center gap-3">
                        <SupplierPhoto name={s.name} url={s.photoUrl} />
                        <span>
                          <Link href={shopHref(s.id)} className={`font-medium hover:text-green hover:underline ${s.active ? "" : "text-text-muted"}`}>{s.name}</Link>
                          {s.address && <span className="block text-caption text-text-muted">{s.address}</span>}
                        </span>
                      </span>
                    </td>
                    <td className="px-2.5 py-2"><KindLabel kind={s.kind} text={text} /></td>
                    <td className="px-2.5 py-2">{s.contactName ?? "—"}</td>
                    <td className="px-2.5 py-2 whitespace-nowrap">{s.phone ?? "—"}</td>
                    <td className="px-2.5 py-2"><ShopStatus active={s.active} text={text} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="mt-2 md:hidden">
            {shown.map((s) => (
              <li key={s.id} className="border-b border-divider last:border-b-0">
                <Link href={shopHref(s.id)} aria-label={fill(text.open, { name: s.name })} className="flex min-h-16 items-center gap-3 py-2.5">
                  <SupplierPhoto name={s.name} url={s.photoUrl} />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-body-sm font-semibold ${s.active ? "" : "text-text-muted"}`}>{s.name}</span>
                    <span className="block text-caption text-text-muted"><KindLabel kind={s.kind} text={text} /></span>
                    <span className="block text-caption text-text-muted">{s.phone ?? "—"}</span>
                  </span>
                  <ShopStatus active={s.active} text={text} />
                  <ChevronRight size={18} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
