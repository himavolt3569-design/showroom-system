import { Boxes, HandCoins, Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { NumberCard } from "@/components/number-card";
import { loadAgents, myBag } from "@/lib/agents";
import { fill, messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { loadBalances } from "@/lib/shop-bills";
import { canSeeShopMoney, canSeeShops, loadShops } from "@/lib/shops";
import { rs } from "../suppliers/supplier-ui";
import { heroButton } from "../settings/staff/staff-ui";
import { ShopList } from "./shop-list";
import { KIND_ICON, ShopClosed } from "./shop-ui";
import { Title } from "@/components/visual";

// Branches (T28): own showrooms and external shops in one list. The number
// cards filter it (?show=showroom or external). Copies the Branches drawings
// (T26). Behind "Add and edit shops"; people who work with shops' money see
// external shops only, with no Add (T34). People who may see shops' money
// also get the Owes us column and the Shops owe us card (?show=owing, T37).
// The office can list one agent's shops, or those with none (?agent=, T46).

export default function BranchesPage({ searchParams }: PageProps<"/branches">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <BranchesContent searchParams={searchParams} />
    </Suspense>
  );
}

async function BranchesContent({ searchParams }: Pick<PageProps<"/branches">, "searchParams">) {
  const [lang, params, allowed, manages, seesMoney] = await Promise.all([getLang(), searchParams, canSeeShops(), can("shops.manage"), canSeeShopMoney()]);
  const { branches: text, agents: agentText } = messagesFor(lang);

  const header = (
    <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <Title path="/branches" className="text-title">{text.title}</Title>
        <p className="text-body-sm text-text-muted">{text.subtitle}</p>
      </div>
      {manages && (
        <Link href="/branches/new" className={heroButton}>
          <Plus size={20} strokeWidth={2} aria-hidden="true" />
          {text.add}
        </Link>
      )}
    </div>
  );
  if (!allowed) return <>{header}<ShopClosed why={text.noAccess} /></>;

  const [all, balances, bag] = await Promise.all([loadShops(), seesMoney ? loadBalances() : null, myBag()]);
  // An agent's list is already only his shops (the database's rule): no filter for him.
  const agents = bag ? [] : await loadAgents();
  const agent = typeof params.agent === "string" && (params.agent === "none" || agents.some((a) => a.id === params.agent)) ? params.agent : "";
  const shops = agent ? all.filter((s) => s.kind === "external" && s.agentId === (agent === "none" ? null : agent)) : all;
  const agentFilter = agents.length ? {
    value: agent,
    options: [{ value: "", label: agentText.everyAgent }, ...agents.map((a) => ({ value: a.id, label: a.name })), { value: "none", label: agentText.noAgentFilter }],
  } : null;
  const show = params.show === "showroom" || params.show === "external" || (balances && params.show === "owing") ? params.show : null;
  const owing = (id: string) => (balances?.get(id)?.owes ?? 0) > 0;
  const money = [...(balances?.values() ?? [])];
  const owesTotal = money.reduce((sum, m) => sum + m.owes, 0);
  const lateTotal = money.reduce((sum, m) => sum + m.late, 0);
  const off = shops.filter((s) => !s.active).length;
  const card = (kind: "showroom" | "external") => ({
    icon: KIND_ICON[kind],
    value: String(shops.filter((s) => s.kind === kind).length),
    href: show === kind ? "/branches" : `/branches?show=${kind}`,
    active: show === kind,
    hint: show === kind ? text.showAll : text.showOnly,
  });

  return (
    <>
      {header}
      <div className={`grid grid-cols-2 gap-3 md:gap-3.5 ${balances && manages ? "md:grid-cols-4" : "md:grid-cols-3"}`}>
        <div className={`grid ${manages !== Boolean(balances) ? "max-md:col-span-2" : ""}`}>
          <NumberCard
            icon={Boxes} label={text.allCard} value={String(shops.length)} tone="green" href="/branches" active={!show}
            note={off ? fill(text.offNote, { count: off }) : undefined} hint={show ? text.showAll : undefined}
          />
        </div>
        {/* RLS gives them no showrooms: a 0 card would only puzzle them. */}
        {manages && <NumberCard {...card("showroom")} label={text.showroomsCard} tone="blue" />}
        <NumberCard {...card("external")} label={text.externalCard} tone="sand" />
        {balances && (
          <NumberCard
            icon={HandCoins} label={text.owesCard} value={rs(owesTotal)} tone="sage"
            href={show === "owing" ? "/branches" : "/branches?show=owing"} active={show === "owing"}
            note={lateTotal > 0 ? fill(text.owesCardLate, { amount: rs(lateTotal) }) : show === "owing" ? text.showAll : text.showOnly}
          />
        )}
      </div>
      <ShopList
        shops={show === "owing" ? shops.filter((s) => owing(s.id)) : show ? shops.filter((s) => s.kind === show) : shops}
        balances={balances ? Object.fromEntries(balances) : null}
        title={text.titles[show ?? "all"]}
        empty={show ? text.noneOfKind : text.none}
        text={text}
        agentText={agentText}
        agentFilter={agentFilter}
      />
    </>
  );
}
