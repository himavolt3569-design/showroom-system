// Rules for showing the change log (T7). No server-only imports, so they can be
// unit-tested. The log itself is written by the database (supabase/migrations/*_audit.sql).

export type AuditAction = "insert" | "update" | "delete" | "restore";

export type AuditRow = {
  id: number;
  at: string;
  actorId: string | null;
  table: string;
  rowKey: Record<string, unknown>;
  action: AuditAction;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
};

export type Change = { field: string; from: unknown; to: unknown };

/** The tables that grow with every bill, slip and sale: their names are read only for the rows shown. */
export const RECORD_TABLES = { purchase_bills: "bill_id", stock_transfers: "transfer_id", sales: "sale_id" } as const;
export type RecordTable = keyof typeof RECORD_TABLES;

/**
 * Ids of purchase bills, transfer slips and sales that the shown log rows name:
 * the row itself (a bill's own line) or a field pointing at one (bill_id,
 * transfer_id, sale_id in the row's key or values).
 */
export function recordIdsIn(rows: readonly AuditRow[]): Record<RecordTable, string[]> {
  const found = { purchase_bills: new Set<string>(), stock_transfers: new Set<string>(), sales: new Set<string>() };
  const add = (table: RecordTable, value: unknown) => {
    if (typeof value === "string" && value) found[table].add(value);
  };
  for (const row of rows) {
    if (row.table in RECORD_TABLES) add(row.table as RecordTable, row.rowKey.id);
    for (const values of [row.rowKey, row.oldValues, row.newValues]) {
      if (!values) continue;
      for (const table of Object.keys(RECORD_TABLES) as RecordTable[]) add(table, values[RECORD_TABLES[table]]);
    }
  }
  return { purchase_bills: [...found.purchase_bills], stock_transfers: [...found.stock_transfers], sales: [...found.sales] };
}

/** Never shown: keys, stamps, and fields the action itself already says. */
const HIDDEN = new Set([
  "id", "created_at", "created_by", "updated_at", "updated_by", "deleted_at", "deleted_by",
  "switched_off_at", "switched_off_by", "role", "photo_credit", "ordinal",
]);

/** Starting values not worth listing when something is added. */
const DEFAULTS_ON_ADD = new Set(["is_active", "must_change_password", "sort", "pack_size", "credit_on"]);

/** The fields that changed, old → new, without the noise. */
export function changesOf(row: AuditRow): Change[] {
  if (row.action === "delete" || row.action === "restore") return [];
  const from = row.oldValues ?? {};
  const to = row.newValues ?? {};
  const fields = [...new Set([...Object.keys(from), ...Object.keys(to)])];
  return fields
    .filter((field) => !HIDDEN.has(field) && !(field in row.rowKey))
    .filter((field) => row.action !== "insert" || (to[field] !== null && to[field] !== undefined && !DEFAULTS_ON_ADD.has(field) && !isEmptyList(to[field])))
    .map((field) => ({ field, from: from[field] ?? null, to: to[field] ?? null }));
}

/** The name a field goes by in `records.fields`: `is_active` is a person's login, but a branch's status. */
export const fieldKey = (table: string, field: string) => (table === "shops" && field === "is_active" ? "status" : field);

const isEmptyList = (value: unknown) => Array.isArray(value) && value.length === 0;

export type Entry = { rows: AuditRow[] };

/**
 * Rows added together (same moment, same person, same table) show as one line,
 * e.g. a new role's 20 switches. Changes are always shown one by one.
 */
export function groupEntries(rows: AuditRow[]): Entry[] {
  const entries: Entry[] = [];
  for (const row of rows) {
    const last = entries.at(-1)?.rows[0];
    if (last && row.action === "insert" && last.action === "insert" && last.at === row.at && last.actorId === row.actorId && last.table === row.table) {
      entries.at(-1)!.rows.push(row);
    } else {
      entries.push({ rows: [row] });
    }
  }
  return entries;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60_000;

function nepalMidnight(day: string): number | undefined {
  if (!DAY.test(day)) return undefined;
  const ms = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(ms) ? undefined : ms - NEPAL_OFFSET_MS;
}

/**
 * The UTC moments for "from this Nepal day up to the end of that one" (dates as
 * YYYY-MM-DD, AD). A missing or broken date means no limit on that side.
 */
export function nepalDayRange(fromDay?: string, toDay?: string): { from?: string; to?: string } {
  let from = fromDay ? nepalMidnight(fromDay) : undefined;
  let to = toDay ? nepalMidnight(toDay) : undefined;
  if (from !== undefined && to !== undefined && from > to) [from, to] = [to, from];
  return {
    from: from === undefined ? undefined : new Date(from).toISOString(),
    to: to === undefined ? undefined : new Date(to + 24 * 3_600_000).toISOString(),
  };
}

/**
 * The person's own choices (T21) shown by name, not by code: "ne" → "नेपाली",
 * "bs" → the page language's calendar name. Null for any other field or an
 * unknown code, so the caller falls back to its usual text.
 */
export function choiceLabel(
  field: string,
  value: unknown,
  names: { langs: Record<string, string>; cals: Record<string, string> },
): string | null {
  const table = field === "lang" ? names.langs : field === "calendar" ? names.cals : null;
  return table && typeof value === "string" && Object.hasOwn(table, value) ? table[value] : null;
}
