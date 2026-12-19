import { ArrowLeft, Download } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { DateInput } from "@/components/date-input";
import { Select } from "@/components/select";
import { formatIsoDay, formatWhen } from "@/lib/dates";
import { formatRs } from "@/lib/format";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import type { Cell, ColumnKind, Table } from "@/lib/report-rules";
import { isReport, loadReport, reportFilter } from "@/lib/reports";
import { Title } from "@/components/visual";
import { primaryButton, secondaryButton } from "../../settings/staff/staff-ui";
import { PrintButton } from "./print-button";

// One report (2026-12-19-reports-design.md): From/To and Place filters, the
// headline numbers, its tables, Print (the menu is hidden on paper) and Export (CSV).

export default function ReportPage({ params, searchParams }: PageProps<"/reports/[report]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ReportContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const field = "h-11 w-full rounded-control border border-input-border bg-surface px-3 text-body-sm";

function show(value: Cell, kind: ColumnKind): string {
  if (value === null || value === "") return "—";
  if (typeof value === "string") return value;
  if (kind === "money") return formatRs(value / 100);
  if (kind === "pct") return `${value}%`;
  return value.toLocaleString("en-IN");
}

async function ReportContent({ params, searchParams }: Pick<PageProps<"/reports/[report]">, "params" | "searchParams">) {
  const [{ report }, query, dates] = await Promise.all([params, searchParams, getDates()]);
  if (!isReport(report)) notFound();
  const messages = messagesFor(dates.lang);
  const t = messages.reports;
  const search = new URLSearchParams(Object.entries(query).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  const filter = await reportFilter(search, dates.cal);
  const data = await loadReport(report, filter, messages, dates);
  if (!data) notFound();

  const csv = new URLSearchParams({ from: filter.from, to: filter.to, ...(filter.place ? { place: filter.place } : {}) });
  const placeName = data.places?.find((p) => p.id === filter.place)?.name;
  const subtitle = [data.dates ? fill(t.period, { from: formatIsoDay(filter.from, dates), to: formatIsoDay(filter.to, dates) }) : null, placeName].filter(Boolean).join(" · ");
  const bs = dates.cal === "bs";

  return (
    <div id="report-print">
      <Link href="/reports" className="mt-1 inline-flex items-center gap-1 text-body-sm font-semibold text-green hover:underline print:hidden">
        <ArrowLeft size={16} aria-hidden="true" /> {t.back}
      </Link>
      <div className="mt-2 mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <Title path="/reports">{data.title}</Title>
          {subtitle && <p className="mt-1 text-body-sm text-text-muted">{subtitle}</p>}
          <p className="hidden text-caption print:block">{fill(t.printedOn, { when: formatWhen(new Date().toISOString(), dates) })}</p>
        </div>
        <div className="flex gap-2 print:hidden">
          <PrintButton label={t.print} className={secondaryButton} />
          <a href={`/reports/${report}/csv?${csv}`} className={secondaryButton} download>
            <Download size={18} strokeWidth={1.9} aria-hidden="true" /> {t.export}
          </a>
        </div>
      </div>

      {(data.dates || (data.places && data.places.length > 1)) && (
        <form method="get" className={`mb-4 grid grid-cols-2 gap-3 rounded-card bg-surface px-4 py-3.5 shadow-card print:hidden md:px-5 ${bs ? "" : "lg:grid-cols-[1fr_1fr_1fr_auto]"}`}>
          {data.dates && (["from", "to"] as const).map((key) => (
            <div key={key} className={bs ? "col-span-2 sm:col-span-1" : ""}>
              <label id={`report-${key}-label`} htmlFor={`report-${key}`} className="text-label">{t[key]}</label>
              <div className="mt-1">
                <DateInput key={filter[key]} id={`report-${key}`} labelId={`report-${key}-label`} name={key} defaultValue={filter[key]} dates={dates} text={messages.dates} className={field} />
              </div>
            </div>
          ))}
          {data.places && data.places.length > 1 && (
            <div className="col-span-2 sm:col-span-1">
              <label htmlFor="report-place" className="text-label">{t.place}</label>
              <Select id="report-place" name="place" size="sm" className="mt-1" defaultValue={filter.place ?? ""}
                options={[{ value: "", label: t.allPlaces }, ...data.places.map((p) => ({ value: p.id, label: p.name }))]} />
            </div>
          )}
          <div className="col-span-2 flex items-end sm:col-span-1">
            <button type="submit" className={`${primaryButton} w-full lg:w-auto`}>{t.show}</button>
          </div>
        </form>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        {data.cards.map((c) => (
          <div key={c.label} className="rounded-card bg-surface px-4 py-3 shadow-card print:border print:shadow-none">
            <p className="text-body-sm text-text-muted">{c.label}</p>
            <p className="text-[22px] leading-tight font-bold">{c.kind === "money" ? formatRs(c.value / 100) : c.value.toLocaleString("en-IN")}</p>
            {c.note && <p className="text-caption text-text-muted">{c.note}</p>}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 print:block">
        {data.tables.map((table) => <ReportTable key={table.title} table={table} empty={t.empty} />)}
      </div>
    </div>
  );
}

function ReportTable({ table, empty }: { table: Table; empty: string }) {
  const right = (kind: ColumnKind) => (kind === "text" ? "" : "text-right");
  return (
    <section className="min-w-0 rounded-card bg-surface p-4 shadow-card print:mb-4 print:break-inside-avoid print:p-0 print:shadow-none">
      <h2 className="mb-2 text-heading">{table.title}</h2>
      {table.rows.length === 0 ? (
        <p className="text-body-sm text-text-muted">{empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-body-sm">
            <thead>
              <tr className="bg-surface-muted text-[12.5px] font-semibold whitespace-nowrap">
                {table.columns.map((c) => <th key={c.label} className={`px-2.5 py-2 ${right(c.kind)}`}>{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, i) => (
                <tr key={i} className="border-t border-divider">
                  {row.map((v, j) => <td key={j} className={`px-2.5 py-1.5 ${right(table.columns[j].kind)} ${j > 0 ? "whitespace-nowrap" : ""}`}>{show(v, table.columns[j].kind)}</td>)}
                </tr>
              ))}
            </tbody>
            {table.total && (
              <tfoot>
                <tr className="border-t-2 border-divider font-semibold">
                  {table.total.map((v, j) => <td key={j} className={`px-2.5 py-2 ${right(table.columns[j].kind)} whitespace-nowrap`}>{show(v, table.columns[j].kind)}</td>)}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  );
}
