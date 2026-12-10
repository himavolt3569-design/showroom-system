import { Photo } from "@/app/(app)/inventory/products/product-table";
import { fill } from "@/lib/i18n";
import type { ItemPreview } from "@/lib/pictures";

// What a slip or bill holds, for its row in a list (developer, 2026-12-09:
// "what has been bought or sold, which product's stock is transferred, there's
// no idea"): the first pictures side by side, the first item's name, size and
// quantity, and "+2 more" for the rest. No hooks, so server pages can use it.

export type ItemPreviewText = { oneSize: string; moreItems: string };

const SHOWN_PICTURES = 3;

/** "adfg · 30 ml × 12". */
export function itemName(item: ItemPreview, text: ItemPreviewText): string {
  return `${item.productName} · ${item.size ?? text.oneSize} × ${item.qty.toLocaleString("en-IN")}`;
}

/** Overlapping pictures of the first few items. */
export function ItemPictures({ items, size = "size-9", shown = SHOWN_PICTURES }: { items: ItemPreview[]; size?: string; shown?: number }) {
  if (items.length === 0) return null;
  return (
    <span aria-hidden="true" className="flex shrink-0">
      {items.slice(0, shown).map((item, i) => (
        <span key={i} className={`rounded-control ring-2 ring-surface ${i > 0 ? "-ml-3" : ""}`} style={{ zIndex: SHOWN_PICTURES - i }}>
          <Photo url={item.photoUrl} size={size} contain />
        </span>
      ))}
    </span>
  );
}

/** Pictures, then the first item's name and "+N more" under it. Narrow places show fewer pictures and a shorter name. */
export function ItemSummary({ items, text, fallback, pictures = SHOWN_PICTURES, nameClass = "max-w-64" }: {
  items: ItemPreview[]; text: ItemPreviewText; fallback: string; pictures?: number; nameClass?: string;
}) {
  if (items.length === 0) return <span className="text-text-muted">{fallback}</span>;
  const rest = items.length - 1;
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <ItemPictures items={items} shown={pictures} />
      <span className="min-w-0">
        <span className={`block truncate font-medium ${nameClass}`} title={items.map((i) => itemName(i, text)).join("\n")}>
          {itemName(items[0], text)}
        </span>
        {rest > 0 && <span className="block text-caption text-text-muted">{fill(text.moreItems, { count: rest })}</span>}
      </span>
    </span>
  );
}
