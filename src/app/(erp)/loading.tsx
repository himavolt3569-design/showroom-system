export default function ErpRouteLoading() {
  return (
    <div className="space-y-4 animate-pulse">
      {/* Header Skeleton */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <div className="h-5 w-56 rounded-lg bg-slate-200/80" />
          <div className="h-3.5 w-80 max-w-full rounded-md bg-slate-100" />
        </div>
        <div className="flex gap-2">
          <div className="h-8 w-28 rounded-lg bg-slate-100" />
          <div className="h-8 w-32 rounded-lg bg-slate-200/80" />
        </div>
      </div>

      {/* KPI Strip Skeleton */}
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <div className="h-3 w-24 rounded bg-slate-200/80" />
              <div className="h-4 w-4 rounded bg-slate-100" />
            </div>
            <div className="mt-3 h-6 w-32 rounded bg-slate-200/80" />
            <div className="mt-2 h-3 w-40 rounded bg-slate-100" />
          </div>
        ))}
      </div>

      {/* Workspace / Data Table Skeleton */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="h-4 w-44 rounded bg-slate-200/80" />
          <div className="h-7 w-52 rounded-lg bg-slate-100" />
        </div>
        <div className="space-y-2.5">
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <div
              key={row}
              className="grid grid-cols-12 items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-3"
            >
              <div className="col-span-4 h-3.5 rounded bg-slate-200/80" />
              <div className="col-span-3 h-3 rounded bg-slate-100" />
              <div className="col-span-3 h-3 rounded bg-slate-100" />
              <div className="col-span-2 h-3.5 rounded bg-slate-200/80" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
