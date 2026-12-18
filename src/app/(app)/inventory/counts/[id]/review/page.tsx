import { ScanBarcode } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { canSeeCosts, loadCosts } from "@/lib/costs";
import { canCount, loadCount, loadCountLines, loadCountMissing } from "@/lib/counts";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { isUuid } from "@/lib/staff";
import { secondaryButton } from "../../../../settings/staff/staff-ui";
import { BackLink } from "../../../../suppliers/supplier-ui";
import { whereText } from "../../count-ui";
import { CancelCount, SendCount } from "../count-actions";
import { ReviewBody } from "../review-body";
import { Title } from "@/components/visual";

// The review of an open count (T18): now the books' number and the
// difference show, with what has stock but wasn't counted. Then Send (or
// Prem Sir's Post), Back to counting, or Cancel.

export default function ReviewCountPage({ params }: PageProps<"/inventory/counts/[id]/review">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ReviewContent params={params} />
    </Suspense>
  );
}

async function ReviewContent({ params }: Pick<PageProps<"/inventory/counts/[id]/review">, "params">) {
  const [{ id }, me, dates, mayCount] = await Promise.all([params, getCurrentUser(), getDates(), canCount()]);
  if (!isUuid(id)) notFound();
  const messages = messagesFor(dates.lang);
  const text = messages.counts;
  const c = mayCount ? await loadCount(id) : null;
  if (!c) notFound();
  if (c.status !== "open") redirect(`/inventory/counts/${c.id}`);
  const isAdmin = me.role === "super_admin";

  const [lines, missing, showCosts] = await Promise.all([loadCountLines(c.id), loadCountMissing(c.id), canSeeCosts()]);
  const costs = showCosts ? await loadCosts([...new Set(lines.map((l) => l.variantId))]) : null;

  return (
    <>
      <BackLink href={`/inventory/counts/${c.id}`} text={text.backToCount} />
      <Title path="/inventory/counts/review" className="mt-1 text-title">{fill(text.reviewTitle, { code: c.code })}</Title>
      <p className="text-body-sm text-text-muted">{whereText(c)}</p>
      <p className="mb-4 text-body-sm text-text-muted">{isAdmin ? text.reviewTextAdmin : text.reviewText}</p>

      <ReviewBody lines={lines} missing={missing} place={c.placeName} costs={costs} dates={dates} messages={messages} />

      <section aria-labelledby="count-send" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="count-send" className="text-heading">{text.sendTitle}</h2>
        <p className="mt-1 text-body-sm text-text-muted">{isAdmin ? text.sendTextAdmin : text.sendText}</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <SendCount id={c.id} isAdmin={isAdmin} text={text} />
          <Link href={`/inventory/counts/${c.id}`} className={secondaryButton}>
            <ScanBarcode size={18} strokeWidth={1.9} aria-hidden="true" />
            {text.backToCount}
          </Link>
          {(c.startedBy === me.id || isAdmin) && <CancelCount id={c.id} text={text} />}
        </div>
      </section>
    </>
  );
}
