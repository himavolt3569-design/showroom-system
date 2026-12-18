import { ArrowLeftRight, Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { loadTransfers } from "@/lib/transfers";
import { heroButton } from "../../settings/staff/staff-ui";
import { TransferTable } from "./transfer-ui";
import { EmptyState, Title } from "@/components/visual";

// Stock Transfer (T23): slips that send stock from one place to another, e.g.
// Main warehouse → Showroom. The menu link was already in the approved
// mockups' Inventory menu. No mockup has the page, so it copies the Purchase
// page: a header with the big button, then a white card with the list.
// Reading needs "See stock" or "Move stock"; sending needs "Move stock".

export default function TransfersPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TransfersContent />
    </Suspense>
  );
}

async function TransfersContent() {
  const [dates, canView, canMove] = await Promise.all([getDates(), can("stock.view"), can("stock.move")]);
  const text = messagesFor(dates.lang).transfers;

  const header = (
    <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <Title path="/inventory/transfers" className="text-title">{text.title}</Title>
        <p className="text-body-sm text-text-muted">{text.subtitle}</p>
      </div>
      {canMove && (
        <Link href="/inventory/transfers/new" className={heroButton}>
          <Plus size={20} strokeWidth={2} aria-hidden="true" />
          {text.newTransfer}
        </Link>
      )}
    </div>
  );

  if (!canView && !canMove) {
    return (
      <>
        {header}
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noAccess}</p>
        </section>
      </>
    );
  }

  const transfers = await loadTransfers();
  return (
    <>
      {header}
      <section aria-labelledby="slips" className="rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="slips" className="text-heading">{text.listTitle}</h2>
        {transfers.length === 0 ? (
          <EmptyState icon={ArrowLeftRight}>{text.noTransfers}</EmptyState>
        ) : (
          <TransferTable transfers={transfers} dates={dates} text={text} />
        )}
        <p className="mt-3 text-caption text-text-muted">{text.finalNote}</p>
      </section>
    </>
  );
}
