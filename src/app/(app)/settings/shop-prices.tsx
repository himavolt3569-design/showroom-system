"use client";

import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { formatRs } from "@/lib/format";
import { fill, type Messages } from "@/lib/i18n";
import { paisaToRs } from "@/lib/product-rules";
import { checkPct, shopPrice } from "@/lib/shop-bill-rules";
import { primaryButton } from "./staff/staff-ui";
import { setNormalShopPct } from "./actions";

const input = "h-12 w-full min-w-0 bg-transparent text-body outline-none md:h-11";

/** Settings → General: the normal % off MRP for external shops (T34), for "Change prices". */
export function ShopPricesCard({ pct, text }: { pct: number; text: Messages["settings"] }) {
  const id = useId();
  const router = useRouter();
  const [value, setValue] = useState(String(pct));
  const [result, setResult] = useState<"saved" | "badPct" | "failed" | null>(null);
  const [pending, start] = useTransition();
  const typed = checkPct(value);
  const example = shopPrice(20000, null, null, typed ?? pct)!.price;

  return (
    <section aria-labelledby="shop-prices" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <h2 id="shop-prices" className="text-heading">{text.shopTitle}</h2>
      <p className="text-body-sm text-text-muted">{text.shopNote}</p>
      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (typed === null) return setResult("badPct");
          start(async () => {
            const r = await setNormalShopPct(value);
            setResult(r.ok ? "saved" : r.reason);
            if (r.ok) router.refresh();
          });
        }}
      >
        <div className="w-44">
          <label htmlFor={`${id}-pct`} className="text-label">{text.shopPct}</label>
          <div className="mt-1.5 flex items-center gap-2 rounded-control border border-input-border bg-surface px-4 has-aria-invalid:border-danger">
            <input
              id={`${id}-pct`}
              inputMode="decimal"
              autoComplete="off"
              value={value}
              aria-invalid={result === "badPct" || undefined}
              onChange={(e) => {
                setResult(null);
                setValue(e.target.value);
              }}
              className={input}
            />
            <span aria-hidden="true" className="text-body-sm text-text-muted">%</span>
          </div>
        </div>
        <button type="submit" disabled={pending} className={primaryButton}>
          <Check size={18} strokeWidth={1.9} aria-hidden="true" />
          {pending ? text.companySaving : text.shopSave}
        </button>
      </form>
      <p className="mt-3 text-body-sm text-text-muted">{fill(text.shopExample, { rs: formatRs(paisaToRs(example)) })}</p>
      <p aria-live="polite" className="text-body-sm">
        {result === "saved" && <span className="text-good">{text.companySaved}</span>}
        {result === "badPct" && <span className="text-danger">{text.shopBadPct}</span>}
        {result === "failed" && <span className="text-danger">{text.failed}</span>}
      </p>
    </section>
  );
}
