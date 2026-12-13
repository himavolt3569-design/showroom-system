import "server-only";
import type { AuditAction, AuditRow, RecordTable } from "./audit-rules";
import { nepalDayRange, recordIdsIn } from "./audit-rules";
import { createAdminClient } from "./supabase/admin";
import { createClient } from "./supabase/server";
import { warnIfCut } from "./supabase/max-rows";

// Reading the change log and the Deleted items (T7). The rows are read as the
// logged-in person, so RLS decides what they may see. Names for the ids in those
// rows are looked up with the secret key, because staff with "See the change
// log" can't read every profile.

/** How many log rows one page shows. */
export const LOG_LIMIT = 200;

export type LogFilter = { person?: string; from?: string; to?: string };

type LogDbRow = {
  id: number;
  at: string;
  actor_id: string | null;
  table_name: string;
  row_key: Record<string, unknown>;
  action: AuditAction;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
};

/** id → name, for people, roles and the catalog: categories, brands, products, sizes, batches, places, suppliers, branches and their papers (deleted ones too). Bills, slips and sales: addRecordNames(). */
export type Names = { people: Map<string, string>; roles: Map<string, string>; catalog: Map<string, string> };

export async function loadNames(): Promise<Names> {
  const admin = createAdminClient();
  const [people, roles, categories, subs, brands, products, sizes, batches, locations, suppliers, shops, papers] = await Promise.all([
    admin.from("profiles").select("id, full_name"),
    admin.from("roles").select("id, name"),
    admin.from("categories").select("id, name"),
    admin.from("sub_categories").select("id, name, category_id"),
    admin.from("brands").select("id, name"),
    admin.from("products").select("id, code, name"),
    admin.from("product_variants").select("id, code, size, product_id"),
    admin.from("product_batches").select("id, batch_no, variant_id"),
    admin.from("locations").select("id, name"),
    admin.from("suppliers").select("id, name"),
    admin.from("shops").select("id, name"),
    admin.from("shop_documents").select("id, name, shop_id"),
  ]);
  for (const result of [people, roles, categories, subs, brands, products, sizes, batches, locations, suppliers, shops, papers]) {
    if (result.error) throw new Error(`Couldn't read names for the log: ${result.error.message}`);
    warnIfCut("log names", result.data);
  }
  const catalog = new Map<string, string>();
  for (const c of categories.data as { id: string; name: string }[]) catalog.set(c.id, c.name);
  for (const s of subs.data as { id: string; name: string; category_id: string }[]) {
    catalog.set(s.id, `${catalog.get(s.category_id) ?? "—"} › ${s.name}`);
  }
  for (const b of brands.data as { id: string; name: string }[]) catalog.set(b.id, b.name);
  const productNames = new Map<string, string>();
  for (const p of products.data as { id: string; code: string; name: string }[]) {
    productNames.set(p.id, p.name);
    catalog.set(p.id, `${p.code} · ${p.name}`);
  }
  for (const v of sizes.data as { id: string; code: string; size: string | null; product_id: string }[]) {
    catalog.set(v.id, `${productNames.get(v.product_id) ?? "—"} › ${v.size ?? v.code}`);
  }
  for (const b of batches.data as { id: string; batch_no: string; variant_id: string }[]) {
    catalog.set(b.id, `${catalog.get(b.variant_id) ?? "—"} · ${b.batch_no}`);
  }
  for (const l of locations.data as { id: string; name: string }[]) catalog.set(l.id, l.name);
  for (const s of suppliers.data as { id: string; name: string }[]) catalog.set(s.id, s.name);
  for (const s of shops.data as { id: string; name: string }[]) catalog.set(s.id, s.name);
  for (const d of papers.data as { id: string; name: string; shop_id: string }[]) catalog.set(d.id, `${catalog.get(d.shop_id) ?? "—"} › ${d.name}`);
  return {
    people: new Map((people.data as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name])),
    roles: new Map((roles.data as { id: string; name: string }[]).map((r) => [r.id, r.name])),
    catalog,
  };
}

