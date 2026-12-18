import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { myBag } from "@/lib/agents";
import { getCurrentUser } from "@/lib/auth";
import { nepalToday } from "@/lib/batches";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { loadShops } from "@/lib/shops";
import { BackLink } from "../../../suppliers/supplier-ui";
import { shopBillData } from "./actions";
import { BillForm } from "./bill-form";
import { Title } from "@/components/visual";

// New bill for a shop (T35): `/sales/shop/new?shop=<id>`, opened by "New
// bill" on an external shop's page or "Sell to a shop" on Sales. Needs "Sell
// to shops". Only external shops that are on can be picked; a bad or
// switched-off `shop` opens with none picked. Goods leave Company, or for an
// agent (T47) his bag: the database lists only his shops and his bag's goods.

export default function NewShopBillPage({ searchParams }: PageProps<"/sales/shop/new">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewShopBill searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function NewShopBill({ searchParams }: Pick<PageProps<"/sales/shop/new">, "searchParams">) {
  const [dates, params, allowed, bag] = await Promise.all([getDates(), searchParams, can("shops.sell"), myBag()]);
  const messages = messagesFor(dates.lang);
  const text = messages.shopBill;
  // An agent has no Sales page: his Back goes Home (T48).
  const backOut = bag ? <BackLink href="/" text={messages.agents.home.backHome} /> : <BackLink href="/sales" text={text.backSales} />;
  const notice = (body: string, back = backOut) => (
    <>
      {back}
      <Title path="/sales/shop/new" className="mt-1 mb-4 text-title">{text.title}</Title>
      <section className="rounded-card bg-surface p-6 shadow-card"><p className="text-body text-text-muted">{body}</p></section>
    </>
  );
  if (!allowed) return notice(text.noAccess);

  const shops = (await loadShops()).filter((s) => s.kind === "external" && s.active);
  if (shops.length === 0) return notice(text.noShops);
  const wanted = shops.find((s) => s.id === one(params.shop));
  const [start, today, canCredit, me] = await Promise.all([
    wanted ? shopBillData(wanted.id) : null, nepalToday(), can("shops.credit"), getCurrentUser(),
  ]);
  const agent = bag ? { name: me.name, bag: bag.name } : null;

  return (
    <>
      {wanted
        ? <BackLink href={`/branches/${wanted.id}`} text={fill(messages.branches.backTo, { name: wanted.name })} />
        : backOut}
      <div className="mb-4">
        <Title path="/sales/shop/new" className="text-title">{text.title}</Title>
        <p className="text-body-sm text-text-muted">{agent ? fill(messages.agents.billSubtitle, { bag: agent.bag }) : text.subtitle}</p>
      </div>
      <BillForm
        shops={shops.map((s) => ({ id: s.id, name: s.name }))}
        start={start}
        today={today}
        // An agent never allows a bill over the limit (save_shop_bill() ignores it from him too).
        canCredit={canCredit && !agent}
        agent={agent}
        dates={dates}
        text={{ bill: text, pos: messages.pos, scan: messages.scan, agent: messages.agents }}
      />
    </>
  );
}
