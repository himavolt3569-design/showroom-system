import { CircleCheck, CircleOff, ShoppingBasket, Store } from "lucide-react";
import type { Messages } from "@/lib/i18n";
import type { ShopKind } from "@/lib/validation/shop";

// Bits shared by the Branches pages (T28). No hooks, so server and browser
// components can both use them.

type Text = Messages["branches"];

export const KIND_ICON = { showroom: Store, external: ShoppingBasket } as const;

export function KindLabel({ kind, text }: { kind: ShopKind; text: Text }) {
  const Icon = KIND_ICON[kind];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Icon size={17} strokeWidth={1.9} aria-hidden="true" className={`shrink-0 ${kind === "showroom" ? "text-green" : "text-card-sand-ink"}`} />
      {text.kinds[kind]}
    </span>
  );
}

/** "On" or "Off", with an icon (never colour alone). */
export function ShopStatus({ active, text }: { active: boolean; text: Text }) {
  const Icon = active ? CircleCheck : CircleOff;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-caption whitespace-nowrap ${active ? "bg-good-bg text-good" : "bg-surface-muted text-text-muted"}`}>
      <Icon size={14} strokeWidth={2} aria-hidden="true" />
      {active ? text.on : text.off}
    </span>
  );
}

/** Shown instead of the page to someone who may not see or change it. */
export function ShopClosed({ why }: { why: string }) {
  return (
    <section className="rounded-card bg-surface p-6 shadow-card">
      <p className="text-body text-text-muted">{why}</p>
    </section>
  );
}
