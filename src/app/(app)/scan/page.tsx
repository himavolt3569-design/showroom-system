import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { ScanPanel } from "@/components/scanner/scan-panel";
import { messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { Title } from "@/components/visual";

// The Scan page (T17), for a phone: the same scanner as the top bar's Scan
// sheet, on its own page. Anyone logged in may scan; what the card shows
// depends on their permissions (find_by_code()).

export default function ScanPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ScanContent />
    </Suspense>
  );
}

async function ScanContent() {
  const dates = await getDates();
  const { scan, expiry, stock } = messagesFor(dates.lang);
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mt-2 mb-4">
        <Title path="/scan" className="text-title">{scan.title}</Title>
        <p className="text-body-sm text-text-muted">{scan.subtitle}</p>
      </div>
      <ScanPanel text={{ scan, expiry, units: { unitOne: stock.unitOne, unitMany: stock.unitMany } }} dates={dates} />
    </div>
  );
}
