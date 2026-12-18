import { CircleCheck, CircleOff, Clock, Undo2 } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { canSeeCosts, loadCosts } from "@/lib/costs";
import { formatWhen } from "@/lib/dates";
import { formatExpiry, parseDay } from "@/lib/expiry";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { isUuid } from "@/lib/staff";
import { lossOne } from "@/lib/write-off-rules";
import { canApproveWriteOffs, canAskWriteOffs, loadWriteOff } from "@/lib/write-offs";
import { BackLink, rs } from "../../../suppliers/supplier-ui";
import { Photo } from "../../products/product-table";
import { qtyText } from "../../stock/stock-ui";
import { WriteOffStatus } from "../write-off-ui";
import { Decide, Withdraw } from "./decide";
import { Steps, Title } from "@/components/visual";

// One write-off (T14): the photo, what and where, why, who asked and who
// decided. An approver sees Approve / Refuse while it waits (never on their
// own); the person who asked sees Withdraw. Prem Sir also sees the loss at his cost.

export default function WriteOffPage({ params }: PageProps<"/inventory/write-offs/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <WriteOffContent params={params} />
    </Suspense>
  );
}

async function WriteOffContent({ params }: Pick<PageProps<"/inventory/write-offs/[id]">, "params">) {
  const [{ id }, me, dates, canAsk, canApprove, canOpen] = await Promise.all([
    params, getCurrentUser(), getDates(), canAskWriteOffs(), canApproveWriteOffs(),
    Promise.all([can("products.view"), can("products.edit")]).then(([v, e]) => v || e),
  ]);
  const messages = messagesFor(dates.lang);
  const text = messages.writeOffs;
  if (!isUuid(id)) notFound();

  const found = await loadWriteOff(id);
  if (!found) {
    if (!canAsk && !canApprove) {
      return (
        <>
          <BackLink href="/inventory/write-offs" text={text.back} />
          <section className="mt-2 rounded-card bg-surface p-6 shadow-card">
            <p className="text-body text-text-muted">{text.noAccess}</p>
          </section>
        </>
      );
    }
    notFound();
  }
  const { writeOff: w, photoUrl } = found;
  const costs = (await canSeeCosts()) ? await loadCosts([w.variantId]) : null;
  const loss = costs ? lossOne(w, costs) : null;
  const name = `${w.productName} · ${w.size ?? text.oneSize}`;
  const qty = qtyText(w.qty, w.unit, messages.stock);
  const expires = w.expiresOn ? parseDay(w.expiresOn) : null;
  const mine = w.requestedBy === me.id;
  const pending = w.status === "pending";

  const banner = {
    pending: { Icon: Clock, tone: "bg-warning-bg text-warning", title: text.waitingBanner, by: null },
    approved: { Icon: CircleCheck, tone: "bg-good-bg text-good", title: text.approvedBanner, by: text.approvedBy },
    refused: { Icon: CircleOff, tone: "bg-danger-bg text-danger", title: text.refusedBanner, by: text.refusedBy },
    withdrawn: { Icon: Undo2, tone: "bg-surface-muted text-text-muted", title: text.withdrawnBanner, by: text.withdrawnBy },
  }[w.status];

  return (
    <>
      <BackLink href="/inventory/write-offs" text={text.back} />
      <div className="mt-1 mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <Title path="/inventory/write-offs" className="text-title">{fill(text.pageTitle, { code: w.code })}</Title>
          <p className="text-body-sm text-text-muted">{fill(text.askedBy, { name: w.requestedByName ?? "—", when: formatWhen(w.requestedAt, dates) })}</p>
        </div>
        <WriteOffStatus status={w.status} text={text} />
      </div>
      <div className="mb-4 max-w-md">
        <Steps label={text.stepsLabel} steps={[text.stepSent, w.status === "pending" ? text.stepDecide : text.statuses[w.status]]}
          at={1} finished={w.status === "approved"} failed={w.status === "refused" || w.status === "withdrawn"} />
      </div>

      <section role="note" className={`mb-4 flex gap-2.5 rounded-card p-4 text-body-sm ${banner.tone}`}>
        <banner.Icon size={20} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0" />
        <span>
          <span className="block font-semibold">{banner.title}</span>
          {banner.by && w.decidedAt && (
            <span className="block">{fill(banner.by, { name: w.decidedByName ?? "—", when: formatWhen(w.decidedAt, dates) })}</span>
          )}
          {w.decisionNote && <span className="block">{fill(text.decisionNote, { note: w.decisionNote })}</span>}
          {pending && <span className="block">{mine && canApprove && me.role !== "super_admin" ? text.ownNote : text.waitNote}</span>}
        </span>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-labelledby="write-off-what" className="rounded-card bg-surface p-4 shadow-card md:p-5">
          <h2 id="write-off-what" className="text-heading">{text.detailsTitle}</h2>
          <div className="mt-3 flex items-center gap-3">
            <Photo url={w.pictureUrl} size="size-14" contain />
            <span className="min-w-0">
              {canOpen ? (
                <Link href={`/inventory/products/${w.productId}`} className="block text-body font-semibold hover:text-green hover:underline">{name}</Link>
              ) : (
                <span className="block text-body font-semibold">{name}</span>
              )}
              <span className="block text-caption text-text-muted">{w.variantCode}</span>
            </span>
          </div>
          <dl className="mt-4 grid gap-x-6 gap-y-3 text-body-sm sm:grid-cols-2">
            <Item label={text.colQty} value={qty} strong />
            <Item label={text.place} value={w.placeName} />
            <Item label={text.batch} value={w.batchNo ? `${w.batchNo}${w.batchCode ? ` (${w.batchCode})` : ""}` : text.noBatch} />
            {expires && <Item label={text.expires} value={formatExpiry(expires, dates)} />}
            <Item label={text.reason} value={text.reasons[w.reason]} />
            {w.note && <Item label={text.note} value={w.note} />}
          </dl>
          {costs && w.status === "approved" && (
            <p className="mt-4 rounded-control bg-surface-muted px-4 py-3 text-body-sm font-semibold">
              {loss === null ? text.lossNoCost : fill(text.lossLine, { amount: rs(loss) })}
            </p>
          )}
        </section>

        <section aria-labelledby="write-off-photo" className="rounded-card bg-surface p-4 shadow-card md:p-5">
          <h2 id="write-off-photo" className="text-heading">{text.photoTitle}</h2>
          {photoUrl ? (
            <a href={photoUrl} target="_blank" rel="noreferrer" className="mt-3 block">
              {/* A signed link that expires (private bucket): not for next/image. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photoUrl} alt={fill(text.photoAlt, { name })} className="max-h-96 w-full rounded-control bg-surface-muted object-contain" />
            </a>
          ) : (
            <p className="mt-3 text-body-sm text-text-muted">{text.photoMissing}</p>
          )}
        </section>
      </div>

      {pending && canApprove && (!mine || me.role === "super_admin") && (
        <Decide id={w.id} qty={qty} place={w.placeName} text={text} />
      )}
      {pending && mine && <Withdraw id={w.id} text={text} />}
    </>
  );
}

function Item({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-caption text-text-muted">{label}</dt>
      <dd className={strong ? "font-semibold" : ""}>{value}</dd>
    </div>
  );
}
