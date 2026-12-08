import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { loadBrands, loadCategories, loadSubCategories } from "@/lib/catalog";
import type { Messages } from "@/lib/i18n";

// Small server pieces shared by the add and edit product pages (T9).

export function BackLink({ text }: { text: Messages["products"] }) {
  return (
    <Link href="/inventory/products" className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-control pr-2 text-body-sm font-medium text-green hover:underline">
      <ArrowLeft size={18} strokeWidth={1.9} aria-hidden="true" />
      {text.back}
    </Link>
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
