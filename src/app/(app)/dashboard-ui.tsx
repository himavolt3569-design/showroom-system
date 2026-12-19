import { Banknote, CalendarClock, ClipboardCheck, Inbox, type LucideIcon, PackageMinus, ShoppingBag, Store, TrendingUp, TriangleAlert, Truck, Wallet } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Photo } from "@/app/(app)/inventory/products/product-table";
import { Panel } from "@/app/(app)/sales/dashboard-ui";
import { rs } from "@/app/(app)/sales/sale-ui";
import { ExpiryBadge } from "@/components/expiry-badge";
import type { ProductProfit } from "@/lib/dashboard";
import type { ExpiryState } from "@/lib/expiry";
import { fill, type Messages } from "@/lib/i18n";
import { pctLabel } from "@/lib/receipt-rules";
import type { TopItem } from "@/lib/sales";
import { EmptyState, Person, SplitBar } from "@/components/visual";

// The Super Admin dashboard's own boxes (T20), copying project/Main.dc.html.
// The mockup's sales chart and recent transactions are the Sales Dashboard's
// (sales/dashboard-ui.tsx). Its three banners hold real boxes instead, as
// T24 did with its banner (developer's OK, 2026-12-11): Top Products by
// Profit, Expiring Soon and Needs Your OK. No hooks: the page is a server page.

type Text = Messages["dashboard"];

/**
 * One row of boxes: the mockup's widths (`className`) when all `full` boxes
 * show; fewer boxes (what a staff member may see) share the row evenly. Each
 * box sits in its own cell, so the Sales Dashboard parts' own spans don't apply.
 */
export function BoxRow({ boxes, full, className }: { boxes: ReactNode[]; full: number; className: string }) {
  const shown = boxes.filter(Boolean);
  if (!shown.length) return null;
  const cols = shown.length === full ? className : shown.length === 2 ? "md:grid-cols-2" : "";
  return (
    <div className={`mt-4 grid grid-cols-1 gap-3.5 ${cols}`}>
      {shown.map((box, i) => <div key={i} className="min-w-0 [&>section]:h-full">{box}</div>)}
    </div>
  );
}

const Empty = ({ text }: { text: string }) => <EmptyState icon={Inbox}>{text}</EmptyState>;

