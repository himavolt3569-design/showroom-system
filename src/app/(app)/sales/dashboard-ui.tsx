import { ArrowRight, Banknote, ChartColumn, FileCheck, Landmark, ReceiptText, RefreshCw, ShoppingBag, Smartphone, Store, UsersRound, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Photo } from "@/app/(app)/inventory/products/product-table";
import { StatePill } from "@/components/bill-state";
import { ItemSummary } from "@/components/item-preview";
import { axisRs, niceTop, type Slice, type TrendPoint } from "@/lib/dashboard-rules";
import { formatDayShort, type Dates } from "@/lib/dates";
import { fill, type Messages } from "@/lib/i18n";
import { nepalDate } from "@/lib/nepali-date";
import { nepalTime, pctLabel } from "@/lib/receipt-rules";
import type { SaleRow, TopItem } from "@/lib/sales";
import type { ShopMethod } from "@/lib/shop-bill-rules";
import { rs } from "./sale-ui";

// The Sales Dashboard's panels (T24), copying project/SalesDashboard.dc.html:
// Sales Overview (line chart), Sales by Product Category (donut), Top Selling
// Products, Sales by Person (bars; Sales by Place for one person), Recent
// Sales Transactions, and Payment Methods where the mockup has its "Grow your
// business" banner (developer's OK, 2026-12-10). No hooks: server pages use them.

type Text = Messages["salesDashboard"];

