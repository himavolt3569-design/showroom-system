import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { loadCategories } from "@/lib/catalog";
import { canCount } from "@/lib/counts";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { loadPlaces } from "@/lib/stock";
import { BackLink } from "../../../suppliers/supplier-ui";
import { StartCountForm } from "./start-form";
import { Title } from "@/components/visual";

// New stock count (T18): the place (the Stock page's "Count stock" button
// sends `?place=<id>`), optionally one category, and a note. Needs "Count stock".

export default function NewCountPage({ searchParams }: PageProps<"/inventory/counts/new">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewCount searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

async function NewCount({ searchParams }: Pick<PageProps<"/inventory/counts/new">, "searchParams">) {
  const [, lang, params, allowed] = await Promise.all([getCurrentUser(), getLang(), searchParams, canCount()]);
  const text = messagesFor(lang).counts;

  const top = (
    <>
      <BackLink href="/inventory/counts" text={text.back} />
      <Title path="/inventory/counts/new" className="mt-1 text-title">{text.formTitle}</Title>
      <p className="mb-4 text-body-sm text-text-muted">{text.formText}</p>
    </>
  );
  if (!allowed) {
    return (
      <>
        {top}
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noAccess}</p>
        </section>
      </>
    );
  }

  // Someone who may count but not see products reads no categories: they count "All items".
  const [places, categories] = await Promise.all([loadPlaces(), loadCategories().catch(() => [])]);
  const asked = places.find((p) => p.id === one(params.place))?.id;
  return (
    <>
      {top}
      <section aria-label={text.formTitle} className="rounded-card bg-surface p-4 shadow-card md:p-5">
        <StartCountForm
          places={places.map((p) => ({ id: p.id, name: p.name }))}
          categories={categories.map((c) => ({ id: c.id, name: c.name, photoUrl: c.photoUrl }))}
          startPlace={asked ?? places.find((p) => p.isDefault)?.id ?? places[0]?.id ?? ""}
          text={text}
        />
      </section>
    </>
  );
}
