import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { loadBrands, loadCategories, loadSubCategories } from "@/lib/catalog";
import type { Messages } from "@/lib/i18n";
import type { Product } from "@/lib/products";
import { Title } from "@/components/visual";

// Small server pieces shared by the add and edit product pages (T9).

export function BackLink({ text, href = "/inventory/products", label = text.back }: { text: Messages["products"]; href?: string; label?: string }) {
  return (
    <Link href={href} className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-control pr-2 text-body-sm font-medium text-green hover:underline">
      <ArrowLeft size={18} strokeWidth={1.9} aria-hidden="true" />
      {label}
    </Link>
  );
}

/** The product's name, code and where it belongs: on its page and its edit page (T40). */
export function ProductTitle({ product }: { product: Product }) {
  return (
    <div className="mt-2 mb-4 min-w-0">
      <Title className="text-title break-words">{product.name}</Title>
      <p className="text-body-sm text-text-muted">
        {product.code} · {product.categoryName}
        {product.subCategoryName && ` › ${product.subCategoryName}`}
        {product.brandName && ` · ${product.brandName}`}
      </p>
    </div>
  );
}

/** Everything the type-or-pick boxes choose from. */
export async function loadChoices() {
  const [categories, subCategories, brands] = await Promise.all([loadCategories(), loadSubCategories(), loadBrands()]);
  return {
    categories: categories.map(({ id, name }) => ({ id, name })),
    subCategories: subCategories.map(({ id, name, categoryId }) => ({ id, name, categoryId })),
    brands: brands.map(({ id, name }) => ({ id, name })),
  };
}
