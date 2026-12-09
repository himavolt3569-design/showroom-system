import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { canSeeCosts } from "@/lib/costs";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { emptySize } from "@/lib/validation/product";
import { ProductForm } from "../product-form";
import { BackLink, loadChoices } from "../product-ui";

// Add a product (T9). Needs "Add and edit products"; prices need "Change prices".

export default function NewProductPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewProductContent />
    </Suspense>
  );
}

async function NewProductContent() {
  const lang = await getLang();
  const messages = messagesFor(lang);
  const text = messages.products;
  const [canEdit, canPrice, showCost] = await Promise.all([can("products.edit"), can("prices.edit"), canSeeCosts()]);

  return (
    <div className="mx-auto w-full max-w-4xl">
      <BackLink text={text} />
      <div className="mt-2 mb-4">
        <h1 className="text-title">{text.newTitle}</h1>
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
          showCost={showCost}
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
