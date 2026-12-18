import { Ban, CircleCheck, CircleOff, Clock, ScanBarcode } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { canSeeCosts, loadCosts } from "@/lib/costs";
import { canApproveCounts, canCount, loadCount, loadCountItems, loadCountLines, loadCountMissing } from "@/lib/counts";
import { formatWhen } from "@/lib/dates";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { isUuid } from "@/lib/staff";
import { BackLink } from "../../../suppliers/supplier-ui";
import { CountStatusBadge, whereText } from "../count-ui";
import { Decide, TakeBack } from "./count-actions";
import { CountScreen } from "./count-screen";
import { ReviewBody } from "./review-body";
import { Steps, Title } from "@/components/visual";

// One stock count (T18). While it is open, someone with "Count stock" gets
// the count screen (blind: no books' number). Once sent: a banner, what was
// counted against the books, and Approve / Refuse (an approver who didn't
// work on it; Prem Sir always) or Take back (who sent it).

export default function CountPage({ params }: PageProps<"/inventory/counts/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CountContent params={params} />
    </Suspense>
  );
}

async function CountContent({ params }: Pick<PageProps<"/inventory/counts/[id]">, "params">) {
  const [{ id }, me, dates, mayCount, mayApprove] = await Promise.all([params, getCurrentUser(), getDates(), canCount(), canApproveCounts()]);
  const messages = messagesFor(dates.lang);
  const text = messages.counts;
  if (!isUuid(id)) notFound();

  const c = await loadCount(id);
  if (!c) {
    if (!mayCount && !mayApprove) {
      return (
        <>
          <BackLink href="/inventory/counts" text={text.back} />
          <section className="mt-2 rounded-card bg-surface p-6 shadow-card">
            <p className="text-body text-text-muted">{text.noAccess}</p>
          </section>
        </>
      );
    }
    notFound();
  }
  const isAdmin = me.role === "super_admin";

  const top = (
    <>
      <BackLink href="/inventory/counts" text={text.back} />
      <div className="mt-1 mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <Title path="/inventory/counts" className="text-title">{fill(text.pageTitle, { code: c.code })}</Title>
          <p className="text-body-sm text-text-muted">
            {whereText(c)} · {fill(text.startedBy, { name: c.startedByName ?? "—", when: formatWhen(c.startedAt, dates) })}
          </p>
          {c.note && <p className="text-body-sm">{c.note}</p>}
        </div>
        <CountStatusBadge status={c.status} text={text} />
      </div>
      <div className="mb-4 max-w-md">
        <Steps label={text.stepsLabel}
          steps={[text.statuses.open, text.statuses.waiting, c.status === "open" || c.status === "waiting" ? text.stepDecide : text.statuses[c.status]]}
          at={c.status === "open" ? 0 : c.status === "waiting" ? 1 : 2}
          finished={c.status === "approved"} failed={c.status === "refused" || c.status === "cancelled"} />
      </div>
    </>
  );

  if (c.status === "open" && mayCount) {
    const [items, lines] = await Promise.all([loadCountItems(c.id), loadCountLines(c.id)]);
    return (
      <>
        {top}
        <CountScreen
          countId={c.id}
          items={items}
          // Blind: only what was counted reaches the browser.
          startLines={lines.map((l) => ({
            id: l.id, variantId: l.variantId, batchId: l.batchId, counted: l.counted, countedByName: l.countedByName, countedAt: l.countedAt,
          }))}
          me={me.name}
          canCancel={c.startedBy === me.id || isAdmin}
          dates={dates}
          text={text}
          stock={messages.stock}
          scan={messages.scan}
        />
      </>
    );
  }

  const [lines, missing, showCosts] = await Promise.all([
    loadCountLines(c.id),
    c.status === "open" || c.status === "waiting" ? loadCountMissing(c.id) : Promise.resolve(null),
    canSeeCosts(),
  ]);
  const costs = showCosts ? await loadCosts([...new Set(lines.map((l) => l.variantId))]) : null;
  const own = c.startedBy === me.id || c.sentBy === me.id || lines.some((l) => l.countedBy === me.id);
  const waiting = c.status === "waiting";

  const by = (template: string) => (c.decidedAt ? fill(template, { name: c.decidedByName ?? "—", when: formatWhen(c.decidedAt, dates) }) : null);
  const banner = {
    open: { Icon: ScanBarcode, tone: "bg-card-blue-box text-card-blue-ink", title: text.openBanner, by: null },
    waiting: { Icon: Clock, tone: "bg-warning-bg text-warning", title: text.waitingBanner, by: null },
    approved: c.differences === 0
      ? { Icon: CircleCheck, tone: "bg-good-bg text-good", title: text.matchedBanner, by: by(text.closedBy) }
      : { Icon: CircleCheck, tone: "bg-good-bg text-good", title: text.approvedBanner, by: by(text.approvedBy) },
    refused: { Icon: CircleOff, tone: "bg-danger-bg text-danger", title: text.refusedBanner, by: by(text.refusedBy) },
    cancelled: { Icon: Ban, tone: "bg-surface-muted text-text-muted", title: text.cancelledBanner, by: by(text.cancelledBy) },
  }[c.status];

  return (
    <>
      {top}
      <section role="note" className={`mb-4 flex gap-2.5 rounded-card p-4 text-body-sm ${banner.tone}`}>
        <banner.Icon size={20} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0" />
        <span>
          <span className="block font-semibold">{banner.title}</span>
          {c.sentAt && <span className="block">{fill(text.sentBy, { name: c.sentByName ?? "—", when: formatWhen(c.sentAt, dates) })}</span>}
          {banner.by && <span className="block">{banner.by}</span>}
          {c.decisionNote && <span className="block">{fill(text.decisionNote, { note: c.decisionNote })}</span>}
          {waiting && <span className="block">{own && mayApprove && !isAdmin ? text.ownNote : text.waitNote}</span>}
        </span>
      </section>

      <ReviewBody lines={lines} missing={missing} place={c.placeName} costs={costs} dates={dates} messages={messages} />

      {waiting && mayApprove && (!own || isAdmin) && <Decide id={c.id} differ={c.differences} place={c.placeName} text={text} />}
      {waiting && mayCount && c.sentBy === me.id && <TakeBack id={c.id} text={text} />}
    </>
  );
}