/** A rise or fall with an arrow and words, never colour alone. */
function Growth({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="text-text-muted">—</span>;
  const up = pct >= 0;
  return <span className={`font-semibold whitespace-nowrap ${up ? "text-good" : "text-danger"}`}>{up ? "↑" : "↓"} {pctLabel(Math.abs(pct))}</span>;
}

// ---------------------------------------------------------------- Top Products by Profit (Prem Sir only)

export function ProfitTable({ items, noCost, text }: { items: ProductProfit[]; noCost: number; text: Text }) {
  return (
    <Panel icon={TrendingUp} title={text.profitTitle}>
      {items.length === 0 ? <Empty text={text.noProfit} /> : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-surface-muted text-[12.5px] font-semibold whitespace-nowrap">
                <th className="w-8 px-2.5 py-2">#</th>
                <th className="px-2.5 py-2">{text.colProduct}</th>
                <th className="px-2.5 py-2 text-right max-sm:hidden">{text.colSold}</th>
                <th className="px-2.5 py-2 text-right">{text.colProfit}</th>
                <th className="px-2.5 py-2 text-right">{text.colOnCost}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p, i) => (
                <tr key={p.productId} className="border-t border-divider text-[13px]">
                  <td className="px-2.5 py-1.5 font-semibold text-text-muted">{i + 1}</td>
                  <td className="px-2.5 py-1.5">
                    <span className="flex items-center gap-2.5">
                      <Photo url={p.photoUrl} size="size-9" contain />
                      <Link href={`/inventory/products/${p.productId}`} className="line-clamp-2 font-medium break-words hover:text-green hover:underline">{p.productName}</Link>
                    </span>
                  </td>
                  <td className="px-2.5 py-1.5 text-right whitespace-nowrap max-sm:hidden">
                    {rs(p.sales)}
                    <span className="block text-caption text-text-muted">× {p.qty.toLocaleString("en-IN")}</span>
                  </td>
                  <td className={`px-2.5 py-1.5 text-right font-semibold whitespace-nowrap ${p.profit < 0 ? "text-danger" : ""}`}>{rs(p.profit)}</td>
                  <td className="px-2.5 py-1.5 text-right"><Growth pct={p.pct} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-caption text-text-muted">
        {text.profitNote}
        {noCost > 0 && <> {fill(text.noCostNote, { count: noCost })}</>}
      </p>
    </Panel>
  );
}

// ---------------------------------------------------------------- Branch Performance

export function PlacesTable({ rows, period, link, text }: {
  rows: { id: string; name: string; total: number; growth: number | null }[]; period: string;
  link?: { href: string; label: string }; text: Text;
}) {
  return (
    <Panel icon={Store} title={text.placesTitle} link={link}>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-surface-muted text-[12.5px] font-semibold whitespace-nowrap">
              <th className="w-8 px-2.5 py-2">#</th>
              <th className="px-2.5 py-2">{text.colPlace}</th>
              <th className="px-2.5 py-2 text-right">{fill(text.colSales, { period })}</th>
              <th className="px-2.5 py-2 text-right">{text.colGrowth}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className="border-t border-divider text-[13px]">
                <td className="px-2.5 py-2 font-semibold text-text-muted">{i + 1}</td>
                <td className="px-2.5 py-2 font-medium">{r.name}</td>
                <td className="px-2.5 py-2 text-right font-semibold whitespace-nowrap">{rs(r.total)}</td>
                <td className="px-2.5 py-2 text-right"><Growth pct={r.growth} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------------- Top Selling Products (the mockup's tiles)

export function TopTiles({ items, oneSize, link, emptyText, text }: { items: TopItem[]; oneSize: string; link?: { href: string; label: string }; emptyText: string; text: Text }) {
  return (
    <Panel icon={ShoppingBag} title={text.topTitle} link={link}>
      {items.length === 0 ? <Empty text={emptyText} /> : (
        <ol className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
          {items.map((t) => (
            <li key={t.variantId} className="min-w-0 rounded-control border border-divider px-1 pt-1.5 pb-2 text-center">
              <Link href={`/inventory/products/${t.productId}`} className="group block">
                <span className="flex justify-center"><Photo url={t.photoUrl} size="size-14" contain /></span>
                <span className="mt-1 line-clamp-2 text-[12.5px] leading-snug font-medium break-words group-hover:text-green group-hover:underline">
                  {t.productName} · {t.size ?? oneSize}
                </span>
                <span className="block text-[13px] font-semibold text-green">{rs(t.amount)}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- Inventory Alerts

export type StockAlertRow = { variantId: string; productId: string; name: string; photoUrl: string | null; onHand: number; state: "low" | "out" };

export function StockAlerts({ rows, link, text }: { rows: StockAlertRow[]; link: { href: string; label: string }; text: Text }) {
  return (
    <Panel icon={TriangleAlert} title={text.stockAlerts} link={link}>
      {rows.length === 0 ? <Empty text={text.noStockAlerts} /> : (
        <ul className="mt-1.5 divide-y divide-divider">
          {rows.map((r) => (
            <li key={r.variantId} className="flex items-center gap-3 py-2">
              <Photo url={r.photoUrl} size="size-10" contain />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body-sm font-medium">{r.name}</span>
                <span className={`block text-caption font-medium ${r.state === "out" ? "text-danger" : "text-warning"}`}>
                  {r.state === "out" ? text.outOfStock : fill(text.lowLeft, { qty: r.onHand.toLocaleString("en-IN") })}
                </span>
              </span>
              <Link
                href={`/inventory/products/${r.productId}`}
                className="inline-flex h-9 shrink-0 items-center rounded-control border border-green px-3 text-[13px] font-semibold text-green hover:bg-green-tint"
              >
                {r.state === "out" ? text.check : text.reorder}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- Expiring Soon (where the mockup has "New Arrivals")

export type ExpiringRow = { id: string; productId: string; name: string; batchNo: string; photoUrl: string | null; state: ExpiryState; daysLeft: number };

export function ExpiringList({ rows, link, text, expiryText }: { rows: ExpiringRow[]; link: { href: string; label: string }; text: Text; expiryText: Messages["expiry"] }) {
  return (
    <Panel icon={CalendarClock} title={text.expiring} link={link}>
      {rows.length === 0 ? <Empty text={text.noExpiring} /> : (
        <ul className="mt-1.5 divide-y divide-divider">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2">
              <Photo url={r.photoUrl} size="size-10" contain />
              <span className="min-w-0 flex-1">
                <Link href={`/inventory/products/${r.productId}`} className="block truncate text-body-sm font-medium hover:text-green hover:underline">{r.name}</Link>
                <span className="block truncate text-caption text-text-muted">{r.batchNo}</span>
              </span>
              <ExpiryBadge state={r.state} daysLeft={r.daysLeft} text={expiryText} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- Needs Your OK (where the mockup has its last banner)

export type WaitingItem = { key: string; icon: LucideIcon; label: string; value: string; href: string };

export const WAITING_ICONS = { writeOffs: PackageMinus, counts: ClipboardCheck, toPay: Truck } as const;

export function WaitingBox({ items, text }: { items: WaitingItem[]; text: Text }) {
  const any = items.some((i) => i.value !== "0");
  return (
    <Panel icon={ClipboardCheck} title={text.waiting}>
      {!any && <Empty text={text.nothingWaiting} />}
      <ul className="mt-2 flex flex-col gap-2">
        {items.map(({ key, icon: Icon, label, value, href }) => (
          <li key={key}>
            <Link href={href} className="flex items-center gap-3 rounded-control bg-surface-muted px-3 py-2.5 hover:bg-green-tint">
              <Icon size={20} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-green" />
              <span className="min-w-0 flex-1 text-body-sm font-medium">{label}</span>
              <span className="text-body font-bold whitespace-nowrap">{value}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

// ---------------------------------------------------------------- D1: Money to collect, Cash with agents

/** Shops owe, split by how late, and the 5 shops that owe most (each opens its page). */
export function MoneyToCollect({ shops, text, lateText }: {
  shops: { id: string; name: string | null; owed: number; groups: readonly number[] }[];
  text: Text; lateText: { notLate: string; late1: string; late2: string; late3: string };
}) {
  const sum = (i: number) => shops.reduce((s, x) => s + x.groups[i], 0);
  return (
    <Panel icon={Wallet} title={text.collectTitle} link={{ href: "/reports/shops-owe", label: text.viewAll }}>
      {shops.length === 0 ? <Empty text={text.collectNone} /> : (
        <>
          <div className="mt-3">
            <SplitBar parts={[
              { label: lateText.notLate, value: sum(0), tone: "green", text: rs(sum(0)) },
              { label: lateText.late1, value: sum(1), tone: "orange", text: rs(sum(1)) },
              { label: lateText.late2, value: sum(2), tone: "sand", text: rs(sum(2)) },
              { label: lateText.late3, value: sum(3), tone: "red", text: rs(sum(3)) },
            ]} />
          </div>
          <ul className="mt-3">
            {shops.slice(0, 5).map((s) => (
              <li key={s.id}>
                <Link href={`/branches/${s.id}`} className="flex min-h-11 items-center gap-3 border-t border-divider py-1.5 text-charcoal hover:text-green">
                  <Person name={s.name ?? "—"} />
                  <span className="ml-auto text-right text-body-sm whitespace-nowrap">
                    <b className="block">{rs(s.owed)}</b>
                    {s.groups[3] > 0 && <span className="text-caption font-semibold text-danger">{fill(text.collectLate, { amount: rs(s.groups[3]) })}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}

/** Each agent holding cash: how much, and for how many days (red after the warn days). Opens Agent money. */
export function CashWithAgents({ agents, warnDays, text }: {
  agents: { agentId: string; name: string; holds: number; days: number }[]; warnDays: number; text: Text;
}) {
  const holding = agents.filter((a) => a.holds > 0).sort((a, b) => b.holds - a.holds);
  return (
    <Panel icon={Banknote} title={text.agentsTitle} link={{ href: "/agent-money", label: text.viewAll }}>
      {holding.length === 0 ? <Empty text={text.agentsNone} /> : (
        <ul className="mt-2">
          {holding.slice(0, 5).map((a) => (
            <li key={a.agentId}>
              <Link href={`/agent-money/${a.agentId}`} className="flex min-h-11 items-center gap-3 border-t border-divider py-1.5 text-charcoal hover:text-green">
                <Person name={a.name} />
                <span className="ml-auto text-right text-body-sm whitespace-nowrap">
                  <b className="block">{rs(a.holds)}</b>
                  <span className={`text-caption ${a.days > warnDays ? "font-semibold text-danger" : "text-text-muted"}`}>{fill(text.agentsDays, { days: a.days })}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
