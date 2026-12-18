import { Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { loadPurchaseSummary, purchasesOn } from "@/lib/purchases";
import { heroButton } from "../settings/staff/staff-ui";
import { SupplierList } from "./supplier-list";
import { PurchaseCards, PurchaseClosed } from "./supplier-ui";
import { Title } from "@/components/visual";

// Suppliers (T15): who Prem Sir buys from and what he owes each. No mockup
// has this page, so it copies the Stock page (itself from the Inventory
// mockup): coloured number cards, then a white list card. Behind the company
// switch (Settings → General) and "Manage purchases".

export default function SuppliersPage({ searchParams }: PageProps<"/suppliers">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SuppliersContent searchParams={searchParams} />
    </Suspense>
  );
}

async function SuppliersContent({ searchParams }: Pick<PageProps<"/suppliers">, "searchParams">) {
  const [me, dates, params, on, allowed] = await Promise.all([getCurrentUser(), getDates(), searchParams, purchasesOn(), can("purchase.manage")]);
  const text = messagesFor(dates.lang).suppliers;
  const open = on && allowed;

  const header = (
    <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <Title path="/suppliers" className="text-title">{text.title}</Title>
        <p className="text-body-sm text-text-muted">{text.subtitle}</p>
      </div>
      {open && (
        <Link href="/suppliers/new" className={heroButton}>
          <Plus size={20} strokeWidth={2} aria-hidden="true" />
          {text.add}
        </Link>
      )}
    </div>
  );

  if (!open) {
    return (
      <>
        {header}
        <PurchaseClosed why={on ? "noAccess" : "off"} isAdmin={me.role === "super_admin"} text={text} />
      </>
    );
  }

  const summary = await loadPurchaseSummary(dates.cal);
  const owedOnly = params.show === "owed";
  const listed = owedOnly ? summary.suppliers.filter((s) => s.balance > 0).sort((a, b) => b.balance - a.balance) : summary.suppliers;

  return (
    <>
      {header}
      <PurchaseCards summary={summary} owedHref={owedOnly ? "/suppliers" : "/suppliers?show=owed"} owedActive={owedOnly} dates={dates} text={text} />
      <SupplierList
        suppliers={listed}
        title={owedOnly ? text.owedTitle : text.listTitle}
        empty={owedOnly ? text.noneOwed : text.none}
        text={text}
      />
    </>
  );
}
