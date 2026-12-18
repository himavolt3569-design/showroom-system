"use client";

import { ChevronRight, Search, Store } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Select, type SelectOption } from "@/components/select";
import { useSearchText } from "@/lib/use-search-text";
import { nameKey } from "@/lib/catalog-rules";
import { fill, type Messages } from "@/lib/i18n";
import type { ShopMoney } from "@/lib/shop-bill-rules";
import type { Shop } from "@/lib/shops";
import { rs, SupplierPhoto } from "../suppliers/supplier-ui";
import { KindLabel, ShopStatus } from "./shop-ui";
import { EmptyState } from "@/components/visual";

// The Branches page's list (T28), searched here in the browser. A table on a
// laptop, rows on a phone, as the Suppliers page. With `balances` (people
// who may see shops' money, T37) it shows what each external shop owes us.
// Each external shop shows its agent; `agentFilter` (the office, T46) picks
// one agent's shops, or those with none, as ?agent=<id>|none.

const shopHref = (id: string) => `/branches/${id}`;

export function ShopList({ shops, balances, title, empty, text, agentText, agentFilter }: {
  shops: Shop[]; balances: Record<string, ShopMoney> | null; title: string; empty: string; text: Messages["branches"];
  agentText: Messages["agents"]; agentFilter: { value: string; options: SelectOption[] } | null;
}) {
  const router = useRouter();
  const [query, setQuery] = useSearchText();
  const agentOf = (s: Shop) => s.agentName && fill(agentText.agentOf, { name: s.agentName });
  const pickAgent = (value: string) => {
    const params = new URLSearchParams(window.location.search);
    if (value) params.set("agent", value);
    else params.delete("agent");
    const next = params.toString();
    router.push(`/branches${next ? `?${next}` : ""}`);
  };
  const key = nameKey(query);
  const shown = key ? shops.filter((s) => [s.name, s.contactName ?? "", s.phone ?? ""].some((v) => nameKey(v).includes(key))) : shops;

  return (
    <section aria-labelledby="shop-list" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="shop-list" className="text-heading">{title}</h2>
        {agentFilter && (
          <div className="flex items-center gap-2 max-sm:w-full sm:ml-auto">
            <label htmlFor="agent-filter" className="text-body-sm text-text-muted">{agentText.filterLabel}</label>
            <Select id="agent-filter" size="sm" className="min-w-0 flex-1 sm:w-52" value={agentFilter.value} onChange={pickAgent} options={agentFilter.options} />
          </div>
        )}
        {shops.length > 0 && (
          <div className="flex h-10 w-full items-center gap-2 rounded-full border border-divider px-3 sm:w-72">
            <Search size={18} strokeWidth={1.9} aria-hidden="true" className="text-text-muted" />
            <input type="search" aria-label={text.search} placeholder={text.search} value={query}
              onChange={(e) => setQuery(e.target.value)} className="min-w-0 flex-1 bg-transparent text-body-sm outline-none" />
          </div>
        )}
      </div>

      {shown.length === 0 ? (
        <EmptyState icon={Store}>{shops.length === 0 ? empty : text.noMatch}</EmptyState>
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
                  {balances && <th className="px-2.5 py-2 text-right">{text.colOwes}</th>}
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
                          {agentOf(s) && <span className="block text-caption text-text-muted">{agentOf(s)}</span>}
                        </span>
                      </span>
                    </td>
                    <td className="px-2.5 py-2"><KindLabel kind={s.kind} text={text} /></td>
                    <td className="px-2.5 py-2">{s.contactName ?? "—"}</td>
                    <td className="px-2.5 py-2 whitespace-nowrap">{s.phone ?? "—"}</td>
                    {balances && <td className="px-2.5 py-2 text-right"><Owes money={s.kind === "external" ? balances[s.id] : undefined} text={text} /></td>}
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
                    {agentOf(s) && <span className="block truncate text-caption text-text-muted">{agentOf(s)}</span>}
                  </span>
                  {balances ? <span className="text-right text-body-sm"><Owes money={s.kind === "external" ? balances[s.id] : undefined} text={text} /></span> : <ShopStatus active={s.active} text={text} />}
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

/** "Rs 7,500" with "Rs 3,000 late" in red, or "Rs 0" with "We owe Rs 2,000"; "—" for a showroom. */
function Owes({ money, text }: { money: ShopMoney | undefined; text: Messages["branches"] }) {
  if (!money) return <span className="text-text-muted">—</span>;
  return (
    <span className="whitespace-nowrap">
      <b className={money.owes > 0 ? "font-semibold" : "font-normal"}>{rs(money.owes)}</b>
      {money.late > 0 && <span className="block text-caption text-danger">{fill(text.lateAmount, { amount: rs(money.late) })}</span>}
      {money.account > 0 && <span className="block text-caption text-info">{fill(text.weOweAmount, { amount: rs(money.account) })}</span>}
    </span>
  );
}
