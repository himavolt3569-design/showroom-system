import { Package, Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { fill, messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { listed, loadProducts } from "@/lib/products";
import { heroButton } from "../../settings/staff/staff-ui";
import { ProductTable } from "./product-table";

// Products (T9): every product with its sizes and price, and Add Product.
// T10 turns this into the mockup's photo grid with filters.

export default function ProductsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ProductsContent />
    </Suspense>
  );
}

async function ProductsContent() {
  const lang = await getLang();
  const messages = messagesFor(lang);
  const text = messages.products;
  const [canView, canEdit] = await Promise.all([can("products.view"), can("products.edit")]);

  const header = (
    <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-title">{text.title}</h1>
        <p className="text-body-sm text-text-muted">{text.subtitle}</p>
      </div>
      {canEdit && (
        <>
          <Link href="/inventory/products/new" className={`${heroButton} max-md:hidden`}>
            <Plus size={20} strokeWidth={2} aria-hidden="true" />
            {text.add}
          </Link>
          {/* Phone: the round orange ＋ above the bottom tabs (DESIGN-SYSTEM.md section 8). */}
          <Link
            href="/inventory/products/new"
            aria-label={text.add}
            className="fixed right-4 bottom-20 z-20 flex size-14 items-center justify-center rounded-full bg-tangerine text-charcoal shadow-sheet md:hidden"
          >
            <Plus size={28} strokeWidth={2.2} aria-hidden="true" />
          </Link>
        </>
      )}
    </div>
  );

  if (!canView && !canEdit) {
    return (
      <>
        {header}
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noAccess}</p>
        </section>
      </>
    );
  }

  const products = await loadProducts();
  return (
    <>
      {header}
      <section className="rounded-card bg-surface px-4 py-3.5 shadow-card">
        <h2 className="flex items-center gap-2 text-heading">
          <Package size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
          {messages.catalog.productList}
          <span className="text-body-sm font-normal text-text-muted">
            · {products.length === 1 ? text.one : fill(text.count, { count: products.length })}
          </span>
        </h2>
        <ProductTable products={listed(products)} text={messages.catalog} searchLabel={text.search} />
      </section>
    </>
  );
}
