import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { loadPlaces } from "@/lib/stock";
import { isWriteOffReason } from "@/lib/write-off-rules";
import { canAskWriteOffs, loadWriteOffPiles } from "@/lib/write-offs";
import { BackLink } from "../../../suppliers/supplier-ui";
import { WriteOffForm, type WriteOffStart } from "./write-off-form";
import { Title } from "@/components/visual";

// New write-off (T14): place, item (a pile with stock there), how many, why,
// a note and a photo. Needs "Ask for adjustments and write-offs". The Expiry
// page's "Write off" button starts it with `?batch=<id>&reason=expired`;
// `?place=<id>&size=<id>` also work.

export default function NewWriteOffPage({ searchParams }: PageProps<"/inventory/write-offs/new">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewWriteOff searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

async function NewWriteOff({ searchParams }: Pick<PageProps<"/inventory/write-offs/new">, "searchParams">) {
  const [me, dates, params, canAsk] = await Promise.all([getCurrentUser(), getDates(), searchParams, canAskWriteOffs()]);
  const messages = messagesFor(dates.lang);
  const text = messages.writeOffs;
  const isAdmin = me.role === "super_admin";

  const top = (
    <>
      <BackLink href="/inventory/write-offs" text={text.back} />
      <Title path="/inventory/write-offs/new" className="mt-1 text-title">{text.formTitle}</Title>
      <p className="mb-4 text-body-sm text-text-muted">{isAdmin ? text.formTextAdmin : text.formText}</p>
    </>
  );
  if (!canAsk) {
    return (
      <>
        {top}
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noAccess}</p>
        </section>
      </>
    );
  }

  const places = await loadPlaces();
  const piles = await loadWriteOffPiles(places.map((p) => p.id));

  // Where to start: a batch (from the Expiry page) picks the first place that
  // has it; else a size, else the place asked for, else the Main warehouse.
  const batch = one(params.batch);
  const size = one(params.size);
  const askedPlace = places.find((p) => p.id === one(params.place))?.id;
  const match = piles.find((p) =>
    (batch ? p.batchId === batch : size ? p.variantId === size : false) && (!askedPlace || p.placeId === askedPlace) && p.available > 0);
  const reason = one(params.reason);
  const start: WriteOffStart = {
    placeId: match?.placeId ?? askedPlace ?? places.find((p) => p.isDefault)?.id ?? places[0]?.id ?? "",
    pile: match ? `${match.variantId}|${match.batchId ?? "none"}` : "",
    reason: isWriteOffReason(reason) ? reason : "",
  };

  return (
    <>
      {top}
      <section aria-label={text.formTitle} className="rounded-card bg-surface p-4 shadow-card md:p-5">
        <WriteOffForm
          places={places.map((p) => ({ id: p.id, name: p.name }))}
          piles={piles}
          start={start}
          isAdmin={isAdmin}
          dates={dates}
          text={text}
          stock={messages.stock}
        />
      </section>
    </>
  );
}
