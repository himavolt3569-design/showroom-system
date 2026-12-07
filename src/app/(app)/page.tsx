import { Suspense } from "react";
import { ComingSoon, PageHeader, PageSkeleton } from "@/components/coming-soon";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";

// The Super Admin dashboard. Its boxes are built in T20.
export default function DashboardPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DashboardContent />
    </Suspense>
  );
}

async function DashboardContent() {
  const { page } = messagesFor(await getLang());
  return (
    <>
      <PageHeader title={page.welcome} subtitle={page.welcomeText} />
      <ComingSoon phase={1} page={page} />
    </>
  );
}
