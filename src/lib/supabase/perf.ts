// Speed logging (docs/speed-measurements.md). TEMPORARY: remove once the speed
// work is done. One "[perf]" line per Supabase call, in Vercel's runtime logs:
//
//   [perf] k3f9 /settings/records +412ms db 38ms rpc/stock_sizes · inst x9f2 up 63s
//
//   k3f9           one page request (set by the proxy, src/lib/supabase/proxy.ts)
//   +412ms         when the call ended, counted from the proxy seeing the request
//   db 38ms        how long the call took
//   inst x9f2 up   which server instance, and how long it has been running
//                  (a "NEW" instance is a cold start)
//
// On only on Vercel (or with PERF_LOG=1); PERF_LOG=0 switches it off there.

export const PERF_HEADER = "x-pasalpal-perf";

export const perfOn = () =>
  process.env.PERF_LOG === "1" || (Boolean(process.env.VERCEL) && process.env.PERF_LOG !== "0");

const instance = Math.random().toString(36).slice(2, 6);
let served = 0;

/** The value the proxy puts on the request: "<id>|<start ms>|<path>". */
export function perfTag(path: string): string {
  return `${Math.random().toString(36).slice(2, 6)}|${Date.now()}|${path}`;
}

/** A fetch for Supabase that logs each call's time against the request's tag. */
export function timedFetch(tag: string | null): typeof fetch {
  const [rawId, start, rawPath] = (tag ?? "").split("|");
  const id = rawId || "----";
  const path = rawPath || "(no tag)";
  const t0 = Number(start) || null;
  return async (input, init) => {
    const began = Date.now();
    try {
      return await fetch(input, init);
    } finally {
      const end = Date.now();
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      const what = url.pathname.replace(/^\/(rest|auth|storage)\/v1\//, "").replace(/[0-9a-f-]{36}/g, "…");
      const fresh = served++ === 0 ? " NEW" : "";
      console.log(
        `[perf] ${id} ${path} ${t0 ? `+${end - t0}ms` : ""} db ${end - began}ms ${what} · inst ${instance}${fresh} up ${Math.round(process.uptime())}s`,
      );
    }
  };
}