/**
 * Adds the names of the purchase bills, transfer slips and sales the shown log
 * rows mention. These tables grow with every bill and sale, so only those ids
 * are read (audit finding 5, 2026-12-11), 100 at a time to keep each address short.
 */
export async function addRecordNames(names: Names, rows: readonly AuditRow[]): Promise<Names> {
  const ids = recordIdsIn(rows);
  const admin = createAdminClient();
  const read = async <T,>(table: RecordTable, columns: string): Promise<T[]> => {
    const all: T[] = [];
    for (let i = 0; i < ids[table].length; i += 100) {
      const { data, error } = await admin.from(table).select(columns).in("id", ids[table].slice(i, i + 100));
      if (error) throw new Error(`Couldn't read names for the log: ${error.message}`);
      all.push(...(data as T[]));
    }
    return all;
  };
  const [bills, transfers, sales] = await Promise.all([
    read<{ id: string; code: string; bill_no: string }>("purchase_bills", "id, code, bill_no"),
    read<{ id: string; code: string; from_location_id: string; to_location_id: string }>("stock_transfers", "id, code, from_location_id, to_location_id"),
    read<{ id: string; code: string; location_id: string }>("sales", "id, code, location_id"),
  ]);
  const catalog = new Map(names.catalog);
  for (const b of bills) catalog.set(b.id, `${b.code} (${b.bill_no})`);
  for (const t of transfers) catalog.set(t.id, `${t.code} (${catalog.get(t.from_location_id) ?? "—"} → ${catalog.get(t.to_location_id) ?? "—"})`);
  for (const s of sales) catalog.set(s.id, `${s.code} (${catalog.get(s.location_id) ?? "—"})`);
  return { ...names, catalog };
}

export async function loadLog(filter: LogFilter): Promise<{ rows: AuditRow[]; more: boolean }> {
  const supabase = await createClient();
  const range = nepalDayRange(filter.from, filter.to);
  let query = supabase
    .from("audit_log")
    .select("id, at, actor_id, table_name, row_key, action, old_values, new_values")
    .order("id", { ascending: false })
    .limit(LOG_LIMIT + 1);
  if (filter.person === "system") query = query.is("actor_id", null);
  else if (filter.person) query = query.eq("actor_id", filter.person);
  if (range.from) query = query.gte("at", range.from);
  if (range.to) query = query.lt("at", range.to);

  const { data, error } = await query;
  if (error) throw new Error(`Couldn't read the change log: ${error.message}`);
  const rows = (data as LogDbRow[]).map((r) => ({
    id: r.id,
    at: r.at,
    actorId: r.actor_id,
    table: r.table_name,
    rowKey: r.row_key,
    action: r.action,
    oldValues: r.old_values,
    newValues: r.new_values,
  }));
  return { rows: rows.slice(0, LOG_LIMIT), more: rows.length > LOG_LIMIT };
}

export type DeletedItem = { table: string; id: string; label: string; deletedAt: string; deletedBy: string | null };

export async function loadDeleted(filter: LogFilter): Promise<DeletedItem[]> {
  const supabase = await createClient();
  const range = nepalDayRange(filter.from, filter.to);
  let query = supabase
    .from("deleted_items")
    .select("table_name, row_id, label, deleted_at, deleted_by")
    .order("deleted_at", { ascending: false })
    .limit(LOG_LIMIT);
  if (filter.person === "system") query = query.is("deleted_by", null);
  else if (filter.person) query = query.eq("deleted_by", filter.person);
  if (range.from) query = query.gte("deleted_at", range.from);
  if (range.to) query = query.lt("deleted_at", range.to);

  const { data, error } = await query;
  if (error) throw new Error(`Couldn't read the deleted items: ${error.message}`);
  return (data as { table_name: string; row_id: string; label: string; deleted_at: string; deleted_by: string | null }[]).map((r) => ({
    table: r.table_name,
    id: r.row_id,
    label: r.label,
    deletedAt: r.deleted_at,
    deletedBy: r.deleted_by,
  }));
}
