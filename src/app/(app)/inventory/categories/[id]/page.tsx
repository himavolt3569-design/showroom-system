import { ArrowLeft, FolderTree, Tags } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { loadCategory } from "@/lib/catalog";
import { fill, messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { photoQueries } from "@/lib/photo-rules";
import { isUuid } from "@/lib/staff";
import { deleteSubCategory, pickOrAddSubCategory, renameSubCategory } from "../actions";
import { NameList } from "../catalog-ui";
import { CategorySettings } from "./category-forms";
import { PhotoCard } from "./photo-card";
import { Title } from "@/components/visual";

// One category (T8): its name and big-tile switch, and its sub-categories
// (type or pick, rename, delete). Read-only without "Add and edit products".

export default function CategoryPage({ params }: PageProps<"/inventory/categories/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CategoryContent params={params} />
    </Suspense>
  );
}

async function CategoryContent({ params }: Pick<PageProps<"/inventory/categories/[id]">, "params">) {
  const [{ id }, lang] = await Promise.all([params, getLang()]);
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

  const category = isUuid(id) ? await loadCategory(id) : null;
  if (!category) notFound();

  return (
    <div className="mx-auto max-w-3xl">
      {back}
      <div className="mt-1 mb-4">
        <Title path="/inventory/categories" className="text-title">{category.name}</Title>
        <p className="text-body-sm text-text-muted">
          {category.subCount === 1 ? text.oneSub : fill(text.subs, { count: category.subCount })}
          {" · "}
          {category.productCount === 1 ? text.oneProduct : fill(text.products, { count: category.productCount })}
        </p>
      </div>

      <PhotoCard
        key={category.photoUrl ?? "none"}
        categoryId={category.id}
        name={category.name}
        query={photoQueries(category.name)[0] ?? category.name}
        photoUrl={category.photoUrl}
        credit={category.photoCredit}
        canEdit={canEdit}
        text={text}
      />

      {canEdit && (
        <section className="mt-4 rounded-card bg-surface p-5 shadow-card md:p-6">
          <h2 className="mb-3 flex items-center gap-2 text-heading">
            <Tags size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
            {text.detailsTitle}
          </h2>
          <CategorySettings key={category.name} id={category.id} name={category.name} isMain={category.isMain} subCount={category.subCount} text={text} />
        </section>
      )}

      <section className="mt-4 rounded-card bg-surface p-5 shadow-card md:p-6">
        <h2 className="mb-3 flex items-center gap-2 text-heading">
          <FolderTree size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
          {text.subsTitle}
        </h2>
        <NameList
          items={category.subs}
          canEdit={canEdit}
          label={text.findOrAddSub}
          empty={text.noSubs}
          text={text}
          add={pickOrAddSubCategory.bind(null, category.id)}
          rename={renameSubCategory}
          remove={deleteSubCategory}
        />
      </section>
    </div>
  );
}
