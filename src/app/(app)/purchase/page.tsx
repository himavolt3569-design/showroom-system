import { Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { loadBills, loadPurchaseSummary, purchasesOn } from "@/lib/purchases";
import { heroButton } from "../settings/staff/staff-ui";
import { PurchaseCards, PurchaseClosed } from "../suppliers/supplier-ui";
import { BillTable } from "./bill-ui";

// Purchase (T15): bills from suppliers. Each bill adds its items to stock. No
// mockup has this page, so it copies the Stock page: number cards, then a
// white card with the list. Behind the company switch and "Manage purchases".

export default function PurchasePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PurchaseContent />
    </Suspense>
  );
}

async function PurchaseContent() {
  const [me, lang, on, allowed] = await Promise.all([getCurrentUser(), getLang(), purchasesOn(), can("purchase.manage")]);
  const messages = messagesFor(lang);
  const text = messages.purchase;
  const open = on && allowed;

  const header = (
    <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-title">{text.title}</h1>
        <p className="text-body-sm text-text-muted">{text.subtitle}</p>
      </div>
      {open && (
        <Link href="/purchase/new" className={heroButton}>
          <Plus size={20} strokeWidth={2} aria-hidden="true" />
          {text.newBill}
        </Link>
      )}
    </div>
  );

  if (!open) {
    return (
      <>
        {header}
        <PurchaseClosed why={on ? "noAccess" : "off"} isAdmin={me.role === "super_admin"} text={messages.suppliers} />
      </>
    );
  }

  const [summary, bills] = await Promise.all([loadPurchaseSummary(), loadBills()]);

  return (
    <>
      {header}
      <PurchaseCards summary={summary} owedHref="/suppliers?show=owed" lang={lang} text={messages.suppliers} />
      <section aria-labelledby="bills" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="bills" className="text-heading">{text.billsTitle}</h2>
        {bills.length === 0 ? (
          <p className="mt-3 text-body-sm text-text-muted">{text.noBills}</p>
        ) : (
          <BillTable bills={bills} lang={lang} text={text} />
        )}
      </section>
    </>
  );
}
