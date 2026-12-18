import { notFound } from "next/navigation";
import { Plus, ReceiptText } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { loadBills, loadPayments, loadPeopleNames, loadSupplier, purchasesOn } from "@/lib/purchases";
import { nepalToday } from "@/lib/batches";
import { isUuid } from "@/lib/staff";
import { BillTable } from "../../purchase/bill-ui";
import { heroButton } from "../../settings/staff/staff-ui";
import { updateSupplier } from "../actions";
import { SupplierForm } from "../supplier-form";
import { BackLink, BalanceText, PurchaseClosed, rs } from "../supplier-ui";
import { DeleteSupplier } from "./delete-supplier";
import { PaymentPanel } from "./payment-panel";
import { EmptyState, Title } from "@/components/visual";

// One supplier (T15): details, what is owed, their bills, payments (record and
// cancel), and delete.

export default function SupplierPage({ params }: PageProps<"/suppliers/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SupplierContent params={params} />
    </Suspense>
  );
}

async function SupplierContent({ params }: Pick<PageProps<"/suppliers/[id]">, "params">) {
  const [{ id }, me, dates, on, allowed] = await Promise.all([params, getCurrentUser(), getDates(), purchasesOn(), can("purchase.manage")]);
  const messages = messagesFor(dates.lang);
  const text = messages.suppliers;

  if (!on || !allowed) {
    return (
      <>
        <BackLink href="/suppliers" text={text.back} />
        <Title path="/suppliers" className="mt-1 mb-4 text-title">{text.title}</Title>
        <PurchaseClosed why={on ? "noAccess" : "off"} isAdmin={me.role === "super_admin"} text={text} />
      </>
    );
  }
  if (!isUuid(id)) notFound();

  const [supplier, bills, payments, today] = await Promise.all([loadSupplier(id), loadBills({ supplierId: id }), loadPayments(id), nepalToday()]);
  if (!supplier) notFound();
  const names = await loadPeopleNames(payments.map((p) => p.createdBy));

  return (
    <>
      <BackLink href="/suppliers" text={text.back} />
      <div className="mt-1 mb-4 flex flex-wrap items-center justify-between gap-3">
        <Title path="/suppliers" className="text-title">{supplier.name}</Title>
        {!supplier.deleted && (
          <Link href={`/purchase/new?supplier=${supplier.id}`} className={heroButton}>
            <Plus size={20} strokeWidth={2} aria-hidden="true" />
            {text.newBill}
          </Link>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <SupplierForm
          key={supplier.id}
          mode="edit"
          action={updateSupplier.bind(null, supplier.id)}
          values={{
            name: supplier.name, phone: supplier.phone ?? "", address: supplier.address ?? "",
            panVat: supplier.panVat ?? "", contactName: supplier.contactName ?? "",
          }}
          photoUrl={supplier.photoUrl}
          text={text}
        />

        <section aria-labelledby="balance" className="rounded-card bg-surface p-5 shadow-card">
          <h2 id="balance" className="text-heading">{text.balanceTitle}</h2>
          <dl className="mt-3 grid gap-2 text-body-sm">
            <div className="flex justify-between gap-3"><dt className="text-text-muted">{text.billed}</dt><dd>{rs(supplier.billed)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-text-muted">{text.paid}</dt><dd>{rs(supplier.paid)}</dd></div>
            <div className="flex justify-between gap-3 border-t border-divider pt-2 text-body">
              <dt className="font-semibold">{text.balance}</dt>
              <dd><BalanceText paisa={supplier.balance} text={text} /></dd>
            </div>
          </dl>
        </section>
      </div>

      <PaymentPanel
        supplierId={supplier.id}
        canPay={!supplier.deleted}
        today={today}
        payments={payments.map((p) => ({ ...p, byName: p.createdBy ? (names.get(p.createdBy) ?? null) : null }))}
        dates={dates}
        text={text}
        dateText={messages.dates}
      />

      <section aria-labelledby="bills" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="bills" className="text-heading">{text.billsTitle}</h2>
        {bills.length === 0 ? (
          <EmptyState icon={ReceiptText}>{text.noBills}</EmptyState>
        ) : (
          <BillTable bills={bills} showSupplier={false} dates={dates} text={messages.purchase} />
        )}
      </section>

      {!supplier.deleted && <DeleteSupplier id={supplier.id} name={supplier.name} text={text} cancel={text.cancel} />}
    </>
  );
}
