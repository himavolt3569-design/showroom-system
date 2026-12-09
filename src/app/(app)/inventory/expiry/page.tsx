import { CalendarClock, CalendarX, ChevronRight, Clock } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { ExpiryBadge } from "@/components/expiry-badge";
import { NumberCard } from "@/components/number-card";
import { loadExpiryList, nepalToday, type ExpiryRow } from "@/lib/batches";
import { alertOrder, expiryState, formatExpiry, parseDay, type ExpiryState } from "@/lib/expiry";
import { fill, messagesFor, type Lang, type Messages } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { Photo } from "../products/product-table";

// Expiry Alerts (T12). No mockup has this page, so it copies the Products
// page (Inventory mockup): coloured number cards that filter, then one white
// card with the mockup's table (a list of cards on a phone). Needs "See expiry
// alerts". Batches are added on each product's page.

type Text = Messages["expiry"];
type Show = "alerts" | "expired" | "soon" | "all";
type Row = ExpiryRow & { state: ExpiryState; daysLeft: number };

const SHOWS: readonly Show[] = ["expired", "soon", "all"];

export default function ExpiryPage({ searchParams }: PageProps<"/inventory/expiry">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ExpiryContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ExpiryContent({ searchParams }: Pick<PageProps<"/inventory/expiry">, "searchParams">) {
  const [lang, params] = await Promise.all([getLang(), searchParams]);
  const text = messagesFor(lang).expiry;
  const [canSee, canOpenProducts] = await Promise.all([
    can("expiry.view"), Promise.all([can("products.view"), can("products.edit")]).then(([v, e]) => v || e),
  ]);

  const header = (
    <div className="mt-2 mb-4">
      <h1 className="text-title">{text.title}</h1>
      <p className="text-body-sm text-text-muted">{text.subtitle}</p>
    </div>
  );
  if (!canSee) {
    return (
      <>
        {header}
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noAccess}</p>
        </section>
      </>
    );
  }

  const show: Show = SHOWS.find((s) => s === params.show) ?? "alerts";
  const [list, todayText] = await Promise.all([loadExpiryList(), nepalToday()]);
  const today = parseDay(todayText)!;
  const rows: Row[] = list
    .map((r) => ({ ...r, ...expiryState(parseDay(r.expiresOn)!, today, r.warnDays) }))
    .sort(alertOrder);
  const expired = rows.filter((r) => r.state === "expired");
  const soon = rows.filter((r) => r.state === "soon");
  const shown =
    show === "expired" ? expired : show === "soon" ? soon : show === "all" ? rows : rows.filter((r) => r.state !== "ok");
  const href = (s: Show) => (s === "alerts" || s === show ? "/inventory/expiry" : `/inventory/expiry?show=${s}`);
  const listTitle = { alerts: text.listAlerts, expired: text.listExpired, soon: text.listSoon, all: text.listAll }[show];

  return (
    <>
      {header}

      <div className="grid grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-3">
        <NumberCard
          icon={CalendarX} label={text.expiredCard} value={String(expired.length)} tone="bg-burnt-orange text-white"
          href={href("expired")} active={show === "expired"} hint={show === "expired" ? text.showAlerts : text.showExpired}
        />
        <NumberCard
          icon={Clock} label={text.soonCard} value={String(soon.length)} tone="bg-tangerine text-charcoal" dark
          href={href("soon")} active={show === "soon"} hint={show === "soon" ? text.showAlerts : text.showSoon}
        />
        <NumberCard
          icon={CalendarClock} label={text.trackedCard} value={String(rows.length)} tone="bg-green text-white"
          href={href("all")} active={show === "all"} hint={show === "all" ? text.showAlerts : text.showAll}
        />
      </div>

      <section aria-labelledby="expiry-list" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="expiry-list" className="text-heading">{listTitle}</h2>
          <p className="text-caption text-text-muted">{fill(text.todayIs, { date: formatExpiry(today, lang) })}</p>
        </div>
        {shown.length === 0 ? (
          <p className="mt-3 text-body-sm text-text-muted">{rows.length === 0 ? text.noneAtAll : text.none}</p>
        ) : (
          <ExpiryList rows={shown} canOpen={canOpenProducts} lang={lang} text={text} />
        )}
        <p className="mt-3 text-caption text-text-muted">{text.warnNote}</p>
      </section>
    </>
  );
}

function ExpiryList({ rows, canOpen, lang, text }: { rows: Row[]; canOpen: boolean; lang: Lang; text: Text }) {
  const productHref = (r: Row) => `/inventory/products/${r.productId}`;
  const sizeText = (r: Row) => r.size ?? text.oneSize;
  const warranty = (r: Row) => (r.warrantyMonths ? fill(text.warrantyN, { months: r.warrantyMonths }) : "—");
  return (
    <>
      {/* Laptop and tablet: a table like the mockup's. */}
      <div className="mt-2.5 overflow-x-auto max-md:hidden">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
              <th className="px-3.5 py-2">{text.colProduct}</th>
              <th className="px-2.5 py-2">{text.colSize}</th>
              <th className="px-2.5 py-2">{text.colBatch}</th>
              <th className="px-2.5 py-2">{text.colExpires}</th>
              <th className="px-2.5 py-2">{text.colStatus}</th>
              <th className="px-2.5 py-2">{text.colWarranty}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-divider text-body-sm last:border-b-0">
                <td className="px-3.5 py-2">
                  <span className="flex items-center gap-3">
                    <Photo url={r.photoUrl} size="size-10" />
                    <span>
                      {canOpen ? (
                        <Link href={productHref(r)} className="font-medium hover:text-green hover:underline">{r.productName}</Link>
                      ) : (
                        <span className="font-medium">{r.productName}</span>
                      )}
                      <span className="block text-caption text-text-muted">{r.productCode}</span>
                    </span>
                  </span>
                </td>
                <td className="px-2.5 py-2">{sizeText(r)}</td>
                <td className="px-2.5 py-2">
                  {r.batchNo}
                  <span className="block text-caption text-text-muted">{r.code}</span>
                </td>
                <td className="px-2.5 py-2">{formatExpiry(parseDay(r.expiresOn)!, lang)}</td>
                <td className="px-2.5 py-2"><ExpiryBadge state={r.state} daysLeft={r.daysLeft} text={text} /></td>
                <td className="px-2.5 py-2 whitespace-nowrap">{warranty(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Phone: list cards (DESIGN-SYSTEM.md section 8). */}
      <ul className="mt-2 md:hidden">
        {rows.map((r) => {
          const body = (
            <>
              <Photo url={r.photoUrl} size="size-11" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body-sm font-semibold">{r.productName}</span>
                <span className="block truncate text-caption text-text-muted">
                  {sizeText(r)} · {r.batchNo} · {r.code}
                </span>
                <span className="block text-caption">{formatExpiry(parseDay(r.expiresOn)!, lang)}</span>
                <span className="mt-1 block"><ExpiryBadge state={r.state} daysLeft={r.daysLeft} text={text} /></span>
              </span>
            </>
          );
          return (
            <li key={r.id} className="border-b border-divider last:border-b-0">
              {canOpen ? (
                <Link href={productHref(r)} className="flex min-h-16 items-center gap-3 py-2.5">
                  {body}
                  <ChevronRight size={18} strokeWidth={1.9} aria-hidden="true" className="text-text-muted" />
                </Link>
              ) : (
                <div className="flex min-h-16 items-center gap-3 py-2.5">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
