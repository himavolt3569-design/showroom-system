import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { canSeeCosts } from "@/lib/costs";
import { messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { normalShopPct } from "@/lib/shops";
import { emptySize } from "@/lib/validation/product";
import { ProductForm } from "../product-form";
import { BackLink, loadChoices } from "../product-ui";
import { Title } from "@/components/visual";

// Add a product (T9). Needs "Add and edit products"; prices need "Change prices".

export default function NewProductPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewProductContent />
    </Suspense>
  );
}

async function NewProductContent() {
  const dates = await getDates();
  const messages = messagesFor(dates.lang);
  const text = messages.products;
  const [canEdit, canPrice, showCost, canStock] = await Promise.all([can("products.edit"), can("prices.edit"), canSeeCosts(), can("stock.move")]);

  return (
    <div className="mx-auto w-full max-w-4xl">
      <BackLink text={text} />
      <div className="mt-2 mb-4">
        <Title path="/inventory/products/new" className="text-title">{text.newTitle}</Title>
        <p className="text-body-sm text-text-muted">{text.newSubtitle}</p>
      </div>
      {canEdit ? (
        <ProductForm
          start={{
            form: { name: "", categoryId: "", subCategoryId: "", brandId: "", description: "", commissionPct: "", expiryWarnDays: "30", sizes: [emptySize()] },
            category: null, subCategory: null, brand: null, sizeCodes: {}, code: null, photoUrl: null, photoCredit: null,
          }}
          {...(await loadChoices())}
          canPrice={canPrice}
          shopPct={await normalShopPct()}
          showCost={showCost}
          canStock={canStock}
          dates={dates}
          text={text}
          catalogText={messages.catalog}
        />
      ) : (
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.reasons.notAllowed}</p>
        </section>
      )}
    </div>
  );
}
