import { ArrowLeft, Tags } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { loadBrands } from "@/lib/catalog";
import { fill, messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { deleteBrand, pickOrAddBrand, renameBrand } from "../actions";
import { NameList } from "../catalog-ui";
import { Title } from "@/components/visual";

// Brands (T8): his own and other companies'. One type-or-pick box finds a brand
// or adds it; "harpic" finds "Harpic". Reached from the Categories page.

export default function BrandsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <BrandsContent />
    </Suspense>
  );
}

async function BrandsContent() {
  const lang = await getLang();
  const { catalog: text } = messagesFor(lang);
  const [canView, canEdit] = await Promise.all([can("products.view"), can("products.edit")]);

  const back = (
    <Link href="/inventory/categories" className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-control pr-2 text-body-sm font-medium text-green hover:underline">
      <ArrowLeft size={18} strokeWidth={1.9} aria-hidden="true" />
      {text.back}
    </Link>
  );

  if (!canView && !canEdit) {
    return (
      <>
        {back}
        <section className="mt-3 rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noAccess}</p>
        </section>
      </>
    );
  }

  const brands = await loadBrands();

  return (
    <div className="mx-auto max-w-3xl">
      {back}
      <div className="mt-1 mb-4">
        <Title path="/inventory/categories/brands" className="text-title">{text.brandsTitle}</Title>
        <p className="text-body-sm text-text-muted">{text.brandsSubtitle}</p>
      </div>
      <section className="rounded-card bg-surface p-5 shadow-card md:p-6">
        <h2 className="mb-3 flex items-center gap-2 text-heading">
          <Tags size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
          {fill(text.brandCount, { count: brands.length })}
        </h2>
        <NameList
          items={brands}
          canEdit={canEdit}
          label={text.findOrAddBrand}
          empty={text.noBrands}
          text={text}
          add={pickOrAddBrand}
          rename={renameBrand}
          remove={deleteBrand}
        />
      </section>
    </div>
  );
}
