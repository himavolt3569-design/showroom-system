import { getDates } from "@/lib/i18n-server";
import { messagesFor } from "@/lib/i18n";
import { toCsv } from "@/lib/report-rules";
import { isReport, loadReport, reportFilter } from "@/lib/reports";

// Export (CSV): the same report as the page, read with the same login, so it
// can never hold more than the page shows.
export async function GET(request: Request, { params }: RouteContext<"/reports/[report]/csv">) {
  const { report } = await params;
  if (!isReport(report)) return new Response("Not found", { status: 404 });
  const dates = await getDates();
  const filter = await reportFilter(new URL(request.url).searchParams, dates.cal);
  const data = await loadReport(report, filter, messagesFor(dates.lang), dates);
  if (!data) return new Response("Not allowed", { status: 403 });
  const name = `${report}-${filter.from}-to-${filter.to}.csv`;
  return new Response(toCsv(data.title, data.tables), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
