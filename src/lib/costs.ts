import "server-only";
import { getCurrentUser } from "./auth";
import { createClient } from "./supabase/server";

// Cost prices (T11). Only Prem Sir (Super Admin) sees them. The database
// refuses everyone else too (product_costs RLS); this decides on the server so
// that for anyone else no cost is ever read or sent to the browser.

/** May the logged-in person see and change cost prices? Super Admin only; no switch opens it. */
export async function canSeeCosts(): Promise<boolean> {
  return (await getCurrentUser()).role === "super_admin";
}

/** Cost per size id, in paisa (null = cleared). Empty for anyone but Super Admin. */
export async function loadCosts(variantIds: readonly string[]): Promise<Map<string, number | null>> {
  if (!variantIds.length || !(await canSeeCosts())) return new Map();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("product_costs")
    .select("variant_id, cost_paisa")
    .in("variant_id", [...variantIds]);
  if (error) throw new Error(`Couldn't read cost prices: ${error.message}`);
  return new Map((data as { variant_id: string; cost_paisa: number | null }[]).map((c) => [c.variant_id, c.cost_paisa]));
}
