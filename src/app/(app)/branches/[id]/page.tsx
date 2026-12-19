import { Boxes, ExternalLink, MapPin, Package, PackageX, Pencil, ReceiptText, Send, ShoppingCart, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { NumberCard } from "@/components/number-card";
import { SpotMap } from "@/components/spot-map";
import { loadAgents, myBag } from "@/lib/agents";
import { loadShopLogins } from "@/lib/logins";
import { getCurrentUser } from "@/lib/auth";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { nepalToday } from "@/lib/batches";
import { loadShopBills, loadShopMoney, loadShopPayments } from "@/lib/shop-bills";
import { canSeeShopMoney, canSeeShops, loadShop, loadShopDocuments, normalShopPct } from "@/lib/shops";
import { isUuid } from "@/lib/staff";
import { canSeeStock, loadPlaces, loadStockSummary } from "@/lib/stock";
import { loadTransfers } from "@/lib/transfers";
import { mapsUrl } from "@/lib/validation/shop";
import { TransferTable } from "../../inventory/transfers/transfer-ui";
import { heroButton, secondaryButton } from "../../settings/staff/staff-ui";
import { BackLink, SupplierPhoto } from "../../suppliers/supplier-ui";
import { KindLabel, ShopClosed, ShopStatus } from "../shop-ui";
import { Documents } from "./documents";
import { BillList, MoneyCards, shownBills, type BillShow } from "./money";
import { PaymentDialog, PaymentList } from "./payment-dialog";
import { PriceCredit } from "./price-credit";
import { ShopAgent } from "./shop-agent";
import { ShopLogins } from "./shop-logins";
import { SwitchShop } from "./switch-shop";
import { Title, Person } from "@/components/visual";

// One branch (T29): its details, map, papers, and Switch off / on. An own
// showroom also shows its stock, its last slips, "Send stock" and "Open
// counter". Copies the Branches drawings (T26); the small map is the
// developer's choice (2026-12-13). An external shop has its Price and credit
// card (T34), New bill (T35), and what it owes with its bills and payments
// (T37, for people who may see shops' money). Without "Add and edit shops" (people who work with shops' money)
// it is read-only: no Edit, papers or Switch off.

const SLIPS = 5;

export default function BranchPage({ params, searchParams }: PageProps<"/branches/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <BranchContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function BranchContent({ params, searchParams }: Pick<PageProps<"/branches/[id]">, "params" | "searchParams">) {
  const [{ id }, query, me, dates, allowed] = await Promise.all([params, searchParams, getCurrentUser(), getDates(), canSeeShops()]);
  const messages = messagesFor(dates.lang);
  const text = messages.branches;
  const back = <BackLink href="/branches" text={text.back} />;
  if (!allowed) return <>{back}<ShopClosed why={text.noAccess} /></>;

  const shop = isUuid(id) ? await loadShop(id) : null;
  if (!shop) notFound();
  const isAdmin = me.role === "super_admin";
  const external = shop.kind === "external";

  const placeId = shop.locationId;
  const seesStock = placeId !== null && (await canSeeStock());
  const [manages, papers, places, stock, transfers, canMove, canSell, canPrice, canCredit, normalPct, canBill] = await Promise.all([
    can("shops.manage"),
    loadShopDocuments(shop.id),
    loadPlaces(),
    // A switched-off showroom is empty: no numbers to show.
    seesStock && shop.active ? loadStockSummary(placeId) : null,
    // shortcut: looks through the newest 100 slips of every place; ask the database for one place's when there are many showrooms.
    seesStock ? loadTransfers() : null,
    can("stock.move"),
    can("sales.create"),
    can("prices.edit"),
    can("shops.credit"),
    external ? normalShopPct() : 25,
    can("shops.sell"),
  ]);
  // The office picks an external shop's agent (T46); an agent never does. Nor
  // does he cancel, give money back or change a price or credit (T47): the
  // database refuses him too, whatever his switches say.
  const isAgent = (await myBag()) !== null;
  const picksAgent = external && manages && !isAgent;
  const agents = picksAgent ? await loadAgents() : [];
  // A shop's own logins (T57): Super Admin hands them out, nobody else.
  const logins = external && isAdmin ? await loadShopLogins(shop.id) : null;
  const seesMoney = external && (await canSeeShopMoney());
  const [bills, payments, money, today, canCollect, canCancel] = seesMoney
    ? await Promise.all([loadShopBills(shop.id), loadShopPayments(shop.id), loadShopMoney(shop.id), nepalToday(), can("cash.collect"), can("sales.cancel").then((yes) => yes && !isAgent)])
    : [[], [], null, "", false, false];
  const moneyText = messages.shopMoney;
  // Bills that still owe, oldest first: what a payment pays.
  const owedBills = bills.filter((b) => b.stillOwed > 0).reverse().map((b) => ({ code: b.code, stillOwed: b.stillOwed, lateDays: b.lateDays }));
  const dialog = { shopId: shop.id, shopName: shop.name, bills: owedBills, today, dates, text: moneyText, dateText: messages.dates };
  const mayEdit = manages && (isAdmin || external);
  // Null for an external shop and a showroom that is off: nothing can be sent or sold there.
  const place = places.find((p) => p.id === placeId);
  const here = stock?.sizes.filter((s) => s.onHand > 0) ?? [];
  const slips = transfers?.filter((t) => t.fromId === placeId || t.toId === placeId).slice(0, SLIPS);
  const stockHref = `/inventory/stock?place=${placeId}`;
  // ?bills=owing, late or month: the money card that is on (T42). Anything else: every bill.
  const billShow = (["owing", "late", "month"] as const).find((s) => s === query.bills) ?? null;
  const billHrefs = Object.fromEntries((["owing", "late", "month"] as const)
    .map((s) => [s, s === billShow ? `/branches/${shop.id}` : `/branches/${shop.id}?bills=${s}`])) as Record<BillShow, string>;

  return (
    <>
      {back}
      <div className="mt-1 mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <SupplierPhoto name={shop.name} url={shop.photoUrl} size="lg" />
          <div className="min-w-0">
            <Title className="text-title break-words">{shop.name}</Title>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-body-sm text-text-muted">
              <KindLabel kind={shop.kind} text={text} />
              <ShopStatus active={shop.active} text={text} />
            </p>
          </div>
        </div>
        {external && (
          <div className="flex flex-wrap gap-3 max-sm:order-2 max-sm:w-full">
            {money && money.account > 0 && canCancel && <PaymentDialog kind="given_back" owes={money.owes} account={money.account} {...dialog} />}
            {money && canCollect && <PaymentDialog kind="payment" owes={money.owes} account={money.account} {...dialog} />}
            {shop.active && canBill && (
              <Link href={`/sales/shop/new?shop=${shop.id}`} className={`${heroButton} max-sm:flex-1`}>
                <ReceiptText size={20} strokeWidth={1.9} aria-hidden="true" />
                {text.newBill}
              </Link>
            )}
          </div>
        )}
        {money && (
          <div className="w-full max-sm:order-1">
            <MoneyCards money={money} bills={bills} credit={{ on: shop.creditOn, limit: shop.creditLimit }} dates={dates} text={moneyText} hrefs={billHrefs} active={billShow} />
          </div>
        )}
        {place && (
          <div className="flex flex-wrap gap-3 max-sm:w-full max-sm:*:flex-1">
            {canSell && place.sellingOn && (
              <Link href={`/pos?place=${place.id}`} className={`${secondaryButton} h-11.5 whitespace-nowrap max-sm:px-3 md:h-11.5`}>
                <ShoppingCart size={20} strokeWidth={1.9} aria-hidden="true" />
                {text.openCounter}
              </Link>
            )}
            {canMove && (
              <Link href={`/inventory/transfers/new?to=${place.id}`} className={heroButton}>
                <Send size={20} strokeWidth={1.9} aria-hidden="true" />
                {text.sendStock}
              </Link>
            )}
          </div>
        )}
      </div>

      {stock && (
        <div className="mb-4 grid grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-4">
          <NumberCard icon={Package} label={text.itemsCard} value={here.length.toLocaleString("en-IN")} note={text.inHere} href={`${stockHref}&show=in`} tone="green" />
          <NumberCard icon={Boxes} label={text.piecesCard} value={here.reduce((sum, s) => sum + s.onHand, 0).toLocaleString("en-IN")} note={text.inHere} href={`${stockHref}&show=in`} tone="blue" />
          <NumberCard icon={TriangleAlert} label={text.lowCard} value={String(stock.low.length)} hint={text.seeWhich} href={`${stockHref}&show=low`} tone="sand" />
          <NumberCard icon={PackageX} label={text.outCard} value={String(stock.out.length)} hint={text.seeWhich} href={`${stockHref}&show=out`} tone="sage" />
        </div>
      )}

      {money && (
        <div className="mb-4 grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
          <div className="min-w-0 lg:col-span-2">
            <BillList bills={shownBills(bills, billShow, dates)} dates={dates} text={moneyText} preview={messages.sales} />
          </div>
          <section aria-labelledby="shop-payments" className="rounded-card bg-surface p-4 shadow-card md:p-5">
            <h2 id="shop-payments" className="text-heading">{moneyText.payments}</h2>
            <PaymentList payments={payments} canCancel={canCancel} dates={dates} text={moneyText} />
          </section>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <section aria-labelledby="details" className="rounded-card bg-surface p-4 shadow-card md:p-5">
          <div className="flex min-h-11 items-center justify-between gap-3">
            <h2 id="details" className="text-heading">{text.details}</h2>
            {mayEdit && (
              <Link href={`/branches/${shop.id}/edit`} className="inline-flex h-11 items-center gap-2 rounded-control px-3 text-body-sm font-semibold text-green hover:bg-green-tint">
                <Pencil size={17} strokeWidth={1.9} aria-hidden="true" />
                {text.edit}
              </Link>
            )}
          </div>
          <dl className="mt-1 text-body-sm">
            <Row label={shop.kind === "external" ? text.owner : text.manager}>{shop.contactName}</Row>
            <Row label={text.phone}>
              {shop.phone && <a href={`tel:${shop.phone.replace(/[ -]/g, "")}`} className="font-medium text-green hover:underline">{shop.phone}</a>}
            </Row>
            <Row label={text.address}>{shop.address}</Row>
            <Row label={text.panVatRow}>{shop.panVat}</Row>
            <Row label={text.mapRow}>
              {shop.spot && (
                <a href={mapsUrl(shop.spot)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-green hover:underline">
                  <MapPin size={18} strokeWidth={1.9} aria-hidden="true" />
                  {text.openMaps}
                  <ExternalLink size={16} strokeWidth={1.9} aria-hidden="true" />
                </a>
              )}
            </Row>
            <Row label={text.note}>{shop.note}</Row>
            {external && !picksAgent && <Row label={messages.agents.pickerLabel}>{shop.agentName ? <Person name={shop.agentName} /> : messages.agents.noAgent}</Row>}
          </dl>
          {shop.spot && <div className="mt-3"><SpotMap spot={shop.spot} label={fill(text.mapOf, { name: shop.name })} /></div>}
        </section>

        {(manages || external) && (
          <div className="flex flex-col gap-4">
            {picksAgent && <ShopAgent shopId={shop.id} agentId={shop.agentId} agents={agents} text={messages.agents} />}
            {manages && <Documents shopId={shop.id} papers={papers} mayEdit={mayEdit} text={text} />}
            {external && <PriceCredit shop={shop} normalPct={normalPct} canPrice={canPrice && !isAgent} canCredit={canCredit && !isAgent} text={text} />}
            {logins && <ShopLogins shopId={shop.id} shopOn={shop.active} logins={logins} text={messages.shopLogins} staffText={messages.staff} />}
          </div>
        )}
      </div>

      {slips && (
        <section aria-labelledby="slips" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id="slips" className="text-heading">{text.slips}</h2>
            <Link href="/inventory/transfers" className="text-body-sm font-semibold text-green hover:underline">{text.seeAll}</Link>
          </div>
          {slips.length === 0 ? (
            <p className="mt-3 text-body-sm text-text-muted">{text.noSlips}</p>
          ) : (
            <TransferTable transfers={slips} dates={dates} text={messages.transfers} />
          )}
        </section>
      )}

      {isAdmin && <SwitchShop shop={shop} text={text} />}
    </>
  );
}

/** One line of the details; "—" when it isn't filled in. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 border-b border-divider py-2.5 last:border-b-0">
      <dt className="w-24 shrink-0 text-text-muted">{label}</dt>
      <dd className="min-w-0 flex-1 break-words">{children || "—"}</dd>
    </div>
  );
}
