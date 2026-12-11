// Supabase answers at most this many rows per read, functions included
// (supabase/config.jsonc "max_rows", and the live project: Settings → API →
// Max rows). Raised from 1000 on 2026-12-11, when the catalog reached 909 sizes.

export const MAX_ROWS = 10_000;

/**
 * For reads that expect every row (whole catalog, all names): says so in the
 * server log when the answer is cut at the limit, so missing rows are noticed.
 */
export function warnIfCut(what: string, rows: readonly unknown[] | null | undefined): void {
  if (rows && rows.length >= MAX_ROWS) {
    console.error(`${what}: ${rows.length} rows, the Supabase limit. Some rows are missing: raise Max rows or read fewer.`);
  }
}
