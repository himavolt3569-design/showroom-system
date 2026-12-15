import { Boxes, Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { NumberCard } from "@/components/number-card";
import { fill, messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { canSeeShops, loadShops } from "@/lib/shops";
import { heroButton } from "../settings/staff/staff-ui";
import { ShopList } from "./shop-list";
import { KIND_ICON, ShopClosed } from "./shop-ui";

// Branches (T28): own showrooms and external shops in one list. The number
// cards filter it (?show=showroom or external). Copies the Branches drawings
// (T26). Behind "Add and edit shops"; people who work with shops' money see
// external shops only, with no Add (T34).

export default function BranchesPage({ searchParams }: PageProps<"/branches">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <BranchesContent searchParams={searchParams} />
    </Suspense>
  );
}

async function BranchesContent({ searchParams }: Pick<PageProps<"/branches">, "searchParams">) {
  const [lang, params, allowed, manages] = await Promise.all([getLang(), searchParams, canSeeShops(), can("shops.manage")]);
  const text = messagesFor(lang).branches;

  const header = (
    <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-title">{text.title}</h1>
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

  const shops = await loadShops();
  const show = params.show === "showroom" || params.show === "external" ? params.show : null;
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
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-3.5">
        <div className={`grid ${manages ? "max-md:col-span-2" : ""}`}>
          <NumberCard
            icon={Boxes} label={text.allCard} value={String(shops.length)} tone="green" href="/branches" active={!show}
            note={off ? fill(text.offNote, { count: off }) : undefined} hint={show ? text.showAll : undefined}
          />
        </div>
        {/* RLS gives them no showrooms: a 0 card would only puzzle them. */}
        {manages && <NumberCard {...card("showroom")} label={text.showroomsCard} tone="blue" />}
        <NumberCard {...card("external")} label={text.externalCard} tone="sand" />
      </div>
      <ShopList
        shops={show ? shops.filter((s) => s.kind === show) : shops}
        title={text.titles[show ?? "all"]}
        empty={show ? text.noneOfKind : text.none}
        text={text}
      />
    </>
  );
}
