import "server-only";
import { personNames } from "./agents";
import { getCurrentUser } from "./auth";
import { moneyLines, type Handover, type MoneyLine } from "./agent-money-rules";
import { createAdminClient } from "./supabase/admin";
import { createClient } from "./supabase/server";

// Agent money (step C, T51–T53): an agent's commission, the cash he holds and
// his hand-overs, all worked out in the database (…_agent_money.sql). Every
// function there shows an agent only his own; others need "cash.view_agents".

/** A bill's commission and the part earned so far (paisa), and each line's by sale_items id. */
export type BillCommission = { commission: number; earned: number; lines: Map<string, number> };

/**
 * One bill's commission for its page, or null: not an agent's bill, cancelled,
 * or the person may not see that agent's money (agent_bills() decides).
 */
export async function loadBillCommission(saleId: string): Promise<BillCommission | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("agent_bills", { p_sale: saleId });
  if (error) throw new Error(`Couldn't read the commission: ${error.message}`);
  const bill = (data as { commission_paisa: number; earned_paisa: number }[])[0];
  if (!bill) return null;
  const { data: items, error: itemError } = await supabase.from("sale_items").select("id, commission_paisa").eq("sale_id", saleId);
  if (itemError) throw new Error(`Couldn't read the commission: ${itemError.message}`);
  return {
    commission: Number(bill.commission_paisa),
    earned: Number(bill.earned_paisa),
    lines: new Map((items as { id: string; commission_paisa: number | null }[]).map((i) => [i.id, Number(i.commission_paisa ?? 0)])),
  };
}

// ---------------------------------------------------------------- One agent's money (T52)

export type AgentBalance = {
  agentId: string; name: string; cash: number; earned: number; toOffice: number; toAgent: number;
  /** What he holds: cash − earned − handed over + paid to him. Below 0: the company owes him. */
  holds: number;
  lastHandoverAt: string | null; firstCashAt: string | null;
};

type BalanceRow = {
  agent_id: string; name: string; cash_paisa: number; earned_paisa: number; to_office_paisa: number;
  to_agent_paisa: number; holds_paisa: number; last_handover_at: string | null; first_cash_at: string | null;
};

const balanceOf = (r: BalanceRow): AgentBalance => ({
  agentId: r.agent_id, name: r.name, cash: Number(r.cash_paisa), earned: Number(r.earned_paisa),
  toOffice: Number(r.to_office_paisa), toAgent: Number(r.to_agent_paisa), holds: Number(r.holds_paisa),
  lastHandoverAt: r.last_handover_at, firstCashAt: r.first_cash_at,
});

/** Every agent the caller may see (an agent: only himself), A to Z. */
export async function loadBalances(agentId: string | null = null): Promise<AgentBalance[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("agent_balances", agentId ? { p_agent: agentId } : {});
  if (error) throw new Error(`Couldn't read agent money: ${error.message}`);
  return (data as BalanceRow[]).map(balanceOf);
}

type HandoverRow = {
  id: string; agent_id: string; direction: Handover["direction"]; status: Handover["status"]; sent_paisa: number;
  counted_paisa: number | null; should_paisa: number | null; note: string | null; created_at: string;
  decided_at: string | null; decided_by: string | null; created_by: string | null;
};

async function handoversOf(rows: HandoverRow[]): Promise<(Handover & { agentId: string; agentName: string })[]> {
  const names = await personNames(rows.flatMap((h) => [h.agent_id, h.decided_by, h.created_by].filter((id): id is string => id !== null)));
  return rows.map((h) => ({
    id: h.id, agentId: h.agent_id, agentName: names.get(h.agent_id) ?? "—", direction: h.direction, status: h.status, sent: Number(h.sent_paisa),
    counted: h.counted_paisa === null ? null : Number(h.counted_paisa), should: h.should_paisa === null ? null : Number(h.should_paisa),
    note: h.note, at: h.created_at, decidedAt: h.decided_at,
    by: h.decided_by ? names.get(h.decided_by) ?? null : null, startedBy: h.created_by ? names.get(h.created_by) ?? null : null, startedById: h.created_by,
  }));
}

const HANDOVER_COLUMNS = "id, agent_id, direction, status, sent_paisa, counted_paisa, should_paisa, note, created_at, decided_at, decided_by, created_by";

/**
 * One agent's money page (his My money): his number, every line and what is
 * waiting. Null when there is no such agent or the caller may not see him:
 * agent_balances() decides, before anything is read with the secret key.
 */
