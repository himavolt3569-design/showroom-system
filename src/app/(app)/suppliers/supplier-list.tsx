"use client";

import { ChevronRight, Search, Truck } from "lucide-react";
import Link from "next/link";
import { useSearchText } from "@/lib/use-search-text";
import { nameKey } from "@/lib/catalog-rules";
import { fill, type Messages } from "@/lib/i18n";
import type { Supplier } from "@/lib/purchases";
import { BalanceText, SupplierPhoto } from "./supplier-ui";
import { EmptyState } from "@/components/visual";

// The Suppliers page's list (T15), searched here in the browser. A table on a
// laptop, list cards on a phone, as the Stock page.

type Text = Messages["suppliers"];

export function SupplierList({ suppliers, title, empty, text }: { suppliers: Supplier[]; title: string; empty: string; text: Text }) {
  const [query, setQuery] = useSearchText();
  const key = nameKey(query);
  const shown = key
    ? suppliers.filter((s) => [s.name, s.phone ?? "", s.panVat ?? "", s.contactName ?? "", s.address ?? ""].some((v) => nameKey(v).includes(key)))
    : suppliers;

  return (
    <section aria-labelledby="supplier-list" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="supplier-list" className="text-heading">{title}</h2>
        {suppliers.length > 0 && (
          <div className="flex h-10 w-full max-w-xs items-center gap-2 rounded-full border border-divider px-3 sm:w-72">
            <Search size={18} strokeWidth={1.9} aria-hidden="true" className="text-text-muted" />
            <input type="search" aria-label={text.search} placeholder={text.search} value={query}
              onChange={(e) => setQuery(e.target.value)} className="min-w-0 flex-1 bg-transparent text-body-sm outline-none" />
          </div>
        )}
      </div>

      {suppliers.length === 0 ? (
        <EmptyState icon={Truck}>{empty}</EmptyState>
      ) : shown.length === 0 ? (
        <p className="mt-3 text-body-sm text-text-muted">{text.noMatch}</p>
      ) : (
        <>
          <div className="mt-2.5 overflow-x-auto max-md:hidden">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
                  <th className="px-3.5 py-2">{text.colName}</th>
                  <th className="px-2.5 py-2">{text.colContact}</th>
                  <th className="px-2.5 py-2">{text.colPhone}</th>
                  <th className="px-2.5 py-2">{text.panVat}</th>
                  <th className="px-2.5 py-2 text-right">{text.colBalance}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s) => (
                  <tr key={s.id} className="border-b border-divider text-body-sm last:border-b-0">
                    <td className="px-3.5 py-2">
                      <span className="flex items-center gap-3">
                        <SupplierPhoto name={s.name} url={s.photoUrl} />
                        <span>
                          <Link href={`/suppliers/${s.id}`} className="font-medium hover:text-green hover:underline">{s.name}</Link>
                          {s.address && <span className="block text-caption text-text-muted">{s.address}</span>}
                        </span>
                      </span>
                    </td>
                    <td className="px-2.5 py-2">{s.contactName ?? "—"}</td>
                    <td className="px-2.5 py-2 whitespace-nowrap">{s.phone ?? "—"}</td>
                    <td className="px-2.5 py-2">{s.panVat ?? "—"}</td>
                    <td className="px-2.5 py-2 text-right"><BalanceText paisa={s.balance} text={text} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="mt-2 md:hidden">
            {shown.map((s) => (
              <li key={s.id} className="border-b border-divider last:border-b-0">
                <Link href={`/suppliers/${s.id}`} aria-label={fill(text.open, { name: s.name })} className="flex min-h-16 items-center gap-3 py-2.5">
                  <SupplierPhoto name={s.name} url={s.photoUrl} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body-sm font-semibold">{s.name}</span>
                    <span className="block truncate text-caption text-text-muted">{[s.contactName, s.phone].filter(Boolean).join(" · ") || "—"}</span>
                    <span className="mt-0.5 block text-body-sm"><BalanceText paisa={s.balance} text={text} /></span>
                  </span>
                  <ChevronRight size={18} strokeWidth={1.9} aria-hidden="true" className="text-text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
