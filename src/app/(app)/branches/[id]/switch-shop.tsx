"use client";

import { Power, PowerOff } from "lucide-react";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { fill, type Messages } from "@/lib/i18n";
import type { Shop } from "@/lib/shops";
import { ConfirmDialog, Note } from "../../inventory/categories/catalog-ui";
import { dangerButton, primaryButton } from "../../settings/staff/staff-ui";
import { switchShop, type ShopResult } from "../actions";

/** Switch a branch off (asks first) or on, for Super Admin. A refusal says why, with a link to where it is put right. */
export function SwitchShop({ shop, text }: { shop: Pick<Shop, "id" | "kind" | "name" | "active" | "locationId">; text: Messages["branches"] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, startTransition] = useTransition();
  const [refused, setRefused] = useState<Extract<ShopResult, { ok: false }> | null>(null);

  const own = shop.kind === "showroom";
  const offText = own ? text.offTextShowroom : text.offTextExternal;
  const title = shop.active ? text.switchOff : text.switchOn;

  const run = (on: boolean) =>
    startTransition(async () => {
      const result = await switchShop(shop.id, on);
      dialog.current?.close();
      setRefused(result.ok ? null : result);
    });

  const fix =
    refused?.reason === "hasStock" ? { href: `/inventory/stock?place=${shop.locationId}&show=in`, label: text.fails.seeStock }
      : refused?.reason === "writeOffWaiting" ? { href: "/inventory/write-offs?show=pending", label: text.fails.seeWriteOffs }
        : refused?.reason === "countOpen" ? { href: "/inventory/counts", label: text.fails.seeCounts }
          : null;

  return (
    <section aria-labelledby="switch" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="switch" className="text-heading">{title}</h2>
          <p className="mt-1 text-body-sm text-text-muted">{shop.active ? offText : own ? text.onTextShowroom : text.onTextExternal}</p>
        </div>
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setRefused(null);
            if (shop.active) dialog.current?.showModal();
            else run(true);
          }}
          className={shop.active ? dangerButton : primaryButton}
        >
          {shop.active ? <PowerOff size={18} strokeWidth={1.9} aria-hidden="true" /> : <Power size={18} strokeWidth={1.9} aria-hidden="true" />}
          {pending ? text.switching : title}
        </button>
      </div>
      {refused && (
        <div className="flex flex-wrap items-baseline gap-x-3">
          <Note note={{ good: false, text: fill(text.fails[refused.reason], { count: Number(refused.detail ?? 0).toLocaleString("en-IN") }) }} />
          {fix && <Link href={fix.href} className="inline-flex min-h-11 items-center text-body-sm font-semibold text-green underline md:min-h-0">{fix.label}</Link>}
        </div>
      )}
      <ConfirmDialog
        dialog={dialog}
        title={fill(text.switchOffTitle, { name: shop.name })}
        body={offText}
        confirm={text.switchOff}
        cancel={text.cancel}
        pending={pending}
        onConfirm={() => run(false)}
      />
    </section>
  );
}
