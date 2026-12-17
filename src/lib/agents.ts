import "server-only";
import { cache } from "react";
import { createAdminClient } from "./supabase/admin";
import { createClient } from "./supabase/server";

// Agents (T45, T46): an agent is a person with a live bag, a place of kind
// "bag" (supabase/migrations/*_agents.sql). Never decided from the role's name.

export type Agent = { id: string; name: string; bagId: string };

/** The logged-in person's bag, or null: not an agent. Read once per request. */
export const myBag = cache(async (): Promise<{ id: string; name: string } | null> => {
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
export async function loadAgentOf(profileId: string): Promise<{ bag: { id: string; name: string; pieces: number }; shopIds: string[] } | null> {
  const supabase = await createClient();
  const { data: bag, error } = await supabase.from("locations").select("id, name")
    .eq("agent_id", profileId).is("deleted_at", null).maybeSingle<{ id: string; name: string }>();
  if (error) throw new Error(`Couldn't read the bag: ${error.message}`);
  if (!bag) return null;
  const [piles, shops] = await Promise.all([
    supabase.from("stock_on_hand").select("qty").eq("location_id", bag.id),
    supabase.from("shops").select("id").eq("agent_id", profileId),
  ]);
  if (piles.error || shops.error) throw new Error(`Couldn't read the agent: ${(piles.error ?? shops.error)!.message}`);
  const pieces = (piles.data as { qty: number }[]).reduce((sum, p) => sum + Math.max(Number(p.qty), 0), 0);
  return { bag: { ...bag, pieces }, shopIds: (shops.data as { id: string }[]).map((s) => s.id) };
}
