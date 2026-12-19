import "server-only";
import { io } from "next/cache";
import { cache } from "react";
import { agentToday } from "./agent-rules";
import { getCurrentUser } from "./auth";
import { dayText, todayInNepal } from "./expiry";
import { loadPictures } from "./pictures";
import { loadSales, type SaleRow } from "./sales";
import { createAdminClient } from "./supabase/admin";
import { createClient } from "./supabase/server";

// Agents (T45, T46): an agent is a person with a live bag, a place of kind
// "bag" (supabase/migrations/*_agents.sql). Never decided from the role's name.

export type Agent = { id: string; name: string; bagId: string };

/** The logged-in person's bag, or null: not an agent. Read once per request. */
export const myBag = cache(async (): Promise<{ id: string; name: string } | null> => {
  // As getMyPermissions(): after the login and io(), so the shell's call never runs while prerendering.
  await getCurrentUser();
  await io();
  const supabase = await createClient();
  const { data: id, error } = await supabase.rpc("my_bag");
  if (error) throw new Error(`Couldn't check for a bag: ${error.message}`);
  if (!id) return null;
  const { data, error: placeError } = await supabase.from("locations").select("name").eq("id", id).single<{ name: string }>();
  if (placeError) throw new Error(`Couldn't read the bag: ${placeError.message}`);
  return { id: id as string, name: data.name };
});

/**
 * People's names by id. Only Super Admin may read staff profiles, so this
 * reads them with the secret key: call it only for ids the caller may already
 * see (bags and shops they can read). Names only, nothing else.
 */