/** A white panel with the mockup's heading row: icon, title, and a link or legend on the right. */
export function Panel({ icon: Icon, title, link, aside, className = "", children }: {
  icon: LucideIcon; title: string; link?: { href: string; label: string }; aside?: ReactNode; className?: string; children: ReactNode;
}) {
  return (
    <section aria-label={title} className={`min-w-0 rounded-card bg-surface px-4 py-3.5 shadow-card md:px-4.5 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-body font-semibold">
          <Icon size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
          {title}
        </h2>
        {link && (
          <Link href={link.href} className="inline-flex items-center gap-1 text-[13px] font-medium whitespace-nowrap text-green hover:underline">
            {link.label}
            <ArrowRight size={15} strokeWidth={1.9} aria-hidden="true" />
          </Link>
        )}
        {aside}
      </div>
      {children}
    </section>
  );
}

const Empty = ({ text }: { text: string }) => <p className="mt-3 text-body-sm text-text-muted">{text}</p>;

// ---------------------------------------------------------------- Sales Overview

/** The mockup's line chart: sales (green, with a soft area) and, for Prem Sir, profit (tangerine). */
export function SalesChart({ points, title, label, text }: { points: TrendPoint[]; title: string; label: string; text: Text }) {
  const withProfit = points.some((p) => p.profit !== null);
  const legend = (
    <div className="flex gap-4 text-caption">
      <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-full bg-green" />{text.legendSales}</span>
      {withProfit && <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-full bg-tangerine" />{text.legendProfit}</span>}
    </div>
  );
  const done = points.filter((p) => p.total !== null);
  if (!done.some((p) => (p.total ?? 0) > 0)) {
    return <Panel icon={ChartColumn} title={title} aside={legend} className="md:col-span-2 2xl:col-span-1"><Empty text={text.noSales} /></Panel>;
  }
  const x0 = 46, x1 = 548, y0 = 14, y1 = 206;
  const top = niceTop(Math.max(...done.map((p) => Math.max(p.total ?? 0, p.profit ?? 0))));
  const low = Math.min(0, ...done.map((p) => p.profit ?? 0));
  const span = top - low;
  const x = (i: number) => (points.length === 1 ? (x0 + x1) / 2 : x0 + (i * (x1 - x0)) / (points.length - 1));
  const y = (v: number) => y1 - ((v - low) / span) * (y1 - y0);
  const every = Math.ceil(points.length / 12);
  const line = (pick: (p: TrendPoint) => number | null) =>
    points.flatMap((p, i) => (pick(p) === null ? [] : [`${x(i).toFixed(1)},${y(pick(p)!).toFixed(1)}`])).join(" ");
  const salesLine = line((p) => p.total);
  const lastIndex = points.findLastIndex((p) => p.total !== null);
  const area = `M${x(0).toFixed(1)} ${y(Math.max(0, low)).toFixed(1)} L${salesLine.replaceAll(" ", " L").replaceAll(",", " ")} L${x(lastIndex).toFixed(1)} ${y(Math.max(0, low)).toFixed(1)}Z`;
  const dots = points.length <= 31;
  const last = points[lastIndex];
  const pill = rs(last.total ?? 0);
  const pillW = pill.length * 7.6 + 18;
  const pillX = Math.min(Math.max(x(lastIndex) - pillW / 2, x0), x1 - pillW);
  // Above the last point, or below it when it is at the top (never over the dot).
  const pillY = y(last.total ?? 0) - 38 >= 0 ? y(last.total ?? 0) - 38 : y(last.total ?? 0) + 12;
  return (
    <Panel icon={ChartColumn} title={title} aside={legend} className="md:col-span-2 2xl:col-span-1">
      <svg viewBox="0 0 560 240" role="img" aria-label={label} className="mt-2 block h-auto max-h-72 w-full">
        <title>{done.map((p) => `${p.label}: ${rs(p.total ?? 0)}${p.profit !== null ? `, ${text.legendProfit} ${rs(p.profit)}` : ""}`).join("; ")}</title>
        {[0, 1, 2, 3, 4].map((i) => {
          const v = low + (span / 4) * i;
          return (
            <g key={i}>
              <line x1={x0} x2={x1} y1={y(v)} y2={y(v)} className="stroke-divider" />
              <text x={x0 - 8} y={y(v) + 4} fontSize="12" textAnchor="end" className="fill-text-muted">{axisRs(v)}</text>
            </g>
          );
        })}
        {points.map((p, i) => (i % every === 0 || i === points.length - 1) && (
          <text key={i} x={x(i)} y={228} fontSize="12" textAnchor="middle" className="fill-charcoal">{p.label}</text>
        ))}
        <path d={area} className="fill-green" opacity={0.13} />
        <polyline points={salesLine} fill="none" strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" className="stroke-green" />
        {dots && points.map((p, i) => p.total !== null && <circle key={i} cx={x(i)} cy={y(p.total)} r={3.6} strokeWidth={1.5} className="fill-green stroke-white" />)}
        {withProfit && (
          <>
            <polyline points={line((p) => p.profit)} fill="none" strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" className="stroke-tangerine" />
            {dots && points.map((p, i) => p.profit !== null && <circle key={i} cx={x(i)} cy={y(p.profit)} r={3.6} strokeWidth={1.5} className="fill-tangerine stroke-white" />)}
          </>
        )}
        <rect x={pillX} y={pillY} width={pillW} height={26} rx={8} className="fill-green" />
        <text x={pillX + pillW / 2} y={pillY + 18} fontSize="13" fontWeight="600" textAnchor="middle" className="fill-white">{pill}</text>
        <circle cx={x(lastIndex)} cy={y(last.total ?? 0)} r={5.5} strokeWidth={3} className="fill-white stroke-green" />
      </svg>
    </Panel>
  );
}

// ---------------------------------------------------------------- Sales by Product Category

const SLICE_COLOURS = ["green", "tangerine", "card-blue-ink", "burnt-orange", "card-sage-ink", "charcoal", "chart-grey"] as const;
const FILL: Record<(typeof SLICE_COLOURS)[number], string> = {
  green: "stroke-green", tangerine: "stroke-tangerine", "card-blue-ink": "stroke-card-blue-ink", "burnt-orange": "stroke-burnt-orange",
  "card-sage-ink": "stroke-card-sage-ink", charcoal: "stroke-charcoal", "chart-grey": "stroke-chart-grey",
};
const DOT: Record<(typeof SLICE_COLOURS)[number], string> = {
  green: "bg-green", tangerine: "bg-tangerine", "card-blue-ink": "bg-card-blue-ink", "burnt-orange": "bg-burnt-orange",
  "card-sage-ink": "bg-card-sage-ink", charcoal: "bg-charcoal", "chart-grey": "bg-chart-grey",
};

export function CategoryDonut({ slices, total, text }: { slices: Slice[]; total: number; text: Text }) {
  const name = (s: Slice) => (s.id === null && s.name === null ? text.others : (s.name ?? text.noCategory));
  // "Others" is always grey, the last colour.
  const colour = (s: Slice, i: number) => (s.id === null && s.name === null ? SLICE_COLOURS[6] : SLICE_COLOURS[i % 6]);
  const r = 79;
  const round = 2 * Math.PI * r;
  const gap = slices.length > 1 ? 3 : 0;
  const whole = slices.reduce((sum, s) => sum + s.amount, 0);
  const arcs = slices.map((s) => Math.max((s.amount / whole) * round - gap, 0.5));
  const starts = arcs.map((_, i) => arcs.slice(0, i).reduce((sum, a) => sum + a + gap, 0));
  return (
    <Panel icon={RefreshCw} title={text.categories}>
      {slices.length === 0 ? <Empty text={text.noSales} /> : (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-5">
          <svg viewBox="0 0 196 196" role="img" aria-label={text.categories} className="size-44 shrink-0 2xl:size-49">
            <title>{slices.map((s) => `${name(s)}: ${pctLabel(s.pct)}`).join("; ")}</title>
            {slices.map((s, i) => (
              <circle key={i} cx={98} cy={98} r={r} fill="none" strokeWidth={34} className={FILL[colour(s, i)]}
                strokeDasharray={`${arcs[i].toFixed(1)} ${(round - arcs[i]).toFixed(1)}`} strokeDashoffset={(-starts[i]).toFixed(1)} transform="rotate(-90 98 98)" />
            ))}
            <text x={98} y={96} fontSize="15" fontWeight="700" textAnchor="middle" className="fill-charcoal">{rs(total)}</text>
            <text x={98} y={116} fontSize="12" textAnchor="middle" className="fill-text-muted">{text.totalSales}</text>
          </svg>
          <ul className="flex min-w-40 flex-1 flex-col gap-2.5">
            {slices.map((s, i) => (
              <li key={i} className="flex items-center gap-2.5 text-[13.5px]">
                <span aria-hidden="true" className={`size-3 shrink-0 rounded-full ${DOT[colour(s, i)]}`} />
                <span className="min-w-0 flex-1 truncate">{name(s)}</span>
                <span className="font-semibold">{pctLabel(s.pct)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- Top Selling Products

export function TopProducts({ items, linesTotal, oneSize, text }: { items: TopItem[]; linesTotal: number; oneSize: string; text: Text }) {
  return (
    <Panel icon={ShoppingBag} title={text.topProducts}>
      {items.length === 0 ? <Empty text={text.noSales} /> : (
        <ol className="mt-1.5">
          {items.map((t, i) => (
            <li key={t.variantId} className="flex items-center gap-3 py-1.5">
              <span className="w-4.5 text-body-sm font-semibold text-text-muted">{i + 1}</span>
              <Photo url={t.photoUrl} size="size-10" contain />
              <span className="min-w-0 flex-1">
                <Link href={`/inventory/products/${t.productId}`} className="line-clamp-2 text-body-sm leading-snug font-medium break-words hover:text-green hover:underline">
                  {t.productName} · {t.size ?? oneSize}
                </Link>
                <span className="flex flex-wrap gap-x-1 text-[13px] text-text-muted">
                  <span className="whitespace-nowrap">{rs(t.amount)}</span>
                  <span className="whitespace-nowrap">· {fill(text.soldQty, { qty: t.qty.toLocaleString("en-IN") })}</span>
                </span>
              </span>
              <span className="rounded-full bg-green-tint px-2.5 py-1 text-[13px] font-semibold text-green">
                {pctLabel(linesTotal > 0 ? Math.round((t.amount / linesTotal) * 1000) / 10 : 0)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- Sales by Person / by Place

/** The mockup's Branch-wise Sales bars: the biggest in green, the rest lighter. A bar with `href` opens that person. */
export function SalesBars({ bars, byPerson, link, text }: {
  bars: { key: string; name: string; total: number; href?: string }[]; byPerson: boolean; link?: { href: string; label: string }; text: Text;
}) {
  const shown = bars.slice(0, 6);
  const x0 = 40, x1 = 432, y0 = 24, y1 = 144;
  const top = niceTop(Math.max(0, ...shown.map((b) => b.total)));
  const y = (v: number) => y1 - (v / top) * (y1 - y0);
  const slot = (x1 - x0) / Math.max(shown.length, 1);
  const title = byPerson ? text.byPerson : text.byPlace;
  return (
    <Panel icon={byPerson ? UsersRound : Store} title={title} link={link}>
      {shown.length === 0 ? <Empty text={text.noSales} /> : (
        <svg viewBox="0 0 440 172" role="img" aria-label={title} className="mt-1.5 block h-auto w-full">
          <title>{shown.map((b) => `${b.name}: ${rs(b.total)}`).join("; ")}</title>
          {[0, 1, 2, 3, 4].map((i) => {
            const v = (top / 4) * i;
            return (
              <g key={i}>
                <line x1={x0} x2={x1} y1={y(v)} y2={y(v)} className="stroke-divider" />
                <text x={x0 - 6} y={y(v) + 4} fontSize="12" textAnchor="end" className="fill-text-muted">{axisRs(v)}</text>
              </g>
            );
          })}
          {shown.map((b, i) => {
            const mid = x0 + slot * i + slot / 2;
            const w = Math.min(42, slot * 0.55);
            const short = b.name.length > 12 ? `${b.name.slice(0, 11)}…` : b.name;
            const bar = (
              <>
                <text x={mid} y={y(b.total) - 6} fontSize="12.5" fontWeight="600" textAnchor="middle" className="fill-charcoal">{axisRs(b.total)}</text>
                <rect x={mid - w / 2} y={y(b.total)} width={w} height={Math.max(y1 - y(b.total), 1)} rx={5} className={i === 0 ? "fill-green" : "fill-green/45"} />
                <text x={mid} y={164} fontSize="12" textAnchor="middle" className="fill-charcoal">{short}</text>
              </>
            );
            return b.href ? (
              <a key={b.key} href={b.href} aria-label={fill(text.openPerson, { name: b.name })} className="hover:opacity-80">{bar}</a>
            ) : <g key={b.key}>{bar}</g>;
          })}
        </svg>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- Recent Sales Transactions

export function RecentSales({ sales, cancelled, showPlace, link, dates, text, saleText, methods, stateText }: {
  sales: SaleRow[]; cancelled: number; showPlace: boolean; link: { href: string; label: string }; dates: Dates;
  text: Text; saleText: Messages["sales"]; methods: Messages["pos"]["methods"]; stateText: Messages["shopMoney"];
}) {
  const paid = (s: SaleRow) => (s.methods.length > 1 ? methods.mixed : s.methods.map((m) => methods[m]).join("") || "—");
  return (
    <Panel icon={ReceiptText} title={text.recent} link={link}>
      {cancelled > 0 && <p className="mt-1 text-caption text-text-muted">{fill(text.cancelledNote, { count: cancelled })}</p>}
      {sales.length === 0 ? <Empty text={text.noSales} /> : (
        <>
        <ul className="mt-1.5 divide-y divide-divider sm:hidden">
          {sales.map((s) => (
            <li key={s.id}>
              <Link href={`/sales/${s.id}`} className={`flex items-center gap-3 py-2.5 text-body-sm ${s.cancelled ? "text-text-muted line-through" : ""}`}>
                <span className="min-w-0 flex-1"><ItemSummary items={s.items} text={saleText} fallback="—" pictures={2} nameClass="max-w-full" /></span>
                <span className="shrink-0 text-right">
                  <span className="block font-semibold whitespace-nowrap">{rs(s.total)}</span>
                  <span className="block text-caption text-text-muted whitespace-nowrap">{s.code} · {nepalTime(s.createdAt)} · {s.state ? stateText.states[s.state] : paid(s)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="mt-2 overflow-x-auto max-sm:hidden">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-surface-muted text-[12.5px] font-semibold whitespace-nowrap">
                <th className="px-2.5 py-2">{saleText.colBill}</th>
                {showPlace && <th className="px-2.5 py-2 max-md:hidden">{saleText.colPlace}</th>}
                <th className="px-2.5 py-2">{saleText.colItems}</th>
                <th className="px-2 py-2 text-right">{text.colAmount}</th>
                <th className="px-2 py-2">{text.colPayment}</th>
              </tr>
            </thead>
            <tbody>
              {sales.map((s) => (
                <tr key={s.id} className={`border-t border-divider text-[13px] ${s.cancelled ? "text-text-muted line-through" : ""}`}>
                  <td className="px-2.5 py-1.5 whitespace-nowrap">
                    <Link href={`/sales/${s.id}`} className="font-medium hover:text-green hover:underline">{s.code}</Link>
                    <span className="block text-caption text-text-muted">{nepalTime(s.createdAt)} · {formatDayShort(nepalDate(new Date(s.createdAt)), dates)}</span>
                  </td>
                  {showPlace && <td className="px-2.5 py-1.5 whitespace-nowrap max-md:hidden">{s.placeName}</td>}
                  <td className="px-2.5 py-1.5"><ItemSummary items={s.items} text={saleText} fallback="—" pictures={1} nameClass="max-w-28" /></td>
                  <td className="px-2 py-1.5 text-right font-medium whitespace-nowrap">{rs(s.total)}</td>
                  <td className="px-2 py-1.5 font-semibold whitespace-nowrap text-green">
                    {s.state ? <StatePill bill={{ state: s.state, lateDays: s.lateDays }} text={stateText} /> : paid(s)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- Payment Methods

const METHOD_ICON: Record<ShopMethod, LucideIcon> = { cash: Banknote, cheque: FileCheck, esewa: Smartphone, khalti: Smartphone, bank: Landmark };

/**
 * In place of the mockup's banner: how the money came in, cash vs cheque /
 * bank / eSewa / Khalti (client question 6). Since T38 it is money received,
 * shops' payments too, so it adds up to Received (the line at the bottom).
 */
export function PaymentMethods({ shares, received, methods, text }: {
  shares: { method: ShopMethod; amount: number; pct: number }[]; received: number; methods: Messages["pos"]["methods"]; text: Text;
}) {
  const any = shares.some((s) => s.amount !== 0);
  return (
    <Panel icon={Wallet} title={text.payments} className="md:col-span-2 2xl:col-span-1">
      <p className="text-caption text-text-muted">{text.paymentsNote}</p>
      {!any ? <Empty text={text.noSales} /> : (
        <>
        <ul className="mt-2.5 flex flex-col gap-3">
          {shares.map((s) => {
            const Icon = METHOD_ICON[s.method];
            return (
              <li key={s.method}>
                <div className="flex items-center gap-2.5 text-body-sm">
                  <Icon size={18} strokeWidth={1.9} aria-hidden="true" className="text-green" />
                  <span className="flex-1 font-medium">{methods[s.method]}</span>
                  <span className="font-semibold whitespace-nowrap">{rs(s.amount)}</span>
                  <span className="w-12 text-right text-caption text-text-muted">{pctLabel(s.pct)}</span>
                </div>
                <div aria-hidden="true" className="mt-1.5 h-2 overflow-hidden rounded-full bg-green-tint">
                  <div className="h-full rounded-full bg-green" style={{ width: `${s.pct}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 flex justify-between gap-3 border-t border-divider pt-2.5 text-body font-semibold">
          <span>{text.paymentsTotal}</span>
          <span className="whitespace-nowrap">{rs(received)}</span>
        </p>
        </>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- Bar chart (D1)

/** A plain bar chart of money (paisa), the last bar (today / this month) in green, the rest grey-green. */
export function MoneyBars({ bars, label }: { bars: { label: string; value: number }[]; label: string }) {
  // 400 wide, so its words stay readable on a phone.
  const x0 = 44, x1 = 392, y0 = 26, y1 = 186;
  const top = niceTop(Math.max(...bars.map((b) => b.value), 0));
  const slot = (x1 - x0) / Math.max(bars.length, 1);
  const w = Math.min(slot * 0.6, 56);
  const y = (v: number) => y1 - (Math.max(v, 0) / top) * (y1 - y0);
  return (
    <svg viewBox="0 0 400 214" role="img" aria-label={label} className="mt-2 block h-auto max-h-80 w-full">
      <title>{bars.map((b) => `${b.label}: ${rs(b.value)}`).join("; ")}</title>
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <line x1={x0} x2={x1} y1={y((top / 4) * i)} y2={y((top / 4) * i)} className="stroke-divider" />
          <text x={x0 - 8} y={y((top / 4) * i) + 4} fontSize="13" textAnchor="end" className="fill-text-muted">{axisRs((top / 4) * i)}</text>
        </g>
      ))}
      {bars.map((b, i) => {
        const cx = x0 + slot * (i + 0.5);
        const last = i === bars.length - 1;
        return (
          <g key={i}>
            {b.value > 0 && <rect x={cx - w / 2} y={y(b.value)} width={w} height={y1 - y(b.value)} rx={5} className="fill-green" opacity={last ? 1 : 0.4} />}
            {b.value > 0 && <text x={cx} y={y(b.value) - 6} fontSize="13" fontWeight="600" textAnchor="middle" className="fill-charcoal">{axisRs(b.value)}</text>}
            <text x={cx} y={205} fontSize="14" textAnchor="middle" className={last ? "fill-charcoal font-semibold" : "fill-text-muted"}>{b.label}</text>
          </g>
        );
      })}
    </svg>
  );
}
