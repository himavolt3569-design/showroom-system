import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { loadTransferChoices } from "@/lib/transfers";
import { BackLink } from "../../../suppliers/supplier-ui";
import { TransferForm } from "./transfer-form";
import { Title } from "@/components/visual";

// New transfer slip (T23): from one place to another, one or more piles.
// Needs "Move stock". `?from=<place id>&size=<size id>` starts the form there;
// `?to=<place id>` says where it goes (a branch's "Send stock", T29).

export default function NewTransferPage({ searchParams }: PageProps<"/inventory/transfers/new">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewTransfer searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

async function NewTransfer({ searchParams }: Pick<PageProps<"/inventory/transfers/new">, "searchParams">) {
  const [dates, params, canMove] = await Promise.all([getDates(), searchParams, can("stock.move")]);
  const messages = messagesFor(dates.lang);
  const text = messages.transfers;

  const top = (
    <>
      <BackLink href="/inventory/transfers" text={text.back} />
      <Title path="/inventory/transfers/new" className="mt-1 mb-4 text-title">{text.formTitle}</Title>
    </>
  );
  if (!canMove) {
    return (
      <>
        {top}
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noMove}</p>
        </section>
      </>
    );
  }

  const { places, sizes, piles } = await loadTransferChoices();
  if (places.length < 2) {
    return (
      <>
        {top}
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.onePlace}</p>
        </section>
      </>
    );
  }

  const from = places.find((p) => p.id === one(params.from)) ?? places.find((p) => p.isDefault) ?? places[0];
  const to = places.find((p) => p.id !== from.id && p.id === one(params.to))
    ?? places.find((p) => p.id !== from.id && p.kind === "showroom") ?? places.find((p) => p.id !== from.id)!;
  const size = sizes.find((s) => s.variantId === one(params.size));

  return (
    <>
      {top}
      <TransferForm
        places={places.map((p) => ({ id: p.id, name: p.name }))}
        start={{ fromId: from.id, toId: to.id, variantId: size?.variantId ?? "" }}
        sizes={sizes}
        piles={piles}
        dates={dates}
        text={text}
        stockText={messages.stock}
      />
    </>
  );
}