export async function personNames(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const { data, error } = await createAdminClient().from("profiles").select("id, full_name").in("id", unique);
  if (error) throw new Error(`Couldn't read names: ${error.message}`);
  return new Map((data as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
}

/** Everyone with a live bag the caller may see (an agent sees only his own), A to Z. */
export const loadAgents = cache(async (): Promise<Agent[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("locations").select("id, agent_id").eq("kind", "bag").is("deleted_at", null);
  if (error) throw new Error(`Couldn't read the agents: ${error.message}`);
  const bags = data as { id: string; agent_id: string }[];
  const names = await personNames(bags.map((b) => b.agent_id));
  return bags
    .map((b) => ({ id: b.agent_id, name: names.get(b.agent_id) ?? "—", bagId: b.id }))
    .sort((a, b) => a.name.localeCompare(b.name));
});

export type AgentProblem = "bag_not_empty" | "has_shops" | "not_allowed" | "not_an_agent" | "failed";
export type AgentResult = { ok: true } | { ok: false; problem: AgentProblem };

/** set_agent()'s and set_shop_agent()'s refusals; anything else is logged and "failed". */
export function agentFail(where: string, error: { code?: string; message: string }): AgentResult {
  const known = (["bag_not_empty", "has_shops", "not_allowed", "not_an_agent"] as const).find((key) => error.message.includes(key));
  if (known) return { ok: false, problem: known };
  if (error.code === "42501") return { ok: false, problem: "not_allowed" };
  console.error(`${where}:`, error.code, error.message);
  return { ok: false, problem: "failed" };
}

/**
 * A staff member's agent side, for their page (Super Admin): their live bag
 * with how many pieces it holds, and their shops. Null while not an agent.
 */
export async function loadAgentOf(profileId: string): Promise<{ bag: { id: string; name: string; pieces: number }; shopIds: string[]; pct: number | null } | null> {
  const supabase = await createClient();
  const { data: bag, error } = await supabase.from("locations").select("id, name")
    .eq("agent_id", profileId).is("deleted_at", null).maybeSingle<{ id: string; name: string }>();
  if (error) throw new Error(`Couldn't read the bag: ${error.message}`);
  if (!bag) return null;
  const [piles, shops, profile] = await Promise.all([
    supabase.from("stock_on_hand").select("qty").eq("location_id", bag.id),
    supabase.from("shops").select("id").eq("agent_id", profileId),
    supabase.from("profiles").select("commission_pct").eq("id", profileId).single<{ commission_pct: number | string | null }>(),
  ]);
  if (piles.error || shops.error || profile.error) throw new Error(`Couldn't read the agent: ${(piles.error ?? shops.error ?? profile.error)!.message}`);
  const pieces = (piles.data as { qty: number }[]).reduce((sum, p) => sum + Math.max(Number(p.qty), 0), 0);
  const pct = profile.data.commission_pct;
  return { bag: { ...bag, pieces }, shopIds: (shops.data as { id: string }[]).map((s) => s.id), pct: pct === null ? null : Number(pct) };
}

// ---------------------------------------------------------------- The agent's Home (T48)

export type BagItem = { variantId: string; productId: string; name: string; size: string | null; qty: number; expiresOn: string | null; picture: string | null };

/** What a bag holds now, one row per size, the nearest expiry first (no date last). stock_piles() gives an agent his own bag only. */
export async function loadBagItems(bagId: string): Promise<BagItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("stock_piles", { p_location: bagId });
  if (error) throw new Error(`Couldn't read the bag: ${error.message}`);
  const sizes = new Map<string, { qty: number; expiresOn: string | null }>();
  for (const p of data as { variant_id: string; expires_on: string | null; qty: number | string }[]) {
    const qty = Number(p.qty);
    if (qty <= 0) continue;
    const had = sizes.get(p.variant_id) ?? { qty: 0, expiresOn: null };
    const soonest = [had.expiresOn, p.expires_on].filter((d): d is string => d !== null).sort()[0] ?? null;
    sizes.set(p.variant_id, { qty: had.qty + qty, expiresOn: soonest });
  }
  if (!sizes.size) return [];
  const [{ data: rows, error: nameError }, picture] = await Promise.all([
    supabase.from("product_variants").select("id, size, product_id, products(name)").in("id", [...sizes.keys()]),
    loadPictures(),
  ]);
  if (nameError) throw new Error(`Couldn't read the bag's items: ${nameError.message}`);
  return (rows as unknown as { id: string; size: string | null; product_id: string; products: { name: string } }[])
    .map((r) => ({ variantId: r.id, productId: r.product_id, name: r.products.name, size: r.size, ...sizes.get(r.id)!, picture: picture(r.product_id) }))
    .sort((a, b) => (a.expiresOn ?? "9999").localeCompare(b.expiresOn ?? "9999") || a.name.localeCompare(b.name));
}

/** Each shop's oldest late bill, in days (shop_bill_balances(); only shops the caller may see). */
export async function loadLateDays(): Promise<Map<string, number>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("shop_bill_balances", { p_shop: null });
  if (error) throw new Error(`Couldn't read what shop bills owe: ${error.message}`);
  const days = new Map<string, number>();
  for (const b of data as { shop_id: string; late_days: number }[]) days.set(b.shop_id, Math.max(days.get(b.shop_id) ?? 0, b.late_days));
  return days;
}

/** An agent's day: his bills made today (newest first) and the Today numbers, with his payments taken today. */
export async function loadAgentToday(agentId: string, today: string): Promise<{ bills: SaleRow[]; numbers: ReturnType<typeof agentToday> }> {
  const supabase = await createClient();
  const [bills, { data, error }] = await Promise.all([
    loadSales(`${today}T00:00:00+05:45`, null, { kind: "shop", agent: agentId }),
    supabase.from("shop_payments").select("amount_paisa, paid_on, cancelled_at")
      .eq("created_by", agentId).eq("kind", "payment").eq("paid_on", today),
  ]);
  if (error) throw new Error(`Couldn't read today's payments: ${error.message}`);
  const payments = (data as { amount_paisa: number | string; paid_on: string; cancelled_at: string | null }[])
    .map((p) => ({ amountPaisa: Number(p.amount_paisa), paidOn: p.paid_on, cancelled: p.cancelled_at !== null }));
  const numbers = agentToday(
    bills.map((b) => ({ totalPaisa: b.total, createdAt: b.createdAt, cancelled: b.cancelled })),
    payments, today, (iso) => dayText(todayInNepal(new Date(iso))),
  );
  return { bills, numbers };
}
