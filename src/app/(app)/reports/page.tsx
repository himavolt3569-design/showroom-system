import { Tags } from "lucide-react";
import { Suspense } from "react";
import { ComingSoon, PageHeader, PageSkeleton } from "@/components/coming-soon";
import { NumberCard } from "@/components/number-card";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";

// Reports → Overview. The reports themselves come later; the price list is here (T19).

export default function ReportsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ReportsContent />
    </Suspense>
  );
}

async function ReportsContent() {
  const { nav, page } = messagesFor(await getLang());
  const showPriceList = await can("pricelist.view");
  return (
    <>
      <PageHeader title={nav.reportsOverview} repeatsMenuName />
      {showPriceList && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <NumberCard icon={Tags} label={nav.priceList} value={page.openPage} tone="green" href="/reports/price-list" />
        </div>
      )}
      <ComingSoon phase={1} page={page} />
    </>
  );
}