export async function loadAgentMoney(agentId: string): Promise<{ balance: AgentBalance; lines: MoneyLine[]; waiting: Handover[] } | null> {
  const [balance] = await loadBalances(agentId);
  if (!balance) return null;
  const supabase = await createClient();
  const [bills, handovers, payments] = await Promise.all([
    supabase.rpc("agent_bills", { p_agent: agentId }),
    supabase.from("agent_handovers").select(HANDOVER_COLUMNS).eq("agent_id", agentId).order("created_at", { ascending: false }),
    // His cash payments, with the shop's name: read with the secret key, as a
    // shop that left him would hide them. Only after the check above.
    createAdminClient().from("shop_payments").select("id, created_at, amount_paisa, cancelled_at, sales(code), shops(name)")
      .eq("created_by", agentId).eq("kind", "payment").eq("method", "cash"),
  ]);
  const failed = bills.error ?? handovers.error ?? payments.error;
  if (failed) throw new Error(`Couldn't read agent money: ${failed.message}`);
  const hand = await handoversOf(handovers.data as HandoverRow[]);
  const lines = moneyLines({
    payments: (payments.data as unknown as { id: string; created_at: string; amount_paisa: number; cancelled_at: string | null; sales: { code: string } | null; shops: { name: string } }[])
      .map((p) => ({ id: p.id, at: p.created_at, amount: Number(p.amount_paisa), code: p.sales?.code ?? null, shop: p.shops.name, cancelled: p.cancelled_at !== null })),
    bills: (bills.data as { code: string; shop_name: string; earned_paisa: number; last_paid_at: string | null }[])
      .map((b) => ({ code: b.code, shop: b.shop_name, earned: Number(b.earned_paisa), lastPaidAt: b.last_paid_at })),
    handovers: hand,
  });
  return { balance, lines, waiting: hand.filter((h) => h.status === "waiting") };
}

/** Hand-overs waiting for the office, oldest first (needs "See agent money"; RLS). */
export async function loadWaitingHandovers(): Promise<(Handover & { agentId: string; agentName: string })[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("agent_handovers").select(HANDOVER_COLUMNS)
    .eq("status", "waiting").order("created_at");
  if (error) throw new Error(`Couldn't read hand-overs: ${error.message}`);
  return handoversOf(data as HandoverRow[]);
}

// ---------------------------------------------------------------- The office's page (T53)

export type AgentRow = AgentBalance & { sold: number; periodCash: number; periodCommission: number; periodHanded: number };

/**
 * Every agent the caller may see, with the period's numbers (from `from`, an
 * ISO moment; null = all time): sold and the commission on those bills,
 * cash taken, handed over. "Holds" is always today's. The period's rows are
 * read with the secret key, only for the agents agent_balances() gave back.
 */
export async function loadAgentRows(from: string | null): Promise<AgentRow[]> {
  const balances = await loadBalances();
  if (!balances.length) return [];
  const ids = balances.map((b) => b.agentId);
  const admin = createAdminClient();
  let sales = admin.from("sales").select("agent_id, total_paisa, sale_items(commission_paisa)").in("agent_id", ids).is("cancelled_at", null);
  let cash = admin.from("shop_payments").select("created_by, amount_paisa").in("created_by", ids)
    .eq("kind", "payment").eq("method", "cash").is("cancelled_at", null);
  let handed = admin.from("agent_handovers").select("agent_id, counted_paisa").in("agent_id", ids)
    .eq("status", "confirmed").eq("direction", "to_office");
  if (from) {
    sales = sales.gte("created_at", from);
    cash = cash.gte("created_at", from);
    handed = handed.gte("decided_at", from);
  }
  const [s, c, h] = await Promise.all([sales, cash, handed]);
  const failed = s.error ?? c.error ?? h.error;
  if (failed) throw new Error(`Couldn't read agent money: ${failed.message}`);
  const add = (map: Map<string, number>, id: string, n: number) => map.set(id, (map.get(id) ?? 0) + n);
  const sold = new Map<string, number>(), commission = new Map<string, number>(), cashBy = new Map<string, number>(), handedBy = new Map<string, number>();
  for (const r of s.data as unknown as { agent_id: string; total_paisa: number; sale_items: { commission_paisa: number | null }[] }[]) {
    add(sold, r.agent_id, Number(r.total_paisa));
    add(commission, r.agent_id, r.sale_items.reduce((sum, i) => sum + Number(i.commission_paisa ?? 0), 0));
  }
  for (const r of c.data as { created_by: string; amount_paisa: number }[]) add(cashBy, r.created_by, Number(r.amount_paisa));
  for (const r of h.data as { agent_id: string; counted_paisa: number }[]) add(handedBy, r.agent_id, Number(r.counted_paisa));
  return balances.map((b) => ({
    ...b, sold: sold.get(b.agentId) ?? 0, periodCommission: commission.get(b.agentId) ?? 0,
    periodCash: cashBy.get(b.agentId) ?? 0, periodHanded: handedBy.get(b.agentId) ?? 0,
  }));
}

/** Warn when an agent holds cash longer than this many days (Settings → General, T54). */
export async function loadAgentCashDays(): Promise<number> {
  await getCurrentUser(); // as normalShopPct(): the login first, so it never runs while prerendering
  const supabase = await createClient();
  const { data, error } = await supabase.from("company_settings").select("agent_cash_days").maybeSingle();
  if (error) throw new Error(`Couldn't read the settings: ${error.message}`);
  return (data as { agent_cash_days: number } | null)?.agent_cash_days ?? 3;
}
