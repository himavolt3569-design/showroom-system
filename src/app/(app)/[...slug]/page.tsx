import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ComingSoon, PageHeader, PageSkeleton } from "@/components/coming-soon";
import { ALL_LINKS } from "@/components/shell/nav";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";

// Every menu page that isn't built yet. A real page (e.g. app/(app)/inventory/products/page.tsx)
// takes over its address as soon as it exists.

export function generateStaticParams() {
  return ALL_LINKS.filter((link) => link.href !== "/").map((link) => ({ slug: link.href.slice(1).split("/") }));
}

// The address is read inside <Suspense>, so every menu link shares one instant prefetch.
export default function MenuPage({ params }: PageProps<"/[...slug]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <MenuPageContent params={params} />
    </Suspense>
  );
}

async function MenuPageContent({ params }: Pick<PageProps<"/[...slug]">, "params">) {
  const { slug } = await params;
  const link = ALL_LINKS.find((l) => l.href === `/${slug.join("/")}`);
  if (!link) notFound();

  const { nav, page } = messagesFor(await getLang());
  return (
    <>
      <PageHeader title={nav[link.key]} repeatsMenuName />
      <ComingSoon phase={link.phase} page={page} />
    </>
  );
}
